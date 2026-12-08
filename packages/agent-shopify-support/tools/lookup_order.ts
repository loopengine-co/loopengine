import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { commerceStoreFromEnv, type CommerceStoreKind, type ToolDefinition } from 'loopengine'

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
  description: "Look up an order by order ID to inspect status, customer, line items, tracking, and refund balance, in the store this Pack is connected to (Shopify or Stripe, or a local practice store until one is set). For Stripe, the order ID is the payment's id (pi_…) or your order number kept on it as metadata.order_id.",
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
    const store = connectedStore(ctx.agentName)
    if (store !== 'sandbox') {
      const order = await commerceStoreFromEnv(store, ctx.env).getOrder(orderId, { signal: ctx.signal })
      if (!order) return { found: false, orderId, store: STORE_NAMES[store] }
      const unit = 10 ** minorDigits(order.currency)
      return {
        found: true,
        store: STORE_NAMES[store],
        order: { ...order, total: order.totalMinor / unit, refundedAmount: order.refundedMinor / unit, remainingRefundable: (order.totalMinor - order.refundedMinor) / unit },
      }
    }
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
