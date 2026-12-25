// Tiered sandboxed code execution runner for `system_execute_code`.
//
// Designed to provide real OS/container isolation across LoopEngine's deployment
// targets without ever silently degrading to an unsandboxed host shell:
//
// - Linux VPS / Fly.io Machines: `bwrap` (bubblewrap) with `--unshare-all`
//   (mount, user, PID, IPC, UTS, and network namespaces) + minimal read-only root
//   mounts + `--clearenv`. `.env`, workspace files, and external network do not
//   exist inside the sandbox.
// - macOS local dev: Apple `sandbox-exec` (Seatbelt) denying all network (except
//   an optional per-call PTC Unix socket), denying reads of workspace/home
//   secrets, and restricting writes to the ephemeral work directory.
// - Docker hosts: ephemeral `--rm --network=none --read-only --cap-drop=ALL
//   --memory=256m --cpus=1 --pids-limit=64 --user=65534:65534` containers.
// - Node 22+ JS fallback: `node --permission --allow-fs-read=<work>
//   --allow-fs-write=<work>` plus a preload guard blocking outbound network.
// - Explicit dev opt-in only: `LOOPENGINE_CODE_SANDBOX=unsafe-local` (never
//   selected automatically by `auto`).
import { randomBytes } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import type { AgentCodeExecutionConfig, AgentConfig, AgentFiles, CodeExecutionLanguage } from '../agent-config.js'
import { workspaceTimeZone } from '../utils/time-zone.js'
import { writeJsRpcClient, writePythonRpcClient, type CodeRpcBridge } from './code-rpc.js'

export const CODE_SANDBOX_ENV = 'LOOPENGINE_CODE_SANDBOX'
export const CODE_DOCKER_PYTHON_IMAGE_ENV = 'LOOPENGINE_CODE_PYTHON_IMAGE'
export const CODE_DOCKER_NODE_IMAGE_ENV = 'LOOPENGINE_CODE_NODE_IMAGE'
export const CODE_MAX_CONCURRENT_ENV = 'LOOPENGINE_CODE_MAX_CONCURRENT'

export type CodeSandboxBackend = 'bwrap' | 'seatbelt' | 'docker' | 'node-permission' | 'unsafe-local'
export type CodeSandboxMode = 'auto' | CodeSandboxBackend

export interface ResolvedCodeExecutionConfig {
  enabled: boolean
  languages: CodeExecutionLanguage[]
  timeoutMs: number
  allowTools: boolean | string[]
  maxToolCalls: number
  dockerImage?: string
}

export interface SandboxCapabilities {
  modeEnv: CodeSandboxMode
  platform: NodeJS.Platform
  pythonPath?: string
  nodePath: string
  nodePermissionFlag?: '--permission' | '--experimental-permission'
  bwrap: boolean
  seatbelt: boolean
  docker: boolean
  backendFor: Record<CodeExecutionLanguage, CodeSandboxBackend | undefined>
  summary: string
}

export interface SandboxOutputFile {
  name: string
  bytes: number
  path?: string
  link?: string
  ephemeral?: boolean
}

export interface SandboxExecRequest {
  language: CodeExecutionLanguage
  code: string
  inputJson?: unknown
  /** Optional paths from `agentFiles.dir` or `os.tmpdir()` staged read-only into input/. */
  inputFiles?: string[]
  timeoutMs?: number
  dockerImage?: string
  agentFiles?: AgentFiles
  /** False in evalMode so dry-runs never write artifacts into files/<agent>/. */
  persistOutputs?: boolean
  /** Optional Unix-socket RPC bridge for read-only Programmatic Tool Calling. */
  rpcBridge?: CodeRpcBridge
  signal?: AbortSignal
}

export interface SandboxExecResult {
  ok: boolean
  language: CodeExecutionLanguage
  sandbox: CodeSandboxBackend
  exitCode: number | null
  timedOut: boolean
  aborted: boolean
  durationMs: number
  stdout: string
  stderr: string
  outputFiles: SandboxOutputFile[]
}

export class CodeSandboxError extends Error {}

export const DEFAULT_CODE_TIMEOUT_MS = 30_000
export const MIN_CODE_TIMEOUT_MS = 1_000
export const MAX_CODE_TIMEOUT_MS = 120_000
export const MAX_CODE_CHARS = 50_000
export const MAX_STREAM_BYTES = 32 * 1024
export const MAX_INPUT_JSON_BYTES = 5 * 1024 * 1024
export const MAX_INPUT_FILE_BYTES = 5 * 1024 * 1024
export const MAX_INPUT_FILES = 10
export const MAX_OUTPUT_FILES = 10
export const MAX_OUTPUT_TOTAL_BYTES = 10 * 1024 * 1024

const VALID_MODES = new Set<CodeSandboxMode>(['auto', 'bwrap', 'seatbelt', 'docker', 'node-permission', 'unsafe-local'])
const VALID_LANGS = new Set<CodeExecutionLanguage>(['python', 'javascript'])

export function clampCodeTimeoutMs(raw: unknown): number {
  const n = Number(raw)
  if (!Number.isFinite(n)) return DEFAULT_CODE_TIMEOUT_MS
  return Math.min(Math.max(Math.round(n), MIN_CODE_TIMEOUT_MS), MAX_CODE_TIMEOUT_MS)
}

export function resolveCodeExecutionConfig(
  config: Pick<AgentConfig, 'codeExecution'> | { codeExecution?: AgentCodeExecutionConfig },
): ResolvedCodeExecutionConfig {
  const raw = config.codeExecution
  if (!raw) {
    return {
      enabled: false,
      languages: ['python', 'javascript'],
      timeoutMs: DEFAULT_CODE_TIMEOUT_MS,
      allowTools: false,
      maxToolCalls: 30,
    }
  }
  if (raw === true) {
    return {
      enabled: true,
      languages: ['python', 'javascript'],
      timeoutMs: DEFAULT_CODE_TIMEOUT_MS,
      allowTools: false,
      maxToolCalls: 30,
    }
  }
  const enabled = raw.enabled !== false
  const langs = Array.isArray(raw.languages)
    ? [...new Set(raw.languages.filter((l): l is CodeExecutionLanguage => VALID_LANGS.has(l)))]
    : (['python', 'javascript'] as CodeExecutionLanguage[])
  const allowTools = Array.isArray(raw.allowTools)
    ? raw.allowTools.filter((s): s is string => typeof s === 'string' && Boolean(s.trim())).map((s) => s.trim())
    : raw.allowTools === true
  const maxToolCalls = Number.isFinite(Number(raw.maxToolCalls))
    ? Math.min(Math.max(Math.floor(Number(raw.maxToolCalls)), 1), 100)
    : 30
  return {
    enabled,
    languages: langs.length ? langs : ['python', 'javascript'],
    timeoutMs: clampCodeTimeoutMs(raw.timeoutMs),
    allowTools,
    maxToolCalls,
    ...(typeof raw.dockerImage === 'string' && raw.dockerImage.trim() ? { dockerImage: raw.dockerImage.trim() } : {}),
  }
}

export function sandboxModeFromEnv(env: NodeJS.ProcessEnv = process.env): CodeSandboxMode {
  const raw = (env[CODE_SANDBOX_ENV] ?? 'auto').trim().toLowerCase() as CodeSandboxMode
  return VALID_MODES.has(raw) ? raw : 'auto'
}

export function sandboxLabel(backend: CodeSandboxBackend): string {
  switch (backend) {
    case 'bwrap':
      return 'Linux bubblewrap (no network)'
    case 'seatbelt':
      return 'macOS Seatbelt (no network)'
    case 'docker':
      return 'Docker container (no network)'
    case 'node-permission':
      return 'Node --permission (FS & network restricted)'
    case 'unsafe-local':
      return 'Local subprocess (unsafe-local opt-in; no OS sandbox)'
  }
}

// ---------- Runtime & sandbox capability probing ----------

function findBinary(names: string[], extraCandidates: string[] = []): string | undefined {
  for (const name of names) {
    try {
      const out = execFileSync(process.platform === 'win32' ? 'where' : 'which', [name], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 1500,
      }).trim()
      const first = out.split(/\r?\n/)[0]?.trim()
      if (first && existsSync(first)) return first
    } catch {
      // Not on PATH
    }
  }
  for (const candidate of extraCandidates) {
    if (existsSync(candidate)) return candidate
  }
  return undefined
}

function probeNodePermissionFlag(nodePath: string): '--permission' | '--experimental-permission' | undefined {
  for (const flag of ['--permission', '--experimental-permission'] as const) {
    try {
      execFileSync(nodePath, [flag, '-e', 'process.exit(0)'], { stdio: 'ignore', timeout: 2000 })
      return flag
    } catch {
      // Try next flag
    }
  }
  return undefined
}

function probeBwrap(): boolean {
  if (process.platform !== 'linux') return false
  const bin = findBinary(['bwrap'], ['/usr/bin/bwrap', '/bin/bwrap'])
  if (!bin) return false
  const trueBin = existsSync('/usr/bin/true') ? '/usr/bin/true' : '/bin/true'
  const args = ['--unshare-all', '--die-with-parent', '--ro-bind', '/usr', '/usr']
  for (const p of ['/lib', '/lib64', '/bin', '/sbin']) {
    if (existsSync(p)) args.push('--ro-bind', p, p)
  }
  args.push('--', trueBin)
  try {
    execFileSync(bin, args, { stdio: 'ignore', timeout: 2500 })
    return true
  } catch {
    return false
  }
}

function probeSeatbelt(): boolean {
  if (process.platform !== 'darwin') return false
  if (!existsSync('/usr/bin/sandbox-exec')) return false
  try {
    execFileSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true'], {
      stdio: 'ignore',
      timeout: 2000,
    })
    return true
  } catch {
    return false
  }
}

function probeDocker(): boolean {
  const bin = findBinary(['docker'], ['/usr/bin/docker', '/usr/local/bin/docker'])
  if (!bin) return false
  try {
    execFileSync(bin, ['info', '--format', '{{.ServerVersion}}'], { stdio: 'ignore', timeout: 1500 })
    return true
  } catch {
    return false
  }
}

let cachedCaps: { modeEnv: CodeSandboxMode; caps: SandboxCapabilities } | undefined

export function resetSandboxCapabilitiesCache(): void {
  cachedCaps = undefined
}

function resolveBackendForLanguage(
  language: CodeExecutionLanguage,
  mode: CodeSandboxMode,
  info: { platform: NodeJS.Platform; pythonPath?: string; nodePermissionFlag?: string; bwrap: boolean; seatbelt: boolean; docker: boolean },
): CodeSandboxBackend | undefined {
  const hasLocalRuntime = language === 'javascript' || Boolean(info.pythonPath)

  if (mode === 'unsafe-local') return hasLocalRuntime ? 'unsafe-local' : undefined
  if (mode === 'bwrap') return info.bwrap && hasLocalRuntime ? 'bwrap' : undefined
  if (mode === 'seatbelt') return info.seatbelt && hasLocalRuntime ? 'seatbelt' : undefined
  if (mode === 'docker') return info.docker ? 'docker' : undefined
  if (mode === 'node-permission') return language === 'javascript' && info.nodePermissionFlag ? 'node-permission' : undefined

  // mode === 'auto': strongest verified isolation first; NEVER unsafe-local.
  if (info.platform === 'linux') {
    if (info.bwrap && hasLocalRuntime) return 'bwrap'
    if (info.docker) return 'docker'
    if (language === 'javascript' && info.nodePermissionFlag) return 'node-permission'
    return undefined
  }
  if (info.platform === 'darwin') {
    if (info.seatbelt && hasLocalRuntime) return 'seatbelt'
    if (info.docker) return 'docker'
    if (language === 'javascript' && info.nodePermissionFlag) return 'node-permission'
    return undefined
  }
  if (info.docker) return 'docker'
  if (language === 'javascript' && info.nodePermissionFlag) return 'node-permission'
  return undefined
}

export function detectSandboxCapabilities(): SandboxCapabilities {
  const modeEnv = sandboxModeFromEnv()
  if (cachedCaps && cachedCaps.modeEnv === modeEnv) return cachedCaps.caps

  const pythonPath = findBinary(
    ['python3', 'python'],
    ['/usr/bin/python3', '/usr/local/bin/python3', '/opt/homebrew/bin/python3', '/Library/Frameworks/Python.framework/Versions/Current/bin/python3'],
  )
  const nodePath = process.execPath
  const nodePermissionFlag = probeNodePermissionFlag(nodePath)
  const bwrap = probeBwrap()
  const seatbelt = probeSeatbelt()
  // Skip slow docker daemon probe when a local kernel sandbox already covers all languages in auto mode.
  const docker = modeEnv === 'docker' || (modeEnv === 'auto' && !bwrap && !seatbelt) ? probeDocker() : false

  const info = { platform: process.platform, pythonPath, nodePermissionFlag, bwrap, seatbelt, docker }
  const pyBackend = resolveBackendForLanguage('python', modeEnv, info)
  const jsBackend = resolveBackendForLanguage('javascript', modeEnv, info)

  const summaryParts: string[] = []
  if (pyBackend && pyBackend === jsBackend) {
    summaryParts.push(`Python & JS via ${sandboxLabel(pyBackend)}`)
  } else {
    if (pyBackend) summaryParts.push(`Python via ${sandboxLabel(pyBackend)}`)
    if (jsBackend) summaryParts.push(`JS via ${sandboxLabel(jsBackend)}`)
  }
  if (!summaryParts.length) {
    summaryParts.push(
      process.platform === 'linux'
        ? 'No sandbox available — install bubblewrap + python3 (`apt-get install -y bubblewrap python3`) or Docker'
        : 'No sandbox available — enable Docker or set LOOPENGINE_CODE_SANDBOX=unsafe-local for local dev only',
    )
  }

  const caps: SandboxCapabilities = {
    modeEnv,
    platform: process.platform,
    ...(pythonPath ? { pythonPath } : {}),
    nodePath,
    ...(nodePermissionFlag ? { nodePermissionFlag } : {}),
    bwrap,
    seatbelt,
    docker,
    backendFor: { python: pyBackend, javascript: jsBackend },
    summary: summaryParts.join('; '),
  }
  cachedCaps = { modeEnv, caps }
  return caps
}

// ---------- Concurrency semaphore ----------

let activeExecutions = 0
const waitQueue: Array<() => void> = []

function maxConcurrent(): number {
  const n = Number(process.env[CODE_MAX_CONCURRENT_ENV])
  return Number.isInteger(n) && n > 0 ? Math.min(n, 32) : 4
}

async function acquireSlot(signal?: AbortSignal): Promise<() => void> {
  if (signal?.aborted) throw new CodeSandboxError('Execution aborted.')
  if (activeExecutions < maxConcurrent()) {
    activeExecutions++
    let released = false
    return () => {
      if (released) return
      released = true
      activeExecutions--
      waitQueue.shift()?.()
    }
  }
  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      const idx = waitQueue.indexOf(wake)
      if (idx >= 0) waitQueue.splice(idx, 1)
      reject(new CodeSandboxError('Execution aborted while waiting for a sandbox slot.'))
    }
    const wake = () => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    waitQueue.push(wake)
  })
  activeExecutions++
  let released = false
  return () => {
    if (released) return
    released = true
    activeExecutions--
    waitQueue.shift()?.()
  }
}

// ---------- Input / Output staging helpers ----------

function isInsideDir(realTarget: string, realRoot: string): boolean {
  return realTarget === realRoot || realTarget.startsWith(realRoot + path.sep)
}

function stageInputFiles(inputFiles: string[] | undefined, inputDir: string, agentFiles?: AgentFiles): void {
  if (!inputFiles?.length) return
  if (inputFiles.length > MAX_INPUT_FILES) {
    throw new CodeSandboxError(`Too many input_files (${inputFiles.length}; max ${MAX_INPUT_FILES}).`)
  }
  const allowedRoots: string[] = [realpathSync(tmpdir())]
  if (agentFiles?.dir && existsSync(agentFiles.dir)) {
    allowedRoots.push(realpathSync(agentFiles.dir))
  }
  const usedNames = new Set<string>(['data.json'])

  for (const raw of inputFiles) {
    if (typeof raw !== 'string' || !raw.trim()) continue
    const candidate =
      agentFiles?.dir && !path.isAbsolute(raw.trim())
        ? path.resolve(agentFiles.dir, raw.trim())
        : path.resolve(raw.trim())
    let real: string
    try {
      real = realpathSync(candidate)
    } catch {
      throw new CodeSandboxError(`Input file not found: "${raw}".`)
    }
    if (!allowedRoots.some((root) => isInsideDir(real, root))) {
      throw new CodeSandboxError(`Input file "${raw}" is outside allowed directories (agent files or temp dir).`)
    }
    const st = statSync(real)
    if (!st.isFile()) throw new CodeSandboxError(`Input path "${raw}" is not a regular file.`)
    if (st.size > MAX_INPUT_FILE_BYTES) {
      throw new CodeSandboxError(`Input file "${raw}" exceeds 5 MB limit.`)
    }
    const base = path.basename(real).replace(/[^A-Za-z0-9._-]/g, '_') || 'file'
    let destName = base
    let n = 1
    while (usedNames.has(destName)) {
      destName = `${n++}_${base}`
    }
    usedNames.add(destName)
    copyFileSync(real, path.join(inputDir, destName))
  }
}

function collectOutputFiles(outputDir: string, persistOutputs: boolean, agentFiles?: AgentFiles): SandboxOutputFile[] {
  if (!existsSync(outputDir)) return []
  const collected: Array<{ name: string; src: string; bytes: number }> = []
  let totalBytes = 0

  for (const entry of readdirSync(outputDir)) {
    if (collected.length >= MAX_OUTPUT_FILES) break
    const full = path.join(outputDir, entry)
    let st
    try {
      st = lstatSync(full)
    } catch {
      continue
    }
    // Never follow symlinks created inside the sandbox.
    if (!st.isFile() || st.isSymbolicLink()) continue
    if (totalBytes + st.size > MAX_OUTPUT_TOTAL_BYTES) continue
    totalBytes += st.size
    const safeName = entry.replace(/[^A-Za-z0-9._-]/g, '_') || `output_${collected.length + 1}`
    collected.push({ name: safeName, src: full, bytes: st.size })
  }

  if (!collected.length) return []
  if (!persistOutputs || !agentFiles) {
    return collected.map((f) => ({ name: f.name, bytes: f.bytes, ephemeral: true }))
  }

  const runFolder = `exec-${randomBytes(4).toString('hex')}`
  const destDir = path.join(agentFiles.dir, runFolder)
  mkdirSync(destDir, { recursive: true })
  return collected.map((f) => {
    const rel = path.join(runFolder, f.name)
    const dest = path.join(destDir, f.name)
    copyFileSync(f.src, dest)
    return {
      name: f.name,
      bytes: f.bytes,
      path: rel,
      link: agentFiles.link(rel),
    }
  })
}

// ---------- Backend command builders ----------

function sbplQuote(p: string): string {
  return `"${p.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

function buildSeatbeltProfile(workDir: string, runtimeBin: string, rpcSocketPath?: string): string {
  const realRuntime = realpathSync(runtimeBin)
  const runtimePrefix = path.dirname(path.dirname(realRuntime))
  const cwd = realpathSync(process.cwd())
  const home = homedir()

  const rules: string[] = [
    '(version 1)',
    '(allow default)',
    '(deny network*)',
  ]
  if (rpcSocketPath) {
    rules.push(`(allow network-outbound (remote unix-socket (path-literal ${sbplQuote(rpcSocketPath)})))`)
  }
  rules.push(
    '(deny file-write*)',
    `(allow file-write* (subpath ${sbplQuote(workDir)}) (literal "/dev/null") (literal "/dev/zero"))`,
    '(deny file-read* (subpath "/Users") (subpath "/home") (subpath "/root") (literal "/etc/shadow"))',
  )
  // Allow runtime libraries if node/python lives under /Users (e.g. nvm, pyenv, mise)
  if (runtimePrefix.startsWith('/Users/') || runtimePrefix.startsWith('/home/')) {
    rules.push(`(allow file-read* (subpath ${sbplQuote(runtimePrefix)}))`)
  }
  // Always deny workspace root (blocks .env, agents/, .scheduler/) and credential folders
  const sensitive = [
    cwd,
    path.join(home, '.ssh'),
    path.join(home, '.aws'),
    path.join(home, '.gnupg'),
    path.join(home, '.kube'),
    path.join(home, '.docker'),
    path.join(home, '.config'),
  ]
  for (const s of sensitive) {
    rules.push(`(deny file-read* (subpath ${sbplQuote(s)}))`)
  }
  // Always allow ephemeral workDir (and RPC socket parent if outside workDir)
  rules.push(`(allow file-read* (subpath ${sbplQuote(workDir)}))`)
  if (rpcSocketPath) {
    rules.push(`(allow file-read* (subpath ${sbplQuote(path.dirname(rpcSocketPath))}))`)
  }
  return rules.join('\n')
}

function writeNodeNetGuard(workDir: string, rpcSocketPath?: string): string {
  const guardPath = path.join(workDir, '_le_net_guard.mjs')
  const src = `
import net from 'node:net'
import http from 'node:http'
import https from 'node:https'
import dns from 'node:dns'
import dgram from 'node:dgram'

const ALLOWED_SOCKET = ${JSON.stringify(rpcSocketPath ?? '')}
const deny = () => { throw new Error('EACCES: outbound network is disabled in LoopEngine code sandbox') }

const origConnect = net.Socket.prototype.connect
net.Socket.prototype.connect = function (...args) {
  const first = args[0]
  const target = typeof first === 'string' ? first : (first && typeof first === 'object' ? first.path : undefined)
  if (ALLOWED_SOCKET && target === ALLOWED_SOCKET) return origConnect.apply(this, args)
  deny()
}
http.request = deny
http.get = deny
https.request = deny
https.get = deny
dns.lookup = (_h, _o, cb) => { const fn = typeof _o === 'function' ? _o : cb; if (typeof fn === 'function') fn(new Error('EACCES: DNS disabled in sandbox')); else deny() }
dgram.createSocket = deny
if (typeof globalThis.fetch === 'function') globalThis.fetch = async () => deny()
if (typeof globalThis.WebSocket !== 'undefined') globalThis.WebSocket = class { constructor() { deny() } }
`
  writeFileSync(guardPath, src, 'utf8')
  return guardPath
}

function sanitizedEnv(workDir: string, runtimeBin: string, tz: string): NodeJS.ProcessEnv {
  const binDir = path.dirname(runtimeBin)
  const basePath = '/usr/local/bin:/usr/bin:/bin'
  return {
    PATH: binDir && !basePath.split(':').includes(binDir) ? `${binDir}:${basePath}` : basePath,
    HOME: workDir,
    TMPDIR: workDir,
    TZ: tz,
    LC_ALL: 'C.UTF-8',
    LANG: 'C.UTF-8',
    PYTHONNOUSERSITE: '1',
    PYTHONDONTWRITEBYTECODE: '1',
    PYTHONIOENCODING: 'utf-8',
  }
}

interface SpawnSpec {
  command: string
  args: string[]
  cwd: string
  env: NodeJS.ProcessEnv
  dockerContainerName?: string
}

function buildSpawnSpec(params: {
  backend: CodeSandboxBackend
  language: CodeExecutionLanguage
  caps: SandboxCapabilities
  workDir: string
  inputDir: string
  scriptName: string
  tz: string
  dockerImage?: string
  rpcBridge?: CodeRpcBridge
}): SpawnSpec {
  const { backend, language, caps, workDir, inputDir, scriptName, tz, dockerImage, rpcBridge } = params
  const scriptInWork = path.join(workDir, scriptName)

  if (backend === 'docker') {
    const containerName = `le-exec-${randomBytes(5).toString('hex')}`
    const image =
      language === 'python'
        ? dockerImage || process.env[CODE_DOCKER_PYTHON_IMAGE_ENV]?.trim() || 'python:3.12-slim'
        : process.env[CODE_DOCKER_NODE_IMAGE_ENV]?.trim() || 'node:22-slim'
    const args = [
      'run',
      '--rm',
      '--init',
      '--name',
      containerName,
      '--network=none',
      '--read-only',
      '--cap-drop=ALL',
      '--security-opt=no-new-privileges',
      '--memory=256m',
      '--cpus=1',
      '--pids-limit=64',
      '--user=65534:65534',
      '--tmpfs',
      '/tmp:rw,noexec,nosuid,size=64m',
      '-v',
      `${workDir}:/work:rw`,
      '-v',
      `${inputDir}:/work/input:ro`,
      ...(rpcBridge ? ['-v', `${rpcBridge.dir}:/run/le:rw`] : []),
      '-w',
      '/work',
      '-e',
      'HOME=/work',
      '-e',
      'TMPDIR=/tmp',
      '-e',
      `TZ=${tz}`,
      '-e',
      'PYTHONNOUSERSITE=1',
      '-e',
      'PYTHONDONTWRITEBYTECODE=1',
      '-e',
      'PYTHONIOENCODING=utf-8',
      image,
      language === 'python' ? 'python3' : 'node',
      `/work/${scriptName}`,
    ]
    return { command: 'docker', args, cwd: workDir, env: { PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin' }, dockerContainerName: containerName }
  }

  const runtimeBin = language === 'python' ? caps.pythonPath! : caps.nodePath

  if (backend === 'bwrap') {
    const args = ['--unshare-all', '--die-with-parent', '--new-session']
    for (const ro of ['/usr', '/lib', '/lib64', '/bin', '/sbin', '/etc/alternatives', '/etc/ld.so.cache', '/etc/ssl', '/etc/localtime']) {
      if (existsSync(ro)) args.push('--ro-bind', ro, ro)
    }
    const realBin = realpathSync(runtimeBin)
    const prefix = path.dirname(path.dirname(realBin))
    if (prefix && !['/usr', '/usr/local', '/bin', '/sbin', '/'].includes(prefix) && existsSync(prefix)) {
      args.push('--ro-bind', prefix, prefix)
    }
    args.push(
      '--proc',
      '/proc',
      '--dev',
      '/dev',
      '--tmpfs',
      '/tmp',
      '--bind',
      workDir,
      '/work',
      '--ro-bind',
      inputDir,
      '/work/input',
      ...(rpcBridge ? ['--bind', rpcBridge.dir, '/run/le'] : []),
      '--chdir',
      '/work',
      '--clearenv',
      '--setenv',
      'PATH',
      `${path.dirname(runtimeBin)}:/usr/local/bin:/usr/bin:/bin`,
      '--setenv',
      'HOME',
      '/work',
      '--setenv',
      'TMPDIR',
      '/tmp',
      '--setenv',
      'TZ',
      tz,
      '--setenv',
      'PYTHONNOUSERSITE',
      '1',
      '--setenv',
      'PYTHONDONTWRITEBYTECODE',
      '1',
      '--setenv',
      'PYTHONIOENCODING',
      'utf-8',
      '--',
      runtimeBin,
      `/work/${scriptName}`,
    )
    return { command: 'bwrap', args, cwd: workDir, env: { PATH: process.env.PATH ?? '/usr/bin:/bin' } }
  }

  if (backend === 'seatbelt') {
    const profile = buildSeatbeltProfile(workDir, runtimeBin, rpcBridge?.socketPath)
    return {
      command: '/usr/bin/sandbox-exec',
      args: ['-p', profile, runtimeBin, scriptInWork],
      cwd: workDir,
      env: sanitizedEnv(workDir, runtimeBin, tz),
    }
  }

  if (backend === 'node-permission') {
    const guardPath = writeNodeNetGuard(workDir, rpcBridge?.socketPath)
    const flag = caps.nodePermissionFlag ?? '--permission'
    return {
      command: runtimeBin,
      args: [
        flag,
        `--allow-fs-read=${workDir}`,
        `--allow-fs-write=${workDir}`,
        ...(rpcBridge ? [`--allow-fs-read=${rpcBridge.dir}`, `--allow-fs-write=${rpcBridge.dir}`] : []),
        '--import',
        guardPath,
        scriptInWork,
      ],
      cwd: workDir,
      env: sanitizedEnv(workDir, runtimeBin, tz),
    }
  }

  // unsafe-local (explicit opt-in only)
  return {
    command: runtimeBin,
    args: [scriptInWork],
    cwd: workDir,
    env: sanitizedEnv(workDir, runtimeBin, tz),
  }
}

// ---------- Main execution entry point ----------

export async function executeSandboxedCode(req: SandboxExecRequest): Promise<SandboxExecResult> {
  if (!VALID_LANGS.has(req.language)) {
    throw new CodeSandboxError(`Unsupported language "${String(req.language)}". Use "python" or "javascript".`)
  }
  if (typeof req.code !== 'string' || !req.code.trim()) {
    throw new CodeSandboxError('code must be a non-empty string.')
  }
  if (req.code.length > MAX_CODE_CHARS) {
    throw new CodeSandboxError(`code is too long (${req.code.length} chars; max ${MAX_CODE_CHARS}).`)
  }

  const caps = detectSandboxCapabilities()
  const backend = caps.backendFor[req.language]
  if (!backend) {
    throw new CodeSandboxError(
      `No sandbox backend available for ${req.language} (mode=${caps.modeEnv}). ${caps.summary}.`,
    )
  }

  const timeoutMs = clampCodeTimeoutMs(req.timeoutMs)
  const release = await acquireSlot(req.signal)
  const tz = workspaceTimeZone()
  const workDir = realpathSync(mkdtempSync(path.join(tmpdir(), `le-x-${randomBytes(3).toString('hex')}-`)))
  const inputDir = path.join(workDir, 'input')
  const outputDir = path.join(workDir, 'output')

  try {
    mkdirSync(inputDir, { recursive: true })
    mkdirSync(outputDir, { recursive: true })

    if (req.inputJson !== undefined) {
      const jsonText = JSON.stringify(req.inputJson, null, 2)
      if (Buffer.byteLength(jsonText, 'utf8') > MAX_INPUT_JSON_BYTES) {
        throw new CodeSandboxError('input_json exceeds 5 MB limit.')
      }
      writeFileSync(path.join(inputDir, 'data.json'), jsonText, 'utf8')
    }
    stageInputFiles(req.inputFiles, inputDir, req.agentFiles)

    // Write read-only input permissions before running script
    for (const f of readdirSync(inputDir)) {
      try { chmodSync(path.join(inputDir, f), 0o444) } catch {}
    }

    const scriptName = req.language === 'python' ? 'script.py' : 'script.mjs'
    writeFileSync(path.join(workDir, scriptName), req.code, 'utf8')

    // Generate PTC helper module inside workDir when RPC bridge is attached
    if (req.rpcBridge) {
      const sockInSandbox = backend === 'docker' || backend === 'bwrap' ? '/run/le/r.sock' : req.rpcBridge.socketPath
      if (req.language === 'python') writePythonRpcClient(workDir, sockInSandbox)
      else writeJsRpcClient(workDir, sockInSandbox)
    }

    if (backend === 'docker') {
      // Container runs as uid 65534; allow it to write /work/output.
      chmodSync(workDir, 0o777)
      chmodSync(outputDir, 0o777)
    }

    const spec = buildSpawnSpec({
      backend,
      language: req.language,
      caps,
      workDir,
      inputDir,
      scriptName,
      tz,
      dockerImage: req.dockerImage,
      rpcBridge: req.rpcBridge,
    })

    const started = Date.now()
    const run = await runChild(spec, timeoutMs, req.signal)
    const durationMs = Date.now() - started
    const outputFiles = collectOutputFiles(outputDir, req.persistOutputs !== false, req.agentFiles)

    return {
      ok: !run.timedOut && !run.aborted && run.exitCode === 0,
      language: req.language,
      sandbox: backend,
      exitCode: run.exitCode,
      timedOut: run.timedOut,
      aborted: run.aborted,
      durationMs,
      stdout: run.stdout,
      stderr: run.stderr,
      outputFiles,
    }
  } finally {
    release()
    try {
      // Restore write permission on input files so rmSync succeeds cleanly.
      if (existsSync(inputDir)) {
        for (const f of readdirSync(inputDir)) {
          try { chmodSync(path.join(inputDir, f), 0o600) } catch {}
        }
      }
      rmSync(workDir, { recursive: true, force: true })
    } catch {
      // Best-effort cleanup.
    }
  }
}

function appendCapped(chunks: Buffer[], totalRef: { bytes: number; truncated: boolean }, chunk: Buffer): void {
  if (totalRef.bytes >= MAX_STREAM_BYTES) {
    totalRef.truncated = true
    return
  }
  const remain = MAX_STREAM_BYTES - totalRef.bytes
  if (chunk.length <= remain) {
    chunks.push(chunk)
    totalRef.bytes += chunk.length
  } else {
    chunks.push(chunk.subarray(0, remain))
    totalRef.bytes += remain
    totalRef.truncated = true
  }
}

function runChild(
  spec: SpawnSpec,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ exitCode: number | null; timedOut: boolean; aborted: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const useGroup = process.platform !== 'win32'
    const child = spawn(spec.command, spec.args, {
      cwd: spec.cwd,
      env: spec.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: useGroup,
    })

    const outChunks: Buffer[] = []
    const errChunks: Buffer[] = []
    const outState = { bytes: 0, truncated: false }
    const errState = { bytes: 0, truncated: false }
    let timedOut = false
    let aborted = false
    let settled = false

    const killTree = () => {
      if (spec.dockerContainerName) {
        try {
          execFileSync('docker', ['rm', '-f', spec.dockerContainerName], { stdio: 'ignore', timeout: 3000 })
        } catch {}
      }
      if (child.pid) {
        try {
          if (useGroup) process.kill(-child.pid, 'SIGKILL')
          else child.kill('SIGKILL')
        } catch {}
      }
    }

    const timer = setTimeout(() => {
      timedOut = true
      killTree()
    }, timeoutMs)

    const onAbort = () => {
      aborted = true
      killTree()
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    child.stdout?.on('data', (c: Buffer) => appendCapped(outChunks, outState, c))
    child.stderr?.on('data', (c: Buffer) => appendCapped(errChunks, errState, c))

    child.once('error', (err) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      reject(new CodeSandboxError(`Failed to launch sandbox (${spec.command}): ${err.message}`))
    })

    child.once('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      const fmt = (chunks: Buffer[], truncated: boolean) => {
        const s = Buffer.concat(chunks).toString('utf8')
        return truncated ? `${s}\n[…output truncated at ${MAX_STREAM_BYTES} bytes]` : s
      }
      resolve({
        exitCode: code,
        timedOut,
        aborted,
        stdout: fmt(outChunks, outState.truncated),
        stderr: fmt(errChunks, errState.truncated),
      })
    })
  })
}
