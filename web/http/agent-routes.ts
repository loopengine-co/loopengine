// HTTP routes for building an agent and evaluating it:
// - POST /agents/build                   Build an agent (the Build an agent dialog)
// - GET  /agents/build/options?space=    What the dialog can attach: the space's apps, shared tools
// - POST /agents/:name/duplicate         Copy an agent with its apps, tools and guardrails
// - GET/POST /agents/:name/webhooks, DELETE /agents/:name/webhooks/:id
// - GET/PUT /agents/:name/eval-seed      The Evaluate tab's starting inputs, jobs, skills and signals
// - POST /agents/:name/evaluate          Run 1 dry-run test case (zero external writes!)
// - POST /agents/:name/evaluate/teach    Mark Good or Edit & Teach (updates skill/prompt + linked Context Job rule + golden eval)
// - POST /agents/graduate                Let a tool (or the agent) run without asking
// - GET/POST /agents/:name/tools/code    Read template/source or save a live TypeScript code tool
// - POST /agents/:name/jobs/from-context { jobId }   Give an agent a Context job, as a skill it loads when needed
// - GET/POST /workspace-tools, DELETE /workspace-tools/:name   Shared workspace tools
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname, join } from 'node:path'
import { scaffoldAgent, AgentExistsError, AgentModelError, AgentNameError, type AgentTemplateOptions } from '../../bin/cli.js'
import { listConnectedContextApps } from '../../core/context/mcp-bridge.js'
import { listWorkspaceMcpApps, type WorkspaceMcpApp } from '../../core/mcp/mcp-store.js'
import {
  configureAgentMcpTools,
  installAgentMcpApp,
  listAgentMcpApps,
  McpAppCollisionError,
  McpAppManifestError,
  removeAgentMcpApp,
} from '../../core/mcp/mcp-agent-apps.js'
import type { AgentConfig, ToolDefinition } from '../../core/agent-config.js'
import { runAgent, type ModelCall, type RecordedCall } from '../../core/run-agent.js'
import { createScheduledTask, deleteScheduledTask, pauseScheduledTask, listScheduledTasks, resumeScheduledTask } from '../../core/scheduler.js'
import { createAgentTrigger, getAgentTriggerStore, listAgentTriggers, publicAgentTrigger, TriggerError } from '../../core/agent-triggers.js'
import {
  agentRunMessage,
  readAgentJob,
  readAgentJobs,
  readAgentSkillInstructions,
  readSoleAgentSkill,
  readWorkspacePolicies,
  requestedSkillFromPrompt,
  setAgentJobName,
} from '../../core/agent-jobs.js'
import { agentDir } from '../../core/agent-env.js'
import { setDefaultDecision, applyPlannedRules, readActauthConfig, updateActauthRule } from '../actauth-admin.js'
import { editAgentFile } from '../agent-file-admin.js'
import { isStaleAgentDraft, readAgentDraft, teachAgentDraft, withAgentDraft } from '../agent-drafts.js'
import { createHttpTool, HttpToolExistsError, HttpToolNameError, type HttpToolSpec } from '../http-tool-admin.js'
import { CodeToolError, codeToolsEnabled, codeToolTemplate, readCodeToolSource, saveCodeTool } from '../code-tool-admin.js'
import { attachWorkspaceToolToAgent, deleteWorkspaceTool, listWorkspaceTools, saveWorkspaceTool, WorkspaceToolError } from '../workspace-tools-admin.js'
import { addAgentEvalCase, approveAgentEvalCase, readAgentEvals, type StandIn } from '../agent-evals.js'
import { slugifyAgentName } from '../../core/agent-names.js'
import { readAgentEvalSeed, saveAgentEvalSeed } from '../agent-eval-seeds.js'
import { computeAgentSignals, type AgentSummary } from '../agent-signals.js'
import { addJobCorrectionRule, getJob, normalizeSkillId, readAllJobs, setJobAgent, skillIdForJob, type WorkJob } from '../../core/context/jobs.js'
import { ContextError } from '../../core/context/lists.js'
import { readScope } from '../../core/context/space-scope.js'
import { DEFAULT_SPACE_ID, getAgentSpace, normalizeSpaceId, setAgentSpace, SpaceError } from '../../core/spaces.js'
import { ensurePrimaryJob, PRIMARY_JOB_ID } from '../agent-self-improve.js'
import { postAgentResults } from '../agent-admin.js'
import { AgentDuplicateError, duplicateAgent } from '../agent-duplicate.js'
import { listEditableSkills, readSkill, writeSkill } from '../skills-admin.js'
import { agentNameForJob, modelForJob } from '../new-agent-defaults.js'
import { holdJobLinks, jobLink, jobSkill, markJobSynced } from '../job-skill-sync.js'
import { queryParams, sendJson } from './respond.js'


export interface AgentRouteEntry {
  config: AgentConfig
  createModelCall: () => ModelCall
  tools?: ToolDefinition[]
}

export interface AgentRoutesDeps {
  projectDir: () => string
  readJsonBody: (req: IncomingMessage, maxBytes?: number) => Promise<Record<string, unknown>>
  pickDefaultModel: () => AgentTemplateOptions['model'] | undefined
  listAgentSummaries: () => AgentSummary[]
  getEntry: (name: string) => AgentRouteEntry | undefined
  registerNewAgent: (indexPath: string) => Promise<boolean>
  attachToolLive: (agentName: string, tool: ToolDefinition) => Promise<void> | void
  installWorkspaceAppOnAgent?: (agentName: string, appName: string, options?: { mcpTools?: string[]; merge?: boolean }) => Promise<void>
  updateAgentPromptLive?: (agentName: string, systemPrompt: string) => void
  /** Records the edit as a version, and says which. */
  onMainJobEdited?: (agentName: string, workflowId: string, reason: string) => Promise<number | void> | void
  /** The published version's number, when versions are kept. */
  currentVersion?: (agentName: string, workflowId: string) => Promise<number | undefined>
  replayForRun?: (agentName: string, runId: string) => Promise<RecordedCall[]>
  resolveModelCall?: (model: NonNullable<AgentConfig['model']>) => Promise<ModelCall>
}

export interface AgentRoutes {
  handle(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean>
}

function normalizeAppToolsMap(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, string[]> = {}
  for (const [app, list] of Object.entries(raw as Record<string, unknown>)) {
    const cleanApp = app.trim()
    if (!cleanApp || !Array.isArray(list)) continue
    const tools = [...new Set(list.map((t) => String(t).trim()).filter(Boolean))]
    if (tools.length) out[cleanApp] = tools
  }
  return out
}

function manifestToolDecisions(appName: string): Map<string, 'allow' | 'ask' | 'deny'> {
  return new Map(
    (listConnectedContextApps().find((a) => a.appName === appName)?.tools ?? []).map((t) => [t.remote, t.decision]),
  )
}

function snapshotDirPaths(root: string, prefix = ''): Set<string> {
  const out = new Set<string>()
  if (!existsSync(root)) return out
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    out.add(rel)
    if (entry.isDirectory()) {
      for (const child of snapshotDirPaths(join(root, entry.name), rel)) out.add(child)
    }
  }
  return out
}

function rollbackCreatedPaths(root: string, preexisting: Set<string>, prefix = ''): void {
  if (!existsSync(root)) return
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    const full = join(root, entry.name)
    if (!preexisting.has(rel)) {
      rmSync(full, { recursive: true, force: true })
    } else if (entry.isDirectory()) {
      rollbackCreatedPaths(full, preexisting, rel)
    }
  }
}

function assertRequestedManifestTools(appName: string, requested: string[], manifestTools: Map<string, 'allow' | 'ask' | 'deny'>): void {
  if (!requested.length || !manifestTools.size) return
  const unknown = requested.filter((r) => !manifestTools.has(r))
  if (unknown.length) {
    throw new McpAppManifestError(`${appName} has no tool named ${unknown.join(', ')}.`)
  }
}

/** Adds a taught rule (or an example of a better answer) to the end of a prompt. */
function appendRuleToPrompt(prompt: string, line: string, isRule: boolean): string {
  return `${prompt.trim()}\n- ${isRule ? 'Rule: ' : ''}${line}`
}

/** Inserts a taught rule line into the `Rules:` section of a Skill body (creating
 * one right before `Hand it to a person when:` if hand-offs exist without a Rules
 * section), so taught rules never land under hand-offs. */
function appendRuleToSkillBody(body: string, ruleLine: string): string {
  const trimmed = body.trim()
  const bullet = `- ${ruleLine}`
  if (!trimmed) return `Rules:\n${bullet}`
  const lines = trimmed.split(/\r?\n/)
  const isSectionHeader = (line: string): boolean => {
    const s = line.trim()
    if (!s) return false
    if (/^#{1,6}\s+\S/.test(s)) return true
    if (/^[-*+]\s|^\d+[.)]\s/.test(s)) return false
    return /^[A-Z][A-Za-z0-9 ()_-]+:\s*$/.test(s)
  }

  const rulesIdx = lines.findIndex((l) => /^(?:#{1,6}\s+)?Rules:?\s*$/i.test(l.trim()))
  if (rulesIdx >= 0) {
    let end = lines.length
    for (let i = rulesIdx + 1; i < lines.length; i++) {
      if (isSectionHeader(lines[i]!)) {
        end = i
        break
      }
    }
    let insertAt = end
    while (insertAt > rulesIdx + 1 && !lines[insertAt - 1]!.trim()) insertAt--
    lines.splice(insertAt, 0, bullet)
    return lines.join('\n')
  }

  const handoffIdx = lines.findIndex((l) => /^(?:#{1,6}\s+)?Hand it to a person when:?\s*$/i.test(l.trim()))
  if (handoffIdx >= 0) {
    let insertAt = handoffIdx
    while (insertAt > 0 && !lines[insertAt - 1]!.trim()) insertAt--
    const toInsert = insertAt > 0 ? ['', 'Rules:', bullet, ''] : ['Rules:', bullet, '']
    lines.splice(insertAt, handoffIdx - insertAt, ...toInsert)
    return lines.join('\n')
  }

  return `${trimmed}\n\nRules:\n${bullet}`
}

async function attachWorkspaceMcpApp(
  agentName: string,
  workspaceApp: WorkspaceMcpApp,
  options?: { mcpTools?: string[]; merge?: boolean },
): Promise<void> {
  const appName = workspaceApp.name
  const manifestTools = manifestToolDecisions(appName)
  if (options?.mcpTools?.length) {
    assertRequestedManifestTools(appName, options.mcpTools, manifestTools)
  }
  const existing = listAgentMcpApps(agentName).find((a) => a.name === appName)
  if (!existing) {
    await installAgentMcpApp(agentName, workspaceApp.spec, options?.mcpTools?.length ? { mcpTools: options.mcpTools } : {})
    return
  }
  if (options?.merge && options.mcpTools?.length && existing.mcp) {
    const existingRemotes = new Set(existing.mcp.tools.map((t) => t.remote))
    const toAdd = options.mcpTools.filter((r) => !existingRemotes.has(r))
    if (!toAdd.length) return
    // Only the new tools get a permission; the agent's own rules stay as they are.
    configureAgentMcpTools(agentName, appName, workspaceApp.spec.replace(/^file:/, ''), [
      ...existing.mcp.tools.map((t) => ({ remote: t.remote })),
      ...toAdd.map((remote) => ({ remote, ifNoRule: manifestTools.get(remote) ?? ('ask' as const) })),
    ])
  }
}

function trimInstalledMcpTools(agentName: string, workspaceApp: WorkspaceMcpApp, wantedRemotes: string[]): void {
  const appName = workspaceApp.name
  const existing = listAgentMcpApps(agentName).find((a) => a.name === appName)
  if (!existing?.mcp) return
  const manifestTools = manifestToolDecisions(appName)
  assertRequestedManifestTools(appName, wantedRemotes, manifestTools)
  if (!wantedRemotes.length) return
  const wantedSet = new Set(wantedRemotes)
  const currentRemotes = existing.mcp.tools.map((t) => t.remote)
  if (currentRemotes.length === wantedRemotes.length && currentRemotes.every((r) => wantedSet.has(r))) return
  const choice = wantedRemotes.map((remote) => ({ remote, ifNoRule: manifestTools.get(remote) ?? ('ask' as const) }))
  configureAgentMcpTools(agentName, appName, workspaceApp.spec.replace(/^file:/, ''), choice)
}

export function createAgentRoutes(deps: AgentRoutesDeps): AgentRoutes {
  async function attachAppToAgent(
    agentName: string,
    appName: string,
    options?: { mcpTools?: string[]; merge?: boolean },
  ): Promise<boolean> {
    const workspaceApp = listWorkspaceMcpApps().find((a) => a.name === appName)
    // Older workspaces (e.g. create-loopengine <0.8.9) pass a 2-arg
    // `installWorkspaceAppOnAgent(agentName, appName)` that drops `options.mcpTools`
    // and attaches every read-only tool. Handle real workspace MCP apps directly here
    // whenever the host callback doesn't accept `options` (or isn't provided).
    // Merging tools into an app the agent already has is always done here: older
    // hosts' own merge can rewrite the agent's permission rules.
    const merging = Boolean(options?.merge) && listAgentMcpApps(agentName).some((a) => a.name === appName)
    if (workspaceApp && (merging || !deps.installWorkspaceAppOnAgent || deps.installWorkspaceAppOnAgent.length < 3)) {
      await attachWorkspaceMcpApp(agentName, workspaceApp, options)
      return true
    }
    if (deps.installWorkspaceAppOnAgent) {
      await deps.installWorkspaceAppOnAgent(agentName, appName, options)
      // Safety net: if a host wrapper ignored `options.mcpTools` on a new agent,
      // trim the installed app down to the requested tools.
      if (workspaceApp && options?.mcpTools?.length && !options.merge) {
        trimInstalledMcpTools(agentName, workspaceApp, options.mcpTools)
      }
      return true
    }
    throw new ContextError(`App "${appName}" is not connected in this workspace.`)
  }

  /** Gives an agent what a Context job uses: each app, with the tools listed
   * for it (none: the app's default ones). If one can't be attached, those
   * attached before it are taken off again. Returns the apps attached. */
  async function attachJobApps(name: string, wanted: Record<string, string[]>): Promise<string[]> {
    const connected = listWorkspaceMcpApps()
    // Check every requested tool before changing anything.
    for (const [app, tools] of Object.entries(wanted)) {
      if (tools.length && connected.some((a) => a.name === app)) assertRequestedManifestTools(app, tools, manifestToolDecisions(app))
    }
    const before = new Map(listAgentMcpApps(name).map((a) => [a.name, a.mcp?.tools.map((t) => ({ remote: t.remote })) ?? []]))
    const appsAttached: string[] = []
    try {
      for (const [app, tools] of Object.entries(wanted)) {
        try {
          if (await attachAppToAgent(name, app, tools.length ? { mcpTools: tools, merge: true } : undefined)) appsAttached.push(app)
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          if (!tools.length && /\balready attached\b/i.test(msg)) continue
          throw err
        }
      }
    } catch (err) {
      for (const app of Object.keys(wanted)) {
        const had = before.get(app)
        const appDir = connected.find((a) => a.name === app)?.spec.replace(/^file:/, '')
        try {
          if (!had) removeAgentMcpApp(name, app)
          // Back to the tools it had; their permission rules were never touched.
          else if (appDir && had.length) configureAgentMcpTools(name, app, appDir, had)
        } catch {}
      }
      throw err
    }
    return appsAttached
  }

  /** Brings a linked job's skill, tools and tests up to date with its page. */
  async function updateLinkedJob(job: WorkJob, replace: boolean): Promise<{ status: number; body: Record<string, unknown> }> {
    const link = jobLink(job)
    const entry = job.agent ? deps.getEntry(job.agent) : undefined
    if (!link || !job.agent || !job.skill || !entry) return { status: 400, body: { error: 'This job isn\u2019t linked to a skill on this agent.' } }
    if (link.state === 'both-changed' && !replace) {
      return { status: 409, body: { error: `The skill "${job.skill}" was also changed on the agent. Updating replaces it with this job.`, needsReplace: true } }
    }
    const appsAttached = await attachJobApps(job.agent, link.newTools)
    if (link.textChanged) writeSkill(job.agent, job.skill, jobSkill(job))
    const mainJob = ensurePrimaryJob(job.agent, entry.config).id
    addExampleCases(job.agent, mainJob, link.newExamples)
    markJobSynced(job.id, { keepSkill: !link.textChanged })
    if (mainJob === PRIMARY_JOB_ID) await deps.onMainJobEdited?.(job.agent, mainJob, `Updated skill "${job.skill}" from its Context job`)
    return { status: 200, body: { ok: true, agent: job.agent, skill: job.skill, appsAttached } }
  }

  function addExampleCases(name: string, workflowId: string, inputs: string[]): void {
    for (const input of inputs) {
      try {
        const saved = readAgentEvals(agentDir(name), workflowId).cases.some((c) => c.params?.input?.trim() === input.trim())
        if (!saved) addAgentEvalCase(agentDir(name), workflowId, { params: { input } })
      } catch {
        // The agent keeps a limited number of tests
      }
    }
  }

  async function buildAgent(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const jobId = typeof body.jobId === 'string' ? body.jobId.trim() : ''
    const contextJob = jobId ? getJob(jobId) : undefined
    if (jobId && !contextJob && body.name === undefined && body.displayName === undefined) throw new ContextError('This job no longer exists.')
    if (contextJob && !contextJob.result?.trim() && contextJob.steps.length === 0) {
      throw new ContextError('Describe the result or add usual steps for this job first before building an agent.')
    }
    // One click on the job's page: only the job is given, and it has all the
    // agent needs, so its name, space, prompt and model are worked out here.
    const fromJobAlone = contextJob && body.name === undefined && body.displayName === undefined ? contextJob : undefined
    if (fromJobAlone?.agent && deps.getEntry(fromJobAlone.agent)) {
      throw new ContextError(`Agent "${fromJobAlone.agent}" already does this job. Unlink it first to build another.`)
    }
    const spaceId = normalizeSpaceId(fromJobAlone ? fromJobAlone.space : typeof body.space === 'string' ? body.space : undefined)
    const named = fromJobAlone
      ? agentNameForJob(fromJobAlone, (n) => Boolean(deps.getEntry(n)) || ['', '.ts', '.js'].some((ext) => existsSync(join(deps.projectDir(), 'agents', `${n}${ext}`))))
      : undefined

    const rawDisplay = named?.displayName ?? String(body.displayName ?? body.name ?? '').trim()
    const rawName = named?.name ?? String(body.name ?? slugifyAgentName(rawDisplay)).trim()
    const name = slugifyAgentName(rawName || rawDisplay)
    const basePrompt = String(body.systemPrompt ?? '').trim()
    const extraInstructions = String(body.instructions ?? body.workflowInstructions ?? '').trim()
    const systemPrompt =
      (basePrompt && extraInstructions && extraInstructions !== basePrompt && !basePrompt.includes(extraInstructions)
        ? `${basePrompt}\n\n${extraInstructions}`
        : basePrompt || extraInstructions) ||
      (contextJob ? `You are the ${rawDisplay || name} agent. Follow the relevant skill for each request and work accurately with the tools available to you.` : '') ||
      `You are the ${rawDisplay || name} agent. Work accurately with the tools available to you.`

    // Pick model: explicit body.model -> the job's (chosen, else suggested) -> workspace default
    let model = deps.pickDefaultModel()
    if (contextJob && !body.model) {
      const start = modelForJob(contextJob, model)
      if (start && !start.keyMissing) {
        model = { provider: start.provider, ...(start.model ? { model: start.model } : {}) } as AgentTemplateOptions['model']
      } else if (fromJobAlone) {
        throw new ContextError(start
          ? `The model chosen for this job, ${start.model ?? start.provider}, has no key. Add one under Models, or choose another model.`
          : 'No model is ready for a new agent. Add a key under Models first.')
      }
    }
    if (body.model && typeof body.model === 'object') {
      const m = body.model as Record<string, unknown>
      if (typeof m.provider === 'string' && m.provider.trim()) {
        model = {
          provider: m.provider.trim() as NonNullable<AgentTemplateOptions['model']>['provider'],
          ...(typeof m.model === 'string' && m.model.trim() ? { model: m.model.trim() } : {}),
        }
      }
    }

    const targetDir = join(deps.projectDir(), 'agents', name)
    const dirExistedBefore = existsSync(targetDir)
    const preexistingEntries = dirExistedBefore ? snapshotDirPaths(targetDir) : undefined

    const indexPath = await scaffoldAgent(deps.projectDir(), name, {
      ...(rawDisplay && rawDisplay !== name ? { displayName: rawDisplay } : {}),
      systemPrompt,
      ...(model ? { model } : {}),
    })

    let scheduleId: string | undefined
    let spaceAssigned = false
    try {
      // Always start safely in Shadow / Ask-me-first mode
      setDefaultDecision(name, 'ask')

      // `agents/<name>/index.ts` is the single source of truth for the primary `main` job
      // (no mirrored `skills/main/SKILL.md` file). Only persist an explicit summary description if provided.
      const wfTitle = rawDisplay || name
      const explicitSummary = String(body.summary ?? '').trim()
      if (explicitSummary) {
        setAgentJobName(agentDir(name), PRIMARY_JOB_ID, { description: explicitSummary })
      }

      // When built from a Context Job, the Job title becomes the Skill description
      // and the Job's steps (plus attached docs, job rules & hand-offs) become the
      // Skill body. Shared space rules are injected live on every run so removing
      // one takes effect immediately.
      let createdSkillId: string | undefined
      let createdSkillDesc: string | undefined
      if (contextJob) {
        const taken = new Set(listEditableSkills(name).map((x) => x.id))
        const preferredSkillId = normalizeSkillId(body.skillId) ?? contextJob.skillId ?? contextJob.proposal?.skillId
        createdSkillId = skillIdForJob(contextJob.name, taken, preferredSkillId)
        createdSkillDesc = contextJob.name.trim()
        writeSkill(name, createdSkillId, jobSkill(contextJob))
      }

      // Optional custom HTTP tool created inline during Build
      if (body.httpTool && typeof body.httpTool === 'object') {
        const ht = body.httpTool as Record<string, unknown>
        if (typeof ht.name === 'string' && ht.name.trim() && typeof ht.url === 'string' && ht.url.trim()) {
          const url = ht.url.trim()
          const givenFields = Array.isArray(ht.fields) && ht.fields.length ? (ht.fields as HttpToolSpec['fields']) : []
          const inferredFields: HttpToolSpec['fields'] = givenFields.length
            ? givenFields
            : [...new Set([...url.matchAll(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g)].map((m) => m[1]!))].map((f) => ({
                name: f,
                type: 'string',
                description: f,
                required: true,
              }))
          const spec: HttpToolSpec = {
            name: ht.name.trim(),
            description: String(ht.description ?? `HTTP tool ${ht.name}`).trim(),
            method: (['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(String(ht.method ?? 'GET').toUpperCase())
              ? String(ht.method ?? 'GET').toUpperCase()
              : 'GET') as HttpToolSpec['method'],
            url,
            fields: inferredFields,
            headers: Array.isArray(ht.headers) ? (ht.headers as HttpToolSpec['headers']) : [],
            sendFieldsAsJsonBody: Boolean(ht.sendFieldsAsJsonBody),
            safe: ht.safe !== false && String(ht.method ?? 'GET').toUpperCase() === 'GET',
          }
          await createHttpTool(name, spec)
          applyPlannedRules(name, [{
            name: `allow-${spec.name}`,
            tool: spec.name,
            decision: spec.safe ? 'allow' : 'ask',
          }])
        }
      }

      // Optional manual TypeScript code tool created inline during Build
      if (body.codeTool && typeof body.codeTool === 'object') {
        const ct = body.codeTool as Record<string, unknown>
        if (typeof ct.name === 'string' && ct.name.trim() && typeof ct.code === 'string' && ct.code.trim()) {
          await saveCodeTool(deps.projectDir(), name, { name: ct.name.trim(), code: ct.code })
          applyPlannedRules(name, [{
            name: `tool-${ct.name.trim()}`,
            tool: ct.name.trim(),
            decision: ct.safe === true ? 'allow' : 'ask',
          }])
        }
      }

      // Optional connected workspace apps attached during Build (honoring per-app
      // tool selections from body.appTools or the linked Context Job's `tools`,
      // falling back to unaccepted `proposal.tools` when `tools` isn't saved yet).
      const jobTools = contextJob?.tools ?? contextJob?.proposal?.tools
      const appToolsMap: Record<string, string[]> = {
        ...(jobTools ?? {}),
        ...normalizeAppToolsMap(body.appTools),
      }
      const requestedApps = Array.isArray(body.apps)
        ? body.apps.map((a) => String(a).trim()).filter(Boolean)
        : [...new Set([...(contextJob?.apps ?? []), ...Object.keys(jobTools ?? {})])]
      for (const ab of requestedApps) {
        const mcpTools = appToolsMap[ab]
        try {
          await attachAppToAgent(name, ab, mcpTools?.length ? { mcpTools } : undefined)
        } catch (err) {
          if (err instanceof ContextError || err instanceof McpAppManifestError || err instanceof McpAppCollisionError) {
            throw err
          }
          throw new ContextError(`Could not attach app "${ab}": ${err instanceof Error ? err.message : String(err)}`)
        }
      }

      // Optional shared Workspace Custom Tools attached during Build
      const wsToolNames = Array.isArray(body.workspaceTools) ? body.workspaceTools.map((x) => String(x).trim()).filter(Boolean) : []
      for (const wt of wsToolNames) {
        await attachWorkspaceToolToAgent(deps.projectDir(), name, wt)
      }

      // Optional schedule (starts PAUSED until user evaluates & turns on!)
      const trigger = (body.trigger && typeof body.trigger === 'object' ? body.trigger : undefined) as
        | { kind?: string; every?: string; description?: string }
        | undefined
      if (trigger?.kind === 'schedule' && trigger.every && /^\d+[mhd]$/.test(trigger.every.trim())) {
        try {
          const schedPrompt = createdSkillId
            ? `Use the "${createdSkillId}" skill${createdSkillDesc ? `: ${createdSkillDesc}` : '.'}`
            : contextJob?.name.trim() || undefined
          const task = await createScheduledTask({
            task_name: `${wfTitle} (scheduled)`,
            agent: name,
            workflow_id: 'main',
            ...(schedPrompt ? { params: { input: schedPrompt } } : {}),
            schedule: { every: trigger.every.trim() },
          })
          postAgentResults(agentDir(name), PRIMARY_JOB_ID)
          await pauseScheduledTask(task.task_id)
          scheduleId = task.task_id
        } catch {
          // Non-fatal: user can adjust schedule later in Setup
        }
      }

      // Assign the new agent to its target Space before live registration
      if (spaceId !== DEFAULT_SPACE_ID) {
        setAgentSpace(name, spaceId)
        spaceAssigned = true
      }

      // Register live in the running server
      const registered = await deps.registerNewAgent(indexPath)

      // Seed Evaluate tab with realistic test inputs (both eval-seed and unified Eval Cases)
      const defaultSeed = createdSkillId
        ? `Use the "${createdSkillId}" skill: ${contextJob?.name || wfTitle}`
        : contextJob?.name.trim() || `Test run for ${wfTitle}: show what you would do on one typical case from this week.`
      const jobInputs = fromJobAlone?.examples.map((e) => e.input) ?? []
      const seedInputs = Array.isArray(body.exampleInputs) && body.exampleInputs.length
        ? body.exampleInputs.map((x) => String(x).trim()).filter(Boolean)
        : jobInputs.length ? jobInputs : [defaultSeed]
      saveAgentEvalSeed(name, seedInputs)
      for (const inp of seedInputs) {
        try {
          addAgentEvalCase(agentDir(name), PRIMARY_JOB_ID, { params: { input: inp } })
        } catch {}
      }

      return {
        ok: true,
        name,
        displayName: rawDisplay || name,
        space: spaceId,
        path: indexPath,
        registered,
        ...(model ? { model: model.model ?? model.provider } : {}),
        ...(createdSkillId ? { skill: createdSkillId } : {}),
        ...(scheduleId ? { scheduleId } : {}),
        evaluateUrl: `/agents/config?agent=${encodeURIComponent(name)}&tab=evaluate`,
      }
    } catch (err) {
      // Roll back the newly scaffolded agent folder (and any schedule/space assignment)
      // so retrying with the same agent ID succeeds cleanly instead of hitting 409.
      if (scheduleId) {
        await deleteScheduledTask(scheduleId).catch(() => {})
      }
      if (spaceAssigned) {
        try {
          setAgentSpace(name, DEFAULT_SPACE_ID)
        } catch {}
      }
      try {
        if (!dirExistedBefore) {
          rmSync(dirname(indexPath), { recursive: true, force: true })
        } else if (preexistingEntries) {
          rollbackCreatedPaths(dirname(indexPath), preexistingEntries)
        }
      } catch {}
      throw err
    }
  }

  // Jobs an agent is being built for right now.
  const buildingJobs = new Set<string>()

  return {
    async handle(req, res, pathname): Promise<boolean> {
      // ---- GET /agents/build/options ----
      if (req.method === 'GET' && pathname === '/agents/build/options') {
        // A space that has picked its apps offers only those, plus any apps
        // referenced by the Context Job being built so they remain visible.
        const q = queryParams(req)
        const inScope = new Set(readScope(q.get('space') || undefined).apps.map((a) => a.appName))
        const jobId = q.get('jobId') || ''
        const job = jobId ? getJob(jobId) : undefined
        if (inScope.size && job) {
          for (const a of job.apps) inScope.add(a)
          for (const a of Object.keys(job.tools ?? job.proposal?.tools ?? {})) inScope.add(a)
        }
        const connectedApps = listConnectedContextApps().filter((a) => !inScope.size || inScope.has(a.appName))
        sendJson(res, 200, { codeToolsEnabled: codeToolsEnabled(), connectedApps, workspaceTools: listWorkspaceTools() })
        return true
      }

      // ---- POST /agents/build (unified Build Agent modal) ----
      if (req.method === 'POST' && pathname === '/agents/build') {
        let jobId = ''
        try {
          const body = await deps.readJsonBody(req)
          const wanted = typeof body.jobId === 'string' ? body.jobId.trim() : ''
          // Two clicks at once (another tab, say) would build it twice.
          if (wanted && buildingJobs.has(wanted)) throw new ContextError('An agent is already being built for this job.')
          jobId = wanted
          if (jobId) buildingJobs.add(jobId)
          const built = await buildAgent(body)
          // Built from a job on the Context page: link both the agent and the Skill created for it.
          if (jobId && getJob(jobId)) {
            setJobAgent(jobId, String(built.name), typeof built.skill === 'string' ? built.skill : undefined)
            markJobSynced(jobId)
          }
          sendJson(res, 200, built)
        } catch (err) {
          const status =
            err instanceof AgentExistsError
              ? 409
              : err instanceof ContextError ||
                  err instanceof SpaceError ||
                  err instanceof AgentNameError ||
                  err instanceof AgentModelError ||
                  err instanceof CodeToolError ||
                  err instanceof HttpToolNameError ||
                  err instanceof HttpToolExistsError ||
                  err instanceof WorkspaceToolError ||
                  err instanceof McpAppManifestError ||
                  err instanceof McpAppCollisionError
                ? 400
                : 500
          sendJson(res, status, { error: err instanceof Error ? err.message : String(err) })
        } finally {
          if (jobId) buildingJobs.delete(jobId)
        }
        return true
      }

      // ---- GET / POST / DELETE /workspace-tools (Shared Workspace Custom Tools) ----
      if (pathname === '/workspace-tools') {
        if (req.method === 'GET') {
          sendJson(res, 200, { tools: listWorkspaceTools(), codeToolsEnabled: codeToolsEnabled() })
          return true
        }
        if (req.method === 'POST') {
          try {
            const body = await deps.readJsonBody(req)
            const tool = await saveWorkspaceTool(deps.projectDir(), {
              name: String(body.name ?? ''),
              kind: body.kind === 'code' ? 'code' : 'http',
              description: typeof body.description === 'string' ? body.description : undefined,
              safe: typeof body.safe === 'boolean' ? body.safe : undefined,
              method: typeof body.method === 'string' ? (body.method as HttpToolSpec['method']) : undefined,
              url: typeof body.url === 'string' ? body.url : undefined,
              fields: Array.isArray(body.fields) ? (body.fields as HttpToolSpec['fields']) : undefined,
              headers: Array.isArray(body.headers) ? (body.headers as HttpToolSpec['headers']) : undefined,
              sendFieldsAsJsonBody: Boolean(body.sendFieldsAsJsonBody),
              code: typeof body.code === 'string' ? body.code : undefined,
            })
            sendJson(res, 201, { ok: true, tool })
          } catch (err) {
            const status = err instanceof WorkspaceToolError || err instanceof CodeToolError || err instanceof HttpToolNameError ? 400 : 500
            sendJson(res, status, { error: err instanceof Error ? err.message : String(err) })
          }
          return true
        }
      }
      const wsToolDel = req.method === 'DELETE' && pathname.match(/^\/workspace-tools\/([^/]+)$/)
      if (wsToolDel) {
        const deleted = deleteWorkspaceTool(decodeURIComponent(wsToolDel[1]!))
        sendJson(res, deleted ? 200 : 404, deleted ? { ok: true, deleted: true } : { error: 'Workspace tool not found' })
        return true
      }

      // ---- POST /agents/:name/jobs/from-context { jobId, update?, replace? } ----
      // A job from the Context page becomes one more thing this agent does: a
      // skill (agents/<name>/skills/<id>/SKILL.md) holding its steps, rules and
      // hand-offs, which the agent loads when a request needs it. Its examples
      // join the tests of the agent's main job, where its requests arrive, and
      // the Context job records the agent. With `update`, a job already linked to
      // the agent has its skill, tools and tests brought up to date instead
      // (`replace` when the skill was changed there too). (Not a skill workflow: on an agent
      // built from index.ts, any workflow skill hides its main job.)
      const fromCtx = req.method === 'POST' && pathname.match(/^\/agents\/([^/]+)\/jobs\/from-context$/)
      if (fromCtx) {
        const name = decodeURIComponent(fromCtx[1]!)
        if (!deps.getEntry(name)) {
          sendJson(res, 404, { error: `Agent "${name}" not found` })
          return true
        }
        try {
          const body = await deps.readJsonBody(req)
          const job = getJob(String(body.jobId ?? ''))
          if (!job) {
            sendJson(res, 404, { error: 'no such job' })
            return true
          }
          if (!job.result?.trim() && !job.steps.length) {
            sendJson(res, 400, { error: 'Describe the result or add usual steps for this job first before adding it as a skill.' })
            return true
          }
          if (body.update === true) {
            const updated = job.agent === name
              ? await updateLinkedJob(job, body.replace === true)
              : { status: 400, body: { error: `This job isn't linked to agent "${name}".` } }
            sendJson(res, updated.status, updated.body)
            return true
          }
          const agentSpace = getAgentSpace(name)
          const jobSpace = normalizeSpaceId(job.space)
          if (agentSpace !== jobSpace) {
            sendJson(res, 400, {
              error: `Agent "${name}" is in space "${agentSpace}", but this job belongs to space "${jobSpace}". Move the agent to "${jobSpace}" or pick an agent in that space.`,
            })
            return true
          }
          const entry = deps.getEntry(name)!
          // Apps first, so a missing one never leaves the agent with a skill it can't do.
          const jobTools = job.tools ?? job.proposal?.tools ?? {}
          const wanted: Record<string, string[]> = { ...Object.fromEntries(job.apps.map((a) => [a, [] as string[]])), ...jobTools }
          const appsAttached = await attachJobApps(name, wanted)

          const taken = new Set(listEditableSkills(name).map((x) => x.id))
          const preferredSkillId = normalizeSkillId(body.skillId) ?? job.skillId ?? job.proposal?.skillId
          const id = skillIdForJob(job.name, taken, preferredSkillId)
          writeSkill(name, id, jobSkill(job))
          const mainJob = ensurePrimaryJob(name, entry.config).id
          addExampleCases(name, mainJob, job.examples.map((e) => e.input))
          setJobAgent(job.id, name, id)
          markJobSynced(job.id, { tools: wanted })
          sendJson(res, 201, {
            ok: true,
            agent: name,
            skill: id,
            appsAttached,
            setupUrl: `/agents/config?agent=${encodeURIComponent(name)}`,
            evaluateUrl: `/agents/config?agent=${encodeURIComponent(name)}&tab=evaluate`,
          })
        } catch (err) {
          sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) })
        }
        return true
      }

      // ---- POST /agents/:name/duplicate (1-click Duplicate Agent) ----
      const dupMatch = req.method === 'POST' && pathname.match(/^\/agents\/([^/]+)\/duplicate$/)
      if (dupMatch) {
        const sourceName = decodeURIComponent(dupMatch[1]!)
        const sourceEntry = deps.getEntry(sourceName)
        if (!sourceEntry) {
          sendJson(res, 404, { error: `Agent "${sourceName}" not found` })
          return true
        }
        try {
          const body = await deps.readJsonBody(req)
          const rawDisplay = typeof body.displayName === 'string' ? body.displayName.trim() : ''
          const rawName = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : slugifyAgentName(rawDisplay || `${sourceName}-copy`)
          const dup = duplicateAgent(deps.projectDir(), sourceName, {
            name: rawName,
            ...(rawDisplay ? { displayName: rawDisplay } : {}),
            ...(typeof body.systemPrompt === 'string' ? { systemPrompt: body.systemPrompt } : {}),
            ...(typeof body.space === 'string' ? { space: body.space } : {}),
          })
          const registered = await deps.registerNewAgent(dup.path)
          const sourceSeed = readAgentEvalSeed(sourceName)
          const seedInputs =
            Array.isArray(body.exampleInputs) && body.exampleInputs.length
              ? body.exampleInputs.map((x) => String(x).trim()).filter(Boolean)
              : sourceSeed.inputs.length
                ? sourceSeed.inputs
                : [`Test run for ${dup.displayName}: show how you handle one typical request.`]
          saveAgentEvalSeed(dup.name, seedInputs)
          for (const inp of seedInputs) {
            try {
              addAgentEvalCase(agentDir(dup.name), PRIMARY_JOB_ID, { params: { input: inp } })
            } catch {}
          }
          sendJson(res, 201, {
            ok: true,
            name: dup.name,
            displayName: dup.displayName,
            space: dup.space,
            path: dup.path,
            registered,
            setupUrl: `/agents/config?agent=${encodeURIComponent(dup.name)}`,
            evaluateUrl: `/agents/config?agent=${encodeURIComponent(dup.name)}&tab=evaluate`,
          })
        } catch (err) {
          const status =
            err instanceof AgentExistsError
              ? 409
              : err instanceof AgentNameError || err instanceof AgentDuplicateError || err instanceof SpaceError
                ? 400
                : 500
          sendJson(res, status, { error: err instanceof Error ? err.message : String(err) })
        }
        return true
      }

      // ---- GET / POST / DELETE /agents/:name/webhooks (Agent-level Webhook Triggers) ----
      const whMatch = pathname.match(/^\/agents\/([^/]+)\/webhooks$/)
      if (whMatch) {
        const name = decodeURIComponent(whMatch[1]!)
        const entry = deps.getEntry(name)
        if (!entry) {
          sendJson(res, 404, { error: `Agent "${name}" not found` })
          return true
        }
        if (req.method === 'GET') {
          const all = await listAgentTriggers(name)
          sendJson(res, 200, { webhooks: all.map(publicAgentTrigger) })
          return true
        }
        if (req.method === 'POST') {
          try {
            const body = await deps.readJsonBody(req)
            const job = ensurePrimaryJob(name, entry.config)
            const hasExplicitPayloadRouting = Boolean(body.mapping) || Boolean(body.payload_param)
            const defaultPayloadParam = !hasExplicitPayloadRouting && job.parameters.input ? 'input' : undefined
            const { trigger, token } = await createAgentTrigger(name, job, {
              name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : `${entry.config.displayName || name} webhook`,
              ...(body.verify ? { verify: body.verify } : {}),
              ...(body.filter ? { filter: body.filter } : {}),
              ...(body.mapping ? { mapping: body.mapping } : {}),
              ...(body.payload_param ? { payload_param: body.payload_param } : defaultPayloadParam ? { payload_param: defaultPayloadParam } : {}),
              ...(typeof body.prompt === 'string' && body.prompt.trim() ? { prompt: body.prompt.trim() } : {}),
              ...(typeof body.result_to_chat === 'boolean' ? { result_to_chat: body.result_to_chat } : {}),
            })
            sendJson(res, 201, {
              ok: true,
              webhook: publicAgentTrigger(trigger),
              token,
              hookPath: `/hooks/agents/${token}`,
            })
          } catch (err) {
            const status = err instanceof TriggerError ? 400 : 500
            sendJson(res, status, { error: err instanceof Error ? err.message : String(err) })
          }
          return true
        }
      }
      const whDelMatch = req.method === 'DELETE' && pathname.match(/^\/agents\/([^/]+)\/webhooks\/([^/]+)$/)
      if (whDelMatch) {
        const name = decodeURIComponent(whDelMatch[1]!)
        const tid = decodeURIComponent(whDelMatch[2]!)
        const existing = await getAgentTriggerStore().get(tid)
        if (!existing || existing.agent !== name) {
          sendJson(res, 404, { error: 'Webhook trigger not found' })
          return true
        }
        await getAgentTriggerStore().remove(tid)
        sendJson(res, 200, { ok: true, deleted: true })
        return true
      }

      // ---- GET/PUT /agents/:name/eval-seed ----
      const seedMatch = pathname.match(/^\/agents\/([^/]+)\/eval-seed$/)
      if (seedMatch) {
        const name = decodeURIComponent(seedMatch[1]!)
        const entry = deps.getEntry(name)
        if (!entry) {
          sendJson(res, 404, { error: `Agent "${name}" not found` })
          return true
        }
        if (req.method === 'GET') {
          const seed = readAgentEvalSeed(name)
          const primary = ensurePrimaryJob(name, entry.config)
          const jobs = readAgentJobs(agentDir(name))
          const primaryWf = primary.id
          const evals = readAgentEvals(agentDir(name), primaryWf)
          const schedules = await listScheduledTasks({ agent: name })
          const agentSummary = deps.listAgentSummaries().find((a) => a.name === name)
          const blips = agentSummary ? await computeAgentSignals([agentSummary]) : []
          const graduation = blips.find((b) => b.kind === 'graduation') ?? null
          const editableSkills = listEditableSkills(name)
          const contextJobs = readAllJobs()
            .filter((j) => !j.draft && j.agent === name)
            .map((j) => ({ id: j.id, name: j.name, ...(j.skill ? { skill: j.skill } : {}) }))
          sendJson(res, 200, {
            seed,
            primaryWorkflow: primaryWf,
            jobs: jobs.map((w) => ({ id: w.id, title: w.title })),
            contextJobs,
            skills: editableSkills.map((s) => ({ id: s.id, description: s.description })),
            evalCases: evals.cases.length,
            graduation,
            schedules: schedules.map((s) => ({
              id: s.task_id,
              name: s.task_name ?? s.workflow_id ?? 'Scheduled run',
              status: s.status,
              every: 'every' in s.schedule ? s.schedule.every : s.schedule.run_at,
            })),
          })
          return true
        }
        if (req.method === 'PUT') {
          const body = await deps.readJsonBody(req)
          const inputs = Array.isArray(body.inputs) ? body.inputs.map((x) => String(x)) : []
          const saved = saveAgentEvalSeed(name, inputs)
          sendJson(res, 200, { ok: true, seed: saved })
          return true
        }
      }

      // ---- POST /agents/:name/evaluate (safe dry-run of 1 test input) ----
      const evalMatch = pathname.match(/^\/agents\/([^/]+)\/evaluate$/)
      if (req.method === 'POST' && evalMatch) {
        const name = decodeURIComponent(evalMatch[1]!)
        const entry = deps.getEntry(name)
        if (!entry) {
          sendJson(res, 404, { error: `Agent "${name}" not found` })
          return true
        }
        try {
          const body = await deps.readJsonBody(req)
          const fromRun = typeof body.fromRun === 'string' && body.fromRun.trim() ? body.fromRun.trim() : undefined
          const rawParams = body.params && typeof body.params === 'object' && !Array.isArray(body.params)
            ? Object.fromEntries(Object.entries(body.params as Record<string, unknown>).filter(([, v]) => v !== undefined && v !== null && String(v).trim()).map(([k, v]) => [k, String(v).trim()]))
            : undefined
          const inputFromParams = rawParams
            ? (rawParams.input || Object.entries(rawParams).map(([k, v]) => `${k}: ${v}`).join('\n'))
            : ''
          const rawInput = String(body.input ?? '').trim() || inputFromParams
          const primary = ensurePrimaryJob(name, entry.config)
          const primaryWf = typeof body.workflowId === 'string' && body.workflowId.trim() ? body.workflowId.trim() : primary.id
          const useDraft = body.useDraft !== false
          // A draft the live agent moved on from can't be published, so the
          // live agent is what a test should show.
          const openDraft = useDraft ? readAgentDraft(deps.projectDir(), name, primaryWf) : undefined
          const draft = openDraft && !isStaleAgentDraft(openDraft, await deps.currentVersion?.(name, primaryWf)) ? openDraft : undefined
          const baseJob = readAgentJob(agentDir(name), primaryWf) ?? primary
          const effectiveJob = draft ? withAgentDraft(baseJob, draft.fields) : baseJob
          const explicitSkill = typeof body.skill === 'string' && body.skill.trim() ? body.skill.trim() : undefined

          // Match judged rounds: inline an explicitly named skill (or the sole skill on a blank run),
          // applying any open draft's skill overrides, instructions, model, and allowedTools.
          let resolvedSkill: { name: string; instructions: string } | undefined
          if (effectiveJob.promptBacked) {
            const skillName = explicitSkill || requestedSkillFromPrompt(rawInput)
            if (skillName && skillName !== effectiveJob.id) {
              const overrideBody = draft?.skills?.[skillName]?.body?.trim()
              const skillBody = overrideBody || readAgentSkillInstructions(agentDir(name), skillName)
              if (skillBody) resolvedSkill = { name: skillName, instructions: skillBody }
            } else if (!rawInput) {
              const sole = readSoleAgentSkill(agentDir(name))
              if (sole) {
                const overrideBody = draft?.skills?.[sole.name]?.body?.trim()
                resolvedSkill = { name: sole.name, instructions: overrideBody || sole.instructions }
              }
            }
          }
          const input = rawInput || (fromRun && !resolvedSkill ? 'Run your main job now.' : '')
          if (!input && !resolvedSkill) {
            sendJson(res, 400, { error: 'Test input is required.' })
            return true
          }
          const runParams: Record<string, string> = rawParams && Object.keys(rawParams).length
            ? rawParams
            : (input ? { input } : {})
          const message = resolvedSkill || !effectiveJob.promptBacked || effectiveJob.output || effectiveJob.outputSchema
            ? agentRunMessage(effectiveJob, runParams, {
                policies: readWorkspacePolicies(deps.projectDir()),
                ...(resolvedSkill ? { skill: resolvedSkill } : {}),
              })
            : input

          let runConfig: AgentConfig =
            effectiveJob.promptBacked && effectiveJob.instructions.trim() && effectiveJob.instructions.trim() !== entry.config.systemPrompt.trim()
              ? { ...entry.config, systemPrompt: effectiveJob.instructions }
              : entry.config
          let runModelCall: ModelCall = entry.createModelCall()
          if (
            effectiveJob.model &&
            deps.resolveModelCall &&
            (effectiveJob.model.provider !== runConfig.model?.provider || effectiveJob.model.model !== runConfig.model?.model)
          ) {
            const { reasoningEffort: _effort, ...baseModel } = (runConfig.model ?? {}) as NonNullable<AgentConfig['model']> & { reasoningEffort?: unknown }
            const nextModel = { ...baseModel, provider: effectiveJob.model.provider, model: effectiveJob.model.model } as NonNullable<AgentConfig['model']>
            runConfig = { ...runConfig, model: nextModel }
            runModelCall = await deps.resolveModelCall(nextModel)
          }
          const onlyTools = effectiveJob.allowedTools
          const replay = fromRun && deps.replayForRun ? await deps.replayForRun(name, fromRun).catch(() => []) : []
          const standIns: StandIn[] = []
          const skillsLoaded: string[] = resolvedSkill ? [resolvedSkill.name] : []
          const result = await runAgent(runConfig, runModelCall, message, [], {
            tenant: 'default',
            sessionId: `dryrun-${randomUUID().slice(0, 8)}`,
            ...(primaryWf ? { runningSkill: primaryWf } : {}),
            ...(onlyTools ? { onlyTools } : {}),
            onEvent: (ev) => {
              if (ev.type === 'skill:loaded' && !skillsLoaded.includes(ev.skill)) skillsLoaded.push(ev.skill)
            },
            evalMode: {
              replay,
              onStandIn: (call) => standIns.push(call),
              ...(draft?.skills && Object.keys(draft.skills).length ? { skillOverrides: draft.skills } : {}),
            },
            approver: { requestApproval: async () => false },
            questionHandler: { requestQuestion: async () => '(Dry-run test: no human online — show your best draft and note what you would ask.)' },
          })
          const toolsCalled = result.newMessages.flatMap((m) =>
            m.role === 'assistant' && Array.isArray(m.content)
              ? m.content.flatMap((b) => (b.type === 'tool_use' && b.name ? [b.name] : []))
              : [],
          )
          sendJson(res, 200, {
            ok: true,
            output: result.text,
            toolsCalled,
            skillsLoaded,
            testedDraft: Boolean(draft),
            simulatedWrites: standIns.map((s) => ({ tool: s.tool, input: s.input, ...(s.replayed ? { replayed: true } : {}) })),
          })
        } catch (err) {
          sendJson(res, 502, { error: err instanceof Error ? err.message : String(err) })
        }
        return true
      }

      // ---- POST /agents/:name/evaluate/teach (Good or Edit & Teach -> Skill/Prompt + Context Job Rule + Eval Case) ----
      const teachMatch = pathname.match(/^\/agents\/([^/]+)\/evaluate\/teach$/)
      if (req.method === 'POST' && teachMatch) {
        const name = decodeURIComponent(teachMatch[1]!)
        const entry = deps.getEntry(name)
        if (!entry) {
          sendJson(res, 404, { error: `Agent "${name}" not found` })
          return true
        }
        try {
          const body = await deps.readJsonBody(req)
          const input = String(body.input ?? '').trim()
          const verdict = body.verdict === 'good' ? 'good' : 'edit'
          const rule = String(body.rule ?? '').trim()
          // An answer sent back as it was isn't an example of a better one.
          const sentOutput = String(body.editedOutput ?? '').trim()
          const editedOutput = sentOutput === String(body.output ?? '').trim() ? '' : sentOutput
          if (verdict === 'edit' && !rule && !editedOutput) {
            sendJson(res, 400, { error: 'Say what it should do differently, or change its answer.' })
            return true
          }
          const primary = ensurePrimaryJob(name, entry.config)
          const primaryWf = typeof body.workflowId === 'string' && body.workflowId.trim() ? body.workflowId.trim() : primary.id
          const targetSkillId = typeof body.skillId === 'string' && body.skillId.trim() ? body.skillId.trim() : ''

          // If this agent (or taught skill) is linked to a Context Job, record the
          // rule directly on that Job as a human correction so Space Context stays
          // in sync with what was taught.
          const keepLinks = holdJobLinks(name)
          const versionBefore = await deps.currentVersion?.(name, primaryWf)
          const updatedJob = rule ? addJobCorrectionRule(name, rule, targetSkillId || undefined) : undefined

          // Save rule / preferred guidance either into the chosen job-specific
          // Skill (agents/<name>/skills/<skillId>/SKILL.md) OR into the general
          // systemPrompt (agents/<name>/index.ts).
          let promptUpdated = false
          let skillUpdated: string | undefined
          let taughtLine = ''
          if (verdict === 'edit') {
            const entryLine = rule
              ? rule
              : `Preferred response style for "${input.slice(0, 80)}": ${editedOutput.slice(0, 260)}`
            taughtLine = entryLine
            if (targetSkillId) {
              const existingSkill = readSkill(name, targetSkillId)
              const nextBody = appendRuleToSkillBody(existingSkill.body, entryLine)
              writeSkill(name, targetSkillId, { description: existingSkill.description, body: nextBody })
              skillUpdated = targetSkillId
              if (primaryWf === PRIMARY_JOB_ID) {
                await deps.onMainJobEdited?.(name, primaryWf, rule ? `Taught rule to skill "${targetSkillId}": ${rule.slice(0, 100)}` : `Updated skill "${targetSkillId}" in Evaluate`)
              }
            } else {
              const nextPrompt = appendRuleToPrompt(entry.config.systemPrompt || '', entryLine, Boolean(rule))
              try {
                editAgentFile(name, { systemPrompt: nextPrompt })
                if (deps.updateAgentPromptLive) deps.updateAgentPromptLive(name, nextPrompt)
                promptUpdated = true
              } catch {
                // If index.ts isn't AST-editable, live memory still applies on next run!
                if (deps.updateAgentPromptLive) deps.updateAgentPromptLive(name, nextPrompt)
              }
              if (primaryWf === PRIMARY_JOB_ID) {
                await deps.onMainJobEdited?.(name, primaryWf, rule ? `Taught rule: ${rule.slice(0, 120)}` : 'Edited draft in Evaluate')
              }
            }
          }

          // The rule is now on both the job and the agent, so neither is behind.
          if (updatedJob && (skillUpdated || promptUpdated)) keepLinks(updatedJob.id)

          // An open draft gets the rule as well: it can still be published,
          // and publishing it doesn't undo what was just taught.
          if (taughtLine) {
            const versionAfter = await deps.currentVersion?.(name, primaryWf)
            teachAgentDraft(deps.projectDir(), name, primaryWf, {
              ...(versionBefore !== undefined ? { from: versionBefore } : {}),
              ...(versionAfter !== undefined ? { to: versionAfter } : {}),
              ...(targetSkillId ? { skillId: targetSkillId } : {}),
              add: (text) => (targetSkillId ? appendRuleToSkillBody(text, taughtLine) : appendRuleToPrompt(text, taughtLine, Boolean(rule))),
            })
          }

          // Save golden test input in agent-evals.ts if it isn't already a saved case
          const existingCaseId = typeof body.caseId === 'string' ? body.caseId.trim() : ''
          // Good: kept on the case, with the answer it was said about. One
          // that needed work isn't good any more.
          if (existingCaseId) {
            const output = String(body.output ?? '').trim()
            approveAgentEvalCase(agentDir(name), primaryWf, existingCaseId, verdict === 'good' && output
              ? { at: new Date().toISOString(), output, ...(versionBefore !== undefined ? { version: versionBefore } : {}), ...(body.testedDraft === true ? { draft: true } : {}) }
              : null)
          }
          if (input && !existingCaseId) {
            try {
              const existingEvals = readAgentEvals(agentDir(name), primaryWf)
              const alreadySaved = existingEvals.cases.some((c) => c.params?.input?.trim() === input)
              if (!alreadySaved) addAgentEvalCase(agentDir(name), primaryWf, { params: { input }, auto: true })
            } catch {
              // Ignore duplicate/cap errors on eval cases
            }
          }

          // Optional: resume paused schedules when turning on from Evaluate!
          let turnedOn = 0
          if (body.turnOn === true) {
            const paused = await listScheduledTasks({ agent: name, status: 'paused' })
            for (const t of paused) {
              try {
                await resumeScheduledTask(t.task_id)
                turnedOn++
              } catch {}
            }
          }

          sendJson(res, 200, {
            ok: true,
            ...(updatedJob ? { jobId: updatedJob.id, jobRuleAdded: true } : {}),
            promptUpdated,
            ...(skillUpdated ? { skillUpdated } : {}),
            turnedOn,
          })
        } catch (err) {
          sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) })
        }
        return true
      }

      // ---- GET / POST /agents/:name/tools/code (Manual TypeScript Code Tools) ----
      const codeMatch = pathname.match(/^\/agents\/([^/]+)\/tools\/code$/)
      if (codeMatch) {
        const name = decodeURIComponent(codeMatch[1]!)
        if (!deps.getEntry(name)) {
          sendJson(res, 404, { error: `Agent "${name}" not found` })
          return true
        }
        if (req.method === 'GET') {
          const url = new URL(req.url ?? '/', 'http://localhost')
          const toolName = url.searchParams.get('name')?.trim() || 'custom_tool'
          const existing = readCodeToolSource(name, toolName)
          sendJson(res, 200, {
            enabled: codeToolsEnabled(),
            name: toolName,
            exists: Boolean(existing),
            code: existing ?? codeToolTemplate(toolName),
          })
          return true
        }
        if (req.method === 'POST') {
          try {
            const body = await deps.readJsonBody(req)
            const toolName = String(body.name ?? '').trim()
            const code = String(body.code ?? '')
            const saved = await saveCodeTool(deps.projectDir(), name, {
              name: toolName,
              code,
              overwrite: Boolean(body.overwrite),
            })
            await deps.attachToolLive(name, saved.tool)
            const decision = body.decision === 'allow' || body.decision === 'ask' || body.decision === 'deny'
              ? body.decision
              : (saved.tool.safe ? 'allow' : 'ask')
            applyPlannedRules(name, [{ name: `tool-${saved.tool.name}`, tool: saved.tool.name, decision }])
            sendJson(res, 200, { ok: true, path: saved.path, name: saved.tool.name, safe: Boolean(saved.tool.safe), decision })
          } catch (err) {
            const status = err instanceof HttpToolExistsError ? 409 : err instanceof CodeToolError || err instanceof HttpToolNameError ? 400 : 500
            sendJson(res, status, { error: err instanceof Error ? err.message : String(err) })
          }
          return true
        }
      }

      // ---- POST /agents/graduate { agent, tool? } (Evaluate tab's Graduate: ask -> allow) ----
      if (req.method === 'POST' && pathname === '/agents/graduate') {
        try {
          const body = await deps.readJsonBody(req)
          const agentName = String(body.agent ?? '').trim()
          const toolName = String(body.tool ?? '').trim()
          if (!agentName || !deps.getEntry(agentName)) {
            sendJson(res, 404, { error: `Agent "${agentName}" not found` })
            return true
          }
          const cfg = readActauthConfig(agentName)
          if (toolName) {
            const matching = cfg.rules.find((r) => r.tool === toolName && r.decision === 'ask')
            if (matching) {
              updateActauthRule(agentName, matching.name, { scope: matching.scope || '*/*', tool: matching.tool, decision: 'allow', ...(matching.when ? { when: matching.when } : {}) })
            } else {
              applyPlannedRules(agentName, [{ name: `allow-${toolName}`, tool: toolName, decision: 'allow' }])
            }
          } else {
            setDefaultDecision(agentName, 'allow')
          }
          sendJson(res, 200, { ok: true, agent: agentName, ...(toolName ? { tool: toolName } : { defaultDecision: 'allow' }) })
        } catch (err) {
          sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) })
        }
        return true
      }

      return false
    },
  }
}
