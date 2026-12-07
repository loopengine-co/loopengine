// "Raise the auto-approve limit?": a suggestion, never a change. When
// people approved the last 10 or more calls to a tool as asked (none denied
// or changed in between), every one above the limit its Allow rule sets
// (amount <= 50) and all in a narrow range above it (up to 3x the limit),
// the Inbox suggests raising that limit to cover them, linking to where
// it's set: the Pack's Configure panel when a Pack's setting made the
// rule, else the agent's permission rules.
import type { Rule } from 'actauth'
import type { WorkflowRun } from '#core/workflow-runs.js'

export const HINT_MIN_STREAK = 10
export const HINT_DAYS = 14
const NARROW = 3

export interface LimitHint {
  agent: string
  agentLabel: string
  tool: string
  field: string
  limit: number
  /** Covers every approval in the streak. */
  suggested: number
  approvals: number
  /** The lowest and highest approved. */
  from: number
  to: number
  /** The Pack whose setting made the rule, when one did. */
  pack?: string
  href: string
  text: string
}

export function limitHints(input: {
  runs: WorkflowRun[]
  rulesFor: (agent: string) => Rule[]
  packOf: (agent: string, ruleName: string) => string | undefined
  labelOf: (agent: string) => string
  now?: number
}): LimitHint[] {
  const since = new Date((input.now ?? Date.now()) - HINT_DAYS * 24 * 60 * 60 * 1000).toISOString()
  const byTool = new Map<string, Array<{ at: string; approved: boolean; edited?: boolean; args?: unknown }>>()
  for (const run of input.runs) {
    for (const d of run.decisions ?? []) {
      if (d.at < since) continue
      const key = `${run.agent}\u0000${d.tool}`
      byTool.set(key, [...(byTool.get(key) ?? []), d])
    }
  }
  const hints: LimitHint[] = []
  for (const [key, decisions] of byTool) {
    const [agent, tool] = key.split('\u0000') as [string, string]
    // The Allow rule that sets an upper limit on one number.
    const rule = input.rulesFor(agent).find((r) => r.tool === tool && r.decision === 'allow' && r.when && 'field' in r.when && (r.when.op === 'lte' || r.when.op === 'lt') && typeof r.when.value === 'number')
    if (!rule || !rule.when || !('field' in rule.when)) continue
    const field = rule.when.field
    const limit = rule.when.value as number
    // The latest run of approvals as asked, back to the first denial or change.
    const sorted = [...decisions].sort((a, b) => b.at.localeCompare(a.at))
    const streak: number[] = []
    for (const d of sorted) {
      if (!d.approved || d.edited) break
      const v = (d.args as Record<string, unknown> | undefined)?.[field]
      if (typeof v !== 'number') break
      streak.push(v)
    }
    if (streak.length < HINT_MIN_STREAK) continue
    const from = Math.min(...streak)
    const to = Math.max(...streak)
    if (from <= limit || to > limit * NARROW) continue
    const suggested = Math.ceil(to)
    const pack = input.packOf(agent, rule.name ?? '')
    const href = `/agents/config?agent=${encodeURIComponent(agent)}&tab=${pack ? 'abilities' : 'settings'}`
    hints.push({
      agent, agentLabel: input.labelOf(agent), tool, field, limit, suggested, approvals: streak.length, from, to,
      ...(pack ? { pack } : {}), href,
      text: `People approved the last ${streak.length} ${tool} calls as asked, ${field} ${from}–${to}, all over the auto-approve limit of ${limit}. Raise it to ${suggested}?`,
    })
  }
  return hints
}
