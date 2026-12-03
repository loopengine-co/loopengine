import { describe, expect, it, vi } from 'vitest'
import { capToolResult, shrinkRunToolResults, shrinkToolResults } from '#core/tool-result-limits.js'
import { runAgent, type Message, type ModelCall, type ModelResponse } from '#core/run-agent.js'
import type { AgentConfig, ToolDefinition } from '#core/agent-config.js'
import type { LoopEvent } from '#core/loop-events.js'

const result = (id: string, content: string) => ({ type: 'tool_result', tool_use_id: id, content })
const turn = (id: string, content: string): Message[] => [
  { role: 'assistant', content: [{ type: 'tool_use', id, name: 'fetch', input: {} }] },
  { role: 'user', content: [result(id, content)] },
]
const contentOf = (m: Message) => ((m.content as { content?: string }[])[0]!.content ?? '')

describe('a tool result shown to the model', () => {
  it('keeps the start of a long one, and says how much was cut and what to do', () => {
    expect(capToolResult('short', 100)).toBe('short')
    const capped = capToolResult('x'.repeat(150_000))
    expect(capped.startsWith('x'.repeat(40_000))).toBe(true)
    expect(capped).toContain('[…cut: 110,000 more characters, too long to show in full. If you need what\'s missing, ask the tool for less at a time')
  })

  it('shortens earlier turns first, then the latest, so a retry is never the same request', () => {
    const messages: Message[] = [{ role: 'user', content: 'Run the digest.' }, ...turn('a', 'A'.repeat(30_000)), ...turn('b', 'B'.repeat(30_000))]
    expect(shrinkToolResults(messages, { keepLast: 2, max: 4_000 })).toBe(1)
    expect(contentOf(messages[2]!).length).toBeLessThan(4_300)
    expect(contentOf(messages[4]!)).toBe('B'.repeat(30_000))
    // Nothing older left to shorten: the latest turn next.
    expect(shrinkRunToolResults(messages)).toBe(1)
    expect(contentOf(messages[4]!).length).toBeLessThan(8_300)
    expect(shrinkRunToolResults(messages)).toBe(2)
    expect(shrinkRunToolResults(messages)).toBe(0)
    // The run's instructions are never touched.
    expect(messages[0]).toEqual({ role: 'user', content: 'Run the digest.' })
  })
})

describe('a run whose own tool results outgrow the context', () => {
  const config = (overrides: Partial<AgentConfig> = {}): AgentConfig => ({ name: 'test-agent', systemPrompt: 'You are a test agent.', rules: [], defaultDecision: 'deny', ...overrides })
  const fetchTool: ToolDefinition = {
    name: 'fetch',
    description: 'Fetches a page',
    input_schema: { type: 'object', properties: {} },
    execute: async () => 'P'.repeat(35_000),
  }
  const toolUse = (id: string): ModelResponse => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name: 'fetch', input: {} }] })
  const size = (messages: Message[]) => JSON.stringify(messages).length

  it('caps a huge result before it reaches the model', async () => {
    const huge: ToolDefinition = { ...fetchTool, execute: async () => 'H'.repeat(500_000) }
    let seen = 0
    const modelCall: ModelCall = vi.fn(async (messages) => {
      seen = size(messages)
      return modelCall.mock.calls.length === 1 ? toolUse('t1') : { stop_reason: 'end_turn', content: [{ type: 'text', text: 'done' }] }
    })
    const out = await runAgent(config({ tools: [huge], rules: [{ scopePattern: 'default/production/test-agent', tool: 'fetch', decision: 'allow' }] }), modelCall, 'Fetch it', [])
    expect(out.text).toBe('done')
    expect(seen).toBeLessThan(50_000)
  })

  it('shortens its own earlier results and carries on, with no earlier history to compact', async () => {
    // The model takes up to 60,000 characters: two full pages and the
    // instructions are more, and nothing came before this run.
    const events: LoopEvent[] = []
    let calls = 0
    const modelCall: ModelCall = vi.fn(async (messages) => {
      calls++
      if (size(messages) > 60_000) throw { status: 400, message: 'prompt is too long: exceeds maximum context length' }
      return calls < 3 ? toolUse(`t${calls}`) : { stop_reason: 'end_turn', content: [{ type: 'text', text: 'digest written' }] }
    })
    const out = await runAgent(config({ tools: [fetchTool], rules: [{ scopePattern: 'default/production/test-agent', tool: 'fetch', decision: 'allow' }] }), modelCall, 'Write the digest.', [], { onEvent: (e) => events.push(e) })
    expect(out.text).toBe('digest written')
    expect(events.some((e) => e.type === 'prompt:compaction')).toBe(true)
    // The first page was shortened, the latest kept whole.
    const results = out.history.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === 'tool_result')
    expect((results[0]!.content as string).length).toBeLessThan(4_300)
    expect(results[1]!.content).toBe('P'.repeat(35_000))
  })
})

describe('a run close to its context budget', () => {
  const config = (overrides: Partial<AgentConfig> = {}): AgentConfig => ({ name: 'test-agent', systemPrompt: 'You are a test agent.', rules: [{ scopePattern: 'default/production/test-agent', tool: 'fetch', decision: 'allow' }], defaultDecision: 'deny', ...overrides })
  const page = (n: number): ToolDefinition => ({ name: 'fetch', description: 'Fetches a page', input_schema: { type: 'object', properties: {} }, execute: async () => 'P'.repeat(n) })
  const toolUse = (id: string): ModelResponse => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name: 'fetch', input: {} }] })
  const text = (m: Message) => (typeof m.content === 'string' ? m.content : m.content.map((b) => b.text ?? b.content ?? '').join(' '))

  it('reminds each call once past the soft limit, and never keeps the reminder', async () => {
    const reminded: number[] = []
    const modelCall: ModelCall = vi.fn(async (messages) => {
      reminded.push(messages.filter((m) => text(m).includes('close to its context limit')).length)
      return modelCall.mock.calls.length < 6 ? toolUse(`t${modelCall.mock.calls.length}`) : { stop_reason: 'end_turn', content: [{ type: 'text', text: 'done' }] }
    })
    // 2,000 tokens of budget: each page is 1,500 characters (~375 tokens), so the fourth passes 70%.
    const out = await runAgent(config({ tools: [page(1_500)], contextBudgetTokens: 2_000 }), modelCall, 'Read the pages.', [])
    expect(out.text).toBe('done')
    // Not at first; once past 70%, on the latest message of that call only.
    expect(reminded[0]).toBe(0)
    expect(reminded.slice(-1)[0]).toBe(1)
    expect(Math.max(...reminded)).toBe(1)
    expect(out.history.some((m) => text(m).includes('close to its context limit'))).toBe(false)
    expect(out.history.some((m) => m.role === 'system')).toBe(false)
  })

  it('compacts before sending once over the hard limit, instead of waiting to be refused', async () => {
    const events: LoopEvent[] = []
    let biggest = 0
    const modelCall: ModelCall = vi.fn(async (messages) => {
      biggest = Math.max(biggest, JSON.stringify(messages).length)
      return modelCall.mock.calls.length < 3 ? toolUse(`t${modelCall.mock.calls.length}`) : { stop_reason: 'end_turn', content: [{ type: 'text', text: 'done' }] }
    })
    // 5,000 tokens (~20,000 characters) of budget; two 12,000-character pages are over 92%.
    const out = await runAgent(config({ tools: [page(12_000)], contextBudgetTokens: 5_000 }), modelCall, 'Read the pages.', [], { onEvent: (e) => events.push(e) })
    expect(out.text).toBe('done')
    expect(events.some((e) => e.type === 'prompt:compaction')).toBe(true)
    // The first page was shortened before the call, so no request carried both whole.
    expect(biggest).toBeLessThan(24_000)
  })
})

describe('a reply cut off at the output limit', () => {
  const config = (overrides: Partial<AgentConfig> = {}): AgentConfig => ({ name: 'test-agent', systemPrompt: 'You are a test agent.', rules: [{ scopePattern: 'default/production/test-agent', tool: 'fetch', decision: 'allow' }], defaultDecision: 'deny', ...overrides })
  const cut = (...content: ModelResponse['content']): ModelResponse => ({ stop_reason: 'max_tokens', content })
  const done = (text: string): ModelResponse => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] })

  it('goes on where it stopped and joins the parts, every text block kept', async () => {
    const events: LoopEvent[] = []
    const replies = [cut({ type: 'text', text: 'Part one, ' }, { type: 'text', text: 'and two, ' }), done('and the end.')]
    const modelCall: ModelCall = vi.fn(async () => replies.shift()!)
    const out = await runAgent(config(), modelCall, 'Write it.', [], { onEvent: (e) => events.push(e) })
    expect(out.text).toBe('Part one, and two, and the end.')
    expect(events.filter((e) => e.type === 'loop:truncated')).toEqual([{ type: 'loop:truncated', toolCall: false, continued: true }])
    expect(out.history.some((m) => typeof m.content === 'string' && m.content.startsWith('Your reply was cut off'))).toBe(true)
  })

  it('says so when it is still cut off after the continuations', async () => {
    const modelCall: ModelCall = vi.fn(async () => cut({ type: 'text', text: 'more ' }))
    const out = await runAgent(config(), modelCall, 'Write it.', [])
    expect(modelCall).toHaveBeenCalledTimes(3)
    expect(out.text).toBe("more more more \n\n[Cut off: this reply reached the model's output limit.]")
  })

  it("doesn't run a tool call cut off half-written, and asks for it again", async () => {
    const ran: unknown[] = []
    const fetchTool: ToolDefinition = { name: 'fetch', description: 'Fetches', input_schema: { type: 'object', properties: {} }, execute: async (input) => { ran.push(input); return 'page' } }
    const replies: ModelResponse[] = [
      cut({ type: 'text', text: 'Fetching.' }, { type: 'tool_use', id: 't1', name: 'fetch', input: { url: 'https://exa' } }),
      { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't2', name: 'fetch', input: { url: 'https://example.com' } }] },
      done('Fetched it.'),
    ]
    const modelCall: ModelCall = vi.fn(async () => replies.shift()!)
    const out = await runAgent(config({ tools: [fetchTool] }), modelCall, 'Fetch it.', [])
    expect(out.text).toBe('Fetched it.')
    expect(ran).toEqual([{ url: 'https://example.com' }])
    // The cut call isn't in the history unanswered: only the complete one, with its result.
    const uses = out.history.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === 'tool_use').map((b) => b.id)
    expect(uses).toEqual(['t2'])
  })
})

describe('a call to a tool the agent does not have', () => {
  it('gets a clear error, with no approval asked for, and the run carries on', async () => {
    const asked: string[] = []
    const echo: ToolDefinition = { name: 'echo', description: 'Echoes', input_schema: { type: 'object', properties: {} }, execute: async () => 'echoed' }
    const replies: ModelResponse[] = [
      { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'teleport', input: { to: 'mars' } }] },
      { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Used echo instead.' }] },
    ]
    const modelCall: ModelCall = vi.fn(async () => replies.shift()!)
    const out = await runAgent({ name: 'test-agent', systemPrompt: 'x', rules: [], defaultDecision: 'ask', tools: [echo] }, modelCall, 'Go.', [], {
      approver: { requestApproval: async (req: { tool: string }) => { asked.push(req.tool); return true } } as never,
    })
    expect(out.text).toBe('Used echo instead.')
    expect(asked).toEqual([])
    const result = out.history.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).find((b) => b.type === 'tool_result')!
    expect(result).toMatchObject({ tool_use_id: 't1', is_error: true })
    expect(result.content).toContain('Unknown tool: teleport.')
    expect(result.content).toContain('echo')
  })
})
