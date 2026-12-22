// Composio gateway provider — supports both REST API v3 (COMPOSIO_API_KEY +
// optional COMPOSIO_USER_ID, configured straight from the browser) and local
// Composio CLI fallback (`composio` binary).
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { ToolDefinition } from '../agent-config.js'
import {
  gatewayJsonFetch,
  gatewayToolName,
  type ComposioAuthStatus,
  type ComposioConnection,
  type ComposioToolInfo,
  type GatewayProviderAdapter,
  type GatewayToolEntry,
} from './types.js'

const execFileAsync = promisify(execFile)

/** One connection to an external tool gateway source (`name` namespaces every
 * tool it produces). */
export interface ToolSource {
  name: string
  loadTools(): Promise<ToolDefinition[]>
  close(): Promise<void>
}

export interface ComposioSourceOptions {
  /** Composio tool slugs to expose, e.g.
   * "GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER". */
  slugs: string[]
  /** Defaults to 'composio' — override to point at a stand-in binary in tests. */
  cliCommand?: string
}

function humanizeSlug(slug: string): string {
  return slug.toLowerCase().split('_').join(' ')
}

/** Sources ToolDefinitions directly from the Composio CLI (`composio execute`). */
export async function connectComposioSource(name: string, options: ComposioSourceOptions): Promise<ToolSource> {
  const cliCommand = options.cliCommand ?? 'composio'
  return {
    name,
    async loadTools(): Promise<ToolDefinition[]> {
      const tools: ToolDefinition[] = []
      for (const slug of options.slugs) {
        const schema = (await runComposioCli(cliCommand, ['execute', slug, '--get-schema'])) as Record<string, unknown>
        const inputSchema = (schema.inputSchema as Record<string, unknown>) ?? {}
        tools.push({
          name: `${name}_${slug}`,
          description: humanizeSlug(slug),
          input_schema: inputSchema,
          execute: (input) => executeComposioCliTool(slug, input, cliCommand),
        })
      }
      return tools
    },
    close: async () => {},
  }
}

export const COMPOSIO_API_KEY_ENV = 'COMPOSIO_API_KEY'
export const COMPOSIO_USER_ID_ENV = 'COMPOSIO_USER_ID'
export const COMPOSIO_API_BASE = 'https://backend.composio.dev/api/v3'

function composioApiKey(cliCommand?: string): string | undefined {
  if (cliCommand && cliCommand !== 'composio') return undefined
  const key = process.env[COMPOSIO_API_KEY_ENV]?.trim()
  return key || undefined
}

function composioUserId(): string {
  return process.env[COMPOSIO_USER_ID_ENV]?.trim() || 'default'
}

async function composioApiFetch(path: string, apiKey: string, init: RequestInit = {}): Promise<unknown> {
  const headers: Record<string, string> = {
    'x-api-key': apiKey,
    ...(init.body ? { 'content-type': 'application/json' } : {}),
    ...((init.headers as Record<string, string> | undefined) ?? {}),
  }
  return gatewayJsonFetch('Composio', `${COMPOSIO_API_BASE}${path}`, { ...init, headers })
}

/** Validates a Composio project API key live against the v3 API. */
export async function verifyComposioApiKey(apiKey: string): Promise<void> {
  await composioApiFetch('/connected_accounts?limit=1', apiKey)
}

async function runComposioCli(cliCommand: string, args: string[]): Promise<unknown> {
  let stdout: string
  try {
    ;({ stdout } = await execFileAsync(cliCommand, args))
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    throw new Error(`composio CLI call failed (${args.join(' ')}): ${message}`)
  }
  try {
    return JSON.parse(stdout)
  } catch {
    throw new Error(`composio CLI returned non-JSON output for ${args.join(' ')}: ${stdout}`)
  }
}

async function executeComposioApiTool(slug: string, input: Record<string, unknown>, apiKey: string): Promise<unknown> {
  const result = (await composioApiFetch(`/tools/execute/${encodeURIComponent(slug)}`, apiKey, {
    method: 'POST',
    body: JSON.stringify({ user_id: composioUserId(), arguments: input }),
  })) as Record<string, unknown>
  if (result.successful === false || result.error) {
    throw new Error(`composio tool ${slug} failed: ${JSON.stringify(result.error ?? result)}`)
  }
  return result.data ?? result
}

async function executeComposioCliTool(slug: string, input: Record<string, unknown>, cliCommand?: string): Promise<unknown> {
  const result = (await runComposioCli(cliCommand ?? 'composio', ['execute', slug, '-d', JSON.stringify(input)])) as Record<string, unknown>
  if (result.successful === false || result.error) {
    throw new Error(`composio tool ${slug} failed: ${JSON.stringify(result.error ?? result)}`)
  }
  return result.data ?? result
}

async function fetchComposioApiTool(toolName: string, slug: string, apiKey: string): Promise<ToolDefinition> {
  const raw = (await composioApiFetch(`/tools/${encodeURIComponent(slug)}`, apiKey)) as {
    slug?: string
    name?: string
    description?: string
    input_parameters?: Record<string, unknown>
  }
  const schema =
    raw.input_parameters && typeof raw.input_parameters === 'object'
      ? raw.input_parameters
      : { type: 'object', properties: {} }
  return {
    name: toolName,
    description: typeof raw.description === 'string' && raw.description.trim() ? raw.description.trim() : (raw.name ?? slug),
    input_schema: schema,
    untrusted: true,
    execute: (input) => executeComposioApiTool(slug, input, apiKey),
  }
}

interface RawComposioConnection {
  status: string
  alias?: string | null
  word_id?: string | null
}

interface RawComposioTool {
  slug: string
  name?: string
  description?: string
}

export async function listComposioConnections(cliCommand = 'composio'): Promise<ComposioConnection[]> {
  const apiKey = composioApiKey(cliCommand)
  if (apiKey) {
    const raw = (await composioApiFetch('/connected_accounts?limit=200', apiKey)) as { items?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>
    const items = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : []
    const connections: ComposioConnection[] = []
    for (const item of items) {
      const tkObj = item.toolkit && typeof item.toolkit === 'object' ? (item.toolkit as { slug?: unknown }) : undefined
      const toolkit = String(tkObj?.slug ?? item.appName ?? item.toolkit_slug ?? item.toolkit ?? '').trim().toLowerCase()
      if (!toolkit) continue
      connections.push({
        toolkit,
        status: String(item.status ?? 'ACTIVE').toUpperCase(),
        alias: typeof item.user_id === 'string' ? item.user_id : typeof item.entityId === 'string' ? item.entityId : null,
        wordId: typeof item.id === 'string' ? item.id : null,
      })
    }
    return connections
  }
  const raw = (await runComposioCli(cliCommand, ['connections', 'list'])) as Record<string, RawComposioConnection[]>
  const connections: ComposioConnection[] = []
  for (const [toolkit, accounts] of Object.entries(raw)) {
    for (const account of accounts) {
      connections.push({ toolkit, status: account.status, alias: account.alias ?? null, wordId: account.word_id ?? null })
    }
  }
  return connections
}

export async function listComposioTools(toolkit: string, cliCommand = 'composio'): Promise<ComposioToolInfo[]> {
  const apiKey = composioApiKey(cliCommand)
  if (apiKey) {
    const raw = (await composioApiFetch(`/tools?toolkit_slug=${encodeURIComponent(toolkit)}&limit=1000`, apiKey)) as { items?: RawComposioTool[] } | RawComposioTool[]
    const items = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : []
    return items.map((t) => ({ slug: t.slug, name: t.name ?? t.slug, description: t.description ?? '' }))
  }
  const raw = (await runComposioCli(cliCommand, ['tools', 'list', toolkit, '--limit', '1000'])) as RawComposioTool[]
  return raw.map((t) => ({ slug: t.slug, name: t.name ?? t.slug, description: t.description ?? '' }))
}

export async function getComposioAuthStatus(cliCommand = 'composio'): Promise<ComposioAuthStatus> {
  const apiKey = composioApiKey(cliCommand)
  if (apiKey) {
    const userId = process.env[COMPOSIO_USER_ID_ENV]?.trim()
    return { connected: true, mode: 'api_key', ...(userId ? { userId } : {}) }
  }
  try {
    const raw = (await runComposioCli(cliCommand, ['whoami'])) as { email?: string; current_org_name?: string }
    return { connected: true, mode: 'cli', email: raw.email, org: raw.current_org_name }
  } catch {
    return { connected: false }
  }
}

export async function disconnectComposioAccount(cliCommand = 'composio'): Promise<void> {
  await execFileAsync(cliCommand, ['logout'])
}

async function withRealComposioDescriptions(tools: ToolDefinition[], slugs: string[], cliCommand?: string): Promise<ToolDefinition[]> {
  const toolkits = Array.from(new Set(slugs.map((slug) => slug.split('_')[0].toLowerCase())))
  const descriptions = new Map<string, string>()
  await Promise.all(
    toolkits.map(async (toolkit) => {
      try {
        const catalog = await listComposioTools(toolkit, cliCommand)
        for (const t of catalog) descriptions.set(t.slug, t.description)
      } catch {
        // Best-effort — leave humanized fallback intact if catalog lookup fails.
      }
    }),
  )
  return tools.map((tool, i) => {
    const real = descriptions.get(slugs[i])
    return real ? { ...tool, description: real } : tool
  })
}

export const composioGatewayProvider: GatewayProviderAdapter = {
  id: 'composio',
  displayName: 'Composio',
  getAuthStatus: (opts) => getComposioAuthStatus(opts?.cliCommand),
  listConnections: (opts) => listComposioConnections(opts?.cliCommand),
  listTools: (toolkit, opts) => listComposioTools(toolkit, opts?.cliCommand),
  async fetchTools(entry: GatewayToolEntry, slugs: string[]): Promise<ToolDefinition[]> {
    if (!slugs.length) return []
    const apiKey = composioApiKey(entry.cliCommand)
    if (apiKey) {
      return Promise.all(slugs.map((slug) => fetchComposioApiTool(gatewayToolName(entry, slug), slug, apiKey)))
    }
    const source = await connectComposioSource('composio', { slugs, cliCommand: entry.cliCommand })
    try {
      return await source.loadTools()
    } finally {
      await source.close()
    }
  },
  async executeTool(entry: GatewayToolEntry, slug: string, input: Record<string, unknown>): Promise<unknown> {
    const apiKey = composioApiKey(entry.cliCommand)
    if (apiKey) return executeComposioApiTool(slug, input, apiKey)
    return executeComposioCliTool(slug, input, entry.cliCommand)
  },
  enrichDescriptions: (tools, entry, slugs) => withRealComposioDescriptions(tools, slugs, entry.cliCommand),
}
