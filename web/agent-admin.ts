// Agent job administration: listing an agent's jobs with schedules, runs,
// webhooks and evals; preparing runs; editing job contracts & delivery
// settings; migrating legacy schedule/workflow settings; and deleting agents.
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { checkRunDelivery, getAgentTriggerStore, listAgentTriggers } from '../core/agent-triggers.js'
import { clearAllAgentMemories } from '../core/memory.js'
import {
  agentRunMessage,
  clearAgentJobFields,
  migrateWorkflowsFile,
  readAgentJob,
  readAgentJobs,
  readAgentSkillInstructions,
  readLegacySkillDelivery,
  setAgentDelivery,
  setAgentJobFields,
  validateAgentParams,
  type AgentJob,
  type AgentJobDelivery,
  type AgentJobFields,
  type AgentJobModel,
} from '../core/agent-jobs.js'
import { checkOutputSchema, type JsonSchema } from '../core/utils/output-schema.js'
import { checkInputSpec, type InputSpec } from '../core/utils/input-schema.js'
import { agentScores, readAgentEvals, type AgentEvals, type AgentScores } from './agent-evals.js'
import { isAgentRunUnderWay, listAgentRuns, type AgentRun } from '../core/agent-runs.js'
import {
  cancelScheduledTask,
  deleteScheduledTask,
  describeSchedule,
  getSchedulerStore,
  listScheduledTasks,
  type ScheduledTask,
} from '../core/scheduler.js'
import { wallTimeAt, workspaceTimeZone } from '../core/utils/time-zone.js'

export class AgentAdminError extends Error {}

export interface AgentScheduleView {
  taskId: string
  status: string
  repeating: boolean
  describe: string
  name?: string
  notify: boolean
  params?: Record<string, string>
  nextRunAt?: string
  lastRunAt?: string
  lastStatus?: string
  waiting: boolean
}

export interface AgentJobView extends AgentJob {
  /** Its main schedule: a repeating one if it has one. */
  schedule?: AgentScheduleView
  /** Every live task that runs it, repeating ones first. */
  schedules: AgentScheduleView[]
  /** Its latest runs started by hand or by an app, newest first. */
  recentRuns: AgentRun[]
  /** Its webhook triggers that are on. */
  webhooks: number
  /** Its webhooks waiting for the sender's signing secret before they turn on. */
  webhooksWaiting: number
  /** Its webhooks turned off. */
  webhooksOff: number
  /** Its evidence: live scores from its runs, and its eval cases and rounds. */
  scores: AgentScores
  evals: AgentEvals
}

const RECENT_RUNS = 5

/** The live tasks that run an agent job: those carrying its id. */
function jobTasks(id: string, tasks: ScheduledTask[]): ScheduledTask[] {
  return tasks
    .filter((t) => t.workflow_id === id && t.status !== 'cancelled' && t.status !== 'done')
    .sort((a, b) => Number('every' in b.schedule) - Number('every' in a.schedule))
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** A schedule in words, in its time zone: "every day at 18:05", "every
 * Monday at 09:00", "every 10 minutes", "once on Nov 6 at 18:05". */
export function plainSchedule(schedule: ScheduledTask['schedule']): string {
  const zone = ('time_zone' in schedule && schedule.time_zone) || workspaceTimeZone()
  const at = (iso: string) => {
    const t = wallTimeAt(Date.parse(iso), zone)
    return { ...t, clock: `${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}` }
  }
  if ('run_at' in schedule) {
    if (Number.isNaN(Date.parse(schedule.run_at))) return `once at ${schedule.run_at}`
    const t = at(schedule.run_at)
    return `once on ${MONTHS[t.month - 1]} ${t.day} at ${t.clock}`
  }
  const m = /^(\d+)([mhdw])$/.exec(schedule.every)
  if (!m) return describeSchedule(schedule)
  const n = Number(m[1])
  const unit = m[2] as 'm' | 'h' | 'd' | 'w'
  const anchor = schedule.anchor && !Number.isNaN(Date.parse(schedule.anchor)) ? at(schedule.anchor) : undefined
  if (unit === 'm') return n === 1 ? 'every minute' : `every ${n} minutes`
  if (unit === 'h') return (n === 1 ? 'every hour' : `every ${n} hours`) + (anchor && n === 1 ? ` at :${String(anchor.minute).padStart(2, '0')}` : '')
  if (unit === 'd') return (n === 1 ? 'every day' : `every ${n} days`) + (anchor ? ` at ${anchor.clock}` : '')
  if (n === 1 && anchor) return `every ${WEEKDAYS[anchor.weekday]} at ${anchor.clock}`
  return (n === 1 ? 'every week' : `every ${n} weeks`) + (anchor ? ` on ${WEEKDAYS[anchor.weekday]} at ${anchor.clock}` : '')
}

function scheduleView(task: ScheduledTask): AgentScheduleView {
  return {
    taskId: task.task_id,
    status: task.status,
    repeating: 'every' in task.schedule,
    describe: plainSchedule(task.schedule),
    ...(task.task_name ? { name: task.task_name } : {}),
    notify: Boolean(task.notify),
    ...(task.params ? { params: task.params } : {}),
    ...(task.next_run_at ? { nextRunAt: task.next_run_at } : {}),
    ...(task.last_run_at ? { lastRunAt: task.last_run_at } : {}),
    ...(task.last_status ? { lastStatus: task.last_status } : {}),
    waiting: Boolean(task.pending) || task.status === 'awaiting_approval',
  }
}

/** Moves an agent's legacy workflows.yml and migrates any leftover non-`main`
 * skill-workflow schedules on an `index.ts` agent onto `main` (preserving the
 * referenced skill in `params.input`). Safe to call any time. */
export async function migrateAgentJobs(agentName: string, agentDir: string): Promise<void> {
  const moved = migrateWorkflowsFile(agentDir)
  const hasIndex = existsSync(join(agentDir, 'index.ts'))
  if (!moved.length && !hasIndex) return
  const carryLegacyDelivery = (skillId?: string) => {
    if (!hasIndex) return
    const main = readAgentJob(agentDir, 'main')
    if (main?.delivery) return
    const legacyDelivery = readLegacySkillDelivery(agentDir, skillId)
    if (legacyDelivery) setAgentDelivery(agentDir, 'main', legacyDelivery)
  }
  for (const task of await listScheduledTasks({ agent: agentName })) {
    if (task.status === 'cancelled') continue
    const match = !task.workflow_id && moved.find((m) => m.scheduleName && m.scheduleName === task.task_name)
    if (match) {
      if (hasIndex) {
        carryLegacyDelivery(match.id)
        const hasSkill = Boolean(readAgentSkillInstructions(agentDir, match.id))
        const prompt = hasSkill ? `Use the "${match.id}" skill.` : undefined
        await getSchedulerStore().update(task.task_id, (t) => t && { ...t, workflow_id: 'main', message: '', ...(prompt ? { params: { input: prompt } } : {}) })
      } else {
        await getSchedulerStore().update(task.task_id, (t) => t && { ...t, workflow_id: match.id, message: '' })
      }
      continue
    }
    if (hasIndex && task.workflow_id && task.workflow_id !== 'main') {
      const oldId = task.workflow_id
      carryLegacyDelivery(oldId)
      const existingInput = typeof task.params?.input === 'string' ? task.params.input.trim() : ''
      const otherParams = Object.entries(task.params ?? {}).filter(([k, v]) => k !== 'input' && String(v).trim())
      const hasSkill = Boolean(readAgentSkillInstructions(agentDir, oldId))
      let nextInput = existingInput
      if (!nextInput && hasSkill) nextInput = `Use the "${oldId}" skill.`
      if (otherParams.length) {
        const lines = otherParams.map(([k, v]) => `${k}: ${v}`).join('\n')
        nextInput = nextInput ? `${nextInput}\n\n${lines}` : lines
      }
      await getSchedulerStore().update(task.task_id, (t) => {
        if (!t) return t
        const next: ScheduledTask = { ...t, workflow_id: 'main', message: '' }
        if (nextInput) next.params = { input: nextInput }
        else delete next.params
        return next
      })
    }
  }
  // Also heal agents whose schedules were already moved onto `main` before
  // delivery settings were carried over into `job.json`.
  if (hasIndex && !existsSync(join(agentDir, 'job.json'))) {
    const legacyDelivery = readLegacySkillDelivery(agentDir)
    if (legacyDelivery) setAgentDelivery(agentDir, 'main', legacyDelivery)
  }
}

/** An agent's jobs, each with the state of the schedules, runs, webhooks
 * and evals attached to it. */
export async function listAgentJobViews(agentName: string, agentDir: string): Promise<AgentJobView[]> {
  await migrateAgentJobs(agentName, agentDir)
  const jobs = readAgentJobs(agentDir)
  if (!jobs.length) return []
  const tasks = await listScheduledTasks({ agent: agentName })
  const runs = await listAgentRuns(agentName)
  const triggers = await listAgentTriggers(agentName)
  return jobs.map((job) => {
    const schedules = jobTasks(job.id, tasks).map(scheduleView)
    const ownRuns = runs.filter((r) => r.workflow_id === job.id)
    const recentRuns = ownRuns.slice(0, RECENT_RUNS)
    // Its live webhooks: one made in a draft doesn't start runs yet.
    const own = triggers.filter((t) => t.workflow_id === job.id && !t.draft)
    const webhooks = own.filter((t) => t.enabled).length
    const webhooksWaiting = own.filter((t) => !t.enabled && t.verify && !t.verify.secret).length
    return {
      ...job,
      schedules,
      recentRuns,
      webhooks,
      webhooksWaiting,
      webhooksOff: own.length - webhooks - webhooksWaiting,
      ...(schedules[0] ? { schedule: schedules[0] } : {}),
      scores: agentScores(ownRuns),
      evals: readAgentEvals(agentDir, job.id),
    }
  })
}

function sameParams(a: Record<string, string> | undefined, b: Record<string, string>): boolean {
  const left = a ?? {}
  const keys = new Set([...Object.keys(left), ...Object.keys(b)])
  return [...keys].every((k) => (left[k] ?? '') === (b[k] ?? ''))
}

/** Gets an agent run ready to start, with these parameters: checks them,
 * verifies a run with the same parameters isn't already under way (runs
 * with other parameters go ahead), and builds the starting message. */
export async function prepareAgentRun(
  agentName: string,
  agentDir: string,
  id: string,
  rawParams?: unknown,
  compose?: (job: AgentJob, params: Record<string, string>) => Promise<string>,
): Promise<{ workflow: AgentJob; params: Record<string, string>; message: string }> {
  const job = readAgentJob(agentDir, id)
  if (!job) throw new AgentAdminError(`No job ${id} in ${agentName}.`)
  let params: Record<string, string>
  try {
    params = validateAgentParams(job, rawParams)
  } catch (err) {
    throw new AgentAdminError(err instanceof Error ? err.message : String(err))
  }
  const runs = await listAgentRuns(agentName, { workflowId: id })
  if (runs.some((r) => isAgentRunUnderWay(r) && sameParams(r.params, params))) {
    throw new AgentAdminError(`${job.title} is already running${Object.keys(params).length ? ' with these parameters' : ''}, or waiting for a decision.`)
  }
  return { workflow: job, params, message: compose ? await compose(job, params) : agentRunMessage(job, params) }
}

/** The contract fields an edit gives: `model` ({ provider, model }, or
 * null for the agent's), `output` (text), `outputSchema`, `delivery`, and
 * `allowedTools`. Left out, each keeps what's saved. */
export function contractFields(input: Record<string, unknown>): {
  model?: AgentJobModel | null
  output?: string | null
  outputSchema?: JsonSchema | null
  delivery?: AgentJobDelivery | null
  allowedTools?: string[] | null
} {
  const fields: {
    model?: AgentJobModel | null
    output?: string | null
    outputSchema?: JsonSchema | null
    delivery?: AgentJobDelivery | null
    allowedTools?: string[] | null
  } = {}
  if (input.model !== undefined) {
    const m = input.model as Record<string, unknown> | null | string
    if (m === null || m === '') fields.model = null
    else if (typeof m === 'object' && typeof m.provider === 'string' && typeof m.model === 'string' && m.provider.trim() && m.model.trim()) fields.model = { provider: m.provider.trim(), model: m.model.trim() }
    else throw new AgentAdminError("model must be { provider, model }, or null for the agent's own.")
  }
  if (input.output !== undefined) {
    if (input.output !== null && typeof input.output !== 'string') throw new AgentAdminError('The result format must be text.')
    if (typeof input.output === 'string' && input.output.length > 2000) throw new AgentAdminError('The result format is too long: keep it under 2000 characters.')
    fields.output = typeof input.output === 'string' ? input.output : null
  }
  // A JSON Schema its result must match (core/output-schema.ts): an
  // object, or its text; null or empty for none.
  if (input.outputSchema !== undefined) {
    if (input.outputSchema === null || (typeof input.outputSchema === 'string' && !input.outputSchema.trim())) fields.outputSchema = null
    else {
      try {
        fields.outputSchema = checkOutputSchema(input.outputSchema)
      } catch (err) {
        throw new AgentAdminError(err instanceof Error ? err.message : String(err))
      }
    }
  }
  // Where every run's updates and decisions go: { callback_url, decisions,
  // chat_notice }, or null for the messaging app only.
  if (input.delivery !== undefined) {
    if (input.delivery === null) fields.delivery = null
    else if (typeof input.delivery !== 'object' || Array.isArray(input.delivery)) throw new AgentAdminError('delivery must be { callback_url, decisions, chat_notice }, or null.')
    else fields.delivery = deliveryOf(input.delivery as Record<string, unknown>)
  }
  // The agent's tools its runs are offered: names, or null for every tool.
  if (input.allowedTools !== undefined) {
    if (input.allowedTools === null) fields.allowedTools = null
    else if (Array.isArray(input.allowedTools) && input.allowedTools.every((t) => typeof t === 'string')) fields.allowedTools = [...new Set(input.allowedTools as string[])]
    else throw new AgentAdminError('allowedTools must be a list of tool names, or null for every tool.')
  }
  return fields
}

/** The Messaging settings, checked, without saving them (for a draft):
 * its delivery, or null for the messaging app's defaults. */
export function checkAgentMessages(input: Record<string, unknown>): AgentJobDelivery | null {
  return deliveryOf(input)
}

function deliveryOf(input: Record<string, unknown>): AgentJobDelivery | null {
  const d = checkRunDelivery(input, (m) => new AgentAdminError(m))
  return Object.keys(d).length ? d : null
}

/** Saves where every run's updates, approvals and questions, start notice
 * and result go. { callback_url, decisions, chat_notice, result_to_chat };
 * empty for the messaging app's defaults. */
export function updateAgentMessages(agentDir: string, id: string, input: Record<string, unknown>): AgentJob {
  if (!readAgentJob(agentDir, id)) throw new AgentAdminError(`No job ${id}.`)
  setAgentDelivery(agentDir, id, deliveryOf(input))
  return readAgentJob(agentDir, id)!
}

export function updateAgentJob(agentDir: string, id: string, input: Record<string, unknown>): AgentJob {
  setAgentJobFields(agentDir, id, agentEditFields(agentDir, id, input))
  return readAgentJob(agentDir, id)!
}

/** An edit from the console's editor, checked: what saving it (or
 * publishing it, as a draft) writes. Throws AgentAdminError saying what's
 * wrong. */
export function agentEditFields(agentDir: string, id: string, input: Record<string, unknown>): AgentJobFields {
  if (!readAgentJob(agentDir, id)) throw new AgentAdminError(`No job ${id}.`)
  const text = (value: unknown, field: string, max: number): string => {
    if (value !== undefined && value !== null && typeof value !== 'string') throw new AgentAdminError(`${field} must be text.`)
    const trimmed = (value ?? '').toString().trim()
    if (trimmed.length > max) throw new AgentAdminError(`${field} is too long: keep it under ${max} characters.`)
    return trimmed
  }
  const title = text(input.title, 'The title', 120)
  const description = input.description === undefined ? undefined : text(input.description, 'The description', 500)
  if (description !== undefined && !description) throw new AgentAdminError('Write a one-line description: what this job is, e.g. "Daily digest of AI-agent stories on Hacker News". The agent uses it to recognise the job in Chat.')
  const instructions = input.instructions === undefined ? undefined : text(input.instructions, 'The instructions', 30000)
  if (instructions !== undefined && !instructions) throw new AgentAdminError('Write the instructions: what the agent does, e.g. "Check the refund request for order $order_number: look up the order, then…"')
  const startMessage = instructions === undefined ? text(input.start_message, 'The start message', 4000) : ''
  if (instructions === undefined && !startMessage) throw new AgentAdminError('Write the instructions: what the agent does each run.')
  const trigger = instructions === undefined ? text(input.trigger, 'When it runs', 200) : ''
  const raw = input.parameters ?? {}
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new AgentAdminError('parameters must be an object of names to { description, required }.')
  const parameters: Record<string, InputSpec & { description: string; required: boolean }> = {}
  for (const [name, spec] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new AgentAdminError(`Parameter "${name}": use lowercase letters, digits and _, starting with a letter, e.g. "order_number".`)
    const s = spec && typeof spec === 'object' ? (spec as Record<string, unknown>) : {}
    let typed: InputSpec
    try {
      typed = checkInputSpec(name, s)
    } catch (err) {
      throw new AgentAdminError(err instanceof Error ? err.message : String(err))
    }
    parameters[name] = { description: text(s.description, `The description of "${name}"`, 300), required: s.required === true, ...typed }
  }
  const named = { ...(title ? { title } : {}), ...(description ? { description: description.replace(/\s+/g, ' ') } : {}), ...contractFields(input) }
  return instructions !== undefined ? { ...named, instructions, parameters } : { ...named, startMessage, ...(trigger ? { trigger } : {}), parameters }
}

/** Removes a job from an agent: its skill stays as a plain skill the agent
 * can still use in chat, and what started it goes: its schedules are
 * cancelled and its webhooks deleted (their URLs stop working). */
export async function forgetAgentJob(agentName: string, agentDir: string, id: string): Promise<{ cancelled: number; webhooks: number }> {
  clearAgentJobFields(agentDir, id)
  let cancelled = 0
  for (const task of jobTasks(id, await listScheduledTasks({ agent: agentName }))) {
    await cancelScheduledTask(task.task_id)
    cancelled++
  }
  let webhooks = 0
  for (const trigger of await listAgentTriggers(agentName, id)) {
    await getAgentTriggerStore().remove(trigger.trigger_id)
    webhooks++
  }
  return { cancelled, webhooks }
}

/** What deleting an agent removes besides itself. */
export interface ForgottenAgent {
  schedules: number
  webhooks: number
  memories: number
}

/** Deletes an agent made in the console (a folder with an index.ts):
 * its schedules and webhooks, so nothing starts it again, then its folder
 * (instructions, skills, tools, apps, permissions, messaging and its
 * own .env). Past runs and chats are kept. The caller takes it out of the
 * live registry. An agent written as a single file (agents/<name>.ts) is
 * refused: that's code to remove by hand. */
export async function forgetAgent(agentName: string, agentDir: string): Promise<ForgottenAgent> {
  if (!existsSync(join(agentDir, 'index.ts'))) {
    throw new AgentAdminError(`${agentName} isn't in its own folder (agents/${agentName}/index.ts), so it can't be deleted here. Remove its file from agents/ yourself.`)
  }
  let schedules = 0
  for (const task of await listScheduledTasks({ agent: agentName })) {
    await deleteScheduledTask(task.task_id)
    schedules++
  }
  let webhooks = 0
  for (const trigger of await listAgentTriggers(agentName)) {
    await getAgentTriggerStore().remove(trigger.trigger_id)
    webhooks++
  }
  const memories = clearAllAgentMemories(agentName)
  rmSync(agentDir, { recursive: true, force: true })
  return { schedules, webhooks, memories }
}

/** Moves each live schedule's legacy notify box onto its agent job's
 * delivery.result_to_chat setting and clears it from the schedule, so one
 * setting decides. Returns the jobs turned on, as "agent/job". */
export async function moveScheduleResultsToAgent(agentDirOf: (agent: string) => string | undefined): Promise<string[]> {
  const moved: string[] = []
  for (const task of await listScheduledTasks()) {
    if (!task.workflow_id || !task.notify) continue
    const dir = agentDirOf(task.agent)
    const job = dir ? readAgentJob(dir, task.workflow_id) : undefined
    if (dir && job && task.status !== 'cancelled' && task.status !== 'done' && !job.delivery?.result_to_chat) {
      setAgentDelivery(dir, task.workflow_id, { ...(job.delivery ?? {}), result_to_chat: true })
      moved.push(`${task.agent}/${task.workflow_id}`)
    }
    await getSchedulerStore().update(task.task_id, (t) => t && { ...t, notify: false })
  }
  return moved
}

/** Turns posting run results to the agent's connected messaging channel on or
 * off for `jobId`. */
export function setAgentPostResults(agentDir: string, jobId: string, on: boolean): void {
  const job = readAgentJob(agentDir, jobId)
  if (!job) return
  if (on) {
    if (!job.delivery?.result_to_chat) setAgentDelivery(agentDir, jobId, { ...(job.delivery ?? {}), result_to_chat: true })
    return
  }
  const { result_to_chat: _drop, ...rest } = job.delivery ?? {}
  setAgentDelivery(agentDir, jobId, Object.keys(rest).length ? rest : null)
}

/** A new schedule for an agent job asked to post its result: that turns on
 * the job's own delivery setting instead (see moveScheduleResultsToAgent). */
export function postAgentResults(agentDir: string, jobId: string): void {
  setAgentPostResults(agentDir, jobId, true)
}
