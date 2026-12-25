// Tiered sandboxed code execution runner for `system_execute_code`.
//
// Designed to provide real OS/container isolation across LoopEngine's deployment
// targets without ever silently degrading to an unsandboxed or network-open runtime:
//
// - Linux VPS / Fly.io Machines: `bwrap` (bubblewrap) with `--unshare-all`
//   (mount, user, PID, IPC, UTS, and network namespaces) + read-only `/work` &
//   `/work/input` + writable `/work/output` + `--clearenv` + RSS memory cap.
// - macOS local dev: Apple `sandbox-exec` (Seatbelt) denying network, denying
//   cross-process signals/info/`kern.proc*` sysctls, denying `process-fork`,
//   denying reads of workspace/home secrets, restricting writes strictly to
//   `output/` + scratch `TMPDIR`, and enforcing a host RSS memory watchdog.
// - Docker hosts: ephemeral `--rm --network=none --read-only --cap-drop=ALL
//   --memory=256m --memory-swap=256m --cpus=1 --pids-limit=64 --user=65534:65534`
//   with `/work` & `/work/input` mounted `:ro` and only `/work/output` `:rw`.
// - Explicit opt-in ONLY (never selected by `auto`):
//   - `LOOPENGINE_CODE_SANDBOX=node-permission` (JS FS restriction; NO kernel network isolation)
//   - `LOOPENGINE_CODE_SANDBOX=unsafe-local` (dev-only; NO OS sandbox)
import { randomBytes } from 'node:crypto'
import { execFile, execFileSync, spawn } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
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
export const CODE_MAX_MEMORY_MB_ENV = 'LOOPENGINE_CODE_MAX_MEMORY_MB'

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
  /** Override max resident memory in MB (default LOOPENGINE_CODE_MAX_MEMORY_MB or 256). */
  maxMemoryMb?: number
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
  memoryLimitExceeded: boolean
  aborted: boolean
  durationMs: number
  stdout: string
  stderr: string
  outputFiles: SandboxOutputFile[]
  outputWarnings: string[]
}

export class CodeSandboxError extends Error {}

export const DEFAULT_CODE_TIMEOUT_MS = 30_000
export const MIN_CODE_TIMEOUT_MS = 1_000
export const MAX_CODE_TIMEOUT_MS = 120_000
export const DEFAULT_CODE_MEMORY_MB = 256
export const MIN_CODE_MEMORY_MB = 64
export const MAX_CODE_MEMORY_MB = 2048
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

export function clampMemoryMb(raw?: unknown): number {
  const n = Number(raw ?? process.env[CODE_MAX_MEMORY_MB_ENV])
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_CODE_MEMORY_MB
  return Math.min(Math.max(Math.round(n), MIN_CODE_MEMORY_MB), MAX_CODE_MEMORY_MB)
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
      return 'Node --permission (FS restricted; NO kernel network isolation)'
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

  // mode === 'auto': ONLY select real kernel/container network-isolated sandboxes.
  // Never silently fall back to `node-permission` (no kernel network isolation) or `unsafe-local`.
  if (info.platform === 'linux') {
    if (info.bwrap && hasLocalRuntime) return 'bwrap'
    if (info.docker) return 'docker'
    return undefined
  }
  if (info.platform === 'darwin') {
    if (info.seatbelt && hasLocalRuntime) return 'seatbelt'
    if (info.docker) return 'docker'
    return undefined
  }
  if (info.docker) return 'docker'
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
        ? 'No offline sandbox available — install bubblewrap + python3 (`apt-get install -y bubblewrap python3`) or Docker'
        : 'No offline sandbox available — enable Docker or explicitly opt into LOOPENGINE_CODE_SANDBOX=node-permission / unsafe-local for local dev',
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

function collectOutputFiles(
  outputDir: string,
  expectedRealOutputDir: string,
  persistOutputs: boolean,
  agentFiles?: AgentFiles,
): { files: SandboxOutputFile[]; warnings: string[] } {
  const warnings: string[] = []
  if (!existsSync(outputDir)) return { files: [], warnings }

  // Defense-in-depth against symlink swap of the output directory itself!
  let dirLstat
  try {
    dirLstat = lstatSync(outputDir)
  } catch {
    return { files: [], warnings }
  }
  if (!dirLstat.isDirectory() || dirLstat.isSymbolicLink()) {
    warnings.push('Rejected output directory: output path was replaced with a symlink or non-directory.')
    return { files: [], warnings }
  }
  let realOutDir: string
  try {
    realOutDir = realpathSync(outputDir)
  } catch {
    warnings.push('Rejected output directory: could not resolve output directory path.')
    return { files: [], warnings }
  }
  if (realOutDir !== expectedRealOutputDir) {
    warnings.push('Rejected output directory: resolved path escaped the sandbox output directory.')
    return { files: [], warnings }
  }

  const collected: Array<{ name: string; src: string; bytes: number }> = []
  let totalBytes = 0
  const rawEntries = readdirSync(realOutDir).sort()

  for (const entry of rawEntries) {
    const full = path.join(realOutDir, entry)
    let st
    try {
      st = lstatSync(full)
    } catch {
      continue
    }
    if (st.isSymbolicLink()) {
      warnings.push(`Skipped "${entry}": symlinks in output/ are not allowed.`)
      continue
    }
    if (!st.isFile()) {
      warnings.push(`Skipped "${entry}": only regular files directly inside output/ are collected.`)
      continue
    }
    let realFile: string
    try {
      realFile = realpathSync(full)
    } catch {
      continue
    }
    if (!isInsideDir(realFile, expectedRealOutputDir)) {
      warnings.push(`Skipped "${entry}": file resolves outside sandbox output directory.`)
      continue
    }
    if (collected.length >= MAX_OUTPUT_FILES) {
      warnings.push(`Skipped "${entry}": exceeded max ${MAX_OUTPUT_FILES} output files.`)
      continue
    }
    if (totalBytes + st.size > MAX_OUTPUT_TOTAL_BYTES) {
      warnings.push(`Skipped "${entry}" (${st.size} bytes): exceeded total ${Math.round(MAX_OUTPUT_TOTAL_BYTES / (1024 * 1024))} MB output limit.`)
      continue
    }
    totalBytes += st.size
    const safeName = entry.replace(/[^A-Za-z0-9._-]/g, '_') || `output_${collected.length + 1}`
    collected.push({ name: safeName, src: realFile, bytes: st.size })
  }

  if (!collected.length) return { files: [], warnings }
  if (!persistOutputs || !agentFiles) {
    return {
      files: collected.map((f) => ({ name: f.name, bytes: f.bytes, ephemeral: true })),
      warnings,
    }
  }

  const runFolder = `exec-${randomBytes(4).toString('hex')}`
  const destDir = path.join(agentFiles.dir, runFolder)
  mkdirSync(destDir, { recursive: true })
  return {
    files: collected.map((f) => {
      const rel = path.join(runFolder, f.name)
      const dest = path.join(destDir, f.name)
      copyFileSync(f.src, dest)
      return {
        name: f.name,
        bytes: f.bytes,
        path: rel,
        link: agentFiles.link(rel),
      }
    }),
    warnings,
  }
}

// ---------- Backend command builders ----------

function sbplQuote(p: string): string {
  return `"${p.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

function buildSeatbeltProfile(params: {
  workDir: string
  outputDir: string
  scratchTmpDir: string
  runtimeBin: string
  rpcSocketPath?: string
}): string {
  const { workDir, outputDir, scratchTmpDir, runtimeBin, rpcSocketPath } = params
  const realRuntime = realpathSync(runtimeBin)
  const runtimePrefix = path.dirname(path.dirname(realRuntime))
  const cwd = realpathSync(process.cwd())
  const home = homedir()

  const rules: string[] = [
    '(version 1)',
    '(allow default)',
    // Network: completely offline except the optional per-call PTC Unix socket.
    '(deny network*)',
  ]
  if (rpcSocketPath) {
    rules.push(`(allow network-outbound (remote unix-socket (path-literal ${sbplQuote(rpcSocketPath)})))`)
  }
  rules.push(
    // Process & kernel isolation: cannot see, inspect memory/env of, or signal other processes, and cannot fork.
    '(deny signal)',
    '(allow signal (target self))',
    '(deny process-info*)',
    '(allow process-info* (target self))',
    '(deny sysctl-read (sysctl-name-prefix "kern.proc"))',
    '(deny mach-priv-task-port)',
    '(deny mach-priv-host-port)',
    '(deny process-fork)',
    // Filesystem writes: ONLY children of outputDir and scratchTmpDir are writable.
    // Deny unlink/create/mode on the literal outputDir/scratchTmpDir mount roots themselves
    // so a script can never rmdir/rename/replace output/ with a symlink.
    '(deny file-write*)',
    `(allow file-write* (subpath ${sbplQuote(outputDir)}) (subpath ${sbplQuote(scratchTmpDir)}) (literal "/dev/null") (literal "/dev/zero"))`,
    `(deny file-write-unlink (literal ${sbplQuote(outputDir)}) (literal ${sbplQuote(scratchTmpDir)}))`,
    `(deny file-write-create (literal ${sbplQuote(outputDir)}) (literal ${sbplQuote(scratchTmpDir)}))`,
    `(deny file-write-mode (literal ${sbplQuote(outputDir)}) (literal ${sbplQuote(scratchTmpDir)}))`,
    // Filesystem reads: deny home/user dirs and workspace root.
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
  // Allow reading ephemeral sandbox dirs (and RPC socket parent if outside workDir)
  rules.push(`(allow file-read* (subpath ${sbplQuote(workDir)}) (subpath ${sbplQuote(scratchTmpDir)}))`)
  if (rpcSocketPath) {
    rules.push(`(allow file-read* (subpath ${sbplQuote(path.dirname(rpcSocketPath))}))`)
  }
  return rules.join('\n')
}

function sanitizedEnv(homeDir: string, tmpDirPath: string, runtimeBin: string, tz: string): NodeJS.ProcessEnv {
  const binDir = path.dirname(runtimeBin)
  const basePath = '/usr/local/bin:/usr/bin:/bin'
  return {
    PATH: binDir && !basePath.split(':').includes(binDir) ? `${binDir}:${basePath}` : basePath,
    HOME: homeDir,
    TMPDIR: tmpDirPath,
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
  outputDir: string
  scratchTmpDir: string
  scriptName: string
  tz: string
  maxMemoryMb: number
  dockerImage?: string
  rpcBridge?: CodeRpcBridge
}): SpawnSpec {
  const { backend, language, caps, workDir, inputDir, outputDir, scratchTmpDir, scriptName, tz, maxMemoryMb, dockerImage, rpcBridge } = params
  const scriptInWork = path.join(workDir, scriptName)
  const nodeMemFlag = `--max-old-space-size=${maxMemoryMb}`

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
      `--memory=${maxMemoryMb}m`,
      `--memory-swap=${maxMemoryMb}m`,
      '--cpus=1',
      '--pids-limit=64',
      '--user=65534:65534',
      '--tmpfs',
      '/tmp:rw,noexec,nosuid,size=64m',
      // Mount /work and /work/input READ-ONLY; ONLY /work/output is writable
      // so the script can never replace /work/output or /work/input with symlinks.
      '-v',
      `${workDir}:/work:ro`,
      '-v',
      `${inputDir}:/work/input:ro`,
      '-v',
      `${outputDir}:/work/output:rw`,
      ...(rpcBridge ? ['-v', `${rpcBridge.dir}:/run/le:rw`] : []),
      '-w',
      '/work',
      '-e',
      'HOME=/tmp',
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
      ...(language === 'python' ? ['python3', `/work/${scriptName}`] : ['node', nodeMemFlag, `/work/${scriptName}`]),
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
      // /work and /work/input are read-only; ONLY /work/output is writable.
      '--ro-bind',
      workDir,
      '/work',
      '--ro-bind',
      inputDir,
      '/work/input',
      '--bind',
      outputDir,
      '/work/output',
      ...(rpcBridge ? ['--bind', rpcBridge.dir, '/run/le'] : []),
      '--chdir',
      '/work',
      '--clearenv',
      '--setenv',
      'PATH',
      `${path.dirname(runtimeBin)}:/usr/local/bin:/usr/bin:/bin`,
      '--setenv',
      'HOME',
      '/tmp',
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
      ...(language === 'python' ? [runtimeBin, `/work/${scriptName}`] : [runtimeBin, nodeMemFlag, `/work/${scriptName}`]),
    )
    return { command: 'bwrap', args, cwd: workDir, env: { PATH: process.env.PATH ?? '/usr/bin:/bin' } }
  }

  if (backend === 'seatbelt') {
    const profile = buildSeatbeltProfile({
      workDir,
      outputDir,
      scratchTmpDir,
      runtimeBin,
      rpcSocketPath: rpcBridge?.socketPath,
    })
    return {
      command: '/usr/bin/sandbox-exec',
      args: [
        '-p',
        profile,
        runtimeBin,
        ...(language === 'javascript' ? [nodeMemFlag] : []),
        scriptInWork,
      ],
      cwd: workDir,
      env: sanitizedEnv(scratchTmpDir, scratchTmpDir, runtimeBin, tz),
    }
  }

  if (backend === 'node-permission') {
    const flag = caps.nodePermissionFlag ?? '--permission'
    return {
      command: runtimeBin,
      args: [
        flag,
        nodeMemFlag,
        `--allow-fs-read=${workDir}`,
        `--allow-fs-read=${scratchTmpDir}`,
        `--allow-fs-write=${outputDir}`,
        `--allow-fs-write=${scratchTmpDir}`,
        ...(rpcBridge ? [`--allow-fs-read=${rpcBridge.dir}`, `--allow-fs-write=${rpcBridge.dir}`] : []),
        scriptInWork,
      ],
      cwd: workDir,
      env: sanitizedEnv(scratchTmpDir, scratchTmpDir, runtimeBin, tz),
    }
  }

  // unsafe-local (explicit opt-in only)
  return {
    command: runtimeBin,
    args: [...(language === 'javascript' ? [nodeMemFlag] : []), scriptInWork],
    cwd: workDir,
    env: sanitizedEnv(scratchTmpDir, scratchTmpDir, runtimeBin, tz),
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
  const maxMemoryMb = clampMemoryMb(req.maxMemoryMb)
  const release = await acquireSlot(req.signal)
  const tz = workspaceTimeZone()

  // Separate sandbox root with `work/`, `work/input`, `work/output`, and sibling `tmp/`.
  // For bwrap & docker, sibling `input/` and `output/` are mounted over stub dirs inside
  // read-only `/work`; for seatbelt/node-permission, only `work/output` and `tmp/` are writable.
  const execRoot = realpathSync(mkdtempSync(path.join(tmpdir(), `le-x-${randomBytes(3).toString('hex')}-`)))
  const workDir = path.join(execRoot, 'work')
  const scratchTmpDir = path.join(execRoot, 'tmp')
  const separateMounts = backend === 'bwrap' || backend === 'docker'
  const inputDir = separateMounts ? path.join(execRoot, 'input') : path.join(workDir, 'input')
  const outputDir = separateMounts ? path.join(execRoot, 'output') : path.join(workDir, 'output')

  try {
    mkdirSync(workDir, { recursive: true })
    mkdirSync(scratchTmpDir, { recursive: true })
    mkdirSync(inputDir, { recursive: true })
    mkdirSync(outputDir, { recursive: true })
    if (separateMounts) {
      // Empty mountpoint stubs inside read-only /work for bwrap & docker.
      mkdirSync(path.join(workDir, 'input'), { recursive: true })
      mkdirSync(path.join(workDir, 'output'), { recursive: true })
    }

    const expectedRealInputDir = realpathSync(inputDir)
    const expectedRealOutputDir = realpathSync(outputDir)

    if (req.inputJson !== undefined) {
      const jsonText = JSON.stringify(req.inputJson, null, 2)
      if (Buffer.byteLength(jsonText, 'utf8') > MAX_INPUT_JSON_BYTES) {
        throw new CodeSandboxError('input_json exceeds 5 MB limit.')
      }
      writeFileSync(path.join(inputDir, 'data.json'), jsonText, 'utf8')
    }
    stageInputFiles(req.inputFiles, inputDir, req.agentFiles)

    // Make staged input files read-only before running script
    for (const f of readdirSync(inputDir)) {
      try { chmodSync(path.join(inputDir, f), 0o444) } catch {}
    }

    const scriptName = req.language === 'python' ? 'script.py' : 'script.mjs'
    writeFileSync(path.join(workDir, scriptName), req.code, 'utf8')

    // Generate PTC helper module inside workDir when RPC bridge is attached
    if (req.rpcBridge) {
      const sockInSandbox = separateMounts ? '/run/le/r.sock' : req.rpcBridge.socketPath
      if (req.language === 'python') writePythonRpcClient(workDir, sockInSandbox)
      else writeJsRpcClient(workDir, sockInSandbox)
    }

    if (backend === 'docker') {
      // Container runs as uid 65534; allow it to write /work/output only.
      chmodSync(outputDir, 0o777)
    } else if (backend === 'seatbelt' || backend === 'node-permission') {
      // Freeze workDir and inputDir mode bits as read-only (0o555) so neither
      // output/ nor input/ can be unlinked, renamed, or replaced with symlinks.
      try { chmodSync(inputDir, 0o555) } catch {}
      try { chmodSync(workDir, 0o555) } catch {}
    }

    const spec = buildSpawnSpec({
      backend,
      language: req.language,
      caps,
      workDir,
      inputDir,
      outputDir,
      scratchTmpDir,
      scriptName,
      tz,
      maxMemoryMb,
      dockerImage: req.dockerImage,
      rpcBridge: req.rpcBridge,
    })

    const started = Date.now()
    const run = await runChild(spec, timeoutMs, maxMemoryMb, backend === 'docker', req.signal)
    const durationMs = Date.now() - started

    // Verify inputDir was not swapped before any cleanup; collectOutputFiles verifies outputDir itself too.
    const collected = collectOutputFiles(outputDir, expectedRealOutputDir, req.persistOutputs !== false, req.agentFiles)

    // Restore write bit on real input files (strictly skipping symlinks) before rmSync
    try {
      const inLstat = lstatSync(inputDir)
      if (inLstat.isDirectory() && !inLstat.isSymbolicLink() && realpathSync(inputDir) === expectedRealInputDir) {
        for (const f of readdirSync(expectedRealInputDir)) {
          const full = path.join(expectedRealInputDir, f)
          try {
            const fst = lstatSync(full)
            if (!fst.isSymbolicLink() && fst.isFile()) chmodSync(full, 0o600)
          } catch {}
        }
      }
    } catch {}

    return {
      ok: !run.timedOut && !run.memoryLimitExceeded && !run.aborted && run.exitCode === 0,
      language: req.language,
      sandbox: backend,
      exitCode: run.exitCode,
      timedOut: run.timedOut,
      memoryLimitExceeded: run.memoryLimitExceeded,
      aborted: run.aborted,
      durationMs,
      stdout: run.stdout,
      stderr: run.stderr,
      outputFiles: collected.files,
      outputWarnings: collected.warnings,
    }
  } finally {
    release()
    try {
      // Restore write bit on real workDir & inputDir (strictly skipping symlinks) before rmSync.
      if (existsSync(workDir)) {
        const wst = lstatSync(workDir)
        if (wst.isDirectory() && !wst.isSymbolicLink()) chmodSync(workDir, 0o700)
      }
      if (existsSync(inputDir)) {
        const st = lstatSync(inputDir)
        if (st.isDirectory() && !st.isSymbolicLink()) {
          chmodSync(inputDir, 0o700)
          for (const f of readdirSync(inputDir)) {
            const p = path.join(inputDir, f)
            try {
              const fst = lstatSync(p)
              if (!fst.isSymbolicLink() && fst.isFile()) chmodSync(p, 0o600)
            } catch {}
          }
        }
      }
      rmSync(execRoot, { recursive: true, force: true })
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

function readVmRssKbLinux(pid: number): number {
  try {
    const status = readFileSync(`/proc/${pid}/status`, 'utf8')
    const m = /^VmRSS:\s+(\d+)\s+kB/m.exec(status)
    return m ? Number(m[1]) : 0
  } catch {
    return 0
  }
}

function readRssKbLinux(rootPid: number): number | undefined {
  try {
    const pids = new Set<number>([rootPid])
    // Collect all descendants + same-process-group members so bwrap's inner
    // sandboxed Python/Node process (which runs in a new session & PID namespace)
    // is accounted for, not just the tiny bwrap wrapper process.
    const childrenOf = new Map<number, number[]>()
    for (const entry of readdirSync('/proc')) {
      if (!/^\d+$/.test(entry)) continue
      const p = Number(entry)
      try {
        const stat = readFileSync(`/proc/${entry}/stat`, 'utf8')
        const closeParen = stat.lastIndexOf(')')
        if (closeParen === -1) continue
        const fields = stat.slice(closeParen + 2).split(' ')
        const ppid = Number(fields[1])
        const pgrp = Number(fields[2])
        if (Number.isFinite(ppid)) {
          let list = childrenOf.get(ppid)
          if (!list) {
            list = []
            childrenOf.set(ppid, list)
          }
          list.push(p)
        }
        if (pgrp === rootPid) pids.add(p)
      } catch {}
    }
    const queue = [...pids]
    while (queue.length) {
      const cur = queue.pop()!
      for (const childPid of childrenOf.get(cur) ?? []) {
        if (!pids.has(childPid)) {
          pids.add(childPid)
          queue.push(childPid)
        }
      }
    }
    let totalKb = 0
    for (const p of pids) totalKb += readVmRssKbLinux(p)
    return totalKb > 0 ? totalKb : undefined
  } catch {
    const self = readVmRssKbLinux(rootPid)
    return self > 0 ? self : undefined
  }
}

function readRssKbMac(rootPid: number): Promise<number | undefined> {
  const sumLines = (stdout: string): number | undefined => {
    let total = 0
    for (const line of stdout.split(/\r?\n/)) {
      const n = Number(line.trim())
      if (Number.isFinite(n) && n > 0) total += n
    }
    return total > 0 ? total : undefined
  }
  return new Promise((resolve) => {
    // Sum RSS across the whole process group (child is spawned detached as PGID leader).
    execFile('/bin/ps', ['-o', 'rss=', '-g', String(rootPid)], { timeout: 400 }, (err, stdout) => {
      const groupTotal = !err ? sumLines(stdout) : undefined
      if (groupTotal !== undefined) {
        resolve(groupTotal)
        return
      }
      execFile('/bin/ps', ['-o', 'rss=', '-p', String(rootPid)], { timeout: 400 }, (err2, stdout2) => {
        resolve(!err2 ? sumLines(stdout2) : undefined)
      })
    })
  })
}

function runChild(
  spec: SpawnSpec,
  timeoutMs: number,
  maxMemoryMb: number,
  dockerEnforcesMemory: boolean,
  signal?: AbortSignal,
): Promise<{
  exitCode: number | null
  timedOut: boolean
  memoryLimitExceeded: boolean
  aborted: boolean
  stdout: string
  stderr: string
}> {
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
    let memoryLimitExceeded = false
    let aborted = false
    let settled = false
    let exitCode: number | null = null
    let forceSettleTimer: NodeJS.Timeout | undefined
    let memPollTimer: NodeJS.Timeout | undefined
    let memPolling = false

    const fmt = (chunks: Buffer[], truncated: boolean) => {
      const s = Buffer.concat(chunks).toString('utf8')
      return truncated ? `${s}\n[…output truncated at ${MAX_STREAM_BYTES} bytes]` : s
    }

    const cleanupTimers = () => {
      clearTimeout(timer)
      if (forceSettleTimer) clearTimeout(forceSettleTimer)
      if (memPollTimer) clearInterval(memPollTimer)
      signal?.removeEventListener('abort', onAbort)
    }

    const finish = (code: number | null) => {
      if (settled) return
      settled = true
      cleanupTimers()
      let stderrText = fmt(errChunks, errState.truncated)
      if (memoryLimitExceeded) {
        stderrText = `${stderrText}${stderrText ? '\n' : ''}Process terminated: exceeded ${maxMemoryMb} MB memory limit.`
      }
      resolve({
        exitCode: code,
        timedOut,
        memoryLimitExceeded,
        aborted,
        stdout: fmt(outChunks, outState.truncated),
        stderr: stderrText,
      })
    }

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
      // Destroy stdio pipes so a detached grandchild holding pipe FDs can NEVER stall settlement past timeout.
      try { child.stdout?.destroy() } catch {}
      try { child.stderr?.destroy() } catch {}
      if (!forceSettleTimer) {
        forceSettleTimer = setTimeout(() => finish(exitCode), 200)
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

    // Enforce RSS memory ceiling on macOS & Linux when Docker cgroup isn't already enforcing it.
    if (!dockerEnforcesMemory && child.pid && (process.platform === 'darwin' || process.platform === 'linux')) {
      const maxKb = maxMemoryMb * 1024
      const pid = child.pid
      memPollTimer = setInterval(() => {
        if (settled || memPolling) return
        memPolling = true
        const check = async () => {
          try {
            const rssKb = process.platform === 'linux' ? readRssKbLinux(pid) : await readRssKbMac(pid)
            if (rssKb !== undefined && rssKb > maxKb && !settled) {
              memoryLimitExceeded = true
              killTree()
            }
          } finally {
            memPolling = false
          }
        }
        void check()
      }, 80)
    }

    child.stdout?.on('data', (c: Buffer) => appendCapped(outChunks, outState, c))
    child.stderr?.on('data', (c: Buffer) => appendCapped(errChunks, errState, c))

    child.once('error', (err) => {
      if (settled) return
      settled = true
      cleanupTimers()
      reject(new CodeSandboxError(`Failed to launch sandbox (${spec.command}): ${err.message}`))
    })

    // On `exit`, if the child already exited but a detached grandchild kept stdio open,
    // wait at most 200ms for stdio flush before settling so timeouts cannot be dodged.
    child.once('exit', (code) => {
      exitCode = code
      if (!forceSettleTimer) {
        forceSettleTimer = setTimeout(() => finish(code), 200)
      }
    })

    child.once('close', (code) => {
      finish(code)
    })
  })
}
