// What an ability can do, read from its files without running any of
// them: its tools (name and description, taken from each tool file's
// ToolDefinition with the TypeScript parser), the permission each tool
// ships with (its actauth rules), and its skills (each SKILL.md's
// frontmatter). Backs the console's ability details.
import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import ts from 'typescript'
import { parse as parseYaml } from 'yaml'
import { resolveMcpManifest } from '../mcp/mcp-abilities.js'

export type Decision = 'allow' | 'ask' | 'deny'
export type AbilityKind = 'app' | 'pack' | 'ability'

export interface AbilityToolDetails {
  name: string
  description: string
  /** The decision the ability ships for it (its actauth rules), if any. */
  decision?: Decision
}

export interface AbilitySkillDetails {
  name: string
  description: string
  /** A workflow (SKILL.md marked `workflow: true`, or legacy `task: true`). */
  workflow?: true
  /** A workflow's title, when it has one. */
  title?: string
}

export interface AbilityPackFeatureDetails {
  id: string
  title: string
  description?: string
  defaultEnabled: boolean
  tools: string[]
  /** Skill folders that aren't workflows. */
  skills: string[]
  /** Skill folders that are workflows (the manifest's `workflows` / legacy `tasks`, or a skill marked as one). */
  workflows: Array<{ dir: string; title: string }>
  hooks: string[]
  actauthRules: string[]
  env: string[]
  /** Workspace apps it uses (their MCP Registry names, e.g.
   * com.stripe/mcp): added to the agent with it, once connected. */
  apps: string[]
  configFields: Array<{
    key: string
    label: string
    type: string
    description?: string
    required?: boolean
    default?: string | number | boolean
    options?: string[]
    min?: number
    max?: number
  }>
}

export interface AbilityPackDefaultAgentDetails {
  name?: string
  displayName?: string
  systemPrompt?: string
}

/** A pack's sandbox setting: the setting that switches it to sandbox data
 * (sample orders, a test store), in sandbox while setting `key` is `value`.
 * In the manifest, `sandbox` is either `true` (always) or this. */
export interface SandboxSetting {
  key: string
  value: string
}

/** Whether a pack's agent is in its sandbox with these settings: by its
 * sandbox setting's value, else (`sandbox: true`) always. */
export function inSandbox(pack: { sandbox?: boolean; sandboxSetting?: SandboxSetting } | undefined, config: Record<string, unknown> = {}): boolean {
  if (!pack) return false
  if (pack.sandboxSetting) return String(config[pack.sandboxSetting.key] ?? '') === pack.sandboxSetting.value
  return pack.sandbox === true
}

/** How a hiring card puts it: hiring "starts" in the sandbox (by default),
 * "can" be switched to it, or neither. */
export function sandboxAtHire(pack: { sandbox?: boolean; sandboxSetting?: SandboxSetting; configFields?: Array<{ key: string; default?: unknown }> } | undefined): 'starts' | 'can' | undefined {
  if (!pack) return undefined
  if (pack.sandboxSetting) {
    const field = pack.configFields?.find((f) => f.key === pack.sandboxSetting!.key)
    return String(field?.default ?? '') === pack.sandboxSetting.value ? 'starts' : 'can'
  }
  return pack.sandbox === true ? 'starts' : undefined
}

export interface AbilityPackDetails {
  /** It has a sandbox (sample or test data): never real money or real messages
   * there. */
  sandbox?: boolean
  /** The setting that switches it to its sandbox, when it has one. */
  sandboxSetting?: SandboxSetting
  /** The agent it makes, as people call it ("Shopify Support Agent"):
   * a ready-made agent's card title on Hire an agent. */
  role?: string
  /** What the agent does, in a line, for its card. */
  summary?: string
  category?: string
  tags: string[]
  defaultAgent?: AbilityPackDefaultAgentDetails
  configFields: AbilityPackFeatureDetails['configFields']
  features: AbilityPackFeatureDetails[]
}

export interface AbilityDetails {
  name: string
  version: string
  description: string
  kind: AbilityKind
  tools: AbilityToolDetails[]
  skills: AbilitySkillDetails[]
  /** Installed hook file names declared by the ability, when any. */
  hooks?: string[]
  /** Present when the ability is a Pack (`manifest.pack` declared). */
  pack?: AbilityPackDetails
  /** Settings it reads (env var names), with a description when given. */
  settings: Array<{ name: string; description?: string }>
}

interface RawPackFeature {
  id?: unknown
  title?: unknown
  description?: unknown
  defaultEnabled?: unknown
  tools?: unknown
  skills?: unknown
  workflows?: unknown
  tasks?: unknown
  hooks?: unknown
  actauthRules?: unknown
  env?: unknown
  apps?: unknown
  configFields?: unknown
}

interface RawPackManifest {
  category?: unknown
  tags?: unknown
  defaultAgent?: unknown
  configFields?: unknown
  features?: unknown
}

interface AbilityManifest {
  tools?: unknown
  hooks?: unknown
  mcp?: unknown
  skills?: unknown
  workflows?: unknown
  tasks?: unknown
  actauth?: unknown
  env?: unknown
  settings?: unknown
  pack?: RawPackManifest
}

/** Throws when `dir` holds no loopengine.ability.json. */
export function readAbilityDetails(dir: string): AbilityDetails {
  const manifestPath = join(dir, 'loopengine.ability.json')
  if (!existsSync(manifestPath)) throw new Error('This package has no loopengine.ability.json, so it isn\'t a loopengine ability')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as AbilityManifest
  let pkg: { name?: string; version?: string; description?: string } = {}
  try {
    pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  } catch {}

  const pack = readPackDetails(manifest.pack)
  const kind: AbilityKind = pack
    ? 'pack'
    : manifest.mcp && typeof manifest.mcp === 'object' && typeof (manifest.mcp as { url?: unknown }).url === 'string' && (manifest.mcp as { url: string }).url
      ? 'app'
      : 'ability'

  const toolFiles = [...new Set([...strings(manifest.tools), ...(pack?.features.flatMap((f) => f.tools) ?? [])])]
  const hookFiles = [...new Set([...strings(manifest.hooks), ...(pack?.features.flatMap((f) => f.hooks) ?? [])])]
  const skillDirs = [...new Set([...strings(manifest.skills), ...strings(manifest.workflows), ...strings(manifest.tasks), ...(pack?.features.flatMap((f) => f.skills) ?? [])])]

  const decisions = readShippedDecisions(dir, manifest.actauth)
  const tools = toolFiles.flatMap((file) => {
    const path = join(dir, file)
    const found = existsSync(path) ? readToolDefinitions(readFileSync(path, 'utf8'), file) : []
    // A file whose definition can't be read statically still shows, by its file name.
    const listed = found.length ? found : [{ name: basename(file).replace(/\.[cm]?[jt]s$/, ''), description: '' }]
    return listed.map((tool) => (decisions[tool.name] ? { ...tool, decision: decisions[tool.name] } : tool))
  })

  // An MCP ability's tools are named from its allowlist; descriptions
  // come from the server, so they're unknown until it's connected.
  if (manifest.mcp !== undefined) {
    try {
      for (const tool of resolveMcpManifest(pkg.name || basename(dir), manifest.mcp).tools) {
        tools.push(decisions[tool.name] ? { name: tool.name, description: '', decision: decisions[tool.name] } : { name: tool.name, description: '' })
      }
    } catch {}
  }

  const skills = skillDirs.map((skillDir) => readSkill(join(dir, skillDir), skillDir))
  // A pack feature lists its workflows apart from its other skills.
  const bySkillDir = new Map(skillDirs.map((skillDir, i) => [skillDir, skills[i]!]))
  for (const feature of pack?.features ?? []) {
    const all = feature.skills
    feature.skills = all.filter((d) => !bySkillDir.get(d)?.workflow)
    feature.workflows = all.filter((d) => bySkillDir.get(d)?.workflow).map((d) => ({ dir: d, title: bySkillDir.get(d)!.title || bySkillDir.get(d)!.name }))
  }
  const hooks = hookFiles.map((file) => basename(file).replace(/\.[cm]?[jt]s$/, ''))
  return {
    name: pkg.name || basename(dir),
    version: pkg.version || '',
    description: pkg.description || '',
    kind,
    tools,
    skills,
    ...(hooks.length ? { hooks } : {}),
    ...(pack ? { pack } : {}),
    settings: readSettings(manifest),
  }
}

function readPackConfigFields(raw: unknown): AbilityPackFeatureDetails['configFields'] {
  if (!Array.isArray(raw)) return []
  const out: AbilityPackFeatureDetails['configFields'] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const f = item as Record<string, unknown>
    if (typeof f.key !== 'string' || !f.key || typeof f.label !== 'string' || typeof f.type !== 'string') continue
    if (f.type === 'secret') continue
    out.push({
      key: f.key,
      label: f.label,
      type: f.type,
      ...(typeof f.description === 'string' ? { description: f.description } : {}),
      ...(typeof f.required === 'boolean' ? { required: f.required } : {}),
      ...(typeof f.default === 'string' || typeof f.default === 'number' || typeof f.default === 'boolean' ? { default: f.default } : {}),
      ...(Array.isArray(f.options) ? { options: f.options.filter((o): o is string => typeof o === 'string') } : {}),
      ...(typeof f.min === 'number' ? { min: f.min } : {}),
      ...(typeof f.max === 'number' ? { max: f.max } : {}),
    })
  }
  return out
}

function readPackDefaultAgent(raw: unknown): AbilityPackDefaultAgentDetails | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const r = raw as Record<string, unknown>
  const out: AbilityPackDefaultAgentDetails = {}
  if (typeof r.name === 'string' && r.name.trim()) out.name = r.name.trim()
  if (typeof r.displayName === 'string' && r.displayName.trim()) out.displayName = r.displayName.trim()
  if (typeof r.systemPrompt === 'string' && r.systemPrompt.trim()) out.systemPrompt = r.systemPrompt.trim()
  return Object.keys(out).length ? out : undefined
}

function readPackDetails(raw: RawPackManifest | undefined): AbilityPackDetails | undefined {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.features)) return undefined
  const features: AbilityPackFeatureDetails[] = []
  for (const item of raw.features as RawPackFeature[]) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id) continue
    features.push({
      id: item.id,
      title: typeof item.title === 'string' ? item.title : item.id,
      ...(typeof item.description === 'string' ? { description: item.description } : {}),
      defaultEnabled: item.defaultEnabled !== false,
      tools: strings(item.tools),
      // `workflows` (and legacy `tasks`) are read as skills; each is sorted into workflows by its SKILL.md.
      skills: [...new Set([...strings(item.skills), ...strings(item.workflows), ...strings(item.tasks)])],
      workflows: [],
      hooks: strings(item.hooks),
      actauthRules: strings(item.actauthRules),
      env: strings(item.env),
      apps: strings(item.apps),
      configFields: readPackConfigFields(item.configFields),
    })
  }
  if (!features.length) return undefined
  const defaultAgent = readPackDefaultAgent(raw.defaultAgent)
  return {
    ...readSandbox((raw as { sandbox?: unknown }).sandbox),
    ...(typeof (raw as { role?: unknown }).role === 'string' && (raw as { role: string }).role.trim() ? { role: (raw as { role: string }).role.trim() } : {}),
    ...(typeof (raw as { summary?: unknown }).summary === 'string' && (raw as { summary: string }).summary.trim() ? { summary: (raw as { summary: string }).summary.trim() } : {}),
    ...(typeof raw.category === 'string' && raw.category ? { category: raw.category } : {}),
    tags: strings(raw.tags),
    ...(defaultAgent ? { defaultAgent } : {}),
    configFields: readPackConfigFields(raw.configFields),
    features,
  }
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
}

/** Each tool rule's decision, by tool name, from the ability's own rules
 * file (a list of { tool, decision }, or { rules: [...] }). */
function readShippedDecisions(dir: string, actauth: unknown): Record<string, Decision> {
  if (typeof actauth !== 'string' || !existsSync(join(dir, actauth))) return {}
  let parsed: unknown
  try {
    parsed = parseYaml(readFileSync(join(dir, actauth), 'utf8'))
  } catch {
    return {}
  }
  const rules = Array.isArray(parsed) ? parsed : Array.isArray((parsed as { rules?: unknown } | null)?.rules) ? (parsed as { rules: unknown[] }).rules : []
  const out: Record<string, Decision> = {}
  // A tool's decision is its rule without a condition; one that only
  // applies when (a refund over 500 is refused) says what happens then,
  // not to every call, so it counts only when there's no other.
  const usable = (rule: { tool?: unknown; decision?: unknown }) => typeof rule?.tool === 'string' && (rule.decision === 'allow' || rule.decision === 'ask' || rule.decision === 'deny')
  const list = rules as Array<{ tool?: unknown; decision?: unknown; when?: unknown }>
  for (const rule of list) if (usable(rule) && !rule.when && !out[rule.tool as string]) out[rule.tool as string] = rule.decision as Decision
  for (const rule of list) if (usable(rule) && !out[rule.tool as string]) out[rule.tool as string] = rule.decision as Decision
  return out
}

/** The { name, description } of every object literal in a tool file that
 * has both as string values: its ToolDefinition(s). Parsed, never run. */
export function readToolDefinitions(source: string, fileName = 'tool.ts'): Array<{ name: string; description: string }> {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith('.js') ? ts.ScriptKind.JS : ts.ScriptKind.TS)
  const found: Array<{ name: string; description: string }> = []
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      let name: string | undefined
      let description: string | undefined
      let hasSchema = false
      for (const prop of node.properties) {
        if (!ts.isPropertyAssignment(prop)) continue
        const key = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : undefined
        if (key === 'name') name = staticString(prop.initializer)
        else if (key === 'description') description = staticString(prop.initializer)
        else if (key === 'input_schema' || key === 'inputSchema' || key === 'execute') hasSchema = true
      }
      // A tool definition, not an input-schema property that also has a
      // description: those have no name.
      if (name && description !== undefined && hasSchema) {
        found.push({ name, description })
        return
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return found
}

/** A string literal, a template without substitutions, or a + of them. */
function staticString(node: ts.Expression): string | undefined {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  if (ts.isParenthesizedExpression(node)) return staticString(node.expression)
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = staticString(node.left)
    const right = staticString(node.right)
    return left !== undefined && right !== undefined ? left + right : undefined
  }
  return undefined
}

function readSkill(dir: string, skillDir: string): AbilitySkillDetails {
  const fallback = { name: basename(skillDir), description: '' }
  const path = join(dir, 'SKILL.md')
  if (!existsSync(path)) return fallback
  const match = readFileSync(path, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!match) return fallback
  try {
    const front = parseYaml(match[1]) as { name?: unknown; description?: unknown; title?: unknown; workflow?: unknown; task?: unknown } | null
    const workflow = front?.workflow === true || front?.task === true
    return {
      name: typeof front?.name === 'string' ? front.name : fallback.name,
      description: typeof front?.description === 'string' ? front.description : '',
      ...(workflow ? { workflow: true as const } : {}),
      ...(workflow && typeof front?.title === 'string' && front.title ? { title: front.title } : {}),
    }
  } catch {
    return fallback
  }
}

/** The env vars an ability declares it reads, from loopengine.ability.json
 * (`env` or `settings`: a list of names or { name, description }, or a
 * map of name to description or { description }). */
function readSettings(manifest: AbilityManifest): Array<{ name: string; description?: string }> {
  const raw = manifest.env ?? manifest.settings
  const out: Array<{ name: string; description?: string }> = []
  const add = (name: unknown, description?: unknown) => {
    if (typeof name === 'string' && name && !out.some((s) => s.name === name)) out.push(typeof description === 'string' && description ? { name, description } : { name })
  }
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (typeof entry === 'string') add(entry)
      else if (entry && typeof entry === 'object') add((entry as { name?: unknown }).name, (entry as { description?: unknown }).description)
    }
  } else if (raw && typeof raw === 'object') {
    for (const [name, value] of Object.entries(raw)) add(name, typeof value === 'string' ? value : (value as { description?: unknown } | null)?.description)
  }
  return out
}

/** `sandbox: true`, or the setting that switches it on. */
function readSandbox(value: unknown): { sandbox?: true; sandboxSetting?: SandboxSetting } {
  if (value === true) return { sandbox: true }
  if (!value || typeof value !== 'object') return {}
  const { key, value: v } = value as { key?: unknown; value?: unknown }
  return typeof key === 'string' && key && typeof v === 'string' ? { sandbox: true, sandboxSetting: { key, value: v } } : {}
}
