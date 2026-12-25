// What a new agent starts with when it's built from a job in one click,
// with no dialog to choose its name or model.
import type { AgentTemplateOptions } from '../bin/cli.js'
import { slugifyAgentName } from '../core/agent-names.js'
import { normalizeSkillId, skillIdForJob, type WorkJob } from '../core/context/jobs.js'
import { describeModelProviders, modelKeyEnvVar, readModelsFile } from './global-config.js'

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
 * first provider that has one: an agent on a provider without a key can't run. */
export function readyModel(preferred: AgentTemplateOptions['model'] | undefined): AgentTemplateOptions['model'] | undefined {
  const envVar = preferred?.provider ? modelKeyEnvVar(preferred.provider) : undefined
  if (envVar && process.env[envVar]) return preferred
  const { models } = readModelsFile()
  for (const p of describeModelProviders([], () => undefined).providers) {
    const model = models[p.provider]?.[0]
    if (p.configured && (model || p.provider === 'anthropic')) return { provider: p.provider, ...(model ? { model } : {}) }
  }
  return preferred
}
