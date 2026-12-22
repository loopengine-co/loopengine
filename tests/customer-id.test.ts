import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runAgent, type ModelCall, type ModelResponse } from '#core/run-agent.js'
import type { AgentConfig, BeforeToolCallHookContext, ToolDefinition } from '#core/agent-config.js'
import { countCustomerCalls, customerCalls, listEvents, openAuditDb, recordCustomerCall, recordEvent, setAuditDb } from '#core/audit-store.js'
import { CustomerIdError, normalizeCustomerId } from '#core/utils/customer-id.js'
import { refundGuard } from '../packages/agent-shopify-support/hooks/refund_guard.js'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'le-customer-'))
  setAuditDb(openAuditDb(dir))
})
afterEach(() => {
  setAuditDb(undefined)
  rmSync(dir, { recursive: true, force: true })
})

const text = (t: string): ModelResponse => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: t }] })
const toolUse = (id: string, name: string, input: Record<string, unknown>): ModelResponse => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] })

describe('normalizeCustomerId', () => {
  it('trims, treats empty as none, and refuses what isn\'t a short line of text', () => {
    expect(normalizeCustomerId('  cus_123 ')).toBe('cus_123')
    expect(normalizeCustomerId('')).toBeUndefined()
    expect(normalizeCustomerId(undefined)).toBeUndefined()
    expect(() => normalizeCustomerId(42)).toThrow(CustomerIdError)
    expect(() => normalizeCustomerId('x'.repeat(201))).toThrow(CustomerIdError)
    expect(() => normalizeCustomerId('a\nb')).toThrow(CustomerIdError)
  })
})

describe('a run for a customer', () => {
  const refund: ToolDefinition = { name: 'issue_refund', description: 'Refund', input_schema: { type: 'object' }, execute: async () => ({ ok: true }) }

  it('gives guards the customer and their past calls, and notes each call that ran for them', async () => {
    const seen: BeforeToolCallHookContext[] = []
    const config: AgentConfig = {
      name: 'shop', systemPrompt: 'test', tools: [refund], rules: [], defaultDecision: 'allow',
      hooks: { beforeToolCall: (ctx) => { seen.push(ctx); return undefined } },
    }
    const once = async () => {
      let turn = 0
      const model: ModelCall = vi.fn(async () => (++turn === 1 ? toolUse(`t${Math.random()}`, 'issue_refund', { amount: 5 }) : text('Done.')))
      await runAgent(config, model, 'refund me', [], { customerId: 'cus_1', sessionId: 's1' })
    }
    await once()
    await once()
    expect(seen.map((c) => c.customerId)).toEqual(['cus_1', 'cus_1'])
    expect(seen.map((c) => c.pastCalls!('issue_refund', 30))).toEqual([2, 2])
    expect(countCustomerCalls({ agent: 'shop', customerId: 'cus_1', tool: 'issue_refund', since: '2000-01-01T00:00:00Z' })).toBe(2)
    expect(countCustomerCalls({ agent: 'shop', customerId: 'cus_2', tool: 'issue_refund', since: '2000-01-01T00:00:00Z' })).toBe(0)
    expect(customerCalls('cus_1', '2000-01-01T00:00:00Z').map((c) => c.tool)).toEqual(['issue_refund', 'issue_refund'])
  })

  it("doesn't count a call that didn't run, or one in a test run", async () => {
    const config: AgentConfig = { name: 'shop', systemPrompt: 'test', tools: [refund], rules: [], defaultDecision: 'deny' }
    let turn = 0
    const model: ModelCall = vi.fn(async () => (++turn === 1 ? toolUse('t1', 'issue_refund', { amount: 5 }) : text('No.')))
    await runAgent(config, model, 'refund me', [], { customerId: 'cus_1' })
    expect(customerCalls('cus_1', '2000-01-01T00:00:00Z')).toEqual([])
  })

  it('finds the audit events about one customer', () => {
    recordEvent({ agent: 'shop', kind: 'decision', by: 'pat', data: { tool: 'issue_refund', approved: true, customer_id: 'cus_1' } })
    recordEvent({ agent: 'shop', kind: 'decision', by: 'pat', data: { tool: 'issue_refund', approved: true, customer_id: 'cus_2' } })
    expect(listEvents({ customer: 'cus_1' }).map((e) => e.data?.customer_id)).toEqual(['cus_1'])
  })
})

describe("the e-commerce pack's refund limit per customer", () => {
  it('asks once a customer has had their refunds for the month, whatever the amount', async () => {
    const agentDir = mkdtempSync(join(tmpdir(), 'le-pack-agent-'))
    try {
      writeFileSync(join(agentDir, '.loopengine-abilities.json'), JSON.stringify({ '@loopengine-co/agent-shopify-support': { pack: { config: { refundAutoLimit: 50, refundsPerCustomer: 2, currency: 'USD' } } } }))
      const ctx = (customerId?: string): BeforeToolCallHookContext => ({
        agent: 'shop', agentDir, tenant: 't', tool: 'issue_refund', args: { orderId: '4821', amount: 5 }, toolUseId: 'x',
        ...(customerId ? { customerId, pastCalls: () => countCustomerCalls({ agent: 'shop', customerId, tool: 'issue_refund', since: '2000-01-01T00:00:00Z' }) } : {}),
      })
      expect(await refundGuard.beforeToolCall!(ctx('cus_1'))).toBeUndefined()
      recordCustomerCall({ agent: 'shop', customerId: 'cus_1', tool: 'issue_refund' })
      recordCustomerCall({ agent: 'shop', customerId: 'cus_1', tool: 'issue_refund' })
      expect(await refundGuard.beforeToolCall!(ctx('cus_1'))).toEqual({ action: 'ask', reason: 'This customer already got 2 refunds in the last 30 days (the limit is 2).' })
      // Without a customer there's nothing to count: the amount limit alone decides.
      expect(await refundGuard.beforeToolCall!(ctx())).toBeUndefined()
    } finally {
      rmSync(agentDir, { recursive: true, force: true })
    }
  })
})
