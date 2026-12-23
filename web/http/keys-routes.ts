// Workspace keys over HTTP: the workspace's host-pinned keys used by Custom
// HTTP tools. A value is written, never read back.
//
//   GET    /config/keys          { keys, canSave }
//   PUT    /config/keys/:name    { value?, sites, note? }   save a key (a new one needs its value)
//   DELETE /config/keys/:name    remove its value and what's known about it
//
// Saving or removing a value needs the console protected by a sign-in
// (LOOPENGINE_ADMIN_AUTH), like every other secret.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { ContextError } from '#core/context/lists.js'
import { checkKeyName, deleteKeyInfo, getKeyInfo, readKeyInfo, saveKeyInfo, siteMatches } from '#core/security/workspace-keys.js'
import { listEditableHttpToolNames, readHttpToolSpec } from '#web/http-tool-admin.js'
import { requireSecretsProtected, sendError, sendJson, type ReadJsonBodyFn } from './respond.js'

export interface KeysRoutesDeps {
  readJsonBody: ReadJsonBodyFn
  secretsProtected: boolean
  setSecret: (name: string, value: string) => Promise<void>
  unsetSecret: (name: string) => Promise<void>
  /** The workspace's agents, whose HTTP tools may use keys. */
  agents: () => string[]
}

export interface KeyUse {
  kind: 'source' | 'tool'
  /** "npm downloads", or "growth · cloud_metrics". */
  name: string
  host: string
  /** False when the key's sites don't include this host: it will fail there. */
  allowed: boolean
}

export interface KeyView {
  name: string
  sites: string[]
  note?: string
  /** Whether a value is saved. */
  set: boolean
  /** Saved on this page (else only found in use). */
  saved: boolean
  updatedAt?: string
  usedBy: KeyUse[]
}

function hostOf(url: string): string {
  try {
    return new URL(url.replace(/\{\{[A-Z0-9_]+\}\}/g, 'x').replace(/\{[A-Za-z_]+\}/g, 'x')).hostname.toLowerCase()
  } catch {
    return ''
  }
}

const VAR = /\{\{([A-Z][A-Z0-9_]*)\}\}/g

function varsIn(text: string): string[] {
  return [...text.matchAll(VAR)].map((m) => m[1]!)
}

/** Every key the workspace has or uses, with where. */
export function listKeys(agents: string[]): KeyView[] {
  const uses = new Map<string, KeyUse[]>()
  const add = (name: string, use: Omit<KeyUse, 'allowed'>) => {
    try {
      checkKeyName(name)
    } catch {
      return
    }
    if (!uses.has(name)) uses.set(name, [])
    uses.get(name)!.push({ ...use, allowed: true })
  }
  for (const agent of agents) {
    let names: string[] = []
    try {
      names = listEditableHttpToolNames(agent)
    } catch {
      continue
    }
    for (const tool of names) {
      const spec = readHttpToolSpec(agent, tool)
      if (!spec) continue
      const host = hostOf(spec.url)
      const settings = [...new Set([...varsIn(spec.url), ...spec.headers.flatMap((h) => varsIn(h.value))])]
      for (const setting of settings) add(setting, { kind: 'tool', name: `${agent} · ${spec.name}`, host })
    }
  }
  const names = new Set([...readKeyInfo().map((k) => k.name), ...uses.keys()])
  return [...names].sort().map((name) => {
    const info = getKeyInfo(name)
    const usedBy = (uses.get(name) ?? []).map((u) => ({ ...u, allowed: !info?.sites.length || info.sites.some((s) => siteMatches(s, u.host)) }))
    return {
      name,
      // A key found in use but never saved here: its sites suggested from where it's used.
      sites: info?.sites ?? [...new Set(usedBy.map((u) => u.host).filter(Boolean))],
      ...(info?.note ? { note: info.note } : {}),
      set: Boolean(process.env[name]),
      saved: Boolean(info),
      ...(info ? { updatedAt: info.updatedAt } : {}),
      usedBy,
    }
  })
}

export function createKeysRoutes(deps: KeysRoutesDeps) {
  const noStore = { noStore: true }
  const protectedMsg = 'Saving a key needs the console protected by a sign-in (LOOPENGINE_ADMIN_AUTH) first.'

  async function handleKeysRoute(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
    if (pathname !== '/config/keys' && !pathname.startsWith('/config/keys/')) return false
    try {
      if (req.method === 'GET' && pathname === '/config/keys') {
        sendJson(res, 200, { keys: listKeys(deps.agents()), canSave: deps.secretsProtected }, noStore)
        return true
      }
      const m = pathname.match(/^\/config\/keys\/([A-Za-z0-9_]+)$/)
      if (!m) return false
      const name = checkKeyName(decodeURIComponent(m[1]!))
      if (req.method === 'PUT') {
        const body = await deps.readJsonBody(req)
        const value = typeof body.value === 'string' ? body.value.trim() : ''
        if (!value && !process.env[name]) throw new ContextError('a new key needs its value')
        if (value && !requireSecretsProtected(res, deps.secretsProtected, protectedMsg, noStore)) return true
        if (value.length > 4000) throw new ContextError('that value is too long for a key')
        // What's known first, so a bad site never leaves a value behind it.
        const info = saveKeyInfo(name, { sites: body.sites, note: body.note })
        if (value) await deps.setSecret(name, value)
        sendJson(res, 200, { key: listKeys(deps.agents()).find((k) => k.name === info.name) }, noStore)
        return true
      }
      if (req.method === 'DELETE') {
        if (process.env[name] && !requireSecretsProtected(res, deps.secretsProtected, protectedMsg, noStore)) return true
        if (process.env[name]) await deps.unsetSecret(name)
        deleteKeyInfo(name)
        sendJson(res, 200, { deleted: true }, noStore)
        return true
      }
      return false
    } catch (err) {
      if (err instanceof ContextError) sendError(res, 400, err, noStore)
      else sendError(res, 500, err, noStore)
      return true
    }
  }

  return { handleKeysRoute }
}
