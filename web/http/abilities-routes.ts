// Abilities & private ability sources admin routes:
//   GET/PUT/DELETE /config/ability-sources(/:name)
//   GET            /abilities/details
//   GET/POST/DEL   /abilities/workspace
//   POST           /abilities/workspace/upload
//   GET            /abilities/search
//   GET            /abilities/private
//   GET            /agents/:name/abilities/search
//   POST           /agents/:name/abilities/:ability/upgrade
//   POST           /agents/:name/abilities/:ability/install-deps
//   PATCH          /agents/:name/abilities/:ability/pack
//   DELETE         /agents/:name/abilities/:ability
//   GET/POST       /agents/:name/abilities
import { existsSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import {
  AbilityAlreadyInstalledError,
  AbilityCollisionError,
  AbilityManifestError,
  AbilityNotInstalledError,
  AbilityVersionError,
  backfillDependencies,
  configureAbilityPack,
  installAbility,
  isPackAbility,
  isSandboxPack,
  listInstalledAbilities,
  removeAbility,
  upgradeAbility,
} from '#bin/ability-manager.js'
import { installMissingPackages } from '#core/ability-dependencies.js'
import { AbilitySourceError, abilityOrigin, readAbilitySources, type AbilitySource } from '#core/ability-sources.js'
import type { AgentModule } from '#core/discover-agents.js'
import { isAppAbility } from '#core/mcp-apps.js'
import { WorkspaceAbilityError, listWorkspaceAbilities, removeWorkspaceAbility } from '#core/workspace-abilities.js'
import { fetchLatestAbilityVersion, searchPublicAbilities } from '../abilities-admin.js'
import { abilityDetails } from '../ability-details-admin.js'
import {
  describeAbilitySources,
  listPrivateAbilities,
  removeAbilitySourceFromConsole,
  saveAbilitySourceFromConsole,
} from '../ability-sources-admin.js'
import {
  MAX_UPLOAD_BYTES,
  installUploadedAbility,
  installWorkspaceAbility,
  type AbilityUpload,
} from '../workspace-abilities-admin.js'
import {
  errorMessage,
  queryParams,
  requireAgent,
  requireSecretsProtected,
  sendError,
  sendJson,
  type ReadJsonBodyFn,
  type ReadLimitedJsonBodyFn,
} from './respond.js'

export interface AbilitiesRoutesDeps {
  getEntry: (name: string) => AgentModule | undefined
  secretsProtected: boolean
  exitIfCodeChanged: (res: ServerResponse) => void
  readJsonBody: ReadJsonBodyFn
  readLimitedJsonBody: ReadLimitedJsonBodyFn
}

export function hasNodeModule(name: string): boolean {
  return existsSync(join(process.cwd(), 'node_modules', name))
}

export function installMissingDependencies(deps: string[]): Promise<string[]> {
  return installMissingPackages(process.cwd(), deps)
}

export async function installAbilityAndDependencies(
  agentName: string,
  spec: string,
  options: Parameters<typeof installAbility>[2] = {},
): ReturnType<typeof installAbility> {
  const result = await installAbility(agentName, spec, options)
  await installMissingDependencies(result.dependencies)
  return result
}

/** The workspace's abilities as the console lists them: each marked an
 * app, a pack (a sandbox one too) or a plain ability. The same after an
 * install or a removal as on a fresh load. */
function workspaceAbilitiesView() {
  return listWorkspaceAbilities().map((a) => {
    const app = isAppAbility(a)
    const pack = isPackAbility(a)
    return { ...a, app, pack, kind: pack ? 'pack' : app ? 'app' : 'ability', ...(pack && isSandboxPack(a) ? { sandbox: true } : {}) }
  })
}

export function createAbilitiesRoutes(deps: AbilitiesRoutesDeps) {
  async function handleAbilitiesGet(res: ServerResponse, agentName: string): Promise<void> {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    const installed = listInstalledAbilities(agentName)
    let sources: AbilitySource[] = []
    try {
      sources = readAbilitySources()
    } catch {}
    const abilities = await Promise.all(
      installed.map(async (a) => {
        const dependencies = a.dependencies !== undefined ? a.dependencies : ((await backfillDependencies(agentName, a.name)) ?? [])
        const origin = abilityOrigin(a.spec, a.name, sources)
        const latestVersion = origin.kind === 'official' || origin.kind === 'public' ? await fetchLatestAbilityVersion(a.name) : null
        const missingDependencies = dependencies.filter((dep) => !hasNodeModule(dep))
        return {
          ...a,
          // The same rule as abilityKindOfManifest: an App is a remote
          // MCP server (a url), not a local command one.
          kind: a.pack ? 'pack' : (a.mcp as { url?: string } | undefined)?.url ? 'app' : 'ability',
          origin,
          dependencies,
          latestVersion,
          upToDate: latestVersion !== null && latestVersion === a.version,
          missingDependencies,
        }
      }),
    )
    sendJson(res, 200, { abilities })
  }

  async function handleAbilitiesSearchGet(res: ServerResponse, agentName: string, query: string | null): Promise<void> {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    try {
      const results = await searchPublicAbilities(query ?? undefined)
      sendJson(res, 200, { results })
    } catch (err) {
      sendError(res, 502, err)
    }
  }

  async function handleAbilityInstallPost(req: IncomingMessage, res: ServerResponse, agentName: string): Promise<void> {
    if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to install an ability without LOOPENGINE_ADMIN_AUTH configured — set it before installing abilities through this route.')) return
    if (!requireAgent(res, deps.getEntry, agentName)) return
    const body = await deps.readJsonBody(req)
    if (typeof body.spec !== 'string' || !body.spec) {
      sendJson(res, 400, { error: 'spec is required' })
      return
    }
    let features: string[] | undefined
    if (body.features !== undefined) {
      if (!Array.isArray(body.features) || body.features.some((f) => typeof f !== 'string')) {
        sendJson(res, 400, { error: 'features must be an array of strings' })
        return
      }
      features = body.features as string[]
    }
    let packConfig: Record<string, unknown> | undefined
    if (body.config !== undefined) {
      if (typeof body.config !== 'object' || body.config === null || Array.isArray(body.config)) {
        sendJson(res, 400, { error: 'config must be a JSON object' })
        return
      }
      packConfig = body.config as Record<string, unknown>
    }
    try {
      const result = await installAbilityAndDependencies(agentName, body.spec, {
        ...(features !== undefined ? { features } : {}),
        ...(packConfig !== undefined ? { packConfig } : {}),
      })
      sendJson(res, 200, result)
    } catch (err) {
      const status =
        err instanceof AbilityAlreadyInstalledError || err instanceof AbilityCollisionError
          ? 409
          : err instanceof AbilityManifestError || err instanceof AbilityVersionError
            ? 422
            : 500
      sendError(res, status, err)
    }
  }

  async function handleAbilityPackPatch(req: IncomingMessage, res: ServerResponse, agentName: string, abilityName: string): Promise<boolean> {
    if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to configure a pack without LOOPENGINE_ADMIN_AUTH configured — set it before configuring packs through this route.')) return false
    if (!requireAgent(res, deps.getEntry, agentName)) return false
    const body = await deps.readJsonBody(req)
    let features: string[] | undefined
    if (body.features !== undefined) {
      if (!Array.isArray(body.features) || body.features.some((f) => typeof f !== 'string')) {
        sendJson(res, 400, { error: 'features must be an array of strings' })
        return false
      }
      features = body.features as string[]
    }
    let config: Record<string, unknown> | undefined
    if (body.config !== undefined) {
      if (typeof body.config !== 'object' || body.config === null || Array.isArray(body.config)) {
        sendJson(res, 400, { error: 'config must be a JSON object' })
        return false
      }
      config = body.config as Record<string, unknown>
    }
    const force = body.force === true
    try {
      const result = await configureAbilityPack(agentName, abilityName, {
        ...(features !== undefined ? { features } : {}),
        ...(config !== undefined ? { config } : {}),
        force,
      })
      sendJson(res, 200, result)
      return result.codeChanged
    } catch (err) {
      const status =
        err instanceof AbilityNotInstalledError
          ? 404
          : err instanceof AbilityCollisionError
            ? 409
            : err instanceof AbilityManifestError
              ? 422
              : 500
      sendError(res, status, err)
      return false
    }
  }

  async function handleAbilityUpgradePost(req: IncomingMessage, res: ServerResponse, agentName: string, abilityName: string): Promise<void> {
    if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to upgrade an ability without LOOPENGINE_ADMIN_AUTH configured — set it before upgrading abilities through this route.')) return
    if (!requireAgent(res, deps.getEntry, agentName)) return
    const body = await deps.readJsonBody(req)
    const spec = typeof body.spec === 'string' && body.spec ? body.spec : undefined
    // A Pack's settings to add or change with the upgrade (one the new
    // version requires, say).
    const packConfig = body.config && typeof body.config === 'object' && !Array.isArray(body.config) ? (body.config as Record<string, unknown>) : undefined
    try {
      const result = await upgradeAbility(agentName, abilityName, { ...(spec ? { spec } : {}), ...(packConfig ? { packConfig } : {}) })
      await installMissingDependencies(listInstalledAbilities(agentName).find((a) => a.name === abilityName)?.dependencies ?? [])
      sendJson(res, 200, result)
    } catch (err) {
      const status =
        err instanceof AbilityNotInstalledError
          ? 404
          : err instanceof AbilityManifestError || err instanceof AbilityVersionError
            ? 422
            : 500
      sendError(res, status, err)
    }
  }

  async function handleAbilityUninstallDelete(res: ServerResponse, agentName: string, abilityName: string, force: boolean): Promise<void> {
    if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to uninstall an ability without LOOPENGINE_ADMIN_AUTH configured — set it before uninstalling abilities through this route.')) return
    if (!requireAgent(res, deps.getEntry, agentName)) return
    try {
      sendJson(res, 200, removeAbility(agentName, abilityName, force))
    } catch (err) {
      sendError(res, err instanceof AbilityNotInstalledError ? 404 : 500, err)
    }
  }

  async function handleAbilityInstallDepsPost(res: ServerResponse, agentName: string, abilityName: string): Promise<void> {
    if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to run npm install without LOOPENGINE_ADMIN_AUTH configured — set it before installing dependencies through this route.')) return
    if (!requireAgent(res, deps.getEntry, agentName)) return
    const record = listInstalledAbilities(agentName).find((a) => a.name === abilityName)
    if (!record) {
      sendJson(res, 404, { error: `Ability '${abilityName}' isn't installed for '${agentName}'.` })
      return
    }
    const depsList = record.dependencies ?? []
    if (!depsList.length) {
      sendJson(res, 200, { installed: [] })
      return
    }
    try {
      const installed = await installMissingDependencies(depsList)
      sendJson(res, 200, { installed })
    } catch (err) {
      const stderr = err && typeof err === 'object' && 'stderr' in err ? String((err as { stderr: unknown }).stderr) : undefined
      sendJson(res, 500, { error: stderr || errorMessage(err) })
    }
  }

  async function handleAbilitiesRoute(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
    if (pathname === '/config/ability-sources' && req.method === 'GET') {
      sendJson(res, 200, { ...describeAbilitySources(), canSave: deps.secretsProtected }, { noStore: true })
      return true
    }

    const abilitySourceMatch = pathname.match(/^\/config\/ability-sources(?:\/([a-z0-9-]+))?$/)
    if (abilitySourceMatch && (req.method === 'PUT' || req.method === 'DELETE')) {
      if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to change ability sources without LOOPENGINE_ADMIN_AUTH configured: set it first, or edit ability-sources.yml and .env.')) return true
      try {
        if (req.method === 'PUT') await saveAbilitySourceFromConsole(await deps.readJsonBody(req))
        else if (abilitySourceMatch[1]) await removeAbilitySourceFromConsole(abilitySourceMatch[1])
        else throw new AbilitySourceError('Name the source to remove')
      } catch (err) {
        sendError(res, err instanceof AbilitySourceError ? 400 : 500, err)
        return true
      }
      sendJson(res, 200, { ...describeAbilitySources(), canSave: deps.secretsProtected })
      return true
    }

    if (pathname === '/abilities/details' && req.method === 'GET') {
      const params = queryParams(req)
      const spec = params.get('spec')?.trim()
      const agent = params.get('agent') ?? undefined
      if (!spec || (agent && !deps.getEntry(agent))) {
        sendJson(res, 400, { error: spec ? `unknown agent '${agent}'` : 'spec is required' })
        return true
      }
      try {
        sendJson(res, 200, await abilityDetails(spec, { agent }))
      } catch (err) {
        sendError(res, 502, err)
      }
      return true
    }

    if (pathname === '/abilities/workspace' && req.method === 'GET') {
      sendJson(
        res,
        200,
        {
          abilities: workspaceAbilitiesView(),
        },
        { noStore: true },
      )
      return true
    }
    if (pathname === '/abilities/workspace' && (req.method === 'POST' || req.method === 'DELETE')) {
      if (!requireSecretsProtected(res, deps.secretsProtected, 'Managing workspace abilities installs code on this server, so it needs LOOPENGINE_ADMIN_AUTH set first.')) return true
      try {
        if (req.method === 'POST') {
          const spec = (await deps.readJsonBody(req)).spec
          if (typeof spec !== 'string' || !spec.trim()) throw new WorkspaceAbilityError('spec is required')
          await installWorkspaceAbility(spec.trim())
        } else {
          removeWorkspaceAbility(queryParams(req).get('name') ?? '')
        }
      } catch (err) {
        sendError(res, err instanceof WorkspaceAbilityError ? 400 : 502, err)
        return true
      }
      sendJson(res, 200, { abilities: workspaceAbilitiesView() })
      return true
    }

    if (pathname === '/abilities/workspace/upload' && req.method === 'POST') {
      if (!requireSecretsProtected(res, deps.secretsProtected, 'Uploading a workspace ability installs code on this server, so it needs LOOPENGINE_ADMIN_AUTH set first.')) return true
      try {
        const body = await deps.readLimitedJsonBody(req, Math.ceil(MAX_UPLOAD_BYTES * 1.4) + 64 * 1024)
        const upload: AbilityUpload =
          body.kind === 'files' && Array.isArray(body.files)
            ? {
                kind: 'files',
                folderName: typeof body.folderName === 'string' ? body.folderName : undefined,
                files: (body.files as Array<{ path?: unknown; data?: unknown }>).map((f) => ({ path: String(f?.path ?? ''), data: String(f?.data ?? '') })),
              }
            : { kind: 'archive', fileName: String(body.fileName ?? ''), data: String(body.data ?? '') }
        await installUploadedAbility(upload)
      } catch (err) {
        sendError(res, err instanceof WorkspaceAbilityError ? 400 : 500, err)
        return true
      }
      sendJson(res, 200, { abilities: workspaceAbilitiesView() })
      return true
    }

    if (pathname === '/abilities/search' && req.method === 'GET') {
      try {
        const results = await searchPublicAbilities(queryParams(req).get('q') ?? undefined)
        sendJson(res, 200, { results })
      } catch (err) {
        sendError(res, 502, err)
      }
      return true
    }

    if (pathname === '/abilities/private' && req.method === 'GET') {
      sendJson(res, 200, await listPrivateAbilities(), { noStore: true })
      return true
    }

    const abilitiesSearchMatch = pathname.match(/^\/agents\/([^/]+)\/abilities\/search$/)
    if (abilitiesSearchMatch && req.method === 'GET') {
      await handleAbilitiesSearchGet(res, decodeURIComponent(abilitiesSearchMatch[1]), queryParams(req).get('q'))
      return true
    }

    const abilityUpgradeMatch = pathname.match(/^\/agents\/([^/]+)\/abilities\/([^/]+)\/upgrade$/)
    if (abilityUpgradeMatch && req.method === 'POST') {
      await handleAbilityUpgradePost(req, res, decodeURIComponent(abilityUpgradeMatch[1]), decodeURIComponent(abilityUpgradeMatch[2]))
      deps.exitIfCodeChanged(res)
      return true
    }

    const abilityInstallDepsMatch = pathname.match(/^\/agents\/([^/]+)\/abilities\/([^/]+)\/install-deps$/)
    if (abilityInstallDepsMatch && req.method === 'POST') {
      await handleAbilityInstallDepsPost(res, decodeURIComponent(abilityInstallDepsMatch[1]), decodeURIComponent(abilityInstallDepsMatch[2]))
      deps.exitIfCodeChanged(res)
      return true
    }

    const abilityPackMatch = pathname.match(/^\/agents\/([^/]+)\/abilities\/([^/]+)\/pack$/)
    if (abilityPackMatch && req.method === 'PATCH') {
      const codeChanged = await handleAbilityPackPatch(req, res, decodeURIComponent(abilityPackMatch[1]), decodeURIComponent(abilityPackMatch[2]))
      if (codeChanged) deps.exitIfCodeChanged(res)
      return true
    }

    const abilityMatch = pathname.match(/^\/agents\/([^/]+)\/abilities\/([^/]+)$/)
    if (abilityMatch && req.method === 'DELETE') {
      const force = queryParams(req).get('force') === 'true'
      await handleAbilityUninstallDelete(res, decodeURIComponent(abilityMatch[1]), decodeURIComponent(abilityMatch[2]), force)
      deps.exitIfCodeChanged(res)
      return true
    }

    const abilitiesMatch = pathname.match(/^\/agents\/([^/]+)\/abilities$/)
    if (abilitiesMatch && req.method === 'GET') {
      await handleAbilitiesGet(res, decodeURIComponent(abilitiesMatch[1]))
      return true
    }
    if (abilitiesMatch && req.method === 'POST') {
      await handleAbilityInstallPost(req, res, decodeURIComponent(abilitiesMatch[1]))
      deps.exitIfCodeChanged(res)
      return true
    }

    return false
  }

  return { handleAbilitiesRoute }
}
