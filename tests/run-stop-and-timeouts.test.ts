import { describe, expect, it, vi } from 'vitest'
import { ToolLane, ToolStoppedError, ToolTimeoutError, type ToolCall } from '#core/toollane.js'
import { runAgent, type Message, type ModelCall, type ModelResponse } from '#core/run-agent.js'
import type { AgentConfig, ToolDefinition } from '#core/agent-config.js'

const never = () => new Promise<never>(() => {})
const collect = async (it: AsyncGenerator<unknown>) => { const out = []; for await (const x of it) out.push(x); return out }

describe('the tool lane', () => {
  it('gives up on a call that runs too long, without holding up the rest of its lane', async () => {
    let signalled: AbortSignal | undefined
    const calls: ToolCall[] = [
      { id: 'a', name: 'hangs', timeoutMs: 30, execute: (signal) => { signalled = signal; return never() } },
      { id: 'b', name: 'quick', execute: async () => 'ok' },
    ]
    const results = await collect(new ToolLane({ isSafe: () => true }).run(calls)) as { id: string; status: string; error?: unknown; value?: unknown }[]
    expect(results[0]).toMatchObject({ id: 'a', status: 'rejected' })
    expect(results[0]!.error).toBeInstanceOf(ToolTimeoutError)
    expect(String(results[0]!.error)).toContain('hangs timed out after 0s')
    expect(results[1]).toMatchObject({ id: 'b', status: 'fulfilled', value: 'ok' })
    // The tool was told, so it could stop early.
    expect(signalled?.aborted).toBe(true)
  })

  it('fails the calls still running when the run is stopped', async () => {
    const stop = new AbortController()
    setTimeout(() => stop.abort(), 20)
    const results = await collect(new ToolLane({ isSafe: () => false }).run([{ id: 'a', name: 'hangs', execute: never }], stop.signal)) as { error?: unknown }[]
    expect(results[0]!.error).toBeInstanceOf(ToolStoppedError)
  })
})

describe('a run', () => {
  const config = (tools: ToolDefinition[], overrides: Partial<AgentConfig> = {}): AgentConfig => ({ name: 'test-agent', systemPrompt: 'x', rules: [{ scopePattern: 'default/production/test-agent', tool: 'hangs', decision: 'allow' }], defaultDecision: 'deny', tools, ...overrides })
  const use = (id: string, name: string): ModelResponse => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input: {} }] })
  const results = (history: Message[]) => history.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === 'tool_result')

  it('carries on past a tool that times out, with an error result saying so', async () => {
    const hangs: ToolDefinition = { name: 'hangs', description: 'x', input_schema: { type: 'object', properties: {} }, timeoutMs: 30, execute: never }
    const replies: ModelResponse[] = [use('t1', 'hangs'), { stop_reason: 'end_turn', content: [{ type: 'text', text: 'It timed out; moving on.' }] }]
    const out = await runAgent(config([hangs]), vi.fn(async () => replies.shift()!) as ModelCall, 'Go.', [])
    expect(out.text).toBe('It timed out; moving on.')
    expect(results(out.history)[0]).toMatchObject({ tool_use_id: 't1', is_error: true })
    expect(String(results(out.history)[0]!.content)).toContain('timed out')
  })

  it('takes its tool timeout from the agent when the tool has none', async () => {
    const hangs: ToolDefinition = { name: 'hangs', description: 'x', input_schema: { type: 'object', properties: {} }, execute: never }
    const replies: ModelResponse[] = [use('t1', 'hangs'), { stop_reason: 'end_turn', content: [{ type: 'text', text: 'done' }] }]
    const out = await runAgent(config([hangs], { toolTimeoutMs: 30 }), vi.fn(async () => replies.shift()!) as ModelCall, 'Go.', [])
    expect(out.text).toBe('done')
  })

  it('stops while waiting on the model', async () => {
    const stop = new AbortController()
    const modelCall: ModelCall = vi.fn(() => { setTimeout(() => stop.abort(), 10); return never() })
    const out = await runAgent(config([]), modelCall, 'Go.', [], { signal: stop.signal })
    expect(out.stopReason).toBe('aborted')
  })

  it('stops during a hung tool, with every tool call answered', async () => {
    const stop = new AbortController()
    const hangs: ToolDefinition = { name: 'hangs', description: 'x', input_schema: { type: 'object', properties: {} }, execute: () => { setTimeout(() => stop.abort(), 10); return never() } }
    const modelCall: ModelCall = vi.fn(async () => use('t1', 'hangs'))
    const out = await runAgent(config([hangs]), modelCall, 'Go.', [], { signal: stop.signal })
    expect(out.stopReason).toBe('aborted')
    expect(modelCall).toHaveBeenCalledTimes(1)
    expect(results(out.history)).toEqual([expect.objectContaining({ tool_use_id: 't1', is_error: true })])
  })
})
