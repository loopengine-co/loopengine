// Spend caps (AgentConfig.spendCap, over the workspace's): the most an
// agent may spend on models in a rolling day and a rolling 30 days, in US
// dollars priced from models.yaml. A model with no price there isn't
// counted. Hitting a cap stops the agent's run before its next model call
// (core/spend-check.ts), and every run after it until the window moves on
// or the cap is raised.
import type { AgentConfig, SpendCaps } from '#core/agent-config.js'
import { agentTokensSince } from '#core/usage.js'
import { callCost } from './global-config.js'

export const SPEND_CAP_DAILY_ENV = 'LOOPENGINE_SPEND_CAP_DAILY_USD'
export const SPEND_CAP_MONTHLY_ENV = 'LOOPENGINE_SPEND_CAP_MONTHLY_USD'

const DAY = 24 * 60 * 60 * 1000

function amount(raw: string | undefined): number | undefined {
  const n = Number(raw)
  return raw && Number.isFinite(n) && n > 0 ? n : undefined
}

/** The workspace's caps, from its settings (environment). */
export function workspaceSpendCaps(): SpendCaps {
  const daily = amount(process.env[SPEND_CAP_DAILY_ENV])
  const monthly = amount(process.env[SPEND_CAP_MONTHLY_ENV])
  return { ...(daily ? { dailyUsd: daily } : {}), ...(monthly ? { monthlyUsd: monthly } : {}) }
}

/** The caps that apply to an agent: its own, each over the workspace's. */
export function effectiveSpendCaps(config: Pick<AgentConfig, 'spendCap'>): SpendCaps {
  const workspace = workspaceSpendCaps()
  const own = config.spendCap ?? {}
  const pick = (k: keyof SpendCaps) => (typeof own[k] === 'number' ? (own[k]! > 0 ? own[k] : undefined) : workspace[k])
  const daily = pick('dailyUsd')
  const monthly = pick('monthlyUsd')
  return { ...(daily ? { dailyUsd: daily } : {}), ...(monthly ? { monthlyUsd: monthly } : {}) }
}

/** What an agent spent on priced models since `since`. */
export function agentSpendSince(agent: string, since: string): number {
  let usd = 0
  for (const row of agentTokensSince(agent, since)) usd += callCost(row.provider, row.model, row.inputTokens, row.outputTokens, row.cachedInputTokens) ?? 0
  return usd
}

const usd = (n: number) => `$${n.toFixed(2)}`

/** Why the agent may not call a model now (a cap reached), or undefined. */
export function spendCapReason(agent: string, config: Pick<AgentConfig, 'spendCap'>, now = Date.now()): string | undefined {
  const caps = effectiveSpendCaps(config)
  if (caps.dailyUsd) {
    const spent = agentSpendSince(agent, new Date(now - DAY).toISOString())
    if (spent >= caps.dailyUsd) return `${agent} reached its spend cap: ${usd(spent)} on models in the last 24 hours, and the cap is ${usd(caps.dailyUsd)}. Raise it on the Models page, or wait.`
  }
  if (caps.monthlyUsd) {
    const spent = agentSpendSince(agent, new Date(now - 30 * DAY).toISOString())
    if (spent >= caps.monthlyUsd) return `${agent} reached its spend cap: ${usd(spent)} on models in the last 30 days, and the cap is ${usd(caps.monthlyUsd)}. Raise it on the Models page, or wait.`
  }
  return undefined
}
