import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FileSchedulerStore, createScheduledTask, listScheduledTasks, setSchedulerStore } from '#core/scheduler.js'
import { FileAgentTriggerStore, createAgentTrigger, listAgentTriggers, setAgentTriggerStore } from '#core/agent-triggers.js'
import { openAuditDb } from '#core/audit-store.js'
import { FileMemoryStore, SqliteMemoryStore, customerMemoryOwner, getMemoryStore, rememberMemory, setMemoryStore } from '#core/memory.js'
import type { AgentJob } from '#core/agent-jobs.js'
import { getEntry, registerAgent, unregisterAgent } from '#core/agent-registry.js'
import { AgentAdminError, forgetAgent } from '#web/agent-admin.js'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'loopengine-agent-delete-'))
  setSchedulerStore(new FileSchedulerStore(dir))
  setAgentTriggerStore(new FileAgentTriggerStore(dir))
  setMemoryStore(new FileMemoryStore(dir))
})
afterEach(() => {
  setMemoryStore(undefined)
  rmSync(dir, { recursive: true, force: true })
})

const workflow: AgentJob = { id: 'daily', title: 'Daily', description: 'Daily report', startMessage: 'Report.', trigger: 'Every day', parameters: {}, steps: 'Steps.' }

describe('deleting an agent', () => {
  it("removes its folder, schedules, webhooks, and ALL memories (including customer partitions in SQLite), leaving other agents' alone", async () => {
    const db = openAuditDb(dir)
    try {
      if (db) setMemoryStore(new SqliteMemoryStore(db))
      const agentDir = join(dir, 'agents', 'helper')
      mkdirSync(join(agentDir, 'skills'), { recursive: true })
      writeFileSync(join(agentDir, 'index.ts'), 'export const config = {}\n')
      await createScheduledTask({ agent: 'helper', message: 'Report.', schedule: { every: '1d' } })
      await createScheduledTask({ agent: 'other', message: 'Report.', schedule: { every: '1d' } })
      await createAgentTrigger('helper', workflow, {})
      await createAgentTrigger('other', workflow, {})
      rememberMemory({ scope: 'agent', owner: 'helper', content: 'Helper note', source: 'agent' })
      rememberMemory({ scope: 'customer', owner: customerMemoryOwner('helper', 'anna', 'default'), content: 'Anna address', source: 'agent' })
      rememberMemory({ scope: 'agent', owner: 'other', content: 'Other note', source: 'agent' })

      expect(await forgetAgent('helper', agentDir)).toEqual({ schedules: 1, webhooks: 1, memories: 2 })
      expect(existsSync(agentDir)).toBe(false)
      expect(await listScheduledTasks({ agent: 'helper' })).toEqual([])
      expect(await listAgentTriggers('helper')).toEqual([])
      expect(getMemoryStore().listForAgentAllPartitions('helper')).toEqual([])
      expect(getMemoryStore().list('customer', customerMemoryOwner('helper', 'anna', 'default'))).toEqual([])
      expect(await listScheduledTasks({ agent: 'other' })).toHaveLength(1)
      expect(await listAgentTriggers('other')).toHaveLength(1)
      expect(getMemoryStore().listForAgentAllPartitions('other')).toHaveLength(1)
    } finally {
      db?.close()
    }
  })

  it('refuses an agent written as a single file, touching nothing', async () => {
    await createScheduledTask({ agent: 'coded', message: 'Report.', schedule: { every: '1d' } })
    await expect(forgetAgent('coded', join(dir, 'agents', 'coded'))).rejects.toThrow(AgentAdminError)
    expect(await listScheduledTasks({ agent: 'coded' })).toHaveLength(1)
  })

  it('takes it out of the live registry', () => {
    const name = 'agent-delete-test-fixture-agent'
    registerAgent({ config: { name, systemPrompt: 'fixture' }, createModelCall: () => { throw new Error('not called') } })
    expect(unregisterAgent(name)).toBe(true)
    expect(getEntry(name)).toBeUndefined()
    expect(unregisterAgent(name)).toBe(false)
  })
})
