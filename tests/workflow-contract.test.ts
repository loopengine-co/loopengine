import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readWorkflow, readWorkspacePolicies, setWorkflowFields, workflowRunMessage, writeWorkspacePolicies } from '#core/workflows.js'
import { addEvalCase, checkCase, compareCase, trimSeen, draftEvalStatus, reviseCriteria, setRequirePass, withInputs, codeCheck, draftCriteria, readEvals, removeEvalCase, runFeedbackFrom, setEvalCriteria, startEvalRound, updateEvalCase, workflowScores } from '#web/workflow-evidence.js'
import type { WorkflowRun } from '#core/workflow-runs.js'
import type { ModelCall } from '#core/run-agent.js'

function agentWithWorkflow(): string {
  const dir = mkdtempSync(join(tmpdir(), 'loopengine-contract-'))
  mkdirSync(join(dir, 'skills', 'reply'), { recursive: true })
  writeFileSync(join(dir, 'skills', 'reply', 'SKILL.md'), '---\nname: reply\ndescription: Draft a reply\nworkflow: true\nparameters:\n  order_number: { description: The order, required: true }\n---\n\nDraft a reply for order $order_number.\n')
  return dir
}

const run = (over: Partial<WorkflowRun> = {}): WorkflowRun => ({
  run_id: 'r1', agent: 'cs', workflow_id: 'reply', source: 'api', status: 'done', started_at: '2026-11-14T00:00:00Z', message: 'm', session_id: 's', result: 'Hi Ann, your parcel arrives Friday.', ...over,
})

describe('a workflow contract', () => {
  it('keeps its model and result format, a later edit without them keeps them, and drops an old lookups key', () => {
    const dir = agentWithWorkflow()
    writeFileSync(join(dir, 'skills', 'reply', 'SKILL.md'), '---\nname: reply\ndescription: Draft a reply\nworkflow: true\ngather:\n  - tool: get_order_details\n    input: { order_number: $order_number }\n---\n\nDraft a reply.\n')
    setWorkflowFields(dir, 'reply', { instructions: 'Draft a reply for order $order_number.', model: { provider: 'openai', model: 'gpt-6.1-sol' }, output: 'The draft only.' })
    expect(readWorkflow(dir, 'reply')).toMatchObject({ model: { provider: 'openai', model: 'gpt-6.1-sol' }, output: 'The draft only.' })
    expect(readFileSync(join(dir, 'skills', 'reply', 'SKILL.md'), 'utf8')).not.toContain('gather')
    setWorkflowFields(dir, 'reply', { instructions: 'Draft a short reply for order $order_number.' })
    expect(readWorkflow(dir, 'reply')).toMatchObject({ model: { model: 'gpt-6.1-sol' }, output: 'The draft only.' })
    setWorkflowFields(dir, 'reply', { instructions: 'Draft a reply.', model: null, output: '' })
    const cleared = readWorkflow(dir, 'reply')!
    expect(cleared.model).toBeUndefined()
    expect(cleared.output).toBeUndefined()
  })

  it('orders a run: inputs, instructions, shared policies, then the result format', () => {
    const dir = agentWithWorkflow()
    setWorkflowFields(dir, 'reply', { instructions: 'Draft a reply for order $order_number.', output: 'The draft only.', parameters: { order_number: { description: 'The order', required: true } } })
    const message = workflowRunMessage(readWorkflow(dir, 'reply')!, { order_number: 'EM-1' }, { policies: 'Refunds within 30 days.' })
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
    const scores = workflowScores([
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

  it('judges a draft against the published version case by case, one judge call each, reusing published results it has and running it for a case it has none', async () => {
    const dir = agentWithWorkflow()
    const a = addEvalCase(dir, 'reply', { params: { order_number: 'EM-1' } })
    const b = addEvalCase(dir, 'reply', { params: { order_number: 'EM-2' } })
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
    const round = await startEvalRound({
      agentDir: dir, workflowId: 'reply', instructions: 'Reply about $order_number with its tracking number.', model: 'm', judgeLabel: 'j', judge, draft: { savedAt }, workflowVersion: 4,
      baseline: {
        instructions: 'Reply about $order_number.',
        reuse: { [a.id]: { result: 'Published reply for EM-1', tools: [] } },
        runCase: async ({ params }) => { publishedRuns.push(params.order_number!); return { result: `Published reply for ${params.order_number}`, tools: [] } },
      },
      runCase: async ({ params }) => {
        stages.push(readEvals(dir, 'reply').running!.stage!)
        return { result: `Draft reply for ${params.order_number}`, tools: ['lookup_order'], seen: [{ tool: 'lookup_order', input: { order: params.order_number }, output: 'Tracking 1Z9' }] }
      },
    })
    // EM-1's published result was had; EM-2's was run.
    expect(publishedRuns).toEqual(['EM-2'])
    expect(asked).toHaveLength(2)
    // The judge sees both instructions with this case's inputs, both results, and the tool replies.
    expect(asked[0]).toContain('Reply about EM-1 with its tracking number.')
    expect(asked[0]).toContain('<published_instructions>\nReply about EM-1.')
    expect(asked[0]).toContain('Published reply for EM-1')
    expect(asked[0]).toContain('Draft reply for EM-1')
    expect(asked[0]).toContain('Tracking 1Z9')
    expect(stages).toEqual(['run', 'run'])
    expect(round).toMatchObject({ mode: 'compare', draft: { savedAt }, workflowVersion: 4 })
    expect(round.cases.map((c) => c.judgment!.verdict)).toEqual(['better', 'worse'])
    expect(round.cases[1]).toMatchObject({ judgment: { worse: ['Drops the signature'], misses: [{ rule: 'Sign it' }] }, published: { result: 'Published reply for EM-2' } })
    expect(readEvals(dir, 'reply').running).toBeUndefined()
    // Worse on case 2: it can't pass a rule that needs it to.
    expect(draftEvalStatus(readEvals(dir, 'reply'), savedAt)).toMatchObject({ state: 'broken', broken: [2], verdicts: { better: 1, worse: 1 }, publishedVersion: 4 })
    expect(draftEvalStatus(readEvals(dir, 'reply'), '2026-11-28T11:00:00.000Z').state).toBe('stale')
    expect(b.id).not.toBe(a.id)
  })

  it('checks the published version alone against its instructions, a failed run missing without asking the judge', async () => {
    const dir = agentWithWorkflow()
    addEvalCase(dir, 'reply', { params: { order_number: 'EM-1' } })
    addEvalCase(dir, 'reply', { params: { order_number: 'EM-2' } })
    addEvalCase(dir, 'reply', { params: { order_number: 'EM-3' } })
    let calls = 0
    const judge: ModelCall = async (messages) => {
      calls++
      const text = String(messages[0]!.content)
      return judgeSays(text.includes('EM-1') ? '{"summary": "Does it all.", "misses": []}' : 'no idea')([], '', [])
    }
    const round = await startEvalRound({
      agentDir: dir, workflowId: 'reply', instructions: 'Reply about $order_number.', model: 'm', judgeLabel: 'j', judge, workflowVersion: 4,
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

  it('calls a draft whose run failed worse, and one that finished where the published run failed better', async () => {
    const judge = judgeSays('{"summary": "Fine.", "misses": []}')
    const base = { params: { order_number: 'EM-1' }, before: { instructions: 'x', run: { result: 'ok', tools: [] } }, after: { instructions: 'y', run: { error: 'boom' } } }
    expect(await compareCase(judge, base)).toMatchObject({ verdict: 'worse', worse: ['Its run failed'] })
    expect(await compareCase(judge, { ...base, before: base.after, after: base.before })).toMatchObject({ verdict: 'better' })
    expect(await compareCase(judge, { ...base, before: base.after })).toMatchObject({ verdict: 'same', summary: 'Both runs failed.' })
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

  it('updates criteria for changed instructions: kept ones keep their ids, changed and new ones say why, removed ones are listed', async () => {
    const criteria = [
      { id: 'src', text: 'The digest uses stories from the front page.', kind: 'judge' as const },
      { id: 'topic', text: 'Every story is about AI agents.', kind: 'judge' as const },
      { id: 'old', text: 'It skips general AI stories.', kind: 'judge' as const },
    ]
    let asked = ''
    const model: ModelCall = async (messages) => {
      asked = String(messages[0]!.content)
      return judgeSays(JSON.stringify({
        criteria: [
          { text: 'The digest uses stories from the front page.', kind: 'judge', change: 'kept' },
          { text: 'Every story is about AI agents or AI in general.', kind: 'judge', change: 'changed', why: 'General AI stories are allowed.' },
          { text: 'When only general AI stories qualify, the digest includes them.', kind: 'judge', change: 'new', why: 'They qualify now.' },
        ],
        removed: [{ text: 'It skips general AI stories.', why: 'The change allows them.' }],
      }))([], '', [])
    }
    const revised = await reviseCriteria(model, { before: 'Only AI agent stories.', after: 'AI agent stories; general AI stories may also be included.', criteria, tools: [] })
    expect(asked).toContain('<before>')
    expect(asked).toContain('Every story is about AI agents.')
    expect(revised.criteria.map((c) => [c.id === 'src', c.change])).toEqual([[true, 'kept'], [false, 'changed'], [false, 'new']])
    expect(revised.criteria[1]!.why).toBe('General AI stories are allowed.')
    expect(revised.removed).toEqual([{ text: 'It skips general AI stories.', why: 'The change allows them.' }])
  })

  it('shows the judge what the tool calls returned, and an expected result only for a check that compares with it', async () => {
    let asked = ''
    const judge: ModelCall = async (messages) => { asked = String(messages[0]!.content); return judgeSays('{"checks": [{"id": "src", "pass": true}]}')([], '', []) }
    await checkCase(judge, {
      instructions: 'Make a digest from the front page.',
      criteria: [{ id: 'src', text: 'Every story is from the scraped front page', kind: 'judge' }],
      reference: 'An old digest with other stories',
      run: { result: 'Digest: Story A', tools: ['scrape'], seen: [{ tool: 'scrape', input: { url: 'https://news.example' }, output: '1. Story A' }] },
    })
    expect(asked).toContain('<tool_results>')
    expect(asked).toContain('1. Story A')
    expect(asked).not.toContain('An old digest')
  })

  it("keeps no expected result from a run, only one that's given", () => {
    const dir = agentWithWorkflow()
    const good = addEvalCase(dir, 'reply', { run: run({ run_id: 'r-good', result: 'Right', feedback: { verdict: 'good' } as never }) })
    expect(good.reference).toBe('')
    const given = addEvalCase(dir, 'reply', { params: { order_number: 'EM-9' }, reference: 'Tracking 1Z9' })
    expect(given.reference).toBe('Tracking 1Z9')
  })

  it('validates criteria and lets a case drop its good result', () => {
    const dir = agentWithWorkflow()
    expect(() => setEvalCriteria(dir, 'reply', [{ text: '', kind: 'judge' }])).toThrow(/words/)
    expect(() => setEvalCriteria(dir, 'reply', [{ text: 'Signed', kind: 'contains' }])).toThrow(/text to look for/)
    expect(() => setEvalCriteria(dir, 'reply', Array.from({ length: 9 }, (_, i) => ({ text: `c${i}`, kind: 'judge' })))).toThrow(/8 criteria/)
    expect(() => addEvalCase(dir, 'reply', {})).toThrow(/inputs, an expected result/)
    const c = addEvalCase(dir, 'reply', { params: { order_number: 'EM-9' }, reference: 'x' })
    updateEvalCase(dir, 'reply', c.id, '')
    expect(readEvals(dir, 'reply').cases[0]!.reference).toBe('')
    expect(codeCheck({ id: 'a', text: '', kind: 'not_contains', value: 'REFUND' }, { result: 'no refund here', tools: [] })).toMatchObject({ pass: false })
  })

  it('treats a judge that answers nothing as failing its checks, and tells why', async () => {
    const checks = await checkCase(judgeSays('Looks fine.'), { instructions: '', criteria: [{ id: 'a', text: 'x', kind: 'judge' }], reference: '', run: { result: 'b', tools: [] } })
    expect(checks).toEqual([{ criterionId: 'a', pass: false, reason: 'The judge did not answer the checks.' }])
  })

  it('drafts criteria from the brief, judging a tool or phrase check it can\'t back', async () => {
    const drafted = await draftCriteria(judgeSays('{"criteria": [{"text": "Gives tracking", "kind": "judge"}, {"text": "Looks up the order", "kind": "tool_called", "value": "lookup_order"}, {"text": "Refunds", "kind": "tool_called", "value": "made_up_tool"}]}'), { instructions: 'Reply with tracking.', tools: ['lookup_order'] })
    expect(drafted.map((c) => [c.kind, c.value])).toEqual([['judge', undefined], ['tool_called', 'lookup_order'], ['judge', undefined]])
  })
})
