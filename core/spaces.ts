// Spaces: lightweight functional areas inside one LoopEngine workspace
// (e.g. "Default", "Ads", "Customer Service", "Personal").
//
// Global (workspace-wide): Models, API keys, OAuth / MCP App connections,
// Channels, Audit, and Settings.
// Per-Space: Agents, Context (notes, docs, learned rules, sources, plans),
// Radar backlog & blips, and space-filtered Inbox (with an All-spaces toggle).
//
// Backwards compatibility: existing agents, Context items, and Radar state
// without an explicit `space` field automatically belong to the `default`
// space — and the `default` space's display name can be freely renamed.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { schedulerDir } from './audit-store.js'

export const DEFAULT_SPACE_ID = 'default'
const SPACE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export class SpaceError extends Error {}

export interface Space {
  id: string
  name: string
  description?: string
  createdAt: string
}

export interface SpacesFile {
  spaces: Space[]
  /** agentName -> spaceId (unmapped agents belong to 'default'). */
  agentSpaces: Record<string, string>
}

function spacesPath(): string {
  return path.join(schedulerDir(), 'spaces.json')
}

export function normalizeSpaceId(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  if (!s || s === DEFAULT_SPACE_ID) return DEFAULT_SPACE_ID
  return SPACE_ID_PATTERN.test(s) ? s : DEFAULT_SPACE_ID
}

/** True when an item tagged with `itemSpace` (undefined => 'default') belongs
 * to `requestedSpace`. Passing undefined or 'all' matches every space. */
export function matchesSpace(itemSpace: string | undefined, requestedSpace?: string | null): boolean {
  if (!requestedSpace) return true
  const req = requestedSpace.trim().toLowerCase()
  if (!req || req === 'all') return true
  return normalizeSpaceId(itemSpace) === normalizeSpaceId(req)
}

function slugifySpace(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '')
  return slug || 'space'
}

function defaultSpace(): Space {
  return {
    id: DEFAULT_SPACE_ID,
    name: 'Default',
    createdAt: new Date(0).toISOString(),
  }
}

function readSpacesFile(): SpacesFile {
  const file = spacesPath()
  if (!existsSync(file)) {
    return { spaces: [defaultSpace()], agentSpaces: {} }
  }
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<SpacesFile>
    const list = Array.isArray(raw.spaces)
      ? raw.spaces.filter((s): s is Space => Boolean(s && typeof s.id === 'string' && typeof s.name === 'string'))
      : []
    if (!list.some((s) => s.id === DEFAULT_SPACE_ID)) {
      list.unshift(defaultSpace())
    }
    const agentSpaces = raw.agentSpaces && typeof raw.agentSpaces === 'object' && !Array.isArray(raw.agentSpaces)
      ? Object.fromEntries(
          Object.entries(raw.agentSpaces).filter(([k, v]) => typeof k === 'string' && typeof v === 'string'),
        )
      : {}
    return { spaces: list, agentSpaces }
  } catch {
    return { spaces: [defaultSpace()], agentSpaces: {} }
  }
}

function writeSpacesFile(data: SpacesFile): void {
  const file = spacesPath()
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2))
  renameSync(`${file}.tmp`, file)
}

export function readSpaces(): Space[] {
  return readSpacesFile().spaces
}

export function getSpace(id: string): Space | undefined {
  return readSpacesFile().spaces.find((s) => s.id === id)
}

export function createSpace(input: { name: string; description?: string }): Space {
  const name = String(input.name ?? '').trim().slice(0, 60)
  if (!name) throw new SpaceError('Space name is required.')
  const data = readSpacesFile()
  const base = slugifySpace(name)
  let id = base === DEFAULT_SPACE_ID || base === 'all' ? `${base}-space` : base
  for (let i = 2; data.spaces.some((s) => s.id === id); i++) id = `${base}-${i}`
  const desc = typeof input.description === 'string' && input.description.trim() ? input.description.trim().slice(0, 200) : undefined
  const space: Space = {
    id,
    name,
    ...(desc ? { description: desc } : {}),
    createdAt: new Date().toISOString(),
  }
  data.spaces.push(space)
  writeSpacesFile(data)
  return space
}

/** Renames or updates a space's description — works for the `default` space too! */
export function renameSpace(id: string, input: { name?: string; description?: string | null }): Space {
  const data = readSpacesFile()
  const found = data.spaces.find((s) => s.id === id)
  if (!found) throw new SpaceError(`Space "${id}" not found.`)
  if (input.name !== undefined) {
    const nextName = String(input.name).trim().slice(0, 60)
    if (!nextName) throw new SpaceError('Space name cannot be empty.')
    found.name = nextName
  }
  if (input.description !== undefined) {
    const desc = input.description === null ? '' : String(input.description).trim().slice(0, 200)
    if (desc) found.description = desc
    else delete found.description
  }
  writeSpacesFile(data)
  return found
}

/** Deletes a non-default space, safely re-homing its agents back to `default`. */
export function deleteSpace(id: string): boolean {
  if (id === DEFAULT_SPACE_ID) throw new SpaceError('The default space cannot be deleted (you can rename it anytime).')
  const data = readSpacesFile()
  const idx = data.spaces.findIndex((s) => s.id === id)
  if (idx === -1) return false
  data.spaces.splice(idx, 1)
  for (const [agent, sid] of Object.entries(data.agentSpaces)) {
    if (sid === id) delete data.agentSpaces[agent]
  }
  writeSpacesFile(data)
  return true
}

export function getAgentSpace(agentName: string): string {
  const data = readSpacesFile()
  const assigned = data.agentSpaces[agentName]
  if (!assigned) return DEFAULT_SPACE_ID
  return data.spaces.some((s) => s.id === assigned) ? assigned : DEFAULT_SPACE_ID
}

export function setAgentSpace(agentName: string, spaceId: string): string {
  const data = readSpacesFile()
  const target = normalizeSpaceId(spaceId)
  if (!data.spaces.some((s) => s.id === target)) {
    throw new SpaceError(`Space "${spaceId}" not found.`)
  }
  if (target === DEFAULT_SPACE_ID) delete data.agentSpaces[agentName]
  else data.agentSpaces[agentName] = target
  writeSpacesFile(data)
  return target
}

export function listAgentSpaces(): Record<string, string> {
  return readSpacesFile().agentSpaces
}
