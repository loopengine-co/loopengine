// Coverage: how much of the business the context covers, area by area
// (core/business-areas.ts). Six places to keep context don't make it
// complete; each area having something does. For each area: who owns it,
// the sources that bring in its metrics, notes and data, the checks and
// targets on it, its plans and its documents — and what's missing.
// Context Builder works through the gaps; an area that doesn't apply to
// the business is marked so and left out.
//
// A source's area is the one set on it, else guessed from its name and
// address (shown as a guess); a check's and a target's come from their
// source. The areas marked not relevant are in context/coverage.json.
import { AREAS, checkArea, guessArea, type AreaId } from './business-areas.js'
import { readChecks } from './checks.js'
import { readList, writeList } from './context-lists.js'
import { readSources, type ContextSource } from './context-sources.js'
import { readLibrary } from './library.js'
import { readPoints } from './metrics-store.js'
import { readPeople } from './people.js'
import { readPlans } from './plans.js'
import { readTargets } from './targets.js'

export type CoverageLevel = 'covered' | 'partial' | 'missing' | 'not_relevant'

export interface AreaCoverage {
  id: AreaId
  label: string
  hint: string
  level: CoverageLevel
  owners: string[]
  sources: { id: string; name: string; feeds: 'metrics' | 'notes' | 'data'; guessed?: boolean }[]
  checks: number
  targets: number
  plans: number
  documents: number
  /** What it lacks, in words, most important first. */
  gaps: string[]
}

const FILE = 'coverage.json'

export function readNotRelevant(): AreaId[] {
  return readList<string>(FILE).filter((a): a is AreaId => AREAS.some((x) => x.id === a))
}

export function setNotRelevant(areas: unknown): AreaId[] {
  if (!Array.isArray(areas)) throw new Error('areas must be a list')
  const list = [...new Set(areas.map(checkArea).filter((a): a is AreaId => Boolean(a)))]
  writeList(FILE, list)
  return list
}

/** A source's area: set, or guessed. */
export function areaOfSource(s: ContextSource): { area?: AreaId; guessed?: boolean } {
  if (s.area) return { area: s.area }
  const guess = guessArea(`${s.name} ${s.url} ${s.noteKind} ${s.lookFor ?? ''}`)
  return guess ? { area: guess, guessed: true } : {}
}

const FEEDS = { fields: 'metrics', digest: 'notes', records: 'data' } as const

export function coverage(): AreaCoverage[] {
  const sources = readSources().filter((s) => !s.draft)
  const sourceArea = new Map(sources.map((s) => [s.id, areaOfSource(s)]))
  // A metric's area is its source's: points carry the source's name.
  const checks = readChecks().filter((c) => !c.draft)
  const byName = new Map([...sources.map((s) => [s.name, sourceArea.get(s.id)?.area] as const), ...checks.map((c) => [c.name, sourceArea.get(c.sourceId)?.area] as const)])
  const metricArea = new Map<string, AreaId | undefined>()
  for (const p of readPoints()) if (!metricArea.has(p.metric)) metricArea.set(p.metric, byName.get(p.source))
  const targets = readTargets().filter((t) => !t.draft)
  const plans = readPlans().filter((p) => !p.draft && p.status === 'open')
  const docs = readLibrary()
  const people = readPeople()
  const skipped = new Set(readNotRelevant())
  return AREAS.map((a) => {
    const mine = sources.filter((s) => sourceArea.get(s.id)?.area === a.id)
    const owners = people.filter((p) => p.areas.includes(a.id)).map((p) => p.name)
    const view: AreaCoverage = {
      id: a.id,
      label: a.label,
      hint: a.hint,
      level: 'missing',
      owners,
      sources: mine.map((s) => ({ id: s.id, name: s.name, feeds: FEEDS[s.mode ?? 'fields'], ...(sourceArea.get(s.id)?.guessed ? { guessed: true } : {}) })),
      checks: checks.filter((c) => sourceArea.get(c.sourceId)?.area === a.id).length,
      targets: targets.filter((t) => metricArea.get(t.metric) === a.id).length,
      plans: plans.filter((p) => p.area === a.id).length,
      documents: docs.filter((d) => d.area === a.id).length,
      gaps: [],
    }
    if (skipped.has(a.id)) return { ...view, level: 'not_relevant' }
    const numbers = view.sources.some((s) => s.feeds !== 'notes')
    if (!numbers) view.gaps.push(`nothing brings in its numbers or rows (${a.hint})`)
    if (!owners.length) view.gaps.push('no one owns it')
    if (numbers && !view.targets) view.gaps.push('no target says what good is')
    if (a.id === 'money' && !view.checks) view.gaps.push('no check looks for money leaking')
    const has = numbers || view.sources.length > 0 || view.documents > 0 || view.plans > 0
    view.level = !has ? 'missing' : view.gaps.length ? 'partial' : 'covered'
    return view
  })
}
