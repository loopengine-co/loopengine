// What a new agent starts with when it's built from a job in one click,
// with no dialog to choose its name or model.
import type { AgentTemplateOptions } from '../bin/cli.js'
import { slugifyAgentName } from '../core/agent-names.js'
import { normalizeSkillId, skillIdForJob, type WorkJob } from '../core/context/jobs.js'
import { describeModelProviders, modelChoices, modelKeyEnvVar, readModelsFile, type ModelChoice } from './global-config.js'

const NAME_MAX = 36
const UNNAMED = slugifyAgentName('')

/** A short title names the agent; a long one gives way to the job's skill ID
 * ("daily-github-summary": "Daily github summary"). A number is added when
 * the name is taken. */
export function agentNameForJob(job: WorkJob, taken: (name: string) => boolean): { name: string; displayName: string } {
  const title = job.name.trim()
  const skillId = normalizeSkillId(job.skillId) ?? normalizeSkillId(job.proposal?.skillId) ?? skillIdForJob(title)
  const short = title.length <= 30 && title.split(/\s+/).length <= 4
  const words = skillId.replace(/-/g, ' ')
  const displayName = short ? title : words.charAt(0).toUpperCase() + words.slice(1)
  // A title with no Latin letters has no folder name of its own.
  const own = slugifyAgentName(displayName)
  const base = own === UNNAMED ? slugifyAgentName(skillId) : own
  if (!taken(base)) return { name: base, displayName }
  for (let n = 2; ; n++) {
    const name = `${base.slice(0, NAME_MAX - `-${n}`.length).replace(/-+$/, '')}-${n}`
    if (!taken(name)) return { name, displayName: `${displayName} ${n}` }
  }
}

/** The workspace's default model when its provider has a key saved, else the
 * first provider that has one. undefined when none has: an agent on a
 * provider without a key can't run. */
export function readyModel(preferred: AgentTemplateOptions['model'] | undefined): AgentTemplateOptions['model'] | undefined {
  const envVar = preferred?.provider ? modelKeyEnvVar(preferred.provider) : undefined
  if (envVar && process.env[envVar]) return preferred
  const { models } = readModelsFile()
  for (const p of describeModelProviders([], () => undefined).providers) {
    const model = models[p.provider]?.[0]
    if (p.configured && (model || p.provider === 'anthropic')) return { provider: p.provider, ...(model ? { model } : {}) }
  }
  return undefined
}

/** The model an agent built from a job starts on, and who chose it. */
export interface JobStartModel {
  provider: string
  model?: string
  from: 'you' | 'suggested' | 'default'
  cost?: 'low' | 'medium' | 'high'
  /** Why Context Builder suggested it. */
  why?: string
  /** The job's steps or tools changed after it was suggested. */
  stale?: boolean
  /** The person's choice, whose provider no longer has a key. */
  keyMissing?: boolean
}

/** The person's choice, else what Context Builder suggested (while it can
 * still be used), else the workspace's default. The job's page shows this
 * and Build an agent uses it, so the two always agree. undefined when no
 * provider has a key. */
export function modelForJob(job: WorkJob, preferred: AgentTemplateOptions['model'] | undefined, choices: ModelChoice[] = modelChoices()): JobStartModel | undefined {
  const costOf = (m: { provider: string; model?: string }) => {
    const cost = choices.find((c) => c.provider === m.provider && c.model === m.model)?.cost
    return cost ? { cost } : {}
  }
  if (job.model) {
    const envVar = modelKeyEnvVar(job.model.provider)
    return { ...job.model, from: 'you', ...costOf(job.model), ...(envVar && process.env[envVar] ? {} : { keyMissing: true }) }
  }
  const s = job.suggestedModel
  if (s && choices.some((c) => c.provider === s.provider && c.model === s.model && c.about !== false)) return { ...s, from: 'suggested', ...costOf(s) }
  const model = readyModel(preferred)
  return model ? { provider: model.provider, ...(model.model ? { model: model.model } : {}), from: 'default', ...costOf(model) } : undefined
}
