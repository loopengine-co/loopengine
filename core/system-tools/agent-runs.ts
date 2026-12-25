// Read-only run-history system tool (`system_agent_runs`):
// lets an agent inspect its own past runs (in Chat or during scheduled/Run-now
// runs) as well as recent runs of other agents in the same Space.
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
import { getAgentRunStore, listAgentRuns, type AgentRun } from '../agent-runs.js'
import { getAgentSpace } from '../spaces.js'

const RESULT_CHUNK_CHARS = 12_000
const DEFAULT_LIMIT = 10
const MAX_LIMIT = 30
const RUN_ID_RE = /^[A-Za-z0-9_-]+$/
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

function summarizeRun(run: AgentRun) {
  return {
    run_id: run.run_id,
    agent: run.agent,
    ...(run.workflow_id && run.workflow_id !== 'main' ? { workflow_id: run.workflow_id } : {}),
    status: run.status,
    source: run.source,
    started_at: run.started_at,
    ...(run.finished_at ? { finished_at: run.finished_at } : {}),
    ...(run.task_name ? { task_name: run.task_name } : {}),
    ...(inputPreviewOf(run) ? { input: inputPreviewOf(run) } : {}),
    ...(run.result ? { result_preview: trimText(run.result, 320) } : {}),
    ...(run.error ? { error: trimText(run.error, 240) } : {}),
  }
}

function matchesQuery(run: AgentRun, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const hay = [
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

async function sameSpaceAgentSummaries(selfAgent: string, allowOtherAgents: boolean, sessionId?: string): Promise<Array<{ agent: string; runs: number; latest_at: string; latest_status: AgentRun['status'] }>> {
  const selfSpace = getAgentSpace(selfAgent)
  const all = filterOutCurrent(
    allowOtherAgents ? await getAgentRunStore().list() : await listAgentRuns(selfAgent),
    sessionId,
  )
  const byAgent = new Map<string, { runs: number; latest_at: string; latest_status: AgentRun['status'] }>()
  for (const r of all) {
    if (r.agent !== selfAgent && (!allowOtherAgents || getAgentSpace(r.agent) !== selfSpace)) continue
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
    .map(([agent, info]) => ({ agent, ...info }))
    .sort((a, b) => b.latest_at.localeCompare(a.latest_at))
}

export async function createAgentRunsTools(agentName: string, options: AgentRunsToolOptions = {}): Promise<ToolDefinition[]> {
  const allowOtherAgents = options.allowOtherAgents !== false
  const ok = (value: unknown) => JSON.stringify(value)

  const runsTool: ToolDefinition = {
    name: 'system_agent_runs',
    safe: true,
    untrusted: true,
    description: allowOtherAgents
      ? 'Read past run history (scheduled, Run now, webhook, or chat runs) for yourself or another agent in your Space. ' +
        'Without arguments: list your own recent runs. With agent: list that agent\'s recent runs (pass "*" to list agents in your Space with recent runs). ' +
        'With run_id: read the full result text of that run (paged via at).'
      : 'Read your own past run history (scheduled, Run now, webhook, or chat runs). ' +
        'Without arguments: list your own recent runs. With run_id: read the full result text of that run (paged via at).',
    input_schema: {
      type: 'object',
      properties: {
        agent: {
          type: 'string',
          description: allowOtherAgents
            ? 'Agent ID to inspect (defaults to your own runs). Pass "*" to list agents in your Space that have recent runs.'
            : 'Optional (defaults to your own agent ID).',
        },
        run_id: {
          type: 'string',
          description: 'A specific run_id to read its full result (omit to list recent runs).',
        },
        limit: {
          type: 'number',
          description: 'Max runs to list (default 10, max 30).',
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
        limit?: unknown
        status?: unknown
        query?: unknown
        at?: unknown
      }
      const selfSpace = getAgentSpace(agentName)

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
        const canRead =
          run.agent === agentName ||
          (allowOtherAgents && getAgentSpace(run.agent) === selfSpace)
        if (!canRead) {
          return ok({ error: `No readable run "${runId}" found in your Space.` })
        }
        const fullResult = run.result ?? ''
        const at = Math.max(0, Math.floor(Number(args.at) || 0))
        const slice = fullResult.slice(at, at + RESULT_CHUNK_CHARS)
        const next = at + slice.length < fullResult.length ? at + slice.length : undefined
        return ok({
          run_id: run.run_id,
          agent: run.agent,
          ...(run.workflow_id && run.workflow_id !== 'main' ? { workflow_id: run.workflow_id } : {}),
          status: run.status,
          source: run.source,
          started_at: run.started_at,
          ...(run.finished_at ? { finished_at: run.finished_at } : {}),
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

      const rawAgent = typeof args.agent === 'string' ? args.agent.trim() : ''

      // Discover agents with runs in this Space.
      if (rawAgent === '*') {
        const agents = await sameSpaceAgentSummaries(agentName, allowOtherAgents, options.sessionId)
        return ok({
          space: selfSpace,
          agents,
          ...(agents.length ? {} : { hint: 'No past runs recorded in this Space yet.' }),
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

      const limit = Math.min(Math.max(Math.floor(Number(args.limit) || DEFAULT_LIMIT), 1), MAX_LIMIT)
      const statusFilter = args.status === 'done' || args.status === 'error' ? args.status : undefined
      const query = typeof args.query === 'string' ? args.query.trim() : ''

      let runs = filterOutCurrent(await listAgentRuns(targetAgent), options.sessionId)

      // If caller passed a slightly fuzzy agent name (e.g. "ai news agent" vs "ai-news-agent"),
      // resolve uniquely among same-Space agents that have stored runs.
      if (!runs.length && rawAgent && targetAgent !== agentName && allowOtherAgents) {
        const spaceAgents = await sameSpaceAgentSummaries(agentName, true, options.sessionId)
        const wanted = normSlug(rawAgent)
        const exactNorm = spaceAgents.filter((a) => normSlug(a.agent) === wanted)
        if (exactNorm.length === 1) {
          targetAgent = exactNorm[0]!.agent
          runs = filterOutCurrent(await listAgentRuns(targetAgent), options.sessionId)
        } else {
          return ok({
            agent: targetAgent,
            space: selfSpace,
            runs: [],
            available_agents: spaceAgents.map((a) => a.agent),
            hint: spaceAgents.length
              ? `No runs found for "${rawAgent}". Agents with runs in this Space: ${spaceAgents.map((a) => a.agent).join(', ')}.`
              : `No runs found for "${rawAgent}" in this Space.`,
          })
        }
      }

      if (statusFilter) runs = runs.filter((r) => r.status === statusFilter)
      if (query) runs = runs.filter((r) => matchesQuery(r, query))

      const sliced = runs.slice(0, limit).map(summarizeRun)
      if (!sliced.length && !rawAgent && allowOtherAgents) {
        const spaceAgents = (await sameSpaceAgentSummaries(agentName, true, options.sessionId)).filter((a) => a.agent !== agentName)
        return ok({
          agent: targetAgent,
          space: selfSpace,
          runs: [],
          ...(spaceAgents.length ? { space_agents_with_runs: spaceAgents.map((a) => a.agent) } : {}),
          hint: spaceAgents.length
            ? `No past runs recorded for "${agentName}" yet. Other agents with runs in this Space: ${spaceAgents.map((a) => a.agent).join(', ')}.`
            : `No past runs recorded for "${agentName}" yet.`,
        })
      }

      return ok({
        agent: targetAgent,
        space: selfSpace,
        runs: sliced,
        total_available: runs.length,
      })
    },
  }

  if (!options.activeOnly) return [runsTool]

  const explicitlyNamed =
    Boolean(options.usedTools?.has('system_agent_runs')) ||
    (Boolean(options.namedText) && /(^|[^A-Za-z0-9_])system_agent_runs([^A-Za-z0-9_]|$)/.test(options.namedText!))
  if (explicitlyNamed) return [runsTool]

  try {
    const ownRuns = filterOutCurrent(await listAgentRuns(agentName, { limit: 2 }), options.sessionId)
    if (ownRuns.length > 0) return [runsTool]

    if (allowOtherAgents) {
      const spaceAgents = await sameSpaceAgentSummaries(agentName, true, options.sessionId)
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
