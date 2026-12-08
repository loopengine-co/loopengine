import type { ToolDefinition } from 'loopengine'

export const sendCustomerReply: ToolDefinition = {
  name: 'send_customer_reply',
  description: 'Send an email or support message reply to a customer. SANDBOX: nothing is sent; the reply is only recorded.',
  safe: false,
  input_schema: {
    type: 'object',
    required: ['to', 'subject', 'body'],
    properties: {
      to: { type: 'string', description: 'Customer email address' },
      subject: { type: 'string', description: 'Email subject line' },
      body: { type: 'string', description: 'Plain-text reply body' },
    },
  },
  preview: (input) => ({
    summary: `[Sandbox] Email to ${String(input.to ?? '')}: "${String(input.subject ?? '')}"`,
    impact: 'medium',
    fields: [
      { label: 'Recipient', value: String(input.to ?? '') },
      { label: 'Subject', value: String(input.subject ?? '') },
      { label: 'Preview', value: String(input.body ?? '').slice(0, 140) },
    ],
  }),
  execute: async (input) => ({
    sent: false,
    sandbox: true,
    note: 'Sandbox: this reply was not sent to anyone.',
    messageId: `msg_${Date.now()}`,
    to: String(input.to ?? ''),
    subject: String(input.subject ?? ''),
  }),
}
