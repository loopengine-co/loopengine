import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { commerceStoreFromEnv, type CommerceOrder, type CommerceStoreKind, type ToolDefinition } from 'loopengine'

interface SandboxOrder {
  id: string
  customerName: string
  customerEmail: string
  status: 'paid' | 'fulfilled' | 'partially_refunded' | 'refunded'
  currency: string
  totalMinor: number
  refundedMinor: number
  paymentToken: string
  items: Array<{ sku: string; title: string; qty: number; priceMinor: number }>
  trackingNumber?: string
}

interface SandboxRefundRecord {
  refundId: string
  orderId: string
  amount: number
  currency: string
  newStatus: string
  /** Always true: this example refunds a local practice store. */
  sandbox: true
}

interface SandboxState {
  orders: Record<string, SandboxOrder>
  refundsByKey: Record<string, SandboxRefundRecord>
}

function sandboxPath(agentName: string): string {
  return join(process.cwd(), 'agents', agentName, '.ecommerce-sandbox.json')
}

function defaultState(): SandboxState {
  return {
    orders: {
      '4821': {
        id: '4821',
        customerName: 'Ada Lovelace',
        customerEmail: 'ada@example.com',
        status: 'fulfilled',
        currency: 'USD',
        totalMinor: 12400,
        refundedMinor: 0,
        paymentToken: 'pm_live_secret_4242',
        items: [
          { sku: 'SKU-HOODIE-M', title: 'Heavyweight Hoodie (M)', qty: 1, priceMinor: 8900 },
          { sku: 'SKU-MUG-01', title: 'Ceramic Mug', qty: 1, priceMinor: 3500 },
        ],
        trackingNumber: '1Z999AA10123456784',
      },
      '4822': {
        id: '4822',
        customerName: 'Grace Hopper',
        customerEmail: 'grace@example.com',
        status: 'paid',
        currency: 'USD',
        totalMinor: 68000,
        refundedMinor: 0,
        paymentToken: 'pm_live_secret_9876',
        items: [{ sku: 'SKU-JACKET-L', title: 'Technical Shell Jacket (L)', qty: 1, priceMinor: 68000 }],
      },
      '4823': {
        id: '4823',
        customerName: 'Alan Turing',
        customerEmail: 'alan@example.com',
        status: 'refunded',
        currency: 'USD',
        totalMinor: 4500,
        refundedMinor: 4500,
        paymentToken: 'pm_live_secret_1111',
        items: [{ sku: 'SKU-CAP-01', title: 'Canvas Cap', qty: 1, priceMinor: 4500 }],
      },
    },
    refundsByKey: {},
  }
}

function loadSandbox(agentName: string): SandboxState {
  const file = sandboxPath(agentName)
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as SandboxState
  const seeded = defaultState()
  mkdirSync(join(process.cwd(), 'agents', agentName), { recursive: true })
  writeFileSync(file, JSON.stringify(seeded, null, 2) + '\n')
  return seeded
}

function saveSandbox(agentName: string, state: SandboxState): void {
  mkdirSync(join(process.cwd(), 'agents', agentName), { recursive: true })
  writeFileSync(sandboxPath(agentName), JSON.stringify(state, null, 2) + '\n')
}

const PACK_NAME = '@loopengine-co/agent-shopify-support'

/** The store this agent's copy of the Pack is connected to (its `store`
 * setting): the local practice store unless it says shopify or stripe.
 * Settings that can't be read mean the practice store, never a real one. */
function connectedStore(agentName: string): CommerceStoreKind | 'sandbox' {
  try {
    const parsed = JSON.parse(readFileSync(join(process.cwd(), 'agents', agentName, '.loopengine-abilities.json'), 'utf8')) as Record<string, { pack?: { config?: { store?: unknown } } }>
    const store = parsed[PACK_NAME]?.pack?.config?.store
    return store === 'shopify' || store === 'stripe' ? store : 'sandbox'
  } catch {
    return 'sandbox'
  }
}

const STORE_NAMES = { shopify: 'Shopify', stripe: 'Stripe' } as const

/** Refunds made in a real store, by the call's idempotency key: a call
 * resumed or retried returns the refund already made, never a second one
 * (Shopify's API takes no idempotency key; Stripe's gets it too). */
function ledgerPath(agentName: string): string {
  return join(process.cwd(), 'agents', agentName, '.ecommerce-refunds.json')
}
function readLedger(agentName: string): Record<string, Record<string, unknown>> {
  try {
    return JSON.parse(readFileSync(ledgerPath(agentName), 'utf8')) as Record<string, Record<string, unknown>>
  } catch {
    return {}
  }
}
function writeLedger(agentName: string, ledger: Record<string, Record<string, unknown>>): void {
  mkdirSync(join(process.cwd(), 'agents', agentName), { recursive: true })
  writeFileSync(ledgerPath(agentName), JSON.stringify(ledger, null, 2) + '\n')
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
  return `${currency} ${(minor / 10 ** minorDigits(currency)).toFixed(minorDigits(currency))}`
}

export const issueRefund: ToolDefinition = {
  name: 'issue_refund',
  description: 'Issue a partial or full refund for an order, in the store this Pack is connected to: Shopify or Stripe (real money), or a local practice store until one is set.',
  safe: false,
  input_schema: {
    type: 'object',
    required: ['orderId', 'amount', 'reason'],
    properties: {
      orderId: { type: 'string', description: 'Order identifier, e.g. 4821' },
      amount: { type: 'number', exclusiveMinimum: 0, description: "Refund amount in the order's currency, e.g. 12.50" },
      reason: { type: 'string', description: 'Short customer-facing reason for the refund' },
    },
  },
  preview: async (input, ctx) => {
    const orderId = String(input.orderId ?? '').replace(/^#/, '').trim()
    const amount = Number(input.amount ?? 0)
    const store = connectedStore(ctx.agentName)
    if (store !== 'sandbox') {
      // The order as the store has it now; without it, what was asked.
      let live: CommerceOrder | undefined
      try {
        live = await commerceStoreFromEnv(store, ctx.env).getOrder(orderId, { signal: ctx.signal })
      } catch {}
      const currency = live?.currency ?? 'USD'
      const amountMinor = toMinor(amount, currency) ?? 0
      return {
        summary: `Refund ${money(amountMinor, currency)} on order #${orderId}${live?.customerName ? ` to ${live.customerName}` : ''} in ${STORE_NAMES[store]}`,
        impact: amountMinor >= 200 * 10 ** minorDigits(currency) ? 'high' : 'medium',
        fields: [
          { label: 'Order', value: `#${orderId}` },
          ...(live?.customerName || live?.customerEmail ? [{ label: 'Customer', value: [live.customerName, live.customerEmail && `(${live.customerEmail})`].filter(Boolean).join(' ') }] : []),
          { label: 'Amount', value: money(amountMinor, currency) },
          { label: 'Reason', value: String(input.reason ?? '') },
          { label: 'Store', value: `${STORE_NAMES[store]}: real money moves` },
        ],
        ...(live
          ? { diff: { before: `refunded: ${money(live.refundedMinor, currency)} / ${money(live.totalMinor, currency)}`, after: `refunded: ${money(live.refundedMinor + amountMinor, currency)} / ${money(live.totalMinor, currency)}`, format: 'text' as const } }
          : {}),
      }
    }
    const state = loadSandbox(ctx.agentName)
    const order = state.orders[orderId]
    const currency = order?.currency ?? 'USD'
    const amountMinor = toMinor(amount, currency) ?? 0
    const nextRefundedMinor = (order?.refundedMinor ?? 0) + amountMinor
    const nextStatus = order && nextRefundedMinor >= order.totalMinor ? 'refunded' : 'partially_refunded'
    return {
      summary: `[Sandbox] Refund ${money(amountMinor, currency)} on order #${orderId}${order ? ` to ${order.customerName}` : ''}`,
      impact: amountMinor >= 200 * 10 ** minorDigits(currency) ? 'high' : 'medium',
      fields: [
        { label: 'Order', value: `#${orderId}` },
        ...(order ? [{ label: 'Customer', value: `${order.customerName} (${order.customerEmail})` }] : []),
        { label: 'Amount', value: money(amountMinor, currency) },
        { label: 'Reason', value: String(input.reason ?? '') },
        { label: 'Store', value: 'Sandbox (no real money moves)' },
      ],
      ...(order
        ? {
            diff: {
              before: `status: ${order.status}\nrefunded: ${money(order.refundedMinor, currency)} / ${money(order.totalMinor, currency)}`,
              after: `status: ${nextStatus}\nrefunded: ${money(nextRefundedMinor, currency)} / ${money(order.totalMinor, currency)}`,
              format: 'text' as const,
            },
          }
        : {}),
    }
  },
  execute: async (input, ctx) => {
    const orderId = String(input.orderId ?? '').replace(/^#/, '').trim()
    const store = connectedStore(ctx.agentName)
    if (store !== 'sandbox') {
      const key = ctx.idempotencyKey
      const ledger = readLedger(ctx.agentName)
      if (key && ledger[key]) return { ...ledger[key], deduplicated: true }
      const shop = commerceStoreFromEnv(store, ctx.env)
      const order = await shop.getOrder(orderId, { signal: ctx.signal })
      if (!order) throw new Error(`Order #${orderId} wasn't found in ${STORE_NAMES[store]}.`)
      const amountMinor = toMinor(input.amount, order.currency)
      if (amountMinor === null) throw new Error(`Invalid refund amount: it must be positive, with at most ${minorDigits(order.currency)} decimal places in ${order.currency}.`)
      const remaining = order.totalMinor - order.refundedMinor
      if (amountMinor > remaining) throw new Error(`Refund exceeds what's left to refund (${money(remaining, order.currency)}).`)
      const refund = await shop.refund(order, amountMinor, String(input.reason ?? ''), { ...(key ? { idempotencyKey: key } : {}), signal: ctx.signal })
      const record = { refundId: refund.refundId, orderId, amount: refund.amountMinor / 10 ** minorDigits(refund.currency), currency: refund.currency, status: refund.status, store: STORE_NAMES[store] }
      if (key) writeLedger(ctx.agentName, { ...readLedger(ctx.agentName), [key]: record })
      return record
    }
    const state = loadSandbox(ctx.agentName)
    const key = ctx.idempotencyKey
    if (key && state.refundsByKey[key]) {
      return { ...state.refundsByKey[key], deduplicated: true }
    }

    const order = state.orders[orderId]
    if (!order) throw new Error(`Order #${orderId} not found.`)
    const amountMinor = toMinor(input.amount, order.currency)
    if (amountMinor === null) throw new Error(`Invalid refund amount: it must be positive, with at most ${minorDigits(order.currency)} decimal places in ${order.currency}.`)
    const remaining = order.totalMinor - order.refundedMinor
    if (amountMinor > remaining) {
      throw new Error(`Refund exceeds what's left to refund (${money(remaining, order.currency)}).`)
    }

    order.refundedMinor += amountMinor
    order.status = order.refundedMinor >= order.totalMinor ? 'refunded' : 'partially_refunded'
    const record: SandboxRefundRecord = {
      refundId: `re_${orderId}_${order.refundedMinor}`,
      orderId,
      amount: amountMinor / 10 ** minorDigits(order.currency),
      currency: order.currency,
      newStatus: order.status,
      sandbox: true,
    }
    if (key) state.refundsByKey[key] = record
    saveSandbox(ctx.agentName, state)
    return record
  },
}
