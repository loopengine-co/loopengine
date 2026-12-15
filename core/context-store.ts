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
import { schedulerDir } from './audit-store.js'
import { formatWallTime, workspaceTimeZone } from './time-zone.js'

export interface ContextNote {
  id: string
  /** When it was written (ISO). */
  at: string
  /** The day it's about (YYYY-MM-DD), by default the day it was written,
   * in the workspace's time zone. */
  date: string
  /** What sort of note: open words like metrics, release, posted,
   * feedback, run. */
  kind: string
  text: string
  /** Tags for what it's about: "campaign:hn-launch", "release:0.5.84". */
  about: string[]
  /** Who wrote it: an agent's name, or "system". */
  source: string
  link?: string
  /** When a person or a source last changed it (ISO). */
  edited?: string
}

export class ContextError extends Error {}

const KIND = /^[a-z][a-z0-9-]{0,39}$/
const DAY = /^\d{4}-\d{2}-\d{2}$/
const MAX_TEXT = 1000
const MAX_TAGS = 10
const MAX_TAG = 80
export const MAX_SEARCH = 100

function notesFile(): string {
  return path.join(schedulerDir(), 'context', 'notes.jsonl')
}

function today(): string {
  return formatWallTime(Date.now(), workspaceTimeZone()).slice(0, 10)
}

export function checkKind(kind: unknown): string {
  const k = String(kind ?? '').trim().toLowerCase()
  if (!KIND.test(k)) throw new ContextError('kind must be a short lowercase word (letters, digits, -), e.g. "metrics" or "release"')
  return k
}

type NoteInput = { kind: unknown; text: unknown; about?: unknown; date?: unknown; link?: unknown }

/** Adds a note, checked; `source` is set by the caller, never the model. */
export function addNote(input: NoteInput, source: string): ContextNote {
  const note: ContextNote = { id: `n_${randomBytes(6).toString('hex')}`, at: new Date().toISOString(), ...checkNote(input), source }
  mkdirSync(path.dirname(notesFile()), { recursive: true })
  appendFileSync(notesFile(), `${JSON.stringify(note)}\n`)
  return note
}

function checkNote(input: NoteInput): Pick<ContextNote, 'date' | 'kind' | 'text' | 'about' | 'link'> {
  const kind = checkKind(input.kind)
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
    if (!/^https?:\/\//.test(link) || link.length > 500) throw new ContextError('link must be an http(s) URL under 500 characters')
  }
  return { date, kind, text, about: tags, ...(link ? { link } : {}) }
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
  const next: ContextNote = { id: old.id, at: old.at, source: old.source, ...checkNote({ kind: old.kind, text: old.text, about: old.about, date: old.date, link: old.link, ...patch }), edited: new Date().toISOString() }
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
      if (n && typeof n.id === 'string' && typeof n.kind === 'string' && typeof n.text === 'string') notes.push({ ...n, about: Array.isArray(n.about) ? n.about : [] })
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
  limit?: number
}

/** Newest first. `readable`: the kinds the reader may see (undefined = all). */
export function searchNotes(q: NoteQuery, readable?: Set<string>): ContextNote[] {
  const words = (q.query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  const kind = q.kind?.trim().toLowerCase()
  const about = q.about?.trim().toLowerCase()
  const limit = Math.min(Math.max(Math.floor(Number(q.limit) || 20), 1), MAX_SEARCH)
  // Newest first: by day, then by when written, then by place in the file
  // (two notes can share a millisecond).
  const order = new Map<ContextNote, number>()
  return readNotes()
    .map((n, i) => (order.set(n, i), n))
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
