// What the console's Policies & Guards page (/policies) shows: for every
// agent, its permission rules (Allow / Ask me / Never, with any condition,
// and which ability put each there) and the guards (hooks) that check its
// tools in code, each with where it came from. Read-only: a rule is changed
// on its agent's Settings tab, a guard by the ability that installed it.
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Condition, Decision } from 'actauth'
import { listInstalledAbilities } from '#bin/ability-manager.js'
import { agentDir } from '#core/agent-env.js'
import type { AgentHooks } from '#core/agent-config.js'
import { readActauthConfig } from './actauth-admin.js'

export interface PolicyRuleView {
  name: string
  tool: string
  decision: Decision
  /** The condition in words ("amount > 500"), when the rule has one. */
  when?: string
  /** Its scope, when it's narrower than every tenant and environment. */
  scope?: string
  /** The ability that installed it; none when it was written by hand. */
  ability?: string
}

export interface PolicyGuardView {
  name: string
  /** The ability that installed it; none when it's the agent's own. */
  ability?: string
}

export interface AgentPoliciesView {
  agent: string
  label: string
  /** What a tool with no rule gets. */
  defaultDecision: Decision
  rules: PolicyRuleView[]
  guards: PolicyGuardView[]
  /** Hooks written in the agent's own code (AgentConfig.hooks). */
  codeHooks: string[]
  /** Why its rules couldn't be read, when they couldn't. */
  error?: string
}

export interface PoliciesOverview {
  agents: AgentPoliciesView[]
  totals: { rules: number; allow: number; ask: number; deny: number; conditional: number; guards: number }
}

const OPS: Record<string, string> = { eq: '=', ne: '≠', gt: '>', gte: '≥', lt: '<', lte: '≤', in: 'is one of', contains: 'contains' }

/** A rule's condition in words: "amount > 500", "a = 1 and b < 2". */
export function describeCondition(condition: Condition): string {
  if ('all' in condition) return condition.all.map((c) => wrap(c, 'any')).join(' and ')
  if ('any' in condition) return condition.any.map((c) => wrap(c, 'all')).join(' or ')
  const value = Array.isArray(condition.value) ? condition.value.map((v) => JSON.stringify(v)).join(', ') : JSON.stringify(condition.value)
  return `${condition.field} ${OPS[condition.op] ?? condition.op} ${value}`
}

function wrap(c: Condition, other: 'all' | 'any'): string {
  return other in c ? `(${describeCondition(c)})` : describeCondition(c)
}

function hookFiles(agent: string): string[] {
  const dir = join(agentDir(agent), 'hooks')
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => /\.(ts|js)$/.test(f) && !/^index\./.test(f) && !f.endsWith('.d.ts'))
    .map((f) => f.replace(/\.(ts|js)$/, ''))
    .sort()
}

/** Every agent's rules and guards, for the Policies & Guards page. */
export function policiesOverview(agents: Array<{ name: string; label: string; hooks?: AgentHooks }>): PoliciesOverview {
  const totals = { rules: 0, allow: 0, ask: 0, deny: 0, conditional: 0, guards: 0 }
  const views = agents.map(({ name, label, hooks }): AgentPoliciesView => {
    const codeHooks = hooks ? (['beforeToolCall', 'afterToolCall'] as const).filter((k) => typeof hooks[k] === 'function') : []
    let installed: ReturnType<typeof listInstalledAbilities> = []
    try {
      installed = listInstalledAbilities(name)
    } catch {}
    const ruleOwner = (rule: string) => installed.find((a) => a.actauthRules.includes(rule))?.name
    const hookOwner = (hook: string) => installed.find((a) => (a.hooks ?? []).includes(hook))?.name
    const guards = hookFiles(name).map((h) => ({ name: h, ...(hookOwner(h) ? { ability: hookOwner(h) } : {}) }))
    try {
      const config = readActauthConfig(name)
      const rules = config.rules.map((r): PolicyRuleView => {
        const scope = r.scope && r.scope !== '*/*' && r.scope !== `*/*/${name}` ? r.scope : undefined
        const ability = ruleOwner(r.name)
        return { name: r.name, tool: r.tool, decision: r.decision, ...(r.when ? { when: describeCondition(r.when) } : {}), ...(scope ? { scope } : {}), ...(ability ? { ability } : {}) }
      })
      for (const r of rules) {
        totals.rules++
        if (r.decision === 'allow' || r.decision === 'ask' || r.decision === 'deny') totals[r.decision]++
        if (r.when) totals.conditional++
      }
      totals.guards += guards.length
      return { agent: name, label, defaultDecision: config.defaultDecision, rules, guards, codeHooks }
    } catch (err) {
      totals.guards += guards.length
      return { agent: name, label, defaultDecision: 'deny', rules: [], guards, codeHooks, error: err instanceof Error ? err.message : String(err) }
    }
  })
  return { agents: views, totals }
}
