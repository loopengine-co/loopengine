import { describe, expect, it, vi } from 'vitest'
import { runAgent, type ModelCall, type ModelResponse } from '#core/run-agent.js'
import type { AgentConfig, ToolDefinition } from '#core/agent-config.js'
import { RESULT_WITHHELD, SafeRuleSet, conditionError, inputError, runAfterToolCall, runBeforeToolCall, safeJson } from '#core/security/tool-guards.js'

const scope = { tenant: 'acme', environment: 'production', agent: 'shop' }

describe('SafeRuleSet', () => {
  const rules = new SafeRuleSet(
    [
      { name: 'big-refunds', scopePattern: '*/*/*', tool: 'refund', decision: 'deny', when: { field: 'amount', op: 'gt', value: 500 } },
      { name: 'refunds', scopePattern: '*/*/*', tool: 'refund', decision: 'allow' },
    ],
    'ask',
  )

  it('applies a Never rule whose condition can\'t be judged, instead of letting a broader Allow win', () => {
    expect(rules.resolve('refund', { amount: '$1,000' }, scope)[0]).toBe('deny')
    expect(rules.resolve('refund', { amount: { value: 1000 } }, scope)[0]).toBe('deny')
    expect(rules.resolve('refund', { amount: Number.NaN }, scope)[0]).toBe('deny')
  })

  it('still judges comparable values, and a missing argument as false', () => {
    expect(rules.resolve('refund', { amount: 1000 }, scope)[0]).toBe('deny')
    expect(rules.resolve('refund', { amount: 20 }, scope)[0]).toBe('allow')
    expect(rules.resolve('refund', {}, scope)[0]).toBe('allow')
  })

  it('never throws on a malformed condition: Never and Ask me rules apply, Allow rules don\'t', () => {
    const bad = { field: 'amount', op: 'greater', value: 1 } as never
    const deny = new SafeRuleSet([{ scopePattern: '*/*/*', tool: 't', decision: 'deny', when: {} as never }], 'allow')
    const allow = new SafeRuleSet([{ scopePattern: '*/*/*', tool: 't', decision: 'allow', when: bad }], 'ask')
    expect(deny.resolve('t', { amount: 1 }, scope)[0]).toBe('deny')
    expect(allow.resolve('t', { amount: 1 }, scope)[0]).toBe('ask')
  })

  it('composes all/any with unknown parts closed', () => {
    const r = new SafeRuleSet(
      [{ scopePattern: '*/*/*', tool: 't', decision: 'ask', when: { any: [{ field: 'a', op: 'eq', value: 1 }, { field: 'b', op: 'gt', value: 5 }] } }],
      'allow',
    )
    expect(r.resolve('t', { a: 2, b: 'six' }, scope)[0]).toBe('ask')
    expect(r.resolve('t', { a: 2, b: 3 }, scope)[0]).toBe('allow')
  })

  it('doesn\'t read inherited properties as arguments', () => {
    const r = new SafeRuleSet([{ scopePattern: '*/*/*', tool: 't', decision: 'allow', when: { field: 'toString', op: 'ne', value: 'x' } }], 'deny')
    expect(r.resolve('t', {}, scope)[0]).toBe('deny')
  })
})

describe('conditionError', () => {
  it('refuses conditions actauth can\'t evaluate', () => {
    expect(conditionError({})).toMatch(/field/)
    expect(conditionError({ field: 'a', op: 'greater', value: 1 })).toMatch(/op must be one of/)
    expect(conditionError({ all: {} })).toMatch(/non-empty list/)
    expect(conditionError({ field: 'a', op: 'in', value: 'x' })).toMatch(/list/)
    expect(conditionError({ any: [{ field: 'a', op: 'eq', value: 1 }, { field: 'b' }] })).toMatch(/when\.any\[1\]/)
    expect(conditionError({ field: 'amount', op: 'gt', value: 500 })).toBeUndefined()
  })
})

describe('inputError', () => {
  const schema = { type: 'object', properties: { amount: { type: 'number' } }, required: ['amount'] }
  it('checks arguments against the tool\'s input schema', () => {
    expect(inputError({ amount: '$1,000' }, schema)).toBe('amount must be number')
    expect(inputError({}, schema)).toBe("missing required field 'amount'")
    expect(inputError([], schema)).toMatch(/object/)
    expect(inputError({ amount: 12 }, schema)).toBeUndefined()
  })
  it('falls back to required fields for a schema Ajv can\'t compile', () => {
    const odd = { type: 'object', properties: { a: { type: 'not-a-type' } }, required: ['a'] }
    expect(inputError({}, odd)).toBe("missing required field 'a'")
    expect(inputError({ a: 1 }, odd)).toBeUndefined()
  })
})

describe('hooks', () => {
  const ctx = { agent: 'shop', tenant: 'acme', tool: 'refund', args: { amount: 5 }, toolUseId: 'tu' }

  it('a before hook that throws, times out or returns bad arguments denies', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await runBeforeToolCall({ beforeToolCall: () => { throw new Error('boom') } }, ctx)).action).toBe('deny')
    expect((await runBeforeToolCall({ timeoutMs: 20, beforeToolCall: () => new Promise(() => {}) }, ctx)).action).toBe('deny')
    expect((await runBeforeToolCall({ beforeToolCall: () => ({ args: 'x' as never }) }, ctx)).action).toBe('deny')
    quiet.mockRestore()
    expect(await runBeforeToolCall(undefined, ctx)).toEqual({ action: 'continue', args: { amount: 5 } })
  })

  it('an after hook that fails withholds the result instead of passing it through or failing the call', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const thrown = await runAfterToolCall({ afterToolCall: () => { throw new Error('boom') } }, { ...ctx, result: { ssn: '1' }, isError: false, durationMs: 1 })
    const slow = await runAfterToolCall({ timeoutMs: 20, afterToolCall: () => new Promise(() => {}) }, { ...ctx, result: { ssn: '1' }, isError: false, durationMs: 1 })
    quiet.mockRestore()
    expect(thrown).toEqual({ value: RESULT_WITHHELD, withheld: true })
    expect(slow).toEqual({ value: RESULT_WITHHELD, withheld: true })
  })
})

describe('safeJson', () => {
  it('serializes BigInt and cycles without throwing, and keeps shared references', () => {
    const loop: Record<string, unknown> = { id: 1 }
    loop.self = loop
    expect(safeJson({ n: 10n })).toBe('{"n":"10"}')
    expect(safeJson(loop)).toBe('{"id":1,"self":"[Circular]"}')
    const shared = { a: 1 }
    expect(safeJson({ x: shared, y: shared })).toBe('{"x":{"a":1},"y":{"a":1}}')
    // A BigInt forces the fallback; a shared object there is still not a cycle.
    expect(safeJson({ n: 1n, x: shared, y: shared, at: new Date(0) })).toBe('{"n":"1","x":{"a":1},"y":{"a":1},"at":"1970-01-01T00:00:00.000Z"}')
  })
})

function toolUse(id: string, name: string, input: Record<string, unknown>): ModelResponse {
  return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] }
}
const done: ModelResponse = { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done.' }] }

describe('runAgent with the guards', () => {
  const refund: ToolDefinition = {
    name: 'refund',
    description: 'Refund an order',
    input_schema: { type: 'object', properties: { amount: { type: 'number' } }, required: ['amount'] },
    execute: vi.fn(async () => ({ ok: true, big: 10n })),
  }

  it('sends invalid arguments back to the model without running the tool or asking anyone', async () => {
    const seen: string[] = []
    let turn = 0
    const model: ModelCall = vi.fn(async (messages) => {
      turn++
      if (turn === 1) return toolUse('tu-1', 'refund', { amount: '$1,000' })
      const last = messages[messages.length - 1]
      for (const b of last.content as Array<{ type: string; content?: unknown }>) if (b.type === 'tool_result') seen.push(String(b.content))
      return done
    })
    const config: AgentConfig = { name: 'shop', systemPrompt: 't', tools: [refund], rules: [], defaultDecision: 'allow' }
    await runAgent(config, model, 'refund it')
    expect(refund.execute).not.toHaveBeenCalled()
    expect(seen[0]).toMatch(/invalid arguments: amount must be number/)
  })

  it('a result that won\'t plainly serialize still reaches the model as a success', async () => {
    const seen: Array<{ content: string; is_error?: boolean }> = []
    let turn = 0
    const model: ModelCall = vi.fn(async (messages) => {
      turn++
      if (turn === 1) return toolUse('tu-1', 'refund', { amount: 5 })
      const last = messages[messages.length - 1]
      for (const b of last.content as Array<{ type: string; content?: string; is_error?: boolean }>) if (b.type === 'tool_result') seen.push({ content: String(b.content), is_error: b.is_error })
      return done
    })
    const config: AgentConfig = { name: 'shop', systemPrompt: 't', tools: [refund], rules: [], defaultDecision: 'allow' }
    await runAgent(config, model, 'refund it')
    expect(seen[0].is_error).toBeFalsy()
    expect(seen[0].content).toContain('"big":"10"')
  })

  it('runs beforeToolCall for system tools too', async () => {
    const before = vi.fn(({ tool }: { tool: string }) => (tool.startsWith('system_') ? { action: 'deny' as const, reason: 'no scheduling here' } : undefined))
    let turn = 0
    const model: ModelCall = vi.fn(async () => (++turn === 1 ? toolUse('tu-1', 'system_ask_user', { question: 'ok?' }) : done))
    const config: AgentConfig = { name: 'shop', systemPrompt: 't', tools: [refund], rules: [], defaultDecision: 'allow', hooks: { beforeToolCall: before } }
    const result = await runAgent(config, model, 'hi')
    expect(before).toHaveBeenCalledWith(expect.objectContaining({ tool: 'system_ask_user' }))
    expect(result.stopReason).toBe('denied')
  })
})
