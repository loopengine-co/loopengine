// Context sources: what feeds the workspace's context without an agent
// doing it. A workspace admin adds one on the console's Context page (or
// approves one Context Builder proposed), tests it, and LoopEngine fetches
// it on its schedule. Each fills one of the three kinds of context: a
// metrics source keeps the numbers it picks, a notes source writes one
// note a day, and a records source lets agents read an app's rows.
//
// An API source: a JSON endpoint (GET), with an optional key sent as a
// bearer token, a header or a query parameter. Its URL may hold
// {yesterday}, {today} (UTC dates) and {yesterday_start_ms},
// {yesterday_end_ms}, {today_start_ms} (Unix ms), for APIs that take a
// day. The key is kept as the workspace setting secretEnvName(id), never
// in this file, or borrowed from a setting the workspace already has
// (auth.keyFrom: METRICS_TOKEN, which an HTTP tool already sends).
//
// Three modes, one per kind of context (the page calls them Metrics,
// Notes and Data). "fields" (the default) keeps the numbers picked from
// the answer as metrics (core/context/metrics.ts): exact, no model, and no
// note, so each number lives in one place. "digest" writes a note. "records" (Data) is never
// run on a schedule: it says where a business system's rows are (an API's
// list, paged, or an uploaded CSV, kind "file"), and agents query them when
// they need to (core/context/records.ts); an API's rows are never kept. "digest" hands the whole answer,
// with what to look for (lookFor) and earlier notes, to a model that
// writes the note (core/context/digest.ts): one model call a run.
//
// A draft is a source Context Builder proposed
// (core/system-agents/context-builder.ts): saved, never run, until an
// admin approves it (approveSource).
//
// Kept in <scheduler dir>/context/sources.json (written to a temporary
// file, then renamed over it).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { schedulerDir } from '../audit-store.js'
import { DEFAULT_SPACE_ID, normalizeSpaceId } from '../spaces.js'
import { addNote, checkKind, ContextError, isSensitiveItem, isSensitiveTag, normalizeKind, readNotes, updateNote, type ContextNote } from './notes.js'
import { checkArea, type AreaId } from './areas.js'
import { nextTimeOfDay, parseTimeOfDay, workspaceTimeZone } from '../utils/time-zone.js'
import type { Digester } from './digest.js'
import { recordSourcePoints } from './metrics.js'
import { assertKeyAllowed, fetchWithSafeRedirects } from '../security/workspace-keys.js'
import { checkMcp, fetchMcpSource, type SourceMcp } from './mcp-bridge.js'
import { deleteUpload, fetchApiRows, fillRange, findRowsPath, readUpload, valueAtPath, type FetchedRows, type Pagination, type RecordRange, type Row } from './records.js'

export type SourceEvery = '1h' | '6h' | '12h' | '1d'
export const SOURCE_EVERY: SourceEvery[] = ['1h', '6h', '12h', '1d']
const EVERY_MS: Record<SourceEvery, number> = { '1h': 3_600_000, '6h': 21_600_000, '12h': 43_200_000, '1d': 86_400_000 }

export interface SourceAuth {
  /** none; bearer: Authorization: Bearer <key>; header: <name>: <key>;
   * query: ?<name>=<key>. */
  type: 'none' | 'bearer' | 'header' | 'query'
  name?: string
  /** A workspace setting to use as the key when the source has none of
   * its own (e.g. METRICS_TOKEN). */
  keyFrom?: string
}

export interface SourceField {
  /** Where in the JSON: "downloads", "data.0.count", "" for the whole response. */
  path: string
  /** How the note names it: "downloads". */
  label: string
}

export interface SourceRun {
  at: string
  ok: boolean
  error?: string
  noteId?: string
  text?: string
  /** A metrics source: how many metric points it kept. */
  points?: number
}

export type SourceMode = 'fields' | 'digest' | 'records'

/** A source's tag when none is given: agents whose scope lists it read
 * what it brings in. A narrower one ("sales", "payroll") keeps it from
 * agents that shouldn't see it. */
export const DEFAULT_TAG: Record<SourceMode, string> = { fields: 'metrics', digest: 'report', records: 'records' }

export interface ContextSource {
  id: string
  name: string
  /** api: fetched from its URL; file: an uploaded CSV (records only); mcp: read-only tool on a connected workspace MCP app. */
  kind: 'api' | 'file' | 'mcp'
  /** mcp kind: which connected workspace MCP app and read-only tool to call. */
  mcp?: SourceMcp
  /** Which kind of context it fills. fields (when absent): Metrics, the
   * picked numbers; digest: Notes, a model's note; records: Data, rows
   * agents query live. */
  mode?: SourceMode
  /** records: where the list of rows is in the answer ("data", "" for the whole answer). */
  rowsPath?: string
  pagination?: Pagination
  /** records: the only fields agents see (all when absent). */
  columns?: string[]
  /** file: how many rows the upload has. */
  rows?: number
  /** digest: what the model looks for in each answer. */
  lookFor?: string
  url: string
  auth: SourceAuth
  /** fields mode: what each note keeps. Empty for a digest. */
  fields: SourceField[]
  /** Its tag: on the notes, metric points or rows it brings in, so an
   * agent's context scope decides who reads them (DEFAULT_TAG). */
  noteKind: string
  /** Explicit sensitivity override: true hides this source (and its notes/metrics/records)
   * from Standard agents; false overrides a sensitive tag. */
  sensitive?: boolean
  space?: string
  /** The area of the business it covers (core/context/areas.ts). */
  area?: AreaId
  /** Tags on each of its notes, besides "source:<id>". */
  about: string[]
  every: SourceEvery
  /** For "1d": the time of day in the workspace's time zone ("08:30"). */
  at?: string
  enabled: boolean
  createdAt: string
  updatedAt: string
  nextRunAt?: string
  lastRun?: SourceRun
  /** Proposed, not yet approved: it never runs. */
  draft?: SourceDraft
}

export interface SourceDraft {
  /** Who proposed it: "Context Builder". */
  by: string
  /** Why, for the admin deciding. */
  reason: string
  /** The note it would write, from a test fetch. */
  preview?: string
}

const MAX_SOURCES = 50
const MAX_FIELDS = 20
const FETCH_TIMEOUT_MS = 15_000
const MAX_RESPONSE_BYTES = 1_000_000

function sourcesFile(): string {
  return path.join(schedulerDir(), 'context', 'sources.json')
}

/** The workspace setting that holds a source's key. */
export function secretEnvName(id: string): string {
  return `CONTEXT_SOURCE_${id.replace(/^src_/, '').toUpperCase()}_KEY`
}

export function readSources(): ContextSource[] {
  const file = sourcesFile()
  if (!existsSync(file)) return []
  try {
    const list = JSON.parse(readFileSync(file, 'utf8')) as unknown
    // A notes source's tag from before "report" (insight) reads as its notes
    // do, and an MCP source saved before the rename names its app `ability`.
    return Array.isArray(list)
      ? (list as ContextSource[]).map((s) => {
          const legacy = s.mcp as (Partial<SourceMcp> & { ability?: string }) | undefined
          const mcp: SourceMcp | undefined = legacy && !legacy.appName && legacy.ability ? { tool: legacy.tool ?? '', ...(legacy.args ? { args: legacy.args } : {}), appName: legacy.ability } : s.mcp
          const out = mcp === s.mcp ? s : { ...s, mcp }
          return out.mode === 'digest' ? { ...out, noteKind: normalizeKind(out.noteKind) } : out
        })
      : []
  } catch {
    return []
  }
}

function writeSources(list: ContextSource[]): void {
  const file = sourcesFile()
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, JSON.stringify(list, null, 2))
  renameSync(`${file}.tmp`, file)
}

export function getSource(id: string): ContextSource | undefined {
  return readSources().find((s) => s.id === id)
}

// ---- Checking what an admin sends -------------------------------------

function checkUrl(value: unknown): string {
  const url = String(value ?? '').trim()
  let parsed: URL
  try {
    parsed = new URL(url.replace(/\{[a-z_]+\}/g, 'x'))
  } catch {
    throw new ContextError('url must be a full address, like https://api.example.com/stats')
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new ContextError('url must start with https:// or http://')
  // The cloud's instance metadata (and link-local addresses) is never a source.
  if (/^169\.254\./.test(parsed.hostname) || parsed.hostname === 'metadata.google.internal') throw new ContextError("that address can't be a source")
  if (url.length > 2000) throw new ContextError('url is too long')
  return url
}

// Settings a source may never borrow as its key: LoopEngine's own, model
// providers' keys, and other sources' keys.
const NOT_BORROWABLE = /^(LOOPENGINE_|CONTEXT_SOURCE_)|^(ANTHROPIC|OPENAI|GEMINI|GOOGLE|XAI|DEEPSEEK|KIMI|MOONSHOT|GLM|ZHIPU|META|LLAMA|OPENROUTER)_API_KEY$/

/** A setting name a source may borrow as its key, or a ContextError. */
export function checkKeyFrom(value: unknown): string {
  const name = String(value ?? '').trim()
  if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(name)) throw new ContextError('keyFrom must be a setting name in capitals, like METRICS_TOKEN')
  if (NOT_BORROWABLE.test(name)) throw new ContextError(`${name} can't be used as a source's key`)
  return name
}

function checkAuth(value: unknown): SourceAuth {
  const a = (value ?? { type: 'none' }) as Record<string, unknown>
  const type = String(a.type ?? 'none')
  if (type === 'none') return { type }
  const keyFrom = a.keyFrom === undefined || a.keyFrom === null || a.keyFrom === '' ? {} : { keyFrom: checkKeyFrom(a.keyFrom) }
  if (type === 'bearer') return { type, ...keyFrom }
  if (type === 'header' || type === 'query') {
    const name = String(a.name ?? '').trim()
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(name)) throw new ContextError(`the key's ${type === 'header' ? 'header' : 'parameter'} name must be letters, digits, -, _ or .`)
    return { type, name, ...keyFrom }
  }
  throw new ContextError('auth type must be none, bearer, header or query')
}

function checkFields(value: unknown): SourceField[] {
  if (!Array.isArray(value) || !value.length) throw new ContextError('pick at least one field to keep')
  if (value.length > MAX_FIELDS) throw new ContextError(`keep at most ${MAX_FIELDS} fields`)
  return value.map((f) => {
    const p = String((f as SourceField)?.path ?? '').trim()
    const label = String((f as SourceField)?.label ?? '').trim() || p || 'value'
    if (p.length > 200 || label.length > 60) throw new ContextError('a field path or label is too long')
    return { path: p, label }
  })
}

function checkPagination(value: unknown): Pagination {
  const p = (value ?? { type: 'none' }) as Record<string, unknown>
  const name = (v: unknown, what: string) => {
    const n = String(v ?? '').trim()
    if (!/^[A-Za-z0-9_.\[\]-]{1,64}$/.test(n)) throw new ContextError(`pagination ${what} must be a parameter or field name`)
    return n
  }
  switch (p.type ?? 'none') {
    case 'none':
      return { type: 'none' }
    case 'page':
      return { type: 'page', param: name(p.param ?? 'page', 'param'), ...(Number.isInteger(p.start) ? { start: p.start as number } : {}) }
    case 'next':
      return { type: 'next', ...(p.path ? { path: name(p.path, 'path') } : {}) }
    case 'cursor':
      return { type: 'cursor', param: name(p.param, 'param'), from: name(p.from ?? 'id', 'from'), ...(p.more ? { more: name(p.more, 'more') } : {}) }
    default:
      throw new ContextError('pagination type must be none, page, next or cursor')
  }
}

function checkColumns(value: unknown): string[] | undefined {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value) || value.length > 60) throw new ContextError('columns must be a list of up to 60 field names')
  const cols = [...new Set(value.map((c) => String(c).trim()).filter(Boolean))].map((c) => c.slice(0, 120))
  return cols.length ? cols : undefined
}

type ModeFields = Pick<ContextSource, 'mode' | 'lookFor' | 'fields' | 'rowsPath' | 'pagination' | 'columns'>

function checkMode(mode: unknown, lookFor: unknown, fields: unknown, records: Partial<Pick<ContextSource, 'rowsPath' | 'pagination' | 'columns'>> = {}): ModeFields {
  const m = String(mode ?? 'fields')
  if (m === 'fields') return { fields: checkFields(fields) }
  if (m === 'records') {
    const rowsPath = String(records.rowsPath ?? '').trim()
    if (rowsPath.length > 200) throw new ContextError('rowsPath is too long')
    const columns = checkColumns(records.columns)
    return { mode: 'records', fields: [], rowsPath, pagination: checkPagination(records.pagination), ...(columns ? { columns } : {}) }
  }
  if (m !== 'digest') throw new ContextError('mode must be fields, digest or records')
  const text = String(lookFor ?? '').trim()
  if (text.length < 10 || text.length > 1000) throw new ContextError('lookFor is required for a digest: what to look for in the data (10 to 1,000 characters)')
  return { mode: 'digest', lookFor: text, fields: [] }
}

function checkEvery(every: unknown, at: unknown): { every: SourceEvery; at?: string } {
  const e = String(every ?? '1d') as SourceEvery
  if (!SOURCE_EVERY.includes(e)) throw new ContextError('every must be 1h, 6h, 12h or 1d')
  if (e !== '1d') return { every: e }
  const time = String(at ?? '08:00')
  if (!parseTimeOfDay(time)) throw new ContextError('at must be a time of day, like 08:30')
  return { every: e, at: time }
}

function checkName(value: unknown): string {
  const name = String(value ?? '').trim()
  if (!name || name.length > 60) throw new ContextError('name is required (up to 60 characters)')
  return name
}

function checkTags(value: unknown): string[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value) || value.length > 8) throw new ContextError('about must be a list of up to 8 tags')
  return [...new Set(value.map((t) => String(t).trim().toLowerCase()).filter(Boolean))].map((t) => t.slice(0, 80))
}

/** The address and key placement, checked as a saved source's are, for a
 * test fetch before anything is saved. */
export function checkSourceTarget(url: unknown, auth: unknown): Pick<ContextSource, 'url' | 'auth'> {
  return { url: checkUrl(url), auth: checkAuth(auth) }
}

export type SourceInput = Partial<Pick<ContextSource, 'name' | 'kind' | 'mcp' | 'mode' | 'lookFor' | 'rowsPath' | 'pagination' | 'columns' | 'rows' | 'url' | 'auth' | 'fields' | 'noteKind' | 'sensitive' | 'space' | 'about' | 'every' | 'at' | 'enabled'>> & { area?: AreaId | null }

/** Creates a source; with `draft`, a proposal that stays off until approved. */
export function createSource(input: SourceInput, now = new Date(), draft?: SourceDraft): ContextSource {
  const list = readSources()
  if (list.length >= MAX_SOURCES) throw new ContextError(`a workspace can have up to ${MAX_SOURCES} sources`)
  const source = checkSource(input, now, draft)
  writeSources([...list, source])
  return source
}

/** The source `input` would make, checked, without saving it. */
export function checkSource(input: SourceInput, now = new Date(), draft?: SourceDraft): ContextSource {
  const when = checkEvery(input.every, input.at)
  const file = input.kind === 'file'
  const mcpKind = input.kind === 'mcp'
  if (file && input.mode !== 'records') throw new ContextError('an uploaded file is a records source')
  const mcp = mcpKind ? checkMcp(input.mcp) : undefined
  const modeFields = checkMode(input.mode, input.lookFor, input.fields, input)
  const noteKind = checkKind(input.noteKind || DEFAULT_TAG[input.mode ?? 'fields'])
  const sensitive =
    input.sensitive === true
      ? true
      : input.sensitive === false && isSensitiveTag(noteKind)
        ? false
        : undefined
  const source: ContextSource = {
    id: `src_${randomBytes(5).toString('hex')}`,
    name: checkName(input.name),
    kind: file ? 'file' : mcpKind ? 'mcp' : 'api',
    ...(mcp ? { mcp } : {}),
    ...modeFields,
    url: file ? '' : mcp ? `mcp://${mcp.appName}/${mcp.tool}` : checkUrl(input.url),
    auth: file || mcp ? { type: 'none' } : checkAuth(input.auth),
    ...(file && Number.isInteger(input.rows) ? { rows: input.rows } : {}),
    noteKind,
    ...(sensitive !== undefined ? { sensitive } : {}),
    ...(normalizeSpaceId(input.space) !== DEFAULT_SPACE_ID ? { space: normalizeSpaceId(input.space) } : {}),
    ...(checkArea(input.area) ? { area: checkArea(input.area)! } : {}),
    about: checkTags(input.about),
    ...when,
    enabled: !draft && input.enabled !== false,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    ...(draft ? { draft: { by: draft.by.slice(0, 60), reason: draft.reason.trim().slice(0, 600), ...(draft.preview ? { preview: draft.preview.slice(0, 1000) } : {}) } } : {}),
  }
  // Records are queried when needed, never run on a schedule.
  source.nextRunAt = source.enabled && source.mode !== 'records' ? new Date(nextRunAfter(source, now.getTime(), true)).toISOString() : undefined
  return source
}

export function updateSource(id: string, patch: SourceInput, now = new Date()): ContextSource | undefined {
  const list = readSources()
  const i = list.findIndex((s) => s.id === id)
  if (i < 0) return undefined
  const old = list[i]!
  const when = checkEvery(patch.every ?? old.every, patch.at ?? old.at)
  const file = old.kind === 'file'
  const mcpKind = old.kind === 'mcp'
  if (file && patch.mode !== undefined && patch.mode !== 'records') throw new ContextError('an uploaded file is a records source')
  const mcp = mcpKind ? (patch.mcp === undefined ? old.mcp : checkMcp(patch.mcp)) : undefined
  const mode = checkMode(patch.mode ?? old.mode, patch.lookFor ?? old.lookFor, patch.fields ?? old.fields, {
    rowsPath: patch.rowsPath ?? old.rowsPath,
    pagination: patch.pagination ?? old.pagination,
    columns: patch.columns === undefined ? old.columns : patch.columns,
  })
  const { mode: _m, lookFor: _l, rowsPath: _r, pagination: _p, columns: _c, area: _a, mcp: _mcp, sensitive: _s, space: _sp, ...rest } = old
  const nextNoteKind = patch.noteKind === undefined ? old.noteKind : checkKind(patch.noteKind)
  const nextSpaceId = patch.space === undefined ? normalizeSpaceId(old.space) : normalizeSpaceId(patch.space)
  const nextSpace = nextSpaceId !== DEFAULT_SPACE_ID ? nextSpaceId : undefined
  const rawSens = patch.sensitive === undefined ? old.sensitive : patch.sensitive
  const nextSensitive =
    rawSens === true
      ? true
      : rawSens === false && isSensitiveTag(nextNoteKind)
        ? false
        : undefined
  const next: ContextSource = {
    ...rest,
    ...mode,
    ...(mcp ? { mcp } : {}),
    name: patch.name === undefined ? old.name : checkName(patch.name),
    url: file ? old.url : mcp ? `mcp://${mcp.appName}/${mcp.tool}` : patch.url === undefined ? old.url : checkUrl(patch.url),
    auth: file || mcpKind || patch.auth === undefined ? old.auth : checkAuth(patch.auth),
    noteKind: nextNoteKind,
    ...(nextSensitive !== undefined ? { sensitive: nextSensitive } : {}),
    ...(nextSpace ? { space: nextSpace } : {}),
    ...((patch.area === undefined ? old.area : checkArea(patch.area)) ? { area: (patch.area === undefined ? old.area : checkArea(patch.area))! } : {}),
    about: patch.about === undefined ? old.about : checkTags(patch.about),
    every: when.every,
    at: when.at,
    // A draft stays off until it's approved.
    enabled: old.draft ? false : patch.enabled === undefined ? old.enabled : patch.enabled !== false,
    updatedAt: now.toISOString(),
  }
  const timingChanged = next.every !== old.every || next.at !== old.at || next.enabled !== old.enabled || next.mode !== old.mode
  if (!next.enabled || next.mode === 'records') next.nextRunAt = undefined
  else if (timingChanged || !old.nextRunAt) next.nextRunAt = new Date(nextRunAfter(next, now.getTime(), !old.lastRun)).toISOString()
  list[i] = next
  writeSources(list)
  return next
}

/** Approves a draft: it turns on, a new hourly one due at once, a daily
 * one at its time (a records source is read live, so it has no schedule).
 * undefined when there's no such draft. */
export function approveSource(id: string, now = new Date()): ContextSource | undefined {
  const list = readSources()
  const i = list.findIndex((s) => s.id === id)
  if (i < 0 || !list[i]!.draft) return undefined
  const { draft: _draft, ...rest } = list[i]!
  const next: ContextSource = { ...rest, enabled: true, updatedAt: now.toISOString() }
  next.nextRunAt = next.mode === 'records' ? undefined : new Date(nextRunAfter(next, now.getTime(), true)).toISOString()
  list[i] = next
  writeSources(list)
  return next
}

export function deleteSource(id: string): boolean {
  const list = readSources()
  const kept = list.filter((s) => s.id !== id)
  if (kept.length === list.length) return false
  writeSources(kept)
  if (list.find((s) => s.id === id)?.kind === 'file') deleteUpload(id)
  return true
}

// ---- When it runs ------------------------------------------------------

/** The next run after `nowMs`: a daily one at its time of day in the
 * workspace's time zone; an hourly one an interval on (a new one at once). */
function nextRunAfter(source: Pick<ContextSource, 'every' | 'at'>, nowMs: number, isNew = false): number {
  if (source.every === '1d') return nextTimeOfDay(parseTimeOfDay(source.at ?? '08:00')!, nowMs, workspaceTimeZone())
  return isNew ? nowMs : nowMs + EVERY_MS[source.every]
}

/** When the next enabled source is due, for a host that wakes this
 * server (GET /internal/activity). */
export function nextSourceWakeAt(): string | undefined {
  return readSources()
    .filter((s) => s.enabled && s.mode !== 'records' && s.nextRunAt)
    .map((s) => s.nextRunAt!)
    .sort()[0]
}

// ---- Fetching ----------------------------------------------------------

function dayStartMs(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
}

/** The URL with its placeholders filled in, and the day its note is about. */
export function fillUrl(url: string, now = new Date()): { url: string; day: string; usesDay: boolean } {
  const today = dayStartMs(now)
  const yesterday = today - 86_400_000
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
  const values: Record<string, string> = {
    today: iso(today),
    yesterday: iso(yesterday),
    today_start_ms: String(today),
    yesterday_start_ms: String(yesterday),
    yesterday_end_ms: String(today - 1),
  }
  const usesYesterday = /\{yesterday(_start_ms|_end_ms)?\}/.test(url)
  const usesToday = /\{today(_start_ms)?\}/.test(url)
  const filled = url.replace(/\{([a-z_]+)\}/g, (all, name: string) => values[name] ?? all)
  return { url: filled, day: usesYesterday ? values.yesterday! : values.today!, usesDay: usesYesterday || usesToday }
}

export interface FetchResult {
  status: number
  json?: unknown
  /** Plain text/markdown output (e.g. from an MCP tool that returns prose instead of JSON). */
  text?: string
  error?: string
}

export async function fetchSource(
  source: Pick<ContextSource, 'url' | 'auth'> & Partial<Pick<ContextSource, 'kind' | 'mcp'>>,
  key: string | undefined,
  now = new Date(),
): Promise<FetchResult & { day: string }> {
  if (source.kind === 'mcp' && source.mcp) {
    const res = await fetchMcpSource(source.mcp, { now })
    return {
      status: res.error ? 0 : 200,
      day: res.day,
      ...(res.json !== undefined ? { json: res.json } : {}),
      ...(res.text !== undefined ? { text: res.text } : {}),
      ...(res.error ? { error: res.error } : {}),
    }
  }
  const { url, day } = fillUrl(source.url, now)
  const target = new URL(url)
  const headers: Record<string, string> = { accept: 'application/json', 'user-agent': 'LoopEngine context source' }
  if (source.auth.type !== 'none') {
    if (!key) return { status: 0, day, error: 'this source needs its key, and none is saved' }
    // A borrowed workspace key goes only to the sites it allows (core/workspace-keys.ts).
    if (source.auth.keyFrom && key === process.env[source.auth.keyFrom]) {
      try {
        assertKeyAllowed(source.auth.keyFrom, url)
      } catch (err) {
        return { status: 0, day, error: err instanceof Error ? err.message : String(err) }
      }
    }
    if (source.auth.type === 'bearer') headers.authorization = `Bearer ${key}`
    else if (source.auth.type === 'header') headers[source.auth.name!.toLowerCase()] = key
    else target.searchParams.set(source.auth.name!, key)
  }
  try {
    const borrowedKey = source.auth.keyFrom && key === process.env[source.auth.keyFrom] ? source.auth.keyFrom : undefined
    const res = await fetchWithSafeRedirects(target, headers, { timeoutMs: FETCH_TIMEOUT_MS, hasKey: source.auth.type !== 'none', keyFrom: borrowedKey })
    const text = await res.text()
    if (text.length > MAX_RESPONSE_BYTES) return { status: res.status, day, error: `the response is over ${MAX_RESPONSE_BYTES / 1_000_000} MB` }
    if (!res.ok) return { status: res.status, day, error: `HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}` }
    try {
      return { status: res.status, day, json: JSON.parse(text) }
    } catch {
      return { status: res.status, day, error: "the response isn't JSON" }
    }
  } catch (err) {
    const message = err instanceof Error ? (err.name === 'TimeoutError' ? `no answer in ${FETCH_TIMEOUT_MS / 1000} s` : err.message) : String(err)
    return { status: 0, day, error: message }
  }
}

// ---- Reading fields ----------------------------------------------------

export function valueAt(json: unknown, p: string): unknown {
  if (!p) return json
  let v: unknown = json
  for (const part of p.split('.')) {
    if (v === null || v === undefined) return undefined
    v = Array.isArray(v) ? v[Number(part)] : (v as Record<string, unknown>)[part]
  }
  return v
}

function short(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/** A value as a note shows it: a number or word as is; a list of rows as
 * its first few ("google.com 12, x.com 4"); an object as its plain values. */
export function renderValue(v: unknown, max = 200): string {
  if (v === null || v === undefined) return '—'
  if (typeof v !== 'object') return short(String(v), max)
  if (Array.isArray(v)) {
    if (!v.length) return 'none'
    const rows = v.slice(0, 5).map((item) => {
      if (item === null || typeof item !== 'object') return String(item)
      return Object.values(item as Record<string, unknown>)
        .filter((x) => x === null || typeof x !== 'object')
        .slice(0, 2)
        .join(' ')
    })
    return short(rows.join(', ') + (v.length > 5 ? ` (+${v.length - 5} more)` : ''), max)
  }
  const pairs = Object.entries(v as Record<string, unknown>)
    .filter(([, x]) => x === null || typeof x !== 'object')
    .slice(0, 6)
    .map(([k, x]) => `${k} ${x}`)
  return short(pairs.join(', ') || '{…}', max)
}

/** The fields an admin can pick from a test response: every number, word
 * and list, with a sample value, up to a few levels down. */
export function pickableFields(json: unknown, limit = 120): { path: string; sample: string; type: string }[] {
  const out: { path: string; sample: string; type: string }[] = []
  function walk(v: unknown, p: string, depth: number): void {
    if (out.length >= limit) return
    if (Array.isArray(v)) {
      out.push({ path: p, sample: renderValue(v, 120), type: 'list' })
      if (depth < 3 && v.length && typeof v[0] === 'object' && v[0] !== null && !Array.isArray(v[0])) walk(v[0], p ? `${p}.0` : '0', depth + 1)
      return
    }
    if (v !== null && typeof v === 'object') {
      if (depth >= 4) return
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) walk(x, p ? `${p}.${k}` : k, depth + 1)
      return
    }
    if (p) out.push({ path: p, sample: renderValue(v, 120), type: typeof v })
  }
  walk(json, '', 0)
  return out
}

export function noteText(source: Pick<ContextSource, 'name' | 'fields'>, json: unknown): string {
  const parts = source.fields.map((f) => `${f.label} ${renderValue(valueAt(json, f.path))}`)
  return short(`${source.name}: ${parts.join('; ')}`, 1000)
}

// ---- Running -----------------------------------------------------------

/** The note this source already wrote for `day`, if any (a re-run updates it). */
function noteFor(source: ContextSource, day: string): ContextNote | undefined {
  const tag = `source:${source.id}`
  return readNotes().find((n) => n.date === day && n.about.includes(tag))
}

function record(id: string, run: SourceRun, nextRunAt: string | undefined): void {
  const list = readSources()
  const i = list.findIndex((s) => s.id === id)
  if (i < 0) return
  list[i] = { ...list[i]!, lastRun: run, ...(nextRunAt === undefined ? {} : { nextRunAt }) }
  writeSources(list)
}

/** Fetches a source and writes (or, for a day it already noted, updates)
 * its note: its fields, or for a digest what `digest` writes. Never
 * throws: the outcome is its lastRun. */
export async function runSource(id: string, keyFor: (id: string) => string | undefined, now = new Date(), digest?: Digester): Promise<SourceRun> {
  const source = getSource(id)
  if (!source) return { at: now.toISOString(), ok: false, error: 'no such source' }
  if (source.mode === 'records') return { at: now.toISOString(), ok: false, error: 'a records source is read by agents when they need it, not run' }
  const nextRunAt = source.enabled ? new Date(nextRunAfter(source, now.getTime())).toISOString() : undefined
  const result = await fetchSource(source, keyFor(source.id), now)
  let run: SourceRun
  const digestPayload = result.json !== undefined ? result.json : result.text ? { text: result.text } : undefined
  if (result.error || (source.mode === 'digest' ? digestPayload === undefined : result.json === undefined)) {
    const textOnlyErr = !result.error && source.mode !== 'digest' && result.text ? 'this MCP tool returned text instead of JSON — switch it to Notes (digest) mode' : undefined
    run = { at: now.toISOString(), ok: false, error: result.error ?? textOnlyErr ?? 'no data' }
  } else {
    try {
      if (source.mode === 'digest') {
        if (!digest) throw new Error('no model is ready to write its note: add an API key under Models (or set a model on an agent)')
        const text = await digest({ source, json: digestPayload, day: result.day })
        const about = [`source:${source.id}`, ...source.about]
        const existing = noteFor(source, result.day)
        const sens = isSensitiveItem(source.sensitive, source.noteKind)
        const sensField = sens ? { sensitive: true } : source.sensitive === false ? { sensitive: false } : {}
        const note = existing
          ? updateNote(existing.id, { text, kind: source.noteKind, about, ...sensField })!
          : addNote({ kind: source.noteKind, text, about, date: result.day, ...(source.space ? { space: source.space } : {}), ...sensField }, source.name)
        run = { at: now.toISOString(), ok: true, noteId: note.id, text }
      } else {
        // Numbers go to the metrics only: one place for each number.
        const points = recordSourcePoints(source, source.fields.map((f) => valueAt(result.json, f.path)), result.day, now)
        if (!points) throw new Error('none of the picked fields holds a number: pick numbers, or make it a notes source')
        run = { at: now.toISOString(), ok: true, text: noteText(source, result.json), points }
      }
    } catch (err) {
      run = { at: now.toISOString(), ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }
  record(source.id, run, nextRunAt)
  return run
}

let ticking = false

/** Runs every enabled source that's due, one after another. */
export async function tickSources(keyFor: (id: string) => string | undefined, now = new Date(), digest?: Digester): Promise<string[]> {
  if (ticking) return []
  ticking = true
  try {
    const due = readSources().filter((s) => s.enabled && s.mode !== 'records' && s.nextRunAt && Date.parse(s.nextRunAt) <= now.getTime())
    for (const s of due) await runSource(s.id, keyFor, now, digest)
    return due.map((s) => s.id)
  } finally {
    ticking = false
  }
}

// ---- Keys and records --------------------------------------------------

/** Records an uploaded file's row count. */
export function updateSourceRows(id: string, rows: number): void {
  const list = readSources()
  const i = list.findIndex((s) => s.id === id)
  if (i < 0) return
  list[i] = { ...list[i]!, rows, updatedAt: new Date().toISOString() }
  writeSources(list)
}

/** A source's key: its own setting, else the one it borrows (auth.keyFrom). */
export function sourceKeyOf(id: string): string | undefined {
  const own = process.env[secretEnvName(id)]
  if (own) return own
  const from = getSource(id)?.auth.keyFrom
  return from ? process.env[from] || undefined : undefined
}

// The rows a query just read, kept in memory for a couple of minutes so an
// agent's next questions in the same run don't fetch them again. Never
// written anywhere.
const rowCache = new Map<string, { at: number; fetched: FetchedRows }>()
const ROW_CACHE_MS = 2 * 60_000

/** A records source's rows for a range: an upload's, or its API's, fetched
 * now; only its `columns` when it names some. */
export async function sourceRows(source: ContextSource, range: RecordRange, keyFor: (id: string) => string | undefined = sourceKeyOf): Promise<FetchedRows> {
  if (source.mode !== 'records') throw new ContextError(`${source.name} isn't a records source`)
  const cacheKey = `${source.id}|${source.updatedAt}|${range.from}|${range.to}`
  const hit = rowCache.get(cacheKey)
  let fetched: FetchedRows
  if (hit && Date.now() - hit.at < ROW_CACHE_MS) fetched = hit.fetched
  else {
    if (source.kind === 'file') {
      fetched = { rows: readUpload(source.id), pages: 1 }
    } else if (source.kind === 'mcp' && source.mcp) {
      const res = await fetchMcpSource(source.mcp, { range })
      if (res.error) throw new ContextError(res.error)
      if (res.json === undefined) throw new ContextError(`${source.name} returned text instead of JSON rows`)
      const p = source.rowsPath || findRowsPath(res.json)
      const found = p === undefined ? undefined : valueAtPath(res.json, p)
      const rows = Array.isArray(found) ? (found as unknown[]).filter((r): r is Row => r !== null && typeof r === 'object' && !Array.isArray(r)) : []
      fetched = { rows, pages: 1 }
    } else {
      const key = keyFor(source.id)
      if (source.auth.keyFrom && key && key === process.env[source.auth.keyFrom]) assertKeyAllowed(source.auth.keyFrom, fillRange(source.url, range))
      fetched = await fetchApiRows({ url: source.url, auth: source.auth, rowsPath: source.rowsPath ?? '', pagination: source.pagination ?? { type: 'none' } }, key, range)
    }
    for (const [k, v] of rowCache) if (Date.now() - v.at >= ROW_CACHE_MS) rowCache.delete(k)
    if (rowCache.size >= 5) rowCache.delete(rowCache.keys().next().value!)
    rowCache.set(cacheKey, { at: Date.now(), fetched })
  }
  if (!source.columns?.length) return fetched
  const cols = source.columns
  return { ...fetched, rows: fetched.rows.map((r: Row) => Object.fromEntries(cols.map((c) => [c, c.split('.').reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Row)[k] : undefined), r)]))) }
}
