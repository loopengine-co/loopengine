import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentConfig, ToolDefinition } from '#core/agent-config.js'
import { runAgent, type ModelCall, type ModelResponse } from '#core/run-agent.js'
import {
  CODE_SANDBOX_ENV,
  detectSandboxCapabilities,
  executeSandboxedCode,
  resetSandboxCapabilitiesCache,
  resolveCodeExecutionConfig,
} from '#core/security/code-sandbox.js'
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

  it('supports Node --permission backend explicitly and blocks outbound network + FS escapes', async () => {
    const caps = detectSandboxCapabilities()
    if (!caps.nodePermissionFlag) return
    process.env[CODE_SANDBOX_ENV] = 'node-permission'
    resetSandboxCapabilitiesCache()

    const res = await executeSandboxedCode({
      language: 'javascript',
      code: `
import fs from 'node:fs'
let fsBlocked = false
try { fs.readFileSync(${JSON.stringify(path.join(prevCwd, 'package.json'))}, 'utf8') } catch { fsBlocked = true }
let netBlocked = false
try { await fetch('https://example.com') } catch { netBlocked = true }
console.log(JSON.stringify({ fsBlocked, netBlocked }))
`,
    })
    expect(res.ok).toBe(true)
    expect(res.sandbox).toBe('node-permission')
    expect(JSON.parse(res.stdout.trim())).toEqual({ fsBlocked: true, netBlocked: true })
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

    // Preview card check
    const tool = createExecuteCodeTool('analyst-agent', { config: resolveCodeExecutionConfig({ codeExecution: true }) })!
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
