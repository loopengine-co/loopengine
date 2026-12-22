import { describe, expect, it } from 'vitest'
import { agentImprovementFocus, agentImprovementOutcome, type ImprovementWatch } from '#web/agent-health.js'
import type { AgentRun } from '#core/agent-runs.js'

let n = 0
const run = (version: number, over: Partial<AgentRun> = {}): AgentRun => ({
  run_id: `r${++n}`, agent: 'cs', workflow_id: 'refunds', source: 'api', status: 'done', started_at: '2026-11-20T10:00:00.000Z', message: 'm', session_id: `s${n}`, versions: { workflow: version }, ...over,
})
const refundChanged = { decisions: [{ tool: 'issue_refund', approved: true, edited: true, before: 80, after: 48, at: 'x' }] }
const watch = (focus: ImprovementWatch['focus']): ImprovementWatch => ({ version: 4, previousVersion: 3, publishedAt: '2026-11-20T00:00:00Z', summary: 'Self-Improve', focus })
const NOW = Date.parse('2026-11-21T00:00:00Z')

describe('what a Self-Improve version was published to fix', () => {
  it('is the tool people kept overruling, a question runs kept asking, results, or general', () => {
    const sig = (kind: string, runId: string, more: object = {}) => ({ kind, runId, ...more })
    expect(agentImprovementFocus([sig('action_changed', 'a', { tool: 'issue_refund' }), sig('action_denied', 'b', { tool: 'issue_refund' }), sig('result_needs_work', 'c')])).toEqual({ kind: 'tool', tool: 'issue_refund' })
    expect(agentImprovementFocus([sig('question_repeated', 'a', { note: 'Which channel?' })])).toEqual({ kind: 'question', question: 'Which channel?' })
    expect(agentImprovementFocus([sig('result_needs_work', 'a'), sig('result_changed', 'b')])).toEqual({ kind: 'results' })
    expect(agentImprovementFocus([sig('result_needs_work', 'a', { remember: true })])).toEqual({ kind: 'general' })
  })
})

describe('how a Self-Improve version is doing', () => {
  // v3: refunds changed on 3 of 10 runs.
  const v3 = [...Array.from({ length: 3 }, () => run(3, refundChanged)), ...Array.from({ length: 7 }, () => run(3))]

  it('watches until it has enough runs or days', () => {
    expect(agentImprovementOutcome([...v3, run(4)], watch({ kind: 'tool', tool: 'issue_refund' }), NOW)).toMatchObject({ status: 'watching', runs: 1, text: 'Watching v4 (1 run so far): checking issue_refund overrides.' })
  })

  it('says it fixed it when the focus dropped by half or to none', () => {
    const v4 = Array.from({ length: 6 }, () => run(4))
    expect(agentImprovementOutcome([...v3, ...v4], watch({ kind: 'tool', tool: 'issue_refund' }), NOW)).toMatchObject({ status: 'improved', rate: 0, previousRate: 0.3, text: 'v4 fixed it: issue_refund overrides dropped 30% → 0% (6 runs).' })
  })

  it("says it hasn't, with enough runs and the focus barely moved", () => {
    const v4 = [run(4, refundChanged), run(4, refundChanged), ...Array.from({ length: 5 }, () => run(4))]
    expect(agentImprovementOutcome([...v3, ...v4], watch({ kind: 'tool', tool: 'issue_refund' }), NOW)).toMatchObject({ status: 'unchanged', text: "v4 hasn't reduced issue_refund overrides yet (30% → 29%, 7 runs)." })
    // After the settle days, even with few runs.
    expect(agentImprovementOutcome([...v3, run(4, refundChanged), run(4)], watch({ kind: 'tool', tool: 'issue_refund' }), Date.parse('2026-11-24T00:00:00Z')).status).toBe('unchanged')
  })

  it('says it got worse as soon as it has three runs, before any fix is judged', () => {
    const v4 = [run(4, { status: 'error' }), run(4), run(4)]
    expect(agentImprovementOutcome([...v3, ...v4], watch({ kind: 'tool', tool: 'issue_refund' }), NOW)).toMatchObject({ status: 'regressed', text: 'v4 got worse: failures jumped 0% → 33% (3 runs).' })
    // Two runs aren't enough to say.
    expect(agentImprovementOutcome([...v3, run(4, { status: 'error' }), run(4)], watch({ kind: 'tool', tool: 'issue_refund' }), NOW).status).toBe('watching')
    // A rate already that high before isn't a regression.
    const failing = Array.from({ length: 4 }, () => run(3, { status: 'error' })).concat(Array.from({ length: 6 }, () => run(3)))
    expect(agentImprovementOutcome([...failing, ...v4], watch({ kind: 'results' }), NOW).status).not.toBe('regressed')
  })

  it('watches results and questions too', () => {
    const bad = { feedback: { verdict: 'bad' as const, at: 'x' } }
    const results = [run(3, bad), run(3, bad), run(3), run(3), ...Array.from({ length: 5 }, () => run(4))]
    expect(agentImprovementOutcome(results, watch({ kind: 'results' }), NOW)).toMatchObject({ status: 'improved', text: 'v4 fixed it: results marked bad or rewritten dropped 50% → 0% (5 runs).' })
    const ask = { answers: [{ question: 'Which channel?', answer: '#ops', at: 'x' }] }
    const questions = [run(3, ask), run(3), ...Array.from({ length: 5 }, () => run(4, { answers: [{ question: 'which channel', answer: '#ops', at: 'x' }] }))]
    expect(agentImprovementOutcome(questions, watch({ kind: 'question', question: 'Which channel?' }), NOW)).toMatchObject({ status: 'unchanged' })
  })
})
