import type { IncomingMessage } from 'node:http'
import { basename } from 'node:path'
import { WorkspaceAbilityError } from '#core/abilities/workspace-abilities.js'

export class RequestBodyTooLargeError extends Error {}

export const MAX_BODY_BYTES = 2 * 1024 * 1024

const readBodies = new WeakMap<IncomingMessage, Record<string, unknown>>()

export function getReadBody(req: IncomingMessage): Record<string, unknown> | undefined {
  return readBodies.get(req)
}

export function readRawBody(req: IncomingMessage, maxBytes = MAX_BODY_BYTES): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    let done = false
    req.on('data', (chunk: Buffer | string) => {
      if (done) return
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buf.length
      if (size > maxBytes) {
        done = true
        reject(new RequestBodyTooLargeError('Request body too large'))
        req.destroy()
        return
      }
      chunks.push(buf)
    })
    req.on('end', () => { if (!done) resolve(Buffer.concat(chunks).toString('utf8')) })
    req.on('error', (err) => { if (!done) reject(err) })
  })
}

/** The raw request body, refused past `maxBytes` (null then). */
export function readLimitedRawBuffer(req: IncomingMessage, maxBytes: number): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    let over = false
    req.on('data', (chunk: Buffer) => {
      if (over) return
      size += chunk.length
      if (size > maxBytes) {
        over = true
        resolve(null)
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => { if (!over) resolve(Buffer.concat(chunks)) })
    req.on('error', (err) => { if (!over) reject(err) })
  })
}

/** readJsonBody with a size cap, for uploads: a body past `maxBytes` is
 * refused before it's all read. */
export function readLimitedJsonBody(req: IncomingMessage, maxBytes: number): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > maxBytes) {
        reject(new WorkspaceAbilityError('The upload is larger than 25 MB'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {})
      } catch (err) {
        reject(err)
      }
    })
    req.on('error', reject)
  })
}

export async function readJsonBody(req: IncomingMessage, maxBytes = MAX_BODY_BYTES): Promise<Record<string, unknown>> {
  const data = await readRawBody(req, maxBytes)
  const body = data ? (JSON.parse(data) as Record<string, unknown>) : {}
  readBodies.set(req, body)
  return body
}

/** CSRF defense for browser-authenticated mutating requests: rejects
 * Sec-Fetch-Site: cross-site or an Origin header whose host does not match
 * this server's Host or LOOPENGINE_PUBLIC_URL. Non-browser API clients omit
 * both headers. */
export function checkCrossOriginMutation(req: Pick<IncomingMessage, 'method' | 'headers'>, publicUrl = process.env.LOOPENGINE_PUBLIC_URL): string | undefined {
  if (req.method !== 'POST' && req.method !== 'PUT' && req.method !== 'PATCH' && req.method !== 'DELETE') return undefined
  const fetchSite = String(req.headers['sec-fetch-site'] ?? '').toLowerCase()
  if (fetchSite === 'cross-site') return 'cross-site request refused'
  const originHeader = req.headers.origin
  if (typeof originHeader === 'string' && originHeader) {
    let originHost = ''
    try { originHost = new URL(originHeader).host.toLowerCase() } catch { /* invalid origin */ }
    const allowedHosts = new Set<string>()
    const hostHeader = String(req.headers.host ?? '').toLowerCase()
    if (hostHeader) allowedHosts.add(hostHeader)
    const trimmedPublic = publicUrl?.trim()
    if (trimmedPublic) {
      try { allowedHosts.add(new URL(trimmedPublic).host.toLowerCase()) } catch { /* ignore */ }
    }
    if (!originHost || (allowedHosts.size > 0 && !allowedHosts.has(originHost))) {
      return 'cross-origin request refused'
    }
  }
  return undefined
}

/** Sanitizes a filename for Content-Disposition attachment headers. */
export function sanitizeContentDispositionFilename(raw: string): string {
  return basename(raw).replace(/["\\\r\n;]/g, '_').replace(/[^\x20-\x7e]/g, '_') || 'download'
}
