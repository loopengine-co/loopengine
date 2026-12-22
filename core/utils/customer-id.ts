// A customer ID: who a run is for, when a caller says (customer_id on the
// API). Opaque to LoopEngine: whatever id the caller's own system uses for
// the person (an email, a Shopify customer id, a user id). It's kept on
// runs, approvals, audit events and each tool call that ran, so guards can
// limit what one customer gets and anyone can look up what was done for
// them. LoopEngine keeps no customer records of its own.

export const MAX_CUSTOMER_ID_LENGTH = 200

export class CustomerIdError extends Error {}

/** The customer ID a caller gave, trimmed; undefined when none was given.
 * Throws CustomerIdError for one that isn't a short line of text. */
export function normalizeCustomerId(raw: unknown): string | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined
  if (typeof raw !== 'string') throw new CustomerIdError('customer_id must be a string')
  const id = raw.trim()
  if (!id) return undefined
  if (id.length > MAX_CUSTOMER_ID_LENGTH) throw new CustomerIdError(`customer_id is longer than ${MAX_CUSTOMER_ID_LENGTH} characters`)
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(id)) throw new CustomerIdError('customer_id has control characters')
  return id
}
