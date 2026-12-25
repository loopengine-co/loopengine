// Skills & Environment (Keys) admin routes:
//   GET/PUT/DELETE /agents/:name/skills/:skillId
//   GET            /agents/:name/env
//   PUT/DELETE     /agents/:name/env/:varName
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AgentModule } from '#core/discover-agents.js'
import { clearSkillFromJobs } from '#core/context/jobs.js'
import {
  EnvVarNameError,
  listDeclaredEnvVars,
  setAgentEnvVar,
  setEnvVar,
  unsetAgentEnvVar,
  unsetEnvVar,
} from '../env-admin.js'
import {
  SkillInvalidIdError,
  SkillNotFoundError,
  deleteSkill,
  readSkill,
  writeSkill,
} from '../skills-admin.js'
import { queryParams, requireAgent, requireSecretsProtected, sendError, sendJson, type ReadJsonBodyFn } from './respond.js'
import { SkillImportError, findRepoSkills, installRepoSkills } from '#web/skill-import.js'

export interface SkillsEnvRoutesDeps {
  getEntry: (name: string) => AgentModule | undefined
  secretsProtected: boolean
  readJsonBody: ReadJsonBodyFn
}

export function agentSettingsToSet(agentName: string): number {
  try {
    return listDeclaredEnvVars(agentName).filter((v) => v.slot === 'agent' && v.scope === 'agent' && !v.set).length
  } catch {
    return 0
  }
}

function envSlotOf(req: IncomingMessage): 'shared' | 'agent' | undefined {
  const slot = queryParams(req).get('slot') ?? 'shared'
  return slot === 'shared' || slot === 'agent' ? slot : undefined
}

export function createSkillsEnvRoutes(deps: SkillsEnvRoutesDeps) {
  function handleSkillGet(res: ServerResponse, agentName: string, skillId: string): void {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    try {
      sendJson(res, 200, readSkill(agentName, skillId))
    } catch (err) {
      const status = err instanceof SkillNotFoundError ? 404 : err instanceof SkillInvalidIdError ? 400 : 500
      sendError(res, status, err)
    }
  }

  async function handleSkillPut(req: IncomingMessage, res: ServerResponse, agentName: string, skillId: string): Promise<void> {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    const body = await deps.readJsonBody(req)
    if (typeof body.description !== 'string' || !body.description) {
      sendJson(res, 400, { error: 'description is required' })
      return
    }
    if (typeof body.body !== 'string' || !body.body) {
      sendJson(res, 400, { error: 'body is required' })
      return
    }
    try {
      writeSkill(agentName, skillId, { description: body.description, body: body.body })
    } catch (err) {
      sendError(res, err instanceof SkillInvalidIdError ? 400 : 500, err)
      return
    }
    sendJson(res, 200, { ok: true })
  }

  function handleSkillDelete(res: ServerResponse, agentName: string, skillId: string): void {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    try {
      deleteSkill(agentName, skillId)
      clearSkillFromJobs(agentName, skillId)
    } catch (err) {
      const status = err instanceof SkillNotFoundError ? 404 : err instanceof SkillInvalidIdError ? 400 : 500
      sendError(res, status, err)
      return
    }
    sendJson(res, 200, { ok: true })
  }

  function handleEnvGet(res: ServerResponse, agentName: string): void {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    sendJson(res, 200, listDeclaredEnvVars(agentName))
  }

  async function handleEnvPut(req: IncomingMessage, res: ServerResponse, agentName: string, varName: string): Promise<void> {
    if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to set an env var without LOOPENGINE_ADMIN_AUTH configured — set it before managing secrets through this route.')) return
    if (!requireAgent(res, deps.getEntry, agentName)) return
    const slot = envSlotOf(req)
    if (!slot) {
      sendJson(res, 400, { error: "slot must be 'shared' or 'agent'" })
      return
    }
    const body = await deps.readJsonBody(req)
    if (typeof body.value !== 'string') {
      sendJson(res, 400, { error: 'value is required' })
      return
    }
    const declaredRows = listDeclaredEnvVars(agentName).filter((v) => v.name === varName)
    if (slot === 'shared' && declaredRows.some((v) => v.scope === 'agent')) {
      sendJson(res, 400, { error: `${varName} is declared scope 'agent' — set it per agent (slot=agent), not project-wide.` })
      return
    }
    const declared = declaredRows.find((v) => v.slot === slot) ?? declaredRows[0]
    if (declared?.options && !declared.options.includes(body.value)) {
      sendJson(res, 400, { error: `"${body.value}" isn't one of this var's allowed values: ${declared.options.join(', ')}` })
      return
    }
    try {
      if (slot === 'agent') await setAgentEnvVar(agentName, varName, body.value)
      else await setEnvVar(varName, body.value)
    } catch (err) {
      sendError(res, err instanceof EnvVarNameError ? 400 : 500, err)
      return
    }
    sendJson(res, 200, { ok: true })
  }

  async function handleEnvDelete(req: IncomingMessage, res: ServerResponse, agentName: string, varName: string): Promise<void> {
    if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to unset an env var without LOOPENGINE_ADMIN_AUTH configured — set it before managing secrets through this route.')) return
    if (!requireAgent(res, deps.getEntry, agentName)) return
    const slot = envSlotOf(req)
    if (!slot) {
      sendJson(res, 400, { error: "slot must be 'shared' or 'agent'" })
      return
    }
    try {
      if (slot === 'agent') await unsetAgentEnvVar(agentName, varName)
      else await unsetEnvVar(varName)
    } catch (err) {
      sendError(res, err instanceof EnvVarNameError ? 400 : 500, err)
      return
    }
    sendJson(res, 200, { ok: true })
  }

  // Skills from GitHub (web/skill-import.ts): find what a repo holds, then
  // install the ones picked. Installing writes files on this server, so it
  // needs the admin sign-in.
  async function handleSkillImport(req: IncomingMessage, res: ServerResponse, agentName: string, step: 'find' | 'install'): Promise<void> {
    if (!deps.getEntry(agentName)) {
      sendJson(res, 404, { error: `unknown agent '${agentName}'` })
      return
    }
    if (!deps.secretsProtected) {
      sendJson(res, 403, { error: 'Installing skills writes files on this server, so it needs LOOPENGINE_ADMIN_AUTH set first.' })
      return
    }
    const body = await deps.readJsonBody(req)
    try {
      const source = String(body.source ?? '')
      if (step === 'find') sendJson(res, 200, await findRepoSkills(source))
      else {
        const ids = Array.isArray(body.skills) ? body.skills.map(String) : []
        sendJson(res, 200, await installRepoSkills(agentName, source, ids, { replace: body.replace === true }))
      }
    } catch (err) {
      sendError(res, err instanceof SkillImportError ? 400 : 500, err)
    }
  }

  async function handleSkillsEnvRoute(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
    const importMatch = req.method === 'POST' && pathname.match(/^\/agents\/([^/]+)\/skills\/(find|install)-from-github$/)
    if (importMatch) {
      await handleSkillImport(req, res, decodeURIComponent(importMatch[1]), importMatch[2] as 'find' | 'install')
      return true
    }
    const skillMatch = pathname.match(/^\/agents\/([^/]+)\/skills\/([^/]+)$/)
    if (skillMatch && req.method === 'GET') {
      handleSkillGet(res, decodeURIComponent(skillMatch[1]), decodeURIComponent(skillMatch[2]))
      return true
    }
    if (skillMatch && req.method === 'PUT') {
      await handleSkillPut(req, res, decodeURIComponent(skillMatch[1]), decodeURIComponent(skillMatch[2]))
      return true
    }
    if (skillMatch && req.method === 'DELETE') {
      handleSkillDelete(res, decodeURIComponent(skillMatch[1]), decodeURIComponent(skillMatch[2]))
      return true
    }

    const envListMatch = pathname.match(/^\/agents\/([^/]+)\/env$/)
    if (envListMatch && req.method === 'GET') {
      handleEnvGet(res, decodeURIComponent(envListMatch[1]))
      return true
    }
    const envVarMatch = pathname.match(/^\/agents\/([^/]+)\/env\/([^/]+)$/)
    if (envVarMatch && req.method === 'PUT') {
      await handleEnvPut(req, res, decodeURIComponent(envVarMatch[1]), decodeURIComponent(envVarMatch[2]))
      return true
    }
    if (envVarMatch && req.method === 'DELETE') {
      await handleEnvDelete(req, res, decodeURIComponent(envVarMatch[1]), decodeURIComponent(envVarMatch[2]))
      return true
    }

    return false
  }

  return { handleSkillsEnvRoute }
}
