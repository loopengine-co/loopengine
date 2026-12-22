import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runAgent, type ModelCall, type ModelResponse, type ToolSchema } from '#core/run-agent.js'
import type { AgentConfig, ToolDefinition } from '#core/agent-config.js'
import { namesTool, readAgentJob, setAgentJobFields, setAgentTools, agentToolNames, type AgentJob } from '#core/agent-jobs.js'
import { agentSnapshotContent, agentSnapshotFromContent } from '#core/audit-store.js'
import { agentDraftChanges, agentDraftEditInput, withAgentDraft } from '#web/agent-drafts.js'

describe("the tools a workflow's runs are offered", () => {
  let dir = ''
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }))
  const make = () => {
    dir = mkdtempSync(join(tmpdir(), 'le-wf-tools-'))
    mkdirSync(join(dir, 'skills', 'refunds'), { recursive: true })
    writeFileSync(join(dir, 'skills', 'refunds', 'SKILL.md'), '---\nname: refunds\ndescription: refunds\nworkflow: true\ntitle: Refunds\n---\n\nLook up the order with lookup_order, then decide.\n')
  }

  it('are its list and the tools its instructions name; every tool without a list', () => {
    make()
    const agentTools = ['lookup_order', 'issue_refund', 'send_email', 'firecrawl_search']
    expect(readAgentJob(dir, 'refunds')!.allowedTools).toBeUndefined()
    expect(agentToolNames(readAgentJob(dir, 'refunds')!, agentTools)).toBeUndefined()
    setAgentTools(dir, 'refunds', ['issue_refund', 'not_a_tool'])
    expect(agentToolNames(readAgentJob(dir, 'refunds')!, agentTools)).toEqual(['lookup_order', 'issue_refund'])
    // An empty list is kept: only what its instructions name.
    setAgentTools(dir, 'refunds', [])
    expect(readAgentJob(dir, 'refunds')!.allowedTools).toEqual([])
    expect(agentToolNames(readAgentJob(dir, 'refunds')!, agentTools)).toEqual(['lookup_order'])
    // Saving its instructions keeps the list; null removes it.
    setAgentTools(dir, 'refunds', ['send_email'])
    setAgentJobFields(dir, 'refunds', { title: 'Refunds', instructions: 'Refund it with issue_refund.' })
    expect(agentToolNames(readAgentJob(dir, 'refunds')!, agentTools)).toEqual(['issue_refund', 'send_email'])
    setAgentTools(dir, 'refunds', null)
    expect(readFileSync(join(dir, 'skills', 'refunds', 'SKILL.md'), 'utf8')).not.toContain('allowed_tools')
  })
})

describe('a tool its instructions name', () => {
  it('is a compound name as a whole word, or a plain word only in backticks', () => {
    const text = 'Search the order with lookup_order and send an email; use `fetch` for the page.'
    expect(namesTool(text, 'lookup_order')).toBe(true)
    expect(namesTool(text, 'lookup')).toBe(false)
    expect(namesTool(text, 'order')).toBe(false)
    // Plain English words aren't tool names unless in backticks.
    expect(namesTool(text, 'search')).toBe(false)
    expect(namesTool(text, 'email')).toBe(false)
    expect(namesTool(text, 'fetch')).toBe(true)
    expect(namesTool('Use x.search, then get-order.', 'x.search')).toBe(true)
    expect(namesTool('Use x.search, then get-order.', 'get-order')).toBe(true)
    expect(namesTool('Use firecrawl_search_v2.', 'firecrawl_search')).toBe(false)
    // So a workflow saying "search" isn't forced to keep a tool called search.
    expect(agentToolNames({ allowedTools: [], instructions: text }, ['search', 'email', 'fetch', 'lookup_order'])).toEqual(['fetch', 'lookup_order'])
  })
})

describe('a run offered only some tools', () => {
  const tool = (name: string, run = vi.fn(async () => 'ran')): ToolDefinition => ({ name, description: name, input_schema: { type: 'object', properties: {} }, execute: run })
  const config = (tools: ToolDefinition[]): AgentConfig => ({ name: 'test-agent', systemPrompt: 'x', rules: [{ scopePattern: 'default/production/test-agent', tool: '*', decision: 'allow' }], defaultDecision: 'allow', tools, selfScheduling: false })

  it("sends only those tools' definitions, keeps the built-in ones, and refuses a call to another", async () => {
    const other = vi.fn(async () => 'ran')
    const seen: string[][] = []
    const replies: ModelResponse[] = [
      { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'firecrawl_search', input: {} }] },
      { stop_reason: 'end_turn', content: [{ type: 'text', text: 'done' }] },
    ]
    const modelCall: ModelCall = async (_m, _s, tools: ToolSchema[]) => { seen.push(tools.map((t) => t.name)); return replies.shift()! }
    const out = await runAgent(config([tool('lookup_order'), tool('firecrawl_search', other)]), modelCall, 'Go.', [], { onlyTools: ['lookup_order'] })
    expect(seen[0]).toContain('lookup_order')
    expect(seen[0]).toContain('system_ask_user')
    expect(seen[0]).not.toContain('firecrawl_search')
    expect(other).not.toHaveBeenCalled()
    const result = out.history.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).find((b) => b.type === 'tool_result')!
    expect(result).toMatchObject({ tool_use_id: 't1', is_error: true })
    expect(String(result.content)).toContain('lookup_order')
    expect(out.text).toBe('done')
  })
})

describe("a workflow's tool list in its versions and drafts", () => {
  const snap = { agent: 'cs', workflowId: 'refunds', title: 'Refunds', description: '', parameters: {}, tools: [{ name: 'lookup_order', permission: 'allow' }], instructions: 'Refund it.' }

  it('is kept in a version, and a workflow without one reads as before', () => {
    expect(agentSnapshotContent(snap)).not.toContain('Tool list')
    expect(agentSnapshotFromContent(agentSnapshotContent(snap)).allowedTools).toBeUndefined()
    expect(agentSnapshotFromContent(agentSnapshotContent({ ...snap, allowedTools: ['issue_refund', 'lookup_order'] })).allowedTools).toEqual(['issue_refund', 'lookup_order'])
    expect(agentSnapshotFromContent(agentSnapshotContent({ ...snap, allowedTools: [] })).allowedTools).toEqual([])
  })

  it('is saved with the fields, carried by a draft, and shown among what publishing changes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'le-wf-tools-'))
    try {
      mkdirSync(join(dir, 'skills', 'refunds'), { recursive: true })
      writeFileSync(join(dir, 'skills', 'refunds', 'SKILL.md'), '---\nname: refunds\ndescription: refunds\nworkflow: true\ntitle: Refunds\nallowed_tools:\n  - lookup_order\n---\n\nRefund it.\n')
      const w = readAgentJob(dir, 'refunds')!
      setAgentJobFields(dir, 'refunds', { title: 'Refunds', instructions: 'Refund it.', allowedTools: ['lookup_order', 'issue_refund'] })
      expect(readAgentJob(dir, 'refunds')!.allowedTools).toEqual(['lookup_order', 'issue_refund'])
      setAgentJobFields(dir, 'refunds', { title: 'Refunds', instructions: 'Refund it.', allowedTools: null })
      expect(readAgentJob(dir, 'refunds')!.allowedTools).toBeUndefined()
      // A draft's tools, kept by an edit that doesn't give them.
      const draft = { fields: { instructions: 'Refund it.', allowedTools: ['issue_refund'] }, savedAt: 'x' }
      expect(withAgentDraft(w, draft.fields).allowedTools).toEqual(['issue_refund'])
      expect(agentDraftEditInput(w, draft as never, { instructions: 'Refund it now.' }).allowedTools).toEqual(['issue_refund'])
      const state = (x: AgentJob) => ({ workflow: x, delivery: undefined, triggers: [] })
      expect(agentDraftChanges(state(w), state(withAgentDraft(w, draft.fields))).map((c) => c.field)).toEqual(['tools'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
