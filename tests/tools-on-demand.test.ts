import { describe, expect, it, vi } from 'vitest'
import { runAgent, type Message, type ModelCall, type ModelResponse } from '#core/run-agent.js'
import type { AgentConfig, ToolDefinition, ToolSchema } from '#core/agent-config.js'
import { OnDemandTools, USE_TOOLS } from '#core/tools-on-demand.js'

const tool = (name: string, description = `Does ${name}.`, run = vi.fn(async () => `${name} ran`)): ToolDefinition => ({ name, description, input_schema: { type: 'object', properties: {} }, execute: run })
const many = (n: number) => Array.from({ length: n }, (_, i) => tool(`shop_tool_${i}`))
const config = (tools: ToolDefinition[], over: Partial<AgentConfig> = {}): AgentConfig => ({ name: 'test-agent', systemPrompt: 'You help.', rules: [], defaultDecision: 'allow', tools, selfScheduling: false, ...over })
const use = (id: string, name: string, input: Record<string, unknown> = {}): ModelResponse => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] })
const done: ModelResponse = { stop_reason: 'end_turn', content: [{ type: 'text', text: 'done' }] }

function recording(replies: ModelResponse[]) {
  const calls: { system: string; tools: string[] }[] = []
  const model: ModelCall = async (_m, system, tools: ToolSchema[]) => { calls.push({ system, tools: tools.map((t) => t.name) }); return replies.shift()! }
  return { calls, model }
}

describe('tools loaded when needed', () => {
  it('sends a large agent only the built-in tools and use_tools, with the rest listed by name', async () => {
    const search = vi.fn(async () => 'found 3 pages')
    const tools = [...many(24), tool('web_search', 'Searches the web.', search)]
    const { calls, model } = recording([use('u1', USE_TOOLS, { names: ['web_search'] }), use('t1', 'web_search'), done])
    const out = await runAgent(config(tools), model, 'Find pages about refunds.', [])
    expect(calls[0]!.tools).toContain(USE_TOOLS)
    expect(calls[0]!.tools).toContain('system_ask_user')
    expect(calls[0]!.tools).not.toContain('web_search')
    expect(calls[0]!.tools).not.toContain('shop_tool_0')
    expect(calls[0]!.system).toContain('shop: shop_tool_0, shop_tool_1')
    expect(calls[0]!.system).toContain('other: web_search')
    // Loaded: sent from the next call on, and runs.
    expect(calls[1]!.tools).toContain('web_search')
    expect(calls[1]!.tools).not.toContain('shop_tool_0')
    expect(search).toHaveBeenCalledOnce()
    expect(out.text).toBe('done')
  })

  it('comes with the tools the conversation already used', async () => {
    const history: Message[] = [
      { role: 'user', content: 'Find refunds.' },
      { role: 'assistant', content: [{ type: 'tool_use', id: 'old', name: 'shop_tool_3', input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'old', content: 'ok' }] },
      { role: 'assistant', content: 'Here they are.' },
    ]
    const { calls, model } = recording([done])
    await runAgent(config(many(25)), model, 'And again.', history)
    expect(calls[0]!.tools).toContain('shop_tool_3')
    expect(calls[0]!.tools).not.toContain('shop_tool_4')
  })

  it('sends every tool to a small agent, a workflow run with its list, or one that turns it off', async () => {
    for (const [tools, over, options] of [
      [many(20), {}, {}],
      [many(30), {}, { onlyTools: ['shop_tool_1'] }],
      [many(30), { toolsOnDemand: false }, {}],
    ] as const) {
      const { calls, model } = recording([done])
      await runAgent(config([...tools], over), model, 'Hi.', [], options)
      expect(calls[0]!.tools).not.toContain(USE_TOOLS)
      expect(calls[0]!.tools).toContain('shop_tool_1')
    }
    const { calls, model } = recording([done])
    await runAgent(config(many(10), { toolsOnDemand: 5 }), model, 'Hi.', [])
    expect(calls[0]!.tools).toContain(USE_TOOLS)
  })
})

describe('use_tools', () => {
  const schemas = (names: string[]): ToolSchema[] => names.map((n) => ({ name: n, description: `${n.replace(/_/g, ' ')}. More details.`, input_schema: { type: 'object' } }))

  it('loads tools by name, says which it doesn\'t know and what is close, and finds tools by what they do', () => {
    const on = new OnDemandTools(schemas(['github_create_issue', 'github_list_issues', 'slack_post_message']))
    const sent: ToolSchema[] = []
    const a = on.answer({ names: ['github_create_issue', 'github_issue'] }, sent)
    expect(a.loaded).toEqual(['github_create_issue'])
    expect(sent.map((t) => t.name)).toEqual(['github_create_issue'])
    expect(a.content).toContain('Not tools of this agent: github_issue. Close: github_create_issue, github_list_issues')
    // Loading again doesn't send it twice.
    on.answer({ names: ['github_create_issue'] }, sent)
    expect(sent).toHaveLength(1)
    const q = on.answer({ query: 'post a message' }, sent)
    expect(q.content).toContain('- slack_post_message: slack post message.')
    expect(q.loaded).toEqual([])
    expect(on.answer({}, sent).isError).toBe(true)
  })
})
