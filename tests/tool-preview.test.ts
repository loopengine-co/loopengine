import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sanitizeToolPreview, type AgentConfig, type ToolDefinition, type ToolPreview } from '#core/agent-config.js'
import { runAgent, type ModelCall, type ModelResponse } from '#core/run-agent.js'
import { FileCheckpointStore } from '#core/durable-approvals.js'
import { WebhookNotifier } from '#core/http-notify-triggers/webhook.js'
import { SlackNotifier } from '#core/http-notify-triggers/slack.js'
import { TelegramNotifier } from '#core/http-notify-triggers/telegram.js'
import { LarkNotifier } from '#core/http-notify-triggers/lark.js'
import { EmailNotifier } from '#core/http-notify-triggers/email.js'
import { DatabaseApprover, InMemoryPendingApprovalsRepository } from '#core/http-notify-triggers/database.js'
import { RedisQueueApprover } from '#core/http-notify-triggers/redis.js'
import { createTrackedApprover, decideApproval, findApproval, listApprovals, type TrackedPendingApproval } from '#web/web-approver.js'
import { listAgentPending } from '#web/notifier-admin.js'
import { listInbox, type InboxDeps, type InboxPending } from '#web/inbox-admin.js'
import { renderDecidePage } from '#web/decide-page.js'
import { inboxPageHtml } from '#web/inbox-page.js'
import { homePageHtml } from '#web/home-page.js'
import { playgroundHtml } from '#web/playground.js'
import type { WorkflowRun } from '#core/workflow-runs.js'
import type { Redis } from 'ioredis'

const SAMPLE_PREVIEW: ToolPreview = {
  summary: 'Refund $89.00 on order #4821 to Ada Lovelace',
  impact: 'high',
  fields: [
    { label: 'Order', value: '#4821 ($124.00)' },
    { label: 'Refund amount', value: '$89.00' },
    { label: 'Prior refunds', value: '0 in last 90 days' },
  ],
  diff: {
    before: 'status: paid\nrefunded: $0.00',
    after: 'status: partially_refunded\nrefunded: $89.00',
    format: 'text',
  },
  links: [
    { label: 'View in Shopify', url: 'https://admin.shopify.com/orders/4821' },
  ],
}

function toolUseResponse(id: string, name: string, input: Record<string, unknown>): ModelResponse {
  return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] }
}

function textResponse(text: string): ModelResponse {
  return { stop_reason: 'end_turn', content: [{ type: 'text', text }] }
}

function baseConfig(overrides: Partial<AgentConfig> = {}): AgentConfig {
  return {
    name: 'shop-ops',
    systemPrompt: 'You handle ecommerce support.',
    rules: [],
    defaultDecision: 'deny',
    ...overrides,
  }
}

function assertAllInlineScriptsParse(html: string): void {
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]!)
  expect(scripts.length).toBeGreaterThan(0)
  for (const script of scripts) {
    expect(() => new Function(script)).not.toThrow()
  }
}

const tempDirs: string[] = []

afterEach(() => {
  vi.unstubAllGlobals()
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('sanitizeToolPreview', () => {
  it('preserves valid fields, diff, impact, and http(s) links', () => {
    expect(sanitizeToolPreview(SAMPLE_PREVIEW)).toEqual(SAMPLE_PREVIEW)
  })

  it('returns undefined when summary is missing or blank', () => {
    expect(sanitizeToolPreview(null)).toBeUndefined()
    expect(sanitizeToolPreview({})).toBeUndefined()
    expect(sanitizeToolPreview({ summary: '   ' })).toBeUndefined()
  })

  it('strips non-http(s) link schemes and clips oversized strings', () => {
    const out = sanitizeToolPreview({
      summary: 'x'.repeat(800),
      impact: 'critical', // invalid -> dropped
      fields: [
        { label: 'ok', value: 'v'.repeat(900) },
        { label: '   ', value: 'ignored' },
      ],
      links: [
        { label: 'Evil JS', url: 'javascript:alert(1)' },
        { label: 'Data URI', url: 'data:text/html,<script>alert(1)</script>' },
        { label: 'Good HTTP', url: 'http://localhost:3000/orders/1' },
        { label: 'Good HTTPS', url: 'https://stripe.com/charges/ch_123' },
      ],
    })
    expect(out).toBeDefined()
    expect(out!.summary.length).toBe(500)
    expect(out!.impact).toBeUndefined()
    expect(out!.fields).toHaveLength(1)
    expect(out!.fields![0]!.value.length).toBe(500)
    expect(out!.links).toEqual([
      { label: 'Good HTTP', url: 'http://localhost:3000/orders/1' },
      { label: 'Good HTTPS', url: 'https://stripe.com/charges/ch_123' },
    ])
  })
})

describe('runAgent + ToolDefinition.preview', () => {
  it('invokes preview() only when ActAuth resolves ask, and attaches it to PendingItem and DurableApprover', async () => {
    const previewFn = vi.fn(async () => SAMPLE_PREVIEW)
    const executeFn = vi.fn(async () => ({ ok: true }))
    const tool: ToolDefinition = {
      name: 'issue_refund',
      description: 'Refund an order',
      input_schema: { type: 'object', properties: { orderId: { type: 'string' }, amount: { type: 'number' } } },
      preview: previewFn,
      execute: executeFn,
    }

    // 1. Rule resolves 'allow' -> preview MUST NOT be called.
    let allowCall = 0
    const allowModel: ModelCall = vi.fn(async () => {
      allowCall++
      return allowCall === 1 ? toolUseResponse('t1', 'issue_refund', { orderId: '4821', amount: 10 }) : textResponse('done')
    })
    await runAgent(baseConfig({ tools: [tool], defaultDecision: 'allow' }), allowModel, 'refund $10')
    expect(previewFn).not.toHaveBeenCalled()
    expect(executeFn).toHaveBeenCalledTimes(1)

    // 2. Rule resolves 'deny' -> preview MUST NOT be called.
    let denyCall = 0
    const denyModel: ModelCall = vi.fn(async () => {
      denyCall++
      return denyCall === 1 ? toolUseResponse('t2', 'issue_refund', { orderId: '4821', amount: 500 }) : textResponse('denied')
    })
    await runAgent(baseConfig({ tools: [tool], defaultDecision: 'deny' }), denyModel, 'refund $500')
    expect(previewFn).not.toHaveBeenCalled()

    // 3. Rule resolves 'ask' with DurableApprover -> preview IS called and forwarded.
    const receivedPreviews: Array<ToolPreview | undefined> = []
    const durableApprover = {
      requestDurableApproval: vi.fn((_tool, _args, _scope, _reason, _pendingId?: string, preview?: ToolPreview) => {
        receivedPreviews.push(preview)
        return { pendingId: 'pend-1' }
      }),
    }
    const askModel: ModelCall = vi.fn(async () => toolUseResponse('t3', 'issue_refund', { orderId: '4821', amount: 89 }))
    const res = await runAgent(baseConfig({ tools: [tool], defaultDecision: 'ask' }), askModel, 'refund $89', [], { approver: durableApprover })

    expect(previewFn).toHaveBeenCalledTimes(1)
    expect(receivedPreviews).toEqual([SAMPLE_PREVIEW])
    expect(res.pending?.outstanding).toHaveLength(1)
    expect(res.pending!.outstanding[0]!.preview).toEqual(SAMPLE_PREVIEW)
  })

  it('attaches preview onto live createTrackedApprover (onPending, listApprovals, findApproval)', async () => {
    const tool: ToolDefinition = {
      name: 'issue_refund',
      description: 'Refund an order',
      input_schema: { type: 'object', properties: { orderId: { type: 'string' } } },
      preview: () => SAMPLE_PREVIEW,
      execute: async () => ({ refunded: true }),
    }
    const pendingSeen: TrackedPendingApproval[] = []
    const approver = createTrackedApprover('sess-live-preview', (entry) => {
      pendingSeen.push(entry)
      expect(listApprovals({ sessionId: 'sess-live-preview' })[0]?.preview).toEqual(SAMPLE_PREVIEW)
      expect(findApproval(entry.id)?.approval.preview).toEqual(SAMPLE_PREVIEW)
      decideApproval(entry.id, true)
    })

    let turn = 0
    const modelCall: ModelCall = vi.fn(async () => {
      turn++
      return turn === 1 ? toolUseResponse('t1', 'issue_refund', { orderId: '4821' }) : textResponse('Refunded.')
    })

    const result = await runAgent(baseConfig({ tools: [tool], defaultDecision: 'ask' }), modelCall, 'refund 4821', [], {
      approver,
    })

    expect(result.text).toBe('Refunded.')
    expect(pendingSeen).toHaveLength(1)
    expect(pendingSeen[0]!.preview).toEqual(SAMPLE_PREVIEW)
    expect(listApprovals({ sessionId: 'sess-live-preview' })).toHaveLength(0)
  })

  it('falls back cleanly when preview() throws synchronously or rejects asynchronously', async () => {
    const syncThrowTool: ToolDefinition = {
      name: 'bad_sync',
      description: 'Throws in preview',
      input_schema: { type: 'object' },
      preview: () => {
        throw new Error('shopify down')
      },
      execute: async () => ({ ok: true }),
    }
    const asyncThrowTool: ToolDefinition = {
      name: 'bad_async',
      description: 'Rejects in preview',
      input_schema: { type: 'object' },
      preview: async () => {
        throw new Error('timeout')
      },
      execute: async () => ({ ok: true }),
    }
    const durableApprover = {
      requestDurableApproval: vi.fn(() => ({ pendingId: 'p-err' })),
    }

    const r1 = await runAgent(
      baseConfig({ tools: [syncThrowTool], defaultDecision: 'ask' }),
      vi.fn(async () => toolUseResponse('t1', 'bad_sync', {})),
      'run',
      [],
      { approver: durableApprover },
    )
    expect(r1.pending?.outstanding).toHaveLength(1)
    expect(r1.pending!.outstanding[0]!.preview).toBeUndefined()

    const r2 = await runAgent(
      baseConfig({ tools: [asyncThrowTool], defaultDecision: 'ask' }),
      vi.fn(async () => toolUseResponse('t2', 'bad_async', {})),
      'run',
      [],
      { approver: durableApprover },
    )
    expect(r2.pending?.outstanding).toHaveLength(1)
    expect(r2.pending!.outstanding[0]!.preview).toBeUndefined()
  })
})

describe('persistence, notifier-admin, and inbox-admin propagation', () => {
  it('persists preview in FileCheckpointStore and surfaces it via listAgentPending and listInbox', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'loopengine-preview-'))
    tempDirs.push(dir)
    const store = new FileCheckpointStore(dir)

    await store.create({
      agent: 'shop-ops',
      sessionId: 'sess-1',
      tenant: 'default',
      resultsSoFar: [],
      outstanding: {
        'pend-4821': {
          kind: 'approval',
          toolUseId: 'tu-1',
          tool: 'issue_refund',
          args: { orderId: '4821', amount: 89 },
          reason: 'Refunds above $50 require approval',
          preview: SAMPLE_PREVIEW,
        },
      },
    })

    const pending = await listAgentPending(store, 'shop-ops')
    expect(pending).toHaveLength(1)
    expect(pending[0]!.preview).toEqual(SAMPLE_PREVIEW)

    const run: WorkflowRun = {
      run_id: 'run-4821',
      agent: 'shop-ops',
      workflow_id: 'refunds',
      source: 'webhook',
      status: 'awaiting_approval',
      started_at: '2026-11-24T10:00:00.000Z',
      message: 'refund 4821',
      session_id: 'sess-1',
    }
    const inboxPending: InboxPending[] = [
      {
        pendingId: 'pend-4821',
        kind: 'approval',
        tool: 'issue_refund',
        args: { orderId: '4821', amount: 89 },
        reason: 'Refunds above $50 require approval',
        sessionId: 'sess-1',
        createdAt: '2026-11-24T10:00:00.000Z',
        agent: 'shop-ops',
        preview: SAMPLE_PREVIEW,
      },
    ]
    const deps: InboxDeps = {
      runs: async () => [run],
      pending: async () => inboxPending,
      history: async () => [],
      workflowTitle: () => 'Refunds',
    }

    const { items } = await listInbox(deps, { view: 'needs', now: Date.parse('2026-11-24T12:00:00.000Z') })
    expect(items).toHaveLength(1)
    expect(items[0]!.summary).toBe(SAMPLE_PREVIEW.summary)
    expect(items[0]!.pending?.[0]?.preview).toEqual(SAMPLE_PREVIEW)
  })
})

describe('notifiers with ToolPreview', () => {
  const scope = { tenant: 'acme', environment: 'production', agent: 'shop-ops' }

  it('WebhookNotifier includes sanitized preview in the signed JSON payload', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const notifier = new WebhookNotifier({ webhookUrl: 'https://example.com/hook', signingSecret: 'secret' })
    notifier.requestDurableApproval('issue_refund', { amount: 89 }, scope, 'over $50', 'p-wh', SAMPLE_PREVIEW)

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const body = JSON.parse(fetchMock.mock.calls[0][1]!.body as string)
    expect(body.preview).toEqual(SAMPLE_PREVIEW)
  })

  it('SlackNotifier renders impact, summary, fields, diff, and link in Slack mrkdwn', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, channel: 'C1', ts: '1.0' }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const notifier = new SlackNotifier({ botToken: 'xoxb-test', channelId: 'C1' })
    notifier.requestDurableApproval('issue_refund', { amount: 89 }, scope, 'over $50', 'p-sl', SAMPLE_PREVIEW)

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const payload = JSON.parse(fetchMock.mock.calls[0][1]!.body as string)
    expect(payload.text).toContain(SAMPLE_PREVIEW.summary)
    const mrkdwn = payload.blocks[0].text.text as string
    expect(mrkdwn).toContain('[High impact]')
    expect(mrkdwn).toContain(SAMPLE_PREVIEW.summary)
    expect(mrkdwn).toContain('*Refund amount:* $89.00')
    expect(mrkdwn).toContain('*Before:*')
    expect(mrkdwn).toContain('<https://admin.shopify.com/orders/4821|View in Shopify>')
  })

  it('TelegramNotifier renders impact, summary, fields, diff, and link in HTML', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, result: { message_id: 42, chat: { id: 99 } } }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const notifier = new TelegramNotifier({ botToken: 'tg-token', chatId: '99' })
    notifier.requestDurableApproval('issue_refund', { amount: 89 }, scope, 'over $50', 'p-tg', SAMPLE_PREVIEW)

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const payload = JSON.parse(fetchMock.mock.calls[0][1]!.body as string)
    expect(payload.text).toContain('[High impact]')
    expect(payload.text).toContain(SAMPLE_PREVIEW.summary)
    expect(payload.text).toContain('Refund amount:')
    expect(payload.text).toContain('https://admin.shopify.com/orders/4821')
  })

  it('LarkNotifier renders impact header template, summary, fields, diff, and link', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 0, msg: 'ok', tenant_access_token: 'tok', expire: 7200 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 0, msg: 'ok' }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const notifier = new LarkNotifier({ appId: 'app-pv', appSecret: 'sec', chatId: 'oc_1' })
    notifier.requestDurableApproval('issue_refund', { amount: 89 }, scope, 'over $50', 'p-lk', SAMPLE_PREVIEW)

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    const outer = JSON.parse(fetchMock.mock.calls[1][1]!.body as string)
    const card = JSON.parse(outer.content as string)
    expect(card.header.template).toBe('red')
    const md = card.elements[0].text.content as string
    expect(md).toContain('[High impact]')
    expect(md).toContain(SAMPLE_PREVIEW.summary)
    expect(md).toContain('Refund amount:')
    expect(md).toContain('[View in Shopify](https://admin.shopify.com/orders/4821)')
  })

  it('EmailNotifier renders preview card HTML and summary subject line', async () => {
    const sendEmail = vi.fn(async () => {})
    const notifier = new EmailNotifier({ to: 'ops@example.com', sendEmail })
    notifier.requestDurableApproval('issue_refund', { amount: 89 }, scope, 'over $50', 'p-em', SAMPLE_PREVIEW)

    await vi.waitFor(() => expect(sendEmail).toHaveBeenCalledTimes(1))
    const [, subject, html] = sendEmail.mock.calls[0]!
    expect(subject).toContain(SAMPLE_PREVIEW.summary)
    expect(html).toContain('High impact')
    expect(html).toContain(SAMPLE_PREVIEW.summary)
    expect(html).toContain('Refund amount')
    expect(html).toContain('partially_refunded')
    expect(html).toContain('https://admin.shopify.com/orders/4821')
  })

  it('DatabaseApprover and RedisQueueApprover store preview alongside the approval record', async () => {
    const repo = new InMemoryPendingApprovalsRepository()
    const dbApprover = new DatabaseApprover(repo)
    dbApprover.requestDurableApproval('issue_refund', { amount: 89 }, scope, 'over $50', 'p-db', SAMPLE_PREVIEW)
    expect(repo.rows).toHaveLength(1)
    expect(repo.rows[0]!.preview).toEqual(SAMPLE_PREVIEW)

    const rpush = vi.fn(async () => 1)
    const redisApprover = new RedisQueueApprover({ redis: { rpush } as unknown as Redis })
    redisApprover.requestDurableApproval('issue_refund', { amount: 89 }, scope, 'over $50', 'p-rd', SAMPLE_PREVIEW)
    expect(rpush).toHaveBeenCalledTimes(1)
    expect(JSON.parse(rpush.mock.calls[0][1] as string).preview).toEqual(SAMPLE_PREVIEW)
  })
})

describe('web UI rendering with ToolPreview', () => {
  it('renderDecidePage displays preview card, escapes HTML, drops unsafe links, and tucks raw args in details', () => {
    const html = renderDecidePage({
      kind: 'approval',
      agent: 'shop-ops',
      tool: 'issue_refund',
      args: { orderId: '4821', amount: 89 },
      reason: 'Refunds over $50 require approval',
      sessionId: 'sess-1',
      tenant: 'default',
      expiresAt: Date.now() + 3_600_000,
      preview: {
        ...SAMPLE_PREVIEW,
        summary: 'Refund <script>alert(1)</script> on #4821',
        links: [
          { label: 'Evil', url: 'javascript:alert(1)' },
          { label: 'Shopify', url: 'https://admin.shopify.com/orders/4821' },
        ],
      },
    })
    expect(html).toContain('class="pv-card"')
    expect(html).toContain('pv-impact high')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).not.toContain('javascript:alert(1)')
    expect(html).toContain('https://admin.shopify.com/orders/4821')
    expect(html).toContain('Raw tool arguments')
    expect(html).toContain('Before')
    expect(html).toContain('After')
    assertAllInlineScriptsParse(html)
  })

  it('inbox, home, and playground pages contain valid inline JavaScript', () => {
    assertAllInlineScriptsParse(inboxPageHtml)
    assertAllInlineScriptsParse(homePageHtml)
    assertAllInlineScriptsParse(playgroundHtml)
  })
})
