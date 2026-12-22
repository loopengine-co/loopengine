// Backs the console's Upgrade button (Settings section): updates a
// create-loopengine project in place to the latest loopengine and
// template, the same as running `npx create-loopengine@latest upgrade`
// by hand, then the server restarts itself on the new code.
//
// Only template-owned files (adapters/, agent-registry.ts, tsconfig.json,
// .gitignore) and package.json change. Agents, abilities, conversations
// (.sessions/), approvals (.checkpoints/), schedules (.scheduler/) and
// every .env are never touched. A template file the project edited is
// left exactly as it was (`--keep-edited`), so an unattended upgrade can
// never leave conflict markers that stop the server from starting. The
// files it may change are backed up first and restored if it fails.
// Every npm install here passes --include=dev: with NODE_ENV=production
// npm would drop devDependencies, and an older project still lists tsx,
// which runs it, as one.
import { execFile } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import semver from 'semver'
import { loopengineVersion } from '../core/utils/version.js'

/** Everything `create-loopengine upgrade` may rewrite. */
const UPGRADED_FILES = ['adapters/http.ts', 'adapters/http-helpers.ts', 'adapters/cli.ts', 'agent-registry.ts', 'tsconfig.json', '.gitignore', 'package.json', 'package-lock.json', '.create-loopengine.json']
const BACKUP_DIR = '.upgrade-backups'
const KEEP_BACKUPS = 3

export class UpgradeError extends Error {}

export interface UpgradeStatus {
  current: string
  /** Latest loopengine on npm; null when npm couldn't be reached. */
  latest: string | null
  /** When npm was last asked for `latest`. */
  checkedAt: string | null
  /** A newer loopengine, or a newer template, or both. */
  updateAvailable: boolean
  /** The create-loopengine version this project was scaffolded or last
   * upgraded from (.create-loopengine.json); null when the project
   * wasn't made by create-loopengine, which the button can't upgrade. */
  templateVersion: string | null
  /** Latest create-loopengine on npm; null when npm couldn't be reached. */
  latestTemplate: string | null
  /** Only the template is behind: a fix in adapters/http.ts and the
   * other template files, with loopengine already current. */
  templateUpdateAvailable: boolean
  /** Why the button is off, when it is. */
  unavailableReason?: string
  running: boolean
}

export interface UpgradeOutcome {
  fromVersion: string
  toVersion: string
  files: { file: string; status: string }[]
  dependencies: { name: string; from: string; to: string }[]
}

type Runner = (cmd: string, args: string[], cwd: string, timeoutMs: number) => Promise<string>

function realRun(cmd: string, args: string[], cwd: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { cwd, timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024, env: process.env }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(err, { stdout: String(stdout), stderr: String(stderr) }))
      else resolve(String(stdout))
    })
  })
}

let run: Runner = realRun

/** Tests replace npm/npx with a fake. */
export function setUpgradeRunner(next: Runner | undefined): void {
  run = next ?? realRun
  latestCache = undefined
}

// A minute, so reloading Settings doesn't ask npm every time while a
// release that just came out shows up soon (the page's Check again skips it).
let latestCache: { value: string | null; template: string | null; until: number; at: string } | undefined

async function npmLatest(name: string, projectDir: string): Promise<string | null> {
  try {
    return (await run('npm', ['view', name, 'version'], projectDir, 15_000)).trim() || null
  } catch {
    return null
  }
}

/** The latest loopengine and create-loopengine on npm, asked together. */
async function latestVersions(projectDir: string): Promise<{ value: string | null; template: string | null }> {
  if (latestCache && latestCache.until > Date.now()) return latestCache
  const [value, template] = await Promise.all([npmLatest('loopengine', projectDir), npmLatest('create-loopengine', projectDir)])
  latestCache = { value, template, until: Date.now() + 60_000, at: new Date().toISOString() }
  return latestCache
}

/** The newest version of a package that the project's package.json
 * allows (npm lists the matching ones, oldest first). */
async function newestWithinRange(name: string, projectDir: string): Promise<string | null> {
  try {
    const range = (JSON.parse(readFileSync(join(projectDir, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> }).dependencies?.[name]
    if (!range) return null
    const parsed = JSON.parse((await run('npm', ['view', `${name}@${range}`, 'version', '--json'], projectDir, 15_000)).trim() || 'null') as string | string[] | null
    return (Array.isArray(parsed) ? parsed[parsed.length - 1] : parsed) ?? null
  } catch {
    return null
  }
}

function templateVersion(projectDir: string): string | null {
  const path = join(projectDir, '.create-loopengine.json')
  if (!existsSync(path)) return null
  try {
    return (JSON.parse(readFileSync(path, 'utf8')) as { version?: string }).version ?? null
  } catch {
    return null
  }
}

let running = false

/** `refresh`: ask npm again even if it was asked a moment ago. */
export async function describeUpgrade(projectDir = process.cwd(), options: { refresh?: boolean } = {}): Promise<UpgradeStatus> {
  if (options.refresh) latestCache = undefined
  const current = loopengineVersion()
  const { value: latest, template: latestTemplate } = await latestVersions(projectDir)
  const template = templateVersion(projectDir)
  const loopengineBehind = Boolean(latest && semver.valid(current) && semver.gt(latest, current))
  const templateBehind = Boolean(template && latestTemplate && semver.valid(template) && semver.valid(latestTemplate) && semver.gt(latestTemplate, template))
  const status: UpgradeStatus = {
    current,
    latest,
    checkedAt: latestCache?.at ?? null,
    updateAvailable: loopengineBehind || templateBehind,
    templateVersion: template,
    latestTemplate,
    templateUpdateAvailable: templateBehind && !loopengineBehind,
    running,
  }
  if (!template) status.unavailableReason = 'This project has no .create-loopengine.json, so it was not made by create-loopengine; upgrade it by hand.'
  else if (!latest) status.unavailableReason = 'Could not reach npm to check for a newer version.'
  return status
}

function backup(projectDir: string): string {
  const dir = join(projectDir, BACKUP_DIR, new Date().toISOString().replace(/[:.]/g, '-'))
  for (const file of UPGRADED_FILES) {
    const from = join(projectDir, file)
    if (!existsSync(from)) continue
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    copyFileSync(from, join(dir, file))
  }
  // Keep the newest few.
  const all = readdirSync(join(projectDir, BACKUP_DIR)).filter((name) => name !== 'pending').sort()
  for (const old of all.slice(0, Math.max(0, all.length - KEEP_BACKUPS))) rmSync(join(projectDir, BACKUP_DIR, old), { recursive: true, force: true })
  return dir
}

// Each file as it was; one the upgrade added (adapters/http-helpers.ts in
// a project from before it) is removed again.
function restore(projectDir: string, dir: string): void {
  for (const file of UPGRADED_FILES) {
    const saved = join(dir, file)
    if (existsSync(saved)) copyFileSync(saved, join(projectDir, file))
    else rmSync(join(projectDir, file), { force: true })
  }
}

/**
 * Runs the upgrade. `busy` is checked first: upgrading under a running
 * chat turn or scheduled run would restart the server mid-reply. Resolves
 * with what changed; throws UpgradeError (with everything restored) when
 * it couldn't finish.
 */
export async function runUpgrade(options: { busy: () => boolean; projectDir?: string }): Promise<UpgradeOutcome> {
  const projectDir = options.projectDir ?? process.cwd()
  if (running) throw new UpgradeError('An upgrade is already running.')
  if (options.busy()) throw new UpgradeError('An agent is replying or a scheduled task is running; try again when it finishes.')
  if (!templateVersion(projectDir)) throw new UpgradeError('This project was not made by create-loopengine, so it can only be upgraded by hand.')

  running = true
  const saved = backup(projectDir)
  try {
    let stdout: string
    try {
      stdout = await run('npx', ['-y', 'create-loopengine@latest', 'upgrade', '--json', '--keep-edited'], projectDir, 10 * 60_000)
    } catch (err) {
      stdout = (err as { stdout?: string }).stdout ?? ''
      if (!stdout.trim()) throw new UpgradeError(`The upgrade could not run: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`)
    }
    const line = stdout.trim().split('\n').pop() ?? ''
    let result: UpgradeOutcome & { error?: string; npmInstall?: { ok: boolean; error?: string } }
    try {
      result = JSON.parse(line)
    } catch {
      throw new UpgradeError('The upgrade returned something unexpected; nothing was changed.')
    }
    if (result.error) throw new UpgradeError(result.error)
    if (result.npmInstall && !result.npmInstall.ok) throw new UpgradeError(`Installing the new packages failed: ${result.npmInstall.error ?? 'unknown error'}`)
    // package.json may already allow a newer version while an older one
    // stays installed (the lockfile keeps it); install it outright. Only
    // within package.json's range (the template's, after the step above):
    // a loopengine newer than the template was made for may drop a name
    // its adapters/http.ts imports, and the server wouldn't start.
    const latest = await newestWithinRange('loopengine', projectDir)
    const current = loopengineVersion()
    if (latest && semver.valid(current) && semver.gt(latest, current) && !result.dependencies.some((d) => d.name === 'loopengine')) {
      try {
        await run('npm', ['install', '--include=dev', '--no-audit', '--no-fund', `loopengine@^${latest}`], projectDir, 10 * 60_000)
      } catch (err) {
        throw new UpgradeError(`Installing loopengine ${latest} failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`)
      }
      result.dependencies.push({ name: 'loopengine', from: current, to: `^${latest}` })
    }
    // Lets the workspace's start script put the backup back if the new
    // code can't start (see loopengine-cloud's entrypoint); removed by it
    // once the new version has stayed up.
    writeFileSync(join(projectDir, BACKUP_DIR, 'pending'), basename(saved) + '\n')
    latestCache = undefined
    return { fromVersion: result.fromVersion, toVersion: result.toVersion, files: result.files, dependencies: result.dependencies }
  } catch (err) {
    restore(projectDir, saved)
    // package.json is back; put node_modules back in line with it.
    await run('npm', ['install', '--include=dev', '--no-audit', '--no-fund'], projectDir, 10 * 60_000).catch(() => {})
    throw err instanceof UpgradeError ? err : new UpgradeError(err instanceof Error ? err.message : String(err))
  } finally {
    running = false
  }
}
