import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CommerceStoreError, commerceStoreFromEnv, shopifyStore, stripeStore } from '#core/commerce.js'
import type { ToolContext } from '#core/agent-config.js'
import { issueRefund } from '../packages/agent-shopify-support/tools/issue_refund.js'
import { lookupOrder } from '../packages/agent-shopify-support/tools/lookup_order.js'
import { refundGuard } from '../packages/agent-shopify-support/hooks/refund_guard.js'

type Call = { url: string; init?: RequestInit }
function fakeFetch(routes: Array<[RegExp, unknown, number?]>) {
  const calls: Call[] = []
  const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url)
    calls.push({ url: u, ...(init ? { init } : {}) })
    const route = routes.find(([re]) => re.test(u))
    if (!route) return new Response(JSON.stringify({ error: { message: 'no route' } }), { status: 404 })
    return new Response(JSON.stringify(route[1]), { status: route[2] ?? 200 })
  }) as unknown as typeof fetch
  return { fn, calls }
}

const SHOPIFY_ORDER = {
  id: 5550001, name: '#4821', currency: 'USD', total_price: '124.00', financial_status: 'partially_refunded', fulfillment_status: 'fulfilled', email: 'ada@example.com',
  customer: { first_name: 'Ada', last_name: 'Lovelace' },
  line_items: [{ title: 'Hoodie', quantity: 1, price: '89.00', sku: 'H-M' }],
  refunds: [{ transactions: [{ kind: 'refund', status: 'success', amount: '10.00' }, { kind: 'refund', status: 'failure', amount: '99.00' }] }],
  fulfillments: [{ tracking_number: '1Z999' }],
}

describe('Shopify', () => {
  it('reads an order by its number, in minor units, with what was already refunded', async () => {
    const { fn, calls } = fakeFetch([[/orders\.json/, { orders: [SHOPIFY_ORDER] }]])
    const order = await shopifyStore({ domain: 'acme.myshopify.com', token: 'shpat_x', fetch: fn }).getOrder('#4821')
    expect(calls[0]!.url).toBe('https://acme.myshopify.com/admin/api/2024-10/orders.json?status=any&limit=1&name=%234821')
    expect((calls[0]!.init!.headers as Record<string, string>)['X-Shopify-Access-Token']).toBe('shpat_x')
    expect(order).toMatchObject({ id: '4821', externalId: '5550001', source: 'shopify', customerName: 'Ada Lovelace', customerEmail: 'ada@example.com', status: 'partially_refunded', currency: 'USD', totalMinor: 12400, refundedMinor: 1000, trackingNumber: '1Z999' })
    expect(order!.items).toEqual([{ title: 'Hoodie', qty: 1, priceMinor: 8900, sku: 'H-M' }])
  })

  it('refunds against the order\'s successful payment', async () => {
    const { fn, calls } = fakeFetch([
      [/transactions\.json/, { transactions: [{ id: 1, kind: 'authorization', status: 'success' }, { id: 2, kind: 'capture', status: 'success', gateway: 'shopify_payments' }] }],
      [/refunds\.json/, { refund: { id: 777 } }],
    ])
    const store = shopifyStore({ domain: 'https://acme.myshopify.com/', token: 't', fetch: fn })
    const refund = await store.refund({ id: '4821', externalId: '5550001', source: 'shopify', status: 'paid', currency: 'USD', totalMinor: 12400, refundedMinor: 0, items: [] }, 1250, 'Damaged')
    expect(refund).toEqual({ refundId: '777', orderId: '4821', amountMinor: 1250, currency: 'USD', status: 'succeeded' })
    const body = JSON.parse(String(calls[1]!.init!.body))
    expect(body.refund.transactions).toEqual([{ parent_id: 2, amount: '12.50', kind: 'refund', gateway: 'shopify_payments' }])
    expect(calls[1]!.init!.method).toBe('POST')
  })

  it('refuses a shop address that isn\'t one, and says what an API error was', async () => {
    expect(() => shopifyStore({ domain: 'not a domain', token: 't' })).toThrow(CommerceStoreError)
    const { fn } = fakeFetch([[/orders\.json/, { errors: '[API] Invalid API key or access token' }, 401]])
    await expect(shopifyStore({ domain: 'acme.myshopify.com', token: 'bad', fetch: fn }).getOrder('1')).rejects.toThrow('Looking up the Shopify order failed: HTTP 401: [API] Invalid API key or access token')
  })
})

describe('Stripe', () => {
  const PI = { id: 'pi_1', object: 'payment_intent', amount: 5000, amount_received: 5000, currency: 'eur', status: 'succeeded', description: 'Order 77', latest_charge: { amount_refunded: 1000, billing_details: { name: 'Grace', email: 'g@example.com' } } }

  it('reads a payment by its id, or by your order number in metadata', async () => {
    const { fn, calls } = fakeFetch([[/payment_intents\/pi_1/, PI], [/payment_intents\/search/, { data: [PI] }]])
    const store = stripeStore({ secretKey: 'sk_test_x', fetch: fn })
    expect(await store.getOrder('pi_1')).toMatchObject({ id: 'pi_1', externalId: 'pi_1', status: 'partially_refunded', currency: 'EUR', totalMinor: 5000, refundedMinor: 1000, customerName: 'Grace', customerEmail: 'g@example.com' })
    expect((calls[0]!.init!.headers as Record<string, string>).authorization).toBe('Bearer sk_test_x')
    expect(await store.getOrder('77')).toMatchObject({ id: '77', externalId: 'pi_1' })
    expect(decodeURIComponent(calls[1]!.url)).toContain("query=metadata['order_id']:'77'")
  })

  it('refunds with the call\'s idempotency key, so a retried call refunds once', async () => {
    const { fn, calls } = fakeFetch([[/v1\/refunds/, { id: 're_1', amount: 1250, currency: 'eur', status: 'succeeded' }]])
    const refund = await stripeStore({ secretKey: 'sk', fetch: fn }).refund({ id: '77', externalId: 'pi_1', source: 'stripe', status: 'paid', currency: 'EUR', totalMinor: 5000, refundedMinor: 0, items: [] }, 1250, 'Late', { idempotencyKey: 'idem-1' })
    expect(refund).toEqual({ refundId: 're_1', orderId: '77', amountMinor: 1250, currency: 'EUR', status: 'succeeded' })
    const init = calls[0]!.init!
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toBe('idem-1')
    const form = new URLSearchParams(String(init.body))
    expect(form.get('payment_intent')).toBe('pi_1')
    expect(form.get('amount')).toBe('1250')
    expect(form.get('metadata[reason]')).toBe('Late')
  })

  it('says which setting is missing', () => {
    expect(() => commerceStoreFromEnv('stripe', { get: () => undefined })).toThrow('STRIPE_SECRET_KEY')
    expect(() => commerceStoreFromEnv('shopify', { get: (n) => (n === 'SHOPIFY_STORE_DOMAIN' ? 'a.myshopify.com' : undefined) })).toThrow('SHOPIFY_ADMIN_TOKEN')
  })
})

describe('the e-commerce pack connected to a real store', () => {
  const agent = 'commerce-pack-fixture'
  const agentDir = join(process.cwd(), 'agents', agent)
  afterEach(() => {
    vi.unstubAllGlobals()
    rmSync(agentDir, { recursive: true, force: true })
  })
  const ctx = (key?: string): ToolContext => ({ agentName: agent, tenant: 't', env: { get: (n) => (n === 'STRIPE_SECRET_KEY' ? 'sk_test_x' : undefined), require: () => 'x' }, ...(key ? { idempotencyKey: key } : {}) })

  it('looks up and refunds in Stripe, and a call made again returns the refund already made', async () => {
    mkdirSync(agentDir, { recursive: true })
    writeFileSync(join(agentDir, '.loopengine-abilities.json'), JSON.stringify({ '@loopengine-co/agent-shopify-support': { pack: { config: { store: 'stripe' } } } }))
    const { fn, calls } = fakeFetch([
      [/payment_intents\/pi_9/, { id: 'pi_9', amount: 4000, amount_received: 4000, currency: 'usd', status: 'succeeded', latest_charge: { amount_refunded: 0 } }],
      [/v1\/refunds/, { id: 're_9', amount: 1500, currency: 'usd', status: 'succeeded' }],
    ])
    vi.stubGlobal('fetch', fn)
    const found = (await lookupOrder.execute({ orderId: 'pi_9' }, ctx())) as { found: boolean; store: string; order: { remainingRefundable: number } }
    expect(found).toMatchObject({ found: true, store: 'Stripe', order: { remainingRefundable: 40 } })

    const first = await issueRefund.execute({ orderId: 'pi_9', amount: 15, reason: 'Late' }, ctx('idem-9'))
    expect(first).toEqual({ refundId: 're_9', orderId: 'pi_9', amount: 15, currency: 'USD', status: 'succeeded', store: 'Stripe' })
    const again = await issueRefund.execute({ orderId: 'pi_9', amount: 15, reason: 'Late' }, ctx('idem-9'))
    expect(again).toMatchObject({ refundId: 're_9', deduplicated: true })
    expect(calls.filter((c) => /v1\/refunds/.test(c.url))).toHaveLength(1)

    await expect(issueRefund.execute({ orderId: 'pi_9', amount: 41, reason: 'x' }, ctx('idem-10'))).rejects.toThrow("exceeds what's left")
  })

  it('the refund guard checks the order in the store, and denies when it can\'t', async () => {
    mkdirSync(agentDir, { recursive: true })
    writeFileSync(join(agentDir, '.loopengine-abilities.json'), JSON.stringify({ '@loopengine-co/agent-shopify-support': { pack: { config: { store: 'stripe', currency: 'USD', refundAutoLimit: 50 } } } }))
    const guard = (amount: number) => refundGuard.beforeToolCall!({ agent, agentDir, tenant: 't', tool: 'issue_refund', args: { orderId: 'pi_9', amount }, toolUseId: 'x', env: ctx().env })
    vi.stubGlobal('fetch', fakeFetch([[/payment_intents\/pi_9/, { id: 'pi_9', amount: 4000, amount_received: 4000, currency: 'usd', status: 'succeeded', latest_charge: { amount_refunded: 3000 } }]]).fn)
    expect(await guard(5)).toBeUndefined()
    expect(await guard(20)).toEqual({ action: 'deny', reason: "Refund 20.00 USD exceeds what's left to refund, 10.00 USD." })
    vi.stubGlobal('fetch', fakeFetch([[/payment_intents/, { error: { message: 'down' } }, 503]]).fn)
    expect(await guard(5)).toMatchObject({ action: 'deny', reason: expect.stringContaining("couldn't be checked in Stripe") })
  })

  it('stays on the practice store when the setting says so or can\'t be read', async () => {
    const fn = vi.fn()
    vi.stubGlobal('fetch', fn)
    const found = (await lookupOrder.execute({ orderId: '4821' }, ctx())) as { found: boolean; sandbox?: boolean }
    expect(found).toMatchObject({ found: true, sandbox: true })
    expect(fn).not.toHaveBeenCalled()
  })
})
