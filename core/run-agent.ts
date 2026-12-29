// The one ReAct loop every agent runs through, and every channel adapter
// (CLI, HTTP, ...) calls unchanged — only their AgentConfig and modelCall
// differ. runAgent itself does no I/O and holds no state between calls:
// callers own conversation history, which is what lets the same function
// serve a one-shot CLI invocation and a long-lived chat session.
import { MAX_UNATTENDED_NUDGES, UNATTENDED_NOTE, UNATTENDED_NUDGE, asksThePerson } from './unattended.js'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parse as parseYaml } from 'yaml'
import { Gate, RuleSet, ConsoleApprover, type Approver, type Scope, type Decision, type Condition, type Rule } from 'actauth'
import { SkillGarden, type SkillOverride } from './skillgarden/index.js'
import { BudgetTracker, type Message as BudgetMessage } from './sessions/budget.js'
import { Compactor } from './sessions/compaction.js'
import { ToolLane, type ToolCall as LaneCall, type SafetyClassifier } from './toollane.js'
import { Recovery } from './sessions/recovery.js'
import { collectKnownUrls, correctToolUseInput, recordKnownUrlsFromResult } from './utils/known-urls.js'
import { sanitizeToolPreview, type AgentConfig, type AgentHooks, type ApproverChannel, type QuestionHandler, type ToolContext, type ToolDefinition, type ToolPreview, type ToolSchema } from '#core/agent-config.js'
import { agentDir, agentDirFor, createAgentEnv, setAgentDir } from './agent-env.js'
import { backgroundFor } from './background-work.js'
import { agentFiles } from './shared-files.js'
import { recordUsage } from './usage.js'
import { safeMode } from './security/safe-mode.js'
import { countCustomerCalls, recordCustomerCall, recordEvent } from './audit-store.js'
import { spendCapReached } from './security/spend-check.js'
import { UNTRUSTED_NOTE, markUntrusted, screenText, type InputScreenMode } from './security/input-screen.js'
import { SafeRuleSet, composeHooks, idempotencyKeyFor, inputError, runAfterToolCall, runBeforeReply, runBeforeToolCall, safeJson } from './security/tool-guards.js'
import { loadAgentModule } from './discover-agents.js'
import { agentAsTool } from './agent-as-tool.js'
import { loadGatewayToolsFromDir } from './gateways/index.js'
import { loadMcpAppTools } from './mcp/mcp-runtime.js'
import { createReadSkillFileTool, skillExtraFiles, summarizeSkillFiles } from './system-tools/read_skill_file.js'
import { workspaceFacts, workspaceFactsEnabled } from './workspace-facts.js'
import { systemTools, createAskUserTool, createScheduleTools, createContextTools, createAgentRunsTools, createMemoryTools, createExecuteCodeTool, CliQuestionHandler, isDurableQuestionHandler, type ExecuteCodeBridgeProvider, type PendingQuestion } from './system-tools/index.js'
import { isMemoryWriteAction } from './system-tools/memory.js'
import { EphemeralMemoryStore, getMemoryStore, memoryPromptBlock, resolveMemoryConfig, type ResolvedMemoryConfig } from './memory.js'
import { resolveCodeExecutionConfig, type ResolvedCodeExecutionConfig } from './security/code-sandbox.js'
import type { BridgedToolSummary } from './security/code-rpc.js'
import { readScope } from './context/space-scope.js'
import { readProfile } from './context/profile.js'
import { getAgentSpace } from './spaces.js'
import { resolveHttpNotifier } from './channels/http-notifier.js'
import type { LoopEvent } from './loop-events.js'
import { startTurnTrace, type TurnTrace } from './trace.js'
import { CRASH_RECOVERY_CONTINUATION } from './sessions/session-store.js'
import { MAX_TOOL_RESULT_CHARS, capToolResult, shrinkRunToolResults } from './tool-result-limits.js'
import { OnDemandTools, ON_DEMAND_THRESHOLD, USE_TOOLS, USE_TOOLS_SCHEMA } from './tools-on-demand.js'
export { systemTools } from './system-tools/index.js'
export type * from './loop-events.js'

// Resolved relative to *this file's own location* (via import.meta.url),
// not process.cwd() — the same reasoning core/agent-registry.ts's own
// agentsDir uses. In dev (tsx), this file lives in core/ with agents/ one
// level up, at repo root. In the built dist/, this file is
// dist/core/run-agent.js with dist/agents/**/*.js (tsc-compiled,
// preserving the source tree's shape) one level up from *it* the same
// way — cwd is irrelevant to either case, only "one level up from this
// module" is reliably right in both. skillsDirs/rules don't need this:
// actauth.yml/SKILL.md are plain data copied verbatim into the image (see
// Dockerfile), so they exist at the same cwd-relative path either way; a
// tools/index.ts is real code that only exists compiled, at a different
// relative location, once dist/ is what's actually running.
const agentsRootDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'agents')

// agentsRootDir above is right when agents/ is compiled alongside core/
// into the same dist/ tree (this repo's own reference agents; also this
// repo's own Dockerfile, which copies dist/agents/**/*.js this way) — but
// a project that only *depends on* the published loopengine package has
// no dist/agents/<name> inside node_modules/loopengine at all, just its
// own agents/<name>/ at the project root, found only via process.cwd(),
// the same way loadRules/skillsDirs already resolve their own (data, not
// code) defaults. Tried first since it's this repo's own existing,
// tested behavior; process.cwd() only kicks in when nothing's built
// there to find — so this repo's own agents are unaffected either way.
function resolveAgentCodeDir(name: string, subpath: string, indexRequired: boolean): string {
  const built = join(agentsRootDir, name, subpath)
  const builtExists = indexRequired
    ? existsSync(join(built, 'index.ts')) || existsSync(join(built, 'index.js'))
    : existsSync(built)
  return builtExists ? built : join(process.cwd(), 'agents', name, subpath)
}

// Same "resolved relative to this file's own location" reasoning as
// agentsRootDir above, but system-skills/ is a same-level sibling of
// run-agent.ts itself (both live directly under core/ — see package.json's
// own "files" list), not one level up the way agents/ is, so this one
// stays a direct join with no '..'.
export const systemSkillsDir = join(dirname(fileURLToPath(import.meta.url)), 'system-skills')

// Tools every agent gets (see systemTools' own doc comment) are merged
// in *first*, not last — combined with keeping each name's *last*
// occurrence (a plain Map naturally does this: re-setting an existing
// key overwrites its value without moving it), that means an agent's
// own tool of the same name (config.tools, a subagent, a gateway source)
// always wins over the system default, never the reverse. Also used to
// dedupe the *array itself*, not just resolution at call time — without
// this, a name collision would still show up twice in toolSchemas,
// confusing (or rejected outright by) a real model API.
export function dedupeToolsByName(list: ToolDefinition[]): ToolDefinition[] {
  return [...new Map(list.map((t) => [t.name, t])).values()]
}

export interface ModelContentBlock {
  type: string
  /** text blocks, and thinking blocks (a model's own chain-of-thought,
   * e.g. DeepSeek's `reasoning_content` sibling field, or — if a
   * model-calls/* adapter ever opts into it — Anthropic's own `thinking`
   * content block). Reuses this same field rather than adding a
   * thinking-only one, since both are just "a string of the model's own
   * words." Carried opaquely: loopengine never reads or reasons about
   * this text itself, only round-trips it back verbatim on the next
   * request that includes this message — some reasoning-mode providers
   * (DeepSeek's thinking mode, confirmed live; Anthropic's extended
   * thinking, documented the same way) reject the request outright if a
   * prior turn's reasoning gets silently dropped on the way back in,
   * once the conversation has tool_calls in it. */
  text?: string
  /** tool_use blocks: this call's own id (referenced by a later tool_result). */
  id?: string
  /** tool_use blocks. */
  name?: string
  /** tool_use blocks. */
  input?: Record<string, unknown>
  /** tool_result blocks: id of the tool_use block this result answers. */
  tool_use_id?: string
  /** tool_result blocks: the tool's output (or denial/error message). */
  content?: string
  /** tool_result blocks: true if the tool call failed or was denied. */
  is_error?: boolean
  /** Provider data carried opaquely and sent back to the same provider,
   * e.g. an 'openai_reasoning' block's encrypted reasoning item (see
   * model-calls/openai-model-call.ts). Never shown to a model as text. */
  data?: string
  /** tool_result blocks: the actauth decision's own reason this call was
   * allowed (e.g. "matched rule '...'"). Extra metadata riding alongside
   * `content`, not folded into it — every model-calls/* adapter
   * explicitly whitelists which fields it forwards to a real model API,
   * so this never reaches the model, only a caller (the playground)
   * inspecting stored history directly. */
  reason?: string
}

export interface ModelResponse {
  stop_reason: string
  content: ModelContentBlock[]
  /** Tokens this call used, when the provider reports them — recorded
   * per call by core/usage.ts if a usage sink is configured.
   * `input_tokens` is total input tokens; `cached_input_tokens` is the
   * subset served from the provider's prompt cache, when reported. */
  usage?: { input_tokens: number; output_tokens: number; cached_input_tokens?: number }
  /** The model that answered, when it isn't the agent's own (a fallback,
   * core/model-fallback.ts), and why that one was used. */
  model?: { provider?: string; model?: string }
  fallback?: { from: { provider?: string; model?: string }; reason: string }
}

/** loopengine's own conversation-message type — a superset of
 * budget.ts's own `{role, content: string}`: `content` can also be a
 * `ModelContentBlock[]`, the same block shape `ModelResponse.content`
 * already used, so a model's tool_use requests and this loop's
 * tool_result replies round-trip with real per-call identity
 * (`tool_use_id`) instead of being flattened into prose. Plain-string
 * content (a user's message, a skill's injected body, a synthetic
 * compaction note) is just as valid — nothing requires every message to
 * be block-structured. */
export interface Message {
  role: string
  content: string | ModelContentBlock[]
}

/** Swap the Anthropic SDK in here — this is the only seam a real API call needs. */
export type ModelCall = (messages: Message[], system: string, tools: ToolSchema[]) => Promise<ModelResponse>

export interface RunAgentOptions {
  /** A test run (a new workflow's first): every tool that changes
   * something asks first, whatever its own permission says, so trying it
   * never sends, pays or posts on its own. A tool set to Never still never
   * runs; one that only reads runs as usual. */
  askBeforeChanges?: boolean
  /** Stops the run: it ends at the next safe point (a model call in flight
   * is let go, tool calls still running get an error result) with
   * stopReason 'aborted'. A disconnected client, say. */
  signal?: AbortSignal
  /** Emitted at each loop step for callers that want visibility (logging, UI, tests) —
   * see loop-events.ts's own header comment for why this is a single typed
   * union rather than a string name plus untyped detail. Default: no-op. */
  onEvent?: (event: LoopEvent) => void
  /** The ActAuth tenant this call runs as — feeds the Gate's scope, so it
   * governs which rules apply. runAgent() never sees a request, so it
   * can't call AgentConfig.tenantFor itself; adapters/http.ts resolves it
   * per request and passes the result here. Default `'default'`, same as
   * omitting it — every standalone/CLI caller (which never has a request
   * to resolve tenantFor from) gets that default automatically. */
  tenant?: string
  /** Who the run is for, in the caller's own terms (see customer-id.ts):
   * passed to guards and reply checks, kept on each tool call that runs
   * (so guards can count what one customer got), on audit events, and
   * scopes `system_memory` strictly to this customer. */
  customerId?: string
  /** Controls shared agent memory access when `customerId` is unset:
   * - `'shared'`: allow reading/writing shared agent memory (default for CLI,
   *   scheduled/Run-now/webhook runs, authenticated Console admin chat, and
   *   standalone library calls without an HTTP channel).
   * - `'anonymous'`: fail-closed isolation for unidentified HTTP/chat API callers
   *   without `customer_id` — exposes only read-only human-authored operator facts
   *   and refuses memory writes so separate anonymous callers never leak data.
   * Defaults to `'anonymous'` on `channel: 'http' | 'http_stream'` when `customerId`
   * is unset unless the caller explicitly passes `'shared'`. */
  memoryAccess?: 'shared' | 'anonymous'
  /** This call's own session id (the *raw* one — see adapters/http.ts's
   * own rawSessionId/storageSessionId distinction, this is the former),
   * if the caller has one. runAgent() never sees a request or a
   * SessionStore itself, so it can't derive this on its own — passed
   * through purely so a pending ask_user question can be tagged with
   * which session raised it (see system-tools/ask_user.ts's own
   * PendingQuestion.sessionId), letting a caller list/answer questions
   * scoped to one conversation instead of every one this process has ever
   * seen. Omitted (a standalone script, most CLI usage) just means a
   * pending question can't be session-scoped — still fine, it's still
   * agent-scoped either way. */
  sessionId?: string
  /** Which channel this call is on — checked below against `'http'`,
   * the only value `AgentConfig.httpNotifier` ever matches (see that
   * field's own doc comment). Omitted (a standalone script, a bespoke
   * dispatcher with no fixed channel identity) means `httpNotifier` is
   * never consulted at all — `approver` below is the only thing that
   * applies. */
  channel?: ApproverChannel
  /** This call's own default Approver for 'ask' decisions, when
   * `AgentConfig.httpNotifier` doesn't supply one (only possible on the
   * `http` channel, and only when it lists `'approval'`) — the seam an
   * adapter uses to pick whichever approver actually fits its own channel
   * (ConsoleApprover for a real terminal, a fresh WebchatApprover per
   * streamed turn, a WebhookApprover for a background dispatcher,
   * ...) without every agent needing to hardcode one itself. `http`'s own
   * `httpNotifier`, if it covers `'approval'`, still wins outright over
   * this — the agent author's own explicit choice *for that channel*
   * beats whatever the adapter would otherwise default to (see Gate
   * construction below) — `cli`/`http_stream` have no such override at
   * all, so this is the only thing that ever applies there. Default, if
   * neither is given: actauth's own ConsoleApprover, same as always.
   *
   * Can be a DurableApprover (WebhookApprover, ...) instead of a live
   * one — see HUMAN_IN_THE_LOOP.md. A background/cron dispatcher calling
   * runAgent() directly is exactly this same kind of caller, and should
   * pass its own durable default here the same way adapters/http.ts's
   * stream route passes a fresh WebchatApprover. */
  approver?: Approver
  /** Fired the instant the system ask_user tool registers a new pending
   * question — this is the seam that decides between a real, answerable
   * pending question (something adapters/http.ts's own /questions REST
   * endpoints, or an SSE push, can resolve later) and a blocking terminal
   * prompt with nowhere else to go (see system-tools/ask_user.ts's own
   * promptOnConsole).
   *
   * Deliberately its own option, not inferred from onEvent above —
   * onEvent means "please tell me about loop events" (adapters/cli.ts
   * passes one purely to log them), not "I have a way to actually answer
   * a question later." Conflating the two was a real bug: it made a
   * plain `loopengine run` hang forever registering an unanswerable
   * question instead of just prompting in the terminal it's already
   * attached to — confirmed live before this existed. Only an adapter
   * that genuinely has an answering mechanism (adapters/http.ts, for both
   * its routes) should pass this. */
  onQuestionPending?: (question: PendingQuestion) => void
  /** A test run (a workflow's eval cases, web/workflow-evidence.ts):
   * only calls that just read (a tool marked `safe`, or isSafeTool) and
   * that its rules allow are made. Every other call (anything that sends,
   * writes or changes something, one that would need approval, the
   * schedule tools) isn't made and isn't asked about: the model gets
   * the reply that call got in the run the case came from (`replay`,
   * the same tool with the same input), else a note to assume it worked,
   * and carries on, so a test never touches the outside world and still
   * reaches a result. `true` is a test run with nothing to replay. */
  evalMode?: boolean | EvalModeOptions
  /** Nobody is watching this run (core/unattended.ts): a final reply that
   * asks the person something is sent back for the agent to make the
   * call (the tool, or system_ask_user) instead. */
  unattended?: boolean
  /** The workflow skill this call runs, its instructions already in the
   * message (core/workflows.ts's workflowRunMessage): left out of the
   * skill index, so the model doesn't spend a turn loading what it has,
   * and a Skill call for it anyway gets a line saying so, not the body a
   * second time. */
  runningSkill?: string
  /** Only these of the agent's tools are offered (a workflow's run: the
   * tools it uses, core/workflows.ts's workflowToolNames), besides the
   * built-in ones. A call to another gets an error naming those it has.
   * Not set: every tool. */
  onlyTools?: string[]
  /** Whoever started this run handles its decisions (a workflow run
   * started with "decisions": "callback"): `approver` and
   * `questionHandler` apply even on the `http` channel, the agent's
   * messaging settings (httpNotifier) are never consulted, and their run
   * started/finished messages aren't sent. */
  callerDecides?: boolean
  /** This call's own default QuestionHandler — question-side sibling of
   * `approver` above, same precedence (`AgentConfig.httpNotifier`, when it
   * covers `'question'` on the `http` channel, still wins outright over
   * this) and the same `LiveQuestionHandler | DurableQuestionHandler`
   * union `approver` itself is, duck-typed the same way (see
   * `isDurableQuestionHandler`). Default, if neither this nor
   * `httpNotifier` supplies one: `new CliQuestionHandler()` — same role
   * `new ConsoleApprover()` plays for `approver`.
   *
   * One real, current asymmetry versus `approver`: only the *durable*
   * half of this union is actually wired into the loop below — a
   * `system_ask_user` call only ever consults this field to decide
   * live-vs-durable; the live case still always falls through to
   * `onQuestionPending`/the tool's own independent live resolution
   * (unchanged from before this field existed), never actually calling
   * a live `QuestionHandler` resolved here. See HUMAN_IN_THE_LOOP.md's
   * "Durable questions" section for why: fully wiring the live half too
   * would mean moving system_ask_user's answer-collection inline into
   * this loop (changing today's batching semantics — right now a
   * pending question is deferred past the whole tool_use batch scan,
   * unlike a live approval) and a breaking change to createAskUserTool's
   * own signature — deliberately deferred rather than done half-carefully
   * here. */
  questionHandler?: QuestionHandler
}

export interface RunAgentResult {
  /** Final assistant text for this turn. */
  text: string
  /** Full conversation so far, including this turn — pass back in as
   * `history` on the next call to continue the conversation. Opaque to
   * the caller: store/transmit it, don't inspect or mutate it. */
  history: Message[]
  /** Exactly what this turn added — safe to durably append regardless of
   * whether compaction.ts's own recovery reshaped `history` mid-turn. A caller
   * that persists conversations (see session-store.ts) should use this
   * instead of diffing `history` by length against what it loaded: that
   * only works if `history` only ever grows, which stops being true the
   * moment recovery can shrink/rewrite it, not just extend it. */
  newMessages: Message[]
  /** Set when the loop stopped for a reason other than the model
   * producing a final answer with no more tool_use blocks — `text` in
   * either case is a synthetic notice, not something the model said.
   * Absent on a normal finish.
   *
   * 'max_turns': hit config.maxTurns without a final answer.
   *
   * 'denied': a human denied at least one requested tool call this turn
   * (see actauth's own 'ask'/'deny' decisions) — the loop stops right
   * there instead of feeding "denied: ..." back to the model and letting
   * it keep going on its own, the same way Claude Code itself stops an
   * entire pending batch rather than quietly carrying out the parts you
   * didn't object to. A denial cancels the *whole* turn's batch, not
   * just the call(s) that were themselves denied — any other call the
   * model requested in the same turn, even one already approved, never
   * runs either (see the loop's own body); it gets a "skipped", not a
   * "denied", tool_result, since it was never evaluated against its own
   * rule.
   *
   * 'pending_approval' / 'pending_question': at least one requested tool
   * call is durably pending a DurableApprover decision, or at least one
   * `system_ask_user` call is durably pending a DurableQuestionHandler
   * answer (see HUMAN_IN_THE_LOOP.md) — same "the whole batch stops here"
   * shape as 'denied', except this isn't a rejection: any already-run
   * sibling call in the same batch still ran (see the loop's own
   * bucket-then-execute), captured in `pending.resultsSoFar`, and the
   * turn resumes later via resumeAgent() once every pendingId in
   * `pending.outstanding` is resolved — not by sending another message
   * the way 'denied' recovers. A batch can mix both kinds (a gated tool
   * call and an `system_ask_user` call in the same model response) — both
   * land in the same `pending.outstanding`, since the one dangling
   * assistant tool_use message can only ever get one completing
   * tool_result message; `stopReason` reports 'pending_approval' for that
   * mixed case too (only a batch with *no* approval items at all reports
   * 'pending_question'). `newMessages` ends at the dangling assistant
   * tool_use message, same crash-recovery shape session-store.ts's own
   * hasUnresolvedToolCall already detects — entered on purpose here,
   * not by accident. runAgent() does no I/O (see this module's own
   * header comment): turning `pending` into a durable TurnCheckpoint
   * (core/durable-approvals.ts) is the caller's job. */
  stopReason?: 'max_turns' | 'denied' | 'pending_approval' | 'pending_question' | 'aborted' | 'repeated_error' | 'spend_cap'
  /** Set only when stopReason is 'pending_approval' or 'pending_question'. */
  pending?: {
    /** tool_result blocks already computed this batch — safely
     * auto-allowed calls that ran immediately despite a gated/asked
     * sibling still being outstanding. Not yet pushed into `newMessages`/
     * `history`: incomplete until every outstanding item below is
     * resolved too, and a real model API expects one complete
     * tool_result message per assistant tool_use message, not a partial
     * one now and a follow-up later. */
    resultsSoFar: ModelContentBlock[]
    /** One entry per tool call still awaiting a durable decision, keyed
     * by the pendingId its DurableApprover/DurableQuestionHandler handed
     * out — what an incoming resolution actually names. `kind`
     * distinguishes which of the two this is — for 'question', `args` is
     * `{ question, options }` and `reason` is the question text itself
     * (there's no separate ActAuth "reason" for a question the way there
     * is for a gated tool call's decision). */
    outstanding: PendingItem[]
  }
}

/** One requested call still awaiting a durable decision — either a gated
 * tool call (`kind: 'approval'`) or a `system_ask_user` call (`kind:
 * 'question'`), unified into one array so a batch mixing both shares
 * exactly one checkpoint (see RunAgentResult.stopReason's own doc
 * comment for why that has to be true). */
export interface PendingItem {
  kind: 'approval' | 'question'
  toolUseId: string
  tool: string
  args: Record<string, unknown>
  pendingId: string
  reason: string
  /** Optional rich approval preview from ToolDefinition.preview(). */
  preview?: ToolPreview
}

const TOOL_PREVIEW_TIMEOUT_MS = 3_000

type PreviewAwareDurableApprover = {
  requestDurableApproval(
    tool: string,
    args: Record<string, unknown>,
    scope: Scope,
    reason: string,
    pendingId?: string,
    preview?: ToolPreview,
  ): { pendingId: string }
}

type PreviewAwareLiveApprover = {
  requestApproval(
    tool: string,
    args: Record<string, unknown>,
    scope: Scope,
    reason: string,
    preview?: ToolPreview,
  ): Promise<boolean>
}

/** Wraps an Approver for Gate while preserving actauth's `isDurableApprover`
 * duck-typing. When a ToolPreview was computed for the current `'ask'` call,
 * forwards it as an optional extra parameter; when omitted, calls the inner
 * approver with its exact original 4 arguments. */
function wrapApproverWithPreview(
  approver: Approver,
  getPreview: () => ToolPreview | undefined,
  hooks?: {
    onRequested?: (info: { tool: string; args: Record<string, unknown>; scope: Scope; reason: string; pendingId?: string; preview?: ToolPreview }) => void
    onResolved?: (info: { tool: string; args: Record<string, unknown>; scope: Scope; reason: string; decision: 'approve' | 'deny' }) => void
  },
): Approver {
  if ('requestDurableApproval' in approver && typeof approver.requestDurableApproval === 'function') {
    const inner = approver as unknown as PreviewAwareDurableApprover
    return {
      requestDurableApproval(tool: string, args: Record<string, unknown>, scope: Scope, reason: string) {
        const preview = getPreview()
        const res = preview
          ? inner.requestDurableApproval(tool, args, scope, reason, undefined, preview)
          : inner.requestDurableApproval(tool, args, scope, reason)
        hooks?.onRequested?.({ tool, args, scope, reason, pendingId: res.pendingId, preview })
        return res
      },
    } as unknown as Approver
  }
  const inner = approver as unknown as PreviewAwareLiveApprover
  return {
    async requestApproval(tool: string, args: Record<string, unknown>, scope: Scope, reason: string) {
      const preview = getPreview()
      hooks?.onRequested?.({ tool, args, scope, reason, preview })
      const approved = await (preview
        ? inner.requestApproval(tool, args, scope, reason, preview)
        : inner.requestApproval(tool, args, scope, reason))
      hooks?.onResolved?.({ tool, args, scope, reason, decision: approved ? 'approve' : 'deny' })
      return approved
    },
  } as unknown as Approver
}

/** Runs `tool.preview()` with a tight timeout and error isolation so a slow
 * or failing preview never blocks or crashes an approval flow. */
async function computeToolPreview(
  tool: ToolDefinition,
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolPreview | undefined> {
  if (!tool.preview) return undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const ac = new AbortController()
  const onOuterAbort = () => ac.abort()
  ctx.signal?.addEventListener('abort', onOuterAbort, { once: true })
  try {
    const raw = await Promise.race([
      Promise.resolve().then(() => tool.preview!(input, { ...ctx, signal: ac.signal })),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => {
          ac.abort()
          resolve(undefined)
        }, TOOL_PREVIEW_TIMEOUT_MS)
        timer.unref?.()
      }),
    ])
    return sanitizeToolPreview(raw)
  } catch (err) {
    console.error(`[loopengine] tool.preview failed for '${tool.name}':`, err instanceof Error ? err.message : String(err))
    return undefined
  } finally {
    if (timer) clearTimeout(timer)
    ctx.signal?.removeEventListener('abort', onOuterAbort)
  }
}

/** budget.ts/compaction.ts only ever need a flat string per message to
 * estimate token usage — neither needs to understand tool_use/tool_result
 * structure, so this is a one-way, read-only projection, never something
 * that needs to be un-projected back. */
/** What a call is reminded of once the conversation is past its soft
 * context limit (budget.ts). */
/** How many times a reply cut off at the model's output limit is
 * continued (or a cut-off tool call asked again) before the run gives up
 * and says so. */
/** How long a tool call may run by default (AgentConfig.toolTimeoutMs,
 * ToolDefinition.timeoutMs). */
export const DEFAULT_TOOL_TIMEOUT_MS = 5 * 60_000

/** `promise`, or a rejection as soon as `signal` fires. */
function untilStopped<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(new Error('the run was stopped'))
  return new Promise<T>((resolve, reject) => {
    const onStop = () => reject(new Error('the run was stopped'))
    signal.addEventListener('abort', onStop, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onStop))
  })
}

/** The same call (tool and input) failing with the same error this many
 * times in a row: its result says to stop repeating it; and this many,
 * the run stops (stopReason 'repeated_error'). */
export const REPEATED_ERROR_WARN = 3
export const REPEATED_ERROR_STOP = 5

export const MAX_CONTINUATIONS = 2
const CONTINUE_CUT_REPLY = 'Your reply was cut off at the output limit. Continue exactly where it stopped: no repeating, no preamble.'
const REDO_CUT_TOOL_CALL = 'Your reply was cut off at the output limit in the middle of a tool call, so the call was not made. Make it again, with shorter arguments if you can.'
const CUT_OFF_NOTE = '\n\n[Cut off: this reply reached the model\'s output limit.]'

/** A response's text: every text block, in order. */
function textOf(content: ModelContentBlock[]): string {
  return content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('')
}

export const BUDGET_REMINDER = 'This conversation is getting close to its context limit. Wrap up the current step concisely, and ask tools for no more than you need.'

/** `messages` with `text` added to the last one, a user message, as a
 * copy: what's sent to the model, never what's kept. */
export function withReminder(messages: Message[], text: string): Message[] {
  const last = messages.at(-1)
  if (!last || last.role !== 'user') return [...messages, { role: 'user', content: text }]
  const content = typeof last.content === 'string' ? `${last.content}\n\n${text}` : [...last.content, { type: 'text', text }]
  return [...messages.slice(0, -1), { ...last, content }]
}

function flattenForBudget(message: Message): BudgetMessage {
  if (typeof message.content === 'string') return { role: message.role, content: message.content }
  const text = message.content
    .map((block) => {
      if (block.type === 'text' || block.type === 'thinking') return block.text ?? ''
      if (block.type === 'tool_use') return `[tool_use ${block.name}(${JSON.stringify(block.input)})]`
      if (block.type === 'tool_result') {
        return `[tool_result for ${block.tool_use_id}]${block.is_error ? ' ERROR' : ''}: ${block.content ?? ''}`
      }
      return `[${block.type}]`
    })
    .join('\n')
  return { role: message.role, content: text }
}

interface RawYamlRule {
  name?: string
  scope: string
  tool: string
  decision: Decision
  when?: Condition
}

/** Parses a loopengine actauth.yml — same shape as examples/actauth.yml
 * in the actauth package, except each rule's `scope` only needs
 * tenant/environment (a wildcard/wildcard, wildcard/staging, or
 * acme-corp/production pair, say) — the agent segment is appended
 * automatically from AgentConfig.name, then handed to actauth's own
 * RuleSet.fromRaw (not fromYamlFile, which
 * expects the full 3-segment scope already baked into the file). A
 * per-agent actauth.yml (this repo's own convention: one file, one
 * agent, path derived from the agent's own name — see
 * agents/customer-service/actauth.yml) can only ever describe rules for
 * that one agent anyway, so repeating its name in every single rule is
 * exactly the kind of boilerplate skillsDirs/rules/tools' own defaults
 * already avoid elsewhere in this file. */
function loadYamlRules(path: string, agentName: string): RuleSet {
  const raw = (parseYaml(readFileSync(path, 'utf8')) ?? {}) as { default_decision?: Decision; rules?: RawYamlRule[] }
  // A rule already ending in /<agentName> — the old, full 3-segment habit,
  // or examples/actauth.yml copied verbatim — is left alone rather than
  // getting a second, invalid segment appended; only the new 2-segment
  // (tenant/environment) form actually needs the suffix.
  const rules = (raw.rules ?? []).map((r) => ({
    ...r,
    scope: r.scope.endsWith(`/${agentName}`) ? r.scope : `${r.scope}/${agentName}`,
  }))
  return SafeRuleSet.from(RuleSet.fromRaw({ default_decision: raw.default_decision, rules }))
}

/** Resolves AgentConfig.rules the same way skillsDirs resolves its own
 * default: an inline array is used as-is (full 3-segment scopePattern,
 * unchanged — see loadYamlRules for why only the YAML form gets the
 * agent segment auto-appended); omitted entirely defaults to
 * `agents/<name>/actauth.yml`, this repo's own folder-form convention.
 * Unlike skillsDirs, a missing *default* file falls back to an empty
 * ruleset rather than propagating the raw ENOENT — permissions failing
 * shouldn't crash the whole call. That fallback defaults to `'deny'`, not
 * the inline-array form's `'ask'`: no `actauth.yml` at all means this
 * agent's permission story was never actually written, which is a
 * stricter unknown than "written, but this one tool has no rule" — 'ask'
 * still runs an Approver that could auto-approve, while 'deny' refuses
 * outright until real rules exist. `defaultDecision`, if set, still wins
 * over that. An *explicitly* given path that doesn't exist is a real
 * configuration bug, though, and still throws — only the silent, implicit
 * default gets this forgiveness.
 *
 * Exported (alongside loadDefaultTools below) so adapters/http.ts's
 * GET /agents/:name/config route can show the same rules runAgent() would
 * actually enforce, not a re-derived guess at them. */
export function loadRules(config: AgentConfig): RuleSet {
  if (Array.isArray(config.rules)) return new SafeRuleSet(config.rules, config.defaultDecision ?? 'ask')

  const usingDefaultPath = config.rules === undefined
  const path = config.rules ?? `agents/${config.name}/actauth.yml`
  try {
    return loadYamlRules(path, config.name)
  } catch (err) {
    if (usingDefaultPath && (err as NodeJS.ErrnoException).code === 'ENOENT') {
      return new SafeRuleSet([], config.defaultDecision ?? 'deny')
    }
    throw err
  }
}

/** Resolves AgentConfig.tools the same way loadRules resolves its own
 * default: an explicit array (including `[]`) is used as-is; omitted
 * entirely defaults to importing `agents/<name>/tools/index.{ts,js}`
 * (this repo's own aggregation-file convention — see
 * `agents/customer-service/tools/index.ts`) and using its exported
 * `tools`. A missing file there is not an error — a flat-file agent with
 * no tools folder at all (or one merging in dynamically-loaded tools, like
 * `agents/file-agent/index.ts`'s Composio ones, so it can't just rely on
 * this default) just gets `[]`, same as if it had explicitly set that. A
 * module that *does* exist but throws while importing, or doesn't export
 * `tools` at all, is a real bug and is not swallowed. */
async function loadToolsFromDir(toolsDir: string): Promise<ToolDefinition[]> {
  for (const indexName of ['index.ts', 'index.js']) {
    const indexPath = join(toolsDir, indexName)
    if (!existsSync(indexPath)) continue
    const version = createHash('sha256').update(readFileSync(indexPath)).digest('hex').slice(0, 16)
    const mod = (await import(`${pathToFileURL(indexPath).href}?v=${version}`)) as { tools?: ToolDefinition[] }
    if (!Array.isArray(mod.tools)) {
      throw new Error(`${indexPath} does not export a 'tools' array — every agents/<name>/tools/index file must.`)
    }
    return mod.tools
  }
  return []
}

export async function loadDefaultTools(config: AgentConfig): Promise<ToolDefinition[]> {
  // MCP apps' tools (core/mcp/mcp-runtime.ts) have no files in tools/,
  // but are the agent's own tools all the same, so they come with it.
  return [...(await loadToolsFromDir(resolveAgentCodeDir(config.name, 'tools', true))), ...(await loadMcpAppTools(agentDirFor(config), config.name))]
}

/** Every file under a hooks folder, with its size and change time: what
 * a loaded hooks module was built from. */
function hooksFingerprint(hooksDir: string): Map<string, string> {
  const files = new Map<string, string>()
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.isFile()) {
        const st = statSync(path)
        files.set(path, `${st.size}:${st.mtimeMs}`)
      }
    }
  }
  walk(hooksDir)
  return files
}

/** Hooks are guards (a refund cap, a redaction), so a change on disk must
 * never be silently missed or silently kept running. Node caches a module
 * for the life of the process, so each hooks folder is loaded once per
 * version of its files, through a fresh URL for its index. That picks up
 * a hook added or removed (an app added or removed: the index
 * changes, the hook files are new paths or no longer imported). A hook file
 * changed in place can't be reloaded that way (its own URL is cached), so
 * then every run fails, saying to restart the server, until it is. */
const loadedHooks = new Map<string, { files: Map<string, string>; hooks: Promise<AgentHooks | undefined> }>()
/** Every hook file each folder has ever loaded in this process, with the
 * version it had: one removed and later put back changed is still the old
 * module to Node, so it counts as changed in place too. */
const everLoadedHooks = new Map<string, Map<string, string>>()

/** Loads deterministic lifecycle hooks from `agents/<name>/hooks/index.{ts,js}`
 * (mirroring `loadToolsFromDir`, for hooks too). A missing
 * hooks folder is fine (returns undefined); a module that exists but
 * exports neither an `AgentHooks` object nor an array of them, or an array
 * with anything but hook objects in it, throws, so a guard is never
 * dropped silently. */
async function loadHooksFromDir(hooksDir: string): Promise<AgentHooks | undefined> {
  const indexPath = ['index.ts', 'index.js'].map((n) => join(hooksDir, n)).find((p) => existsSync(p))
  if (!indexPath) {
    loadedHooks.delete(hooksDir)
    return undefined
  }
  const files = hooksFingerprint(hooksDir)
  const before = loadedHooks.get(hooksDir)
  if (before && before.files.size === files.size && [...files].every(([path, stamp]) => before.files.get(path) === stamp)) return before.hooks
  const seen = everLoadedHooks.get(hooksDir) ?? new Map<string, string>()
  {
    const changedInPlace = [...files].filter(([path, stamp]) => path !== indexPath && seen.has(path) && seen.get(path) !== stamp)
    if (changedInPlace.length) {
      throw new Error(`hook file${changedInPlace.length > 1 ? 's' : ''} ${changedInPlace.map(([p]) => p).join(', ')} changed since this server loaded ${changedInPlace.length > 1 ? 'them' : 'it'}: restart the server to load the new version (runs for this agent are refused until then, so an old guard never keeps running).`)
    }
  }
  const version = createHash('sha256').update(JSON.stringify([...files].sort())).digest('hex').slice(0, 16)
  const hooks = (async () => {
    const mod = (await import(`${pathToFileURL(indexPath).href}?hooks-version=${version}`)) as { hooks?: unknown }
    if (Array.isArray(mod.hooks)) {
      const bad = mod.hooks.findIndex((h) => typeof h !== 'object' || h === null || Array.isArray(h))
      if (bad >= 0) throw new Error(`${indexPath}: hooks[${bad}] isn't a hooks object (an export name that doesn't match?) — refusing to run without it.`)
      return composeHooks(...(mod.hooks as AgentHooks[]))
    }
    if (mod.hooks && typeof mod.hooks === 'object') return mod.hooks as AgentHooks
    throw new Error(`${indexPath} does not export a 'hooks' object or array — every agents/<name>/hooks/index file must.`)
  })()
  loadedHooks.set(hooksDir, { files, hooks })
  for (const [path, stamp] of files) seen.set(path, stamp)
  everLoadedHooks.set(hooksDir, seen)
  return hooks
}

/** The newest change time of any file under `dir`. */
function newestChange(dir: string): number {
  let newest = 0
  for (const stamp of hooksFingerprint(dir).values()) newest = Math.max(newest, Number(stamp.split(':')[1]))
  return newest
}

/** Loads the agent's on-disk hooks (`agents/<name>/hooks/index.{ts,js}` for
 * top-level agents, or `<subagentDir>/hooks/index.{ts,js}` for subagents).
 * Installs and uninstalls write the project's own folder. When this runs
 * compiled (a dist/ copy of the agents next to core/, as under `npm
 * start`), that copy is what plain Node can load, so it's used; but if the
 * project's folder changed after it was built, a guard there would be
 * missed (or a removed one kept), so runs fail, saying to rebuild. */
export async function loadDefaultHooks(config: AgentConfig): Promise<AgentHooks | undefined> {
  const dir = agentDirFor(config)
  if (dir !== agentDir(config.name)) return loadHooksFromDir(join(dir, 'hooks'))
  const own = join(process.cwd(), 'agents', config.name, 'hooks')
  const built = join(agentsRootDir, config.name, 'hooks')
  const hasIndex = (d: string) => existsSync(join(d, 'index.ts')) || existsSync(join(d, 'index.js'))
  if (built === own) return loadHooksFromDir(own)
  if (!hasIndex(built)) {
    // No built copy: the project's own folder. That's the normal case for
    // a project using loopengine from npm (no dist/agents there), run with
    // tsx. Only plain Node, which can't load .ts hooks, fails, and then it
    // says what to do.
    try {
      return await loadHooksFromDir(own)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'ERR_MODULE_NOT_FOUND' || code === 'ERR_UNKNOWN_FILE_EXTENSION') {
        throw new Error(`agents/${config.name}/hooks can't be loaded by this server (${code}): rebuild (npm run build) and restart, or run it with tsx (runs for this agent are refused until then).`)
      }
      throw err
    }
  }
  if (existsSync(own) && newestChange(own) > newestChange(built)) {
    throw new Error(`agents/${config.name}/hooks changed after the build this server runs from: rebuild (npm run build) and restart, so its hooks are the ones on disk (runs for this agent are refused until then).`)
  }
  return loadHooksFromDir(built)
}

/** Composes an agent's on-disk hooks (agents/<name>/hooks/) with any
 * inline `config.hooks` so both run together on turns and durable approvals. */
export async function resolveAgentHooks(config: AgentConfig): Promise<AgentHooks | undefined> {
  return composeHooks(await loadDefaultHooks(config), config.hooks)
}

/** Every other folder-form default in this file (loadDefaultTools,
 * loadRules, the skillsDirs default below) resolves against
 * `agents/<name>/` — correct for a top-level agent, where that's exactly
 * where its module lives, but wrong for a subagent: its `config` only
 * carries its own bare name (e.g. 'billing-agent'), not the nested folder
 * loadSubagentAsTools actually found it in
 * (`agents/support-orchestrator/subagents/billing-agent/`). Left alone,
 * an omitted `tools`/`rules`/`skillsDirs` on a subagent would silently
 * resolve against `agents/billing-agent/...` instead — empty, if no such
 * top-level folder exists, or worse, some *unrelated* top-level agent's
 * tools/rules/skills, if one happens to share the same name.
 *
 * This patches exactly those three fields — only when the subagent's own
 * config left them unset — to resolve against `dir`, its real folder,
 * before it's ever handed to agentAsTool/runAgent. An explicit value on
 * the subagent's own config (its author opted out on purpose) is always
 * left untouched. `rules` gets the same "missing file is fine, empty
 * deny-everything ruleset" fallback loadRules's own default path gets —
 * computed here instead of left to loadRules, since leaving `rules`
 * unset would have it fall through to loadRules's *own* (wrong,
 * name-based) default path instead of this one.
 *
 * `gateway-tools.yml` (see gateway-tools.ts) gets the same dir-correctness
 * fix, but merged in unconditionally rather than gated on `tools` being
 * unset — same reasoning loadSubagentAsTools' own unconditional merge into
 * the top-level tools line has: gateway-registered tools are an
 * operator/admin concern, distinct from hand-written `tools`, so setting
 * `tools` explicitly shouldn't opt a subagent out of its own
 * gateway-tools.yml the way it opts out of the tools/ folder default. */
async function resolveSubagentConfig(config: AgentConfig, dir: string): Promise<AgentConfig> {
  const resolved = { ...config }

  const baseTools = resolved.tools === undefined ? [...(await loadToolsFromDir(join(dir, 'tools'))), ...(await loadMcpAppTools(dir, config.name))] : resolved.tools
  resolved.tools = [...baseTools, ...(await loadGatewayToolsFromDir(dir))]

  if (resolved.rules === undefined) {
    const rulesPath = join(dir, 'actauth.yml')
    if (existsSync(rulesPath)) {
      resolved.rules = rulesPath
    } else {
      resolved.rules = []
      resolved.defaultDecision = resolved.defaultDecision ?? 'deny'
    }
  }

  if (resolved.skillsDirs === undefined) {
    resolved.skillsDirs = [join(dir, 'skills')]
  }

  setAgentDir(resolved, dir)
  return resolved
}

/** Auto-loads agents/<name>/subagents/<child>/index.{ts,js} — each one a
 * full AgentConfig, wrapped with agentAsTool and merged into `config`'s
 * own tools, no import or AgentConfig.tools edit required. Unlike
 * loadDefaultTools, this always runs regardless of whether `config.tools`
 * was left to its own default or set explicitly — see AgentConfig.tools's
 * own doc comment for why subagents are a distinct concern from
 * hand-written tools. A missing subagents/ folder is just `[]`, same
 * missing-is-fine treatment tools/ and skills/ get; a subdirectory with
 * neither index.ts nor index.js is skipped, same as resolveModulePath's
 * own handling in discover-agents.ts.
 *
 * Each subagent is loaded via loadAgentModule — the same per-module
 * resolution discoverAgents itself uses — then patched by
 * resolveSubagentConfig (see its own doc comment for why) before being
 * wrapped. Its own `config` goes through this exact same function again
 * the next time *it* runs (inside agentAsTool's execute, via runAgent).
 * That's what makes nesting (a subagent with its own subagents/ folder)
 * work with no extra recursion code: it's just this function being
 * called again, one level down. A folder can't be its own ancestor, so
 * this can't cycle the way a hand-wired agentAsTool(getEntry(...)) call
 * elsewhere could. */
export async function loadSubagentAsTools(config: AgentConfig): Promise<ToolDefinition[]> {
  const subagentsDir = resolveAgentCodeDir(config.name, 'subagents', false)
  if (!existsSync(subagentsDir)) return []

  const tools: ToolDefinition[] = []
  for (const dirent of readdirSync(subagentsDir, { withFileTypes: true })) {
    if (!dirent.isDirectory()) continue

    const dir = join(subagentsDir, dirent.name)
    const indexPath = ['index.ts', 'index.js'].map((n) => join(dir, n)).find((p) => existsSync(p))
    if (!indexPath) continue

    const label = `agents/${config.name}/subagents/${dirent.name}/index`
    const subagent = await loadAgentModule(indexPath, label)
    const subagentConfig = await resolveSubagentConfig(subagent.config, dir)
    tools.push(agentAsTool(subagentConfig, subagent.createModelCall))
  }
  return tools
}

/** Everything a turn needs that depends only on `config`/`options`, not on
 * this specific call's messages — shared, unchanged, between a fresh
 * runAgent() call and a resumeAgent() one, which is exactly why it's
 * split out: both build one of these once, then hand it to runLoop below
 * along with whatever messages/starter message is actually theirs. */
interface TurnContext {
  /** The input screen's mode, and whether this turn flagged anything. */
  screen: { mode: InputScreenMode; flagged: boolean }
  untrustedSources: Set<string>
  ownRules: RuleSet
  askBeforeChanges: boolean
  memoryCfg: ResolvedMemoryConfig
  memoryTool?: ToolDefinition
  /** RunAgentOptions.customerId: who the run is for. */
  customerId?: string
  /** The agent's config, for the spend check before each model call. */
  config: AgentConfig
  modelCall: ModelCall
  /** The most of one tool result the model is shown (tool-result-limits.ts). */
  maxToolResult: number
  log: (event: LoopEvent) => void
  scope: Scope
  sessionId: string | undefined
  skillGarden: SkillGarden
  runningSkill: string | undefined
  /** A skill's files besides SKILL.md (for the Skill tool's result). */
  skillFolderFiles: (name: string) => string[]
  toolsByName: Map<string, ToolDefinition>
  systemToolInstances: Set<ToolDefinition>
  toolSchemas: ToolSchema[]
  systemPrompt: string
  budgetTracker: BudgetTracker
  compactor: Compactor
  rules: RuleSet
  gate: Gate
  wrappedApprover: Approver
  setPendingPreview: (preview: ToolPreview | undefined) => void
  hooks?: AgentHooks
  toolLane: ToolLane
  /** RunAgentOptions.signal, and how long a tool call may run. */
  signal: AbortSignal | undefined
  toolTimeoutMs: number
  maxTurns: number
  tailMessages: number
  /** Its own tools, loaded when needed (core/tools-on-demand.ts), when it
   * has more than its limit and this isn't a workflow run with its list. */
  onDemand?: OnDemandTools
  /** The real, unmodified ask_user ToolDefinition this call built (see
   * systemToolInstances' own doc comment on why identity, not name,
   * is what makes a same-named override a deliberate opt-out) — the
   * durable-question branch in the loop below checks
   * `toolsByName.get(block.name!) === askUserTool`, not
   * `block.name === 'system_ask_user'`, for exactly that reason: an
   * agent that overrode the name with its own ToolDefinition must still
   * fall through to gate.evaluate() like any other tool, not get silently
   * swallowed into the durable-question bucket just because the name
   * matches. */
  askUserTool: ToolDefinition
  /** Resolved the same channel-keyed way `approver` (fed into `gate`
   * above) is, with the same real hard default (`new CliQuestionHandler()`,
   * playing `new ConsoleApprover()`'s role) — see
   * RunAgentOptions.questionHandler's own doc comment. Never undefined,
   * unlike `approver` needing none: duck-typed via `isDurableQuestionHandler`
   * in the loop below the same way Gate distinguishes a live from a
   * durable Approver — see that same doc comment for the one real gap
   * versus `approver` (only the durable branch is actually wired to this
   * resolved value; the live branch still ignores it). */
  questionHandler: QuestionHandler
  /** AgentConfig.httpNotifier, already resolved (see http-notifier.ts's
   * own doc comment) — runAgent/resumeAgent read .onRunStart/.onRunFinish
   * off of this same resolution for their own lifecycle-hook fallback,
   * rather than calling resolveHttpNotifier a second time. */
  httpNotifier: ReturnType<typeof resolveHttpNotifier>
  /** Passed to every tool's execute — see ToolContext's own doc comment. */
  toolContext: ToolContext
  /** agentDirFor(config): handed to hooks (BeforeToolCallHookContext.agentDir). */
  agentDir: string
  /** AgentConfig.model's provider/model, for usage events (core/usage.ts). */
  modelLabel: { provider?: string; model?: string }
  /** RunAgentOptions.evalMode: what's checked, the tools never run,
   * which calls only read, and what to replay. */
  evalMode?: { rules: RuleSet; neverRun: Set<ToolDefinition>; readOnly: SafetyClassifier; replay: RecordedCall[]; onStandIn?: EvalModeOptions['onStandIn'] }
  /** RunAgentOptions.unattended. */
  unattended?: boolean
}

/** The agent's own rules, where an Allow for a tool that changes something
 * becomes Ask me. Resolved after the agent's rules, not ahead of them, so
 * a Never (a conditional one too: "deny a refund over 500") stays Never. */
class AskBeforeChangesRuleSet extends SafeRuleSet {
  constructor(
    own: RuleSet,
    private readonly changes: Set<string>,
    private readonly label: string,
    /** Only while this says so (the input screen's 'ask'); always, without. */
    private readonly active?: () => boolean,
  ) {
    super(own.rules, own.defaultDecision)
  }

  override resolve(tool: string, args: Record<string, unknown>, scope: Scope): [Decision, Rule | null] {
    const [decision, rule] = super.resolve(tool, args, scope)
    if (decision !== 'allow' || !this.changes.has(tool) || (this.active && !this.active())) return [decision, rule]
    return ['ask', { name: `${this.label}-${tool}`, scopePattern: `${scope.tenant}/${scope.environment}/${scope.agent}`, tool, decision: 'ask' }]
  }
}

/** RunAgentOptions.askBeforeChanges, and Safe Mode: each tool that changes
 * something (isn't safe, isn't a system tool) asks first where its rules
 * would let it run on its own. `label` names the rule an approver sees. */
function withAskBeforeChanges(own: RuleSet, tools: ToolDefinition[], system: Set<ToolDefinition>, config: AgentConfig, label: string, active?: () => boolean): RuleSet {
  const reads = (t: ToolDefinition) => (config.isSafeTool ? config.isSafeTool({ id: '', name: t.name, execute: async () => undefined }) : t.safe === true)
  return new AskBeforeChangesRuleSet(own, new Set(tools.filter((t) => !system.has(t) && !reads(t)).map((t) => t.name)), label, active)
}

function spaceContextBlock(agentName: string): string {
  const sp = getAgentSpace(agentName)
  const about = readProfile(sp).about.trim()
  const { rules, apps } = readScope(sp)
  const scopedApps = apps.filter((a) => a.reads || a.changes)
  const sections: string[] = []
  if (about) sections.push(`Space context:\n${about}`)
  if (rules.length) sections.push(`Rules for every job in this space:\n${rules.map((r) => `- ${r}`).join('\n')}`)
  if (scopedApps.length) {
    sections.push(
      `App boundaries in this space:\n${scopedApps
        .map((a) => {
          const parts = [a.reads ? `reads: ${a.reads}` : '', a.changes ? `changes: ${a.changes}` : ''].filter(Boolean)
          return `- ${a.appName}: ${parts.join('; ')}`
        })
        .join('\n')}`,
    )
  }
  return sections.join('\n\n')
}

/** The exact Space context and pinned working memory that `runAgent()` injects
 * into an agent's system prompt during eval runs (`tenant: 'default'`, no customer
 * partition). Exposed so the Evaluate judge sees the same space rules and facts
 * the agent had. */
export function agentEvalContext(config: AgentConfig): { spaceContext?: string; memory?: string } {
  const spaceContext = config.context === false ? '' : spaceContextBlock(config.name)
  const memoryCfg = resolveMemoryConfig(config)
  const memory = memoryPromptBlock(config.name, memoryCfg, getMemoryStore(), {
    tenant: 'default',
  })
  return {
    ...(spaceContext ? { spaceContext } : {}),
    ...(memory ? { memory } : {}),
  }
}

function contextToolHints(config: AgentConfig, history: Message[], userMessage?: string, onlyTools?: string[]): { namedText: string; usedTools: Set<string> } {
  const parts = [config.systemPrompt, userMessage ?? '']
  const usedTools = new Set<string>(onlyTools ?? [])
  for (const m of history) {
    if (typeof m.content === 'string') {
      if (m.role === 'user') parts.push(m.content)
    } else {
      for (const b of m.content) if (b.type === 'tool_use' && b.name) usedTools.add(b.name)
    }
  }
  return { namedText: parts.join('\n'), usedTools }
}

/** Max serialized result size passed over the local Unix-socket PTC bridge into
 * a `system_execute_code` script (10 MB). Scripts exist specifically to filter,
 * aggregate, and transform large tool payloads without blowing up LLM context —
 * truncating at `MAX_TOOL_RESULT_CHARS` (40k) corrupts JSON before the script
 * can process it. Oversized payloads fail cleanly instead of returning broken text. */
export const MAX_PTC_RESULT_CHARS = 10 * 1024 * 1024

const PTC_BLOCKED_NAMES = new Set([
  'system_execute_code',
  'system_ask_user',
  'system_schedule_task',
  'system_list_scheduled_tasks',
  'system_check_scheduled_task',
  'system_cancel_scheduled_task',
])

const PTC_BUILTIN_READ_NAMES = new Set([
  'system_read_file',
  'system_read_skill_file',
  'system_context_documents',
  'system_agent_runs',
  'system_memory',
])

export interface PtcBridgeRuntime {
  config: AgentConfig
  codeCfg: ResolvedCodeExecutionConfig
  scope: Scope
  tools: ToolDefinition[]
  toolsByName: Map<string, ToolDefinition>
  builtIn: Set<ToolDefinition>
  rules: SafeRuleSet
  hooks?: AgentHooks
  isSafeTool: SafetyClassifier
  toolContext: ToolContext
  sessionId?: string
  customerId?: string
  evalMode?: boolean
  evalReplay?: RecordedCall[]
  onUntrustedResult?: (toolName: string, text: string) => void
  maxResultChars?: number
  signal?: AbortSignal
}

function isPtcEligibleTool(t: ToolDefinition, rt: PtcBridgeRuntime): boolean {
  if (PTC_BLOCKED_NAMES.has(t.name)) return false
  if (Array.isArray(rt.codeCfg.allowTools) && !rt.codeCfg.allowTools.includes(t.name)) return false
  const isReadOnly =
    PTC_BUILTIN_READ_NAMES.has(t.name) ||
    rt.isSafeTool({ id: '', name: t.name, execute: async () => undefined })
  if (!isReadOnly) return false
  if (!rt.builtIn.has(t) && rt.rules.resolve(t.name, {}, rt.scope)[0] === 'deny') return false
  return true
}

/** Shared Programmatic Tool Calling (PTC) host bridge used both during live
 * `runAgent` loops and when executing an approved `system_execute_code` call
 * from a durable Inbox / API / scheduled checkpoint. */
export function createPtcBridge(getRuntime: () => PtcBridgeRuntime | undefined): ExecuteCodeBridgeProvider {
  return {
    listTools: (): BridgedToolSummary[] => {
      const rt = getRuntime()
      if (!rt) return []
      return rt.tools
        .filter((t) => isPtcEligibleTool(t, rt))
        .map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema }))
    },
    invoke: async (toolName: string, args: Record<string, unknown>, callSignal?: AbortSignal) => {
      const rt = getRuntime()
      if (!rt) return { ok: false, error: 'Tool runtime not ready.' }
      const target = rt.toolsByName.get(toolName)
      if (!target) return { ok: false, error: `Unknown tool "${toolName}".` }
      if (PTC_BLOCKED_NAMES.has(target.name)) {
        return { ok: false, error: `Tool "${toolName}" cannot be invoked from inside execute_code.` }
      }
      if (Array.isArray(rt.codeCfg.allowTools) && !rt.codeCfg.allowTools.includes(target.name)) {
        return { ok: false, error: `Tool "${toolName}" is not in this agent's codeExecution.allowTools list.` }
      }
      if (target.name === 'system_memory') {
        const act = typeof args.action === 'string' ? args.action.trim().toLowerCase() : ''
        if (act !== 'list' && act !== 'search') {
          return { ok: false, error: 'Only read-only system_memory actions ("list" or "search") may be called from inside execute_code.' }
        }
      } else {
        const isReadOnly =
          PTC_BUILTIN_READ_NAMES.has(target.name) ||
          rt.isSafeTool({ id: '', name: target.name, execute: async () => undefined })
        if (!isReadOnly) {
          return {
            ok: false,
            error: `Only read-only tools may be called from inside execute_code. Call "${toolName}" directly outside code so approvals and guardrails apply.`,
          }
        }
      }
      const bad = inputError(args, target.input_schema as Record<string, unknown> | undefined)
      if (bad) return { ok: false, error: `Invalid arguments for "${toolName}": ${bad}` }

      const hookAgentDir = agentDirFor(rt.config)
      const customerFields = rt.customerId
        ? {
            customerId: rt.customerId,
            pastCalls: (tool: string, days: number) =>
              countCustomerCalls({
                agent: rt.scope.agent,
                customerId: rt.customerId!,
                tool,
                since: new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString(),
              }),
          }
        : {}
      const before = await runBeforeToolCall(rt.hooks, {
        agent: rt.scope.agent,
        agentDir: hookAgentDir,
        tenant: rt.scope.tenant,
        sessionId: rt.sessionId,
        ...customerFields,
        env: rt.toolContext.env,
        tool: toolName,
        args,
        toolUseId: `ptc-${Date.now().toString(36)}`,
      })
      if (before.action === 'deny' || before.action === 'ask') {
        if (!rt.evalMode) {
          recordEvent({
            agent: rt.scope.agent,
            kind: 'decision',
            by: 'guard',
            data: {
              tool: toolName,
              approved: false,
              guard: true,
              reason: before.reason,
              via: 'execute_code',
              ...(rt.sessionId ? { session_id: rt.sessionId } : {}),
            },
          })
        }
        return { ok: false, error: `Blocked by guard: ${before.reason}` }
      }
      const callInput = before.args
      if (!rt.builtIn.has(target)) {
        const [decision] = rt.rules.resolve(toolName, callInput, rt.scope)
        if (decision !== 'allow') {
          return {
            ok: false,
            error: `Tool "${toolName}" is not pre-allowed (decision: ${decision}). Call it directly outside execute_code.`,
          }
        }
      }

      const limit = rt.maxResultChars ?? MAX_PTC_RESULT_CHARS
      const enforcePtcLimit = (text: string): { ok: true; result: string } | { ok: false; error: string } => {
        if (text.length > limit) {
          return {
            ok: false,
            error: `Tool "${toolName}" result exceeded the ${Math.round(limit / (1024 * 1024))} MB code-bridge limit (${text.length} chars); filter or paginate the query.`,
          }
        }
        return { ok: true, result: text }
      }

      if (rt.evalMode && !rt.builtIn.has(target) && rt.evalReplay) {
        const at = replayIndex(rt.evalReplay, toolName, callInput)
        if (at >= 0) {
          const rec = rt.evalReplay.splice(at, 1)[0]!
          return rec.failed ? { ok: false, error: rec.result } : enforcePtcLimit(rec.result)
        }
      }

      const started = Date.now()
      try {
        const rawResult = await target.execute(callInput, { ...rt.toolContext, signal: callSignal ?? rt.signal })
        const after = await runAfterToolCall(rt.hooks, {
          agent: rt.scope.agent,
          agentDir: hookAgentDir,
          tenant: rt.scope.tenant,
          sessionId: rt.sessionId,
          ...(rt.customerId ? { customerId: rt.customerId } : {}),
          tool: toolName,
          args: callInput,
          toolUseId: `ptc-${started.toString(36)}`,
          result: rawResult,
          isError: false,
          durationMs: Date.now() - started,
        })
        const effectiveValue = after.value
        const text = typeof effectiveValue === 'string' ? effectiveValue : JSON.stringify(effectiveValue)
        if (target.untrusted) {
          rt.onUntrustedResult?.(toolName, text)
        }
        return enforcePtcLimit(text)
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    },
  }
}

/** Resolves `system_execute_code` for an agent outside `runAgent()` (e.g., when
 * approving a paused durable Inbox / API / scheduled call or checking schemas).
 * When `ctx` is supplied and `codeExecution.allowTools` is enabled, attaches the
 * full read-only PTC bridge with ActAuth + Code Guard enforcement. */
export async function resolveExecuteCodeToolForAgent(
  config: AgentConfig,
  ctx?: { tenant?: string; customerId?: string; sessionId?: string; memoryAccess?: 'shared' | 'anonymous' },
): Promise<ToolDefinition | undefined> {
  const codeCfg = resolveCodeExecutionConfig(config)
  if (!codeCfg.enabled) return undefined
  if (!codeCfg.allowTools || !ctx) {
    return createExecuteCodeTool(config.name, { config: codeCfg })
  }
  const tenant = ctx.tenant ?? 'default'
  const environment = process.env.LOOPENGINE_ENV ?? 'production'
  const scope: Scope = { tenant, environment, agent: config.name }
  const contextScope = config.context
  const contextTools = contextScope === false ? [] : createContextTools(config.name, contextScope ?? {})
  const anonymousMemory = !ctx.customerId && ctx.memoryAccess !== 'shared'
  const agentRunsTools =
    config.runHistory === false
      ? []
      : await createAgentRunsTools(config.name, {
          sessionId: ctx.sessionId,
          allowOtherAgents: contextScope !== false,
          serverChannel: true,
          customerId: ctx.customerId,
          anonymous: anonymousMemory,
        })
  const memoryTools = createMemoryTools(config.name, {
    config: resolveMemoryConfig(config),
    sessionId: ctx.sessionId,
    tenant,
    customerId: ctx.customerId,
    anonymous: anonymousMemory,
  })
  const builtIn = new Set<ToolDefinition>([...systemTools, ...contextTools, ...agentRunsTools, ...memoryTools])
  const allTools = dedupeToolsByName([
    ...systemTools,
    ...contextTools,
    ...agentRunsTools,
    ...memoryTools,
    ...(config.tools ?? (await loadDefaultTools(config))),
    ...(await loadSubagentAsTools(config)),
    ...(await loadGatewayToolsFromDir(agentDirFor(config))),
  ])
  const toolsByName = new Map(allTools.map((t) => [t.name, t]))
  const isSafeTool: SafetyClassifier =
    config.isSafeTool ?? ((call) => allTools.some((t) => t.name === call.name && t.safe === true))
  const hooks = await resolveAgentHooks(config)
  const rules = loadRules(config)
  const toolContext: ToolContext = {
    agentName: config.name,
    tenant,
    sessionId: ctx.sessionId,
    env: createAgentEnv(config.name, agentDirFor(config)),
    files: agentFiles(config.name),
    background: backgroundFor(config.name, tenant, ctx.sessionId, {
      ...(ctx.customerId ? { customerId: ctx.customerId } : {}),
      memoryAccess: anonymousMemory ? 'anonymous' : 'shared',
    }),
  }
  const runtime: PtcBridgeRuntime = {
    config,
    codeCfg,
    scope,
    tools: allTools,
    toolsByName,
    builtIn,
    rules,
    hooks,
    isSafeTool,
    toolContext,
    sessionId: ctx.sessionId,
    customerId: ctx.customerId,
  }
  return createExecuteCodeTool(config.name, {
    config: codeCfg,
    bridge: createPtcBridge(() => runtime),
  })
}

async function buildTurnContext(config: AgentConfig, modelCall: ModelCall, options: RunAgentOptions, history: Message[] = [], userMessage?: string): Promise<TurnContext> {
  const log = options.onEvent ?? (() => {})
  // tenant: resolved by the caller (adapters/http.ts calls
  // AgentConfig.tenantFor with the request's headers/body; every other
  // caller — adapters/cli.ts, a standalone script — has no request to
  // resolve it from, so it never passes this option and gets 'default').
  // environment: a deployment-wide setting,
  // not a per-agent or per-request one — always LOOPENGINE_ENV, same
  // everywhere this process runs, never something an AgentConfig defines.
  const scope: Scope = { tenant: options.tenant ?? 'default', environment: process.env.LOOPENGINE_ENV ?? 'production', agent: config.name }

  // Optional on AgentConfig — an agent can have zero tools. Explicit
  // (including `[]`) is used as-is; omitted entirely defaults to
  // importing agents/<name>/tools/index.{ts,js} — see loadDefaultTools's
  // own doc comment for the full reasoning and the cases that can't use it.
  // agents/<name>/subagents/* and agents/<name>/gateway-tools.yml (see
  // gateway-tools.ts) are both merged in on top either way — see
  // loadSubagentAsTools's own doc comment for why neither is gated by
  // whether `tools` was explicit.
  // systemTools go first and are deduped by name (dedupeToolsByName keeps
  // each name's *last* occurrence) — so config.tools/subagents/gateway
  // tools always win over a same-named system default, never the
  // reverse, even though systemTools is merged in unconditionally
  // (unlike the others below, it's not gated on `tools` being omitted).
  // ask_user is built fresh per call, not part of the static systemTools
  // array — its onPending needs options.onQuestionPending, not `log`
  // (options.onEvent's own fallback) — see RunAgentOptions.onQuestionPending's
  // own doc comment for why those two are deliberately not the same thing.
  const isHttpChannel = options.channel === 'http' || options.channel === 'http_stream'
  const anonymousMemory =
    !options.customerId &&
    (options.memoryAccess === 'anonymous' || (options.memoryAccess === undefined && isHttpChannel))

  const askUserTool = createAskUserTool({ agent: config.name, sessionId: options.sessionId }, options.onQuestionPending)
  // Bound to this agent & caller scope (tenant + customerId + anonymous):
  // anonymous callers without customer_id get no self-scheduling tools, and
  // customer-scoped callers only ever schedule, list, inspect, or cancel their
  // own tasks — never operator or other customers' schedules.
  // A workflow's run doesn't schedule more work: its schedules are set on
  // the workflow. Leaving the four tools out saves their schemas (about a
  // thousand tokens) on every call of every run; chat keeps them.
  const scheduleTools =
    config.selfScheduling === false || options.runningSkill
      ? []
      : createScheduleTools(config.name, {
          agentDir: agentDirFor(config),
          tenant: scope.tenant,
          customerId: options.customerId,
          anonymous: anonymousMemory,
          memoryAccess: anonymousMemory ? 'anonymous' : 'shared',
        })

  // Space Context for this agent's Space (false in AgentConfig.context leaves it out).
  // Space description, shared rules, and app boundaries are injected into the system
  // prompt; system_context_documents is loaded only when this space has readable docs
  // or the run explicitly names it.
  const toolHints = contextToolHints(config, history, userMessage, options.onlyTools)
  const contextScope = config.context
  const contextTools =
    contextScope === false
      ? []
      : createContextTools(config.name, contextScope ?? {}, { activeOnly: true, ...toolHints })

  const agentRunsTools =
    config.runHistory === false
      ? []
      : await createAgentRunsTools(config.name, {
          sessionId: options.sessionId,
          allowOtherAgents: contextScope !== false,
          activeOnly: true,
          serverChannel: Boolean(options.channel),
          customerId: options.customerId,
          anonymous: anonymousMemory,
          ...toolHints,
        })

  const screen = { mode: (config.inputScreen ?? 'flag') as InputScreenMode, flagged: false }
  const untrustedSources = new Set<string>()
  // Seed untrusted taint if prior conversation history already contains <untrusted> tool results.
  for (const msg of history) {
    if (Array.isArray(msg.content)) {
      for (const b of msg.content) {
        if (b.type === 'tool_result' && typeof b.content === 'string') {
          for (const m of b.content.matchAll(/<untrusted\s+source="([^"]+)">/g)) {
            if (m[1]) untrustedSources.add(m[1].replace(/^tool:/, ''))
          }
        }
      }
    }
  }

  const memoryCfg = resolveMemoryConfig(config)
  const memoryStore = options.evalMode ? new EphemeralMemoryStore(getMemoryStore()) : getMemoryStore()
  const memoryWriteApprovalReason = (): string | undefined => {
    if (options.askBeforeChanges) return 'Test run (ask before changes): confirm before modifying saved memory.'
    if (safeMode()) return 'Global Safe Mode: confirm before modifying saved memory.'
    if (untrustedSources.size > 0 && !memoryCfg.allowUntrustedWrites) {
      return `Untrusted outside content was read (${[...untrustedSources].join(', ')}): confirm before saving to persistent memory.`
    }
    return undefined
  }
  const memoryTools = createMemoryTools(config.name, {
    config: memoryCfg,
    store: memoryStore,
    sessionId: options.sessionId,
    tenant: scope.tenant,
    customerId: options.customerId,
    anonymous: anonymousMemory,
    evalMode: Boolean(options.evalMode),
    isWriteBlocked: () =>
      screen.flagged
        ? 'Blocked saving memory: suspicious instructions were detected in input earlier in this turn.'
        : undefined,
    getApprovalReason: memoryWriteApprovalReason,
  })
  const memoryTool = memoryTools[0]

  const codeCfg = resolveCodeExecutionConfig(config)
  const evalReplayRef: { replay: RecordedCall[] } = {
    replay: [...(typeof options.evalMode === 'object' ? options.evalMode.replay ?? [] : [])],
  }
  let ptcRuntime: PtcBridgeRuntime | undefined
  const executeCodeTool = createExecuteCodeTool(config.name, {
    config: codeCfg,
    evalMode: Boolean(options.evalMode),
    ...(codeCfg.allowTools ? { bridge: createPtcBridge(() => ptcRuntime) } : {}),
  })

  const allTools = dedupeToolsByName([
    ...systemTools,
    askUserTool,
    ...scheduleTools,
    ...contextTools,
    ...agentRunsTools,
    ...memoryTools,
    ...(executeCodeTool ? [executeCodeTool] : []),
    ...(config.tools ?? (await loadDefaultTools(config))),
    ...(await loadSubagentAsTools(config)),
    ...(await loadGatewayToolsFromDir(agentDirFor(config))),
  ])
  // A workflow's run is offered the tools it uses, not every tool's
  // definition on every model call; the built-in ones always.
  // Note: `executeCodeTool` is deliberately NOT in `builtIn` (`systemToolInstances`)
  // so it always passes through `actauth.yml`, Code Guards, and Safe Mode.
  const builtIn = new Set<ToolDefinition>([...systemTools, askUserTool, ...scheduleTools, ...contextTools, ...agentRunsTools, ...memoryTools])
  const only = options.onlyTools ? new Set(options.onlyTools) : undefined
  const tools = only ? allTools.filter((t) => builtIn.has(t) || t === executeCodeTool || only.has(t.name)) : allTools

  // Omitted entirely (undefined): default to this agent's own
  // agents/<name>/skills — the folder-form convention every agent in
  // this repo already follows (see agent-config.ts's skillsDirs doc
  // comment). An explicit `[]` is a real opt-out of the agent's *own*
  // skills dir, but systemSkillsDir is still always included below —
  // same "not opt-out-able the normal way" as systemTools above.
  // SkillGarden's own missing-directory handling (discoverSkillFiles
  // walks best-effort, no throw) is what makes pointing this at a folder
  // that doesn't exist (a flat-file agent with no skills at all)
  // harmless: an empty index, not an error.
  const skillsDirs = config.skillsDirs ?? [`agents/${config.name}/skills`]
  // 2000, not an arbitrary round number: skillgarden's own default is
  // ~1% of a real agent context window (~100k-200k tokens for the
  // providers this repo wires up) — see its own SkillGardenOptions doc
  // comment. loopengine used to default lower (200), which left barely
  // enough room for a handful of skills before truncating the index.
  const skillOverrides = typeof options.evalMode === 'object' ? options.evalMode.skillOverrides : undefined
  const skillGarden = new SkillGarden({
    dirs: [...skillsDirs, systemSkillsDir],
    indexBudgetTokens: config.skillIndexBudgetTokens ?? 2000,
    ...(skillOverrides ? { overrides: skillOverrides } : {}),
  })
  // A workflow run leaves out its own skill and every other workflow's:
  // it follows its instructions, and running another workflow from
  // inside it isn't something it should do. Also hide any leftover legacy
  // `skills/main/SKILL.md` workflow mirror from Chat's skill index so the
  // agent doesn't see its own systemPrompt offered a second time as a skill.
  const isLegacyMainWorkflow = (name: string) => name === 'main' && (skillGarden.frontmatterOf(name)?.task === true || skillGarden.frontmatterOf(name)?.workflow === true)
  const isSpecificWorkflowRun = Boolean(options.runningSkill && options.runningSkill !== 'main')
  const skillIndex = skillGarden.buildIndex().included.filter((s) => !isLegacyMainWorkflow(s.name) && s.name !== options.runningSkill && !(isSpecificWorkflowRun && (skillGarden.frontmatterOf(s.name)?.task === true || skillGarden.frontmatterOf(s.name)?.workflow === true)))

  // A skill's other files (references, templates, examples), read when its
  // instructions point to them: for the skills this run is offered, and a
  // workflow's own. Only offered when one of them has such files.
  const readableSkills = new Set([...skillIndex.map((s) => s.name), ...(options.runningSkill ? [options.runningSkill] : [])])
  const skillFileOf = (name: string): string | undefined => {
    if (!readableSkills.has(name)) return undefined
    try {
      return skillGarden.load(name).filePath
    } catch {
      return undefined
    }
  }
  const skillFolderFiles = (name: string): string[] => {
    const file = skillFileOf(name)
    return file ? summarizeSkillFiles(skillExtraFiles(file)) : []
  }
  if ([...readableSkills].some((name) => skillFolderFiles(name).length)) {
    const readSkillFile = createReadSkillFileTool(skillFileOf)
    tools.push(readSkillFile)
    builtIn.add(readSkillFile)
  }

  // Also the tail-preservation window recover() below relies on — kept as
  // one named constant so the two can never drift out of sync.
  const tailMessages = 4
  const maxToolResult = config.maxToolResultChars ?? MAX_TOOL_RESULT_CHARS
  // Two separate objects, not one — budget.ts's BudgetTracker (read-only
  // check) and compaction.ts's Compactor (the actual recovery) are
  // deliberately distinct capabilities now, constructed with the same
  // budgetTokens/softThreshold so a nudge firing and compaction's own
  // recovery target agree — see budget.ts's own BudgetTrackerOptions doc
  // comment.
  // 100000, not 8000: the providers this repo wires up (Claude, GPT-4o,
  // DeepSeek) all give a real conversation 128k-200k tokens of window,
  // and 8000 was small enough that a handful of tool calls (each with a
  // full JSON schema + result) routinely tripped compaction on an
  // otherwise ordinary turn. 100000 leaves headroom under even the
  // smallest of those windows for the system prompt, tool schemas, and
  // the model's own response, while softThreshold's default 0.7 (a
  // 70000-token nudge point) and hardThreshold's 0.92 still leave real
  // margin before hitting it.
  const budgetTracker = new BudgetTracker({ budgetTokens: config.contextBudgetTokens ?? 100000 })
  const compactor = new Compactor({
    budgetTokens: config.contextBudgetTokens ?? 100000,
    softThreshold: budgetTracker.softThreshold,
    tailMessages,
    summarizer: config.summarizer,
  })
  const ownRules = loadRules(config)
  // A test run: an ask-first rule for each tool that changes something,
  // scoped to this exact tenant, environment and agent so it's matched
  // before the agent's own rules (the most specific scope sorts first).
  // Safe Mode (core/safe-mode.ts) does the same for every run, workspace-wide.
  // The input screen (core/input-screen.ts): with 'ask', once outside
  // text is flagged, the rest of the turn asks like Safe Mode does.
  const rules = options.askBeforeChanges
    ? withAskBeforeChanges(ownRules, tools, builtIn, config, 'test-run-asks')
    : safeMode()
      ? withAskBeforeChanges(ownRules, tools, builtIn, config, 'safe-mode-asks')
      : screen.mode === 'ask'
        ? withAskBeforeChanges(ownRules, tools, builtIn, config, 'flagged-input-asks', () => screen.flagged)
        : ownRules
  // AgentConfig.httpNotifier only ever stands in for the http channel —
  // see its own doc comment for why cli/http_stream never consult it at
  // all, not even as a fallback.
  const httpNotifier = resolveHttpNotifier(config)
  // httpNotifier.approver, when the http channel has one, wins outright
  // over options.approver — the same "the agent's own explicit choice for
  // this channel beats whatever the adapter would otherwise default to"
  // precedent a channel-keyed override always had here. This ordering
  // matters in practice, not just on paper: adapters/http.ts's own plain
  // /messages route always passes *some* options.approver (its own
  // deployment-wide durable default, or a live tracked one) — checking
  // httpNotifier first is what lets a single agent's own httpNotifier
  // actually take effect there, rather than being silently shadowed by
  // that per-deployment default every time.
  // A run whose caller handles its decisions never uses the agent's own.
  const notifierApplies = options.channel === 'http' && !options.callerDecides
  const approver = (notifierApplies ? httpNotifier.approver : undefined) ?? options.approver ?? new ConsoleApprover()
  let pendingPreview: ToolPreview | undefined
  const setPendingPreview = (next: ToolPreview | undefined): void => {
    pendingPreview = next
  }
  const hooks = await resolveAgentHooks(config)
  const wrappedApprover = wrapApproverWithPreview(
    approver,
    () => pendingPreview,
    hooks
      ? {
          onRequested: hooks.onApprovalRequested
            ? (info) =>
                fireLifecycleHook('hooks.onApprovalRequested', config.name, () =>
                  hooks.onApprovalRequested!({
                    agent: info.scope.agent,
                    tenant: info.scope.tenant,
                    sessionId: options.sessionId,
                    tool: info.tool,
                    args: info.args,
                    reason: info.reason,
                    ...(info.pendingId ? { pendingId: info.pendingId } : {}),
                    ...(info.preview ? { preview: info.preview } : {}),
                  }),
                )
            : undefined,
          onResolved: hooks.onApprovalResolved
            ? (info) =>
                fireLifecycleHook('hooks.onApprovalResolved', config.name, () =>
                  hooks.onApprovalResolved!({
                    agent: info.scope.agent,
                    tenant: info.scope.tenant,
                    sessionId: options.sessionId,
                    tool: info.tool,
                    args: info.args,
                    decision: info.decision,
                    reason: info.reason,
                  }),
                )
            : undefined,
        }
      : undefined,
  )
  const gate = new Gate(rules, wrappedApprover)
  // Exact mirror of approver's own resolution above, same reasoning and
  // same ordering (httpNotifier checked before options.questionHandler,
  // not after — see approver's own comment for why that order matters in
  // practice, not just on paper) — see RunAgentOptions.questionHandler's
  // own doc comment for the one place this still isn't a full mirror of
  // approver (only the durable branch below actually reads this; the live
  // branch keeps resolving independently, via onQuestionPending).
  const questionHandler: QuestionHandler =
    (notifierApplies ? httpNotifier.questionHandler : undefined) ?? options.questionHandler ?? new CliQuestionHandler()
  // No explicit isSafeTool: fall back to each called tool's own `safe`
  // flag (looked up by name) rather than defaulting every tool to unsafe
  // outright — see ToolDefinition.safe's own doc comment for why this is
  // the less powerful of the two (name-only, no per-call nuance).
  const isSafeTool: SafetyClassifier =
    config.isSafeTool ?? ((call) => tools.some((t) => t.name === call.name && t.safe === true))
  const toolLane = new ToolLane({ isSafe: isSafeTool })

  const toolsByName = new Map(tools.map((t) => [t.name, t]))
  // Object identity, not name — an agent that overrides a system tool's
  // name with its own ToolDefinition (dedupeToolsByName's own "config
  // wins" rule above) is a deliberate opt-out, and that override should
  // still go through the agent's own rules like anything else; only the
  // genuine, unmodified system implementation always bypasses the gate.
  // ask_user in particular can't be gated at all without a real deadlock:
  // it's the mechanism a human uses to answer the agent, so requiring a
  // human decision just to *ask* one is circular, not just redundant —
  // and every default_decision this repo's own agents actually use
  // ('ask' or 'deny', see loadRules' own doc comment) would otherwise
  // catch it, since neither system tool ever appears in an agent's own
  // actauth.yml.
  const systemToolInstances = builtIn
  const toolSchemas: ToolSchema[] = tools.map(({ name, description, input_schema }) => ({
    name,
    description,
    input_schema,
  }))

  // The system prompt below only ever listed skill names/descriptions as
  // prose — nothing told a real model it could actually call a tool named
  // "Skill" to invoke one, so it never would have. One shared schema, not
  // one per skill: the skill's own name is an *input*, exactly what keeps
  // the tool list cheap regardless of how many skills exist — the whole
  // point of SkillGarden's index-now-load-later design. See the
  // toolUseBlocks loop below for where this is actually answered.
  if (skillIndex.length) {
    toolSchemas.push({
      name: 'Skill',
      description: 'Invoke one of the available skills listed in the system prompt, by name.',
      input_schema: {
        type: 'object',
        properties: {
          skill: { type: 'string', description: 'Name of the skill to invoke, exactly as listed.' },
          args: {
            type: 'string',
            description: 'Optional arguments for the skill body — substituted for $ARGUMENTS/$1/$2 placeholders.',
          },
          params: {
            type: 'object',
            description: 'Optional named values for a skill that takes them, e.g. { "order_number": "4821" }: each fills that $name in the skill body.',
            additionalProperties: { type: 'string' },
          },
        },
        required: ['skill'],
      },
    })
  }

  // Many tools of its own: only the built-in ones and use_tools go with a
  // call, the rest listed by name to load when needed.
  const limit = config.toolsOnDemand === false ? Infinity : typeof config.toolsOnDemand === 'number' ? config.toolsOnDemand : ON_DEMAND_THRESHOLD
  const ownTools = tools.filter((t) => !builtIn.has(t) && t !== executeCodeTool)
  const onDemand = !options.onlyTools && ownTools.length > limit ? new OnDemandTools(ownTools.map(({ name, description, input_schema }) => ({ name, description, input_schema }))) : undefined
  if (onDemand) {
    const own = new Set(ownTools.map((t) => t.name))
    for (let i = toolSchemas.length - 1; i >= 0; i--) if (own.has(toolSchemas[i]!.name)) toolSchemas.splice(i, 1)
    toolSchemas.push(USE_TOOLS_SCHEMA)
  }

  // The agent's Space profile, rules, and app boundaries (from /context) —
  // injected into the cacheable prompt prefix unless Context Access is Off.
  const spaceContext = contextScope === false ? '' : spaceContextBlock(config.name)
  const withSpaceContext = spaceContext ? `${config.systemPrompt}\n\n${spaceContext}` : config.systemPrompt
  // Frozen pinned working memory for this agent (strictly scoped by tenant, customerId, & anonymous mode) —
  // snapshot at turn start so mid-turn writes don't bust prompt prefix caching.
  const memoryBlock = memoryPromptBlock(config.name, memoryCfg, memoryStore, {
    tenant: scope.tenant,
    customerId: options.customerId,
    anonymous: anonymousMemory,
  })
  const withMemory = memoryBlock ? `${withSpaceContext}\n\n${memoryBlock}` : withSpaceContext
  const withSkills = skillIndex.length
    ? `${withMemory}\n\nAvailable skills:\n${skillIndex.map((s) => `- ${s.name}: ${s.description}`).join('\n')}`
    : withMemory
  const withTools = onDemand ? `${withSkills}\n\n${onDemand.index()}` : withSkills
  // Outside content comes marked: how to read it.
  const withNote = tools.some((t) => t.untrusted) ? `${withTools}\n\n${UNTRUSTED_NOTE}` : withTools
  // Unattended runs keep the user's task message clean and add the concise
  // approval/tool-call note in the system prompt instead.
  const withUnattended = options.unattended ? `${withNote}\n\n${UNATTENDED_NOTE}` : withNote
  // Today's date and the workspace's name (core/workspace-facts.ts), last,
  // so the agent's own prompt stays the same leading text from day to day.
  const systemPrompt = workspaceFactsEnabled() ? `${withUnattended}\n\n${workspaceFacts()}` : withUnattended

  // Nothing else in this loop bounds a model stuck re-requesting the same
  // (or ping-ponging) tool calls forever — checked before spending a model
  // call on the (maxTurns + 1)-th turn, not after.
  const maxTurns = config.maxTurns ?? 25

  const toolContext: ToolContext = {
    agentName: config.name,
    tenant: scope.tenant,
    sessionId: options.sessionId,
    env: createAgentEnv(config.name, agentDirFor(config)),
    files: agentFiles(config.name),
    // Not in an eval: nothing there may outlive the call.
    ...(options.evalMode
      ? {}
      : {
          background: backgroundFor(config.name, scope.tenant, options.sessionId, {
            ...(options.customerId ? { customerId: options.customerId } : {}),
            memoryAccess: anonymousMemory ? 'anonymous' : 'shared',
          }),
        }),
  }
  ptcRuntime = {
    config,
    codeCfg,
    scope,
    tools,
    toolsByName,
    builtIn,
    rules,
    hooks,
    isSafeTool,
    toolContext,
    sessionId: options.sessionId,
    customerId: options.customerId,
    evalMode: Boolean(options.evalMode),
    evalReplay: evalReplayRef.replay,
    signal: options.signal,
    onUntrustedResult: (toolName, text) => {
      untrustedSources.add(toolName)
      if (screen.mode !== 'off') {
        const signs = screenText(text)
        if (signs.length) {
          screen.flagged = true
          log({ type: 'input:flagged', source: `tool:${toolName}`, signs, asking: screen.mode === 'ask' })
        }
      }
    },
  }

  return {
    modelCall,
    log,
    config,
    screen,
    untrustedSources,
    ownRules,
    askBeforeChanges: Boolean(options.askBeforeChanges),
    memoryCfg,
    ...(memoryTool ? { memoryTool } : {}),
    scope,
    sessionId: options.sessionId,
    ...(options.customerId ? { customerId: options.customerId } : {}),
    skillGarden,
    runningSkill: options.runningSkill,
    skillFolderFiles,
    toolsByName,
    systemToolInstances,
    toolSchemas,
    systemPrompt,
    ...(onDemand ? { onDemand } : {}),
    budgetTracker,
    compactor,
    rules,
    gate,
    wrappedApprover,
    setPendingPreview,
    ...(hooks ? { hooks } : {}),
    toolLane,
    maxToolResult,
    signal: options.signal,
    toolTimeoutMs: config.toolTimeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS,
    maxTurns,
    tailMessages,
    askUserTool,
    questionHandler,
    httpNotifier,
    modelLabel: { provider: config.model?.provider, model: config.model?.model },
    ...(options.evalMode ? {
      evalMode: {
        rules,
        neverRun: new Set<ToolDefinition>(scheduleTools),
        readOnly: isSafeTool,
        replay: evalReplayRef.replay,
        ...(typeof options.evalMode === 'object' && options.evalMode.onStandIn ? { onStandIn: options.evalMode.onStandIn } : {}),
      },
    } : {}),
    ...(options.unattended ? { unattended: true } : {}),
    agentDir: agentDirFor(config),
    toolContext,
  }
}

/** The turn's actual ReAct loop — shared by runAgent (a fresh turn, its
 * own starterMessage is the user's own message) and resumeAgent (a
 * paused turn's completing tool_result message as starterMessage,
 * picking up right where run-agent.ts's own bucket-then-execute left
 * off — see RunAgentResult.stopReason's own 'pending_approval' doc
 * comment). `messages`/`newMessages` are owned by the caller (built
 * fresh in each case) but mutated here via pushMessage, same as the
 * single function this was split out of always did. */
async function runLoop(ctx: TurnContext, messages: Message[], newMessages: Message[], starterMessage: Message): Promise<RunAgentResult> {
  // The turn's trace (core/trace.ts): its prompt, each model call and each
  // tool call, as they happen; what's left is written however it ends.
  const trace = startTurnTrace(ctx.sessionId, ctx.scope.agent)
  try {
    return await runTracedLoop(ctx, trace, messages, newMessages, starterMessage)
  } finally {
    trace.flush()
  }
}

async function runTracedLoop(ctx: TurnContext, trace: TurnTrace, messages: Message[], newMessages: Message[], starterMessage: Message): Promise<RunAgentResult> {
  const { modelCall, maxToolResult, signal, toolTimeoutMs, log: logEvent, scope, sessionId, skillGarden, runningSkill, skillFolderFiles, toolsByName, systemToolInstances, toolSchemas, systemPrompt, budgetTracker, compactor, rules, ownRules, gate, wrappedApprover, setPendingPreview, hooks, toolLane, maxTurns, tailMessages, askUserTool, memoryTool, memoryCfg, untrustedSources, askBeforeChanges, questionHandler, toolContext, agentDir: hookAgentDir, modelLabel, evalMode, unattended, onDemand } = ctx

  // This turn's tool calls and how each ended, for hooks.beforeReply.
  const turnToolCalls: Array<{ tool: string; args?: Record<string, unknown>; status: string }> = []
  // With a customer: what guards get to look them up, and each call that
  // ran is noted against them (not in a test run).
  const customerId = ctx.customerId
  const customerFields = customerId
    ? { customerId, pastCalls: (tool: string, days: number) => countCustomerCalls({ agent: scope.agent, customerId, tool, since: new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString() }) }
    : {}
  const log = (event: LoopEvent): void => {
    if (event.type === 'tool:result') turnToolCalls.push({ tool: event.tool, ...(event.args ? { args: event.args } : {}), status: event.statusText })
    if (event.type === 'tool:result' && customerId && !evalMode && event.statusText === 'Approved.') recordCustomerCall({ agent: scope.agent, customerId, tool: event.tool, ...(sessionId ? { sessionId } : {}) })
    trace.event(event)
    logEvent(event)
  }

  // What a person reads, checked first (hooks.beforeReply): a rewrite or a
  // block is logged, and kept in the audit log like a guard's decision.
  // The trace keeps what the model wrote; the conversation, what was sent.
  const checkReply = async (text: string, final: boolean): Promise<string> => {
    if (!hooks?.beforeReply || !text.trim()) return text
    const out = await runBeforeReply(hooks, {
      agent: scope.agent, ...(hookAgentDir ? { agentDir: hookAgentDir } : {}), tenant: scope.tenant,
      ...(sessionId ? { sessionId } : {}), ...(ctx.customerId ? { customerId: ctx.customerId } : {}),
      text, final, toolCalls: turnToolCalls.slice(),
    })
    if (out.action === 'allow') return text
    log({ type: 'reply:checked', action: out.action, final, ...(out.reason ? { reason: out.reason } : {}) })
    if (!evalMode) recordEvent({ agent: scope.agent, kind: 'decision', by: 'guard', data: { reply: true, action: out.action, approved: out.action !== 'block', guard: true, ...(out.reason ? { reason: out.reason } : {}), ...(sessionId ? { session_id: sessionId } : {}), ...(ctx.customerId ? { customer_id: ctx.customerId } : {}) } })
    return out.text
  }
  // Outside text that looks like instructions aimed at the agent
  // (core/input-screen.ts): logged, and with 'ask' the rest of the turn
  // asks before changing anything.
  const screenInput = (text: string, source: string): void => {
    if (ctx.screen.mode === 'off' || !text) return
    const signs = screenText(text)
    if (!signs.length) return
    ctx.screen.flagged = true
    log({ type: 'input:flagged', source, signs, asking: ctx.screen.mode === 'ask' })
  }
  // The message the run starts with (a customer's, or a workflow's with its
  // inputs): screened once.
  if (typeof starterMessage.content === 'string') screenInput(starterMessage.content, 'message')

  // The assistant message just pushed, its text made what was sent.
  const replaceLastText = (text: string): void => {
    const last = messages[messages.length - 1]
    if (!last || last.role !== 'assistant' || typeof last.content === 'string') return
    const rest = last.content.filter((b) => b.type !== 'text')
    last.content = text ? [{ type: 'text', text }, ...rest] : rest.length ? rest : [{ type: 'text', text: '' }]
  }

  function pushMessage(message: Message): void {
    messages.push(message)
    newMessages.push(message)
    trace.message(message)
  }

  // See known-urls.ts's own doc comment — seeded once from this
  // session's full prior history (a resumed session's own tool results,
  // not just this run's), then kept current live as this run's own new
  // toollane:result events come in below. One map for the whole run, not
  // re-derived every turn.
  const knownUrlsByBase = collectKnownUrls(messages)
  // Tools the conversation already used come loaded.
  if (onDemand) {
    const used = onDemand.loadUsed(messages, toolSchemas)
    if (used.length) log({ type: 'tools:loaded', tools: used, used: true })
  }

  // Compacts the conversation to fit: earlier history first, else this
  // run's own tool results. Used when a call comes back "prompt too long",
  // and before a call once usage is over the hard limit.
  const compactNow = async (currentMessages: Message[]): Promise<Message[]> => {
    // newMessages (this turn's own content — not durably stored
    // anywhere else yet) must never be handed to the compactor at all.
    // An earlier version of this reconciliation tried to recover
    // newMessages *after* compaction by reusing whatever the
    // compactor's synthetic head contained — that's unsound: its cheap
    // "drain" stage doesn't produce a head at all, it just deletes old
    // messages outright, trusting there's a durable copy elsewhere.
    // That trust is only valid for the *prior* portion; only that
    // portion is safe to compact at all.
    const priorCount = currentMessages.length - newMessages.length
    const priorPortion = currentMessages.slice(0, priorCount)

    const result = await compactor.recover(priorPortion.map(flattenForBudget))
    if (result.action === 'unchanged') {
      // Nothing older to compact (a workflow run, or any first turn):
      // this run's own tool results are shortened instead, earlier
      // turns first, so the retry isn't the same request that failed.
      const shortened = shrinkRunToolResults(newMessages)
      log({ type: 'prompt:compaction', from: currentMessages.length, to: currentMessages.length })
      if (!shortened) return currentMessages
      messages = [...priorPortion, ...newMessages]
      return messages
    }
    log({ type: 'prompt:compaction', from: currentMessages.length, to: result.messages.length + newMessages.length })

    // Same tail-preservation reuse as before, just scoped to
    // priorPortion alone now — newMessages is appended back whole,
    // always, regardless of how large it's grown this turn.
    const preservedTailCount = Math.min(tailMessages, priorPortion.length)
    const structuredTail = priorPortion.slice(priorPortion.length - preservedTailCount)
    const newHead = result.messages.slice(0, result.messages.length - preservedTailCount)
    // Never start the preserved tail on an orphaned tool_result user message
    // whose matching assistant tool_use was summarized into newHead.
    while (
      structuredTail.length > 0 &&
      structuredTail[0].role === 'user' &&
      Array.isArray(structuredTail[0].content) &&
      structuredTail[0].content.some((b) => b.type === 'tool_result')
    ) {
      structuredTail.shift()
    }
    const recovered = [...newHead, ...structuredTail, ...newMessages]

    // Recovery.call() only ever returns {value, recoveries, truncated} —
    // it never hands back whatever `currentMessages` became after a
    // retry, so recovery would otherwise only ever affect the one
    // retried call. Reassigning the outer `messages` binding here (this
    // hook is the only place that has both the recovered array and a
    // reason to persist it) is what makes recovery durable: every
    // subsequent budgetTracker.check() in this loop, and the `history`
    // this function eventually returns, both see the compacted
    // conversation from this point on — not the original, ever-growing
    // one. newMessages itself needs no reconciliation at all — it was
    // never part of what could be compacted away.
    messages = recovered
    return recovered
  }
  const recovery = new Recovery<Message[]>({ onPromptTooLong: compactNow })

  trace.start({
    system: systemPrompt,
    tools: toolSchemas.map((t) => t.name),
    model: modelLabel,
    history: [...messages],
    starter: starterMessage,
    resumed: typeof starterMessage.content !== 'string' && starterMessage.content.some((b) => b.type === 'tool_result'),
  })
  pushMessage(starterMessage)

  let turn = 0
  let nudges = 0
  // Each call (tool and input) failing the same way, in a row: its error
  // and how often. A success, or a different error, starts it over.
  const failing = new Map<string, { error: string; count: number }>()
  let stuck: { tool: string; error: string; count: number } | undefined
  const stopped = (): RunAgentResult => {
    log({ type: 'loop:stopped' })
    return { text: 'Stopped: the run was cancelled before it finished.', history: messages, newMessages, stopReason: 'aborted' }
  }
  // A reply cut off at the output limit: how often it was continued this
  // run, and its text so far.
  let continuations = 0
  let partial = ''

  for (;;) {
    turn++
    // Stopped: ends here, between steps, with every tool call answered.
    if (signal?.aborted) return stopped()
    // Over a spend cap: stops before the next model call (not in a test run).
    const capped = evalMode ? undefined : spendCapReached(scope.agent, ctx.config)
    if (capped) {
      log({ type: 'spend:capped', reason: capped })
      return { text: `Stopped: ${capped}`, history: messages, newMessages, stopReason: 'spend_cap' }
    }
    if (turn > maxTurns) {
      const text = `Stopped after ${maxTurns} turns without a final answer — the agent may be stuck in a loop.`
      pushMessage({ role: 'assistant', content: text })
      log({ type: 'loop:max_turns', maxTurns })
      return { text, history: messages, newMessages, stopReason: 'max_turns' }
    }

    let budget = budgetTracker.check(messages.map(flattenForBudget))
    log({ type: 'budget:check', ...budget })
    // Over the hard limit: compact before sending, not after the provider
    // refuses it.
    if (budget.action === 'over_hard_limit') {
      await compactNow(messages)
      budget = budgetTracker.check(messages.map(flattenForBudget))
    }
    // Past the soft limit: a reminder to wrap up, on this call only. It's
    // added to the latest message as sent, never kept in the history (so
    // it isn't repeated turn after turn), and not to the system prompt (so
    // a cached prompt stays cached).
    const reminder = budget.action === 'ok' ? undefined : BUDGET_REMINDER

    // recovery.call()'s own return also includes `recoveries` (which of
    // its three failure modes fired this call) and `truncated` — not
    // used here: prompt:compaction above already reports the one
    // recovery type that's actually wired to a real hook (onPromptTooLong),
    // and there's no second type yet to justify a second, more generic
    // event just to aggregate it (see PromptCompactionEvent's own doc
    // comment for the removed 'recovery:summary').
    // Recorded inside the retried call, not after it, so a retry that
    // spent tokens and then failed is still counted.
    let response: ModelResponse
    try {
    ;({ value: response } = await recovery.call(async (msgs) => {
      const started = Date.now()
      let result: ModelResponse
      try {
        // A model call in flight when the run is stopped is let go.
        result = await untilStopped(modelCall(reminder ? withReminder(msgs, reminder) : msgs, systemPrompt, toolSchemas), signal)
      } catch (err) {
        trace.llm({ sent: msgs, error: err, durationMs: Date.now() - started, model: modelLabel })
        throw err
      }
      // A fallback model answered: priced and traced as itself.
      const served = result.model ?? modelLabel
      if (result.fallback) log({ type: 'model:fallback', from: result.fallback.from, to: served, reason: result.fallback.reason })
      trace.llm({ sent: msgs, response: result, durationMs: Date.now() - started, model: served })
      if (result.usage) {
        recordUsage({
          at: new Date().toISOString(),
          agent: toolContext.agentName,
          tenant: toolContext.tenant,
          sessionId: toolContext.sessionId,
          ...served,
          inputTokens: result.usage.input_tokens,
          outputTokens: result.usage.output_tokens,
          ...(result.usage.cached_input_tokens ? { cachedInputTokens: result.usage.cached_input_tokens } : {}),
          durationMs: Date.now() - started,
        })
      }
      return result
    }, messages))
    } catch (err) {
      if (signal?.aborted) return stopped()
      throw err
    }

    // Cut off at the output limit in a tool call: its arguments may be
    // incomplete, so it isn't run. The rest of the reply is kept, and the
    // model is asked to make the call again.
    const cut = response.stop_reason === 'max_tokens'
    if (cut && response.content.some((b) => b.type === 'tool_use') && continuations < MAX_CONTINUATIONS) {
      continuations++
      const kept = response.content.filter((b) => b.type !== 'tool_use')
      pushMessage({ role: 'assistant', content: kept.some((b) => b.type === 'text') ? kept : [...kept, { type: 'text', text: '(cut off)' }] })
      pushMessage({ role: 'user', content: REDO_CUT_TOOL_CALL })
      log({ type: 'loop:truncated', toolCall: true, continued: true })
      continue
    }

    // The model's full response — text and tool_use blocks alike, with
    // real ids — becomes this turn's assistant message verbatim. Every
    // tool_use block emitted here gets a matching tool_result pushed
    // below before the loop continues; a real model API expects exactly
    // that pairing on the next request, not a prose summary of it.
    // (Still cut off in a tool call after MAX_CONTINUATIONS: its calls are
    // dropped, not run half-written.)
    const toolUseBlocks = cut ? [] : response.content.filter((b) => b.type === 'tool_use')
    const kept = cut ? response.content.filter((b) => b.type !== 'tool_use') : response.content
    pushMessage({ role: 'assistant', content: kept.length ? kept : [{ type: 'text', text: '(cut off)' }] })

    if (toolUseBlocks.length === 0) {
      // A final answer cut off at the output limit: the model goes on from
      // where it stopped, and the parts are joined. After MAX_CONTINUATIONS
      // it says it was cut off, not passed off as finished.
      if (cut && continuations < MAX_CONTINUATIONS) {
        continuations++
        partial += textOf(response.content)
        pushMessage({ role: 'user', content: CONTINUE_CUT_REPLY })
        log({ type: 'loop:truncated', toolCall: false, continued: true })
        continue
      }
      if (cut) log({ type: 'loop:truncated', toolCall: false, continued: false })
      const text = partial + textOf(response.content) + (cut ? CUT_OFF_NOTE : '')
      partial = ''
      // Nobody can answer a question in an unattended run's last reply:
      // it goes back for the agent to ask with a call.
      if (unattended && nudges < MAX_UNATTENDED_NUDGES && (await asksThePerson(modelCall, text))) {
        nudges++
        pushMessage({ role: 'user', content: UNATTENDED_NUDGE })
        continue
      }
      const sent = await checkReply(text, true)
      if (sent !== text) replaceLastText(sent)
      log({ type: 'loop:done', text: sent })
      return { text: sent, history: messages, newMessages }
    }

    // The model's own text alongside a tool_use request (its "I'll do X"
    // preamble) is already durable via pushMessage above, but the only
    // *live* SSE event that ever carries assistant text is 'done', which
    // fires once at the very end of the whole turn — a live caller
    // watching this turn in progress (adapters/http.ts's streaming route,
    // the playground) would otherwise jump straight from "thinking..." to
    // an approval/question card with zero explanation, and only ever see
    // this sentence later, after a refresh replays stored history —
    // confirmed live.
    const preambleWritten = textOf(response.content)
    const preambleText = preambleWritten ? await checkReply(preambleWritten, false) : ''
    if (preambleText !== preambleWritten) replaceLastText(preambleText)
    if (preambleText) log({ type: 'assistant:text', text: preambleText })

    const resultBlocks: ModelContentBlock[] = []
    const approvedCalls: LaneCall[] = []
    const deniedTools: string[] = []
    // A DurableApprover/DurableQuestionHandler deferred this call to a
    // durable record instead of resolving it inline (see
    // HUMAN_IN_THE_LOOP.md) — collected separately from
    // approvedCalls/deniedTools since it's neither run now nor denied now.
    // No tool_result is pushed for these yet; the batch's post-loop
    // handling below decides what happens to them. One shared array for
    // both kinds (not two parallel ones) — see PendingItem's own doc
    // comment for why a mixed batch has to share one checkpoint.
    const pending: PendingItem[] = []
    // Keyed by tool_use id — approvedCalls (a toollane LaneCall) has no
    // room for extra fields of its own, and toolLane.run's own results
    // only carry `id`/`name`/status, not anything about the *decision*
    // that let a call through in the first place (or what it was even
    // called with). This is what lets the reason still get attached to
    // the right tool_result once execution finishes below, and lets the
    // 'tool:result' live event (see below) report the same args a
    // resumed/refreshed view of this same call would show, without
    // changing toollane's own types.
    const approvedMetaById = new Map<string, { reason: string; args: Record<string, unknown> }>()

    for (const block of toolUseBlocks) {
      // Before anything else looks at this block's own input at all
      // (Skill's own args included) — see known-urls.ts's own doc
      // comment: a URL the model just copied from an earlier tool
      // result into this call's own arguments gets snapped back to the
      // known-good one sharing its base, if they differ.
      correctToolUseInput(block, knownUrlsByBase)

      // Skill invocation injects instructions into context; it isn't a
      // real tool call and doesn't need ActAuth gating or ToolLane
      // scheduling — but it's still a tool_use block the model emitted,
      // so it still needs a tool_result to answer it, same as any other.
      if (block.name === 'Skill' && skillGarden && runningSkill && block.input?.skill === runningSkill) {
        resultBlocks.push({ type: 'tool_result', tool_use_id: block.id!, content: `You are running "${runningSkill}" now: its instructions are in the run's first message. Follow them from there.` })
        continue
      }
      if (block.name === 'Skill' && skillGarden) {
        const skillName = typeof block.input?.skill === 'string' ? block.input.skill : ''
        const rawParams = block.input?.params
        const params = rawParams && typeof rawParams === 'object' && !Array.isArray(rawParams)
          ? Object.fromEntries(Object.entries(rawParams as Record<string, unknown>).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)]))
          : undefined
        try {
          const body = skillGarden.invoke(skillName, block.input?.args as string | undefined, params)
          log({ type: 'skill:loaded', skill: skillName })
          // Its other files, to read when its instructions point to them.
          const files = skillFolderFiles(skillName)
          const more = files.length
            ? `\n\n[This skill's folder also has: ${files.slice(0, 40).join(', ')}${files.length > 40 ? `, and ${files.length - 40} more` : ''}. Read one with system_read_skill_file when the instructions point to it. Its scripts can't be run here.]`
            : ''
          resultBlocks.push({ type: 'tool_result', tool_use_id: block.id!, content: body + more })
        } catch (err) {
          resultBlocks.push({
            type: 'tool_result',
            tool_use_id: block.id!,
            content: `ERROR: ${err instanceof Error ? err.message : String(err)}`,
            is_error: true,
          })
        }
        continue
      }

      // Tools loaded when needed: use_tools answers here, not gated (it
      // runs nothing), and its tools go with the next model call.
      if (onDemand && block.name === USE_TOOLS) {
        const answer = onDemand.answer(block.input, toolSchemas)
        if (answer.loaded.length) log({ type: 'tools:loaded', tools: answer.loaded })
        resultBlocks.push({ type: 'tool_result', tool_use_id: block.id!, content: answer.content, ...(answer.isError ? { is_error: true } : {}) })
        continue
      }
      // A tool of its own called before it was loaded: it runs as any
      // call does (gated as usual), and is loaded from here on.
      if (onDemand && toolsByName.has(block.name!) && !onDemand.loaded.has(block.name!) && onDemand.all.has(block.name!)) onDemand.load([block.name!], toolSchemas)

      // A tool the agent doesn't have (a name the model made up, or one
      // from an earlier setup): an error result, before any approval is
      // asked for, so nobody is asked to approve a tool that isn't there.
      if (!toolsByName.has(block.name!)) {
        const known = toolSchemas.map((t) => t.name).join(', ')
        const content = onDemand
          ? `Unknown tool: ${block.name}. It isn't one of this agent's tools: load one from the list in the system prompt with ${USE_TOOLS}, or find one with its query.`
          : `Unknown tool: ${block.name}. It isn't one of this agent's tools; use one of: ${known || 'none'}.`
        resultBlocks.push({ type: 'tool_result', tool_use_id: block.id!, content, is_error: true })
        log({ type: 'tool:result', id: block.id!, tool: block.name!, args: block.input ?? {}, detailText: 'unknown tool', statusText: 'Not run: no such tool.' })
        continue
      }

      // A test run: a call the case's own run made gets the reply it got
      // then (the same tool, the same identifying arguments), so a test
      // sees what that run saw, today's web page or not. Of the rest, only
      // an allowed call that just reads is made; any other gets a note. It
      // never reaches the outside world.
      if (evalMode) {
        const tool = toolsByName.get(block.name!)
        const input = block.input ?? {}
        // A question: nobody is there to answer a test run, so it isn't
        // asked (asking would wait on a person, or on stdin, until the
        // test times out).
        if (tool === askUserTool) {
          resultBlocks.push({ type: 'tool_result', tool_use_id: block.id!, content: "not asked: this is a test run, with nobody to answer. Go on with your best judgment, and say in your result what you would have asked." })
          evalMode.onStandIn?.({ tool: block.name!, input, replayed: false })
          log({ type: 'tool:result', id: block.id!, tool: block.name!, args: input, detailText: 'test run', statusText: 'Not asked (test run).' })
          continue
        }
        // A tool its rules never let run is refused, as in a real run, not
        // stood in for as if it had worked.
        if (tool && !systemToolInstances.has(tool) && evalMode.rules.resolve(block.name!, input, scope)[0] === 'deny') {
          resultBlocks.push({ type: 'tool_result', tool_use_id: block.id!, content: `Denied: ${block.name} never runs for this agent (its permission is Never).`, is_error: true })
          log({ type: 'tool:result', id: block.id!, tool: block.name!, args: input, detailText: 'test run', statusText: 'Denied (its permission is Never).' })
          continue
        }
        const reads = tool && !evalMode.neverRun.has(tool) && evalMode.readOnly({ id: block.id!, name: block.name!, execute: async () => undefined })
        const ownTool = tool && systemToolInstances.has(tool) && !evalMode.neverRun.has(tool)
        const isAllowedEphemeralCode = tool?.name === 'system_execute_code' && evalMode.rules.resolve(block.name!, input, scope)[0] === 'allow'
        const standIn = tool && !ownTool && !isAllowedEphemeralCode && !(reads && evalMode.rules.resolve(block.name!, input, scope)[0] === 'allow')
        const at = tool && !ownTool ? replayIndex(evalMode.replay, block.name!, input) : -1
        if (standIn || at >= 0) {
          const recorded = at >= 0 ? evalMode.replay.splice(at, 1)[0] : undefined
          const content = recorded
            ? capToolResult(recorded.result, maxToolResult)
            : "not run: this is a test run, so a call that changes something, or would need approval, isn't made. Assume it worked as you asked, carry on, and say in your result that you would have made it."
          resultBlocks.push({ type: 'tool_result', tool_use_id: block.id!, content, ...(recorded?.failed ? { is_error: true } : {}) })
          evalMode.onStandIn?.({ tool: block.name!, input, replayed: Boolean(recorded) })
          log({ type: 'tool:result', id: block.id!, tool: block.name!, args: input, detailText: 'test run', statusText: recorded ? 'Not run (test run): replayed its reply from the original run.' : 'Not run (test run).' })
          continue
        }
      }

      // Every call, system tools included, is checked against its tool's
      // input schema and then the agent's beforeToolCall hook, before any
      // rule sees it: a rule comparing amount > 500 can't judge "$1,000",
      // and a compliance hook has to see schedule_* and ask_user too.
      const calledTool = toolsByName.get(block.name!)!
      const badInput = inputError(block.input ?? {}, calledTool.input_schema as Record<string, unknown> | undefined)
      if (badInput) {
        resultBlocks.push({ type: 'tool_result', tool_use_id: block.id!, content: `Not run: invalid arguments: ${badInput}. Fix them and call it again.`, is_error: true })
        log({ type: 'tool:result', id: block.id!, tool: block.name!, args: block.input ?? {}, detailText: badInput, statusText: 'Not run: invalid arguments.' })
        continue
      }
      const before = await runBeforeToolCall(hooks, { agent: scope.agent, agentDir: hookAgentDir, tenant: scope.tenant, sessionId, ...customerFields, env: toolContext.env, tool: block.name!, args: block.input ?? {}, toolUseId: block.id! })
      const systemTool = systemToolInstances.has(calledTool)
      const isMemWrite = calledTool === memoryTool && isMemoryWriteAction(before.action === 'deny' ? block.input : before.args)
      if (before.action === 'deny' || (before.action === 'ask' && systemTool && !isMemWrite)) {
        const reason = before.action === 'deny' ? before.reason : `${before.reason} (a system tool can't wait for approval, so it's denied)`
        // A guard's block is a decision like a person's: in the audit log,
        // so it can be found and shown (Audit's Blocked by a guard). Not
        // for a test run, which never reaches the outside world anyway.
        if (!evalMode) recordEvent({ agent: scope.agent, kind: 'decision', by: 'guard', data: { tool: block.name!, approved: false, guard: true, reason, ...(sessionId ? { session_id: sessionId } : {}) } })
        log({ type: 'actauth:decision', tool: block.name!, decision: 'deny', reason })
        deniedTools.push(block.name!)
        resultBlocks.push({ type: 'tool_result', tool_use_id: block.id!, content: `denied: ${reason}`, is_error: true })
        log({ type: 'tool:result', id: block.id!, tool: block.name!, args: block.input ?? {}, detailText: reason, statusText: 'Denied.' })
        continue
      }
      const callInput = before.args
      // Arguments a hook rewrote must still fit the tool's schema.
      const badRewrite = callInput !== (block.input ?? {}) ? inputError(callInput, calledTool.input_schema as Record<string, unknown> | undefined) : undefined
      if (badRewrite) {
        const reason = `beforeToolCall hook produced invalid arguments: ${badRewrite}`
        log({ type: 'actauth:decision', tool: block.name!, decision: 'deny', reason })
        deniedTools.push(block.name!)
        resultBlocks.push({ type: 'tool_result', tool_use_id: block.id!, content: `denied: ${reason}`, is_error: true })
        log({ type: 'tool:result', id: block.id!, tool: block.name!, args: block.input ?? {}, detailText: reason, statusText: 'Denied.' })
        continue
      }
      const hookForcedAsk = before.action === 'ask' ? before.reason : undefined

      // Memory writes (remember/replace/forget) never blindly auto-save when:
      // 1. Suspicious instructions were flagged in this turn (even under default 'flag' mode) -> hard denied.
      // 2. Explicit actauth.yml rule on system_memory denies/asks, OR Safe Mode / askBeforeChanges,
      //    OR untrusted outside content was read in this turn -> escalated through Gate for human approval.
      let memoryGateAsk: string | undefined
      if (isMemWrite) {
        if (ctx.screen.flagged) {
          const reason = 'Blocked saving memory: suspicious instructions were detected earlier in this turn.'
          if (!evalMode) recordEvent({ agent: scope.agent, kind: 'decision', by: 'guard', data: { tool: block.name!, approved: false, guard: true, reason, ...(sessionId ? { session_id: sessionId } : {}) } })
          log({ type: 'actauth:decision', tool: block.name!, decision: 'deny', reason })
          deniedTools.push(block.name!)
          resultBlocks.push({ type: 'tool_result', tool_use_id: block.id!, content: `denied: ${reason}`, is_error: true })
          log({ type: 'tool:result', id: block.id!, tool: block.name!, args: callInput, detailText: reason, statusText: 'Denied.' })
          continue
        }
        const [explicitMemDec, explicitMemRule] = ownRules.resolve('system_memory', callInput, scope)
        if (explicitMemRule && explicitMemDec === 'deny') {
          const reason = `Rule "${explicitMemRule.name}" denies system_memory writes.`
          log({ type: 'actauth:decision', tool: block.name!, decision: 'deny', reason })
          deniedTools.push(block.name!)
          resultBlocks.push({ type: 'tool_result', tool_use_id: block.id!, content: `denied: ${reason}`, is_error: true })
          log({ type: 'tool:result', id: block.id!, tool: block.name!, args: callInput, detailText: reason, statusText: 'Denied.' })
          continue
        }
        if (!evalMode) {
          memoryGateAsk =
            hookForcedAsk ??
            (askBeforeChanges ? 'Test run (ask before changes): confirm before modifying saved memory.' : undefined) ??
            (safeMode() ? 'Global Safe Mode: confirm before modifying saved memory.' : undefined) ??
            (untrustedSources.size > 0 && !memoryCfg.allowUntrustedWrites
              ? `Untrusted outside content was read (${[...untrustedSources].join(', ')}): confirm before saving to persistent memory.`
              : undefined) ??
            (explicitMemRule && explicitMemDec === 'ask' ? `Rule "${explicitMemRule.name}" requires approval for system_memory writes.` : undefined)
        }
      }

      // Checked before the systemToolInstances bypass just below (which
      // would otherwise auto-run ask_user's own execute() straight away,
      // in-process) — when the resolved QuestionHandler for this channel
      // is durable (isDurableQuestionHandler — see its own doc comment,
      // mirroring Gate's isDurableApprover), a system_ask_user call gets
      // the exact same bucket-then-execute treatment a durably-gated tool
      // call gets from gate.evaluate() below, never actually invoking the
      // tool's own execute()/onPending live path at all. See PendingItem's
      // own doc comment for why this shares `pending` with approvals
      // rather than its own separate array. Identity, not name
      // (`toolsByName.get(...) === askUserTool`, not `block.name ===
      // 'system_ask_user'`) — same reasoning the systemToolInstances check
      // just below already uses: an agent that deliberately overrode the
      // name with its own ToolDefinition must still fall through to
      // gate.evaluate() like any other tool, not get silently swallowed
      // into the durable-question bucket just because the name happens to
      // match. The *live* case (questionHandler resolved to something,
      // just not durable — including the hard CliQuestionHandler default)
      // deliberately falls through to the systemToolInstances bypass below
      // unchanged — see RunAgentOptions.questionHandler's own doc comment
      // for why that half isn't wired to this resolved value yet.
      if (toolsByName.get(block.name!) === askUserTool && isDurableQuestionHandler(questionHandler)) {
        const question = String(callInput.question ?? '')
        const questionOptions = Array.isArray(callInput.options) ? callInput.options.map(String) : undefined
        const caseSummary = typeof callInput.case_summary === 'string' && callInput.case_summary.trim() ? callInput.case_summary.trim().slice(0, 400) : undefined
        const questionReasons = Array.isArray(callInput.reasons)
          ? [...new Set(callInput.reasons.map((r) => String(r ?? '').trim().slice(0, 160)).filter(Boolean))].slice(0, 5)
          : undefined
        const { pendingId } = questionHandler.notifyPendingQuestion(question, questionOptions, scope.agent, sessionId)
        // No 'tool:started'/'tool:result' here — same reasoning the
        // durably-gated 'pending' branch below has: nothing to report
        // until a resolve call answers it, later, possibly in a
        // different process.
        pending.push({
          kind: 'question',
          toolUseId: block.id!,
          tool: block.name!,
          args: {
            question,
            options: questionOptions,
            ...(caseSummary ? { case_summary: caseSummary } : {}),
            ...(questionReasons?.length ? { reasons: questionReasons } : {}),
          },
          pendingId,
          reason: question,
        })
        continue
      }

      // See systemToolInstances' own doc comment above — bypasses
      // gate.evaluate entirely, not just auto-approves through it, since
      // ask_user itself can be the approver's own only way to ask a human
      // anything in the first place.
      if (systemTool && !memoryGateAsk) {
        log({ type: 'actauth:decision', tool: block.name!, decision: 'allow', reason: 'system tool — always allowed' })
        approvedMetaById.set(block.id!, { reason: 'system tool — always allowed', args: callInput })
        // Fired the moment the decision is in, not once execution finishes
        // (see the 'tool:started' vs 'tool:result' split below) — a system
        // tool can still be slow, and this is the one path that had no
        // interactive card of its own to show something sooner.
        log({ type: 'tool:started', id: block.id!, tool: block.name!, args: callInput, detailText: 'system tool — always allowed' })
        approvedCalls.push({
          id: block.id!,
          name: block.name!,
          execute: (callSignal) => calledTool.execute(callInput, { ...toolContext, signal: callSignal, idempotencyKey: idempotencyKeyFor(scope.agent, sessionId, block.id!) }),
          timeoutMs: calledTool.timeoutMs ?? toolTimeoutMs,
        })
        continue
      }

      const forcedAskReason = memoryGateAsk ?? hookForcedAsk
      const staticDecision = memoryGateAsk ? 'allow' : rules.resolve(block.name!, callInput, scope)[0]
      const willAsk = forcedAskReason ? staticDecision !== 'deny' : staticDecision === 'ask'
      const callPreview =
        calledTool.preview && willAsk
          ? await computeToolPreview(calledTool, callInput, toolContext)
          : undefined
      setPendingPreview(callPreview)
      let decision: Awaited<ReturnType<typeof gate.evaluate>>
      try {
        const effectiveGate =
          forcedAskReason && staticDecision === 'allow'
            ? new Gate(
                new RuleSet(
                  [{ name: forcedAskReason, scopePattern: '*/*/*', tool: block.name!, decision: 'ask' }],
                  'ask',
                ),
                wrappedApprover,
              )
            : gate
        decision = await effectiveGate.evaluate(block.name!, callInput, scope)
        if (forcedAskReason && staticDecision === 'allow' && !decision.reason.includes(forcedAskReason)) {
          decision = { ...decision, reason: forcedAskReason }
        }
      } finally {
        setPendingPreview(undefined)
      }
      log({ type: 'actauth:decision', tool: block.name!, decision: decision.decision, reason: decision.reason })
      if (decision.decision === 'allow') {
        approvedMetaById.set(block.id!, { reason: decision.reason, args: callInput })
        // Fired the instant the decision is in, not once execution
        // finishes below — closes what would otherwise be a multi-second
        // silent gap while a slow call runs. Always emitted, whether or
        // not a human was actually asked live: run-agent.ts itself has no
        // notion of "already shown elsewhere" — that's a rendering
        // decision, and belongs to whichever channel adapter is actually
        // presenting this turn (see web/playground.ts's own
        // wasAskedInteractively, which decides whether this duplicates an
        // approval card already on screen), not to the engine loop.
        log({ type: 'tool:started', id: block.id!, tool: block.name!, args: callInput, detailText: decision.reason })
        approvedCalls.push({
          id: block.id!,
          name: block.name!,
          execute: (callSignal) => calledTool.execute(callInput, { ...toolContext, signal: callSignal, idempotencyKey: idempotencyKeyFor(scope.agent, sessionId, block.id!) }),
          timeoutMs: calledTool.timeoutMs ?? toolTimeoutMs,
        })
      } else if (decision.decision === 'pending') {
        // No 'tool:started'/'tool:result' here — unlike a live 'ask',
        // this call isn't running and isn't decided yet; it genuinely
        // has nothing to report until a resolve call answers it, later,
        // possibly in a different process. See 'loop:pending_approval'
        // below (once every block in the batch is known) for the live
        // signal this batch needed a durable decision.
        pending.push({
          kind: 'approval',
          toolUseId: block.id!,
          tool: block.name!,
          args: callInput,
          pendingId: decision.pendingId!,
          reason: decision.reason,
          ...(callPreview ? { preview: callPreview } : {}),
        })
      } else {
        // Every requested tool gets exactly one tool_result back — a
        // denied call is not simply dropped, or the model has no way to
        // tell "denied" apart from "hasn't run yet" and may just
        // re-request it forever. Recorded even though this turn is about
        // to stop (see deniedTools below) — a later message continuing
        // this same session still needs a complete, consistent history,
        // not a dangling tool_use with no answer.
        deniedTools.push(block.name!)
        resultBlocks.push({
          type: 'tool_result',
          tool_use_id: block.id!,
          content: `denied: ${decision.reason}`,
          is_error: true,
        })
        // Always emitted — see the 'allow' branch's own comment above on
        // why this engine loop no longer decides whether a live UI
        // already has some other representation of this decision on
        // screen (an approval card that went through an interactive
        // ask). That's a rendering call, made by whichever channel
        // adapter is presenting this turn.
        log({ type: 'tool:result', id: block.id!, tool: block.name!, args: block.input ?? {}, detailText: decision.reason, statusText: 'Denied.' })
      }
    }

    if (deniedTools.length > 0) {
      // A denial cancels the *whole* batch, not just the call(s) that
      // were themselves denied — an approved sibling call from the same
      // turn never runs at all, same reasoning Claude Code itself stops
      // an entire pending batch rather than quietly carrying out the
      // parts you didn't object to. Every approved call still gets
      // exactly one tool_result back regardless (the model emitted a
      // tool_use for it, so it needs an answer) — "skipped", not
      // "denied": it was never evaluated against its own rule, a
      // *different* call in the same turn was what stopped it.
      for (const call of approvedCalls) {
        log({ type: 'loop:skipped', name: call.name, deniedTools })
        const skipReason = `a sibling tool call in this turn (${deniedTools.join(', ')}) was denied`
        resultBlocks.push({
          type: 'tool_result',
          tool_use_id: call.id,
          content: `skipped: ${skipReason}`,
          is_error: true,
        })
        // A skipped call never went through gate.evaluate at all — no
        // approver, no interactive card, nothing live ever showed it was
        // even requested. Same reasoning as the straight-denied case
        // just above.
        log({ type: 'tool:result', id: call.id, tool: call.name, args: approvedMetaById.get(call.id)?.args, detailText: skipReason, statusText: 'Skipped.' })
      }
      // A pending call/question closes exactly the same way an
      // approved-but-never-run one does above — see HUMAN_IN_THE_LOOP.md's
      // own "denial closes the checkpoint immediately" semantics: since
      // this never actually becomes a checkpoint (the batch is resolved
      // synchronously right here), there's nothing durable left dangling —
      // only the DurableApprover's/DurableQuestionHandler's own pendingId
      // record, orphaned but harmless: a resolve call against it later
      // finds no checkpoint at all (never created) and no-ops, same as any
      // other unknown pendingId.
      for (const pendingItem of pending) {
        log({ type: 'loop:skipped', name: pendingItem.tool, deniedTools })
        const skipReason = `a sibling tool call in this turn (${deniedTools.join(', ')}) was denied`
        resultBlocks.push({
          type: 'tool_result',
          tool_use_id: pendingItem.toolUseId,
          content: `skipped: ${skipReason}`,
          is_error: true,
        })
        log({ type: 'tool:result', id: pendingItem.toolUseId, tool: pendingItem.tool, args: pendingItem.args, detailText: skipReason, statusText: 'Skipped.' })
      }
    } else {
      // result.id is the same id LaneCall.id was given above — the exact
      // per-call identity that makes it possible to link a result back
      // to the specific tool_use block that requested it, even when
      // several calls ran in the same parallel lane. The old
      // flattened-text design could only link by tool *name*, ambiguous
      // the moment two calls to the same tool ran in one turn.
      // Each result is reported as its call finishes; they go into the
      // history in the order the calls were made.
      const laneBlocks: ModelContentBlock[] = []
      const laneStartedAt = Date.now()
      for await (const result of toolLane.run(approvedCalls, signal)) {
        const meta = approvedMetaById.get(result.id)
        const after = await runAfterToolCall(hooks, {
          agent: scope.agent,
          agentDir: hookAgentDir,
          tenant: scope.tenant,
          sessionId,
          ...(ctx.customerId ? { customerId: ctx.customerId } : {}),
          tool: result.name,
          args: meta?.args ?? {},
          toolUseId: result.id,
          result: result.status === 'fulfilled' ? result.value : result.error,
          isError: result.status === 'rejected',
          durationMs: Date.now() - laneStartedAt,
        })
        const effectiveValue = after.value
        // Every call that ran is in the audit log, not only the ones a
        // person decided: what ran, with what, and whether it worked.
        if (!evalMode) {
          const argsText = safeJson(meta?.args ?? {})
          recordEvent({
            agent: scope.agent,
            kind: 'tool',
            data: {
              tool: result.name,
              ok: result.status === 'fulfilled',
              args: argsText.length > 2000 ? argsText.slice(0, 1999) + '\u2026' : meta?.args ?? {},
              ...(result.status === 'rejected' ? { error: String(result.error).slice(0, 500) } : {}),
              ms: Date.now() - laneStartedAt,
              ...(sessionId ? { session_id: sessionId } : {}),
              ...(ctx.customerId ? { customer_id: ctx.customerId } : {}),
            },
          })
        }
        const asJson = result.status === 'fulfilled' ? safeJson(effectiveValue) : `ERROR: ${effectiveValue}`
        // Text goes to the model as it is: quoting it again would escape
        // every quote and newline, more tokens for the same words.
        const plain = result.status === 'fulfilled' && typeof effectiveValue === 'string' ? effectiveValue : asJson
        // Outside content (an untrusted tool's result): screened, and
        // marked as data for the model.
        const untrusted = result.status === 'fulfilled' && toolsByName.get(result.name)?.untrusted === true
        if (untrusted) {
          untrustedSources.add(result.name)
          screenInput(plain, `tool:${result.name}`)
        }
        const summary = untrusted ? markUntrusted(plain, `tool:${result.name}`) : plain
        log({ type: 'toollane:result', name: result.name, summary })
        // A later tool call this same run (or a follow-up message in
        // this same session) can reference a URL from this result —
        // see known-urls.ts's own doc comment. Harmless no-op for a
        // non-JSON/error summary.
        recordKnownUrlsFromResult(asJson, knownUrlsByBase)
        // The same call failing the same way, again: say so, then stop.
        const key = `${result.name}\u0000${inputKey(meta?.args ?? {})}`
        let repeated = ''
        if (result.status === 'rejected') {
          const error = String(result.error)
          const before = failing.get(key)
          const count = before && before.error === error ? before.count + 1 : 1
          failing.set(key, { error, count })
          if (count >= REPEATED_ERROR_STOP) stuck = { tool: result.name, error, count }
          else if (count >= REPEATED_ERROR_WARN) {
            repeated = `\n\nThis exact call has now failed ${count} times in a row with the same error. Don't repeat it: try a different approach, or stop and say what's blocking you.`
            log({ type: 'loop:repeated_error', tool: result.name, count, stopped: false })
          }
        } else failing.delete(key)
        laneBlocks[approvedCalls.findIndex((c) => c.id === result.id)] = {
          type: 'tool_result',
          tool_use_id: result.id,
          // Capped: one large page or JSON reply can't fill the context
          // on its own. The log above keeps it whole.
          content: capToolResult(summary, maxToolResult) + repeated,
          is_error: result.status === 'rejected',
          reason: meta?.reason,
        }
        // Always emitted — this is what turns the earlier 'tool:started'
        // event's "Running…" placeholder into the real outcome (matched
        // by the same id), for every call regardless of how it got
        // approved. See the 'allow' branch's own comment above: deciding
        // whether this duplicates an approval card already on screen is
        // a rendering call for the channel adapter presenting this turn,
        // not something this engine loop tracks.
        log({
          type: 'tool:result',
          id: result.id,
          tool: result.name,
          args: meta?.args,
          detailText: meta?.reason,
          statusText: result.status === 'fulfilled' ? 'Approved.' : 'Error.',
        })
      }
      resultBlocks.push(...laneBlocks.filter(Boolean))

      // At least one call this batch is durably pending — resultBlocks is
      // incomplete (missing an entry for every pending item) and must
      // NOT be pushed as the completing tool_result message: a real model
      // API expects exactly one, complete, tool_result per tool_use
      // message, not a partial one now and a follow-up later. Stop here
      // instead — newMessages already ends at the dangling assistant
      // tool_use message pushed above, the same crash-recovery shape
      // session-store.ts's own hasUnresolvedToolCall already detects (see
      // RunAgentResult.stopReason's own doc comment). Turning this into a
      // durable TurnCheckpoint is the caller's job — this loop does no I/O.
      if (pending.length > 0) {
        // A mixed batch (both kinds present) reports 'pending_approval' —
        // see RunAgentResult.stopReason's own doc comment for why that's
        // the right call, not an arbitrary tie-break.
        const stopReason = pending.some((p) => p.kind === 'approval') ? 'pending_approval' : 'pending_question'
        log({ type: stopReason === 'pending_question' ? 'loop:pending_question' : 'loop:pending_approval', pendingIds: pending.map((p) => p.pendingId) })
        return {
          text: `Stopped — awaiting durable ${stopReason === 'pending_question' ? 'answer' : 'approval'} for: ${pending.map((p) => p.tool).join(', ')}.`,
          history: messages,
          newMessages,
          stopReason,
          pending: { resultsSoFar: resultBlocks, outstanding: pending },
        }
      }
    }

    pushMessage({ role: 'user', content: resultBlocks })

    // A call that kept failing the same way, after being told: the run
    // stops, every call answered, rather than spending turns on it.
    if (stuck) {
      log({ type: 'loop:repeated_error', tool: stuck.tool, count: stuck.count, stopped: true })
      const text = `Stopped: ${stuck.tool} failed ${stuck.count} times in a row with the same error: ${stuck.error.length > 300 ? stuck.error.slice(0, 299) + '\u2026' : stuck.error}`
      pushMessage({ role: 'assistant', content: text })
      return { text, history: messages, newMessages, stopReason: 'repeated_error' }
    }

    // Stop here, don't loop back for another model call — same reasoning
    // Claude Code itself stops and waits for you rather than working
    // around a tool call you just rejected, instead of silently handing
    // "denied: ..." to the model and letting it decide on its own what to
    // try next (retry the same tool, reach for a different one, or just
    // talk its way past the refusal).
    if (deniedTools.length > 0) {
      const text = `Stopped — you denied: ${deniedTools.join(', ')}. Send another message to continue.`
      pushMessage({ role: 'assistant', content: text })
      log({ type: 'loop:denied', deniedTools })
      return { text, history: messages, newMessages, stopReason: 'denied' }
    }
  }
}

/** Invokes an AgentConfig.onRunStart/onRunFinish callback per its own
 * never-awaited contract (see AgentConfig's own doc comments on each) —
 * whether `call()` throws synchronously or returns a rejected Promise,
 * the failure is logged, never surfaced to (or awaited by) the loop that
 * triggered it. One shared implementation for both hooks and both of
 * runAgent/resumeAgent's own call sites, rather than four copies of the
 * same try/catch-and-maybe-.catch dance. */
function fireLifecycleHook(label: string, agentName: string, call: () => void | Promise<void>): void {
  try {
    const result = call()
    if (result && typeof result.catch === 'function') {
      result.catch((err) => console.error(`[loopengine] ${label} threw for agent '${agentName}':`, err))
    }
  } catch (err) {
    console.error(`[loopengine] ${label} threw for agent '${agentName}':`, err)
  }
}

/** `cli` and `http_stream` both already deliver the start/finish signal
 * to whoever's actually waiting, synchronously, as part of that channel's
 * own normal response — a terminal that just ran the command, or an SSE
 * connection that already carries its own `session`/`done` events on the
 * exact same stream. Firing onRunStart/onRunFinish there too would just
 * be a second, redundant copy of information the caller already has, so
 * neither hook is invoked for those two channels — not left to each
 * implementation to notice and filter out itself the way `channel` in
 * the fired context still lets you filter *within* the channels this
 * does fire for (`http`, or no channel at all — a bespoke script has no
 * such guaranteed synchronous delivery to assume either way, so it still
 * fires there). */
function shouldFireLifecycleHooks(channel: ApproverChannel | undefined): boolean {
  return channel !== 'cli' && channel !== 'http_stream'
}

export async function runAgent(
  config: AgentConfig,
  modelCall: ModelCall,
  userMessage: string,
  history: Message[] = [],
  options: RunAgentOptions = {},
): Promise<RunAgentResult> {
  const ctx = await buildTurnContext(config, modelCall, options, history, userMessage)
  // config.onRunStart, if set, still wins outright over notifier's own
  // derived hook — see NotifierConfig's own doc comment on precedence.
  const onRunStart = config.onRunStart ?? (options.channel === 'http' && !options.callerDecides ? ctx.httpNotifier.onRunStart : undefined)
  if (onRunStart && shouldFireLifecycleHooks(options.channel)) {
    fireLifecycleHook('onRunStart', config.name, () =>
      onRunStart({ agent: config.name, tenant: ctx.scope.tenant, sessionId: options.sessionId, channel: options.channel, trigger: 'message' }),
    )
  }
  const result = await runLoop(ctx, [...history], [], { role: 'user', content: userMessage })
  const onRunFinish = config.onRunFinish ?? (options.channel === 'http' && !options.callerDecides ? ctx.httpNotifier.onRunFinish : undefined)
  if (onRunFinish && !result.pending && shouldFireLifecycleHooks(options.channel)) {
    fireLifecycleHook('onRunFinish', config.name, () =>
      onRunFinish({ agent: config.name, tenant: ctx.scope.tenant, sessionId: options.sessionId, channel: options.channel, text: result.text, stopReason: result.stopReason as 'max_turns' | 'denied' | undefined }),
    )
  }
  if (ctx.hooks?.onRunComplete) {
    fireLifecycleHook('hooks.onRunComplete', config.name, () =>
      ctx.hooks!.onRunComplete!({
        agent: config.name,
        tenant: ctx.scope.tenant,
        sessionId: options.sessionId,
        text: result.text,
        stopReason: result.stopReason,
        pendingCount: result.pending?.outstanding.length ?? 0,
        resumed: false,
      }),
    )
  }
  return result
}

/** Continues a turn durably paused on RunAgentResult.stopReason ===
 * 'pending_approval' — see HUMAN_IN_THE_LOOP.md for the full design.
 * `history` is durable session history including the dangling assistant
 * tool_use message the pause left behind (exactly what a caller's
 * SessionStore.getHistory/withSession already returns — this needs no
 * special resumed-session handling, since that message is real, already
 * on disk). `resolution` is the *complete* set of tool_result blocks
 * answering that message — every entry from a resolved TurnCheckpoint's
 * own resultsSoFar, once its outstanding is empty; assembling that is the
 * caller's job (core/durable-approvals.ts's own CheckpointStore only
 * stores it, it doesn't execute tools or know when a batch is complete —
 * see that module's own doc comment), not something this function
 * derives on its own.
 *
 * Pushes `resolution` as the completing message and picks the loop back
 * up from there — a fresh model call, now with the full picture, exactly
 * like a synchronous 'ask' would have continued if it hadn't needed to
 * pause at all. Can itself return with stopReason 'pending_approval'
 * again (the model's next round of tool calls hits another durably-gated
 * one), 'denied', 'max_turns', or a genuine finish — runLoop handles all
 * of those uniformly regardless of how this turn started. */
export async function resumeAgent(
  config: AgentConfig,
  modelCall: ModelCall,
  history: Message[],
  resolution: ModelContentBlock[],
  options: RunAgentOptions = {},
): Promise<RunAgentResult> {
  const ctx = await buildTurnContext(config, modelCall, options, history)
  const onRunStart = config.onRunStart ?? (options.channel === 'http' && !options.callerDecides ? ctx.httpNotifier.onRunStart : undefined)
  if (onRunStart && shouldFireLifecycleHooks(options.channel)) {
    fireLifecycleHook('onRunStart', config.name, () =>
      onRunStart({ agent: config.name, tenant: ctx.scope.tenant, sessionId: options.sessionId, channel: options.channel, trigger: 'resolution' }),
    )
  }
  // sessions.withSession's own load (adapters/http.ts's respondAfterResolution)
  // runs through the exact same hasUnresolvedToolCall check real crash
  // recovery uses — a durable pause deliberately leaves the identical
  // dangling-tool_use shape (see HUMAN_IN_THE_LOOP.md's own "same
  // crash-recovery shape... entered on purpose"), so session-store.ts has
  // no way to tell the two apart and injects its own synthetic
  // CRASH_RECOVERY_CONTINUATION message regardless. Only resumeAgent
  // itself knows, by the fact that it's being called at all with a real
  // resolution in hand, that this wasn't a crash — so it's the only place
  // that can safely strip that message back out before it ends up wedged
  // between the assistant's tool_calls message and the tool_result
  // answering it, which every OpenAI-wire-compatible provider rejects
  // outright (an assistant message with tool_calls must be immediately
  // followed by one tool message per call, nothing in between).
  const lastMessage = history[history.length - 1]
  const effectiveHistory = lastMessage?.role === 'user' && lastMessage.content === CRASH_RECOVERY_CONTINUATION ? history.slice(0, -1) : history
  const result = await runLoop(ctx, [...effectiveHistory], [], { role: 'user', content: resolution })
  const onRunFinish = config.onRunFinish ?? (options.channel === 'http' && !options.callerDecides ? ctx.httpNotifier.onRunFinish : undefined)
  if (onRunFinish && !result.pending && shouldFireLifecycleHooks(options.channel)) {
    fireLifecycleHook('onRunFinish', config.name, () =>
      onRunFinish({ agent: config.name, tenant: ctx.scope.tenant, sessionId: options.sessionId, channel: options.channel, text: result.text, stopReason: result.stopReason as 'max_turns' | 'denied' | undefined }),
    )
  }
  if (ctx.hooks?.onRunComplete) {
    fireLifecycleHook('hooks.onRunComplete', config.name, () =>
      ctx.hooks!.onRunComplete!({
        agent: config.name,
        tenant: ctx.scope.tenant,
        sessionId: options.sessionId,
        text: result.text,
        stopReason: result.stopReason,
        pendingCount: result.pending?.outstanding.length ?? 0,
        resumed: true,
      }),
    )
  }
  return result
}

/** A call made in a real run, with what came back: replayed in a test
 * run of the same case (RunAgentOptions.evalMode). */
export interface RecordedCall {
  tool: string
  input: Record<string, unknown>
  result: string
  failed?: boolean
}

export interface EvalModeOptions {
  /** The case's own run's calls, each replayed at most once. */
  replay?: RecordedCall[]
  /** Told of each call that wasn't made, and whether its reply was
   * replayed. */
  onStandIn?: (call: { tool: string; input: Record<string, unknown>; replayed: boolean }) => void
  /** In-memory skill overrides for testing drafted skill edits without
   * writing live SKILL.md files before Publish. */
  skillOverrides?: Record<string, SkillOverride>
}

// The same input, whatever order its keys are in.
function sameInput(a: unknown, b: unknown): boolean {
  return inputKey(a) === inputKey(b)
}

/** An input as text, its keys in order: the same input, the same text. */
function inputKey(v: unknown): string {
  const norm = (v: unknown): unknown => (Array.isArray(v) ? v.map(norm) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([x], [y]) => x.localeCompare(y)).map(([k, x]) => [k, norm(x)])) : v)
  return JSON.stringify(norm(v)) ?? ''
}

// Free text the model writes afresh each time ("objective": "Find
// today's stories about…"): a sentence, not an identifier.
function isProse(v: unknown): boolean {
  return typeof v === 'string' && (v.length > 80 || (v.match(/\s/g) ?? []).length >= 5)
}

/** The recorded call a test's call gets the reply of: the same tool and
 * input, else the same tool and the same identifying arguments (a URL, an
 * id, options), ignoring free text the model words differently each run,
 * else the same tool with every argument both calls give alike, one only
 * one of them gives (an option like maxAge) ignored. -1 for none. */
export function replayIndex(replay: RecordedCall[], tool: string, input: Record<string, unknown>): number {
  const exact = replay.findIndex((c) => c.tool === tool && sameInput(c.input, input))
  if (exact >= 0) return exact
  const identifying = (x: Record<string, unknown>) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined && !isProse(v)))
  const mine = identifying(input)
  if (!Object.keys(mine).length) return -1
  const same = replay.findIndex((c) => c.tool === tool && sameInput(identifying(c.input), mine))
  if (same >= 0) return same
  return replay.findIndex((c) => {
    if (c.tool !== tool) return false
    const theirs = identifying(c.input)
    const shared = Object.keys(mine).filter((k) => k in theirs)
    return shared.length > 0 && shared.every((k) => sameInput({ v: theirs[k] }, { v: mine[k] }))
  })
}

/** What a run's session shows of its calls, for replaying them in a test
 * run: each tool call with the reply it got. Questions are left out. */
export function recordedCalls(history: Message[]): RecordedCall[] {
  const calls: RecordedCall[] = []
  const byId = new Map<string, RecordedCall>()
  for (const m of history) {
    if (typeof m.content === 'string') continue
    for (const b of m.content) {
      if (b.type === 'tool_use' && b.name && b.id && b.name !== 'system_ask_user') {
        const call: RecordedCall = { tool: b.name, input: (b.input ?? {}) as Record<string, unknown>, result: '' }
        byId.set(b.id, call)
        calls.push(call)
      } else if (b.type === 'tool_result' && b.tool_use_id && byId.has(b.tool_use_id)) {
        const call = byId.get(b.tool_use_id)!
        call.result = typeof b.content === 'string' ? b.content : JSON.stringify(b.content ?? '')
        if (b.is_error) call.failed = true
      }
    }
  }
  return calls.filter((c) => c.result)
}
