// Unified, zero-dependency TypeScript/JavaScript SDK client for LoopEngine's
// Operations & Trust HTTP API — consumed identically by Cloud Console,
// third-party SaaS apps, internal ops dashboards, Slack/Telegram bridges, and
// CLI scripts. Works in Node 18+, browsers, edge runtimes, and tests (via
// injectable `fetch`).
import { createHmac, timingSafeEqual } from 'node:crypto'
import type { Condition, Decision } from 'actauth'
import type { ToolPreview } from '#core/agent-config.js'
import type { LoopEvent } from '#core/loop-events.js'
import type { Message } from '#core/run-agent.js'
import type { MessageResult, RequestOptions } from '#core/client.js'
import type { WorkflowRun } from '#core/workflow-runs.js'
import type { InboxCase, InboxItem } from './inbox-admin.js'
import type { ActauthConfigView } from './actauth-admin.js'
import type { PackSummary } from '#packs/index.js'
import type {
  InstalledPackRecord,
  PackInstallOptions,
  PackInstallPlan,
  PackInstallResult,
  PackUninstallOptions,
  PackUninstallResult,
} from '#packs/admin.js'

export class LoopEngineApiError extends Error {
  readonly status: number
  readonly body: unknown

  constructor(status: number, message: string, body?: unknown) {
    super(message)
    this.name = 'LoopEngineApiError'
    this.status = status
    this.body = body
  }
}

export interface LoopEngineClientOptions {
  /** Base URL of the LoopEngine server or embedded mount prefix
   * (e.g. "https://ops.example.com" or "http://localhost:3000/api/loopengine"). */
  baseUrl: string
  /** Bearer API key sent in `Authorization: Bearer <apiKey>`. */
  apiKey?: string
  /** Optional HTTP Basic Auth credentials ("user:pass") for self-hosted admin auth. */
  adminAuth?: string
  /** Optional default tenant header (`x-tenant-id`). */
  tenant?: string
  /** Additional headers merged onto every request. */
  headers?: Record<string, string>
  /** Custom fetch implementation (defaults to globalThis.fetch). */
  fetch?: typeof globalThis.fetch
}

export interface PendingDurableItemView {
  pendingId: string
  kind: 'approval' | 'question'
  tool: string
  args: Record<string, unknown>
  reason: string
  sessionId: string
  tenant: string
  createdAt?: string
  preview?: ToolPreview
}

export interface ResolvePendingApprovalInput {
  decision: 'approve' | 'deny'
  editedArgs?: Record<string, unknown>
  reason?: string
  by?: string
}

export interface RunWorkflowInput {
  params?: Record<string, unknown>
  /** Wait synchronously for run completion instead of returning 202 `{ runId }`. */
  wait?: boolean
  /** Run in test mode (every mutating call asks in Inbox). */
  test?: boolean
  callback_url?: string
  decisions?: 'inbox' | 'chat' | 'callback' | 'both'
  chat_notice?: string
  result_to_chat?: boolean
  source?: 'api' | 'console'
}

export interface SubmitFeedbackInput {
  verdict?: 'good' | 'bad'
  final?: string
  note?: string
  remember?: boolean
  source?: 'api' | 'console' | 'email' | 'slack' | 'telegram' | 'lark'
  by?: string
}

export interface InboxListQuery {
  view?: 'all' | 'needs' | 'completed' | 'failed' | 'archived'
  agent?: string
  workflow?: string
  q?: string
}

export interface AuditEventsQuery {
  agent?: string
  kind?: string
  before?: string
  since?: string
  until?: string
  limit?: number
}

export interface AuditCasesQuery {
  q?: string
  agent?: string
  workflow?: string
  status?: 'running' | 'awaiting_approval' | 'done' | 'error'
  by?: string
  since?: string
  until?: string
  before?: string
  flag?: 'overruled' | 'bad' | 'asked'
}

export interface PackInstallRequest extends PackInstallOptions {
  packId: string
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

function encodeQuery(params?: Record<string, string | number | boolean | undefined>): string {
  if (!params) return ''
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') sp.set(k, String(v))
  }
  const qs = sp.toString()
  return qs ? `?${qs}` : ''
}

function parseSseFrame(frame: string): LoopEvent | undefined {
  let dataLine = ''
  for (const line of frame.split('\n')) {
    if (line.startsWith('data: ')) dataLine = line.slice('data: '.length)
  }
  if (!dataLine) return undefined
  try {
    return JSON.parse(dataLine) as LoopEvent
  } catch {
    return undefined
  }
}

function base64Encode(text: string): string {
  return typeof Buffer !== 'undefined' ? Buffer.from(text, 'utf8').toString('base64') : btoa(text)
}

/** Creates a typed, unified LoopEngine Operations & Trust API client. */
export function createLoopEngineClient(options: LoopEngineClientOptions) {
  const baseUrl = options.baseUrl.replace(/\/+$/, '')
  const fetchImpl = options.fetch ?? globalThis.fetch

  const defaultHeaders: Record<string, string> = {
    ...(options.apiKey ? { authorization: `Bearer ${options.apiKey}` } : {}),
    ...(!options.apiKey && options.adminAuth ? { authorization: `Basic ${base64Encode(options.adminAuth)}` } : {}),
    ...(options.tenant ? { 'x-tenant-id': options.tenant } : {}),
    ...options.headers,
  }

  async function requestJson<T>(
    method: string,
    path: string,
    body?: unknown,
    extra: { headers?: Record<string, string>; signal?: AbortSignal } = {},
  ): Promise<T> {
    const headers: Record<string, string> = {
      accept: 'application/json',
      ...defaultHeaders,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...extra.headers,
    }
    const res = await fetchImpl(`${baseUrl}${path}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: extra.signal,
    })
    const text = await res.text()
    let parsed: unknown = undefined
    if (text) {
      try {
        parsed = JSON.parse(text)
      } catch {
        parsed = { raw: text }
      }
    }
    if (!res.ok) {
      const errMsg =
        parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error?: unknown }).error === 'string'
          ? (parsed as { error: string }).error
          : `HTTP ${res.status}`
      throw new LoopEngineApiError(res.status, errMsg, parsed)
    }
    return parsed as T
  }

  async function* streamEvents(
    path: string,
    body: unknown,
    extra: { headers?: Record<string, string>; signal?: AbortSignal } = {},
  ): AsyncGenerator<LoopEvent, void, void> {
    const res = await fetchImpl(`${baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'text/event-stream',
        ...defaultHeaders,
        ...extra.headers,
      },
      body: JSON.stringify(body),
      signal: extra.signal,
    })
    const contentType = res.headers.get('content-type') ?? ''
    if (!contentType.includes('text/event-stream')) {
      const errBody = (await res.json().catch(() => ({ error: `HTTP ${res.status}` }))) as { error?: string }
      yield { type: 'error', error: errBody.error ?? `HTTP ${res.status}` }
      return
    }
    if (!res.body) return
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let idx: number
      while ((idx = buffer.indexOf('\n\n')) !== -1) {
        const frame = buffer.slice(0, idx)
        buffer = buffer.slice(idx + 2)
        const event = parseSseFrame(frame)
        if (event) yield event
      }
    }
  }

  const enc = encodeURIComponent

  return {
    baseUrl,
    requestJson,
    verifyCallback: verifyLoopEngineWebhook,

    agents: {
      list: () => requestJson<{ agents: Array<{ name: string; displayName?: string; [key: string]: unknown }> }>('GET', '/agents'),
      getConfig: (agent: string) => requestJson<Record<string, unknown>>('GET', `/agents/${enc(agent)}/config`),
      sendMessage: (agent: string, message: string, opts: RequestOptions = {}) =>
        requestJson<MessageResult>(
          'POST',
          `/agents/${enc(agent)}/messages`,
          { message, ...(opts.sessionId ? { sessionId: opts.sessionId } : {}), ...opts.body },
          { headers: opts.headers, signal: opts.signal },
        ),
      streamMessage: (agent: string, message: string, opts: RequestOptions = {}) =>
        streamEvents(
          `/agents/${enc(agent)}/messages/stream`,
          { message, ...(opts.sessionId ? { sessionId: opts.sessionId } : {}), ...opts.body },
          { headers: opts.headers, signal: opts.signal },
        ),
      getSession: (agent: string, sessionId: string) =>
        requestJson<{ sessionId: string; history: Message[] }>('GET', `/agents/${enc(agent)}/sessions/${enc(sessionId)}`),
      listPending: (agent: string) =>
        requestJson<{ pending: PendingDurableItemView[] }>('GET', `/agents/${enc(agent)}/pending`),
    },

    workflows: {
      list: (agent: string) => requestJson<{ workflows: Array<Record<string, unknown>> }>('GET', `/agents/${enc(agent)}/workflows`),
      run: (agent: string, workflowId: string, input: RunWorkflowInput = {}) =>
        requestJson<{ runId?: string; run?: WorkflowRun; [key: string]: unknown }>(
          'POST',
          `/agents/${enc(agent)}/workflows/${enc(workflowId)}/run`,
          input,
        ),
      listRuns: (agent: string, workflowId: string, query?: { days?: number; status?: string; version?: string; offset?: number }) =>
        requestJson<{ runs: WorkflowRun[]; total?: number }>('GET', `/agents/${enc(agent)}/workflows/${enc(workflowId)}/runs${encodeQuery(query)}`),
      getRun: (agent: string, runId: string) => requestJson<WorkflowRun>('GET', `/agents/${enc(agent)}/runs/${enc(runId)}`),
      getRunTrace: (agent: string, runId: string) => requestJson<Record<string, unknown>>('GET', `/agents/${enc(agent)}/runs/${enc(runId)}/trace`),
      submitFeedback: (agent: string, runId: string, feedback: SubmitFeedbackInput) =>
        requestJson<WorkflowRun>('POST', `/agents/${enc(agent)}/runs/${enc(runId)}/feedback`, feedback),
    },

    approvals: {
      listLive: (agent: string, sessionId?: string) =>
        requestJson<{ approvals: Array<Record<string, unknown>> }>(
          'GET',
          sessionId ? `/agents/${enc(agent)}/sessions/${enc(sessionId)}/approvals` : `/agents/${enc(agent)}/approvals`,
        ),
      approveLive: (id: string) => requestJson<MessageResult>('POST', `/approvals/${enc(id)}/approve`),
      denyLive: (id: string) => requestJson<MessageResult>('POST', `/approvals/${enc(id)}/deny`),
      resolve: (pendingId: string, input: ResolvePendingApprovalInput) =>
        requestJson<Record<string, unknown>>('POST', `/pending-approvals/${enc(pendingId)}/resolve`, input),
      answerLiveQuestion: (id: string, answer: string) =>
        requestJson<MessageResult>('POST', `/questions/${enc(id)}/answer`, { answer }),
      answerPendingQuestion: (pendingId: string, answer: string, by?: string) =>
        requestJson<Record<string, unknown>>('POST', `/pending-questions/${enc(pendingId)}/answer`, { answer, ...(by ? { by } : {}) }),
    },

    inbox: {
      list: (query?: InboxListQuery) =>
        requestJson<{ items: InboxItem[]; open: number }>('GET', `/inbox/items${encodeQuery(query as Record<string, string | undefined>)}`),
      count: () => requestJson<{ open: number }>('GET', '/inbox/count'),
      getCase: (caseId: string) => requestJson<InboxCase>('GET', `/inbox/cases/${enc(caseId)}`),
      submitCaseFeedback: (caseId: string, feedback: SubmitFeedbackInput) =>
        requestJson<Record<string, unknown>>('POST', `/inbox/cases/${enc(caseId)}/feedback`, feedback),
      archiveCase: (caseId: string) => requestJson<{ ok: boolean }>('POST', `/inbox/cases/${enc(caseId)}/archive`),
      unarchiveCase: (caseId: string) => requestJson<{ ok: boolean }>('DELETE', `/inbox/cases/${enc(caseId)}/archive`),
    },

    policies: {
      get: (agent: string) => requestJson<ActauthConfigView>('GET', `/agents/${enc(agent)}/actauth`),
      setDefaultDecision: (agent: string, decision: 'allow' | 'ask' | 'deny') =>
        requestJson<ActauthConfigView>('PUT', `/agents/${enc(agent)}/actauth/default-decision`, { decision }),
      addRule: (agent: string, rule: { name: string; scope: string; tool: string; decision: Decision; when?: Condition }) =>
        requestJson<ActauthConfigView>('POST', `/agents/${enc(agent)}/actauth/rules`, rule),
      updateRule: (agent: string, ruleName: string, updates: { scope: string; tool: string; decision: Decision; when?: Condition | null }) =>
        requestJson<ActauthConfigView>('PUT', `/agents/${enc(agent)}/actauth/rules/${enc(ruleName)}`, updates),
      removeRule: (agent: string, ruleName: string) =>
        requestJson<ActauthConfigView>('DELETE', `/agents/${enc(agent)}/actauth/rules/${enc(ruleName)}`),
    },

    packs: {
      listCatalog: () => requestJson<{ packs: PackSummary[] }>('GET', '/packs'),
      getCatalog: (packId: string) => requestJson<{ pack: PackSummary }>('GET', `/packs/${enc(packId)}`),
      listInstalled: (agent: string) => requestJson<{ agent: string; packs: InstalledPackRecord[] }>('GET', `/agents/${enc(agent)}/packs`),
      planInstall: (agent: string, body: PackInstallRequest) =>
        requestJson<{ plan: PackInstallPlan }>('POST', `/agents/${enc(agent)}/packs/plan`, body),
      install: (agent: string, body: PackInstallRequest) =>
        requestJson<PackInstallResult>('POST', `/agents/${enc(agent)}/packs/install`, body),
      configure: (agent: string, packId: string, body: PackInstallOptions) =>
        requestJson<PackInstallResult>('PATCH', `/agents/${enc(agent)}/packs/${enc(packId)}`, body),
      uninstall: (agent: string, packId: string, opts?: PackUninstallOptions) =>
        requestJson<PackUninstallResult>(
          'DELETE',
          `/agents/${enc(agent)}/packs/${enc(packId)}${encodeQuery({
            keepWorkflows: opts?.keepWorkflows,
            keepSkills: opts?.keepSkills,
            keepRules: opts?.keepRules,
          })}`,
        ),
    },

    audit: {
      listEvents: (query?: AuditEventsQuery) =>
        requestJson<{ events: Array<Record<string, unknown>>; next: string | null }>(
          'GET',
          `/audit/events${encodeQuery(query as Record<string, string | number | undefined>)}`,
        ),
      verifyChain: () => requestJson<{ ok: boolean; count: number; brokenAt?: number }>('GET', '/audit/verify'),
      listCases: (query?: AuditCasesQuery) =>
        requestJson<{ runs: WorkflowRun[]; next?: string | null }>(
          'GET',
          `/audit/cases${encodeQuery(query as Record<string, string | undefined>)}`,
        ),
    },
  }
}

export type LoopEngineClient = ReturnType<typeof createLoopEngineClient>
