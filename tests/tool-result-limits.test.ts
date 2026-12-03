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
