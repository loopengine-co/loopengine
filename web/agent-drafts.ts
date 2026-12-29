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

// ---------- 3-way merge of a stale draft onto the current live version ----------

export type MergeChoice = 'live' | 'draft' | 'both'

export interface DraftMergeConflict {
  id: string
  label: string
  kind: 'text' | 'value'
  context?: string
  live: string
  draft: string
}

interface TextSpan {
  /** Start line index in `base` (inclusive). */
  start: number
  /** End line index in `base` (exclusive). */
  end: number
  /** Replacement lines for `base[start..end)`. */
  lines: string[]
}

const normNewlines = (s: string): string => s.replace(/\r\n?/g, '\n')
const splitLines = (s: string): string[] => (s === '' ? [] : normNewlines(s).split('\n'))

/** LCS-based edit spans transforming `base` lines into `target` lines.
 * Returns `undefined` when the line product exceeds the DP budget. */
function diffSpans(base: string[], target: string[]): TextSpan[] | undefined {
  let prefix = 0
  while (prefix < base.length && prefix < target.length && base[prefix] === target[prefix]) prefix++
  let suffix = 0
  while (
    suffix < base.length - prefix &&
    suffix < target.length - prefix &&
    base[base.length - 1 - suffix] === target[target.length - 1 - suffix]
  ) suffix++
  const b = base.slice(prefix, base.length - suffix)
  const t = target.slice(prefix, target.length - suffix)
  if (!b.length && !t.length) return []
  if (!b.length || !t.length) return [{ start: prefix, end: prefix + b.length, lines: t }]
  const n = b.length
  const m = t.length
  if (n * m > 400_000) return undefined
  const dp = new Int32Array((n + 1) * (m + 1))
  const stride = m + 1
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * stride + j] = b[i] === t[j]
        ? dp[(i + 1) * stride + (j + 1)]! + 1
        : Math.max(dp[(i + 1) * stride + j]!, dp[i * stride + (j + 1)]!)
    }
  }
  const matches: Array<[number, number]> = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (b[i] === t[j]) {
      matches.push([i, j])
      i++
      j++
    } else if (dp[(i + 1) * stride + j]! >= dp[i * stride + (j + 1)]!) {
      i++
    } else {
      j++
    }
  }
  const spans: TextSpan[] = []
  let bi = 0
  let tj = 0
  for (const [mi, mj] of matches) {
    if (mi > bi || mj > tj) spans.push({ start: prefix + bi, end: prefix + mi, lines: t.slice(tj, mj) })
    bi = mi + 1
    tj = mj + 1
  }
  if (bi < n || tj < m) spans.push({ start: prefix + bi, end: prefix + n, lines: t.slice(tj) })
  return spans
}

function applySpansOverRange(base: string[], spans: TextSpan[], lo: number, hi: number): string[] {
  const out: string[] = []
  let pos = lo
  for (const s of spans) {
    if (s.end < lo || s.start > hi) continue
    if (s.start === hi && s.end === hi && s.start > pos) {
      out.push(...base.slice(pos, hi))
      pos = hi
      out.push(...s.lines)
      continue
    }
    if (s.start > pos) out.push(...base.slice(pos, s.start))
    out.push(...s.lines)
    pos = Math.max(pos, s.end)
  }
  if (pos < hi) out.push(...base.slice(pos, hi))
  return out
}

function spansOverlap(a: TextSpan, b: TextSpan): boolean {
  if (a.start === a.end && b.start === b.end) return a.start === b.start
  if (a.start === a.end) return a.start >= b.start && a.start <= b.end
  if (b.start === b.end) return b.start >= a.start && b.start <= a.end
  return a.start < b.end && b.start < a.end
}

/** Deterministic 3-way line merge of `live` and `draft` against their shared
 * `base`. Non-overlapping edits merge automatically; overlapping edits produce
 * conflict hunks resolved via `resolutions[id] = 'live' | 'draft' | 'both'`. */
export function mergeText3Way(
  base: string | undefined,
  live: string,
  draft: string,
  meta: { idPrefix: string; label: string },
  resolutions: Record<string, MergeChoice> = {},
): { text: string; conflicts: DraftMergeConflict[] } {
  const liveN = normNewlines(live)
  const draftN = normNewlines(draft)
  if (liveN === draftN) return { text: liveN, conflicts: [] }
  if (base === undefined) {
    const id = meta.idPrefix
    const pick = resolutions[id]
    if (pick === 'live') return { text: liveN, conflicts: [] }
    if (pick === 'draft') return { text: draftN, conflicts: [] }
    if (pick === 'both') return { text: [liveN.trimEnd(), draftN.trimStart()].filter(Boolean).join('\n\n'), conflicts: [] }
    return { text: liveN, conflicts: [{ id, label: meta.label, kind: 'text', live: liveN, draft: draftN }] }
  }
  const baseN = normNewlines(base)
  if (draftN === baseN) return { text: liveN, conflicts: [] }
  if (liveN === baseN) return { text: draftN, conflicts: [] }

  const baseLines = splitLines(baseN)
  const liveLines = splitLines(liveN)
  const draftLines = splitLines(draftN)
  const liveSpans = diffSpans(baseLines, liveLines)
  const draftSpans = diffSpans(baseLines, draftLines)
  if (!liveSpans || !draftSpans) {
    const id = meta.idPrefix
    const pick = resolutions[id]
    if (pick === 'live') return { text: liveN, conflicts: [] }
    if (pick === 'draft') return { text: draftN, conflicts: [] }
    if (pick === 'both') return { text: [liveN.trimEnd(), draftN.trimStart()].filter(Boolean).join('\n\n'), conflicts: [] }
    return { text: liveN, conflicts: [{ id, label: meta.label, kind: 'text', live: liveN, draft: draftN }] }
  }

  const out: string[] = []
  const conflicts: DraftMergeConflict[] = []
  let pos = 0
  let li = 0
  let di = 0
  let hunk = 0
  while (li < liveSpans.length || di < draftSpans.length) {
    const ls = liveSpans[li]
    const ds = draftSpans[di]
    if (!ds || (ls && !spansOverlap(ls, ds) && (ls.end < ds.start || (ls.end === ds.start && ls.start < ds.start)))) {
      if (ls!.start > pos) out.push(...baseLines.slice(pos, ls!.start))
      out.push(...ls!.lines)
      pos = ls!.end
      li++
      continue
    }
    if (!ls || (!spansOverlap(ls, ds) && (ds.end < ls.start || (ds.end === ls.start && ds.start < ls.start)))) {
      if (ds.start > pos) out.push(...baseLines.slice(pos, ds.start))
      out.push(...ds.lines)
      pos = ds.end
      di++
      continue
    }
    // Overlapping cluster: expand until no further live or draft span touches [lo, hi].
    let lo = Math.min(ls.start, ds.start)
    let hi = Math.max(ls.end, ds.end)
    const lGroup: TextSpan[] = []
    const dGroup: TextSpan[] = []
    let grew = true
    while (grew) {
      grew = false
      while (li < liveSpans.length && spansOverlap(liveSpans[li]!, { start: lo, end: hi, lines: [] })) {
        const s = liveSpans[li++]!
        lGroup.push(s)
        lo = Math.min(lo, s.start)
        hi = Math.max(hi, s.end)
        grew = true
      }
      while (di < draftSpans.length && spansOverlap(draftSpans[di]!, { start: lo, end: hi, lines: [] })) {
        const s = draftSpans[di++]!
        dGroup.push(s)
        lo = Math.min(lo, s.start)
        hi = Math.max(hi, s.end)
        grew = true
      }
    }
    if (lo > pos) out.push(...baseLines.slice(pos, lo))
    const liveChunk = applySpansOverRange(baseLines, lGroup, lo, hi)
    const draftChunk = applySpansOverRange(baseLines, dGroup, lo, hi)
    const liveText = liveChunk.join('\n')
    const draftText = draftChunk.join('\n')
    if (liveText === draftText) {
      out.push(...liveChunk)
    } else {
      hunk++
      const id = `${meta.idPrefix}:${hunk}`
      const pick = resolutions[id]
      if (pick === 'live') {
        out.push(...liveChunk)
      } else if (pick === 'draft') {
        out.push(...draftChunk)
      } else if (pick === 'both') {
        out.push(...liveChunk, ...draftChunk)
      } else {
        const beforeCtx = baseLines.slice(Math.max(0, lo - 1), lo).join('\n')
        const afterCtx = baseLines.slice(hi, Math.min(baseLines.length, hi + 1)).join('\n')
        const context = [beforeCtx, afterCtx].filter(Boolean).join(' … ')
        conflicts.push({
          id,
          label: meta.label,
          kind: 'text',
          ...(context ? { context } : {}),
          live: liveText || '(removed)',
          draft: draftText || '(removed)',
        })
        out.push(...liveChunk)
      }
    }
    pos = hi
  }
  if (pos < baseLines.length) out.push(...baseLines.slice(pos))
  return { text: out.join('\n'), conflicts }
}

const stableJson = (v: unknown): string => {
  const norm = (x: unknown): unknown =>
    Array.isArray(x)
      ? x.map(norm)
      : x && typeof x === 'object'
        ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, val]) => [k, norm(val)]))
        : x ?? null
  return JSON.stringify(norm(v))
}

export interface RebaseDraftBase {
  instructions: string
  output?: string
  model?: { provider: string; model: string }
  allowedTools?: string[]
  parameters?: AgentJob['parameters']
  outputSchema?: AgentJob['outputSchema']
  skills?: Record<string, { description: string; body: string }>
}

export interface RebaseDraftResult {
  status: 'rebased' | 'conflicts' | 'already_included'
  conflicts: DraftMergeConflict[]
  fields?: AgentJobFields
  skills?: Record<string, DraftSkillEdit>
}

/** 3-way merges a stale draft (`basedOn`) onto the current live workflow and
 * skills, preserving newer live edits and surfacing any same-line / same-setting
 * conflicts for the person to choose. */
export function mergeAgentDraftOntoLive(input: {
  base?: RebaseDraftBase
  live: AgentJob
  liveSkills: Record<string, { description: string; body: string }>
  draft: AgentDraft
  resolutions?: Record<string, MergeChoice>
}): RebaseDraftResult {
  const { base, live, liveSkills, draft } = input
  const resolutions = input.resolutions ?? {}
  const conflicts: DraftMergeConflict[] = []

  const nextFields: AgentJobFields = {}
  const df = draft.fields
  if (df) {
    // Instructions (3-way line merge)
    if (df.instructions !== undefined) {
      const m = mergeText3Way(base?.instructions, live.instructions, df.instructions, { idPrefix: 'instructions', label: 'Instructions' }, resolutions)
      conflicts.push(...m.conflicts)
      if (m.text !== live.instructions) nextFields.instructions = m.text
    }
    // Result format (3-way line merge)
    if (df.output !== undefined) {
      const m = mergeText3Way(base ? (base.output ?? '') : undefined, live.output ?? '', df.output ?? '', { idPrefix: 'output', label: 'Result format' }, resolutions)
      conflicts.push(...m.conflicts)
      if (m.text !== (live.output ?? '')) nextFields.output = m.text || null
    }
    // Structured fields: model, allowedTools, parameters, outputSchema
    const mergeValue = <T>(
      id: string,
      label: string,
      baseVal: T | undefined,
      liveVal: T | undefined,
      draftVal: T | undefined,
      format: (v: T | undefined) => string,
      onKeep: (v: T | undefined) => void,
    ) => {
      const bKey = base ? stableJson(baseVal) : undefined
      const lKey = stableJson(liveVal)
      const dKey = stableJson(draftVal)
      if (lKey === dKey) return
      if (bKey !== undefined && dKey === bKey) return // draft did not change it
      if (bKey !== undefined && lKey === bKey) { onKeep(draftVal); return } // live did not change it
      const pick = resolutions[id]
      if (pick === 'live') return
      if (pick === 'draft') { onKeep(draftVal); return }
      conflicts.push({ id, label, kind: 'value', live: format(liveVal), draft: format(draftVal) })
    }

    if (df.model !== undefined) {
      mergeValue(
        'model',
        'Model',
        base?.model,
        live.model,
        df.model ?? undefined,
        (m) => (m ? `${m.provider}/${m.model}` : "Agent's default model"),
        (v) => { nextFields.model = v ?? null },
      )
    }
    if (df.allowedTools !== undefined) {
      const sortTools = (t: string[] | undefined) => (t ? [...t].sort() : undefined)
      mergeValue(
        'tools',
        'Tools',
        sortTools(base?.allowedTools),
        sortTools(live.allowedTools),
        sortTools(df.allowedTools ?? undefined),
        (t) => (t ? (t.length ? t.join(', ') : 'Only tools named in instructions') : 'Every tool the agent has'),
        (v) => { nextFields.allowedTools = v ?? null },
      )
    }
    if (df.parameters !== undefined) {
      mergeValue(
        'parameters',
        'Inputs',
        base?.parameters ?? {},
        live.parameters ?? {},
        df.parameters ?? {},
        (p) => (p && Object.keys(p).length ? Object.keys(p).sort().join(', ') : 'None'),
        (v) => { nextFields.parameters = v ?? {} },
      )
    }
    if (df.outputSchema !== undefined) {
      mergeValue(
        'outputSchema',
        'Output schema',
        base?.outputSchema,
        live.outputSchema,
        (df.outputSchema ?? undefined) as AgentJob['outputSchema'],
        (s) => (s ? JSON.stringify(s, null, 2) : 'None'),
        (v) => { nextFields.outputSchema = (v ?? null) as AgentJobFields['outputSchema'] },
      )
    }
  }

  // On-demand skills (3-way merge per drafted skill)
  const nextSkills: Record<string, DraftSkillEdit> = {}
  for (const [sid, edit] of Object.entries(draft.skills ?? {})) {
    const liveSk = liveSkills[sid]
    if (!liveSk) continue
    const baseSk = base?.skills?.[sid]
    const bodyMerge = mergeText3Way(baseSk?.body, liveSk.body, edit.body, { idPrefix: `skill:${sid}:body`, label: `Skill: ${sid}` }, resolutions)
    conflicts.push(...bodyMerge.conflicts)

    let nextDesc: string | undefined
    if (edit.description !== undefined) {
      const bDesc = baseSk?.description.trim()
      const lDesc = liveSk.description.trim()
      const dDesc = edit.description.trim()
      if (dDesc !== lDesc) {
        if (bDesc !== undefined && dDesc === bDesc) {
          nextDesc = undefined
        } else if (bDesc !== undefined && lDesc === bDesc) {
          nextDesc = dDesc
        } else {
          const cid = `skill:${sid}:desc`
          const pick = resolutions[cid]
          if (pick === 'draft') nextDesc = dDesc
          else if (pick !== 'live') conflicts.push({ id: cid, label: `Skill description: ${sid}`, kind: 'value', live: lDesc || '(empty)', draft: dDesc || '(empty)' })
        }
      }
    }
    if (bodyMerge.text.trim() !== liveSk.body.trim() || nextDesc !== undefined) {
      nextSkills[sid] = { ...(nextDesc !== undefined ? { description: nextDesc } : {}), body: bodyMerge.text }
    }
  }

  if (conflicts.length) return { status: 'conflicts', conflicts }

  const hasFields = Object.keys(nextFields).length > 0
  const hasSkills = Object.keys(nextSkills).length > 0
  const hasOther = Boolean(
    draft.messages ||
    draft.schedules?.add.length ||
    draft.schedules?.remove.length ||
    draft.webhooks?.added.length ||
    Object.keys(draft.webhooks?.update ?? {}).length ||
    draft.webhooks?.remove.length,
  )
  if (!hasFields && !hasSkills && !hasOther) return { status: 'already_included', conflicts: [] }
  return {
    status: 'rebased',
    conflicts: [],
    ...(hasFields ? { fields: nextFields } : {}),
    ...(hasSkills ? { skills: nextSkills } : {}),
  }
}
