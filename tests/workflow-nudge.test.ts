import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { agentAutoImproveChannels, readAgentJob, setAgentAutoImprove, setAgentDelivery } from '#core/agent-jobs.js'
import { listInbox } from '#web/inbox-admin.js'
import { agentFeedbackSummary, type FeedbackReadiness } from '#web/agent-feedback.js'
import { MORE_AFTER_CLOSE, autoPublishableAgentDraft, closeAgentNudge, flaggedText, isAgentNudgeOpen, agentNudgePayload, agentNudgeText, preparedAgentDraftText, shouldNudgeAgent, WEEK, type AgentNudgeRecord, type PreparedAgentDraft } from '#web/agent-nudge.js'
import { AgentRunner, type AgentRun } from '#core/agent-runs.js'

const run = (id: string, over: Partial<AgentRun> = {}): AgentRun => ({
  run_id: id, agent: 'cs', workflow_id: 'refunds', source: 'api', status: 'done', started_at: '2026-11-20T10:00:00.000Z', message: 'm', session_id: 's' + id, result: 'Refunded $84.', ...over,
})

const ready = (): FeedbackReadiness => agentFeedbackSummary([
  run('1', { decisions: [{ tool: 'issue_refund', approved: true, edited: true, before: { amount: 80 }, after: { amount: 48 }, at: '2026-11-21T00:00:00Z' }] }),
  run('2', { feedback: { verdict: 'bad', note: 'Keep the order number', at: '2026-11-22T00:00:00Z' } }),
], 30).readiness

// Two results flagged: one problem, worth improving.
const worth = (): FeedbackReadiness => agentFeedbackSummary([
  run('1', { feedback: { verdict: 'bad', note: 'Keep the order number', at: '2026-11-21T00:00:00Z' } }),
  run('2', { feedback: { verdict: 'bad', note: 'Say the order number', at: '2026-11-22T00:00:00Z' } }),
], 30).readiness

const NOW = Date.parse('2026-11-30T00:00:00Z')
const sent = (over: Partial<AgentNudgeRecord> = {}): AgentNudgeRecord => ({ version: 3, sentAt: '2026-11-28T00:00:00Z', signals: 2, open: true, summary: 's', sentTo: ['inbox'], ...over })

describe('a nudge to improve a workflow', () => {
  it('goes once there is enough feedback, once per version, at most once a day', () => {
    // A changed refund and an unrelated note: no one problem yet.
    expect(ready()).toMatchObject({ ready: false, why: "the feedback doesn't point to one problem yet" })
    const r = worth()
    expect(r).toMatchObject({ ready: true, strong: 2, runs: 2, pattern: '2 results flagged' })
    expect(shouldNudgeAgent({ ...r, ready: false }, undefined, 3, NOW)).toBe(false)
    expect(shouldNudgeAgent(r, undefined, 3, NOW)).toBe(true)
    // Already sent for this version, and still open.
    expect(shouldNudgeAgent(r, sent(), 3, NOW)).toBe(false)
    // A new version.
    expect(shouldNudgeAgent(r, sent(), 4, NOW)).toBe(true)
    // But not twice in a day.
    expect(shouldNudgeAgent(r, sent({ sentAt: '2026-11-29T12:00:00Z' }), 4, NOW)).toBe(false)
  })

  it('after not now, goes again only with more feedback', () => {
    const closed = closeAgentNudge(sent(), 2, new Date('2026-11-28T01:00:00Z'))
    expect(closed).toMatchObject({ open: false, closedSignals: 2 })
    expect(isAgentNudgeOpen(closed, 3)).toBe(false)
    expect(isAgentNudgeOpen(sent(), 3)).toBe(true)
    expect(isAgentNudgeOpen(sent(), 4)).toBe(false)
    const r = worth()
    expect(shouldNudgeAgent(r, closed, 3, NOW)).toBe(false)
    const more = { ...r, weak: r.weak + MORE_AFTER_CLOSE }
    expect(shouldNudgeAgent(more, closed, 3, NOW)).toBe(true)
    // Or someone asked it to remember something since.
    const asked = { ...r, signals: [{ runId: '9', kind: 'result_needs_work' as const, strength: 'strong' as const, at: '2026-11-29T00:00:00Z', note: 'Sign it', remember: true }, ...r.signals] }
    expect(shouldNudgeAgent(asked, closed, 3, NOW)).toBe(true)
  })

  it('says what people flagged and links to review it', () => {
    const r = ready()
    expect(flaggedText(r.signals)).toBe('1 action changed before it ran, 1 result marked needs work')
    const m = agentNudgeText({ title: 'Refunds', version: 3, readiness: r, reviewUrl: 'https://le.example/agents/config?wtab=feedback' })
    expect(m.text).toContain('*Refunds* has enough feedback to improve since v3: 1 action changed before it ran, 1 result marked needs work.')
    expect(m.text).toContain('“Keep the order number”')
    expect(m.text).toContain('[Review suggested changes](https://le.example/agents/config?wtab=feedback)')
    expect(m.summary).toBe('Enough feedback to improve since v3: 1 action changed before it ran, 1 result marked needs work. “Keep the order number”')
  })

  it('leads with what someone asked it to remember', () => {
    const r = agentFeedbackSummary([run('1', { feedback: { verdict: 'bad', note: 'Keep the order number', remember: true, at: '2026-11-22T00:00:00Z' } })], 30).readiness
    const m = agentNudgeText({ title: 'Refunds', version: 3, readiness: r, reviewUrl: 'https://le.example/f' })
    expect(m.summary).toBe('Asked to remember for next time: \u201cKeep the order number\u201d')
    expect(m.text).toBe('*Refunds*: someone asked it to remember for next time: \u201cKeep the order number\u201d\n[Review suggested changes](https://le.example/f)')
    expect(agentNudgePayload({ agent: 'cs', workflowId: 'refunds', title: 'Refunds', readiness: r }).signals).toEqual([expect.objectContaining({ remember: true })])
  })

  it('says how a prepared draft did: ready to publish, not ready, or untested', () => {
    const p = (over: Partial<PreparedAgentDraft>): PreparedAgentDraft => ({ state: 'passed', version: 3, changes: ['Keep it under 200 words'], open: [], better: 2, same: 1, worse: 0, mixed: 0, total: 3, flagged: 2, flaggedBetter: 2, ...over })
    const passed = preparedAgentDraftText({ title: 'Daily digest', version: 3, prepared: p({}), reviewUrl: 'https://le.example/e' })
    expect(passed.summary).toBe('Draft ready from feedback since v3: better on 2 of 2 flagged runs, worse on none of 3 eval cases. It changes one thing: Keep it under 200 words.')
    expect(passed.text).toBe('*Daily digest*: draft ready from feedback since v3: better on 2 of 2 flagged runs, worse on none of 3 eval cases. It changes one thing: Keep it under 200 words.\n[Review and publish](https://le.example/e)')
    const failed = preparedAgentDraftText({ title: 'Daily digest', version: 3, prepared: p({ state: 'failed', worse: 1, open: ['Which currency for UK customers?'] }) })
    expect(failed.summary).toBe("A draft from feedback since v3 isn't ready: worse on 1 of 3 eval cases. It changes one thing: Keep it under 200 words. Only you can answer: Which currency for UK customers?")
    expect(preparedAgentDraftText({ title: 'D', version: 3, prepared: p({ state: 'failed', better: 0, same: 3, flaggedBetter: 0 }) }).summary).toContain("isn't ready: no better on any of 3 eval cases")
    expect(preparedAgentDraftText({ title: 'D', version: 3, prepared: p({ state: 'untested', total: 0 }) }).summary).toBe('Draft ready from feedback since v3, not evaluated: it has no eval cases to evaluate it on. It changes one thing: Keep it under 200 words.')
  })

  it('publishes a draft on its own only when every check holds', () => {
    const p = (over: Partial<PreparedAgentDraft>): PreparedAgentDraft => ({ state: 'passed', changes: ['Keep it under 200 words'], open: [], better: 3, same: 2, worse: 0, mixed: 0, total: 5, flagged: 3, flaggedBetter: 3, ...over })
    expect(autoPublishableAgentDraft(p({}), ['instructions'])).toBeUndefined()
    expect(autoPublishableAgentDraft(p({ state: 'failed' }), ['instructions'])).toBe('it did not pass its evaluation')
    expect(autoPublishableAgentDraft(p({ open: ['Which currency?'] }), ['instructions'])).toBe('it has questions only a person can answer')
    expect(autoPublishableAgentDraft(p({ flaggedBetter: 1 }), ['instructions'])).toBe('it is not better on the flagged runs')
    expect(autoPublishableAgentDraft(p({ total: 4 }), ['instructions'])).toBe('it was evaluated on fewer than 2 other cases')
    expect(autoPublishableAgentDraft(p({}), ['instructions', 'model'])).toBe('it changes more than the instructions')
  })

  it('gives an app each signal, and where to get the suggestions', () => {
    const p = agentNudgePayload({ agent: 'cs', workflowId: 'refunds', title: 'Refunds', version: 3, readiness: ready() })
    expect(p).toMatchObject({ event: 'workflow.ready_to_improve', agent: 'cs', workflow_id: 'refunds', version: 3, readiness: { strong: 2, weak: 0, runs: 2 }, improve_path: '/agents/cs/workflows/refunds/improve' })
    expect(p.signals).toEqual([
      { run_id: '2', kind: 'result_needs_work', strength: 'strong', at: '2026-11-22T00:00:00Z', note: 'Keep the order number' },
      { run_id: '1', kind: 'action_changed', strength: 'strong', at: '2026-11-21T00:00:00Z', tool: 'issue_refund' },
    ])
  })

  it('shows in the Inbox as needing a person, until closed', async () => {
    const { items, open, counts } = await listInbox({
      runs: async () => [], pending: async () => [], history: async () => [], workflowTitle: () => 'Refunds',
      nudges: () => [{ agent: 'cs', workflowId: 'refunds', sentAt: '2026-11-28T00:00:00Z', summary: 'Enough feedback to improve since v3.' }],
    }, { view: 'needs' })
    expect(open).toBe(1)
    expect(counts.needs).toBe(1)
    expect(items[0]).toMatchObject({ id: 'i-cs/refunds', title: 'Refunds', workflowId: 'refunds', state: 'needs', waiting: ['improve'], outcome: 'Ready to improve' })
  })
})

describe('where a workflow sends its nudges', () => {
  let dir: string
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('keeps only the ones turned off, in its front matter', () => {
    dir = mkdtempSync(join(tmpdir(), 'le-nudge-'))
    mkdirSync(join(dir, 'skills', 'refunds'), { recursive: true })
    const file = join(dir, 'skills', 'refunds', 'SKILL.md')
    writeFileSync(file, '---\nname: refunds\ndescription: refunds\nworkflow: true\ntitle: Refunds\n---\n\nRefund the order.\n')
    expect(readAgentJob(dir, 'refunds')?.improveNudges).toBeUndefined()
    // Your app: off by default without an address for it.
    expect(agentAutoImproveChannels(readAgentJob(dir, 'refunds')!)).toEqual({ inbox: true, chat: true, app: false, autoPublish: false, autoImprove: true, cadence: 'weekly' })
    setAgentAutoImprove(dir, 'refunds', { inbox: true, chat: false, app: false })
    expect(readAgentJob(dir, 'refunds')?.improveNudges).toEqual({ inbox: true, chat: false, autoPublish: false })
    setAgentAutoImprove(dir, 'refunds', { inbox: true, chat: false, app: true })
    expect(readAgentJob(dir, 'refunds')?.improveNudges).toEqual({ inbox: true, chat: false, app: true, autoPublish: false })
    // Publishing on its own is off unless set.
    setAgentAutoImprove(dir, 'refunds', { autoPublish: true })
    expect(readAgentJob(dir, 'refunds')?.improveNudges).toEqual({ inbox: true, chat: true, autoPublish: true })
    expect(readFileSync(file, 'utf8')).toContain('auto_publish: true')
    expect(readFileSync(file, 'utf8')).toContain('improve_nudges:')
    expect(readAgentJob(dir, 'refunds')?.instructions).toBe('Refund the order.')
    setAgentAutoImprove(dir, 'refunds', {})
    expect(readAgentJob(dir, 'refunds')?.improveNudges).toBeUndefined()
    expect(readFileSync(file, 'utf8')).not.toContain('improve_nudges')
  })

  it('improves on its own weekly by default; continuously, or off, which turns Auto-publish off too', () => {
    dir = mkdtempSync(join(tmpdir(), 'le-nudge-'))
    mkdirSync(join(dir, 'skills', 'refunds'), { recursive: true })
    const file = join(dir, 'skills', 'refunds', 'SKILL.md')
    writeFileSync(file, '---\nname: refunds\ndescription: refunds\nworkflow: true\ntitle: Refunds\n---\n\nRefund the order.\n')
    expect(agentAutoImproveChannels(readAgentJob(dir, 'refunds')!)).toMatchObject({ autoImprove: true, cadence: 'weekly', autoPublish: false })
    setAgentAutoImprove(dir, 'refunds', { cadence: 'continuous', autoPublish: true })
    expect(readFileSync(file, 'utf8')).toContain('cadence: continuous')
    expect(agentAutoImproveChannels(readAgentJob(dir, 'refunds')!)).toMatchObject({ autoImprove: true, cadence: 'continuous', autoPublish: true })
    // Off: nothing drafted on its own, and nothing published on its own.
    setAgentAutoImprove(dir, 'refunds', { autoImprove: false, autoPublish: true })
    expect(readFileSync(file, 'utf8')).toContain('auto_improve: false')
    expect(readFileSync(file, 'utf8')).not.toContain('auto_publish')
    expect(agentAutoImproveChannels(readAgentJob(dir, 'refunds')!)).toMatchObject({ autoImprove: false, autoPublish: false })
    // A file written with both: Auto-publish still needs Auto-improve.
    writeFileSync(file, '---\nname: refunds\ndescription: refunds\nworkflow: true\ntitle: Refunds\nimprove_nudges:\n  auto_improve: false\n  auto_publish: true\n---\n\nRefund the order.\n')
    expect(agentAutoImproveChannels(readAgentJob(dir, 'refunds')!).autoPublish).toBe(false)
  })

  it('asks again at most once a week when weekly', () => {
    const r = { ready: true, strong: 3, weak: 0, signals: [] } as unknown as Parameters<typeof shouldNudgeAgent>[0]
    const last = { sentAt: '2026-12-01T12:00:00Z', version: 3, open: false, signals: 3 } as unknown as Parameters<typeof shouldNudgeAgent>[1]
    const later = Date.parse('2026-12-04T12:00:00Z')
    expect(shouldNudgeAgent(r, last, 4, later)).toBe(true)
    expect(shouldNudgeAgent(r, last, 4, later, WEEK)).toBe(false)
    expect(shouldNudgeAgent(r, last, 4, Date.parse('2026-12-08T13:00:00Z'), WEEK)).toBe(true)
  })

  it('tells your app by default once the workflow has an address for it', () => {
    dir = mkdtempSync(join(tmpdir(), 'le-nudge-'))
    mkdirSync(join(dir, 'skills', 'refunds'), { recursive: true })
    writeFileSync(join(dir, 'skills', 'refunds', 'SKILL.md'), '---\nname: refunds\ndescription: refunds\nworkflow: true\ntitle: Refunds\n---\n\nRefund the order.\n')
    setAgentDelivery(dir, 'refunds', { callback_url: 'https://example.com/hooks/le' })
    expect(agentAutoImproveChannels(readAgentJob(dir, 'refunds')!).app).toBe(true)
    // Which moments it's told about, and decisions only in the Inbox, kept.
    setAgentDelivery(dir, 'refunds', { callback_url: 'https://example.com/hooks/le', app_events: ['finished'], decisions_to: 'inbox' })
    expect(readAgentJob(dir, 'refunds')?.delivery).toEqual({ callback_url: 'https://example.com/hooks/le', app_events: ['finished'], decisions_to: 'inbox' })
    setAgentAutoImprove(dir, 'refunds', { app: false })
    expect(readAgentJob(dir, 'refunds')?.improveNudges).toEqual({ inbox: true, chat: true, app: false, autoPublish: false })
    expect(agentAutoImproveChannels(readAgentJob(dir, 'refunds')!).app).toBe(false)
  })
})

describe('after feedback on a run', () => {
  it('checks its workflow, and not a run outside one', async () => {
    const seen: string[] = []
    const runner = new AgentRunner({ execute: async () => ({ text: '' }) as never, onFeedback: (r) => { seen.push(r.run_id) } })
    runner.recordFeedback(run('1'), { verdict: 'bad', at: '2026-11-22T00:00:00Z' })
    runner.recordFeedback(run('2', { workflow_id: '' }), { verdict: 'bad', at: '2026-11-22T00:00:00Z' })
    await new Promise((r) => setTimeout(r, 0))
    expect(seen).toEqual(['1'])
  })
})
