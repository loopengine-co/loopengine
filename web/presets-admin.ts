// Hire an agent's presets (GET /packs): each preset the workspace offers
// (core/presets.ts), with its ready-made agents described from their own
// manifests (role, summary, sandbox). A preset from npm or a private
// source is fetched like an install would be (a private source's token
// included) and kept for ten minutes; a local folder is read each time.
// One that can't be read is listed with its error, not left out.
import { dirname, join } from 'node:path'
import { existsSync, rmSync } from 'node:fs'
import { fetchAbilityDirAsync } from '../bin/ability-manager.js'
import { BUILT_IN_PRESETS, NO_PRESETS, OFFICIAL_PRESETS, PRESETS_ENV, configuredPresetSpecs, presetSpecs, readPresetManifest, type PresetManifest } from '../core/presets.js'
import { abilityDetails } from './ability-details-admin.js'
import { sandboxAtHire } from '../core/abilities/ability-details.js'
import { setEnvVar, unsetEnvVar } from './env-admin.js'
import { describeSource, listSourceAbilities, listSourcePresets, readAbilitySources, type AbilitySource, type SourceAbility, type SourcePreset } from '../core/abilities/ability-sources.js'
import { addWorkspaceAbility } from '../core/abilities/workspace-abilities.js'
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
  /** Hiring it starts in its sandbox, or can: its card says which. */
  sandboxAtHire?: 'starts' | 'can'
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
            const d = await abilityDetails(agentSpec, { fetchDir })
            return {
              spec: agentSpec,
              name: d.name,
              version: d.version,
              role: d.pack?.role || d.pack?.defaultAgent?.displayName || titleOf(d.name),
              ...(d.pack?.summary ? { summary: d.pack.summary } : {}),
              description: d.description,
              sandbox: sandboxAtHire(d.pack) === 'starts',
              ...(sandboxAtHire(d.pack) ? { sandboxAtHire: sandboxAtHire(d.pack) } : {}),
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
  /** Private sources' presets the workspace hid from Hire an agent. */
  hidden: string[]
}

/** Where a preset can come from in Settings: npm (@scope/name or a name,
 * with a version or tag) or GitHub (github:owner/repo, a ref after #). A
 * folder can't: this server may run in the cloud. */
const PRESET_SPEC = /^(?:github:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:#[A-Za-z0-9_./-]+)?|(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*(?:@[A-Za-z0-9._^~<>=-]+)?)$/
const MAX_PRESETS = 10

function builtInTitles(): string[] {
  return OFFICIAL_PRESETS.map((p) => p.title)
}

export function describePresetSettings(): PresetSettingsView {
  const configured = configuredPresetSpecs()
  return {
    specs: (configured ?? []).filter((s) => s !== BUILT_IN_PRESETS && s !== NO_PRESETS && !s.startsWith('-')),
    includeBuiltIn: !configured || configured.includes(BUILT_IN_PRESETS),
    builtIn: builtInTitles(),
    hidden: (configured ?? []).filter((s) => s.startsWith('-')).map((s) => s.slice(1)),
  }
}

/** A hidden source preset can also be a folder source's (file:/path). */
const HIDDEN_SPEC = /^file:\/[^\s,]+$/

/** Saves the workspace's presets (into LOOPENGINE_PRESETS, applied at
 * once): the ones it added, whether LoopEngine's are offered, and the
 * private sources' ones it hid. Throws PresetSettingsError for a spec it
 * can't use. */
export async function savePresetSettings(body: Record<string, unknown>): Promise<PresetSettingsView> {
  const list = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).map((s) => String(s).trim()).filter(Boolean))]
  const specs = list(body.specs).filter((s) => s !== BUILT_IN_PRESETS)
  for (const spec of specs) {
    if (spec.startsWith('file:')) throw new PresetSettingsError("A preset here comes from npm or GitHub, not a folder on the server.")
    if (!PRESET_SPEC.test(spec)) throw new PresetSettingsError(`"${spec}" isn't a preset's package or repo. Use github:owner/repo, or a package name like @your-company/preset.`)
  }
  if (specs.length > MAX_PRESETS) throw new PresetSettingsError(`Up to ${MAX_PRESETS} presets.`)
  const hidden = list(body.hidden ?? describePresetSettings().hidden)
  for (const spec of hidden) {
    if (!PRESET_SPEC.test(spec) && !HIDDEN_SPEC.test(spec)) throw new PresetSettingsError(`"${spec}" isn't a preset to hide.`)
  }
  const includeBuiltIn = body.includeBuiltIn !== false
  const value = [...(includeBuiltIn ? [BUILT_IN_PRESETS] : []), ...specs, ...hidden.map((h) => `-${h}`)]
  if (includeBuiltIn && value.length === 1) await unsetEnvVar(PRESETS_ENV)
  else await setEnvVar(PRESETS_ENV, (value.length ? value : [NO_PRESETS]).join(','))
  // Read each preset afresh next time, so a change to one shows at once.
  fetched.clear()
  return describePresetSettings()
}

/** What the workspace's private sources offer Hire an agent without being
 * asked: their presets and their ready-made agents, each with the source
 * it came from; a source that can't be read is reported, not dropped. */
export async function sourceOfferings(options: { fetch?: typeof fetch } = {}): Promise<{
  presets: Array<SourcePreset & { source: string }>
  agents: Array<SourceAbility & { source: string }>
  errors: Array<{ source: string; error: string }>
}> {
  let sources: AbilitySource[]
  try {
    sources = readAbilitySources()
  } catch (err) {
    return { presets: [], agents: [], errors: [{ source: 'ability-sources.yml', error: err instanceof Error ? err.message : String(err) }] }
  }
  const out = { presets: [] as Array<SourcePreset & { source: string }>, agents: [] as Array<SourceAbility & { source: string }>, errors: [] as Array<{ source: string; error: string }> }
  await Promise.all(
    sources.map(async (source) => {
      const label = describeSource(source)
      try {
        const [presets, abilities] = await Promise.all([listSourcePresets(source, options), listSourceAbilities(source, options)])
        out.presets.push(...presets.map((p) => ({ ...p, source: label })))
        out.agents.push(...abilities.filter((a) => a.agent).map((a) => ({ ...a, source: label })))
      } catch (err) {
        out.errors.push({ source: label, error: err instanceof Error ? err.message : String(err) })
      }
    }),
  )
  return out
}

/** Adds what a spec names from Hire an agent: a preset (it has
 * loopengine.preset.json) to the workspace's presets, or a ready-made
 * agent to the workspace. Fetched once. A folder on the server is only
 * ever an agent, as before. */
export async function addPresetOrAgent(spec: string, options: { fetchDir?: (spec: string) => Promise<string> } = {}): Promise<{ kind: 'preset' | 'agent'; title: string }> {
  const fetchDir = options.fetchDir ?? fetchAbilityDirAsync
  if (spec.startsWith('file:')) {
    const added = await installWorkspaceAbility(spec, { fetchDir })
    return { kind: 'agent', title: added.name }
  }
  const dir = await fetchDir(spec)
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
    rmSync(dirname(dir), { recursive: true, force: true })
  }
}
