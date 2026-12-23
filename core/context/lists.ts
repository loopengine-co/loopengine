// Small JSON lists in <scheduler dir>/context/ (jobs.json, library.json…):
// read whole, written to a temporary file and renamed over the old one,
// so a crash never leaves half a file.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { schedulerDir } from '../audit-store.js'
import { formatWallTime, workspaceTimeZone } from '../utils/time-zone.js'

export class ContextError extends Error {}

export function contextFile(name: string): string {
  return path.join(schedulerDir(), 'context', name)
}

export function readList<T>(name: string): T[] {
  const file = contextFile(name)
  if (!existsSync(file)) return []
  try {
    const list = JSON.parse(readFileSync(file, 'utf8')) as unknown
    return Array.isArray(list) ? (list as T[]) : []
  } catch {
    return []
  }
}

export function writeList<T>(name: string, list: T[]): void {
  const file = contextFile(name)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, JSON.stringify(list, null, 2))
  renameSync(`${file}.tmp`, file)
}

/** Today in the workspace's time zone, YYYY-MM-DD. */
export function workspaceToday(now = Date.now()): string {
  return formatWallTime(now, workspaceTimeZone()).slice(0, 10)
}

/** Trimmed text up to `max`, or undefined when empty. */
export function textOf(v: unknown, max: number): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** A day (YYYY-MM-DD), or undefined for none. */
export function dayOf(v: unknown, what: string): string | undefined {
  if (v === undefined || v === null || v === '') return undefined
  const d = String(v)
  if (!DAY.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`))) throw new ContextError(`${what} must be a date, YYYY-MM-DD`)
  return d
}

/** Extracts and parses one JSON object from a model reply, handling markdown
 * code fences and surrounding prose without crashing on extra braces. Throws
 * ContextError with `errorMessage` when no valid JSON object is found. */
export function parseModelJson<T = Record<string, unknown>>(reply: string, errorMessage: string): T {
  const candidates: string[] = []
  for (const m of reply.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) {
    const inner = m[1]?.trim()
    if (inner?.startsWith('{')) candidates.push(inner)
  }
  const first = reply.indexOf('{')
  const last = reply.lastIndexOf('}')
  if (first >= 0 && last > first) candidates.push(reply.slice(first, last + 1))

  // Also walk balanced top-level `{ ... }` spans in case prose before/after includes braces.
  let depth = 0
  let start = -1
  let inStr = false
  let escaped = false
  for (let i = 0; i < reply.length; i++) {
    const ch = reply[i]!
    if (inStr) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') { inStr = true; continue }
    if (ch === '{') {
      if (depth === 0) start = i
      depth++
    } else if (ch === '}' && depth > 0) {
      depth--
      if (depth === 0 && start >= 0) {
        candidates.push(reply.slice(start, i + 1))
        start = -1
      }
    }
  }

  for (const raw of candidates) {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as T
    } catch {}
  }
  throw new ContextError(errorMessage)
}
