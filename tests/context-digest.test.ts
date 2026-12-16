import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { addNote, readNotes } from '#core/context-store.js'
import { createSource, getSource, runSource, updateSource } from '#core/context-sources.js'
import { compactData, DIGEST_PROMPT, digestMessage, earlierNotes, writeDigest, type DigestInput } from '#core/context-digest.js'
import type { Message, ModelCall } from '#core/run-agent.js'
import { builderToolsFor } from '#web/context-builder-admin.js'

let server: Server
let base = ''
const signups = [
  { ref: 'ws_1', from: 'news.ycombinator.com', runs: 4 },
  { ref: 'ws_2', from: 'google.com', runs: 0 },
]

beforeAll(async () => {
  server = createServer((_req, res) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ signups: 2, recentSignups: signups })))
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => new Promise<void>((r) => server.close(() => r())))
beforeEach(() => rmSync(join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'context'), { recursive: true, force: true }))

const lookFor = 'Which channels bring sign-ups that run tasks?'

describe('digest sources', () => {
  it('need what to look for, keep no fields, and write report notes', () => {
    expect(() => createSource({ name: 'Sign-ups', url: base, mode: 'digest' })).toThrow('lookFor')
    expect(() => createSource({ name: 'Sign-ups', url: base, mode: 'other' as never, lookFor })).toThrow('mode')
    const s = createSource({ name: 'Sign-ups', url: base, mode: 'digest', lookFor, fields: [{ path: 'x', label: 'x' }] })
    expect(s).toMatchObject({ mode: 'digest', lookFor, fields: [], noteKind: 'report' })
    // Back to numbers needs fields; with them, it drops what to look for.
    expect(() => updateSource(s.id, { mode: 'fields' })).toThrow('at least one field')
    const back = updateSource(s.id, { mode: 'fields', fields: [{ path: 'signups', label: 'sign-ups' }] })!
    expect(back.mode).toBeUndefined()
    expect(back.lookFor).toBeUndefined()
    expect(back.fields).toHaveLength(1)
  })

  it('hand the whole answer to the digester, and update the day’s note on a re-run', async () => {
    const s = createSource({ name: 'Sign-ups', url: base, mode: 'digest', lookFor })
    const seen: DigestInput[] = []
    let n = 0
    const digest = async (input: DigestInput) => (seen.push(input), `finding ${++n}`)
    const now = new Date('2026-12-16T01:00:00Z')
    const first = await runSource(s.id, () => undefined, now, digest)
    expect(first).toMatchObject({ ok: true, text: 'finding 1' })
    expect(seen[0]).toMatchObject({ source: { id: s.id, lookFor }, json: { signups: 2, recentSignups: signups }, day: '2026-12-16' })
    await runSource(s.id, () => undefined, now, digest)
    const notes = readNotes()
    expect(notes).toHaveLength(1)
    expect(notes[0]).toMatchObject({ kind: 'report', text: 'finding 2', source: 'Sign-ups', about: [`source:${s.id}`] })
  })

  it('fail without a model, writing nothing', async () => {
    const s = createSource({ name: 'Sign-ups', url: base, mode: 'digest', lookFor })
    const run = await runSource(s.id, () => undefined)
    expect(run.ok).toBe(false)
    expect(run.error).toContain('no model is ready')
    expect(getSource(s.id)!.lastRun!.ok).toBe(false)
    expect(readNotes()).toHaveLength(0)
  })
})

describe('writing a digest', () => {
  it('fits the data, cutting long lists first', () => {
    const big = { rows: Array.from({ length: 2000 }, (_, i) => ({ i, text: 'x'.repeat(20) })) }
    const text = compactData(big, 3000)
    expect(text.length).toBeLessThanOrEqual(3000)
    expect(text).toContain('more)')
    expect(compactData({ a: 1 })).toBe('{"a":1}')
  })

  it('compares with its own last week, never another writer’s numbers', () => {
    const own = addNote({ kind: 'insight', text: 'HN brought both', about: ['source:src_aa'], date: '2026-12-14' }, 'Sign-ups')
    addNote({ kind: 'metrics', text: 'npm downloads: downloads 84', date: '2026-12-15' }, 'npm')
    addNote({ kind: 'metrics', text: 'too old', date: '2026-11-01' }, 'npm')
    addNote({ kind: 'fact', text: 'not numbers', date: '2026-12-15' }, 'person')
    addNote({ kind: 'insight', text: 'today itself', about: ['source:src_aa'], date: '2026-12-16' }, 'Sign-ups')
    // An agent's summary may say npm read 0 on a day npm hadn't filled in.
    addNote({ kind: 'report', text: 'npm downloads were 0', date: '2026-12-15' }, 'growth')
    expect(earlierNotes('src_aa', '2026-12-16')).toEqual([`2026-12-14 [report] Sign-ups: ${own.text}`])
  })

  it('makes one model call with no tools, and keeps the note short', async () => {
    const calls: { messages: Message[]; system: string; tools: unknown[] }[] = []
    const modelCall: ModelCall = async (messages, system, tools) => {
      calls.push({ messages, system, tools })
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'y'.repeat(1500) }] }
    }
    const text = await writeDigest(modelCall, { source: { id: 'src_bb', name: 'Sign-ups', lookFor }, json: { signups: 2 }, day: '2026-12-16' }, [])
    expect(text.length).toBe(1000)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.tools).toEqual([])
    expect(calls[0]!.system).toBe(DIGEST_PROMPT)
    const message = String(calls[0]!.messages[0]!.content)
    expect(message).toContain(`What to look for: ${lookFor}`)
    expect(message).toContain('{"signups":2}')
    expect(digestMessage({ source: { id: 'x', name: 'x' }, json: {}, day: '2026-12-16' }, [], ['npm · downloads: 84 on 2026-12-15'])).toContain("The workspace's numbers:\nnpm · downloads: 84 on 2026-12-15")
    const empty: ModelCall = async () => ({ stop_reason: 'end_turn', content: [] })
    await expect(writeDigest(empty, { source: { id: 'x', name: 'x' }, json: {}, day: '2026-12-16' }, [])).rejects.toThrow('wrote nothing')
  })
})

describe('Context Builder proposing a digest', () => {
  it('drafts it with a sample from the tested data, without fields', async () => {
    const tools = builderToolsFor({ agents: () => [], allowHost: () => true, digest: async (input) => `sample: ${(input.json as { signups: number }).signups} sign-ups` })
    const tested = (await tools.test_source({ url: base })) as { start: string }
    expect(tested.start).toContain('recentSignups')
    const made = (await tools.propose_source({ name: 'Sign-up digest', url: base, mode: 'digest', lookFor, noteKind: 'insight', every: '1d', reason: 'Growth learns which channels work' })) as { id: string; preview: string }
    expect(made.preview).toBe('sample: 2 sign-ups')
    expect(getSource(made.id)).toMatchObject({ mode: 'digest', lookFor, fields: [], enabled: false, draft: { preview: 'sample: 2 sign-ups' } })
    await expect(tools.propose_source({ name: 'No questions', url: `${base}/other`, mode: 'digest', noteKind: 'insight', every: '1d', reason: 'x' })).rejects.toThrow('lookFor')
  })
})
