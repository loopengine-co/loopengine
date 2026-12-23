import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { approveSource, createSource, readSources } from '#core/context/sources.js'
import { approveTarget, readTargets, targetViews } from '#core/context/targets.js'
import { addPoints } from '#core/context/metrics.js'
import { builderToolsFor, readBuilder, resetBuilder, type BuilderDeps } from '#web/context-builder-admin.js'
import { existsSync } from 'node:fs'
import { BUILDER_OPENING, BUILDER_PROMPT, builderTools } from '#core/system-agents/context-builder.js'
import { contextPageHtml } from '#web/context-page.js'

let server: Server
let base = ''
beforeAll(async () => {
  server = createServer((req, res) => {
    const json = (b: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(b))
    if (req.url?.startsWith('/zero')) return json({ downloads: 0 })
    if (req.url?.startsWith('/charges')) {
      return json({ object: 'list', data: [{ id: 'c1', vendor: 'Fly', amount: 61.2, date: '2026-12-06' }, { id: 'c2', vendor: 'Fly', amount: 61.2, date: '2026-12-07' }, { id: 'c3', vendor: 'Notion', amount: 16, date: '2026-12-05' }] })
    }
    return json({ downloads: 84, referrers: [{ x: 'hn', y: 3 }] })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => new Promise<void>((r) => server.close(() => r())))
beforeEach(() => rmSync(join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'context'), { recursive: true, force: true }))

const longPrompt = `You report on growth. ${'x'.repeat(600)} The Umami website id is 8f36d342-4593-47b6-9118-8e9a9f8a2635.`
const agents: BuilderDeps['agents'] = () => [{ name: 'growth', config: { systemPrompt: longPrompt } }]
const tools = () => builderToolsFor({ agents, allowHost: () => true, digest: async () => 'a finding' })

describe('Context Builder proposes', () => {
  it('reads an agent’s whole instructions, ids included', async () => {
    const [a] = (await tools().list_agents({})) as { does: string }[]
    expect(a!.does).toContain('8f36d342-4593-47b6-9118-8e9a9f8a2635')
  })

  it('numbers and findings on the same address, but not the same kind twice', async () => {
    const t = tools()
    await t.test_source({ url: `${base}/stats` })
    await t.propose_source({ name: 'Stats', url: `${base}/stats`, fields: [{ path: 'downloads', label: 'downloads' }], noteKind: 'metrics', every: '1d', reason: 'r' })
    await t.propose_source({ name: 'Stats findings', url: `${base}/stats`, mode: 'digest', lookFor: 'which referrers grew this week', noteKind: 'insight', every: '1d', reason: 'r' })
    await expect(t.propose_source({ name: 'Again', url: `${base}/stats`, fields: [{ path: 'downloads', label: 'd' }], noteKind: 'metrics', every: '1d', reason: 'r' })).rejects.toThrow('metrics source')
    expect(readSources().map((s) => s.mode ?? 'fields')).toEqual(['fields', 'digest'])
  })

  it('a numbers source whose "yesterday" reads 0 only when told it is real', async () => {
    const t = tools()
    const url = `${base}/zero/{yesterday}`
    await t.test_source({ url })
    const proposal = { name: 'npm', url, fields: [{ path: 'downloads', label: 'downloads' }], noteKind: 'metrics', every: '1d', reason: 'r' }
    await expect(t.propose_source(proposal)).rejects.toThrow('fill a day in late')
    expect(await t.propose_source({ ...proposal, zero_ok: true })).toMatchObject({ status: 'draft, waiting for the admin' })
  })

  it('a records source, after finding where its rows are', async () => {
    const t = tools()
    const tested = (await t.test_source({ url: `${base}/charges`, mode: 'records' })) as { records: { rowsPath: string; rowsOnFirstPage: number; fields: { field: string }[] } }
    expect(tested.records).toMatchObject({ rowsPath: 'data', rowsOnFirstPage: 3 })
    expect(tested.records.fields.map((f) => f.field)).toEqual(['id', 'vendor', 'amount', 'date'])
    const made = (await t.propose_source({ name: 'Charges', url: `${base}/charges`, mode: 'records', rowsPath: 'data', noteKind: 'records', every: '1d', reason: 'payments, for checks' })) as { id: string }
    expect(readSources()[0]).toMatchObject({ id: made.id, mode: 'records', rowsPath: 'data', enabled: false })
  })

  it('targets from the history, hidden from agents until approved', async () => {
    const t0 = Date.parse('2026-11-02T00:00:00Z')
    addPoints(Array.from({ length: 28 }, (_, i) => ({ metric: 'npm · downloads', day: new Date(t0 + i * 86_400_000).toISOString().slice(0, 10), value: 1000, kind: 'metrics', source: 'npm', at: '' })))
    const t = tools()
    const [m] = (await t.list_metrics({})) as { metric: string; weeklyTotals: { week: string; total: number }[] }[]
    expect(m!.weeklyTotals).toHaveLength(4)
    expect(m!.weeklyTotals[0]).toEqual({ week: '2026-W45', total: 7000 })
    const made = (await t.propose_target({ name: 'Weekly downloads', metric: 'npm · downloads', period: 'week', aggregate: 'sum', direction: 'at_least', value: 8000, reason: 'a step up from 7,000 a week' })) as { id: string }
    expect(targetViews()).toHaveLength(0)
    expect(targetViews(undefined, undefined, true)[0]).toMatchObject({ id: made.id, draft: { reason: 'a step up from 7,000 a week' } })
    approveTarget(made.id)
    expect(targetViews()).toHaveLength(1)
    const unknown = (await t.propose_target({ name: 'Signups', metric: 'Cloud · sign-ups', period: 'week', aggregate: 'sum', direction: 'at_least', value: 5, reason: 'r' })) as { note?: string }
    expect(unknown.note).toContain('no metric named')
  })

  it('withdraws only its own waiting drafts, of every kind', async () => {
    const t = tools()
    await t.test_source({ url: `${base}/charges`, mode: 'records' })
    const mine = (await t.propose_source({ name: 'Charges draft', url: `${base}/charges`, mode: 'records', rowsPath: 'data', noteKind: 'records', every: '1d', reason: 'r' })) as { id: string }
    const theirs = createSource({ name: 'By hand', url: `${base}/stats`, mode: 'fields', fields: [{ path: 'downloads', label: 'd' }] })
    await expect(t.withdraw_proposal({ id: theirs.id })).rejects.toThrow('Only your own')
    expect(await t.withdraw_proposal({ id: mine.id })).toBe('withdrawn')
    const target = (await t.propose_target({ name: 'T', metric: 'm', period: 'week', aggregate: 'sum', direction: 'at_least', value: 1, reason: 'r' })) as { id: string }
    expect(await t.withdraw_proposal({ id: target.id })).toBe('withdrawn')
    expect(readTargets()).toHaveLength(0)
  })
})

describe('in a space', () => {
  it('saves its drafts to the space it was asked in, and reads only that space', async () => {
    const shop = builderToolsFor({ agents, allowHost: () => true, space: 'shop' })
    await shop.test_source({ url: `${base}/stats` })
    await shop.propose_source({ name: 'Downloads', url: `${base}/stats`, mode: 'fields', fields: [{ path: 'downloads', label: 'Downloads' }], every: '1d', reason: 'r' })
    await shop.propose_target({ name: 'T', metric: 'm', period: 'week', aggregate: 'sum', direction: 'at_least', value: 1, reason: 'r' })
    expect(readSources().map((x) => x.space)).toEqual(['shop'])
    expect(readTargets().map((x) => x.space)).toEqual(['shop'])

    const home = builderToolsFor({ agents, allowHost: () => true, space: 'default' })
    expect(await home.list_sources()).toBe('No sources or targets yet.')
    expect(await shop.list_sources()).not.toBe('No sources or targets yet.')
  })

  it('keeps one conversation per space', () => {
    resetBuilder('shop')
    expect(existsSync(join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'context', 'builder.shop.json'))).toBe(true)
    expect(existsSync(join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'context', 'builder.json'))).toBe(false)
    expect(readBuilder('shop').display).toEqual(readBuilder().display)
  })
})

describe('what it is told', () => {
  it('knows records, targets and the yesterday trap', () => {
    for (const word of ['records source', 'Metrics, Notes, Records', 'propose_target', 'catch up', 'list_metrics']) expect(BUILDER_PROMPT).toContain(word)
  })

  it('names no one app: it sets up any business', () => {
    const told = JSON.stringify([BUILDER_PROMPT, BUILDER_OPENING, builderTools()])
    for (const app of ['npm', 'github', 'stripe', 'umami', 'plausible']) expect(told.toLowerCase()).not.toContain(app)
  })

  it('the page accepts proposed sources and targets', () => {
    for (const s of [...contextPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)) expect(() => new Function(s)).not.toThrow()
    expect(contextPageHtml).toContain('data-approve=')
    expect(contextPageHtml).toContain('data-tapprove')
  })
})
