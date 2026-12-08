import type { AgentHooks } from 'loopengine'

const SECRET_TOKEN_RE = /\b(pm_live_[A-Za-z0-9_]+|shpat_[A-Za-z0-9_]+|sk_live_[A-Za-z0-9_]+)\b/g

function redactSecrets(value: unknown): unknown {
  if (typeof value === 'string') return value.replace(SECRET_TOKEN_RE, '[REDACTED]')
  if (Array.isArray(value)) return value.map((item) => redactSecrets(item))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) {
      out[k] = k.toLowerCase().includes('token') || k.toLowerCase().includes('secret') ? '[REDACTED]' : redactSecrets(v)
    }
    return out
  }
  return value
}

/** Deterministic payment-token redactor: strips payment method tokens and
 * token- or secret-named fields from every tool result before the model sees
 * them. It does not hide customer names or emails: the agent needs those to
 * reply to the customer. */
export const piiRedactor: AgentHooks = {
  afterToolCall: ({ result }) => ({ result: redactSecrets(result) }),
}
