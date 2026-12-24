// Workspace MCP app summaries for Space Context & Agent Builder: lists the
// connected MCP apps (OAuth or API key) and their locally cached manifest tools
// so a space can declare which apps its jobs use, Context Builder can pick only
// the minimal tools a job needs, and Build Agent can attach only those tools.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { mcpToolName, type InstalledMcpRecord } from '../mcp/mcp-runtime.js'
import { APP_CATALOG } from '../mcp/mcp-apps.js'
import { listWorkspaceMcpApps } from '../mcp/mcp-store.js'
import { appManifestPath } from '../mcp/app-files.js'

export interface ContextAppTool {
  /** Remote tool name in the MCP server (passed to installAgentMcpApp's `mcpTools`). */
  remote: string
  /** Installed tool name on the agent (e.g. `clickup_send_chat_message`). */
  name: string
  /** Default actauth permission (`allow` for read-only, `ask` for write). */
  decision: 'allow' | 'ask' | 'deny'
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
  /** Tools declared in this connected app's local manifest (with default permissions). */
  tools: ContextAppTool[]
}

interface RawManifest {
  mcp?: InstalledMcpRecord['server'] & { tools?: string[]; prefix?: string }
  actauth?: string
  generatedFrom?: { server?: string }
}

interface RawRule {
  tool?: string
  decision?: 'allow' | 'ask' | 'deny'
}

function readManifest(dir: string): RawManifest {
  try {
    const file = appManifestPath(dir)
    if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as RawManifest
  } catch {}
  return {}
}

function readAppTools(dir: string, appName: string, manifest: RawManifest): ContextAppTool[] {
  const remotes = Array.isArray(manifest.mcp?.tools)
    ? manifest.mcp!.tools.filter((t): t is string => typeof t === 'string' && Boolean(t.trim()))
    : []
  if (!remotes.length) return []
  const prefix = manifest.mcp?.prefix ?? appName.replace(/^@[^/]+\//, '').replace(/^(lp|mcp)-/, '')
  let rules: RawRule[] = []
  try {
    const rulesFile = join(dir, manifest.actauth ?? 'actauth/rules.yml')
    if (existsSync(rulesFile)) {
      const parsed = parseYaml(readFileSync(rulesFile, 'utf8'))
      if (Array.isArray(parsed)) rules = parsed as RawRule[]
    }
  } catch {}
  const decisionByTool = new Map<string, 'allow' | 'ask' | 'deny'>()
  for (const r of rules) {
    if (typeof r.tool === 'string' && (r.decision === 'allow' || r.decision === 'ask' || r.decision === 'deny')) {
      decisionByTool.set(r.tool, r.decision)
    }
  }
  return remotes.map((remote) => {
    const name = mcpToolName(prefix, remote)
    return { remote, name, decision: decisionByTool.get(name) ?? 'ask' }
  })
}

function summarizeConnectedApp(a: { name: string; description: string; spec: string }): ConnectedContextApp | undefined {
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
    tools: readAppTools(dir, a.name, manifest),
  }
}

/** All MCP apps currently connected in this workspace (OAuth or key). */
export function listConnectedContextApps(): ConnectedContextApp[] {
  return listWorkspaceMcpApps().flatMap((a) => {
    const summary = summarizeConnectedApp(a)
    return summary ? [summary] : []
  })
}
