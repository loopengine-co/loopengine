// Agent gateway-tools.yml persistence, resolution, mtime caching, and
// actauth.yml rule seeding/cleanup across all supported gateway providers
// (Composio, Scalekit, Nango, Arcade).
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse as parseYaml, parseDocument, stringify as stringifyYaml } from 'yaml'
import type { ToolDefinition } from '../agent-config.js'
import { agentDir } from '../agent-env.js'
import { getGatewayProvider } from './providers.js'
import {
  gatewayToolName,
  isGatewayProviderId,
  type GatewayToolDecision,
  type GatewayToolEntry,
  type GatewayToolStatus,
  type ResolvedGatewayTool,
} from './types.js'

export { agentDir }

interface GatewayToolsFile {
  sources: GatewayToolEntry[]
}

function gatewayToolsPath(dir: string): string {
  return join(dir, 'gateway-tools.yml')
}

/** @deprecated A tool can read `ctx.agentName` (ToolContext, passed as
 * execute's second argument) instead. */
export function inferAgentNameFromToolUrl(toolFileUrl: string): string | undefined {
  try {
    const toolsDir = dirname(fileURLToPath(toolFileUrl))
    const dir = dirname(toolsDir)
    if (basename(dirname(dir)) !== 'agents') return undefined
    return basename(dir)
  } catch {
    return undefined
  }
}

/** Reads `gateway-tools.yml` from an agent or subagent directory. Missing file is `[]`. */
export function readGatewayToolsFromDir(dir: string): GatewayToolEntry[] {
  const path = gatewayToolsPath(dir)
  if (!existsSync(path)) return []
  const raw = (parseYaml(readFileSync(path, 'utf8')) ?? {}) as GatewayToolsFile
  return raw.sources ?? []
}

export function readGatewayTools(agentName: string): GatewayToolEntry[] {
  return readGatewayToolsFromDir(agentDir(agentName))
}

function writeGatewayToolsFile(dir: string, sources: GatewayToolEntry[]): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(gatewayToolsPath(dir), stringifyYaml({ sources } satisfies GatewayToolsFile))
}

function persistResolvedTools(dir: string, sourceName: string, newlyResolved: Record<string, ResolvedGatewayTool>): void {
  if (!Object.keys(newlyResolved).length) return
  const sources = readGatewayToolsFromDir(dir)
  const index = sources.findIndex((s) => s.name === sourceName)
  if (index === -1) return
  const existing = sources[index]
  const updated = [...sources]
  updated[index] = { ...existing, resolved: { ...existing.resolved, ...newlyResolved } }
  writeGatewayToolsFile(dir, updated)
}

export class GatewayToolExistsError extends Error {}
export class GatewayToolNotFoundError extends Error {}

const READ_ONLY_VERBS = new Set([
  'LIST',
  'GET',
  'FETCH',
  'FIND',
  'SEARCH',
  'READ',
  'RETRIEVE',
  'VIEW',
  'CHECK',
  'SHOW',
  'DESCRIBE',
  'QUERY',
  'COUNT',
  'EXPORT',
])
const MUTATING_VERBS = new Set([
  'CREATE',
  'ADD',
  'UPDATE',
  'EDIT',
  'MODIFY',
  'DELETE',
  'REMOVE',
  'SEND',
  'POST',
  'WRITE',
  'SET',
  'PUT',
  'PATCH',
  'PUBLISH',
  'UPLOAD',
  'INVITE',
  'ASSIGN',
  'MERGE',
  'CLOSE',
  'CANCEL',
  'ARCHIVE',
  'RESTORE',
  'ENABLE',
  'DISABLE',
  'GRANT',
  'REVOKE',
  'EXECUTE',
  'RUN',
  'TRIGGER',
  'START',
  'STOP',
  'PAY',
  'CHARGE',
  'REFUND',
  'TRANSFER',
  'IMPORT',
  'MOVE',
  'COPY',
  'DUPLICATE',
  'CLONE',
  'RESET',
  'REPLACE',
  'ATTACH',
  'DETACH',
  'LOCK',
  'UNLOCK',
  'BLOCK',
  'UNBLOCK',
  'BAN',
])

/** Heuristic classifying whether a gateway tool name reads as read-only
 * (safe to auto-allow) rather than mutating (should ask). Handles
 * snake_case, kebab-case, dot-separated, and CamelCase names (e.g.
 * `FIRECRAWL_GET_STATUS`, `create-contact`, `GoogleCalendar.ListEvents`). */
export function isReadOnlyToolName(toolName: string): boolean {
  const splitCamel = toolName.replace(/([a-z0-9])([A-Z])/g, '$1_$2')
  const tokens = splitCamel.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean)
  for (const token of tokens) {
    if (READ_ONLY_VERBS.has(token)) return true
    if (MUTATING_VERBS.has(token)) return false
  }
  return false
}

function appendActauthRules(dir: string, toolNames: string[], decision: GatewayToolDecision, provider: string): void {
  const path = join(dir, 'actauth.yml')
  const doc = existsSync(path) ? parseDocument(readFileSync(path, 'utf8')) : parseDocument('default_decision: deny\nrules: []\n')
  if (doc.get('rules') == null) doc.set('rules', [])

  const rules = doc.get('rules') as unknown as { add: (item: unknown) => void }
  for (const tool of toolNames) {
    const resolved = decision === 'auto' ? (isReadOnlyToolName(tool) ? 'allow' : 'ask') : decision
    const ruleName = tool.startsWith(`${provider}_`) ? `${tool}-web-added` : `${provider}-${tool}-web-added`
    rules.add(doc.createNode({ name: ruleName, scope: '*/*', tool, decision: resolved }))
  }

  mkdirSync(dir, { recursive: true })
  writeFileSync(path, doc.toString())
}

function removeAutoAddedActauthRules(dir: string, toolNames: string[]): void {
  const path = join(dir, 'actauth.yml')
  if (!existsSync(path)) return

  const doc = parseDocument(readFileSync(path, 'utf8'))
  const rules = doc.get('rules') as unknown as { items: Array<{ get: (key: string) => unknown }> } | undefined
  if (!rules) return

  const before = rules.items.length
  rules.items = rules.items.filter((rule) => {
    const name = rule.get('name')
    const tool = rule.get('tool')
    return !(typeof name === 'string' && name.endsWith('-web-added') && typeof tool === 'string' && toolNames.includes(tool))
  })
  if (rules.items.length === before) return

  writeFileSync(path, doc.toString())
}

function toolNamesFor(entry: GatewayToolEntry): string[] {
  return entry.slugs.map((slug) => gatewayToolName(entry, slug))
}

function removableToolNamesFor(entry: GatewayToolEntry, slugs: string[]): string[] {
  return Array.from(new Set(slugs.flatMap((slug) => [gatewayToolName(entry, slug), `${entry.name}_${slug}`])))
}

/** Registers a new gateway tool source for `agentName`, or merges `entry.slugs`
 * into an existing same-name source of the same provider. */
export function addGatewayTool(agentName: string, entry: GatewayToolEntry, decision?: GatewayToolDecision): void {
  const dir = agentDir(agentName)
  const sources = readGatewayToolsFromDir(dir)
  const existingIndex = sources.findIndex((s) => s.name === entry.name)

  if (existingIndex === -1) {
    writeGatewayToolsFile(dir, [...sources, entry])
  } else {
    const existing = sources[existingIndex]
    if (existing.provider !== entry.provider) {
      throw new GatewayToolExistsError(
        `A gateway tool named '${entry.name}' already exists for '${agentName}' with a different provider ('${existing.provider}' vs '${entry.provider}') — pick a different name or remove it first.`,
      )
    }
    const mergedSlugs = Array.from(new Set([...existing.slugs, ...entry.slugs]))
    const updated = [...sources]
    updated[existingIndex] = { ...existing, ...entry, slugs: mergedSlugs }
    writeGatewayToolsFile(dir, updated)
  }

  if (decision) appendActauthRules(dir, toolNamesFor(entry), decision, entry.provider)
}

export function removeGatewayTool(agentName: string, sourceName: string): void {
  const dir = agentDir(agentName)
  const sources = readGatewayToolsFromDir(dir)
  const existing = sources.find((s) => s.name === sourceName)
  if (!existing) {
    throw new GatewayToolNotFoundError(`No gateway tool named '${sourceName}' for '${agentName}'.`)
  }
  writeGatewayToolsFile(
    dir,
    sources.filter((s) => s.name !== sourceName),
  )
  removeAutoAddedActauthRules(dir, removableToolNamesFor(existing, existing.slugs))
}

export function removeGatewayToolSlug(agentName: string, sourceName: string, slug: string): void {
  const dir = agentDir(agentName)
  const sources = readGatewayToolsFromDir(dir)
  const index = sources.findIndex((s) => s.name === sourceName)
  if (index === -1 || !sources[index].slugs.includes(slug)) {
    throw new GatewayToolNotFoundError(`No gateway tool '${slug}' registered under '${sourceName}' for '${agentName}'.`)
  }

  const remainingSlugs = sources[index].slugs.filter((s) => s !== slug)
  const { [slug]: _removed, ...remainingResolved } = sources[index].resolved ?? {}
  const updated =
    remainingSlugs.length === 0
      ? sources.filter((_, i) => i !== index)
      : sources.map((s, i) => {
          if (i !== index) return s
          const next = { ...s, slugs: remainingSlugs }
          if (Object.keys(remainingResolved).length) next.resolved = remainingResolved
          else delete next.resolved
          return next
        })
  writeGatewayToolsFile(dir, updated)
  removeAutoAddedActauthRules(dir, removableToolNamesFor(sources[index], [slug]))
}

function toolFromResolved(entry: GatewayToolEntry, slug: string, resolved: ResolvedGatewayTool): ToolDefinition {
  const provider = getGatewayProvider(entry.provider)
  return {
    name: gatewayToolName(entry, slug),
    description: resolved.description,
    input_schema: resolved.input_schema,
    untrusted: true,
    execute: (input) => provider.executeTool(entry, slug, input),
  }
}

async function fetchUnresolvedSlugs(entry: GatewayToolEntry, slugs: string[]): Promise<ToolDefinition[]> {
  if (!slugs.length) return []
  if (!isGatewayProviderId(entry.provider)) {
    throw new Error(`Unknown gateway tool provider '${String(entry.provider)}'.`)
  }
  return getGatewayProvider(entry.provider).fetchTools(entry, slugs)
}

async function connectEntry(entry: GatewayToolEntry, dir: string): Promise<ToolDefinition[]> {
  if (!isGatewayProviderId(entry.provider)) {
    throw new Error(`Unknown gateway tool provider '${String(entry.provider)}'.`)
  }
  const resolved = entry.resolved ?? {}
  const cachedTools = entry.slugs.filter((slug) => resolved[slug]).map((slug) => toolFromResolved(entry, slug, resolved[slug]))
  const unresolvedSlugs = entry.slugs.filter((slug) => !resolved[slug])

  const freshTools = await fetchUnresolvedSlugs(entry, unresolvedSlugs)
  if (freshTools.length) {
    const newlyResolved: Record<string, ResolvedGatewayTool> = {}
    freshTools.forEach((tool, i) => {
      newlyResolved[unresolvedSlugs[i]] = { name: tool.name, description: tool.description, input_schema: tool.input_schema }
    })
    persistResolvedTools(dir, entry.name, newlyResolved)
  }

  return [...cachedTools, ...freshTools]
}

export async function describeGatewayTools(agentName: string, options: { force?: boolean } = {}): Promise<GatewayToolStatus[]> {
  const dir = agentDir(agentName)
  const entries = readGatewayTools(agentName)

  return Promise.all(
    entries.map(async (entry): Promise<GatewayToolStatus> => {
      try {
        if (!isGatewayProviderId(entry.provider)) {
          throw new Error(`Unknown gateway tool provider '${String(entry.provider)}'.`)
        }
        const provider = getGatewayProvider(entry.provider)
        const resolved = entry.resolved ?? {}
        const cachedTools = options.force ? [] : entry.slugs.filter((slug) => resolved[slug]).map((slug) => toolFromResolved(entry, slug, resolved[slug]))
        const unresolvedSlugs = options.force ? entry.slugs : entry.slugs.filter((slug) => !resolved[slug])

        const rawFreshTools = await fetchUnresolvedSlugs(entry, unresolvedSlugs)
        const freshTools =
          unresolvedSlugs.length && provider.enrichDescriptions
            ? await provider.enrichDescriptions(rawFreshTools, entry, unresolvedSlugs)
            : rawFreshTools
        if (freshTools.length) {
          const newlyResolved: Record<string, ResolvedGatewayTool> = {}
          freshTools.forEach((tool, i) => {
            newlyResolved[unresolvedSlugs[i]] = { name: tool.name, description: tool.description, input_schema: tool.input_schema }
          })
          persistResolvedTools(dir, entry.name, newlyResolved)
        }

        const tools = [...cachedTools, ...freshTools]
        return { entry, status: 'ok', tools: tools.map((t) => ({ name: t.name, description: t.description })) }
      } catch (err) {
        return { entry, status: 'error', tools: [], error: err instanceof Error ? err.message : String(err) }
      }
    }),
  )
}

const cache = new Map<string, { mtimeMs: number; tools: ToolDefinition[] }>()

export async function loadGatewayToolsFromDir(dir: string): Promise<ToolDefinition[]> {
  const path = gatewayToolsPath(dir)
  if (!existsSync(path)) return []

  const mtimeMs = statSync(path).mtimeMs
  const cached = cache.get(path)
  if (cached && cached.mtimeMs === mtimeMs) return cached.tools

  const entries = readGatewayToolsFromDir(dir)
  const resolved = await Promise.all(
    entries.map(async (entry) => {
      try {
        return await connectEntry(entry, dir)
      } catch (err) {
        console.error(`[gateway-tools] source '${entry.name}' (${entry.provider}) failed to load, skipping: ${err instanceof Error ? err.message : String(err)}`)
        return []
      }
    }),
  )
  const tools = resolved.flat()
  cache.set(path, { mtimeMs, tools })
  return tools
}
