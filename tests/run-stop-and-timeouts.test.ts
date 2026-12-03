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
    // The quick one first: it isn't held back by the one that hangs.
    expect(results.map((r) => r.id)).toEqual(['b', 'a'])
    const hung = results.find((r) => r.id === 'a')!
    expect(hung).toMatchObject({ status: 'rejected' })
    expect(hung.error).toBeInstanceOf(ToolTimeoutError)
    expect(String(hung.error)).toContain('hangs timed out after 0s')
    expect(results.find((r) => r.id === 'b')).toMatchObject({ status: 'fulfilled', value: 'ok' })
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

describe('a call that keeps failing the same way', () => {
  const config = (tools: ToolDefinition[]): AgentConfig => ({ name: 'test-agent', systemPrompt: 'x', rules: [{ scopePattern: 'default/production/test-agent', tool: 'lookup', decision: 'allow' }], defaultDecision: 'deny', tools })
  const call = (n: number, input: Record<string, unknown> = { order: 'A-1' }): ModelResponse => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `t${n}`, name: 'lookup', input }] })
  const results = (history: Message[]) => history.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === 'tool_result').map((b) => String(b.content))

  it('is told to stop repeating it on the third failure, and the run stops on the fifth', async () => {
    const lookup: ToolDefinition = { name: 'lookup', description: 'x', input_schema: { type: 'object', properties: {} }, execute: async () => { throw new Error('order service is down') } }
    let n = 0
    const modelCall: ModelCall = vi.fn(async () => call(++n))
    const out = await runAgent(config([lookup]), modelCall, 'Look it up.', [])
    expect(out.stopReason).toBe('repeated_error')
    expect(modelCall).toHaveBeenCalledTimes(5)
    expect(out.text).toBe('Stopped: lookup failed 5 times in a row with the same error: Error: order service is down')
    const r = results(out.history)
    expect(r).toHaveLength(5)
    expect(r[1]).not.toContain('failed 2 times')
    expect(r[2]).toContain('This exact call has now failed 3 times in a row with the same error.')
    expect(r[3]).toContain('failed 4 times in a row')
  })

  it('starts over when the error changes or the input does', async () => {
    let fails = 0
    const lookup: ToolDefinition = { name: 'lookup', description: 'x', input_schema: { type: 'object', properties: {} }, execute: async () => { throw new Error(`error ${++fails % 2}`) } }
    let n = 0
    // Alternating errors, then a different input: never three of the same in a row.
    const replies = [call(1), call(2), call(3), call(4), call(5, { order: 'B-2' }), { stop_reason: 'end_turn', content: [{ type: 'text', text: 'gave up' }] } as ModelResponse]
    const modelCall: ModelCall = vi.fn(async () => replies[n++]!)
    const out = await runAgent(config([lookup]), modelCall, 'Look it up.', [])
    expect(out.text).toBe('gave up')
    expect(results(out.history).some((r) => r.includes('failed 3 times'))).toBe(false)
  })
})

describe('parallel tool calls', () => {
  const wait = (ms: number, value: string) => new Promise<string>((r) => setTimeout(() => r(value), ms))

  it('are yielded as they finish, the fastest first', async () => {
    const calls: ToolCall[] = [
      { id: 'slow', name: 'slow', execute: () => wait(60, 'slow') },
      { id: 'fast', name: 'fast', execute: () => wait(5, 'fast') },
    ]
    const out = await collect(new ToolLane({ isSafe: () => true }).run(calls)) as { id: string }[]
    expect(out.map((r) => r.id)).toEqual(['fast', 'slow'])
  })

  it('are reported as they finish, and kept in the history in the order they were made', async () => {
    const tool = (name: string, ms: number): ToolDefinition => ({ name, description: 'x', input_schema: { type: 'object', properties: {} }, safe: true, execute: () => wait(ms, name) })
    const replies: ModelResponse[] = [
      { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'slow', input: {} }, { type: 'tool_use', id: 't2', name: 'fast', input: {} }] },
      { stop_reason: 'end_turn', content: [{ type: 'text', text: 'done' }] },
    ]
    const reported: string[] = []
    const cfg: AgentConfig = { name: 'test-agent', systemPrompt: 'x', defaultDecision: 'deny', tools: [tool('slow', 60), tool('fast', 5)], rules: ['slow', 'fast'].map((t) => ({ scopePattern: 'default/production/test-agent', tool: t, decision: 'allow' as const })) }
    const out = await runAgent(cfg, vi.fn(async () => replies.shift()!) as ModelCall, 'Go.', [], { onEvent: (e) => { if (e.type === 'tool:result') reported.push(e.tool) } })
    expect(reported).toEqual(['fast', 'slow'])
    const results = out.history.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === 'tool_result')
    expect(results.map((b) => b.tool_use_id)).toEqual(['t1', 't2'])
  })
})
