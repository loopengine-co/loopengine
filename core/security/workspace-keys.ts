// Workspace keys: the API keys and tokens a workspace's sources and tools
// use (GITHUB_TRAFFIC_TOKEN, METRICS_TOKEN…), each tied to the sites it
// may be sent to. A key's value is a workspace setting (the secret store,
// core/secret-store.ts, via web/env-admin.ts's setEnvVar): written, never
// read back out. What's kept here is about it — the sites, a note, when it
// changed — in <scheduler dir>/keys.json.
//
// The sites are a rule, not a hint: a context source or a records source
// that borrows a key (auth.keyFrom) fetches only from a site the key
// allows (keyAllowsHost), and Context Builder tests with a key only
// there. A site is a host ("api.github.com") or every host under one
// ("*.example.com"). A key saved before this, with no sites, keeps
// working as it did until someone sets them.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { schedulerDir } from '../audit-store.js'
import { ContextError } from '../context/lists.js'

export interface WorkspaceKeyInfo {
  name: string
  /** Hosts it may be sent to; "*.example.com" covers its subdomains. */
  sites: string[]
  note?: string
  createdAt: string
  updatedAt: string
}

const NAME = /^[A-Z][A-Z0-9_]{1,63}$/
// Never a workspace key: LoopEngine's own settings, model providers' keys
// (the Models page has those), and a source's own key.
const NOT_A_KEY = /^(LOOPENGINE_|CONTEXT_SOURCE_)|^(ANTHROPIC|OPENAI|GEMINI|GOOGLE|XAI|DEEPSEEK|KIMI|MOONSHOT|GLM|ZHIPU|META|LLAMA|OPENROUTER)_API_KEY$/
const MAX_KEYS = 100

function keysFile(): string {
  return path.join(schedulerDir(), 'keys.json')
}

export function readKeyInfo(): WorkspaceKeyInfo[] {
  const file = keysFile()
  if (!existsSync(file)) return []
  try {
    const list = JSON.parse(readFileSync(file, 'utf8')) as unknown
    return Array.isArray(list) ? (list as WorkspaceKeyInfo[]) : []
  } catch {
    return []
  }
}

function writeKeyInfo(list: WorkspaceKeyInfo[]): void {
  const file = keysFile()
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, JSON.stringify(list, null, 2))
  renameSync(`${file}.tmp`, file)
}

export function getKeyInfo(name: string): WorkspaceKeyInfo | undefined {
  return readKeyInfo().find((k) => k.name === name)
}

/** A name a workspace key may have, or a ContextError. */
export function checkKeyName(value: unknown): string {
  const name = String(value ?? '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  if (!NAME.test(name)) throw new ContextError('a key name is capital letters, digits and _, like GITHUB_TOKEN')
  if (NOT_A_KEY.test(name)) throw new ContextError(`${name} can't be a workspace key${/_API_KEY$/.test(name) ? ' (model keys are on the Models page)' : ''}`)
  return name
}

/** Hosts from what a person typed: "api.github.com, https://loopengine.co/api" → hosts. */
export function checkSites(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : String(value ?? '').split(/[\s,]+/)
  const sites = raw
    .map((s) => String(s).trim().toLowerCase())
    .filter(Boolean)
    .map((s) => {
      const wildcard = s.startsWith('*.')
      let host = wildcard ? s.slice(2) : s
      if (/^[a-z]+:\/\//.test(host)) {
        try {
          host = new URL(host).hostname
        } catch {
          throw new ContextError(`"${s}" isn't a site`)
        }
      }
      host = host.replace(/\/.*$/, '').replace(/:\d+$/, '')
      if (!/^[a-z0-9.-]+$/.test(host) || !host.includes('.') || host.startsWith('.') || host.endsWith('.')) throw new ContextError(`"${s}" isn't a site, like api.github.com`)
      return wildcard ? `*.${host}` : host
    })
  if (!sites.length) throw new ContextError('say which sites the key may be sent to, like api.github.com')
  if (sites.length > 10) throw new ContextError('a key may name up to 10 sites')
  return [...new Set(sites)]
}

/** Records (or changes) what's known about a key. */
export function saveKeyInfo(name: string, input: { sites?: unknown; note?: unknown }, now = new Date()): WorkspaceKeyInfo {
  const key = checkKeyName(name)
  const list = readKeyInfo()
  const old = list.find((k) => k.name === key)
  if (!old && list.length >= MAX_KEYS) throw new ContextError(`a workspace can have up to ${MAX_KEYS} keys`)
  const note = input.note === undefined ? old?.note : typeof input.note === 'string' && input.note.trim() ? input.note.trim().slice(0, 300) : undefined
  const info: WorkspaceKeyInfo = {
    name: key,
    sites: input.sites === undefined && old ? old.sites : checkSites(input.sites),
    ...(note ? { note } : {}),
    createdAt: old?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString(),
  }
  writeKeyInfo([...list.filter((k) => k.name !== key), info].sort((a, b) => a.name.localeCompare(b.name)))
  return info
}

export function deleteKeyInfo(name: string): boolean {
  const list = readKeyInfo()
  const kept = list.filter((k) => k.name !== name)
  if (kept.length === list.length) return false
  writeKeyInfo(kept)
  return true
}

export function siteMatches(site: string, host: string): boolean {
  const h = host.toLowerCase()
  return site.startsWith('*.') ? h === site.slice(2) || h.endsWith(`.${site.slice(2)}`) : h === site
}

/** Whether a key may go to `host`: true or false by its sites, undefined
 * when it has none set (a key from before sites, which keeps working). */
export function keyAllowsHost(name: string, host: string): boolean | undefined {
  const info = getKeyInfo(name)
  if (!info?.sites.length) return undefined
  return info.sites.some((s) => siteMatches(s, host))
}

/** Throws when a key is set to go only elsewhere. */
export function assertKeyAllowed(name: string, url: string): void {
  let host: string
  try {
    host = new URL(url).hostname
  } catch {
    return
  }
  if (keyAllowsHost(name, host) === false) throw new ContextError(`the key ${name} may only be sent to ${getKeyInfo(name)!.sites.join(', ')}, not ${host}. Update its allowed sites in the source's Key settings if this is right.`)
}

const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308])
const MAX_REDIRECTS = 5

/** Fetches `url`, following up to 5 redirects while refusing non-HTTP or
 * cloud-metadata redirects and refusing to forward a key across hosts
 * (unless `keyFrom` explicitly allows the destination) or downgrade HTTPS
 * to HTTP while sending a key. */
export async function fetchWithSafeRedirects(
  url: URL,
  headers: Record<string, string>,
  options: { timeoutMs: number; hasKey?: boolean; keyFrom?: string },
): Promise<Response> {
  let current = new URL(url)
  const deadline = Date.now() + options.timeoutMs
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const remaining = Math.max(1, deadline - Date.now())
    const res = await fetch(current, { headers, signal: AbortSignal.timeout(remaining), redirect: 'manual' })
    if (!REDIRECT_STATUS.has(res.status)) return res
    const location = res.headers.get('location')
    if (!location) return res
    await res.body?.cancel()
    if (hop === MAX_REDIRECTS) throw new ContextError('too many redirects')
    let next: URL
    try {
      next = new URL(location, current)
    } catch {
      throw new ContextError('invalid redirect address')
    }
    if (next.protocol !== 'https:' && next.protocol !== 'http:') throw new ContextError("that redirect address can't be fetched")
    if (/^169\.254\./.test(next.hostname) || next.hostname === 'metadata.google.internal') throw new ContextError("that redirect address can't be fetched")
    if (options.hasKey) {
      if (current.protocol === 'https:' && next.protocol !== 'https:') throw new ContextError('refused redirect from https to http while sending a key')
      if (next.host !== current.host && (!options.keyFrom || keyAllowsHost(options.keyFrom, next.hostname) !== true)) {
        throw new ContextError(`refused redirect to ${next.hostname} while sending a key`)
      }
    }
    current = next
  }
  throw new ContextError('too many redirects')
}
