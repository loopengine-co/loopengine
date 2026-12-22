import { afterEach, describe, expect, it, vi } from 'vitest'
import { runAgent, type ModelCall, type ModelResponse } from '#core/run-agent.js'
import type { AgentConfig, ToolDefinition } from '#core/agent-config.js'
import { SAFE_MODE_ENV, safeMode } from '#core/security/safe-mode.js'
import { policiesPageHtml } from '#web/policies-page.js'
import { changeOf } from '#web/change-log.js'

afterEach(() => {
  delete process.env[SAFE_MODE_ENV]
})

const done: ModelResponse = { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done.' }] }
function oneCall(name: string, input: Record<string, unknown>): ModelCall {
  let turn = 0
  return vi.fn(async () => (++turn === 1 ? { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu-1', name, input }] } : done))
}

const refund: ToolDefinition = { name: 'refund', description: 'Refund', input_schema: { type: 'object', properties: { amount: { type: 'number' } } }, execute: vi.fn(async () => 'refunded') }
const lookup: ToolDefinition = { name: 'lookup', description: 'Look up', safe: true, input_schema: { type: 'object' }, execute: vi.fn(async () => 'found') }
const config: AgentConfig = {
  name: 'shop',
  systemPrompt: 't',
  tools: [refund, lookup],
  defaultDecision: 'ask',
  rules: [
    { name: 'big-refunds', scopePattern: '*/*/*', tool: 'refund', decision: 'deny', when: { field: 'amount', op: 'gt', value: 500 } },
    { name: 'refunds', scopePattern: '*/*/*', tool: 'refund', decision: 'allow' },
    { name: 'lookups', scopePattern: '*/*/*', tool: 'lookup', decision: 'allow' },
  ],
}

describe('Safe Mode', () => {
  it('reads the workspace setting', () => {
    expect(safeMode()).toBe(false)
    process.env[SAFE_MODE_ENV] = '1'
    expect(safeMode()).toBe(true)
  })

  it('makes an allowed tool that changes something ask first, and leaves reads running on their own', async () => {
    process.env[SAFE_MODE_ENV] = '1'
    const approver = { requestApproval: vi.fn(async () => true) }
    await runAgent(config, oneCall('refund', { amount: 20 }), 'refund', [], { approver })
    expect(approver.requestApproval).toHaveBeenCalledWith('refund', { amount: 20 }, expect.anything(), expect.stringContaining('safe-mode-asks-refund'))
    approver.requestApproval.mockClear()
    await runAgent(config, oneCall('lookup', {}), 'look', [], { approver })
    expect(approver.requestApproval).not.toHaveBeenCalled()
  })

  it('keeps a conditional Never a Never, in Safe Mode and in a test run', async () => {
    const approver = { requestApproval: vi.fn(async () => true) }
    process.env[SAFE_MODE_ENV] = '1'
    expect((await runAgent(config, oneCall('refund', { amount: 900 }), 'refund', [], { approver })).stopReason).toBe('denied')
    delete process.env[SAFE_MODE_ENV]
    expect((await runAgent(config, oneCall('refund', { amount: 900 }), 'refund', [], { approver, askBeforeChanges: true })).stopReason).toBe('denied')
    expect(approver.requestApproval).not.toHaveBeenCalled()
  })

  it('runs as the rules say when off', async () => {
    const approver = { requestApproval: vi.fn(async () => true) }
    await runAgent(config, oneCall('refund', { amount: 20 }), 'refund', [], { approver })
    expect(approver.requestApproval).not.toHaveBeenCalled()
  })

  it('is switched on the Policies & Guards page, and the change is audited', () => {
    expect(policiesPageHtml).toContain("fetch('/config/safe-mode'")
    for (const s of [...policiesPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])) expect(() => new Function(s)).not.toThrow()
    expect(changeOf('PUT', '/config/safe-mode')?.label).toBe('Changed Safe Mode')
  })
})
