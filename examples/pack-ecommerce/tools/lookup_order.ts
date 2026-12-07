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

interface SandboxState {
  orders: Record<string, SandboxOrder>
  refundsByKey: Record<string, { refundId: string; orderId: string; amount: number; currency: string; newStatus: string }>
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
  const dir = join(process.cwd(), 'agents', agentName)
  const file = join(dir, '.ecommerce-sandbox.json')
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as SandboxState
  const seeded = defaultState()
  mkdirSync(dir, { recursive: true })
  writeFileSync(file, JSON.stringify(seeded, null, 2) + '\n')
  return seeded
}

/** Digits after the point in a currency: 2 for USD, 0 for JPY. */
function minorDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
  } catch {
    return 2
  }
}

export const lookupOrder: ToolDefinition = {
  name: 'lookup_order',
  description: 'Look up an order by order ID to inspect status, customer, line items, tracking, and refund balance. SANDBOX: reads a local practice store, not a real shop.',
  safe: true,
  input_schema: {
    type: 'object',
    required: ['orderId'],
    properties: {
      orderId: { type: 'string', description: 'Order identifier, e.g. 4821' },
    },
  },
  execute: async (input, ctx) => {
    const orderId = String(input.orderId ?? '').replace(/^#/, '').trim()
    const state = loadSandbox(ctx.agentName)
    const order = state.orders[orderId]
    if (!order) return { found: false, orderId, sandbox: true }
    return {
      found: true,
      sandbox: true,
      order: {
        ...order,
        total: order.totalMinor / 10 ** minorDigits(order.currency),
        refundedAmount: order.refundedMinor / 10 ** minorDigits(order.currency),
        remainingRefundable: (order.totalMinor - order.refundedMinor) / 10 ** minorDigits(order.currency),
      },
    }
  },
}
