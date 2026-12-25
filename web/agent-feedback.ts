// Feedback on a workflow's runs, and Self-Improve: what people said about
// its results (from the Inbox, a signed link in a messaging app or an
// email, a callback, or an app through the API: see FeedbackSource), the
// actions they denied or changed before they ran, and the questions runs
// keep asking, as a summary for its Feedback tab, with whether there's
// enough of it to act on; and, from that, changes to its prompt a
// model suggests, for a person to review, add to
// the workflow's draft (web/workflow-drafts.ts) and publish as its next
// version. Nothing here changes a workflow by itself.
import type { ModelCall } from '../core/run-agent.js'
import type { FeedbackSource, AgentRun } from '../core/agent-runs.js'
import { EvidenceError } from './agent-evals.js'

/** An approval a person denied, or changed before it ran. */
export interface FeedbackDecision {
  tool: string
  approved: boolean
  edited?: boolean
  /** For a changed one: the input the agent asked for, and what ran
   * instead, in a line each. */
  before?: string
  after?: string
  /** Why it was denied, when the person said. */
  reason?: string
  by?: string
  at: string
}

/** A question the run asked and a person answered, when runs keep asking
 * it: a fact the workflow's prompt is missing. */
export interface FeedbackAnswer {
  question: string
  answer: string
  by?: string
  at: string
  /** How many runs in the period asked it. */
  asked: number
}

/** One run's feedback, as the Feedback tab lists it: what people said
 * about its result, the approvals they denied or changed, and the
 * questions it asked that runs keep asking. */
export interface FeedbackItem {
  runId: string
  /** When the latest of these was given. */
  at: string
  verdict?: 'good' | 'bad'
  edit?: 'none' | 'light' | 'heavy'
  note?: string
  /** "Remember this for next time": a rule to follow from now on. */
  remember?: boolean
  by?: string
  source?: FeedbackSource
  /** The run's inputs, in a line. */
  inputs: string
  /** The start of its result, and of the text used instead when it was
   * changed. */
  result: string
  final?: string
  workflowVersion?: number
  /** On-demand skills loaded by the Skill tool during this run, if any. */
  loadedSkills?: string[]
  decisions?: FeedbackDecision[]
  answers?: FeedbackAnswer[]
}

/** Whether it's worth improving the workflow from what people said since
 * `since` (the current version, when known). A piece marked "remember
 * this for next time" is enough on its own: the person says it's a rule.
 * Otherwise every check must hold:
 * Only feedback on the current version's runs counts (by the version a
 * run recorded, else by when it started), whenever it was given.
 * - enough: at least two strong signals, or one strong and two weak;
 * - share: from at least 2 runs, and at least FLAGGED_SHARE of the
 *   version's runs, at most MAX_FLAGGED_NEEDED (two complaints in 500
 *   runs are noise; ten runs with one problem are enough however busy);
 * - pattern: they point to one problem: one tool's action changed or
 *   denied in two or more runs, a question two or more of its runs asked,
 *   or two or more results flagged; not scattered, unrelated complaints;
 * - settled: the version has run for SETTLE_DAYS, as its first runs are
 *   often not typical, unless it's plainly worse (SEVERE_RUNS runs and
 *   SEVERE_SHARE of its runs flagged).
 * `why` says, in words, the first check that doesn't hold.
 * Strong: an approval changed before it ran, one denied with a reason, a
 * result changed a lot, one marked needs work with a note, a question runs
 * keep asking (once per question). Weak: a result marked needs work with
 * no note, changed a little, or a note alone, and an approval denied with
 * no reason. A result marked good or used as is, or an approval approved
 * as asked, is what to keep, not a signal. */
export interface FeedbackReadiness {
  ready: boolean
  strong: number
  weak: number
  /** Runs with a signal, and finished runs since the version. */
  runs: number
  runsSince?: number
  since?: string
  /** What the feedback points to, when it points to one problem:
   * "issue_refund changed or denied 2 times". */
  pattern?: string
  /** Why it isn't ready yet, when it isn't. */
  why?: string
  /** Each signal counted, newest first (at most 20). */
  signals: FeedbackSignal[]
}

/** One signal counted toward readiness. */
export interface FeedbackSignal {
  runId: string
  kind: 'action_changed' | 'action_denied' | 'result_changed' | 'result_needs_work' | 'note' | 'question_repeated'
  strength: 'strong' | 'weak'
  at: string
  tool?: string
  /** What the person said: their note, why they denied it, or the
   * question asked again. */
  note?: string
  /** Marked "remember this for next time". */
  remember?: boolean
}

export interface FeedbackSummary {
  days: number
  /** Finished runs in the period, and how many got feedback. */
  runs: number
  total: number
  good: number
  bad: number
  /** Results changed before they were used, a little or a lot. */
  edited: number
  /** Runs with an approval denied or changed before it ran. */
  overruled: number
  /** Questions more than one of the current version's runs asked. */
  repeated: number
  /** Feedback by where it came from. */
  sources: Partial<Record<FeedbackSource | 'unknown', number>>
  /** Newest first. */
  items: FeedbackItem[]
  /** The current version's runs with something to learn from
   * (isActionableAgentFeedback): what Self-Improve reads. */
  actionable: number
  readiness: FeedbackReadiness
}

const excerpt = (text: string | undefined, max: number) => {
  const t = (text ?? '').trim()
  return t.length > max ? t.slice(0, max - 1) + '…' : t
}

const inLine = (value: unknown, max: number) => excerpt(typeof value === 'string' ? value : JSON.stringify(value ?? null), max)

/** A question as runs ask it, to tell when they ask the same one. */
const questionKey = (q: string) => q.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** A workflow version: its number and when it was published. */
export interface AgentVersionRef {
  at?: string
  number?: number
}

/** Whether a run is the version's: by the version it recorded, else by
 * when it started. Feedback given later on an older version's run isn't
 * about this one, which may already fix it. */
export function isRunOfAgentVersion(run: Pick<AgentRun, 'started_at' | 'versions'>, version: AgentVersionRef | undefined): boolean {
  const v = run.versions?.workflow ?? run.versions?.brief
  return version?.number !== undefined && v !== undefined ? v === version.number : !version?.at || run.started_at > version.at
}

/** Whether a run's feedback says something to learn from: a result marked
 * needs work, changed, or with a note (not on one marked good: "Great
 * job!" is what to keep), anything asked to be remembered, an approval
 * denied or changed, or a question its version's runs keep asking. */
export function isActionableAgentFeedback(f: { verdict?: string; edit?: string; note?: string; remember?: boolean; decisions?: FeedbackDecision[]; answers?: FeedbackAnswer[] }): boolean {
  return f.remember === true || f.verdict === 'bad' || f.edit === 'light' || f.edit === 'heavy' || (Boolean(f.note) && f.verdict !== 'good') || Boolean(f.decisions?.length) || Boolean(f.answers?.length)
}

/** What a result's feedback weighs toward readiness (FeedbackReadiness). */
function resultSignal(f: { verdict?: string; edit?: string; note?: string; remember?: boolean }): 'strong' | 'weak' | undefined {
  // Marked good: what to keep, unless it was changed before use or asked to be remembered.
  if (f.verdict === 'good' && !f.remember && f.edit !== 'light' && f.edit !== 'heavy') return undefined
  if (f.remember || f.edit === 'heavy' || (f.verdict === 'bad' && f.note)) return 'strong'
  if (f.verdict === 'bad' || f.edit === 'light' || f.note) return 'weak'
  return undefined
}

/** A workflow's feedback over `days`, from its runs (each carries the
 * latest feedback given on its result, and the approvals decided and
 * questions answered while it ran), and whether it's worth improving from
 * what people said about the current version's runs. `version`: that
 * version's number and when it was published (a string: just when). */
export function agentFeedbackSummary(runs: AgentRun[], days: number, version?: string | AgentVersionRef, now = Date.now()): FeedbackSummary {
  const ref: AgentVersionRef | undefined = typeof version === 'string' ? { at: version } : version
  const since = ref?.at
  const ended = runs.filter((r) => r.status === 'done' || r.status === 'error')
  const current = new Set(ended.filter((r) => isRunOfAgentVersion(r, ref)).map((r) => r.run_id))
  // Questions more than one of the current version's runs asked.
  const askedNow = new Map<string, Set<string>>()
  for (const r of ended) {
    if (!current.has(r.run_id)) continue
    for (const a of r.answers ?? []) {
      const k = questionKey(a.question)
      if (k) askedNow.set(k, (askedNow.get(k) ?? new Set()).add(r.run_id))
    }
  }
  const finished = ended.filter((r) => r.status === 'done')
  // Questions more than one run asked, within a version: the current
  // one's runs together, each older version's apart. Once in v1 and once
  // in v2 isn't asked again.
  const groupOf = (r: AgentRun) => (current.has(r.run_id) ? 'current' : `v${r.versions?.workflow ?? r.versions?.brief ?? '?'}`)
  const askedBy = new Map<string, Set<string>>()
  for (const r of ended) {
    for (const a of r.answers ?? []) {
      const k = questionKey(a.question)
      if (k) askedBy.set(`${groupOf(r)}|${k}`, (askedBy.get(`${groupOf(r)}|${k}`) ?? new Set()).add(r.run_id))
    }
  }
  const items: FeedbackItem[] = []
  const sources: FeedbackSummary['sources'] = {}
  for (const r of ended) {
    const f = r.status === 'done' ? r.feedback : undefined
    const decisions = (r.decisions ?? []).filter((d) => !d.approved || d.edited).map((d): FeedbackDecision => ({
      tool: d.tool, approved: d.approved, at: d.at,
      ...(d.edited ? { edited: true, before: inLine(d.before, 300), after: inLine(d.after, 300) } : {}),
      ...(d.reason ? { reason: excerpt(d.reason, 400) } : {}), ...(d.by ? { by: d.by } : {}),
    }))
    const seen = new Set<string>()
    const answers = (r.answers ?? []).flatMap((a): FeedbackAnswer[] => {
      const k = questionKey(a.question)
      const asked = askedBy.get(`${groupOf(r)}|${k}`)?.size ?? 0
      if (asked < 2 || seen.has(k)) return []
      seen.add(k)
      return [{ question: excerpt(a.question, 300), answer: excerpt(a.answer, 300), at: a.at, asked, ...(a.by ? { by: a.by } : {}) }]
    })
    if (!f && !decisions.length && !answers.length) continue
    if (f) {
      const k = f.source ?? 'unknown'
      sources[k] = (sources[k] ?? 0) + 1
    }
    const at = [f?.at, ...decisions.map((d) => d.at), ...answers.map((a) => a.at)].filter((x): x is string => Boolean(x)).sort().at(-1)!
    items.push({
      runId: r.run_id, at,
      ...(f?.verdict ? { verdict: f.verdict } : {}), ...(f?.edit ? { edit: f.edit } : {}), ...(f?.note ? { note: f.note } : {}), ...(f?.remember ? { remember: true } : {}),
      ...(f?.by ? { by: f.by } : {}), ...(f?.source ? { source: f.source } : {}),
      inputs: excerpt(Object.entries(r.params ?? {}).map(([k, v]) => `${k}: ${v}`).join(' · '), 200),
      result: excerpt(r.result, 600),
      ...(f?.final !== undefined && f.edit !== 'none' ? { final: excerpt(f.final, 600) } : {}),
      ...((r.versions?.workflow ?? r.versions?.brief) ? { workflowVersion: r.versions!.workflow ?? r.versions!.brief } : {}),
      ...(decisions.length ? { decisions } : {}), ...(answers.length ? { answers } : {}),
    })
  }
  // Ended runs, as flagged runs can be: a run a denial stopped is one.
  const runsSince = current.size
  items.sort((a, b) => b.at.localeCompare(a.at))
  const given = finished.filter((r) => r.feedback)
  return {
    days, runs: finished.length, total: given.length,
    good: given.filter((r) => r.feedback!.verdict === 'good').length,
    bad: given.filter((r) => r.feedback!.verdict === 'bad').length,
    edited: given.filter((r) => r.feedback!.edit === 'light' || r.feedback!.edit === 'heavy').length,
    overruled: items.filter((i) => i.decisions).length,
    repeated: [...askedNow.values()].filter((s) => s.size >= 2).length,
    sources, items: items.slice(0, 100),
    // What Self-Improve reads: the current version's runs.
    actionable: items.filter((i) => current.has(i.runId) && isActionableAgentFeedback(i)).length,
    readiness: readinessOf(items.filter((i) => current.has(i.runId)), askedNow, since, runsSince, now),
  }
}

/** The share of the version's runs that must be flagged, and at most how
 * many runs that comes to: ten runs with the same problem are enough,
 * however busy the workflow (people react to few of its runs). */
export const FLAGGED_SHARE = 0.05
export const MAX_FLAGGED_NEEDED = 10
/** Days a new version runs before it's judged; unless it's plainly worse:
 * SEVERE_RUNS runs or more flagged, and SEVERE_SHARE of its runs. */
export const SETTLE_DAYS = 3
export const SEVERE_RUNS = 3
export const SEVERE_SHARE = 0.25

/** `items`: the current version's runs with feedback. `askedNow`: each
 * question, by the current version's runs that asked it. */
function readinessOf(items: FeedbackItem[], askedNow: Map<string, Set<string>>, since: string | undefined, runsSince: number, now: number): FeedbackReadiness {
  const signals: FeedbackSignal[] = []
  const questions = new Set<string>()
  const runs = new Set<string>()
  for (const i of items) {
    // A result's feedback is one signal, however much it says.
    const r = resultSignal(i)
    if (r) {
      const kind = i.edit === 'heavy' || (i.edit === 'light' && i.verdict !== 'bad') ? 'result_changed' : i.verdict === 'bad' ? 'result_needs_work' : 'note'
      signals.push({ runId: i.runId, kind, strength: r, at: i.at, ...(i.note ? { note: i.note } : {}), ...(i.remember ? { remember: true } : {}) })
    }
    for (const d of i.decisions ?? []) {
      signals.push({ runId: i.runId, kind: d.edited ? 'action_changed' : 'action_denied', strength: d.edited || d.reason ? 'strong' : 'weak', at: d.at, tool: d.tool, ...(d.reason ? { note: d.reason } : {}) })
    }
    for (const a of i.answers ?? []) {
      const k = questionKey(a.question)
      const askers = askedNow.get(k)
      if (!askers || askers.size < 2) continue
      // Every run that asked it is flagged; the question counts once.
      for (const id of askers) runs.add(id)
      if (questions.has(k)) continue
      questions.add(k)
      signals.push({ runId: i.runId, kind: 'question_repeated', strength: 'strong', at: a.at, note: a.question })
    }
  }
  signals.sort((a, b) => b.at.localeCompare(a.at))
  for (const x of signals) runs.add(x.runId)
  const strong = signals.filter((x) => x.strength === 'strong').length
  const weak = signals.length - strong
  const pattern = patternOf(signals)
  const needed = Math.min(MAX_FLAGGED_NEEDED, Math.max(2, Math.ceil(runsSince * FLAGGED_SHARE)))
  const age = since ? (now - Date.parse(since)) / 86_400_000 : Infinity
  // A new version that's plainly worse isn't left to settle.
  const severe = runs.size >= SEVERE_RUNS && runs.size >= runsSince * SEVERE_SHARE
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
  // Marked "remember this for next time": one is enough.
  const why = signals.some((x) => x.remember) ? undefined
    : !(strong >= 2 || (strong >= 1 && weak >= 2)) ? (signals.length ? `${plural(signals.length, 'signal')} so far: needs two strong ones, or one strong and two weak` : 'no feedback to act on yet')
    : runs.size < needed ? `${plural(runs.size, 'run')} of ${runsSince} flagged: needs ${needed}`
    : !pattern ? "the feedback doesn't point to one problem yet"
    : age < SETTLE_DAYS && !severe ? `the version is ${age < 1 ? 'under a day' : plural(Math.floor(age), 'day')} old: it runs ${SETTLE_DAYS} days before it's judged`
    : undefined
  return {
    ready: !why, strong, weak, runs: runs.size, runsSince, ...(since ? { since } : {}), ...(pattern ? { pattern } : {}), ...(why ? { why } : {}),
    signals: signals.slice(0, 20),
  }
}

/** What the signals point to, if one problem: one tool's actions changed
 * or denied twice or more, a question runs keep asking, or two or more
 * results flagged. */
function patternOf(signals: FeedbackSignal[]): string | undefined {
  // By run: one run where a refund was changed twice is one case.
  const byTool = new Map<string, Set<string>>()
  for (const s of signals) if (s.tool && (s.kind === 'action_changed' || s.kind === 'action_denied')) byTool.set(s.tool, (byTool.get(s.tool) ?? new Set()).add(s.runId))
  const tool = [...byTool].map(([t, ids]) => [t, ids.size] as const).sort((a, b) => b[1] - a[1]).find(([, n]) => n >= 2)
  if (tool) return `${tool[0]} changed or denied in ${tool[1]} runs`
  const asked = signals.filter((s) => s.kind === 'question_repeated').length
  if (asked) return asked === 1 ? 'a question runs keep asking' : `${asked} questions runs keep asking`
  const results = signals.filter((s) => s.kind === 'result_needs_work' || s.kind === 'result_changed' || s.kind === 'note').length
  if (results >= 2) return `${results} results flagged`
  return undefined
}

export const IMPROVE_PROMPT = `You improve an AI agent from what people said about its runs. You get its system prompt (<prompt>: who the agent is, its voice, global rules, and routing across jobs), its on-demand job-specific skills (<skills>, when present — each <skill id="..." description="..."> is a specific job SOP/playbook loaded via the Skill tool when handling that job), its result format, its tools, and feedback on recent runs: each run's inputs, any <skills_loaded> during that run, the result it gave, whether a person marked it good or bad, their note, and the text they actually used when they changed the result; the actions people denied (and why, when they said) or changed before they ran (what the agent asked for, and what ran instead); and questions runs keep asking, with a person's answer. Feedback with remember="yes" is a person asking for it to be followed from now on: make it part of the prompt as a general rule, even when it's the only one (or into the matching skill via "skill_edits" when it belongs to one job), unless it contradicts existing rules (then say so in "open").

Find what the feedback says should change: mistakes that recur, rules the agent missed, the tone, length or format people keep fixing, facts it needed and didn't have. An action changed before it ran shows what it should have asked for; one denied with a reason is a rule it should follow; a question runs keep asking is a fact that should be stated (use the answer people gave). Then make the smallest edits needed to fix them:
- Route each fix to the right layer when <skills> is present:
  * Put job-specific SOP steps, edge cases, templates, or rules into the matching existing skill via "skill_edits" — NOT by bloating <prompt>! Look at <skills_loaded> on flagged runs and each skill's description/body to find which skill owns that job.
  * Keep <prompt> concise and general: only edit <prompt> for agent-wide rules, identity/tone, routing guidance (e.g. telling the agent when to load a skill), or when no existing skill owns that job.
  * If the agent failed to load a relevant skill, you may also refine that skill's one-line "description" in "skill_edits" (and/or add a short routing hint in <prompt>).
  * In "skill_edits", include ONLY skills that actually change, always referencing an existing skill "id" from <skills> (never invent new skill ids). Return the full updated "body" of each edited skill, keeping everything that works word for word.
- Keep everything that works, word for word: its structure, its rules, its examples. Edit or add only what the feedback supports; never remove a rule because one run broke it.
- Write each change as a plain instruction the agent can follow, in that prompt's or skill's own style and language. Put it where it belongs (a rule with the rules, an example with the examples).
- Never invent facts, policies, prices or names that aren't in the prompt, skills, feedback or the person's answers. When a fix needs a fact you don't have, say so in "open" instead.
- <clarifications> holds a person's answers to questions you asked before: they are facts. Write each where it belongs (in the relevant skill or <prompt>), in its style (a limit with the rules it limits), and don't ask it again.
- Ignore feedback that is about one case only, or that contradicts other feedback, unless a pattern is clear.
- Good feedback tells you what to keep: don't change what people marked good.

Its tools are what each run is offered, picked from every tool the agent has. When <available_tools> is given, the tools too can change, as little as the feedback calls for:
- Add one of <available_tools> only when the feedback shows a run needed it: it said it couldn't do something one of them does, or a person had to do it by hand. Name it in the prompt or relevant skill where it's used.
- Remove one of its tools (in <removable_tools>) only when the feedback shows runs misuse it, or use it where another of its tools fits, and the job doesn't need it.
- Never add or remove a tool for one unusual case, and never one that isn't listed.

Reply with JSON only:
{"summary": "<one or two sentences: what the feedback shows>",
 "changes": [{"what": "<the change, in a short sentence, naming the skill if a skill changed>", "why": "<the feedback behind it, briefly>"}],
 "instructions": "<the whole system prompt, unchanged if only skills needed edits>",
 "skill_edits": [{"id": "<existing skill id from skills>", "description": "<optional updated one-line description if trigger changed>", "body": "<the whole updated skill body>"}],
 "add_tools": [{"name": "<one of available_tools>", "why": "<the feedback behind it>"}],
 "remove_tools": [{"name": "<one of removable_tools>", "why": "<the feedback behind it>"}],
 "open": ["<a question only a person can answer, if any>"]}
Leave "skill_edits" empty when no skill should change, and always when there's no <skills>.
Leave "add_tools" and "remove_tools" empty when the tools should stay as they are, and always when there's no <available_tools>.
If the feedback doesn't call for any change, keep "instructions" exactly as given, leave "skill_edits" empty, and leave "changes" empty.`

/** A suggested update to one of an agent's existing on-demand skills. */
export interface SkillEdit {
  id: string
  description?: string
  body: string
}

export interface ImproveSuggestion {
  summary: string
  changes: { what: string; why: string }[]
  /** The whole system prompt with the changes made (the same as given when
   * nothing should change or only skills changed). */
  instructions: string
  /** Targeted edits to existing on-demand skills (empty when only the system
   * prompt changed or the agent has no editable skills). */
  skillEdits: SkillEdit[]
  /** Tools to offer its runs, and to stop offering (only for a workflow
   * with its own tool list): the agent's, never others. */
  addTools: { name: string; why: string }[]
  removeTools: { name: string; why: string }[]
  open: string[]
  /** How many pieces of feedback it read. */
  basedOn: number
  /** The runs it learned from (newest first), and those it kept as
   * results to keep. */
  learnedFrom: string[]
  keptFrom: string[]
}

/** A tool's description in a line: its first sentence, at most `max`
 * characters, cut at a word. */
export function shortDescription(text: string, max = 80): string {
  const first = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s/)[0] ?? ''
  return first.length <= max ? first : `${first.slice(0, max).replace(/\s+\S*$/, '')}…`
}

// Up to this many tools are described; the rest by name, up to the next
// limit; past it, how many more there are. Nothing is dropped unsaid.
export const DESCRIBED_TOOLS = 200
export const NAMED_TOOLS = 400

/** The tools a workflow could be offered, for Self-Improve: grouped by
 * app, the apps it already uses tools of (`usedApps`) first, each with a
 * short description. */
export function availableToolsText(available: { name: string; description: string; group?: string }[], usedApps: string[] = []): string {
  const groupOf = (t: { group?: string }) => t.group || 'Other tools'
  const used = new Set(usedApps)
  const groups = new Map<string, typeof available>()
  for (const t of available) groups.set(groupOf(t), [...(groups.get(groupOf(t)) ?? []), t])
  const order = [...groups.keys()].sort((a, b) => Number(used.has(b)) - Number(used.has(a)) || a.localeCompare(b))
  const lines: string[] = []
  let shown = 0
  for (const g of order) {
    const described: string[] = []
    const named: string[] = []
    for (const t of groups.get(g)!) {
      if (shown < DESCRIBED_TOOLS) described.push(`- ${t.name}${t.description ? `: ${shortDescription(t.description)}` : ''}`)
      else if (shown < NAMED_TOOLS) named.push(t.name)
      else continue
      shown++
    }
    if (!described.length && !named.length) continue
    lines.push(`${g}${used.has(g) ? ' (it already uses this app)' : ''}:`, ...described, ...(named.length ? [`- also: ${named.join(', ')}`] : []))
  }
  if (available.length > shown) lines.push(`… and ${available.length - shown} more tools not listed`)
  return lines.join('\n')
}

/** A workflow's tool list with a suggestion's tool changes made (one with
 * no list starts from `all`, the agent's tools): undefined when the
 * suggestion changes none. */
export function suggestedAgentToolList(current: string[] | undefined, suggestion: Pick<ImproveSuggestion, 'addTools' | 'removeTools'>, all?: string[]): string[] | undefined {
  // A workflow offered every tool starts from all of them: removing one
  // gives it a list of the rest.
  const base = current ?? all
  if (!base || (!suggestion.addTools.length && !suggestion.removeTools.length)) return undefined
  const removed = new Set(suggestion.removeTools.map((t) => t.name))
  return [...new Set([...base, ...suggestion.addTools.map((t) => t.name)])].filter((t) => !removed.has(t))
}

/** Runs from a suggestion to save as eval cases, so Evaluate checks the
 * fix on them and every later version is tested on them: up to
 * NEW_FLAGGED_CASES runs it learned from, not cases already; and, for a
 * workflow with no cases yet, up to BASELINE_GOOD_CASES runs marked good,
 * so the new prompt is also checked against what already worked. Never
 * past `maxCases`. */
export const NEW_FLAGGED_CASES = 3
export const BASELINE_GOOD_CASES = 2
export function agentEvalCasesFromSuggestion(suggestion: Pick<ImproveSuggestion, 'learnedFrom' | 'keptFrom'>, cases: { fromRun?: string }[], maxCases: number): { flagged: string[]; good: string[] } {
  const saved = new Set(cases.flatMap((c) => (c.fromRun ? [c.fromRun] : [])))
  let room = Math.max(0, maxCases - cases.length)
  const pick = (ids: string[], n: number) => {
    const out = ids.filter((id) => !saved.has(id)).slice(0, Math.min(n, room))
    room -= out.length
    return out
  }
  const flagged = pick(suggestion.learnedFrom, NEW_FLAGGED_CASES)
  const good = cases.length ? [] : pick(suggestion.keptFrom, BASELINE_GOOD_CASES)
  return { flagged, good }
}

/** Changes to a workflow's prompt, suggested from
 * its feedback, for a person to review. Reads the feedback worth learning
 * from (results bad, changed or with a note, actions denied or changed,
 * questions runs keep asking), newest first, and a few results marked good
 * for what to keep. */
export async function suggestAgentImprovements(model: ModelCall, input: {
  title: string
  instructions: string
  output?: string
  /** The tools its runs are offered. */
  tools: string[]
  /** What each tool does, by name, for those it's offered and the rest. */
  described?: Record<string, string>
  /** The agent's other tools, from its full list, that it could be offered
   * (none for a workflow offered every tool), each with the app
   * it comes from. Given: tool changes can be suggested. */
  available?: { name: string; description: string; group?: string }[]
  /** The apps (groups) of the tools it's offered now: their other tools
   * come first. */
  usedApps?: string[]
  /** Its tools it can stop being offered: not those its instructions name. */
  removable?: string[]
  /** Feedback to learn from: on the current version's runs. */
  items: FeedbackItem[]
  /** Results marked good, for what to keep (from any version); else the
   * good ones among `items`. */
  keep?: FeedbackItem[]
  /** A person's answers to the questions a suggestion asked ("open"). */
  answers?: { question: string; answer: string }[]
  /** The published prompt, when `instructions` is a draft that changes
   * it: the feedback is on the published one's runs. */
  published?: string
  /** The agent's on-demand job-specific skills (with any open draft edits
   * already overlaid). When provided, Self-Improve can update related skills
   * via `skillEdits` instead of bloating `instructions`. */
  skills?: { id: string; description: string; body: string }[]
  /** True when `skills` already contains drafted skill edits on top of the
   * published skills. */
  draftedSkills?: boolean
}): Promise<ImproveSuggestion> {
  const learn = input.items.filter(isActionableAgentFeedback).slice(0, 14)
  const keep = (input.keep ?? input.items).filter((i) => !isActionableAgentFeedback(i) && i.verdict === 'good').slice(0, 4)
  if (!learn.length) throw new EvidenceError('There is no feedback to learn from yet: mark a result bad, change it, or add a note, from the Inbox, a messaging app or the API; or deny or change one of its actions with a reason.')
  const block = (i: FeedbackItem, n: number) =>
    `<run n="${n}">\n<inputs>${i.inputs || 'none'}</inputs>\n` +
    (i.loadedSkills?.length ? `<skills_loaded>${i.loadedSkills.join(', ')}</skills_loaded>\n` : '') +
    `<result>${i.result}</result>\n` +
    (i.verdict || i.edit || i.note ? `<feedback verdict="${i.verdict ?? 'none'}" edited="${i.edit ?? 'no'}"${i.remember ? ' remember="yes"' : ''}>${i.note ?? ''}</feedback>\n` : '') +
    (i.final ? `<used_instead>${i.final}</used_instead>\n` : '') +
    (i.decisions ?? []).map((d) => d.edited
      ? `<action tool="${d.tool}" changed_before_it_ran="yes"><asked_for>${d.before}</asked_for><ran_instead>${d.after}</ran_instead></action>\n`
      : `<action tool="${d.tool}" denied="yes">${d.reason ?? ''}</action>\n`).join('') +
    (i.answers ?? []).map((a) => `<question asked_by_runs="${a.asked}"><asked>${a.question}</asked><answer>${a.answer}</answer></question>\n`).join('') +
    '</run>'
  // Prioritize skills actually loaded in flagged runs so they never get truncated.
  const PROMPT_MAX = 40_000
  const SKILLS_TOTAL_MAX = 48_000
  const SKILL_BODY_MAX = 24_000
  const OUTPUT_MAX = 60_000
  const loadedInRuns = new Set([...learn, ...keep].flatMap((i) => i.loadedSkills ?? []))
  const truncatedSkills = new Set<string>()
  const formatSkills = (): string => {
    if (!input.skills?.length) return ''
    const ordered = [...input.skills].sort((a, b) => Number(loadedInRuns.has(b.id)) - Number(loadedInRuns.has(a.id)) || a.id.localeCompare(b.id))
    let budget = SKILLS_TOTAL_MAX
    const rendered: string[] = []
    for (const s of ordered) {
      if (budget <= 200) {
        truncatedSkills.add(s.id)
        continue
      }
      const desc = s.description.replace(/"/g, "'").replace(/\s+/g, ' ').trim()
      const maxBody = Math.min(SKILL_BODY_MAX, budget - desc.length - 80)
      const cut = s.body.length > maxBody
      if (cut) truncatedSkills.add(s.id)
      const body = cut ? `${s.body.slice(0, maxBody)}\n[…cut]` : s.body
      const chunk = `<skill id="${s.id}" description="${desc}"${cut ? ' truncated="yes"' : ''}>\n${body}\n</skill>`
      rendered.push(chunk)
      budget -= chunk.length
    }
    const omitted = ordered.length - rendered.length
    if (omitted > 0) rendered.push(`<!-- ${omitted} more skill(s) omitted for length -->`)
    return `<skills>\n${rendered.join('\n\n')}\n</skills>\n\n`
  }
  const promptTruncated = input.instructions.length > PROMPT_MAX
  const shownPrompt = promptTruncated ? `${input.instructions.slice(0, PROMPT_MAX)}\n[…cut]` : input.instructions
  const hasDraft = input.published !== undefined || input.draftedSkills === true
  const content = `The agent: ${input.title}\n\n<prompt${promptTruncated ? ' truncated="yes"' : ''}>\n${shownPrompt}\n</prompt>\n\n` +
    formatSkills() +
    `<result_format>${input.output ?? 'none'}</result_format>\n\n` +
    (input.described
      ? `<tools>\n${input.tools.map((t, i) => `- ${t}${input.described![t] && i < DESCRIBED_TOOLS ? `: ${shortDescription(input.described![t]!, 100)}` : ''}`).join('\n') || '(none)'}\n</tools>\n\n`
      : `Its tools: ${input.tools.length ? input.tools.join(', ') : 'none'}\n\n`) +
    (input.available ? `<available_tools>\n${availableToolsText(input.available, input.usedApps) || "(none: it's offered every tool the agent has)"}\n</available_tools>\n\n` +
      `<removable_tools>${(input.removable ?? []).join(', ') || 'none'}</removable_tools>\n\n` : '') +
    (hasDraft
      ? (input.published !== undefined ? `<published_prompt>\n${input.published.slice(0, PROMPT_MAX)}\n</published_prompt>\n\n` : '') +
        `The prompt/skills above include a draft, not yet published, that changes the published one. The feedback below is on runs of the published prompt: improve the draft, and don't redo what it already changes.\n\nFeedback to learn from, all on runs of the published prompt (newest first):\n`
      : 'Feedback to learn from, all on runs of this prompt (newest first):\n') +
    `${learn.map((i, n) => block(i, n + 1)).join('\n')}\n\n` +
    (keep.length ? `Results people marked good (keep what made them good):\n${keep.map((i, n) => block(i, n + 1)).join('\n')}\n\n` : '') +
    (input.answers?.length ? `<clarifications>\n${input.answers.map((a) => `<answer question="${a.question.replace(/"/g, "'")}">${a.answer}</answer>`).join('\n')}\n</clarifications>` : '')
  const response = await model([{ role: 'user', content }], IMPROVE_PROMPT, [])
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('')
  const match = /\{[\s\S]*\}/.exec(text)
  let parsed: Record<string, unknown> = {}
  try {
    parsed = JSON.parse(match?.[0] ?? '') as Record<string, unknown>
  } catch {
    throw new EvidenceError('The model didn’t give usable suggestions this time: try again.')
  }
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  const skippedNotes: string[] = []
  const rawInstructions = str(parsed.instructions, OUTPUT_MAX)
  let instructions = input.instructions
  if (rawInstructions && rawInstructions !== input.instructions.trim()) {
    if (promptTruncated || rawInstructions.includes('[…cut]')) {
      skippedNotes.push('System prompt exceeded the safe auto-rewrite length; skipped overwriting it so its ending is not lost.')
    } else {
      instructions = rawInstructions
    }
  }
  // Skill edits, strictly scoped to existing non-truncated skills shown in <skills>, ignoring no-ops.
  const knownSkills = new Map((input.skills ?? []).map((s) => [s.id, s]))
  const seenSkills = new Set<string>()
  const skillEdits: SkillEdit[] = (Array.isArray(parsed.skill_edits) ? parsed.skill_edits as unknown[] : []).flatMap((raw) => {
    const s = (raw ?? {}) as Record<string, unknown>
    const id = str(s.id, 128)
    const existing = knownSkills.get(id)
    if (!id || !existing || seenSkills.has(id)) return []
    const body = str(s.body, OUTPUT_MAX)
    if (!body) return []
    if (truncatedSkills.has(id) || body.includes('[…cut]')) {
      skippedNotes.push(`Skill "${id}" exceeded the safe auto-rewrite length; skipped overwriting it so its ending is not lost.`)
      return []
    }
    const rawDesc = typeof s.description === 'string' ? s.description.replace(/\s+/g, ' ').trim().slice(0, 300) : ''
    const description = rawDesc && rawDesc !== existing.description.trim() ? rawDesc : undefined
    if (body === existing.body.trim() && !description) return []
    seenSkills.add(id)
    return [{ id, ...(description ? { description } : {}), body }]
  }).slice(0, 10)
  // Tool changes, only among the tools it was shown.
  const toolChanges = (key: string, allowed: string[]) => {
    const seen = new Set<string>()
    return (Array.isArray(parsed[key]) ? parsed[key] as unknown[] : []).flatMap((raw) => {
      const t = (raw ?? {}) as Record<string, unknown>
      const name = str(t.name, 128)
      if (!name || !allowed.includes(name) || seen.has(name)) return []
      seen.add(name)
      return [{ name, why: str(t.why, 400) }]
    }).slice(0, 10)
  }
  const addTools = input.available ? toolChanges('add_tools', input.available.map((t) => t.name)) : []
  const removeTools = input.available ? toolChanges('remove_tools', input.removable ?? []) : []
  const modelOpen = (Array.isArray(parsed.open) ? parsed.open : []).map((o) => str(o, 300)).filter(Boolean)
  return {
    summary: str(parsed.summary, 600),
    changes: (Array.isArray(parsed.changes) ? parsed.changes : []).flatMap((raw) => {
      const c = (raw ?? {}) as Record<string, unknown>
      const what = str(c.what, 300)
      return what ? [{ what, why: str(c.why, 400) }] : []
    }).slice(0, 10),
    instructions,
    skillEdits,
    addTools,
    removeTools,
    open: [...skippedNotes, ...modelOpen].slice(0, 5),
    basedOn: learn.length + keep.length,
    learnedFrom: learn.map((i) => i.runId),
    keptFrom: keep.map((i) => i.runId),
  }
}
