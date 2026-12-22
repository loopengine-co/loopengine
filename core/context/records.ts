// Records: the rows of a business system — payments, invoices,
// subscriptions, seats, tickets, tasks — read when an agent asks a
// question, never kept. A records source (core/context/sources.ts, mode
// "records") says where the rows are: an API that answers with a list
// (paged or not), or a CSV a person uploaded (kept, as it's the only
// copy). A query fetches the rows, works on them here — filters, a count,
// sum, average, min or max, by group, duplicates, sorting — and returns
// the result with a few rows as evidence; the rows are then dropped.
//
// So the model sees answers and evidence, not thousands of rows, and the
// numbers are computed exactly, not added up by a model.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { schedulerDir } from '../audit-store.js'
import { fetchWithSafeRedirects } from '../security/workspace-keys.js'
import { ContextError } from './notes.js'

export type Row = Record<string, unknown>

/** How an API's rows come in pages. */
export type Pagination =
  | { type: 'none' }
  /** ?page=1, 2, … until a page has no rows. */
  | { type: 'page'; param: string; start?: number }
  /** The next page's address: a field of the answer (a full URL), or the Link header (rel="next"). */
  | { type: 'next'; path?: string }
  /** A cursor: ?<param>=<the last row's <from> field>, while <more> is true (Stripe: starting_after, id, has_more). */
  | { type: 'cursor'; param: string; from: string; more?: string }

export const MAX_PAGES = 20
export const MAX_ROWS = 20_000
const FETCH_TIMEOUT_MS = 20_000
const MAX_BODY = 10_000_000

// ---- The date range a query asks for --------------------------------------

export interface RecordRange {
  from: string
  to: string
}

/** The last `days` days up to today (UTC), when a query names no range. */
export function defaultRange(now = new Date(), days = 30): RecordRange {
  const to = now.toISOString().slice(0, 10)
  return { from: new Date(now.getTime() - (days - 1) * 86_400_000).toISOString().slice(0, 10), to }
}

/** The URL with {from_date}, {to_date} (YYYY-MM-DD) and {from_unix},
 * {to_unix} (seconds; the end of the last day) filled in. */
export function fillRange(url: string, range: RecordRange): string {
  const fromUnix = Math.floor(Date.parse(`${range.from}T00:00:00Z`) / 1000)
  const toUnix = Math.floor(Date.parse(`${range.to}T00:00:00Z`) / 1000) + 86_399
  const values: Record<string, string> = { from_date: range.from, to_date: range.to, from_unix: String(fromUnix), to_unix: String(toUnix) }
  return url.replace(/\{([a-z_]+)\}/g, (all, name: string) => values[name] ?? all)
}

// ---- Fetching --------------------------------------------------------------

export function valueAtPath(json: unknown, p: string): unknown {
  if (!p) return json
  let v: unknown = json
  for (const part of p.split('.')) {
    if (v === null || v === undefined) return undefined
    v = Array.isArray(v) ? v[Number(part)] : (v as Record<string, unknown>)[part]
  }
  return v
}

export interface FetchedRows {
  rows: Row[]
  pages: number
  /** Why it stopped early, when it did (a page or row limit). */
  truncated?: string
}

export interface ApiTarget {
  url: string
  auth: { type: 'none' | 'bearer' | 'header' | 'query'; name?: string; keyFrom?: string }
  rowsPath: string
  pagination: Pagination
}

function nextLink(header: string | null): string | undefined {
  if (!header) return undefined
  for (const part of header.split(',')) {
    const m = part.match(/<([^>]+)>\s*;\s*rel="?next"?/)
    if (m) return m[1]
  }
  return undefined
}

async function getJson(url: URL, headers: Record<string, string>, redirectOpts: { hasKey: boolean; keyFrom?: string }): Promise<{ json: unknown; link: string | null }> {
  const res = await fetchWithSafeRedirects(url, headers, { timeoutMs: FETCH_TIMEOUT_MS, ...redirectOpts })
  const text = await res.text()
  if (text.length > MAX_BODY) throw new ContextError(`a page is over ${MAX_BODY / 1_000_000} MB`)
  if (!res.ok) throw new ContextError(`HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`)
  try {
    return { json: JSON.parse(text), link: res.headers.get('link') }
  } catch {
    throw new ContextError("the answer isn't JSON")
  }
}

/** Every row the API has for the range, page by page, up to the limits. */
export async function fetchApiRows(target: ApiTarget, key: string | undefined, range: RecordRange, limits = { pages: MAX_PAGES, rows: MAX_ROWS }): Promise<FetchedRows> {
  const headers: Record<string, string> = { accept: 'application/json', 'user-agent': 'LoopEngine records' }
  if (target.auth.type !== 'none') {
    if (!key) throw new ContextError('this source needs its key, and none is saved')
    if (target.auth.type === 'bearer') headers.authorization = `Bearer ${key}`
    else if (target.auth.type === 'header') headers[target.auth.name!.toLowerCase()] = key
  }
  const borrowedKey = target.auth.keyFrom && key === process.env[target.auth.keyFrom] ? target.auth.keyFrom : undefined
  const redirectOpts = { hasKey: target.auth.type !== 'none', keyFrom: borrowedKey }
  const withKey = (u: URL) => {
    if (target.auth.type === 'query' && key) u.searchParams.set(target.auth.name!, key)
    return u
  }
  const first = new URL(fillRange(target.url, range))
  const p = target.pagination
  const rows: Row[] = []
  let url: URL | undefined = withKey(new URL(first))
  let page = p.type === 'page' ? (p.start ?? 1) : 0
  if (p.type === 'page') url!.searchParams.set(p.param, String(page))
  let pages = 0
  while (url) {
    if (pages >= limits.pages) return { rows, pages, truncated: `stopped after ${limits.pages} pages` }
    const { json, link } = await getJson(url, headers, redirectOpts)
    pages++
    const found = valueAtPath(json, target.rowsPath)
    if (!Array.isArray(found)) throw new ContextError(`no list of rows at "${target.rowsPath || '(the whole answer)'}"`)
    const pageRows = found.filter((r): r is Row => r !== null && typeof r === 'object' && !Array.isArray(r))
    rows.push(...pageRows)
    if (rows.length >= limits.rows) return { rows: rows.slice(0, limits.rows), pages, truncated: `stopped at ${limits.rows} rows` }
    url = undefined
    if (!pageRows.length) break
    if (p.type === 'page') {
      const next = withKey(new URL(first))
      next.searchParams.set(p.param, String(++page))
      url = next
    } else if (p.type === 'next') {
      const next = p.path ? valueAtPath(json, p.path) : nextLink(link)
      // Only on the same site: a page can't send the key somewhere else.
      if (typeof next === 'string' && next) {
        const n = new URL(next, first)
        if (n.host === first.host) url = withKey(n)
      }
    } else if (p.type === 'cursor') {
      const more = p.more ? valueAtPath(json, p.more) : true
      const cursor = valueAtPath(pageRows[pageRows.length - 1], p.from)
      if (more && cursor !== undefined && cursor !== null) {
        const next = withKey(new URL(first))
        next.searchParams.set(p.param, String(cursor))
        url = next
      }
    }
  }
  return { rows, pages }
}

// ---- Uploaded files --------------------------------------------------------

export const MAX_UPLOAD_BYTES = 5_000_000

function filesDir(): string {
  return path.join(schedulerDir(), 'context', 'files')
}

const fileOf = (id: string) => {
  if (!/^src_[a-f0-9]+$/.test(id)) throw new ContextError('no such file')
  return path.join(filesDir(), `${id}.csv`)
}

/** Rows from CSV text: the first line names the columns; quoted values
 * may hold commas, quotes ("") and line breaks. Numbers stay text until a
 * query compares or adds them. */
export function parseCsv(text: string): Row[] {
  const records: string[][] = []
  let field = ''
  let record: string[] = []
  let quoted = false
  const s = text.replace(/^﻿/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') {
      record.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++
      record.push(field)
      if (record.some((f) => f !== '')) records.push(record)
      record = []
      field = ''
    } else field += c
  }
  record.push(field)
  if (record.some((f) => f !== '')) records.push(record)
  const [header, ...body] = records
  if (!header) return []
  const names = header.map((h, i) => h.trim() || `column ${i + 1}`)
  return body.map((r) => Object.fromEntries(names.map((n, i) => [n, (r[i] ?? '').trim()])))
}

export function saveUpload(id: string, csv: string): number {
  if (Buffer.byteLength(csv) > MAX_UPLOAD_BYTES) throw new ContextError(`the file is over ${MAX_UPLOAD_BYTES / 1_000_000} MB`)
  const rows = parseCsv(csv)
  if (!rows.length) throw new ContextError('the file has no rows under its header line')
  mkdirSync(filesDir(), { recursive: true })
  const file = fileOf(id)
  writeFileSync(`${file}.tmp`, csv)
  renameSync(`${file}.tmp`, file)
  return rows.length
}

export function readUpload(id: string): Row[] {
  const file = fileOf(id)
  if (!existsSync(file)) throw new ContextError('the uploaded file is missing; upload it again')
  return parseCsv(readFileSync(file, 'utf8'))
}

export function deleteUpload(id: string): void {
  try {
    rmSync(fileOf(id), { force: true })
  } catch {}
}

// ---- Querying --------------------------------------------------------------

export type WhereOp = '=' | '!=' | '>' | '>=' | '<' | '<=' | 'contains' | 'empty' | 'not_empty' | 'older_than_days' | 'within_days'

export interface Where {
  field: string
  op: WhereOp
  value?: unknown
}

export interface RecordQuery {
  where?: Where[]
  /** Group by a field (or several): one result per group. */
  group_by?: string | string[]
  /** What to compute: count (default), or sum/avg/min/max of a field. */
  measure?: { op: 'count' | 'sum' | 'avg' | 'min' | 'max'; field?: string }
  /** Groups of rows that share these fields (more than one row each). */
  duplicates_by?: string[]
  sort?: { field: string; desc?: boolean }
  /** Rows (or groups) to return, at most 50 (default 10). */
  limit?: number
  /** Only these fields of each row returned. */
  fields?: string[]
}

export function asNumber(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v !== 'string') return undefined
  const t = v.trim().replace(/[,$€£¥\s]/g, '')
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : undefined
}

function asTime(v: unknown): number | undefined {
  if (typeof v === 'number') return v > 1e12 ? v : v > 1e9 ? v * 1000 : undefined
  if (typeof v !== 'string' || !v.trim()) return undefined
  const n = asNumber(v)
  if (n !== undefined) return asTime(n)
  const t = Date.parse(v)
  return Number.isNaN(t) ? undefined : t
}

const get = (row: Row, field: string) => valueAtPath(row, field)

function compare(a: unknown, b: unknown): number {
  const na = asNumber(a)
  const nb = asNumber(b)
  if (na !== undefined && nb !== undefined) return na - nb
  const ta = asTime(a)
  const tb = asTime(b)
  if (ta !== undefined && tb !== undefined && typeof a === 'string' && typeof b === 'string') return ta - tb
  return String(a ?? '').localeCompare(String(b ?? ''))
}

export function matches(row: Row, w: Where, now = Date.now()): boolean {
  const v = get(row, w.field)
  const empty = v === undefined || v === null || v === ''
  switch (w.op) {
    case 'empty':
      return empty
    case 'not_empty':
      return !empty
    case 'contains':
      return String(v ?? '').toLowerCase().includes(String(w.value ?? '').toLowerCase())
    case 'older_than_days':
    case 'within_days': {
      const t = asTime(v)
      const days = asNumber(w.value) ?? 0
      if (t === undefined) return w.op === 'older_than_days' && empty
      return w.op === 'older_than_days' ? t < now - days * 86_400_000 : t >= now - days * 86_400_000
    }
    default: {
      if (empty) return w.op === '!='
      const c = compare(v, w.value)
      return w.op === '=' ? c === 0 : w.op === '!=' ? c !== 0 : w.op === '>' ? c > 0 : w.op === '>=' ? c >= 0 : w.op === '<' ? c < 0 : c <= 0
    }
  }
}

const round = (n: number) => Math.round(n * 100) / 100

function measureOf(rows: Row[], m: NonNullable<RecordQuery['measure']>): number | null {
  if (m.op === 'count') return rows.length
  const nums = rows.map((r) => asNumber(get(r, m.field ?? ''))).filter((n): n is number => n !== undefined)
  if (!nums.length) return null
  if (m.op === 'sum') return round(nums.reduce((a, b) => a + b, 0))
  if (m.op === 'avg') return round(nums.reduce((a, b) => a + b, 0) / nums.length)
  return m.op === 'min' ? Math.min(...nums) : Math.max(...nums)
}

export function pick(row: Row, fields?: string[]): Row {
  if (!fields?.length) {
    // Without a choice: its plain fields, each short.
    return Object.fromEntries(Object.entries(row).filter(([, v]) => v === null || typeof v !== 'object').slice(0, 20).map(([k, v]) => [k, typeof v === 'string' && v.length > 120 ? `${v.slice(0, 119)}…` : v]))
  }
  return Object.fromEntries(fields.map((f) => [f, get(row, f)]))
}

export interface QueryResult {
  rows: number
  matched: number
  /** measure over every matched row (no group_by). */
  value?: number | null
  groups?: { key: Record<string, unknown>; value: number | null; rows: number }[]
  duplicates?: { key: Record<string, unknown>; rows: Row[] }[]
  /** Example rows: the first matched (sorted) ones. */
  evidence: Row[]
}

/** Answers a query over rows, exactly. */
export function queryRows(all: Row[], q: RecordQuery, now = Date.now()): QueryResult {
  const limit = Math.min(Math.max(Math.floor(Number(q.limit) || 10), 1), 50)
  const where = Array.isArray(q.where) ? q.where : []
  let rows = all.filter((r) => where.every((w) => matches(r, w, now)))
  if (q.sort?.field) rows = [...rows].sort((a, b) => compare(get(a, q.sort!.field), get(b, q.sort!.field)) * (q.sort!.desc ? -1 : 1))
  const measure = q.measure ?? { op: 'count' as const }
  const out: QueryResult = { rows: all.length, matched: rows.length, evidence: rows.slice(0, limit).map((r) => pick(r, q.fields)) }
  if (q.duplicates_by?.length) {
    const groups = new Map<string, Row[]>()
    for (const r of rows) {
      const key = JSON.stringify(q.duplicates_by.map((f) => get(r, f) ?? null))
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(r)
    }
    out.duplicates = [...groups.values()]
      .filter((g) => g.length > 1)
      .sort((a, b) => b.length - a.length)
      .slice(0, limit)
      .map((g) => ({ key: Object.fromEntries(q.duplicates_by!.map((f) => [f, get(g[0]!, f)])), rows: g.slice(0, 5).map((r) => pick(r, q.fields)) }))
    out.evidence = []
    return out
  }
  const by = typeof q.group_by === 'string' ? [q.group_by] : Array.isArray(q.group_by) ? q.group_by : []
  if (by.length) {
    const groups = new Map<string, Row[]>()
    for (const r of rows) {
      const key = JSON.stringify(by.map((f) => get(r, f) ?? null))
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(r)
    }
    out.groups = [...groups.values()]
      .map((g) => ({ key: Object.fromEntries(by.map((f) => [f, get(g[0]!, f)])), value: measureOf(g, measure), rows: g.length }))
      .sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity))
      .slice(0, limit)
    out.evidence = []
    return out
  }
  out.value = measureOf(rows, measure)
  return out
}

/** The fields rows have, each with its kind and a sample, for an agent or
 * a person deciding what to ask. */
export function describeRows(rows: Row[]): { field: string; type: string; sample: string; filled: number }[] {
  const fields = new Map<string, { type: string; sample: string; filled: number }>()
  const walk = (obj: Row, prefix: string, depth: number) => {
    for (const [k, v] of Object.entries(obj)) {
      const f = prefix ? `${prefix}.${k}` : k
      if (v !== null && typeof v === 'object' && !Array.isArray(v) && depth < 2) {
        walk(v as Row, f, depth + 1)
        continue
      }
      const cur = fields.get(f) ?? { type: '', sample: '', filled: 0 }
      if (v !== null && v !== undefined && v !== '') {
        cur.filled++
        if (!cur.sample) cur.sample = Array.isArray(v) ? `[${v.length} items]` : String(v).slice(0, 60)
        if (!cur.type) cur.type = Array.isArray(v) ? 'list' : asNumber(v) !== undefined ? 'number' : asTime(v) !== undefined ? 'date' : 'text'
      }
      fields.set(f, cur)
    }
  }
  for (const r of rows.slice(0, 200)) walk(r, '', 0)
  return [...fields.entries()].slice(0, 80).map(([field, v]) => ({ field, type: v.type || 'empty', sample: v.sample, filled: v.filled }))
}

/** Where the rows probably are in an answer: the answer itself when it's a
 * list, else the first list of objects in it (data, items, results…). */
export function findRowsPath(json: unknown, prefix = '', depth = 0): string | undefined {
  if (Array.isArray(json)) return prefix
  if (json === null || typeof json !== 'object' || depth > 3) return undefined
  const entries = Object.entries(json as Row)
  for (const [k, v] of entries) if (Array.isArray(v) && v.some((x) => x !== null && typeof x === 'object' && !Array.isArray(x))) return prefix ? `${prefix}.${k}` : k
  for (const [k, v] of entries) {
    const found = findRowsPath(v, prefix ? `${prefix}.${k}` : k, depth + 1)
    if (found !== undefined && found !== (prefix ? `${prefix}.${k}` : k)) return found
  }
  return undefined
}
