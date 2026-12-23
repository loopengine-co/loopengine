// Simple Context Access control for everyday work & life:
//
// - off:      Isolated — agent has no workspace Context tools.
// - standard: Default — reads normal workspace context (everything except
//             items marked Sensitive). Works out of the box on Day 1.
// - full:     Full (+ Sensitive) — also reads items marked Sensitive
//             (payroll, HR, legal, private, or anything with the Sensitive
//             checkbox ticked).
//
// Overrides live in <schedulerDir>/context/access.json (written atomically),
// so changing an agent's level in the console takes effect on its next run
// without editing agent.ts or restarting the server. Each agent view reports
// whether the active level comes from `default`, `code` (agent.ts), or
// `override` (set in console), along with what Reset will revert to.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { AgentConfig } from '../agent-config.js'
import { schedulerDir } from '../audit-store.js'
import { ContextError } from './lists.js'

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

/** A document tag, checked: a short lowercase word (e.g. "documents", "legal", "hr"). */
export function checkKind(kind: unknown): string {
  const k = String(kind ?? '').trim().toLowerCase()
  if (!KIND.test(k)) throw new ContextError('a tag must be a short lowercase word (letters, digits, -), e.g. "documents" or "legal"')
  return k
}

/** Normalized words listed in an agent's context scope (keeping the old "library" alias for "documents"). */
export function scopeKinds(list: string[]): Set<string> {
  const words = list.map((k) => k.trim().toLowerCase()).filter(Boolean)
  const docs = words.some((w) => w === 'documents' || w === 'library')
  return new Set([...words, ...(docs ? ['documents', 'library'] : [])])
}

export type AccessTier = 'off' | 'standard' | 'full'
export type AccessSource = 'default' | 'code' | 'override'

export const ACCESS_TIERS: readonly AccessTier[] = ['off', 'standard', 'full']

export interface TierMeta {
  id: AccessTier
  label: string
  description: string
}

export const TIER_META: readonly TierMeta[] = [
  { id: 'off', label: 'Off', description: 'Isolated: no access to workspace Context.' },
  { id: 'standard', label: 'Standard', description: 'Normal workspace context (hides Sensitive items).' },
  { id: 'full', label: 'Full (+ Sensitive)', description: 'Full access, including Sensitive items (payroll, HR, legal, private).' },
]

function accessFile(): string {
  return path.join(schedulerDir(), 'context', 'access.json')
}

function normalizeStoredTier(raw: unknown): AccessTier | undefined {
  if (typeof raw !== 'string') return undefined
  const t = raw.trim().toLowerCase()
  if (t === 'off' || t === 'standard' || t === 'full') return t
  // Seamless migration from earlier 4-tier names if present on disk.
  if (t === 'shared' || t === 'internal') return 'standard'
  if (t === 'sensitive') return 'full'
  return undefined
}

export function readAccessOverrides(): Record<string, AccessTier> {
  const file = accessFile()
  if (!existsSync(file)) return {}
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out: Record<string, AccessTier> = {}
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      const norm = normalizeStoredTier(v)
      if (norm) out[k] = norm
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

/** Saves (or with null/empty, clears) an agent's Context access override. */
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
  if (!ACCESS_TIERS.includes(t)) throw new ContextError('tier must be off, standard or full')
  map[name] = t
  writeAccessOverrides(map)
  return t
}

/** Converts an access tier into an AgentConfig['context'] scope. */
export function tierToContextScope(tier: AccessTier): AgentConfig['context'] {
  if (tier === 'off') return false
  if (tier === 'full') return { sensitive: true }
  return { sensitive: false }
}

/** Effective context scope for an agent run:
 * 1. Console override in context/access.json (if set),
 * 2. Code-defined AgentConfig.context in agent.ts (if set),
 * 3. Default: Standard ({ sensitive: false }) — hides Sensitive items by default. */
export function effectiveContextScope(agentName: string, codeScope: AgentConfig['context']): AgentConfig['context'] {
  const override = getAgentAccessOverride(agentName)
  if (override) return tierToContextScope(override)
  if (codeScope !== undefined) return codeScope
  return { sensitive: false }
}

/** Whether a resolved context scope permits reading Sensitive items. */
export function scopeAllowsSensitive(scope: AgentConfig['context']): boolean {
  if (scope === false) return false
  if (!scope) return true
  if (scope.sensitive === false) return false
  if (scope.sensitive === true) return true
  if (!scope.read || scope.read.includes('*')) return true
  return [...scopeKinds(scope.read)].some((t) => SENSITIVE_TAGS.has(t))
}

/** Infers the display tier and origin for a code-defined (or omitted) AgentConfig.context. */
export function inferTierFromScope(scope: AgentConfig['context']): {
  tier: AccessTier | 'custom'
  source: 'default' | 'code'
  summary: string
} {
  if (scope === undefined) {
    return { tier: 'standard', source: 'default', summary: 'Normal workspace context (hides Sensitive items)' }
  }
  if (scope === false) {
    return { tier: 'off', source: 'code', summary: 'Context is off' }
  }
  const hasCustomRead = Boolean(scope.read && !scope.read.includes('*'))
  const hasCustomWrite = Boolean(scope.write && !scope.write.includes('*'))
  if (!hasCustomRead && !hasCustomWrite) {
    if (scope.sensitive === false) {
      return { tier: 'standard', source: 'code', summary: 'Normal workspace context (hides Sensitive items)' }
    }
    return { tier: 'full', source: 'code', summary: 'Full access (including Sensitive items)' }
  }
  const parts: string[] = []
  if (hasCustomRead) parts.push(`read: ${scope.read!.join(', ') || 'none'}`)
  if (hasCustomWrite) parts.push(`write: ${scope.write!.join(', ') || 'none'}`)
  return { tier: 'custom', source: 'code', summary: `Custom (${parts.join('; ')})` }
}

export interface AgentAccessView {
  name: string
  displayName?: string
  tier: AccessTier | 'custom'
  source: AccessSource
  overridden: boolean
  summary: string
  /** What this agent falls back to when Reset is clicked. */
  baseSource: 'default' | 'code'
  baseTier: AccessTier | 'custom'
  baseSummary: string
}

export function describeAgentAccess(
  agents: { name: string; displayName?: string; context: AgentConfig['context'] }[],
): { agents: AgentAccessView[]; tiers: readonly TierMeta[]; sensitiveTags: string[] } {
  const overrides = readAccessOverrides()
  const list: AgentAccessView[] = agents.map((a) => {
    const base = inferTierFromScope(a.context)
    const ov = overrides[a.name]
    if (ov) {
      const meta = TIER_META.find((m) => m.id === ov)!
      return {
        name: a.name,
        ...(a.displayName ? { displayName: a.displayName } : {}),
        tier: ov,
        source: 'override',
        overridden: true,
        summary: meta.description,
        baseSource: base.source,
        baseTier: base.tier,
        baseSummary: base.summary,
      }
    }
    return {
      name: a.name,
      ...(a.displayName ? { displayName: a.displayName } : {}),
      tier: base.tier,
      source: base.source,
      overridden: false,
      summary: base.summary,
      baseSource: base.source,
      baseTier: base.tier,
      baseSummary: base.summary,
    }
  })
  return { agents: list, tiers: TIER_META, sensitiveTags: [...SENSITIVE_TAGS] }
}
