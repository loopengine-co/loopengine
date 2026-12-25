// The declarative surface a user fills in to define a new agent. Nothing
// here runs anything — run-agent.ts is the one place that interprets it.
import type { Rule, Decision, Scope } from 'actauth'
import type { Redis } from 'ioredis'
import type { SafetyClassifier } from './toollane.js'
import type { Summarizer } from './sessions/compaction.js'

/** Which channel a runAgent() call is on — the value RunAgentOptions.channel
 * carries, checked against directly by AgentConfig.httpNotifier's own
 * resolution (see its own doc comment for why it only ever matches
 * `'http'`). `cli`/`http_stream` always get the library's own live
 * defaults (`ConsoleApprover`, `CliQuestionHandler`, or whatever live
 * approver/questionHandler the adapter itself passes as
 * `RunAgentOptions.approver`/`questionHandler`) — there's no
 * AgentConfig-level way to override either for those two channels
 * specifically; only `http` has one, via `httpNotifier`. */
export type ApproverChannel = 'cli' | 'http' | 'http_stream'

/** A pending system_ask_user question — defined here, not in
 * core/system-tools/ask_user.ts, purely so LiveQuestionHandler/
 * DurableQuestionHandler below can reference it without a circular import
 * (ask_user.ts already imports from this file for
 * ToolDefinition/DurableQuestionHandler); ask_user.ts re-exports this same
 * type for its own module's callers. */
export interface PendingQuestion {
  id: string
  question: string
  /** Suggested answers, if the model gave any — never the only allowed
   * answer, a human can still respond with free text either way. */
  options?: string[]
  /** Which agent raised this — always known (config.name), so listing can
   * always at least be scoped per-agent even without a session id. */
  agent: string
  /** Which conversation raised this, if the caller has one (see
   * RunAgentOptions.sessionId's own doc comment for when it doesn't). */
  sessionId?: string
  requestedAt: string
}

/** The question-side sibling of actauth's own `DurableApprover` — fires a
 * notification and returns a `pendingId` immediately, never awaited for
 * the actual answer (see HUMAN_IN_THE_LOOP.md's "Durable questions"
 * section). Lives here, in loopengine, rather than in actauth: unlike a
 * tool-call approval, `system_ask_user` (core/system-tools/ask_user.ts)
 * is loopengine's own system tool — it never goes through actauth's
 * `Gate` at all (see that file's own doc comment on why it can't be
 * gated), so actauth has no reason to know it exists. Positional args,
 * mirroring `DurableApprover.requestDurableApproval(tool, args, scope,
 * reason)`'s own shape. The built-in implementations are
 * `core/notifiers/webhook.ts`'s `WebhookNotifier` and its
 * slack.ts/lark.ts/email.ts siblings. */
export interface DurableQuestionHandler {
  notifyPendingQuestion(question: string, options: string[] | undefined, agent: string, sessionId: string | undefined): { pendingId: string }
}

/** The question-side sibling of actauth's own `LiveApprover` — awaited
 * directly for the human's actual answer, same call shape
 * `DurableQuestionHandler.notifyPendingQuestion` has except this one
 * blocks and returns the real answer instead of a `pendingId`. `onPending`
 * mirrors `WebchatApprover`'s own notification hook, but stays a per-call
 * argument here rather than a constructor option — see
 * `WebchatQuestionHandler`'s own doc comment (core/system-tools/ask_user.ts)
 * for why a question, unlike an approval, only ever needs one shared
 * registry, not a fresh instance per turn. The two built-in
 * implementations are `WebchatQuestionHandler` and `CliQuestionHandler`
 * (both core/system-tools/ask_user.ts). */
export interface LiveQuestionHandler {
  requestQuestion(question: string, options: string[] | undefined, agent: string, sessionId: string | undefined, onPending?: (question: PendingQuestion) => void): Promise<string>
}

/** `RunAgentOptions.questionHandler`'s own type — mirrors actauth's own
 * `Approver = LiveApprover | DurableApprover` union exactly, resolved the
 * same `http`-only-fallback way `httpNotifier` resolves an approver, and
 * duck-typed (`core/system-tools/ask_user.ts`'s `isDurableQuestionHandler`)
 * the identical way `Gate` distinguishes a live from a durable `Approver`. */
export type QuestionHandler = LiveQuestionHandler | DurableQuestionHandler

/** Which of the four durable/lifecycle concerns an HttpNotifierConfig
 * should cover — 'approval'/'question' make that concern durable on the
 * `http` channel (a signed webhook standing in for a live human),
 * 'run_start'/'run_finish' wire `onRunStart`/`onRunFinish` to the same
 * webhook instead of requiring them written out by hand. Listing only
 * some of the four is deliberate, not partial config — an agent that
 * wants durable approvals but a live (blocking) question flow lists just
 * `['approval']`. */
export type HttpNotifierEvent = 'approval' | 'question' | 'run_start' | 'run_finish'

/** `channel: 'database'`/`'redis'`'s own narrower `events` — both are
 * approval-only backends (a row/queue entry, not a notification to
 * anyone), with no `DurableQuestionHandler` or lifecycle-sender
 * equivalent at all — see `core/notifiers/database.ts`'s own
 * doc comment for why. Listing `'question'`/`'run_start'`/`'run_finish'`
 * for either channel wouldn't be a type error under the plain
 * `HttpNotifierEvent[]` these two used before, just silently inert; this
 * narrower type catches that at the config-authoring boundary instead. */
export type ApprovalOnlyHttpNotifierEvent = 'approval'

/** A `sendEmail` function, passed in rather than a hardcoded provider —
 * see `core/notifiers/email.ts`'s own doc comment for why
 * (an SMTP client/provider SDK is a dependency this package deliberately
 * doesn't carry). */
export type SendEmail = (to: string, subject: string, html: string, meta?: SendEmailMeta) => Promise<void>

/** What an email is about, passed as `SendEmail`'s optional 4th argument
 * so a sender can log it (core/email-senders.ts records deliveries with
 * it). A sender that doesn't care can ignore it. */
export interface SendEmailMeta {
  kind: 'approval' | 'question' | 'run_start' | 'run_finish' | 'test'
  pendingId?: string
}

/** One row `channel: 'database'` (`core/notifiers/database.ts`)
 * inserts per pending approval — implement `insert()` against whatever
 * real database/ORM you already have (a single INSERT, a Prisma/Drizzle
 * create call, anything); `DatabaseApprover` needs nothing else
 * from it. */
export interface PendingApprovalRow {
  pendingId: string
  tool: string
  args: Record<string, unknown>
  scope: Scope
  reason: string
  requestedAt: string
  preview?: ToolPreview
}

export interface PendingApprovalsRepository {
  insert(row: PendingApprovalRow): Promise<void>
}

/** The `http` channel's one notification config — replaces what used to
 * be up to three separate fields (a channel-keyed `approvers.http`
 * override, `onRunStart`, `onRunFinish`) with the single shape almost
 * every real deployment actually wants: one webhook, receiving whichever
 * of approvals/questions/lifecycle events it asks for. Resolved by
 * `core/http-notifier.ts`'s `resolveHttpNotifier` — see that module for
 * the actual `WebhookNotifier`/signed-POST construction.
 *
 * Only ever consulted for the `http` channel, and only as a fallback
 * *there*: `RunAgentOptions.approver`/`questionHandler` (an adapter's own
 * per-call default — `adapters/http.ts`'s plain route always passes one)
 * still loses to this when it's set, the same "the agent's own explicit
 * choice for this channel wins outright over whatever the adapter would
 * otherwise default to" precedent a channel-keyed override always had
 * here — but an explicit `AgentConfig.onRunStart`/`onRunFinish`, if also
 * set, still wins outright over this field's own derived hooks (no
 * per-call value competes with those the way `options.approver` does).
 *
 * `cli`/`http_stream` never consult this at all, not even as a fallback
 * — they keep the library's own live defaults (`ConsoleApprover`,
 * `CliQuestionHandler`, or whatever live approver the adapter passes as
 * `RunAgentOptions.approver`) automatically, with nothing to configure.
 * This isn't a limitation to work around: a durable webhook stands in
 * for a human who isn't there to answer live, which is exactly what
 * `http` (no open connection to block on) needs and `cli`/`http_stream`
 * (a real human already attached, live, right now) don't. There's also
 * no more AgentConfig-level way to give `cli`/`http_stream` their own
 * custom *live* approver, the way a former `approvers.cli`/
 * `approvers.http_stream` entry could — see `RunAgentOptions.approver`'s
 * own doc comment if a specific call genuinely needs one; a whole demo
 * agent auto-approving on every channel (this repo used to have two)
 * turned out to be exactly the "config re-deriving the same webhook
 * settings a real approver already has" duplication this field exists
 * to remove, not a use case worth keeping a separate field alive for.
 *
 * Six channels ship today, `resolveHttpNotifier` (`core/http-notifier.ts`)
 * switches on which — each one's own sending-side class lives under
 * `core/notifiers/`:
 *   - `'webhook'` — a signed HMAC-SHA256 POST, via
 *     `notifiers/webhook.ts`'s `WebhookNotifier` (one
 *     instance for both concerns, same shape as `'slack'`/`'lark'`/
 *     `'email'` below — not actauth's own `WebhookApprover` plus a
 *     separate loopengine question class anymore; see that file's own
 *     doc comment for why they merged) — plus the lifecycle sender
 *     neither approvals nor questions needed on their own.
 *   - `'slack'` — bot-token `chat.postMessage`, via
 *     `notifiers/slack.ts`'s `SlackNotifier`.
 *   - `'lark'` — Lark/Feishu's own card API, via
 *     `notifiers/lark.ts`'s `LarkNotifier` (lower
 *     confidence on exact card-schema field names — see that file's own
 *     header comment).
 *   - `'email'` — a `sendEmail` callback, via
 *     `notifiers/email.ts`'s `EmailNotifier`. With
 *     `resolveBaseUrl`/`answerBaseUrl`/`signingSecret`, each email carries
 *     its own signed magic links to *your* endpoints; without them, it
 *     links to this server's own decision page (`/decide/<token>`, at
 *     `publicUrl`), the same page Slack and Lark messages link to — what
 *     the console's Messaging tab sets up.
 *   - `'database'`/`'redis'` — not a notification channel at all (see
 *     `ApprovalOnlyHttpNotifierEvent`'s own doc comment): a row insert or
 *     a queue push for a separate worker/dashboard to poll, via
 *     `notifiers/database.ts`'s `DatabaseApprover`/
 *     `notifiers/redis.ts`'s `RedisQueueApprover`.
 *     `'approval'` is the only event either ever does anything with.
 *
 * `'webhook'`/`'slack'`/`'lark'`/`'email'` post an interactive message
 * (buttons, a card, or a link) for `'approval'`/`'question'`, and a plain
 * announcement (no buttons — nothing to resolve) for
 * `'run_start'`/`'run_finish'`. The discriminated union shape (`channel`
 * plus a matching `config`) is what lets a future kind be added later as
 * another member, not another AgentConfig field. For anything none of
 * these cover (a channel not listed above, a live `QuestionHandler` on
 * `http`, ...) set `onRunStart`/`onRunFinish` directly instead, or pass a
 * custom `RunAgentOptions.approver`/`questionHandler` from your own
 * adapter — this field is sugar over the common cases, never a
 * replacement for everything those can express. */
export type HttpNotifierConfig =
  | { channel: 'webhook'; config: { webhookUrl: string; webhookSecret: string; publicUrl?: string }; events: HttpNotifierEvent[] }
  | { channel: 'slack'; config: { botToken: string; channelId: string; publicUrl?: string; buttons?: boolean; replyHint?: boolean }; events: HttpNotifierEvent[] }
  | { channel: 'lark'; config: { appId: string; appSecret: string; chatId: string; publicUrl?: string; buttons?: boolean }; events: HttpNotifierEvent[] }
  | { channel: 'telegram'; config: { botToken: string; chatId: string; publicUrl?: string; buttons?: boolean; replyHint?: boolean }; events: HttpNotifierEvent[] }
  | {
      channel: 'email'
      config: { to: string; sendEmail: SendEmail; resolveBaseUrl?: string; answerBaseUrl?: string; signingSecret?: string; linkTtlMs?: number; publicUrl?: string }
      events: HttpNotifierEvent[]
    }
  | { channel: 'database'; config: { repository: PendingApprovalsRepository }; events: ApprovalOnlyHttpNotifierEvent[] }
  | { channel: 'redis'; config: { redis: Redis; queueKey?: string }; events: ApprovalOnlyHttpNotifierEvent[] }

/** Declares which real ModelCall an agent module wants built for it, so
 * the module doesn't have to export its own `createModelCall` —
 * `discoverAgents` synthesizes one instead (see `discover-agents.ts`),
 * lazily and memoized, the same pattern
 * `agents/customer-service/index.ts`'s own hand-written `createModelCall`
 * used before this existed. Each provider's own `createXModelCall`
 * factory (`model-calls/*.ts`) still exists and still works standalone —
 * this is a convenience for the common case, not a replacement; still
 * export your own `createModelCall` for anything this can't express (a
 * canned/simulated `ModelCall` for a demo, a custom SDK client, a
 * provider this doesn't list). `model` is required for `openai`/
 * `deepseek`/`kimi`/`glm`/`gemini`/`xai`/`meta` (no safe hardcoded default — a
 * flagship model name changes too often to bake one in) but optional for
 * `anthropic` (defaults to `'claude-sonnet-5-5'`), mirroring each factory's
 * own options exactly. */
export type ModelProviderConfig =
  | {
      provider: 'anthropic'
      model?: string
      apiKey?: string
      maxTokens?: number
      /** How much Claude thinks before answering; omitted, the model's own
       * default. See AnthropicModelCallOptions.reasoningEffort
       * (core/model-calls/anthropic-model-call.ts). */
      reasoningEffort?: 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
    }
  | {
      provider: 'openai'
      model: string
      apiKey?: string
      maxTokens?: number
      /** How much the model reasons before answering; omitted, the
       * model's own default. See OpenAIModelCallOptions.reasoningEffort
       * (core/model-calls/openai-model-call.ts). */
      reasoningEffort?: 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
    }
  | { provider: 'deepseek'; model: string; apiKey?: string; maxTokens?: number; baseURL?: string }
  | { provider: 'kimi'; model: string; apiKey?: string; maxTokens?: number; baseURL?: string }
  | { provider: 'glm'; model: string; apiKey?: string; maxTokens?: number; baseURL?: string }
  | { provider: 'gemini'; model: string; apiKey?: string; maxTokens?: number; baseURL?: string }
  | { provider: 'xai'; model: string; apiKey?: string; maxTokens?: number; baseURL?: string }
  | { provider: 'meta'; model: string; apiKey?: string; maxTokens?: number; baseURL?: string }

/** A model, plus how its calls hold up: each request's time limit and
 * retries (the SDK retries a rate limit, an overload or a dropped
 * connection that many times, with backoff), and the models that answer
 * in order when it still fails that way (core/model-fallback.ts). */
export type AgentModelConfig = ModelProviderConfig & {
  /** Tried in order when this model fails for a reason that passes
   * (rate-limited, overloaded, down, timed out), each after its own retries. */
  fallbacks?: ModelProviderConfig[]
  /** Each request's time limit; default the SDK's own (10 minutes). */
  timeoutMs?: number
  /** Retries of a failed request before giving up (or falling back); default 3. */
  maxRetries?: number
}

/** Controls persistent cross-run memory (`system_memory`) for an agent.
 * Default is enabled: private agent memory (read/write, 2,500-char pinned
 * budget injected at turn start) plus read-only access to the Space's shared
 * memory when Space Context is enabled (`context !== false`). */
export type AgentMemoryConfig =
  | boolean
  | {
      enabled?: boolean
      /** Character budget for pinned entries injected into the system prompt (default 2500). */
      maxPinnedChars?: number
      /** Whether the agent can read shared Space memory (default true when context !== false). */
      spaceRead?: boolean
      /** Whether the agent can write shared Space memory (default false; requires context !== false). */
      spaceWrite?: boolean
      /** Whether the agent may auto-save memory after reading untrusted external content without human approval (default false — asks approval). */
      allowUntrustedWrites?: boolean
    }

export type CodeExecutionLanguage = 'python' | 'javascript'

/** Controls opt-in sandboxed code execution (`system_execute_code`) for an agent.
 * Disabled by default. Governed by `actauth.yml`, Code Guards, Safe Mode, and
 * `inputScreen: 'ask'`. */
export type AgentCodeExecutionConfig =
  | boolean
  | {
      enabled?: boolean
      /** Languages the agent may run (default ['python', 'javascript']). */
      languages?: CodeExecutionLanguage[]
      /** Per-execution wall-clock timeout in milliseconds (default 30_000, max 120_000). */
      timeoutMs?: number
      /** Allow scripts to call read-only ActAuth-allowed tools via the local Unix-socket RPC bridge (default false). */
      allowTools?: boolean | string[]
      /** Max bridged tool calls per script execution when allowTools is enabled (default 30, max 100). */
      maxToolCalls?: number
      /** Optional Docker image override for Python scripts when using the docker backend. */
      dockerImage?: string
    }

/** The most an agent may spend on models, in US dollars (priced from
 * models.yaml), over a rolling day and a rolling 30 days. Hitting one
 * stops the run before its next model call. 0 or unset: no limit. */
export interface SpendCaps {
  dailyUsd?: number
  monthlyUsd?: number
}

export interface ToolSchema {
  name: string
  description: string
  /** JSON schema sent to the model so it knows how to call the tool. */
  input_schema: Record<string, unknown>
}

/** An agent's view of its environment — see core/agent-env.ts's
 * createAgentEnv for the exact lookup order (this agent's own
 * agents/<name>/.env first, then the project-wide value, unless the
 * declaring app marked the var `scope: 'agent'`). */
export interface AgentEnv {
  get(name: string): string | undefined
  /** Same as `get`, but throws a clear "not set for agent X" error
   * instead of returning undefined. */
  require(name: string): string
}

/** Passed as `execute`'s second argument on every call runAgent (and a
 * durable approval's resume) makes — so a tool shared across several
 * agents, typically one an app brought, can tell which agent it's
 * running for and read that agent's own settings via `env`, instead of
 * working it out from its own file path or a prefixed env var name. */
export interface ToolContext {
  agentName: string
  tenant: string
  sessionId?: string
  env: AgentEnv
  /** Fires when this call times out or the run is stopped: pass it on (to
   * fetch, say) to stop early. A tool that doesn't is abandoned, not
   * awaited. */
  signal?: AbortSignal
  /** The same for this one call wherever it runs: right away, or later,
   * after an approval, after a restart. Pass it to an API that takes one
   * (Stripe's Idempotency-Key, say), so a call retried or resumed is never
   * made twice. Unset outside a run (a tool called directly). */
  idempotencyKey?: string
  /** Carries on with work after this call returns (a batch of images, a
   * long export): the tool answers at once ("started"), and when `work`
   * settles the agent gets one more turn in this same conversation with
   * what it resolved to (or why it failed), and its answer goes where the
   * conversation is: the Slack or Telegram thread it came from, else the
   * session (the console's chat shows it) and the agent's Delivery
   * (core/background-work.ts). It runs in the server's memory, so a
   * restart loses it: keep your own record when that matters. Unset where
   * nothing can carry it on (no session, an eval, a tool called directly):
   * do the work before returning then. */
  background?: (label: string, work: Promise<string>) => void
  /** Where this agent keeps files it makes for people, and links to them
   * that open without signing in (core/shared-files.ts). Unset outside
   * a server. */
  files?: AgentFiles
}

export interface AgentFiles {
  /** `<project>/files/<agent>`: write here what people should get. */
  dir: string
  /** A signed, expiring link to a file or a folder under `dir` (a folder
   * opens as a page of its images and files). Full when the server knows
   * its address (LOOPENGINE_PUBLIC_URL), else a path. `download`: a file
   * downloads instead of opening. */
  link(path: string, options?: { download?: boolean }): string
}

export type ToolPreviewImpact = 'low' | 'medium' | 'high'

export interface ToolPreviewField {
  label: string
  value: string
}

export interface ToolPreviewDiff {
  before: string
  after: string
  format?: 'text' | 'json' | 'code'
}

export interface ToolPreviewLink {
  label: string
  url: string
}

/** Structured, human-readable preview returned by `ToolDefinition.preview()`
 * right before an `ask` approval pause — rendered as a rich decision card in
 * Home, Inbox, Decide page, Slack, Telegram, Lark, Email, and webhooks. */
export interface ToolPreview {
  /** One-line summary of what approving this tool call will do. */
  summary: string
  /** Optional risk/impact indicator shown as a badge. */
  impact?: ToolPreviewImpact
  /** Key facts to help an approver decide (e.g. order total, prior refunds). */
  fields?: ToolPreviewField[]
  /** Optional before/after comparison for edits, emails, or config changes. */
  diff?: ToolPreviewDiff
  /** Safe http(s) links to inspect the underlying record (e.g. Shopify / Stripe). */
  links?: ToolPreviewLink[]
}

const PREVIEW_MAX_SUMMARY = 500
const PREVIEW_MAX_FIELD_LABEL = 120
const PREVIEW_MAX_FIELD_VALUE = 500
const PREVIEW_MAX_FIELDS = 16
const PREVIEW_MAX_DIFF = 8_000
const PREVIEW_MAX_LINKS = 6

function safeHttpUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : undefined
  } catch {
    return undefined
  }
}

function clipText(raw: string, max: number): string {
  return raw.length > max ? raw.slice(0, max - 1) + '\u2026' : raw
}

/** Validates and normalizes an untrusted/tool-returned ToolPreview (clips
 * oversized strings and strips non-http(s) link schemes). Returns undefined
 * if the value has no non-empty `summary`. */
export function sanitizeToolPreview(raw: unknown): ToolPreview | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const obj = raw as Record<string, unknown>
  if (typeof obj.summary !== 'string' || !obj.summary.trim()) return undefined
  const out: ToolPreview = { summary: clipText(obj.summary.trim(), PREVIEW_MAX_SUMMARY) }
  if (obj.impact === 'low' || obj.impact === 'medium' || obj.impact === 'high') {
    out.impact = obj.impact
  }
  if (Array.isArray(obj.fields)) {
    const fields: ToolPreviewField[] = []
    for (const f of obj.fields) {
      if (fields.length >= PREVIEW_MAX_FIELDS) break
      if (!f || typeof f !== 'object') continue
      const label = typeof (f as Record<string, unknown>).label === 'string' ? (f as Record<string, unknown>).label as string : ''
      const value = (f as Record<string, unknown>).value
      if (!label.trim() || value === undefined || value === null) continue
      fields.push({
        label: clipText(label.trim(), PREVIEW_MAX_FIELD_LABEL),
        value: clipText(String(value).trim(), PREVIEW_MAX_FIELD_VALUE),
      })
    }
    if (fields.length) out.fields = fields
  }
  if (obj.diff && typeof obj.diff === 'object') {
    const d = obj.diff as Record<string, unknown>
    if (typeof d.before === 'string' && typeof d.after === 'string') {
      const format = d.format === 'text' || d.format === 'json' || d.format === 'code' ? d.format : undefined
      out.diff = {
        before: clipText(d.before, PREVIEW_MAX_DIFF),
        after: clipText(d.after, PREVIEW_MAX_DIFF),
        ...(format ? { format } : {}),
      }
    }
  }
  if (Array.isArray(obj.links)) {
    const links: ToolPreviewLink[] = []
    for (const l of obj.links) {
      if (links.length >= PREVIEW_MAX_LINKS) break
      if (!l || typeof l !== 'object') continue
      const label = typeof (l as Record<string, unknown>).label === 'string' ? ((l as Record<string, unknown>).label as string).trim() : ''
      const url = safeHttpUrl((l as Record<string, unknown>).url)
      if (!label || !url) continue
      links.push({ label: clipText(label, PREVIEW_MAX_FIELD_LABEL), url })
    }
    if (links.length) out.links = links
  }
  return out
}

export interface ToolDefinition extends ToolSchema {
  execute: (input: Record<string, unknown>, ctx: ToolContext) => Promise<unknown>
  /** Optional dry-run preview builder invoked ONLY when ActAuth resolves to
   * `'ask'` (never for `'allow'` or `'deny'`). Must be read-only and fast
   * (bounded to 3s; errors or timeouts fall back gracefully to raw args). */
  preview?: (input: Record<string, unknown>, ctx: ToolContext) => Promise<ToolPreview | undefined> | ToolPreview | undefined
  /** Safe to run in ToolLane's parallel lane alongside other safe calls —
   * true for a read-only tool with no side effects and no shared mutable
   * state (a lookup, a search), false/omitted for anything that mutates
   * something (a refund, an email, a write). Only consulted as a default
   * when `AgentConfig.isSafeTool` isn't set — see that field's own doc
   * comment for why a classifier function (call-level, agent-level) is
   * the more powerful of the two and takes full precedence when given. */
  safe?: boolean
  /** Its results hold content from outside (an email, a web page,
   * another app's data): they reach the model marked as data, never
   * instructions, and are screened (core/input-screen.ts). MCP app tools
   * always are. */
  untrusted?: boolean
  /** Give up on a call after this long (its result is an error); default
   * AgentConfig.toolTimeoutMs, else 5 minutes. */
  timeoutMs?: number
}

// ---------- Deterministic Lifecycle Hooks ----------

export interface BeforeToolCallHookContext {
  agent: string
  /** The agent's own folder (a subagent's too): where its settings and
   * its apps' records (.loopengine-apps.json) are. Unset
   * only when a hook is called outside a run. */
  agentDir?: string
  tenant: string
  sessionId?: string
  /** The customer the run is for, when the caller said (customer_id). */
  customerId?: string
  /** The agent's settings, as its tools read them (ToolContext.env). */
  env?: AgentEnv
  /** With a customer: how many times `tool` ran for them on this agent in
   * the last `days` days (calls that actually ran). For limits like "two
   * refunds per customer a month". */
  pastCalls?: (tool: string, days: number) => number
  tool: string
  args: Record<string, unknown>
  toolUseId: string
}

export interface BeforeToolCallHookResult {
  /** 'continue' (default): proceed to ActAuth rules; 'deny': refuse immediately;
   * 'ask': force human approval even if static rules would allow. */
  action?: 'continue' | 'deny' | 'ask'
  /** Optionally replace/sanitize the tool arguments before ActAuth and execution. */
  args?: Record<string, unknown>
  /** Human-readable reason used when denying or escalating to ask. */
  reason?: string
}

export interface AfterToolCallHookContext {
  agent: string
  /** The agent's own folder (a subagent's too): where its settings and
   * its apps' records (.loopengine-apps.json) are. Unset
   * only when a hook is called outside a run. */
  agentDir?: string
  tenant: string
  sessionId?: string
  customerId?: string
  tool: string
  args: Record<string, unknown>
  toolUseId: string
  result: unknown
  isError: boolean
  durationMs: number
}

export interface AfterToolCallHookResult {
  /** Optionally replace/redact the tool result returned to the model. */
  result?: unknown
}

export interface ApprovalRequestedHookContext {
  agent: string
  tenant: string
  sessionId?: string
  tool: string
  args: Record<string, unknown>
  reason: string
  pendingId?: string
  preview?: ToolPreview
}

export interface ApprovalResolvedHookContext {
  agent: string
  tenant: string
  sessionId?: string
  tool: string
  args: Record<string, unknown>
  editedArgs?: Record<string, unknown>
  decision: 'approve' | 'deny'
  reason?: string
  pendingId?: string
  by?: string
}

/** What a person is about to read: the agent's final reply, or the text
 * it writes alongside a tool call ("I'll look that up"). */
export interface BeforeReplyHookContext {
  agent: string
  agentDir?: string
  tenant: string
  sessionId?: string
  /** The customer the run is for, when the caller said (RunAgentOptions.customerId). */
  customerId?: string
  text: string
  /** True for the reply that ends the turn; false for text written
   * alongside a tool call. */
  final: boolean
  /** The tool calls this turn so far, each with how it ended ("Done.",
   * "Denied.", "Waiting for approval."…), so a check can tell a promise
   * ("I've refunded you") from a fact. */
  toolCalls: Array<{ tool: string; args?: Record<string, unknown>; status: string }>
}

export interface BeforeReplyHookResult {
  /** allow (the default) sends it as written; rewrite sends `text`
   * instead; block sends `text` if given, else a short holding message. */
  action?: 'allow' | 'rewrite' | 'block'
  text?: string
  reason?: string
}

export interface RunCompleteHookContext {
  agent: string
  tenant: string
  sessionId?: string
  text: string
  stopReason?: string
  pendingCount: number
  resumed: boolean
}

/** Deterministic lifecycle hooks run by LoopEngine around tool execution,
 * approvals, and turn completion — ideal for compliance guards, PII redaction,
 * dynamic risk escalation, and external telemetry. */
export interface AgentHooks {
  /** How long beforeToolCall / afterToolCall get before they're given up
   * on (a before hook then denies the call, an after hook withholds the
   * result); default 10 seconds. */
  timeoutMs?: number
  /** Runs deterministically before ActAuth gate evaluation. Can mutate args,
   * deny immediately, or escalate to human approval ('ask'). Fails closed
   * (denies the call) if the hook throws or times out. Runs for system tools
   * too, where 'ask' denies (they have no approval step). It runs again on
   * an approver's edited arguments before they're used. */
  beforeToolCall?: (
    ctx: BeforeToolCallHookContext,
  ) => Promise<BeforeToolCallHookResult | void> | BeforeToolCallHookResult | void
  /** Runs deterministically after a tool executes. Can redact or transform
   * the tool result before it reaches the model. If it throws or times out,
   * the call still counts as run, but its result is withheld from the model. */
  afterToolCall?: (
    ctx: AfterToolCallHookContext,
  ) => Promise<AfterToolCallHookResult | void> | AfterToolCallHookResult | void
  /** Runs on every reply before anyone reads it (the final answer, and
   * text written alongside a tool call). Can rewrite or block it, e.g. to
   * redact a card number or hold back a promise no tool call backs up.
   * Fails closed: a hook that throws or times out blocks the reply. */
  beforeReply?: (ctx: BeforeReplyHookContext) => Promise<BeforeReplyHookResult | void> | BeforeReplyHookResult | void
  /** Fires whenever a tool call triggers an approval request (live or durable). */
  onApprovalRequested?: (ctx: ApprovalRequestedHookContext) => Promise<void> | void
  /** Fires when an approval is approved or denied (live or durable). */
  onApprovalResolved?: (ctx: ApprovalResolvedHookContext) => Promise<void> | void
  /** Fires right before runAgent() or resumeAgent() returns. */
  onRunComplete?: (ctx: RunCompleteHookContext) => Promise<void> | void
}

export interface AgentConfig {
  /** Also doubles as the ActAuth scope.agent segment. */
  name: string
  /** The name people see in the console (its sidebar and page headers),
   * when it isn't `name` itself. `name` is the agent's id (its folder, API
   * address and every saved record), so it never changes; this can. */
  displayName?: string
  systemPrompt: string
  /** Required only when this agent is wrapped with `agentAsTool` (see
   * agent-as-tool.ts) — the ToolDefinition.description shown to a
   * *parent* agent's model, so it knows when to delegate here.
   * `systemPrompt` isn't a substitute: it's instructions for this agent
   * itself, not a pitch to a caller deciding whether to invoke it.
   * `agentAsTool` throws if this is missing. Irrelevant for an agent
   * that's only ever run directly (via runAgent/CLI/HTTP), so it's
   * optional here rather than required on every AgentConfig. */
  toolDescription?: string
  /** See AgentModelConfig's own doc comment. Omit entirely and the module
   * must export its own `createModelCall` instead — `discoverAgents`
   * throws at startup on a module with neither. */
  model?: AgentModelConfig
  /** Checks outside text (the run's message, untrusted tools' results)
   * for instructions aimed at the agent: 'flag' (default) logs an
   * input:flagged event, 'ask' also makes the rest of that turn ask
   * before any tool that changes something, 'off' skips it. */
  inputScreen?: 'off' | 'flag' | 'ask'
  /** This agent's own spend caps, over the workspace's
   * (LOOPENGINE_SPEND_CAP_DAILY_USD / _MONTHLY_USD). */
  spendCap?: SpendCaps
  /** Hand-written tools. An explicit array (including `[]`) is used as-is.
   * Omit entirely and it defaults to importing
   * `agents/<name>/tools/index.{ts,js}` and using its exported `tools` —
   * this repo's own aggregation-file convention (see
   * `agents/customer-service/tools/index.ts`). Tried first next to
   * `run-agent.ts` itself, since that file is real compiled code, not
   * data — right when `agents/` is built alongside `core/` into the same
   * `dist/` tree (this repo's own reference agents); falls back to
   * `process.cwd()`, same as `skillsDirs`/`rules`, when nothing's built
   * there — right for a project that only depends on the published
   * package, whose own `agents/<name>/tools/` was never compiled into
   * `node_modules/loopengine` at all.
   * A missing file either place is just `[]`, not an error — same
   * missing-is-fine treatment `skillsDirs` gets. An agent that needs to
   * merge in tools from somewhere else too (e.g.
   * `agents/file-agent/index.ts`'s Composio-sourced ones) can't rely on
   * this default and still needs to set `tools` explicitly.
   *
   * Unlike this field, `agents/<name>/subagents/*` (see
   * agent-as-tool.ts) is *always* merged in on top of whatever `tools`
   * resolves to, explicit array or default alike — subagents are a
   * distinct concern (delegation) from hand-written tools (integration
   * code), so setting `tools` explicitly doesn't opt an agent out of its
   * own subagents/ folder the way it opts out of the tools/ default. */
  tools?: ToolDefinition[]
  /** ActAuth rules — either inline (handy for tests and small/synthetic
   * configs) or a path to an `actauth.yml` file (same shape as
   * `examples/actauth.yml` in the actauth package: top-level
   * `default_decision` + a `rules:` list with `scope`/`tool`/`decision`/
   * optional `when`), resolved against `process.cwd()` the same way
   * `skillsDirs` is. A real agent with more than a couple of rules should
   * use the file form — see agents/customer-service/actauth.yml — since a
   * permission story with `when` conditions and per-tenant/environment
   * scoping reads better as data than as a TypeScript array literal.
   * `defaultDecision` below only applies to the inline-array form; the
   * file form carries its own `default_decision` and ignores it.
   *
   * Omit entirely and it defaults to `agents/<name>/actauth.yml` — same
   * folder-form convention `skillsDirs` defaults to. Unlike `skillsDirs`,
   * a missing file there doesn't silently mean "no rules apply" as if
   * every tool were pre-approved — it falls back to an empty ruleset
   * governed by `defaultDecision` (default `'deny'` here, stricter than
   * the inline-array form's `'ask'` default: no file at all means this
   * agent's permission story was never written, not just incomplete), so
   * an agent with no `actauth.yml` yet refuses every tool outright,
   * rather than either crashing or silently allowing/asking. */
  rules?: Rule[] | string
  /** Decision when no rule matches, for the inline-array `rules` form only.
   * Default 'ask' — new tools are opt-in, not silently allowed. */
  defaultDecision?: Decision
  /** The `http` channel's notification config — see
   * `HttpNotifierConfig`'s own doc comment for the full precedence rules
   * and why it only ever touches that one channel. There's no equivalent
   * for `cli`/`http_stream`: both always get the library's own live
   * defaults, with nothing to configure. */
  httpNotifier?: HttpNotifierConfig
  /** Whether this agent gets the built-in scheduling tools
   * (system_schedule_task and friends, core/system-tools/schedule.ts),
   * which let it schedule messages to itself — reminders, recurring
   * checks — and list or cancel its own scheduled tasks. Default true;
   * false leaves them out of this agent's tools entirely. */
  selfScheduling?: boolean
  /** Controls Space Context for this agent (Space description, shared rules,
   * app boundaries injected into the system prompt, and `system_context_documents`).
   * By default every agent reads its own Space's Context (use Spaces for
   * isolation). Set `false` to disable Space Context for this agent, or pass
   * `{ read: ['tag'] }` to limit readable document tags in code. */
  context?: false | { read?: string[]; write?: string[]; sensitive?: boolean }
  /** When false, disables the built-in `system_agent_runs` tool so this agent
   * cannot query its own or same-Space agents' past run history. Default true. */
  runHistory?: boolean
  /** Controls persistent cross-run memory (`system_memory`, core/memory.ts).
   * Enabled by default (private agent memory read/write + Space memory read).
   * Set `false` to disable memory completely for this agent. */
  memory?: AgentMemoryConfig
  /** Controls opt-in sandboxed code execution (`system_execute_code`, core/security/code-sandbox.ts).
   * Disabled by default; governed by actauth.yml and Safe Mode when enabled. */
  codeExecution?: AgentCodeExecutionConfig
  /** Fires once, fire-and-forget, at the start of every `runAgent()`/
   * `resumeAgent()` call on the `http` channel (or no channel at all —
   * see below) — the "someone triggered this agent" signal, for
   * visibility into unattended/cron-triggered runs specifically. Never
   * fires for `cli`/`http_stream`: both already deliver the "it started"
   * signal to whoever's waiting synchronously, as part of that channel's
   * own normal response (a terminal that just ran the command; an SSE
   * connection carrying its own `session` event on the same stream) — a
   * second, redundant copy of information the caller already has, so
   * loopengine itself skips it there rather than leaving every
   * implementation to notice and filter it out. A caller with no
   * `channel` at all (a bespoke script) still fires, since there's no
   * such guaranteed synchronous delivery to assume for it either way.
   * `trigger` distinguishes a fresh message from a durable resume (a
   * human just answered/approved something) — an implementation that
   * only cares about the former (the common "announce a new
   * cron-triggered run started" case) checks that field itself;
   * loopengine doesn't guess which one you care about. Never awaited: an
   * implementation that returns a Promise has its rejection caught and
   * logged, not surfaced to the loop — a failed announcement shouldn't
   * fail the turn that triggered it. See `HUMAN_IN_THE_LOOP.md` for the
   * problem this and `onRunFinish` below solve. */
  onRunStart?: (context: {
    agent: string
    tenant: string
    sessionId?: string
    channel?: ApproverChannel
    trigger: 'message' | 'resolution'
  }) => void | Promise<void>
  /** Fires once, fire-and-forget, whenever a turn reaches a genuine
   * terminal outcome — `loop:done`, `max_turns`, or `denied` — never for
   * `pending_approval`/`pending_question` (those are paused, not
   * finished), and never for `cli`/`http_stream` for the exact same
   * "that channel already delivered this synchronously" reasoning
   * `onRunStart` above has (an SSE connection's own `done` event *is*
   * this signal, already). This is `onRunFinish`, not `onRunStart`'s own
   * mirror by accident: the actual gap it closes is durability-specific —
   * the caller that sent the original message may be long disconnected
   * by the time a durably-paused turn resumes and finishes (see
   * `HUMAN_IN_THE_LOOP.md`'s own section on this). Same never-awaited
   * contract as `onRunStart` above. */
  onRunFinish?: (context: {
    agent: string
    tenant: string
    sessionId?: string
    channel?: ApproverChannel
    text: string
    stopReason?: 'max_turns' | 'denied' | 'aborted' | 'repeated_error' | 'spend_cap'
  }) => void | Promise<void>
  /** Resolves the ActAuth tenant for a request, from headers (never the
   * body: tenant feeds permission decisions directly, so it has to come
   * from something verified — an Authorization/API-key header checked
   * against your own mapping — never a raw client-asserted body field
   * that would let any caller claim to be any tenant and inherit that
   * tenant's rules). Only `adapters/http.ts` can actually call this (it
   * alone has a request's headers to call it with) — `run-agent.ts`
   * itself never sees a request, so `runAgent()`'s standalone/CLI callers
   * always get the `'default'` tenant, the same as omitting this field
   * entirely. Returning `undefined` is a real auth failure
   * (`adapters/http.ts` responds `401`), not "fall back to `'default'`"
   * — if "no header at all" should resolve to `'default'` rather than a
   * rejection, the resolver itself must return `'default'` explicitly.
   *
   * There's no equivalent `environment` field: environment is a
   * deployment-wide setting (`LOOPENGINE_ENV`, default `'production'`),
   * not something that varies by agent or by request. */
  tenantFor?: (headers: Record<string, string | string[] | undefined>, body: Record<string, unknown>) => string | undefined
  /** SKILL.md directories this agent can discover and invoke, resolved
   * against `process.cwd()` (not this config's own file location). Omit
   * entirely and it defaults to `agents/<name>/skills` — this repo's own
   * folder-form convention (see `agents/customer-service/skills/`) — which
   * is harmless even if that folder doesn't exist (a flat-file agent with
   * no skills at all just gets an empty index, not an error). Pass `[]`
   * explicitly instead of omitting the field to opt out of that default. */
  skillsDirs?: string[]
  skillIndexBudgetTokens?: number
  contextBudgetTokens?: number
  /** How long a tool call may run before it's given up on (its result is
   * an error saying it timed out), unless the tool sets its own
   * timeoutMs. Default 5 minutes. */
  toolTimeoutMs?: number
  /** The most of one tool result the model is shown, in characters
   * (tool-result-limits.ts): the start of a longer one, with a note of how
   * much was cut. Default MAX_TOOL_RESULT_CHARS (40,000, about 10,000
   * tokens). */
  maxToolResultChars?: number
  /** Past this many of its own tools, a call is sent only the built-in
   * ones and use_tools, with the rest listed by name to load when needed
   * (core/tools-on-demand.ts). A number sets the limit (default 20), false
   * always sends every tool. A workflow's run with its own tool list
   * isn't affected. */
  toolsOnDemand?: boolean | number
  /** How compaction.ts's Compactor compresses old history once a turn
   * goes over contextBudgetTokens. Omitted entirely defaults to
   * TruncatingSummarizer — a real, dependency-free fallback that just
   * concatenates and cuts text, with no model call and no added latency
   * or cost. Pass `new LLMSummarizer({ modelCall })` (llm-summarizer.js)
   * to compact with a real model call instead — genuinely worth it for
   * an agent whose sessions run long enough to hit compaction at all,
   * since a fact stated once early on (an order number, an id) tends to
   * survive a structured LLM summary but not a hard character cutoff.
   * Not defaulted to LLMSummarizer automatically: that would add a
   * hidden extra model call — cost, latency, and a new failure mode —
   * to every agent, including ones that never expected compaction to do
   * anything but this repo's own tests, which assert exact modelCall
   * call counts. */
  summarizer?: Summarizer
  /** Hard cap on model calls in one runAgent() invocation — the only thing
   * that stops a model stuck re-requesting the same (or ping-ponging)
   * tool calls forever, which nothing else in this loop bounds. Default
   * 25. Hitting it ends the turn the same way running out of tools to
   * call does — a real result, not a thrown error — with
   * RunAgentResult.stopReason set to 'max_turns' so a caller can tell the
   * difference from a normal finish. */
  maxTurns?: number
  /** Which tools ToolLane may run in a parallel lane. Takes full
   * precedence over each tool's own `ToolDefinition.safe` flag when set —
   * it's strictly more powerful (a function of the whole call, not just
   * the tool's static definition, so it can vary by agent or, if you
   * thread args through, by the call's own input). Omit it to fall back
   * to each called tool's own `safe` flag instead (looked up by name);
   * omit both and every tool runs solo. */
  isSafeTool?: SafetyClassifier
  /** How adapters/http.ts derives a session key from a request body — this
   * is business logic ("what counts as one conversation" is agent-
   * specific: a customer, a Slack channel, a ticket, ...), not a channel-
   * adapter concern, so it lives here rather than being hardcoded in the
   * adapter. Return undefined to signal "this body doesn't identify a
   * session" (the adapter responds 400). Omit entirely to use the
   * adapter's default — a client-supplied `sessionId` field, the same
   * shape adapters/cli.ts's --session flag already uses.
   *
   * Body-only, unlike `tenantFor` above — a spoofed session key only lets
   * someone read/continue the wrong *conversation*; it doesn't grant
   * elevated tool permissions the way a spoofed tenant would. Real
   * verified-identity session keys (deriving this from an auth header
   * instead of a client-asserted body field like customerEmail) are a
   * legitimate future need, but nothing in this repo has a concrete use
   * for it yet — no sense widening this signature speculatively before
   * there's a real consumer to shape it around. */
  sessionIdFor?: (body: Record<string, unknown>) => string | undefined
  /** Deterministic lifecycle hooks around tool calls, approvals, and run completion. */
  hooks?: AgentHooks
}
