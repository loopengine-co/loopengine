import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AgentConfig } from '#core/agent-config.js'
import type { ModelCall } from '#core/run-agent.js'
import { answerJobQuestion, createJob, getJob, setJobAgent, setJobProposal, updateJob, setJobSuggestedModel } from '#core/context/jobs.js'
import { configureAgentMcpTools, installAgentMcpApp, listAgentMcpApps } from '#core/mcp/mcp-agent-apps.js'
import { addWorkspaceMcpApp, WORKSPACE_MCP_APPS_DIR_ENV } from '#core/mcp/mcp-store.js'
import { addActauthRule, readActauthConfig } from '#web/actauth-admin.js'
import { readAgentEvals } from '#web/agent-evals.js'
import { createAgentRoutes, type AgentRouteEntry, type AgentRoutesDeps } from '#web/http/agent-routes.js'
import { createContextRoutes } from '#web/http/context-routes.js'
import { jobLink } from '#web/job-skill-sync.js'
import { readSkill, writeSkill } from '#web/skills-admin.js'
import { agentNameForJob, readyModel } from '#web/new-agent-defaults.js'
import { createSpace, getAgentSpace } from '#core/spaces.js'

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

describe('an agent built from a job in one click', () => {
  const KEYS = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'DEEPSEEK_API_KEY', 'MOONSHOT_API_KEY', 'ZAI_API_KEY', 'XAI_API_KEY', 'META_API_KEY']
  const keys: Record<string, string | undefined> = {}
  const cleanUp = () => {
    for (const d of readdirSync(join(process.cwd(), 'agents'))) {
      if (d.startsWith('oneclick-fixture')) rmSync(join(process.cwd(), 'agents', d), { recursive: true, force: true })
    }
  }
  beforeEach(() => {
    cleanUp()
    for (const k of Object.keys(process.env).filter((e) => e.endsWith('_API_KEY')).concat(KEYS)) { keys[k] ??= process.env[k]; delete process.env[k] }
    process.env.DEEPSEEK_API_KEY = 'fake'
  })
  afterEach(() => {
    cleanUp()
    for (const [k, v] of Object.entries(keys)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
  })
  const routes = (extra: Partial<AgentRoutesDeps> = {}) => agentRoutes({
    pickDefaultModel: () => undefined,
    registerNewAgent: async (indexPath) => {
      const name = basename(dirname(indexPath))
      entries.set(name, { config: { name, systemPrompt: '' } as AgentConfig, createModelCall: () => (async () => ({ stopReason: 'end_turn', content: [] })) as ModelCall })
      return true
    },
    ...extra,
  })
  const build = (handle: Handler, jobId: string) => call(handle, 'POST', '/agents/build', { jobId, space: 'default' })

  it('takes everything from the job: name, space, tools, skill, tests and a model that has a key', async () => {
    createSpace({ name: 'Shop Team' })
    const job = createJob({ name: 'Oneclick fixture', space: 'shop-team', skillId: 'refunds', steps: ['Find it', 'Refund it'], tools: { 'mcp-shop': ['refund_order'] }, examples: [{ input: 'Refund #1' }] })
    const built = await build(routes(), job.id)
    expect(built).toMatchObject({ status: 200, json: { name: 'oneclick-fixture', displayName: 'Oneclick fixture', skill: 'refunds', space: 'shop-team' } })
    const dir = join(process.cwd(), 'agents', 'oneclick-fixture')
    const index = readFileSync(join(dir, 'index.ts'), 'utf8')
    expect(index).toContain('deepseek')
    expect(index).toContain('You are the Oneclick fixture agent. Follow the relevant skill')
    expect(getAgentSpace('oneclick-fixture')).toBe('shop-team')
    expect(listAgentMcpApps('oneclick-fixture')[0]!.mcp!.tools.map((t) => t.remote)).toEqual(['refund_order'])
    expect(readActauthConfig('oneclick-fixture').defaultDecision).toBe('ask')
    expect(readAgentEvals(dir, 'main').cases.map((c) => c.params?.input)).toEqual(['Refund #1'])
    expect(getJob(job.id)).toMatchObject({ agent: 'oneclick-fixture', skill: 'refunds' })
    expect(jobLink(getJob(job.id)!)?.state).toBe('current')
  })

  it('numbers a taken name, and builds a job only once', async () => {
    const handle = routes()
    const first = createJob({ name: 'Oneclick fixture', steps: ['One'] })
    const second = createJob({ name: 'Oneclick fixture', steps: ['Two'] })
    const both = await Promise.all([build(handle, first.id), build(handle, first.id)])
    expect(both.map((r) => r.status).sort()).toEqual([200, 400])
    expect((await build(handle, first.id)).json.error).toContain('already does this job')
    expect((await build(handle, second.id)).json).toMatchObject({ name: 'oneclick-fixture-2', displayName: 'Oneclick fixture 2' })
  })

  it('leaves nothing behind when an app is missing, so the next click works', async () => {
    const handle = routes()
    const job = createJob({ name: 'Oneclick fixture', steps: ['One'], apps: ['mcp-gone'] })
    expect((await build(handle, job.id)).status).toBe(400)
    expect(existsSync(join(process.cwd(), 'agents', 'oneclick-fixture'))).toBe(false)
    updateJob(job.id, { apps: [] })
    expect((await build(handle, job.id)).status).toBe(200)
  })

  it('says so when no model is ready, or the job is gone', async () => {
    delete process.env.DEEPSEEK_API_KEY
    const job = createJob({ name: 'Oneclick fixture', steps: ['One'] })
    expect((await build(routes(), job.id)).json.error).toContain('Add a key under Models')
    expect((await build(routes(), 'job_0000000000')).json.error).toContain('no longer exists')
  })

  it('prefers the default model only when its provider has a key', () => {
    expect(readyModel({ provider: 'openai', model: 'gpt-x' })?.provider).toBe('deepseek')
    process.env.OPENAI_API_KEY = 'fake'
    expect(readyModel({ provider: 'openai', model: 'gpt-x' })).toEqual({ provider: 'openai', model: 'gpt-x' })
  })

  it('starts on the model chosen for the job, else the suggested one, else the default, as the page says', async () => {
    const context = createContextRoutes({ readJsonBody, pickDefaultModel: () => ({ provider: 'deepseek', model: 'deepseek-v4-pro' }) })
    const handle = routes({ pickDefaultModel: () => ({ provider: 'deepseek', model: 'deepseek-v4-pro' }) })
    const shown = async (id: string) => ((await call(context.handleContextRoute, 'GET', '/context/scope')).json.jobs as Array<{ id: string; startsOn: { model: string; from: string } }>).find((j) => j.id === id)!.startsOn
    const builtOn = async (id: string) => {
      const { model, from } = await shown(id)
      const built = await build(handle, id)
      expect(built.json.model).toBe(model)
      expect(readFileSync(join(process.cwd(), 'agents', String(built.json.name), 'index.ts'), 'utf8')).toContain(`model: '${model}'`)
      return [model, from]
    }
    const make = () => createJob({ name: 'Oneclick fixture', steps: ['One'] }).id
    const plain = make()
    expect(await builtOn(plain)).toEqual(['deepseek-v4-pro', 'default'])
    const suggested = make()
    setJobSuggestedModel(suggested, { provider: 'deepseek', model: 'deepseek-flash', why: 'Only reads.' })
    expect(await builtOn(suggested)).toEqual(['deepseek-flash', 'suggested'])
    const chosen = make()
    setJobSuggestedModel(chosen, { provider: 'deepseek', model: 'deepseek-v4-pro', why: 'x' })
    await call(context.handleContextRoute, 'PUT', `/context/jobs/${chosen}`, { model: { provider: 'deepseek', model: 'deepseek-flash' }, suggestedModel: { provider: 'x' } })
    expect(getJob(chosen)!.suggestedModel!.provider).toBe('deepseek')
    expect(await builtOn(chosen)).toEqual(['deepseek-flash', 'you'])
    // A suggestion on a provider whose key is gone gives way to the default.
    const gone = make()
    setJobSuggestedModel(gone, { provider: 'openai', model: 'gpt-6-luna', why: 'x' })
    expect(await builtOn(gone)).toEqual(['deepseek-v4-pro', 'default'])
    expect((await call(context.handleContextRoute, 'PUT', `/context/jobs/${gone}`, { model: { provider: 'acme', model: 'x' } })).status).toBe(400)
  })

  it('builds nothing on a provider without a key, even when an agent already names a model', async () => {
    const chosen = createJob({ name: 'Oneclick fixture', steps: ['One'], model: { provider: 'openai', model: 'gpt-6-luna' } })
    expect((await build(routes(), chosen.id)).json.error).toContain('gpt-6-luna, has no key')
    delete process.env.DEEPSEEK_API_KEY
    const job = createJob({ name: 'Oneclick fixture', steps: ['One'] })
    const handle = routes({ pickDefaultModel: () => ({ provider: 'deepseek', model: 'deepseek-v4-pro' }) })
    expect(await build(handle, job.id)).toMatchObject({ status: 400, json: { error: expect.stringContaining('Add a key under Models') } })
    expect(existsSync(join(process.cwd(), 'agents', 'oneclick-fixture'))).toBe(false)
    const context = createContextRoutes({ readJsonBody })
    expect((await call(context.handleContextRoute, 'GET', '/context/scope')).json.jobs).toMatchObject([{ startsOn: { keyMissing: true } }, { startsOn: null }])
  })

  it('names long and non-Latin titles after the skill', () => {
    const name = (n: string, skillId?: string, taken: string[] = []) => agentNameForJob(createJob({ name: n, ...(skillId ? { skillId } : {}) }), (x) => taken.includes(x))
    expect(name('Summarize what is done in github today and send it to the team', 'daily-github-summary')).toEqual({ name: 'daily-github-summary', displayName: 'Daily github summary' })
    expect(name('\u5904\u7406\u9000\u6b3e', 'order-refunds')).toEqual({ name: 'order-refunds', displayName: '\u5904\u7406\u9000\u6b3e' })
    const long = name('Handle Internationalization Req', 'a-very-long-skill-identifier-of-36-ch', ['a-very-long-skill-identifier-of-36'])
    expect(long.name.length).toBeLessThanOrEqual(36)
    expect(long.name).toMatch(/-2$/)
  })

  it('allows building a new agent or adding a skill from a result-only job without steps, and still blocks blank jobs', async () => {
    const handle = routes()
    const blank = createJob({ name: 'Blank fixture' })
    expect(await build(handle, blank.id)).toMatchObject({ status: 400, json: { error: expect.stringContaining('Describe the result or add steps') } })

    const resultOnly = createJob({
      name: 'Oneclick fixture',
      result: 'The customer gets a correct refund, or a clear reason why not.',
      skillId: 'result-refunds',
    })
    const built = await build(handle, resultOnly.id)
    expect(built.status).toBe(200)
    const builtName = String(built.json.name)
    const skill = readSkill(builtName, 'result-refunds')
    expect(skill.body).toContain('Result (what should be true when this job is done):\nThe customer gets a correct refund, or a clear reason why not.')
    expect(skill.body).toContain('Work out the steps needed to reach this result within the rules.')
    expect(skill.body).not.toContain('How it is normally done:')

    // Adding a second result-only job as a skill on an existing agent also works without steps
    entries.set(builtName, { config: { name: builtName, systemPrompt: 'Fixture.' } as AgentConfig, createModelCall: () => (async () => ({ stopReason: 'end_turn', content: [] })) as ModelCall })
    const second = createJob({ name: 'Cancel order', result: 'The order is cancelled before shipment, or the customer is told why it cannot be cancelled.' })
    const added = await call(handle, 'POST', `/agents/${builtName}/jobs/from-context`, { jobId: second.id })
    expect(added.status).toBe(201)
    expect(readSkill(builtName, String(added.json.skill)).body).toContain('Result (what should be true when this job is done):')
  })

  it('preserves nested sub-steps longer than 400 chars and formats them indented in the agent skill', async () => {
    const handle = routes()
    const ladderStep = [
      'Follow the strict decision ladder:',
      '  1. Over weight/size limit or hard US ban -> no.',
      '  2. Critical fact unknown (missing weight on borderline item, unknown battery specs, unknown ingredients) -> ask a person.',
      '  3. Check past human decisions (system_memory, tag: "decision") by deciding facts + origin (never only product name). Reuse only if both facts and reason match.',
      '  4. Matches a Safe Category in safe-categories-us.md with zero exclusions hit and zero risk_flags / missing_info -> yes (cite safe_category_id).',
    ].join('\n')
    expect(ladderStep.length).toBeGreaterThan(400)
    const nested = createJob({
      name: 'Oneclick fixture',
      skillId: 'screen-us-shipping',
      steps: ['Extract standardized facts.', ladderStep],
    })
    expect(nested.steps).toEqual(['Extract standardized facts.', ladderStep])
    const built = await build(handle, nested.id)
    expect(built.status).toBe(200)
    const skill = readSkill(String(built.json.name), 'screen-us-shipping')
    expect(skill.body).toContain('2. Follow the strict decision ladder:\n   1. Over weight/size limit or hard US ban -> no.')
    expect(skill.body).toContain('   4. Matches a Safe Category in safe-categories-us.md with zero exclusions hit and zero risk_flags / missing_info -> yes (cite safe_category_id).')
  })
})
