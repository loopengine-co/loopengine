// The workspace's shared context over HTTP, for the console's Context
// page (web/context-page.ts) and apps:
//
//   GET    /context/notes?query=&kind=&about=&source=&from=&to=&limit=
//   POST   /context/notes            { kind, text, about?, date?, link? }   a person's note
//   PUT    /context/notes/:id        any of those
//   DELETE /context/notes/:id
//
//   GET    /context/sources
//   POST   /context/sources/test     { url, auth, key? | id?, mode?, rowsPath? }   fetch once: status and the fields to pick
//                                     (records: where the rows are, and their fields)
//   POST   /context/sources/upload   { name, csv, noteKind?, columns? }   a CSV as a records source (kept: it's the only copy)
//   POST   /context/sources/:id/upload  { csv }   replace an uploaded file
//   GET    /context/sources/:id/fields  a records source's fields, read now (for setting up a check)
//   POST   /context/sources          { name, url, auth, key?, fields | mode: "digest" + lookFor, noteKind?, about?, every, at?, enabled? }
//   PUT    /context/sources/:id      any of those; key "" keeps it, null removes it
//   DELETE /context/sources/:id
//   POST   /context/sources/:id/run  fetch now and write its note
//   POST   /context/sources/:id/approve  turn a proposed (draft) source on, and run it once
//
//   GET    /context/metrics          every metric: latest value, days, parts
//   GET    /context/metrics/series?metric=&from=&to=&part=   its daily values and totals
//   GET    /context/metrics/forecast?metric=&days=&part=
//   DELETE /context/metrics?metric=  remove a metric's points
//
//   GET    /context/targets          profile, every target with its status, and the goals to link
//   POST   /context/targets          { name, metric, part?, period, aggregate, direction, value, unit?, goalId?, note? }
//   PUT    /context/targets/:id      any of those (null removes part, unit, goalId, note)
//   DELETE /context/targets/:id
//   PUT    /context/profile          { about?, businessKind? }   the Goals page's "About your business"
//
//   GET    /context/people           the team: who owns what
//   POST   /context/people           { name, role?, areas?, owns?, approves?, note? }
//   PUT    /context/people/:id       any of those ("" or null removes role, approves, note)
//   DELETE /context/people/:id
//
//   GET    /context/plans            every plan item with its state, and the people to pick an owner from
//   POST   /context/plans            { type, name, area?, ownerId?, due?, status?, amount?, unit?, expected?, note? }
//   PUT    /context/plans/:id        any of those, or outcome { result, note? } (null clears a field)
//   DELETE /context/plans/:id
//   POST   /context/plans/:id/approve   keep a proposed plan item
//
//   GET    /context/library          the documents
//   POST   /context/library          { title, type?, area?, tag?, link?, text }
//   GET    /context/library/:id      a document with its text
//   PUT    /context/library/:id      any of those (text replaces it)
//   DELETE /context/library/:id
//   POST   /context/library/:id/terms   have the model read its terms; proposes its dates as plans
//
//   GET    /context/coverage         each area of the business: what covers it, what's missing
//   PUT    /context/coverage         { notRelevant: [area…] }
//
//   GET    /context/checks           every check, with its last run
//   POST   /context/checks           { name, type, sourceId, keyFields?, amountField?, dateField?, … }
//   PUT    /context/checks/:id       any of those
//   DELETE /context/checks/:id
//   POST   /context/checks/:id/run   run now: its findings, and its note
//   POST   /context/checks/:id/approve   turn a proposed check on, and run it once
//   POST   /context/targets/:id/approve  turn a proposed target on
//
//   GET    /context/builder          Context Builder's conversation (and whether it's ready)
//   POST   /context/builder/messages { text }   the admin's message; its reply
//   DELETE /context/builder          start over (its proposals stay)
//
// A source's key is a workspace setting (core/context/sources.ts's
// secretEnvName), saved and removed only when the server is protected, or
// one the workspace already has, named by auth.keyFrom.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { ContextError, deleteNote, searchNotes, updateNote, addNote } from '#core/context/notes.js'
import type { Digester } from '#core/context/digest.js'
import { deleteMetric, forecastSeries, listMetrics, querySeries } from '#core/context/metrics.js'
import { defaultRange, describeRows, fillRange, findRowsPath, readUpload, saveUpload, valueAtPath } from '#core/context/records.js'
import { approveCheck, createCheck, deleteCheck, readChecks, runCheck, sourceCheckRows, updateCheck } from '#core/context/checks.js'
import { approveTarget, createTarget, deleteTarget, readProfile, targetView, targetViews, updateTarget } from '#core/context/targets.js'
import { approveSource, sourceKeyOf, sourceRows, updateSourceRows, checkSourceTarget, createSource, deleteSource, fetchSource, getSource, pickableFields, readSources, runSource, secretEnvName, updateSource, type ContextSource, type SourceInput } from '#core/context/sources.js'
import type { AgentConfig } from '#core/agent-config.js'
import type { ModelCall } from '#core/run-agent.js'
import { describeAgentAccess, setAgentAccessTier } from '#core/context/access.js'
import { describeOversight, OVERSIGHT_KINDS, runOversight, type OversightKind, type OversightWorkflowRef } from '#core/context/oversight.js'
import { checkMcp, fetchMcpSource, listReadOnlyMcpTools, mcpSourceReady, resolveConnectedMcpApp } from '#core/context/mcp-bridge.js'
import { describeRecipes } from '#core/context/recipes.js'
import { answerBuilder, BuilderError, builderEnabled, readBuilder, resetBuilder, type BuilderDeps } from '#web/context-builder-admin.js'
import { queryParams, requireSecretsProtected, sendError, sendJson, type ReadJsonBodyFn } from './respond.js'
import { createPerson, deletePerson, readPeople, updatePerson } from '#core/context/people.js'
import { approvePlan, createPlan, deletePlan, planViews, updatePlan } from '#core/context/plans.js'
import { createDoc, deleteDoc, findTerms, readDocText, readLibrary, updateDoc, type TermsReader } from '#core/context/library.js'
import { coverage, setNotRelevant } from '#core/context/coverage.js'
import { AREAS } from '#core/context/areas.js'

export interface ContextRoutesDeps {
  readJsonBody: ReadJsonBodyFn
  secretsProtected: boolean
  setSecret: (name: string, value: string) => Promise<void>
  unsetSecret: (name: string) => Promise<void>
  /** The Goals page's goals, to link a target to; and its profile writer. */
  goals?: () => { id: string; goal: string }[]
  writeProfile?: (input: { about?: unknown; businessKind?: unknown }) => unknown
  /** Writes a digest source's findings; without it, a digest's run fails. */
  digest?: Digester
  /** Reads a document's terms with the workspace's model; without it, Find dates answers 404. */
  terms?: TermsReader
  /** Workspace agents, for the 3-tier Agent Access panel (GET/PUT /context/access). */
  agents?: () => { name: string; displayName?: string; context: AgentConfig['context'] }[]
  /** Workspace workflows, to link Daily Oversight cards to already-scheduled tasks. */
  workflows?: () => OversightWorkflowRef[]
  /** Workspace model for on-demand Morning Brief, Daily Report and Workflow Suggestions. */
  oversightModel?: () => ModelCall | undefined
  /** Context Builder's model and view of the workspace; without it, its routes answer 404. */
  builder?: () => BuilderDeps
}

/** A note a person adds on the Context page is theirs. */
export const PERSON_SOURCE = 'person'

/** A source's key: its own, else the setting it borrows (auth.keyFrom). */
export const sourceKey = sourceKeyOf

function describeSource(s: ContextSource) {
  if (s.kind === 'mcp') return { ...s, keySaved: mcpSourceReady(s.mcp), ownKey: false }
  return { ...s, keySaved: Boolean(sourceKey(s.id)), ownKey: Boolean(process.env[secretEnvName(s.id)]) }
}

function sourceInput(body: Record<string, unknown>): SourceInput {
  const pick = ['name', 'kind', 'mcp', 'mode', 'lookFor', 'rowsPath', 'pagination', 'columns', 'url', 'auth', 'fields', 'noteKind', 'area', 'about', 'every', 'at', 'enabled'] as const
  const out: Record<string, unknown> = {}
  for (const k of pick) if (body[k] !== undefined) out[k] = body[k]
  return out as SourceInput
}

export function createContextRoutes(deps: ContextRoutesDeps) {
  const noStore = { noStore: true }

  async function saveKey(res: ServerResponse, id: string, key: unknown): Promise<boolean> {
    if (key === undefined || key === '') return true
    if (!requireSecretsProtected(res, deps.secretsProtected, 'Saving a key needs LOOPENGINE_ADMIN_AUTH set first.', noStore)) return false
    if (key === null) await deps.unsetSecret(secretEnvName(id))
    else await deps.setSecret(secretEnvName(id), String(key))
    return true
  }

  async function handleContextRoute(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
    if (!pathname.startsWith('/context/')) return false
    try {
      if (req.method === 'GET' && pathname === '/context/notes') {
        const q = queryParams(req)
        const get = (k: string) => q.get(k) || undefined
        const notes = searchNotes({ query: get('query'), kind: get('kind'), about: get('about'), source: get('source'), from: get('from'), to: get('to'), limit: Number(get('limit')) || 50 })
        sendJson(res, 200, { count: notes.length, notes }, noStore)
        return true
      }
      if (req.method === 'POST' && pathname === '/context/notes') {
        const body = await deps.readJsonBody(req)
        sendJson(res, 201, { note: addNote(body as never, PERSON_SOURCE) }, noStore)
        return true
      }
      const noteMatch = pathname.match(/^\/context\/notes\/(n_[a-f0-9]+)$/)
      if (noteMatch && req.method === 'PUT') {
        const body = await deps.readJsonBody(req)
        const patch: Record<string, unknown> = {}
        for (const k of ['kind', 'text', 'about', 'date', 'link']) if (body[k] !== undefined) patch[k] = body[k]
        const note = updateNote(noteMatch[1]!, patch)
        if (!note) sendJson(res, 404, { error: 'no such note' }, noStore)
        else sendJson(res, 200, { note }, noStore)
        return true
      }
      if (noteMatch && req.method === 'DELETE') {
        if (!deleteNote(noteMatch[1]!)) sendJson(res, 404, { error: 'no such note' }, noStore)
        else sendJson(res, 200, { deleted: true }, noStore)
        return true
      }

      if (pathname === '/context/metrics' || pathname.startsWith('/context/metrics/')) {
        const q = queryParams(req)
        const get = (k: string) => q.get(k) || undefined
        if (req.method === 'GET' && pathname === '/context/metrics') {
          sendJson(res, 200, { metrics: listMetrics(undefined, Number(get('recent')) || undefined) }, noStore)
          return true
        }
        if (req.method === 'DELETE' && pathname === '/context/metrics') {
          const metric = get('metric')
          if (!metric) sendJson(res, 400, { error: 'metric is required' }, noStore)
          else sendJson(res, 200, { deleted: deleteMetric(metric) }, noStore)
          return true
        }
        const metric = get('metric')
        if (req.method === 'GET' && (pathname === '/context/metrics/series' || pathname === '/context/metrics/forecast')) {
          const series = metric ? querySeries({ metric, from: get('from'), to: get('to'), part: get('part') }) : undefined
          if (!series) {
            sendJson(res, 404, { error: 'no such metric' }, noStore)
            return true
          }
          if (pathname === '/context/metrics/series') {
            sendJson(res, 200, series, noStore)
            return true
          }
          const days = Math.min(Math.max(Math.floor(Number(get('days')) || 30), 1), 90)
          const forecast = forecastSeries(metric!, series.points, days)
          if (!forecast) sendJson(res, 422, { error: `${series.points.length} days of history; a forecast needs 7` }, noStore)
          else sendJson(res, 200, forecast, noStore)
          return true
        }
        return false
      }
      if (pathname === '/context/checks' || pathname.startsWith('/context/checks/')) {
        if (req.method === 'GET' && pathname === '/context/checks') {
          sendJson(res, 200, { checks: readChecks() }, noStore)
          return true
        }
        if (req.method === 'POST' && pathname === '/context/checks') {
          sendJson(res, 201, { check: createCheck(await deps.readJsonBody(req)) }, noStore)
          return true
        }
        const approveC = pathname.match(/^\/context\/checks\/(ck_[a-f0-9]+)\/approve$/)
        if (approveC && req.method === 'POST') {
          const pendingCheck = readChecks().find((x) => x.id === approveC[1] && x.draft)
          if (!pendingCheck) {
            sendJson(res, 404, { error: 'no such proposal' }, noStore)
            return true
          }
          // If its records source is also a ready draft, approve it first so approving the check works in one click.
          const parent = getSource(pendingCheck.sourceId)
          if (parent?.draft) {
            if (parent.kind === 'mcp' && !mcpSourceReady(parent.mcp)) {
              throw new ContextError(`"${parent.name}" needs its app signed in on Apps & Abilities before this check can run`)
            }
            if (parent.kind !== 'mcp' && parent.auth.type !== 'none' && !sourceKey(parent.id)) {
              throw new ContextError(`"${parent.name}" needs its key before this check can run; add its key with Edit first`)
            }
            approveSource(parent.id)
          }
          const c = approveCheck(pendingCheck.id)!
          // Run once at once, so it shows what it finds.
          sendJson(res, 200, { check: c, run: await runCheck(c.id, sourceCheckRows) }, noStore)
          return true
        }
        const run = pathname.match(/^\/context\/checks\/(ck_[a-f0-9]+)\/run$/)
        if (run && req.method === 'POST') {
          if (!readChecks().some((c) => c.id === run[1])) sendJson(res, 404, { error: 'no such check' }, noStore)
          else sendJson(res, 200, { run: await runCheck(run[1]!, sourceCheckRows) }, noStore)
          return true
        }
        const one = pathname.match(/^\/context\/checks\/(ck_[a-f0-9]+)$/)
        if (one && req.method === 'PUT') {
          const check = updateCheck(one[1]!, await deps.readJsonBody(req))
          if (!check) sendJson(res, 404, { error: 'no such check' }, noStore)
          else sendJson(res, 200, { check }, noStore)
          return true
        }
        if (one && req.method === 'DELETE') {
          if (!deleteCheck(one[1]!)) sendJson(res, 404, { error: 'no such check' }, noStore)
          else sendJson(res, 200, { deleted: true }, noStore)
          return true
        }
        return false
      }
      if (pathname === '/context/people' || pathname.startsWith('/context/people/')) {
        if (req.method === 'GET' && pathname === '/context/people') {
          sendJson(res, 200, { people: readPeople(), areas: AREAS }, noStore)
          return true
        }
        if (req.method === 'POST' && pathname === '/context/people') {
          sendJson(res, 201, { person: createPerson(await deps.readJsonBody(req)) }, noStore)
          return true
        }
        const m = pathname.match(/^\/context\/people\/(pe_[a-f0-9]+)$/)
        if (m && req.method === 'PUT') {
          const person = updatePerson(m[1]!, await deps.readJsonBody(req))
          if (!person) sendJson(res, 404, { error: 'no such person' }, noStore)
          else sendJson(res, 200, { person }, noStore)
          return true
        }
        if (m && req.method === 'DELETE') {
          if (!deletePerson(m[1]!)) sendJson(res, 404, { error: 'no such person' }, noStore)
          else sendJson(res, 200, { deleted: true }, noStore)
          return true
        }
        return false
      }
      if (pathname === '/context/plans' || pathname.startsWith('/context/plans/')) {
        const view = (id: string) => planViews(undefined, true).find((p) => p.id === id)
        if (req.method === 'GET' && pathname === '/context/plans') {
          sendJson(res, 200, { plans: planViews(undefined, true), people: readPeople().map((p) => ({ id: p.id, name: p.name })) }, noStore)
          return true
        }
        if (req.method === 'POST' && pathname === '/context/plans') {
          sendJson(res, 201, { plan: view(createPlan(await deps.readJsonBody(req)).id) }, noStore)
          return true
        }
        const approve = pathname.match(/^\/context\/plans\/(pl_[a-f0-9]+)\/approve$/)
        if (approve && req.method === 'POST') {
          if (!approvePlan(approve[1]!)) sendJson(res, 404, { error: 'no such proposal' }, noStore)
          else sendJson(res, 200, { plan: view(approve[1]!) }, noStore)
          return true
        }
        const m = pathname.match(/^\/context\/plans\/(pl_[a-f0-9]+)$/)
        if (m && req.method === 'PUT') {
          if (!updatePlan(m[1]!, await deps.readJsonBody(req))) sendJson(res, 404, { error: 'no such plan item' }, noStore)
          else sendJson(res, 200, { plan: view(m[1]!) }, noStore)
          return true
        }
        if (m && req.method === 'DELETE') {
          if (!deletePlan(m[1]!)) sendJson(res, 404, { error: 'no such plan item' }, noStore)
          else sendJson(res, 200, { deleted: true }, noStore)
          return true
        }
        return false
      }
      if (pathname === '/context/library' || pathname.startsWith('/context/library/')) {
        if (req.method === 'GET' && pathname === '/context/library') {
          sendJson(res, 200, { documents: readLibrary(), canReadTerms: Boolean(deps.terms) }, noStore)
          return true
        }
        if (req.method === 'POST' && pathname === '/context/library') {
          sendJson(res, 201, { document: createDoc(await deps.readJsonBody(req, 2_000_000)) }, noStore)
          return true
        }
        const terms = pathname.match(/^\/context\/library\/(doc_[a-f0-9]+)\/terms$/)
        if (terms && req.method === 'POST') {
          if (!deps.terms) {
            sendJson(res, 404, { error: 'no model is ready to read documents' }, noStore)
            return true
          }
          try {
            const found = await findTerms(terms[1]!, deps.terms)
            sendJson(res, 200, { document: found.doc, proposed: found.proposed }, noStore)
          } catch (err) {
            if (err instanceof ContextError) throw err
            sendJson(res, 502, { error: `couldn't read its terms: ${err instanceof Error ? err.message : String(err)}` }, noStore)
          }
          return true
        }
        const m = pathname.match(/^\/context\/library\/(doc_[a-f0-9]+)$/)
        const doc = m ? readLibrary().find((d) => d.id === m[1]) : undefined
        if (m && req.method === 'GET') {
          if (!doc) sendJson(res, 404, { error: 'no such document' }, noStore)
          else sendJson(res, 200, { document: doc, text: readDocText(doc.id) }, noStore)
          return true
        }
        if (m && req.method === 'PUT') {
          const updated = updateDoc(m[1]!, await deps.readJsonBody(req, 2_000_000))
          if (!updated) sendJson(res, 404, { error: 'no such document' }, noStore)
          else sendJson(res, 200, { document: updated }, noStore)
          return true
        }
        if (m && req.method === 'DELETE') {
          if (!deleteDoc(m[1]!)) sendJson(res, 404, { error: 'no such document' }, noStore)
          else sendJson(res, 200, { deleted: true }, noStore)
          return true
        }
        return false
      }
      if (pathname === '/context/coverage') {
        if (req.method === 'GET') {
          sendJson(res, 200, { areas: coverage() }, noStore)
          return true
        }
        if (req.method === 'PUT') {
          const body = await deps.readJsonBody(req)
          try {
            setNotRelevant(body.notRelevant)
          } catch (err) {
            throw new ContextError(err instanceof Error ? err.message : String(err))
          }
          sendJson(res, 200, { areas: coverage() }, noStore)
          return true
        }
        return false
      }
      if (pathname === '/context/targets' || pathname.startsWith('/context/targets/') || pathname === '/context/profile') {
        if (req.method === 'GET' && pathname === '/context/targets') {
          sendJson(res, 200, { profile: readProfile(), targets: targetViews(undefined, undefined, true), goals: deps.goals?.() ?? [] }, noStore)
          return true
        }
        if (req.method === 'PUT' && pathname === '/context/profile') {
          if (!deps.writeProfile) {
            sendJson(res, 404, { error: 'not available here' }, noStore)
            return true
          }
          deps.writeProfile(await deps.readJsonBody(req))
          sendJson(res, 200, { profile: readProfile() }, noStore)
          return true
        }
        if (req.method === 'POST' && pathname === '/context/targets') {
          sendJson(res, 201, { target: targetView(createTarget(await deps.readJsonBody(req))) }, noStore)
          return true
        }
        const approveT = pathname.match(/^\/context\/targets\/(tg_[a-f0-9]+)\/approve$/)
        if (approveT && req.method === 'POST') {
          const t = approveTarget(approveT[1]!)
          if (!t) sendJson(res, 404, { error: 'no such proposal' }, noStore)
          else sendJson(res, 200, { target: targetView(t) }, noStore)
          return true
        }
        const m = pathname.match(/^\/context\/targets\/(tg_[a-f0-9]+)$/)
        if (m && req.method === 'PUT') {
          const target = updateTarget(m[1]!, await deps.readJsonBody(req))
          if (!target) sendJson(res, 404, { error: 'no such target' }, noStore)
          else sendJson(res, 200, { target: targetView(target) }, noStore)
          return true
        }
        if (m && req.method === 'DELETE') {
          if (!deleteTarget(m[1]!)) sendJson(res, 404, { error: 'no such target' }, noStore)
          else sendJson(res, 200, { deleted: true }, noStore)
          return true
        }
        return false
      }
      if (req.method === 'GET' && pathname === '/context/recipes') {
        sendJson(res, 200, describeRecipes(), noStore)
        return true
      }
      if (pathname === '/context/access' || pathname.startsWith('/context/access/')) {
        const listAgentsInfo = () => deps.agents?.() ?? []
        if (req.method === 'GET' && pathname === '/context/access') {
          sendJson(res, 200, describeAgentAccess(listAgentsInfo()), noStore)
          return true
        }
        const m = pathname.match(/^\/context\/access\/([^/]+)$/)
        if (m && req.method === 'PUT') {
          const agentName = decodeURIComponent(m[1]!)
          const known = listAgentsInfo()
          if (known.length && !known.some((a) => a.name === agentName)) {
            sendJson(res, 404, { error: `no such agent "${agentName}"` }, noStore)
            return true
          }
          const body = await deps.readJsonBody(req)
          const tier = setAgentAccessTier(agentName, body.tier)
          sendJson(res, 200, { agent: agentName, tier: tier ?? null, ...describeAgentAccess(listAgentsInfo()) }, noStore)
          return true
        }
        return false
      }
      if (pathname === '/context/oversight' || pathname.startsWith('/context/oversight/')) {
        if (req.method === 'GET' && pathname === '/context/oversight') {
          sendJson(
            res,
            200,
            describeOversight({ canGenerate: Boolean(deps.oversightModel?.()), workflows: deps.workflows?.() ?? [] }),
            noStore,
          )
          return true
        }
        const m = pathname.match(/^\/context\/oversight\/([a-z-]+)$/)
        if (m && req.method === 'POST') {
          const kind = m[1]! as OversightKind
          if (!OVERSIGHT_KINDS.includes(kind)) {
            sendJson(res, 404, { error: 'no such oversight function' }, noStore)
            return true
          }
          const result = await runOversight(kind, deps.oversightModel?.())
          sendJson(res, 200, result, noStore)
          return true
        }
        return false
      }
      const mcpToolsMatch = pathname.match(/^\/context\/mcp\/([^/]+)\/tools$/)
      if (mcpToolsMatch && req.method === 'GET') {
        const ability = decodeURIComponent(mcpToolsMatch[1]!)
        const app = resolveConnectedMcpApp(ability)
        if (!app) {
          sendJson(res, 404, { error: `connected app "${ability}" not found` }, noStore)
          return true
        }
        const fresh = queryParams(req).get('fresh') === '1'
        const tools = await listReadOnlyMcpTools(ability, fresh)
        sendJson(res, 200, { ability: app.ability, title: app.title, keySet: app.keySet, tools }, noStore)
        return true
      }
      if (req.method === 'GET' && pathname === '/context/sources') {
        sendJson(res, 200, { sources: readSources().map(describeSource), canSaveKeys: deps.secretsProtected }, noStore)
        return true
      }
      if (req.method === 'POST' && pathname === '/context/sources/test') {
        const body = await deps.readJsonBody(req)
        const saved = typeof body.id === 'string' ? getSource(body.id) : undefined
        const input = sourceInput(body)
        const isMcp = input.kind === 'mcp' || (saved?.kind === 'mcp' && input.kind !== 'api')
        let result: { status: number; day: string; json?: unknown; text?: string; error?: string }
        if (isMcp) {
          const mcp = checkMcp(input.mcp ?? saved?.mcp)
          const resMcp = await fetchMcpSource(mcp, { range: defaultRange() })
          result = {
            status: resMcp.error ? 0 : 200,
            day: resMcp.day,
            ...(resMcp.json !== undefined ? { json: resMcp.json } : {}),
            ...(resMcp.text !== undefined ? { text: resMcp.text } : {}),
            ...(resMcp.error ? { error: resMcp.error } : {}),
          }
        } else {
          // Checked as a source would be, without saving one.
          const probe = checkSourceTarget(input.url ?? saved?.url, input.auth ?? saved?.auth ?? { type: 'none' })
          const borrowed = probe.auth.keyFrom ? process.env[probe.auth.keyFrom] || undefined : undefined
          const key = typeof body.key === 'string' && body.key ? body.key : saved ? sourceKey(saved.id) ?? borrowed : borrowed
          result = await fetchSource({ ...probe, url: fillRange(probe.url, defaultRange()) }, key)
        }
        let records: unknown
        if (body.mode === 'records') {
          if (result.json !== undefined) {
            const explicit = typeof body.rowsPath === 'string' ? body.rowsPath.trim() : ''
            const rowsPath = explicit || findRowsPath(result.json)
            const found = rowsPath === undefined ? undefined : valueAtPath(result.json, rowsPath)
            const rows = Array.isArray(found) ? found.filter((r): r is Record<string, unknown> => r !== null && typeof r === 'object' && !Array.isArray(r)) : []
            records = { rowsPath: rowsPath ?? '', rows: rows.length, fields: describeRows(rows), ...(rowsPath === undefined || !Array.isArray(found) ? { error: 'no list of rows found there' } : {}) }
          } else if (!result.error && result.text) {
            records = { rowsPath: '', rows: 0, fields: [], error: 'this MCP tool returned text instead of JSON rows — switch to Notes mode' }
          }
        }
        sendJson(res, 200, {
          ok: !result.error,
          status: result.status,
          day: result.day,
          error: result.error,
          fields: result.json === undefined ? [] : pickableFields(result.json),
          ...(result.json === undefined && result.text ? { textPreview: result.text.slice(0, 300) } : {}),
          ...(records ? { records } : {}),
        }, noStore)
        return true
      }
      if (req.method === 'POST' && pathname === '/context/sources/upload') {
        // A CSV up to 5 MB, as JSON text.
        const body = await deps.readJsonBody(req, 7_000_000)
        if (typeof body.csv !== 'string') throw new ContextError('csv is required: the file as text')
        const source = createSource({ name: body.name as string, kind: 'file', mode: 'records', noteKind: body.noteKind as string | undefined, columns: body.columns as string[] | undefined, rows: 0 })
        try {
          const rows = saveUpload(source.id, body.csv)
          updateSourceRows(source.id, rows)
        } catch (err) {
          deleteSource(source.id)
          throw err
        }
        const saved = getSource(source.id)!
        sendJson(res, 201, { source: describeSource(saved), fields: describeRows(readUpload(saved.id)) }, noStore)
        return true
      }
      const fieldsMatch = pathname.match(/^\/context\/sources\/(src_[a-f0-9]+)\/fields$/)
      if (fieldsMatch && req.method === 'GET') {
        const source = getSource(fieldsMatch[1]!)
        if (!source || source.mode !== 'records') {
          sendJson(res, 404, { error: 'no such records source' }, noStore)
          return true
        }
        const fetched = await sourceRows(source, defaultRange())
        sendJson(res, 200, { rows: fetched.rows.length, fields: describeRows(fetched.rows) }, noStore)
        return true
      }
      const uploadMatch = pathname.match(/^\/context\/sources\/(src_[a-f0-9]+)\/upload$/)
      if (uploadMatch && req.method === 'POST') {
        const body = await deps.readJsonBody(req, 7_000_000)
        const old = getSource(uploadMatch[1]!)
        if (!old || old.kind !== 'file') {
          sendJson(res, 404, { error: 'no such uploaded file' }, noStore)
          return true
        }
        if (typeof body.csv !== 'string') throw new ContextError('csv is required: the file as text')
        updateSourceRows(old.id, saveUpload(old.id, body.csv))
        sendJson(res, 200, { source: describeSource(getSource(old.id)!), fields: describeRows(readUpload(old.id)) }, noStore)
        return true
      }
      if (req.method === 'POST' && pathname === '/context/sources') {
        const body = await deps.readJsonBody(req)
        if (body.key && !deps.secretsProtected) return requireSecretsProtected(res, false, 'Saving a key needs LOOPENGINE_ADMIN_AUTH set first.', noStore)
        const source = createSource(sourceInput(body))
        if (!(await saveKey(res, source.id, body.key))) return true
        sendJson(res, 201, { source: describeSource(source) }, noStore)
        return true
      }
      const runMatch = pathname.match(/^\/context\/sources\/(src_[a-f0-9]+)\/run$/)
      if (runMatch && req.method === 'POST') {
        if (!getSource(runMatch[1]!)) sendJson(res, 404, { error: 'no such source' }, noStore)
        else sendJson(res, 200, { run: await runSource(runMatch[1]!, sourceKey, new Date(), deps.digest), source: describeSource(getSource(runMatch[1]!)!) }, noStore)
        return true
      }
      const approveMatch = pathname.match(/^\/context\/sources\/(src_[a-f0-9]+)\/approve$/)
      if (approveMatch && req.method === 'POST') {
        const approved = approveSource(approveMatch[1]!)
        if (!approved) sendJson(res, 404, { error: 'no such proposal' }, noStore)
        else if (approved.mode === 'records') sendJson(res, 200, { source: describeSource(approved) }, noStore)
        else sendJson(res, 200, { run: await runSource(approved.id, sourceKey, new Date(), deps.digest), source: describeSource(getSource(approved.id)!) }, noStore)
        return true
      }
      const sourceMatch = pathname.match(/^\/context\/sources\/(src_[a-f0-9]+)$/)
      if (sourceMatch && req.method === 'PUT') {
        const body = await deps.readJsonBody(req)
        const source = updateSource(sourceMatch[1]!, sourceInput(body))
        if (!source) {
          sendJson(res, 404, { error: 'no such source' }, noStore)
          return true
        }
        if (!(await saveKey(res, source.id, body.key))) return true
        sendJson(res, 200, { source: describeSource(source) }, noStore)
        return true
      }
      if (sourceMatch && req.method === 'DELETE') {
        const id = sourceMatch[1]!
        if (!deleteSource(id)) {
          sendJson(res, 404, { error: 'no such source' }, noStore)
          return true
        }
        if (sourceKey(id) && deps.secretsProtected) await deps.unsetSecret(secretEnvName(id))
        sendJson(res, 200, { deleted: true }, noStore)
        return true
      }
      if (pathname === '/context/builder' || pathname === '/context/builder/messages') {
        if (!deps.builder || !builderEnabled()) {
          sendJson(res, 404, { error: 'Context Builder is turned off here (LOOPENGINE_CONTEXT_BUILDER=off)' }, noStore)
          return true
        }
        const builder = deps.builder()
        if (req.method === 'GET' && pathname === '/context/builder') {
          sendJson(res, 200, { ...readBuilder(), ready: Boolean(builder.modelCall) }, noStore)
          return true
        }
        if (req.method === 'DELETE' && pathname === '/context/builder') {
          sendJson(res, 200, { ...resetBuilder(), ready: Boolean(builder.modelCall) }, noStore)
          return true
        }
        if (req.method === 'POST' && pathname === '/context/builder/messages') {
          const body = await deps.readJsonBody(req)
          sendJson(res, 200, { ...(await answerBuilder(body.text, builder)), ready: true }, noStore)
          return true
        }
      }
      return false
    } catch (err) {
      if (err instanceof BuilderError) sendError(res, 400, err, noStore)
      else if (err instanceof ContextError) sendError(res, 400, err, noStore)
      else sendError(res, 500, err, noStore)
      return true
    }
  }

  return { handleContextRoute }
}

