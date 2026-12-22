// Shared types and naming conventions for external tool gateways
// (Composio, Scalekit, Nango, Arcade).
import type { Decision } from 'actauth'
import type { ToolDefinition } from '../agent-config.js'

export const GATEWAY_PROVIDER_IDS = ['composio', 'scalekit', 'nango', 'arcade'] as const
export type GatewayProviderId = (typeof GATEWAY_PROVIDER_IDS)[number]

export function isGatewayProviderId(value: unknown): value is GatewayProviderId {
  return typeof value === 'string' && (GATEWAY_PROVIDER_IDS as readonly string[]).includes(value)
}

export interface ResolvedGatewayTool {
  name: string
  description: string
  input_schema: Record<string, unknown>
}

export interface GatewayToolEntry {
  provider: GatewayProviderId
  /** Source group label in agents/<agent>/gateway-tools.yml (e.g. "firecrawl",
   * "github", "slack") — unique per agent across sources. */
  name: string
  /** Provider tool slugs/names to expose (e.g. "FIRECRAWL_AGENT_CANCEL",
   * "slack_send_message", "create-contact", "GoogleCalendar.CreateEvent"). */
  slugs: string[]
  /** Optional integration / connector / toolkit identifier (e.g. Nango
   * Provider-Config-Key or Scalekit connector name). */
  toolkit?: string
  /** Optional connection identifier (e.g. Nango Connection-Id when an
   * integration has multiple connected accounts). */
  connectionId?: string
  /** Override for a non-default binary name, or a stand-in script in tests
   * (Composio CLI fallback). Defaults to 'composio'. */
  cliCommand?: string
  /** Cached resolved tool metadata per slug — persisted in gateway-tools.yml
   * so agent startup does not repeat slow upstream schema fetches. */
  resolved?: Record<string, ResolvedGatewayTool>
}

/** Narrow alias kept for callers that specifically construct a Composio entry. */
export type ComposioGatewayToolEntry = GatewayToolEntry & { provider: 'composio' }

/** 'auto' resolves per-tool via isReadOnlyToolName instead of one fixed
 * decision for a whole batch. */
export type GatewayToolDecision = Decision | 'auto'

export interface GatewayConnection {
  /** Integration / app / toolkit identifier (e.g. "github", "firecrawl", "slack"). */
  toolkit: string
  /** Connection status (e.g. "ACTIVE", "EXPIRED"). */
  status: string
  /** Optional human alias / user id / label. */
  alias: string | null
  /** Optional provider-specific connection id (e.g. Nango Connection-Id or Composio word_id). */
  wordId: string | null
}

/** Alias kept for backwards compatibility with Composio callers. */
export type ComposioConnection = GatewayConnection

export interface GatewayToolInfo {
  slug: string
  name: string
  description: string
  input_schema?: Record<string, unknown>
}

/** Alias kept for backwards compatibility with Composio callers. */
export type ComposioToolInfo = GatewayToolInfo

export interface GatewayAuthStatus {
  connected: boolean
  mode?: 'api_key' | 'oauth' | 'cli'
  userId?: string
  baseUrl?: string
  email?: string
  org?: string
}

/** Alias kept for backwards compatibility with Composio callers. */
export type ComposioAuthStatus = GatewayAuthStatus

export interface GatewayToolStatus {
  entry: GatewayToolEntry
  status: 'ok' | 'error'
  tools: Array<{ name: string; description: string }>
  error?: string
}

export interface GatewayConnectInput {
  apiKey?: unknown
  secretKey?: unknown
  clientId?: unknown
  clientSecret?: unknown
  envUrl?: unknown
  baseUrl?: unknown
  host?: unknown
  apiUrl?: unknown
  userId?: unknown
  identifier?: unknown
  connectionId?: unknown
}

export interface GatewayProviderAdapter {
  readonly id: GatewayProviderId
  readonly displayName: string
  getAuthStatus(options?: { cliCommand?: string }): Promise<GatewayAuthStatus>
  listConnections(options?: { cliCommand?: string }): Promise<GatewayConnection[]>
  listTools(toolkit: string, options?: { cliCommand?: string }): Promise<GatewayToolInfo[]>
  fetchTools(entry: GatewayToolEntry, slugs: string[]): Promise<ToolDefinition[]>
  executeTool(entry: GatewayToolEntry, slug: string, input: Record<string, unknown>): Promise<unknown>
  /** Optional best-effort catalog description enrichment used by describeGatewayTools. */
  enrichDescriptions?(tools: ToolDefinition[], entry: GatewayToolEntry, slugs: string[]): Promise<ToolDefinition[]>
}

/** Normalizes a raw provider slug into LLM-safe tool-name characters
 * (Anthropic/OpenAI/Gemini allow `[a-zA-Z0-9_-]`, rejecting dots like
 * Arcade's `GoogleCalendar.CreateEvent` or slashes). */
export function sanitizeGatewaySlugForToolName(slug: string): string {
  return slug.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'tool'
}

/** Tool name exposed to the agent and governed by actauth.yml.
 * Every gateway provider namespaces its tools with `<provider>_<slug>`
 * (e.g. `composio_FIRECRAWL_AGENT_CANCEL`, `scalekit_slack_send_message`,
 * `nango_create-contact`, `arcade_GoogleCalendar_CreateEvent`) so tools
 * never duplicate the app/toolkit prefix and are immediately recognizable
 * by gateway provider. */
export function gatewayToolName(entry: Pick<GatewayToolEntry, 'provider' | 'name'>, slug: string): string {
  return `${entry.provider}_${sanitizeGatewaySlugForToolName(slug)}`
}

/** Shared HTTP helper for REST-based gateway providers. */
export async function gatewayJsonFetch(
  providerLabel: string,
  url: string,
  init: RequestInit = {},
): Promise<unknown> {
  let res: Response
  try {
    res = await fetch(url, init)
  } catch (err) {
    throw new Error(`${providerLabel} API request failed (${url}): ${err instanceof Error ? err.message : String(err)}`)
  }
  const text = await res.text()
  let parsed: unknown = {}
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = { message: text }
    }
  }
  if (!res.ok) {
    const obj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : undefined
    const rawMsg =
      obj?.message ??
      obj?.error_description ??
      (typeof obj?.error === 'string'
        ? obj.error
        : obj?.error && typeof obj.error === 'object' && 'message' in obj.error
          ? (obj.error as { message?: unknown }).message
          : undefined) ??
      `HTTP ${res.status}`
    throw new Error(`${providerLabel} API error (${res.status}): ${String(rawMsg)}`)
  }
  return parsed
}

/** Validates an optional gateway base URL entered from the browser. Allows
 * https:// anywhere and http:// only for localhost / 127.0.0.1 dev servers. */
export function normalizeGatewayUrl(raw: unknown, fallback: string, label: string): string {
  const s = typeof raw === 'string' ? raw.trim() : ''
  if (!s) return fallback
  if (/\s/.test(s)) throw new Error(`${label} must not contain spaces.`)
  let parsed: URL
  try {
    parsed = new URL(s)
  } catch {
    throw new Error(`${label} must be a valid URL (e.g. ${fallback}).`)
  }
  const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
    throw new Error(`${label} must use https:// (or http://localhost for local dev).`)
  }
  return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '')
}
