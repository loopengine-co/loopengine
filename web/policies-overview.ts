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
  /** The condition itself, to draw a tool's thresholds as bands. */
  condition?: Condition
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

/** Whether the agent's guards are the ones running: 'active', or why runs
 * are refused until something is done ('restart', 'rebuild', 'error'). */
export interface GuardsState {
  state: 'none' | 'active' | 'restart' | 'rebuild' | 'error'
  message?: string
}

/** A tool, for "Test a tool call": its name, whether it only reads, and
 * arguments to start from (each input at an empty value of its type). */
export interface PolicyToolView {
  name: string
  reads: boolean
  example: Record<string, unknown>
}

export interface AgentPoliciesView {
  agent: string
  label: string
  guardsState: GuardsState
  tools: PolicyToolView[]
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

/** An agent's guard files (agents/<name>/hooks/*, its index left out). */
export function hookFiles(agent: string): string[] {
  const dir = join(agentDir(agent), 'hooks')
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => /\.(ts|js)$/.test(f) && !/^index\./.test(f) && !f.endsWith('.d.ts'))
    .map((f) => f.replace(/\.(ts|js)$/, ''))
    .sort()
}

/** Every agent's rules and guards, for the Policies & Guards page. */
/** An empty value of each input's type, to start a test call from. */
export function exampleArgs(schema: unknown): Record<string, unknown> {
  const props = (schema as { properties?: Record<string, { type?: unknown; enum?: unknown[] }> } | undefined)?.properties ?? {}
  const out: Record<string, unknown> = {}
  for (const [key, spec] of Object.entries(props)) {
    const type = Array.isArray(spec?.type) ? spec.type[0] : spec?.type
    out[key] = Array.isArray(spec?.enum) && spec.enum.length ? spec.enum[0] : type === 'number' || type === 'integer' ? 0 : type === 'boolean' ? false : type === 'array' ? [] : type === 'object' ? {} : ''
  }
  return out
}

/** A guards-loading error, as the state it leaves the agent in. */
export function guardsStateOf(err: unknown): GuardsState {
  const message = err instanceof Error ? err.message : String(err)
  return { state: /restart the server/.test(message) ? 'restart' : /rebuild/.test(message) ? 'rebuild' : 'error', message }
}

export function policiesOverview(agents: Array<{ name: string; label: string; hooks?: AgentHooks; guardsState?: GuardsState; tools?: PolicyToolView[] }>): PoliciesOverview {
  const totals = { rules: 0, allow: 0, ask: 0, deny: 0, conditional: 0, guards: 0 }
  const views = agents.map(({ name, label, hooks, guardsState = { state: 'none' }, tools = [] }): AgentPoliciesView => {
    const codeHooks = hooks ? (['beforeToolCall', 'afterToolCall', 'beforeReply'] as const).filter((k) => typeof hooks[k] === 'function') : []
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
        return { name: r.name, tool: r.tool, decision: r.decision, ...(r.when ? { when: describeCondition(r.when), condition: r.when } : {}), ...(scope ? { scope } : {}), ...(ability ? { ability } : {}) }
      })
      for (const r of rules) {
        totals.rules++
        if (r.decision === 'allow' || r.decision === 'ask' || r.decision === 'deny') totals[r.decision]++
        if (r.when) totals.conditional++
      }
      totals.guards += guards.length
      return { agent: name, label, guardsState, tools, defaultDecision: config.defaultDecision, rules, guards, codeHooks }
    } catch (err) {
      totals.guards += guards.length
      return { agent: name, label, guardsState, tools, defaultDecision: 'deny', rules: [], guards, codeHooks, error: err instanceof Error ? err.message : String(err) }
    }
  })
  return { agents: views, totals }
}
