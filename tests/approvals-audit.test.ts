import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listEvents, openAuditDb, recordEvent, setAuditDb } from '#core/audit-store.js'
import { runAgent, type ModelCall, type ModelResponse } from '#core/run-agent.js'
import type { AgentConfig, ToolDefinition } from '#core/agent-config.js'
import type { WorkflowRun } from '#core/workflow-runs.js'
import { listInbox, type InboxDeps, type InboxPending } from '#web/inbox-admin.js'
import { limitHints } from '#web/limit-hints.js'
import { channelsOverview } from '#web/channels-overview.js'
import { auditPageHtml } from '#web/audit-page.js'
import { inboxPageHtml } from '#web/inbox-page.js'
import { channelsPageHtml } from '#web/channels-page.js'

let dir = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'audit-'))
  setAuditDb(openAuditDb(dir))
})
afterEach(() => {
  setAuditDb(undefined)
  rmSync(dir, { recursive: true, force: true })
})

describe('Audit decisions', () => {
  it('filters by outcome, reading only the decision itself', () => {
    recordEvent({ agent: 'shop', kind: 'decision', data: { tool: 'refund', approved: true, args: { approved: false, guard: true } } })
    recordEvent({ agent: 'shop', kind: 'decision', data: { tool: 'refund', approved: true, edited: true } })
    recordEvent({ agent: 'shop', kind: 'decision', data: { tool: 'refund', approved: false } })
    recordEvent({ agent: 'shop', kind: 'decision', by: 'guard', data: { tool: 'refund', approved: false, guard: true } })
    const of = (outcome: 'approved' | 'edited' | 'denied' | 'guard') => listEvents({ kind: 'decision', outcome }).length
    expect([of('approved'), of('edited'), of('denied'), of('guard')]).toEqual([1, 1, 1, 1])
  })

  it("records a guard's block in a run as a decision", async () => {
    const tool: ToolDefinition = { name: 'refund', description: 'r', input_schema: { type: 'object' }, execute: vi.fn(async () => 'ok') }
    const config: AgentConfig = { name: 'shop', systemPrompt: 't', tools: [tool], rules: [], defaultDecision: 'allow', hooks: { beforeToolCall: () => ({ action: 'deny', reason: 'order already refunded' }) } }
    let turn = 0
    const model: ModelCall = vi.fn(async () => (++turn === 1 ? ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu', name: 'refund', input: {} }] } as ModelResponse) : ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] } as ModelResponse)))
    await runAgent(config, model, 'refund')
    const [event] = listEvents({ kind: 'decision', outcome: 'guard' })
    expect(event).toMatchObject({ agent: 'shop', by: 'guard', data: { tool: 'refund', approved: false, guard: true, reason: 'order already refunded' } })
  })

  it('checks the log as the page opens, and offers JSON beside CSV', () => {
    expect(auditPageHtml).toContain('setTimeout(verifyLog, 0)')
    expect(auditPageHtml).toContain('id="auExportJson"')
    expect(auditPageHtml).toContain('Blocked by a guard')
    for (const s of [...auditPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])) expect(() => new Function(s)).not.toThrow()
  })
})

const run = (over: Partial<WorkflowRun>): WorkflowRun => ({ run_id: 'r1', agent: 'shop', workflow_id: 'w', source: 'webhook', status: 'awaiting_approval', started_at: '2026-12-01T00:00:00.000Z', message: 'm', session_id: 's1', ...over }) as WorkflowRun
const pending = (over: Partial<InboxPending>): InboxPending => ({ pendingId: 'p1', kind: 'approval', tool: 'refund', args: { amount: 80 }, reason: 'asks', sessionId: 's1', createdAt: '2026-12-01T00:00:00.000Z', agent: 'shop', ...over })
const deps = (runs: WorkflowRun[], open: InboxPending[]): InboxDeps => ({ runs: async () => runs, pending: async () => open, history: async () => [], workflowTitle: () => 'Refunds', agentLabel: (a: string) => a } as unknown as InboxDeps)

describe('Inbox filters and keys', () => {
  it('filters waiting approvals by impact and agent, and lists the agents', async () => {
    const runs = [run({ run_id: 'a', session_id: 's1' }), run({ run_id: 'b', session_id: 's2', agent: 'ops' })]
    const open = [pending({ sessionId: 's1', preview: { summary: 'Refund $80', impact: 'high' } } as never), pending({ pendingId: 'p2', sessionId: 's2', agent: 'ops', preview: { summary: 'x', impact: 'low' } } as never)]
    const now = Date.parse('2026-12-02T00:00:00.000Z')
    expect((await listInbox(deps(runs, open), { view: 'needs', impact: 'high', now })).items.map((i) => i.id)).toEqual(['a'])
    expect((await listInbox(deps(runs, open), { view: 'needs', agent: 'ops', now })).items.map((i) => i.id)).toEqual(['b'])
    expect((await listInbox(deps(runs, open), { view: 'needs', now })).agents.map((a) => a.name).sort()).toEqual(['ops', 'shop'])
  })

  it("won't approve a high-impact item with a bare A", () => {
    expect(inboxPageHtml).toContain("card.getAttribute('data-impact') === 'high' && !ev.shiftKey")
    expect(inboxPageHtml).toContain('<details class="ib-raw-args" open>')
    for (const s of [...inboxPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])) expect(() => new Function(s)).not.toThrow()
  })
})

describe('Raise the auto-approve limit?', () => {
  const rules = [{ name: 'auto', scopePattern: '*/*/*', tool: 'refund', decision: 'allow' as const, when: { field: 'amount', op: 'lte' as const, value: 50 } }]
  const now = Date.parse('2026-12-07T00:00:00.000Z')
  const decisions = (amounts: number[], extra: object = {}) => amounts.map((amount, i) => ({ tool: 'refund', approved: true, at: new Date(now - (amounts.length - i) * 3600_000).toISOString(), args: { amount }, ...extra }))
  const hintsFor = (ds: object[], pack?: string) => limitHints({ runs: [run({ decisions: ds as never })], rulesFor: () => rules, packOf: () => pack, labelOf: (a) => a, now })

  it('suggests raising it after 10 approvals in a narrow range above it, linking to the Pack', () => {
    const [h] = hintsFor(decisions([60, 75, 80, 90, 62, 70, 88, 95, 72, 81]), '@loopengine-co/agent-shopify-support')
    expect(h).toMatchObject({ tool: 'refund', field: 'amount', limit: 50, suggested: 95, approvals: 10, href: '/agents/config?agent=shop&tab=abilities' })
  })

  it("doesn't suggest it on too few, a denial or change in the streak, or a wide range", () => {
    expect(hintsFor(decisions([60, 70, 80]))).toEqual([])
    const streak = decisions([60, 75, 80, 90, 62, 70, 88, 95, 72, 81])
    streak[8] = { ...streak[8], approved: false }
    expect(hintsFor(streak)).toEqual([])
    expect(hintsFor(decisions([60, 75, 80, 90, 62, 70, 88, 400, 72, 81]))).toEqual([])
  })
})

describe('Channels & API', () => {
  it('lists deliveries newest first, by host only', () => {
    const view = channelsOverview({
      agents: [{ name: 'shop', label: 'Shop', dir }],
      triggers: [],
      workflowTitle: () => 'Refunds',
      runs: [run({ callbacks: [{ event: 'run.finished', delivered: false, attempts: 4, status_code: 500, error: 'It answered 500.', at: '2026-12-01T01:00:00.000Z', duration_ms: 120 }] } as never)],
      notifierDeliveries: [{ at: '2026-12-01T02:00:00.000Z', agent: 'shop', kind: 'approval' as never, url: 'https://hooks.example.com/t/secret-123', attempt: 1, ok: true, status: 200 }],
      callbackHost: () => 'app.example.com',
    })
    expect(view.deliveries.map((d) => [d.kind, d.host, d.ok])).toEqual([['messaging', 'hooks.example.com', true], ['callback', 'app.example.com', false]])
    expect(JSON.stringify(view)).not.toContain('secret-123')
    expect(channelsPageHtml).toContain('function startSnippet(')
    for (const s of [...channelsPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])) expect(() => new Function(s)).not.toThrow()
  })
})
