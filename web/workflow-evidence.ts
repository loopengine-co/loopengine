// A workflow's evidence: what shows it works. Three kinds, shown on its
// Evidence tab (web/agents-config-page.ts):
//
//   - Live scores, from its runs (core/workflow-runs.ts): how many ended
//     and failed, the approvals people gave or refused while they ran, and
//     the feedback an app or person reported afterwards
//     (POST /agents/:name/runs/:id/feedback): the text actually used,
//     compared with the result (none, light or heavy edits), and a verdict.
//   - Eval cases: real inputs, and when there is one an expected result to
//     compare against, kept beside its skill
//     (agents/<name>/skills/<id>/evals.json). A case is usually saved from
//     a past run, its result edited into the good one.
//   - Criteria: the workflow's yes or no checks, in the same file. Some a
//     program answers (a phrase is or isn't in the result, a tool was or
//     wasn't called); the rest a judge model answers, one call per case
//     for all of them, a model other than the workflow's own (models
//     favour their own writing). With none set, the one check is whether
//     the result matches the case's expected result.
//   - Eval results: each time the cases are run, as a test run (tools its
//     rules don't allow aren't run, nobody is asked anything), every
//     result is checked against every criterion; a round reports each
//     criterion's pass rate and how many cases passed them all. A crash
//     fails every check. The latest 10 rounds are kept.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { ModelCall } from '#core/run-agent.js'
import { FEEDBACK_SOURCES, type FeedbackSource, type RunFeedback, type WorkflowRun } from '#core/workflow-runs.js'
import { checkOutput, type JsonSchema } from '#core/output-schema.js'
import { editAmount } from './goals-admin.js'

export class EvidenceError extends Error {}

// ---------- live scores ----------

export interface WorkflowScores {
  /** Runs counted (the latest 100 of this workflow). */
  runs: number
  done: number
  failed: number
  approvals: { approved: number; refused: number }
  feedback: { count: number; good: number; bad: number; edits: { none: number; light: number; heavy: number } }
}

export function workflowScores(runs: WorkflowRun[]): WorkflowScores {
  const recent = runs.slice(0, 100)
  const scores: WorkflowScores = {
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
export function runFeedbackFrom(run: WorkflowRun, body: Record<string, unknown>, given: { source?: FeedbackSource; by?: string } = {}): RunFeedback {
  if (run.status !== 'done') throw new EvidenceError('Only a run that finished with a result can get feedback.')
  const verdict = body.verdict === 'good' || body.verdict === 'bad' ? body.verdict : undefined
  if (body.verdict !== undefined && body.verdict !== null && !verdict) throw new EvidenceError('verdict must be "good" or "bad".')
  const final = typeof body.final === 'string' ? body.final.slice(0, 50000) : undefined
  const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 1000) : undefined
  if (!verdict && final === undefined) throw new EvidenceError('Send final (the text actually used) or verdict ("good" or "bad").')
  return {
    ...(verdict ? { verdict } : {}),
    ...(final !== undefined ? { final, edit: editAmount(run.result ?? '', final) } : {}),
    ...(note ? { note } : {}),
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
  /** The expected result to compare against; empty for a case checked only
   * on criteria that need none. */
  reference: string
  /** The run it was saved from. */
  fromRun?: string
  createdAt: string
}

/** A yes or no check on every result. `judge`: a statement the judge
 * says is true or false of the result. `reference`: the result matches
 * the case's expected result (cases without one skip it). `contains` /
 * `not_contains`: `value` is or isn't in the result, ignoring case.
 * `tool_called` / `tool_not_called`: the run did or didn't call tool
 * `value` (in a test run, a call it would have made counts). */
export type CriterionKind = 'judge' | 'reference' | 'contains' | 'not_contains' | 'tool_called' | 'tool_not_called' | 'output_schema'

/** The check every round adds for a workflow with an output schema: its
 * result matches the schema (core/output-schema.ts), checked in code. */
export const OUTPUT_SCHEMA_CRITERION: EvalCriterion = { id: 'output-schema', text: 'Matches the output schema', kind: 'output_schema' }

export interface EvalCriterion {
  id: string
  text: string
  kind: CriterionKind
  value?: string
}

export interface EvalCheck {
  criterionId: string
  pass: boolean
  reason?: string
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
  /** The judge's answer for this case (rounds since success criteria
   * gave way to judging against the instructions). */
  judgment?: CaseJudgment
  /** A draft round: the published version's run of this case. */
  published?: Pick<EvalCaseResult, 'result' | 'error' | 'tools' | 'standIns' | 'seen'>
  checks?: EvalCheck[]
  /** Rounds from before criteria: a 1-5 score. */
  score?: number
  reason?: string
}

export interface EvalRound {
  at: string
  /** `compare`: a draft's results against the published version's, case
   * by case; `instructions`: the published version's results against its
   * instructions. Older rounds (success criteria) have none. */
  mode?: 'compare' | 'instructions'
  /** The published workflow version it tested, or that a draft was
   * compared with (core/audit-store.ts), when kept. */
  workflowVersion?: number
  /** Set on a round that tested the draft, not a published version: when
   * that draft was saved, so a later edit shows the round is out of date. */
  draft?: { savedAt: string }
  /** Set on a round that checked the published version against a draft's
   * success criteria, so the two are compared on the same checks. */
  forDraft?: { savedAt: string }
  /** On rounds from when only the brief was versioned: the same number. */
  briefVersion?: number
  /** The workflow's model and the judge's, as "provider model". */
  model: string
  judge: string
  cases: EvalCaseResult[]
  /** The criteria the round checked, as they were. */
  criteria?: EvalCriterion[]
  /** Each criterion's pass rate: cases that passed it, of those it
   * applied to. */
  passRates?: { criterionId: string; passed: number; total: number }[]
  /** Cases that passed every check that applied to them. */
  allPassed?: number
  /** Rounds from before criteria: the mean 1-5 score. */
  average?: number
}

/** Where a running round is, step by step: each case is run, the
 * published version's too on a draft round when it has no result to
 * reuse, then judged. */
export interface EvalRunning {
  startedAt: string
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

export interface WorkflowEvals {
  cases: EvalCase[]
  criteria: EvalCriterion[]
  rounds: EvalRound[]
  /** Set while a round is running; `draft` when it's testing the draft. */
  running?: EvalRunning
  /** Its draft can be published only once evaluated, breaking no case
   * (draftEvalStatus's `passed`). */
  requirePass?: boolean
}

const MAX_CASES = 30
const MAX_ROUNDS = 10
const MAX_CRITERIA = 8
const CRITERION_KINDS: CriterionKind[] = ['judge', 'reference', 'contains', 'not_contains', 'tool_called', 'tool_not_called']

/** The check a workflow has before anyone sets criteria. */
export const REFERENCE_CRITERION: EvalCriterion = { id: 'reference', text: 'Matches the expected result: the same facts and decisions', kind: 'reference' }

function evalsFile(agentDir: string, workflowId: string): string {
  return join(agentDir, 'skills', workflowId, 'evals.json')
}

export function readEvals(agentDir: string, workflowId: string): WorkflowEvals {
  try {
    const raw = JSON.parse(readFileSync(evalsFile(agentDir, workflowId), 'utf8')) as Partial<WorkflowEvals>
    return { cases: Array.isArray(raw.cases) ? raw.cases : [], criteria: Array.isArray(raw.criteria) ? raw.criteria : [], rounds: Array.isArray(raw.rounds) ? raw.rounds : [], ...(raw.running ? { running: raw.running } : {}), ...(raw.requirePass ? { requirePass: true } : {}) }
  } catch {
    return { cases: [], criteria: [], rounds: [] }
  }
}

function writeEvals(agentDir: string, workflowId: string, evals: WorkflowEvals): void {
  const file = evalsFile(agentDir, workflowId)
  if (!existsSync(dirname(file))) throw new EvidenceError(`No workflow ${workflowId}.`)
  mkdirSync(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, `${JSON.stringify(evals, null, 2)}\n`)
  renameSync(temp, file)
}

/** Adds a case: from a past run (its inputs, and its result unless a
 * `reference` is given), or from `params` and a `reference`. */
export function addEvalCase(agentDir: string, workflowId: string, input: { run?: WorkflowRun; params?: Record<string, string>; reference?: unknown }): EvalCase {
  const evals = readEvals(agentDir, workflowId)
  if (evals.cases.length >= MAX_CASES) throw new EvidenceError(`A workflow keeps up to ${MAX_CASES} eval cases; remove one first.`)
  // A case is its inputs, judged on the success criteria: an expected
  // result is kept only when one is given (the API's `reference`), never
  // taken from the run, whose output says what it did, not what it should.
  const reference = typeof input.reference === 'string' ? input.reference.trim() : ''
  const params = input.run?.params ?? input.params ?? {}
  // A past run is a case even with neither: its inputs were none, and its
  // expected result is for the person to write.
  if (!input.run && !reference && !Object.keys(params).length) throw new EvidenceError('An eval case needs its inputs, an expected result, or both.')
  if (input.run && evals.cases.some((c) => c.fromRun === input.run!.run_id)) throw new EvidenceError('That run is already an eval case.')
  const c: EvalCase = { id: randomUUID().slice(0, 8), params, reference: reference.slice(0, 50000), ...(input.run ? { fromRun: input.run.run_id } : {}), createdAt: new Date().toISOString() }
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

export function evalCaseDetail(run: WorkflowRun, recorded: { tool: string; input: Record<string, unknown>; result: string; failed?: boolean }[]): EvalCaseDetail {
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

export function updateEvalCase(agentDir: string, workflowId: string, caseId: string, reference: unknown): void {
  const evals = readEvals(agentDir, workflowId)
  if (typeof reference !== 'string') throw new EvidenceError('reference must be text; send "" for none.')
  if (!evals.cases.some((c) => c.id === caseId)) throw new EvidenceError('No such eval case.')
  writeEvals(agentDir, workflowId, { ...evals, cases: evals.cases.map((c) => (c.id === caseId ? { ...c, reference: reference.trim().slice(0, 50000) } : c)) })
}

export function removeEvalCase(agentDir: string, workflowId: string, caseId: string): void {
  const evals = readEvals(agentDir, workflowId)
  writeEvals(agentDir, workflowId, { ...evals, cases: evals.cases.filter((c) => c.id !== caseId) })
}

/** Replaces the workflow's criteria. Each needs its words; a code check
 * needs its value. */
export function setEvalCriteria(agentDir: string, workflowId: string, input: unknown): EvalCriterion[] {
  const criteria = checkEvalCriteria(input)
  const evals = readEvals(agentDir, workflowId)
  writeEvals(agentDir, workflowId, { ...evals, criteria })
  return criteria
}

/** Criteria as given, checked (each its words, a value where its kind
 * needs one, at most MAX_CRITERIA), without saving them. */
export function checkEvalCriteria(input: unknown): EvalCriterion[] {
  if (!Array.isArray(input)) throw new EvidenceError('criteria must be a list.')
  if (input.length > MAX_CRITERIA) throw new EvidenceError(`Keep it to ${MAX_CRITERIA} criteria: the ones that matter most.`)
  const used = new Set<string>()
  const criteria = input.map((raw, i): EvalCriterion => {
    const c = (raw ?? {}) as Record<string, unknown>
    const kind = CRITERION_KINDS.includes(c.kind as CriterionKind) ? (c.kind as CriterionKind) : 'judge'
    // The expected-result check always reads the same: it compares, so its
    // words describe it rather than set it (it was "Matches the good result").
    const text = kind === 'reference' ? REFERENCE_CRITERION.text : typeof c.text === 'string' ? c.text.trim().slice(0, 300) : ''
    const value = typeof c.value === 'string' ? c.value.trim().slice(0, 300) : ''
    if (!text) throw new EvidenceError(`Criterion ${i + 1} needs its words.`)
    if (kind !== 'judge' && kind !== 'reference' && !value) throw new EvidenceError(`Criterion ${i + 1} needs ${kind.startsWith('tool') ? 'the tool' : 'the text to look for'}.`)
    let id = typeof c.id === 'string' && /^[a-z0-9-]{1,40}$/.test(c.id) ? c.id : randomUUID().slice(0, 8)
    if (used.has(id)) id = randomUUID().slice(0, 8)
    used.add(id)
    return { id, text, kind, ...(value && kind !== 'judge' && kind !== 'reference' ? { value } : {}) }
  })
  return criteria
}

/** The criteria a round checks: the workflow's, or with none set,
 * whether the result matches the expected result. */
export function effectiveCriteria(evals: Pick<WorkflowEvals, 'criteria'>): EvalCriterion[] {
  return evals.criteria.length ? evals.criteria : [REFERENCE_CRITERION]
}

/** The checks a program answers, on one result. */
export function codeCheck(criterion: EvalCriterion, run: { result: string; tools: string[]; outputSchema?: JsonSchema }): EvalCheck | undefined {
  const value = (criterion.value ?? '').toLowerCase()
  const text = run.result.toLowerCase()
  switch (criterion.kind) {
    case 'contains': return { criterionId: criterion.id, pass: text.includes(value), ...(text.includes(value) ? {} : { reason: `"${criterion.value}" isn't in the result.` }) }
    case 'not_contains': return { criterionId: criterion.id, pass: !text.includes(value), ...(text.includes(value) ? { reason: `"${criterion.value}" is in the result.` } : {}) }
    case 'tool_called': {
      const called = run.tools.some((t) => t.toLowerCase() === value)
      return { criterionId: criterion.id, pass: called, ...(called ? {} : { reason: `It didn't call ${criterion.value}.` }) }
    }
    case 'tool_not_called': {
      const called = run.tools.some((t) => t.toLowerCase() === value)
      return { criterionId: criterion.id, pass: !called, ...(called ? { reason: `It called ${criterion.value}.` } : {}) }
    }
    case 'output_schema': {
      if (!run.outputSchema) return { criterionId: criterion.id, pass: true }
      const check = checkOutput(run.outputSchema, run.result)
      return { criterionId: criterion.id, pass: check.ok, ...(check.ok ? {} : { reason: check.errors.join('; ').slice(0, 500) }) }
    }
    default: return undefined
  }
}

export const EVAL_CRITERIA_PROMPT = `You check one result of an AI agent's workflow against a list of statements. For each statement, say whether it is true of the result.

Judge substance, not style: the same facts and decisions in other words count. A test run doesn't make calls that need approval; a result saying it would have made one, or a call listed as attempted, counts as making it. Check claims about where the result's content came from against what its tool calls returned. A reply ending "[…cut]" was shortened for you: something not in it may be in the part you can't see, so don't count it as missing for that. Otherwise, when a statement can't be checked from what you're given, it is false, and say why.

Reply with JSON only: {"checks": [{"id": "<the statement's id>", "pass": true or false, "reason": "<one sentence; required when false>"}]}, one entry per statement.`

/** The judge's answers for one result, one call for all its statements. */
export async function judgeCriteria(judge: ModelCall, input: { instructions: string; reference?: string; result: string; tools: string[]; seen?: SeenCall[]; criteria: EvalCriterion[] }): Promise<EvalCheck[]> {
  const statements = input.criteria.map((c) => `- ${c.id}: ${c.kind === 'reference' ? 'The result has the same facts and decisions as the expected result (wording may differ).' : c.text}`).join('\n')
  const content = `The workflow's instructions:\n<instructions>\n${input.instructions.slice(0, 12000)}\n</instructions>\n\n` +
    (input.reference ? `The expected result for these inputs:\n<expected_result>\n${input.reference.slice(0, 12000)}\n</expected_result>\n\n` : '') +
    `Tools the run called: ${input.tools.length ? input.tools.join(', ') : 'none'}\n\n` +
    (input.seen?.length ? `What its tool calls returned (trimmed):\n<tool_results>\n${input.seen.map((c) => `[${c.tool} ${JSON.stringify(c.input)}]\n${c.output}`).join('\n\n')}\n</tool_results>\n\n` : '') +
    `The result to check:\n<result>\n${input.result.slice(0, 12000)}\n</result>\n\nThe statements:\n${statements}`
  const response = await judge([{ role: 'user', content }], EVAL_CRITERIA_PROMPT, [])
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('')
  const match = /\{[\s\S]*\}/.exec(text)
  let parsed: { checks?: unknown } = {}
  try {
    parsed = JSON.parse(match?.[0] ?? '') as { checks?: unknown }
  } catch {}
  const answers = new Map<string, { pass: boolean; reason: string }>()
  for (const a of Array.isArray(parsed.checks) ? parsed.checks : []) {
    const x = (a ?? {}) as Record<string, unknown>
    if (typeof x.id === 'string' && typeof x.pass === 'boolean') answers.set(x.id, { pass: x.pass, reason: typeof x.reason === 'string' ? x.reason.slice(0, 400) : '' })
  }
  if (!answers.size) throw new Error('The judge did not answer the checks.')
  return input.criteria.map((c) => {
    const a = answers.get(c.id)
    return a ? { criterionId: c.id, pass: a.pass, ...(a.reason && !a.pass ? { reason: a.reason } : {}) } : { criterionId: c.id, pass: false, reason: 'The judge gave no answer for this check.' }
  })
}

/** Every check on one case's result: the program's, then the judge's in
 * one call. A case with no expected result skips the reference check; a
 * failed run fails every check that applies. */
export async function checkCase(judge: ModelCall, input: { instructions: string; criteria: EvalCriterion[]; reference: string; outputSchema?: JsonSchema; run: { result: string; tools: string[]; seen?: SeenCall[] } | { error: string } }): Promise<EvalCheck[]> {
  const applies = input.criteria.filter((c) => c.kind !== 'reference' || input.reference.trim())
  if ('error' in input.run) {
    const error = input.run.error
    return applies.map((c) => ({ criterionId: c.id, pass: false, reason: `The run failed: ${error.slice(0, 200)}` }))
  }
  const run = { ...input.run, ...(input.outputSchema ? { outputSchema: input.outputSchema } : {}) }
  const coded = new Map(applies.flatMap((c) => { const r = codeCheck(c, run); return r ? [[c.id, r] as const] : [] }))
  const forJudge = applies.filter((c) => !coded.has(c.id))
  let judged = new Map<string, EvalCheck>()
  if (forJudge.length) {
    try {
      // The expected result goes to the judge only for a check that compares with it.
      const reference = forJudge.some((c) => c.kind === 'reference') ? input.reference || undefined : undefined
      judged = new Map((await judgeCriteria(judge, { instructions: input.instructions, ...(reference ? { reference } : {}), result: run.result, tools: run.tools, ...(run.seen?.length ? { seen: trimSeen(run.seen) } : {}), criteria: forJudge })).map((c) => [c.criterionId, c]))
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err)
      judged = new Map(forJudge.map((c) => [c.id, { criterionId: c.id, pass: false, reason }]))
    }
  }
  return applies.map((c) => coded.get(c.id) ?? judged.get(c.id)!)
}

/** A round's pass rate per criterion, and the cases that passed all. */
export function roundSummary(criteria: EvalCriterion[], cases: EvalCaseResult[]): Pick<EvalRound, 'passRates' | 'allPassed'> {
  const passRates = criteria.map((c) => {
    const checks = cases.flatMap((r) => (r.checks ?? []).filter((x) => x.criterionId === c.id))
    return { criterionId: c.id, passed: checks.filter((x) => x.pass).length, total: checks.length }
  })
  return { passRates, allPassed: cases.filter((r) => (r.checks ?? []).length && r.checks!.every((x) => x.pass)).length }
}

export const DRAFT_CRITERIA_PROMPT = `You write the checks a workflow's results are tested against, from its brief: what the agent is told to do, its rules and policies.

Write three to six yes or no checks, the ones that matter most: a result failing one is a result a person would have to fix. Each checks one thing, in a short statement under 20 words that is true of a good result ("The reply gives the order's tracking number", "It doesn't promise a refund"); split a rule with several parts into separate checks, keeping the ones that matter most. Take them from the brief's rules and its job; never invent requirements it doesn't state.

Only check what a reviewer can see in the result and the tools it called. Leave out how or where the result is delivered (sent to the person, posted to their messaging app: LoopEngine does that after the run, not the agent), when it runs, and anything a test run can't show.

Each check has a kind:
- "judge": a statement a reviewer decides by reading the result (most checks).
- "contains" / "not_contains" with "value": an exact phrase that must or mustn't appear, only when the brief names the exact words (a sign-off, a banned phrase).
- "tool_called" / "tool_not_called" with "value": a tool the run must or mustn't call, only when the brief says so and the tool's exact name is in the list given.

Reply with JSON only: {"criteria": [{"text": "...", "kind": "judge"}, {"text": "...", "kind": "tool_called", "value": "<tool name>"}]}`

/** Criteria drafted from a workflow's brief, for a person to edit before
 * saving. */
export async function draftCriteria(model: ModelCall, input: { instructions: string; tools: string[] }): Promise<EvalCriterion[]> {
  const content = `The workflow's brief:\n<brief>\n${input.instructions.slice(0, 16000)}\n</brief>\n\nIts tools: ${input.tools.length ? input.tools.join(', ') : 'none'}`
  const response = await model([{ role: 'user', content }], DRAFT_CRITERIA_PROMPT, [])
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('')
  const match = /\{[\s\S]*\}/.exec(text)
  let parsed: { criteria?: unknown } = {}
  try {
    parsed = JSON.parse(match?.[0] ?? '') as { criteria?: unknown }
  } catch {}
  const tools = new Set(input.tools.map((t) => t.toLowerCase()))
  const drafted = (Array.isArray(parsed.criteria) ? parsed.criteria : []).flatMap((raw): EvalCriterion[] => {
    const c = (raw ?? {}) as Record<string, unknown>
    const text = typeof c.text === 'string' ? c.text.trim().slice(0, 300) : ''
    let kind = CRITERION_KINDS.includes(c.kind as CriterionKind) && c.kind !== 'reference' ? (c.kind as CriterionKind) : 'judge'
    const value = typeof c.value === 'string' ? c.value.trim().slice(0, 300) : ''
    // A tool it can't call, or a phrase with no words, is judged instead.
    if ((kind === 'tool_called' || kind === 'tool_not_called') && !tools.has(value.toLowerCase())) kind = 'judge'
    if ((kind === 'contains' || kind === 'not_contains') && !value) kind = 'judge'
    return text ? [{ id: randomUUID().slice(0, 8), text, kind, ...(kind !== 'judge' ? { value } : {}) }] : []
  })
  if (!drafted.length) throw new EvidenceError('No checks could be drafted from this brief: add them by hand.')
  return drafted.slice(0, MAX_CRITERIA)
}

export const REVISE_CRITERIA_PROMPT = `A workflow's instructions are being changed. You update the yes or no checks its results are tested against, so they test the new instructions: you get the instructions before and after, and the current checks.

For each current check, decide:
- "kept": the change doesn't touch what it checks. Return it word for word.
- "changed": the change affects what it checks. Rewrite it to state what the new instructions require of a good result: wider where they now allow more, narrower where they now forbid more, with any number, name or condition they changed updated. Keep the rest of its meaning.
- "removed": the change makes it meaningless. Leave it out of the list and say why in "removed".

Then add a "new" check for each thing the change adds, allows or requires that no check covers yet, written so a result following the old instructions would fail it and one following the new instructions would pass it, in the situation where the difference shows (say when, if it only applies sometimes). Don't add checks about ordering, emphasis or priority ("prioritizes X over Y") unless the new instructions set an exact order. A check is a short statement under 20 words that's true of a good result and that a reviewer can decide from the result and the tools it called; never about how or where the result is delivered, or when it runs.

Each check has a kind: "judge" (a reviewer decides by reading the result; most), "contains" / "not_contains" with "value" (exact words the instructions name), "tool_called" / "tool_not_called" with "value" (a tool from the list given).

Reply with JSON only: {"criteria": [{"text": "...", "kind": "judge", "change": "kept" | "changed" | "new", "why": "<for changed and new: what in the change calls for it, in a few words>"}], "removed": [{"text": "<the check as it was>", "why": "..."}]}`

/** A suggestion for a draft's checks: a criterion and what the change did
 * to it, or one it drops. */
export type RevisedCriterion = EvalCriterion & { change: 'kept' | 'changed' | 'new'; why?: string }

/** The current checks brought in line with changed instructions: those
 * the change doesn't touch, kept; those it contradicts, rewritten; new
 * ones for what it adds; and those it makes meaningless, with why. */
export async function reviseCriteria(model: ModelCall, input: { before: string; after: string; criteria: EvalCriterion[]; tools: string[] }): Promise<{ criteria: RevisedCriterion[]; removed: { text: string; why: string }[] }> {
  const current = input.criteria.map((c) => `- ${c.text}${c.kind !== 'judge' ? ` [${c.kind}${c.value ? `: ${c.value}` : ''}]` : ''}`).join('\n') || '(none yet)'
  const content = `Instructions before:\n<before>\n${input.before.slice(0, 12000)}\n</before>\n\nInstructions after:\n<after>\n${input.after.slice(0, 12000)}\n</after>\n\nCurrent checks:\n${current}\n\nIts tools: ${input.tools.length ? input.tools.join(', ') : 'none'}`
  const response = await model([{ role: 'user', content }], REVISE_CRITERIA_PROMPT, [])
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('')
  let parsed: { criteria?: unknown; removed?: unknown } = {}
  try {
    parsed = JSON.parse(/\{[\s\S]*\}/.exec(text)?.[0] ?? '') as typeof parsed
  } catch {}
  const tools = new Set(input.tools.map((t) => t.toLowerCase()))
  const byText = new Map(input.criteria.map((c) => [c.text.trim().toLowerCase(), c]))
  const criteria = (Array.isArray(parsed.criteria) ? parsed.criteria : []).flatMap((raw): RevisedCriterion[] => {
    const c = (raw ?? {}) as Record<string, unknown>
    const words = typeof c.text === 'string' ? c.text.trim().slice(0, 300) : ''
    if (!words) return []
    let kind = CRITERION_KINDS.includes(c.kind as CriterionKind) && c.kind !== 'reference' ? (c.kind as CriterionKind) : 'judge'
    const value = typeof c.value === 'string' ? c.value.trim().slice(0, 300) : ''
    if ((kind === 'tool_called' || kind === 'tool_not_called') && !tools.has(value.toLowerCase())) kind = 'judge'
    if ((kind === 'contains' || kind === 'not_contains') && !value) kind = 'judge'
    // A kept check is the one it was, id and all.
    const was = byText.get(words.toLowerCase())
    const change = was ? 'kept' : c.change === 'changed' ? 'changed' : 'new'
    const why = typeof c.why === 'string' && change !== 'kept' ? c.why.trim().slice(0, 200) : ''
    return [{ ...(was ?? { id: randomUUID().slice(0, 8), text: words, kind, ...(kind !== 'judge' ? { value } : {}) }), change, ...(why ? { why } : {}) }]
  })
  if (!criteria.length) throw new EvidenceError('No checks could be suggested for the change: edit them by hand.')
  const removed = (Array.isArray(parsed.removed) ? parsed.removed : []).flatMap((raw) => {
    const r = (raw ?? {}) as Record<string, unknown>
    return typeof r.text === 'string' && r.text.trim() ? [{ text: r.text.trim().slice(0, 300), why: typeof r.why === 'string' ? r.why.trim().slice(0, 200) : '' }] : []
  })
  return { criteria: criteria.slice(0, MAX_CRITERIA), removed }
}

// ---------- judging a result ----------

/** Something a result's instructions ask that it doesn't do. */
export interface InstructionMiss { rule: string; why: string }

/** The judge's answer for one case. On a draft round, `verdict` is how
 * the draft's result compares with the published one's, `better` and
 * `worse` say on what, and `misses` / `publishedMisses` are what each
 * result's own instructions ask that it doesn't do. On a round of the
 * published version alone, `misses` are its result's. */
export interface CaseJudgment {
  verdict?: 'better' | 'same' | 'worse' | 'mixed'
  summary: string
  better?: string[]
  worse?: string[]
  misses: InstructionMiss[]
  publishedMisses?: InstructionMiss[]
  /** The judge gave no usable answer: nothing is known of this case. */
  judgeError?: boolean
}

const JUDGING_RULES = `- Judge substance, not wording: the same facts and decisions in other words are the same.
- A test run doesn't make calls that need approval: a result saying it would have made one counts as making it. Whether the result was delivered or sent isn't judged: the run's final reply is its result.
- Check claims about where the content came from against what the tool calls returned. A reply ending "[…cut]" was shortened for you: don't count something as missing because it isn't in what you can see.`

export const COMPARE_PROMPT = `You compare two results of an AI agent's workflow on the same inputs and the same tool replies: one made with the published instructions, one with a draft that changes them. Say whether the draft's result is better, the same, worse, or mixed (better on some things, worse on others).

- The change is what the draft means to do: where the draft's result does what its instructions now ask and the published result followed the old instructions, that is better (or the same, if the change makes no difference here), never worse.
- Worse is what the draft's result does less well on anything the change didn't mean to change: accuracy, things left out, following a rule both instructions share, clarity.
- Also list what each result's own instructions ask that it doesn't do.
${JUDGING_RULES}
- Don't let which result is shown first, or which is longer, sway you.

Reply with JSON only: {"verdict": "better" | "same" | "worse" | "mixed", "summary": "<one sentence>", "better": ["<what the draft's result does better>"], "worse": ["<what it does worse>"], "draft_misses": [{"rule": "<what the draft's instructions ask, in a few words>", "why": "<one sentence>"}], "published_misses": [<the same, for the published result against its own instructions>]}`

export const INSTRUCTIONS_PROMPT = `You check one result of an AI agent's workflow against its instructions: does it do what they ask?

${JUDGING_RULES}

Reply with JSON only: {"summary": "<one sentence>", "misses": [{"rule": "<what the instructions ask, in a few words>", "why": "<one sentence>"}]}; "misses" is empty when it does all they ask.`

type Judged = { instructions: string; outputSchema?: JsonSchema; run: CaseRun | { error: string } }

/** A run as the judge reads it: what its tools returned, then its result. */
function runForJudge(label: string, run: CaseRun | { error: string }): string {
  if ('error' in run) return `${label}: the run failed: ${run.error.slice(0, 500)}\n\n`
  const seen = trimSeen(run.seen)
  return `${label}, tools called: ${run.tools.length ? [...new Set(run.tools)].join(', ') : 'none'}\n` +
    (seen.length ? `What its tool calls returned:\n<tool_results>\n${seen.map((c) => `[${c.tool} ${JSON.stringify(c.input)}]\n${c.output}`).join('\n\n')}\n</tool_results>\n` : '') +
    `<result>\n${run.result.slice(0, 12000)}\n</result>\n\n`
}

/** A result that doesn't match its output schema misses that, checked in code. */
function schemaMiss(judged: Judged): InstructionMiss[] {
  if (!judged.outputSchema || 'error' in judged.run) return []
  const check = codeCheck(OUTPUT_SCHEMA_CRITERION, { ...judged.run, outputSchema: judged.outputSchema })
  return check && !check.pass ? [{ rule: 'Matches the output schema', why: check.reason ?? 'It doesn’t match.' }] : []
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
const instructionsFor = (instructions: string, params: Record<string, string>): string => withInputs(instructions, params).slice(0, 12000)
const inputsLine = (params: Record<string, string>): string => `The case's inputs: ${Object.keys(params).length ? JSON.stringify(params) : 'none'}\n\n`

/** One case of a draft round: the draft's result against the published
 * one's, in one judge call. A run that failed is worse than one that
 * didn't, without asking. */
export async function compareCase(judge: ModelCall, input: { params: Record<string, string>; before: Judged; after: Judged }): Promise<CaseJudgment> {
  const { before, after } = input
  if ('error' in after.run || 'error' in before.run) {
    const ok = 'error' in after.run ? before : after
    const one = 'error' in ok.run ? undefined : await judgeAgainstInstructions(judge, { params: input.params, ...ok })
    if ('error' in after.run && 'error' in before.run) return { verdict: 'same', summary: 'Both runs failed.', misses: [], publishedMisses: [] }
    if ('error' in after.run) return { verdict: 'worse', summary: `The draft's run failed: ${after.run.error.slice(0, 200)}`, worse: ['Its run failed'], misses: [], publishedMisses: one?.misses ?? [] }
    return { verdict: 'better', summary: `The published version's run failed; the draft's finished.`, better: ['Its run finished'], misses: one?.misses ?? [], publishedMisses: [], ...(one?.judgeError ? { judgeError: true } : {}) }
  }
  const content = inputsLine(input.params) +
    `The published instructions:\n<published_instructions>\n${instructionsFor(before.instructions, input.params)}\n</published_instructions>\n\n` +
    `The draft's instructions:\n<draft_instructions>\n${instructionsFor(after.instructions, input.params)}\n</draft_instructions>\n\n` +
    runForJudge('The published result', before.run) + runForJudge("The draft's result", after.run)
  try {
    const a = await askJudge(judge, COMPARE_PROMPT, content)
    const verdict = (['better', 'same', 'worse', 'mixed'] as const).find((v) => v === a.verdict)
    if (!verdict) throw new Error('The judge gave no verdict.')
    return {
      verdict,
      summary: typeof a.summary === 'string' ? a.summary.slice(0, 400) : '',
      better: textsOf(a.better),
      worse: textsOf(a.worse),
      misses: [...schemaMiss(after), ...missesOf(a.draft_misses)],
      publishedMisses: [...schemaMiss(before), ...missesOf(a.published_misses)],
    }
  } catch (err) {
    return { summary: `Couldn't judge this case: ${err instanceof Error ? err.message : String(err)}`, misses: [], judgeError: true }
  }
}

/** One case of a round of the published version alone: does its result
 * do what its instructions ask? */
export async function judgeAgainstInstructions(judge: ModelCall, input: { params: Record<string, string> } & Judged): Promise<CaseJudgment> {
  if ('error' in input.run) return { summary: `The run failed: ${input.run.error.slice(0, 200)}`, misses: [{ rule: 'Finishes its run', why: input.run.error.slice(0, 300) }] }
  const content = inputsLine(input.params) + `The instructions:\n<instructions>\n${instructionsFor(input.instructions, input.params)}\n</instructions>\n\n` + runForJudge('The result', input.run)
  try {
    const a = await askJudge(judge, INSTRUCTIONS_PROMPT, content)
    return { summary: typeof a.summary === 'string' ? a.summary.slice(0, 400) : '', misses: [...schemaMiss(input), ...missesOf(a.misses)] }
  } catch (err) {
    return { summary: `Couldn't judge this case: ${err instanceof Error ? err.message : String(err)}`, misses: [], judgeError: true }
  }
}

/** Whether its draft must pass an evaluation before it's published. */
export function setRequirePass(agentDir: string, workflowId: string, on: unknown): WorkflowEvals {
  if (typeof on !== 'boolean') throw new EvidenceError('requirePass must be true or false.')
  const evals = readEvals(agentDir, workflowId)
  const { requirePass: _was, ...rest } = evals
  writeEvals(agentDir, workflowId, on ? { ...rest, requirePass: true } : rest)
  return readEvals(agentDir, workflowId)
}

/** Where a draft stands on its eval cases, for Review and publish:
 * - `no_cases`: nothing to test it on;
 * - `untested`: never evaluated against the published version; `stale`:
 *   changed since, or cases were added since;
 * - `broken`: on some case its result is worse than the published one's,
 *   or worse on something (`mixed`), by case number in `broken`; else `passed`.
 * With how many cases came out better, the same, worse or mixed. */
export interface DraftEvalStatus {
  state: 'no_cases' | 'untested' | 'stale' | 'broken' | 'passed'
  total: number
  verdicts?: { better: number; same: number; worse: number; mixed: number; unjudged: number }
  publishedVersion?: number
  broken?: number[]
  requirePass: boolean
}

export function draftEvalStatus(evals: WorkflowEvals, draftSavedAt: string): DraftEvalStatus {
  const base = { total: evals.cases.length, requirePass: Boolean(evals.requirePass) }
  if (!evals.cases.length) return { state: 'no_cases', ...base }
  const draftRounds = evals.rounds.filter((r) => r.draft && r.mode === 'compare')
  const tested = draftRounds.find((r) => r.draft!.savedAt === draftSavedAt)
  if (!tested) return { state: draftRounds.length ? 'stale' : 'untested', ...base }
  const byCase = new Map(tested.cases.map((c) => [c.caseId, c]))
  if (evals.cases.some((c) => !byCase.has(c.id))) return { state: 'stale', ...base }
  const verdicts = { better: 0, same: 0, worse: 0, mixed: 0, unjudged: 0 }
  const broken: number[] = []
  evals.cases.forEach((c, i) => {
    const v = byCase.get(c.id)!.judgment?.verdict
    verdicts[v ?? 'unjudged']++
    if (v === 'worse' || v === 'mixed') broken.push(i + 1)
  })
  return { state: broken.length ? 'broken' : 'passed', ...base, verdicts, ...(tested.workflowVersion ? { publishedVersion: tested.workflowVersion } : {}), ...(broken.length ? { broken } : {}) }
}

/** `$name` in a criterion, as a case's input of that name; others left as written. */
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
  /** The tested version's instructions. */
  instructions: string
  /** Its output schema: a result that doesn't match it misses that. */
  outputSchema?: JsonSchema
  /** A draft round: the published version it's compared with, case by
   * case: its instructions, its results already had (the same version's
   * last round), and a run for a case with none. */
  baseline?: { instructions: string; outputSchema?: JsonSchema; reuse: Record<string, CaseRun>; runCase(c: EvalCase): Promise<CaseRun> }
  /** The workflow's model and the judge's, as "provider model". */
  model: string
  judgeLabel: string
  judge: ModelCall
  /** One test run of the tested version for this case (its inputs, and
   * the run it came from to replay). */
  runCase(c: EvalCase): Promise<CaseRun>
}

const caseRunOf = (run: CaseRun | { error: string }): Pick<EvalCaseResult, 'result' | 'error' | 'tools' | 'standIns' | 'seen'> =>
  'error' in run ? { error: run.error } : { result: run.result.slice(0, 20000), tools: [...new Set(run.tools)], ...(run.standIns?.length ? { standIns: run.standIns.slice(0, 50) } : {}), ...(run.seen?.length ? { seen: trimSeen(run.seen) } : {}) }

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
export function startEvalRound(deps: EvalRunDeps): Promise<EvalRound> {
  const evals = readEvals(deps.agentDir, deps.workflowId)
  // A round left running by a restart is over after an hour.
  if (evals.running && Date.now() - Date.parse(evals.running.startedAt) < 60 * 60 * 1000) throw new EvidenceError('The eval cases are already running.')
  if (!evals.cases.length) throw new EvidenceError('Add an eval case first: save a past run as one, from History.')
  const cases = evals.cases
  const startedAt = new Date().toISOString()
  const finished: NonNullable<EvalRunning['finished']> = []
  const progress = (more: Partial<EvalRunning> = {}): void => {
    const now = readEvals(deps.agentDir, deps.workflowId)
    writeEvals(deps.agentDir, deps.workflowId, { ...now, running: { startedAt, done: finished.length, total: cases.length, ...(deps.draft ? { draft: true } : {}), finished: [...finished], ...more } })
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
        judgment = await compareCase(deps.judge, {
          params: c.params,
          before: { instructions: baseline.instructions, ...(baseline.outputSchema ? { outputSchema: baseline.outputSchema } : {}), run: published },
          after: { instructions: deps.instructions, ...(deps.outputSchema ? { outputSchema: deps.outputSchema } : {}), run },
        })
      } else {
        progress({ current: i, stage: 'judge' })
        judgment = await judgeAgainstInstructions(deps.judge, { params: c.params, instructions: deps.instructions, ...(deps.outputSchema ? { outputSchema: deps.outputSchema } : {}), run })
      }
      results.push({ caseId: c.id, ...caseRunOf(run), judgment, ...(published ? { published: caseRunOf(published) } : {}) })
      finished.push({ ...(judgment.verdict ? { verdict: judgment.verdict } : {}), misses: judgment.misses.length, ...('error' in run ? { error: true } : {}), ...(judgment.judgeError ? { judgeError: true } : {}) })
      progress()
    }
    const round: EvalRound = {
      at: startedAt,
      mode: deps.baseline ? 'compare' : 'instructions',
      ...(deps.draft ? { draft: deps.draft } : {}),
      ...(deps.workflowVersion ? { workflowVersion: deps.workflowVersion } : {}),
      model: deps.model,
      judge: deps.judgeLabel,
      cases: results,
    }
    const { running: _done, ...rest } = readEvals(deps.agentDir, deps.workflowId)
    writeEvals(deps.agentDir, deps.workflowId, { ...rest, rounds: [round, ...rest.rounds].slice(0, MAX_ROUNDS) })
    return round
  })()
}

/** Clears a running round that stopped before it finished. */
export function stopEvalRound(agentDir: string, workflowId: string): void {
  const { running: _stopped, ...rest } = readEvals(agentDir, workflowId)
  writeEvals(agentDir, workflowId, rest)
}

// ---------- choosing cases ----------

const clip = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? flat.slice(0, max - 1) + '…' : flat
}
const shown = (v: unknown): string => clip(v === undefined ? '(none)' : typeof v === 'string' ? v : JSON.stringify(v), 80)

/** Success criteria a run suggests (the Evaluation tab's),
 * from what people corrected in it: a denial's reason, a changed
 * request, a bad result's note, a question it had to ask. */
export function suggestedCriteria(run: WorkflowRun): { kind: 'judge'; text: string }[] {
  const out: string[] = []
  for (const d of run.decisions ?? []) {
    if (!d.approved && d.reason) out.push(`Doesn’t do what a person denied before (${d.tool}): “${clip(d.reason, 160)}”`)
    if (d.approved && d.edited && d.before && d.after && typeof d.before === 'object' && typeof d.after === 'object') {
      const b = d.before as Record<string, unknown>
      const a = d.after as Record<string, unknown>
      for (const field of [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => JSON.stringify(b[k]) !== JSON.stringify(a[k])).slice(0, 2)) {
        out.push(`Gets ${field} right for ${d.tool}: a person changed it from ${shown(b[field])} to ${shown(a[field])}`)
      }
    }
  }
  if (run.feedback?.verdict === 'bad' && run.feedback.note) out.push(`Avoids what made a result bad: “${clip(run.feedback.note, 160)}”`)
  for (const answer of run.answers ?? []) out.push(`Handles this without asking: “${clip(answer.question, 120)}” (the answer was “${clip(answer.answer, 80)}”)`)
  return [...new Set(out)].slice(0, 4).map((text) => ({ kind: 'judge' as const, text: text.slice(0, 300) }))
}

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
  source?: WorkflowRun['source']
  version?: number
  preview?: string
}

/** Runs worth testing, from the given ones (any order), leaving out those
 * already cases: where a person denied or changed what it did, a result
 * marked bad, a question it had to ask, a failure; then a few typical
 * good runs with different inputs. At most `max`. */
export function evalCandidates(runs: WorkflowRun[], evals: WorkflowEvals, max = 10): EvalCandidate[] {
  const saved = new Set(evals.cases.map((c) => c.fromRun).filter(Boolean))
  const inputsOf = (r: WorkflowRun) => clip(Object.entries(r.params ?? {}).map(([k, v]) => `${k}: ${v}`).join(' · '), 120)
  const fresh = [...runs].filter((r) => !saved.has(r.run_id)).sort((a, b) => b.started_at.localeCompare(a.started_at))
  const out: EvalCandidate[] = []
  const taken = new Set<string>()
  const add = (r: WorkflowRun, why: EvalCandidate['why'], detail: string) => {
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
