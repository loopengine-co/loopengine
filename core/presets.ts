// A preset: a named set of ready-made agents ("LoopEngine for Shopify",
// "LoopEngine for Everymarket"), as a package with loopengine.preset.json:
//
//   { "title": "LoopEngine for Shopify",
//     "tagline": "Ready-made agents for a Shopify store…",
//     "agents": [{ "spec": "@loopengine-co/agent-shopify-support" }] }
//
// Each agent is an installable package (a Pack, with its pack.role for
// its card). A preset is published like one, publicly or in a private
// registry or GitHub org, so a company keeps its own private. A workspace
// offers the presets LOOPENGINE_PRESETS names (comma or space separated
// specs, set from Agents → Hire an agent); "builtin" among them stands for
// the ones LoopEngine ships (examples/preset-*), and with none set it
// offers just those.
// A relative file: agent is resolved against its preset's own folder.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PRESETS_ENV = 'LOOPENGINE_PRESETS'

export interface PresetManifest {
  title: string
  tagline?: string
  agents: Array<{ spec: string }>
}

export class PresetError extends Error {}

/** The preset in `dir` (its loopengine.preset.json), its relative file:
 * agents made absolute. Throws PresetError for one that isn't a preset. */
export function readPresetManifest(dir: string): PresetManifest {
  const path = join(dir, 'loopengine.preset.json')
  if (!existsSync(path)) throw new PresetError(`${dir} has no loopengine.preset.json, so it isn't a LoopEngine preset`)
  let raw: { title?: unknown; tagline?: unknown; agents?: unknown }
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'))
  } catch (err) {
    throw new PresetError(`${path} isn't valid JSON: ${err instanceof Error ? err.message : String(err)}`)
  }
  if (typeof raw.title !== 'string' || !raw.title.trim()) throw new PresetError(`${path} needs a "title"`)
  if (!Array.isArray(raw.agents) || !raw.agents.length) throw new PresetError(`${path} needs "agents": a list of { "spec" }`)
  const agents = raw.agents.map((a, i) => {
    const spec = typeof a === 'string' ? a : (a as { spec?: unknown } | null)?.spec
    if (typeof spec !== 'string' || !spec.trim()) throw new PresetError(`${path}: agents[${i}] needs a "spec"`)
    const s = spec.trim()
    return { spec: s.startsWith('file:') && !s.startsWith('file:/') ? `file:${resolve(dir, s.slice('file:'.length))}` : s }
  })
  return { title: raw.title.trim(), ...(typeof raw.tagline === 'string' && raw.tagline.trim() ? { tagline: raw.tagline.trim() } : {}), agents }
}

/** In LOOPENGINE_PRESETS, the presets LoopEngine ships. */
export const BUILT_IN_PRESETS = 'builtin'

/** The presets LOOPENGINE_PRESETS names; undefined when it isn't set. */
export function configuredPresetSpecs(env: NodeJS.ProcessEnv = process.env): string[] | undefined {
  const raw = env[PRESETS_ENV]?.trim()
  return raw ? raw.split(/[\s,]+/).filter(Boolean) : undefined
}

/** The presets LoopEngine ships (examples/preset-*): next to core/ in the
 * source, two up from dist/core/ in the package. */
export function builtInPresetDirs(): string[] {
  const here = dirname(fileURLToPath(import.meta.url))
  for (const root of [join(here, '..', 'examples'), join(here, '..', '..', 'examples')]) {
    if (!existsSync(root)) continue
    const dirs = readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name.startsWith('preset-') && existsSync(join(root, d.name, 'loopengine.preset.json')))
      .map((d) => join(root, d.name))
      .sort()
    if (dirs.length) return dirs
  }
  return []
}

/** The presets a workspace offers, as specs: LOOPENGINE_PRESETS with
 * "builtin" expanded, or LoopEngine's own when it isn't set. */
export function presetSpecs(env: NodeJS.ProcessEnv = process.env): string[] {
  const builtIns = () => builtInPresetDirs().map((d) => `file:${d}`)
  const configured = configuredPresetSpecs(env)
  if (!configured) return builtIns()
  return [...new Set(configured.flatMap((s) => (s === BUILT_IN_PRESETS ? builtIns() : [s])))]
}

/** The folder of a package LoopEngine publishes on npm and also ships in
 * examples/ (its presets and their agents), by the spec's package name:
 * read to describe it without fetching, and installed from when npm can't
 * be reached. Only LoopEngine's own scope; undefined for anything else. */
export function bundledPackageDir(spec: string): string | undefined {
  const name = spec.match(/^(@loopengine-co\/[a-z0-9][a-z0-9._~-]*)(?:@.*)?$/)?.[1]
  if (!name) return undefined
  const here = dirname(fileURLToPath(import.meta.url))
  for (const root of [join(here, '..', 'examples'), join(here, '..', '..', 'examples')]) {
    if (!existsSync(root)) continue
    for (const d of readdirSync(root, { withFileTypes: true })) {
      if (!d.isDirectory()) continue
      try {
        if ((JSON.parse(readFileSync(join(root, d.name, 'package.json'), 'utf8')) as { name?: string }).name === name) return join(root, d.name)
      } catch {}
    }
  }
  return undefined
}
