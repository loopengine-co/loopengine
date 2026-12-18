import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { AgentExistsError } from '#bin/cli.js'
import { describeAgentAccess, effectiveContextScope, isSensitiveItem, setAgentAccessTier } from '#core/context/access.js'
import { DAILY_OPS_AGENT_NAME, DAILY_OPS_DISPLAY_NAME, DAILY_OPS_WORKFLOWS, scaffoldDailyOpsAgent } from '#core/daily-ops.js'
import { createDoc } from '#core/context/library.js'
import { addNote, searchNotes } from '#core/context/notes.js'
import { noteRunFinished } from '#core/context/run-notes.js'
import { createSource } from '#core/context/sources.js'
import { saveUpload } from '#core/context/records.js'
import { createContextTools } from '#core/system-tools/context.js'
import { readWorkflows } from '#core/workflows.js'
import { runAgent, type ModelCall } from '#core/run-agent.js'
import { getEntry, listAgents, projectDir } from '#core/agent-registry.js'
import { editAgentFile } from '#web/agent-file-admin.js'
import { contextPageHtml } from '#web/context-page.js'
import { agentsConfigPageHtml } from '#web/agents-config-page.js'
import { agentsListPageHtml } from '#web/agents-list-page.js'
import { createContextRoutes } from '#web/http/context-routes.js'

const contextDir = () => join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'context')

beforeEach(() => {
  rmSync(contextDir(), { recursive: true, force: true })
})

describe('Simple Off / Standard / Full (+ Sensitive) Context Access', () => {
  it('supports explicit Sensitive toggle while keeping tag-based guess as default', () => {
    expect(isSensitiveItem(undefined, 'library')).toBe(false)
    expect(isSensitiveItem(undefined, 'fact')).toBe(false)
    expect(isSensitiveItem(undefined, 'metrics')).toBe(false)
    expect(isSensitiveItem(undefined, 'payroll')).toBe(true)
    expect(isSensitiveItem(undefined, 'hr')).toBe(true)
    expect(isSensitiveItem(undefined, 'legal')).toBe(true)
    expect(isSensitiveItem(undefined, 'private')).toBe(true)
    expect(isSensitiveItem(undefined, 'sensitive')).toBe(true)
    // Explicit override preserves topic tags!
    expect(isSensitiveItem(true, 'fact')).toBe(true)
    expect(isSensitiveItem(true, 'sales')).toBe(true)
    expect(isSensitiveItem(false, 'legal')).toBe(false)
  })

  it('defaults unconfigured agents to Standard (hiding Sensitive items), with Off and Full (+ Sensitive) tiers', async () => {
    createDoc({ title: 'Refund Policy', type: 'policy', tag: 'policy', text: 'Refunds within 30 days.' })
    createDoc({ title: 'Engineering Runbook', type: 'other', tag: 'engineering', text: 'Restart queue worker.' })
    createDoc({ title: 'Board Memo', type: 'other', tag: 'library', sensitive: true, text: 'Acquisition discussion.' })
    createDoc({ title: 'Executive Payroll', type: 'other', tag: 'payroll', text: 'CEO salary details.' })
    addNote({ kind: 'fact', text: 'Public store hours 9-5' }, 'person')
    addNote({ kind: 'decision', text: 'Founder compensation change', sensitive: true }, 'person')
    addNote({ kind: 'payroll', text: 'Q4 bonus pool finalized' }, 'person')

    const normalCsv = createSource({ name: 'SaaS Spend', kind: 'file', mode: 'records' })
    saveUpload(normalCsv.id, 'date,vendor,amount\n2026-12-01,Fly,1200\n')
    const sensitiveCsv = createSource({ name: 'Salaries CSV', kind: 'file', mode: 'records', sensitive: true })
    saveUpload(sensitiveCsv.id, 'name,salary\nAlice,180000\n')

    const env = { get: () => undefined, require: () => '' }
    const callTool = async (agent: string, toolName: string, input: Record<string, unknown> = {}) => {
      const scope = effectiveContextScope(agent, undefined)
      if (scope === false) return null
      const tools = createContextTools(agent, scope, { activeOnly: true })
      const tool = tools.find((t) => t.name === toolName)
      if (!tool) return undefined
      return JSON.parse(await tool.execute(input, { agentName: agent, tenant: 'default', env }))
    }

    // Default (no code scope, no override) => Standard: reads normal docs, notes & CSV, hides Sensitive items!
    const defaultDocs = (await callTool('new-agent', 'system_context_documents')) as { documents: { title: string }[] }
    expect(defaultDocs.documents.map((d) => d.title)).toEqual(['Refund Policy', 'Engineering Runbook'])
    const defaultNotes = (await callTool('new-agent', 'system_context_search')) as { notes: { text: string }[] }
    expect(defaultNotes.notes.map((n) => n.text)).toEqual(['Public store hours 9-5'])
    const defaultRecs = (await callTool('new-agent', 'system_context_records')) as { sources: { name: string }[] }
    expect(defaultRecs.sources.map((s) => s.name)).toEqual(['SaaS Spend'])

    // Off: no context tools at all
    setAgentAccessTier('new-agent', 'off')
    expect(effectiveContextScope('new-agent', undefined)).toBe(false)
    expect(await callTool('new-agent', 'system_context_documents')).toBeNull()

    // Full (+ Sensitive): reads everything including sensitive docs, notes & CSV
    setAgentAccessTier('new-agent', 'full')
    const fullDocs = (await callTool('new-agent', 'system_context_documents')) as { documents: { title: string }[] }
    expect(fullDocs.documents.map((d) => d.title)).toEqual(['Refund Policy', 'Engineering Runbook', 'Board Memo', 'Executive Payroll'])
    const fullNotes = (await callTool('new-agent', 'system_context_search')) as { notes: { text: string }[] }
    expect(fullNotes.notes).toHaveLength(3)
    const fullRecs = (await callTool('new-agent', 'system_context_records')) as { sources: { name: string }[] }
    expect(fullRecs.sources.map((s) => s.name)).toEqual(['SaaS Spend', 'Salaries CSV'])

    // Clearing override falls back to code scope (or Standard default when undefined)
    setAgentAccessTier('new-agent', null)
    expect(effectiveContextScope('new-agent', { read: ['library'] })).toEqual({ read: ['library'] })
    expect(effectiveContextScope('new-agent', undefined)).toEqual({ sensitive: false })
  })

  it('inherits sensitivity 1-to-1 on automatic task run notes (Off skipped, Standard normal, Full sensitive)', () => {
    setAgentAccessTier('isolated-bot', 'off')
    setAgentAccessTier('finance-bot', 'full')

    noteRunFinished({ agent: 'isolated-bot', name: 'public-job', ok: true, result: 'Should not appear' })
    noteRunFinished({ agent: 'ops-bot', name: 'daily-orders', ok: true, result: '42 orders shipped' })
    noteRunFinished({ agent: 'finance-bot', name: 'payroll-audit', ok: true, result: 'Payroll total $95,000' })

    const allNotes = searchNotes({ kind: 'run' }, undefined, true)
    expect(allNotes.map((n) => ({ source: n.source, sensitive: n.sensitive }))).toEqual([
      { source: 'finance-bot', sensitive: true },
      { source: 'ops-bot', sensitive: undefined },
    ])

    // Standard agents see ops-bot's run note, NEVER finance-bot's sensitive run note!
    const standardView = searchNotes({ kind: 'run' }, undefined, false)
    expect(standardView.map((n) => n.source)).toEqual(['ops-bot'])
  })

  it('applies access override live inside runAgent without changing AgentConfig', async () => {
    setAgentAccessTier('guarded-bot', 'off')
    let seenTools: string[] = []
    const modelCall: ModelCall = async (_messages, _system, tools) => {
      seenTools = (tools ?? []).map((t) => t.name)
      return { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' }
    }
    await runAgent({ name: 'guarded-bot', systemPrompt: 'test', selfScheduling: false, tools: [] }, modelCall, 'hello')
    expect(seenTools.filter((n) => n.startsWith('system_context_'))).toEqual([])
  })

  it('reports Default vs Set in code vs Set here (with baseSummary for Reset)', () => {
    setAgentAccessTier('support', 'off')
    const info = describeAgentAccess([
      { name: 'support', displayName: 'Support', context: { read: ['policy'], write: [] } },
      { name: 'chief', context: undefined },
      { name: 'auditor', context: { read: ['*'] } },
      { name: 'isolated', context: false },
    ])
    expect(info.agents).toEqual([
      expect.objectContaining({
        name: 'support',
        tier: 'off',
        source: 'override',
        overridden: true,
        baseSource: 'code',
        baseTier: 'custom',
        baseSummary: expect.stringContaining('policy'),
      }),
      expect.objectContaining({ name: 'chief', tier: 'standard', source: 'default', overridden: false, baseSource: 'default' }),
      expect.objectContaining({ name: 'auditor', tier: 'full', source: 'code', overridden: false, baseSource: 'code' }),
      expect.objectContaining({ name: 'isolated', tier: 'off', source: 'code', overridden: false, baseSource: 'code' }),
    ])
  })
})

describe('Pre-built Daily Ops agent and retired Quick Actions runner', () => {
  it('scaffolds Daily Ops with 4 preset workflows, stays editable via editAgentFile, and exposes its named context tools', () => {
    const dir = mkdtempSync(join(tmpdir(), 'loopengine-daily-ops-'))
    try {
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'my-workspace' }))
      const created = scaffoldDailyOpsAgent(dir)
      expect(created.workflows).toEqual(['morning-brief', 'cost-watch', 'daily-report', 'workflow-suggestions'])
      expect(readFileSync(created.indexPath, 'utf8')).toContain("import type { AgentConfig } from 'loopengine'")
      expect(readFileSync(created.indexPath, 'utf8')).toContain(`displayName: '${DAILY_OPS_DISPLAY_NAME}'`)

      // Refuses accidental overwrite unless explicitly requested
      expect(() => scaffoldDailyOpsAgent(dir)).toThrow(AgentExistsError)

      // All 4 skills load cleanly as real LoopEngine workflows
      const workflows = readWorkflows(created.dir)
      expect(workflows.map((w) => w.id).sort()).toEqual([...DAILY_OPS_WORKFLOWS.map((w) => w.id)].sort())
      expect(workflows.find((w) => w.id === 'morning-brief')?.title).toBe('Morning Brief')
      expect(workflows.find((w) => w.id === 'cost-watch')?.title).toBe('Cost Watch')
      expect(workflows.find((w) => w.id === 'daily-report')?.title).toBe('Daily & Weekly Report')
      expect(workflows.find((w) => w.id === 'workflow-suggestions')?.title).toBe('Workflow Suggestions')

      // Even on an empty workspace, each workflow's named system_context_* tools are offered under activeOnly: true
      const scope = effectiveContextScope(DAILY_OPS_AGENT_NAME, undefined)
      expect(scope).not.toBe(false)
      const costWatch = workflows.find((w) => w.id === 'cost-watch')!
      const costTools = createContextTools(DAILY_OPS_AGENT_NAME, scope as Exclude<typeof scope, false>, {
        activeOnly: true,
        namedText: costWatch.instructions,
      }).map((t) => t.name)
      expect(costTools).toContain('system_context_records')
      expect(costTools).toContain('system_context_plans')
      expect(costTools).toContain('system_context_documents')

      // Console AST editor (editAgentFile) can edit Daily Ops's model and displayName cleanly
      const prevCwd = process.cwd()
      process.chdir(dir)
      try {
        const edited = editAgentFile(DAILY_OPS_AGENT_NAME, {
          displayName: 'Ops Chief',
          model: { provider: 'anthropic', model: 'claude-sonnet-5-5' },
        })
        expect(edited.displayName).toBe('Ops Chief')
        expect(edited.model).toEqual({ provider: 'anthropic', model: 'claude-sonnet-5-5' })
      } finally {
        process.chdir(prevCwd)
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('registers Daily Ops with its 4 preset workflows in this repository', () => {
    expect(listAgents()).toContain(DAILY_OPS_AGENT_NAME)
    expect(getEntry(DAILY_OPS_AGENT_NAME)?.config.displayName).toBe(DAILY_OPS_DISPLAY_NAME)
    const workflows = readWorkflows(join(projectDir(), 'agents', DAILY_OPS_AGENT_NAME))
    expect(workflows.map((w) => w.id).sort()).toEqual(['cost-watch', 'daily-report', 'morning-brief', 'workflow-suggestions'])
  })

  it('retires /context/oversight endpoints while keeping /context/access and sensitive item fields working over HTTP', async () => {
    const routes = createContextRoutes({
      readJsonBody: async (req) => {
        const chunks: Buffer[] = []
        for await (const c of req) chunks.push(c as Buffer)
        return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
      },
      secretsProtected: false,
      setSecret: async () => {},
      unsetSecret: async () => {},
      agents: () => [{ name: 'daily-ops', displayName: 'Daily Ops', context: undefined }],
    })
    const apiServer = createServer(async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (!(await routes.handleContextRoute(req, res, url.pathname))) res.writeHead(404).end()
    })
    await new Promise<void>((r) => apiServer.listen(0, '127.0.0.1', r))
    const base = `http://127.0.0.1:${(apiServer.address() as AddressInfo).port}`

    try {
      const putTier = await fetch(`${base}/context/access/daily-ops`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tier: 'full' }),
      })
      expect(putTier.status).toBe(200)
      const tierPayload = (await putTier.json()) as { tier: string; agents: { name: string; tier: string; source: string }[] }
      expect(tierPayload.tier).toBe('full')
      expect(tierPayload.agents[0]).toMatchObject({ tier: 'full', source: 'override' })

      const resetTier = await fetch(`${base}/context/access/daily-ops`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tier: null }),
      })
      const resetPayload = (await resetTier.json()) as { tier: null; agents: { name: string; tier: string; source: string }[] }
      expect(resetPayload.tier).toBeNull()
      expect(resetPayload.agents[0]).toMatchObject({ tier: 'standard', source: 'default' })

      const noteRes = await fetch(`${base}/context/notes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'fact', text: 'Private note', sensitive: true }),
      })
      expect(noteRes.status).toBe(201)
      const createdNote = (await noteRes.json()) as { note: { id: string; kind: string; sensitive?: boolean } }
      expect(createdNote.note).toMatchObject({ kind: 'fact', sensitive: true })

      const unknownAgent = await fetch(`${base}/context/access/ghost`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tier: 'standard' }),
      })
      expect(unknownAgent.status).toBe(404)

      // Hardcoded Quick Actions runner endpoints are retired
      expect((await fetch(`${base}/context/oversight`)).status).toBe(404)
      expect((await fetch(`${base}/context/oversight/daily-report`, { method: 'POST' })).status).toBe(404)
    } finally {
      await new Promise<void>((r) => apiServer.close(() => r()))
    }
  })

  it('removes Quick Actions runner UI from Context page while keeping Sensitive toggles, Agent Access, and valid scripts', () => {
    for (const s of [...contextPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)) {
      expect(() => new Function(s)).not.toThrow()
    }
    for (const removed of ['Quick Actions', 'Daily Oversight', 'id="cxOversight"', 'data-os-run', '/context/oversight', 'data-os-save', 'id="cxCheck"', 'cx-sec-checks']) {
      expect(contextPageHtml).not.toContain(removed)
    }
    for (const snippet of [
      'id="cx-sec-access"',
      'id="cxTSens"',
      'id="cxSSens"',
      'id="cxDSens"',
      'data-agent-tier',
      'Set in code',
      'Set here',
      'Reset to code',
      'Full (+ Sensitive)',
      '/context/access',
      '/workflows/daily-ops/cost-watch',
      "access: 'overview'",
      'approvals + needs + accessSectionHtml()',
    ]) {
      expect(contextPageHtml).toContain(snippet)
    }
    expect(contextPageHtml).not.toContain('plansSectionHtml() + accessSectionHtml()')

    for (const s of [...agentsConfigPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)) {
      expect(() => new Function(s)).not.toThrow()
    }
    for (const snippet of [
      'id="agentContextAccessCard"',
      '/context/access',
      'data-ctx-tier',
      'data-ctx-tier-reset',
      'Set in code',
      'Set here',
      'Reset to code',
      'Full (+ Sensitive)',
    ]) {
      expect(agentsConfigPageHtml).toContain(snippet)
    }

    for (const s of [...agentsListPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)) {
      expect(() => new Function(s)).not.toThrow()
    }
    for (const snippet of [
      'id="hireBuiltIn"',
      '<h3>Built-in<span class="ph-count">1 agent</span></h3>',
      'Daily Ops',
      'Already installed as ',
      "preset: 'daily-ops'",
    ]) {
      expect(agentsListPageHtml).toContain(snippet)
    }
  })
})
