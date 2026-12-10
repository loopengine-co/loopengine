// /shared/<token>[/<name>]: a file or folder an agent shared
// (core/shared-files.ts). No sign-in: the signed link is the permission.
// A file opens (or downloads, for a download link); a folder opens as a
// page of its images, each with a download, and its other files.
import { createReadStream } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { basename, extname, join } from 'node:path'
import { verifySharedToken } from '#core/shared-files.js'
import { LOCAL_FILE_CONTENT_TYPES } from './files-routes.js'
import { sanitizeAttachmentFilename } from './respond.js'

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
}

function page(res: ServerResponse, status: number, title: string, body: string): void {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer' })
  res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>
:root{--bg:#f6f6f4;--card:#fff;--ink:#1d1d1b;--muted:#6b6b66;--line:#e2e2dd;--accent:#2f6fde}
@media (prefers-color-scheme:dark){:root{--bg:#161615;--card:#1f1f1d;--ink:#eeeeea;--muted:#a3a39c;--line:#33332f;--accent:#7aa5f5}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:1100px;margin:0 auto;padding:24px 16px 48px}h1{font-size:20px;margin:0 0 4px}.sub{color:var(--muted);margin:0 0 20px;font-size:13px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}
.card{background:var(--card);border:1px solid var(--line);border-radius:8px;overflow:hidden;display:flex;flex-direction:column}
.card a.img{display:flex;align-items:center;justify-content:center;background:var(--bg);aspect-ratio:1/1}.card img{max-width:100%;max-height:100%;display:block}
.meta{display:flex;justify-content:space-between;gap:8px;align-items:center;padding:8px 10px;font-size:12px;color:var(--muted)}.meta span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
a{color:var(--accent)}.files{margin:24px 0 0;padding:0;list-style:none}.files li{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:10px 12px;margin-top:8px;display:flex;justify-content:space-between;gap:12px}
</style></head><body><main>${body}</main></body></html>`)
}

function sendFile(req: IncomingMessage, res: ServerResponse, path: string, size: number, download: boolean): void {
  const ext = extname(path).toLowerCase()
  const name = sanitizeAttachmentFilename(basename(path))
  res.writeHead(200, {
    'content-type': LOCAL_FILE_CONTENT_TYPES[ext] ?? 'application/octet-stream',
    'content-length': String(size),
    'content-disposition': `${download || !LOCAL_FILE_CONTENT_TYPES[ext] ? 'attachment' : 'inline'}; filename="${name}"`,
    'cache-control': 'private, max-age=3600',
    'x-content-type-options': 'nosniff',
    'x-robots-tag': 'noindex',
  })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  createReadStream(path).pipe(res)
}

function sizeLabel(bytes: number): string {
  return bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export async function handleSharedLink(req: IncomingMessage, res: ServerResponse, token: string, rawName?: string): Promise<void> {
  const shared = verifySharedToken(token)
  if (!shared) {
    page(res, 404, 'Link expired', '<h1>This link has expired or isn’t valid</h1><p class="sub">Ask for a new one in the conversation it came from.</p>')
    return
  }
  let name: string | undefined
  try {
    name = rawName === undefined ? undefined : decodeURIComponent(rawName)
  } catch {
    name = undefined
  }
  if (rawName !== undefined && (!name || name.includes('/') || name.includes('\\') || name.startsWith('.'))) {
    page(res, 404, 'Not found', '<h1>Not found</h1>')
    return
  }
  const info = await stat(shared.path).catch(() => undefined)
  if (!info) {
    page(res, 404, 'Not found', '<h1>These files are no longer here</h1>')
    return
  }
  if (info.isFile()) {
    if (name !== undefined) return page(res, 404, 'Not found', '<h1>Not found</h1>')
    sendFile(req, res, shared.path, info.size, shared.download || new URL(req.url ?? '/', 'http://x').searchParams.has('download'))
    return
  }
  if (!info.isDirectory()) return page(res, 404, 'Not found', '<h1>Not found</h1>')

  // One file in the folder: a direct child, never a hidden one.
  if (name !== undefined) {
    const path = join(shared.path, name)
    const fileInfo = await stat(path).catch(() => undefined)
    if (!fileInfo?.isFile()) return page(res, 404, 'Not found', '<h1>Not found</h1>')
    sendFile(req, res, path, fileInfo.size, new URL(req.url ?? '/', 'http://x').searchParams.has('download'))
    return
  }

  const entries = (await readdir(shared.path, { withFileTypes: true })).filter((e) => e.isFile() && !e.name.startsWith('.'))
  const files = await Promise.all(entries.map(async (e) => ({ name: e.name, size: (await stat(join(shared.path, e.name))).size })))
  files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  const images = files.filter((f) => IMAGE_EXTS.has(extname(f.name).toLowerCase()))
  const others = files.filter((f) => !IMAGE_EXTS.has(extname(f.name).toLowerCase()))
  const href = (f: { name: string }, download = false) => `/shared/${token}/${encodeURIComponent(f.name)}${download ? '?download' : ''}`
  const title = basename(shared.path)
  const until = new Date(shared.expiresAt).toISOString().slice(0, 10)
  const grid = images.length
    ? `<div class="grid">${images
        .map((f) => `<div class="card"><a class="img" href="${href(f)}" target="_blank" rel="noopener"><img src="${href(f)}" alt="${esc(f.name)}" loading="lazy"></a><div class="meta"><span title="${esc(f.name)}">${esc(f.name)}</span><a href="${href(f, true)}">Download</a></div></div>`)
        .join('')}</div>`
    : ''
  const list = others.length
    ? `<ul class="files">${others.map((f) => `<li><span>${esc(f.name)} · ${sizeLabel(f.size)}</span><a href="${href(f, true)}">Download</a></li>`).join('')}</ul>`
    : ''
  page(
    res,
    200,
    title,
    `<h1>${esc(title)}</h1><p class="sub">${images.length} image${images.length === 1 ? '' : 's'}${others.length ? ` and ${others.length} other file${others.length === 1 ? '' : 's'}` : ''} · link works until ${until}</p>${grid}${list}${!files.length ? '<p class="sub">Nothing here yet.</p>' : ''}`,
  )
}
