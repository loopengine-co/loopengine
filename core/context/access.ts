// Three-tier Agent Access control over the workspace's Context layer:
//
// - off:       Agent has no workspace Context tools (isolated).
// - shared:    Policies, facts, releases, public Library docs and general
//              digests (safe default for customer-facing or narrow agents).
// - internal:  Shared + Metrics, Targets, Plans, Team, Live Records and
//              Cost Checks — while blocking sensitive tags (sensitive, hr,
//              payroll, legal, confidential).
// - sensitive: Full workspace Context access, including sensitive/HR/legal
//              items (for Chief of Staff, finance, and leadership agents).
//
// Overrides live in <schedulerDir>/context/access.json (written atomically),
// so changing an agent's tier on the Context page takes effect on its very
// next run without editing agent TypeScript files or restarting the server.
// Agents without an explicit override keep their code-defined AgentConfig.context.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { AgentConfig } from '../agent-config.js'
import { schedulerDir } from '../audit-store.js'
import { ContextError, readNotes, scopeKinds } from './notes.js'
import { readSources } from './sources.js'
import { readLibrary } from './library.js'

export type AccessTier = 'off' | 'shared' | 'internal' | 'sensitive'
export type ItemVisibility = 'shared' | 'internal' | 'sensitive'

export const ACCESS_TIERS: readonly AccessTier[] = ['off', 'shared', 'internal', 'sensitive']

/** Tags restricted to agents granted the `sensitive` tier (or explicit code scope). */
export const SENSITIVE_TAGS = new Set(['sensitive', 'payroll', 'hr', 'legal', 'confidential'])

/** Tags readable by the `shared` tier (safe for customer-facing / general agents). */
export const SHARED_TAGS = new Set(['fact', 'policy', 'library', 'release', 'posted', 'product', 'decision', 'report', 'run', 'docs'])

/** Additional operational tags readable by the `internal` tier. */
export const INTERNAL_TAGS = new Set([
  ...SHARED_TAGS,
  'metrics',
  'targets',
  'plans',
  'people',
  'about',
  'records',
  'data',
  'check',
  'review',
  'feedback',
  'customers',
  'sales',
  'support',
  'operations',
  'marketing',
  'team',
  'internal',
])

const SHARED_WRITE_TAGS = ['fact', 'report', 'posted', 'release', 'feedback', 'run']

export interface TierMeta {
  id: AccessTier
  label: string
  description: string
}

export const TIER_META: readonly TierMeta[] = [
  { id: 'off', label: 'Off', description: 'No access to workspace Context.' },
  { id: 'shared', label: 'Shared', description: 'Policies, facts, releases, general docs & digests.' },
  { id: 'internal', label: 'Internal', description: 'Shared + metrics, targets, plans, team, live records & checks (blocks sensitive/HR/legal).' },
  { id: 'sensitive', label: 'Sensitive', description: 'Full access, including sensitive, payroll, HR and legal items.' },
]

function accessFile(): string {
  return path.join(schedulerDir(), 'context', 'access.json')
}

export function readAccessOverrides(): Record<string, AccessTier> {
  const file = accessFile()
  if (!existsSync(file)) return {}
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out: Record<string, AccessTier> = {}
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === 'string' && ACCESS_TIERS.includes(v as AccessTier)) out[k] = v as AccessTier
    }
    return out
  } catch {
    return {}
  }
}

function writeAccessOverrides(map: Record<string, AccessTier>): void {
  const file = accessFile()
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, JSON.stringify(map, null, 2))
  renameSync(`${file}.tmp`, file)
}

export function getAgentAccessOverride(agentName: string): AccessTier | undefined {
  return readAccessOverrides()[agentName]
}

/** Saves (or with null, clears) an agent's Context access tier override. */
export function setAgentAccessTier(agentName: string, tier: unknown): AccessTier | undefined {
  const name = String(agentName ?? '').trim()
  if (!name || name.length > 100) throw new ContextError('agent name is required')
  const map = readAccessOverrides()
  if (tier === null || tier === undefined || tier === '') {
    delete map[name]
    writeAccessOverrides(map)
    return undefined
  }
  const t = String(tier).trim().toLowerCase() as AccessTier
  if (!ACCESS_TIERS.includes(t)) throw new ContextError('tier must be off, shared, internal or sensitive')
  map[name] = t
  writeAccessOverrides(map)
  return t
}

/** Classifies a source's noteKind or library document's tag into one of the 3 tiers. */
export function tagVisibility(tag: string | undefined): ItemVisibility {
  const k = String(tag ?? '').trim().toLowerCase()
  if (!k) return 'shared'
  if (SENSITIVE_TAGS.has(k)) return 'sensitive'
  if (SHARED_TAGS.has(k)) return 'shared'
  return 'internal'
}

function workspaceNonSensitiveTags(): string[] {
  const extra = new Set<string>()
  for (const s of readSources()) {
    const k = s.noteKind.trim().toLowerCase()
    if (k && !SENSITIVE_TAGS.has(k)) extra.add(k)
  }
  for (const d of readLibrary()) {
    const k = d.tag.trim().toLowerCase()
    if (k && !SENSITIVE_TAGS.has(k)) extra.add(k)
  }
  for (const n of readNotes()) {
    const k = n.kind.trim().toLowerCase()
    if (k && !SENSITIVE_TAGS.has(k)) extra.add(k)
  }
  return [...extra]
}

/** Converts a 3-tier access setting into an AgentConfig['context'] scope. */
export function tierToContextScope(tier: AccessTier, extraNonSensitive: string[] = []): AgentConfig['context'] {
  if (tier === 'off') return false
  if (tier === 'sensitive') return undefined
  if (tier === 'shared') return { read: [...SHARED_TAGS], write: [...SHARED_WRITE_TAGS] }
  const read = new Set<string>(INTERNAL_TAGS)
  for (const k of extraNonSensitive) {
    const norm = k.trim().toLowerCase()
    if (norm && !SENSITIVE_TAGS.has(norm)) read.add(norm)
  }
  return { read: [...read], write: ['*'] }
}

/** Effective context scope for an agent run: UI override (access.json) wins
 * over code-defined config.context; when no override is set, code config stays. */
export function effectiveContextScope(agentName: string, codeScope: AgentConfig['context']): AgentConfig['context'] {
  const override = getAgentAccessOverride(agentName)
  if (!override) return codeScope
  return tierToContextScope(override, override === 'internal' ? workspaceNonSensitiveTags() : [])
}

/** Infers the closest display tier for a code-defined AgentConfig.context. */
export function inferTierFromScope(scope: AgentConfig['context']): { tier: AccessTier | 'custom'; summary: string } {
  if (scope === false) return { tier: 'off', summary: 'Context is off' }
  if (!scope || !scope.read || scope.read.includes('*')) return { tier: 'sensitive', summary: 'Full access (all tags)' }
  const set = scopeKinds(scope.read)
  const hasSensitive = [...SENSITIVE_TAGS].some((t) => set.has(t))
  if (hasSensitive) return { tier: 'custom', summary: `Custom (${scope.read.join(', ')})` }
  const hasInternal = ['metrics', 'records', 'plans', 'targets', 'people', 'check'].some((t) => set.has(t))
  if (hasInternal && set.has('metrics') && set.has('records')) return { tier: 'internal', summary: 'Internal (metrics, records, plans, docs)' }
  if (!hasInternal && [...set].every((t) => SHARED_TAGS.has(t))) return { tier: 'shared', summary: `Shared (${scope.read.join(', ')})` }
  return { tier: 'custom', summary: `Custom (${scope.read.join(', ')})` }
}

export interface AgentAccessView {
  name: string
  displayName?: string
  tier: AccessTier | 'custom'
  overridden: boolean
  summary: string
}

export function describeAgentAccess(
  agents: { name: string; displayName?: string; context: AgentConfig['context'] }[],
): { agents: AgentAccessView[]; tiers: readonly TierMeta[]; sensitiveTags: string[] } {
  const overrides = readAccessOverrides()
  const list: AgentAccessView[] = agents.map((a) => {
    const ov = overrides[a.name]
    if (ov) {
      const meta = TIER_META.find((m) => m.id === ov)!
      return { name: a.name, ...(a.displayName ? { displayName: a.displayName } : {}), tier: ov, overridden: true, summary: meta.description }
    }
    const inferred = inferTierFromScope(a.context)
    return { name: a.name, ...(a.displayName ? { displayName: a.displayName } : {}), tier: inferred.tier, overridden: false, summary: inferred.summary }
  })
  return { agents: list, tiers: TIER_META, sensitiveTags: [...SENSITIVE_TAGS] }
}
