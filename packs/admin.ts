// Disk-backed Pack installer, planner, and non-destructive reconfiguration
// manager for workspace agents. Tracks Pack-owned resources and content hashes
// in `agents/<name>/.loopengine-packs.json` so toggling features, changing
// thresholds (e.g. refund auto-approve ceiling), upgrading Packs, or
// uninstalling never clobbers operator-edited workflows, skills, or rules.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { agentDir } from '#core/agent-env.js'
import { createScheduledTask, deleteScheduledTask, pauseScheduledTask } from '#core/scheduler.js'
import { createTrigger, getTriggerStore } from '#core/workflow-triggers.js'
import { readWorkflow, setWorkflowFields, setWorkflowTools, type WorkflowParameter } from '#core/workflows.js'
import { addActauthRule, readActauthConfig, removeActauthRule, updateActauthRule } from '#web/actauth-admin.js'
import { writeJsonAtomic } from '#web/atomic-json.js'
import { setAgentEnvVar } from '#web/env-admin.js'
import { deleteSkill, readSkill, writeSkill } from '#web/skills-admin.js'
import { addEvalCase, readEvals } from '#web/workflow-evidence.js'
import {
  PackValidationError,
  resolvePackSelection,
  type PackConfigField,
  type PackDefinition,
  type PackIntegration,
  type PackSelectionOptions,
} from './index.js'

export class PackAlreadyInstalledError extends Error {}
export class PackNotInstalledError extends Error {}

export const PACKS_MANIFEST_FILE = '.loopengine-packs.json'

export interface InstalledPackOwned {
  workflows: string[]
  skills: string[]
  rules: string[]
  schedules: string[]
  triggers: string[]
  envVars: string[]
  /** SHA-256 hashes of Pack-written SKILL.md bodies/files so future upgrades
   * can tell whether an operator customized a skill/workflow. */
  hashes?: Record<string, string>
}

export interface InstalledPackRecord {
  packId: string
  name: string
  version: string
  installedAt: string
  updatedAt: string
  enabledFeatures: string[]
  /** Non-secret configuration persisted for upgrades & UI editing. */
  config: Record<string, unknown>
  owned: InstalledPackOwned
}

interface PacksManifest {
  packs: InstalledPackRecord[]
}

export interface PackInstallOptions extends PackSelectionOptions {
  /** Overwrite operator-modified workflows/skills owned by this Pack. Default false. */
  overwrite?: boolean
  /** Create Pack-declared recurring schedules (paused by default). Default true. */
  createSchedules?: boolean
  /** Create Pack-declared webhook triggers (disabled until secret is added). Default true. */
  createTriggers?: boolean
  /** Seed starter eval cases into workflows with no existing eval cases. Default true. */
  seedEvals?: boolean
}

export interface PackInstallPlan {
  packId: string
  name: string
  version: string
  alreadyInstalled: boolean
  enabledFeatures: string[]
  missingRequiredConfig: PackConfigField[]
  workflows: Array<{ id: string; title: string; action: 'create' | 'update' | 'skip' }>
  skills: Array<{ id: string; action: 'create' | 'update' | 'skip' }>
  rules: Array<{ name: string; tool: string; decision: 'allow' | 'ask' | 'deny'; hasWhen: boolean; action: 'add' | 'update' | 'skip' }>
  envVars: string[]
  schedules: Array<{ workflowId: string; every: string; paused: boolean }>
  triggers: Array<{ workflowId: string; name: string; sender: string }>
  integrations: PackIntegration[]
}

export interface PackInstallResult {
  record: InstalledPackRecord
  applied: {
    workflowsAdded: string[]
    workflowsUpdated: string[]
    workflowsSkipped: string[]
    skillsAdded: string[]
    skillsUpdated: string[]
    skillsSkipped: string[]
    rulesAdded: string[]
    rulesUpdated: string[]
    rulesRemoved: string[]
    envVarsSet: string[]
    schedulesCreated: string[]
    triggersCreated: Array<{ triggerId: string; workflowId: string; name: string; token: string }>
    evalsSeeded: number
  }
  checklist: {
    missingConfig: PackConfigField[]
    integrations: PackIntegration[]
  }
}

export interface PackUninstallOptions {
  keepWorkflows?: boolean
  keepSkills?: boolean
  keepRules?: boolean
}

export interface PackUninstallResult {
  packId: string
  removed: {
    workflows: string[]
    skills: string[]
    rules: string[]
    schedules: string[]
    triggers: string[]
  }
}

function manifestPath(agentName: string): string {
  return join(agentDir(agentName), PACKS_MANIFEST_FILE)
}

function readManifest(agentName: string): PacksManifest {
  const file = manifestPath(agentName)
  if (!existsSync(file)) return { packs: [] }
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<PacksManifest>
    return { packs: Array.isArray(parsed.packs) ? parsed.packs : [] }
  } catch {
    return { packs: [] }
  }
}

function writeManifest(agentName: string, manifest: PacksManifest): void {
  const dir = agentDir(agentName)
  mkdirSync(dir, { recursive: true })
  writeJsonAtomic(manifestPath(agentName), manifest)
}

function skillFileHash(agentName: string, skillId: string): string | undefined {
  const file = join(agentDir(agentName), 'skills', skillId, 'SKILL.md')
  if (!existsSync(file)) return undefined
  return createHash('sha256').update(readFileSync(file, 'utf8')).digest('hex')
}

function skillExists(agentName: string, skillId: string): boolean {
  return existsSync(join(agentDir(agentName), 'skills', skillId, 'SKILL.md'))
}

function isUnmodifiedPackFile(agentName: string, skillId: string, prev?: InstalledPackRecord): boolean {
  const recordedHash = prev?.owned.hashes?.[skillId]
  if (!recordedHash) return false
  return skillFileHash(agentName, skillId) === recordedHash
}

export function listInstalledPacks(agentName: string): InstalledPackRecord[] {
  return readManifest(agentName).packs
}

export function getInstalledPack(agentName: string, packId: string): InstalledPackRecord | undefined {
  return readManifest(agentName).packs.find((p) => p.packId === packId)
}

/** Computes a dry-run installation or reconfiguration plan without mutating disk. */
export function planPackInstall(agentName: string, pack: PackDefinition, options: PackInstallOptions = {}): PackInstallPlan {
  const existingRecord = getInstalledPack(agentName, pack.id)
  const mergedConfig = { ...(existingRecord?.config ?? {}), ...(options.config ?? {}) }
  const selection = resolvePackSelection(pack, {
    features: options.features ?? existingRecord?.enabledFeatures,
    config: mergedConfig,
    strictConfig: false,
  })
  const existingRules = new Map(readActauthConfig(agentName).rules.map((r) => [r.name, r]))

  const workflows = selection.workflows.map((wf) => {
    const exists = skillExists(agentName, wf.id)
    const owned = existingRecord?.owned.workflows.includes(wf.id) ?? false
    const action: 'create' | 'update' | 'skip' = !exists
      ? 'create'
      : options.overwrite || (owned && isUnmodifiedPackFile(agentName, wf.id, existingRecord))
        ? 'update'
        : 'skip'
    return { id: wf.id, title: wf.title, action }
  })

  const skills = selection.skills.map((s) => {
    const exists = skillExists(agentName, s.id)
    const owned = existingRecord?.owned.skills.includes(s.id) ?? false
    const action: 'create' | 'update' | 'skip' = !exists
      ? 'create'
      : options.overwrite || (owned && isUnmodifiedPackFile(agentName, s.id, existingRecord))
        ? 'update'
        : 'skip'
    return { id: s.id, action }
  })

  const rules = selection.rules.map((r) => {
    const cur = existingRules.get(r.name)
    const action: 'add' | 'update' | 'skip' = !cur
      ? 'add'
      : existingRecord?.owned.rules.includes(r.name) || options.overwrite
        ? 'update'
        : 'skip'
    return { name: r.name, tool: r.tool, decision: r.decision, hasWhen: Boolean(r.when), action }
  })

  return {
    packId: pack.id,
    name: pack.name,
    version: pack.version,
    alreadyInstalled: Boolean(existingRecord),
    enabledFeatures: selection.enabledFeatures,
    missingRequiredConfig: selection.missingRequiredConfig,
    workflows,
    skills,
    rules,
    envVars: Object.keys(selection.envVars),
    schedules: selection.workflows.filter((w) => w.schedule).map((w) => ({
      workflowId: w.id,
      every: w.schedule!.every,
      paused: w.schedule!.paused !== false,
    })),
    triggers: selection.workflows.filter((w) => w.trigger).map((w) => ({
      workflowId: w.id,
      name: w.trigger!.name,
      sender: w.trigger!.sender,
    })),
    integrations: selection.integrations,
  }
}

async function applyPackToAgent(
  agentName: string,
  pack: PackDefinition,
  options: PackInstallOptions,
  existingRecord: InstalledPackRecord | undefined,
): Promise<PackInstallResult> {
  const mergedConfig = { ...(existingRecord?.config ?? {}), ...(options.config ?? {}) }
  const selection = resolvePackSelection(pack, {
    features: options.features ?? existingRecord?.enabledFeatures,
    config: mergedConfig,
    strictConfig: options.strictConfig ?? false,
  })

  const dir = agentDir(agentName)
  mkdirSync(dir, { recursive: true })

  const applied: PackInstallResult['applied'] = {
    workflowsAdded: [],
    workflowsUpdated: [],
    workflowsSkipped: [],
    skillsAdded: [],
    skillsUpdated: [],
    skillsSkipped: [],
    rulesAdded: [],
    rulesUpdated: [],
    rulesRemoved: [],
    envVarsSet: [],
    schedulesCreated: [],
    triggersCreated: [],
    evalsSeeded: 0,
  }

  const hashes: Record<string, string> = { ...(existingRecord?.owned.hashes ?? {}) }
  const ownedWorkflows = new Set<string>(existingRecord?.owned.workflows ?? [])
  const ownedSkills = new Set<string>(existingRecord?.owned.skills ?? [])
  const ownedRules = new Set<string>(existingRecord?.owned.rules ?? [])
  const ownedSchedules = new Set<string>(existingRecord?.owned.schedules ?? [])
  const ownedTriggers = new Set<string>(existingRecord?.owned.triggers ?? [])
  const ownedEnvVars = new Set<string>(existingRecord?.owned.envVars ?? [])

  // 1. Write mapped environment variables (secrets go straight to agent `.env`, never `.loopengine-packs.json`).
  for (const [envName, envValue] of Object.entries(selection.envVars)) {
    await setAgentEnvVar(agentName, envName, envValue)
    applied.envVarsSet.push(envName)
    ownedEnvVars.add(envName)
  }

  // 2. Remove skills / workflows belonging to features that were turned off during configurePack.
  const desiredWorkflowIds = new Set(selection.workflows.map((w) => w.id))
  const desiredSkillIds = new Set(selection.skills.map((s) => s.id))
  if (existingRecord) {
    for (const oldWf of [...ownedWorkflows]) {
      if (!desiredWorkflowIds.has(oldWf)) {
        if (skillExists(agentName, oldWf) && (options.overwrite || isUnmodifiedPackFile(agentName, oldWf, existingRecord))) {
          try {
            deleteSkill(agentName, oldWf)
          } catch {}
        }
        ownedWorkflows.delete(oldWf)
        delete hashes[oldWf]
      }
    }
    for (const oldSkill of [...ownedSkills]) {
      if (!desiredSkillIds.has(oldSkill)) {
        if (skillExists(agentName, oldSkill) && (options.overwrite || isUnmodifiedPackFile(agentName, oldSkill, existingRecord))) {
          try {
            deleteSkill(agentName, oldSkill)
          } catch {}
        }
        ownedSkills.delete(oldSkill)
        delete hashes[oldSkill]
      }
    }
  }

  // 3. Write shared & feature skills (non-destructive if operator edited them).
  for (const s of selection.skills) {
    const exists = skillExists(agentName, s.id)
    if (!exists) {
      writeSkill(agentName, s.id, { description: s.description, body: s.body })
      applied.skillsAdded.push(s.id)
      ownedSkills.add(s.id)
      const h = skillFileHash(agentName, s.id)
      if (h) hashes[s.id] = h
    } else if (options.overwrite || (ownedSkills.has(s.id) && isUnmodifiedPackFile(agentName, s.id, existingRecord))) {
      writeSkill(agentName, s.id, { description: s.description, body: s.body })
      applied.skillsUpdated.push(s.id)
      ownedSkills.add(s.id)
      const h = skillFileHash(agentName, s.id)
      if (h) hashes[s.id] = h
    } else {
      applied.skillsSkipped.push(s.id)
    }
  }

  // 4. Write workflows + optional eval seeding + schedules + triggers.
  const createSchedules = options.createSchedules !== false
  const createTriggers = options.createTriggers !== false
  const seedEvals = options.seedEvals !== false

  for (const wf of selection.workflows) {
    const exists = skillExists(agentName, wf.id)
    const shouldWrite =
      !exists || options.overwrite || (ownedWorkflows.has(wf.id) && isUnmodifiedPackFile(agentName, wf.id, existingRecord))

    if (shouldWrite) {
      writeSkill(agentName, wf.id, { description: wf.description, body: wf.instructions })
      const params: Record<string, WorkflowParameter> = {}
      for (const [k, p] of Object.entries(wf.parameters)) {
        params[k] = { ...p, description: p.description, required: p.required ?? false }
      }
      setWorkflowFields(dir, wf.id, {
        title: wf.title,
        instructions: wf.instructions,
        parameters: params,
        ...(wf.output ? { output: wf.output } : {}),
        ...(wf.outputSchema ? { outputSchema: wf.outputSchema } : {}),
      })
      if (wf.allowedTools?.length) {
        setWorkflowTools(dir, wf.id, wf.allowedTools)
      }
      if (!exists) applied.workflowsAdded.push(wf.id)
      else applied.workflowsUpdated.push(wf.id)
      ownedWorkflows.add(wf.id)
      const h = skillFileHash(agentName, wf.id)
      if (h) hashes[wf.id] = h
    } else {
      applied.workflowsSkipped.push(wf.id)
    }

    // Seed starter eval cases only when the workflow currently has none.
    if (seedEvals && wf.evals.length && readEvals(dir, wf.id).cases.length === 0) {
      for (const ev of wf.evals) {
        if (Object.keys(ev.params).length > 0) {
          addEvalCase(dir, wf.id, { params: ev.params })
          applied.evalsSeeded++
        }
      }
    }

    // Only create schedules & triggers on fresh creation of the workflow (not every reconfigure).
    const isNewlyAddedWorkflow = applied.workflowsAdded.includes(wf.id)
    if (isNewlyAddedWorkflow && createSchedules && wf.schedule) {
      const task = await createScheduledTask({
        agent: agentName,
        task_name: `${pack.name}: ${wf.title}`,
        workflow_id: wf.id,
        schedule: {
          every: wf.schedule.every,
          ...(wf.schedule.at ? { at: wf.schedule.at } : {}),
          ...(wf.schedule.weekday !== undefined ? { weekday: wf.schedule.weekday } : {}),
        },
        ...(wf.schedule.notify ? { notify: true } : {}),
      })
      if (wf.schedule.paused !== false) {
        await pauseScheduledTask(task.task_id)
      }
      applied.schedulesCreated.push(task.task_id)
      ownedSchedules.add(task.task_id)
    }

    if (isNewlyAddedWorkflow && createTriggers && wf.trigger) {
      const savedWf = readWorkflow(dir, wf.id)
      if (savedWf) {
        const { trigger, token } = await createTrigger(agentName, savedWf, {
          name: wf.trigger.name,
          enabled: false,
          verify: { sender: wf.trigger.sender, secret: '' },
          ...(wf.trigger.filter ? { filter: wf.trigger.filter } : {}),
          ...(wf.trigger.mapping ? { mapping: wf.trigger.mapping } : {}),
        })
        applied.triggersCreated.push({ triggerId: trigger.trigger_id, workflowId: wf.id, name: trigger.name, token })
        ownedTriggers.add(trigger.trigger_id)
      }
    }
  }

  // 5. Reconcile Pack-owned ActAuth rules (supports dynamic `when` conditions!).
  const desiredRulesByName = new Map(selection.rules.map((r) => [r.name, r]))
  const currentRules = new Map(readActauthConfig(agentName).rules.map((r) => [r.name, r]))

  // Remove previously Pack-owned rules no longer in the selection (e.g. disabled feature or disabled auto-approve).
  for (const prevRuleName of [...ownedRules]) {
    if (!desiredRulesByName.has(prevRuleName)) {
      if (currentRules.has(prevRuleName)) {
        try {
          removeActauthRule(agentName, prevRuleName)
          applied.rulesRemoved.push(prevRuleName)
        } catch {}
      }
      ownedRules.delete(prevRuleName)
    }
  }

  // Add or update desired rules.
  for (const rule of selection.rules) {
    if (!currentRules.has(rule.name)) {
      addActauthRule(agentName, {
        name: rule.name,
        scope: rule.scope,
        tool: rule.tool,
        decision: rule.decision,
        ...(rule.when ? { when: rule.when } : {}),
      })
      applied.rulesAdded.push(rule.name)
      ownedRules.add(rule.name)
    } else if (ownedRules.has(rule.name) || options.overwrite) {
      updateActauthRule(agentName, rule.name, {
        scope: rule.scope,
        tool: rule.tool,
        decision: rule.decision,
        when: rule.when ?? null,
      })
      applied.rulesUpdated.push(rule.name)
      ownedRules.add(rule.name)
    }
  }

  const now = new Date().toISOString()
  const record: InstalledPackRecord = {
    packId: pack.id,
    name: pack.name,
    version: pack.version,
    installedAt: existingRecord?.installedAt ?? now,
    updatedAt: now,
    enabledFeatures: selection.enabledFeatures,
    config: selection.safeConfig,
    owned: {
      workflows: [...ownedWorkflows],
      skills: [...ownedSkills],
      rules: [...ownedRules],
      schedules: [...ownedSchedules],
      triggers: [...ownedTriggers],
      envVars: [...ownedEnvVars],
      hashes,
    },
  }

  const manifest = readManifest(agentName)
  manifest.packs = [...manifest.packs.filter((p) => p.packId !== pack.id), record]
  writeManifest(agentName, manifest)

  return {
    record,
    applied,
    checklist: {
      missingConfig: selection.missingRequiredConfig,
      integrations: selection.integrations,
    },
  }
}

/** Installs a Pack onto an agent. Throws `PackAlreadyInstalledError` if already installed
 * (use `configurePack` to update features, thresholds, or version). */
export async function installPack(
  agentName: string,
  pack: PackDefinition,
  options: PackInstallOptions = {},
): Promise<PackInstallResult> {
  if (getInstalledPack(agentName, pack.id)) {
    throw new PackAlreadyInstalledError(`Pack '${pack.id}' is already installed on '${agentName}'. Use configurePack() to update it.`)
  }
  return applyPackToAgent(agentName, pack, options, undefined)
}

/** Reconfigures or upgrades an already-installed Pack (toggle features on/off,
 * adjust policy thresholds like refund ceilings, or upgrade version non-destructively). */
export async function configurePack(
  agentName: string,
  pack: PackDefinition,
  options: PackInstallOptions = {},
): Promise<PackInstallResult> {
  const existing = getInstalledPack(agentName, pack.id)
  if (!existing) {
    throw new PackNotInstalledError(`Pack '${pack.id}' is not installed on '${agentName}'.`)
  }
  return applyPackToAgent(agentName, pack, options, existing)
}

/** Cleanly removes a Pack's owned rules, schedules, triggers, workflows, and skills
 * from an agent while leaving user-authored resources untouched. */
export async function uninstallPack(
  agentName: string,
  packId: string,
  options: PackUninstallOptions = {},
): Promise<PackUninstallResult> {
  const manifest = readManifest(agentName)
  const record = manifest.packs.find((p) => p.packId === packId)
  if (!record) {
    throw new PackNotInstalledError(`Pack '${packId}' is not installed on '${agentName}'.`)
  }

  const removed: PackUninstallResult['removed'] = {
    workflows: [],
    skills: [],
    rules: [],
    schedules: [],
    triggers: [],
  }

  if (!options.keepRules) {
    const existingRules = new Set(readActauthConfig(agentName).rules.map((r) => r.name))
    for (const ruleName of record.owned.rules) {
      if (existingRules.has(ruleName)) {
        try {
          removeActauthRule(agentName, ruleName)
          removed.rules.push(ruleName)
        } catch {}
      }
    }
  }

  for (const taskId of record.owned.schedules) {
    try {
      await deleteScheduledTask(taskId)
      removed.schedules.push(taskId)
    } catch {}
  }

  for (const triggerId of record.owned.triggers) {
    try {
      await getTriggerStore().remove(triggerId)
      removed.triggers.push(triggerId)
    } catch {}
  }

  if (!options.keepWorkflows) {
    for (const wfId of record.owned.workflows) {
      try {
        readSkill(agentName, wfId)
        deleteSkill(agentName, wfId)
        removed.workflows.push(wfId)
      } catch {}
    }
  }

  if (!options.keepSkills) {
    for (const skillId of record.owned.skills) {
      try {
        readSkill(agentName, skillId)
        deleteSkill(agentName, skillId)
        removed.skills.push(skillId)
      } catch {}
    }
  }

  manifest.packs = manifest.packs.filter((p) => p.packId !== packId)
  writeManifest(agentName, manifest)

  return { packId, removed }
}

export { PackValidationError }
