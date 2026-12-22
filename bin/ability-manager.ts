// Backs `loopengine add-ability|upgrade-ability|remove-ability` (see
// bin/cli.ts) — the install/upgrade/remove mechanics ABILITIES.md
// specifies for a "loopengine ability": a bundle of tool files, skill
// directories, and actauth rules, installed by *copying* files into an
// agent's own tree (never an npm import) so an ability's code is exactly
// as reviewable/hand-editable as anything the Admin UI's HTTP tool
// builder already generates (see web/http-tool-admin.ts's own header
// comment on `generateToolCode` for that same "real code, not an opaque
// import" reasoning).
//
// Deliberately reimplements (rather than imports) the two techniques
// create-loopengine's own `upgrade` command already has —
// `fetchPublishedTemplateDir`'s npm-pack-and-extract, and
// `threeWayMerge`'s `git merge-file --diff3` — since `loopengine` and
// `create-loopengine` are separate published packages and a runtime
// depending on a scaffolding tool (or vice versa) isn't a dependency
// direction worth introducing to share ~30 lines (see ABILITIES.md's
// "Upgrading" section).
import { createHash } from 'node:crypto'
import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { parse as parseYaml } from 'yaml'
import semver from 'semver'
import { agentDir } from '../core/agent-env.js'
import { abilityFetchAuth } from '../core/abilities/ability-sources.js'
import { assertOfficialAbility } from '../core/abilities/official-abilities.js'
import type { EnvScope } from '../core/agent-env.js'
import { clearMcpSchemaCache, resolveMcpManifest, McpManifestError, type InstalledMcpRecord } from '../core/mcp/mcp-abilities.js'
import { appRuleName } from '../core/mcp/mcp-ability-generator.js'
import { conditionError } from '../core/security/tool-guards.js'
import { addToolToIndex, removeToolFromIndex, toCamelCase } from '../web/http-tool-admin.js'
import { addActauthRule, updateActauthRule, removeActauthRule, readActauthConfig, type ActauthRuleInput } from '../web/actauth-admin.js'
import type { Condition } from 'actauth'

export class AbilityManifestError extends Error {}
export class AbilityVersionError extends Error {}
export class AbilityCollisionError extends Error {}
export class AbilityNotInstalledError extends Error {}
export class AbilityAlreadyInstalledError extends Error {}

// Same character sets tool names / skill ids are already validated
// against elsewhere (web/http-tool-admin.ts's TOOL_NAME_PATTERN,
// web/skills-admin.ts's SKILL_ID_PATTERN) — re-checked here because a
// name derived from an untrusted ability's own manifest becomes a path
// segment (agents/<agent>/tools/<name>.ts, .../skills/<id>/): without
// this, an ability declaring a skill dir literally named ".." would have
// `basename('..')` hand back `'..'` unchanged (path.basename does not
// strip it), and the later `cpSync` would land one directory up, inside
// the agent's own root instead of its skills/ folder.
const TOOL_NAME_PATTERN = /^[a-z][a-z0-9_]*$/
const SKILL_ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** Two abilities can each declare a skill with the same bare id (both
 * ship a "web-search" skill, say) — refusing the second install outright
 * would make them mutually exclusive for no real reason, since skills
 * don't have to be globally unique the way a model-callable tool name
 * does. Namespacing under the ability's own name only when the bare id
 * is already taken — never unconditionally — keeps the common,
 * no-conflict case's directory layout exactly as it's always been.
 * Reuses SkillGarden's own nested-directory namespacing (discovery.ts:
 * `deploy/web/SKILL.md` -> addressable as `deploy:web`) for free, so a
 * namespaced skill just becomes addressable as `<abilityName>:<skillId>`
 * with no changes needed on the loading side at all. */
function namespacedSkillId(abilityName: string, skillId: string): string {
  // abilityName came off the ability's own package.json "name" — for a
  // scoped npm name ("@company/pkg") this is two path segments, which is
  // fine (SkillGarden namespaces however deep the nesting goes), but each
  // segment still has to be a safe path component on its own: same
  // '..'-as-a-path-segment guard TOOL_NAME_PATTERN/SKILL_ID_PATTERN's own
  // comment above already explains the need for, just for a manifest's
  // "name" field instead of a tool/skill declaration.
  for (const segment of abilityName.split('/')) {
    if (segment === '' || segment === '.' || segment === '..') {
      throw new AbilityManifestError(`Ability name '${abilityName}' isn't safe to use as a skill namespace.`)
    }
  }
  return `${abilityName}/${skillId}`
}

// A tool name (unlike a skill id) is a flat identifier, not a path — it
// has to satisfy TOOL_NAME_PATTERN on its own (it becomes both a file
// basename and a JS identifier via toCamelCase), so an ability's raw
// package.json "name" can't be used directly the way it can as a path
// segment for a skill (hyphens, "@scope/", dots aren't valid there).
// Collapsing every run of non-alphanumeric characters to a single "_"
// and guaranteeing a leading letter (TOOL_NAME_PATTERN requires one)
// always produces a safe result — never throws, unlike
// namespacedSkillId, since there's no filesystem path to escape here.
function sanitizeForToolName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return cleaned.length > 0 && /^[a-z]/.test(cleaned) ? cleaned : `a_${cleaned}`
}

/** Two abilities can each declare a tool with the same bare name too —
 * but unlike a skill id, a tool's name is the literal, model-callable
 * function name: run-agent.ts's own dedupeToolsByName keeps only the
 * *last* same-named entry and silently drops the rest before the model
 * ever sees them (its own doc comment: "a name collision would still
 * show up twice in toolSchemas, confusing (or rejected outright by) a
 * real model API"), so two same-named tools can never actually coexist
 * as distinct, callable tools the way two same-named skills can — only
 * namespacing the *name itself* avoids that silent drop. */
function namespacedToolName(abilityName: string, toolName: string): string {
  return `${sanitizeForToolName(abilityName)}__${toolName}`
}

/** Whether `manifestToolFile` (a bare path straight off a manifest, e.g.
 * "tools/web_search.ts") is the file an installed `installedToolName`
 * (bare, or namespaced under `abilityName` on a collision — see
 * namespacedToolName) actually came from. Used by upgradeAbility to
 * match a provenance-recorded, possibly-namespaced name back to the
 * right manifest entry — comparing the *installed* name against a
 * freshly-recomputed candidate, rather than trying to strip a namespace
 * prefix back off `installedToolName` textually, since "<ability>__"
 * isn't a structural separator the way a skill id's "/" is: a bare tool
 * name could legitimately contain "__" on its own, so string-stripping
 * it back off would be ambiguous in a way recomputing forward and
 * comparing never is. */
function matchesInstalledToolName(abilityName: string, manifestToolFile: string, installedToolName: string): boolean {
  const bareToolName = basename(manifestToolFile, '.ts')
  return bareToolName === installedToolName || namespacedToolName(abilityName, bareToolName) === installedToolName
}

/** Two abilities can each declare a rule with the same bare `name` too —
 * unlike a genuine `actauth` scope/tool/decision collision (which would
 * be a real policy conflict worth refusing over), a bare *name* clash is
 * just an addressing problem: `actauth`'s own Gate.evaluate()/
 * RuleSet.resolve() never reads a rule's `name` at all (see
 * models.js's own ruleSpecificity/scopeKey — resolution is entirely
 * tool+scope+when), so two identically-named rules would never actually
 * behave ambiguously at decision time. `name` only matters as
 * addActauthRule's own lookup key (and the Admin UI's Actauth tab
 * :ruleName route) — the same "it's an addressing problem, not a policy
 * one" reasoning namespacedSkillId already applies to skill ids.
 * Namespaced under the ability's own name only when the bare name is
 * already taken, same fallback tools/skills already get; still refuses
 * if even *that's* somehow already taken (two same-named installs of
 * the same ability can't happen anyway — see AbilityAlreadyInstalledError
 * above — so this only bites on a truly pathological manual edit). */
function namespacedRuleName(abilityName: string, ruleName: string): string {
  return `${sanitizeForToolName(abilityName)}__${ruleName}`
}

/** matchesInstalledToolName's own sibling for rules — upgradeAbility needs
 * this to recompute forward from a freshly re-parsed manifest's bare rule
 * name and compare against provenance's possibly-namespaced one, rather
 * than comparing bare names directly (which would silently treat every
 * namespaced rule as unmatched, reporting it 'unchanged' instead of
 * actually diffing it against the new version). */
function matchesInstalledRuleName(abilityName: string, manifestRuleName: string, installedRuleName: string): boolean {
  return manifestRuleName === installedRuleName || namespacedRuleName(abilityName, manifestRuleName) === installedRuleName
}

export interface AbilityEnvDecl {
  name: string
  description?: string
  secret?: boolean
  /** A closed set of valid values, e.g. `["openai", "google"]` for a
   * provider switch — the Admin UI renders these as a dropdown instead
   * of a free-text field. Omit for anything that isn't genuinely a fixed
   * enum (an API key, a free-form model name, a path, ...). */
  options?: string[]
  /** True for a value that's naturally multi-line (a pasted JSON key
   * file, a PEM block, ...) — the Admin UI renders a <textarea> instead
   * of a single-line <input>, which per the HTML spec's own value
   * sanitization strips line breaks entirely and would otherwise mangle
   * exactly this kind of value on paste, regardless of how correctly the
   * .env file itself round-trips real embedded newlines (see
   * env-admin.ts's own serializeEnvValue doc comment). Omit for anything
   * genuinely single-line. */
  multiline?: boolean
  /** How this var is shared across the agents that install this
   * ability (see core/agent-env.ts's EnvScope), read by tools through
   * ToolContext.env:
   * - `shared` (default): one project-wide value — e.g. an API key for
   *   the one external service every installed copy calls.
   * - `overridable`: an agent may set its own value (agents/<name>/.env),
   *   falling back to the shared one — e.g. which chat to post to.
   * - `agent`: every agent must set its own; never falls back — e.g. a
   *   bot token, where silently sharing one would make two agents speak
   *   as the same bot.
   * The Admin UI's Environment tab shows a shared row, a per-agent row,
   * or both, to match. */
  scope?: EnvScope
  /** @deprecated Use `scope: 'overridable'` — still accepted, and means
   * exactly that when `scope` is unset. */
  perAgent?: boolean
}

/** Distinguishes the three shapes a `loopengine.ability.json` package can take:
 * - `pack`: declares `pack` (turnkey vertical solution with selectable features & config)
 * - `app`: declares `mcp.url` (connected MCP server)
 * - `ability`: building-block tools, skills, hooks, and rules */
export type AbilityKind = 'app' | 'pack' | 'ability'

export type AbilityPackConfigFieldType = 'string' | 'number' | 'boolean' | 'select'

export interface AbilityPackConfigField {
  key: string
  label: string
  type: AbilityPackConfigFieldType
  description?: string
  required?: boolean
  default?: string | number | boolean
  /** Allowed values when `type === 'select'`. */
  options?: string[]
  /** Optional bounds when `type === 'number'`. */
  min?: number
  max?: number
}

export interface AbilityPackFeature {
  id: string
  title: string
  description?: string
  /** Defaults to true when installing without an explicit `features` list. */
  defaultEnabled?: boolean
  /** Manifest tool paths (e.g. `"tools/issue_refund.ts"`) owned by this feature. */
  tools?: string[]
  /** Manifest skill/workflow dirs (e.g. `"skills/process-refund"`) owned by this feature. */
  skills?: string[]
  /** Manifest hook paths (e.g. `"hooks/refund_guard.ts"`) owned by this feature. */
  hooks?: string[]
  /** Rule names in `manifest.actauth` owned by this feature. */
  actauthRules?: string[]
  /** Workspace apps it uses, by MCP Registry name (e.g. com.stripe/mcp):
   * added to the agent when the feature is on and the app is connected
   * (web/pack-apps.ts). */
  apps?: string[]
  /** Env var names in `manifest.env` owned by this feature. */
  env?: string[]
  /** Non-secret configuration fields specific to this feature. */
  configFields?: AbilityPackConfigField[]
}

export interface AbilityPackDefaultAgent {
  /** Suggested agent folder ID (lowercase, hyphen-separated, e.g. `"shopify-support"`). */
  name?: string
  /** Human-readable display name shown in the console (supports `{{configKey}}` placeholders). */
  displayName?: string
  /** Starter system prompt for an agent launched from this Pack (supports `{{configKey}}` placeholders). */
  systemPrompt?: string
}

export interface AbilityPackManifest {
  category?: string
  tags?: string[]
  /** Suggested agent identity when launching a new agent directly from this Pack. */
  defaultAgent?: AbilityPackDefaultAgent
  /** Non-secret configuration fields shared across features (e.g. storeName,
   * currency). Secrets MUST be declared in top-level `manifest.env` with
   * `{ secret: true }` so they live exclusively in `.env` / SecretStore. */
  configFields?: AbilityPackConfigField[]
  features: AbilityPackFeature[]
  /** It has a sandbox: it works against sandbox data (a local store,
   * test mode), never real money or real messages. `true`: always; or the
   * setting that switches it on (in sandbox while config[key] is value),
   * so the console marks an agent only while it really is in it. */
  sandbox?: boolean | { key: string; value: string }
}

export interface InstalledPackRecord {
  enabledFeatures: string[]
  /** The Pack is a sandbox (AbilityPackManifest.sandbox). */
  sandbox?: true
  /** Validated non-secret config values persisted for hooks & reconfiguration. */
  config: Record<string, string | number | boolean>
}

/** `name`/`version` deliberately aren't declared here — they're read off
 * the ability's own sibling `package.json` instead (see readManifest),
 * which already has to exist and already has to carry real, valid values
 * for `npm pack` to treat the directory as a fetchable package at all.
 * loopengine.ability.json only ever needs to declare what npm has no
 * vocabulary for. */
export interface AbilityManifest {
  name: string
  version: string
  loopengineVersion: string
  tools?: string[]
  /** Deterministic lifecycle hook files (e.g. `"hooks/refund_guard.ts"`),
   * installed into `agents/<agent>/hooks/` and wired into `hooks/index.ts`. */
  hooks?: string[]
  /** Tools served by an MCP server instead of tool files — see
   * core/mcp-abilities.ts's McpServerManifest. */
  mcp?: unknown
  skills?: string[]
  actauth?: string
  env?: AbilityEnvDecl[]
  /** When present, marks this ability as a Pack: a turnkey vertical bundle
   * with selectable features and non-secret configuration. */
  pack?: AbilityPackManifest
  /** Real npm package names (dependencies + optionalDependencies) the
   * ability's own tool files import — read off package.json, not
   * declared in loopengine.ability.json itself. installAbility only
   * ever copies the ability's *files* into the consuming project, never
   * touches its package.json/node_modules (see installAbility's own
   * doc comment for why), so a tool that imports a real package like
   * `sharp` will fail at runtime with a bare "Cannot find package"
   * error unless the operator separately runs `npm install` for it —
   * this is what lets a caller (the Admin UI's Abilities tab) warn
   * about that up front instead of leaving it as a silent trap. */
  dependencies?: string[]
}

/** One agent's record of one installed ability — the merge base a
 * future upgrade needs, what remove needs to know is safe to delete,
 * and (env) what the Admin UI's secrets section reads to know which
 * vars to prompt for. Written to agents/<agent>/.loopengine-abilities.json,
 * same role .create-loopengine.json already plays for template files. */
export interface InstalledAbilityRecord {
  version: string
  /** The exact spec (bare registry name, "name@version", a git+ssh/
   * git+https URL with a #committish, a file: path, ...) last used to
   * successfully install or upgrade this ability — see
   * oldContentSpec's own doc comment for why upgradeAbility needs this
   * stored verbatim rather than reconstructed from `abilityName`.
   * Optional only because an ability installed before this field existed
   * has no recorded value — see oldContentSpec's own fallback. */
  spec?: string
  tools: string[]
  /** Bare tool names explicitly chosen when only a subset of the ability's
   * tools were installed; omitted means all tools in the ability. */
  selectedTools?: string[]
  /** Installed hook file basenames under `agents/<agent>/hooks/` (without `.ts`). */
  hooks?: string[]
  /** An MCP ability's server and tools (core/mcp-abilities.ts loads
   * them at run time). Its tools have no files, so they aren't in
   * `tools`. */
  mcp?: InstalledMcpRecord
  skills: string[]
  actauthRules: string[]
  env: AbilityEnvDecl[]
  /** Present when this installed ability is a Pack: records selected features
   * and validated non-secret configuration values. */
  pack?: InstalledPackRecord
  /** Real npm package names (dependencies + optionalDependencies) the
   * ability's own tool files import, as of the last install/upgrade —
   * same values AbilityManifest.dependencies carries, persisted here so
   * the Admin UI's "Install dependencies" button can read them back
   * without refetching the ability from its spec. Optional only because
   * an ability installed before this field existed has no recorded
   * value. */
  dependencies?: string[]
  /** relative path (e.g. "tools/foo.ts") -> sha256 hex, as of the last
   * install/upgrade — remove-ability's dirty-check compares against
   * this rather than storing/refetching full content to diff. */
  contentHashes: Record<string, string>
}

export function abilityKindOfManifest(manifest: { mcp?: unknown; pack?: unknown }): AbilityKind {
  if (manifest.pack && typeof manifest.pack === 'object') return 'pack'
  if (manifest.mcp && typeof manifest.mcp === 'object' && typeof (manifest.mcp as { url?: unknown }).url === 'string' && (manifest.mcp as { url: string }).url) return 'app'
  return 'ability'
}

/** Whether a workspace ability (or local ability folder / `file:` spec) is a
 * Pack — mirrors `isAppAbility` in `core/mcp-apps.ts`. */
/** Whether a workspace ability is a sandbox Pack (its manifest's
 * pack.sandbox), for the console's Sandbox badge. */
export function isSandboxPack(a: { spec: string } | string): boolean {
  const raw = typeof a === 'string' ? a : a.spec
  const dir = raw.startsWith('file:') ? raw.slice('file:'.length) : raw
  try {
    const parsed = JSON.parse(readFileSync(join(dir, 'loopengine.ability.json'), 'utf8')) as { pack?: { sandbox?: unknown } }
    const sandbox = parsed?.pack?.sandbox
    return sandbox === true || (Boolean(sandbox) && typeof sandbox === 'object')
  } catch {
    return false
  }
}

export function isPackAbility(a: { spec: string } | string): boolean {
  const raw = typeof a === 'string' ? a : a.spec
  const dir = raw.startsWith('file:') ? raw.slice('file:'.length) : raw
  try {
    const manifestPath = join(dir, 'loopengine.ability.json')
    if (!existsSync(manifestPath)) return false
    const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as { pack?: unknown }
    return Boolean(parsed?.pack && typeof parsed.pack === 'object')
  } catch {
    return false
  }
}

/** Reads a workspace Pack's optional `pack.defaultAgent` metadata without
 * re-fetching or failing on non-Pack abilities. */
export function packDefaultAgent(a: { spec: string } | string): AbilityPackDefaultAgent | undefined {
  const raw = typeof a === 'string' ? a : a.spec
  const dir = raw.startsWith('file:') ? raw.slice('file:'.length) : raw
  try {
    const parsed = JSON.parse(readFileSync(join(dir, 'loopengine.ability.json'), 'utf8')) as { pack?: { defaultAgent?: unknown } }
    const da = parsed?.pack?.defaultAgent
    if (!da || typeof da !== 'object' || Array.isArray(da)) return undefined
    const rec = da as Record<string, unknown>
    const out: AbilityPackDefaultAgent = {}
    if (typeof rec.name === 'string' && SKILL_ID_PATTERN.test(rec.name)) out.name = rec.name
    if (typeof rec.displayName === 'string' && rec.displayName.trim()) out.displayName = rec.displayName.trim()
    if (typeof rec.systemPrompt === 'string' && rec.systemPrompt.trim()) out.systemPrompt = rec.systemPrompt.trim()
    return Object.keys(out).length ? out : undefined
  } catch {
    return undefined
  }
}

/** Reads an installed Pack ability's persisted non-secret config from
 * `agents/<agent>/.loopengine-abilities.json`. Intended for installed Pack
 * hooks and tools so threshold/setting updates take effect immediately without
 * rewriting `.ts` code files. */
export function readInstalledPackConfig(agentName: string, abilityName: string, dir?: string): Record<string, string | number | boolean> {
  const path = join(dir ?? agentDir(agentName), '.loopengine-abilities.json')
  if (!existsSync(path)) return {}
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as ProvenanceFile
    const cfg = parsed[abilityName]?.pack?.config
    return cfg && typeof cfg === 'object' ? { ...cfg } : {}
  } catch {
    return {}
  }
}

type ProvenanceFile = Record<string, InstalledAbilityRecord>

function provenancePath(agentName: string): string {
  return join(agentDir(agentName), '.loopengine-abilities.json')
}

function readProvenance(agentName: string): ProvenanceFile {
  const path = provenancePath(agentName)
  if (!existsSync(path)) return {}
  return JSON.parse(readFileSync(path, 'utf8')) as ProvenanceFile
}

/** Every ability currently installed for `agentName`, as recorded in
 * .loopengine-abilities.json — powers the Admin UI's Abilities tab so an
 * operator can see what's already there before installing something new
 * (and get a clear collision error, via installAbility itself, rather
 * than guessing blind). */
export function listInstalledAbilities(agentName: string): Array<{ name: string } & InstalledAbilityRecord> {
  const provenance = readProvenance(agentName)
  return Object.entries(provenance).map(([name, record]) => ({ name, ...record }))
}

function writeProvenance(agentName: string, data: ProvenanceFile): void {
  // A Pack with only settings and rules writes no other file first.
  mkdirSync(agentDir(agentName), { recursive: true })
  writeFileSync(provenancePath(agentName), JSON.stringify(data, null, 2) + '\n')
}

/** `record.dependencies` is only ever absent for an ability installed or
 * last upgraded before that field existed (see InstalledAbilityRecord's
 * own doc comment) — this re-derives it once by refetching the ability's
 * own manifest (same technique upgradeAbility already uses for its own
 * three-way merge base) and persists the result into provenance, so this
 * only ever runs once per such ability rather than on every read. A
 * record that already has `dependencies` — even a real empty array,
 * meaning the ability genuinely declares none — is returned unchanged,
 * never refetched. Best-effort: a spec that no longer resolves (private
 * registry auth expired, a git ref that's gone, ...) leaves
 * `dependencies` unset rather than throwing, since the Admin UI's own
 * caller (handleAbilitiesGet) would rather show "can't tell" than fail
 * the whole abilities list over one ability's stale record. */
export async function backfillDependencies(agentName: string, abilityName: string, options: FetchOptions = {}): Promise<string[] | undefined> {
  const provenance = readProvenance(agentName)
  const record = provenance[abilityName]
  if (!record) return undefined
  if (record.dependencies !== undefined) return record.dependencies
  const fetch = options.fetchAbilityDir ?? fetchAbilityDir
  try {
    const dir = fetch(record.spec ?? abilityName)
    const manifest = readManifest(dir)
    record.dependencies = manifest.dependencies ?? []
    provenance[abilityName] = record
    writeProvenance(agentName, provenance)
    return record.dependencies
  } catch {
    return undefined
  }
}

function sha256(content: string): string {
  return createHash('sha256').update(content).digest('hex')
}

// ---- Fetch ----

/** `npm pack <spec>` + tar extract — generalized from
 * create-loopengine's own `fetchPublishedTemplateDir` (that function
 * only ever fetches the hardcoded `create-loopengine@<version>`; this
 * accepts anything `npm pack` does: a public/private registry spec, a
 * git URL (`github:org/repo`, `git+ssh://...`), or a local `file:../path`
 * — the last of which is what this module's own tests point at, so no
 * real network call is needed there; see ABILITIES.md's "Publishing an
 * ability" section). */
function assertSafeAbilitySpec(spec: string): void {
  if (!spec || spec.startsWith('-')) {
    throw new AbilityManifestError(`Invalid ability spec '${spec}' — spec cannot be empty or start with '-'.`)
  }
}

function resolveInsideAbility(abilityDir: string, relPath: string, kind: string): string {
  const root = resolve(abilityDir)
  const target = resolve(root, relPath)
  if (target !== root && !target.startsWith(root + sep)) {
    throw new AbilityManifestError(`Manifest ${kind} path '${relPath}' escapes the ability directory.`)
  }
  return target
}

export function fetchAbilityDir(spec: string): string {
  assertSafeAbilitySpec(spec)
  const workDir = mkdtempSync(join(tmpdir(), 'loopengine-ability-'))
  // The private sources' tokens (core/ability-sources.ts), only for this
  // npm pack: never in the spec, so they aren't written anywhere.
  const auth = abilityFetchAuth()
  try {
    execFileSync('npm', ['pack', spec, '--pack-destination', workDir, ...auth.args], { stdio: 'pipe', env: auth.env })
  } finally {
    auth.cleanup()
  }
  const tarball = readdirSync(workDir).find((f) => f.endsWith('.tgz'))
  if (!tarball) {
    throw new Error(`Could not fetch '${spec}' — check the package exists and is reachable (registry auth / git credentials / local path).`)
  }
  // Absolute path, not the bare filename readdirSync returns — same
  // "tar resolves a relative first argument against the calling
  // process's own cwd, not workDir" gotcha fetchPublishedTemplateDir's
  // own comment already documents.
  execFileSync('tar', ['-xzf', join(workDir, tarball), '-C', workDir], { stdio: 'pipe' })
  return join(workDir, 'package')
}

/** fetchAbilityDir without blocking the server while npm and git run:
 * for browsing (the console's ability details), where an install's
 * stop-the-world fetch would freeze every other request. */
export async function fetchAbilityDirAsync(spec: string): Promise<string> {
  assertSafeAbilitySpec(spec)
  const workDir = mkdtempSync(join(tmpdir(), 'loopengine-ability-'))
  const auth = abilityFetchAuth()
  try {
    await promisify(execFile)('npm', ['pack', spec, '--pack-destination', workDir, ...auth.args], { env: auth.env, timeout: 120_000 })
  } catch {
    rmSync(workDir, { recursive: true, force: true })
    throw new Error(`Could not fetch '${spec}' — check the package exists and is reachable (registry auth / git credentials / local path).`)
  } finally {
    auth.cleanup()
  }
  const tarball = readdirSync(workDir).find((f) => f.endsWith('.tgz'))
  if (!tarball) throw new Error(`Could not fetch '${spec}'.`)
  await promisify(execFile)('tar', ['-xzf', join(workDir, tarball), '-C', workDir])
  return join(workDir, 'package')
}

export interface FetchOptions {
  fetchAbilityDir?: (spec: string) => string
  /** Test-only override for the installing project's own "loopengine"
   * dependency range — defaults to a real package.json read. Without
   * this, checkLoopengineVersion's refusal path is unreachable from
   * this repo's own test suite: this repo's package.json has no
   * self-dependency to check against (see that function's own doc
   * comment), so every real test run would silently skip the check
   * instead of exercising it. */
  installedLoopengineRange?: string
}

/** A manifest's workflow folders (`workflows`, or legacy `tasks`, beside `skills`,
 * at the top and in each Pack feature) are skills marked `workflow: true`: read
 * as skills from here on, so installing, upgrading and removing them is the same. */
function withWorkflowsAsSkills<T extends { skills?: string[]; pack?: unknown }>(declared: T): T {
  const merge = (o: { skills?: unknown; workflows?: unknown; tasks?: unknown }, where: string): void => {
    for (const key of ['workflows', 'tasks'] as const) {
      if (o[key] === undefined) continue
      if (!Array.isArray(o[key]) || o[key].some((w) => typeof w !== 'string')) throw new AbilityManifestError(`${where}'s ${key} must be a list of folders.`)
      const skills = Array.isArray(o.skills) ? (o.skills as string[]) : []
      o.skills = [...skills, ...(o[key] as string[]).filter((w) => !skills.includes(w))]
      delete o[key]
    }
  }
  const out = { ...declared } as T & { workflows?: unknown; tasks?: unknown }
  merge(out, 'The manifest')
  const pack = (out as { pack?: { features?: unknown } }).pack
  if (pack && Array.isArray(pack.features)) {
    ;(out as { pack: { features: unknown[] } }).pack = { ...pack, features: pack.features.map((f) => {
      if (!f || typeof f !== 'object') return f
      const copy = { ...(f as Record<string, unknown>) }
      merge(copy, `Feature ${String(copy.id ?? '')}`)
      return copy
    }) }
  }
  return out
}

function readManifest(abilityDir: string): AbilityManifest {
  const manifestPath = join(abilityDir, 'loopengine.ability.json')
  if (!existsSync(manifestPath)) {
    throw new AbilityManifestError(`${abilityDir} has no loopengine.ability.json — not a valid loopengine ability.`)
  }
  const declared = JSON.parse(readFileSync(manifestPath, 'utf8')) as Omit<AbilityManifest, 'name' | 'version'>
  if (!declared.loopengineVersion) {
    throw new AbilityManifestError('loopengine.ability.json must have "loopengineVersion".')
  }

  // name/version come from package.json, not loopengine.ability.json —
  // see AbilityManifest's own doc comment for why duplicating them here
  // would just be two numbers to keep in sync instead of one.
  const pkgJsonPath = join(abilityDir, 'package.json')
  if (!existsSync(pkgJsonPath)) {
    throw new AbilityManifestError(`${abilityDir} has no package.json — every loopengine ability needs one (name/version), even though its own metadata lives in loopengine.ability.json.`)
  }
  const pkgJson = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as {
    name?: string
    version?: string
    dependencies?: Record<string, string>
    optionalDependencies?: Record<string, string>
  }
  if (!pkgJson.name || !pkgJson.version) {
    throw new AbilityManifestError(`${pkgJsonPath} must have "name" and "version".`)
  }
  const dependencies = [...Object.keys(pkgJson.dependencies ?? {}), ...Object.keys(pkgJson.optionalDependencies ?? {})]

  return { ...withWorkflowsAsSkills(declared), name: pkgJson.name, version: pkgJson.version, dependencies }
}

// The installing project's own dependencies.loopengine is itself a
// range (e.g. "^0.1.10"), not a concrete installed version — checking
// the *floor* of that range against the manifest's required range is
// the conservative choice: if even the lowest version the range could
// resolve to wouldn't satisfy the ability, refuse now rather than risk
// the exact silent-failure gap the Parallel-safe checkbox already hit
// (a feature that imports an export an *actually installed* older
// version doesn't have yet, with no error, just quietly not working).
function checkLoopengineVersion(manifest: AbilityManifest, installedRangeOverride?: string): void {
  let installedRange = installedRangeOverride
  if (!installedRange) {
    // process.cwd(), not core/agent-registry.ts's own projectDir() —
    // that function resolves relative to *this compiled file's own
    // location*, correct only when agents/ is compiled alongside
    // dist/core/, which doesn't hold for a real scaffolded project
    // (loopengine lives in node_modules/loopengine/dist/, but the
    // project's own package.json is at the project root). Every other
    // cwd-relative path in this CLI (bin/cli.ts's requireAdapterFile,
    // core/gateway-tools.ts's own agentsRootDir, which agentDir() above
    // already relies on throughout this file) already resolves this way
    // — confirmed live: a real `npm pack file:...` install against this
    // repo's own dist/bin/cli.js failed against projectDir() here before
    // this fix, for exactly this reason.
    const ownPkgPath = join(process.cwd(), 'package.json')
    const ownPkg = JSON.parse(readFileSync(ownPkgPath, 'utf8')) as { name?: string; dependencies?: Record<string, string> }
    // A checkout of loopengine's own source (this repo, including its
    // own test suite) has no "loopengine" entry to check against — it
    // can't depend on itself. Same "detected by package.json's own
    // name, not a flag to remember" distinction bin/cli.ts's own
    // configImportSpecifier already makes for exactly this
    // repo-vs-real-consumer-project case.
    if (ownPkg.name === 'loopengine') return
    installedRange = ownPkg.dependencies?.loopengine
    if (!installedRange) {
      throw new AbilityVersionError(`This project's package.json has no "loopengine" dependency — can't check compatibility.`)
    }
  }
  // A non-registry dependency specifier (file:, git:, workspace:, ...) —
  // common for local development against an unpublished loopengine
  // build — isn't a semver range at all, so minVersion throws rather
  // than returning null; nothing meaningful to compare against, so skip
  // the check rather than crash the whole command on it (same "nothing
  // to compare, nothing to refuse" reasoning the this-repo-itself skip
  // above already uses).
  let floor: semver.SemVer | null
  try {
    floor = semver.minVersion(installedRange)
  } catch {
    return
  }
  if (!floor || !semver.satisfies(floor, manifest.loopengineVersion)) {
    throw new AbilityVersionError(
      `Ability '${manifest.name}' needs loopengine ${manifest.loopengineVersion}, but this project depends on loopengine ${installedRange} — bump the dependency first.`,
    )
  }
}

const PACK_CONFIG_KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]*$/
const SECRET_LIKE_KEY = /(secret|token|password|passwd|api_?key|private_?key|credential)/i
const VALID_PACK_FIELD_TYPES = new Set<AbilityPackConfigFieldType>(['string', 'number', 'boolean', 'select'])

interface ManifestActauthRule extends ActauthRuleInput {
  /** Optional pack-manifest condition key (e.g. `"refundAutoLimit"` or `"!autoIssueReturnLabels"`).
   * Evaluated against resolved pack config and stripped before writing to `actauth.yml`. */
  enabledIf?: string
}

function dedupeStrings(items: string[]): string[] {
  return [...new Set(items)]
}

function validatePackConfigFields(abilityName: string, fields: AbilityPackConfigField[], seenKeys: Set<string>): void {
  for (const field of fields) {
    if (!field || typeof field !== 'object') {
      throw new AbilityManifestError(`Pack '${abilityName}' has an invalid configField entry.`)
    }
    if (typeof field.key !== 'string' || !PACK_CONFIG_KEY_PATTERN.test(field.key)) {
      throw new AbilityManifestError(`Pack '${abilityName}' configField key '${String(field.key)}' must be a valid identifier.`)
    }
    if (seenKeys.has(field.key)) {
      throw new AbilityManifestError(`Pack '${abilityName}' declares duplicate configField '${field.key}'.`)
    }
    seenKeys.add(field.key)
    if (typeof field.label !== 'string' || !field.label.trim()) {
      throw new AbilityManifestError(`Pack '${abilityName}' configField '${field.key}' must have a non-empty label.`)
    }
    if ((field.type as string) === 'secret') {
      throw new AbilityManifestError(
        `Pack '${abilityName}' configField '${field.key}' cannot have type 'secret' — declare secrets in top-level 'env' with { secret: true } so they stay in .env instead of provenance JSON.`,
      )
    }
    // A setting is saved in provenance JSON and returned by the console's
    // API, so one whose name says it's a credential is refused too.
    if (field.type !== 'number' && field.type !== 'boolean' && SECRET_LIKE_KEY.test(field.key)) {
      throw new AbilityManifestError(
        `Pack '${abilityName}' configField '${field.key}' looks like a secret — declare it in top-level 'env' with { secret: true } so it stays in .env instead of provenance JSON.`,
      )
    }
    if (!VALID_PACK_FIELD_TYPES.has(field.type)) {
      throw new AbilityManifestError(`Pack '${abilityName}' configField '${field.key}' has unsupported type '${String(field.type)}'.`)
    }
    if (field.type === 'select' && (!Array.isArray(field.options) || field.options.length === 0 || field.options.some((o) => typeof o !== 'string'))) {
      throw new AbilityManifestError(`Pack '${abilityName}' select configField '${field.key}' must declare a non-empty list of string options.`)
    }
  }
}

function validatePackManifest(manifest: AbilityManifest): void {
  if (manifest.pack === undefined) return
  const pack = manifest.pack
  if (!pack || typeof pack !== 'object' || !Array.isArray(pack.features) || pack.features.length === 0) {
    throw new AbilityManifestError(`Pack '${manifest.name}' must define a non-empty "pack.features" array.`)
  }
  if (pack.defaultAgent !== undefined) {
    const da = pack.defaultAgent
    if (!da || typeof da !== 'object' || Array.isArray(da)) {
      throw new AbilityManifestError(`Pack '${manifest.name}' field "pack.defaultAgent" must be an object.`)
    }
    if (da.name !== undefined && (typeof da.name !== 'string' || !SKILL_ID_PATTERN.test(da.name))) {
      throw new AbilityManifestError(
        `Pack '${manifest.name}' defaultAgent.name '${String(da.name)}' must be lowercase alphanumeric and hyphen-separated.`,
      )
    }
    if (da.displayName !== undefined && (typeof da.displayName !== 'string' || !da.displayName.trim())) {
      throw new AbilityManifestError(`Pack '${manifest.name}' defaultAgent.displayName must be a non-empty string.`)
    }
    if (da.systemPrompt !== undefined && (typeof da.systemPrompt !== 'string' || !da.systemPrompt.trim())) {
      throw new AbilityManifestError(`Pack '${manifest.name}' defaultAgent.systemPrompt must be a non-empty string.`)
    }
  }
  const seenKeys = new Set<string>()
  if (pack.configFields) validatePackConfigFields(manifest.name, pack.configFields, seenKeys)
  const seenFeatures = new Set<string>()
  for (const feature of pack.features) {
    if (!feature || typeof feature !== 'object' || typeof feature.id !== 'string' || !SKILL_ID_PATTERN.test(feature.id)) {
      throw new AbilityManifestError(`Pack '${manifest.name}' has an invalid feature id '${String(feature?.id)}' (must be lowercase, hyphen-separated).`)
    }
    if (seenFeatures.has(feature.id)) {
      throw new AbilityManifestError(`Pack '${manifest.name}' defines duplicate feature '${feature.id}'.`)
    }
    seenFeatures.add(feature.id)
    if (typeof feature.title !== 'string' || !feature.title.trim()) {
      throw new AbilityManifestError(`Pack '${manifest.name}' feature '${feature.id}' must have a non-empty title.`)
    }
    if (feature.configFields) validatePackConfigFields(manifest.name, feature.configFields, seenKeys)
  }
}

function renderTemplateText(text: string, config: Record<string, string | number | boolean>): string {
  return text.replace(/\{\{([a-zA-Z][a-zA-Z0-9_]*)\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(config, key) ? String(config[key]) : match,
  )
}

function renderConditionValue(value: unknown, config: Record<string, string | number | boolean>, ruleName: string): unknown {
  if (typeof value === 'string') {
    const exact = value.match(/^\{\{([a-zA-Z][a-zA-Z0-9_]*)\}\}$/)
    if (exact) {
      const key = exact[1]!
      if (!Object.prototype.hasOwnProperty.call(config, key)) {
        throw new AbilityManifestError(`Rule '${ruleName}' references pack config key '${key}', which is not set.`)
      }
      return config[key]
    }
    return value.replace(/\{\{([a-zA-Z][a-zA-Z0-9_]*)\}\}/g, (_match, key: string) => {
      if (!Object.prototype.hasOwnProperty.call(config, key)) {
        throw new AbilityManifestError(`Rule '${ruleName}' references pack config key '${key}', which is not set.`)
      }
      return String(config[key])
    })
  }
  if (Array.isArray(value)) return value.map((item) => renderConditionValue(item, config, ruleName))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) {
      out[k] = renderConditionValue(v, config, ruleName)
    }
    return out
  }
  return value
}

function evaluateEnabledIf(enabledIf: string | undefined, config: Record<string, string | number | boolean>): boolean {
  if (!enabledIf) return true
  const negated = enabledIf.startsWith('!')
  const key = negated ? enabledIf.slice(1) : enabledIf
  const val = config[key]
  const truthy = typeof val === 'number' ? val > 0 : Boolean(val)
  return negated ? !truthy : truthy
}

function parseRawActauthRules(abilityDir: string, manifest: AbilityManifest): ManifestActauthRule[] {
  if (!manifest.actauth) return []
  const rulesPath = resolveInsideAbility(abilityDir, manifest.actauth, 'actauth')
  if (!existsSync(rulesPath)) {
    throw new AbilityManifestError(`Manifest references actauth file '${manifest.actauth}', which doesn't exist in the ability.`)
  }
  const parsed: unknown = parseYaml(readFileSync(rulesPath, 'utf8'))
  if (!Array.isArray(parsed)) {
    throw new AbilityManifestError(`'${manifest.actauth}' must be a YAML array of {name, scope, tool, decision} rules.`)
  }
  for (const raw of parsed) {
    if (!raw || typeof raw !== 'object') {
      throw new AbilityManifestError(`'${manifest.actauth}' contains a non-object rule entry.`)
    }
    const r = raw as Record<string, unknown>
    if (typeof r.name !== 'string' || !r.name.trim() || typeof r.scope !== 'string' || typeof r.tool !== 'string' || !['allow', 'ask', 'deny'].includes(String(r.decision))) {
      throw new AbilityManifestError(`'${manifest.actauth}' has an invalid rule entry (requires name, scope, tool, decision).`)
    }
  }
  return parsed as ManifestActauthRule[]
}

function finalizeActauthRules(rawRules: ManifestActauthRule[], config: Record<string, string | number | boolean>, isPack: boolean): ActauthRuleInput[] {
  const out: ActauthRuleInput[] = []
  for (const raw of rawRules) {
    if (isPack && !evaluateEnabledIf(raw.enabledIf, config)) continue
    const renderedWhen = raw.when !== undefined ? (isPack ? (renderConditionValue(raw.when, config, raw.name) as Condition) : raw.when) : undefined
    if (renderedWhen !== undefined) {
      const err = conditionError(renderedWhen)
      if (err) throw new AbilityManifestError(`Actauth rule '${raw.name}' has invalid condition: ${err}`)
    }
    out.push({
      name: raw.name,
      scope: raw.scope,
      tool: raw.tool,
      decision: raw.decision,
      ...(renderedWhen !== undefined ? { when: renderedWhen } : {}),
    })
  }
  return out
}

function rulesEqual(a: Pick<ActauthRuleInput, 'scope' | 'tool' | 'decision' | 'when'>, b: Pick<ActauthRuleInput, 'scope' | 'tool' | 'decision' | 'when'>): boolean {
  return a.scope === b.scope && a.tool === b.tool && a.decision === b.decision && JSON.stringify(a.when ?? null) === JSON.stringify(b.when ?? null)
}

interface ResolvedAbilityPlan {
  toolFiles: string[]
  hookFiles: string[]
  skillDirs: string[]
  rules: ActauthRuleInput[]
  env: AbilityEnvDecl[]
  packRecord?: InstalledPackRecord
  config: Record<string, string | number | boolean>
}

function resolveAbilityPlan(
  abilityDir: string,
  manifest: AbilityManifest,
  options: { features?: string[]; packConfig?: Record<string, unknown>; lenientFeatures?: boolean } = {},
): ResolvedAbilityPlan {
  validatePackManifest(manifest)
  const rawRules = parseRawActauthRules(abilityDir, manifest)
  if (!manifest.pack) {
    return {
      toolFiles: manifest.tools ?? [],
      hookFiles: manifest.hooks ?? [],
      skillDirs: manifest.skills ?? [],
      rules: finalizeActauthRules(rawRules, {}, false),
      env: manifest.env ?? [],
      config: {},
    }
  }

  const pack = manifest.pack
  const featureById = new Map(pack.features.map((f) => [f.id, f]))
  let enabledFeatures: string[]
  if (options.features !== undefined) {
    const unknown = options.features.filter((id) => !featureById.has(id))
    if (unknown.length && !options.lenientFeatures) {
      throw new AbilityManifestError(`Pack '${manifest.name}' has no feature named ${unknown.join(', ')}.`)
    }
    const chosenSet = new Set(options.features.filter((id) => featureById.has(id)))
    enabledFeatures = pack.features.map((f) => f.id).filter((id) => chosenSet.has(id))
  } else {
    enabledFeatures = pack.features.filter((f) => f.defaultEnabled !== false).map((f) => f.id)
  }
  if (enabledFeatures.length === 0) {
    throw new AbilityManifestError(`Choose at least one feature of '${manifest.name}', or remove it instead.`)
  }
  const enabledObjs = enabledFeatures.map((id) => featureById.get(id)!)

  // Validate packConfig strictly against declared non-secret configFields so
  // secrets or typos can never silently enter .loopengine-abilities.json.
  const allDeclaredKeys = new Set<string>([
    ...(pack.configFields ?? []).map((f) => f.key),
    ...pack.features.flatMap((f) => (f.configFields ?? []).map((cf) => cf.key)),
  ])
  const provided = options.packConfig ?? {}
  if (!options.lenientFeatures) {
    for (const [key, value] of Object.entries(provided)) {
      if (value !== undefined && !allDeclaredKeys.has(key)) {
        throw new AbilityManifestError(`Unknown pack config key '${key}' for '${manifest.name}' — secrets belong in agent .env, not pack config.`)
      }
    }
  }

  const activeFields: AbilityPackConfigField[] = [
    ...(pack.configFields ?? []),
    ...enabledObjs.flatMap((f) => f.configFields ?? []),
  ]
  const resolvedConfig: Record<string, string | number | boolean> = {}
  for (const field of activeFields) {
    const raw = provided[field.key] !== undefined ? provided[field.key] : field.default
    if (raw === undefined) {
      if (field.required) {
        throw new AbilityManifestError(`Pack '${manifest.name}' requires config field '${field.key}' (${field.label}).`)
      }
      continue
    }
    if (field.type === 'number') {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) {
        throw new AbilityManifestError(`Pack '${manifest.name}' config field '${field.key}' must be a finite number.`)
      }
      if (field.min !== undefined && raw < field.min) {
        throw new AbilityManifestError(`Pack '${manifest.name}' config field '${field.key}' must be at least ${field.min}.`)
      }
      if (field.max !== undefined && raw > field.max) {
        throw new AbilityManifestError(`Pack '${manifest.name}' config field '${field.key}' must be at most ${field.max}.`)
      }
      resolvedConfig[field.key] = raw
    } else if (field.type === 'boolean') {
      if (typeof raw !== 'boolean') {
        throw new AbilityManifestError(`Pack '${manifest.name}' config field '${field.key}' must be a boolean.`)
      }
      resolvedConfig[field.key] = raw
    } else if (field.type === 'select') {
      if (typeof raw !== 'string' || !field.options?.includes(raw)) {
        throw new AbilityManifestError(`Pack '${manifest.name}' config field '${field.key}' must be one of: ${(field.options ?? []).join(', ')}.`)
      }
      resolvedConfig[field.key] = raw
    } else {
      if (typeof raw !== 'string') {
        throw new AbilityManifestError(`Pack '${manifest.name}' config field '${field.key}' must be a string.`)
      }
      resolvedConfig[field.key] = raw
    }
  }

  const claimedTools = new Set(pack.features.flatMap((f) => f.tools ?? []))
  const enabledTools = new Set(enabledObjs.flatMap((f) => f.tools ?? []))
  const allTools = dedupeStrings([...(manifest.tools ?? []), ...claimedTools])
  const toolFiles = allTools.filter((t) => !claimedTools.has(t) || enabledTools.has(t))

  const claimedHooks = new Set(pack.features.flatMap((f) => f.hooks ?? []))
  const enabledHooks = new Set(enabledObjs.flatMap((f) => f.hooks ?? []))
  const allHooks = dedupeStrings([...(manifest.hooks ?? []), ...claimedHooks])
  const hookFiles = allHooks.filter((h) => !claimedHooks.has(h) || enabledHooks.has(h))

  const claimedSkills = new Set(pack.features.flatMap((f) => f.skills ?? []))
  const enabledSkills = new Set(enabledObjs.flatMap((f) => f.skills ?? []))
  const allSkills = dedupeStrings([...(manifest.skills ?? []), ...claimedSkills])
  const skillDirs = allSkills.filter((s) => !claimedSkills.has(s) || enabledSkills.has(s))

  const claimedRuleNames = new Set(pack.features.flatMap((f) => f.actauthRules ?? []))
  const enabledRuleNames = new Set(enabledObjs.flatMap((f) => f.actauthRules ?? []))
  const selectedRawRules = rawRules.filter((r) => !claimedRuleNames.has(r.name) || enabledRuleNames.has(r.name))
  const rules = finalizeActauthRules(selectedRawRules, resolvedConfig, true)

  const claimedEnv = new Set(pack.features.flatMap((f) => f.env ?? []))
  const enabledEnv = new Set(enabledObjs.flatMap((f) => f.env ?? []))
  const env = (manifest.env ?? []).filter((e) => !claimedEnv.has(e.name) || enabledEnv.has(e.name))

  return {
    toolFiles,
    hookFiles,
    skillDirs,
    rules,
    env,
    packRecord: { enabledFeatures, config: resolvedConfig, ...(manifest.pack?.sandbox ? { sandbox: true as const } : {}) },
    config: resolvedConfig,
  }
}

// ---- hooks/index.ts patching (mirrors web/http-tool-admin.ts's addToolToIndex) ----

const HOOKS_INDEX_SHAPE = /export const hooks: AgentHooks\[\] = \[([^\]]*)\]/

/** Refuses before anything is written when hooks/index.ts exists but isn't
 * the generated "export const hooks: AgentHooks[] = [...]" list (a hand-
 * written object export, say): finding out halfway through would leave
 * tool files written and nothing recorded. */
function assertHooksIndexWritable(hooksDir: string, adding: number): void {
  if (adding === 0) return
  const indexPath = join(hooksDir, 'index.ts')
  if (existsSync(indexPath) && !HOOKS_INDEX_SHAPE.test(readFileSync(indexPath, 'utf8'))) {
    throw new AbilityManifestError(`${indexPath} doesn't match the expected "export const hooks: AgentHooks[] = [...]" shape, so this ability's hooks can't be added to it. Change it to that shape (or wire the hooks by hand), then try again.`)
  }
}

/** The same pre-check for tools/index.ts: a hand-shaped one is refused
 * before any tool file is written. */
function assertToolsIndexWritable(toolsDir: string, adding: number): void {
  if (adding === 0) return
  const indexPath = join(toolsDir, 'index.ts')
  if (existsSync(indexPath) && !/export const tools: ToolDefinition\[\] = \[([^\]]*)\]/.test(readFileSync(indexPath, 'utf8'))) {
    throw new AbilityManifestError(`${indexPath} doesn't match the expected "export const tools: ToolDefinition[] = [...]" shape, so this ability's tools can't be added to it. Change it to that shape (or wire the tools by hand), then try again.`)
  }
}

function addHookToIndex(hooksIndexPath: string, hookFileName: string, importSpecifier: string, arrayExpression: string = importSpecifier): void {
  const source = readFileSync(hooksIndexPath, 'utf8')
  const arrayMatch = source.match(/export const hooks: AgentHooks\[\] = \[([^\]]*)\]/)
  if (!arrayMatch) {
    throw new AbilityManifestError(`${hooksIndexPath} doesn't match the expected "export const hooks: AgentHooks[] = [...]" shape — wire this hook by hand instead.`)
  }
  const arrayEntries = arrayMatch[1]
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean)
  if (arrayEntries.includes(arrayExpression)) return

  const importLine = `import { ${importSpecifier} } from './${hookFileName}.js'\n`
  const lastImportMatch = [...source.matchAll(/^import .+\n/gm)].pop()
  const insertAt = lastImportMatch ? lastImportMatch.index! + lastImportMatch[0].length : 0
  const withImport = source.slice(0, insertAt) + importLine + source.slice(insertAt)

  const newEntries = [...arrayEntries, arrayExpression].join(', ')
  const withEntry = withImport.replace(/export const hooks: AgentHooks\[\] = \[([^\]]*)\]/, `export const hooks: AgentHooks[] = [${newEntries}]`)
  writeFileSync(hooksIndexPath, withEntry)
}

function removeHookFromIndex(hooksIndexPath: string, hookFileName: string, arrayExpression: string): void {
  if (!existsSync(hooksIndexPath)) return
  let source = readFileSync(hooksIndexPath, 'utf8')
  const importLineRe = new RegExp(`^import \\{ [^}]+ \\} from '\\./${hookFileName}\\.js'\\n`, 'm')
  source = source.replace(importLineRe, '')

  const arrayMatch = source.match(/export const hooks: AgentHooks\[\] = \[([^\]]*)\]/)
  if (!arrayMatch) return

  const remainingEntries = arrayMatch[1]
    .split(',')
    .map((e) => e.trim())
    .filter((e) => e && e !== arrayExpression)
  const withEntry = source.replace(/export const hooks: AgentHooks\[\] = \[([^\]]*)\]/, `export const hooks: AgentHooks[] = [${remainingEntries.join(', ')}]`)
  writeFileSync(hooksIndexPath, withEntry)
}

function writeHookFileAndIndex(
  abilityDir: string,
  hooksDir: string,
  hookFile: string,
  installedHookName: string,
  contentHashes: Record<string, string>,
): void {
  mkdirSync(hooksDir, { recursive: true })
  const indexPath = join(hooksDir, 'index.ts')
  const bareHookName = basename(hookFile, '.ts')
  const code = readFileSync(resolveInsideAbility(abilityDir, hookFile, 'hook'), 'utf8')
  const destPath = join(hooksDir, `${installedHookName}.ts`)
  writeFileSync(destPath, code)
  contentHashes[`hooks/${installedHookName}.ts`] = sha256(code)

  const sourceExportName = toCamelCase(bareHookName)
  const namespaced = installedHookName !== bareHookName
  const arrayExpression = namespaced ? toCamelCase(installedHookName) : sourceExportName
  const importSpecifier = namespaced ? `${sourceExportName} as ${arrayExpression}` : sourceExportName

  if (existsSync(indexPath)) {
    addHookToIndex(indexPath, installedHookName, importSpecifier, arrayExpression)
  } else {
    writeFileSync(
      indexPath,
      `import type { AgentHooks } from 'loopengine'\nimport { ${importSpecifier} } from './${installedHookName}.js'\n\nexport const hooks: AgentHooks[] = [${arrayExpression}]\n`,
    )
  }
}

function writeToolFileAndIndex(
  abilityDir: string,
  toolsDir: string,
  toolFile: string,
  installedToolName: string,
  contentHashes: Record<string, string>,
): void {
  mkdirSync(toolsDir, { recursive: true })
  const indexPath = join(toolsDir, 'index.ts')
  const bareToolName = basename(toolFile, '.ts')
  const code = readFileSync(resolveInsideAbility(abilityDir, toolFile, 'tool'), 'utf8')
  const destPath = join(toolsDir, `${installedToolName}.ts`)
  writeFileSync(destPath, code)
  contentHashes[`tools/${installedToolName}.ts`] = sha256(code)

  const sourceExportName = toCamelCase(bareToolName)
  const namespaced = installedToolName !== bareToolName
  const arrayExpression = namespaced ? toCamelCase(installedToolName) : sourceExportName
  const importSpecifier = namespaced ? `${sourceExportName} as ${arrayExpression}Source` : sourceExportName
  const preamble = namespaced ? `const ${arrayExpression}: ToolDefinition = { ...${arrayExpression}Source, name: '${installedToolName}' }` : undefined

  if (existsSync(indexPath)) {
    addToolToIndex(indexPath, installedToolName, importSpecifier, arrayExpression, preamble)
  } else {
    const preambleBlock = preamble ? `${preamble}\n\n` : ''
    writeFileSync(
      indexPath,
      `import type { ToolDefinition } from 'loopengine'\nimport { ${importSpecifier} } from './${installedToolName}.js'\n\n${preambleBlock}export const tools: ToolDefinition[] = [${arrayExpression}]\n`,
    )
  }
}

function copySkillDirWithPackRender(
  abilityDir: string,
  skillsDirPath: string,
  skillDir: string,
  skillId: string,
  isPack: boolean,
  config: Record<string, string | number | boolean>,
  contentHashes: Record<string, string>,
): void {
  const srcPath = resolveInsideAbility(abilityDir, skillDir, 'skill')
  const destPath = join(skillsDirPath, skillId)
  mkdirSync(dirname(destPath), { recursive: true })
  cpSync(srcPath, destPath, { recursive: true })
  const skillMdPath = join(destPath, 'SKILL.md')
  if (existsSync(skillMdPath)) {
    let md = readFileSync(skillMdPath, 'utf8')
    if (isPack) {
      md = renderTemplateText(md, config)
      writeFileSync(skillMdPath, md)
    }
    contentHashes[`skills/${skillId}/SKILL.md`] = sha256(md)
  }
  const evalsPath = join(destPath, 'evals.json')
  if (existsSync(evalsPath)) {
    contentHashes[`skills/${skillId}/evals.json`] = sha256(readFileSync(evalsPath, 'utf8'))
  }
}

function isSkillDirDirty(agentRoot: string, skillId: string, contentHashes: Record<string, string>): string | undefined {
  const skillMdRel = `skills/${skillId}/SKILL.md`
  if (isDirty(join(agentRoot, skillMdRel), contentHashes[skillMdRel])) return skillMdRel
  const evalsRel = `skills/${skillId}/evals.json`
  const evalsPath = join(agentRoot, evalsRel)
  if (existsSync(evalsPath) && isDirty(evalsPath, contentHashes[evalsRel])) return evalsRel
  return undefined
}

// ---- Install ----

function resolveMcp(manifest: AbilityManifest): InstalledMcpRecord {
  try {
    return resolveMcpManifest(manifest.name, manifest.mcp)
  } catch (err) {
    if (err instanceof McpManifestError) throw new AbilityManifestError(err.message)
    throw err
  }
}

/** Installs `spec` (anything `npm pack` accepts) for `agentName`:
 * writes each manifest-listed tool file and patches tools/index.ts
 * (reusing addToolToIndex exactly as web/http-tool-admin.ts's own
 * createHttpTool does), copies each skill directory verbatim (a raw
 * cpSync, not skills-admin.ts's writeSkill — that regenerates
 * frontmatter from scratch and can't carry an ability's own
 * frontmatter/assets), and appends each actauth rule (addActauthRule).
 *
 * Deliberately does *not* attempt a live in-memory registry splice the
 * way adapters/http.ts's own handleHttpToolPost does for an
 * admin-created tool — that works there because the HTTP request
 * creating the tool runs *inside the same process* as the already-running
 * server, so updateAgent's mutation is visible to every later request in
 * that same process immediately. `add-ability` is a separate, one-off
 * CLI process with no connection to whatever server might be running
 * elsewhere — even a successful getEntry/updateAgent call here would
 * only mutate *this* CLI invocation's own throwaway registry, then
 * vanish the moment the process exits, having done nothing to the real
 * running server. (Confirmed live: this used to import
 * core/agent-registry.js, whose own discoverAgents does a top-level
 * directory scan relative to *its own compiled file's location* —
 * inside node_modules/loopengine when this runs there, not the
 * consuming project's real agents/ at all, throwing ENOENT immediately.)
 * Same reason add-agent/add-subagent above don't attempt this either —
 * a new tool becomes active the same way a new agent does: the next
 * request under `serve`, or automatically under `npx loopengine dev`'s
 * file watcher once tools/index.ts's own edit is picked up.
 *
 * All-or-nothing: every collision check below runs, and the whole
 * install is refused, before a single file is written. */
/** For an ability that takes its tools from an MCP server: which of its
 * server tools this agent gets (by the server's names), and each one's
 * permission when it shouldn't be the ability's default. An app's ability
 * (made from its server, listing every tool) given no choice gets just
 * its read-only tools, those it allows by default. */
export interface McpToolChoice {
  mcpTools?: string[]
  mcpDecisions?: Record<string, 'allow' | 'ask' | 'deny'>
}

/** For a file-based ability package: which of its tools this agent gets
 * (by bare tool name, without `.ts`), and optional per-tool permission
 * overrides (`allow` | `ask` | `deny`). Omitting `tools` installs all tools. */
export interface AbilityToolChoice {
  tools?: string[]
  toolDecisions?: Record<string, 'allow' | 'ask' | 'deny'>
}

export interface PackInstallChoice {
  /** Feature ids to enable when installing a Pack ability; omitted uses
   * every feature with `defaultEnabled !== false`. */
  features?: string[]
  /** Non-secret configuration values matching the Pack's `configFields`. */
  packConfig?: Record<string, unknown>
}

export async function installAbility(
  agentName: string,
  spec: string,
  options: FetchOptions & McpToolChoice & AbilityToolChoice & PackInstallChoice = {},
): Promise<{ installed: string[]; dependencies: string[] }> {
  // A public ability only if LoopEngine publishes it (core/official-abilities.ts).
  assertOfficialAbility(spec)
  const fetch = options.fetchAbilityDir ?? fetchAbilityDir
  const abilityDir = fetch(spec)
  const manifest = readManifest(abilityDir)
  checkLoopengineVersion(manifest, options.installedLoopengineRange)

  const provenance = readProvenance(agentName)
  if (provenance[manifest.name]) {
    throw new AbilityAlreadyInstalledError(`Ability '${manifest.name}' is already installed for '${agentName}' — use upgrade-ability instead.`)
  }

  const plan = resolveAbilityPlan(abilityDir, manifest, {
    features: options.features,
    packConfig: options.packConfig,
  })
  let toolFiles = plan.toolFiles
  const hookFiles = plan.hookFiles
  const skillDirs = plan.skillDirs
  let rules = plan.rules.map((r) => ({ ...r }))
  let selectedTools: string[] | undefined

  if (options.tools !== undefined && toolFiles.length > 0) {
    const allBare = toolFiles.map((f) => basename(f, '.ts'))
    const requested = Array.from(new Set(options.tools))
    if (!requested.length) {
      throw new AbilityManifestError(`Choose at least one of ${manifest.name}'s tools.`)
    }
    const unknown = requested.filter((t) => !allBare.includes(t))
    if (unknown.length) {
      throw new AbilityManifestError(`${manifest.name} has no tool named ${unknown.join(', ')}.`)
    }
    const chosenSet = new Set(requested)
    const droppedSet = new Set(allBare.filter((t) => !chosenSet.has(t)))
    toolFiles = toolFiles.filter((f) => chosenSet.has(basename(f, '.ts')))
    rules = rules.filter((r) => !droppedSet.has(r.tool))
    if (toolFiles.length < allBare.length) {
      selectedTools = toolFiles.map((f) => basename(f, '.ts'))
    }
  }

  const toolsDir = join(agentDir(agentName), 'tools')
  const hooksDir = join(agentDir(agentName), 'hooks')
  const skillsDirPath = join(agentDir(agentName), 'skills')

  // Collision checks — refuse the whole install before writing anything,
  // same "refuse rather than guess" rule HttpToolExistsError/
  // HttpToolIndexShapeError already enforce for a single admin-created
  // tool, just applied ability-wide.
  const toolNames: string[] = []
  const plannedTools = new Set<string>()
  for (const toolFile of toolFiles) {
    const srcToolPath = resolveInsideAbility(abilityDir, toolFile, 'tool')
    if (!existsSync(srcToolPath)) {
      throw new AbilityManifestError(`Manifest references tool file '${toolFile}', which doesn't exist in the ability.`)
    }
    const bareToolName = basename(toolFile, '.ts')
    if (!TOOL_NAME_PATTERN.test(bareToolName)) {
      throw new AbilityManifestError(`Tool file '${toolFile}' doesn't name a valid tool (must be lowercase snake_case).`)
    }
    // The bare name if it's free; otherwise namespace under this
    // ability's own name rather than refusing the install outright —
    // see namespacedToolName's own doc comment for why this still
    // leaves both tools genuinely callable, unlike a same-named actauth
    // rule (below), which has no such option.
    const installedToolName =
      existsSync(join(toolsDir, `${bareToolName}.ts`)) || plannedTools.has(bareToolName)
        ? namespacedToolName(manifest.name, bareToolName)
        : bareToolName
    if (existsSync(join(toolsDir, `${installedToolName}.ts`)) || plannedTools.has(installedToolName)) {
      throw new AbilityCollisionError(`agents/${agentName}/tools/${installedToolName}.ts already exists.`)
    }
    plannedTools.add(installedToolName)
    toolNames.push(installedToolName)
  }

  if (options.toolDecisions && toolFiles.length > 0) {
    const bareToInstalled = new Map(toolFiles.map((f, i) => [basename(f, '.ts'), toolNames[i]!]))
    for (const [bare, decision] of Object.entries(options.toolDecisions)) {
      const installedTool = bareToInstalled.get(bare)
      if (!installedTool) continue
      const matching = rules.filter((r) => r.tool === bare || r.tool === installedTool)
      if (matching.length) {
        for (const r of matching) {
          r.tool = installedTool
          r.decision = decision
        }
      } else {
        rules.push({ name: appRuleName(manifest.name, installedTool), scope: '*/*', tool: installedTool, decision })
      }
    }
  }

  const hookNames: string[] = []
  const plannedHooks = new Set<string>()
  for (const hookFile of hookFiles) {
    const srcHookPath = resolveInsideAbility(abilityDir, hookFile, 'hook')
    if (!existsSync(srcHookPath)) {
      throw new AbilityManifestError(`Manifest references hook file '${hookFile}', which doesn't exist in the ability.`)
    }
    const bareHookName = basename(hookFile, '.ts')
    if (!TOOL_NAME_PATTERN.test(bareHookName)) {
      throw new AbilityManifestError(`Hook file '${hookFile}' doesn't name a valid hook (must be lowercase snake_case).`)
    }
    const installedHookName =
      existsSync(join(hooksDir, `${bareHookName}.ts`)) || plannedHooks.has(bareHookName)
        ? namespacedToolName(manifest.name, bareHookName)
        : bareHookName
    if (existsSync(join(hooksDir, `${installedHookName}.ts`)) || plannedHooks.has(installedHookName)) {
      throw new AbilityCollisionError(`agents/${agentName}/hooks/${installedHookName}.ts already exists.`)
    }
    plannedHooks.add(installedHookName)
    hookNames.push(installedHookName)
  }

  const mcp = manifest.mcp === undefined ? undefined : resolveMcp(manifest)
  if (mcp) {
    const mappedToolsFromChoice =
      options.mcpTools ??
      (options.tools !== undefined
        ? options.tools
            .map((t) => mcp.tools.find((mt) => mt.remote === t || mt.name === t)?.remote ?? t)
        : undefined)
    const chosen = mappedToolsFromChoice ?? ((manifest as { generatedFrom?: unknown }).generatedFrom ? mcp.tools.filter((t) => rules.some((r) => r.tool === t.name && r.decision === 'allow')).map((t) => t.remote) : undefined)
    if (chosen) {
      const unknown = chosen.filter((r) => !mcp.tools.some((t) => t.remote === r))
      if (unknown.length) throw new AbilityManifestError(`${manifest.name} has no tool named ${unknown.join(', ')}.`)
      const dropped = new Set(mcp.tools.filter((t) => !chosen.includes(t.remote)).map((t) => t.name))
      mcp.tools = mcp.tools.filter((t) => chosen.includes(t.remote))
      if (!mcp.tools.length) throw new AbilityManifestError(`Choose at least one of ${manifest.name}'s tools.`)
      rules = rules.filter((r) => !dropped.has(r.tool))
    }
    const mergedMcpDecisions = { ...(options.toolDecisions ?? {}), ...(options.mcpDecisions ?? {}) }
    for (const [key, decision] of Object.entries(mergedMcpDecisions)) {
      const tool = mcp.tools.find((t) => t.remote === key || t.name === key)
      if (!tool) continue
      const rule = rules.find((r) => r.tool === tool.name)
      if (rule) rule.decision = decision
      else rules.push({ name: appRuleName(manifest.name, tool.name), scope: '*/*', tool: tool.name, decision })
    }
    // No namespacing fallback here, unlike tool files: the ability's own
    // actauth rules name these tools, so a renamed tool would silently
    // lose its rule.
    const taken = new Set([...toolNames, ...Object.values(provenance).flatMap((r) => r.mcp?.tools.map((t) => t.name) ?? [])])
    for (const tool of mcp.tools) {
      if (taken.has(tool.name) || existsSync(join(toolsDir, `${tool.name}.ts`))) {
        throw new AbilityCollisionError(`Agent '${agentName}' already has a tool named '${tool.name}'.`)
      }
    }
  }
  const skillIds: string[] = []
  const plannedSkills = new Set<string>()
  for (const skillDir of skillDirs) {
    const srcSkillPath = resolveInsideAbility(abilityDir, skillDir, 'skill')
    if (!existsSync(srcSkillPath)) {
      throw new AbilityManifestError(`Manifest references skill directory '${skillDir}', which doesn't exist in the ability.`)
    }
    const bareSkillId = basename(skillDir)
    if (!SKILL_ID_PATTERN.test(bareSkillId)) {
      throw new AbilityManifestError(`Skill directory '${skillDir}' doesn't name a valid skill id (must be lowercase, hyphen-separated).`)
    }
    // The bare id if it's free; otherwise namespace under this ability's
    // own name rather than refusing the install outright — see
    // namespacedSkillId's own doc comment for why this is safe to do
    // (skills, unlike tools, don't need a single global namespace).
    const installedSkillId =
      existsSync(join(skillsDirPath, bareSkillId)) || plannedSkills.has(bareSkillId)
        ? namespacedSkillId(manifest.name, bareSkillId)
        : bareSkillId
    if (existsSync(join(skillsDirPath, installedSkillId)) || plannedSkills.has(installedSkillId)) {
      throw new AbilityCollisionError(`agents/${agentName}/skills/${installedSkillId}/ already exists.`)
    }
    plannedSkills.add(installedSkillId)
    skillIds.push(installedSkillId)
  }
  const existingRuleNames = new Set(readActauthConfig(agentName).rules.map((r) => r.name))
  const ruleNames: string[] = []
  for (const rule of rules) {
    // The bare name if it's free; otherwise namespace under this
    // ability's own name rather than refusing the install outright —
    // see namespacedRuleName's own doc comment for why this is safe
    // (a rule's `name` is an addressing key, not something `actauth`'s
    // own resolution logic reads).
    const installedRuleName = existingRuleNames.has(rule.name) ? namespacedRuleName(manifest.name, rule.name) : rule.name
    if (existingRuleNames.has(installedRuleName)) {
      throw new AbilityCollisionError(`An actauth rule named '${installedRuleName}' already exists for '${agentName}'.`)
    }
    existingRuleNames.add(installedRuleName)
    ruleNames.push(installedRuleName)
  }

  assertToolsIndexWritable(toolsDir, toolFiles.length)
  assertHooksIndexWritable(hooksDir, hookFiles.length)
  const contentHashes: Record<string, string> = {}

  // Write tool files and patch tools/index.ts — pure filesystem
  // operations, no dynamic import and no registry interaction (see this
  // function's own doc comment for why: a CLI process can't live-splice
  // into a separate, already-running server).
  for (const [i, toolFile] of toolFiles.entries()) {
    writeToolFileAndIndex(abilityDir, toolsDir, toolFile, toolNames[i], contentHashes)
  }

  // Write hook files and patch hooks/index.ts (same pattern as tools/).
  for (const [i, hookFile] of hookFiles.entries()) {
    writeHookFileAndIndex(abilityDir, hooksDir, hookFile, hookNames[i], contentHashes)
  }

  // Copy skill directories verbatim (rendering non-secret Pack config
  // placeholders inside SKILL.md when installing a Pack).
  for (const [i, skillDir] of skillDirs.entries()) {
    copySkillDirWithPackRender(abilityDir, skillsDirPath, skillDir, skillIds[i], Boolean(plan.packRecord), plan.config, contentHashes)
  }

  // Append actauth rules — ruleNames[i] is rules[i]'s already-resolved
  // installed name (bare, or namespaced under this ability's own name if
  // the bare name collided — computed once, above, not recomputed here,
  // so this loop can't disagree with the collision check that already
  // ran against it, same reasoning the skills-copy loop above follows).
  for (const [i, rule] of rules.entries()) {
    addActauthRule(agentName, { ...rule, name: ruleNames[i] })
  }

  provenance[manifest.name] = {
    version: manifest.version,
    spec,
    tools: toolNames,
    ...(selectedTools ? { selectedTools } : {}),
    ...(hookNames.length > 0 ? { hooks: hookNames } : {}),
    ...(mcp ? { mcp } : {}),
    skills: skillIds,
    actauthRules: ruleNames,
    env: plan.env,
    ...(plan.packRecord ? { pack: plan.packRecord } : {}),
    dependencies: manifest.dependencies ?? [],
    contentHashes,
  }
  writeProvenance(agentName, provenance)
  if (mcp) clearMcpSchemaCache(agentDir(agentName), manifest.name)

  return {
    installed: [
      ...toolNames.map((n) => `tools/${n}.ts`),
      ...hookNames.map((n) => `hooks/${n}.ts`),
      ...(mcp?.tools.map((t) => `mcp:${t.name}`) ?? []),
      ...skillIds.map((id) => `skills/${id}/`),
      ...ruleNames.map((n) => `actauth:${n}`),
    ],
    dependencies: manifest.dependencies ?? [],
  }
}

// ---- Upgrade ----

// git merge-file's own exit code *is* its conflict count (0 = clean),
// not a pass/fail signal — same distinction create-loopengine's own
// threeWayMerge already documents. Operates on a disposable scratch
// copy, never the real project file directly.
function mergeFile(mine: string, base: string, theirs: string): { merged: string; conflicted: boolean } {
  const scratchDir = mkdtempSync(join(tmpdir(), 'loopengine-ability-merge-'))
  const minePath = join(scratchDir, 'mine')
  const basePath = join(scratchDir, 'base')
  const theirsPath = join(scratchDir, 'theirs')
  writeFileSync(minePath, mine)
  writeFileSync(basePath, base)
  writeFileSync(theirsPath, theirs)

  let conflicted = false
  try {
    execFileSync('git', ['merge-file', '--diff3', '-L', 'mine', '-L', 'base', '-L', 'latest', minePath, basePath, theirsPath], { stdio: 'pipe' })
  } catch (err) {
    if (err && typeof err === 'object' && 'status' in err && typeof (err as { status: unknown }).status === 'number') {
      conflicted = true
    } else {
      throw new Error(`git merge-file failed — is git installed and on PATH? (${err instanceof Error ? err.message : String(err)})`)
    }
  }
  const merged = readFileSync(minePath, 'utf8')
  rmSync(scratchDir, { recursive: true, force: true })
  return { merged, conflicted }
}

export interface UpgradeFileResult {
  path: string
  /** added/removed: a rule the new version adds, or a tool file it no
   * longer has (e.g. once its tools come from an MCP server). */
  status: 'updated' | 'unchanged' | 'conflict' | 'added' | 'removed'
}

// A git+ssh/git+https/git: URL, a plain https: tarball URL, or a local
// file:/relative/absolute path all already pin to exact, immutable
// content on their own (a #committish, or the file/tarball's own
// content) — appending "@version" to one of these doesn't select an
// older version the way it does for a registry specifier, it corrupts
// the spec. Confirmed live: `npm pack 'git+file://...#v1.0.0@1.0.0'`
// fails outright ("The git reference could not be found... pathspec
// 'v1.0.0@1.0.0'"), it doesn't fall back to resolving just the tag.
const PINNED_SPEC = /^(git\+|git:|github:|gitlab:|bitbucket:|https?:|file:|\.\.?\/|\/)/

/** What to fetch to reconstruct the exact content that was installed or
 * last upgraded to, for use as the three-way merge's `base` — as
 * distinct from `spec`, which is what the *new* content resolves to.
 * A plain registry specifier (bare or scoped name, with or without its
 * own "@version") is repinned to `version` — the manifest's own
 * declared version at that install/upgrade, which is what actually got
 * written to disk, regardless of whether the range originally given
 * would still resolve there today. A git/file/URL spec is returned
 * as-is — see PINNED_SPEC's own doc comment for why appending "@version"
 * to one of those breaks instead of pinning. `recordedSpec` is only
 * absent for an ability installed before InstalledAbilityRecord.spec
 * existed; falling back to `abilityName` there reproduces this
 * function's own old (buggy for a git/file install) behavior exactly —
 * no worse than before, and only for an ability that hasn't upgraded
 * since. */
function oldContentSpec(recordedSpec: string | undefined, abilityName: string, version: string): string {
  const base = recordedSpec ?? abilityName
  if (PINNED_SPEC.test(base)) return base
  // Strip any version/tag the spec already carries (a scoped name's own
  // leading '@' isn't this — only a second '@' after the name is) before
  // repinning, so re-upgrading an already-version-pinned install doesn't
  // produce a doubled-up "name@1.0.0@1.0.0".
  const bareName = base.startsWith('@') ? `@${base.slice(1).split('@')[0]}` : base.split('@')[0]
  return `${bareName}@${version}`
}

/** What Upgrade fetches when it isn't given a spec: the place the
 * ability was installed from. A workspace copy (file:), a git source or
 * a URL is fetched from there again; a registry name gets its latest
 * version. Before this, a bare name was always used, which fetched a
 * private ability from public npm (or was refused there as unofficial). */
function upgradeSpec(recordedSpec: string | undefined, abilityName: string): string {
  if (!recordedSpec) return abilityName
  if (PINNED_SPEC.test(recordedSpec)) return recordedSpec
  return recordedSpec.startsWith('@') ? `@${recordedSpec.slice(1).split('@')[0]}` : recordedSpec.split('@')[0]!
}

/** Upgrades an already-installed ability to whatever `spec` (defaulting
 * to where it was installed from, see upgradeSpec) currently resolves to. Tool and skill
 * files get a real three-way merge (mine = current file, possibly
 * hand-edited since install; base = the version recorded at
 * install/last-upgrade, refetched via oldContentSpec; theirs = newly
 * fetched) — identical technique to `create-loopengine upgrade`, just
 * applied to ability-managed files instead of template files. actauth
 * rules upgrade per-rule instead: the target actauth.yml holds rules
 * from other abilities and hand-written ones too, so there's no coherent
 * "whole file" base/theirs to merge — a rule unchanged since install
 * updates cleanly; a hand-edited one is left alone and reported as a
 * conflict rather than overwritten. */
export async function upgradeAbility(
  agentName: string,
  abilityName: string,
  options: FetchOptions & { spec?: string; /** A Pack's settings to change or add (one the new version requires, say), over those already set. */ packConfig?: Record<string, unknown> } = {},
): Promise<{ files: UpgradeFileResult[] }> {
  const fetch = options.fetchAbilityDir ?? fetchAbilityDir
  const provenance = readProvenance(agentName)
  const record = provenance[abilityName]
  if (!record) {
    throw new AbilityNotInstalledError(`Ability '${abilityName}' isn't installed for '${agentName}'.`)
  }
  const spec = options.spec ?? upgradeSpec(record.spec, abilityName)
  // New code is fetched: the same check as an install.
  assertOfficialAbility(spec)

  const oldDir = fetch(oldContentSpec(record.spec, abilityName, record.version))
  const newDir = fetch(spec)
  const oldManifest = readManifest(oldDir)
  const newManifest = readManifest(newDir)
  checkLoopengineVersion(newManifest, options.installedLoopengineRange)
  // The old content can't always be fetched again: a workspace copy is
  // replaced in place when it's updated, and a git source without a ref
  // gives today's files. Then the files as installed stand in for the
  // old version: a file unchanged since install takes the new version,
  // an edited one is left alone and reported as a conflict.
  const oldIsInstalled = oldManifest.version === record.version
  const baseFor = (minePath: string, recorded: string | undefined, fetched: string): string | null => {
    if (oldIsInstalled) return fetched
    return isDirty(minePath, recorded) ? null : readFileSync(minePath, 'utf8')
  }

  const oldPlan = resolveAbilityPlan(
    oldDir,
    oldManifest,
    record.pack ? { features: record.pack.enabledFeatures, packConfig: record.pack.config, lenientFeatures: true } : {},
  )
  const newPlan = resolveAbilityPlan(
    newDir,
    newManifest,
    record.pack ? { features: record.pack.enabledFeatures, packConfig: { ...record.pack.config, ...(options.packConfig ?? {}) }, lenientFeatures: true } : {},
  )

  assertHooksIndexWritable(
    join(agentDir(agentName), 'hooks'),
    newPlan.hookFiles.filter((f) => !(record.hooks ?? []).some((n) => matchesInstalledToolName(abilityName, f, n))).length,
  )
  const results: UpgradeFileResult[] = []
  const newContentHashes: Record<string, string> = { ...record.contentHashes }
  const remainingTools: string[] = []

  for (const toolName of record.tools) {
    const relPath = `tools/${toolName}.ts`
    // matchesInstalledToolName, not a bare basename(f, '.ts') === toolName
    // comparison — toolName may be namespaced (see namespacedToolName),
    // and "<ability>__" isn't a structural separator safe to strip back
    // off textually the way a skill id's "/" is.
    const oldFile = oldPlan.toolFiles.find((f) => matchesInstalledToolName(abilityName, f, toolName))
    const newFile = newPlan.toolFiles.find((f) => matchesInstalledToolName(abilityName, f, toolName))
    // The new version no longer has this tool file (its tools may now come
    // from an MCP server): an unedited copy goes, an edited one stays.
    if (!newFile) {
      const minePath = join(agentDir(agentName), relPath)
      if (isDirty(minePath, record.contentHashes[relPath])) {
        remainingTools.push(toolName)
        results.push({ path: relPath, status: 'conflict' })
        continue
      }
      rmSync(minePath, { force: true })
      removeToolFromIndex(join(agentDir(agentName), 'tools', 'index.ts'), toolName, toCamelCase(toolName))
      delete newContentHashes[relPath]
      results.push({ path: relPath, status: 'removed' })
      continue
    }
    remainingTools.push(toolName)
    if (!oldFile && oldIsInstalled) {
      results.push({ path: relPath, status: 'unchanged' })
      continue
    }
    const minePath = join(agentDir(agentName), relPath)
    if (!existsSync(minePath)) {
      results.push({ path: relPath, status: 'unchanged' })
      continue
    }
    const theirs = readFileSync(resolveInsideAbility(newDir, newFile, 'tool'), 'utf8')
    const base = baseFor(minePath, record.contentHashes[relPath], oldFile ? readFileSync(resolveInsideAbility(oldDir, oldFile, 'tool'), 'utf8') : theirs)
    if (base === null) {
      results.push({ path: relPath, status: readFileSync(minePath, 'utf8') === theirs ? 'unchanged' : 'conflict' })
      continue
    }
    if (base === theirs) {
      results.push({ path: relPath, status: 'unchanged' })
      continue
    }
    const { merged, conflicted } = mergeFile(readFileSync(minePath, 'utf8'), base, theirs)
    writeFileSync(minePath, merged)
    if (!conflicted) newContentHashes[relPath] = sha256(merged)
    results.push({ path: relPath, status: conflicted ? 'conflict' : 'updated' })
  }

  // Upgrade hooks (exact mirror of tools: 3-way merge, dirty-safe drop, and new hook additions).
  const remainingHooks: string[] = []
  const hooksDir = join(agentDir(agentName), 'hooks')
  for (const hookName of record.hooks ?? []) {
    const relPath = `hooks/${hookName}.ts`
    const oldFile = oldPlan.hookFiles.find((f) => matchesInstalledToolName(abilityName, f, hookName))
    const newFile = newPlan.hookFiles.find((f) => matchesInstalledToolName(abilityName, f, hookName))
    if (!newFile) {
      const minePath = join(agentDir(agentName), relPath)
      if (isDirty(minePath, record.contentHashes[relPath])) {
        remainingHooks.push(hookName)
        results.push({ path: relPath, status: 'conflict' })
        continue
      }
      rmSync(minePath, { force: true })
      removeHookFromIndex(join(hooksDir, 'index.ts'), hookName, toCamelCase(hookName))
      delete newContentHashes[relPath]
      results.push({ path: relPath, status: 'removed' })
      continue
    }
    remainingHooks.push(hookName)
    if (!oldFile && oldIsInstalled) {
      results.push({ path: relPath, status: 'unchanged' })
      continue
    }
    const minePath = join(agentDir(agentName), relPath)
    if (!existsSync(minePath)) {
      results.push({ path: relPath, status: 'unchanged' })
      continue
    }
    const theirs = readFileSync(resolveInsideAbility(newDir, newFile, 'hook'), 'utf8')
    const base = baseFor(minePath, record.contentHashes[relPath], oldFile ? readFileSync(resolveInsideAbility(oldDir, oldFile, 'hook'), 'utf8') : theirs)
    if (base === null) {
      results.push({ path: relPath, status: readFileSync(minePath, 'utf8') === theirs ? 'unchanged' : 'conflict' })
      continue
    }
    if (base === theirs) {
      results.push({ path: relPath, status: 'unchanged' })
      continue
    }
    const { merged, conflicted } = mergeFile(readFileSync(minePath, 'utf8'), base, theirs)
    writeFileSync(minePath, merged)
    if (!conflicted) newContentHashes[relPath] = sha256(merged)
    results.push({ path: relPath, status: conflicted ? 'conflict' : 'updated' })
  }
  for (const newHookFile of newPlan.hookFiles) {
    if ((record.hooks ?? []).some((name) => matchesInstalledToolName(abilityName, newHookFile, name))) continue
    const bareHookName = basename(newHookFile, '.ts')
    // A new hook that can't be added is reported, never skipped quietly:
    // it may be the guard the new version relies on.
    if (!TOOL_NAME_PATTERN.test(bareHookName)) {
      results.push({ path: `hooks/${bareHookName}.ts`, status: 'conflict' })
      continue
    }
    const installedHookName = existsSync(join(hooksDir, `${bareHookName}.ts`)) ? namespacedToolName(abilityName, bareHookName) : bareHookName
    if (existsSync(join(hooksDir, `${installedHookName}.ts`))) {
      results.push({ path: `hooks/${installedHookName}.ts`, status: 'conflict' })
      continue
    }
    writeHookFileAndIndex(newDir, hooksDir, newHookFile, installedHookName, newContentHashes)
    remainingHooks.push(installedHookName)
    results.push({ path: `hooks/${installedHookName}.ts`, status: 'added' })
  }

  for (const skillId of record.skills) {
    const relPath = `skills/${skillId}/SKILL.md`
    // basename(skillId), not skillId itself — a namespaced install
    // ("<abilityName>/<skillId>") still has to match against the
    // manifest's own bare skill dir names, which never carry the
    // namespace (that's only ever added at install time, on collision).
    const bareSkillId = basename(skillId)
    const oldSkillDir = oldPlan.skillDirs.find((s) => basename(s) === bareSkillId)
    const newSkillDir = newPlan.skillDirs.find((s) => basename(s) === bareSkillId)
    const oldFile = oldSkillDir ? join(resolveInsideAbility(oldDir, oldSkillDir, 'skill'), 'SKILL.md') : null
    const newFile = newSkillDir ? join(resolveInsideAbility(newDir, newSkillDir, 'skill'), 'SKILL.md') : null
    const minePath = join(agentDir(agentName), relPath)
    if (!newFile || !existsSync(newFile) || !existsSync(minePath) || (oldIsInstalled && (!oldFile || !existsSync(oldFile)))) {
      results.push({ path: relPath, status: 'unchanged' })
      continue
    }
    const rawTheirs = readFileSync(newFile, 'utf8')
    const theirs = newPlan.packRecord ? renderTemplateText(rawTheirs, newPlan.config) : rawTheirs
    const rawBase = oldFile && existsSync(oldFile) ? readFileSync(oldFile, 'utf8') : rawTheirs
    const renderedOld = oldPlan.packRecord ? renderTemplateText(rawBase, oldPlan.config) : rawBase
    const base = baseFor(minePath, record.contentHashes[relPath], oldFile && existsSync(oldFile) ? renderedOld : theirs)
    if (base === null) {
      results.push({ path: relPath, status: readFileSync(minePath, 'utf8') === theirs ? 'unchanged' : 'conflict' })
      continue
    }
    if (base === theirs) {
      results.push({ path: relPath, status: 'unchanged' })
      continue
    }
    const { merged, conflicted } = mergeFile(readFileSync(minePath, 'utf8'), base, theirs)
    writeFileSync(minePath, merged)
    if (!conflicted) newContentHashes[relPath] = sha256(merged)
    results.push({ path: relPath, status: conflicted ? 'conflict' : 'updated' })
  }

  const oldRules = oldPlan.rules
  const newRules = newPlan.rules
  const currentRules = new Map(readActauthConfig(agentName).rules.map((r) => [r.name, r]))
  const droppedRules = new Set<string>()
  for (const ruleName of record.actauthRules) {
    // matchesInstalledRuleName, not a bare r.name === ruleName comparison
    // — ruleName may be namespaced (see namespacedRuleName), and the
    // freshly re-parsed old/new manifests only ever carry the bare name.
    const oldRule = oldRules.find((r) => matchesInstalledRuleName(abilityName, r.name, ruleName))
    const newRule = newRules.find((r) => matchesInstalledRuleName(abilityName, r.name, ruleName))
    const current = currentRules.get(ruleName)
    const path = `actauth:${ruleName}`
    // Without the installed version's rules, a hand-edited permission
    // can't be told from one the new version changed: it's left alone.
    if (!oldIsInstalled) {
      const differs = !!newRule && !!current && !rulesEqual(current, newRule)
      results.push({ path, status: differs ? 'conflict' : 'unchanged' })
      continue
    }
    if (oldRule && !newRule && current && rulesEqual(current, oldRule)) {
      // The new version (or its enabled features) no longer has this rule:
      // it goes, so a permission doesn't outlive what it was for. A
      // hand-edited one stays, reported as a conflict.
      removeActauthRule(agentName, ruleName)
      droppedRules.add(ruleName)
      results.push({ path, status: 'removed' })
      continue
    }
    if (oldRule && !newRule && current) {
      results.push({ path, status: 'conflict' })
      continue
    }
    if (!oldRule || !newRule || !current) {
      results.push({ path, status: 'unchanged' })
      continue
    }
    const unchangedSinceInstall = rulesEqual(current, oldRule)
    if (!unchangedSinceInstall) {
      results.push({ path, status: 'conflict' })
      continue
    }
    if (rulesEqual(oldRule, newRule)) {
      results.push({ path, status: 'unchanged' })
      continue
    }
    updateActauthRule(agentName, ruleName, {
      scope: newRule.scope,
      tool: newRule.tool,
      decision: newRule.decision,
      when: newRule.when ?? null,
    })
    results.push({ path, status: 'updated' })
  }
  // Rules the new version adds (for tools it adds) are installed, unless
  // the agent already has a rule for that tool (for unconditional rules)
  // or the operator explicitly opted out of that tool via selectedTools.
  const actauthRules = record.actauthRules.filter((name) => !droppedRules.has(name))
  const newManifestBareTools = new Set(newPlan.toolFiles.map((f) => basename(f, '.ts')))
  const selectedToolSet = record.selectedTools ? new Set(record.selectedTools) : null
  for (const rule of newRules) {
    if (selectedToolSet && newManifestBareTools.has(rule.tool) && !selectedToolSet.has(rule.tool)) continue
    if (record.actauthRules.some((name) => matchesInstalledRuleName(abilityName, rule.name, name))) continue
    const rules = readActauthConfig(agentName).rules
    if (!rule.when && rules.some((r) => r.tool === rule.tool && !r.when)) continue
    const taken = new Set(rules.map((r) => r.name))
    const name = taken.has(rule.name) ? namespacedRuleName(abilityName, rule.name) : rule.name
    if (taken.has(name)) continue
    addActauthRule(agentName, { ...rule, name })
    actauthRules.push(name)
    results.push({ path: `actauth:${name}`, status: 'added' })
  }

  // An MCP ability's tools are data, not files, so there's nothing to
  // merge: they take the new version's server and tool list as-is.
  const { mcp: _oldMcp, hooks: _oldHooks, pack: _oldPack, ...rest } = record
  const newMcp = newManifest.mcp === undefined ? undefined : resolveMcp(newManifest)
  for (const tool of newMcp?.tools ?? []) results.push({ path: `mcp:${tool.name}`, status: record.mcp?.tools.some((t) => t.name === tool.name && t.remote === tool.remote) ? 'unchanged' : 'updated' })
  provenance[abilityName] = {
    ...rest,
    ...(newMcp ? { mcp: newMcp } : {}),
    ...(remainingHooks.length > 0 ? { hooks: remainingHooks } : {}),
    ...(newPlan.packRecord ? { pack: newPlan.packRecord } : {}),
    tools: remainingTools,
    actauthRules,
    version: newManifest.version,
    spec,
    contentHashes: newContentHashes,
    env: newPlan.env,
    dependencies: newManifest.dependencies ?? record.dependencies,
  }
  writeProvenance(agentName, provenance)
  if (record.mcp || newMcp) clearMcpSchemaCache(agentDir(agentName), abilityName)

  return { files: results }
}

// ---- An agent's Pack configuration ----

export interface ConfigurePackResult {
  added: string[]
  removed: string[]
  updated: string[]
  refused: string[]
  /** True when `.ts` tool or hook files were added/removed on disk (server
   * should reload code); false when only config/actauth/SKILL.md changed. */
  codeChanged: boolean
}

export type ConfigureAbilityToolsResult = ConfigurePackResult

/** Updates which tools (and their permissions) are installed on `agentName`
 * for an already-installed file-based ability package — mirrors MCP apps'
 * per-tool picker so operators can add/remove individual ability tools after
 * install without uninstalling the whole ability. */
export async function configureAbilityTools(
  agentName: string,
  abilityName: string,
  options: FetchOptions & {
    tools: string[]
    toolDecisions?: Record<string, 'allow' | 'ask' | 'deny'>
    force?: boolean
  },
): Promise<ConfigureAbilityToolsResult> {
  const provenance = readProvenance(agentName)
  const record = provenance[abilityName]
  if (!record) {
    throw new AbilityNotInstalledError(`Ability '${abilityName}' isn't installed for '${agentName}'.`)
  }
  const source = resolvePackSourceDir(record, abilityName, options)
  try {
    const abilityDir = source.dir
    const manifest = readManifest(abilityDir)
    const plan = resolveAbilityPlan(
      abilityDir,
      manifest,
      record.pack ? { features: record.pack.enabledFeatures, packConfig: record.pack.config, lenientFeatures: true } : {},
    )
    const allBare = plan.toolFiles.map((f) => basename(f, '.ts'))
    const requested = Array.from(new Set(options.tools))
    if (!requested.length) {
      throw new AbilityManifestError(`Choose at least one of ${abilityName}'s tools, or remove the ability instead.`)
    }
    const unknown = requested.filter((t) => !allBare.includes(t))
    if (unknown.length) {
      throw new AbilityManifestError(`${abilityName} has no tool named ${unknown.join(', ')}.`)
    }
    const chosenSet = new Set(requested)
    const agentRoot = agentDir(agentName)
    const toolsDir = join(agentRoot, 'tools')
    const force = options.force === true

    const toolsToAdd: Array<{ file: string; bare: string; installedName: string }> = []
    const plannedTools = new Set<string>()
    for (const toolFile of plan.toolFiles) {
      const bare = basename(toolFile, '.ts')
      if (!chosenSet.has(bare)) continue
      if (record.tools.some((n) => matchesInstalledToolName(abilityName, toolFile, n))) continue
      const srcPath = resolveInsideAbility(abilityDir, toolFile, 'tool')
      if (!existsSync(srcPath)) throw new AbilityManifestError(`Manifest references tool file '${toolFile}', which doesn't exist in the ability.`)
      if (!TOOL_NAME_PATTERN.test(bare)) throw new AbilityManifestError(`Tool file '${toolFile}' doesn't name a valid tool.`)
      const installedName = existsSync(join(toolsDir, `${bare}.ts`)) || plannedTools.has(bare) ? namespacedToolName(abilityName, bare) : bare
      if (existsSync(join(toolsDir, `${installedName}.ts`)) || plannedTools.has(installedName)) {
        throw new AbilityCollisionError(`agents/${agentName}/tools/${installedName}.ts already exists.`)
      }
      plannedTools.add(installedName)
      toolsToAdd.push({ file: toolFile, bare, installedName })
    }

    assertToolsIndexWritable(toolsDir, toolsToAdd.length)

    const added: string[] = []
    const removed: string[] = []
    const updated: string[] = []
    const refused: string[] = []
    let codeChanged = false
    const contentHashes: Record<string, string> = { ...record.contentHashes }

    const remainingTools: string[] = []
    const droppedInstalledNames = new Set<string>()
    const droppedBareNames = new Set<string>()
    for (const toolName of record.tools) {
      const matchedFile = plan.toolFiles.find((f) => matchesInstalledToolName(abilityName, f, toolName))
      const bare = matchedFile ? basename(matchedFile, '.ts') : toolName
      if (chosenSet.has(bare)) {
        remainingTools.push(toolName)
        continue
      }
      const relPath = `tools/${toolName}.ts`
      const fullPath = join(agentRoot, relPath)
      if (!force && isDirty(fullPath, contentHashes[relPath])) {
        refused.push(relPath)
        remainingTools.push(toolName)
        continue
      }
      rmSync(fullPath, { force: true })
      removeToolFromIndex(join(toolsDir, 'index.ts'), toolName, toCamelCase(toolName))
      delete contentHashes[relPath]
      removed.push(relPath)
      droppedInstalledNames.add(toolName)
      droppedBareNames.add(bare)
      codeChanged = true
    }

    const bareToInstalled = new Map<string, string>()
    for (const toolName of remainingTools) {
      const matchedFile = plan.toolFiles.find((f) => matchesInstalledToolName(abilityName, f, toolName))
      if (matchedFile) bareToInstalled.set(basename(matchedFile, '.ts'), toolName)
    }

    for (const item of toolsToAdd) {
      writeToolFileAndIndex(abilityDir, toolsDir, item.file, item.installedName, contentHashes)
      remainingTools.push(item.installedName)
      bareToInstalled.set(item.bare, item.installedName)
      added.push(`tools/${item.installedName}.ts`)
      codeChanged = true
    }

    // Update actauth rules: remove rules owned by this ability for dropped tools,
    // add rules for newly added tools, and apply per-tool decision overrides.
    const currentActauth = readActauthConfig(agentName).rules
    const currentByName = new Map(currentActauth.map((r) => [r.name, r]))
    const remainingRuleNames: string[] = []
    for (const ruleName of record.actauthRules) {
      const cur = currentByName.get(ruleName)
      if (cur && (droppedInstalledNames.has(cur.tool) || droppedBareNames.has(cur.tool))) {
        removeActauthRule(agentName, ruleName)
        removed.push(`actauth:${ruleName}`)
        continue
      }
      remainingRuleNames.push(ruleName)
    }

    const takenRuleNames = new Set(readActauthConfig(agentName).rules.map((r) => r.name))
    const decisions = options.toolDecisions ?? {}
    for (const item of toolsToAdd) {
      const shippedRules = plan.rules.filter((r) => r.tool === item.bare)
      const override = decisions[item.bare]
      if (shippedRules.length) {
        for (const sr of shippedRules) {
          const ruleName = takenRuleNames.has(sr.name) ? namespacedRuleName(abilityName, sr.name) : sr.name
          if (takenRuleNames.has(ruleName)) continue
          addActauthRule(agentName, { ...sr, name: ruleName, tool: item.installedName, ...(override ? { decision: override } : {}) })
          takenRuleNames.add(ruleName)
          remainingRuleNames.push(ruleName)
          added.push(`actauth:${ruleName}`)
        }
      } else if (override) {
        const baseName = appRuleName(abilityName, item.installedName)
        const ruleName = takenRuleNames.has(baseName) ? namespacedRuleName(abilityName, baseName) : baseName
        if (!takenRuleNames.has(ruleName)) {
          addActauthRule(agentName, { name: ruleName, scope: '*/*', tool: item.installedName, decision: override })
          takenRuleNames.add(ruleName)
          remainingRuleNames.push(ruleName)
          added.push(`actauth:${ruleName}`)
        }
      }
    }

    // Apply decision changes on kept tools
    const latestRules = readActauthConfig(agentName).rules
    for (const [bare, decision] of Object.entries(decisions)) {
      if (toolsToAdd.some((t) => t.bare === bare)) continue
      const installedName = bareToInstalled.get(bare)
      if (!installedName) continue
      const owned = latestRules.find((r) => remainingRuleNames.includes(r.name) && r.tool === installedName && !r.when)
        ?? latestRules.find((r) => r.tool === installedName && !r.when)
      if (owned) {
        if (owned.decision !== decision) {
          updateActauthRule(agentName, owned.name, {
            scope: owned.scope,
            tool: owned.tool,
            decision,
            when: owned.when ?? null,
          })
          updated.push(`actauth:${owned.name}`)
        }
      } else {
        const baseName = appRuleName(abilityName, installedName)
        const ruleName = takenRuleNames.has(baseName) ? namespacedRuleName(abilityName, baseName) : baseName
        if (!takenRuleNames.has(ruleName)) {
          addActauthRule(agentName, { name: ruleName, scope: '*/*', tool: installedName, decision })
          takenRuleNames.add(ruleName)
          remainingRuleNames.push(ruleName)
          added.push(`actauth:${ruleName}`)
        }
      }
    }

    const finalSelected = allBare.filter((b) => bareToInstalled.has(b))
    const nextRecord: InstalledAbilityRecord = {
      ...record,
      tools: remainingTools,
      actauthRules: remainingRuleNames,
      contentHashes,
    }
    if (finalSelected.length < allBare.length) nextRecord.selectedTools = finalSelected
    else delete nextRecord.selectedTools
    provenance[abilityName] = nextRecord
    writeProvenance(agentName, provenance)

    return { added, removed, updated, refused, codeChanged }
  } finally {
    source.cleanup()
  }
}

/** The installed version's own files, to change a Pack's features or
 * settings from: the version recorded at install (oldContentSpec), never
 * whatever the spec resolves to today, so toggling a feature can't pull
 * in a newer release's tools, hooks or rules. `cleanup` removes a fetched
 * copy. */
function resolvePackSourceDir(record: InstalledAbilityRecord, abilityName: string, options: FetchOptions): { dir: string; cleanup: () => void } {
  const spec = oldContentSpec(record.spec, abilityName, record.version)
  if (options.fetchAbilityDir) return { dir: options.fetchAbilityDir(spec), cleanup: () => {} }
  if (record.spec?.startsWith('file:')) {
    const localDir = resolve(process.cwd(), record.spec.slice('file:'.length))
    if (existsSync(join(localDir, 'loopengine.ability.json'))) return { dir: localDir, cleanup: () => {} }
  }
  assertOfficialAbility(spec)
  const dir = fetchAbilityDir(spec)
  return { dir, cleanup: () => rmSync(dirname(dir), { recursive: true, force: true }) }
}

/** Updates an installed Pack ability's enabled features and/or non-secret
 * config values (e.g. toggling `refunds` or raising `refundAutoLimit`).
 * Reuses the exact same collision checks, dirty-file protection, and
 * provenance tracking as install/upgrade/remove. */
export async function configureAbilityPack(
  agentName: string,
  abilityName: string,
  options: FetchOptions & { features?: string[]; config?: Record<string, unknown>; force?: boolean } = {},
): Promise<ConfigurePackResult> {
  const record = readProvenance(agentName)[abilityName]
  if (!record?.pack) {
    throw new AbilityNotInstalledError(`Ability '${abilityName}' isn't installed as a Pack for '${agentName}'.`)
  }
  const source = resolvePackSourceDir(record, abilityName, options)
  try {
    return await configurePackFrom(source.dir, agentName, abilityName, options)
  } finally {
    source.cleanup()
  }
}

async function configurePackFrom(
  abilityDir: string,
  agentName: string,
  abilityName: string,
  options: FetchOptions & { features?: string[]; config?: Record<string, unknown>; force?: boolean },
): Promise<ConfigurePackResult> {
  const provenance = readProvenance(agentName)
  const record = provenance[abilityName] as InstalledAbilityRecord & { pack: NonNullable<InstalledAbilityRecord['pack']> }
  const manifest = readManifest(abilityDir)
  if (!manifest.pack) {
    throw new AbilityManifestError(`Ability '${abilityName}' is no longer a Pack in its manifest.`)
  }
  if (manifest.version !== record.version) {
    throw new AbilityManifestError(`'${abilityName}' ${record.version} is installed, but its source now has ${manifest.version}: upgrade it first, then change its features or settings.`)
  }

  const oldPlan = resolveAbilityPlan(abilityDir, manifest, {
    features: record.pack.enabledFeatures,
    packConfig: record.pack.config,
    lenientFeatures: true,
  })
  const mergedConfigInput = { ...record.pack.config, ...(options.config ?? {}) }
  const newPlan = resolveAbilityPlan(abilityDir, manifest, {
    features: options.features ?? record.pack.enabledFeatures,
    packConfig: mergedConfigInput,
  })

  const agentRoot = agentDir(agentName)
  const toolsDir = join(agentRoot, 'tools')
  const hooksDir = join(agentRoot, 'hooks')
  const skillsDirPath = join(agentRoot, 'skills')
  const force = options.force === true

  // Pre-flight collision checks for newly added tools/hooks/skills/rules.
  const toolsToAdd: Array<{ file: string; installedName: string }> = []
  const plannedTools = new Set<string>()
  for (const toolFile of newPlan.toolFiles) {
    if (record.tools.some((n) => matchesInstalledToolName(abilityName, toolFile, n))) continue
    const srcPath = resolveInsideAbility(abilityDir, toolFile, 'tool')
    if (!existsSync(srcPath)) throw new AbilityManifestError(`Manifest references tool file '${toolFile}', which doesn't exist in the ability.`)
    const bare = basename(toolFile, '.ts')
    if (!TOOL_NAME_PATTERN.test(bare)) throw new AbilityManifestError(`Tool file '${toolFile}' doesn't name a valid tool.`)
    const installedName = existsSync(join(toolsDir, `${bare}.ts`)) || plannedTools.has(bare) ? namespacedToolName(abilityName, bare) : bare
    if (existsSync(join(toolsDir, `${installedName}.ts`)) || plannedTools.has(installedName)) {
      throw new AbilityCollisionError(`agents/${agentName}/tools/${installedName}.ts already exists.`)
    }
    plannedTools.add(installedName)
    toolsToAdd.push({ file: toolFile, installedName })
  }

  const hooksToAdd: Array<{ file: string; installedName: string }> = []
  const plannedHooks = new Set<string>()
  for (const hookFile of newPlan.hookFiles) {
    if ((record.hooks ?? []).some((n) => matchesInstalledToolName(abilityName, hookFile, n))) continue
    const srcPath = resolveInsideAbility(abilityDir, hookFile, 'hook')
    if (!existsSync(srcPath)) throw new AbilityManifestError(`Manifest references hook file '${hookFile}', which doesn't exist in the ability.`)
    const bare = basename(hookFile, '.ts')
    if (!TOOL_NAME_PATTERN.test(bare)) throw new AbilityManifestError(`Hook file '${hookFile}' doesn't name a valid hook.`)
    const installedName = existsSync(join(hooksDir, `${bare}.ts`)) || plannedHooks.has(bare) ? namespacedToolName(abilityName, bare) : bare
    if (existsSync(join(hooksDir, `${installedName}.ts`)) || plannedHooks.has(installedName)) {
      throw new AbilityCollisionError(`agents/${agentName}/hooks/${installedName}.ts already exists.`)
    }
    plannedHooks.add(installedName)
    hooksToAdd.push({ file: hookFile, installedName })
  }

  const skillsToAdd: Array<{ dir: string; installedId: string }> = []
  const plannedSkills = new Set<string>()
  for (const skillDir of newPlan.skillDirs) {
    const bare = basename(skillDir)
    if (record.skills.some((id) => basename(id) === bare)) continue
    const srcPath = resolveInsideAbility(abilityDir, skillDir, 'skill')
    if (!existsSync(srcPath)) throw new AbilityManifestError(`Manifest references skill directory '${skillDir}', which doesn't exist in the ability.`)
    if (!SKILL_ID_PATTERN.test(bare)) throw new AbilityManifestError(`Skill directory '${skillDir}' doesn't name a valid skill id.`)
    const installedId = existsSync(join(skillsDirPath, bare)) || plannedSkills.has(bare) ? namespacedSkillId(abilityName, bare) : bare
    if (existsSync(join(skillsDirPath, installedId)) || plannedSkills.has(installedId)) {
      throw new AbilityCollisionError(`agents/${agentName}/skills/${installedId}/ already exists.`)
    }
    plannedSkills.add(installedId)
    skillsToAdd.push({ dir: skillDir, installedId })
  }

  const existingActauthNames = new Set(readActauthConfig(agentName).rules.map((r) => r.name))
  const plannedRuleNames = new Set<string>()
  const rulesToAdd: Array<{ rule: ActauthRuleInput; index: number; installedName: string }> = []
  for (const [idx, rule] of newPlan.rules.entries()) {
    if (record.actauthRules.some((n) => matchesInstalledRuleName(abilityName, rule.name, n))) continue
    const installedName = existingActauthNames.has(rule.name) || plannedRuleNames.has(rule.name) ? namespacedRuleName(abilityName, rule.name) : rule.name
    if (existingActauthNames.has(installedName) || plannedRuleNames.has(installedName)) {
      throw new AbilityCollisionError(`An actauth rule named '${installedName}' already exists for '${agentName}'.`)
    }
    plannedRuleNames.add(installedName)
    rulesToAdd.push({ rule, index: idx, installedName })
  }

  assertToolsIndexWritable(toolsDir, toolsToAdd.length)
  assertHooksIndexWritable(hooksDir, hooksToAdd.length)
  const added: string[] = []
  const removed: string[] = []
  const updated: string[] = []
  const refused: string[] = []
  let codeChanged = false
  const contentHashes: Record<string, string> = { ...record.contentHashes }

  // 1. Tools: drop disabled features' tools, install newly enabled tools.
  const remainingTools: string[] = []
  for (const toolName of record.tools) {
    const stillWanted = newPlan.toolFiles.some((f) => matchesInstalledToolName(abilityName, f, toolName))
    if (stillWanted) {
      remainingTools.push(toolName)
      continue
    }
    const relPath = `tools/${toolName}.ts`
    const fullPath = join(agentRoot, relPath)
    if (!force && isDirty(fullPath, contentHashes[relPath])) {
      refused.push(relPath)
      remainingTools.push(toolName)
      continue
    }
    rmSync(fullPath, { force: true })
    removeToolFromIndex(join(toolsDir, 'index.ts'), toolName, toCamelCase(toolName))
    delete contentHashes[relPath]
    removed.push(relPath)
    codeChanged = true
  }
  for (const item of toolsToAdd) {
    writeToolFileAndIndex(abilityDir, toolsDir, item.file, item.installedName, contentHashes)
    remainingTools.push(item.installedName)
    added.push(`tools/${item.installedName}.ts`)
    codeChanged = true
  }

  // 2. Hooks: drop disabled features' hooks, install newly enabled hooks.
  const remainingHooks: string[] = []
  for (const hookName of record.hooks ?? []) {
    const stillWanted = newPlan.hookFiles.some((f) => matchesInstalledToolName(abilityName, f, hookName))
    if (stillWanted) {
      remainingHooks.push(hookName)
      continue
    }
    const relPath = `hooks/${hookName}.ts`
    const fullPath = join(agentRoot, relPath)
    if (!force && isDirty(fullPath, contentHashes[relPath])) {
      refused.push(relPath)
      remainingHooks.push(hookName)
      continue
    }
    rmSync(fullPath, { force: true })
    removeHookFromIndex(join(hooksDir, 'index.ts'), hookName, toCamelCase(hookName))
    delete contentHashes[relPath]
    removed.push(relPath)
    codeChanged = true
  }
  for (const item of hooksToAdd) {
    writeHookFileAndIndex(abilityDir, hooksDir, item.file, item.installedName, contentHashes)
    remainingHooks.push(item.installedName)
    added.push(`hooks/${item.installedName}.ts`)
    codeChanged = true
  }

  // 3. Skills: drop disabled features' skills, re-render clean retained SKILL.md on config changes, add new skills.
  const remainingSkills: string[] = []
  for (const skillId of record.skills) {
    const bare = basename(skillId)
    const matchedDir = newPlan.skillDirs.find((s) => basename(s) === bare)
    if (!matchedDir) {
      const dirtyRel = !force ? isSkillDirDirty(agentRoot, skillId, contentHashes) : undefined
      if (dirtyRel) {
        refused.push(dirtyRel)
        remainingSkills.push(skillId)
        continue
      }
      rmSync(join(skillsDirPath, skillId), { recursive: true, force: true })
      delete contentHashes[`skills/${skillId}/SKILL.md`]
      delete contentHashes[`skills/${skillId}/evals.json`]
      removed.push(`skills/${skillId}/`)
      if (skillId.includes('/')) {
        try {
          rmdirSync(join(skillsDirPath, dirname(skillId)))
        } catch {}
      }
      continue
    }
    remainingSkills.push(skillId)
    const srcMdPath = join(resolveInsideAbility(abilityDir, matchedDir, 'skill'), 'SKILL.md')
    const relPath = `skills/${skillId}/SKILL.md`
    const destMdPath = join(agentRoot, relPath)
    if (existsSync(srcMdPath) && existsSync(destMdPath)) {
      const nextMd = renderTemplateText(readFileSync(srcMdPath, 'utf8'), newPlan.config)
      const currentMd = readFileSync(destMdPath, 'utf8')
      if (nextMd !== currentMd) {
        if (!force && isDirty(destMdPath, contentHashes[relPath])) {
          refused.push(relPath)
        } else {
          writeFileSync(destMdPath, nextMd)
          contentHashes[relPath] = sha256(nextMd)
          updated.push(relPath)
        }
      }
    }
  }
  for (const item of skillsToAdd) {
    copySkillDirWithPackRender(abilityDir, skillsDirPath, item.dir, item.installedId, true, newPlan.config, contentHashes)
    remainingSkills.push(item.installedId)
    added.push(`skills/${item.installedId}/`)
  }

  // 4. Actauth rules: remove disabled/dropped rules, update changed rules, insert newly enabled rules preserving priority order.
  const currentRulesMap = new Map(readActauthConfig(agentName).rules.map((r) => [r.name, r]))
  const remainingRules: string[] = []
  const installedNameByBare = new Map<string, string>()

  for (const ruleName of record.actauthRules) {
    const oldRule = oldPlan.rules.find((r) => matchesInstalledRuleName(abilityName, r.name, ruleName))
    const newRule = newPlan.rules.find((r) => matchesInstalledRuleName(abilityName, r.name, ruleName))
    const current = currentRulesMap.get(ruleName)

    if (!newRule) {
      if (current && !force && oldRule && !rulesEqual(current, oldRule)) {
        refused.push(`actauth:${ruleName}`)
        remainingRules.push(ruleName)
        continue
      }
      try {
        removeActauthRule(agentName, ruleName)
        removed.push(`actauth:${ruleName}`)
      } catch {
        // Already hand-removed.
      }
      continue
    }

    remainingRules.push(ruleName)
    installedNameByBare.set(newRule.name, ruleName)
    if (current && !rulesEqual(current, newRule)) {
      if (!force && oldRule && !rulesEqual(current, oldRule)) {
        refused.push(`actauth:${ruleName}`)
      } else {
        updateActauthRule(agentName, ruleName, {
          scope: newRule.scope,
          tool: newRule.tool,
          decision: newRule.decision,
          when: newRule.when ?? null,
        })
        updated.push(`actauth:${ruleName}`)
      }
    }
  }

  // Insert newly enabled rules in reverse-aware order (or scanning forward for
  // the next already-present rule in `newPlan.rules`) so priority order from
  // actauth/rules.yml (e.g. deny cap -> allow auto-limit -> ask fallback) holds.
  for (const item of [...rulesToAdd].reverse()) {
    const activeNames = new Set(readActauthConfig(agentName).rules.map((r) => r.name))
    let before: string | undefined
    for (let j = item.index + 1; j < newPlan.rules.length; j++) {
      const candidate = installedNameByBare.get(newPlan.rules[j]!.name)
      if (candidate && activeNames.has(candidate)) {
        before = candidate
        break
      }
    }
    addActauthRule(agentName, { ...item.rule, name: item.installedName }, before ? { before } : {})
    installedNameByBare.set(item.rule.name, item.installedName)
    remainingRules.push(item.installedName)
    added.push(`actauth:${item.installedName}`)
  }

  const { hooks: _oldHooks, ...rest } = record
  provenance[abilityName] = {
    ...rest,
    tools: remainingTools,
    ...(remainingHooks.length > 0 ? { hooks: remainingHooks } : {}),
    skills: remainingSkills,
    actauthRules: remainingRules,
    env: newPlan.env,
    pack: newPlan.packRecord,
    contentHashes,
  }
  writeProvenance(agentName, provenance)

  return { added, removed, updated, refused, codeChanged }
}

// ---- An agent's MCP tools ----

/** Sets which of an MCP ability's server tools an agent has, and each
 * one's permission for that agent. `abilityDir` is the ability's folder
 * (an app's workspace copy), which lists every tool. A tool's permission
 * is its first rule in the agent's actauth.yml (an agent's own rule for a
 * tool is changed rather than shadowed); a tool with no rule gets the
 * ability's. Rules the ability added for tools taken away go with them. */
export function configureAgentMcpTools(agentName: string, abilityName: string, abilityDir: string, choice: { remote: string; decision: 'allow' | 'ask' | 'deny' }[]): { added: string[]; removed: string[]; changed: string[] } {
  const provenance = readProvenance(agentName)
  const record = provenance[abilityName]
  if (!record?.mcp) throw new AbilityNotInstalledError(`Ability '${abilityName}' isn't installed as an MCP ability for '${agentName}'.`)
  const manifest = readManifest(abilityDir)
  const all = resolveMcp(manifest)
  const unknown = choice.filter((c) => !all.tools.some((t) => t.remote === c.remote)).map((c) => c.remote)
  if (unknown.length) throw new AbilityManifestError(`${abilityName} has no tool named ${unknown.join(', ')}.`)
  const tools = all.tools.filter((t) => choice.some((c) => c.remote === t.remote))
  if (!tools.length) throw new AbilityManifestError(`Choose at least one of ${abilityName}'s tools, or remove it from the agent instead.`)

  const before = new Set(record.mcp.tools.map((t) => t.name))
  const after = new Set(tools.map((t) => t.name))
  const added = [...after].filter((t) => !before.has(t))
  const removed = [...before].filter((t) => !after.has(t))
  const changed: string[] = []
  const ruleNames = [...record.actauthRules]

  for (const name of record.actauthRules) {
    const rule = readActauthConfig(agentName).rules.find((r) => r.name === name)
    if (rule && removed.includes(rule.tool)) {
      try {
        removeActauthRule(agentName, name)
      } catch {}
      ruleNames.splice(ruleNames.indexOf(name), 1)
    }
  }
  for (const tool of tools) {
    const decision = choice.find((c) => c.remote === tool.remote)!.decision
    const current = readActauthConfig(agentName).rules
    const rule = current.find((r) => r.tool === tool.name)
    if (rule) {
      if (rule.decision !== decision) {
        updateActauthRule(agentName, rule.name, { scope: rule.scope, tool: rule.tool, decision })
        changed.push(tool.name)
      }
      continue
    }
    const taken = new Set(current.map((r) => r.name))
    let name = appRuleName(abilityName, tool.name)
    for (let i = 2; taken.has(name); i++) name = `${appRuleName(abilityName, tool.name)}-${i}`
    addActauthRule(agentName, { name, scope: '*/*', tool: tool.name, decision })
    ruleNames.push(name)
  }

  provenance[abilityName] = { ...record, mcp: { ...all, tools }, version: manifest.version, actauthRules: ruleNames }
  writeProvenance(agentName, provenance)
  clearMcpSchemaCache(agentDir(agentName), abilityName)
  return { added, removed, changed }
}

// ---- Remove ----

function isDirty(path: string, recordedHash: string | undefined): boolean {
  if (!existsSync(path)) return false
  if (!recordedHash) return true
  return sha256(readFileSync(path, 'utf8')) !== recordedHash
}

/** Removes an installed ability's tool and skill files, and its actauth
 * rules. A file whose content no longer matches the hash recorded at
 * install/last-upgrade is refused (reported in `refused`, left on disk)
 * unless `force` is passed — a concrete implementation of ABILITIES.md's
 * "refuses if any of them look hand-modified," cheaper than storing full
 * content or refetching the ability to diff. Does not patch
 * tools/index.ts to remove the now-dangling import — same "refuse
 * rather than guess a second time" doctrine addToolToIndex's own doc
 * comment already applies; a stale import surfaces as a clear build
 * error, not a silent break. */
export function removeAbility(agentName: string, abilityName: string, force = false): { removed: string[]; refused: string[] } {
  const provenance = readProvenance(agentName)
  const record = provenance[abilityName]
  if (!record) {
    throw new AbilityNotInstalledError(`Ability '${abilityName}' isn't installed for '${agentName}'.`)
  }

  const removed: string[] = []
  const refused: string[] = []
  const remainingTools: string[] = []
  const remainingHooks: string[] = []
  const remainingSkills: string[] = []

  const agentRoot = agentDir(agentName)
  const toolsIndexPath = join(agentRoot, 'tools', 'index.ts')
  for (const toolName of record.tools) {
    const relPath = `tools/${toolName}.ts`
    const fullPath = join(agentRoot, relPath)
    if (!force && isDirty(fullPath, record.contentHashes[relPath])) {
      refused.push(relPath)
      remainingTools.push(toolName)
      continue
    }
    rmSync(fullPath, { force: true })
    // Undoes installAbility's own addToolToIndex call — without this, a
    // deleted tool's import survives in tools/index.ts, and either fails
    // the next build (a dangling import to a file that no longer exists)
    // or, worse, silently duplicates on a later add-ability of the same
    // tool (addToolToIndex used to have no idempotence check at all —
    // now it does, but this is the actual fix: the stale entry shouldn't
    // be there to begin with).
    removeToolFromIndex(toolsIndexPath, toolName, toCamelCase(toolName))
    removed.push(relPath)
  }

  const hooksIndexPath = join(agentRoot, 'hooks', 'index.ts')
  for (const hookName of record.hooks ?? []) {
    const relPath = `hooks/${hookName}.ts`
    const fullPath = join(agentRoot, relPath)
    if (!force && isDirty(fullPath, record.contentHashes[relPath])) {
      refused.push(relPath)
      remainingHooks.push(hookName)
      continue
    }
    rmSync(fullPath, { force: true })
    removeHookFromIndex(hooksIndexPath, hookName, toCamelCase(hookName))
    removed.push(relPath)
  }

  for (const skillId of record.skills) {
    const dirtyRel = !force ? isSkillDirDirty(agentRoot, skillId, record.contentHashes) : undefined
    if (dirtyRel) {
      refused.push(dirtyRel)
      remainingSkills.push(skillId)
      continue
    }
    rmSync(join(agentRoot, 'skills', skillId), { recursive: true, force: true })
    removed.push(`skills/${skillId}/`)
    // A namespaced skillId ("<ability-name>/<id>", see namespacedSkillId)
    // leaves its own now-empty "<ability-name>/" namespace directory
    // behind — best-effort cleanup, not "refuse rather than guess": rmdir
    // itself already refuses (ENOTEMPTY) if another skill from this same
    // ability is still namespaced under it, which is exactly the case
    // this should leave alone.
    if (skillId.includes('/')) {
      try {
        rmdirSync(join(agentRoot, 'skills', dirname(skillId)))
      } catch {
        // Not empty, or already gone — either way, nothing to do.
      }
    }
  }

  for (const ruleName of record.actauthRules) {
    try {
      removeActauthRule(agentName, ruleName)
      removed.push(`actauth:${ruleName}`)
    } catch {
      // Already gone (hand-removed since install) — not a failure.
    }
  }

  // An MCP ability's tools have no files to be dirty, so they always go.
  for (const tool of record.mcp?.tools ?? []) removed.push(`mcp:${tool.name}`)

  if (refused.length === 0) {
    delete provenance[abilityName]
  } else {
    const { mcp: _mcp, hooks: _hooks, ...rest } = record
    provenance[abilityName] = {
      ...rest,
      tools: remainingTools,
      ...(remainingHooks.length > 0 ? { hooks: remainingHooks } : {}),
      skills: remainingSkills,
      actauthRules: [],
    }
  }
  writeProvenance(agentName, provenance)
  if (record.mcp) clearMcpSchemaCache(agentDir(agentName), abilityName)

  return { removed, refused }
}

// ---- Pack launch planning ----

export interface PreparePackLaunchOptions extends FetchOptions, PackInstallChoice {
  /** Optional explicit agent folder ID; overrides `pack.defaultAgent.name`. */
  agentName?: string
  /** Optional display name; overrides `pack.defaultAgent.displayName`. */
  displayName?: string
  /** Optional system prompt; overrides `pack.defaultAgent.systemPrompt`. */
  systemPrompt?: string
}

export interface PreparedPackLaunch {
  abilityDir: string
  manifest: AbilityManifest
  agentName: string
  displayName?: string
  systemPrompt?: string
  enabledFeatures: string[]
  config: Record<string, string | number | boolean>
  /** Removes any temporary directory created while fetching `spec`. Safe to call multiple times. */
  cleanup: () => void
}

function defaultAgentSlugFromPackage(pkgName: string): string {
  const base = pkgName.includes('/') ? pkgName.slice(pkgName.indexOf('/') + 1) : pkgName
  const stripped = base.replace(/^(lp|pack)-/, '') || base
  const slug = stripped
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug && SKILL_ID_PATTERN.test(slug) ? slug : 'pack-agent'
}

/** Fetches and validates a Pack ability *before* scaffolding a new agent so
 * invalid manifests, non-Pack specs, unknown features, bad config values, or
 * invalid agent IDs fail closed without touching `agents/`. Callers MUST
 * invoke `prepared.cleanup()` in a `finally` block. */
export async function preparePackLaunch(spec: string, options: PreparePackLaunchOptions = {}): Promise<PreparedPackLaunch> {
  assertOfficialAbility(spec)
  const ownedTemp = !options.fetchAbilityDir
  const abilityDir = options.fetchAbilityDir ? options.fetchAbilityDir(spec) : await fetchAbilityDirAsync(spec)
  let cleaned = false
  const cleanup = () => {
    if (!ownedTemp || cleaned) return
    cleaned = true
    rmSync(dirname(abilityDir), { recursive: true, force: true })
  }
  try {
    const manifest = readManifest(abilityDir)
    checkLoopengineVersion(manifest, options.installedLoopengineRange)
    if (!manifest.pack) {
      throw new AbilityManifestError(`'${manifest.name}' is not a Pack ability — only Packs can launch a new agent.`)
    }
    const plan = resolveAbilityPlan(abilityDir, manifest, {
      features: options.features,
      packConfig: options.packConfig,
    })
    const rawName = options.agentName?.trim() || manifest.pack.defaultAgent?.name || defaultAgentSlugFromPackage(manifest.name)
    if (!SKILL_ID_PATTERN.test(rawName)) {
      throw new AbilityManifestError(`Agent name '${rawName}' must be lowercase letters, digits, and hyphens (e.g. "shopify-support").`)
    }
    const displayName =
      options.displayName?.trim() ||
      (manifest.pack.defaultAgent?.displayName ? renderTemplateText(manifest.pack.defaultAgent.displayName, plan.config) : undefined)
    const systemPrompt =
      options.systemPrompt?.trim() ||
      (manifest.pack.defaultAgent?.systemPrompt ? renderTemplateText(manifest.pack.defaultAgent.systemPrompt, plan.config) : undefined)
    return {
      abilityDir,
      manifest,
      agentName: rawName,
      ...(displayName ? { displayName } : {}),
      ...(systemPrompt ? { systemPrompt } : {}),
      enabledFeatures: plan.packRecord!.enabledFeatures,
      config: plan.config,
      cleanup,
    }
  } catch (err) {
    cleanup()
    throw err
  }
}
