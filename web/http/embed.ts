// Embeddable LoopEngine HTTP handler, Express/Connect middleware, and Web
// Fetch API adapter (Next.js App Router, Hono, Remix, Node http.createServer).
// Lets any third-party app mount LoopEngine's agents, live & durable approvals
// (with rich ToolPreview), SSE streaming, ActAuth policies, and composable
// Packs under a prefix like `/api/loopengine` in a few lines of code — speaking
// the exact same wire protocol as `createLoopEngineClient`.
import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import type { Approver, DurableApprover } from 'actauth'
import type { AgentConfig, ToolPreview } from '#core/agent-config.js'
import { agentDirFor, createAgentEnv } from '#core/agent-env.js'
import type { AgentModule } from '#core/discover-agents.js'
import type { CheckpointStore, CreateCheckpointInput, OutstandingItem, TurnCheckpoint } from '#core/durable-approvals.js'
import type { LoopEvent } from '#core/loop-events.js'
import { loadRules, resumeAgent, runAgent, type Message, type ModelCall, type ModelContentBlock, type RunAgentResult } from '#core/run-agent.js'
import { KeyedMutex, type SessionResult, type SessionStore } from '#core/session-store.js'
import { listAgentPending } from '../notifier-admin.js'
import type { PackDefinition } from '#packs/index.js'
import { createTrackedApprover, decideApproval, findApproval, listApprovals, type TrackedPendingApproval } from '../web-approver.js'
import { createActauthRoutes } from './actauth-routes.js'
import { loopengineOpenApiSpec } from './openapi.js'
import { createPacksRoutes } from './packs-routes.js'
import { errorMessage, sendError, sendJson } from './respond.js'

const MAX_BODY_BYTES = 2 * 1024 * 1024

/** Zero-dependency in-memory SessionStore for embedded apps, sandboxes, and tests. */
export class MemorySessionStore implements SessionStore {
  private readonly sessions = new Map<string, Message[]>()
  private readonly mutex = new KeyedMutex()

  async withSession<T>(sessionId: string, fn: (history: Message[]) => Promise<SessionResult<T>>): Promise<T> {
    return this.mutex.run(sessionId, async () => {
      const existing = this.sessions.get(sessionId) ?? []
      const { newMessages, result } = await fn([...existing])
      if (newMessages.length) {
        this.sessions.set(sessionId, [...existing, ...newMessages])
      }
      return result
    })
  }

  async getHistory(sessionId: string): Promise<Message[]> {
    return [...(this.sessions.get(sessionId) ?? [])]
  }

  async close(): Promise<void> {}
}

/** Zero-dependency in-memory CheckpointStore for embedded apps, sandboxes, and tests. */
export class MemoryCheckpointStore implements CheckpointStore {
  private readonly checkpoints = new Map<string, TurnCheckpoint>()
  private readonly pendingIndex = new Map<string, string>()
  private readonly mutex = new KeyedMutex()

  async create(input: CreateCheckpointInput): Promise<TurnCheckpoint> {
    const id = randomUUID()
    const cp: TurnCheckpoint = {
      id,
      sessionId: input.sessionId,
      agent: input.agent,
      tenant: input.tenant,
      resultsSoFar: [...input.resultsSoFar],
      outstanding: { ...input.outstanding },
      closed: Object.keys(input.outstanding).length === 0,
      createdAt: new Date().toISOString(),
    }
    this.checkpoints.set(id, cp)
    for (const pendingId of Object.keys(cp.outstanding)) {
      this.pendingIndex.set(pendingId, id)
    }
    return cp
  }

  async withCheckpoint<T>(
    pendingId: string,
    fn: (checkpoint: TurnCheckpoint | undefined) => Promise<{ checkpoint: TurnCheckpoint | undefined; result: T }>,
  ): Promise<T> {
    const id = this.pendingIndex.get(pendingId)
    if (!id) {
      const { result } = await fn(undefined)
      return result
    }
    return this.mutex.run(id, async () => {
      const current = this.checkpoints.get(id)
      const { checkpoint: next, result } = await fn(current && !current.closed ? current : undefined)
      if (!next || next.closed) {
        this.checkpoints.delete(id)
        if (current) {
          for (const pid of Object.keys(current.outstanding)) this.pendingIndex.delete(pid)
        }
        if (next) {
          for (const pid of Object.keys(next.outstanding)) this.pendingIndex.delete(pid)
        }
      } else {
        this.checkpoints.set(id, next)
        for (const pid of Object.keys(next.outstanding)) this.pendingIndex.set(pid, id)
      }
      return result
    })
  }

  async listOpen(): Promise<TurnCheckpoint[]> {
    return [...this.checkpoints.values()]
      .filter((cp) => !cp.closed && Object.keys(cp.outstanding).length > 0)
      .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))
  }

  async get(pendingId: string): Promise<TurnCheckpoint | undefined> {
    const id = this.pendingIndex.get(pendingId)
    if (!id) return undefined
    const cp = this.checkpoints.get(id)
    return cp && !cp.closed ? cp : undefined
  }

  async close(): Promise<void> {}
}

export interface EmbeddedAgentEntry {
  config: AgentConfig
  modelCall: ModelCall
}

export interface LoopEngineEmbedOptions {
  /** Agents exposed by this handler, keyed by agent name (or an array using `config.name`). */
  agents: Record<string, EmbeddedAgentEntry> | EmbeddedAgentEntry[]
  /** Optional URL prefix stripped before matching routes (e.g. `"/api/loopengine"`). */
  basePath?: string
  /** Optional SessionStore (defaults to `MemorySessionStore`). */
  sessionStore?: SessionStore
  /** Optional CheckpointStore (defaults to `MemoryCheckpointStore`). */
  checkpointStore?: CheckpointStore
  /** Custom Approver for all turns; when omitted, `durableApprovals: true` uses
   * an embedded durable approver and `durableApprovals: false` (default) uses
   * live tracked approvals (`createTrackedApprover`). */
  approver?: Approver
  /** When true (and no custom `approver` is set), turns pause durably into
   * `checkpointStore` and return HTTP 202 with `pending` items resolved via
   * `POST /pending-approvals/:pendingId/resolve`. */
  durableApprovals?: boolean
  /** Optional notification callback invoked whenever a built-in durable approval pauses. */
  onDurableApproval?: (item: {
    pendingId: string
    agent: string
    tenant: string
    tool: string
    args: Record<string, unknown>
    reason: string
    preview?: ToolPreview
  }) => void
  /** Optional Pack catalog exposed on `/packs` and `/agents/:name/packs`. */
  packs?: PackDefinition[]
  /** Optional request authorizer — return `false` to reject with HTTP 401. */
  authorize?: (req: IncomingMessage) => boolean | Promise<boolean>
  /** Controls whether Pack/secret mutations are permitted over HTTP (default `false`). */
  secretsProtected?: boolean
}

function normalizeBasePath(basePath?: string): string {
  if (!basePath || basePath === '/') return ''
  const trimmed = basePath.replace(/\/+$/, '')
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`
}

async function readJsonBodyDefault(req: IncomingMessage): Promise<Record<string, unknown>> {
  const preParsed = (req as unknown as { body?: unknown }).body
  if (preParsed && typeof preParsed === 'object' && !Array.isArray(preParsed)) {
    return preParsed as Record<string, unknown>
  }
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
    total += buf.length
    if (total > MAX_BODY_BYTES) throw new Error('request body too large')
    chunks.push(buf)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (!raw) return {}
  const parsed = JSON.parse(raw)
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
}

function isDurableApprover(approver: Approver | undefined): approver is DurableApprover {
  return Boolean(approver && 'requestDurableApproval' in approver && typeof approver.requestDurableApproval === 'function')
}

interface LiveSessionTurn {
  events: LoopEvent[]
  done: Promise<RunAgentResult>
  awaitNextSignal: () => Promise<LiveTurnOutcome>
  pushPending: (approval: TrackedPendingApproval) => void
}

type LiveTurnOutcome =
  | { kind: 'done'; result: RunAgentResult }
  | { kind: 'pending'; approval: TrackedPendingApproval }

function createLiveTurn(
  sessionId: string,
  run: (approver: Approver, onEvent: (ev: LoopEvent) => void) => Promise<RunAgentResult>,
): LiveSessionTurn {
  const events: LoopEvent[] = []
  const queue: TrackedPendingApproval[] = []
  let waiter: ((outcome: LiveTurnOutcome) => void) | undefined
  let settledResult: RunAgentResult | undefined
  let settledErr: unknown

  const pushPending = (approval: TrackedPendingApproval) => {
    events.push({ type: 'approval:pending', ...approval })
    if (waiter) {
      const resolve = waiter
      waiter = undefined
      resolve({ kind: 'pending', approval })
    } else {
      queue.push(approval)
    }
  }

  const approver = createTrackedApprover(sessionId, pushPending)
  const done = run(approver, (ev) => events.push(ev))
  done.then(
    (result) => {
      settledResult = result
      if (waiter) {
        const resolve = waiter
        waiter = undefined
        resolve({ kind: 'done', result })
      }
    },
    (err) => {
      settledErr = err
      if (waiter) {
        const resolve = waiter
        waiter = undefined
        resolve({ kind: 'done', result: { text: errorMessage(err), history: [], newMessages: [] } })
      }
    },
  )

  const awaitNextSignal = (): Promise<LiveTurnOutcome> => {
    if (queue.length > 0) return Promise.resolve({ kind: 'pending', approval: queue.shift()! })
    if (settledResult) return Promise.resolve({ kind: 'done', result: settledResult })
    if (settledErr) return Promise.reject(settledErr)
    return new Promise<LiveTurnOutcome>((resolve) => {
      waiter = resolve
    })
  }

  return { events, done, awaitNextSignal, pushPending }
}

/** Creates an embeddable LoopEngine HTTP handler + Express middleware + Web Fetch handler. */
export function createLoopEngineHandler(options: LoopEngineEmbedOptions) {
  const basePath = normalizeBasePath(options.basePath)
  const sessionStore = options.sessionStore ?? new MemorySessionStore()
  const checkpointStore = options.checkpointStore ?? new MemoryCheckpointStore()

  const agentMap = new Map<string, EmbeddedAgentEntry>()
  if (Array.isArray(options.agents)) {
    for (const entry of options.agents) agentMap.set(entry.config.name, entry)
  } else {
    for (const [name, entry] of Object.entries(options.agents)) {
      agentMap.set(name, entry)
    }
  }

  const getEntry = (name: string): AgentModule | undefined => {
    const entry = agentMap.get(name)
    return entry ? ({ config: entry.config, modelCall: entry.modelCall } as unknown as AgentModule) : undefined
  }

  const packMap = options.packs ? new Map(options.packs.map((p) => [p.id, p])) : undefined
  const packsRoutes = createPacksRoutes({
    getEntry,
    secretsProtected: Boolean(options.secretsProtected),
    readJsonBody: readJsonBodyDefault,
    ...(packMap ? { getPack: (id) => packMap.get(id), listPacks: () => [...packMap.values()] } : {}),
  })
  const actauthRoutes = createActauthRoutes({
    getEntry,
    connectedAppTitles: () => new Map(),
    readJsonBody: readJsonBodyDefault,
  })

  const builtInDurableApprover: DurableApprover = {
    requestDurableApproval(tool: string, args: Record<string, unknown>, scope, reason: string, pendingId = randomUUID(), preview?: ToolPreview) {
      options.onDurableApproval?.({
        pendingId,
        agent: scope.agent,
        tenant: scope.tenant,
        tool,
        args,
        reason,
        ...(preview ? { preview } : {}),
      })
      return { pendingId }
    },
  } as DurableApprover

  const liveTurns = new Map<string, LiveSessionTurn>()

  function resolveEffectivePath(req: IncomingMessage): string | undefined {
    const parsed = new URL(req.url ?? '/', 'http://localhost')
    const full = parsed.pathname
    if (!basePath) return full
    const expressBase = (req as unknown as { baseUrl?: string }).baseUrl
    if (expressBase && normalizeBasePath(expressBase) === basePath) return full
    if (full === basePath) return '/'
    if (full.startsWith(`${basePath}/`)) return full.slice(basePath.length)
    return undefined
  }

  function resolveTenant(config: AgentConfig, req: IncomingMessage, body: Record<string, unknown>): string {
    if (config.tenantFor) {
      const resolved = config.tenantFor(req.headers, body)
      if (resolved) return resolved
    }
    const hdr = req.headers['x-tenant-id']
    return typeof hdr === 'string' && hdr.trim() ? hdr.trim() : 'default'
  }

  async function persistPendingCheckpoint(
    agent: string,
    sessionId: string,
    tenant: string,
    result: RunAgentResult,
  ): Promise<TurnCheckpoint | undefined> {
    if (!result.pending) return undefined
    const outstanding: Record<string, OutstandingItem> = {}
    for (const item of result.pending.outstanding) {
      outstanding[item.pendingId] = {
        kind: item.kind,
        toolUseId: item.toolUseId,
        tool: item.tool,
        args: item.args,
        reason: item.reason,
        ...(item.preview ? { preview: item.preview } : {}),
      }
    }
    return checkpointStore.create({
      sessionId,
      agent,
      tenant,
      resultsSoFar: result.pending.resultsSoFar,
      outstanding,
    })
  }

  function livePendingBody(agent: string, sessionId: string, approval: TrackedPendingApproval, events: LoopEvent[]) {
    return {
      pending: true as const,
      type: 'approval' as const,
      id: approval.id,
      sessionId,
      tool: approval.tool,
      args: approval.args,
      scope: approval.scope,
      reason: approval.reason,
      ...(approval.preview ? { preview: approval.preview } : {}),
      events,
      statusUrl: `${basePath}/agents/${encodeURIComponent(agent)}/sessions/${encodeURIComponent(sessionId)}`,
      approveUrl: `${basePath}/approvals/${encodeURIComponent(approval.id)}/approve`,
      denyUrl: `${basePath}/approvals/${encodeURIComponent(approval.id)}/deny`,
    }
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const pathname = resolveEffectivePath(req)
    if (pathname === undefined) return false

    if (options.authorize) {
      const ok = await options.authorize(req)
      if (!ok) {
        sendError(res, 401, 'Unauthorized')
        return true
      }
    }

    try {
      // GET /openapi.json
      if (req.method === 'GET' && pathname === '/openapi.json') {
        sendJson(res, 200, loopengineOpenApiSpec(basePath ? { serverUrl: basePath } : {}))
        return true
      }

      // GET /agents
      if (req.method === 'GET' && pathname === '/agents') {
        const agents = [...agentMap.entries()].map(([name, entry]) => ({
          name,
          ...(entry.config.displayName ? { displayName: entry.config.displayName } : {}),
          tools: (entry.config.tools ?? []).map((t) => t.name),
        }))
        sendJson(res, 200, { agents })
        return true
      }

      // GET /agents/:name/config
      const cfgMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/config$/)
      if (cfgMatch) {
        const name = decodeURIComponent(cfgMatch[1])
        const entry = agentMap.get(name)
        if (!entry) {
          sendError(res, 404, `Unknown agent '${name}'`)
          return true
        }
        const rules = loadRules(entry.config)
        sendJson(res, 200, {
          name,
          ...(entry.config.displayName ? { displayName: entry.config.displayName } : {}),
          tools: (entry.config.tools ?? []).map((t) => ({ name: t.name, description: t.description, hasPreview: Boolean(t.preview) })),
          defaultDecision: rules.defaultDecision,
          rules: rules.rules,
        })
        return true
      }

      // GET /agents/:name/sessions/:sessionId
      const sessMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/sessions\/([^/]+)$/)
      if (sessMatch) {
        const name = decodeURIComponent(sessMatch[1])
        const sessionId = decodeURIComponent(sessMatch[2])
        if (!agentMap.has(name)) {
          sendError(res, 404, `Unknown agent '${name}'`)
          return true
        }
        const history = await sessionStore.getHistory(sessionId)
        sendJson(res, 200, { sessionId, history })
        return true
      }

      // GET /agents/:name/approvals or /agents/:name/sessions/:sessionId/approvals
      const sessAppMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/sessions\/([^/]+)\/approvals$/)
      if (sessAppMatch) {
        const name = decodeURIComponent(sessAppMatch[1])
        const sessionId = decodeURIComponent(sessAppMatch[2])
        sendJson(res, 200, { approvals: listApprovals({ agent: name, sessionId }) })
        return true
      }
      const agentAppMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/approvals$/)
      if (agentAppMatch) {
        const name = decodeURIComponent(agentAppMatch[1])
        sendJson(res, 200, { approvals: listApprovals({ agent: name }) })
        return true
      }

      // POST /approvals/:id/approve|deny (live approvals)
      const liveDecideMatch = req.method === 'POST' && pathname.match(/^\/approvals\/([^/]+)\/(approve|deny)$/)
      if (liveDecideMatch) {
        const id = decodeURIComponent(liveDecideMatch[1])
        const approved = liveDecideMatch[2] === 'approve'
        const found = findApproval(id)
        if (!found) {
          sendError(res, 404, `No live pending approval '${id}'`)
          return true
        }
        decideApproval(id, approved)
        const turn = liveTurns.get(found.sessionId)
        if (!turn) {
          sendJson(res, 200, { id, decision: approved ? 'approved' : 'denied' })
          return true
        }
        const next = await turn.awaitNextSignal()
        if (next.kind === 'pending') {
          sendJson(res, 202, livePendingBody(found.approval.scope.agent, found.sessionId, next.approval, turn.events))
          return true
        }
        liveTurns.delete(found.sessionId)
        sendJson(res, 200, {
          text: next.result.text,
          sessionId: found.sessionId,
          events: turn.events,
          ...(next.result.stopReason ? { stopReason: next.result.stopReason } : {}),
        })
        return true
      }

      // GET /agents/:name/pending (durable pending approvals)
      const pendingMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/pending$/)
      if (pendingMatch) {
        const name = decodeURIComponent(pendingMatch[1])
        if (!agentMap.has(name)) {
          sendError(res, 404, `Unknown agent '${name}'`)
          return true
        }
        const pending = await listAgentPending(checkpointStore, name)
        sendJson(res, 200, { pending })
        return true
      }

      // POST /pending-approvals/:pendingId/resolve (durable approvals)
      const durableResolveMatch = req.method === 'POST' && pathname.match(/^\/pending-approvals\/([^/]+)\/resolve$/)
      if (durableResolveMatch) {
        const pendingId = decodeURIComponent(durableResolveMatch[1])
        const body = await readJsonBodyDefault(req)
        const decision = body.decision === 'approve' || body.decision === 'deny' ? body.decision : undefined
        if (!decision) {
          sendError(res, 400, "decision must be 'approve' or 'deny'")
          return true
        }
        const editedArgs = body.editedArgs && typeof body.editedArgs === 'object' && !Array.isArray(body.editedArgs)
          ? (body.editedArgs as Record<string, unknown>)
          : undefined
        const denyReason = decision === 'deny' && typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 2000) : undefined
        const by = typeof body.by === 'string' && body.by.trim() ? body.by.trim().slice(0, 120) : undefined

        type EmbedResolveOutcome = { kind: 'unknown' } | { kind: 'resolved'; checkpoint: TurnCheckpoint }
        let resolvedItem: OutstandingItem | undefined
        const outcome = await checkpointStore.withCheckpoint<EmbedResolveOutcome>(pendingId, async (cp) => {
          if (!cp) return { checkpoint: undefined, result: { kind: 'unknown' } }
          const item = cp.outstanding[pendingId]
          if (!item) return { checkpoint: cp, result: { kind: 'unknown' } }
          resolvedItem = item
          const entry = agentMap.get(cp.agent)
          let resultBlock: ModelContentBlock

          if (decision === 'deny') {
            resultBlock = {
              type: 'tool_result',
              tool_use_id: item.toolUseId,
              content: `denied: ${item.reason}${denyReason ? `. Reason: ${denyReason}` : ''}`,
              is_error: true,
            }
          } else if (!entry) {
            resultBlock = { type: 'tool_result', tool_use_id: item.toolUseId, content: `error: agent '${cp.agent}' not registered`, is_error: true }
          } else {
            const tool = (entry.config.tools ?? []).find((t) => t.name === item.tool)
            if (!tool) {
              resultBlock = { type: 'tool_result', tool_use_id: item.toolUseId, content: `error: tool '${item.tool}' not found`, is_error: true }
            } else {
              try {
                const startedAt = Date.now()
                const effectiveArgs = editedArgs ?? item.args
                let output = await tool.execute(effectiveArgs, {
                  agentName: entry.config.name,
                  tenant: cp.tenant,
                  sessionId: cp.sessionId,
                  env: createAgentEnv(entry.config.name, agentDirFor(entry.config)),
                })
                if (entry.config.hooks?.afterToolCall) {
                  try {
                    const after = await entry.config.hooks.afterToolCall({
                      agent: entry.config.name,
                      tenant: cp.tenant,
                      sessionId: cp.sessionId,
                      tool: item.tool,
                      args: effectiveArgs,
                      toolUseId: item.toolUseId,
                      result: output,
                      isError: false,
                      durationMs: Date.now() - startedAt,
                    })
                    if (after && 'result' in after && after.result !== undefined) output = after.result
                  } catch (hookErr) {
                    console.error(`[loopengine] hooks.afterToolCall failed for '${item.tool}':`, hookErr)
                  }
                }
                resultBlock = { type: 'tool_result', tool_use_id: item.toolUseId, content: JSON.stringify(output), is_error: false }
              } catch (err) {
                resultBlock = { type: 'tool_result', tool_use_id: item.toolUseId, content: `ERROR: ${errorMessage(err)}`, is_error: true }
              }
            }
          }

          const { [pendingId]: _removed, ...rest } = cp.outstanding
          const resultsSoFar = [...cp.resultsSoFar, resultBlock]
          let outstanding = rest
          if (decision === 'deny') {
            for (const sibling of Object.values(rest)) {
              resultsSoFar.push({
                type: 'tool_result',
                tool_use_id: sibling.toolUseId,
                content: `skipped: a sibling tool call (${item.tool}) was denied`,
                is_error: true,
              })
            }
            outstanding = {}
          }
          const updated: TurnCheckpoint = { ...cp, resultsSoFar, outstanding, closed: Object.keys(outstanding).length === 0 }
          return { checkpoint: updated, result: { kind: 'resolved' as const, checkpoint: updated } }
        })

        if (outcome.kind === 'unknown') {
          sendError(res, 404, `No pending approval '${pendingId}'`)
          return true
        }

        const cp = outcome.checkpoint
        const entry = agentMap.get(cp.agent)
        if (entry?.config.hooks?.onApprovalResolved && resolvedItem) {
          Promise.resolve()
            .then(() =>
              entry.config.hooks!.onApprovalResolved!({
                agent: cp.agent,
                tenant: cp.tenant,
                sessionId: cp.sessionId,
                tool: resolvedItem!.tool,
                args: resolvedItem!.args,
                ...(editedArgs ? { editedArgs } : {}),
                decision,
                ...(denyReason ? { reason: denyReason } : {}),
                pendingId,
                ...(by ? { by } : {}),
              }),
            )
            .catch((err) => console.error(`[loopengine] hooks.onApprovalResolved failed:`, err))
        }

        if (!cp.closed || !entry) {
          sendJson(res, 200, { resolved: true, closed: cp.closed, sessionId: cp.sessionId })
          return true
        }

        const effectiveApprover = options.approver ?? (options.durableApprovals ? builtInDurableApprover : undefined)
        const resumed = await sessionStore.withSession(cp.sessionId, async (history) => {
          const result = await resumeAgent(entry.config, entry.modelCall, history, cp.resultsSoFar, {
            sessionId: cp.sessionId,
            tenant: cp.tenant,
            channel: 'http',
            ...(effectiveApprover ? { approver: effectiveApprover } : {}),
          })
          return { newMessages: result.newMessages, result }
        })

        const nextCp = await persistPendingCheckpoint(cp.agent, cp.sessionId, cp.tenant, resumed)
        sendJson(res, nextCp ? 202 : 200, {
          resolved: true,
          closed: true,
          sessionId: cp.sessionId,
          text: resumed.text,
          ...(resumed.stopReason ? { stopReason: resumed.stopReason } : {}),
          ...(nextCp ? { pending: true, checkpointId: nextCp.id, items: Object.entries(nextCp.outstanding).map(([id, o]) => ({ pendingId: id, ...o })) } : {}),
        })
        return true
      }

      // POST /agents/:name/messages/stream (SSE)
      const streamMatch = req.method === 'POST' && pathname.match(/^\/agents\/([^/]+)\/messages\/stream$/)
      if (streamMatch) {
        const name = decodeURIComponent(streamMatch[1])
        const entry = agentMap.get(name)
        if (!entry) {
          sendError(res, 404, `Unknown agent '${name}'`)
          return true
        }
        const body = await readJsonBodyDefault(req)
        const message = typeof body.message === 'string' ? body.message : ''
        if (!message) {
          sendError(res, 400, 'message is required')
          return true
        }
        const sessionId = typeof body.sessionId === 'string' && body.sessionId.trim() ? body.sessionId.trim() : randomUUID()
        const tenant = resolveTenant(entry.config, req, body)

        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive',
        })
        const emit = (ev: LoopEvent) => {
          res.write(`event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`)
        }
        emit({ type: 'session', sessionId } as LoopEvent)

        const approver =
          options.approver ??
          (options.durableApprovals
            ? builtInDurableApprover
            : createTrackedApprover(sessionId, (approval) => emit({ type: 'approval:pending', ...approval })))

        try {
          const result = await sessionStore.withSession(sessionId, async (history) => {
            const r = await runAgent(entry.config, entry.modelCall, message, history, {
              sessionId,
              tenant,
              channel: 'http_stream',
              approver,
              onEvent: emit,
            })
            return { newMessages: r.newMessages, result: r }
          })
          if (result.pending) {
            await persistPendingCheckpoint(name, sessionId, tenant, result)
          }
          emit({ type: 'done', text: result.text, ...(result.stopReason ? { stopReason: result.stopReason } : {}) } as LoopEvent)
        } catch (err) {
          emit({ type: 'error', error: errorMessage(err) })
        }
        res.end()
        return true
      }

      // POST /agents/:name/messages
      const msgMatch = req.method === 'POST' && pathname.match(/^\/agents\/([^/]+)\/messages$/)
      if (msgMatch) {
        const name = decodeURIComponent(msgMatch[1])
        const entry = agentMap.get(name)
        if (!entry) {
          sendError(res, 404, `Unknown agent '${name}'`)
          return true
        }
        const body = await readJsonBodyDefault(req)
        const message = typeof body.message === 'string' ? body.message : ''
        if (!message) {
          sendError(res, 400, 'message is required')
          return true
        }
        const sessionId = typeof body.sessionId === 'string' && body.sessionId.trim() ? body.sessionId.trim() : randomUUID()
        const tenant = resolveTenant(entry.config, req, body)

        // Durable mode (either custom DurableApprover or durableApprovals: true)
        const useDurable = options.durableApprovals || isDurableApprover(options.approver)
        if (useDurable) {
          const approver = options.approver ?? builtInDurableApprover
          const events: LoopEvent[] = []
          const result = await sessionStore.withSession(sessionId, async (history) => {
            const r = await runAgent(entry.config, entry.modelCall, message, history, {
              sessionId,
              tenant,
              channel: 'http',
              approver,
              onEvent: (ev) => events.push(ev),
            })
            return { newMessages: r.newMessages, result: r }
          })
          if (result.pending) {
            const cp = await persistPendingCheckpoint(name, sessionId, tenant, result)
            const first = result.pending.outstanding[0]
            sendJson(res, 202, {
              pending: true,
              mode: 'durable',
              type: first?.kind ?? 'approval',
              id: first?.pendingId,
              checkpointId: cp?.id,
              sessionId,
              events,
              ...(first
                ? {
                    tool: first.tool,
                    args: first.args,
                    reason: first.reason,
                    ...(first.preview ? { preview: first.preview } : {}),
                  }
                : {}),
              items: result.pending.outstanding.map((o) => ({
                pendingId: o.pendingId,
                kind: o.kind,
                tool: o.tool,
                args: o.args,
                reason: o.reason,
                ...(o.preview ? { preview: o.preview } : {}),
                resolvePath: `${basePath}/pending-approvals/${encodeURIComponent(o.pendingId)}/resolve`,
              })),
            })
            return true
          }
          sendJson(res, 200, {
            text: result.text,
            sessionId,
            events,
            ...(result.stopReason ? { stopReason: result.stopReason } : {}),
          })
          return true
        }

        // Live tracked approval mode
        const turn = createLiveTurn(sessionId, (trackedApprover, onEvent) =>
          sessionStore.withSession(sessionId, async (history) => {
            const r = await runAgent(entry.config, entry.modelCall, message, history, {
              sessionId,
              tenant,
              channel: 'http',
              approver: options.approver ?? trackedApprover,
              onEvent,
            })
            return { newMessages: r.newMessages, result: r }
          }),
        )
        liveTurns.set(sessionId, turn)
        const outcome = await turn.awaitNextSignal()
        if (outcome.kind === 'pending') {
          sendJson(res, 202, livePendingBody(name, sessionId, outcome.approval, turn.events))
          return true
        }
        liveTurns.delete(sessionId)
        sendJson(res, 200, {
          text: outcome.result.text,
          sessionId,
          events: turn.events,
          ...(outcome.result.stopReason ? { stopReason: outcome.result.stopReason } : {}),
        })
        return true
      }

      // Pack & Policy admin routes
      if (await packsRoutes.handlePacksRoute(req, res, pathname)) return true
      if (await actauthRoutes.handleActauthRoute(req, res, pathname)) return true

      return false
    } catch (err) {
      if (!res.headersSent) {
        sendError(res, 500, errorMessage(err))
      } else {
        res.end()
      }
      return true
    }
  }

  /** Express / Connect compatible middleware (`app.use('/api/loopengine', engine.middleware)`). */
  function middleware(req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void): void {
    handle(req, res)
      .then((handled) => {
        if (!handled) next()
      })
      .catch(next)
  }

  /** Web Fetch API handler for Next.js App Router, Hono, Remix, SvelteKit, Bun, and Deno. */
  async function fetchHandler(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const rawBody =
      request.method !== 'GET' && request.method !== 'HEAD' ? Buffer.from(await request.arrayBuffer()) : Buffer.alloc(0)

    const fakeReq = Readable.from(rawBody.length > 0 ? [rawBody] : []) as unknown as IncomingMessage
    fakeReq.method = request.method
    fakeReq.url = url.pathname + url.search
    const reqHeaders: Record<string, string> = {}
    request.headers.forEach((v, k) => {
      reqHeaders[k.toLowerCase()] = v
    })
    fakeReq.headers = reqHeaders

    let statusCode = 200
    const resHeaders = new Headers()
    const chunks: Buffer[] = []
    let headersSent = false
    let ended = false

    const fakeRes = {
      get headersSent() {
        return headersSent
      },
      get writableEnded() {
        return ended
      },
      writeHead(status: number, headers?: Record<string, string | string[]>) {
        statusCode = status
        headersSent = true
        if (headers) {
          for (const [k, v] of Object.entries(headers)) {
            if (Array.isArray(v)) {
              for (const item of v) resHeaders.append(k, item)
            } else {
              resHeaders.set(k, v)
            }
          }
        }
        return fakeRes
      },
      setHeader(name: string, value: string) {
        resHeaders.set(name, value)
      },
      write(chunk: string | Buffer) {
        headersSent = true
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'))
        return true
      },
      end(chunk?: string | Buffer) {
        if (chunk !== undefined) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'))
        }
        headersSent = true
        ended = true
        return fakeRes
      },
    } as unknown as ServerResponse

    const handled = await handle(fakeReq, fakeRes)
    if (!handled) {
      return new Response(JSON.stringify({ error: 'not found' }), {
        status: 404,
        headers: { 'content-type': 'application/json' },
      })
    }
    return new Response(Buffer.concat(chunks), { status: statusCode, headers: resHeaders })
  }

  return {
    handle,
    middleware,
    fetchHandler,
    listAgents: () => [...agentMap.keys()],
    getSessionStore: () => sessionStore,
    getCheckpointStore: () => checkpointStore,
  }
}

export type LoopEngineHandler = ReturnType<typeof createLoopEngineHandler>
