import { describe, expect, it } from 'vitest'
import { normalizeWorkflowPath } from '#core/workflow-paths.js'

describe('workflow addresses', () => {
  it('rewrites legacy /tasks addresses to canonical /workflows addresses, keeping query', () => {
    expect(normalizeWorkflowPath('/tasks')).toBe('/workflows')
    expect(normalizeWorkflowPath('/tasks?new=1&agent=shop')).toBe('/workflows?new=1&agent=shop')
    expect(normalizeWorkflowPath('/tasks/overview')).toBe('/workflows/overview')
    expect(normalizeWorkflowPath('/agents/shop/tasks')).toBe('/agents/shop/workflows')
    expect(normalizeWorkflowPath('/agents/shop/tasks/refunds/run')).toBe('/agents/shop/workflows/refunds/run')
    expect(normalizeWorkflowPath('/hooks/tasks/whk_abc')).toBe('/hooks/workflows/whk_abc')
  })

  it('leaves canonical /workflows addresses and everything else as they are', () => {
    for (const url of ['/workflows', '/agents/shop/workflows/refunds/run', '/hooks/workflows/whk_abc', '/agents/tasks-bot/config', '/agents/shop/schedules/t1', '/taskset', '/agents/shop/tasksx'])
      expect(normalizeWorkflowPath(url)).toBe(url)
  })
})
