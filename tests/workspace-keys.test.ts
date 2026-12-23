import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { checkKeyName, checkSites, deleteKeyInfo, getKeyInfo, keyAllowsHost, readKeyInfo, saveKeyInfo, siteMatches } from '#core/security/workspace-keys.js'
import { createSource, fetchSource, getSource, sourceRows } from '#core/context/sources.js'
import { builderToolsFor, type BuilderDeps } from '#web/context-builder-admin.js'
import { runBuilderTurn } from '#core/system-agents/context-builder.js'
import { createKeysRoutes, listKeys } from '#web/http/keys-routes.js'
import { createToolsAdminRoutes } from '#web/http/tools-admin-routes.js'
import { agentsConfigPageHtml } from '#web/agents-config-page.js'
import { contextPageHtml } from '#web/context-page.js'
import { listDeclaredEnvVars } from '#web/env-admin.js'
import type { ModelCall } from '#core/run-agent.js'

let server: Server
let base = ''
const seen: { url: string; auth?: string }[] = []
let cwd = ''
let project = ''

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({ url: req.url ?? '', auth: req.headers.authorization })
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 1, n: 5 }], n: 5 }))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => new Promise<void>((r) => server.close(() => r())))
beforeEach(() => {
  rmSync(join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'context'), { recursive: true, force: true })
  rmSync(join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'keys.json'), { force: true })
  seen.length = 0
  process.env.STATS_TOKEN = 'stats-secret'
  cwd = process.cwd()
  project = mkdtempSync(join(tmpdir(), 'le-keys-'))
  process.chdir(project)
  mkdirSync(join(project, 'agents', 'growth', 'tools'), { recursive: true })
  writeFileSync(
    join(project, 'agents', 'growth', 'tools', 'stats.http-tool.json'),
    JSON.stringify({ name: 'stats', description: 'Stats', fields: [], method: 'GET', url: `${base}/stats`, headers: [{ key: 'Authorization', value: 'Bearer {{STATS_TOKEN}}' }], sendFieldsAsJsonBody: false }),
  )
})
afterEach(() => {
  process.chdir(cwd)
  rmSync(project, { recursive: true, force: true })
  delete process.env.STATS_TOKEN
  delete process.env.NEW_TOKEN
  delete process.env.STRIPE_INLINE_TEST_KEY
})

describe('workspace keys', () => {
  it('have names in capitals, never LoopEngine’s own or a model’s', () => {
    expect(checkKeyName('github token')).toBe('GITHUB_TOKEN')
    expect(() => checkKeyName('LOOPENGINE_ADMIN_AUTH')).toThrow("can't be a workspace key")
    expect(() => checkKeyName('OPENAI_API_KEY')).toThrow('Models page')
    expect(() => checkKeyName('1x')).toThrow('capital letters')
  })

  it('are tied to sites: hosts, from addresses too, or every host under one', () => {
    expect(checkSites('api.github.com, https://loopengine.co/api/metrics *.stripe.com')).toEqual(['api.github.com', 'loopengine.co', '*.stripe.com'])
    expect(() => checkSites('')).toThrow('which sites')
    expect(() => checkSites('localhost')).toThrow("isn't a site")
    expect(siteMatches('*.stripe.com', 'api.stripe.com')).toBe(true)
    expect(siteMatches('*.stripe.com', 'stripe.com')).toBe(true)
    expect(siteMatches('*.stripe.com', 'evilstripe.com')).toBe(false)
  })

  it('keep what’s known about them, and say where they may go', () => {
    expect(keyAllowsHost('STATS_TOKEN', '127.0.0.1')).toBeUndefined()
    const info = saveKeyInfo('stats_token', { sites: 'stats.example.com', note: 'read only' })
    expect(info).toMatchObject({ name: 'STATS_TOKEN', sites: ['stats.example.com'], note: 'read only' })
    expect(keyAllowsHost('STATS_TOKEN', 'stats.example.com')).toBe(true)
    expect(keyAllowsHost('STATS_TOKEN', 'evil.example.com')).toBe(false)
    // Changing the note keeps the sites.
    expect(saveKeyInfo('STATS_TOKEN', { note: '' }).sites).toEqual(['stats.example.com'])
    expect(getKeyInfo('STATS_TOKEN')!.note).toBeUndefined()
    expect(deleteKeyInfo('STATS_TOKEN')).toBe(true)
    expect(readKeyInfo()).toEqual([])
  })
})

describe('sources with a saved key', () => {
  it('send it only to its sites', async () => {
    const s = createSource({ name: 'Stats', url: `${base}/stats`, fields: [{ path: 'n', label: 'n' }], auth: { type: 'bearer', keyFrom: 'STATS_TOKEN' } })
    saveKeyInfo('STATS_TOKEN', { sites: 'stats.example.com' })
    const blocked = await fetchSource(getSource(s.id)!, 'stats-secret')
    expect(blocked.error).toContain('may only be sent to stats.example.com')
    expect(seen).toHaveLength(0)
    saveKeyInfo('STATS_TOKEN', { sites: 'stats.example.com, 127.0.0.1' })
    expect((await fetchSource(getSource(s.id)!, 'stats-secret')).error).toBeUndefined()
    expect(seen[0]!.auth).toBe('Bearer stats-secret')
  })

  it('refuse records queries off its sites too', async () => {
    const s = createSource({ name: 'Rows', url: `${base}/rows`, mode: 'records', rowsPath: 'data', auth: { type: 'bearer', keyFrom: 'STATS_TOKEN' } })
    saveKeyInfo('STATS_TOKEN', { sites: 'stats.example.com' })
    await expect(sourceRows(getSource(s.id)!, { from: '2026-12-01', to: '2026-12-02' })).rejects.toThrow('may only be sent to')
    expect(seen).toHaveLength(0)
  })
})

describe('Context Builder and keys', () => {
  const agents: BuilderDeps['agents'] = () => [{ name: 'growth', config: { systemPrompt: 'x' } }]

  it('follows a key’s sites over where tools send it, and sees saved keys without values', async () => {
    const tools = builderToolsFor({ agents, allowHost: () => true })
    // No sites yet: where the HTTP tool sends it.
    expect((await tools.test_source({ url: `${base}/stats`, auth: { type: 'bearer', keyFrom: 'STATS_TOKEN' } })) as { ok: boolean }).toMatchObject({ ok: true })
    saveKeyInfo('STATS_TOKEN', { sites: 'stats.example.com' })
    await expect(tools.test_source({ url: `${base}/stats`, auth: { type: 'bearer', keyFrom: 'STATS_TOKEN' } })).rejects.toThrow('only be sent to its sites')
    const apis = (await tools.list_connected_apis({})) as { savedKeys: unknown[] }
    expect(apis.savedKeys).toEqual([{ name: 'STATS_TOKEN', sites: ['stats.example.com'], set: true }])
    expect(JSON.stringify(apis)).not.toContain('stats-secret')
  })

  it('asks for a missing key as a card, not in the chat', async () => {
    const replies = [
      [{ type: 'tool_use' as const, id: 't1', name: 'ask_for_key', input: { name: 'stripe key', sites: ['api.stripe.com'], why: 'Payments, for the checks', howToGet: 'Stripe → Developers → API keys → restricted, read-only' } }],
      [{ type: 'text' as const, text: 'Add the key below.' }],
    ]
    const modelCall: ModelCall = async () => ({ stop_reason: 'end_turn', content: replies.shift()! })
    const turn = await runBuilderTurn(modelCall, [], 'I use Stripe', builderToolsFor({ agents, allowHost: () => true }))
    expect(turn.keyRequests).toEqual([{ name: 'STRIPE_KEY', sites: ['api.stripe.com'], why: 'Payments, for the checks', howToGet: 'Stripe → Developers → API keys → restricted, read-only' }])
    await expect(builderToolsFor({ agents }).ask_for_key({ name: 'X_KEY', sites: [], why: 'y' })).rejects.toThrow('which sites')
  })
})

// A response that keeps what a route sends.
function fakeRes() {
  const out: { status?: number; body?: unknown } = {}
  const res = {
    writeHead(status: number) {
      out.status = status
      return res
    },
    end(body: string) {
      out.body = JSON.parse(body)
    },
  }
  return { res: res as never, out }
}

describe('the Keys page’s routes', () => {
  const body = (json: unknown) => async () => json as Record<string, unknown>
  const saved: Record<string, string> = {}
  const deps = (over: Record<string, unknown> = {}) => ({
    readJsonBody: body({}),
    secretsProtected: true,
    setSecret: async (n: string, v: string) => {
      saved[n] = v
      process.env[n] = v
    },
    unsetSecret: async (n: string) => {
      delete saved[n]
      delete process.env[n]
    },
    agents: () => ['growth'],
    ...over,
  })

  it('list keys in use, with what uses them and whether that site is allowed', () => {
    createSource({ name: 'Stats', url: 'https://stats.example.com/x', fields: [{ path: 'n', label: 'n' }], auth: { type: 'bearer', keyFrom: 'STATS_TOKEN' } })
    const [k] = listKeys(['growth'])
    expect(k).toMatchObject({ name: 'STATS_TOKEN', set: true, saved: false, sites: ['stats.example.com', '127.0.0.1'] })
    expect(k!.usedBy.map((u) => [u.kind, u.name, u.allowed])).toEqual([['source', 'Stats', true], ['tool', 'growth · stats', true]])
    saveKeyInfo('STATS_TOKEN', { sites: 'stats.example.com' })
    expect(listKeys(['growth'])[0]!.usedBy.find((u) => u.kind === 'tool')!.allowed).toBe(false)
  })

  it('save a new key with its value and sites, refuse one without, and remove it', async () => {
    const routes = createKeysRoutes(deps({ readJsonBody: body({ sites: 'api.new.com' }) }))
    let r = fakeRes()
    await routes.handleKeysRoute({ method: 'PUT' } as never, r.res, '/config/keys/NEW_TOKEN')
    expect(r.out).toMatchObject({ status: 400, body: { error: 'a new key needs its value' } })
    r = fakeRes()
    await createKeysRoutes(deps({ readJsonBody: body({ value: 'v4lue', sites: 'api.new.com' }) })).handleKeysRoute({ method: 'PUT' } as never, r.res, '/config/keys/NEW_TOKEN')
    expect(r.out.status).toBe(200)
    expect(saved.NEW_TOKEN).toBe('v4lue')
    expect(JSON.stringify(r.out.body)).not.toContain('v4lue')
    r = fakeRes()
    await createKeysRoutes(deps({ secretsProtected: false, readJsonBody: body({ value: 'x', sites: 'api.new.com' }) })).handleKeysRoute({ method: 'PUT' } as never, r.res, '/config/keys/OTHER_TOKEN')
    expect(r.out.status).toBe(403)
    r = fakeRes()
    await routes.handleKeysRoute({ method: 'DELETE' } as never, r.res, '/config/keys/NEW_TOKEN')
    expect(r.out.body).toEqual({ deleted: true })
    expect(process.env.NEW_TOKEN).toBeUndefined()
    expect(getKeyInfo('NEW_TOKEN')).toBeUndefined()
  })
})

describe('inline HTTP tool keys and agent env surfacing', () => {
  it('saves inline secrets on POST/PUT /agents/:name/tools/http, host-pins them, surfaces them in env-admin, and never leaks values', async () => {
    const entry = { name: 'growth', config: { systemPrompt: 'x', tools: [] } }
    const toolBody = {
      name: 'fetch_charges',
      description: 'Fetch Stripe charges',
      fields: [],
      method: 'GET',
      url: 'https://api.stripe.com/v1/charges',
      headers: [{ key: 'Authorization', value: 'Bearer {{STRIPE_INLINE_TEST_KEY}}' }],
      sendFieldsAsJsonBody: false,
      secrets: { STRIPE_INLINE_TEST_KEY: 'sk_test_inline_123' },
    }
    const routes = createToolsAdminRoutes({
      getEntry: (n) => (n === 'growth' ? (entry as never) : undefined),
      updateAgent: (_n, patch) => {
        if (patch.config?.tools) entry.config.tools = patch.config.tools as never
      },
      secretsProtected: true,
      readJsonBody: async () => toolBody,
    })

    // Rejects secrets not referenced in tool headers.
    const badRoutes = createToolsAdminRoutes({
      getEntry: (n) => (n === 'growth' ? (entry as never) : undefined),
      updateAgent: () => {},
      secretsProtected: true,
      readJsonBody: async () => ({ ...toolBody, secrets: { UNREFERENCED_KEY: 'nope' } }),
    })
    let r = fakeRes()
    await badRoutes.handleToolsAdminRoute({ method: 'POST', url: '/agents/growth/tools/http' } as never, r.res, '/agents/growth/tools/http')
    expect(r.out.status).toBe(400)
    expect(JSON.stringify(r.out.body)).toContain('not referenced')

    // Saves tool + secret inline and host-pins to api.stripe.com.
    r = fakeRes()
    await routes.handleToolsAdminRoute({ method: 'POST', url: '/agents/growth/tools/http' } as never, r.res, '/agents/growth/tools/http')
    expect(r.out.status).toBe(200)
    expect(process.env.STRIPE_INLINE_TEST_KEY).toBe('sk_test_inline_123')
    expect(JSON.stringify(r.out.body)).not.toContain('sk_test_inline_123')
    expect(getKeyInfo('STRIPE_INLINE_TEST_KEY')?.sites).toEqual(['api.stripe.com'])

    // GET /agents/:name/tools/http/:tool returns envStatus without echoing the secret.
    r = fakeRes()
    await routes.handleToolsAdminRoute({ method: 'GET', url: '/agents/growth/tools/http/fetch_charges' } as never, r.res, '/agents/growth/tools/http/fetch_charges')
    expect(r.out.status).toBe(200)
    expect((r.out.body as { envStatus?: Record<string, boolean> }).envStatus).toEqual({ STRIPE_INLINE_TEST_KEY: true })
    expect(JSON.stringify(r.out.body)).not.toContain('sk_test_inline_123')

    // Agent API Keys & Environment (listDeclaredEnvVars) surfaces the HTTP tool's key.
    const declared = listDeclaredEnvVars('growth')
    const row = declared.find((v) => v.name === 'STRIPE_INLINE_TEST_KEY')
    expect(row).toMatchObject({ name: 'STRIPE_INLINE_TEST_KEY', slot: 'shared', scope: 'shared', secret: true, set: true })
    expect(row?.value).toBeUndefined()
    expect(row?.abilityNames).toContain('HTTP tool: fetch_charges')
  })
})

describe('pages', () => {
  it('inline shared keys on Context and inline HTTP tool keys on Agent Setup compile cleanly with no standalone /keys nav link', () => {
    for (const html of [contextPageHtml, agentsConfigPageHtml]) {
      for (const s of [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)) expect(() => new Function(s)).not.toThrow()
    }
    expect(contextPageHtml).toContain('data-key-save')
    expect(contextPageHtml).toContain('id="cxSKeyFrom"')
    expect(contextPageHtml).toContain('id="cxSNewKeyBox"')
    expect(contextPageHtml).toContain('id="cxSNewKeySave"')
    expect(contextPageHtml).not.toContain('href="/keys"')
    expect(agentsConfigPageHtml).toContain('id="httpToolKeysSection"')
    expect(agentsConfigPageHtml).not.toContain('href="/keys"')
  })
})
