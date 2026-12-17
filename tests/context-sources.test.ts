import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ContextError, readNotes, searchNotes, updateNote, deleteNote, addNote } from '#core/context/notes.js'
import { approveSource, createSource, deleteSource, fillUrl, getSource, nextSourceWakeAt, noteText, pickableFields, readSources, renderValue, runSource, secretEnvName, tickSources, updateSource } from '#core/context/sources.js'
import { contextPageHtml } from '#web/context-page.js'
import { querySeries } from '#core/context/metrics.js'

const dir = () => join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'context')
let server: Server
let base = ''
const seen: { url: string; auth?: string; key?: string }[] = []

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({ url: req.url ?? '', auth: req.headers.authorization, key: req.headers['x-api-key'] as string | undefined })
    if (req.url?.startsWith('/broken')) return void res.writeHead(500).end('boom')
    if (req.url?.startsWith('/text')) return void res.writeHead(200).end('not json')
    if (req.url?.startsWith('/redir-same')) return void res.writeHead(302, { location: '/stats' }).end()
    if (req.url?.startsWith('/redir-other')) return void res.writeHead(302, { location: 'https://evil.example.com/steal' }).end()
    if (req.url?.startsWith('/redir-meta')) return void res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data/' }).end()
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ downloads: 84, package: 'loopengine', data: { visits: 412, top: [{ x: 'x.com', y: 130 }, { x: 'google.com', y: 40 }] } }))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => new Promise<void>((r) => server.close(() => r())))
beforeEach(() => {
  rmSync(dir(), { recursive: true, force: true })
  seen.length = 0
})

const fields = [{ path: 'downloads', label: 'downloads' }]

describe('notes can be corrected', () => {
  it('edits a note in place, keeping its id, source and time, and removes one', () => {
    const n = addNote({ kind: 'metrics', text: 'visits unavailable', date: '2026-12-14' }, 'growth')
    const edited = updateNote(n.id, { text: 'visits 0 (tracking started on the 15th)', about: ['channel:web'] })!
    expect(edited).toMatchObject({ id: n.id, source: 'growth', at: n.at, text: 'visits 0 (tracking started on the 15th)', about: ['channel:web'], date: '2026-12-14' })
    expect(edited.edited).toBeTruthy()
    expect(() => updateNote(n.id, { text: '' })).toThrow(ContextError)
    expect(updateNote('n_000000', { text: 'x' })).toBeUndefined()
    expect(deleteNote(n.id)).toBe(true)
    expect(deleteNote(n.id)).toBe(false)
    expect(readNotes()).toHaveLength(0)
  })
})

describe('context sources', () => {
  it('checks what an admin sends', () => {
    expect(() => createSource({ name: '', url: base, fields })).toThrow('name')
    expect(() => createSource({ name: 'x', url: 'ftp://a', fields })).toThrow('https')
    expect(() => createSource({ name: 'x', url: 'http://169.254.169.254/latest', fields })).toThrow("can't be a source")
    expect(() => createSource({ name: 'x', url: base, fields: [] })).toThrow('at least one field')
    expect(() => createSource({ name: 'x', url: base, fields, every: '5m' as never })).toThrow('every')
    expect(() => createSource({ name: 'x', url: base, fields, auth: { type: 'header', name: 'bad name' } })).toThrow('name')
    expect(readSources()).toHaveLength(0)
  })

  it('fills in the day placeholders and says which day the note is about', () => {
    const now = new Date('2026-12-15T03:00:00Z')
    expect(fillUrl('https://api.npmjs.org/downloads/point/{yesterday}/loopengine', now)).toMatchObject({ url: 'https://api.npmjs.org/downloads/point/2026-12-14/loopengine', day: '2026-12-14' })
    expect(fillUrl('https://x/stats?startAt={yesterday_start_ms}&endAt={yesterday_end_ms}', now).url).toBe('https://x/stats?startAt=1797206400000&endAt=1797292799999')
    expect(fillUrl('https://x/now', now).day).toBe('2026-12-15')
  })

  it('lists the fields to pick, with samples, and renders values for a note', () => {
    const paths = pickableFields({ downloads: 84, data: { visits: 412, top: [{ x: 'x.com', y: 130 }] } }).map((f) => `${f.path}=${f.sample}`)
    expect(paths).toEqual(['downloads=84', 'data.visits=412', 'data.top=x.com 130', 'data.top.0.x=x.com', 'data.top.0.y=130'])
    expect(pickableFields([{ x: 'a', y: 1 }])[0]).toMatchObject({ path: '', type: 'list' })
    expect(renderValue([{ x: 'x.com', y: 130 }, { x: 'google.com', y: 40 }])).toBe('x.com 130, google.com 40')
    expect(renderValue({ a: 1, b: 'two', c: { deep: true } })).toBe('a 1, b two')
    expect(renderValue(null)).toBe('—')
    expect(noteText({ name: 'Web', fields: [{ path: 'data.visits', label: 'visits' }, { path: 'data.top', label: 'top' }, { path: 'nope', label: 'missing' }] }, { data: { visits: 412, top: [{ x: 'x.com', y: 130 }] } })).toBe('Web: visits 412; top x.com 130; missing —')
  })

  it('fetches with its key where it belongs, and keeps its numbers as metrics, not notes', async () => {
    const s = createSource({ name: 'npm', url: `${base}/stats?day={yesterday}`, fields, auth: { type: 'header', name: 'x-api-key' }, every: '1h', about: ['channel:npm'] })
    const keys: Record<string, string> = { [s.id]: 'k3y' }
    const now = new Date('2026-12-15T03:00:00Z')
    const run = await runSource(s.id, (id) => keys[id], now)
    expect(run).toMatchObject({ ok: true, text: 'npm: downloads 84', points: 1 })
    expect(seen[0]).toMatchObject({ url: '/stats?day=2026-12-14', key: 'k3y' })
    expect(querySeries({ metric: 'npm · downloads' })!.points).toEqual([{ day: '2026-12-14', value: 84 }])
    expect(readNotes()).toHaveLength(0)
    // A re-run the same day replaces the day's value.
    await runSource(s.id, (id) => keys[id], new Date('2026-12-15T09:00:00Z'))
    expect(querySeries({ metric: 'npm · downloads' })!.points).toHaveLength(1)
    expect(getSource(s.id)!.lastRun).toMatchObject({ ok: true, points: 1 })
    expect(getSource(s.id)!.nextRunAt).toBe('2026-12-15T10:00:00.000Z')
  })

  it('fails a numbers source whose picked fields hold no number', async () => {
    const s = createSource({ name: 'npm', url: base, fields: [{ path: 'package', label: 'package' }] })
    const run = await runSource(s.id, () => undefined)
    expect(run.ok).toBe(false)
    expect(run.error).toContain('holds a number')
  })

  it('sends a bearer key, or puts it in the address', async () => {
    const bearer = createSource({ name: 'b', url: base, fields, auth: { type: 'bearer' } })
    const query = createSource({ name: 'q', url: `${base}/q`, fields, auth: { type: 'query', name: 'api_key' } })
    await runSource(bearer.id, () => 'tok')
    await runSource(query.id, () => 'a b')
    expect(seen[0]!.auth).toBe('Bearer tok')
    expect(seen[1]!.url).toBe('/q?api_key=a+b')
  })

  it('records a failure, writes no note, and never throws', async () => {
    const missingKey = createSource({ name: 'k', url: base, fields, auth: { type: 'bearer' } })
    expect(await runSource(missingKey.id, () => undefined)).toMatchObject({ ok: false, error: 'this source needs its key, and none is saved' })
    const broken = createSource({ name: 'x', url: `${base}/broken`, fields })
    expect((await runSource(broken.id, () => undefined)).error).toBe('HTTP 500: boom')
    const text = createSource({ name: 't', url: `${base}/text`, fields })
    expect((await runSource(text.id, () => undefined)).error).toBe("the response isn't JSON")
    expect(getSource(broken.id)!.lastRun!.ok).toBe(false)
    expect(readNotes()).toHaveLength(0)
  })

  it('runs only the enabled sources that are due, and tells a host when to wake', async () => {
    const hourly = createSource({ name: 'h', url: base, fields, every: '1h' }, new Date('2026-12-15T00:00:00Z'))
    const daily = createSource({ name: 'd', url: base, fields, every: '1d', at: '08:30' }, new Date('2026-12-15T00:00:00Z'))
    const off = createSource({ name: 'o', url: base, fields, every: '1h', enabled: false })
    expect(off.nextRunAt).toBeUndefined()
    expect(hourly.nextRunAt).toBe('2026-12-15T00:00:00.000Z')
    expect(nextSourceWakeAt()).toBe('2026-12-15T00:00:00.000Z')
    expect(await tickSources(() => undefined, new Date('2026-12-15T00:01:00Z'))).toEqual([hourly.id])
    expect(getSource(daily.id)!.lastRun).toBeUndefined()
    const paused = updateSource(hourly.id, { enabled: false })!
    expect(paused.nextRunAt).toBeUndefined()
    expect(deleteSource(daily.id)).toBe(true)
    expect(readSources().map((s) => s.name)).toEqual(['h', 'o'])
  })

  it('keeps each key as its own workspace setting', () => {
    expect(secretEnvName('src_ab12cd34ef')).toBe('CONTEXT_SOURCE_AB12CD34EF_KEY')
  })

  it('approving a records draft leaves it unscheduled so tickSources never loops on it', async () => {
    const draft = createSource({ name: 'Charges', mode: 'records', url: `${base}/charges`, rowsPath: 'data' }, new Date('2026-12-15T00:00:00Z'), { by: 'Context Builder', reason: 'Payments' })
    const approved = approveSource(draft.id, new Date('2026-12-15T00:05:00Z'))!
    expect(approved.enabled).toBe(true)
    expect(approved.draft).toBeUndefined()
    expect(approved.nextRunAt).toBeUndefined()
    expect(nextSourceWakeAt()).toBeUndefined()
    expect(await tickSources(() => undefined, new Date('2026-12-15T01:00:00Z'))).toEqual([])
  })

  it('follows same-host redirects, refuses cross-host redirects while sending a key, and blocks metadata redirects', async () => {
    const same = createSource({ name: 'same', url: `${base}/redir-same`, fields, auth: { type: 'header', name: 'x-api-key' } })
    expect(await runSource(same.id, () => 'secret')).toMatchObject({ ok: true, points: 1 })
    const other = createSource({ name: 'other', url: `${base}/redir-other`, fields, auth: { type: 'header', name: 'x-api-key' } })
    expect(await runSource(other.id, () => 'secret')).toMatchObject({ ok: false, error: expect.stringContaining('refused redirect to evil.example.com') })
    const meta = createSource({ name: 'meta', url: `${base}/redir-meta`, fields })
    expect(await runSource(meta.id, () => undefined)).toMatchObject({ ok: false, error: expect.stringContaining("can't be fetched") })
  })
})

describe('Context page', () => {
  it('parses, and names its views and actions', () => {
    const scripts = [...contextPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)
    expect(scripts.length).toBeGreaterThan(0)
    for (const s of scripts) expect(() => new Function(s)).not.toThrow()
    expect(contextPageHtml).toContain('data-le-page="context"')
    expect(contextPageHtml).toContain('data-srcs')
    expect(contextPageHtml).toContain('id="cxSTest"')
    expect(contextPageHtml).toContain('Teach your agents')
  })
})
