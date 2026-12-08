// Real stores for commerce packs (the e-commerce Pack's order lookup,
// refunds and refund guard): Shopify's Admin API and Stripe's API, over
// fetch, with no SDK. Each reads its keys from the agent's settings
// (ToolContext.env / BeforeToolCallHookContext.env), so each agent can
// have its own store. Money is in minor units (cents) throughout, in the
// order's own currency. Errors say what failed, never a key.

export type CommerceStoreKind = 'shopify' | 'stripe'

export interface CommerceOrder {
  /** The id a person uses: Shopify's order number ("4821"), Stripe's payment id. */
  id: string
  /** The store's own id for it (Shopify's numeric id, Stripe's pi_/ch_ id). */
  externalId: string
  source: CommerceStoreKind
  customerName?: string
  customerEmail?: string
  status: 'paid' | 'fulfilled' | 'partially_refunded' | 'refunded' | 'pending' | 'other'
  currency: string
  totalMinor: number
  refundedMinor: number
  items: Array<{ title: string; qty: number; priceMinor: number; sku?: string }>
  trackingNumber?: string
}

export interface CommerceRefund {
  refundId: string
  orderId: string
  amountMinor: number
  currency: string
  status: string
}

export interface CommerceStore {
  kind: CommerceStoreKind
  getOrder(orderId: string, options?: { signal?: AbortSignal }): Promise<CommerceOrder | undefined>
  refund(order: CommerceOrder, amountMinor: number, reason: string, options?: { idempotencyKey?: string; signal?: AbortSignal }): Promise<CommerceRefund>
}

export class CommerceStoreError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
  }
}

type Fetch = typeof globalThis.fetch

/** Digits after the point in a currency: 2 for USD, 0 for JPY. */
export function currencyDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
  } catch {
    return 2
  }
}

function decimalToMinor(value: unknown, currency: string): number {
  const n = Number(value)
  return Number.isFinite(n) ? Math.round(n * 10 ** currencyDigits(currency)) : 0
}

function minorToDecimal(minor: number, currency: string): string {
  const digits = currencyDigits(currency)
  return (minor / 10 ** digits).toFixed(digits)
}

async function readJson(res: Response, what: string): Promise<Record<string, unknown>> {
  const text = await res.text()
  let body: Record<string, unknown> = {}
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    if (!res.ok) throw new CommerceStoreError(`${what} failed: HTTP ${res.status}`, res.status)
    throw new CommerceStoreError(`${what} returned something that isn't JSON`)
  }
  if (!res.ok) {
    const err = body.errors ?? (body.error as { message?: unknown } | undefined)?.message ?? body.error
    const detail = typeof err === 'string' ? err : err ? JSON.stringify(err).slice(0, 300) : ''
    throw new CommerceStoreError(`${what} failed: HTTP ${res.status}${detail ? `: ${detail}` : ''}`, res.status)
  }
  return body
}

// ---- Shopify (Admin REST API) ----

export interface ShopifyStoreOptions {
  /** The shop's address, e.g. "acme.myshopify.com". */
  domain: string
  /** An Admin API access token (shpat_…) with read_orders and write_orders. */
  token: string
  apiVersion?: string
  fetch?: Fetch
}

export function shopifyStore(options: ShopifyStoreOptions): CommerceStore {
  const domain = options.domain.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '')
  if (!/^[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)+$/i.test(domain)) throw new CommerceStoreError(`SHOPIFY_STORE_DOMAIN "${options.domain}" isn't a shop address like acme.myshopify.com`)
  const base = `https://${domain}/admin/api/${options.apiVersion ?? '2024-10'}`
  const doFetch = options.fetch ?? globalThis.fetch
  const call = async (path: string, what: string, init: RequestInit = {}) =>
    readJson(await doFetch(`${base}${path}`, { ...init, headers: { 'X-Shopify-Access-Token': options.token, 'content-type': 'application/json', accept: 'application/json', ...(init.headers ?? {}) } }), what)

  const toOrder = (o: Record<string, unknown>): CommerceOrder => {
    const currency = String(o.currency ?? 'USD')
    const refunds = Array.isArray(o.refunds) ? (o.refunds as Array<{ transactions?: Array<{ kind?: string; status?: string; amount?: string }> }>) : []
    const refundedMinor = refunds.flatMap((r) => r.transactions ?? []).filter((t) => t.kind === 'refund' && t.status === 'success').reduce((sum, t) => sum + decimalToMinor(t.amount, currency), 0)
    const financial = String(o.financial_status ?? '')
    const customer = o.customer as { first_name?: string; last_name?: string; email?: string } | undefined
    const name = [customer?.first_name, customer?.last_name].filter(Boolean).join(' ')
    const fulfillments = Array.isArray(o.fulfillments) ? (o.fulfillments as Array<{ tracking_number?: string | null }>) : []
    const tracking = fulfillments.map((f) => f.tracking_number).find(Boolean)
    return {
      id: String(o.name ?? o.order_number ?? o.id).replace(/^#/, ''),
      externalId: String(o.id),
      source: 'shopify',
      ...(name ? { customerName: name } : {}),
      ...(o.email || customer?.email ? { customerEmail: String(o.email ?? customer?.email) } : {}),
      status: financial === 'refunded' ? 'refunded' : financial === 'partially_refunded' ? 'partially_refunded' : financial === 'pending' ? 'pending' : o.fulfillment_status === 'fulfilled' ? 'fulfilled' : financial === 'paid' ? 'paid' : 'other',
      currency,
      totalMinor: decimalToMinor(o.total_price, currency),
      refundedMinor,
      items: (Array.isArray(o.line_items) ? (o.line_items as Array<{ title?: string; quantity?: number; price?: string; sku?: string }>) : []).map((l) => ({
        title: String(l.title ?? ''),
        qty: Number(l.quantity ?? 1),
        priceMinor: decimalToMinor(l.price, currency),
        ...(l.sku ? { sku: l.sku } : {}),
      })),
      ...(tracking ? { trackingNumber: String(tracking) } : {}),
    }
  }

  return {
    kind: 'shopify',
    async getOrder(orderId, opts = {}) {
      const id = orderId.replace(/^#/, '').trim()
      if (!id) return undefined
      const found = await call(`/orders.json?status=any&limit=1&name=${encodeURIComponent(`#${id}`)}`, 'Looking up the Shopify order', { signal: opts.signal })
      const orders = Array.isArray(found.orders) ? (found.orders as Record<string, unknown>[]) : []
      return orders[0] ? toOrder(orders[0]) : undefined
    },
    async refund(order, amountMinor, reason, opts = {}) {
      // A refund goes against the payment that took the money: the
      // order's successful sale or capture.
      const txns = await call(`/orders/${encodeURIComponent(order.externalId)}/transactions.json`, 'Reading the Shopify order\'s payments', { signal: opts.signal })
      const list = Array.isArray(txns.transactions) ? (txns.transactions as Array<{ id?: unknown; kind?: string; status?: string; gateway?: string }>) : []
      const parent = list.find((t) => (t.kind === 'sale' || t.kind === 'capture') && t.status === 'success')
      if (!parent) throw new CommerceStoreError(`Order #${order.id} has no successful payment in Shopify to refund against.`)
      const body = await call(`/orders/${encodeURIComponent(order.externalId)}/refunds.json`, 'Refunding the Shopify order', {
        method: 'POST',
        signal: opts.signal,
        body: JSON.stringify({
          refund: {
            currency: order.currency,
            note: reason.slice(0, 500),
            notify: true,
            transactions: [{ parent_id: parent.id, amount: minorToDecimal(amountMinor, order.currency), kind: 'refund', gateway: parent.gateway }],
          },
        }),
      })
      const refund = body.refund as { id?: unknown } | undefined
      if (!refund?.id) throw new CommerceStoreError('Shopify answered the refund without a refund id.')
      return { refundId: String(refund.id), orderId: order.id, amountMinor, currency: order.currency, status: 'succeeded' }
    },
  }
}

// ---- Stripe ----

export interface StripeStoreOptions {
  /** A secret or restricted key (sk_… / rk_…) that may read payments and create refunds. */
  secretKey: string
  fetch?: Fetch
}

export function stripeStore(options: StripeStoreOptions): CommerceStore {
  const doFetch = options.fetch ?? globalThis.fetch
  const headers = (extra: Record<string, string> = {}) => ({ authorization: `Bearer ${options.secretKey}`, accept: 'application/json', ...extra })
  const get = async (path: string, what: string, signal?: AbortSignal) => readJson(await doFetch(`https://api.stripe.com${path}`, { headers: headers(), signal }), what)

  const toOrder = (pi: Record<string, unknown>, orderId: string): CommerceOrder => {
    const charge = (pi.latest_charge && typeof pi.latest_charge === 'object' ? pi.latest_charge : pi.object === 'charge' ? pi : undefined) as Record<string, unknown> | undefined
    const currency = String(pi.currency ?? 'usd').toUpperCase()
    const totalMinor = Number(pi.amount_received ?? pi.amount_captured ?? pi.amount ?? 0)
    const refundedMinor = Number(charge?.amount_refunded ?? 0)
    const billing = (charge?.billing_details ?? {}) as { name?: string; email?: string }
    const email = billing.email ?? (pi.receipt_email as string | undefined)
    const succeeded = pi.status === 'succeeded' || pi.paid === true
    return {
      id: orderId,
      externalId: String(pi.id),
      source: 'stripe',
      ...(billing.name ? { customerName: billing.name } : {}),
      ...(email ? { customerEmail: email } : {}),
      status: refundedMinor >= totalMinor && totalMinor > 0 ? 'refunded' : refundedMinor > 0 ? 'partially_refunded' : succeeded ? 'paid' : 'pending',
      currency,
      totalMinor,
      refundedMinor,
      items: pi.description ? [{ title: String(pi.description), qty: 1, priceMinor: totalMinor }] : [],
    }
  }

  return {
    kind: 'stripe',
    async getOrder(orderId, opts = {}) {
      const id = orderId.replace(/^#/, '').trim()
      if (!id) return undefined
      try {
        if (/^pi_/.test(id)) return toOrder(await get(`/v1/payment_intents/${encodeURIComponent(id)}?expand[]=latest_charge`, 'Looking up the Stripe payment', opts.signal), id)
        if (/^ch_/.test(id)) return toOrder(await get(`/v1/charges/${encodeURIComponent(id)}`, 'Looking up the Stripe charge', opts.signal), id)
      } catch (err) {
        if (err instanceof CommerceStoreError && err.status === 404) return undefined
        throw err
      }
      // Your own order number, kept on the payment as metadata.order_id.
      const query = `metadata['order_id']:'${id.replace(/['\\]/g, '')}'`
      const found = await get(`/v1/payment_intents/search?limit=1&expand[]=data.latest_charge&query=${encodeURIComponent(query)}`, 'Searching Stripe for the order', opts.signal)
      const data = Array.isArray(found.data) ? (found.data as Record<string, unknown>[]) : []
      return data[0] ? toOrder(data[0], id) : undefined
    },
    async refund(order, amountMinor, reason, opts = {}) {
      const form = new URLSearchParams({
        [order.externalId.startsWith('ch_') ? 'charge' : 'payment_intent']: order.externalId,
        amount: String(amountMinor),
        reason: 'requested_by_customer',
        'metadata[order_id]': order.id,
        'metadata[reason]': reason.slice(0, 500),
      })
      const res = await doFetch('https://api.stripe.com/v1/refunds', {
        method: 'POST',
        signal: opts.signal,
        headers: headers({ 'content-type': 'application/x-www-form-urlencoded', ...(opts.idempotencyKey ? { 'Idempotency-Key': opts.idempotencyKey } : {}) }),
        body: form.toString(),
      })
      const body = await readJson(res, 'Refunding the Stripe payment')
      return { refundId: String(body.id), orderId: order.id, amountMinor: Number(body.amount ?? amountMinor), currency: String(body.currency ?? order.currency).toUpperCase(), status: String(body.status ?? 'pending') }
    },
  }
}

/** The store an agent's settings point at: SHOPIFY_STORE_DOMAIN and
 * SHOPIFY_ADMIN_TOKEN, or STRIPE_SECRET_KEY. Throws a CommerceStoreError
 * naming the missing setting. */
export function commerceStoreFromEnv(kind: CommerceStoreKind, env: { get(name: string): string | undefined }, fetchImpl?: Fetch): CommerceStore {
  if (kind === 'shopify') {
    const domain = env.get('SHOPIFY_STORE_DOMAIN')
    const token = env.get('SHOPIFY_ADMIN_TOKEN')
    if (!domain || !token) throw new CommerceStoreError(`Connecting to Shopify needs ${[!domain && 'SHOPIFY_STORE_DOMAIN', !token && 'SHOPIFY_ADMIN_TOKEN'].filter(Boolean).join(' and ')} set for this agent.`)
    return shopifyStore({ domain, token, ...(fetchImpl ? { fetch: fetchImpl } : {}) })
  }
  const secretKey = env.get('STRIPE_SECRET_KEY')
  if (!secretKey) throw new CommerceStoreError('Connecting to Stripe needs STRIPE_SECRET_KEY set for this agent.')
  return stripeStore({ secretKey, ...(fetchImpl ? { fetch: fetchImpl } : {}) })
}
