import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { describeCondition, policiesOverview } from '#web/policies-overview.js'
import { policiesPageHtml } from '#web/policies-page.js'
import { inboxOnlyAllows } from '#core/security/workspace-roles.js'

const created: string[] = []
afterEach(() => {
  while (created.length) rmSync(join(process.cwd(), 'agents', created.pop()!), { recursive: true, force: true })
})

function agent(rules: string, hooks: string[] = [], provenance: Record<string, unknown> = {}): string {
  const name = `policies-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  created.push(name)
  const dir = join(process.cwd(), 'agents', name)
  mkdirSync(join(dir, 'hooks'), { recursive: true })
  writeFileSync(join(dir, 'actauth.yml'), rules)
  for (const h of hooks) writeFileSync(join(dir, 'hooks', `${h}.ts`), 'export const x = {}\n')
  writeFileSync(join(dir, 'hooks', 'index.ts'), 'export const hooks = []\n')
  writeFileSync(join(dir, '.loopengine-abilities.json'), JSON.stringify(provenance))
  return name
}

describe('policiesOverview', () => {
  it("lists each agent's rules in words, with where each came from, and its guards", () => {
    const name = agent(
      'default_decision: ask\nrules:\n' +
        '  - name: refund-cap\n    scope: "*/*"\n    tool: issue_refund\n    decision: deny\n    when:\n      field: amount\n      op: gt\n      value: 500\n' +
        '  - name: my-rule\n    scope: "acme/production"\n    tool: lookup_order\n    decision: allow\n',
      ['refund_guard', 'my_check'],
      { '@loopengine-co/agent-shopify-support': { version: '1.0.0', tools: [], skills: [], actauthRules: ['refund-cap'], hooks: ['refund_guard'], contentHashes: {} } },
    )
    const view = policiesOverview([{ name, label: 'Shop', hooks: { beforeToolCall: () => undefined } }])
    const a = view.agents[0]
    expect(a.defaultDecision).toBe('ask')
    expect(a.rules).toEqual([
      { name: 'refund-cap', tool: 'issue_refund', decision: 'deny', when: 'amount > 500', condition: { field: 'amount', op: 'gt', value: 500 }, ability: '@loopengine-co/agent-shopify-support' },
      { name: 'my-rule', tool: 'lookup_order', decision: 'allow', scope: 'acme/production' },
    ])
    expect(a.guards).toEqual([{ name: 'my_check' }, { name: 'refund_guard', ability: '@loopengine-co/agent-shopify-support' }])
    expect(a.codeHooks).toEqual(['beforeToolCall'])
    expect(view.totals).toEqual({ rules: 2, allow: 1, ask: 0, deny: 1, conditional: 1, guards: 2 })
  })

  it('puts conditions in words', () => {
    expect(describeCondition({ all: [{ field: 'amount', op: 'gte', value: 10 }, { any: [{ field: 'country', op: 'in', value: ['US', 'CA'] }, { field: 'vip', op: 'eq', value: true }] }] })).toBe(
      'amount ≥ 10 and (country is one of "US", "CA" or vip = true)',
    )
  })
})

describe('the Policies & Guards page', () => {
  it('parses, and is not open to Inbox-only roles', () => {
    for (const s of [...policiesPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])) {
      expect(() => new Function(s)).not.toThrow()
    }
    expect(policiesPageHtml).toContain('data-le-page="policies"')
    expect(inboxOnlyAllows('GET', '/policies')).toBe(false)
    expect(inboxOnlyAllows('GET', '/policies/overview')).toBe(false)
  })
})
