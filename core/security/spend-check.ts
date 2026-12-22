// The check runAgent makes before each model call: has this agent hit a
// spend cap? The host sets it (adapters/http.ts sets web/spend-caps.ts's,
// which prices usage from models.yaml); with none set, nothing is capped.
// A check that throws lets the call through (logged): a cap is a budget,
// not a safety rule, and a broken price list mustn't stop every agent.
import type { AgentConfig } from '../agent-config.js'

/** Why the agent may not make another model call now, or undefined. */
export type SpendCheck = (agent: string, config: AgentConfig) => string | undefined

let current: SpendCheck | undefined

export function setSpendCheck(next: SpendCheck | undefined): void {
  current = next
}

export function spendCapReached(agent: string, config: AgentConfig): string | undefined {
  if (!current) return undefined
  try {
    return current(agent, config)
  } catch (err) {
    console.error(`[loopengine] the spend check failed for '${agent}':`, err)
    return undefined
  }
}
