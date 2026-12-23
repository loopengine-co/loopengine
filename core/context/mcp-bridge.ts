// Workspace MCP app summaries for Space Context & Agent Builder: lists the
// connected MCP apps (OAuth or API key) so a space can declare which apps
// its jobs use and whether their credentials are ready.
import { existsSync, readFileSync } from 'node:fs'
import type { InstalledMcpRecord } from '../mcp/mcp-runtime.js'
import { APP_CATALOG } from '../mcp/mcp-apps.js'
import { listWorkspaceMcpApps } from '../mcp/mcp-store.js'
import { appManifestPath } from '../mcp/app-files.js'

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

interface RawManifest {
  mcp?: InstalledMcpRecord['server'] & { tools?: string[]; prefix?: string }
  generatedFrom?: { server?: string }
}

function readManifest(dir: string): RawManifest {
  try {
    const file = appManifestPath(dir)
    if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as RawManifest
  } catch {}
  return {}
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
  }
}

/** All MCP apps currently connected in this workspace (OAuth or key). */
export function listConnectedContextApps(): ConnectedContextApp[] {
  return listWorkspaceMcpApps().flatMap((a) => {
    const summary = summarizeConnectedApp(a)
    return summary ? [summary] : []
  })
}
