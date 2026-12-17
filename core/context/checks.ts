// Checks: rules that look for money leaking and work slipping in a
// business system's records (core/context/records.ts), on a schedule, with no
// model involved — so "you could save $1,200" is computed, not guessed.
// Each check reads one records source and writes what it found as a note
// (kind "check"), with the estimated amount and the rows behind it, and
// keeps its count and amount as metrics, so a leak shows as a trend.
//
//   duplicates  the same keys (vendor, amount…) more than once within a
//               few days: the extra copies' amount
//   unused      rows whose last use is older than N days (seats, licences,
//               subscriptions): their cost each, or a cost field
//   increases   a key's latest charge above its one before, by more than a
//               percentage: the difference
//   recurring   keys charged in two or more different months (what the
//               business pays for every month): each one's latest charge
//   over_limit  rows breaking a rule (a refund over 200, a discount over
//               20%): their amount
//
// Kept in <scheduler dir>/context/checks.json.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { schedulerDir } from '../audit-store.js'
import { addNote, ContextError, isSensitiveItem, readNotes, updateNote, type ContextNote } from './notes.js'
import { addPoints } from './metrics.js'
import { asNumber, matches, pick, valueAtPath, type Row, type Where } from './records.js'
import { nextTimeOfDay, parseTimeOfDay, workspaceTimeZone } from '../time-zone.js'
import { getSource, sourceRows } from './sources.js'

export const CHECK_TYPES = ['duplicates', 'unused', 'increases', 'recurring', 'over_limit'] as const
export type CheckType = (typeof CHECK_TYPES)[number]

export interface Check {
  id: string
  name: string
  type: CheckType
  /** The records source it reads (core/context/sources.ts). */
  sourceId: string
  /** The rows' fields it uses. */
  amountField?: string
  dateField?: string
  /** duplicates: the fields copies share; increases/recurring: the one key (vendor, plan). */
  keyFields?: string[]
  /** The fields shown for each row found (an id, an email, a link). */
  showFields?: string[]
  /** duplicates: how close in time copies are (default 3). unused: idle for (default 30). */
  days?: number
  /** increases: the smallest rise that counts, in percent (default 10). */
  percent?: number
  /** unused: what each unused row costs a month, when no amount field says. */
  costEach?: number
  /** over_limit: the rule a row breaks. */
  where?: Where[]
  /** How far back it reads, in days (default 90): an API's date range. */
  lookbackDays?: number
  /** The currency or unit amounts are in, for the note ("$"). */
  unit?: string
  every: '1d' | '7d'
  /** The time of day it runs, in the workspace's time zone. */
  at: string
  enabled: boolean
  createdAt: string
  updatedAt: string
  nextRunAt?: string
  lastRun?: CheckRun
  /** Proposed by Context Builder, not yet approved: it never runs. */
  draft?: { by: string; reason: string; preview?: string }
}

export interface CheckFinding {
  /** One line: what it is. */
  label: string
  amount: number
  rows: Row[]
}

export interface CheckRun {
  at: string
  ok: boolean
  error?: string
  found?: number
  amount?: number
  noteId?: string
  text?: string
}

const MAX_CHECKS = 50

function checksFile(): string {
  return path.join(schedulerDir(), 'context', 'checks.json')
}

export function readChecks(): Check[] {
  const file = checksFile()
  if (!existsSync(file)) return []
  try {
    const list = JSON.parse(readFileSync(file, 'utf8')) as unknown
    return Array.isArray(list) ? (list as Check[]) : []
  } catch {
    return []
  }
}

function writeChecks(list: Check[]): void {
  const file = checksFile()
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, JSON.stringify(list, null, 2))
  renameSync(`${file}.tmp`, file)
}

export function getCheck(id: string): Check | undefined {
  return readChecks().find((c) => c.id === id)
}

export type CheckInput = Partial<Omit<Check, 'id' | 'createdAt' | 'updatedAt' | 'nextRunAt' | 'lastRun'>>

const field = (v: unknown, what: string) => {
  const f = String(v ?? '').trim()
  if (!f || f.length > 120) throw new ContextError(`${what} is required: a field of the rows`)
  return f
}
const optionalField = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : undefined)
const fieldList = (v: unknown, what: string, required: boolean) => {
  const list = Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean).slice(0, 10) : []
  if (required && !list.length) throw new ContextError(`${what} is required: one or more fields of the rows`)
  return list.length ? list : undefined
}
const positive = (v: unknown, what: string) => {
  if (v === undefined || v === null || v === '') return undefined
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) throw new ContextError(`${what} must be a positive number`)
  return n
}

function checkInput(input: CheckInput, old?: Check): Omit<Check, 'id' | 'createdAt' | 'updatedAt'> {
  const get = <K extends keyof CheckInput>(k: K) => (input[k] === undefined ? old?.[k] : input[k])
  const name = String(get('name') ?? '').trim()
  if (!name || name.length > 80) throw new ContextError('name is required (up to 80 characters)')
  const type = get('type') as CheckType
  if (!CHECK_TYPES.includes(type)) throw new ContextError(`type must be one of ${CHECK_TYPES.join(', ')}`)
  const sourceId = String(get('sourceId') ?? '')
  if (!/^src_[a-f0-9]+$/.test(sourceId)) throw new ContextError('sourceId must be a records source')
  const every = (get('every') ?? '7d') as Check['every']
  if (every !== '1d' && every !== '7d') throw new ContextError('every must be 1d or 7d')
  const at = String(get('at') ?? '07:00')
  if (!parseTimeOfDay(at)) throw new ContextError('at must be a time of day, like 07:00')
  const out: Omit<Check, 'id' | 'createdAt' | 'updatedAt'> = { name, type, sourceId, every, at, enabled: get('enabled') !== false, ...(old?.nextRunAt ? { nextRunAt: old.nextRunAt } : {}), ...(old?.lastRun ? { lastRun: old.lastRun } : {}) }
  const amount = optionalField(get('amountField'))
  const date = optionalField(get('dateField'))
  if (type === 'duplicates') {
    out.keyFields = fieldList(get('keyFields'), 'keyFields', true)
    if (amount) out.amountField = amount
    if (date) out.dateField = date
    out.days = positive(get('days'), 'days') ?? 3
  } else if (type === 'unused') {
    out.dateField = field(date, 'dateField (when each was last used)')
    if (amount) out.amountField = amount
    const each = positive(get('costEach'), 'costEach')
    if (each !== undefined) out.costEach = each
    out.days = positive(get('days'), 'days') ?? 30
  } else if (type === 'increases' || type === 'recurring') {
    out.keyFields = fieldList(get('keyFields'), 'keyFields', true)!.slice(0, 1)
    out.amountField = field(amount, 'amountField')
    out.dateField = field(date, 'dateField')
    if (type === 'increases') out.percent = positive(get('percent'), 'percent') ?? 10
  } else {
    const where = get('where')
    if (!Array.isArray(where) || !where.length) throw new ContextError('where is required: the rule a row breaks, e.g. [{ field: "amount", op: ">", value: 200 }]')
    out.where = (where as Where[]).slice(0, 5).map((w) => ({ field: field(w.field, 'where.field'), op: w.op, ...(w.value !== undefined ? { value: w.value } : {}) }))
    if (amount) out.amountField = amount
  }
  const show = fieldList(get('showFields'), 'showFields', false)
  if (show) out.showFields = show
  const lookback = positive(get('lookbackDays'), 'lookbackDays')
  out.lookbackDays = Math.min(lookback ?? 90, 400)
  const unit = optionalField(get('unit'))
  if (unit) out.unit = unit.slice(0, 10)
  return out
}

function nextRun(check: Pick<Check, 'at' | 'every'>, nowMs: number): string {
  const at = parseTimeOfDay(check.at)!
  // Weekly checks run on Mondays, before the week's review.
  return new Date(nextTimeOfDay(at, nowMs, workspaceTimeZone(), check.every === '7d' ? 1 : undefined)).toISOString()
}

/** The check `input` would make, checked, without saving it. */
export function checkCheck(input: CheckInput): void {
  checkInput(input)
}

/** Creates a check; with `draft`, a proposal that stays off until approved. */
export function createCheck(input: CheckInput, now = new Date(), draft?: { by: string; reason: string; preview?: string }): Check {
  const list = readChecks()
  if (list.length >= MAX_CHECKS) throw new ContextError(`a workspace can have up to ${MAX_CHECKS} checks`)
  const check: Check = {
    id: `ck_${randomBytes(5).toString('hex')}`,
    ...checkInput(input),
    ...(draft ? { enabled: false, draft: { by: draft.by.slice(0, 60), reason: draft.reason.trim().slice(0, 600), ...(draft.preview ? { preview: draft.preview.slice(0, 1000) } : {}) } } : {}),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  }
  check.nextRunAt = check.enabled ? nextRun(check, now.getTime()) : undefined
  writeChecks([...list, check])
  return check
}

export function updateCheck(id: string, patch: CheckInput, now = new Date()): Check | undefined {
  const list = readChecks()
  const i = list.findIndex((c) => c.id === id)
  if (i < 0) return undefined
  const old = list[i]!
  const next: Check = { ...checkInput(patch, old), id, createdAt: old.createdAt, updatedAt: now.toISOString(), ...(old.draft ? { draft: old.draft, enabled: false } : {}) }
  next.nextRunAt = next.enabled ? nextRun(next, now.getTime()) : undefined
  list[i] = next
  writeChecks(list)
  return next
}

/** Approves a proposed check: it turns on and runs at its next time. */
export function approveCheck(id: string, now = new Date()): Check | undefined {
  const list = readChecks()
  const i = list.findIndex((c) => c.id === id)
  if (i < 0 || !list[i]!.draft) return undefined
  const { draft: _d, ...rest } = list[i]!
  const next: Check = { ...rest, enabled: true, updatedAt: now.toISOString() }
  next.nextRunAt = nextRun(next, now.getTime())
  list[i] = next
  writeChecks(list)
  return next
}

export function deleteCheck(id: string): boolean {
  const list = readChecks()
  const kept = list.filter((c) => c.id !== id)
  if (kept.length === list.length) return false
  writeChecks(kept)
  return true
}

export function nextCheckWakeAt(): string | undefined {
  return readChecks()
    .filter((c) => c.enabled && c.nextRunAt)
    .map((c) => c.nextRunAt!)
    .sort()[0]
}

// ---- Finding -------------------------------------------------------------

const DAY_MS = 86_400_000
const round = (n: number) => Math.round(n * 100) / 100

function timeOf(row: Row, f?: string): number | undefined {
  if (!f) return undefined
  const v = valueAtPath(row, f)
  if (typeof v === 'number') return v > 1e12 ? v : v > 1e9 ? v * 1000 : undefined
  if (typeof v !== 'string' || !v.trim()) return undefined
  const t = Date.parse(v)
  return Number.isNaN(t) ? undefined : t
}

const amountOf = (row: Row, f?: string) => (f ? asNumber(valueAtPath(row, f)) ?? 0 : 0)
const keyOf = (row: Row, fields: string[]) => {
  const parts = fields.map((f) => String(valueAtPath(row, f) ?? '').trim())
  return parts.every(Boolean) ? parts.join(' · ') : undefined
}
const monthOf = (t: number) => new Date(t).toISOString().slice(0, 7)

/** What a check finds in rows, biggest amount first. */
export function findIssues(check: Check, rows: Row[], now = Date.now()): CheckFinding[] {
  const show = (r: Row) => pick(r, check.showFields ?? [...(check.keyFields ?? []), ...(check.dateField ? [check.dateField] : []), ...(check.amountField ? [check.amountField] : [])])
  const findings: CheckFinding[] = []
  if (check.type === 'duplicates') {
    const groups = new Map<string, Row[]>()
    for (const r of rows) {
      const k = keyOf(r, check.keyFields!)
      if (!k) continue
      if (!groups.has(k)) groups.set(k, [])
      groups.get(k)!.push(r)
    }
    const window = (check.days ?? 3) * DAY_MS
    for (const [k, group] of groups) {
      if (group.length < 2) continue
      // Copies close in time: split into clusters where consecutive rows sit
      // within `window` so separate incidents (e.g. Jan and Mar) don't merge.
      const clusters: Row[][] = []
      if (check.dateField) {
        const dated = group
          .map((row) => ({ row, t: timeOf(row, check.dateField) }))
          .filter((x): x is { row: Row; t: number } => x.t !== undefined)
          .sort((a, b) => a.t - b.t)
        let cur: { row: Row; t: number }[] = []
        for (const item of dated) {
          if (cur.length && item.t - cur[cur.length - 1]!.t > window) {
            if (cur.length >= 2) clusters.push(cur.map((x) => x.row))
            cur = [item]
          } else {
            cur.push(item)
          }
        }
        if (cur.length >= 2) clusters.push(cur.map((x) => x.row))
      } else {
        clusters.push(group)
      }
      for (const cluster of clusters) {
        const extra = cluster.slice(1).reduce((s, r) => s + amountOf(r, check.amountField), 0)
        findings.push({ label: `${k}: ${cluster.length} times`, amount: round(extra), rows: cluster.slice(0, 5).map(show) })
      }
    }
  } else if (check.type === 'unused') {
    const cutoff = now - (check.days ?? 30) * DAY_MS
    for (const r of rows) {
      const t = timeOf(r, check.dateField)
      if (t !== undefined && t >= cutoff) continue
      const cost = check.amountField ? amountOf(r, check.amountField) : check.costEach ?? 0
      findings.push({ label: t === undefined ? 'never used' : `last used ${new Date(t).toISOString().slice(0, 10)}`, amount: round(cost), rows: [show(r)] })
    }
  } else if (check.type === 'increases' || check.type === 'recurring') {
    const byKey = new Map<string, Row[]>()
    for (const r of rows) {
      if (timeOf(r, check.dateField) === undefined) continue
      const k = keyOf(r, check.keyFields!)
      if (!k) continue
      if (!byKey.has(k)) byKey.set(k, [])
      byKey.get(k)!.push(r)
    }
    for (const [k, group] of byKey) {
      const sorted = group.sort((a, b) => timeOf(a, check.dateField)! - timeOf(b, check.dateField)!)
      const last = sorted[sorted.length - 1]!
      const lastAmount = amountOf(last, check.amountField)
      if (check.type === 'recurring') {
        const months = new Set(sorted.map((r) => monthOf(timeOf(r, check.dateField)!)))
        if (months.size >= 2) findings.push({ label: `${k}: charged in ${months.size} months, latest ${money(lastAmount, check.unit)}`, amount: round(lastAmount), rows: [show(last)] })
        continue
      }
      if (sorted.length < 2) continue
      const before = amountOf(sorted[sorted.length - 2]!, check.amountField)
      if (before > 0 && lastAmount > before * (1 + (check.percent ?? 10) / 100)) {
        findings.push({ label: `${k}: ${money(before, check.unit)} → ${money(lastAmount, check.unit)} (+${Math.round(((lastAmount - before) / before) * 100)}%)`, amount: round(lastAmount - before), rows: [show(sorted[sorted.length - 2]!), show(last)] })
      }
    }
  } else {
    for (const r of rows) if (check.where!.every((w) => matches(r, w, now))) findings.push({ label: 'breaks the rule', amount: round(amountOf(r, check.amountField)), rows: [show(r)] })
  }
  return findings.sort((a, b) => b.amount - a.amount)
}

const VERB: Record<CheckType, string> = {
  duplicates: 'duplicated',
  unused: 'unused',
  increases: 'price rises',
  recurring: 'recurring charges',
  over_limit: 'over the limit',
}

const CURRENCY = ['$', '€', '£', '¥']

function money(n: number, unit?: string): string {
  const cents = unit && CURRENCY.includes(unit) && !Number.isInteger(n)
  const v = n.toLocaleString('en-US', cents ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 2 })
  return unit && CURRENCY.includes(unit) ? `${unit}${v}` : `${v}${unit ? ` ${unit}` : ''}`
}

/** A check's note: how many and how much, then the biggest few. */
export function checkText(check: Check, findings: CheckFinding[], fetched: number): string {
  const total = round(findings.reduce((s, f) => s + f.amount, 0))
  if (!findings.length) return `${check.name}: nothing ${VERB[check.type]} in ${fetched} rows.`
  const what = check.type === 'recurring' ? `${findings.length} recurring, ${money(total, check.unit)} a month at their latest charge` : `${findings.length} ${VERB[check.type]}${total ? `, about ${money(total, check.unit)}${check.type === 'unused' ? ' a month' : ''}` : ''}`
  const top = findings.slice(0, 5).map((f) => `${f.label}${f.amount && check.type !== 'recurring' ? ` (${money(f.amount, check.unit)})` : ''}`)
  const text = `${check.name}: ${what}, in ${fetched} rows. ${top.join('; ')}${findings.length > 5 ? `; and ${findings.length - 5} more` : ''}.`
  return text.length > 1000 ? `${text.slice(0, 999)}…` : text
}

/** Today's note from this check, if any (a re-run updates it). */
function noteFor(check: Check, day: string): ContextNote | undefined {
  return readNotes().find((n) => n.date === day && n.about.includes(`check:${check.id}`))
}

function record(id: string, run: CheckRun, nextRunAt: string | undefined): void {
  const list = readChecks()
  const i = list.findIndex((c) => c.id === id)
  if (i < 0) return
  list[i] = { ...list[i]!, lastRun: run, ...(nextRunAt === undefined ? {} : { nextRunAt }) }
  writeChecks(list)
}

/** Rows for a check: its source's, over its lookback. */
export type CheckRows = (check: Check, range: { from: string; to: string }) => Promise<{ rows: Row[]; truncated?: string }>

/** A check's rows from its records source, read now (core/context/sources.ts). */
export const sourceCheckRows: CheckRows = async (check, range) => {
  const source = getSource(check.sourceId)
  if (!source || source.mode !== 'records') throw new Error('its records source was removed')
  if (source.draft) throw new Error('its records source is waiting for approval (Context, Overview)')
  return sourceRows(source, range)
}

/** Runs a check: reads its rows, finds, writes (or updates) today's note,
 * and keeps its count and amount as metrics. Never throws. */
export async function runCheck(id: string, rowsFor: CheckRows, now = new Date()): Promise<CheckRun & { findings?: CheckFinding[] }> {
  const check = getCheck(id)
  if (!check) return { at: now.toISOString(), ok: false, error: 'no such check' }
  const nextRunAt = check.enabled ? nextRun(check, now.getTime() + 60_000) : undefined
  const day = now.toISOString().slice(0, 10)
  const range = { from: new Date(now.getTime() - ((check.lookbackDays ?? 90) - 1) * DAY_MS).toISOString().slice(0, 10), to: day }
  let run: CheckRun & { findings?: CheckFinding[] }
  try {
    const { rows, truncated } = await rowsFor(check, range)
    const findings = findIssues(check, rows, now.getTime())
    const amount = round(findings.reduce((s, f) => s + f.amount, 0))
    const text = checkText(check, findings, rows.length) + (truncated ? ` (Read only part: ${truncated}.)` : '')
    const about = [`check:${check.id}`]
    const existing = noteFor(check, day)
    const src = getSource(check.sourceId)
    const sens = src ? isSensitiveItem(src.sensitive, src.noteKind) : false
    const sensField = sens ? { sensitive: true } : {}
    const note = existing
      ? updateNote(existing.id, { text, about, ...sensField })!
      : addNote({ kind: 'check', text, about, date: day, ...sensField }, check.name)
    addPoints([
      { metric: `${check.name} · found`, day, value: findings.length, kind: 'check', ...sensField, source: check.name, at: now.toISOString() },
      { metric: `${check.name} · amount`, day, value: amount, kind: 'check', ...sensField, source: check.name, at: now.toISOString() },
    ])
    run = { at: now.toISOString(), ok: true, found: findings.length, amount, noteId: note.id, text, findings: findings.slice(0, 20) }
  } catch (err) {
    run = { at: now.toISOString(), ok: false, error: err instanceof Error ? err.message : String(err) }
  }
  const { findings: _f, ...kept } = run
  record(check.id, kept, nextRunAt)
  return run
}

let ticking = false

/** Runs every enabled check that's due, one after another. */
export async function tickChecks(rowsFor: CheckRows, now = new Date()): Promise<string[]> {
  if (ticking) return []
  ticking = true
  try {
    const due = readChecks().filter((c) => c.enabled && c.nextRunAt && Date.parse(c.nextRunAt) <= now.getTime())
    for (const c of due) await runCheck(c.id, rowsFor, now)
    return due.map((c) => c.id)
  } finally {
    ticking = false
  }
}
