// A workflow's health (the workflow page's Health panel): how its runs
// went over the last 30 days, per workflow version and day by day, and an
// alert when a measure suddenly gets worse. Built from the runs
// (core/workflow-runs.ts: status, decisions, answers, feedback, the brief
// version each ran under) and their model calls' cost (core/usage.ts).
import { workflowVersionOf, type WorkflowRun } from '../core/workflow-runs.js'

export interface HealthNumbers {
  runs: number
  /** Finished, done or failed. */
  finished: number
  failed: number
  /** Approvals decided: approved (of which changed first) or denied. */
  approved: number
  changed: number
  denied: number
  /** Questions answered in its runs. */
  questions: number
  /** Feedback on results: how many, used unedited, bad. */
  feedback: number
  unedited: number
  bad: number
  /** Middle start-to-finish time of finished runs. */
  medianMs?: number
  /** Mean cost of the runs whose every model call has a price, and how
   * many runs that is. */
  costPerRunUsd?: number
  pricedRuns: number
}

export interface HealthVersion extends HealthNumbers {
  /** The workflow version, or null for runs from before versions. */
  version: number | null
  /** Its first and last run in the period. */
  from: string
  to: string
}

export interface HealthDay {
  /** YYYY-MM-DD, UTC. */
  date: string
  runs: number
  failed: number
  decided: number
  /** Denied or changed before approving. */
  overruled: number
}

export type HealthMeasure = 'failure' | 'overruled' | 'bad-feedback'

export interface HealthAlert {
  measure: HealthMeasure
  /** In words, for the panel and the messaging app. */
  text: string
  recent: number
  before: number
}

export interface WorkflowHealth {
  days: number
  since: string
  total: HealthNumbers
  versions: HealthVersion[]
  daily: HealthDay[]
  alerts: HealthAlert[]
}

const DAY = 24 * 60 * 60 * 1000

/** Each run's cost in US dollars, where known. */
export type RunCosts = Map<string, number>

function numbers(runs: WorkflowRun[], costs: RunCosts): HealthNumbers {
  const finished = runs.filter((r) => r.status === 'done' || r.status === 'error')
  const decisions = runs.flatMap((r) => r.decisions ?? [])
  const feedback = runs.flatMap((r) => (r.feedback ? [r.feedback] : []))
  const times = finished.filter((r) => r.finished_at).map((r) => Date.parse(r.finished_at!) - Date.parse(r.started_at)).sort((a, b) => a - b)
  const priced = runs.filter((r) => costs.has(r.run_id))
  return {
    runs: runs.length,
    finished: finished.length,
    failed: finished.filter((r) => r.status === 'error').length,
    approved: decisions.filter((d) => d.approved).length,
    changed: decisions.filter((d) => d.approved && d.edited).length,
    denied: decisions.filter((d) => !d.approved).length,
    questions: runs.reduce((n, r) => n + (r.answers?.length ?? 0), 0),
    feedback: feedback.length,
    unedited: feedback.filter((f) => f.edit === 'none' && f.verdict !== 'bad').length,
    bad: feedback.filter((f) => f.verdict === 'bad').length,
    ...(times.length ? { medianMs: times[Math.floor((times.length - 1) / 2)] } : {}),
    pricedRuns: priced.length,
    ...(priced.length ? { costPerRunUsd: priced.reduce((n, r) => n + costs.get(r.run_id)!, 0) / priced.length } : {}),
  }
}

const rate = (part: number, whole: number) => (whole ? part / whole : 0)
const pct = (r: number) => `${Math.round(r * 100)}%`

/** The last 7 days against the 23 before them: an alert when a rate at
 * least doubled, reached 20%, and rests on at least 5 cases. */
export function healthAlerts(runs: WorkflowRun[], now = Date.now()): HealthAlert[] {
  const cut = new Date(now - 7 * DAY).toISOString()
  const recent = runs.filter((r) => r.started_at >= cut)
  const before = runs.filter((r) => r.started_at < cut)
  const alerts: HealthAlert[] = []
  const check = (measure: HealthMeasure, of: (rs: WorkflowRun[]) => { part: number; whole: number }, text: (now: string, then: string) => string) => {
    const a = of(recent)
    const b = of(before)
    const r = rate(a.part, a.whole)
    const was = rate(b.part, b.whole)
    if (a.whole >= 5 && r >= 0.2 && (b.whole === 0 ? false : r >= 2 * was)) alerts.push({ measure, text: text(pct(r), pct(was)), recent: r, before: was })
  }
  const finished = (rs: WorkflowRun[]) => rs.filter((r) => r.status === 'done' || r.status === 'error')
  check('failure', (rs) => ({ part: finished(rs).filter((r) => r.status === 'error').length, whole: finished(rs).length }), (n, t) => `${n} of runs failed in the last 7 days, up from ${t}.`)
  check('overruled', (rs) => {
    const ds = rs.flatMap((r) => r.decisions ?? [])
    return { part: ds.filter((d) => !d.approved || d.edited).length, whole: ds.length }
  }, (n, t) => `People denied or changed ${n} of its requests in the last 7 days, up from ${t}.`)
  check('bad-feedback', (rs) => {
    const fs = rs.flatMap((r) => (r.feedback ? [r.feedback] : []))
    return { part: fs.filter((f) => f.verdict === 'bad').length, whole: fs.length }
  }, (n, t) => `${n} of its results were marked bad in the last 7 days, up from ${t}.`)
  return alerts
}

/** The workflow's health over the last `days` days, from its runs in
 * that period (any order) and each run's cost where known. */
export function workflowHealth(runs: WorkflowRun[], costs: RunCosts, options: { days?: number; now?: number } = {}): WorkflowHealth {
  const days = options.days ?? 30
  const now = options.now ?? Date.now()
  const since = new Date(now - days * DAY).toISOString()
  const inPeriod = runs.filter((r) => r.started_at >= since).sort((a, b) => a.started_at.localeCompare(b.started_at))

  const byVersion = new Map<number | null, WorkflowRun[]>()
  for (const r of inPeriod) {
    const v = workflowVersionOf(r) ?? null
    byVersion.set(v, [...(byVersion.get(v) ?? []), r])
  }
  const versions = [...byVersion.entries()]
    .map(([version, rs]) => ({ version, from: rs[0].started_at, to: rs.at(-1)!.started_at, ...numbers(rs, costs) }))
    .sort((a, b) => b.from.localeCompare(a.from))

  const daily: HealthDay[] = []
  for (let d = days - 1; d >= 0; d--) {
    const date = new Date(now - d * DAY).toISOString().slice(0, 10)
    const rs = inPeriod.filter((r) => r.started_at.slice(0, 10) === date)
    const ds = rs.flatMap((r) => r.decisions ?? [])
    daily.push({ date, runs: rs.length, failed: rs.filter((r) => r.status === 'error').length, decided: ds.length, overruled: ds.filter((x) => !x.approved || x.edited).length })
  }

  return { days, since, total: numbers(inPeriod, costs), versions, daily, alerts: healthAlerts(inPeriod, now) }
}

// ---------- after a Self-Improve publish ----------

/** What a Self-Improve version was published to fix, to watch it by: a
 * tool's actions people kept denying or changing, a question runs kept
 * asking, results marked bad or rewritten, or, for a rule asked to be
 * remembered (or no one pattern), flagged runs in general. */
export type ImprovementFocus =
  | { kind: 'tool'; tool: string }
  | { kind: 'question'; question: string }
  | { kind: 'results' }
  | { kind: 'general' }

/** A Self-Improve draft published as `version`, replacing `previousVersion`
 * (the one to restore if it got worse). */
export interface ImprovementWatch {
  version: number
  previousVersion: number
  publishedAt: string
  summary: string
  focus: ImprovementFocus
  /** Published without a person (auto-publish): a regression rolls it
   * back on its own, then says so. */
  auto?: boolean
  /** A regression was already reported (Inbox and chat), once. */
  alerted?: boolean
  /** Someone dismissed its verdict. */
  dismissed?: boolean
}

export type ImprovementStatus = 'watching' | 'improved' | 'unchanged' | 'regressed'

/** How a Self-Improve version is doing against the one it replaced. */
export interface ImprovementOutcome {
  status: ImprovementStatus
  /** In a line, for the banner and the messaging app. */
  text: string
  version: number
  previousVersion: number
  /** Finished runs of each. */
  runs: number
  previousRuns: number
  /** The rate watched (the focus, or what got worse), each version. */
  rate?: number
  previousRate?: number
}

/** Runs of the new version before its regressions are judged. */
export const REGRESSION_MIN_RUNS = 3
/** Runs (or days) before a fix is judged. */
export const CONFIRM_MIN_RUNS = 5

/** The focus of what people flagged (FeedbackReadiness's signals): the
 * tool with the most runs denied or changed, a question runs kept asking,
 * results, or general. */
export function improvementFocus(signals: { kind: string; runId: string; tool?: string; note?: string; remember?: boolean }[]): ImprovementFocus {
  const byTool = new Map<string, Set<string>>()
  for (const s of signals) if (s.tool && (s.kind === 'action_changed' || s.kind === 'action_denied')) byTool.set(s.tool, (byTool.get(s.tool) ?? new Set()).add(s.runId))
  const tool = [...byTool].sort((a, b) => b[1].size - a[1].size)[0]
  if (tool && tool[1].size >= 2) return { kind: 'tool', tool: tool[0] }
  const question = signals.find((s) => s.kind === 'question_repeated' && s.note)
  if (question) return { kind: 'question', question: question.note! }
  if (signals.some((s) => s.remember)) return { kind: 'general' }
  if (signals.filter((s) => s.kind === 'result_needs_work' || s.kind === 'result_changed' || s.kind === 'note').length >= 2) return { kind: 'results' }
  return tool ? { kind: 'tool', tool: tool[0] } : { kind: 'general' }
}

const questionKey = (q: string) => q.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Whether a run shows the focus. */
function shows(run: WorkflowRun, focus: ImprovementFocus): boolean {
  const overruled = (tool?: string) => (run.decisions ?? []).some((d) => (!tool || d.tool === tool) && (!d.approved || d.edited))
  const f = run.feedback
  const badResult = Boolean(f && (f.verdict === 'bad' || f.edit === 'heavy'))
  if (focus.kind === 'tool') return overruled(focus.tool)
  if (focus.kind === 'question') return (run.answers ?? []).some((a) => questionKey(a.question) === questionKey(focus.question))
  if (focus.kind === 'results') return badResult
  // Flagged at all: a result marked bad or changed, a note not on a good
  // one, something asked to be remembered, an action overruled.
  return badResult || Boolean(f && (f.edit === 'light' || f.remember || (f.note && f.verdict !== 'good'))) || overruled()
}

function focusLabel(focus: ImprovementFocus): string {
  return focus.kind === 'tool' ? `${focus.tool} overrides`
    : focus.kind === 'question' ? `runs asking "${focus.question.length > 60 ? focus.question.slice(0, 59) + '…' : focus.question}"`
    : focus.kind === 'results' ? 'results marked bad or rewritten'
    : 'flagged runs'
}

/** How the watched version is doing against the one it replaced, from
 * both versions' runs. Got worse is checked as soon as it has
 * REGRESSION_MIN_RUNS finished runs: failures, overruled actions or bad
 * results at 25% or more, and at least double or 15 points above the
 * version before. Fixed or not is judged once it has CONFIRM_MIN_RUNS
 * finished runs, or has run `settleDays`: improved when the focus's rate
 * fell by half or to none; unchanged when it didn't; watching until then. */
export function improvementOutcome(runs: WorkflowRun[], watch: ImprovementWatch, now = Date.now(), settleDays = 3): ImprovementOutcome {
  const finished = (v: number) => runs.filter((r) => workflowVersionOf(r) === v && (r.status === 'done' || r.status === 'error'))
  const curr = finished(watch.version)
  const prev = finished(watch.previousVersion)
  const base = { version: watch.version, previousVersion: watch.previousVersion, runs: curr.length, previousRuns: prev.length }
  const share = (rs: WorkflowRun[], test: (r: WorkflowRun) => boolean) => (rs.length ? rs.filter(test).length / rs.length : 0)
  const v = `v${watch.version}`
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
  if (curr.length >= REGRESSION_MIN_RUNS) {
    const measures: [string, (r: WorkflowRun) => boolean][] = [
      ['failures', (r) => r.status === 'error'],
      ['overruled actions', (r) => (r.decisions ?? []).some((d) => !d.approved || d.edited)],
      ['results marked bad', (r) => r.feedback?.verdict === 'bad'],
    ]
    for (const [name, test] of measures) {
      const r = share(curr, test)
      const p = share(prev, test)
      if (r >= 0.25 && (r >= 2 * p || r >= p + 0.15)) {
        return { status: 'regressed', ...base, rate: r, previousRate: p, text: `${v} got worse: ${name} jumped ${pct(p)} → ${pct(r)} (${plural(curr.length, 'run')}).` }
      }
    }
  }
  const r = share(curr, (run) => shows(run, watch.focus))
  const p = share(prev, (run) => shows(run, watch.focus))
  const age = (now - Date.parse(watch.publishedAt)) / DAY
  const label = focusLabel(watch.focus)
  if (curr.length && (curr.length >= CONFIRM_MIN_RUNS || age >= settleDays)) {
    if (r === 0 || (p > 0 && r <= p / 2)) return { status: 'improved', ...base, rate: r, previousRate: p, text: `${v} fixed it: ${label} dropped ${pct(p)} → ${pct(r)} (${plural(curr.length, 'run')}).` }
    return { status: 'unchanged', ...base, rate: r, previousRate: p, text: `${v} hasn't reduced ${label} yet (${pct(p)} → ${pct(r)}, ${plural(curr.length, 'run')}).` }
  }
  return { status: 'watching', ...base, rate: r, previousRate: p, text: `Watching ${v} (${plural(curr.length, 'run')} so far): checking ${label}.` }
}
