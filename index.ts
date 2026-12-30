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
  AgentMemoryConfig,
  AgentCodeExecutionConfig,
  CodeExecutionLanguage,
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
export { FileSecretStore, setSecretStore, getSecretStore, type SecretStore } from '#core/security/secret-store.js'
export { signProxyIdentity, verifyProxyIdentity, TRUSTED_PROXY_IDENTITY_HEADER, type ProxyIdentity } from '#core/security/trusted-proxy.js'
export { setUsageSink, recordUsage, sessionUsage, usageBySession, usageSince, agentSessionsSince, agentTokensSince, type UsageEvent, type UsageSink, type UsageRow } from '#core/usage.js'
export { changeOf, keptBody, describeChanges, changesSummary, type Change, type FieldChange } from '#web/change-log.js'
export { eventText, eventsCsv, eventAction, caseRow, type AuditCaseRow, type EventAction, type EventNames } from '#web/audit-admin.js'
export { auditPageHtml, auditPageFor } from '#web/audit-page.js'
export { buildAgentAudit, lineDiff, type AgentAudit, type AgentAuditInput, type AuditCounts, type AuditPerson, type AuditDecision, type AuditVersion, type AuditCase } from '#web/agent-audit.js'
export { agentAuditReportHtml } from '#web/agent-audit-report.js'
export { agentHealth, agentHealthAlerts, agentImprovementFocus, agentImprovementOutcome, REGRESSION_MIN_RUNS, CONFIRM_MIN_RUNS, type ImprovementWatch, type ImprovementOutcome, type ImprovementFocus, type ImprovementStatus, type AgentHealth, type HealthNumbers, type HealthVersion, type HealthDay, type HealthAlert, type HealthMeasure } from '#web/agent-health.js'
export { setRunObserver, reportRun, usedTool, toolsRun, type RunEvent, type RunEventSource, type RunObserver } from '#core/run-events.js'
export { readNotifierFile, writeNotifierFile, removeNotifierFile, validateNotifierFile, notifierConfigFromFile, NotifierFileError, NOTIFIER_SECRET_VARS, type NotifierFile, type MessagingApprover } from '#core/channels/notifier-file.js'
export { listDeliveries, recordDelivery, type NotifierDelivery } from '#core/channels/notifier-deliveries.js'
export { describeNotifier } from '#core/channels/http-notifier.js'
export { Scheduler, ScheduleError, FileSchedulerStore, getSchedulerStore, setSchedulerStore, createScheduledTask, listScheduledTasks, getScheduledTask, cancelScheduledTask, pauseScheduledTask, resumeScheduledTask, runScheduledTaskNow, setScheduledTaskNotify, updateScheduledTask, deleteScheduledTask, nextScheduledWakeAt, moveScheduledTasksToTimeZone, importLegacyScheduledTasks, parseEvery, describeSchedule, type ScheduledTask, type ScheduledTaskRun, type ScheduledTaskStatus, type Schedule, type SchedulerStore, type FireTask, type CreateScheduledTaskInput, type UpdateScheduledTaskInput } from '#core/scheduler.js'
export { NOTIFIER_SLACK_SIGNING_SECRET_VAR } from '#core/channels/notifier-file.js'
export { firstSighting, handleInboundMessage, handleMessagingAction, settleRequest, settleThreadChoice, isPlainApproval, outcomeText, followUpText, type MessagingDeps, type MessagingDecision, type DecisionOutcome } from '#core/channels/engine.js'
export { handleJobMessage, isJobMessage, settleJobThread, jobSessionId, findJobFor, type JobDeps, type JobTurn } from '#core/channels/jobs.js'
export { formatArgs, formatChange, labelFor } from '#core/channels/format-args.js'
export { decideReply, proposeEdit, describeChange, type ReplyDecision, type DecisionRequest } from '#core/channels/decide.js'
export { SafeRuleSet, composeHooks, conditionError, idempotencyKeyFor, inputError, runBeforeToolCall, runAfterToolCall, safeJson, RESULT_WITHHELD, DEFAULT_HOOK_TIMEOUT_MS, type BeforeHookOutcome } from '#core/security/tool-guards.js'
export { recordThread, findThread, findThreadByPending, recordJobThread, findJobThread, findJobThreadBySession, type ThreadLink, type JobThread } from '#core/channels/threads.js'
export type { InboundMessage, MessagingConnector, ThreadMessage, MessagingChoice, MessagingAction } from '#core/channels/connector.js'
export { parseSlackEvent, createSlackConnector, verifySlackRequest, parseSlackInteraction, openSlackAnswerModal, replyInSlack, replyPrivatelyInSlack, slackOutcomeText, listSlackChannels, listSlackChannelMembers, slackAppManifest, slackBotIdentity, toSlackMrkdwn, slackArgs, slackEscape, type SlackEvent, type SlackInteraction, type SlackChannel } from '#core/channels/slack/index.js'
export { createDecisionToken, verifyDecisionToken, decidePath, decideLinkMaker, decisionLinkTtlMs, createFeedbackToken, createRollbackToken, verifyRollbackToken, verifyFeedbackToken, feedbackPath, type DecisionKind } from '#core/security/approval-links.js'
export { renderDecidePage, renderDecideGonePage, renderDecideInvalidPage, type DecidePageItem } from './web/decide-page.js'
export { sendTestWebhook, publicBaseUrl } from '#core/channels/webhook.js'
export { describeAgentNotifier, saveAgentNotifier, removeAgentNotifier, setAgentPrimaryNotifier, testAgentNotifier, listAgentPending, slackCredentialsFor, slackConversationsOn, slackClickAllowed, agentApprovers, setAgentApprovers, listAgentSlackMembers, listAgentSlackChannels, announceToNotifier, announceToChat, announceToWebhooks, hasChatApp, hasNotifier, type DefaultWebhook } from './web/notifier-admin.js'
export { clickAllowed, conversationsOn, jobsOn, jobAllowed, connectionPublicUrl, telegramCredentialsFor, listAgentTelegramPeople, setupAgentTelegramWebhook, agentTelegramWebhookInfo, agentMessagingIdentities, type TwoWayApp } from './web/notifier-admin.js'
export {
  createTelegramConnector, parseTelegramUpdate, verifyTelegramRequest, telegramCallbackData, answerTelegramClick, editTelegramMessage, telegramBotUsername,
  setTelegramWebhook, telegramWebhookInfo, callTelegram, recordTelegramMessage, readTelegramThread, telegramRootOf, telegramPeople, toTelegramHtml, telegramEscape, telegramArgs,
  type TelegramUpdate, type TelegramButton, type TelegramPerson,
} from '#core/channels/telegram/index.js'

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

export { FileSessionStore, RedisSessionStore, SqliteSessionStore, createSessionStore } from './core/sessions/session-store.js'
export type { SessionStore, SessionResult, RedisSessionStoreOptions } from './core/sessions/session-store.js'

export { SessionKnit, FileStorage, MemoryStorage, reconstructChain } from './core/sessions/sessionknit.js'
export type { Storage, SessionEntry, ResumeResult, SessionKnitOptions, ReconstructResult } from './core/sessions/sessionknit.js'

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

export { VectorIndex, embed, cosineSimilarity } from './core/utils/vector-index.js'
export type { Document, ScoredDocument } from './core/utils/vector-index.js'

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
export type { AgentModule } from './core/discover-agents.js'

export { agentAsTool } from './core/agent-as-tool.js'

// Everything below backs the Admin UI (agents-config/list/global-config
// pages, playground) that this repo's own adapters/http.ts wires up —
// re-exported here, same "one entry point, no deep subpath imports"
// convention as everything above, so a project scaffolded by
// create-loopengine can build the same admin surface on top of its own
// copy of adapters/http.ts (which, like agent-registry.ts, is meant to be
// owned/edited, not imported — see this file's own header comment).

export { resumeAgent, recordedCalls, type RecordedCall, type EvalModeOptions, agentEvalContext, loadRules, loadDefaultTools, loadDefaultHooks, resolveAgentHooks, loadSubagentAsTools, MAX_PTC_RESULT_CHARS, createPtcBridge, resolveExecuteCodeToolForAgent, type PtcBridgeRuntime, systemTools, systemSkillsDir } from './core/run-agent.js'

export { Compactor, TruncatingSummarizer } from './core/sessions/compaction.js'
export type { Summarizer, RecoverResult, RecoverAction } from './core/sessions/compaction.js'
export { LLMSummarizer } from './core/sessions/llm-summarizer.js'
export type { LLMSummarizerOptions } from './core/sessions/llm-summarizer.js'

export { createCheckpointStore, SqliteCheckpointStore } from './core/security/durable-approvals.js'
export type { TurnCheckpoint, CheckpointStore, OutstandingItem } from './core/security/durable-approvals.js'

export {
  GATEWAY_PROVIDER_IDS,
  isGatewayProviderId,
  gatewayToolName,
  addGatewayTool,
  inferAgentNameFromToolUrl,
  disconnectComposioAccount,
  describeGatewayTools,
  listGatewayConnections,
  listGatewayTools,
  listComposioConnections,
  listComposioTools,
  listScalekitConnections,
  listScalekitTools,
  listNangoConnections,
  listNangoTools,
  listArcadeConnections,
  listArcadeTools,
  loadGatewayToolsFromDir,
  readGatewayToolsFromDir,
  removeGatewayTool,
  removeGatewayToolSlug,
  GatewayToolExistsError,
  GatewayToolNotFoundError,
} from './core/gateways/index.js'
export type {
  GatewayProviderId,
  GatewayToolEntry,
  GatewayToolDecision,
  GatewayConnection,
  GatewayToolInfo,
  GatewayAuthStatus,
  GatewayProviderAdapter,
} from './core/gateways/index.js'

export { connectComposioSource } from './core/gateways/composio.js'
export type { ToolSource, ComposioSourceOptions } from './core/gateways/composio.js'

export { ToolLane, buildLanes, runLanes, ToolTimeoutError, ToolStoppedError } from './core/toollane.js'
export type { ToolLaneOptions, SafetyClassifier, ToolCall, Lane, LaneResult } from './core/toollane.js'

export { WebhookNotifier } from './core/channels/webhook.js'

// answerQuestion above (core/client.ts) is the HTTP client-side helper —
// this is the server-side function that actually resolves a pending
// question in-process, aliased to avoid colliding with that name.
export { listQuestions, answerQuestion as resolvePendingQuestion, findQuestion, createAskUserTool, createScheduleTools, createContextTools, createAgentRunsTools, createMemoryTools, createExecuteCodeTool } from './core/system-tools/index.js'
export {
  CODE_SANDBOX_ENV,
  CODE_DOCKER_PYTHON_IMAGE_ENV,
  CODE_DOCKER_NODE_IMAGE_ENV,
  CODE_MAX_CONCURRENT_ENV,
  CODE_MAX_MEMORY_MB_ENV,
  DEFAULT_CODE_MEMORY_MB,
  clampMemoryMb,
  CodeSandboxError,
  resolveCodeExecutionConfig,
  detectSandboxCapabilities,
  resetSandboxCapabilitiesCache,
  executeSandboxedCode,
  sandboxLabel,
  type CodeSandboxBackend,
  type CodeSandboxMode,
  type ResolvedCodeExecutionConfig,
  type SandboxCapabilities,
  type SandboxOutputFile,
  type SandboxExecRequest,
  type SandboxExecResult,
} from './core/security/code-sandbox.js'
export {
  startCodeRpcBridge,
  type BridgedToolSummary,
  type BridgedToolCallRecord,
  type CodeRpcBridge,
  type CodeRpcBridgeOptions,
} from './core/security/code-rpc.js'
export { createCodeExecutionRoutes, type CodeExecutionRoutes, type CodeExecutionRoutesDeps } from './web/http/code-execution-routes.js'
export {
  DEFAULT_MAX_PINNED_CHARS,
  DEFAULT_SPACE_MAX_PINNED_CHARS,
  DECISION_TAG,
  MAX_ENTRY_CHARS,
  MAX_ENTRIES_PER_OWNER,
  MemoryError,
  SqliteMemoryStore,
  FileMemoryStore,
  EphemeralMemoryStore,
  getMemoryStore,
  setMemoryStore,
  resolveMemoryConfig,
  rememberMemory,
  replaceMemory,
  forgetMemory,
  clearOwnerMemories,
  clearAllAgentMemories,
  agentMemoryOwner,
  customerMemoryOwner,
  parseMemoryOwnerMeta,
  detectSecretInMemory,
  selectPinnedEntriesWithinBudget,
  searchMemories,
  findSimilarDecisions,
  saveDecisionMemory,
  pinnedCharsUsed,
  memoryPromptBlock,
  type MemoryEntry,
  type MemoryScope,
  type MemorySource,
  type MemoryStore,
  type MemoryRuntimeContext,
  type ResolvedMemoryConfig,
  type ScoredMemory,
  type SimilarDecision,
} from './core/memory.js'
export { createMemoryRoutes, type MemoryRoutes, type MemoryRoutesDeps } from './web/http/memory-routes.js'
// Space Context (profile, scope, jobs, uploaded documents, access control)
// and workspace facts (core/workspace-facts.ts).
export { ContextError } from './core/context/lists.js'
export { workspaceFacts, workspaceName } from './core/workspace-facts.js'
export { createContextRoutes, type ContextRoutesDeps } from './web/http/context-routes.js'
export { contextPageHtml } from './web/context-page.js'
export { readProfile, setProfileProject, writeSpaceProfile, type WorkspaceProfile } from './core/context/profile.js'
/** @deprecated Legacy Context polling/notes/checks helpers removed in lean Space Context; kept as no-ops so older project templates upgrading loopengine start cleanly. */
export function nextCheckWakeAt(): string | undefined { return undefined }
export async function sourceCheckRows(): Promise<{ rows: Record<string, unknown>[] }> { return { rows: [] } }
export async function tickChecks(_rowsFor?: unknown, _now?: Date): Promise<string[]> { return [] }
export function noteRunFinished(_input?: unknown): void {}
export function nextSourceWakeAt(): string | undefined { return undefined }
export async function tickSources(_keyFor?: unknown, _now?: Date, _digest?: unknown): Promise<string[]> { return [] }
export type Digester = (input: unknown) => Promise<string>
export async function writeDigest(_modelCall?: unknown, _input?: unknown): Promise<string> { return '' }
export function modelTermsReader(_modelCall?: unknown): (doc: unknown, text: string) => Promise<Record<string, unknown>> { return async () => ({}) }
export function sourceKey(_id: string): string | undefined { return undefined }
export function effectiveContextScope<T>(_agentName: string, codeScope: T): T { return codeScope }
export { readKeyInfo, getKeyInfo, saveKeyInfo, deleteKeyInfo, checkKeyName, checkSites, siteMatches, keyAllowsHost, assertKeyAllowed, type WorkspaceKeyInfo } from './core/security/workspace-keys.js'
export { createKeysRoutes, listKeys, type KeysRoutesDeps, type KeyView, type KeyUse } from './web/http/keys-routes.js'
export { readLibrary, readDocText, createDoc, updateDoc, deleteDoc, searchLibrary, readDoc, DOC_TYPES, MAX_DOC_CHARS, type LibraryDoc, type DocType, type DocInput, type DocHit } from './core/context/library.js'
export { readJobs, readAllJobs, getJob, createJob, updateJob, acceptJob, setJobAgent, clearAgentFromJobs, addJobCorrectionRule, setJobProposal, settleProposedSteps, answerJobQuestion, deleteJob, perWeek, jobReadiness, automateNext, jobInstructions, type WorkJob, type JobInput, type JobVolume, type JobPer, type JobRule, type JobHandoff, type JobExample, type JobReadiness, type JobDraft, type JobProposal, type JobQuestion, type JobAnswer } from './core/context/jobs.js'
export { readScope, writeScopeRules, writeScopeApps, markRunsChecked, type SpaceScope, type ScopeApp } from './core/context/space-scope.js'
export { suggestJobsFromText, JOB_SUGGEST_PROMPT } from './core/context/job-suggest.js'
export { draftJobFromExamples, JOB_DRAFT_PROMPT } from './core/context/job-draft.js'
export { suggestJobsFromRuns, RUN_SUGGEST_PROMPT, MIN_SIMILAR, type RunAgent } from './core/context/job-runs.js'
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
export {
  AgentAdminError,
  agentEditFields,
  checkAgentMessages,
  contractFields,
  forgetAgent,
  forgetAgentJob,
  listAgentJobViews,
  migrateAgentJobs,
  moveScheduleResultsToAgent,
  plainSchedule,
  postAgentResults,
  prepareAgentRun,
  updateAgentJob,
  updateAgentMessages,
  type AgentJobView,
  type AgentScheduleView,
  type ForgottenAgent,
} from './web/agent-admin.js'
export { createAgentTrigger, updateAgentTrigger, applyAgentTriggerSettings, rotateAgentTrigger, listAgentTriggers, findAgentTriggerByToken, publicAgentTrigger, checkAgentTriggerSettings, verifySenderSignature, parsePayload, valueAt, deliveryId, passesFilter, paramsFromPayload, triggerTaskPrompt, checkRunDelivery, fillChatNotice, resultToChat, recordAgentTriggerDelivery, FileAgentTriggerStore, getAgentTriggerStore, setAgentTriggerStore, TriggerError, type AgentTrigger, type PublicAgentTrigger, type AgentTriggerSettings, type TriggerVerify, type TriggerFilter, type TriggerSender, type SignatureAlgorithm, type TriggerDelivery, type TriggerOutcome, type AgentTriggerStore } from './core/agent-triggers.js'
export { checkCallbackUrl, callbackSecret, signCallback, deliverCallback, runCallbackPayload, isPrivateAddress, CallbackUrlError, verifyLoopEngineWebhook, type VerifyWebhookOptions, appGets, RUN_APP_EVENTS, type RunAppEvent, type RunDecisionsTo, type CallbackDelivery, type CallbackPending, type RunCallbackEvent } from './core/run-callbacks.js'
export { auditDb, openAuditDb, setAuditDb, recordEvent, runEvents, listEvents, eventPeople, eventHash, verifyEventChain, latestEventHash, type ChainCheck, readMeta, writeMeta, type EventFilter, noteVersion, listVersions, getVersion, noteAgentVersion, listAgentVersions, getAgentVersion, agentSnapshotContent, agentSnapshotFromContent, withoutRetired, type AgentSnapshot, recordTraceSpan, recordTracePrompt, listTraceSpans, toolSpansSince, agentToolSpansSince, agentDecisionsSince, countEventsSince, countDecisionsSince, recordCustomerCall, countCustomerCalls, customerCalls, pruneTraces, type TraceSpan, retentionDays, type Version, type VersionKind, type AuditEvent, type AuditEventKind } from './core/audit-store.js'
export { listConnectedContextApps } from './core/context/mcp-bridge.js'
export { AgentRunner, FileAgentRunStore, SqliteAgentRunStore, getAgentRunStore, setAgentRunStore, listAgentRuns, agentRunsSince, searchAgentRuns, type AgentRunSearch, getAgentRun, isAgentRunUnderWay, RunError, type AgentRun, type AgentRunStatus, type RunVersions, agentVersionOf, FEEDBACK_SOURCES, type FeedbackSource, type RunFeedback, type RunDecision, type AgentRunStore, type ExecuteRun, type RunOutcome, type StartAgentRunInput, runMemoryAccessForSource } from './core/agent-runs.js'
export { readAgentJobs, readAgentJob, readAgentSkillInstructions, readSoleAgentSkill, requestedSkillFromPrompt, setAgentJobFields, setAgentJobName, setAgentOutputSchema, setAgentDelivery, setAgentAutoImprove, agentAutoImproveChannels, type ImproveCadence, setAgentTodos, setAgentTools, agentToolNames, agentJobForToolsUsed, namesTool, clearAgentJobFields, validateAgentParams, agentRunMessage, agentPreviewMessage, migrateWorkflowsFile, AgentParamsError, readWorkspacePolicies, writeWorkspacePolicies, type AgentJob, type AgentJobFields, type AgentJobParameter, type AgentJobTodo, type AgentJobModel, type AgentJobDelivery, type RunMessageExtras } from './core/agent-jobs.js'
export { EvidenceError, editAmount, agentEvalCandidates, type EvalCandidate, agentScores, runFeedbackFrom, feedbackSourceOf, readAgentEvals, addAgentEvalCase, updateAgentEvalCase, rotatableAgentCases, ROTATE_AFTER_ROUNDS, MAX_CASES, removeAgentEvalCase, startAgentEvalRound, clearOrphanedEvalRound, COMPARE_PROMPT, INSTRUCTIONS_PROMPT, type AgentScores, type EvalCase, type EvalCaseResult, type EvalRound, type AgentEvals, type EvalRunDeps, type StandIn } from './web/agent-evals.js'
export { globalConfigPageHtml } from './web/global-config-page.js'
export { playgroundHtml } from './web/playground.js'

export { readSkill, writeSkill, deleteSkill, listEditableSkillsMap, SkillInvalidIdError, SkillNotFoundError } from './web/skills-admin.js'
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
  installAgentMcpApp,
  removeAgentMcpApp,
  listAgentMcpApps,
  configureAgentMcpTools,
  McpAppManifestError,
  McpAppCollisionError,
  McpAppNotInstalledError,
} from './core/mcp/mcp-agent-apps.js'
export type {
  InstalledMcpAppRecord,
  McpEnvDecl,
  McpToolChoice,
} from './core/mcp/mcp-agent-apps.js'
export { APP_RECORDS_FILE, LEGACY_APP_RECORDS_FILE, APP_MANIFEST_FILE, LEGACY_APP_MANIFEST_FILE, appRecordsPath, writeAppRecords, appManifestPath, hasAppManifest, writeAppManifest } from './core/mcp/app-files.js'
export {
  WorkspaceMcpAppError,
  WORKSPACE_MCP_APPS_DIR_ENV,
  WORKSPACE_ABILITIES_DIR_ENV,
  listWorkspaceMcpApps,
  addWorkspaceMcpApp,
  removeWorkspaceMcpApp,
  workspaceMcpAppsDir,
  type WorkspaceMcpApp,
} from './core/mcp/mcp-store.js'
export {
  APP_CATALOG,
  AppToolsError,
  appCatalog,
  appServer,
  appToolInputs,
  appTools,
  catalogServer,
  connectedApps,
  isConnectedApp,
  loadAppIcons,
  refreshAppTools,
  setAppDefault,
  type AgentAppTools,
  type AppCatalogEntry,
  type AppTool,
  type AppView,
  type ConnectedApp,
} from './core/mcp/mcp-apps.js'
export { UNATTENDED_NOTE } from './core/unattended.js'

export { loadMcpAppTools, mcpAppLoadError, closeMcpConnections, resolveMcpManifest, listMcpServerTools, isMcpAuthError, type McpServerManifest, type McpAuth, type InstalledMcpRecord, type McpToolInfo } from './core/mcp/mcp-runtime.js'
export { searchMcpServers, getMcpServer, savedMcpServers, ownMcpServer, saveMcpServer, removeSavedMcpServer, McpServerInputError, type McpDirectoryServer } from './core/mcp/mcp-directory.js'
export { generateMcpApp, mcpAppNames, McpAppGenerationError, type GeneratedMcpApp, type McpAppRequest } from './core/mcp/mcp-app-generator.js'
/** @deprecated Old names from when connected apps were "abilities"; use the names above. */
export {
  loadMcpAppTools as loadMcpAbilityTools,
  mcpAppLoadError as mcpAbilityLoadError,
} from './core/mcp/mcp-runtime.js'
/** @deprecated Old names from when connected apps were "abilities"; use the names above. */
export {
  generateMcpApp as generateMcpAbility,
  mcpAppNames as mcpAbilityNames,
  McpAppGenerationError as McpAbilityGenerationError,
  type GeneratedMcpApp as GeneratedMcpAbility,
  type McpAppRequest as McpAbilityRequest,
} from './core/mcp/mcp-app-generator.js'
/** @deprecated Old name; use isConnectedApp. */
export { isConnectedApp as isAppAbility } from './core/mcp/mcp-apps.js'
export { startMcpSignIn, finishMcpSignIn, mcpSignInSupport, mcpOAuthEnvName, parseMcpOAuthState, saveMcpOAuthState, McpSignInError, type McpOAuthState } from './core/mcp/mcp-oauth.js'
export { callCost, usageRowCost, modelPrice, describeModelProviders, describeGateways, setModelProviderKey, clearModelProviderKey, listProviderModels, readModelsFile, ModelKeyError, describeTimeZone, setWorkspaceTimeZone, TimeZoneError, requireReview, setRequireReview, setSafeMode, REQUIRE_REVIEW_ENV } from './web/global-config.js'
export { loopengineVersion } from './core/utils/version.js'
export { describeUpgrade, runUpgrade, UpgradeError } from './web/upgrade-admin.js'
export type { ModelPrice, ModelPrices, ModelProviderInfo, AgentModelUsage, ModelsView, ProviderModelsView, GatewayProviderInfo, GatewaysView, TimeZoneView } from './web/global-config.js'
export { workspaceTimeZone, serverTimeZone, isValidTimeZone, TIME_ZONE_ENV } from '#core/utils/time-zone.js'

export { createTrackedApprover, listApprovals, decideApproval, findApproval, type TrackedPendingApproval } from './web/web-approver.js'

export { scaffoldAgent, scaffoldSubagent, AgentNameError, AgentExistsError, AgentNotFoundError, AgentModelError } from './bin/cli.js'
export type { AgentTemplateOptions } from './bin/cli.js'

export { createAgentNamesReporter, type AgentNamesReporter } from './web/agent-names-sync.js'
export { workspaceRole, canDecide, inboxOnly, inboxOnlyAllows, roleLabel, agentsFor, type WorkspaceRole } from './core/security/workspace-roles.js'
export { inboxPageHtml, renderInboxOnlyPage } from './web/inbox-page.js'
export { compressResponses, serveConsoleAsset } from './web/response-compression.js'
export { agentsOverview, startsOf, type AgentsOverview, type AgentOverviewRow } from './web/home-overview.js'
export { homePageHtml } from './web/home-page.js'
export { schedulesPageHtml } from './web/schedules-page.js'
export { agentFeedbackSummary, suggestAgentImprovements, suggestedAgentToolList, isActionableAgentFeedback, isRunOfAgentVersion, agentEvalCasesFromSuggestion, NEW_FLAGGED_CASES, BASELINE_GOOD_CASES, IMPROVE_PROMPT, FLAGGED_SHARE, MAX_FLAGGED_NEEDED, SETTLE_DAYS, SEVERE_RUNS, SEVERE_SHARE, type FeedbackItem, type FeedbackDecision, type FeedbackAnswer, type FeedbackReadiness, type FeedbackSignal, type FeedbackSummary, type AgentVersionRef, type ImproveSuggestion, type SkillEdit } from './web/agent-feedback.js'
export { agentModelOptions, otherAgentDraftChanges, withTriedAgentModel, NEW_FOR_DAYS, type ModelOption, type SeenModels } from './web/agent-model-trial.js'
export { autoPublishableAgentDraft, AUTO_PUBLISH_OTHER_CASES, shouldNudgeAgent, WEEK, isAgentNudgeOpen, closeAgentNudge, flaggedText, agentNudgeText, preparedAgentDraftText, agentNudgePayload, agentNudgeKey, MORE_AFTER_CLOSE, type AgentNudgeChannels, type AgentNudgeRecord, type AgentNudgeBook, type PreparedAgentDraft } from './web/agent-nudge.js'
export { feedbackPageHtml } from './web/feedback-page.js'
export { rollbackPageHtml } from './web/rollback-page.js'
export { listInbox, getInboxCase, timelineOf, RECENT_DAYS, INBOX_VIEWS, type InboxView, type InboxDeps, type InboxItem, type InboxCase, type InboxPending, type InboxStep, type InboxState, type InboxArchived } from './web/inbox-admin.js'
export { readArchived, setArchived } from './web/inbox-archive.js'
export { startTurnTrace, type TurnTrace } from './core/trace.js'
export { buildRunTrace, type RunTrace, type TraceToolCall, type TraceStepEvent } from './web/run-trace.js'
export { checkOutputSchema, checkOutput, jsonInReply, outputSchemaInstructions, outputRetryMessage, MAX_OUTPUT_RETRIES, OutputSchemaError, type JsonSchema } from './core/utils/output-schema.js'
export { checkInputSpec, checkInputValue, inputSchemaOf, INPUT_TYPES, INPUT_FORMATS, InputSpecError, type InputSpec, type InputType, type InputFormat } from './core/utils/input-schema.js'
// An agent's draft and publishing it (web/agent-drafts.ts), plus eval judge helpers (web/agent-evals.ts).
export { changeAgentDraft, discardAgentDraft, draftSuggestionFrom, isStaleAgentDraft, mergeAgentDraftOntoLive, mergeDraftSuggestions, mergeText3Way, agentDraftChanges, agentDraftEditInput, readAgentDraft, saveAgentDraft, withAgentDraft, withAgentDraftSkills, isEmptyAgentDraft, agentMessagesText, type DraftMergeConflict, type DraftSchedule, type DraftSkillEdit, type MergeChoice, type RebaseDraftBase, type RebaseDraftResult, type AgentDraftState, type AgentDraft } from './web/agent-drafts.js'
export { adoptAgentDraftEvaluation, evalContextHash, publishedAgentResults, resultUsedLiveData, draftAgentEvalStatus, publishAgentCheck, compareAgentCase, improveAgentFromEvaluation, IMPROVE_FROM_EVAL_PROMPT, pickAgentJudge, setAgentJudgeModel, agentChanges, type JudgedAgent, evalCaseDetail, judgeAgentAgainstInstructions, stopAgentEvalRound, trimSeen, type DraftEvalStatus, type CaseJudgment, type CaseRun, type EvalCaseDetail, type EvalRunning, type InstructionMiss, type SeenCall } from './web/agent-evals.js'
export { parseScheduleInput } from './core/scheduler.js'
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
  sendJson,
  storageSessionKey,
  type ReadJsonBodyFn,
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
export { createSchedulesRoutes, type SchedulesRoutesDeps } from './web/http/schedules-routes.js'
export { createAppsRoutes, type AppsRoutesDeps, type SavedServerView } from './web/http/apps-routes.js'
export { createConfigRoutes, type ConfigRoutesDeps } from './web/http/config-routes.js'
export { loopengineOpenApiSpec, type OpenApiOptions } from './web/http/openapi.js'
export { policiesPageHtml } from './web/policies-page.js'
export { channelsPageHtml } from './web/channels-page.js'
export { channelsOverview, type ChannelsOverview, type AgentChannelsView, type ChannelConnectionView, type WebhookView } from './web/channels-overview.js'
export { safeMode, SAFE_MODE_ENV } from './core/security/safe-mode.js'
export { normalizeCustomerId, CustomerIdError, MAX_CUSTOMER_ID_LENGTH } from './core/utils/customer-id.js'
export { apiKeyScopes, scopedRoute, describeScopes, API_KEY_SCOPES, type ApiKeyScope, type DecisionRef } from './core/security/api-key-scope.js'
export { setSpendCheck, spendCapReached, type SpendCheck } from './core/security/spend-check.js'
export { spendCapReason, effectiveSpendCaps, workspaceSpendCaps, agentSpendSince, SPEND_CAP_DAILY_ENV, SPEND_CAP_MONTHLY_ENV } from './web/spend-caps.js'
export { withModelFallbacks, isTemporaryModelError, type ModelLabel } from './core/model-calls/model-fallback.js'
export { screenText, markUntrusted, UNTRUSTED_NOTE, type InputScreenMode } from './core/security/input-screen.js'
export { RateLimiter, rateLimiterFromEnv, isLimitedRequest, clientKey, RATE_LIMIT_ENV, DEFAULT_RATE_LIMIT_PER_MINUTE } from './core/security/rate-limit.js'
export { limitHints, HINT_MIN_STREAK, HINT_DAYS, type LimitHint } from './web/limit-hints.js'
export { homeControl, CONTROL_DAYS, type HomeControl, type HomeControlInput } from './web/home-control.js'
export { agentActivity, type AgentActivity } from './web/agent-activity.js'
export { policiesOverview, describeCondition, exampleArgs, guardsStateOf, hookFiles, type GuardsState, type PolicyToolView, type PoliciesOverview, type AgentPoliciesView, type PolicyRuleView, type PolicyGuardView } from './web/policies-overview.js'
export { readAgentIndexMeta, writeAgentIndexPrompt, setAgentPromptResolver, type AgentIndexMeta, type AgentPromptResolution } from './core/agent-index-prompt.js'
export { DEFAULT_SPACE_ID, SpaceError, normalizeSpaceId, matchesSpace, readSpaces, getSpace, createSpace, renameSpace, deleteSpace, getAgentSpace, setAgentSpace, listAgentSpaces, type Space, type SpacesFile } from './core/spaces.js'
export { PRIMARY_JOB_ID, DEFAULT_JOB_PARAMETERS, ensurePrimaryJob, syncMainJobFromAgent, syncAgentPromptFromMainJob } from './web/agent-self-improve.js'
export { createAgentRoutes, type AgentRouteEntry, type AgentRoutesDeps, type AgentRoutes } from './web/http/agent-routes.js'
export { slugifyAgentName } from './core/agent-names.js'
export { readAgentEvalSeed, saveAgentEvalSeed, type AgentEvalSeed } from './web/agent-eval-seeds.js'
export { computeAgentSignals, type AgentSignal, type AgentSummary } from './web/agent-signals.js'
export { createSpacesRoutes, type SpacesRoutesDeps, type SpacesRoutes } from './web/http/spaces-routes.js'
