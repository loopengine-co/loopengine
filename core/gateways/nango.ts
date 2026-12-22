// Nango gateway provider — Bearer secret key auth against Nango REST API
// (https://api.nango.dev or self-hosted NANGO_HOST), connection discovery via
// GET /connections, OpenAI-shaped tool schemas via GET /scripts/config, and
// execution via POST /action/trigger.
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

export const NANGO_SECRET_KEY_ENV = 'NANGO_SECRET_KEY'
export const NANGO_HOST_ENV = 'NANGO_HOST'
export const NANGO_CONNECTION_ID_ENV = 'NANGO_CONNECTION_ID'
export const DEFAULT_NANGO_HOST = 'https://api.nango.dev'

interface NangoConfig {
  secretKey: string
  host: string
  defaultConnectionId?: string
}

function readNangoConfig(): NangoConfig | undefined {
  const secretKey = process.env[NANGO_SECRET_KEY_ENV]?.trim()
  if (!secretKey) return undefined
  const host = (process.env[NANGO_HOST_ENV]?.trim() || DEFAULT_NANGO_HOST).replace(/\/+$/, '')
  const defaultConnectionId = process.env[NANGO_CONNECTION_ID_ENV]?.trim() || undefined
  return { secretKey, host, defaultConnectionId }
}

function requireNangoConfig(): NangoConfig {
  const cfg = readNangoConfig()
  if (!cfg) {
    throw new Error(`Nango is not connected. Connect Nango in Gateways (or set ${NANGO_SECRET_KEY_ENV} in .env).`)
  }
  return cfg
}

async function nangoApiFetch(
  host: string,
  secretKey: string,
  path: string,
  init: RequestInit = {},
): Promise<unknown> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${secretKey}`,
    ...(init.body ? { 'content-type': 'application/json' } : {}),
    ...((init.headers as Record<string, string> | undefined) ?? {}),
  }
  return gatewayJsonFetch('Nango', `${host.replace(/\/+$/, '')}${path}`, { ...init, headers })
}

/** Validates a Nango environment secret key live via GET /connections. */
export async function verifyNangoCredentials(secretKey: string, host?: string): Promise<string> {
  const normalizedHost = normalizeGatewayUrl(host, DEFAULT_NANGO_HOST, 'Nango Host URL')
  await nangoApiFetch(normalizedHost, secretKey, '/connections')
  return normalizedHost
}

export async function getNangoAuthStatus(): Promise<GatewayAuthStatus> {
  const cfg = readNangoConfig()
  if (!cfg) return { connected: false }
  return {
    connected: true,
    mode: 'api_key',
    baseUrl: cfg.host,
    ...(cfg.defaultConnectionId ? { userId: cfg.defaultConnectionId } : {}),
  }
}

export async function listNangoConnections(): Promise<GatewayConnection[]> {
  const cfg = requireNangoConfig()
  const raw = (await nangoApiFetch(cfg.host, cfg.secretKey, '/connections')) as
    | { connections?: Array<Record<string, unknown>> }
    | Array<Record<string, unknown>>
  const items = Array.isArray(raw) ? raw : Array.isArray(raw?.connections) ? raw.connections : []
  const out: GatewayConnection[] = []
  for (const item of items) {
    const toolkit = String(item.provider_config_key ?? item.provider ?? '').trim()
    if (!toolkit) continue
    const connId = typeof item.connection_id === 'string' ? item.connection_id : typeof item.id === 'string' ? item.id : null
    const tags = item.tags && typeof item.tags === 'object' ? (item.tags as Record<string, unknown>) : undefined
    const alias = typeof tags?.end_user_id === 'string' ? tags.end_user_id : connId
    out.push({
      toolkit,
      status: 'ACTIVE',
      alias,
      wordId: connId,
    })
  }
  return out
}

function parseNangoToolEntry(item: Record<string, unknown>): { provider?: string; info: GatewayToolInfo } | null {
  // OpenAI-shaped function tool returned by GET /scripts/config?format=openai
  const fn = item.function && typeof item.function === 'object' ? (item.function as Record<string, unknown>) : undefined
  const slug = String(fn?.name ?? item.name ?? item.action_name ?? '').trim()
  if (!slug) return null
  const description = String(fn?.description ?? item.description ?? '').trim()
  const schema =
    (fn?.parameters as Record<string, unknown> | undefined) ??
    (item.input_schema as Record<string, unknown> | undefined) ??
    (item.parameters as Record<string, unknown> | undefined)
  const provider = typeof item.provider_config_key === 'string'
    ? item.provider_config_key
    : typeof item.provider === 'string'
      ? item.provider
      : undefined
  return {
    provider,
    info: {
      slug,
      name: slug,
      description,
      ...(schema && typeof schema === 'object' ? { input_schema: schema } : {}),
    },
  }
}

export async function listNangoTools(toolkit: string): Promise<GatewayToolInfo[]> {
  const cfg = requireNangoConfig()
  const raw = (await nangoApiFetch(cfg.host, cfg.secretKey, '/scripts/config?format=openai')) as
    | Array<Record<string, unknown>>
    | { tools?: Array<Record<string, unknown>>; actions?: Array<Record<string, unknown>>; configs?: Array<Record<string, unknown>> }
  const out: GatewayToolInfo[] = []

  // Shape 1: Array of OpenAI function definitions
  if (Array.isArray(raw)) {
    const tkLower = toolkit.toLowerCase()
    const matched: GatewayToolInfo[] = []
    const all: GatewayToolInfo[] = []
    for (const item of raw) {
      const parsed = parseNangoToolEntry(item)
      if (!parsed) continue
      all.push(parsed.info)
      if (!parsed.provider || parsed.provider.toLowerCase() === tkLower || parsed.info.slug.toLowerCase().startsWith(tkLower)) {
        matched.push(parsed.info)
      }
    }
    return matched.length ? matched : all
  }

  // Shape 2: Object containing `tools`, `actions`, or integration-keyed `configs`
  const list = Array.isArray(raw?.tools) ? raw.tools : Array.isArray(raw?.actions) ? raw.actions : Array.isArray(raw?.configs) ? raw.configs : []
  for (const item of list) {
    // Handle nested { providerConfigKey, actions: [...] } config objects
    if (Array.isArray(item.actions)) {
      const pKey = String(item.providerConfigKey ?? item.provider_config_key ?? item.provider ?? '').toLowerCase()
      if (pKey && toolkit && pKey !== toolkit.toLowerCase()) continue
      for (const act of item.actions as Array<Record<string, unknown>>) {
        const parsed = parseNangoToolEntry(act)
        if (parsed) out.push(parsed.info)
      }
      continue
    }
    const parsed = parseNangoToolEntry(item)
    if (parsed) {
      if (!parsed.provider || !toolkit || parsed.provider.toLowerCase() === toolkit.toLowerCase()) {
        out.push(parsed.info)
      }
    }
  }
  return out
}

async function resolveNangoConnectionId(cfg: NangoConfig, entry: GatewayToolEntry, providerConfigKey: string): Promise<string> {
  if (entry.connectionId) return entry.connectionId
  if (cfg.defaultConnectionId) return cfg.defaultConnectionId
  const conns = await listNangoConnections()
  const found = conns.find((c) => c.toolkit.toLowerCase() === providerConfigKey.toLowerCase() && c.wordId)
  if (found?.wordId) return found.wordId
  throw new Error(
    `Nango tool execution requires a Connection-Id for '${providerConfigKey}'. Re-add the tool with an active connection or set ${NANGO_CONNECTION_ID_ENV}.`,
  )
}

async function executeNangoTool(entry: GatewayToolEntry, slug: string, input: Record<string, unknown>): Promise<unknown> {
  const cfg = requireNangoConfig()
  const providerConfigKey = entry.toolkit || entry.name
  const connectionId = await resolveNangoConnectionId(cfg, entry, providerConfigKey)
  return nangoApiFetch(cfg.host, cfg.secretKey, '/action/trigger', {
    method: 'POST',
    headers: {
      'Connection-Id': connectionId,
      'Provider-Config-Key': providerConfigKey,
    },
    body: JSON.stringify({
      action_name: slug,
      input,
    }),
  })
}

export const nangoGatewayProvider: GatewayProviderAdapter = {
  id: 'nango',
  displayName: 'Nango',
  getAuthStatus: () => getNangoAuthStatus(),
  listConnections: () => listNangoConnections(),
  listTools: (toolkit) => listNangoTools(toolkit),
  async fetchTools(entry: GatewayToolEntry, slugs: string[]): Promise<ToolDefinition[]> {
    if (!slugs.length) return []
    const providerConfigKey = entry.toolkit || entry.name
    const catalog = await listNangoTools(providerConfigKey)
    const bySlug = new Map(catalog.map((t) => [t.slug, t]))
    return slugs.map((slug) => {
      const info = bySlug.get(slug)
      return {
        name: gatewayToolName(entry, slug),
        description: info?.description || info?.name || slug,
        input_schema: info?.input_schema ?? { type: 'object', properties: {} },
        untrusted: true,
        execute: (input) => executeNangoTool(entry, slug, input),
      }
    })
  },
  executeTool: (entry, slug, input) => executeNangoTool(entry, slug, input),
}
