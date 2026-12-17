import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createSource, deleteSource, getSource, runSource, sourceRows, updateSource } from '#core/context/sources.js'
import { describeRows, fetchApiRows, fillRange, findRowsPath, parseCsv, queryRows, readUpload, saveUpload, type Row } from '#core/context/records.js'
import { createContextTools } from '#core/system-tools/context.js'
import { contextPageHtml } from '#web/context-page.js'

let server: Server
let base = ''
const seen: { url: string; auth?: string }[] = []
const charges = Array.from({ length: 7 }, (_, i) => ({ id: `ch_${i + 1}`, amount: 1000 + (i % 3) * 500, vendor: i % 2 ? 'Fly' : 'Supabase', created: '2026-12-0' + (i + 1) }))

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({ url: req.url ?? '', auth: req.headers.authorization })
    const url = new URL(req.url ?? '/', 'http://x')
    const json = (body: unknown, headers: Record<string, string> = {}) => res.writeHead(200, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(body))
    if (url.pathname === '/paged') {
      const page = Number(url.searchParams.get('page') ?? 1)
      return json({ data: charges.slice((page - 1) * 3, page * 3) })
    }
    if (url.pathname === '/linked') {
      const page = Number(url.searchParams.get('p') ?? 1)
      return json(charges.slice((page - 1) * 3, page * 3), page < 3 ? { link: `<${base}/linked?p=${page + 1}>; rel="next"` } : {})
    }
    if (url.pathname === '/away') return json({ items: charges.slice(0, 2), next: 'https://elsewhere.example/steal' })
    if (url.pathname === '/cursor') {
      const after = url.searchParams.get('starting_after')
      const start = after ? charges.findIndex((c) => c.id === after) + 1 : 0
      return json({ data: charges.slice(start, start + 3), has_more: start + 3 < charges.length })
    }
    return json({ data: charges })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => new Promise<void>((r) => server.close(() => r())))
beforeEach(() => {
  rmSync(join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'context'), { recursive: true, force: true })
  seen.length = 0
})

const range = { from: '2026-12-01', to: '2026-12-31' }

describe('fetching rows', () => {
  it('follows numbered pages, a Link header and a cursor, to the end', async () => {
    const auth = { type: 'none' as const }
    expect((await fetchApiRows({ url: `${base}/paged`, auth, rowsPath: 'data', pagination: { type: 'page', param: 'page' } }, undefined, range)).rows).toHaveLength(7)
    const linked = await fetchApiRows({ url: `${base}/linked`, auth, rowsPath: '', pagination: { type: 'next' } }, undefined, range)
    expect(linked).toMatchObject({ pages: 3 })
    expect(linked.rows.map((r) => r.id)).toEqual(charges.map((c) => c.id))
    const cursor = await fetchApiRows({ url: `${base}/cursor`, auth, rowsPath: 'data', pagination: { type: 'cursor', param: 'starting_after', from: 'id', more: 'has_more' } }, undefined, range)
    expect(cursor.rows).toHaveLength(7)
    expect(seen.some((s) => s.url.includes('starting_after=ch_3'))).toBe(true)
  })

  it('never follows a next link to another site, and stops at its limits', async () => {
    const away = await fetchApiRows({ url: `${base}/away`, auth: { type: 'none' }, rowsPath: 'items', pagination: { type: 'next', path: 'next' } }, undefined, range)
    expect(away).toMatchObject({ pages: 1 })
    const capped = await fetchApiRows({ url: `${base}/paged`, auth: { type: 'none' }, rowsPath: 'data', pagination: { type: 'page', param: 'page' } }, undefined, range, { pages: 2, rows: 100 })
    expect(capped).toMatchObject({ pages: 2, truncated: 'stopped after 2 pages' })
  })

  it('sends its key, fills in the date range, and says where rows probably are', async () => {
    await fetchApiRows({ url: `${base}/all?since={from_unix}&until={to_date}`, auth: { type: 'bearer' }, rowsPath: 'data', pagination: { type: 'none' } }, 'sk', range)
    expect(seen[0]).toMatchObject({ url: `/all?since=${Date.UTC(2026, 11, 1) / 1000}&until=2026-12-31`, auth: 'Bearer sk' })
    await expect(fetchApiRows({ url: `${base}/all`, auth: { type: 'bearer' }, rowsPath: 'data', pagination: { type: 'none' } }, undefined, range)).rejects.toThrow('needs its key')
    await expect(fetchApiRows({ url: `${base}/all`, auth: { type: 'none' }, rowsPath: 'nope', pagination: { type: 'none' } }, undefined, range)).rejects.toThrow('no list of rows')
    expect(fillRange('x?a={from_date}&b={other}', range)).toBe('x?a=2026-12-01&b={other}')
    expect(findRowsPath({ object: 'list', data: [{ id: 1 }] })).toBe('data')
    expect(findRowsPath([{ id: 1 }])).toBe('')
    expect(findRowsPath({ result: { items: [{ id: 1 }] } })).toBe('result.items')
  })
})

describe('uploaded files', () => {
  it('parse quoted values, keep the file, and give rows back', () => {
    const rows = parseCsv('﻿date,vendor,amount,memo\n2026-12-01,Fly,"1,200.00","said ""hi""\nthen left"\n\n2026-12-02,Supabase,25,\r\n')
    expect(rows).toEqual([
      { date: '2026-12-01', vendor: 'Fly', amount: '1,200.00', memo: 'said "hi"\nthen left' },
      { date: '2026-12-02', vendor: 'Supabase', amount: '25', memo: '' },
    ])
    expect(saveUpload('src_aa11', 'a,b\n1,2\n')).toBe(1)
    expect(readUpload('src_aa11')).toEqual([{ a: '1', b: '2' }])
    expect(() => saveUpload('src_aa11', 'only,a,header\n')).toThrow('no rows')
    expect(() => readUpload('../x')).toThrow()
  })
})

describe('querying rows', () => {
  const rows: Row[] = [
    { id: 1, vendor: 'Fly', amount: '1,200.00', date: '2026-12-01', seat: { email: 'a@x.co', last_active: '2026-09-01' } },
    { id: 2, vendor: 'Fly', amount: '1,200.00', date: '2026-12-01', seat: { email: 'b@x.co', last_active: '2026-12-10' } },
    { id: 3, vendor: 'Supabase', amount: 25, date: '2026-12-02', seat: { email: 'c@x.co', last_active: '' } },
    { id: 4, vendor: 'OpenAI', amount: '$310.5', date: '2026-12-05', seat: { email: 'd@x.co', last_active: '2026-12-14' } },
  ]
  const now = Date.parse('2026-12-16T00:00:00Z')

  it('filters, sums and counts exactly, with money written as text', () => {
    expect(queryRows(rows, { measure: { op: 'sum', field: 'amount' } }).value).toBe(2735.5)
    expect(queryRows(rows, { where: [{ field: 'amount', op: '>', value: 100 }], measure: { op: 'count' } })).toMatchObject({ rows: 4, matched: 3, value: 3 })
    expect(queryRows(rows, { where: [{ field: 'vendor', op: 'contains', value: 'fl' }] }).matched).toBe(2)
    expect(queryRows(rows, { where: [{ field: 'date', op: '>=', value: '2026-12-02' }] }).matched).toBe(2)
  })

  it('groups largest first, and finds duplicates', () => {
    expect(queryRows(rows, { group_by: 'vendor', measure: { op: 'sum', field: 'amount' } }).groups).toEqual([
      { key: { vendor: 'Fly' }, value: 2400, rows: 2 },
      { key: { vendor: 'OpenAI' }, value: 310.5, rows: 1 },
      { key: { vendor: 'Supabase' }, value: 25, rows: 1 },
    ])
    const dupes = queryRows(rows, { duplicates_by: ['vendor', 'amount', 'date'], fields: ['id'] }).duplicates!
    expect(dupes).toEqual([{ key: { vendor: 'Fly', amount: '1,200.00', date: '2026-12-01' }, rows: [{ id: 1 }, { id: 2 }] }])
  })

  it('finds what went unused, nested fields and empties included, and sorts evidence', () => {
    const stale = queryRows(rows, { where: [{ field: 'seat.last_active', op: 'older_than_days', value: 30 }], fields: ['seat.email'] }, now)
    expect(stale.evidence).toEqual([{ 'seat.email': 'a@x.co' }, { 'seat.email': 'c@x.co' }])
    expect(queryRows(rows, { where: [{ field: 'seat.last_active', op: 'within_days', value: 7 }] }, now).matched).toBe(2)
    expect(queryRows(rows, { sort: { field: 'amount', desc: true }, limit: 1, fields: ['id'] }).evidence).toEqual([{ id: 1 }])
    expect(describeRows(rows).find((f) => f.field === 'seat.last_active')).toMatchObject({ type: 'date', filled: 3 })
  })
})

describe('records sources', () => {
  it('are never run on a schedule, and show agents only their columns', async () => {
    const s = createSource({ name: 'Charges', url: `${base}/paged`, mode: 'records', rowsPath: 'data', pagination: { type: 'page', param: 'page' }, columns: ['vendor', 'amount'] })
    expect(s).toMatchObject({ mode: 'records', noteKind: 'records', fields: [] })
    expect(s.nextRunAt).toBeUndefined()
    expect((await runSource(s.id, () => undefined)).error).toContain('read by agents')
    const got = await sourceRows(getSource(s.id)!, range)
    expect(got.rows[0]).toEqual({ vendor: 'Supabase', amount: 1000 })
    expect(() => createSource({ name: 'x', url: base, mode: 'records', pagination: { type: 'cursor' } as never })).toThrow('pagination')
    expect(updateSource(s.id, { pagination: { type: 'next' } })!.pagination).toEqual({ type: 'next' })
  })

  it('can be an uploaded file, removed with its source', () => {
    const s = createSource({ name: 'Bank', kind: 'file', mode: 'records' })
    expect(s).toMatchObject({ kind: 'file', url: '', auth: { type: 'none' } })
    saveUpload(s.id, 'date,amount\n2026-12-01,5\n')
    const file = join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'context', 'files', `${s.id}.csv`)
    expect(existsSync(file)).toBe(true)
    expect(() => createSource({ name: 'x', kind: 'file', mode: 'fields', fields: [{ path: 'a', label: 'a' }] })).toThrow('records source')
    deleteSource(s.id)
    expect(existsSync(file)).toBe(false)
  })

  it('answer agents through system_context_records, within the kinds they read', async () => {
    createSource({ name: 'Charges', url: `${base}/all`, mode: 'records', rowsPath: 'data' })
    createSource({ name: 'Payroll', url: `${base}/all`, mode: 'records', rowsPath: 'data', noteKind: 'payroll' })
    const tool = createContextTools('chief', { read: ['records'] }).find((t) => t.name === 'system_context_records')!
    const run = async (input: Record<string, unknown>) => JSON.parse(String(await tool.execute(input as never, {} as never)))
    expect((await run({})).sources.map((x: { name: string }) => x.name)).toEqual(['Charges'])
    const described = await run({ source: 'charges' })
    expect(described.fields.map((f: { field: string }) => f.field)).toEqual(['id', 'amount', 'vendor', 'created'])
    expect(described.sample).toHaveLength(3)
    const total = await run({ source: 'Charges', group_by: 'vendor', measure: { op: 'sum', field: 'amount' } })
    expect(total).toMatchObject({ source: 'Charges', fetched: 7, groups: [{ key: { vendor: 'Supabase' }, value: 5500, rows: 4 }, { key: { vendor: 'Fly' }, value: 4500, rows: 3 }] })
    expect((await run({ source: 'Payroll' })).error).toContain('no records source')
  })
})

describe('Context page', () => {
  it('offers records, with an upload', () => {
    const scripts = [...contextPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)
    for (const s of scripts) expect(() => new Function(s)).not.toThrow()
    expect(contextPageHtml).toContain('value="records"')
    expect(contextPageHtml).toContain("'/context/sources/upload'")
  })
})
