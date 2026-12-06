// Storage redirect (/storage-redirect) and safe local media/archive file
// serving (/local-file). Completely stateless and reusable across servers.
import { createReadStream, realpathSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, relative, resolve as resolvePath, sep } from 'node:path'
import { storageSigners } from '#core/storage-signers/index.js'
import { errorMessage, queryParams, sanitizeAttachmentFilename, sendJson } from './respond.js'

export const LOCAL_FILE_CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.zip': 'application/zip',
  '.pdf': 'application/pdf',
}

export async function handleStorageRedirect(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const params = queryParams(req)
  const provider = params.get('provider')
  const bucket = params.get('bucket')
  const object = params.get('object')
  const disposition = params.get('disposition')
  const filename = params.get('filename')

  if (!provider || !bucket || !object) {
    sendJson(res, 400, { error: 'storage-redirect requires provider, bucket, and object query params' })
    return
  }
  if (disposition && disposition !== 'inline' && disposition !== 'attachment') {
    sendJson(res, 400, { error: `disposition must be "inline" or "attachment" — got "${disposition}"` })
    return
  }
  const signer = storageSigners[provider]
  if (!signer) {
    sendJson(res, 400, { error: `storage-redirect: unknown provider "${provider}" — supported: ${Object.keys(storageSigners).join(', ')}` })
    return
  }

  try {
    const signedUrl = await signer({
      bucket,
      object,
      disposition: (disposition as 'inline' | 'attachment' | null) ?? undefined,
      filename: filename ?? undefined,
    })
    res.writeHead(302, { location: signedUrl }).end()
  } catch (err) {
    sendJson(res, 502, { error: `storage-redirect: could not sign a URL for ${provider}://${bucket}/${object}: ${errorMessage(err)}` })
  }
}

export async function handleLocalFile(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const params = queryParams(req)
  const relativePath = params.get('path')
  const disposition = params.get('disposition')
  const filename = params.get('filename')

  if (!relativePath) {
    sendJson(res, 400, { error: 'local-file requires a path query param' })
    return
  }
  if (disposition && disposition !== 'inline' && disposition !== 'attachment') {
    sendJson(res, 400, { error: `disposition must be "inline" or "attachment" — got "${disposition}"` })
    return
  }

  const root = realpathSync(process.cwd())
  const resolved = resolvePath(root, relativePath)
  if (resolved !== root && !resolved.startsWith(root + sep)) {
    sendJson(res, 403, { error: "local-file: path escapes this deployment's own project directory" })
    return
  }

  let realResolved: string
  let stats: Awaited<ReturnType<typeof stat>>
  try {
    realResolved = realpathSync(resolved)
    stats = await stat(realResolved)
  } catch {
    sendJson(res, 404, { error: `local-file: no such file "${relativePath}"` })
    return
  }
  if (realResolved !== root && !realResolved.startsWith(root + sep)) {
    sendJson(res, 403, { error: "local-file: path escapes this deployment's own project directory" })
    return
  }
  const relSegments = relative(root, realResolved).split(sep)
  if (relSegments.some((seg) => seg.startsWith('.'))) {
    sendJson(res, 403, { error: 'local-file: dotfiles and hidden directories cannot be served' })
    return
  }
  if (!stats.isFile()) {
    sendJson(res, 400, { error: `local-file: "${relativePath}" is not a regular file` })
    return
  }

  const contentType = LOCAL_FILE_CONTENT_TYPES[extname(realResolved).toLowerCase()]
  if (!contentType) {
    sendJson(res, 403, { error: 'local-file: only media and archive files (.png, .jpg, .webp, .gif, .zip, .pdf) may be served' })
    return
  }
  const headers: Record<string, string> = {
    'content-type': contentType,
    'content-length': String(stats.size),
    'x-content-type-options': 'nosniff',
  }
  if (disposition === 'attachment') {
    headers['content-disposition'] = `attachment; filename="${sanitizeAttachmentFilename(filename || realResolved)}"`
  }
  res.writeHead(200, headers)
  const stream = createReadStream(realResolved)
  stream.on('error', () => { if (!res.writableEnded) res.end() })
  stream.pipe(res)
}

export async function handleFilesRoute(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
  if (req.method === 'GET' && pathname === '/storage-redirect') {
    await handleStorageRedirect(req, res)
    return true
  }
  if (req.method === 'GET' && pathname === '/local-file') {
    await handleLocalFile(req, res)
    return true
  }
  return false
}
