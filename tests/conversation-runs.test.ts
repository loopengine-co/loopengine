import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AgentConfig } from '#core/agent-config.js'
import { setAgentDir } from '#core/agent-env.js'
import { listEvents, openAuditDb, setAuditDb } from '#core/audit-store.js'
import { runAgent, type Message, type ModelCall, type ModelResponse } from '#core/run-agent.js'
import { toolsRun } from '#core/run-events.js'
import { FileAgentRunStore, AgentRunner, listAgentRuns, setAgentRunStore } from '#core/agent-runs.js'
import { agentJobForToolsUsed } from '#core/agent-jobs.js'
import { eventAction, eventText } from '#web/audit-admin.js'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'le-conversations-'))
  setAgentRunStore(new FileAgentRunStore(dir))
  setAuditDb(openAuditDb(dir))
})

afterEach(() => {
  setAuditDb(undefined)
  rmSync(dir, { recursive: true, force: true })
})

const workflows = [
  { id: 'ad-images', instructions: 'Call `read_ad_source`, then `generate_ad_images`; zip with zip_ad_images.' },
  { id: 'ad-copy', instructions: 'Find it with search_products and get_product, then save_ad_draft.' },
  { id: 'brief', instructions: 'Use search_products to pick products.', allowedTools: ['get_product'] },
]

describe('which workflow a conversation followed', () => {
  it('is the workflow its tools point at, by tools only that workflow names', () => {
    expect(agentJobForToolsUsed(workflows, ['read_ad_source', 'generate_ad_images'])).toBe('ad-images')
    expect(agentJobForToolsUsed(workflows, ['save_ad_draft', 'search_products'])).toBe('ad-copy')
  })

  it('is none when the tools are shared, unknown, tied or absent', () => {
    expect(agentJobForToolsUsed(workflows, ['search_products', 'get_product'])).toBeUndefined()
    expect(agentJobForToolsUsed(workflows, ['weather'])).toBeUndefined()
    expect(agentJobForToolsUsed(workflows, ['zip_ad_images', 'save_ad_draft'])).toBeUndefined()
    expect(agentJobForToolsUsed(workflows, [])).toBeUndefined()
    // A name inside another word isn't a mention.
    expect(agentJobForToolsUsed([{ id: 'a', instructions: 'use my_read_ad_source_v2' }], ['read_ad_source'])).toBeUndefined()
  })
})

describe('the tools that ran in a turn', () => {
  it("are the agent's own that worked, in first-use order", () => {
    const turn: Message[] = [
      { role: 'assistant', content: [{ type: 'tool_use', id: 'a', name: 'read_ad_source', input: {} }, { type: 'tool_use', id: 'b', name: 'system_ask_user', input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a', content: '{}' }, { type: 'tool_result', tool_use_id: 'b', content: 'yes' }] },
      { role: 'assistant', content: [{ type: 'tool_use', id: 'c', name: 'generate_ad_images', input: {} }, { type: 'tool_use', id: 'd', name: 'zip_ad_images', input: {} }, { type: 'tool_use', id: 'e', name: 'read_ad_source', input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'c', content: 'ok' }, { type: 'tool_result', tool_use_id: 'd', content: 'Denied.', is_error: true }, { type: 'tool_result', tool_use_id: 'e', content: '{}' }] },
    ]
    expect(toolsRun(turn)).toEqual(['read_ad_source', 'generate_ad_images'])
  })
})

describe('a conversation kept as a run', () => {
  const runner = new AgentRunner({ execute: async () => ({ kind: 'done', text: '' }) })
  const base = { agent: 'ads-agent', sessionId: 'telegram--100-7', via: 'telegram' as const, askedBy: 'Evan Y', idleMs: 24 * 3_600_000, canAskFeedback: true }
  const at = (min: number) => Date.parse('2026-12-11T10:00:00Z') + min * 60_000

  it('starts on its first turn that runs a tool, saying what was first asked, and follows each turn', async () => {
    expect(await runner.recordConversationTurn({ ...base, message: 'make ad images', result: 'Send me the link', tools: [], now: at(0) })).toEqual({ askFeedback: false })
    expect(await listAgentRuns('ads-agent')).toHaveLength(0)

    const first = await runner.recordConversationTurn({ ...base, message: 'https://x/p/1', result: 'How many, which format?', tools: ['read_ad_source'], workflowId: 'ad-images', now: at(1) })
    expect(first.askFeedback).toBe(false)
    expect(first.run).toMatchObject({ source: 'message', via: 'telegram', asked_by: 'Evan Y', workflow_id: 'ad-images', status: 'running', message: 'make ad images', tools_used: ['read_ad_source'] })

    // A turn with no tool is the same run; waiting on a decision.
    await runner.recordConversationTurn({ ...base, message: '4, mobile', result: 'Needs approval', tools: ['generate_ad_images'], pendingIds: ['p1'], now: at(2) })
    let [run] = await listAgentRuns('ads-agent')
    expect(run).toMatchObject({ run_id: first.run!.run_id, status: 'awaiting_approval', pending_ids: ['p1'], tools_used: ['read_ad_source', 'generate_ad_images'] })

    // Finished: feedback asked once, never again for this run.
    const done = await runner.recordConversationTurn({ ...base, message: '', result: 'Ready: https://x/shared/t', tools: [], finished: true, now: at(5) })
    expect(done.askFeedback).toBe(true)
    ;[run] = await listAgentRuns('ads-agent')
    expect(run).toMatchObject({ status: 'done', result: 'Ready: https://x/shared/t', feedback_asked: true })
    expect(run).not.toHaveProperty('pending_ids')
    const zip = await runner.recordConversationTurn({ ...base, message: 'zip them', result: 'Here: https://x/z', tools: ['zip_ad_images'], workflowId: 'ad-images', finished: true, now: at(6) })
    expect(zip).toMatchObject({ askFeedback: false, run: { run_id: first.run!.run_id } })
    expect(await listAgentRuns('ads-agent', { workflowId: 'ad-images' })).toHaveLength(1)
  })

  it('starts a new run after the conversation went quiet, or when it moves to another task', async () => {
    const one = await runner.recordConversationTurn({ ...base, sessionId: 'telegram-dm-9', idleMs: 3_600_000, message: 'images of x', tools: ['read_ad_source'], workflowId: 'ad-images', finished: true, now: at(0) })
    const two = await runner.recordConversationTurn({ ...base, sessionId: 'telegram-dm-9', idleMs: 3_600_000, message: 'images of y', tools: ['read_ad_source'], workflowId: 'ad-images', now: at(90) })
    expect(two.run!.run_id).not.toBe(one.run!.run_id)
    const three = await runner.recordConversationTurn({ ...base, sessionId: 'telegram-dm-9', idleMs: 3_600_000, message: 'now ad copy', tools: ['save_ad_draft'], workflowId: 'ad-copy', finished: true, now: at(92) })
    expect(three.run).toMatchObject({ workflow_id: 'ad-copy', message: 'now ad copy' })
    const runs = await listAgentRuns('ads-agent')
    expect(runs.find((r) => r.run_id === one.run!.run_id)).toMatchObject({ closed: 'quiet', status: 'done' })
    // Moved on, not left unanswered.
    expect(runs.find((r) => r.run_id === two.run!.run_id)).toMatchObject({ closed: 'switched', status: 'done' })
    expect(runs.find((r) => r.run_id === two.run!.run_id)).not.toHaveProperty('no_reply')
  })

  it('asks for feedback only where it can show a link', async () => {
    const r = await runner.recordConversationTurn({ ...base, sessionId: 'chat-1', via: 'chat', canAskFeedback: false, message: 'go', tools: ['read_ad_source'], finished: true, now: at(0) })
    expect(r.askFeedback).toBe(false)
  })

  it('ends a run left open when it goes quiet, and keeps one waiting on a decision', async () => {
    await runner.recordConversationTurn({ ...base, sessionId: 'telegram--1-1', message: 'a', tools: ['read_ad_source'], now: at(0) })
    await runner.recordConversationTurn({ ...base, sessionId: 'telegram--1-2', message: 'b', tools: ['generate_ad_images'], pendingIds: ['p9'], now: at(0) })
    expect(await runner.closeQuietConversations(() => 24 * 3_600_000, at(60))).toBe(0)
    expect(await runner.closeQuietConversations(() => 24 * 3_600_000, at(25 * 60))).toBe(1)
    const runs = await listAgentRuns('ads-agent')
    expect(runs.find((r) => r.session_id === 'telegram--1-1')).toMatchObject({ status: 'done', closed: 'quiet', no_reply: true })
    expect(runs.find((r) => r.session_id === 'telegram--1-2')).toMatchObject({ status: 'awaiting_approval' })
  })

  it('stays out of the lookup that resumes task runs', async () => {
    await runner.recordConversationTurn({ agent: 'ads-agent', sessionId: 'chat-1', via: 'chat', message: 'go', tools: ['read_ad_source'] })
    expect(await runner.forSession('chat-1')).toBeUndefined()
  })
})

describe('tool calls in the audit log', () => {
  it('records each call that ran, worked or failed, not only decisions', async () => {
    const config: AgentConfig = {
      name: 'ops',
      systemPrompt: 'Test agent.',
      tools: [
        { name: 'export_sales', description: 'x', input_schema: { type: 'object', properties: {} }, execute: async () => ({ ok: true }) },
        { name: 'broken', description: 'x', input_schema: { type: 'object', properties: {} }, execute: async () => { throw new Error('quota exceeded') } },
      ],
      rules: [{ scopePattern: '*/*/*', tool: 'export_sales', decision: 'allow' }, { scopePattern: '*/*/*', tool: 'broken', decision: 'allow' }],
      defaultDecision: 'deny',
    }
    setAgentDir(config, dir)
    let call = 0
    const model: ModelCall = async (): Promise<ModelResponse> =>
      ++call === 1
        ? { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'export_sales', input: { month: 'March' } }, { type: 'tool_use', id: 't2', name: 'broken', input: {} }] }
        : { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done.' }] }
    await runAgent(config, model, 'export March', [], { sessionId: 'chat-9' })
    const events = listEvents({ agent: 'ops', kind: 'tool' })
    expect(events.map((e) => [e.data.tool, e.data.ok, e.data.session_id])).toEqual(expect.arrayContaining([['export_sales', true, 'chat-9'], ['broken', false, 'chat-9']]))
    const ran = events.find((e) => e.data.tool === 'export_sales')!
    expect(ran.data.args).toEqual({ month: 'March' })
    expect(eventText(ran).what).toBe('Ran export_sales')
    const failed = events.find((e) => e.data.tool === 'broken')!
    expect(eventText(failed)).toMatchObject({ what: 'Failed broken' })
    expect(eventText(failed).detail).toContain('quota exceeded')
    expect(eventAction(failed).action).toBe('Tool call failed')
  })
})
