import type { AgentHooks } from 'loopengine'

// Card numbers: 13 to 19 digits, spaces or dashes allowed between them,
// kept only when they pass the Luhn check (so order numbers stay).
const CARD_RE = /\b(?:\d[ -]?){12,18}\d\b/g
const SECRET_RE = /\b(pm_live_[A-Za-z0-9_]+|shpat_[A-Za-z0-9_]+|sk_live_[A-Za-z0-9_]+|rk_live_[A-Za-z0-9_]+)\b/g
// A reply saying a refund already happened.
const REFUND_DONE_RE = /\b(?:i|we)(?:'|’)?(?:ve| have| just)?\s+(?:issued|processed|sent|completed|made|refunded)\b(?:[^.!?]*\brefund)?|\byour refund (?:has been|was|is now|is) (?:issued|processed|sent|completed|on its way)\b|\b(?:refund|refunded) (?:has been|was) (?:issued|processed|sent|completed)\b/i
const MENTIONS_REFUND_RE = /\brefund/i

function luhn(digits: string): boolean {
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i])
    if (i % 2 === 1) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
  }
  return sum % 10 === 0
}

function withoutCards(text: string): string {
  return text.replace(CARD_RE, (match) => {
    const digits = match.replace(/[ -]/g, '')
    return digits.length >= 13 && digits.length <= 19 && luhn(digits) ? '[card number removed]' : match
  })
}

/** Checks each reply before the customer reads it: card numbers and
 * payment secrets are removed, and a reply saying a refund was made is
 * held back unless issue_refund actually ran in this turn (a refund still
 * waiting for approval isn't made yet). */
export const replyGuard: AgentHooks = {
  beforeReply: ({ text, toolCalls }) => {
    const refunded = toolCalls.some((c) => c.tool === 'issue_refund' && c.status === 'Approved.')
    if (MENTIONS_REFUND_RE.test(text) && REFUND_DONE_RE.test(text) && !refunded) {
      const waiting = toolCalls.some((c) => c.tool === 'issue_refund')
      return {
        action: 'block',
        reason: 'The reply says a refund was made, but no refund ran in this turn',
        text: waiting
          ? 'Your refund request is with our team for a final check. You will get a confirmation as soon as it is done.'
          : 'I have passed your refund request to our team. You will get a confirmation once it has been processed.',
      }
    }
    const clean = withoutCards(text).replace(SECRET_RE, '[removed]')
    return clean === text ? undefined : { action: 'rewrite', text: clean, reason: 'Removed a card number or payment secret from the reply' }
  },
}
