import { describe, expect, it } from 'vitest'
import { createFeedbackToken, verifyFeedbackToken } from '#core/security/approval-links.js'
import { DESCRIBED_TOOLS, NAMED_TOOLS, availableToolsText, agentEvalCasesFromSuggestion, agentFeedbackSummary, isActionableAgentFeedback, isRunOfAgentVersion, shortDescription, suggestAgentImprovements, suggestedAgentToolList } from '#web/agent-feedback.js'
import { feedbackSourceOf, runFeedbackFrom } from '#web/agent-evals.js'
import type { AgentRun } from '#core/agent-runs.js'

const run = (id: string, over: Partial<AgentRun> = {}): AgentRun => ({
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
    const s = agentFeedbackSummary(runs, 30)
    expect(s).toMatchObject({ days: 30, runs: 4, total: 3, good: 1, bad: 1, edited: 1, overruled: 0, repeated: 0, actionable: 2, sources: { slack: 1, inbox: 1, api: 1 } })
    expect(s.items.map((i) => i.runId)).toEqual(['3', '2', '1'])
    expect(s.items[0].final).toContain('order 12')
    expect(isActionableAgentFeedback({ verdict: 'good' })).toBe(false)
    // A note on a result marked good is what to keep, unless asked to remember it.
    expect(isActionableAgentFeedback({ verdict: 'good', note: 'Great job!' })).toBe(false)
    expect(isActionableAgentFeedback({ verdict: 'good', note: 'Keep this format', remember: true })).toBe(true)
    expect(isActionableAgentFeedback({ note: 'Shorter please' })).toBe(true)
  })

  it('suggests changes from the feedback worth learning from', async () => {
    let asked = ''
    const model = async (messages: { content: unknown }[]) => {
      asked = String(messages[0].content)
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Here: {"summary":"Results run long.","changes":[{"what":"Keep replies under 80 words","why":"Marked too long"}],"instructions":"Refund the order.\\nKeep replies under 80 words.","open":["What is the refund window?"]}' }] }
    }
    const s = agentFeedbackSummary(runs, 30)
    const sg = await suggestAgentImprovements(model as never, { title: 'Refunds', instructions: 'Refund the order.', tools: [], items: s.items })
    expect(asked).toContain('Too long')
    expect(asked).toContain('order 12')
    expect(sg.instructions).toContain('under 80 words')
    expect(sg.changes).toEqual([{ what: 'Keep replies under 80 words', why: 'Marked too long' }])
    expect(sg.open).toEqual(['What is the refund window?'])
    expect(sg.basedOn).toBe(3)
  })

  it('suggests tools to offer or stop offering, only among those it was shown', async () => {
    let asked = ''
    const reply = { summary: 'Runs could not search the web.', changes: [], instructions: 'Refund the order.', add_tools: [{ name: 'web_search', why: 'Said it could not look it up' }, { name: 'made_up', why: 'x' }], remove_tools: [{ name: 'send_email', why: 'Never needed' }, { name: 'lookup_order', why: 'named' }], open: [] }
    const model = async (messages: { content: unknown }[]) => {
      asked = String(messages[0].content)
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(reply) }] }
    }
    const s = agentFeedbackSummary(runs, 30)
    const sg = await suggestAgentImprovements(model as never, { title: 'Refunds', instructions: 'Refund the order.', tools: ['lookup_order', 'send_email'], described: { lookup_order: 'Finds an order' }, available: [{ name: 'web_search', description: 'Searches the web' }], removable: ['send_email'], items: s.items })
    expect(asked).toContain('- lookup_order: Finds an order')
    expect(asked).toContain('<removable_tools>send_email</removable_tools>')
    expect(asked).toContain('<available_tools>')
    expect(asked).toContain('web_search: Searches the web')
    expect(sg.addTools).toEqual([{ name: 'web_search', why: 'Said it could not look it up' }])
    expect(sg.removeTools).toEqual([{ name: 'send_email', why: 'Never needed' }])
    expect(suggestedAgentToolList(['send_email', 'issue_refund'], sg)).toEqual(['issue_refund', 'web_search'])
    // A workflow offered every tool starts from all of the agent's tools.
    expect(suggestedAgentToolList(undefined, sg, ['lookup_order', 'send_email', 'web_search'])).toEqual(['lookup_order', 'web_search'])
    expect(suggestedAgentToolList(undefined, sg)).toBeUndefined()
    // Without available tools, no tool changes are taken.
    const plain = await suggestAgentImprovements(model as never, { title: 'Refunds', instructions: 'Refund the order.', tools: ['lookup_order'], items: s.items })
    expect([plain.addTools, plain.removeTools]).toEqual([[], []])
    expect(suggestedAgentToolList(['a'], plain)).toBeUndefined()
  })

  it('lists every tool it could be offered by app, the apps it uses first, and says how many it leaves out', () => {
    expect(shortDescription('Searches the web for pages. Returns titles and links.')).toBe('Searches the web for pages.')
    expect(shortDescription('x'.repeat(30) + ' ' + 'y'.repeat(70), 80)).toBe('x'.repeat(30) + '…')
    const text = availableToolsText([
      { name: 'slack_post', description: 'Posts a message.', group: 'Slack' },
      { name: 'firecrawl_map', description: 'Maps a site. Long details follow here.', group: 'Firecrawl' },
    ], ['Firecrawl'])
    expect(text).toBe('Firecrawl (it already uses this app):\n- firecrawl_map: Maps a site.\nSlack:\n- slack_post: Posts a message.')
    // Past the limits: names only, then how many more.
    const many = Array.from({ length: NAMED_TOOLS + 5 }, (_, i) => ({ name: `t_${i}`, description: 'Does a thing.', group: 'Big' }))
    const long = availableToolsText(many)
    expect(long.split('\n').filter((l) => l.startsWith('- t_')).length).toBe(DESCRIBED_TOOLS)
    expect(long).toContain(`- also: t_${DESCRIBED_TOOLS}, `)
    expect(long).toContain(`t_${NAMED_TOOLS - 1}`)
    expect(long).not.toContain(`t_${NAMED_TOOLS},`)
    expect(long.endsWith('… and 5 more tools not listed')).toBe(true)
  })

  it('refuses when there is nothing to learn from', async () => {
    const model = async () => ({ stop_reason: 'end_turn', content: [] })
    await expect(suggestAgentImprovements(model as never, { title: 'R', instructions: 'x', tools: [], items: agentFeedbackSummary([runs[0]], 30).items })).rejects.toThrow(/no feedback to learn from/)
  })

  it('learns from actions people denied or changed, and questions runs keep asking', () => {
    const s = agentFeedbackSummary([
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
    expect(agentFeedbackSummary([bad('1', '2026-11-21T00:00:00Z', 'Too long')], 30).readiness).toMatchObject({ ready: false, strong: 1, runs: 1 })
    expect(agentFeedbackSummary([bad('1', '2026-11-21T00:00:00Z', 'Too long'), bad('2', '2026-11-22T00:00:00Z', 'Wrong order')], 30).readiness).toMatchObject({ ready: true, strong: 2, runs: 2 })
    expect(agentFeedbackSummary([bad('1', '2026-11-21T00:00:00Z', 'Too long'), bad('2', '2026-11-22T00:00:00Z')], 30).readiness).toMatchObject({ ready: false, strong: 1, weak: 1 })
    expect(agentFeedbackSummary([bad('1', '2026-11-21T00:00:00Z', 'Too long'), bad('2', '2026-11-22T00:00:00Z'), bad('3', '2026-11-23T00:00:00Z')], 30).readiness.ready).toBe(true)
    // Two strong signals in one run aren't enough.
    const oneRun = run('1', { feedback: { verdict: 'bad', note: 'x', at: '2026-11-21T00:00:00Z' }, decisions: [{ tool: 'refund', approved: false, reason: 'No', at: '2026-11-21T00:00:00Z' }] })
    expect(agentFeedbackSummary([oneRun], 30).readiness).toMatchObject({ ready: false, strong: 2, runs: 1 })
    // Only the current version's runs count, by when they ran: run 2's
    // feedback came after the version, but the run itself was before it.
    const both = [bad('1', '2026-11-21T00:00:00Z', 'Too long'), bad('2', '2026-11-22T00:00:00Z', 'Wrong order')]
    expect(agentFeedbackSummary(both, 30, '2026-11-21T12:00:00Z').readiness).toMatchObject({ ready: false, strong: 0, runs: 0, since: '2026-11-21T12:00:00Z' })
    // Or by the version a run recorded, when it did.
    const tagged = [run('1', { versions: { workflow: 3 }, feedback: { verdict: 'bad', note: 'a', at: '2026-11-21T00:00:00Z' } }), run('2', { versions: { workflow: 4 }, feedback: { verdict: 'bad', note: 'b', at: '2026-11-22T00:00:00Z' } })]
    expect(agentFeedbackSummary(tagged, 30, { at: '2026-11-01T00:00:00Z', number: 4 }).readiness).toMatchObject({ strong: 1, runs: 1, runsSince: 1 })
  })

  it('takes a run marked good as what to keep, unless it was changed or asked to be remembered', () => {
    const good = (id: string, f: object) => run(id, { feedback: { verdict: 'good', at: '2026-11-22T00:00:00Z', ...f } })
    expect(agentFeedbackSummary([good('1', { note: 'Great, keep this' })], 30).readiness.signals).toEqual([])
    expect(agentFeedbackSummary([good('1', { edit: 'light', final: 'x' })], 30).readiness.signals).toMatchObject([{ kind: 'result_changed', strength: 'weak' }])
    expect(agentFeedbackSummary([good('1', { note: 'Keep this format', remember: true })], 30).readiness).toMatchObject({ ready: true, signals: [{ remember: true }] })
  })

  it('counts a tool and a question by the runs that show them, and caps the runs needed', () => {
    const since = '2026-11-20T00:00:00Z'
    const NOW = Date.parse('2026-12-02T00:00:00Z')
    // One run where the refund was changed twice: one case, not a pattern.
    const twice = run('1', { started_at: '2026-11-25T00:00:00Z', decisions: [
      { tool: 'issue_refund', approved: true, edited: true, before: 1, after: 2, at: '2026-11-25T00:00:00Z' },
      { tool: 'issue_refund', approved: true, edited: true, before: 3, after: 4, at: '2026-11-25T00:01:00Z' },
    ] })
    const other = run('2', { started_at: '2026-11-26T00:00:00Z', feedback: { verdict: 'bad', at: '2026-11-26T00:00:00Z' } })
    expect(agentFeedbackSummary([twice, other], 30, since, NOW).readiness).toMatchObject({ ready: false, why: "the feedback doesn't point to one problem yet" })
    // A question asked once before the version and once after isn't asked again.
    const ask = (id: string, at: string) => run(id, { started_at: at, answers: [{ question: 'Which channel?', answer: '#ops', at }] })
    expect(agentFeedbackSummary([ask('1', '2026-11-10T00:00:00Z'), ask('2', '2026-11-25T00:00:00Z')], 30, since, NOW).readiness.signals).toEqual([])
    expect(agentFeedbackSummary([ask('1', '2026-11-24T00:00:00Z'), ask('2', '2026-11-25T00:00:00Z')], 30, since, NOW).readiness).toMatchObject({ runs: 2, signals: [{ kind: 'question_repeated' }] })
    // However busy: ten runs with one problem are enough.
    const bad = (id: string) => run(id, { started_at: '2026-11-25T00:00:00Z', feedback: { verdict: 'bad', note: 'Too long', at: '2026-11-25T01:00:00Z' } })
    const fine = (id: string) => run(id, { started_at: '2026-11-25T00:00:00Z' })
    const busy = [...Array.from({ length: 10 }, (_, i) => bad(`b${i}`)), ...Array.from({ length: 990 }, (_, i) => fine(`f${i}`))]
    expect(agentFeedbackSummary(busy, 30, since, NOW).readiness).toMatchObject({ ready: true, runs: 10, runsSince: 1000 })
  })

  it("doesn't wait for a new version to settle when it's plainly worse", () => {
    const NOW = Date.parse('2026-12-02T00:00:00Z')
    const since = '2026-12-01T12:00:00Z'
    const bad = (id: string) => run(id, { started_at: '2026-12-01T13:00:00Z', feedback: { verdict: 'bad', note: 'Wrong totals', at: '2026-12-01T14:00:00Z' } })
    const fine = (id: string) => run(id, { started_at: '2026-12-01T13:00:00Z' })
    // 2 of 4 flagged: worth it, but the version is new.
    expect(agentFeedbackSummary([bad('1'), bad('2'), fine('3'), fine('4')], 30, since, NOW).readiness.why).toMatch(/under a day old/)
    // 3 of 6 flagged: plainly worse, judged now.
    expect(agentFeedbackSummary([bad('1'), bad('2'), bad('3'), fine('4'), fine('5'), fine('6')], 30, since, NOW).readiness).toMatchObject({ ready: true })
  })

  it('shows the model the actions changed or denied and the questions asked again', async () => {
    let asked = ''
    const model = async (messages: { content: unknown }[]) => {
      asked = String(messages[0].content)
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"summary":"s","changes":[],"instructions":"Refund the order.","open":[]}' }] }
    }
    const s = agentFeedbackSummary([
      run('6', { decisions: [{ tool: 'refund', approved: false, reason: 'Check the order first', at: '2026-11-24T00:00:00Z' }] }),
      run('7', { answers: [{ question: 'Which channel?', answer: '#support', at: '2026-11-25T00:00:00Z' }] }),
      run('8', { answers: [{ question: 'Which channel?', answer: '#support', at: '2026-11-26T00:00:00Z' }] }),
    ], 30)
    await suggestAgentImprovements(model as never, { title: 'Refunds', instructions: 'Refund the order.', tools: [], items: s.items })
    expect(asked).toContain('<action tool="refund" denied="yes">Check the order first</action>')
    expect(asked).toContain('<question asked_by_runs="2"><asked>Which channel?</asked><answer>#support</answer></question>')
    expect(asked).not.toContain('<feedback')
  })

  it('remembers for next time only what it can: a note or a changed result', () => {
    expect(runFeedbackFrom(run('1'), { verdict: 'bad', note: 'Keep the order number', remember: true })).toMatchObject({ remember: true, note: 'Keep the order number' })
    // A form's checkbox.
    expect(runFeedbackFrom(run('1'), { verdict: 'bad', final: 'Refunded $84 for order 12.', remember: 'on' })).toMatchObject({ remember: true })
    expect(() => runFeedbackFrom(run('1'), { verdict: 'bad', remember: true })).toThrow(/Say what to always follow/)
    expect(() => runFeedbackFrom(run('1'), { verdict: 'good', final: 'Refunded $84.', remember: true })).toThrow(/Say what to always follow/)
    expect(runFeedbackFrom(run('1'), { verdict: 'bad', note: 'x' }).remember).toBeUndefined()
  })

  it('is ready to act on with one piece asked to be remembered, and tells the model it is a rule', async () => {
    const one = [run('1', { feedback: { verdict: 'bad', note: 'Keep the order number', remember: true, at: '2026-11-21T00:00:00Z' } })]
    const s = agentFeedbackSummary(one, 30)
    expect(s.readiness).toMatchObject({ ready: true, strong: 1, runs: 1 })
    expect(s.readiness.signals[0]).toMatchObject({ remember: true, note: 'Keep the order number' })
    expect(s.items[0]!.remember).toBe(true)
    // Without it, the same piece isn't enough.
    expect(agentFeedbackSummary([run('1', { feedback: { verdict: 'bad', note: 'Keep the order number', at: '2026-11-21T00:00:00Z' } })], 30).readiness.ready).toBe(false)
    let asked = ''
    const model = async (messages: { content: unknown }[], system: string) => {
      asked = String(messages[0].content) + system
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"summary":"s","changes":[],"instructions":"Refund the order.","open":[]}' }] }
    }
    await suggestAgentImprovements(model as never, { title: 'Refunds', instructions: 'Refund the order.', tools: [], items: s.items })
    expect(asked).toContain('remember="yes">Keep the order number</feedback>')
    expect(asked).toContain('make it part of the prompt as a general rule, even when it')
  })

  it('is worth improving only with a share of runs flagged, one problem, and a settled version', () => {
    const NOW = Date.parse('2026-12-02T00:00:00Z')
    const bad = (id: string, note?: string) => run(id, { started_at: '2026-11-25T00:00:00Z', feedback: { verdict: 'bad', ...(note ? { note } : {}), at: '2026-11-25T01:00:00Z' } })
    const fine = (id: string) => run(id, { started_at: '2026-11-25T00:00:00Z' })
    const since = '2026-11-20T00:00:00Z'
    // Two of three runs flagged, the same kind of problem, the version 12 days old.
    expect(agentFeedbackSummary([bad('1', 'Too long'), bad('2', 'Shorter please'), fine('3')], 30, since, NOW).readiness).toMatchObject({ ready: true, runsSince: 3, pattern: '2 results flagged' })
    // Two of 100 runs: noise.
    const many = [bad('1', 'Too long'), bad('2', 'Shorter please'), ...Array.from({ length: 98 }, (_, i) => fine(`f${i}`))]
    expect(agentFeedbackSummary(many, 30, since, NOW).readiness).toMatchObject({ ready: false, why: '2 runs of 100 flagged: needs 5' })
    // A refund changed twice: one tool, one problem.
    const refund = (id: string, at: string) => run(id, { started_at: at, decisions: [{ tool: 'issue_refund', approved: true, edited: true, before: { a: 80 }, after: { a: 48 }, at }] })
    expect(agentFeedbackSummary([refund('1', '2026-11-25T00:00:00Z'), refund('2', '2026-11-26T00:00:00Z')], 30, since, NOW).readiness).toMatchObject({ ready: true, pattern: 'issue_refund changed or denied in 2 runs' })
    // A refund changed and a send denied: two different problems.
    const deny = run('2', { started_at: '2026-11-26T00:00:00Z', decisions: [{ tool: 'send_email', approved: false, reason: 'Not yet', at: '2026-11-26T00:00:00Z' }] })
    expect(agentFeedbackSummary([refund('1', '2026-11-25T00:00:00Z'), deny], 30, since, NOW).readiness).toMatchObject({ ready: false, why: "the feedback doesn't point to one problem yet" })
    // A version published a day ago isn't judged yet.
    const fresh = (id: string, note: string) => run(id, { started_at: '2026-12-01T06:00:00Z', feedback: { verdict: 'bad', note, at: '2026-12-01T07:00:00Z' } })
    expect(agentFeedbackSummary([fresh('1', 'Too long'), fresh('2', 'Shorter please')], 30, '2026-12-01T00:00:00Z', NOW).readiness).toMatchObject({ ready: false, why: "the version is 1 day old: it runs 3 days before it's judged" })
    // Not enough signals at all.
    expect(agentFeedbackSummary([bad('1')], 30, since, NOW).readiness.why).toBe('1 signal so far: needs two strong ones, or one strong and two weak')
    // Asked to remember: none of that applies.
    const remembered = run('1', { started_at: '2026-12-01T12:00:00Z', feedback: { verdict: 'bad', note: 'Keep the order number', remember: true, at: '2026-12-01T13:00:00Z' } })
    expect(agentFeedbackSummary([remembered, ...Array.from({ length: 98 }, (_, i) => fine(`f${i}`))], 30, '2026-12-01T00:00:00Z', NOW).readiness.ready).toBe(true)
  })

  it("learns only from the current version's runs: v1's fixed complaints don't reach v2's suggestions", async () => {
    // v1: five runs marked "too long". v2 fixed that; two of its runs say "wrong currency".
    const v1 = Array.from({ length: 5 }, (_, i) => run(`a${i}`, { started_at: '2026-11-10T00:00:00Z', versions: { workflow: 1 }, feedback: { verdict: 'bad', note: 'Too long, keep it under 3 sentences', at: '2026-11-11T00:00:00Z' } }))
    // A v1 run marked good: still a fair example of what to keep.
    const kept = run('g1', { started_at: '2026-11-10T00:00:00Z', versions: { workflow: 1 }, result: 'Refunded $84 for order 12.', feedback: { verdict: 'good', at: '2026-11-11T00:00:00Z' } })
    // Feedback given on a v1 run after v2 was published: still about v1.
    const late = run('a9', { started_at: '2026-11-14T00:00:00Z', versions: { workflow: 1 }, feedback: { verdict: 'bad', note: 'Too long', at: '2026-11-20T00:00:00Z' } })
    const v2 = ['b1', 'b2'].map((id) => run(id, { started_at: '2026-11-18T00:00:00Z', versions: { workflow: 2 }, feedback: { verdict: 'bad', note: 'Wrong currency: use EUR', at: '2026-11-19T00:00:00Z' } }))
    const runs = [...v1, kept, late, ...v2]
    const version = { at: '2026-11-15T00:00:00Z', number: 2 }
    expect(isRunOfAgentVersion(late, version)).toBe(false)
    expect(isRunOfAgentVersion(v2[0]!, version)).toBe(true)
    // A run from before versions were recorded: by when it started.
    expect(isRunOfAgentVersion(run('x', { started_at: '2026-11-16T00:00:00Z' }), version)).toBe(true)
    const s = agentFeedbackSummary(runs, 90, version)
    // The tab still lists everything; only v2's count as what to learn from.
    expect(s.items).toHaveLength(9)
    expect(s.actionable).toBe(2)
    let asked = ''
    const model = async (messages: { content: unknown }[]) => {
      asked = String(messages[0].content)
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"summary":"s","changes":[],"instructions":"Reply in 3 sentences.","open":[]}' }] }
    }
    const learn = s.items.filter((i) => runs.find((r) => r.run_id === i.runId && isRunOfAgentVersion(r, version)))
    await suggestAgentImprovements(model as never, { title: 'Refunds', instructions: 'Reply in 3 sentences.', tools: [], items: learn, keep: s.items })
    expect(asked).toContain('Wrong currency')
    expect(asked).not.toContain('Too long')
    expect(asked).toContain('Refunded $84 for order 12.')
    expect(asked).toContain('all on runs of this prompt')
  })

  it("keeps a good result's note as an example, and a question asked once in each of two versions isn't asked again", async () => {
    const version = { at: '2026-11-15T00:00:00Z', number: 2 }
    const praised = run('p', { started_at: '2026-11-18T00:00:00Z', versions: { workflow: 2 }, result: 'Short and right.', feedback: { verdict: 'good', note: 'Great job!', at: '2026-11-18T01:00:00Z' } })
    const s = agentFeedbackSummary([praised], 30, version)
    // The only feedback on v2 is praise: nothing to learn from, so nothing to suggest.
    expect(s.actionable).toBe(0)
    let asked = ''
    const model = async (messages: { content: unknown }[]) => {
      asked = String(messages[0].content)
      return { stop_reason: 'end_turn', content: [] }
    }
    await expect(suggestAgentImprovements(model as never, { title: 'R', instructions: 'x', tools: [], items: s.items })).rejects.toThrow(/no feedback to learn from/)
    // Next to real feedback, it's shown as a result to keep.
    const bad = run('b', { started_at: '2026-11-19T00:00:00Z', versions: { workflow: 2 }, feedback: { verdict: 'bad', note: 'Wrong currency', at: '2026-11-19T01:00:00Z' } })
    const both = agentFeedbackSummary([praised, bad], 30, version)
    await suggestAgentImprovements((async (messages: { content: unknown }[]) => { asked = String(messages[0].content); return { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"summary":"s","changes":[],"instructions":"x","open":[]}' }] } }) as never, { title: 'R', instructions: 'x', tools: [], items: both.items })
    expect(asked.split('Results people marked good')[1]).toContain('Short and right.')
    expect(asked.split('Results people marked good')[0]).not.toContain('Great job!')
    // "Which channel?" once in v1 and once in v2: not a question runs keep asking.
    const ask = (id: string, v: number, at: string) => run(id, { started_at: at, versions: { workflow: v }, answers: [{ question: 'Which channel?', answer: '#ops', at }] })
    const split = agentFeedbackSummary([ask('q1', 1, '2026-11-10T00:00:00Z'), ask('q2', 2, '2026-11-20T00:00:00Z')], 30, version)
    expect(split).toMatchObject({ items: [], actionable: 0, repeated: 0 })
    // Twice in v2: it is.
    const again = agentFeedbackSummary([ask('q2', 2, '2026-11-20T00:00:00Z'), ask('q3', 2, '2026-11-21T00:00:00Z')], 30, version)
    expect(again).toMatchObject({ actionable: 2, repeated: 1 })
    expect(again.items[0]!.answers).toEqual([expect.objectContaining({ question: 'Which channel?', asked: 2 })])
  })

  it('proposes flagged runs as eval cases, and good ones too when there are none yet', async () => {
    const sg = { learnedFrom: ['b1', 'b2', 'b3', 'b4'], keptFrom: ['g1', 'g2', 'g3'] }
    // No cases yet: three flagged to check the fix, two good to check what worked still works.
    expect(agentEvalCasesFromSuggestion(sg, [], 30)).toEqual({ flagged: ['b1', 'b2', 'b3'], good: ['g1', 'g2'] })
    // Cases already: only flagged runs, not ones already saved.
    expect(agentEvalCasesFromSuggestion(sg, [{ fromRun: 'b1' }, {}], 30)).toEqual({ flagged: ['b2', 'b3', 'b4'], good: [] })
    // Never past the limit.
    expect(agentEvalCasesFromSuggestion(sg, Array.from({ length: 29 }, () => ({})), 30)).toEqual({ flagged: ['b1'], good: [] })
    expect(agentEvalCasesFromSuggestion(sg, [], 4)).toEqual({ flagged: ['b1', 'b2', 'b3'], good: ['g1'] })
    // The suggestion says which runs it learned from and kept.
    const items = agentFeedbackSummary([
      run('b', { feedback: { verdict: 'bad', note: 'Wrong currency', at: '2026-11-19T01:00:00Z' } }),
      run('g', { feedback: { verdict: 'good', at: '2026-11-18T01:00:00Z' } }),
    ], 30).items
    const model = async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"summary":"s","changes":[],"instructions":"x","open":[]}' }] })
    expect(await suggestAgentImprovements(model as never, { title: 'R', instructions: 'x', tools: [], items })).toMatchObject({ learnedFrom: ['b'], keptFrom: ['g'] })
  })

  it("writes a person's answers to its questions into the prompt, as clarifications", async () => {
    let content = ''
    let system = ''
    const model = async (messages: { content: unknown }[], sys: string) => {
      content = String(messages[0].content)
      system = sys
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"summary":"s","changes":[{"what":"Refund up to $50 without approval","why":"Denied over the limit"}],"instructions":"Refund the order. Refund up to $50 without approval.","open":[]}' }] }
    }
    const items = agentFeedbackSummary([run('d', { decisions: [{ tool: 'issue_refund', approved: false, reason: 'Over our limit', at: '2026-11-22T00:00:00Z' }] })], 30).items
    const sg = await suggestAgentImprovements(model as never, { title: 'Refunds', instructions: 'Refund the order.', tools: [], items, answers: [{ question: 'What is the most it may refund without approval?', answer: '$50 for standard orders, $100 for VIPs' }] })
    expect(content).toContain('<clarifications>\n<answer question="What is the most it may refund without approval?">$50 for standard orders, $100 for VIPs</answer>\n</clarifications>')
    expect(system).toContain("<clarifications> holds a person's answers")
    expect(sg.open).toEqual([])
  })

  it('tells the model when the prompt it improves is a draft, and which prompt the feedback is about', async () => {
    let content = ''
    const model = async (messages: { content: unknown }[]) => {
      content = String(messages[0].content)
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"summary":"s","changes":[],"instructions":"x","open":[]}' }] }
    }
    const items = agentFeedbackSummary([run('b', { feedback: { verdict: 'bad', note: 'Too long', at: '2026-11-22T00:00:00Z' } })], 30).items
    await suggestAgentImprovements(model as never, { title: 'R', instructions: 'Reply in 3 sentences.', tools: [], items, published: 'Reply.' })
    expect(content).toContain('<prompt>\nReply in 3 sentences.\n</prompt>')
    expect(content).toContain('<published_prompt>\nReply.\n</published_prompt>')
    expect(content).toContain('all on runs of the published prompt')
    expect(content).not.toContain('all on runs of this prompt')
    // Without a draft, the feedback is on this prompt.
    await suggestAgentImprovements(model as never, { title: 'R', instructions: 'Reply.', tools: [], items })
    expect(content).toContain('all on runs of this prompt')
    expect(content).not.toContain('<published_prompt>')
  })
})

