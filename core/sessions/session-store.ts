// Where conversation history lives between calls to runAgent, and how
// concurrent requests for the *same* session are kept from racing on
// read-modify-write. Adapters never call load/save directly — they go
// through withSession, so locking isn't something each adapter has to
// remember to do correctly.
//
// Storage itself is SessionKnit: a durable, append-only, parent-linked log
// per session, rather than a flat blob rewritten whole on every turn. That
// buys two things runAgent's history array can't give itself:
//   - non-blocking, debounced writes instead of a full read-modify-write
//     of the entire session on every turn
//   - interruption detection — if the process dies between requesting
//     tools and recording their results (run-agent.ts pushes the
//     assistant's tool_use blocks as one message before any tool runs,
//     then one message bundling every tool_result once they've all
//     settled), the next resume() sees an assistant message with an
//     unanswered tool_use block and injects a note into context saying
//     so, instead of silently resending an incomplete turn as if it were
//     clean.
// SessionKnit's own topology repair (reattaching sibling branches under a
// shared parentId) is a defensive read-side repair for crash/corruption
// recovery, not something normal operation exercises — run-agent.ts
// bundles a whole turn's tool_use/tool_result blocks into one message
// each, and withSession below appends newMessages sequentially, so a
// turn's own appends are always a linear chain, siblings or not. It isn't
// a substitute for turn-level exclusivity either way, so this module
// still serializes concurrent withSession calls for the same sessionId
// itself (KeyedMutex / a Redis lock), same as before.
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { Redis } from 'ioredis'
import { auditDb } from '../audit-store.js'
import { SessionKnit, FileStorage, type Storage, type SessionEntry } from './sessionknit.js'
import type { Message } from '#core/run-agent.js'

export interface SessionResult<T> {
  /** Exactly what this turn added — durably appended as-is, in order.
   * This has to come from the caller explicitly (runAgent's own
   * RunAgentResult.newMessages) rather than being inferred by diffing a
   * returned `history` against what withSession loaded: that only works
   * if history only ever grows, which isn't true once compaction.ts's own
   * recovery can shrink/rewrite it mid-turn — see RunAgentResult's own
   * doc comment for the full reasoning. */
  newMessages: Message[]
  result: T
}

export interface SessionStore {
  /** Loads history for sessionId, runs fn exclusively — no other
   * withSession call for the same sessionId runs concurrently, in this
   * process or (for RedisSessionStore) any other — durably appends
   * fn's result.newMessages in order, and resolves with fn's result. */
  withSession<T>(sessionId: string, fn: (history: Message[]) => Promise<SessionResult<T>>): Promise<T>
  /** Read-only peek at a session's current history — no new turn, nothing
   * appended. Backs adapters/http.ts's GET .../sessions/:id (the
   * playground's "resume a past conversation" sidebar rehydrates the chat
   * pane from this, rather than pretending a new message was sent).
   * Deliberately *not* behind withSession's own per-sessionId exclusivity
   * — see the concrete implementation's own doc comment for why that's
   * safe, and why this needs to work *especially* while a turn is still
   * in flight (blocked on a human — see web/web-approver.ts /
   * system-tools/ask_user.ts),
   * not only once it's finished. */
  getHistory(sessionId: string): Promise<Message[]>
  close(): Promise<void>
}

/** Serializes async work per key within this process. Good enough for
 * FileSessionStore (single process); RedisSessionStore needs a real
 * distributed lock instead since multiple server instances share it. */
export class KeyedMutex {
  private tails = new Map<string, Promise<unknown>>()

  run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prevTail = this.tails.get(key) ?? Promise.resolve()
    const result = prevTail.then(fn, fn)
    const settled = result.catch(() => {})
    this.tails.set(key, settled)

    // Self-cleaning: once nothing is queued behind this key anymore,
    // drop it instead of leaking one Map entry per distinct key forever.
    // Every anonymous, auto-generated session id (see adapters/http.ts,
    // adapters/cli.ts) creates a brand-new key that would otherwise
    // never be visited again — an unbounded, permanent leak in a
    // long-running process. Identity-checked against the Map's *current*
    // value for this key, not just "did settled resolve" — a call queued
    // behind this one already replaced the entry with its own tail by
    // the time this fires, and deleting then would orphan that chain
    // instead of leaving it for its own turn to clean up.
    settled.then(() => {
      if (this.tails.get(key) === settled) this.tails.delete(key)
    })

    return result
  }

  /** Test-only: how many keys currently have an in-flight or
   * about-to-be-cleaned-up chain — should return to 0 once all queued
   * work across all keys has settled. */
  size(): number {
    return this.tails.size
  }
}

export interface JsonDirStoreOptions<T> {
  dir: string
  idOf: (item: T) => string
  invalidIdError: (id: string) => Error
  sort?: (a: T, b: T) => number
  /** Optional file mode passed to writeFileSync (e.g. 0o600 for secret hashes). */
  mode?: number
}

const jsonDirMutex = new KeyedMutex()

/** One JSON file per record under `dir`, with atomic `.tmp` rename and
 * per-id serialization via KeyedMutex. Shared by FileSchedulerStore,
 * FileRunStore, and FileTriggerStore. */
export class JsonDirStore<T> {
  private readonly dir: string
  private readonly idOf: (item: T) => string
  private readonly invalidIdError: (id: string) => Error
  private readonly sort?: (a: T, b: T) => number
  private readonly mode?: number

  constructor(options: JsonDirStoreOptions<T>) {
    this.dir = options.dir
    this.idOf = options.idOf
    this.invalidIdError = options.invalidIdError
    this.sort = options.sort
    this.mode = options.mode
  }

  private file(id: string): string {
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw this.invalidIdError(id)
    return path.join(this.dir, `${id}.json`)
  }

  async list(): Promise<T[]> {
    if (!existsSync(this.dir)) return []
    const items: T[] = []
    for (const name of readdirSync(this.dir)) {
      if (!name.endsWith('.json')) continue
      try {
        items.push(JSON.parse(readFileSync(path.join(this.dir, name), 'utf8')) as T)
      } catch {
        // Mid-write or removed between readdir and read.
      }
    }
    return this.sort ? items.sort(this.sort) : items
  }

  async get(id: string): Promise<T | undefined> {
    const file = this.file(id)
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : undefined
  }

  async put(item: T): Promise<void> {
    mkdirSync(this.dir, { recursive: true })
    const file = this.file(this.idOf(item))
    const json = JSON.stringify(item, null, 2)
    if (this.mode !== undefined) writeFileSync(file + '.tmp', json, { mode: this.mode })
    else writeFileSync(file + '.tmp', json)
    renameSync(file + '.tmp', file)
  }

  async remove(id: string): Promise<void> {
    rmSync(this.file(id), { force: true })
  }

  async update(id: string, fn: (item: T | undefined) => T | undefined): Promise<T | undefined> {
    return jsonDirMutex.run(`${this.dir}\0${id}`, async () => {
      const next = fn(await this.get(id))
      if (next) await this.put(next)
      return next
    })
  }
}

// run-agent.ts pushes the model's full response — tool_use blocks
// included — as one assistant message before any tool executes, then one
// user message bundling every tool_result once they've all settled
// (adapters/http.ts, adapters/cli.ts never see this — it lives entirely
// inside the messages array runAgent returns). If the process dies in
// that window, the assistant message with its unanswered tool_use
// block(s) is the last thing on disk.
function hasUnresolvedToolCall(message: Message): boolean {
  return (
    message.role === 'assistant' &&
    Array.isArray(message.content) &&
    message.content.some((block) => block.type === 'tool_use')
  )
}

// Exported so resumeAgent (run-agent.ts) can strip this exact message
// back out when it turns out the "interruption" wasn't a crash at all —
// see that constant's own doc comment for why the two can't be told
// apart at the point sessionknit's own resume() runs.
export const CRASH_RECOVERY_CONTINUATION =
  '[session resumed after an interruption — the assistant had requested tool calls but the process stopped before any results were recorded; treat those tools as not having run]'

function buildContinuation(): Message {
  return { role: 'user', content: CRASH_RECOVERY_CONTINUATION }
}

/** Wraps a SessionKnit log behind the flat load/run/append contract
 * runAgent's callers use. Shared by both the file- and Redis-backed
 * stores below — only the Storage and the lock differ. */
class SessionKnitStore implements SessionStore {
  private readonly knit: SessionKnit<Message>

  constructor(
    storage: Storage<Message>,
    private readonly lock: <T>(sessionId: string, fn: () => Promise<T>) => Promise<T>,
    private readonly onClose: () => Promise<void> = async () => {},
  ) {
    this.knit = new SessionKnit<Message>(storage, { hasUnresolvedToolCall, buildContinuation })
  }

  async withSession<T>(sessionId: string, fn: (history: Message[]) => Promise<SessionResult<T>>): Promise<T> {
    return this.lock(sessionId, async () => {
      const { messages, leafId } = await this.knit.resume(sessionId)
      const { newMessages, result } = await fn(messages)

      let parentId = leafId
      for (const message of newMessages) {
        const id = randomUUID()
        await this.knit.append(sessionId, { id, parentId, message })
        parentId = id
      }
      await this.knit.flush(sessionId)

      return result
    })
  }

  // Deliberately *not* behind this.lock the way withSession is — that
  // lock is held for withSession's *entire* fn(), which can now mean an
  // 'ask' decision or an ask_user question blocked on a human for
  // minutes (see web/web-approver.ts / system-tools/ask_user.ts). Confirmed
  // live: a session with a pending question hung this call indefinitely,
  // which is exactly backwards for what it's for — the playground's own
  // "resume a session" flow (see its own checkForPendingItems) needs this
  // to work *especially* while something's pending, not only once it
  // isn't. Safe unlocked: withSession's own append loop only ever runs
  // after fn() has already fully resolved (see its own body — nothing
  // about the *next* turn is written until then), so there's nothing for
  // an in-flight turn to race this against except that append loop
  // itself, a few awaits, not the human-wait duration in front of it. A
  // read that lands mid-append just sees an older, still-fully-valid
  // prefix, not torn data.
  async getHistory(sessionId: string): Promise<Message[]> {
    const { messages } = await this.knit.resume(sessionId)
    return messages
  }

  async close(): Promise<void> {
    await this.onClose()
  }
}

const fileMutex = new KeyedMutex()

/** One JSONL entry log per session under `dir`. Fine for a single local
 * process (CLI, dev server); not safe across multiple processes/instances
 * — those need RedisSessionStore. */
export class FileSessionStore extends SessionKnitStore {
  constructor(dir: string) {
    super(new FileStorage<Message>(dir), (sessionId, fn) => fileMutex.run(path.resolve(dir, sessionId), fn))
  }
}

/** SessionKnit Storage in the workspace's database (core/audit-store.ts):
 * one row per entry, with when it was written. A write is durable when
 * it returns, so flush() has nothing to do. A session still in
 * FileStorage's JSONL under `importFrom` is copied in the first time
 * it's read. */
export class SqliteEntryStorage implements Storage<Message> {
  constructor(
    private readonly db: DatabaseSync,
    private readonly importFrom?: string,
  ) {}

  async append(sessionId: string, entry: SessionEntry<Message>): Promise<void> {
    this.insert(sessionId, entry, new Date().toISOString())
  }

  private insert(sessionId: string, entry: SessionEntry<Message>, at: string): void {
    this.db.prepare('INSERT INTO session_entries (session_id, id, parent_id, at, data) VALUES (?, ?, ?, ?, ?)')
      .run(sessionId, entry.id, entry.parentId, at, JSON.stringify(entry.message))
  }

  async flush(): Promise<void> {}

  async readAll(sessionId: string): Promise<SessionEntry<Message>[]> {
    return (await this.readTimed(sessionId)).map(({ at: _at, ...entry }) => entry)
  }

  /** The entries with when each was written (imported ones: the file's
   * time, the same for each). */
  async readTimed(sessionId: string): Promise<(SessionEntry<Message> & { at: string })[]> {
    const read = () => this.db.prepare('SELECT id, parent_id, at, data FROM session_entries WHERE session_id = ? ORDER BY seq').all(sessionId) as { id: string; parent_id: string | null; at: string; data: string }[]
    let rows = read()
    if (!rows.length && this.importFrom && this.importFile(sessionId)) rows = read()
    return rows.map((r) => ({ id: r.id, parentId: r.parent_id, message: JSON.parse(r.data) as Message, at: r.at }))
  }

  private importFile(sessionId: string): boolean {
    const file = path.join(this.importFrom!, `${sessionId.replace(/[/\\]/g, '_')}.jsonl`)
    if (!existsSync(file)) return false
    const entries = readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((line) => {
      try {
        return [JSON.parse(line) as SessionEntry<Message>]
      } catch {
        return []
      }
    })
    if (!entries.length) return false
    const at = new Date().toISOString()
    this.db.exec('BEGIN')
    try {
      for (const entry of entries) this.insert(sessionId, entry, at)
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
    return true
  }
}

/** Sessions in the workspace's database; one process, like
 * FileSessionStore. Sessions in `.sessions` files (`importFrom`) are
 * copied in as they're first read. */
export class SqliteSessionStore extends SessionKnitStore {
  readonly entries: SqliteEntryStorage

  constructor(db: DatabaseSync, options: { importFrom?: string } = {}) {
    const entries = new SqliteEntryStorage(db, options.importFrom)
    super(entries, (sessionId, fn) => fileMutex.run(`sqlite:${sessionId}`, fn))
    this.entries = entries
  }
}

/** SessionKnit Storage backed by a Redis list — one RPUSH per appended
 * entry. Redis is already durable per write, so unlike FileStorage there's
 * nothing to debounce: flush() is a no-op. */
class RedisEntryStorage implements Storage<Message> {
  constructor(private readonly redis: Redis) {}

  private keyFor(sessionId: string): string {
    return `session-log:${sessionId}`
  }

  async append(sessionId: string, entry: SessionEntry<Message>): Promise<void> {
    await this.redis.rpush(this.keyFor(sessionId), JSON.stringify(entry))
  }

  async flush(): Promise<void> {}

  async readAll(sessionId: string): Promise<SessionEntry<Message>[]> {
    const raw = await this.redis.lrange(this.keyFor(sessionId), 0, -1)
    return raw.map((line) => JSON.parse(line) as SessionEntry<Message>)
  }
}

export interface RedisSessionStoreOptions {
  lockTtlMs?: number
  lockRetryDelayMs?: number
  lockMaxWaitMs?: number
  /** Inject a pre-built client instead of connecting from redisUrl — e.g. to pass a fake in tests. */
  client?: Redis
}

const UNLOCK_IF_OWNER_SCRIPT = `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`
const RENEW_IF_OWNER_SCRIPT = `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("pexpire", KEYS[1], ARGV[2]) else return 0 end`

export interface RedisLockOptions {
  ttlMs: number
  retryDelayMs: number
  maxWaitMs: number
  /** Human-readable target for error messages, e.g. `session 's1'`. */
  target: string
  /** Unref the renewal timer so a short lock does not keep the event loop alive. */
  unrefTimer?: boolean
  /** Optional error thrown after fn() settles if a renewal confirmed the lock was lost mid-flight. */
  lockLostError?: () => Error
}

/** Single-instance Redis mutex (SET NX PX + recursive TTL renewal +
 * compare-and-delete unlock). Shared by RedisSessionStore and
 * RedisCheckpointStore. */
export async function withRedisLock<T>(
  redis: Redis,
  lockKey: string,
  options: RedisLockOptions,
  fn: () => Promise<T>,
): Promise<T> {
  const token = randomUUID()
  const deadline = Date.now() + options.maxWaitMs
  for (;;) {
    const ok = await redis.set(lockKey, token, 'PX', options.ttlMs, 'NX')
    if (ok) break
    if (Date.now() > deadline) throw new Error(`timed out waiting for lock on ${options.target}`)
    await new Promise((resolve) => setTimeout(resolve, options.retryDelayMs))
  }

  let lockLost = false
  let released = false
  let renewTimer: ReturnType<typeof setTimeout> | undefined
  const scheduleRenewal = (): void => {
    if (released) return
    renewTimer = setTimeout(async () => {
      if (released) return
      try {
        const renewed = await redis.eval(RENEW_IF_OWNER_SCRIPT, 1, lockKey, token, options.ttlMs)
        if (renewed !== 1) {
          lockLost = true
          return
        }
      } catch {
        // Transient network error — try again next tick while TTL holds.
      }
      if (!released) scheduleRenewal()
    }, Math.floor(options.ttlMs / 3))
    if (options.unrefTimer) renewTimer.unref?.()
  }
  scheduleRenewal()

  try {
    const result = await fn()
    if (lockLost && options.lockLostError) {
      throw options.lockLostError()
    }
    return result
  } finally {
    released = true
    clearTimeout(renewTimer)
    await redis.eval(UNLOCK_IF_OWNER_SCRIPT, 1, lockKey, token)
  }
}

/** Redis-backed store for multi-instance deployments. Locking is a
 * single-instance-Redis lock (SET NX PX + a compare-and-delete unlock
 * script) — good enough as long as session state lives in one Redis; true
 * multi-node Redlock is overkill until it doesn't. This lock is what keeps
 * two concurrent turns for the same session from interleaving appends
 * across instances — SessionKnit's own topology repair (reattaching
 * sibling branches within one resumed chain) is a defensive read-side
 * repair for crash recovery, not a substitute for that. */
export class RedisSessionStore extends SessionKnitStore {
  private readonly redis: Redis
  private readonly lockTtlMs: number
  private readonly lockRetryDelayMs: number
  private readonly lockMaxWaitMs: number

  constructor(redisUrl: string, options: RedisSessionStoreOptions = {}) {
    const redis = options.client ?? new Redis(redisUrl)
    super(
      new RedisEntryStorage(redis),
      (sessionId, fn) => this.withLock(sessionId, fn),
      () => redis.quit().then(() => {}),
    )
    this.redis = redis
    this.lockTtlMs = options.lockTtlMs ?? 30_000
    this.lockRetryDelayMs = options.lockRetryDelayMs ?? 50
    this.lockMaxWaitMs = options.lockMaxWaitMs ?? 15_000
  }

  private lockKeyFor(sessionId: string): string {
    return `session-lock:${sessionId}`
  }

  private async withLock<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
    return withRedisLock(
      this.redis,
      this.lockKeyFor(sessionId),
      {
        ttlMs: this.lockTtlMs,
        retryDelayMs: this.lockRetryDelayMs,
        maxWaitMs: this.lockMaxWaitMs,
        target: `session '${sessionId}'`,
        lockLostError: () =>
          new Error(
            `lock for session '${sessionId}' was lost mid-turn — a concurrent request may have run ` +
              "against the same session; this turn's result should not be trusted",
          ),
      },
      fn,
    )
  }
}

/** Picks the store from environment so adapters don't hardcode a backend:
 * REDIS_URL set -> RedisSessionStore (required once you run >1 instance);
 * otherwise the workspace's database, reading what's in .sessions as
 * each session is first opened; FileSessionStore under .sessions where
 * there's no database. */
export function createSessionStore(): SessionStore {
  const redisUrl = process.env.REDIS_URL
  if (redisUrl) return new RedisSessionStore(redisUrl)
  const db = auditDb()
  return db ? new SqliteSessionStore(db, { importFrom: '.sessions' }) : new FileSessionStore('.sessions')
}
