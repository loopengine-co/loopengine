// Read-only run-history system tool (`system_agent_runs`):
// lets an agent inspect its own past runs (in Chat or during scheduled/Run-now
// runs) as well as recent runs across all agents in the same Space.
//
// Security & cost boundaries:
// - `safe: true` (read-only), `untrusted: true` (past outputs may hold external
//   scraped/third-party content, so outputs are marked untrusted and screened).
// - Own runs are always readable unless `AgentConfig.runHistory === false`.
// - Other agents' runs are readable ONLY within the same Space and ONLY when
//   Space Context is enabled (`AgentConfig.context !== false`).
// - With `activeOnly: true`, the tool schema is omitted unless readable runs
//   actually exist (or the prompt/conversation explicitly names it), keeping
//   unused workspaces at zero token overhead.
import type { ToolDefinition } from '../agent-config.js'
import { getAgentRunStore, listAgentRuns, searchAgentRuns, type AgentRun } from '../agent-runs.js'
import { getAgentSpace } from '../spaces.js'
import { formatWallTime, instantOf, parseTimestamp, workspaceTimeZone } from '../utils/time-zone.js'

const RESULT_CHUNK_CHARS = 12_000
const DEFAULT_LIMIT = 20
const MAX_LIMIT = 100
const SEARCH_FETCH_LIMIT = 200
const RUN_ID_RE = /^[A-Za-z0-9_-]+$/
const PLAIN_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const HISTORY_HINT_RE = /\b(system_agent_runs|run history|past runs?|previous runs?|last run|latest run|earlier runs?|history run|agent runs?)\b/i

export interface AgentRunsToolOptions {
  /** Current turn's session id so an in-flight run isn't mistaken for a finished past run. */
  sessionId?: string
  /** Whether reading other agents in the same Space is allowed (false when `context: false`). */
  allowOtherAgents?: boolean
  /** Only include the tool when readable runs exist or the prompt/conversation mentions it. */
  activeOnly?: boolean
  /** Prompt / user message / conversation text used for activation hints. */
  namedText?: string
  /** Tool names already used in the conversation or listed in onlyTools. */
  usedTools?: Set<string>
  /** True when running through a live server channel (Chat, Slack, Telegram, scheduled HTTP run). */
  serverChannel?: boolean
  /** Customer ID of the active turn; when set, restricts run history strictly
   * to this customer's own runs on this agent (never other customers or Space-wide). */
  customerId?: string
  /** True on anonymous external chats/runs without customer_id: omits the tool
   * completely so anonymous callers cannot read operator or customer run outputs. */
  anonymous?: boolean
}

function normSlug(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

function trimText(value: string | undefined, max: number): string | undefined {
  if (!value) return undefined
  const clean = value.trim()
  if (!clean) return undefined
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

function localTimeOf(iso: string | undefined, timeZone: string): string | undefined {
  if (!iso) return undefined
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? formatWallTime(ms, timeZone) : undefined
}

function parseDateBound(raw: unknown, bound: 'since' | 'until', timeZone: string): { iso?: string; error?: string } {
  if (raw === undefined || raw === null || raw === '') return {}
  if (typeof raw !== 'string') return { error: `${bound} must be a YYYY-MM-DD date or ISO 8601 timestamp.` }
  const s = raw.trim()
  if (!s) return {}
  const plain = PLAIN_DATE_RE.exec(s)
  if (plain) {
    const year = Number(plain[1])
    const month = Number(plain[2])
    const day = Number(plain[3])
    const probe = new Date(Date.UTC(year, month - 1, day))
    if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
      return { error: `Invalid ${bound} date "${s}".` }
    }
    const ms =
      bound === 'since'
        ? instantOf({ year, month, day, hour: 0, minute: 0, second: 0 }, timeZone)
        : instantOf({ year, month, day: day + 1, hour: 0, minute: 0, second: 0 }, timeZone) - 1
    return { iso: new Date(ms).toISOString() }
  }
  const ms = parseTimestamp(s, timeZone)
  if (!Number.isFinite(ms)) {
    return { error: `Invalid ${bound} date/time "${s}". Use YYYY-MM-DD (in ${timeZone}) or an ISO 8601 timestamp.` }
  }
  return { iso: new Date(ms).toISOString() }
}

function inputPreviewOf(run: AgentRun): string | undefined {
  if (run.params && Object.keys(run.params).length) {
    if (typeof run.params.input === 'string' && run.params.input.trim()) {
      return trimText(run.params.input, 200)
    }
    return trimText(
      Object.entries(run.params)
        .map(([k, v]) => `${k}: ${v}`)
        .join(', '),
      200,
    )
  }
  return trimText(run.message, 200)
}

function summarizeRun(run: AgentRun, timeZone: string) {
  const startedLocal = localTimeOf(run.started_at, timeZone)
  const finishedLocal = localTimeOf(run.finished_at, timeZone)
  return {
    run_id: run.run_id,
    agent: run.agent,
    ...(run.workflow_id && run.workflow_id !== 'main' ? { workflow_id: run.workflow_id } : {}),
    status: run.status,
    source: run.source,
    started_at: run.started_at,
    ...(startedLocal ? { started_local: startedLocal } : {}),
    ...(run.finished_at ? { finished_at: run.finished_at } : {}),
    ...(finishedLocal ? { finished_local: finishedLocal } : {}),
    ...(run.task_name ? { task_name: run.task_name } : {}),
    ...(inputPreviewOf(run) ? { input: inputPreviewOf(run) } : {}),
    ...(run.result ? { result_preview: trimText(run.result, 320) } : {}),
    ...(run.error ? { error: trimText(run.error, 240) } : {}),
  }
}

function matchesQuery(run: AgentRun, query: string, timeZone: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const hay = [
    run.agent,
    run.status,
    run.source,
    run.started_at,
    localTimeOf(run.started_at, timeZone) ?? '',
    run.task_name ?? '',
    run.message ?? '',
    run.result ?? '',
    run.error ?? '',
    run.params ? JSON.stringify(run.params) : '',
  ]
    .join('\n')
    .toLowerCase()
  return hay.includes(q)
}

function filterOutCurrent(runs: AgentRun[], sessionId?: string): AgentRun[] {
  if (!sessionId) return runs
  return runs.filter((r) => !(r.session_id === sessionId && r.status === 'running'))
}

function summarizeAgents(runs: AgentRun[], timeZone: string): Array<{ agent: string; runs: number; latest_at: string; latest_local?: string; latest_status: AgentRun['status'] }> {
  const byAgent = new Map<string, { runs: number; latest_at: string; latest_status: AgentRun['status'] }>()
  for (const r of runs) {
    const prev = byAgent.get(r.agent)
    if (!prev) {
      byAgent.set(r.agent, { runs: 1, latest_at: r.started_at, latest_status: r.status })
    } else {
      prev.runs++
      if (r.started_at > prev.latest_at) {
        prev.latest_at = r.started_at
        prev.latest_status = r.status
      }
    }
  }
  return [...byAgent.entries()]
    .map(([agent, info]) => ({
      agent,
      ...info,
      ...(localTimeOf(info.latest_at, timeZone) ? { latest_local: localTimeOf(info.latest_at, timeZone) } : {}),
    }))
    .sort((a, b) => b.latest_at.localeCompare(a.latest_at))
}

async function sameSpaceRuns(
  selfAgent: string,
  allowOtherAgents: boolean,
  options: { sessionId?: string; since?: string; until?: string; status?: 'done' | 'error' } = {},
): Promise<AgentRun[]> {
  const selfSpace = getAgentSpace(selfAgent)
  const raw =
    options.since || options.until || options.status
      ? await searchAgentRuns({
          ...(allowOtherAgents ? {} : { agent: selfAgent }),
          ...(options.since ? { since: options.since } : {}),
          ...(options.until ? { until: options.until } : {}),
          ...(options.status ? { status: options.status } : {}),
          limit: SEARCH_FETCH_LIMIT,
        })
      : allowOtherAgents
        ? await getAgentRunStore().list()
        : await listAgentRuns(selfAgent)
  return filterOutCurrent(raw, options.sessionId).filter(
    (r) => r.agent === selfAgent || (allowOtherAgents && getAgentSpace(r.agent) === selfSpace),
  )
}

export async function createAgentRunsTools(agentName: string, options: AgentRunsToolOptions = {}): Promise<ToolDefinition[]> {
  const customerId = options.customerId?.trim() || undefined
  if (options.anonymous && !customerId) return []
  const allowOtherAgents = !customerId && options.allowOtherAgents !== false
  const matchesCustomer = (r: AgentRun): boolean => (!customerId ? true : r.agent === agentName && r.customer_id === customerId)
  const ok = (value: unknown) => JSON.stringify(value)

  const runsTool: ToolDefinition = {
    name: 'system_agent_runs',
    safe: true,
    untrusted: true,
    description: allowOtherAgents
      ? 'Read past LoopEngine run history (scheduled, Run now, webhook, or chat runs) for yourself or across your Space. ' +
        'Without agent: list your own recent runs. Pass agent: "*" (or "all") to list actual runs across EVERY agent in your Space. ' +
        'Use since and until (YYYY-MM-DD in workspace time zone, or ISO timestamp) to filter a specific day like yesterday without newer runs crowding it out. ' +
        'With run_id: read the full result text of that run (paged via at).'
      : 'Read your own past LoopEngine run history (scheduled, Run now, webhook, or chat runs). ' +
        'Use since and until (YYYY-MM-DD in workspace time zone, or ISO timestamp) to filter a specific day. ' +
        'With run_id: read the full result text of that run (paged via at).',
    input_schema: {
      type: 'object',
      properties: {
        agent: {
          type: 'string',
          description: allowOtherAgents
            ? 'Agent ID to inspect (defaults to your own runs). Pass "*" or "all" to list runs across every agent in your Space.'
            : 'Optional (defaults to your own agent ID).',
        },
        run_id: {
          type: 'string',
          description: 'A specific run_id to read its full result (omit to list recent runs).',
        },
        since: {
          type: 'string',
          description: 'Inclusive start date/time filter: YYYY-MM-DD (workspace time zone) or ISO 8601 timestamp.',
        },
        until: {
          type: 'string',
          description: 'Inclusive end date/time filter: YYYY-MM-DD (workspace time zone) or ISO 8601 timestamp.',
        },
        limit: {
          type: 'number',
          description: 'Max runs to list (default 20, max 100).',
        },
        status: {
          type: 'string',
          enum: ['done', 'error'],
          description: 'Optional status filter when listing runs.',
        },
        query: {
          type: 'string',
          description: 'Optional case-insensitive text filter when listing runs.',
        },
        at: {
          type: 'number',
          description: 'Character offset when reading a long run result by run_id (default 0).',
        },
      },
    },
    execute: async (input) => {
      const args = (input ?? {}) as {
        agent?: unknown
        run_id?: unknown
        since?: unknown
        until?: unknown
        limit?: unknown
        status?: unknown
        query?: unknown
        at?: unknown
      }
      const selfSpace = getAgentSpace(agentName)
      const tz = workspaceTimeZone()

      // Detail mode: read a single run's full output (paged via `at`).
      if (typeof args.run_id === 'string' && args.run_id.trim()) {
        const runId = args.run_id.trim()
        if (!RUN_ID_RE.test(runId)) {
          return ok({ error: `Invalid run_id "${runId}". Call system_agent_runs without run_id to list recent runs.` })
        }
        const run = await getAgentRunStore().get(runId)
        if (!run) {
          return ok({ error: `No readable run "${runId}" found in your Space.` })
        }
        const canRead = customerId
          ? run.agent === agentName && run.customer_id === customerId
          : run.agent === agentName || (allowOtherAgents && getAgentSpace(run.agent) === selfSpace)
        if (!canRead) {
          return ok({ error: `No readable run "${runId}" found in your Space.` })
        }
        const fullResult = run.result ?? ''
        const at = Math.max(0, Math.floor(Number(args.at) || 0))
        const slice = fullResult.slice(at, at + RESULT_CHUNK_CHARS)
        const next = at + slice.length < fullResult.length ? at + slice.length : undefined
        const startedLocal = localTimeOf(run.started_at, tz)
        const finishedLocal = localTimeOf(run.finished_at, tz)
        return ok({
          run_id: run.run_id,
          agent: run.agent,
          time_zone: tz,
          ...(run.workflow_id && run.workflow_id !== 'main' ? { workflow_id: run.workflow_id } : {}),
          status: run.status,
          source: run.source,
          started_at: run.started_at,
          ...(startedLocal ? { started_local: startedLocal } : {}),
          ...(run.finished_at ? { finished_at: run.finished_at } : {}),
          ...(finishedLocal ? { finished_local: finishedLocal } : {}),
          ...(run.task_name ? { task_name: run.task_name } : {}),
          ...(run.params && Object.keys(run.params).length ? { params: run.params } : {}),
          ...(inputPreviewOf(run) ? { input: inputPreviewOf(run) } : {}),
          ...(run.tools_used?.length ? { tools_used: run.tools_used } : {}),
          ...(run.error ? { error: run.error } : {}),
          result: slice,
          at,
          total_length: fullResult.length,
          ...(next !== undefined ? { next } : {}),
        })
      }

      const sinceBound = parseDateBound(args.since, 'since', tz)
      if (sinceBound.error) return ok({ error: sinceBound.error })
      const untilBound = parseDateBound(args.until, 'until', tz)
      if (untilBound.error) return ok({ error: untilBound.error })
      if (sinceBound.iso && untilBound.iso && sinceBound.iso > untilBound.iso) {
        return ok({ error: `since (${sinceBound.iso}) must not be after until (${untilBound.iso}).` })
      }

      const limit = Math.min(Math.max(Math.floor(Number(args.limit) || DEFAULT_LIMIT), 1), MAX_LIMIT)
      const statusFilter = args.status === 'done' || args.status === 'error' ? args.status : undefined
      const query = typeof args.query === 'string' ? args.query.trim() : ''
      const rawAgent = typeof args.agent === 'string' ? args.agent.trim() : ''
      const isSpaceWide = rawAgent === '*' || rawAgent.toLowerCase() === 'all'

      // Space-wide mode: return actual runs across all agents in this Space + per-agent summary.
      if (isSpaceWide) {
        let runs = (
          await sameSpaceRuns(agentName, allowOtherAgents, {
            sessionId: options.sessionId,
            since: sinceBound.iso,
            until: untilBound.iso,
            status: statusFilter,
          })
        ).filter(matchesCustomer)
        if (query) runs = runs.filter((r) => matchesQuery(r, query, tz))
        const sliced = runs.slice(0, limit).map((r) => summarizeRun(r, tz))
        const hasMore = runs.length > sliced.length
        const agents = summarizeAgents(runs, tz)
        return ok({
          space: selfSpace,
          time_zone: tz,
          ...(sinceBound.iso ? { since: sinceBound.iso } : {}),
          ...(untilBound.iso ? { until: untilBound.iso } : {}),
          agents,
          runs: sliced,
          total_available: runs.length,
          ...(hasMore ? { has_more: true, hint: `Showing ${sliced.length} of ${runs.length} matching runs. Pass since/until or a higher limit (up to ${MAX_LIMIT}) to inspect older runs.` } : {}),
          ...(!runs.length ? { hint: 'No matching runs recorded in this Space for that filter.' } : {}),
        })
      }

      let targetAgent = rawAgent || agentName
      if (targetAgent !== agentName) {
        if (!allowOtherAgents) {
          return ok({
            error: "Reading other agents' runs is disabled on this agent (context: false). Omit agent to read your own runs.",
          })
        }
        if (getAgentSpace(targetAgent) !== selfSpace) {
          return ok({
            error: `Agent "${targetAgent}" is not in your Space ("${selfSpace}"). You can only read your own runs or runs of agents in the same Space.`,
          })
        }
      }

      const fetchFor = async (who: string): Promise<AgentRun[]> => {
        const rows =
          sinceBound.iso || untilBound.iso || statusFilter
            ? await searchAgentRuns({
                agent: who,
                ...(sinceBound.iso ? { since: sinceBound.iso } : {}),
                ...(untilBound.iso ? { until: untilBound.iso } : {}),
                ...(statusFilter ? { status: statusFilter } : {}),
                limit: SEARCH_FETCH_LIMIT,
              })
            : await listAgentRuns(who)
        return filterOutCurrent(rows, options.sessionId).filter(matchesCustomer)
      }

      let runs = await fetchFor(targetAgent)

      // If caller passed a slightly fuzzy agent name (e.g. "ai news agent" vs "ai-news-agent"),
      // resolve uniquely among same-Space agents that have stored runs.
      if (!runs.length && rawAgent && targetAgent !== agentName && allowOtherAgents) {
        const spaceAll = await sameSpaceRuns(agentName, true, { sessionId: options.sessionId })
        const spaceAgents = summarizeAgents(spaceAll, tz)
        const wanted = normSlug(rawAgent)
        const exactNorm = spaceAgents.filter((a) => normSlug(a.agent) === wanted)
        if (exactNorm.length === 1) {
          targetAgent = exactNorm[0]!.agent
          runs = await fetchFor(targetAgent)
        } else if (!sinceBound.iso && !untilBound.iso) {
          return ok({
            agent: targetAgent,
            space: selfSpace,
            time_zone: tz,
            runs: [],
            available_agents: spaceAgents.map((a) => a.agent),
            hint: spaceAgents.length
              ? `No runs found for "${rawAgent}". Agents with runs in this Space: ${spaceAgents.map((a) => a.agent).join(', ')}.`
              : `No runs found for "${rawAgent}" in this Space.`,
          })
        }
      }

      if (query) runs = runs.filter((r) => matchesQuery(r, query, tz))

      const sliced = runs.slice(0, limit).map((r) => summarizeRun(r, tz))
      const hasMore = runs.length > sliced.length

      let otherSpaceAgents: string[] = []
      if (!rawAgent && allowOtherAgents) {
        const spaceMatching = (
          await sameSpaceRuns(agentName, true, {
            sessionId: options.sessionId,
            since: sinceBound.iso,
            until: untilBound.iso,
            status: statusFilter,
          })
        ).filter((r) => r.agent !== agentName && (!query || matchesQuery(r, query, tz)))
        otherSpaceAgents = summarizeAgents(spaceMatching, tz).map((a) => a.agent)
      }

      if (!sliced.length && !rawAgent && allowOtherAgents) {
        return ok({
          agent: targetAgent,
          space: selfSpace,
          time_zone: tz,
          ...(sinceBound.iso ? { since: sinceBound.iso } : {}),
          ...(untilBound.iso ? { until: untilBound.iso } : {}),
          runs: [],
          ...(otherSpaceAgents.length ? { space_agents_with_runs: otherSpaceAgents } : {}),
          hint: otherSpaceAgents.length
            ? `No matching runs for "${agentName}", but other agents in this Space have runs (${otherSpaceAgents.join(', ')}). Call system_agent_runs with agent: "*" to list all runs in this Space.`
            : `No matching runs recorded for "${agentName}".`,
        })
      }

      const hints: string[] = []
      if (hasMore) {
        hints.push(`Showing ${sliced.length} of ${runs.length} matching runs. Pass since/until (YYYY-MM-DD) or a higher limit (up to ${MAX_LIMIT}) to inspect older runs.`)
      }
      if (otherSpaceAgents.length) {
        hints.push(`Showing only "${agentName}" runs. Other agents in this Space also have matching runs (${otherSpaceAgents.join(', ')}); pass agent: "*" to list runs across the whole Space.`)
      }

      return ok({
        agent: targetAgent,
        space: selfSpace,
        time_zone: tz,
        ...(sinceBound.iso ? { since: sinceBound.iso } : {}),
        ...(untilBound.iso ? { until: untilBound.iso } : {}),
        runs: sliced,
        total_available: runs.length,
        ...(hasMore ? { has_more: true } : {}),
        ...(otherSpaceAgents.length ? { other_space_agents_with_runs: otherSpaceAgents } : {}),
        ...(hints.length ? { hint: hints.join(' ') } : {}),
      })
    },
  }

  if (!options.activeOnly) return [runsTool]

  const explicitlyNamed =
    Boolean(options.usedTools?.has('system_agent_runs')) ||
    (Boolean(options.namedText) && /(^|[^A-Za-z0-9_])system_agent_runs([^A-Za-z0-9_]|$)/.test(options.namedText!))
  if (explicitlyNamed) return [runsTool]

  try {
    const ownRaw = customerId ? await listAgentRuns(agentName) : await listAgentRuns(agentName, { limit: 2 })
    const ownRuns = filterOutCurrent(ownRaw, options.sessionId).filter(matchesCustomer)
    if (ownRuns.length > 0) return [runsTool]

    if (allowOtherAgents) {
      const spaceAll = await sameSpaceRuns(agentName, true, { sessionId: options.sessionId })
      const spaceAgents = summarizeAgents(spaceAll, workspaceTimeZone())
      if (spaceAgents.length > 0) {
        if (options.serverChannel) return [runsTool]
        const text = options.namedText ?? ''
        if (HISTORY_HINT_RE.test(text)) return [runsTool]
        const lower = text.toLowerCase()
        if (spaceAgents.some((a) => lower.includes(a.agent.toLowerCase()) || lower.includes(a.agent.toLowerCase().replace(/-/g, ' ')))) {
          return [runsTool]
        }
      }
    }
  } catch {
    // Non-fatal: skip auto-loading if run store isn't readable
  }
  return []
}
