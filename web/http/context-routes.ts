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
//   POST   /context/plans            { type, name, area?, ownerId?, due?, status?, amount?, unit?, expected?, note?, sensitive? }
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
//   POST   /context/targets/:id/approve  turn a proposed target on
//
//   GET    /context/builder          Context Builder's conversation (and whether it's ready)
//   POST   /context/builder/messages { text, space? }   the admin's message; its reply (one conversation per space)
//   DELETE /context/builder          start over (its proposals stay)
//
// A source's key is a workspace setting (core/context/sources.ts's
// secretEnvName), saved and removed only when the server is protected, or
// one the workspace already has, named by auth.keyFrom.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { ContextError, deleteNote, searchNotes, updateNote, addNote } from '#core/context/notes.js'
import { DEFAULT_SPACE_ID, getAgentSpace, matchesSpace, normalizeSpaceId } from '#core/spaces.js'
import type { Digester } from '#core/context/digest.js'
import { deleteMetric, forecastSeries, listMetrics, querySeries } from '#core/context/metrics.js'
import { defaultRange, describeRows, fillRange, findRowsPath, readUpload, saveUpload, valueAtPath } from '#core/context/records.js'
import { approveTarget, createTarget, deleteTarget, readProfile, targetView, targetViews, updateTarget, writeSpaceProfile } from '#core/context/targets.js'
import { approveSource, sourceKeyOf, sourceRows, updateSourceRows, checkSourceTarget, createSource, deleteSource, fetchSource, getSource, pickableFields, readSources, runSource, secretEnvName, updateSource, type ContextSource, type SourceInput } from '#core/context/sources.js'
import type { AgentConfig } from '#core/agent-config.js'
import { describeAgentAccess, setAgentAccessTier } from '#core/context/access.js'
import { checkMcp, fetchMcpSource, listConnectedContextApps, listReadOnlyMcpTools, mcpSourceReady, resolveConnectedMcpApp } from '#core/context/mcp-bridge.js'
import { describeRecipes } from '#core/context/recipes.js'
import { answerBuilder, BuilderError, builderEnabled, readBuilder, resetBuilder, type BuilderDeps } from '#web/context-builder-admin.js'
import { queryParams, requireSecretsProtected, sendError, sendJson, type ReadJsonBodyFn } from './respond.js'
import { createPerson, deletePerson, readPeople, updatePerson } from '#core/context/people.js'
import { approvePlan, createPlan, deletePlan, planViews, updatePlan } from '#core/context/plans.js'
import { createDoc, deleteDoc, findTerms, readDocText, readLibrary, updateDoc, type TermsReader } from '#core/context/library.js'
import { extractPdfText, PdfExtractError } from '#core/context/pdf-text.js'
import { AREAS } from '#core/context/areas.js'
import { acceptJob, answerJobQuestion, automateNext, createJob, deleteJob, getJob, jobReadiness, readJobs, settleProposedSteps, updateJob, type JobInput, type WorkJob } from '#core/context/jobs.js'
import { draftJobFromExamples } from '#core/context/job-draft.js'
import { markRunsChecked, readScope, writeScopeApps, writeScopeRules } from '#core/context/space-scope.js'
import { suggestJobsFromRuns } from '#core/context/job-runs.js'
import { suggestJobsFromText } from '#core/context/job-suggest.js'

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
  /** @deprecated Retired with the hardcoded Quick Actions runner (replaced by the pre-built Daily Ops agent). Kept optional so older project templates compile unchanged. */
  workflows?: () => unknown[]
  /** @deprecated Retired with the hardcoded Quick Actions runner (replaced by the pre-built Daily Ops agent). Kept optional so older project templates compile unchanged. */
  oversightModel?: () => unknown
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
  const pick = ['name', 'kind', 'mcp', 'mode', 'lookFor', 'rowsPath', 'pagination', 'columns', 'url', 'auth', 'fields', 'noteKind', 'sensitive', 'area', 'space', 'about', 'every', 'at', 'enabled'] as const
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

  // A space's scope as the Context page shows it: description, rules,
  // apps in scope, its jobs (each with how ready it is), suggestions, and
  // the job to automate next.
  // Once a week per space, agents' runs are looked at for work they couldn't
  // handle; it runs in the background, and its suggestions show on a later load.
  const RUNS_CHECK_MS = 7 * 24 * 60 * 60 * 1000
  function checkRunsWeekly(space: string | undefined, agents: { name: string; displayName?: string }[]) {
    const modelCall = deps.builder?.().modelCall
    const last = readScope(space).runsCheckedAt
    if (!modelCall || !agents.length || (last && Date.now() - Date.parse(last) < RUNS_CHECK_MS)) return
    markRunsChecked(space)
    void suggestJobsFromRuns(modelCall, agents, space).catch(() => undefined)
  }

  function describeScope(space?: string) {
    const scope = readScope(space)
    const connected = listConnectedContextApps()
    const readyApps = new Set(connected.filter((a) => a.keySet).map((a) => a.appName))
    const all = readJobs(space)
    const withReadiness = (j: WorkJob) => ({ ...j, readiness: jobReadiness(j, readyApps) })
    const agents = (deps.agents?.() ?? []).filter((a) => matchesSpace(getAgentSpace(a.name), space))
    checkRunsWeekly(space, agents)
    return {
      space: normalizeSpaceId(space),
      profile: readProfile(space),
      rules: scope.rules,
      apps: scope.apps.map((a) => {
        const app = connected.find((c) => c.appName === a.appName)
        return { ...a, title: app?.title ?? a.appName, connected: Boolean(app), keySet: Boolean(app?.keySet) }
      }),
      connectedApps: connected.map((a) => ({ appName: a.appName, title: a.title, keySet: a.keySet })),
      jobs: all.filter((j) => !j.draft).map(withReadiness),
      suggestions: all.filter((j) => j.draft).map(withReadiness),
      automateNext: automateNext(all, readyApps)?.id ?? null,
      agents: agents.map((a) => ({ name: a.name, ...(a.displayName ? { displayName: a.displayName } : {}) })),
      documents: readLibrary().filter((d) => matchesSpace(d.space, space)).map((d) => ({ id: d.id, title: d.title })),
      canSuggest: Boolean(deps.builder?.().modelCall),
    }
  }

  async function handleScopeRoute(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
    const spaceOf = (body?: Record<string, unknown>) => (typeof body?.space === 'string' ? body.space : queryParams(req).get('space') || undefined)
    if (req.method === 'GET' && pathname === '/context/scope') {
      sendJson(res, 200, describeScope(spaceOf()), noStore)
      return true
    }
    if (req.method === 'PUT' && pathname === '/context/scope/rules') {
      const body = await deps.readJsonBody(req)
      writeScopeRules(spaceOf(body), body.rules)
      sendJson(res, 200, describeScope(spaceOf(body)), noStore)
      return true
    }
    if (req.method === 'PUT' && pathname === '/context/scope/apps') {
      const body = await deps.readJsonBody(req)
      writeScopeApps(spaceOf(body), body.apps)
      sendJson(res, 200, describeScope(spaceOf(body)), noStore)
      return true
    }
    if (req.method === 'POST' && pathname === '/context/jobs') {
      const body = await deps.readJsonBody(req)
      const job = createJob({ ...(body as JobInput), space: spaceOf(body) })
      sendJson(res, 201, { job }, noStore)
      return true
    }
    if (req.method === 'POST' && pathname === '/context/jobs/suggest') {
      const body = await deps.readJsonBody(req, 200_000)
      const modelCall = deps.builder?.().modelCall
      if (!modelCall) {
        sendJson(res, 400, { error: 'Suggesting jobs needs a model: add a model key under Models.' }, noStore)
        return true
      }
      const made = await suggestJobsFromText(modelCall, body.text, spaceOf(body))
      sendJson(res, 200, { suggested: made.length, scope: describeScope(spaceOf(body)) }, noStore)
      return true
    }
    const m = pathname.match(/^\/context\/jobs\/(job_[a-f0-9]+)(\/accept|\/draft|\/steps\/use|\/steps\/discard|\/answer)?$/)
    if (m) {
      const id = m[1]!
      if (!getJob(id)) {
        sendJson(res, 404, { error: 'no such job' }, noStore)
        return true
      }
      if (req.method === 'POST' && m[2] === '/accept') {
        sendJson(res, 200, { job: acceptJob(id) }, noStore)
        return true
      }
      if (req.method === 'POST' && m[2] === '/draft') {
        const modelCall = deps.builder?.().modelCall
        if (!modelCall) {
          sendJson(res, 400, { error: 'Drafting the steps needs a model: add a model key under Models.' }, noStore)
          return true
        }
        const titles = Object.fromEntries(listConnectedContextApps().map((a) => [a.appName, a.title]))
        sendJson(res, 200, { job: await draftJobFromExamples(modelCall, id, titles) }, noStore)
        return true
      }
      if (req.method === 'POST' && (m[2] === '/steps/use' || m[2] === '/steps/discard')) {
        sendJson(res, 200, { job: settleProposedSteps(id, m[2] === '/steps/use') }, noStore)
        return true
      }
      if (req.method === 'POST' && m[2] === '/answer') {
        const body = await deps.readJsonBody(req)
        sendJson(res, 200, { job: answerJobQuestion(id, Number(body.question), { option: typeof body.option === 'number' ? body.option : undefined, text: body.text as string | undefined }) }, noStore)
        return true
      }
      if (req.method === 'PUT' && !m[2]) {
        const body = await deps.readJsonBody(req)
        const { space: _s, agent: _a, ...rest } = body
        sendJson(res, 200, { job: updateJob(id, rest as JobInput) }, noStore)
        return true
      }
      if (req.method === 'DELETE' && !m[2]) {
        sendJson(res, 200, { deleted: deleteJob(id) }, noStore)
        return true
      }
    }
    return false
  }

  async function handleContextRoute(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
    if (!pathname.startsWith('/context/')) return false
    try {
      if ((pathname === '/context/scope' || pathname.startsWith('/context/scope/') || pathname === '/context/jobs' || pathname.startsWith('/context/jobs/')) && (await handleScopeRoute(req, res, pathname))) return true
      if (req.method === 'GET' && pathname === '/context/notes') {
        const q = queryParams(req)
        const get = (k: string) => q.get(k) || undefined
        const space = get('space')
        const notes = searchNotes({ query: get('query'), kind: get('kind'), about: get('about'), source: get('source'), from: get('from'), to: get('to'), limit: Number(get('limit')) || 50, ...(space && space !== 'all' ? { space } : {}) })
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
        for (const k of ['kind', 'text', 'about', 'date', 'link', 'sensitive']) if (body[k] !== undefined) patch[k] = body[k]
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
      if (pathname === '/context/people' || pathname.startsWith('/context/people/')) {
        if (req.method === 'GET' && pathname === '/context/people') {
          const space = queryParams(req).get('space') || undefined
          const allPeople = readPeople()
          const people = space && space !== 'all' ? allPeople.filter((p) => matchesSpace(p.space, space)) : allPeople
          sendJson(res, 200, { people, areas: AREAS }, noStore)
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
          const space = queryParams(req).get('space') || undefined
          const allPlans = planViews(undefined, true)
          const plans = space && space !== 'all' ? allPlans.filter((p) => matchesSpace(p.space, space)) : allPlans
          const allPeople = readPeople()
          const people = (space && space !== 'all' ? allPeople.filter((p) => matchesSpace(p.space, space)) : allPeople).map((p) => ({ id: p.id, name: p.name }))
          sendJson(res, 200, { plans, people }, noStore)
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
          const space = queryParams(req).get('space') || undefined
          const allDocs = readLibrary()
          const documents = space && space !== 'all' ? allDocs.filter((d) => matchesSpace(d.space, space)) : allDocs
          sendJson(res, 200, { documents, canReadTerms: Boolean(deps.terms) }, noStore)
          return true
        }
        if (req.method === 'POST' && pathname === '/context/library') {
          sendJson(res, 201, { document: createDoc(await deps.readJsonBody(req, 2_000_000)) }, noStore)
          return true
        }
        if (req.method === 'POST' && pathname === '/context/library/upload-pdf') {
          try {
            const body = await deps.readJsonBody(req, 15_000_000)
            const b64 = String(body.dataBase64 ?? '').replace(/^data:[^;]+;base64,/, '').trim()
            if (!b64) {
              sendJson(res, 400, { error: 'PDF file data is required.' }, noStore)
              return true
            }
            const text = extractPdfText(Buffer.from(b64, 'base64'))
            const rawName = String(body.title ?? body.filename ?? 'Uploaded PDF').replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim()
            const title = (rawName || 'Uploaded PDF').slice(0, 120)
            const doc = createDoc({
              title,
              type: 'other',
              text: text.slice(0, 300_000),
              tag: 'documents',
              ...(typeof body.space === 'string' ? { space: body.space } : {}),
              ...(typeof body.sensitive === 'boolean' ? { sensitive: body.sensitive } : {}),
            })
            sendJson(res, 201, { document: doc, chars: text.length, preview: text.slice(0, 600) }, noStore)
          } catch (err) {
            const status = err instanceof PdfExtractError || err instanceof ContextError ? 400 : 500
            sendJson(res, status, { error: err instanceof Error ? err.message : String(err) }, noStore)
          }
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
      if (pathname === '/context/targets' || pathname.startsWith('/context/targets/') || pathname === '/context/profile') {
        if (req.method === 'GET' && pathname === '/context/targets') {
          const space = queryParams(req).get('space') || undefined
          const allTargets = targetViews(undefined, undefined, true)
          const targets = space && space !== 'all' ? allTargets.filter((t) => matchesSpace(t.space, space)) : allTargets
          sendJson(res, 200, { profile: readProfile(space && space !== 'all' ? space : undefined), targets, goals: deps.goals?.() ?? [] }, noStore)
          return true
        }
        if (req.method === 'PUT' && pathname === '/context/profile') {
          const body = await deps.readJsonBody(req)
          const spaceId = normalizeSpaceId(typeof body.space === 'string' ? body.space : undefined)
          if (spaceId === DEFAULT_SPACE_ID && deps.writeProfile) {
            deps.writeProfile(body)
            sendJson(res, 200, { profile: readProfile(DEFAULT_SPACE_ID) }, noStore)
            return true
          }
          const profile = writeSpaceProfile(spaceId, body)
          sendJson(res, 200, { profile }, noStore)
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
          const space = queryParams(req).get('space') || undefined
          const all = listAgentsInfo()
          const filtered = space && space !== 'all' ? all.filter((a) => matchesSpace(getAgentSpace(a.name), space)) : all
          sendJson(res, 200, describeAgentAccess(filtered), noStore)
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
      const mcpToolsMatch = pathname.match(/^\/context\/mcp\/([^/]+)\/tools$/)
      if (mcpToolsMatch && req.method === 'GET') {
        const appName = decodeURIComponent(mcpToolsMatch[1]!)
        const app = resolveConnectedMcpApp(appName)
        if (!app) {
          sendJson(res, 404, { error: `connected app "${appName}" not found` }, noStore)
          return true
        }
        const fresh = queryParams(req).get('fresh') === '1'
        const tools = await listReadOnlyMcpTools(appName, fresh)
        sendJson(res, 200, { appName: app.appName, title: app.title, keySet: app.keySet, tools }, noStore)
        return true
      }
      if (req.method === 'GET' && pathname === '/context/sources') {
        const space = queryParams(req).get('space') || undefined
        const allSources = readSources()
        const sources = space && space !== 'all' ? allSources.filter((s) => matchesSpace(s.space, space)) : allSources
        sendJson(res, 200, { sources: sources.map(describeSource), canSaveKeys: deps.secretsProtected }, noStore)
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
        const source = createSource({
          name: body.name as string,
          kind: 'file',
          mode: 'records',
          noteKind: body.noteKind as string | undefined,
          ...(typeof body.space === 'string' ? { space: body.space } : {}),
          ...(typeof body.sensitive === 'boolean' ? { sensitive: body.sensitive } : {}),
          columns: body.columns as string[] | undefined,
          rows: 0,
        })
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
        const pending = getSource(approveMatch[1]!)
        if (!pending?.draft) {
          sendJson(res, 404, { error: 'no such proposal' }, noStore)
          return true
        }
        if (pending.kind === 'mcp' && !mcpSourceReady(pending.mcp)) {
          throw new ContextError(`"${pending.name}" needs its app signed in on Apps & Gateways before accepting`)
        }
        const approved = approveSource(pending.id)!
        if (approved.mode === 'records') sendJson(res, 200, { source: describeSource(approved) }, noStore)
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
        // One conversation per space; its drafts land in that space.
        const querySpace = queryParams(req).get('space') || undefined
        if (req.method === 'GET' && pathname === '/context/builder') {
          sendJson(res, 200, { ...readBuilder(querySpace), ready: Boolean(builder.modelCall) }, noStore)
          return true
        }
        if (req.method === 'DELETE' && pathname === '/context/builder') {
          sendJson(res, 200, { ...resetBuilder(querySpace), ready: Boolean(builder.modelCall) }, noStore)
          return true
        }
        if (req.method === 'POST' && pathname === '/context/builder/messages') {
          const body = await deps.readJsonBody(req)
          const space = typeof body.space === 'string' ? body.space : querySpace
          sendJson(res, 200, { ...(await answerBuilder(body.text, { ...builder, ...(space ? { space } : {}) })), ready: true }, noStore)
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

