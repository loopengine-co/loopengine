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
import { readLibrary } from './library.js'
import { ContextError, readList, textOf, writeList } from './lists.js'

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

/** One answer to a question Context Builder asked: a rule, or a hand-off. */
export interface JobAnswer {
  label: string
  rule?: string
  handoff?: JobHandoff
}

export interface JobQuestion {
  question: string
  options: JobAnswer[]
}

/** What Context Builder drafted for the job, until a person uses or drops it. */
export interface JobProposal {
  /** What should be true when the job is done. */
  result?: string
  steps: string[]
  questions: JobQuestion[]
  /** Suggested remote tool names per connected app (`appName -> remote[]`). */
  tools?: Record<string, string[]>
  /** Connected apps whose tool catalogs were offered to Context Builder when drafting `tools`. */
  offeredApps?: string[]
  /** Suggested short semantic Skill ID (e.g. "daily-activity-summary"). */
  skillId?: string
  /** The documents (library ids) AI read parts of to draft `steps`. */
  readDocs?: string[]
  by: string
  at: string
}

export interface JobDraft {
  by: string
  reason: string
  agent?: string
}

/** The model an agent built from the job starts on. */
export interface JobModel {
  provider: string
  model: string
}

/** The model Context Builder suggested for the job, and why. */
export interface JobSuggestedModel extends JobModel {
  why: string
  /** The job's steps or tools were changed since. */
  stale?: boolean
}

/** A linked job and its skill as they were when they last matched, to tell
 * later which of the two changed (web/job-skill-sync.ts). */
export interface JobSynced {
  /** Digest of the skill the job made. */
  job: string
  /** Digest of the skill on the agent. */
  skill: string
  /** Tools the agent was given for the job, per app; an empty list means the app's default ones. */
  tools: Record<string, string[]>
  /** Digests of the examples added to the agent's tests. */
  examples: string[]
}

export interface WorkJob {
  id: string
  space?: string
  name: string
  summary?: string
  /** What should be true when this job is done (the required outcome). */
  result?: string
  volume?: JobVolume
  doneBy?: string
  startsFrom?: string
  /** Workspace MCP app names the job uses. */
  apps: string[]
  /** Specific remote tool names needed per app (`appName -> remote[]`). When
   * set for an app, Build Agent / Add as a Skill attaches ONLY those tools. */
  tools?: Record<string, string[]>
  steps: string[]
  rules: JobRule[]
  handoffs: JobHandoff[]
  examples: JobExample[]
  /** Context documents (library ids) that explain the job. */
  docs: string[]
  /** The agent that does this job now. */
  agent?: string
  /** The skill on `agent` that holds this job, when added to an existing agent. */
  skill?: string
  /** What the agent was last given, while linked to a skill. */
  synced?: JobSynced
  /** Preferred short semantic Skill ID (e.g. "daily-activity-summary"),
   * suggested by Context Builder or edited by the user before creating the Skill. */
  skillId?: string
  /** The model a person chose for the agent built from this job. */
  model?: JobModel
  /** Used when the person hasn't chosen one. */
  suggestedModel?: JobSuggestedModel
  /** The agent whose runs it was suggested from: the natural one to give it to. */
  fromAgent?: string
  /** A suggestion: who made it and why; `agent` when it came from that agent's runs. */
  draft?: JobDraft
  proposal?: JobProposal
  /** The documents AI read parts of to draft the steps the job has now. */
  readDocs?: string[]
  createdAt: string
  updatedAt: string
}

const FILE = 'jobs.json'
const MAX_JOBS = 200
const PERS: JobPer[] = ['day', 'week', 'month']
const SKILL_ID_MAX = 36

const CLAUSE_NOISE = new Set(['what', 'which', 'who', 'how', 'that', 'when', 'where', 'and', 'then'])
const GENERIC_PURPOSE_VERBS = new Set(['find', 'get', 'discover', 'collect', 'gather', 'identify'])
const JOB_STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'to', 'for', 'of', 'in', 'on', 'at', 'by', 'with', 'from',
  'into', 'about', 'over', 'under', 'through', 'via', 'using', 'use', 'as', 'if', 'when', 'where',
  'while', 'then', 'what', 'which', 'who', 'how', 'this', 'that', 'these', 'those', 'it', 'its',
  'my', 'our', 'your', 'their', 'me', 'us', 'you', 'them', 'all', 'any', 'some', 'each', 'every',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'has', 'have', 'had', 'do', 'does', 'did',
  'done', 'can', 'could', 'will', 'would', 'should', 'just', 'also', 'very', 'related', 'relevant',
  'result', 'results', 'output', 'thing', 'things', 'stuff', 'info', 'information',
])

function toJobWords(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/['’](?:re|ve|ll|d|t|m)\b/g, '')
    .replace(/\bstart\s+up(s?)\b/g, 'startup$1')
    .replace(/\bfollow\s+up(s?)\b/g, 'followup$1')
    .replace(/\bcheck\s+in(s?)\b/g, 'checkin$1')
    .replace(/\bsign\s+up(s?)\b/g, 'signup$1')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
}

/** Normalizes any free-form string into a valid lowercase hyphenated Skill ID
 * (`[a-z0-9]+(-[a-z0-9]+)*`), capped cleanly on a word boundary. */
export function normalizeSkillId(raw: unknown, maxLen = SKILL_ID_MAX): string | undefined {
  if (typeof raw !== 'string') return undefined
  const words = toJobWords(raw)
  if (!words.length) return undefined
  let out = ''
  for (const w of words) {
    if (!out) out = w.slice(0, maxLen)
    else if (out.length + 1 + w.length <= maxLen) out = `${out}-${w}`
    else break
  }
  return out || undefined
}

/** Derives a short, descriptive Skill ID capturing what a job actually does
 * (preferring an explicit or AI-suggested `preferredSkillId` when present, and
 * otherwise focusing on the job's core purpose clause instead of chopping the
 * first few words). Deduplicates against `taken`. */
export function skillIdForJob(jobName: string, taken: Set<string> = new Set(), preferredSkillId?: string): string {
  let base = normalizeSkillId(preferredSkillId)
  if (!base) {
    const rawWords = toJobWords(jobName)
    const rawSlug = rawWords.join('-')
    if (rawWords.length > 0 && rawWords.length <= 4 && rawSlug.length <= 28 && !rawWords.some((w) => CLAUSE_NOISE.has(w))) {
      base = rawSlug
    } else {
      const deliveryMatch = jobName.match(/^(.+?)\s+(?:and|then|,)\s+(?:send|post|email|message|dm|notify|deliver|share|forward|report)\b.*$/i)
      let focused = jobName
      if (deliveryMatch) {
        const leadingMeaningful = toJobWords(deliveryMatch[1]!).filter((w) => !JOB_STOP_WORDS.has(w))
        if (leadingMeaningful.length >= 2) focused = deliveryMatch[1]!
      }
      const purposeMatch = focused.match(
        /\bto\s+(find|discover|get|collect|gather|identify|generate|create|build|write|draft|produce|extract|summarize|monitor|track)\s+(.+)$/i,
      )
      let chosen: string[]
      if (purposeMatch) {
        const verb = purposeMatch[1]!.toLowerCase()
        const goalMeaningful = toJobWords(purposeMatch[2]!).filter((w) => !JOB_STOP_WORDS.has(w))
        if (goalMeaningful.length >= 2) {
          chosen = GENERIC_PURPOSE_VERBS.has(verb) && goalMeaningful.length >= 3 ? goalMeaningful : [verb, ...goalMeaningful]
        } else {
          const fallback = toJobWords(focused).filter((w) => !JOB_STOP_WORDS.has(w))
          chosen = fallback.length ? fallback : rawWords
        }
      } else {
        const fallback = toJobWords(focused).filter((w) => !JOB_STOP_WORDS.has(w))
        chosen = fallback.length ? fallback : rawWords
      }
      let slug = ''
      let count = 0
      for (const w of chosen) {
        if (count >= 4) break
        if (!slug) {
          slug = w.slice(0, 28)
          count++
        } else if (slug.length + 1 + w.length <= 28) {
          slug = `${slug}-${w}`
          count++
        } else {
          break
        }
      }
      base = slug || 'job'
    }
  }
  let id = base
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`
  return id
}

export type JobInput = Partial<Omit<WorkJob, 'id' | 'createdAt' | 'updatedAt' | 'draft' | 'suggestedModel' | 'readDocs'>>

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

function cleanToolMap(v: unknown): Record<string, string[]> | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined
  const out: Record<string, string[]> = {}
  let apps = 0
  for (const [rawApp, rawList] of Object.entries(v as Record<string, unknown>)) {
    if (apps >= 20) break
    const app = textOf(rawApp, 80)
    if (!app || !Array.isArray(rawList)) continue
    const tools = [...new Set(list(rawList, 50, (x) => textOf(x, 120)))]
    if (!tools.length) continue
    out[app] = tools
    apps++
  }
  return Object.keys(out).length ? out : undefined
}

/** One usual step (may include indented sub-steps or sub-bullets on extra lines). */
function stepOf(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  const s = v.replace(/\r\n?/g, '\n').trim()
  return s ? s.slice(0, 2000) : undefined
}

/** Formats one step for prompt text, indenting any nested sub-lines under the numbered item. */
export function formatJobStep(step: string, index: number): string {
  const lines = step.replace(/\r\n?/g, '\n').split('\n')
  const head = lines[0]?.trim() ?? ''
  if (lines.length <= 1) return `${index + 1}. ${head}`
  const rest = lines
    .slice(1)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `   ${line}`)
  return [`${index + 1}. ${head}`, ...rest].join('\n')
}

function checkModel(v: unknown): JobModel | undefined {
  const { provider, model } = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const p = textOf(provider, 40)
  const m = textOf(model, 120)
  return p && m ? { provider: p, model: m } : undefined
}

/** The fields a job may have, cleaned; `old` fills in what `input` leaves out. */
function checkJob(input: JobInput, old?: WorkJob): Omit<WorkJob, 'id' | 'createdAt' | 'updatedAt' | 'draft' | 'agent' | 'skill' | 'synced' | 'suggestedModel' | 'readDocs'> {
  const has = (k: keyof JobInput) => Object.prototype.hasOwnProperty.call(input, k)
  const name = has('name') ? textOf(input.name, 120) : old?.name
  if (!name) throw new ContextError('a job needs a name, e.g. "Process refund requests"')
  const pick = <K extends keyof JobInput, T>(k: K, clean: (v: unknown) => T, fallback: T): T => (has(k) ? clean(input[k]) : fallback)
  const spaceId = normalizeSpaceId(has('space') ? input.space : old?.space)
  let apps = pick('apps', (v) => [...new Set(list(v, 20, (x) => textOf(x, 80)))], old?.apps ?? [])
  let tools = pick('tools', cleanToolMap, old?.tools)
  if (has('apps') && !has('tools') && tools) {
    const allowed = new Set(apps)
    const pruned = Object.fromEntries(Object.entries(tools).filter(([a]) => allowed.has(a)))
    tools = Object.keys(pruned).length ? pruned : undefined
  }
  if (tools) {
    apps = [...new Set([...apps, ...Object.keys(tools)])].slice(0, 20)
  }
  return {
    ...(spaceId !== DEFAULT_SPACE_ID ? { space: spaceId } : {}),
    name,
    ...optional('skillId', pick('skillId', (v) => normalizeSkillId(v), old?.skillId)),
    ...optional('model', pick('model', checkModel, old?.model)),
    ...optional('summary', pick('summary', (v) => textOf(v, 600), old?.summary)),
    ...optional('result', pick('result', (v) => textOf(v, 600), old?.result)),
    ...optional('volume', pick('volume', checkVolume, old?.volume)),
    ...optional('doneBy', pick('doneBy', (v) => textOf(v, 80), old?.doneBy)),
    ...optional('startsFrom', pick('startsFrom', (v) => textOf(v, 160), old?.startsFrom)),
    apps,
    ...optional('tools', tools),
    steps: pick('steps', (v) => list(v, 30, stepOf), old?.steps ?? []),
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
export function createJob(input: JobInput, draft?: JobDraft, now = new Date()): WorkJob {
  const all = readAllJobs()
  if (all.length >= MAX_JOBS) throw new ContextError(`a workspace can have up to ${MAX_JOBS} jobs`)
  const job: WorkJob = {
    id: `job_${randomBytes(5).toString('hex')}`,
    ...checkJob(input),
    ...(draft ? { draft: { by: draft.by.slice(0, 60), reason: draft.reason.trim().slice(0, 600), ...(draft.agent ? { agent: draft.agent } : {}) } } : {}),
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

/** The documents behind a job's drafted result & steps: the draft's when
 * they come from it, edited or not; none when nothing is left of what AI drafted. */
function docsBehind(steps: string[], result: string | undefined, old: WorkJob): string[] | undefined {
  if (JSON.stringify(steps) === JSON.stringify(old.steps) && (result ?? '') === (old.result ?? '')) return old.readDocs
  const keepsAny = (from: string[] | undefined) => Boolean(from?.some((s) => steps.includes(s)))
  const keepsResult = (from: string | undefined) => Boolean(from && result && from === result)
  if (keepsAny(old.proposal?.steps) || keepsResult(old.proposal?.result)) return old.proposal!.readDocs
  return keepsAny(old.steps) || keepsResult(old.result) ? old.readDocs : undefined
}

export function updateJob(id: string, input: JobInput): WorkJob {
  return change(id, (old) => {
    const next = checkJob(input, old)
    const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
    const suggested = old.suggestedModel
    const readDocs = docsBehind(next.steps, next.result, old)
    return {
      id: old.id,
      ...next,
      // It was suggested for the result, steps and tools the job had then.
      ...(suggested ? { suggestedModel: same(next.result, old.result) && same(next.steps, old.steps) && same(next.tools, old.tools) ? suggested : { ...suggested, stale: true } } : {}),
      ...(old.agent ? { agent: old.agent } : {}),
      ...(old.skill ? { skill: old.skill } : {}),
      ...(old.synced ? { synced: old.synced } : {}),
      ...(old.fromAgent ? { fromAgent: old.fromAgent } : {}),
      ...(old.draft ? { draft: old.draft } : {}),
      ...(old.proposal ? { proposal: old.proposal } : {}),
      ...(readDocs?.length ? { readDocs } : {}),
      createdAt: old.createdAt,
      updatedAt: old.updatedAt,
    }
  })
}

/** Saves (or, with undefined, drops) the model Context Builder suggested. */
export function setJobSuggestedModel(id: string, suggested: JobSuggestedModel | undefined): WorkJob {
  return change(id, ({ suggestedModel: _m, ...rest }) => (suggested ? { ...rest, suggestedModel: suggested } : rest))
}

/** A suggestion becomes one of the space's jobs. */
export function acceptJob(id: string): WorkJob {
  return change(id, ({ draft, ...rest }) => (draft?.agent ? { ...rest, fromAgent: draft.agent } : rest))
}

/** Records the agent (and optional skill) built for or given the job; undefined clears both. */
export function setJobAgent(id: string, agent: string | undefined, skill?: string): WorkJob {
  const cleanSkill = agent ? textOf(skill, 80) : undefined
  return change(id, ({ agent: _a, skill: _s, synced: _y, ...rest }) => (agent ? { ...rest, agent, ...(cleanSkill ? { skill: cleanSkill } : {}) } : rest))
}

/** Records what a linked job's agent was last given. */
export function setJobSynced(id: string, synced: JobSynced): WorkJob {
  return change(id, (old) => ({ ...old, synced }))
}

/** Unlinks a deleted agent from every job that pointed to it (clearing both
 * `agent` and `skill`). Returns how many jobs were updated. */
export function clearAgentFromJobs(agentName: string): number {
  const all = readAllJobs()
  let cleared = 0
  const now = new Date().toISOString()
  const next = all.map((j) => {
    if (j.agent !== agentName) return j
    cleared++
    const { agent: _a, skill: _s, synced: _y, ...rest } = j
    return { ...rest, updatedAt: now }
  })
  if (cleared > 0) writeList(FILE, next)
  return cleared
}

/** Unlinks a deleted skill from any job that pointed to it on `agentName`
 * (clearing both `agent` and `skill`). Returns how many jobs were updated. */
export function clearSkillFromJobs(agentName: string, skillId: string): number {
  const all = readAllJobs()
  let cleared = 0
  const now = new Date().toISOString()
  const next = all.map((j) => {
    if (j.agent !== agentName || j.skill !== skillId) return j
    cleared++
    const { agent: _a, skill: _s, synced: _y, ...rest } = j
    return { ...rest, updatedAt: now }
  })
  if (cleared > 0) writeList(FILE, next)
  return cleared
}

/** Appends a rule taught from a human correction onto the job linked to
 * `agent` (matching `skill` when provided). No-op if no linked job matches
 * or the same rule is already present on it. */
export function addJobCorrectionRule(agent: string, rule: string, skill?: string): WorkJob | undefined {
  const text = textOf(rule, 400)
  if (!text) return undefined
  const owned = readAllJobs().filter((j) => !j.draft && j.agent === agent)
  if (!owned.length) return undefined
  const skillId = textOf(skill, 80)
  let target: WorkJob | undefined
  if (skillId) {
    target = owned.find((j) => j.skill === skillId)
    if (!target) {
      const main = owned.filter((j) => !j.skill)
      if (main.length === 1) target = main[0]
    }
  } else {
    target = owned.find((j) => !j.skill) ?? (owned.length === 1 ? owned[0] : undefined)
  }
  if (!target) return undefined
  if (target.rules.some((r) => r.text.trim().toLowerCase() === text.toLowerCase())) return target
  return updateJob(target.id, { rules: [...target.rules, { text, from: 'correction' }] })
}

/** Saves (or, with undefined, drops) what Context Builder drafted for the job. */
export function setJobProposal(id: string, proposal: JobProposal | undefined): WorkJob {
  const cleanedResult = proposal ? textOf(proposal.result, 600) : undefined
  const cleanedTools = proposal ? cleanToolMap(proposal.tools) : undefined
  const cleanedOffered = proposal?.offeredApps
    ? [...new Set(proposal.offeredApps.map((a) => textOf(a, 80)).filter((a): a is string => Boolean(a)))]
    : undefined
  const cleanedSkillId = proposal ? normalizeSkillId(proposal.skillId) : undefined
  const hasContent = Boolean(proposal && (cleanedResult || proposal.steps.length || proposal.questions.length || cleanedTools))
  const nextProposal = proposal && hasContent
    ? {
        ...(cleanedResult ? { result: cleanedResult } : {}),
        steps: proposal.steps,
        questions: proposal.questions,
        ...(cleanedTools ? { tools: cleanedTools } : {}),
        ...(cleanedTools && cleanedOffered?.length ? { offeredApps: cleanedOffered } : {}),
        ...(cleanedSkillId ? { skillId: cleanedSkillId } : {}),
        ...((cleanedResult || proposal.steps.length) && proposal.readDocs?.length ? { readDocs: proposal.readDocs } : {}),
        by: proposal.by,
        at: proposal.at,
      }
    : undefined
  return change(id, ({ proposal: _p, ...rest }) => (nextProposal ? { ...rest, proposal: nextProposal } : rest))
}

/** The drafted result, steps & suggested tools become the job's (`use`), or are dropped; its questions stay. */
export function settleProposedSteps(id: string, use: boolean): WorkJob {
  const job = getJob(id)
  const hasResult = Boolean(job?.proposal?.result)
  const hasSteps = Boolean(job?.proposal?.steps.length)
  const hasTools = Boolean(job?.proposal?.tools && Object.keys(job.proposal.tools).length)
  if (!job?.proposal || (!hasResult && !hasSteps && !hasTools)) throw new ContextError('this job has no drafted result, steps, or tools')
  if (use) {
    const patch: JobInput = {}
    if (hasResult) patch.result = job.proposal.result
    if (hasSteps) patch.steps = job.proposal.steps
    if (hasTools) {
      const nextTools = { ...job.proposal.tools! }
      const nextToolApps = Object.keys(nextTools)
      const offered = job.proposal.offeredApps ? new Set(job.proposal.offeredApps) : undefined
      // Keep bare apps (no tools picked) that were not offered to Context Builder
      // (e.g., disconnected or non-tool apps), while dropping any old app that had
      // picked tools or was offered to the drafter and left out of the new draft.
      const preservedBareApps = job.apps.filter((a) => {
        if (nextToolApps.includes(a)) return false
        if (job.tools?.[a]?.length) return false
        return offered ? !offered.has(a) : true
      })
      patch.tools = nextTools
      patch.apps = [...new Set([...nextToolApps, ...preservedBareApps])]
    }
    if (job.proposal.skillId && (hasResult || hasSteps || !job.skillId)) patch.skillId = job.proposal.skillId
    updateJob(id, patch)
    // The model was suggested for this very draft.
    if (job.suggestedModel) setJobSuggestedModel(id, job.suggestedModel)
  }
  return setJobProposal(id, { ...job.proposal, result: undefined, steps: [], tools: undefined, offeredApps: undefined, skillId: undefined })
}

/** Answers one of Context Builder's questions: with an option it offered, or the
 * person's own words (kept as a rule). The answer is added to the job's rules
 * or hand-offs, and the question goes. */
export function answerJobQuestion(id: string, question: number, answer: { option?: number; text?: string }): WorkJob {
  const job = getJob(id)
  const q = job?.proposal?.questions[question]
  if (!job || !q) throw new ContextError('no such question')
  const own = textOf(answer.text, 400)
  const picked = own ? { label: own, rule: own } : typeof answer.option === 'number' ? q.options[answer.option] : undefined
  if (!picked) throw new ContextError('pick one of the answers, or write your own')
  if (picked.handoff) updateJob(id, { handoffs: [...job.handoffs, picked.handoff] })
  else if (picked.rule) updateJob(id, { rules: [...job.rules, { text: picked.rule }] })
  const left = job.proposal!.questions.filter((_, i) => i !== question)
  return setJobProposal(id, { ...job.proposal!, questions: left })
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
  /** Has a result or usual steps, and every app it uses is ready. */
  ready: boolean
}

export function jobReadiness(job: WorkJob, readyApps: Set<string>): JobReadiness {
  const appsMissing = job.apps.filter((a) => !readyApps.has(a))
  const described = Boolean(job.result?.trim()) || job.steps.length > 0
  return { described, examples: job.examples.length, appsMissing, ready: described && appsMissing.length === 0 }
}

/** The job to automate next: ready (has result or usual steps + apps ready), no agent yet, and coming up most often. */
export function automateNext(jobs: WorkJob[], readyApps: Set<string>): WorkJob | undefined {
  return jobs
    .filter((j) => !j.draft && !j.agent && jobReadiness(j, readyApps).ready)
    .sort((a, b) => perWeek(b.volume) - perWeek(a.volume) || b.examples.length - a.examples.length)[0]
}

/** The Skill body content an agent gets for this job: its result, usual steps, attached documents, rules, and hand-offs. */
export function jobInstructions(job: WorkJob, spaceRules: string[] = []): string {
  const parts: string[] = []
  const result = job.result?.trim()
  if (result) {
    parts.push(`Result (what should be true when this job is done):\n${result}`)
  }
  if (job.steps.length) {
    parts.push(
      `How it is normally done:\nThese steps are a guide. If one doesn't fit, find another way to reach the result within the rules. If you still can't, ask a person — or if running unattended, report clearly what blocked you.\n${job.steps.map(formatJobStep).join('\n')}`,
    )
  } else if (result) {
    parts.push(
      `Work out the steps needed to reach this result within the rules. If you can't, ask a person — or if running unattended, report clearly what blocked you.`,
    )
  }
  if (job.docs.length) {
    const byId = new Map(readLibrary().map((d) => [d.id, d]))
    const docLines = job.docs
      .map((id) => {
        const doc = byId.get(id)
        return doc ? `- ${doc.title} (${doc.id})` : undefined
      })
      .filter((x): x is string => Boolean(x))
    if (docLines.length) {
      parts.push(`Reference documents (read with system_context_documents using the document id):\n${docLines.join('\n')}`)
    }
  }
  const rules = [...spaceRules, ...job.rules.map((r) => r.text)]
  if (rules.length) parts.push(`Rules:\n${rules.map((r) => `- ${r}`).join('\n')}`)
  if (job.handoffs.length) parts.push(`Hand it to a person when:\n${job.handoffs.map((h) => `- ${h.when} → ${h.to}`).join('\n')}`)
  return parts.join('\n\n')
}
