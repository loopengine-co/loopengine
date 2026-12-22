import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { scaffoldAgent } from '../bin/cli.js'
import {
  agentAutoImproveChannels,
  agentRunMessage,
  readAgentJob,
  readAgentJobs,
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
  publicAgentTrigger,
  setAgentTriggerStore,
} from '../core/agent-triggers.js'
import {
  agentSnapshotContent,
  agentSnapshotFromContent,
  getAgentVersion,
  listAgentVersions,
  noteAgentVersion,
  openAuditDb,
  setAuditDb,
} from '../core/audit-store.js'
import { scopedRoute } from '../core/api-key-scope.js'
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

    // All inline scripts in agentsConfigPageHtml parse cleanly
    const scripts = [...agentsConfigPageHtml.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]!)
    expect(scripts.length).toBeGreaterThan(0)
    for (const s of scripts) {
      expect(() => new Function(s)).not.toThrow()
    }
  })
})
