// Targets: what "good" is for the workspace, so a problem is a gap to a
// target, not just a change. A target is a metric (core/context/metrics.ts)
// over a period — a day, a week (Monday to Sunday) or a month — at least
// or at most a value: "npm downloads at least 10,000 a week", "Cloud spend
// at most $300 a month" (a budget is an "at most" target). It may belong
// to a goal on the Goals page.
//
// Its status is computed, never typed: the period so far, projected to the
// period's end with the metric's forecast, and the last full period.
//   on_track   the projection meets it
//   at_risk    the projection misses it, but the last period met it (or
//              there was none)
//   off_track  the projection misses it and so did the last period
//   no_data    the metric has no days in this period or the last
// Days are the metrics' own (UTC dates).
//
// Kept in <scheduler dir>/context/targets.json (written to a temporary
// file, then renamed over it).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { schedulerDir } from '../audit-store.js'
import { DEFAULT_SPACE_ID, normalizeSpaceId } from '../spaces.js'
import { ContextError, isSensitiveItem } from './notes.js'
import { forecastSeries, querySeries, readPoints } from './metrics.js'

export type TargetPeriod = 'day' | 'week' | 'month'
export type TargetAggregate = 'sum' | 'average' | 'last'

export interface Target {
  id: string
  /** What people read: "Weekly npm downloads". */
  name: string
  metric: string
  /** One part of a metric with parts. */
  part?: string
  period: TargetPeriod
  /** How the period's days add up: a total (downloads, spend), an
   * average (response time), or the last day's value (stars, MRR). */
  aggregate: TargetAggregate
  direction: 'at_least' | 'at_most'
  value: number
  /** The unit people read, e.g. "$" or "downloads" (display only). */
  unit?: string
  /** The goal it belongs to (goals/<id>.json). */
  goalId?: string
  note?: string
  space?: string
  createdAt: string
  updatedAt: string
  /** Proposed by Context Builder, not yet approved: agents don't see it. */
  draft?: { by: string; reason: string }
}

export type TargetStatus = 'on_track' | 'at_risk' | 'off_track' | 'no_data'

export interface TargetView extends Target {
  status: TargetStatus
  /** The rule in words: "at least 10,000 a week (total)". */
  rule: string
  current?: { period: string; from: string; to: string; toDate: number; daysWithData: number; daysInPeriod: number; projected: number; low?: number; high?: number }
  last?: { period: string; value: number; met: boolean }
  /** How far the projection is from the target (positive = better than it). */
  margin?: number
}

const MAX_TARGETS = 100

function targetsFile(): string {
  return path.join(schedulerDir(), 'context', 'targets.json')
}

export function readTargets(): Target[] {
  const file = targetsFile()
  if (!existsSync(file)) return []
  try {
    const list = JSON.parse(readFileSync(file, 'utf8')) as unknown
    return Array.isArray(list) ? (list as Target[]) : []
  } catch {
    return []
  }
}

function writeTargets(list: Target[]): void {
  const file = targetsFile()
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, JSON.stringify(list, null, 2))
  renameSync(`${file}.tmp`, file)
}

export type TargetInput = Partial<Pick<Target, 'name' | 'metric' | 'part' | 'period' | 'aggregate' | 'direction' | 'value' | 'unit' | 'goalId' | 'note' | 'space'>>

const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)

function check(input: TargetInput, old?: Target): Omit<Target, 'id' | 'createdAt' | 'updatedAt'> {
  const pick = <K extends keyof TargetInput>(k: K) => (input[k] === undefined ? old?.[k] : input[k])
  const name = text(pick('name'), 80)
  if (!name) throw new ContextError('name is required (up to 80 characters)')
  const metric = text(pick('metric'), 200)
  if (!metric) throw new ContextError('metric is required: a name from the Metrics view')
  const period = pick('period') ?? 'week'
  if (!['day', 'week', 'month'].includes(period as string)) throw new ContextError('period must be day, week or month')
  const aggregate = pick('aggregate') ?? 'sum'
  if (!['sum', 'average', 'last'].includes(aggregate as string)) throw new ContextError('aggregate must be sum, average or last')
  const direction = pick('direction') ?? 'at_least'
  if (direction !== 'at_least' && direction !== 'at_most') throw new ContextError('direction must be at_least or at_most')
  const value = Number(pick('value'))
  if (!Number.isFinite(value)) throw new ContextError('value must be a number')
  const part = text(pick('part'), 80)
  const unit = text(pick('unit'), 20)
  const goalId = text(pick('goalId'), 80)
  if (goalId && !/^g-[a-z0-9-]+$/.test(goalId)) throw new ContextError('goalId must be a goal id (g-…)')
  const spaceId = normalizeSpaceId(pick('space'))
  const space = spaceId !== DEFAULT_SPACE_ID ? spaceId : undefined
  const note = text(pick('note'), 500)
  return { name, metric, ...(part ? { part } : {}), period: period as TargetPeriod, aggregate: aggregate as TargetAggregate, direction, value, ...(unit ? { unit } : {}), ...(goalId ? { goalId } : {}), ...(space ? { space } : {}), ...(note ? { note } : {}) }
}

/** Throws if `input` isn't a target, without saving it. */
export function checkTarget(input: TargetInput): void {
  check(input)
}

/** Creates a target; with `draft`, a proposal agents don't see until approved. */
export function createTarget(input: TargetInput, now = new Date(), draft?: { by: string; reason: string }): Target {
  const list = readTargets()
  if (list.length >= MAX_TARGETS) throw new ContextError(`a workspace can have up to ${MAX_TARGETS} targets`)
  const target: Target = { id: `tg_${randomBytes(5).toString('hex')}`, ...check(input), createdAt: now.toISOString(), updatedAt: now.toISOString(), ...(draft ? { draft: { by: draft.by.slice(0, 60), reason: draft.reason.trim().slice(0, 600) } } : {}) }
  writeTargets([...list, target])
  return target
}

/** Changes a target; a field sent as null (part, unit, goalId, note) is removed. */
export function updateTarget(id: string, patch: TargetInput | Record<string, unknown>, now = new Date()): Target | undefined {
  const list = readTargets()
  const i = list.findIndex((t) => t.id === id)
  if (i < 0) return undefined
  const old = { ...list[i]! }
  for (const k of ['part', 'unit', 'goalId', 'note'] as const) if ((patch as Record<string, unknown>)[k] === null) delete old[k]
  const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== null)) as TargetInput
  list[i] = { ...check(clean, old), id, createdAt: old.createdAt, updatedAt: now.toISOString(), ...(old.draft ? { draft: old.draft } : {}) }
  writeTargets(list)
  return list[i]
}

/** Approves a proposed target: agents see it from now on. */
export function approveTarget(id: string, now = new Date()): Target | undefined {
  const list = readTargets()
  const i = list.findIndex((t) => t.id === id)
  if (i < 0 || !list[i]!.draft) return undefined
  const { draft: _d, ...rest } = list[i]!
  list[i] = { ...rest, updatedAt: now.toISOString() }
  writeTargets(list)
  return list[i]
}

export function deleteTarget(id: string): boolean {
  const list = readTargets()
  const kept = list.filter((t) => t.id !== id)
  if (kept.length === list.length) return false
  writeTargets(kept)
  return true
}

// ---- Periods -------------------------------------------------------------

const DAY_MS = 86_400_000
const dayMs = (day: string) => Date.parse(`${day}T00:00:00Z`)
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** The period holding `day`: its label, first and last day. */
export function periodOf(period: TargetPeriod, day: string): { label: string; from: string; to: string } {
  const ms = dayMs(day)
  if (period === 'day') return { label: day, from: day, to: day }
  if (period === 'month') {
    const d = new Date(ms)
    const from = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)
    const to = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - DAY_MS
    return { label: day.slice(0, 7), from: iso(from), to: iso(to) }
  }
  const weekday = (new Date(ms).getUTCDay() + 6) % 7 // Monday = 0
  const from = ms - weekday * DAY_MS
  // ISO week number: the week holding its Thursday.
  const thursday = new Date(from + 3 * DAY_MS)
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1)
  const week = Math.floor((thursday.getTime() - yearStart) / (7 * DAY_MS)) + 1
  return { label: `${thursday.getUTCFullYear()}-W${String(week).padStart(2, '0')}`, from: iso(from), to: iso(from + 6 * DAY_MS) }
}

const daysBetween = (from: string, to: string) => Math.round((dayMs(to) - dayMs(from)) / DAY_MS) + 1
const round = (n: number) => Math.round(n * 100) / 100

function aggregate(values: number[], how: TargetAggregate): number | undefined {
  if (!values.length) return undefined
  if (how === 'last') return values[values.length - 1]
  const sum = values.reduce((a, b) => a + b, 0)
  return how === 'sum' ? sum : sum / values.length
}

const meets = (t: Pick<Target, 'direction' | 'value'>, v: number) => (t.direction === 'at_least' ? v >= t.value : v <= t.value)

export function describeRule(t: Pick<Target, 'direction' | 'value' | 'unit' | 'period' | 'aggregate'>): string {
  const v = t.value.toLocaleString('en-US')
  const amount = t.unit === '$' ? `$${v}` : `${v}${t.unit ? ` ${t.unit}` : ''}`
  const per = t.period === 'day' ? 'a day' : t.period === 'week' ? 'a week' : 'a month'
  const how = t.aggregate === 'sum' ? 'total' : t.aggregate === 'average' ? 'daily average' : 'at the end'
  return `${t.direction === 'at_least' ? 'at least' : 'at most'} ${amount} ${per} (${how})`
}

/** A target with its status, as of `today` (default: the metric's latest day). */
export function targetView(t: Target, readable?: Set<string>, today?: string, allowSensitive = true): TargetView {
  const rule = describeRule(t)
  const series = querySeries({ metric: t.metric, ...(t.part ? { part: t.part } : {}) }, readable, 7, allowSensitive)
  const points = series?.points ?? []
  if (!points.length) return { ...t, rule, status: 'no_data' }
  const asOf = today ?? points[points.length - 1]!.day
  const cur = periodOf(t.period, asOf)
  const prev = periodOf(t.period, iso(dayMs(cur.from) - DAY_MS))
  const inRange = (from: string, to: string) => points.filter((p) => p.day >= from && p.day <= to)

  const lastPoints = inRange(prev.from, prev.to)
  const lastValue = aggregate(lastPoints.map((p) => p.value), t.aggregate)
  const last = lastValue === undefined ? undefined : { period: prev.label, value: round(lastValue), met: meets(t, lastValue) }

  const curPoints = inRange(cur.from, cur.to)
  const daysInPeriod = daysBetween(cur.from, cur.to)
  let current: TargetView['current']
  if (curPoints.length) {
    const toDate = aggregate(curPoints.map((p) => p.value), t.aggregate)!
    const lastDay = curPoints[curPoints.length - 1]!.day
    const remaining = lastDay < cur.to ? daysBetween(lastDay, cur.to) - 1 : 0
    let projected = toDate
    let low: number | undefined
    let high: number | undefined
    if (remaining > 0) {
      const f = forecastSeries(t.metric, points.filter((p) => p.day <= lastDay), remaining)
      if (f) {
        const ahead = f.daily.map((d) => d.value)
        if (t.aggregate === 'sum') {
          projected = toDate + f.total.value
          low = toDate + f.total.low
          high = toDate + f.total.high
        } else if (t.aggregate === 'average') {
          projected = aggregate([...curPoints.map((p) => p.value), ...ahead], 'average')!
        } else {
          projected = ahead[ahead.length - 1]!
          low = f.daily[f.daily.length - 1]!.low
          high = f.daily[f.daily.length - 1]!.high
        }
      } else if (t.aggregate === 'sum') {
        // Under a week of history: the pace so far, carried to the end.
        projected = (toDate / curPoints.length) * daysInPeriod
      }
    }
    current = { period: cur.label, from: cur.from, to: cur.to, toDate: round(toDate), daysWithData: curPoints.length, daysInPeriod, projected: round(projected), ...(low !== undefined ? { low: round(low) } : {}), ...(high !== undefined ? { high: round(high) } : {}) }
  }

  if (!current && !last) return { ...t, rule, status: 'no_data' }
  const judged = current?.projected ?? last!.value
  const ok = meets(t, judged)
  const status: TargetStatus = ok ? 'on_track' : last && !last.met ? 'off_track' : 'at_risk'
  const margin = round(t.direction === 'at_least' ? judged - t.value : t.value - judged)
  return { ...t, rule, status, ...(current ? { current } : {}), ...(last ? { last } : {}), margin }
}

/** Every target with its status, worst first. With `readable`, a target
 * on a metric of another kind is left out (one with no points yet stays).
 * Proposed ones are left out unless `withDrafts` (the Context page). */
export function targetViews(readable?: Set<string>, today?: string, withDrafts = false, allowSensitive = true): TargetView[] {
  const order: Record<TargetStatus, number> = { off_track: 0, at_risk: 1, on_track: 2, no_data: 3 }
  const kindOf = new Map<string, { kind: string; sensitive?: boolean }>()
  if (readable || !allowSensitive) {
    for (const p of readPoints()) kindOf.set(p.metric, { kind: p.kind, sensitive: p.sensitive })
  }
  return readTargets()
    .filter((t) => withDrafts || !t.draft)
    .filter((t) => {
      const meta = kindOf.get(t.metric)
      if (!meta) return true
      if (!allowSensitive && isSensitiveItem(meta.sensitive, meta.kind)) return false
      if (readable && !readable.has(meta.kind)) return false
      return true
    })
    .map((t) => targetView(t, readable, today, allowSensitive))
    .sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name))
}

// ---- The workspace's profile ----------------------------------------------

// What the person said about their business on the Goals page
// (goals/about.json in the project; web/goals-admin.ts writes it). The
// adapter sets the project folder; the working directory until then.
let profileDir = process.cwd()

export function setProfileProject(projectDir: string): void {
  profileDir = projectDir
}

export interface WorkspaceProfile {
  about: string
  businessKind?: string
}

export function readProfile(spaceId?: string): WorkspaceProfile {
  const sid = normalizeSpaceId(spaceId)
  const primary = path.join(schedulerDir(), 'context', `profile-${sid}.json`)
  const files = sid === DEFAULT_SPACE_ID ? [primary, path.join(profileDir, 'goals', 'about.json')] : [primary]
  for (const file of files) {
    if (!existsSync(file)) continue
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
      return { about: typeof raw.about === 'string' ? raw.about : '', ...(typeof raw.businessKind === 'string' ? { businessKind: raw.businessKind } : {}) }
    } catch {}
  }
  return { about: '' }
}

export function writeSpaceProfile(spaceId: string, input: { about?: unknown; businessKind?: unknown }): WorkspaceProfile {
  const sid = normalizeSpaceId(spaceId)
  const file = path.join(schedulerDir(), 'context', `profile-${sid}.json`)
  const prev = readProfile(sid)
  const about = input.about === undefined ? prev.about : String(input.about ?? '').trim().slice(0, 2000)
  const businessKind = input.businessKind === undefined
    ? prev.businessKind
    : (typeof input.businessKind === 'string' && input.businessKind.trim() ? input.businessKind.trim().slice(0, 60) : undefined)
  const next: WorkspaceProfile = { about, ...(businessKind ? { businessKind } : {}) }
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, JSON.stringify(next, null, 2))
  renameSync(`${file}.tmp`, file)
  return next
}
