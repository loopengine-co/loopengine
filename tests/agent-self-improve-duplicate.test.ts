import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { scaffoldAgent, AgentExistsError } from '../bin/cli.js'
import { readWorkflow, readWorkflows, setImproveNudges, setWorkflowDelivery, setWorkflowFields, workflowRunMessage } from '../core/workflows.js'
import { readAgentIndexMeta, writeAgentIndexPrompt } from '../core/agent-index-prompt.js'
import { createSpace, getAgentSpace, setAgentSpace } from '../core/spaces.js'
import { ensurePrimaryJob, PRIMARY_JOB_ID, syncAgentPromptFromMainJob } from '../web/agent-self-improve.js'
import { duplicateAgent } from '../web/agent-duplicate.js'
import { createRadarRoutes } from '../web/http/radar-routes.js'
import { agentsConfigPageHtml } from '../web/agents-config-page.js'
import { agentsListPageHtml } from '../web/agents-list-page.js'

function mockReq(method: string, url: string, body?: unknown): IncomingMessage {
  const raw = body === undefined ? '' : JSON.stringify(body)
  const req = Readable.from(raw ? [Buffer.from(raw)] : []) as unknown as IncomingMessage
  req.method = method
  req.url = url
  req.headers = { 'content-type': 'application/json', accept: 'application/json' }
  return req
}

function mockRes(): { res: ServerResponse; status: () => number; json: () => Record<string, unknown> } {
  let code = 200
  let raw = ''
  const res = {
    writeHead(s: number) {
      code = s
      return this
    },
    end(chunk?: string | Buffer) {
      if (chunk) raw += chunk.toString()
      return this
    },
  } as unknown as ServerResponse
  return {
    res,
    status: () => code,
    json: () => JSON.parse(raw || '{}') as Record<string, unknown>,
  }
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c))
  const text = Buffer.concat(chunks).toString('utf8').trim()
  return text ? (JSON.parse(text) as Record<string, unknown>) : {}
}

describe('Agent Self-Improve sync, Duplicate Agent, and single-job UI', () => {
  let dir: string
  let prevSched: string | undefined
  let prevCwd: string

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'le-selfimp-'))
    prevSched = process.env.LOOPENGINE_SCHEDULER_DIR
    process.env.LOOPENGINE_SCHEDULER_DIR = path.join(dir, '.loopengine')
    prevCwd = process.cwd()
    process.chdir(dir)
  })

  afterEach(() => {
    process.chdir(prevCwd)
    if (prevSched === undefined) delete process.env.LOOPENGINE_SCHEDULER_DIR
    else process.env.LOOPENGINE_SCHEDULER_DIR = prevSched
    rmSync(dir, { recursive: true, force: true })
  })

  it('uses agents/<name>/index.ts as the single source of truth with zero skills/main/SKILL.md file', async () => {
    await scaffoldAgent(dir, 'order-helper', {
      displayName: 'Order Helper',
      systemPrompt: 'Answer shipping questions politely.',
    })
    const agentRoot = path.join(dir, 'agents', 'order-helper')
    const legacyMainPath = path.join(agentRoot, 'skills', PRIMARY_JOB_ID, 'SKILL.md')

    // Primary `main` job is immediately readable directly from index.ts — no skills/main/SKILL.md created
    const job = ensurePrimaryJob('order-helper', {
      displayName: 'Order Helper',
      systemPrompt: 'Answer shipping questions politely.',
    })
    expect(job.id).toBe(PRIMARY_JOB_ID)
    expect(job.promptBacked).toBe(true)
    expect(job.instructions).toBe('Answer shipping questions politely.')
    expect(job.parameters.input).toBeDefined()
    expect(existsSync(legacyMainPath)).toBe(false)
    expect(readWorkflows(agentRoot).map((w) => w.id)).toEqual([PRIMARY_JOB_ID])

    // Run message for prompt-backed main job omits duplicating systemPrompt into the first user message
    const runMsg = workflowRunMessage(job, { input: 'Where is order #42?' })
    expect(runMsg).toContain('Where is order #42?')
    expect(runMsg).not.toContain('Answer shipping questions politely.')

    // Hand-editing agents/<name>/index.ts directly (e.g. in an IDE or Git) reflects immediately
    writeAgentIndexPrompt(agentRoot, {
      displayName: 'Shipping Concierge',
      systemPrompt: 'Always include tracking links in under 3 sentences.',
    })
    const afterHandEdit = readWorkflow(agentRoot, PRIMARY_JOB_ID)
    expect(afterHandEdit?.title).toBe('Shipping Concierge')
    expect(afterHandEdit?.instructions).toBe('Always include tracking links in under 3 sentences.')
    expect(existsSync(legacyMainPath)).toBe(false)

    // Self-Improve publish (`setWorkflowFields`) & optional settings (`setImproveNudges`, `setWorkflowDelivery`)
    // write prompt straight to index.ts and optional metadata to job.json — still never creating skills/main/SKILL.md
    setWorkflowFields(agentRoot, PRIMARY_JOB_ID, {
      title: 'Shipping Concierge',
      instructions: 'Self-improved prompt: check carrier API before replying.',
      parameters: job.parameters,
    })
    setImproveNudges(agentRoot, PRIMARY_JOB_ID, { autoImprove: true, cadence: 'continuous', autoPublish: true })
    setWorkflowDelivery(agentRoot, PRIMARY_JOB_ID, { result_to_chat: true })

    expect(existsSync(legacyMainPath)).toBe(false)
    expect(existsSync(path.join(agentRoot, 'job.json'))).toBe(true)
    const afterPublish = readWorkflow(agentRoot, PRIMARY_JOB_ID)
    expect(afterPublish?.instructions).toBe('Self-improved prompt: check carrier API before replying.')
    expect(afterPublish?.improveNudges?.cadence).toBe('continuous')
    expect(afterPublish?.improveNudges?.autoPublish).toBe(true)
    expect(afterPublish?.delivery?.result_to_chat).toBe(true)
    expect(readFileSync(path.join(agentRoot, 'index.ts'), 'utf8')).toContain(
      'Self-improved prompt: check carrier API before replying.',
    )

    // Syncing back via syncAgentPromptFromMainJob updates live callback + index.ts
    let livePrompt = ''
    const ok = syncAgentPromptFromMainJob(
      'order-helper',
      'Rolled back prompt: verify order status first.',
      (p) => { livePrompt = p },
    )
    expect(ok).toBe(true)
    expect(livePrompt).toBe('Rolled back prompt: verify order status first.')
    expect(readAgentIndexMeta(agentRoot).systemPrompt).toBe('Rolled back prompt: verify order status first.')
    expect(existsSync(legacyMainPath)).toBe(false)
  })

  it('ignores leftover legacy skills/main/SKILL.md body in favor of index.ts while carrying over legacy metadata', async () => {
    await scaffoldAgent(dir, 'legacy-agent', {
      displayName: 'Legacy Agent',
      systemPrompt: 'Fresh prompt from index.ts.',
    })
    const agentRoot = path.join(dir, 'agents', 'legacy-agent')
    mkdirSync(path.join(agentRoot, 'skills', 'main'), { recursive: true })
    writeFileSync(
      path.join(agentRoot, 'skills', 'main', 'SKILL.md'),
      '---\nname: main\nworkflow: true\ndescription: Carried over summary\nimprove_nudges:\n  cadence: continuous\n  auto_publish: true\n---\nStale prompt in old SKILL.md.\n',
    )

    const mainJob = readWorkflow(agentRoot, PRIMARY_JOB_ID)
    expect(mainJob?.promptBacked).toBe(true)
    expect(mainJob?.instructions).toBe('Fresh prompt from index.ts.')
    expect(mainJob?.description).toBe('Carried over summary')
    expect(mainJob?.improveNudges?.cadence).toBe('continuous')
    expect(mainJob?.improveNudges?.autoPublish).toBe(true)
    // Only one `main` job returned (no duplicate)
    expect(readWorkflows(agentRoot).map((w) => w.id)).toEqual([PRIMARY_JOB_ID])
  })

  it('duplicates an agent with tools, playbooks, guardrails, and Space while stripping secrets and old runs', async () => {
    const cs = createSpace({ name: 'Customer Service' })
    await scaffoldAgent(dir, 'shipping-drafter', {
      displayName: 'Shipping Drafter',
      systemPrompt: 'Draft shipping replies.',
    })
    setAgentSpace('shipping-drafter', cs.id)

    const srcDir = path.join(dir, 'agents', 'shipping-drafter')
    writeFileSync(path.join(srcDir, '.env'), 'SECRET_TOKEN=do-not-copy\n')
    writeFileSync(path.join(srcDir, 'actauth.yml'), 'default: ask\nrules:\n  - name: allow-read\n    tool: lookup_order\n    decision: allow\n')
    mkdirSync(path.join(srcDir, 'skills', 'tone-guide'), { recursive: true })
    writeFileSync(path.join(srcDir, 'skills', 'tone-guide', 'SKILL.md'), '---\nname: tone-guide\ndescription: Brand tone\n---\nBe warm and concise.\n')
    mkdirSync(path.join(srcDir, 'runs'), { recursive: true })
    writeFileSync(path.join(srcDir, 'runs', 'old-run.json'), '{"old":true}')

    const dup = duplicateAgent(dir, 'shipping-drafter', {
      name: 'refund-drafter',
      displayName: 'Refund Drafter',
      systemPrompt: 'Check refund eligibility and draft refund responses.',
    })
    expect(dup.name).toBe('refund-drafter')
    expect(dup.displayName).toBe('Refund Drafter')
    expect(dup.space).toBe(cs.id)
    expect(getAgentSpace('refund-drafter')).toBe(cs.id)

    const dstDir = path.join(dir, 'agents', 'refund-drafter')
    expect(existsSync(path.join(dstDir, '.env'))).toBe(false)
    expect(existsSync(path.join(dstDir, 'runs'))).toBe(false)
    expect(readFileSync(path.join(dstDir, 'actauth.yml'), 'utf8')).toContain('lookup_order')
    expect(readFileSync(path.join(dstDir, 'skills', 'tone-guide', 'SKILL.md'), 'utf8')).toContain('Brand tone')

    const indexSrc = readFileSync(path.join(dstDir, 'index.ts'), 'utf8')
    expect(indexSrc).toContain("name: 'refund-drafter'")
    expect(indexSrc).toContain("displayName: 'Refund Drafter'")
    expect(indexSrc).toContain('Check refund eligibility')

    const mainJob = readWorkflow(dstDir, PRIMARY_JOB_ID)
    expect(mainJob?.promptBacked).toBe(true)
    expect(mainJob?.title).toBe('Refund Drafter')
    expect(mainJob?.instructions).toContain('Check refund eligibility')
    expect(mainJob?.parameters.input).toBeDefined()
    expect(existsSync(path.join(dstDir, 'skills', PRIMARY_JOB_ID, 'SKILL.md'))).toBe(false)

    // Duplicate collision rejected cleanly
    expect(() => duplicateAgent(dir, 'shipping-drafter', { name: 'refund-drafter' })).toThrow(AgentExistsError)
  })

  it('serves POST /agents/:name/duplicate and persists Evaluate teach straight into index.ts without skills/main/SKILL.md', async () => {
    await scaffoldAgent(dir, 'triage-bot', {
      displayName: 'Triage Bot',
      systemPrompt: 'Classify inbound tickets.',
    })
    let livePrompt = 'Classify inbound tickets.'
    let editedReason = ''
    const registeredPaths: string[] = []

    const routes = createRadarRoutes({
      projectDir: () => dir,
      radarPageHtml: () => '',
      readJsonBody: readJson,
      pickModelCall: () => undefined,
      pickDefaultModel: () => undefined,
      listAgentSummaries: () => [],
      getEntry: (name) =>
        name === 'triage-bot'
          ? { config: { name, displayName: 'Triage Bot', systemPrompt: livePrompt }, createModelCall: () => (async () => ({ content: [] })) as never }
          : undefined,
      registerNewAgent: async (p) => {
        registeredPaths.push(p)
        return true
      },
      reloadAgent: async () => {},
      attachToolLive: () => {},
      updateAgentPromptLive: (_n, next) => { livePrompt = next },
      onMainJobEdited: (_a, _w, reason) => { editedReason = reason },
    })

    // Edit & teach updates BOTH livePrompt / index.ts AND skills/main/SKILL.md
    const rTeach = mockRes()
    await routes.handle(
      mockReq('POST', '/agents/triage-bot/evaluate/teach', {
        input: 'VIP customer urgent outage',
        verdict: 'edit',
        rule: 'Always mark VIP outages as P0',
      }),
      rTeach.res,
      '/agents/triage-bot/evaluate/teach',
    )
    expect(rTeach.status()).toBe(200)
    expect(livePrompt).toContain('Always mark VIP outages as P0')
    expect(readWorkflow(path.join(dir, 'agents', 'triage-bot'), PRIMARY_JOB_ID)?.instructions).toContain('Always mark VIP outages as P0')
    expect(existsSync(path.join(dir, 'agents', 'triage-bot', 'skills', PRIMARY_JOB_ID, 'SKILL.md'))).toBe(false)
    expect(editedReason).toContain('Always mark VIP outages as P0')

    // Duplicate over HTTP
    const rDup = mockRes()
    await routes.handle(
      mockReq('POST', '/agents/triage-bot/duplicate', {
        name: 'billing-triage',
        displayName: 'Billing Triage',
        systemPrompt: 'Classify billing disputes only.',
      }),
      rDup.res,
      '/agents/triage-bot/duplicate',
    )
    expect(rDup.status()).toBe(201)
    expect(rDup.json().name).toBe('billing-triage')
    expect(registeredPaths.length).toBe(1)
  })

  it('wires Self-Improve & Duplicate UI cleanly without Runnable skill jargon and parses all inline scripts', () => {
    expect(agentsConfigPageHtml).toContain('id="evAutoSec"')
    expect(agentsConfigPageHtml).toContain('id="evAiToggle"')
    expect(agentsConfigPageHtml).toContain('id="evApToggle"')
    expect(agentsConfigPageHtml).toContain('id="evSuggestBtn"')
    expect(agentsConfigPageHtml).toContain('id="dupAgentBtn"')
    expect(agentsConfigPageHtml).toContain('id="dupAgentForm"')
    expect(agentsConfigPageHtml).toContain('id="agRunTraceDlg"')
    expect(agentsConfigPageHtml).toContain('function openAgentRunTrace(')
    expect(agentsConfigPageHtml).not.toContain('Runnable skill')
    expect(agentsListPageHtml).toContain('&duplicate=1')

    for (const html of [agentsConfigPageHtml, agentsListPageHtml]) {
      const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)
      expect(scripts.length).toBeGreaterThan(0)
      for (const s of scripts) {
        expect(() => new Function(s)).not.toThrow()
      }
    }
  })
})
