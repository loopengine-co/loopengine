// What Home's control-plane strip shows (GET /home/control): the safety
// switches, and four numbers for the last 7 days, each pointing where to
// act. Built from data the server already keeps: the Inbox, workflow runs,
// traced tool calls (who decided each), people's decisions in the audit
// log, and model usage priced from models.yaml.
import type { AgentRun } from '#core/agent-runs.js'
import type { UsageRow } from '#core/usage.js'
import { usageRowCost } from './global-config.js'

export const CONTROL_DAYS = 7

export interface HomeControl {
  days: number
  safety: { safeMode: boolean; requireReview: boolean; canChange: boolean }
  /** Decisions waiting for a person. */
  waiting: { count: number; oldestSince?: string; highImpact: number }
  /** Tool calls: ran on their own, waited for a person, or were stopped by
   * their rules. Counted from calls traced since that was recorded. */
  autonomy: { total: number; own: number; asked: number; blocked: number }
  /** Workflow runs (test runs left out). */
  quality: { runs: number; finished: number; succeeded: number; failed: number; overruled: number; badFeedback: number; attention: number }
  /** Model spend, where the model's price is known. */
  spend: { usd: number; unpriced: number; byAgent: Array<{ agent: string; label: string; usd: number }> }
}

export interface HomeControlInput {
  now?: number
  safety: HomeControl['safety']
  /** Open Inbox items (only those waiting count). */
  items: Array<{ state: string; waitingSince?: string; pending?: Array<{ kind: string; preview?: { impact?: string } }> }>
  runs: AgentRun[]
  toolCalls: Array<{ status?: string; decided?: 'person' | 'rules' }>
  /** People's decisions in runs (approve or deny), from the audit log. */
  decisions: number
  usage: UsageRow[]
  labelOf: (agent: string) => string
}

const DAY = 24 * 60 * 60 * 1000

export function homeControl(input: HomeControlInput): HomeControl {
  const since = new Date((input.now ?? Date.now()) - CONTROL_DAYS * DAY).toISOString()

  const needs = input.items.filter((i) => i.state === 'needs')
  const oldest = needs.map((i) => i.waitingSince).filter((t): t is string => Boolean(t)).sort()[0]
  const highImpact = needs.filter((i) => (i.pending ?? []).some((p) => p.preview?.impact === 'high')).length

  const stopped = (status?: string) => Boolean(status && /^Denied/.test(status))
  const notRun = (status?: string) => Boolean(status && /^(Skipped|Not run|Not asked)/.test(status))
  let own = 0
  let blocked = 0
  let personDecided = 0
  for (const call of input.toolCalls) {
    if (!call.decided || notRun(call.status)) continue
    if (call.decided === 'person') personDecided++
    else if (stopped(call.status)) blocked++
    else own++
  }
  const asked = personDecided + input.decisions

  const runs = input.runs.filter((r) => !r.test && r.started_at >= since)
  const finished = runs.filter((r) => r.status === 'done' || r.status === 'error')
  const failed = finished.filter((r) => r.status === 'error').length
  const overruledRun = (r: AgentRun) => (r.decisions ?? []).some((d) => !d.approved || d.edited)
  const badRun = (r: AgentRun) => r.feedback?.verdict === 'bad'
  const attention = runs.filter((r) => r.status === 'error' || overruledRun(r) || badRun(r)).length

  let usd = 0
  let unpriced = 0
  const byAgent = new Map<string, number>()
  for (const u of input.usage) {
    if (u.at < since) continue
    const cost = usageRowCost(u)
    if (cost == null) {
      unpriced++
      continue
    }
    usd += cost
    byAgent.set(u.agent, (byAgent.get(u.agent) ?? 0) + cost)
  }

  return {
    days: CONTROL_DAYS,
    safety: input.safety,
    waiting: { count: needs.length, ...(oldest ? { oldestSince: oldest } : {}), highImpact },
    autonomy: { total: own + asked + blocked, own, asked, blocked },
    quality: {
      runs: runs.length,
      finished: finished.length,
      succeeded: finished.length - failed,
      failed,
      overruled: runs.filter(overruledRun).length,
      badFeedback: runs.filter(badRun).length,
      attention,
    },
    spend: {
      usd: Math.round(usd * 100) / 100,
      unpriced,
      byAgent: [...byAgent.entries()].map(([agent, n]) => ({ agent, label: input.labelOf(agent), usd: Math.round(n * 100) / 100 })).sort((a, b) => b.usd - a.usd),
    },
  }
}
