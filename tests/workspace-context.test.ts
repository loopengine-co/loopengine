import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runAgent, type ModelCall, type ModelResponse } from '#core/run-agent.js'
import type { AgentConfig, ToolDefinition } from '#core/agent-config.js'
import { addNote, ContextError, readNotes, scopeKinds, searchNotes } from '#core/context-store.js'
import { createContextTools } from '#core/system-tools/context.js'
import { noteRunFinished } from '#core/context-run-notes.js'
import { workspaceFacts, workspaceName } from '#core/workspace-facts.js'

const ctx = {} as Parameters<ToolDefinition['execute']>[1]
const notesDir = () => join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'context')

function tools(agent: string, scope?: AgentConfig['context']) {
  const byName = Object.fromEntries(createContextTools(agent, scope === false ? {} : scope).map((t) => [t.name, t]))
  return (name: string, input: Record<string, unknown>) => byName[name]!.execute(input, ctx).then((r) => JSON.parse(String(r)))
}

beforeEach(() => rmSync(notesDir(), { recursive: true, force: true }))
afterEach(() => {
  delete process.env.LOOPENGINE_TIME_ZONE
  rmSync(notesDir(), { recursive: true, force: true })
})

describe('workspace facts', () => {
  it("gives today's date in the workspace's time zone and in UTC, and the workspace's name", () => {
    process.env.LOOPENGINE_TIME_ZONE = 'Asia/Shanghai'
    const facts = workspaceFacts(new Date('2026-12-15T20:00:00Z'), { LOOPENGINE_PUBLIC_URL: 'https://vine.loopengine.app' })
    expect(facts).toContain("Today is Wednesday, 2026-12-16 in the workspace's time zone (Asia/Shanghai); the UTC date is 2026-12-15.")
    expect(facts).toContain('- Workspace: vine')
  })

  it('names the workspace from its setting, else its address, but not a local one', () => {
    expect(workspaceName({ LOOPENGINE_WORKSPACE_NAME: 'Acme', LOOPENGINE_PUBLIC_URL: 'https://vine.loopengine.app' })).toBe('Acme')
    expect(workspaceName({ LOOPENGINE_PUBLIC_URL: 'http://localhost:8787' })).toBeUndefined()
    expect(workspaceName({ LOOPENGINE_PUBLIC_URL: 'http://127.0.0.1:8787' })).toBeUndefined()
    expect(workspaceName({})).toBeUndefined()
  })

  it('reaches every run, after the agent\'s own prompt, with the context tools', async () => {
    process.env.LOOPENGINE_WORKSPACE_FACTS = 'on'
    try {
      const modelCall: ModelCall = vi.fn(async (): Promise<ModelResponse> => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] }))
      await runAgent({ name: 'facts-fixture', systemPrompt: 'You report.', rules: [], defaultDecision: 'allow', skillsDirs: [], tools: [] }, modelCall, 'hi')
      const [, system, schemas] = (modelCall as ReturnType<typeof vi.fn>).mock.calls[0] as [unknown, string, Array<{ name: string }>]
      expect(system.startsWith('You report.')).toBe(true)
      expect(system).toMatch(/\n\nWorkspace facts:\n- Today is \w+, \d{4}-\d{2}-\d{2}/)
      expect(schemas.map((s) => s.name)).toEqual(expect.arrayContaining(['system_context_note', 'system_context_search']))
    } finally {
      process.env.LOOPENGINE_WORKSPACE_FACTS = 'off'
    }
  })

  it('leaves the context tools out when the agent says so', async () => {
    const modelCall: ModelCall = vi.fn(async (): Promise<ModelResponse> => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] }))
    await runAgent({ name: 'no-context-fixture', systemPrompt: 'x', rules: [], defaultDecision: 'allow', skillsDirs: [], tools: [], context: false }, modelCall, 'hi')
    const [, , schemas] = (modelCall as ReturnType<typeof vi.fn>).mock.calls[0] as [unknown, string, Array<{ name: string }>]
    expect(schemas.map((s) => s.name)).not.toContain('system_context_note')
  })
})

describe('context store', () => {
  it('keeps checked notes and finds them by words, kind, tag, tag prefix and dates, newest first', () => {
    addNote({ kind: 'metrics', text: '420 visits; top referrer x.com', about: ['Channel:X', 'channel:x'], date: '2026-12-14' }, 'growth')
    addNote({ kind: 'release', text: 'v0.5.84 released', about: ['release:0.5.84'], date: '2026-12-12', link: 'https://github.com/loopengine-co/loopengine/releases' }, 'dev')
    addNote({ kind: 'metrics', text: '300 visits', about: ['campaign:hn-launch'], date: '2026-12-15' }, 'growth')
    expect(readNotes()).toHaveLength(3)
    expect(readNotes()[0]!.about).toEqual(['channel:x'])
    expect(searchNotes({ kind: 'metrics' }).map((n) => n.date)).toEqual(['2026-12-15', '2026-12-14'])
    expect(searchNotes({ query: 'VISITS x.com' }).map((n) => n.date)).toEqual(['2026-12-14'])
    expect(searchNotes({ about: 'campaign:' }).map((n) => n.text)).toEqual(['300 visits'])
    expect(searchNotes({ from: '2026-12-13', to: '2026-12-14' })).toHaveLength(1)
    expect(searchNotes({ source: 'dev' })[0]!.link).toContain('github.com')
    expect(searchNotes({}, new Set(['release'])).map((n) => n.kind)).toEqual(['release'])
  })

  it('refuses a bad kind, empty or long text, bad dates, links and tags', () => {
    expect(() => addNote({ kind: 'Metrics!', text: 'x' }, 'a')).toThrow(ContextError)
    expect(() => addNote({ kind: 'metrics', text: ' ' }, 'a')).toThrow('text is required')
    expect(() => addNote({ kind: 'metrics', text: 'x'.repeat(1001) }, 'a')).toThrow(/under 1000/)
    expect(() => addNote({ kind: 'metrics', text: 'x', date: '2026-13-40' }, 'a')).toThrow('YYYY-MM-DD')
    expect(() => addNote({ kind: 'metrics', text: 'x', link: 'javascript:alert(1)' }, 'a')).toThrow('http')
    expect(() => addNote({ kind: 'metrics', text: 'x', about: 'not-a-list' }, 'a')).toThrow('list')
    expect(readNotes()).toHaveLength(0)
  })
})

describe('context tools', () => {
  it("write as the agent, whatever the model says, and read only the agent's kinds", async () => {
    const growth = tools('growth', { read: ['metrics', 'release'], write: ['metrics'] })
    const added = await growth('system_context_note', { kind: 'metrics', text: '2 sign-ups', source: 'someone-else' })
    expect(added.added.source).toBe('growth')
    expect((await growth('system_context_note', { kind: 'feedback', text: 'x' })).error).toMatch(/only these kinds: metrics/)
    await tools('support')('system_context_note', { kind: 'feedback', text: 'Customer asked about refunds' })
    const seen = await growth('system_context_search', {})
    // "metrics" on a note is saved as "report": a summary in words isn't a metric.
    expect(seen.notes.map((n: { kind: string }) => n.kind)).toEqual(['report'])
    expect((await tools('brief')('system_context_search', {})).count).toBe(2)
  })

  it('read notes from before "report" as report, and scopes made for them still work', async () => {
    const file = join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'context', 'notes.jsonl')
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, ['metrics', 'insight', 'release'].map((kind, i) => JSON.stringify({ id: `n_${i}`, at: '2026-12-15T00:00:00Z', date: '2026-12-15', kind, text: kind, about: [], source: 'growth' })).join('\n') + '\n')
    expect(readNotes().map((n) => n.kind)).toEqual(['report', 'report', 'release'])
    const old = tools('old', { read: ['insight'], write: ['metrics'] })
    expect((await old('system_context_search', { kind: 'metrics' })).notes.map((n: { text: string }) => n.text).sort()).toEqual(['insight', 'metrics'])
    expect((await old('system_context_note', { kind: 'report', text: 'x' })).added.kind).toBe('report')
  })

  it('treat "data" and "records" alike in a scope', () => {
    expect([...scopeKinds(['records'])].sort()).toEqual(['data', 'records'])
    expect([...scopeKinds(['Data', 'sales'])].sort()).toEqual(['data', 'records', 'sales'])
  })

  it('report a bad note as an error the model can fix', async () => {
    expect((await tools('a')('system_context_note', { kind: 'metrics', text: '' })).error).toBe('text is required')
  })
})

describe('run notes', () => {
  it("note each finished task's outcome and first line, and never throw", () => {
    noteRunFinished({ agent: 'growth', name: "Growth: save yesterday's numbers", ok: true, result: '\nVisits 420, sign-ups 2.\nMore lines' })
    noteRunFinished({ agent: 'growth', name: 'weekly', ok: false, error: 'Umami returned 401' })
    const [failed, done] = searchNotes({ kind: 'run' })
    expect(done!.text).toBe("Growth: save yesterday's numbers: done — Visits 420, sign-ups 2.")
    expect(done!.about).toEqual(['agent:growth', "task:growth: save yesterday's numbers"])
    expect(failed!.text).toBe('weekly: failed — Umami returned 401')
    expect(() => noteRunFinished({ agent: 'x', name: 'y'.repeat(2000), ok: true, result: 'z' })).not.toThrow()
  })
})
