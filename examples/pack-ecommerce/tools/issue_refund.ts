import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ToolDefinition } from 'loopengine'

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
  description: 'Issue a partial or full refund for an order. SANDBOX: refunds a local practice store, never a real payment.',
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
  preview: (input, ctx) => {
    const orderId = String(input.orderId ?? '').replace(/^#/, '').trim()
    const amount = Number(input.amount ?? 0)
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
