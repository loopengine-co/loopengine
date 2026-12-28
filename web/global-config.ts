// Backs the global /config page's Models and Gateways sections (see
// web/agents-config-page.ts's left sidebar) — the account-wide,
// not-scoped-to-one-agent counterpart to that page's existing per-agent
// Overview/Skills/Tools/ActAuth tabs. "Global" here means: which model
// providers this deployment can actually call (an API-key-in-env-vars
// question, same everywhere regardless of which agent is running) and
// which gateway providers (Composio today) this machine's CLI session
// is authenticated against — neither is a property of any one
// AgentConfig.
import { SAFE_MODE_ENV, safeMode } from '#core/security/safe-mode.js'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import Anthropic from '@anthropic-ai/sdk'
import OpenAI from 'openai'
import { parse as parseYaml } from 'yaml'
import type { AgentConfig } from '../core/agent-config.js'
import {
  ARCADE_API_KEY_ENV,
  ARCADE_API_URL_ENV,
  ARCADE_USER_ID_ENV,
  COMPOSIO_API_KEY_ENV,
  COMPOSIO_USER_ID_ENV,
  DEFAULT_ARCADE_API_URL,
  DEFAULT_NANGO_HOST,
  NANGO_CONNECTION_ID_ENV,
  NANGO_HOST_ENV,
  NANGO_SECRET_KEY_ENV,
  SCALEKIT_CLIENT_ID_ENV,
  SCALEKIT_CLIENT_SECRET_ENV,
  SCALEKIT_ENV_URL_ENV,
  SCALEKIT_IDENTIFIER_ENV,
  clearScalekitTokenCache,
  disconnectComposioAccount,
  getArcadeAuthStatus,
  getComposioAuthStatus,
  getNangoAuthStatus,
  getScalekitAuthStatus,
  normalizeGatewayUrl,
  verifyArcadeCredentials,
  verifyComposioApiKey,
  verifyNangoCredentials,
  verifyScalekitCredentials,
  type GatewayConnectInput,
  type GatewayProviderId,
} from '../core/gateways/index.js'
import { moveScheduledTasksToTimeZone } from '../core/scheduler.js'
import { TIME_ZONE_ENV, isValidTimeZone, listTimeZones, serverTimeZone, workspaceTimeZone } from '../core/utils/time-zone.js'
import { setEnvVar, unsetEnvVar } from './env-admin.js'

export interface ModelProviderInfo {
  provider: 'anthropic' | 'openai' | 'deepseek' | 'kimi' | 'glm' | 'gemini' | 'xai' | 'meta'
  envVar: string
  configured: boolean
}

export interface AgentModelUsage {
  agent: string
  provider: string
  model: string
}

export interface ModelsView {
  providers: ModelProviderInfo[]
  agents: AgentModelUsage[]
}

export class ModelKeyError extends Error {}

// One entry per provider agent-config.ts's own AgentModelConfig union
// actually supports (see its own doc comment) — kept here, not derived
// from that type, since there's no runtime list to introspect a TS
// union from; adding a fourth provider means one more line here and one
// more arm in that union, not a rewrite.
const KNOWN_PROVIDERS: Array<{ provider: ModelProviderInfo['provider']; envVar: string }> = [
  { provider: 'openai', envVar: 'OPENAI_API_KEY' },
  { provider: 'anthropic', envVar: 'ANTHROPIC_API_KEY' },
  { provider: 'gemini', envVar: 'GEMINI_API_KEY' },
  // LiteLLM's name; see core/model-calls/meta-model-call.ts.
  { provider: 'meta', envVar: 'META_API_KEY' },
  { provider: 'xai', envVar: 'XAI_API_KEY' },
  { provider: 'deepseek', envVar: 'DEEPSEEK_API_KEY' },
  // Moonshot AI's own env var name, not KIMI_API_KEY — see
  // core/model-calls/kimi-model-call.ts's own header comment for why.
  { provider: 'kimi', envVar: 'MOONSHOT_API_KEY' },
  { provider: 'glm', envVar: 'GLM_API_KEY' },
]

/** Every registered agent's resolved model, alongside whether each
 * supported provider actually has credentials available in this
 * process's environment — an operator's first question when a request
 * fails isn't "what does this one agent request?" (Overview's own Model
 * section already answers that) but "is this deployment even set up to
 * call that provider at all?". Read-only: providers/env vars are wired
 * into the actual model-call modules (model-calls/*.ts), not something
 * this page can add support for by itself. An agent with a custom
 * `createModelCall` (no `config.model`) is skipped — there's no
 * provider/model pair to report for it, the same "custom" case
 * describeAgent's own model field already carves out.
 *
 * Takes the registered agent names and a config lookup as parameters,
 * rather than importing core/agent-registry.ts's listAgents/getEntry
 * directly — that module is this repo's own reference app, not part of
 * the published package (see index.ts's own header comment), and its
 * top-level-await agent scan is resolved relative to *its own* file
 * location, which would be meaningless run from inside node_modules.
 * Every caller already has its own local registry's listAgents/getEntry
 * on hand (adapters/http.ts, in this repo or a scaffolded project alike)
 * to pass straight through. */
export function describeModelProviders(agentNames: string[], getConfig: (name: string) => AgentConfig | undefined): ModelsView {
  const providers = KNOWN_PROVIDERS.map(({ provider, envVar }) => ({
    provider,
    envVar,
    configured: Boolean(process.env[envVar]),
  }))

  const agents: AgentModelUsage[] = []
  for (const name of agentNames) {
    const config = getConfig(name)
    if (config?.model) {
      agents.push({ agent: name, provider: config.model.provider, model: config.model.model ?? '(provider default)' })
    }
  }

  return { providers, agents }
}

export interface GatewayProviderInfo {
  provider: GatewayProviderId
  supported: boolean
  connected: boolean
  mode?: 'api_key' | 'oauth' | 'cli'
  userId?: string
  baseUrl?: string
  email?: string
  org?: string
}

export interface GatewaysView {
  gateways: GatewayProviderInfo[]
}

export class GatewayKeyError extends Error {}

function formatGatewayInfo(provider: GatewayProviderId, status: { connected: boolean; mode?: 'api_key' | 'oauth' | 'cli'; userId?: string; baseUrl?: string; email?: string; org?: string }): GatewayProviderInfo {
  return {
    provider,
    supported: true,
    connected: status.connected,
    ...(status.mode ? { mode: status.mode } : {}),
    ...(status.userId ? { userId: status.userId } : {}),
    ...(status.baseUrl ? { baseUrl: status.baseUrl } : {}),
    ...(status.email !== undefined ? { email: status.email } : {}),
    ...(status.org !== undefined ? { org: status.org } : {}),
  }
}

export async function describeGateways(cliCommand = 'composio'): Promise<GatewaysView> {
  const [composio, scalekit, nango, arcade] = await Promise.all([
    getComposioAuthStatus(cliCommand),
    getScalekitAuthStatus(),
    getNangoAuthStatus(),
    getArcadeAuthStatus(),
  ])
  return {
    gateways: [
      {
        provider: 'composio',
        supported: true,
        connected: composio.connected,
        ...(composio.mode ? { mode: composio.mode } : {}),
        ...(composio.userId ? { userId: composio.userId } : {}),
        email: composio.email,
        org: composio.org,
      },
      formatGatewayInfo('scalekit', scalekit),
      formatGatewayInfo('nango', nango),
      formatGatewayInfo('arcade', arcade),
    ],
  }
}

function assertGatewayToken(raw: unknown, label: string, minLen = 8): string {
  const value = typeof raw === 'string' ? raw.trim() : ''
  if (value.length < minLen || value.length > 500 || /\s/.test(value)) {
    throw new GatewayKeyError(`That doesn't look like a ${label}: paste the whole value with no spaces or line breaks.`)
  }
  return value
}

function assertOptionalIdentifier(raw: unknown, label: string): string {
  const value = typeof raw === 'string' ? raw.trim() : ''
  if (!value) return ''
  if (value.length > 160 || /\s/.test(value)) {
    throw new GatewayKeyError(`${label} must be a single token with no spaces.`)
  }
  return value
}

function assertGatewayUrl(raw: unknown, fallback: string, label: string, required = false): string {
  const s = typeof raw === 'string' ? raw.trim() : ''
  if (!s) {
    if (required) throw new GatewayKeyError(`${label} is required.`)
    return fallback
  }
  try {
    return normalizeGatewayUrl(s, fallback, label)
  } catch (err) {
    throw new GatewayKeyError(err instanceof Error ? err.message : String(err))
  }
}

/** Connects Composio from the Web UI by validating and saving its API key
 * (and optional user_id) into the workspace .env — no CLI or code edits needed. */
export async function connectComposioGateway(apiKey: unknown, userId?: unknown): Promise<void> {
  const value = assertGatewayToken(apiKey, 'Composio API key')
  const uid = assertOptionalIdentifier(userId, 'User ID')
  await verifyComposioApiKey(value)
  await setEnvVar(COMPOSIO_API_KEY_ENV, value)
  if (uid) {
    await setEnvVar(COMPOSIO_USER_ID_ENV, uid)
  } else if (process.env[COMPOSIO_USER_ID_ENV]) {
    await unsetEnvVar(COMPOSIO_USER_ID_ENV)
  }
}

/** Disconnects Composio: removes saved API key from .env and best-effort
 * logs out the local CLI if present. */
export async function disconnectComposioGateway(): Promise<void> {
  const hadKey = Boolean(process.env[COMPOSIO_API_KEY_ENV]?.trim())
  if (hadKey) await unsetEnvVar(COMPOSIO_API_KEY_ENV)
  if (process.env[COMPOSIO_USER_ID_ENV]?.trim()) await unsetEnvVar(COMPOSIO_USER_ID_ENV)
  try {
    await disconnectComposioAccount()
  } catch (err) {
    if (!hadKey) throw err
  }
}

/** Connects Scalekit from the Web UI by verifying client_credentials against
 * the Environment URL and saving credentials to workspace .env. */
export async function connectScalekitGateway(input: GatewayConnectInput): Promise<void> {
  const envUrl = assertGatewayUrl(input.envUrl ?? input.baseUrl, 'https://your-env.scalekit.dev', 'Scalekit Environment URL', true)
  const clientId = assertGatewayToken(input.clientId, 'Scalekit Client ID', 4)
  const clientSecret = assertGatewayToken(input.clientSecret, 'Scalekit Client Secret', 8)
  const identifier = assertOptionalIdentifier(input.identifier ?? input.userId, 'User Identifier')
  const normalizedUrl = await verifyScalekitCredentials(envUrl, clientId, clientSecret)
  await setEnvVar(SCALEKIT_ENV_URL_ENV, normalizedUrl)
  await setEnvVar(SCALEKIT_CLIENT_ID_ENV, clientId)
  await setEnvVar(SCALEKIT_CLIENT_SECRET_ENV, clientSecret)
  if (identifier) {
    await setEnvVar(SCALEKIT_IDENTIFIER_ENV, identifier)
  } else if (process.env[SCALEKIT_IDENTIFIER_ENV]) {
    await unsetEnvVar(SCALEKIT_IDENTIFIER_ENV)
  }
  clearScalekitTokenCache()
}

export async function disconnectScalekitGateway(): Promise<void> {
  for (const name of [SCALEKIT_ENV_URL_ENV, SCALEKIT_CLIENT_ID_ENV, SCALEKIT_CLIENT_SECRET_ENV, SCALEKIT_IDENTIFIER_ENV]) {
    if (process.env[name]?.trim()) await unsetEnvVar(name)
  }
  clearScalekitTokenCache()
}

/** Connects Nango from the Web UI by verifying the secret key via GET /connections
 * and saving NANGO_SECRET_KEY (and optional host / connection ID) to workspace .env. */
export async function connectNangoGateway(input: GatewayConnectInput): Promise<void> {
  const secretKey = assertGatewayToken(input.secretKey ?? input.apiKey, 'Nango Secret Key')
  const host = assertGatewayUrl(input.host, DEFAULT_NANGO_HOST, 'Nango Host URL', false)
  const connId = assertOptionalIdentifier(input.connectionId ?? input.userId, 'Connection ID')
  const normalizedHost = await verifyNangoCredentials(secretKey, host)
  await setEnvVar(NANGO_SECRET_KEY_ENV, secretKey)
  if (normalizedHost !== DEFAULT_NANGO_HOST) {
    await setEnvVar(NANGO_HOST_ENV, normalizedHost)
  } else if (process.env[NANGO_HOST_ENV]) {
    await unsetEnvVar(NANGO_HOST_ENV)
  }
  if (connId) {
    await setEnvVar(NANGO_CONNECTION_ID_ENV, connId)
  } else if (process.env[NANGO_CONNECTION_ID_ENV]) {
    await unsetEnvVar(NANGO_CONNECTION_ID_ENV)
  }
}

export async function disconnectNangoGateway(): Promise<void> {
  for (const name of [NANGO_SECRET_KEY_ENV, NANGO_HOST_ENV, NANGO_CONNECTION_ID_ENV]) {
    if (process.env[name]?.trim()) await unsetEnvVar(name)
  }
}

/** Connects Arcade from the Web UI by verifying ARCADE_API_KEY via GET /v1/tools?limit=1
 * and saving credentials to workspace .env. */
export async function connectArcadeGateway(input: GatewayConnectInput): Promise<void> {
  const apiKey = assertGatewayToken(input.apiKey, 'Arcade API key')
  const apiUrl = assertGatewayUrl(input.apiUrl, DEFAULT_ARCADE_API_URL, 'Arcade API URL', false)
  const userId = assertOptionalIdentifier(input.userId, 'User ID')
  const normalizedUrl = await verifyArcadeCredentials(apiKey, apiUrl)
  await setEnvVar(ARCADE_API_KEY_ENV, apiKey)
  if (normalizedUrl !== DEFAULT_ARCADE_API_URL) {
    await setEnvVar(ARCADE_API_URL_ENV, normalizedUrl)
  } else if (process.env[ARCADE_API_URL_ENV]) {
    await unsetEnvVar(ARCADE_API_URL_ENV)
  }
  if (userId) {
    await setEnvVar(ARCADE_USER_ID_ENV, userId)
  } else if (process.env[ARCADE_USER_ID_ENV]) {
    await unsetEnvVar(ARCADE_USER_ID_ENV)
  }
}

export async function disconnectArcadeGateway(): Promise<void> {
  for (const name of [ARCADE_API_KEY_ENV, ARCADE_API_URL_ENV, ARCADE_USER_ID_ENV]) {
    if (process.env[name]?.trim()) await unsetEnvVar(name)
  }
}

export async function connectGateway(provider: GatewayProviderId, input: GatewayConnectInput): Promise<void> {
  switch (provider) {
    case 'composio':
      return connectComposioGateway(input.apiKey, input.userId)
    case 'scalekit':
      return connectScalekitGateway(input)
    case 'nango':
      return connectNangoGateway(input)
    case 'arcade':
      return connectArcadeGateway(input)
  }
}

export async function disconnectGateway(provider: GatewayProviderId): Promise<void> {
  switch (provider) {
    case 'composio':
      return disconnectComposioGateway()
    case 'scalekit':
      return disconnectScalekitGateway()
    case 'nango':
      return disconnectNangoGateway()
    case 'arcade':
      return disconnectArcadeGateway()
  }
}

/** The env var a provider's key lives in, or undefined for an unknown
 * provider. */
export function modelKeyEnvVar(provider: string): string | undefined {
  return KNOWN_PROVIDERS.find((p) => p.provider === provider)?.envVar
}

/**
 * Saves a provider's API key from the console's Models page, through the
 * same secret store as the Environment tab (the project's .env by
 * default), and applies it to this process, so the next model call uses
 * it without a restart. Write-only: nothing here or in describeModelProviders
 * ever returns a key, only whether one is set.
 */
export async function setModelProviderKey(provider: string, key: unknown): Promise<void> {
  const envVar = modelKeyEnvVar(provider)
  if (!envVar) throw new ModelKeyError(`unknown provider '${provider}'`)
  const value = typeof key === 'string' ? key.trim() : ''
  // Keys are single tokens; whitespace inside one is a paste mistake.
  if (value.length < 8 || value.length > 500 || /\s/.test(value)) {
    throw new ModelKeyError('That doesn\'t look like an API key: paste the whole key, with no spaces or line breaks.')
  }
  await setEnvVar(envVar, value)
}

export async function clearModelProviderKey(provider: string): Promise<void> {
  const envVar = modelKeyEnvVar(provider)
  if (!envVar) throw new ModelKeyError(`unknown provider '${provider}'`)
  await unsetEnvVar(envVar)
}

export interface ProviderModelsView {
  provider: string
  /** Model ids to offer, newest first where the provider says when each
   * was released. Empty when they couldn't be listed (see `error`). */
  models: string[]
  /** Why the list is short or empty: no key saved (only common models,
   * if any, are listed), or the provider refused or timed out. Shown
   * under the dropdown. */
  error?: string
}

// The OpenAI-compatible providers' base URLs, the same ones their
// model-calls/*.ts use (OpenAI's own comes from the SDK, so
// OPENAI_BASE_URL applies to both). Anthropic has its own models API.
const OPENAI_COMPATIBLE_BASE_URLS: Partial<Record<ModelProviderInfo['provider'], string>> = {
  deepseek: 'https://api.deepseek.com',
  kimi: 'https://api.moonshot.ai/v1',
  glm: 'https://open.bigmodel.cn/api/paas/v4/',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/',
  xai: 'https://api.x.ai/v1',
  meta: 'https://api.meta.ai/v1',
}

// OpenAI and Gemini also list models a chat agent can't use.
const NON_CHAT_MODEL = /embed|tts|whisper|dall-e|davinci|babbage|moderation|transcribe|image|audio|realtime|search|aqa|imagen|veo|sora/i

const MODEL_LIST_TTL_MS = 10 * 60 * 1000
const modelListCache = new Map<string, { key: string; at: number; models: string[] }>()

export const MODELS_FILE_ENV = 'LOOPENGINE_MODELS_FILE'

/** models.yaml in the project root (where .env is), or the file
 * LOOPENGINE_MODELS_FILE names (absolute, or relative to the root). */
export function modelsFilePath(): string {
  return resolve(process.cwd(), process.env[MODELS_FILE_ENV]?.trim() || 'models.yaml')
}

/** The models.yaml LoopEngine ships: the models for agents, per
 * provider (the package root's, next to dist/ once built). */
let defaultModelsFile: string | null = fileURLToPath(new URL('../models.yaml', import.meta.url))

/** Points at another shipped list, or none (null): for tests. */
export function setDefaultModelsFile(path: string | null): void {
  defaultModelsFile = path
}

/**
 * The model lists the dropdowns offer: provider name to its models, in
 * order. The workspace's own models.yaml replaces the shipped one's list
 * for each provider it names.
 *
 *   anthropic:
 *     - claude-opus-5-5
 *     - claude-sonnet-5-5
 *
 * Read fresh on every call (it's a few lines), so an edit shows the next
 * time a dropdown loads. A missing file is no lists; a malformed one is
 * reported in `error` and ignored as a whole, so a typo can't hide one
 * provider's models while the rest still load.
 */
export function readModelsFile(): { models: Partial<Record<ModelProviderInfo['provider'], string[]>>; prices: ModelPrices; about?: ModelNotes; error?: string } {
  const shipped = defaultModelsFile ? parseModelsFile(defaultModelsFile, 'models.yaml (shipped)') : { models: {} }
  const path = modelsFilePath()
  const own = path === defaultModelsFile ? { models: {} } : parseModelsFile(path, process.env[MODELS_FILE_ENV]?.trim() || 'models.yaml')
  const error = [shipped.error, own.error].filter(Boolean).join(' ')
  const prices: ModelPrices = {}
  for (const from of [shipped.prices, own.prices]) {
    for (const [provider, models] of Object.entries(from ?? {})) prices[provider] = { ...prices[provider], ...models }
  }
  const about: ModelNotes = {}
  for (const from of [shipped.about, own.about]) {
    for (const [provider, notes] of Object.entries(from ?? {})) about[provider] = { ...about[provider], ...notes }
  }
  return { models: { ...shipped.models, ...own.models }, prices, ...(Object.keys(about).length ? { about } : {}), ...(error ? { error } : {}) }
}

/** provider -> model -> what it suits, from models.yaml's `about` section;
 * `false` for one that is never suggested. The workspace's file overrides
 * the shipped one model by model. */
export type ModelNotes = Record<string, Record<string, string | false>>

/** A model an agent can start on: its provider has a key saved. */
export interface ModelChoice {
  provider: string
  model: string
  /** What it suits; `false` when it's never suggested. */
  about?: string | false
  price?: ModelPrice
  cost?: 'low' | 'medium' | 'high'
}

/** How a model's price compares, mixing three parts input to one part
 * output, as an agent's calls roughly do. US dollars per million tokens. */
export function costLevel(price: ModelPrice): 'low' | 'medium' | 'high' {
  const mixed = (3 * price.input + price.output) / 4
  return mixed < 1 ? 'low' : mixed < 5 ? 'medium' : 'high'
}

/** The listed models of every provider with a key saved, in the file's order. */
export function modelChoices(): ModelChoice[] {
  const { models, prices, about } = readModelsFile()
  return KNOWN_PROVIDERS.filter((p) => process.env[p.envVar]).flatMap(({ provider }) =>
    (models[provider] ?? []).map((model) => {
      const price = prices[provider]?.[model]
      const note = about?.[provider]?.[model]
      return { provider, model, ...(note !== undefined ? { about: note } : {}), ...(price ? { price, cost: costLevel(price) } : {}) }
    }),
  )
}

/** A model's price, in US dollars per million tokens. */
export interface ModelPrice {
  input: number
  output: number
  /** Input read from the provider's prompt cache, where it's cheaper. */
  cachedInput?: number
}

/** provider -> model -> price, from models.yaml's `prices` section:
 *
 *   prices:
 *     openai:
 *       gpt-6.2-sol: { input: 5, output: 40, cached_input: 0.5 }
 *
 * The workspace's file overrides the shipped one model by model. */
export type ModelPrices = Record<string, Record<string, ModelPrice>>

/** The price of a provider's model, or undefined when none is listed. */
export function modelPrice(provider: string | undefined, model: string | undefined): ModelPrice | undefined {
  if (!provider || !model) return undefined
  return readModelsFile().prices[provider]?.[model]
}

/** What a call cost in US dollars, or undefined without a price.
 * `inputTokens` is total input tokens; `cachedInputTokens` (the subset
 * read from the provider's prompt cache) is priced at `cached_input`
 * when the model lists one. */
export function callCost(
  provider: string | undefined,
  model: string | undefined,
  inputTokens: number,
  outputTokens: number,
  cachedInputTokens = 0,
): number | undefined {
  const price = modelPrice(provider, model)
  if (!price) return undefined
  const totalIn = Math.max(0, inputTokens)
  const cached = Math.max(0, Math.min(Number.isFinite(cachedInputTokens) ? cachedInputTokens : 0, totalIn))
  const uncached = totalIn - cached
  const cachedRate = price.cachedInput ?? price.input
  return (uncached * price.input + cached * cachedRate + Math.max(0, outputTokens) * price.output) / 1_000_000
}

/** Cost of a recorded usage row in US dollars. When a row carries cached
 * input tokens, recomputes from models.yaml with the cached rate so
 * callers whose pre-pricing only passed (inputTokens, outputTokens) still
 * reflect the prompt-cache discount. */
export function usageRowCost(u: {
  provider?: string
  model?: string
  inputTokens: number
  outputTokens: number
  cachedInputTokens?: number
  costUsd?: number
}): number | undefined {
  if (u.costUsd != null && u.cachedInputTokens && u.cachedInputTokens > 0) {
    const priced = callCost(u.provider, u.model, u.inputTokens, u.outputTokens, u.cachedInputTokens)
    if (priced !== undefined) return priced
  }
  return u.costUsd
}

function parsePrices(value: unknown, name: string): { prices: ModelPrices; error?: string } {
  if (value == null) return { prices: {} }
  const bad = { prices: {}, error: `${name}: 'prices' should map each provider to its models, each { input, output } in US dollars per million tokens.` }
  if (typeof value !== 'object' || Array.isArray(value)) return bad
  const prices: ModelPrices = {}
  for (const [provider, models] of Object.entries(value as Record<string, unknown>)) {
    if (models == null) continue
    if (typeof models !== 'object' || Array.isArray(models)) return bad
    for (const [model, p] of Object.entries(models as Record<string, unknown>)) {
      const r = p as Record<string, unknown> | null
      const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0
      if (!r || typeof r !== 'object' || !num(r.input) || !num(r.output) || (r.cached_input !== undefined && !num(r.cached_input))) return bad
      ;(prices[provider] ??= {})[model] = { input: r.input as number, output: r.output as number, ...(r.cached_input !== undefined ? { cachedInput: r.cached_input as number } : {}) }
    }
  }
  return { prices }
}

function parseAbout(value: unknown, name: string): { about: ModelNotes; error?: string } {
  if (value == null) return { about: {} }
  const bad = { about: {}, error: `${name}: 'about' should map each provider to its models, each a few words on what it suits (or false to never suggest it).` }
  if (typeof value !== 'object' || Array.isArray(value)) return bad
  const about: ModelNotes = {}
  for (const [provider, notes] of Object.entries(value as Record<string, unknown>)) {
    if (notes == null) continue
    if (typeof notes !== 'object' || Array.isArray(notes)) return bad
    for (const [model, note] of Object.entries(notes as Record<string, unknown>)) {
      if (note !== false && (typeof note !== 'string' || !note.trim())) return bad
      ;(about[provider] ??= {})[model] = note === false ? false : (note as string).trim().slice(0, 200)
    }
  }
  return { about }
}

function parseModelsFile(path: string, name: string): { models: Partial<Record<ModelProviderInfo['provider'], string[]>>; prices?: ModelPrices; about?: ModelNotes; error?: string } {
  if (!existsSync(path)) return { models: {} }
  let data: unknown
  try {
    data = parseYaml(readFileSync(path, 'utf8'))
  } catch (err) {
    return { models: {}, error: `${name} isn't valid YAML: ${err instanceof Error ? err.message : String(err)}` }
  }
  if (data == null) return { models: {} }
  if (typeof data !== 'object' || Array.isArray(data)) return { models: {}, error: `${name} should map each provider to a list of models.` }

  const { prices: priceSection, about: aboutSection, ...lists } = data as Record<string, unknown>
  const parsedPrices = parsePrices(priceSection, name)
  if (parsedPrices.error) return { models: {}, error: parsedPrices.error }
  const parsedAbout = parseAbout(aboutSection, name)
  if (parsedAbout.error) return { models: {}, error: parsedAbout.error }
  const models: Partial<Record<ModelProviderInfo['provider'], string[]>> = {}
  for (const [provider, list] of Object.entries(lists)) {
    if (!modelKeyEnvVar(provider)) {
      return { models: {}, error: `${name}: unknown provider '${provider}'. Use one of ${KNOWN_PROVIDERS.map((p) => p.provider).join(', ')}.` }
    }
    // An empty key ("openai:") means no list, same as leaving it out.
    if (list == null) continue
    if (!Array.isArray(list) || list.some((m) => typeof m !== 'string' || !m.trim())) {
      return { models: {}, error: `${name}: '${provider}' should be a list of model names.` }
    }
    models[provider as ModelProviderInfo['provider']] = [...new Set(list.map((m: string) => m.trim()))]
  }
  return { models, prices: parsedPrices.prices, about: parsedAbout.about }
}

/**
 * The models a provider offers, for the model dropdown in the New agent
 * and Model forms. A provider listed in models.yaml, the workspace's or
 * the shipped one (readModelsFile), offers exactly that list, with no key
 * needed. Otherwise this asks the
 * provider itself with the saved key (cached for ten minutes per key),
 * so new models show up without a release. Never throws for a provider
 * problem: the view carries an `error` instead, and the form lets the
 * model name be typed. Throws ModelKeyError for an unknown provider.
 */
export async function listProviderModels(provider: string, options: { fetch?: typeof fetch } = {}): Promise<ProviderModelsView> {
  const envVar = modelKeyEnvVar(provider)
  if (!envVar) throw new ModelKeyError(`unknown provider '${provider}'`)

  const file = readModelsFile()
  const fromFile = file.models[provider as ModelProviderInfo['provider']]
  if (fromFile) return { provider, models: fromFile, ...(file.error ? { error: file.error } : {}) }
  const view = await listProviderModelsLive(provider, envVar, options)
  return file.error ? { ...view, error: view.error ? `${file.error} ${view.error}` : file.error } : view
}

async function listProviderModelsLive(provider: string, envVar: string, options: { fetch?: typeof fetch }): Promise<ProviderModelsView> {
  const key = process.env[envVar]
  if (!key) {
    return { provider, models: [], error: `No ${envVar} saved. Save it on the Models page to list ${provider}'s models, or choose Other.` }
  }

  const cached = modelListCache.get(provider)
  if (cached && cached.key === key && Date.now() - cached.at < MODEL_LIST_TTL_MS) return { provider, models: cached.models }

  const clientOptions = { apiKey: key, timeout: 10_000, maxRetries: 0, ...(options.fetch ? { fetch: options.fetch } : {}) }
  try {
    const listed: Array<{ id: string; created: number }> = []
    if (provider === 'anthropic') {
      // Already newest first.
      for await (const model of new Anthropic(clientOptions).models.list({ limit: 1000 })) {
        listed.push({ id: model.id, created: 0 })
      }
    } else {
      const client = new OpenAI({ ...clientOptions, baseURL: OPENAI_COMPATIBLE_BASE_URLS[provider as ModelProviderInfo['provider']] })
      for await (const model of client.models.list()) {
        // Gemini's ids come back as "models/gemini-...", but its chat
        // endpoint takes the bare name.
        listed.push({ id: model.id.replace(/^models\//, ''), created: model.created ?? 0 })
      }
    }
    const models = listed
      .filter((model) => (provider === 'openai' || provider === 'gemini' ? !NON_CHAT_MODEL.test(model.id) : true))
      .sort((a, b) => b.created - a.created)
      .map((model) => model.id)
      .filter((id, index, ids) => ids.indexOf(id) === index)
    modelListCache.set(provider, { key, at: Date.now(), models })
    return { provider, models }
  } catch (err) {
    return { provider, models: [], error: `Couldn't list ${provider}'s models: ${err instanceof Error ? err.message : String(err)}` }
  }
}

export class TimeZoneError extends Error {}

export interface TimeZoneView {
  /** The one in use. */
  timeZone: string
  /** Whether it was chosen (LOOPENGINE_TIME_ZONE), not the server's. */
  chosen: boolean
  server: string
  zones: string[]
}

export function describeTimeZone(): TimeZoneView {
  const timeZone = workspaceTimeZone()
  const configured = process.env[TIME_ZONE_ENV]?.trim()
  return { timeZone, chosen: Boolean(configured && isValidTimeZone(configured)), server: serverTimeZone(), zones: listTimeZones() }
}

/**
 * The console's Settings → Time zone: saved like a model key (the
 * project's .env by default) and applied to this process at once. New
 * schedules and template start times use it from then on; with
 * `moveSchedules`, existing daily and weekly schedules move to it too,
 * keeping their time of day. An empty value goes back to the server's.
 */
export async function setWorkspaceTimeZone(value: unknown, options: { moveSchedules?: boolean } = {}): Promise<{ timeZone: string; moved: number }> {
  const requested = typeof value === 'string' ? value.trim() : ''
  if (requested && !isValidTimeZone(requested)) throw new TimeZoneError(`"${requested}" isn't a time zone this server knows, such as America/New_York or Europe/London`)
  const before = workspaceTimeZone()
  // Saved by its canonical name ("america/new_york" → "America/New_York").
  if (requested) await setEnvVar(TIME_ZONE_ENV, new Intl.DateTimeFormat('en-US', { timeZone: requested }).resolvedOptions().timeZone)
  else await unsetEnvVar(TIME_ZONE_ENV)
  const timeZone = workspaceTimeZone()
  const moved = options.moveSchedules && timeZone !== before ? await moveScheduledTasksToTimeZone(before, timeZone) : 0
  return { timeZone, moved }
}

/** Settings → Publishing: whether a workflow's changes must go through
 * Review and publish. Off (the default), the editor and Self-Improve
 * also offer Save and publish in one click; on,
 * every change to what a run does is saved as a draft and published only
 * after its review. Saved like the time zone (the project's .env). */
export const REQUIRE_REVIEW_ENV = 'LOOPENGINE_REQUIRE_REVIEW'

export function requireReview(): boolean {
  return /^(1|true|yes|on)$/i.test(process.env[REQUIRE_REVIEW_ENV]?.trim() ?? '')
}

export async function setRequireReview(on: boolean): Promise<boolean> {
  if (on) await setEnvVar(REQUIRE_REVIEW_ENV, '1')
  else await unsetEnvVar(REQUIRE_REVIEW_ENV)
  return requireReview()
}

/** Turns Safe Mode (core/safe-mode.ts) on or off for the workspace, in the
 * project's .env like the other settings here. It applies from the next
 * tool call on: a run already going picks it up on its next turn. */
export async function setSafeMode(on: boolean): Promise<boolean> {
  if (on) await setEnvVar(SAFE_MODE_ENV, '1')
  else await unsetEnvVar(SAFE_MODE_ENV)
  return safeMode()
}
