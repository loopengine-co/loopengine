// Backs Context Builder on the Context page (core/system-agents/context-builder.ts):
// its one conversation per workspace, kept in <scheduler dir>/context/builder.json
// (what the admin sees, and the model's transcript), and its tools over
// this workspace.
//
// Its tools read (sources, agents, the APIs agents' HTTP tools call,
// recent notes), test a URL once, and save drafts. Two limits keep it
// safe with what it fetches:
// - it never fetches this machine or a private network address;
// - it uses a saved key (auth.keyFrom) only where an HTTP tool already
//   sends that key: METRICS_TOKEN to loopengine.co, never anywhere else.
// The key itself is never in what it reads. A draft runs only once an
// admin approves it.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { schedulerDir } from '../core/audit-store.js'
import type { AgentConfig } from '../core/agent-config.js'
import type { Message, ModelCall } from '../core/run-agent.js'
import { KeyedMutex } from '../core/session-store.js'
import { checkKind, readNotes, searchNotes } from '../core/context-store.js'
import { checkKeyFrom, checkSource, checkSourceTarget, createSource, deleteSource, fetchSource, getSource, noteText, pickableFields, readSources, valueAt, type SourceAuth } from '../core/context-sources.js'
import { BUILDER_NAME, BUILDER_OPENING, runBuilderTurn, type BuilderTools, type KeyRequest } from '../core/system-agents/context-builder.js'
import { checkKeyName, checkSites, keyAllowsHost, readKeyInfo } from '../core/workspace-keys.js'
import { compactData, type Digester } from '../core/context-digest.js'
import { listEditableHttpToolNames, readHttpToolSpec } from './http-tool-admin.js'

export class BuilderError extends Error {}

/** On unless LOOPENGINE_CONTEXT_BUILDER=off. */
export function builderEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.LOOPENGINE_CONTEXT_BUILDER ?? '').trim().toLowerCase() !== 'off'
}

export interface BuilderAgent {
  name: string
  displayName?: string
  config: Pick<AgentConfig, 'systemPrompt' | 'context'>
}

export interface BuilderDeps {
  /** The workspace's model; undefined until an agent names one with its key set. */
  modelCall?: ModelCall
  agents: () => BuilderAgent[]
  /** Whether it may fetch a host; default: any but this machine or a
   * private network (isPrivateHost). Tests allow their local server. */
  allowHost?: (host: string) => boolean
  /** Writes a digest's sample for a proposal; without it, a digest draft has none. */
  digest?: Digester
}

export interface BuilderLine {
  role: 'user' | 'assistant'
  text: string
  /** Drafts it proposed in this reply. */
  proposed?: string[]
  /** Keys it asked for in this reply (Add key cards). */
  keyRequests?: KeyRequest[]
}

interface BuilderState {
  startedAt: string
  updatedAt: string
  display: BuilderLine[]
  transcript: Message[]
}

// The model sees at most this many messages, cut at a message from the admin.
const MAX_TRANSCRIPT = 60
const MAX_DISPLAY = 200
const MAX_DRAFTS = 12

function stateFile(): string {
  return path.join(schedulerDir(), 'context', 'builder.json')
}

function fresh(): BuilderState {
  const now = new Date().toISOString()
  return { startedAt: now, updatedAt: now, display: [{ role: 'assistant', text: BUILDER_OPENING }], transcript: [] }
}

function load(): BuilderState {
  const file = stateFile()
  if (!existsSync(file)) return fresh()
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as BuilderState
  } catch {
    return fresh()
  }
}

function save(state: BuilderState): void {
  const file = stateFile()
  mkdirSync(path.dirname(file), { recursive: true })
  state.updatedAt = new Date().toISOString()
  writeFileSync(`${file}.tmp`, JSON.stringify(state, null, 2))
  renameSync(`${file}.tmp`, file)
}

/** The conversation as the admin sees it. */
export function readBuilder(): { startedAt: string; display: BuilderLine[] } {
  const { startedAt, display } = load()
  return { startedAt, display }
}

/** Starts over; the drafts it proposed stay. */
export function resetBuilder(): { startedAt: string; display: BuilderLine[] } {
  const state = fresh()
  save(state)
  return { startedAt: state.startedAt, display: state.display }
}

/** The transcript cut to its last MAX_TRANSCRIPT messages, starting at a
 * message the admin wrote (never at a tool result without its call). */
export function trimTranscript(transcript: Message[], max = MAX_TRANSCRIPT): Message[] {
  if (transcript.length <= max) return transcript
  let start = transcript.length - max
  while (start < transcript.length && !(transcript[start]!.role === 'user' && typeof transcript[start]!.content === 'string')) start++
  return transcript.slice(start)
}

const locks = new KeyedMutex()

/** The admin's message, and its reply. */
export async function answerBuilder(text: unknown, deps: BuilderDeps): Promise<{ startedAt: string; display: BuilderLine[] }> {
  if (typeof text !== 'string' || !text.trim()) throw new BuilderError('Write a message first')
  if (text.length > 4000) throw new BuilderError('That message is too long; keep it under 4,000 characters')
  if (!deps.modelCall) throw new BuilderError('No model is ready: set one on an agent (Overview → Model) and add its key under Models.')
  const modelCall = deps.modelCall
  return locks.run('builder', async () => {
    const state = load()
    const result = await runBuilderTurn(modelCall, state.transcript, text.trim(), builderToolsFor(deps))
    state.display.push({ role: 'user', text: text.trim() }, { role: 'assistant', text: result.reply, ...(result.proposed.length ? { proposed: result.proposed } : {}), ...(result.keyRequests.length ? { keyRequests: result.keyRequests } : {}) })
    state.display = state.display.slice(-MAX_DISPLAY)
    state.transcript = trimTranscript([...state.transcript, ...result.newMessages])
    save(state)
    return { startedAt: state.startedAt, display: state.display }
  })
}

// ---- What it may fetch ---------------------------------------------------

/** This machine, a private network, or a name only a private network resolves. */
export function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h === '0.0.0.0' || h === '::' || h === '::1') return true
  if (/^(127|10)\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true
  if (/^(fc|fd|fe80)/.test(h) && h.includes(':')) return true
  // A bare name (no dot) only resolves inside a network.
  return !h.includes('.') && !h.includes(':')
}

function hostOf(url: string): string | undefined {
  try {
    return new URL(url.replace(/\{\{[A-Z0-9_]+\}\}/g, 'x').replace(/\{[A-Za-z_]+\}/g, 'x')).hostname.toLowerCase()
  } catch {
    return undefined
  }
}

const VAR = /\{\{([A-Z][A-Z0-9_]*)\}\}/g

function varsIn(text: string): string[] {
  return [...text.matchAll(VAR)].map((m) => m[1]!)
}

// A header's value as the builder reads it: {{SETTING}} references kept,
// any long literal hidden (it could be a key typed in by hand).
function shownHeader(value: string): string {
  return value
    .split(/(\{\{[A-Z][A-Z0-9_]*\}\})/)
    .map((part) => (/^\{\{/.test(part) || part.length <= 24 ? part : '(hidden)'))
    .join('')
}

export interface ConnectedApi {
  agent: string
  tool: string
  description: string
  method: string
  url: string
  headers: { key: string; value: string }[]
  keys: { setting: string; set: boolean }[]
}

/** Every agent's HTTP tools (those made on the Tools tab). */
export function connectedApis(agents: string[]): ConnectedApi[] {
  return agents.flatMap((agent) => {
    let names: string[] = []
    try {
      names = listEditableHttpToolNames(agent)
    } catch {
      return []
    }
    return names.flatMap((tool) => {
      const spec = readHttpToolSpec(agent, tool)
      if (!spec) return []
      const settings = [...new Set([...varsIn(spec.url), ...spec.headers.flatMap((h) => varsIn(h.value))])]
      return [{
        agent,
        tool: spec.name,
        description: spec.description.slice(0, 200),
        method: spec.method,
        url: spec.url,
        headers: spec.headers.map((h) => ({ key: h.key, value: shownHeader(h.value) })),
        keys: settings.map((setting) => ({ setting, set: Boolean(process.env[setting]) })),
      }]
    })
  })
}

/** Setting -> the hosts HTTP tools already send it to. */
export function keyHosts(apis: ConnectedApi[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  for (const api of apis) {
    const host = hostOf(api.url)
    if (!host) continue
    for (const k of api.keys) {
      if (!out.has(k.setting)) out.set(k.setting, new Set())
      out.get(k.setting)!.add(host)
    }
  }
  return out
}

/** The auth it may use for `url`: a keyFrom only where an HTTP tool
 * already sends that setting. */
function checkBuilderTarget(url: unknown, auth: unknown, hosts: Map<string, Set<string>>, allowHost: (host: string) => boolean): { url: string; auth: SourceAuth } {
  const target = checkSourceTarget(url, auth ?? { type: 'none' })
  const host = hostOf(target.url)
  if (!host || !allowHost(host)) throw new BuilderError("Context Builder can't fetch this machine or a private network address; the admin can add that source by hand")
  const from = target.auth.keyFrom
  if (from) {
    checkKeyFrom(from)
    // A key's sites (the Keys page) are the rule; a key saved before them
    // may go where an HTTP tool already sends it.
    const allowed = keyAllowsHost(from, host)
    if (allowed === false) throw new BuilderError(`${from} may only be sent to its sites on the Keys page, not ${host}. Use another key, or ask_for_key for one for ${host}.`)
    if (allowed === undefined && !hosts.get(from)?.has(host)) throw new BuilderError(`${from} has no sites set and isn't sent to ${host} by any HTTP tool here, so it can't be used there. Call ask_for_key for a key for ${host}.`)
  }
  return target
}

// ---- Its tools -----------------------------------------------------------

// What the last test of each URL answered, for a draft's preview and to
// check its fields exist. Kept a while, in memory only.
const tested = new Map<string, { json: unknown; day: string; at: number }>()
const TESTED_MS = 30 * 60_000

function scopeOf(context: AgentConfig['context']): string {
  if (context === false) return 'none (context is off for it)'
  if (!context) return 'reads and writes every kind'
  const read = context.read ? `reads ${context.read.join(', ') || 'nothing'}` : 'reads every kind'
  const write = context.write ? `writes ${context.write.join(', ') || 'nothing'}` : 'writes every kind'
  return `${read}; ${write}`
}

export function builderToolsFor(deps: BuilderDeps): BuilderTools {
  const apis = () => connectedApis(deps.agents().map((a) => a.name))
  const allowHost = deps.allowHost ?? ((host: string) => !isPrivateHost(host))
  return {
    async list_sources() {
      const sources = readSources()
      if (!sources.length) return 'No sources yet.'
      return sources.map((s) => ({
        id: s.id,
        name: s.name,
        url: s.url,
        auth: { type: s.auth.type, ...(s.auth.name ? { name: s.auth.name } : {}), ...(s.auth.keyFrom ? { keyFrom: s.auth.keyFrom } : {}) },
        fields: s.fields,
        noteKind: s.noteKind,
        every: s.every,
        ...(s.at ? { at: s.at } : {}),
        status: s.draft ? `draft (proposed by ${s.draft.by}, waiting for approval)` : s.enabled ? 'on' : 'off',
        ...(s.lastRun ? { lastRun: s.lastRun.ok ? `ok: ${s.lastRun.text ?? ''}` : `failed: ${s.lastRun.error ?? ''}` } : {}),
      }))
    },
    async list_agents() {
      return deps.agents().map((a) => ({
        name: a.name,
        ...(a.displayName ? { displayName: a.displayName } : {}),
        does: String(a.config.systemPrompt ?? '').replace(/\s+/g, ' ').slice(0, 400),
        context: scopeOf(a.config.context),
      }))
    },
    async list_connected_apis() {
      const list = apis()
      const savedKeys = readKeyInfo().map((k) => ({ name: k.name, sites: k.sites, set: Boolean(process.env[k.name]) }))
      return { httpTools: list.length ? list : 'No agent here has HTTP tools.', savedKeys }
    },
    async ask_for_key(input) {
      const name = checkKeyName(input.name)
      const sites = checkSites(input.sites)
      const why = String(input.why ?? '').trim().slice(0, 300)
      if (!why) throw new BuilderError('why is required: what the key unlocks')
      const how = String(input.howToGet ?? '').trim().slice(0, 400)
      const request: KeyRequest = { name, sites, why, ...(how ? { howToGet: how } : {}) }
      return { request }
    },
    async recent_notes() {
      const counts: Record<string, number> = {}
      for (const n of readNotes()) counts[n.kind] = (counts[n.kind] ?? 0) + 1
      const newest = searchNotes({ limit: 25 }).map((n) => ({ date: n.date, kind: n.kind, by: n.source, text: n.text.slice(0, 300) }))
      return { kinds: counts, newest }
    },
    async test_source(input) {
      const target = checkBuilderTarget(input.url, input.auth, keyHosts(apis()), allowHost)
      const key = target.auth.keyFrom ? process.env[target.auth.keyFrom] || undefined : undefined
      if (target.auth.type !== 'none' && !key) return 'This needs a key the workspace has no setting for, so it can only be tested by the admin. You can still propose it; they add the key with Edit.'
      const result = await fetchSource(target, key)
      if (result.json !== undefined) tested.set(target.url, { json: result.json, day: result.day, at: Date.now() })
      return {
        ok: !result.error,
        status: result.status,
        day: result.day,
        ...(result.error ? { error: result.error } : {}),
        fields: result.json === undefined ? [] : pickableFields(result.json, 80),
        ...(result.json === undefined ? {} : { start: compactData(result.json, 1500) }),
      }
    },
    async propose_source(input) {
      const target = checkBuilderTarget(input.url, input.auth, keyHosts(apis()), allowHost)
      const all = readSources()
      if (all.some((s) => s.url === target.url)) throw new BuilderError('A source (or draft) with this URL already exists')
      if (all.filter((s) => s.draft).length >= MAX_DRAFTS) throw new BuilderError(`There are already ${MAX_DRAFTS} drafts waiting; let the admin review them first`)
      const reason = String(input.reason ?? '').trim()
      if (!reason) throw new BuilderError('reason is required: who reads it and what for')
      checkKind(input.noteKind)
      const digest = input.mode === 'digest'
      const fields = digest ? [] : Array.isArray(input.fields) ? (input.fields as { path?: unknown; label?: unknown }[]) : []
      const seen = tested.get(target.url)
      const fresh = seen && Date.now() - seen.at < TESTED_MS ? seen.json : undefined
      if (fresh !== undefined && !digest) {
        const missing = fields.filter((f) => valueAt(fresh, String(f?.path ?? '')) === undefined).map((f) => String(f?.path ?? ''))
        if (missing.length) throw new BuilderError(`Not in the answer: ${missing.join(', ')}. Use paths test_source listed.`)
      }
      const name = String(input.name ?? '')
      const draftFields = fields.map((f) => ({ path: String(f?.path ?? ''), label: String(f?.label ?? '') }))
      const lookFor = digest ? String(input.lookFor ?? '') : undefined
      const base = { name, url: target.url, auth: target.auth, noteKind: input.noteKind as string, about: input.about as string[] | undefined, every: input.every as never, at: input.at as string | undefined }
      const sourceInput = digest ? { ...base, mode: 'digest' as const, lookFor } : { ...base, fields: draftFields }
      // Checked before the sample is written, so a bad draft costs no model call.
      checkSource(sourceInput)
      let preview: string | undefined
      if (fresh !== undefined) {
        if (!digest) preview = noteText({ name: name.trim(), fields: draftFields }, fresh)
        else if (deps.digest) {
          try {
            preview = await deps.digest({ source: { id: 'preview', name: name.trim(), lookFor }, json: fresh, day: seen!.day })
          } catch {
            preview = undefined
          }
        }
      }
      const source = createSource(sourceInput, new Date(), { by: BUILDER_NAME, reason, ...(preview ? { preview } : {}) })
      return { id: source.id, status: 'draft, waiting for the admin', preview: source.draft?.preview ?? 'none: not tested' }
    },
    async withdraw_proposal(input) {
      const s = getSource(String(input.id ?? ''))
      if (!s || !s.draft || s.draft.by !== BUILDER_NAME) throw new BuilderError('Only your own drafts that are still waiting can be withdrawn')
      deleteSource(s.id)
      return 'withdrawn'
    },
  }
}
