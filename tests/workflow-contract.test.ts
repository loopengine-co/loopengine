import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readAgentJob, readWorkspacePolicies, setAgentJobFields, agentRunMessage, writeWorkspacePolicies } from '#core/agent-jobs.js'
import { mergeAgentDraftOntoLive, mergeText3Way } from '#web/agent-drafts.js'
import { addAgentEvalCase, approveAgentEvalCase, changeBlock, clearOrphanedEvalRound, COMPARE_PROMPT, evalContextHash, INSTRUCTIONS_PROMPT, resultUsedLiveData, rotatableAgentCases, adoptAgentDraftEvaluation, publishedAgentResults, compareAgentCase, improveAgentFromEvaluation, judgeAgentAgainstInstructions, pickAgentJudge, setAgentJudgeModel, agentChanges, trimSeen, draftAgentEvalStatus, publishAgentCheck, readAgentEvals, runFeedbackFrom, startAgentEvalRound, agentScores, updateAgentEvalCase } from '#web/agent-evals.js'
import type { AgentRun } from '#core/agent-runs.js'
import type { ModelCall } from '#core/run-agent.js'

function agentWithWorkflow(): string {
  const dir = mkdtempSync(join(tmpdir(), 'loopengine-contract-'))
  mkdirSync(join(dir, 'skills', 'reply'), { recursive: true })
  writeFileSync(join(dir, 'skills', 'reply', 'SKILL.md'), '---\nname: reply\ndescription: Draft a reply\nworkflow: true\nparameters:\n  order_number: { description: The order, required: true }\n---\n\nDraft a reply for order $order_number.\n')
  return dir
}

const run = (over: Partial<AgentRun> = {}): AgentRun => ({
  run_id: 'r1', agent: 'cs', workflow_id: 'reply', source: 'api', status: 'done', started_at: '2026-11-14T00:00:00Z', message: 'm', session_id: 's', result: 'Hi Ann, your parcel arrives Friday.', ...over,
})

describe('a workflow contract', () => {
  it('keeps its model and result format, a later edit without them keeps them, and drops an old lookups key', () => {
    const dir = agentWithWorkflow()
    writeFileSync(join(dir, 'skills', 'reply', 'SKILL.md'), '---\nname: reply\ndescription: Draft a reply\nworkflow: true\ngather:\n  - tool: get_order_details\n    input: { order_number: $order_number }\n---\n\nDraft a reply.\n')
    setAgentJobFields(dir, 'reply', { instructions: 'Draft a reply for order $order_number.', model: { provider: 'openai', model: 'gpt-6.1-sol' }, output: 'The draft only.' })
    expect(readAgentJob(dir, 'reply')).toMatchObject({ model: { provider: 'openai', model: 'gpt-6.1-sol' }, output: 'The draft only.' })
    expect(readFileSync(join(dir, 'skills', 'reply', 'SKILL.md'), 'utf8')).not.toContain('gather')
    setAgentJobFields(dir, 'reply', { instructions: 'Draft a short reply for order $order_number.' })
    expect(readAgentJob(dir, 'reply')).toMatchObject({ model: { model: 'gpt-6.1-sol' }, output: 'The draft only.' })
    setAgentJobFields(dir, 'reply', { instructions: 'Draft a reply.', model: null, output: '' })
    const cleared = readAgentJob(dir, 'reply')!
    expect(cleared.model).toBeUndefined()
    expect(cleared.output).toBeUndefined()
  })

  it('orders a run: inputs, instructions, shared policies, then the result format', () => {
    const dir = agentWithWorkflow()
    setAgentJobFields(dir, 'reply', { instructions: 'Draft a reply for order $order_number.', output: 'The draft only.', parameters: { order_number: { description: 'The order', required: true } } })
    const message = agentRunMessage(readAgentJob(dir, 'reply')!, { order_number: 'EM-1' }, { policies: 'Refunds within 30 days.' })
    const at = (text: string) => message.indexOf(text)
    expect(at('order_number: EM-1')).toBeLessThan(at('Draft a reply for order EM-1.'))
    expect(at('Draft a reply for order EM-1.')).toBeLessThan(at('Refunds within 30 days.'))
    expect(at('Refunds within 30 days.')).toBeLessThan(at('The draft only.'))
  })

  it('keeps the workspace policies in policies.md', () => {
    const project = mkdtempSync(join(tmpdir(), 'loopengine-policies-'))
    expect(readWorkspacePolicies(project)).toBe('')
    writeWorkspacePolicies(project, '  Refunds within 30 days.\n')
    expect(readWorkspacePolicies(project)).toBe('Refunds within 30 days.')
  })
})

describe('a workflow evidence', () => {
  it('scores runs: outcomes, approvals and feedback', () => {
    const scores = agentScores([
      run({ decisions: [{ tool: 'send', approved: true, at: '' }, { tool: 'send', approved: false, at: '' }], feedback: { verdict: 'good', edit: 'light', at: '' } }),
      run({ run_id: 'r2', status: 'error' }),
    ])
    expect(scores).toMatchObject({ runs: 2, done: 1, failed: 1, approvals: { approved: 1, refused: 1 }, feedback: { count: 1, good: 1, edits: { light: 1 } } })
  })

  it('measures how much the text actually used was edited', () => {
    expect(runFeedbackFrom(run(), { final: 'Hi Ann, your parcel arrives Friday.' })).toMatchObject({ edit: 'none' })
    expect(runFeedbackFrom(run(), { final: 'Dear Ann, sorry for the wait: we have refunded you in full today.', verdict: 'bad' })).toMatchObject({ edit: 'heavy', verdict: 'bad' })
    expect(() => runFeedbackFrom(run(), {})).toThrow(/final|verdict/)
    expect(() => runFeedbackFrom(run({ status: 'error' }), { verdict: 'good' })).toThrow(/finished/)
  })

  const judgeSays = (text: string): ModelCall => async () => ({ content: [{ type: 'text', text }], stopReason: 'end_turn' } as never)

  it('judges a draft against the published version case by case, one judge call each, telling it what the draft changes in the workflow, reusing published results it has and running it for a case it has none', async () => {
    const dir = agentWithWorkflow()
    const a = addAgentEvalCase(dir, 'reply', { params: { order_number: 'EM-1' } })
    const b = addAgentEvalCase(dir, 'reply', { params: { order_number: 'EM-2' } })
    const asked: string[] = []
    const verdicts: Record<string, string> = { 'EM-1': 'better', 'EM-2': 'worse' }
    const judge: ModelCall = async (messages) => {
      const text = String(messages[0]!.content)
      asked.push(text)
      const order = /EM-\d/.exec(text)![0]
      return judgeSays(JSON.stringify({ verdict: verdicts[order], summary: `On ${order}.`, better: order === 'EM-1' ? ['Gives the tracking number'] : [], worse: order === 'EM-2' ? ['Drops the signature'] : [], draft_misses: order === 'EM-2' ? [{ rule: 'Sign it', why: 'No signature.' }] : [], published_misses: [] }))([], '', [])
    }
    const stages: string[] = []
    const publishedRuns: string[] = []
    const savedAt = '2026-11-28T10:00:00.000Z'
    const round = await startAgentEvalRound({
      agentDir: dir, workflowId: 'reply', model: 'm', judgeLabel: 'j', judge, draft: { savedAt }, workflowVersion: 4,
      workflow: { instructions: 'Reply about $order_number with its tracking number.', parameters: { order_number: { description: 'The order', required: true } }, output: 'The reply only.', model: 'openai gpt-6' },
      baseline: {
        workflow: { instructions: 'Reply about $order_number.', parameters: { order_number: { description: 'The order', required: true } }, model: 'anthropic claude-sonnet-5-5' },
        reuse: { [a.id]: { result: 'Published reply for EM-1', tools: [] } },
        runCase: async ({ params }) => { publishedRuns.push(params.order_number!); return { result: `Published reply for ${params.order_number}`, tools: [] } },
      },
      runCase: async ({ params }) => {
        stages.push(readAgentEvals(dir, 'reply').running!.stage!)
        return { result: `Draft reply for ${params.order_number}`, tools: ['lookup_order'], seen: [{ tool: 'lookup_order', input: { order: params.order_number }, output: 'Tracking 1Z9' }] }
      },
    })
    // EM-1's published result was had; EM-2's was run.
    expect(publishedRuns).toEqual(['EM-2'])
    expect(asked).toHaveLength(2)
    // The judge sees what the draft changes, both workflows with this case's
    // inputs, both results, and the tool replies.
    expect(asked[0]).toContain('What the draft changes: instructions, result format, model')
    expect(asked[0]).toContain('<draft_workflow>\n<instructions>\nReply about EM-1 with its tracking number.')
    expect(asked[0]).toContain('<published_workflow>\n<instructions>\nReply about EM-1.')
    expect(asked[0]).toContain('<inputs>\n- order_number (required): The order\n</inputs>')
    expect(asked[0]).toContain('<result_format>\nThe reply only.\n</result_format>')
    expect(asked[0]).toContain('<model>anthropic claude-sonnet-5-5</model>')
    expect(asked[0]).toContain('Published reply for EM-1')
    expect(asked[0]).toContain('Draft reply for EM-1')
    expect(asked[0]).toContain('Tracking 1Z9')
    expect(stages).toEqual(['run', 'run'])
    expect(round).toMatchObject({ mode: 'compare', draft: { savedAt }, workflowVersion: 4 })
    expect(round.cases.map((c) => c.judgment!.verdict)).toEqual(['better', 'worse'])
    expect(round.cases[1]).toMatchObject({ judgment: { worse: ['Drops the signature'], misses: [{ rule: 'Sign it' }] }, published: { result: 'Published reply for EM-2' } })
    expect(readAgentEvals(dir, 'reply').running).toBeUndefined()
    // Worse on case 2: it can't pass a rule that needs it to.
    expect(draftAgentEvalStatus(readAgentEvals(dir, 'reply'), savedAt)).toMatchObject({ state: 'broken', broken: [2], verdicts: { better: 1, worse: 1 }, publishedVersion: 4 })
    expect(draftAgentEvalStatus(readAgentEvals(dir, 'reply'), '2026-11-28T11:00:00.000Z').state).toBe('stale')
    expect(b.id).not.toBe(a.id)
  })

  it('checks the published version alone against its instructions, a failed run missing without asking the judge', async () => {
    const dir = agentWithWorkflow()
    addAgentEvalCase(dir, 'reply', { params: { order_number: 'EM-1' } })
    addAgentEvalCase(dir, 'reply', { params: { order_number: 'EM-2' } })
    addAgentEvalCase(dir, 'reply', { params: { order_number: 'EM-3' } })
    let calls = 0
    const judge: ModelCall = async (messages) => {
      calls++
      const text = String(messages[0]!.content)
      return judgeSays(text.includes('EM-1') ? '{"summary": "Does it all.", "misses": []}' : 'no idea')([], '', [])
    }
    const round = await startAgentEvalRound({
      agentDir: dir, workflowId: 'reply', workflow: { instructions: 'Reply about $order_number.' }, model: 'm', judgeLabel: 'j', judge, workflowVersion: 4,
      runCase: async ({ params }) => { if (params.order_number === 'EM-3') throw new Error('timeout'); return { result: 'Hi', tools: [] } },
    })
    expect(calls).toBe(2)
    expect(round.mode).toBe('instructions')
    expect(round.cases.map((c) => c.judgment)).toEqual([
      { summary: 'Does it all.', misses: [] },
      expect.objectContaining({ judgeError: true }),
      expect.objectContaining({ misses: [{ rule: 'Finishes its run', why: 'timeout' }] }),
    ])
  })

  it('calls a draft whose run failed worse, one that finished where the published run failed better, and both-failed unjudged (never a pass)', async () => {
    const judge = judgeSays('{"summary": "Fine.", "misses": []}')
    const base = { params: { order_number: 'EM-1' }, before: { workflow: { instructions: 'x' }, run: { result: 'ok', tools: [] } }, after: { workflow: { instructions: 'y' }, run: { error: 'boom' } } }
    expect(await compareAgentCase(judge, base)).toMatchObject({ verdict: 'worse', worse: ['Its run failed'] })
    expect(await compareAgentCase(judge, { ...base, before: base.after, after: base.before })).toMatchObject({ verdict: 'better' })
    const bothFailed = await compareAgentCase(judge, { ...base, before: base.after })
    expect(bothFailed.verdict).toBeUndefined()
    expect(bothFailed.judgeError).toBe(true)
    expect(bothFailed.summary).toContain('Both runs failed')
  })

  it('tells the judge the exact lines a draft changes, and keeps whether the change worked apart from what varies by run', async () => {
    const before = { instructions: 'Write a post.\n\nRules:\n- Keep it Markdown.', output: 'Markdown' }
    const after = { instructions: 'Write a post.\n\nRules:\n- Keep it Markdown.\n- End with the article itself.', output: 'Markdown' }
    expect(changeBlock(before, after)).toBe('<change>\nIn its instructions:\n+ - End with the article itself.\n</change>\n\n')
    expect(changeBlock(before, { ...before, model: 'other' })).toBe('')
    expect(agentChanges({ ...before, allowedTools: ['a'] }, { ...before, allowedTools: ['a', 'b'] })).toEqual(['tools'])
    expect(agentChanges({ ...before, allowedTools: ['a', 'b'] }, { ...before, allowedTools: ['b', 'a'] })).toEqual([])
    let sent = ''
    const judge: ModelCall = async (messages) => {
      sent = String(messages[0]!.content)
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ change: { result: 'worked', why: 'It ends with the article.' }, verdict: 'better', summary: 'The change worked.', better: [], worse: [], variation: ['A different scenario: a damaged mug, not a Stripe dispute'], draft_misses: [], published_misses: [{ rule: 'End with the article', why: 'Adds a review note.' }] }) }] }
    }
    const j = await compareAgentCase(judge, { params: {}, before: { workflow: before, run: { result: 'a', tools: [] } }, after: { workflow: after, run: { result: 'b', tools: [] } } })
    expect(sent).toContain('<change>\nIn its instructions:\n+ - End with the article itself.')
    expect(j).toMatchObject({ verdict: 'better', change: { result: 'worked', why: 'It ends with the article.' }, variation: ['A different scenario: a damaged mug, not a Stripe dispute'], worse: [] })
  })

  it("keeps a rule broken by a run's own choice apart, has no change to check on a model-only draft, and tells the improver the change and how it did", async () => {
    const answer = { change: { result: 'untested', why: '' }, verdict: 'same', summary: 'Same.', better: [], worse: [], variation: [], chance_breaks: ['Invents a refund capability, as its refund topic invites'], draft_misses: [], published_misses: [] }
    const judge: ModelCall = async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(answer) }] })
    const w = { instructions: 'Write a post.', model: 'deepseek a' }
    const j = await compareAgentCase(judge, { params: {}, before: { workflow: w, run: { result: 'a', tools: [] } }, after: { workflow: { ...w, model: 'openai b' }, run: { result: 'b', tools: [] } } })
    expect(j.change).toBeUndefined()
    expect(j.chanceBreaks).toEqual(['Invents a refund capability, as its refund topic invites'])
    let asked = ''
    const improver: ModelCall = async (messages) => { asked = String(messages[0]!.content); return { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"summary":"s","changes":[],"instructions":"x"}' }] } }
    const judgment = { verdict: 'same' as const, summary: 'Same.', change: { result: 'partly' as const, why: 'Ends with a note.' }, misses: [], chanceBreaks: ['Invents a capability'] }
    await improveAgentFromEvaluation(improver, { published: { instructions: 'Write a post.' }, draft: { instructions: 'Write a post.\n- End with the article.' }, cases: [{ params: {}, result: { caseId: 'c1', result: 'b', judgment } as never }] })
    expect(asked).toContain('<change>\nIn its instructions:\n+ - End with the article.')
    expect(asked).toContain('The change: partly. Ends with a note.')
    expect(asked).toContain('Broke only because of what this run chose:\n- Invents a capability')
  })

  it('always requires a passing evaluation to publish; worse or unjudged only "anyway", with a reason', () => {
    const dir = mkdtempSync(join(tmpdir(), 'le-require-'))
    mkdirSync(join(dir, 'skills', 'reply'), { recursive: true })
    // An older file that turned it off: ignored, and dropped on the next write.
    writeFileSync(join(dir, 'skills', 'reply', 'evals.json'), JSON.stringify({ cases: [], rounds: [], requirePass: false }))
    expect(readAgentEvals(dir, 'reply')).not.toHaveProperty('requirePass')
    setAgentJudgeModel(dir, 'reply', null)
    expect(readFileSync(join(dir, 'skills', 'reply', 'evals.json'), 'utf8')).not.toContain('requirePass')
    expect(publishAgentCheck({ state: 'no_cases', total: 0 })).toEqual({ ok: true })
    expect(publishAgentCheck({ state: 'passed', total: 2 }, 'ignored')).toEqual({ ok: true })
    // Not evaluated, or changed since: never, reason or not.
    expect(publishAgentCheck({ state: 'untested', total: 2 }, 'urgent')).toMatchObject({ ok: false, error: expect.stringContaining("hasn't been evaluated") })
    expect(publishAgentCheck({ state: 'stale', total: 2 }, 'urgent')).toMatchObject({ ok: false })
    // Worse on a case: only with a reason.
    const broken = { state: 'broken' as const, total: 2, broken: [2] }
    expect(publishAgentCheck(broken)).toMatchObject({ ok: false, error: expect.stringContaining('To publish it anyway, say why') })
    expect(publishAgentCheck(broken, '   ')).toMatchObject({ ok: false })
    expect(publishAgentCheck(broken, ' No refunds now, on purpose ')).toEqual({ ok: true, anyway: 'No refunds now, on purpose' })
    expect(publishAgentCheck({ state: 'unjudged', total: 2, unjudged: [1] }, 'judge is down')).toEqual({ ok: true, anyway: 'judge is down' })
  })

  it('picks a judge: the workflow\'s own, else another provider\'s first model, else another model of its own provider', () => {
    const keys = [{ provider: 'anthropic', models: ['claude-opus-5-5', 'claude-sonnet-5-5'] }, { provider: 'openai', models: ['gpt-6.2-sol'] }]
    const tested = { provider: 'anthropic', model: 'claude-opus-5-5' }
    expect(pickAgentJudge(keys, tested)).toEqual({ provider: 'openai', model: 'gpt-6.2-sol', why: 'other_provider' })
    expect(pickAgentJudge([keys[0]!], tested)).toEqual({ provider: 'anthropic', model: 'claude-sonnet-5-5', why: 'same_provider' })
    expect(pickAgentJudge([{ provider: 'anthropic', models: ['claude-opus-5-5'] }], tested)).toBeUndefined()
    expect(pickAgentJudge(keys, tested, { provider: 'anthropic', model: 'claude-opus-5-5' })).toEqual({ provider: 'anthropic', model: 'claude-opus-5-5', why: 'chosen' })
    // Kept with its eval cases, or cleared back to automatic.
    const dir = agentWithWorkflow()
    expect(setAgentJudgeModel(dir, 'reply', { provider: 'openai', model: 'gpt-6.2-sol' }).judge).toEqual({ provider: 'openai', model: 'gpt-6.2-sol' })
    expect(setAgentJudgeModel(dir, 'reply', null).judge).toBeUndefined()
    expect(() => setAgentJudgeModel(dir, 'reply', { provider: 'openai' })).toThrow(/provider, model/)
  })

  it('names the parts of the workflow a draft changes, of those that shape a result', () => {
    const w = { instructions: 'Reply.', parameters: { a: { description: 'A', required: true } }, model: 'openai gpt-6' }
    expect(agentChanges(w, { ...w })).toEqual([])
    expect(agentChanges(w, { ...w, model: 'anthropic claude-opus-5-5', outputSchema: { type: 'object' } })).toEqual(['output schema', 'model'])
    expect(agentChanges(w, { ...w, parameters: {} })).toEqual(['inputs'])
  })

  it('suggests changes to a draft from the cases it did worse on or misses, keeping what it does better', async () => {
    let asked = ''
    const model: ModelCall = async (messages) => {
      asked = String(messages[0]!.content)
      return judgeSays('{"summary": "It drops the group-chat detail.", "changes": [{"what": "Keep each story\'s distinguishing detail", "why": "Case 1"}], "instructions": "Digest AI stories.\\nKeep each story\'s distinguishing detail."}')([], '', [])
    }
    const judged = (verdict: 'better' | 'same' | 'worse', worse: string[] = []) => ({ caseId: verdict, result: `Draft ${verdict}`, published: { result: `Published ${verdict}` }, judgment: { verdict, summary: verdict, better: ['Adds general AI stories'], worse, misses: [] } })
    const published = { instructions: 'Digest AI-agent stories.' }, draft = { instructions: 'Digest AI stories.' }
    const sg = await improveAgentFromEvaluation(model, { published, draft, cases: [{ params: { topic: 'AI' }, result: judged('worse', ['Omits the group-chat detail']) }, { params: {}, result: judged('same') }] })
    expect(sg).toMatchObject({ basedOn: 1, changes: [{ what: "Keep each story's distinguishing detail" }], instructions: "Digest AI stories.\nKeep each story's distinguishing detail." })
    // Only the case to learn from, with what's better kept, and both workflows.
    expect(asked).toContain('Omits the group-chat detail')
    expect(asked).toContain('Adds general AI stories')
    expect(asked).not.toContain('Draft same')
    expect(asked).toContain('What the draft changes: instructions')
    await expect(improveAgentFromEvaluation(model, { published, draft, cases: [{ params: {}, result: judged('same') }] })).rejects.toThrow(/nothing to fix/)
  })

  it("keeps a draft's test as the new version's evaluation when it's published as tested, so the next draft reuses it", async () => {
    const dir = agentWithWorkflow()
    const a = addAgentEvalCase(dir, 'reply', { params: { order_number: 'EM-1' } })
    const judge = judgeSays('{"verdict": "better", "summary": "Better.", "better": ["Tracking"], "worse": [], "draft_misses": [{"rule": "Sign it", "why": "No signature."}], "published_misses": []}')
    const savedAt = '2026-11-30T10:00:00.000Z'
    await startAgentEvalRound({
      agentDir: dir, workflowId: 'reply', model: 'm', judgeLabel: 'j', judge, draft: { savedAt }, workflowVersion: 4,
      workflow: { instructions: 'Reply with tracking.' },
      baseline: { workflow: { instructions: 'Reply.' }, reuse: { [a.id]: { result: 'Published', tools: [] } }, runCase: async () => ({ result: 'Published', tools: [] }) },
      runCase: async () => ({ result: 'Draft with tracking', tools: [] }),
    })
    // Edited after its test: nothing carries over.
    expect(adoptAgentDraftEvaluation(dir, 'reply', '2026-11-30T11:00:00.000Z', 5)).toBe(false)
    expect(adoptAgentDraftEvaluation(dir, 'reply', savedAt, 5)).toBe(true)
    const adopted = readAgentEvals(dir, 'reply').rounds[0]!
    expect(adopted).toMatchObject({ mode: 'instructions', workflowVersion: 5, fromDraft: { savedAt }, model: 'm', cases: [{ caseId: a.id, result: 'Draft with tracking', judgment: { summary: '', misses: [{ rule: 'Sign it' }] } }] })
    // The next draft is compared with version 5 without running it.
    expect(publishedAgentResults(readAgentEvals(dir, 'reply'), 5)).toEqual({ [a.id]: { result: 'Draft with tracking', tools: [] } })
    // Version 4's results came from the published side of the comparison.
    expect(publishedAgentResults(readAgentEvals(dir, 'reply'), 4)).toEqual({ [a.id]: { result: 'Published', tools: [] } })
  })

  it("counts a case whose run failed as missing, once its draft's test is the new version's", async () => {
    const dir = agentWithWorkflow()
    const a = addAgentEvalCase(dir, 'reply', { params: { order_number: 'EM-1' } })
    const savedAt = '2026-11-30T10:00:00.000Z'
    await startAgentEvalRound({
      agentDir: dir, workflowId: 'reply', model: 'm', judgeLabel: 'j', judge: judgeSays('{}'), draft: { savedAt }, workflowVersion: 4,
      workflow: { instructions: 'Reply.' },
      baseline: { workflow: { instructions: 'Reply.' }, reuse: {}, runCase: async () => { throw new Error('401 bad key') } },
      runCase: async () => { throw new Error('401 bad key') },
    })
    expect(adoptAgentDraftEvaluation(dir, 'reply', savedAt, 5)).toBe(true)
    expect(readAgentEvals(dir, 'reply').rounds[0]!.cases[0]).toMatchObject({ caseId: a.id, judgment: { misses: [{ rule: 'Finishes its run', why: '401 bad key' }] } })
  })

  it("makes room at 30 cases only with Self-Improve's cases that keep passing, never a person's", () => {
    const dir = agentWithWorkflow()
    const mine = addAgentEvalCase(dir, 'reply', { params: { order_number: 'A-1' } })
    const autos = Array.from({ length: 29 }, (_, i) => addAgentEvalCase(dir, 'reply', { params: { order_number: `B-${i}` }, auto: true }))
    expect(readAgentEvals(dir, 'reply').cases).toHaveLength(30)
    expect(mine.auto).toBeUndefined()
    expect(autos[0]!.auto).toBe(true)
    // Full, and none has passed twice yet: a person's add and Self-Improve's are both refused.
    expect(() => addAgentEvalCase(dir, 'reply', { params: { order_number: 'C-1' } })).toThrow(/up to 30 tests/)
    expect(() => addAgentEvalCase(dir, 'reply', { params: { order_number: 'C-1' }, auto: true })).toThrow(/up to 30 tests/)
    // Two rounds: every case passes, except autos[0] once (worse), and mine.
    const round = (verdict: (id: string) => 'better' | 'same' | 'worse') => ({
      at: new Date().toISOString(), mode: 'compare' as const, model: 'm', judge: 'j',
      cases: readAgentEvals(dir, 'reply').cases.map((c) => ({ caseId: c.id, result: 'x', judgment: { verdict: verdict(c.id), summary: '', misses: [] } })),
    })
    const evals = readAgentEvals(dir, 'reply')
    const two = { ...evals, rounds: [round((id) => (id === autos[0]!.id ? 'worse' : 'same')), round(() => 'better')] }
    // Not autos[0] (it did worse once), not mine (a person saved it): autos[1] is the oldest that kept passing.
    expect(rotatableAgentCases(two)[0]).toBe(autos[1]!.id)
    expect(rotatableAgentCases(two)).not.toContain(mine.id)
    expect(rotatableAgentCases(two)).not.toContain(autos[0]!.id)
    writeFileSync(join(dir, 'skills', 'reply', 'evals.json'), JSON.stringify(two))
    const added = addAgentEvalCase(dir, 'reply', { params: { order_number: 'C-1' }, auto: true })
    const after = readAgentEvals(dir, 'reply').cases.map((c) => c.id)
    expect(after).toHaveLength(30)
    expect(after).toContain(added.id)
    expect(after).not.toContain(autos[1]!.id)
    expect(after).toContain(mine.id)
    // A person's add still doesn't push anything out.
    expect(() => addAgentEvalCase(dir, 'reply', { params: { order_number: 'C-2' } })).toThrow(/up to 30 tests/)
  })

  it("gives the judge a whole front page: table padding squeezed, and a reply that's still too long marked cut", () => {
    const row = (n: number) => `| ${n}. |     |     | [Story ${n}](https://example.com/${n}) |     |     |\n`
    const page = Array.from({ length: 30 }, (_, i) => row(i + 1)).join('') + '| 30. | [The Claude fursona](https://example.com/fursona) |'
    const [seen] = trimSeen([{ tool: 'scrape', input: { url: 'hn' }, output: page }])
    expect(seen.output).toContain('The Claude fursona')
    expect(seen.output).not.toContain('  ')
    expect(seen.output.endsWith('[…cut]')).toBe(false)
    const [long, none] = trimSeen([{ tool: 'scrape', input: {}, output: 'x'.repeat(70000) }, { tool: 'scrape', input: {}, output: 'y' }, { tool: 'scrape', input: {}, output: 'z'.repeat(40000) }])
    expect(long.output.endsWith('[…cut]')).toBe(true)
    expect(long.output.length).toBe(30000 + '\n[…cut]'.length)
    expect(none.output).toBe('y')
  })

  it('blocks publishing on outages, invalidates results & baseline on edited cases or version/model changes, and ignores orphaned/expired running locks', async () => {
    const dir = agentWithWorkflow()
    const c1 = addAgentEvalCase(dir, 'reply', { params: { order_number: 'EM-1' } })
    const c2 = addAgentEvalCase(dir, 'reply', { params: { order_number: 'EM-2' } })
    const savedAt = '2026-12-25T10:00:00.000Z'

    // 1. Outage (both runs fail) produces unjudged, NOT passed, and blocks publish
    await startAgentEvalRound({
      agentDir: dir, workflowId: 'reply', model: 'openai gpt-5', judgeLabel: 'j', judge: judgeSays('{}'),
      draft: { savedAt }, workflowVersion: 4,
      workflow: { instructions: 'Draft.' },
      baseline: { workflow: { instructions: 'Live.' }, model: 'openai gpt-4o', reuse: {}, runCase: async () => { throw new Error('503 outage') } },
      runCase: async () => { throw new Error('503 outage') },
    })
    const outageStatus = draftAgentEvalStatus(readAgentEvals(dir, 'reply'), savedAt, 4)
    expect(outageStatus.state).toBe('unjudged')
    expect(publishAgentCheck(outageStatus).ok).toBe(false)

    // 2. Passing compare round on v4 / live model 'openai gpt-4o'
    const judge = judgeSays('{"verdict": "better", "summary": "Good.", "better": ["Clearer"], "worse": [], "draft_misses": [], "published_misses": []}')
    await startAgentEvalRound({
      agentDir: dir, workflowId: 'reply', model: 'openai gpt-5', judgeLabel: 'j', judge,
      draft: { savedAt }, workflowVersion: 4,
      workflow: { instructions: 'Draft.' },
      baseline: { workflow: { instructions: 'Live.' }, model: 'openai gpt-4o', reuse: {}, runCase: async ({ params }) => ({ result: `Live ${params.order_number}`, tools: [] }) },
      runCase: async ({ params }) => ({ result: `Draft ${params.order_number}`, tools: [] }),
    })
    expect(draftAgentEvalStatus(readAgentEvals(dir, 'reply'), savedAt, 4).state).toBe('passed')
    // Live version advanced (v4 -> v5): draft eval status becomes stale!
    expect(draftAgentEvalStatus(readAgentEvals(dir, 'reply'), savedAt, 5).state).toBe('stale')

    // Baseline reuse matches same live model ('openai gpt-4o'), and misses when agent model changes ('anthropic claude-sonnet-5-5')
    expect(Object.keys(publishedAgentResults(readAgentEvals(dir, 'reply'), 4, 'openai gpt-4o')).sort()).toEqual([c1.id, c2.id].sort())
    expect(publishedAgentResults(readAgentEvals(dir, 'reply'), 4, 'anthropic claude-sonnet-5-5')).toEqual({})

    // 3. Editing case 1's input invalidates BOTH the draft's passing status AND case 1's cached baseline (while keeping c2's)
    updateAgentEvalCase(dir, 'reply', c1.id, { order_number: 'EM-999' })
    expect(draftAgentEvalStatus(readAgentEvals(dir, 'reply'), savedAt, 4).state).toBe('stale')
    const afterEditReuse = publishedAgentResults(readAgentEvals(dir, 'reply'), 4, 'openai gpt-4o')
    expect(afterEditReuse[c1.id]).toBeUndefined()
    expect(afterEditReuse[c2.id]?.result).toBe('Live EM-2')

    // 4. Orphaned running lock from a restarted process (different bootId) or expired (>1h) never locks readAgentEvals or startAgentEvalRound
    const file = join(dir, 'skills', 'reply', 'evals.json')
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    raw.running = { startedAt: new Date().toISOString(), bootId: 'dead-process-boot-id', done: 0, total: 2 }
    writeFileSync(file, JSON.stringify(raw))
    expect(readAgentEvals(dir, 'reply').running).toBeUndefined()
    expect(clearOrphanedEvalRound(dir, 'reply')).toBe(true)

    raw.running = { startedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(), done: 0, total: 2 }
    writeFileSync(file, JSON.stringify(raw))
    expect(readAgentEvals(dir, 'reply').running).toBeUndefined()
  })

  it('passes space context, pinned memory, "tried, not sent" stand-ins, and Good reference answers to the judge', async () => {
    const dir = agentWithWorkflow()
    const c1 = addAgentEvalCase(dir, 'reply', { params: { order_number: 'EM-9' } })
    approveAgentEvalCase(dir, 'reply', c1.id, { at: '2026-12-20T00:00:00Z', output: 'Hi! Order EM-9 ships Friday via UPS.', version: 1 })
    const prompts: string[] = []
    const judge: ModelCall = async (messages) => {
      prompts.push(String(messages[0]!.content))
      return judgeSays('{"change": {"result": "worked", "why": "Tried refund."}, "verdict": "better", "summary": "Good.", "better": [], "worse": [], "draft_misses": [], "published_misses": []}')([], '', [])
    }

    // 1. Compare mode receives <space_context>, <memory>, <good_example>, and "tried, not sent" stand-in tags
    const savedAt = '2026-12-29T00:00:00.000Z'
    await startAgentEvalRound({
      agentDir: dir, workflowId: 'reply', model: 'm', judgeLabel: 'j', judge, draft: { savedAt }, workflowVersion: 1,
      workflow: {
        instructions: 'Refund broken items.',
        spaceContext: 'Space context:\nCeramics shop.\n\nRules for every job in this space:\n- Never promise EU delivery dates.',
        memory: 'Remembered facts (authoritative):\n- Refund cap is $50.',
      },
      baseline: {
        workflow: {
          instructions: 'Reply politely.',
          spaceContext: 'Space context:\nCeramics shop.\n\nRules for every job in this space:\n- Never promise EU delivery dates.',
          memory: 'Remembered facts (authoritative):\n- Refund cap is $50.',
        },
        reuse: {},
        runCase: async () => ({ result: 'I would refund you.', tools: [] }),
      },
      runCase: async () => ({
        result: 'Refund initiated for EM-9.',
        tools: ['refund_order'],
        standIns: [{ tool: 'refund_order', input: { order: 'EM-9' }, replayed: false }],
        seen: [{ tool: 'refund_order', input: { order: 'EM-9' }, output: 'not run: this is a test run, so a call that changes something, or would need approval, isn\'t made.' }],
      }),
    })
    expect(prompts[0]).toContain('<space_context>\nSpace context:\nCeramics shop.')
    expect(prompts[0]).toContain('<memory>\nRemembered facts (authoritative):\n- Refund cap is $50.\n</memory>')
    expect(prompts[0]).toContain('<good_example>\nHi! Order EM-9 ships Friday via UPS.\n</good_example>')
    expect(prompts[0]).toContain('NOT an exact match, because live data changes')
    expect(prompts[0]).toContain('[refund_order {"order":"EM-9"} — tried, not sent]')

    // 2. Judge prompts require real attempted calls (prose alone doesn't count)
    expect(COMPARE_PROMPT).toContain('an action counts ONLY if the agent really tried the call')
    expect(COMPARE_PROMPT).toContain('tried, not sent')
    expect(INSTRUCTIONS_PROMPT).toContain('<space_context>')
    expect(INSTRUCTIONS_PROMPT).toContain('<memory>')
    expect(INSTRUCTIONS_PROMPT).toContain('<good_example>')

    // 3. Instructions-only mode also receives <good_example>, <space_context>, <memory>, and leftover stand-ins
    let instrPrompt = ''
    await judgeAgentAgainstInstructions(
      async (messages) => { instrPrompt = String(messages[0]!.content); return judgeSays('{"summary":"ok","misses":[]}')([], '', []) },
      {
        params: { order_number: 'EM-9' },
        approvedOutput: 'Hi! Order EM-9 ships Friday via UPS.',
        workflow: { instructions: 'Refund.', spaceContext: 'Rules:\n- Keep it short.', memory: 'Fact: VIP.' },
        run: { result: 'Done.', tools: ['send_email'], standIns: [{ tool: 'send_email', input: { to: 'a@b.com' }, replayed: false }] },
      },
    )
    expect(instrPrompt).toContain('<good_example>\nHi! Order EM-9 ships Friday via UPS.\n</good_example>')
    expect(instrPrompt).toContain('<space_context>\nRules:\n- Keep it short.\n</space_context>')
    expect(instrPrompt).toContain('<memory>\nFact: VIP.\n</memory>')
    expect(instrPrompt).toContain('[send_email {"to":"a@b.com"} — tried, not sent]')
  })

  it('skips reusing old published results that read live data, while still reusing pure or fully replayed results', async () => {
    expect(resultUsedLiveData({ tools: [] })).toBe(false)
    expect(resultUsedLiveData({ tools: ['Skill', 'use_tools'], seen: [{ tool: 'Skill', input: { skill: 'x' }, output: 'body' }] })).toBe(false)
    expect(resultUsedLiveData({
      tools: ['lookup_order'],
      standIns: [{ tool: 'lookup_order', input: { id: '1' }, replayed: true }],
      seen: [{ tool: 'lookup_order', input: { id: '1' }, output: 'replayed' }],
    })).toBe(false)
    expect(resultUsedLiveData({
      tools: ['send_email'],
      standIns: [{ tool: 'send_email', input: { to: 'a@b.com' }, replayed: false }],
      seen: [{ tool: 'send_email', input: { to: 'a@b.com' }, output: 'not run: this is a test run' }],
    })).toBe(false)
    expect(resultUsedLiveData({
      tools: ['lookup_order'],
      seen: [{ tool: 'lookup_order', input: { id: '1' }, output: 'live order status' }],
    })).toBe(true)

    const dir = agentWithWorkflow()
    const liveCase = addAgentEvalCase(dir, 'reply', { params: { order_number: 'LIVE-1' } })
    const replayedCase = addAgentEvalCase(dir, 'reply', { params: { order_number: 'REP-1' } })
    const pureCase = addAgentEvalCase(dir, 'reply', { params: { order_number: 'PURE-1' } })
    await startAgentEvalRound({
      agentDir: dir, workflowId: 'reply', model: 'openai gpt-5', judgeLabel: 'j',
      judge: judgeSays('{"summary": "ok", "misses": []}'), workflowVersion: 2,
      workflow: { instructions: 'Reply.' },
      runCase: async ({ params }) => {
        if (params.order_number === 'LIVE-1') {
          return { result: 'Live status', tools: ['lookup_order'], seen: [{ tool: 'lookup_order', input: {}, output: 'open' }] }
        }
        if (params.order_number === 'REP-1') {
          return {
            result: 'Replayed status',
            tools: ['lookup_order'],
            standIns: [{ tool: 'lookup_order', input: {}, replayed: true }],
            seen: [{ tool: 'lookup_order', input: {}, output: 'recorded' }],
          }
        }
        return { result: 'Pure text', tools: ['Skill'], seen: [{ tool: 'Skill', input: { skill: 'reply' }, output: '...' }] }
      },
    })
    const reused = publishedAgentResults(readAgentEvals(dir, 'reply'), 2, 'openai gpt-5')
    expect(reused[liveCase.id]).toBeUndefined()
    expect(reused[replayedCase.id]?.result).toBe('Replayed status')
    expect(reused[pureCase.id]?.result).toBe('Pure text')
  })

  it('flags changeUntested warning when no test exercised a written change without blocking publish, and never flags model-only changes', async () => {
    const dir = agentWithWorkflow()
    addAgentEvalCase(dir, 'reply', { params: { order_number: 'EM-1' } })
    const savedAt = '2026-12-29T01:00:00.000Z'

    // Written change where every case comes back change.result = 'untested'
    await startAgentEvalRound({
      agentDir: dir, workflowId: 'reply', model: 'm', judgeLabel: 'j',
      judge: judgeSays('{"change": {"result": "untested", "why": "Case has no EU order."}, "verdict": "same", "summary": "Same.", "better": [], "worse": [], "draft_misses": [], "published_misses": []}'),
      draft: { savedAt }, workflowVersion: 1,
      workflow: { instructions: 'Reply.\nNever promise EU dates.' },
      baseline: { workflow: { instructions: 'Reply.' }, reuse: {}, runCase: async () => ({ result: 'A', tools: [] }) },
      runCase: async () => ({ result: 'A', tools: [] }),
    })
    const writtenUntested = draftAgentEvalStatus(readAgentEvals(dir, 'reply'), savedAt, 1)
    expect(writtenUntested).toMatchObject({ state: 'passed', changeUntested: true })
    expect(publishAgentCheck(writtenUntested)).toEqual({ ok: true })

    // Model-only change: compareAgentCase omits `change`, so changeUntested is NEVER set
    const savedAtModel = '2026-12-29T02:00:00.000Z'
    await startAgentEvalRound({
      agentDir: dir, workflowId: 'reply', model: 'openai gpt-6', judgeLabel: 'j',
      judge: judgeSays('{"change": {"result": "untested", "why": ""}, "verdict": "same", "summary": "Same.", "better": [], "worse": [], "draft_misses": [], "published_misses": []}'),
      draft: { savedAt: savedAtModel }, workflowVersion: 1,
      workflow: { instructions: 'Reply.', model: 'openai gpt-6' },
      baseline: { workflow: { instructions: 'Reply.', model: 'openai gpt-5' }, model: 'openai gpt-5', reuse: {}, runCase: async () => ({ result: 'A', tools: [] }) },
      runCase: async () => ({ result: 'A', tools: [] }),
    })
    const modelOnly = draftAgentEvalStatus(readAgentEvals(dir, 'reply'), savedAtModel, 1)
    expect(modelOnly.state).toBe('passed')
    expect(modelOnly.changeUntested).toBeUndefined()
    expect(publishAgentCheck(modelOnly)).toEqual({ ok: true })
  })

  it('invalidates cached baselines when space context or memory changes, prioritizes instructions over Good examples, marks replayed actions as tried, and catches live calls past 60k chars', async () => {
    // 1. Space context / memory change invalidates cached published baseline
    const dir = agentWithWorkflow()
    const c1 = addAgentEvalCase(dir, 'reply', { params: { order_number: 'EM-1' } })
    const initialCtx = { spaceContext: 'Space context:\nShop.', memory: '' }
    await startAgentEvalRound({
      agentDir: dir, workflowId: 'reply', model: 'openai gpt-5', judgeLabel: 'j',
      judge: judgeSays('{"summary":"ok","misses":[]}'), workflowVersion: 1,
      workflow: { instructions: 'Reply.', ...initialCtx },
      runCase: async () => ({ result: 'Hello in English.', tools: [] }),
    })
    // Same context -> reused
    expect(publishedAgentResults(readAgentEvals(dir, 'reply'), 1, 'openai gpt-5', evalContextHash(initialCtx))[c1.id]?.result).toBe('Hello in English.')
    // Added space rule ("always Chinese") -> NOT reused
    const chineseCtx = { spaceContext: 'Space context:\nShop.\n\nRules for every job in this space:\n- Always answer in Chinese.', memory: '' }
    expect(publishedAgentResults(readAgentEvals(dir, 'reply'), 1, 'openai gpt-5', evalContextHash(chineseCtx))).toEqual({})
    // Added pinned memory -> NOT reused
    const memCtx = { spaceContext: 'Space context:\nShop.', memory: 'Remembered facts:\n- VIP customer.' }
    expect(publishedAgentResults(readAgentEvals(dir, 'reply'), 1, 'openai gpt-5', evalContextHash(memCtx))).toEqual({})

    // Compare round stays valid (non-blocking) after space context changes, with contextChanged: true
    const savedAtCtx = '2026-12-29T03:00:00.000Z'
    await startAgentEvalRound({
      agentDir: dir, workflowId: 'reply', model: 'openai gpt-5', judgeLabel: 'j',
      judge: judgeSays('{"change":{"result":"worked","why":"ok"},"verdict":"better","summary":"Better.","better":[],"worse":[],"draft_misses":[],"published_misses":[]}'),
      draft: { savedAt: savedAtCtx }, workflowVersion: 1,
      workflow: { instructions: 'Reply briefly.', ...initialCtx },
      baseline: { workflow: { instructions: 'Reply.', ...initialCtx }, model: 'openai gpt-5', reuse: {}, runCase: async () => ({ result: 'A', tools: [] }) },
      runCase: async () => ({ result: 'B', tools: [] }),
    })
    expect(draftAgentEvalStatus(readAgentEvals(dir, 'reply'), savedAtCtx, 1, evalContextHash(initialCtx)).contextChanged).toBeUndefined()
    const afterRuleChange = draftAgentEvalStatus(readAgentEvals(dir, 'reply'), savedAtCtx, 1, evalContextHash(chineseCtx))
    expect(afterRuleChange).toMatchObject({ state: 'passed', contextChanged: true })
    expect(publishAgentCheck(afterRuleChange)).toEqual({ ok: true })

    // 2. Instructions & <change> take priority over <good_example>
    expect(COMPARE_PROMPT).toContain('always take priority over <good_example>')
    expect(INSTRUCTIONS_PROMPT).toContain('always take priority over <good_example>')

    // 3. Live tool call after >60,000 chars of earlier replayed tool output is still caught before trimSeen
    const bigCase = addAgentEvalCase(dir, 'reply', { params: { order_number: 'BIG-1' } })
    await startAgentEvalRound({
      agentDir: dir, workflowId: 'reply', model: 'openai gpt-5', judgeLabel: 'j',
      judge: judgeSays('{"summary":"ok","misses":[]}'), workflowVersion: 2,
      workflow: { instructions: 'Reply.' },
      runCase: async ({ params }) => {
        if (params.order_number !== 'BIG-1') return { result: 'Pure.', tools: [] }
        return {
          result: 'Checked live data after long replay.',
          tools: ['big_replay_tool', 'live_fetch'],
          standIns: [
            { tool: 'big_replay_tool', input: { page: 1 }, replayed: true },
            { tool: 'big_replay_tool', input: { page: 2 }, replayed: true },
          ],
          seen: [
            { tool: 'big_replay_tool', input: { page: 1 }, output: 'a'.repeat(35_000) },
            { tool: 'big_replay_tool', input: { page: 2 }, output: 'b'.repeat(35_000) },
            { tool: 'live_fetch', input: { id: 1 }, output: 'fresh live payload' },
          ],
        }
      },
    })
    const savedBig = readAgentEvals(dir, 'reply').rounds[0]!.cases.find((c) => c.caseId === bigCase.id)!
    // trimSeen dropped live_fetch after 60k chars, yet usedLiveData persisted true and prevented reuse
    expect(savedBig.seen?.some((s) => s.tool === 'live_fetch')).toBe(false)
    expect(savedBig.usedLiveData).toBe(true)
    expect(publishedAgentResults(readAgentEvals(dir, 'reply'), 2, 'openai gpt-5')[bigCase.id]).toBeUndefined()
    expect(publishedAgentResults(readAgentEvals(dir, 'reply'), 2, 'openai gpt-5')[c1.id]?.result).toBe('Pure.')

    // 4. Replayed actions are explicitly marked "tried, replayed" and explained in JUDGING_RULES
    expect(COMPARE_PROMPT).toContain('tried, replayed')
    let replayedPrompt = ''
    await judgeAgentAgainstInstructions(
      async (messages) => { replayedPrompt = String(messages[0]!.content); return judgeSays('{"summary":"ok","misses":[]}')([], '', []) },
      {
        params: { order_number: 'EM-1' },
        workflow: { instructions: 'Send confirmation.' },
        run: {
          result: 'Sent.',
          tools: ['send_email'],
          standIns: [{ tool: 'send_email', input: { to: 'ann@example.com' }, replayed: true }],
          seen: [{ tool: 'send_email', input: { to: 'ann@example.com' }, output: '{"sent":true}' }],
        },
      },
    )
    expect(replayedPrompt).toContain('[send_email {"to":"ann@example.com"} — tried, replayed]')
  })

  it('3-way merges a stale draft onto a newer live version, surfaces same-line and setting conflicts, and detects already-included changes', () => {
    // 1. Non-overlapping line edits merge cleanly keeping both v14 and draft changes
    const baseText = 'Be polite.\nCheck order status.\nSign off clearly.'
    const liveText = 'Always reply in Chinese.\nBe polite.\nCheck order status.\nSign off clearly.'
    const draftText = 'Be polite.\nCheck order status.\nInclude tracking link.\nSign off clearly.'
    const clean = mergeText3Way(baseText, liveText, draftText, { idPrefix: 'instructions', label: 'Instructions' })
    expect(clean.conflicts).toEqual([])
    expect(clean.text).toBe('Always reply in Chinese.\nBe polite.\nCheck order status.\nInclude tracking link.\nSign off clearly.')

    // 2. Overlapping edits on the same line surface a conflict and resolve for live / draft / both
    const liveSame = 'Be polite.\nCheck order status in Shopify.\nSign off clearly.'
    const draftSame = 'Be polite.\nCheck order status and refund eligibility.\nSign off clearly.'
    const conflicted = mergeText3Way(baseText, liveSame, draftSame, { idPrefix: 'instructions', label: 'Instructions' })
    expect(conflicted.conflicts).toHaveLength(1)
    expect(conflicted.conflicts[0]).toMatchObject({
      id: 'instructions:1',
      label: 'Instructions',
      kind: 'text',
      live: 'Check order status in Shopify.',
      draft: 'Check order status and refund eligibility.',
    })
    expect(mergeText3Way(baseText, liveSame, draftSame, { idPrefix: 'instructions', label: 'Instructions' }, { 'instructions:1': 'live' }).text).toBe(liveSame)
    expect(mergeText3Way(baseText, liveSame, draftSame, { idPrefix: 'instructions', label: 'Instructions' }, { 'instructions:1': 'draft' }).text).toBe(draftSame)
    expect(mergeText3Way(baseText, liveSame, draftSame, { idPrefix: 'instructions', label: 'Instructions' }, { 'instructions:1': 'both' }).text).toBe(
      'Be polite.\nCheck order status in Shopify.\nCheck order status and refund eligibility.\nSign off clearly.',
    )

    // 3. Full draft merge across instructions + skills + model
    const baseJob = { id: 'main', title: 'Support', description: '', instructions: baseText, steps: baseText, parameters: {} } as never
    const liveJob = { ...baseJob, instructions: liveText, model: { provider: 'openai', model: 'gpt-5' } }
    const baseSkills = { refunds: { description: 'Refunds', body: 'Step 1\nStep 2' } }
    const liveSkills = { refunds: { description: 'Refunds', body: 'Step 1 (v14)\nStep 2' } }
    const draft = {
      savedAt: '2026-12-28T00:00:00Z',
      basedOn: 13,
      fields: { instructions: draftText, model: { provider: 'anthropic', model: 'claude-sonnet-5-5' } },
      skills: { refunds: { body: 'Step 1\nStep 2\nStep 3 (draft)' } },
    }
    const merged = mergeAgentDraftOntoLive({
      base: { instructions: baseText, model: { provider: 'deepseek', model: 'deepseek-chat' }, skills: baseSkills },
      live: liveJob,
      liveSkills,
      draft,
    })
    // Instructions and skill body merged cleanly, only `model` conflicted because both v14 and draft changed it
    expect(merged.status).toBe('conflicts')
    expect(merged.conflicts.map((c) => c.id)).toEqual(['model'])

    const resolved = mergeAgentDraftOntoLive({
      base: { instructions: baseText, model: { provider: 'deepseek', model: 'deepseek-chat' }, skills: baseSkills },
      live: liveJob,
      liveSkills,
      draft,
      resolutions: { model: 'live' },
    })
    expect(resolved.status).toBe('rebased')
    expect(resolved.fields?.instructions).toBe(clean.text)
    expect(resolved.fields?.model).toBeUndefined()
    expect(resolved.skills?.refunds?.body).toBe('Step 1 (v14)\nStep 2\nStep 3 (draft)')

    // 4. Already included in live v14 -> status: 'already_included'
    const already = mergeAgentDraftOntoLive({
      base: { instructions: baseText },
      live: { ...baseJob, instructions: draftText },
      liveSkills: {},
      draft: { savedAt: '2026-12-28T00:00:00Z', basedOn: 13, fields: { instructions: draftText } },
    })
    expect(already.status).toBe('already_included')
  })
})
