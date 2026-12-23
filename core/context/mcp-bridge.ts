// Context MCP bridge: lets Context sources (Metrics, Notes, Records and
// Checks) read directly from workspace Apps already connected via MCP
// (core/mcp-apps.ts / core/workspace-abilities.ts), reusing their OAuth
// sign-in or workspace key without duplicating credentials or URLs.
//
// Safety: Context sources are read-only by design. Only MCP tools that are
// non-destructive and read-only (MCP readOnlyHint=true, or unmarked with a
// read-only name per defaultMcpDecision) may be listed or called here.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AgentEnv } from '../agent-config.js'
import { callMcpServerTool, listMcpServerTools, type InstalledMcpRecord, type McpToolInfo } from '../mcp/mcp-runtime.js'
import { defaultMcpDecision } from '../mcp/mcp-app-generator.js'
import { APP_CATALOG } from '../mcp/mcp-apps.js'
import { listWorkspaceMcpApps } from '../mcp/mcp-store.js'
import { ContextError } from './notes.js'
import { defaultRange, type RecordRange } from './records.js'
import { appManifestPath } from '../mcp/app-files.js'

export interface SourceMcp {
  /** Workspace ability name (e.g. "mcp-stripe", "mcp-linear"). */
  appName: string
  /** Remote MCP tool name on that server (must be read-only). */
  tool: string
  /** Optional arguments passed to the tool; string values support date placeholders. */
  args?: Record<string, unknown>
}

export interface ConnectedContextApp {
  appName: string
  id?: string
  title: string
  url: string
  category?: string
  keySet: boolean
  keyEnv?: string
  oauthEnv?: string
}

export interface ContextMcpTool {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  readOnly: true
}

interface ResolvedMcpApp extends ConnectedContextApp {
  dir: string
  server: InstalledMcpRecord['server']
}

interface RawManifest {
  mcp?: InstalledMcpRecord['server'] & { tools?: string[]; prefix?: string }
  generatedFrom?: { server?: string }
}

const MAX_ARGS_BYTES = 4_000
const MAX_MCP_TEXT_BYTES = 1_000_000
const TOOL_CACHE_MS = 5 * 60_000
const toolCache = new Map<string, { at: number; tools: McpToolInfo[] }>()

/** Clears cached MCP tool listings (used by tests or after refreshing an app). */
export function clearMcpBridgeCache(): void {
  toolCache.clear()
}

function readManifest(dir: string): RawManifest {
  try {
    const file = appManifestPath(dir)
    if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as RawManifest
  } catch {}
  return {}
}

function workspaceEnv(): AgentEnv {
  return {
    get: (name) => process.env[name],
    require(name) {
      const v = process.env[name]
      if (v === undefined || v === '') throw new Error(`${name} isn't set; sign in or add its key on Apps & Gateways`)
      return v
    },
  }
}

function resolveConnectedApp(a: { name: string; description: string; spec: string }): ResolvedMcpApp | undefined {
  const dir = a.spec.replace(/^file:/, '')
  const manifest = readManifest(dir)
  if (!manifest.mcp || (!manifest.mcp.url && !manifest.mcp.command)) return undefined
  const { tools: _tools, prefix: _prefix, ...server } = manifest.mcp
  const url = server.url ?? `stdio://${server.command}`
  const entry = APP_CATALOG.find((e) => (server.url && e.url === server.url) || e.id === manifest.generatedFrom?.server)
  const keyEnv = server.auth?.type === 'key' ? server.auth.env : undefined
  const oauthEnv = server.auth?.type === 'oauth' ? server.auth.env : undefined
  const envName = keyEnv || oauthEnv
  const keySet = envName ? Boolean(process.env[envName]) : true
  return {
    appName: a.name,
    ...(manifest.generatedFrom?.server ?? entry?.id ? { id: manifest.generatedFrom?.server ?? entry!.id } : {}),
    title: entry?.title || a.description.split(':')[0].replace(/ \(made from its MCP server\)$/, '') || a.name,
    url,
    ...(entry?.category ? { category: entry.category } : {}),
    keySet,
    ...(keyEnv ? { keyEnv } : {}),
    ...(oauthEnv ? { oauthEnv } : {}),
    dir,
    server,
  }
}

/** Validates the `mcp` block of a ContextSource. */
export function checkMcp(value: unknown): SourceMcp {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ContextError('mcp must be an object with appName and tool')
  }
  const m = value as Record<string, unknown>
  // `ability` is the older name, in sources saved before the rename.
  const appName = String(m.appName ?? m.ability ?? '').trim()
  if (!/^[a-z0-9@/_.-]{1,80}$/i.test(appName)) throw new ContextError('mcp.appName must be a connected app name')
  const tool = String(m.tool ?? '').trim()
  if (!/^[A-Za-z0-9_.:/-]{1,120}$/.test(tool)) throw new ContextError('mcp.tool must be a valid tool name')
  let args: Record<string, unknown> | undefined
  if (m.args !== undefined && m.args !== null) {
    if (typeof m.args !== 'object' || Array.isArray(m.args)) throw new ContextError('mcp.args must be a JSON object')
    const serialized = JSON.stringify(m.args)
    if (serialized.length > MAX_ARGS_BYTES) throw new ContextError('mcp.args is too large')
    args = JSON.parse(serialized) as Record<string, unknown>
  }
  return { appName, tool, ...(args && Object.keys(args).length ? { args } : {}) }
}

/** All MCP apps currently connected in this workspace (OAuth or key). */
export function listConnectedContextApps(): ConnectedContextApp[] {
  return listWorkspaceMcpApps().flatMap((a) => {
    const resolved = resolveConnectedApp(a)
    if (!resolved) return []
    const { dir: _d, server: _s, ...summary } = resolved
    return [summary]
  })
}

/** Finds one connected workspace MCP app by ability name. */
export function resolveConnectedMcpApp(appName: string): ResolvedMcpApp | undefined {
  const match = listWorkspaceMcpApps().find((a) => a.name === appName)
  return match ? resolveConnectedApp(match) : undefined
}

/** Whether an MCP source's connected app exists and has its sign-in or key set. */
export function mcpSourceReady(mcp: SourceMcp | undefined): boolean {
  if (!mcp) return false
  const app = resolveConnectedMcpApp(mcp.appName)
  return Boolean(app?.keySet)
}

/** Strict read-only predicate shared by tool listing and execution. */
export function isContextSafeMcpTool(tool: McpToolInfo): boolean {
  return !tool.destructive && defaultMcpDecision(tool) === 'allow'
}

async function allToolsForApp(app: ResolvedMcpApp, fresh = false): Promise<McpToolInfo[]> {
  const key = `${app.appName}\0${app.dir}\0${app.url}`
  const hit = toolCache.get(key)
  if (!fresh && hit && Date.now() - hit.at < TOOL_CACHE_MS) return hit.tools
  const tools = await listMcpServerTools(app.server, workspaceEnv())
  toolCache.set(key, { at: Date.now(), tools })
  return tools
}

/** Strictly read-only tools offered by a connected workspace MCP app. */
export async function listReadOnlyMcpTools(appName: string, fresh = false): Promise<ContextMcpTool[]> {
  const app = resolveConnectedMcpApp(appName)
  if (!app) throw new ContextError(`connected app "${appName}" wasn't found under Apps & Gateways`)
  if (!app.keySet) throw new ContextError(`"${app.title}" needs its sign-in or key on Apps & Gateways first`)
  const tools = await allToolsForApp(app, fresh)
  return tools
    .filter(isContextSafeMcpTool)
    .map((t) => ({
      name: t.name,
      description: t.description.split('\n')[0]!.slice(0, 240),
      inputSchema: t.inputSchema,
      readOnly: true as const,
    }))
}

function placeholderMap(now: Date, range: RecordRange): { vars: Record<string, string>; day: string } {
  const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const yesterdayMs = todayMs - 86_400_000
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
  const fromUnix = Math.floor(Date.parse(`${range.from}T00:00:00Z`) / 1000)
  const toUnix = Math.floor(Date.parse(`${range.to}T23:59:59Z`) / 1000)
  return {
    day: iso(todayMs),
    vars: {
      today: iso(todayMs),
      yesterday: iso(yesterdayMs),
      today_start_ms: String(todayMs),
      yesterday_start_ms: String(yesterdayMs),
      yesterday_end_ms: String(todayMs - 1),
      from_date: range.from,
      to_date: range.to,
      from_unix: String(fromUnix),
      to_unix: String(toUnix),
    },
  }
}

const NUMERIC_PLACEHOLDER = /^\{(today_start_ms|yesterday_start_ms|yesterday_end_ms|from_unix|to_unix)\}$/

/** Replaces date/range placeholders inside MCP tool arguments, coercing whole-value
 * numeric placeholders to numbers when the tool's schema asks for number/integer. */
export function fillMcpArgs(
  args: Record<string, unknown> | undefined,
  vars: Record<string, string>,
  inputSchema?: Record<string, unknown>,
): { filled: Record<string, unknown>; usesYesterday: boolean } {
  let usesYesterday = false
  const props = (inputSchema?.properties ?? {}) as Record<string, { type?: unknown } | undefined>
  function walk(val: unknown, topKey?: string): unknown {
    if (typeof val === 'string') {
      if (/\{yesterday(_start_ms|_end_ms)?\}/.test(val)) usesYesterday = true
      const exactNum = val.match(NUMERIC_PLACEHOLDER)
      if (exactNum) {
        const replaced = vars[exactNum[1]!] ?? val
        const schemaType = topKey ? props[topKey]?.type : undefined
        if (schemaType === 'number' || schemaType === 'integer') return Number(replaced)
        return replaced
      }
      return val.replace(/\{([a-z_]+)\}/g, (all, name: string) => vars[name] ?? all)
    }
    if (Array.isArray(val)) return val.map((item) => walk(item))
    if (val && typeof val === 'object') {
      return Object.fromEntries(Object.entries(val as Record<string, unknown>).map(([k, v]) => [k, walk(v, topKey === undefined ? k : undefined)]))
    }
    return val
  }
  const filled = args ? (walk(args) as Record<string, unknown>) : {}
  return { filled, usesYesterday }
}

export interface McpFetchResult {
  day: string
  json?: unknown
  text?: string
  error?: string
}

/** Calls a read-only tool on a connected workspace MCP app for a Context source.
 * Never throws; returns `{ day, error }` on failure just like fetchSource. */
export async function fetchMcpSource(
  mcp: SourceMcp,
  options: { now?: Date; range?: RecordRange } = {},
): Promise<McpFetchResult> {
  const now = options.now ?? new Date()
  const range = options.range ?? defaultRange(now)
  const { vars, day: defaultDay } = placeholderMap(now, range)
  const app = resolveConnectedMcpApp(mcp.appName)
  if (!app) return { day: defaultDay, error: `connected app "${mcp.appName}" isn't installed on Apps & Gateways` }
  if (!app.keySet) return { day: defaultDay, error: `"${app.title}" needs its sign-in or key on Apps & Gateways` }
  try {
    const tools = await allToolsForApp(app)
    const info = tools.find((t) => t.name === mcp.tool)
    if (!info) return { day: defaultDay, error: `"${app.title}" has no tool named "${mcp.tool}"` }
    if (!isContextSafeMcpTool(info)) {
      return { day: defaultDay, error: `"${mcp.tool}" isn't a read-only tool; Context sources can only call read-only MCP tools` }
    }
    const { filled, usesYesterday } = fillMcpArgs(mcp.args, vars, info.inputSchema)
    const day = usesYesterday ? vars.yesterday! : defaultDay
    const res = await callMcpServerTool(app.server, workspaceEnv(), mcp.tool, filled, { cacheKey: app.appName })
    if (res.text.length > MAX_MCP_TEXT_BYTES) {
      return { day, error: `the response is over ${MAX_MCP_TEXT_BYTES / 1_000_000} MB` }
    }
    if (res.isError) return { day, error: res.text || `${mcp.tool} failed` }
    return { day, ...(res.json !== undefined ? { json: res.json } : {}), text: res.text }
  } catch (err) {
    return { day: defaultDay, error: err instanceof Error ? err.message : String(err) }
  }
}
