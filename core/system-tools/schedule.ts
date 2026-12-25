// Scheduling tools every agent gets (unless its config sets
// `selfScheduling: false`): an agent can schedule a message to *itself*
// for later — once, or on an interval — or one of its own workflows, and
// list, check or cancel its own scheduled tasks. Bound to the calling agent at construction, so it can
// never schedule, see or cancel another agent's tasks. The scheduler that
// actually fires them is the server's (core/scheduler.ts); the console's
// Schedules tab shows the same tasks.
import type { ToolDefinition } from '../agent-config.js'
import {
  cancelScheduledTask,
  createScheduledTask,
  getScheduledTask,
  listScheduledTasks,
  type ScheduledTask,
  type ScheduledTaskStatus,
} from '../scheduler.js'
import { formatWallTime, workspaceTimeZone } from '../utils/time-zone.js'
import { readAgentJobs, validateAgentParams, type AgentJob } from '../agent-jobs.js'

/** How many active (not done or cancelled) tasks one agent may create
 * through these tools — each run is a model call, so a runaway loop of
 * "schedule another one" stops here. The console and API aren't capped. */
function maxActivePerAgent(): number {
  const n = Number(process.env.LOOPENGINE_SCHEDULER_MAX_PER_AGENT)
  return Number.isInteger(n) && n > 0 ? n : 25
}

/** next_run_at as the workspace's wall-clock time, so the model can
 * confirm "tomorrow at 9:00" without converting from UTC. */
function nextRunLocal(t: ScheduledTask, timeZone: string): string | undefined {
  return t.next_run_at ? `${formatWallTime(Date.parse(t.next_run_at), timeZone)} (${timeZone})` : undefined
}

function summary(t: ScheduledTask, timeZone: string) {
  return {
    task_id: t.task_id,
    task_name: t.task_name,
    ...(t.workflow_id ? { workflow_id: t.workflow_id, ...(t.params ? { params: t.params } : {}) } : { message: t.message }),
    schedule: t.schedule,
    status: t.status,
    next_run_at: t.next_run_at,
    next_run_local: nextRunLocal(t, timeZone),
    run_count: t.run_count,
    last_status: t.last_status,
  }
}

export interface ScheduleToolOptions {
  agentDir?: string
  /** ActAuth tenant of the active turn (default `'default'`). */
  tenant?: string
  /** Customer ID of the active turn; when set, created tasks inherit this
   * customer's scope and list/check/cancel only ever see this customer's tasks. */
  customerId?: string
  /** True on unidentified external chats/runs without a customer_id: disables
   * self-scheduling tools completely so anonymous callers cannot escalate into
   * shared memory, read/cancel operator tasks, or spawn background cron jobs. */
  anonymous?: boolean
  /** Memory access to stamp on non-customer tasks created by this turn. */
  memoryAccess?: 'shared' | 'anonymous'
}

/** `agentDir`: the agent's folder, where its workflows are listed
 * (workflows.yml). Without it the agent can only schedule messages. */
export function createScheduleTools(agentName: string, options: ScheduleToolOptions = {}): ToolDefinition[] {
  const tenant = options.tenant?.trim() || 'default'
  const customerId = options.customerId?.trim() || undefined
  if (options.anonymous && !customerId) return []

  const matchesScope = (task: ScheduledTask): boolean => {
    if (task.agent !== agentName) return false
    const taskTenant = task.tenant?.trim() || 'default'
    if (taskTenant !== tenant) return false
    if (customerId) return task.customer_id === customerId
    // Shared/operator runs only see shared (non-customer, non-anonymous) tasks.
    return !task.customer_id && task.memory_access !== 'anonymous'
  }

  // Read once per run: the time zone and the workflows are in the tool
  // description, which should stay the same from call to call.
  const timeZone = workspaceTimeZone()
  const workflows: AgentJob[] = options.agentDir ? readAgentJobs(options.agentDir) : []
  const paramList = (w: AgentJob) => {
    const names = Object.entries(w.parameters).map(([name, p]) => `${name}${p.required ? '' : '?'}`)
    return names.length ? `; params: ${names.join(', ')}` : ''
  }
  const workflowList = workflows.map((w) => `"${w.id}" (${w.title}: ${w.description}${paramList(w)})`).join('; ')
  async function ownTask(taskId: string, tool: string): Promise<ScheduledTask> {
    const task = await getScheduledTask(taskId)
    // Another agent's, tenant's, customer's, or operator's task reads exactly like a missing one.
    if (!task || !matchesScope(task)) throw new Error(`${tool}: no scheduled task "${taskId}" for this agent`)
    return task
  }

  const scheduleTask: ToolDefinition = {
    name: 'system_schedule_task',
    description:
      'Schedule a message to yourself for later — once at a set time, or repeatedly on an interval — like setting a reminder or a cron job.' +
      (workflows.length
        ? ' To run one of your workflows on a schedule, give its workflow_id instead of a message, and its params (names ending in ? are optional): each run then starts with that workflow\'s start message and steps as they are at the time, so later edits to the workflow apply. Your workflows: ' + workflowList + '.'
        : '') +
      ' When it fires you receive the message as a new conversation (none of the current one carries over, so make the message self-contained) and handle it with your tools as usual, with no person live. A tool call that needs approval goes wherever your approval requests are sent and waits; if nowhere is set, it is denied. Use only when the user asks for something to happen later or regularly, never on your own initiative. Times are in this workspace\'s time zone, ' + timeZone + ', unless you give an offset, so when the user means another time zone, give its offset. Prefer the longest interval that serves them since each run is a model call, and confirm the schedule back in plain words. Returns task_id, next_run_at and next_run_local (the workspace\'s time).',
    input_schema: {
      type: 'object',
      properties: {
        message: {
          type: 'string',
          description: 'What you will receive when the task fires, written as an instruction to your future self with every detail it needs, e.g. "Check whether order 4417 has shipped and email the customer at a@example.com if it has." Leave it out when giving workflow_id.',
        },
        ...(workflows.length
          ? {
              workflow_id: { type: 'string', enum: workflows.map((w) => w.id), description: 'One of your workflows, to run it on this schedule instead of a message.' },
              params: { type: 'object', description: 'The workflow\'s parameters for every run, e.g. { "region": "US" }.', additionalProperties: { type: 'string' } },
            }
          : {}),
        schedule: {
          type: 'object',
          description:
            'Either { "run_at": "<ISO 8601 timestamp>" } for once, or { "every": "<interval>", ... } to repeat until cancelled — a number plus s/m/h/d, e.g. "30m", "1h", "1d"; 30s at the shortest. A timestamp without an offset, like "2026-11-02T09:00", is in the workspace\'s time zone (' + timeZone + '). A repeating task keeps its first slot: started at 10:07 with "1h", it fires at 11:07, 12:07, ... For a time of day or day of week, add "at" (24-hour "HH:MM") and for weekly "weekday": "every day at 9am" is { "every": "1d", "at": "09:00" }; "every Monday at 9am" is { "every": "7d", "at": "09:00", "weekday": "monday" }. Daily and weekly tasks keep their time of day when the clocks change. Or give "start_at", a timestamp, for the first run.',
          properties: { run_at: { type: 'string' }, every: { type: 'string' }, at: { type: 'string' }, weekday: { type: 'string' }, start_at: { type: 'string' } },
        },
        task_name: { type: 'string', description: 'Optional short label, shown when listing tasks and in the console.' },
        notify: { type: 'boolean', description: 'Optional — also send each run\'s result through your notifier (where your approval requests go), so a person sees it.' },
      },
      required: ['schedule'],
    },
    execute: async (input) => {
      const active = (await listScheduledTasks({ agent: agentName })).filter((t) => t.status !== 'done' && t.status !== 'cancelled')
      if (active.length >= maxActivePerAgent()) {
        throw new Error(`system_schedule_task: you already have ${active.length} active scheduled tasks (the limit is ${maxActivePerAgent()}); cancel one you no longer need first`)
      }
      const workflowId = typeof input.workflow_id === 'string' && input.workflow_id ? input.workflow_id : undefined
      const workflow = workflowId ? workflows.find((w) => w.id === workflowId) : undefined
      if (workflowId && !workflow) {
        throw new Error(`system_schedule_task: you have no workflow "${workflowId}"${workflows.length ? `; yours are ${workflows.map((w) => `"${w.id}"`).join(', ')}` : ''}`)
      }
      let params: Record<string, string> | undefined
      if (workflow) {
        try {
          params = validateAgentParams(workflow, input.params)
        } catch (err) {
          throw new Error(`system_schedule_task: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
      const task = await createScheduledTask({
        agent: agentName,
        message: workflowId ? undefined : String(input.message ?? ''),
        workflow_id: workflowId,
        ...(params && Object.keys(params).length ? { params } : {}),
        ...(tenant !== 'default' ? { tenant } : {}),
        ...(customerId ? { customer_id: customerId } : { memory_access: options.memoryAccess ?? 'shared' }),
        schedule: (input.schedule ?? {}) as { run_at?: unknown; every?: unknown; start_at?: unknown; at?: unknown; weekday?: unknown },
        task_name: typeof input.task_name === 'string' ? input.task_name : undefined,
        notify: input.notify === true,
      })
      return JSON.stringify({ task_id: task.task_id, ...(workflowId ? { workflow_id: workflowId } : {}), next_run_at: task.next_run_at, next_run_local: nextRunLocal(task, timeZone), schedule: task.schedule })
    },
  }

  const listTasks: ToolDefinition = {
    name: 'system_list_scheduled_tasks',
    description:
      'List your own scheduled tasks (task_id, name, message or workflow_id, schedule, status, next_run_at, run_count, last_status). Check this before scheduling something recurring, so you don\'t create a duplicate. status "awaiting_approval" means a run is waiting on someone to approve or answer.',
    input_schema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['scheduled', 'running', 'awaiting_approval', 'paused', 'done', 'cancelled'],
          description: 'Optional — only tasks with this status.',
        },
      },
    },
    execute: async (input) => {
      const status = typeof input.status === 'string' ? (input.status as ScheduledTaskStatus) : undefined
      return JSON.stringify((await listScheduledTasks({ agent: agentName, status })).filter(matchesScope).map((t) => summary(t, timeZone)))
    },
    safe: true,
  }

  const checkTask: ToolDefinition = {
    name: 'system_check_scheduled_task',
    description:
      'Get one of your scheduled tasks in full — schedule, status, next_run_at, and recent runs, each "ok" with your reply from that run or "error" with what went wrong (for example, a call that needed approval was denied because nowhere is set to send approval requests).',
    input_schema: {
      type: 'object',
      properties: { task_id: { type: 'string', description: 'The task_id from system_schedule_task or system_list_scheduled_tasks.' } },
      required: ['task_id'],
    },
    execute: async (input) => JSON.stringify(await ownTask(String(input.task_id ?? ''), 'system_check_scheduled_task')),
    safe: true,
  }

  const cancelTask: ToolDefinition = {
    name: 'system_cancel_scheduled_task',
    description:
      'Cancel one of your scheduled tasks so it doesn\'t fire again. A run already waiting on an approval finishes first. Its history stays (status "cancelled").',
    input_schema: {
      type: 'object',
      properties: { task_id: { type: 'string', description: 'The task_id from system_schedule_task or system_list_scheduled_tasks.' } },
      required: ['task_id'],
    },
    execute: async (input) => {
      const task = await ownTask(String(input.task_id ?? ''), 'system_cancel_scheduled_task')
      if (task.status === 'cancelled') return JSON.stringify({ task_id: task.task_id, status: 'cancelled', already: true })
      const after = await cancelScheduledTask(task.task_id)
      return JSON.stringify({ task_id: task.task_id, status: after.status, ...(after.cancel_after_run ? { note: 'cancels once the run waiting on an approval finishes' } : {}) })
    },
  }

  return [scheduleTask, listTasks, checkTask, cancelTask]
}
