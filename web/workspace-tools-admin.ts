// Shared Workspace Custom Tools (HTTP API & Manual TypeScript Code Tools):
// Defined once in Context (or anywhere in the workspace) and tickable inside
// the Build Agent modal to attach cleanly into any agent's tools/ directory
// under the same actauth.yml governance as MCP apps.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomBytes } from 'node:crypto'
import type { ToolDefinition } from '../core/agent-config.js'
import { schedulerDir } from '../core/audit-store.js'
import { applyPlannedRules } from './actauth-admin.js'
import { CodeToolError, codeToolsEnabled, saveCodeTool } from './code-tool-admin.js'
import { createHttpTool, HttpToolNameError, toCamelCase, type HttpToolSpec } from './http-tool-admin.js'

const TOOL_NAME_PATTERN = /^[a-z][a-z0-9_]*$/

export class WorkspaceToolError extends Error {}

export interface WorkspaceToolRecord {
  name: string
  kind: 'http' | 'code'
  description: string
  safe: boolean
  http?: HttpToolSpec
  code?: string
  updatedAt: string
}

export interface SaveWorkspaceToolInput {
  name: string
  kind: 'http' | 'code'
  description?: string
  safe?: boolean
  method?: HttpToolSpec['method']
  url?: string
  fields?: HttpToolSpec['fields']
  headers?: HttpToolSpec['headers']
  sendFieldsAsJsonBody?: boolean
  code?: string
}

function toolsStoreDir(): string {
  return path.join(schedulerDir(), 'workspace-tools')
}

function toolFile(name: string): string {
  return path.join(toolsStoreDir(), `${name}.json`)
}

export function listWorkspaceTools(): WorkspaceToolRecord[] {
  const dir = toolsStoreDir()
  if (!existsSync(dir)) return []
  const items: WorkspaceToolRecord[] = []
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.json')) continue
    try {
      const parsed = JSON.parse(readFileSync(path.join(dir, file), 'utf8')) as WorkspaceToolRecord
      if (parsed && typeof parsed.name === 'string' && (parsed.kind === 'http' || parsed.kind === 'code')) {
        items.push(parsed)
      }
    } catch {
      // Skip malformed files
    }
  }
  return items.sort((a, b) => a.name.localeCompare(b.name))
}

export function getWorkspaceTool(name: string): WorkspaceToolRecord | undefined {
  if (!TOOL_NAME_PATTERN.test(name)) return undefined
  const file = toolFile(name)
  if (!existsSync(file)) return undefined
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as WorkspaceToolRecord
  } catch {
    return undefined
  }
}

export function deleteWorkspaceTool(name: string): boolean {
  if (!TOOL_NAME_PATTERN.test(name)) return false
  const file = toolFile(name)
  if (!existsSync(file)) return false
  rmSync(file, { force: true })
  return true
}

/** Validates and saves a reusable workspace HTTP or TypeScript code tool. */
export async function saveWorkspaceTool(
  _projectDir: string,
  input: SaveWorkspaceToolInput,
): Promise<WorkspaceToolRecord> {
  const name = String(input.name ?? '').trim()
  if (!TOOL_NAME_PATTERN.test(name)) {
    throw new HttpToolNameError(`Tool name must be lowercase snake_case (e.g. "lookup_order") — got "${name}"`)
  }
  const kind = input.kind === 'code' ? 'code' : 'http'
  const now = new Date().toISOString()

  if (kind === 'http') {
    const url = String(input.url ?? '').trim()
    if (!/^https?:\/\//i.test(url)) {
      throw new WorkspaceToolError('HTTP tool URL must start with http:// or https://')
    }
    const rawMethod = String(input.method ?? 'GET').toUpperCase()
    const method = (['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(rawMethod) ? rawMethod : 'GET') as HttpToolSpec['method']
    const description = String(input.description ?? `HTTP tool ${name}`).trim() || `HTTP tool ${name}`
    const safe = input.safe !== undefined ? Boolean(input.safe) : method === 'GET'
    const givenFields = Array.isArray(input.fields) && input.fields.length ? input.fields : []
    const inferredFields: HttpToolSpec['fields'] = givenFields.length
      ? givenFields
      : [...new Set([...url.matchAll(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g)].map((m) => m[1]!))].map((f) => ({
          name: f,
          type: 'string',
          description: f,
          required: true,
        }))
    const spec: HttpToolSpec = {
      name,
      description,
      method,
      url,
      fields: inferredFields,
      headers: Array.isArray(input.headers) ? input.headers : [],
      sendFieldsAsJsonBody: Boolean(input.sendFieldsAsJsonBody),
      safe,
    }
    const record: WorkspaceToolRecord = { name, kind: 'http', description, safe, http: spec, updatedAt: now }
    mkdirSync(toolsStoreDir(), { recursive: true })
    const f = toolFile(name)
    writeFileSync(`${f}.tmp`, JSON.stringify(record, null, 2))
    renameSync(`${f}.tmp`, f)
    return record
  }

  // kind === 'code'
  if (!codeToolsEnabled()) {
    throw new CodeToolError('In-browser TypeScript code tools are disabled on this server (LOOPENGINE_CODE_TOOLS=off).')
  }
  const code = String(input.code ?? '').trim()
  if (!code) throw new CodeToolError('Tool TypeScript code is required.')
  const exportId = toCamelCase(name)
  if (!new RegExp(`export\\s+(?:const|let|var)\\s+${exportId}\\b`).test(code)) {
    throw new CodeToolError(`Code must export "export const ${exportId}: ToolDefinition = { ... }" matching "${name}".`)
  }

  // Compile-check in a temporary file before persisting so broken TS is never saved!
  const tmpFile = path.join(tmpdir(), `le-wstool-${name}-${randomBytes(4).toString('hex')}.ts`)
  let loaded: ToolDefinition
  try {
    writeFileSync(tmpFile, `${code}\n`)
    const mod = (await import(`${pathToFileURL(tmpFile).href}?t=${Date.now()}`)) as Record<string, unknown>
    const candidate = mod[exportId] as ToolDefinition | undefined
    if (!candidate || typeof candidate !== 'object' || typeof candidate.execute !== 'function' || typeof candidate.name !== 'string') {
      throw new CodeToolError(`Export "${exportId}" must be a valid ToolDefinition with name, description, input_schema, and execute().`)
    }
    loaded = candidate
  } catch (err) {
    throw err instanceof CodeToolError ? err : new CodeToolError(`Could not compile/load tool: ${err instanceof Error ? err.message : String(err)}`)
  } finally {
    rmSync(tmpFile, { force: true })
  }

  const description = String(input.description ?? loaded.description ?? `Custom code tool ${name}`).trim()
  const safe = input.safe !== undefined ? Boolean(input.safe) : Boolean(loaded.safe)
  const record: WorkspaceToolRecord = { name, kind: 'code', description, safe, code, updatedAt: now }
  mkdirSync(toolsStoreDir(), { recursive: true })
  const f = toolFile(name)
  writeFileSync(`${f}.tmp`, JSON.stringify(record, null, 2))
  renameSync(`${f}.tmp`, f)
  return record
}

/** Materializes a saved Workspace Custom Tool into an agent's tools/ directory
 * and adds its default actauth.yml rule (allow if safe, ask otherwise). */
export async function attachWorkspaceToolToAgent(
  projectDir: string,
  agentName: string,
  toolName: string,
): Promise<{ path: string; tool: ToolDefinition }> {
  const rec = getWorkspaceTool(toolName)
  if (!rec) throw new WorkspaceToolError(`Workspace tool "${toolName}" was not found.`)

  let result: { path: string; tool: ToolDefinition }
  if (rec.kind === 'http' && rec.http) {
    result = await createHttpTool(agentName, rec.http)
  } else if (rec.kind === 'code' && rec.code) {
    result = await saveCodeTool(projectDir, agentName, { name: rec.name, code: rec.code, overwrite: true })
  } else {
    throw new WorkspaceToolError(`Workspace tool "${toolName}" is incomplete.`)
  }

  applyPlannedRules(agentName, [{
    name: `tool-${rec.name}`,
    tool: rec.name,
    decision: rec.safe ? 'allow' : 'ask',
  }])
  return result
}
