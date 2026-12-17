import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { checkText, createCheck, deleteCheck, findIssues, nextCheckWakeAt, readChecks, runCheck, sourceCheckRows, tickChecks, updateCheck, type Check, type CheckRows } from '#core/context/checks.js'
import { createSource, getSource } from '#core/context/sources.js'
import { readNotes } from '#core/context/notes.js'
import { querySeries } from '#core/context/metrics.js'
import { saveUpload, type Row } from '#core/context/records.js'
import { contextPageHtml } from '#web/context-page.js'
import { createContextRoutes } from '#web/http/context-routes.js'
import { workspaceTimeZone } from '#core/time-zone.js'

beforeEach(() => rmSync(join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'context'), { recursive: true, force: true }))

const NOW = Date.parse('2026-12-16T09:00:00Z')
const base = { id: 'ck_1', name: 'x', sourceId: 'src_1', every: '7d', at: '07:00', enabled: true, createdAt: '', updatedAt: '', unit: '$' } as const
const check = (c: Partial<Check>): Check => ({ ...base, type: 'duplicates', ...c }) as Check

const payments: Row[] = [
  { id: 'p1', vendor: 'Fly', amount: '1,200.00', date: '2026-12-01' },
  { id: 'p2', vendor: 'Fly', amount: '1,200.00', date: '2026-12-02' },
  { id: 'p3', vendor: 'Fly', amount: '1,200.00', date: '2026-11-01' },
  { id: 'p4', vendor: 'Supabase', amount: 25, date: '2026-11-03' },
  { id: 'p5', vendor: 'Supabase', amount: 35, date: '2026-12-03' },
  { id: 'p6', vendor: 'Notion', amount: 16, date: '2026-12-05' },
  { id: 'p7', vendor: 'Refund', amount: 450, date: '2026-12-06' },
]

describe('what checks find', () => {
  it('duplicates: the same charge close in time, counting the extra copies', () => {
    const found = findIssues(check({ type: 'duplicates', keyFields: ['vendor', 'amount'], amountField: 'amount', dateField: 'date', days: 3, showFields: ['id'] }), payments, NOW)
    expect(found).toEqual([{ label: 'Fly · 1,200.00: 2 times', amount: 1200, rows: [{ id: 'p1' }, { id: 'p2' }] }])
  })

  it('duplicates: clusters separate incidents cleanly and ignores blank keys', () => {
    const rows: Row[] = [
      { id: 'a1', vendor: 'Fly', amount: 100, date: '2026-01-01' },
      { id: 'a2', vendor: 'Fly', amount: 100, date: '2026-01-02' },
      { id: 'b1', vendor: 'Fly', amount: 100, date: '2026-03-01' },
      { id: 'b2', vendor: 'Fly', amount: 100, date: '2026-03-02' },
      { id: 'x1', vendor: '', amount: 50, date: '2026-03-01' },
      { id: 'x2', vendor: '', amount: 50, date: '2026-03-02' },
    ]
    const found = findIssues(check({ type: 'duplicates', keyFields: ['vendor', 'amount'], amountField: 'amount', dateField: 'date', days: 3, showFields: ['id'] }), rows, NOW)
    expect(found).toHaveLength(2)
    expect(found.reduce((s, f) => s + f.amount, 0)).toBe(200)
    expect(found.map((f) => f.rows.map((r) => r.id))).toEqual([['a1', 'a2'], ['b1', 'b2']])
  })

  it('unused: idle longer than the days, at a cost each or from a field', () => {
    const seats: Row[] = [{ email: 'a@x.co', last: '2026-09-01' }, { email: 'b@x.co', last: '2026-12-14' }, { email: 'c@x.co', last: '' }]
    const found = findIssues(check({ type: 'unused', dateField: 'last', days: 30, costEach: 12, showFields: ['email'] }), seats, NOW)
    expect(found.map((f) => [f.rows[0]!.email, f.amount, f.label])).toEqual([['a@x.co', 12, 'last used 2026-09-01'], ['c@x.co', 12, 'never used']])
  })

  it('price rises: the latest charge over the one before, by the percentage', () => {
    const found = findIssues(check({ type: 'increases', keyFields: ['vendor'], amountField: 'amount', dateField: 'date', percent: 10 }), payments, NOW)
    expect(found).toEqual([{ label: 'Supabase: $25 → $35 (+40%)', amount: 10, rows: expect.any(Array) }])
  })

  it('recurring: what is charged in two months or more, at its latest charge', () => {
    const found = findIssues(check({ type: 'recurring', keyFields: ['vendor'], amountField: 'amount', dateField: 'date' }), payments, NOW)
    expect(found.map((f) => [f.label, f.amount])).toEqual([['Fly: charged in 2 months, latest $1,200', 1200], ['Supabase: charged in 2 months, latest $35', 35]])
  })

  it('over a limit: rows breaking the rule', () => {
    const found = findIssues(check({ type: 'over_limit', where: [{ field: 'amount', op: '>', value: 400 }, { field: 'vendor', op: '=', value: 'Refund' }], amountField: 'amount' }), payments, NOW)
    expect(found.map((f) => f.amount)).toEqual([450])
  })

  it('say how many and how much, biggest first', () => {
    const c = check({ name: 'Duplicate payments', type: 'duplicates', keyFields: ['vendor'] })
    expect(checkText(c, [], 7)).toBe('Duplicate payments: nothing duplicated in 7 rows.')
    expect(checkText(c, [{ label: 'Fly: 2 times', amount: 1200, rows: [] }], 7)).toBe('Duplicate payments: 1 duplicated, about $1,200, in 7 rows. Fly: 2 times ($1,200).')
  })
})

describe('checks', () => {
  it('check what they are given', () => {
    expect(() => createCheck({ name: '', type: 'duplicates', sourceId: 'src_1' })).toThrow('name')
    expect(() => createCheck({ name: 'x', type: 'nope' as never, sourceId: 'src_1' })).toThrow('type')
    expect(() => createCheck({ name: 'x', type: 'duplicates', sourceId: 'src_1' })).toThrow('keyFields')
    expect(() => createCheck({ name: 'x', type: 'unused', sourceId: 'src_1' })).toThrow('dateField')
    expect(() => createCheck({ name: 'x', type: 'increases', sourceId: 'src_1', keyFields: ['vendor'] })).toThrow('amountField')
    expect(() => createCheck({ name: 'x', type: 'over_limit', sourceId: 'src_1' })).toThrow('where')
    expect(() => createCheck({ name: 'x', type: 'unused', sourceId: 'src_1', dateField: 'last', days: -1 })).toThrow('positive')
    const c = createCheck({ name: 'Unused seats', type: 'unused', sourceId: 'src_1', dateField: 'last' }, new Date(NOW))
    expect(c).toMatchObject({ days: 30, every: '7d', at: '07:00', lookbackDays: 90, enabled: true })
    // Weekly: Monday mornings, before the review.
    expect(new Date(c.nextRunAt!).toLocaleString('en-US', { timeZone: workspaceTimeZone(), weekday: 'long' })).toBe('Monday')
    expect(nextCheckWakeAt()).toBe(c.nextRunAt)
    expect(updateCheck(c.id, { enabled: false })!.nextRunAt).toBeUndefined()
    const withOpt = createCheck({ name: 'Dupes opt', type: 'duplicates', sourceId: 'src_1', keyFields: ['vendor'], amountField: 'amount', showFields: ['id'] }, new Date(NOW))
    const cleared = updateCheck(withOpt.id, { amountField: null as never, showFields: [] })!
    expect(cleared.amountField).toBeUndefined()
    expect(cleared.showFields).toBeUndefined()
    expect(deleteCheck(withOpt.id)).toBe(true)
    expect(deleteCheck(c.id)).toBe(true)
    expect(readChecks()).toHaveLength(0)
  })

  it('run: write the day’s note, keep count and amount as metrics, and update on a re-run', async () => {
    const c = createCheck({ name: 'Duplicate payments', type: 'duplicates', sourceId: 'src_1', keyFields: ['vendor', 'amount'], amountField: 'amount', dateField: 'date', unit: '$' })
    let rows = payments
    const rowsFor: CheckRows = async () => ({ rows })
    const now = new Date(NOW)
    const run = await runCheck(c.id, rowsFor, now)
    expect(run).toMatchObject({ ok: true, found: 1, amount: 1200 })
    expect(readNotes()).toEqual([expect.objectContaining({ kind: 'check', source: 'Duplicate payments', about: [`check:${c.id}`], date: '2026-12-16' })])
    expect(querySeries({ metric: 'Duplicate payments · amount' })!.points).toEqual([{ day: '2026-12-16', value: 1200 }])
    rows = payments.filter((p) => p.id !== 'p2')
    await runCheck(c.id, rowsFor, now)
    expect(readNotes()).toHaveLength(1)
    expect(readNotes()[0]!.text).toContain('nothing duplicated')
    expect(readChecks()[0]!.lastRun).toMatchObject({ ok: true, found: 0, amount: 0 })
  })

  it('record a failure without a note, and run only when due', async () => {
    const c = createCheck({ name: 'Dupes', type: 'duplicates', sourceId: 'src_1', keyFields: ['vendor'] }, new Date(NOW))
    const failing: CheckRows = async () => {
      throw new Error('HTTP 401')
    }
    expect(await runCheck(c.id, failing)).toMatchObject({ ok: false, error: 'HTTP 401' })
    expect(readNotes()).toHaveLength(0)
    const rowsFor: CheckRows = async () => ({ rows: payments })
    expect(await tickChecks(rowsFor, new Date(NOW))).toEqual([])
    expect(await tickChecks(rowsFor, new Date(Date.parse(c.nextRunAt!) + 1000))).toEqual([c.id])
  })

  it('read an uploaded file through its records source', async () => {
    const s = createSource({ name: 'Bank', kind: 'file', mode: 'records' })
    saveUpload(s.id, 'date,vendor,amount\n2026-12-01,Fly,1200\n2026-12-02,Fly,1200\n')
    const c = createCheck({ name: 'Duplicate payments', type: 'duplicates', sourceId: s.id, keyFields: ['vendor', 'amount'], amountField: 'amount', dateField: 'date' })
    expect(await runCheck(c.id, sourceCheckRows, new Date(NOW))).toMatchObject({ ok: true, found: 1, amount: 1200 })
    const gone = createCheck({ name: 'Orphan', type: 'duplicates', sourceId: 'src_00', keyFields: ['vendor'] })
    expect((await runCheck(gone.id, sourceCheckRows)).error).toContain('removed')
  })

  it('approving a draft check via HTTP auto-approves its ready draft source, or refuses when its source needs a key', async () => {
    const dataServer = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        data: [
          { id: 'p1', vendor: 'Fly', amount: 1200, date: '2026-12-01' },
          { id: 'p2', vendor: 'Fly', amount: 1200, date: '2026-12-02' },
        ],
      }))
    })
    await new Promise<void>((r) => dataServer.listen(0, '127.0.0.1', r))
    const dataUrl = `http://127.0.0.1:${(dataServer.address() as AddressInfo).port}/charges`
    const routes = createContextRoutes({
      readJsonBody: async () => ({}),
      secretsProtected: false,
      setSecret: async () => {},
      unsetSecret: async () => {},
    })
    const apiServer = createServer(async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (!(await routes.handleContextRoute(req, res, url.pathname))) res.writeHead(404).end()
    })
    await new Promise<void>((r) => apiServer.listen(0, '127.0.0.1', r))
    const apiBase = `http://127.0.0.1:${(apiServer.address() as AddressInfo).port}`
    try {
      // 1. Draft source needing a key blocks approving the draft check.
      const lockedSrc = createSource(
        { name: 'Locked Charges', mode: 'records', url: dataUrl, rowsPath: 'data', auth: { type: 'bearer' } },
        new Date(NOW),
        { by: 'Context Builder', reason: 'Payments' },
      )
      const lockedCheck = createCheck(
        { name: 'Locked Dupes', type: 'duplicates', sourceId: lockedSrc.id, keyFields: ['vendor', 'amount'], amountField: 'amount', dateField: 'date' },
        new Date(NOW),
        { by: 'Context Builder', reason: 'Catch doubles' },
      )
      const blocked = await fetch(`${apiBase}/context/checks/${lockedCheck.id}/approve`, { method: 'POST' })
      expect(blocked.status).toBe(400)
      expect((await blocked.json() as { error: string }).error).toContain('needs its key')
      expect(getSource(lockedSrc.id)?.draft).toBeTruthy()
      expect(readChecks().find((x) => x.id === lockedCheck.id)?.draft).toBeTruthy()

      // 2. Ready draft source (auth: none) is approved automatically alongside the check.
      const readySrc = createSource(
        { name: 'Open Charges', mode: 'records', url: dataUrl, rowsPath: 'data', auth: { type: 'none' } },
        new Date(NOW),
        { by: 'Context Builder', reason: 'Payments' },
      )
      const readyCheck = createCheck(
        { name: 'Open Dupes', type: 'duplicates', sourceId: readySrc.id, keyFields: ['vendor', 'amount'], amountField: 'amount', dateField: 'date' },
        new Date(NOW),
        { by: 'Context Builder', reason: 'Catch doubles' },
      )
      const ok = await fetch(`${apiBase}/context/checks/${readyCheck.id}/approve`, { method: 'POST' })
      expect(ok.status).toBe(200)
      const payload = await ok.json() as { check: Check; run: { ok: boolean; found?: number; amount?: number } }
      expect(payload.check.draft).toBeUndefined()
      expect(payload.run).toMatchObject({ ok: true, found: 1, amount: 1200 })
      expect(getSource(readySrc.id)?.draft).toBeUndefined()
      expect(getSource(readySrc.id)?.enabled).toBe(true)
    } finally {
      await new Promise<void>((r) => apiServer.close(() => r()))
      await new Promise<void>((r) => dataServer.close(() => r()))
    }
  })
})

describe('Context page', () => {
  it('has checks under Live Data', () => {
    const scripts = [...contextPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)
    for (const s of scripts) expect(() => new Function(s)).not.toThrow()
    expect(contextPageHtml).toContain('id="cxCheck"')
    expect(contextPageHtml).toContain('id="cx-sec-checks"')
    expect(contextPageHtml).toContain("'/context/checks/'")
  })
})
