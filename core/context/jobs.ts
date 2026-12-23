// The work in a space: the recurring jobs people do there, and how they do
// each one. Kept in <scheduler dir>/context/jobs.json; shown on the
// Context page's work list and job pages.
//
// A job is what Build an agent starts from: its steps, rules and hand-offs
// become the agent's instructions, its apps the tools it's offered, and its
// examples the agent's first tests. A job with `draft` is a suggestion
// (from emails a person pasted) that waits until someone adds it.
import { randomBytes } from 'node:crypto'
import { DEFAULT_SPACE_ID, matchesSpace, normalizeSpaceId } from '../spaces.js'
import { ContextError } from './notes.js'
import { readList, textOf, writeList } from './lists.js'

export type JobPer = 'day' | 'week' | 'month'

export interface JobVolume {
  count: number
  per: JobPer
}

export interface JobRule {
  text: string
  /** Where it came from: written by a person, or taught by correcting an agent. */
  from?: 'you' | 'correction'
}

export interface JobHandoff {
  /** When to stop and hand the work to a person. */
  when: string
  /** Who, or where, it goes. */
  to: string
}

export interface JobExample {
  /** What came in: the customer's message, the request. */
  input: string
  /** What the person did about it. */
  outcome?: string
  date?: string
}

export interface WorkJob {
  id: string
  space?: string
  name: string
  summary?: string
  volume?: JobVolume
  doneBy?: string
  startsFrom?: string
  /** Workspace MCP app names the job uses. */
  apps: string[]
  steps: string[]
  rules: JobRule[]
  handoffs: JobHandoff[]
  examples: JobExample[]
  /** Context documents (library ids) that explain the job. */
  docs: string[]
  /** The agent that does this job now. */
  agent?: string
  draft?: { by: string; reason: string }
  createdAt: string
  updatedAt: string
}

const FILE = 'jobs.json'
const MAX_JOBS = 200
const PERS: JobPer[] = ['day', 'week', 'month']

export type JobInput = Partial<Omit<WorkJob, 'id' | 'createdAt' | 'updatedAt' | 'draft'>>

function list<T>(v: unknown, max: number, each: (x: unknown) => T | undefined): T[] {
  return Array.isArray(v) ? v.map(each).filter((x): x is T => x !== undefined).slice(0, max) : []
}

function checkVolume(v: unknown): JobVolume | undefined {
  if (!v || typeof v !== 'object') return undefined
  const { count, per } = v as Record<string, unknown>
  const n = typeof count === 'number' ? count : Number(count)
  if (!Number.isFinite(n) || n <= 0) return undefined
  return { count: Math.min(Math.round(n * 10) / 10, 100_000), per: PERS.includes(per as JobPer) ? (per as JobPer) : 'week' }
}

/** The fields a job may have, cleaned; `old` fills in what `input` leaves out. */
function checkJob(input: JobInput, old?: WorkJob): Omit<WorkJob, 'id' | 'createdAt' | 'updatedAt' | 'draft' | 'agent'> {
  const has = (k: keyof JobInput) => Object.prototype.hasOwnProperty.call(input, k)
  const name = has('name') ? textOf(input.name, 120) : old?.name
  if (!name) throw new ContextError('a job needs a name, e.g. "Process refund requests"')
  const pick = <K extends keyof JobInput, T>(k: K, clean: (v: unknown) => T, fallback: T): T => (has(k) ? clean(input[k]) : fallback)
  const spaceId = normalizeSpaceId(has('space') ? input.space : old?.space)
  return {
    ...(spaceId !== DEFAULT_SPACE_ID ? { space: spaceId } : {}),
    name,
    ...optional('summary', pick('summary', (v) => textOf(v, 600), old?.summary)),
    ...optional('volume', pick('volume', checkVolume, old?.volume)),
    ...optional('doneBy', pick('doneBy', (v) => textOf(v, 80), old?.doneBy)),
    ...optional('startsFrom', pick('startsFrom', (v) => textOf(v, 160), old?.startsFrom)),
    apps: pick('apps', (v) => [...new Set(list(v, 20, (x) => textOf(x, 80)))], old?.apps ?? []),
    steps: pick('steps', (v) => list(v, 30, (x) => textOf(x, 400)), old?.steps ?? []),
    rules: pick('rules', (v) => list(v, 30, (x) => {
      const r = (typeof x === 'string' ? { text: x } : x) as Record<string, unknown> | null
      const text = textOf(r?.text, 400)
      return text ? { text, ...(r?.from === 'correction' ? { from: 'correction' as const } : {}) } : undefined
    }), old?.rules ?? []),
    handoffs: pick('handoffs', (v) => list(v, 20, (x) => {
      const h = x as Record<string, unknown> | null
      const when = textOf(h?.when, 300)
      return when ? { when, to: textOf(h?.to, 120) ?? 'a person' } : undefined
    }), old?.handoffs ?? []),
    examples: pick('examples', (v) => list(v, 20, (x) => {
      const e = x as Record<string, unknown> | null
      const text = textOf(e?.input, 4000)
      if (!text) return undefined
      const outcome = textOf(e?.outcome, 2000)
      const date = textOf(e?.date, 20)
      return { input: text, ...(outcome ? { outcome } : {}), ...(date ? { date } : {}) }
    }), old?.examples ?? []),
    docs: pick('docs', (v) => [...new Set(list(v, 20, (x) => textOf(x, 60)))], old?.docs ?? []),
  }
}

function optional<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return (value === undefined ? {} : { [key]: value }) as { [P in K]?: V }
}

export function readAllJobs(): WorkJob[] {
  return readList<WorkJob>(FILE)
}

/** A space's jobs, suggestions included. */
export function readJobs(space?: string): WorkJob[] {
  return readAllJobs().filter((j) => matchesSpace(j.space, space))
}

export function getJob(id: string): WorkJob | undefined {
  return readAllJobs().find((j) => j.id === id)
}

/** Adds a job; with `draft`, a suggestion that waits for a person. */
export function createJob(input: JobInput, draft?: { by: string; reason: string }, now = new Date()): WorkJob {
  const all = readAllJobs()
  if (all.length >= MAX_JOBS) throw new ContextError(`a workspace can have up to ${MAX_JOBS} jobs`)
  const job: WorkJob = {
    id: `job_${randomBytes(5).toString('hex')}`,
    ...checkJob(input),
    ...(draft ? { draft: { by: draft.by.slice(0, 60), reason: draft.reason.trim().slice(0, 600) } } : {}),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  }
  writeList(FILE, [...all, job])
  return job
}

function change(id: string, edit: (old: WorkJob) => WorkJob): WorkJob {
  const all = readAllJobs()
  const i = all.findIndex((j) => j.id === id)
  if (i < 0) throw new ContextError('no such job')
  all[i] = { ...edit(all[i]!), updatedAt: new Date().toISOString() }
  writeList(FILE, all)
  return all[i]!
}

export function updateJob(id: string, input: JobInput): WorkJob {
  return change(id, (old) => ({
    id: old.id,
    ...checkJob(input, old),
    ...(old.agent ? { agent: old.agent } : {}),
    ...(old.draft ? { draft: old.draft } : {}),
    createdAt: old.createdAt,
    updatedAt: old.updatedAt,
  }))
}

/** A suggestion becomes one of the space's jobs. */
export function acceptJob(id: string): WorkJob {
  return change(id, ({ draft: _d, ...rest }) => rest)
}

/** Records the agent built for (or given) the job; undefined clears it. */
export function setJobAgent(id: string, agent: string | undefined): WorkJob {
  return change(id, ({ agent: _a, ...rest }) => (agent ? { ...rest, agent } : rest))
}

export function deleteJob(id: string): boolean {
  const all = readAllJobs()
  const next = all.filter((j) => j.id !== id)
  if (next.length === all.length) return false
  writeList(FILE, next)
  return true
}

/** How often a job comes up, per week, for ranking (0 when unknown). */
export function perWeek(volume?: JobVolume): number {
  if (!volume) return 0
  return volume.per === 'day' ? volume.count * 5 : volume.per === 'month' ? volume.count / 4.3 : volume.count
}

export interface JobReadiness {
  described: boolean
  examples: number
  /** Its apps that aren't connected, or have no key yet. */
  appsMissing: string[]
  /** Described, with an example, and every app it uses ready. */
  ready: boolean
}

export function jobReadiness(job: WorkJob, readyApps: Set<string>): JobReadiness {
  const appsMissing = job.apps.filter((a) => !readyApps.has(a))
  const described = job.steps.length > 0
  return { described, examples: job.examples.length, appsMissing, ready: described && job.examples.length > 0 && appsMissing.length === 0 }
}

/** The job to automate next: ready, no agent yet, and coming up most often. */
export function automateNext(jobs: WorkJob[], readyApps: Set<string>): WorkJob | undefined {
  return jobs
    .filter((j) => !j.draft && !j.agent && jobReadiness(j, readyApps).ready)
    .sort((a, b) => perWeek(b.volume) - perWeek(a.volume) || b.examples.length - a.examples.length)[0]
}

/** The instructions an agent built for this job starts with. */
export function jobInstructions(job: WorkJob, spaceRules: string[] = []): string {
  const parts: string[] = []
  if (job.summary) parts.push(job.summary)
  if (job.steps.length) parts.push(`How to do it:\n${job.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`)
  const rules = [...spaceRules, ...job.rules.map((r) => r.text)]
  if (rules.length) parts.push(`Rules:\n${rules.map((r) => `- ${r}`).join('\n')}`)
  if (job.handoffs.length) parts.push(`Hand it to a person when:\n${job.handoffs.map((h) => `- ${h.when} → ${h.to}`).join('\n')}`)
  return parts.join('\n\n')
}
