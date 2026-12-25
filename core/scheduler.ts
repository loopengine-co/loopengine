// Scheduled tasks: "send this message to that agent later — once, or
// every N minutes". One scheduler per server, started at boot by
// adapters/http.ts, which also supplies how a task actually fires (the
// same turn path as POST /agents/:name/messages, so approvals, notifiers
// and decision links behave exactly as they do for any HTTP call).
//
// Everything a tool or the console needs — create, list, pause, cancel —
// works on the store directly (below), so it works whether or not this
// process is the one running the loop; the loop picks changes up on its
// next tick.
//
// `every` is anchored: an hourly task created at 10:07 keeps firing at
// :07, however long each run takes. `start_at` sets the anchor instead,
// for "daily at 9:00" ("1d" from a 9:00 start) or "Mondays at 9:00" ("7d"
// from a Monday), or `at` ("09:00", plus a `weekday` for "7d") works the
// start out in the workspace's time zone (core/time-zone.ts). Intervals
// in days are calendar days in the time zone the task was made in, so a
// daily 9:00 task stays at 9:00 when the clocks change; shorter ones are
// exact durations. Timestamps without an offset are read in the
// workspace's time zone too. A run missed while the server was down fires
// once when it's back, then the schedule moves to the next future slot
// (no burst of catch-up runs).
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, renameSync } from 'node:fs'
import path from 'node:path'
import { JsonDirStore } from './sessions/session-store.js'
import { addCalendarDays, instantOf, nextTimeOfDay, parseTimeOfDay, parseTimestamp, wallTimeAt, workspaceTimeZone } from './utils/time-zone.js'

/** `time_zone` (repeating in whole days only): the zone whose calendar
 * days it steps through, so its time of day survives daylight saving.
 * Tasks made before it existed step in exact 24-hour days. */
export type Schedule = { run_at: string } | { every: string; anchor?: string; time_zone?: string }

export type ScheduledTaskStatus = 'scheduled' | 'running' | 'awaiting_approval' | 'paused' | 'done' | 'cancelled'

export interface ScheduledTaskRun {
  ran_at: string
  status: 'ok' | 'error'
  result?: string
  error?: string
  session_id?: string
}

export interface ScheduledTask {
  task_id: string
  task_name?: string
  agent: string
  /** What the agent receives each run. Empty for a workflow task, which
   * sends its workflow's start message instead. */
  message: string
  /** Set on a workflow task: each run starts this workflow of the
   * agent's (core/workflows.ts) as it is at run time, so editing the
   * workflow changes what the next run does. */
  workflow_id?: string
  /** The workflow's parameters for every run of this task. */
  params?: Record<string, string>
  /** Tenant that created this task (omitted for `'default'`). */
  tenant?: string
  /** Customer that created this task (when self-scheduled in a customer-scoped
   * chat/run): fires and stays visible strictly within this customer's scope. */
  customer_id?: string
  /** Memory access captured from the creator: `'shared'` for Console/operator
   * schedules (default when omitted), `'anonymous'` if created without shared access. */
  memory_access?: 'shared' | 'anonymous'
  schedule: Schedule
  status: ScheduledTaskStatus
  created_at: string
  next_run_at?: string
  run_count: number
  last_run_at?: string
  last_status?: 'ok' | 'error'
  last_result?: string
  last_error?: string
  /** Set while a run is paused on an approval or question. */
  pending?: { ran_at: string; session_id: string; pending_ids: string[] }
  /** Send each run's result through the agent's notifier. */
  notify?: boolean
  history: ScheduledTaskRun[]
  /** Set by "run now" on a paused or finished task, so it goes back to
   * that status after the extra run. */
  run_now_from?: 'paused' | 'done'
  /** Set by cancelling a run that's waiting on an approval: cancelled
   * once that run finishes. */
  cancel_after_run?: boolean
}

const HISTORY_LIMIT = 20
const EVERY_PATTERN = /^(\d+)\s*(s|m|h|d)$/
const EVERY_UNIT_MS: Record<string, number> = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 }
/** Shortest allowed interval, so a typo can't hammer the model. */
const MIN_EVERY_MS = 30_000

export class ScheduleError extends Error {}

export function parseEvery(every: string): number {
  const match = EVERY_PATTERN.exec(every.trim())
  if (!match) throw new ScheduleError(`"${every}" is not a valid interval — use a number followed by s/m/h/d, e.g. "30m", "1h", "1d"`)
  const ms = Number(match[1]) * EVERY_UNIT_MS[match[2]]
  if (ms < MIN_EVERY_MS) throw new ScheduleError(`"${every}" is too short — the shortest interval is 30s`)
  return ms
}

/** Whole days in an interval ("2d" → 2), or undefined for one in s/m/h. */
function everyDays(every: string): number | undefined {
  const match = EVERY_PATTERN.exec(every.trim())
  return match && match[2] === 'd' ? Number(match[1]) : undefined
}

/** The first anchored slot strictly after `nowMs`: exact steps of
 * `intervalMs`, or with `days` and `timeZone`, steps of that many
 * calendar days there. */
function nextAnchoredSlot(anchorMs: number, intervalMs: number, nowMs: number, calendar?: { days: number; timeZone: string }): number {
  if (nowMs < anchorMs) return anchorMs
  let k = Math.floor((nowMs - anchorMs) / intervalMs) + 1
  if (!calendar) return anchorMs + k * intervalMs
  // A day is 23 to 25 hours, so the estimate can be one step off.
  const slot = (n: number) => addCalendarDays(anchorMs, n * calendar.days, calendar.timeZone)
  while (k > 1 && slot(k - 1) > nowMs) k--
  while (slot(k) <= nowMs) k++
  return slot(k)
}

const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

function parseWeekday(value: unknown): number {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 6) return value
  if (typeof value === 'string') {
    const i = WEEKDAY_NAMES.findIndex((d) => d.startsWith(value.trim().toLowerCase()) && value.trim().length >= 3)
    if (i >= 0) return i
  }
  throw new ScheduleError(`weekday "${String(value)}" isn't a day: use monday to sunday, or 0 (Sunday) to 6`)
}

/** Human-readable schedule, for lists and messages. */
export function describeSchedule(schedule: Schedule): string {
  return 'run_at' in schedule ? `once at ${schedule.run_at}` : `every ${schedule.every}`
}

// ---------- store ----------

export interface SchedulerStore {
  list(): Promise<ScheduledTask[]>
  get(taskId: string): Promise<ScheduledTask | undefined>
  put(task: ScheduledTask): Promise<void>
  remove(taskId: string): Promise<void>
  /** Runs `fn` with exclusive access to one task (read, change, write). */
  update(taskId: string, fn: (task: ScheduledTask | undefined) => ScheduledTask | undefined): Promise<ScheduledTask | undefined>
}

/** One JSON file per task under `<dir>/tasks/` — one server process. */
export class FileSchedulerStore extends JsonDirStore<ScheduledTask> implements SchedulerStore {
  constructor(dir: string) {
    super({
      dir: path.join(dir, 'tasks'),
      idOf: (task) => task.task_id,
      invalidIdError: (taskId) => new ScheduleError(`invalid task id "${taskId}"`),
      sort: (a, b) => a.created_at.localeCompare(b.created_at),
    })
  }
}

let store: SchedulerStore | undefined

/** The process-wide store: `.scheduler/` in the project, or
 * LOOPENGINE_SCHEDULER_DIR. */
export function getSchedulerStore(): SchedulerStore {
  store ??= new FileSchedulerStore(process.env.LOOPENGINE_SCHEDULER_DIR || path.join(process.cwd(), '.scheduler'))
  return store
}

export function setSchedulerStore(next: SchedulerStore): void {
  store = next
}

// ---------- API for tools and the console ----------

/** The message a workflow run starts with, worked out at run time;
 * undefined when the agent has no such workflow (any more). It may throw
 * when the task's params no longer fit the workflow. Supplied by the
 * server, which knows where agents' workflows are kept. */
export type ResolveWorkflowMessage = (agent: string, workflowId: string, params: Record<string, string>) => string | undefined | Promise<string | undefined>

export interface CreateScheduledTaskInput {
  agent: string
  /** A custom message, or… */
  message?: string
  /** …one of the agent's workflows, by id. Exactly one of the two. The
   * caller checks the workflow exists and the params fit it; the
   * scheduler only stores them. */
  workflow_id?: string
  params?: Record<string, string>
  /** `start_at` (with `every` only): when the first run is, and so the
   * time of day / day of week every later run keeps, e.g. every "1d"
   * from "2026-11-02T09:00:00+08:00" runs daily at 9:00. A start in the
   * past is fine: the first run is its next slot after now. Without it,
   * the first run is one interval from now. `at` ("09:00", with `every`
   * only) instead starts it at the next 9:00 in the workspace's time
   * zone, and `weekday` ("monday", or 0 for Sunday to 6) at the next one
   * on that day. */
  schedule: { run_at?: unknown; every?: unknown; start_at?: unknown; at?: unknown; weekday?: unknown }
  task_name?: string
  notify?: boolean
  tenant?: string
  customer_id?: string
  memory_access?: 'shared' | 'anonymous'
}

/** A schedule as a task gives it, checked: what it's saved as and when it
 * first runs. Throws ScheduleError saying what's wrong. */
export function parseScheduleInput(requested: CreateScheduledTaskInput['schedule'], nowMs = Date.now()): { schedule: Schedule; nextRunMs: number } {
  let schedule: Schedule
  let nextRunMs: number
  const timeZone = workspaceTimeZone()
  if (typeof requested?.run_at === 'string' && requested.run_at) {
    const runAtMs = parseTimestamp(requested.run_at, timeZone)
    if (Number.isNaN(runAtMs)) throw new ScheduleError(`"${requested.run_at}" is not a valid ISO 8601 timestamp`)
    schedule = { run_at: new Date(runAtMs).toISOString() }
    nextRunMs = runAtMs
  } else if (typeof requested?.every === 'string' && requested.every) {
    const every = requested.every.trim()
    const intervalMs = parseEvery(every)
    const days = everyDays(every)
    const calendar = days ? { days, timeZone } : undefined
    const { start_at: startAt, at, weekday } = requested
    const given = (v: unknown) => v !== undefined && v !== null && v !== ''
    let startMs: number | undefined
    if (given(at)) {
      if (given(startAt)) throw new ScheduleError('give either start_at or at, not both')
      const time = typeof at === 'string' ? parseTimeOfDay(at) : undefined
      if (!time) throw new ScheduleError(`at "${String(at)}" isn't a time of day: use 24-hour "HH:MM", e.g. "09:00"`)
      startMs = nextTimeOfDay(time, nowMs, timeZone, given(weekday) ? parseWeekday(weekday) : undefined)
    } else if (given(weekday)) {
      throw new ScheduleError('weekday goes with at, e.g. { "every": "7d", "at": "09:00", "weekday": "monday" }')
    } else if (given(startAt)) {
      startMs = typeof startAt === 'string' ? parseTimestamp(startAt, timeZone) : Number.NaN
      if (Number.isNaN(startMs)) throw new ScheduleError(`start_at "${String(startAt)}" is not a valid ISO 8601 timestamp`)
    }
    if (startMs !== undefined) {
      // The anchor is the start itself, so every run lands on its time of
      // day (or weekday, for "7d").
      nextRunMs = nextAnchoredSlot(startMs, intervalMs, nowMs, calendar)
      schedule = { every, anchor: new Date(startMs).toISOString(), ...(calendar ? { time_zone: timeZone } : {}) }
    } else {
      nextRunMs = calendar ? addCalendarDays(nowMs, calendar.days, timeZone) : nowMs + intervalMs
      schedule = { every, anchor: new Date(nextRunMs).toISOString(), ...(calendar ? { time_zone: timeZone } : {}) }
    }
  } else {
    if (requested?.start_at || requested?.at) throw new ScheduleError('start_at and at go with "every" (a repeating task); a one-off task uses run_at')
    throw new ScheduleError('schedule must be { "run_at": "<ISO timestamp>" } or { "every": "<interval, e.g. 1h>", "start_at"?: "<ISO timestamp>" } or { "every": "1d", "at": "09:00" }')
  }
  return { schedule, nextRunMs }
}

export async function createScheduledTask(input: CreateScheduledTaskInput, nowMs = Date.now()): Promise<ScheduledTask> {
  if (!input.agent) throw new ScheduleError('agent is required')
  const message = typeof input.message === 'string' ? input.message : ''
  const workflowId = typeof input.workflow_id === 'string' ? input.workflow_id.trim() : ''
  if (message.trim() && workflowId) throw new ScheduleError('give either a message or a workflow_id, not both')
  if (!message.trim() && !workflowId) throw new ScheduleError('message or workflow_id is required')
  const { schedule, nextRunMs } = parseScheduleInput(input.schedule, nowMs)
  const tenant = input.tenant?.trim()
  const customerId = input.customer_id?.trim()
  const task: ScheduledTask = {
    task_id: randomUUID(),
    task_name: input.task_name?.trim() || undefined,
    agent: input.agent,
    message: workflowId ? '' : message,
    ...(workflowId ? { workflow_id: workflowId } : {}),
    ...(workflowId && input.params && Object.keys(input.params).length ? { params: input.params } : {}),
    ...(tenant && tenant !== 'default' ? { tenant } : {}),
    ...(customerId ? { customer_id: customerId } : {}),
    ...(!customerId && input.memory_access ? { memory_access: input.memory_access } : {}),
    schedule,
    status: 'scheduled',
    created_at: new Date(nowMs).toISOString(),
    next_run_at: new Date(nextRunMs).toISOString(),
    run_count: 0,
    notify: input.notify || undefined,
    history: [],
  }
  await getSchedulerStore().put(task)
  return task
}

export async function listScheduledTasks(filter: { agent?: string; status?: ScheduledTaskStatus } = {}): Promise<ScheduledTask[]> {
  return (await getSchedulerStore().list()).filter((t) => (!filter.agent || t.agent === filter.agent) && (!filter.status || t.status === filter.status))
}

export async function getScheduledTask(taskId: string): Promise<ScheduledTask | undefined> {
  return getSchedulerStore().get(taskId)
}

function mustExist(task: ScheduledTask | undefined, taskId: string): ScheduledTask {
  if (!task) throw new ScheduleError(`no scheduled task "${taskId}"`)
  return task
}

/** Stops future runs; history stays. A run already waiting on an
 * approval isn't retracted. */
export async function cancelScheduledTask(taskId: string): Promise<ScheduledTask> {
  return mustExist(
    await getSchedulerStore().update(taskId, (t) =>
      !t ? t : t.status === 'awaiting_approval' ? { ...t, cancel_after_run: true } : { ...t, status: 'cancelled', next_run_at: undefined },
    ),
    taskId,
  )
}

export async function pauseScheduledTask(taskId: string): Promise<ScheduledTask> {
  return mustExist(
    await getSchedulerStore().update(taskId, (t) => (t && t.status === 'scheduled' ? { ...t, status: 'paused', next_run_at: undefined } : t)),
    taskId,
  )
}

/** Turns sending each run's result through the agent's notifier on or
 * off, from the next run. */
export async function setScheduledTaskNotify(taskId: string, notify: boolean): Promise<ScheduledTask> {
  return mustExist(await getSchedulerStore().update(taskId, (t) => t && { ...t, notify: notify || undefined }), taskId)
}

export interface UpdateScheduledTaskInput {
  task_name?: string
  /** Switches which workflow/job this schedule runs (e.g. moving a legacy
   * workflow schedule onto `main` when a per-schedule task prompt is saved). */
  workflow_id?: string
  /** A message task's message; a workflow task has none. */
  message?: string
  /** A workflow task's params, replacing the old ones. The caller checks
   * they fit the workflow. */
  params?: Record<string, string>
  /** As createScheduledTask takes it; from now on, its runs follow it. */
  schedule?: CreateScheduledTaskInput['schedule']
}

/** Changes a task's name, message or params, or when it runs. History
 * stays. A paused task stays paused; a finished one-off task given a new
 * time is scheduled again; a run in progress finishes, and the next run
 * follows the new schedule. */
export async function updateScheduledTask(taskId: string, input: UpdateScheduledTaskInput, nowMs = Date.now()): Promise<ScheduledTask> {
  const current = mustExist(await getSchedulerStore().get(taskId), taskId)
  if (current.status === 'cancelled') throw new ScheduleError('a removed schedule can\'t be changed')
  const nextWorkflowId = input.workflow_id !== undefined ? input.workflow_id.trim() || undefined : current.workflow_id
  if (input.message !== undefined) {
    if (nextWorkflowId) throw new ScheduleError('a workflow\'s schedule runs the workflow: change its params instead of a message')
    if (!input.message.trim()) throw new ScheduleError('message can\'t be empty')
  }
  if (input.params !== undefined && !nextWorkflowId) throw new ScheduleError('params go with a workflow\'s schedule')
  const parsed = input.schedule ? parseScheduleInput(input.schedule, nowMs) : undefined
  return mustExist(
    await getSchedulerStore().update(taskId, (t) => {
      if (!t) return t
      const next: ScheduledTask = { ...t }
      if (input.task_name !== undefined) next.task_name = input.task_name.trim() || undefined
      if (input.workflow_id !== undefined) {
        if (nextWorkflowId) next.workflow_id = nextWorkflowId
        else delete next.workflow_id
      }
      if (input.message !== undefined) next.message = input.message
      if (input.params !== undefined) next.params = Object.keys(input.params).length ? input.params : undefined
      if (parsed) {
        next.schedule = parsed.schedule
        if (t.status === 'scheduled' || t.status === 'done') {
          next.status = 'scheduled'
          next.next_run_at = new Date(parsed.nextRunMs).toISOString()
        }
      }
      return next
    }),
    taskId,
  )
}

export async function resumeScheduledTask(taskId: string, nowMs = Date.now()): Promise<ScheduledTask> {
  return mustExist(
    await getSchedulerStore().update(taskId, (t) => {
      if (!t || t.status !== 'paused') return t
      return { ...t, status: 'scheduled', next_run_at: new Date(nextRunAfter(t, nowMs) ?? nowMs).toISOString() }
    }),
    taskId,
  )
}

/** Fires the task on the next tick, without changing its schedule. A
 * finished one-off task runs once more. */
export async function runScheduledTaskNow(taskId: string, nowMs = Date.now()): Promise<ScheduledTask> {
  return mustExist(
    await getSchedulerStore().update(taskId, (t) => {
      if (!t || t.status === 'running' || t.status === 'awaiting_approval' || t.status === 'cancelled') return t
      return { ...t, status: 'scheduled', next_run_at: new Date(nowMs).toISOString(), run_now_from: t.status === 'paused' || t.status === 'done' ? t.status : undefined }
    }),
    taskId,
  )
}

export async function deleteScheduledTask(taskId: string): Promise<void> {
  await getSchedulerStore().remove(taskId)
}

/** Moves every daily and weekly (whole-day) task to `toTimeZone`,
 * keeping its time of day: a 9:00 task made while the workspace was on
 * UTC runs at 9:00 in the new zone. A task from before tasks kept their
 * zone is taken to be in `fromTimeZone`. One-off and shorter repeating
 * tasks are left alone: they're a moment, not a time of day. Returns
 * how many moved. */
export async function moveScheduledTasksToTimeZone(fromTimeZone: string, toTimeZone: string, nowMs = Date.now()): Promise<number> {
  let moved = 0
  for (const listed of await getSchedulerStore().list()) {
    if (listed.status === 'done' || listed.status === 'cancelled' || !('every' in listed.schedule) || !everyDays(listed.schedule.every)) continue
    await getSchedulerStore().update(listed.task_id, (t) => {
      if (!t || !('every' in t.schedule) || !t.schedule.anchor) return t
      const days = everyDays(t.schedule.every)
      const from = t.schedule.time_zone ?? fromTimeZone
      if (!days || from === toTimeZone) return t
      const anchorMs = instantOf(wallTimeAt(Date.parse(t.schedule.anchor), from), toTimeZone)
      const schedule = { ...t.schedule, anchor: new Date(anchorMs).toISOString(), time_zone: toTimeZone }
      moved++
      // A run that's due or under way keeps its slot; the next one moves.
      if (t.status !== 'scheduled' || !t.next_run_at || Date.parse(t.next_run_at) <= nowMs) return { ...t, schedule }
      const next = nextAnchoredSlot(anchorMs, parseEvery(t.schedule.every), nowMs, { days, timeZone: toTimeZone })
      return { ...t, schedule, next_run_at: new Date(next).toISOString() }
    })
  }
  return moved
}

/** When the next task is due — for a host that stops idle servers and
 * needs to wake this one in time (GET /internal/activity). */
export async function nextScheduledWakeAt(): Promise<string | undefined> {
  const due = (await getSchedulerStore().list()).filter((t) => t.status === 'scheduled' && t.next_run_at).map((t) => t.next_run_at!)
  return due.sort()[0]
}

function nextRunAfter(task: ScheduledTask, nowMs: number): number | undefined {
  if ('run_at' in task.schedule) return undefined
  const intervalMs = parseEvery(task.schedule.every)
  const anchorMs = task.schedule.anchor ? Date.parse(task.schedule.anchor) : Date.parse(task.created_at) + intervalMs
  const days = everyDays(task.schedule.every)
  return nextAnchoredSlot(anchorMs, intervalMs, nowMs, days && task.schedule.time_zone ? { days, timeZone: task.schedule.time_zone } : undefined)
}

/** Moves the old lp-task-scheduler's task files (`<dir>/.tasks/*.json`)
 * into this store once, renaming each to `.json.migrated`. Returns how
 * many it imported. */
export async function importLegacyScheduledTasks(dir: string): Promise<number> {
  const legacyDir = path.join(dir, '.tasks')
  if (!existsSync(legacyDir)) return 0
  let imported = 0
  for (const name of readdirSync(legacyDir)) {
    if (!name.endsWith('.json')) continue
    const file = path.join(legacyDir, name)
    try {
      const old = JSON.parse(readFileSync(file, 'utf8')) as ScheduledTask
      if (!(await getSchedulerStore().get(old.task_id))) {
        const task: ScheduledTask = { ...old, history: old.history ?? [], run_count: old.run_count ?? 0 }
        if ('every' in task.schedule && !task.schedule.anchor && task.next_run_at) task.schedule = { ...task.schedule, anchor: task.next_run_at }
        await getSchedulerStore().put(task)
        imported++
      }
      renameSync(file, file + '.migrated')
    } catch (err) {
      console.error(`[loopengine] could not import legacy scheduled task ${file}:`, err)
    }
  }
  return imported
}

/** lp-task-scheduler 1.x kept tasks under
 * generated/scheduled-tasks/<agent>/.tasks/ (or SCHEDULER_STORE_DIR) and
 * ran its own timer; scheduling is built in now, so the server imports
 * those once at start. */
async function importLegacyAbilityTasks(): Promise<void> {
  const dirs = new Set<string>()
  const root = path.join(process.cwd(), 'generated', 'scheduled-tasks')
  if (existsSync(root)) {
    dirs.add(root)
    for (const name of readdirSync(root)) if (name !== '.tasks') dirs.add(path.join(root, name))
  }
  if (process.env.SCHEDULER_STORE_DIR) dirs.add(path.resolve(process.env.SCHEDULER_STORE_DIR))
  for (const dir of dirs) {
    const n = await importLegacyScheduledTasks(dir)
    if (n) console.log(`[loopengine] imported ${n} scheduled task(s) from ${dir}`)
  }
}

// ---------- the loop ----------

/** How a task fires — supplied by the server. `done`: the agent replied;
 * `pending`: the run is paused on approvals/questions (see settleFromResume). */
export type FireTask = (task: ScheduledTask, sessionId: string) => Promise<{ kind: 'done'; text: string } | { kind: 'pending'; pendingIds: string[] }>

export class Scheduler {
  private readonly fire: FireTask
  private readonly resolveWorkflowMessage?: ResolveWorkflowMessage
  private readonly tickMs: number
  private readonly onSettled?: (task: ScheduledTask, run: ScheduledTaskRun) => void
  private readonly inFlight = new Set<string>()
  private timer?: ReturnType<typeof setInterval>

  constructor(options: { fire: FireTask; resolveWorkflowMessage?: ResolveWorkflowMessage; tickMs?: number; onSettled?: (task: ScheduledTask, run: ScheduledTaskRun) => void }) {
    this.fire = options.fire
    this.resolveWorkflowMessage = options.resolveWorkflowMessage
    this.tickMs = options.tickMs ?? (Number(process.env.LOOPENGINE_SCHEDULER_TICK_MS) || 10_000)
    this.onSettled = options.onSettled
  }

  /** Imports tasks left by the old lp-task-scheduler package, recovers
   * runs a restart cut off, then ticks every `tickMs`. */
  async start(): Promise<void> {
    await importLegacyAbilityTasks()
    for (const task of await getSchedulerStore().list()) {
      if (task.status === 'running') await this.settle(task.task_id, new Date().toISOString(), { status: 'error', error: 'The server restarted while this run was in progress.' })
    }
    await this.tick()
    this.timer = setInterval(() => void this.tick().catch((err) => console.error('[loopengine] scheduler tick failed:', err)), this.tickMs)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
  }

  /** How many runs are executing right now (for idle-shutdown checks). */
  get running(): number {
    return this.inFlight.size
  }

  /** Fires every task that's due. Safe to call any time (a host's wake-up
   * request calls it directly). */
  async tick(nowMs = Date.now()): Promise<number> {
    let fired = 0
    for (const task of await getSchedulerStore().list()) {
      if (task.status !== 'scheduled' || !task.next_run_at || Date.parse(task.next_run_at) > nowMs || this.inFlight.has(task.task_id)) continue
      fired++
      this.inFlight.add(task.task_id)
      void this.run(task.task_id).finally(() => this.inFlight.delete(task.task_id))
    }
    return fired
  }

  private async run(taskId: string): Promise<void> {
    const ranAt = new Date().toISOString()
    const claimed = await getSchedulerStore().update(taskId, (t) => (t && t.status === 'scheduled' ? { ...t, status: 'running' } : t))
    if (!claimed || claimed.status !== 'running') return
    const sessionId = `sched-${taskId.slice(0, 8)}-${claimed.run_count + 1}-${Date.now().toString(36)}`
    try {
      const outcome = await this.fire(await this.withMessage(claimed), sessionId)
      if (outcome.kind === 'pending') {
        await getSchedulerStore().update(taskId, (t) => t && {
          ...t,
          status: 'awaiting_approval',
          next_run_at: undefined,
          pending: { ran_at: ranAt, session_id: sessionId, pending_ids: outcome.pendingIds },
          // Cancelled while this run was starting: finish this run, then stop.
          cancel_after_run: t.cancel_after_run || t.status === 'cancelled' || undefined,
        })
        return
      }
      await this.settle(taskId, ranAt, { status: 'ok', result: outcome.text, session_id: sessionId })
    } catch (err) {
      await this.settle(taskId, ranAt, { status: 'error', error: err instanceof Error ? err.message : String(err), session_id: sessionId })
    }
  }

  /** The task as it fires: a workflow task gets its workflow's start
   * message as it is now. A workflow that's gone fails the run, rather
   * than sending a stale or empty message. */
  private async withMessage(task: ScheduledTask): Promise<ScheduledTask> {
    if (!task.workflow_id) return task
    const message = this.resolveWorkflowMessage ? await this.resolveWorkflowMessage(task.agent, task.workflow_id, task.params ?? {}) : undefined
    if (!message?.trim()) throw new ScheduleError(`The workflow "${task.workflow_id}" is no longer on ${task.agent}; cancel this schedule or schedule another workflow.`)
    return { ...task, message }
  }

  /** A paused run resumed after a decision (adapters/http.ts calls this
   * from the resolve path): settle it, or record the next decision it's
   * now waiting on. */
  async settleFromResume(sessionId: string, outcome: { text: string; pendingIds?: string[]; error?: string }): Promise<void> {
    if (!sessionId.startsWith('sched-')) return
    const task = (await getSchedulerStore().list()).find((t) => t.pending?.session_id === sessionId)
    if (!task) return
    if (outcome.pendingIds?.length) {
      await getSchedulerStore().update(task.task_id, (t) => t && t.pending && { ...t, pending: { ...t.pending, pending_ids: outcome.pendingIds! } })
      return
    }
    if (outcome.error) {
      await this.settle(task.task_id, task.pending!.ran_at, { status: 'error', error: outcome.error, session_id: sessionId })
      return
    }
    await this.settle(task.task_id, task.pending!.ran_at, { status: 'ok', result: outcome.text, session_id: sessionId })
  }

  private async settle(taskId: string, ranAt: string, run: Omit<ScheduledTaskRun, 'ran_at'>): Promise<void> {
    const nowMs = Date.now()
    const entry: ScheduledTaskRun = { ran_at: ranAt, ...run }
    const settled = await getSchedulerStore().update(taskId, (t) => {
      if (!t) return t
      const history = [...t.history, entry].slice(-HISTORY_LIMIT)
      const base: ScheduledTask = {
        ...t,
        run_count: t.run_count + 1,
        last_run_at: ranAt,
        last_status: run.status,
        last_result: run.result,
        last_error: run.error,
        pending: undefined,
        history,
        run_now_from: undefined,
        cancel_after_run: undefined,
      }
      if (t.cancel_after_run || t.status === 'cancelled') return { ...base, status: 'cancelled', next_run_at: undefined }
      // A "run now" of a paused or finished task goes back to how it was.
      if (t.run_now_from) return { ...base, status: t.run_now_from, next_run_at: undefined }
      const next = nextRunAfter(t, nowMs)
      return next === undefined ? { ...base, status: 'done', next_run_at: undefined } : { ...base, status: 'scheduled', next_run_at: new Date(next).toISOString() }
    })
    if (settled) this.onSettled?.(settled, entry)
  }
}
