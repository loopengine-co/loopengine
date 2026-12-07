import { describe, expect, it } from 'vitest'
import { taskPathToWorkflowPath } from '#core/task-paths.js'

describe('task addresses', () => {
  it('reads each task address as the workflow address it stands for, keeping its query', () => {
    expect(taskPathToWorkflowPath('/tasks')).toBe('/workflows')
    expect(taskPathToWorkflowPath('/tasks?new=1&agent=shop')).toBe('/workflows?new=1&agent=shop')
    expect(taskPathToWorkflowPath('/tasks/overview')).toBe('/workflows/overview')
    expect(taskPathToWorkflowPath('/agents/shop/tasks')).toBe('/agents/shop/workflows')
    expect(taskPathToWorkflowPath('/agents/shop/tasks/refunds/run')).toBe('/agents/shop/workflows/refunds/run')
    expect(taskPathToWorkflowPath('/hooks/tasks/whk_abc')).toBe('/hooks/workflows/whk_abc')
  })

  it('leaves the older addresses and everything else as they are', () => {
    for (const url of ['/workflows', '/agents/shop/workflows/refunds/run', '/hooks/workflows/whk_abc', '/agents/tasks-bot/config', '/agents/shop/schedules/t1', '/taskset', '/agents/shop/tasksx'])
      expect(taskPathToWorkflowPath(url)).toBe(url)
  })
})
