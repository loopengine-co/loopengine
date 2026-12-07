// Composable Pack standard: a reusable vertical capability bundle (e.g.
// e-commerce ops, finance ops, IT helpdesk) packaged with selectable features,
// typed configuration, conditional ActAuth policy rules, workflows, skills,
// tools with ToolPreviews, starter evals, triggers, schedules, and deterministic
// lifecycle hooks.
//
// Internal for now, and code-first only: `buildPackRuntime(pack, opts)`
// compiles a Pack into runnable `{ tools, rules, hooks, systemPrompt }` for
// `runAgent()`. Installing a Pack onto an agent on disk will come by
// extending abilities (one install path), not by a second installer.
import type { Condition, Rule } from 'actauth'
import type { AgentHooks, ToolDefinition } from '#core/agent-config.js'
import type { JsonSchema } from '#core/output-schema.js'
import type { TriggerFilter, TriggerSender } from '#core/workflow-triggers.js'
import type { InputSpec } from '#core/input-schema.js'

export class PackValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PackValidationError'
  }
}

export type PackConfigFieldType = 'string' | 'number' | 'boolean' | 'select' | 'secret'

export interface PackConfigField {
  key: string
  label: string
  type: PackConfigFieldType
  description?: string
  required?: boolean
  default?: string | number | boolean
  /** Allowed values when `type === 'select'`. */
  options?: string[]
  /** When set, installing the Pack writes this value into the agent's `.env`
   * under this environment variable name. */
  envVar?: string
}

export interface PackPolicyRule {
  /** Logical rule identifier within the Pack (installed as `pack:<packId>:<name>`). */
  name: string
  tool: string
  decision: 'allow' | 'ask' | 'deny'
  /** Two-segment tenant/environment scope for actauth.yml (default `*\/*`). */
  scope?: string
  /** Optional static ActAuth condition or dynamic builder receiving resolved Pack config. */
  when?: Condition | ((config: Record<string, unknown>) => Condition | undefined)
  /** Optional toggle so a rule can be omitted dynamically based on config
   * (e.g. skip an auto-approve rule when the threshold is set to 0). */
  enabled?: boolean | ((config: Record<string, unknown>) => boolean)
}

export interface PackWorkflowParam extends InputSpec {
  description: string
  required?: boolean
}

export interface PackWorkflowTriggerSpec {
  name: string
  sender: TriggerSender
  filter?: TriggerFilter
  mapping?: Record<string, string>
}

export interface PackWorkflowScheduleSpec {
  /** Interval string matching core/scheduler.ts (e.g. "1h", "1d", "7d"). */
  every: string
  /** Optional wall-clock time "HH:MM" in workspace timezone. */
  at?: string
  /** Optional weekday (0=Sun..6=Sat) when `every` is in days/weeks. */
  weekday?: number
  notify?: boolean
  /** Defaults to true so installed schedules don't fire before an operator reviews them. */
  paused?: boolean
}

export interface PackWorkflowEvalSpec {
  params: Record<string, string>
}

export interface PackWorkflowTemplate {
  id: string
  title: string
  description: string
  instructions: string | ((config: Record<string, unknown>) => string)
  parameters?: Record<string, PackWorkflowParam>
  output?: string
  outputSchema?: JsonSchema
  allowedTools?: string[]
  trigger?: PackWorkflowTriggerSpec
  schedule?: PackWorkflowScheduleSpec
  /** Starter eval cases seeded into `agents/<name>/skills/<id>/evals.json`
   * on install if no cases exist yet. */
  evals?: PackWorkflowEvalSpec[]
}

export interface PackSkillTemplate {
  id: string
  name?: string
  description: string
  body: string | ((config: Record<string, unknown>) => string)
}

export interface PackIntegration {
  id: string
  title: string
  description?: string
  required?: boolean
  envVars?: string[]
}

export interface PackFeature {
  id: string
  title: string
  description: string
  /** Defaults to true when installing without an explicit `features` selection. */
  defaultEnabled?: boolean
  tools?: ToolDefinition[]
  workflows?: PackWorkflowTemplate[]
  skills?: PackSkillTemplate[]
  policies?: PackPolicyRule[]
  configFields?: PackConfigField[]
  integrations?: PackIntegration[]
}

export interface PackDefinition {
  id: string
  name: string
  version: string
  description: string
  category?: string
  author?: string
  tags?: string[]
  systemPrompt?: string | ((config: Record<string, unknown>) => string)
  configFields?: PackConfigField[]
  sharedTools?: ToolDefinition[]
  sharedPolicies?: PackPolicyRule[]
  sharedSkills?: PackSkillTemplate[]
  features: PackFeature[]
  hooks?: AgentHooks | ((config: Record<string, unknown>) => AgentHooks)
}

export interface PackFeatureSummary {
  id: string
  title: string
  description: string
  defaultEnabled: boolean
  workflowIds: string[]
  skillIds: string[]
  toolNames: string[]
  policyCount: number
  configFields: PackConfigField[]
  integrations: PackIntegration[]
}

/** JSON-serializable Pack metadata safe to expose via HTTP APIs & Console UI. */
export interface PackSummary {
  id: string
  name: string
  version: string
  description: string
  category?: string
  author?: string
  tags: string[]
  configFields: PackConfigField[]
  sharedToolNames: string[]
  sharedSkillIds: string[]
  features: PackFeatureSummary[]
}

export interface PackSelectionOptions {
  /** Feature ids to enable; omitted uses every feature with `defaultEnabled !== false`. */
  features?: string[]
  /** Operator/app configuration values matching the Pack's `configFields`. */
  config?: Record<string, unknown>
  /** When true, throws `PackValidationError` if any required config field is missing. */
  strictConfig?: boolean
}

export interface ResolvedPackRule {
  /** Full rule name in actauth.yml (`pack:<packId>:<ruleName>`). */
  name: string
  /** Original logical rule name inside the Pack. */
  localName: string
  scope: string
  tool: string
  decision: 'allow' | 'ask' | 'deny'
  when?: Condition
  featureId?: string
}

export interface ResolvedPackWorkflow {
  id: string
  title: string
  description: string
  instructions: string
  parameters: Record<string, PackWorkflowParam>
  output?: string
  outputSchema?: JsonSchema
  allowedTools?: string[]
  trigger?: PackWorkflowTriggerSpec
  schedule?: PackWorkflowScheduleSpec
  evals: PackWorkflowEvalSpec[]
  featureId: string
}

export interface ResolvedPackSkill {
  id: string
  name: string
  description: string
  body: string
  featureId?: string
}

export interface ResolvedPackSelection {
  pack: PackDefinition
  enabledFeatures: string[]
  /** Full resolved config (including secrets) used during evaluation; callers
   * persisting config MUST strip `secretKeys` before writing to disk. */
  config: Record<string, unknown>
  /** Non-secret config safe to persist in `.loopengine-packs.json` and return via APIs. */
  safeConfig: Record<string, unknown>
  /** Environment variables derived from configFields with `envVar`. */
  envVars: Record<string, string>
  secretKeys: string[]
  missingRequiredConfig: PackConfigField[]
  systemPrompt?: string
  tools: ToolDefinition[]
  rules: ResolvedPackRule[]
  workflows: ResolvedPackWorkflow[]
  skills: ResolvedPackSkill[]
  integrations: PackIntegration[]
  hooks?: AgentHooks
}

export interface PackRuntimeBundle {
  agentName: string
  systemPrompt: string
  tools: ToolDefinition[]
  rules: Rule[]
  defaultDecision: 'allow' | 'ask' | 'deny'
  hooks?: AgentHooks
  workflows: ResolvedPackWorkflow[]
  selection: ResolvedPackSelection
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/

/** Consistent ActAuth rule name prefix for rules owned by a Pack. */
export function packRuleName(packId: string, localName: string): string {
  const prefix = `pack:${packId}:`
  return localName.startsWith(prefix) ? localName : `${prefix}${localName}`
}

/** Validates and returns a PackDefinition. */
export function definePack(def: PackDefinition): PackDefinition {
  if (!def || typeof def !== 'object') throw new PackValidationError('Pack definition must be an object.')
  if (!SLUG_RE.test(def.id)) {
    throw new PackValidationError(`Pack id '${def.id}' must be lowercase alphanumeric with hyphens (e.g. "ecommerce-ops").`)
  }
  if (!def.name?.trim()) throw new PackValidationError(`Pack '${def.id}' requires a non-empty name.`)
  if (!def.version?.trim()) throw new PackValidationError(`Pack '${def.id}' requires a non-empty version.`)
  if (!def.description?.trim()) throw new PackValidationError(`Pack '${def.id}' requires a non-empty description.`)
  if (!Array.isArray(def.features) || def.features.length === 0) {
    throw new PackValidationError(`Pack '${def.id}' must define at least one feature.`)
  }

  const featureIds = new Set<string>()
  const workflowIds = new Set<string>()
  const ruleNames = new Set<string>()

  for (const r of def.sharedPolicies ?? []) {
    if (!r.name?.trim()) throw new PackValidationError(`Pack '${def.id}' has a shared policy with no name.`)
    if (ruleNames.has(r.name)) throw new PackValidationError(`Pack '${def.id}' defines duplicate policy rule '${r.name}'.`)
    ruleNames.add(r.name)
  }

  for (const feature of def.features) {
    if (!SLUG_RE.test(feature.id)) {
      throw new PackValidationError(`Pack '${def.id}' has invalid feature id '${feature.id}'.`)
    }
    if (featureIds.has(feature.id)) {
      throw new PackValidationError(`Pack '${def.id}' defines duplicate feature '${feature.id}'.`)
    }
    featureIds.add(feature.id)
    for (const wf of feature.workflows ?? []) {
      if (!SLUG_RE.test(wf.id)) {
        throw new PackValidationError(`Pack '${def.id}' feature '${feature.id}' has invalid workflow id '${wf.id}'.`)
      }
      if (workflowIds.has(wf.id)) {
        throw new PackValidationError(`Pack '${def.id}' defines duplicate workflow id '${wf.id}'.`)
      }
      workflowIds.add(wf.id)
    }
    for (const r of feature.policies ?? []) {
      if (!r.name?.trim()) throw new PackValidationError(`Pack '${def.id}' feature '${feature.id}' has a policy with no name.`)
      if (ruleNames.has(r.name)) throw new PackValidationError(`Pack '${def.id}' defines duplicate policy rule '${r.name}'.`)
      ruleNames.add(r.name)
    }
  }

  return def
}

// ---------- In-process Pack Catalog Registry ----------

const catalog = new Map<string, PackDefinition>()

export function registerPack(pack: PackDefinition): PackDefinition {
  const validated = definePack(pack)
  catalog.set(validated.id, validated)
  return validated
}

export function unregisterPack(packId: string): boolean {
  return catalog.delete(packId)
}

export function getCatalogPack(packId: string): PackDefinition | undefined {
  return catalog.get(packId)
}

export function listCatalogPacks(): PackDefinition[] {
  return [...catalog.values()]
}

export function clearCatalogPacks(): void {
  catalog.clear()
}

export function summarizePack(pack: PackDefinition): PackSummary {
  return {
    id: pack.id,
    name: pack.name,
    version: pack.version,
    description: pack.description,
    ...(pack.category ? { category: pack.category } : {}),
    ...(pack.author ? { author: pack.author } : {}),
    tags: [...(pack.tags ?? [])],
    configFields: [...(pack.configFields ?? [])],
    sharedToolNames: (pack.sharedTools ?? []).map((t) => t.name),
    sharedSkillIds: (pack.sharedSkills ?? []).map((s) => s.id),
    features: pack.features.map((f) => ({
      id: f.id,
      title: f.title,
      description: f.description,
      defaultEnabled: f.defaultEnabled !== false,
      workflowIds: (f.workflows ?? []).map((w) => w.id),
      skillIds: (f.skills ?? []).map((s) => s.id),
      toolNames: (f.tools ?? []).map((t) => t.name),
      policyCount: (f.policies ?? []).length,
      configFields: [...(f.configFields ?? [])],
      integrations: [...(f.integrations ?? [])],
    })),
  }
}

// ---------- Selection Resolution & Runtime Composition ----------

function coerceConfigValue(field: PackConfigField, raw: unknown): unknown {
  if (raw === undefined || raw === null || raw === '') return undefined
  switch (field.type) {
    case 'number': {
      const n = typeof raw === 'number' ? raw : Number(raw)
      if (!Number.isFinite(n)) throw new PackValidationError(`Config field '${field.key}' must be a valid number.`)
      return n
    }
    case 'boolean': {
      if (typeof raw === 'boolean') return raw
      if (raw === 'true' || raw === '1') return true
      if (raw === 'false' || raw === '0') return false
      throw new PackValidationError(`Config field '${field.key}' must be a boolean.`)
    }
    case 'select': {
      const s = String(raw)
      if (field.options?.length && !field.options.includes(s)) {
        throw new PackValidationError(`Config field '${field.key}' must be one of: ${field.options.join(', ')}.`)
      }
      return s
    }
    case 'string':
    case 'secret':
      return String(raw)
  }
}

function resolveText(value: string | ((config: Record<string, unknown>) => string), config: Record<string, unknown>): string {
  return typeof value === 'function' ? value(config) : value
}

export function resolvePackSelection(pack: PackDefinition, options: PackSelectionOptions = {}): ResolvedPackSelection {
  const byId = new Map(pack.features.map((f) => [f.id, f]))
  let selectedFeatures: PackFeature[]
  if (options.features !== undefined) {
    if (!Array.isArray(options.features) || options.features.length === 0) {
      throw new PackValidationError(`Select at least one feature from pack '${pack.id}'.`)
    }
    const unique = [...new Set(options.features)]
    for (const id of unique) {
      if (!byId.has(id)) {
        throw new PackValidationError(`Unknown feature '${id}' in pack '${pack.id}'. Available: ${pack.features.map((f) => f.id).join(', ')}.`)
      }
    }
    selectedFeatures = unique.map((id) => byId.get(id)!)
  } else {
    selectedFeatures = pack.features.filter((f) => f.defaultEnabled !== false)
    if (!selectedFeatures.length) selectedFeatures = [pack.features[0]!]
  }

  // Merge config schema (shared + selected features, deduped by key).
  const fieldMap = new Map<string, PackConfigField>()
  for (const f of pack.configFields ?? []) fieldMap.set(f.key, f)
  for (const feat of selectedFeatures) {
    for (const f of feat.configFields ?? []) fieldMap.set(f.key, f)
  }

  const inputConfig = options.config ?? {}
  const config: Record<string, unknown> = {}
  const safeConfig: Record<string, unknown> = {}
  const envVars: Record<string, string> = {}
  const secretKeys: string[] = []
  const missingRequiredConfig: PackConfigField[] = []

  // A key declared secret anywhere in the pack, selected feature or not,
  // is never carried through as extra config.
  const secretAnywhere = new Set(
    [...(pack.configFields ?? []), ...pack.features.flatMap((f) => f.configFields ?? [])].filter((f) => f.type === 'secret').map((f) => f.key),
  )
  // Unknown keys reach the runtime config, but never safeConfig (what's
  // saved and shown back): an undeclared key can't be known not to be a secret.
  for (const [k, v] of Object.entries(inputConfig)) {
    if (!fieldMap.has(k) && !secretAnywhere.has(k) && v !== undefined) config[k] = v
  }

  for (const field of fieldMap.values()) {
    if (field.type === 'secret') secretKeys.push(field.key)
    const raw = field.key in inputConfig ? inputConfig[field.key] : field.default
    const coerced = coerceConfigValue(field, raw)
    if (coerced === undefined) {
      if (field.required) missingRequiredConfig.push(field)
      continue
    }
    config[field.key] = coerced
    if (field.type !== 'secret') safeConfig[field.key] = coerced
    if (field.envVar) envVars[field.envVar] = String(coerced)
  }

  if (options.strictConfig && missingRequiredConfig.length > 0) {
    throw new PackValidationError(
      `Missing required config for pack '${pack.id}': ${missingRequiredConfig.map((f) => f.key).join(', ')}.`,
    )
  }

  // Dedupe tools by name (later feature definitions can override shared).
  const toolsByName = new Map<string, ToolDefinition>()
  for (const t of pack.sharedTools ?? []) toolsByName.set(t.name, t)
  for (const feat of selectedFeatures) {
    for (const t of feat.tools ?? []) toolsByName.set(t.name, t)
  }

  // Evaluate policies (shared first, then enabled features in order).
  const rules: ResolvedPackRule[] = []
  const addPolicy = (rule: PackPolicyRule, featureId?: string) => {
    const isEnabled = rule.enabled === undefined ? true : typeof rule.enabled === 'function' ? rule.enabled(config) : rule.enabled
    if (!isEnabled) return
    const when = typeof rule.when === 'function' ? rule.when(config) : rule.when
    rules.push({
      name: packRuleName(pack.id, rule.name),
      localName: rule.name,
      scope: rule.scope ?? '*/*',
      tool: rule.tool,
      decision: rule.decision,
      ...(when ? { when } : {}),
      ...(featureId ? { featureId } : {}),
    })
  }
  for (const r of pack.sharedPolicies ?? []) addPolicy(r)
  for (const feat of selectedFeatures) {
    for (const r of feat.policies ?? []) addPolicy(r, feat.id)
  }

  // Materialize skills (shared + enabled features, deduped by id).
  const skillsById = new Map<string, ResolvedPackSkill>()
  for (const s of pack.sharedSkills ?? []) {
    skillsById.set(s.id, { id: s.id, name: s.name ?? s.id, description: s.description, body: resolveText(s.body, config) })
  }
  for (const feat of selectedFeatures) {
    for (const s of feat.skills ?? []) {
      skillsById.set(s.id, {
        id: s.id,
        name: s.name ?? s.id,
        description: s.description,
        body: resolveText(s.body, config),
        featureId: feat.id,
      })
    }
  }

  // Materialize workflows from enabled features.
  const workflows: ResolvedPackWorkflow[] = []
  for (const feat of selectedFeatures) {
    for (const wf of feat.workflows ?? []) {
      workflows.push({
        id: wf.id,
        title: wf.title,
        description: wf.description,
        instructions: resolveText(wf.instructions, config),
        parameters: wf.parameters ?? {},
        ...(wf.output ? { output: wf.output } : {}),
        ...(wf.outputSchema ? { outputSchema: wf.outputSchema } : {}),
        ...(wf.allowedTools ? { allowedTools: [...wf.allowedTools] } : {}),
        ...(wf.trigger ? { trigger: wf.trigger } : {}),
        ...(wf.schedule ? { schedule: wf.schedule } : {}),
        evals: wf.evals ?? [],
        featureId: feat.id,
      })
    }
  }

  // Collect unique integrations across selected features.
  const integrationsById = new Map<string, PackIntegration>()
  for (const feat of selectedFeatures) {
    for (const integ of feat.integrations ?? []) {
      const prev = integrationsById.get(integ.id)
      integrationsById.set(integ.id, {
        ...integ,
        required: Boolean(prev?.required || integ.required),
        envVars: [...new Set([...(prev?.envVars ?? []), ...(integ.envVars ?? [])])],
      })
    }
  }

  const systemPrompt = pack.systemPrompt ? resolveText(pack.systemPrompt, config) : undefined
  const hooks = pack.hooks ? (typeof pack.hooks === 'function' ? pack.hooks(config) : pack.hooks) : undefined

  return {
    pack,
    enabledFeatures: selectedFeatures.map((f) => f.id),
    config,
    safeConfig,
    envVars,
    secretKeys,
    missingRequiredConfig,
    ...(systemPrompt ? { systemPrompt } : {}),
    tools: [...toolsByName.values()],
    rules,
    workflows,
    skills: [...skillsById.values()],
    integrations: [...integrationsById.values()],
    ...(hooks ? { hooks } : {}),
  }
}

/** Composes multiple `AgentHooks` objects cleanly:
 * - `beforeToolCall` chains sequentially, forwarding mutated `args`; any `deny`
 *   short-circuits immediately and any `ask` escalates.
 * - `afterToolCall` chains sequentially, forwarding mutated `result`.
 * - Notification hooks (`onApprovalRequested`, `onApprovalResolved`,
 *   `onRunComplete`) run every registered handler in order. */
export function composeHooks(...list: Array<AgentHooks | undefined>): AgentHooks | undefined {
  const active = list.filter((h): h is AgentHooks => Boolean(h))
  if (active.length === 0) return undefined
  if (active.length === 1) return active[0]

  const beforeFns = active.map((h) => h.beforeToolCall).filter((f): f is NonNullable<AgentHooks['beforeToolCall']> => Boolean(f))
  const afterFns = active.map((h) => h.afterToolCall).filter((f): f is NonNullable<AgentHooks['afterToolCall']> => Boolean(f))
  const reqFns = active.map((h) => h.onApprovalRequested).filter((f): f is NonNullable<AgentHooks['onApprovalRequested']> => Boolean(f))
  const resFns = active.map((h) => h.onApprovalResolved).filter((f): f is NonNullable<AgentHooks['onApprovalResolved']> => Boolean(f))
  const doneFns = active.map((h) => h.onRunComplete).filter((f): f is NonNullable<AgentHooks['onRunComplete']> => Boolean(f))

  return {
    ...(beforeFns.length
      ? {
          async beforeToolCall(ctx) {
            let currentArgs = ctx.args
            let askReason: string | undefined
            for (const fn of beforeFns) {
              const out = await fn({ ...ctx, args: currentArgs })
              if (out?.args && typeof out.args === 'object') currentArgs = out.args
              if (out?.action === 'deny') {
                return { action: 'deny', args: currentArgs, ...(out.reason ? { reason: out.reason } : {}) }
              }
              if (out?.action === 'ask') {
                askReason = out.reason ?? askReason
              }
            }
            if (askReason !== undefined) {
              return { action: 'ask', args: currentArgs, reason: askReason }
            }
            return currentArgs !== ctx.args ? { action: 'continue', args: currentArgs } : undefined
          },
        }
      : {}),
    ...(afterFns.length
      ? {
          async afterToolCall(ctx) {
            let currentResult = ctx.result
            let changed = false
            for (const fn of afterFns) {
              const out = await fn({ ...ctx, result: currentResult })
              if (out && 'result' in out && out.result !== undefined) {
                currentResult = out.result
                changed = true
              }
            }
            return changed ? { result: currentResult } : undefined
          },
        }
      : {}),
    ...(reqFns.length
      ? {
          async onApprovalRequested(ctx) {
            for (const fn of reqFns) await fn(ctx)
          },
        }
      : {}),
    ...(resFns.length
      ? {
          async onApprovalResolved(ctx) {
            for (const fn of resFns) await fn(ctx)
          },
        }
      : {}),
    ...(doneFns.length
      ? {
          async onRunComplete(ctx) {
            for (const fn of doneFns) await fn(ctx)
          },
        }
      : {}),
  }
}

/** Compiles a Pack + feature selection + config directly into a runnable
 * in-memory bundle for `runAgent()` — ideal for third-party apps, sandboxes,
 * and tests without touching the filesystem. */
export function buildPackRuntime(
  pack: PackDefinition,
  options: PackSelectionOptions & {
    agentName?: string
    defaultDecision?: 'allow' | 'ask' | 'deny'
    extraHooks?: AgentHooks
  } = {},
): PackRuntimeBundle {
  const selection = resolvePackSelection(pack, options)
  const agentName = options.agentName ?? pack.id
  const rules: Rule[] = selection.rules.map((r) => ({
    name: r.name,
    scopePattern: r.scope.endsWith(`/${agentName}`) ? r.scope : `${r.scope}/${agentName}`,
    tool: r.tool,
    decision: r.decision,
    ...(r.when ? { when: r.when } : {}),
  }))

  const skillSection = selection.skills.length
    ? `\n\nPack policies & skills:\n${selection.skills.map((s) => `## ${s.name}\n${s.body}`).join('\n\n')}`
    : ''
  const systemPrompt = (selection.systemPrompt ?? `You are ${pack.name}. ${pack.description}`) + skillSection

  return {
    agentName,
    systemPrompt,
    tools: selection.tools,
    rules,
    defaultDecision: options.defaultDecision ?? 'ask',
    hooks: composeHooks(selection.hooks, options.extraHooks),
    workflows: selection.workflows,
    selection,
  }
}
