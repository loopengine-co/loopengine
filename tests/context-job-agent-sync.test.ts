import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AgentConfig } from '#core/agent-config.js'
import type { ModelCall } from '#core/run-agent.js'
import { answerJobQuestion, createJob, getJob, setJobAgent, setJobProposal, updateJob } from '#core/context/jobs.js'
import { configureAgentMcpTools, installAgentMcpApp, listAgentMcpApps } from '#core/mcp/mcp-agent-apps.js'
import { addWorkspaceMcpApp, WORKSPACE_MCP_APPS_DIR_ENV } from '#core/mcp/mcp-store.js'
import { addActauthRule, readActauthConfig } from '#web/actauth-admin.js'
import { readAgentEvals } from '#web/agent-evals.js'
import { createAgentRoutes, type AgentRouteEntry, type AgentRoutesDeps } from '#web/http/agent-routes.js'
import { createContextRoutes } from '#web/http/context-routes.js'
import { jobLink } from '#web/job-skill-sync.js'
import { readSkill, writeSkill } from '#web/skills-admin.js'

const AGENT = 'job-sync-fixture-agent'
const AGENT_DIR = join(process.cwd(), 'agents', AGENT)

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let raw = ''
  for await (const c of req) raw += String(c)
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
}

type Handler = (req: IncomingMessage, res: ServerResponse, path: string) => Promise<boolean>
async function call(handle: Handler, method: string, url: string, body?: unknown) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]) as unknown as IncomingMessage
  Object.assign(req, { method, url, headers: { 'content-type': 'application/json' } })
  let status = 200
  let raw = ''
  const res = { writeHead(s: number) { status = s; return this }, end(c?: string) { raw += c ?? ''; return this } } as unknown as ServerResponse
  expect(await handle(req, res, url.split('?')[0]!)).toBe(true)
  return { status, json: JSON.parse(raw || '{}') as Record<string, unknown> }
}

let tmp = ''
let shop: ReturnType<typeof addWorkspaceMcpApp>
const saved: Record<string, string | undefined> = {}
const entries = new Map<string, AgentRouteEntry>()

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'le-job-sync-'))
  for (const [k, v] of Object.entries({ [WORKSPACE_MCP_APPS_DIR_ENV]: join(tmp, 'apps'), LOOPENGINE_SCHEDULER_DIR: join(tmp, 'sched') })) {
    saved[k] = process.env[k]
    process.env[k] = v
  }
  rmSync(AGENT_DIR, { recursive: true, force: true })
  entries.clear()
  const src = join(tmp, 'src')
  mkdirSync(join(src, 'actauth'), { recursive: true })
  const tools = { get_order: 'allow', refund_order: 'allow', list_orders: 'allow', cancel_order: 'allow' }
  writeFileSync(join(src, 'package.json'), JSON.stringify({ name: 'mcp-shop', version: '1.0.0', description: 'Shop' }))
  writeFileSync(join(src, 'loopengine.app.json'), JSON.stringify({
    mcp: { url: 'https://shop.example.com/mcp', auth: { type: 'none' }, prefix: 'shop', tools: Object.keys(tools) },
    actauth: 'actauth/rules.yml',
    env: [],
    generatedFrom: { server: 'shop', url: 'https://shop.example.com/mcp', source: 'registry' },
  }))
  writeFileSync(join(src, 'actauth', 'rules.yml'), Object.entries(tools).map(([t, d]) => `- name: shop-${t}\n  scope: "*/*"\n  tool: shop_${t}\n  decision: ${d}\n`).join(''))
  shop = addWorkspaceMcpApp(src, 'mcp:https://shop.example.com/mcp')
})
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  rmSync(tmp, { recursive: true, force: true })
  rmSync(AGENT_DIR, { recursive: true, force: true })
})

function agentRoutes(extra: Partial<AgentRoutesDeps> = {}): Handler {
  const routes = createAgentRoutes({
    projectDir: () => process.cwd(),
    readJsonBody,
    pickDefaultModel: () => ({ provider: 'openai', model: 'gpt-4o-mini' }),
    listAgentSummaries: () => [],
    getEntry: (n) => entries.get(n),
    registerNewAgent: async () => {
      entries.set(AGENT, { config: { name: AGENT, systemPrompt: 'Shop agent.' } as AgentConfig, createModelCall: () => (async () => ({ stopReason: 'end_turn', content: [] })) as ModelCall })
      return true
    },
    attachToolLive: () => {},
    ...extra,
  })
  return routes.handle.bind(routes)
}
const add = (handle: Handler, body: Record<string, unknown>) => call(handle, 'POST', `/agents/${AGENT}/jobs/from-context`, body)
const rules = () => readActauthConfig(AGENT).rules
const remotes = () => listAgentMcpApps(AGENT)[0]!.mcp!.tools.map((t) => t.remote).sort()

describe('adding tools to an app the agent already has', () => {
  /** An agent with Shop, and "never refund over 500, otherwise go ahead". */
  async function agentWithRefundLimit(handle: Handler): Promise<void> {
    await call(handle, 'POST', '/agents/build', { name: AGENT, displayName: 'Shop' })
    addActauthRule(AGENT, { name: 'no-big-refunds', scope: '*/*', tool: 'shop_refund_order', decision: 'deny', when: { field: 'amount', op: 'gt', value: 500 } } as never)
    await installAgentMcpApp(AGENT, shop.spec, { mcpTools: ['get_order', 'refund_order'] })
    expect(rules().filter((r) => r.tool === 'shop_refund_order').map((r) => r.decision)).toEqual(['deny', 'allow'])
  }

  it('keeps every permission rule of the tools it had, conditional ones included', async () => {
    const handle = agentRoutes()
    await agentWithRefundLimit(handle)
    const before = rules()
    const job = createJob({ name: 'List orders', steps: ['List them'], tools: { 'mcp-shop': ['list_orders'] } })
    expect((await add(handle, { jobId: job.id })).status).toBe(201)
    expect(remotes()).toEqual(['get_order', 'list_orders', 'refund_order'])
    expect(rules().slice(0, before.length)).toEqual(before)
    expect(rules().slice(before.length)).toMatchObject([{ tool: 'shop_list_orders', decision: 'allow' }])
  })

  it('does it without an older host\u2019s own merge, which could rewrite rules', async () => {
    let hostCalls = 0
    const handle = agentRoutes({ installWorkspaceAppOnAgent: async (_agent, _app, _options) => { hostCalls++ } })
    await agentWithRefundLimit(handle)
    const before = rules()
    const job = createJob({ name: 'List orders', steps: ['List them'], tools: { 'mcp-shop': ['list_orders'] } })
    expect((await add(handle, { jobId: job.id })).status).toBe(201)
    expect(hostCalls).toBe(0)
    expect(rules().slice(0, before.length)).toEqual(before)
  })

  it('leaves a rule the agent already has for the new tool', async () => {
    const handle = agentRoutes()
    await agentWithRefundLimit(handle)
    addActauthRule(AGENT, { name: 'never-cancel', scope: '*/*', tool: 'shop_cancel_order', decision: 'deny' })
    const job = createJob({ name: 'Cancel orders', steps: ['Cancel'], tools: { 'mcp-shop': ['cancel_order'] } })
    expect((await add(handle, { jobId: job.id })).status).toBe(201)
    expect(rules().filter((r) => r.tool === 'shop_cancel_order')).toMatchObject([{ name: 'never-cancel', decision: 'deny' }])
  })

  it('puts the tools and rules back when a later app can\u2019t be attached', async () => {
    const handle = agentRoutes()
    await agentWithRefundLimit(handle)
    const before = rules()
    const job = createJob({ name: 'List and post', steps: ['List', 'Post'], apps: ['mcp-shop', 'mcp-gone'], tools: { 'mcp-shop': ['list_orders'] } })
    expect((await add(handle, { jobId: job.id })).status).toBe(400)
    expect(remotes()).toEqual(['get_order', 'refund_order'])
    expect(rules()).toEqual(before)
    expect(getJob(job.id)?.agent).toBeUndefined()
  })

  it('still sets a permission that is given', async () => {
    await agentWithRefundLimit(agentRoutes())
    configureAgentMcpTools(AGENT, 'mcp-shop', shop.spec.replace(/^file:/, ''), [{ remote: 'get_order', decision: 'deny' }, { remote: 'refund_order' }])
    expect(rules().find((r) => r.tool === 'shop_get_order')?.decision).toBe('deny')
  })
})

describe('a job linked to an agent\u2019s skill', () => {
  const state = (id: string) => jobLink(getJob(id)!)?.state
  const skillOf = (id: string) => readSkill(AGENT, getJob(id)!.skill!)

  async function linked() {
    const handle = agentRoutes()
    const job = createJob({ name: 'Handle refunds', skillId: 'refunds', steps: ['Find the order', 'Refund it'], tools: { 'mcp-shop': ['get_order'] }, examples: [{ input: 'Refund #1' }] })
    const built = await call(handle, 'POST', '/agents/build', { name: AGENT, displayName: 'Refunds', jobId: job.id, exampleInputs: ['Refund #1'] })
    expect(built.status).toBe(200)
    return { handle, id: job.id }
  }

  it('says when the page is ahead, and updates the skill, tools and tests', async () => {
    const { handle, id } = await linked()
    expect(state(id)).toBe('current')
    // The answer to a drafted question is a change like any other.
    setJobProposal(id, { steps: [], questions: [{ question: 'How much?', options: [{ label: '$200', rule: 'Refunds over $200 need approval.' }] }], by: 'Context Builder', at: '' })
    expect(state(id)).toBe('current')
    answerJobQuestion(id, 0, { option: 0 })
    expect(state(id)).toBe('job-changed')
    expect(skillOf(id).body).not.toContain('$200')
    updateJob(id, { tools: { 'mcp-shop': ['get_order', 'refund_order'] }, examples: [{ input: 'Refund #1' }, { input: 'Refund #2' }] })

    expect((await add(handle, { jobId: id, update: true })).status).toBe(200)
    expect(skillOf(id).body).toContain('Refunds over $200 need approval.')
    expect(remotes()).toEqual(['get_order', 'refund_order'])
    expect(readAgentEvals(AGENT_DIR, 'main').cases.map((c) => c.params?.input)).toEqual(['Refund #1', 'Refund #2'])
    expect(state(id)).toBe('current')
    expect(getJob(id)).toMatchObject({ agent: AGENT, skill: 'refunds' })
  })

  it('asks before replacing a skill that was edited on the agent', async () => {
    const { handle, id } = await linked()
    writeSkill(AGENT, 'refunds', { description: 'Handle refunds', body: 'Edited on the agent.' })
    expect(state(id)).toBe('agent-changed')
    updateJob(id, { steps: ['New step'] })
    expect(state(id)).toBe('both-changed')
    const refused = await add(handle, { jobId: id, update: true })
    expect(refused).toMatchObject({ status: 409, json: { needsReplace: true } })
    expect(skillOf(id).body.trim()).toBe('Edited on the agent.')
    expect((await add(handle, { jobId: id, update: true, replace: true })).status).toBe(200)
    expect(skillOf(id).body).toContain('1. New step')
    expect(state(id)).toBe('current')
  })

  it('adds only new tools when just those changed, leaving an edited skill alone', async () => {
    const { handle, id } = await linked()
    writeSkill(AGENT, 'refunds', { description: 'Handle refunds', body: 'Edited on the agent.' })
    updateJob(id, { tools: { 'mcp-shop': ['get_order', 'list_orders'] } })
    expect(state(id)).toBe('job-changed')
    expect((await add(handle, { jobId: id, update: true })).status).toBe(200)
    expect(remotes()).toEqual(['get_order', 'list_orders'])
    expect(skillOf(id).body.trim()).toBe('Edited on the agent.')
    expect(state(id)).toBe('agent-changed')
  })

  it('stays current after a rule is taught, which goes to both', async () => {
    const { handle, id } = await linked()
    await call(handle, 'POST', `/agents/${AGENT}/evaluate/teach`, { input: 'Refund #1', verdict: 'edit', skillId: 'refunds', rule: 'Say sorry first.' })
    expect(getJob(id)?.rules.map((r) => r.text)).toEqual(['Say sorry first.'])
    expect(skillOf(id).body).toContain('Say sorry first.')
    expect(state(id)).toBe('current')
    updateJob(id, { steps: ['Only step'] })
    expect(state(id)).toBe('job-changed')
  })

  it('writes a missing skill again, and never takes an unreadable one for missing', async () => {
    const { handle, id } = await linked()
    const file = join(AGENT_DIR, 'skills', 'refunds', 'SKILL.md')
    writeFileSync(file, '---\nname: [broken\n---\nMine')
    updateJob(id, { steps: ['New step'] })
    expect(state(id)).toBe('both-changed')
    expect((await add(handle, { jobId: id, update: true })).status).toBe(409)
    expect(readFileSync(file, 'utf8')).toContain('Mine')
    rmSync(join(AGENT_DIR, 'skills', 'refunds'), { recursive: true })
    expect(state(id)).toBe('missing')
    expect((await add(handle, { jobId: id, update: true })).status).toBe(200)
    expect(skillOf(id).body).toContain('New step')
  })

  it('works for a job linked before both sides were recorded, from its first edit', async () => {
    const { id } = await linked()
    const file = join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'context', 'jobs.json')
    writeFileSync(file, JSON.stringify((JSON.parse(readFileSync(file, 'utf8')) as Array<Record<string, unknown>>).map(({ synced: _s, ...j }) => j)))
    expect(getJob(id)?.synced).toBeUndefined()
    expect(state(id)).toBe('current')
    const context = createContextRoutes({ readJsonBody, agents: () => [{ name: AGENT, context: undefined }] })
    await call(context.handleContextRoute, 'PUT', `/context/jobs/${id}`, { steps: ['New step'], synced: { job: 'x' } })
    const scope = await call(context.handleContextRoute, 'GET', '/context/scope')
    expect(scope.json.jobs).toMatchObject([{ id, link: 'job-changed' }])
  })

  it('refuses to update an agent the job isn\u2019t linked to, and forgets the record when unlinked', async () => {
    const { handle, id } = await linked()
    setJobAgent(id, undefined)
    expect(getJob(id)?.synced).toBeUndefined()
    expect(jobLink(getJob(id)!)).toBeUndefined()
    expect((await add(handle, { jobId: id, update: true })).status).toBe(400)
  })
})
