// Callbacks for workflow runs started over the API: a run started with
// "callback_url" has its record posted there when it finishes, fails, or
// stops for an approval or a question (core/workflow-runs.ts calls
// deliverRunCallback for each of those). A run.awaiting_approval carries
// what it waits on: each approval's tool, arguments and reason, or the
// question, with where to send the answer.
//
// A run started with "decisions": "callback" sends its approvals and
// questions only here, never to the agent's messaging app, and also
// reports run.started, so the receiving app can show the case at once.
//
// Each POST carries
//   X-LoopEngine-Event: run.started | run.done | run.failed | run.awaiting_approval | workflow.ready_to_improve
// (run.started only for a run whose decisions come here, see below;
// workflow.ready_to_improve once its workflow has enough feedback to
// improve, to each address its runs used since its version)
//   X-LoopEngine-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">
// signed with the workspace's callback secret: LOOPENGINE_CALLBACK_SECRET,
// or one made once and kept in the scheduler's folder
// (GET /runs/callback-secret shows it). A receiver checks the signature
// and that t is recent.
//
// Only https URLs on public addresses are accepted, so a run can't be
// pointed at the workspace's own network. LOOPENGINE_ALLOW_LOCAL_CALLBACKS=1
// also allows http and local addresses, for development.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { isIP } from 'node:net'
import path from 'node:path'
import type { ToolPreview } from './agent-config.js'

export class CallbackUrlError extends Error {}

/** A run's events, and a workflow's own: workflow.ready_to_improve, when
 * there's enough feedback since its version to improve it
 * (web/workflow-nudge.ts), sent to the addresses its runs used. */
export type RunCallbackEvent = 'run.started' | 'run.done' | 'run.failed' | 'run.awaiting_approval' | 'workflow.ready_to_improve'

/** Where a run's approvals and questions go besides the Inbox: "callback",
 * only to its callback_url (the app answers them through the API);
 * "inbox", only the Inbox. Left out: the agent's messaging app. */
export type RunDecisionsTo = 'callback' | 'inbox'

/** Which of a run's moments its callback_url is told about: when it
 * starts, stops for an approval or question, and finishes or fails. */
export type RunAppEvent = 'started' | 'decisions' | 'finished'
export const RUN_APP_EVENTS: readonly RunAppEvent[] = ['started', 'decisions', 'finished']

/** Whether a run's callback is told about `event`. Without app_events:
 * every decision, finish and failure, and its start only when the app
 * answers its decisions. The app that answers decisions always gets them. */
export function appGets(run: { app_events?: RunAppEvent[]; decisions_to?: RunDecisionsTo }, event: RunAppEvent): boolean {
  if (event === 'decisions' && run.decisions_to === 'callback') return true
  if (run.app_events) return run.app_events.includes(event)
  return event === 'started' ? run.decisions_to === 'callback' : true
}

function allowLocal(): boolean {
  return process.env.LOOPENGINE_ALLOW_LOCAL_CALLBACKS === '1'
}

/** Whether an IP address is private, loopback, link-local or otherwise
 * not on the public internet. */
export function isPrivateAddress(address: string): boolean {
  const ip = address.toLowerCase().replace(/^\[|\]$/g, '')
  let v4 = ip.startsWith('::ffff:') ? ip.slice(7) : ip
  // Node's WHATWG URL normalizes IPv4-mapped IPv6 like [::ffff:127.0.0.1]
  // to "[::ffff:7f00:1]" (two 16-bit hex groups). Decode that to dotted-quad
  // IPv4 so loopback/link-local/RFC1918 checks catch it too.
  if (ip.startsWith('::ffff:') && isIP(v4) !== 4) {
    const hex = v4.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/)
    if (hex) {
      const hi = parseInt(hex[1], 16)
      const lo = parseInt(hex[2], 16)
      v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`
    }
  }
  if (isIP(v4) === 4) {
    const [a, b] = v4.split('.').map(Number) as [number, number]
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224
  }
  if (isIP(ip) === 6) {
    return ip === '::' || ip === '::1' || ip.startsWith('::ffff:') || /^f[cd]/.test(ip) || /^fe[89ab]/.test(ip) || ip.startsWith('ff')
  }
  return false
}

/** Checks a callback URL as given; returns it normalised. Throws
 * CallbackUrlError saying what's wrong. */
export function checkCallbackUrl(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) throw new CallbackUrlError('callback_url must be a URL, e.g. "https://example.com/hooks/loopengine"')
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw new CallbackUrlError(`callback_url "${raw}" isn't a URL`)
  }
  const host = url.hostname.toLowerCase()
  const local = host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local') || isPrivateAddress(host)
  if (url.protocol !== 'https:' && !(allowLocal() && url.protocol === 'http:')) throw new CallbackUrlError('callback_url must use https')
  if (local && !allowLocal()) throw new CallbackUrlError('callback_url must be a public address, not a local or private one')
  if (url.username || url.password) throw new CallbackUrlError('callback_url must not carry a username or password; check the signature instead')
  return url.toString()
}

/** The workspace's callback secret: LOOPENGINE_CALLBACK_SECRET, or one
 * made once and kept in the scheduler's folder. */
export function callbackSecret(): string {
  if (process.env.LOOPENGINE_CALLBACK_SECRET) return process.env.LOOPENGINE_CALLBACK_SECRET
  const dir = process.env.LOOPENGINE_SCHEDULER_DIR || path.join(process.cwd(), '.scheduler')
  const file = path.join(dir, 'callback-secret')
  if (existsSync(file)) return readFileSync(file, 'utf8').trim()
  mkdirSync(dir, { recursive: true })
  const secret = randomBytes(32).toString('hex')
  writeFileSync(file, secret + '\n', { mode: 0o600 })
  return secret
}

/** The signature header for a body sent at `timestamp` (unix seconds). */
export function signCallback(body: string, timestamp: number, secret = callbackSecret()): string {
  return `t=${timestamp},v1=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`
}

export interface CallbackDelivery {
  event: RunCallbackEvent
  delivered: boolean
  attempts: number
  status_code?: number
  error?: string
  at: string
  /** How long its last attempt took, in ms. */
  duration_ms?: number
}

export interface DeliverOptions {
  /** Waits between attempts, in ms; its length + 1 is the attempts made. */
  backoffMs?: number[]
  timeoutMs?: number
  fetch?: typeof fetch
}

/** Posts `payload` to `url` for `event`, retrying a failed attempt (an
 * error, or a status other than 2xx) after each wait in backoffMs. The
 * host is looked up first, and a private address is refused (unless
 * local callbacks are allowed), so a public name can't lead inward. */
export async function deliverCallback(url: string, event: RunCallbackEvent, payload: unknown, options: DeliverOptions = {}): Promise<CallbackDelivery> {
  const backoff = options.backoffMs ?? [2_000, 10_000, 30_000]
  const doFetch = options.fetch ?? fetch
  const body = JSON.stringify(payload)
  let last: CallbackDelivery = { event, delivered: false, attempts: 0, at: new Date().toISOString() }
  for (let attempt = 0; attempt <= backoff.length; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, backoff[attempt - 1]))
    const at = new Date().toISOString()
    const started = Date.now()
    try {
      if (!allowLocal()) {
        const addresses = await lookup(new URL(url).hostname, { all: true })
        if (addresses.some((a) => isPrivateAddress(a.address))) {
          return { event, delivered: false, attempts: attempt + 1, error: 'The callback address leads to a private network.', at }
        }
      }
      const timestamp = Math.floor(Date.now() / 1000)
      const response = await doFetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-loopengine-event': event, 'x-loopengine-signature': signCallback(body, timestamp), 'user-agent': 'LoopEngine-Callback/1' },
        body,
        signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
        redirect: 'manual',
      })
      last = { event, delivered: response.ok, attempts: attempt + 1, status_code: response.status, at, duration_ms: Date.now() - started, ...(response.ok ? {} : { error: `It answered ${response.status}.` }) }
      if (response.ok) return last
    } catch (err) {
      last = { event, delivered: false, attempts: attempt + 1, error: err instanceof Error ? err.message : String(err), at, duration_ms: Date.now() - started }
    }
  }
  return last
}

/** An approval or question a run waits on, as its callback shows it. */
export interface CallbackPending {
  pendingId: string
  kind: 'approval' | 'question'
  tool: string
  args: Record<string, unknown>
  reason: string
  /** Optional rich approval preview from ToolDefinition.preview(). */
  preview?: ToolPreview
  /** For a question: what it asks, and the choices it offers, if any. */
  question?: string
  options?: string[]
  /** Where to send the decision: POST { decision, editedArgs? } to
   * resolvePath, or { answer } to answerPath. */
  resolvePath?: string
  answerPath?: string
}

/** What a run's callback carries: the event and the run's record, without
 * its session id, its first message or past callback deliveries; and for
 * run.awaiting_approval, what it waits on. */
export function runCallbackPayload(event: RunCallbackEvent, run: object, pending?: CallbackPending[]): { event: RunCallbackEvent; run: Record<string, unknown>; pending?: CallbackPending[] } {
  const { session_id: _session, message: _message, callbacks: _callbacks, ...rest } = run as Record<string, unknown>
  return { event, run: rest, ...(pending ? { pending } : {}) }
}

export interface VerifyWebhookOptions {
  /** Maximum age in seconds for timestamped `t=<unix>,v1=<hex>` run callback
   * signatures (default 300s). Set to `0` to disable timestamp age checking. */
  toleranceSeconds?: number
  /** Override current epoch seconds (useful for deterministic unit tests). */
  nowSeconds?: number
}

/** Verifies an HMAC-SHA256 webhook/callback signature from LoopEngine using
 * constant-time comparison. Supports both wire formats automatically:
 * - Run callbacks (`X-LoopEngine-Signature`): `t=<unix>,v1=<hex>` over `"<t>.<rawBody>"`
 * - Notifier webhooks (`X-Actauth-Signature`, `X-Askuser-Signature`,
 *   `X-Lifecycle-Signature`): `sha256=<hex>` (or bare `<hex>`) over `<rawBody>` */
export function verifyLoopEngineWebhook(
  rawBody: string | Buffer,
  signatureHeader: string | undefined,
  secret: string,
  options: VerifyWebhookOptions = {},
): boolean {
  if (!signatureHeader || !secret) return false
  const header = signatureHeader.trim()
  const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody

  // Format 1: timestamped Stripe-style `t=<unix>,v1=<hex>` (core/run-callbacks.ts)
  if (header.includes('v1=')) {
    const parts: Record<string, string> = {}
    for (const piece of header.split(',')) {
      const idx = piece.indexOf('=')
      if (idx > 0) parts[piece.slice(0, idx).trim()] = piece.slice(idx + 1).trim()
    }
    const tsStr = parts.t
    const sig = parts.v1
    if (!tsStr || !sig || !/^\d+$/.test(tsStr)) return false
    const tolerance = options.toleranceSeconds ?? 300
    if (tolerance > 0) {
      const now = options.nowSeconds ?? Math.floor(Date.now() / 1000)
      if (Math.abs(now - Number(tsStr)) > tolerance) return false
    }
    const expected = createHmac('sha256', secret).update(`${tsStr}.${bodyStr}`).digest('hex')
    const a = Buffer.from(expected, 'utf8')
    const b = Buffer.from(sig, 'utf8')
    return a.length === b.length && timingSafeEqual(a, b)
  }

  // Format 2: `sha256=<hex>` or bare `<hex>` (core/http-notify-triggers/webhook.ts)
  const expected = createHmac('sha256', secret).update(rawBody).digest('hex')
  const provided = header.startsWith('sha256=') ? header.slice('sha256='.length) : header
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(provided.trim(), 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}
