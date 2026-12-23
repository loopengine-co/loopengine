// A space's profile: what the business or team in this space does, written
// in plain words on the Context page. Kept in <scheduler dir>/context/profile-<space>.json
// (with a legacy fallback to goals/about.json for the default space).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { schedulerDir } from '../audit-store.js'
import { DEFAULT_SPACE_ID, normalizeSpaceId } from '../spaces.js'

let profileDir = process.cwd()

export function setProfileProject(projectDir: string): void {
  profileDir = projectDir
}

export interface WorkspaceProfile {
  about: string
  businessKind?: string
}

export function readProfile(spaceId?: string): WorkspaceProfile {
  const sid = normalizeSpaceId(spaceId)
  const primary = path.join(schedulerDir(), 'context', `profile-${sid}.json`)
  const files = sid === DEFAULT_SPACE_ID ? [primary, path.join(profileDir, 'goals', 'about.json')] : [primary]
  for (const file of files) {
    if (!existsSync(file)) continue
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
      return { about: typeof raw.about === 'string' ? raw.about : '', ...(typeof raw.businessKind === 'string' ? { businessKind: raw.businessKind } : {}) }
    } catch {}
  }
  return { about: '' }
}

export function writeSpaceProfile(spaceId: string, input: { about?: unknown; businessKind?: unknown }): WorkspaceProfile {
  const sid = normalizeSpaceId(spaceId)
  const file = path.join(schedulerDir(), 'context', `profile-${sid}.json`)
  const prev = readProfile(sid)
  const about = input.about === undefined ? prev.about : String(input.about ?? '').trim().slice(0, 2000)
  const businessKind = input.businessKind === undefined
    ? prev.businessKind
    : (typeof input.businessKind === 'string' && input.businessKind.trim() ? input.businessKind.trim().slice(0, 60) : undefined)
  const next: WorkspaceProfile = { about, ...(businessKind ? { businessKind } : {}) }
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, JSON.stringify(next, null, 2))
  renameSync(`${file}.tmp`, file)
  return next
}
