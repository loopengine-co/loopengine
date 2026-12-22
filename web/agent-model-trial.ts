// Trying another model on a workflow: the models it could run on (each
// provider with a key, and its models from models.yaml), which are new
// to the workspace, and how each one did when tried; and whether its
// draft has changes besides the model, which would make a test of the
// model mean something else. Trying one (POST .../evals/try in
// adapters/http.ts) puts it in the draft and evaluates the draft against
// the published version, as any draft is: nothing changes until the
// draft is published.
import type { AgentJob } from '../core/agent-jobs.js'
import type { EvalRound } from './agent-evals.js'
import { agentDraftChanges, withAgentDraft, type AgentDraft } from './agent-drafts.js'

/** How long a model added to the workspace is marked new. */
export const NEW_FOR_DAYS = 30

export interface ModelOption {
  provider: string
  model: string
  /** Added to the workspace in the last NEW_FOR_DAYS days. */
  new: boolean
  /** Its latest test on this workflow, as a draft against the published
   * version. */
  tried?: { at: string; better: number; same: number; worse: number; mixed: number; workflowVersion?: number }
}

/** When each model was first seen, by "provider model". */
export type SeenModels = Record<string, string>

const label = (provider: string, model: string) => `${provider} ${model}`

/** The models to offer, all but the one it runs on: new ones first. The
 * first time (nothing seen yet), every model counts as long known, so
 * only models added after that are new. `seen` comes back with any model
 * not seen before. */
export function agentModelOptions(input: { available: { provider: string; models: string[] }[]; current: string; rounds: EvalRound[]; seen?: SeenModels; now?: number }): { options: ModelOption[]; seen: SeenModels } {
  const now = input.now ?? Date.now()
  const first = !input.seen
  const seen: SeenModels = { ...input.seen }
  for (const p of input.available) for (const m of p.models) seen[label(p.provider, m)] ??= first ? new Date(0).toISOString() : new Date(now).toISOString()
  const options = input.available.flatMap((p) => p.models.filter((m) => label(p.provider, m) !== input.current).map((m): ModelOption => {
    const tried = lastTry(input.rounds, label(p.provider, m))
    return { provider: p.provider, model: m, new: now - Date.parse(seen[label(p.provider, m)]!) < NEW_FOR_DAYS * 86_400_000, ...(tried ? { tried } : {}) }
  }))
  options.sort((a, b) => Number(b.new) - Number(a.new))
  return { options, seen }
}

/** A model's latest draft test on the workflow, counted by verdict. */
function lastTry(rounds: EvalRound[], model: string): ModelOption['tried'] {
  const round = rounds.filter((r) => r.mode === 'compare' && r.model === model).sort((a, b) => b.at.localeCompare(a.at))[0]
  if (!round) return undefined
  const count = { better: 0, same: 0, worse: 0, mixed: 0 }
  for (const c of round.cases) {
    const v = c.judgment?.judgeError ? undefined : c.judgment?.verdict
    if (v) count[v]++
  }
  return { at: round.at, ...count, ...(round.workflowVersion ? { workflowVersion: round.workflowVersion } : {}) }
}

/** What the draft changes besides its model, by name ("instructions",
 * "inputs", "skill:<id>"…): trying a model on top of those would test them together. */
export function otherAgentDraftChanges(workflow: AgentJob, draft: AgentDraft | undefined): string[] {
  const fieldChanges = draft?.fields
    ? agentDraftChanges(
        { workflow, delivery: undefined, triggers: [] },
        { workflow: withAgentDraft(workflow, { ...draft.fields, model: undefined }), delivery: undefined, triggers: [] },
      ).map((c) => c.field)
    : []
  const skillChanges = Object.keys(draft?.skills ?? {}).sort().map((id) => `skill:${id}`)
  return [...fieldChanges, ...skillChanges]
}

/** The draft's fields with `model` set: null for the agent's own model
 * (the workflow then runs on whatever the agent does). Like the editor's,
 * they carry the instructions and inputs, which publishing writes. */
export function withTriedAgentModel(workflow: AgentJob, draft: AgentDraft | undefined, model: { provider: string; model: string }, agentModel: { provider?: string; model?: string } | undefined): NonNullable<AgentDraft['fields']> {
  const current = withAgentDraft(workflow, draft?.fields)
  const own = agentModel?.provider === model.provider && agentModel.model === model.model
  return { instructions: current.instructions, parameters: current.parameters, ...draft?.fields, model: own ? null : { provider: model.provider, model: model.model } }
}
