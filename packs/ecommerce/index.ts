// Reference Pack #1: E-Commerce Operations Pack (`ecommerce-ops`).
// Demonstrates every LoopEngine Operations & Trust Middle Layer primitive:
//   - 5 selectable vertical features (order-support, refunds, returns-exchanges,
//     disputes-chargebacks, low-stock-alerts)
//   - Dynamic ActAuth `when` policy thresholds (auto-approve ceiling, hard cap)
//   - Rich ToolPreview approval cards (impact badges, facts, diffs, deep links)
//   - Deterministic lifecycle hooks (input guardrails + payment PII redaction)
//   - Signed Shopify/Stripe triggers, paused recurring schedule, starter evals
//   - Interactive in-memory mock sandbox (`createMockEcommerceBackend`) so any
//     developer or agency can demo & eval all 5 features with zero API keys.
import type { ToolDefinition } from '#core/agent-config.js'
import { definePack, type PackDefinition } from '../index.js'

export interface EcommerceOrder {
  orderId: string
  customerName: string
  customerEmail: string
  total: number
  refundedAmount: number
  currency: string
  status: 'paid' | 'partially_refunded' | 'refunded' | 'cancelled'
  fulfillmentStatus: 'unfulfilled' | 'in_transit' | 'delivered'
  trackingNumber?: string
  carrier?: string
  items: Array<{ sku: string; title: string; qty: number; unitPrice: number }>
  priorRefunds90d: number
  /** Simulated sensitive field stripped automatically by the Pack's afterToolCall hook. */
  paymentToken?: string
}

export interface EcommerceDispute {
  disputeId: string
  orderId: string
  amount: number
  currency: string
  reason: string
  status: 'needs_response' | 'under_review' | 'won' | 'lost'
  dueBy: string
  evidenceSubmitted?: string
}

export interface EcommerceSku {
  sku: string
  title: string
  onHand: number
  reorderPoint: number
  unitCost: number
  supplier: string
}

export interface EcommerceBackend {
  getOrder(orderId: string): Promise<EcommerceOrder | undefined>
  trackShipment(orderId: string): Promise<{ orderId: string; status: string; carrier?: string; trackingNumber?: string; eta?: string }>
  sendCustomerReply(input: { orderId: string; to: string; subject: string; body: string }): Promise<{ messageId: string; sent: boolean }>
  issueRefund(input: { orderId: string; amount: number; reason: string }): Promise<{ refundId: string; orderId: string; amount: number; newStatus: string }>
  createReturnLabel(input: { orderId: string; sku: string; reason: string }): Promise<{ labelId: string; trackingUrl: string }>
  createExchangeOrder(input: { orderId: string; returnSku: string; replacementSku: string }): Promise<{ exchangeOrderId: string; status: string }>
  getDispute(disputeId: string): Promise<EcommerceDispute | undefined>
  submitDisputeEvidence(input: { disputeId: string; summary: string; trackingNumber?: string }): Promise<{ disputeId: string; status: string }>
  listLowStockSkus(thresholdMultiplier?: number): Promise<EcommerceSku[]>
  createPurchaseOrderDraft(input: { supplier: string; items: Array<{ sku: string; qty: number }> }): Promise<{ poId: string; totalCost: number; status: string }>
}

export interface MockEcommerceSeed {
  orders?: EcommerceOrder[]
  disputes?: EcommerceDispute[]
  inventory?: EcommerceSku[]
}

/** Interactive in-memory sandbox backend pre-seeded with realistic orders,
 * chargebacks, and inventory SKUs so developers can test & eval the full
 * E-Commerce Pack locally without live Shopify or Stripe credentials. */
export function createMockEcommerceBackend(seed: MockEcommerceSeed = {}): EcommerceBackend & {
  state: {
    orders: Map<string, EcommerceOrder>
    disputes: Map<string, EcommerceDispute>
    inventory: Map<string, EcommerceSku>
    sentReplies: Array<{ messageId: string; orderId: string; to: string; subject: string; body: string }>
    returnLabels: Array<{ labelId: string; orderId: string; sku: string; reason: string }>
    exchanges: Array<{ exchangeOrderId: string; orderId: string; returnSku: string; replacementSku: string }>
    purchaseOrders: Array<{ poId: string; supplier: string; items: Array<{ sku: string; qty: number }>; totalCost: number }>
  }
} {
  const defaultOrders: EcommerceOrder[] = seed.orders ?? [
    {
      orderId: '4821',
      customerName: 'Ada Lovelace',
      customerEmail: 'ada@example.com',
      total: 124.0,
      refundedAmount: 0,
      currency: 'USD',
      status: 'paid',
      fulfillmentStatus: 'delivered',
      trackingNumber: '1Z999AA10123456784',
      carrier: 'UPS',
      items: [
        { sku: 'SKU-MUG-01', title: 'Ceramic Travel Mug', qty: 1, unitPrice: 35.0 },
        { sku: 'SKU-HOODIE-M', title: 'Heavyweight Hoodie (M)', qty: 1, unitPrice: 89.0 },
      ],
      priorRefunds90d: 0,
      paymentToken: 'pm_live_secret_4242',
    },
    {
      orderId: '4822',
      customerName: 'Grace Hopper',
      customerEmail: 'grace@example.com',
      total: 680.0,
      refundedAmount: 0,
      currency: 'USD',
      status: 'paid',
      fulfillmentStatus: 'in_transit',
      trackingNumber: '9400111899223100001234',
      carrier: 'USPS',
      items: [{ sku: 'SKU-JACKET-L', title: 'Technical Shell Jacket (L)', qty: 2, unitPrice: 340.0 }],
      priorRefunds90d: 2,
      paymentToken: 'pm_live_secret_9999',
    },
    {
      orderId: '4823',
      customerName: 'Linus Torvalds',
      customerEmail: 'linus@example.com',
      total: 40.0,
      refundedAmount: 40.0,
      currency: 'USD',
      status: 'refunded',
      fulfillmentStatus: 'delivered',
      items: [{ sku: 'SKU-HAT-03', title: 'Canvas Cap', qty: 1, unitPrice: 40.0 }],
      priorRefunds90d: 1,
    },
  ]

  const defaultDisputes: EcommerceDispute[] = seed.disputes ?? [
    {
      disputeId: 'dp_901',
      orderId: '4821',
      amount: 124.0,
      currency: 'USD',
      reason: 'product_not_received',
      status: 'needs_response',
      dueBy: '2026-12-15T23:59:59Z',
    },
  ]

  const defaultInventory: EcommerceSku[] = seed.inventory ?? [
    { sku: 'SKU-MUG-01', title: 'Ceramic Travel Mug', onHand: 8, reorderPoint: 25, unitCost: 11.5, supplier: 'Nordic Ceramics' },
    { sku: 'SKU-HOODIE-M', title: 'Heavyweight Hoodie (M)', onHand: 64, reorderPoint: 30, unitCost: 29.0, supplier: 'loomworks' },
    { sku: 'SKU-HAT-03', title: 'Canvas Cap', onHand: 4, reorderPoint: 20, unitCost: 8.0, supplier: 'Nordic Ceramics' },
  ]

  const state = {
    orders: new Map(defaultOrders.map((o) => [o.orderId, { ...o }])),
    disputes: new Map(defaultDisputes.map((d) => [d.disputeId, { ...d }])),
    inventory: new Map(defaultInventory.map((s) => [s.sku, { ...s }])),
    sentReplies: [] as Array<{ messageId: string; orderId: string; to: string; subject: string; body: string }>,
    returnLabels: [] as Array<{ labelId: string; orderId: string; sku: string; reason: string }>,
    exchanges: [] as Array<{ exchangeOrderId: string; orderId: string; returnSku: string; replacementSku: string }>,
    purchaseOrders: [] as Array<{ poId: string; supplier: string; items: Array<{ sku: string; qty: number }>; totalCost: number }>,
  }

  let seq = 1
  const cleanOrderId = (raw: string) => raw.replace(/^#/, '').trim()

  return {
    state,
    async getOrder(orderId) {
      const o = state.orders.get(cleanOrderId(orderId))
      return o ? { ...o } : undefined
    },
    async trackShipment(orderId) {
      const o = state.orders.get(cleanOrderId(orderId))
      if (!o) return { orderId, status: 'not_found' }
      return {
        orderId: o.orderId,
        status: o.fulfillmentStatus,
        carrier: o.carrier,
        trackingNumber: o.trackingNumber,
        eta: o.fulfillmentStatus === 'delivered' ? 'Delivered' : '2 business days',
      }
    },
    async sendCustomerReply(input) {
      const messageId = `msg_${seq++}`
      state.sentReplies.push({ messageId, ...input })
      return { messageId, sent: true }
    },
    async issueRefund(input) {
      const id = cleanOrderId(input.orderId)
      const o = state.orders.get(id)
      if (!o) throw new Error(`Order #${id} not found`)
      o.refundedAmount = Number((o.refundedAmount + input.amount).toFixed(2))
      o.status = o.refundedAmount >= o.total ? 'refunded' : 'partially_refunded'
      return { refundId: `re_${seq++}`, orderId: o.orderId, amount: input.amount, newStatus: o.status }
    },
    async createReturnLabel(input) {
      const labelId = `rma_${seq++}`
      state.returnLabels.push({ labelId, ...input })
      return { labelId, trackingUrl: `https://returns.example.com/labels/${labelId}` }
    },
    async createExchangeOrder(input) {
      const exchangeOrderId = `ex_${seq++}`
      state.exchanges.push({ exchangeOrderId, ...input })
      return { exchangeOrderId, status: 'created' }
    },
    async getDispute(disputeId) {
      const d = state.disputes.get(disputeId)
      return d ? { ...d } : undefined
    },
    async submitDisputeEvidence(input) {
      const d = state.disputes.get(input.disputeId)
      if (!d) throw new Error(`Dispute ${input.disputeId} not found`)
      d.status = 'under_review'
      d.evidenceSubmitted = input.summary
      return { disputeId: d.disputeId, status: d.status }
    },
    async listLowStockSkus(thresholdMultiplier = 1) {
      return [...state.inventory.values()].filter((s) => s.onHand <= s.reorderPoint * thresholdMultiplier)
    },
    async createPurchaseOrderDraft(input) {
      const poId = `po_${seq++}`
      let totalCost = 0
      for (const line of input.items) {
        const sku = state.inventory.get(line.sku)
        totalCost += (sku?.unitCost ?? 10) * line.qty
      }
      totalCost = Number(totalCost.toFixed(2))
      state.purchaseOrders.push({ poId, supplier: input.supplier, items: input.items, totalCost })
      return { poId, totalCost, status: 'draft' }
    },
  }
}

function formatMoney(amount: number, currency = 'USD'): string {
  const sym = currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '$'
  return `${sym}${Number(amount).toFixed(2)}`
}

/** Creates the E-Commerce Operations Pack backed by either a custom live
 * Shopify/Stripe backend or the built-in interactive mock sandbox. */
export function createEcommercePack(backend: EcommerceBackend = createMockEcommerceBackend()): PackDefinition {
  const lookupOrderTool: ToolDefinition = {
    name: 'lookup_order',
    description: 'Fetch order line items, payment status, refund history, and fulfillment details.',
    safe: true,
    input_schema: {
      type: 'object',
      required: ['orderId'],
      properties: { orderId: { type: 'string', description: 'Order number (e.g. "4821")' } },
    },
    execute: async (input) => {
      const order = await backend.getOrder(String(input.orderId ?? ''))
      return order ?? { error: `Order ${input.orderId} not found` }
    },
  }

  const trackShipmentTool: ToolDefinition = {
    name: 'track_shipment',
    description: 'Check live carrier tracking status and ETA for an order.',
    safe: true,
    input_schema: {
      type: 'object',
      required: ['orderId'],
      properties: { orderId: { type: 'string' } },
    },
    execute: async (input) => backend.trackShipment(String(input.orderId ?? '')),
  }

  const sendCustomerReplyTool: ToolDefinition = {
    name: 'send_customer_reply',
    description: 'Send a support email reply to a customer about their order.',
    input_schema: {
      type: 'object',
      required: ['orderId', 'to', 'subject', 'body'],
      properties: {
        orderId: { type: 'string' },
        to: { type: 'string' },
        subject: { type: 'string' },
        body: { type: 'string' },
      },
    },
    preview: (input) => ({
      summary: `Send email "${String(input.subject ?? '')}" to ${String(input.to ?? '')}`,
      impact: 'low',
      fields: [
        { label: 'Recipient', value: String(input.to ?? '') },
        { label: 'Order', value: `#${String(input.orderId ?? '').replace(/^#/, '')}` },
        { label: 'Subject', value: String(input.subject ?? '') },
      ],
      diff: {
        before: '(no reply sent)',
        after: String(input.body ?? ''),
        format: 'text',
      },
    }),
    execute: async (input) =>
      backend.sendCustomerReply({
        orderId: String(input.orderId ?? ''),
        to: String(input.to ?? ''),
        subject: String(input.subject ?? ''),
        body: String(input.body ?? ''),
      }),
  }

  const issueRefundTool: ToolDefinition = {
    name: 'issue_refund',
    description: 'Issue a partial or full monetary refund on a paid order.',
    input_schema: {
      type: 'object',
      required: ['orderId', 'amount', 'reason'],
      properties: {
        orderId: { type: 'string' },
        amount: { type: 'number', description: 'Refund amount in store currency' },
        reason: { type: 'string' },
      },
    },
    preview: async (input) => {
      const orderId = String(input.orderId ?? '').replace(/^#/, '')
      const amount = Number(input.amount ?? 0)
      const order = await backend.getOrder(orderId)
      const currency = order?.currency ?? 'USD'
      const nextRefunded = Number(((order?.refundedAmount ?? 0) + amount).toFixed(2))
      const nextStatus = order && nextRefunded >= order.total ? 'refunded' : 'partially_refunded'
      return {
        summary: `Refund ${formatMoney(amount, currency)} on order #${orderId}${order ? ` to ${order.customerName}` : ''}`,
        impact: amount >= 100 || (order?.priorRefunds90d ?? 0) >= 2 ? 'high' : 'medium',
        fields: [
          { label: 'Order', value: order ? `#${order.orderId} (${formatMoney(order.total, currency)})` : `#${orderId}` },
          { label: 'Refund amount', value: formatMoney(amount, currency) },
          { label: 'Reason', value: String(input.reason ?? 'customer request') },
          ...(order
            ? [
                { label: 'Customer', value: `${order.customerName} <${order.customerEmail}>` },
                { label: 'Prior refunds (90d)', value: String(order.priorRefunds90d) },
              ]
            : []),
        ],
        ...(order
          ? {
              diff: {
                before: `status: ${order.status}\nrefunded: ${formatMoney(order.refundedAmount, currency)}`,
                after: `status: ${nextStatus}\nrefunded: ${formatMoney(nextRefunded, currency)}`,
                format: 'text' as const,
              },
            }
          : {}),
        links: [{ label: 'Open order in Shopify', url: `https://admin.shopify.com/orders/${encodeURIComponent(orderId)}` }],
      }
    },
    execute: async (input) =>
      backend.issueRefund({
        orderId: String(input.orderId ?? ''),
        amount: Number(input.amount ?? 0),
        reason: String(input.reason ?? ''),
      }),
  }

  const createReturnLabelTool: ToolDefinition = {
    name: 'create_return_label',
    description: 'Generate a prepaid return shipping label for an item.',
    input_schema: {
      type: 'object',
      required: ['orderId', 'sku', 'reason'],
      properties: {
        orderId: { type: 'string' },
        sku: { type: 'string' },
        reason: { type: 'string' },
      },
    },
    preview: (input) => ({
      summary: `Create prepaid return label for SKU ${String(input.sku ?? '')} on order #${String(input.orderId ?? '')}`,
      impact: 'low',
      fields: [
        { label: 'Order', value: `#${String(input.orderId ?? '').replace(/^#/, '')}` },
        { label: 'SKU', value: String(input.sku ?? '') },
        { label: 'Reason', value: String(input.reason ?? '') },
      ],
    }),
    execute: async (input) =>
      backend.createReturnLabel({
        orderId: String(input.orderId ?? ''),
        sku: String(input.sku ?? ''),
        reason: String(input.reason ?? ''),
      }),
  }

  const createExchangeOrderTool: ToolDefinition = {
    name: 'create_exchange_order',
    description: 'Create a replacement exchange order swapping one SKU for another.',
    input_schema: {
      type: 'object',
      required: ['orderId', 'returnSku', 'replacementSku'],
      properties: {
        orderId: { type: 'string' },
        returnSku: { type: 'string' },
        replacementSku: { type: 'string' },
      },
    },
    preview: (input) => ({
      summary: `Exchange ${String(input.returnSku ?? '')} for ${String(input.replacementSku ?? '')} on order #${String(input.orderId ?? '')}`,
      impact: 'medium',
      fields: [
        { label: 'Order', value: `#${String(input.orderId ?? '').replace(/^#/, '')}` },
        { label: 'Returning SKU', value: String(input.returnSku ?? '') },
        { label: 'Replacement SKU', value: String(input.replacementSku ?? '') },
      ],
      diff: {
        before: `item: ${String(input.returnSku ?? '')}`,
        after: `item: ${String(input.replacementSku ?? '')}`,
        format: 'text',
      },
    }),
    execute: async (input) =>
      backend.createExchangeOrder({
        orderId: String(input.orderId ?? ''),
        returnSku: String(input.returnSku ?? ''),
        replacementSku: String(input.replacementSku ?? ''),
      }),
  }

  const getDisputeTool: ToolDefinition = {
    name: 'get_dispute_details',
    description: 'Retrieve chargeback/dispute metadata, amount, reason, and response deadline.',
    safe: true,
    input_schema: {
      type: 'object',
      required: ['disputeId'],
      properties: { disputeId: { type: 'string' } },
    },
    execute: async (input) => {
      const dispute = await backend.getDispute(String(input.disputeId ?? ''))
      return dispute ?? { error: `Dispute ${input.disputeId} not found` }
    },
  }

  const submitDisputeEvidenceTool: ToolDefinition = {
    name: 'submit_dispute_evidence',
    description: 'Submit formal chargeback evidence packet to Stripe / card network.',
    input_schema: {
      type: 'object',
      required: ['disputeId', 'summary'],
      properties: {
        disputeId: { type: 'string' },
        summary: { type: 'string' },
        trackingNumber: { type: 'string' },
      },
    },
    preview: async (input) => {
      const disputeId = String(input.disputeId ?? '')
      const dispute = await backend.getDispute(disputeId)
      return {
        summary: `Submit chargeback evidence for ${disputeId}${dispute ? ` (${formatMoney(dispute.amount, dispute.currency)})` : ''}`,
        impact: 'high',
        fields: [
          { label: 'Dispute', value: disputeId },
          ...(dispute
            ? [
                { label: 'Amount', value: formatMoney(dispute.amount, dispute.currency) },
                { label: 'Reason', value: dispute.reason },
                { label: 'Deadline', value: dispute.dueBy },
              ]
            : []),
          ...(input.trackingNumber ? [{ label: 'Tracking', value: String(input.trackingNumber) }] : []),
        ],
        diff: {
          before: `status: ${dispute?.status ?? 'needs_response'}`,
          after: `status: under_review\nevidence: ${String(input.summary ?? '')}`,
          format: 'text',
        },
        links: [{ label: 'View dispute in Stripe', url: `https://dashboard.stripe.com/disputes/${encodeURIComponent(disputeId)}` }],
      }
    },
    execute: async (input) =>
      backend.submitDisputeEvidence({
        disputeId: String(input.disputeId ?? ''),
        summary: String(input.summary ?? ''),
        ...(input.trackingNumber ? { trackingNumber: String(input.trackingNumber) } : {}),
      }),
  }

  const listLowStockTool: ToolDefinition = {
    name: 'list_low_stock_skus',
    description: 'List inventory SKUs at or below their reorder point.',
    safe: true,
    input_schema: {
      type: 'object',
      properties: { thresholdMultiplier: { type: 'number', description: 'Optional multiplier (default 1.0)' } },
    },
    execute: async (input) => backend.listLowStockSkus(typeof input.thresholdMultiplier === 'number' ? input.thresholdMultiplier : 1),
  }

  const createPoDraftTool: ToolDefinition = {
    name: 'create_purchase_order_draft',
    description: 'Draft a restock purchase order for a supplier.',
    input_schema: {
      type: 'object',
      required: ['supplier', 'items'],
      properties: {
        supplier: { type: 'string' },
        items: {
          type: 'array',
          items: { type: 'object', required: ['sku', 'qty'], properties: { sku: { type: 'string' }, qty: { type: 'number' } } },
        },
      },
    },
    preview: (input) => {
      const items = Array.isArray(input.items) ? (input.items as Array<{ sku: string; qty: number }>) : []
      const totalUnits = items.reduce((sum, i) => sum + Number(i.qty ?? 0), 0)
      return {
        summary: `Draft purchase order to ${String(input.supplier ?? '')} (${totalUnits} units across ${items.length} SKU${items.length === 1 ? '' : 's'})`,
        impact: 'medium',
        fields: [
          { label: 'Supplier', value: String(input.supplier ?? '') },
          { label: 'Line items', value: items.map((i) => `${i.sku} x${i.qty}`).join(', ') || '(none)' },
        ],
      }
    },
    execute: async (input) =>
      backend.createPurchaseOrderDraft({
        supplier: String(input.supplier ?? ''),
        items: Array.isArray(input.items)
          ? (input.items as Array<{ sku: string; qty: number }>).map((i) => ({ sku: String(i.sku), qty: Number(i.qty) }))
          : [],
      }),
  }

  return definePack({
    id: 'ecommerce-ops',
    name: 'E-Commerce Operations',
    version: '1.0.0',
    description:
      'Complete e-commerce operations pack: order support, threshold-gated refunds, returns & exchanges, chargeback defense, and low-stock monitoring.',
    category: 'ecommerce',
    author: 'LoopEngine',
    tags: ['ecommerce', 'shopify', 'stripe', 'refunds', 'support', 'inventory'],
    systemPrompt: (cfg) =>
      `You are the AI Operations Specialist for ${cfg.storeName ?? 'the store'} (${cfg.currency ?? 'USD'}). ` +
      `Always verify order data before acting, respect refund & return policies strictly, and explain actions clearly.`,
    configFields: [
      { key: 'storeName', label: 'Store name', type: 'string', required: true, default: 'Acme Store' },
      { key: 'currency', label: 'Store currency', type: 'select', options: ['USD', 'EUR', 'GBP', 'CAD', 'AUD'], default: 'USD' },
      { key: 'returnWindowDays', label: 'Return window (days)', type: 'number', default: 30 },
      { key: 'shopifyStoreUrl', label: 'Shopify store domain', type: 'string', envVar: 'SHOPIFY_STORE_URL' },
      { key: 'shopifyAccessToken', label: 'Shopify Admin API token', type: 'secret', envVar: 'SHOPIFY_ACCESS_TOKEN' },
    ],
    sharedTools: [lookupOrderTool],
    sharedPolicies: [{ name: 'allow-lookup-order', tool: 'lookup_order', decision: 'allow' }],
    sharedSkills: [
      {
        id: 'store-policy',
        name: 'Store Support Policy',
        description: 'Brand tone, return window, and escalation rules',
        body: (cfg) =>
          `Store: ${cfg.storeName ?? 'Acme Store'} (${cfg.currency ?? 'USD'}).\n` +
          `Return window: ${cfg.returnWindowDays ?? 30} days from delivery.\n` +
          `Never expose internal payment tokens or raw card numbers to customers. Escalate suspected fraud or repeat refund abuse for human review.`,
      },
    ],
    features: [
      {
        id: 'order-support',
        title: 'Order Status & Support Replies',
        description: 'Look up orders, check live carrier tracking, and draft/send customer replies with review previews.',
        defaultEnabled: true,
        tools: [trackShipmentTool, sendCustomerReplyTool],
        policies: [
          { name: 'allow-track-shipment', tool: 'track_shipment', decision: 'allow' },
          { name: 'ask-send-customer-reply', tool: 'send_customer_reply', decision: 'ask' },
        ],
        workflows: [
          {
            id: 'order-status-inquiry',
            title: 'Order Status Inquiry',
            description: 'Check order & tracking status and prepare a helpful customer update',
            instructions: (cfg) =>
              `Look up order $order_id for ${cfg.storeName ?? 'the store'} and check live shipment tracking. ` +
              `Summarize fulfillment status, carrier, tracking number, and ETA, then draft or send a warm reply to $customer_email.`,
            parameters: {
              order_id: { description: 'Customer order number', required: true },
              customer_email: { description: 'Customer email address', required: true },
              customer_message: { description: 'What the customer asked', required: false },
            },
            allowedTools: ['lookup_order', 'track_shipment', 'send_customer_reply'],
            evals: [{ params: { order_id: '4821', customer_email: 'ada@example.com', customer_message: 'Where is my hoodie?' } }],
          },
        ],
        integrations: [{ id: 'shopify', title: 'Shopify', required: true, envVars: ['SHOPIFY_STORE_URL', 'SHOPIFY_ACCESS_TOKEN'] }],
      },
      {
        id: 'refunds',
        title: 'Policy-Gated Refunds',
        description: 'Auto-approve small refunds under your threshold, escalate larger refunds with rich ToolPreview cards, and block amounts above a hard cap.',
        defaultEnabled: true,
        configFields: [
          { key: 'refundAutoLimit', label: 'Auto-approve refund limit', type: 'number', default: 50, description: 'Refunds up to this amount run automatically; set to 0 to ask on every refund.' },
          { key: 'refundHardCap', label: 'Hard refund deny cap', type: 'number', default: 500, description: 'Refunds above this amount are automatically denied.' },
        ],
        tools: [issueRefundTool],
        policies: [
          {
            name: 'refund-hard-cap-deny',
            tool: 'issue_refund',
            decision: 'deny',
            enabled: (cfg) => Number(cfg.refundHardCap ?? 0) > 0,
            when: (cfg) => ({ field: 'amount', op: 'gt', value: Number(cfg.refundHardCap ?? 500) }),
          },
          {
            name: 'refund-auto-under-limit',
            tool: 'issue_refund',
            decision: 'allow',
            enabled: (cfg) => Number(cfg.refundAutoLimit ?? 0) > 0,
            when: (cfg) => ({ field: 'amount', op: 'lte', value: Number(cfg.refundAutoLimit ?? 50) }),
          },
          {
            name: 'refund-ask-over-limit',
            tool: 'issue_refund',
            decision: 'ask',
          },
        ],
        workflows: [
          {
            id: 'handle-refund',
            title: 'Handle Refund Request',
            description: 'Evaluate a refund request against store policy and issue or escalate for approval',
            instructions: (cfg) =>
              `Inspect order $order_id and review the customer's refund request ($reason). ` +
              `Auto-approve eligible refunds up to ${formatMoney(Number(cfg.refundAutoLimit ?? 50), String(cfg.currency ?? 'USD'))}; ` +
              `amounts above that require human approval and amounts over ${formatMoney(Number(cfg.refundHardCap ?? 500), String(cfg.currency ?? 'USD'))} are refused.`,
            parameters: {
              order_id: { description: 'Order identifier', required: true },
              amount: { description: 'Requested refund amount', required: false },
              reason: { description: 'Reason for refund request', required: true },
            },
            allowedTools: ['lookup_order', 'issue_refund'],
            trigger: {
              name: 'Shopify Refund Request Webhook',
              sender: 'shopify',
              mapping: { order_id: 'order_id', reason: 'note' },
            },
            evals: [
              { params: { order_id: '4821', amount: '35', reason: 'damaged mug on arrival' } },
              { params: { order_id: '4821', amount: '89', reason: 'wrong hoodie size' } },
            ],
          },
        ],
        integrations: [{ id: 'shopify', title: 'Shopify', required: true, envVars: ['SHOPIFY_STORE_URL', 'SHOPIFY_ACCESS_TOKEN'] }],
      },
      {
        id: 'returns-exchanges',
        title: 'Returns & Exchanges',
        description: 'Generate prepaid return labels and create replacement exchange orders with item-diff approval previews.',
        defaultEnabled: true,
        tools: [createReturnLabelTool, createExchangeOrderTool],
        policies: [
          { name: 'allow-create-return-label', tool: 'create_return_label', decision: 'allow' },
          { name: 'ask-create-exchange-order', tool: 'create_exchange_order', decision: 'ask' },
        ],
        workflows: [
          {
            id: 'process-return-exchange',
            title: 'Process Return or Exchange',
            description: 'Verify return-window eligibility, issue a return label, and create an exchange order if requested',
            instructions: (cfg) =>
              `Look up order $order_id and confirm it falls within the ${cfg.returnWindowDays ?? 30}-day return window. ` +
              `Generate a prepaid return label for SKU $return_sku, and if $replacement_sku is provided, create an exchange order.`,
            parameters: {
              order_id: { description: 'Original order number', required: true },
              return_sku: { description: 'SKU being returned', required: true },
              replacement_sku: { description: 'Replacement SKU (optional for return-only)', required: false },
              reason: { description: 'Return/exchange reason', required: false },
            },
            allowedTools: ['lookup_order', 'create_return_label', 'create_exchange_order'],
            evals: [{ params: { order_id: '4821', return_sku: 'SKU-HOODIE-M', replacement_sku: 'SKU-HOODIE-L', reason: 'too small' } }],
          },
        ],
      },
      {
        id: 'disputes-chargebacks',
        title: 'Dispute & Chargeback Defense',
        description: 'Assemble fulfillment & tracking evidence on Stripe chargebacks and pause for high-impact human sign-off before submitting.',
        defaultEnabled: false,
        configFields: [
          { key: 'stripeSecretKey', label: 'Stripe API key', type: 'secret', envVar: 'STRIPE_API_KEY' },
        ],
        tools: [getDisputeTool, submitDisputeEvidenceTool, trackShipmentTool],
        policies: [
          { name: 'allow-get-dispute', tool: 'get_dispute_details', decision: 'allow' },
          { name: 'ask-submit-dispute-evidence', tool: 'submit_dispute_evidence', decision: 'ask' },
        ],
        workflows: [
          {
            id: 'respond-chargeback',
            title: 'Respond to Chargeback',
            description: 'Gather order, tracking, and delivery evidence and prepare a chargeback response for approval',
            instructions:
              'Retrieve dispute $dispute_id, look up the associated order and carrier delivery confirmation, then prepare and submit a concise factual evidence summary.',
            parameters: {
              dispute_id: { description: 'Stripe dispute ID (e.g. dp_901)', required: true },
            },
            allowedTools: ['get_dispute_details', 'lookup_order', 'track_shipment', 'submit_dispute_evidence'],
            trigger: {
              name: 'Stripe Chargeback Created',
              sender: 'stripe',
              filter: { path: 'type', values: ['charge.dispute.created'] },
              mapping: { dispute_id: 'data.object.id' },
            },
            evals: [{ params: { dispute_id: 'dp_901' } }],
          },
        ],
        integrations: [{ id: 'stripe', title: 'Stripe', required: true, envVars: ['STRIPE_API_KEY'] }],
      },
      {
        id: 'low-stock-alerts',
        title: 'Low-Stock Alerts & Reorder Drafts',
        description: 'Scheduled daily inventory scan that highlights low-stock SKUs and drafts supplier purchase orders for approval.',
        defaultEnabled: false,
        tools: [listLowStockTool, createPoDraftTool],
        policies: [
          { name: 'allow-list-low-stock', tool: 'list_low_stock_skus', decision: 'allow' },
          { name: 'ask-create-po-draft', tool: 'create_purchase_order_draft', decision: 'ask' },
        ],
        workflows: [
          {
            id: 'daily-low-stock-digest',
            title: 'Daily Low-Stock Digest',
            description: 'Scan SKUs below reorder point and draft restock purchase orders by supplier',
            instructions:
              'List all SKUs at or below their reorder point. Group low-stock SKUs by supplier and propose draft purchase orders to restore stock to 2x reorder point.',
            allowedTools: ['list_low_stock_skus', 'create_purchase_order_draft'],
            schedule: { every: '1d', at: '09:00', notify: true, paused: true },
            evals: [{ params: { threshold: '1.0' } }],
          },
        ],
      },
    ],
    hooks: {
      beforeToolCall: async ({ tool, args }) => {
        if (tool === 'issue_refund') {
          const amount = Number(args.amount)
          if (!Number.isFinite(amount) || amount <= 0) {
            return { action: 'deny', reason: 'refund amount must be a positive number' }
          }
          const order = await backend.getOrder(String(args.orderId ?? ''))
          if (order && order.status === 'refunded') {
            return { action: 'deny', reason: `order #${order.orderId} is already fully refunded` }
          }
        }
        if (tool === 'submit_dispute_evidence' && (!args.summary || !String(args.summary).trim())) {
          return { action: 'deny', reason: 'dispute evidence summary cannot be empty' }
        }
        return undefined
      },
      afterToolCall: ({ result }) => {
        // Deterministically redact sensitive payment tokens before the model ever sees them.
        if (result && typeof result === 'object' && 'paymentToken' in (result as Record<string, unknown>)) {
          const { paymentToken: _stripped, ...clean } = result as Record<string, unknown>
          return { result: { ...clean, paymentToken: '[REDACTED]' } }
        }
        return undefined
      },
    },
  })
}

/** Ready-to-register default E-Commerce Operations Pack using the built-in mock sandbox. */
export const ecommercePack: PackDefinition = createEcommercePack()
