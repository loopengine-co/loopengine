import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server as HttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { installAgentMcpApp, removeAgentMcpApp, McpAppCollisionError, McpAppManifestError } from '../core/mcp/mcp-agent-apps.js'
import { readActauthConfig } from '../web/actauth-admin.js'
import { closeMcpConnections, loadMcpAppTools, mcpAppLoadError } from '../core/mcp/mcp-runtime.js'
import { createAgentEnv } from '../core/agent-env.js'
import type { ToolContext } from '../core/agent-config.js'
// @ts-expect-error — a plain .mjs test fixture, no type declarations
import { createFakeMcpServer } from './fixtures/fake-mcp-server.mjs'

// These install made-up packages; the official-ability check has its
// own tests (tests/official-abilities.test.ts).
process.env.LOOPENGINE_ALLOW_UNOFFICIAL_ABILITIES = '1'

const AGENT_NAME = 'mcp-ability-fixture-agent'
const AGENT_DIR = join(process.cwd(), 'agents', AGENT_NAME)
const FAKE_SERVER = join(process.cwd(), 'tests', 'fixtures', 'fake-mcp-server.mjs')

afterEach(async () => {
  await closeMcpConnections()
  rmSync(AGENT_DIR, { recursive: true, force: true })
  delete process.env.FAKE_MCP_KEY
  delete process.env.FAKE_TOKEN_VALUE
  delete process.env.FAKE_DEFAULT_REPO
})

function buildMcpApp(mcp: Record<string, unknown>, options: { name?: string; version?: string; rules?: string } = {}): string {
  const { name = 'lp-fake', version = '1.0.0', rules = '- name: fake-echo\n  scope: "*/*"\n  tool: fake_echo\n  decision: allow\n- name: fake-fail\n  scope: "*/*"\n  tool: fake_fail\n  decision: ask\n' } = options
  const dir = mkdtempSync(join(tmpdir(), 'loopengine-mcp-ability-'))
  mkdirSync(join(dir, 'actauth'), { recursive: true })
  mkdirSync(join(dir, 'skills', 'fake'), { recursive: true })
  writeFileSync(join(dir, 'actauth', 'rules.yml'), rules)
  writeFileSync(join(dir, 'skills', 'fake', 'SKILL.md'), '---\nname: fake\ndescription: "How to use the fake server"\n---\n\nUse echo.\n')
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version, private: true }))
  writeFileSync(join(dir, 'loopengine.app.json'), JSON.stringify({ loopengineVersion: '*', mcp, skills: ['skills/fake'], actauth: 'actauth/rules.yml' }))
  return dir
}

const stdioMcp = (tools: string[] = ['echo', 'addNumbers', 'fail', 'whoami', 'big'], extra: Record<string, unknown> = {}) => ({
  command: process.execPath,
  args: [FAKE_SERVER],
  tools,
  ...extra,
})

function ctx(): ToolContext {
  return { agentName: AGENT_NAME, tenant: 'default', env: createAgentEnv(AGENT_NAME, AGENT_DIR) }
}

async function install(mcp: Record<string, unknown>, options?: Parameters<typeof buildMcpApp>[1]) {
  const dir = buildMcpApp(mcp, options)
  return installAgentMcpApp(AGENT_NAME, dir)
}

describe('installing an MCP app', () => {
  it('records the server and tool names, and installs its rules', async () => {
    const result = await install(stdioMcp())

    expect(result.installed).toEqual(['mcp:fake_echo', 'mcp:fake_add_numbers', 'mcp:fake_fail', 'mcp:fake_whoami', 'mcp:fake_big', 'actauth:fake-echo', 'actauth:fake-fail'])
    expect(existsSync(join(AGENT_DIR, 'tools'))).toBe(false)
    expect(readActauthConfig(AGENT_NAME).rules.map((r) => r.tool)).toEqual(['fake_echo', 'fake_fail'])
    const provenance = JSON.parse(readFileSync(join(AGENT_DIR, '.loopengine-apps.json'), 'utf8'))
    expect(provenance['lp-fake'].tools).toEqual([])
    expect(provenance['lp-fake'].mcp.tools[1]).toEqual({ name: 'fake_add_numbers', remote: 'addNumbers' })
    expect(provenance['lp-fake'].mcp.server).toEqual({ command: process.execPath, args: [FAKE_SERVER] })
  })

  it('refuses a manifest with neither a url nor a command', async () => {
    await expect(install({ tools: ['echo'] })).rejects.toThrow(McpAppManifestError)
  })

  it('refuses an OAuth sign-in without the setting it\'s kept in, or for a local server', async () => {
    await expect(install({ url: 'https://example.com/mcp', auth: { type: 'oauth' }, tools: ['echo'] })).rejects.toThrow(/needs 'env'/)
    await expect(install(stdioMcp(['echo'], { auth: { type: 'oauth', env: 'X_MCP_OAUTH' } }))).rejects.toThrow(/only for a remote server/)
  })

  it('refuses a plain-http remote server that isn\'t localhost', async () => {
    await expect(install({ url: 'http://example.com/mcp', tools: ['echo'] })).rejects.toThrow(/https/)
  })

  it('refuses a tool name another app already uses, before writing anything', async () => {
    await install(stdioMcp(['echo']))
    await expect(install(stdioMcp(['echo'], { prefix: 'fake' }), { name: 'lp-fake-two', rules: '[]' })).rejects.toThrow(McpAppCollisionError)
  })

  it('uses the manifest prefix when given', async () => {
    const result = await install(stdioMcp(['echo'], { prefix: 'demo' }), { rules: '[]' })
    expect(result.installed[0]).toBe('mcp:demo_echo')
  })
})

describe('loading and calling MCP ability tools (local server)', () => {
  it('exposes only the allowlisted tools, with the server\'s descriptions and schemas', async () => {
    await install(stdioMcp(['echo', 'addNumbers']))
    const tools = await loadMcpAppTools(AGENT_DIR, AGENT_NAME)
    expect(tools.map((t) => t.name)).toEqual(['fake_echo', 'fake_add_numbers'])
    expect(tools[0].description).toBe('Echoes the text back')
    expect(tools[0].input_schema).toMatchObject({ properties: { text: { type: 'string' } } })
  })

  it('calls the server tool and returns its text, or its structured content', async () => {
    await install(stdioMcp())
    const tools = await loadMcpAppTools(AGENT_DIR, AGENT_NAME)
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]))
    expect(await byName.fake_echo.execute({ text: 'hi' }, ctx())).toBe('echo: hi')
    expect(await byName.fake_add_numbers.execute({ a: 2, b: 3 }, ctx())).toBe('{"sum":5}')
  })

  it('turns a tool error into a thrown error', async () => {
    await install(stdioMcp())
    const fail = (await loadMcpAppTools(AGENT_DIR, AGENT_NAME)).find((t) => t.name === 'fake_fail')!
    await expect(fail.execute({}, ctx())).rejects.toThrow('it broke')
  })

  it('cuts off a result longer than maxOutputChars', async () => {
    await install(stdioMcp(['big'], { maxOutputChars: 100 }), { rules: '[]' })
    const [big] = await loadMcpAppTools(AGENT_DIR, AGENT_NAME)
    const out = (await big.execute({}, ctx())) as string
    expect(out.startsWith('x'.repeat(100) + '\n\n[cut off at 100 characters]')).toBe(true)
  })

  it('passes ${NAME} settings to a local server\'s environment', async () => {
    process.env.FAKE_TOKEN_VALUE = 'tok-123'
    await install(stdioMcp(['whoami'], { env: { FAKE_TOKEN: '${FAKE_TOKEN_VALUE}' } }), { rules: '[]' })
    const [whoami] = await loadMcpAppTools(AGENT_DIR, AGENT_NAME)
    expect(await whoami.execute({}, ctx())).toBe('tok-123')
  })

  it('leaves the tools out, with a reason, when a setting is missing', async () => {
    await install(stdioMcp(['whoami'], { env: { FAKE_TOKEN: '${FAKE_TOKEN_VALUE}' } }), { rules: '[]' })
    expect(await loadMcpAppTools(AGENT_DIR, AGENT_NAME)).toEqual([])
    expect(mcpAppLoadError(AGENT_DIR, 'lp-fake')).toMatch(/FAKE_TOKEN_VALUE is not set/)
  })

  it('loads from the schema cache without reaching the server', async () => {
    await install(stdioMcp(['echo']))
    await loadMcpAppTools(AGENT_DIR, AGENT_NAME)
    expect(existsSync(join(AGENT_DIR, '.loopengine-mcp-cache.json'))).toBe(true)
    await closeMcpConnections()
    const path = join(AGENT_DIR, '.loopengine-apps.json')
    const provenance = JSON.parse(readFileSync(path, 'utf8'))
    provenance['lp-fake'].mcp.server.command = '/nonexistent/mcp-server'
    writeFileSync(path, JSON.stringify(provenance))
    expect((await loadMcpAppTools(AGENT_DIR, AGENT_NAME)).map((t) => t.name)).toEqual(['fake_echo'])
  })

  it('remove takes its tools away and clears the cache', async () => {
    await install(stdioMcp(['echo']))
    await loadMcpAppTools(AGENT_DIR, AGENT_NAME)
    const { removed } = removeAgentMcpApp(AGENT_NAME, 'lp-fake')
    expect(removed).toContain('mcp:fake_echo')
    expect(await loadMcpAppTools(AGENT_DIR, AGENT_NAME)).toEqual([])
    expect(JSON.parse(readFileSync(join(AGENT_DIR, '.loopengine-mcp-cache.json'), 'utf8'))).toEqual({})
  })
})

describe('input defaults from settings', () => {
  it('fills owner and repo from one setting, and makes them optional in the schema', async () => {
    process.env.FAKE_DEFAULT_REPO = 'acme/checkout'
    await install(stdioMcp(['repoInfo'], { defaults: { owner: { env: 'FAKE_DEFAULT_REPO', split: '/', part: 0 }, repo: { env: 'FAKE_DEFAULT_REPO', split: '/', part: 1 } } }), { rules: '[]' })
    const [tool] = await loadMcpAppTools(AGENT_DIR, AGENT_NAME)
    expect(tool.input_schema.required).toEqual([])
    expect((tool.input_schema.properties as Record<string, { description: string }>).owner.description).toBe('Repository owner. Defaults to acme.')
    expect(await tool.execute({}, ctx())).toBe('acme/checkout')
    expect(await tool.execute({ repo: 'billing' }, ctx())).toBe('acme/billing')
  })

  it('leaves inputs required when the setting isn\'t set', async () => {
    await install(stdioMcp(['repoInfo'], { defaults: { owner: { env: 'FAKE_DEFAULT_REPO', split: '/', part: 0 } } }), { rules: '[]' })
    const [tool] = await loadMcpAppTools(AGENT_DIR, AGENT_NAME)
    expect(tool.input_schema.required).toEqual(['owner', 'repo'])
  })

  it('refuses a malformed defaults block', async () => {
    await expect(install(stdioMcp(['repoInfo'], { defaults: { owner: 42 } }), { rules: '[]' })).rejects.toThrow(/defaults/)
  })
})

describe('loading and calling MCP ability tools (remote server, key auth)', () => {
  let http: HttpServer
  let url: string
  const seenAuth: Array<string | undefined> = []

  beforeAll(async () => {
    http = createServer(async (req, res) => {
      seenAuth.push(req.headers['x-api-key'] as string | undefined)
      if (req.headers['x-api-key'] !== 'key-abc') {
        res.writeHead(401).end()
        return
      }
      // Stateless: a fresh server and transport per request.
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
      await createFakeMcpServer().connect(transport)
      await transport.handleRequest(req, res)
    })
    await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve))
    url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`
  })

  afterAll(() => new Promise<void>((resolve) => http.close(() => resolve())))

  it('sends the key from the agent\'s settings and calls the tool', async () => {
    process.env.FAKE_MCP_KEY = 'key-abc'
    await install({ url, auth: { type: 'key', env: 'FAKE_MCP_KEY', header: 'X-Api-Key' }, tools: ['echo'] })
    const [echo] = await loadMcpAppTools(AGENT_DIR, AGENT_NAME)
    expect(echo.name).toBe('fake_echo')
    expect(await echo.execute({ text: 'remote' }, ctx())).toBe('echo: remote')
    expect(seenAuth.every((h) => h === 'key-abc')).toBe(true)
  })

  it('leaves the tools out when the key is wrong', async () => {
    process.env.FAKE_MCP_KEY = 'wrong'
    await install({ url, auth: { type: 'key', env: 'FAKE_MCP_KEY', header: 'X-Api-Key' }, tools: ['echo'] })
    expect(await loadMcpAppTools(AGENT_DIR, AGENT_NAME)).toEqual([])
    expect(mcpAppLoadError(AGENT_DIR, 'lp-fake')).toBeTruthy()
  })
})
