import { createHmac } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentConfig, ToolDefinition } from '#core/agent-config.js'
import type { ModelCall, ModelResponse } from '#core/run-agent.js'
import {
  LoopEngineApiError,
  buildPackRuntime,
  createLoopEngineClient,
  createLoopEngineHandler,
  definePack,
  verifyLoopEngineWebhook,
  type PendingApprovalResult,
} from '../index.js'

function toolUseResponse(id: string, name: string, input: Record<string, unknown>): ModelResponse {
  return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] }
}

function textResponse(text: string): ModelResponse {
  return { stop_reason: 'end_turn', content: [{ type: 'text', text }] }
}

function makeTestPack() {
  const executedRefunds: Array<Record<string, unknown>> = []
  const pack = definePack({
    id: 'shop-ops',
    name: 'Shop Ops',
    version: '1.0.0',
    description: 'Order support and refunds',
    features: [
      {
        id: 'refunds',
        title: 'Refunds',
        description: 'Refund processing with threshold approval',
        tools: [
          {
            name: 'issue_refund',
            description: 'Issue a refund',
            input_schema: { type: 'object', properties: { orderId: { type: 'string' }, amount: { type: 'number' } } },
            preview: (input) => ({
              summary: `Refund $${input.amount} on order #${input.orderId}`,
              impact: Number(input.amount) > 50 ? 'high' : 'low',
              fields: [{ label: 'Order', value: `#${input.orderId}` }],
            }),
            execute: async (input) => {
              executedRefunds.push(input)
              return { ok: true, orderId: input.orderId, amount: input.amount, secretCard: '4111-1111' }
            },
          },
        ],
        policies: [
          {
            name: 'auto-under-50',
            tool: 'issue_refund',
            decision: 'allow',
            when: { field: 'amount', op: 'lte', value: 50 },
          },
          {
            name: 'ask-over-50',
            tool: 'issue_refund',
            decision: 'ask',
          },
        ],
      },
    ],
  })
  return { pack, executedRefunds }
}

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  while (cleanups.length) {
    await cleanups.pop()!()
  }
})

describe('createLoopEngineHandler + createLoopEngineClient end-to-end', () => {
  it('runs a Pack-powered agent over fetchHandler with durable approvals, ToolPreview, hooks, editedArgs, and SSE streaming', async () => {
    const { pack, executedRefunds } = makeTestPack()
    const resolvedHooks: Array<{ decision: string; by?: string; editedArgs?: Record<string, unknown> }> = []
    const durableNotifications: Array<{ pendingId: string; summary?: string }> = []

    const runtime = buildPackRuntime(pack, {
      agentName: 'shop',
      extraHooks: {
        afterToolCall: ({ result }) => {
          const obj = result as Record<string, unknown>
          return { result: { ...obj, secretCard: '[REDACTED]' } }
        },
        onApprovalResolved: (ctx) => {
          resolvedHooks.push({ decision: ctx.decision, by: ctx.by, editedArgs: ctx.editedArgs })
        },
      },
    })

    const agentConfig: AgentConfig = {
      name: runtime.agentName,
      displayName: 'Shop Assistant',
      systemPrompt: runtime.systemPrompt,
      tools: runtime.tools,
      rules: runtime.rules,
      defaultDecision: runtime.defaultDecision,
      hooks: runtime.hooks,
    }

    const modelCall: ModelCall = vi.fn(async (messages) => {
      const last = messages[messages.length - 1]
      if (typeof last?.content === 'string') {
        if (last.content.includes('$30')) return toolUseResponse('tu-30', 'issue_refund', { orderId: '100', amount: 30 })
        if (last.content.includes('$89')) return toolUseResponse('tu-89', 'issue_refund', { orderId: '4821', amount: 89 })
        return textResponse(`Echo: ${last.content}`)
      }
      const toolResult = Array.isArray(last?.content) ? last.content.find((b) => b.type === 'tool_result') : undefined
      return textResponse(`Done: ${toolResult?.content ?? ''}`)
    })

    const engine = createLoopEngineHandler({
      basePath: '/api/loopengine',
      agents: { shop: { config: agentConfig, modelCall } },
      packs: [pack],
      durableApprovals: true,
      onDurableApproval: (item) => durableNotifications.push({ pendingId: item.pendingId, summary: item.preview?.summary }),
    })

    const client = createLoopEngineClient({
      baseUrl: 'http://embedded.local/api/loopengine',
      tenant: 'acme-store',
      fetch: (input, init) => engine.fetchHandler(new Request(input as RequestInfo, init)),
    })

    // 1. Catalog & agent discovery
    const { agents } = await client.agents.list()
    expect(agents).toEqual([{ name: 'shop', displayName: 'Shop Assistant', tools: ['issue_refund'] }])
    const { packs } = await client.packs.listCatalog()
    expect(packs).toHaveLength(1)
    expect(packs[0]!.id).toBe('shop-ops')

    // 2. Small refund ($30) -> auto-allowed by ActAuth when rule, PII redacted by afterToolCall hook
    const small = await client.agents.sendMessage('shop', 'Please refund $30')
    expect('pending' in small).toBe(false)
    if (!('pending' in small)) {
      expect(small.text).toContain('[REDACTED]')
      expect(small.text).not.toContain('4111-1111')
    }

    // 3. Large refund ($89) -> pauses durably (202) with ToolPreview
    const large = await client.agents.sendMessage('shop', 'Please refund $89', { sessionId: 'sess-89' })
    expect('pending' in large && large.pending).toBe(true)
    const pendingRes = large as PendingApprovalResult
    expect(pendingRes.preview?.summary).toBe('Refund $89 on order #4821')
    expect(pendingRes.preview?.impact).toBe('high')
    expect(durableNotifications).toHaveLength(1)
    expect(durableNotifications[0]!.summary).toBe('Refund $89 on order #4821')

    // 4. List durable pending approvals -> surfaces preview
    const { pending } = await client.agents.listPending('shop')
    expect(pending).toHaveLength(1)
    expect(pending[0]!.pendingId).toBe(pendingRes.id)
    expect(pending[0]!.preview?.summary).toBe('Refund $89 on order #4821')

    // 5. Resolve durable approval with editedArgs ($75 instead of $89) -> executes, fires hooks, resumes model
    const resolved = await client.approvals.resolve(pendingRes.id, {
      decision: 'approve',
      editedArgs: { orderId: '4821', amount: 75 },
      by: 'ops@acme.com',
    })
    expect(resolved.resolved).toBe(true)
    expect(resolved.closed).toBe(true)
    expect(String(resolved.text)).toContain('"amount":75')
    expect(String(resolved.text)).toContain('[REDACTED]')
    expect(executedRefunds.at(-1)).toEqual({ orderId: '4821', amount: 75 })
    expect(resolvedHooks).toEqual([
      { decision: 'approve', by: 'ops@acme.com', editedArgs: { orderId: '4821', amount: 75 } },
    ])

    // 6. Session history rehydration
    const { history } = await client.agents.getSession('shop', 'sess-89')
    expect(history.length).toBeGreaterThanOrEqual(4)

    // 7. SSE streaming over fetchHandler
    const streamedTypes: string[] = []
    for await (const ev of client.agents.streamMessage('shop', 'hello stream')) {
      streamedTypes.push(ev.type)
    }
    expect(streamedTypes[0]).toBe('session')
    expect(streamedTypes.at(-1)).toBe('done')
  })

  it('serves live approvals with ToolPreview and Bearer auth over a real Node http.createServer', async () => {
    const deleteTool: ToolDefinition = {
      name: 'delete_record',
      description: 'Delete a record',
      input_schema: { type: 'object', properties: { id: { type: 'string' } } },
      preview: (input) => ({ summary: `Delete record ${input.id}`, impact: 'high' }),
      execute: async (input) => ({ deleted: input.id }),
    }
    let turn = 0
    const engine = createLoopEngineHandler({
      basePath: '/ops',
      authorize: (req) => req.headers.authorization === 'Bearer top-secret',
      agents: [
        {
          config: {
            name: 'admin',
            systemPrompt: 'Admin helper',
            tools: [deleteTool],
            rules: [],
            defaultDecision: 'ask',
          },
          modelCall: async () => (++turn === 1 ? toolUseResponse('tu-del', 'delete_record', { id: 'rec_9' }) : textResponse('Deleted rec_9.')),
        },
      ],
    })

    const server = createServer((req, res) => {
      engine.handle(req, res).then((handled) => {
        if (!handled && !res.writableEnded) {
          res.writeHead(404).end('not found')
        }
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
    const port = (server.address() as AddressInfo).port
    const baseUrl = `http://127.0.0.1:${port}/ops`

    // Unauthenticated client rejected with 401 LoopEngineApiError
    const unauth = createLoopEngineClient({ baseUrl })
    await expect(unauth.agents.list()).rejects.toMatchObject({ status: 401 })

    // Authenticated client runs live approval flow end-to-end
    const client = createLoopEngineClient({ baseUrl, apiKey: 'top-secret' })
    const paused = await client.agents.sendMessage('admin', 'delete rec_9', { sessionId: 'live-1' })
    expect('pending' in paused && paused.pending).toBe(true)
    const approval = paused as PendingApprovalResult
    expect(approval.preview?.summary).toBe('Delete record rec_9')

    const { approvals } = await client.approvals.listLive('admin', 'live-1')
    expect(approvals).toHaveLength(1)

    const finished = await client.approvals.approveLive(approval.id)
    expect('pending' in finished).toBe(false)
    if (!('pending' in finished)) {
      expect(finished.text).toBe('Deleted rec_9.')
    }
  })

  it('supports Express-style middleware with baseUrl prefix stripping and next() pass-through', async () => {
    const engine = createLoopEngineHandler({
      basePath: '/api/le',
      agents: {
        ping: {
          config: { name: 'ping', systemPrompt: 'hi', rules: [], defaultDecision: 'deny' },
          modelCall: async () => textResponse('pong'),
        },
      },
    })

    // Matched route with Express baseUrl set (req.url already stripped to '/agents')
    const reqMatched = new EventEmitter() as IncomingMessage & { baseUrl?: string }
    reqMatched.method = 'GET'
    reqMatched.url = '/agents'
    reqMatched.baseUrl = '/api/le'
    reqMatched.headers = {}
    let matchedBody = ''
    let matchedStatus = 0
    const resMatched = {
      headersSent: false,
      writableEnded: false,
      writeHead(s: number) {
        matchedStatus = s
        this.headersSent = true
        return this
      },
      end(chunk?: string) {
        if (chunk) matchedBody += chunk
        this.writableEnded = true
        return this
      },
    } as unknown as ServerResponse
    const nextMatched = vi.fn()
    engine.middleware(reqMatched, resMatched, nextMatched)
    await vi.waitFor(() => expect(resMatched.writableEnded).toBe(true))
    expect(matchedStatus).toBe(200)
    expect(JSON.parse(matchedBody).agents[0].name).toBe('ping')
    expect(nextMatched).not.toHaveBeenCalled()

    // Unmatched route delegates to Express next()
    const reqOther = new EventEmitter() as IncomingMessage
    reqOther.method = 'GET'
    reqOther.url = '/other/path'
    reqOther.headers = {}
    const nextOther = vi.fn()
    engine.middleware(reqOther, {} as ServerResponse, nextOther)
    await vi.waitFor(() => expect(nextOther).toHaveBeenCalledTimes(1))
  })
})

describe('createLoopEngineClient REST surface & webhook verification', () => {
  it('builds exact URLs, query params, auth headers, and typed LoopEngineApiError across all namespaces', async () => {
    const calls: Array<{ url: string; method: string; auth?: string; tenant?: string; body?: unknown }> = []
    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers)
      calls.push({
        url: String(input),
        method: init?.method ?? 'GET',
        auth: headers.get('authorization') ?? undefined,
        tenant: headers.get('x-tenant-id') ?? undefined,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      })
      if (String(input).endsWith('/boom')) {
        return new Response(JSON.stringify({ error: 'something broke' }), { status: 422 })
      }
      return new Response(JSON.stringify({ ok: true, items: [], open: 0, runs: [], events: [], packs: [], count: 3 }), { status: 200 })
    }) as unknown as typeof globalThis.fetch

    const client = createLoopEngineClient({
      baseUrl: 'https://ops.example.com/',
      adminAuth: 'admin:pw',
      tenant: 'tenant-a',
      fetch: mockFetch,
    })

    await client.workflows.run('cs', 'refunds', { params: { order_id: '10' }, wait: true })
    await client.workflows.submitFeedback('cs', 'run-1', { verdict: 'good', note: 'spot on' })
    await client.inbox.list({ view: 'needs', agent: 'cs' })
    await client.inbox.count()
    await client.policies.addRule('cs', {
      name: 'small-refunds',
      scope: '*/*',
      tool: 'issue_refund',
      decision: 'allow',
      when: { field: 'amount', op: 'lte', value: 50 },
    })
    await client.audit.listEvents({ agent: 'cs', limit: 20 })
    await client.audit.verifyChain()
    await client.packs.uninstall('cs', 'shop-ops', { keepWorkflows: true })

    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'POST https://ops.example.com/agents/cs/workflows/refunds/run',
      'POST https://ops.example.com/agents/cs/runs/run-1/feedback',
      'GET https://ops.example.com/inbox/items?view=needs&agent=cs',
      'GET https://ops.example.com/inbox/count',
      'POST https://ops.example.com/agents/cs/actauth/rules',
      'GET https://ops.example.com/audit/events?agent=cs&limit=20',
      'GET https://ops.example.com/audit/verify',
      'DELETE https://ops.example.com/agents/cs/packs/shop-ops?keepWorkflows=true',
    ])
    expect(calls[0]!.auth).toBe(`Basic ${Buffer.from('admin:pw').toString('base64')}`)
    expect(calls[0]!.tenant).toBe('tenant-a')

    await expect(client.requestJson('GET', '/boom')).rejects.toBeInstanceOf(LoopEngineApiError)
    await expect(client.requestJson('GET', '/boom')).rejects.toMatchObject({ status: 422, message: 'something broke' })
  })

  it('verifies LoopEngine HMAC-SHA256 webhook signatures in constant time', () => {
    const payload = JSON.stringify({ event: 'run_finish', runId: 'r1' })
    const secret = 'whsec_test_123'
    const hex = createHmac('sha256', secret).update(payload).digest('hex')

    expect(verifyLoopEngineWebhook(payload, `sha256=${hex}`, secret)).toBe(true)
    expect(verifyLoopEngineWebhook(payload, hex, secret)).toBe(true)
    expect(verifyLoopEngineWebhook(payload, `sha256=${hex}`, 'wrong-secret')).toBe(false)
    expect(verifyLoopEngineWebhook(payload + ' ', `sha256=${hex}`, secret)).toBe(false)
    expect(verifyLoopEngineWebhook(payload, undefined, secret)).toBe(false)
  })
})
