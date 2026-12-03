// Durable storage for a turn paused on one or more DurableApprover
// decisions — see HUMAN_IN_THE_LOOP.md for the full design. Mirrors
// session-store.ts's own shape deliberately: a small "load, run
// exclusively, persist" contract (withCheckpoint, here, plays the same
// role withSession does there), a file-backed store for local dev and a
// Redis-backed one for multi-instance deployments, and a
// REDIS_URL-gated factory. This module does no tool execution and knows
// nothing about ActAuth or the model loop — it only stores and locks;
// run-agent.ts/adapters/http.ts own deciding what a resolution actually
// does (see HUMAN_IN_THE_LOOP.md's own "request + raw resolve only"
// division of labor).
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { Redis } from 'ioredis'
import { auditDb } from './audit-store.js'
import type { ModelContentBlock } from './run-agent.js'
import { KeyedMutex } from './session-store.js'

export interface OutstandingItem {
  /** Which kind of durable decision this is — 'approval' (a gated tool
   * call) or 'question' (a system_ask_user call), see
   * HUMAN_IN_THE_LOOP.md's "Durable questions" section. Optional, not
   * required: this store is deliberately agnostic to what it's storing
   * (see this module's own header comment) — undefined means 'approval',
   * preserving every checkpoint written before 'question' existed.
   * adapters/http.ts's two resolve routes are the only things that ever
   * read this. */
  kind?: 'approval' | 'question'
  toolUseId: string
  tool: string
  args: Record<string, unknown>
  reason: string
}

export interface TurnCheckpoint {
  id: string
  sessionId: string
  agent: string
  tenant: string
  /** tool_result blocks already computed — either safely auto-allowed
   * calls from the same batch that ran immediately (see run-agent.ts's
   * bucket-then-execute), or outstanding items resolved since this
   * checkpoint was created. Complete and ready to push as the turn's
   * completing message the instant `outstanding` is empty. */
  resultsSoFar: ModelContentBlock[]
  /** Keyed by pendingId, not toolUseId — a pendingId is what an incoming
   * resolution actually names (a webhook callback, a magic-link visit),
   * and is what DurableApprover.requestDurableApproval handed out. */
  outstanding: Record<string, OutstandingItem>
  closed: boolean
  /** When the turn paused. Optional only because checkpoints written
   * before this field existed don't have it. */
  createdAt?: string
}

export interface CreateCheckpointInput {
  sessionId: string
  agent: string
  tenant: string
  resultsSoFar: ModelContentBlock[]
  outstanding: Record<string, OutstandingItem>
}

export interface CheckpointStore {
  create(input: CreateCheckpointInput): Promise<TurnCheckpoint>
  /** Loads the checkpoint `pendingId` belongs to, runs `fn` exclusively
   * for that checkpoint (serializes concurrent resolutions of different
   * outstanding items in the same checkpoint — see HUMAN_IN_THE_LOOP.md's
   * own "denial closes the checkpoint immediately" race), and persists
   * whatever checkpoint `fn` returns (or deletes it, once closed —
   * nothing revisits a closed checkpoint again).
   *
   * `fn` receives `undefined` for an unknown pendingId, or one whose
   * checkpoint is already closed — the graceful no-op case (a sibling
   * denial, or an earlier resolve of the very same pendingId, got there
   * first). `fn` itself decides what "closed" means (every outstanding
   * item resolved, or a denial that closes early and skips the rest) —
   * this store only persists the result, it never decides it. */
  withCheckpoint<T>(
    pendingId: string,
    fn: (checkpoint: TurnCheckpoint | undefined) => Promise<{ checkpoint: TurnCheckpoint | undefined; result: T }>,
  ): Promise<T>
  /** Every checkpoint still waiting on at least one decision, oldest
   * first — backs GET /agents/:name/pending. Reads without locking: a
   * snapshot for display, not something to act on without withCheckpoint. */
  listOpen(): Promise<TurnCheckpoint[]>
  /** The open checkpoint `pendingId` belongs to, read without locking —
   * for showing a decision page, not for acting on it (use
   * withCheckpoint for that). undefined once it's decided or unknown. */
  get(pendingId: string): Promise<TurnCheckpoint | undefined>
  close(): Promise<void>
}

function sortOldestFirst(list: TurnCheckpoint[]): TurnCheckpoint[] {
  return list.sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))
}

const fileMutex = new KeyedMutex()

/** One JSON file per checkpoint under `<dir>/checkpoints/`, plus one
 * small pendingId -> checkpointId pointer file per outstanding item under
 * `<dir>/pending-index/`. Fine for a single local process; not safe
 * across multiple processes/instances — those need RedisCheckpointStore. */
export class FileCheckpointStore implements CheckpointStore {
  private readonly checkpointsDir: string
  private readonly indexDir: string

  constructor(dir: string) {
    this.checkpointsDir = path.join(dir, 'checkpoints')
    this.indexDir = path.join(dir, 'pending-index')
    mkdirSync(this.checkpointsDir, { recursive: true })
    mkdirSync(this.indexDir, { recursive: true })
  }

  private safeId(id: string): string | null {
    if (!id || id.includes('/') || id.includes('\\') || id.includes('..') || id.includes('\0')) return null
    return id
  }

  private checkpointPath(id: string): string {
    const safe = this.safeId(id)
    if (!safe) throw new Error(`Invalid checkpoint id: ${id}`)
    return path.join(this.checkpointsDir, `${safe}.json`)
  }

  private indexPath(pendingId: string): string | null {
    const safe = this.safeId(pendingId)
    return safe ? path.join(this.indexDir, safe) : null
  }

  async create(input: CreateCheckpointInput): Promise<TurnCheckpoint> {
    const checkpoint: TurnCheckpoint = { id: randomUUID(), closed: false, createdAt: new Date().toISOString(), ...input }
    writeFileSync(this.checkpointPath(checkpoint.id), JSON.stringify(checkpoint))
    for (const pendingId of Object.keys(checkpoint.outstanding)) {
      const idx = this.indexPath(pendingId)
      if (!idx) throw new Error(`Invalid pendingId: ${pendingId}`)
      writeFileSync(idx, checkpoint.id)
    }
    return checkpoint
  }

  async withCheckpoint<T>(
    pendingId: string,
    fn: (checkpoint: TurnCheckpoint | undefined) => Promise<{ checkpoint: TurnCheckpoint | undefined; result: T }>,
  ): Promise<T> {
    const indexPath = this.indexPath(pendingId)
    if (!indexPath || !existsSync(indexPath)) return (await fn(undefined)).result

    const checkpointId = readFileSync(indexPath, 'utf8')
    return fileMutex.run(checkpointId, async () => {
      const checkpointPath = this.checkpointPath(checkpointId)
      // A concurrent resolution of a sibling pendingId in the same
      // checkpoint may have already closed (and removed) it while this
      // call was queued behind the mutex above.
      const current: TurnCheckpoint | undefined = existsSync(checkpointPath)
        ? (JSON.parse(readFileSync(checkpointPath, 'utf8')) as TurnCheckpoint)
        : undefined
      const { checkpoint, result } = await fn(current && !current.closed ? current : undefined)

      if (checkpoint) {
        if (checkpoint.closed) {
          rmSync(checkpointPath, { force: true })
          for (const id of [...Object.keys(current?.outstanding ?? {})]) {
            const p = this.indexPath(id)
            if (p) rmSync(p, { force: true })
          }
        } else {
          writeFileSync(checkpointPath, JSON.stringify(checkpoint))
        }
      }
      return result
    })
  }

  async get(pendingId: string): Promise<TurnCheckpoint | undefined> {
    const indexPath = this.indexPath(pendingId)
    if (!indexPath || !existsSync(indexPath)) return undefined
    const checkpointPath = this.checkpointPath(readFileSync(indexPath, 'utf8'))
    if (!existsSync(checkpointPath)) return undefined
    const checkpoint = JSON.parse(readFileSync(checkpointPath, 'utf8')) as TurnCheckpoint
    return !checkpoint.closed && checkpoint.outstanding[pendingId] ? checkpoint : undefined
  }

  async listOpen(): Promise<TurnCheckpoint[]> {
    const open: TurnCheckpoint[] = []
    for (const name of readdirSync(this.checkpointsDir)) {
      if (!name.endsWith('.json')) continue
      try {
        const checkpoint = JSON.parse(readFileSync(path.join(this.checkpointsDir, name), 'utf8')) as TurnCheckpoint
        if (!checkpoint.closed && Object.keys(checkpoint.outstanding).length) open.push(checkpoint)
      } catch {
        // A checkpoint mid-write or removed between readdir and read.
      }
    }
    return sortOldestFirst(open)
  }

  async close(): Promise<void> {}
}

/** Checkpoints in the workspace's database (core/audit-store.ts): one
 * row per open checkpoint, and one per outstanding pendingId pointing at
 * it. One process, like FileCheckpointStore (`fn` runs tools, so a
 * checkpoint is held with a mutex, not a transaction). The files of a
 * FileCheckpointStore in `importFrom` are copied in the first time. */
export class SqliteCheckpointStore implements CheckpointStore {
  private readonly db: DatabaseSync

  constructor(db: DatabaseSync, options: { importFrom?: string } = {}) {
    this.db = db
    if (options.importFrom) this.importFiles(options.importFrom)
  }

  private importFiles(dir: string): void {
    if (this.db.prepare("SELECT value FROM meta WHERE key = 'checkpoints_imported'").get()) return
    const checkpointsDir = path.join(dir, 'checkpoints')
    let count = 0
    if (existsSync(checkpointsDir)) {
      this.db.exec('BEGIN')
      try {
        for (const name of readdirSync(checkpointsDir)) {
          if (!name.endsWith('.json')) continue
          try {
            const checkpoint = JSON.parse(readFileSync(path.join(checkpointsDir, name), 'utf8')) as TurnCheckpoint
            if (checkpoint.id && !checkpoint.closed && Object.keys(checkpoint.outstanding ?? {}).length) {
              this.save(checkpoint, true)
              count++
            }
          } catch {
            // Not a checkpoint: skip it.
          }
        }
        this.db.exec('COMMIT')
      } catch (err) {
        this.db.exec('ROLLBACK')
        throw err
      }
    }
    this.db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('checkpoints_imported', ?)").run(`${new Date().toISOString()} ${count}`)
  }

  private save(checkpoint: TurnCheckpoint, index: boolean): void {
    this.db.prepare('INSERT OR REPLACE INTO checkpoints (id, agent, session_id, created_at, data) VALUES (?, ?, ?, ?, ?)')
      .run(checkpoint.id, checkpoint.agent, checkpoint.sessionId, checkpoint.createdAt ?? '', JSON.stringify(checkpoint))
    if (!index) return
    const point = this.db.prepare('INSERT OR REPLACE INTO pending (pending_id, checkpoint_id) VALUES (?, ?)')
    for (const pendingId of Object.keys(checkpoint.outstanding)) point.run(pendingId, checkpoint.id)
  }

  private load(checkpointId: string): TurnCheckpoint | undefined {
    const row = this.db.prepare('SELECT data FROM checkpoints WHERE id = ?').get(checkpointId) as { data: string } | undefined
    return row ? (JSON.parse(row.data) as TurnCheckpoint) : undefined
  }

  private checkpointIdOf(pendingId: string): string | undefined {
    const row = this.db.prepare('SELECT checkpoint_id FROM pending WHERE pending_id = ?').get(pendingId) as { checkpoint_id: string } | undefined
    return row?.checkpoint_id
  }

  async create(input: CreateCheckpointInput): Promise<TurnCheckpoint> {
    const checkpoint: TurnCheckpoint = { id: randomUUID(), closed: false, createdAt: new Date().toISOString(), ...input }
    this.db.exec('BEGIN')
    try {
      this.save(checkpoint, true)
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
    return checkpoint
  }

  async withCheckpoint<T>(
    pendingId: string,
    fn: (checkpoint: TurnCheckpoint | undefined) => Promise<{ checkpoint: TurnCheckpoint | undefined; result: T }>,
  ): Promise<T> {
    const checkpointId = this.checkpointIdOf(pendingId)
    if (!checkpointId) return (await fn(undefined)).result
    return fileMutex.run(checkpointId, async () => {
      // A sibling's resolution may have closed it while this call waited.
      const current = this.load(checkpointId)
      const { checkpoint, result } = await fn(current && !current.closed ? current : undefined)
      if (checkpoint) {
        if (checkpoint.closed) {
          this.db.prepare('DELETE FROM checkpoints WHERE id = ?').run(checkpointId)
          this.db.prepare('DELETE FROM pending WHERE checkpoint_id = ?').run(checkpointId)
        } else {
          this.save(checkpoint, false)
        }
      }
      return result
    })
  }

  async get(pendingId: string): Promise<TurnCheckpoint | undefined> {
    const checkpointId = this.checkpointIdOf(pendingId)
    const checkpoint = checkpointId ? this.load(checkpointId) : undefined
    return checkpoint && !checkpoint.closed && checkpoint.outstanding[pendingId] ? checkpoint : undefined
  }

  async listOpen(): Promise<TurnCheckpoint[]> {
    const rows = this.db.prepare('SELECT data FROM checkpoints ORDER BY created_at').all() as { data: string }[]
    return sortOldestFirst(rows.map((r) => JSON.parse(r.data) as TurnCheckpoint).filter((c) => !c.closed && Object.keys(c.outstanding).length))
  }

  async close(): Promise<void> {}
}

/** Redis-backed store for multi-instance deployments. Unlike
 * RedisSessionStore's lock (held for an entire turn, including however
 * long a live human takes), this one only ever needs to be held for a
 * quick read-modify-write — durable resolution never blocks on a human
 * while holding it — so a short SET NX PX lock with retry, no renewal
 * loop, is enough. */
export class RedisCheckpointStore implements CheckpointStore {
  private readonly redis: Redis
  private readonly lockTtlMs = 5_000
  private readonly lockRetryDelayMs = 50
  private readonly lockMaxWaitMs = 10_000

  constructor(redisUrl: string, client?: Redis) {
    this.redis = client ?? new Redis(redisUrl)
  }

  private checkpointKey(id: string): string {
    return `checkpoint:${id}`
  }

  private indexKey(pendingId: string): string {
    return `checkpoint-pending-index:${pendingId}`
  }

  private lockKey(checkpointId: string): string {
    return `checkpoint-lock:${checkpointId}`
  }

  private async withLock<T>(checkpointId: string, fn: () => Promise<T>): Promise<T> {
    const token = randomUUID()
    const key = this.lockKey(checkpointId)
    const deadline = Date.now() + this.lockMaxWaitMs
    for (;;) {
      const ok = await this.redis.set(key, token, 'PX', this.lockTtlMs, 'NX')
      if (ok) break
      if (Date.now() > deadline) throw new Error(`timed out waiting for lock on checkpoint '${checkpointId}'`)
      await new Promise((resolve) => setTimeout(resolve, this.lockRetryDelayMs))
    }
    let released = false
    let renewTimer: ReturnType<typeof setTimeout> | undefined
    const scheduleRenewal = (): void => {
      if (released) return
      renewTimer = setTimeout(async () => {
        if (released) return
        try {
          const ok = await this.redis.eval(
            `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("pexpire", KEYS[1], ARGV[2]) else return 0 end`,
            1,
            key,
            token,
            String(this.lockTtlMs),
          )
          if (!ok) return
        } catch {
          // Transient error — try again next tick while TTL still holds.
        }
        if (!released) scheduleRenewal()
      }, Math.floor(this.lockTtlMs / 3))
      renewTimer.unref?.()
    }
    scheduleRenewal()
    try {
      return await fn()
    } finally {
      released = true
      clearTimeout(renewTimer)
      // Compare-and-delete, same script shape session-store.ts's own
      // UNLOCK_IF_OWNER_SCRIPT uses — don't release a lock a slower
      // caller's TTL expiry already handed to someone else.
      await this.redis.eval(
        `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`,
        1,
        key,
        token,
      )
    }
  }

  async create(input: CreateCheckpointInput): Promise<TurnCheckpoint> {
    const checkpoint: TurnCheckpoint = { id: randomUUID(), closed: false, createdAt: new Date().toISOString(), ...input }
    await this.redis.set(this.checkpointKey(checkpoint.id), JSON.stringify(checkpoint))
    for (const pendingId of Object.keys(checkpoint.outstanding)) {
      await this.redis.set(this.indexKey(pendingId), checkpoint.id)
    }
    return checkpoint
  }

  async withCheckpoint<T>(
    pendingId: string,
    fn: (checkpoint: TurnCheckpoint | undefined) => Promise<{ checkpoint: TurnCheckpoint | undefined; result: T }>,
  ): Promise<T> {
    const checkpointId = await this.redis.get(this.indexKey(pendingId))
    if (!checkpointId) return (await fn(undefined)).result

    return this.withLock(checkpointId, async () => {
      const raw = await this.redis.get(this.checkpointKey(checkpointId))
      const current: TurnCheckpoint | undefined = raw ? (JSON.parse(raw) as TurnCheckpoint) : undefined
      const { checkpoint, result } = await fn(current && !current.closed ? current : undefined)

      if (checkpoint) {
        if (checkpoint.closed) {
          await this.redis.del(this.checkpointKey(checkpointId))
          for (const id of Object.keys(current?.outstanding ?? {})) await this.redis.del(this.indexKey(id))
        } else {
          await this.redis.set(this.checkpointKey(checkpointId), JSON.stringify(checkpoint))
        }
      }
      return result
    })
  }

  async get(pendingId: string): Promise<TurnCheckpoint | undefined> {
    const checkpointId = await this.redis.get(this.indexKey(pendingId))
    if (!checkpointId) return undefined
    const raw = await this.redis.get(this.checkpointKey(checkpointId))
    if (!raw) return undefined
    const checkpoint = JSON.parse(raw) as TurnCheckpoint
    return !checkpoint.closed && checkpoint.outstanding[pendingId] ? checkpoint : undefined
  }

  async listOpen(): Promise<TurnCheckpoint[]> {
    const open: TurnCheckpoint[] = []
    let cursor = '0'
    do {
      // checkpoint:<id> only — checkpoint-lock:/checkpoint-pending-index:
      // keys use a hyphen, so this pattern never matches them.
      const [next, keys] = await this.redis.scan(cursor, 'MATCH', 'checkpoint:*', 'COUNT', 200)
      cursor = next
      for (const key of keys) {
        const raw = await this.redis.get(key)
        if (!raw) continue
        const checkpoint = JSON.parse(raw) as TurnCheckpoint
        if (!checkpoint.closed && Object.keys(checkpoint.outstanding).length) open.push(checkpoint)
      }
    } while (cursor !== '0')
    return sortOldestFirst(open)
  }

  async close(): Promise<void> {
    await this.redis.quit()
  }
}

/** Same REDIS_URL-gated pattern as session-store.ts's own
 * createSessionStore(): set -> RedisCheckpointStore; otherwise the
 * workspace's database, copying in what's under .checkpoints the first
 * time; FileCheckpointStore under .checkpoints where there's no
 * database. */
export function createCheckpointStore(): CheckpointStore {
  const redisUrl = process.env.REDIS_URL
  if (redisUrl) return new RedisCheckpointStore(redisUrl)
  const db = auditDb()
  return db ? new SqliteCheckpointStore(db, { importFrom: '.checkpoints' }) : new FileCheckpointStore('.checkpoints')
}
