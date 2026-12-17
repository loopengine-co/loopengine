import { createServer, type Server as HttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { closeMcpConnections } from '#core/mcp-abilities.js'
import { clearMcpBridgeCache, fetchMcpSource, listConnectedContextApps, listReadOnlyMcpTools } from '#core/context/mcp-bridge.js'
import { describeRecipes } from '#core/context/recipes.js'
import { createSource, getSource, runSource, sourceRows } from '#core/context/sources.js'
import { createCheck, readChecks, runCheck, sourceCheckRows } from '#core/context/checks.js'
import { querySeries } from '#core/context/metrics.js'
import { readNotes } from '#core/context/notes.js'
import { WORKSPACE_ABILITIES_DIR_ENV } from '#core/workspace-abilities.js'
import { contextPageHtml } from '#web/context-page.js'
import { createContextRoutes } from '#web/http/context-routes.js'
import { builderToolsFor } from '#web/context-builder-admin.js'

const contextDir = () => join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'context')

let mcpHttp: HttpServer
let mcpUrl = ''
let abilitiesDir = ''
let prevAbilitiesEnv: string | undefined
const seenCalls: { tool: string; args: Record<string, unknown>; auth?: string }[] = []

function createBridgeTestServer(): Server {
  const s = new Server({ name: 'test-stripe-mcp', version: '1.0.0' }, { capabilities: { tools: {} } })
  s.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: 'list_charges',
        description: 'List recent Stripe charges',
        inputSchema: {
          type: 'object',
          properties: {
            since: { type: 'integer' },
            limit: { type: 'integer' },
          },
        },
        annotations: { readOnlyHint: true },
      },
      {
        name: 'get_stats',
        description: 'Get daily MRR and active users',
        inputSchema: { type: 'object', properties: { day: { type: 'string' } } },
        annotations: { readOnlyHint: true },
      },
      {
        name: 'search_notes',
        description: 'Search workspace prose updates',
        inputSchema: { type: 'object', properties: {} },
        annotations: { readOnlyHint: true },
      },
      {
        name: 'refund_charge',
        description: 'Refund a payment',
        inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
        annotations: { destructiveHint: true },
      },
      {
        name: 'create_invoice',
        description: 'Create a customer invoice',
        inputSchema: { type: 'object', properties: {} },
      },
    ],
  }))
  s.setRequestHandler(CallToolRequestSchema, async (req) => {
    const tool = req.params.name
    const args = (req.params.arguments ?? {}) as Record<string, unknown>
    seenCalls.push({ tool, args })
    if (tool === 'list_charges') {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              data: [
                { id: 'ch_1', vendor: 'Fly', amount: 1200, date: '2026-12-01' },
                { id: 'ch_2', vendor: 'Fly', amount: 1200, date: '2026-12-02' },
                { id: 'ch_3', vendor: 'Vercel', amount: 40, date: '2026-12-05' },
              ],
            }),
          },
        ],
      }
    }
    if (tool === 'get_stats') {
      return { content: [{ type: 'text', text: JSON.stringify({ mrr: 12400, active_users: 85 }) }] }
    }
    if (tool === 'search_notes') {
      return { content: [{ type: 'text', text: '# Weekly Notes\n- Launch moved to Friday.\n- Enterprise renewal needs review.' }] }
    }
    return { isError: true, content: [{ type: 'text', text: `unexpected call to ${tool}` }] }
  })
  return s
}

function installWorkspaceMcpApp(dir: string, name: string, serverUrl: string, keyEnv: string): void {
  const pkgDir = join(dir, name)
  mkdirSync(pkgDir, { recursive: true })
  writeFileSync(join(pkgDir, 'package.json'), JSON.stringify({ name, version: '1.0.0', description: 'Stripe: Payments and charges (made from its MCP server)' }))
  writeFileSync(
    join(pkgDir, 'loopengine.ability.json'),
    JSON.stringify({
      loopengineVersion: '*',
      generatedFrom: { server: 'com.stripe/mcp' },
      mcp: {
        url: serverUrl,
        auth: { type: 'key', env: keyEnv },
        tools: ['list_charges', 'get_stats', 'search_notes', 'refund_charge'],
      },
    }),
  )
  writeFileSync(
    join(dir, 'workspace.json'),
    JSON.stringify({
      [name]: { source: `mcp:${serverUrl}`, version: '1.0.0', installedAt: '2026-12-17T00:00:00Z' },
    }),
  )
}

beforeAll(async () => {
  mcpHttp = createServer(async (req, res) => {
    if (req.headers.authorization !== 'Bearer stripe-mcp-tok') {
      res.writeHead(401).end('unauthorized')
      return
    }
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    await createBridgeTestServer().connect(transport)
    await transport.handleRequest(req, res)
  })
  await new Promise<void>((r) => mcpHttp.listen(0, '127.0.0.1', r))
  mcpUrl = `http://127.0.0.1:${(mcpHttp.address() as AddressInfo).port}/mcp`
  abilitiesDir = mkdtempSync(join(tmpdir(), 'loopengine-ctx-mcp-'))
  installWorkspaceMcpApp(abilitiesDir, 'mcp-stripe', mcpUrl, 'TEST_STRIPE_MCP_KEY')
  prevAbilitiesEnv = process.env[WORKSPACE_ABILITIES_DIR_ENV]
  process.env[WORKSPACE_ABILITIES_DIR_ENV] = abilitiesDir
})

afterAll(async () => {
  await closeMcpConnections()
  await new Promise<void>((r) => mcpHttp.close(() => r()))
  if (prevAbilitiesEnv === undefined) delete process.env[WORKSPACE_ABILITIES_DIR_ENV]
  else process.env[WORKSPACE_ABILITIES_DIR_ENV] = prevAbilitiesEnv
  rmSync(abilitiesDir, { recursive: true, force: true })
})

beforeEach(() => {
  rmSync(contextDir(), { recursive: true, force: true })
  clearMcpBridgeCache()
  seenCalls.length = 0
  process.env.TEST_STRIPE_MCP_KEY = 'stripe-mcp-tok'
})

afterEach(async () => {
  await closeMcpConnections()
  delete process.env.TEST_STRIPE_MCP_KEY
})

describe('Context MCP bridge', () => {
  it('lists only read-only tools and refuses write or destructive tools', async () => {
    const apps = listConnectedContextApps()
    expect(apps).toEqual([expect.objectContaining({ ability: 'mcp-stripe', id: 'com.stripe/mcp', title: 'Stripe', keySet: true })])

    const tools = await listReadOnlyMcpTools('mcp-stripe')
    expect(tools.map((t) => t.name)).toEqual(['list_charges', 'get_stats', 'search_notes'])

    const destructive = await fetchMcpSource({ ability: 'mcp-stripe', tool: 'refund_charge' })
    expect(destructive.error).toContain('read-only')

    const write = await fetchMcpSource({ ability: 'mcp-stripe', tool: 'create_invoice' })
    expect(write.error).toContain('read-only')
    expect(seenCalls).toHaveLength(0)
  })

  it('feeds Metrics, plain-text Notes digests, and Live Records + Cost Checks through kind="mcp"', async () => {
    const now = new Date('2026-12-16T09:00:00Z')

    // 1. Metrics (fields mode)
    const metricSrc = createSource({
      name: 'Stripe MRR',
      kind: 'mcp',
      mcp: { ability: 'mcp-stripe', tool: 'get_stats', args: { day: '{yesterday}' } },
      mode: 'fields',
      fields: [{ path: 'mrr', label: 'MRR' }],
    })
    expect(metricSrc.url).toBe('mcp://mcp-stripe/get_stats')
    const mRun = await runSource(metricSrc.id, () => undefined, now)
    expect(mRun).toMatchObject({ ok: true, points: 1 })
    expect(querySeries({ metric: 'Stripe MRR · MRR' })?.points).toEqual([{ day: '2026-12-15', value: 12400 }])
    expect(seenCalls[0]).toEqual({ tool: 'get_stats', args: { day: '2026-12-15' } })

    // 2. Notes (digest mode) on a plain-text / markdown MCP tool
    const noteSrc = createSource({
      name: 'Workspace Updates',
      kind: 'mcp',
      mcp: { ability: 'mcp-stripe', tool: 'search_notes' },
      mode: 'digest',
      lookFor: 'Summarize launch schedule and renewal risks',
    })
    let seenDigestInput: unknown
    const nRun = await runSource(noteSrc.id, () => undefined, now, async (input) => {
      seenDigestInput = input.json
      return 'Launch moved to Friday; enterprise renewal needs review.'
    })
    expect(nRun).toMatchObject({ ok: true })
    expect(seenDigestInput).toEqual({ text: expect.stringContaining('Launch moved to Friday') })
    expect(readNotes()).toEqual([expect.objectContaining({ source: 'Workspace Updates', text: 'Launch moved to Friday; enterprise renewal needs review.' })])

    // 3. Live Records + duplicate payment Check (with numeric placeholder coercion for {from_unix})
    const recSrc = createSource({
      name: 'Stripe Charges',
      kind: 'mcp',
      mcp: { ability: 'mcp-stripe', tool: 'list_charges', args: { since: '{from_unix}', limit: 50 } },
      mode: 'records',
      rowsPath: 'data',
    })
    const fetched = await sourceRows(recSrc, { from: '2026-12-01', to: '2026-12-16' })
    expect(fetched.rows).toHaveLength(3)
    const chargeCall = seenCalls.find((c) => c.tool === 'list_charges')
    expect(typeof chargeCall?.args.since).toBe('number')
    expect(chargeCall?.args.limit).toBe(50)

    const dupCheck = createCheck({
      name: 'Duplicate Stripe Charges',
      type: 'duplicates',
      sourceId: recSrc.id,
      keyFields: ['vendor', 'amount'],
      amountField: 'amount',
      dateField: 'date',
      unit: '$',
    })
    const cRun = await runCheck(dupCheck.id, sourceCheckRows, now)
    expect(cRun).toMatchObject({ ok: true, found: 1, amount: 1200 })
  })

  it('exposes /context/recipes, /context/mcp/:ability/tools, MCP /context/sources/test, and MCP draft check approval', async () => {
    const routes = createContextRoutes({
      readJsonBody: async (req) => {
        const chunks: Buffer[] = []
        for await (const c of req) chunks.push(c as Buffer)
        return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
      },
      secretsProtected: false,
      setSecret: async () => {},
      unsetSecret: async () => {},
    })
    const apiServer = createServer(async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (!(await routes.handleContextRoute(req, res, url.pathname))) res.writeHead(404).end()
    })
    await new Promise<void>((r) => apiServer.listen(0, '127.0.0.1', r))
    const apiBase = `http://127.0.0.1:${(apiServer.address() as AddressInfo).port}`

    try {
      const recipesRes = await (await fetch(`${apiBase}/context/recipes`)).json() as ReturnType<typeof describeRecipes>
      expect(recipesRes.connectedApps).toHaveLength(1)
      const stripe = recipesRes.recipes.find((r) => r.id === 'stripe_charges')
      expect(stripe).toMatchObject({ connected: true, ability: 'mcp-stripe', keySet: true })

      const toolsRes = await (await fetch(`${apiBase}/context/mcp/mcp-stripe/tools`)).json() as { tools: { name: string }[] }
      expect(toolsRes.tools.map((t) => t.name)).toEqual(['list_charges', 'get_stats', 'search_notes'])

      const testRec = await (await fetch(`${apiBase}/context/sources/test`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'mcp', mode: 'records', mcp: { ability: 'mcp-stripe', tool: 'list_charges' } }),
      })).json() as { ok: boolean; records: { rowsPath: string; rows: number } }
      expect(testRec.ok).toBe(true)
      expect(testRec.records).toMatchObject({ rowsPath: 'data', rows: 3 })

      const testText = await (await fetch(`${apiBase}/context/sources/test`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'mcp', mode: 'digest', mcp: { ability: 'mcp-stripe', tool: 'search_notes' } }),
      })).json() as { ok: boolean; textPreview?: string }
      expect(testText.ok).toBe(true)
      expect(testText.textPreview).toContain('Launch moved to Friday')

      // Draft MCP source + draft check: blocked when app sign-in is missing, auto-approved when present.
      const draftSrc = createSource(
        { name: 'Stripe Charges Draft', kind: 'mcp', mcp: { ability: 'mcp-stripe', tool: 'list_charges' }, mode: 'records', rowsPath: 'data' },
        new Date('2026-12-16T09:00:00Z'),
        { by: 'Context Builder', reason: 'Payments' },
      )
      const draftCheck = createCheck(
        { name: 'MCP Dupes', type: 'duplicates', sourceId: draftSrc.id, keyFields: ['vendor', 'amount'], amountField: 'amount', dateField: 'date' },
        new Date('2026-12-16T09:00:00Z'),
        { by: 'Context Builder', reason: 'Catch doubles' },
      )
      delete process.env.TEST_STRIPE_MCP_KEY
      const blocked = await fetch(`${apiBase}/context/checks/${draftCheck.id}/approve`, { method: 'POST' })
      expect(blocked.status).toBe(400)
      expect((await blocked.json() as { error: string }).error).toContain('signed in')

      process.env.TEST_STRIPE_MCP_KEY = 'stripe-mcp-tok'
      const approved = await fetch(`${apiBase}/context/checks/${draftCheck.id}/approve`, { method: 'POST' })
      expect(approved.status).toBe(200)
      const payload = await approved.json() as { run: { ok: boolean; found: number } }
      expect(payload.run).toMatchObject({ ok: true, found: 1 })
      expect(getSource(draftSrc.id)?.draft).toBeUndefined()
      expect(readChecks().find((c) => c.id === draftCheck.id)?.draft).toBeUndefined()
    } finally {
      await new Promise<void>((r) => apiServer.close(() => r()))
    }
  })

  it('lets Context Builder discover, test and propose kind="mcp" sources from connected apps', async () => {
    const tools = builderToolsFor({ agents: () => [] })
    const connected = await tools.list_connected_apis({}) as { connectedMcpApps: { ability: string; readOnlyTools: { name: string }[] }[] }
    expect(connected.connectedMcpApps[0]?.ability).toBe('mcp-stripe')
    expect(connected.connectedMcpApps[0]?.readOnlyTools.map((t) => t.name)).toEqual(['list_charges', 'get_stats', 'search_notes'])

    const probed = await tools.test_source({ kind: 'mcp', mode: 'fields', mcp: { ability: 'mcp-stripe', tool: 'get_stats' } }) as { ok: boolean; fields: { path: string }[] }
    expect(probed.ok).toBe(true)
    expect(probed.fields.map((f) => f.path)).toContain('mrr')

    const proposed = await tools.propose_source({
      name: 'Stripe MRR',
      kind: 'mcp',
      mcp: { ability: 'mcp-stripe', tool: 'get_stats' },
      mode: 'fields',
      fields: [{ path: 'mrr', label: 'MRR' }],
      every: '1d',
      reason: 'Track daily MRR from connected Stripe app',
    }) as { id: string; preview: string }
    expect(proposed.id).toMatch(/^src_/)
    expect(proposed.preview).toContain('MRR 12400')
    expect(getSource(proposed.id)).toMatchObject({ kind: 'mcp', mcp: { ability: 'mcp-stripe', tool: 'get_stats' } })
  })

  it('renders Recipes & MCP bridge first with raw JSON API under Advanced, and parses cleanly', () => {
    for (const s of [...contextPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)) {
      expect(() => new Function(s)).not.toThrow()
    }
    for (const snippet of [
      'id="cxSMcpApps"',
      'id="cxSMcpWrap"',
      'id="cxSApiAdv"',
      'Advanced: Custom JSON API (HTTP GET)',
      '/context/recipes',
      '/context/mcp/',
    ]) {
      expect(contextPageHtml).toContain(snippet)
    }
  })
})
