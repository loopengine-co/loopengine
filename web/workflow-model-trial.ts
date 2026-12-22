// Compatibility shim: canonical Agent-first implementation lives in `web/agent-model-trial.ts`.
export {
  NEW_FOR_DAYS,
  type ModelOption,
  type SeenModels,
  agentModelOptions as modelOptions,
  otherAgentDraftChanges as otherDraftChanges,
  withTriedAgentModel as withTriedModel,
} from './agent-model-trial.js'
