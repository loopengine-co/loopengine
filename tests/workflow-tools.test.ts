import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runAgent, type ModelCall, type ModelResponse, type ToolSchema } from '#core/run-agent.js'
import type { AgentConfig, ToolDefinition } from '#core/agent-config.js'
import { readWorkflow, setWorkflowFields, setWorkflowTools, toolsItUses, workflowToolNames } from '#core/workflows.js'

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
    expect(readWorkflow(dir, 'refunds')!.allowedTools).toBeUndefined()
    expect(workflowToolNames(readWorkflow(dir, 'refunds')!, agentTools)).toBeUndefined()
    setWorkflowTools(dir, 'refunds', ['issue_refund', 'not_a_tool'])
    expect(workflowToolNames(readWorkflow(dir, 'refunds')!, agentTools)).toEqual(['lookup_order', 'issue_refund'])
    // An empty list is kept: only what its instructions name.
    setWorkflowTools(dir, 'refunds', [])
    expect(readWorkflow(dir, 'refunds')!.allowedTools).toEqual([])
    expect(workflowToolNames(readWorkflow(dir, 'refunds')!, agentTools)).toEqual(['lookup_order'])
    // Saving its instructions keeps the list; null removes it.
    setWorkflowTools(dir, 'refunds', ['send_email'])
    setWorkflowFields(dir, 'refunds', { title: 'Refunds', instructions: 'Refund it with issue_refund.' })
    expect(workflowToolNames(readWorkflow(dir, 'refunds')!, agentTools)).toEqual(['issue_refund', 'send_email'])
    setWorkflowTools(dir, 'refunds', null)
    expect(readFileSync(join(dir, 'skills', 'refunds', 'SKILL.md'), 'utf8')).not.toContain('allowed_tools')
  })
})

describe('a workflow with no list, when its agent gets more tools', () => {
  it('keeps the tools its recent runs called, or every tool it had when it has no runs', () => {
    const before = ['lookup_order', 'issue_refund', 'send_email']
    expect(toolsItUses(before, ['issue_refund', 'firecrawl_search', 'issue_refund'])).toEqual(['issue_refund'])
    expect(toolsItUses(before, [])).toEqual([])
    expect(toolsItUses(before, undefined)).toEqual(before)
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
