// Schedules admin routes:
//   GET/POST /agents/:name/schedules
//   POST     /schedules/:id/(result-to-chat|notify)
//   POST     /schedules/:id/(run|pause|resume|cancel)
//   PUT      /schedules/:id
//   DELETE   /schedules/:id
import type { IncomingMessage, ServerResponse } from 'node:http'
import { agentDir } from '#core/agent-env.js'
import type { AgentModule } from '#core/discover-agents.js'
import {
  ScheduleError,
  cancelScheduledTask,
  createScheduledTask,
  deleteScheduledTask,
  getScheduledTask,
  listScheduledTasks,
  pauseScheduledTask,
  resumeScheduledTask,
  runScheduledTaskNow,
  setScheduledTaskNotify,
  updateScheduledTask,
  type CreateScheduledTaskInput,
} from '#core/scheduler.js'
import { substituteParameters } from '#core/skillgarden/index.js'
import { workspaceTimeZone } from '#core/utils/time-zone.js'
import { readAgentJob, readAgentJobs, validateAgentParams } from '#core/agent-jobs.js'
import { ensurePrimaryJob, PRIMARY_JOB_ID } from '../agent-self-improve.js'
import { migrateAgentJobs, postAgentResults, setAgentPostResults } from '../agent-admin.js'
import { requireAgent, sendError, sendJson, type ReadJsonBodyFn } from './respond.js'

export interface SchedulesRoutesDeps {
  getEntry: (name: string) => AgentModule | undefined
  tickScheduler: () => void
  readJsonBody: ReadJsonBodyFn
}

export function createSchedulesRoutes(deps: SchedulesRoutesDeps) {
  async function handleSchedulesGet(res: ServerResponse, agentName: string): Promise<void> {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    await migrateAgentJobs(agentName, agentDir(agentName))
    const jobs = readAgentJobs(agentDir(agentName))
    const tasks = (await listScheduledTasks({ agent: agentName })).map((t) => {
      const taskPrompt = (t.params && typeof t.params.input === 'string' && t.params.input) || t.message || ''
      if (!t.workflow_id) return { ...t, task_prompt: taskPrompt, result_to_chat: Boolean(t.notify) }
      const job = jobs.find((w) => w.id === t.workflow_id) ?? readAgentJob(agentDir(agentName), t.workflow_id)
      const lead = job && (job.startMessage || job.instructions.split('\n').find((line) => line.trim()) || '')
      const startMessage = job && substituteParameters(lead!, t.params ?? {}, { declared: Object.keys(job.parameters) })
      const resultToChat = Boolean(job?.delivery?.result_to_chat)
      return job
        ? { ...t, task_prompt: taskPrompt, result_to_chat: resultToChat, workflow: { id: job.id, title: job.title, description: job.description, start_message: startMessage } }
        : { ...t, task_prompt: taskPrompt, result_to_chat: Boolean(t.notify), workflow_missing: true }
    })
    sendJson(res, 200, {
      tasks,
      workflows: jobs.map((w) => ({
        id: w.id,
        title: w.title,
        description: w.description,
        start_message: w.startMessage || w.instructions.split('\n').find((line) => line.trim()) || '',
        parameters: w.parameters,
      })),
      time_zone: workspaceTimeZone(),
    })
  }

  async function handleSchedulesPost(req: IncomingMessage, res: ServerResponse, agentName: string): Promise<void> {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    const body = await deps.readJsonBody(req)
    const requestedJobId =
      typeof body.job_id === 'string' && body.job_id
        ? body.job_id
        : typeof body.workflow_id === 'string' && body.workflow_id
          ? body.workflow_id
          : undefined
    const rawPrompt =
      typeof body.prompt === 'string'
        ? body.prompt.trim()
        : typeof body.task_prompt === 'string'
          ? body.task_prompt.trim()
          : typeof body.message === 'string'
            ? body.message.trim()
            : ''
    const entry = deps.getEntry(agentName)
    // Route scheduled task prompts through the agent's primary job (`main`)
    // whenever it accepts `input`, so every scheduled job runs as a tracked
    // Agent Run (Runs, Trace, Feedback, Evaluate) — one specialist agent can
    // hold multiple schedules, each with its own task prompt.
    let workflowId = requestedJobId
    let rawParams: unknown = body.params
    const mainJobForPost = readAgentJob(agentDir(agentName), PRIMARY_JOB_ID)
    if (workflowId && workflowId !== PRIMARY_JOB_ID && !readAgentJob(agentDir(agentName), workflowId) && mainJobForPost) {
      workflowId = PRIMARY_JOB_ID
    }
    if (workflowId && rawPrompt && body.params === undefined) {
      const requestedJob = readAgentJob(agentDir(agentName), workflowId)
      if (requestedJob && !requestedJob.parameters.input && mainJobForPost?.parameters.input) {
        workflowId = PRIMARY_JOB_ID
      }
    }
    if (!workflowId && body.plain_message !== true) {
      const primary = readAgentJob(agentDir(agentName), PRIMARY_JOB_ID) ?? (entry ? ensurePrimaryJob(agentName, entry.config) : undefined)
      if (!rawPrompt) {
        workflowId = primary?.id ?? PRIMARY_JOB_ID
      } else if (primary && primary.parameters.input) {
        workflowId = primary.id
        const base = body.params && typeof body.params === 'object' && !Array.isArray(body.params) ? (body.params as Record<string, unknown>) : {}
        if (!('input' in base)) rawParams = { ...base, input: rawPrompt }
      }
    }
    let params: Record<string, string> | undefined
    if (workflowId) {
      if (workflowId === PRIMARY_JOB_ID && !readAgentJob(agentDir(agentName), workflowId) && entry) {
        ensurePrimaryJob(agentName, entry.config)
      }
      const job = readAgentJob(agentDir(agentName), workflowId)
      if (!job) {
        sendJson(res, 400, { error: `${agentName} has no job "${workflowId}"` })
        return
      }
      if (rawPrompt && job.parameters.input) {
        const base = rawParams && typeof rawParams === 'object' && !Array.isArray(rawParams) ? (rawParams as Record<string, unknown>) : {}
        if (!('input' in base)) rawParams = { ...base, input: rawPrompt }
      }
      try {
        params = validateAgentParams(job, rawParams)
      } catch (err) {
        sendError(res, 400, err)
        return
      }
    }
    try {
      const task = await createScheduledTask({
        agent: agentName,
        message: !workflowId ? (rawPrompt || (typeof body.message === 'string' ? body.message : undefined)) : undefined,
        workflow_id: workflowId,
        ...(params && Object.keys(params).length ? { params } : {}),
        schedule: (body.schedule ?? {}) as { run_at?: unknown; every?: unknown; start_at?: unknown; at?: unknown; weekday?: unknown },
        task_name: typeof body.task_name === 'string' ? body.task_name : undefined,
        notify: !workflowId && (body.result_to_chat ?? body.notify) === true,
      })
      if (workflowId && (body.result_to_chat ?? body.notify) === true) postAgentResults(agentDir(agentName), workflowId)
      sendJson(res, 201, task)
    } catch (err) {
      sendError(res, err instanceof ScheduleError ? 400 : 500, err)
    }
  }

  async function handleSchedulePut(req: IncomingMessage, res: ServerResponse, taskId: string): Promise<void> {
    let task = await getScheduledTask(taskId)
    if (!task) {
      sendJson(res, 404, { error: `no scheduled task "${taskId}"` })
      return
    }
    if (task.workflow_id && task.workflow_id !== PRIMARY_JOB_ID && deps.getEntry(task.agent)) {
      await migrateAgentJobs(task.agent, agentDir(task.agent))
      task = (await getScheduledTask(taskId)) ?? task
    }
    const body = await deps.readJsonBody(req)
    let params: Record<string, string> | undefined
    let nextWorkflowId: string | undefined
    const promptEdit =
      typeof body.prompt === 'string'
        ? body.prompt
        : typeof body.task_prompt === 'string'
          ? body.task_prompt
          : typeof body.message === 'string' && body.params === undefined
            ? body.message
            : undefined
    if ((body.params !== undefined || promptEdit !== undefined) && task.workflow_id) {
      let job = deps.getEntry(task.agent) ? readAgentJob(agentDir(task.agent), task.workflow_id) : undefined
      let nextRaw: unknown = body.params
      let shouldValidate = body.params !== undefined
      if (promptEdit !== undefined) {
        if (job?.parameters.input) {
          const base =
            body.params && typeof body.params === 'object' && !Array.isArray(body.params)
              ? { ...(body.params as Record<string, unknown>) }
              : { ...(task.params ?? {}) }
          if (promptEdit.trim()) base.input = promptEdit.trim()
          else delete base.input
          nextRaw = base
          shouldValidate = true
        } else if (promptEdit.trim()) {
          const mainJob = deps.getEntry(task.agent) ? readAgentJob(agentDir(task.agent), PRIMARY_JOB_ID) : undefined
          if (mainJob?.parameters.input) {
            job = mainJob
            nextWorkflowId = PRIMARY_JOB_ID
            const base =
              body.params && typeof body.params === 'object' && !Array.isArray(body.params)
                ? { ...(body.params as Record<string, unknown>) }
                : {}
            base.input = promptEdit.trim()
            nextRaw = base
            shouldValidate = true
          } else if (!job) {
            sendJson(res, 400, { error: `${task.agent} has no job "${task.workflow_id}"` })
            return
          } else {
            sendJson(res, 400, { error: `${job.title} does not accept a task prompt.` })
            return
          }
        }
      }
      if (shouldValidate) {
        if (!job) {
          sendJson(res, 400, { error: `${task.agent} has no job "${task.workflow_id}"` })
          return
        }
        try {
          params = validateAgentParams(job, nextRaw)
        } catch (err) {
          sendError(res, 400, err)
          return
        }
      }
    }
    const nextMessage = !task.workflow_id
      ? (typeof body.message === 'string' ? body.message : promptEdit !== undefined && promptEdit.trim() ? promptEdit.trim() : undefined)
      : undefined
    const nextResultToChat =
      typeof body.result_to_chat === 'boolean'
        ? body.result_to_chat
        : typeof body.notify === 'boolean'
          ? body.notify
          : undefined
    try {
      const updated = await updateScheduledTask(taskId, {
        ...(typeof body.task_name === 'string' ? { task_name: body.task_name } : {}),
        ...(nextWorkflowId ? { workflow_id: nextWorkflowId } : {}),
        ...(nextMessage !== undefined ? { message: nextMessage } : {}),
        ...(params !== undefined ? { params } : {}),
        ...(body.schedule && typeof body.schedule === 'object' ? { schedule: body.schedule as CreateScheduledTaskInput['schedule'] } : {}),
      })
      const effectiveWf = nextWorkflowId ?? updated.workflow_id
      if (nextResultToChat !== undefined) {
        if (effectiveWf && deps.getEntry(updated.agent)) {
          setAgentPostResults(agentDir(updated.agent), effectiveWf, nextResultToChat)
          if (updated.notify) await setScheduledTaskNotify(taskId, false)
        } else {
          await setScheduledTaskNotify(taskId, nextResultToChat)
        }
      }
      const resultToChat = effectiveWf
        ? Boolean(readAgentJob(agentDir(updated.agent), effectiveWf)?.delivery?.result_to_chat)
        : Boolean((await getScheduledTask(taskId))?.notify)
      sendJson(res, 200, { ...updated, result_to_chat: resultToChat })
    } catch (err) {
      sendError(res, err instanceof ScheduleError ? 400 : 500, err)
    }
  }

  async function handleScheduleAction(res: ServerResponse, taskId: string, action: string): Promise<void> {
    try {
      if (action === 'run') await runScheduledTaskNow(taskId)
      else if (action === 'pause') await pauseScheduledTask(taskId)
      else if (action === 'resume') await resumeScheduledTask(taskId)
      else if (action === 'cancel') await cancelScheduledTask(taskId)
      else {
        sendJson(res, 404, { error: `unknown action '${action}'` })
        return
      }
      if (action === 'run') deps.tickScheduler()
      sendJson(res, 200, await getScheduledTask(taskId))
    } catch (err) {
      sendError(res, err instanceof ScheduleError ? 404 : 500, err)
    }
  }

  async function handleSchedulesRoute(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
    const schedulesMatch = pathname.match(/^\/agents\/([^/]+)\/schedules$/)
    if (schedulesMatch && req.method === 'GET') {
      await handleSchedulesGet(res, decodeURIComponent(schedulesMatch[1]))
      return true
    }
    if (schedulesMatch && req.method === 'POST') {
      await handleSchedulesPost(req, res, decodeURIComponent(schedulesMatch[1]))
      return true
    }

    const notifyMatch = req.method === 'POST' && pathname.match(/^\/schedules\/([A-Za-z0-9_-]+)\/(?:result-to-chat|notify)$/)
    if (notifyMatch) {
      const body = await deps.readJsonBody(req)
      const on = body.result_to_chat ?? body.notify
      if (typeof on !== 'boolean') {
        sendJson(res, 400, { error: 'result_to_chat must be true or false' })
        return true
      }
      try {
        const task = (await listScheduledTasks()).find((t) => t.task_id === notifyMatch[1])
        if (task?.workflow_id && deps.getEntry(task.agent)) {
          setAgentPostResults(agentDir(task.agent), task.workflow_id, on)
          sendJson(res, 200, { ...(await setScheduledTaskNotify(task.task_id, false)), result_to_chat: on })
          return true
        }
        sendJson(res, 200, { ...(await setScheduledTaskNotify(notifyMatch[1], on)), result_to_chat: on })
      } catch (err) {
        sendError(res, err instanceof ScheduleError ? 404 : 500, err)
      }
      return true
    }

    const actionMatch = req.method === 'POST' && pathname.match(/^\/schedules\/([A-Za-z0-9_-]+)\/(run|pause|resume|cancel)$/)
    if (actionMatch) {
      await handleScheduleAction(res, actionMatch[1], actionMatch[2])
      return true
    }

    const putMatch = req.method === 'PUT' && pathname.match(/^\/schedules\/([A-Za-z0-9_-]+)$/)
    if (putMatch) {
      await handleSchedulePut(req, res, putMatch[1])
      return true
    }

    const deleteMatch = req.method === 'DELETE' && pathname.match(/^\/schedules\/([A-Za-z0-9_-]+)$/)
    if (deleteMatch) {
      await deleteScheduledTask(deleteMatch[1])
      sendJson(res, 200, { ok: true })
      return true
    }

    return false
  }

  return { handleSchedulesRoute }
}
