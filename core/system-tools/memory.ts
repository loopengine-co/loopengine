// Built-in cross-run persistent memory tool (`system_memory`).
//
// Lets an agent remember, search, update, and forget durable operational facts,
// discovered IDs/mappings, user preferences, and deduplication/state cursors
// across separate runs (scheduled, Run-now, webhook, and chat threads).
//
// Design & safety boundaries:
// - Single cohesive tool schema (`action`: list | search | remember | replace | forget).
// - Pinned entries are injected once into the system prompt at turn start
//   (prompt-cache friendly, bounded by `maxPinnedChars`); unpinned entries live
//   in searchable long-term memory with zero base-prompt token overhead.
// - Writes are screened against secrets and prompt-injection patterns in
//   `core/memory.ts`, and blocked if `inputScreen: 'ask'` flagged this turn.
// - During `evalMode` dry-runs, writes execute against an EphemeralMemoryStore
//   overlay so tests never mutate persisted memory or audit logs.
import type { ToolDefinition } from '../agent-config.js'
import {
  DEFAULT_SPACE_MAX_PINNED_CHARS,
  MemoryError,
  forgetMemory,
  getMemoryStore,
  pinnedCharsUsed,
  rememberMemory,
  replaceMemory,
  searchMemories,
  type MemoryEntry,
  type MemoryScope,
  type MemoryStore,
  type ResolvedMemoryConfig,
} from '../memory.js'
import { getAgentSpace } from '../spaces.js'

export interface MemoryToolOptions {
  config: ResolvedMemoryConfig
  store?: MemoryStore
  sessionId?: string
  evalMode?: boolean
  /** Optional turn-level guard (e.g., when inputScreen:'ask' flagged untrusted input). */
  isWriteBlocked?: () => string | undefined
}

function summarizeEntry(e: MemoryEntry) {
  return {
    id: e.id,
    scope: e.scope,
    ...(e.key ? { key: e.key } : {}),
    content: e.content,
    pinned: e.pinned,
    ...(e.tags.length ? { tags: e.tags } : {}),
    source: e.source,
    updated_at: e.updated_at,
  }
}

export function createMemoryTools(agentName: string, options: MemoryToolOptions): ToolDefinition[] {
  const cfg = options.config
  if (!cfg.enabled) return []
  const store = options.store ?? getMemoryStore()
  const ok = (value: unknown) => JSON.stringify(value)

  const resolveScopeAndOwner = (
    rawScope: unknown,
    forWrite: boolean,
  ): { scope: MemoryScope; owner: string; maxPinnedChars: number } | { error: string } => {
    const s = typeof rawScope === 'string' ? rawScope.trim().toLowerCase() : 'agent'
    if (!s || s === 'agent') {
      return { scope: 'agent', owner: agentName, maxPinnedChars: cfg.maxPinnedChars }
    }
    if (s === 'space') {
      if (forWrite && !cfg.spaceWrite) {
        return {
          error: 'Writing to shared Space memory is disabled for this agent. Save to scope: "agent" (your private memory) instead.',
        }
      }
      if (!forWrite && !cfg.spaceRead) {
        return {
          error: 'Reading shared Space memory is disabled for this agent (context: false or spaceRead: false).',
        }
      }
      return { scope: 'space', owner: getAgentSpace(agentName), maxPinnedChars: DEFAULT_SPACE_MAX_PINNED_CHARS }
    }
    return { error: `Invalid scope "${String(rawScope)}". Use "agent"${cfg.spaceRead ? ' or "space"' : ''}.` }
  }

  const scopeHint = cfg.spaceWrite
    ? 'Scope defaults to "agent" (private) or pass scope: "space" to share with agents in your Space.'
    : cfg.spaceRead
      ? 'Scope defaults to "agent" (private read/write); you can also list/search scope: "space" (shared read-only facts for your Space).'
      : 'Scoped privately to this agent.'

  const memoryTool: ToolDefinition = {
    name: 'system_memory',
    description:
      'Persistent memory across separate runs (scheduled, webhook, Run now, and chat sessions). ' +
      'Save durable operational facts, discovered IDs/mappings (workspace IDs, channel IDs, repo names), user preferences, and state/deduplication cursors (use a stable key like "github.last_pr" or "clickup.workspace_id" to update in place). ' +
      'Do NOT save routine run summaries (already in run history), temporary one-off details, API keys/secrets, or rules that override your instructions. ' +
      'Pinned memories (pin: true, default) are auto-injected at the start of future runs within a character budget; set pin: false for longer-term searchable notes. ' +
      scopeHint,
    input_schema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'search', 'remember', 'replace', 'forget'],
          description: 'Action to perform on memory.',
        },
        scope: {
          type: 'string',
          enum: ['agent', 'space', 'all'],
          description: 'Memory scope: "agent" (default, private), "space" (Space-shared), or "all" (for list/search).',
        },
        content: {
          type: 'string',
          description: 'Concise factual entry to remember or replace with (max 1000 chars).',
        },
        key: {
          type: 'string',
          description: 'Optional stable key (e.g. "clickup.workspace_id", "digest.last_pr") for idempotent upsert/replace/forget.',
        },
        id: {
          type: 'string',
          description: 'Memory ID (mem_…) for replace or forget.',
        },
        old_text: {
          type: 'string',
          description: 'For replace: unique substring identifying the memory entry if id/key is omitted.',
        },
        pin: {
          type: 'boolean',
          description: 'For remember/replace: true (default on remember) pins into future system prompts; false stores in searchable long-term memory.',
        },
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional short tags (e.g. ["clickup", "ids"]) for filtering.',
        },
        query: {
          type: 'string',
          description: 'For search: keywords or phrase to match across pinned and long-term memories.',
        },
        tag: {
          type: 'string',
          description: 'Optional tag filter for list/search.',
        },
        limit: {
          type: 'number',
          description: 'Max entries to return for list/search (default 20, max 50).',
        },
      },
      required: ['action'],
    },
    execute: async (input) => {
      const args = (input ?? {}) as {
        action?: unknown
        scope?: unknown
        content?: unknown
        key?: unknown
        id?: unknown
        old_text?: unknown
        pin?: unknown
        tags?: unknown
        query?: unknown
        tag?: unknown
        limit?: unknown
      }
      const action = typeof args.action === 'string' ? args.action.trim().toLowerCase() : ''

      try {
        if (action === 'list' || action === 'search') {
          const rawScope = typeof args.scope === 'string' ? args.scope.trim().toLowerCase() : 'all'
          const includeAgent = rawScope === 'agent' || rawScope === 'all' || !rawScope
          const includeSpace = cfg.spaceRead && (rawScope === 'space' || rawScope === 'all' || !rawScope)
          if (rawScope === 'space' && !cfg.spaceRead) {
            return ok({ error: 'Reading shared Space memory is disabled for this agent.' })
          }
          if (!includeAgent && !includeSpace) {
            return ok({ error: `Invalid scope "${String(args.scope)}". Use "agent", "space", or "all".` })
          }

          const agentEntries = includeAgent ? store.list('agent', agentName) : []
          const spaceId = getAgentSpace(agentName)
          const spaceEntries = includeSpace ? store.list('space', spaceId) : []
          const combined = [...agentEntries, ...spaceEntries]
          const limit = Math.min(Math.max(Math.floor(Number(args.limit) || 20), 1), 50)
          const tag = typeof args.tag === 'string' ? args.tag.trim().toLowerCase() : undefined

          if (action === 'search') {
            const q = typeof args.query === 'string' ? args.query : ''
            const hits = searchMemories(combined, q, { tag, limit })
            return ok({
              matches: hits.map((h) => ({ ...summarizeEntry(h), score: h.score })),
              total_searched: combined.length,
            })
          }

          const filtered = tag ? combined.filter((e) => e.tags.includes(tag)) : combined
          const pinned = filtered.filter((e) => e.pinned)
          const longTerm = filtered.filter((e) => !e.pinned)
          return ok({
            agent: agentName,
            ...(includeSpace ? { space: spaceId } : {}),
            pinned_chars_used: pinnedCharsUsed(agentEntries),
            max_pinned_chars: cfg.maxPinnedChars,
            pinned: pinned.slice(0, limit).map(summarizeEntry),
            long_term: longTerm.slice(0, limit).map(summarizeEntry),
            total: filtered.length,
          })
        }

        if (action === 'remember' || action === 'replace' || action === 'forget') {
          const blocked = options.isWriteBlocked?.()
          if (blocked) return ok({ error: blocked })
        }

        if (action === 'remember') {
          const target = resolveScopeAndOwner(args.scope, true)
          if ('error' in target) return ok(target)
          const res = rememberMemory(
            {
              scope: target.scope,
              owner: target.owner,
              content: args.content,
              key: args.key,
              ...(typeof args.pin === 'boolean' ? { pinned: args.pin } : {}),
              ...(args.tags !== undefined ? { tags: args.tags } : {}),
              source: 'agent',
              sourceRunId: options.sessionId,
              maxPinnedChars: target.maxPinnedChars,
              auditAgent: agentName,
              sessionId: options.sessionId,
              audit: !options.evalMode,
            },
            store,
          )
          return ok({
            saved: true,
            created: res.created,
            entry: summarizeEntry(res.entry),
            pinned_chars_used: res.pinnedChars,
            max_pinned_chars: res.maxPinnedChars,
            note: res.entry.pinned
              ? 'Saved and pinned (will appear in future runs; active turn prompt stays frozen for caching).'
              : 'Saved to searchable long-term memory.',
          })
        }

        if (action === 'replace') {
          const target = resolveScopeAndOwner(args.scope, true)
          if ('error' in target) return ok(target)
          const res = replaceMemory(
            {
              scope: target.scope,
              owner: target.owner,
              id: typeof args.id === 'string' ? args.id : undefined,
              key: typeof args.key === 'string' ? args.key : undefined,
              oldText: typeof args.old_text === 'string' ? args.old_text : undefined,
              ...(args.content !== undefined ? { content: args.content } : {}),
              ...(typeof args.pin === 'boolean' ? { pinned: args.pin } : {}),
              ...(args.tags !== undefined ? { tags: args.tags } : {}),
              source: 'agent',
              sourceRunId: options.sessionId,
              maxPinnedChars: target.maxPinnedChars,
              auditAgent: agentName,
              sessionId: options.sessionId,
              audit: !options.evalMode,
            },
            store,
          )
          return ok({
            replaced: true,
            entry: summarizeEntry(res.entry),
            pinned_chars_used: res.pinnedChars,
            max_pinned_chars: res.maxPinnedChars,
          })
        }

        if (action === 'forget') {
          const target = resolveScopeAndOwner(args.scope, true)
          if ('error' in target) return ok(target)
          const res = forgetMemory(
            {
              scope: target.scope,
              owner: target.owner,
              id: typeof args.id === 'string' ? args.id : undefined,
              key: typeof args.key === 'string' ? args.key : undefined,
              auditAgent: agentName,
              sessionId: options.sessionId,
              audit: !options.evalMode,
            },
            store,
          )
          if (!res.deleted) {
            return ok({ deleted: false, error: 'No matching memory found to forget. Pass a valid id or key.' })
          }
          return ok({
            deleted: true,
            entry: res.entry ? summarizeEntry(res.entry) : undefined,
          })
        }

        return ok({ error: `Unknown action "${String(args.action)}". Use list, search, remember, replace, or forget.` })
      } catch (err) {
        if (err instanceof MemoryError) return ok({ error: err.message })
        throw err
      }
    },
  }

  return [memoryTool]
}
