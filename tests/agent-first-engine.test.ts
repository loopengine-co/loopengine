import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { scaffoldAgent } from '../bin/cli.js'
import {
  agentAutoImproveChannels,
  agentRunMessage,
  readAgentJob,
  readAgentJobs,
  readAgentSkillInstructions,
  readSoleAgentSkill,
  requestedSkillFromPrompt,
  setAgentAutoImprove,
  setAgentDelivery,
  setAgentJobFields,
  validateAgentParams,
} from '../core/agent-jobs.js'
import {
  AgentRunner,
  FileAgentRunStore,
  agentVersionOf,
  getAgentRun,
  listAgentRuns,
  setAgentRunStore,
} from '../core/agent-runs.js'
import {
  FileAgentTriggerStore,
  createAgentTrigger,
  findAgentTriggerByToken,
  listAgentTriggers,
  paramsFromPayload,
  publicAgentTrigger,
  setAgentTriggerStore,
  triggerTaskPrompt,
  updateAgentTrigger,
} from '../core/agent-triggers.js'
import { FileSchedulerStore, createScheduledTask, setSchedulerStore } from '../core/scheduler.js'
import { ensurePrimaryJob } from '../web/agent-self-improve.js'
import { createSchedulesRoutes } from '../web/http/schedules-routes.js'
import { schedulesPageHtml } from '../web/schedules-page.js'
import {
  agentSnapshotContent,
  agentSnapshotFromContent,
  getAgentVersion,
  listAgentVersions,
  noteAgentVersion,
  openAuditDb,
  setAuditDb,
} from '../core/audit-store.js'
import { scopedRoute } from '../core/security/api-key-scope.js'
import {
  addAgentEvalCase,
  agentScores,
  draftAgentEvalStatus,
  pickAgentJudge,
  readAgentEvals,
  removeAgentEvalCase,
} from '../web/agent-evals.js'
import {
  agentDraftChanges,
  changeAgentDraft,
  discardAgentDraft,
  readAgentDraft,
  withAgentDraft,
} from '../web/agent-drafts.js'
import { agentFeedbackSummary } from '../web/agent-feedback.js'
import { agentNudgeKey, shouldNudgeAgent } from '../web/agent-nudge.js'
import { agentHealth } from '../web/agent-health.js'
import { buildAgentAudit } from '../web/agent-audit.js'
import { agentModelOptions } from '../web/agent-model-trial.js'
import { changeOf } from '../web/change-log.js'
import { agentsConfigPageHtml } from '../web/agents-config-page.js'

describe('Agent-first subsystems (Versioning, Evals, Auto-Improve, Runs, Schedules & Webhooks)', () => {
  let dir: string
  let prevCwd: string

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'le-agent-first-'))
    prevCwd = process.cwd()
    process.chdir(dir)
    setAuditDb(openAuditDb(path.join(dir, '.loopengine', 'audit.db')))
    setAgentRunStore(new FileAgentRunStore(path.join(dir, '.loopengine', 'runs')))
    setAgentTriggerStore(new FileAgentTriggerStore(path.join(dir, '.loopengine', 'triggers')))
  })

  afterEach(() => {
    setAuditDb(undefined)
    setAgentRunStore(undefined as never)
    setAgentTriggerStore(undefined as never)
    process.chdir(prevCwd)
    rmSync(dir, { recursive: true, force: true })
  })

  it('supports Agent-named versioning, evals, drafts, feedback, health, runs, and triggers directly on an agent', async () => {
    await scaffoldAgent(dir, 'refund-agent', {
      displayName: 'Refund Agent',
      systemPrompt: 'Verify order ownership before issuing any refund.',
    })
    const agentRoot = path.join(dir, 'agents', 'refund-agent')

    // 1. Agent job config & Auto-Improve settings (no workflow argument needed for readAgentJob)
    const job = readAgentJob(agentRoot)
    expect(job?.id).toBe('main')
    expect(job?.promptBacked).toBe(true)
    expect(readAgentJobs(agentRoot)).toHaveLength(1)
    expect(validateAgentParams(job!, { input: 'Order #99' })).toEqual({ input: 'Order #99' })
    expect(agentRunMessage(job!, { input: 'Order #99' })).toContain('Order #99')
    expect(agentRunMessage(job!, { input: 'Order #99' })).not.toContain('Verify order ownership')

    setAgentAutoImprove(agentRoot, 'main', { autoImprove: true, cadence: 'continuous', autoPublish: true })
    setAgentDelivery(agentRoot, 'main', { result_to_chat: true })
    const updatedJob = readAgentJob(agentRoot)!
    expect(agentAutoImproveChannels(updatedJob)).toMatchObject({ autoImprove: true, cadence: 'continuous', autoPublish: true })
    expect(updatedJob.delivery?.result_to_chat).toBe(true)

    // 2. Agent versioning & snapshot round-trip
    const snapV1 = agentSnapshotContent({
      agent: 'refund-agent',
      workflowId: 'main',
      title: updatedJob.title,
      description: updatedJob.description,
      parameters: updatedJob.parameters,
      tools: [{ name: 'issue_refund', permission: 'ask' }],
      instructions: updatedJob.instructions,
    })
    const v1 = noteAgentVersion('refund-agent', snapV1, { by: 'yanhao', reason: 'Initial prompt' })
    expect(v1).toBe(1)

    setAgentJobFields(agentRoot, 'main', {
      title: 'Refund Agent',
      instructions: 'Verify order ownership and check 30-day window before refunding.',
      parameters: updatedJob.parameters,
    })
    const snapV2 = agentSnapshotContent({
      agent: 'refund-agent',
      workflowId: 'main',
      title: 'Refund Agent',
      description: updatedJob.description,
      parameters: updatedJob.parameters,
      tools: [{ name: 'issue_refund', permission: 'ask' }],
      instructions: readAgentJob(agentRoot)!.instructions,
    })
    const v2 = noteAgentVersion('refund-agent', snapV2, { by: 'yanhao', reason: 'Added 30-day rule' })
    expect(v2).toBe(2)
    expect(listAgentVersions('refund-agent').map((v) => v.number)).toEqual([2, 1])
    expect(agentSnapshotFromContent(getAgentVersion('refund-agent', 1)!.content).instructions).toBe(
      'Verify order ownership before issuing any refund.',
    )

    // 3. Agent drafts & diffs
    const liveJob = readAgentJob(agentRoot)!
    const draft = changeAgentDraft(dir, 'refund-agent', 'main', { by: 'Self-Improve', basedOn: 2 }, (d) => ({
      ...d,
      fields: { instructions: 'Verify ownership, 30-day window, and require photo for damaged items.' },
    }))
    expect(draft).toBeDefined()
    expect(readAgentDraft(dir, 'refund-agent', 'main')?.basedOn).toBe(2)
    const draftedJob = withAgentDraft(liveJob, draft!.fields)
    expect(draftedJob.instructions).toContain('require photo')
    const changes = agentDraftChanges(
      { workflow: liveJob, delivery: liveJob.delivery, triggers: [] },
      { workflow: draftedJob, delivery: liveJob.delivery, triggers: [] },
    )
    expect(changes.length).toBeGreaterThan(0)
    discardAgentDraft(dir, 'refund-agent', 'main')
    expect(readAgentDraft(dir, 'refund-agent', 'main')).toBeUndefined()

    // 4. Agent Evals & LLM Judge helpers
    const c1 = addAgentEvalCase(agentRoot, 'main', { params: { input: 'Refund order #1001 damaged' } })
    expect(readAgentEvals(agentRoot, 'main').cases).toHaveLength(1)
    expect(draftAgentEvalStatus(readAgentEvals(agentRoot, 'main'), new Date().toISOString()).state).toBe('untested')
    const judge = pickAgentJudge(
      [{ provider: 'anthropic', models: ['claude-sonnet-4-6'] }, { provider: 'openai', models: ['gpt-5'] }],
      { provider: 'anthropic', model: 'claude-sonnet-4-6' },
    )
    expect(judge?.provider).toBe('openai')
    removeAgentEvalCase(agentRoot, 'main', c1.id)
    expect(readAgentEvals(agentRoot, 'main').cases).toHaveLength(0)

    // 5. Agent Run history, health, feedback, audit, nudge & model trial
    const runner = new AgentRunner({
      execute: async () => ({ kind: 'done', text: 'Refund approved for order #99.' }),
      versionsFor: async () => ({ workflow: 2 }),
    })
    const run = await runner.start({
      agent: 'refund-agent',
      workflow_id: 'main',
      params: { input: 'Order #99' },
      source: 'console',
      message: 'Run your "Refund Agent" job.',
    })
    await runner.idle()
    const finished = await getAgentRun('refund-agent', run.run_id)
    expect(finished?.status).toBe('done')
    expect(agentVersionOf(finished!)).toBe(2)
    const runs = await listAgentRuns('refund-agent')
    expect(runs).toHaveLength(1)
    expect(agentScores(runs).runs).toBe(1)
    expect(agentHealth(runs, new Map()).total.runs).toBe(1)
    const fb = agentFeedbackSummary(runs, 30)
    expect(fb.runs).toBe(1)
    expect(agentNudgeKey('refund-agent', 'main')).toBe('refund-agent/main')
    expect(shouldNudgeAgent(fb.readiness, undefined, 2)).toBe(false)
    const audit = buildAgentAudit({
      workflow: { agent: 'refund-agent', agentLabel: 'Refund Agent', id: 'main', title: 'Refund Agent' },
      since: new Date(Date.now() - 86400000).toISOString(),
      until: new Date(Date.now() + 86400000).toISOString(),
      runs,
      costs: new Map(),
      versions: listAgentVersions('refund-agent'),
      changes: [],
      verification: { ok: true, events: 0, unsigned: 0 },
    })
    expect(audit.counts.runs).toBe(1)
    const trials = agentModelOptions({
      available: [{ provider: 'openai', models: ['gpt-5'] }],
      current: 'anthropic claude-sonnet-4-6',
      rounds: [],
    })
    expect(trials.options).toHaveLength(1)

    // 6. Agent webhook triggers
    const { trigger, token } = await createAgentTrigger('refund-agent', liveJob, { name: 'Shopify Refunds' })
    expect(publicAgentTrigger(trigger).name).toBe('Shopify Refunds')
    expect(await listAgentTriggers('refund-agent')).toHaveLength(1)
    expect((await findAgentTriggerByToken(token))?.trigger_id).toBe(trigger.trigger_id)
  })

  it('recognizes Agent-native API scopes, change labels, and Agent-native console UI endpoints', () => {
    expect(scopedRoute('POST', '/agents/shop/run', ['run'])).toEqual({ agent: 'shop' })
    expect(scopedRoute('GET', '/agents/shop/runs', ['run'])).toEqual({ agent: 'shop' })

    expect(changeOf('POST', '/agents/shop/publish')).toEqual({ label: 'Published the agent', agent: 'shop' })
    expect(changeOf('POST', '/agents/shop/rollback')).toEqual({ label: 'Rolled back the agent', agent: 'shop' })
    expect(changeOf('PUT', '/agents/shop/auto-improve')).toEqual({ label: 'Changed Auto-Improve settings', agent: 'shop' })
    expect(changeOf('POST', '/agents/shop/evals/cases')).toEqual({ label: 'Changed eval cases', agent: 'shop' })
    expect(changeOf('POST', '/agents/shop/triggers')).toEqual({ label: 'Changed webhook triggers', agent: 'shop' })
    expect(changeOf('PUT', '/agents/shop/draft')).toBeUndefined()
    expect(changeOf('POST', '/agents/shop/versions/1/restore')).toBeUndefined()

    // Agent UI calls first-class Agent endpoints instead of /workflows/main/*
    expect(agentsConfigPageHtml).toContain("function agentJobBase(name, jobId)")
    expect(agentsConfigPageHtml).toContain("function fetchAgentAutoImproveData(name, jobId)")
    expect(agentsConfigPageHtml).toContain("'/agents/' + encodeURIComponent(name) + '/run'")
    expect(agentsConfigPageHtml).toContain("'/agents/' + encodeURIComponent(name) + '/job'")
    expect(agentsConfigPageHtml).toContain("'/agents/' + encodeURIComponent(name) + '/evals/cases'")
    expect(agentsConfigPageHtml).toContain('<code>/hooks/agents/')

    // All inline scripts in agentsConfigPageHtml and schedulesPageHtml parse cleanly
    for (const html of [agentsConfigPageHtml, schedulesPageHtml]) {
      const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]!)
      expect(scripts.length).toBeGreaterThan(0)
      for (const s of scripts) {
        expect(() => new Function(s)).not.toThrow()
      }
    }
    expect(agentsConfigPageHtml).toContain('id="ovWhPrompt"')
    expect(agentsConfigPageHtml).toContain('data-skill-target')
    expect(agentsConfigPageHtml).toContain('data-ov-sched-edit')
  })

  it('supports Specialist Agent multi-job runs: per-trigger task prompts on schedules, webhooks, and Run now', async () => {
    await scaffoldAgent(dir, 'support-agent', {
      displayName: 'Customer Support',
      systemPrompt: 'You are Customer Support. Handle refunds, shipping delays, and daily ticket digests.',
      model: { provider: 'openai', model: 'gpt-5' },
    })
    const agentRoot = path.join(dir, 'agents', 'support-agent')
    const job = readAgentJob(agentRoot, 'main')!
    expect(job.promptBacked).toBe(true)

    // 1. agentRunMessage: empty params keeps default start; single `input` becomes a clear task prompt; taskPrompt overrides
    expect(agentRunMessage(job, {})).toBe('Run your "Customer Support" job.')
    expect(agentRunMessage(job, { input: 'Summarize yesterday open tickets.' })).toBe(
      'Task for this run:\n\nSummarize yesterday open tickets.',
    )
    expect(agentRunMessage(job, {}, { taskPrompt: 'Check SLA breaches now.' })).toBe('Check SLA breaches now.')

    // 2. Per-webhook prompt: {{path}} interpolation, fenced event payload, empty payload handling, update & clear
    const { trigger } = await createAgentTrigger('support-agent', job, {
      name: 'Stripe disputes',
      payload_param: 'input',
      prompt: 'Draft evidence for Stripe dispute {{data.object.id}} using refund-policy.',
    })
    expect(publicAgentTrigger(trigger).prompt).toBe('Draft evidence for Stripe dispute {{data.object.id}} using refund-policy.')

    const stripeParams = paramsFromPayload(trigger, { id: 'evt_1', data: { object: { id: 'dp_42', amount: 5000 } } })
    expect(stripeParams.input).toContain('Draft evidence for Stripe dispute dp_42 using refund-policy.')
    expect(stripeParams.input).toContain('<payload>')
    expect(stripeParams.input).toContain('"dp_42"')
    expect(triggerTaskPrompt(trigger, {})).toBeUndefined()

    // Empty webhook body uses just the prompt without empty JSON noise
    expect(paramsFromPayload(trigger, {})).toEqual({
      input: 'Draft evidence for Stripe dispute  using refund-policy.',
    })

    // Custom-parameter trigger without payload_param gets prompt via triggerTaskPrompt
    const customJob = { ...job, parameters: { dispute_id: { description: 'Dispute', required: true } } }
    const { trigger: customTrigger } = await createAgentTrigger('support-agent', customJob, {
      name: 'Custom dispute hook',
      mapping: { dispute_id: 'data.object.id' },
      prompt: 'Handle dispute {{data.object.id}}.',
    })
    expect(paramsFromPayload(customTrigger, { data: { object: { id: 'dp_99' } } })).toEqual({ dispute_id: 'dp_99' })
    expect(triggerTaskPrompt(customTrigger, { data: { object: { id: 'dp_99' } } })).toBe('Handle dispute dp_99.')

    // Partial update preserves prompt; null clears prompt
    const kept = await updateAgentTrigger(trigger.trigger_id, job, { name: 'Stripe disputes v2' })
    expect(kept.prompt).toBe('Draft evidence for Stripe dispute {{data.object.id}} using refund-policy.')
    const cleared = await updateAgentTrigger(trigger.trigger_id, job, { prompt: null })
    expect(cleared.prompt).toBeUndefined()

    // 3. Schedules: multiple schedules on one Specialist Agent, each with its own task prompt routed through `main`
    setSchedulerStore(new FileSchedulerStore(dir))
    const entry = {
      config: { name: 'support-agent', displayName: 'Customer Support', systemPrompt: job.instructions },
      createModelCall: () => { throw new Error('unused') },
    }
    const invoke = async (method: string, pathname: string, body: Record<string, unknown> = {}) => {
      let status = 0
      let raw = ''
      const res = {
        writeHead(s: number) { status = s; return res },
        end(chunk?: string) { raw = chunk ?? '' },
      } as unknown as import('node:http').ServerResponse
      const routes = createSchedulesRoutes({
        getEntry: (n) => (n === 'support-agent' ? entry : undefined),
        tickScheduler: () => {},
        readJsonBody: async () => body,
      })
      await routes.handleSchedulesRoute({ method } as import('node:http').IncomingMessage, res, pathname)
      return { status, body: JSON.parse(raw) }
    }

    const s1 = await invoke('POST', '/agents/support-agent/schedules', {
      task_name: 'Morning ticket digest',
      prompt: 'Summarize yesterday open tickets and highlight urgent escalations.',
      schedule: { every: '1d', at: '09:00' },
    })
    expect(s1.status).toBe(201)
    expect(s1.body.workflow_id).toBe('main')
    expect(s1.body.params).toEqual({ input: 'Summarize yesterday open tickets and highlight urgent escalations.' })

    const s2 = await invoke('POST', '/agents/support-agent/schedules', {
      task_name: 'Weekly complaint trends',
      message: 'Group this week refund reasons and recommend top 3 fixes.',
      schedule: { every: '7d', at: '17:00', weekday: 'friday' },
    })
    expect(s2.status).toBe(201)
    expect(s2.body.workflow_id).toBe('main')
    expect(s2.body.params).toEqual({ input: 'Group this week refund reasons and recommend top 3 fixes.' })

    const listed = await invoke('GET', '/agents/support-agent/schedules')
    expect(listed.status).toBe(200)
    expect(listed.body.tasks.map((t: { task_prompt?: string }) => t.task_prompt)).toEqual([
      'Summarize yesterday open tickets and highlight urgent escalations.',
      'Group this week refund reasons and recommend top 3 fixes.',
    ])

    const edited = await invoke('PUT', `/schedules/${s1.body.task_id}`, {
      task_name: 'Morning ticket digest',
      prompt: 'Summarize overnight VIP tickets only.',
    })
    expect(edited.status).toBe(200)
    expect(edited.body.params).toEqual({ input: 'Summarize overnight VIP tickets only.' })
  })

  it('never lets a legacy workflow:true skill override main, auto-migrates legacy schedules, and inlines explicitly selected skills', async () => {
    await scaffoldAgent(dir, 'research-agent', {
      displayName: 'Research Agent',
      systemPrompt: 'Default research agent instructions.',
      model: { provider: 'openai', model: 'gpt-5' },
    })
    const agentRoot = path.join(dir, 'agents', 'research-agent')
    // A skill with legacy `workflow: true` frontmatter MUST NOT override or hide `main`
    mkdirSync(path.join(agentRoot, 'skills', 'old-digest'), { recursive: true })
    writeFileSync(
      path.join(agentRoot, 'skills', 'old-digest', 'SKILL.md'),
      '---\nname: old-digest\ndescription: Legacy digest workflow\nworkflow: true\ntitle: Old Digest\n---\n\nRun the old digest.\n',
    )
    // Newly added regular skill (e.g. from Context -> Add as a skill)
    mkdirSync(path.join(agentRoot, 'skills', 'search-techcrunch-and-product-hunt-to-ai'), { recursive: true })
    writeFileSync(
      path.join(agentRoot, 'skills', 'search-techcrunch-and-product-hunt-to-ai', 'SKILL.md'),
      '---\nname: search-techcrunch-and-product-hunt-to-ai\ndescription: Search TechCrunch and Product Hunt for AI news\n---\n\n# Search TechCrunch & Product Hunt\n\n1. Search TechCrunch for AI startups.\n2. Search Product Hunt for AI launches.\n',
    )

    // 1. Legacy skill-workflow override is completely gone on folder agents (`index.ts`)
    expect(readAgentJobs(agentRoot).map((j) => j.id)).toEqual(['main'])
    expect(readAgentJob(agentRoot, 'old-digest')).toBeUndefined()
    expect(ensurePrimaryJob('research-agent', { displayName: 'Research Agent', systemPrompt: 'Default research agent instructions.' }).id).toBe('main')

    const skillPrompt = 'Use the "search-techcrunch-and-product-hunt-to-ai" skill: Search TechCrunch and Product Hunt for AI news'
    expect(requestedSkillFromPrompt(skillPrompt)).toBe('search-techcrunch-and-product-hunt-to-ai')
    const skillBody = readAgentSkillInstructions(agentRoot, 'search-techcrunch-and-product-hunt-to-ai')
    expect(skillBody).toContain('Search TechCrunch for AI startups')

    const mainJob = readAgentJob(agentRoot, 'main')!
    const runMsg = agentRunMessage(mainJob, { input: skillPrompt }, { skill: { name: 'search-techcrunch-and-product-hunt-to-ai', instructions: skillBody! } })
    expect(runMsg).toContain('Task for this run:')
    expect(runMsg).toContain('Follow the "search-techcrunch-and-product-hunt-to-ai" skill instructions below for this run')
    expect(runMsg).toContain('Search TechCrunch for AI startups')

    // Setup routes for schedule migration & persistence checks
    setSchedulerStore(new FileSchedulerStore(dir))
    const entry = {
      config: { name: 'research-agent', displayName: 'Research Agent', systemPrompt: mainJob.instructions },
      createModelCall: () => { throw new Error('unused') },
    }
    const invoke = async (method: string, pathname: string, body: Record<string, unknown> = {}) => {
      let status = 0
      let raw = ''
      const res = {
        writeHead(s: number) { status = s; return res },
        end(chunk?: string) { raw = chunk ?? '' },
      } as unknown as import('node:http').ServerResponse
      const routes = createSchedulesRoutes({
        getEntry: (n) => (n === 'research-agent' ? entry : undefined),
        tickScheduler: () => {},
        readJsonBody: async () => body,
      })
      await routes.handleSchedulesRoute({ method } as import('node:http').IncomingMessage, res, pathname)
      return { status, body: JSON.parse(raw) }
    }

    // 2. A leftover schedule from an older workspace referencing `old-digest` auto-migrates to `main` preserving its skill
    const leftover = await createScheduledTask({
      agent: 'research-agent',
      workflow_id: 'old-digest',
      task_name: 'Old Digest',
      schedule: { every: '1d', at: '09:00' },
    })
    const afterMigrate = await invoke('GET', '/agents/research-agent/schedules')
    expect(afterMigrate.status).toBe(200)
    expect(afterMigrate.body.tasks[0].workflow_id).toBe('main')
    expect(afterMigrate.body.tasks[0].task_prompt).toBe('Use the "old-digest" skill.')
    expect(afterMigrate.body.tasks[0].workflow_missing).toBeUndefined()

    // Editing it to pick the new skill persists `params.input` cleanly
    const edited = await invoke('PUT', `/schedules/${leftover.task_id}`, {
      task_name: 'AI News Digest',
      prompt: skillPrompt,
    })
    expect(edited.status).toBe(200)
    expect(edited.body.workflow_id).toBe('main')
    expect(edited.body.params).toEqual({ input: skillPrompt })

    // 3. Creating a schedule even with an old `job_id: 'old-digest'` routes cleanly to `main` with the prompt
    const createdWithPrompt = await invoke('POST', '/agents/research-agent/schedules', {
      task_name: 'Daily AI Scan',
      job_id: 'old-digest',
      prompt: skillPrompt,
      schedule: { every: '1d', at: '08:00' },
    })
    expect(createdWithPrompt.status).toBe(201)
    expect(createdWithPrompt.body.workflow_id).toBe('main')
    expect(createdWithPrompt.body.params).toEqual({ input: skillPrompt })

    // 4. Plain-message schedule edited with `{ prompt }` updates `message` and shows back up as `task_prompt`
    const plain = await invoke('POST', '/agents/research-agent/schedules', {
      task_name: 'Plain schedule',
      plain_message: true,
      prompt: 'Initial plain prompt',
      schedule: { every: '1d', at: '10:00' },
    })
    expect(plain.status).toBe(201)
    expect(plain.body.workflow_id).toBeUndefined()
    expect(plain.body.message).toBe('Initial plain prompt')

    const plainEdited = await invoke('PUT', `/schedules/${plain.body.task_id}`, {
      task_name: 'Plain schedule',
      prompt: skillPrompt,
    })
    expect(plainEdited.status).toBe(200)
    expect(plainEdited.body.message).toBe(skillPrompt)

    // 5. Listing schedules returns the saved `task_prompt` for all three (none empty, none workflow_missing)
    const listed = await invoke('GET', '/agents/research-agent/schedules')
    expect(listed.status).toBe(200)
    expect(listed.body.tasks).toHaveLength(3)
    for (const t of listed.body.tasks) {
      expect(t.task_prompt).toBe(skillPrompt)
      expect(t.workflow_missing).toBeUndefined()
    }

    // 6. readSoleAgentSkill returns undefined for 0 or 2+ skills, and returns the sole skill when exactly 1 exists
    expect(readSoleAgentSkill(agentRoot)).toBeUndefined()
    rmSync(path.join(agentRoot, 'skills', 'old-digest'), { recursive: true, force: true })
    const sole = readSoleAgentSkill(agentRoot)
    expect(sole?.name).toBe('search-techcrunch-and-product-hunt-to-ai')
    expect(sole?.instructions).toContain('Search TechCrunch for AI startups')

    // 7. Run now UI always posts directly to /agents/:name/run (no legacy /workflows/:id/run fallback)
    expect(agentsConfigPageHtml).toContain("var runUrl = '/agents/' + encodeURIComponent(name) + '/run';")
    expect(agentsConfigPageHtml).not.toContain('primaryJobMeta')
  })

  it('carries over legacy skill delivery.result_to_chat onto main and lets schedule Edit toggle result_to_chat', async () => {
    await scaffoldAgent(dir, 'digest-agent', {
      displayName: 'Digest Agent',
      systemPrompt: 'You are Digest Agent.',
      model: { provider: 'openai', model: 'gpt-5' },
    })
    const agentRoot = path.join(dir, 'agents', 'digest-agent')
    // Legacy workflow skill on disk with delivery.result_to_chat: true (no job.json yet)
    mkdirSync(path.join(agentRoot, 'skills', 'old-digest'), { recursive: true })
    writeFileSync(
      path.join(agentRoot, 'skills', 'old-digest', 'SKILL.md'),
      `---
name: old-digest
description: Legacy digest workflow
workflow: true
delivery:
  result_to_chat: true
---
Summarize today's updates.
`,
    )

    // Even when a schedule was ALREADY migrated onto `main` without job.json,
    // readAgentJob & migrateAgentJobs carry over delivery.result_to_chat: true!
    expect(readAgentJob(agentRoot, 'main')?.delivery?.result_to_chat).toBe(true)

    setSchedulerStore(new FileSchedulerStore(dir))
    const sched = await createScheduledTask({
      agent: 'digest-agent',
      workflow_id: 'main',
      task_name: 'Daily Digest',
      params: { input: 'Use the "old-digest" skill.' },
      schedule: { every: '1d', at: '09:00' },
    })
    const entry = {
      config: { name: 'digest-agent', displayName: 'Digest Agent', systemPrompt: 'You are Digest Agent.' },
      createModelCall: () => { throw new Error('unused') },
    }
    const invoke = async (method: string, pathname: string, body: Record<string, unknown> = {}) => {
      let status = 0
      let raw = ''
      const res = {
        writeHead(s: number) { status = s; return res },
        end(chunk?: string) { raw = chunk ?? '' },
      } as unknown as import('node:http').ServerResponse
      const routes = createSchedulesRoutes({
        getEntry: (n) => (n === 'digest-agent' ? entry : undefined),
        tickScheduler: () => {},
        readJsonBody: async () => body,
      })
      await routes.handleSchedulesRoute({ method } as import('node:http').IncomingMessage, res, pathname)
      return { status, body: JSON.parse(raw) }
    }

    const listed1 = await invoke('GET', '/agents/digest-agent/schedules')
    expect(listed1.status).toBe(200)
    expect(listed1.body.tasks[0].result_to_chat).toBe(true)
    expect(existsSync(path.join(agentRoot, 'job.json'))).toBe(true)

    // Toggling result_to_chat OFF via PUT /schedules/:id persists to job.json and stays OFF (legacy skill doesn't re-enable it)
    const turnedOff = await invoke('PUT', `/schedules/${sched.task_id}`, {
      task_name: 'Daily Digest',
      prompt: 'Use the "old-digest" skill.',
      result_to_chat: false,
    })
    expect(turnedOff.status).toBe(200)
    expect(turnedOff.body.result_to_chat).toBe(false)
    expect(readAgentJob(agentRoot, 'main')?.delivery?.result_to_chat).toBeUndefined()

    const listed2 = await invoke('GET', '/agents/digest-agent/schedules')
    expect(listed2.body.tasks[0].result_to_chat).toBe(false)

    // Turning it back ON works cleanly
    const turnedOn = await invoke('PUT', `/schedules/${sched.task_id}`, {
      task_name: 'Daily Digest',
      prompt: 'Use the "old-digest" skill.',
      result_to_chat: true,
    })
    expect(turnedOn.status).toBe(200)
    expect(turnedOn.body.result_to_chat).toBe(true)
    expect(readAgentJob(agentRoot, 'main')?.delivery?.result_to_chat).toBe(true)
  })
})
