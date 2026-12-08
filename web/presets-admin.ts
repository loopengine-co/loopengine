// Hire an agent's presets (GET /packs): each preset the workspace offers
// (core/presets.ts), with its ready-made agents described from their own
// manifests (role, summary, sandbox). A preset from npm or a private
// source is fetched like an install would be (a private source's token
// included) and kept for ten minutes; a local folder is read each time.
// One that can't be read is listed with its error, not left out.
import { dirname, join } from 'node:path'
import { existsSync, rmSync } from 'node:fs'
import { fetchAbilityDirAsync } from '../bin/ability-manager.js'
import { BUILT_IN_PRESETS, PRESETS_ENV, builtInPresetDirs, bundledPackageDir, configuredPresetSpecs, presetSpecs, readPresetManifest, type PresetManifest } from '../core/presets.js'
import { abilityDetails } from './ability-details-admin.js'
import { setEnvVar, unsetEnvVar } from './env-admin.js'
import { addWorkspaceAbility } from '../core/workspace-abilities.js'
import { installWorkspaceAbility } from './workspace-abilities-admin.js'

export interface PresetAgentView {
  spec: string
  name: string
  version: string
  /** Its card's title: pack.role, else the agent it makes, else its name. */
  role: string
  summary?: string
  description: string
  sandbox: boolean
  error?: string
}

export interface PresetView {
  spec: string
  title: string
  tagline?: string
  agents: PresetAgentView[]
  error?: string
}

const TTL_MS = 10 * 60 * 1000
const fetched = new Map<string, { at: number; manifest: PresetManifest }>()

async function presetManifest(spec: string, fetchDir: (spec: string) => Promise<string>): Promise<PresetManifest> {
  if (spec.startsWith('file:')) return readPresetManifest(spec.slice('file:'.length))
  const hit = fetched.get(spec)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.manifest
  const dir = await fetchDir(spec)
  try {
    const manifest = readPresetManifest(dir)
    // A fetched preset's agents can't be folders inside it: it's gone once read.
    const bad = manifest.agents.find((a) => a.spec.startsWith('file:'))
    if (bad) throw new Error(`a published preset's agents must be packages, not folders (${bad.spec})`)
    fetched.set(spec, { at: Date.now(), manifest })
    return manifest
  } finally {
    rmSync(dirname(dir), { recursive: true, force: true })
  }
}

function titleOf(name: string): string {
  return name.replace(/^@[^/]+\//, '').replace(/^(agent|pack|loopengine-ability)-/, '').split('-').map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : w)).join(' ')
}

/** The workspace's presets, each with its agents. */
export async function loadPresets(options: { specs?: string[]; fetchDir?: (spec: string) => Promise<string> } = {}): Promise<PresetView[]> {
  const fetchDir = options.fetchDir ?? fetchAbilityDirAsync
  const specs = options.specs ?? presetSpecs()
  return Promise.all(
    specs.map(async (spec): Promise<PresetView> => {
      let manifest: PresetManifest
      try {
        manifest = await presetManifest(spec, fetchDir)
      } catch (err) {
        return { spec, title: spec, agents: [], error: err instanceof Error ? err.message : String(err) }
      }
      const agents = await Promise.all(
        manifest.agents.map(async ({ spec: agentSpec }): Promise<PresetAgentView> => {
          try {
            // One LoopEngine also ships is described from its copy here, no
            // fetch; hiring still installs it from npm (newest first).
            const bundled = bundledPackageDir(agentSpec)
            const d = await abilityDetails(bundled ? `file:${bundled}` : agentSpec, { fetchDir })
            return {
              spec: agentSpec,
              name: d.name,
              version: d.version,
              role: d.pack?.role || d.pack?.defaultAgent?.displayName || titleOf(d.name),
              ...(d.pack?.summary ? { summary: d.pack.summary } : {}),
              description: d.description,
              sandbox: d.pack?.sandbox === true,
              ...(d.pack ? {} : { error: `${d.name} isn't a ready-made agent (it has no "pack" section)` }),
            }
          } catch (err) {
            return { spec: agentSpec, name: agentSpec, version: '', role: titleOf(agentSpec), description: '', sandbox: false, error: err instanceof Error ? err.message : String(err) }
          }
        }),
      )
      return { spec, title: manifest.title, ...(manifest.tagline ? { tagline: manifest.tagline } : {}), agents }
    }),
  )
}

// ---- The workspace's presets (Hire an agent's preset buttons) ----

export class PresetSettingsError extends Error {}

export interface PresetSettingsView {
  /** The presets the workspace adds, as specs, in order. */
  specs: string[]
  /** Whether LoopEngine's own presets are offered too. */
  includeBuiltIn: boolean
  /** LoopEngine's own presets, by title. */
  builtIn: string[]
}

/** Where a preset can come from in Settings: npm (@scope/name or a name,
 * with a version or tag) or GitHub (github:owner/repo, a ref after #). A
 * folder can't: this server may run in the cloud. */
const PRESET_SPEC = /^(?:github:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:#[A-Za-z0-9_./-]+)?|(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*(?:@[A-Za-z0-9._^~<>=-]+)?)$/
const MAX_PRESETS = 10

function builtInTitles(): string[] {
  return builtInPresetDirs().flatMap((d) => {
    try {
      return [readPresetManifest(d).title]
    } catch {
      return []
    }
  })
}

export function describePresetSettings(): PresetSettingsView {
  const configured = configuredPresetSpecs()
  return {
    specs: (configured ?? []).filter((s) => s !== BUILT_IN_PRESETS),
    includeBuiltIn: !configured || configured.includes(BUILT_IN_PRESETS),
    builtIn: builtInTitles(),
  }
}

/** Saves the workspace's presets from Settings (into LOOPENGINE_PRESETS,
 * applied at once). Throws PresetSettingsError for a spec it can't use. */
export async function savePresetSettings(body: Record<string, unknown>): Promise<PresetSettingsView> {
  const raw = Array.isArray(body.specs) ? body.specs : []
  const specs = [...new Set(raw.map((s) => String(s).trim()).filter(Boolean))]
  for (const spec of specs) {
    if (spec === BUILT_IN_PRESETS) continue
    if (spec.startsWith('file:')) throw new PresetSettingsError("A preset here comes from npm or GitHub, not a folder on the server.")
    if (!PRESET_SPEC.test(spec)) throw new PresetSettingsError(`"${spec}" isn't a preset's package or repo. Use github:owner/repo, or a package name like @your-company/preset.`)
  }
  const added = specs.filter((s) => s !== BUILT_IN_PRESETS)
  if (added.length > MAX_PRESETS) throw new PresetSettingsError(`Up to ${MAX_PRESETS} presets.`)
  const includeBuiltIn = body.includeBuiltIn !== false
  if (!added.length && !includeBuiltIn) throw new PresetSettingsError("Keep LoopEngine's presets or add one of your own: Hire an agent needs at least one.")
  if (!added.length) await unsetEnvVar(PRESETS_ENV)
  else await setEnvVar(PRESETS_ENV, [...(includeBuiltIn ? [BUILT_IN_PRESETS] : []), ...added].join(','))
  // Read each preset afresh next time, so a change to one shows at once.
  fetched.clear()
  return describePresetSettings()
}

/** Adds what a spec names from Hire an agent: a preset (it has
 * loopengine.preset.json) to the workspace's presets, or a ready-made
 * agent to the workspace. Fetched once; one of LoopEngine's own that npm
 * can't give comes from the copy it ships. A folder on the server is only
 * ever an agent, as before. */
export async function addPresetOrAgent(spec: string, options: { fetchDir?: (spec: string) => Promise<string> } = {}): Promise<{ kind: 'preset' | 'agent'; title: string }> {
  const fetchDir = options.fetchDir ?? fetchAbilityDirAsync
  if (spec.startsWith('file:')) {
    const added = await installWorkspaceAbility(spec, { fetchDir })
    return { kind: 'agent', title: added.name }
  }
  let dir: string
  let fetched = true
  try {
    dir = await fetchDir(spec)
  } catch (err) {
    const bundled = bundledPackageDir(spec)
    if (!bundled) throw err
    dir = bundled
    fetched = false
  }
  try {
    if (existsSync(join(dir, 'loopengine.preset.json'))) {
      const manifest = readPresetManifest(dir)
      const current = describePresetSettings()
      if (current.specs.includes(spec)) return { kind: 'preset', title: manifest.title }
      await savePresetSettings({ specs: [...current.specs, spec], includeBuiltIn: current.includeBuiltIn })
      return { kind: 'preset', title: manifest.title }
    }
    const added = addWorkspaceAbility(dir, spec)
    return { kind: 'agent', title: added.name }
  } finally {
    if (fetched) rmSync(dirname(dir), { recursive: true, force: true })
  }
}
