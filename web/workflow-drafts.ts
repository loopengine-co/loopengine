// Compatibility shim: canonical Agent-first implementation lives in `web/agent-drafts.ts`.
export {
  type DraftSchedule,
  type AgentDraft as WorkflowDraft,
  readAgentDraft as readDraft,
  isEmptyAgentDraft as isEmptyDraft,
  changeAgentDraft as changeDraft,
  saveAgentDraft as saveDraft,
  discardAgentDraft as discardDraft,
  withAgentDraft as withDraft,
  agentDraftEditInput as draftEditInput,
  agentMessagesText as messagesText,
  type AgentDraftState as DraftState,
  agentDraftChanges as draftChanges,
} from './agent-drafts.js'
