// Local Unix-domain-socket RPC bridge for Programmatic Tool Calling (PTC)
// inside `system_execute_code`.
//
// Security properties:
// - Uses a per-execution filesystem Unix socket (NO TCP port, NO network access
//   required inside `--unshare-net` bwrap, `--network=none` Docker, or macOS
//   Seatbelt `(deny network*)`).
// - Every tool invocation is delegated back to LoopEngine's host dispatcher,
//   which enforces read-only classification, input schema validation,
//   `beforeToolCall` / `afterToolCall` hooks, `actauth.yml` `allow` checks,
//   prompt-injection screening, and `evalMode` replay.
// - Hard per-execution call cap (default 30, max 100) and line-size cap prevent
//   runaway loops inside scripts.
import { randomBytes } from 'node:crypto'
import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'

export interface BridgedToolSummary {
  name: string
  description: string
  input_schema?: Record<string, unknown>
}

export interface BridgedToolCallRecord {
  tool: string
  ok: boolean
  durationMs: number
  error?: string
}

export interface CodeRpcBridgeOptions {
  /** Read-only tools advertised to the script. */
  tools: BridgedToolSummary[]
  /** Host-side executor enforcing read-only + actauth allow + hooks + screening. */
  invoke: (tool: string, args: Record<string, unknown>) => Promise<{ ok: true; result: unknown } | { ok: false; error: string }>
  /** Max tool calls allowed during one script run (default 30, max 100). */
  maxCalls?: number
  /** Grant 0o666 socket permissions when a Docker container runs as uid 65534. */
  worldConnectable?: boolean
  signal?: AbortSignal
}

export interface CodeRpcBridge {
  dir: string
  socketPath: string
  calls: BridgedToolCallRecord[]
  close(): Promise<void>
}

const MAX_LINE_BYTES = 512 * 1024

export async function startCodeRpcBridge(options: CodeRpcBridgeOptions): Promise<CodeRpcBridge> {
  const maxCalls = Math.min(Math.max(Math.floor(options.maxCalls ?? 30), 1), 100)
  // Keep path short: macOS limits AF_UNIX sun_path to 104 bytes (Linux 108).
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), `le-r-${randomBytes(3).toString('hex')}-`)))
  if (options.worldConnectable) chmodSync(dir, 0o755)
  const socketPath = path.join(dir, 'r.sock')
  const calls: BridgedToolCallRecord[] = []
  let startedCalls = 0
  const sockets = new Set<net.Socket>()
  let closed = false

  const handleRequest = async (rawLine: string): Promise<Record<string, unknown>> => {
    let req: { action?: unknown; tool?: unknown; args?: unknown }
    try {
      req = JSON.parse(rawLine) as { action?: unknown; tool?: unknown; args?: unknown }
    } catch {
      return { ok: false, error: 'Invalid JSON request.' }
    }

    if (req.action === 'list') {
      return { ok: true, tools: options.tools }
    }

    if (req.action === 'call') {
      if (closed || options.signal?.aborted) {
        return { ok: false, error: 'Execution aborted.' }
      }
      const tool = typeof req.tool === 'string' ? req.tool.trim() : ''
      if (!tool) return { ok: false, error: 'Tool name is required.' }
      // Reserve slot synchronously BEFORE awaiting options.invoke so concurrent
      // parallel calls from threads/Promise.all can never exceed maxCalls.
      if (startedCalls >= maxCalls) {
        return { ok: false, error: `Tool call limit reached (${maxCalls} calls per script execution).` }
      }
      startedCalls++
      const args = req.args && typeof req.args === 'object' && !Array.isArray(req.args) ? (req.args as Record<string, unknown>) : {}
      const started = Date.now()
      try {
        const res = await options.invoke(tool, args)
        const durationMs = Date.now() - started
        if (res.ok) {
          calls.push({ tool, ok: true, durationMs })
          return { ok: true, result: res.result }
        }
        calls.push({ tool, ok: false, durationMs, error: res.error })
        return { ok: false, error: res.error }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        calls.push({ tool, ok: false, durationMs: Date.now() - started, error: msg })
        return { ok: false, error: msg }
      }
    }

    return { ok: false, error: `Unknown RPC action "${String(req.action)}".` }
  }

  const server = net.createServer((socket) => {
    sockets.add(socket)
    let buf = ''
    let processing = false
    const queue: string[] = []

    const drain = async () => {
      if (processing) return
      processing = true
      try {
        while (queue.length && !socket.destroyed) {
          const line = queue.shift()!
          const resp = await handleRequest(line)
          if (!socket.destroyed) {
            socket.write(JSON.stringify(resp) + '\n')
          }
        }
      } finally {
        processing = false
      }
    }

    socket.on('data', (chunk) => {
      buf += chunk.toString('utf8')
      if (Buffer.byteLength(buf, 'utf8') > MAX_LINE_BYTES) {
        socket.write(JSON.stringify({ ok: false, error: 'RPC request exceeds 512 KB limit.' }) + '\n')
        socket.destroy()
        return
      }
      for (;;) {
        const idx = buf.indexOf('\n')
        if (idx === -1) break
        const line = buf.slice(0, idx).trim()
        buf = buf.slice(idx + 1)
        if (line) queue.push(line)
      }
      void drain()
    })

    socket.on('error', () => {
      // Peer closed early; ignore.
    })
    socket.on('close', () => {
      sockets.delete(socket)
    })
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(socketPath, () => {
      server.off('error', reject)
      resolve()
    })
  })
  chmodSync(socketPath, options.worldConnectable ? 0o666 : 0o600)

  const close = async (): Promise<void> => {
    if (closed) return
    closed = true
    for (const s of sockets) s.destroy()
    sockets.clear()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      // Best-effort temp cleanup.
    }
  }

  return { dir, socketPath, calls, close }
}

/** Generates `loopengine_tools.py` inside the sandbox work dir (stdlib-only). */
export function writePythonRpcClient(workDir: string, socketPathInSandbox: string): void {
  const src = `"""LoopEngine read-only tool bridge (local Unix socket, zero network)."""
import json
import socket

_SOCKET_PATH = ${JSON.stringify(socketPathInSandbox)}


def _rpc(payload):
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        s.connect(_SOCKET_PATH)
        s.sendall((json.dumps(payload) + "\\n").encode("utf-8"))
        chunks = []
        while True:
            data = s.recv(65536)
            if not data:
                break
            chunks.append(data)
            if b"\\n" in data:
                break
        raw = b"".join(chunks).decode("utf-8").strip()
        if not raw:
            raise RuntimeError("Empty response from LoopEngine tool bridge")
        resp = json.loads(raw.splitlines()[0])
        if not resp.get("ok"):
            raise RuntimeError(resp.get("error") or "Tool call failed")
        return resp
    finally:
        s.close()


def list_tools():
    """Return metadata for the read-only tools callable from this script."""
    return _rpc({"action": "list"}).get("tools", [])


def call(tool, args=None):
    """Call an allowed read-only LoopEngine tool and return its result."""
    resp = _rpc({"action": "call", "tool": str(tool), "args": args if isinstance(args, dict) else {}})
    result = resp.get("result")
    if isinstance(result, str):
        try:
            return json.loads(result)
        except Exception:
            return result
    return result
`
  writeFileSync(path.join(workDir, 'loopengine_tools.py'), src, 'utf8')
}

/** Generates `loopengine_tools.mjs` inside the sandbox work dir (stdlib-only). */
export function writeJsRpcClient(workDir: string, socketPathInSandbox: string): void {
  const src = `// LoopEngine read-only tool bridge (local Unix socket, zero network).
import net from 'node:net'

const SOCKET_PATH = ${JSON.stringify(socketPathInSandbox)}

function rpc(payload) {
  return new Promise((resolve, reject) => {
    const s = net.createConnection(SOCKET_PATH)
    const chunks = []
    let settled = false
    const done = (fn, val) => {
      if (settled) return
      settled = true
      fn(val)
    }
    s.on('connect', () => {
      s.write(JSON.stringify(payload) + '\\n')
    })
    s.on('data', (chunk) => {
      chunks.push(chunk)
      if (chunk.includes(0x0a)) {
        const raw = Buffer.concat(chunks).toString('utf8')
        const idx = raw.indexOf('\\n')
        const line = (idx === -1 ? raw : raw.slice(0, idx)).trim()
        s.end()
        try {
          const resp = JSON.parse(line)
          if (!resp.ok) done(reject, new Error(resp.error || 'Tool call failed'))
          else done(resolve, resp)
        } catch (err) {
          done(reject, err)
        }
      }
    })
    s.on('error', (err) => done(reject, err))
    s.on('close', () => done(reject, new Error('Empty response from LoopEngine tool bridge')))
  })
}

export async function listTools() {
  const resp = await rpc({ action: 'list' })
  return resp.tools || []
}

export async function call(tool, args = {}) {
  const resp = await rpc({ action: 'call', tool: String(tool), args: args && typeof args === 'object' ? args : {} })
  if (typeof resp.result === 'string') {
    try { return JSON.parse(resp.result) } catch { return resp.result }
  }
  return resp.result
}
`
  writeFileSync(path.join(workDir, 'loopengine_tools.mjs'), src, 'utf8')
}
