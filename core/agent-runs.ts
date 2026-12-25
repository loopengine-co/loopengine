// Workflow runs: started by hand or by an app (Run now in the console, or
// POST /agents/:name/workflows/:id/run), or by a schedule that runs the
// workflow. Each is a record of its own here, so a workflow has one
// history of every run whatever started it, the Schedules tab only lists
// what is set to run, and each run can be looked up by its id afterwards
// (GET /agents/:name/runs/:id).
//
// A run executes the same way a scheduled task fires (supplied by the
// server, adapters/http.ts): an unattended agent turn whose approvals and
// questions go to the agent's messaging app and wait durably (or, for a
// run started with "decisions": "callback", only to its callback_url). A
// run that pauses there is settled by settleFromResume once someone
// decides.
//
// Stored in the workspace's database (core/audit-store.ts), kept for
// its retention period; the console lists each agent's latest
// MAX_FINISHED_PER_AGENT finished runs. Where there's no database (no
// node:sqlite), one JSON file per run under
// `<LOOPENGINE_SCHEDULER_DIR or .scheduler>/runs/`, keeping only those.
// Runs already in files are copied into the database once.
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { auditDb, recordEvent, retentionDays, schedulerDir } from './audit-store.js'
import { JsonDirStore } from './sessions/session-store.js'
import type { CallbackDelivery, RunAppEvent, RunDecisionsTo } from './run-callbacks.js'
import { MAX_OUTPUT_RETRIES, checkOutput, outputRetryMessage, type JsonSchema } from './utils/output-schema.js'

export type AgentRunStatus = 'running' | 'awaiting_approval' | 'done' | 'error'

export interface AgentRun {
  run_id: string
  agent: string
  workflow_id: string
  params?: Record<string, string>
  /** Who started it: the console's Run now, an app over the API, a
   * schedule, an outside service through a webhook trigger, a goal's
   * one-off job assigned to the agent (workflow_id is then empty), another
   * run it follows in a job's chain, or a person's message to the agent
   * (a Slack or Telegram thread, the console's chat): one run per
   * conversation, counted toward the workflow whose tools it used, if one. */
  source: 'console' | 'api' | 'schedule' | 'webhook' | 'assignment' | 'chain' | 'message'
  /** For source "message": where the conversation is. */
  via?: 'slack' | 'telegram' | 'lark' | 'chat'
  /** For source "message": who asked (their name in the app, or its id). */
  asked_by?: string
  /** For source "message": the tools that ran in it, in first-use order. */
  tools_used?: string[]
  /** For source "message": its last turn, and whether it has ended (it
   * went quiet, or the conversation moved on to another workflow), when it
   * went quiet open (no_reply), and whether feedback was asked. */
  updated_at?: string
  closed?: 'quiet' | 'switched'
  no_reply?: true
  feedback_asked?: true
  /** A test run, from New workflow's Run once to test: every action that
   * changes something waits for a person, whatever its permission. */
  test?: boolean
  /** Who the run is for, when the caller said (customer_id; customer-id.ts). */
  customer_id?: string
  /** For an assignment or a chained run: the goal and the job it's for. */
  job?: { goal: string; job: string }
  /** For a chained run: the run it follows, and how many runs came before
   * it in the chain (1 for the step after the first run). */
  chained_from?: string
  chain_depth?: number
  /** The webhook trigger that started it, for source "webhook"
   * (core/workflow-triggers.ts). */
  trigger_id?: string
  /** The schedule that started it, for source "schedule". */
  task_id?: string
  task_name?: string
  status: AgentRunStatus
  started_at: string
  finished_at?: string
  /** The message it started with: the workflow's start message and steps. */
  message: string
  session_id: string
  /** The agent's final reply, when done. */
  result?: string
  /** For a workflow with an output schema (core/output-schema.ts): the
   * result's JSON, once it matched. */
  output?: unknown
  /** How many times it was asked again for a result that didn't match
   * the output schema, and what was wrong the last time. */
  output_retries?: number
  output_errors?: string[]
  error?: string
  /** The approvals or questions it is waiting on. */
  pending_ids?: string[]
  /** Send its result to the agent's messaging app when it ends. */
  result_to_chat?: boolean
  /** The old name of result_to_chat, on runs recorded before it. */
  notify?: boolean
  /** Where its record is posted when it starts (with decisions_to), stops
   * for a decision, ends or fails (core/run-callbacks.ts). */
  callback_url?: string
  /** "callback": its approvals and questions go only to callback_url,
   * never to the agent's messaging app, and the app that gets them
   * answers through the API. "inbox": only to the Inbox. */
  decisions_to?: RunDecisionsTo
  /** Which moments callback_url is told about (appGets). */
  app_events?: RunAppEvent[]
  /** A message posted to the agent's messaging app when it starts. */
  chat_notice?: string
  /** Something asked for that couldn't be done, e.g. a chat notice with
   * no messaging app set up. The run goes ahead without it. */
  warnings?: string[]
  /** Each callback delivery, oldest first (the latest 10). */
  callbacks?: CallbackDelivery[]
  /** The workflow and shared policies versions it ran under
   * (core/audit-store.ts), when the workspace keeps versions. */
  versions?: RunVersions
  /** Each approval decided while it ran, oldest first, with who decided
   * (an email, or a chat name) when known. */
  decisions?: RunDecision[]
  /** Each question it asked that was answered, oldest first. */
  answers?: { question: string; answer: string; at: string; by?: string }[]
  /** What the app or person reported after it ended
   * (POST /agents/:name/runs/:id/feedback): the text actually used, how
   * much it was edited from the result, and a verdict. */
  feedback?: RunFeedback
}

export interface RunVersions {
  /** The workflow's version (core/audit-store.ts, kind "workflow"). */
  workflow?: number
  policies?: number
  /** On runs from when only the brief was versioned: the same number,
   * now the workflow's version. Read with agentVersionOf. */
  brief?: number
}

/** The workflow version a run ran under, whenever it was recorded. */
export function agentVersionOf(run: { versions?: RunVersions }): number | undefined {
  return run.versions?.workflow ?? run.versions?.brief
}

export interface RunDecision {
  tool: string
  approved: boolean
  at: string
  by?: string
  edited?: boolean
  /** For an approval changed before it ran: the input the agent asked
   * for, and what ran instead. */
  before?: unknown
  after?: unknown
  /** Why it was denied, when the person said. */
  reason?: string
  /** For one approved or denied as asked: its arguments (long values cut),
   * so a run of approvals can suggest a higher auto-approve limit. */
  args?: unknown
}

/** Where feedback came from: the console's Inbox or a run's page, a
 * signed link (from a messaging app, an email or a callback), or an app
 * through the API. */
export type FeedbackSource = 'inbox' | 'console' | 'slack' | 'telegram' | 'lark' | 'email' | 'webhook' | 'link' | 'api'
export const FEEDBACK_SOURCES: FeedbackSource[] = ['inbox', 'console', 'slack', 'telegram', 'lark', 'email', 'webhook', 'link', 'api']

export interface RunFeedback {
  verdict?: 'good' | 'bad'
  /** How far the text actually used is from the result. */
  edit?: 'none' | 'light' | 'heavy'
  final?: string
  note?: string
  /** "Remember this for next time": the person asks for this to be
   * followed from now on, a rule, not a one-off. */
  remember?: boolean
  /** Where it came from. */
  source?: FeedbackSource
  /** Who gave it: the person signed in, a name given with a link, or
   * what an app says of its user. */
  by?: string
  at: string
}

export type RunOutcome = { kind: 'done'; text: string } | { kind: 'pending'; pendingIds: string[] }

/** Runs the agent once: what a scheduled task's fire does. A workflow's
 * run says which workflow, for its own model. */
/** `test`: a test run (AgentRun.test): what changes something asks first. */
/** Only scheduled jobs and runs started in the Console share agent memory when
 * no `customer_id` is set. External API runs, webhook triggers, and any other
 * caller without a `customer_id` fail closed to `'anonymous'` so separate
 * callers never leak facts to each other. */
export function runMemoryAccessForSource(source: AgentRun['source']): 'shared' | 'anonymous' {
  return source === 'schedule' || source === 'console' ? 'shared' : 'anonymous'
}

export type ExecuteRun = (agent: string, message: string, sessionId: string, options?: { workflowId?: string; decisionsTo?: RunDecisionsTo; test?: boolean; tenant?: string; customerId?: string; memoryAccess?: 'shared' | 'anonymous' }) => Promise<RunOutcome>

const MAX_FINISHED_PER_AGENT = 500
const SESSION_PREFIX = 'run-'
/** A scheduled task's sessions (core/scheduler.ts). */
const SCHEDULE_SESSION_PREFIX = 'sched-'

export class RunError extends Error {}

// ---------- store ----------

export interface AgentRunStore {
  list(): Promise<AgentRun[]>
  get(runId: string): Promise<AgentRun | undefined>
  put(run: AgentRun): Promise<void>
  remove(runId: string): Promise<void>
  update(runId: string, fn: (run: AgentRun | undefined) => AgentRun | undefined): Promise<AgentRun | undefined>
  /** An agent's runs, newest first, without reading every run. */
  forAgent?(agent: string, filter: { workflowId?: string; limit?: number }): Promise<AgentRun[]>
  /** The run with this session, without reading every run. */
  bySession?(sessionId: string): Promise<AgentRun | undefined>
  /** Drops what's past keeping, instead of the runner's per-agent cap. */
  prune?(): Promise<void>
  /** A workflow's runs started at or after `since`, however many. */
  since?(agent: string, workflowId: string, since: string): Promise<AgentRun[]>
  /** Every kept run matching the filter, newest first. */
  search?(filter: AgentRunSearch): Promise<AgentRun[]>
}

/** What to look for among the runs kept (the Audit page's Cases). */
export interface AgentRunSearch {
  /** Text anywhere in the run: inputs, result, error, decisions. */
  q?: string
  agent?: string
  /** Only these agents' runs. */
  agents?: string[]
  workflowId?: string
  status?: AgentRunStatus
  /** Someone who decided or answered something in it. */
  by?: string
  /** Started within these ISO times, inclusive. */
  since?: string
  until?: string
  /** Started before this ISO time (the next page). */
  before?: string
  /** Runs worth a look: a person denied or changed what it did, its
   * result was marked bad (or heavily edited), or it asked a question. */
  flag?: 'overruled' | 'bad' | 'asked'
  limit?: number
}

function matchesSearch(run: AgentRun, f: AgentRunSearch): boolean {
  const people = [...(run.decisions ?? []), ...(run.answers ?? [])].map((d) => d.by)
  return (!f.agent || run.agent === f.agent)
    && (!f.agents || f.agents.includes(run.agent))
    && (!f.workflowId || run.workflow_id === f.workflowId)
    && (!f.status || run.status === f.status)
    && (!f.by || people.includes(f.by))
    && (!f.since || run.started_at >= f.since)
    && (!f.until || run.started_at <= f.until)
    && (!f.before || run.started_at < f.before)
    && (!f.q || JSON.stringify(run).toLowerCase().includes(f.q.toLowerCase()))
    && (f.flag !== 'overruled' || (run.decisions ?? []).some((d) => !d.approved || d.edited))
    && (f.flag !== 'bad' || run.feedback?.verdict === 'bad' || run.feedback?.edit === 'heavy')
    && (f.flag !== 'asked' || (run.answers ?? []).length > 0)
}

/** One JSON file per run under `<dir>/runs/` — one server process. */
export class FileAgentRunStore extends JsonDirStore<AgentRun> implements AgentRunStore {
  constructor(dir: string) {
    super({
      dir: path.join(dir, 'runs'),
      idOf: (run) => run.run_id,
      invalidIdError: (runId) => new RunError(`invalid run id "${runId}"`),
      sort: (a, b) => b.started_at.localeCompare(a.started_at),
    })
  }
}

const UNDER_WAY = "('running', 'awaiting_approval')"

/** Runs in the workspace's database (core/audit-store.ts). list() is what
 * the console shows: every run under way, and each agent's latest
 * `listed` finished ones; older runs stay until the retention period
 * ends. */
export class SqliteAgentRunStore implements AgentRunStore {
  private readonly db: DatabaseSync
  private readonly listed: number
  private lastPrune = 0

  /** `importFrom`: a scheduler folder whose runs/ JSON files are copied in
   * the first time. */
  constructor(db: DatabaseSync, options: { importFrom?: string; listed?: number } = {}) {
    this.db = db
    this.listed = options.listed ?? MAX_FINISHED_PER_AGENT
    if (options.importFrom) this.importFiles(options.importFrom)
  }

  private importFiles(dir: string): void {
    const done = this.db.prepare("SELECT value FROM meta WHERE key = 'runs_imported'").get()
    if (done) return
    const runsDir = path.join(dir, 'runs')
    let count = 0
    if (existsSync(runsDir)) {
      this.db.exec('BEGIN')
      try {
        for (const name of readdirSync(runsDir)) {
          if (!name.endsWith('.json')) continue
          try {
            const run = JSON.parse(readFileSync(path.join(runsDir, name), 'utf8')) as AgentRun
            if (run.run_id && run.agent) {
              this.write(run, 'OR IGNORE')
              count++
            }
          } catch {
            // Not a run: skip it.
          }
        }
        this.db.exec('COMMIT')
      } catch (err) {
        this.db.exec('ROLLBACK')
        throw err
      }
    }
    // The files stay, untouched, as they were.
    this.db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('runs_imported', ?)").run(`${new Date().toISOString()} ${count}`)
  }

  private write(run: AgentRun, conflict: 'OR REPLACE' | 'OR IGNORE' = 'OR REPLACE'): void {
    this.db.prepare(`INSERT ${conflict} INTO runs (run_id, agent, workflow_id, status, started_at, finished_at, session_id, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(run.run_id, run.agent, run.workflow_id ?? '', run.status, run.started_at, run.finished_at ?? null, run.session_id ?? '', JSON.stringify(run))
  }

  private read(row: unknown): AgentRun {
    return JSON.parse(String((row as { data: string }).data)) as AgentRun
  }

  async list(): Promise<AgentRun[]> {
    const rows = this.db.prepare(`
      SELECT data, started_at FROM runs WHERE status IN ${UNDER_WAY}
      UNION ALL
      SELECT data, started_at FROM (
        SELECT data, started_at, ROW_NUMBER() OVER (PARTITION BY agent ORDER BY started_at DESC) AS n
        FROM runs WHERE status NOT IN ${UNDER_WAY}
      ) WHERE n <= ?
      ORDER BY started_at DESC`).all(this.listed)
    return rows.map((r) => this.read(r))
  }

  async forAgent(agent: string, filter: { workflowId?: string; limit?: number }): Promise<AgentRun[]> {
    const limit = Math.min(filter.limit ?? this.listed, this.listed)
    const rows = filter.workflowId
      ? this.db.prepare('SELECT data FROM runs WHERE agent = ? AND workflow_id = ? ORDER BY started_at DESC LIMIT ?').all(agent, filter.workflowId, limit)
      : this.db.prepare('SELECT data FROM runs WHERE agent = ? ORDER BY started_at DESC LIMIT ?').all(agent, limit)
    return rows.map((r) => this.read(r))
  }

  async since(agent: string, workflowId: string, since: string): Promise<AgentRun[]> {
    return this.db.prepare('SELECT data FROM runs WHERE agent = ? AND workflow_id = ? AND started_at >= ? ORDER BY started_at').all(agent, workflowId, since).map((r) => this.read(r))
  }

  async search(f: AgentRunSearch): Promise<AgentRun[]> {
    const where: string[] = []
    const args: string[] = []
    const add = (clause: string, ...values: string[]) => {
      where.push(clause)
      args.push(...values)
    }
    if (f.agent) add('agent = ?', f.agent)
    if (f.agents) add(`agent IN (${f.agents.map(() => '?').join(', ') || "''"})`, ...f.agents)
    if (f.workflowId) add('workflow_id = ?', f.workflowId)
    if (f.status) add('status = ?', f.status)
    if (f.since) add('started_at >= ?', f.since)
    if (f.until) add('started_at <= ?', f.until)
    if (f.before) add('started_at < ?', f.before)
    if (f.by) add("(EXISTS (SELECT 1 FROM json_each(runs.data, '$.decisions') WHERE json_extract(value, '$.by') = ?) OR EXISTS (SELECT 1 FROM json_each(runs.data, '$.answers') WHERE json_extract(value, '$.by') = ?))", f.by, f.by)
    if (f.flag === 'overruled') add("EXISTS (SELECT 1 FROM json_each(runs.data, '$.decisions') WHERE json_extract(value, '$.approved') = 0 OR json_extract(value, '$.edited') = 1)")
    if (f.flag === 'bad') add("(json_extract(data, '$.feedback.verdict') = 'bad' OR json_extract(data, '$.feedback.edit') = 'heavy')")
    if (f.flag === 'asked') add("json_array_length(data, '$.answers') > 0")
    if (f.q) add("data LIKE ? ESCAPE '\\'", `%${f.q.replace(/[\\%_]/g, (c) => '\\' + c)}%`)
    const limit = Math.min(Math.max(f.limit ?? 50, 1), 200)
    const sql = `SELECT data FROM runs${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY started_at DESC LIMIT ${limit}`
    return this.db.prepare(sql).all(...args).map((r) => this.read(r))
  }

  async bySession(sessionId: string): Promise<AgentRun | undefined> {
    const row = this.db.prepare('SELECT data FROM runs WHERE session_id = ? ORDER BY started_at DESC LIMIT 1').get(sessionId)
    return row ? this.read(row) : undefined
  }

  async get(runId: string): Promise<AgentRun | undefined> {
    const row = this.db.prepare('SELECT data FROM runs WHERE run_id = ?').get(runId)
    return row ? this.read(row) : undefined
  }

  async put(run: AgentRun): Promise<void> {
    this.write(run)
  }

  async remove(runId: string): Promise<void> {
    this.db.prepare('DELETE FROM runs WHERE run_id = ?').run(runId)
  }

  // node:sqlite is synchronous, so read-change-write here can't interleave.
  async update(runId: string, fn: (run: AgentRun | undefined) => AgentRun | undefined): Promise<AgentRun | undefined> {
    const next = fn(await this.get(runId))
    if (next) this.write(next)
    return next
  }

  /** At most hourly: runs finished before the retention period. */
  async prune(): Promise<void> {
    if (Date.now() - this.lastPrune < 60 * 60 * 1000) return
    this.lastPrune = Date.now()
    const before = new Date(Date.now() - retentionDays() * 24 * 60 * 60 * 1000).toISOString()
    this.db.prepare(`DELETE FROM runs WHERE status NOT IN ${UNDER_WAY} AND COALESCE(finished_at, started_at) < ?`).run(before)
  }
}

let store: AgentRunStore | undefined

/** The process-wide store: the workspace's database, or JSON files in
 * `runs/` in the scheduler's folder where there's none. */
export function getAgentRunStore(): AgentRunStore {
  if (!store) {
    const db = auditDb()
    store = db ? new SqliteAgentRunStore(db, { importFrom: schedulerDir() }) : new FileAgentRunStore(schedulerDir())
  }
  return store
}

export function setAgentRunStore(next: AgentRunStore): void {
  store = next
}

// ---------- reading ----------

/** An agent's runs, newest first; of one workflow when `workflowId` is given. */
export async function listAgentRuns(agent: string, filter: { workflowId?: string; limit?: number } = {}): Promise<AgentRun[]> {
  const store = getAgentRunStore()
  if (store.forAgent) return store.forAgent(agent, filter)
  const runs = (await getAgentRunStore().list()).filter((r) => r.agent === agent && (!filter.workflowId || r.workflow_id === filter.workflowId))
  return filter.limit ? runs.slice(0, filter.limit) : runs
}

/** A workflow's runs started at or after `since` (an ISO time), oldest
 * first; from the console's list where the store keeps no more. */
export async function agentRunsSince(agent: string, workflowId: string, since: string): Promise<AgentRun[]> {
  const store = getAgentRunStore()
  if (store.since) return store.since(agent, workflowId, since)
  return (await listAgentRuns(agent, { workflowId })).filter((r) => r.started_at >= since).reverse()
}

/** Runs matching the filter, newest first: every one the store keeps
 * (the console's list where it keeps no more). */
export async function searchAgentRuns(filter: AgentRunSearch): Promise<AgentRun[]> {
  const store = getAgentRunStore()
  if (store.search) return store.search(filter)
  const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200)
  return (await store.list()).filter((r) => matchesSearch(r, filter)).slice(0, limit)
}

/** One of an agent's runs; undefined for another agent's. */
export async function getAgentRun(agent: string, runId: string): Promise<AgentRun | undefined> {
  if (!/^[A-Za-z0-9_-]+$/.test(runId)) return undefined
  const run = await getAgentRunStore().get(runId)
  return run && run.agent === agent ? run : undefined
}

export function isAgentRunUnderWay(run: AgentRun): boolean {
  return run.status === 'running' || run.status === 'awaiting_approval'
}

// ---------- running ----------

export interface StartAgentRunInput {
  agent: string
  workflow_id: string
  params?: Record<string, string>
  source: AgentRun['source']
  message: string
  result_to_chat?: boolean
  callback_url?: string
  decisions_to?: RunDecisionsTo
  app_events?: RunAppEvent[]
  chat_notice?: string
  warnings?: string[]
  trigger_id?: string
  job?: { goal: string; job: string }
  chained_from?: string
  chain_depth?: number
  test?: boolean
  /** Who the run is for (customer-id.ts). */
  customer_id?: string
}

export class AgentRunner {
  private readonly execute: ExecuteRun
  private readonly maxFinishedPerAgent: number
  private readonly onChange?: (run: AgentRun) => void | Promise<void>
  private readonly versionsFor?: (agent: string, workflowId: string) => RunVersions | undefined | Promise<RunVersions | undefined>
  /** The output schema a workflow's result must match, if it has one. */
  private readonly outputSchemaFor?: (agent: string, workflowId: string) => JsonSchema | undefined
  private readonly onFeedback?: (run: AgentRun) => void | Promise<void>
  private readonly inFlight = new Set<Promise<void>>()

  /** `onChange`: called with the run when it starts, and each time it
   * finishes, fails or stops for a decision (the server sends its chat
   * messages and callbacks). `versionsFor`: the workflow and policies
   * versions a run of this workflow starts under. `onFeedback`: called
   * with the run after feedback on its result, an approval decided or a
   * question answered is recorded (the server checks whether its
   * workflow has enough feedback to improve). */
  constructor(options: { execute: ExecuteRun; maxFinishedPerAgent?: number; onChange?: (run: AgentRun) => void | Promise<void>; versionsFor?: (agent: string, workflowId: string) => RunVersions | undefined | Promise<RunVersions | undefined>; outputSchemaFor?: (agent: string, workflowId: string) => JsonSchema | undefined; onFeedback?: (run: AgentRun) => void | Promise<void> }) {
    this.execute = options.execute
    this.onFeedback = options.onFeedback
    this.outputSchemaFor = options.outputSchemaFor
    this.maxFinishedPerAgent = options.maxFinishedPerAgent ?? MAX_FINISHED_PER_AGENT
    this.onChange = options.onChange
    this.versionsFor = options.versionsFor
  }

  private async versionsOf(agent: string, workflowId: string): Promise<{ versions?: RunVersions }> {
    if (!this.versionsFor || !workflowId) return {}
    try {
      const versions = await this.versionsFor(agent, workflowId)
      return versions && (versions.workflow || versions.policies) ? { versions } : {}
    } catch (err) {
      console.error('[loopengine] could not note the versions a run starts under:', err)
      return {}
    }
  }

  private changed(run: AgentRun | undefined): void {
    if (!run || !this.onChange) return
    void Promise.resolve()
      .then(() => this.onChange!(run))
      .catch((err) => console.error(`[loopengine] reporting run ${run.run_id} failed:`, err))
  }

  /** Records a run and starts it; returns at once with the record. */
  async start(input: StartAgentRunInput): Promise<AgentRun> {
    const runId = randomUUID()
    const run: AgentRun = {
      run_id: runId,
      agent: input.agent,
      workflow_id: input.workflow_id,
      ...(input.params && Object.keys(input.params).length ? { params: input.params } : {}),
      source: input.source,
      ...(input.result_to_chat ? { result_to_chat: true } : {}),
      ...(input.callback_url ? { callback_url: input.callback_url } : {}),
      ...(input.decisions_to ? { decisions_to: input.decisions_to } : {}),
      ...(input.app_events ? { app_events: input.app_events } : {}),
      ...(input.chat_notice ? { chat_notice: input.chat_notice } : {}),
      ...(input.warnings?.length ? { warnings: input.warnings } : {}),
      ...(input.trigger_id ? { trigger_id: input.trigger_id } : {}),
      ...(input.test ? { test: true } : {}),
      ...(input.customer_id ? { customer_id: input.customer_id } : {}),
      ...(input.job ? { job: input.job } : {}),
      ...(input.chained_from ? { chained_from: input.chained_from, chain_depth: input.chain_depth ?? 1 } : {}),
      ...(await this.versionsOf(input.agent, input.workflow_id)),
      status: 'running',
      started_at: new Date().toISOString(),
      message: input.message,
      session_id: `${SESSION_PREFIX}${runId.slice(0, 8)}-${Date.now().toString(36)}`,
    }
    await getAgentRunStore().put(run)
    await this.prune(input.agent)
    this.changed(run)
    const job = this.run(run).finally(() => this.inFlight.delete(job))
    this.inFlight.add(job)
    return run
  }

  /** A schedule firing one of its agent's workflows (the scheduler's fire,
   * for a workflow task): recorded as a run of the workflow, then run the
   * usual way. Returns the outcome for the scheduler, and throws what the
   * run threw, so the schedule's own history records it too. */
  async runForSchedule(input: { agent: string; workflow_id: string; params?: Record<string, string>; task_id: string; task_name?: string; message: string; session_id: string; tenant?: string; customer_id?: string; memory_access?: 'shared' | 'anonymous' } & Pick<StartAgentRunInput, 'result_to_chat' | 'callback_url' | 'decisions_to' | 'app_events' | 'chat_notice' | 'warnings'>): Promise<RunOutcome> {
    const run: AgentRun = {
      run_id: randomUUID(),
      agent: input.agent,
      workflow_id: input.workflow_id,
      ...(input.params && Object.keys(input.params).length ? { params: input.params } : {}),
      source: 'schedule',
      task_id: input.task_id,
      ...(input.task_name ? { task_name: input.task_name } : {}),
      ...(input.customer_id ? { customer_id: input.customer_id } : {}),
      ...(input.result_to_chat ? { result_to_chat: true } : {}),
      ...(input.callback_url ? { callback_url: input.callback_url } : {}),
      ...(input.decisions_to ? { decisions_to: input.decisions_to } : {}),
      ...(input.app_events ? { app_events: input.app_events } : {}),
      ...(input.chat_notice ? { chat_notice: input.chat_notice } : {}),
      ...(input.warnings?.length ? { warnings: input.warnings } : {}),
      ...(await this.versionsOf(input.agent, input.workflow_id)),
      status: 'running',
      started_at: new Date().toISOString(),
      message: input.message,
      session_id: input.session_id,
    }
    await getAgentRunStore().put(run)
    await this.prune(input.agent)
    this.changed(run)
    const effectiveMemoryAccess: 'shared' | 'anonymous' | undefined = run.customer_id ? undefined : (input.memory_access ?? runMemoryAccessForSource(run.source))
    try {
      const outcome = await this.execute(run.agent, run.message, run.session_id, { workflowId: run.workflow_id, ...(run.decisions_to ? { decisionsTo: run.decisions_to } : {}), ...(run.test ? { test: true } : {}), ...(input.tenant ? { tenant: input.tenant } : {}), ...(run.customer_id ? { customerId: run.customer_id } : { memoryAccess: effectiveMemoryAccess }) })
      if (outcome.kind === 'pending') {
        this.changed(await getAgentRunStore().update(run.run_id, (r) => r && { ...r, status: 'awaiting_approval', pending_ids: outcome.pendingIds }))
        return outcome
      }
      const ended = await this.complete(run, outcome.text, { tenant: input.tenant, memoryAccess: effectiveMemoryAccess })
      if (ended.kind === 'failed') throw new Error(ended.error)
      return ended
    } catch (err) {
      await this.finish(run.run_id, { status: 'error', error: err instanceof Error ? err.message : String(err) })
      throw err
    }
  }

  /** Waits for the runs this process has started (tests, shutdown). */
  async idle(): Promise<void> {
    await Promise.all([...this.inFlight])
  }

  /** How many runs are executing right now (for idle-shutdown checks). */
  get running(): number {
    return this.inFlight.size
  }

  private async run(run: AgentRun): Promise<void> {
    try {
      const outcome = await this.execute(run.agent, run.message, run.session_id, { workflowId: run.workflow_id, ...(run.decisions_to ? { decisionsTo: run.decisions_to } : {}), ...(run.test ? { test: true } : {}), ...(run.customer_id ? { customerId: run.customer_id } : { memoryAccess: runMemoryAccessForSource(run.source) }) })
      if (outcome.kind === 'pending') {
        this.changed(await getAgentRunStore().update(run.run_id, (r) => r && { ...r, status: 'awaiting_approval', pending_ids: outcome.pendingIds }))
        return
      }
      await this.complete(run, outcome.text)
    } catch (err) {
      await this.finish(run.run_id, { status: 'error', error: err instanceof Error ? err.message : String(err) })
    }
  }

  /** A run's reply is in: done, unless its workflow has an output schema
   * the reply doesn't match. Then the agent is told what's wrong and asked
   * again in the same conversation, up to MAX_OUTPUT_RETRIES times in all
   * (counted on the run, across pauses for approval), and the run fails
   * if it still doesn't match. */
  private async complete(run: AgentRun, text: string, extra?: { tenant?: string; memoryAccess?: 'shared' | 'anonymous' }): Promise<RunOutcome | { kind: 'failed'; error: string }> {
    const schema = run.workflow_id ? this.outputSchemaFor?.(run.agent, run.workflow_id) : undefined
    if (!schema) {
      await this.finish(run.run_id, { status: 'done', result: text })
      return { kind: 'done', text }
    }
    let reply = text
    let retries = run.output_retries ?? 0
    for (;;) {
      const check = checkOutput(schema, reply)
      if (check.ok) {
        await this.finish(run.run_id, { status: 'done', result: reply, output: check.value, output_errors: undefined })
        return { kind: 'done', text: reply }
      }
      if (retries >= MAX_OUTPUT_RETRIES) {
        const error = `The result didn't match the workflow's output schema${retries ? ` after ${retries === 1 ? 'one retry' : `${retries} retries`}` : ''}: ${check.errors.join('; ')}`
        await this.finish(run.run_id, { status: 'error', result: reply, error, output_errors: check.errors })
        return { kind: 'failed', error }
      }
      retries++
      await getAgentRunStore().update(run.run_id, (r) => r && { ...r, output_retries: retries, output_errors: check.errors })
      const retryMemoryAccess = extra?.memoryAccess ?? runMemoryAccessForSource(run.source)
      const outcome = await this.execute(run.agent, outputRetryMessage(check.errors), run.session_id, { workflowId: run.workflow_id, ...(run.decisions_to ? { decisionsTo: run.decisions_to } : {}), ...(run.test ? { test: true } : {}), ...(extra?.tenant ? { tenant: extra.tenant } : {}), ...(run.customer_id ? { customerId: run.customer_id } : { memoryAccess: retryMemoryAccess }) })
      if (outcome.kind === 'pending') {
        this.changed(await getAgentRunStore().update(run.run_id, (r) => r && { ...r, status: 'awaiting_approval', pending_ids: outcome.pendingIds }))
        return outcome
      }
      reply = outcome.text
    }
  }

  private async finish(runId: string, end: { status: 'done' | 'error'; result?: string; error?: string; output?: unknown; output_errors?: string[] }): Promise<void> {
    const run = await getAgentRunStore().update(runId, (r) => r && { ...r, ...end, pending_ids: undefined, finished_at: new Date().toISOString() })
    this.changed(run)
    // Approvals decided and questions answered while it ran count once it
    // has ended (a waiting run isn't counted yet), so they're looked at
    // again now: a denial or a question runs keep asking can call for an
    // improvement, as feedback on a result does.
    if (run && ((run.decisions ?? []).some((d) => !d.approved || d.edited) || (run.answers ?? []).length)) this.fedBack(run)
  }

  /** A paused run resumed after a decision (the server calls this from
   * its resolve path, for every resumed session): settle it, or record
   * what it's waiting on now. */
  async settleFromResume(sessionId: string, outcome: { text: string; pendingIds?: string[] }): Promise<void> {
    const run = await this.forSession(sessionId)
    if (!run) return
    if (outcome.pendingIds?.length) {
      this.changed(await getAgentRunStore().update(run.run_id, (r) => r && { ...r, status: 'awaiting_approval', pending_ids: outcome.pendingIds }))
      return
    }
    try {
      await this.complete(run, outcome.text)
    } catch (err) {
      await this.finish(run.run_id, { status: 'error', error: err instanceof Error ? err.message : String(err) })
    }
  }

  /** The first thing asked in a conversation since its last run ended, by
   * agent and session: a request often starts with a turn that runs no
   * tool ("make ad images" asks for a link), and the run it becomes
   * should say what was asked. Kept in memory: a restart loses it. */
  private readonly firstAsks = new Map<string, string>()

  /** A turn of a conversation with the agent (source "message"): kept as
   * a run once a turn runs one of the agent's tools, counted toward the
   * workflow its tools point at (`workflowId`).
   *
   * One run per request: the conversation's run stays current, each turn
   * updating it, until it goes quiet for `idleMs`, or a turn runs another
   * workflow's tools; then the next turn that runs a tool starts a new run.
   * A turn that runs no tool updates the current run, if there is one.
   *
   * Each turn says where the run is: waiting on a decision, finished
   * (`finished`: nothing waiting, nothing running in the background, and
   * the reply doesn't end on a question), failed, or else still open
   * (running). `canAskFeedback`: the conversation can show a feedback
   * link; the first time the run finishes, `askFeedback` comes back true
   * (once per run).
   *
   * Not reported through onChange: a conversation has no delivery, chain
   * or callbacks of its own. */
  async recordConversationTurn(input: {
    agent: string
    sessionId: string
    via: NonNullable<AgentRun['via']>
    askedBy?: string
    message: string
    result?: string
    error?: string
    pendingIds?: string[]
    tools: string[]
    workflowId?: string
    finished?: boolean
    idleMs?: number
    canAskFeedback?: boolean
    now?: number
  }): Promise<{ run?: AgentRun; askFeedback: boolean }> {
    const store = getAgentRunStore()
    const nowMs = input.now ?? Date.now()
    const now = new Date(nowMs).toISOString()
    const key = `${input.agent}\u0000${input.sessionId}`
    const found = store.bySession ? await store.bySession(input.sessionId) : (await store.list()).find((r) => r.session_id === input.sessionId)
    let current = found?.source === 'message' && found.agent === input.agent && !found.closed ? found : undefined
    if (current) {
      const quiet = nowMs - Date.parse(current.updated_at ?? current.finished_at ?? current.started_at) > (input.idleMs ?? 3_600_000)
      const switched = Boolean(input.tools.length && input.workflowId && current.workflow_id && input.workflowId !== current.workflow_id)
      if (quiet || switched) {
        await this.closeConversation(current, quiet ? 'quiet' : 'switched', now)
        current = undefined
      }
    }
    if (!current && !input.tools.length) {
      if (input.message && !this.firstAsks.has(key)) this.firstAsks.set(key, input.message.slice(0, 20_000))
      return { askFeedback: false }
    }
    const status: AgentRunStatus = input.error ? 'error' : input.pendingIds?.length ? 'awaiting_approval' : input.finished ? 'done' : 'running'
    let askFeedback = false
    const turn = (r: AgentRun): AgentRun => {
      const { error: _e, pending_ids: _p, finished_at: _f, ...rest } = r
      askFeedback = status === 'done' && !r.feedback_asked && Boolean(input.canAskFeedback)
      return {
        ...rest,
        ...(!r.workflow_id && input.workflowId ? { workflow_id: input.workflowId } : {}),
        status,
        updated_at: now,
        ...(status === 'awaiting_approval' ? { pending_ids: input.pendingIds } : {}),
        ...(status === 'done' || status === 'error' ? { finished_at: now } : {}),
        ...(input.result !== undefined ? { result: input.result.slice(0, 20_000) } : {}),
        ...(input.error ? { error: input.error.slice(0, 2000) } : {}),
        ...(askFeedback || r.feedback_asked ? { feedback_asked: true as const } : {}),
        tools_used: [...new Set([...(r.tools_used ?? []), ...input.tools])],
      }
    }
    if (current) {
      const run = await getAgentRunStore().update(current.run_id, (r) => r && turn(r))
      return { ...(run ? { run } : {}), askFeedback }
    }
    const asked = this.firstAsks.get(key)
    this.firstAsks.delete(key)
    const run = turn({
      run_id: randomUUID(),
      agent: input.agent,
      workflow_id: input.workflowId ?? '',
      source: 'message',
      via: input.via,
      ...(input.askedBy ? { asked_by: input.askedBy.slice(0, 200) } : {}),
      status,
      started_at: now,
      message: (asked ?? input.message).slice(0, 20_000),
      session_id: input.sessionId,
    })
    await store.put(run)
    await this.prune(input.agent)
    return { run, askFeedback }
  }

  /** Ends a conversation's run: it went quiet (an open one is then
   * "ended with no reply"), or the conversation moved on to another workflow. */
  private async closeConversation(run: AgentRun, why: 'quiet' | 'switched', now: string): Promise<void> {
    await getAgentRunStore().update(run.run_id, (r) =>
      r && {
        ...r,
        closed: why,
        ...(r.status === 'running' ? { status: 'done' as const, finished_at: now, ...(why === 'quiet' ? { no_reply: true as const } : {}) } : {}),
      },
    )
  }

  /** Ends the conversations' runs that went quiet while open: each after
   * `idleMsFor(its session)`. A run waiting on a decision waits on. For
   * the server to call now and then. */
  async closeQuietConversations(idleMsFor: (sessionId: string) => number, nowMs = Date.now()): Promise<number> {
    const now = new Date(nowMs).toISOString()
    let closed = 0
    for (const r of await getAgentRunStore().list()) {
      if (r.source !== 'message' || r.closed || r.status !== 'running') continue
      if (nowMs - Date.parse(r.updated_at ?? r.started_at) <= idleMsFor(r.session_id)) continue
      await this.closeConversation(r, 'quiet', now)
      closed++
    }
    return closed
  }

  /** The run a session belongs to, if it's a workflow run's. */
  async forSession(sessionId: string): Promise<AgentRun | undefined> {
    if (!sessionId.startsWith(SESSION_PREFIX) && !sessionId.startsWith(SCHEDULE_SESSION_PREFIX)) return undefined
    const store = getAgentRunStore()
    if (store.bySession) return store.bySession(sessionId)
    return (await store.list()).find((r) => r.session_id === sessionId)
  }

  /** Records an approval decided in a run's session: on the run, and in
   * the workspace's audit events. */
  async recordDecision(sessionId: string, decision: { tool: string; approved: boolean; by?: string; edited?: boolean; before?: unknown; after?: unknown; reason?: string; args?: unknown }): Promise<void> {
    const run = await this.forSession(sessionId)
    if (!run) return
    const reason = decision.reason?.trim().slice(0, 2000)
    const entry: RunDecision = {
      tool: decision.tool,
      approved: decision.approved,
      at: new Date().toISOString(),
      ...(decision.by ? { by: decision.by } : {}),
      ...(decision.edited ? { edited: true, before: clip(decision.before), after: clip(decision.after) } : {}),
      ...(!decision.edited && decision.args !== undefined ? { args: clip(decision.args) } : {}),
      ...(reason ? { reason } : {}),
    }
    await getAgentRunStore().update(run.run_id, (r) => r && { ...r, decisions: [...(r.decisions ?? []), entry].slice(-50) })
    const { at, by, ...data } = entry
    recordEvent({ at, agent: run.agent, workflow_id: run.workflow_id, run_id: run.run_id, kind: 'decision', ...(by ? { by } : {}), data: run.customer_id ? { ...data, customer_id: run.customer_id } : data })
    this.fedBack(run)
  }

  private fedBack(run: AgentRun): void {
    if (!this.onFeedback || !run.workflow_id) return
    Promise.resolve().then(() => this.onFeedback!(run)).catch((err) => console.error('[loopengine] after feedback:', err))
  }

  /** Records feedback given on a run's result in the audit events (the
   * run itself carries the latest). */
  recordFeedback(run: AgentRun, feedback: RunFeedback, by?: string): void {
    const { at, by: _by, ...data } = feedback
    by = by ?? feedback.by
    recordEvent({ at, agent: run.agent, workflow_id: run.workflow_id, run_id: run.run_id, kind: 'feedback', ...(by ? { by } : {}), data })
    this.fedBack(run)
  }

  /** Records a question answered in a run's session. */
  async recordAnswer(sessionId: string, answer: { question: string; answer: string; by?: string }): Promise<void> {
    const run = await this.forSession(sessionId)
    if (!run) return
    const entry = { question: answer.question.slice(0, 4000), answer: answer.answer.slice(0, 4000), at: new Date().toISOString(), ...(answer.by ? { by: answer.by } : {}) }
    await getAgentRunStore().update(run.run_id, (r) => r && { ...r, answers: [...(r.answers ?? []), entry].slice(-50) })
    recordEvent({ at: entry.at, agent: run.agent, workflow_id: run.workflow_id, run_id: run.run_id, kind: 'answer', ...(answer.by ? { by: answer.by } : {}), data: { question: entry.question, answer: entry.answer } })
    this.fedBack(run)
  }

  /** On startup: a run a restart cut off can't continue, so it's an
   * error. One waiting on a decision is kept: its checkpoint survives. */
  async recover(): Promise<void> {
    for (const run of await getAgentRunStore().list()) {
      if (run.status === 'running') await this.finish(run.run_id, { status: 'error', error: 'The server restarted while this run was in progress.' })
    }
  }

  private async prune(agent: string): Promise<void> {
    const store = getAgentRunStore()
    if (store.prune) return store.prune()
    const finished = (await listAgentRuns(agent)).filter((r) => !isAgentRunUnderWay(r))
    for (const old of finished.slice(this.maxFinishedPerAgent)) await getAgentRunStore().remove(old.run_id)
  }
}

// A tool input kept on a decision: as given when small, else its JSON cut
// to 8,000 characters.
function clip(value: unknown): unknown {
  if (value === undefined) return undefined
  const text = JSON.stringify(value)
  return text.length <= 8000 ? value : text.slice(0, 8000)
}
