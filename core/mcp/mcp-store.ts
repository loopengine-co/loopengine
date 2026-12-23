// Workspace storage for connected MCP apps (core/mcp/mcp-apps.ts).
// Each connected MCP app is stored under .loopengine/mcp-apps/<slug>/
// (or LOOPENGINE_MCP_APPS_DIR / legacy LOOPENGINE_ABILITIES_DIR), with a
// workspace.json index tracking where each server came from.
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { hasAppManifest } from './app-files.js'

export const WORKSPACE_MCP_APPS_DIR_ENV = 'LOOPENGINE_MCP_APPS_DIR'
/** @deprecated Legacy env var still honored for backwards compatibility. */
export const WORKSPACE_ABILITIES_DIR_ENV = 'LOOPENGINE_ABILITIES_DIR'

export interface WorkspaceMcpAppRecord {
  /** The source it was connected from (e.g. mcp:https://mcp.stripe.com). */
  source: string
  version: string
  installedAt: string
}

export interface WorkspaceMcpApp extends WorkspaceMcpAppRecord {
  name: string
  description: string
  /** Local spec for attaching to agents: file:<its folder>. */
  spec: string
}

export class WorkspaceMcpAppError extends Error {}

export function workspaceMcpAppsDir(): string {
  const explicit = process.env[WORKSPACE_MCP_APPS_DIR_ENV]?.trim() || process.env[WORKSPACE_ABILITIES_DIR_ENV]?.trim()
  if (explicit) return resolve(process.cwd(), explicit)
  const modern = resolve(process.cwd(), '.loopengine', 'mcp-apps')
  if (existsSync(join(modern, 'workspace.json'))) return modern
  // Existing workspaces created before 0.7 stored connected MCP apps under abilities/.
  const legacy = resolve(process.cwd(), 'abilities')
  if (existsSync(join(legacy, 'workspace.json'))) return legacy
  return modern
}

function recordsPath(): string {
  return join(workspaceMcpAppsDir(), 'workspace.json')
}

function folderFor(name: string): string {
  return join(workspaceMcpAppsDir(), name.replace('/', '+'))
}

function readRecords(): Record<string, WorkspaceMcpAppRecord> {
  const path = recordsPath()
  if (!existsSync(path)) return {}
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function writeRecords(records: Record<string, WorkspaceMcpAppRecord>): void {
  mkdirSync(workspaceMcpAppsDir(), { recursive: true })
  writeFileSync(recordsPath(), JSON.stringify(records, null, 2) + '\n')
}

/** Every connected MCP app in the workspace, by name. */
export function listWorkspaceMcpApps(): WorkspaceMcpApp[] {
  return Object.entries(readRecords())
    .flatMap(([name, record]) => {
      const dir = folderFor(name)
      if (!hasAppManifest(dir)) return []
      let description = ''
      try {
        description = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).description ?? ''
      } catch {}
      return [{ name, description, spec: `file:${dir}`, ...record }]
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** Stores a generated MCP app directory in the workspace store, replacing any
 * earlier copy of the same app. */
export function addWorkspaceMcpApp(fetchedDir: string, source: string): WorkspaceMcpApp {
  if (!hasAppManifest(fetchedDir)) {
    throw new WorkspaceMcpAppError(`${source} has no MCP app manifest`)
  }
  let pkg: { name?: string; version?: string } = {}
  try {
    pkg = JSON.parse(readFileSync(join(fetchedDir, 'package.json'), 'utf8'))
  } catch {}
  if (!pkg.name || !/^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i.test(pkg.name)) {
    throw new WorkspaceMcpAppError(`${source} has no valid package.json name`)
  }
  const dir = folderFor(pkg.name)
  const staging = `${dir}.installing`
  rmSync(staging, { recursive: true, force: true })
  mkdirSync(workspaceMcpAppsDir(), { recursive: true })
  cpSync(fetchedDir, staging, { recursive: true })
  rmSync(dir, { recursive: true, force: true })
  renameSync(staging, dir)
  const records = readRecords()
  records[pkg.name] = { source, version: pkg.version ?? '', installedAt: new Date().toISOString() }
  writeRecords(records)
  return listWorkspaceMcpApps().find((a) => a.name === pkg.name)!
}

/** Removes a connected MCP app from the workspace store. */
export function removeWorkspaceMcpApp(name: string): void {
  const records = readRecords()
  if (!records[name]) throw new WorkspaceMcpAppError(`${name} isn't connected in this workspace`)
  delete records[name]
  rmSync(folderFor(name), { recursive: true, force: true })
  writeRecords(records)
}
