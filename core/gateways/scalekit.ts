// Scalekit Agent Actions gateway provider — OAuth2 client_credentials auth
// against your Scalekit Environment URL, per-user Token Vault isolation,
// scoped tool discovery, and server-side tool execution.
import type { ToolDefinition } from '../agent-config.js'
import {
  gatewayJsonFetch,
  gatewayToolName,
  normalizeGatewayUrl,
  type GatewayAuthStatus,
  type GatewayConnection,
  type GatewayProviderAdapter,
  type GatewayToolEntry,
  type GatewayToolInfo,
} from './types.js'

export const SCALEKIT_ENV_URL_ENV = 'SCALEKIT_ENV_URL'
export const SCALEKIT_CLIENT_ID_ENV = 'SCALEKIT_CLIENT_ID'
export const SCALEKIT_CLIENT_SECRET_ENV = 'SCALEKIT_CLIENT_SECRET'
export const SCALEKIT_IDENTIFIER_ENV = 'SCALEKIT_IDENTIFIER'

interface ScalekitConfig {
  envUrl: string
  clientId: string
  clientSecret: string
  identifier: string
}

interface CachedToken {
  cacheKey: string
  accessToken: string
  expiresAt: number
}

let cachedToken: CachedToken | null = null

export function clearScalekitTokenCache(): void {
  cachedToken = null
}

function readScalekitConfig(): ScalekitConfig | undefined {
  const envUrl = process.env[SCALEKIT_ENV_URL_ENV]?.trim()
  const clientId = process.env[SCALEKIT_CLIENT_ID_ENV]?.trim()
  const clientSecret = process.env[SCALEKIT_CLIENT_SECRET_ENV]?.trim()
  if (!envUrl || !clientId || !clientSecret) return undefined
  return {
    envUrl: envUrl.replace(/\/+$/, ''),
    clientId,
    clientSecret,
    identifier: process.env[SCALEKIT_IDENTIFIER_ENV]?.trim() || 'default',
  }
}

async function fetchScalekitToken(envUrl: string, clientId: string, clientSecret: string): Promise<{ accessToken: string; expiresIn: number }> {
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: clientSecret,
  })
  const raw = (await gatewayJsonFetch('Scalekit', `${envUrl.replace(/\/+$/, '')}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  })) as { access_token?: string; expires_in?: number }
  if (!raw.access_token) {
    throw new Error('Scalekit OAuth token response did not include access_token.')
  }
  return {
    accessToken: raw.access_token,
    expiresIn: typeof raw.expires_in === 'number' && raw.expires_in > 60 ? raw.expires_in : 300,
  }
}

async function getScalekitBearer(cfg: ScalekitConfig): Promise<string> {
  const key = `${cfg.envUrl}|${cfg.clientId}|${cfg.clientSecret}`
  if (cachedToken && cachedToken.cacheKey === key && cachedToken.expiresAt > Date.now() + 15_000) {
    return cachedToken.accessToken
  }
  const tok = await fetchScalekitToken(cfg.envUrl, cfg.clientId, cfg.clientSecret)
  cachedToken = {
    cacheKey: key,
    accessToken: tok.accessToken,
    expiresAt: Date.now() + tok.expiresIn * 1000,
  }
  return tok.accessToken
}

async function scalekitApiFetch(cfg: ScalekitConfig, path: string, init: RequestInit = {}): Promise<unknown> {
  const token = await getScalekitBearer(cfg)
  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
    ...(init.body ? { 'content-type': 'application/json' } : {}),
    ...((init.headers as Record<string, string> | undefined) ?? {}),
  }
  return gatewayJsonFetch('Scalekit', `${cfg.envUrl}${path}`, { ...init, headers })
}

/** Validates Scalekit credentials live by requesting a client_credentials token. */
export async function verifyScalekitCredentials(envUrl: string, clientId: string, clientSecret: string): Promise<string> {
  const normalized = normalizeGatewayUrl(envUrl, 'https://your-env.scalekit.dev', 'Scalekit Environment URL')
  await fetchScalekitToken(normalized, clientId, clientSecret)
  return normalized
}

export async function getScalekitAuthStatus(): Promise<GatewayAuthStatus> {
  const cfg = readScalekitConfig()
  if (!cfg) return { connected: false }
  return {
    connected: true,
    mode: 'oauth',
    baseUrl: cfg.envUrl,
    ...(cfg.identifier !== 'default' ? { userId: cfg.identifier } : {}),
  }
}

function requireScalekitConfig(): ScalekitConfig {
  const cfg = readScalekitConfig()
  if (!cfg) {
    throw new Error(
      `Scalekit is not connected. Connect Scalekit in Gateways (or set ${SCALEKIT_ENV_URL_ENV}, ${SCALEKIT_CLIENT_ID_ENV}, and ${SCALEKIT_CLIENT_SECRET_ENV}).`,
    )
  }
  return cfg
}

export async function listScalekitConnections(): Promise<GatewayConnection[]> {
  const cfg = requireScalekitConfig()
  const qs = new URLSearchParams({ page_size: '200' })
  if (cfg.identifier) qs.set('identifier', cfg.identifier)
  const raw = (await scalekitApiFetch(cfg, `/api/v1/connected_accounts?${qs.toString()}`)) as
    | { connected_accounts?: Array<Record<string, unknown>>; items?: Array<Record<string, unknown>> }
    | Array<Record<string, unknown>>
  const items = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.connected_accounts)
      ? raw.connected_accounts
      : Array.isArray(raw?.items)
        ? raw.items
        : []
  const out: GatewayConnection[] = []
  for (const item of items) {
    const toolkit = String(item.connector ?? item.connection_name ?? item.provider ?? '').trim()
    if (!toolkit) continue
    out.push({
      toolkit,
      status: String(item.status ?? 'ACTIVE').toUpperCase(),
      alias: typeof item.identifier === 'string' ? item.identifier : null,
      wordId: typeof item.id === 'string' ? item.id : null,
    })
  }
  return out
}

function extractScalekitTool(item: Record<string, unknown>): GatewayToolInfo | null {
  const fn = item.function && typeof item.function === 'object' ? (item.function as Record<string, unknown>) : undefined
  const def = item.definition && typeof item.definition === 'object' ? (item.definition as Record<string, unknown>) : undefined
  const slug = String(item.tool_name ?? item.name ?? fn?.name ?? def?.name ?? '').trim()
  if (!slug) return null
  const description = String(item.description ?? fn?.description ?? def?.description ?? '').trim()
  const schema =
    (item.input_schema as Record<string, unknown> | undefined) ??
    (item.parameters as Record<string, unknown> | undefined) ??
    (fn?.parameters as Record<string, unknown> | undefined) ??
    (def?.parameters as Record<string, unknown> | undefined) ??
    (def?.input_schema as Record<string, unknown> | undefined)
  return {
    slug,
    name: String(item.display_name ?? item.title ?? slug),
    description,
    ...(schema && typeof schema === 'object' ? { input_schema: schema } : {}),
  }
}

export async function listScalekitTools(toolkit: string): Promise<GatewayToolInfo[]> {
  const cfg = requireScalekitConfig()
  const qs = new URLSearchParams({
    identifier: cfg.identifier,
    connection_names: toolkit,
    page_size: '200',
  })
  const raw = (await scalekitApiFetch(cfg, `/api/v1/tools/scoped?${qs.toString()}`)) as
    | { tools?: Array<Record<string, unknown>>; items?: Array<Record<string, unknown>> }
    | Array<Record<string, unknown>>
  const items = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.tools)
      ? raw.tools
      : Array.isArray(raw?.items)
        ? raw.items
        : []
  const out: GatewayToolInfo[] = []
  for (const item of items) {
    const parsed = extractScalekitTool(item)
    if (parsed) out.push(parsed)
  }
  return out
}

async function executeScalekitTool(entry: GatewayToolEntry, slug: string, input: Record<string, unknown>): Promise<unknown> {
  const cfg = requireScalekitConfig()
  const connector = entry.toolkit || entry.name
  const res = (await scalekitApiFetch(cfg, '/api/v1/tools/execute', {
    method: 'POST',
    body: JSON.stringify({
      connector,
      connection_name: connector,
      identifier: cfg.identifier,
      tool_name: slug,
      tool_input: input,
    }),
  })) as Record<string, unknown>
  if (res.error) {
    throw new Error(`scalekit tool ${slug} failed: ${JSON.stringify(res.error)}`)
  }
  return res.data ?? res
}

export const scalekitGatewayProvider: GatewayProviderAdapter = {
  id: 'scalekit',
  displayName: 'Scalekit',
  getAuthStatus: () => getScalekitAuthStatus(),
  listConnections: () => listScalekitConnections(),
  listTools: (toolkit) => listScalekitTools(toolkit),
  async fetchTools(entry: GatewayToolEntry, slugs: string[]): Promise<ToolDefinition[]> {
    if (!slugs.length) return []
    const connector = entry.toolkit || entry.name
    const catalog = await listScalekitTools(connector)
    const bySlug = new Map(catalog.map((t) => [t.slug, t]))
    return slugs.map((slug) => {
      const info = bySlug.get(slug)
      return {
        name: gatewayToolName(entry, slug),
        description: info?.description || info?.name || slug,
        input_schema: info?.input_schema ?? { type: 'object', properties: {} },
        untrusted: true,
        execute: (input) => executeScalekitTool(entry, slug, input),
      }
    })
  },
  executeTool: (entry, slug, input) => executeScalekitTool(entry, slug, input),
}
