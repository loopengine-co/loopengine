import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AgentConfig } from '#core/agent-config.js'
import { setAgentDir } from '#core/agent-env.js'
import { listEvents, openAuditDb, setAuditDb } from '#core/audit-store.js'
import { runAgent, type Message, type ModelCall, type ModelResponse } from '#core/run-agent.js'
import { toolsRun } from '#core/run-events.js'
import { FileRunStore, WorkflowRunner, listRuns, setRunStore } from '#core/workflow-runs.js'
import { taskForToolsUsed } from '#core/workflows.js'
import { eventAction, eventText } from '#web/audit-admin.js'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'le-conversations-'))
  setRunStore(new FileRunStore(dir))
  setAuditDb(openAuditDb(dir))
})

afterEach(() => {
  setAuditDb(undefined)
  rmSync(dir, { recursive: true, force: true })
})

const tasks = [
  { id: 'ad-images', instructions: 'Call `read_ad_source`, then `generate_ad_images`; zip with zip_ad_images.' },
  { id: 'ad-copy', instructions: 'Find it with search_products and get_product, then save_ad_draft.' },
  { id: 'brief', instructions: 'Use search_products to pick products.', allowedTools: ['get_product'] },
]

describe('which task a conversation followed', () => {
  it('is the task its tools point at, by tools only that task names', () => {
    expect(taskForToolsUsed(tasks, ['read_ad_source', 'generate_ad_images'])).toBe('ad-images')
    expect(taskForToolsUsed(tasks, ['save_ad_draft', 'search_products'])).toBe('ad-copy')
  })

  it('is none when the tools are shared, unknown, tied or absent', () => {
    expect(taskForToolsUsed(tasks, ['search_products', 'get_product'])).toBeUndefined()
    expect(taskForToolsUsed(tasks, ['weather'])).toBeUndefined()
    expect(taskForToolsUsed(tasks, ['zip_ad_images', 'save_ad_draft'])).toBeUndefined()
    expect(taskForToolsUsed(tasks, [])).toBeUndefined()
    // A name inside another word isn't a mention.
    expect(taskForToolsUsed([{ id: 'a', instructions: 'use my_read_ad_source_v2' }], ['read_ad_source'])).toBeUndefined()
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
  const runner = new WorkflowRunner({ execute: async () => ({ kind: 'done', text: '' }) })

  it('starts on its first turn that runs a tool, then follows each turn', async () => {
    const base = { agent: 'ads-agent', sessionId: 'telegram--100-7', via: 'telegram' as const, askedBy: 'Evan Y' }
    expect(await runner.recordConversationTurn({ ...base, message: 'hi', result: 'Hello!', tools: [] })).toBeUndefined()
    expect(await listRuns('ads-agent')).toHaveLength(0)

    const first = await runner.recordConversationTurn({ ...base, message: 'ad images from https://x/p/1', result: 'How many?', tools: ['read_ad_source'], workflowId: 'ad-images' })
    expect(first).toMatchObject({ source: 'message', via: 'telegram', asked_by: 'Evan Y', workflow_id: 'ad-images', status: 'done', message: 'ad images from https://x/p/1', tools_used: ['read_ad_source'] })

    // A later turn with no tools still counts, and waits on a decision.
    await runner.recordConversationTurn({ ...base, message: '4, mobile', result: 'Needs approval', tools: ['generate_ad_images'], pendingIds: ['p1'] })
    let [run] = await listRuns('ads-agent')
    expect(run).toMatchObject({ run_id: first!.run_id, status: 'awaiting_approval', pending_ids: ['p1'], tools_used: ['read_ad_source', 'generate_ad_images'], message: 'ad images from https://x/p/1' })

    await runner.recordConversationTurn({ ...base, message: '', result: 'Ready: https://x/shared/t', tools: [] })
    ;[run] = await listRuns('ads-agent')
    expect(run).toMatchObject({ status: 'done', result: 'Ready: https://x/shared/t', workflow_id: 'ad-images' })
    expect(run).not.toHaveProperty('pending_ids')
    expect(run.finished_at).toBeTruthy()
    expect(await listRuns('ads-agent', { workflowId: 'ad-images' })).toHaveLength(1)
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
