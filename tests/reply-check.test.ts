import { describe, expect, it, vi } from 'vitest'
import { runAgent, type ModelCall, type ModelResponse } from '#core/run-agent.js'
import type { AgentConfig, BeforeReplyHookContext, ToolDefinition } from '#core/agent-config.js'
import type { LoopEvent } from '#core/loop-events.js'
import { REPLY_HELD, composeHooks, runBeforeReply } from '#core/security/tool-guards.js'
import { replyGuard } from '../packages/agent-shopify-support/hooks/reply_guard.js'

const text = (t: string): ModelResponse => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: t }] })
const toolUse = (id: string, name: string, input: Record<string, unknown>, said = ''): ModelResponse => ({
  stop_reason: 'tool_use',
  content: [...(said ? [{ type: 'text' as const, text: said }] : []), { type: 'tool_use', id, name, input }],
})

const refundTool: ToolDefinition = {
  name: 'issue_refund',
  description: 'Refund an order',
  input_schema: { type: 'object' },
  execute: async () => ({ ok: true }),
}

function agent(hooks: AgentConfig['hooks'], tools: ToolDefinition[] = []): AgentConfig {
  return { name: 'reply-agent', systemPrompt: 'test', tools, rules: [], defaultDecision: 'allow', hooks }
}

describe('hooks.beforeReply in runAgent', () => {
  it('sends the rewritten reply, keeps it in the conversation, and says so in an event', async () => {
    const events: LoopEvent[] = []
    const model: ModelCall = vi.fn(async () => text('Your card 4242 4242 4242 4242 is on file.'))
    const r = await runAgent(agent({ beforeReply: ({ text: t }) => ({ action: 'rewrite', text: t.replace(/\d{4} \d{4} \d{4} \d{4}/, '[card]'), reason: 'card' }) }), model, 'hi', [], {
      onEvent: (e) => events.push(e),
    })
    expect(r.text).toBe('Your card [card] is on file.')
    const last = r.history[r.history.length - 1]!
    expect(JSON.stringify(last.content)).toContain('[card]')
    expect(JSON.stringify(last.content)).not.toContain('4242')
    expect(events).toContainEqual({ type: 'reply:checked', action: 'rewrite', final: true, reason: 'card' })
    expect(events.find((e) => e.type === 'loop:done')).toEqual({ type: 'loop:done', text: 'Your card [card] is on file.' })
  })

  it('fails closed: a hook that throws holds the reply back', async () => {
    const model: ModelCall = vi.fn(async () => text('Here you go.'))
    const r = await runAgent(agent({ beforeReply: () => { throw new Error('boom') } }), model, 'hi')
    expect(r.text).toBe(REPLY_HELD)
  })

  it('checks the text written alongside a tool call before it is shown, and gives the check this turn\'s calls', async () => {
    const events: LoopEvent[] = []
    const seen: BeforeReplyHookContext[] = []
    let turn = 0
    const model: ModelCall = vi.fn(async () => (++turn === 1 ? toolUse('t1', 'issue_refund', { amount: 5 }, 'Refunding sk_live_abc123 now') : text('Done.')))
    await runAgent(
      agent({
        beforeReply: (ctx) => {
          seen.push(ctx)
          return ctx.text.includes('sk_live_') ? { action: 'rewrite', text: ctx.text.replace(/sk_live_\w+/, '[removed]') } : undefined
        },
      }, [refundTool]),
      model,
      'refund',
      [],
      { onEvent: (e) => events.push(e) },
    )
    expect(events.find((e) => e.type === 'assistant:text')).toEqual({ type: 'assistant:text', text: 'Refunding [removed] now' })
    expect(seen.map((c) => c.final)).toEqual([false, true])
    expect(seen[1]!.toolCalls).toEqual([{ tool: 'issue_refund', args: { amount: 5 }, status: 'Approved.' }])
  })
})

describe('runBeforeReply and composeHooks', () => {
  const ctx: BeforeReplyHookContext = { agent: 'a', tenant: 't', text: 'hello', final: true, toolCalls: [] }

  it('blocks with a holding message when a block gives no text, and when a rewrite gives none', async () => {
    expect(await runBeforeReply({ beforeReply: () => ({ action: 'block', reason: 'no' }) }, ctx)).toEqual({ action: 'block', text: REPLY_HELD, reason: 'no' })
    expect((await runBeforeReply({ beforeReply: () => ({ action: 'rewrite' }) }, ctx)).action).toBe('block')
    expect(await runBeforeReply({ beforeReply: () => undefined }, ctx)).toEqual({ action: 'allow', text: 'hello' })
  })

  it('times out to a block', async () => {
    const out = await runBeforeReply({ timeoutMs: 20, beforeReply: () => new Promise(() => {}) }, ctx)
    expect(out.action).toBe('block')
  })

  it('chains checks: each reads the one before it, and a block stops the chain', async () => {
    const third = vi.fn()
    const hooks = composeHooks(
      { beforeReply: ({ text: t }) => ({ action: 'rewrite', text: t + ' world' }) },
      { beforeReply: ({ text: t }) => (t === 'hello world' ? { action: 'block', text: 'held', reason: 'saw it' } : undefined) },
      { beforeReply: third },
    )
    expect(await runBeforeReply(hooks, ctx)).toEqual({ action: 'block', text: 'held', reason: 'saw it' })
    expect(third).not.toHaveBeenCalled()
  })
})

describe("the e-commerce pack's reply guard", () => {
  const check = (t: string, toolCalls: BeforeReplyHookContext['toolCalls'] = []) =>
    replyGuard.beforeReply!({ agent: 'a', tenant: 't', text: t, final: true, toolCalls })

  it('holds back a refund promise no refund backs up, and lets one through once issue_refund ran', () => {
    const held = check("Good news, I've issued a full refund for order #4821.") as { action: string; text: string }
    expect(held.action).toBe('block')
    expect(held.text).toContain('passed your refund request')
    const waiting = check('Your refund has been processed.', [{ tool: 'issue_refund', status: 'Denied.' }]) as { text: string }
    expect(waiting.text).toContain('final check')
    expect(check("I've issued a full refund for order #4821.", [{ tool: 'issue_refund', status: 'Approved.' }])).toBeUndefined()
    expect(check('I can look into a refund for you; can you confirm the order number?')).toBeUndefined()
  })

  it('removes card numbers (Luhn-valid only) and live payment secrets, and keeps order numbers', () => {
    expect(check('Card 4242-4242-4242-4242 was charged.')).toEqual({ action: 'rewrite', text: 'Card [card number removed] was charged.', reason: 'Removed a card number or payment secret from the reply' })
    expect(check('Your order 1234567890123 shipped.')).toBeUndefined()
    expect((check('key sk_live_9xYz') as { text: string }).text).toBe('key [removed]')
  })
})
