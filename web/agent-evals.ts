// A workflow's evidence: what shows it works, shown on its Evaluation tab
// (web/agents-config-page.ts):
//
//   - Live scores, from its runs (core/workflow-runs.ts): how many ended
//     and failed, the approvals people gave or refused while they ran, and
//     the feedback an app or person reported afterwards
//     (POST /agents/:name/runs/:id/feedback): the text actually used,
//     compared with the result (none, light or heavy edits), and a verdict.
//   - Eval cases: real runs' inputs, kept beside its skill
//     (agents/<name>/skills/<id>/evals.json), each replayed with the tool
//     replies its run got.
//   - Eval results: each time the cases are run, as a test run (tools its
//     rules don't allow aren't run, nobody is asked anything), a judge
//     model (not the workflow's own: models favour their own writing)
//     reads each result. A draft's is compared with the published
//     version's, one call a case: better, the same, worse or mixed, and
//     what each misses of its own instructions; the published version's
//     alone is checked against its instructions. The latest 10 rounds are kept.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import type { ModelCall } from '#core/run-agent.js'
import { FEEDBACK_SOURCES, type FeedbackSource, type RunFeedback, type AgentRun } from '#core/agent-runs.js'
import { checkOutput, type JsonSchema } from '#core/utils/output-schema.js'
import { lineDiff } from './agent-audit.js'
import { writeJsonAtomic } from './atomic-json.js'

const editWords = (text: string) => new Set(text.toLowerCase().replace(/[^a-z0-9$ ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2))

/** none (same words), light (mostly the same: names, tone) or heavy (a
 * different reply), by how many words the two share. */
export function editAmount(before: string, after: string): 'none' | 'light' | 'heavy' {
  const a = editWords(before)
  const b = editWords(after)
  if (!a.size && !b.size) return 'none'
  let shared = 0
  for (const w of a) if (b.has(w)) shared++
  const similarity = shared / (a.size + b.size - shared)
  return similarity >= 0.95 ? 'none' : similarity >= 0.55 ? 'light' : 'heavy'
}

export class EvidenceError extends Error {}

// ---------- live scores ----------

export interface AgentScores {
  /** Runs counted (the latest 100 of this workflow). */
  runs: number
  done: number
  failed: number
  approvals: { approved: number; refused: number }
  feedback: { count: number; good: number; bad: number; edits: { none: number; light: number; heavy: number } }
}

export function agentScores(runs: AgentRun[]): AgentScores {
  const recent = runs.slice(0, 100)
  const scores: AgentScores = {
    runs: recent.length,
    done: 0,
    failed: 0,
    approvals: { approved: 0, refused: 0 },
    feedback: { count: 0, good: 0, bad: 0, edits: { none: 0, light: 0, heavy: 0 } },
  }
  for (const run of recent) {
    if (run.status === 'done') scores.done++
    if (run.status === 'error') scores.failed++
    for (const d of run.decisions ?? []) {
      if (d.approved) scores.approvals.approved++
      else scores.approvals.refused++
    }
    const f = run.feedback
    if (!f) continue
    scores.feedback.count++
    if (f.verdict === 'good') scores.feedback.good++
    if (f.verdict === 'bad') scores.feedback.bad++
    if (f.edit) scores.feedback.edits[f.edit]++
  }
  return scores
}

/** Feedback on a finished run, from an app or a person: `final`, the text
 * actually used (an edited draft, say), and/or `verdict` good or bad,
 * and a short `note`; `source`, where it came from, and `by`, who gave
 * it, when the caller says (see FeedbackSource). */
export function runFeedbackFrom(run: AgentRun, body: Record<string, unknown>, given: { source?: FeedbackSource; by?: string } = {}): RunFeedback {
  if (run.status !== 'done') throw new EvidenceError('Only a run that finished with a result can get feedback.')
  const verdict = body.verdict === 'good' || body.verdict === 'bad' ? body.verdict : undefined
  if (body.verdict !== undefined && body.verdict !== null && !verdict) throw new EvidenceError('verdict must be "good" or "bad".')
  const final = typeof body.final === 'string' ? body.final.slice(0, 50000) : undefined
  const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 1000) : undefined
  if (!verdict && final === undefined) throw new EvidenceError('Send final (the text actually used) or verdict ("good" or "bad").')
  const edit = final !== undefined ? editAmount(run.result ?? '', final) : undefined
  // "Remember this for next time" (a form sends "on"): there must be
  // something to remember, a note or a changed result.
  const remember = body.remember === true || body.remember === 'on' || body.remember === 'true'
  if (remember && !note && (!edit || edit === 'none')) throw new EvidenceError('Say what to always follow: add a note, or change the result to what it should have been.')
  return {
    ...(verdict ? { verdict } : {}),
    ...(final !== undefined ? { final, edit: edit! } : {}),
    ...(note ? { note } : {}),
    ...(remember ? { remember: true } : {}),
    ...(given.source ? { source: given.source } : {}),
    ...(given.by ? { by: given.by.slice(0, 120) } : {}),
    at: new Date().toISOString(),
  }
}

/** A source an app names for its feedback, or undefined for none or one
 * not known. */
export function feedbackSourceOf(value: unknown): FeedbackSource | undefined {
  return typeof value === 'string' && (FEEDBACK_SOURCES as string[]).includes(value) ? (value as FeedbackSource) : undefined
}

// ---------- eval cases ----------

export interface EvalCase {
  id: string
  params: Record<string, string>
  /** The run it was saved from. */
  fromRun?: string
  /** Added by Self-Improve (the runs behind a suggestion), not saved by a
   * person: the only cases rotated out to make room (rotatableAgentCases). */
  auto?: boolean
  createdAt: string
  /** Last time a manual case's params changed (invalidates older results & baseline). */
  updatedAt?: string
  /** An answer a person marked good on the Evaluate tab, and the version
   * that gave it (`draft`: the suggested change did). */
  approved?: { at: string; output: string; version?: number; draft?: boolean }
}

const PROCESS_BOOT_ID = randomUUID()
const EVAL_RUNNING_TTL_MS = 60 * 60 * 1000

function paramsFingerprint(params: Record<string, string> | undefined): string {
  return JSON.stringify(Object.entries(params ?? {}).sort(([a], [b]) => a.localeCompare(b)))
}

function isRunningActive(running: EvalRunning | undefined): boolean {
  if (!running) return false
  if (running.bootId && running.bootId !== PROCESS_BOOT_ID) return false
  const started = Date.parse(running.startedAt)
  if (!Number.isFinite(started) || Date.now() - started >= EVAL_RUNNING_TTL_MS) return false
  return true
}

function caseResultMatchesCase(r: EvalCaseResult, roundAt: string, c: EvalCase): boolean {
  if (r.paramsHash !== undefined) return r.paramsHash === paramsFingerprint(c.params)
  if (c.updatedAt) return roundAt >= c.updatedAt
  return true
}

export interface StandIn {
  tool: string
  input: Record<string, unknown>
  replayed: boolean
}

/** A tool call a run made and what it got back, for the judge. */
export interface SeenCall { tool: string; input: Record<string, unknown>; output: string }

// Enough for a whole web page as a scrape returns it (a front page of 30
// stories is about 15,000 characters once its table padding is squeezed).
const SEEN_PER_CALL = 30000
const SEEN_TOTAL = 60000
/** Tool calls' replies, trimmed to what a judge can read: runs of spaces
 * (a markdown table's padding) squeezed, each to SEEN_PER_CALL
 * characters, all to SEEN_TOTAL. One that's cut ends "[…cut]". */
export function trimSeen(seen: SeenCall[] | undefined): SeenCall[] {
  let left = SEEN_TOTAL
  return (seen ?? []).flatMap((c) => {
    if (left <= 0) return []
    const full = c.output.endsWith('\n[…cut]') ? c.output : c.output.replace(/[ \t]{2,}/g, ' ')
    const output = full.slice(0, Math.min(SEEN_PER_CALL, left))
    left -= output.length
    return [{ tool: c.tool, input: c.input, output: output + (output.length < full.length ? '\n[…cut]' : '') }]
  })
}

export interface EvalCaseResult {
  caseId: string
  result?: string
  error?: string
  /** The tools the test run called. */
  tools?: string[]
  /** The calls a test run doesn't make (they'd change something, or
   * need approval): each with whether it got its reply from the case's
   * own run, or a note to assume it worked. */
  standIns?: StandIn[]
  /** What its tool calls returned, trimmed: what the judge checks claims
   * about its sources against, and what judging it again reuses. */
  seen?: SeenCall[]
  /** True when the untrimmed run called at least one live (non-replayed,
   * non-stand-in) tool that may return changing live data. Recorded before
   * `trimSeen` so very long tool replies never hide a later live call. */
  usedLiveData?: boolean
  /** The judge's answer for this case. */
  judgment?: CaseJudgment
  /** A draft round: the published version's run of this case. */
  published?: Pick<EvalCaseResult, 'result' | 'error' | 'tools' | 'standIns' | 'seen' | 'usedLiveData'>
  /** Fingerprint of the case's params when this result was produced. */
  paramsHash?: string
}

export interface EvalRound {
  at: string
  /** `compare`: a draft's results against the published version's, case
   * by case; `instructions`: the published version's results against its
   * instructions. */
  mode: 'compare' | 'instructions'
  /** The published workflow version it tested, or that a draft was
   * compared with (core/audit-store.ts), when kept. */
  workflowVersion?: number
  /** Set on a round that tested the draft, not a published version: when
   * that draft was saved, so a later edit shows the round is out of date. */
  draft?: { savedAt: string }
  /** A published version's round taken from its test as a draft: the
   * draft published as it was tested (adoptAgentDraftEvaluation). */
  fromDraft?: { savedAt: string }
  /** The workflow's model and the judge's, as "provider model". */
  model: string
  /** On a compare round, the published baseline's model ("provider model"). */
  publishedModel?: string
  /** Fingerprint of Space context (About, rules, app boundaries) + pinned
   * memory active when this round ran; skips stale baseline reuse when either changes. */
  contextHash?: string
  judge: string
  cases: EvalCaseResult[]
}

/** Where a running round is, step by step: each case is run, the
 * published version's too on a draft round when it has no result to
 * reuse, then judged. */
export interface EvalRunning {
  startedAt: string
  /** Process boot id that started this round (clears orphans after a restart). */
  bootId?: string
  done: number
  total: number
  draft?: boolean
  /** The case now going (its index), and what's happening to it. */
  current?: number
  stage?: 'run' | 'run-published' | 'judge'
  /** The cases done so far: the draft's verdict, or how many things its
   * instructions ask that it missed. */
  finished?: { verdict?: CaseJudgment['verdict']; misses: number; error?: boolean; judgeError?: boolean }[]
}

export interface AgentEvals {
  cases: EvalCase[]
  rounds: EvalRound[]
  /** Set while a round is running; `draft` when it's testing the draft. */
  running?: EvalRunning
  /** The model that judges its evaluations; when not set, pickAgentJudge's. */
  judge?: { provider: string; model: string }
}

export const MAX_CASES = 30
const MAX_ROUNDS = 10

function isPromptBackedMain(agentDir: string, workflowId: string): boolean {
  return workflowId === 'main' && existsSync(join(agentDir, 'index.ts'))
}

function evalsFile(agentDir: string, workflowId: string): string {
  if (isPromptBackedMain(agentDir, workflowId)) return join(agentDir, 'evals.json')
  return join(agentDir, 'skills', workflowId, 'evals.json')
}

export function readAgentEvals(agentDir: string, workflowId: string): AgentEvals {
  try {
    let file = evalsFile(agentDir, workflowId)
    if (!existsSync(file) && isPromptBackedMain(agentDir, workflowId)) {
      const legacy = join(agentDir, 'skills', workflowId, 'evals.json')
      if (existsSync(legacy)) file = legacy
    }
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<AgentEvals>
    // Cases as they are now (an older one's expected result is left behind),
    // and rounds judged against the instructions (older ones checked
    // success criteria, which are gone).
    const cases = (Array.isArray(raw.cases) ? raw.cases : []).map(({ id, params, fromRun, auto, createdAt, updatedAt, approved }) => ({
      id,
      params: params ?? {},
      ...(fromRun ? { fromRun } : {}),
      ...(auto ? { auto: true } : {}),
      createdAt,
      ...(updatedAt ? { updatedAt } : {}),
      ...(approved && typeof approved.output === 'string' ? { approved } : {}),
    }))
    const rounds = (Array.isArray(raw.rounds) ? raw.rounds : []).filter((r) => r && (r.mode === 'compare' || r.mode === 'instructions'))
    const judge = raw.judge && typeof raw.judge.provider === 'string' && typeof raw.judge.model === 'string' ? { judge: { provider: raw.judge.provider, model: raw.judge.model } } : {}
    return { cases, rounds, ...(isRunningActive(raw.running) ? { running: raw.running } : {}), ...judge }
  } catch {
    return { cases: [], rounds: [] }
  }
}

function writeEvals(agentDir: string, workflowId: string, evals: AgentEvals): void {
  const file = evalsFile(agentDir, workflowId)
  if (!existsSync(dirname(file))) throw new EvidenceError(`No workflow ${workflowId}.`)
  // A passing evaluation is always needed to publish: an older file's
  // { requirePass: false } is dropped.
  const { requirePass: _old, ...rest } = evals as AgentEvals & { requirePass?: boolean }
  writeJsonAtomic(file, rest)
}

/** Cases Self-Improve added that can make room for new ones: each passed
 * in every evaluation it was part of (better or the same as the published
 * version, or doing all its instructions ask; its run finishing), in at
 * least ROTATE_AFTER_ROUNDS of them. Oldest first. A case a person saved
 * is never one. */
export const ROTATE_AFTER_ROUNDS = 2
export function rotatableAgentCases(evals: AgentEvals): string[] {
  const passed = (c: EvalCaseResult, mode: EvalRound['mode']) => !c.error && !c.judgment?.judgeError && (mode === 'compare' ? c.judgment?.verdict === 'better' || c.judgment?.verdict === 'same' : Boolean(c.judgment) && !c.judgment!.misses.length)
  return evals.cases
    .filter((c) => c.auto)
    .filter((c) => {
      const seen = evals.rounds.flatMap((r) => r.cases.filter((x) => x.caseId === c.id).map((x) => passed(x, r.mode)))
      return seen.length >= ROTATE_AFTER_ROUNDS && seen.every(Boolean)
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((c) => c.id)
}

/** Adds a case: a past run (its inputs, and the tool replies it got, to
 * replay), or just `params`. `auto`: Self-Improve adds it; when the
 * workflow has MAX_CASES, the oldest rotatable one makes room, else it
 * isn't added. */
export function addAgentEvalCase(agentDir: string, workflowId: string, input: { run?: AgentRun; params?: Record<string, string>; auto?: boolean }): EvalCase {
  let evals = readAgentEvals(agentDir, workflowId)
  if (evals.cases.length >= MAX_CASES) {
    const out = input.auto ? rotatableAgentCases(evals)[0] : undefined
    if (!out) throw new EvidenceError(`An agent keeps up to ${MAX_CASES} tests; remove one first.`)
    evals = { ...evals, cases: evals.cases.filter((c) => c.id !== out) }
  }
  const params = input.run?.params ?? input.params ?? {}
  // A past run is a case even with no inputs: it ran with none.
  if (!input.run && !Object.keys(params).length) throw new EvidenceError('A test needs a run to come from, or its inputs.')
  if (input.run && evals.cases.some((c) => c.fromRun === input.run!.run_id)) throw new EvidenceError('That run is already one of its tests.')
  const c: EvalCase = { id: randomUUID().slice(0, 8), params, ...(input.run ? { fromRun: input.run.run_id } : {}), ...(input.auto ? { auto: true } : {}), createdAt: new Date().toISOString() }
  writeEvals(agentDir, workflowId, { ...evals, cases: [...evals.cases, c] })
  return c
}

/** What a case is, from the run it was saved from: when and how that run
 * started, its version, what it ended with, and the tool calls it made
 * with their replies, which a test replays instead of calling the tool. */
export interface EvalCaseDetail {
  runId: string
  at: string
  source: string
  version?: number
  status: string
  result?: string
  error?: string
  calls: { tool: string; input: Record<string, unknown>; reply: string; failed?: boolean }[]
}

export function evalCaseDetail(run: AgentRun, recorded: { tool: string; input: Record<string, unknown>; result: string; failed?: boolean }[]): EvalCaseDetail {
  const version = run.versions?.workflow ?? run.versions?.brief
  const trim = (text: string, max: number): string => (text.length > max ? text.slice(0, max) + '…' : text)
  return {
    runId: run.run_id,
    at: run.started_at,
    source: run.source,
    ...(version ? { version } : {}),
    status: run.status,
    ...(run.result ? { result: trim(run.result, 6000) } : {}),
    ...(run.error ? { error: run.error } : {}),
    calls: recorded.slice(0, 50).map((c) => ({ tool: c.tool, input: c.input, reply: trim(c.result, 30000), ...(c.failed ? { failed: true } : {}) })),
  }
}

export function removeAgentEvalCase(agentDir: string, workflowId: string, caseId: string): void {
  const evals = readAgentEvals(agentDir, workflowId)
  writeEvals(agentDir, workflowId, { ...evals, cases: evals.cases.filter((c) => c.id !== caseId) })
}

/** Updates a manual eval case's input parameters in place and invalidates older
 * cached results / baseline reuse whenever the inputs actually changed. */
export function updateAgentEvalCase(agentDir: string, workflowId: string, caseId: string, params: Record<string, string>): EvalCase {
  const evals = readAgentEvals(agentDir, workflowId)
  const idx = evals.cases.findIndex((c) => c.id === caseId)
  if (idx < 0) throw new EvidenceError('No such test.')
  const existing = evals.cases[idx]!
  if (!existing.fromRun && !Object.keys(params).length) throw new EvidenceError('A test needs at least one input.')
  const changed = paramsFingerprint(params) !== paramsFingerprint(existing.params)
  const maxRoundMs = evals.rounds.reduce((max, r) => Math.max(max, Date.parse(r.at) || 0), 0)
  const updatedAt = changed ? new Date(Math.max(Date.now(), maxRoundMs + 1)).toISOString() : existing.updatedAt
  const { approved, ...rest } = existing
  const updated: EvalCase = { ...rest, params, ...(updatedAt ? { updatedAt } : {}), ...(approved && !changed ? { approved } : {}) }
  const cases = evals.cases.slice()
  cases[idx] = updated
  writeEvals(agentDir, workflowId, { ...evals, cases })
  return updated
}

/** Keeps the answer a person marked good on a case, or (null) forgets it. */
export function approveAgentEvalCase(agentDir: string, workflowId: string, caseId: string, approved: NonNullable<EvalCase['approved']> | null): void {
  const evals = readAgentEvals(agentDir, workflowId)
  if (!evals.cases.some((c) => c.id === caseId)) return
  writeEvals(agentDir, workflowId, {
    ...evals,
    cases: evals.cases.map((c) => {
      if (c.id !== caseId) return c
      const { approved: _was, ...rest } = c
      return { ...rest, ...(approved ? { approved: { ...approved, output: approved.output.slice(0, 20_000) } } : {}) }
    }),
  })
}

// ---------- judging a result ----------

/** Something a result's instructions ask that it doesn't do. */
export interface InstructionMiss { rule: string; why: string }

/** The judge's answer for one case. On a draft round, `verdict` is how
 * the draft's result compares with the published one's, `better` and
 * `worse` say on what, and `misses` / `publishedMisses` are what each
 * result's own instructions ask that it doesn't do. On a round of the
 * published version alone, `misses` are its result's. */
export type ChangeResult = 'worked' | 'partly' | 'didnt' | 'untested'

export interface CaseJudgment {
  verdict?: 'better' | 'same' | 'worse' | 'mixed'
  summary: string
  /** Whether the draft's result does what its change asks (the lines
   * added or changed): worked, partly, didn't, or this case doesn't test
   * it; with why. Only for a draft that changes what's written. */
  change?: { result: ChangeResult; why: string }
  better?: string[]
  worse?: string[]
  /** How the two results differ that neither version's workflow decides
   * (a topic picked, wording, structure): it varies run to run, and
   * counts neither way. */
  variation?: string[]
  /** Shared rules the draft's result broke because of what it chose this
   * run (its topic or example), not because of the change: the published
   * version could as well. A problem with the workflow, not counted
   * against the draft. */
  chanceBreaks?: string[]
  misses: InstructionMiss[]
  publishedMisses?: InstructionMiss[]
  /** The judge gave no usable answer: nothing is known of this case. */
  judgeError?: boolean
}

const JUDGING_RULES = `- Judge substance, not wording: the same facts and decisions in other words are the same.
- A test run doesn't execute calls that change something or need approval. Calls the agent actually attempted appear in <tool_results>, either with their reply (marked "tried, replayed" when replayed from a past run) or marked "tried, not sent" when skipped in a test run: an action counts ONLY if the agent really tried the call (merely saying in prose that it would make the call does not count). Whether the result was delivered or sent isn't judged: the run's final reply and its tried tool calls are its result.
- Check claims about where the content came from against what the tool calls returned, plus any <space_context> and <memory> shown to the agent. A reply ending "[…cut]" was shortened for you: don't count something as missing because it isn't in what you can see.
- When <good_example> is given, treat it as an example of the quality and tone a person liked — NOT an exact match, because live data and phrasing change. Current instructions, skills, and the draft's <change> always take priority over <good_example>; never penalize a result for differing from <good_example> where the instructions or <change> ask for something different.`

export const COMPARE_PROMPT = `You compare two results of an AI agent on the same inputs and the same tool replies: one made with the published version, one with a draft that changes it. An agent version has its system instructions, its on-demand job-specific skills (<skills>, when present, loaded via the Skill tool when needed), its shared space context and rules (<space_context>, when present), its pinned working memory (<memory>, when present), its inputs, its result format, its output schema and the model it runs on; you're told which of those the draft changes, and in <change>, exactly which lines it adds and removes. The agent may choose things freely each run (a topic, an example, the wording): two results can differ there by chance, with no version better.

Answer three things, in this order:
1. The change: does the draft's result do what the lines it adds ask (and stop doing what the lines it removes asked)? "worked", "partly", "didnt", or "untested" when this case gives it nothing to do. Judge only those lines here.
2. Regressions ("worse"): what the draft's result does less well on what both versions ask alike: a rule they share, accuracy, things left out. Check each result against those shared rules on its own, so a different topic or example doesn't count: only a shared rule the draft's result breaks and the published one keeps. Things the change asks for go in 1, never here. Then ask of each: did the change plausibly cause it (what the change asks for leads to it, or the draft's instructions now allow it)? If it came instead with what this run happened to choose (its topic or example made the rule easy to break, and the published workflow would break it just as well on that choice), put it in "chance_breaks", not "worse". "better" is the reverse: a shared rule the draft's result keeps and the published one breaks, beyond the change; leave out what only came with a different choice.
3. Variation: how the two results differ that neither workflow decides (a different topic, scenario, example, structure or wording). List it briefly; it counts neither way.

The verdict follows from 1 and "worse"/"better" only (never "chance_breaks"): "better" when the change worked (or partly) and nothing regressed; "worse" when the change didn't work, or something regressed and the change didn't help; "mixed" when the change worked but something regressed; "same" when the change is untested here and nothing regressed. With no <change> (only the model, the inputs or the schema differ), judge which result does what the workflow asks better, by 2, and set "change" to "untested".
Also list what each result's own workflow asks that it doesn't do.
${JUDGING_RULES}
- Don't let which result is shown first, or which is longer, sway you.

Reply with JSON only: {"change": {"result": "worked" | "partly" | "didnt" | "untested", "why": "<one sentence>"}, "verdict": "better" | "same" | "worse" | "mixed", "summary": "<one sentence, the change first>", "better": ["<a shared rule the draft keeps and the published breaks>"], "worse": ["<a shared rule the draft breaks and the published keeps>"], "variation": ["<a difference neither workflow decides>"], "chance_breaks": ["<a shared rule the draft's result broke because of what it chose this run, and how>"], "draft_misses": [{"rule": "<what the draft's workflow asks, in a few words>", "why": "<one sentence>"}], "published_misses": [<the same, for the published result against its own workflow>]}`

export const INSTRUCTIONS_PROMPT = `You check one result of an AI agent against its configuration: does it do what its instructions, any relevant on-demand <skills>, <space_context>, <memory> (when present), inputs and result format ask?

${JUDGING_RULES}

Reply with JSON only: {"summary": "<one sentence>", "misses": [{"rule": "<what the workflow asks, in a few words>", "why": "<one sentence>"}]}; "misses" is empty when it does all it asks.`

/** What the judge reads of an agent version: what shapes a run's result. */
export interface JudgedAgent {
  instructions: string
  /** On-demand job-specific skills (id -> description & body), when present. */
  skills?: Record<string, { description: string; body: string }>
  /** Space profile, shared rules, and app boundaries injected into runs. */
  spaceContext?: string
  /** Pinned Agent & Space memory injected into runs. */
  memory?: string
  parameters?: Record<string, { description?: string; required?: boolean }>
  output?: string
  outputSchema?: JsonSchema
  /** The model it runs on, as "provider model". */
  model?: string
  /** Tool names offered to runs, or undefined when every agent tool is offered. */
  allowedTools?: string[]
}

type Judged = { workflow: JudgedAgent; run: CaseRun | { error: string } }

const JUDGE_PROMPT_MAX = 40_000
const JUDGE_SKILLS_TOTAL_MAX = 48_000
const JUDGE_SKILL_BODY_MAX = 24_000
const JUDGE_CONTEXT_MAX = 12_000
const APPROVED_EXAMPLE_MAX = 8_000
const REWRITE_OUTPUT_MAX = 60_000

function skillsBlockWithMeta(skills: JudgedAgent['skills']): { text: string; truncated: Set<string> } {
  const entries = Object.entries(skills ?? {}).sort(([a], [b]) => a.localeCompare(b))
  const truncated = new Set<string>()
  if (!entries.length) return { text: '', truncated }
  let budget = JUDGE_SKILLS_TOTAL_MAX
  const chunks: string[] = []
  for (const [id, sk] of entries) {
    if (budget <= 200) {
      truncated.add(id)
      continue
    }
    const desc = (sk.description ?? '').replace(/"/g, "'").replace(/\s+/g, ' ').trim()
    const maxBody = Math.min(JUDGE_SKILL_BODY_MAX, budget - desc.length - 80)
    const cut = sk.body.length > maxBody
    if (cut) truncated.add(id)
    const body = cut ? `${sk.body.slice(0, maxBody)}\n[…cut]` : sk.body
    const chunk = `<skill id="${id}" description="${desc}"${cut ? ' truncated="yes"' : ''}>\n${body}\n</skill>`
    chunks.push(chunk)
    budget -= chunk.length
  }
  return { text: chunks.length ? `<skills>\n${chunks.join('\n\n')}\n</skills>\n` : '', truncated }
}

/** A workflow version as the judge reads it, its inputs filled in with the case's. */
function workflowForJudgeWithMeta(tag: string, w: JudgedAgent, params: Record<string, string>): { text: string; promptTruncated: boolean; truncatedSkills: Set<string> } {
  const inputs = Object.entries(w.parameters ?? {}).map(([name, spec]) => `- ${name}${spec.required ? ' (required)' : ''}${spec.description ? `: ${spec.description}` : ''}`).join('\n')
  const tools = w.allowedTools ? (w.allowedTools.length ? [...w.allowedTools].sort().join(', ') : 'only those named in instructions') : 'every agent tool'
  const filled = withInputs(w.instructions, params)
  const promptTruncated = filled.length > JUDGE_PROMPT_MAX
  const shownInstr = promptTruncated ? `${filled.slice(0, JUDGE_PROMPT_MAX)}\n[…cut]` : filled
  const skillsMeta = skillsBlockWithMeta(w.skills)
  const spaceBlock = w.spaceContext?.trim()
    ? `<space_context>\n${w.spaceContext.trim().slice(0, JUDGE_CONTEXT_MAX)}${w.spaceContext.trim().length > JUDGE_CONTEXT_MAX ? '\n[…cut]' : ''}\n</space_context>\n`
    : ''
  const memoryBlock = w.memory?.trim()
    ? `<memory>\n${w.memory.trim().slice(0, JUDGE_CONTEXT_MAX)}${w.memory.trim().length > JUDGE_CONTEXT_MAX ? '\n[…cut]' : ''}\n</memory>\n`
    : ''
  const text = `<${tag}>\n<instructions${promptTruncated ? ' truncated="yes"' : ''}>\n${shownInstr}\n</instructions>\n` +
    skillsMeta.text +
    spaceBlock +
    memoryBlock +
    `<inputs>\n${inputs || 'none'}\n</inputs>\n` +
    `<result_format>\n${w.output?.trim() || 'none'}\n</result_format>\n` +
    `<output_schema>\n${w.outputSchema ? JSON.stringify(w.outputSchema) : 'none'}\n</output_schema>\n` +
    `<model>${w.model || 'the agent’s'}</model>\n` +
    `<tools>${tools}</tools>\n</${tag}>\n\n`
  return { text, promptTruncated, truncatedSkills: skillsMeta.truncated }
}

function workflowForJudge(tag: string, w: JudgedAgent, params: Record<string, string>): string {
  return workflowForJudgeWithMeta(tag, w, params).text
}

const skillCompareText = (sk: { description: string; body: string } | undefined): string =>
  sk ? `${sk.description.trim() ? `Description: ${sk.description.trim()}\n` : ''}${sk.body.trim()}` : ''

/** The parts of an agent a draft changes, of those that shape a run's result. */
/** The lines the draft adds to and removes from what's written (its
 * instructions, skills and result format), for the judge: what the change is,
 * exactly. Empty when none change. */
export function changeBlock(before: JudgedAgent, after: JudgedAgent): string {
  const skillIds = [...new Set([...Object.keys(before.skills ?? {}), ...Object.keys(after.skills ?? {})])].sort()
  const pairs: [string, string, string][] = [
    ['instructions', before.instructions, after.instructions],
    ...skillIds.map((id): [string, string, string] => [`skill "${id}"`, skillCompareText(before.skills?.[id]), skillCompareText(after.skills?.[id])]),
    ['result format', before.output ?? '', after.output ?? ''],
  ]
  const parts = pairs.flatMap(([name, a, b]) => {
    if (a.trim() === b.trim()) return []
    const { added, removed } = lineDiff(a.trim(), b.trim())
    if (!added.length && !removed.length) return []
    return [`In its ${name}:\n${added.slice(0, 40).map((l) => `+ ${l}`).join('\n')}${added.length && removed.length ? '\n' : ''}${removed.slice(0, 40).map((l) => `- ${l}`).join('\n')}`]
  })
  return parts.length ? `<change>\n${parts.join('\n\n')}\n</change>\n\n` : ''
}

function changeOf(value: unknown): CaseJudgment['change'] | undefined {
  const c = (value ?? {}) as Record<string, unknown>
  const result = (['worked', 'partly', 'didnt', 'untested'] as const).find((r) => r === c.result)
  return result ? { result, why: typeof c.why === 'string' ? c.why.slice(0, 300) : '' } : undefined
}

export function agentChanges(before: JudgedAgent, after: JudgedAgent): string[] {
  const parts: [string, (w: JudgedAgent) => unknown][] = [
    ['instructions', (w) => w.instructions.trim()],
    ['inputs', (w) => w.parameters ?? {}],
    ['result format', (w) => w.output?.trim() ?? ''],
    ['output schema', (w) => w.outputSchema ?? null],
    ['model', (w) => w.model ?? ''],
    ['tools', (w) => (w.allowedTools ? [...w.allowedTools].sort() : null)],
  ]
  const changed = parts.filter(([, of]) => !sameJson(of(before), of(after))).map(([name]) => name)
  const skillIds = [...new Set([...Object.keys(before.skills ?? {}), ...Object.keys(after.skills ?? {})])].sort()
  for (const id of skillIds) {
    if (skillCompareText(before.skills?.[id]) !== skillCompareText(after.skills?.[id])) changed.push(`skill:${id}`)
  }
  return changed
}
const sameJson = (a: unknown, b: unknown): boolean => {
  const norm = (v: unknown): unknown => (Array.isArray(v) ? v.map(norm) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([x], [y]) => x.localeCompare(y)).map(([k, x]) => [k, norm(x)])) : v)
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b))
}

function standInKind(call: SeenCall, standIns: StandIn[] | undefined, consumed: Set<number>): 'not-sent' | 'replayed' | undefined {
  if (standIns?.length) {
    const sig = JSON.stringify(call.input ?? {})
    const idx = standIns.findIndex(
      (s, i) => !consumed.has(i) && s.tool === call.tool && JSON.stringify(s.input ?? {}) === sig,
    )
    if (idx >= 0) {
      consumed.add(idx)
      return standIns[idx]!.replayed ? 'replayed' : 'not-sent'
    }
  }
  if (/^not (?:run|asked): this is a test run\b/i.test(call.output)) return 'not-sent'
  return undefined
}

/** A run as the judge reads it: what its tools returned (marking attempted
 * stand-in calls "tried, not sent" and past-run replays "tried, replayed"),
 * then its result. */
function runForJudge(label: string, run: CaseRun | { error: string }): string {
  if ('error' in run) return `${label}: the run failed: ${run.error.slice(0, 500)}\n\n`
  const seen = trimSeen(run.seen)
  const consumed = new Set<number>()
  const renderedSeen = seen.map((c) => {
    const kind = standInKind(c, run.standIns, consumed)
    const tag = kind === 'not-sent' ? ' — tried, not sent' : kind === 'replayed' ? ' — tried, replayed' : ''
    return `[${c.tool} ${JSON.stringify(c.input)}${tag}]\n${c.output}`
  })
  const extraTried = (run.standIns ?? [])
    .filter((_s, i) => !consumed.has(i))
    .map((s) => `[${s.tool} ${JSON.stringify(s.input)} — ${s.replayed ? 'tried, replayed' : 'tried, not sent'}]`)
  const toolBlocks = [...renderedSeen, ...extraTried]
  return `${label}, tools called: ${run.tools.length ? [...new Set(run.tools)].join(', ') : 'none'}\n` +
    (toolBlocks.length ? `What its tool calls returned:\n<tool_results>\n${toolBlocks.join('\n\n')}\n</tool_results>\n` : '') +
    `<result>\n${run.result.slice(0, 12000)}\n</result>\n\n`
}

function approvedExampleBlock(output: string | undefined): string {
  const clean = output?.trim()
  if (!clean) return ''
  const cut = clean.length > APPROVED_EXAMPLE_MAX
  const body = cut ? `${clean.slice(0, APPROVED_EXAMPLE_MAX)}\n[…cut]` : clean
  return `An example answer a person marked Good on this test (for general quality and tone — NOT an exact match, because live data changes; current instructions, skills, and <change> always take priority over this example):\n<good_example>\n${body}\n</good_example>\n\n`
}

/** A result that doesn't match its output schema misses that, checked in code. */
function schemaMiss(judged: Judged): InstructionMiss[] {
  if (!judged.workflow.outputSchema || 'error' in judged.run) return []
  const check = checkOutput(judged.workflow.outputSchema, judged.run.result)
  return check.ok ? [] : [{ rule: 'Matches the output schema', why: check.errors.join('; ').slice(0, 500) || 'It doesn’t match.' }]
}

async function askJudge(judge: ModelCall, system: string, content: string): Promise<Record<string, unknown>> {
  const response = await judge([{ role: 'user', content }], system, [])
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('')
  const parsed = JSON.parse(/\{[\s\S]*\}/.exec(text)?.[0] ?? '') as unknown
  if (!parsed || typeof parsed !== 'object') throw new Error('The judge did not answer.')
  return parsed as Record<string, unknown>
}

const textsOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && Boolean(x.trim())).map((x) => x.slice(0, 300)).slice(0, 8) : [])
const missesOf = (v: unknown): InstructionMiss[] =>
  (Array.isArray(v) ? v : []).flatMap((x) => {
    const m = (x ?? {}) as Record<string, unknown>
    return typeof m.rule === 'string' && m.rule.trim() ? [{ rule: m.rule.slice(0, 200), why: typeof m.why === 'string' ? m.why.slice(0, 400) : '' }] : []
  }).slice(0, 8)
const inputsLine = (params: Record<string, string>): string => `The case's inputs: ${Object.keys(params).length ? JSON.stringify(params) : 'none'}\n\n`

/** One case of a draft round: the draft's result against the published
 * one's, in one judge call. A run that failed is worse than one that
 * didn't, without asking. */
export async function compareAgentCase(judge: ModelCall, input: { params: Record<string, string>; before: Judged; after: Judged; approvedOutput?: string }): Promise<CaseJudgment> {
  const { before, after } = input
  if ('error' in after.run || 'error' in before.run) {
    const ok = 'error' in after.run ? before : after
    const one = 'error' in ok.run ? undefined : await judgeAgentAgainstInstructions(judge, { params: input.params, ...ok, ...(input.approvedOutput ? { approvedOutput: input.approvedOutput } : {}) })
    if ('error' in after.run && 'error' in before.run) {
      return {
        summary: `Both runs failed (draft: ${after.run.error.slice(0, 140)}; published: ${before.run.error.slice(0, 140)}).`,
        misses: [{ rule: 'Finishes its run', why: after.run.error.slice(0, 300) }],
        publishedMisses: [{ rule: 'Finishes its run', why: before.run.error.slice(0, 300) }],
        judgeError: true,
      }
    }
    if ('error' in after.run) return { verdict: 'worse', summary: `The draft's run failed: ${after.run.error.slice(0, 200)}`, worse: ['Its run failed'], misses: [], publishedMisses: one?.misses ?? [] }
    return { verdict: 'better', summary: `The published version's run failed; the draft's finished.`, better: ['Its run finished'], misses: one?.misses ?? [], publishedMisses: [], ...(one?.judgeError ? { judgeError: true } : {}) }
  }
  const changes = agentChanges(before.workflow, after.workflow)
  const written = changeBlock(before.workflow, after.workflow)
  const content = inputsLine(input.params) +
    approvedExampleBlock(input.approvedOutput) +
    `What the draft changes: ${changes.length ? changes.join(', ') : 'nothing that shapes the result'}\n\n` +
    written +
    `The published workflow:\n${workflowForJudge('published_workflow', before.workflow, input.params)}` +
    `The draft's workflow:\n${workflowForJudge('draft_workflow', after.workflow, input.params)}` +
    runForJudge('The published result', before.run) + runForJudge("The draft's result", after.run)
  try {
    const a = await askJudge(judge, COMPARE_PROMPT, content)
    const verdict = (['better', 'same', 'worse', 'mixed'] as const).find((v) => v === a.verdict)
    if (!verdict) throw new Error('The judge gave no verdict.')
    // Only a draft that changes what's written has a change to check.
    const change = written ? changeOf(a.change) : undefined
    return {
      verdict,
      summary: typeof a.summary === 'string' ? a.summary.slice(0, 400) : '',
      ...(change ? { change } : {}),
      better: textsOf(a.better),
      worse: textsOf(a.worse),
      variation: textsOf(a.variation),
      chanceBreaks: textsOf(a.chance_breaks),
      misses: [...schemaMiss(after), ...missesOf(a.draft_misses)],
      publishedMisses: [...schemaMiss(before), ...missesOf(a.published_misses)],
    }
  } catch (err) {
    return { summary: `Couldn't judge this case: ${err instanceof Error ? err.message : String(err)}`, misses: [], judgeError: true }
  }
}

/** One case of a round of the published version alone: does its result
 * do what its workflow asks? */
export async function judgeAgentAgainstInstructions(judge: ModelCall, input: { params: Record<string, string>; approvedOutput?: string } & Judged): Promise<CaseJudgment> {
  if ('error' in input.run) return { summary: `The run failed: ${input.run.error.slice(0, 200)}`, misses: [{ rule: 'Finishes its run', why: input.run.error.slice(0, 300) }] }
  const content = inputsLine(input.params) + approvedExampleBlock(input.approvedOutput) + `The workflow:\n${workflowForJudge('workflow', input.workflow, input.params)}` + runForJudge('The result', input.run)
  try {
    const a = await askJudge(judge, INSTRUCTIONS_PROMPT, content)
    return { summary: typeof a.summary === 'string' ? a.summary.slice(0, 400) : '', misses: [...schemaMiss(input), ...missesOf(a.misses)] }
  } catch (err) {
    return { summary: `Couldn't judge this case: ${err instanceof Error ? err.message : String(err)}`, misses: [], judgeError: true }
  }
}

// ---------- improving a draft from its evaluation ----------

export const IMPROVE_FROM_EVAL_PROMPT = `You improve the draft of an AI agent from how it did on its eval cases. You get the published agent and the draft (its system instructions, any on-demand job-specific <skills>, inputs, result format, output schema and model), which of those the draft changes, in <change> exactly which lines it adds and removes, and for each case: the draft's result and the published one's, the judge's verdict, whether the change worked, what the draft did better, what it did worse, what it broke only because of what that run chose (its topic or example), and what it misses of its own instructions or skills.

Change the draft's instructions and/or related <skills> as little as it takes to fix what got worse and what it misses, while keeping what the draft does better:
- Route each fix to the right layer when <skills> is present: keep <instructions> general (role, voice, global rules, routing) and put job-specific SOP fixes into the matching existing skill via "skill_edits". Include ONLY skills that actually change, using an existing skill id from <skills>.
- Keep the draft's change (the lines in <change>): what it now asks that the published version didn't is what the person wants. Where the change didn't work or only partly did, make those lines clearer; never undo them.
- A rule broken only because of what a run chose is a gap in the shared rules: tighten that rule where it helps, without making the agent narrower than it is.
- Keep everything else word for word: its structure, its rules, its examples. Edit or add only what the cases show is needed.
- Write each change as a plain instruction the agent can follow, in that prompt's or skill's own style and language, where it belongs.
- Fix the pattern, not the one case: don't write in a case's facts (its stories, names, numbers).
- Don't touch what isn't the instructions' or skills' to fix: a tool that returned nothing, or a result that only differs in wording.

Reply with JSON only:
{"summary": "<one or two sentences: what the evaluation shows needs fixing>",
 "changes": [{"what": "<the change, in a short sentence, naming the skill if a skill changed>", "why": "<the cases behind it, briefly>"}],
 "instructions": "<the draft's whole system instructions, unchanged if only skills needed edits>",
 "skill_edits": [{"id": "<existing skill id from skills>", "description": "<optional updated one-line description>", "body": "<the skill's whole updated body>"}]}
Leave "skill_edits" empty when no skill should change, and always when there's no <skills>.
If nothing in the instructions or skills would help, keep "instructions" exactly as given, leave "skill_edits" empty, and leave "changes" empty.`

/** Changes to a draft's instructions and/or skills, from its evaluation: what got
 * worse or is missed, fixed while what's better is kept. For a person
 * to review and add to the draft; nothing is saved here. */
export async function improveAgentFromEvaluation(model: ModelCall, input: { published: JudgedAgent; draft: JudgedAgent; cases: { params: Record<string, string>; result: EvalCaseResult }[] }): Promise<{ summary: string; changes: { what: string; why: string }[]; instructions: string; skillEdits: { id: string; description?: string; body: string }[]; basedOn: number }> {
  const learn = input.cases.filter((c) => c.result.judgment && (c.result.judgment.verdict === 'worse' || c.result.judgment.verdict === 'mixed' || c.result.judgment.misses.length || c.result.judgment.chanceBreaks?.length || c.result.judgment.change?.result === 'didnt' || c.result.judgment.change?.result === 'partly'))
  if (!learn.length) throw new EvidenceError('The draft does worse on no case and misses nothing: there is nothing to fix from this evaluation.')
  const lines = (title: string, items: string[] | undefined) => (items?.length ? `${title}:\n${items.map((x) => `- ${x}`).join('\n')}\n` : '')
  const block = (c: (typeof learn)[number], n: number) => {
    const j = c.result.judgment!
    const run = (label: string, r: Pick<EvalCaseResult, 'result' | 'error'> | undefined) => (r?.error ? `${label}: the run failed: ${r.error.slice(0, 300)}\n` : `${label}:\n<result>\n${(r?.result ?? '').slice(0, 6000)}\n</result>\n`)
    const change = j.change ? `The change: ${j.change.result === 'didnt' ? "didn't work" : j.change.result === 'untested' ? 'not evaluated by this case' : j.change.result}${j.change.why ? `. ${j.change.why}` : ''}\n` : ''
    return `<case n="${n}">\n${inputsLine(c.params)}Verdict: ${j.verdict ?? 'not judged'}. ${j.summary}\n` + change +
      lines('Better', j.better) + lines('Worse', j.worse) + lines('Broke only because of what this run chose', j.chanceBreaks) + lines('The draft misses', j.misses.map((m) => `${m.rule}: ${m.why}`)) +
      run('The draft\'s result', c.result) + run('The published result', c.result.published) + '</case>'
  }
  const changes = agentChanges(input.published, input.draft)
  const draftRendered = workflowForJudgeWithMeta('draft_workflow', input.draft, {})
  const content = `What the draft changes: ${changes.length ? changes.join(', ') : 'nothing that shapes the result'}\n\n` +
    changeBlock(input.published, input.draft) +
    `The published workflow:\n${workflowForJudge('published_workflow', input.published, {})}` +
    `The draft's workflow:\n${draftRendered.text}` +
    `The cases to learn from:\n${learn.map((c, n) => block(c, n + 1)).join('\n')}`
  let parsed: Record<string, unknown>
  try {
    parsed = await askJudge(model, IMPROVE_FROM_EVAL_PROMPT, content)
  } catch {
    throw new EvidenceError('The model didn’t give usable suggestions this time: try again.')
  }
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  const knownSkills = input.draft.skills ?? {}
  const seenSkills = new Set<string>()
  let blockedTruncated = false
  const skillEdits = (Array.isArray(parsed.skill_edits) ? parsed.skill_edits as unknown[] : []).flatMap((raw) => {
    const s = (raw ?? {}) as Record<string, unknown>
    const id = str(s.id, 128)
    const existing = knownSkills[id]
    if (!id || !existing || seenSkills.has(id)) return []
    const body = str(s.body, REWRITE_OUTPUT_MAX)
    if (!body) return []
    if (draftRendered.truncatedSkills.has(id) || body.includes('[…cut]')) {
      blockedTruncated = true
      return []
    }
    const rawDesc = typeof s.description === 'string' ? s.description.replace(/\s+/g, ' ').trim().slice(0, 300) : ''
    const description = rawDesc && rawDesc !== existing.description.trim() ? rawDesc : undefined
    if (body === existing.body.trim() && !description) return []
    seenSkills.add(id)
    return [{ id, ...(description ? { description } : {}), body }]
  }).slice(0, 10)
  const rawInstructions = str(parsed.instructions, REWRITE_OUTPUT_MAX)
  let nextInstructions = input.draft.instructions
  if (rawInstructions && rawInstructions !== input.draft.instructions.trim()) {
    if (draftRendered.promptTruncated || rawInstructions.includes('[…cut]')) {
      blockedTruncated = true
    } else {
      nextInstructions = rawInstructions
    }
  }
  if (blockedTruncated && nextInstructions === input.draft.instructions && !skillEdits.length) {
    throw new EvidenceError('The prompt or skill is longer than the safe auto-rewrite limit, so refining automatically was skipped to avoid cutting off its end. Edit it directly instead.')
  }
  return {
    summary: str(parsed.summary, 600),
    changes: (Array.isArray(parsed.changes) ? parsed.changes : []).flatMap((raw) => {
      const c = (raw ?? {}) as Record<string, unknown>
      const what = str(c.what, 300)
      return what ? [{ what, why: str(c.why, 400) }] : []
    }).slice(0, 10),
    instructions: nextInstructions,
    skillEdits,
    basedOn: learn.length,
  }
}

/** The model that judges its evaluations, or null for pickAgentJudge's choice. */
export function setAgentJudgeModel(agentDir: string, workflowId: string, judge: unknown): AgentEvals {
  const evals = readAgentEvals(agentDir, workflowId)
  const { judge: _was, ...rest } = evals
  if (judge === null) {
    writeEvals(agentDir, workflowId, rest)
    return readAgentEvals(agentDir, workflowId)
  }
  const j = (judge ?? {}) as Record<string, unknown>
  const provider = typeof j.provider === 'string' ? j.provider.trim() : ''
  const model = typeof j.model === 'string' ? j.model.trim().slice(0, 200) : ''
  if (!provider || !model) throw new EvidenceError('judge must be { provider, model }, or null to choose one automatically.')
  writeEvals(agentDir, workflowId, { ...rest, judge: { provider, model } })
  return readAgentEvals(agentDir, workflowId)
}

/** The model that judges a workflow's evaluations: the one set for it,
 * else (models favour their own writing) the first model of another
 * provider with a key, else another model of the workflow's own provider.
 * `available`: each provider with a key, its models best first. */
export function pickAgentJudge(available: { provider: string; models: string[] }[], tested: { provider?: string; model?: string }, chosen?: { provider: string; model: string }): { provider: string; model: string; why: 'chosen' | 'other_provider' | 'same_provider' } | undefined {
  if (chosen) return { ...chosen, why: 'chosen' }
  const other = available.find((p) => p.provider !== tested.provider && p.models.length)
  if (other) return { provider: other.provider, model: other.models[0]!, why: 'other_provider' }
  const own = available.find((p) => p.provider === tested.provider)
  const model = own?.models.find((m) => m !== tested.model)
  return own && model ? { provider: own.provider, model, why: 'same_provider' } : undefined
}

/** Where a draft stands on its eval cases, for Review and publish:
 * - `no_cases`: nothing to test it on;
 * - `untested`: never evaluated against the published version; `stale`:
 *   changed since, or cases were added since;
 * - `broken`: on some case its result is worse than the published one's,
 *   or worse on something (`mixed`), by case number in `broken`; else `passed`.
 * With how many cases came out better, the same, worse or mixed. */
export interface DraftEvalStatus {
  /** unjudged: a case its judge couldn't judge (an error, a rate
   * limit) or whose run failed without a verdict; it isn't a pass. */
  state: 'no_cases' | 'untested' | 'stale' | 'broken' | 'unjudged' | 'passed'
  total: number
  verdicts?: { better: number; same: number; worse: number; mixed: number; unjudged: number }
  publishedVersion?: number
  broken?: number[]
  unjudged?: number[]
  /** True when the draft changed instructions/skills/format, passed, and every
   * judged case marked the change "untested". Warning only (never blocks publish,
   * and never set on model-only drafts where `change` is omitted). */
  changeUntested?: boolean
  /** True when the space's About, rules, app boundaries, or pinned memory
   * changed after this evaluation ran. Informational note only — never blocks publish. */
  contextChanged?: boolean
}

export function draftAgentEvalStatus(evals: AgentEvals, draftSavedAt: string, currentVersion?: number | null, currentContextHash?: string): DraftEvalStatus {
  const base = { total: evals.cases.length }
  if (!evals.cases.length) return { state: 'no_cases', ...base }
  const draftRounds = evals.rounds.filter((r) => r.draft && r.mode === 'compare')
  const tested = draftRounds.find((r) => r.draft!.savedAt === draftSavedAt)
  if (!tested) return { state: draftRounds.length ? 'stale' : 'untested', ...base }
  if (currentVersion && tested.workflowVersion && tested.workflowVersion !== currentVersion) {
    return { state: 'stale', ...base, publishedVersion: tested.workflowVersion }
  }
  const byCase = new Map(tested.cases.map((c) => [c.caseId, c]))
  if (evals.cases.some((c) => {
    const r = byCase.get(c.id)
    return !r || !caseResultMatchesCase(r, tested.at, c)
  })) return { state: 'stale', ...base }
  const verdicts = { better: 0, same: 0, worse: 0, mixed: 0, unjudged: 0 }
  const broken: number[] = []
  const unjudged: number[] = []
  evals.cases.forEach((c, i) => {
    const judgment = byCase.get(c.id)!.judgment
    // A judge that failed hasn't judged it, whatever verdict it carries.
    const v = judgment?.judgeError ? undefined : judgment?.verdict
    verdicts[v ?? 'unjudged']++
    if (v === 'worse' || v === 'mixed') broken.push(i + 1)
    else if (!v) unjudged.push(i + 1)
  })
  const state = broken.length ? 'broken' : unjudged.length ? 'unjudged' : 'passed'
  const checkedChanges = evals.cases
    .map((c) => byCase.get(c.id)?.judgment)
    .filter((j): j is CaseJudgment & { change: NonNullable<CaseJudgment['change']> } => Boolean(j && !j.judgeError && j.change))
    .map((j) => j.change.result)
  const changeUntested = state === 'passed' && checkedChanges.length > 0 && checkedChanges.every((r) => r === 'untested')
  const contextChanged = currentContextHash !== undefined && (tested.contextHash ?? '') !== currentContextHash
  return { state, ...base, verdicts, ...(tested.workflowVersion ? { publishedVersion: tested.workflowVersion } : {}), ...(broken.length ? { broken } : {}), ...(unjudged.length ? { unjudged } : {}), ...(changeUntested ? { changeUntested: true } : {}), ...(contextChanged ? { contextChanged: true } : {}) }
}

/** Whether a draft may be published, from where it stands on its eval
 * cases: always when it passed or has none to evaluate on. Worse on a
 * case, or a case its judge couldn't judge: only "anyway", with a reason
 * (kept with the version). Not evaluated, or changed since: never. */
export function publishAgentCheck(evaluation: DraftEvalStatus, anyway?: unknown): { ok: true; anyway?: string } | { ok: false; error: string } {
  if (evaluation.state === 'passed' || evaluation.state === 'no_cases') return { ok: true }
  const overridable = evaluation.state === 'broken' || evaluation.state === 'unjudged'
  const reason = typeof anyway === 'string' ? anyway.trim().slice(0, 300) : ''
  if (overridable && reason) return { ok: true, anyway: reason }
  const broken = evaluation.broken ?? []
  const unjudged = evaluation.unjudged ?? []
  const cases = (n: number[]) => `${n.length === 1 ? 'a case' : 'cases'} (case ${n.join(', ')})`
  const why = {
    untested: "the draft hasn't been evaluated",
    stale: 'the draft changed since its evaluation (or cases were added): evaluate it again',
    broken: `the draft does worse than the published version on ${cases(broken)}`,
    unjudged: `${cases(unjudged)} couldn't be judged: evaluate it again`,
  }[evaluation.state]
  return { ok: false, error: `Publishing needs a passing evaluation, and ${why}.${overridable ? ' To publish it anyway, say why ("anyway").' : ''}` }
}

/** `$name` in the instructions, as a case's input of that name; others left as written. */
export function withInputs(text: string, params: Record<string, string> | undefined): string {
  return text.replace(/\$([A-Za-z_][A-Za-z0-9_]*)/g, (whole, name: string) => (params && typeof params[name] === 'string' && params[name] ? params[name] : whole))
}

/** What one run of a case did: its result, the tools it called, the calls
 * a test answered for it, and what those calls returned. */
export interface CaseRun { result: string; tools: string[]; standIns?: StandIn[]; seen?: SeenCall[] }

export interface EvalRunDeps {
  agentDir: string
  workflowId: string
  /** The published version: the one tested, or the one a draft is compared with. */
  workflowVersion?: number
  /** Testing the draft: when it was saved, recorded on the round. */
  draft?: { savedAt: string }
  /** The tested version, as the judge reads it (its output schema also
   * checked in code). */
  workflow: JudgedAgent
  /** A draft round: the published version it's compared with, case by
   * case: the workflow, its model label, its results already had (the same
   * version's last round on that model), and a run for a case with none. */
  baseline?: { workflow: JudgedAgent; model?: string; reuse: Record<string, CaseRun>; runCase(c: EvalCase): Promise<CaseRun> }
  /** The workflow's model and the judge's, as "provider model". */
  model: string
  judgeLabel: string
  judge: ModelCall
  /** One test run of the tested version for this case (its inputs, and
   * the run it came from to replay). */
  runCase(c: EvalCase): Promise<CaseRun>
}

const caseRunOf = (run: CaseRun | { error: string }): Pick<EvalCaseResult, 'result' | 'error' | 'tools' | 'standIns' | 'seen' | 'usedLiveData'> => {
  if ('error' in run) return { error: run.error }
  const live = resultUsedLiveData(run)
  return {
    result: run.result.slice(0, 20000),
    tools: [...new Set(run.tools)],
    ...(run.standIns?.length ? { standIns: run.standIns.slice(0, 50) } : {}),
    ...(run.seen?.length ? { seen: trimSeen(run.seen) } : {}),
    ...(live ? { usedLiveData: true } : {}),
  }
}

const attempt = async (run: () => Promise<CaseRun>): Promise<CaseRun | { error: string }> => {
  try {
    return await run()
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

/** Runs every case once and judges it, recording progress as it goes:
 * with a baseline, the draft's result against the published one's (one
 * judge call a case), else the result against its instructions.
 * Throws when a round is already running or there are no cases. */
export function startAgentEvalRound(deps: EvalRunDeps): Promise<EvalRound> {
  const evals = readAgentEvals(deps.agentDir, deps.workflowId)
  if (evals.running) throw new EvidenceError('Its answers are already being checked.')
  if (!evals.cases.length) throw new EvidenceError('Add a test first, on the Evaluate tab.')
  const cases = evals.cases
  const startedAt = new Date().toISOString()
  const finished: NonNullable<EvalRunning['finished']> = []
  const progress = (more: Partial<EvalRunning> = {}): void => {
    const now = readAgentEvals(deps.agentDir, deps.workflowId)
    writeEvals(deps.agentDir, deps.workflowId, { ...now, running: { startedAt, bootId: PROCESS_BOOT_ID, done: finished.length, total: cases.length, ...(deps.draft ? { draft: true } : {}), finished: [...finished], ...more } })
  }
  progress({ current: 0, stage: 'run' })
  return (async () => {
    const results: EvalCaseResult[] = []
    for (const [i, c] of cases.entries()) {
      if (i > 0) progress({ current: i, stage: 'run' })
      const run = await attempt(() => deps.runCase(c))
      let judgment: CaseJudgment
      let published: CaseRun | { error: string } | undefined
      if (deps.baseline) {
        const baseline = deps.baseline
        const had = baseline.reuse[c.id]
        if (!had) progress({ current: i, stage: 'run-published' })
        published = had ?? (await attempt(() => baseline.runCase(c)))
        progress({ current: i, stage: 'judge' })
        judgment = await compareAgentCase(deps.judge, {
          params: c.params,
          before: { workflow: baseline.workflow, run: published },
          after: { workflow: deps.workflow, run },
          ...(c.approved?.output ? { approvedOutput: c.approved.output } : {}),
        })
      } else {
        progress({ current: i, stage: 'judge' })
        judgment = await judgeAgentAgainstInstructions(deps.judge, {
          params: c.params,
          workflow: deps.workflow,
          run,
          ...(c.approved?.output ? { approvedOutput: c.approved.output } : {}),
        })
      }
      results.push({
        caseId: c.id,
        paramsHash: paramsFingerprint(c.params),
        ...caseRunOf(run),
        judgment,
        ...(published ? { published: caseRunOf(published) } : {}),
      })
      finished.push({ ...(judgment.verdict ? { verdict: judgment.verdict } : {}), misses: judgment.misses.length, ...('error' in run ? { error: true } : {}), ...(judgment.judgeError ? { judgeError: true } : {}) })
      progress()
    }
    const contextHash = evalContextHash(deps.baseline?.workflow ?? deps.workflow)
    const round: EvalRound = {
      at: startedAt,
      mode: deps.baseline ? 'compare' : 'instructions',
      ...(deps.draft ? { draft: deps.draft } : {}),
      ...(deps.workflowVersion ? { workflowVersion: deps.workflowVersion } : {}),
      model: deps.model,
      ...(deps.baseline?.model ? { publishedModel: deps.baseline.model } : {}),
      ...(contextHash ? { contextHash } : {}),
      judge: deps.judgeLabel,
      cases: results,
    }
    const { running: _done, ...rest } = readAgentEvals(deps.agentDir, deps.workflowId)
    writeEvals(deps.agentDir, deps.workflowId, { ...rest, rounds: [round, ...rest.rounds].slice(0, MAX_ROUNDS) })
    return round
  })()
}

/** A draft just published as `version`: when it was published as it was
 * tested (its round against the published version is of this draft as
 * saved), that test's results are the new version's, so they're kept as
 * its round, each case with what it misses of its instructions. The next
 * draft's comparison then reuses them instead of running it again.
 * Returns whether there was such a test. */
export function adoptAgentDraftEvaluation(agentDir: string, workflowId: string, draftSavedAt: string, version: number): boolean {
  const evals = readAgentEvals(agentDir, workflowId)
  const tested = evals.rounds.find((r) => r.mode === 'compare' && r.draft?.savedAt === draftSavedAt)
  if (!tested) return false
  const round: EvalRound = {
    at: tested.at,
    mode: 'instructions',
    workflowVersion: version,
    fromDraft: { savedAt: draftSavedAt },
    model: tested.model,
    ...(tested.contextHash ? { contextHash: tested.contextHash } : {}),
    judge: tested.judge,
    cases: tested.cases.map(({ caseId, paramsHash, result, error, tools, standIns, seen, usedLiveData, judgment }) => ({
      caseId,
      ...(paramsHash ? { paramsHash } : {}),
      ...(result !== undefined ? { result } : {}),
      ...(error !== undefined ? { error } : {}),
      ...(tools ? { tools } : {}),
      ...(standIns ? { standIns } : {}),
      ...(seen ? { seen } : {}),
      ...(usedLiveData ? { usedLiveData: true } : {}),
      // A run that failed misses finishing, as when the version is evaluated on its own.
      judgment: error !== undefined
        ? { summary: '', misses: [{ rule: 'Finishes its run', why: error.slice(0, 300) }] }
        : { summary: '', misses: judgment?.misses ?? [], ...(judgment?.judgeError ? { judgeError: true } : {}) },
    })),
  }
  writeEvals(agentDir, workflowId, { ...evals, rounds: [round, ...evals.rounds].slice(0, MAX_ROUNDS) })
  return true
}

const STATIC_EVAL_TOOLS = new Set(['Skill', 'use_tools'])

/** Deterministic hash of the Space context + pinned memory injected into an
 * eval run (empty string when neither is set). */
export function evalContextHash(ctx?: Pick<JudgedAgent, 'spaceContext' | 'memory'>): string {
  const spaceContext = ctx?.spaceContext?.trim() ?? ''
  const memory = ctx?.memory?.trim() ?? ''
  if (!spaceContext && !memory) return ''
  return createHash('sha256').update(JSON.stringify([spaceContext, memory])).digest('hex').slice(0, 16)
}

/** True when an eval result actually ran a live (non-replayed, non-stand-in,
 * non-denied) tool call that may return changing live data. */
export function resultUsedLiveData(run: Pick<EvalCaseResult, 'tools' | 'standIns' | 'seen' | 'usedLiveData'> | undefined): boolean {
  if (!run) return false
  if (run.usedLiveData) return true
  const standInCounts = new Map<string, number>()
  for (const s of run.standIns ?? []) {
    standInCounts.set(s.tool, (standInCounts.get(s.tool) ?? 0) + 1)
  }
  const seenTools = new Set<string>()
  if (run.seen?.length) {
    const remaining = new Map(standInCounts)
    for (const call of run.seen) {
      seenTools.add(call.tool)
      if (STATIC_EVAL_TOOLS.has(call.tool)) continue
      if (call.output.startsWith('Denied:')) continue
      const left = remaining.get(call.tool) ?? 0
      if (left > 0) remaining.set(call.tool, left - 1)
      else return true
    }
  }
  // Also inspect untrimmed `tools` for calls dropped past SEEN_TOTAL (60k chars)
  // or on older rounds saved without `seen`.
  for (const tool of run.tools ?? []) {
    if (STATIC_EVAL_TOOLS.has(tool)) continue
    if (seenTools.has(tool)) continue
    if ((standInCounts.get(tool) ?? 0) === 0) return true
  }
  return false
}

/** The published version's results already had, by case, for a draft's
 * comparison to use instead of running it again: from that version's
 * latest round on the same model and Space context/memory, skipping any case
 * whose inputs changed or whose previous published answer read live data. */
export function publishedAgentResults(
  evals: AgentEvals,
  version: number | undefined,
  currentModel?: string,
  currentContextHash?: string,
): Record<string, CaseRun> {
  const caseById = new Map(evals.cases.map((c) => [c.id, c]))
  const last = evals.rounds.find((r) => {
    if (r.workflowVersion !== version || (r.mode !== 'compare' && r.draft)) return false
    if (!currentModel) return true
    const baselineModel = r.mode === 'compare' ? (r.publishedModel ?? r.model) : r.model
    return baselineModel === currentModel
  })
  if (!last) return {}
  if (currentContextHash !== undefined && (last.contextHash ?? '') !== currentContextHash) return {}
  const out: Record<string, CaseRun> = {}
  for (const c of last.cases ?? []) {
    const currentCase = caseById.get(c.caseId)
    if (currentCase && !caseResultMatchesCase(c, last.at, currentCase)) continue
    const had = last.mode === 'compare' ? c.published : c
    if (had?.result !== undefined && !had.error && !resultUsedLiveData(had)) out[c.caseId] = { result: had.result, tools: had.tools ?? [], ...(had.standIns ? { standIns: had.standIns } : {}), ...(had.seen ? { seen: had.seen } : {}) }
  }
  return out
}

/** Clears a running round that stopped before it finished. */
export function stopAgentEvalRound(agentDir: string, workflowId: string): void {
  const { running: _stopped, ...rest } = readAgentEvals(agentDir, workflowId)
  writeEvals(agentDir, workflowId, rest)
}

/** Clears any orphaned `running` marker left behind on disk by an earlier
 * server process (called at server boot so a restart never locks the page). */
export function clearOrphanedEvalRound(agentDir: string, workflowId: string): boolean {
  let file = evalsFile(agentDir, workflowId)
  if (!existsSync(file) && isPromptBackedMain(agentDir, workflowId)) {
    const legacy = join(agentDir, 'skills', workflowId, 'evals.json')
    if (existsSync(legacy)) file = legacy
  }
  if (!existsSync(file)) return false
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<AgentEvals>
    if (!raw.running || raw.running.bootId === PROCESS_BOOT_ID) return false
    const { running: _gone, ...rest } = readAgentEvals(agentDir, workflowId)
    writeEvals(agentDir, workflowId, rest)
    return true
  } catch {
    return false
  }
}

// ---------- choosing cases ----------

const clip = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? flat.slice(0, max - 1) + '…' : flat
}
const shown = (v: unknown): string => clip(v === undefined ? '(none)' : typeof v === 'string' ? v : JSON.stringify(v), 80)

/** A run worth saving as an eval case, and why. */
export interface EvalCandidate {
  runId: string
  at: string
  why: 'denied' | 'changed' | 'bad' | 'asked' | 'failed' | 'typical'
  /** The why in words: the reason, the change, the note. */
  detail: string
  inputs: string
  /** Which run it is, at a glance: how it started, the workflow version
   * it ran, and its result's first line. */
  source?: AgentRun['source']
  version?: number
  preview?: string
}

/** Runs worth testing, from the given ones (any order), leaving out those
 * already cases: where a person denied or changed what it did, a result
 * marked bad, a question it had to ask, a failure; then a few typical
 * good runs with different inputs. At most `max`. */
export function agentEvalCandidates(runs: AgentRun[], evals: AgentEvals, max = 10): EvalCandidate[] {
  const saved = new Set(evals.cases.map((c) => c.fromRun).filter(Boolean))
  const inputsOf = (r: AgentRun) => clip(Object.entries(r.params ?? {}).map(([k, v]) => `${k}: ${v}`).join(' · '), 120)
  const fresh = [...runs].filter((r) => !saved.has(r.run_id)).sort((a, b) => b.started_at.localeCompare(a.started_at))
  const out: EvalCandidate[] = []
  const taken = new Set<string>()
  const add = (r: AgentRun, why: EvalCandidate['why'], detail: string) => {
    if (taken.has(r.run_id) || out.length >= max) return
    taken.add(r.run_id)
    const version = r.versions?.workflow ?? r.versions?.brief
    // Its result's first line of words (past a heading), without Markdown's marks.
    const lines = (r.result ?? '').split('\n').filter((l) => l.trim())
    const plain = (l: string) => l.replace(/[#*_`>[\]]|\(https?:[^)]*\)/g, '').replace(/^\s*[-•]\s*/, '').trim()
    const first = plain(lines.find((l) => !l.trim().startsWith('#')) ?? lines[0] ?? '')
    out.push({ runId: r.run_id, at: r.started_at, why, detail: clip(detail, 160), inputs: inputsOf(r), source: r.source, ...(version ? { version } : {}), ...(first ? { preview: clip(first, 140) } : {}) })
  }
  for (const r of fresh) {
    const denied = (r.decisions ?? []).find((d) => !d.approved)
    if (denied) add(r, 'denied', denied.reason ? `Denied ${denied.tool}: “${denied.reason}”` : `Denied ${denied.tool}`)
  }
  for (const r of fresh) {
    const changed = (r.decisions ?? []).find((d) => d.approved && d.edited)
    if (!changed) continue
    const b = (changed.before && typeof changed.before === 'object' ? changed.before : {}) as Record<string, unknown>
    const a = (changed.after && typeof changed.after === 'object' ? changed.after : {}) as Record<string, unknown>
    const fields = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => JSON.stringify(b[k]) !== JSON.stringify(a[k]))
    add(r, 'changed', fields.length ? `Changed ${fields.slice(0, 2).map((k) => `${k} ${shown(b[k])} → ${shown(a[k])}`).join(', ')} for ${changed.tool}` : `Changed ${changed.tool} before approving`)
  }
  for (const r of fresh) if (r.feedback?.verdict === 'bad' || r.feedback?.edit === 'heavy') add(r, 'bad', r.feedback!.note ? `Marked bad: “${r.feedback!.note}”` : r.feedback!.verdict === 'bad' ? 'Marked bad' : 'Heavily edited before use')
  for (const r of fresh) if (r.answers?.length) add(r, 'asked', `Asked: “${r.answers[0].question}”`)
  for (const r of fresh) if (r.status === 'error') add(r, 'failed', `Failed: ${r.error ?? ''}`)
  // Typical good runs: done, nobody overruled them, each with other inputs.
  const seenInputs = new Set<string>()
  for (const r of fresh) {
    if (out.filter((c) => c.why === 'typical').length >= 3) break
    const overruled = (r.decisions ?? []).some((d) => !d.approved || d.edited) || r.feedback?.verdict === 'bad'
    const key = JSON.stringify(r.params ?? {})
    if (r.status !== 'done' || !r.result || overruled || seenInputs.has(key)) continue
    seenInputs.add(key)
    add(r, 'typical', r.feedback?.verdict === 'good' ? 'A result a person marked Good' : r.feedback?.edit === 'none' ? 'A result a person used unedited' : 'A typical run that went through')
  }
  return out
}
