// Arcade.dev gateway provider — Bearer API key auth against Arcade REST API v1
// (https://api.arcade.dev/v1), toolkit/tool discovery via GET /v1/tools,
// schema inspection via GET /v1/tools/{name}, and execution via POST /v1/tools/execute.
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

export const ARCADE_API_KEY_ENV = 'ARCADE_API_KEY'
export const ARCADE_USER_ID_ENV = 'ARCADE_USER_ID'
export const ARCADE_API_URL_ENV = 'ARCADE_API_URL'
export const DEFAULT_ARCADE_API_URL = 'https://api.arcade.dev'

interface ArcadeConfig {
  apiKey: string
  apiUrl: string
  userId: string
}

function readArcadeConfig(): ArcadeConfig | undefined {
  const apiKey = process.env[ARCADE_API_KEY_ENV]?.trim()
  if (!apiKey) return undefined
  const apiUrl = (process.env[ARCADE_API_URL_ENV]?.trim() || DEFAULT_ARCADE_API_URL).replace(/\/+$/, '')
  const userId = process.env[ARCADE_USER_ID_ENV]?.trim() || 'default'
  return { apiKey, apiUrl, userId }
}

function requireArcadeConfig(): ArcadeConfig {
  const cfg = readArcadeConfig()
  if (!cfg) {
    throw new Error(`Arcade is not connected. Connect Arcade in Gateways (or set ${ARCADE_API_KEY_ENV} in .env).`)
  }
  return cfg
}

async function arcadeApiFetch(
  apiUrl: string,
  apiKey: string,
  path: string,
  init: RequestInit = {},
): Promise<unknown> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${apiKey}`,
    ...(init.body ? { 'content-type': 'application/json' } : {}),
    ...((init.headers as Record<string, string> | undefined) ?? {}),
  }
  return gatewayJsonFetch('Arcade', `${apiUrl.replace(/\/+$/, '')}${path}`, { ...init, headers })
}

/** Validates an Arcade API key live via GET /v1/tools?limit=1. */
export async function verifyArcadeCredentials(apiKey: string, apiUrl?: string): Promise<string> {
  const normalizedUrl = normalizeGatewayUrl(apiUrl, DEFAULT_ARCADE_API_URL, 'Arcade API URL')
  await arcadeApiFetch(normalizedUrl, apiKey, '/v1/tools?limit=1')
  return normalizedUrl
}

export async function getArcadeAuthStatus(): Promise<GatewayAuthStatus> {
  const cfg = readArcadeConfig()
  if (!cfg) return { connected: false }
  return {
    connected: true,
    mode: 'api_key',
    baseUrl: cfg.apiUrl,
    ...(cfg.userId !== 'default' ? { userId: cfg.userId } : {}),
  }
}

function arcadeParamsToJsonSchema(inputObj: unknown): Record<string, unknown> {
  if (!inputObj || typeof inputObj !== 'object') return { type: 'object', properties: {} }
  const obj = inputObj as Record<string, unknown>
  // Already standard JSON Schema
  if (obj.type === 'object' && obj.properties && typeof obj.properties === 'object') {
    return obj
  }
  // Arcade v1 ToolDefinition shape: { parameters: [{ name, description, required, value_schema: { val_type, ... } }] }
  if (Array.isArray(obj.parameters)) {
    const properties: Record<string, unknown> = {}
    const required: string[] = []
    for (const p of obj.parameters as Array<Record<string, unknown>>) {
      const pname = typeof p.name === 'string' ? p.name : ''
      if (!pname) continue
      const vs = p.value_schema && typeof p.value_schema === 'object' ? (p.value_schema as Record<string, unknown>) : undefined
      const valType = String(vs?.val_type ?? p.type ?? 'string')
      const jsonType =
        valType === 'integer'
          ? 'integer'
          : valType === 'number' || valType === 'float'
            ? 'number'
            : valType === 'boolean' || valType === 'bool'
              ? 'boolean'
              : valType === 'array'
                ? 'array'
                : valType === 'json' || valType === 'object'
                  ? 'object'
                  : 'string'
      const prop: Record<string, unknown> = { type: jsonType }
      if (typeof p.description === 'string' && p.description) prop.description = p.description
      if (Array.isArray(vs?.enum)) prop.enum = vs.enum
      if (jsonType === 'array' && typeof vs?.inner_val_type === 'string') {
        prop.items = { type: vs.inner_val_type === 'integer' ? 'integer' : vs.inner_val_type === 'boolean' ? 'boolean' : 'string' }
      }
      properties[pname] = prop
      if (p.required === true) required.push(pname)
    }
    return {
      type: 'object',
      properties,
      ...(required.length ? { required } : {}),
    }
  }
  return { type: 'object', properties: {} }
}

function parseArcadeTool(item: Record<string, unknown>): { toolkit: string; info: GatewayToolInfo } | null {
  const tkObj = item.toolkit && typeof item.toolkit === 'object' ? (item.toolkit as Record<string, unknown>) : undefined
  const toolkit = String(tkObj?.name ?? (typeof item.toolkit === 'string' ? item.toolkit : '') ?? '').trim()
  const rawName = String(item.fully_qualified_name ?? item.qualified_name ?? item.name ?? '').trim()
  if (!rawName) return null
  const slug = rawName.includes('.') || !toolkit ? rawName : `${toolkit}.${rawName}`
  const displayName = String(item.name ?? slug)
  const description = String(item.description ?? '').trim()
  const schema = arcadeParamsToJsonSchema(item.input ?? item.input_schema ?? item.parameters)
  return {
    toolkit: toolkit || slug.split('.')[0] || 'arcade',
    info: {
      slug,
      name: displayName,
      description,
      input_schema: schema,
    },
  }
}

export async function listArcadeConnections(): Promise<GatewayConnection[]> {
  const cfg = requireArcadeConfig()
  const raw = (await arcadeApiFetch(cfg.apiUrl, cfg.apiKey, '/v1/tools?limit=200')) as
    | { items?: Array<Record<string, unknown>> }
    | Array<Record<string, unknown>>
  const items = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : []
  const seen = new Set<string>()
  const out: GatewayConnection[] = []
  for (const item of items) {
    const parsed = parseArcadeTool(item)
    if (!parsed || seen.has(parsed.toolkit)) continue
    seen.add(parsed.toolkit)
    out.push({
      toolkit: parsed.toolkit,
      status: 'ACTIVE',
      alias: cfg.userId,
      wordId: null,
    })
  }
  return out
}

export async function listArcadeTools(toolkit: string): Promise<GatewayToolInfo[]> {
  const cfg = requireArcadeConfig()
  const raw = (await arcadeApiFetch(
    cfg.apiUrl,
    cfg.apiKey,
    `/v1/tools?toolkit=${encodeURIComponent(toolkit)}&limit=200`,
  )) as { items?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>
  const items = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : []
  const out: GatewayToolInfo[] = []
  for (const item of items) {
    const parsed = parseArcadeTool(item)
    if (parsed) out.push(parsed.info)
  }
  return out
}

async function fetchArcadeTool(entry: GatewayToolEntry, slug: string): Promise<ToolDefinition> {
  const cfg = requireArcadeConfig()
  const raw = (await arcadeApiFetch(cfg.apiUrl, cfg.apiKey, `/v1/tools/${encodeURIComponent(slug)}`)) as Record<string, unknown>
  const parsed = parseArcadeTool(raw)
  return {
    name: gatewayToolName(entry, slug),
    description: parsed?.info.description || parsed?.info.name || slug,
    input_schema: parsed?.info.input_schema ?? { type: 'object', properties: {} },
    untrusted: true,
    execute: (input) => executeArcadeTool(slug, input),
  }
}

async function executeArcadeTool(slug: string, input: Record<string, unknown>): Promise<unknown> {
  const cfg = requireArcadeConfig()
  const result = (await arcadeApiFetch(cfg.apiUrl, cfg.apiKey, '/v1/tools/execute', {
    method: 'POST',
    body: JSON.stringify({
      tool_name: slug,
      input,
      user_id: cfg.userId,
    }),
  })) as Record<string, unknown>
  if (result.success === false) {
    const errObj = result.output && typeof result.output === 'object' ? (result.output as { error?: unknown }).error : result.error
    throw new Error(`arcade tool ${slug} failed: ${JSON.stringify(errObj ?? result)}`)
  }
  const output = result.output && typeof result.output === 'object' ? (result.output as { value?: unknown }) : undefined
  return output && 'value' in output ? output.value : (result.output ?? result)
}

export const arcadeGatewayProvider: GatewayProviderAdapter = {
  id: 'arcade',
  displayName: 'Arcade',
  getAuthStatus: () => getArcadeAuthStatus(),
  listConnections: () => listArcadeConnections(),
  listTools: (toolkit) => listArcadeTools(toolkit),
  async fetchTools(entry: GatewayToolEntry, slugs: string[]): Promise<ToolDefinition[]> {
    if (!slugs.length) return []
    return Promise.all(slugs.map((slug) => fetchArcadeTool(entry, slug)))
  },
  executeTool: (_entry, slug, input) => executeArcadeTool(slug, input),
}
