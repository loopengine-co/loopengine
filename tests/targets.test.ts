import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { addPoints, type MetricPoint } from '#core/context/metrics.js'
import { createTarget, deleteTarget, describeRule, periodOf, readProfile, readTargets, setProfileProject, targetView, targetViews, updateTarget, type TargetInput } from '#core/context/targets.js'
import { createContextTools } from '#core/system-tools/context.js'
import { contextPageHtml } from '#web/context-page.js'

beforeEach(() => rmSync(join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'context'), { recursive: true, force: true }))

const pt = (metric: string, day: string, value: number, kind = 'metrics'): MetricPoint => ({ metric, day, value, kind, source: 's', at: '2026-12-16T00:00:00Z' })
/** One point a day from `start`, `n` days. */
function daily(metric: string, start: string, values: number[], kind = 'metrics'): void {
  const t0 = Date.parse(`${start}T00:00:00Z`)
  addPoints(values.map((v, i) => pt(metric, new Date(t0 + i * 86_400_000).toISOString().slice(0, 10), v, kind)))
}
const weekly = (extra: TargetInput = {}) => createTarget({ name: 'Weekly downloads', metric: 'dl', period: 'week', aggregate: 'sum', direction: 'at_least', value: 7000, ...extra })

describe('periods', () => {
  it('are a day, an ISO week from Monday, or a calendar month', () => {
    expect(periodOf('day', '2026-12-16')).toEqual({ label: '2026-12-16', from: '2026-12-16', to: '2026-12-16' })
    expect(periodOf('week', '2026-12-16')).toEqual({ label: '2026-W51', from: '2026-12-14', to: '2026-12-20' })
    expect(periodOf('week', '2026-12-20')).toMatchObject({ from: '2026-12-14' })
    // 2027-01-01 is a Friday: still the last week of 2026.
    expect(periodOf('week', '2027-01-01')).toEqual({ label: '2026-W53', from: '2026-12-28', to: '2027-01-03' })
    expect(periodOf('month', '2026-02-10')).toEqual({ label: '2026-02', from: '2026-02-01', to: '2026-02-28' })
  })
})

describe('targets', () => {
  it('check what they are given, and change or lose optional fields', () => {
    expect(() => createTarget({ name: '', metric: 'dl', value: 1 })).toThrow('name')
    expect(() => createTarget({ name: 'x', metric: '', value: 1 })).toThrow('metric')
    expect(() => createTarget({ name: 'x', metric: 'dl', value: 'lots' as never })).toThrow('number')
    expect(() => createTarget({ name: 'x', metric: 'dl', value: 1, period: 'year' as never })).toThrow('period')
    expect(() => createTarget({ name: 'x', metric: 'dl', value: 1, goalId: '../x' })).toThrow('goal')
    const t = weekly({ unit: 'downloads', note: 'for the launch', goalId: 'g-abc' })
    expect(t).toMatchObject({ period: 'week', aggregate: 'sum', direction: 'at_least', value: 7000, unit: 'downloads', goalId: 'g-abc' })
    const u = updateTarget(t.id, { value: 8000, note: null })!
    expect(u).toMatchObject({ id: t.id, value: 8000, unit: 'downloads', createdAt: t.createdAt })
    expect(u.note).toBeUndefined()
    expect(updateTarget('tg_none', { value: 1 })).toBeUndefined()
    expect(deleteTarget(t.id)).toBe(true)
    expect(readTargets()).toHaveLength(0)
  })

  it('say their rule in words', () => {
    expect(describeRule({ direction: 'at_most', value: 300, unit: '$', period: 'month', aggregate: 'sum' })).toBe('at most $300 a month (total)')
    expect(describeRule({ direction: 'at_least', value: 10000, unit: 'downloads', period: 'week', aggregate: 'sum' })).toBe('at least 10,000 downloads a week (total)')
  })
})

describe('a target’s status', () => {
  it('projects this week from the days so far and the forecast', () => {
    // Four weeks at 1,000 a day, then Monday to Wednesday of the week of 14 Dec.
    daily('dl', '2026-11-16', Array(28).fill(1000))
    daily('dl', '2026-12-14', [1000, 1000, 1000])
    const v = targetView(weekly())
    expect(v.current).toMatchObject({ period: '2026-W51', toDate: 3000, daysWithData: 3, daysInPeriod: 7, projected: 7000 })
    expect(v.last).toEqual({ period: '2026-W50', value: 7000, met: true })
    expect(v.status).toBe('on_track')
    expect(v.margin).toBe(0)
    // 8,000: last week's 7,000 missed it too.
    expect(targetView(weekly({ value: 8000 })).status).toBe('off_track')
  })

  it('is off track when the projection and the last period both miss', () => {
    daily('dl', '2026-11-16', Array(31).fill(500))
    expect(targetView(weekly()).status).toBe('off_track')
  })

  it('judges a budget the other way, by average or last value too', () => {
    daily('spend', '2026-11-01', Array(30).fill(12))
    const budget = createTarget({ name: 'Cloud', metric: 'spend', period: 'month', aggregate: 'sum', direction: 'at_most', value: 300, unit: '$' })
    // November is complete: 360 > 300.
    expect(targetView(budget, undefined, '2026-11-30')).toMatchObject({ status: 'at_risk', current: { toDate: 360, projected: 360 }, margin: -60 })
    const avg = createTarget({ name: 'Avg', metric: 'spend', period: 'week', aggregate: 'average', direction: 'at_most', value: 15 })
    expect(targetView(avg).status).toBe('on_track')
    const last = createTarget({ name: 'Last', metric: 'spend', period: 'week', aggregate: 'last', direction: 'at_least', value: 12 })
    expect(targetView(last).status).toBe('on_track')
  })

  it('has no data without points, and carries the pace with under a week of history', () => {
    expect(targetView(weekly()).status).toBe('no_data')
    daily('dl', '2026-12-14', [1200, 1200])
    expect(targetView(weekly()).current).toMatchObject({ toDate: 2400, projected: 8400 })
  })

  it('lists the worst first, leaving out kinds a reader can’t see', () => {
    daily('dl', '2026-11-16', Array(31).fill(500))
    daily('revenue', '2026-11-16', Array(31).fill(10), 'sales')
    weekly({ name: 'Downloads' })
    createTarget({ name: 'Revenue', metric: 'revenue', period: 'week', aggregate: 'sum', direction: 'at_least', value: 1 })
    createTarget({ name: 'Later', metric: 'not-yet', period: 'week', aggregate: 'sum', direction: 'at_least', value: 1 })
    expect(targetViews().map((t) => [t.name, t.status])).toEqual([['Downloads', 'off_track'], ['Revenue', 'on_track'], ['Later', 'no_data']])
    expect(targetViews(new Set(['metrics'])).map((t) => t.name)).toEqual(['Downloads', 'Later'])
  })
})

describe('the profile and the agents’ tool', () => {
  it('reads the Goals page’s About your business, and gives agents targets with status', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'le-profile-'))
    mkdirSync(join(dir, 'goals'))
    writeFileSync(join(dir, 'goals', 'about.json'), JSON.stringify({ about: 'Open-source agent runtime; Cloud hosting.', businessKind: 'saas' }))
    setProfileProject(dir)
    try {
      expect(readProfile()).toEqual({ about: 'Open-source agent runtime; Cloud hosting.', businessKind: 'saas' })
      daily('dl', '2026-11-16', Array(31).fill(500))
      weekly()
      const tool = createContextTools('chief', { read: ['metrics'] }).find((t) => t.name === 'system_context_targets')!
      const out = JSON.parse(String(await tool.execute({} as never, {} as never)))
      expect(out.profile.businessKind).toBe('saas')
      expect(out.targets[0]).toMatchObject({ name: 'Weekly downloads', status: 'off_track', rule: 'at least 7,000 a week (total)' })
    } finally {
      setProfileProject(process.cwd())
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('Context page', () => {
  it('has Plans with a section per kind, and the profile on Overview', () => {
    const scripts = [...contextPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)
    for (const s of scripts) expect(() => new Function(s)).not.toThrow()
    expect(contextPageHtml).toContain('data-view="plans"')
    expect(contextPageHtml).toContain('id="cx-sec-profile"')
    // A section each: targets, then the four kinds of plan.
    for (const kind of ["'cx-sec-targets'", "['project', 'Projects'", "['deadline', 'Deadlines'", "['commitment', 'Commitments'", "['decision', 'Decisions'"]) expect(contextPageHtml).toContain(kind)
    expect(contextPageHtml).toContain("'/context/profile'")
    expect(contextPageHtml).toContain('id="cxTarget"')
  })
})
