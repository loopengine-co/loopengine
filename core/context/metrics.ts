// The workspace's metrics: the numbers its sources read, kept as dated
// points so agents can query a series, compare periods and forecast —
// what a note's text ("downloads 84") can't do. Only the numbers a
// metrics source picked are kept, a few points a source a day: the
// history the apps themselves forget (GitHub keeps 14 days of traffic),
// never their records.
//
// A point: metric ("npm downloads · downloads"), day, value, and for a
// breakdown the part it's about (part "news.ycombinator.com" of
// "GitHub referrers · count"). From a source's answer
// (pointsFromAnswer):
//   - a number: one point on the run's day;
//   - an object of numbers ({ hn: 3, direct: 1 }): one point per key, as parts;
//   - a list of rows with a date (npm's range, GitHub's views): one point
//     per row and number field, on the row's own day, so a new source
//     starts with the history the API still has;
//   - a list of rows without one (referrers): one point per row and
//     number field, the row's first word field as its part.
//
// One JSON line per point in <scheduler dir>/context/metrics.jsonl,
// appended; a later point for the same metric, day and part replaces an
// earlier one when read. The file is rewritten without the replaced
// lines once they are most of it.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { schedulerDir } from '../audit-store.js'
import { isSensitiveItem } from './notes.js'

export interface MetricPoint {
  metric: string
  day: string
  value: number
  /** The breakdown item it's about, when the metric has parts. */
  part?: string
  /** The note kind of the source that wrote it (who may read it). */
  kind: string
  /** True when the metric came from a Sensitive source or check. */
  sensitive?: boolean
  /** The source's name. */
  source: string
  /** When it was written (ISO). */
  at: string
}

const DAY = /^\d{4}-\d{2}-\d{2}/
const MAX_POINTS_PER_RUN = 300
const MAX_ROWS = 25

function metricsFile(): string {
  return path.join(schedulerDir(), 'context', 'metrics.jsonl')
}

const keyOf = (p: Pick<MetricPoint, 'metric' | 'day' | 'part'>) => `${p.metric}\u0000${p.day}\u0000${p.part ?? ''}`

/** Every point, a later one for the same metric, day and part replacing an earlier one. */
export function readPoints(): MetricPoint[] {
  const file = metricsFile()
  if (!existsSync(file)) return []
  const byKey = new Map<string, MetricPoint>()
  let lines = 0
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue
    lines++
    try {
      const p = JSON.parse(line) as MetricPoint
      if (typeof p.metric === 'string' && typeof p.value === 'number' && DAY.test(p.day)) byKey.set(keyOf(p), p)
    } catch {
      // A partial last line from a crash.
    }
  }
  const points = [...byKey.values()]
  if (lines > 1000 && lines > points.length * 2) writeAll(points)
  return points
}

function writeAll(points: MetricPoint[]): void {
  const file = metricsFile()
  writeFileSync(`${file}.tmp`, points.map((p) => JSON.stringify(p)).join('\n') + (points.length ? '\n' : ''))
  renameSync(`${file}.tmp`, file)
}

export function addPoints(points: MetricPoint[]): void {
  if (!points.length) return
  const file = metricsFile()
  mkdirSync(path.dirname(file), { recursive: true })
  appendFileSync(file, points.map((p) => JSON.stringify(p)).join('\n') + '\n')
}

/** Removes a metric's points (all of them, or one source's). Returns how many. */
export function deleteMetric(metric: string): number {
  const points = readPoints()
  const kept = points.filter((p) => p.metric !== metric)
  if (kept.length !== points.length) writeAll(kept)
  return points.length - kept.length
}

// ---- From a source's answer ----------------------------------------------

function asNumber(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v)
  return undefined
}

const short = (s: string, max = 80) => (s.length > max ? s.slice(0, max) : s)

// A row field's metric: "<field's metric> · <number field>", or the field's
// own when its label already says it ("downloads" of "npm · downloads").
const rowMetric = (metric: string, k: string) => (metric === k || metric.endsWith(` · ${k}`) ? metric : `${metric} · ${k}`)

/** The points a metrics source's picked field holds (see the header). */
export function pointsFromValue(metric: string, value: unknown, day: string): Omit<MetricPoint, 'kind' | 'source' | 'at'>[] {
  const n = asNumber(value)
  if (n !== undefined) return [{ metric, day, value: n }]
  if (Array.isArray(value)) {
    const rows = value.filter((r): r is Record<string, unknown> => r !== null && typeof r === 'object' && !Array.isArray(r))
    const out: Omit<MetricPoint, 'kind' | 'source' | 'at'>[] = []
    // Dated rows: the whole list is history (npm's range: up to a month).
    const dateField = rows.length ? Object.keys(rows[0]!).find((k) => typeof rows[0]![k] === 'string' && DAY.test(rows[0]![k] as string)) : undefined
    for (const row of dateField ? rows : rows.slice(0, MAX_ROWS)) {
      const rowDay = dateField && typeof row[dateField] === 'string' && DAY.test(row[dateField] as string) ? (row[dateField] as string).slice(0, 10) : undefined
      const partField = dateField ? undefined : Object.keys(row).find((k) => typeof row[k] === 'string' && asNumber(row[k]) === undefined)
      for (const [k, v] of Object.entries(row)) {
        const num = asNumber(v)
        if (num === undefined || k === partField) continue
        if (dateField) {
          if (rowDay) out.push({ metric: rowMetric(metric, k), day: rowDay, value: num })
        } else if (partField) {
          out.push({ metric: rowMetric(metric, k), day, value: num, part: short(String(row[partField])) })
        }
      }
    }
    return out
  }
  if (value !== null && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => {
      const num = asNumber(v)
      return num === undefined ? [] : [{ metric, day, value: num, part: short(k) }]
    })
  }
  return []
}

/** Records what a metrics source read: each picked field's points. */
export function recordSourcePoints(source: { name: string; noteKind: string; sensitive?: boolean; fields: { path: string; label: string }[] }, values: unknown[], day: string, now = new Date()): number {
  const at = now.toISOString()
  const sens = isSensitiveItem(source.sensitive, source.noteKind)
  const points = source.fields
    .flatMap((f, i) => pointsFromValue(`${source.name} · ${f.label}`, values[i], day))
    .slice(0, MAX_POINTS_PER_RUN)
    .map((p) => ({ ...p, kind: source.noteKind, ...(sens ? { sensitive: true } : {}), source: source.name, at }))
  addPoints(points)
  return points.length
}

// ---- Reading -------------------------------------------------------------

export interface MetricSummary {
  metric: string
  kind: string
  source: string
  /** Days with a value (the total, or the sum of its parts). */
  days: number
  from: string
  to: string
  latest: { day: string; value: number }
  /** How many parts it's broken into (0 when none). */
  parts: number
  /** With `recentDays`: its last days' values, and those days against the same number before them. */
  recent?: { day: string; value: number }[]
  change?: SeriesStats['change']
}

const readableBy = (readable?: Set<string>, allowSensitive = true) => (p: MetricPoint) =>
  (allowSensitive || !isSensitiveItem(p.sensitive, p.kind)) && (!readable || readable.has(p.kind))

/** A metric's daily values: its own (no part), or else the sum of its parts each day. */
export function dailyTotals(points: MetricPoint[]): { day: string; value: number }[] {
  const whole = points.filter((p) => p.part === undefined)
  const use = whole.length ? whole : points
  const byDay = new Map<string, number>()
  for (const p of use) byDay.set(p.day, (byDay.get(p.day) ?? 0) + p.value)
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, value]) => ({ day, value }))
}

export function listMetrics(readable?: Set<string>, recentDays?: number, allowSensitive = true): MetricSummary[] {
  const groups = new Map<string, MetricPoint[]>()
  for (const p of readPoints().filter(readableBy(readable, allowSensitive))) {
    if (!groups.has(p.metric)) groups.set(p.metric, [])
    groups.get(p.metric)!.push(p)
  }
  return [...groups.entries()]
    .map(([metric, points]) => {
      const daily = dailyTotals(points)
      const last = daily.at(-1)!
      const summary: MetricSummary = { metric, kind: points[0]!.kind, source: points[0]!.source, days: daily.length, from: daily[0]!.day, to: last.day, latest: last, parts: new Set(points.flatMap((p) => (p.part === undefined ? [] : [p.part]))).size }
      if (recentDays) {
        summary.recent = daily.slice(-recentDays)
        const change = stats(daily, 7)?.change
        if (change) summary.change = change
      }
      return summary
    })
    .sort((a, b) => a.source.localeCompare(b.source) || a.metric.localeCompare(b.metric))
}

export interface SeriesQuery {
  metric: string
  from?: string
  to?: string
  /** One part's values; "*" for the total of each part over the range. */
  part?: string
}

export interface SeriesStats {
  days: number
  total: number
  average: number
  min: { day: string; value: number }
  max: { day: string; value: number }
  /** The last `compareDays` days against the same number before them. */
  change?: { days: number; recent: number; before: number; percent: number | null }
}

function stats(daily: { day: string; value: number }[], compareDays: number): SeriesStats | undefined {
  if (!daily.length) return undefined
  const total = daily.reduce((s, p) => s + p.value, 0)
  const min = daily.reduce((a, b) => (b.value < a.value ? b : a))
  const max = daily.reduce((a, b) => (b.value > a.value ? b : a))
  const out: SeriesStats = { days: daily.length, total: round(total), average: round(total / daily.length), min, max }
  if (daily.length >= compareDays * 2) {
    const recent = daily.slice(-compareDays).reduce((s, p) => s + p.value, 0)
    const before = daily.slice(-compareDays * 2, -compareDays).reduce((s, p) => s + p.value, 0)
    out.change = { days: compareDays, recent: round(recent), before: round(before), percent: before === 0 ? null : round(((recent - before) / before) * 100) }
  }
  return out
}

const round = (n: number) => Math.round(n * 100) / 100

/** A metric's values over a range, with totals and a period comparison;
 * or, with part "*", each part's total over the range, largest first. */
export function querySeries(q: SeriesQuery, readable?: Set<string>, compareDays = 7, allowSensitive = true): { metric: string; points: { day: string; value: number }[]; stats?: SeriesStats; parts?: { part: string; total: number }[] } | undefined {
  const all = readPoints().filter((p) => p.metric === q.metric).filter(readableBy(readable, allowSensitive))
  if (!all.length) return undefined
  const inRange = all.filter((p) => (!q.from || p.day >= q.from) && (!q.to || p.day <= q.to))
  if (q.part === '*') {
    const totals = new Map<string, number>()
    for (const p of inRange) if (p.part !== undefined) totals.set(p.part, (totals.get(p.part) ?? 0) + p.value)
    return { metric: q.metric, points: dailyTotals(inRange), parts: [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 50).map(([part, total]) => ({ part, total: round(total) })) }
  }
  const chosen = q.part === undefined ? inRange : inRange.filter((p) => p.part === q.part)
  const daily = q.part === undefined ? dailyTotals(chosen) : chosen.map((p) => ({ day: p.day, value: p.value })).sort((a, b) => a.day.localeCompare(b.day))
  const s = stats(daily, compareDays)
  return { metric: q.metric, points: daily, ...(s ? { stats: s } : {}) }
}

// ---- Forecast ------------------------------------------------------------

export interface Forecast {
  metric: string
  /** Days of history it's based on. */
  basis: number
  method: string
  daily: { day: string; value: number; low: number; high: number }[]
  total: { value: number; low: number; high: number }
  caution?: string
}

const dayMs = 86_400_000
const dayIndex = (day: string) => Math.round(Date.parse(`${day.slice(0, 10)}T00:00:00Z`) / dayMs)
const dayOf = (index: number) => new Date(index * dayMs).toISOString().slice(0, 10)

/** A straight-line trend over the last 8 weeks at most, plus each
 * weekday's usual difference from it when there are two weeks or more,
 * with an 80% range from how far the past strayed from the fit. A
 * computed baseline for an agent to explain, not a prediction it makes up. */
export function forecastSeries(metric: string, daily: { day: string; value: number }[], horizon: number): Forecast | undefined {
  const history = daily.slice(-56)
  if (history.length < 7) return undefined
  const xs = history.map((p) => dayIndex(p.day))
  const ys = history.map((p) => p.value)
  const n = xs.length
  const mx = xs.reduce((a, b) => a + b, 0) / n
  const my = ys.reduce((a, b) => a + b, 0) / n
  const sxx = xs.reduce((s, x) => s + (x - mx) ** 2, 0)
  const slope = sxx ? xs.reduce((s, x, i) => s + (x - mx) * (ys[i]! - my), 0) / sxx : 0
  const fit = (x: number) => my + slope * (x - mx)
  const weekly = n >= 14
  const byWeekday = new Map<number, number[]>()
  xs.forEach((x, i) => {
    const wd = ((x % 7) + 7) % 7
    if (!byWeekday.has(wd)) byWeekday.set(wd, [])
    byWeekday.get(wd)!.push(ys[i]! - fit(x))
  })
  const season = (x: number) => {
    if (!weekly) return 0
    const r = byWeekday.get(((x % 7) + 7) % 7) ?? []
    return r.length ? r.reduce((a, b) => a + b, 0) / r.length : 0
  }
  const residuals = xs.map((x, i) => ys[i]! - fit(x) - season(x))
  const sd = Math.sqrt(residuals.reduce((s, r) => s + r * r, 0) / Math.max(1, n - 2))
  const z = 1.28
  const floor = Math.min(...ys) >= 0 ? 0 : -Infinity
  const last = xs[n - 1]!
  const out = Array.from({ length: horizon }, (_, k) => {
    const x = last + k + 1
    const v = fit(x) + season(x)
    return { day: dayOf(x), value: round(Math.max(floor, v)), low: round(Math.max(floor, v - z * sd)), high: round(Math.max(floor, v + z * sd)) }
  })
  const sum = out.reduce((s, p) => s + p.value, 0)
  // Days' errors partly cancel over a period: the range grows with its square root.
  const spread = z * sd * Math.sqrt(horizon)
  const gaps = dayIndex(history[n - 1]!.day) - dayIndex(history[0]!.day) + 1 - n
  const cautions = [
    ...(n < 28 ? [`only ${n} days of history`] : []),
    ...(gaps > 0 ? [`${gaps} missing days in the history`] : []),
    'a trend from past days: launches, campaigns or outages it does not know about will break it',
  ]
  return {
    metric,
    basis: n,
    method: weekly ? 'linear trend + weekday pattern, 80% range' : 'linear trend, 80% range',
    daily: out,
    total: { value: round(sum), low: round(Math.max(floor === 0 ? 0 : -Infinity, sum - spread)), high: round(sum + spread) },
    caution: cautions.join('; '),
  }
}
