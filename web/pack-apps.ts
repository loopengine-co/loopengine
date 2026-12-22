// The workspace apps a ready-made agent's features use (a feature's
// `apps` in its manifest, e.g. Stripe disputes: com.stripe/mcp). Hiring
// it, or turning such a feature on, adds each app the workspace has
// connected to the agent, every tool with its usual permission (reads
// Allow, the rest Ask me), as the agent's Apps tab would. An app not
// connected yet (or whose sign-in or key is gone) isn't added: it's
// returned to suggest connecting first, and the agent's Role keeps
// saying so until it's added.
import { installAbility, listInstalledAbilities } from '#bin/ability-manager.js'
import type { AbilityPackDetails } from '#core/abilities/ability-details.js'
import { mcpAbilityNames } from '#core/mcp/mcp-ability-generator.js'
import { APP_CATALOG, appTools, connectedApps, type ConnectedApp } from '#core/mcp/mcp-apps.js'
import { listWorkspaceAbilities } from '#core/abilities/workspace-abilities.js'

export interface PackAppStatus {
  /** Its MCP Registry name. */
  id: string
  title: string
  /** The features that use it, by title. */
  features: string[]
  /** added: just added to the agent; on-agent: it already has it;
   * missing: connected, not on the agent yet; connect: not connected in
   * this workspace; reconnect: connected, but its sign-in or key is
   * gone; failed: adding it didn't work. */
  state: 'added' | 'on-agent' | 'missing' | 'connect' | 'reconnect' | 'failed'
  /** The workspace ability it is, once connected. */
  ability?: string
  error?: string
}

/** The apps the enabled features use: app id -> feature titles. */
export function appsForFeatures(pack: Pick<AbilityPackDetails, 'features'> | undefined, enabled: string[]): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const f of pack?.features ?? []) {
    if (!enabled.includes(f.id)) continue
    for (const app of f.apps ?? []) out.set(app, [...(out.get(app) ?? []), f.title])
  }
  return out
}

export function appTitle(id: string): string {
  return APP_CATALOG.find((e) => e.id === id)?.title ?? id.replace(/^.*\./, '').replace(/\/.*$/, '')
}

/** This workspace's connected apps, each with the agents that have it. */
export function workspaceConnectedApps(agents: string[], envValue: (name: string) => string | undefined = (n) => process.env[n]): ConnectedApp[] {
  const agentAbilities: Record<string, string[]> = {}
  for (const name of agents) {
    try {
      agentAbilities[name] = listInstalledAbilities(name).map((a) => a.name)
    } catch {}
  }
  return connectedApps(listWorkspaceAbilities(), agentAbilities, envValue)
}

function connectedAs(id: string, connected: ConnectedApp[]): ConnectedApp | undefined {
  const entry = APP_CATALOG.find((e) => e.id === id)
  return connected.find((c) => c.id === id || (entry && (c.url === entry.url || c.ability === mcpAbilityNames(entry).name)))
}

/** Where each app stands for this agent, without changing anything. */
export function packAppsStatus(agent: string, needed: Map<string, string[]>, connected: ConnectedApp[]): PackAppStatus[] {
  return [...needed].map(([id, features]) => {
    const app = connectedAs(id, connected)
    const base = { id, title: app?.title ?? appTitle(id), features, ...(app ? { ability: app.ability } : {}) }
    if (!app) return { ...base, state: 'connect' as const }
    if (app.agents.includes(agent)) return { ...base, state: 'on-agent' as const }
    if (!app.keySet) return { ...base, state: 'reconnect' as const }
    return { ...base, state: 'missing' as const }
  })
}

/** Adds each connected app the agent doesn't have yet; says which need
 * connecting first. */
export async function addPackApps(
  agent: string,
  needed: Map<string, string[]>,
  connected: ConnectedApp[],
  options: { envValue?: (name: string) => string | undefined; install?: typeof installAbility; tools?: typeof appTools } = {},
): Promise<PackAppStatus[]> {
  const envValue = options.envValue ?? ((n: string) => process.env[n])
  const install = options.install ?? installAbility
  const listTools = options.tools ?? appTools
  const out: PackAppStatus[] = []
  for (const status of packAppsStatus(agent, needed, connected)) {
    if (status.state !== 'missing') {
      out.push(status)
      continue
    }
    const app = connectedAs(status.id, connected)!
    try {
      const tools = await listTools(app.spec, envValue, {})
      if (!tools.length) throw new Error(`${app.title} offers no tools just now`)
      await install(agent, app.spec, {
        mcpTools: tools.map((t) => t.remote),
        mcpDecisions: Object.fromEntries(tools.map((t) => [t.remote, t.decision])),
      })
      out.push({ ...status, state: 'added' })
    } catch (err) {
      out.push({ ...status, state: 'failed', error: err instanceof Error ? err.message : String(err) })
    }
  }
  return out
}
