import { rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SafeRuleSet } from '#core/security/tool-guards.js'
import type { AgentConfig, ToolDefinition } from '#core/agent-config.js'
import { simulateToolCall } from '#web/policy-simulator.js'
import { policiesPageHtml } from '#web/policies-page.js'
import { abilitiesEnvScript } from '#web/agents-config/abilities-env-script.js'
import { agentsConfigPageHtml } from '#web/agents-config-page.js'
import { installAbility, listInstalledAbilities } from '#bin/ability-manager.js'
import { readAbilityDetails } from '#core/abilities/ability-details.js'
import { exampleArgs } from '#web/policies-overview.js'

process.env.LOOPENGINE_ALLOW_UNOFFICIAL_ABILITIES = '1'

const scope = { tenant: 'default', environment: 'production', agent: 'shop' }
const refund: ToolDefinition = {
  name: 'issue_refund',
  description: 'Refund',
  input_schema: { type: 'object', properties: { amount: { type: 'number' }, orderId: { type: 'string' } }, required: ['amount'] },
  execute: vi.fn(async () => 'refunded'),
}
const config: AgentConfig = { name: 'shop', systemPrompt: 't' }
const rules = new SafeRuleSet(
  [
    { name: 'cap', scopePattern: '*/*/*', tool: 'issue_refund', decision: 'deny', when: { field: 'amount', op: 'gt', value: 500 } },
    { name: 'small', scopePattern: '*/*/*', tool: 'issue_refund', decision: 'allow', when: { field: 'amount', op: 'lte', value: 50 } },
    { name: 'rest', scopePattern: '*/*/*', tool: 'issue_refund', decision: 'ask' },
  ],
  'deny',
)
const sim = (args: Record<string, unknown>, extra: Partial<Parameters<typeof simulateToolCall>[0]> = {}) =>
  simulateToolCall({ config, tool: refund, toolName: 'issue_refund', args, rules, hooks: undefined, safeMode: false, scope, ...extra })

describe('Test a tool call', () => {
  it('says what each amount gets, and which rule decided, without running the tool', async () => {
    expect((await sim({ amount: 20 })).outcome).toBe('allow')
    expect((await sim({ amount: 89 })).rule?.name).toBe('rest')
    const big = await sim({ amount: 900 })
    expect(big.outcome).toBe('deny')
    expect(big.steps.find((s) => s.decided)?.text).toContain('when amount > 500')
    expect(refund.execute).not.toHaveBeenCalled()
  })

  it('reports invalid arguments, an unknown tool, a guard, and Safe Mode', async () => {
    expect((await sim({ amount: '$1,000' })).outcome).toBe('invalid')
    expect((await simulateToolCall({ config, tool: undefined, toolName: 'nope', args: {}, rules, hooks: undefined, safeMode: false, scope })).outcome).toBe('unknown')
    const guarded = await sim({ amount: 20 }, { hooks: { beforeToolCall: () => ({ action: 'deny', reason: 'order already refunded' }) } })
    expect(guarded.outcome).toBe('deny')
    expect(guarded.steps.find((s) => s.decided)?.text).toContain('order already refunded')
    const asked = await sim({ amount: 20 }, { hooks: { beforeToolCall: () => ({ action: 'ask', reason: 'over the running total' }) } })
    expect(asked.outcome).toBe('ask')
    const safe = await sim({ amount: 20 }, { safeMode: true })
    expect(safe.outcome).toBe('ask')
    expect(safe.steps.at(-1)?.step).toBe('safe-mode')
  })

  it('starts from an empty value of each input', () => {
    expect(exampleArgs(refund.input_schema)).toEqual({ amount: 0, orderId: '' })
  })
})

function pageFn(source: string, name: string): string {
  const m = source.match(new RegExp(`\\n  function ${name}\\([\\s\\S]*?\\n  }\\n`))
  if (!m) throw new Error(`no function ${name}`)
  return m[0]
}

describe('threshold bands', () => {
  const script = [...policiesPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)![1]
  const bandsFor = new Function(`var NUM_OPS = { gt: 1, gte: 1, lt: 1, lte: 1 };${pageFn(script, 'bandsFor')}return bandsFor;`)() as (r: unknown[], d: string) => { field: string; bands: Array<{ label: string; decision: string }> } | null
  const rule = (decision: string, condition?: unknown) => ({ tool: 'issue_refund', decision, ...(condition ? { condition } : {}) })

  it('draws one number compared several ways as bands', () => {
    const b = bandsFor([rule('deny', { field: 'amount', op: 'gt', value: 500 }), rule('allow', { field: 'amount', op: 'lte', value: 50 }), rule('ask')], 'deny')
    expect(b?.field).toBe('amount')
    expect(b?.bands).toEqual([
      { label: '≤ 50', decision: 'allow' },
      { label: '> 50 and ≤ 500', decision: 'ask' },
      { label: '> 500', decision: 'deny' },
    ])
  })

  it("doesn't draw rules that don't fit bands", () => {
    expect(bandsFor([rule('allow')], 'ask')).toBeNull()
    expect(bandsFor([rule('deny', { field: 'amount', op: 'gt', value: 5 }), rule('ask', { field: 'count', op: 'gt', value: 2 })], 'ask')).toBeNull()
    expect(bandsFor([rule('deny', { field: 'country', op: 'eq', value: 'US' })], 'ask')).toBeNull()
  })
})

describe('the Only when builder', () => {
  it('types values as written, and the agent page still parses', () => {
    const src = abilitiesEnvScript.match(/\n    function typedValue\([\s\S]*?\n    }\n/)![0]
    const typedValue = new Function(`${src}return typedValue;`)() as (raw: string) => unknown
    expect(typedValue('500')).toBe(500)
    expect(typedValue('true')).toBe(true)
    expect(typedValue(' US ')).toBe('US')
    for (const s of [...agentsConfigPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])) expect(() => new Function(s)).not.toThrow()
    expect(agentsConfigPageHtml).toContain('id="ruleWhenAdd"')
    expect(agentsConfigPageHtml).toContain('function whenFromForm(')
  })
})

describe('Sandbox Packs', () => {
  const created: string[] = []
  afterEach(() => {
    while (created.length) rmSync(join(process.cwd(), 'agents', created.pop()!), { recursive: true, force: true })
  })

  it('marks the example Pack a sandbox in its details and on the agent', async () => {
    const dir = resolve(process.cwd(), 'packages', 'agent-shopify-support')
    expect((await readAbilityDetails(dir)).pack?.sandbox).toBe(true)
    const agent = `sandbox-${Date.now()}`
    created.push(agent)
    await installAbility(agent, `file:${dir}`, { fetchAbilityDir: () => dir, features: ['order-support'] })
    expect(listInstalledAbilities(agent)[0].pack?.sandbox).toBe(true)
  })
})
