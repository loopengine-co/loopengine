// A workflow's draft: changes to what its runs do, saved but not yet live.
// Runs keep using the published workflow until the draft is published,
// which applies it all, numbers it as the workflow's next version
// (core/audit-store.ts) with the person's note, and removes the draft.
//
// Drafted: the instructions, inputs, result format, output schema and
// model (the editor); where messages go; and
// adding, changing or removing a schedule or a webhook. Not drafted, as
// they don't change what a run does: the name and description, saved
// straight away; and operations: pausing or resuming a schedule, turning a
// webhook on or off, a new URL, its signing secret, and Run now.
//
// A webhook added in a draft is made at once, so its URL can be set up in
// the sending app, but marked `draft`: its calls are answered and not run
// until the draft is published (discarding the draft deletes it).
//
// Before publishing, the person sees what it changes, field by field
// (web/change-log.ts's describeChanges), and the version it will be.
// One draft per workflow, kept in the project at
// .loopengine/workflow-drafts/<agent>/<workflow>.json.
import { existsSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { writeJsonAtomic } from './atomic-json.js'
import { describeChanges, type FieldChange } from './change-log.js'
import { inputSchemaOf } from '../core/utils/input-schema.js'
import type { AgentJob, AgentJobDelivery, AgentJobFields } from '../core/agent-jobs.js'

/** A schedule added in the draft, created when it's published. */
export interface DraftSchedule {
  /** "d-…", to refer to it before it exists. */
  id: string
  task_name?: string
  /** As given ({ every, at } or { run_at }), checked when added. */
  schedule: Record<string, unknown>
  params?: Record<string, string>
  notify?: boolean
}

/** Drafted changes to one of the agent's on-demand skills, written to
 * agents/<name>/skills/<id>/SKILL.md when the draft is published. */
export interface DraftSkillEdit {
  description?: string
  body: string
}

export interface AgentDraft {
  /** The editor's edit, checked (web/agent-admin.ts's agentEditFields),
   * less the name and description, which are saved straight away. */
  fields?: AgentJobFields
  /** Drafted edits to existing on-demand skills (by skill id), applied on
   * publish and overlaid in memory during draft evaluations. */
  skills?: Record<string, DraftSkillEdit>
  /** Where messages go: its delivery, or null for the messaging app's
   * defaults. */
  messages?: { delivery: AgentJobDelivery | null }
  schedules?: { add: DraftSchedule[]; remove: string[] }
  /** Webhooks made in the draft (not live yet), changes to live ones (each
   * one's checked settings), and live ones to delete. */
  webhooks?: { added: string[]; update: Record<string, Record<string, unknown>>; remove: string[] }
  savedAt: string
  savedBy?: string
  /** The published version it was started from. */
  basedOn?: number
  /** The earlier version restored into it, for publishing's default note. */
  restoredFrom?: number
  /** Why it changes what it does, when a model suggested it: shown to the
   * person reviewing it, with the questions only they can answer. */
  suggestion?: DraftSuggestion
}

export interface DraftSuggestion {
  summary?: string
  changes: { what: string; why?: string }[]
  open: string[]
}

/** A suggestion as sent, checked; undefined when there's nothing in it. */
export function draftSuggestionFrom(raw: unknown): DraftSuggestion | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as Record<string, unknown>
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  const summary = text(r.summary, 600)
  const changes = (Array.isArray(r.changes) ? r.changes : []).flatMap((c) => {
    const what = text((c as Record<string, unknown> | null)?.what, 300)
    const why = text((c as Record<string, unknown> | null)?.why, 400)
    return what ? [{ what, ...(why ? { why } : {}) }] : []
  }).slice(0, 20)
  const open = (Array.isArray(r.open) ? r.open : []).map((o) => text(o, 300)).filter(Boolean).slice(0, 5)
  return summary || changes.length || open.length ? { ...(summary ? { summary } : {}), changes, open } : undefined
}

/** A later suggestion added to the draft's: its changes after the earlier
 * ones, and its own open questions. */
export function mergeDraftSuggestions(before: DraftSuggestion | undefined, next: DraftSuggestion | undefined): DraftSuggestion | undefined {
  if (!before || !next) return next ?? before
  const known = new Set(before.changes.map((c) => c.what))
  return { ...before, ...next, changes: [...before.changes, ...next.changes.filter((c) => !known.has(c.what))].slice(0, 20) }
}

/** Whether the published version moved on since the draft began, so
 * publishing it would undo what changed. */
export function isStaleAgentDraft(draft: AgentDraft, current: number | null | undefined): boolean {
  return Boolean(draft.basedOn && current && draft.basedOn !== current)
}

/** A rule taught to the live agent, put in its open draft too, which then
 * starts from the version the rule made: the draft stays publishable and
 * doesn't undo the rule. `add` puts the rule in a text (the prompt, or the
 * skill's). A draft that was already out of date is left alone. */
export function teachAgentDraft(
  projectDir: string, agent: string, workflowId: string,
  about: { from?: number; to?: number; skillId?: string; add: (text: string) => string },
): AgentDraft | undefined {
  const draft = readAgentDraft(projectDir, agent, workflowId)
  if (!draft || isStaleAgentDraft(draft, about.from)) return draft
  const skill = about.skillId ? draft.skills?.[about.skillId] : undefined
  return changeAgentDraft(projectDir, agent, workflowId, {
    ...(draft.savedBy ? { by: draft.savedBy } : {}),
    ...(about.to !== undefined ? { basedOn: about.to, resetBasedOn: true } : {}),
  }, (d) => ({
    ...d,
    ...(!about.skillId && d.fields?.instructions !== undefined ? { fields: { ...d.fields, instructions: about.add(d.fields.instructions) } } : {}),
    ...(about.skillId && skill ? { skills: { ...d.skills, [about.skillId]: { ...skill, body: about.add(skill.body) } } } : {}),
  }))
}

const draftPath = (projectDir: string, agent: string, workflowId: string) => join(projectDir, '.loopengine', 'workflow-drafts', agent, `${workflowId}.json`)

export function readAgentDraft(projectDir: string, agent: string, workflowId: string): AgentDraft | undefined {
  const path = draftPath(projectDir, agent, workflowId)
  if (!existsSync(path)) return undefined
  try {
    // An older draft's success criteria are left behind: they're gone.
    const { criteria: _gone, ...draft } = JSON.parse(readFileSync(path, 'utf8')) as AgentDraft & { criteria?: unknown }
    return isEmptyAgentDraft(draft) ? undefined : draft
  } catch {
    return undefined
  }
}

/** A draft with nothing in it. */
export function isEmptyAgentDraft(d: AgentDraft): boolean {
  return !d.fields && !Object.keys(d.skills ?? {}).length && !d.messages &&
    !d.schedules?.add.length && !d.schedules?.remove.length &&
    !d.webhooks?.added.length && !Object.keys(d.webhooks?.update ?? {}).length && !d.webhooks?.remove.length
}

/** Changes the draft (making one when there's none), saving who changed
 * it and when; an empty draft is removed. `basedOn` stays the version the
 * draft began from unless `resetBasedOn` is set (when replacing an older
 * draft outright from the current live version). */
export function changeAgentDraft(projectDir: string, agent: string, workflowId: string, about: { by?: string; basedOn?: number; resetBasedOn?: boolean }, change: (d: AgentDraft) => AgentDraft): AgentDraft | undefined {
  const before = readAgentDraft(projectDir, agent, workflowId)
  const start: AgentDraft = before ?? { savedAt: '', ...(about.basedOn ? { basedOn: about.basedOn } : {}) }
  const next: AgentDraft = { ...change(start), savedAt: new Date().toISOString(), ...(about.by ? { savedBy: about.by } : {}) }
  if (about.resetBasedOn && about.basedOn !== undefined) next.basedOn = about.basedOn
  else if (before?.basedOn !== undefined) next.basedOn = before.basedOn
  const path = draftPath(projectDir, agent, workflowId)
  if (isEmptyAgentDraft(next)) {
    if (existsSync(path)) unlinkSync(path)
    return undefined
  }
  writeJsonAtomic(path, next)
  return next
}

/** Saves a whole draft (tests, and replacing one outright). */
export function saveAgentDraft(projectDir: string, agent: string, workflowId: string, draft: AgentDraft): AgentDraft | undefined {
  return changeAgentDraft(projectDir, agent, workflowId, { ...(draft.savedBy ? { by: draft.savedBy } : {}), ...(draft.basedOn ? { basedOn: draft.basedOn } : {}) }, () => draft)
}

export function discardAgentDraft(projectDir: string, agent: string, workflowId: string): void {
  const path = draftPath(projectDir, agent, workflowId)
  if (existsSync(path)) unlinkSync(path)
}

/** The workflow as the draft's editor fields would make it. */
export function withAgentDraft(workflow: AgentJob, fields: AgentJobFields | undefined): AgentJob {
  if (!fields) return workflow
  return {
    ...workflow,
    ...(fields.instructions !== undefined ? { instructions: fields.instructions, steps: fields.instructions } : {}),
    ...(fields.parameters ? { parameters: fields.parameters } : {}),
    ...(fields.output !== undefined ? { output: fields.output ?? undefined } : {}),
    ...(fields.outputSchema !== undefined ? { outputSchema: (fields.outputSchema ?? undefined) as AgentJob['outputSchema'] } : {}),
    ...(fields.model !== undefined ? { model: fields.model ?? undefined } : {}),
    ...(fields.allowedTools !== undefined ? { allowedTools: fields.allowedTools ?? undefined } : {}),
  }
}

/** A draft edit as sent, with what it leaves out kept as the draft has
 * it: its instructions and inputs (an edit without `parameters` keeps
 * them, rather than meaning none). */
export function agentDraftEditInput(workflow: AgentJob, draft: AgentDraft | undefined, body: Record<string, unknown>): Record<string, unknown> {
  const current = withAgentDraft(workflow, draft?.fields)
  return {
    ...body,
    ...(body.instructions === undefined ? { instructions: current.instructions } : {}),
    ...(body.parameters === undefined ? { parameters: current.parameters ?? {} } : {}),
    // The tools it's offered, as the draft has them, unless the edit sets them.
    ...(body.allowedTools === undefined && draft?.fields?.allowedTools !== undefined ? { allowedTools: draft.fields.allowedTools } : {}),
  }
}

/** Where messages go, in words, for comparing. */
export function agentMessagesText(d: AgentJobDelivery | null | undefined): string {
  if (!d) return 'the messaging app'
  return [
    d.callback_url ? `updates to ${d.callback_url}` : '',
    d.decisions_to === 'callback' ? 'approvals and questions to your app' : '',
    d.chat_notice ? `start notice “${d.chat_notice}”` : '',
    d.result_to_chat ? 'result to chat' : '',
  ].filter(Boolean).join('; ') || 'the messaging app'
}

/** Live skills overlaid with a draft's skill edits. */
export function withAgentDraftSkills(
  live: Record<string, { description: string; body: string }>,
  draftSkills: Record<string, DraftSkillEdit> | undefined,
): Record<string, { description: string; body: string }> {
  if (!draftSkills || !Object.keys(draftSkills).length) return live
  const merged: Record<string, { description: string; body: string }> = { ...live }
  for (const [id, edit] of Object.entries(draftSkills)) {
    const base = live[id]
    merged[id] = {
      description: edit.description !== undefined ? edit.description : (base?.description ?? ''),
      body: edit.body,
    }
  }
  return merged
}

/** Everything a draft can change, as fields to compare. */
export interface AgentDraftState {
  workflow: AgentJob
  /** The agent's on-demand skills (live vs. overlaid with draft edits). */
  skills?: Record<string, { description: string; body: string }>
  delivery: AgentJobDelivery | null | undefined
  /** Each schedule and webhook that starts it, in a line. */
  triggers: string[]
}

function comparable(s: AgentDraftState): Record<string, string> {
  const w = s.workflow
  const base: Record<string, string> = {
    instructions: w.instructions,
    inputs: JSON.stringify(inputSchemaOf(w.parameters), null, 2),
    'result format': w.output ?? '',
    'output schema': w.outputSchema ? JSON.stringify(w.outputSchema, null, 2) : '',
    model: w.model ? `${w.model.provider} ${w.model.model}` : 'the agent’s',
    tools: w.allowedTools ? [...w.allowedTools].sort().join('\n') || 'only those its instructions name' : 'every tool the agent has',
    messaging: agentMessagesText(s.delivery),
    triggers: [...s.triggers].sort().join('\n'),
  }
  for (const id of Object.keys(s.skills ?? {}).sort()) {
    const sk = s.skills![id]!
    base[`skill:${id}`] = `${sk.description.trim() ? `Description: ${sk.description.trim()}\n\n` : ''}${sk.body.trim()}`
  }
  return base
}

/** What publishing changes: the published state against the drafted. */
export function agentDraftChanges(published: AgentDraftState, drafted: AgentDraftState): FieldChange[] {
  return describeChanges(comparable(published), comparable(drafted))
}
