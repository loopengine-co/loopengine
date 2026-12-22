// Compatibility shim: canonical Agent-first implementation lives in `web/agent-nudge.ts`.
export {
  type AgentNudgeChannels as NudgeChannels,
  type PreparedAgentDraft as PreparedDraft,
  type AgentNudgeRecord as NudgeRecord,
  type AgentNudgeBook as NudgeBook,
  agentNudgeKey as nudgeKey,
  MORE_AFTER_CLOSE,
  WEEK,
  shouldNudgeAgent as shouldNudge,
  isAgentNudgeOpen as isOpen,
  closeAgentNudge as closeNudge,
  flaggedText,
  agentNudgeText as nudgeText,
  AUTO_PUBLISH_OTHER_CASES,
  autoPublishableAgentDraft as autoPublishable,
  preparedAgentDraftText as preparedText,
  agentNudgePayload as nudgePayload,
} from './agent-nudge.js'
