// The space's shared context over HTTP, for the console's Context page
// (web/context-page.ts) and Agent Config's Guardrails tab:
//
//   GET    /context/scope?space=          space profile, rules, apps, jobs, suggestions, documents
//   PUT    /context/scope/rules           { space?, rules }
//   PUT    /context/scope/apps            { space?, apps }
//   PUT    /context/profile               { space?, about?, businessKind? }
//
//   POST   /context/jobs                  { space?, name, ... }
//   POST   /context/jobs/suggest          { space?, text }   suggest recurring jobs from pasted emails/chats
//   PUT    /context/jobs/:id              edit steps, rules, handoffs, examples, docs, facts
//   DELETE /context/jobs/:id              remove a job or dismiss a suggestion
//   POST   /context/jobs/:id/accept       promote a suggested job to a space job
//   POST   /context/jobs/:id/draft        draft steps, tools & clarifying questions, and suggest a model ({ mode: 'model' }: only that)
//   POST   /context/jobs/:id/steps/use    accept drafted steps
//   POST   /context/jobs/:id/steps/discard drop drafted steps
//   POST   /context/jobs/:id/answer       answer one clarifying question (adds a rule or handoff)
//
//   GET    /context/library?space=        list documents in a space
//   POST   /context/library               { title, type?, tag?, link?, space?, text }
//   POST   /context/library/upload-pdf    { filename?, title?, dataBase64, space? }
//   GET    /context/library/:id           document metadata + full text
//   PUT    /context/library/:id           update metadata or replace text
//   DELETE /context/library/:id           delete document (and detach from jobs)
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AgentConfig } from '#core/agent-config.js'
import type { ModelCall } from '#core/run-agent.js'
import { DEFAULT_SPACE_ID, getAgentSpace, matchesSpace, normalizeSpaceId } from '#core/spaces.js'
import { acceptJob, answerJobQuestion, automateNext, createJob, deleteJob, getJob, jobReadiness, readAllJobs, readJobs, setJobAgent, settleProposedSteps, updateJob, type JobInput, type WorkJob } from '#core/context/jobs.js'
import { draftJobFromExamples } from '#core/context/job-draft.js'
import { suggestJobsFromRuns } from '#core/context/job-runs.js'
import { suggestJobsFromText } from '#core/context/job-suggest.js'
import { createDoc, deleteDoc, readDocText, readLibrary, updateDoc } from '#core/context/library.js'
import { ContextError } from '#core/context/lists.js'
import { listConnectedContextApps } from '#core/context/mcp-bridge.js'
import { extractPdfText, PdfExtractError } from '#core/context/pdf-text.js'
import { readProfile, writeSpaceProfile } from '#core/context/profile.js'
import { markRunsChecked, readScope, writeScopeApps, writeScopeRules } from '#core/context/space-scope.js'
import { DEFAULT_SPACE_MAX_PINNED_CHARS, getMemoryStore, pinnedCharsUsed } from '#core/memory.js'
import { modelChoices, modelKeyEnvVar } from '../global-config.js'
import { jobLink, startJobSync, type JobLinkState } from '../job-skill-sync.js'
import { modelForJob, readyModel } from '../new-agent-defaults.js'
import { queryParams, sendError, sendJson, type ReadJsonBodyFn } from './respond.js'

export interface ContextRoutesDeps {
  readJsonBody: ReadJsonBodyFn
  /** Optional legacy profile writer for the default space. */
  writeProfile?: (input: { about?: unknown; businessKind?: unknown }) => unknown
  /** Workspace agents, for Space Context job linking and weekly run checks. */
  agents?: () => { name: string; displayName?: string; context: AgentConfig['context'] }[]
  /** Workspace model call used for job suggestions, drafting job steps from examples, and weekly run checks. */
  contextModel?: () => ModelCall | undefined
  /** The model a new agent starts on when its job names none (the one Build an agent uses). */
  pickDefaultModel?: () => Parameters<typeof readyModel>[0]
  /** @deprecated Legacy alias for contextModel; kept optional so older project templates compile unchanged. */
  builder?: () => { modelCall?: ModelCall }
  /** @deprecated Kept optional so older project templates compile unchanged. */
  secretsProtected?: boolean
  /** @deprecated Kept optional so older project templates compile unchanged. */
  setSecret?: (name: string, value: string) => Promise<void>
  /** @deprecated Kept optional so older project templates compile unchanged. */
  unsetSecret?: (name: string) => Promise<void>
  /** @deprecated Kept optional so older project templates compile unchanged. */
  goals?: () => { id: string; goal: string }[]
  /** @deprecated Kept optional so older project templates compile unchanged. */
  workflows?: () => unknown[]
  /** @deprecated Kept optional so older project templates compile unchanged. */
  oversightModel?: () => unknown
}

/** For a job an agent runs as a skill: whether the two still match. */
function optionalLink(job: WorkJob): { link?: JobLinkState } {
  const link = jobLink(job)
  return link ? { link: link.state } : {}
}

export function createContextRoutes(deps: ContextRoutesDeps) {
  const noStore = { noStore: true }
  const getContextModel = (): ModelCall | undefined => deps.contextModel?.() ?? deps.builder?.().modelCall

  // Once a week per space, agents' runs are looked at for work they couldn't
  // handle; it runs in the background, and its suggestions show on a later load.
  const RUNS_CHECK_MS = 7 * 24 * 60 * 60 * 1000
  function checkRunsWeekly(space: string | undefined, agents: { name: string; displayName?: string }[]) {
    const modelCall = getContextModel()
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
    const allWorkspaceAgents = deps.agents?.() ?? []
    const knownAgentNames = new Set(allWorkspaceAgents.map((a) => a.name))
    const models = modelChoices()
    const preferred = deps.pickDefaultModel?.()
    const withReadiness = (j: WorkJob) => ({
      ...j,
      ...(j.agent && allWorkspaceAgents.length && !knownAgentNames.has(j.agent) ? { agentMissing: true } : {}),
      ...optionalLink(j),
      ...(j.agent ? {} : { startsOn: modelForJob(j, preferred, models) ?? null }),
      readiness: jobReadiness(j, readyApps),
    })
    const agents = allWorkspaceAgents.filter((a) => matchesSpace(getAgentSpace(a.name), space))
    checkRunsWeekly(space, agents)
    return {
      space: normalizeSpaceId(space),
      profile: readProfile(space),
      rules: scope.rules,
      apps: scope.apps.map((a) => {
        const app = connected.find((c) => c.appName === a.appName)
        return { ...a, title: app?.title ?? a.appName, connected: Boolean(app), keySet: Boolean(app?.keySet) }
      }),
      connectedApps: connected.map((a) => ({ appName: a.appName, title: a.title, keySet: a.keySet, tools: a.tools })),
      models: models.map((m) => ({ provider: m.provider, model: m.model, ...(m.about ? { about: m.about } : {}), ...(m.cost ? { cost: m.cost } : {}) })),
      defaultModel: readyModel(preferred) ?? null,
      jobs: all.filter((j) => !j.draft).map(withReadiness),
      suggestions: all.filter((j) => j.draft).map(withReadiness),
      automateNext: automateNext(all, readyApps)?.id ?? null,
      agents: agents.map((a) => ({ name: a.name, ...(a.displayName ? { displayName: a.displayName } : {}) })),
      documents: readLibrary()
        .filter((d) => matchesSpace(d.space, space))
        .map((d) => ({
          id: d.id,
          title: d.title,
          type: d.type,
          chars: d.chars,
          updatedAt: d.updatedAt,
        })),
      memories: getMemoryStore().list('space', normalizeSpaceId(space)),
      memoryBudget: {
        pinnedChars: pinnedCharsUsed(getMemoryStore().list('space', normalizeSpaceId(space))),
        maxPinnedChars: DEFAULT_SPACE_MAX_PINNED_CHARS,
      },
      canSuggest: Boolean(getContextModel()),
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
      const modelCall = getContextModel()
      if (!modelCall) {
        sendJson(res, 400, { error: 'Suggesting jobs needs a model: add a model key under Models.' }, noStore)
        return true
      }
      const made = await suggestJobsFromText(modelCall, body.text, spaceOf(body))
      sendJson(res, 200, { suggested: made.length, scope: describeScope(spaceOf(body)) }, noStore)
      return true
    }
    const m = pathname.match(/^\/context\/jobs\/(job_[a-f0-9]+)(\/accept|\/draft|\/steps\/use|\/steps\/discard|\/answer|\/unlink)?$/)
    if (m) {
      const id = m[1]!
      if (!getJob(id)) {
        sendJson(res, 404, { error: 'no such job' }, noStore)
        return true
      }
      startJobSync(id)
      if (req.method === 'POST' && m[2] === '/accept') {
        sendJson(res, 200, { job: acceptJob(id) }, noStore)
        return true
      }
      if (req.method === 'POST' && m[2] === '/unlink') {
        sendJson(res, 200, { job: setJobAgent(id, undefined) }, noStore)
        return true
      }
      if (req.method === 'POST' && m[2] === '/draft') {
        const modelCall = getContextModel()
        if (!modelCall) {
          sendJson(res, 400, { error: 'Context Builder needs a model: add a model key under Models.' }, noStore)
          return true
        }
        const body = await deps.readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const mode = body.mode === 'tools' || body.mode === 'model' ? body.mode : 'all'
        const replaceSteps = body.replaceSteps === true
        sendJson(res, 200, { job: await draftJobFromExamples(modelCall, id, listConnectedContextApps(), { mode, replaceSteps, models: modelChoices() }) }, noStore)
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
        const { space: _s, agent: _a, skill: _sk, ...rest } = body
        if (rest.model && !modelKeyEnvVar(String((rest.model as Record<string, unknown>).provider))) throw new ContextError('Choose a model from the list.')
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

      if (pathname === '/context/library' || pathname.startsWith('/context/library/')) {
        if (req.method === 'GET' && pathname === '/context/library') {
          const space = queryParams(req).get('space') || undefined
          const allDocs = readLibrary()
          const documents = space && space !== 'all' ? allDocs.filter((d) => matchesSpace(d.space, space)) : allDocs
          sendJson(res, 200, { documents }, noStore)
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
            })
            sendJson(res, 201, { document: doc, chars: text.length, preview: text.slice(0, 600) }, noStore)
          } catch (err) {
            const status = err instanceof PdfExtractError || err instanceof ContextError ? 400 : 500
            sendJson(res, status, { error: err instanceof Error ? err.message : String(err) }, noStore)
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
          const id = m[1]!
          if (!deleteDoc(id)) {
            sendJson(res, 404, { error: 'no such document' }, noStore)
          } else {
            for (const j of readAllJobs()) {
              if (j.docs.includes(id)) updateJob(j.id, { docs: j.docs.filter((d) => d !== id) })
            }
            sendJson(res, 200, { deleted: true }, noStore)
          }
          return true
        }
        return false
      }

      return false
    } catch (err) {
      if (err instanceof ContextError) sendError(res, 400, err, noStore)
      else sendError(res, 500, err, noStore)
      return true
    }
  }

  return { handleContextRoute }
}
