// Abilities & private ability sources admin routes:
//   GET/PUT/DELETE /config/ability-sources(/:name)
//   GET/PUT /config/presets
//   GET            /abilities/details
//   GET/POST/DEL   /abilities/workspace
//   POST           /abilities/workspace/upload
//   GET            /packs
//   POST           /packs/launch
//   GET            /abilities/search
//   GET            /abilities/private
//   GET            /agents/:name/abilities/search
//   POST           /agents/:name/abilities/:ability/upgrade
//   POST           /agents/:name/abilities/:ability/install-deps
//   PATCH          /agents/:name/abilities/:ability/pack
//   DELETE         /agents/:name/abilities/:ability
//   GET/POST       /agents/:name/abilities
import { existsSync, rmSync } from 'node:fs'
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
  configureAbilityTools,
  installAbility,
  isPackAbility,
  isSandboxPack,
  listInstalledAbilities,
  packDefaultAgent,
  preparePackLaunch,
  removeAbility,
  upgradeAbility,
  type PreparedPackLaunch,
} from '#bin/ability-manager.js'
import {
  AgentExistsError,
  AgentModelError,
  AgentNameError,
  scaffoldAgent,
  type AgentTemplateOptions,
} from '#bin/cli.js'
import { installMissingPackages } from '#core/abilities/ability-dependencies.js'
import { agentDir } from '#core/agent-env.js'
import semver from 'semver'
import { AbilitySourceError, abilityOrigin, forgetSourceVersion, readAbilitySources, sourceVersionOf, type AbilitySource } from '#core/abilities/ability-sources.js'
import type { AgentModule } from '#core/discover-agents.js'
import { isAppAbility } from '#core/mcp/mcp-apps.js'
import { WorkspaceAbilityError, listWorkspaceAbilities, removeWorkspaceAbility, workspaceAbilityAt } from '#core/abilities/workspace-abilities.js'
import { fetchLatestAbilityVersion, searchPublicAbilities } from '../abilities-admin.js'
import { abilityDetails } from '../ability-details-admin.js'
import { inSandbox, readAbilityDetails, sandboxAtHire } from '#core/abilities/ability-details.js'
import { addPackApps, appsForFeatures, packAppsStatus, workspaceConnectedApps, type PackAppStatus } from '../pack-apps.js'
import { PresetSettingsError, addPresetOrAgent, describePresetSettings, loadPresets, savePresetSettings, sourceOfferings } from '../presets-admin.js'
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
  isDecision,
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
  /** The workspace's agents, to say which were hired from a ready-made
   * agent (Hire an agent). */
  listAgents?: () => string[]
  secretsProtected: boolean
  exitIfCodeChanged: (res: ServerResponse) => void
  readJsonBody: ReadJsonBodyFn
  readLimitedJsonBody: ReadLimitedJsonBodyFn
  /** Optional hooks for `POST /packs/launch` (scaffolding + live registration + audit). */
  projectDir?: () => string
  pickModel?: () => AgentTemplateOptions['model'] | undefined
  registerNewAgent?: (indexPath: string) => Promise<{ registered: boolean; error?: string }>
  recordAudit?: (req: IncomingMessage, event: { agent: string; label: string; path: string; data?: Record<string, unknown> }) => void
  /** Test-only overrides for `POST /packs/launch`. */
  fetchAbilityDir?: (spec: string) => string
  /** Test seam: fetches presets and what Hire an agent's add box names (GET /packs, POST /packs/add). */
  fetchAddDir?: (spec: string) => Promise<string>
  /** Test seam: the HTTP fetch private sources are listed with (GET /packs). */
  fetchSources?: typeof fetch
  installPack?: typeof installAbilityAndDependencies
}

const LAUNCH_PROVIDERS = new Set(['anthropic', 'openai', 'deepseek', 'kimi', 'glm', 'gemini', 'xai', 'meta'])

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
    const defaultAgent = pack ? packDefaultAgent(a) : undefined
    return {
      ...a,
      app,
      pack,
      kind: pack ? 'pack' : app ? 'app' : 'ability',
      // How hiring it goes: starting in its sandbox, or able to.
      ...(pack ? sandboxView(a.spec) : {}),
      ...(defaultAgent ? { defaultAgent } : {}),
    }
  })
}

/** The apps a pack's features use, each connected or not, for the Hire
 * panel: added on hiring when connected, else suggested first. */
function appsOfPack(pack: { features?: Array<{ id: string; title: string; apps?: string[] }> } | undefined): { apps?: PackAppStatus[] } {
  const all = appsForFeatures(pack as never, (pack?.features ?? []).map((f) => f.id))
  if (!all.size) return {}
  return { apps: packAppsStatus('', all, workspaceConnectedApps([])) }
}

/** An installed pack's features by title, each on or off, for the
 * Role's features chip. */
function featureTitlesOf(a: { spec?: string; pack?: { enabledFeatures?: string[] } }): { featureTitles?: Array<{ title: string; on: boolean }> } {
  if (!a.spec) return {}
  try {
    const features = readAbilityDetails(a.spec.startsWith('file:') ? a.spec.slice('file:'.length) : a.spec).pack?.features ?? []
    const on = a.pack?.enabledFeatures ?? []
    return features.length ? { featureTitles: features.map((f) => ({ title: f.title, on: on.includes(f.id) })) } : {}
  } catch {
    return {}
  }
}

/** The apps an installed pack's enabled features use, for its agent. */
function installedPackNeeds(agentName: string, a: { spec?: string; pack?: { enabledFeatures?: string[] } }): Map<string, string[]> {
  if (!a.spec || !a.pack) return new Map()
  try {
    return appsForFeatures(readAbilityDetails(a.spec.startsWith('file:') ? a.spec.slice('file:'.length) : a.spec).pack, a.pack.enabledFeatures ?? [])
  } catch {
    return new Map()
  }
}

/** A pack's hiring card: its sandbox "starts" (the default) or "can" (a
 * setting away); `sandbox` kept for the older "starts" flag. */
function sandboxView(spec: string): { sandboxAtHire?: 'starts' | 'can'; sandbox?: true } {
  let atHire: 'starts' | 'can' | undefined
  try {
    atHire = sandboxAtHire(readAbilityDetails(spec.startsWith('file:') ? spec.slice('file:'.length) : spec).pack)
  } catch {
    atHire = isSandboxPack(spec) ? 'starts' : undefined
  }
  return atHire ? { sandboxAtHire: atHire, ...(atHire === 'starts' ? { sandbox: true as const } : {}) } : {}
}

/** An installed pack in its sandbox with its settings now: by the
 * setting its manifest names, else its sandbox flag. */
function sandboxNowOf(a: { spec?: string; pack?: { sandbox?: true; config?: Record<string, unknown> } }): boolean {
  if (a.spec?.startsWith('file:')) {
    try {
      const d = readAbilityDetails(a.spec.slice('file:'.length))
      if (d.pack?.sandboxSetting) return inSandbox(d.pack, a.pack?.config)
    } catch {}
  }
  return a.pack?.sandbox === true
}

/** The newer of two versions; either may be missing or not a version. */
function newest(a: string | null | undefined, b: string | null | undefined): string | null {
  const ok = [a, b].filter((v): v is string => Boolean(v && semver.valid(v)))
  return ok.length ? ok.reduce((x, y) => (semver.gt(y, x) ? y : x)) : a || b || null
}

function isNewer(latest: string, installed: string | undefined): boolean {
  if (!installed) return true
  return semver.valid(latest) && semver.valid(installed) ? semver.gt(latest, installed) : latest !== installed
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
        // npm's latest for a public one; for a copy of a workspace ability,
        // the newer of that copy and its source (a GitHub repo) now.
        const copyOf = a.spec?.startsWith('file:') ? workspaceAbilityAt(a.spec.slice('file:'.length)) : undefined
        const latestVersion = origin.kind === 'official' || origin.kind === 'public'
          ? await fetchLatestAbilityVersion(a.name)
          : copyOf
            ? newest(copyOf.version, await sourceVersionOf(copyOf.source))
            : null
        const missingDependencies = dependencies.filter((dep) => !hasNodeModule(dep))
        return {
          ...a,
          // The same rule as abilityKindOfManifest: an App is a remote
          // MCP server (a url), not a local command one.
          kind: a.pack ? 'pack' : (a.mcp as { url?: string } | undefined)?.url ? 'app' : 'ability',
          origin,
          dependencies,
          latestVersion,
          // A pack in its sandbox now (its sandbox setting), for the Role.
          ...(a.pack ? { sandboxNow: sandboxNowOf(a), ...featureTitlesOf(a) } : {}),
          // The apps its features use, and whether the agent has them.
          ...(() => {
            const needs = a.pack ? installedPackNeeds(agentName, a) : new Map<string, string[]>()
            return needs.size ? { apps: packAppsStatus(agentName, needs, workspaceConnectedApps(deps.listAgents?.() ?? [agentName])) } : {}
          })(),
          // Unknown (null) when there's no telling: no notice then.
          upToDate: latestVersion === null ? null : !isNewer(latestVersion, a.version),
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
    let tools: string[] | undefined
    if (body.tools !== undefined) {
      if (!Array.isArray(body.tools) || body.tools.some((t) => typeof t !== 'string' || !t)) {
        sendJson(res, 400, { error: 'tools must be an array of tool names' })
        return
      }
      tools = body.tools as string[]
    }
    let toolDecisions: Record<string, 'allow' | 'ask' | 'deny'> | undefined
    if (body.toolDecisions !== undefined) {
      if (typeof body.toolDecisions !== 'object' || body.toolDecisions === null || Array.isArray(body.toolDecisions)) {
        sendJson(res, 400, { error: 'toolDecisions must be an object' })
        return
      }
      const parsedDecisions: Record<string, 'allow' | 'ask' | 'deny'> = {}
      for (const [k, v] of Object.entries(body.toolDecisions as Record<string, unknown>)) {
        if (!isDecision(v)) {
          sendJson(res, 400, { error: `Invalid decision for '${k}': must be allow, ask, or deny` })
          return
        }
        parsedDecisions[k] = v
      }
      toolDecisions = parsedDecisions
    }
    try {
      const result = await installAbilityAndDependencies(agentName, body.spec, {
        ...(features !== undefined ? { features } : {}),
        ...(packConfig !== undefined ? { packConfig } : {}),
        ...(tools !== undefined ? { tools } : {}),
        ...(toolDecisions !== undefined ? { toolDecisions } : {}),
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

  async function handleAbilityToolsGet(res: ServerResponse, agentName: string, abilityName: string): Promise<void> {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    const record = listInstalledAbilities(agentName).find((a) => a.name === abilityName)
    if (!record) {
      sendJson(res, 404, { error: `Ability '${abilityName}' isn't installed for '${agentName}'.` })
      return
    }
    const spec = record.spec || (record.version ? `${record.name}@${record.version}` : record.name)
    try {
      const details = await abilityDetails(spec, { agent: agentName })
      const installedSet = new Set(record.tools ?? [])
      const tools = details.tools.map((t) => {
        const selected = installedSet.has(t.name) || [...installedSet].some((rt) => rt.endsWith(`__${t.name}`))
        const def = t.decision ?? 'ask'
        return {
          name: t.name,
          description: t.description ?? '',
          default: def,
          selected,
          decision: selected ? (t.agentDecision ?? def) : def,
        }
      })
      sendJson(res, 200, { ability: abilityName, title: details.name, spec, installed: true, tools }, { noStore: true })
    } catch (err) {
      sendError(res, 502, err)
    }
  }

  async function handleAbilityToolsPut(req: IncomingMessage, res: ServerResponse, agentName: string, abilityName: string): Promise<boolean> {
    if (!requireSecretsProtected(res, deps.secretsProtected, "Changing an agent's ability tools needs LOOPENGINE_ADMIN_AUTH set first.")) return false
    if (!requireAgent(res, deps.getEntry, agentName)) return false
    const body = await deps.readJsonBody(req)
    if (!Array.isArray(body.tools) || body.tools.some((t) => typeof t !== 'string' || !t)) {
      sendJson(res, 400, { error: 'tools must be an array of tool names' })
      return false
    }
    let toolDecisions: Record<string, 'allow' | 'ask' | 'deny'> | undefined
    if (body.toolDecisions !== undefined) {
      if (typeof body.toolDecisions !== 'object' || body.toolDecisions === null || Array.isArray(body.toolDecisions)) {
        sendJson(res, 400, { error: 'toolDecisions must be an object' })
        return false
      }
      const parsed: Record<string, 'allow' | 'ask' | 'deny'> = {}
      for (const [k, v] of Object.entries(body.toolDecisions as Record<string, unknown>)) {
        if (!isDecision(v)) {
          sendJson(res, 400, { error: `Invalid decision for '${k}': must be allow, ask, or deny` })
          return false
        }
        parsed[k] = v
      }
      toolDecisions = parsed
    }
    try {
      const result = await configureAbilityTools(agentName, abilityName, {
        tools: body.tools as string[],
        ...(toolDecisions ? { toolDecisions } : {}),
        force: body.force === true,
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
      // A feature turned on that uses an app: added when connected.
      let apps: PackAppStatus[] = []
      const record = listInstalledAbilities(agentName).find((a) => a.name === abilityName)
      const needs = record ? installedPackNeeds(agentName, record) : new Map<string, string[]>()
      if (needs.size) apps = await addPackApps(agentName, needs, workspaceConnectedApps(deps.listAgents?.() ?? [agentName])).catch(() => [])
      sendJson(res, 200, { ...result, ...(apps.length ? { apps } : {}) })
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

  function copyOfWorkspaceAbility(agentName: string, abilityName: string) {
    const record = listInstalledAbilities(agentName).find((a) => a.name === abilityName)
    return record?.spec?.startsWith('file:') ? workspaceAbilityAt(record.spec.slice('file:'.length)) : undefined
  }

  async function handleAbilityUpgradePost(req: IncomingMessage, res: ServerResponse, agentName: string, abilityName: string): Promise<void> {
    if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to upgrade an ability without LOOPENGINE_ADMIN_AUTH configured — set it before upgrading abilities through this route.')) return
    if (!requireAgent(res, deps.getEntry, agentName)) return
    const body = await deps.readJsonBody(req)
    const spec = typeof body.spec === 'string' && body.spec ? body.spec : undefined
    // A Pack's settings to add or change with the upgrade (one the new
    // version requires, say).
    const packConfig = body.config && typeof body.config === 'object' && !Array.isArray(body.config) ? (body.config as Record<string, unknown>) : undefined
    // An agent's copy of a workspace ability: the workspace's copy is
    // fetched again from where it came from first (a GitHub repo, a
    // registry), so Update brings what the source has now. An uploaded
    // one has nowhere to come from again.
    const copyOf = !spec ? copyOfWorkspaceAbility(agentName, abilityName) : undefined
    if (copyOf && !/^(upload|mcp):/.test(copyOf.source)) {
      try {
        await installWorkspaceAbility(copyOf.source, deps.fetchAddDir ? { fetchDir: deps.fetchAddDir } : {})
        forgetSourceVersion(copyOf.source)
      } catch (err) {
        sendError(res, 502, new Error(`Couldn't fetch ${copyOf.source} again: ${err instanceof Error ? err.message : String(err)}`))
        return
      }
    }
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

  async function handlePackLaunchPost(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    if (
      !requireSecretsProtected(
        res,
        deps.secretsProtected,
        'Refusing to launch an agent from a pack without LOOPENGINE_ADMIN_AUTH configured — set it before launching packs through this route.',
      )
    ) {
      return false
    }
    const body = await deps.readJsonBody(req)
    const spec = typeof body.spec === 'string' ? body.spec.trim() : ''
    if (!spec) {
      sendJson(res, 400, { error: 'spec is required' })
      return false
    }
    if (body.agentName !== undefined && typeof body.agentName !== 'string') {
      sendJson(res, 400, { error: 'agentName must be a string' })
      return false
    }
    if (body.displayName !== undefined && typeof body.displayName !== 'string') {
      sendJson(res, 400, { error: 'displayName must be a string' })
      return false
    }
    if (body.systemPrompt !== undefined && typeof body.systemPrompt !== 'string') {
      sendJson(res, 400, { error: 'systemPrompt must be a string' })
      return false
    }
    let features: string[] | undefined
    if (body.features !== undefined) {
      if (!Array.isArray(body.features) || body.features.some((f) => typeof f !== 'string')) {
        sendJson(res, 400, { error: 'features must be an array of strings' })
        return false
      }
      features = body.features as string[]
    }
    let packConfig: Record<string, unknown> | undefined
    if (body.config !== undefined) {
      if (typeof body.config !== 'object' || body.config === null || Array.isArray(body.config)) {
        sendJson(res, 400, { error: 'config must be a JSON object' })
        return false
      }
      packConfig = body.config as Record<string, unknown>
    }
    let model: AgentTemplateOptions['model'] | undefined
    if (body.model !== undefined) {
      if (typeof body.model !== 'object' || body.model === null || Array.isArray(body.model)) {
        sendJson(res, 400, { error: 'model must be an object with provider (and model)' })
        return false
      }
      const m = body.model as { provider?: unknown; model?: unknown }
      if (typeof m.provider !== 'string' || !LAUNCH_PROVIDERS.has(m.provider)) {
        sendJson(res, 400, { error: `Unknown model provider '${String(m.provider)}'` })
        return false
      }
      if (m.model !== undefined && typeof m.model !== 'string') {
        sendJson(res, 400, { error: 'model.model must be a string' })
        return false
      }
      model = {
        provider: m.provider as NonNullable<AgentTemplateOptions['model']>['provider'],
        ...(typeof m.model === 'string' && m.model.trim() ? { model: m.model.trim() } : {}),
      }
    } else {
      model = deps.pickModel?.()
    }

    let prepared: PreparedPackLaunch
    try {
      prepared = await preparePackLaunch(spec, {
        ...(typeof body.agentName === 'string' && body.agentName.trim() ? { agentName: body.agentName.trim() } : {}),
        ...(typeof body.displayName === 'string' && body.displayName.trim() ? { displayName: body.displayName.trim() } : {}),
        ...(typeof body.systemPrompt === 'string' && body.systemPrompt.trim() ? { systemPrompt: body.systemPrompt.trim() } : {}),
        ...(features !== undefined ? { features } : {}),
        ...(packConfig !== undefined ? { packConfig } : {}),
        ...(deps.fetchAbilityDir ? { fetchAbilityDir: deps.fetchAbilityDir } : {}),
      })
    } catch (err) {
      const status = err instanceof AbilityManifestError || err instanceof AbilityVersionError ? 422 : 500
      sendError(res, status, err)
      return false
    }

    const baseDir = deps.projectDir?.() ?? process.cwd()
    const agentRoot = join(baseDir, 'agents', prepared.agentName)
    let scaffolded = false

    try {
      if (deps.getEntry(prepared.agentName) || existsSync(agentRoot) || existsSync(agentDir(prepared.agentName))) {
        sendJson(res, 409, {
          error: `Agent '${prepared.agentName}' already exists: choose another Agent ID.`,
        })
        return false
      }

      const indexPath = await scaffoldAgent(baseDir, prepared.agentName, {
        ...(prepared.displayName ? { displayName: prepared.displayName } : {}),
        ...(prepared.systemPrompt ? { systemPrompt: prepared.systemPrompt } : {}),
        ...(model ? { model } : {}),
      })
      scaffolded = true

      const installFn = deps.installPack ?? installAbilityAndDependencies
      const installed = await installFn(prepared.agentName, spec, {
        fetchAbilityDir: () => prepared.abilityDir,
        features: prepared.enabledFeatures,
        packConfig: prepared.config,
      })

      // The workspace apps its features use: added when connected, else
      // suggested to connect first. A failure here doesn't undo the hire.
      let apps: PackAppStatus[] = []
      try {
        const needs = appsForFeatures(readAbilityDetails(prepared.abilityDir).pack, prepared.enabledFeatures)
        if (needs.size) apps = await addPackApps(prepared.agentName, needs, workspaceConnectedApps([...(deps.listAgents?.() ?? []), prepared.agentName]))
      } catch (err) {
        console.error('[loopengine] adding a hired agent\'s apps failed:', err)
      }

      let registered = false
      let registrationError: string | undefined
      if (deps.registerNewAgent) {
        try {
          const reg = await deps.registerNewAgent(indexPath)
          registered = reg.registered
          registrationError = reg.error
        } catch (err) {
          registrationError = errorMessage(err)
        }
      }

      deps.recordAudit?.(req, {
        agent: prepared.agentName,
        label: 'Launched an agent from a pack',
        path: '/packs/launch',
        data: {
          pack: prepared.manifest.name,
          version: prepared.manifest.version,
          features: prepared.enabledFeatures,
          ...(prepared.displayName ? { displayName: prepared.displayName } : {}),
        },
      })

      sendJson(res, 200, {
        agent: prepared.agentName,
        ...(prepared.displayName ? { displayName: prepared.displayName } : {}),
        pack: prepared.manifest.name,
        path: indexPath,
        registered,
        ...(registrationError ? { error: registrationError } : {}),
        enabledFeatures: prepared.enabledFeatures,
        installed: installed.installed,
        dependencies: installed.dependencies,
        ...(apps.length ? { apps } : {}),
      })
      return true
    } catch (err) {
      if (scaffolded) {
        try {
          rmSync(agentRoot, { recursive: true, force: true })
        } catch {}
      }
      const status =
        err instanceof AgentNameError || err instanceof AgentModelError
          ? 400
          : err instanceof AgentExistsError || err instanceof AbilityAlreadyInstalledError || err instanceof AbilityCollisionError
            ? 409
            : err instanceof AbilityManifestError || err instanceof AbilityVersionError
              ? 422
              : 500
      sendError(res, status, err)
      return false
    } finally {
      prepared.cleanup()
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

    // The workspace's presets (Hire an agent's preset buttons), each with
    // whether it could be read.
    if (pathname === '/config/presets' && (req.method === 'GET' || req.method === 'PUT')) {
      if (req.method === 'PUT') {
        if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to change presets without LOOPENGINE_ADMIN_AUTH configured: set it first, or set LOOPENGINE_PRESETS in .env.')) return true
        try {
          await savePresetSettings(await deps.readJsonBody(req))
        } catch (err) {
          sendError(res, err instanceof PresetSettingsError ? 400 : 500, err)
          return true
        }
      }
      const presets = (await loadPresets(deps.fetchAddDir ? { fetchDir: deps.fetchAddDir } : {})).map((p) => ({ spec: p.spec, title: p.title, agents: p.agents.length, ...(p.error ? { error: p.error } : {}), agentErrors: p.agents.filter((a) => a.error).map((a) => `${a.spec}: ${a.error}`) }))
      sendJson(res, 200, { ...describePresetSettings(), presets, canSave: deps.secretsProtected }, { noStore: true })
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
        const details = await abilityDetails(spec, { agent })
        sendJson(res, 200, { ...details, ...appsOfPack(details.pack) })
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

    // Hire an agent's ready-made agents: the workspace's presets, then its
    // agents that are in no preset.
    if (pathname === '/packs' && req.method === 'GET') {
      const packs = workspaceAbilitiesView().filter((a) => a.pack)
      const have = new Map(packs.map((p) => [p.name, p]))
      const fetchDir = deps.fetchAddDir ? { fetchDir: deps.fetchAddDir } : {}
      const presetSettings = describePresetSettings()
      // What the workspace's private sources offer: their presets (unless
      // hidden, or already among the workspace's own) and their ready-made
      // agents, shown without being asked.
      const offered = await sourceOfferings(deps.fetchSources ? { fetch: deps.fetchSources } : {})
      const configured = await loadPresets(fetchDir)
      const configuredSpecs = new Set(configured.map((p) => p.spec))
      const fromSources = offered.presets.filter((p) => !configuredSpecs.has(p.spec) && !presetSettings.hidden.includes(p.spec))
      const sourcePresets = await loadPresets({ ...fetchDir, specs: fromSources.map((p) => p.spec) })
      const sourceOf = new Map(fromSources.map((p) => [p.spec, p.source]))
      // The agents already hired from each ready-made agent: its name, to
      // the agents (and their names) it's the role of.
      const hiredAs = new Map<string, Array<{ agent: string; displayName?: string }>>()
      for (const agent of deps.listAgents?.() ?? []) {
        try {
          for (const a of listInstalledAbilities(agent)) {
            if (!a.pack) continue
            const displayName = (deps.getEntry(agent)?.config as { displayName?: string } | undefined)?.displayName
            hiredAs.set(a.name, [...(hiredAs.get(a.name) ?? []), { agent, ...(displayName ? { displayName } : {}) }])
          }
        } catch {}
      }
      const hired = (name: string) => (hiredAs.has(name) ? { hiredAs: hiredAs.get(name) } : {})
      // Each agent marked with the workspace's own copy when it has one.
      const withInstalled = (preset: (typeof configured)[number]) => ({
        ...preset,
        agents: preset.agents.map((agent) => {
          const own = have.get(agent.name)
          return own ? { ...agent, installed: true, spec: own.spec, version: own.version, ...hired(agent.name) } : { ...agent, installed: false, ...hired(agent.name) }
        }),
      })
      // Which presets the workspace added (removable), which came from a
      // private source (hidden one by one) and which are LoopEngine's
      // (hidden all together), for Hire an agent's buttons.
      const presets = [
        ...configured.map((p) => ({ ...withInstalled(p), own: presetSettings.specs.includes(p.spec) })),
        ...sourcePresets.map((p) => ({ ...withInstalled(p), own: false, source: sourceOf.get(p.spec) })),
      ]
      const inPresets = new Set(presets.flatMap((p) => p.agents.map((a) => a.name)))
      const others = packs.filter((p) => !inPresets.has(p.name)).map((p) => {
        let role: string | undefined
        let summary: string | undefined
        try {
          const d = readAbilityDetails(p.spec.slice('file:'.length))
          role = d.pack?.role
          summary = d.pack?.summary
        } catch {}
        return { ...p, ...(role ? { role } : {}), ...(summary ? { summary } : {}), ...hired(p.name) }
      })
      // A source's ready-made agents in no preset and not in the workspace yet.
      const sourceAgents = offered.agents
        .filter((a) => !inPresets.has(a.name) && !have.has(a.name))
        .map((a) => ({ spec: a.spec, name: a.name, version: a.version, role: a.agent?.role, summary: a.agent?.summary, description: a.description, source: a.source }))
      const hiddenPresets = offered.presets.filter((p) => presetSettings.hidden.includes(p.spec)).map((p) => ({ spec: p.spec, title: p.title, source: p.source }))
      sendJson(
        res,
        200,
        {
          presets,
          others,
          sourceAgents,
          hiddenPresets,
          sourceErrors: offered.errors,
          packs,
          presetSettings: { specs: presetSettings.specs, includeBuiltIn: presetSettings.includeBuiltIn, builtIn: presetSettings.builtIn, hidden: presetSettings.hidden },
          canManage: deps.secretsProtected,
        },
        { noStore: true },
      )
      return true
    }

    // Hire an agent's add box: a preset or a ready-made agent, by spec.
    if (pathname === '/packs/add' && req.method === 'POST') {
      if (!requireSecretsProtected(res, deps.secretsProtected, 'Adding presets and agents installs code on this server, so it needs LOOPENGINE_ADMIN_AUTH set first.')) return true
      try {
        const spec = (await deps.readJsonBody(req)).spec
        if (typeof spec !== 'string' || !spec.trim()) throw new PresetSettingsError('Name the preset or agent to add')
        sendJson(res, 200, await addPresetOrAgent(spec.trim(), deps.fetchAddDir ? { fetchDir: deps.fetchAddDir } : {}))
      } catch (err) {
        sendError(res, err instanceof PresetSettingsError || err instanceof WorkspaceAbilityError ? 400 : 502, err)
      }
      return true
    }

    if (pathname === '/packs/launch' && req.method === 'POST') {
      const launched = await handlePackLaunchPost(req, res)
      if (launched) deps.exitIfCodeChanged(res)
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

    // Adds the connected apps a pack's features use that its agent lacks
    // (the Role's Add), saying which still need connecting.
    const packAppsMatch = req.method === 'POST' && pathname.match(/^\/agents\/([^/]+)\/abilities\/([^/]+)\/pack\/apps$/)
    if (packAppsMatch) {
      const agentName = decodeURIComponent(packAppsMatch[1])
      if (!requireSecretsProtected(res, deps.secretsProtected, "Changing an agent's apps needs LOOPENGINE_ADMIN_AUTH set first.")) return true
      if (!requireAgent(res, deps.getEntry, agentName)) return true
      const record = listInstalledAbilities(agentName).find((a) => a.name === decodeURIComponent(packAppsMatch[2]))
      if (!record?.pack) {
        sendJson(res, 404, { error: `No ready-made agent ${decodeURIComponent(packAppsMatch[2])} on ${agentName}` })
        return true
      }
      const apps = await addPackApps(agentName, installedPackNeeds(agentName, record), workspaceConnectedApps(deps.listAgents?.() ?? [agentName]))
      sendJson(res, 200, { apps })
      return true
    }

    const abilityToolsMatch = pathname.match(/^\/agents\/([^/]+)\/abilities\/([^/]+)\/tools$/)
    if (abilityToolsMatch && req.method === 'GET') {
      await handleAbilityToolsGet(res, decodeURIComponent(abilityToolsMatch[1]), decodeURIComponent(abilityToolsMatch[2]))
      return true
    }
    if (abilityToolsMatch && req.method === 'PUT') {
      const codeChanged = await handleAbilityToolsPut(req, res, decodeURIComponent(abilityToolsMatch[1]), decodeURIComponent(abilityToolsMatch[2]))
      if (codeChanged) deps.exitIfCodeChanged(res)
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
