// Backs the Abilities page's private Install (an ability into the
// workspace) and each agent's Private abilities list: see
// core/workspace-abilities.ts.
import { execFile } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { fetchAbilityDirAsync } from '../bin/ability-manager.js'
import { bundledPackageDir } from '../core/presets.js'
import { WorkspaceAbilityError, addWorkspaceAbility, type WorkspaceAbility } from '../core/workspace-abilities.js'

/** Fetches `spec` like an agent install would (a private source's token
 * included) and stores it as the workspace's copy, replacing an earlier
 * one. */
export async function installWorkspaceAbility(spec: string, options: { fetchDir?: (spec: string) => Promise<string> } = {}): Promise<WorkspaceAbility> {
  let dir: string
  try {
    dir = await (options.fetchDir ?? fetchAbilityDirAsync)(spec)
  } catch (err) {
    // One of LoopEngine's own that npm can't give (offline, or not
    // published yet): the copy it ships. Copied from, never removed.
    const bundled = bundledPackageDir(spec)
    if (!bundled) throw err
    return addWorkspaceAbility(bundled, spec)
  }
  try {
    return addWorkspaceAbility(dir, spec)
  } finally {
    rmSync(dirname(dir), { recursive: true, force: true })
  }
}

// ---- Uploading an ability from your own computer ----

/** Largest upload accepted, archive or folder (base64 aside). */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024

export type AbilityUpload =
  | { kind: 'archive'; fileName: string; data: string }
  | { kind: 'files'; folderName?: string; files: Array<{ path: string; data: string }> }

/** A relative path inside the upload, never one that could land outside
 * it: no absolute paths, drive letters or ".." parts. */
function safeRelativePath(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/').filter((p) => p && p !== '.')
  if (!parts.length || /^[a-zA-Z]:$/.test(parts[0]) || path.startsWith('/') || parts.some((p) => p === '..')) {
    throw new WorkspaceAbilityError(`The upload has a file outside its folder (${path}), so it was refused`)
  }
  return parts.join('/')
}

/** The folder holding loopengine.ability.json: the upload's top level, or
 * the one folder it's wrapped in (package/ from npm pack, or the folder's
 * own name). */
function findAbilityRoot(dir: string): string {
  if (existsSync(join(dir, 'loopengine.ability.json'))) return dir
  const entries = readdirSync(dir, { withFileTypes: true }).filter((e) => !e.name.startsWith('.') && e.name !== '__MACOSX')
  if (entries.length === 1 && entries[0].isDirectory() && existsSync(join(dir, entries[0].name, 'loopengine.ability.json'))) return join(dir, entries[0].name)
  throw new WorkspaceAbilityError('No loopengine.ability.json at the top of the upload (or in the one folder it holds), so it isn\'t a loopengine ability')
}

/** Refuses symlinks anywhere in an extracted upload: one could point
 * outside it. */
function refuseSymlinks(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (lstatSync(path).isSymbolicLink()) throw new WorkspaceAbilityError(`The upload has a link (${entry.name}), so it was refused`)
    if (entry.isDirectory()) refuseSymlinks(path)
  }
}

/** Largest total extracted size accepted from an archive upload. */
const MAX_EXTRACTED_BYTES = 100 * 1024 * 1024

/** Stores an uploaded ability (a .zip or .tgz, or a folder's files) as
 * the workspace's copy, recorded as upload:<name>. */
export async function installUploadedAbility(upload: AbilityUpload): Promise<WorkspaceAbility> {
  const work = mkdtempSync(join(tmpdir(), 'loopengine-upload-'))
  try {
    const out = join(work, 'out')
    mkdirSync(out)
    let label: string
    if (upload.kind === 'archive') {
      const fileName = basename(upload.fileName || 'ability')
      const data = Buffer.from(upload.data, 'base64')
      if (!data.length) throw new WorkspaceAbilityError('The file is empty')
      if (data.length > MAX_UPLOAD_BYTES) throw new WorkspaceAbilityError('The file is larger than 25 MB')
      const archive = join(work, 'upload')
      writeFileSync(archive, data)
      const run = promisify(execFile)
      if (/\.zip$/i.test(fileName)) {
        // Inspect permissions, sizes, and entry names BEFORE extracting so a
        // symlink entry or zip bomb cannot write outside `out` or fill disk.
        const detail = await run('unzip', ['-Z', '-l', archive]).catch(() => null)
        if (detail) {
          let totalBytes = 0
          for (const raw of detail.stdout.split('\n')) {
            const line = raw.trim()
            if (!line || line.startsWith('Archive:') || line.startsWith('Zip file size:') || /^\d+\s+files?,/.test(line)) continue
            const m = line.match(/^([a-zA-Z?-]{10})\s+\S+\s+\S+\s+(\d+)\s+\S+\s+\d+\s+\S+\s+\S+\s+(.+)$/)
            if (!m) continue
            const [, mode, sizeStr, name] = m
            if (mode.startsWith('l')) throw new WorkspaceAbilityError(`The upload has a link (${name}), so it was refused`)
            totalBytes += Number(sizeStr)
            if (totalBytes > MAX_EXTRACTED_BYTES) throw new WorkspaceAbilityError('The extracted upload is larger than 100 MB')
            safeRelativePath(name)
          }
        }
        // Always check every raw filename with `-Z1` (one name per line, no headers),
        // falling back to anchored busybox `unzip -l` parsing.
        const z1 = await run('unzip', ['-Z1', archive]).catch(() => null)
        if (z1) {
          for (const line of z1.stdout.split('\n')) {
            const name = line.replace(/\r$/, '')
            if (name) safeRelativePath(name)
          }
        } else {
          const { stdout } = await run('unzip', ['-l', archive])
          let totalBytes = 0
          for (const raw of stdout.split('\n')) {
            const line = raw.trim()
            if (!line || line.startsWith('Archive:') || /^-+$/.test(line) || /^Length\s+/.test(line) || /^\d+\s+\d+\s+files?$/.test(line)) continue
            const parts = line.split(/\s+/)
            if (/^\d+$/.test(parts[0]) && parts.length >= 4) {
              totalBytes += Number(parts[0])
              if (totalBytes > MAX_EXTRACTED_BYTES) throw new WorkspaceAbilityError('The extracted upload is larger than 100 MB')
              const name = parts.slice(3).join(' ')
              if (name) safeRelativePath(name)
            }
          }
        }
        await run('unzip', ['-q', archive, '-d', out])
      } else if (/\.(tgz|tar\.gz)$/i.test(fileName)) {
        // Inspect entry types (reject symlinks/hardlinks) and uncompressed sizes before extracting.
        const verbose = await run('tar', ['-tzvf', archive]).catch(() => null)
        if (verbose) {
          let totalBytes = 0
          for (const raw of verbose.stdout.split('\n')) {
            const line = raw.trim()
            if (!line) continue
            if (line.startsWith('l') || line.startsWith('h')) {
              throw new WorkspaceAbilityError('The upload has a link, so it was refused')
            }
            const sizeMatch = line.match(/^\S+\s+\S+\s+(\d+)\s+/)
            if (sizeMatch) {
              totalBytes += Number(sizeMatch[1])
              if (totalBytes > MAX_EXTRACTED_BYTES) throw new WorkspaceAbilityError('The extracted upload is larger than 100 MB')
            }
          }
        }
        const { stdout } = await run('tar', ['-tzf', archive])
        for (const name of stdout.split('\n')) if (name.trim()) safeRelativePath(name.trim())
        await run('tar', ['-xzf', archive, '-C', out])
      } else {
        throw new WorkspaceAbilityError('Upload a .zip or .tgz, or choose a folder')
      }
      label = fileName
    } else {
      let total = 0
      for (const file of upload.files) {
        const data = Buffer.from(file.data, 'base64')
        total += data.length
        if (total > MAX_UPLOAD_BYTES) throw new WorkspaceAbilityError('The folder is larger than 25 MB')
        const path = join(out, safeRelativePath(file.path))
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(path, data)
      }
      if (!upload.files.length) throw new WorkspaceAbilityError('The folder is empty')
      label = basename(upload.folderName || 'folder')
    }
    refuseSymlinks(out)
    return addWorkspaceAbility(findAbilityRoot(out), `upload:${label}`)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
