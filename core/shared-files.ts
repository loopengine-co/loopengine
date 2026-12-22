// Files an agent makes for people (ad images, an export, a zip of them):
// kept under <project>/files/<agent>/, and handed out as a signed,
// expiring link (/shared/<token>) that opens without signing in, so it
// works from Slack, Telegram or an email. A folder's link opens a page of
// its images and files; /shared/<token>/<name> is one file in it.
//
// The token names a path under files/ and an expiry, signed like the
// decision links (core/approval-links.ts). Only files/ is ever served:
// a token can't name anything outside it.
import { timingSafeEqual } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { AgentFiles } from './agent-config.js'
import { linkSignature } from './security/approval-links.js'

/** How long a link works: 30 days, or LOOPENGINE_SHARED_LINK_TTL_DAYS. */
export function sharedLinkTtlMs(): number {
  const days = Number(process.env.LOOPENGINE_SHARED_LINK_TTL_DAYS)
  return (Number.isFinite(days) && days > 0 ? days : 30) * 86_400_000
}

/** `<project>/files`: everything a shared link may name lives here. */
export function sharedFilesRoot(): string {
  return resolve(process.cwd(), 'files')
}

let baseUrlFor: (agentName: string) => string | undefined = () => process.env.LOOPENGINE_PUBLIC_URL?.replace(/\/+$/, '') || undefined

/** Where links point: the server sets this (its address for that agent's
 * connections); LOOPENGINE_PUBLIC_URL otherwise. */
export function setSharedLinkBase(fn: (agentName: string) => string | undefined): void {
  baseUrlFor = fn
}

function insideRoot(path: string): string {
  const root = sharedFilesRoot()
  const target = resolve(root, path)
  const rel = relative(root, target)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error(`Only files under ${root} can be shared`)
  return rel.split(sep).join('/')
}

export function createSharedToken(path: string, options: { download?: boolean } = {}, nowMs = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ f: insideRoot(path), exp: nowMs + sharedLinkTtlMs(), ...(options.download ? { d: 1 } : {}) })).toString('base64url')
  return `${body}.${linkSignature(body)}`
}

/** The file or folder a token names (absolute, under files/), or null for
 * a malformed, tampered or expired one. */
export function verifySharedToken(token: string, nowMs = Date.now()): { path: string; download: boolean; expiresAt: number } | null {
  const [body, signature] = token.split('.')
  if (!body || !signature) return null
  const expected = Buffer.from(linkSignature(body))
  const actual = Buffer.from(signature)
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { f?: unknown; exp?: unknown; d?: unknown }
    if (typeof payload.f !== 'string' || typeof payload.exp !== 'number' || nowMs > payload.exp) return null
    const root = sharedFilesRoot()
    const path = resolve(root, payload.f)
    const rel = relative(root, path)
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null
    // A link into files/ that a symlink points out of is no link.
    try {
      const real = realpathSync(path)
      const realRoot = realpathSync(root)
      if (real !== realRoot && !real.startsWith(realRoot + sep)) return null
    } catch {
      // Gone: the route answers 404.
    }
    return { path, download: payload.d === 1, expiresAt: payload.exp }
  } catch {
    return null
  }
}

/** ToolContext.files for an agent. The folder is made by whoever first
 * writes to it. */
export function agentFiles(agentName: string): AgentFiles {
  const dir = join(sharedFilesRoot(), agentName.replace(/[^A-Za-z0-9_-]/g, '_'))
  return {
    dir,
    link(path, options = {}) {
      const linkPath = `/shared/${createSharedToken(resolve(dir, path), options)}`
      const base = baseUrlFor(agentName)
      return base ? base.replace(/\/+$/, '') + linkPath : linkPath
    },
  }
}
