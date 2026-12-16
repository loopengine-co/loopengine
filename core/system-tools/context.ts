// The tools every agent gets for the workspace's shared context: write a
// note and search the notes (core/context-store.ts), and query and
// forecast the metrics its sources keep (core/metrics-store.ts), and read
// the workspace's profile and targets with their status (core/targets.ts). Bound to
// the calling agent: its notes carry its name as their source, and it
// reads and writes only the kinds its config allows (AgentConfig.context).
import type { AgentConfig, ToolDefinition } from '../agent-config.js'
import { addNote, ContextError, searchNotes } from '../context-store.js'
import { forecastSeries, listMetrics, querySeries } from '../metrics-store.js'
import { periodOf, readProfile, targetViews } from '../targets.js'

type Scope = Exclude<AgentConfig['context'], false | undefined>

/** The kinds a list allows; undefined (or "*") = every kind. */
function kinds(list: string[] | undefined): Set<string> | undefined {
  if (!list || list.includes('*')) return undefined
  return new Set(list.map((k) => k.trim().toLowerCase()))
}

export function createContextTools(agentName: string, scope: Scope = {}): ToolDefinition[] {
  const readable = kinds(scope.read)
  const writable = kinds(scope.write)
  const listed = (s: Set<string> | undefined) => (s ? [...s].join(', ') : 'any')
  const ok = (value: unknown) => JSON.stringify(value)
  const fail = (err: unknown) => {
    if (err instanceof ContextError) return JSON.stringify({ error: err.message })
    throw err
  }
  return [
    {
      name: 'system_context_note',
      description:
        "Add a note to the workspace's shared context, which every agent and the people in this workspace can read. " +
        'A note is one short, dated fact or summary (under 1000 characters), not raw data: e.g. kind "metrics", "420 visits; top referrer x.com; 2 sign-ups (1 from hn)". ' +
        'Tag what it is about (about: ["campaign:hn-launch", "release:0.5.84"]) so it can be found and linked later. ' +
        `Kinds you may write: ${listed(writable)}. Never include personal details (names, emails) of customers or users.`,
      input_schema: {
        type: 'object',
        properties: {
          kind: { type: 'string', description: 'A short lowercase word: metrics, release, posted, feedback, decision…' },
          text: { type: 'string', description: 'The note: one fact or summary, with numbers where there are some.' },
          about: { type: 'array', items: { type: 'string' }, description: 'Tags like "campaign:hn-launch", "release:0.5.84", "channel:x" (up to 10).' },
          date: { type: 'string', description: 'The day it is about, YYYY-MM-DD (default: today in the workspace).' },
          link: { type: 'string', description: 'Where the detail is (http/https URL), optional.' },
        },
        required: ['kind', 'text'],
      },
      execute: async (input) => {
        try {
          const kind = String((input as { kind?: unknown }).kind ?? '').trim().toLowerCase()
          if (writable && !writable.has(kind)) throw new ContextError(`this agent may write only these kinds: ${listed(writable)}`)
          return ok({ added: addNote(input as Record<string, unknown> as never, agentName) })
        } catch (err) {
          return fail(err)
        }
      },
    },
    {
      name: 'system_context_search',
      description:
        "Search the workspace's shared context: dated notes written by agents (and people) about what happened — numbers, releases, posts, feedback, finished runs. " +
        'Use it before reporting or deciding, to compare with earlier days and see what others noted. Newest first. ' +
        `Kinds you can read: ${listed(readable)}.`,
      input_schema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Words that must all appear in the note or its tags.' },
          kind: { type: 'string', description: 'Only notes of this kind.' },
          about: { type: 'string', description: 'Only notes with this tag, or tags starting with it when it ends in ":" (e.g. "campaign:").' },
          from: { type: 'string', description: 'From this day, YYYY-MM-DD.' },
          to: { type: 'string', description: 'Up to this day, YYYY-MM-DD.' },
          limit: { type: 'number', description: 'How many (default 20, at most 100).' },
        },
      },
      execute: async (input) => {
        const q = input as Record<string, unknown>
        const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
        const notes = searchNotes({ query: str(q.query), kind: str(q.kind), about: str(q.about), from: str(q.from), to: str(q.to), limit: Number(q.limit) || undefined }, readable)
        return ok({ count: notes.length, notes })
      },
    },
    {
      name: 'system_metrics',
      description:
        "The workspace's metrics: daily numbers its sources keep (downloads, visits, sign-ups, revenue…), with history the apps themselves may no longer have. " +
        'Without a metric: the list, each with its latest value and how many days it has. With one: its daily values over a range, totals, min and max, and the last days against the same number before them. ' +
        'Use it for trends and comparisons instead of reading numbers out of notes. ' +
        `Kinds you can read: ${listed(readable)}.`,
      input_schema: {
        type: 'object',
        properties: {
          metric: { type: 'string', description: 'Its exact name from the list, e.g. "npm downloads · downloads".' },
          from: { type: 'string', description: 'From this day, YYYY-MM-DD.' },
          to: { type: 'string', description: 'Up to this day, YYYY-MM-DD.' },
          part: { type: 'string', description: 'For a metric with parts (a breakdown): one part, or "*" for each part\'s total over the range.' },
          compare_days: { type: 'number', description: 'How many recent days to compare with the same number before them (default 7).' },
          group: { type: 'string', enum: ['week', 'month'], description: 'Also total the values by week (Monday to Sunday) or month, computed exactly: use it instead of adding days up yourself.' },
        },
      },
      execute: async (input) => {
        const q = input as Record<string, unknown>
        const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
        const metric = str(q.metric)
        if (!metric) {
          const list = listMetrics(readable)
          return ok(list.length ? { metrics: list } : { metrics: [], hint: 'No metrics yet: numbers sources on the Context page keep them.' })
        }
        const compareDays = Math.min(Math.max(Math.floor(Number(q.compare_days) || 7), 1), 90)
        const series = querySeries({ metric, from: str(q.from), to: str(q.to), part: str(q.part) }, readable, compareDays)
        if (!series) return ok({ error: `no metric named "${metric}" that you can read; call system_metrics without a metric for the list` })
        const group = q.group === 'week' || q.group === 'month' ? q.group : undefined
        const totals = group
          ? Object.values(
              series.points.reduce<Record<string, { period: string; from: string; to: string; days: number; total: number }>>((acc, p) => {
                const per = periodOf(group, p.day)
                acc[per.label] ??= { period: per.label, from: per.from, to: per.to, days: 0, total: 0 }
                acc[per.label]!.days++
                acc[per.label]!.total = Math.round((acc[per.label]!.total + p.value) * 100) / 100
                return acc
              }, {}),
            )
          : undefined
        // The newest 120 days at most; the stats cover the whole range.
        return ok({ ...series, points: series.points.slice(-120), ...(totals ? { totals } : {}) })
      },
    },
    {
      name: 'system_metrics_forecast',
      description:
        "A computed forecast for a metric: a straight-line trend over its last 8 weeks at most, plus its usual weekday pattern, with an 80% range for each day and for the total. " +
        'Use it for any prediction instead of estimating yourself, then explain it and say what could break it (a launch, a campaign, an outage). Needs 7 days of history.',
      input_schema: {
        type: 'object',
        properties: {
          metric: { type: 'string', description: 'Its exact name, from system_metrics.' },
          days: { type: 'number', description: 'How many days ahead (1 to 90, default 30).' },
          part: { type: 'string', description: 'One part of a metric with parts.' },
        },
        required: ['metric'],
      },
      execute: async (input) => {
        const q = input as Record<string, unknown>
        const metric = String(q.metric ?? '').trim()
        const part = typeof q.part === 'string' && q.part.trim() && q.part !== '*' ? q.part.trim() : undefined
        const series = querySeries({ metric, ...(part ? { part } : {}) }, readable)
        if (!series) return ok({ error: `no metric named "${metric}" that you can read` })
        const days = Math.min(Math.max(Math.floor(Number(q.days) || 30), 1), 90)
        const forecast = forecastSeries(metric, series.points, days)
        return ok(forecast ?? { error: `"${metric}" has ${series.points.length} days of history; a forecast needs 7` })
      },
    },
    {
      name: 'system_targets',
      description:
        "What the business is (its profile) and what good looks like: each target — a metric at least or at most a value a day, week or month, budgets included — with its status computed from the metrics: " +
        'the period so far, projected to its end, the last full period, and on_track, at_risk (the projection misses), off_track (the projection and the last period both miss) or no_data. Worst first. ' +
        'Start any review or report here: a problem is a gap to a target.',
      input_schema: { type: 'object', properties: {} },
      execute: async () => {
        const profile = readProfile()
        const targets = targetViews(readable)
        return ok({
          profile: profile.about ? profile : { about: '', hint: 'No profile yet: the person writes it on the Goals page (About your business).' },
          targets: targets.length ? targets : [],
          ...(targets.length ? {} : { hint: 'No targets yet: people set them on the Context page, Targets.' }),
        })
      },
    },
  ]
}
