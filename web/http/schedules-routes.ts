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
import { workspaceTimeZone } from '#core/time-zone.js'
import { readWorkflow, readWorkflows, validateParams } from '#core/workflows.js'
import { ensurePrimaryJob, PRIMARY_JOB_ID } from '../agent-self-improve.js'
import { migrateAgentWorkflows, postWorkflowResults } from '../workflow-admin.js'
import { requireAgent, sendError, sendJson, type ReadJsonBodyFn } from './respond.js'

export interface SchedulesRoutesDeps {
  getEntry: (name: string) => AgentModule | undefined
  tickScheduler: () => void
  readJsonBody: ReadJsonBodyFn
}

export function createSchedulesRoutes(deps: SchedulesRoutesDeps) {
  async function handleSchedulesGet(res: ServerResponse, agentName: string): Promise<void> {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    await migrateAgentWorkflows(agentName, agentDir(agentName))
    const workflows = readWorkflows(agentDir(agentName))
    const tasks = (await listScheduledTasks({ agent: agentName })).map((t) => {
      if (!t.workflow_id) return t
      const workflow = workflows.find((w) => w.id === t.workflow_id)
      const lead = workflow && (workflow.startMessage || workflow.instructions.split('\n').find((line) => line.trim()) || '')
      const startMessage = workflow && substituteParameters(lead!, t.params ?? {}, { declared: Object.keys(workflow.parameters) })
      return workflow
        ? { ...t, workflow: { id: workflow.id, title: workflow.title, description: workflow.description, start_message: startMessage } }
        : { ...t, workflow_missing: true }
    })
    sendJson(res, 200, {
      tasks,
      workflows: workflows.map((w) => ({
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
    const workflowId = typeof body.workflow_id === 'string' && body.workflow_id ? body.workflow_id : undefined
    let params: Record<string, string> | undefined
    if (workflowId) {
      if (workflowId === PRIMARY_JOB_ID && !readWorkflow(agentDir(agentName), workflowId)) {
        const entry = deps.getEntry(agentName)
        if (entry) ensurePrimaryJob(agentName, entry.config)
      }
      const workflow = readWorkflow(agentDir(agentName), workflowId)
      if (!workflow) {
        sendJson(res, 400, { error: `${agentName} has no workflow "${workflowId}"` })
        return
      }
      try {
        params = validateParams(workflow, body.params)
      } catch (err) {
        sendError(res, 400, err)
        return
      }
    }
    try {
      const task = await createScheduledTask({
        agent: agentName,
        message: typeof body.message === 'string' ? body.message : undefined,
        workflow_id: workflowId,
        ...(params && Object.keys(params).length ? { params } : {}),
        schedule: (body.schedule ?? {}) as { run_at?: unknown; every?: unknown; start_at?: unknown; at?: unknown; weekday?: unknown },
        task_name: typeof body.task_name === 'string' ? body.task_name : undefined,
        notify: !workflowId && (body.result_to_chat ?? body.notify) === true,
      })
      if (workflowId && (body.result_to_chat ?? body.notify) === true) postWorkflowResults(agentDir(agentName), workflowId)
      sendJson(res, 201, task)
    } catch (err) {
      sendError(res, err instanceof ScheduleError ? 400 : 500, err)
    }
  }

  async function handleSchedulePut(req: IncomingMessage, res: ServerResponse, taskId: string): Promise<void> {
    const task = await getScheduledTask(taskId)
    if (!task) {
      sendJson(res, 404, { error: `no scheduled task "${taskId}"` })
      return
    }
    const body = await deps.readJsonBody(req)
    let params: Record<string, string> | undefined
    if (body.params !== undefined && task.workflow_id) {
      const workflow = deps.getEntry(task.agent) ? readWorkflow(agentDir(task.agent), task.workflow_id) : undefined
      if (!workflow) {
        sendJson(res, 400, { error: `${task.agent} has no workflow "${task.workflow_id}"` })
        return
      }
      try {
        params = validateParams(workflow, body.params)
      } catch (err) {
        sendError(res, 400, err)
        return
      }
    }
    try {
      sendJson(
        res,
        200,
        await updateScheduledTask(taskId, {
          ...(typeof body.task_name === 'string' ? { task_name: body.task_name } : {}),
          ...(typeof body.message === 'string' ? { message: body.message } : {}),
          ...(params ? { params } : {}),
          ...(body.schedule && typeof body.schedule === 'object' ? { schedule: body.schedule as CreateScheduledTaskInput['schedule'] } : {}),
        }),
      )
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
          if (on) postWorkflowResults(agentDir(task.agent), task.workflow_id)
          sendJson(res, 200, await setScheduledTaskNotify(task.task_id, false))
          return true
        }
        sendJson(res, 200, await setScheduledTaskNotify(notifyMatch[1], on))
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
