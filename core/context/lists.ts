// Small JSON lists in <scheduler dir>/context/ (people.json, plans.json,
// library.json…): read whole, written to a temporary file and renamed
// over the old one, so a crash never leaves half a file.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { schedulerDir } from '../audit-store.js'
import { formatWallTime, workspaceTimeZone } from '../utils/time-zone.js'
import { ContextError } from './notes.js'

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
