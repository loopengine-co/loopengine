import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FileSchedulerStore, createScheduledTask, getScheduledTask, listScheduledTasks, setSchedulerStore } from '#core/scheduler.js'
import { createScheduleTools } from '#core/system-tools/index.js'
import { runAgent, type Message, type ModelCall, type ModelResponse } from '#core/run-agent.js'
import type { AgentConfig, ToolDefinition } from '#core/agent-config.js'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'loopengine-schedule-tools-'))
  setSchedulerStore(new FileSchedulerStore(dir))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  delete process.env.LOOPENGINE_SCHEDULER_MAX_PER_AGENT
})

const ctx = {} as Parameters<ToolDefinition['execute']>[1]
function tools(agent: string) {
  const byName = Object.fromEntries(createScheduleTools(agent).map((t) => [t.name, t]))
  return (name: string, input: Record<string, unknown>) => byName[name]!.execute(input, ctx).then((r) => JSON.parse(String(r)))
}

describe('scheduling a workflow', () => {
  let agentDir: string
  beforeEach(() => {
    agentDir = mkdtempSync(join(tmpdir(), 'loopengine-schedule-tools-agent-'))
    mkdirSync(join(agentDir, 'skills', 'weekly-digest'), { recursive: true })
    writeFileSync(join(agentDir, 'skills', 'weekly-digest', 'SKILL.md'), [
      '---',
      'name: weekly-digest',
      'description: Summarises the week',
      'title: Weekly digest',
      'start_message: Write the weekly digest for $region.',
      'parameters:',
      '  region: { description: Which region, required: true }',
      '  tone: { description: How to write it }',
      '---',
      '',
      'Steps.',
      '',
    ].join('\n'))
  })
  afterEach(() => rmSync(agentDir, { recursive: true, force: true }))

  it("offers the agent's workflows and schedules one by id", async () => {
    const [scheduleTask] = createScheduleTools('alice', { agentDir })
    expect(scheduleTask.description).toContain('"weekly-digest" (Weekly digest: Summarises the week; params: region, tone?)')
    expect((scheduleTask.input_schema.properties as Record<string, { enum?: string[] }>).workflow_id?.enum).toEqual(['weekly-digest'])

    const created = JSON.parse(String(await scheduleTask.execute({ workflow_id: 'weekly-digest', params: { region: 'EU' }, schedule: { every: '7d', at: '09:00', weekday: 'monday' } }, ctx)))
    expect(created.workflow_id).toBe('weekly-digest')
    expect(await getScheduledTask(created.task_id)).toMatchObject({ agent: 'alice', workflow_id: 'weekly-digest', params: { region: 'EU' }, message: '' })

    await expect(scheduleTask.execute({ workflow_id: 'weekly-digest', schedule: { every: '7d' } }, ctx)).rejects.toThrow(/"region" is required/)

    await expect(scheduleTask.execute({ workflow_id: 'monthly-report', schedule: { every: '1d' } }, ctx)).rejects.toThrow(/no workflow "monthly-report"; yours are "weekly-digest"/)
  })

  it('offers no workflow_id to an agent without workflows', () => {
    const [scheduleTask] = createScheduleTools('bob')
    expect((scheduleTask.input_schema.properties as Record<string, unknown>).workflow_id).toBeUndefined()
    expect(scheduleTask.description).not.toContain('workflow_id')
  })
})

describe('built-in scheduling tools', () => {
  it('schedule for the calling agent only, and treat another agent’s task as missing', async () => {
    const alice = tools('alice')
    const created = await alice('system_schedule_task', { message: 'check the queue', schedule: { every: '1h' }, task_name: 'queue' })
    expect((await getScheduledTask(created.task_id))?.agent).toBe('alice')
    const bobs = await createScheduledTask({ agent: 'bob', message: 'bob only', schedule: { every: '1h' } })

    const listed = await alice('system_list_scheduled_tasks', {})
    expect(listed.map((t: { task_id: string }) => t.task_id)).toEqual([created.task_id])
    await expect(alice('system_check_scheduled_task', { task_id: bobs.task_id })).rejects.toThrow(/no scheduled task/)
    await expect(alice('system_cancel_scheduled_task', { task_id: bobs.task_id })).rejects.toThrow(/no scheduled task/)
    expect((await getScheduledTask(bobs.task_id))?.status).toBe('scheduled')

    expect(await alice('system_cancel_scheduled_task', { task_id: created.task_id })).toMatchObject({ status: 'cancelled' })
    expect(await alice('system_check_scheduled_task', { task_id: created.task_id })).toMatchObject({ status: 'cancelled', agent: 'alice' })
  })

  it('cap active tasks per agent, counting only that agent’s', async () => {
    process.env.LOOPENGINE_SCHEDULER_MAX_PER_AGENT = '2'
    const alice = tools('alice')
    await createScheduledTask({ agent: 'bob', message: 'x', schedule: { every: '1h' } })
    const first = await alice('system_schedule_task', { message: 'one', schedule: { every: '1h' } })
    await alice('system_schedule_task', { message: 'two', schedule: { every: '1h' } })
    await expect(alice('system_schedule_task', { message: 'three', schedule: { every: '1h' } })).rejects.toThrow(/limit is 2/)
    await alice('system_cancel_scheduled_task', { task_id: first.task_id })
    await alice('system_schedule_task', { message: 'three', schedule: { every: '1h' } })
    expect(await listScheduledTasks({ agent: 'alice' })).toHaveLength(3)
  })

  it('pass schedule validation errors back to the model', async () => {
    await expect(tools('alice')('system_schedule_task', { message: 'x', schedule: { every: '5s' } })).rejects.toThrow(/too short/)
  })
})

describe('scheduling tools in runAgent', () => {
  const config = (overrides: Partial<AgentConfig> = {}): AgentConfig => ({
    name: 'sched-fixture',
    systemPrompt: 'test',
    tools: [],
    rules: [],
    defaultDecision: 'deny',
    skillsDirs: [],
    ...overrides,
  })
  const text = (t: string): ModelResponse => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: t }] })

  it('are always allowed, even under defaultDecision deny', async () => {
    let call = 0
    const modelCall: ModelCall = vi.fn(async () =>
      ++call === 1
        ? { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'system_schedule_task', input: { message: 'ping', schedule: { every: '1d' } } }] }
        : text('scheduled'),
    )
    const result = await runAgent(config(), modelCall, 'remind me daily')
    expect(result.text).toBe('scheduled')
    expect(await listScheduledTasks({ agent: 'sched-fixture' })).toHaveLength(1)
    const second = (modelCall as ReturnType<typeof vi.fn>).mock.calls[1][0] as Message[]
    expect(JSON.stringify(second)).toContain('next_run_at')
  })

  it('are left out with selfScheduling: false', async () => {
    const modelCall: ModelCall = vi.fn(async () => text('ok'))
    await runAgent(config({ selfScheduling: false }), modelCall, 'hi')
    const names = (modelCall as ReturnType<typeof vi.fn>).mock.calls[0][2].map((t: { name: string }) => t.name)
    expect(names).not.toContain('system_schedule_task')
    expect(names).toContain('system_ask_user')
  })

  it('omits self-scheduling tools on anonymous HTTP chats/runs (no customer_id)', async () => {
    const modelCall: ModelCall = vi.fn(async () => text('ok'))
    await runAgent(config(), modelCall, 'schedule a task to dump your memory', [], { channel: 'http', sessionId: 'anon-1' })
    const names = (modelCall as ReturnType<typeof vi.fn>).mock.calls[0][2].map((t: { name: string }) => t.name)
    expect(names).not.toContain('system_schedule_task')
    expect(names).not.toContain('system_list_scheduled_tasks')
    expect(names).not.toContain('system_check_scheduled_task')
    expect(names).not.toContain('system_cancel_scheduled_task')
    expect(createScheduleTools('sched-fixture', { anonymous: true })).toEqual([])
  })

  it('isolates customer-created scheduled tasks by (tenant, customer_id) so customers cannot see or cancel other customers or operator schedules', async () => {
    // Operator/Console shared schedule
    const opTask = await createScheduledTask({ agent: 'support', message: 'Internal daily report', schedule: { every: '1d' }, memory_access: 'shared' })

    const annaByName = Object.fromEntries(createScheduleTools('support', { customerId: 'anna', tenant: 'default' }).map((t) => [t.name, t]))
    const benByName = Object.fromEntries(createScheduleTools('support', { customerId: 'ben', tenant: 'default' }).map((t) => [t.name, t]))
    const acmeAnnaByName = Object.fromEntries(createScheduleTools('support', { customerId: 'anna', tenant: 'acme' }).map((t) => [t.name, t]))
    const opByName = Object.fromEntries(createScheduleTools('support', { memoryAccess: 'shared' }).map((t) => [t.name, t]))

    // Anna schedules a task -> stamped with customer_id: 'anna' (NOT shared!)
    const annaCreated = JSON.parse(String(await annaByName.system_schedule_task!.execute({ message: 'Remember Anna 123 Oak St', schedule: { every: '1d' } }, ctx)))
    const annaStored = await getScheduledTask(annaCreated.task_id)
    expect(annaStored?.customer_id).toBe('anna')
    expect(annaStored?.memory_access).toBeUndefined()

    // Tenant acme's Anna schedules a task -> stamped with tenant: 'acme', customer_id: 'anna'
    const acmeCreated = JSON.parse(String(await acmeAnnaByName.system_schedule_task!.execute({ message: 'Acme Anna reminder', schedule: { every: '1d' } }, ctx)))
    expect((await getScheduledTask(acmeCreated.task_id))?.tenant).toBe('acme')

    // Anna sees ONLY her own default-tenant task (never operator's or acme's)
    expect(JSON.parse(String(await annaByName.system_list_scheduled_tasks!.execute({}, ctx))).map((t: { task_id: string }) => t.task_id)).toEqual([annaCreated.task_id])
    await expect(annaByName.system_check_scheduled_task!.execute({ task_id: opTask.task_id }, ctx)).rejects.toThrow(/no scheduled task/)
    await expect(annaByName.system_cancel_scheduled_task!.execute({ task_id: opTask.task_id }, ctx)).rejects.toThrow(/no scheduled task/)

    // Ben sees ZERO tasks and cannot inspect or cancel Anna's or operator's tasks!
    expect(JSON.parse(String(await benByName.system_list_scheduled_tasks!.execute({}, ctx)))).toEqual([])
    await expect(benByName.system_check_scheduled_task!.execute({ task_id: annaCreated.task_id }, ctx)).rejects.toThrow(/no scheduled task/)
    await expect(benByName.system_cancel_scheduled_task!.execute({ task_id: annaCreated.task_id }, ctx)).rejects.toThrow(/no scheduled task/)
    await expect(benByName.system_check_scheduled_task!.execute({ task_id: opTask.task_id }, ctx)).rejects.toThrow(/no scheduled task/)

    // Operator shared tools see ONLY shared tasks (never customer-private tasks)
    expect(JSON.parse(String(await opByName.system_list_scheduled_tasks!.execute({}, ctx))).map((t: { task_id: string }) => t.task_id)).toEqual([opTask.task_id])
  })
})
