// Per-agent MCP app attachment, tool selection, and removal.
// Persists attached MCP app metadata into agents/<name>/.loopengine-apps.json
// (read at runtime by core/mcp/mcp-runtime.ts) and keeps each tool's
// actauth.yml permission rule in sync.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse as parseYaml, parseDocument } from 'yaml'
import type { Decision } from 'actauth'
import { agentDir, type EnvScope } from '../agent-env.js'
import { clearMcpSchemaCache, McpManifestError, resolveMcpManifest, type InstalledMcpRecord, type McpServerManifest } from './mcp-runtime.js'
import { appRuleName } from './mcp-app-generator.js'
import { appManifestPath, appRecordsPath, writeAppRecords } from './app-files.js'

export class McpAppManifestError extends Error {}
export class McpAppNotInstalledError extends Error {}
export class McpAppCollisionError extends Error {}

export interface McpEnvDecl {
  name: string
  description?: string
  secret?: boolean
  scope?: EnvScope
  perAgent?: boolean
  options?: string[]
  multiline?: boolean
}

export interface InstalledMcpAppRecord {
  version: string
  spec?: string
  tools: string[]
  skills: string[]
  hooks?: string[]
  actauthRules: string[]
  env: McpEnvDecl[]
  contentHashes: Record<string, string>
  mcp?: InstalledMcpRecord
}

export interface McpToolChoice {
  remote: string
  /** The permission to set. Left out, the tool keeps whatever rules it has. */
  decision?: Decision
  /** With no `decision`: the permission for a tool that has no rule yet. */
  ifNoRule?: Decision
}

interface RawAppManifest {
  name: string
  version: string
  mcp: McpServerManifest
  actauth?: string
  env: McpEnvDecl[]
  /** Set on an app made from a connected server (mcp-app-generator). */
  generatedFrom?: unknown
}

interface RawActauthRule {
  name: string
  scope: string
  tool: string
  decision: Decision
  when?: unknown
}

type ProvenanceFile = Record<string, InstalledMcpAppRecord>

function provenancePath(agentName: string): string {
  return appRecordsPath(agentDir(agentName))
}

function readProvenance(agentName: string): ProvenanceFile {
  const file = provenancePath(agentName)
  if (!existsSync(file)) return {}
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as ProvenanceFile) : {}
  } catch {
    return {}
  }
}

function writeProvenance(agentName: string, data: ProvenanceFile): void {
  const dir = agentDir(agentName)
  mkdirSync(dir, { recursive: true })
  writeAppRecords(dir, data)
}

function readActauthRules(agentName: string): RawActauthRule[] {
  const file = join(agentDir(agentName), 'actauth.yml')
  if (!existsSync(file)) return []
  try {
    const parsed = parseYaml(readFileSync(file, 'utf8')) as { rules?: RawActauthRule[] } | null
    return Array.isArray(parsed?.rules) ? parsed.rules : []
  } catch {
    return []
  }
}

function addActauthRuleDirect(agentName: string, rule: RawActauthRule): void {
  const dir = agentDir(agentName)
  const file = join(dir, 'actauth.yml')
  const doc = existsSync(file)
    ? parseDocument(readFileSync(file, 'utf8'))
    : parseDocument('default_decision: deny\nrules: []\n')
  if (doc.get('rules') == null) doc.set('rules', [])
  const rules = doc.get('rules') as unknown as { add: (item: unknown) => void }
  rules.add(doc.createNode(rule))
  mkdirSync(dir, { recursive: true })
  writeFileSync(file, doc.toString())
}

function updateActauthRuleDecision(agentName: string, ruleName: string, decision: Decision): void {
  const file = join(agentDir(agentName), 'actauth.yml')
  if (!existsSync(file)) return
  const doc = parseDocument(readFileSync(file, 'utf8'))
  const rules = doc.get('rules') as unknown as { items?: Array<{ get: (k: string) => unknown; set: (k: string, v: unknown) => void }> } | undefined
  if (!rules?.items) return
  for (const item of rules.items) {
    if (item.get('name') === ruleName) {
      item.set('decision', decision)
      writeFileSync(file, doc.toString())
      return
    }
  }
}

function removeActauthRuleDirect(agentName: string, ruleName: string): void {
  const file = join(agentDir(agentName), 'actauth.yml')
  if (!existsSync(file)) return
  const doc = parseDocument(readFileSync(file, 'utf8'))
  const rules = doc.get('rules') as unknown as { items?: Array<{ get: (k: string) => unknown }> } | undefined
  if (!rules?.items) return
  const idx = rules.items.findIndex((item) => item.get('name') === ruleName)
  if (idx === -1) return
  rules.items.splice(idx, 1)
  writeFileSync(file, doc.toString())
}

function readAppManifest(appDir: string): RawAppManifest {
  const pkgPath = join(appDir, 'package.json')
  const manifestPath = appManifestPath(appDir)
  if (!existsSync(manifestPath)) throw new McpAppManifestError(`No MCP app manifest in ${appDir}`)
  const pkg = existsSync(pkgPath) ? (JSON.parse(readFileSync(pkgPath, 'utf8')) as { name?: string; version?: string }) : {}
  const raw = JSON.parse(readFileSync(manifestPath, 'utf8')) as { mcp?: McpServerManifest; actauth?: string; env?: McpEnvDecl[]; generatedFrom?: unknown }
  if (!pkg.name) throw new McpAppManifestError(`Missing package name in ${appDir}`)
  if (!raw.mcp) throw new McpAppManifestError(`App '${pkg.name}' has no mcp server block`)
  return {
    name: pkg.name,
    version: pkg.version ?? '0.0.0',
    mcp: raw.mcp,
    ...(raw.actauth ? { actauth: raw.actauth } : {}),
    env: Array.isArray(raw.env) ? raw.env : [],
    ...(raw.generatedFrom !== undefined ? { generatedFrom: raw.generatedFrom } : {}),
  }
}

/** A rule name that's taken on the agent, under the app's own name. */
function namespacedRuleName(appName: string, ruleName: string): string {
  const prefix = appName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  return `${prefix}__${ruleName}`
}

function resolveMcpOrThrow(manifest: RawAppManifest): InstalledMcpRecord {
  try {
    return resolveMcpManifest(manifest.name, manifest.mcp)
  } catch (err) {
    if (err instanceof McpManifestError) throw new McpAppManifestError(err.message)
    throw err
  }
}

function readDefaultAppRules(appDir: string, manifest: RawAppManifest): RawActauthRule[] {
  const file = join(appDir, manifest.actauth ?? 'actauth/rules.yml')
  if (!existsSync(file)) return []
  try {
    const parsed = parseYaml(readFileSync(file, 'utf8'))
    return Array.isArray(parsed) ? (parsed as RawActauthRule[]) : []
  } catch {
    return []
  }
}

/** Lists every MCP app attached to `agentName`. */
export function listAgentMcpApps(agentName: string): Array<InstalledMcpAppRecord & { name: string }> {
  return Object.entries(readProvenance(agentName))
    .filter(([, record]) => Boolean(record.mcp))
    .map(([name, record]) => ({ name, ...record }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** Attaches an MCP app (`file:<dir>` or `<dir>`) to `agentName`: its
 * chosen tools go into `.loopengine-apps.json` and the app's own rules
 * for them into `actauth.yml`. With no choice, an app made from a connected
 * server brings only the tools its rules allow (the read-only ones); any
 * other app brings every tool it lists. `mcpDecisions` (by remote name)
 * overrides a tool's rule, or adds one. */
export async function installAgentMcpApp(
  agentName: string,
  specOrDir: string,
  options: { mcpTools?: string[]; mcpDecisions?: Record<string, Decision> } = {},
): Promise<{ name: string; version: string; tools: string[]; actauthRules: string[]; installed: string[] }> {
  const appDir = specOrDir.replace(/^file:/, '')
  const manifest = readAppManifest(appDir)
  const provenance = readProvenance(agentName)
  if (provenance[manifest.name]) {
    throw new McpAppCollisionError(`App '${manifest.name}' is already attached to '${agentName}'.`)
  }
  const all = resolveMcpOrThrow(manifest)
  let rules = readDefaultAppRules(appDir, manifest)
  let selectedTools = all.tools
  const chosen = options.mcpTools ?? (manifest.generatedFrom !== undefined
    ? all.tools.filter((t) => rules.some((r) => r.tool === t.name && r.decision === 'allow')).map((t) => t.remote)
    : undefined)
  if (chosen) {
    const unknown = chosen.filter((r) => !all.tools.some((t) => t.remote === r))
    if (unknown.length) throw new McpAppManifestError(`${manifest.name} has no tool named ${unknown.join(', ')}.`)
    selectedTools = all.tools.filter((t) => chosen.includes(t.remote))
    if (!selectedTools.length) throw new McpAppManifestError(`Choose at least one of ${manifest.name}'s tools.`)
  }
  const selectedNames = new Set(selectedTools.map((t) => t.name))
  rules = rules.filter((r) => selectedNames.has(r.tool)).map((r) => ({ ...r }))
  for (const [remote, decision] of Object.entries(options.mcpDecisions ?? {})) {
    const tool = selectedTools.find((t) => t.remote === remote || t.name === remote)
    if (!tool) continue
    const rule = rules.find((r) => r.tool === tool.name)
    if (rule) rule.decision = decision
    else rules.push({ name: appRuleName(manifest.name, tool.name), scope: '*/*', tool: tool.name, decision })
  }

  // A tool name another attached app, or one of the agent's own tool
  // files, already uses: refused before anything is written.
  const takenTools = new Set(Object.values(provenance).flatMap((rec) => rec.mcp?.tools.map((t) => t.name) ?? []))
  for (const t of selectedTools) {
    if (takenTools.has(t.name) || existsSync(join(agentDir(agentName), 'tools', `${t.name}.ts`))) {
      throw new McpAppCollisionError(`Agent '${agentName}' already has a tool named '${t.name}'.`)
    }
  }

  // Each rule under its own name if it's free, else under the app's name.
  const takenRuleNames = new Set(readActauthRules(agentName).map((r) => r.name))
  const named = rules.map((rule) => {
    const name = takenRuleNames.has(rule.name) ? namespacedRuleName(manifest.name, rule.name) : rule.name
    if (takenRuleNames.has(name)) throw new McpAppCollisionError(`An actauth rule named '${name}' already exists for '${agentName}'.`)
    takenRuleNames.add(name)
    return { ...rule, name }
  })
  for (const rule of named) addActauthRuleDirect(agentName, { name: rule.name, scope: rule.scope ?? '*/*', tool: rule.tool, decision: rule.decision, ...(rule.when !== undefined ? { when: rule.when } : {}) })
  const addedRuleNames = named.map((r) => r.name)

  provenance[manifest.name] = {
    version: manifest.version,
    spec: specOrDir.startsWith('file:') ? specOrDir : `file:${appDir}`,
    tools: [],
    skills: [],
    actauthRules: addedRuleNames,
    env: manifest.env,
    contentHashes: {},
    mcp: { server: all.server, tools: selectedTools },
  }
  writeProvenance(agentName, provenance)
  clearMcpSchemaCache(agentDir(agentName), manifest.name)
  const tools = selectedTools.map((t) => t.name)
  return {
    name: manifest.name,
    version: manifest.version,
    tools,
    actauthRules: addedRuleNames,
    installed: [...tools.map((t) => `mcp:${t}`), ...addedRuleNames.map((r) => `actauth:${r}`)],
  }
}

/** Updates which tools of an already-attached MCP app `agentName` uses, and
 * sets each chosen tool's permission in `actauth.yml`. To add or remove tools
 * without touching the others' permissions, leave out their `decision`: a tool
 * can have several rules (a conditional deny, then an allow), which one
 * decision can't stand for. */
export function configureAgentMcpTools(
  agentName: string,
  appName: string,
  appDir: string,
  choice: McpToolChoice[],
): { added: string[]; removed: string[]; changed: string[] } {
  const provenance = readProvenance(agentName)
  const record = provenance[appName]
  if (!record?.mcp) throw new McpAppNotInstalledError(`App '${appName}' isn't attached to '${agentName}'.`)
  const manifest = readAppManifest(appDir)
  const all = resolveMcpOrThrow(manifest)
  const unknown = choice.filter((c) => !all.tools.some((t) => t.remote === c.remote)).map((c) => c.remote)
  if (unknown.length) throw new McpAppManifestError(`${appName} has no tool named ${unknown.join(', ')}.`)
  const tools = all.tools.filter((t) => choice.some((c) => c.remote === t.remote))
  if (!tools.length) throw new McpAppManifestError(`Choose at least one of ${appName}'s tools, or remove it from the agent instead.`)

  const before = new Set(record.mcp.tools.map((t) => t.name))
  const after = new Set(tools.map((t) => t.name))
  const added = [...after].filter((t) => !before.has(t))
  const removed = [...before].filter((t) => !after.has(t))
  const changed: string[] = []
  const ruleNames = [...(record.actauthRules ?? [])]

  for (const name of [...ruleNames]) {
    const rule = readActauthRules(agentName).find((r) => r.name === name)
    if (rule && removed.includes(rule.tool)) {
      removeActauthRuleDirect(agentName, name)
      const idx = ruleNames.indexOf(name)
      if (idx !== -1) ruleNames.splice(idx, 1)
    }
  }
  for (const tool of tools) {
    const picked = choice.find((c) => c.remote === tool.remote)!
    const decision = picked.decision ?? picked.ifNoRule
    if (!decision) continue
    const current = readActauthRules(agentName)
    const rule = current.find((r) => r.tool === tool.name)
    if (rule) {
      if (picked.decision && rule.decision !== decision) {
        updateActauthRuleDecision(agentName, rule.name, decision)
        changed.push(tool.name)
      }
      continue
    }
    const taken = new Set(current.map((r) => r.name))
    let name = appRuleName(appName, tool.name)
    for (let i = 2; taken.has(name); i++) name = `${appRuleName(appName, tool.name)}-${i}`
    addActauthRuleDirect(agentName, { name, scope: '*/*', tool: tool.name, decision })
    ruleNames.push(name)
  }

  provenance[appName] = { ...record, mcp: { server: all.server, tools }, version: manifest.version, actauthRules: ruleNames }
  writeProvenance(agentName, provenance)
  clearMcpSchemaCache(agentDir(agentName), appName)
  return { added, removed, changed }
}

/** Detaches an MCP app from `agentName`, removing its seeded `actauth.yml`
 * rules and clearing its cached schemas. */
export function removeAgentMcpApp(agentName: string, appName: string): { removedRules: string[]; removed: string[] } {
  const provenance = readProvenance(agentName)
  const record = provenance[appName]
  if (!record) throw new McpAppNotInstalledError(`App '${appName}' isn't attached to '${agentName}'.`)
  const removedRules: string[] = []
  for (const name of record.actauthRules ?? []) {
    removeActauthRuleDirect(agentName, name)
    removedRules.push(name)
  }
  delete provenance[appName]
  writeProvenance(agentName, provenance)
  clearMcpSchemaCache(agentDir(agentName), appName)
  return { removedRules, removed: [...(record.mcp?.tools.map((t) => `mcp:${t.name}`) ?? []), ...removedRules.map((r) => `actauth:${r}`)] }
}
