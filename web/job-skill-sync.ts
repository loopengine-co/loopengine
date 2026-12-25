// Whether a Context job and the skill an agent runs it from still say the
// same thing. A linked job can change on its page, and the skill can change
// on the agent (edited, taught, or self-improved), so the job keeps a note of
// both sides as they were when they last matched (`WorkJob.synced`).
import { createHash } from 'node:crypto'
import { getJob, jobInstructions, readAllJobs, setJobSynced, type JobSynced, type WorkJob } from '../core/context/jobs.js'
import { readSkill, SkillNotFoundError } from './skills-admin.js'

/**
 * - `current`: the agent has the job as it is on its page.
 * - `job-changed`: the page has changes the agent doesn't.
 * - `agent-changed`: only the skill was changed, on the agent.
 * - `both-changed`: the two differ and updating would replace skill edits (or it can't be told).
 * - `missing`: the skill's file is gone.
 */
export type JobLinkState = 'current' | 'job-changed' | 'agent-changed' | 'both-changed' | 'missing'

export interface JobLink {
  state: JobLinkState
  /** The skill's text needs rewriting from the job. */
  textChanged: boolean
  /** Apps (with the tools to add; none means the app's default ones) the agent wasn't given yet. */
  newTools: Record<string, string[]>
  /** Example requests that aren't among the agent's tests yet. */
  newExamples: string[]
}

/** The skill an agent gets for a job: its title, and its steps, documents, rules and hand-offs. */
export function jobSkill(job: WorkJob): { description: string; body: string } {
  return { description: job.name.trim(), body: `# ${job.name}\n\n${jobInstructions(job)}\n` }
}

const digest = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16)
const skillDigest = (s: { description: string; body: string }) => digest(JSON.stringify([s.description.replace(/\s+/g, ' ').trim(), s.body.trim()]))

/** Undefined when the skill is gone; empty when its file can't be read, which matches nothing. */
function agentSkillDigest(job: WorkJob): string | undefined {
  if (!job.agent || !job.skill) return undefined
  try {
    const skill = readSkill(job.agent, job.skill)
    return skillDigest({ description: String(skill.description), body: skill.body })
  } catch (err) {
    return err instanceof SkillNotFoundError ? undefined : ''
  }
}

function toolsByApp(job: WorkJob): Record<string, string[]> {
  return { ...Object.fromEntries(job.apps.map((a) => [a, [] as string[]])), ...(job.tools ?? {}) }
}

/** How a job linked to an agent's skill compares with it; undefined when it isn't linked to one. */
export function jobLink(job: WorkJob): JobLink | undefined {
  if (!job.agent || !job.skill) return undefined
  const synced = job.synced
  const newTools: Record<string, string[]> = {}
  for (const [app, tools] of Object.entries(toolsByApp(job))) {
    const had = synced?.tools[app]
    const added = had ? tools.filter((t) => !had.includes(t)) : tools
    if (!had || added.length) newTools[app] = added
  }
  const newExamples = job.examples.map((e) => e.input).filter((input) => !synced?.examples.includes(digest(input)))
  const mine = skillDigest(jobSkill(job))
  const theirs = agentSkillDigest(job)
  const link = (state: JobLinkState, textChanged: boolean): JobLink => ({ state, textChanged, newTools, newExamples })
  if (theirs === undefined) return link('missing', true)
  const same = mine === theirs
  // Linked before `synced` was kept: which side changed isn't known.
  if (!synced) return same ? link('current', false) : link('both-changed', true)
  const jobChanged = !same && mine !== synced.job
  const agentChanged = !same && theirs !== synced.skill
  if (jobChanged) return link(agentChanged ? 'both-changed' : 'job-changed', true)
  if (Object.keys(newTools).length || newExamples.length) return link('job-changed', false)
  return link(agentChanged ? 'agent-changed' : 'current', false)
}

/** Notes that the agent now has the job. `keepSkill` when its skill wasn't rewritten, so edits made there still count as such. */
export function markJobSynced(jobId: string, options: { tools?: Record<string, string[]>; keepSkill?: boolean } = {}): void {
  const job = getJob(jobId)
  const skill = job && agentSkillDigest(job)
  if (!job || !skill) return
  const mine = skillDigest(jobSkill(job))
  setJobSynced(jobId, {
    job: mine,
    skill: options.keepSkill && job.synced && skill !== mine ? job.synced.skill : skill,
    tools: { ...toolsByApp(job), ...(options.tools ?? {}) },
    examples: job.examples.map((e) => digest(e.input)),
  })
}

/** Before a job is edited: a job linked before `synced` was kept, and still
 * matching its skill, starts keeping it, so the edit can be told apart. */
export function startJobSync(jobId: string): void {
  const job = getJob(jobId)
  if (job && !job.synced && jobLink(job)?.state === 'current') markJobSynced(jobId)
}

/** For a change made to an agent and its job at once, such as a taught rule.
 * Call it before; the function it returns, called after with the changed job,
 * keeps each side that was up to date marked so. */
export function holdJobLinks(agent: string): (jobId: string) => void {
  const before = new Map<string, { synced: JobSynced; job: boolean; skill: boolean }>()
  for (const job of readAllJobs()) {
    if (job.agent !== agent || !job.synced) continue
    before.set(job.id, { synced: job.synced, job: skillDigest(jobSkill(job)) === job.synced.job, skill: agentSkillDigest(job) === job.synced.skill })
  }
  return (jobId) => {
    const held = before.get(jobId)
    const job = getJob(jobId)
    const skill = job && agentSkillDigest(job)
    if (!held || !job || !skill) return
    setJobSynced(jobId, { ...held.synced, ...(held.job ? { job: skillDigest(jobSkill(job)) } : {}), ...(held.skill ? { skill } : {}) })
  }
}
