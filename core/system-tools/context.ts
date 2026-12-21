// The tools every agent gets for the workspace's shared context: write a
// note and search the notes (core/context/notes.ts), and query and
// forecast the metrics its sources keep (core/context/metrics.ts), and read
// the workspace's profile and targets with their status (core/context/targets.ts),
// query an app's rows live (core/context/records.ts), and read optional team
// owners (core/context/people.ts), the plans (core/context/plans.ts), and the
// documents (core/context/library.ts). In a context scope, "people" (or "about")
// opens the team, "plans" the plans, and a document's tag the document. Bound to
// the calling agent: its notes carry its name as their source, and it
// reads and writes only the kinds its config allows (AgentConfig.context).
import type { AgentConfig, ToolDefinition } from '../agent-config.js'
import { getAgentSpace, matchesSpace } from '../spaces.js'
import { addNote, ContextError, isSensitiveItem, isSensitiveTag, normalizeKind, scopeKinds, searchNotes } from '../context/notes.js'
import { scopeAllowsSensitive } from '../context/access.js'
import { forecastSeries, listMetrics, querySeries } from '../context/metrics.js'
import { periodOf, readProfile, targetViews } from '../context/targets.js'
import { readSources, sourceRows } from '../context/sources.js'
import { defaultRange, describeRows, pick, queryRows, type RecordQuery } from '../context/records.js'
import { AREAS } from '../context/areas.js'
import { readDoc, readLibrary, searchLibrary } from '../context/library.js'
import { readPeople } from '../context/people.js'
import { createPlan, PLAN_TYPES, planViews, readPlans } from '../context/plans.js'

type Scope = Exclude<AgentConfig['context'], false | undefined>

export interface ContextToolsOptions {
  /** Only include tools this agent's scope permits and that have data to read
   * (or are explicitly named in `namedText` / already in `usedTools`). Keeps
   * empty workspaces and narrow-scope agents from sending 11 tool schemas on
   * every model call. */
  activeOnly?: boolean
  /** Prompt / user message / workflow instructions text; context tools named
   * here are kept when the agent's scope allows them. */
  namedText?: string
  /** Tool names already used in the conversation or listed in onlyTools. */
  usedTools?: Set<string>
}

/** The words a list allows; undefined (or "*") = every kind (scopeKinds). */
function kinds(list: string[] | undefined): Set<string> | undefined {
  if (!list || list.includes('*')) return undefined
  return scopeKinds(list)
}

export function createContextTools(agentName: string, scope: Scope = {}, options: ContextToolsOptions = {}): ToolDefinition[] {
  const readable = kinds(scope.read)
  const writable = kinds(scope.write)
  const allowSensitive = scopeAllowsSensitive(scope)
  const agentSpace = () => getAgentSpace(agentName)
  const listed = (s: Set<string> | undefined) => (s ? [...s].join(', ') : 'any')
  const ok = (value: unknown) => JSON.stringify(value)
  const fail = (err: unknown) => {
    if (err instanceof ContextError) return JSON.stringify({ error: err.message })
    throw err
  }
  const all: ToolDefinition[] = [
    {
      name: 'system_context_note',
      description:
        "Add a note to the workspace's shared context, which every agent and the people in this workspace can read. " +
        'A note is one short, dated fact or summary in words (under 1000 characters), not raw data: e.g. kind "report", "420 visits; top referrer x.com; 2 sign-ups (1 from hn)". ' +
        "The numbers themselves are the workspace's metrics (system_context_metrics), kept by its sources: read them there rather than noting them again, and before calling a number a drop, check it isn't a day the app hasn't filled in yet. " +
        'Say what it is about (about: ["campaign:hn-launch", "release:0.5.84"]) so it can be found and linked later. ' +
        `Kinds you may write: ${listed(writable)}. Never include personal details (names, emails) of customers or users.`,
      input_schema: {
        type: 'object',
        properties: {
          kind: { type: 'string', description: 'Its tag, a short lowercase word: report, release, posted, feedback, decision… (metrics and insight are saved as report)' },
          text: { type: 'string', description: 'The note: one fact or summary, with numbers where there are some.' },
          about: { type: 'array', items: { type: 'string' }, description: 'Tags like "campaign:hn-launch", "release:0.5.84", "channel:x" (up to 10).' },
          date: { type: 'string', description: 'The day it is about, YYYY-MM-DD (default: today in the workspace).' },
          link: { type: 'string', description: 'Where the detail is (http/https URL), optional.' },
        },
        required: ['kind', 'text'],
      },
      execute: async (input) => {
        try {
          const raw = input as { kind?: unknown; sensitive?: unknown }
          const kind = normalizeKind(raw.kind)
          if (writable && !writable.has(kind)) throw new ContextError(`this agent may write only these kinds: ${listed(writable)}`)
          if (!allowSensitive && (raw.sensitive === true || isSensitiveTag(kind))) {
            throw new ContextError('this agent has Standard access and may not write Sensitive notes')
          }
          return ok({ added: addNote({ ...(input as Record<string, unknown>), space: agentSpace() } as never, agentName) })
        } catch (err) {
          return fail(err)
        }
      },
    },
    {
      name: 'system_context_search',
      description:
        "Search the workspace's shared context notes: dated notes written by agents (and people) about what happened — numbers, releases, posts, feedback, finished runs. " +
        'Use it before reporting or deciding, to compare with earlier days and see what others noted. Newest first. ' +
        'For other workspace context use the sibling system_context_* tools (system_context_targets, system_context_metrics, system_context_records, system_context_plans, system_context_documents, system_context_people). ' +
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
        const notes = searchNotes({ query: str(q.query), kind: str(q.kind), about: str(q.about), from: str(q.from), to: str(q.to), limit: Number(q.limit) || undefined, space: agentSpace() }, readable, allowSensitive)
        return ok({ count: notes.length, notes })
      },
    },
    {
      name: 'system_context_metrics',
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
          const list = listMetrics(readable, undefined, allowSensitive)
          return ok(list.length ? { metrics: list } : { metrics: [], hint: 'No metrics yet: metrics sources on the Context page keep them.' })
        }
        const compareDays = Math.min(Math.max(Math.floor(Number(q.compare_days) || 7), 1), 90)
        const series = querySeries({ metric, from: str(q.from), to: str(q.to), part: str(q.part) }, readable, compareDays, allowSensitive)
        if (!series) return ok({ error: `no metric named "${metric}" that you can read; call system_context_metrics without a metric for the list` })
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
      name: 'system_context_metrics_forecast',
      description:
        "A computed forecast for a metric: a straight-line trend over its last 8 weeks at most, plus its usual weekday pattern, with an 80% range for each day and for the total. " +
        'Use it for any prediction instead of estimating yourself, then explain it and say what could break it (a launch, a campaign, an outage). Needs 7 days of history.',
      input_schema: {
        type: 'object',
        properties: {
          metric: { type: 'string', description: 'Its exact name, from system_context_metrics.' },
          days: { type: 'number', description: 'How many days ahead (1 to 90, default 30).' },
          part: { type: 'string', description: 'One part of a metric with parts.' },
        },
        required: ['metric'],
      },
      execute: async (input) => {
        const q = input as Record<string, unknown>
        const metric = String(q.metric ?? '').trim()
        const part = typeof q.part === 'string' && q.part.trim() && q.part !== '*' ? q.part.trim() : undefined
        const series = querySeries({ metric, ...(part ? { part } : {}) }, readable, 7, allowSensitive)
        if (!series) return ok({ error: `no metric named "${metric}" that you can read` })
        const days = Math.min(Math.max(Math.floor(Number(q.days) || 30), 1), 90)
        const forecast = forecastSeries(metric, series.points, days)
        return ok(forecast ?? { error: `"${metric}" has ${series.points.length} days of history; a forecast needs 7` })
      },
    },
    {
      name: 'system_context_records',
      untrusted: true,
      description:
        "Ask questions of a business system's records — payments, invoices, subscriptions, seats, tickets, tasks — read live from the records sources set up on the Context page (or an uploaded file), and answered exactly here: you get the answer and a few rows as evidence, not every row, and nothing is kept. " +
        'Without a source: the list of records sources. With a source and nothing to ask: its fields, with samples. Then ask with where (filters), measure (count, sum, avg, min, max of a field), group_by, duplicates_by, sort and limit. ' +
        'Use it for totals, breakdowns and checks (duplicate payments, unused seats, overdue items) instead of reasoning over raw data. ' +
        `Kinds you can read: ${listed(readable)}.`,
      input_schema: {
        type: 'object',
        properties: {
          source: { type: 'string', description: 'A records source, by name or id.' },
          from: { type: 'string', description: 'For an API that takes dates: from this day, YYYY-MM-DD (default: 30 days ago).' },
          to: { type: 'string', description: 'Up to this day, YYYY-MM-DD (default: today).' },
          where: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                field: { type: 'string', description: 'A field, e.g. "amount" or "customer.email" (dots for nested).' },
                op: { type: 'string', enum: ['=', '!=', '>', '>=', '<', '<=', 'contains', 'empty', 'not_empty', 'older_than_days', 'within_days'] },
                value: { description: 'What to compare with; for older_than_days and within_days, a number of days.' },
              },
              required: ['field', 'op'],
            },
          },
          measure: { type: 'object', properties: { op: { type: 'string', enum: ['count', 'sum', 'avg', 'min', 'max'] }, field: { type: 'string' } }, required: ['op'] },
          group_by: { description: 'A field, or a list of fields: one result per group, largest first.' },
          duplicates_by: { type: 'array', items: { type: 'string' }, description: 'Rows sharing all these fields, more than one each (e.g. ["vendor", "amount", "date"]).' },
          sort: { type: 'object', properties: { field: { type: 'string' }, desc: { type: 'boolean' } }, required: ['field'] },
          limit: { type: 'number', description: 'Rows or groups to return (default 10, at most 50).' },
          fields: { type: 'array', items: { type: 'string' }, description: 'Only these fields of each evidence row.' },
        },
      },
      execute: async (input) => {
        const q = input as Record<string, unknown>
        const sp = agentSpace()
        const sources = readSources().filter(
          (x) => matchesSpace(x.space, sp) && x.mode === 'records' && x.enabled && !x.draft && (allowSensitive || !isSensitiveItem(x.sensitive, x.noteKind)) && (!readable || readable.has(x.noteKind)),
        )
        const name = typeof q.source === 'string' ? q.source.trim() : ''
        if (!name) {
          return ok(sources.length
            ? { sources: sources.map((x) => ({ name: x.name, id: x.id, from: x.kind === 'file' ? `an uploaded file (${x.rows ?? '?'} rows)` : 'an API, read live', ...(x.columns ? { fields: x.columns } : {}) })) }
            : { sources: [], hint: 'No records sources yet: a person adds one on the Context page (Records, + Add records).' })
        }
        const source = sources.find((x) => x.id === name || x.name.toLowerCase() === name.toLowerCase())
        if (!source) return ok({ error: `no records source named "${name}" that you can read; call system_context_records without a source for the list` })
        const day = /^\d{4}-\d{2}-\d{2}$/
        const fallback = defaultRange()
        const range = { from: typeof q.from === 'string' && day.test(q.from) ? q.from : fallback.from, to: typeof q.to === 'string' && day.test(q.to) ? q.to : fallback.to }
        try {
          const fetched = await sourceRows(source, range)
          const about = { source: source.name, range: source.kind === 'file' ? 'the whole file' : range, fetched: fetched.rows.length, ...(fetched.truncated ? { truncated: fetched.truncated } : {}) }
          const asks = ['where', 'measure', 'group_by', 'duplicates_by', 'sort', 'fields'].some((k) => q[k] !== undefined)
          if (!asks) return ok({ ...about, fields: describeRows(fetched.rows), sample: fetched.rows.slice(0, 3).map((r) => pick(r)) })
          return ok({ ...about, ...queryRows(fetched.rows, q as RecordQuery) })
        } catch (err) {
          return ok({ error: err instanceof Error ? err.message : String(err) })
        }
      },
    },
    {
      name: 'system_context_targets',
      description:
        "What this workspace's work is (its profile: a business, a team or one person's work) and what good looks like: each target — a metric at least or at most a value a day, week or month, budgets included — with its status computed from the metrics: " +
        'the period so far, projected to its end, the last full period, and on_track, at_risk (the projection misses), off_track (the projection and the last period both miss) or no_data. Worst first. ' +
        'Start any review or report here: a problem is a gap to a target.',
      input_schema: { type: 'object', properties: {} },
      execute: async () => {
        const sp = agentSpace()
        const profile = readProfile(sp)
        const targets = targetViews(readable, undefined, false, allowSensitive).filter((t) => matchesSpace(t.space, sp))
        return ok({
          profile: profile.about ? profile : { about: '', hint: 'No profile yet: a person writes it on the Context page, Overview.' },
          targets: targets.length ? targets : [],
          ...(targets.length ? {} : { hint: 'No targets yet: people set them on the Context page, Plans.' }),
        })
      },
    },
    {
      name: 'system_context_people',
      description:
        "Optional team & ownership directory: who is on the team, their role, what they own (areas, vendors, metrics, customers) and what they approve. " +
        'Use it when people are listed to attribute owners or route approvals; solo workspaces leave it empty.',
      input_schema: { type: 'object', properties: {} },
      execute: async () => {
        if (readable && !readable.has('people') && !readable.has('about')) return ok({ error: 'this agent may not read the team (its context scope lists neither people nor about)' })
        const sp = agentSpace()
        const people = readPeople()
          .filter((p) => matchesSpace(p.space, sp))
          .map(({ createdAt: _c, updatedAt: _u, ...p }) => p)
        return ok(people.length ? { people } : { people: [], hint: 'No team members listed (optional — solo workspaces leave this empty).' })
      },
    },
    {
      name: 'system_context_plans',
      description:
        'What has been committed to, and by when: projects, deadlines (renewals, notice dates, filings), commitments to customers, and decisions with the result each should bring. ' +
        'Each has a computed state: overdue, due_soon (within 14 days), to_review (a decision past its check date, its outcome not in), open, done or dropped; most urgent first, with its owner. ' +
        'Use it to predict what slips and to check past decisions against what happened. Targets are in system_context_targets.',
      input_schema: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: [...PLAN_TYPES] },
          area: { type: 'string', enum: AREAS.map((a) => a.id) },
          state: { type: 'string', enum: ['overdue', 'due_soon', 'to_review', 'open', 'done', 'dropped'] },
        },
      },
      execute: async (input) => {
        if (readable && !readable.has('plans')) return ok({ error: 'this agent may not read the plans (its context scope does not list plans)' })
        const sp = agentSpace()
        const q = input as { type?: string; area?: string; state?: string }
        const items = planViews()
          .filter((p) => matchesSpace(p.space, sp))
          .filter((p) => allowSensitive || !p.sensitive)
          .filter((p) => (!q.type || p.type === q.type) && (!q.area || p.area === q.area) && (!q.state || p.state === q.state))
          .slice(0, 100)
          .map(({ createdAt: _c, updatedAt: _u, ownerId: _o, ...p }) => p)
        return ok(items.length ? { plans: items } : { plans: [], hint: 'Nothing planned matches: people add plans on the Context page, Plans.' })
      },
    },
    {
      name: 'system_context_propose_plan',
      description:
        'Propose a plan item for a person to keep or discard on the Context page: a decision to try (with the result it should bring and when to check it), a deadline you found (a renewal, a notice date), a project or a commitment. ' +
        'It is only a proposal: nothing starts, and agents see it only once a person keeps it.',
      input_schema: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: [...PLAN_TYPES] },
          name: { type: 'string', description: 'e.g. "Try: annual plans at 2 months free"' },
          expected: { type: 'string', description: 'a decision: the result it should bring, measurable, e.g. "Monthly churn under 3% by 2027-03-31"' },
          due: { type: 'string', description: 'YYYY-MM-DD: when it is due; for a decision, when to check its result' },
          area: { type: 'string', enum: AREAS.map((a) => a.id) },
          owner: { type: 'string', description: 'the name of who should own it, from system_context_people' },
          amount: { type: 'number', description: 'money at stake, if any' },
          unit: { type: 'string' },
          reason: { type: 'string', description: 'one or two sentences for the person: why, with the numbers behind it' },
        },
        required: ['type', 'name', 'reason'],
      },
      execute: async (input) => {
        try {
          if (writable && !writable.has('plans')) throw new ContextError('this agent may not propose plans (its context scope does not let it write plans)')
          const q = input as Record<string, unknown>
          const reason = String(q.reason ?? '').trim()
          if (!reason) throw new ContextError('reason is required: why, with the numbers behind it')
          const sp = agentSpace()
          const name = String(q.name ?? '').trim().toLowerCase()
          if (readPlans().some((p) => matchesSpace(p.space, sp) && p.status === 'open' && p.name.toLowerCase() === name)) throw new ContextError('that is already on the plan (or waiting there): leave it, or propose something different')
          const owner = typeof q.owner === 'string' ? readPeople().find((p) => matchesSpace(p.space, sp) && p.name.toLowerCase() === q.owner!.toString().trim().toLowerCase()) : undefined
          const item = createPlan({ type: q.type as never, name: q.name as string, expected: q.expected as string, due: q.due as string, area: q.area as never, amount: q.amount as number, unit: q.unit as string, space: sp, ...(owner ? { ownerId: owner.id } : {}) }, new Date(), { by: agentName, reason })
          return ok({ proposed: item.id, status: 'waiting for a person on the Plans tab', ...(q.owner && !owner ? { note: `no one named "${q.owner}" under About; left without an owner` } : {}) })
        } catch (err) {
          return fail(err)
        }
      },
    },
    {
      name: 'system_context_documents',
      untrusted: true,
      description:
        "The workspace's documents: contracts, policies, price lists, briefs. Without arguments: the list, with each one's terms (dates, notice period, price) where they have been read. " +
        'With query: the documents holding every word, with passages and where each starts. With id: read the text from at (a passage\'s start), in parts. ' +
        'Quote what a document says; never guess a term it does not state.',
      input_schema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Words to find, e.g. "notice period" or "refund"' },
          id: { type: 'string', description: 'A document to read (doc_…)' },
          at: { type: 'number', description: 'Where to start reading (from a passage or the last part\'s next)' },
        },
      },
      execute: async (input) => {
        const sp = agentSpace()
        const q = input as { query?: unknown; id?: unknown; at?: unknown }
        const docs = readLibrary().filter((d) => matchesSpace(d.space, sp) && (allowSensitive || !isSensitiveItem(d.sensitive, d.tag)) && (!readable || readable.has(d.tag)))
        if (typeof q.id === 'string' && q.id) {
          const doc = docs.find((d) => d.id === q.id)
          if (!doc) return ok({ error: `no document ${q.id} that you can read; call system_context_documents without arguments for the list` })
          return ok({ id: doc.id, title: doc.title, ...readDoc(doc.id, Number(q.at) || 0) })
        }
        if (typeof q.query === 'string' && q.query.trim()) {
          const hits = searchLibrary(q.query, readable ? new Set(docs.map((d) => d.tag)) : undefined, 10, allowSensitive, sp)
          return ok(hits.length ? { hits } : { hits: [], hint: 'No document holds all those words; try fewer.' })
        }
        const list = docs.map(({ createdAt: _c, tag: _t, ...d }) => d)
        return ok(list.length ? { documents: list } : { documents: [], hint: 'No documents yet: a person adds them on the Context page, Memory.' })
      },
    },
  ]
  if (!options.activeOnly) return all

  const canReadAny = !readable || readable.size > 0
  const canWriteAny = !writable || writable.size > 0
  const canReadPeople = !readable || readable.has('people') || readable.has('about')
  const canReadPlans = !readable || readable.has('plans')
  const canWritePlans = !writable || writable.has('plans')
  const requested = (...names: string[]) =>
    names.some(
      (name) =>
        Boolean(options.usedTools?.has(name)) ||
        (Boolean(options.namedText) && new RegExp(`(^|[^A-Za-z0-9_])${name}([^A-Za-z0-9_]|$)`).test(options.namedText!)),
    )

  const sp = agentSpace()
  const metrics = canReadAny ? listMetrics(readable, undefined, allowSensitive) : []
  const sources = readSources().filter((s) => !s.draft && matchesSpace(s.space, sp))
  const activeRecords = canReadAny
    ? sources.filter((x) => x.mode === 'records' && x.enabled && (allowSensitive || !isSensitiveItem(x.sensitive, x.noteKind)) && (!readable || readable.has(x.noteKind)))
    : []
  const profile = canReadAny ? readProfile(sp) : { about: '' }
  const targets = canReadAny ? targetViews(readable, undefined, false, allowSensitive).filter((t) => matchesSpace(t.space, sp)) : []
  const people = canReadPeople ? readPeople().filter((p) => matchesSpace(p.space, sp)) : []
  const plans = canReadPlans ? readPlans().filter((p) => !p.draft && matchesSpace(p.space, sp) && (allowSensitive || !p.sensitive)) : []
  const docs = canReadAny ? readLibrary().filter((d) => matchesSpace(d.space, sp) && (allowSensitive || !isSensitiveItem(d.sensitive, d.tag)) && (!readable || readable.has(d.tag))) : []
  const hasAnyContext =
    Boolean(profile.about) ||
    targets.length > 0 ||
    metrics.length > 0 ||
    activeRecords.length > 0 ||
    people.length > 0 ||
    plans.length > 0 ||
    docs.length > 0 ||
    sources.length > 0

  const allow = new Set<string>()
  if (canWriteAny) allow.add('system_context_note')
  if (canReadAny) allow.add('system_context_search')
  if (canReadAny && (metrics.length > 0 || requested('system_context_metrics', 'system_metrics'))) allow.add('system_context_metrics')
  if (canReadAny && (metrics.some((m) => m.days >= 7) || requested('system_context_metrics_forecast', 'system_metrics_forecast'))) {
    allow.add('system_context_metrics_forecast')
  }
  if (
    canReadAny &&
    (activeRecords.length > 0 ||
      (requested('system_context_records', 'system_records') && (!readable || readable.has('records') || readable.has('data'))))
  ) {
    allow.add('system_context_records')
  }
  if (canReadAny && (Boolean(profile.about) || targets.length > 0 || requested('system_context_targets', 'system_targets'))) {
    allow.add('system_context_targets')
  }
  if (canReadPeople && (people.length > 0 || requested('system_context_people', 'system_people'))) allow.add('system_context_people')
  if (canReadPlans && (plans.length > 0 || requested('system_context_plans', 'system_plans'))) allow.add('system_context_plans')
  if (canWritePlans && (hasAnyContext || requested('system_context_propose_plan', 'system_propose_plan'))) {
    allow.add('system_context_propose_plan')
  }
  if (
    canReadAny &&
    (docs.length > 0 || (requested('system_context_documents', 'system_context_library', 'system_library') && (!readable || readable.has('documents'))))
  ) {
    allow.add('system_context_documents')
  }

  return all.filter((t) => allow.has(t.name))
}
