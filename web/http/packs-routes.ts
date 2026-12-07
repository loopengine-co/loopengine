// Composable Pack catalog and agent Pack management HTTP routes:
//   GET    /packs
//   GET    /packs/:packId
//   GET    /agents/:name/packs
//   POST   /agents/:name/packs/plan
//   POST   /agents/:name/packs/install
//   PATCH  /agents/:name/packs/:packId
//   DELETE /agents/:name/packs/:packId
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AgentModule } from '#core/discover-agents.js'
import {
  PackValidationError,
  getCatalogPack,
  listCatalogPacks,
  resolvePackSelection,
  summarizePack,
  type PackDefinition,
} from '#packs/index.js'
import {
  PackAlreadyInstalledError,
  PackNotInstalledError,
  configurePack,
  installPack,
  listInstalledPacks,
  planPackInstall,
  uninstallPack,
  type PackInstallOptions,
  type PackUninstallOptions,
} from '#packs/admin.js'
import {
  errorMessage,
  queryParams,
  requireAgent,
  requireSecretsProtected,
  sendError,
  sendJson,
  type ReadJsonBodyFn,
} from './respond.js'

export interface PacksRoutesDeps {
  getEntry: (name: string) => AgentModule | undefined
  secretsProtected: boolean
  readJsonBody: ReadJsonBodyFn
  /** Optional custom pack lookup (defaults to the global in-process catalog). */
  getPack?: (packId: string) => PackDefinition | undefined
  listPacks?: () => PackDefinition[]
}

function parseInstallOptions(body: Record<string, unknown>): PackInstallOptions {
  const options: PackInstallOptions = {}
  if (Array.isArray(body.features)) {
    options.features = body.features.filter((f): f is string => typeof f === 'string')
  }
  if (body.config && typeof body.config === 'object' && !Array.isArray(body.config)) {
    options.config = body.config as Record<string, unknown>
  }
  if (typeof body.overwrite === 'boolean') options.overwrite = body.overwrite
  if (typeof body.createSchedules === 'boolean') options.createSchedules = body.createSchedules
  if (typeof body.createTriggers === 'boolean') options.createTriggers = body.createTriggers
  if (typeof body.seedEvals === 'boolean') options.seedEvals = body.seedEvals
  if (typeof body.strictConfig === 'boolean') options.strictConfig = body.strictConfig
  return options
}

export function createPacksRoutes(deps: PacksRoutesDeps) {
  const lookupPack = (id: string) => (deps.getPack ? deps.getPack(id) : getCatalogPack(id))
  const allPacks = () => (deps.listPacks ? deps.listPacks() : listCatalogPacks())

  async function handlePacksRoute(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
    if (req.method === 'GET' && pathname === '/packs') {
      sendJson(res, 200, { packs: allPacks().map(summarizePack) })
      return true
    }

    const catalogItem = req.method === 'GET' && pathname.match(/^\/packs\/([^/]+)$/)
    if (catalogItem) {
      const packId = decodeURIComponent(catalogItem[1])
      const pack = lookupPack(packId)
      if (!pack) {
        sendError(res, 404, `Unknown pack '${packId}'`)
        return true
      }
      sendJson(res, 200, { pack: summarizePack(pack) })
      return true
    }

    const agentPacks = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/packs$/)
    if (agentPacks) {
      const agentName = decodeURIComponent(agentPacks[1])
      if (!requireAgent(res, deps.getEntry, agentName)) return true
      sendJson(res, 200, { agent: agentName, packs: listInstalledPacks(agentName) })
      return true
    }

    const planMatch = req.method === 'POST' && pathname.match(/^\/agents\/([^/]+)\/packs\/plan$/)
    if (planMatch) {
      const agentName = decodeURIComponent(planMatch[1])
      if (!requireAgent(res, deps.getEntry, agentName)) return true
      const body = await deps.readJsonBody(req)
      const packId = typeof body.packId === 'string' ? body.packId.trim() : ''
      if (!packId) {
        sendError(res, 400, 'packId is required')
        return true
      }
      const pack = lookupPack(packId)
      if (!pack) {
        sendError(res, 404, `Unknown pack '${packId}'`)
        return true
      }
      try {
        const plan = planPackInstall(agentName, pack, parseInstallOptions(body))
        sendJson(res, 200, { plan })
      } catch (err) {
        if (err instanceof PackValidationError) sendError(res, 400, err.message)
        else sendError(res, 500, errorMessage(err))
      }
      return true
    }

    const installMatch = req.method === 'POST' && pathname.match(/^\/agents\/([^/]+)\/packs\/install$/)
    if (installMatch) {
      const agentName = decodeURIComponent(installMatch[1])
      if (!requireAgent(res, deps.getEntry, agentName)) return true
      const body = await deps.readJsonBody(req)
      const packId = typeof body.packId === 'string' ? body.packId.trim() : ''
      if (!packId) {
        sendError(res, 400, 'packId is required')
        return true
      }
      const pack = lookupPack(packId)
      if (!pack) {
        sendError(res, 404, `Unknown pack '${packId}'`)
        return true
      }
      const options = parseInstallOptions(body)
      try {
        const preview = resolvePackSelection(pack, { features: options.features, config: options.config })
        if (Object.keys(preview.envVars).length > 0) {
          if (!requireSecretsProtected(res, deps.secretsProtected, 'Setting pack secrets/env vars needs LOOPENGINE_ADMIN_AUTH configured first.')) {
            return true
          }
        }
        const result = await installPack(agentName, pack, options)
        sendJson(res, 201, result)
      } catch (err) {
        if (err instanceof PackAlreadyInstalledError) sendError(res, 409, err.message)
        else if (err instanceof PackValidationError) sendError(res, 400, err.message)
        else sendError(res, 500, errorMessage(err))
      }
      return true
    }

    const configureMatch = (req.method === 'PATCH' || req.method === 'PUT') && pathname.match(/^\/agents\/([^/]+)\/packs\/([^/]+)$/)
    if (configureMatch) {
      const agentName = decodeURIComponent(configureMatch[1])
      const packId = decodeURIComponent(configureMatch[2])
      if (!requireAgent(res, deps.getEntry, agentName)) return true
      const pack = lookupPack(packId)
      if (!pack) {
        sendError(res, 404, `Unknown pack '${packId}'`)
        return true
      }
      const body = await deps.readJsonBody(req)
      const options = parseInstallOptions(body)
      try {
        const preview = resolvePackSelection(pack, { features: options.features, config: options.config })
        if (Object.keys(preview.envVars).length > 0) {
          if (!requireSecretsProtected(res, deps.secretsProtected, 'Updating pack secrets/env vars needs LOOPENGINE_ADMIN_AUTH configured first.')) {
            return true
          }
        }
        const result = await configurePack(agentName, pack, options)
        sendJson(res, 200, result)
      } catch (err) {
        if (err instanceof PackNotInstalledError) sendError(res, 404, err.message)
        else if (err instanceof PackValidationError) sendError(res, 400, err.message)
        else sendError(res, 500, errorMessage(err))
      }
      return true
    }

    const deleteMatch = req.method === 'DELETE' && pathname.match(/^\/agents\/([^/]+)\/packs\/([^/]+)$/)
    if (deleteMatch) {
      const agentName = decodeURIComponent(deleteMatch[1])
      const packId = decodeURIComponent(deleteMatch[2])
      if (!requireAgent(res, deps.getEntry, agentName)) return true
      const qp = queryParams(req)
      const options: PackUninstallOptions = {
        keepWorkflows: qp.get('keepWorkflows') === '1' || qp.get('keepWorkflows') === 'true',
        keepSkills: qp.get('keepSkills') === '1' || qp.get('keepSkills') === 'true',
        keepRules: qp.get('keepRules') === '1' || qp.get('keepRules') === 'true',
      }
      try {
        const result = await uninstallPack(agentName, packId, options)
        sendJson(res, 200, result)
      } catch (err) {
        if (err instanceof PackNotInstalledError) sendError(res, 404, err.message)
        else sendError(res, 500, errorMessage(err))
      }
      return true
    }

    return false
  }

  return { handlePacksRoute }
}
