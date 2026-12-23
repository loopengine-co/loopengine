// Space documents: policies, contracts, price lists, briefs, and SOPs that
// agents in this space can search and read on demand via system_context_documents.
//
// Each document's text (pasted, or uploaded from .pdf / .txt / .md), up to
// 300,000 characters, is kept in <scheduler dir>/context/library/<id>.txt,
// with its metadata in context/library.json. Its tag and sensitive flag
// control which agents can read it ("documents" by default; "legal" or "hr"
// or `sensitive: true` for documents restricted to Full (+ Sensitive) agents).
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { DEFAULT_SPACE_ID, matchesSpace, normalizeSpaceId } from '../spaces.js'
import { checkKind, isSensitiveItem, isSensitiveTag } from './access.js'
import { ContextError, contextFile, readList, textOf, writeList } from './lists.js'

export const DOC_TYPES = ['contract', 'policy', 'price_list', 'other'] as const
export type DocType = (typeof DOC_TYPES)[number]

export interface LibraryDoc {
  id: string
  title: string
  type: DocType
  /** Who reads it: agents whose context scope lists this tag ("documents" by default). */
  tag: string
  /** Explicit sensitivity override: true hides from Standard agents; false overrides a sensitive tag. */
  sensitive?: boolean
  space?: string
  link?: string
  /** Characters of text kept. */
  chars: number
  createdAt: string
  updatedAt: string
}

export type DocInput = Partial<Pick<LibraryDoc, 'title' | 'type' | 'tag' | 'link' | 'sensitive' | 'space'>> & { text?: unknown }

const FILE = 'library.json'
const MAX_DOCS = 300
export const MAX_DOC_CHARS = 300_000

export function readLibrary(): LibraryDoc[] {
  // "library" was the default tag before it was "documents".
  return readList<LibraryDoc>(FILE).map((d) => (d.tag === 'library' ? { ...d, tag: 'documents' } : d))
}

function textFile(id: string): string {
  return path.join(path.dirname(contextFile(FILE)), 'library', `${id}.txt`)
}

export function readDocText(id: string): string {
  if (!/^doc_[a-f0-9]+$/.test(id)) return ''
  const file = textFile(id)
  return existsSync(file) ? readFileSync(file, 'utf8') : ''
}

function checkText(v: unknown): string {
  const text = typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim() : ''
  if (!text) throw new ContextError('a document needs its text: paste it, or upload a .pdf, .txt or .md file')
  if (text.length > MAX_DOC_CHARS) throw new ContextError(`that's ${text.length.toLocaleString('en-US')} characters; a document can have up to ${MAX_DOC_CHARS.toLocaleString('en-US')}`)
  return text
}

function check(input: DocInput, old?: LibraryDoc): Pick<LibraryDoc, 'title' | 'type' | 'tag' | 'link' | 'sensitive' | 'space'> {
  const pick = <K extends keyof DocInput>(k: K) => (input[k] === undefined ? old?.[k as keyof LibraryDoc] : input[k]) as DocInput[K]
  const title = textOf(pick('title'), 120)
  if (!title) throw new ContextError('title is required (up to 120 characters)')
  const type = (pick('type') ?? 'other') as DocType
  if (!DOC_TYPES.includes(type)) throw new ContextError(`type must be one of ${DOC_TYPES.join(', ')}`)
  const link = textOf(pick('link'), 500)
  if (link && !/^https?:\/\//.test(link)) throw new ContextError('link must be an http(s) address')
  const tag = checkKind(pick('tag') || 'documents')
  const rawSens = pick('sensitive')
  const sensitive =
    rawSens === true
      ? true
      : rawSens === false && isSensitiveTag(tag)
        ? false
        : undefined
  const spaceId = normalizeSpaceId(pick('space'))
  const space = spaceId !== DEFAULT_SPACE_ID ? spaceId : undefined
  return { title, type, tag, ...(sensitive !== undefined ? { sensitive } : {}), ...(space ? { space } : {}), ...(link ? { link } : {}) }
}

export function createDoc(input: DocInput, now = new Date()): LibraryDoc {
  const list = readLibrary()
  if (list.length >= MAX_DOCS) throw new ContextError(`a workspace can hold up to ${MAX_DOCS} documents`)
  const text = checkText(input.text)
  const doc: LibraryDoc = { id: `doc_${randomBytes(5).toString('hex')}`, ...check(input), chars: text.length, createdAt: now.toISOString(), updatedAt: now.toISOString() }
  mkdirSync(path.dirname(textFile(doc.id)), { recursive: true })
  writeFileSync(textFile(doc.id), text)
  writeList(FILE, [...list, doc])
  return doc
}

/** Changes a document's details or replaces its text. */
export function updateDoc(id: string, patch: DocInput | Record<string, unknown>, now = new Date()): LibraryDoc | undefined {
  const list = readLibrary()
  const i = list.findIndex((d) => d.id === id)
  if (i < 0) return undefined
  const old = { ...list[i]! }
  const raw = patch as Record<string, unknown>
  if (raw.link === null || raw.link === '') delete old.link
  const clean = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== null && v !== '')) as DocInput
  let chars = old.chars
  if (clean.text !== undefined) {
    const text = checkText(clean.text)
    writeFileSync(textFile(id), text)
    chars = text.length
  }
  list[i] = { id, ...check(clean, old), chars, createdAt: old.createdAt, updatedAt: now.toISOString() }
  writeList(FILE, list)
  return list[i]
}

export function deleteDoc(id: string): boolean {
  const list = readLibrary()
  const kept = list.filter((d) => d.id !== id)
  if (kept.length === list.length) return false
  writeList(FILE, kept)
  rmSync(textFile(id), { force: true })
  return true
}

// ---- Reading ---------------------------------------------------------------

export interface DocHit {
  id: string
  title: string
  type: DocType
  /** Where in the text each passage starts, to read on from with readDoc. */
  passages: { at: number; text: string }[]
}

/** Documents holding every word of `query` (any case), with the passages
 * around the first word's places. `readable`: the tags allowed. */
export function searchLibrary(query: string, readable?: Set<string>, limit = 10, allowSensitive = true, space?: string): DocHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const hits: DocHit[] = []
  for (const doc of readLibrary()) {
    if (space !== undefined && !matchesSpace(doc.space, space)) continue
    if (!allowSensitive && isSensitiveItem(doc.sensitive, doc.tag)) continue
    if (readable && !readable.has(doc.tag)) continue
    const text = readDocText(doc.id)
    const lower = text.toLowerCase()
    if (!words.every((w) => lower.includes(w) || doc.title.toLowerCase().includes(w))) continue
    const passages: DocHit['passages'] = []
    let from = 0
    while (passages.length < 3) {
      const i = lower.indexOf(words[0]!, from)
      if (i < 0) break
      const at = Math.max(0, i - 200)
      passages.push({ at, text: text.slice(at, i + 400).replace(/\s+/g, ' ').trim() })
      from = i + 600
    }
    hits.push({ id: doc.id, title: doc.title, type: doc.type, passages })
    if (hits.length >= limit) break
  }
  return hits
}

/** Part of a document's text: `chars` from `at`, and where the next part starts. */
export function readDoc(id: string, at = 0, chars = 6000): { text: string; at: number; next?: number; of: number } {
  const text = readDocText(id)
  const start = Math.max(0, Math.min(Math.floor(at) || 0, text.length))
  const size = Math.min(Math.max(Math.floor(chars) || 6000, 500), 12_000)
  const part = text.slice(start, start + size)
  return { text: part, at: start, ...(start + size < text.length ? { next: start + size } : {}), of: text.length }
}
