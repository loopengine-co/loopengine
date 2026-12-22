// The public API — everything a consumer building on loopengine needs to
// define and run their own agent. `agents/*.ts`, `core/agent-registry.ts`,
// `adapters/*.ts`, and the Dockerfile are this repo's own reference app
// built on top of this surface, not part of it — see the README section
// "Using loopengine as a library" for the boundary and why.
export { runAgent } from '#core/run-agent.js'
export { agentFiles, createSharedToken, verifySharedToken, sharedFilesRoot, setSharedLinkBase } from '#core/shared-files.js'
export { setBackgroundFinisher, backgroundFor, backgroundReported, backgroundResultMessage, backgroundRunning, type BackgroundJob } from '#core/background-work.js'
export { handleSharedLink } from '#web/http/shared-files-route.js'
export { storageSigners } from '#core/storage-signers/index.js'
export type { SignRequest, StorageSigner } from '#core/storage-signers/types.js'
export type {
  Message,
  ModelCall,
  ModelContentBlock,
  ModelResponse,
  RunAgentOptions,
  RunAgentResult,
} from '#core/run-agent.js'

export { sanitizeToolPreview } from '#core/agent-config.js'
export type {
  AgentConfig,
  AgentHooks,
  AgentModelConfig,
  ModelProviderConfig,
  SpendCaps,
  BeforeReplyHookContext,
  BeforeReplyHookResult,
  BeforeToolCallHookContext,
  BeforeToolCallHookResult,
  AfterToolCallHookContext,
  AfterToolCallHookResult,
  ApprovalRequestedHookContext,
  ApprovalResolvedHookContext,
  RunCompleteHookContext,
  ToolSchema,
  ToolDefinition,
  ToolContext,
  AgentFiles,
  AgentEnv,
  ToolPreview,
  ToolPreviewImpact,
  ToolPreviewField,
  ToolPreviewDiff,
  ToolPreviewLink,
} from '#core/agent-config.js'
export { createAgentEnv, agentDir, agentDirFor, envScopeOf, type EnvScope } from '#core/agent-env.js'
export { FileSecretStore, setSecretStore, getSecretStore, type SecretStore } from '#core/secret-store.js'
export { signProxyIdentity, verifyProxyIdentity, TRUSTED_PROXY_IDENTITY_HEADER, type ProxyIdentity } from '#core/trusted-proxy.js'
export { setUsageSink, recordUsage, sessionUsage, usageBySession, usageSince, agentSessionsSince, agentTokensSince, type UsageEvent, type UsageSink, type UsageRow } from '#core/usage.js'
export { changeOf, keptBody, describeChanges, changesSummary, type Change, type FieldChange } from '#web/change-log.js'
export { eventText, eventsCsv, eventAction, caseRow, type AuditCaseRow, type EventAction, type EventNames } from '#web/audit-admin.js'
export { auditPageHtml, auditPageFor } from '#web/audit-page.js'
export { buildWorkflowAudit, lineDiff, type WorkflowAudit, type WorkflowAuditInput, type AuditCounts, type AuditPerson, type AuditDecision, type AuditVersion, type AuditCase } from '#web/workflow-audit.js'
export { workflowAuditReportHtml } from '#web/workflow-audit-report.js'
export { workflowHealth, healthAlerts, improvementFocus, improvementOutcome, REGRESSION_MIN_RUNS, CONFIRM_MIN_RUNS, type ImprovementWatch, type ImprovementOutcome, type ImprovementFocus, type ImprovementStatus, type WorkflowHealth, type HealthNumbers, type HealthVersion, type HealthDay, type HealthAlert, type HealthMeasure } from '#web/workflow-health.js'
export { setRunObserver, reportRun, usedTool, toolsRun, type RunEvent, type RunEventSource, type RunObserver } from '#core/run-events.js'
export { readNotifierFile, writeNotifierFile, removeNotifierFile, validateNotifierFile, notifierConfigFromFile, NotifierFileError, NOTIFIER_SECRET_VARS, type NotifierFile, type MessagingApprover } from '#core/notifier-file.js'
export { listDeliveries, recordDelivery, type NotifierDelivery } from '#core/notifier-deliveries.js'
export { describeNotifier } from '#core/http-notifier.js'
export { Scheduler, ScheduleError, FileSchedulerStore, getSchedulerStore, setSchedulerStore, createScheduledTask, listScheduledTasks, getScheduledTask, cancelScheduledTask, pauseScheduledTask, resumeScheduledTask, runScheduledTaskNow, setScheduledTaskNotify, updateScheduledTask, deleteScheduledTask, nextScheduledWakeAt, moveScheduledTasksToTimeZone, importLegacyScheduledTasks, parseEvery, describeSchedule, type ScheduledTask, type ScheduledTaskRun, type ScheduledTaskStatus, type Schedule, type SchedulerStore, type FireTask, type CreateScheduledTaskInput, type UpdateScheduledTaskInput } from '#core/scheduler.js'
export { NOTIFIER_SLACK_SIGNING_SECRET_VAR } from '#core/notifier-file.js'
export { firstSighting, handleInboundMessage, handleMessagingAction, settleRequest, settleThreadChoice, isPlainApproval, outcomeText, followUpText, type MessagingDeps, type MessagingDecision, type DecisionOutcome } from '#core/messaging/engine.js'
export { handleJobMessage, isJobMessage, settleJobThread, jobSessionId, findJobFor, type JobDeps, type JobTurn } from '#core/messaging/jobs.js'
export { formatArgs, formatChange, labelFor } from '#core/messaging/format-args.js'
export { decideReply, proposeEdit, describeChange, type ReplyDecision, type DecisionRequest } from '#core/messaging/decide.js'
export { SafeRuleSet, composeHooks, conditionError, idempotencyKeyFor, inputError, runBeforeToolCall, runAfterToolCall, safeJson, RESULT_WITHHELD, DEFAULT_HOOK_TIMEOUT_MS, type BeforeHookOutcome } from '#core/tool-guards.js'
export { recordThread, findThread, findThreadByPending, recordJobThread, findJobThread, findJobThreadBySession, type ThreadLink, type JobThread } from '#core/messaging/threads.js'
export type { InboundMessage, MessagingConnector, ThreadMessage, MessagingChoice, MessagingAction } from '#core/messaging/connector.js'
export { parseSlackEvent, createSlackConnector, verifySlackRequest, parseSlackInteraction, openSlackAnswerModal, replyInSlack, replyPrivatelyInSlack, slackOutcomeText, listSlackChannels, listSlackChannelMembers, slackAppManifest, slackBotIdentity, toSlackMrkdwn, slackArgs, slackEscape, type SlackEvent, type SlackInteraction, type SlackChannel } from '#core/messaging/connectors/slack/index.js'
export { createDecisionToken, verifyDecisionToken, decidePath, decideLinkMaker, decisionLinkTtlMs, createFeedbackToken, createRollbackToken, verifyRollbackToken, verifyFeedbackToken, feedbackPath, type DecisionKind } from '#core/approval-links.js'
export { renderDecidePage, renderDecideGonePage, renderDecideInvalidPage, type DecidePageItem } from './web/decide-page.js'
export { sendTestWebhook, publicBaseUrl } from '#core/http-notify-triggers/webhook.js'
export { describeAgentNotifier, saveAgentNotifier, removeAgentNotifier, setAgentPrimaryNotifier, testAgentNotifier, listAgentPending, slackCredentialsFor, slackConversationsOn, slackClickAllowed, agentApprovers, setAgentApprovers, listAgentSlackMembers, listAgentSlackChannels, announceToNotifier, announceToChat, announceToWebhooks, hasChatApp, hasNotifier, type DefaultWebhook } from './web/notifier-admin.js'
export { clickAllowed, conversationsOn, jobsOn, jobAllowed, connectionPublicUrl, telegramCredentialsFor, telegramHomeChat, listAgentTelegramPeople, setupAgentTelegramWebhook, agentTelegramWebhookInfo, agentMessagingIdentities, type TwoWayApp } from './web/notifier-admin.js'
export {
  createTelegramConnector, parseTelegramUpdate, verifyTelegramRequest, telegramCallbackData, answerTelegramClick, editTelegramMessage, telegramBotUsername,
  setTelegramWebhook, telegramWebhookInfo, callTelegram, recordTelegramMessage, readTelegramThread, telegramRootOf, telegramPeople, toTelegramHtml, telegramEscape, telegramArgs,
  type TelegramUpdate, type TelegramButton, type TelegramPerson,
} from '#core/messaging/connectors/telegram/index.js'

// The full typed lifecycle a running turn can emit (see loop-events.ts's
// own header comment) — exported directly, not just transitively via
// RunAgentOptions.onEvent above, so a consumer building their own UI
// (client.ts below, or their own thing entirely) can name LoopEvent and
// its variants without reaching into '#run-agent.js' for something that
// isn't really about running an agent, it's about observing one.
export type * from './core/loop-events.js'

// The framework-agnostic browser client for adapters/http.ts's own wire
// protocol (see client.ts's own header comment) — this, not a deep
// subpath import, is how a consumer's React/Vue/etc. chat UI is meant to
// reach it: this package has no "exports" map, so every other module here
// is re-exported through this single entry point too, and client.ts is no
// exception.
export {
  streamMessage,
  streamMessageWithCallbacks,
  sendMessage,
  approveCall,
  denyCall,
  answerQuestion,
  getSessionHistory,
} from './core/client.js'
export type {
  RequestOptions,
  SendMessageResult,
  PendingApprovalResult,
  PendingQuestionResult,
  PendingResult,
  MessageResult,
  StreamMessageCallbacks,
} from './core/client.js'

export { FileSessionStore, RedisSessionStore, SqliteSessionStore, createSessionStore } from './core/session-store.js'
export type { SessionStore, SessionResult, RedisSessionStoreOptions } from './core/session-store.js'

export { SessionKnit, FileStorage, MemoryStorage, reconstructChain } from './core/sessionknit.js'
export type { Storage, SessionEntry, ResumeResult, SessionKnitOptions, ReconstructResult } from './core/sessionknit.js'

export {
  SkillGarden,
  parseSkillFile,
  discoverSkillFiles,
  estimateTokens as estimateSkillIndexTokens,
  buildBudgetedIndex,
  substituteArguments,
  substituteParameters,
  matchesActivationPaths,
} from './core/skillgarden/index.js'
export type {
  SkillGardenOptions,
  SkillFrontmatter,
  SkillIndexEntry,
  LoadedSkill,
  DiscoveredSkillFile,
  BuildIndexOptions,
  BudgetedIndex,
} from './core/skillgarden/index.js'

export { VectorIndex, embed, cosineSimilarity } from './core/vector-index.js'
export type { Document, ScoredDocument } from './core/vector-index.js'

export { createAnthropicModelCall } from './core/model-calls/anthropic-model-call.js'
export type { AnthropicModelCallOptions } from './core/model-calls/anthropic-model-call.js'

export { createOpenAIModelCall } from './core/model-calls/openai-model-call.js'
export type { OpenAIModelCallOptions } from './core/model-calls/openai-model-call.js'

export { createDeepSeekModelCall } from './core/model-calls/deepseek-model-call.js'
export type { DeepSeekModelCallOptions } from './core/model-calls/deepseek-model-call.js'

export { createKimiModelCall } from './core/model-calls/kimi-model-call.js'
export type { KimiModelCallOptions } from './core/model-calls/kimi-model-call.js'

export { createGlmModelCall } from './core/model-calls/glm-model-call.js'
export type { GlmModelCallOptions } from './core/model-calls/glm-model-call.js'

export { createGeminiModelCall } from './core/model-calls/gemini-model-call.js'
export type { GeminiModelCallOptions } from './core/model-calls/gemini-model-call.js'
export { createXaiModelCall } from './core/model-calls/xai-model-call.js'
export type { XaiModelCallOptions } from './core/model-calls/xai-model-call.js'
export { createMetaModelCall } from './core/model-calls/meta-model-call.js'
export type { MetaModelCallOptions } from './core/model-calls/meta-model-call.js'

export { discoverAgents, loadAgentModule, synthesizeCreateModelCall } from './core/discover-agents.js'
export { abilityDependencies, installMissingAbilityDependencies, installMissingPackages } from './core/ability-dependencies.js'
export type { AgentModule } from './core/discover-agents.js'

export { agentAsTool } from './core/agent-as-tool.js'

// Everything below backs the Admin UI (agents-config/list/global-config
// pages, playground) that this repo's own adapters/http.ts wires up —
// re-exported here, same "one entry point, no deep subpath imports"
// convention as everything above, so a project scaffolded by
// create-loopengine can build the same admin surface on top of its own
// copy of adapters/http.ts (which, like agent-registry.ts, is meant to be
// owned/edited, not imported — see this file's own header comment).

export { resumeAgent, recordedCalls, type RecordedCall, type EvalModeOptions, loadRules, loadDefaultTools, loadDefaultHooks, resolveAgentHooks, loadSubagentAsTools, systemTools, systemSkillsDir } from './core/run-agent.js'

export { Compactor, TruncatingSummarizer } from './core/compaction.js'
export type { Summarizer, RecoverResult, RecoverAction } from './core/compaction.js'
export { LLMSummarizer } from './core/llm-summarizer.js'
export type { LLMSummarizerOptions } from './core/llm-summarizer.js'

export { createCheckpointStore, SqliteCheckpointStore } from './core/durable-approvals.js'
export type { TurnCheckpoint, CheckpointStore, OutstandingItem } from './core/durable-approvals.js'

export {
  addGatewayTool,
  inferAgentNameFromToolUrl,
  disconnectComposioAccount,
  describeGatewayTools,
  listComposioConnections,
  listComposioTools,
  loadGatewayToolsFromDir,
  readGatewayToolsFromDir,
  removeGatewayTool,
  removeGatewayToolSlug,
  GatewayToolExistsError,
  GatewayToolNotFoundError,
} from './core/gateway-tools.js'
export type { GatewayToolEntry, GatewayToolDecision } from './core/gateway-tools.js'

export { connectComposioSource } from './core/mcpplug.js'
export type { ToolSource, ComposioSourceOptions } from './core/mcpplug.js'

export { ToolLane, buildLanes, runLanes, ToolTimeoutError, ToolStoppedError } from './core/toollane.js'
export type { ToolLaneOptions, SafetyClassifier, ToolCall, Lane, LaneResult } from './core/toollane.js'

export { WebhookNotifier } from './core/http-notify-triggers/webhook.js'

// answerQuestion above (core/client.ts) is the HTTP client-side helper —
// this is the server-side function that actually resolves a pending
// question in-process, aliased to avoid colliding with that name.
export { listQuestions, answerQuestion as resolvePendingQuestion, findQuestion, createAskUserTool, createScheduleTools, createContextTools } from './core/system-tools/index.js'
// The workspace's shared context (core/context/notes.ts) and what every run is told
// about the workspace (core/workspace-facts.ts).
export { addNote, readNotes, searchNotes, ContextError, type ContextNote, type NoteQuery } from './core/context/notes.js'
export { noteRunFinished } from './core/context/run-notes.js'
export { workspaceFacts, workspaceName } from './core/workspace-facts.js'
export { getNote, updateNote, deleteNote } from './core/context/notes.js'
export { readSources, getSource, createSource, updateSource, approveSource, checkSource, deleteSource, runSource, tickSources, nextSourceWakeAt, fetchSource, pickableFields, checkSourceTarget, checkKeyFrom, secretEnvName, type ContextSource, type SourceInput, type SourceDraft, type SourceMode } from './core/context/sources.js'
export { createContextRoutes, sourceKey, type ContextRoutesDeps } from './web/http/context-routes.js'
export { contextPageHtml } from './web/context-page.js'
export { readPoints, addPoints, deleteMetric, pointsFromValue, recordSourcePoints, listMetrics, querySeries, dailyTotals, forecastSeries, type MetricPoint, type MetricSummary, type SeriesQuery, type SeriesStats, type Forecast } from './core/context/metrics.js'
export { readTargets, createTarget, updateTarget, deleteTarget, targetView, targetViews, periodOf, describeRule, readProfile, setProfileProject, type Target, type TargetView, type TargetStatus, type TargetInput, type WorkspaceProfile } from './core/context/targets.js'
export { fetchApiRows, parseCsv, saveUpload, readUpload, deleteUpload, queryRows, describeRows, findRowsPath, fillRange, defaultRange, type Row, type RecordQuery, type QueryResult, type Pagination, type FetchedRows } from './core/context/records.js'
export { sourceRows, sourceKeyOf } from './core/context/sources.js'
/** @deprecated Checks were removed; kept as no-ops so older project templates upgrading loopengine start cleanly. */
export function nextCheckWakeAt(): string | undefined { return undefined }
export async function sourceCheckRows(): Promise<{ rows: Record<string, unknown>[] }> { return { rows: [] } }
export async function tickChecks(_rowsFor?: unknown, _now?: Date): Promise<string[]> { return [] }
export { readKeyInfo, getKeyInfo, saveKeyInfo, deleteKeyInfo, checkKeyName, checkSites, siteMatches, keyAllowsHost, assertKeyAllowed, type WorkspaceKeyInfo } from './core/workspace-keys.js'
export { createKeysRoutes, listKeys, type KeysRoutesDeps, type KeyView, type KeyUse } from './web/http/keys-routes.js'
export { keysPageHtml } from './web/keys-page.js'
export { AREAS, checkArea, guessArea, type AreaId } from './core/context/areas.js'
export { readPeople, createPerson, updatePerson, deletePerson, ownersOf, type Person, type PersonInput } from './core/context/people.js'
export { readPlans, createPlan, updatePlan, approvePlan, deletePlan, planState, planViews, PLAN_TYPES, type PlanItem, type PlanView, type PlanType, type PlanState, type PlanInput } from './core/context/plans.js'
export { effectiveContextScope, scopeAllowsSensitive, describeAgentAccess, setAgentAccessTier, ACCESS_TIERS, type AccessTier, type AgentAccessView } from './core/context/access.js'
export { readLibrary, readDocText, createDoc, updateDoc, deleteDoc, searchLibrary, readDoc, findTerms, termsToPlans, modelTermsReader, checkTerms, DOC_TYPES, type LibraryDoc, type DocTerms, type DocType, type TermsReader } from './core/context/library.js'
export { writeDigest, compactData, earlierNotes, digestMessage, DIGEST_PROMPT, type Digester, type DigestInput } from './core/context/digest.js'
export { answerBuilder, readBuilder, resetBuilder, builderEnabled, builderToolsFor, connectedApis, keyHosts, isPrivateHost, trimTranscript, BuilderError, type BuilderDeps, type BuilderAgent, type BuilderLine } from './web/context-builder-admin.js'
export { runBuilderTurn, builderTools, BUILDER_PROMPT, BUILDER_NAME, DEFAULT_KINDS, type BuilderTools } from './core/system-agents/context-builder.js'
export type { PendingQuestion } from './core/system-tools/index.js'

export { editAgentFile, AgentEditNotSupportedError, AgentFileNotFoundError } from './web/agent-file-admin.js'
export type { AgentEditableFields, AgentEditResult } from './web/agent-file-admin.js'

export {
  createHttpTool,
  updateHttpTool,
  readHttpToolSpec,
  listEditableHttpToolNames,
  HttpToolNameError,
  HttpToolExistsError,
  HttpToolIndexShapeError,
  HttpToolNotFoundError,
  HttpToolNotEditableError,
} from './web/http-tool-admin.js'
export type { HttpToolSpec, HttpToolField } from './web/http-tool-admin.js'

export { agentsConfigPageHtml } from './web/agents-config-page.js'
export { agentsListPageHtml } from './web/agents-list-page.js'
export { interviewPageHtml } from './web/interview-page.js'
export {
  InterviewError,
  answerInterview,
  createFromCandidate,
  createAgentFromCandidate,
  describeCandidate,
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
  setupChecklist,
  type Interview,
  type InterviewAgentSource,
  type CandidatePreview,
  type CreatedAgent,
  type ChecklistItem,
  type CreateDeps,
} from './web/interview-admin.js'
export { runInterviewTurn, rankCandidates, validateCandidate, INTERVIEWER_PROMPT, type AgentCandidate, type InterviewStage } from './core/system-agents/interviewer.js'
export { templatesPageHtml } from './web/templates-page.js'
export {
  TemplateError,
  createFromTemplate,
  createFromTemplateObject,
  describeTemplateSchedule,
  listTemplates,
  previewTemplate,
  templateChecklist,
  type CreatedTemplateAgent,
  type LegacyTemplateCreateDeps,
  type TemplateChecklistItem,
  type TemplateCreateDeps,
  type TemplatePreview,
  type TemplateSummary,
} from './web/templates-admin.js'
export {
  STARTER_TEMPLATES,
  starterTemplate,
  templateScheduleStart,
  type StarterTemplate,
  type TemplateRule,
  type TemplateSchedule,
  type TemplateSetup,
  type TemplateSkill,
} from './core/system-agents/templates.js'
export { workflowPageHtml } from './web/workflow-page.js'
export {
  WorkflowError,
  checkWorkflowForAgent,
  checkWorkflowRequirements,
  createWorkflow,
  forgetWorkflow,
  forgetAgent,
  type ForgottenAgent,
  migrateAgentWorkflows,
  getPlanJob,
  listAgentWorkflows,
  noteForExistingAgent,
  planWorkflow,
  resolveConnections,
  prepareWorkflowRun,
  updateWorkflow,
  updateWorkflowMessages,
  startPlanJob,
  type AgentWorkflowView,
  type CreatedWorkflow,
  type PlanJob,
  type PlannedWorkflow,
  type WorkflowAgentInfo,
  type WorkflowAppStatus,
  type WorkflowCheck,
  type WorkflowPlanDeps,
  type WorkflowRequirement,
  type WorkflowConflict,
  type WorkflowCreateDeps,
  type WorkflowMcpDeps,
  type WorkflowMcpCreateDeps,
  resolveMcpServers,
  prepareMcpAbilities, moveScheduleResultsToWorkflows, postWorkflowResults } from './web/workflow-admin.js'
export { WORKFLOW_PLANNER_PROMPT, planParameters, planWorkflowWithModel, validateWorkflowPlan, workflowTemplate, type WorkflowPlan, type WorkflowPlannerTools, type WorkflowStep } from './core/system-agents/workflow-planner.js'
export { WORKFLOW_EXAMPLES, workflowExample, type WorkflowExample } from './core/system-agents/workflow-examples.js'
export { WORKFLOW_EXAMPLE_MESSAGES, type WorkflowExampleMessage } from './core/system-agents/workflow-example-messages.js'
export { createTrigger, updateTrigger, rotateTrigger, listTriggers, findTriggerByToken, publicTrigger, checkTriggerSettings, verifySenderSignature, parsePayload, valueAt, deliveryId, passesFilter, paramsFromPayload, checkRunDelivery, fillChatNotice, resultToChat, recordDelivery as recordTriggerDelivery, FileTriggerStore, getTriggerStore, setTriggerStore, TriggerError, type WorkflowTrigger, type PublicTrigger, type TriggerSettings, type TriggerVerify, type TriggerFilter, type TriggerSender, type SignatureAlgorithm, type TriggerDelivery, type TriggerOutcome, type TriggerStore } from './core/workflow-triggers.js'
export { checkCallbackUrl, callbackSecret, signCallback, deliverCallback, runCallbackPayload, isPrivateAddress, CallbackUrlError, verifyLoopEngineWebhook, type VerifyWebhookOptions, appGets, RUN_APP_EVENTS, type RunAppEvent, type RunDecisionsTo, type CallbackDelivery, type CallbackPending, type RunCallbackEvent } from './core/run-callbacks.js'
export { auditDb, openAuditDb, setAuditDb, recordEvent, runEvents, listEvents, eventPeople, eventHash, verifyEventChain, latestEventHash, type ChainCheck, readMeta, writeMeta, type EventFilter, noteVersion, listVersions, getVersion, workflowContent, workflowFromContent, withoutRetired, withoutTriggers, type WorkflowSnapshot, recordTraceSpan, recordTracePrompt, listTraceSpans, toolSpansSince, agentToolSpansSince, agentDecisionsSince, countEventsSince, countDecisionsSince, recordCustomerCall, countCustomerCalls, customerCalls, pruneTraces, type TraceSpan, retentionDays, type Version, type VersionKind, type AuditEvent, type AuditEventKind } from './core/audit-store.js'
export { WorkflowRunner, FileRunStore, SqliteRunStore, getRunStore, setRunStore, listRuns, runsSince, searchRuns, type RunSearch, getRun, isUnderWay, RunError, type WorkflowRun, type WorkflowRunStatus, type RunVersions, workflowVersionOf, FEEDBACK_SOURCES, type FeedbackSource, type RunFeedback, type RunDecision, type RunStore, type ExecuteRun, type RunOutcome, type StartRunInput } from './core/workflow-runs.js'
export { readWorkflows, readWorkflow, setWorkflowFields, setWorkflowDelivery, setImproveNudges, improveNudgeChannels, type ImproveCadence, setWorkflowTodos, setWorkflowTools, workflowToolNames, workflowForToolsUsed, namesTool, clearWorkflowFields, validateParams, workflowRunMessage, workflowPreviewMessage, migrateWorkflowsFile, WorkflowParamsError, readWorkspacePolicies, writeWorkspacePolicies, type Workflow, type WorkflowFields, type WorkflowParameter, type WorkflowTodo, type WorkflowModel, type WorkflowDelivery, type RunMessageExtras } from './core/workflows.js'
export { EvidenceError, evalCandidates, type EvalCandidate, workflowScores, runFeedbackFrom, feedbackSourceOf, readEvals, addEvalCase, rotatableCases, ROTATE_AFTER_ROUNDS, MAX_CASES, removeEvalCase, startEvalRound, COMPARE_PROMPT, INSTRUCTIONS_PROMPT, type WorkflowScores, type EvalCase, type EvalCaseResult, type EvalRound, type WorkflowEvals, type EvalRunDeps, type StandIn } from './web/workflow-evidence.js'
export { globalConfigPageHtml } from './web/global-config-page.js'
export { playgroundHtml } from './web/playground.js'

export { readSkill, writeSkill, deleteSkill, SkillInvalidIdError, SkillNotFoundError } from './web/skills-admin.js'
export type { SkillContent } from './web/skills-admin.js'

export { listDeclaredEnvVars, setEnvVar, unsetEnvVar, setAgentEnvVar, unsetAgentEnvVar, agentScopedEnvVarName, EnvVarNameError } from './web/env-admin.js'
export type { DeclaredEnvVar } from './web/env-admin.js'

export {
  readActauthConfig,
  addActauthRule,
  updateActauthRule,
  removeActauthRule,
  setDefaultDecision,
  ActauthRuleExistsError,
  ActauthRuleNotFoundError,
} from './web/actauth-admin.js'
export type { ActauthRuleInput, ActauthConfigView } from './web/actauth-admin.js'

export {
  installAbility,
  upgradeAbility,
  removeAbility,
  listInstalledAbilities,
  backfillDependencies,
  configureAgentMcpTools,
  configureAbilityPack,
  preparePackLaunch,
  isPackAbility,
  isSandboxPack,
  packDefaultAgent,
  abilityKindOfManifest,
  readInstalledPackConfig,
  AbilityManifestError,
  AbilityVersionError,
  AbilityCollisionError,
  AbilityAlreadyInstalledError,
  AbilityNotInstalledError,
} from './bin/ability-manager.js'
export type {
  AbilityKind,
  AbilityPackConfigFieldType,
  AbilityPackConfigField,
  AbilityPackDefaultAgent,
  AbilityPackFeature,
  AbilityPackManifest,
  InstalledPackRecord,
  PackInstallChoice,
  PreparePackLaunchOptions,
  PreparedPackLaunch,
  ConfigurePackResult,
  InstalledAbilityRecord,
  AbilityEnvDecl,
  UpgradeFileResult,
  McpToolChoice,
} from './bin/ability-manager.js'
export {
  APP_CATALOG,
  AppToolsError,
  appCatalog,
  appServer,
  appToolInputs,
  appTools,
  catalogServer,
  connectedApps,
  isAppAbility,
  loadAppIcons,
  refreshAppTools,
  setAppDefault,
  type AgentAppTools,
  type AppCatalogEntry,
  type AppTool,
  type AppView,
  type ConnectedApp,
} from './core/mcp-apps.js'
export { UNATTENDED_NOTE } from './core/unattended.js'

export { searchPublicAbilities, fetchLatestAbilityVersion } from './web/abilities-admin.js'
export type { PublicAbilitySearchResult } from './web/abilities-admin.js'

// Private ability sources, the workspace's own abilities and each
// ability's details: the console's Abilities page and agent Abilities tab.
export { AbilitySourceError, abilityOrigin, readAbilitySources, saveAbilitySource, removeAbilitySource, listSourceAbilities, sourceTokenVar, type AbilitySource, type SourceAbility, type AbilityOrigin } from './core/ability-sources.js'
export { describeAbilitySources, listPrivateAbilities, saveAbilitySourceFromConsole, removeAbilitySourceFromConsole } from './web/ability-sources-admin.js'
export { readAbilityDetails, readToolDefinitions, inSandbox, sandboxAtHire, type SandboxSetting, type AbilityDetails, type AbilityPackDetails, type AbilityPackFeatureDetails } from './core/ability-details.js'
export { loadMcpAbilityTools, mcpAbilityLoadError, closeMcpConnections, resolveMcpManifest, listMcpServerTools, isMcpAuthError, type McpServerManifest, type McpAuth, type InstalledMcpRecord, type McpToolInfo } from './core/mcp-abilities.js'
export { searchMcpServers, getMcpServer, savedMcpServers, ownMcpServer, saveMcpServer, removeSavedMcpServer, McpServerInputError, type McpDirectoryServer } from './core/mcp-directory.js'
export { generateMcpAbility, mcpAbilityNames, McpAbilityGenerationError, type GeneratedMcpAbility, type McpAbilityRequest } from './core/mcp-ability-generator.js'
export { startMcpSignIn, finishMcpSignIn, mcpSignInSupport, mcpOAuthEnvName, parseMcpOAuthState, saveMcpOAuthState, McpSignInError, type McpOAuthState } from './core/mcp-oauth.js'
export { abilityDetails } from './web/ability-details-admin.js'
export { WorkspaceAbilityError, listWorkspaceAbilities, addWorkspaceAbility, removeWorkspaceAbility, workspaceAbilitiesDir, type WorkspaceAbility } from './core/workspace-abilities.js'
export { installWorkspaceAbility, installUploadedAbility, MAX_UPLOAD_BYTES, type AbilityUpload } from './web/workspace-abilities-admin.js'
export { callCost, modelPrice, describeModelProviders, describeGateways, setModelProviderKey, clearModelProviderKey, listProviderModels, readModelsFile, ModelKeyError, describeTimeZone, setWorkspaceTimeZone, TimeZoneError, requireReview, setRequireReview, setSafeMode, REQUIRE_REVIEW_ENV } from './web/global-config.js'
export { loopengineVersion } from './core/version.js'
export { describeUpgrade, runUpgrade, UpgradeError } from './web/upgrade-admin.js'
export type { ModelPrice, ModelPrices, ModelProviderInfo, AgentModelUsage, ModelsView, ProviderModelsView, GatewayProviderInfo, GatewaysView, TimeZoneView } from './web/global-config.js'
export { workspaceTimeZone, serverTimeZone, isValidTimeZone, TIME_ZONE_ENV } from '#core/time-zone.js'

export { createTrackedApprover, listApprovals, decideApproval, findApproval, type TrackedPendingApproval } from './web/web-approver.js'

export { scaffoldAgent, scaffoldSubagent, AgentNameError, AgentExistsError, AgentNotFoundError, AgentModelError } from './bin/cli.js'
export type { AgentTemplateOptions } from './bin/cli.js'
export {
  DAILY_OPS_AGENT_NAME,
  DAILY_OPS_DISPLAY_NAME,
  DAILY_OPS_DEFAULT_MODEL,
  DAILY_OPS_SYSTEM_PROMPT,
  DAILY_OPS_ACTAUTH_YML,
  DAILY_OPS_WORKFLOWS,
  dailyOpsIndexTemplate,
  scaffoldDailyOpsAgent,
  type DailyOpsWorkflow,
  type DailyOpsScaffoldOptions,
  type DailyOpsScaffoldResult,
} from './core/daily-ops.js'

// Goals (web/goals-admin.ts, web/goals-page.ts) and the goal planner's
// playbook, kept current on Cloud by core/playbook-sync.ts: a project's
// own adapters/http.ts imports these.
export { goalsPageHtml, goalsPageAs, type GoalsPageView } from './web/goals-page.js'
export { GoalError, addJob, chainedRuns, jobsByWorkflow, chainConditionMet, checkChain, editJob, MAX_CHAIN_DEPTH, type ChainStep, goalView, checkBuiltWorkflows, createGoal, deleteGoal, editAmount, generateMore, getGoal, goalContextFrom, listGoals, markBuilt, prepareBuild, readAbout, readGoalSettings, readLeverEvents, setWorkflowState, writeAbout, writeGoalSettings, type Goal, type GoalJob, type GoalJobState, type JobDoer, type GoalWorkflow, type GoalsDeps, type LeverEvent, migrateGoal, migrateGoalFiles } from './web/goals-admin.js'
export { sendLeverEvents, sharesLeverStats, startLeverEventsSync } from './web/lever-events-sync.js'
export { createAgentNamesReporter, type AgentNamesReporter } from './web/agent-names-sync.js'
export { runGoalPipeline, shapeJob, type GoalPlan, type GoalContext, type ShapedJob } from './core/system-agents/goal-planner.js'
export { LEVERS, PLAYBOOK_VERSION, activePlaybook, setPlaybookProjectDir, type Lever } from './core/system-agents/goal-playbooks.js'
export { startPlaybookSync, syncPlaybook, playbookSyncConfig } from './core/playbook-sync.js'
export { workspaceRole, canDecide, inboxOnly, inboxOnlyAllows, roleLabel, agentsFor, type WorkspaceRole } from './core/workspace-roles.js'
export { inboxPageHtml, renderInboxOnlyPage } from './web/inbox-page.js'
export { compressResponses, serveConsoleAsset } from './web/response-compression.js'
export { workflowsOverviewPageHtml } from './web/workflows-overview-page.js'
export { homeOverview, workflowsOverview, startsOf, type HomeOverview, type WorkflowsOverview, type WorkflowOverviewRow } from './web/workflows-overview.js'
export { homePageHtml } from './web/home-page.js'
export { schedulesPageHtml } from './web/schedules-page.js'
export { feedbackSummary, suggestImprovements, suggestedToolList, isActionable, ofVersion, casesFromSuggestion, NEW_FLAGGED_CASES, BASELINE_GOOD_CASES, IMPROVE_PROMPT, FLAGGED_SHARE, MAX_FLAGGED_NEEDED, SETTLE_DAYS, SEVERE_RUNS, SEVERE_SHARE, type FeedbackItem, type FeedbackDecision, type FeedbackAnswer, type FeedbackReadiness, type FeedbackSignal, type FeedbackSummary, type WorkflowVersionRef, type ImproveSuggestion } from './web/workflow-feedback.js'
export { modelOptions, otherDraftChanges, withTriedModel, NEW_FOR_DAYS, type ModelOption, type SeenModels } from './web/workflow-model-trial.js'
export { autoPublishable, AUTO_PUBLISH_OTHER_CASES, shouldNudge, WEEK, isOpen as isNudgeOpen, closeNudge, flaggedText, nudgeText, preparedText, nudgePayload, nudgeKey, MORE_AFTER_CLOSE, type NudgeChannels, type NudgeRecord, type NudgeBook, type PreparedDraft } from './web/workflow-nudge.js'
export { feedbackPageHtml } from './web/feedback-page.js'
export { rollbackPageHtml } from './web/rollback-page.js'
export { listInbox, getInboxCase, timelineOf, RECENT_DAYS, INBOX_VIEWS, type InboxView, type InboxDeps, type InboxItem, type InboxCase, type InboxPending, type InboxStep, type InboxState, type InboxArchived } from './web/inbox-admin.js'
export { readArchived, setArchived } from './web/inbox-archive.js'
export { startTurnTrace, type TurnTrace } from './core/trace.js'
export { buildRunTrace, type RunTrace, type TraceToolCall, type TraceStepEvent } from './web/run-trace.js'
export { checkOutputSchema, checkOutput, jsonInReply, outputSchemaInstructions, outputRetryMessage, MAX_OUTPUT_RETRIES, OutputSchemaError, type JsonSchema } from './core/output-schema.js'
export { checkInputSpec, checkInputValue, inputSchemaOf, INPUT_TYPES, INPUT_FORMATS, InputSpecError, type InputSpec, type InputType, type InputFormat } from './core/input-schema.js'
// A workflow's draft and publishing it (web/workflow-drafts.ts), and the
// checks its parts go through before they're drafted.
export { changeDraft, discardDraft, draftChanges, draftEditInput, readDraft, saveDraft, withDraft, isEmptyDraft, messagesText, type DraftSchedule, type DraftState, type WorkflowDraft } from './web/workflow-drafts.js'
export { setWorkflowName } from './core/workflows.js'
export { adoptDraftEvaluation, publishedResults, draftEvalStatus, publishCheck, setRequirePass, compareCase, improveFromEvaluation, IMPROVE_FROM_EVAL_PROMPT, pickJudge, setJudgeModel, workflowChanges, type JudgedWorkflow, evalCaseDetail, judgeAgainstInstructions, stopEvalRound, trimSeen, type DraftEvalStatus, type CaseJudgment, type CaseRun, type EvalCaseDetail, type EvalRunning, type InstructionMiss, type SeenCall } from './web/workflow-evidence.js'
export { applyTriggerSettings } from './core/workflow-triggers.js'
export { parseScheduleInput } from './core/scheduler.js'
export { workflowEdit, checkWorkflowMessages } from './web/workflow-admin.js'
export { MAX_TOOL_RESULT_CHARS, capToolResult, shrinkToolResults, shrinkRunToolResults } from './core/tool-result-limits.js'

// Modular HTTP route handlers & response helpers backing adapters/http.ts.
export {
  describeTool,
  errorMessage,
  isDecision,
  loadAllAgentTools,
  queryParams,
  requireAgent,
  requireSecretsProtected,
  sanitizeAttachmentFilename,
  sendError,
  sendHtml,
  sendJson,
  storageSessionKey,
  type ReadJsonBodyFn,
  type ReadLimitedJsonBodyFn,
} from './web/http/respond.js'
export { LOCAL_FILE_CONTENT_TYPES, handleFilesRoute, handleLocalFile, handleStorageRedirect } from './web/http/files-routes.js'
export { createActauthRoutes, parseActauthRuleBody, type ActauthRoutesDeps } from './web/http/actauth-routes.js'
export {
  createToolsAdminRoutes,
  isGatewayToolDecision,
  parseGatewayToolEntry,
  parseHttpToolBody,
  type ToolsAdminRoutesDeps,
} from './web/http/tools-admin-routes.js'
export { agentSettingsToSet, createSkillsEnvRoutes, type SkillsEnvRoutesDeps } from './web/http/skills-env-routes.js'
export { createNotifierRoutes, type NotifierRoutesDeps } from './web/http/notifier-routes.js'
export {
  createAbilitiesRoutes,
  hasNodeModule,
  installAbilityAndDependencies,
  installMissingDependencies,
  type AbilitiesRoutesDeps,
} from './web/http/abilities-routes.js'
export { createSchedulesRoutes, type SchedulesRoutesDeps } from './web/http/schedules-routes.js'
export { createAppsRoutes, type AppsRoutesDeps, type SavedServerView } from './web/http/apps-routes.js'
export { createConfigRoutes, type ConfigRoutesDeps } from './web/http/config-routes.js'
export { loopengineOpenApiSpec, type OpenApiOptions } from './web/http/openapi.js'
export { policiesPageHtml } from './web/policies-page.js'
export { channelsPageHtml } from './web/channels-page.js'
export { channelsOverview, type ChannelsOverview, type AgentChannelsView, type ChannelConnectionView, type WebhookView } from './web/channels-overview.js'
export { safeMode, SAFE_MODE_ENV } from './core/safe-mode.js'
export { normalizeWorkflowPath } from './core/workflow-paths.js'
export { normalizeCustomerId, CustomerIdError, MAX_CUSTOMER_ID_LENGTH } from './core/customer-id.js'
export { apiKeyScopes, scopedRoute, describeScopes, API_KEY_SCOPES, type ApiKeyScope, type DecisionRef } from './core/api-key-scope.js'
export { setSpendCheck, spendCapReached, type SpendCheck } from './core/spend-check.js'
export { spendCapReason, effectiveSpendCaps, workspaceSpendCaps, agentSpendSince, SPEND_CAP_DAILY_ENV, SPEND_CAP_MONTHLY_ENV } from './web/spend-caps.js'
export { withModelFallbacks, isTemporaryModelError, type ModelLabel } from './core/model-fallback.js'
export { shopifyStore, stripeStore, commerceStoreFromEnv, currencyDigits, CommerceStoreError, type CommerceStore, type CommerceStoreKind, type CommerceOrder, type CommerceRefund } from './core/commerce.js'
export { screenText, markUntrusted, UNTRUSTED_NOTE, type InputScreenMode } from './core/input-screen.js'
export { RateLimiter, rateLimiterFromEnv, isLimitedRequest, clientKey, RATE_LIMIT_ENV, DEFAULT_RATE_LIMIT_PER_MINUTE } from './core/rate-limit.js'
export { limitHints, HINT_MIN_STREAK, HINT_DAYS, type LimitHint } from './web/limit-hints.js'
export { homeControl, CONTROL_DAYS, type HomeControl, type HomeControlInput } from './web/home-control.js'
export { agentActivity, type AgentActivity } from './web/agent-activity.js'
export { policiesOverview, describeCondition, exampleArgs, guardsStateOf, hookFiles, type GuardsState, type PolicyToolView, type PoliciesOverview, type AgentPoliciesView, type PolicyRuleView, type PolicyGuardView } from './web/policies-overview.js'

// First-class Agent-named APIs for Versioning & Rollback, Evals & LLM Judge,
// Auto-Improve & Auto-Rollback, Run History & Traces, Schedules & Webhooks.
export { readAgentIndexMeta, writeAgentIndexPrompt, setAgentPromptResolver, type AgentIndexMeta, type AgentPromptResolution } from './core/agent-index-prompt.js'
export { readAgentJobs, readAgentJob, setAgentJobFields, setAgentJobName, setAgentDelivery, setAgentAutoImprove, agentAutoImproveChannels, setAgentTodos, setAgentTools, agentToolNames, agentJobForToolsUsed, clearAgentJobFields, validateAgentParams, agentRunMessage, agentPreviewMessage, AgentParamsError, type AgentJob, type AgentJobFields, type AgentJobParameter, type AgentJobTodo, type AgentJobModel, type AgentJobDelivery } from './core/agent-jobs.js'
export { AgentRunner, FileAgentRunStore, SqliteAgentRunStore, getAgentRunStore, setAgentRunStore, listAgentRuns, agentRunsSince, searchAgentRuns, getAgentRun, isAgentRunUnderWay, agentVersionOf, type AgentRun, type AgentRunStatus, type AgentRunStore, type AgentRunSearch, type StartAgentRunInput } from './core/agent-runs.js'
export { createAgentTrigger, updateAgentTrigger, applyAgentTriggerSettings, rotateAgentTrigger, listAgentTriggers, findAgentTriggerByToken, publicAgentTrigger, checkAgentTriggerSettings, recordAgentTriggerDelivery, FileAgentTriggerStore, getAgentTriggerStore, setAgentTriggerStore, type AgentTrigger, type PublicAgentTrigger, type AgentTriggerSettings, type AgentTriggerStore } from './core/agent-triggers.js'
export { noteAgentVersion, listAgentVersions, getAgentVersion, agentSnapshotContent, agentSnapshotFromContent, type AgentSnapshot } from './core/audit-store.js'
export { readAgentEvals, addAgentEvalCase, removeAgentEvalCase, rotatableAgentCases, startAgentEvalRound, stopAgentEvalRound, adoptAgentDraftEvaluation, publishedAgentResults, draftAgentEvalStatus, publishAgentCheck, compareAgentCase, judgeAgentAgainstInstructions, improveAgentFromEvaluation, setAgentJudgeModel, pickAgentJudge, setAgentRequirePass, agentScores, agentChanges, agentEvalCandidates, type AgentEvals, type AgentScores, type JudgedAgent } from './web/agent-evals.js'
export { readAgentDraft, isEmptyAgentDraft, changeAgentDraft, saveAgentDraft, discardAgentDraft, withAgentDraft, agentDraftEditInput, agentMessagesText, agentDraftChanges, type AgentDraft, type AgentDraftState } from './web/agent-drafts.js'
export { agentFeedbackSummary, suggestAgentImprovements, agentEvalCasesFromSuggestion, suggestedAgentToolList, isRunOfAgentVersion, isActionableAgentFeedback, type AgentVersionRef } from './web/agent-feedback.js'
export { shouldNudgeAgent, isAgentNudgeOpen, closeAgentNudge, autoPublishableAgentDraft, agentNudgeKey, agentNudgeText, preparedAgentDraftText, agentNudgePayload, type AgentNudgeChannels, type PreparedAgentDraft, type AgentNudgeRecord, type AgentNudgeBook } from './web/agent-nudge.js'
export { agentHealth, agentHealthAlerts, agentImprovementFocus, agentImprovementOutcome, type AgentHealth } from './web/agent-health.js'
export { buildAgentAudit, type AgentAudit, type AgentAuditInput } from './web/agent-audit.js'
export { agentAuditReportHtml } from './web/agent-audit-report.js'
export { agentModelOptions, otherAgentDraftChanges, withTriedAgentModel } from './web/agent-model-trial.js'
