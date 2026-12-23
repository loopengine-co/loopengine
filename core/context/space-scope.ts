// What a space covers besides its description (the profile) and its jobs:
// rules that hold for every job in it, and which of the workspace's
// connected apps are in scope, with what agents here may read and change.
// Kept in <scheduler dir>/context/scope.json, one entry per space.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { normalizeSpaceId } from '../spaces.js'
import { contextFile, textOf } from './lists.js'

export interface ScopeApp {
  appName: string
  /** What agents in this space may read with it, in a person's words. */
  reads?: string
  /** What they may change with it. */
  changes?: string
}

export interface SpaceScope {
  rules: string[]
  apps: ScopeApp[]
  /** When agents' runs were last looked at for suggested jobs. */
  runsCheckedAt?: string
}

const FILE = 'scope.json'

function readAll(): Record<string, SpaceScope> {
  const file = contextFile(FILE)
  if (!existsSync(file)) return {}
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, SpaceScope>) : {}
  } catch {
    return {}
  }
}

function writeAll(all: Record<string, SpaceScope>): void {
  const file = contextFile(FILE)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, JSON.stringify(all, null, 2))
  renameSync(`${file}.tmp`, file)
}

export function readScope(space?: string): SpaceScope {
  const s = readAll()[normalizeSpaceId(space)]
  return { rules: Array.isArray(s?.rules) ? s.rules : [], apps: Array.isArray(s?.apps) ? s.apps : [], ...(typeof s?.runsCheckedAt === 'string' ? { runsCheckedAt: s.runsCheckedAt } : {}) }
}

export function writeScopeRules(space: string | undefined, rules: unknown): SpaceScope {
  const all = readAll()
  const id = normalizeSpaceId(space)
  const clean = Array.isArray(rules) ? rules.map((r) => textOf(r, 300)).filter((r): r is string => Boolean(r)).slice(0, 20) : []
  all[id] = { ...readScope(id), rules: clean }
  writeAll(all)
  return all[id]!
}

export function writeScopeApps(space: string | undefined, apps: unknown): SpaceScope {
  const all = readAll()
  const id = normalizeSpaceId(space)
  const seen = new Set<string>()
  const clean: ScopeApp[] = []
  for (const a of Array.isArray(apps) ? apps : []) {
    const o = (typeof a === 'string' ? { appName: a } : a) as Record<string, unknown> | null
    const appName = textOf(o?.appName, 80)
    if (!appName || seen.has(appName)) continue
    seen.add(appName)
    const reads = textOf(o?.reads, 200)
    const changes = textOf(o?.changes, 200)
    clean.push({ appName, ...(reads ? { reads } : {}), ...(changes ? { changes } : {}) })
  }
  all[id] = { ...readScope(id), apps: clean.slice(0, 30) }
  writeAll(all)
  return all[id]!
}

/** Notes that the space's agents' runs were looked at for suggested jobs. */
export function markRunsChecked(space: string | undefined, at = new Date()): void {
  const all = readAll()
  const id = normalizeSpaceId(space)
  all[id] = { ...readScope(id), runsCheckedAt: at.toISOString() }
  writeAll(all)
}
