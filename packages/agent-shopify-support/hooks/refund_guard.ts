import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { commerceStoreFromEnv, type AgentHooks } from 'loopengine'

const PACK_NAME = '@loopengine-co/agent-shopify-support'

interface SandboxOrder {
  id: string
  status: string
  currency: string
  totalMinor: number
  refundedMinor: number
}

/** This Pack's settings, as installed for the agent (the same record
 * loopengine's readInstalledPackConfig reads), from the agent's own folder;
 * undefined when they can't be read. */
function readPackConfig(agentDir: string): Record<string, unknown> | undefined {
  try {
    const parsed = JSON.parse(readFileSync(join(agentDir, '.loopengine-abilities.json'), 'utf8')) as Record<string, { pack?: { config?: Record<string, unknown> } }>
    return parsed[PACK_NAME]?.pack?.config
  } catch {
    return undefined
  }
}

const SEEDED_ORDERS: Record<string, SandboxOrder> = {
  '4821': { id: '4821', status: 'fulfilled', currency: 'USD', totalMinor: 12400, refundedMinor: 0 },
  '4822': { id: '4822', status: 'paid', currency: 'USD', totalMinor: 68000, refundedMinor: 0 },
  '4823': { id: '4823', status: 'refunded', currency: 'USD', totalMinor: 4500, refundedMinor: 4500 },
}

/** The order as the sandbox store has it; 'unreadable' when its file
 * can't be read, which denies (the seeded orders would show nothing
 * refunded yet). */
function readSandboxOrder(agentDir: string, orderId: string): SandboxOrder | undefined | 'unreadable' {
  const path = join(agentDir, '.ecommerce-sandbox.json')
  if (!existsSync(path)) return SEEDED_ORDERS[orderId]
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { orders?: Record<string, SandboxOrder> }
    return parsed.orders?.[orderId]
  } catch {
    return 'unreadable'
  }
}

/** Digits after the point in a currency: 2 for USD, 0 for JPY. */
function minorDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
  } catch {
    return 2
  }
}

function toMinor(amount: unknown, currency: string): number | null {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) return null
  const scaled = amount * 10 ** minorDigits(currency)
  const minor = Math.round(scaled)
  if (Math.abs(scaled - minor) > 1e-6) return null
  return minor
}

function money(minor: number, currency: string): string {
  return `${(minor / 10 ** minorDigits(currency)).toFixed(minorDigits(currency))} ${currency}`
}

/** Deterministic refund guard, in the order's own currency and minor units:
 * - denies a refund on an order already fully refunded, or past what's left;
 * - asks once all refunds on the order together pass the Pack's
 *   `refundAutoLimit` (so splitting one refund into small ones still asks);
 * - with a customer (customer_id on the run), asks once they've had
 *   `refundsPerCustomer` refunds in 30 days, across all their orders;
 * - when it can't tell (the store or the settings can't be read), it
 *   denies or asks, never lets the refund through on its own.
 * The order comes from the store the Pack is connected to (its `store`
 * setting): Shopify, Stripe, or the local practice store. */
export const refundGuard: AgentHooks = {
  beforeToolCall: async ({ agent, agentDir, tool, args, customerId, pastCalls, env }) => {
    if (tool !== 'issue_refund') return undefined
    const dir = agentDir ?? join(process.cwd(), 'agents', agent)
    const orderId = String(args.orderId ?? '').replace(/^#/, '').trim()
    const store = readPackConfig(dir)?.store
    let order: SandboxOrder | undefined | 'unreadable'
    if (store === 'shopify' || store === 'stripe') {
      const name = store === 'shopify' ? 'Shopify' : 'Stripe'
      if (!env) return { action: 'deny', reason: `This agent's ${name} settings can't be read here, so this refund can't be checked.` }
      try {
        const live = await commerceStoreFromEnv(store, env).getOrder(orderId)
        order = live && { id: live.id, status: live.status, currency: live.currency, totalMinor: live.totalMinor, refundedMinor: live.refundedMinor }
      } catch (err) {
        return { action: 'deny', reason: `Order #${orderId} couldn't be checked in ${name}: ${err instanceof Error ? err.message : String(err)}` }
      }
    } else {
      order = readSandboxOrder(dir, orderId)
      if (order === 'unreadable') return { action: 'deny', reason: "The sandbox store's file can't be read, so this refund can't be checked." }
    }
    if (!order) return { action: 'deny', reason: `Order #${orderId} wasn't found.` }
    const amountMinor = toMinor(args.amount, order.currency)
    if (amountMinor === null) {
      return { action: 'deny', reason: `Refund amount must be a positive number with at most ${minorDigits(order.currency)} decimal places in ${order.currency}.` }
    }
    if (order.status === 'refunded' || order.refundedMinor >= order.totalMinor) {
      return { action: 'deny', reason: `Order #${orderId} is already fully refunded.` }
    }
    const remaining = order.totalMinor - order.refundedMinor
    if (amountMinor > remaining) {
      return { action: 'deny', reason: `Refund ${money(amountMinor, order.currency)} exceeds what's left to refund, ${money(remaining, order.currency)}.` }
    }
    const cfg = readPackConfig(dir) ?? {}
    if (typeof cfg.refundAutoLimit !== 'number') {
      return { action: 'ask', reason: "The Pack's auto-approve limit can't be read, so this refund needs a person's approval." }
    }
    if (typeof cfg.currency === 'string' && cfg.currency !== order.currency) {
      return { action: 'ask', reason: `Order #${orderId} is in ${order.currency}, not the store's ${cfg.currency}, so the auto-approve limit can't apply.` }
    }
    const perCustomer = typeof cfg.refundsPerCustomer === 'number' ? cfg.refundsPerCustomer : 0
    if (customerId && pastCalls && perCustomer > 0) {
      const had = pastCalls('issue_refund', 30)
      if (had >= perCustomer) {
        return { action: 'ask', reason: `This customer already got ${had} refund${had === 1 ? '' : 's'} in the last 30 days (the limit is ${perCustomer}).` }
      }
    }
    const limitMinor = toMinor(cfg.refundAutoLimit, order.currency) ?? 0
    if (order.refundedMinor + amountMinor > limitMinor) {
      return {
        action: 'ask',
        reason: `Refunds on order #${orderId} would total ${money(order.refundedMinor + amountMinor, order.currency)}, over the ${money(limitMinor, order.currency)} auto-approve limit.`,
      }
    }
    return undefined
  },
}
