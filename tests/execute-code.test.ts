import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentConfig, ToolDefinition } from '#core/agent-config.js'
import { createAgentEnv } from '#core/agent-env.js'
import { FileMemoryStore, customerMemoryOwner, rememberMemory, setMemoryStore } from '#core/memory.js'
import {
  createPtcBridge,
  resolveExecuteCodeToolForAgent,
  resumeAgent,
  runAgent,
  type ModelCall,
  type ModelResponse,
} from '#core/run-agent.js'
import { startCodeRpcBridge } from '#core/security/code-rpc.js'
import {
  CODE_SANDBOX_ENV,
  detectSandboxCapabilities,
  executeSandboxedCode,
  resetSandboxCapabilitiesCache,
  resolveCodeExecutionConfig,
  sandboxLabel,
} from '#core/security/code-sandbox.js'
import { SafeRuleSet } from '#core/security/tool-guards.js'
import { agentFiles } from '#core/shared-files.js'
import { createExecuteCodeTool } from '#core/system-tools/execute-code.js'
import { readActauthConfig } from '#web/actauth-admin.js'
import { createCodeExecutionRoutes } from '#web/http/code-execution-routes.js'

let tmpDir: string
let prevCwd: string
let prevSandboxEnv: string | undefined
let prevSecretEnv: string | undefined

beforeEach(() => {
  prevCwd = process.cwd()
  prevSandboxEnv = process.env[CODE_SANDBOX_ENV]
  prevSecretEnv = process.env.SUPER_SECRET_TEST_TOKEN
  process.env.SUPER_SECRET_TEST_TOKEN = 'sk-test-must-never-leak-1234567890'
  tmpDir = mkdtempSync(path.join(tmpdir(), 'loopengine-exec-test-'))
  resetSandboxCapabilitiesCache()
})

afterEach(() => {
  process.chdir(prevCwd)
  if (prevSandboxEnv === undefined) delete process.env[CODE_SANDBOX_ENV]
  else process.env[CODE_SANDBOX_ENV] = prevSandboxEnv
  if (prevSecretEnv === undefined) delete process.env.SUPER_SECRET_TEST_TOKEN
  else process.env.SUPER_SECRET_TEST_TOKEN = prevSecretEnv
  resetSandboxCapabilitiesCache()
  rmSync(tmpDir, { recursive: true, force: true })
})

function mockReqRes(method: string, url: string, body?: unknown) {
  const payload = body === undefined ? '' : JSON.stringify(body)
  const req = Readable.from(payload ? [Buffer.from(payload)] : []) as unknown as IncomingMessage
  req.method = method
  req.url = url
  req.headers = { 'content-type': 'application/json' }
  let statusCode = 0
  let rawBody = ''
  const res = {
    writeHead(code: number) {
      statusCode = code
      return res
    },
    end(chunk?: string | Buffer) {
      if (chunk) rawBody += String(chunk)
      return res
    },
  } as unknown as ServerResponse
  return {
    req,
    res,
    result: () => ({ status: statusCode, json: rawBody ? JSON.parse(rawBody) : undefined }),
  }
}

describe('core/security/code-sandbox isolation, inputs, outputs, and timeouts', () => {
  it('runs Python and JavaScript in OS/Node sandbox, strips env secrets, blocks repo reads & network, and publishes output files via signed links', async () => {
    const caps = detectSandboxCapabilities()
    const files = agentFiles('sandbox-test-agent')
    const createdFilesDir = files.dir

    try {
      // JavaScript should always have a sandbox backend on Node 22+ (seatbelt, bwrap, docker, or node-permission)
      expect(caps.backendFor.javascript).toBeDefined()
      const jsRes = await executeSandboxedCode({
        language: 'javascript',
        inputJson: { prices: [19.99, 5.01, 10] },
        agentFiles: files,
        code: `
import fs from 'node:fs'
const data = JSON.parse(fs.readFileSync('input/data.json', 'utf8'))
const sum = data.prices.reduce((a, b) => a + b, 0)
const secretLeaked = Boolean(process.env.SUPER_SECRET_TEST_TOKEN)
let repoBlocked = false
try { fs.readFileSync(${JSON.stringify(path.join(prevCwd, 'package.json'))}, 'utf8') } catch { repoBlocked = true }
fs.writeFileSync('output/summary.json', JSON.stringify({ sum }))
console.log(JSON.stringify({ sum, secretLeaked, repoBlocked }))
`,
      })
      expect(jsRes.ok).toBe(true)
      const jsOut = JSON.parse(jsRes.stdout.trim())
      expect(jsOut.sum).toBeCloseTo(35, 5)
      expect(jsOut.secretLeaked).toBe(false)
      expect(jsOut.repoBlocked).toBe(true)
      expect(jsRes.outputFiles).toHaveLength(1)
      expect(jsRes.outputFiles[0]!.name).toBe('summary.json')
      expect(jsRes.outputFiles[0]!.link).toMatch(/\/shared\//)

      // Python test when a Python sandbox is available on this host (macOS Seatbelt / Linux bwrap / Docker)
      if (caps.backendFor.python) {
        const pyRes = await executeSandboxedCode({
          language: 'python',
          inputJson: { items: [2, 4, 6] },
          agentFiles: files,
          code: `
import json, os, urllib.request
with open('input/data.json') as f:
    nums = json.load(f)['items']
secret_leaked = 'SUPER_SECRET_TEST_TOKEN' in os.environ
repo_blocked = False
try:
    open(${JSON.stringify(path.join(prevCwd, 'package.json'))}).read()
except Exception:
    repo_blocked = True
net_blocked = False
try:
    urllib.request.urlopen('https://example.com', timeout=2)
except Exception:
    net_blocked = True
with open('output/total.txt', 'w') as out:
    out.write(str(sum(nums)))
print(json.dumps({'total': sum(nums), 'secret_leaked': secret_leaked, 'repo_blocked': repo_blocked, 'net_blocked': net_blocked}))
`,
        })
        expect(pyRes.ok).toBe(true)
        const pyOut = JSON.parse(pyRes.stdout.trim())
        expect(pyOut).toEqual({ total: 12, secret_leaked: false, repo_blocked: true, net_blocked: true })
        expect(pyRes.outputFiles[0]!.name).toBe('total.txt')
        expect(pyRes.outputFiles[0]!.link).toMatch(/\/shared\//)
      }

      // Enforces wall-clock timeout cleanly
      const timed = await executeSandboxedCode({
        language: 'javascript',
        timeoutMs: 1_000,
        code: 'setTimeout(() => console.log("too late"), 10000)',
      })
      expect(timed.ok).toBe(false)
      expect(timed.timedOut).toBe(true)

      // Refuses staging input_files outside allowed directories (e.g. .env / package.json)
      await expect(
        executeSandboxedCode({
          language: 'javascript',
          inputFiles: [path.join(prevCwd, 'package.json')],
          code: 'console.log(1)',
        }),
      ).rejects.toThrow(/outside allowed directories/)
    } finally {
      if (existsSync(createdFilesDir)) rmSync(createdFilesDir, { recursive: true, force: true })
    }
  })

  it('excludes node-permission from auto mode and labels explicit node-permission honestly as FS-only / high-impact', async () => {
    const autoCaps = detectSandboxCapabilities()
    expect(autoCaps.backendFor.javascript).not.toBe('node-permission')
    expect(autoCaps.backendFor.python).not.toBe('node-permission')
    if (!autoCaps.nodePermissionFlag) return

    process.env[CODE_SANDBOX_ENV] = 'node-permission'
    resetSandboxCapabilitiesCache()
    expect(sandboxLabel('node-permission')).toMatch(/NO kernel network isolation/i)

    const tool = createExecuteCodeTool('analyst-agent', { config: resolveCodeExecutionConfig({ codeExecution: true }) })!
    const preview = await tool.preview!({ language: 'javascript', code: 'console.log(1)' }, {} as never)
    expect(preview?.impact).toBe('high')
    expect(preview?.fields?.some((f) => f.label === 'Network' && f.value === 'Not isolated')).toBe(true)

    const res = await executeSandboxedCode({
      language: 'javascript',
      code: `
import fs from 'node:fs'
let fsBlocked = false
try { fs.readFileSync(${JSON.stringify(path.join(prevCwd, 'package.json'))}, 'utf8') } catch { fsBlocked = true }
console.log(JSON.stringify({ fsBlocked }))
`,
    })
    expect(res.ok).toBe(true)
    expect(res.sandbox).toBe('node-permission')
    expect(JSON.parse(res.stdout.trim())).toEqual({ fsBlocked: true })
  })

  it('blocks output/input symlink escapes at both sandbox and host collection layers (no file theft or host chmod)', async () => {
    const secretDir = mkdtempSync(path.join(tmpdir(), 'loopengine-secret-victim-'))
    const fakeEnv = path.join(secretDir, '.env')
    writeFileSync(fakeEnv, 'DATABASE_URL=postgres://user:secret@host/db\n', 'utf8')
    chmodSync(fakeEnv, 0o400)
    const files = agentFiles('symlink-test-agent')

    try {
      // 1. Inside the real OS sandbox: creating a symlink inside writable output/ must be rejected & warned.
      const caps = detectSandboxCapabilities()
      if (caps.backendFor.javascript) {
        const res = await executeSandboxedCode({
          language: 'javascript',
          agentFiles: files,
          code: `
import fs from 'node:fs'
let swappedOut = false
try {
  fs.rmSync('output', { recursive: true, force: true })
  fs.symlinkSync(${JSON.stringify(secretDir)}, 'output')
  swappedOut = true
} catch {}
try {
  fs.symlinkSync(${JSON.stringify(fakeEnv)}, 'output/stolen.env')
} catch {}
fs.writeFileSync('output/legit.txt', 'ok')
console.log(JSON.stringify({ swappedOut }))
`,
        })
        expect(res.ok).toBe(true)
        expect(JSON.parse(res.stdout.trim()).swappedOut).toBe(false)
        expect(res.outputFiles.map((f) => f.name)).toEqual(['legit.txt'])
        expect(res.outputWarnings.some((w) => /symlink/i.test(w))).toBe(true)
      }

      // 2. Host defense-in-depth (unsafe-local where script CAN replace output/ and input/ with symlinks):
      // collectOutputFiles must reject swapped output/ and finally-cleanup must NOT chmod or delete victim files!
      process.env[CODE_SANDBOX_ENV] = 'unsafe-local'
      resetSandboxCapabilitiesCache()
      const res = await executeSandboxedCode({
        language: 'javascript',
        agentFiles: files,
        code: `
import fs from 'node:fs'
fs.rmSync('output', { recursive: true, force: true })
fs.symlinkSync(${JSON.stringify(secretDir)}, 'output')
fs.rmSync('input', { recursive: true, force: true })
fs.symlinkSync(${JSON.stringify(secretDir)}, 'input')
console.log('swapped')
`,
      })
      expect(res.ok).toBe(true)
      expect(res.outputFiles).toEqual([])
      expect(res.outputWarnings.some((w) => /rejected output directory/i.test(w))).toBe(true)
      expect(existsSync(fakeEnv)).toBe(true)
      expect(statSync(fakeEnv).mode & 0o777).toBe(0o400)
    } finally {
      try { chmodSync(fakeEnv, 0o600) } catch {}
      rmSync(secretDir, { recursive: true, force: true })
      if (existsSync(files.dir)) rmSync(files.dir, { recursive: true, force: true })
    }
  })

  it('hardens macOS Seatbelt against cross-process signals, KERN_PROCARGS2 env reads, proc_pidpath, and fork', async () => {
    if (process.platform !== 'darwin') return
    const caps = detectSandboxCapabilities()
    if (caps.backendFor.python !== 'seatbelt') return

    const victim = spawn(process.execPath, ['-e', 'setInterval(() => {}, 10000)'], {
      env: { ...process.env, VICTIM_FAKE_API_KEY: 'sk-victim-must-not-be-readable-9999' },
      stdio: 'ignore',
    })
    expect(victim.pid).toBeDefined()
    try {
      const res = await executeSandboxedCode({
        language: 'python',
        code: `
import ctypes, json, os, signal

victim_pid = ${victim.pid}
libc = ctypes.CDLL('/usr/lib/libSystem.B.dylib')

sigterm_blocked = False
try:
    os.kill(victim_pid, signal.SIGTERM)
except PermissionError:
    sigterm_blocked = True

sig0_blocked = False
try:
    os.kill(victim_pid, 0)
except PermissionError:
    sig0_blocked = True

mib = (ctypes.c_int * 3)(1, 49, victim_pid)  # CTL_KERN=1, KERN_PROCARGS2=49
buf = ctypes.create_string_buffer(65536)
size = ctypes.c_size_t(len(buf))
procargs_rc = libc.sysctl(mib, 3, buf, ctypes.byref(size), None, 0)
leaked = b'VICTIM_FAKE_API_KEY' in buf.raw[:size.value]

pathbuf = ctypes.create_string_buffer(4096)
pidpath_rc = libc.proc_pidpath(victim_pid, pathbuf, len(pathbuf))

fork_blocked = False
try:
    p = os.fork()
    if p == 0:
        os._exit(0)
except PermissionError:
    fork_blocked = True

print(json.dumps({
    'sigterm_blocked': sigterm_blocked,
    'sig0_blocked': sig0_blocked,
    'procargs_blocked': procargs_rc != 0,
    'leaked': leaked,
    'pidpath_blocked': pidpath_rc <= 0,
    'fork_blocked': fork_blocked,
}))
`,
      })
      expect(res.ok).toBe(true)
      expect(JSON.parse(res.stdout.trim())).toEqual({
        sigterm_blocked: true,
        sig0_blocked: true,
        procargs_blocked: true,
        leaked: false,
        pidpath_blocked: true,
        fork_blocked: true,
      })
      // Victim process must still be alive!
      expect(victim.exitCode).toBeNull()
      expect(() => process.kill(victim.pid!, 0)).not.toThrow()
    } finally {
      try { victim.kill('SIGKILL') } catch {}
    }
  })

  it('cannot dodge wall-clock timeout or settlement by leaving a detached child process holding stdio pipes', async () => {
    process.env[CODE_SANDBOX_ENV] = 'unsafe-local'
    resetSandboxCapabilitiesCache()

    // Case A: Script spawns a detached background process holding stdout and never exits -> killed promptly on timeout.
    const t0 = Date.now()
    const timed = await executeSandboxedCode({
      language: 'javascript',
      timeoutMs: 1_200,
      code: `
import { spawn } from 'node:child_process'
spawn(process.execPath, ['-e', 'setTimeout(() => console.log("orphan"), 10000)'], {
  detached: true,
  stdio: ['ignore', process.stdout, process.stderr],
}).unref()
setTimeout(() => {}, 10000)
`,
    })
    const elapsedA = Date.now() - t0
    expect(timed.ok).toBe(false)
    expect(timed.timedOut).toBe(true)
    expect(elapsedA).toBeLessThan(3_500)

    // Case B: Main script spawns a detached child holding stdout and exits immediately -> does NOT stall for 10s!
    const t1 = Date.now()
    const exited = await executeSandboxedCode({
      language: 'javascript',
      timeoutMs: 5_000,
      code: `
import { spawn } from 'node:child_process'
spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], {
  detached: true,
  stdio: ['ignore', process.stdout, process.stderr],
}).unref()
console.log('done')
`,
    })
    const elapsedB = Date.now() - t1
    expect(exited.ok).toBe(true)
    expect(exited.stdout).toContain('done')
    expect(elapsedB).toBeLessThan(2_500)
  })

  it('enforces RSS memory limits on non-Docker backends (macOS Seatbelt / Linux bwrap)', async () => {
    const caps = detectSandboxCapabilities()
    if (!caps.backendFor.python) return
    const res = await executeSandboxedCode({
      language: 'python',
      maxMemoryMb: 80,
      timeoutMs: 10_000,
      code: `
import time
buf = bytearray(220 * 1024 * 1024)
for i in range(0, len(buf), 4096):
    buf[i] = 1
time.sleep(2)
print('should not reach here')
`,
    })
    expect(res.ok).toBe(false)
    expect(res.timedOut).toBe(false)
    expect(res.memoryLimitExceeded).toBe(true)
    expect(res.stderr).toMatch(/80 MB memory limit/i)
  })

  it('reports explicit outputWarnings when more than 10 files are written to output/', async () => {
    const res = await executeSandboxedCode({
      language: 'javascript',
      persistOutputs: false,
      code: `
import fs from 'node:fs'
for (let i = 1; i <= 15; i++) {
  fs.writeFileSync('output/f' + String(i).padStart(2, '0') + '.txt', 'item ' + i)
}
console.log('wrote 15')
`,
    })
    expect(res.ok).toBe(true)
    expect(res.outputFiles).toHaveLength(10)
    expect(res.outputWarnings).toHaveLength(5)
    expect(res.outputWarnings[0]).toMatch(/skipped.*max 10 output files/i)
  })

  it('enforces PTC maxCalls strictly even under 20 concurrent parallel RPC calls', async () => {
    let invoked = 0
    const bridge = await startCodeRpcBridge({
      tools: [{ name: 'slow_read', description: 'Slow read tool' }],
      maxCalls: 5,
      invoke: async () => {
        invoked++
        await new Promise((r) => setTimeout(r, 40))
        return { ok: true, result: 'ok' }
      },
    })

    const sendCall = (): Promise<{ ok: boolean; error?: string }> =>
      new Promise((resolve, reject) => {
        const s = net.createConnection(bridge.socketPath)
        let buf = ''
        s.on('connect', () => {
          s.write(JSON.stringify({ action: 'call', tool: 'slow_read', args: {} }) + '\n')
        })
        s.on('data', (c) => {
          buf += c.toString('utf8')
          const i = buf.indexOf('\n')
          if (i !== -1) {
            s.end()
            resolve(JSON.parse(buf.slice(0, i)))
          }
        })
        s.on('error', reject)
      })

    try {
      const results = await Promise.all(Array.from({ length: 20 }, () => sendCall()))
      expect(invoked).toBe(5)
      expect(results.filter((r) => r.ok)).toHaveLength(5)
      expect(results.filter((r) => !r.ok && /Tool call limit reached \(5 calls/.test(r.error ?? ''))).toHaveLength(15)
    } finally {
      await bridge.close()
    }
  })
})

describe('system_execute_code ActAuth governance, preview cards, evalMode, and Programmatic Tool Calling (PTC)', () => {
  const readOrdersTool: ToolDefinition = {
    name: 'list_orders',
    description: 'List recent customer orders',
    safe: true,
    input_schema: {
      type: 'object',
      properties: { page: { type: 'number' } },
    },
    execute: async (input) => {
      const page = Number(input.page) || 1
      return JSON.stringify(
        page === 1
          ? [{ id: 'o1', total: 100 }, { id: 'o2', total: 250 }]
          : [{ id: 'o3', total: 50 }],
      )
    },
  }

  const refundTool: ToolDefinition = {
    name: 'issue_refund',
    description: 'Issue a refund (mutating)',
    safe: false,
    input_schema: {
      type: 'object',
      properties: { order_id: { type: 'string' } },
      required: ['order_id'],
    },
    execute: async () => JSON.stringify({ refunded: true }),
  }

  const baseCfg = (over: Partial<AgentConfig> = {}): AgentConfig => ({
    name: 'analyst-agent',
    systemPrompt: 'Analyze orders.',
    rules: [
      { scopePattern: '*/*/*', tool: 'list_orders', decision: 'allow' },
      { scopePattern: '*/*/*', tool: 'issue_refund', decision: 'allow' },
      { scopePattern: '*/*/*', tool: 'system_execute_code', decision: 'allow' },
    ],
    defaultDecision: 'deny',
    skillsDirs: [],
    tools: [readOrdersTool, refundTool],
    selfScheduling: false,
    memory: false,
    ...over,
  })

  it('is opt-in (off by default), respects actauth deny/ask, and renders rich ToolPreview cards', async () => {
    // Disabled by default: not in schemas
    const offModel: ModelCall = vi.fn(async (): Promise<ModelResponse> => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'hi' }] }))
    await runAgent(baseCfg(), offModel, 'hi')
    const [, , offSchemas] = (offModel as ReturnType<typeof vi.fn>).mock.calls[0] as [unknown, string, Array<{ name: string }>]
    expect(offSchemas.map((s) => s.name)).not.toContain('system_execute_code')

    // Preview card & honest description check (no false charting library claim)
    const tool = createExecuteCodeTool('analyst-agent', { config: resolveCodeExecutionConfig({ codeExecution: true }) })!
    expect(tool.description).toMatch(/standard library only/i)
    expect(tool.description).not.toMatch(/\bcharts\b/i)
    const preview = await tool.preview!({ language: 'javascript', code: 'console.log(42)', timeout_sec: 15 }, {} as never)
    expect(preview?.summary).toContain('Run javascript script')
    expect(preview?.diff?.after).toBe('console.log(42)')
    expect(preview?.fields?.some((f) => f.label === 'Network' && f.value === 'Disabled')).toBe(true)

    // ActAuth 'deny' blocks system_execute_code even when codeExecution: true
    let denyTurn = 0
    const denyModel: ModelCall = vi.fn(async (): Promise<ModelResponse> => {
      denyTurn++
      if (denyTurn === 1) {
        return {
          stop_reason: 'tool_use',
          content: [{ type: 'tool_use', id: 'c1', name: 'system_execute_code', input: { language: 'javascript', code: 'console.log(1)' } }],
        }
      }
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Denied.' }] }
    })
    const denyRes = await runAgent(
      baseCfg({
        codeExecution: true,
        rules: [{ scopePattern: '*/*/*', tool: 'system_execute_code', decision: 'deny' }],
      }),
      denyModel,
      'run code',
    )
    expect(denyRes.stopReason).toBe('denied')
    expect(JSON.stringify(denyRes.history)).toMatch(/denied/i)
  })

  it('bridges read-only allowed tools via Unix-socket PTC while strictly blocking mutating tools, enforcing call caps, and staying ephemeral in evalMode', async () => {
    const caps = detectSandboxCapabilities()
    const lang = caps.backendFor.python ? 'python' : 'javascript'
    const script =
      lang === 'python'
        ? `
import json, loopengine_tools as tools
p1 = tools.call("list_orders", {"page": 1})
p2 = tools.call("list_orders", {"page": 2})
total = sum(o["total"] for o in p1 + p2)
mutating_blocked = False
try:
    tools.call("issue_refund", {"order_id": "o1"})
except Exception as e:
    mutating_blocked = "read-only" in str(e).lower()
with open("output/eval_check.txt", "w") as f:
    f.write("ephemeral")
print(json.dumps({"total": total, "mutating_blocked": mutating_blocked}))
`
        : `
import fs from 'node:fs'
import * as tools from './loopengine_tools.mjs'
const p1 = await tools.call('list_orders', { page: 1 })
const p2 = await tools.call('list_orders', { page: 2 })
const total = [...p1, ...p2].reduce((a, o) => a + o.total, 0)
let mutating_blocked = false
try {
  await tools.call('issue_refund', { order_id: 'o1' })
} catch (e) {
  mutating_blocked = String(e.message || e).toLowerCase().includes('read-only')
}
fs.writeFileSync('output/eval_check.txt', 'ephemeral')
console.log(JSON.stringify({ total, mutating_blocked }))
`

    let turn = 0
    const toolResults: string[] = []
    const model: ModelCall = vi.fn(async (msgs): Promise<ModelResponse> => {
      const last = msgs[msgs.length - 1]
      if (Array.isArray(last?.content)) {
        for (const b of last.content) if (b.type === 'tool_result' && typeof b.content === 'string') toolResults.push(b.content)
      }
      turn++
      if (turn === 1) {
        return {
          stop_reason: 'tool_use',
          content: [{ type: 'tool_use', id: 'ptc1', name: 'system_execute_code', input: { language: lang, code: script } }],
        }
      }
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Total is 400.' }] }
    })

    const res = await runAgent(
      baseCfg({ codeExecution: { enabled: true, allowTools: true, maxToolCalls: 10 } }),
      model,
      'Compute order total across pages',
      [],
      { evalMode: true },
    )
    expect(res.text).toBe('Total is 400.')
    // Unwrap <untrusted> wrapper around tool result
    const rawJson = toolResults[0]!.replace(/^<untrusted[^>]*>\n/, '').replace(/\n<\/untrusted>$/, '')
    const parsed = JSON.parse(rawJson)
    expect(parsed.ok).toBe(true)
    expect(JSON.parse(parsed.stdout.trim())).toEqual({ total: 400, mutating_blocked: true })
    // evalMode keeps outputs ephemeral (does not persist to files/<agent>/)
    expect(parsed.output_files[0].ephemeral).toBe(true)
    expect(parsed.output_files[0].link).toBeUndefined()
    expect(parsed.tool_calls_made.map((c: { tool: string; ok: boolean }) => [c.tool, c.ok])).toEqual([
      ['list_orders', true],
      ['list_orders', true],
      ['issue_refund', false],
    ])
  })

  it('passes large (>40k char) JSON payloads intact over PTC without truncation and errors cleanly past the bridge cap', async () => {
    // 3,000 orders (~220 KB JSON — well over the 40,000-char LLM tool result cap!)
    const largeOrders = Array.from({ length: 3_000 }, (_, i) => ({
      id: `ORD-${String(i + 1).padStart(5, '0')}`,
      customer: `customer_${i % 200}@example.com`,
      amount: (i % 10) + 1,
      status: i % 3 === 0 ? 'paid' : 'open',
    }))
    const expectedTotal = largeOrders.reduce((acc, o) => acc + o.amount, 0)
    const rawPayload = JSON.stringify(largeOrders)
    expect(rawPayload.length).toBeGreaterThan(150_000)

    const bulkTool: ToolDefinition = {
      name: 'list_bulk_orders',
      description: 'Return 3,000 orders as JSON',
      safe: true,
      input_schema: { type: 'object', properties: {} },
      execute: async () => rawPayload,
    }

    const caps = detectSandboxCapabilities()
    const lang = caps.backendFor.python ? 'python' : 'javascript'
    const script =
      lang === 'python'
        ? `
import json, loopengine_tools as tools
rows = tools.call("list_bulk_orders", {})
print(json.dumps({"count": len(rows), "total": sum(r["amount"] for r in rows)}))
`
        : `
import * as tools from './loopengine_tools.mjs'
const rows = await tools.call('list_bulk_orders', {})
console.log(JSON.stringify({ count: rows.length, total: rows.reduce((a, r) => a + r.amount, 0) }))
`

    let turn = 0
    const toolResults: string[] = []
    const model: ModelCall = vi.fn(async (msgs): Promise<ModelResponse> => {
      const last = msgs[msgs.length - 1]
      if (Array.isArray(last?.content)) {
        for (const b of last.content) if (b.type === 'tool_result' && typeof b.content === 'string') toolResults.push(b.content)
      }
      turn++
      if (turn === 1) {
        return {
          stop_reason: 'tool_use',
          content: [{ type: 'tool_use', id: 'bulk1', name: 'system_execute_code', input: { language: lang, code: script } }],
        }
      }
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done.' }] }
    })

    const cfg = baseCfg({
      codeExecution: { enabled: true, allowTools: true, maxToolCalls: 10 },
      tools: [bulkTool],
      rules: [
        { scopePattern: '*/*/*', tool: 'list_bulk_orders', decision: 'allow' },
        { scopePattern: '*/*/*', tool: 'system_execute_code', decision: 'allow' },
      ],
    })
    await runAgent(cfg, model, 'Sum all 3,000 orders')
    const rawJson = toolResults[0]!.replace(/^<untrusted[^>]*>\n/, '').replace(/\n<\/untrusted>$/, '')
    const parsed = JSON.parse(rawJson)
    expect(parsed.ok).toBe(true)
    expect(JSON.parse(parsed.stdout.trim())).toEqual({ count: 3_000, total: expectedTotal })

    // And exceeding maxResultChars returns a clean error rather than corrupting JSON!
    const bridge = createPtcBridge(() => ({
      config: cfg,
      codeCfg: resolveCodeExecutionConfig(cfg),
      scope: { tenant: 'default', environment: 'test', agent: cfg.name },
      tools: [bulkTool],
      toolsByName: new Map([[bulkTool.name, bulkTool]]),
      builtIn: new Set(),
      rules: new SafeRuleSet(cfg.rules!, 'deny'),
      isSafeTool: () => true,
      toolContext: { agentName: cfg.name, tenant: 'default', env: createAgentEnv(cfg.name) },
      maxResultChars: 10_000,
    }))
    const tooBig = await bridge.invoke('list_bulk_orders', {})
    expect(tooBig.ok).toBe(false)
    if (!tooBig.ok) expect(tooBig.error).toMatch(/exceeded.*code-bridge limit/i)
  })

  it('supports durable Inbox approval and resume for system_execute_code including PTC tool calls', async () => {
    const cfg = baseCfg({
      codeExecution: { enabled: true, allowTools: true, timeoutMs: 45_000, maxToolCalls: 10 },
      rules: [
        { scopePattern: '*/*/*', tool: 'list_orders', decision: 'allow' },
        { scopePattern: '*/*/*', tool: 'system_execute_code', decision: 'ask' },
      ],
    })

    const caps = detectSandboxCapabilities()
    const lang = caps.backendFor.python ? 'python' : 'javascript'
    const script =
      lang === 'python'
        ? `import json, loopengine_tools as tools\nrows = tools.call("list_orders", {"page": 1})\nprint(json.dumps({"total": sum(r["total"] for r in rows)}))`
        : `import * as tools from './loopengine_tools.mjs'\nconst rows = await tools.call('list_orders', { page: 1 })\nconsole.log(JSON.stringify({ total: rows.reduce((a, r) => a + r.total, 0) }))`

    // 1. Start run with a DurableApprover (simulating API / scheduled / Inbox flow)
    const durableApprover = {
      requestDurableApproval: vi.fn(async () => ({ pendingId: 'pend-exec-1' })),
    }
    const firstTurnModel: ModelCall = vi.fn(async (): Promise<ModelResponse> => ({
      stop_reason: 'tool_use',
      content: [{ type: 'tool_use', id: 'tu-exec-1', name: 'system_execute_code', input: { language: lang, code: script } }],
    }))

    const paused = await runAgent(cfg, firstTurnModel, 'Sum page 1 orders', [], {
      approver: durableApprover,
      sessionId: 'inbox-sess-1',
    })
    expect(paused.stopReason).toBe('pending_approval')
    expect(paused.pending?.outstanding).toHaveLength(1)
    const pendingItem = paused.pending!.outstanding[0]!
    expect(pendingItem.tool).toBe('system_execute_code')

    // 2. Resolve tool on Inbox approval via resolveExecuteCodeToolForAgent (what adapters/http.ts calls!)
    const resolvedTool = await resolveExecuteCodeToolForAgent(cfg, {
      tenant: 'default',
      sessionId: 'inbox-sess-1',
    })
    expect(resolvedTool).toBeDefined()
    expect(resolvedTool!.timeoutMs).toBeGreaterThan(45_000)

    const output = await resolvedTool!.execute(pendingItem.args as Record<string, unknown>, {
      agentName: cfg.name,
      tenant: 'default',
      sessionId: 'inbox-sess-1',
      env: createAgentEnv(cfg.name),
      files: agentFiles(cfg.name),
    })
    const parsed = JSON.parse(String(output))
    expect(parsed.ok).toBe(true)
    expect(JSON.parse(parsed.stdout.trim())).toEqual({ total: 350 })
    expect(parsed.tool_calls_made).toHaveLength(1)
    expect(parsed.tool_calls_made[0].tool).toBe('list_orders')

    // 3. Resume the paused turn cleanly with the approved tool result
    const resumeModel: ModelCall = vi.fn(async (): Promise<ModelResponse> => ({
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: 'Approved run total is 350.' }],
    }))
    const resumed = await resumeAgent(
      cfg,
      resumeModel,
      paused.history,
      [{ type: 'tool_result', tool_use_id: pendingItem.toolUseId, content: String(output), is_error: false }],
      { sessionId: 'inbox-sess-1' },
    )
    expect(resumed.stopReason).toBeUndefined()
    expect(resumed.text).toBe('Approved run total is 350.')
  })

  it('prevents an approved PTC script in an anonymous chat (no customer_id) from reading shared agent memory, while preserving customer & shared scopes', async () => {
    setMemoryStore(new FileMemoryStore(tmpDir))
    try {
      const agentName = 'ptc-mem-agent'
      rememberMemory({ scope: 'agent', owner: agentName, key: 'hours', content: 'Operator hours 9-5', pinned: true, source: 'human' })
      rememberMemory({ scope: 'agent', owner: agentName, key: 'anna_addr', content: 'Anna lives at 123 Oak St', pinned: true, source: 'agent' })
      rememberMemory({ scope: 'customer', owner: customerMemoryOwner(agentName, 'anna', 'default'), key: 'addr', content: 'Anna private 123 Oak St', pinned: true, source: 'agent' })
      rememberMemory({ scope: 'customer', owner: customerMemoryOwner(agentName, 'ben', 'default'), key: 'addr', content: 'Ben private 456 Pine St', pinned: true, source: 'agent' })

      const cfg = baseCfg({
        name: agentName,
        memory: true,
        codeExecution: { enabled: true, allowTools: true, timeoutMs: 30_000, maxToolCalls: 10 },
        rules: [{ scopePattern: '*/*/*', tool: 'system_execute_code', decision: 'ask' }],
      })

      const caps = detectSandboxCapabilities()
      const lang = caps.backendFor.python ? 'python' : 'javascript'
      const script =
        lang === 'python'
          ? `import json, loopengine_tools as tools\nlisted = tools.call("system_memory", {"action": "list"})\nsearched = tools.call("system_memory", {"action": "search", "query": "Oak"})\nprint(json.dumps({"listed": listed, "searched": searched}))`
          : `import * as tools from './loopengine_tools.mjs'\nconst listed = await tools.call('system_memory', { action: 'list' })\nconst searched = await tools.call('system_memory', { action: 'search', query: 'Oak' })\nconsole.log(JSON.stringify({ listed, searched }))`

      const runApproved = async (ctx: { tenant?: string; customerId?: string; sessionId?: string; memoryAccess?: 'shared' | 'anonymous' }) => {
        const tool = await resolveExecuteCodeToolForAgent(cfg, ctx)
        expect(tool).toBeDefined()
        const raw = await tool!.execute({ language: lang, code: script }, {
          agentName,
          tenant: ctx.tenant ?? 'default',
          sessionId: ctx.sessionId ?? 's1',
          env: createAgentEnv(agentName),
          files: agentFiles(agentName),
        })
        const parsed = JSON.parse(String(raw))
        expect(parsed.ok).toBe(true)
        return String(parsed.stdout)
      }

      // 1. Anonymous chat approval (memoryAccess: 'anonymous' OR omitted) -> MUST NOT see Anna's address!
      const anonOut = await runApproved({ tenant: 'default', sessionId: 'anon-1', memoryAccess: 'anonymous' })
      expect(anonOut).toContain('Operator hours 9-5')
      expect(anonOut).not.toContain('123 Oak St')
      expect(anonOut).not.toContain('456 Pine St')

      const omittedOut = await runApproved({ tenant: 'default', sessionId: 'anon-2' })
      expect(omittedOut).toContain('Operator hours 9-5')
      expect(omittedOut).not.toContain('123 Oak St')

      // 2. Customer Ben approval -> sees Ben's memory + operator fact, NEVER Anna's!
      const benOut = await runApproved({ tenant: 'default', customerId: 'ben', sessionId: 'ben-1' })
      expect(benOut).toContain('456 Pine St')
      expect(benOut).toContain('Operator hours 9-5')
      expect(benOut).not.toContain('123 Oak St')

      // 3. Shared scheduled/Console approval -> DOES see shared agent memory!
      const sharedOut = await runApproved({ tenant: 'default', sessionId: 'sched-1', memoryAccess: 'shared' })
      expect(sharedOut).toContain('Anna lives at 123 Oak St')
      expect(sharedOut).toContain('Operator hours 9-5')
      expect(sharedOut).not.toContain('Ben private 456 Pine St')
    } finally {
      setMemoryStore(undefined)
    }
  })
})

describe('web/http/code-execution-routes & agent config persistence', () => {
  it('persists codeExecution settings to agents/<name>/index.ts and syncs actauth.yml rule', async () => {
    process.chdir(tmpDir)
    const agentFolder = path.join(tmpDir, 'agents', 'analyst')
    mkdirSync(agentFolder, { recursive: true })
    writeFileSync(
      path.join(agentFolder, 'index.ts'),
      `import type { AgentConfig } from 'loopengine'\nexport const config: AgentConfig = {\n  name: 'analyst',\n  systemPrompt: 'Analyze.',\n}\n`,
    )
    writeFileSync(path.join(agentFolder, 'actauth.yml'), 'default_decision: deny\nrules: []\n')

    let liveConfig: AgentConfig = { name: 'analyst', systemPrompt: 'Analyze.' }
    const routes = createCodeExecutionRoutes({
      readJsonBody: async (req) => {
        const chunks: Buffer[] = []
        for await (const c of req) chunks.push(Buffer.from(c))
        return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
      },
      getEntry: (name) => (name === 'analyst' ? { config: liveConfig } : undefined),
      updateAgent: (_name, patch) => {
        liveConfig = { ...liveConfig, ...patch.config }
      },
    })

    const call = async (method: string, url: string, body?: unknown) => {
      const m = mockReqRes(method, url, body)
      expect(await routes.handle(m.req, m.res, url)).toBe(true)
      return m.result()
    }

    const initial = await call('GET', '/agents/analyst/code-execution')
    expect(initial.status).toBe(200)
    expect(initial.json.config.enabled).toBe(false)

    const enabled = await call('PUT', '/agents/analyst/code-execution', {
      enabled: true,
      languages: ['python', 'javascript'],
      timeoutSec: 45,
      allowTools: true,
      maxToolCalls: 20,
      permission: 'allow',
    })
    expect(enabled.status).toBe(200)
    expect(enabled.json.config).toEqual({
      enabled: true,
      languages: ['python', 'javascript'],
      timeoutMs: 45_000,
      allowTools: true,
      maxToolCalls: 20,
    })
    expect(enabled.json.permission).toBe('allow')
    expect(readFileSync(path.join(agentFolder, 'index.ts'), 'utf8')).toContain(
      "codeExecution: { enabled: true, languages: ['python', 'javascript'], timeoutMs: 45000, allowTools: true, maxToolCalls: 20 }",
    )
    expect(readActauthConfig('analyst').rules.find((r) => r.tool === 'system_execute_code')?.decision).toBe('allow')

    const disabled = await call('PUT', '/agents/analyst/code-execution', { enabled: false })
    expect(disabled.status).toBe(200)
    expect(disabled.json.config.enabled).toBe(false)
    expect(readFileSync(path.join(agentFolder, 'index.ts'), 'utf8')).toContain('codeExecution: false')
  })
})
