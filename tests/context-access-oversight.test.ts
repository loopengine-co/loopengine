import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { describeAgentAccess, effectiveContextScope, isSensitiveItem, setAgentAccessTier } from '#core/context/access.js'
import { describeOversight, runOversight } from '#core/context/oversight.js'
import { createDoc } from '#core/context/library.js'
import { addNote, searchNotes } from '#core/context/notes.js'
import { noteRunFinished } from '#core/context/run-notes.js'
import { createSource } from '#core/context/sources.js'
import { saveUpload } from '#core/context/records.js'
import { createPlan } from '#core/context/plans.js'
import { createContextTools } from '#core/system-tools/context.js'
import { runAgent, type ModelCall } from '#core/run-agent.js'
import { contextPageHtml } from '#web/context-page.js'
import { agentsConfigPageHtml } from '#web/agents-config-page.js'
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

describe('Quick Actions cards and on-demand runs', () => {
  it('summarizes live status, links matching workflows, and runs Cost Watch over renewals and records', async () => {
    const src = createSource({ name: 'Bank CSV', kind: 'file', mode: 'records' })
    saveUpload(
      src.id,
      [
        'date,vendor,amount',
        '2026-12-10,Figma,45',
        '2026-12-11,Figma,45',
        '2026-12-12,Vercel,20',
      ].join('\n'),
    )
    const doc = createDoc({ title: 'Office Lease', type: 'contract', text: 'Renews automatically unless 60 days notice.' })
    createPlan({ type: 'deadline', name: 'Office Lease renewal', due: '2026-12-20', amount: 2400, unit: '$', docId: doc.id })

    const view = describeOversight({
      canGenerate: false,
      workflows: [{ id: 'morning-brief', title: 'Morning Brief', agent: 'chief', live: true }],
      now: new Date('2026-12-15T09:00:00Z'),
    })
    expect(view.cards.map((c) => c.id)).toEqual(['morning-brief', 'cost-watch', 'daily-report', 'workflow-suggestions'])
    expect(view.cards[0]).toMatchObject({ status: 'active', statusLabel: 'Scheduled', scheduleLabel: 'Open workflow' })
    expect(view.cards[1]).toMatchObject({ id: 'cost-watch', status: 'ready', canRun: true })

    // Without a model, Cost Watch still lists contract renewals deterministically.
    const renewalsOnly = await runOversight('cost-watch', undefined, new Date('2026-12-15T09:00:00Z'))
    expect(renewalsOnly.markdown).toContain('Office Lease renewal')

    // With a model, Cost Watch scans live Records rows alongside renewals.
    const seenPayloads: string[] = []
    const costModel: ModelCall = async (msgs) => {
      seenPayloads.push(String(msgs[0]?.content ?? ''))
      return { content: [{ type: 'text', text: '**Potential leaks**\n- Duplicate Figma $45 charge\n- Office Lease renewal ($2,400)' }], stopReason: 'end_turn' }
    }
    const cost = await runOversight('cost-watch', costModel, new Date('2026-12-15T09:00:00Z'))
    expect(seenPayloads[0]).toContain('Figma')
    expect(cost.markdown).toContain('Duplicate Figma $45')
  })

  it('generates Morning Brief and structured 1-click Workflow Suggestions using the workspace model', async () => {
    addNote({ kind: 'fact', text: 'Refunds over $200 need Maria approval.' }, 'person')

    const briefModel: ModelCall = async () => ({
      content: [{ type: 'text', text: '**Top priorities today**\n- Follow up on refund approvals.' }],
      stopReason: 'end_turn',
    })
    const brief = await runOversight('morning-brief', briefModel)
    expect(brief.markdown).toContain('Top priorities today')

    const suggestModel: ModelCall = async () => ({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            summary: 'Three quick automations from your workspace context.',
            suggestions: [
              { title: 'Refund Approval Triage', why: 'Automates Maria approval checks over $200.', prompt: 'Every 15 minutes, check refund requests over $200 and route to Maria for approval.' },
            ],
          }),
        },
      ],
      stopReason: 'end_turn',
    })
    const sug = await runOversight('workflow-suggestions', suggestModel)
    expect(sug.suggestions).toHaveLength(1)
    expect(sug.suggestions![0]).toMatchObject({
      title: 'Refund Approval Triage',
      href: expect.stringContaining('/workflows?new=1&description='),
    })
  })

  it('marks a report Sensitive when it drew on anything Sensitive, so saving it keeps it from Standard agents', async () => {
    const model: ModelCall = async () => ({ content: [{ type: 'text', text: 'Brief.' }], stopReason: 'end_turn' })
    addNote({ kind: 'fact', text: 'Office opens at 9.' }, 'person')
    expect((await runOversight('morning-brief', model)).sensitive).toBeUndefined()
    expect((await runOversight('cost-watch', undefined, new Date('2026-12-15T09:00:00Z'))).sensitive).toBeUndefined()

    // A Sensitive plan with a contract behind it: in the brief, the report and Cost Watch's renewals.
    const doc = createDoc({ title: 'Payroll provider', type: 'contract', text: 'Renews 2027-01-31.', sensitive: true })
    createPlan({ type: 'deadline', name: 'Payroll provider renews', due: '2027-01-31', docId: doc.id, sensitive: true })
    for (const kind of ['morning-brief', 'daily-report', 'workflow-suggestions'] as const) {
      expect((await runOversight(kind, model)).sensitive).toBe(true)
    }
    expect((await runOversight('cost-watch', undefined, new Date('2026-12-15T09:00:00Z'))).sensitive).toBe(true)
  })

  it('renders Quick Actions without Save as Note or Checks UI', () => {
    expect(contextPageHtml).toContain('Quick Actions')
    expect(contextPageHtml).not.toContain('Daily Oversight')
    expect(contextPageHtml).not.toContain('data-os-save')
    expect(contextPageHtml).not.toContain('id="cxCheck"')
    expect(contextPageHtml).not.toContain('cx-sec-checks')
  })

  it('exposes /context/access, /context/oversight, and sensitive item fields over HTTP', async () => {
    const mockModel: ModelCall = async () => ({ content: [{ type: 'text', text: 'Daily report ready.' }], stopReason: 'end_turn' })
    const routes = createContextRoutes({
      readJsonBody: async (req) => {
        const chunks: Buffer[] = []
        for await (const c of req) chunks.push(c as Buffer)
        return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
      },
      secretsProtected: false,
      setSecret: async () => {},
      unsetSecret: async () => {},
      agents: () => [{ name: 'support', displayName: 'Support', context: undefined }],
      oversightModel: () => mockModel,
    })
    const apiServer = createServer(async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (!(await routes.handleContextRoute(req, res, url.pathname))) res.writeHead(404).end()
    })
    await new Promise<void>((r) => apiServer.listen(0, '127.0.0.1', r))
    const base = `http://127.0.0.1:${(apiServer.address() as AddressInfo).port}`

    try {
      const putTier = await fetch(`${base}/context/access/support`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tier: 'full' }),
      })
      expect(putTier.status).toBe(200)
      const tierPayload = (await putTier.json()) as { tier: string; agents: { name: string; tier: string; source: string }[] }
      expect(tierPayload.tier).toBe('full')
      expect(tierPayload.agents[0]).toMatchObject({ tier: 'full', source: 'override' })

      const resetTier = await fetch(`${base}/context/access/support`, {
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

      const osGet = (await (await fetch(`${base}/context/oversight`)).json()) as { cards: { id: string }[]; canGenerate: boolean }
      expect(osGet.canGenerate).toBe(true)
      expect(osGet.cards).toHaveLength(4)

      const osRun = (await (await fetch(`${base}/context/oversight/daily-report`, { method: 'POST' })).json()) as { markdown: string }
      expect(osRun.markdown).toBe('Daily report ready.')
    } finally {
      await new Promise<void>((r) => apiServer.close(() => r()))
    }
  })

  it('wires Sensitive toggles, item chips, and Agent Access origin labels into both pages and scripts parse', () => {
    for (const s of [...contextPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)) {
      expect(() => new Function(s)).not.toThrow()
    }
    for (const snippet of [
      'id="cxOversight"',
      'id="cx-sec-access"',
      'id="cxTSens"',
      'id="cxSSens"',
      'id="cxDSens"',
      'data-agent-tier',
      'Set in code',
      'Set here',
      'Reset to code',
      'Full (+ Sensitive)',
      'data-os-run',
      '/context/access',
      '/context/oversight',
      "access: 'overview'",
      'oversightHtml() + needs + accessSectionHtml()',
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
  })
})
