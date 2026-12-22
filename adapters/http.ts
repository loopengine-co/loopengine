// Channel adapter #2: HTTP API. Deliberately built on node:http, not a
// framework — the point is that runAgent doesn't care what's calling it,
// so the adapter has no special integration surface to show off.
//
//   npx tsx adapters/http.ts
//
//   # single JSON response, once the whole loop finishes — customer-service
//   # defines its own sessionIdFor (see agents/customer-service/index.ts),
//   # so its request bodies key sessions off customerEmail; other agents
//   # take a plain sessionId field instead, or omit it entirely for a
//   # fresh one-off session (see defaultSessionIdFor below) — either way
//   # the response body echoes back whichever sessionId was actually used
//   curl -X POST localhost:8787/agents/customer-service/messages \
//     -H 'content-type: application/json' \
//     -d '{"customerEmail":"a@example.com","message":"order A-1001 arrived broken"}'
//
//   # same request, but as it happens: one SSE event per loop step
//   curl -N -X POST localhost:8787/agents/customer-service/messages/stream \
//     -H 'content-type: application/json' \
//     -d '{"customerEmail":"a@example.com","message":"order A-1001 arrived broken"}'
//
// Owns: routing by agent name, request/response shape, and (via
// SessionStore.withSession) making sure two concurrent requests for the
// *same* session don't race on read-modify-write of that session's
// history. What counts as "the same session" is deliberately not this
// file's call — see AgentConfig.sessionIdFor and defaultSessionIdFor below.
import { UNATTENDED_NOTE } from '#core/unattended.js'
import { randomUUID, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { basename, join } from 'node:path'
import {
  RequestBodyTooLargeError,
  checkCrossOriginMutation,
  getReadBody,
  readJsonBody,
  readLimitedJsonBody,
  readLimitedRawBuffer,
  readRawBody,
} from './http-helpers.js'
import { getEntry, listAgents, projectDir, registerAgent, unregisterAgent, updateAgent, type RegistryEntry } from '../core/agent-registry.js'
import { loadAgentModule, synthesizeCreateModelCall } from '#core/discover-agents.js'
import {
  editAgentFile,
  AgentEditNotSupportedError,
  AgentFileNotFoundError,
  type AgentEditResult,
  type AgentEditableFields,
} from '#web/agent-file-admin.js'
import { createSessionStore } from '../core/session-store.js'
import { createCheckpointStore, type TurnCheckpoint } from '#core/durable-approvals.js'
import { runAgent, resumeAgent, recordedCalls, loadRules, loadDefaultHooks, loadDefaultTools, resolveAgentHooks, loadSubagentAsTools, systemTools, systemSkillsDir } from '#core/run-agent.js'
import type { AgentConfig, AgentModelConfig, ToolDefinition } from '#core/agent-config.js'
import type { Message, ModelCall, ModelContentBlock, RunAgentResult } from '#core/run-agent.js'
import { SkillGarden } from '../core/skillgarden/index.js'
import { playgroundHtml } from '../web/playground.js'
import { agentsConfigPageHtml } from '../web/agents-config-page.js'
import { agentsListPageHtml } from '../web/agents-list-page.js'
import { interviewPageHtml } from '../web/interview-page.js'
import { radarPageHtml } from '../web/radar-page.js'
import { createRadarRoutes } from '#web/http/radar-routes.js'
import { createSpacesRoutes } from '#web/http/spaces-routes.js'
import { ensurePrimaryJob, PRIMARY_JOB_ID, syncAgentPromptFromMainJob, syncMainJobFromAgent } from '#web/agent-self-improve.js'
import { DEFAULT_SPACE_ID, getAgentSpace, matchesSpace, normalizeSpaceId, setAgentSpace } from '#core/spaces.js'
import {
  InterviewError,
  answerInterview,
  createFromCandidate,
  deleteInterview,
  finishInterview,
  getInterview,
  interviewTools,
  listInterviews,
  pickAgentModel,
  pickInterviewModel,
  previewCandidate,
  startInterview,
  setInterviewProject,
  type InterviewAgentSource,
} from '../web/interview-admin.js'
import { loadGatewayToolsFromDir, readGatewayToolsFromDir } from '#core/gateway-tools.js'
import { agentDir, agentDirFor, createAgentEnv } from '#core/agent-env.js'
import { setAgentPromptResolver } from '#core/agent-index-prompt.js'
import { AgentParamsError, readAgentJob, readAgentJobs, readWorkspacePolicies, agentAutoImproveChannels, setAgentAutoImprove, type ImproveCadence, setAgentDelivery, setAgentTodos, namesTool, setAgentTools, agentJobForToolsUsed, agentToolNames as resolveAgentToolNames, setAgentJobFields, setAgentJobName, validateAgentParams, agentPreviewMessage, agentRunMessage, type AgentJob, type AgentJobFields } from '#core/agent-jobs.js'
import { auditDb, agentDecisionsSince, agentToolSpansSince, countDecisionsSince, countCustomerCalls, customerCalls, recordCustomerCall, toolSpansSince, listTraceSpans, agentSnapshotContent, agentSnapshotFromContent, withoutRetired, type Version, type AgentSnapshot, eventPeople, verifyEventChain, getVersion, listEvents, listVersions, noteVersion, readMeta, recordEvent, runEvents, writeMeta, type AuditEventKind, type EventFilter } from '#core/audit-store.js'
import { caseRow, eventAction, eventsCsv, type EventNames } from '#web/audit-admin.js'
import { auditPageFor } from '#web/audit-page.js'
import { policiesPageHtml } from '#web/policies-page.js'
import { exampleArgs, guardsStateOf, hookFiles, policiesOverview, type GuardsState } from '#web/policies-overview.js'
import { channelsPageHtml } from '#web/channels-page.js'
import { channelsOverview } from '#web/channels-overview.js'
import { changeOf, describeChanges, keptBody, type FieldChange } from '#web/change-log.js'
import { agentSessionsSince, sessionUsage, usageBySession, usageSince, type UsageRow } from '#core/usage.js'
import { agentActivity } from '#web/agent-activity.js'
import { homeControl, CONTROL_DAYS } from '#web/home-control.js'
import { listDeliveries } from '#core/notifier-deliveries.js'
import { normalizeCustomerId } from '#core/customer-id.js'
import { apiKeyScopes, describeScopes, scopedRoute, type ApiKeyScope, type DecisionRef } from '#core/api-key-scope.js'
import { setSpendCheck } from '#core/spend-check.js'
import { clientKey, isLimitedRequest, rateLimiterFromEnv } from '#core/rate-limit.js'
import { spendCapReason } from '#web/spend-caps.js'
import { limitHints } from '#web/limit-hints.js'
import { safeMode } from '#core/safe-mode.js'
import { agentImprovementFocus, agentImprovementOutcome, agentHealth, type ImprovementOutcome, type ImprovementWatch, type AgentHealth } from '#web/agent-health.js'
import { buildAgentAudit, type AgentAudit } from '#web/agent-audit.js'
import { agentAuditReportHtml } from '#web/agent-audit-report.js'
import { compressResponses, serveConsoleAsset } from '#web/response-compression.js'
import { EvidenceError, MAX_CASES, rotatableAgentCases, type EvalRound, adoptAgentDraftEvaluation, publishedAgentResults, evalCaseDetail, improveAgentFromEvaluation, pickAgentJudge, setAgentJudgeModel, type EvalCaseDetail, type JudgedAgent, type SeenCall, type StandIn, draftAgentEvalStatus, publishAgentCheck, feedbackSourceOf, addAgentEvalCase, agentEvalCandidates, readAgentEvals, removeAgentEvalCase, runFeedbackFrom, startAgentEvalRound, stopAgentEvalRound } from '#web/agent-evals.js'
import { AgentRunner, getAgentRun, getAgentRunStore, listAgentRuns, agentRunsSince, searchAgentRuns, agentVersionOf, type AgentRun } from '#core/agent-runs.js'
import { CallbackUrlError, appGets, callbackSecret, deliverCallback, runCallbackPayload, type CallbackPending, type RunAppEvent, type RunCallbackEvent, type RunDecisionsTo } from '#core/run-callbacks.js'
import {
  TriggerError, checkRunDelivery, createAgentTrigger, deliveryId, fillChatNotice, findAgentTriggerByToken, getAgentTriggerStore, listAgentTriggers, paramsFromPayload, parsePayload, passesFilter,
  publicAgentTrigger, recordAgentTriggerDelivery, resultToChat, rotateAgentTrigger, updateAgentTrigger, verifySenderSignature, applyAgentTriggerSettings, checkAgentTriggerSettings, type AgentTrigger,
} from '#core/agent-triggers.js'
import { TRUSTED_PROXY_IDENTITY_HEADER, verifyProxyIdentity } from '#core/trusted-proxy.js'
import { agentsFor, canDecide, inboxOnly, inboxOnlyAllows, roleLabel, workspaceRole, type WorkspaceRole } from '#core/workspace-roles.js'
import { reportRun, toolsRun, usedTool } from '#core/run-events.js'
import { createRollbackToken, decidePath, feedbackPath, verifyDecisionToken, verifyFeedbackToken, verifyRollbackToken } from '#core/approval-links.js'
import { type BackgroundJob, backgroundFor, backgroundReported, backgroundResultMessage, backgroundRunning, setBackgroundFinisher } from '#core/background-work.js'
import { agentFiles, setSharedLinkBase } from '#core/shared-files.js'
import { handleSharedLink } from '#web/http/shared-files-route.js'
import { SETTLE_DAYS, agentEvalCasesFromSuggestion, agentFeedbackSummary, isActionableAgentFeedback, isRunOfAgentVersion, suggestAgentImprovements, suggestedAgentToolList } from '#web/agent-feedback.js'
import { agentModelOptions, otherAgentDraftChanges, withTriedAgentModel, type SeenModels } from '#web/agent-model-trial.js'
import { rollbackPageHtml } from '#web/rollback-page.js'
import { autoPublishableAgentDraft, closeAgentNudge, isAgentNudgeOpen, agentNudgeKey, agentNudgePayload, preparedAgentDraftText, shouldNudgeAgent, WEEK, type AgentNudgeBook, type AgentNudgeRecord, type PreparedAgentDraft } from '#web/agent-nudge.js'
import { feedbackPageHtml } from '#web/feedback-page.js'
import { renderDecideGonePage, renderDecideInvalidPage, renderDecidePage } from '#web/decide-page.js'
import { agentApprovers, announceToChat, announceToNotifier, announceToWebhooks, clickAllowed, connectionPublicUrl, conversationsOn, describeAgentNotifier, jobAllowed, jobsOn, listAgentPending, slackClickAllowed, slackCredentialsFor, telegramCredentialsFor, hasChatApp, hasNotifier, type TwoWayApp } from '#web/notifier-admin.js'
import { Scheduler, ScheduleError, cancelScheduledTask, createScheduledTask, describeSchedule, parseScheduleInput, type CreateScheduledTaskInput, type Schedule, listScheduledTasks, nextScheduledWakeAt, type ScheduledTask, type ScheduledTaskRun } from '#core/scheduler.js'
import { firstSighting, handleInboundMessage, handleMessagingAction, outcomeText, settleRequest, settleThreadChoice, type DecisionOutcome, type MessagingDecision, type MessagingDeps } from '#core/messaging/engine.js'
import { handleJobMessage, isJobMessage, settleJobThread, type JobDeps, type JobTurn } from '#core/messaging/jobs.js'
import { findJobThreadBySession, findThread, findThreadByPending } from '#core/messaging/threads.js'
import type { InboundMessage, MessagingConnector } from '#core/messaging/connector.js'
import { formatArgs } from '#core/messaging/format-args.js'
import { answerTelegramClick, createTelegramConnector, editTelegramMessage, parseTelegramUpdate, readTelegramThread, recordTelegramMessage, telegramBotUsername, telegramEscape, telegramRootOf, verifyTelegramRequest, type TelegramUpdate } from '#core/messaging/connectors/telegram/index.js'
import { describeChange } from '#core/messaging/decide.js'
import { idempotencyKeyFor, inputError, runAfterToolCall, runBeforeToolCall, safeJson } from '#core/tool-guards.js'
import { createSlackConnector, openSlackAnswerModal, parseSlackEvent, parseSlackInteraction, replyInSlack, replyPrivatelyInSlack, slackArgs, slackEscape, slackOutcomeText, toSlackMrkdwn, verifySlackRequest } from '#core/messaging/connectors/slack/index.js'
import { searchPublicAbilities } from '#web/abilities-admin.js'
import { abilityDetails } from '#web/ability-details-admin.js'
import { WorkflowError, checkWorkflowRequirements, createWorkflow, forgetAgent, forgetWorkflow, getPlanJob, listAgentWorkflows, migrateAgentWorkflows, moveScheduleResultsToWorkflows, noteForExistingAgent, planWorkflow, prepareWorkflowRun, startPlanJob, updateWorkflow, updateWorkflowMessages, workflowEdit, checkWorkflowMessages, type WorkflowAgentInfo, type WorkflowAppStatus, type WorkflowMcpDeps } from '#web/workflow-admin.js'
import { goalsPageAs } from '#web/goals-page.js'
import { inboxPageHtml, renderInboxOnlyPage } from '#web/inbox-page.js'
import { homePageHtml } from '#web/home-page.js'
import { schedulesPageHtml } from '#web/schedules-page.js'
import { homeOverview, workflowsOverview } from '#web/workflows-overview.js'
import { INBOX_VIEWS, getInboxCase, listInbox, type InboxDeps, type InboxView } from '#web/inbox-admin.js'
import { readArchived, setArchived } from '#web/inbox-archive.js'
import { buildRunTrace, type RunTrace } from '#web/run-trace.js'
import { changeAgentDraft, discardAgentDraft, agentDraftChanges, agentDraftEditInput, readAgentDraft, withAgentDraft, type DraftSchedule, type AgentDraftState, type AgentDraft } from '#web/agent-drafts.js'
import { checkOutputSchema } from '#core/output-schema.js'
import { inputSchemaOf } from '#core/input-schema.js'
import { activePlaybook, setPlaybookProjectDir } from '#core/system-agents/goal-playbooks.js'
import { startPlaybookSync } from '#core/playbook-sync.js'
import { GoalError, addJob, chainedRuns, jobsByWorkflow, editJob, goalView, migrateGoalFiles, type Goal, checkBuiltWorkflows, createGoal, deleteGoal, generateMore, getGoal, goalContextFrom, listGoals, markBuilt, prepareBuild, readGoalSettings, setWorkflowState, writeGoalSettings, type GoalsDeps } from '#web/goals-admin.js'
import { sharesLeverStats, startLeverEventsSync } from '#web/lever-events-sync.js'
import { createAgentNamesReporter } from '#web/agent-names-sync.js'
import { listWorkspaceAbilities } from '#core/workspace-abilities.js'
import { WORKFLOW_EXAMPLES } from '#core/system-agents/workflow-examples.js'
import { WORKFLOW_EXAMPLE_MESSAGES } from '#core/system-agents/workflow-example-messages.js'
import { closeMcpConnections, isMcpAuthError, listMcpServerTools, resolveMcpManifest } from '#core/mcp-abilities.js'
import { generateMcpAbility, mcpAbilityNames } from '#core/mcp-ability-generator.js'
import { inSandbox, readAbilityDetails } from '#core/ability-details.js'
import { appServer, appToolInputs, type AgentAppTools } from '#core/mcp-apps.js'
import { listInstalledAbilities, configureAgentMcpTools } from '#bin/ability-manager.js'
import { listEditableHttpToolNames } from '#web/http-tool-admin.js'
import { readActauthConfig } from '#web/actauth-admin.js'
import { callCost, describeModelProviders, readModelsFile, listProviderModels, requireReview } from '#web/global-config.js'
import { scaffoldAgent, AgentNameError, AgentExistsError, AgentModelError, type AgentTemplateOptions } from '#bin/cli.js'
import { scaffoldDailyOpsAgent } from '#core/daily-ops.js'
import { createTrackedApprover, listApprovals, decideApproval, findApproval, type TrackedPendingApproval } from '#web/web-approver.js'
import { listQuestions, answerQuestion, findQuestion, createAskUserTool, createScheduleTools, createContextTools, type PendingQuestion } from '#core/system-tools/index.js'
import { noteRunFinished } from '#core/context/run-notes.js'
import { nextSourceWakeAt, tickSources } from '#core/context/sources.js'
import { effectiveContextScope } from '#core/context/access.js'
import { writeDigest, type Digester } from '#core/context/digest.js'
import { modelTermsReader } from '#core/context/library.js'
import { setProfileProject } from '#core/context/targets.js'
import { ContextError } from '#core/context/notes.js'
import { createContextRoutes, sourceKey } from '#web/http/context-routes.js'
import { setEnvVar, unsetEnvVar } from '#web/env-admin.js'
import { contextPageHtml } from '#web/context-page.js'
import { keysPageHtml } from '#web/keys-page.js'
import { createKeysRoutes } from '#web/http/keys-routes.js'
import { WebhookNotifier, publicBaseUrl } from '#core/http-notify-triggers/webhook.js'
import type { LoopEvent } from '#core/loop-events.js'
import { describeTool, loadAllAgentTools, storageSessionKey } from '#web/http/respond.js'
import { handleFilesRoute } from '#web/http/files-routes.js'
import { createActauthRoutes } from '#web/http/actauth-routes.js'
import { createToolsAdminRoutes } from '#web/http/tools-admin-routes.js'
import { agentSettingsToSet, createSkillsEnvRoutes } from '#web/http/skills-env-routes.js'
import { createNotifierRoutes } from '#web/http/notifier-routes.js'
import { createAbilitiesRoutes, installAbilityAndDependencies } from '#web/http/abilities-routes.js'
import { loopengineOpenApiSpec } from '#web/http/openapi.js'
import { createSchedulesRoutes } from '#web/http/schedules-routes.js'
import { createAppsRoutes } from '#web/http/apps-routes.js'
import { createConfigRoutes } from '#web/http/config-routes.js'

const sessions = createSessionStore()
const checkpoints = createCheckpointStore()

// Fallback resolver for agents whose `index.ts` computes `systemPrompt`
// dynamically rather than using a plain string literal.
setAgentPromptResolver((dir) => {
  const entry = getEntry(basename(dir))
  if (!entry) return undefined
  return {
    name: entry.config.name,
    displayName: entry.config.displayName,
    systemPrompt: entry.config.systemPrompt,
  }
})

// The plain (non-streaming) POST /messages route's own built-in default
// for the 'http' channel — durable when configured, since that route
// already has no live connection of its own to hold open (see
// handleMessages' own header comment). One shared instance, not
// per-request: unlike WebchatApprover, nothing about WebhookNotifier
// needs to be scoped to a specific turn/connection — and, same "it's
// channel-specific, not concern-specific" reasoning
// core/http-notify-triggers/webhook.ts's own doc comment gives, one
// instance covers both the approval and question default, not two
// separately-configured ones (an earlier version of this file supported
// a separate LOOPENGINE_DEFAULT_QUESTION_WEBHOOK_URL/_SECRET pair for the
// question side specifically — dropped once WebhookNotifier's own
// one-target-for-both shape made that a real, not just cosmetic,
// simplification; a deployment that genuinely needs different targets
// per concern can still set AgentConfig.httpNotifier per agent instead,
// which wins outright over this default anyway). Deployment-wide env
// vars, same pattern REDIS_URL/LOOPENGINE_ADMIN_AUTH already use —
// there's no sensible webhook target to invent without one configured,
// so this is undefined (handleMessages falls back to today's live
// WebchatApprover instead, not all the way to ConsoleApprover) rather
// than guessed.
const defaultHttpWebhookUrl = process.env.LOOPENGINE_DEFAULT_WEBHOOK_URL
const defaultHttpWebhookSecret = process.env.LOOPENGINE_DEFAULT_WEBHOOK_SECRET
const defaultHttpWebhookNotifier =
  defaultHttpWebhookUrl && defaultHttpWebhookSecret
    ? new WebhookNotifier({ webhookUrl: defaultHttpWebhookUrl, signingSecret: defaultHttpWebhookSecret })
    : undefined
// The same default, as plain settings, for the console's Approvals
// section (web/notifier-admin.ts) to show and test.
const defaultWebhook =
  defaultHttpWebhookUrl && defaultHttpWebhookSecret ? { webhookUrl: defaultHttpWebhookUrl, webhookSecret: defaultHttpWebhookSecret } : undefined

// Used when an AgentConfig doesn't define its own sessionIdFor — a plain
// client-supplied key, same shape adapters/cli.ts's --session flag
// already uses. Deriving a session key from something richer (a
// customer's email, a Slack channel, a support ticket ID, ...) is
// business logic specific to what that agent is for, so it belongs on
// the AgentConfig, not hardcoded here for every agent this adapter might
// ever route to.
function defaultSessionIdFor(body: Record<string, unknown>): string | undefined {
  const sessionId = body.sessionId
  return typeof sessionId === 'string' && sessionId.length > 0 ? sessionId : undefined
}

// An agent-defined sessionIdFor always wins outright when present — for
// customer-service that's a real, stable identity (a customerEmail hash),
// and it returning undefined (no customerEmail in the body) is a genuine
// validation failure, not "start me an anonymous session." Only the
// *default*, agent-agnostic fallback auto-generates one: a missing
// sessionId there just means "no ongoing conversation to resume," the
// same thing omitting --session now means for adapters/cli.ts, not an
// error — see the response body for how the caller learns what id got
// used.
function sessionIdFor(config: AgentConfig, body: Record<string, unknown>): string | undefined {
  if (config.sessionIdFor) return config.sessionIdFor(body)
  return defaultSessionIdFor(body) ?? randomUUID()
}

// Resolves AgentConfig.tenantFor against this request's headers/body —
// run-agent.ts itself never sees a request, so this per-request
// resolution has to happen here, before that point (see
// AgentConfig.tenantFor's own doc comment). Returning undefined is a real
// auth failure, not "use 'default'" — if "no header at all" should mean
// 'default' rather than a rejection, the resolver itself must return
// 'default' explicitly. No tenantFor at all is not a failure, though —
// it just means this agent doesn't need per-request tenants, so every
// request is the 'default' tenant.
function resolveTenant(
  config: AgentConfig,
  headers: IncomingMessage['headers'],
  body: Record<string, unknown>,
): { ok: true; value: string } | { ok: false } {
  if (!config.tenantFor) return { ok: true, value: 'default' }
  const result = config.tenantFor(headers, body)
  return result === undefined ? { ok: false } : { ok: true, value: result }
}

// Request body readers live in ./http-helpers.ts.

interface ParsedRequest {
  entry: RegistryEntry
  message: string
  /** Whatever the caller sent (or, for the default fallback, what got
   * generated) — echo this back in the response so a client that omitted
   * sessionId can capture it and resume the same conversation next time. */
  rawSessionId: string
  /** The actual SessionStore key — tenant-, environment-, and agent-namespaced, never what goes in a response. */
  storageSessionId: string
  /** This request's resolved tenant — pass straight through as
   * RunAgentOptions.tenant on every runAgent call in this file. */
  tenant: string
  /** Who the turn is for, when the caller said (customer_id). */
  customerId?: string
}

type ParseResult = { ok: true; value: ParsedRequest } | { ok: false; status: number; error: string }

// Shared by both routes: resolve the agent, validate the body, compute
// the session key. Neither route commits to a response shape until this
// has succeeded — the streaming route in particular must not send SSE
// headers until it knows the request is actually going to run.
async function parseRequest(req: IncomingMessage, agentName: string): Promise<ParseResult> {
  const entry = getEntry(agentName)
  if (!entry) return { ok: false, status: 404, error: `unknown agent '${agentName}'` }

  const body = await readJsonBody(req)
  const message = String(body.message ?? '')
  let customerId: string | undefined
  try {
    customerId = normalizeCustomerId(body.customer_id)
  } catch (err) {
    return { ok: false, status: 400, error: err instanceof Error ? err.message : String(err) }
  }
  const rawSessionId = sessionIdFor(entry.config, body)
  if (!message) return { ok: false, status: 400, error: 'message is required' }
  // Only reachable when the agent defines its own sessionIdFor and it
  // returned undefined — the default fallback (sessionIdFor above) always
  // produces something, generating one rather than leaving this undefined.
  if (!rawSessionId) return { ok: false, status: 400, error: 'could not derive a session id from the request body' }

  const tenantResolution = resolveTenant(entry.config, req.headers, body)
  if (!tenantResolution.ok) return { ok: false, status: 401, error: 'could not verify tenant for this request' }
  const tenant = tenantResolution.value

  // SessionStore itself is agent-agnostic — it has no idea which agent is
  // calling withSession, so two different agents given the same sessionId
  // (e.g. a client that reuses one ID across agents, or two agents whose
  // sessionIdFor happens to produce the same value) would otherwise read
  // and write the exact same underlying log, splicing one agent's history
  // into another's. Namespacing by agent name here is what actually
  // prevents that — confirmed live: before this, calling file-agent then
  // rag-agent with the same sessionId fed rag-agent file-agent's entire
  // prior conversation as context.
  //
  // Also namespaced by tenant and environment, for the same reason: two
  // different tenants (or environments) whose sessionIdFor happens to
  // produce the same raw id would otherwise collide on the exact same
  // underlying log, splicing one tenant's/environment's conversation into
  // another's. environment is a deployment-wide setting (LOOPENGINE_ENV),
  // not resolved per-request the way tenant is — same reasoning
  // run-agent.ts's own Scope construction uses.
  const environment = process.env.LOOPENGINE_ENV ?? 'production'
  return {
    ok: true,
    value: { entry, message, rawSessionId, tenant, storageSessionId: `${tenant}:${environment}:${agentName}:${rawSessionId}`, ...(customerId ? { customerId } : {}) },
  }
}

// Backs GET /agents/:name/config (the JSON API behind the /agents/config
// page below). Reuses loadRules/loadDefaultTools rather than re-deriving
// AgentConfig's defaults independently — so this always shows exactly what
// runAgent() would actually resolve and enforce, not a second guess at it
// that could drift out of sync. Never includes AgentModelConfig.apiKey or
// any function value (approver, isSafeTool, sessionIdFor, tenantFor) —
// those either aren't JSON-serializable or would leak a secret; each is
// reported as 'custom' vs its default instead.
//
// Includes subagents (loadSubagentAsTools) and gateway-registered tools
// (loadGatewayToolsFromDir) alongside config.tools/loadDefaultTools —
// omitting either would make this page lie about what runAgent()
// actually resolves, exactly the drift its own reasoning above is meant
// to prevent.
async function describeAgent(entry: RegistryEntry): Promise<Record<string, unknown>> {
  const { config } = entry
  const editableHttpToolNames = new Set(listEditableHttpToolNames(config.name))
  const { localTools, agentAsTools, gatewayTools, all: tools } = await loadAllAgentTools(config)
  const rules = loadRules(config)
  const rulesSource = Array.isArray(config.rules)
    ? 'inline'
    : config.rules !== undefined
      ? `file: ${config.rules}`
      : `default: agents/${config.name}/actauth.yml`

  // Same resolution run-agent.ts's own runAgent() does for its Skill
  // tool's index — reused rather than re-derived, so a "Skills" tab shows
  // exactly what the next real request would actually see available, not
  // a second guess (same reasoning this function's own header comment
  // already gives for tools/permissions).
  // Kept separate from systemSkillsDir (mirrors localTools/systemTools
  // above) — system-skills/composio-large-outputs is real infrastructure
  // every agent gets (see run-agent.ts), not something an operator
  // configured for *this* agent, so the config page's own Skills tab
  // deliberately doesn't mix it into skills/skillsDirs below.
  const skillsDirs = config.skillsDirs ?? [`agents/${config.name}/skills`]
  // Same defaults, same reasoning, as run-agent.ts's own SkillGarden/
  // BudgetTracker construction — kept in sync there and here since this
  // is what a "Skills"/"Limits & budgets" tab shows an operator, and it
  // has to describe what runAgent() would actually resolve, not a second
  // guess (see this function's own header comment).
  const skillGarden = new SkillGarden({ dirs: skillsDirs, indexBudgetTokens: config.skillIndexBudgetTokens ?? 2000 })
  const skillIndex = skillGarden.buildIndex().included
  const systemSkillGarden = new SkillGarden({ dirs: [systemSkillsDir], indexBudgetTokens: config.skillIndexBudgetTokens ?? 2000 })
  const systemSkillIndex = systemSkillGarden.buildIndex().included

  const installedAbilities = listInstalledAbilities(config.name)
  const installedHookNames = installedAbilities.flatMap((a) => a.hooks ?? [])
  // The ready-made agent it was hired from (its role), and any added to it
  // before that option went away: each with its features and settings, for
  // the Overview's Role section. The title comes from the pack's own
  // manifest when it's a copy in the workspace.
  const installedPacks = installedAbilities
    .filter((a) => Boolean(a.pack))
    .map((a) => {
      let role: string | undefined
      let featureCount: number | undefined
      // In its sandbox now: by its sandbox setting's value when the pack
      // says which setting that is, else its sandbox flag.
      let sandboxNow = a.pack?.sandbox === true
      if (a.spec?.startsWith('file:')) {
        try {
          const d = readAbilityDetails(a.spec.slice('file:'.length))
          role = d.pack?.role ?? d.pack?.defaultAgent?.displayName
          featureCount = d.pack?.features?.length
          if (d.pack?.sandboxSetting) sandboxNow = inSandbox(d.pack, a.pack?.config)
        } catch {}
      }
      return {
        name: a.name,
        ...(a.version ? { version: a.version } : {}),
        ...(a.spec ? { spec: a.spec } : {}),
        ...(role ? { role } : {}),
        sandbox: sandboxNow,
        enabledFeatures: a.pack?.enabledFeatures ?? [],
        ...(featureCount !== undefined ? { featureCount } : {}),
        config: a.pack?.config ?? {},
      }
    })
  let guardsState: GuardsState
  try {
    guardsState = (await loadDefaultHooks(config)) || config.hooks ? { state: 'active' } : { state: 'none' }
  } catch (err) {
    guardsState = guardsStateOf(err)
  }
  const guardNames = [...new Set([...installedHookNames, ...(config.hooks ? ['inline'] : [])])]

  return {
    name: config.name,
    ...(config.displayName ? { displayName: config.displayName } : {}),
    systemPrompt: config.systemPrompt,
    model: config.model
      ? {
          provider: config.model.provider,
          model: config.model.model,
          maxTokens: config.model.maxTokens,
          // Only the 'openai' and 'anthropic' variants of AgentModelConfig carry this —
          // an `in` check rather than a cast, so a provider that can
          // never have it just reports undefined instead of needing its
          // own narrowing branch here.
          reasoningEffort: 'reasoningEffort' in config.model ? config.model.reasoningEffort : undefined,
          ...(config.model.fallbacks?.length ? { fallbacks: config.model.fallbacks.map((f) => ({ provider: f.provider, model: f.model })) } : {}),
        }
      : 'custom (module exports its own createModelCall)',
    maxTurns: config.maxTurns ?? 25,
    contextBudgetTokens: config.contextBudgetTokens ?? 100000,
    skillIndexBudgetTokens: config.skillIndexBudgetTokens ?? 2000,
    skillsDirs: skillsDirs,
    // How many abilities are installed — just the count, for the console's
    // tab badge; the Apps tab's own GET .../abilities has the detail
    // (and its slower npm version lookups).
    abilityCount: installedAbilities.filter((a) => !a.pack).length,
    packs: installedPacks,
    guards: {
      state: guardsState.state,
      ...(guardsState.message ? { message: guardsState.message } : {}),
      count: guardsState.state === 'active' ? Math.max(guardNames.length, 1) : guardNames.length,
      names: guardNames,
    },
    // A skill that's a workflow is edited as one, on the Workflows tab.
    skills: (() => {
      const workflowIds = new Set(readAgentJobs(agentDirFor(config)).map((w) => w.id))
      return skillIndex.map((s) => ({ name: s.name, description: s.description, ...(workflowIds.has(s.name) ? { workflow: true } : {}) }))
    })(),
    systemSkills: systemSkillIndex.map((s) => ({ name: s.name, description: s.description })),
    tools: tools.map(describeTool),
    // createAskUserTool() with no onPending, purely to describe its
    // schema here — never executed, so the console-prompt fallback its
    // own doc comment mentions never applies to this call.
    systemTools: [...systemTools, createAskUserTool({ agent: config.name }), ...(config.selfScheduling === false ? [] : createScheduleTools(config.name, { agentDir: agentDirFor(config) })), ...((() => { const s = effectiveContextScope(config.name, config.context); return s === false ? [] : createContextTools(config.name, s) })())].map(describeTool),
    localTools: localTools.map((t) => ({ ...describeTool(t), httpToolEditable: editableHttpToolNames.has(t.name) })),
    agentAsTools: agentAsTools.map(describeTool),
    gatewayTools: gatewayTools.map(describeTool),
    permissions: {
      source: rulesSource,
      defaultDecision: rules.defaultDecision,
      rules: rules.rules,
    },
    isSafeTool: config.isSafeTool ? 'custom' : "default (each tool's own `safe` flag)",
    sessionIdFor: config.sessionIdFor ? 'custom' : 'default (client-supplied `sessionId` field)',
    tenantFor: config.tenantFor ? 'custom' : "none (every request is the 'default' tenant)",
  }
}

// Backs the agents list page's "Create new agent" button — reuses
// bin/cli.ts's own scaffoldAgent rather than re-implementing the
// agents/<name>/index.ts template here, so a web-created agent is
// byte-for-byte the same stub `loopengine add-agent` would generate.
// scaffoldAgent runs against core/agent-registry.ts's own projectDir(), not
// process.cwd() — they're usually the same directory, but only
// projectDir() is guaranteed to match where this registry's own
// discoverAgents call actually resolved agents/ against (see its own
// doc comment), which is what matters here.
//
// Unlike core/agent-registry.ts's own discoverAgents (a one-shot directory
// scan at process startup — see that module's header comment), this
// loads and registers the new agent into *this* running process
// immediately: loadAgentModule imports just the one new file (the same
// primitive discoverAgents itself uses per-entry), and registerAgent
// adds it to the live registry, in place. No restart needed — this is
// the one legitimate case for it: a module that was never imported
// before has nothing to invalidate or go stale, unlike hot-reloading an
// *existing* agent's already-imported code would (Node's ESM loader
// caches a given module forever; there's no supported way to safely
// re-import a changed one without a real restart). If loading/
// registering the fresh file fails for some reason (a bug in the
// generated template, an extremely unlikely name race), the file is
// still there on disk — reported as `registered: false` rather than
// treated as the whole request failing, since scaffolding did succeed;
// a restart (or `loopengine dev`'s own auto-restart on new
// agents/*/index.ts files — see bin/cli.ts's own comment there) would still
// pick it up the normal way.
// systemPrompt/model are both optional in the request body — see
// AgentTemplateOptions' own doc comment (via agentIndexTemplate) for the
// defaults scaffoldAgent falls back to when either is omitted.
function parseAgentTemplateOptions(body: Record<string, unknown>): { ok: true; value: AgentTemplateOptions } | { ok: false; error: string } {
  const options: AgentTemplateOptions = {}
  if (typeof body.systemPrompt === 'string' && body.systemPrompt.trim()) {
    options.systemPrompt = body.systemPrompt
  }
  // Kept even when empty: on an edit, that clears it.
  if (body.displayName !== undefined && body.displayName !== null) {
    if (typeof body.displayName !== 'string') return { ok: false, error: 'displayName must be a string' }
    const displayName = body.displayName.trim().replace(/\s+/g, ' ')
    if (displayName.length > 60) return { ok: false, error: 'displayName: 60 characters at most' }
    options.displayName = displayName
  }
  if (body.model !== undefined && body.model !== null) {
    if (typeof body.model !== 'object') {
      return { ok: false, error: 'model must be an object' }
    }
    const provider = (body.model as Record<string, unknown>).provider
    if (
      provider !== 'anthropic' &&
      provider !== 'openai' &&
      provider !== 'deepseek' &&
      provider !== 'kimi' &&
      provider !== 'glm' &&
      provider !== 'gemini' &&
      provider !== 'xai' &&
      provider !== 'meta'
    ) {
      return { ok: false, error: `unsupported model provider '${String(provider)}'` }
    }
    const modelName = (body.model as Record<string, unknown>).model
    options.model = { provider, model: typeof modelName === 'string' ? modelName : undefined }
  }
  return { ok: true, value: options }
}

// The Overview tab's "Limits & budgets" edit form — kept separate from
// parseAgentTemplateOptions since that one's shape (AgentTemplateOptions)
// is shared with handleCreateAgent/scaffoldAgent, which has no notion of
// these three at all (a freshly scaffolded agent always starts on
// run-agent.ts's own defaults — see AgentConfig's own doc comments).
// Each of the three is optional and independent, same as systemPrompt/
// model above.
function parsePositiveInt(value: unknown, field: string): { ok: true; value: number | undefined } | { ok: false; error: string } {
  if (value === undefined || value === null) return { ok: true, value: undefined }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    return { ok: false, error: `${field} must be a positive integer` }
  }
  return { ok: true, value }
}

function parseAgentLimitsFields(
  body: Record<string, unknown>,
): { ok: true; value: Pick<AgentEditableFields, 'maxTurns' | 'contextBudgetTokens' | 'skillIndexBudgetTokens'> } | { ok: false; error: string } {
  const value: Pick<AgentEditableFields, 'maxTurns' | 'contextBudgetTokens' | 'skillIndexBudgetTokens'> = {}
  for (const field of ['maxTurns', 'contextBudgetTokens', 'skillIndexBudgetTokens'] as const) {
    const parsed = parsePositiveInt(body[field], field)
    if (!parsed.ok) return parsed
    if (parsed.value !== undefined) value[field] = parsed.value
  }
  return { ok: true, value }
}

// "Find your first agent" (web/interview-admin.ts): the interview's
// routes, behind the console login like the rest. The interviewer runs on
// the model of an agent that already works here; creating an agent goes
// through the same scaffold and registration as Agents → + New.
function interviewAgents(): InterviewAgentSource[] {
  return listAgents().flatMap((name) => {
    const entry = getEntry(name)
    return entry ? [{ name, config: entry.config, createModelCall: () => entry.createModelCall() }] : []
  })
}

async function handleInterviews(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
  setInterviewProject(projectDir())
  const json = (status: number, body: unknown): void => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
  }
  const parts = pathname.split('/').slice(2).map(decodeURIComponent) // after /interviews
  const [id, action, index, sub] = parts
  try {
    if (!id) {
      if (req.method === 'GET') return json(200, { interviews: listInterviews(), ready: Boolean(pickInterviewModel(interviewAgents())) })
      if (req.method === 'POST') return json(200, startInterview())
      return json(405, { error: 'method not allowed' })
    }
    if (!action) {
      if (req.method === 'GET') return json(200, getInterview(id))
      if (req.method === 'DELETE') {
        deleteInterview(id)
        return json(200, { deleted: true })
      }
      return json(405, { error: 'method not allowed' })
    }
    const agents = interviewAgents()
    const exists = (name: string) => Boolean(getEntry(name)) || existsSync(join(projectDir(), 'agents', name))
    if (action === 'candidates' && index !== undefined && sub === 'preview' && req.method === 'GET') {
      return json(200, previewCandidate(id, Number(index), { agentExists: exists }))
    }
    const picked = pickInterviewModel(agents)
    if (!picked) return json(409, { error: 'No agent here names a model yet. Set one on an agent (Overview → Model) and add its key under Models.' })
    if (action === 'messages' && req.method === 'POST') {
      const body = await readJsonBody(req)
      return json(200, await answerInterview(id, body.text, picked.modelCall, interviewTools(agents)))
    }
    if (action === 'finish' && req.method === 'POST') return json(200, await finishInterview(id, picked.modelCall, interviewTools(agents)))
    if (action === 'candidates' && index !== undefined && sub === 'create' && req.method === 'POST') {
      const created = await createFromCandidate(id, Number(index), {
        agentExists: exists,
        createAgent: async (name, systemPrompt) => {
          const parsed = parseAgentTemplateOptions({ systemPrompt, model: picked.model })
          if (!parsed.ok) throw new InterviewError(parsed.error)
          const indexPath = await scaffoldAgent(projectDir(), name, parsed.value)
          registerAgent(await loadAgentModule(indexPath, indexPath))
          reportAgentNames()
        },
      })
      return json(200, created)
    }
    return json(404, { error: 'not found' })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (err instanceof InterviewError) return json(message === 'No such interview' || message === 'No such candidate' ? 404 : 400, { error: message })
    console.error('[loopengine] interview failed:', err)
    return json(502, { error: `The interviewer couldn't answer: ${message}` })
  }
}

// Goals (web/goals-admin.ts): a goal, the workflows the goal planner
// suggests for it, saving, discarding and building them.
// The goal planner's model: gpt-6.1-sol when an OpenAI key is set (it
// plans best in the evals, tests/evals/), else an agent's model with its
// key, else any provider with a key, so a workspace with no agents yet
// can still plan.
// First configured model across every supported provider (from models.yaml,
// falling back to live listing when a workspace omits a provider from its
// models.yaml), so Goals can plan and scaffold agents on any saved key.
async function configuredProviderModels(): Promise<AgentModelConfig[]> {
  const configured = describeModelProviders([], () => undefined).providers.filter((p) => p.configured)
  const lists = readModelsFile().models as Record<string, string[] | undefined>
  const out: AgentModelConfig[] = []
  for (const p of configured) {
    let model = lists[p.provider]?.[0]
    if (!model && p.provider !== 'anthropic') {
      try {
        model = (await listProviderModels(p.provider)).models[0]
      } catch {}
    }
    if (model || p.provider === 'anthropic') {
      out.push((model ? { provider: p.provider, model } : { provider: p.provider }) as AgentModelConfig)
    }
  }
  return out
}

async function goalModelCall(): Promise<ModelCall> {
  const candidates: AgentModelConfig[] = []
  if (process.env.OPENAI_API_KEY) candidates.push({ provider: 'openai', model: 'gpt-6.1-sol' } as AgentModelConfig)
  try {
    const picked = pickInterviewModel(interviewAgents())
    if (picked) candidates.push(picked.model as AgentModelConfig)
  } catch {}
  if (process.env.ANTHROPIC_API_KEY) candidates.push({ provider: 'anthropic', model: 'claude-opus-5-5' } as AgentModelConfig)
  if (process.env.DEEPSEEK_API_KEY) candidates.push({ provider: 'deepseek', model: 'deepseek-v4-pro' } as AgentModelConfig)
  const seen = new Set(candidates.map((c) => `${c.provider}:${'model' in c ? c.model ?? '' : ''}`))
  for (const fallback of await configuredProviderModels()) {
    const key = `${fallback.provider}:${'model' in fallback ? fallback.model ?? '' : ''}`
    if (!seen.has(key)) {
      seen.add(key)
      candidates.push(fallback)
    }
  }
  for (const model of candidates) {
    try {
      return (await synthesizeCreateModelCall({ ...model, maxTokens: 16000 } as AgentModelConfig))()
    } catch {}
  }
  throw new GoalError('No model is ready to plan with: add a key under Models (an OpenAI key plans with gpt-6.1-sol).')
}

const goalsDeps: GoalsDeps = {
  projectDir: () => projectDir(),
  modelCall: goalModelCall,
  context: async (about) => goalContextFrom({ about, agents: await workflowAgentInfo(), apps: workflowApps() }),
  agentExists: (name) => Boolean(getEntry(name)),
  workflowActivity: async (agent, workflowId, sinceIso) => {
    if (!getEntry(agent) || !readAgentJob(agentDir(agent), workflowId)) return { exists: false, runs: 0, done: 0 }
    const runs = (await listAgentRuns(agent, { workflowId, limit: 500 })).filter((r) => r.started_at >= sinceIso)
    return { exists: true, runs: runs.length, done: runs.filter((r) => r.status === 'done').length }
  },
  createAgent: async (name, instructions) => {
    let model: AgentModelConfig | undefined
    try {
      model = pickInterviewModel(interviewAgents())?.model as AgentModelConfig | undefined
    } catch {}
    if (!model && process.env.OPENAI_API_KEY) model = { provider: 'openai', model: 'gpt-6-luna' } as AgentModelConfig
    if (!model) model = (await configuredProviderModels())[0]
    const parsed = parseAgentTemplateOptions({ systemPrompt: instructions, ...(model ? { model } : {}) })
    if (!parsed.ok) throw new GoalError(parsed.error)
    const indexPath = await scaffoldAgent(projectDir(), name, parsed.value)
    registerAgent(await loadAgentModule(indexPath, indexPath))
    reportAgentNames()
  },
  workflowInfo: (agent, workflowId) => {
    const w = getEntry(agent) ? readAgentJob(agentDir(agent), workflowId) : undefined
    return w && { title: w.title, parameters: w.parameters, ...(w.outputSchema ? { outputSchema: w.outputSchema } : {}) }
  },
}


async function handleGoals(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
  const json = (status: number, body: unknown): void => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
  }
  // /goals, /goals/about, /goals/<id>, /goals/<id>/generate,
  // /goals/<id>/jobs/<jobId>[/build|/built|/assign|/accept]. A job was
  // called a workflow under its goal before; /goals/<id>/workflows/<jobId>
  // still works. A goal comes back with its once jobs' tries.
  const [, , id, sub, wid, action] = pathname.split('/')
  const jobs = sub === 'jobs' || sub === 'workflows'
  const view = async (goal: Goal) => ({ goal: await goalView(goalsDeps, goal) })
  try {
    if (!id && req.method === 'GET') {
      const settings = readGoalSettings(goalsDeps)
      // The focuses in use (the playbook's and this workspace's own), for the page's Focus choice.
      // The holder of jobs submitted without a goal isn't a goal.
      return json(200, { goals: listGoals(goalsDeps).filter((g) => !g.standalone), about: settings.about, settings: { ...settings, shareLeverStats: sharesLeverStats(projectDir()), cloud: Boolean(process.env.LOOPENGINE_TRUSTED_PROXY_SECRET) }, focuses: activePlaybook().focuses })
    }
    if (!id && req.method === 'POST') return json(200, { goal: createGoal(goalsDeps, await readJsonBody(req)) })
    if (id === 'about' && req.method === 'PUT') {
      const settings = writeGoalSettings(goalsDeps, await readJsonBody(req))
      return json(200, { about: settings.about, settings: { ...settings, shareLeverStats: sharesLeverStats(projectDir()) } })
    }
    if (id && !sub && req.method === 'GET') return json(200, await view(getGoal(goalsDeps, id)))
    if (id && !sub && req.method === 'DELETE') {
      deleteGoal(goalsDeps, id)
      return json(200, { deleted: true })
    }
    if (id && sub === 'generate' && req.method === 'POST') return json(200, await view(generateMore(goalsDeps, id, await readJsonBody(req))))
    if (id && jobs && wid && !action && req.method === 'PATCH') {
      const body = await readJsonBody(req)
      // Its workflows and chain; else what the person did with it.
      if (body.action === 'link' || body.action === 'unlink' || body.action === 'chain') return json(200, await view(editJob(goalsDeps, id, wid, body)))
      return json(200, await view(setWorkflowState(goalsDeps, id, wid, body.action, body.reason)))
    }
    // A job the person adds in their own words, shaped and judged by the planner.
    if (id && jobs && !wid && req.method === 'POST') {
      const added = await addJob(goalsDeps, id, await readJsonBody(req))
      return json(200, { ...(await view(added.goal)), verdict: added.verdict, note: added.note, alternative: added.alternative, ...(added.jobId ? { jobId: added.jobId } : {}) })
    }
    if (id && jobs && wid && action === 'build' && req.method === 'POST') {
      const body = await readJsonBody(req)
      return json(200, await prepareBuild(goalsDeps, id, wid, { another: body.another === true, ...(typeof body.step === 'string' ? { step: body.step } : {}) }))
    }
    if (id && jobs && wid && action === 'built' && req.method === 'POST') return json(200, { goal: markBuilt(goalsDeps, id, wid, await readJsonBody(req)) })
    return json(404, { error: 'not found' })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (err instanceof GoalError || err instanceof AgentNameError || err instanceof AgentExistsError || err instanceof AgentModelError) return json(message === 'No such goal' ? 404 : 400, { error: message })
    console.error('[loopengine] goals failed:', err)
    return json(500, { error: message })
  }
}

// "Describe a workflow" (web/workflow-admin.ts): what the planner and the
// checks know about each agent: its tools, abilities, rules and primary
// messaging app.
async function workflowAgentInfo(): Promise<WorkflowAgentInfo[]> {
  return Promise.all(
    listAgents().flatMap((name) => {
      const entry = getEntry(name)
      if (!entry) return []
      return [(async (): Promise<WorkflowAgentInfo> => {
        const { rules, defaultDecision } = readActauthConfig(name)
        // Abilities by default: gateway tools (Composio and the like) are
        // left out, so a workflow is never built on one.
        let tools: string[] = []
        let gateway = new Set<string>()
        try {
          gateway = new Set((await loadGatewayToolsFromDir(agentDir(name))).map((t) => t.name))
          const own = entry.config.tools ?? (await loadDefaultTools(entry.config))
          const all = [...own, ...(await loadSubagentAsTools(entry.config))]
          tools = [...new Set(all.map((t) => t.name))].filter((t) => !gateway.has(t))
        } catch {}
        let abilities: string[] = []
        let apps: NonNullable<WorkflowAgentInfo['apps']> = []
        try {
          const installed = listInstalledAbilities(name)
          abilities = installed.map((a) => a.name)
          const connected = describeApps().connected
          apps = installed.flatMap((a) => {
            if (!a.mcp?.server.url) return []
            const app = connected.find((c) => c.ability === a.name)
            // Every tool the app offers, to turn on for a workflow's step.
            let all: { name: string; remote: string }[] | undefined
            try {
              if (app) all = resolveMcpManifest(app.ability, (JSON.parse(readFileSync(join(app.spec.replace(/^file:/, ''), 'loopengine.ability.json'), 'utf8')) as { mcp?: unknown }).mcp).tools
            } catch {}
            return [{ ...(app?.id ? { id: app.id } : {}), title: app?.title ?? a.name, url: a.mcp.server.url, tools: a.mcp.tools.map((t) => t.name), ...(all ? { all } : {}) }]
          })
        } catch {}
        let messaging: string | null = null
        try {
          const n = describeAgentNotifier(entry.config, defaultWebhook)
          messaging = n.source === 'none' ? null : (n.primary ?? n.channel ?? null)
        } catch {}
        const decided = (d: unknown): d is 'allow' | 'ask' | 'deny' => d === 'allow' || d === 'ask' || d === 'deny'
        return {
          name,
          tools,
          abilities,
          rules: rules.flatMap((r) => (decided(r.decision) && !gateway.has(r.tool) ? [{ tool: r.tool, decision: r.decision, scope: r.scope }] : [])),
          defaultDecision: decided(defaultDecision) ? defaultDecision : 'ask',
          messaging,
          apps,
          instructions: entry.config.systemPrompt,
          ...(entry.config.displayName ? { displayName: entry.config.displayName } : {}),
          ...(entry.config.toolDescription ? { description: entry.config.toolDescription } : {}),
        }
      })()]
    }),
  )
}

// Steps no ability can do can use an app's MCP server
// (core/mcp-directory.ts), made into a private ability on Create.
/** The apps a workflow can plan with: the Apps page's catalog, then the
 * servers the workspace has connected or saved that aren't in it. */
function workflowApps(): { id: string; title: string; description?: string; connected: boolean }[] {
  const { apps, connected, saved } = describeApps()
  const list = apps.map((a) => ({ id: a.id, title: a.title, description: a.description, connected: a.connected }))
  const listed = new Set(list.map((a) => a.id))
  for (const c of connected) {
    if (!c.id || listed.has(c.id) || apps.some((a) => a.url === c.url)) continue
    listed.add(c.id)
    list.push({ id: c.id, title: c.title, description: '', connected: true })
  }
  for (const s of saved) {
    if (listed.has(s.id)) continue
    listed.add(s.id)
    list.push({ id: s.id, title: s.title, description: s.description, connected: false })
  }
  return list
}

const workflowMcp: WorkflowMcpDeps = {
  getServer: appServer,
  // The workspace ability already using the server at `url`.
  existingFor(url) {
    for (const found of listWorkspaceAbilities()) {
      try {
        const manifest = JSON.parse(readFileSync(join(found.spec.replace(/^file:/, ''), 'loopengine.ability.json'), 'utf8')) as { mcp?: { url?: string } }
        if (found.source !== `mcp:${url}` && manifest.mcp?.url !== url) continue
        return { spec: found.spec, tools: resolveMcpManifest(found.name, manifest.mcp).tools }
      } catch {}
    }
    return undefined
  },
  keyValue: (name) => process.env[name],
}

/** The connected app a workspace ability was made from, by its spec or
 * name: the planner can find it among the workspace's abilities. */
function workflowAppForSpec(spec: string): { id: string; title: string; tools: { name: string; remote: string }[] } | undefined {
  const bare = spec.replace(/^file:/, '')
  const app = describeApps().connected.find((c) => c.spec === spec || c.spec.replace(/^file:/, '') === bare || c.ability === spec)
  if (!app) return undefined
  try {
    const manifest = JSON.parse(readFileSync(join(app.spec.replace(/^file:/, ''), 'loopengine.ability.json'), 'utf8')) as { mcp?: unknown }
    return { id: app.id ?? app.ability, title: app.title, tools: resolveMcpManifest(app.ability, manifest.mcp).tools }
  } catch {
    return undefined
  }
}

/** Where an app (a catalog id or an MCP server's) stands for an agent:
 * on it, connected to the workspace but not on it, or not connected. */
async function workflowAppStatus(agent: string, id: string): Promise<WorkflowAppStatus> {
  const server = await appServer(id).catch(() => undefined)
  const app = describeApps().connected.find((c) => c.id === id || c.ability === id || (server && c.url === server.url))
  if (!app) return { state: 'missing', ...(server?.title ? { title: server.title } : {}) }
  let has = false
  try {
    has = listInstalledAbilities(agent).some((a) => a.name === app.ability)
  } catch {}
  return { state: has ? 'ready' : 'connected', title: app.title }
}

/** A server's tools for the planner, or why they can't be seen yet. */
async function workflowMcpServerTools(id: string): Promise<unknown> {
  const server = await appServer(id)
  if (!server) return `No app ${id}.`
  // A connected app's tools are already known (and one connected by
  // signing in can't be listed without its sign-in).
  const existing = workflowMcp.existingFor(server.url)
  if (existing?.tools.length) {
    // What each does and must be given (an account, a workspace...), so
    // the plan includes the tool that finds it; just the names when the
    // server can't be reached.
    const detailed = await appToolInputs(existing.spec, (n) => process.env[n]).catch(() => undefined)
    if (detailed?.length) return { server: server.title, connected: true, tools: detailed.slice(0, 80).map((t) => ({ name: t.remote, description: t.description.slice(0, 200), ...(t.readOnly !== undefined ? { readOnly: t.readOnly } : {}), ...(t.required.length ? { needs: t.required } : {}) })) }
    return { server: server.title, connected: true, tools: existing.tools.slice(0, 80).map((t) => ({ name: t.remote })) }
  }
  const { keyEnv } = mcpAbilityNames(server)
  const key = process.env[keyEnv]
  try {
    const tools = await listMcpServerTools(
      { url: server.url, ...(server.transport === 'sse' ? { transport: 'sse' as const } : {}), auth: key ? { type: 'key', env: keyEnv, ...(server.auth ?? {}) } : { type: 'none' } },
      { get: (n) => (n === keyEnv ? key : undefined), require: (n) => { if (n === keyEnv && key) return key; throw new Error(`${n} is not set`) } },
    )
    return {
      server: server.title,
      tools: tools.slice(0, 80).map((t) => {
        const needs = Array.isArray(t.inputSchema?.required) ? (t.inputSchema.required as unknown[]).filter((r): r is string => typeof r === 'string') : []
        return { name: t.name, description: t.description.split('\n')[0].slice(0, 200), ...(t.readOnly !== undefined ? { readOnly: t.readOnly } : {}), ...(needs.length ? { needs } : {}) }
      }),
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return isMcpAuthError(err)
      ? `${server.title} needs a key or a sign-in before its tools can be seen. Plan its steps by what they do (leave "tool" empty); the person connects it on the Apps page, and its tools are picked on Create.`
      : `Couldn't reach ${server.title}: ${message.slice(0, 200)}`
  }
}

/** Each agent's tools from the app `abilityName`, with the permission
 * each has there (its first rule for the tool). */
function agentAppTools(abilityName: string): AgentAppTools {
  const out: AgentAppTools = {}
  for (const agent of listAgents()) {
    let record: ReturnType<typeof listInstalledAbilities>[number] | undefined
    try {
      record = listInstalledAbilities(agent).find((a) => a.name === abilityName && a.mcp)
    } catch {}
    if (!record?.mcp) continue
    const rules = readActauthConfig(agent).rules
    const decided = (d: unknown): d is 'allow' | 'ask' | 'deny' => d === 'allow' || d === 'ask' || d === 'deny'
    out[agent] = record.mcp.tools.map((t) => {
      const d = rules.find((r) => r.tool === t.name)?.decision
      return { remote: t.remote, decision: decided(d) ? d : 'ask' }
    })
  }
  return out
}

/** Adds more of an app's tools to an agent that has it, each at the
 * app's default permission, keeping the agent's current ones. */
function addAgentAppTools(agent: string, spec: string, tools: string[]): void {
  const dir = spec.replace(/^file:/, '')
  const name = (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name: string }).name
  const current = agentAppTools(name)[agent] ?? []
  const defaults = readAbilityDetails(dir).tools
  const manifest = JSON.parse(readFileSync(join(dir, 'loopengine.ability.json'), 'utf8')) as { mcp?: unknown }
  const all = resolveMcpManifest(name, manifest.mcp).tools
  const choice = [...current]
  for (const remote of tools) {
    if (choice.some((c) => c.remote === remote)) continue
    const installed = all.find((t) => t.remote === remote)?.name
    const d = defaults.find((t) => t.name === installed)?.decision
    choice.push({ remote, decision: d === 'allow' || d === 'deny' ? d : 'ask' })
  }
  configureAgentMcpTools(agent, name, dir, choice)
}

/** For a template or workflow: the connected app's workspace spec, or
 * undefined when it isn't connected. Its tools are chosen at install. */
async function prepareWorkspaceApp(id: string): Promise<string | undefined> {
  const server = await appServer(id)
  return describeApps().connected.find((c) => c.id === id || c.ability === id || (server && c.url === server.url))?.spec
}

const describeApps = () => appsRoutes.describeApps()

async function handleWorkflows(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
  const json = (status: number, body: unknown): void => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
  }
  const [action, jobId] = pathname.split('/').slice(2) // after /workflows
  const dirOf = (name: string) => join(projectDir(), 'agents', name)
  try {
    // No model to plan with until an agent names one and its key is set
    // (building the model call throws without the key).
    let picked: ReturnType<typeof pickInterviewModel>
    try {
      picked = pickInterviewModel(interviewAgents())
    } catch {
      picked = undefined
    }
    if (!action && req.method === 'GET') return json(200, { ready: Boolean(picked), canInstallAbilities: secretsProtected, agents: listAgents().map((name) => ({ name, ...(getEntry(name)?.config.displayName ? { displayName: getEntry(name)!.config.displayName } : {}) })), examples: WORKFLOW_EXAMPLES.map((e) => (e.plan.notes ? { ...e, plan: { ...e.plan, notes: e.plan.notes.map(noteForExistingAgent) } } : e)), messages: WORKFLOW_EXAMPLE_MESSAGES })
    // A planning job's progress (the page checks every few seconds).
    if (action === 'plan' && jobId && req.method === 'GET') {
      const job = getPlanJob(jobId)
      return job ? json(200, job) : json(404, { error: 'This draft is no longer available (it may have expired); build it again.' })
    }
    if (action === 'plan' && !jobId && req.method === 'POST') {
      if (!picked) return json(409, { error: 'No model is ready to plan with: set one on an agent (Overview → Model) and add its key under Models.' })
      const body = await readJsonBody(req)
      const base = interviewTools(interviewAgents())
      // The agent's own model when its key is set, else the first ready
      // one; with room for a whole plan in one reply (an agent's own
      // model call stops at its maxTokens, often 4096).
      let own: ReturnType<typeof pickInterviewModel>
      try {
        own = pickInterviewModel(interviewAgents().filter((a) => a.name === body.agent))
      } catch {
        own = undefined
      }
      const chosen = own ?? picked
      let modelCall = chosen.modelCall
      try {
        modelCall = (await synthesizeCreateModelCall({ ...chosen.model, maxTokens: 8192 } as AgentModelConfig))()
      } catch {}
      if (typeof body.description !== 'string' || body.description.trim().length < 15) {
        return json(400, { error: 'Describe the workflow in a sentence or two: what starts it, the steps, and where you want to decide.' })
      }
      const job = startPlanJob(() => planWorkflow(body.description, body.agent, modelCall, {
        agentInfo: workflowAgentInfo,
        appStatus: workflowAppStatus,
        // A summary: an agent's first tools and its rules that aren't the
        // default, to keep what the model reads short.
        listAgents: async () => (await workflowAgentInfo()).map((a) => ({
          name: a.name,
          abilities: a.abilities,
          messaging: a.messaging,
          defaultDecision: a.defaultDecision,
          toolCount: a.tools.length,
          tools: a.tools.slice(0, 40),
          rules: a.rules.filter((r) => r.decision !== a.defaultDecision).slice(0, 40).map((r) => `${r.tool}: ${r.decision}`),
        })),
        listOfficialAbilities: () => searchPublicAbilities(),
        // Apps are planned as apps (their MCP servers), not abilities.
        listWorkspaceAbilities: async () => {
          const apps = new Set(describeApps().connected.map((c) => c.ability))
          return listWorkspaceAbilities().filter((a) => !apps.has(a.name)).map((a) => ({ name: a.name, description: a.description, spec: a.spec }))
        },
        abilityDetails: async (spec) => {
          const d = await abilityDetails(spec)
          return { name: d.name, tools: d.tools.map((t) => ({ name: t.name, description: t.description.slice(0, 300), decision: t.decision ?? null })), settings: d.settings.map((x) => (x.description ? { name: x.name, description: x.description.slice(0, 200) } : { name: x.name })) }
        },
        listConnections: () => base.listConnections(),
        listApps: async () => workflowApps(),
        mcpServerTools: workflowMcpServerTools,
        mcp: workflowMcp,
        appForSpec: workflowAppForSpec,
      }))
      return json(202, job)
    }
    // What a plan (or a ready-made example) needs from an agent, checked
    // again from the review screen.
    if (action === 'check' && req.method === 'POST') {
      const body = await readJsonBody(req)
      return json(200, await checkWorkflowRequirements(body, { agentInfo: workflowAgentInfo, appStatus: workflowAppStatus, appForSpec: workflowAppForSpec }))
    }
    if (action === 'create' && req.method === 'POST') {
      const body = await readJsonBody(req)
      const toolsBefore = typeof body.agent === 'string' && getEntry(body.agent) ? await agentToolNames(body.agent) : undefined
      const created = await createWorkflow(body, {
        addAppTools: async (agent, spec, tools) => addAgentAppTools(agent, spec, tools),
        appStatus: workflowAppStatus,
        appForSpec: workflowAppForSpec,
        appToolInputs: (spec) => appToolInputs(spec, (n) => process.env[n]),
        mcp: {
          ...workflowMcp,
          // The planning model matches steps to the app's tools, when the
          // plan didn't name them.
          generate: async (request) => {
            const generated = await generateMcpAbility({ ...request, ...(picked ? { modelCall: picked.modelCall } : {}) })
            rmSync(generated.dir, { recursive: true, force: true })
            return generated
          },
        },
        agentDir: dirOf,
        agentInfo: workflowAgentInfo,
        // Skills, rules and gateway tools are read on every run, so a
        // loaded agent already sees them; new ability code restarts the
        // server (exitIfCodeChanged). Only an agent not loaded yet is.
        reloadAgent: async (name) => {
          if (getEntry(name)) return
          const indexPath = join(dirOf(name), 'index.ts')
          registerAgent(await loadAgentModule(indexPath, indexPath))
          reportAgentNames()
        },
        // As for templates and the Apps tab: installing runs
        // third-party code, so only behind the admin login.
        ...(secretsProtected ? { installAbility: async (name: string, spec: string, options?: { mcpTools?: string[] }) => void (await installAbilityAndDependencies(name, spec, options ?? {})) } : {}),
        prepareApp: prepareWorkspaceApp,
        envValue: (name, variable) => createAgentEnv(name, dirOf(name)).get(variable),
        messagingConfigured: (name) => {
          const entry = getEntry(name)
          return entry ? describeAgentNotifier(entry.config, defaultWebhook).source !== 'none' : false
        },
      })
      // In the log as who created which workflow, and numbered as its
      // first version, credited to them.
      const by = changedBy(req)
      await noteAgentVersionSnapshot(created.agent, created.workflowId, { by, reason: 'Created' }).catch(() => undefined)
      // An app it added gives the agent more tools: its other workflows
      // keep to the ones they use.
      if (toolsBefore) await keepAgentTools(created.agent, toolsBefore).catch(() => [])
      recordEvent({ agent: created.agent, workflow_id: created.workflowId, kind: 'change', by, data: { label: 'Created a workflow', method: 'POST', path: '/workflows/create', title: created.workflow } })
      // The planned webhook's URL, shown once on the done screen.
      if (created.webhook) {
        const { token, ...webhook } = created.webhook
        return json(200, { ...created, webhook: { ...webhook, url: `${requestBaseUrl(req)}/hooks/workflows/${token}` } })
      }
      json(200, created)
      // New tools in an agent that was already running load with a restart,
      // as after installing an ability from its tab.
      if (created.abilities.installed.length) exitIfCodeChanged(res)
      return
    }
    return json(404, { error: 'not found' })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (err instanceof WorkflowError) return json(400, { error: message })
    console.error('[loopengine] workflow failed:', err)
    return json(502, { error: `Couldn't plan or create the workflow: ${message}` })
  }
}

// How long POST .../workflows/:id/run with "wait": true waits for the run
// before answering 202 with its runId (look it up later with GET
// /agents/:name/runs/:runId); under the 90 s an ingress allows.
const WORKFLOW_WAIT_MS = Number(process.env.LOOPENGINE_WORKFLOW_WAIT_MS) || 85_000

// An agent's workflows (its Overview, and apps over the API): list, run
// now with parameters, edit how runs start (PUT), forget.
//
//   POST /agents/:name/workflows/:id/run
//     { "params": {…}, "wait": true, "result_to_chat": true, "callback_url": "https://…",
//       "decisions": "callback", "chat_notice": "New case {{order_id}}" }
//
// "result_to_chat" (once "notify", still accepted) sends the result to the
// agent's messaging app when the run ends; "callback_url" gets the run's
// record posted to it when it stops for a decision, ends or fails, signed
// (core/run-callbacks.ts). "decisions": "callback" sends the run's
// approvals and questions only to callback_url, never to the messaging
// app (and reports run.started there too); it needs a callback_url.
// "chat_notice" is posted to the messaging app when the run starts, each
// {{name}} filled from the run's inputs. All optional, and work with or
// without "wait". Something asked for that can't be done (a chat message
// with no messaging app set up) comes back in "warnings"; the run still
// starts.
//
// starts a one-off run. Without "wait" it answers 202 { runId } straight
// away. With it, 200 { runId, text } once the run finishes, 202 { runId,
// pending: true } if it stops for an approval or a question, or 202
// { runId, running: true } if it's still going after WORKFLOW_WAIT_MS.
// A failed run answers 502 { runId, error }. Wrong or missing params are
// a 400 before anything runs.
// An agent's workflows for the console, each with the agent's tools its
// instructions name and the permission each has. Also the workspace's
// shared policies, the agent's model, every tool the agent has (a run can
// call any of them) with its permission, and the limits every run has.
async function workflowsView(agentName: string): Promise<Record<string, unknown>> {
  const entry = getEntry(agentName)!
  const workflows = await listAgentWorkflows(agentName, agentDir(agentName))
  const toolsOf = await contractTools(agentName)
  const agentTools = await agentToolPermissions(agentName)
  // Its webhooks for the contract: whose events, which ones, and what
  // fills each input.
  const triggers = await listAgentTriggers(agentName).catch(() => [])
  let messaging: string | null = null
  try {
    const n = describeAgentNotifier(entry.config, defaultWebhook)
    messaging = n.source === 'none' ? null : (n.primary ?? n.channel ?? null)
  } catch {}
  // The jobs each workflow does (a goal's or the person's own).
  let jobsOf = new Map<string, { id: string; title: string }[]>()
  try {
    jobsOf = jobsByWorkflow(goalsDeps)
  } catch {}
  return {
    workflows: workflows.map((w) => ({
      ...w,
      ...(jobsOf.get(`${agentName}|${w.id}`)?.length ? { jobs: jobsOf.get(`${agentName}|${w.id}`) } : {}),
      tools: toolsOf(w.instructions, w.allowedTools),
      // Its inputs as one JSON Schema, for apps that start it.
      inputSchema: inputSchemaOf(w.parameters),
      // Its draft, not live yet (web/workflow-drafts.ts): the editor opens
      // it, and the page offers to publish it.
      ...(readAgentDraft(projectDir(), agentName, w.id) ? { draft: readAgentDraft(projectDir(), agentName, w.id) } : {}),
      triggers: triggers.filter((t) => t.workflow_id === w.id).map((t) => ({
        trigger_id: t.trigger_id, name: t.name, sender: t.verify?.sender ?? 'custom', enabled: t.enabled, waiting: !t.enabled && !!t.verify && !t.verify.secret,
        ...(t.filter ? { filter: t.filter } : {}), ...(t.mapping ? { mapping: t.mapping } : {}), ...(resultToChat(t) ? { result_to_chat: true } : {}), ...(t.callback_url ? { callback: true } : {}), ...(t.decisions_to ? { decisions_to: t.decisions_to } : {}), ...(t.chat_notice ? { chat_notice: true } : {}),
      })),
    })),
    policies: readWorkspacePolicies(process.cwd()),
    agentModel: modelLabelOf(entry.config),
    messaging,
    agentTools,
    // As core/run-agent.ts applies them to every run of this agent.
    limits: { maxTurns: entry.config.maxTurns ?? 25, contextBudgetTokens: entry.config.contextBudgetTokens ?? 100_000 },
  }
}

// Every tool the agent has (its own, its subagents and its app tools: a
// workflow's run may call any of them), each with the permission its
// rules give a call to it (allow, ask or deny), worked out without the
// call's arguments, so a rule on arguments may decide a real call
// differently.
async function agentToolNames(agentName: string): Promise<string[]> {
  const entry = getEntry(agentName)
  if (!entry) return []
  try {
    const { all } = await loadAllAgentTools(entry.config)
    return [...new Set(all.map((t) => t.name))]
  } catch {
    return []
  }
}

// The tools a workflow's run is offered (core/workflows.ts's
// agentToolNames): its list and those its instructions name; every
// tool for one with no list.
async function agentRunTools(agentName: string, workflow: AgentJob | undefined): Promise<string[] | undefined> {
  if (!workflow?.allowedTools) return undefined
  return resolveAgentToolNames(workflow, await agentToolNames(agentName))
}

// When an agent gets more tools (an app added, or more of its tools): each
// of its workflows with no list (offered every tool) keeps the tools the
// agent had before, so the new ones aren't sent with its runs and nothing
// it may use, however rarely, is taken away. Narrowing further is "Use
// only the tools it needs" on its AgentJob tab. Returns those given a list.
async function keepAgentTools(agentName: string, before: string[]): Promise<string[]> {
  const added = (await agentToolNames(agentName)).filter((t) => !before.includes(t))
  if (!added.length) return []
  const dir = agentDir(agentName)
  const pinned: string[] = []
  for (const workflow of readAgentJobs(dir)) {
    if (workflow.allowedTools) continue
    setAgentTools(dir, workflow.id, before)
    await noteAgentVersionSnapshot(agentName, workflow.id, { reason: `Tools: the ${before.length} it had, not the ${added.length} the agent just got` }).catch(() => undefined)
    pinned.push(workflow.id)
  }
  if (pinned.length) console.log(`[loopengine] ${agentName}: ${added.length} new tool(s); ${pinned.join(', ')} keep the tools they had`)
  return pinned
}

// Each tool with what a person choosing a workflow's tools needs: what it
// does, the app or ability it comes from, and about how many tokens its
// definition adds to every model call it's offered on.
// Where a tool comes from, for people: its app's or ability's name, what
// kind of thing that is, and a logo when there's one to show (the app
// catalog's icon, else a favicon for the site its name suggests).
type ToolGroup = { group: string; kind: 'app' | 'ability' | 'composio' | 'own' | 'agent'; icon?: string }
const KNOWN_SITES: Record<string, string> = { x: 'x.com', twitter: 'x.com', gmail: 'gmail.com', google: 'google.com', github: 'github.com', slack: 'slack.com', notion: 'notion.so', linear: 'linear.app', hubspot: 'hubspot.com', shopify: 'shopify.com', stripe: 'stripe.com', firecrawl: 'firecrawl.dev', reddit: 'reddit.com', telegram: 'telegram.org', lark: 'larksuite.com', airtable: 'airtable.com', jira: 'atlassian.com', zendesk: 'zendesk.com', intercom: 'intercom.com', salesforce: 'salesforce.com', calendar: 'calendar.google.com', drive: 'drive.google.com', sheets: 'sheets.google.com' }
function toolGroupIcon(name: string, apps: { title: string; id: string; site: string; icon?: string }[]): string | undefined {
  const key = name.toLowerCase().replace(/^@[^/]+\//, '').replace(/^(lp|mcp)-/, '')
  // By its own name or site only: "x" isn't Dropbox, nor "github" another
  // vendor's server for GitHub, for being in an id.
  const app = apps.find((a) => a.title.toLowerCase() === key || a.site.split('.')[0] === key)
  if (app?.icon) return app.icon
  const site = app?.site ?? KNOWN_SITES[key]
  return site ? `https://icons.duckduckgo.com/ip3/${site}.ico` : undefined
}

// An installed ability or app as people see it: the app's own title when
// it's a connected app, else its short name; its logo, as toolGroupIcon.
type AppsCatalog = { title: string; id: string; site: string; url: string; icon?: string }[]
// A short name as it's written: GitHub, not Github.
const PROPER_NAMES: Record<string, string> = { github: 'GitHub', gitlab: 'GitLab', hubspot: 'HubSpot', linkedin: 'LinkedIn', youtube: 'YouTube', paypal: 'PayPal', clickup: 'ClickUp', gmail: 'Gmail', x: 'X' }
function properName(short: string): string {
  return PROPER_NAMES[short.toLowerCase()] ?? (short.length <= 2 ? short.toUpperCase() : short.charAt(0).toUpperCase() + short.slice(1))
}
function abilityGroup(ability: string, isApp: boolean, connected: Map<string, { id?: string; url: string; title: string }>, apps: AppsCatalog): ToolGroup {
  const app = connected.get(ability)
  const short = ability.replace(/^@[^/]+\//, '').replace(/^(lp|mcp)-/, '')
  const title = app?.title ?? properName(short)
  const catalog = app ? apps.find((a) => a.id === app.id || a.url === app.url) : undefined
  const icon = catalog?.icon ?? toolGroupIcon(app?.title ?? short, apps)
  return { group: title, kind: isApp ? 'app' : 'ability', ...(icon ? { icon } : {}) }
}

/** What an agent has installed, for its card on the Agents page: each app
 * and ability (and Composio source), by name, kind and logo. */
function agentKit(agentName: string, described: { apps: AppsCatalog; connected: { ability: string; id?: string; url: string; title: string }[] }): { title: string; kind: ToolGroup['kind']; icon?: string }[] {
  const connected = new Map(described.connected.map((c) => [c.ability, c]))
  const kit: { title: string; kind: ToolGroup['kind']; icon?: string }[] = []
  try {
    for (const a of listInstalledAbilities(agentName)) {
      // Its role (a ready-made agent) isn't one of its apps.
      if (a.pack) continue
      const g = abilityGroup(a.name, Boolean(a.mcp), connected, described.apps)
      kit.push({ title: g.group, kind: g.kind, ...(g.icon ? { icon: g.icon } : {}) })
    }
  } catch {}
  try {
    for (const source of readGatewayToolsFromDir(agentDir(agentName)).map((e) => e.name)) {
      const icon = toolGroupIcon(source, described.apps)
      kit.push({ title: properName(source), kind: 'composio', ...(icon ? { icon } : {}) })
    }
  } catch {}
  return kit
}

// `reads`: the tool only reads (its own `safe` flag, or the agent's
// isSafeTool), so its permission matters less than one that changes things.
async function agentToolPermissions(agentName: string): Promise<({ name: string; decision: string; description: string; tokens: number; reads?: boolean } & ToolGroup)[]> {
  const entry = getEntry(agentName)
  if (!entry) return []
  const dir = agentDir(agentName)
  let own: ToolDefinition[] = []
  let subagents: ToolDefinition[] = []
  let gateway: ToolDefinition[] = []
  try {
    const loaded = await loadAllAgentTools(entry.config)
    own = loaded.localTools
    subagents = loaded.agentAsTools
    gateway = loaded.gatewayTools
  } catch {}
  // Which installed ability or app each tool came with.
  const fromAbility = new Map<string, ToolGroup>()
  let apps: { title: string; id: string; site: string; url: string; icon?: string }[] = []
  try {
    const described = describeApps()
    apps = described.apps
    const connected = new Map(described.connected.map((c) => [c.ability, c]))
    const records = JSON.parse(readFileSync(join(dir, '.loopengine-abilities.json'), 'utf8')) as Record<string, { tools?: string[]; mcp?: { tools?: { name: string }[] } }>
    for (const [ability, record] of Object.entries(records)) {
      const group = abilityGroup(ability, Boolean(record.mcp), connected, apps)
      for (const t of [...(record.tools ?? []), ...(record.mcp?.tools ?? []).map((m) => m.name)]) fromAbility.set(t, group)
    }
  } catch {}
  const sources = (() => { try { return readGatewayToolsFromDir(dir).map((e) => e.name) } catch { return [] } })()
  const groupOf = (t: ToolDefinition): ToolGroup => {
    if (subagents.includes(t)) return { group: 'Other agents', kind: 'agent' }
    if (gateway.includes(t)) {
      const source = sources.find((n) => t.name.startsWith(`${n}_`))
      if (!source) return { group: 'Connected apps', kind: 'composio' }
      const icon = toolGroupIcon(source, apps)
      return { group: properName(source), kind: 'composio', ...(icon ? { icon } : {}) }
    }
    return fromAbility.get(t.name) ?? { group: 'Its own tools', kind: 'own' }
  }
  const rules = loadRules(entry.config)
  const scope = { tenant: 'default', environment: process.env.LOOPENGINE_ENV ?? 'production', agent: agentName }
  const seen = new Set<string>()
  return [...own, ...subagents, ...gateway].flatMap((t) => {
    if (seen.has(t.name)) return []
    seen.add(t.name)
    return [{
      name: t.name,
      decision: String(rules.resolve(t.name, {}, scope)[0]),
      ...((entry.config.isSafeTool ? entry.config.isSafeTool({ id: '', name: t.name, execute: async () => undefined }) : t.safe === true) ? { reads: true } : {}),
      description: (t.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 240),
      ...groupOf(t),
      tokens: Math.ceil(JSON.stringify({ name: t.name, description: t.description, input_schema: t.input_schema }).length / 4),
    }]
  })
}

// The agent's tools a workflow's instructions name, each with its
// permission: what its versions record. Returns a lookup, so one read of
// the agent's tools serves all its workflows.
// `also`: the tools its runs are offered besides (its list).
async function contractTools(agentName: string): Promise<(instructions: string, also?: string[]) => { name: string; decision: string }[]> {
  const tools = await agentToolPermissions(agentName)
  return (instructions, also = []) => tools.filter((t) => also.includes(t.name) || namesTool(instructions, t.name))
}

// The providers with a key, each with its models best first (the Models
// list, models.yaml): what a judge can be.
function judgeOptions(): { provider: string; models: string[] }[] {
  const lists = readModelsFile().models as Record<string, string[] | undefined>
  return describeModelProviders([], () => undefined).providers.filter((p) => p.configured).map((p) => ({ provider: p.provider, models: lists[p.provider] ?? [] }))
}

// A judge for eval results (web/workflow-evidence.ts's pickAgentJudge): the
// workflow's own choice, else a model other than the one being tested
// (models favour their own writing), another provider's when there's one.
// `maxTokens`: room for its reply. A verdict is short; Self-Improve writes
// back the whole instructions (and a reasoning model spends tokens before
// it answers), so it gets far more, or its JSON is cut off.
const JUDGE_MAX_TOKENS = 4000
const IMPROVE_MAX_TOKENS = 16000
async function evalJudge(tested: AgentConfig, chosen?: { provider: string; model: string }, maxTokens = JUDGE_MAX_TOKENS): Promise<{ call: ModelCall; label: string }> {
  const pick = pickAgentJudge(judgeOptions(), { ...(tested.model?.provider ? { provider: tested.model.provider } : {}), ...(tested.model?.model ? { model: tested.model.model } : {}) }, chosen)
  if (!pick) throw new EvidenceError("No judge model is ready: add a key for another provider under Models, or choose this workflow's judge on its Evaluation tab.")
  try {
    return { call: (await synthesizeCreateModelCall({ provider: pick.provider, model: pick.model, maxTokens } as AgentModelConfig))(), label: `${pick.provider} ${pick.model}` }
  } catch (err) {
    throw new EvidenceError(`The judge model ${pick.provider} ${pick.model} isn't ready: ${err instanceof Error ? err.message : String(err)}`)
  }
}

// A workflow version as the judge reads it: what shapes a run's result.
function judgedAgent(w: AgentJob, config: AgentConfig): JudgedAgent {
  return { instructions: w.instructions, parameters: w.parameters, ...(w.output ? { output: w.output } : {}), ...(w.outputSchema ? { outputSchema: w.outputSchema } : {}), model: modelLabelOf(config), ...(w.allowedTools ? { allowedTools: w.allowedTools } : {}) }
}

// Starts an evaluation round in the background: the published version's
// cases against its instructions, or (`useDraft`) the draft against the
// published version. Resolves once started, with the round's own promise,
// which settles when it's done.
async function startEvaluation(agentName: string, id: string, useDraft: boolean): Promise<{ round: Promise<EvalRound> }> {
  const dir = agentDir(agentName)
  const workflow = readAgentJob(dir, id)
  if (!workflow) throw new EvidenceError(`No workflow ${id}.`)
  const draft = useDraft ? readAgentDraft(projectDir(), agentName, id) : undefined
  if (useDraft && !draft) throw new EvidenceError('There is no draft to evaluate.')
  const testedWorkflow = (): AgentJob => (draft ? withAgentDraft(readAgentJob(dir, id) ?? workflow, draft.fields) : readAgentJob(dir, id) ?? workflow)
  const first = testedWorkflow()
  const tested = await runModel(agentName, id, draft ? first : undefined)
  const judge = await evalJudge(tested.config, readAgentEvals(dir, id).judge)
  // The published version: the one tested, or the one a draft is compared with.
  const workflowVersion = await noteAgentVersionSnapshot(agentName, id)
  // One test run of a case, of the draft or of the published version.
  const caseRunner = (useDraft: boolean) => async (c: { params: Record<string, string>; fromRun?: string }) => {
    const current = useDraft && draft ? withAgentDraft(readAgentJob(dir, id) ?? workflow, draft.fields) : readAgentJob(dir, id) ?? workflow
    const message = await composeAgentMessage(agentName, current, c.params)
    const { config, modelCall } = await runModel(agentName, id, useDraft ? current : undefined)
    const onlyTools = await agentRunTools(agentName, current)
    // The case's own run's calls, replayed for the calls a test
    // doesn't make.
    const source = c.fromRun ? await getAgentRun(agentName, c.fromRun) : undefined
    const replay = source ? recordedCalls(await sessions.getHistory(storageSessionKey(agentName, source.session_id)).catch(() => [])) : []
    const standIns: StandIn[] = []
    const result = await runAgent(config, modelCall, message, [], {
      tenant: 'default',
      sessionId: `eval-${randomUUID().slice(0, 8)}`,
      runningSkill: id,
      ...(onlyTools ? { onlyTools } : {}),
      evalMode: { replay, onStandIn: (call) => standIns.push(call) },
      approver: { requestApproval: async () => false },
      questionHandler: { requestQuestion: async () => NO_HUMAN_ANSWER },
    })
    // Every call it made, run or not (a test run doesn't run those
    // that need approval; asking counts as calling).
    const tools = result.newMessages.flatMap((m) => (m.role === 'assistant' && Array.isArray(m.content) ? m.content.flatMap((b) => (b.type === 'tool_use' && b.name ? [b.name] : [])) : []))
    // What each call got back (made, or replayed), for the judge to check
    // claims about its sources against.
    const calls = new Map<string, { tool: string; input: Record<string, unknown> }>()
    const seen: SeenCall[] = []
    for (const m of result.newMessages) {
      if (!Array.isArray(m.content)) continue
      for (const b of m.content) {
        if (b.type === 'tool_use' && b.id && b.name) calls.set(b.id, { tool: b.name, input: (b.input ?? {}) as Record<string, unknown> })
        else if (b.type === 'tool_result' && b.tool_use_id && calls.has(b.tool_use_id)) seen.push({ ...calls.get(b.tool_use_id)!, output: typeof b.content === 'string' ? b.content : JSON.stringify(b.content ?? '') })
      }
    }
    return { result: result.text, tools, standIns, seen }
  }
  // A draft is judged against the published version case by case: its
  // results from the same version's last round are used again, not run again.
  const reuse = draft ? publishedAgentResults(readAgentEvals(dir, id), workflowVersion) : {}
  const published = readAgentJob(dir, id) ?? workflow
  const live = draft ? await runModel(agentName, id) : tested
  const round = startAgentEvalRound({
    agentDir: dir,
    workflowId: id,
    ...(draft ? { draft: { savedAt: draft.savedAt } } : {}),
    ...(workflowVersion ? { workflowVersion } : {}),
    workflow: judgedAgent(first, tested.config),
    ...(draft ? { baseline: { workflow: judgedAgent(published, live.config), reuse, runCase: caseRunner(false) } } : {}),
    model: modelLabelOf(tested.config),
    judgeLabel: judge.label,
    judge: judge.call,
    runCase: caseRunner(Boolean(draft)),
  })
  void round.catch((err) => {
    console.error(`[loopengine] eval round for ${agentName}/${id} failed:`, err)
    stopAgentEvalRound(dir, id)
  })
  return { round }
}

// A workflow's eval cases (web/workflow-evidence.ts): list them, add a
// case (from a past run, or inputs), remove one, and run every case as a
// test run: a draft's results judged against the published version's, or
// the published version's against its instructions.
async function handleAgentEvals(req: IncomingMessage, res: ServerResponse, agentName: string, id: string, part: string | undefined, caseId: string | undefined): Promise<void> {
  const json = (status: number, body: unknown): void => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
  }
  if (!getEntry(agentName)) return json(404, { error: `unknown agent '${agentName}'` })
  const dir = agentDir(agentName)
  if (id === PRIMARY_JOB_ID && !readAgentJob(dir, id)) ensurePrimaryJob(agentName, getEntry(agentName)!.config)
  const workflow = readAgentJob(dir, id)
  if (!workflow) return json(404, { error: `No workflow ${id}.` })
  try {
    if (!part && req.method === 'GET') return json(200, readAgentEvals(dir, id))
    if (part === 'cases' && !caseId && req.method === 'POST') {
      const body = await readJsonBody(req)
      const run = typeof body.runId === 'string' ? await getAgentRun(agentName, body.runId) : undefined
      if (typeof body.runId === 'string' && (!run || run.workflow_id !== id)) return json(404, { error: 'No such run of this workflow.' })
      const params = body.params && typeof body.params === 'object' ? validateAgentParams(workflow, body.params) : undefined
      // { auto: true }: Self-Improve's runs (the panel's checkbox), which can make room for themselves.
      const added = addAgentEvalCase(dir, id, { ...(run ? { run } : {}), ...(params ? { params } : {}), ...(body.auto === true ? { auto: true } : {}) })
      return json(201, { ...readAgentEvals(dir, id), added })
    }
    // Runs worth saving as cases, from the last 30 days.
    if (part === 'candidates' && req.method === 'GET') {
      const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
      return json(200, { candidates: agentEvalCandidates(await agentRunsSince(agentName, id, since), readAgentEvals(dir, id)) })
    }
    // What each case is: the run it came from and the replies a test replays.
    if (part === 'cases' && caseId === 'details' && req.method === 'GET') {
      const details: Record<string, EvalCaseDetail> = {}
      for (const c of readAgentEvals(dir, id).cases) {
        const run = c.fromRun ? await getAgentRun(agentName, c.fromRun) : undefined
        if (!run) continue
        const history = await sessions.getHistory(storageSessionKey(agentName, run.session_id)).catch(() => [])
        details[c.id] = evalCaseDetail(run, recordedCalls(history))
      }
      return json(200, { details })
    }
    if (part === 'cases' && caseId && req.method === 'DELETE') {
      removeAgentEvalCase(dir, id, caseId)
      return json(200, readAgentEvals(dir, id))
    }
    // { judge }: the model that judges it, or null to choose one
    // automatically. (A passing evaluation is always needed to publish:
    // an older { requirePass } is ignored.)
    if (part === 'settings' && !caseId && req.method === 'PUT') {
      const body = await readJsonBody(req)
      if (body.judge !== undefined) {
        const j = body.judge as { provider?: unknown; model?: unknown } | null
        if (j && !judgeOptions().some((o) => o.provider === j.provider)) return json(400, { error: `No key for ${String(j.provider)}: add one under Models first.` })
        setAgentJudgeModel(dir, id, j)
      }
      return json(200, readAgentEvals(dir, id))
    }
    // Improve the draft from its evaluation: changes to its instructions
    // that fix what got worse or is missed, keeping what got better, from
    // its latest test against the published version. Nothing is saved here.
    if (part === 'improve' && !caseId && req.method === 'POST') {
      const draft = readAgentDraft(projectDir(), agentName, id)
      if (!draft) return json(400, { error: 'There is no draft to improve.' })
      const evals = readAgentEvals(dir, id)
      const round = evals.rounds.find((r) => r.mode === 'compare' && r.draft?.savedAt === draft.savedAt)
      if (!round) return json(400, { error: 'Evaluate the draft first: its suggestions come from how it did.' })
      const published = readAgentJob(dir, id) ?? workflow
      const drafted = withAgentDraft(published, draft.fields)
      const [live, tested] = await Promise.all([runModel(agentName, id), runModel(agentName, id, drafted)])
      const model = await evalJudge(tested.config, undefined, IMPROVE_MAX_TOKENS)
      const byId = new Map(evals.cases.map((c) => [c.id, c]))
      const suggestion = await improveAgentFromEvaluation(model.call, {
        published: judgedAgent(published, live.config),
        draft: judgedAgent(drafted, tested.config),
        cases: round.cases.flatMap((r) => (byId.has(r.caseId) ? [{ params: byId.get(r.caseId)!.params, result: r }] : [])),
      })
      return json(200, { ...suggestion, model: model.label, from: { instructions: drafted.instructions } })
    }
    // The judge: the one it uses now (its own, or chosen automatically, and
    // why) and the models it could use.
    if (part === 'judge' && !caseId && req.method === 'GET') {
      // With a draft, the judge of the draft's evaluation: picked against the model it tests.
      const draft = readAgentDraft(projectDir(), agentName, id)
      const { config } = await runModel(agentName, id, draft ? withAgentDraft(workflow, draft.fields) : undefined)
      const chosen = readAgentEvals(dir, id).judge
      const pick = pickAgentJudge(judgeOptions(), { ...(config.model?.provider ? { provider: config.model.provider } : {}), ...(config.model?.model ? { model: config.model.model } : {}) }, chosen)
      return json(200, { judge: pick ?? null, chosen: chosen ?? null, workflowModel: modelLabelOf(config), options: judgeOptions() })
    }
    // Trying another model (web/workflow-model-trial.ts): GET .../evals/models
    // the models it could run on, new ones marked, with how each did when
    // tried; POST .../evals/try { provider, model } puts one in the draft
    // and evaluates the draft against the published version.
    if (part === 'models' && !caseId && req.method === 'GET') {
      const { config } = await runModel(agentName, id)
      const saved = readMeta(SEEN_MODELS)
      const { options, seen } = agentModelOptions({ available: judgeOptions(), current: modelLabelOf(config), rounds: readAgentEvals(dir, id).rounds, ...(saved ? { seen: JSON.parse(saved) as SeenModels } : {}) })
      if (JSON.stringify(seen) !== saved) writeMeta(SEEN_MODELS, JSON.stringify(seen))
      const draft = readAgentDraft(projectDir(), agentName, id)
      return json(200, { current: modelLabelOf(config), options, otherChanges: otherAgentDraftChanges(workflow, draft), cases: readAgentEvals(dir, id).cases.length })
    }
    let trying = false
    if (part === 'try' && !caseId && req.method === 'POST') {
      const body = await readJsonBody(req)
      const provider = typeof body.provider === 'string' ? body.provider.trim() : ''
      const model = typeof body.model === 'string' ? body.model.trim() : ''
      if (!judgeOptions().some((o) => o.provider === provider && o.models.includes(model))) return json(400, { error: `${provider} ${model} isn't one of the models with a key: add it under Models first.`.trim() })
      if (!readAgentEvals(dir, id).cases.length) return json(400, { error: 'Add an eval case first: a model is tried on the cases.' })
      const before = readAgentDraft(projectDir(), agentName, id)
      const other = otherAgentDraftChanges(workflow, before)
      if (other.length) return json(409, { error: `The draft also changes its ${other.join(', ')}: publish or discard those first, so the eval shows what the model alone does.` })
      const live = await runModel(agentName, id)
      if (modelLabelOf(live.config) === `${provider} ${model}`) return json(400, { error: `It already runs on ${provider} ${model}.` })
      const about = { by: changedBy(req), basedOn: await noteAgentVersionSnapshot(agentName, id) }
      changeAgentDraft(projectDir(), agentName, id, about, (d) => ({ ...d, fields: withTriedAgentModel(workflow, before, { provider, model }, getEntry(agentName)?.config.model) }))
      trying = true
    }
    // { draft: true } tests the draft (its instructions, inputs and model)
    // against the published version, before it's published.
    if ((part === 'run' || trying) && req.method === 'POST') {
      const body = trying ? { draft: true } : await readJsonBody(req)
      if (body.draft === true && !readAgentDraft(projectDir(), agentName, id)) return json(400, { error: 'There is no draft to evaluate.' })
      await startEvaluation(agentName, id, body.draft === true)
      return json(202, readAgentEvals(dir, id))
    }
    return json(404, { error: 'not found' })
  } catch (err) {
    const known = err instanceof EvidenceError || err instanceof AgentParamsError
    return json(known ? 400 : 500, { error: err instanceof Error ? err.message : String(err) })
  }
}

async function handleAgentJobAction(req: IncomingMessage, res: ServerResponse, agentName: string, id: string | undefined, action: string | undefined, restoreNumber?: number): Promise<void> {
  const json = (status: number, body: unknown): void => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
  }
  if (!getEntry(agentName)) return json(404, { error: `unknown agent '${agentName}'` })
  const dir = agentDir(agentName)
  if (id === PRIMARY_JOB_ID && !readAgentJob(dir, id)) ensurePrimaryJob(agentName, getEntry(agentName)!.config)
  try {
    if (!id && req.method === 'GET') return json(200, await workflowsView(agentName))
    // Its runs, newest first: the latest 50; or, with ?days, those in the
    // last days (?version narrows them to one workflow version, "none"
    // for runs from before versions), a page at a time (?offset), with
    // how many there are and how they ended.
    if (id && action === 'runs' && req.method === 'GET') {
      const q = new URL(req.url ?? '/', 'http://localhost').searchParams
      const days = Number(q.get('days'))
      if (!(days > 0)) return json(200, { runs: await listAgentRuns(agentName, { workflowId: id, limit: 50 }) })
      const span = Math.min(Math.round(days), 400)
      const inRange = (await agentRunsSince(agentName, id, new Date(Date.now() - span * 86_400_000).toISOString())).filter((r) => versionMatches(r, q.get('version'))).reverse()
      const counts: Record<string, number> = {}
      for (const r of inRange) counts[r.status] = (counts[r.status] ?? 0) + 1
      const offset = Math.max(0, Math.floor(Number(q.get('offset')) || 0))
      const status = q.get('status')
      const shown = status ? inRange.filter((r) => r.status === status) : inRange
      return json(200, { runs: shown.slice(offset, offset + 50), total: shown.length, all: inRange.length, counts })
    }
    // Its Feedback tab: what people said about its results, from anywhere,
    // and the actions they denied or changed (web/workflow-feedback.ts),
    // over ?days (30 by default), with whether there's enough of it since
    // its current version to act on.
    if (id && action === 'feedback' && req.method === 'GET') {
      if (!readAgentJob(dir, id)) return json(404, { error: `No workflow ${id}.` })
      const days = Number(new URL(req.url ?? '/', 'http://localhost').searchParams.get('days'))
      const span = days > 0 && days <= 400 ? Math.round(days) : 30
      const { current, summary } = await agentFeedbackOf(agentName, id, span)
      const nudge = readNudges()[agentNudgeKey(agentName, id)]
      const improvement = await improvementOf(agentName, id)
      return json(200, { ...summary, ...(current ? { version: current.number } : {}), ...(isAgentNudgeOpen(nudge, current?.number) ? { nudge } : {}), ...(improvement ? { improvement } : {}) })
    }
    // Rolling a Self-Improve version back to the one before, live at once (POST /rollback).
    if (id && action === 'rollback' && req.method === 'POST') {
      return json(200, await rollBack(agentName, id, changedBy(req)))
    }
    // Dismissing the verdict on a Self-Improve version (DELETE /improvement).
    if (id && action === 'improvement' && req.method === 'DELETE') {
      const watch = readWatches()[agentNudgeKey(agentName, id)]
      if (watch) saveWatch(agentName, id, { ...watch, dismissed: true })
      return json(200, { dismissed: true })
    }
    // Auto-improve and where it says it has enough feedback to improve:
    // PUT { autoImprove, cadence: "weekly" | "continuous", autoPublish,
    // chat, app }; one left out stays as it is. DELETE /nudge: not now,
    // for the one open.
    if (id && action === 'nudges' && req.method === 'PUT') {
      const workflow = readAgentJob(dir, id)
      if (!workflow) return json(404, { error: `No workflow ${id}.` })
      const body = await readJsonBody(req)
      const was = agentAutoImproveChannels(workflow)
      const flag = (v: unknown, now: boolean) => (typeof v === 'boolean' ? v : now)
      if (body.cadence !== undefined && body.cadence !== 'weekly' && body.cadence !== 'continuous') return json(400, { error: 'cadence must be "weekly" or "continuous".' })
      setAgentAutoImprove(dir, id, { inbox: true, chat: flag(body.chat, was.chat), app: flag(body.app, was.app), autoPublish: flag(body.autoPublish, was.autoPublish), autoImprove: flag(body.autoImprove, was.autoImprove), cadence: (body.cadence as ImproveCadence | undefined) ?? was.cadence })
      return json(200, readAgentJob(dir, id))
    }
    // The agent's tools its runs are offered: PUT { tools: [names] }, or
    // { tools: null } for every tool the agent has.
    if (id && action === 'tools' && req.method === 'PUT') {
      if (!readAgentJob(dir, id)) return json(404, { error: `No workflow ${id}.` })
      const body = await readJsonBody(req)
      if (body.tools !== null && !(Array.isArray(body.tools) && body.tools.every((t: unknown) => typeof t === 'string'))) return json(400, { error: 'tools must be a list of tool names, or null for every tool.' })
      const was = readAgentJob(dir, id)!.allowedTools
      const now = body.tools as string[] | null
      setAgentTools(dir, id, now)
      // A new version, saying what changed.
      const added = (now ?? []).filter((t) => !(was ?? []).includes(t))
      const removed = (was ?? []).filter((t) => !(now ?? []).includes(t))
      const reason = now === null ? 'Tools: every tool the agent has' : !was ? `Tools: only ${now.length ? now.join(', ') : 'those its instructions name'}` : `Tools: ${[added.length ? `added ${added.join(', ')}` : '', removed.length ? `removed ${removed.join(', ')}` : ''].filter(Boolean).join('; ') || 'unchanged'}`
      await noteAgentVersionSnapshot(agentName, id, { by: changedBy(req), reason }).catch(() => undefined)
      return json(200, readAgentJob(dir, id))
    }
    // A step it was created without a tool for, marked done: DELETE
    // /todos { step }.
    if (id && action === 'todos' && req.method === 'DELETE') {
      const workflow = readAgentJob(dir, id)
      if (!workflow) return json(404, { error: `No workflow ${id}.` })
      const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
      setAgentTodos(dir, id, (workflow.todos ?? []).filter((t) => t.step !== body.step))
      return json(200, readAgentJob(dir, id))
    }
    if (id && action === 'nudge' && req.method === 'DELETE') {
      if (!readAgentJob(dir, id)) return json(404, { error: `No workflow ${id}.` })
      await closeAgentImproveNudge(agentName, id)
      return json(200, { closed: true })
    }
    // Self-Improve: changes to its prompt a model suggests from that feedback, for a person to review and add to the
    // draft. Nothing is saved here.
    if (id && action === 'improve' && req.method === 'POST') {
      if (!readAgentJob(dir, id)) return json(404, { error: `No workflow ${id}.` })
      // { answers: [{ question, answer }] }: a person's answers to the
      // questions a suggestion asked, written into the prompt this time.
      const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>))
      const answers = (Array.isArray(body.answers) ? body.answers : []).flatMap((a) => {
        const x = (a ?? {}) as Record<string, unknown>
        const question = typeof x.question === 'string' ? x.question.trim().slice(0, 500) : ''
        const answer = typeof x.answer === 'string' ? x.answer.trim().slice(0, 1000) : ''
        return question && answer ? [{ question, answer }] : []
      }).slice(0, 10)
      try {
        const { suggestion, evalCases, model, current, draft, toolList } = await suggestFromFeedback(agentName, id, answers)
        // Someone is looking at it: the nudge to improve it is done.
        await closeAgentImproveNudge(agentName, id)
        // Its tool list with the suggested tool changes made (toolList).
        return json(200, { ...suggestion, evalCases, model, ...(toolList ? { toolList } : {}), from: { instructions: current.instructions, drafted: Boolean(draft?.fields?.instructions !== undefined), ...(current.allowedTools ? { allowedTools: current.allowedTools } : {}) } })
      } catch (err) {
        if (err instanceof EvidenceError) return json(400, { error: err.message })
        throw err
      }
    }
    if (id && action === 'health' && req.method === 'GET') {
      if (!readAgentJob(dir, id)) return json(404, { error: `No workflow ${id}.` })
      const days = Number(new URL(req.url ?? '/', 'http://localhost').searchParams.get('days'))
      return json(200, await healthOf(agentName, id, days > 0 && days <= 400 ? Math.round(days) : 30, new URL(req.url ?? '/', 'http://localhost').searchParams.get('version')))
    }
    // The Messages tab: where every run's updates and decisions go.
    if (id && action === 'messages' && req.method === 'PUT') return json(200, updateWorkflowMessages(dir, id, await readJsonBody(req)))
    if (id && action === 'run' && req.method === 'POST') {
      const body = await readJsonBody(req)
      let delivery: ReturnType<typeof checkRunDelivery>
      try {
        delivery = checkRunDelivery(body, (m) => new WorkflowError(m))
      } catch (err) {
        return json(400, { error: err instanceof Error ? err.message : String(err) })
      }
      let customerId: string | undefined
      try {
        customerId = normalizeCustomerId(body.customer_id)
      } catch (err) {
        return json(400, { error: err instanceof Error ? err.message : String(err) })
      }
      const prepared = await prepareWorkflowRun(agentName, dir, id, body.params, (w, p) => composeAgentMessage(agentName, w, p))
      // { test: true }: New workflow's Run once to test. Every action that
      // changes something asks first, and its decisions wait in the Inbox
      // (the page shows them), not in the messaging app or your app.
      const test = body.test === true
      const sends = test ? { decisions_to: 'inbox' as const } : runDelivery(agentName, id, prepared.params, { ...delivery, ...(delivery.chat_notice ? { chat_notice: fillChatNotice(delivery.chat_notice, prepared.params) } : {}) })
      const run = await agentRunner.start({
        agent: agentName, workflow_id: id, params: prepared.params, source: body.source === 'console' ? 'console' : 'api', message: prepared.message, ...sends, ...(test ? { test: true } : {}), ...(customerId ? { customer_id: customerId } : {}),
      })
      const extra = sends.warnings ? { warnings: sends.warnings } : {}
      if (body.wait !== true) return json(202, { runId: run.run_id, ...extra })
      const deadline = Date.now() + WORKFLOW_WAIT_MS
      for (;;) {
        const current = await getAgentRun(agentName, run.run_id)
        if (current?.status === 'awaiting_approval') return json(202, { runId: run.run_id, pending: true, ...extra })
        if (current?.status === 'done') return json(200, { runId: run.run_id, text: current.result ?? '', ...extra })
        if (current?.status === 'error') return json(502, { runId: run.run_id, error: current.error ?? 'The run failed.', ...extra })
        if (Date.now() >= deadline) return json(202, { runId: run.run_id, running: true, ...extra })
        await new Promise((r) => setTimeout(r, 300))
      }
    }
    // The editor's Preview: the first message a run would get from the
    // unsaved edits, with sample values. Nothing is saved.
    if (id && action === 'preview' && req.method === 'POST') {
      const saved = readAgentJob(dir, id)
      if (!saved) return json(404, { error: `No workflow ${id}.` })
      const body = await readJsonBody(req)
      const instructions = typeof body.instructions === 'string' ? body.instructions.trim() : saved.instructions
      const raw = body.parameters && typeof body.parameters === 'object' && !Array.isArray(body.parameters) ? (body.parameters as Record<string, { description?: unknown }>) : undefined
      const parameters = raw
        ? Object.fromEntries(Object.entries(raw).filter(([name]) => /^[a-z_][a-z0-9_]*$/.test(name)).map(([name, p]) => [name, { description: typeof p?.description === 'string' ? p.description : '', required: false }]))
        : saved.parameters
      const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : saved.title
      const output = typeof body.output === 'string' ? body.output.trim() : saved.output
      // The schema being edited, when it checks out; else the saved one.
      let outputSchema = saved.outputSchema
      if (typeof body.outputSchema === 'string') {
        try {
          outputSchema = body.outputSchema.trim() ? checkOutputSchema(body.outputSchema) : undefined
        } catch {}
      }
      return json(200, { message: agentPreviewMessage({ ...saved, title, startMessage: '', steps: instructions, instructions, parameters, ...(output ? { output } : { output: undefined }), outputSchema }, readWorkspacePolicies(process.cwd())) })
    }
    if (id && !action && req.method === 'PUT') {
      // The brief as it was, numbered first if it never was.
      await noteAgentVersionSnapshot(agentName, id)
      updateWorkflow(dir, id, await readJsonBody(req))
      await noteAgentVersionSnapshot(agentName, id, { by: changedBy(req), reason: 'Edited in the console' })
      return json(200, await workflowsView(agentName))
    }
    // Publishing: everything in the draft goes live at once, as the
    // workflow's next version with the person's note as its reason, and the
    // draft is gone.
    if (id && action === 'publish' && req.method === 'POST') {
      const workflow = readAgentJob(dir, id)
      if (!workflow) return json(404, { error: `No workflow ${id}.` })
      const draft = readAgentDraft(projectDir(), agentName, id)
      if (!draft) return json(400, { error: 'There is no draft to publish: change the workflow and save a draft first.', code: 'no_draft' })
      const { changes } = await agentDraftStates(agentName, workflow, draft)
      if (!changes.length) return json(400, { error: 'The draft is the same as the published workflow: there is nothing to publish.', code: 'unchanged' })
      // Every workflow publishes only a draft evaluated on every case that does
      // worse on none; one with no eval cases has nothing to evaluate it on,
      // and isn't held up. One worse on a case, or with a case its judge
      // couldn't judge, publishes only "anyway", with a reason kept with
      // the version.
      const body = await readJsonBody(req)
      const evaluation = draftAgentEvalStatus(readAgentEvals(dir, id), draft.savedAt)
      const check = publishAgentCheck(evaluation, body.anyway)
      if (!check.ok) return json(409, { error: check.error, code: 'evaluation_required', evaluation })
      const given = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : ''
      const note = check.anyway ? `Published anyway: ${check.anyway}${given ? `. ${given}` : ''}` : given
      const previous = await noteAgentVersionSnapshot(agentName, id)
      // A Self-Improve draft: what people flagged on the version it
      // replaces, to watch whether it's fixed.
      const selfImproved = draft.savedBy === SELF_IMPROVE || note.startsWith('Self-Improve')
      const focus = selfImproved ? agentImprovementFocus((await agentFeedbackOf(agentName, id)).summary.readiness.signals) : undefined
      await publishAgentDraft(agentName, workflow, draft)
      const version = await noteAgentVersionSnapshot(agentName, id, { by: changedBy(req), reason: note || (draft.restoredFrom ? `Restored version ${draft.restoredFrom}` : 'Published') })
      // Published as it was tested: that test is the new version's evaluation.
      if (version) adoptAgentDraftEvaluation(dir, id, draft.savedAt, version)
      if (focus && version && previous && version !== previous) {
        saveWatch(agentName, id, { version, previousVersion: previous, publishedAt: new Date().toISOString(), summary: note || 'Self-Improve', focus })
      }
      return json(200, { version: version ?? null, previous: previous ?? null, changes })
    }
    // The workflow's versions, newest first, and restoring one: its
    // inputs, model, instructions, result format and output schema become
    // the workflow's draft (replacing any draft of
    // those), to review and publish as the next version. Its name and
    // description aren't drafted, so they stay as they are. A version from
    // when only the brief was numbered restores just the instructions and
    // result format.
    if (id && action === 'versions' && req.method === 'GET') {
      if (!readAgentJob(dir, id)) return json(404, { error: `No workflow ${id}.` })
      const current = await noteAgentVersionSnapshot(agentName, id)
      return json(200, { current: current ?? null, versions: listVersions({ agent: agentName, workflowId: id, kind: 'workflow' }).map(agentVersionView) })
    }
    if (id && action === 'versions' && restoreNumber !== undefined && req.method === 'POST') {
      const workflow = readAgentJob(dir, id)
      if (!workflow) return json(404, { error: `No workflow ${id}.` })
      const version = getVersion({ agent: agentName, workflowId: id, kind: 'workflow' }, restoreNumber)
      if (!version) return json(404, { error: `No version ${restoreNumber} of ${id}.` })
      const basedOn = await noteAgentVersionSnapshot(agentName, id)
      const fields = versionFields(workflow, version)
      const fieldsSame = !agentDraftChanges({ workflow, delivery: undefined, triggers: [] }, { workflow: withAgentDraft(workflow, fields), delivery: undefined, triggers: [] }).length
      // The same as the published workflow: nothing to restore, and a
      // draft someone has open stays as it is (it isn't emptied).
      if (fieldsSame) return json(200, { ...(await agentDraftView(agentName, workflow)), changes: [] })
      // Its tools' permissions (the agent's, shared by its other
      // workflows) and its triggers (live webhooks and schedules) stay as
      // they are.
      changeAgentDraft(projectDir(), agentName, id, { by: changedBy(req), ...(basedOn ? { basedOn } : {}) }, ({ fields: _f, restoredFrom: _r, ...d }) => ({
        ...d,
        ...(fieldsSame ? {} : { fields, restoredFrom: restoreNumber }),
      }))
      return json(200, await agentDraftView(agentName, readAgentJob(dir, id)!))
    }
    if (id && !action && req.method === 'DELETE') {
      const { cancelled } = await forgetWorkflow(agentName, dir, id)
      return json(200, { cancelledSchedules: cancelled, workflows: await listAgentWorkflows(agentName, dir) })
    }
    return json(404, { error: 'not found' })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return json(err instanceof WorkflowError || err instanceof AgentParamsError ? 400 : 500, { error: message })
  }
}

async function handleCreateAgent(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readJsonBody(req)
  const isDailyOpsPreset = body.preset === 'daily-ops'
  if (!isDailyOpsPreset && (typeof body.name !== 'string' || !body.name)) {
    res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'name is required' }))
    return
  }
  const parsedOptions = parseAgentTemplateOptions(body)
  if (!parsedOptions.ok) {
    res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: parsedOptions.error }))
    return
  }

  let indexPath: string
  let workflows: string[] | undefined
  try {
    if (isDailyOpsPreset) {
      const model = parsedOptions.value.model ?? (pickAgentModel(interviewAgents()) as AgentTemplateOptions['model'] | undefined)
      const created = scaffoldDailyOpsAgent(projectDir(), model ? { model } : {})
      indexPath = created.indexPath
      workflows = created.workflows
    } else {
      indexPath = await scaffoldAgent(projectDir(), body.name as string, parsedOptions.value)
    }
  } catch (err) {
    const status = err instanceof AgentNameError || err instanceof AgentModelError ? 400 : err instanceof AgentExistsError ? 409 : 500
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }))
    return
  }

  try {
    const mod = await loadAgentModule(indexPath, indexPath)
    if (typeof body.space === 'string' && normalizeSpaceId(body.space) !== DEFAULT_SPACE_ID) {
      try {
        setAgentSpace(mod.config.name, body.space)
      } catch {
        // Invalid space falls back to default
      }
    }
    registerAgent(mod)
    reportAgentNames()
  } catch (err) {
    res
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ path: indexPath, registered: false, error: err instanceof Error ? err.message : String(err), ...(workflows ? { workflows } : {}) }))
    return
  }

  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ path: indexPath, registered: true, ...(workflows ? { workflows } : {}) }))
}

// Backs the Overview tab's Identity / Model / Limits & budgets edit
// forms — any subset of systemPrompt, model, maxTurns, contextBudgetTokens,
// skillIndexBudgetTokens can be sent independently (see
// parseAgentTemplateOptions/parseAgentLimitsFields), every other field
// stays untouched both on disk and live. Persists via
// agent-file-admin.ts's editAgentFile (see its own doc comment for why
// this is a surgical AST edit, not a full file regeneration), then
// applies the exact same resolved values to *this* running process via
// core/agent-registry.ts's updateAgent — a model change also needs a fresh
// createModelCall (see synthesizeCreateModelCall's own doc comment for
// why that's regenerable on its own, unlike the rest of an already-
// imported module). No restart needed, same as every other admin edit
// in this app.
// model.maxTokens/model.reasoningEffort are edit-only — scaffoldAgent has
// no use for either at creation time, so they're parsed here rather than
// widening parseAgentTemplateOptions/AgentTemplateOptions (shared with
// agent creation) for something only this route needs. Only ever called
// after parseAgentTemplateOptions already validated provider/model, so
// there's nothing to re-validate here beyond these two fields themselves.
function parseEditModelExtras(
  body: Record<string, unknown>,
  model: AgentEditableFields['model'],
): { ok: true; value: AgentEditableFields['model'] } | { ok: false; error: string } {
  if (!model || typeof body.model !== 'object' || body.model === null) return { ok: true, value: model }
  const rawModel = body.model as Record<string, unknown>
  if (rawModel.maxTokens !== undefined && rawModel.maxTokens !== null) {
    if (typeof rawModel.maxTokens !== 'number' || !Number.isInteger(rawModel.maxTokens) || rawModel.maxTokens < 1) {
      return { ok: false, error: 'model.maxTokens must be a positive integer' }
    }
    model.maxTokens = rawModel.maxTokens
  }
  if (rawModel.reasoningEffort !== undefined && rawModel.reasoningEffort !== null) {
    if (typeof rawModel.reasoningEffort !== 'string') {
      return { ok: false, error: 'model.reasoningEffort must be a string' }
    }
    model.reasoningEffort = rawModel.reasoningEffort
  }
  // fallbacks: [{ provider, model }], or null / [] for none.
  if (rawModel.fallbacks !== undefined) {
    if (rawModel.fallbacks === null) model.fallbacks = null
    else if (!Array.isArray(rawModel.fallbacks) || rawModel.fallbacks.some((f) => !f || typeof f !== 'object' || typeof (f as { provider?: unknown }).provider !== 'string' || ((f as { model?: unknown }).model !== undefined && typeof (f as { model?: unknown }).model !== 'string'))) {
      return { ok: false, error: 'model.fallbacks must be a list of { provider, model }, or null' }
    } else model.fallbacks = (rawModel.fallbacks as Array<{ provider: string; model?: string }>).map((f) => ({ provider: f.provider as NonNullable<AgentEditableFields['model']>['provider'], ...(f.model ? { model: f.model } : {}) }))
  }
  return { ok: true, value: model }
}

// DELETE /agents/:name {confirm: "<name>"} — the Advanced tab's Delete
// agent. The name must be sent back as `confirm`, so a stray request
// can't delete one. See workflow-admin.ts's forgetAgent for what goes.
async function handleDeleteAgent(req: IncomingMessage, res: ServerResponse, agentName: string): Promise<void> {
  const json = (status: number, body: unknown): void => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
  }
  if (!getEntry(agentName)) return json(404, { error: `unknown agent '${agentName}'` })
  if (!secretsProtected) return json(403, { error: 'Deleting an agent needs LOOPENGINE_ADMIN_AUTH set first.' })
  const body = await readJsonBody(req)
  if (body.confirm !== agentName) return json(400, { error: `Type the agent's name, ${agentName}, to delete it.` })
  try {
    const forgotten = await forgetAgent(agentName, agentDir(agentName))
    try {
      setAgentSpace(agentName, DEFAULT_SPACE_ID)
    } catch {}
    unregisterAgent(agentName)
    reportAgentNames()
    return json(200, { deleted: agentName, ...forgotten })
  } catch (err) {
    return json(err instanceof WorkflowError ? 400 : 500, { error: err instanceof Error ? err.message : String(err) })
  }
}

async function handleEditAgent(req: IncomingMessage, res: ServerResponse, agentName: string): Promise<void> {
  if (!getEntry(agentName)) {
    res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: `unknown agent '${agentName}'` }))
    return
  }
  const body = await readJsonBody(req)
  const parsedOptions = parseAgentTemplateOptions(body)
  if (!parsedOptions.ok) {
    res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: parsedOptions.error }))
    return
  }
  const parsedModelExtras = parseEditModelExtras(body, parsedOptions.value.model)
  if (!parsedModelExtras.ok) {
    res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: parsedModelExtras.error }))
    return
  }
  const parsedLimits = parseAgentLimitsFields(body)
  if (!parsedLimits.ok) {
    res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: parsedLimits.error }))
    return
  }
  const editFields: AgentEditableFields = { ...parsedOptions.value, model: parsedModelExtras.value, ...parsedLimits.value }
  if (Object.keys(editFields).length === 0) {
    res
      .writeHead(400, { 'content-type': 'application/json' })
      .end(JSON.stringify({ error: 'displayName, systemPrompt, model, maxTurns, contextBudgetTokens, or skillIndexBudgetTokens is required' }))
    return
  }

  let result: AgentEditResult
  try {
    result = editAgentFile(agentName, editFields)
  } catch (err) {
    const status =
      err instanceof AgentEditNotSupportedError || err instanceof AgentModelError ? 400 : err instanceof AgentFileNotFoundError ? 404 : 500
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }))
    return
  }

  const configPatch: Partial<AgentConfig> = {}
  if (result.systemPrompt !== undefined) configPatch.systemPrompt = result.systemPrompt
  if (result.displayName !== undefined) configPatch.displayName = result.displayName || undefined
  if (result.maxTurns !== undefined) configPatch.maxTurns = result.maxTurns
  if (result.contextBudgetTokens !== undefined) configPatch.contextBudgetTokens = result.contextBudgetTokens
  if (result.skillIndexBudgetTokens !== undefined) configPatch.skillIndexBudgetTokens = result.skillIndexBudgetTokens
  let createModelCall: RegistryEntry['createModelCall'] | undefined
  if (result.model) {
    // editAgentFile's own AgentEditResult.model is one flat shape across
    // every provider (see that file's own REASONING_PROVIDERS check) —
    // AgentModelConfig is a discriminated union instead, so
    // reasoningEffort only type-checks on the 'openai' and 'anthropic'
    // branches.
    // reasoningEffort itself is narrowed no further than `string` at this
    // boundary (same as `model` — an arbitrary provider-defined name, not
    // an enum this layer validates); an invalid value surfaces as a clear
    // rejection from the provider's own API, same as an invalid model name
    // already does.
    const m = result.model
    const reasoningEffort = m.reasoningEffort as Extract<AgentModelConfig, { provider: 'openai' }>['reasoningEffort']
    // What the form doesn't edit (time limit, retries, fallbacks it left
    // alone) carries over from the running config, as the file keeps it.
    const prev = getEntry(agentName)?.config.model
    const kept = {
      ...(prev?.timeoutMs ? { timeoutMs: prev.timeoutMs } : {}),
      ...(prev?.maxRetries !== undefined ? { maxRetries: prev.maxRetries } : {}),
      ...((m.fallbacks ?? prev?.fallbacks)?.length ? { fallbacks: (m.fallbacks ?? prev!.fallbacks)! as AgentModelConfig['fallbacks'] } : {}),
    }
    const modelConfig: AgentModelConfig =
      m.provider === 'openai' || m.provider === 'anthropic'
        ? { provider: m.provider, model: m.model, maxTokens: m.maxTokens, reasoningEffort, ...kept }
        : { provider: m.provider, model: m.model, maxTokens: m.maxTokens, ...kept }
    configPatch.model = modelConfig
    createModelCall = await synthesizeCreateModelCall(modelConfig)
  }
  updateAgent(agentName, { config: configPatch, createModelCall })
  if (result.systemPrompt !== undefined || result.displayName !== undefined) {
    const live = getEntry(agentName)?.config
    if (live) {
      const synced = syncMainJobFromAgent(agentName, { displayName: live.displayName, systemPrompt: live.systemPrompt })
      if (synced) await noteAgentVersionSnapshot(agentName, synced.id, { by: changedBy(req), reason: 'Edited agent instructions' }).catch(() => undefined)
    }
  }

  // Same "compute before writeHead" reasoning as the GET .../config
  // route above — describeAgent can throw (a broken tools/index.ts
  // import), and chaining it straight into .end()'s argument would send
  // a 200 status before finding that out.
  let described: Record<string, unknown>
  try {
    described = await describeAgent(getEntry(agentName)!)
  } catch (err) {
    res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }))
    return
  }
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(described))
}

// ---- Scheduled tasks (core/scheduler.ts). A task fires through the same
// path as a plain POST /agents/:name/messages: the session is kept, an
// "ask" goes to the agent's notifier (or the default webhook) as a
// durable approval, and with no notifier at all it's denied rather than
// left waiting on nobody — a scheduled run has no one live in it. ----

const NO_HUMAN_ANSWER = 'No human is available to answer — this is an unattended run. Use your own best judgement and proceed without waiting for a response.'

// The agent's config and model call for a run: a workflow with its own
// model (its contract) runs on that one, the agent's other settings kept.
// For an `index.ts`-backed primary job (`main`), also apply its resolved
// instructions as `config.systemPrompt` so unpublished Self-Improve drafts
// and on-disk `index.ts` edits run with the exact prompt under test.
async function runModel(agent: string, workflowId?: string, workflow?: AgentJob): Promise<{ config: AgentConfig; modelCall: ModelCall }> {
  const entry = getEntry(agent)
  if (!entry) throw new Error(`no agent named "${agent}" in this project`)
  // `workflow`: one as given (a draft's), instead of the saved one.
  const resolved = workflow ?? (workflowId ? readAgentJob(agentDir(agent), workflowId) : undefined)
  const baseConfig: AgentConfig =
    resolved?.promptBacked && resolved.instructions.trim() && resolved.instructions.trim() !== entry.config.systemPrompt.trim()
      ? { ...entry.config, systemPrompt: resolved.instructions }
      : entry.config
  const own = resolved?.model
  if (!own || (own.provider === baseConfig.model?.provider && own.model === baseConfig.model?.model)) return { config: baseConfig, modelCall: entry.createModelCall() }
  const { reasoningEffort: _effort, ...base } = (baseConfig.model ?? {}) as AgentModelConfig & { reasoningEffort?: unknown }
  const model = { ...base, provider: own.provider, model: own.model } as AgentModelConfig
  return { config: { ...baseConfig, model }, modelCall: (await synthesizeCreateModelCall(model))() }
}

/** "provider model", for evidence. */
function modelLabelOf(config: AgentConfig): string {
  return [config.model?.provider, config.model?.model].filter(Boolean).join(' ')
}

// A workflow run's first message: its inputs, its instructions, the
// workspace's policies and its result format.
async function composeAgentMessage(_agent: string, workflow: AgentJob, params: Record<string, string>): Promise<string> {
  return agentRunMessage(workflow, params, { policies: readWorkspacePolicies(process.cwd()) })
}

// One unattended agent turn: a scheduled task firing, or a workflow run
// started by hand or by an app (core/workflow-runs.ts), on the workflow's
// own model when it has one.
async function executeUnattendedRun(agent: string, message: string, rawSessionId: string, options: { workflowId?: string; decisionsTo?: RunDecisionsTo; test?: boolean; customerId?: string } = {}): Promise<{ kind: 'done'; text: string } | { kind: 'pending'; pendingIds: string[] }> {
  const entry = getEntry(agent)
  if (!entry) throw new Error(`no agent named "${agent}" in this project`)
  const { config, modelCall } = await runModel(agent, options.workflowId)
  const onlyTools = options.workflowId ? await agentRunTools(agent, readAgentJob(agentDir(agent), options.workflowId)) : undefined
  const tenant = 'default'
  const environment = process.env.LOOPENGINE_ENV ?? 'production'
  const outcome = await sessions.withSession(`${tenant}:${environment}:${agent}:${rawSessionId}`, async (history) => {
    // Nobody is in its chat: how to ask for a decision goes with it.
    const result = await runAgent(config, modelCall, `${message}\n\n${UNATTENDED_NOTE}`, history, {
      tenant,
      sessionId: rawSessionId,
      channel: 'http',
      unattended: true,
      ...(options.customerId ? { customerId: options.customerId } : {}),
      // Its instructions are in the message: not offered again as a skill.
      ...(options.workflowId ? { runningSkill: options.workflowId } : {}),
      ...(onlyTools ? { onlyTools } : {}),
      // A test run: what changes something asks first.
      ...(options.test ? { askBeforeChanges: true } : {}),
      // Decisions for a callback, Inbox-only, or test run wait here and
      // never consult the agent's messaging app (callerDecides suppresses
      // AgentConfig.httpNotifier).
      ...(options.decisionsTo === 'callback' || options.decisionsTo === 'inbox'
        ? { approver: idOnlyApprover, questionHandler: idOnlyQuestions, callerDecides: true }
        : { approver: defaultHttpWebhookNotifier ?? idOnlyApprover, questionHandler: defaultHttpWebhookNotifier ?? idOnlyQuestions }),
    })
    if (result.pending) await createCheckpointFromPending(agent, tenant, rawSessionId, result.pending, options.customerId)
    return { newMessages: result.newMessages, result: { text: result.text, stopReason: result.stopReason, pendingIds: result.pending?.outstanding.map((o) => o.pendingId) } }
  })
  if (outcome.pendingIds?.length) return { kind: 'pending', pendingIds: outcome.pendingIds }
  // run-agent's "you denied" wording is for someone live in a chat; in an
  // unattended run nobody denied anything, so say what actually happened.
  if (outcome.stopReason === 'denied') {
    const tools = /denied: (.+?)\. Send/.exec(outcome.text)?.[1] ?? 'a tool call'
    throw new Error(`Not allowed: ${tools}. A permission rule denies it; change it in the Permissions tab to let it ask instead.`)
  }
  // Stopped on a call that kept failing the same way: the run failed,
  // its "Stopped: …" isn't a result to post or chain on.
  if (outcome.stopReason === 'repeated_error') throw new Error(outcome.text.replace(/^Stopped: /, ''))
  // Over a spend cap: the run failed, and says why.
  if (outcome.stopReason === 'spend_cap') throw new Error(outcome.text.replace(/^Stopped: /, ''))
  return { kind: 'done', text: outcome.text }
}

// A run started with "result_to_chat" or "callback_url" reports when it
// ends (and, to its callback, when it stops for a decision): its result
// to the agent's messaging app, and its record to the URL. A run whose
// decisions go to its callback also reports there when it starts, and a
// run with a chat notice posts it to the messaging app when it starts.
// A job's chain (web/goals-admin.ts): when a workflow run finishes, start
// the runs its jobs' chains say follow it, each on its own agent with its
// inputs filled in. One that can't start (a missing input, the same run
// already under way) is logged and skipped.
async function startChainedRuns(run: AgentRun): Promise<void> {
  let next: ReturnType<typeof chainedRuns> = []
  try {
    next = chainedRuns(goalsDeps, run)
  } catch (err) {
    console.error('[loopengine] reading job chains failed:', err)
    return
  }
  for (const c of next) {
    try {
      if (!getEntry(c.agent)) throw new Error(`no agent ${c.agent}`)
      const prepared = await prepareWorkflowRun(c.agent, agentDir(c.agent), c.workflowId, c.params, (w, p) => composeAgentMessage(c.agent, w, p))
      await agentRunner.start({ agent: c.agent, workflow_id: c.workflowId, params: prepared.params, source: 'chain', message: prepared.message, job: { goal: c.goal, job: c.job }, chained_from: run.run_id, chain_depth: c.depth, ...runDelivery(c.agent, c.workflowId, prepared.params) })
    } catch (err) {
      console.error(`[loopengine] chained run ${c.agent}/${c.workflowId} after ${run.agent}/${run.workflow_id} didn't start:`, err instanceof Error ? err.message : err)
    }
  }
}

// A run's feedback link for where it's sent (slack, email, webhook...),
// against the workspace's public address, or undefined with none known.
function feedbackLinkFor(run: AgentRun, source: string, config?: AgentConfig): string | undefined {
  const saved = config ? (connectionPublicUrl(config, 'slack') || connectionPublicUrl(config, 'telegram')) : undefined
  const base = publicBaseUrl(saved)
  return base ? `${base}${feedbackPath(run.agent, run.run_id, source)}` : undefined
}

// GET /feedback/<token>: the page to give feedback (?v=good|bad picks the
// verdict); POST: the feedback, as JSON or a form. Source from the token.
async function handleFeedbackLink(req: IncomingMessage, res: ServerResponse, token: string): Promise<void> {
  const html = (status: number, body: string): void => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(body) }
  const json = (status: number, body: unknown): void => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body)) }
  const wantsJson = req.method === 'POST' && String(req.headers['content-type'] ?? '').includes('application/json')
  const link = verifyFeedbackToken(token)
  const run = link && getEntry(link.agent) ? await getAgentRun(link.agent, link.runId) : undefined
  if (!link || !run) return wantsJson ? json(404, { error: 'This feedback link has expired or is not valid.' }) : html(404, feedbackPageHtml({ state: 'invalid' }))
  const title = readAgentJob(agentDir(run.agent), run.workflow_id)?.title ?? run.workflow_id
  if (req.method === 'GET') {
    const v = new URL(req.url ?? '/', 'http://localhost').searchParams.get('v')
    return html(200, feedbackPageHtml({ state: 'ask', title, result: run.result ?? '', verdict: v === 'good' || v === 'bad' ? v : undefined, given: run.feedback }))
  }
  let body: Record<string, unknown>
  if (wantsJson) body = await readJsonBody(req)
  else {
    const raw = await readRawBody(req)
    body = Object.fromEntries(new URLSearchParams(raw))
    if (typeof body.final === 'string' && body.final === (run.result ?? '')) delete body.final
  }
  const source = feedbackSourceOf(link.source) ?? 'link'
  const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : undefined
  try {
    const feedback = runFeedbackFrom(run, body, { source, by: name ? `${name} (via ${source} link)` : `someone with the ${source} link` })
    await getAgentRunStore().update(run.run_id, (r) => r && { ...r, feedback })
    agentRunner.recordFeedback(run, feedback)
    return wantsJson ? json(200, { feedback }) : html(200, feedbackPageHtml({ state: 'thanks', title }))
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return wantsJson ? json(400, { error: message }) : html(400, feedbackPageHtml({ state: 'ask', title, result: run.result ?? '', error: message }))
  }
}

async function reportAgentRun(run: AgentRun): Promise<void> {
  if (run.status === 'running') {
    const entry = getEntry(run.agent)
    if (run.chat_notice && entry) announceToChat(entry.config, run.chat_notice)
    if (run.callback_url && appGets(run, 'started')) await deliverRunCallback(run, 'run.started')
    return
  }
  const event: RunCallbackEvent | undefined = run.status === 'done' ? 'run.done' : run.status === 'error' ? 'run.failed' : run.status === 'awaiting_approval' ? 'run.awaiting_approval' : undefined
  if (!event) return
  // A Self-Improve version that got worse is reported at once.
  if (run.workflow_id && (run.status === 'done' || run.status === 'error')) void checkAgentImprovementWatch(run.agent, run.workflow_id).catch(() => {})
  if (run.status === 'done') void startChainedRuns(run)
  // A workflow's run (not a conversation's) leaves a note in the shared context,
  // inheriting sensitivity from the agent (skipped when Context is Off).
  const entry = getEntry(run.agent)
  if ((run.status === 'done' || run.status === 'error') && run.source !== 'message') {
    const runPath = run.workflow_id && run.run_id ? `/workflows/${encodeURIComponent(run.agent)}/${encodeURIComponent(run.workflow_id)}?wtab=activity&run=${encodeURIComponent(run.run_id)}` : undefined
    const base = entry ? publicBaseUrl(connectionPublicUrl(entry.config, 'slack') || connectionPublicUrl(entry.config, 'telegram')) : undefined
    const fullLink = runPath && base ? `${base}${runPath}` : undefined
    const link = fullLink && fullLink.length <= 500 ? fullLink : runPath
    noteRunFinished({ agent: run.agent, name: run.workflow_id || 'job', ok: run.status === 'done', result: run.result, error: run.error, link, codeContext: entry?.config.context })
  }
  // For a host's run observer (core/run-events.ts); a failed run isn't reported.
  if (run.status !== 'error') reportRun({ agent: run.agent, source: 'workflow', id: run.run_id, via: run.source, usedTool: true })
  if ((run.result_to_chat ?? run.notify) && entry && event !== 'run.awaiting_approval') {
    const text = run.status === 'done' ? `AgentJob ${run.workflow_id} for ${run.agent} ran:\n${run.result ?? ''}` : `AgentJob ${run.workflow_id} for ${run.agent} failed: ${run.error ?? 'unknown error'}`
    // A finished result asks how it did: links in each app's message, and
    // the link in a webhook's payload.
    const feedback = run.status === 'done' ? (channel: string) => feedbackLinkFor(run, channel, entry.config) : undefined
    announceToNotifier(entry.config, text, { runId: run.run_id, workflowId: run.workflow_id, status: run.status, result: run.result ?? null, error: run.error ?? null }, defaultWebhook, feedback)
  }
  if (run.callback_url && appGets(run, event === 'run.awaiting_approval' ? 'decisions' : 'finished')) await deliverRunCallback(run, event)
}

// Telling people when a workflow has enough feedback to improve
// (web/workflow-nudge.ts): after feedback, a decision or an answer on one
// of its runs, once it's ready, a nudge to the Inbox, the messaging app and
// the apps that run it. Each workflow's latest nudge is kept in the audit
// database's meta, under NUDGES.
const NUDGES = 'improve_nudges'
// When each model with a key was first seen (web/workflow-model-trial.ts).
const SEEN_MODELS = 'models_seen'
const nudging = new Set<string>()

function readNudges(): AgentNudgeBook {
  try {
    return JSON.parse(readMeta(NUDGES) ?? '{}') as AgentNudgeBook
  } catch {
    return {}
  }
}

function saveNudge(agent: string, workflowId: string, record: AgentNudgeRecord): void {
  writeMeta(NUDGES, JSON.stringify({ ...readNudges(), [agentNudgeKey(agent, workflowId)]: record }))
}

const currentVersion = (agent: string, workflowId: string) => listVersions({ agent, workflowId, kind: 'workflow' })[0]

/** A workflow's feedback over the last 30 days, and its readiness since its current version. */
async function agentFeedbackOf(agent: string, workflowId: string, days = 30) {
  const current = currentVersion(agent, workflowId)
  const runs = await agentRunsSince(agent, workflowId, new Date(Date.now() - days * 86_400_000).toISOString())
  return { current, runs, summary: agentFeedbackSummary(runs, days, current ? { at: current.at, number: current.number } : undefined) }
}

/** The Feedback tab of a workflow, as a link people can open. */
function feedbackTabUrl(agent: string, workflowId: string, config?: AgentConfig, tab = 'feedback'): string | undefined {
  const base = publicBaseUrl(config ? (connectionPublicUrl(config, 'slack') || connectionPublicUrl(config, 'telegram')) : undefined)
  return base ? `${base}/workflows/${encodeURIComponent(agent)}/${encodeURIComponent(workflowId)}?wtab=${tab}` : undefined
}

async function checkAgentImproveNudge(agent: string, workflowId: string): Promise<void> {
  const key = agentNudgeKey(agent, workflowId)
  const entry = getEntry(agent)
  const workflow = entry && workflowId ? readAgentJob(agentDir(agent), workflowId) : undefined
  // Without the audit database there are no versions, and nowhere to
  // remember a nudge was sent.
  if (!entry || !workflow || !auditDb() || nudging.has(key)) return
  const channels = agentAutoImproveChannels(workflow)
  // Auto-improve off: nothing is drafted on its own (Suggest improvements
  // still works). Nobody to tell and nothing to publish: nothing to do.
  if (!channels.autoImprove) return
  if (!channels.inbox && !channels.chat && !channels.app && !channels.autoPublish) return
  nudging.add(key)
  try {
    const { current, runs, summary } = await agentFeedbackOf(agent, workflowId)
    const readiness = summary.readiness
    if (!shouldNudgeAgent(readiness, readNudges()[key], current?.number, Date.now(), channels.cadence === 'weekly' ? WEEK : undefined)) return
    // Worth improving: prepare a tested draft, and tell people how it did.
    // A person's draft open: try again on later feedback, once it's gone.
    const prepared = await prepareImproveDraft(agent, workflowId)
    if (!prepared) return
    const attempt = { ...(current ? { version: current.number } : {}), sentAt: new Date().toISOString(), signals: readiness.strong + readiness.weak, prepared }
    // Nothing to change, or it couldn't be made: nobody is told, and it
    // isn't tried again until more feedback comes in or a new version.
    if (prepared.state === 'no_change' || prepared.state === 'error') {
      saveNudge(agent, workflowId, { ...attempt, open: false, summary: prepared.state === 'no_change' ? 'The feedback didn\'t call for a change.' : 'A draft couldn\'t be prepared.', sentTo: [] })
      return
    }
    // Opted in, and it passes every check: published without a person.
    if (channels.autoPublish) {
      const published = await autoPublish(agent, workflowId, prepared)
      if (published) {
        const url = feedbackTabUrl(agent, workflowId, entry.config, 'activity')
        const text = autoPublishedText(workflow.title, published, prepared)
        if (channels.chat) announceToChat(entry.config, `${text}${url ? `\n[Review](${url})` : ''}`)
        if (channels.app) {
          const payload = { ...agentNudgePayload({ agent, workflowId, title: workflow.title, version: current?.number, readiness, reviewUrl: url }), draft: prepared, published: published.version }
          void Promise.all([...new Set(workflow.delivery?.callback_url ? [workflow.delivery.callback_url] : [])].map((u) => deliverCallback(u, 'workflow.ready_to_improve', payload).catch(() => {})))
          announceToWebhooks(entry.config, 'workflow_ready_to_improve', payload, defaultWebhook)
        }
        // Nothing waits on a person: on record, not in the Inbox.
        saveNudge(agent, workflowId, { ...attempt, version: published.version, open: false, summary: text, sentTo: channels.chat ? ['chat'] : [] })
        return
      }
    }
    const tested = prepared.state === 'passed' || prepared.state === 'failed'
    const reviewUrl = feedbackTabUrl(agent, workflowId, entry.config, tested ? 'evaluation' : 'feedback')
    const message = preparedAgentDraftText({ title: workflow.title, version: current?.number, prepared, reviewUrl })
    const sentTo: AgentNudgeRecord['sentTo'] = []
    if (channels.inbox) sentTo.push('inbox')
    if (channels.chat && announceToChat(entry.config, message.text)) sentTo.push('chat')
    if (channels.app) {
      const payload = { ...agentNudgePayload({ agent, workflowId, title: workflow.title, version: current?.number, readiness, reviewUrl }), draft: prepared }
      // The addresses its runs since the version sent their updates to, and the workflow's own.
      const urls = new Set([...runs.filter((r) => r.callback_url && (!current || r.started_at > current.at)).map((r) => r.callback_url!), ...(workflow.delivery?.callback_url ? [workflow.delivery.callback_url] : [])])
      for (const url of urls) void deliverCallback(url, 'workflow.ready_to_improve', payload).catch(() => {})
      const hooked = announceToWebhooks(entry.config, 'workflow_ready_to_improve', payload, defaultWebhook)
      if (urls.size || hooked) sentTo.push('app')
    }
    saveNudge(agent, workflowId, { ...attempt, open: channels.inbox, summary: message.summary, sentTo })
  } finally {
    nudging.delete(key)
  }
}

// Changes to a workflow's prompt suggested from what people said about
// its published version's runs (web/workflow-feedback.ts), with the runs to
// save as eval cases with it. Feedback on an older version's runs is left
// out: it may be about what that version already fixes. Results marked
// good from the last 90 days still say what to keep. Throws EvidenceError
// when there's nothing to learn from.
// `fromPublished`: start from the published workflow, whatever draft is
// open (Self-Improve's background job); else from the draft, when there is
// one, told apart from the published prompt the feedback is about.
async function suggestFromFeedback(agentName: string, id: string, answers: { question: string; answer: string }[] = [], fromPublished = false) {
  const dir = agentDir(agentName)
  const workflow = readAgentJob(dir, id)
  if (!workflow) throw new EvidenceError(`No workflow ${id}.`)
  const draft = fromPublished ? undefined : readAgentDraft(projectDir(), agentName, id)
  const current = withAgentDraft(workflow, draft?.fields)
  const published = currentVersion(agentName, id)
  const version = published ? { at: published.at, number: published.number } : undefined
  const runs = await agentRunsSince(agentName, id, new Date(Date.now() - 90 * 86_400_000).toISOString())
  const summary = agentFeedbackSummary(runs, 90, version)
  const ofCurrent = new Set(runs.filter((r) => isRunOfAgentVersion(r, version)).map((r) => r.run_id))
  const learn = summary.items.filter((i) => ofCurrent.has(i.runId))
  if (!learn.some(isActionableAgentFeedback) && summary.items.some(isActionableAgentFeedback)) {
    const whose = published ? `v${published.number}'s` : "this version's"
    throw new EvidenceError(`There's no feedback on ${whose} runs to learn from yet. Feedback on older versions isn't used, as this version may already fix it.`)
  }
  const config = getEntry(agentName)!.config
  const model = await evalJudge(config, undefined, IMPROVE_MAX_TOKENS)
  // The tools its runs are offered, from the agent's full list: the others
  // it could be offered too, and those it could stop being (not those its
  // instructions name), each with what it does.
  const catalog = await agentToolPermissions(agentName)
  const names = catalog.map((t) => t.name)
  const offered = resolveAgentToolNames(current, names) ?? names
  const suggestion = await suggestAgentImprovements(model.call, {
    title: current.title,
    instructions: current.instructions,
    ...(current.output ? { output: current.output } : {}),
    tools: offered,
    described: Object.fromEntries(catalog.map((t) => [t.name, t.description])),
    available: catalog.filter((t) => !offered.includes(t.name)).map((t) => ({ name: t.name, description: t.description, group: t.group })),
    usedApps: [...new Set(catalog.filter((t) => offered.includes(t.name)).map((t) => t.group))],
    removable: offered.filter((t) => !namesTool(current.instructions, t)),
    items: learn,
    keep: summary.items,
    ...(answers.length ? { answers } : {}),
    // The feedback is on the published prompt's runs; a draft that changes it is the one to improve.
    ...(current.instructions !== workflow.instructions ? { published: workflow.instructions } : {}),
  })
  // Room for its runs: free places, and Self-Improve's cases that can make room.
  const evals = readAgentEvals(dir, id)
  return { suggestion, evalCases: agentEvalCasesFromSuggestion(suggestion, evals.cases, MAX_CASES + rotatableAgentCases(evals).length), model: model.label, current, draft, workflow, version: published?.number, toolList: suggestedAgentToolList(current.allowedTools, suggestion, names) }
}

// A saved version as the editor's fields: its inputs, model, instructions,
// result format and output schema (from when those were recorded).
function versionFields(workflow: AgentJob, version: Version): AgentJobFields {
  const saved = agentSnapshotFromContent(version.content)
  return {
    instructions: saved.instructions,
    parameters: (saved.parameters as AgentJob['parameters'] | undefined) ?? workflow.parameters,
    output: saved.output ?? null,
    ...(saved.title !== undefined ? { model: saved.model ?? null } : {}),
    // A version from before output schemas were recorded leaves it be.
    ...(version.content.includes('\n## Output schema\n') ? { outputSchema: saved.outputSchema ?? null } : {}),
    // Its tool list; one with none offered every tool.
    ...(version.content.includes('\n## Tools\n') ? { allowedTools: saved.allowedTools ?? null } : {}),
  }
}

/** Puts a Self-Improve version that got worse back to the one before, live
 * at once: the version before's fields are published as the next version.
 * A draft someone is working on stays as it is, and a workflow that
 * requires a passing evaluation doesn't stop it: it was live before. Only
 * while the watched version is still the published one. */
async function rollBack(agent: string, id: string, by: string): Promise<{ version?: number; to: number }> {
  const dir = agentDir(agent)
  const workflow = readAgentJob(dir, id)
  const watch = readWatches()[agentNudgeKey(agent, id)]
  if (!workflow || !watch) throw new WorkflowError('There is no Self-Improve version to roll back.')
  if (currentVersion(agent, id)?.number !== watch.version) throw new WorkflowError(`v${watch.version} isn't the published version any more, so there's nothing to roll back.`)
  const before = getVersion({ agent, workflowId: id, kind: 'workflow' }, watch.previousVersion)
  if (!before) throw new WorkflowError(`No version ${watch.previousVersion} of ${id}.`)
  const outcome = await improvementOf(agent, id)
  // A draft someone is working on stays as it is.
  await publishAgentDraft(agent, workflow, { fields: versionFields(workflow, before), restoredFrom: watch.previousVersion, savedAt: new Date().toISOString(), savedBy: by }, true)
  const version = await noteAgentVersionSnapshot(agent, id, { by, reason: `Restored version ${watch.previousVersion}${outcome?.status === 'regressed' ? `: ${outcome.text}` : ''}` })
  saveWatch(agent, id, { ...watch, dismissed: true })
  return { ...(version ? { version } : {}), to: watch.previousVersion }
}

// GET /rollback/<token>: what got worse, and a button; POST: roll back.
async function handleRollbackLink(req: IncomingMessage, res: ServerResponse, token: string): Promise<void> {
  const html = (status: number, body: string): void => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(body) }
  const link = verifyRollbackToken(token)
  const workflow = link && getEntry(link.agent) ? readAgentJob(agentDir(link.agent), link.workflowId) : undefined
  if (!link || !workflow) return html(404, rollbackPageHtml({ state: 'invalid' }))
  if (currentVersion(link.agent, link.workflowId)?.number !== link.from) return html(409, rollbackPageHtml({ state: 'gone', title: workflow.title, message: `v${link.from} isn't the published version any more, so there's nothing to roll back.` }))
  if (req.method === 'POST') {
    try {
      const done = await rollBack(link.agent, link.workflowId, 'someone with the rollback link')
      return html(200, rollbackPageHtml({ state: 'done', title: workflow.title, to: done.to, ...(done.version ? { version: done.version } : {}) }))
    } catch (err) {
      return html(409, rollbackPageHtml({ state: 'gone', title: workflow.title, message: err instanceof Error ? err.message : String(err) }))
    }
  }
  const outcome = await improvementOf(link.agent, link.workflowId)
  return html(200, rollbackPageHtml({ state: 'ask', title: workflow.title, from: link.from, to: link.to, ...(outcome?.status === 'regressed' ? { why: outcome.text } : {}) }))
}

/** Publishes the prepared draft without a person, when autoPublishableAgentDraft;
 * watched as a Self-Improve version that rolls back on its own if it gets
 * worse. Undefined when it isn't published (then a person reviews it). */
async function autoPublish(agent: string, id: string, prepared: PreparedAgentDraft): Promise<{ version: number; previous: number } | undefined> {
  const dir = agentDir(agent)
  const workflow = readAgentJob(dir, id)
  const draft = readAgentDraft(projectDir(), agent, id)
  if (!workflow || !draft || draft.savedBy !== SELF_IMPROVE || draft.messages || draft.schedules || draft.webhooks) return undefined
  const { changes } = await agentDraftStates(agent, workflow, draft)
  const why = autoPublishableAgentDraft(prepared, changes.map((c) => c.field))
  if (why) { console.log(`[loopengine] ${agent}/${id}: not published on its own, as ${why}`); return undefined }
  const evaluation = draftAgentEvalStatus(readAgentEvals(dir, id), draft.savedAt)
  if (evaluation.state !== 'passed') return undefined
  const previous = await noteAgentVersionSnapshot(agent, id)
  const focus = agentImprovementFocus((await agentFeedbackOf(agent, id)).summary.readiness.signals)
  await publishAgentDraft(agent, workflow, draft)
  const version = await noteAgentVersionSnapshot(agent, id, { by: SELF_IMPROVE, reason: `Self-Improve, auto-published: ${prepared.changes.join('; ') || 'changes from feedback'}` })
  if (!version || !previous || version === previous) return undefined
  adoptAgentDraftEvaluation(dir, id, draft.savedAt, version)
  saveWatch(agent, id, { version, previousVersion: previous, publishedAt: new Date().toISOString(), summary: 'Self-Improve, auto-published', focus, auto: true })
  return { version, previous }
}

function autoPublishedText(title: string, published: { version: number; previous: number }, p: PreparedAgentDraft): string {
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
  return `*${title}* improved itself to v${published.version}: better on ${p.flaggedBetter} of ${plural(p.flagged, 'flagged run')}, worse on none of ${plural(p.total, 'eval case')}. ${p.changes.length ? `It ${p.changes.length === 1 ? 'changes one thing' : `makes ${p.changes.length} changes`}: ${p.changes.slice(0, 2).join('; ')}. ` : ''}If it gets worse, v${published.previous} comes back on its own.`
}

// Who a draft Self-Improve prepared is saved by: a draft by anyone else is
// a person's, never overwritten.
const SELF_IMPROVE = 'Self-Improve'

/** A tested draft, prepared once a workflow is worth improving
 * (web/workflow-nudge.ts's PreparedAgentDraft); undefined while a person's
 * draft is open, which is never replaced. */
async function prepareImproveDraft(agentName: string, id: string): Promise<PreparedAgentDraft | undefined> {
  const dir = agentDir(agentName)
  const before = readAgentDraft(projectDir(), agentName, id)
  if (before && before.savedBy !== SELF_IMPROVE) return undefined
  const none = { changes: [], open: [], better: 0, same: 0, worse: 0, mixed: 0, total: 0, flaggedBetter: 0, flagged: 0 }
  try {
    // From the published workflow: an earlier Self-Improve draft (one that
    // didn't pass, say) isn't built on, but replaced.
    const { suggestion, evalCases, workflow, version, toolList } = await suggestFromFeedback(agentName, id, [], true)
    const base = { changes: [...suggestion.changes.map((c) => c.what), ...suggestion.addTools.map((t) => `offer ${t.name}`), ...suggestion.removeTools.map((t) => `stop offering ${t.name}`)], open: suggestion.open, ...(version ? { version } : {}) }
    const tools = toolList
    if (suggestion.instructions.trim() === workflow.instructions.trim() && !tools) return { state: 'no_change', ...base, better: 0, same: 0, worse: 0, mixed: 0, total: 0, flaggedBetter: 0, flagged: 0 }
    // Into the draft, as the editor would save it, with its tools changed too.
    const { title: _t, description: _d, ...edited } = workflowEdit(dir, id, agentDraftEditInput(workflow, undefined, { instructions: suggestion.instructions, ...(tools ? { allowedTools: tools } : {}) }))
    changeAgentDraft(projectDir(), agentName, id, { by: SELF_IMPROVE, basedOn: await noteAgentVersionSnapshot(agentName, id) }, (d) => ({ ...d, fields: edited }))
    // The runs it learned from (and, with no cases yet, good ones) as cases.
    for (const runId of [...evalCases.flagged, ...evalCases.good]) {
      const run = await getAgentRun(agentName, runId)
      if (run) try { addAgentEvalCase(dir, id, { run, auto: true }) } catch {}
    }
    const cases = readAgentEvals(dir, id).cases
    const none = { better: 0, same: 0, worse: 0, mixed: 0, total: cases.length, flaggedBetter: 0, flagged: 0 }
    if (!cases.length) return { state: 'untested', ...base, ...none }
    const done = await (await startEvaluation(agentName, id, true)).round
    const flaggedCases = new Set(cases.filter((c) => c.fromRun && suggestion.learnedFrom.includes(c.fromRun)).map((c) => c.id))
    const count = { ...none }
    for (const c of done.cases) {
      const v = c.judgment?.judgeError ? undefined : c.judgment?.verdict
      if (v) count[v]++
      if (flaggedCases.has(c.caseId)) { count.flagged++; if (v === 'better') count.flaggedBetter++ }
    }
    // A case its judge couldn't judge isn't a pass.
    const judged = count.better + count.same + count.worse + count.mixed === done.cases.length
    return { state: judged && count.better && !count.worse && !count.mixed ? 'passed' : 'failed', ...base, ...count }
  } catch (err) {
    // No model to suggest or judge with, the cases already running, or a
    // failure: recorded, so it isn't retried on every piece of feedback.
    console.error(`[loopengine] preparing a draft for ${agentName}/${id}:`, err instanceof Error ? err.message : err)
    return { state: 'error', ...none }
  }
}

// Watching a Self-Improve version (web/workflow-health.ts): what it was
// published to fix, by workflow, in the audit database's meta.
const WATCHES = 'improve_watches'

function readWatches(): Record<string, ImprovementWatch> {
  try {
    return JSON.parse(readMeta(WATCHES) ?? '{}') as Record<string, ImprovementWatch>
  } catch {
    return {}
  }
}

function saveWatch(agent: string, workflowId: string, watch: ImprovementWatch): void {
  writeMeta(WATCHES, JSON.stringify({ ...readWatches(), [agentNudgeKey(agent, workflowId)]: watch }))
}

/** How the published Self-Improve version is doing, while it's the
 * published one and its verdict isn't dismissed. */
async function improvementOf(agent: string, workflowId: string): Promise<ImprovementOutcome | undefined> {
  const watch = readWatches()[agentNudgeKey(agent, workflowId)]
  if (!watch || watch.dismissed || watch.version !== currentVersion(agent, workflowId)?.number) return undefined
  const runs = await agentRunsSince(agent, workflowId, new Date(Date.now() - 60 * 86_400_000).toISOString())
  return agentImprovementOutcome(runs, watch, Date.now(), SETTLE_DAYS)
}

// After a run ends or gets feedback: a Self-Improve version that got
// worse is reported at once, once, to the Inbox and the messaging app,
// with the version to restore.
async function checkAgentImprovementWatch(agent: string, workflowId: string): Promise<void> {
  const watch = readWatches()[agentNudgeKey(agent, workflowId)]
  const entry = getEntry(agent)
  if (!watch || watch.alerted || !entry || !auditDb()) return
  const outcome = await improvementOf(agent, workflowId)
  if (outcome?.status !== 'regressed') return
  saveWatch(agent, workflowId, { ...watch, alerted: true })
  const workflow = readAgentJob(agentDir(agent), workflowId)
  const channels = workflow ? agentAutoImproveChannels(workflow) : { inbox: true, chat: true, app: false, autoPublish: false, autoImprove: true, cadence: 'weekly' as const }
  // Published without a person: rolled back without one, then said.
  if (watch.auto) {
    try {
      const done = await rollBack(agent, workflowId, SELF_IMPROVE)
      const text = `${outcome.text} v${done.to} is live again${done.version ? ` (as v${done.version})` : ''}.`
      if (channels.chat) announceToChat(entry.config, `*${workflow?.title ?? workflowId}*: ${text}`)
      saveNudge(agent, workflowId, { ...(done.version ? { version: done.version } : {}), sentAt: new Date().toISOString(), signals: 0, open: channels.inbox, summary: text, sentTo: channels.inbox ? ['inbox'] : [], kind: 'regressed' })
      return
    } catch (err) {
      console.error(`[loopengine] rolling back ${agent}/${workflowId}:`, err instanceof Error ? err.message : err)
    }
  }
  const url = feedbackTabUrl(agent, workflowId, entry.config, 'activity')
  const sentTo: AgentNudgeRecord['sentTo'] = []
  if (channels.inbox) sentTo.push('inbox')
  // One click to put the version before back live: a signed link (no sign-in) to a page with the button.
  const base = publicBaseUrl(connectionPublicUrl(entry.config, 'slack') || connectionPublicUrl(entry.config, 'telegram'))
  const restore = base ? `${base}/rollback/${createRollbackToken(agent, workflowId, watch.version, watch.previousVersion)}` : undefined
  const links = [restore ? `[Restore v${watch.previousVersion}](${restore})` : '', url ? `[Review](${url})` : ''].filter(Boolean).join(' \u00b7 ')
  if (channels.chat && announceToChat(entry.config, `*${workflow?.title ?? workflowId}*: ${outcome.text}${links ? `\n${links}` : ` Restore v${watch.previousVersion} from its Activity tab.`}`)) sentTo.push('chat')
  saveNudge(agent, workflowId, { version: watch.version, sentAt: new Date().toISOString(), signals: 0, open: channels.inbox, summary: `${outcome.text} Restore v${watch.previousVersion}?`, sentTo, kind: 'regressed' })
}

/** Closes a workflow's open nudge: someone said not now, or asked for
 * suggestions. */
async function closeAgentImproveNudge(agent: string, workflowId: string): Promise<void> {
  const record = readNudges()[agentNudgeKey(agent, workflowId)]
  if (!record?.open) return
  const { summary } = await agentFeedbackOf(agent, workflowId)
  saveNudge(agent, workflowId, closeAgentNudge(record, summary.readiness.strong + summary.readiness.weak))
}

/** Workflows ready to improve, still waiting on a person, for the Inbox. */
function openNudges(): { agent: string; workflowId: string; sentAt: string; summary: string; tab?: string; kind?: 'regressed' }[] {
  return Object.entries(readNudges()).flatMap(([key, record]) => {
    const [agent, workflowId] = key.split('/')
    if (!agent || !workflowId || !getEntry(agent) || !readAgentJob(agentDir(agent), workflowId)) return []
    const tested = record.prepared && (record.prepared.state === 'passed' || record.prepared.state === 'failed')
    const tab = record.kind === 'regressed' ? 'activity' : tested ? 'evaluation' : undefined
    return isAgentNudgeOpen(record, currentVersion(agent, workflowId)?.number) ? [{ agent, workflowId, sentAt: record.sentAt, summary: record.summary, ...(tab ? { tab } : {}), ...(record.kind ? { kind: record.kind } : {}) }] : []
  })
}

async function deliverRunCallback(run: AgentRun, event: RunCallbackEvent): Promise<void> {
  if (!run.callback_url) return
  const pending = event === 'run.awaiting_approval' ? await runPending(run) : undefined
  const payload = runCallbackPayload(event, run, pending)
  // A finished run's callback carries where to send feedback on it: a
  // signed link the app can POST { verdict, note, final } to, with no key.
  const feedbackUrl = event === 'run.done' ? feedbackLinkFor(run, 'webhook', getEntry(run.agent)?.config) : undefined
  const delivery = await deliverCallback(run.callback_url, event, feedbackUrl ? { ...payload, feedback_url: feedbackUrl } : payload)
  await getAgentRunStore().update(run.run_id, (r) => r && { ...r, callbacks: [...(r.callbacks ?? []), delivery].slice(-10) })
}

// What a run waits on, for its callback: each open approval or question
// in its session.
async function runPending(run: AgentRun): Promise<CallbackPending[]> {
  const open = (await listAgentPending(checkpoints, run.agent)).filter((p) => p.sessionId === run.session_id && (!run.pending_ids || run.pending_ids.includes(p.pendingId)))
  return open.map((p) => {
    const question = p.kind === 'question' && typeof p.args.question === 'string' ? p.args.question : undefined
    const options = p.kind === 'question' && Array.isArray(p.args.options) ? p.args.options.map(String) : undefined
    return {
      pendingId: p.pendingId, kind: p.kind, tool: p.tool, args: p.args, reason: p.reason,
      ...(p.preview ? { preview: p.preview } : {}),
      ...(question ? { question } : {}), ...(options ? { options } : {}),
      ...(p.kind === 'question' ? { answerPath: `/pending-questions/${p.pendingId}/answer` } : { resolvePath: `/pending-approvals/${p.pendingId}/resolve` }),
    }
  })
}

// Where a run's updates, decisions and start notice go: what started it
// asked for (a webhook's or an API call's own callback_url, and its
// notice, already filled in), else what its workflow's contract says, its
// notice filled from the run's inputs.
type RunDelivery = { result_to_chat?: true; callback_url?: string; decisions_to?: RunDecisionsTo; app_events?: RunAppEvent[]; chat_notice?: string; warnings?: string[] }
function runDelivery(agent: string, workflowId: string, params: Record<string, string>, own: Omit<RunDelivery, 'warnings'> = {}): RunDelivery {
  const contract = workflowId ? readAgentJob(agentDir(agent), workflowId)?.delivery : undefined
  const from = own.callback_url ? own : contract
  // A run's own address comes with its own settings; else the workflow's.
  const callback = from?.callback_url ? { callback_url: from.callback_url, ...(from.decisions_to === 'callback' ? { decisions_to: 'callback' as const } : {}), ...(from.app_events ? { app_events: from.app_events } : {}) } : {}
  const inboxOnly = !('decisions_to' in callback) && (own.decisions_to === 'inbox' || (!own.callback_url && own.decisions_to === undefined && contract?.decisions_to === 'inbox'))
  const notice = own.chat_notice ?? (contract?.chat_notice ? fillChatNotice(contract.chat_notice, params) : undefined)
  const warnings = chatWarnings(agent, { result_to_chat: own.result_to_chat || contract?.result_to_chat, chat_notice: notice })
  const toChat = own.result_to_chat || contract?.result_to_chat
  return { ...(toChat ? { result_to_chat: true as const } : {}), ...callback, ...(inboxOnly ? { decisions_to: 'inbox' as const } : {}), ...(notice ? { chat_notice: notice } : {}), ...(warnings.length ? { warnings } : {}) }
}

// Why a run's chat messages can't be sent: a notice needs a messaging
// app; the result also goes to the agent's webhook, if it has one.
function chatWarnings(agent: string, asked: { result_to_chat?: boolean; chat_notice?: string }): string[] {
  const entry = getEntry(agent)
  if (!entry) return []
  const warnings: string[] = []
  if (asked.chat_notice && !hasChatApp(entry.config)) warnings.push(`The chat notice won't be sent: ${agent} has no messaging app set up (Slack, Lark or Telegram).`)
  if (asked.result_to_chat && !hasNotifier(entry.config, defaultWebhook)) warnings.push(`The result won't be sent to chat: ${agent} has no messaging app set up.`)
  return warnings
}

// What the Inbox reads: every agent's runs, open decisions and histories.
const inboxDeps: InboxDeps = {
  runs: () => getAgentRunStore().list(),
  pending: async () => (await Promise.all(listAgents().map(async (agent) => (await listAgentPending(checkpoints, agent)).map((p) => ({ ...p, agent }))))).flat(),
  history: (run) => sessions.getHistory(storageSessionKey(run.agent, run.session_id)),
  workflowTitle: (agent, workflowId) => (workflowId && getEntry(agent) ? readAgentJob(agentDir(agent), workflowId)?.title : undefined),
  run: (runId) => (/^[A-Za-z0-9_-]+$/.test(runId) ? getAgentRunStore().get(runId) : Promise.resolve(undefined)),
  usage: (run) => pricedUsage(sessionUsage(run.agent, run.session_id)),
  agentLabel: (agent) => getEntry(agent)?.config.displayName ?? agent,
  archived: () => readArchived(projectDir()),
  nudges: () => openNudges(),
}

// A run's workflow version against ?version: a number, "none" for a run
// from before versions, or empty for any.
function versionMatches(run: AgentRun, version: string | null): boolean {
  if (!version) return true
  const v = agentVersionOf(run)
  return version === 'none' ? v === undefined : v === Number(version)
}

// A workflow's health over the last `days` days (web/workflow-health.ts):
// its runs (of one version, when asked), and each run's cost where every
// model call has a price; and every version that ran in those days.
async function healthOf(agent: string, workflowId: string, days = 30, version: string | null = null): Promise<AgentHealth & { versionsRun: (number | null)[]; improvement?: ImprovementOutcome }> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
  const all = await agentRunsSince(agent, workflowId, since)
  const versionsRun = [...new Set(all.map((r) => agentVersionOf(r) ?? null))].sort((a, b) => (b ?? 0) - (a ?? 0))
  const runs = all.filter((r) => versionMatches(r, version))
  const improvement = await improvementOf(agent, workflowId)
  return { ...agentHealth(runs, runCosts(agent, runs), { days }), versionsRun, ...(improvement ? { improvement } : {}) }
}

// Each run's cost in US dollars, where every model call has a price.
function runCosts(agent: string, runs: AgentRun[]): Map<string, number> {
  const calls = usageBySession(agent, runs.map((r) => r.session_id))
  const costs = new Map<string, number>()
  for (const run of runs) {
    const rows = pricedUsage(calls.get(run.session_id) ?? [])
    if (rows.length && rows.every((u) => u.costUsd != null)) costs.set(run.run_id, rows.reduce((n, u) => n + u.costUsd!, 0))
  }
  return costs
}

// A workflow's audit for a period (web/workflow-audit.ts): its runs,
// decisions, workflow versions, settings changes and cost, and the log's
// hash-chain check.
async function agentAuditOf(agent: string, workflowId: string, since: string, until: string): Promise<AgentAudit | undefined> {
  const workflow = readAgentJob(agentDir(agent), workflowId)
  if (!workflow) return undefined
  const runs = (await agentRunsSince(agent, workflowId, since)).filter((r) => r.started_at <= until)
  return buildAgentAudit({
    workflow: { agent, agentLabel: getEntry(agent)?.config.displayName ?? agent, id: workflowId, title: workflow.title },
    since,
    until,
    runs,
    costs: runCosts(agent, runs),
    versions: listVersions({ agent, workflowId, kind: 'workflow' }),
    changes: listEvents({ agent, workflowId, kind: 'change', since, until, limit: 500 }),
    verification: verifyEventChain(),
  })
}

// Hourly: a workflow whose health just got worse (a health alert) says
// so in its agent's messaging app, at most once a week per measure.
async function sendHealthAlerts(): Promise<void> {
  for (const agent of listAgents()) {
    const entry = getEntry(agent)
    if (!entry) continue
    for (const workflow of readAgentJobs(agentDir(agent))) {
      const { alerts } = await healthOf(agent, workflow.id)
      for (const alert of alerts) {
        const key = `health_alert:${agent}:${workflow.id}:${alert.measure}`
        const last = readMeta(key)
        if (last && Date.now() - Date.parse(last) < 7 * 24 * 60 * 60 * 1000) continue
        const base = process.env.LOOPENGINE_PUBLIC_URL?.trim().replace(/\/+$/, '')
        const page = base ? ` ${base}/workflows/${encodeURIComponent(agent)}/${encodeURIComponent(workflow.id)}?wtab=activity` : ''
        if (announceToChat(entry.config, `Health alert for ${workflow.title}: ${alert.text}${page}`)) writeMeta(key, new Date().toISOString())
      }
    }
  }
}

// Hourly too: requests that have waited more than 3 days for a decision
// get one nudge a day in their agent's messaging app, with a link to the
// Inbox (where the longest-waiting come first).
const REMIND_AFTER_MS = 3 * 24 * 60 * 60 * 1000
async function sendWaitingReminders(): Promise<void> {
  for (const agent of listAgents()) {
    const entry = getEntry(agent)
    if (!entry) continue
    const late = (await listAgentPending(checkpoints, agent)).filter((p) => p.createdAt && Date.now() - Date.parse(p.createdAt) > REMIND_AFTER_MS)
    if (!late.length) continue
    const key = `waiting_reminder:${agent}`
    const last = readMeta(key)
    if (last && Date.now() - Date.parse(last) < 24 * 60 * 60 * 1000) continue
    const days = Math.floor((Date.now() - Math.min(...late.map((p) => Date.parse(p.createdAt!)))) / (24 * 60 * 60 * 1000))
    const base = process.env.LOOPENGINE_PUBLIC_URL?.trim().replace(/\/+$/, '')
    const text = `${late.length === 1 ? '1 request has' : `${late.length} requests have`} waited more than 3 days for a decision (the oldest ${days} days).${base ? ` ${base}/inbox?view=needs` : ' Open the Inbox to decide.'}`
    if (announceToChat(entry.config, text)) writeMeta(key, new Date().toISOString())
  }
}

// Model calls with what each cost, where models.yaml has its price.
function pricedUsage(rows: UsageRow[]): UsageRow[] {
  return rows.map((u) => {
    const costUsd = callCost(u.provider, u.model, u.inputTokens, u.outputTokens)
    return costUsd === undefined ? u : { ...u, costUsd }
  })
}

// The agents' names, for the host's dashboard (web/agent-names-sync.ts):
// sent at start and whenever an agent is added or removed.
const agentNames = createAgentNamesReporter(() => listAgents(), { log: (m) => console.log(m) })
const reportAgentNames = (): void => void agentNames.report()

// The Inbox as a caller sees it: an approver or viewer limited to some
// agents (in the host's dashboard) gets only those agents' cases.
function inboxDepsFor(req: IncomingMessage, space?: string): InboxDeps {
  const allowed = callerOf(req).agents
  const spaceFilter = space && space !== 'all' ? space : undefined
  if (!allowed && !spaceFilter) return inboxDeps
  const sees = (agent: string) => (!allowed || allowed.includes(agent)) && (!spaceFilter || matchesSpace(getAgentSpace(agent), spaceFilter))
  return {
    ...inboxDeps,
    runs: async () => (await inboxDeps.runs()).filter((r) => sees(r.agent)),
    run: async (runId) => {
      const run = await inboxDeps.run!(runId)
      return run && sees(run.agent) ? run : undefined
    },
    pending: async () => (await inboxDeps.pending()).filter((p) => sees(p.agent)),
    nudges: () => openNudges().filter((n) => sees(n.agent)),
  }
}

// AgentJob runs, whatever starts them, each recorded apart from schedules.
const agentRunner = new AgentRunner({ execute: executeUnattendedRun, onChange: reportAgentRun, versionsFor: async (agent, workflowId) => ({ workflow: await noteAgentVersionSnapshot(agent, workflowId), policies: notePolicies() }), outputSchemaFor: (agent, workflowId) => (getEntry(agent) ? readAgentJob(agentDir(agent), workflowId)?.outputSchema : undefined), onFeedback: async (run) => { await checkAgentImprovementWatch(run.agent, run.workflow_id); await checkAgentImproveNudge(run.agent, run.workflow_id) } })

// A schedule or a webhook in a line, as a workflow version and its draft
// show them.
function scheduleLine(t: { task_name?: string; schedule: Schedule; status: string; params?: Record<string, string> }): string {
  const inputs = t.params && Object.keys(t.params).length ? `, inputs ${Object.entries(t.params).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')}` : ''
  return `Schedule${t.task_name ? ` "${t.task_name}"` : ''}: ${describeSchedule(t.schedule)}${'anchor' in t.schedule && t.schedule.anchor ? ` from ${t.schedule.anchor}` : ''}${'time_zone' in t.schedule && t.schedule.time_zone ? ` (${t.schedule.time_zone})` : ''}, ${t.status}${inputs}`
}
function hookLine(h: Pick<AgentTrigger, 'name' | 'verify' | 'enabled' | 'filter' | 'mapping' | 'payload_param'>): string {
  return `Webhook "${h.name}": from ${h.verify?.sender ?? 'any sender'}, ${h.enabled ? 'on' : 'off'}` +
    `${h.filter ? `, only when ${h.filter.path} is ${h.filter.values.join(' or ')}` : ''}` +
    `${h.mapping && Object.keys(h.mapping).length ? `, inputs ${Object.entries(h.mapping).map(([k, v]) => `${k}←${v}`).join(' ')}` : ''}` +
    `${h.payload_param ? `, payload into ${h.payload_param}` : ''}`
}
// A workflow's live schedules (not cancelled or done).
async function agentTasks(agent: string, workflowId: string): Promise<ScheduledTask[]> {
  return (await listScheduledTasks({ agent }).catch(() => [] as ScheduledTask[])).filter((t) => t.workflow_id === workflowId && t.status !== 'cancelled' && t.status !== 'done')
}

// The workflow as published and as its draft would make it
// (web/workflow-drafts.ts), and what differs.
async function agentDraftStates(agent: string, workflow: AgentJob, draft: AgentDraft): Promise<{ published: AgentDraftState; drafted: AgentDraftState; changes: FieldChange[] }> {
  const [tasks, hooks] = await Promise.all([agentTasks(agent, workflow.id), listAgentTriggers(agent, workflow.id).catch(() => [] as AgentTrigger[])])
  const live = hooks.filter((h) => !h.draft)
  const removedTasks = new Set(draft.schedules?.remove ?? [])
  const removedHooks = new Set(draft.webhooks?.remove ?? [])
  const added = new Set(draft.webhooks?.added ?? [])
  const published: AgentDraftState = { workflow, delivery: workflow.delivery, triggers: [...tasks.map(scheduleLine), ...live.map(hookLine)] }
  const drafted: AgentDraftState = {
    workflow: withAgentDraft(workflow, draft.fields),
    delivery: draft.messages ? draft.messages.delivery : workflow.delivery,
    triggers: [
      ...tasks.filter((t) => !removedTasks.has(t.task_id)).map(scheduleLine),
      ...(draft.schedules?.add ?? []).flatMap((d) => {
        try {
          return [scheduleLine({ ...(d.task_name ? { task_name: d.task_name } : {}), schedule: parseScheduleInput(d.schedule as CreateScheduledTaskInput['schedule']).schedule, status: 'scheduled', ...(d.params ? { params: d.params } : {}) })]
        } catch {
          return []
        }
      }),
      ...live.filter((h) => !removedHooks.has(h.trigger_id)).map((h) => hookLine({ ...h, ...((draft.webhooks?.update ?? {})[h.trigger_id] ?? {}) } as AgentTrigger)),
      ...hooks.filter((h) => h.draft && added.has(h.trigger_id)).map(hookLine),
    ],
  }
  return { published, drafted, changes: agentDraftChanges(published, drafted) }
}

// A workflow's draft for the console: the draft, what publishing it
// changes against the published workflow, the version in use and the one
// publishing makes, and whether the published workflow changed since the
// draft began (someone else published, or the file was edited).
async function agentDraftView(agent: string, workflow: AgentJob): Promise<{ draft: AgentDraft | null; changes: FieldChange[]; current: number | null; next: number | null; stale: boolean; evaluation?: ReturnType<typeof draftAgentEvalStatus> }> {
  const draft = readAgentDraft(projectDir(), agent, workflow.id)
  const current = (await noteAgentVersionSnapshot(agent, workflow.id)) ?? null
  if (!draft) return { draft: null, changes: [], current, next: null, stale: false }
  const { changes } = await agentDraftStates(agent, workflow, draft)
  // How the draft did on its eval cases, for Review and publish.
  const evaluation = draftAgentEvalStatus(readAgentEvals(agentDir(agent), workflow.id), draft.savedAt)
  return { draft, changes, current, next: current !== null && changes.length ? current + 1 : null, stale: Boolean(draft.basedOn && current && draft.basedOn !== current), evaluation }
}

// Puts a draft live: the editor's fields, where
// messages go, the webhooks (those made in the draft go live, changed
// ones take their new settings, removed ones are deleted) and the
// schedules (added ones made, removed ones cancelled). Then the draft is
// gone.
// `keepSaved`: the draft given isn't the one saved (a rollback publishes
// an earlier version's fields), so the saved one, someone's work in
// progress, stays.
async function publishAgentDraft(agent: string, workflow: AgentJob, draft: AgentDraft, keepSaved = false): Promise<void> {
  const dir = agentDir(agent)
  if (draft.fields) setAgentJobFields(dir, workflow.id, { ...draft.fields, title: workflow.title })
  if (workflow.id === PRIMARY_JOB_ID && draft.fields?.instructions !== undefined) {
    const nextPrompt = draft.fields.instructions.trim()
    if (nextPrompt) {
      if (workflow.promptBacked) {
        updateAgent(agent, { config: { systemPrompt: nextPrompt } })
      } else {
        syncAgentPromptFromMainJob(agent, nextPrompt, (systemPrompt) => {
          updateAgent(agent, { config: { systemPrompt } })
        })
      }
    }
  }
  if (draft.messages) setAgentDelivery(dir, workflow.id, draft.messages.delivery)
  for (const tid of draft.webhooks?.added ?? []) await getAgentTriggerStore().update(tid, (t) => t && (({ draft: _d, ...rest }) => rest as AgentTrigger)(t))
  for (const [tid, settings] of Object.entries(draft.webhooks?.update ?? {})) await applyAgentTriggerSettings(tid, settings as Partial<AgentTrigger>).catch(() => undefined)
  for (const tid of draft.webhooks?.remove ?? []) await getAgentTriggerStore().remove(tid)
  for (const d of draft.schedules?.add ?? []) {
    await createScheduledTask({ agent, workflow_id: workflow.id, schedule: d.schedule as CreateScheduledTaskInput['schedule'], ...(d.params ? { params: d.params } : {}), ...(d.task_name ? { task_name: d.task_name } : {}), ...(d.notify ? { notify: true } : {}) })
  }
  for (const taskId of draft.schedules?.remove ?? []) await cancelScheduledTask(taskId).catch(() => undefined)
  if (!keepSaved) discardAgentDraft(projectDir(), agent, workflow.id)
}

// A workflow's draft, part by part (web/workflow-drafts.ts): the editor
// (whose name and description are saved live), where messages go,
// schedules and webhooks. Each answers with the draft
// as agentDraftView tells it.
async function handleAgentDraft(req: IncomingMessage, res: ServerResponse, agentName: string, workflowId: string, part: string | undefined, itemId: string | undefined, action: string | undefined): Promise<void> {
  const json = (status: number, body: unknown): void => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
  }
  if (!getEntry(agentName)) return json(404, { error: `unknown agent '${agentName}'` })
  const dir = agentDir(agentName)
  if (workflowId === PRIMARY_JOB_ID && !readAgentJob(dir, workflowId)) ensurePrimaryJob(agentName, getEntry(agentName)!.config)
  const workflow = readAgentJob(dir, workflowId)
  if (!workflow) return json(404, { error: `No workflow ${workflowId}.` })
  const about = { by: changedBy(req), basedOn: await noteAgentVersionSnapshot(agentName, workflowId) }
  const change = (fn: (d: AgentDraft) => AgentDraft) => changeAgentDraft(projectDir(), agentName, workflowId, about, fn)
  const view = async () => json(200, await agentDraftView(agentName, readAgentJob(dir, workflowId)!))
  try {
    if (!part && req.method === 'GET') return view()
    if (!part && req.method === 'DELETE') {
      // Webhooks made in the draft go with it.
      for (const tid of readAgentDraft(projectDir(), agentName, workflowId)?.webhooks?.added ?? []) await getAgentTriggerStore().remove(tid)
      discardAgentDraft(projectDir(), agentName, workflowId)
      return json(200, { draft: null })
    }
    if (!part && req.method === 'PUT') {
      // The editor: the name and description are saved straight away; the
      // rest is drafted, unless it's what's published.
      // That's a version of its own, with who made it and why (the note
      // Save and publish sends, if any).
      const body = await readJsonBody(req)
      // What the edit leaves out stays as the draft has it.
      const before = readAgentDraft(projectDir(), agentName, workflowId)
      const { title, description, ...edited } = workflowEdit(dir, workflowId, agentDraftEditInput(workflow, before, body))
      const rest = { ...before?.fields, ...edited }
      const renamed = Boolean(title && title !== workflow.title)
      if (renamed || (description && description !== workflow.description)) {
        setAgentJobName(dir, workflowId, { ...(title ? { title } : {}), ...(description ? { description } : {}) })
        const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : ''
        await noteAgentVersionSnapshot(agentName, workflowId, { by: about.by, reason: note || (renamed ? 'Renamed' : 'Changed its description') })
      }
      const same = !agentDraftChanges({ workflow, delivery: undefined, triggers: [] }, { workflow: withAgentDraft(workflow, rest), delivery: undefined, triggers: [] }).length
      change(({ fields: _f, ...d }) => (same ? d : { ...d, fields: rest }))
      return view()
    }
    if (part === 'messages' && req.method === 'PUT') {
      const delivery = checkWorkflowMessages(await readJsonBody(req))
      const same = JSON.stringify(delivery ?? null) === JSON.stringify(workflow.delivery ?? null)
      change(({ messages: _m, ...d }) => (same ? d : { ...d, messages: { delivery } }))
      return view()
    }
    if (part === 'schedules') {
      const schedules = (d: AgentDraft) => d.schedules ?? { add: [], remove: [] }
      if (!itemId && req.method === 'POST') {
        const body = await readJsonBody(req)
        parseScheduleInput(body.schedule as CreateScheduledTaskInput['schedule'])
        const params = validateAgentParams(workflow, body.params)
        const added: DraftSchedule = {
          id: `d-${randomUUID().slice(0, 8)}`,
          schedule: body.schedule as Record<string, unknown>,
          ...(Object.keys(params).length ? { params } : {}),
          ...(typeof body.task_name === 'string' && body.task_name.trim() ? { task_name: body.task_name.trim().slice(0, 80) } : {}),
          ...(body.notify === true || body.result_to_chat === true ? { notify: true } : {}),
        }
        change((d) => ({ ...d, schedules: { ...schedules(d), add: [...schedules(d).add, added] } }))
        return view()
      }
      if (itemId && !action && req.method === 'DELETE') {
        const live = itemId.startsWith('d-') ? undefined : (await agentTasks(agentName, workflowId)).find((t) => t.task_id === itemId)
        if (!itemId.startsWith('d-') && !live) return json(404, { error: 'No such schedule for this workflow.' })
        change((d) => ({ ...d, schedules: itemId.startsWith('d-') ? { ...schedules(d), add: schedules(d).add.filter((x) => x.id !== itemId) } : { ...schedules(d), remove: [...new Set([...schedules(d).remove, itemId])] } }))
        return view()
      }
      if (itemId && action === 'restore' && req.method === 'POST') {
        change((d) => ({ ...d, schedules: { ...schedules(d), remove: schedules(d).remove.filter((x) => x !== itemId) } }))
        return view()
      }
    }
    if (part === 'webhooks') {
      const hooks = (d: AgentDraft) => d.webhooks ?? { added: [], update: {}, remove: [] }
      if (!itemId && req.method === 'POST') {
        // Made now, for its URL; not live until the draft is published.
        const { trigger, token } = await createAgentTrigger(agentName, workflow, await readJsonBody(req))
        const marked = (await getAgentTriggerStore().update(trigger.trigger_id, (t) => t && { ...t, draft: true }))!
        change((d) => ({ ...d, webhooks: { ...hooks(d), added: [...hooks(d).added, trigger.trigger_id] } }))
        return json(201, { trigger: publicAgentTrigger(marked), url: `${requestBaseUrl(req)}/hooks/workflows/${token}`, ...(await agentDraftView(agentName, workflow)) })
      }
      const existing = itemId ? await getAgentTriggerStore().get(itemId) : undefined
      if (!existing || existing.agent !== agentName || existing.workflow_id !== workflowId) return json(404, { error: 'no such webhook' })
      if (!action && req.method === 'PUT') {
        const body = await readJsonBody(req)
        // One made in the draft isn't live: changed in place.
        if (existing.draft) return json(200, { trigger: publicAgentTrigger(await updateAgentTrigger(existing.trigger_id, workflow, body)), ...(await agentDraftView(agentName, workflow)) })
        const settings = checkAgentTriggerSettings(body, workflow, existing)
        change((d) => ({ ...d, webhooks: { ...hooks(d), update: { ...hooks(d).update, [existing.trigger_id]: settings as Record<string, unknown> } } }))
        return json(200, { trigger: publicAgentTrigger({ ...existing, ...settings } as AgentTrigger), ...(await agentDraftView(agentName, workflow)) })
      }
      if (!action && req.method === 'DELETE') {
        if (existing.draft) {
          await getAgentTriggerStore().remove(existing.trigger_id)
          change((d) => ({ ...d, webhooks: { ...hooks(d), added: hooks(d).added.filter((x) => x !== existing.trigger_id) } }))
        } else {
          change((d) => {
            const { [existing.trigger_id]: _u, ...update } = hooks(d).update
            return { ...d, webhooks: { ...hooks(d), update, remove: [...new Set([...hooks(d).remove, existing.trigger_id])] } }
          })
        }
        return view()
      }
      if (action === 'restore' && req.method === 'POST') {
        change((d) => {
          const { [existing.trigger_id]: _u, ...update } = hooks(d).update
          return { ...d, webhooks: { ...hooks(d), update, remove: hooks(d).remove.filter((x) => x !== existing.trigger_id) } }
        })
        return view()
      }
    }
    return json(404, { error: 'not found' })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const known = err instanceof WorkflowError || err instanceof AgentParamsError || err instanceof EvidenceError || err instanceof TriggerError || err instanceof ScheduleError || err instanceof CallbackUrlError
    return json(known ? 400 : 500, { error: message })
  }
}

// A workflow version as the API gives it: its text; its input and output
// schemas as JSON (null when the version has none, as older ones don't);
// and what it holds, field by field, for the console to lay out and
// compare (a part an older version didn't record is left out).
// `recordsOutputSchema`: whether the version held one at all (older ones
// didn't), so it's compared only between versions that did.
function agentVersionView(v: Version): Version & { inputSchema: Record<string, unknown> | null; outputSchema: Record<string, unknown> | null; recordsOutputSchema: boolean; fields: Omit<ReturnType<typeof agentSnapshotFromContent>, 'agent' | 'workflowId' | 'inputSchema'> } {
  const { agent: _a, workflowId: _w, inputSchema, ...fields } = agentSnapshotFromContent(v.content)
  return { ...v, inputSchema: inputSchema ?? null, outputSchema: fields.outputSchema ?? null, recordsOutputSchema: v.content.includes('\n## Output schema\n'), fields }
}

// A run's trace as one record (web/run-trace.ts): the run read in full
// (the case's own copy leaves its session out), its steps, priced model
// calls and feedback.
async function traceOfRun(agent: string, runId: string): Promise<RunTrace | undefined> {
  const run = await getAgentRun(agent, runId)
  if (!run) return undefined
  return buildRunTrace({
    run,
    spans: run.session_id ? listTraceSpans(run.session_id) : [],
    usage: run.session_id ? pricedUsage(sessionUsage(run.agent, run.session_id)) : [],
    events: runEvents(run.run_id),
  })
}

// The workflow and policies versions as they are now (core/audit-store.ts):
// the latest when unchanged, else a new one, so an edit made anywhere,
// the console or the file, is numbered before a run uses it.
async function noteAgentVersionSnapshot(agent: string, workflowId: string, about: { by?: string; reason?: string } = {}): Promise<number | undefined> {
  const snapshot = await buildAgentSnapshot(agent, workflowId)
  if (!snapshot) return undefined
  const content = agentSnapshotContent(snapshot)
  const latest = listVersions({ agent, workflowId, kind: 'workflow' })[0]
  // The latest, but for the schedules, webhooks and success criteria
  // versions once held: the same version still.
  if (latest && latest.content !== content && withoutRetired(latest.content) === content) return latest.number
  // A version from before tools were part of it: the next one says so,
  // rather than "changed outside the console".
  const older = !about.reason && latest && !latest.content.includes('\n## AgentJob\n')
  // One from before tool lists were part of it, for a workflow with one.
  const listed = !about.reason && latest && !older && content.includes('\n## Tool list\n') && !latest.content.includes('\n## Tool list\n') && withoutRetired(latest.content) === content.replace(/\n\n## Tool list\n\n[\s\S]*?(?=\n\n## )/, '')
  return noteVersion({ agent, workflowId, kind: 'workflow' }, content, older ? { ...about, reason: 'Now also records its tools' } : listed ? { ...about, reason: 'Now also records its tool list' } : about)
}

// Everything a workflow version holds (core/audit-store.ts): the
// workflow itself, and its contract tools and their permissions. Not its
// schedules or webhooks: those change straight
// away, recorded in the change log.
async function buildAgentSnapshot(agent: string, workflowId: string): Promise<AgentSnapshot | undefined> {
  const dir = getEntry(agent) ? agentDir(agent) : undefined
  const workflow = dir ? readAgentJob(dir, workflowId) : undefined
  if (!dir || !workflow) return undefined
  const toolsOf = await contractTools(agent)
  return {
    agent,
    workflowId,
    title: workflow.title,
    description: workflow.description,
    parameters: { ...workflow.parameters } as AgentSnapshot['parameters'],
    ...(workflow.model ? { model: workflow.model } : {}),
    tools: toolsOf(workflow.instructions, workflow.allowedTools).map((t) => ({ name: t.name, permission: t.decision })),
    ...(workflow.allowedTools ? { allowedTools: [...workflow.allowedTools].sort() } : {}),
    instructions: workflow.instructions,
    ...(workflow.output ? { output: workflow.output } : {}),
    ...(workflow.outputSchema ? { outputSchema: workflow.outputSchema } : {}),
  }
}
function notePolicies(about: { by?: string; reason?: string } = {}): number | undefined {
  return noteVersion({ agent: '', workflowId: '', kind: 'policies' }, readWorkspacePolicies(process.cwd()), about)
}

// What the Audit page's filters offer: agents, workflows, people.
// Agents and workflows by their names now, for the log's resources.
function auditNames(): EventNames {
  return {
    agentLabel: (agent) => getEntry(agent)?.config.displayName ?? agent,
    workflowTitle: (agent, workflowId) => (getEntry(agent) ? readAgentJob(agentDir(agent), workflowId)?.title : undefined),
  }
}

function auditFilters(): { agents: { name: string; label: string }[]; workflows: { agent: string; id: string; title: string }[]; people: string[] } {
  const agents = listAgents().filter((name) => getEntry(name))
  return {
    agents: agents.map((name) => ({ name, label: getEntry(name)?.config.displayName ?? name })),
    workflows: agents.flatMap((agent) => readAgentJobs(agentDir(agent)).map((w) => ({ agent, id: w.id, title: w.title }))),
    people: eventPeople(),
  }
}

// The settings a change can touch, as they are now, to compare before and
// after (web/change-log.ts's describeChanges): a workflow's (its title,
// description, instructions, result format, inputs, model, where its
// messages go and its eval cases), or the shared policies.
// Undefined for anything else; its log entry keeps the request instead.
function settingsSnapshot(agent: string | undefined, workflowId: string | undefined, path: string): Record<string, unknown> | undefined {
  if (path.startsWith('/config/policies')) return { 'shared policies': readWorkspacePolicies(process.cwd()) }
  if (!agent || !workflowId || !getEntry(agent)) return undefined
  const w = readAgentJob(agentDir(agent), workflowId)
  if (!w) return undefined
  let cases = 0
  try {
    cases = readAgentEvals(agentDir(agent), workflowId).cases.length
  } catch {}
  return {
    title: w.title,
    description: w.description,
    instructions: w.instructions,
    'result format': w.output ?? '',
    inputs: Object.keys(w.parameters).map((k) => `${k}${w.parameters[k].required ? '' : ' (optional)'}`).join(', '),
    model: w.model ? `${w.model.provider} ${w.model.model}` : 'the agent’s',
    'messages to': [w.delivery?.callback_url ? `your app (${w.delivery.callback_url})` : '', w.delivery?.decisions_to === 'callback' ? 'decisions to your app' : w.delivery?.decisions_to === 'inbox' ? 'decisions only in the Inbox' : '', w.delivery?.result_to_chat ? 'result to chat' : '', w.delivery?.chat_notice ? `start notice “${w.delivery.chat_notice}”` : ''].filter(Boolean).join(', '),
    'eval cases': cases,
  }
}

// The Audit log's filters, from a request's query (?agent, workflow,
// kind, by, since, until, q, before, limit).
function eventFilterOf(req: IncomingMessage): EventFilter {
  const q = new URL(req.url ?? '/', 'http://localhost').searchParams
  const kind = q.get('kind')
  return {
    ...(q.get('agent') ? { agent: q.get('agent')! } : {}),
    ...(q.get('workflow') ? { workflowId: q.get('workflow')! } : {}),
    ...(kind === 'decision' || kind === 'answer' || kind === 'feedback' || kind === 'change' || kind === 'tool' ? { kind: kind as AuditEventKind } : {}),
    ...(q.get('by') ? { by: q.get('by')! } : {}),
    ...(q.get('since') ? { since: q.get('since')! } : {}),
    ...(q.get('until') ? { until: q.get('until')! } : {}),
    ...(q.get('q') ? { q: q.get('q')! } : {}),
    ...(['approved', 'edited', 'denied', 'guard'].includes(q.get('outcome') ?? '') ? { outcome: q.get('outcome') as EventFilter['outcome'] } : {}),
    ...(q.get('customer') ? { customer: q.get('customer')! } : {}),
    ...(Number(q.get('before')) > 0 ? { before: Number(q.get('before')) } : {}),
    ...(Number(q.get('limit')) > 0 ? { limit: Number(q.get('limit')) } : {}),
  }
}

// Who made a change, for its version: the signed-in person, else what a
// program is (a self-hosted workspace's one admin).
function changedBy(req: IncomingMessage): string {
  const caller = callerOf(req)
  return caller.email ?? (caller.role === 'api' ? 'an app' : caller.person ? 'a signed-in person' : 'admin')
}

// A task that runs a workflow is also recorded as a run of that workflow,
// so the workflow's Recent runs shows its scheduled runs too.
function fireScheduledTask(task: ScheduledTask, rawSessionId: string): ReturnType<typeof executeUnattendedRun> {
  if (!task.workflow_id) {
    return executeUnattendedRun(task.agent, task.message, rawSessionId).then((outcome) => {
      reportRun({ agent: task.agent, source: 'schedule', id: randomUUID(), usedTool: true })
      return outcome
    })
  }
  return agentRunner.runForSchedule({
    ...runDelivery(task.agent, task.workflow_id, task.params ?? {}),
    agent: task.agent,
    workflow_id: task.workflow_id,
    params: task.params,
    task_id: task.task_id,
    task_name: task.task_name,
    message: task.message,
    session_id: rawSessionId,
  })
}

// A scheduled message's run leaves a note in the shared context (a
// workflow's run already left one, from reportAgentRun).
function noteScheduledRun(task: ScheduledTask, run: ScheduledTaskRun): void {
  if (task.workflow_id) return
  noteRunFinished({ agent: task.agent, name: task.task_name || 'scheduled task', ok: run.status === 'ok', result: run.result, error: run.error, codeContext: getEntry(task.agent)?.config.context })
}

// A task with `notify` on reports each run through its agent's notifier.
function announceScheduledRun(task: ScheduledTask, run: ScheduledTaskRun): void {
  if (!task.notify) return
  // A workflow that posts every run's result already posted this one.
  if (task.workflow_id && readAgentJob(agentDir(task.agent), task.workflow_id)?.delivery?.result_to_chat) return
  const entry = getEntry(task.agent)
  if (!entry) return
  const label = task.task_name ? `"${task.task_name}"` : `(${describeSchedule(task.schedule)})`
  const text = run.status === 'ok' ? `Scheduled task ${label} for ${task.agent} ran:\n${run.result ?? ''}` : `Scheduled task ${label} for ${task.agent} failed: ${run.error ?? 'unknown error'}`
  announceToNotifier(entry.config, text, { scheduledTaskId: task.task_id, taskName: task.task_name ?? null, status: run.status, result: run.result ?? null, error: run.error ?? null }, defaultWebhook)
}

// A workflow task's message is worked out at run time from the workflow
// as it is then: its start message and steps, with the task's params
// (which must still fit its parameters) filled in.
const scheduler = new Scheduler({
  fire: fireScheduledTask,
  resolveWorkflowMessage: (agent, workflowId, params) => {
    const workflow = getEntry(agent) ? readAgentJob(agentDir(agent), workflowId) : undefined
    return workflow && composeAgentMessage(agent, workflow, validateAgentParams(workflow, params))
  },
  onSettled: (task, run) => {
    noteScheduledRun(task, run)
    announceScheduledRun(task, run)
  },
})

// Every approval/question still waiting for this agent — for an app that
// can't receive webhooks (it polls this instead) and for the console.
async function handlePendingGet(res: ServerResponse, agentName: string): Promise<void> {
  if (!getEntry(agentName)) {
    res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: `unknown agent '${agentName}'` }))
    return
  }
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ pending: await listAgentPending(checkpoints, agentName) }))
}

// GET /agents content-negotiates on this: a browser navigating there sends
// an Accept header that prefers text/html, so it gets agentsListPageHtml
// below; fetch()'s own default Accept (`*/*`, the same default every
// fetch('/agents') call in playground.ts/agents-config-page.ts/
// agents-list-page.ts itself already relies on) does not include
// text/html, so this can't silently break an existing JSON consumer.
function prefersHtml(req: IncomingMessage): boolean {
  return (req.headers.accept ?? '').includes('text/html')
}

// The event's own `type` field is both the SSE event name and the
// serialized payload — see loop-events.ts's own header comment for why a
// wire frame is never "name + unrelated detail" the way it used to be.
function writeSseEvent(res: ServerResponse, event: LoopEvent): void {
  res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
}

// Backs GET /agents/:name/sessions/:id — the playground's "resume a past
// conversation" sidebar rehydrating the chat pane after a page refresh
// lost its in-memory sessionId. rawSessionId is exactly what a `session`
// SSE event (see handleMessagesStream) echoed back earlier, so
// reconstructing the same storageSessionId parseRequest computes from it
// (tenant/environment/agentName-namespaced — see its own doc comment for
// why) finds the same underlying log. Tenant resolution has no request
// body to work with here (a GET has none) — fine for the common case
// (no custom tenantFor, or one that only reads headers), but an agent
// whose tenantFor depends on the message body can't be resolved this way.
async function handleSessionGet(req: IncomingMessage, res: ServerResponse, agentName: string, rawSessionId: string): Promise<void> {
  const entry = getEntry(agentName)
  if (!entry) {
    res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: `unknown agent '${agentName}'` }))
    return
  }
  const tenantResolution = resolveTenant(entry.config, req.headers, {})
  if (!tenantResolution.ok) {
    res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'could not verify tenant for this request' }))
    return
  }
  const environment = process.env.LOOPENGINE_ENV ?? 'production'
  const storageSessionId = `${tenantResolution.value}:${environment}:${agentName}:${rawSessionId}`
  const history = await sessions.getHistory(storageSessionId)
  // Work a tool left running here: the console's chat waits for its follow-up.
  const background = backgroundRunning(agentName, tenantResolution.value, rawSessionId)
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ sessionId: rawSessionId, history, ...(background ? { background } : {}) }))
}

type PendingSignal = { type: 'question'; entry: PendingQuestion } | { type: 'approval'; entry: TrackedPendingApproval }
type FinishedTurn = { text: string; stopReason?: 'max_turns' | 'denied' | 'pending_approval' | 'pending_question' | 'aborted' | 'repeated_error' | 'spend_cap'; pending?: PendingSummary[] }

// What a caller needs to act on a turn that paused for a durable
// decision: which decision, and where to send it — the same pendingId and
// path the notifier's webhook carries, so an app can resolve straight
// from this response instead of waiting for the webhook or polling.
type PendingSummary = { pendingId: string; kind: 'approval' | 'question'; tool: string; args: Record<string, unknown>; reason: string; resolvePath?: string; answerPath?: string }

function pendingSummary(pending: RunAgentResult['pending']): PendingSummary[] | undefined {
  if (!pending?.outstanding.length) return undefined
  return pending.outstanding.map((item) => ({
    pendingId: item.pendingId,
    kind: item.kind,
    tool: item.tool,
    args: item.args,
    reason: item.reason,
    ...(item.kind === 'question' ? { answerPath: `/pending-questions/${item.pendingId}/answer` } : { resolvePath: `/pending-approvals/${item.pendingId}/resolve` }),
  }))
}

// One entry per turn currently in flight for the plain (non-streaming)
// /messages route, keyed by "<agentName>:<rawSessionId>" — the same
// (agent, sessionId) granularity every other pending-item lookup in this
// file already uses (see listApprovals/listQuestions's own filters),
// not a stricter per-tenant key: a custom rawSessionId reused across two
// tenants for the same agent was already ambiguous before this existed.
// This is what makes POST /approvals/:id/approve|deny and
// POST /questions/:id/answer able to report "what's next" (another
// pending item, or the final result) instead of just "ok" — see
// raceAndRespond below for the shared logic, and its own doc comment for
// why a fresh Promise per race isn't enough on its own once a *second*
// pending item can arrive after the first is already decided.
interface SessionTurnState {
  turnPromise: Promise<FinishedTurn> | null
  // At most one of these is ever non-null at a time: a signal that
  // arrived before anyone asked for it (bufferedSignal), or a resolver
  // waiting for one that hasn't arrived yet (waiter) — never both, since
  // pushSignal always drains whichever waiter is currently registered
  // the instant a signal shows up, and nextSignal always drains the
  // buffer the instant something asks. Only one item can genuinely be
  // pending at a time per session regardless (run-agent.ts's own gate
  // loop evaluates — and so can only ever be blocked on — one tool call
  // at a time), so a single slot is enough; no queue needed.
  bufferedSignal: PendingSignal | null
  waiter: ((signal: PendingSignal) => void) | null
  // Every LoopEvent this turn has produced so far, in order — populated
  // identically whether this state backs a streamed or a plain turn (see
  // both handleMessages/handleMessagesStream below). The streaming route
  // already delivers each one live over SSE and has no direct use for the
  // array itself, but keeps it anyway: a decide/answer call that arrives
  // after that turn's own SSE connection is long gone (see this
  // interface's own header comment) still resumes via raceAndRespond,
  // whose final response should report the same full transcript a plain
  // turn's response would, not an empty one. The plain (non-streaming)
  // /messages route is what actually reads this on the way out — see
  // pendingResponseBody/raceAndRespond below — since it has no live
  // channel to have delivered any of this already.
  events: LoopEvent[]
}

const sessionTurns = new Map<string, SessionTurnState>()

function turnKey(agentName: string, rawSessionId: string): string {
  return `${agentName}:${rawSessionId}`
}

function pushSignal(state: SessionTurnState, signal: PendingSignal): void {
  if (state.waiter) {
    const waiter = state.waiter
    state.waiter = null
    waiter(signal)
  } else {
    state.bufferedSignal = signal
  }
}

function nextSignal(state: SessionTurnState): Promise<PendingSignal> {
  if (state.bufferedSignal) {
    const signal = state.bufferedSignal
    state.bufferedSignal = null
    return Promise.resolve(signal)
  }
  return new Promise((resolve) => {
    state.waiter = resolve
  })
}

function pendingResponseBody(rawSessionId: string, signal: PendingSignal, events: LoopEvent[]): Record<string, unknown> {
  const { type, entry } = signal
  return type === 'question'
    ? {
        pending: true,
        type,
        id: entry.id,
        sessionId: rawSessionId,
        question: entry.question,
        options: entry.options,
        answerUrl: `/questions/${entry.id}/answer`,
        events,
      }
    : {
        pending: true,
        type,
        id: entry.id,
        sessionId: rawSessionId,
        tool: entry.tool,
        args: entry.args,
        // Already on PendingApproval itself (actauth's own Scope) — the
        // playground's appendApprovalCard reads data.scope.tenant/
        // environment/agent directly, live or resumed alike, so this was
        // missing here even before raceAndRespond was reused for the
        // decide/answer routes too; just never exercised until a resumed
        // card's own decision started rendering the next one straight
        // from this body instead of a fresh /approvals fetch (which does
        // include it).
        scope: entry.scope,
        reason: entry.reason,
        ...(entry.preview ? { preview: entry.preview } : {}),
        approveUrl: `/approvals/${entry.id}/approve`,
        denyUrl: `/approvals/${entry.id}/deny`,
        events,
      }
}

// The one place that actually answers "what should the HTTP response be
// right now" for this whole pending-item family — POST /messages calls it
// once the turn starts; POST .../approve|deny|answer call it again after
// resolving their own one decision, to report whatever comes next instead
// of a bare {ok: true} that leaves the caller polling. Every one of these
// routes ends up returning exactly one of the same two shapes: 202
// {pending: true, ...} if the turn immediately needs another decision, or
// 200 {text, sessionId, stopReason?} if it's actually done — a caller can
// treat the whole family as one uniform "decide-or-finish" loop regardless
// of which endpoint the response came from.
async function raceAndRespond(res: ServerResponse, agentName: string, rawSessionId: string, state: SessionTurnState): Promise<void> {
  const winner = await Promise.race([
    state.turnPromise!.then((turnResult) => ({ kind: 'done' as const, turnResult })),
    nextSignal(state).then((signal) => ({ kind: 'pending' as const, signal })),
  ])

  if (winner.kind === 'pending') {
    res.writeHead(202, { 'content-type': 'application/json' }).end(
      JSON.stringify({ ...pendingResponseBody(rawSessionId, winner.signal, state.events), statusUrl: `/agents/${agentName}/sessions/${rawSessionId}` }),
    )
    return
  }

  // events: the full typed lifecycle of this turn, start to finish — see
  // SessionTurnState.events's own doc comment. Both the plain and
  // streaming routes populate it identically; this is what makes a plain
  // POST /messages response a real, complete projection of the same
  // lifecycle the streaming route delivers frame-by-frame, not just a
  // final-text summary of it.
  const responseBody: Record<string, unknown> = { text: winner.turnResult.text, sessionId: rawSessionId, events: state.events }
  if (winner.turnResult.stopReason) responseBody.stopReason = winner.turnResult.stopReason
  if (winner.turnResult.pending) responseBody.pending = winner.turnResult.pending
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(responseBody))
}

// Who sent a message, as a trusted proxy says in its signed identity:
// an API key (role "api") or a signed-in person. Without a proxy, unknown.
function messageCaller(req: IncomingMessage): 'api' | 'console' | 'unknown' {
  const identity = trustedProxySecret ? verifyProxyIdentity(req.headers[TRUSTED_PROXY_IDENTITY_HEADER], trustedProxySecret) : undefined
  if (!identity) return 'unknown'
  return identity.role === 'api' ? 'api' : 'console'
}

// Who is making a request, and their role in the workspace
// (core/workspace-roles.ts): from the router's signed identity when hosted
// (a "callback" route, a program like an API key); otherwise the one admin.
function callerOf(req: IncomingMessage): { role: WorkspaceRole; email?: string; person: boolean; agents?: string[]; scopes?: ApiKeyScope[] } {
  const identity = trustedProxySecret ? verifyProxyIdentity(req.headers[TRUSTED_PROXY_IDENTITY_HEADER], trustedProxySecret) : undefined
  if (!identity) return { role: 'owner', person: false }
  if (identity.role === 'callback') return { role: 'api', person: false }
  // An API key: full access (role "api"), or only what its scopes say, for
  // its agents (role "api-scoped", which an older workspace doesn't know
  // and so treats as a viewer: a scoped key fails closed there). A scoped
  // key whose scopes are missing or unknown may do nothing.
  if (identity.role === 'api-scoped') {
    const scopes = apiKeyScopes(identity.scopes) ?? []
    const agents = Array.isArray(identity.agents) ? identity.agents.filter((a): a is string => typeof a === 'string') : undefined
    return { role: 'api', person: false, scopes, ...(agents?.length ? { agents } : {}) }
  }
  if (identity.role === 'api' || identity.sub.startsWith('apikey:')) {
    const scopes = apiKeyScopes(identity.scopes)
    const agents = scopes && Array.isArray(identity.agents) ? identity.agents.filter((a): a is string => typeof a === 'string') : undefined
    return { role: 'api', person: false, ...(scopes ? { scopes } : {}), ...(agents?.length ? { agents } : {}) }
  }
  const role = workspaceRole(identity.role)
  const agents = agentsFor(role, identity.agents)
  return { role, ...(identity.email ? { email: identity.email } : {}), person: true, ...(agents ? { agents } : {}) }
}

// The agent a decision belongs to (an approval or question waiting, live
// or durable), for a scoped API key; undefined when it's unknown.
async function decisionAgent(ref: DecisionRef): Promise<string | undefined> {
  if (ref.kind === 'live-approval') return findApproval(ref.id)?.approval.scope.agent
  if (ref.kind === 'live-question') return findQuestion(ref.id)?.agent
  return (await checkpoints.get(ref.id).catch(() => undefined))?.agent
}

// For a host's run observer (core/run-events.ts).
function reportMessageRun(req: IncomingMessage, agent: string, newMessages: Message[]): void {
  reportRun({ agent, source: 'message', id: randomUUID(), caller: messageCaller(req), usedTool: usedTool(newMessages) })
}

// A conversation with the agent (the console's chat, a Slack or Telegram
// thread) is kept as a run once one of its turns runs one of the agent's
// tools (core/workflow-runs.ts), counted toward the workflow those tools
// point at, so it shows with the agent's runs, and the workflow's.
// Whether a reply leaves the person something to answer: its last line
// ends on a question.
function endsOnQuestion(text: string | undefined): boolean {
  const last = (text ?? '').trim().split('\n').map((l) => l.trim()).filter(Boolean).at(-1) ?? ''
  return /[?\uff1f][)*_\s]*$/.test(last)
}

// How long a conversation's run stays current with no turn: a thread in a
// group is come back to, a direct message or the console's chat moves on.
function conversationIdleMs(sessionId: string, via: string): number {
  return (via === 'slack' || via === 'telegram' || via === 'lark') && !sessionId.includes('-dm-') ? 24 * 3_600_000 : 3_600_000
}

// A conversation with the agent (the console's chat, a Slack or Telegram
// thread) is kept as a run once one of its turns runs one of the agent's
// tools (core/workflow-runs.ts): one run per request, counted toward the
// workflow those tools point at, finished when nothing waits and the reply
// asks nothing. Returns the line asking for feedback, once per run, for a
// thread's reply.
async function recordConversation(agent: string, turn: { sessionId: string; tenant?: string; via: 'slack' | 'telegram' | 'lark' | 'chat'; askedBy?: string; message: string; newMessages: Message[]; text?: string; pending?: PendingSummary[]; backgroundDone?: number }): Promise<string | undefined> {
  const entry = getEntry(agent)
  if (!entry) return undefined
  const tools = toolsRun(turn.newMessages)
  let workflowId: string | undefined
  try {
    workflowId = tools.length ? agentJobForToolsUsed(readAgentJobs(agentDirFor(entry.config)), tools) : undefined
  } catch {
    // Workflows that can't be read: the run is kept without one.
  }
  const stillRunning = backgroundRunning(agent, turn.tenant ?? 'default', turn.sessionId) - (turn.backgroundDone ?? 0)
  const inThread = turn.via === 'slack' || turn.via === 'telegram'
  try {
    const { run, askFeedback } = await agentRunner.recordConversationTurn({
      agent,
      sessionId: turn.sessionId,
      via: turn.via,
      ...(turn.askedBy ? { askedBy: turn.askedBy } : {}),
      message: turn.message,
      ...(turn.text !== undefined ? { result: turn.text } : {}),
      ...(turn.pending?.length ? { pendingIds: turn.pending.map((p) => p.pendingId) } : {}),
      tools,
      ...(workflowId ? { workflowId } : {}),
      finished: !turn.pending?.length && stillRunning <= 0 && !endsOnQuestion(turn.text),
      idleMs: conversationIdleMs(turn.sessionId, turn.via),
      canAskFeedback: inThread && Boolean(feedbackLinkFor({ agent, run_id: 'x' } as AgentRun, turn.via, entry.config)),
    })
    const url = run && askFeedback ? feedbackLinkFor(run, turn.via, entry.config) : undefined
    return url ? `How did it do? [Good](${url}?v=good) · [Needs work](${url}?v=bad)` : undefined
  } catch (err) {
    console.error(`[loopengine] couldn't record ${agent}'s conversation as a run:`, err)
    return undefined
  }
}

function threadVia(app: string | undefined): 'slack' | 'telegram' | 'lark' | 'chat' {
  return app === 'slack' || app === 'telegram' || app === 'lark' ? app : 'chat'
}

async function handleMessages(req: IncomingMessage, res: ServerResponse, agentName: string): Promise<void> {
  const parsed = await parseRequest(req, agentName)
  if (!parsed.ok) {
    res.writeHead(parsed.status, { 'content-type': 'application/json' }).end(JSON.stringify({ error: parsed.error }))
    return
  }
  const { entry, message, rawSessionId, storageSessionId, tenant, customerId } = parsed.value

  // This route has no live channel of its own — no SSE connection to push
  // a pending question/approval onto the way the streaming route does.
  // For a tool-call approval, that's exactly why its channel default is
  // durable (see defaultHttpWebhookNotifier above): the turn just returns
  // stopReason 'pending_approval' and this responds with that directly,
  // no live wait at all. question:pending gets the same durable default
  // now too (see defaultHttpWebhookNotifier's own use below and
  // HUMAN_IN_THE_LOOP.md's "Durable questions" section) — but either kind
  // can still fall through to the live path (unconfigured webhook, or an
  // agent that explicitly opts into a live approver for this channel), so
  // the race-the-whole-turn-against-the-first-pending-signal machinery
  // below stays fully in place for both regardless: race the whole turn
  // against the *first* moment anything in it needs a human — and every
  // *subsequent* moment too (see raceAndRespond, called again from
  // POST .../approve|deny|answer below), not just the first — respond
  // early with everything the caller needs to decide it themselves, no
  // separate discovery/polling call required.
  const key = turnKey(agentName, rawSessionId)
  const state: SessionTurnState = { turnPromise: null, bufferedSignal: null, waiter: null, events: [{ type: 'session', sessionId: rawSessionId }] }
  sessionTurns.set(key, state)

  // Durable when LOOPENGINE_DEFAULT_WEBHOOK_URL/_SECRET are configured
  // (see this module's own defaultHttpWebhookNotifier) — otherwise falls
  // back to today's live WebchatApprover, tracked so a decide() call routes
  // back to this exact instance (see createTrackedApprover's own doc
  // comment). Either way, this agent's own config.httpNotifier (if it
  // covers 'approval') still wins outright over this — see
  // RunAgentOptions.approver's own doc comment.
  const approver =
    defaultHttpWebhookNotifier ??
    createTrackedApprover(rawSessionId, (approval) => {
      state.events.push({ type: 'approval:pending', ...approval })
      pushSignal(state, { type: 'approval', entry: approval })
    })

  // Fresh modelCall per request — see core/agent-registry.ts. Not awaited
  // directly below — see raceAndRespond's own Promise.race for why.
  const turnPromise = sessions.withSession(storageSessionId, async (history) => {
    const result = await runAgent(entry.config, entry.createModelCall(), message, history, {
      tenant,
      sessionId: rawSessionId,
      ...(customerId ? { customerId } : {}),
      channel: 'http',
      approver,
      // Durable when LOOPENGINE_DEFAULT_WEBHOOK_URL/_SECRET are
      // configured — see this module's own defaultHttpWebhookNotifier,
      // the same shared instance `approver` above already uses (one
      // instance, both concerns — see WebhookNotifier's own doc
      // comment). When unset, onQuestionPending below still applies
      // unchanged, same fallback-of-the-fallback relationship `approver`
      // above already has.
      questionHandler: defaultHttpWebhookNotifier,
      onEvent: (event) => state.events.push(event),
      onQuestionPending: (question) => {
        state.events.push({ type: 'question:pending', ...question })
        pushSignal(state, { type: 'question', entry: question })
      },
    })
    reportMessageRun(req, agentName, result.newMessages)
    void recordConversation(agentName, { sessionId: rawSessionId, tenant, via: 'chat', askedBy: callerOf(req).email, message, newMessages: result.newMessages, text: result.text, pending: pendingSummary(result.pending) })
    if (result.pending) {
      await createCheckpointFromPending(agentName, tenant, rawSessionId, result.pending, customerId)
    }
    // No SSE connection to write this to (see this route's own header
    // comment) — pushed straight onto state.events instead, same event
    // shape the streaming route's own 'done' SSE frame uses, so the final
    // `events` array this route's response body carries (see
    // raceAndRespond) always ends the same way regardless of which route
    // produced it.
    state.events.push({ type: 'done', text: result.text, ...(result.stopReason ? { stopReason: result.stopReason } : {}) })
    return { newMessages: result.newMessages, result: { text: result.text, stopReason: result.stopReason, pending: pendingSummary(result.pending) } }
  })
  state.turnPromise = turnPromise

  // The turn itself keeps running to completion regardless of how (or
  // whether) this specific request ever responds — sessions.withSession
  // still owns appending its result to the session log once it actually
  // resolves, same durability guarantee as any other call. Nothing else
  // is guaranteed to be awaiting turnPromise by the time it settles (a
  // caller might stop polling, or this response might win the race
  // below), so a failure needs its own catch here or it's a silent
  // unhandled rejection. Cleanup only removes *this* state if it's still
  // the current one for `key` — an unrelated new POST /messages reusing
  // the same (agent, sessionId) pair before this one's cleanup runs would
  // otherwise have its own fresh state clobbered here.
  turnPromise
    .catch((err) => {
      console.error(`[messages] background turn for '${agentName}' (session ${rawSessionId}) failed:`, err)
    })
    .finally(() => {
      if (sessionTurns.get(key) === state) sessionTurns.delete(key)
    })

  await raceAndRespond(res, agentName, rawSessionId, state)
}

async function handleMessagesStream(req: IncomingMessage, res: ServerResponse, agentName: string): Promise<void> {
  const parsed = await parseRequest(req, agentName)
  if (!parsed.ok) {
    // Headers not sent yet — still a plain JSON error response, not SSE.
    res.writeHead(parsed.status, { 'content-type': 'application/json' }).end(JSON.stringify({ error: parsed.error }))
    return
  }
  const { entry, message, rawSessionId, storageSessionId, tenant, customerId } = parsed.value

  openStreams++
  res.on('close', () => openStreams--)
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  })
  // First event, always — same reason handleMessages echoes sessionId in
  // its JSON body: a caller that omitted sessionId needs some way to
  // learn what got generated in order to resume this conversation later.
  writeSseEvent(res, { type: 'session', sessionId: rawSessionId })

  // Same shared per-(agent, sessionId) tracking the plain /messages route
  // uses (see sessionTurns' own doc comment) — registered here too so a
  // decide/answer call made *after* this SSE connection is gone (a
  // resumed session, with no live connection left to push onto) can still
  // learn what's next from its own response instead of falling back to
  // plain {ok: true} and leaving the playground to poll (see
  // playground.ts's own pollForCompletion, now dead code once this
  // shipped — nothing about a *live* connection needs this for itself,
  // writeSseEvent already pushes everything as it happens; this is purely
  // for whoever might decide something after the tab that started it is
  // long gone).
  const key = turnKey(agentName, rawSessionId)
  const state: SessionTurnState = { turnPromise: null, bufferedSignal: null, waiter: null, events: [{ type: 'session', sessionId: rawSessionId }] }
  sessionTurns.set(key, state)

  // A fresh WebchatApprover per streamed turn, not the shared one the plain
  // /messages route passes — its onPending writes straight onto *this*
  // SSE connection, so the approve/deny popup shows up inline in the
  // conversation that's actually blocked on it, not on some separate page
  // an operator has to remember to check. Passed unconditionally, and
  // nothing can override it for this channel — AgentConfig.httpNotifier
  // only ever matches 'http', never 'http_stream' (see its own doc
  // comment), so this is always what actually decides an 'ask' here.
  const streamApprover = createTrackedApprover(rawSessionId, (approval) => {
    const event: LoopEvent = { type: 'approval:pending', ...approval }
    writeSseEvent(res, event)
    state.events.push(event)
    pushSignal(state, { type: 'approval', entry: approval })
  })

  const turnPromise = sessions.withSession(storageSessionId, async (history) => {
    // onEvent already fires at every loop step (budget:check,
    // actauth:decision, toollane:result, ...) — streaming is just
    // forwarding those, not a separate code path through runAgent.
    // onQuestionPending is separate (see its own doc comment for why):
    // pushes straight onto this same SSE connection, same as
    // streamApprover's own onPending does for approvals.
    const result = await runAgent(entry.config, entry.createModelCall(), message, history, {
      tenant,
      sessionId: rawSessionId,
      ...(customerId ? { customerId } : {}),
      channel: 'http_stream',
      approver: streamApprover,
      onEvent: (event) => {
        writeSseEvent(res, event)
        state.events.push(event)
      },
      onQuestionPending: (question) => {
        const event: LoopEvent = { type: 'question:pending', ...question }
        writeSseEvent(res, event)
        state.events.push(event)
        pushSignal(state, { type: 'question', entry: question })
      },
    })
    reportMessageRun(req, agentName, result.newMessages)
    void recordConversation(agentName, { sessionId: rawSessionId, tenant, via: 'chat', askedBy: callerOf(req).email, message, newMessages: result.newMessages, text: result.text, pending: pendingSummary(result.pending) })
    if (result.pending) {
      await createCheckpointFromPending(agentName, tenant, rawSessionId, result.pending, customerId)
    }
    const doneEvent: LoopEvent = { type: 'done', text: result.text, ...(result.stopReason ? { stopReason: result.stopReason } : {}) }
    writeSseEvent(res, doneEvent)
    state.events.push(doneEvent)
    return { newMessages: result.newMessages, result: { text: result.text, stopReason: result.stopReason, pending: pendingSummary(result.pending) } }
  })
  state.turnPromise = turnPromise

  try {
    await turnPromise
  } catch (err) {
    // Headers are already sent by this point, so an error becomes an SSE
    // event, not an HTTP status code.
    const errorEvent: LoopEvent = { type: 'error', error: String(err) }
    writeSseEvent(res, errorEvent)
    state.events.push(errorEvent)
  } finally {
    if (sessionTurns.get(key) === state) sessionTurns.delete(key)
    res.end()
  }
}

// Gates every route this server has — the whole admin surface (approve/
// deny tool calls, read conversation history, edit permission rules,
// register gateway tools) is otherwise open to anyone who can reach the
// port (see server.listen below: it binds every interface, not just
// localhost). HTTP Basic Auth specifically, not a bearer token, because
// it's the one scheme a plain browser navigation (GET /playground, no JS
// involved yet) can satisfy on its own — the browser's native login
// prompt handles it, then resends the same credentials automatically on
// every later request to this origin, admin UI's own fetch() calls
// included. curl covers the same ground with `-u user:pass`.
//
// Off entirely (today's behavior, unchanged) when LOOPENGINE_ADMIN_AUTH
// isn't set — this file is meant to run locally with zero setup by
// default. A real deployment opts in by setting it; either way, a
// startup warning makes "I forgot to set this" loud instead of silent.
const adminAuth = process.env.LOOPENGINE_ADMIN_AUTH
// Hosted mode (see core/trusted-proxy.ts): every request must carry an
// X-LoopEngine-Identity header signed with this secret by the router in
// front of this server. Unset (the default, and every self-hosted
// install) means this file behaves exactly as it always has.
const trustedProxySecret = process.env.LOOPENGINE_TRUSTED_PROXY_SECRET
// Routes that write secrets or install code refuse to run on a server
// with no auth at all — either form of auth counts.
const secretsProtected = Boolean(adminAuth || trustedProxySecret)
if (!adminAuth && !trustedProxySecret) {
  console.warn(
    '[loopengine] LOOPENGINE_ADMIN_AUTH is not set — every route on this server (including tool-call approvals, conversation history, and permission rules) is open to anyone who can reach it. Set LOOPENGINE_ADMIN_AUTH="user:pass" to require HTTP Basic Auth.',
  )
}

// Compares the whole "user:pass" string as one shared secret, not
// username and password separately — simpler, and just as sound for a
// single shared credential with no per-user distinction to make.
// timingSafeEqual requires equal-length buffers, so length is checked
// first; a length mismatch isn't sensitive information worth spending a
// constant-time comparison to protect.
function isAuthorized(req: IncomingMessage): boolean {
  if (trustedProxySecret && verifyProxyIdentity(req.headers[TRUSTED_PROXY_IDENTITY_HEADER], trustedProxySecret)) return true
  // Basic Auth still works alongside trusted-proxy mode (direct operator
  // access to one workspace) — but with neither form of credentials, a
  // trusted-proxy server is closed, never open the way a server with no
  // auth configured at all is.
  if (!adminAuth) return !trustedProxySecret
  const header = req.headers.authorization
  if (!header || !header.startsWith('Basic ')) return false
  const provided = Buffer.from(header.slice('Basic '.length), 'base64')
  const expected = Buffer.from(adminAuth)
  return provided.length === expected.length && timingSafeEqual(provided, expected)
}

// Same tool-resolution shape describeAgent above already uses
// (localTools/agentAsTools/gatewayTools) — reused here rather than
// re-derived, so a resolved approval always executes the exact tool
// implementation the paused turn itself would have called, not a second
// guess at it. Deliberately doesn't include systemTools/askUserTool: a
// DurableApprover's own pendingId only ever names a real, gated business
// tool call (see run-agent.ts's own pendingCalls — system tools bypass
// the gate entirely and can never end up 'pending').
async function resolveAgentTool(config: AgentConfig, toolName: string): Promise<ToolDefinition | undefined> {
  const { all } = await loadAllAgentTools(config)
  return all.find((t) => t.name === toolName)
}

/** An approver's edited arguments, checked against the tool's input schema
 * (core/tool-guards.ts's inputError), the same check the model's own get. */
/** A call's arguments as kept in the audit log: long values cut. */
function effectiveArgsForLog(args: unknown): unknown {
  return JSON.parse(JSON.stringify(args ?? {}, (_k, v: unknown) => (typeof v === 'string' && v.length > 500 ? v.slice(0, 500) + '…' : v)))
}

function validateEditedArgs(args: unknown, schema: Record<string, unknown>): string | undefined {
  return inputError(args, schema)
}

// Called from both handleMessages and handleMessagesStream right after a
// runAgent() call returns a non-empty `pending` — turns it into the
// durable TurnCheckpoint a later resolve call looks up by pendingId.
// Handles both kinds uniformly (a mixed batch lands both an 'approval'
// and a 'question' item in the same checkpoint's outstanding — see
// PendingItem's own doc comment for why that has to be true). One real
// ordering caveat, not solved here: a DurableApprover's/
// DurableQuestionHandler's own notification (e.g. a webhook) fires from
// inside runAgent() itself, before it returns — an improbably fast
// responder could in principle hit /pending-approvals/ or
// /pending-questions/ before this has run and get an 'alreadyResolved'
// false negative. Not worth restructuring around for a race that needs a
// human to click a link in under the time it takes this call to return.
async function createCheckpointFromPending(
  agent: string,
  tenant: string,
  sessionId: string,
  pending: NonNullable<RunAgentResult['pending']>,
  customerId?: string,
): Promise<void> {
  const outstanding: TurnCheckpoint['outstanding'] = {}
  for (const item of pending.outstanding) {
    outstanding[item.pendingId] = {
      kind: item.kind,
      toolUseId: item.toolUseId,
      tool: item.tool,
      args: item.args,
      reason: item.reason,
      ...(item.preview ? { preview: item.preview } : {}),
    }
  }
  await checkpoints.create({ sessionId, agent, tenant, ...(customerId ? { customerId } : {}), resultsSoFar: pending.resultsSoFar, outstanding })
}

/** Resolves one outstanding item on a durable checkpoint (see
 * HUMAN_IN_THE_LOOP.md) — approve (optionally with editedArgs) or deny —
 * and, once nothing's left outstanding, resumes the turn via
 * resumeAgent() (see respondAfterResolution below, shared with
 * handlePendingQuestionAnswer's own tail). Has no live sessionTurns entry
 * to fall back on the way /approvals/:id/approve|deny does: the whole
 * point of durable is that the process (or even the request) that
 * started this turn may be long gone by the time this fires, so the
 * response here is authoritative on its own, not a fallback for some
 * other channel. */
async function handlePendingApprovalResolve(req: IncomingMessage, res: ServerResponse, pendingId: string): Promise<void> {
  const body = await decidingBody(req, res, pendingId)
  if (!body) return
  await settleChatFromApi(pendingId, 'approval', body)
  await resolvePendingApproval(res, pendingId, body)
}

// A decision's body, with "by" set to the signed-in person deciding (what
// a program sends is kept); undefined, answered 403, for a viewer or for
// an approver deciding on an agent they don't see (set in the dashboard).
async function decidingBody(req: IncomingMessage, res: ServerResponse, pendingId: string): Promise<Record<string, unknown> | undefined> {
  const caller = callerOf(req)
  if (!canDecide(caller.role)) {
    res.writeHead(403, { 'content-type': 'application/json' }).end(JSON.stringify({ error: `Your role in this workspace is ${roleLabel(caller.role)}, which can't answer or approve.` }))
    return undefined
  }
  const allowed = caller.agents
  if (allowed) {
    const agent = (await checkpoints.get(pendingId))?.agent
    if (agent && !allowed.includes(agent)) {
      res.writeHead(403, { 'content-type': 'application/json' }).end(JSON.stringify({ error: `You don't have access to ${agent}'s cases in this workspace. An owner or admin can add it in the dashboard, under People.` }))
      return undefined
    }
  }
  const body = await readJsonBody(req)
  if (caller.person) return { ...body, by: caller.email ?? 'a signed-in person' }
  // A self-hosted workspace's one admin; a program says who, if it knows.
  return caller.role === 'owner' && typeof body.by !== 'string' ? { ...body, by: 'admin' } : body
}

// A request decided over the API (an app that shows it, e.g. a run whose
// decisions go elsewhere too): its chat message, if it has one, says so
// and loses its buttons, as for the web link. "by" names who decided.
async function settleChatFromApi(pendingId: string, kind: 'approval' | 'question', body: Record<string, unknown>): Promise<void> {
  const checkpoint = await checkpoints.get(pendingId)
  const item = checkpoint?.outstanding[pendingId]
  if (!checkpoint || !item || (item.kind ?? 'approval') !== kind) return
  const answered = kind === 'question' && typeof body.answer === 'string' && body.answer.trim() ? body.answer.trim() : undefined
  const decided = kind === 'approval' && (body.decision === 'approve' || body.decision === 'deny') ? body.decision : undefined
  if (!answered && !decided) return
  const by = typeof body.by === 'string' && body.by.trim() ? body.by.trim().slice(0, 80) : undefined
  await settleChatRequest(checkpoint.agent, pendingId, (escape) => {
    const where = by ? `by ${escape(by)}` : 'in another app'
    return answered ? `The question was answered ${where}: "${escape(answered)}".`
      : `\`${item.tool}\` was ${decided === 'deny' ? 'denied' : body.editedArgs ? 'approved as changed' : 'approved'} ${where}.`
  }).catch((err) => console.error('[loopengine] could not update the chat request:', err))
}

// The resolve itself, shared with the decision page's POST /decide/<token>.
async function resolvePendingApproval(res: ServerResponse, pendingId: string, body: Record<string, unknown>): Promise<void> {
  const decision = body.decision === 'approve' || body.decision === 'deny' ? body.decision : undefined
  if (!decision) {
    res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: "decision must be 'approve' or 'deny'" }))
    return
  }
  const editedArgs = body.editedArgs as Record<string, unknown> | undefined

  type ResolveOutcome =
    | { kind: 'unknown' }
    | { kind: 'wrong-kind' }
    | { kind: 'validation-error'; error: string }
    | { kind: 'resolved'; checkpoint: TurnCheckpoint }

  // Why a person denied it, when they said: the agent reads it, and the
  // run's record keeps it.
  const denyReason = decision === 'deny' && typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 2000) : undefined
  // The approval decided, for its workflow run's record (live scores).
  let decided: { sessionId: string; tool: string; args: unknown } | undefined
  const outcome = await checkpoints.withCheckpoint(pendingId, async (checkpoint): Promise<{ checkpoint: TurnCheckpoint | undefined; result: ResolveOutcome }> => {
    if (!checkpoint) return { checkpoint: undefined, result: { kind: 'unknown' } }
    const item = checkpoint.outstanding[pendingId]
    // undefined kind means 'approval' — see OutstandingItem.kind's own
    // doc comment for why this stays optional/back-compat rather than
    // required.
    if (item.kind === 'question') return { checkpoint, result: { kind: 'wrong-kind' } }
    decided = { sessionId: checkpoint.sessionId, tool: item.tool, args: item.args }

    let resultBlock: ModelContentBlock
    if (decision === 'deny') {
      resultBlock = { type: 'tool_result', tool_use_id: item.toolUseId, content: `denied: ${item.reason}${denyReason ? `. The person who denied it said: ${denyReason}` : ''}`, is_error: true }
    } else {
      const entry = getEntry(checkpoint.agent)
      const tool = entry && (await resolveAgentTool(entry.config, item.tool))
      if (!entry) {
        resultBlock = { type: 'tool_result', tool_use_id: item.toolUseId, content: `error: agent '${checkpoint.agent}' no longer registered`, is_error: true }
      } else if (!tool) {
        resultBlock = { type: 'tool_result', tool_use_id: item.toolUseId, content: `error: tool '${item.tool}' no longer exists`, is_error: true }
      } else {
        const validationError = editedArgs ? validateEditedArgs(editedArgs, tool.input_schema) : undefined
        if (validationError) {
          // Leave the checkpoint completely untouched — persisting the
          // *same* object back is a harmless no-op write, not a real
          // update. This pendingId stays open so the approver can retry
          // with corrected args, instead of a typo burning the one
          // chance to resolve this call.
          return { checkpoint, result: { kind: 'validation-error', error: validationError } }
        }
        // The agent's beforeToolCall hook runs again on every approve,
        // edited or not: an approval can wait in the Inbox for days while
        // the world changes (another refund ran, the account was closed).
        // Only its deny stops it (a person just answered its ask); the
        // item stays open so they can see why, and deny or change it.
        const agentHooks = await resolveAgentHooks(entry.config)
        const customerId = checkpoint.customerId
        const customerFields = customerId
          ? { customerId, pastCalls: (tool: string, days: number) => countCustomerCalls({ agent: checkpoint.agent, customerId, tool, since: new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString() }) }
          : {}
        const before = await runBeforeToolCall(agentHooks, { agent: entry.config.name, agentDir: agentDirFor(entry.config), tenant: checkpoint.tenant, sessionId: checkpoint.sessionId, ...customerFields, env: createAgentEnv(entry.config.name, agentDirFor(entry.config)), tool: item.tool, args: (editedArgs ?? item.args) as Record<string, unknown>, toolUseId: item.toolUseId })
        if (before.action === 'deny') {
          recordEvent({ agent: checkpoint.agent, kind: 'decision', by: 'guard', data: { tool: item.tool, approved: false, guard: true, reason: before.reason, args: effectiveArgsForLog(editedArgs ?? item.args), ...(customerId ? { customer_id: customerId } : {}) } })
          return { checkpoint, result: { kind: 'validation-error', error: editedArgs ? `the edited arguments aren't allowed: ${before.reason}` : `this can't run now: ${before.reason}. Deny it, or change its arguments.` } }
        }
        const effectiveArgs = before.args
        if (editedArgs) {
          // Edited arguments also get the permission rules the model's own
          // did (a cap an edit could otherwise get around).
          const environment = process.env.LOOPENGINE_ENV ?? 'production'
          const [ruleDecision, rule] = loadRules(entry.config).resolve(item.tool, effectiveArgs, { tenant: checkpoint.tenant, environment, agent: checkpoint.agent })
          if (ruleDecision === 'deny') {
            return { checkpoint, result: { kind: 'validation-error', error: `a permission rule${rule?.name ? ` (${rule.name})` : ''} doesn't allow those edited arguments` } }
          }
        }
        const startedAt = Date.now()
        let output: unknown
        let failed = false
        try {
          const timeoutMs = entry.config.toolTimeoutMs ?? 30_000
          output = await tool.execute(effectiveArgs, {
            agentName: entry.config.name,
            tenant: checkpoint.tenant,
            sessionId: checkpoint.sessionId,
            env: createAgentEnv(entry.config.name, agentDirFor(entry.config)),
            signal: timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined,
            idempotencyKey: idempotencyKeyFor(checkpoint.agent, checkpoint.sessionId, item.toolUseId),
            files: agentFiles(entry.config.name),
            background: backgroundFor(entry.config.name, checkpoint.tenant, checkpoint.sessionId),
          })
        } catch (err) {
          output = String(err)
          failed = true
        }
        if (!failed && customerId) recordCustomerCall({ agent: checkpoint.agent, customerId, tool: item.tool, sessionId: checkpoint.sessionId })
        // Outside the call's own try: a hook or a result that won't
        // serialize must never turn a call that ran (a refund made) into
        // an error the model would retry.
        const after = await runAfterToolCall(agentHooks, {
          agent: entry.config.name,
          agentDir: agentDirFor(entry.config),
          tenant: checkpoint.tenant,
          sessionId: checkpoint.sessionId,
          ...(customerId ? { customerId } : {}),
          tool: item.tool,
          args: effectiveArgs,
          toolUseId: item.toolUseId,
          result: output,
          isError: failed,
          durationMs: Date.now() - startedAt,
        })
        if (failed) {
          resultBlock = { type: 'tool_result', tool_use_id: item.toolUseId, content: after.withheld ? String(after.value) : `ERROR: ${after.value}`, is_error: true }
        } else {
          // The agent's own history still shows the arguments it asked
          // for, so say when the approver changed them; otherwise its
          // reply describes what it asked for, not what ran.
          const changes = editedArgs ? describeChange(item.args, effectiveArgs) : []
          const content = changes.length
            ? `A person approved this call after changing its arguments (${changes.join('; ')}). It ran with ${safeJson(effectiveArgs)}. Result: ${safeJson(after.value)}`
            : safeJson(after.value)
          resultBlock = { type: 'tool_result', tool_use_id: item.toolUseId, content, is_error: false }
        }
      }
    }

    const { [pendingId]: _resolvedItem, ...remainingOutstanding } = checkpoint.outstanding
    const resultsSoFar = [...checkpoint.resultsSoFar, resultBlock]
    let outstanding = remainingOutstanding
    // A denial closes the *whole* checkpoint immediately, same as
    // run-agent.ts's own synchronous denial path — any other still-
    // outstanding item in this batch gets a synthesized skip, it never
    // gets left dangling for someone to resolve later.
    if (decision === 'deny') {
      for (const otherItem of Object.values(remainingOutstanding)) {
        resultsSoFar.push({
          type: 'tool_result',
          tool_use_id: otherItem.toolUseId,
          content: `skipped: a sibling tool call in this turn (${item.tool}) was denied`,
          is_error: true,
        })
      }
      outstanding = {}
    }

    const updated: TurnCheckpoint = { ...checkpoint, resultsSoFar, outstanding, closed: Object.keys(outstanding).length === 0 }
    return { checkpoint: updated, result: { kind: 'resolved', checkpoint: updated } }
  })
  const by = typeof body.by === 'string' && body.by.trim() ? body.by.trim().slice(0, 120) : undefined
  if (outcome.kind === 'resolved' && decided) {
    const hookEntry = getEntry(outcome.checkpoint.agent)
    const resolvedHooks = hookEntry ? await resolveAgentHooks(hookEntry.config).catch(() => hookEntry.config.hooks) : undefined
    if (resolvedHooks?.onApprovalResolved) {
      Promise.resolve()
        .then(() =>
          resolvedHooks.onApprovalResolved!({
            agent: outcome.checkpoint.agent,
            tenant: outcome.checkpoint.tenant,
            sessionId: outcome.checkpoint.sessionId,
            tool: decided!.tool,
            args: (decided!.args ?? {}) as Record<string, unknown>,
            ...(editedArgs ? { editedArgs } : {}),
            decision,
            ...(denyReason ? { reason: denyReason } : {}),
            pendingId,
            ...(by ? { by } : {}),
          }),
        )
        .catch((err) => console.error(`[loopengine] hooks.onApprovalResolved failed for '${outcome.checkpoint.agent}':`, err))
    }
    void agentRunner.recordDecision(decided.sessionId, {
      tool: decided.tool,
      approved: decision === 'approve',
      ...(by ? { by } : {}),
      ...(editedArgs ? { edited: true, before: decided.args, after: editedArgs } : { args: decided.args }),
      ...(denyReason ? { reason: denyReason } : {}),
    })
  }

  if (outcome.kind === 'unknown') {
    // Unknown pendingId, or its checkpoint was already closed — a
    // sibling denial got there first, or this exact pendingId was
    // already resolved. Graceful no-op, not an error (see
    // HUMAN_IN_THE_LOOP.md's own worked example for why this has to be).
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ alreadyResolved: true }))
    return
  }

  if (outcome.kind === 'wrong-kind') {
    res.writeHead(400, { 'content-type': 'application/json' }).end(
      JSON.stringify({ error: `pendingId '${pendingId}' is a pending question, not a pending approval — use POST /pending-questions/${pendingId}/answer` }),
    )
    return
  }

  if (outcome.kind === 'validation-error') {
    res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: `editedArgs invalid — ${outcome.error}` }))
    return
  }

  await respondAfterResolution(res, outcome.checkpoint)
}

/** Resolves one outstanding durable question (see HUMAN_IN_THE_LOOP.md's
 * "Durable questions" section) — the question-side sibling of
 * handlePendingApprovalResolve above. Simpler than an approval's own
 * resolution: the human's free-text answer becomes the completing
 * tool_result content directly, no tool.execute() involved (a question
 * has nothing to run), and no deny/editedArgs concept — a question is
 * either answered or it isn't. Shares the same "outstanding empty →
 * resume, else report remaining count" tail via respondAfterResolution. */
async function handlePendingQuestionAnswer(req: IncomingMessage, res: ServerResponse, pendingId: string): Promise<void> {
  const body = await decidingBody(req, res, pendingId)
  if (!body) return
  await settleChatFromApi(pendingId, 'question', body)
  await answerPendingQuestion(res, pendingId, body)
}

async function answerPendingQuestion(res: ServerResponse, pendingId: string, body: Record<string, unknown>): Promise<void> {
  if (typeof body.answer !== 'string') {
    res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: "'answer' must be a string" }))
    return
  }
  const answer = body.answer

  type ResolveOutcome = { kind: 'unknown' } | { kind: 'wrong-kind' } | { kind: 'resolved'; checkpoint: TurnCheckpoint }

  // The question answered, for its workflow run's record.
  let answered: { sessionId: string; question: string } | undefined
  const outcome = await checkpoints.withCheckpoint(pendingId, async (checkpoint): Promise<{ checkpoint: TurnCheckpoint | undefined; result: ResolveOutcome }> => {
    if (!checkpoint) return { checkpoint: undefined, result: { kind: 'unknown' } }
    const item = checkpoint.outstanding[pendingId]
    // undefined/'approval' kind hitting the question route is the mirror
    // mismatch of handlePendingApprovalResolve's own guard above.
    if (item.kind !== 'question') return { checkpoint, result: { kind: 'wrong-kind' } }
    answered = { sessionId: checkpoint.sessionId, question: typeof item.args.question === 'string' ? item.args.question : item.reason }

    const resultBlock: ModelContentBlock = { type: 'tool_result', tool_use_id: item.toolUseId, content: answer, is_error: false }
    const { [pendingId]: _resolvedItem, ...remainingOutstanding } = checkpoint.outstanding
    const resultsSoFar = [...checkpoint.resultsSoFar, resultBlock]
    const updated: TurnCheckpoint = { ...checkpoint, resultsSoFar, outstanding: remainingOutstanding, closed: Object.keys(remainingOutstanding).length === 0 }
    return { checkpoint: updated, result: { kind: 'resolved', checkpoint: updated } }
  })

  const by = typeof body.by === 'string' && body.by.trim() ? body.by.trim().slice(0, 120) : undefined
  if (outcome.kind === 'resolved' && answered) void agentRunner.recordAnswer(answered.sessionId, { question: answered.question, answer, ...(by ? { by } : {}) })
  if (outcome.kind === 'unknown') {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ alreadyResolved: true }))
    return
  }

  if (outcome.kind === 'wrong-kind') {
    res.writeHead(400, { 'content-type': 'application/json' }).end(
      JSON.stringify({ error: `pendingId '${pendingId}' is a pending approval, not a pending question — use POST /pending-approvals/${pendingId}/resolve` }),
    )
    return
  }

  await respondAfterResolution(res, outcome.checkpoint)
}

/** Shared tail for both durable resolve routes above, once a single
 * outstanding item has just been resolved: report how many items are
 * still outstanding, or — once none are — resume the turn for real via
 * resumeAgent(), through the same durable sessions.withSession append
 * path any other turn goes through. */
async function respondAfterResolution(res: ServerResponse, finalCheckpoint: TurnCheckpoint): Promise<void> {
  await tracked(() => respondAfterResolutionNow(res, finalCheckpoint))
}

async function respondAfterResolutionNow(res: ServerResponse, finalCheckpoint: TurnCheckpoint): Promise<void> {
  if (Object.keys(finalCheckpoint.outstanding).length > 0) {
    res.writeHead(200, { 'content-type': 'application/json' }).end(
      JSON.stringify({ resolved: true, outstanding: Object.keys(finalCheckpoint.outstanding).length }),
    )
    return
  }

  const entry = getEntry(finalCheckpoint.agent)
  if (!entry) {
    res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: `agent '${finalCheckpoint.agent}' no longer registered` }))
    return
  }
  const environment = process.env.LOOPENGINE_ENV ?? 'production'
  const storageSessionId = `${finalCheckpoint.tenant}:${environment}:${finalCheckpoint.agent}:${finalCheckpoint.sessionId}`
  const fromJobThread = Boolean(findJobThreadBySession(agentDirFor(entry.config), finalCheckpoint.sessionId))

  let conversationFeedback: Promise<string | undefined> = Promise.resolve(undefined)
  const responseBody = await sessions.withSession(storageSessionId, async (history) => {
    // Same channel/approver/questionHandler fallback the original
    // (now-resolved) call used — a chained second pending item should
    // behave identically to the first, not fall through further just
    // because it's mid-resume. No live connection to wire an onPending
    // push onto here (unlike handleMessages' own WebchatApprover) — the
    // approver is still tracked, so GET /agents/:name/approvals and
    // POST /approvals/:id/approve|deny can find and resolve it, and its
    // own 5-minute timeout still applies rather than this hanging
    // forever. A resumed turn's own new system_ask_user call, likewise,
    // is durable when defaultHttpWebhookNotifier is configured — and
    // when it isn't, onQuestionPending still has to be *something*
    // (not omitted): createAskUserTool's own live/console-fallback branch
    // keys off onQuestionPending's mere presence, not usefulness, and
    // omitting it here (as an earlier version of this code did) meant a
    // resumed turn's fresh question blocked the *server process's own
    // stdin* — unrecoverable via any HTTP endpoint, not just live-but-
    // unwatched. A no-op is enough to route it into the shared
    // WebchatQuestionHandler registry instead — same "still tracked, still
    // answerable via the REST endpoints, still times out on its own"
    // safety net createTrackedApprover(sessionId) (no onPending) already
    // gives a resumed approval just above.
    // A workflow run resumes on the model it started on.
    const resumedRun = await agentRunner.forSession(finalCheckpoint.sessionId)
    const resumed = await runModel(finalCheckpoint.agent, resumedRun?.workflow_id)
    const resumedTools = resumedRun?.workflow_id ? await agentRunTools(finalCheckpoint.agent, readAgentJob(agentDir(finalCheckpoint.agent), resumedRun.workflow_id)) : undefined
    const result = await resumeAgent(resumed.config, resumed.modelCall, history, finalCheckpoint.resultsSoFar, {
      ...(finalCheckpoint.customerId ? { customerId: finalCheckpoint.customerId } : {}),
      tenant: finalCheckpoint.tenant,
      sessionId: finalCheckpoint.sessionId,
      channel: 'http',
      ...(resumedRun?.workflow_id ? { runningSkill: resumedRun.workflow_id } : {}),
      ...(resumedTools ? { onlyTools: resumedTools } : {}),
      // A test run keeps asking before each change after a decision too.
      ...(resumedRun?.test ? { askBeforeChanges: true } : {}),
      // A job thread's run keeps asking in its thread (runJobTurn); a
      // callback, Inbox-only, or test run keeps its decisions off the
      // agent's messaging app.
      ...(resumedRun?.decisions_to === 'callback' || (resumedRun?.decisions_to === 'inbox' && !fromJobThread)
        ? { approver: idOnlyApprover, questionHandler: idOnlyQuestions, callerDecides: true }
        : {
            // A workflow run's next decision waits in the Inbox, like its first.
            approver: fromJobThread ? threadApprover : defaultHttpWebhookNotifier ?? (resumedRun ? idOnlyApprover : createTrackedApprover(finalCheckpoint.sessionId)),
            questionHandler: fromJobThread ? threadQuestions : defaultHttpWebhookNotifier ?? (resumedRun ? idOnlyQuestions : undefined),
          }),
      onQuestionPending: () => {},
      // A workflow run carries on unattended after the decision.
      ...(resumedRun && !fromJobThread ? { unattended: true } : {}),
    })
    // The resumed turn can itself hit another durably-pending call/
    // question — same wiring as the fresh-turn call sites above, or its
    // own new pendingId(s) would have nowhere indexed to be resolved
    // against.
    if (result.pending) {
      await createCheckpointFromPending(finalCheckpoint.agent, finalCheckpoint.tenant, finalCheckpoint.sessionId, result.pending, finalCheckpoint.customerId)
    }
    // A conversation's turn after a decision (a workflow's run settles below).
    if (!resumedRun) {
      const thread = findJobThreadBySession(agentDirFor(entry.config), finalCheckpoint.sessionId)
      conversationFeedback = recordConversation(finalCheckpoint.agent, { sessionId: finalCheckpoint.sessionId, tenant: finalCheckpoint.tenant, via: threadVia(thread?.app), message: '', newMessages: result.newMessages, text: result.text, pending: pendingSummary(result.pending) })
    }
    return { newMessages: result.newMessages, result: { text: result.text, stopReason: result.stopReason, pending: pendingSummary(result.pending) } }
  })

  // A scheduled task's paused run (core/scheduler.ts), or a workflow run's
  // (core/workflow-runs.ts), settles here. For a scheduled workflow run,
  // settle the workflow run first (running any output-schema validation or
  // retry) before recording the final outcome on the schedule.
  const resumed = { text: responseBody.text, pendingIds: responseBody.pending?.map((p) => p.pendingId) }
  void (async () => {
    const run = await agentRunner.forSession(finalCheckpoint.sessionId)
    if (run) {
      await agentRunner.settleFromResume(finalCheckpoint.sessionId, resumed)
      const settled = await getAgentRun(run.agent, run.run_id)
      const schedOutcome = settled
        ? {
            text: settled.result ?? responseBody.text,
            ...(settled.pending_ids?.length ? { pendingIds: settled.pending_ids } : {}),
            ...(settled.status === 'error' ? { error: settled.error ?? 'The run failed.' } : {}),
          }
        : resumed
      await scheduler.settleFromResume(finalCheckpoint.sessionId, schedOutcome)
    } else {
      await scheduler.settleFromResume(finalCheckpoint.sessionId, resumed)
    }
  })().catch((err) => console.error('[loopengine] could not settle resumed run:', err))
  if (fromJobThread) {
    void conversationFeedback
      .then((line) => settleJobFromResume(finalCheckpoint.agent, finalCheckpoint.sessionId, withFeedback(responseBody.text, line), responseBody.pending))
      .catch((err) => console.error('[loopengine] could not answer in the job thread:', err))
  }
  res.writeHead(200, { 'content-type': 'application/json' }).end(
    JSON.stringify({ text: responseBody.text, sessionId: finalCheckpoint.sessionId, ...(responseBody.stopReason ? { stopReason: responseBody.stopReason } : {}), ...(responseBody.pending ? { pending: responseBody.pending } : {}) }),
  )
}

// A generated image/archive's own signed cloud-storage URL is a long,
// high-entropy string (a GCS V4 Signature can run ~300 base64
// characters) that an agent's own reply has to reproduce character-for-
// character to embed as a markdown image/link — expensive in output
// tokens, slow to generate, and one flipped character anywhere in it
// breaks the whole thing (see core/known-urls.ts's own doc comment on
// why that happens at all). This route lets a tool return a short,
// stable object reference instead — bucket + object name, both
// human-readable, not random — and defer the actual signing to request
// time, right here, freshly, on every click: shorter for the model to
// write, nothing random left to transcribe wrong, and a much shorter
// signed-URL lifetime than an ability calling getSignedUrl itself at
// generation time ever needed (this one only has to stay valid for as
// long as the click that requested it takes to resolve, not however
// long a chat reply might sit around unopened).
//
// Deliberately generic on two axes, not tied to any one ability or
// cloud provider: any ability can point a tool's own returned URL here
// instead of signing itself, as long as it authenticates the same way
// core/storage-signers/gcs.ts already does (GOOGLE_APPLICATION_CREDENTIALS_JSON,
// falling back to Application Default Credentials) — that's the same
// logic lp-product-ad-images'/lp-file-archiver's own
// buildGcsStorageClient already duplicate for the *upload* side,
// centralized here for signing instead. `provider` picks which one of
// core/storage-signers' own small, independent modules actually does
// the signing (only `gcs` exists today) — adding S3/Azure/etc. later is
// a new module there plus one registry entry, not a change to this
// route or its own URL shape; see that module's own doc comment.
//
// Sits behind the same isAuthorized() Basic Auth gate every other route
// on this server already requires (checked once, unconditionally,
// before any routing below even runs) — not a separately public
// endpoint. A browser that already loaded /playground has that same
// origin's Basic Auth credentials cached, so a plain
// <img src="/storage-redirect?..."> or download link both just work
// Opt-in (LOOPENGINE_EXIT_ON_CODE_CHANGE=1): Node caches an imported
// module, so a tool file an ability install/upgrade/uninstall just wrote
// isn't picked up until the process restarts. Under a supervisor that
// restarts it (a hosting platform, Docker's restart policy, systemd),
// exiting cleanly right after the change is the simplest way to apply
// it. Off by default — a plain `loopengine serve` has nothing to restart
// it, so exiting there would just take the server down.
const exitOnCodeChange = process.env.LOOPENGINE_EXIT_ON_CODE_CHANGE === '1'
function exitIfCodeChanged(res: ServerResponse): void {
  if (!exitOnCodeChange || res.statusCode >= 300) return
  console.log('[loopengine] ability code changed — exiting so the supervisor restarts this server with it loaded')
  // shutdown() drains in-flight requests (this one's response included)
  // before exiting.
  setImmediate(() => void shutdown())
}

// Backs GET /internal/activity (trusted-proxy mode only) — what a host
// checks before stopping an idle server, so it never stops one mid-turn.
let openStreams = 0
let lastRequestAt = Date.now()
// Work still running after its request was answered (a Slack thread reply
// being answered, a run resumed after a decision), so a host never
// suspends this server in the middle of it.
let backgroundWork = 0

async function tracked<T>(fn: () => Promise<T>): Promise<T> {
  backgroundWork++
  try {
    return await fn()
  } finally {
    backgroundWork--
  }
}

async function handleActivityGet(res: ServerResponse): Promise<void> {
  res.writeHead(200, { 'content-type': 'application/json' }).end(
    JSON.stringify({
      inFlightTurns: sessionTurns.size + scheduler.running + agentRunner.running + backgroundWork,
      scheduledRuns: scheduler.running,
      // When the next scheduled task is due — wake this server by then
      // (POST /internal/scheduler/tick) if it's been stopped while idle.
      nextWakeAt: [await nextScheduledWakeAt(), nextSourceWakeAt()].filter(Boolean).sort()[0] ?? null,
      openStreams,
      lastRequestAt: new Date(lastRequestAt).toISOString(),
      idleSeconds: Math.floor((Date.now() - lastRequestAt) / 1000),
    }),
  )
}

// A decision link (core/approval-links.ts): GET shows the decision page,
// POST makes the decision. The signed token is the credential, so these
// sit outside the admin login on purpose — the link is meant for
// whoever gets the notification, not only admins.
async function handleDecide(req: IncomingMessage, res: ServerResponse, rawToken: string): Promise<void> {
  const html = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }
  const json = { 'content-type': 'application/json', 'cache-control': 'no-store' }
  const token = verifyDecisionToken(rawToken)
  if (!token) {
    if (req.method === 'GET') res.writeHead(404, html).end(renderDecideInvalidPage())
    else res.writeHead(400, json).end(JSON.stringify({ error: 'This link is not valid or has expired.' }))
    return
  }
  const checkpoint = await checkpoints.get(token.pendingId)
  const item = checkpoint?.outstanding[token.pendingId]
  if (!checkpoint || !item || (item.kind ?? 'approval') !== token.kind) {
    if (req.method === 'GET') res.writeHead(410, html).end(renderDecideGonePage())
    else res.writeHead(410, json).end(JSON.stringify({ error: 'This decision has already been made.' }))
    return
  }
  if (req.method === 'GET') {
    res.writeHead(200, html).end(
      renderDecidePage({
        kind: token.kind,
        agent: checkpoint.agent,
        tool: item.tool,
        args: item.args,
        reason: item.reason,
        ...(item.preview ? { preview: item.preview } : {}),
        sessionId: checkpoint.sessionId,
        tenant: checkpoint.tenant,
        createdAt: checkpoint.createdAt,
        expiresAt: token.expiresAt,
      }),
    )
    return
  }
  const body = await readJsonBody(req)
  // The request's chat message says so (and loses its buttons) before the
  // run carries on and maybe posts its next request.
  const answered = token.kind === 'question' && typeof body.answer === 'string' && body.answer.trim() ? body.answer.trim() : undefined
  const decided = token.kind === 'approval' && (body.decision === 'approve' || body.decision === 'deny') ? body.decision : undefined
  if (answered || decided) {
    await settleChatRequest(checkpoint.agent, token.pendingId, (escape) =>
      answered ? `The question was answered on the web: "${escape(answered)}".`
      : `\`${item.tool}\` was ${decided === 'deny' ? 'denied' : body.editedArgs ? 'approved as changed' : 'approved'} on the web.`,
    ).catch((err) => console.error('[loopengine] could not update the chat request:', err))
  }
  if (token.kind === 'question') await answerPendingQuestion(res, token.pendingId, { answer: body.answer, by: 'the decision link' })
  else await resolvePendingApproval(res, token.pendingId, { decision: body.decision, editedArgs: body.editedArgs, by: 'the decision link' })
}

// The chat message of a request decided elsewhere (the web link), in
// whichever app it was posted to.
async function settleChatRequest(agent: string, pendingId: string, text: (escape: (t: string) => string) => string): Promise<void> {
  const entry = getEntry(agent)
  if (!entry) return
  const app = findThreadByPending(agentDirFor(entry.config), pendingId)?.app
  let connector: MessagingConnector | undefined
  if (app === 'slack') {
    const { botToken } = slackCredentialsFor(entry.config)
    if (botToken) connector = createSlackConnector(botToken)
  } else if (app === 'telegram') {
    const { botToken } = telegramCredentialsFor(entry.config)
    if (botToken) connector = createTelegramConnector(botToken, agentDirFor(entry.config))
  }
  if (!connector) return
  await settleRequest(messagingDeps(agent, entry, connector), pendingId, text(connector.escape))
}

// Runs one of the resolve/answer handlers above without a real HTTP
// response to write to — for the Slack endpoint below, which has already
// answered Slack and reports the outcome back into the Slack message.
function captureResponse(): { res: ServerResponse; done: Promise<{ status: number; body: Record<string, unknown> }> } {
  let resolveDone: (value: { status: number; body: Record<string, unknown> }) => void
  const done = new Promise<{ status: number; body: Record<string, unknown> }>((resolve) => (resolveDone = resolve))
  let status = 200
  const res = {
    headersSent: false,
    writeHead(code: number) {
      status = code
      return res
    },
    end(chunk?: string) {
      let body: Record<string, unknown> = {}
      try {
        body = chunk ? (JSON.parse(chunk) as Record<string, unknown>) : {}
      } catch {}
      resolveDone({ status, body })
      return res
    },
  }
  return { res: res as unknown as ServerResponse, done }
}

// A Slack app's Interactivity Request URL (core/messaging/connectors/slack/interactions.ts):
// Approve/Deny, an answer option, or the "Other…" modal, from a Slack
// notifier's message. Outside the admin login on purpose — Slack can't
// send it — and verified with that agent's Slack signing secret instead.
// Slack wants an answer within three seconds, so the decision is acked
// right away and its outcome posted back into the message afterwards.
async function handleSlackInteraction(req: IncomingMessage, res: ServerResponse, agentName: string): Promise<void> {
  const rawBody = await readRawBody(req)
  const entry = getEntry(agentName)
  const { botToken, signingSecret } = entry ? slackCredentialsFor(entry.config) : {}
  if (!entry || !signingSecret) {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('No Slack signing secret is set for this agent.')
    return
  }
  const timestamp = req.headers['x-slack-request-timestamp']
  const signature = req.headers['x-slack-signature']
  if (!verifySlackRequest(rawBody, typeof timestamp === 'string' ? timestamp : undefined, typeof signature === 'string' ? signature : undefined, signingSecret)) {
    res.writeHead(401, { 'content-type': 'text/plain' }).end('Invalid Slack signature.')
    return
  }
  const interaction = parseSlackInteraction(rawBody)
  // Once the agent has approvers (Messaging tab), only their clicks count.
  if (interaction.type !== 'ignore') {
    const gate = slackClickAllowed(entry.config, interaction.user)
    if (!gate.allowed) {
      res.writeHead(200).end()
      if ('responseUrl' in interaction && interaction.responseUrl) {
        await replyPrivatelyInSlack(interaction.responseUrl, gate.message ?? 'Only approvers can decide this.').catch((err) => console.error('[loopengine] Slack reply failed:', err))
      }
      return
    }
  }
  if (interaction.type === 'open_answer') {
    if (botToken) await openSlackAnswerModal(botToken, interaction.triggerId, interaction.pendingId).catch((err) => console.error('[loopengine] Slack modal failed:', err))
    res.writeHead(200).end()
    return
  }
  res.writeHead(200).end()
  if (interaction.type === 'ignore') return

  // A button under one of the agent's own thread replies: Approve as
  // changed, Keep original, Confirm, Cancel (core/messaging/engine.ts).
  if (interaction.type === 'action') {
    if (!botToken) return
    const text = await handleMessagingAction(interaction.action, interaction.pendingId, interaction.user ?? '', slackMessagingDeps(agentName, entry, botToken))
    if (interaction.responseUrl) await replyInSlack(interaction.responseUrl, text).catch((err) => console.error('[loopengine] Slack reply failed:', err))
    return
  }

  // Approve reports what ran, so the final arguments are in the channel.
  let ran = ''
  if (interaction.type === 'decide' && interaction.decision === 'approve') {
    const item = (await checkpoints.get(interaction.pendingId))?.outstanding[interaction.pendingId]
    if (item) ran = `\nRan \`${item.tool}\` with:\n${slackArgs(item.args, (await resolveAgentTool(entry.config, item.tool))?.input_schema)}`
  }
  // The decision carries the run on, which can take minutes: the message
  // says what was decided (and loses its buttons) straight away.
  const waiting = (await checkpoints.get(interaction.pendingId))?.outstanding[interaction.pendingId]
  if (waiting && interaction.responseUrl) {
    const who = interaction.user ? ` by <@${interaction.user}>` : ''
    const working =
      interaction.type === 'answer' ? `*Answered${who}:* ${toSlackMrkdwn(slackEscape(interaction.answer))}. The agent is carrying on… this message updates when it's done.`
      : interaction.decision === 'approve' ? `*Approved${who}.* Running \`${waiting.tool}\`… this message updates when it's done.`
      : `*Denied${who}.* Letting the agent know…`
    await replyInSlack(interaction.responseUrl, working).catch((err) => console.error('[loopengine] Slack reply failed:', err))
  }
  const capture = captureResponse()
  if (interaction.type === 'decide') await resolvePendingApproval(capture.res, interaction.pendingId, { decision: interaction.decision })
  else await answerPendingQuestion(capture.res, interaction.pendingId, { answer: interaction.answer })
  const outcome = await capture.done
  // A proposed change or a Confirm still waiting in the thread no longer
  // applies: replace it so its buttons don't linger.
  if (botToken && outcome.status < 400 && !outcome.body.alreadyResolved) {
    const done = interaction.type === 'decide' ? (interaction.decision === 'approve' ? 'Approved' : 'Denied') : 'Answered'
    await settleThreadChoice(slackMessagingDeps(agentName, entry, botToken), interaction.pendingId, `${done}${interaction.user ? ` by <@${interaction.user}>` : ''} with the request's own buttons.`).catch((err) => console.error('[loopengine] Slack update failed:', err))
  }
  if (interaction.responseUrl) {
    let text = slackOutcomeText(interaction.type === 'decide' ? interaction.decision : 'answer', outcome.status, outcome.body, interaction.user)
    if (ran && outcome.status < 400 && !outcome.body.alreadyResolved) text += ran
    await replyInSlack(interaction.responseUrl, text).catch((err) => console.error('[loopengine] Slack reply failed:', err))
  }
}

// A Slack app's Event Subscriptions Request URL (core/messaging/):
// a reply in the thread under an approval request or a question, which
// the agent answers about that request, and which an approver can use to
// decide or change it. Outside the admin login like the button endpoint
// above, and verified with the same signing secret. Slack's URL check is
// answered before that, since the app is created before its signing
// secret can be saved here; it only echoes Slack's own challenge back.
async function handleSlackEvents(req: IncomingMessage, res: ServerResponse, agentName: string): Promise<void> {
  const rawBody = await readRawBody(req)
  const entry = getEntry(agentName)
  if (!entry) {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('No such agent.')
    return
  }
  const event = parseSlackEvent(rawBody)
  if (event.type === 'url_verification') {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ challenge: event.challenge }))
    return
  }
  const { botToken, signingSecret } = slackCredentialsFor(entry.config)
  if (!signingSecret || !botToken) {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('No Slack bot token and signing secret are set for this agent.')
    return
  }
  const timestamp = req.headers['x-slack-request-timestamp']
  const signature = req.headers['x-slack-signature']
  if (!verifySlackRequest(rawBody, typeof timestamp === 'string' ? timestamp : undefined, typeof signature === 'string' ? signature : undefined, signingSecret)) {
    res.writeHead(401, { 'content-type': 'text/plain' }).end('Invalid Slack signature.')
    return
  }
  // Slack wants an answer within three seconds; the reply is posted after.
  res.writeHead(200).end()
  if (event.type !== 'message') return
  await routeInboundMessage(agentName, entry, event, createSlackConnector(botToken))
}

// Where a person's message goes (core/messaging/): a reply under a
// request still waiting goes to the request's thread conversation; a DM,
// a mention, or a message in a job's thread runs the agent
// (core/messaging/jobs.ts). Anything else is left alone. Checked before
// the message counts as seen: Slack sends a mention twice (as a message
// and as an app_mention), and only the app_mention starts a job.
// A message in a Telegram group the agent didn't act on (no mention of the
// bot, not a reply to it, not in one of its threads). Said in the log, at
// most once an hour per group, so "the bot doesn't answer" can be traced;
// never the message itself.
const ignoredGroupNoted = new Map<string, number>()
function noteIgnoredGroupMessage(agentName: string, message: InboundMessage, app: TwoWayApp, jobsAllowed: boolean): void {
  if (app !== 'telegram' || message.direct) return
  const key = `${agentName}:${message.conversation}`
  const now = Date.now()
  if (now - (ignoredGroupNoted.get(key) ?? 0) < 3_600_000) return
  ignoredGroupNoted.set(key, now)
  const why = jobsAllowed ? 'it doesn\'t mention the bot or reply to it' : 'starting runs from messages is off for this agent'
  console.log(`[loopengine] ${agentName}: ignored a message in Telegram group ${message.conversation}: ${why}. (Messages the bot doesn't see at all, with Telegram's privacy mode on, aren't logged.)`)
}

async function routeInboundMessage(agentName: string, entry: RegistryEntry, message: InboundMessage, connector: MessagingConnector): Promise<void> {
  const app = connector.app as TwoWayApp
  const dir = agentDirFor(entry.config)
  const jobs = jobsOn(entry.config, app) && isJobMessage(dir, message)
  let target: 'request' | 'job' | undefined = jobs ? 'job' : undefined
  if (message.threadTs) {
    const link = findThread(dir, app, message.conversation, message.threadTs)
    // A request already decided in a job's thread: the job carries on.
    if (link && (!jobs || (await checkpoints.get(link.pendingId)))) target = conversationsOn(entry.config, app) ? 'request' : undefined
  }
  if (!target) {
    noteIgnoredGroupMessage(agentName, message, app, jobsOn(entry.config, app))
    return
  }
  if (!firstSighting(message)) return
  if (target === 'request') await handleInboundMessage(message, messagingDeps(agentName, entry, connector))
  else await handleJobMessage(message, jobDeps(agentName, entry, connector))
}

// A Telegram bot's webhook (core/messaging/connectors/telegram/), set up
// from the Messaging tab: people's messages (replies to a request, and
// DMs and mentions that start jobs) and clicks on the agent's buttons.
// Outside the admin login like Slack's endpoints, and checked against the
// secret Telegram was given when the webhook was set. Telegram resends an
// update that isn't answered 200 promptly, so it's answered first.
async function handleTelegramWebhook(req: IncomingMessage, res: ServerResponse, agentName: string): Promise<void> {
  const rawBody = await readRawBody(req)
  const entry = getEntry(agentName)
  const { botToken, webhookSecret } = entry ? telegramCredentialsFor(entry.config) : {}
  if (!entry || !botToken || !webhookSecret) {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('No Telegram webhook is set up for this agent.')
    return
  }
  const header = req.headers['x-telegram-bot-api-secret-token']
  if (!verifyTelegramRequest(typeof header === 'string' ? header : undefined, webhookSecret)) {
    res.writeHead(401, { 'content-type': 'text/plain' }).end('Invalid Telegram secret token.')
    return
  }
  res.writeHead(200).end()
  const dir = agentDirFor(entry.config)
  const update = parseTelegramUpdate(rawBody, { botUsername: await telegramBotUsername(botToken), rootOf: (chat, id) => telegramRootOf(dir, chat, id) })
  const connector = createTelegramConnector(botToken, dir)
  if (update.type === 'message') {
    // Kept for the thread's context and the approver picker: Telegram
    // can't be asked for either later.
    recordTelegramMessage(dir, {
      chat: update.conversation, id: update.ts, root: update.threadTs ?? update.ts, user: update.user, fromBot: false, text: update.text,
      ...(update.userName ? { name: update.userName } : {}), ...(update.username ? { username: update.username } : {}),
    })
    await routeInboundMessage(agentName, entry, update, connector)
  } else if (update.type === 'click') {
    await handleTelegramClick(agentName, entry, botToken, connector, update)
  }
}

// A click on one of the agent's Telegram buttons: a request's Approve or
// Deny, a question's option, or a button under a thread reply (Approve as
// changed, Keep original, Confirm, Cancel). The message the button was on
// is edited to say what happened, which also takes its buttons away.
async function handleTelegramClick(agentName: string, entry: RegistryEntry, botToken: string, connector: MessagingConnector, click: Extract<TelegramUpdate, { type: 'click' }>): Promise<void> {
  // Once the agent has Telegram approvers, only their clicks count.
  const gate = clickAllowed(entry.config, 'telegram', click.user)
  if (!gate.allowed) {
    await answerTelegramClick(botToken, click.callbackId, gate.message)
    return
  }
  await answerTelegramClick(botToken, click.callbackId)
  const deps = messagingDeps(agentName, entry, connector)
  const who = click.username ? `@${click.username}` : click.userName ?? 'someone'
  if (click.button.type === 'action') {
    // Approving a change runs the tool and the rest of the run: say so
    // (and take the buttons away) until it's done.
    if (click.button.action === 'approve_edited' || click.button.action === 'confirm') {
      await editTelegramMessage(botToken, click.conversation, click.messageId, `**Approved by ${who}.** Running it… this message updates when it's done.`)
    }
    const text = await handleMessagingAction(click.button.action, click.pendingId, click.user, deps)
    await editTelegramMessage(botToken, click.conversation, click.messageId, text)
    return
  }
  const item = (await checkpoints.get(click.pendingId))?.outstanding[click.pendingId]
  // The buttons are on a long request's last message, which belongs to its first.
  const dir = agentDirFor(entry.config)
  const request = readTelegramThread(dir, click.conversation, telegramRootOf(dir, click.conversation, click.messageId)).find((m) => m.ts === click.messageId)?.text
  let decision: MessagingDecision
  let answer: string | undefined
  if (click.button.type === 'decide') {
    decision = { kind: click.button.decision }
  } else {
    const options = item?.args.options
    answer = Array.isArray(options) && typeof options[click.button.index] === 'string' ? (options[click.button.index] as string) : undefined
    // Gone from the checkpoint: decided already, or an option list that changed.
    decision = answer === undefined ? { kind: 'deny' } : { kind: 'answer', answer }
    if (answer === undefined) {
      await editTelegramMessage(botToken, click.conversation, click.messageId, item ? 'That option is no longer offered.' : 'This was already decided elsewhere.')
      return
    }
  }
  // The decision carries the run on, which can take minutes: the message
  // says what was decided (and loses its buttons) straight away, then
  // what happened once the run gets there.
  if (item) {
    const working =
      decision.kind === 'approve' ? `**Approved by ${who}.** Running \`${item.tool}\`… this message updates when it's done.`
      : decision.kind === 'deny' ? `**Denied by ${who}.** Letting the agent know…`
      : `**Answered by ${who}:** "${telegramEscape(answer ?? '')}". The agent is carrying on… this message updates when it's done.`
    await editTelegramMessage(botToken, click.conversation, click.messageId, request ? `${request}\n\n${working}` : working)
  }
  const outcome = await decideFromMessaging(click.pendingId, decision)
  const kind = decision.kind === 'answer' ? 'answer' : decision.kind
  if (!outcome.error && !outcome.alreadyResolved) {
    const done = kind === 'approve' ? 'Approved' : kind === 'deny' ? 'Denied' : 'Answered'
    await settleThreadChoice(deps, click.pendingId, `${done} by ${who} with the request's own buttons.`).catch((err) => console.error('[loopengine] Telegram update failed:', err))
  }
  // The request as it was, with what happened under it.
  const settled = !outcome.error && !outcome.alreadyResolved
  let result = outcomeText(kind, who, outcome, answer === undefined ? undefined : telegramEscape(answer))
  if (kind === 'approve' && settled) result = `**Approved by ${who}.** ${result}`
  if (request) result = `${request}\n\n${result}`
  else if (item && kind === 'approve' && settled) result += `\nRan \`${item.tool}\` with:\n${formatArgs(item.args, telegramEscape, (await resolveAgentTool(entry.config, item.tool))?.input_schema)}`
  await editTelegramMessage(botToken, click.conversation, click.messageId, result)
}

// A job someone started by messaging the agent (core/messaging/jobs.ts).
function jobDeps(agentName: string, entry: RegistryEntry, connector: MessagingConnector): JobDeps {
  const app = connector.app as TwoWayApp
  return {
    agentName,
    agentDir: agentDirFor(entry.config),
    connector,
    plan: process.env.LOOPENGINE_PLAN,
    allowed: (message) => jobAllowed(entry.config, app, message),
    runTurn: (sessionId, text, from) => runJobTurn(agentName, sessionId, text, connector.app === 'telegram' ? 'telegram' : 'slack', from),
    decideLink: (pendingId, kind) => {
      const base = publicBaseUrl(connectionPublicUrl(entry.config, app))
      return base ? `${base}${decidePath(pendingId, kind)}` : undefined
    },
  }
}

// Approvals and questions someone else shows: the run's own approver only
// hands out an id, and the request waits durably. A job thread's wait in
// the thread itself (core/messaging/jobs.ts posts them); the agent's
// notifier, when it has one, still sends its request too, and wins:
// run-agent prefers it on the http channel. A run whose decisions go to
// its callback (callerDecides) has its callback show them instead.
const idOnlyApprover = {
  requestApproval: async () => false,
  requestDurableApproval: () => ({ pendingId: randomUUID() }),
}
const idOnlyQuestions = {
  requestQuestion: async () => NO_HUMAN_ANSWER,
  notifyPendingQuestion: () => ({ pendingId: randomUUID() }),
}
const threadApprover = idOnlyApprover
const threadQuestions = idOnlyQuestions

function jobTurnOf(text: string, pending: PendingSummary[] | undefined): JobTurn {
  if (!pending?.length) return { kind: 'done', text }
  return {
    kind: 'pending',
    items: pending.map((p) => ({
      pendingId: p.pendingId,
      kind: p.kind,
      tool: p.tool,
      ...(p.kind === 'question' ? { question: typeof p.args.question === 'string' ? p.args.question : p.reason } : {}),
    })),
  }
}

// One turn of a job thread: the same session for the whole thread.
async function runJobTurn(agent: string, rawSessionId: string, message: string, source: 'slack' | 'telegram', from?: { user: string; name?: string }): Promise<JobTurn> {
  const entry = getEntry(agent)
  if (!entry) throw new Error(`no agent named "${agent}" in this project`)
  const tenant = 'default'
  const environment = process.env.LOOPENGINE_ENV ?? 'production'
  let feedback: Promise<string | undefined> = Promise.resolve(undefined)
  const outcome = await sessions.withSession(`${tenant}:${environment}:${agent}:${rawSessionId}`, async (history) => {
    const result = await runAgent(entry.config, entry.createModelCall(), message, history, {
      tenant,
      sessionId: rawSessionId,
      channel: 'http',
      approver: threadApprover,
      questionHandler: threadQuestions,
    })
    // For a host's run observer (core/run-events.ts).
    reportRun({ agent, source, id: randomUUID(), usedTool: usedTool(result.newMessages) })
    if (result.pending) await createCheckpointFromPending(agent, tenant, rawSessionId, result.pending)
    feedback = recordConversation(agent, { sessionId: rawSessionId, tenant, via: source, askedBy: from?.name ?? from?.user, message, newMessages: result.newMessages, text: result.text, pending: pendingSummary(result.pending) })
    return { newMessages: result.newMessages, result: { text: result.text, pending: pendingSummary(result.pending) } }
  })
  return jobTurnOf(withFeedback(outcome.text, await feedback), outcome.pending)
}

// A reply that finished a conversation's run, with the line asking how it did.
function withFeedback(text: string, line: string | undefined): string {
  return line ? `${text.trim()}\n\n${line}` : text
}

// The connector for the app a job thread is in, when it's still connected.
function jobConnector(entry: RegistryEntry, app: string): MessagingConnector | undefined {
  if (app === 'slack') {
    const { botToken } = slackCredentialsFor(entry.config)
    return botToken ? createSlackConnector(botToken) : undefined
  }
  if (app === 'telegram') {
    const { botToken } = telegramCredentialsFor(entry.config)
    return botToken ? createTelegramConnector(botToken, agentDirFor(entry.config)) : undefined
  }
  return undefined
}

// A resumed run that came from a job thread answers there.
async function settleJobFromResume(agent: string, sessionId: string, text: string, pending: PendingSummary[] | undefined): Promise<void> {
  const entry = getEntry(agent)
  if (!entry) return
  const job = findJobThreadBySession(agentDirFor(entry.config), sessionId)
  if (!job) return
  const connector = jobConnector(entry, job.app)
  if (!connector) return
  await settleJobThread(jobDeps(agent, entry, connector), sessionId, jobTurnOf(text, pending))
}

// Background work a tool started (core/background-work.ts): once it
// settles, the agent gets one more turn in the same session (the
// conversation's own tenant, so the console's chat finds it), and its
// answer goes to the job thread the conversation is in; with no thread,
// to the agent's Delivery (its chat app, its webhook or "Your app").
async function runBackgroundTurn(job: BackgroundJob, message: string, entry: RegistryEntry): Promise<JobTurn> {
  const environment = process.env.LOOPENGINE_ENV ?? 'production'
  let feedback: Promise<string | undefined> = Promise.resolve(undefined)
  const outcome = await sessions.withSession(`${job.tenant}:${environment}:${job.agentName}:${job.sessionId}`, async (history) => {
    const result = await runAgent(entry.config, entry.createModelCall(), message, history, {
      tenant: job.tenant,
      sessionId: job.sessionId,
      channel: 'http',
      approver: threadApprover,
      questionHandler: threadQuestions,
    })
    reportRun({ agent: job.agentName, source: 'message', id: randomUUID(), usedTool: usedTool(result.newMessages) })
    if (result.pending) await createCheckpointFromPending(job.agentName, job.tenant, job.sessionId, result.pending)
    // This job is still counted as running until it's reported: not it.
    feedback = recordConversation(job.agentName, { sessionId: job.sessionId, tenant: job.tenant, via: threadVia(findJobThreadBySession(agentDirFor(entry.config), job.sessionId)?.app), message: job.label, newMessages: result.newMessages, text: result.text, pending: pendingSummary(result.pending), backgroundDone: 1 })
    return { newMessages: result.newMessages, result: { text: result.text, pending: pendingSummary(result.pending) } }
  })
  return jobTurnOf(withFeedback(outcome.text, await feedback), outcome.pending)
}

setBackgroundFinisher((job) => {
  backgroundWork++
  void job.work
    .then(
      (text) => backgroundResultMessage(job.label, { ok: true, text }),
      (err) => backgroundResultMessage(job.label, { ok: false, error: err instanceof Error ? err.message : String(err) }),
    )
    .then(async (message) => {
      const entry = getEntry(job.agentName)
      if (!entry) return
      const turn = await runBackgroundTurn(job, message, entry)
      const thread = findJobThreadBySession(agentDirFor(entry.config), job.sessionId)
      const connector = thread ? jobConnector(entry, thread.app) : undefined
      if (connector) {
        await settleJobThread(jobDeps(job.agentName, entry, connector), job.sessionId, turn)
        return
      }
      const text = turn.kind === 'done' ? turn.text.trim() : `${job.label}: waiting on ${turn.items.length === 1 ? 'a decision' : `${turn.items.length} decisions`} in the Inbox.`
      if (text) announceToNotifier(entry.config, text, { event: 'background.finished', sessionId: job.sessionId, label: job.label }, defaultWebhook)
    })
    .catch((err) => console.error(`[loopengine] background work "${job.label}" couldn't report back:`, err))
    .finally(() => {
      backgroundReported(job)
      backgroundWork--
    })
})

// Conversations' runs left open that went quiet end with no reply
// (core/workflow-runs.ts closeQuietConversations): a thread in a group
// after a day, a direct message or the console's chat after an hour.
setInterval(() => {
  void agentRunner
    .closeQuietConversations((sessionId) => conversationIdleMs(sessionId, /^(telegram|slack|lark)-/.exec(sessionId)?.[1] ?? 'chat'))
    .catch((err) => console.error('[loopengine] closing quiet conversations failed:', err))
}, 10 * 60_000).unref()

// Shared file links (core/shared-files.ts) point where the agent's
// decision links do.
setSharedLinkBase((agentName) => {
  const config = getEntry(agentName)?.config
  return publicBaseUrl(config ? connectionPublicUrl(config, 'slack') || connectionPublicUrl(config, 'telegram') : undefined)
})

// What core/messaging/ needs from this server to answer, decide and
// change an agent's Slack requests.
function slackMessagingDeps(agentName: string, entry: RegistryEntry, botToken: string): MessagingDeps {
  return messagingDeps(agentName, entry, createSlackConnector(botToken))
}

// The same, for any app's connector.
function messagingDeps(agentName: string, entry: RegistryEntry, connector: MessagingConnector): MessagingDeps {
  const environment = process.env.LOOPENGINE_ENV ?? 'production'
  return {
    agentName,
    agentDir: agentDirFor(entry.config),
    systemPrompt: entry.config.systemPrompt,
    connector,
    createModelCall: () => entry.createModelCall(),
    getCheckpoint: (pendingId) => checkpoints.get(pendingId),
    getHistory: (checkpoint) => sessions.getHistory(`${checkpoint.tenant}:${environment}:${checkpoint.agent}:${checkpoint.sessionId}`),
    plan: process.env.LOOPENGINE_PLAN,
    approvers: () => agentApprovers(entry.config, connector.app as TwoWayApp),
    decide: decideFromMessaging,
    toolSchema: async (toolName) => (await resolveAgentTool(entry.config, toolName))?.input_schema,
    // The same checks the console's approve-with-edits applies, plus the
    // permission rules: changed arguments a rule denies are refused.
    checkArgs: async (pendingId, args) => {
      const checkpoint = await checkpoints.get(pendingId)
      const item = checkpoint?.outstanding[pendingId]
      if (!checkpoint || !item) return 'the request was already decided'
      const tool = await resolveAgentTool(entry.config, item.tool)
      if (!tool) return `the tool '${item.tool}' no longer exists`
      const invalid = validateEditedArgs(args, tool.input_schema)
      if (invalid) return `the arguments ${invalid}`
      const [decision, rule] = loadRules(entry.config).resolve(item.tool, args, { tenant: checkpoint.tenant, environment, agent: checkpoint.agent })
      if (decision === 'deny') return `a permission rule${rule?.name ? ` (${rule.name})` : ''} doesn't allow it`
      return undefined
    },
  }
}

// A decision made by replying in a request's thread (core/messaging/),
// recorded through the same resolve and answer handlers as the console's
// buttons.
async function decideFromMessaging(pendingId: string, decision: MessagingDecision): Promise<DecisionOutcome> {
  // A run from a job thread posts its own result there once it resumes
  // (settleJobFromResume), so it isn't quoted here as well.
  const checkpoint = await checkpoints.get(pendingId)
  const fromJob = checkpoint ? Boolean(getEntry(checkpoint.agent) && findJobThreadBySession(agentDir(checkpoint.agent), checkpoint.sessionId)) : false
  const capture = captureResponse()
  const by = decision.by ? { by: decision.by } : {}
  if (decision.kind === 'answer') await answerPendingQuestion(capture.res, pendingId, { answer: decision.answer, ...by })
  else await resolvePendingApproval(capture.res, pendingId, { decision: decision.kind, ...(decision.kind === 'approve' && decision.editedArgs ? { editedArgs: decision.editedArgs } : {}), ...(decision.kind === 'deny' && decision.reason ? { reason: decision.reason } : {}), ...by })
  const { status, body } = await capture.done
  if (status >= 400) return { error: typeof body.error === 'string' ? body.error : `HTTP ${status}` }
  if (body.alreadyResolved) return { alreadyResolved: true }
  if (body.resolved) return { stillWaiting: true }
  if (Array.isArray(body.pending) && body.pending.length) return { morePending: true }
  if (fromJob) return { inJob: true }
  return { text: typeof body.text === 'string' ? body.text : undefined }
}

// ---- Webhook triggers (core/workflow-triggers.ts): an outside service
// posts its own events to a workflow's secret URL. Answered 202 as soon as
// the run starts (senders retry a slow or failed answer); a retry of a
// delivery already handled, or an event the filter skips, is answered 202
// too, so it isn't sent again. ----

const WEBHOOK_MAX_BYTES = 1024 * 1024

async function handleAgentHook(req: IncomingMessage, res: ServerResponse, token: string): Promise<void> {
  const json = (status: number, body: unknown): void => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
  }
  const raw = await readLimitedRawBuffer(req, WEBHOOK_MAX_BYTES)
  if (!raw) return json(413, { error: 'The payload is larger than 1 MB.' })
  // Unknown and turned-off triggers read the same, so a URL can't be probed.
  const trigger = await findAgentTriggerByToken(token)
  if (!trigger || !trigger.enabled) return json(404, { error: 'not found' })
  const at = new Date().toISOString()
  const record = (outcome: Parameters<typeof recordAgentTriggerDelivery>[1]['outcome'], extra: { delivery_id?: string; run_id?: string; detail?: string } = {}, seen?: string) =>
    recordAgentTriggerDelivery(trigger.trigger_id, { at, outcome, ...extra }, seen)

  if (trigger.verify && !verifySenderSignature(trigger.verify, req.headers, raw)) {
    await record('rejected', { detail: `The ${trigger.verify.sender} signature didn't match.` })
    return json(401, { error: 'signature check failed' })
  }
  const payload = parsePayload(raw, req.headers['content-type'])
  const id = deliveryId(req.headers, payload)
  if (id && trigger.seen_ids.includes(id)) {
    await record('duplicate', { delivery_id: id })
    return json(202, { ignored: 'duplicate' })
  }
  if (!passesFilter(trigger.filter, payload)) {
    await record('filtered', { ...(id ? { delivery_id: id } : {}) }, id)
    return json(202, { ignored: 'filtered' })
  }
  // Made in its workflow's draft: answered, so the sender's setup checks
  // pass, but not run until the draft is published.
  if (trigger.draft) {
    await record('not_live', { ...(id ? { delivery_id: id } : {}), detail: 'Not live yet: its workflow\'s draft hasn\'t been published.' }, id)
    return json(202, { ignored: 'not live yet: its workflow\'s draft has not been published' })
  }
  if (!getEntry(trigger.agent)) {
    await record('error', { detail: `The agent ${trigger.agent} is gone.` })
    return json(404, { error: 'not found' })
  }
  try {
    const prepared = await prepareWorkflowRun(trigger.agent, agentDir(trigger.agent), trigger.workflow_id, paramsFromPayload(trigger, payload), (w, p) => composeAgentMessage(trigger.agent, w, p))
    const sends = runDelivery(trigger.agent, trigger.workflow_id, prepared.params, {
      ...(resultToChat(trigger) ? { result_to_chat: true } : {}), ...(trigger.callback_url ? { callback_url: trigger.callback_url } : {}),
      ...(trigger.callback_url && trigger.decisions_to ? { decisions_to: trigger.decisions_to } : {}),
      ...(trigger.chat_notice ? { chat_notice: fillChatNotice(trigger.chat_notice, payload) } : {}),
    })
    const run = await agentRunner.start({
      agent: trigger.agent, workflow_id: trigger.workflow_id, params: prepared.params, source: 'webhook', trigger_id: trigger.trigger_id, message: prepared.message, ...sends,
    })
    await record('started', { run_id: run.run_id, ...(id ? { delivery_id: id } : {}) }, id)
    return json(202, { runId: run.run_id })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (err instanceof WorkflowError && /already running/.test(message)) {
      await record('busy', { detail: message, ...(id ? { delivery_id: id } : {}) }, id)
      return json(202, { ignored: 'already running' })
    }
    await record(err instanceof WorkflowError ? 'invalid' : 'error', { detail: message, ...(id ? { delivery_id: id } : {}) })
    return json(err instanceof WorkflowError ? 422 : 500, { error: message })
  }
}

// This server's address as the request reached it (behind a proxy, as
// the proxy says), for URLs shown in the console.
function requestBaseUrl(req: IncomingMessage): string {
  const forwardedProto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0]
  return `${forwardedProto || ((req.socket as { encrypted?: boolean }).encrypted ? 'https' : 'http')}://${String(req.headers['x-forwarded-host'] ?? req.headers.host ?? 'localhost')}`
}

// A workflow's webhook triggers, for the console: list, make (its URL is
// shown once), change, rotate (a new URL), delete.
async function handleAgentTriggers(req: IncomingMessage, res: ServerResponse, agentName: string, workflowId: string, triggerId: string | undefined, action: string | undefined): Promise<void> {
  const json = (status: number, body: unknown): void => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
  }
  if (!getEntry(agentName)) return json(404, { error: `unknown agent '${agentName}'` })
  if (workflowId === PRIMARY_JOB_ID && !readAgentJob(agentDir(agentName), workflowId)) ensurePrimaryJob(agentName, getEntry(agentName)!.config)
  const workflow = readAgentJob(agentDir(agentName), workflowId)
  if (!workflow) return json(404, { error: `no agent job ${workflowId} in ${agentName}` })
  const hookPrefix = (req.url ?? '').includes('/workflows/') ? '/hooks/workflows/' : '/hooks/agents/'
  const urlFor = (token: string) => `${requestBaseUrl(req)}${hookPrefix}${token}`
  try {
    if (!triggerId && req.method === 'GET') return json(200, { triggers: (await listAgentTriggers(agentName, workflowId)).map(publicAgentTrigger) })
    if (!triggerId && req.method === 'POST') {
      const { trigger, token } = await createAgentTrigger(agentName, workflow, await readJsonBody(req))
      return json(201, { trigger: publicAgentTrigger(trigger), url: urlFor(token) })
    }
    const existing = triggerId ? await getAgentTriggerStore().get(triggerId) : undefined
    if (!existing || existing.agent !== agentName || existing.workflow_id !== workflowId) return json(404, { error: 'no such trigger' })
    if (action === 'rotate' && req.method === 'POST') {
      const { trigger, token } = await rotateAgentTrigger(existing.trigger_id)
      return json(200, { trigger: publicAgentTrigger(trigger), url: urlFor(token) })
    }
    if (!action && req.method === 'PUT') return json(200, { trigger: publicAgentTrigger(await updateAgentTrigger(existing.trigger_id, workflow, await readJsonBody(req))) })
    if (!action && req.method === 'DELETE') {
      await getAgentTriggerStore().remove(existing.trigger_id)
      return json(200, { removed: true })
    }
    return json(404, { error: 'not found' })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return json(err instanceof TriggerError || err instanceof CallbackUrlError ? 400 : 500, { error: message })
  }
}

const appsRoutes = createAppsRoutes({
  listAgents,
  getEntry,
  interviewAgents,
  agentAppTools,
  agentToolNames,
  keepWorkflowTools: keepAgentTools,
  requestBaseUrl,
  secretsProtected,
  readJsonBody,
})
const configRoutes = createConfigRoutes({
  listAgents,
  getEntry,
  adminAuth: Boolean(adminAuth),
  trustedProxySecret,
  secretsProtected,
  exitOnCodeChange,
  exitIfCodeChanged,
  callerRole: (req) => callerOf(req).role,
  changedBy,
  isBusy: () => sessionTurns.size + scheduler.running + agentRunner.running > 0,
  notePolicies,
  readJsonBody,
})
const toolsAdminRoutes = createToolsAdminRoutes({ getEntry, updateAgent, secretsProtected, readJsonBody })
const skillsEnvRoutes = createSkillsEnvRoutes({ getEntry, secretsProtected, readJsonBody })
const notifierRoutes = createNotifierRoutes({ getEntry, defaultWebhook, secretsProtected, readJsonBody })
// The workspace's model: borrowed from an agent that has one set, else the
// first provider with a saved key under Models (so Context Builder, digests
// and Library Find dates work even before any agent is created).
function pickWorkspaceModel(): { model: { provider: string; model?: string }; modelCall?: ModelCall } | undefined {
  try {
    const picked = pickInterviewModel(interviewAgents())
    if (picked) return picked
  } catch {}
  const { models } = readModelsFile()
  for (const p of describeModelProviders([], () => undefined).providers) {
    if (!p.configured) continue
    const model = models[p.provider]?.[0]
    if (model || p.provider === 'anthropic') return { model: { provider: p.provider, ...(model ? { model } : {}) } }
  }
  return undefined
}

// The workspace's model with room to think and answer in one reply: an agent's
// own model call stops at its maxTokens (often 4096), which a reasoning model
// can spend on thinking alone and answer nothing. Built at each call, so a key
// or model changed in the console counts at once.
function roomyModelCall(maxTokens: number): ModelCall {
  return async (messages, system, tools) => {
    const picked = pickWorkspaceModel()
    if (!picked) throw new Error('no model is ready: add an API key under Models (or set a model on an agent)')
    let call = picked.modelCall
    try {
      call = (await synthesizeCreateModelCall({ ...picked.model, maxTokens } as AgentModelConfig))()
    } catch {}
    if (!call) throw new Error('no model is ready: add an API key under Models')
    return call(messages, system, tools)
  }
}

// A digest source's findings (core/context/digest.ts).
const digestSource: Digester = (input) => writeDigest(roomyModelCall(8192), input)

// Context Builder (web/context-builder-admin.ts) runs on the same model
// the interviewer borrows, and reads the agents as the registry has them.
const contextRoutes = createContextRoutes({
  readJsonBody,
  secretsProtected,
  setSecret: setEnvVar,
  unsetSecret: unsetEnvVar,
  goals: () => {
    try {
      return listGoals(goalsDeps).filter((g) => !g.standalone).map((g) => ({ id: g.id, goal: g.goal }))
    } catch {
      return []
    }
  },
  writeProfile: (input) => {
    try {
      return writeGoalSettings(goalsDeps, input)
    } catch (err) {
      if (err instanceof GoalError) throw new ContextError(err.message)
      throw err
    }
  },
  digest: digestSource,
  // The Library's Find dates (core/context/library.ts): one model call a document.
  terms: (doc, text) => modelTermsReader(roomyModelCall(4096))(doc, text),
  agents: () => listAgents().flatMap((name) => {
    const entry = getEntry(name)
    return entry ? [{ name, ...(entry.config.displayName ? { displayName: entry.config.displayName } : {}), context: entry.config.context }] : []
  }),
  builder: () => {
    const ready = Boolean(pickWorkspaceModel())
    return {
      ...(ready ? { modelCall: roomyModelCall(16000) } : {}),
      digest: digestSource,
      agents: () => listAgents().flatMap((name) => {
        const entry = getEntry(name)
        return entry ? [{ name, ...(entry.config.displayName ? { displayName: entry.config.displayName } : {}), config: entry.config }] : []
      }),
    }
  },
})
// The Keys page's data (web/http/keys-routes.ts): keys are workspace
// settings, like a source's own key.
const keysRoutes = createKeysRoutes({ readJsonBody, secretsProtected, setSecret: setEnvVar, unsetSecret: unsetEnvVar, agents: () => listAgents() })
const schedulesRoutes = createSchedulesRoutes({ getEntry, tickScheduler: () => void scheduler.tick(), readJsonBody })
const abilitiesRoutes = createAbilitiesRoutes({
  getEntry,
  listAgents,
  secretsProtected,
  exitIfCodeChanged,
  readJsonBody,
  readLimitedJsonBody,
  projectDir,
  pickModel: () => pickAgentModel(interviewAgents()) as AgentTemplateOptions['model'] | undefined,
  registerNewAgent: async (indexPath) => {
    registerAgent(await loadAgentModule(indexPath, indexPath))
    reportAgentNames()
    return { registered: true }
  },
  recordAudit: (req, event) => {
    recordEvent({
      agent: event.agent,
      kind: 'change',
      by: changedBy(req),
      data: { label: event.label, method: 'POST', path: event.path, ...(event.data ?? {}) },
    })
  },
})
const actauthRoutes = createActauthRoutes({
  getEntry,
  connectedAppTitles: () => new Map(appsRoutes.describeApps().connected.map((c) => [c.ability, c.title])),
  readJsonBody,
})
const spacesRoutes = createSpacesRoutes({ readJsonBody, getEntry })
const radarRoutes = createRadarRoutes({
  projectDir,
  radarPageHtml: () => radarPageHtml,
  readJsonBody,
  pickModelCall: () => (pickWorkspaceModel() ? roomyModelCall(16000) : undefined),
  pickDefaultModel: () => pickAgentModel(interviewAgents()) as AgentTemplateOptions['model'] | undefined,
  listAgentSummaries: () =>
    listAgents().flatMap((name) => {
      const entry = getEntry(name)
      if (!entry) return []
      const { rules, defaultDecision } = readActauthConfig(name)
      return [
        {
          name,
          displayName: entry.config.displayName,
          systemPrompt: entry.config.systemPrompt,
          defaultDecision,
          rules: rules.map((r) => ({ tool: r.tool, decision: r.decision })),
        },
      ]
    }),
  getEntry,
  registerNewAgent: async (indexPath) => {
    try {
      registerAgent(await loadAgentModule(indexPath, indexPath))
      reportAgentNames()
      return true
    } catch {
      return false
    }
  },
  reloadAgent: async (name) => {
    const indexPath = join(agentDir(name), 'index.ts')
    if (existsSync(indexPath)) {
      registerAgent(await loadAgentModule(indexPath, indexPath))
      reportAgentNames()
    }
  },
  attachToolLive: async (agentName, tool) => {
    const entry = getEntry(agentName)
    if (!entry) return
    const currentTools = entry.config.tools ?? (await loadDefaultTools(entry.config))
    const nextTools = [...currentTools.filter((t) => t.name !== tool.name), tool]
    updateAgent(agentName, { config: { tools: nextTools } })
  },
  installWorkspaceAppOnAgent: async (agentName, abilityName) => {
    const found = appsRoutes.describeApps().connected.find((c) => c.ability === abilityName)
    if (!found) return
    await installAbilityAndDependencies(agentName, found.spec, {})
  },
  updateAgentPromptLive: (agentName, systemPrompt) => {
    updateAgent(agentName, { config: { systemPrompt } })
  },
  onMainJobEdited: async (agentName, wfId, reason) => {
    await noteAgentVersionSnapshot(agentName, wfId, { by: 'Evaluate', reason }).catch(() => undefined)
  },
})

// Incoming calls per client (core/rate-limit.ts); undefined when off.
const rateLimiter = rateLimiterFromEnv()

// Spend caps (web/spend-caps.ts): checked before each model call.
setSpendCheck((agent, config) => spendCapReason(agent, config))

// Set once shutdown() starts, so /healthz turns 503 while the server
// drains and a router or load balancer stops sending it new requests.
let shuttingDown = false

const server = createServer(async (req, res) => {
  // The Workflows page's legacy address goes to its canonical one (the API keeps
  // answering at both, for scripts and webhooks).
  if (req.method === 'GET' && (req.url ?? '/').split('?')[0] === '/tasks' && String(req.headers.accept ?? '').includes('text/html')) {
    const q = (req.url ?? '').indexOf('?')
    res.writeHead(302, { location: '/workflows' + (q === -1 ? '' : (req.url ?? '').slice(q)) }).end()
    return
  }
  // Too many calls from one client (core/rate-limit.ts): 429.
  if (rateLimiter && isLimitedRequest(req.method, (req.url ?? '/').split('?')[0]!)) {
    const taken = rateLimiter.take(clientKey(req))
    if (!taken.ok) {
      res.writeHead(429, { 'content-type': 'application/json', 'retry-after': String(taken.retryAfterS) }).end(JSON.stringify({ error: `Too many requests: try again in ${taken.retryAfterS}s.` }))
      return
    }
  }
  // Packs moved from Apps & Abilities to Hire an agent (a ?launch= kept).
  if (req.method === 'GET' && (req.url ?? '/').split('?')[0] === '/config' && String(req.headers.accept ?? '').includes('text/html')) {
    const q = new URLSearchParams((req.url ?? '').split('?')[1] ?? '')
    if (q.get('section') === 'packs' || (q.get('section') === 'apps' && q.get('view') === 'packs')) {
      const launch = q.get('launch')
      res.writeHead(302, { location: '/agents?view=hire' + (launch ? '&launch=' + encodeURIComponent(launch) : '') }).end()
      return
    }
  }
  // Pages and JSON answers gzipped, pages kept by the browser until they
  // change, and their code served as files it keeps for good
  // (web/response-compression.ts). That code is the console's own, the
  // same for everyone, so it needs no login.
  compressResponses(req, res)
  if (serveConsoleAsset(req, res)) return
  // Liveness for whatever runs this server (Docker, Fly, a router): no
  // login, nothing about the server in the answer, and not counted as
  // activity, so polling it never keeps an idle server awake.
  if ((req.method === 'GET' || req.method === 'HEAD') && (req.url ?? '/').split('?')[0] === '/healthz') {
    res.writeHead(shuttingDown ? 503 : 200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ ok: !shuttingDown }))
    return
  }

  const slackEventsMatch = req.method === 'POST' && (req.url ?? '/').split('?')[0].match(/^\/hooks\/slack\/([^/]+)\/events$/)
  if (slackEventsMatch) {
    try {
      lastRequestAt = Date.now()
      await tracked(() => handleSlackEvents(req, res, decodeURIComponent(slackEventsMatch[1])))
    } catch (err) {
      console.error('[loopengine] Slack event failed:', err)
      if (!res.headersSent) res.writeHead(500).end()
    }
    return
  }

  const slackHookMatch = req.method === 'POST' && (req.url ?? '/').split('?')[0].match(/^\/hooks\/slack\/([^/]+)$/)
  if (slackHookMatch) {
    try {
      lastRequestAt = Date.now()
      await tracked(() => handleSlackInteraction(req, res, decodeURIComponent(slackHookMatch[1])))
    } catch (err) {
      console.error('[loopengine] Slack interaction failed:', err)
      if (!res.headersSent) res.writeHead(500).end()
    }
    return
  }

  const telegramHookMatch = req.method === 'POST' && (req.url ?? '/').split('?')[0].match(/^\/hooks\/telegram\/([^/]+)$/)
  if (telegramHookMatch) {
    try {
      lastRequestAt = Date.now()
      await tracked(() => handleTelegramWebhook(req, res, decodeURIComponent(telegramHookMatch[1])))
    } catch (err) {
      console.error('[loopengine] Telegram update failed:', err)
      if (!res.headersSent) res.writeHead(500).end()
    }
    return
  }

  // A workflow's webhook trigger: its token is the credential (no login).
  const workflowHookMatch = req.method === 'POST' && (req.url ?? '/').split('?')[0].match(/^\/hooks\/(?:agents|workflows)\/([A-Za-z0-9_-]+)$/)
  if (workflowHookMatch) {
    try {
      lastRequestAt = Date.now()
      await tracked(() => handleAgentHook(req, res, workflowHookMatch[1]))
    } catch (err) {
      console.error('[loopengine] workflow webhook failed:', err)
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'Something went wrong.' }))
    }
    return
  }

  // A signed feedback link (core/approval-links.ts), from a messaging app,
  // an email or a callback: no sign-in, the link is the permission.
  const feedbackLinkMatch = (req.method === 'GET' || req.method === 'POST') && (req.url ?? '/').split('?')[0].match(/^\/feedback\/([A-Za-z0-9_.-]+)$/)
  if (feedbackLinkMatch) {
    await tracked(() => handleFeedbackLink(req, res, feedbackLinkMatch[1]))
    return
  }
  // A signed rollback link, from a Self-Improve version's regression alert.
  const rollbackLinkMatch = (req.method === 'GET' || req.method === 'POST') && (req.url ?? '/').split('?')[0].match(/^\/rollback\/([A-Za-z0-9_.-]+)$/)
  if (rollbackLinkMatch) {
    await tracked(() => handleRollbackLink(req, res, rollbackLinkMatch[1]))
    return
  }
  // A shared file or folder (core/shared-files.ts): the signed link is
  // the permission, so it opens from Slack or Telegram.
  const sharedMatch = (req.method === 'GET' || req.method === 'HEAD') && (req.url ?? '/').split('?')[0].match(/^\/shared\/([A-Za-z0-9_.-]+)(?:\/([^/]+))?$/)
  if (sharedMatch) {
    await tracked(() => handleSharedLink(req, res, sharedMatch[1], sharedMatch[2]))
    return
  }
  const decideMatch = (req.method === 'GET' || req.method === 'POST') && (req.url ?? '/').split('?')[0].match(/^\/decide\/([A-Za-z0-9_.-]+)$/)
  if (decideMatch) {
    try {
      lastRequestAt = Date.now()
      await tracked(() => handleDecide(req, res, decideMatch[1]))
    } catch (err) {
      console.error('[loopengine] decision link failed:', err)
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'Something went wrong; try again.' }))
    }
    return
  }

  if (!isAuthorized(req)) {
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (adminAuth) headers['www-authenticate'] = 'Basic realm="loopengine"'
    res.writeHead(401, headers).end(JSON.stringify({ error: 'authorization required' }))
    return
  }

  const csrfError = checkCrossOriginMutation(req)
  if (csrfError) {
    res.writeHead(403, { 'content-type': 'application/json' }).end(JSON.stringify({ error: csrfError }))
    return
  }

  // The host's own calls (its waker, over the private network): what's
  // running, and firing what's due. They're signed as the system (sub
  // "system", which no person's identity has), so a person's role
  // doesn't apply (the Inbox-only gate below once turned the waker away
  // as a viewer); and only the system may make them.
  // The router never forwards /internal/*. Neither counts as activity.
  const internalPath = (req.url ?? '/').split('?')[0]
  if (trustedProxySecret && internalPath.startsWith('/internal/')) {
    const json = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
    if (verifyProxyIdentity(req.headers[TRUSTED_PROXY_IDENTITY_HEADER], trustedProxySecret)?.sub !== 'system') return json(403, { error: 'only the host may call this' })
    try {
      if (req.method === 'GET' && internalPath === '/internal/activity') return await handleActivityGet(res)
      // A host waking this server for a due task: fire whatever is due now.
      if (req.method === 'POST' && internalPath === '/internal/scheduler/tick') {
        const fired = await scheduler.tick()
        await tickSources(sourceKey, new Date(), digestSource)
        return json(200, { fired })
      }
      return json(404, { error: 'not found' })
    } catch (err) {
      return json(500, { error: err instanceof Error ? err.message : String(err) })
    }
  }

  // An approver or viewer sees the Inbox only: the front page opens it,
  // and anything else is refused, saying where to go.
  const caller = callerOf(req)
  if (inboxOnly(caller.role)) {
    const path = (req.url ?? '/').split('?')[0]
    if (req.method === 'GET' && path === '/') {
      res.writeHead(302, { location: '/inbox' }).end()
      return
    }
    if (!inboxOnlyAllows(req.method ?? 'GET', path)) {
      const message = `Your role in this workspace is ${roleLabel(caller.role)}, which uses the Inbox only.`
      if (String(req.headers.accept ?? '').includes('text/html')) res.writeHead(403, { 'content-type': 'text/html; charset=utf-8' }).end(renderInboxOnlyPage(message))
      else res.writeHead(403, { 'content-type': 'application/json' }).end(JSON.stringify({ error: message }))
      return
    }
  }

  // A scoped API key (core/api-key-scope.ts): only its routes, for its agents.
  if (caller.role === 'api' && caller.scopes) {
    const path = (req.url ?? '/').split('?')[0]!
    const route = scopedRoute(req.method, path, caller.scopes)
    let agent: string | undefined
    if (route && route !== 'open') agent = 'agent' in route ? route.agent : await decisionAgent(route.decision)
    const allowed = route === 'open' || (route !== undefined && (!caller.agents || (agent !== undefined && caller.agents.includes(agent))))
    if (!allowed) {
      res.writeHead(403, { 'content-type': 'application/json' }).end(JSON.stringify({ error: describeScopes(caller.scopes, caller.agents) }))
      return
    }
  }

  // A setting changed: recorded in the change log once it succeeds.
  // What it was before is read now, and what it is after once it's done,
  // so the log says what changed, not just that something did.
  let change: ReturnType<typeof changeOf>
  try {
    change = changeOf(req.method ?? 'GET', (req.url ?? '/').split('?')[0])
  } catch (err) {
    if (err instanceof URIError) {
      res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'malformed URL encoding' }))
      return
    }
    throw err
  }
  if (change) {
    const path = (req.url ?? '/').split('?')[0]
    const snapshot = () => settingsSnapshot(change.agent, change.workflowId, path)
    const before = snapshot()
    // The versions it touches: its workflow's, or for a change to the
    // agent (its tools' permissions, its schedules), each of the agent's
    // workflows. Numbered before, so the change is credited to who made it.
    const touched = change.agent && getEntry(change.agent) ? (change.workflowId ? [change.workflowId] : readAgentJobs(agentDir(change.agent)).map((w) => w.id)) : []
    const versionBefore = change.workflowId ? await noteAgentVersionSnapshot(change.agent!, change.workflowId).catch(() => undefined) : undefined
    if (!change.workflowId) for (const id of touched) await noteAgentVersionSnapshot(change.agent!, id).catch(() => undefined)
    res.once('finish', () => void (async () => {
      if (res.statusCode < 200 || res.statusCode >= 300) return
      const body = keptBody(path, getReadBody(req))
      const after = before ? snapshot() : undefined
      const changes = before && after ? describeChanges(before, after) : []
      const about = { by: changedBy(req), reason: change.label }
      const versionAfter = change.workflowId ? await noteAgentVersionSnapshot(change.agent!, change.workflowId, about) : undefined
      if (!change.workflowId) for (const id of touched) await noteAgentVersionSnapshot(change.agent!, id, about)
      recordEvent({
        agent: change.agent ?? '',
        ...(change.workflowId ? { workflow_id: change.workflowId } : {}),
        kind: 'change',
        by: changedBy(req),
        data: {
          label: change.label, method: req.method, path,
          ...(changes.length ? { changes } : {}),
          ...(versionBefore && versionAfter && versionBefore !== versionAfter ? { version: { from: versionBefore, to: versionAfter } } : {}),
          ...(body !== undefined ? { body } : {}),
        },
      })
    })().catch((err) => console.error('[loopengine] recording a change failed:', err)))
  }

  // One catch-all around both routes. node:http does not catch rejections
  // from an async request listener itself — an uncaught one here doesn't
  // just fail the request, it crashes the whole process (confirmed: an
  // unhandled rejection anywhere in a route took the entire server down
  // before this existed). handleMessagesStream's own try/catch below
  // still handles errors *after* SSE headers are sent (those need an
  // in-band `error` event, not a fresh status code) — this is the
  // backstop for everything before that point, for both routes.
  try {
    // Query strings (the browser pages below link to each other with
    // ?agent=<name> to deep-link a preselected agent) would otherwise
    // break every exact-match/regex `$`-anchored route below, which only
    // ever expected a bare path — stripped once here rather than in each
    // route individually.
    const pathname = (req.url ?? '/').split('?')[0]

    lastRequestAt = Date.now()

    const streamMatch = req.method === 'POST' && pathname.match(/^\/agents\/([^/]+)\/messages\/stream$/)
    if (streamMatch) {
      await handleMessagesStream(req, res, decodeURIComponent(streamMatch[1]))
      return
    }

    const sessionGetMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/sessions\/([^/]+)$/)
    if (sessionGetMatch) {
      await handleSessionGet(req, res, decodeURIComponent(sessionGetMatch[1]), decodeURIComponent(sessionGetMatch[2]))
      return
    }

    // Dev playground: a browser client on top of the two routes above,
    // rendering the same SSE events /messages/stream already emits — see
    // web/playground.ts. GET, not POST, and an exact path match
    // (neither has a :name segment), so no risk of colliding with the
    // regexes above (already partitioned by method).
    // The Workflows overview is /workflows from a browser (the planner's
    // data stays at /workflows for scripts); agents are at /agents/config.
    // Home (/): "What should your agents take care of?", what's waiting
    // and the latest runs (web/home-page.ts).
    if (req.method === 'GET' && (pathname === '/' || pathname === '/home')) {
      res.writeHead(200, { 'content-type': 'text/html' }).end(homePageHtml)
      return
    }
    // Context (/context): the workspace's shared notes and the sources
    // that feed them (web/context-page.ts; data at /context/*).
    // Keys (/keys): the workspace's API keys and tokens, tied to their sites.
    if (req.method === 'GET' && pathname === '/keys') {
      res.writeHead(200, { 'content-type': 'text/html' }).end(keysPageHtml)
      return
    }
    if (req.method === 'GET' && pathname === '/context') {
      res.writeHead(200, { 'content-type': 'text/html' }).end(contextPageHtml)
      return
    }
    // Schedules (/schedules): every workflow on a timer, as cards and as a
    // week (web/schedules-page.ts).
    if (req.method === 'GET' && pathname === '/schedules') {
      res.writeHead(200, { 'content-type': 'text/html' }).end(schedulesPageHtml)
      return
    }
    // Legacy /workflows pages now redirect cleanly to the unified Agents UI.
    if (req.method === 'GET' && pathname === '/workflows' && String(req.headers.accept ?? '').includes('text/html')) {
      const q = new URL(req.url ?? '/', 'http://localhost').searchParams
      res.writeHead(302, { location: q.has('new') ? '/agents?build=1' : '/agents' }).end()
      return
    }
    const legacyWfPageMatch = req.method === 'GET' && String(req.headers.accept ?? '').includes('text/html') && pathname.match(/^\/workflows\/([^/]+)\/([^/]+)\/?$/)
    if (legacyWfPageMatch) {
      const agent = decodeURIComponent(legacyWfPageMatch[1]!)
      const q = new URL(req.url ?? '/', 'http://localhost').searchParams
      const wtab = q.get('wtab')
      const run = q.get('run')
      const next = new URLSearchParams({ agent })
      if (run || wtab === 'activity' || wtab === 'runs') next.set('tab', 'runs')
      else if (wtab === 'feedback' || wtab === 'evals' || wtab === 'evaluation' || wtab === 'versions') next.set('tab', 'evaluate')
      if (run) next.set('run', run)
      res.writeHead(302, { location: `/agents/config?${next.toString()}` }).end()
      return
    }
    // Home's control-plane strip (web/home-control.ts): Safe Mode, and the
    // last 7 days' waiting decisions, autonomy, quality and spend.
    // An agent's week (web/agent-activity.ts): its Overview's numbers and
    // its Runs tab's conversations.
    const activityMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/activity$/)
    if (activityMatch) {
      const agent = decodeURIComponent(activityMatch[1]!)
      if (!getEntry(agent)) {
        res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: `unknown agent '${agent}'` }))
        return
      }
      const days = Math.min(Math.max(Number(new URL(req.url ?? '/', 'http://localhost').searchParams.get('days')) || 7, 1), 90)
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
      const body = agentActivity({ days, toolCalls: agentToolSpansSince(agent, since), decisions: agentDecisionsSince(agent, since), sessions: agentSessionsSince(agent, new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()) })
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
      return
    }
    if (req.method === 'GET' && pathname === '/home/control') {
      const since = new Date(Date.now() - CONTROL_DAYS * 24 * 60 * 60 * 1000).toISOString()
      const { items } = await listInbox(inboxDepsFor(req), { open: true, limit: 1000 })
      const body = homeControl({
        safety: { safeMode: safeMode(), requireReview: requireReview(), canChange: secretsProtected },
        items,
        runs: (await getAgentRunStore().list()).filter((r) => r.started_at >= since),
        toolCalls: toolSpansSince(since),
        // People's decisions only: a guard's block is already a stopped call.
        decisions: countDecisionsSince(since).people,
        usage: pricedUsage(usageSince(since)),
        labelOf: (agent) => getEntry(agent)?.config.displayName ?? agent,
      })
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
      return
    }
    if (req.method === 'GET' && (pathname === '/workflows/overview' || pathname === '/home/overview')) {
      const agents = listAgents().filter((name) => getEntry(name))
      const workflows = (await Promise.all(agents.map(async (agent) => (await listAgentWorkflows(agent, agentDir(agent)).catch(() => [])).map((view) => ({ agent, agentLabel: getEntry(agent)?.config.displayName ?? agent, view }))))).flat()
      const deps = inboxDepsFor(req)
      const { items } = await listInbox(deps, { open: true, limit: 1000 })
      const overview = workflowsOverview({ workflows, runs: await getAgentRunStore().list(), waiting: items })
      const body = pathname === '/home/overview' ? homeOverview(overview, listGoals(goalsDeps)) : overview
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
      return
    }

    if (req.method === 'GET' && pathname === '/playground') {
      res.writeHead(200, { 'content-type': 'text/html' }).end(playgroundHtml)
      return
    }

    // Pending 'ask' decisions — no browser page of its own: a streamed
    // chat turn (handleMessagesStream above) pushes its own pending
    // approvals straight onto that conversation's SSE connection instead,
    // so this is really just the plain-JSON escape hatch for the
    // non-streaming /messages route, or any other client that wants to
    // decide by hand. Scoped to one agent (exact) and, when given, one
    // session (best-effort — see web/web-approver.ts's sessionByApprover for
    // why that's not always knowable) — never a blanket list across every
    // agent/tenant this process serves, which would leak one
    // conversation's pending approvals to any caller asking about a
    // completely different one.
    const approvalsSessionMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/sessions\/([^/]+)\/approvals$/)
    if (approvalsSessionMatch) {
      const agent = decodeURIComponent(approvalsSessionMatch[1])
      const sessionId = decodeURIComponent(approvalsSessionMatch[2])
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ approvals: listApprovals({ agent, sessionId }) }))
      return
    }
    const approvalsAgentMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/approvals$/)
    if (approvalsAgentMatch) {
      const agent = decodeURIComponent(approvalsAgentMatch[1])
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ approvals: listApprovals({ agent }) }))
      return
    }
    const approvalDecisionMatch = req.method === 'POST' && pathname.match(/^\/approvals\/([^/]+)\/(approve|deny)$/)
    if (approvalDecisionMatch) {
      const id = decodeURIComponent(approvalDecisionMatch[1])
      const approved = approvalDecisionMatch[2] === 'approve'
      // Looked up *before* deciding — decideApproval below removes it (see
      // web/web-approver.ts's own onSettled), so this is the last chance to
      // learn which agent/session it belonged to. No await in between, so
      // nothing else can race in and decide it out from under this lookup.
      const found = findApproval(id)
      if (!found) {
        res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: `No pending approval '${id}' (already decided, timed out, or never existed).` }))
        return
      }
      decideApproval(id, approved)
      // A session-turn state only exists for a turn started via the plain
      // POST /messages route (see its own doc comment) — one raised via
      // the streaming route, or whose owning turn already finished and
      // cleaned itself up, falls back to the old plain {ok: true}: that
      // caller already has its own way of finding out what happens next
      // (its still-open SSE connection, or the fact the turn's already
      // over). Known, accepted gap: two overlapping POST /messages calls
      // for the very same (agent, sessionId) before the first resolves
      // would leave this decide racing the *second* call's state instead
      // of the first's — sessions.withSession's own per-session lock
      // still serializes their actual execution either way, so nothing
      // is lost or corrupted, just possibly reported against the wrong
      // one of the two. Sending a second message before the first
      // finishes isn't a flow this API is meant to support regardless.
      const state = sessionTurns.get(turnKey(found.approval.scope.agent, found.sessionId))
      if (state) {
        // A streamed turn registers this same state (see
        // handleMessagesStream) but never drains it itself — its own live
        // SSE connection already delivers everything as it happens, so
        // pushSignal's buffer (see its own doc comment) just sits there
        // holding *this exact* now-decided approval, unconsumed, the
        // whole time. Left alone, the race below would immediately "win"
        // on that stale entry instead of actually waiting for whatever
        // comes next — confirmed live: approving step_one echoed step_one
        // straight back as the "next" pending item. Only one thing can
        // ever be genuinely pending at a time per session (run-agent.ts's
        // own gate loop blocks on one decision before evaluating the
        // next), so any buffered signal still sitting here at this exact
        // moment can only be the one just decided — safe to discard
        // unconditionally, not just when it happens to match this id.
        state.bufferedSignal = null
        await raceAndRespond(res, found.approval.scope.agent, found.sessionId, state)
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true }))
      return
    }

    // A DurableApprover's own pending decision — see HUMAN_IN_THE_LOOP.md.
    // Unlike /approvals/:id/approve|deny above, this doesn't assume a live
    // sessionTurns entry exists at all (the whole point of durable is that
    // the process that started the turn may be long gone) — resolving one
    // just updates the checkpoint and, once nothing's left outstanding,
    // resumes the turn fresh via resumeAgent + sessions.withSession, the
    // same durable append path any other turn goes through.
    const pendingApprovalResolveMatch = req.method === 'POST' && pathname.match(/^\/pending-approvals\/([^/]+)\/resolve$/)
    if (pendingApprovalResolveMatch) {
      await handlePendingApprovalResolve(req, res, decodeURIComponent(pendingApprovalResolveMatch[1]))
      return
    }

    // A DurableQuestionHandler's own pending question — question-side
    // sibling of /pending-approvals/:id/resolve just above, same
    // reasoning (see HUMAN_IN_THE_LOOP.md's "Durable questions" section):
    // no live sessionTurns entry assumed, resolving one just updates the
    // checkpoint and, once nothing's left outstanding, resumes the turn
    // fresh via resumeAgent + sessions.withSession.
    const pendingQuestionAnswerMatch = req.method === 'POST' && pathname.match(/^\/pending-questions\/([^/]+)\/answer$/)
    if (pendingQuestionAnswerMatch) {
      await handlePendingQuestionAnswer(req, res, decodeURIComponent(pendingQuestionAnswerMatch[1]))
      return
    }

    // Pending ask_user questions (see system-tools/ask_user.ts) — same
    // shape/reasoning as /approvals just above: a streamed chat turn
    // pushes its own 'question:pending' SSE event straight onto that
    // conversation (see playground.ts's inline card for it), so this is
    // the plain-JSON escape hatch for anything else — the non-streaming
    // /messages route, a plain CLI run's fallback console prompt aside,
    // or a client that wants to answer by hand. Scoped to one agent and,
    // when given, one exact session — every question always knows both
    // (see PendingQuestion's own doc comment), so unlike approvals this
    // scoping is never just best-effort.
    const questionsSessionMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/sessions\/([^/]+)\/questions$/)
    if (questionsSessionMatch) {
      const agent = decodeURIComponent(questionsSessionMatch[1])
      const sessionId = decodeURIComponent(questionsSessionMatch[2])
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ questions: listQuestions({ agent, sessionId }) }))
      return
    }
    const questionsAgentMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/questions$/)
    if (questionsAgentMatch) {
      const agent = decodeURIComponent(questionsAgentMatch[1])
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ questions: listQuestions({ agent }) }))
      return
    }
    const questionAnswerMatch = req.method === 'POST' && pathname.match(/^\/questions\/([^/]+)\/answer$/)
    if (questionAnswerMatch) {
      const id = decodeURIComponent(questionAnswerMatch[1])
      const body = await readJsonBody(req)
      const answer = String(body.answer ?? '')
      // Same "look up before deciding" reasoning as the approval route
      // just above.
      const found = findQuestion(id)
      if (!found) {
        res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: `No pending question '${id}' (already answered, timed out, or never existed).` }))
        return
      }
      answerQuestion(id, answer)
      // See the approval route's own doc comment for why a missing state
      // (or a question with no sessionId at all — see PendingQuestion's
      // own doc comment for when that happens) falls back to plain
      // {ok: true} instead.
      const state = found.sessionId ? sessionTurns.get(turnKey(found.agent, found.sessionId)) : undefined
      if (state && found.sessionId) {
        // See the approval route's own doc comment on this exact line —
        // same staleness hazard, same fix.
        state.bufferedSignal = null
        await raceAndRespond(res, found.agent, found.sessionId, state)
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true }))
      return
    }

    if (req.method === 'GET' && pathname === '/openapi.json') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(loopengineOpenApiSpec()))
      return
    }
    if (req.method === 'GET' && pathname === '/agents') {
      if (prefersHtml(req)) {
        res.writeHead(200, { 'content-type': 'text/html' }).end(agentsListPageHtml)
        return
      }
      const spaceParam = new URL(req.url ?? '/', 'http://localhost').searchParams.get('space') || undefined
      const described = describeApps()
      const allAgents = listAgents().map((name) => ({
        name,
        ...(getEntry(name)!.config.displayName ? { displayName: getEntry(name)!.config.displayName } : {}),
        space: getAgentSpace(name),
        systemPrompt: getEntry(name)!.config.systemPrompt,
        toSet: agentSettingsToSet(name),
        kit: agentKit(name, described),
        guards: hookFiles(name).length + (getEntry(name)!.config.hooks ? 1 : 0),
      }))
      const agents = spaceParam && spaceParam !== 'all' ? allAgents.filter((a) => matchesSpace(a.space, spaceParam)) : allAgents
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ agents }))
      return
    }
    if (req.method === 'POST' && pathname === '/agents') {
      await handleCreateAgent(req, res)
      return
    }
    // "Find your first agent": the page, and its routes.
    // The Goals page (a browser asking for a page), and its API.
    if (req.method === 'GET' && pathname === '/goals' && String(req.headers.accept ?? '').includes('text/html')) {
      // The header as the page will show it: one goal, a new goal handed
      // over from Home (it has the whole page), or the list (a plain new
      // goal is a dialog over it).
      const q = new URL(req.url ?? '/', 'http://localhost').searchParams
      const view = q.get('goal') ? 'goal' : q.has('new') && q.get('text') ? 'new' : 'goals'
      res.writeHead(200, { 'content-type': 'text/html' }).end(goalsPageAs(view))
      return
    }
    if (pathname === '/goals' || pathname.startsWith('/goals/')) {
      await handleGoals(req, res, pathname)
      return
    }
    // The Inbox (web/inbox-page.ts): every run as a conversation, and its
    // data. An approver or viewer gets it Inbox-only from the start, so the
    // rest of the sidebar never shows.
    if (req.method === 'GET' && pathname === '/inbox') {
      const page = inboxOnly(callerOf(req).role) ? inboxPageHtml.replace('<div class="le-app">', '<div class="le-app le-inbox-only">') : inboxPageHtml
      res.writeHead(200, { 'content-type': 'text/html' }).end(page)
      return
    }
    // Feedback on a run, from its conversation in the Inbox: anyone who
    // can decide there (approvers too; not viewers).
    const inboxFeedbackMatch = req.method === 'POST' && pathname.match(/^\/inbox\/cases\/([A-Za-z0-9_-]+)\/feedback$/)
    if (inboxFeedbackMatch) {
      const json = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
      if (!canDecide(callerOf(req).role)) return void json(403, { error: 'Your role can see the Inbox but not give feedback.' })
      const deps = inboxDepsFor(req)
      const run = deps.run ? await deps.run(inboxFeedbackMatch[1]) : undefined
      if (!run) return void json(404, { error: 'No such run: it may have been removed.' })
      try {
        const feedback = runFeedbackFrom(run, await readJsonBody(req), { source: 'inbox', by: changedBy(req) })
        await getAgentRunStore().update(run.run_id, (r) => r && { ...r, feedback })
        agentRunner.recordFeedback(run, feedback)
        return void json(200, { feedback })
      } catch (err) {
        return void json(err instanceof EvidenceError ? 400 : 500, { error: err instanceof Error ? err.message : String(err) })
      }
    }
    // Archiving a case, or bringing it back (POST or DELETE
    // /inbox/cases/:id/archive): anyone who can decide in the Inbox.
    const archiveMatch = (req.method === 'POST' || req.method === 'DELETE') && pathname.match(/^\/inbox\/cases\/([^/]+)\/archive$/)
    if (archiveMatch) {
      const json = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
      if (!canDecide(callerOf(req).role)) return void json(403, { error: 'Your role can see the Inbox but not change it.' })
      const id = decodeURIComponent(archiveMatch[1])
      const found = await getInboxCase(inboxDepsFor(req), id)
      if (!found) return void json(404, { error: 'No such run: it may have been removed.' })
      if (req.method === 'POST' && found.pending.length) return void json(400, { error: 'It waits on a person: decide first, then archive it.' })
      setArchived(projectDir(), [id], req.method === 'POST', changedBy(req))
      return void json(200, { archived: req.method === 'POST' })
    }
    if (req.method === 'GET' && (pathname === '/inbox/items' || pathname === '/inbox/count' || pathname.startsWith('/inbox/cases/'))) {
      const json = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
      // A case, or (…/export) its whole record as a file: the case, every
      // event in it, and the workflow and policies it ran under, word for word.
      const exportMatch = pathname.match(/^\/inbox\/cases\/([^/]+)\/export$/)
      if (exportMatch) {
        const found = await getInboxCase(inboxDepsFor(req), decodeURIComponent(exportMatch[1]))
        if (!found) return json(404, { error: 'No such run: it may have been removed.' })
        const run = found.run
        const workflowVersion = run ? agentVersionOf(run) : undefined
        const workflow = run && workflowVersion ? getVersion({ agent: run.agent, workflowId: run.workflow_id, kind: 'workflow' }, workflowVersion) : undefined
        const policies = run?.versions?.policies ? getVersion({ agent: '', workflowId: '', kind: 'policies' }, run.versions.policies) : undefined
        const trace = run && !inboxOnly(callerOf(req).role) ? await traceOfRun(run.agent, run.run_id) : undefined
        const record = {
          exportedAt: new Date().toISOString(),
          exportedBy: changedBy(req),
          case: found,
          events: run ? runEvents(run.run_id) : [],
          ...(trace ? { trace } : {}),
          ...(workflow ? { workflow: { version: workflow.number, savedAt: workflow.at, ...(workflow.by ? { savedBy: workflow.by } : {}), ...agentSnapshotFromContent(workflow.content) } } : {}),
          ...(policies ? { policies: { version: policies.number, savedAt: policies.at, text: policies.content } } : {}),
        }
        const name = `case-${(run?.workflow_id || 'chat').replace(/[^a-z0-9-]/gi, '')}-${found.id.slice(0, 8)}.json`
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'content-disposition': `attachment; filename="${name}"` }).end(JSON.stringify(record, null, 2))
        return
      }
      // Its trace (core/trace.ts): the prompt, each model call and each
      // tool call, word for word. Not for approvers and viewers: it holds
      // the agent's whole system prompt.
      const traceMatch = pathname.match(/^\/inbox\/cases\/([^/]+)\/trace$/)
      if (traceMatch) {
        if (inboxOnly(callerOf(req).role)) return json(403, { error: 'Only owners, admins and editors can read a trace.' })
        const found = await getInboxCase(inboxDepsFor(req), decodeURIComponent(traceMatch[1]))
        if (!found) return json(404, { error: 'No such run: it may have been removed.' })
        const trace = found.run ? await traceOfRun(found.run.agent, found.run.run_id) : undefined
        return trace ? json(200, trace) : json(404, { error: 'This conversation has no run to trace.' })
      }
      if (pathname.startsWith('/inbox/cases/')) {
        const found = await getInboxCase(inboxDepsFor(req), decodeURIComponent(pathname.slice('/inbox/cases/'.length)))
        return found ? json(200, found) : json(404, { error: 'No such run: it may have been removed.' })
      }
      const q = new URL(req.url ?? '/', 'http://localhost').searchParams
      const view = q.get('view') as InboxView | null
      const spaceParam = q.get('space') || undefined
      const listed = await listInbox(inboxDepsFor(req, spaceParam), { open: q.get('open') === '1', view: view && INBOX_VIEWS.includes(view) ? view : 'auto', q: q.get('q') ?? undefined, workflow: q.get('workflow') ?? undefined, agent: q.get('agent') ?? undefined, ...(['high', 'medium', 'low'].includes(q.get('impact') ?? '') ? { impact: q.get('impact') as 'high' | 'medium' | 'low' } : {}) })
      if (pathname === '/inbox/count') return json(200, { open: listed.open })
      // "Raise the auto-approve limit?" for those who can change it.
      const hints = inboxOnly(callerOf(req).role)
        ? []
        : limitHints({
            runs: await getAgentRunStore().list(),
            rulesFor: (agent) => (getEntry(agent) ? loadRules(getEntry(agent)!.config).rules : []),
            packOf: (agent, rule) => listInstalledAbilities(agent).find((a) => a.pack && a.actauthRules.includes(rule))?.name,
            labelOf: (agent) => getEntry(agent)?.config.displayName ?? agent,
          })
      return json(200, { ...listed, hints })
    }
    // Jobs are gone: a goal holds workflows and groups. Old links go to Goals.
    if (req.method === 'GET' && pathname === '/jobs') {
      res.writeHead(302, { location: '/goals' }).end()
      return
    }
    if (req.method === 'GET' && pathname === '/interview') {
      res.writeHead(200, { 'content-type': 'text/html' }).end(interviewPageHtml)
      return
    }
    if (pathname === '/interviews' || pathname.startsWith('/interviews/')) {
      await handleInterviews(req, res, pathname)
      return
    }
    if (pathname === '/workflows' || pathname === '/workflows/plan' || pathname.startsWith('/workflows/plan/') || pathname === '/workflows/check' || pathname === '/workflows/create') {
      await handleWorkflows(req, res, pathname)
      return
    }
    // An agent's tools from one connected app: which it has, and each
    // one's permission for this agent (the Apps tab's app picker).
    const agentAppMatch = pathname.match(/^\/agents\/([^/]+)\/apps\/([^/]+)$/)
    if (agentAppMatch) {
      await appsRoutes.handleAgentApp(req, res, decodeURIComponent(agentAppMatch[1]), decodeURIComponent(agentAppMatch[2]))
      return
    }
    // The secret run callbacks are signed with, for whoever checks them.
    if (req.method === 'GET' && pathname === '/runs/callback-secret') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ secret: callbackSecret() }))
      return
    }
    // A workflow run's trace (web/run-trace.ts): its version, input, final
    // output, model, tool calls, every step, error, duration, cost and
    // feedback.
    const agentRunTraceMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/runs\/([A-Za-z0-9_-]+)\/trace$/)
    if (agentRunTraceMatch) {
      const agentName = decodeURIComponent(agentRunTraceMatch[1])
      const trace = getEntry(agentName) ? await traceOfRun(agentName, agentRunTraceMatch[2]) : undefined
      res.writeHead(trace ? 200 : 404, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        .end(JSON.stringify(trace ?? { error: `no run ${agentRunTraceMatch[2]} for ${agentName}` }))
      return
    }
    // One workflow run, by the runId its POST .../run returned.
    const agentRunMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/runs\/([A-Za-z0-9_-]+)$/)
    if (agentRunMatch) {
      const agentName = decodeURIComponent(agentRunMatch[1])
      const run = getEntry(agentName) ? await getAgentRun(agentName, agentRunMatch[2]) : undefined
      res.writeHead(run ? 200 : 404, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        .end(JSON.stringify(run ?? { error: `no run ${agentRunMatch[2]} for ${agentName}` }))
      return
    }
    // Feedback on a finished workflow run, from the app that used its
    // result or a person: the text actually used, and/or good or bad.
    const runFeedbackMatch = req.method === 'POST' && pathname.match(/^\/agents\/([^/]+)\/runs\/([A-Za-z0-9_-]+)\/feedback$/)
    if (runFeedbackMatch) {
      const agentName = decodeURIComponent(runFeedbackMatch[1])
      const run = getEntry(agentName) ? await getAgentRun(agentName, runFeedbackMatch[2]) : undefined
      const reply = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
      if (!run) return void reply(404, { error: `no run ${runFeedbackMatch[2]} for ${agentName}` })
      try {
        // An app says where its feedback came from and who gave it; from
        // the console, it's the person signed in.
        const body = await readJsonBody(req)
        const fromApp = callerOf(req).role === 'api'
        const by = fromApp && typeof body.by === 'string' && body.by.trim() ? `${body.by.trim()} (${changedBy(req)})` : changedBy(req)
        const feedback = runFeedbackFrom(run, body, { source: feedbackSourceOf(body.source) ?? (fromApp ? 'api' : 'console'), by })
        const updated = await getAgentRunStore().update(run.run_id, (r) => r && { ...r, feedback })
        agentRunner.recordFeedback(run, feedback)
        return void reply(200, updated)
      } catch (err) {
        return void reply(err instanceof EvidenceError ? 400 : 500, { error: err instanceof Error ? err.message : String(err) })
      }
    }
    // ---- First-class Agent-native routes (Versioning & Rollback, Evals & LLM Judge,
    // Auto-Improve & Auto-Rollback, Run History & Traces, Webhooks & Triggers) ----
    // GET /agents/:name/runs — list this agent's runs (optional ?job=<id>&limit=<n>)
    const agentRunsListMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/runs$/)
    if (agentRunsListMatch) {
      const agentName = decodeURIComponent(agentRunsListMatch[1])
      if (!getEntry(agentName)) {
        res.writeHead(404, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ error: `unknown agent '${agentName}'` }))
        return
      }
      const q = new URL(req.url ?? '/', 'http://localhost').searchParams
      const jobFilter = q.get('job') || q.get('workflow') || undefined
      const limit = Math.min(Math.max(Number(q.get('limit')) || 50, 1), 200)
      const runs = await listAgentRuns(agentName, { ...(jobFilter ? { workflowId: jobFilter } : {}), limit })
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ runs }))
      return
    }
    // GET /agents/:name/job — primary job metadata & Auto-Improve settings for this agent
    const agentPrimaryJobMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/job$/)
    if (agentPrimaryJobMatch) {
      const agentName = decodeURIComponent(agentPrimaryJobMatch[1])
      const entry = getEntry(agentName)
      if (!entry) {
        res.writeHead(404, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ error: `unknown agent '${agentName}'` }))
        return
      }
      const job = ensurePrimaryJob(agentName, entry.config)
      const version = await noteAgentVersionSnapshot(agentName, job.id)
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({
        agent: agentName,
        job,
        version: version ?? null,
        autoImprove: agentAutoImproveChannels(job),
      }))
      return
    }
    // Evals & LLM Judge directly on an agent: /agents/:name/evals(/*)
    const agentEvalsMatch = pathname.match(/^\/agents\/([^/]+)\/evals(?:\/(run|cases|candidates|settings|judge|improve|models|try))?(?:\/([a-z0-9]+))?$/)
    if (agentEvalsMatch) {
      await handleAgentEvals(req, res, decodeURIComponent(agentEvalsMatch[1]), PRIMARY_JOB_ID, agentEvalsMatch[2], agentEvalsMatch[3])
      return
    }
    // Webhooks / triggers directly on an agent: /agents/:name/triggers(/*)
    const agentTriggersMatch = pathname.match(/^\/agents\/([^/]+)\/triggers(?:\/([A-Za-z0-9_-]+))?(?:\/(rotate))?$/)
    if (agentTriggersMatch) {
      await handleAgentTriggers(req, res, decodeURIComponent(agentTriggersMatch[1]), PRIMARY_JOB_ID, agentTriggersMatch[2], agentTriggersMatch[3])
      return
    }
    // Audit & printable report directly on an agent: GET /agents/:name/audit(/report)
    const agentAuditMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/audit(\/report)?$/)
    if (agentAuditMatch) {
      const agentName = decodeURIComponent(agentAuditMatch[1])
      const q = new URL(req.url ?? '/', 'http://localhost').searchParams
      const iso = (v: string | null) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : undefined)
      const until = iso(q.get('until')) ?? new Date().toISOString()
      const since = iso(q.get('since')) ?? new Date(Date.parse(until) - 30 * 24 * 60 * 60 * 1000).toISOString()
      const audit = getEntry(agentName) ? await agentAuditOf(agentName, PRIMARY_JOB_ID, since, until) : undefined
      if (!audit) {
        res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: `No agent ${agentName}.` }))
        return
      }
      const report = agentAuditMatch[2] === '/report'
      if (!report || q.get('format') === 'json') {
        const generated = { generatedAt: new Date().toISOString(), generatedBy: changedBy(req), ...audit }
        const name = `audit-${agentName}-${since.slice(0, 10)}-to-${until.slice(0, 10)}.json`
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', ...(report ? { 'content-disposition': `attachment; filename="${name}"` } : {}) }).end(JSON.stringify(report ? generated : audit, null, report ? 2 : 0))
        return
      }
      const period = `since=${encodeURIComponent(since)}&until=${encodeURIComponent(until)}`
      const html = agentAuditReportHtml(audit, {
        generatedAt: new Date().toISOString(),
        by: changedBy(req),
        jsonHref: `${pathname}?${period}&format=json`,
        traceHref: (runId) => `/agents/config?agent=${encodeURIComponent(agentName)}&tab=runs&run=${encodeURIComponent(runId)}`,
        pageHref: `/audit?agent=${encodeURIComponent(agentName)}`,
      })
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(html)
      return
    }
    // Drafts directly on an agent: /agents/:name/draft(/*)
    const agentDraftMatch = pathname.match(/^\/agents\/([^/]+)\/draft(?:\/(messages|schedules|webhooks))?(?:\/([A-Za-z0-9_-]+))?(?:\/(restore))?$/)
    if (agentDraftMatch) {
      await handleAgentDraft(req, res, decodeURIComponent(agentDraftMatch[1]), PRIMARY_JOB_ID, agentDraftMatch[2], agentDraftMatch[3], agentDraftMatch[4])
      return
    }
    // Versioning, Rollback, Run, Health, Feedback, Auto-Improve, Publish directly on an agent:
    // /agents/:name/(run|preview|versions|health|publish|feedback|improve|nudges|auto-improve|nudge|improvement|rollback|todos)
    const agentActionMatch = pathname.match(/^\/agents\/([^/]+)\/(run|preview|versions|health|publish|feedback|improve|nudges|auto-improve|nudge|improvement|rollback|todos)(?:\/([1-9][0-9]*)\/restore)?$/)
    if (agentActionMatch && (!agentActionMatch[3] || agentActionMatch[2] === 'versions')) {
      const normalizedAction = agentActionMatch[2] === 'auto-improve' ? 'nudges' : agentActionMatch[2]
      await handleAgentJobAction(req, res, decodeURIComponent(agentActionMatch[1]), PRIMARY_JOB_ID, normalizedAction, agentActionMatch[3] ? Number(agentActionMatch[3]) : undefined)
      return
    }

    const evalsMatch = pathname.match(/^\/agents\/([^/]+)\/workflows\/([a-z0-9-]+)\/evals(?:\/(run|cases|candidates|settings|judge|improve|models|try))?(?:\/([a-z0-9]+))?$/)
    if (evalsMatch) {
      await handleAgentEvals(req, res, decodeURIComponent(evalsMatch[1]), evalsMatch[2], evalsMatch[3], evalsMatch[4])
      return
    }
    const triggersMatch = pathname.match(/^\/agents\/([^/]+)\/workflows\/([a-z0-9-]+)\/triggers(?:\/([A-Za-z0-9_-]+))?(?:\/(rotate))?$/)
    if (triggersMatch) {
      await handleAgentTriggers(req, res, decodeURIComponent(triggersMatch[1]), triggersMatch[2], triggersMatch[3], triggersMatch[4])
      return
    }
    // A workflow's audit for a period (?since, ?until; the last 30 days
    // by default): as JSON, or …/report to read and print, or
    // …/report?format=json to download.
    const workflowAuditMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/workflows\/([a-z0-9-]+)\/audit(\/report)?$/)
    if (workflowAuditMatch) {
      const agentName = decodeURIComponent(workflowAuditMatch[1])
      const q = new URL(req.url ?? '/', 'http://localhost').searchParams
      const iso = (v: string | null) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : undefined)
      const until = iso(q.get('until')) ?? new Date().toISOString()
      const since = iso(q.get('since')) ?? new Date(Date.parse(until) - 30 * 24 * 60 * 60 * 1000).toISOString()
      const audit = getEntry(agentName) ? await agentAuditOf(agentName, workflowAuditMatch[2], since, until) : undefined
      if (!audit) {
        res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: `No workflow ${workflowAuditMatch[2]} on ${agentName}.` }))
        return
      }
      const report = workflowAuditMatch[3] === '/report'
      if (!report || q.get('format') === 'json') {
        const generated = { generatedAt: new Date().toISOString(), generatedBy: changedBy(req), ...audit }
        const name = `audit-${audit.workflow.id}-${since.slice(0, 10)}-to-${until.slice(0, 10)}.json`
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', ...(report ? { 'content-disposition': `attachment; filename="${name}"` } : {}) }).end(JSON.stringify(report ? generated : audit, null, report ? 2 : 0))
        return
      }
      const period = `since=${encodeURIComponent(since)}&until=${encodeURIComponent(until)}`
      const html = agentAuditReportHtml(audit, {
        generatedAt: new Date().toISOString(),
        by: changedBy(req),
        jsonHref: `${pathname}?${period}&format=json`,
        traceHref: (runId) => `/workflows/${encodeURIComponent(agentName)}/${encodeURIComponent(audit.workflow.id)}?wtab=activity&run=${encodeURIComponent(runId)}`,
        pageHref: `/audit?agent=${encodeURIComponent(agentName)}&workflow=${encodeURIComponent(audit.workflow.id)}`,
      })
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(html)
      return
    }
    // A workflow's draft, part by part (web/workflow-drafts.ts).
    const draftMatch = pathname.match(/^\/agents\/([^/]+)\/workflows\/([a-z0-9-]+)\/draft(?:\/(messages|schedules|webhooks))?(?:\/([A-Za-z0-9_-]+))?(?:\/(restore))?$/)
    if (draftMatch) {
      await handleAgentDraft(req, res, decodeURIComponent(draftMatch[1]), draftMatch[2], draftMatch[3], draftMatch[4], draftMatch[5])
      return
    }
    const agentWorkflowsMatch = pathname.match(/^\/agents\/([^/]+)\/workflows(?:\/([a-z0-9-]+))?(?:\/(run|runs|preview|messages|versions|health|publish|feedback|improve|nudges|nudge|improvement|rollback|todos|tools))?(?:\/([1-9][0-9]*)\/restore)?$/)
    if (agentWorkflowsMatch && (!agentWorkflowsMatch[4] || agentWorkflowsMatch[3] === 'versions')) {
      await handleAgentJobAction(req, res, decodeURIComponent(agentWorkflowsMatch[1]), agentWorkflowsMatch[2], agentWorkflowsMatch[3], agentWorkflowsMatch[4] ? Number(agentWorkflowsMatch[4]) : undefined)
      return
    }
    // Legacy /templates redirects to Radar.
    if (req.method === 'GET' && pathname === '/templates') {
      res.writeHead(302, { location: '/radar' }).end()
      return
    }
    const editAgentMatch = req.method === 'PUT' && pathname.match(/^\/agents\/([^/]+)$/)
    if (editAgentMatch) {
      await handleEditAgent(req, res, decodeURIComponent(editAgentMatch[1]))
      return
    }
    const deleteAgentMatch = req.method === 'DELETE' && pathname.match(/^\/agents\/([^/]+)$/)
    if (deleteAgentMatch) {
      await handleDeleteAgent(req, res, decodeURIComponent(deleteAgentMatch[1]))
      return
    }

    // Global config & settings routes (web/http/config-routes.ts).
    if (await configRoutes.handleConfigRoute(req, res, pathname)) return

    // The Audit page (web/audit-page.ts) for a browser; for anything
    // else the log itself: changes, decisions, answers and feedback,
    // newest first, filtered (core/audit-store.ts's listEvents).
    if (req.method === 'GET' && pathname === '/audit' && String(req.headers.accept ?? '').includes('text/html')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(auditPageFor(auditFilters()))
      return
    }
    // Policies & Guards (/policies): every agent's permission rules and
    // the guards that check its tools (web/policies-page.ts).
    if (req.method === 'GET' && pathname === '/policies') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(policiesPageHtml)
      return
    }
    if (req.method === 'GET' && pathname === '/policies/overview') {
      const agents = await Promise.all(listAgents().filter((name) => getEntry(name)).map(async (name) => {
        const config = getEntry(name)!.config
        // Loading its guards says whether they're the ones running.
        let guardsState: GuardsState
        try {
          guardsState = (await loadDefaultHooks(config)) ? { state: 'active' } : { state: 'none' }
        } catch (err) {
          guardsState = guardsStateOf(err)
        }
        const tools = (await loadAllAgentTools(config).catch(() => ({ all: [] as ToolDefinition[] }))).all.map((t) => ({ name: t.name, reads: config.isSafeTool ? config.isSafeTool({ id: '', name: t.name, execute: async () => undefined }) : t.safe === true, example: exampleArgs(t.input_schema) }))
        return { name, label: config.displayName ?? name, guardsState, tools, ...(config.hooks ? { hooks: config.hooks } : {}) }
      }))
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(policiesOverview(agents)))
      return
    }
    // Channels & API (/channels): each agent's messaging apps, every
    // workflow's incoming webhooks, and the API (web/channels-page.ts).
    if (req.method === 'GET' && pathname === '/channels') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(channelsPageHtml)
      return
    }
    if (req.method === 'GET' && pathname === '/channels/overview') {
      const agents = listAgents().flatMap((name) => {
        const entry = getEntry(name)
        return entry ? [{ name, label: entry.config.displayName ?? name, dir: agentDirFor(entry.config) }] : []
      })
      const triggers = (await Promise.all(agents.map((a) => listAgentTriggers(a.name).catch(() => [])))).flat()
      const workflows = agents.flatMap((a) => readAgentJobs(a.dir).map((w) => ({ agent: a.name, id: w.id, title: w.title })))
      const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
      const runs = (await getAgentRunStore().list()).filter((r) => r.started_at >= since && r.callbacks?.length)
      const body = channelsOverview({
        agents, triggers, workflows, runs,
        workflowTitle: (agent, id) => readAgentJob(agentDir(agent), id)?.title,
        notifierDeliveries: agents.flatMap((a) => listDeliveries(a.name)),
        callbackHost: (run) => { try { return run.callback_url ? new URL(run.callback_url).host : undefined } catch { return undefined } },
      })
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
      return
    }
    // One customer's history (customer_id on the API): the tool calls that
    // ran for them, their runs, and the audit events about them.
    const customerMatch = pathname.match(/^\/customers\/([^/]+)\/activity$/)
    if (req.method === 'GET' && customerMatch) {
      let customerId: string | undefined
      try {
        customerId = normalizeCustomerId(decodeURIComponent(customerMatch[1]!))
      } catch (err) {
        res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }))
        return
      }
      if (!customerId) {
        res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'a customer id is required' }))
        return
      }
      const days = Math.min(Math.max(Number(new URL(req.url ?? '/', 'http://localhost').searchParams.get('days')) || 90, 1), 365)
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
      const runs = (await getAgentRunStore().list()).filter((r) => r.customer_id === customerId && r.started_at >= since)
      const body = {
        customer: customerId,
        days,
        calls: customerCalls(customerId, since),
        runs: runs.map((r) => ({ runId: r.run_id, agent: r.agent, workflowId: r.workflow_id, status: r.status, startedAt: r.started_at, ...(r.decisions?.length ? { decisions: r.decisions } : {}) })),
        events: listEvents({ customer: customerId, since, limit: 500 }),
      }
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
      return
    }
    if (req.method === 'GET' && (pathname === '/audit' || pathname === '/audit/events')) {
      const events = listEvents(eventFilterOf(req))
      const names = auditNames()
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ events: events.map((e) => ({ ...e, ...eventAction(e, names) })), next: events.length ? events.at(-1)!.id : null }))
      return
    }
    // Checks the log's hash chain, every event in order.
    if (req.method === 'GET' && pathname === '/audit/verify') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(verifyEventChain()))
      return
    }
    // The same log as a CSV file, up to 10,000 rows.
    if (req.method === 'GET' && (pathname === '/audit/events.csv' || pathname === '/audit/events.json')) {
      const filter = eventFilterOf(req)
      const events: ReturnType<typeof listEvents> = []
      let before = filter.before
      while (events.length < 10_000) {
        const page = listEvents({ ...filter, limit: 500, ...(before ? { before } : {}) })
        events.push(...page)
        if (page.length < 500) break
        before = page.at(-1)!.id
      }
      const day = new Date().toISOString().slice(0, 10)
      if (pathname.endsWith('.json')) {
        // Every field as stored, with its hash and the one before it, so a
        // copy can be checked on its own.
        const names = auditNames()
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': `attachment; filename="audit-${day}.json"` }).end(JSON.stringify({ exported_at: new Date().toISOString(), events: events.map((e) => ({ ...e, ...eventAction(e, names) })) }, null, 2))
        return
      }
      res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': `attachment; filename="audit-${day}.csv"` }).end('\ufeff' + eventsCsv(events, auditNames()))
      return
    }
    // Every case kept, searched (the Audit page's Cases).
    if (req.method === 'GET' && pathname === '/audit/cases') {
      const q = new URL(req.url ?? '/', 'http://localhost').searchParams
      const status = q.get('status')
      const runs = await searchAgentRuns({
        ...(q.get('q') ? { q: q.get('q')! } : {}),
        ...(q.get('agent') ? { agent: q.get('agent')! } : {}),
        ...(q.get('workflow') ? { workflowId: q.get('workflow')! } : {}),
        ...(status === 'running' || status === 'awaiting_approval' || status === 'done' || status === 'error' ? { status } : {}),
        ...(q.get('by') ? { by: q.get('by')! } : {}),
        ...(q.get('since') ? { since: q.get('since')! } : {}),
        ...(q.get('until') ? { until: q.get('until')! } : {}),
        ...(q.get('before') ? { before: q.get('before')! } : {}),
        ...(q.get('flag') === 'overruled' || q.get('flag') === 'bad' || q.get('flag') === 'asked' ? { flag: q.get('flag') as 'overruled' | 'bad' | 'asked' } : {}),
        limit: 50,
      })
      // Which are eval cases already: each workflow's cases, read once.
      const saved = new Map<string, Set<string>>()
      const isCase = (r: AgentRun): boolean => {
        const key = `${r.agent}/${r.workflow_id}`
        if (!saved.has(key)) {
          let ids = new Set<string>()
          try {
            if (r.workflow_id && getEntry(r.agent)) ids = new Set(readAgentEvals(agentDir(r.agent), r.workflow_id).cases.map((c) => c.fromRun).filter((x): x is string => Boolean(x)))
          } catch {}
          saved.set(key, ids)
        }
        return saved.get(key)!.has(r.run_id)
      }
      const cases = runs.map((r) => caseRow(r, inboxDeps.workflowTitle(r.agent, r.workflow_id), isCase(r)))
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ cases, next: runs.length === 50 ? runs.at(-1)!.started_at : null }))
      return
    }
    // What the Audit page's filters offer: agents, workflows, people.
    if (req.method === 'GET' && pathname === '/audit/filters') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(auditFilters()))
      return
    }

    // Browser page: lists every registered agent and renders its full
    // config (tools, permissions, sessionIdFor, ...) via the JSON route
    // below — see web/agents-config-page.ts. A fixed two-segment
    // path, so it can't collide with the three-segment
    // /agents/:name/config regex right below it.
    if (req.method === 'GET' && pathname === '/agents/config') {
      res.writeHead(200, { 'content-type': 'text/html' }).end(agentsConfigPageHtml)
      return
    }

    const configMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/config$/)
    if (configMatch) {
      const agentName = decodeURIComponent(configMatch[1])
      const entry = getEntry(agentName)
      if (!entry) {
        res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: `unknown agent '${agentName}'` }))
        return
      }
      // describeAgent dynamically imports this agent's own tools/index.ts
      // (loadDefaultTools) — a broken import there (a bad tool file, a
      // dependency the agent's own code needs but doesn't have) throws.
      // Computed before writeHead, not chained directly into .end() as an
      // argument — chaining would send the 200 status line first, then
      // throw while still computing the body, leaving the connection
      // open with headers sent but no body ever written (a client-side
      // "Unexpected end of JSON input", not a clear error) instead of a
      // real 500 with an actual message.
      let described: Record<string, unknown>
      try {
        described = await describeAgent(entry)
      } catch (err) {
        res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(described))
      return
    }

    // Modular admin & file route groups (web/http/*-routes.ts).
    if (await toolsAdminRoutes.handleToolsAdminRoute(req, res, pathname)) return
    if (await skillsEnvRoutes.handleSkillsEnvRoute(req, res, pathname)) return
    if (await notifierRoutes.handleNotifierRoute(req, res, pathname)) return
    if (await schedulesRoutes.handleSchedulesRoute(req, res, pathname)) return
    if (await contextRoutes.handleContextRoute(req, res, pathname)) return
    if (await spacesRoutes.handle(req, res, pathname)) return
    if (await radarRoutes.handle(req, res, pathname)) return
    if (await keysRoutes.handleKeysRoute(req, res, pathname)) return

    const pendingListMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/pending$/)
    if (pendingListMatch) {
      await handlePendingGet(res, decodeURIComponent(pendingListMatch[1]))
      return
    }

    if (pathname.startsWith('/config/apps')) {
      await appsRoutes.handleApps(req, res, pathname)
      return
    }
    if (await abilitiesRoutes.handleAbilitiesRoute(req, res, pathname)) return
    if (await actauthRoutes.handleActauthRoute(req, res, pathname)) return
    if (await handleFilesRoute(req, res, pathname)) return

    const match = req.method === 'POST' && pathname.match(/^\/agents\/([^/]+)\/messages$/)
    if (!match) {
      res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'not found' }))
      return
    }

    await handleMessages(req, res, decodeURIComponent(match[1]))
  } catch (err) {
    // headersSent means some route already called writeHead (200,
    // usually) before an awaited call after it threw — the exact
    // "Unexpected end of JSON input" symptom on the client, since
    // res.end() here with no argument sends an empty body under
    // already-committed headers. Logged, not just silently ended, so
    // that symptom is actually diagnosable from the server side instead
    // of a client-side error with no server-side trace at all.
    console.error('[loopengine] unhandled error in request handler:', err)
    if (res.headersSent) {
      res.end()
    } else if (err instanceof RequestBodyTooLargeError) {
      res.writeHead(413, { 'content-type': 'application/json' }).end(JSON.stringify({ error: err.message }))
    } else if (err instanceof URIError) {
      res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'malformed URL encoding' }))
    } else {
      res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: String(err) }))
    }
  }
})

const port = Number(process.env.PORT ?? 8787)
server.listen(port, () => {
  console.log(`agent API listening on :${port}`)
  void warmAgentTools()
  // The goal planner's playbook: the bundled one, plus the latest one a
  // Cloud workspace fetches daily (core/playbook-sync.ts).
  setPlaybookProjectDir(projectDir())
  setProfileProject(projectDir())
  startPlaybookSync(projectDir(), (m) => console.log(m))
  // Goals saved before jobs are rewritten as goals with jobs, once.
  try {
    const moved = migrateGoalFiles(goalsDeps)
    if (moved) console.log(`[loopengine] moved ${moved} goal${moved === 1 ? '' : 's'} to jobs`)
  } catch (err) {
    console.error('[loopengine] moving goals to jobs failed:', err)
  }
  // Lever events: built goal workflows checked daily (kept, used,
  // removed), and sent to loopengine.co while sharing is on.
  const checkGoals = () => void checkBuiltWorkflows(goalsDeps).catch((err) => console.error('[loopengine] checking goal workflows failed:', err))
  checkGoals()
  setInterval(checkGoals, 24 * 60 * 60 * 1000).unref()
  const checkHealth = () => {
    void sendHealthAlerts().catch((err) => console.error('[loopengine] checking workflow health failed:', err))
    void sendWaitingReminders().catch((err) => console.error('[loopengine] reminding of waiting requests failed:', err))
  }
  setInterval(checkHealth, 60 * 60 * 1000).unref()
  startLeverEventsSync(projectDir(), (m) => console.log(m))
  reportAgentNames()
  // LOOPENGINE_SCHEDULER=off leaves scheduling to another process.
  // Workflows from before they were skills move into their skills first,
  // so their schedules run them.
  const startScheduling = async () => {
    for (const name of listAgents()) await migrateAgentWorkflows(name, agentDir(name)).catch((err) => console.error(`[loopengine] moving ${name}'s workflows.yml failed:`, err))
    // A workflow schedule's old "send result" box becomes the workflow's own.
    await moveScheduleResultsToWorkflows((name) => (getEntry(name) ? agentDir(name) : undefined))
      .then((moved) => { if (moved.length) console.log(`[loopengine] workflows now posting their results to chat (moved from their schedules): ${moved.join(', ')}`) })
      .catch((err) => console.error('[loopengine] moving schedules\' result settings failed:', err))
    if (process.env.LOOPENGINE_SCHEDULER !== 'off') {
      await agentRunner.recover()
      await scheduler.start()
      // Context sources due to run (core/context/sources.ts), checked each minute.
      setInterval(() => void tickSources(sourceKey, new Date(), digestSource).catch((err) => console.error('[loopengine] context sources failed:', err)), 60_000).unref()
    }
  }
  void startScheduling().catch((err) => console.error('[loopengine] scheduler failed to start:', err))
})

// An agent that leaves `tools` unset gets its tools/ folder imported
// lazily, on its first turn. Importing every agent's tools (and
// subagents) right at startup instead means anything an ability's tool
// file starts on load — a background timer, say — runs from boot, not
// only after someone first talks to that agent. A broken tool file is
// logged and skipped; its agent still fails loudly on its own first turn.
async function warmAgentTools(): Promise<void> {
  for (const name of listAgents()) {
    const entry = getEntry(name)
    if (!entry) continue
    try {
      if (entry.config.tools === undefined) await loadDefaultTools(entry.config)
      await loadSubagentAsTools(entry.config)
    } catch (err) {
      console.error(`[loopengine] could not load tools for agent '${name}' at startup:`, err instanceof Error ? err.message : err)
    }
  }
}

// server.close() alone only stops accepting *new* connections — it
// doesn't wait for existing ones, and the old code called process.exit
// right after it regardless, killing every still-open connection
// immediately. A long-lived SSE stream (the Playground's own
// /messages/stream, open for a whole turn — longer still if the model
// polls a background job within that same turn) dies mid-response, and
// whatever's in front of this process (a load balancer, a reverse
// proxy) sees the backend vanish mid-stream and reports a 502 to
// whoever was watching it — confirmed live: a `pm2 restart` while an
// image-generation batch was in progress produced exactly that. Now
// actually waits for server.close()'s own callback (fires once every
// in-flight connection has closed on its own) before tearing anything
// else down — bounded by LOOPENGINE_SHUTDOWN_GRACE_MS so a genuinely
// stuck connection can't hang a deploy forever. Whatever's orchestrating
// the restart (pm2's own kill_timeout, a container platform's own grace
// period) needs to be at least this long too, or it'll SIGKILL out from
// under this before the wait finishes — SIGKILL can't be caught or
// delayed by anything here.
//
// This only protects the *connection* a request/stream is running
// over. A tool's own background work that isn't awaited by its
// execute() call (lp-product-ad-images' own generate_google_ad_images,
// which returns a job_id immediately and keeps generating after — see
// that tool's own doc comment) isn't tied to any connection at all, and
// still dies the instant process.exit runs regardless of how long this
// grace period is — there's no persistent job queue here surviving a
// process restart, just this one process's own event loop.
async function shutdown() {
  if (shuttingDown) return
  console.log('[loopengine] shutting down — draining in-flight requests...')
  shuttingDown = true
  scheduler.stop()
  const graceMs = Number(process.env.LOOPENGINE_SHUTDOWN_GRACE_MS ?? 30000)
  const closed = new Promise<void>((resolve) => server.close(() => resolve()))
  // HTTP keep-alive means a connection whose last request already
  // finished doesn't close itself — it sits open, idle, waiting for a
  // *next* request that (mid-restart) is never coming, which would
  // otherwise hold server.close()'s own callback back for the entire
  // grace period even though nothing real is still in flight on it —
  // confirmed live: an idle keep-alive socket alone reproduced the full
  // wait. closeIdleConnections() (Node >= 18.2) drops exactly those
  // (never an actively-streaming request/response, which is the one
  // thing this whole function exists to protect) right away — but only
  // the ones idle *at the instant it's called*. A connection that's
  // still active right now (the actual case this whole function exists
  // to protect) goes idle *later*, once its own response finishes, so a
  // single call up front misses it — confirmed live: without the
  // repeated sweep below, that connection's own idle socket still held
  // the grace period open right up to the timeout, same as if this call
  // were never made at all. Repeating it on an interval catches that as
  // soon as it happens, instead of only ever catching sockets already
  // idle before shutdown even began.
  server.closeIdleConnections()
  const sweep = setInterval(() => server.closeIdleConnections(), 1000)
  const timedOut = new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), graceMs))
  const outcome = await Promise.race([closed.then(() => 'closed' as const), timedOut])
  clearInterval(sweep)
  if (outcome === 'timeout') {
    console.log(`[loopengine] shutdown grace period (${graceMs}ms) elapsed with connections still open — exiting anyway`)
  }
  await closeMcpConnections().catch(() => {})
  await checkpoints.close().catch(() => {})
  await sessions.close()
  process.exit(0)
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
