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
import { agentDir } from '../core/gateway-tools.js'
import { abilityFetchAuth } from '../core/ability-sources.js'
import { assertOfficialAbility } from '../core/official-abilities.js'
import type { EnvScope } from '../core/agent-env.js'
import { clearMcpSchemaCache, resolveMcpManifest, McpManifestError, type InstalledMcpRecord } from '../core/mcp-abilities.js'
import { appRuleName } from '../core/mcp-ability-generator.js'
import { addToolToIndex, removeToolFromIndex, toCamelCase } from '../web/http-tool-admin.js'
import { addActauthRule, updateActauthRule, removeActauthRule, readActauthConfig, type ActauthRuleInput } from '../web/actauth-admin.js'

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
  /** Tools served by an MCP server instead of tool files — see
   * core/mcp-abilities.ts's McpServerManifest. */
  mcp?: unknown
  skills?: string[]
  actauth?: string
  env?: AbilityEnvDecl[]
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
  /** An MCP ability's server and tools (core/mcp-abilities.ts loads
   * them at run time). Its tools have no files, so they aren't in
   * `tools`. */
  mcp?: InstalledMcpRecord
  skills: string[]
  actauthRules: string[]
  env: AbilityEnvDecl[]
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

  return { ...declared, name: pkgJson.name, version: pkgJson.version, dependencies }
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

function parseActauthRules(abilityDir: string, manifest: AbilityManifest): ActauthRuleInput[] {
  if (!manifest.actauth) return []
  const rulesPath = resolveInsideAbility(abilityDir, manifest.actauth, 'actauth')
  if (!existsSync(rulesPath)) {
    throw new AbilityManifestError(`Manifest references actauth file '${manifest.actauth}', which doesn't exist in the ability.`)
  }
  const parsed: unknown = parseYaml(readFileSync(rulesPath, 'utf8'))
  if (!Array.isArray(parsed)) {
    throw new AbilityManifestError(`'${manifest.actauth}' must be a YAML array of {name, scope, tool, decision} rules.`)
  }
  return parsed as ActauthRuleInput[]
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

export async function installAbility(agentName: string, spec: string, options: FetchOptions & McpToolChoice = {}): Promise<{ installed: string[]; dependencies: string[] }> {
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

  const toolFiles = manifest.tools ?? []
  const skillDirs = manifest.skills ?? []
  let rules = parseActauthRules(abilityDir, manifest)

  const toolsDir = join(agentDir(agentName), 'tools')
  const skillsDirPath = join(agentDir(agentName), 'skills')

  // Collision checks — refuse the whole install before writing anything,
  // same "refuse rather than guess" rule HttpToolExistsError/
  // HttpToolIndexShapeError already enforce for a single admin-created
  // tool, just applied ability-wide.
  const toolNames: string[] = []
  for (const toolFile of toolFiles) {
    const bareToolName = basename(toolFile, '.ts')
    if (!TOOL_NAME_PATTERN.test(bareToolName)) {
      throw new AbilityManifestError(`Tool file '${toolFile}' doesn't name a valid tool (must be lowercase snake_case).`)
    }
    // The bare name if it's free; otherwise namespace under this
    // ability's own name rather than refusing the install outright —
    // see namespacedToolName's own doc comment for why this still
    // leaves both tools genuinely callable, unlike a same-named actauth
    // rule (below), which has no such option.
    const installedToolName = existsSync(join(toolsDir, `${bareToolName}.ts`)) ? namespacedToolName(manifest.name, bareToolName) : bareToolName
    if (existsSync(join(toolsDir, `${installedToolName}.ts`))) {
      throw new AbilityCollisionError(`agents/${agentName}/tools/${installedToolName}.ts already exists.`)
    }
    toolNames.push(installedToolName)
  }
  const mcp = manifest.mcp === undefined ? undefined : resolveMcp(manifest)
  if (mcp) {
    const chosen = options.mcpTools ?? ((manifest as { generatedFrom?: unknown }).generatedFrom ? mcp.tools.filter((t) => rules.some((r) => r.tool === t.name && r.decision === 'allow')).map((t) => t.remote) : undefined)
    if (chosen) {
      const unknown = chosen.filter((r) => !mcp.tools.some((t) => t.remote === r))
      if (unknown.length) throw new AbilityManifestError(`${manifest.name} has no tool named ${unknown.join(', ')}.`)
      const dropped = new Set(mcp.tools.filter((t) => !chosen.includes(t.remote)).map((t) => t.name))
      mcp.tools = mcp.tools.filter((t) => chosen.includes(t.remote))
      if (!mcp.tools.length) throw new AbilityManifestError(`Choose at least one of ${manifest.name}'s tools.`)
      rules = rules.filter((r) => !dropped.has(r.tool))
    }
    for (const [remote, decision] of Object.entries(options.mcpDecisions ?? {})) {
      const tool = mcp.tools.find((t) => t.remote === remote)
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
  for (const skillDir of skillDirs) {
    const bareSkillId = basename(skillDir)
    if (!SKILL_ID_PATTERN.test(bareSkillId)) {
      throw new AbilityManifestError(`Skill directory '${skillDir}' doesn't name a valid skill id (must be lowercase, hyphen-separated).`)
    }
    // The bare id if it's free; otherwise namespace under this ability's
    // own name rather than refusing the install outright — see
    // namespacedSkillId's own doc comment for why this is safe to do
    // (skills, unlike tools, don't need a single global namespace).
    const installedSkillId = existsSync(join(skillsDirPath, bareSkillId)) ? namespacedSkillId(manifest.name, bareSkillId) : bareSkillId
    if (existsSync(join(skillsDirPath, installedSkillId))) {
      throw new AbilityCollisionError(`agents/${agentName}/skills/${installedSkillId}/ already exists.`)
    }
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
    ruleNames.push(installedRuleName)
  }

  const contentHashes: Record<string, string> = {}

  // Write tool files and patch tools/index.ts — pure filesystem
  // operations, no dynamic import and no registry interaction (see this
  // function's own doc comment for why: a CLI process can't live-splice
  // into a separate, already-running server).
  if (toolNames.length > 0) {
    mkdirSync(toolsDir, { recursive: true })
    const indexPath = join(toolsDir, 'index.ts')
    for (const [i, toolFile] of toolFiles.entries()) {
      const bareToolName = basename(toolFile, '.ts')
      const installedToolName = toolNames[i]
      const code = readFileSync(resolveInsideAbility(abilityDir, toolFile, 'tool'), 'utf8')
      const destPath = join(toolsDir, `${installedToolName}.ts`)
      writeFileSync(destPath, code)
      contentHashes[`tools/${installedToolName}.ts`] = sha256(code)

      // Plain case: the file's own export is imported and used as-is,
      // exactly as before. Namespaced case: the file's own internal
      // export name is untouched (still whatever the ability itself
      // authored — importing it under that same bare name from two
      // different abilities' files would be a duplicate top-level
      // identifier), so the import gets aliased, and a small wrapper
      // `const` overrides the actual model-facing `name` field, which
      // the JS identifier alone has no effect on. See addToolToIndex's
      // own doc comment for why `importSpecifier`/`arrayExpression` are
      // separate parameters.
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
  }

  // Copy skill directories verbatim — skillIds[i] is skillDirs[i]'s
  // already-resolved installed id (bare, or namespaced under this
  // ability's own name if the bare id collided — computed once, above,
  // not recomputed here, so this loop can't disagree with the collision
  // check that already ran against it).
  for (const [i, skillDir] of skillDirs.entries()) {
    const skillId = skillIds[i]
    const srcPath = resolveInsideAbility(abilityDir, skillDir, 'skill')
    const destPath = join(skillsDirPath, skillId)
    // dirname(destPath), not skillsDirPath — a namespaced skillId
    // ("<abilityName>/<skillId>") needs its own intermediate directory
    // created first; cpSync creates destPath itself but not necessarily
    // parents beyond that.
    mkdirSync(dirname(destPath), { recursive: true })
    cpSync(srcPath, destPath, { recursive: true })
    const skillMdPath = join(destPath, 'SKILL.md')
    if (existsSync(skillMdPath)) {
      contentHashes[`skills/${skillId}/SKILL.md`] = sha256(readFileSync(skillMdPath, 'utf8'))
    }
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
    ...(mcp ? { mcp } : {}),
    skills: skillIds,
    actauthRules: ruleNames,
    env: manifest.env ?? [],
    dependencies: manifest.dependencies ?? [],
    contentHashes,
  }
  writeProvenance(agentName, provenance)
  if (mcp) clearMcpSchemaCache(agentDir(agentName), manifest.name)

  return {
    installed: [
      ...toolNames.map((n) => `tools/${n}.ts`),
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
export async function upgradeAbility(agentName: string, abilityName: string, options: FetchOptions & { spec?: string } = {}): Promise<{ files: UpgradeFileResult[] }> {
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

  const results: UpgradeFileResult[] = []
  const newContentHashes: Record<string, string> = { ...record.contentHashes }
  const remainingTools: string[] = []

  for (const toolName of record.tools) {
    const relPath = `tools/${toolName}.ts`
    // matchesInstalledToolName, not a bare basename(f, '.ts') === toolName
    // comparison — toolName may be namespaced (see namespacedToolName),
    // and "<ability>__" isn't a structural separator safe to strip back
    // off textually the way a skill id's "/" is.
    const oldFile = (oldManifest.tools ?? []).find((f) => matchesInstalledToolName(abilityName, f, toolName))
    const newFile = (newManifest.tools ?? []).find((f) => matchesInstalledToolName(abilityName, f, toolName))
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
    const theirs = readFileSync(join(newDir, newFile), 'utf8')
    const base = baseFor(minePath, record.contentHashes[relPath], oldFile ? readFileSync(join(oldDir, oldFile), 'utf8') : theirs)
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

  for (const skillId of record.skills) {
    const relPath = `skills/${skillId}/SKILL.md`
    // basename(skillId), not skillId itself — a namespaced install
    // ("<abilityName>/<skillId>") still has to match against the
    // manifest's own bare skill dir names, which never carry the
    // namespace (that's only ever added at install time, on collision).
    const bareSkillId = basename(skillId)
    const oldSkillDir = (oldManifest.skills ?? []).find((s) => basename(s) === bareSkillId)
    const newSkillDir = (newManifest.skills ?? []).find((s) => basename(s) === bareSkillId)
    const oldFile = oldSkillDir ? join(oldDir, oldSkillDir, 'SKILL.md') : null
    const newFile = newSkillDir ? join(newDir, newSkillDir, 'SKILL.md') : null
    const minePath = join(agentDir(agentName), relPath)
    if (!newFile || !existsSync(newFile) || !existsSync(minePath) || (oldIsInstalled && (!oldFile || !existsSync(oldFile)))) {
      results.push({ path: relPath, status: 'unchanged' })
      continue
    }
    const theirs = readFileSync(newFile, 'utf8')
    const base = baseFor(minePath, record.contentHashes[relPath], oldFile && existsSync(oldFile) ? readFileSync(oldFile, 'utf8') : theirs)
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

  const oldRules = parseActauthRules(oldDir, oldManifest)
  const newRules = parseActauthRules(newDir, newManifest)
  const currentRules = new Map(readActauthConfig(agentName).rules.map((r) => [r.name, r]))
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
      const differs = !!newRule && !!current && (current.scope !== newRule.scope || current.tool !== newRule.tool || current.decision !== newRule.decision)
      results.push({ path, status: differs ? 'conflict' : 'unchanged' })
      continue
    }
    if (!oldRule || !newRule || !current) {
      results.push({ path, status: 'unchanged' })
      continue
    }
    const unchangedSinceInstall = current.scope === oldRule.scope && current.tool === oldRule.tool && current.decision === oldRule.decision
    if (!unchangedSinceInstall) {
      results.push({ path, status: 'conflict' })
      continue
    }
    if (oldRule.scope === newRule.scope && oldRule.tool === newRule.tool && oldRule.decision === newRule.decision) {
      results.push({ path, status: 'unchanged' })
      continue
    }
    updateActauthRule(agentName, ruleName, { scope: newRule.scope, tool: newRule.tool, decision: newRule.decision })
    results.push({ path, status: 'updated' })
  }
  // Rules the new version adds (for tools it adds) are installed, unless
  // the agent already has a rule for that tool.
  const actauthRules = [...record.actauthRules]
  for (const rule of newRules) {
    if (record.actauthRules.some((name) => matchesInstalledRuleName(abilityName, rule.name, name))) continue
    const rules = readActauthConfig(agentName).rules
    if (rules.some((r) => r.tool === rule.tool)) continue
    const taken = new Set(rules.map((r) => r.name))
    const name = taken.has(rule.name) ? namespacedRuleName(abilityName, rule.name) : rule.name
    if (taken.has(name)) continue
    addActauthRule(agentName, { ...rule, name })
    actauthRules.push(name)
    results.push({ path: `actauth:${name}`, status: 'added' })
  }

  // An MCP ability's tools are data, not files, so there's nothing to
  // merge: they take the new version's server and tool list as-is.
  const { mcp: _oldMcp, ...rest } = record
  const newMcp = newManifest.mcp === undefined ? undefined : resolveMcp(newManifest)
  for (const tool of newMcp?.tools ?? []) results.push({ path: `mcp:${tool.name}`, status: record.mcp?.tools.some((t) => t.name === tool.name && t.remote === tool.remote) ? 'unchanged' : 'updated' })
  provenance[abilityName] = {
    ...rest,
    ...(newMcp ? { mcp: newMcp } : {}),
    tools: remainingTools,
    actauthRules,
    version: newManifest.version,
    spec,
    contentHashes: newContentHashes,
    env: newManifest.env ?? record.env,
    dependencies: newManifest.dependencies ?? record.dependencies,
  }
  writeProvenance(agentName, provenance)
  if (record.mcp || newMcp) clearMcpSchemaCache(agentDir(agentName), abilityName)

  return { files: results }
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
  const remainingSkills: string[] = []

  const toolsIndexPath = join(agentDir(agentName), 'tools', 'index.ts')
  for (const toolName of record.tools) {
    const relPath = `tools/${toolName}.ts`
    const fullPath = join(agentDir(agentName), relPath)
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

  for (const skillId of record.skills) {
    const relPath = `skills/${skillId}/SKILL.md`
    const fullPath = join(agentDir(agentName), relPath)
    if (!force && isDirty(fullPath, record.contentHashes[relPath])) {
      refused.push(relPath)
      remainingSkills.push(skillId)
      continue
    }
    rmSync(join(agentDir(agentName), 'skills', skillId), { recursive: true, force: true })
    removed.push(`skills/${skillId}/`)
    // A namespaced skillId ("<ability-name>/<id>", see namespacedSkillId)
    // leaves its own now-empty "<ability-name>/" namespace directory
    // behind — best-effort cleanup, not "refuse rather than guess": rmdir
    // itself already refuses (ENOTEMPTY) if another skill from this same
    // ability is still namespaced under it, which is exactly the case
    // this should leave alone.
    if (skillId.includes('/')) {
      try {
        rmdirSync(join(agentDir(agentName), 'skills', dirname(skillId)))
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
    const { mcp: _mcp, ...rest } = record
    provenance[abilityName] = { ...rest, tools: remainingTools, skills: remainingSkills, actauthRules: [] }
  }
  writeProvenance(agentName, provenance)
  if (record.mcp) clearMcpSchemaCache(agentDir(agentName), abilityName)

  return { removed, refused }
}
