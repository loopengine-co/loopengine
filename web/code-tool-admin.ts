// Manual TypeScript code tools for an agent (agents/<agent>/tools/<name>.ts):
// gives developers the exact code-first tool authoring ergonomics of AI SDK
// (export const myTool: ToolDefinition = { name, description, input_schema,
// execute, safe }) right from the console on self-hosted workspaces — stored
// as ordinary git-reviewable TypeScript files and governed by actauth.yml.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { agentDir } from '../core/agent-env.js'
import type { ToolDefinition } from '../core/agent-config.js'
import { addToolToIndex, HttpToolExistsError, HttpToolNameError, toCamelCase } from './http-tool-admin.js'

const TOOL_NAME_PATTERN = /^[a-z][a-z0-9_]*$/
const MAX_CODE_BYTES = 40_000

export class CodeToolError extends Error {}

/** Disabled only when LOOPENGINE_CODE_TOOLS=off (e.g. untrusted multi-tenant hosts). */
export function codeToolsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.LOOPENGINE_CODE_TOOLS ?? '').trim().toLowerCase() !== 'off'
}

export function codeToolTemplate(name: string, description = 'Custom TypeScript tool', importSpecifier = 'loopengine'): string {
  const exportId = toCamelCase(name)
  const desc = description.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
  return `import type { ToolDefinition } from '${importSpecifier}'

export const ${exportId}: ToolDefinition = {
  name: '${name}',
  description: '${desc}',
  input_schema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Input parameter' },
    },
    required: ['query'],
  },
  safe: true,
  execute: async (input, ctx) => {
    const query = String(input.query ?? '')
    // Write any custom TypeScript logic here — read secrets via ctx?.env or process.env
    return { ok: true, query }
  },
}
`
}

function importSpecifierFor(projectDir: string): string {
  try {
    const pkg = JSON.parse(readFileSync(join(projectDir, 'package.json'), 'utf8')) as { name?: string }
    return pkg.name === 'loopengine' ? '#core/agent-config.js' : 'loopengine'
  } catch {
    return 'loopengine'
  }
}

export function readCodeToolSource(agentName: string, toolName: string): string | null {
  if (!TOOL_NAME_PATTERN.test(toolName)) return null
  const file = join(agentDir(agentName), 'tools', `${toolName}.ts`)
  return existsSync(file) ? readFileSync(file, 'utf8') : null
}

/** Creates (or updates when overwrite=true) agents/<agentName>/tools/<name>.ts,
 * registers it in tools/index.ts, and dynamically imports it so the running
 * server can attach it to the live agent without a restart. */
export async function saveCodeTool(
  projectDir: string,
  agentName: string,
  input: { name: string; code: string; overwrite?: boolean },
): Promise<{ path: string; tool: ToolDefinition }> {
  if (!codeToolsEnabled()) {
    throw new CodeToolError('In-browser TypeScript code tools are disabled on this server (LOOPENGINE_CODE_TOOLS=off). Use an HTTP tool or connect an MCP server instead.')
  }
  const name = String(input.name ?? '').trim()
  if (!TOOL_NAME_PATTERN.test(name)) {
    throw new HttpToolNameError(`Tool name must be lowercase snake_case (e.g. "lookup_order") — got "${name}"`)
  }
  const code = String(input.code ?? '').trim()
  if (!code) throw new CodeToolError('Tool TypeScript code is required.')
  if (Buffer.byteLength(code, 'utf8') > MAX_CODE_BYTES) {
    throw new CodeToolError(`Tool code must be under ${MAX_CODE_BYTES} bytes.`)
  }
  const exportId = toCamelCase(name)
  if (!new RegExp(`export\\s+(?:const|let|var)\\s+${exportId}\\b`).test(code)) {
    throw new CodeToolError(`Code must export "export const ${exportId}: ToolDefinition = { ... }" matching the snake_case name "${name}".`)
  }

  const toolsDir = join(agentDir(agentName), 'tools')
  const toolPath = join(toolsDir, `${name}.ts`)
  if (!input.overwrite && existsSync(toolPath)) {
    throw new HttpToolExistsError(`agents/${agentName}/tools/${name}.ts already exists.`)
  }

  mkdirSync(toolsDir, { recursive: true })
  const prev = existsSync(toolPath) ? readFileSync(toolPath, 'utf8') : null
  writeFileSync(toolPath, `${code}\n`)

  let loaded: ToolDefinition
  try {
    const mod = (await import(`${pathToFileURL(toolPath).href}?t=${Date.now()}`)) as Record<string, unknown>
    const candidate = mod[exportId] as ToolDefinition | undefined
    if (!candidate || typeof candidate !== 'object' || typeof candidate.execute !== 'function' || typeof candidate.name !== 'string') {
      throw new CodeToolError(`Export "${exportId}" must be a valid ToolDefinition with name, description, input_schema, and execute().`)
    }
    loaded = candidate
  } catch (err) {
    // Roll back broken code so a syntax error never bricks the agent's tools directory
    if (prev !== null) writeFileSync(toolPath, prev)
    else {
      try {
        const { rmSync } = await import('node:fs')
        rmSync(toolPath, { force: true })
      } catch {}
    }
    throw err instanceof CodeToolError ? err : new CodeToolError(`Could not compile/load tool: ${err instanceof Error ? err.message : String(err)}`)
  }

  const indexPath = join(toolsDir, 'index.ts')
  const spec = importSpecifierFor(projectDir)
  if (existsSync(indexPath)) {
    addToolToIndex(indexPath, name, exportId)
  } else {
    writeFileSync(
      indexPath,
      `import type { ToolDefinition } from '${spec}'\nimport { ${exportId} } from './${name}.js'\n\nexport const tools: ToolDefinition[] = [${exportId}]\n`,
    )
  }
  return { path: toolPath, tool: loaded }
}
