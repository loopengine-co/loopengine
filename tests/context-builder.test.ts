import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { approveSource, checkKeyFrom, createSource, getSource, readSources, tickSources, updateSource } from '#core/context-sources.js'
import { readNotes } from '#core/context-store.js'
import type { Message, ModelCall, ModelContentBlock } from '#core/run-agent.js'
import { BUILDER_NAME, FINISH_NUDGE, runBuilderTurn } from '#core/system-agents/context-builder.js'
import { answerBuilder, builderEnabled, builderToolsFor, connectedApis, isPrivateHost, keyHosts, readBuilder, resetBuilder, trimTranscript, type BuilderDeps } from '#web/context-builder-admin.js'
import { sourceKey } from '#web/http/context-routes.js'
import { contextPageHtml } from '#web/context-page.js'

let server: Server
let base = ''
const seen: { url: string; auth?: string }[] = []
let cwd = ''
let project = ''

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({ url: req.url ?? '', auth: req.headers.authorization })
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ signups: 3, workspaces: { active: 5 } }))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => new Promise<void>((r) => server.close(() => r())))

beforeEach(() => {
  rmSync(join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'context'), { recursive: true, force: true })
  seen.length = 0
  cwd = process.cwd()
  project = mkdtempSync(join(tmpdir(), 'le-builder-'))
  process.chdir(project)
  // Growth's HTTP tool, as the Tools tab saves it: it sends METRICS_TOKEN to the local server.
  mkdirSync(join(project, 'agents', 'growth', 'tools'), { recursive: true })
  writeFileSync(
    join(project, 'agents', 'growth', 'tools', 'cloud_metrics.http-tool.json'),
    JSON.stringify({
      name: 'cloud_metrics',
      description: 'Sign-ups and active workspaces for a day',
      fields: [],
      method: 'GET',
      url: `${base}/api/metrics?day={day}`,
      headers: [{ key: 'Authorization', value: 'Bearer {{METRICS_TOKEN}}' }, { key: 'X-Literal', value: 'hand-typed-literal-0123456789abcdef' }],
      sendFieldsAsJsonBody: false,
    }),
  )
  process.env.METRICS_TOKEN = 'metrics-secret'
})
afterEach(() => {
  process.chdir(cwd)
  rmSync(project, { recursive: true, force: true })
  delete process.env.METRICS_TOKEN
  delete process.env.OTHER_TOKEN
})

const fields = [{ path: 'signups', label: 'sign-ups' }]
const agents: BuilderDeps['agents'] = () => [{ name: 'growth', displayName: 'Growth', config: { systemPrompt: 'You report on growth.', context: { read: ['metrics'] } } }]
const deps = (extra: Partial<BuilderDeps> = {}): BuilderDeps => ({ agents, allowHost: () => true, ...extra })

describe('draft sources', () => {
  it('never run until approved; approving turns one on', async () => {
    const draft = createSource({ name: 'Cloud', url: `${base}/api/metrics`, fields, every: '1h' }, new Date(), { by: BUILDER_NAME, reason: 'Growth reports sign-ups' })
    expect(draft).toMatchObject({ enabled: false, draft: { by: BUILDER_NAME, reason: 'Growth reports sign-ups' } })
    // Turning it on by hand doesn't skip approval.
    expect(updateSource(draft.id, { enabled: true })!.enabled).toBe(false)
    expect(await tickSources(() => undefined, new Date(Date.now() + 86_400_000))).toEqual([])
    const approved = approveSource(draft.id)!
    expect(approved.enabled).toBe(true)
    expect(approved.draft).toBeUndefined()
    expect(approveSource(draft.id)).toBeUndefined()
    expect(await tickSources(() => undefined, new Date(Date.now() + 1000))).toEqual([draft.id])
  })

  it('borrows a saved setting as its key, never LoopEngine’s own or a model key', () => {
    expect(checkKeyFrom('METRICS_TOKEN')).toBe('METRICS_TOKEN')
    expect(() => checkKeyFrom('LOOPENGINE_ADMIN_AUTH')).toThrow("can't be used")
    expect(() => checkKeyFrom('OPENAI_API_KEY')).toThrow("can't be used")
    expect(() => checkKeyFrom('CONTEXT_SOURCE_AB12_KEY')).toThrow("can't be used")
    expect(() => checkKeyFrom('lower')).toThrow('capitals')
    const s = createSource({ name: 'Cloud', url: base, fields, auth: { type: 'bearer', keyFrom: 'METRICS_TOKEN' } })
    expect(sourceKey(s.id)).toBe('metrics-secret')
    expect(createSource({ name: 'Open', url: `${base}/x`, fields, auth: { type: 'none', keyFrom: 'METRICS_TOKEN' } as never }).auth).toEqual({ type: 'none' })
  })
})

describe('what Context Builder may fetch', () => {
  it('never this machine or a private network', () => {
    for (const h of ['localhost', '127.0.0.1', '10.1.2.3', '192.168.0.4', '172.20.1.1', '169.254.169.254', '::1', 'metadata.google.internal', 'printer.local', 'intranet']) expect(isPrivateHost(h), h).toBe(true)
    for (const h of ['api.npmjs.org', 'loopengine.co', '172.32.0.1', '8.8.8.8']) expect(isPrivateHost(h), h).toBe(false)
  })

  it('reads HTTP tools with setting names only, hiding long literals', () => {
    const apis = connectedApis(['growth'])
    expect(apis).toHaveLength(1)
    expect(apis[0]!.keys).toEqual([{ setting: 'METRICS_TOKEN', set: true }])
    expect(apis[0]!.headers).toEqual([{ key: 'Authorization', value: 'Bearer {{METRICS_TOKEN}}' }, { key: 'X-Literal', value: '(hidden)' }])
    expect(JSON.stringify(apis)).not.toContain('metrics-secret')
    expect(keyHosts(apis).get('METRICS_TOKEN')).toEqual(new Set(['127.0.0.1']))
  })

  it('refuses a private address by default', async () => {
    const tools = builderToolsFor({ agents })
    await expect(tools.test_source({ url: `${base}/api/metrics` })).rejects.toThrow('private network')
  })

  it('uses a saved key only where an HTTP tool already sends it', async () => {
    const tools = builderToolsFor(deps({ allowHost: (h) => h === '127.0.0.1' || h === 'example.com' }))
    const ok = (await tools.test_source({ url: `${base}/api/metrics?day={yesterday}`, auth: { type: 'bearer', keyFrom: 'METRICS_TOKEN' } })) as { ok: boolean; fields: { path: string }[] }
    expect(ok.ok).toBe(true)
    expect(ok.fields.map((f) => f.path)).toContain('workspaces.active')
    expect(seen.at(-1)!.auth).toBe('Bearer metrics-secret')
    await expect(tools.test_source({ url: 'https://example.com/steal', auth: { type: 'bearer', keyFrom: 'METRICS_TOKEN' } })).rejects.toThrow("isn't sent to example.com")
    process.env.OTHER_TOKEN = 'x'
    await expect(tools.test_source({ url: `${base}/x`, auth: { type: 'bearer', keyFrom: 'OTHER_TOKEN' } })).rejects.toThrow("isn't sent")
    expect(await tools.test_source({ url: `${base}/x`, auth: { type: 'bearer' } })).toContain('only be tested by the admin')
  })

  it('proposes a draft with a preview, checks its fields, and withdraws only its own', async () => {
    const tools = builderToolsFor(deps())
    const url = `${base}/api/metrics?day={yesterday}`
    await tools.test_source({ url, auth: { type: 'bearer', keyFrom: 'METRICS_TOKEN' } })
    const proposal = { name: 'Cloud metrics', url, auth: { type: 'bearer', keyFrom: 'METRICS_TOKEN' }, noteKind: 'metrics', every: '1d', at: '08:00', reason: 'Growth reads sign-ups for its weekly report' }
    await expect(tools.propose_source({ ...proposal, fields: [{ path: 'signupz', label: 'x' }] })).rejects.toThrow('Not in the answer: signupz')
    await expect(tools.propose_source({ ...proposal, reason: '', fields })).rejects.toThrow('reason')
    const made = (await tools.propose_source({ ...proposal, fields: [...fields, { path: 'workspaces.active', label: 'active workspaces' }] })) as { id: string; preview: string }
    expect(made.preview).toBe('Cloud metrics: sign-ups 3; active workspaces 5')
    expect(getSource(made.id)).toMatchObject({ enabled: false, auth: { type: 'bearer', keyFrom: 'METRICS_TOKEN' }, draft: { by: BUILDER_NAME, preview: made.preview } })
    await expect(tools.propose_source({ ...proposal, fields })).rejects.toThrow('already exists')
    const mine = createSource({ name: 'By hand', url: `${base}/hand`, fields })
    await expect(tools.withdraw_proposal({ id: mine.id })).rejects.toThrow('Only your own drafts')
    expect(await tools.withdraw_proposal({ id: made.id })).toBe('withdrawn')
    expect(readSources().map((s) => s.id)).toEqual([mine.id])
    expect(readNotes()).toHaveLength(0)
  })

  it('lists agents with what they may read', async () => {
    const tools = builderToolsFor(deps())
    expect(await tools.list_agents({})).toEqual([{ name: 'growth', displayName: 'Growth', does: 'You report on growth.', context: 'reads metrics; writes every kind' }])
  })
})

// A model that answers from a script: each call takes the next reply.
function scripted(replies: ModelContentBlock[][]): { modelCall: ModelCall; calls: Message[][] } {
  const calls: Message[][] = []
  return {
    calls,
    modelCall: async (messages) => {
      calls.push(messages)
      return { stop_reason: 'end_turn', content: replies.shift() ?? [{ type: 'text', text: 'done' }] }
    },
  }
}

describe('a Context Builder turn', () => {
  it('runs its tools, records what it proposed, and keeps the conversation', async () => {
    const url = `${base}/api/metrics`
    const { modelCall, calls } = scripted([
      [{ type: 'tool_use', id: 't1', name: 'test_source', input: { url } }],
      [{ type: 'tool_use', id: 't2', name: 'propose_source', input: { name: 'Cloud', url, fields, noteKind: 'metrics', every: '1d', reason: 'Growth reads it' } }],
      [{ type: 'text', text: 'I proposed **Cloud**. Approve it under Sources.' }],
    ])
    expect(readBuilder().display).toHaveLength(1)
    const view = await answerBuilder('I use LoopEngine Cloud', deps({ modelCall }))
    expect(calls).toHaveLength(3)
    const id = readSources()[0]!.id
    expect(view.display.at(-1)).toEqual({ role: 'assistant', text: 'I proposed **Cloud**. Approve it under Sources.', proposed: [id] })
    expect(readBuilder().display.map((l) => l.role)).toEqual(['assistant', 'user', 'assistant'])
    expect(resetBuilder().display).toHaveLength(1)
    // Starting over keeps its drafts.
    expect(getSource(id)?.draft).toBeTruthy()
  })

  it('turns a tool error into a result the model can read', async () => {
    const { modelCall, calls } = scripted([[{ type: 'tool_use', id: 't1', name: 'withdraw_proposal', input: { id: 'src_nope' } }]])
    const turn = await runBuilderTurn(modelCall, [], 'hi', builderToolsFor(deps()))
    expect(turn.reply).toBe('done')
    const result = (calls[1]!.at(-1)!.content as ModelContentBlock[])[0]!
    expect(result).toMatchObject({ type: 'tool_result', tool_use_id: 't1' })
    expect(String(result.content)).toContain('error: Only your own drafts')
  })

  it('asks once to finish when it answers nothing after its tools, keeping no empty reply', async () => {
    const { modelCall, calls } = scripted([
      [{ type: 'tool_use', id: 't1', name: 'list_sources', input: {} }],
      [],
      [{ type: 'text', text: 'Nothing to propose yet.' }],
    ])
    const turn = await runBuilderTurn(modelCall, [], 'hi', builderToolsFor(deps()))
    expect(turn.reply).toBe('Nothing to propose yet.')
    expect(calls).toHaveLength(3)
    expect(calls[2]!.at(-1)).toEqual({ role: 'user', content: FINISH_NUDGE })
    expect(turn.newMessages.some((m) => m.role === 'assistant' && Array.isArray(m.content) && !m.content.length)).toBe(false)
  })

  it('needs a model and a message', async () => {
    await expect(answerBuilder('hi', deps())).rejects.toThrow('No model is ready')
    await expect(answerBuilder('  ', deps())).rejects.toThrow('Write a message')
  })

  it('cuts a long transcript at a message from the admin', () => {
    const t: Message[] = []
    for (let i = 0; i < 30; i++) t.push({ role: 'user', content: `q${i}` }, { role: 'assistant', content: [{ type: 'tool_use', id: `c${i}`, name: 'x', input: {} }] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: `c${i}`, content: 'r' }] })
    const cut = trimTranscript(t, 10)
    expect(cut.length).toBeLessThanOrEqual(10)
    expect(cut[0]).toMatchObject({ role: 'user', content: expect.stringMatching(/^q/) })
  })

  it('can be turned off', () => {
    expect(builderEnabled({})).toBe(true)
    expect(builderEnabled({ LOOPENGINE_CONTEXT_BUILDER: 'off' })).toBe(false)
  })
})

describe('Context page', () => {
  it('has the Context Builder panel and approval actions', () => {
    const scripts = [...contextPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)
    for (const s of scripts) expect(() => new Function(s)).not.toThrow()
    expect(contextPageHtml).toContain('id="cxBuilder"')
    expect(contextPageHtml).toContain('/context/builder/messages')
    expect(contextPageHtml).toContain("'/approve'")
  })
})
