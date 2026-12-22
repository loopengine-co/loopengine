import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AgentRun } from '#core/agent-runs.js'
import { inboxOnlyAllows } from '#core/security/workspace-roles.js'
import { addAgentEvalCase, agentEvalCandidates, evalCaseDetail, type AgentEvals } from '#web/agent-evals.js'

let n = 0
function run(over: Partial<AgentRun> = {}): AgentRun {
  n++
  return { run_id: `r${n}`, agent: 'cs', workflow_id: 'disputes', source: 'webhook', status: 'done', started_at: `2026-11-${String(10 + n).padStart(2, '0')}T00:00:00.000Z`, message: 'm', session_id: `s${n}`, result: 'Submitted.', params: { dispute: `dp_${n}` }, ...over }
}
const none: AgentEvals = { cases: [], rounds: [] }

describe('choosing eval cases', () => {
  it('picks runs worth testing, corrected ones first, then a few typical ones, leaving out saved ones', () => {
    const typical1 = run()
    const denied = run({ decisions: [{ tool: 'submit_evidence', approved: false, at: 'x', reason: 'No photo' }] })
    const changed = run({ decisions: [{ tool: 'refund', approved: true, edited: true, at: 'x', before: { amount: 84 }, after: { amount: 42 } }] })
    const bad = run({ feedback: { verdict: 'bad', note: 'Wrong tone', at: 'x' } })
    const asked = run({ answers: [{ question: 'Which order?', answer: 'EM1', at: 'x' }] })
    const failed = run({ status: 'error', error: 'Stripe timed out', result: undefined })
    const sameInputs = run({ params: typical1.params })
    const savedAlready = run({ decisions: [{ tool: 'submit_evidence', approved: false, at: 'x' }] })
    const picked = agentEvalCandidates([typical1, denied, changed, bad, asked, failed, sameInputs, savedAlready], { ...none, cases: [{ id: 'c1', params: {}, fromRun: savedAlready.run_id, createdAt: 'x' }] })
    expect(picked.map((c) => [c.runId, c.why])).toEqual([
      [denied.run_id, 'denied'], [changed.run_id, 'changed'], [bad.run_id, 'bad'], [asked.run_id, 'asked'], [failed.run_id, 'failed'],
      [sameInputs.run_id, 'typical'],
    ])
    expect(picked[0].detail).toBe('Denied submit_evidence: “No photo”')
    expect(picked[1].detail).toBe('Changed amount 84 → 42 for refund')
  })

  it('saves a case from a run as its inputs and where it came from', () => {
    const dir = mkdtempSync(join(tmpdir(), 'loopengine-cand-'))
    mkdirSync(join(dir, 'skills', 'disputes'), { recursive: true })
    try {
      const r = run({ result: 'Draft', feedback: { edit: 'light', final: 'Draft, fixed by Ana', at: 'x' } })
      const c = addAgentEvalCase(dir, 'disputes', { run: r })
      expect(c).toEqual({ id: c.id, params: r.params, fromRun: r.run_id, createdAt: c.createdAt })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('what an eval case is', () => {
  it('is told from its run: when and how it started, its version, its result, and the tool replies a test replays', () => {
    const r = run({ source: 'schedule', versions: { workflow: 4 }, result: 'Two stories.' })
    const d = evalCaseDetail(r, [{ tool: 'scrape', input: { url: 'https://news.ycombinator.com' }, result: 'x'.repeat(4000) }, { tool: 'search', input: {}, result: 'nope', failed: true }])
    expect(d).toMatchObject({ runId: r.run_id, at: r.started_at, source: 'schedule', version: 4, status: 'done', result: 'Two stories.' })
    expect(d.calls.map((c) => [c.tool, c.reply.length, c.failed])).toEqual([['scrape', 4000, undefined], ['search', 4, true]])
  })
})

describe('runs for approvers and viewers', () => {
  it('open in the Inbox only: there is no case page', () => {
    expect(inboxOnlyAllows('GET', '/inbox/cases/r1')).toBe(true)
    expect(inboxOnlyAllows('GET', '/cases/r1')).toBe(false)
    expect(inboxOnlyAllows('GET', '/audit')).toBe(false)
  })
})
