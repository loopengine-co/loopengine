import type { ToolDefinition } from 'loopengine'

export const createReturnLabel: ToolDefinition = {
  name: 'create_return_label',
  description: 'Generate a prepaid carrier return shipping label for an order item. SANDBOX: makes a practice label, not a real one.',
  safe: false,
  input_schema: {
    type: 'object',
    required: ['orderId', 'sku'],
    properties: {
      orderId: { type: 'string', description: 'Order identifier, e.g. 4821' },
      sku: { type: 'string', description: 'SKU being returned' },
      reason: { type: 'string', description: 'Optional return reason' },
    },
  },
  preview: (input) => ({
    summary: `[Sandbox] Return label for order #${String(input.orderId ?? '')} (${String(input.sku ?? '')})`,
    impact: 'low',
    fields: [
      { label: 'Order', value: `#${String(input.orderId ?? '')}` },
      { label: 'SKU', value: String(input.sku ?? '') },
      ...(input.reason ? [{ label: 'Reason', value: String(input.reason) }] : []),
    ],
  }),
  execute: async (input) => ({
    sandbox: true,
    note: 'Sandbox: a practice label, not bought from a carrier.',
    labelId: `lbl_${String(input.orderId ?? '')}_${String(input.sku ?? '')}`,
    carrier: 'UPS',
    trackingNumber: `1ZRET${String(input.orderId ?? '0000')}`,
    orderId: String(input.orderId ?? ''),
    sku: String(input.sku ?? ''),
  }),
}
