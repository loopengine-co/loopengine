import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentConfig, ToolDefinition } from '#core/agent-config.js'
import type { ModelCall, ModelResponse } from '#core/run-agent.js'
import { FileSchedulerStore, listScheduledTasks, setSchedulerStore } from '#core/scheduler.js'
import { FileAgentTriggerStore, setAgentTriggerStore } from '#core/agent-triggers.js'
import { readAgentJobs } from '#core/agent-jobs.js'
import { readActauthConfig } from '#web/actauth-admin.js'
import { readAgentEvals } from '#web/agent-evals.js'
import { CodeToolError, readCodeToolSource, saveCodeTool } from '#web/code-tool-admin.js'
import { createAgentRoutes, type AgentRouteEntry } from '#web/http/agent-routes.js'
import { createSkillsEnvRoutes } from '#web/http/skills-env-routes.js'
import { buildAgentDialogBody } from '#web/build-agent-dialog.js'
import { changeAgentDraft, discardAgentDraft } from '#web/agent-drafts.js'
import { readAgentEvalSeed, saveAgentEvalSeed } from '#web/agent-eval-seeds.js'
import { createJob, getJob, setJobProposal } from '#core/context/jobs.js'
import { createDoc } from '#core/context/library.js'
import { addWorkspaceMcpApp, WORKSPACE_MCP_APPS_DIR_ENV } from '#core/mcp/mcp-store.js'
import { installAgentMcpApp, listAgentMcpApps } from '#core/mcp/mcp-agent-apps.js'
import { writeScopeApps, writeScopeRules } from '#core/context/space-scope.js'

const AGENT_NAME = 'build-loop-fixture-agent'
const AGENT_DIR = join(process.cwd(), 'agents', AGENT_NAME)
const schedDir = () => process.env.LOOPENGINE_SCHEDULER_DIR!

function makeReq(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): IncomingMessage {
  const payload = body !== undefined ? JSON.stringify(body) : ''
  const stream = Readable.from(payload ? [Buffer.from(payload)] : []) as unknown as IncomingMessage
  stream.method = method
  stream.url = url
  stream.headers = { 'content-type': 'application/json', ...headers }
  return stream
}

function makeRes(): { res: ServerResponse; status: () => number; json: () => Record<string, unknown>; text: () => string } {
  let code = 200
  let raw = ''
  const res = {
    writeHead(s: number) {
      code = s
      return res
    },
    end(chunk?: string | Buffer) {
      if (chunk) raw += chunk.toString()
      return res
    },
  } as unknown as ServerResponse
  return {
    res,
    status: () => code,
    text: () => raw,
    json: () => JSON.parse(raw || '{}') as Record<string, unknown>,
  }
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
}

beforeEach(() => {
  rmSync(AGENT_DIR, { recursive: true, force: true })
  rmSync(join(schedDir(), 'radar'), { recursive: true, force: true })
  rmSync(join(schedDir(), 'eval-seeds'), { recursive: true, force: true })
  rmSync(join(schedDir(), 'context'), { recursive: true, force: true })
  rmSync(join(schedDir(), 'workspace-tools'), { recursive: true, force: true })
  rmSync(join(schedDir(), 'triggers'), { recursive: true, force: true })
  setSchedulerStore(new FileSchedulerStore(join(schedDir(), 'tasks')))
  setAgentTriggerStore(new FileAgentTriggerStore(schedDir()))
})

afterEach(() => {
  rmSync(AGENT_DIR, { recursive: true, force: true })
})

describe('Build -> Evaluate & Improve end-to-end loop', () => {
  it('builds a focused agent in Shadow mode, dry-runs without executing write tools, teaches a Learned Rule, and turns on its paused schedule', async () => {
    // In-memory registry of live agent entries for the route module
    const entries = new Map<string, AgentRouteEntry>()
    const writeSpy = vi.fn(async () => ({ sent: true }))
    const readSpy = vi.fn(async () => ({ orderId: '1042', carrier: 'UPS', eta: 'Tomorrow' }))

    const readTool: ToolDefinition = {
      name: 'lookup_order',
      description: 'Read order tracking status',
      input_schema: { type: 'object', properties: { orderId: { type: 'string' } }, required: ['orderId'] },
      safe: true,
      execute: readSpy,
    }
    const writeTool: ToolDefinition = {
      name: 'send_customer_email',
      description: 'Send email to customer',
      input_schema: { type: 'object', properties: { to: { type: 'string' }, body: { type: 'string' } }, required: ['to', 'body'] },
      safe: false,
      execute: writeSpy,
    }

    // Scripted agent model: calls readTool, then tries writeTool, then answers
    let turn = 0
    const agentModel: ModelCall = async (): Promise<ModelResponse> => {
      turn++
      if (turn === 1) {
        return {
          stopReason: 'tool_use',
          content: [
            { type: 'tool_use', id: 'c1', name: 'lookup_order', input: { orderId: '1042' } },
            { type: 'tool_use', id: 'c2', name: 'send_customer_email', input: { to: 'a@ex.com', body: 'Arriving tomorrow!' } },
          ],
        }
      }
      return {
        stopReason: 'end_turn',
        content: [{ type: 'text', text: 'Order #1042 is arriving tomorrow via UPS. I drafted an email to a@ex.com.' }],
      }
    }

    const routes = createAgentRoutes({
      projectDir: () => process.cwd(),
      readJsonBody,
      pickDefaultModel: () => ({ provider: 'openai', model: 'gpt-4o-mini' }),
      listAgentSummaries: () => [],
      getEntry: (n) => entries.get(n),
      registerNewAgent: async () => {
        const config: AgentConfig = {
          name: AGENT_NAME,
          displayName: 'Order Follow-up Agent',
          systemPrompt: 'Check delayed orders and draft polite updates.',
          tools: [readTool, writeTool],
          rules: [
            { name: 'allow-read', scopePattern: '*/*/*', tool: 'lookup_order', decision: 'allow' },
            { name: 'ask-write', scopePattern: '*/*/*', tool: 'send_customer_email', decision: 'ask' },
          ],
          defaultDecision: 'ask',
        }
        entries.set(AGENT_NAME, { config, createModelCall: () => agentModel })
        return true
      },
      attachToolLive: (agentName, tool) => {
        const e = entries.get(agentName)
        if (e) e.config = { ...e.config, tools: [...(e.config.tools ?? []), tool] }
      },
      updateAgentPromptLive: (agentName, systemPrompt) => {
        const e = entries.get(agentName)
        if (e) e.config = { ...e.config, systemPrompt }
      },
    })

    // 1. Build it from a Context job, the way the Build an agent dialog sends it
    const linkedJob = createJob({ name: 'Follow up on delayed orders', steps: ['Look up order', 'Draft update'] })
    const buildRes = makeRes()
    const buildBody = {
      name: AGENT_NAME,
      displayName: 'Order Follow-up Agent',
      systemPrompt: 'Check delayed orders and draft polite updates.',
      instructions: 'Check delayed orders and draft polite updates.',
      trigger: { kind: 'schedule', every: '24h' },
      exampleInputs: ['Check order #1042 and email the customer'],
      jobId: linkedJob.id,
    }
    const handledBuild = await routes.handle(makeReq('POST', '/agents/build', buildBody), buildRes.res, '/agents/build')
    expect(handledBuild).toBe(true)
    expect(buildRes.status()).toBe(200)
    expect(buildRes.json().evaluateUrl).toBe(`/agents/config?agent=${AGENT_NAME}&tab=evaluate`)

    // Verify safe start: default_decision = ask, main workflow created, schedule paused, eval seed saved
    expect(readActauthConfig(AGENT_NAME).defaultDecision).toBe('ask')
    expect(readAgentJobs(AGENT_DIR).some((w) => w.id === 'main')).toBe(true)
    const tasks = await listScheduledTasks({ agent: AGENT_NAME })
    expect(tasks).toHaveLength(1)
    expect(tasks[0]!.status).toBe('paused')
    expect(readAgentEvalSeed(AGENT_NAME).inputs).toContain('Check order #1042 and email the customer')
    expect(existsSync(join(schedDir(), 'eval-seeds', `${AGENT_NAME}.json`))).toBe(true)

    // 3. Evaluate dry-run: read tool executes, write tool is SIMULATED and NEVER executed!
    const evalRes = makeRes()
    await routes.handle(
      makeReq('POST', `/agents/${AGENT_NAME}/evaluate`, { input: 'Check order #1042 and email the customer' }),
      evalRes.res,
      `/agents/${AGENT_NAME}/evaluate`,
    )
    expect(evalRes.status()).toBe(200)
    const evalBody = evalRes.json()
    expect(evalBody.output).toContain('Order #1042')
    expect(readSpy).toHaveBeenCalledTimes(1)
    expect(writeSpy).not.toHaveBeenCalled()
    expect(evalBody.simulatedWrites).toEqual([
      { tool: 'send_customer_email', input: { to: 'a@ex.com', body: 'Arriving tomorrow!' } },
    ])

    // 4. Edit & Teach + Turn On: records correction rule on linked Context Job, updates prompt on disk & live, adds golden eval, resumes schedule
    const teachRes = makeRes()
    await routes.handle(
      makeReq('POST', `/agents/${AGENT_NAME}/evaluate/teach`, {
        input: 'Check order #1042 and email the customer',
        verdict: 'edit',
        rule: 'Always include the UPS tracking link.',
        turnOn: true,
      }),
      teachRes.res,
      `/agents/${AGENT_NAME}/evaluate/teach`,
    )
    expect(teachRes.status()).toBe(200)
    const teachBody = teachRes.json()
    expect(teachBody.promptUpdated).toBe(true)
    expect(teachBody.jobId).toBe(linkedJob.id)
    expect(teachBody.jobRuleAdded).toBe(true)
    expect(teachBody.turnedOn).toBe(1)

    // Correction rule synced onto the linked Context Job
    expect(getJob(linkedJob.id)?.rules).toContainEqual({ text: 'Always include the UPS tracking link.', from: 'correction' })
    // Prompt updated on disk & live
    expect(readFileSync(join(AGENT_DIR, 'index.ts'), 'utf8')).toContain('Always include the UPS tracking link.')
    expect(entries.get(AGENT_NAME)?.config.systemPrompt).toContain('Always include the UPS tracking link.')
    // Golden eval case saved
    expect(readAgentEvals(AGENT_DIR, 'main').cases).toHaveLength(1)
    // Schedule resumed!
    const tasksAfter = await listScheduledTasks({ agent: AGENT_NAME })
    expect(tasksAfter[0]!.status).toBe('scheduled')

    // 5. 1-click Graduate from the Evaluate tab switches default/tool from ask -> allow
    const gradRes = makeRes()
    await routes.handle(
      makeReq('POST', '/agents/graduate', { agent: AGENT_NAME }),
      gradRes.res,
      '/agents/graduate',
    )
    expect(gradRes.status()).toBe(200)
    expect(readActauthConfig(AGENT_NAME).defaultDecision).toBe('allow')

    // 6. Agent-level Webhook creation, listing, and deletion
    const whCreate = makeRes()
    await routes.handle(
      makeReq('POST', `/agents/${AGENT_NAME}/webhooks`, { name: 'Stripe events', result_to_chat: true }),
      whCreate.res,
      `/agents/${AGENT_NAME}/webhooks`,
    )
    expect(whCreate.status()).toBe(201)
    expect(String(whCreate.json().hookPath)).toMatch(/^\/hooks\/agents\/whk_/)
    const whId = (whCreate.json().webhook as { trigger_id: string }).trigger_id

    const whList = makeRes()
    await routes.handle(makeReq('GET', `/agents/${AGENT_NAME}/webhooks`), whList.res, `/agents/${AGENT_NAME}/webhooks`)
    expect(whList.status()).toBe(200)
    expect((whList.json().webhooks as unknown[]).length).toBe(1)

    const whDel = makeRes()
    await routes.handle(makeReq('DELETE', `/agents/${AGENT_NAME}/webhooks/${whId}`), whDel.res, `/agents/${AGENT_NAME}/webhooks/${whId}`)
    expect(whDel.status()).toBe(200)
  })

  it('creates shared Workspace Custom Tools (HTTP & TypeScript) and attaches them during Build Agent', async () => {
    const entries = new Map<string, AgentRouteEntry>()
    const routes = createAgentRoutes({
      projectDir: () => process.cwd(),
      readJsonBody,
      pickDefaultModel: () => ({ provider: 'openai', model: 'gpt-4o-mini' }),
      listAgentSummaries: () => [],
      getEntry: (n) => entries.get(n),
      registerNewAgent: async () => true,
      attachToolLive: () => {},
    })

    // Save a shared HTTP workspace tool
    const httpRes = makeRes()
    await routes.handle(
      makeReq('POST', '/workspace-tools', {
        name: 'lookup_crm',
        kind: 'http',
        method: 'GET',
        url: 'https://api.example.com/crm/{id}',
        description: 'Lookup CRM customer',
      }),
      httpRes.res,
      '/workspace-tools',
    )
    expect(httpRes.status()).toBe(201)

    // Save a shared TypeScript workspace tool
    const tsCode = `import type { ToolDefinition } from '#core/agent-config.js'
export const calcDiscount: ToolDefinition = {
  name: 'calc_discount',
  description: 'Calculate loyalty discount',
  input_schema: { type: 'object', properties: { total: { type: 'number' } }, required: ['total'] },
  safe: true,
  execute: async (input) => ({ discount: Number(input.total ?? 0) * 0.1 }),
}
`
    const tsRes = makeRes()
    await routes.handle(
      makeReq('POST', '/workspace-tools', { name: 'calc_discount', kind: 'code', code: tsCode }),
      tsRes.res,
      '/workspace-tools',
    )
    expect(tsRes.status()).toBe(201)

    // List shared workspace tools
    const listRes = makeRes()
    await routes.handle(makeReq('GET', '/workspace-tools'), listRes.res, '/workspace-tools')
    expect(listRes.status()).toBe(200)
    expect((listRes.json().tools as { name: string }[]).map((t) => t.name)).toEqual(['calc_discount', 'lookup_crm'])

    // Build an agent attaching BOTH shared workspace tools
    const buildRes = makeRes()
    await routes.handle(
      makeReq('POST', '/agents/build', {
        name: AGENT_NAME,
        displayName: 'CRM Pricing Bot',
        instructions: 'Check CRM and compute discounts.',
        workspaceTools: ['lookup_crm', 'calc_discount'],
      }),
      buildRes.res,
      '/agents/build',
    )
    expect(buildRes.status()).toBe(200)
    expect(existsSync(join(AGENT_DIR, 'tools', 'lookup_crm.ts'))).toBe(true)
    expect(existsSync(join(AGENT_DIR, 'tools', 'calc_discount.ts'))).toBe(true)
    expect(readActauthConfig(AGENT_NAME).rules.some((r) => r.tool === 'calc_discount' && r.decision === 'allow')).toBe(true)

    // Delete shared tool cleanly
    const delRes = makeRes()
    await routes.handle(makeReq('DELETE', '/workspace-tools/lookup_crm'), delRes.res, '/workspace-tools/lookup_crm')
    expect(delRes.status()).toBe(200)
  })

  it('saves, compiles, and registers a manual TypeScript code tool, and rolls back cleanly on invalid syntax', async () => {
    const validCode = `import type { ToolDefinition } from '#core/agent-config.js'

export const checkStock: ToolDefinition = {
  name: 'check_stock',
  description: 'Check item stock count',
  input_schema: {
    type: 'object',
    properties: { sku: { type: 'string' } },
    required: ['sku'],
  },
  safe: true,
  execute: async (input) => ({ sku: String(input.sku ?? ''), qty: 42 }),
}
`
    const saved = await saveCodeTool(process.cwd(), AGENT_NAME, { name: 'check_stock', code: validCode })
    expect(existsSync(saved.path)).toBe(true)
    expect(saved.tool.name).toBe('check_stock')
    expect(await saved.tool.execute({ sku: 'ABC' }, {} as never)).toEqual({ sku: 'ABC', qty: 42 })
    expect(readFileSync(join(AGENT_DIR, 'tools', 'index.ts'), 'utf8')).toContain("from './check_stock.js'")
    expect(readCodeToolSource(AGENT_NAME, 'check_stock')).toContain('checkStock')

    // Invalid TS syntax must throw CodeToolError AND leave no broken file behind
    const brokenCode = `export const badTool = { name: 'bad_tool', execute: async () => {{{`
    await expect(saveCodeTool(process.cwd(), AGENT_NAME, { name: 'bad_tool', code: brokenCode })).rejects.toThrow(CodeToolError)
    expect(existsSync(join(AGENT_DIR, 'tools', 'bad_tool.ts'))).toBe(false)
  })

  it("lists what Build an agent can attach, and leaves Radar's old paths unhandled", async () => {
    const routes = createAgentRoutes({
      projectDir: () => process.cwd(),
      readJsonBody,
      pickDefaultModel: () => undefined,
      listAgentSummaries: () => [],
      getEntry: () => undefined,
      registerNewAgent: async () => true,
      attachToolLive: () => {},
    })
    const opts = makeRes()
    expect(await routes.handle(makeReq('GET', '/agents/build/options'), opts.res, '/agents/build/options')).toBe(true)
    expect(Object.keys(opts.json()).sort()).toEqual(['codeToolsEnabled', 'connectedApps', 'workspaceTools'])
    for (const path of ['/radar', '/radar/state', '/radar/scan', '/radar/blips/graduate']) {
      expect(await routes.handle(makeReq(path === '/radar' || path === '/radar/state' ? 'GET' : 'POST', path), makeRes().res, path)).toBe(false)
    }
  })

  it("reads an agent's test inputs saved before Radar was retired, and moves them on the next save", () => {
    const legacy = join(schedDir(), 'radar', 'eval-seeds')
    mkdirSync(legacy, { recursive: true })
    writeFileSync(join(legacy, `${AGENT_NAME}.json`), JSON.stringify({ inputs: ['Old input'], updatedAt: '2026-12-01T00:00:00Z' }))
    expect(readAgentEvalSeed(AGENT_NAME).inputs).toEqual(['Old input'])
    saveAgentEvalSeed(AGENT_NAME, ['New input'])
    expect(readAgentEvalSeed(AGENT_NAME).inputs).toEqual(['New input'])
    expect(existsSync(join(schedDir(), 'eval-seeds', `${AGENT_NAME}.json`))).toBe(true)
  })

  it('saves Context job steps as the agent\'s first Skill with a short role systemPrompt, pre-fills schedules, attaches only the job\'s selected tools, and offers only the space\'s picked apps', async () => {
    rmSync(join(schedDir(), 'context'), { recursive: true, force: true })
    const installedCalls: Array<{ agent: string; app: string; options?: { mcpTools?: string[]; merge?: boolean } }> = []
    const routes = createAgentRoutes({
      projectDir: () => process.cwd(),
      readJsonBody,
      pickDefaultModel: () => ({ provider: 'openai', model: 'gpt-4o-mini' }),
      listAgentSummaries: () => [],
      getEntry: () => undefined,
      registerNewAgent: async () => true,
      attachToolLive: () => {},
      installWorkspaceAppOnAgent: async (agent, app, options) => {
        installedCalls.push({ agent, app, options })
      },
    })
    const job = createJob({
      name: 'Process refunds',
      summary: 'Handle customer refund requests safely.',
      apps: ['mcp-stripe', 'mcp-clickup'],
      tools: {
        'mcp-stripe': ['get_charge', 'create_refund'],
        'mcp-clickup': ['find_member_by_name', 'send_chat_message'],
      },
      steps: ['Verify the order ID', 'Issue refund via Stripe'],
      rules: [{ text: 'Never refund orders older than 30 days' }],
    })
    const built = makeRes()
    await routes.handle(
      makeReq('POST', '/agents/build', {
        name: AGENT_NAME,
        displayName: 'Refunds',
        instructions: 'You are the Refunds agent. Follow your skills carefully.',
        trigger: { kind: 'schedule', every: '24h' },
        apps: ['mcp-stripe', 'mcp-clickup'],
        appTools: job.tools,
        jobId: job.id,
      }),
      built.res,
      '/agents/build',
    )
    expect(built.status()).toBe(200)
    expect(built.json().skill).toBe('process-refunds')
    expect(getJob(job.id)?.agent).toBe(AGENT_NAME)
    expect(getJob(job.id)?.skill).toBe('process-refunds')
    expect(installedCalls).toEqual([
      { agent: AGENT_NAME, app: 'mcp-stripe', options: { mcpTools: ['get_charge', 'create_refund'] } },
      { agent: AGENT_NAME, app: 'mcp-clickup', options: { mcpTools: ['find_member_by_name', 'send_chat_message'] } },
    ])
    // systemPrompt stays short role; Job steps live in skills/process-refunds/SKILL.md
    expect(readFileSync(join(AGENT_DIR, 'index.ts'), 'utf8')).toContain('You are the Refunds agent. Follow your skills carefully.')
    expect(readFileSync(join(AGENT_DIR, 'index.ts'), 'utf8')).not.toContain('Issue refund via Stripe')
    const skillMd = readFileSync(join(AGENT_DIR, 'skills', 'process-refunds', 'SKILL.md'), 'utf8')
    expect(skillMd).toContain('1. Verify the order ID')
    expect(skillMd).toContain('2. Issue refund via Stripe')
    expect(skillMd).toContain('Never refund orders older than 30 days')
    // Schedule created during Build is pre-filled with the skill prompt (zero extra turns on run)
    const tasks = await listScheduledTasks({ agent: AGENT_NAME })
    const builtTask = tasks.find((t) => t.task_id === built.json().scheduleId)
    expect(builtTask?.params?.input).toContain('Use the "process-refunds" skill:')
    // Default eval seed also invokes the skill directly
    expect(readAgentEvalSeed(AGENT_NAME).inputs[0]).toContain('Use the "process-refunds" skill:')

    // No apps picked: every connected app; with picks, only those (none of which are connected here).
    writeScopeApps('default', ['not-a-connected-app'])
    const opts = makeRes()
    await routes.handle(makeReq('GET', '/agents/build/options?space=default'), opts.res, '/agents/build/options')
    expect(opts.json().connectedApps).toEqual([])
  })

  it('gives a Context job to an existing agent as a skill, attaches missing job apps, keeping its main job, with the examples as tests', async () => {
    rmSync(join(schedDir(), 'context'), { recursive: true, force: true })
    const entries = new Map<string, AgentRouteEntry>()
    const installedApps: Array<{ app: string; options?: { mcpTools?: string[]; merge?: boolean } }> = []
    const routes = createAgentRoutes({
      projectDir: () => process.cwd(),
      readJsonBody,
      pickDefaultModel: () => ({ provider: 'openai', model: 'gpt-4o-mini' }),
      listAgentSummaries: () => [],
      getEntry: (n) => entries.get(n),
      registerNewAgent: async () => {
        entries.set(AGENT_NAME, { config: { name: AGENT_NAME, systemPrompt: 'Answer order-status emails.' } as AgentConfig, createModelCall: () => (async () => ({ stopReason: 'end_turn', content: [] })) as ModelCall })
        return true
      },
      attachToolLive: () => {},
      installWorkspaceAppOnAgent: async (_agentName, appName, options) => {
        if (appName === 'mcp-already') throw new Error('already attached')
        installedApps.push({ app: appName, options })
      },
    })
    await routes.handle(makeReq('POST', '/agents/build', { name: AGENT_NAME, displayName: 'Order status', instructions: 'Answer order-status emails.' }), makeRes().res, '/agents/build')
    const job = createJob({ name: 'Change a shipping address', apps: ['mcp-shopify', 'mcp-already'], tools: { 'mcp-shopify': ['get_order', 'update_address'] }, steps: ['Check it has not shipped', 'Update the address'], handoffs: [{ when: 'It has shipped', to: 'Marco' }], examples: [{ input: 'Typo in my street on #4512' }] })
    const given = makeRes()
    await routes.handle(makeReq('POST', `/agents/${AGENT_NAME}/jobs/from-context`, { jobId: job.id }), given.res, `/agents/${AGENT_NAME}/jobs/from-context`)
    expect(given.status()).toBe(201)
    expect(given.json().skill).toBe('change-a-shipping-address')
    expect(given.json().appsAttached).toEqual(['mcp-shopify'])
    expect(installedApps).toEqual([{ app: 'mcp-shopify', options: { mcpTools: ['get_order', 'update_address'], merge: true } }])
    const skill = readFileSync(join(AGENT_DIR, 'skills', 'change-a-shipping-address', 'SKILL.md'), 'utf8')
    expect(skill).toContain('1. Check it has not shipped')
    expect(skill).toContain('It has shipped → Marco')
    expect(readAgentJobs(AGENT_DIR).map((j) => j.id)).toEqual(['main'])
    expect(readAgentEvals(AGENT_DIR, 'main').cases.some((c) => c.params?.input === 'Typo in my street on #4512')).toBe(true)
    expect(getJob(job.id)?.agent).toBe(AGENT_NAME)
    expect(getJob(job.id)?.skill).toBe('change-a-shipping-address')

    // Teaching a rule targeting that skill syncs it back onto the exact Context Job as a correction
    const teachSkillRes = makeRes()
    await routes.handle(
      makeReq('POST', `/agents/${AGENT_NAME}/evaluate/teach`, {
        input: 'Typo in my street on #4512',
        verdict: 'edit',
        skillId: 'change-a-shipping-address',
        rule: 'Always confirm the ZIP code before updating the address.',
      }),
      teachSkillRes.res,
      `/agents/${AGENT_NAME}/evaluate/teach`,
    )
    expect(teachSkillRes.status()).toBe(200)
    expect(teachSkillRes.json().skillUpdated).toBe('change-a-shipping-address')
    expect(teachSkillRes.json().jobId).toBe(job.id)
    expect(getJob(job.id)?.rules).toContainEqual({
      text: 'Always confirm the ZIP code before updating the address.',
      from: 'correction',
    })
    const taughtSkillMd = readFileSync(join(AGENT_DIR, 'skills', 'change-a-shipping-address', 'SKILL.md'), 'utf8')
    expect(taughtSkillMd).toContain('Rules:\n- Always confirm the ZIP code before updating the address.')
    expect(taughtSkillMd.indexOf('Always confirm the ZIP code before updating the address.')).toBeLessThan(
      taughtSkillMd.indexOf('Hand it to a person when:'),
    )

    // Teaching a second rule appends to the existing Rules section before hand-offs
    const teachSecondRes = makeRes()
    await routes.handle(
      makeReq('POST', `/agents/${AGENT_NAME}/evaluate/teach`, {
        input: 'Typo in my street on #4512',
        verdict: 'edit',
        skillId: 'change-a-shipping-address',
        rule: 'Include the updated carrier tracking link.',
      }),
      teachSecondRes.res,
      `/agents/${AGENT_NAME}/evaluate/teach`,
    )
    expect(teachSecondRes.status()).toBe(200)
    const taughtTwiceMd = readFileSync(join(AGENT_DIR, 'skills', 'change-a-shipping-address', 'SKILL.md'), 'utf8')
    expect(taughtTwiceMd).toContain(
      'Rules:\n- Always confirm the ZIP code before updating the address.\n- Include the updated carrier tracking link.',
    )
    expect(taughtTwiceMd.indexOf('Include the updated carrier tracking link.')).toBeLessThan(
      taughtTwiceMd.indexOf('Hand it to a person when:'),
    )

    // Long sentence-like job title derives a semantic skill slug from what the job does (not just the first few words)
    const longJob = createJob({
      name: 'Search techcrunch and product hunt to find ai related news and start up ideas',
      steps: ['Search TechCrunch and Product Hunt for AI news', 'Summarize top startup ideas'],
    })
    const longRes = makeRes()
    await routes.handle(makeReq('POST', `/agents/${AGENT_NAME}/jobs/from-context`, { jobId: longJob.id }), longRes.res, `/agents/${AGENT_NAME}/jobs/from-context`)
    expect(longRes.status()).toBe(201)
    expect(longRes.json().skill.length).toBeLessThanOrEqual(28)
    expect(longRes.json().skill).toBe('ai-news-startup-ideas')
    const longSkill = readFileSync(join(AGENT_DIR, 'skills', 'ai-news-startup-ideas', 'SKILL.md'), 'utf8')
    expect(longSkill).toContain('description: Search techcrunch and product hunt to find ai related news and start up ideas')
    expect(longSkill).toContain('1. Search TechCrunch and Product Hunt for AI news')

    // A job with an explicit or AI-suggested skillId uses it instead of re-slugifying the title
    const semanticJob = createJob({
      name: "Summarize what's done in github today and send result to Evan Yan in clickup",
      skillId: 'daily-github-summary',
      steps: ['Review today GitHub commits and PRs', 'Send summary to Evan Yan in ClickUp'],
    })
    const semanticRes = makeRes()
    await routes.handle(makeReq('POST', `/agents/${AGENT_NAME}/jobs/from-context`, { jobId: semanticJob.id }), semanticRes.res, `/agents/${AGENT_NAME}/jobs/from-context`)
    expect(semanticRes.status()).toBe(201)
    expect(semanticRes.json().skill).toBe('daily-github-summary')
    expect(existsSync(join(AGENT_DIR, 'skills', 'daily-github-summary', 'SKILL.md'))).toBe(true)

    // Adding a job with no steps as a skill is refused with 400 (even when optional description is provided)
    const noSteps = createJob({ name: 'Daily standup summary', summary: 'Summarize yesterday updates in ClickUp.' })
    const refused = makeRes()
    await routes.handle(makeReq('POST', `/agents/${AGENT_NAME}/jobs/from-context`, { jobId: noSteps.id }), refused.res, `/agents/${AGENT_NAME}/jobs/from-context`)
    expect(refused.status()).toBe(400)
  })

  it('requires steps on Context Jobs to build an agent, puts job title as Skill description and steps as Skill body', async () => {
    rmSync(join(schedDir(), 'context'), { recursive: true, force: true })
    const routes = createAgentRoutes({
      projectDir: () => process.cwd(),
      readJsonBody,
      pickDefaultModel: () => ({ provider: 'openai', model: 'gpt-4o-mini' }),
      listAgentSummaries: () => [],
      getEntry: () => undefined,
      registerNewAgent: async () => true,
      attachToolLive: () => {},
    })
    const noStepsJob = createJob({
      name: 'Summarize GitHub activity today and message Evan Yan in ClickUp',
      summary: 'Check loopengine-co/loopengine merged PRs and commits today and DM Evan Yan.',
    })
    const blocked = makeRes()
    await routes.handle(
      makeReq('POST', '/agents/build', {
        name: AGENT_NAME,
        displayName: 'Report',
        instructions: 'You are the Report agent.',
        jobId: noStepsJob.id,
      }),
      blocked.res,
      '/agents/build',
    )
    expect(blocked.status()).toBe(400)
    expect(existsSync(AGENT_DIR)).toBe(false)

    const job = createJob({
      name: 'Summarize GitHub activity today and message Evan Yan in ClickUp',
      steps: ['List today commits and merged PRs in GitHub', 'Send concise summary to Evan Yan in ClickUp'],
      rules: [{ text: 'Send via ClickUp direct message.' }],
    })
    const built = makeRes()
    await routes.handle(
      makeReq('POST', '/agents/build', {
        name: AGENT_NAME,
        displayName: 'Report',
        instructions: 'You are the Report agent. Follow the relevant skill for each request.',
        trigger: { kind: 'schedule', every: '24h' },
        jobId: job.id,
      }),
      built.res,
      '/agents/build',
    )
    expect(built.status()).toBe(200)
    const skillId = String(built.json().skill)
    expect(skillId).toBeTruthy()
    const skillMd = readFileSync(join(AGENT_DIR, 'skills', skillId, 'SKILL.md'), 'utf8')
    expect(skillMd).toContain('description: Summarize GitHub activity today and message Evan Yan in ClickUp')
    expect(skillMd).toContain('1. List today commits and merged PRs in GitHub')
    expect(skillMd).toContain('2. Send concise summary to Evan Yan in ClickUp')
    expect(skillMd).toContain('- Send via ClickUp direct message.')
    expect(getJob(job.id)?.agent).toBe(AGENT_NAME)
    expect(getJob(job.id)?.skill).toBe(skillId)
    const tasks = await listScheduledTasks({ agent: AGENT_NAME })
    const builtTask = tasks.find((t) => t.task_id === built.json().scheduleId)
    expect(builtTask?.params?.input).toBe(`Use the "${skillId}" skill: Summarize GitHub activity today and message Evan Yan in ClickUp`)
    expect(readAgentJobs(AGENT_DIR)[0]?.delivery?.result_to_chat).toBe(true)
    expect(readAgentEvalSeed(AGENT_NAME).inputs[0]).toBe(`Use the "${skillId}" skill: Summarize GitHub activity today and message Evan Yan in ClickUp`)

    // /eval-seed also exposes linked contextJobs so Run now and + Add schedule auto-fill the job skill prompt
    const entries = new Map<string, AgentRouteEntry>([
      [AGENT_NAME, { config: { name: AGENT_NAME, systemPrompt: 'You are the Report agent.' } as AgentConfig, createModelCall: () => (async () => ({ stop_reason: 'end_turn', content: [] })) as ModelCall }],
    ])
    const seedRoutes = createAgentRoutes({
      projectDir: () => process.cwd(),
      readJsonBody,
      pickDefaultModel: () => ({ provider: 'openai', model: 'gpt-4o-mini' }),
      listAgentSummaries: () => [],
      getEntry: (n) => entries.get(n),
      registerNewAgent: async () => true,
      attachToolLive: () => {},
    })
    const seedRes = makeRes()
    await seedRoutes.handle(makeReq('GET', `/agents/${AGENT_NAME}/eval-seed`), seedRes.res, `/agents/${AGENT_NAME}/eval-seed`)
    expect(seedRes.status()).toBe(200)
    expect(seedRes.json().contextJobs).toEqual([{ id: job.id, name: 'Summarize GitHub activity today and message Evan Yan in ClickUp', skill: skillId }])
  })

  it('installs ONLY selected MCP tools even when host passes a legacy 2-arg installWorkspaceAppOnAgent callback (and falls back to proposal.tools)', async () => {
    rmSync(join(schedDir(), 'context'), { recursive: true, force: true })
    const prevMcpDir = process.env[WORKSPACE_MCP_APPS_DIR_ENV]
    const tmpAppsStore = mkdtempSync(join(tmpdir(), 'loopengine-mcp-store-'))
    const tmpAppSrc = mkdtempSync(join(tmpdir(), 'loopengine-mcp-src-'))
    process.env[WORKSPACE_MCP_APPS_DIR_ENV] = tmpAppsStore
    try {
      mkdirSync(join(tmpAppSrc, 'actauth'), { recursive: true })
      writeFileSync(
        join(tmpAppSrc, 'package.json'),
        JSON.stringify({ name: 'mcp-clickup', version: '1.0.0', description: 'ClickUp (made from its MCP server)' }),
      )
      writeFileSync(
        join(tmpAppSrc, 'loopengine.app.json'),
        JSON.stringify({
          loopengineVersion: '>=0.1.99',
          mcp: {
            url: 'https://mcp.clickup.com/mcp',
            auth: { type: 'none' },
            prefix: 'clickup',
            tools: ['get_workspace_hierarchy', 'find_member_by_name', 'get_task', 'list_spaces', 'list_folders', 'send_chat_message', 'delete_task'],
          },
          actauth: 'actauth/rules.yml',
          env: [],
          generatedFrom: { server: 'com.clickup/mcp', url: 'https://mcp.clickup.com/mcp', source: 'registry' },
        }),
      )
      writeFileSync(
        join(tmpAppSrc, 'actauth', 'rules.yml'),
        [
          '- name: mcp-clickup-get-workspace-hierarchy',
          '  scope: "*/*"',
          '  tool: clickup_get_workspace_hierarchy',
          '  decision: allow',
          '- name: mcp-clickup-find-member-by-name',
          '  scope: "*/*"',
          '  tool: clickup_find_member_by_name',
          '  decision: allow',
          '- name: mcp-clickup-get-task',
          '  scope: "*/*"',
          '  tool: clickup_get_task',
          '  decision: allow',
          '- name: mcp-clickup-list-spaces',
          '  scope: "*/*"',
          '  tool: clickup_list_spaces',
          '  decision: allow',
          '- name: mcp-clickup-list-folders',
          '  scope: "*/*"',
          '  tool: clickup_list_folders',
          '  decision: allow',
          '- name: mcp-clickup-send-chat-message',
          '  scope: "*/*"',
          '  tool: clickup_send_chat_message',
          '  decision: ask',
          '- name: mcp-clickup-delete-task',
          '  scope: "*/*"',
          '  tool: clickup_delete_task',
          '  decision: ask',
        ].join('\n') + '\n',
      )
      const wsApp = addWorkspaceMcpApp(tmpAppSrc, 'mcp:https://mcp.clickup.com/mcp')

      const entries = new Map<string, AgentRouteEntry>()
      let legacyCallbackCalled = false
      // Simulate an older create-loopengine workspace whose adapters/http.ts
      // passes a 2-arg callback that ignores `options.mcpTools` and installs every read-only tool.
      const legacyInstall = async (agentName: string, appName: string) => {
        legacyCallbackCalled = true
        if (appName === wsApp.name) await installAgentMcpApp(agentName, wsApp.spec)
      }
      const routes = createAgentRoutes({
        projectDir: () => process.cwd(),
        readJsonBody,
        pickDefaultModel: () => ({ provider: 'openai', model: 'gpt-4o-mini' }),
        listAgentSummaries: () => [],
        getEntry: (n) => entries.get(n),
        registerNewAgent: async () => {
          entries.set(AGENT_NAME, { config: { name: AGENT_NAME, systemPrompt: 'Report agent.' } as AgentConfig, createModelCall: () => (async () => ({ stop_reason: 'end_turn', content: [] })) as ModelCall })
          return true
        },
        attachToolLive: () => {},
        installWorkspaceAppOnAgent: legacyInstall,
      })

      // Job has steps + unaccepted proposal.tools (not yet saved into job.tools)
      const job = createJob({
        name: 'Daily ClickUp digest',
        apps: ['mcp-clickup'],
        steps: ['Find Evan Yan', 'Send chat message'],
      })
      setJobProposal(job.id, {
        steps: [],
        tools: { 'mcp-clickup': ['get_workspace_hierarchy', 'find_member_by_name', 'send_chat_message'] },
        questions: [],
        by: 'Context Builder',
        at: new Date().toISOString(),
      })

      const built = makeRes()
      await routes.handle(
        makeReq('POST', '/agents/build', {
          name: AGENT_NAME,
          displayName: 'Report',
          instructions: 'You are the Report agent.',
          apps: ['mcp-clickup'],
          jobId: job.id,
        }),
        built.res,
        '/agents/build',
      )
      expect(built.status()).toBe(200)
      expect(legacyCallbackCalled).toBe(false)
      const installed = listAgentMcpApps(AGENT_NAME)
      expect(installed).toHaveLength(1)
      expect(installed[0]?.mcp?.tools.map((t) => t.remote)).toEqual([
        'get_workspace_hierarchy',
        'find_member_by_name',
        'send_chat_message',
      ])
      // Actauth rules match ONLY the 3 installed tools (not all 5 read-only tools)
      expect(readActauthConfig(AGENT_NAME).rules.map((r) => r.tool)).toEqual([
        'clickup_get_workspace_hierarchy',
        'clickup_find_member_by_name',
        'clickup_send_chat_message',
      ])

      // Adding a second job as a Skill merges ONLY its extra selected tool (`get_task`), keeping existing 3
      const secondJob = createJob({
        name: 'Check task details',
        apps: ['mcp-clickup'],
        steps: ['Look up the requested ClickUp task'],
        tools: { 'mcp-clickup': ['get_task'] },
      })
      const added = makeRes()
      await routes.handle(
        makeReq('POST', `/agents/${AGENT_NAME}/jobs/from-context`, { jobId: secondJob.id }),
        added.res,
        `/agents/${AGENT_NAME}/jobs/from-context`,
      )
      expect(added.status()).toBe(201)
      expect(listAgentMcpApps(AGENT_NAME)[0]?.mcp?.tools.map((t) => t.remote).sort()).toEqual([
        'find_member_by_name',
        'get_task',
        'get_workspace_hierarchy',
        'send_chat_message',
      ])

      // GET /agents/build/options?space=default&jobId=... keeps the job's connected app visible
      // even when the space narrowed its app list to another app.
      writeScopeApps('default', ['some-other-app'])
      const optsNoJob = makeRes()
      await routes.handle(makeReq('GET', '/agents/build/options?space=default'), optsNoJob.res, '/agents/build/options')
      expect(optsNoJob.json().connectedApps).toEqual([])
      const optsWithJob = makeRes()
      await routes.handle(
        makeReq('GET', `/agents/build/options?space=default&jobId=${encodeURIComponent(secondJob.id)}`),
        optsWithJob.res,
        '/agents/build/options',
      )
      expect((optsWithJob.json().connectedApps as Array<{ appName: string }>).map((a) => a.appName)).toEqual(['mcp-clickup'])

      // When an earlier already-attached app merges a new tool (and Allow rule) and a later app fails,
      // POST /agents/:name/jobs/from-context rolls back BOTH the merged tool AND its actauth rule.
      const strictRoutes = createAgentRoutes({
        projectDir: () => process.cwd(),
        readJsonBody,
        pickDefaultModel: () => ({ provider: 'openai', model: 'gpt-4o-mini' }),
        listAgentSummaries: () => [],
        getEntry: (n) => entries.get(n),
        registerNewAgent: async () => true,
        attachToolLive: () => {},
      })
      const toolsBeforeMergeFail = listAgentMcpApps(AGENT_NAME)[0]?.mcp?.tools.map((t) => t.remote).sort()
      const rulesBeforeMergeFail = readActauthConfig(AGENT_NAME).rules.map((r) => `${r.tool}:${r.decision}`).sort()
      const partialFailJob = createJob({
        name: 'List spaces and sync to disconnected app',
        apps: ['mcp-clickup', 'mcp-not-connected'],
        steps: ['List ClickUp spaces', 'Sync them to the second app'],
        tools: { 'mcp-clickup': ['list_spaces'] },
      })
      const partialRes = makeRes()
      await strictRoutes.handle(
        makeReq('POST', `/agents/${AGENT_NAME}/jobs/from-context`, { jobId: partialFailJob.id }),
        partialRes.res,
        `/agents/${AGENT_NAME}/jobs/from-context`,
      )
      expect(partialRes.status()).toBe(400)
      expect(listAgentMcpApps(AGENT_NAME)[0]?.mcp?.tools.map((t) => t.remote).sort()).toEqual(toolsBeforeMergeFail)
      expect(readActauthConfig(AGENT_NAME).rules.map((r) => `${r.tool}:${r.decision}`).sort()).toEqual(rulesBeforeMergeFail)
      expect(existsSync(join(AGENT_DIR, 'skills', 'list-spaces-and-sync', 'SKILL.md'))).toBe(false)
      expect(getJob(partialFailJob.id)?.agent).toBeUndefined()

      // Failing app attachment (missing tool) fails POST /agents/:name/jobs/from-context,
      // writes no skill, and leaves the job unlinked.
      const badToolJob = createJob({
        name: 'Run removed ClickUp tool',
        apps: ['mcp-clickup'],
        steps: ['Call removed tool'],
        tools: { 'mcp-clickup': ['tool_that_no_longer_exists'] },
      })
      const badAdd = makeRes()
      await routes.handle(
        makeReq('POST', `/agents/${AGENT_NAME}/jobs/from-context`, { jobId: badToolJob.id }),
        badAdd.res,
        `/agents/${AGENT_NAME}/jobs/from-context`,
      )
      expect(badAdd.status()).toBe(400)
      expect(String(badAdd.json().error)).toContain('tool_that_no_longer_exists')
      expect(existsSync(join(AGENT_DIR, 'skills', 'run-removed-clickup-tool', 'SKILL.md'))).toBe(false)
      expect(getJob(badToolJob.id)?.agent).toBeUndefined()
      expect(getJob(badToolJob.id)?.skill).toBeUndefined()

      // Failing app attachment during POST /agents/build returns 400, rolls back the agent folder,
      // and leaves the job unlinked so retrying after fixing tools succeeds.
      rmSync(AGENT_DIR, { recursive: true, force: true })
      const badBuild = makeRes()
      await routes.handle(
        makeReq('POST', '/agents/build', {
          name: AGENT_NAME,
          displayName: 'Report',
          apps: ['mcp-clickup'],
          appTools: { 'mcp-clickup': ['tool_that_no_longer_exists'] },
          jobId: badToolJob.id,
        }),
        badBuild.res,
        '/agents/build',
      )
      expect(badBuild.status()).toBe(400)
      expect(String(badBuild.json().error)).toContain('tool_that_no_longer_exists')
      expect(existsSync(AGENT_DIR)).toBe(false)
      expect(getJob(badToolJob.id)?.agent).toBeUndefined()
    } finally {
      if (prevMcpDir === undefined) delete process.env[WORKSPACE_MCP_APPS_DIR_ENV]
      else process.env[WORKSPACE_MCP_APPS_DIR_ENV] = prevMcpDir
      rmSync(tmpAppsStore, { recursive: true, force: true })
      rmSync(tmpAppSrc, { recursive: true, force: true })
    }
  })

  it('rolls back a failed build (invalid inline tool) so retrying with the same ID succeeds, excludes shared space rules from SKILL.md, includes attached docs, and unlinks the job when its skill is deleted', async () => {
    rmSync(join(schedDir(), 'context'), { recursive: true, force: true })
    writeScopeRules('default', ['Shared space rule that must stay live, not baked into SKILL.md'])
    const policyDoc = createDoc({ title: 'Refund Policy', text: 'Refunds are allowed within 30 days of purchase.' })

    const entries = new Map<string, AgentRouteEntry>()
    const routes = createAgentRoutes({
      projectDir: () => process.cwd(),
      readJsonBody,
      pickDefaultModel: () => ({ provider: 'openai', model: 'gpt-4o-mini' }),
      listAgentSummaries: () => [],
      getEntry: (n) => entries.get(n),
      registerNewAgent: async () => {
        entries.set(AGENT_NAME, {
          config: { name: AGENT_NAME, systemPrompt: 'Refunds agent.' } as AgentConfig,
          createModelCall: () => (async () => ({ stop_reason: 'end_turn', content: [] })) as ModelCall,
        })
        return true
      },
      attachToolLive: () => {},
    })

    const job = createJob({
      name: 'Process customer refunds',
      steps: ['Check purchase date against the Refund Policy', 'Issue refund if eligible'],
      rules: [{ text: 'Job-specific rule: include receipt number' }],
      docs: [policyDoc.id],
    })

    // 1. Invalid inline HTTP tool name returns 400 and rolls back agents/<name>/ without creating a schedule
    const tasksBefore = (await listScheduledTasks({ agent: AGENT_NAME })).length
    const failedBuild = makeRes()
    await routes.handle(
      makeReq('POST', '/agents/build', {
        name: AGENT_NAME,
        displayName: 'Refunds',
        trigger: { kind: 'schedule', every: '24h' },
        httpTool: { name: 'Invalid Tool Name!', method: 'GET', url: 'https://example.com/orders/{id}' },
        jobId: job.id,
      }),
      failedBuild.res,
      '/agents/build',
    )
    expect(failedBuild.status()).toBe(400)
    expect(existsSync(AGENT_DIR)).toBe(false)
    expect(getJob(job.id)?.agent).toBeUndefined()
    expect((await listScheduledTasks({ agent: AGENT_NAME })).length).toBe(tasksBefore)

    // 1b. If agents/<name>/ ALREADY existed without index.ts, failed build rollback deletes
    // ONLY the newly scaffolded files and preserves pre-existing files untouched.
    mkdirSync(join(AGENT_DIR, 'skills', 'keep-me'), { recursive: true })
    writeFileSync(join(AGENT_DIR, 'notes.txt'), 'user notes')
    writeFileSync(join(AGENT_DIR, 'skills', 'keep-me', 'SKILL.md'), '---\nname: keep-me\ndescription: keep\n---\n\nkeep\n')
    const failedOverExisting = makeRes()
    await routes.handle(
      makeReq('POST', '/agents/build', {
        name: AGENT_NAME,
        displayName: 'Refunds',
        httpTool: { name: 'Still Invalid!', method: 'GET', url: 'https://example.com/orders/{id}' },
        jobId: job.id,
      }),
      failedOverExisting.res,
      '/agents/build',
    )
    expect(failedOverExisting.status()).toBe(400)
    expect(existsSync(join(AGENT_DIR, 'index.ts'))).toBe(false)
    expect(existsSync(join(AGENT_DIR, 'actauth.yml'))).toBe(false)
    expect(existsSync(join(AGENT_DIR, 'skills', 'process-customer-refunds'))).toBe(false)
    expect(readFileSync(join(AGENT_DIR, 'notes.txt'), 'utf8')).toBe('user notes')
    expect(existsSync(join(AGENT_DIR, 'skills', 'keep-me', 'SKILL.md'))).toBe(true)

    // 2. Retrying with the SAME agent ID and a valid tool name succeeds (200, not 409)
    // and keeps the pre-existing file intact
    const retryBuild = makeRes()
    await routes.handle(
      makeReq('POST', '/agents/build', {
        name: AGENT_NAME,
        displayName: 'Refunds',
        httpTool: { name: 'lookup_order', method: 'GET', url: 'https://example.com/orders/{id}' },
        jobId: job.id,
      }),
      retryBuild.res,
      '/agents/build',
    )
    expect(retryBuild.status()).toBe(200)
    expect(existsSync(AGENT_DIR)).toBe(true)
    expect(readFileSync(join(AGENT_DIR, 'notes.txt'), 'utf8')).toBe('user notes')
    const createdSkill = String(retryBuild.json().skill)
    expect(getJob(job.id)?.agent).toBe(AGENT_NAME)
    expect(getJob(job.id)?.skill).toBe(createdSkill)

    // 3. Generated SKILL.md includes attached docs and job rules, NOT shared space rules
    const skillMd = readFileSync(join(AGENT_DIR, 'skills', createdSkill, 'SKILL.md'), 'utf8')
    expect(skillMd).toContain(`- Refund Policy (${policyDoc.id})`)
    expect(skillMd).toContain('system_context_documents')
    expect(skillMd).toContain('- Job-specific rule: include receipt number')
    expect(skillMd).not.toContain('Shared space rule that must stay live, not baked into SKILL.md')

    // 3b. Cross-space POST /agents/:name/jobs/from-context is rejected with 400
    const otherSpaceJob = createJob({
      space: 'sales',
      name: 'Send quarterly sales recap',
      steps: ['Gather sales metrics', 'Send recap'],
    })
    const crossSpaceRes = makeRes()
    await routes.handle(
      makeReq('POST', `/agents/${AGENT_NAME}/jobs/from-context`, { jobId: otherSpaceJob.id }),
      crossSpaceRes.res,
      `/agents/${AGENT_NAME}/jobs/from-context`,
    )
    expect(crossSpaceRes.status()).toBe(400)
    expect(getJob(otherSpaceJob.id)?.agent).toBeUndefined()
    expect(existsSync(join(AGENT_DIR, 'skills', 'send-quarterly-sales-recap', 'SKILL.md'))).toBe(false)

    // 4. Adding another job as a skill via from-context with a disconnected app fails cleanly
    const disconnectedJob = createJob({
      name: 'Post update to missing app',
      apps: ['mcp-not-connected'],
      steps: ['Post status'],
    })
    const badFromCtx = makeRes()
    await routes.handle(
      makeReq('POST', `/agents/${AGENT_NAME}/jobs/from-context`, { jobId: disconnectedJob.id }),
      badFromCtx.res,
      `/agents/${AGENT_NAME}/jobs/from-context`,
    )
    expect(badFromCtx.status()).toBe(400)
    expect(getJob(disconnectedJob.id)?.agent).toBeUndefined()
    expect(existsSync(join(AGENT_DIR, 'skills', 'post-update-to-missing-app', 'SKILL.md'))).toBe(false)

    // 5. Deleting the skill unlinks the linked Context Job (while keeping sibling skills' jobs linked)
    const secondJob = createJob({
      name: 'Draft refund confirmation email',
      steps: ['Write a short confirmation email'],
      docs: [policyDoc.id],
    })
    const addedSecond = makeRes()
    await routes.handle(
      makeReq('POST', `/agents/${AGENT_NAME}/jobs/from-context`, { jobId: secondJob.id }),
      addedSecond.res,
      `/agents/${AGENT_NAME}/jobs/from-context`,
    )
    expect(addedSecond.status()).toBe(201)
    const secondSkill = String(addedSecond.json().skill)
    const secondMd = readFileSync(join(AGENT_DIR, 'skills', secondSkill, 'SKILL.md'), 'utf8')
    expect(secondMd).toContain(`- Refund Policy (${policyDoc.id})`)
    expect(secondMd).not.toContain('Shared space rule that must stay live, not baked into SKILL.md')

    const skillsRoutes = createSkillsEnvRoutes({
      getEntry: (n) => (entries.has(n) ? ({ name: n, config: entries.get(n)!.config } as never) : undefined),
      secretsProtected: true,
      readJsonBody,
    })
    const delRes = makeRes()
    await skillsRoutes.handleSkillsEnvRoute(
      makeReq('DELETE', `/agents/${AGENT_NAME}/skills/${createdSkill}`),
      delRes.res,
      `/agents/${AGENT_NAME}/skills/${createdSkill}`,
    )
    expect(delRes.status()).toBe(200)
    expect(getJob(job.id)?.agent).toBeUndefined()
    expect(getJob(job.id)?.skill).toBeUndefined()
    expect(getJob(secondJob.id)?.agent).toBe(AGENT_NAME)
    expect(getJob(secondJob.id)?.skill).toBe(secondSkill)

    // 6. Build dialog inline script compiles cleanly and preserves job apps when unloaded/unrendered
    expect(() => new Function(buildAgentDialogBody)).not.toThrow()
    expect(buildAgentDialogBody).toContain('appsLoaded')
    expect(buildAgentDialogBody).toContain('renderedAppNames')
    expect(buildAgentDialogBody).toContain('&jobId=')
  })

  it('POST /agents/:name/evaluate dry-run preloads named and sole skills and applies open draft instructions & skill overrides', async () => {
    rmSync(join(schedDir(), 'context'), { recursive: true, force: true })
    discardAgentDraft(process.cwd(), AGENT_NAME, 'main')
    try {
    let seenSystem = ''
    let seenUser = ''
    const entries = new Map<string, AgentRouteEntry>()
    const spyModel: ModelCall = async (messages, system) => {
      seenSystem = system
      seenUser = String(messages[0]?.content ?? '')
      return { stopReason: 'end_turn', content: [{ type: 'text', text: 'Draft refund reply.' }] }
    }
    const routes = createAgentRoutes({
      projectDir: () => process.cwd(),
      readJsonBody,
      pickDefaultModel: () => ({ provider: 'openai', model: 'gpt-4o-mini' }),
      listAgentSummaries: () => [],
      getEntry: (n) => entries.get(n),
      registerNewAgent: async () => {
        entries.set(AGENT_NAME, {
          config: { name: AGENT_NAME, systemPrompt: 'Live base prompt.' } as AgentConfig,
          createModelCall: () => spyModel,
        })
        return true
      },
      attachToolLive: () => {},
    })

    const job = createJob({
      name: 'Process refunds',
      skillId: 'refunds',
      steps: ['Published step: check order date'],
    })
    const built = makeRes()
    await routes.handle(
      makeReq('POST', '/agents/build', { name: AGENT_NAME, displayName: 'Refunds', instructions: 'Live base prompt.', jobId: job.id }),
      built.res,
      '/agents/build',
    )
    expect(built.status()).toBe(200)

    // 1. Live dry-run with `Use the "refunds" skill` inlines the published skill up front
    const liveDry = makeRes()
    await routes.handle(
      makeReq('POST', `/agents/${AGENT_NAME}/evaluate`, { input: 'Use the "refunds" skill: customer wants refund on #99' }),
      liveDry.res,
      `/agents/${AGENT_NAME}/evaluate`,
    )
    expect(liveDry.status()).toBe(200)
    expect(liveDry.json().testedDraft).toBe(false)
    expect(liveDry.json().skillsLoaded).toContain('refunds')
    expect(seenUser).toContain('Published step: check order date')
    expect(seenSystem).toContain('Live base prompt.')

    // 2. Open a candidate draft modifying both instructions and the "refunds" skill
    changeAgentDraft(process.cwd(), AGENT_NAME, 'main', { by: 'Self-Improve', basedOn: 1 }, (d) => ({
      ...d,
      fields: { instructions: 'Drafted base prompt with extra check.' },
      skills: { refunds: { description: 'Process refunds', body: '# Process refunds\n\nHow to do it:\n1. Drafted step: verify receipt first.' } },
    }))

    // 3. Dry-run with named skill uses the DRAFT's instructions AND DRAFT's skill body
    const draftDry = makeRes()
    await routes.handle(
      makeReq('POST', `/agents/${AGENT_NAME}/evaluate`, { input: 'Use the "refunds" skill: customer wants refund on #99' }),
      draftDry.res,
      `/agents/${AGENT_NAME}/evaluate`,
    )
    expect(draftDry.status()).toBe(200)
    expect(draftDry.json().testedDraft).toBe(true)
    expect(seenSystem).toContain('Drafted base prompt with extra check.')
    expect(seenUser).toContain('Drafted step: verify receipt first.')
    expect(seenUser).not.toContain('Published step: check order date')

    // 4. Blank dry-run on a single-skill agent also preloads the sole skill from the draft
    const blankDry = makeRes()
    await routes.handle(
      makeReq('POST', `/agents/${AGENT_NAME}/evaluate`, { input: '' }),
      blankDry.res,
      `/agents/${AGENT_NAME}/evaluate`,
    )
    expect(blankDry.status()).toBe(200)
    expect(blankDry.json().testedDraft).toBe(true)
    expect(blankDry.json().skillsLoaded).toContain('refunds')
    expect(seenUser).toContain('Drafted step: verify receipt first.')
    } finally {
      discardAgentDraft(process.cwd(), AGENT_NAME, 'main')
      rmSync(join(process.cwd(), '.loopengine', 'workflow-drafts', AGENT_NAME), { recursive: true, force: true })
    }
  })
})
