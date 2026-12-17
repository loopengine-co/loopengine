import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { describeAgentAccess, effectiveContextScope, setAgentAccessTier, tagVisibility } from '#core/context/access.js'
import { describeOversight, runOversight } from '#core/context/oversight.js'
import { createDoc } from '#core/context/library.js'
import { addNote } from '#core/context/notes.js'
import { createSource } from '#core/context/sources.js'
import { saveUpload } from '#core/context/records.js'
import { createCheck } from '#core/context/checks.js'
import { createPlan } from '#core/context/plans.js'
import { createContextTools } from '#core/system-tools/context.js'
import { runAgent, type ModelCall } from '#core/run-agent.js'
import { contextPageHtml } from '#web/context-page.js'
import { createContextRoutes } from '#web/http/context-routes.js'

const contextDir = () => join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'context')

beforeEach(() => {
  rmSync(contextDir(), { recursive: true, force: true })
})

describe('3-tier Agent Access control', () => {
  it('classifies item tags into shared, internal and sensitive tiers', () => {
    expect(tagVisibility('library')).toBe('shared')
    expect(tagVisibility('policy')).toBe('shared')
    expect(tagVisibility('fact')).toBe('shared')
    expect(tagVisibility('metrics')).toBe('internal')
    expect(tagVisibility('records')).toBe('internal')
    expect(tagVisibility('sales')).toBe('internal')
    expect(tagVisibility('sensitive')).toBe('sensitive')
    expect(tagVisibility('hr')).toBe('sensitive')
    expect(tagVisibility('payroll')).toBe('sensitive')
    expect(tagVisibility('legal')).toBe('sensitive')
  })

  it('enforces Off, Shared, Internal and Sensitive tiers across Library, Notes and Records', async () => {
    createDoc({ title: 'Refund Policy', type: 'policy', tag: 'library', text: '30-day refunds.' })
    createDoc({ title: 'Engineering Runbook', type: 'other', tag: 'engineering', text: 'Deploy steps.' })
    createDoc({ title: 'Executive Payroll', type: 'other', tag: 'payroll', text: 'Salaries confidential.' })
    createDoc({ title: 'Board Terms', type: 'contract', tag: 'sensitive', text: 'Sensitive terms.' })
    addNote({ kind: 'fact', text: 'Public store hours 9-5' }, 'person')
    addNote({ kind: 'payroll', text: 'Q4 bonus pool finalized' }, 'person')

    const csvSrc = createSource({ name: 'Bank', kind: 'file', mode: 'records' })
    saveUpload(csvSrc.id, 'date,vendor,amount\n2026-12-01,Fly,1200\n')

    const callLib = async (agent: string) => {
      const scope = effectiveContextScope(agent, undefined)
      if (scope === false) return null
      const tools = createContextTools(agent, scope, { activeOnly: true })
      const lib = tools.find((t) => t.name === 'system_library')
      if (!lib) return []
      const res = JSON.parse(await lib.execute({}, { agentName: agent, tenant: 'default', env: { get: () => undefined, require: () => '' } })) as { documents: { title: string }[] }
      return res.documents.map((d) => d.title)
    }

    // Off: no context tools at all
    setAgentAccessTier('bot-a', 'off')
    expect(effectiveContextScope('bot-a', undefined)).toBe(false)
    expect(await callLib('bot-a')).toBeNull()

    // Shared: only public policy doc, no records tool, no sensitive/internal docs
    setAgentAccessTier('bot-a', 'shared')
    expect(await callLib('bot-a')).toEqual(['Refund Policy'])
    const sharedTools = createContextTools('bot-a', effectiveContextScope('bot-a', undefined) as never, { activeOnly: true }).map((t) => t.name)
    expect(sharedTools).not.toContain('system_records')

    // Internal: shared + custom non-sensitive (engineering) + live records, STILL blocks payroll & sensitive
    setAgentAccessTier('bot-a', 'internal')
    expect(await callLib('bot-a')).toEqual(['Refund Policy', 'Engineering Runbook'])
    const internalTools = createContextTools('bot-a', effectiveContextScope('bot-a', undefined) as never, { activeOnly: true }).map((t) => t.name)
    expect(internalTools).toContain('system_records')

    // Sensitive: full access
    setAgentAccessTier('bot-a', 'sensitive')
    expect(await callLib('bot-a')).toEqual(['Refund Policy', 'Engineering Runbook', 'Executive Payroll', 'Board Terms'])

    // Clearing override falls back to code scope
    setAgentAccessTier('bot-a', null)
    expect(effectiveContextScope('bot-a', { read: ['library'] })).toEqual({ read: ['library'] })
  })

  it('applies access tier override live inside runAgent without changing AgentConfig', async () => {
    setAgentAccessTier('guarded-bot', 'off')
    let seenTools: string[] = []
    const modelCall: ModelCall = async (_messages, _system, tools) => {
      seenTools = (tools ?? []).map((t) => t.name)
      return { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' }
    }
    await runAgent({ name: 'guarded-bot', systemPrompt: 'test', selfScheduling: false, tools: [] }, modelCall, 'hello')
    expect(seenTools.filter((n) => n.startsWith('system_context') || n.startsWith('system_library') || n.startsWith('system_records'))).toEqual([])
  })

  it('describes inferred and overridden tiers cleanly', () => {
    setAgentAccessTier('support', 'shared')
    const info = describeAgentAccess([
      { name: 'support', displayName: 'Support', context: undefined },
      { name: 'chief', context: undefined },
      { name: 'isolated', context: false },
    ])
    expect(info.agents).toEqual([
      expect.objectContaining({ name: 'support', tier: 'shared', overridden: true }),
      expect.objectContaining({ name: 'chief', tier: 'sensitive', overridden: false }),
      expect.objectContaining({ name: 'isolated', tier: 'off', overridden: false }),
    ])
  })
})

describe('Daily Oversight cards and on-demand runs', () => {
  it('summarizes live status, links matching workflows, and runs deterministic Cost Watch with 0 model calls', async () => {
    const now = new Date('2026-12-16T09:00:00Z')
    const bank = createSource({ name: 'Bank', kind: 'file', mode: 'records' }, now)
    saveUpload(bank.id, 'date,vendor,amount\n2026-12-01,Fly,1200\n2026-12-02,Fly,1200\n')
    createCheck({ name: 'Duplicate payments', type: 'duplicates', sourceId: bank.id, keyFields: ['vendor', 'amount'], amountField: 'amount', dateField: 'date', unit: '$' }, now)
    const lease = createDoc({ title: 'Office Lease', type: 'contract', text: 'Auto-renews Jan 1.' })
    createPlan({ type: 'deadline', name: 'Office Lease notice date', due: '2026-12-20', amount: 24000, unit: '$', docId: lease.id }, now)

    const summary = describeOversight({
      canGenerate: true,
      now,
      workflows: [{ id: 'morning-brief', title: 'Morning Brief', agent: 'chief', live: true }],
    })
    expect(summary.cards.map((c) => c.id)).toEqual(['morning-brief', 'cost-watch', 'daily-report', 'workflow-suggestions'])
    expect(summary.cards[0]).toMatchObject({ id: 'morning-brief', status: 'active', scheduleLabel: 'Open task' })
    expect(summary.cards[1]).toMatchObject({ id: 'cost-watch', needsModel: false, canRun: true })

    // Deterministic Cost Watch (no modelCall passed!)
    const cost = await runOversight('cost-watch', undefined, now)
    expect(cost.markdown).toContain('Duplicate payments')
    expect(cost.markdown).toContain('$1,200')
    expect(cost.markdown).toContain('Office Lease notice date')
  })

  it('generates Morning Brief and structured 1-click Workflow Suggestions using the workspace model', async () => {
    addNote({ kind: 'fact', text: 'Refunds over $200 need Maria approval' }, 'person')
    await expect(runOversight('morning-brief', undefined)).rejects.toThrow(/Models/)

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
      href: expect.stringContaining('/tasks?new=1&description='),
    })
  })

  it('exposes /context/access and /context/oversight HTTP routes', async () => {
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
        body: JSON.stringify({ tier: 'internal' }),
      })
      expect(putTier.status).toBe(200)
      const tierPayload = await putTier.json() as { tier: string; agents: { name: string; tier: string }[] }
      expect(tierPayload.tier).toBe('internal')
      expect(tierPayload.agents[0]?.tier).toBe('internal')

      const unknownAgent = await fetch(`${base}/context/access/ghost`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tier: 'shared' }),
      })
      expect(unknownAgent.status).toBe(404)

      const osGet = await (await fetch(`${base}/context/oversight`)).json() as { cards: { id: string }[]; canGenerate: boolean }
      expect(osGet.canGenerate).toBe(true)
      expect(osGet.cards).toHaveLength(4)

      const osRun = await (await fetch(`${base}/context/oversight/daily-report`, { method: 'POST' })).json() as { markdown: string }
      expect(osRun.markdown).toBe('Daily report ready.')
    } finally {
      await new Promise<void>((r) => apiServer.close(() => r()))
    }
  })

  it('wires Agent Access and Daily Oversight into the Context page and its scripts parse', () => {
    for (const s of [...contextPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)) {
      expect(() => new Function(s)).not.toThrow()
    }
    for (const snippet of [
      'id="cxOversight"',
      'id="cx-sec-access"',
      'id="cxSVis"',
      'id="cxDVis"',
      'data-agent-tier',
      'data-os-run',
      'data-os-save',
      '/context/access',
      '/context/oversight',
    ]) {
      expect(contextPageHtml).toContain(snippet)
    }
  })
})
