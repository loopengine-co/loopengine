import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openAuditDb } from '../core/audit-store.js'
import { FileCheckpointStore, SqliteCheckpointStore, type CheckpointStore, type CreateCheckpointInput } from '../core/security/durable-approvals.js'

const dirs: string[] = []
function tmpDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'loopengine-checkpoint-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function makeInput(overrides: Partial<CreateCheckpointInput> = {}): CreateCheckpointInput {
  return {
    sessionId: 's1',
    agent: 'customer-service',
    tenant: 'default',
    resultsSoFar: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }],
    outstanding: { p1: { toolUseId: 't2', tool: 'issue_refund', args: { amount: 900 }, reason: 'matched rule' } },
    ...overrides,
  }
}

const stores: [string, (dir: string) => CheckpointStore][] = [
  ['FileCheckpointStore', (dir) => new FileCheckpointStore(dir)],
  ['SqliteCheckpointStore', (dir) => new SqliteCheckpointStore(openAuditDb(dir)!)],
]

describe.each(stores)('%s', (_name, makeStore) => {
  it('gets the open checkpoint a pendingId belongs to, and nothing once it is decided', async () => {
    const store = makeStore(tmpDir())
    const created = await store.create(makeInput())
    expect((await store.get('p1'))?.id).toBe(created.id)
    expect(await store.get('unknown')).toBeUndefined()
    await store.withCheckpoint('p1', async (checkpoint) => ({ checkpoint: { ...checkpoint!, closed: true }, result: undefined }))
    expect(await store.get('p1')).toBeUndefined()
  })

  it('lists only checkpoints still waiting on a decision, oldest first', async () => {
    const store = makeStore(tmpDir())
    const first = await store.create(makeInput({ outstanding: { a1: { toolUseId: 't', tool: 'x', args: {}, reason: 'r' } } }))
    await new Promise((resolve) => setTimeout(resolve, 5))
    const second = await store.create(makeInput({ agent: 'other', outstanding: { b1: { toolUseId: 't', tool: 'y', args: {}, reason: 'r' } } }))
    const closed = await store.create(makeInput({ outstanding: { c1: { toolUseId: 't', tool: 'z', args: {}, reason: 'r' } } }))
    await store.withCheckpoint('c1', async (checkpoint) => ({ checkpoint: { ...checkpoint!, closed: true }, result: undefined }))

    const open = await store.listOpen()
    expect(open.map((c) => c.id)).toEqual([first.id, second.id])
    expect(open.map((c) => c.id)).not.toContain(closed.id)
    expect(typeof open[0].createdAt).toBe('string')
  })

  it('creates a checkpoint reachable by each of its pendingIds', async () => {
    const store = makeStore(tmpDir())
    const created = await store.create(makeInput())

    const seen = await store.withCheckpoint('p1', async (checkpoint) => ({ checkpoint, result: checkpoint }))
    expect(seen).toEqual(created)
  })

  it('passes undefined to fn for an unknown pendingId', async () => {
    const store = makeStore(tmpDir())
    const seen = await store.withCheckpoint('nonexistent', async (checkpoint) => ({ checkpoint, result: checkpoint }))
    expect(seen).toBeUndefined()
  })

  it('persists whatever checkpoint fn returns', async () => {
    const store = makeStore(tmpDir())
    await store.create(makeInput())

    await store.withCheckpoint('p1', async (checkpoint) => {
      const updated = { ...checkpoint!, resultsSoFar: [...checkpoint!.resultsSoFar, { type: 'tool_result', tool_use_id: 't2', content: 'refunded' }], outstanding: {} }
      return { checkpoint: updated, result: undefined }
    })

    const reread = await store.withCheckpoint('p1', async (checkpoint) => ({ checkpoint, result: checkpoint }))
    expect(reread?.resultsSoFar).toHaveLength(2)
    expect(reread?.outstanding).toEqual({})
  })

  it('removes a checkpoint (and every pendingId pointing at it) once fn marks it closed', async () => {
    const store = makeStore(tmpDir())
    await store.create(makeInput({ outstanding: { p1: { toolUseId: 't2', tool: 'a', args: {}, reason: 'r' }, p2: { toolUseId: 't3', tool: 'b', args: {}, reason: 'r' } } }))

    await store.withCheckpoint('p1', async (checkpoint) => ({ checkpoint: { ...checkpoint!, closed: true }, result: undefined }))

    expect(await store.withCheckpoint('p1', async (c) => ({ checkpoint: c, result: c }))).toBeUndefined()
    expect(await store.withCheckpoint('p2', async (c) => ({ checkpoint: c, result: c }))).toBeUndefined()
  })

  it('treats a pendingId whose checkpoint is already closed as unknown (graceful no-op case)', async () => {
    const store = makeStore(tmpDir())
    await store.create(makeInput({ outstanding: { p1: { toolUseId: 't2', tool: 'a', args: {}, reason: 'r' }, p2: { toolUseId: 't3', tool: 'b', args: {}, reason: 'r' } } }))

    // p1 resolves first and closes the checkpoint (simulating a denial).
    await store.withCheckpoint('p1', async (checkpoint) => ({ checkpoint: { ...checkpoint!, closed: true }, result: undefined }))

    // p2's own resolution arrives afterward, pointing at the same now-gone checkpoint.
    let calledWith: unknown = 'not called'
    await store.withCheckpoint('p2', async (checkpoint) => {
      calledWith = checkpoint
      return { checkpoint, result: undefined }
    })
    expect(calledWith).toBeUndefined()
  })

  it('serializes concurrent withCheckpoint calls for the same checkpoint', async () => {
    const store = makeStore(tmpDir())
    await store.create(makeInput({ outstanding: { p1: { toolUseId: 't2', tool: 'a', args: {}, reason: 'r' }, p2: { toolUseId: 't3', tool: 'b', args: {}, reason: 'r' } } }))
    const order: string[] = []

    const first = store.withCheckpoint('p1', async (checkpoint) => {
      order.push('first:start')
      await new Promise((resolve) => setTimeout(resolve, 30))
      order.push('first:end')
      const { p1: _p1, ...rest } = checkpoint!.outstanding
      return { checkpoint: { ...checkpoint!, outstanding: rest }, result: undefined }
    })
    const second = store.withCheckpoint('p2', async (checkpoint) => {
      order.push('second:start')
      const { p2: _p2, ...rest } = checkpoint!.outstanding
      return { checkpoint: { ...checkpoint!, closed: Object.keys(rest).length === 0, outstanding: rest }, result: undefined }
    })

    await Promise.all([first, second])
    expect(order).toEqual(['first:start', 'first:end', 'second:start'])
  })
})

describe('SqliteCheckpointStore', () => {
  it('copies open checkpoints from a FileCheckpointStore once', async () => {
    const dir = tmpDir()
    const files = new FileCheckpointStore(dir)
    const open = await files.create(makeInput())
    await files.create(makeInput({ outstanding: { p9: { toolUseId: 't9', tool: 'x', args: {}, reason: 'r' } } }))
    await files.withCheckpoint('p9', async (checkpoint) => ({ checkpoint: { ...checkpoint!, closed: true, outstanding: {} }, result: undefined }))

    const db = openAuditDb(dir)!
    const store = new SqliteCheckpointStore(db, { importFrom: dir })
    expect((await store.listOpen()).map((c) => c.id)).toEqual([open.id])
    expect(await store.get('p1')).toMatchObject({ id: open.id })
    await store.withCheckpoint('p1', async (checkpoint) => ({ checkpoint: { ...checkpoint!, closed: true, outstanding: {} }, result: undefined }))
    // Decided here, it isn't copied back in on the next start.
    expect(await new SqliteCheckpointStore(db, { importFrom: dir }).listOpen()).toEqual([])
  })
})
