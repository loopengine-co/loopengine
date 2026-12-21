// The workspace's shared context: short, dated notes any agent can read
// (within its scope) and write, so what one agent learns — yesterday's
// numbers, a release, a person's correction — is there for the others.
// Notes hold summaries and links, not raw data: records (abilities) and
// the apps themselves keep the detail.
//
// One JSON line per note in <scheduler dir>/context/notes.jsonl, appended
// (a line is written whole, so a crash leaves at most a final partial
// line, which reading skips). Read in full for a search: a workspace
// writes tens of notes a day, so this stays small for years. Editing or
// removing a note rewrites the file (to a temporary file, then renamed
// over it); every write here is synchronous, so two never interleave.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { schedulerDir } from '../audit-store.js'
import { DEFAULT_SPACE_ID, matchesSpace, normalizeSpaceId } from '../spaces.js'
import { formatWallTime, workspaceTimeZone } from '../time-zone.js'

export interface ContextNote {
  id: string
  /** When it was written (ISO). */
  at: string
  /** The day it's about (YYYY-MM-DD), by default the day it was written,
   * in the workspace's time zone. */
  date: string
  /** Its tag, shown as "Tag" on the Context page: an open word like
   * report, release, posted, feedback, run. Never one of the kinds of
   * context themselves (metrics, data…): see RENAMED. */
  kind: string
  text: string
  /** Tags for what it's about: "campaign:hn-launch", "release:0.5.84". */
  about: string[]
  /** Who wrote it: an agent's name, or "system". */
  source: string
  link?: string
  /** Explicit sensitivity override: true hides this note from Standard agents
   * (only Full + Sensitive agents read it); false overrides a sensitive tag.
   * When omitted, falls back to isSensitiveTag(kind). */
  sensitive?: boolean
  /** Provenance trust level for agent-derived context notes (e.g. run results
   * vs. rules learned from human edits/approvals). */
  trust?: 'human_approved' | 'unreviewed'
  /** Space this note belongs to (omitted => 'default'). */
  space?: string
  /** When a person or a source last changed it (ISO). */
  edited?: string
}

export class ContextError extends Error {}

/** Tags treated as Sensitive by default unless explicitly unmarked. */
export const SENSITIVE_TAGS = new Set(['sensitive', 'private', 'payroll', 'hr', 'legal', 'confidential'])

export function isSensitiveTag(tag: string | undefined): boolean {
  const k = String(tag ?? '').trim().toLowerCase()
  return Boolean(k && SENSITIVE_TAGS.has(k))
}

export function isSensitiveItem(sensitive: boolean | undefined, tag: string | undefined): boolean {
  if (sensitive === true) return true
  if (sensitive === false) return false
  return isSensitiveTag(tag)
}

const KIND = /^[a-z][a-z0-9-]{0,39}$/
const DAY = /^\d{4}-\d{2}-\d{2}$/
export const MAX_TEXT = 1000
const MAX_TAGS = 10
const MAX_TAG = 80
export const MAX_SEARCH = 100

function notesFile(): string {
  return path.join(schedulerDir(), 'context', 'notes.jsonl')
}

function today(): string {
  return formatWallTime(Date.now(), workspaceTimeZone()).slice(0, 10)
}

// Words that name a kind of context (Metrics, Data) or that earlier
// versions used for one (numbers sources wrote "metrics" notes, findings
// sources "insight"): as a note's tag they made a summary in words look
// like a metric. On a note, each is read and written as "report".
const RENAMED: Record<string, string> = { metrics: 'report', metric: 'report', numbers: 'report', insight: 'report', insights: 'report', findings: 'report', records: 'report', data: 'report' }

/** A tag as it's kept: lowercase, the old words as "report". Unchecked. */
export function normalizeKind(kind: unknown): string {
  const k = String(kind ?? '').trim().toLowerCase()
  return RENAMED[k] ?? k
}

/** The words an agent's context scope lists (AgentConfig.context), as a
 * set. A source's tag says who reads what it brings in (a metric tagged
 * "sales" stays hidden from an agent that reads only "metrics"), so the
 * words keep their meaning, with two additions: a scope made for
 * "metrics" or "insight" notes reads their "report" notes too, and
 * "data" and "records" (its name before 0.5.90) are the same. */
export function scopeKinds(list: string[]): Set<string> {
  const words = list.map((k) => k.trim().toLowerCase()).filter(Boolean)
  const data = words.some((w) => w === 'data' || w === 'records')
  // "library" is the documents' old tag.
  const docs = words.some((w) => w === 'documents' || w === 'library')
  return new Set([...words, ...words.filter((w) => w !== 'data' && w !== 'records').map(normalizeKind), ...(data ? ['data', 'records'] : []), ...(docs ? ['documents', 'library'] : [])])
}

/** A tag, checked: a short lowercase word. A note's goes through
 * normalizeKind first (checkNote); a source's is kept as given. */
export function checkKind(kind: unknown): string {
  const k = String(kind ?? '').trim().toLowerCase()
  if (!KIND.test(k)) throw new ContextError('a tag must be a short lowercase word (letters, digits, -), e.g. "report" or "release"')
  return k
}

type NoteInput = { kind: unknown; text: unknown; about?: unknown; date?: unknown; link?: unknown; sensitive?: unknown; trust?: unknown; space?: unknown }

/** Adds a note, checked; `source` is set by the caller, never the model. */
export function addNote(input: NoteInput, source: string): ContextNote {
  const note: ContextNote = { id: `n_${randomBytes(6).toString('hex')}`, at: new Date().toISOString(), ...checkNote(input), source }
  mkdirSync(path.dirname(notesFile()), { recursive: true })
  appendFileSync(notesFile(), `${JSON.stringify(note)}\n`)
  return note
}

function checkNote(input: NoteInput): Pick<ContextNote, 'date' | 'kind' | 'text' | 'about' | 'link' | 'sensitive' | 'trust' | 'space'> {
  const kind = checkKind(normalizeKind(input.kind))
  const text = String(input.text ?? '').trim()
  if (!text) throw new ContextError('text is required')
  if (text.length > MAX_TEXT) throw new ContextError(`text is ${text.length} characters; keep a note under ${MAX_TEXT} (a summary, with a link to the detail)`)
  const about = input.about === undefined || input.about === null ? [] : input.about
  if (!Array.isArray(about) || about.length > MAX_TAGS) throw new ContextError(`about must be a list of up to ${MAX_TAGS} tags`)
  const tags = [...new Set(about.map((t) => String(t).trim().toLowerCase()).filter(Boolean))]
  if (tags.some((t) => t.length > MAX_TAG)) throw new ContextError(`each tag must be under ${MAX_TAG} characters`)
  const date = input.date === undefined || input.date === null || input.date === '' ? today() : String(input.date)
  if (!DAY.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) throw new ContextError('date must be YYYY-MM-DD')
  let link: string | undefined
  if (input.link !== undefined && input.link !== null && input.link !== '') {
    link = String(input.link)
    if (!/^(?:https?:\/\/|\/(?!\/))/.test(link) || link.length > 500) throw new ContextError('link must be an http(s) URL or local path under 500 characters')
  }
  const sensitive =
    input.sensitive === true
      ? true
      : input.sensitive === false && isSensitiveTag(kind)
        ? false
        : undefined
  const trust =
    input.trust === 'human_approved' || input.trust === 'unreviewed'
      ? input.trust
      : undefined
  const spaceId = normalizeSpaceId(input.space)
  const space = spaceId !== DEFAULT_SPACE_ID ? spaceId : undefined
  return {
    date,
    kind,
    text,
    about: tags,
    ...(link ? { link } : {}),
    ...(sensitive !== undefined ? { sensitive } : {}),
    ...(trust ? { trust } : {}),
    ...(space ? { space } : {}),
  }
}

function writeAll(notes: ContextNote[]): void {
  const file = notesFile()
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, notes.map((n) => `${JSON.stringify(n)}\n`).join(''))
  renameSync(`${file}.tmp`, file)
}

export function getNote(id: string): ContextNote | undefined {
  return readNotes().find((n) => n.id === id)
}

/** Changes a note's kind, text, tags, date or link (checked like a new
 * one); its id, source and time stay. Undefined when there's no such note. */
export function updateNote(id: string, patch: Partial<NoteInput>): ContextNote | undefined {
  const notes = readNotes()
  const i = notes.findIndex((n) => n.id === id)
  if (i < 0) return undefined
  const old = notes[i]!
  const next: ContextNote = { id: old.id, at: old.at, source: old.source, ...checkNote({ kind: old.kind, text: old.text, about: old.about, date: old.date, link: old.link, sensitive: old.sensitive, trust: old.trust, space: old.space, ...patch }), edited: new Date().toISOString() }
  notes[i] = next
  writeAll(notes)
  return next
}

export function deleteNote(id: string): boolean {
  const notes = readNotes()
  const kept = notes.filter((n) => n.id !== id)
  if (kept.length === notes.length) return false
  writeAll(kept)
  return true
}

export function readNotes(): ContextNote[] {
  const file = notesFile()
  if (!existsSync(file)) return []
  const notes: ContextNote[] = []
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try {
      const n = JSON.parse(line) as ContextNote
      if (n && typeof n.id === 'string' && typeof n.kind === 'string' && typeof n.text === 'string') notes.push({ ...n, kind: normalizeKind(n.kind), about: Array.isArray(n.about) ? n.about : [] })
    } catch {
      // A partial last line from a crash: skipped.
    }
  }
  return notes
}

export interface NoteQuery {
  /** Words that must all appear in the text or tags (any case). */
  query?: string
  kind?: string
  /** A tag the note must have, or a prefix ending in ":" ("campaign:"). */
  about?: string
  source?: string
  from?: string
  to?: string
  space?: string
  limit?: number
}

/** Newest first. `readable`: the kinds the reader may see (undefined = all).
 * When `allowSensitive` is false, notes marked Sensitive (or with a sensitive tag) are hidden. */
export function searchNotes(q: NoteQuery, readable?: Set<string>, allowSensitive = true): ContextNote[] {
  const words = (q.query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  const kind = q.kind === undefined ? undefined : normalizeKind(q.kind)
  const about = q.about?.trim().toLowerCase()
  const limit = Math.min(Math.max(Math.floor(Number(q.limit) || 20), 1), MAX_SEARCH)
  // Newest first: by day, then by when written, then by place in the file
  // (two notes can share a millisecond).
  const order = new Map<ContextNote, number>()
  return readNotes()
    .map((n, i) => (order.set(n, i), n))
    .filter((n) => matchesSpace(n.space, q.space))
    .filter((n) => allowSensitive || !isSensitiveItem(n.sensitive, n.kind))
    .filter((n) => !readable || readable.has(n.kind))
    .filter((n) => !kind || n.kind === kind)
    .filter((n) => !q.source || n.source === q.source)
    .filter((n) => !q.from || n.date >= q.from)
    .filter((n) => !q.to || n.date <= q.to)
    .filter((n) => !about || n.about.some((t) => (about.endsWith(':') ? t.startsWith(about) : t === about)))
    .filter((n) => {
      if (!words.length) return true
      const hay = `${n.text} ${n.about.join(' ')}`.toLowerCase()
      return words.every((w) => hay.includes(w))
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at) || order.get(b)! - order.get(a)!)
    .slice(0, limit)
}
