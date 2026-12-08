// Hire an agent's presets (GET /packs): each preset the workspace offers
// (core/presets.ts), with its ready-made agents described from their own
// manifests (role, summary, sandbox). A preset from npm or a private
// source is fetched like an install would be (a private source's token
// included) and kept for ten minutes; a local folder is read each time.
// One that can't be read is listed with its error, not left out.
import { dirname } from 'node:path'
import { rmSync } from 'node:fs'
import { fetchAbilityDirAsync } from '../bin/ability-manager.js'
import { builtInPresetDirs, configuredPresetSpecs, readPresetManifest, type PresetManifest } from '../core/presets.js'
import { abilityDetails } from './ability-details-admin.js'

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
  const specs = options.specs ?? configuredPresetSpecs() ?? builtInPresetDirs().map((d) => `file:${d}`)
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
