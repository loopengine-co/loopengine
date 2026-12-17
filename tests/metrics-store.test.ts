import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { addPoints, deleteMetric, forecastSeries, listMetrics, pointsFromValue, querySeries, readPoints, type MetricPoint } from '#core/context/metrics.js'
import { createSource, runSource } from '#core/context/sources.js'
import { createContextTools } from '#core/system-tools/context.js'
import { contextPageHtml } from '#web/context-page.js'

let server: Server
let base = ''
beforeAll(async () => {
  server = createServer((_req, res) =>
    res.writeHead(200, { 'content-type': 'application/json' }).end(
      JSON.stringify({
        downloads: 84,
        bySource: { hn: 3, direct: 1 },
        range: [{ day: '2026-12-13', downloads: 10 }, { day: '2026-12-14', downloads: 12 }],
        referrers: [{ referrer: 'news.ycombinator.com', count: 40, uniques: 30 }, { referrer: 'google.com', count: 9, uniques: 8 }],
      }),
    ),
  )
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => new Promise<void>((r) => server.close(() => r())))
beforeEach(() => rmSync(join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'context'), { recursive: true, force: true }))

const pt = (metric: string, day: string, value: number, extra: Partial<MetricPoint> = {}): MetricPoint => ({ metric, day, value, kind: 'metrics', source: 'src', at: '2026-12-16T00:00:00Z', ...extra })
function days(n: number, f: (i: number) => number, start = '2026-11-01'): { day: string; value: number }[] {
  const t0 = Date.parse(`${start}T00:00:00Z`)
  return Array.from({ length: n }, (_, i) => ({ day: new Date(t0 + i * 86_400_000).toISOString().slice(0, 10), value: f(i) }))
}

describe('points from an answer', () => {
  it('reads numbers, maps of numbers, dated rows and breakdown rows', () => {
    expect(pointsFromValue('npm · downloads', 84, '2026-12-15')).toEqual([{ metric: 'npm · downloads', day: '2026-12-15', value: 84 }])
    expect(pointsFromValue('x', '12.5', '2026-12-15')).toEqual([{ metric: 'x', day: '2026-12-15', value: 12.5 }])
    expect(pointsFromValue('x', 'n/a', '2026-12-15')).toEqual([])
    expect(pointsFromValue('sign-ups', { hn: 3, direct: 1, note: 'x' }, '2026-12-15')).toEqual([
      { metric: 'sign-ups', day: '2026-12-15', value: 3, part: 'hn' },
      { metric: 'sign-ups', day: '2026-12-15', value: 1, part: 'direct' },
    ])
    // History: each dated row on its own day (GitHub's timestamps too).
    expect(pointsFromValue('npm · range', [{ day: '2026-12-13', downloads: 10 }, { timestamp: 'x' }], '2026-12-15')).toEqual([{ metric: 'npm · range · downloads', day: '2026-12-13', value: 10 }])
    expect(pointsFromValue('views', [{ timestamp: '2026-12-01T00:00:00Z', count: 5, uniques: 2 }], '2026-12-15')).toEqual([
      { metric: 'views · count', day: '2026-12-01', value: 5 },
      { metric: 'views · uniques', day: '2026-12-01', value: 2 },
    ])
    expect(pointsFromValue('npm · downloads', [{ day: '2026-12-13', downloads: 10 }], '2026-12-15')).toEqual([{ metric: 'npm · downloads', day: '2026-12-13', value: 10 }])
    expect(pointsFromValue('referrers', [{ referrer: 'google.com', count: 9 }], '2026-12-15')).toEqual([{ metric: 'referrers · count', day: '2026-12-15', value: 9, part: 'google.com' }])
  })

  it('keeps a numbers source’s points when it runs, and none for a findings source', async () => {
    const s = createSource({ name: 'npm', url: base, fields: [{ path: 'downloads', label: 'downloads' }, { path: 'range', label: 'daily' }, { path: 'referrers', label: 'referrers' }, { path: 'bySource', label: 'sign-ups' }] })
    await runSource(s.id, () => undefined, new Date('2026-12-16T02:00:00Z'))
    const names = listMetrics().map((m) => m.metric)
    expect(names).toEqual(['npm · daily · downloads', 'npm · downloads', 'npm · referrers · count', 'npm · referrers · uniques', 'npm · sign-ups'])
    expect(querySeries({ metric: 'npm · daily · downloads' })!.points).toEqual([{ day: '2026-12-13', value: 10 }, { day: '2026-12-14', value: 12 }])
    const d = createSource({ name: 'digest', url: `${base}/d`, mode: 'digest', lookFor: 'what stands out here' })
    await runSource(d.id, () => undefined, new Date(), async () => 'found')
    expect(listMetrics().some((m) => m.source === 'digest')).toBe(false)
  })
})

describe('the metrics store', () => {
  it('keeps the latest value for a day, sums parts when a metric has no total, and removes a metric', () => {
    addPoints([pt('a', '2026-12-14', 1), pt('a', '2026-12-14', 5), pt('a', '2026-12-15', 7)])
    addPoints([pt('b', '2026-12-15', 3, { part: 'hn' }), pt('b', '2026-12-15', 2, { part: 'x' })])
    expect(querySeries({ metric: 'a' })!.points).toEqual([{ day: '2026-12-14', value: 5 }, { day: '2026-12-15', value: 7 }])
    expect(querySeries({ metric: 'b' })!.points).toEqual([{ day: '2026-12-15', value: 5 }])
    expect(querySeries({ metric: 'b', part: '*' })!.parts).toEqual([{ part: 'hn', total: 3 }, { part: 'x', total: 2 }])
    expect(querySeries({ metric: 'b', part: 'x' })!.points).toEqual([{ day: '2026-12-15', value: 2 }])
    expect(listMetrics().find((m) => m.metric === 'b')).toMatchObject({ parts: 2, latest: { day: '2026-12-15', value: 5 } })
    expect(deleteMetric('a')).toBe(2)
    expect(readPoints().map((p) => p.metric)).toEqual(['b', 'b'])
  })

  it('compares the last days with the ones before, and hides kinds an agent can’t read', () => {
    addPoints(days(14, (i) => (i < 7 ? 10 : 15)).map((p) => pt('visits', p.day, p.value)))
    addPoints([pt('revenue', '2026-12-01', 900, { kind: 'sales' })])
    expect(querySeries({ metric: 'visits' })!.stats).toMatchObject({ days: 14, total: 175, change: { days: 7, recent: 105, before: 70, percent: 50 } })
    expect(listMetrics(new Set(['metrics']), 30).map((m) => m.metric)).toEqual(['visits'])
    expect(listMetrics(undefined, 3).find((m) => m.metric === 'visits')!.recent).toHaveLength(3)
    expect(querySeries({ metric: 'revenue' }, new Set(['metrics']))).toBeUndefined()
  })
})

describe('forecasts', () => {
  it('continue a straight line, within a range', () => {
    const f = forecastSeries('m', days(28, (i) => 100 + 2 * i), 7)!
    expect(f.basis).toBe(28)
    expect(f.daily[0]).toMatchObject({ day: '2026-11-29', value: 156 })
    expect(f.daily[6]!.value).toBe(168)
    expect(f.total.value).toBe(1134)
    expect(f.daily[0]!.low).toBeLessThanOrEqual(156)
  })

  it('learn a weekday pattern from two weeks or more', () => {
    // Weekends at 20, weekdays at 100 (2026-11-01 is a Sunday).
    const f = forecastSeries('m', days(28, (i) => ([0, 6].includes(i % 7) ? 20 : 100)), 7)!
    expect(f.method).toContain('weekday')
    const byDay = Object.fromEntries(f.daily.map((p) => [new Date(`${p.day}T00:00:00Z`).getUTCDay(), p.value]))
    expect(byDay[0]).toBeLessThan(40)
    expect(byDay[3]).toBeGreaterThan(80)
  })

  it('need a week of history, never go below zero for counts, and say what they rest on', () => {
    expect(forecastSeries('m', days(6, () => 1), 7)).toBeUndefined()
    const f = forecastSeries('m', days(10, (i) => Math.max(0, 50 - 6 * i)), 14)!
    expect(Math.min(...f.daily.map((p) => p.low))).toBe(0)
    expect(f.caution).toContain('only 10 days')
  })
})

describe('agents’ metrics tools', () => {
  it('list, query and forecast within the agent’s kinds', async () => {
    addPoints(days(21, (i) => 10 + i).map((p) => pt('visits', p.day, p.value)))
    addPoints([pt('revenue', '2026-12-01', 900, { kind: 'sales' })])
    const tools = Object.fromEntries(createContextTools('growth', { read: ['metrics'] }).map((t) => [t.name, t]))
    const run = async (name: string, input: Record<string, unknown>) => JSON.parse(String(await tools[name]!.execute(input as never, {} as never)))
    expect((await run('system_context_metrics', {})).metrics.map((m: { metric: string }) => m.metric)).toEqual(['visits'])
    const series = await run('system_context_metrics', { metric: 'visits', compare_days: 7 })
    expect(series.stats.change).toMatchObject({ recent: 189, before: 140 })
    expect((await run('system_context_metrics', { metric: 'revenue' })).error).toContain('no metric')
    // 2026-11-01 is a Sunday: its own week, then two whole weeks.
    expect((await run('system_context_metrics', { metric: 'visits', group: 'week' })).totals).toEqual([
      { period: '2026-W44', from: '2026-10-26', to: '2026-11-01', days: 1, total: 10 },
      { period: '2026-W45', from: '2026-11-02', to: '2026-11-08', days: 7, total: 98 },
      { period: '2026-W46', from: '2026-11-09', to: '2026-11-15', days: 7, total: 147 },
      { period: '2026-W47', from: '2026-11-16', to: '2026-11-22', days: 6, total: 165 },
    ])
    const f = await run('system_context_metrics_forecast', { metric: 'visits', days: 3 })
    expect(f.daily.map((p: { value: number }) => p.value)).toEqual([31, 32, 33])
    expect((await run('system_context_metrics_forecast', { metric: 'nope' })).error).toBeTruthy()
  })
})

describe('Context page', () => {
  it('has a Metrics section under Live Data with forecast and delete', () => {
    const scripts = [...contextPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)
    for (const s of scripts) expect(() => new Function(s)).not.toThrow()
    expect(contextPageHtml).toContain('data-view="data"')
    expect(contextPageHtml).toContain('id="cx-sec-metrics"')
    expect(contextPageHtml).toContain('/context/metrics/forecast')
    expect(contextPageHtml).toContain('/context/metrics?metric=')
  })
})
