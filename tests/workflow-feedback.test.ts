import { describe, expect, it } from 'vitest'
import { createFeedbackToken, verifyFeedbackToken } from '#core/approval-links.js'
import { feedbackSummary, isActionable, suggestImprovements } from '#web/workflow-feedback.js'
import { feedbackSourceOf, runFeedbackFrom } from '#web/workflow-evidence.js'
import type { WorkflowRun } from '#core/workflow-runs.js'

const run = (id: string, over: Partial<WorkflowRun> = {}): WorkflowRun => ({
  run_id: id, agent: 'cs', workflow_id: 'refunds', source: 'api', status: 'done', started_at: '2026-11-20T10:00:00.000Z', message: 'm', session_id: 's' + id, result: 'Refunded $84.', ...over,
})

describe('feedback links', () => {
  it('name the run, its agent and where they were sent, and refuse a changed or expired one', () => {
    const token = createFeedbackToken('cs', 'r1', 'slack', 1_000)
    expect(verifyFeedbackToken(token, 2_000)).toEqual({ runId: 'r1', agent: 'cs', source: 'slack' })
    const [body, sig] = token.split('.')
    const forged = Buffer.from(JSON.stringify({ f: 'r2', a: 'cs', s: 'slack', exp: 9e15 })).toString('base64url')
    expect(verifyFeedbackToken(`${forged}.${sig}`, 2_000)).toBeNull()
    expect(verifyFeedbackToken(`${body}.x${sig}`, 2_000)).toBeNull()
    expect(verifyFeedbackToken(token, 1_000 + 31 * 86_400_000)).toBeNull()
  })
})

describe('feedback on a run', () => {
  it('keeps where it came from and who gave it, and how much the result was changed', () => {
    const f = runFeedbackFrom(run('1'), { verdict: 'bad', note: 'Say the order number', final: 'Refunded $84 for order 12.' }, { source: 'inbox', by: 'ana@shop.com' })
    expect(f).toMatchObject({ verdict: 'bad', note: 'Say the order number', source: 'inbox', by: 'ana@shop.com' })
    expect(f.edit).not.toBe('none')
    expect(feedbackSourceOf('telegram')).toBe('telegram')
    expect(feedbackSourceOf('fax')).toBeUndefined()
  })
})

describe('a workflow’s feedback', () => {
  const runs = [
    run('1', { feedback: { verdict: 'good', edit: 'none', source: 'slack', at: '2026-11-21T00:00:00Z' } }),
    run('2', { feedback: { verdict: 'bad', note: 'Too long', source: 'inbox', by: 'ana', at: '2026-11-22T00:00:00Z' } }),
    run('3', { feedback: { final: 'Refunded $84 for order 12.', edit: 'light', source: 'api', at: '2026-11-23T00:00:00Z' } }),
    run('4'),
    run('5', { status: 'error' }),
  ]
  it('counts what people said and where it came from, newest first', () => {
    const s = feedbackSummary(runs, 30)
    expect(s).toMatchObject({ days: 30, runs: 4, total: 3, good: 1, bad: 1, edited: 1, overruled: 0, repeated: 0, actionable: 2, sources: { slack: 1, inbox: 1, api: 1 } })
    expect(s.items.map((i) => i.runId)).toEqual(['3', '2', '1'])
    expect(s.items[0].final).toContain('order 12')
    expect(isActionable({ verdict: 'good' })).toBe(false)
    expect(isActionable({ verdict: 'good', note: 'but shorter' })).toBe(true)
  })

  it('suggests changes from the feedback worth learning from', async () => {
    let asked = ''
    const model = async (messages: { content: unknown }[]) => {
      asked = String(messages[0].content)
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Here: {"summary":"Results run long.","changes":[{"what":"Keep replies under 80 words","why":"Marked too long"}],"instructions":"Refund the order.\\nKeep replies under 80 words.","open":["What is the refund window?"]}' }] }
    }
    const s = feedbackSummary(runs, 30)
    const sg = await suggestImprovements(model as never, { title: 'Refunds', instructions: 'Refund the order.', tools: [], items: s.items })
    expect(asked).toContain('Too long')
    expect(asked).toContain('order 12')
    expect(sg.instructions).toContain('under 80 words')
    expect(sg.changes).toEqual([{ what: 'Keep replies under 80 words', why: 'Marked too long' }])
    expect(sg.open).toEqual(['What is the refund window?'])
    expect(sg.basedOn).toBe(3)
  })

  it('refuses when there is nothing to learn from', async () => {
    const model = async () => ({ stop_reason: 'end_turn', content: [] })
    await expect(suggestImprovements(model as never, { title: 'R', instructions: 'x', tools: [], items: feedbackSummary([runs[0]], 30).items })).rejects.toThrow(/no feedback to learn from/)
  })

  it('learns from actions people denied or changed, and questions runs keep asking', () => {
    const s = feedbackSummary([
      run('6', { decisions: [{ tool: 'refund', approved: true, edited: true, before: { amount: 80 }, after: { amount: 48 }, by: 'ana', at: '2026-11-24T00:00:00Z' }, { tool: 'email', approved: true, at: '2026-11-24T00:00:00Z' }] }),
      run('7', { status: 'error', decisions: [{ tool: 'refund', approved: false, reason: 'Check the order first', at: '2026-11-25T00:00:00Z' }], answers: [{ question: 'Which Slack channel?', answer: '#support', at: '2026-11-25T00:00:00Z' }] }),
      run('8', { answers: [{ question: 'which slack channel', answer: '#support', at: '2026-11-26T00:00:00Z' }] }),
      run('9', { answers: [{ question: 'What tone?', answer: 'Warm', at: '2026-11-26T00:00:00Z' }] }),
    ], 30)
    expect(s).toMatchObject({ runs: 3, total: 0, overruled: 2, repeated: 1, actionable: 3 })
    expect(s.items.map((i) => i.runId)).toEqual(['8', '7', '6'])
    expect(s.items[2].decisions).toEqual([{ tool: 'refund', approved: true, edited: true, before: '{"amount":80}', after: '{"amount":48}', by: 'ana', at: '2026-11-24T00:00:00Z' }])
    expect(s.items[1].answers?.[0]).toMatchObject({ question: 'Which Slack channel?', asked: 2 })
  })

  it('is ready to act on with two strong signals, or one strong and two weak, from two runs, since the version', () => {
    const bad = (id: string, at: string, note?: string) => run(id, { feedback: { verdict: 'bad', ...(note ? { note } : {}), at } })
    expect(feedbackSummary([bad('1', '2026-11-21T00:00:00Z', 'Too long')], 30).readiness).toMatchObject({ ready: false, strong: 1, runs: 1 })
    expect(feedbackSummary([bad('1', '2026-11-21T00:00:00Z', 'Too long'), bad('2', '2026-11-22T00:00:00Z', 'Wrong order')], 30).readiness).toMatchObject({ ready: true, strong: 2, runs: 2 })
    expect(feedbackSummary([bad('1', '2026-11-21T00:00:00Z', 'Too long'), bad('2', '2026-11-22T00:00:00Z')], 30).readiness).toMatchObject({ ready: false, strong: 1, weak: 1 })
    expect(feedbackSummary([bad('1', '2026-11-21T00:00:00Z', 'Too long'), bad('2', '2026-11-22T00:00:00Z'), bad('3', '2026-11-23T00:00:00Z')], 30).readiness.ready).toBe(true)
    // Two strong signals in one run aren't enough.
    const oneRun = run('1', { feedback: { verdict: 'bad', note: 'x', at: '2026-11-21T00:00:00Z' }, decisions: [{ tool: 'refund', approved: false, reason: 'No', at: '2026-11-21T00:00:00Z' }] })
    expect(feedbackSummary([oneRun], 30).readiness).toMatchObject({ ready: false, strong: 2, runs: 1 })
    // Only what came after the current version counts.
    const both = [bad('1', '2026-11-21T00:00:00Z', 'Too long'), bad('2', '2026-11-22T00:00:00Z', 'Wrong order')]
    expect(feedbackSummary(both, 30, '2026-11-21T12:00:00Z').readiness).toMatchObject({ ready: false, strong: 1, runs: 1, since: '2026-11-21T12:00:00Z' })
  })

  it('shows the model the actions changed or denied and the questions asked again', async () => {
    let asked = ''
    const model = async (messages: { content: unknown }[]) => {
      asked = String(messages[0].content)
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"summary":"s","changes":[],"instructions":"Refund the order.","open":[]}' }] }
    }
    const s = feedbackSummary([
      run('6', { decisions: [{ tool: 'refund', approved: false, reason: 'Check the order first', at: '2026-11-24T00:00:00Z' }] }),
      run('7', { answers: [{ question: 'Which channel?', answer: '#support', at: '2026-11-25T00:00:00Z' }] }),
      run('8', { answers: [{ question: 'Which channel?', answer: '#support', at: '2026-11-26T00:00:00Z' }] }),
    ], 30)
    await suggestImprovements(model as never, { title: 'Refunds', instructions: 'Refund the order.', tools: [], items: s.items })
    expect(asked).toContain('<action tool="refund" denied="yes">Check the order first</action>')
    expect(asked).toContain('<question asked_by_runs="2"><asked>Which channel?</asked><answer>#support</answer></question>')
    expect(asked).not.toContain('<feedback')
  })

  it('remembers for next time only what it can: a note or a changed result', () => {
    expect(runFeedbackFrom(run('1'), { verdict: 'bad', note: 'Keep the order number', remember: true })).toMatchObject({ remember: true, note: 'Keep the order number' })
    // A form's checkbox.
    expect(runFeedbackFrom(run('1'), { verdict: 'bad', final: 'Refunded $84 for order 12.', remember: 'on' })).toMatchObject({ remember: true })
    expect(() => runFeedbackFrom(run('1'), { verdict: 'bad', remember: true })).toThrow(/Say what to remember/)
    expect(() => runFeedbackFrom(run('1'), { verdict: 'good', final: 'Refunded $84.', remember: true })).toThrow(/Say what to remember/)
    expect(runFeedbackFrom(run('1'), { verdict: 'bad', note: 'x' }).remember).toBeUndefined()
  })

  it('is ready to act on with one piece asked to be remembered, and tells the model it is a rule', async () => {
    const one = [run('1', { feedback: { verdict: 'bad', note: 'Keep the order number', remember: true, at: '2026-11-21T00:00:00Z' } })]
    const s = feedbackSummary(one, 30)
    expect(s.readiness).toMatchObject({ ready: true, strong: 1, runs: 1 })
    expect(s.readiness.signals[0]).toMatchObject({ remember: true, note: 'Keep the order number' })
    expect(s.items[0]!.remember).toBe(true)
    // Without it, the same piece isn't enough.
    expect(feedbackSummary([run('1', { feedback: { verdict: 'bad', note: 'Keep the order number', at: '2026-11-21T00:00:00Z' } })], 30).readiness.ready).toBe(false)
    let asked = ''
    const model = async (messages: { content: unknown }[], system: string) => {
      asked = String(messages[0].content) + system
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"summary":"s","changes":[],"instructions":"Refund the order.","open":[]}' }] }
    }
    await suggestImprovements(model as never, { title: 'Refunds', instructions: 'Refund the order.', tools: [], items: s.items })
    expect(asked).toContain('remember="yes">Keep the order number</feedback>')
    expect(asked).toContain('make it part of the prompt as a general rule, even when it')
  })

  it('is worth improving only with a share of runs flagged, one problem, and a settled version', () => {
    const NOW = Date.parse('2026-12-02T00:00:00Z')
    const bad = (id: string, note?: string) => run(id, { started_at: '2026-11-25T00:00:00Z', feedback: { verdict: 'bad', ...(note ? { note } : {}), at: '2026-11-25T01:00:00Z' } })
    const fine = (id: string) => run(id, { started_at: '2026-11-25T00:00:00Z' })
    const since = '2026-11-20T00:00:00Z'
    // Two of three runs flagged, the same kind of problem, the version 12 days old.
    expect(feedbackSummary([bad('1', 'Too long'), bad('2', 'Shorter please'), fine('3')], 30, since, NOW).readiness).toMatchObject({ ready: true, runsSince: 3, pattern: '2 results flagged' })
    // Two of 100 runs: noise.
    const many = [bad('1', 'Too long'), bad('2', 'Shorter please'), ...Array.from({ length: 98 }, (_, i) => fine(`f${i}`))]
    expect(feedbackSummary(many, 30, since, NOW).readiness).toMatchObject({ ready: false, why: '2 runs of 100 flagged: needs 5' })
    // A refund changed twice: one tool, one problem.
    const refund = (id: string, at: string) => run(id, { started_at: at, decisions: [{ tool: 'issue_refund', approved: true, edited: true, before: { a: 80 }, after: { a: 48 }, at }] })
    expect(feedbackSummary([refund('1', '2026-11-25T00:00:00Z'), refund('2', '2026-11-26T00:00:00Z')], 30, since, NOW).readiness).toMatchObject({ ready: true, pattern: 'issue_refund changed or denied 2 times' })
    // A refund changed and a send denied: two different problems.
    const deny = run('2', { started_at: '2026-11-26T00:00:00Z', decisions: [{ tool: 'send_email', approved: false, reason: 'Not yet', at: '2026-11-26T00:00:00Z' }] })
    expect(feedbackSummary([refund('1', '2026-11-25T00:00:00Z'), deny], 30, since, NOW).readiness).toMatchObject({ ready: false, why: "the feedback doesn't point to one problem yet" })
    // A version published a day ago isn't judged yet.
    const fresh = (id: string, note: string) => run(id, { started_at: '2026-12-01T06:00:00Z', feedback: { verdict: 'bad', note, at: '2026-12-01T07:00:00Z' } })
    expect(feedbackSummary([fresh('1', 'Too long'), fresh('2', 'Shorter please')], 30, '2026-12-01T00:00:00Z', NOW).readiness).toMatchObject({ ready: false, why: "the version is 1 day old: it runs 3 days before it's judged" })
    // Not enough signals at all.
    expect(feedbackSummary([bad('1')], 30, since, NOW).readiness.why).toBe('1 signal so far: needs two strong ones, or one strong and two weak')
    // Asked to remember: none of that applies.
    const remembered = run('1', { started_at: '2026-12-01T12:00:00Z', feedback: { verdict: 'bad', note: 'Keep the order number', remember: true, at: '2026-12-01T13:00:00Z' } })
    expect(feedbackSummary([remembered, ...Array.from({ length: 98 }, (_, i) => fine(`f${i}`))], 30, '2026-12-01T00:00:00Z', NOW).readiness.ready).toBe(true)
  })
})

