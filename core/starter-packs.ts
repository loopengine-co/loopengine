// Starter Packs: the packs loopengine ships (examples/pack-*), offered on
// Hire an agent before a workspace has any of its own. Hiring from one
// copies it into the workspace first (POST /abilities/workspace with its
// spec), so the agent's pack comes from the workspace like any other.
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readAbilityDetails } from './ability-details.js'

export const STARTER_PACK_DIRS = ['agent-shopify-support']

export interface StarterPack {
  name: string
  version: string
  description: string
  /** What the workspace installs it from: file:<its shipped folder>. */
  spec: string
  sandbox: boolean
  defaultAgent?: { name?: string; displayName?: string }
}

/** The shipped examples/ folder: next to core/ in the source, or two up
 * from dist/core/ in the package. */
function examplesDir(): string | undefined {
  const here = dirname(fileURLToPath(import.meta.url))
  return [join(here, '..', 'examples'), join(here, '..', '..', 'examples')].find((d) => STARTER_PACK_DIRS.some((p) => existsSync(join(d, p, 'loopengine.ability.json'))))
}

export function listStarterPacks(): StarterPack[] {
  const root = examplesDir()
  if (!root) return []
  return STARTER_PACK_DIRS.flatMap((folder) => {
    const dir = join(root, folder)
    try {
      const d = readAbilityDetails(dir)
      if (!d.pack) return []
      const da = d.pack.defaultAgent
      return [{
        name: d.name,
        version: d.version,
        description: d.description,
        spec: `file:${dir}`,
        sandbox: d.pack.sandbox === true,
        ...(da ? { defaultAgent: { ...(da.name ? { name: da.name } : {}), ...(da.displayName ? { displayName: da.displayName } : {}) } } : {}),
      }]
    } catch {
      return []
    }
  })
}
