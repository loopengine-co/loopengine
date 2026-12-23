import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { describeAgentAccess, effectiveContextScope, isSensitiveItem, setAgentAccessTier } from '#core/context/access.js'
import { createDoc } from '#core/context/library.js'
import { writeSpaceProfile } from '#core/context/profile.js'
import { writeScopeRules } from '#core/context/space-scope.js'
import { createContextTools } from '#core/system-tools/context.js'
import { runAgent, type ModelCall } from '#core/run-agent.js'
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
    expect(isSensitiveItem(undefined, 'documents')).toBe(false)
    expect(isSensitiveItem(undefined, 'payroll')).toBe(true)
    expect(isSensitiveItem(undefined, 'hr')).toBe(true)
    expect(isSensitiveItem(undefined, 'legal')).toBe(true)
    expect(isSensitiveItem(undefined, 'private')).toBe(true)
    expect(isSensitiveItem(undefined, 'sensitive')).toBe(true)
    expect(isSensitiveItem(true, 'documents')).toBe(true)
    expect(isSensitiveItem(false, 'legal')).toBe(false)
  })

  it('defaults unconfigured agents to Standard (hiding Sensitive docs), with Off and Full (+ Sensitive) tiers', async () => {
    createDoc({ title: 'Refund Policy', type: 'policy', tag: 'policy', text: 'Refunds within 30 days.' })
    createDoc({ title: 'Engineering Runbook', type: 'other', tag: 'engineering', text: 'Restart queue worker.' })
    createDoc({ title: 'Board Memo', type: 'other', tag: 'documents', sensitive: true, text: 'Acquisition discussion.' })
    createDoc({ title: 'Executive Payroll', type: 'other', tag: 'payroll', text: 'CEO salary details.' })

    const env = { get: () => undefined, require: () => '' }
    const callDocs = async (agent: string) => {
      const scope = effectiveContextScope(agent, undefined)
      if (scope === false) return null
      const tools = createContextTools(agent, scope, { activeOnly: true })
      const tool = tools.find((t) => t.name === 'system_context_documents')
      if (!tool) return undefined
      return JSON.parse(await tool.execute({}, { agentName: agent, tenant: 'default', env })) as { documents: { title: string }[] }
    }

    // Default (Standard): hides Sensitive docs
    const defaultDocs = await callDocs('new-agent')
    expect(defaultDocs?.documents.map((d) => d.title)).toEqual(['Refund Policy', 'Engineering Runbook'])

    // Off: no context tools at all
    setAgentAccessTier('new-agent', 'off')
    expect(effectiveContextScope('new-agent', undefined)).toBe(false)
    expect(await callDocs('new-agent')).toBeNull()

    // Full (+ Sensitive): reads all documents including sensitive ones
    setAgentAccessTier('new-agent', 'full')
    const fullDocs = await callDocs('new-agent')
    expect(fullDocs?.documents.map((d) => d.title)).toEqual(['Refund Policy', 'Engineering Runbook', 'Board Memo', 'Executive Payroll'])

    // Clearing override falls back to code scope (or Standard default when undefined)
    setAgentAccessTier('new-agent', null)
    expect(effectiveContextScope('new-agent', { read: ['library'] })).toEqual({ read: ['library'] })
    expect(effectiveContextScope('new-agent', undefined)).toEqual({ sensitive: false })
  })

  it('applies Off access override live inside runAgent, suppressing both Space prompt injection and documents tool', async () => {
    writeSpaceProfile('default', { about: 'Secret space summary.' })
    writeScopeRules('default', ['Secret space rule'])
    createDoc({ title: 'Guide', type: 'other', text: 'Hello guide.' })
    setAgentAccessTier('guarded-bot', 'off')
    let seenTools: string[] = []
    let seenSystem = ''
    const modelCall: ModelCall = async (_messages, system, tools) => {
      seenSystem = system
      seenTools = (tools ?? []).map((t) => t.name)
      return { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' }
    }
    await runAgent({ name: 'guarded-bot', systemPrompt: 'test', selfScheduling: false, tools: [] }, modelCall, 'hello')
    expect(seenTools.filter((n) => n.startsWith('system_context_'))).toEqual([])
    expect(seenSystem).not.toContain('Secret space summary.')
    expect(seenSystem).not.toContain('Secret space rule')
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

describe('Context access and documents HTTP routes', () => {
  it('serves /context/access and /context/library with sensitive flag while retiring legacy endpoints', async () => {
    const routes = createContextRoutes({
      readJsonBody: async (req) => {
        const chunks: Buffer[] = []
        for await (const c of req) chunks.push(c as Buffer)
        return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
      },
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

      const docRes = await fetch(`${base}/context/library`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'Board Memo', text: 'Private strategy notes.', sensitive: true }),
      })
      expect(docRes.status).toBe(201)
      const createdDoc = (await docRes.json()) as { document: { id: string; title: string; sensitive?: boolean } }
      expect(createdDoc.document).toMatchObject({ title: 'Board Memo', sensitive: true })

      const unknownAgent = await fetch(`${base}/context/access/ghost`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tier: 'standard' }),
      })
      expect(unknownAgent.status).toBe(404)

      // Retired legacy endpoints return 404
      expect((await fetch(`${base}/context/notes`)).status).toBe(404)
      expect((await fetch(`${base}/context/sources`)).status).toBe(404)
      expect((await fetch(`${base}/context/oversight`)).status).toBe(404)
    } finally {
      await new Promise<void>((r) => apiServer.close(() => r()))
    }
  })

  it("keeps Context page scripts valid and keeps Agent Access on each agent's Guardrails tab", () => {
    for (const s of [...contextPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)) {
      expect(() => new Function(s)).not.toThrow()
    }
    for (const removed of ['Quick Actions', 'Daily Oversight', 'id="cxOversight"', 'data-os-run', '/context/oversight', 'data-os-save', 'id="cxCheck"', 'cx-sec-checks']) {
      expect(contextPageHtml).not.toContain(removed)
    }
    expect(contextPageHtml).not.toContain('id="cx-sec-access"')
    expect(contextPageHtml).toContain('id="cx-sec-docs"')
    expect(contextPageHtml).toContain('href="/interview"')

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
    expect(agentsConfigPageHtml).not.toContain('/context?view=access')

    for (const s of [...agentsListPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)) {
      expect(() => new Function(s)).not.toThrow()
    }
    expect(agentsListPageHtml).not.toContain('id="hireBuiltIn"')
    expect(agentsListPageHtml).not.toContain("preset: 'daily-ops'")
  })
})
