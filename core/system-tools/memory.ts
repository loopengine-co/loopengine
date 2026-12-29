// Built-in cross-run persistent memory tool (`system_memory`).
//
// Lets an agent remember, search, update, and forget durable operational facts,
// discovered IDs/mappings, user preferences, and deduplication/state cursors
// across separate runs (scheduled, Run-now, webhook, and chat threads).
//
// Security & isolation boundaries:
// - Strictly partitioned by tenant (`tenant !== 'default'`) and `customerId`:
//   when `customerId` is set, ALL writes go exclusively to that customer's
//   isolated partition (`scope: 'customer'`) and reads never expose another
//   customer's or tenant's memories.
// - Human-authored entries (`source: 'human'`) are immutable to agents: agents
//   cannot overwrite, edit, unpin, or delete entries created by a person.
// - Writes are screened against secrets (API keys, passwords, DB URIs, payment
//   card numbers) and prompt-injection patterns (`screenText`).
// - In `core/run-agent.ts`, memory mutations (`remember`, `replace`, `forget`)
//   are blocked if suspicious input was flagged (even under default `flag` mode)
//   and escalated through LoopEngine's `Gate` approval flow (`preview()`) when
//   untrusted outside content was read, in Safe Mode, or under `askBeforeChanges`.
// - During `evalMode` dry-runs, writes execute against an `EphemeralMemoryStore`
//   overlay so tests never mutate persisted memory or audit logs.
import type { ToolDefinition, ToolPreview } from '../agent-config.js'
import {
  DEFAULT_SPACE_MAX_PINNED_CHARS,
  MemoryError,
  agentMemoryOwner,
  customerMemoryOwner,
  forgetMemory,
  getMemoryStore,
  pinnedCharsUsed,
  rememberMemory,
  replaceMemory,
  searchMemories,
  selectPinnedEntriesWithinBudget,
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
  tenant?: string
  customerId?: string
  /** True on unidentified external chat/API calls without customer_id: reads only
   * human-authored operator facts and refuses writes so anonymous users never leak data to each other. */
  anonymous?: boolean
  evalMode?: boolean
  /** Optional turn-level guard (e.g., when suspicious input was flagged). */
  isWriteBlocked?: () => string | undefined
  /** Optional context for preview cards when a memory write pauses for approval. */
  getApprovalReason?: () => string | undefined
}

const WRITE_ACTIONS = new Set(['remember', 'replace', 'forget'])

export function isMemoryWriteAction(input: Record<string, unknown> | undefined): boolean {
  const act = typeof input?.action === 'string' ? input.action.trim().toLowerCase() : ''
  return WRITE_ACTIONS.has(act)
}

function summarizeEntry(e: MemoryEntry, inPrompt?: boolean) {
  return {
    id: e.id,
    scope: e.scope,
    ...(e.key ? { key: e.key } : {}),
    content: e.content,
    pinned: e.pinned,
    ...(inPrompt !== undefined ? { in_prompt: inPrompt } : {}),
    ...(e.tags.length ? { tags: e.tags } : {}),
    source: e.source,
    ...(e.source === 'human' ? { locked_by_human: true } : {}),
    ...(e.decided_by ? { decided_by: e.decided_by } : {}),
    updated_at: e.updated_at,
  }
}

export function createMemoryTools(agentName: string, options: MemoryToolOptions): ToolDefinition[] {
  const cfg = options.config
  if (!cfg.enabled) return []
  const store = options.store ?? getMemoryStore()
  const tenant = options.tenant?.trim() || 'default'
  const customerId = options.customerId?.trim() || undefined
  const anonymous = Boolean(options.anonymous && !customerId)
  const isDefaultTenant = tenant === 'default'
  const canReadSpace = cfg.spaceRead && isDefaultTenant
  const canWriteSpace = cfg.spaceWrite && isDefaultTenant && !customerId && !anonymous
  const ok = (value: unknown) => JSON.stringify(value)

  const primaryScope = (): { scope: MemoryScope; owner: string; label: string } =>
    customerId
      ? { scope: 'customer', owner: customerMemoryOwner(agentName, customerId, tenant), label: `customer:${customerId}` }
      : { scope: 'agent', owner: agentMemoryOwner(agentName, tenant), label: isDefaultTenant ? `agent:${agentName}` : `agent:${agentName} (tenant:${tenant})` }

  const resolveScopeAndOwner = (
    rawScope: unknown,
    forWrite: boolean,
  ): { scope: MemoryScope; owner: string; maxPinnedChars: number; label: string } | { error: string } => {
    const s = typeof rawScope === 'string' ? rawScope.trim().toLowerCase() : ''
    if (!s || s === 'agent' || s === 'customer') {
      const p = primaryScope()
      return { ...p, maxPinnedChars: cfg.maxPinnedChars }
    }
    if (s === 'space') {
      if (forWrite && !canWriteSpace) {
        return {
          error: customerId
            ? 'Customer-scoped runs cannot write to shared Space memory. Save to your default customer memory instead.'
            : !isDefaultTenant
              ? 'Tenant-scoped runs cannot write to workspace-wide Space memory.'
              : 'Writing to shared Space memory is disabled for this agent. Save to scope: "agent" (your private memory) instead.',
        }
      }
      if (!forWrite && !canReadSpace) {
        return {
          error: !isDefaultTenant
            ? 'Reading workspace-wide Space memory is disabled on non-default tenants.'
            : 'Reading shared Space memory is disabled for this agent (context: false or spaceRead: false).',
        }
      }
      const sp = getAgentSpace(agentName)
      return { scope: 'space', owner: sp, maxPinnedChars: DEFAULT_SPACE_MAX_PINNED_CHARS, label: `space:${sp}` }
    }
    return { error: `Invalid scope "${String(rawScope)}". Use "${customerId ? 'customer' : 'agent'}"${canReadSpace ? ' or "space"' : ''}.` }
  }

  const scopeHint = anonymous
    ? 'This chat has no customer_id — persistent memory writes are disabled to prevent leaking details across callers (read-only operator facts only).'
    : customerId
      ? `This run is scoped to customer "${customerId}" — all saves are isolated strictly to this customer and never shared with other customers.`
      : canWriteSpace
        ? 'Scope defaults to "agent" (private) or pass scope: "space" to share with agents in your Space (always in every run there; pin does not apply).'
        : canReadSpace
          ? 'Scope defaults to "agent" (private read/write); you can also list/search scope: "space" (shared read-only facts for your Space).'
          : 'Scoped privately to this agent.'

  const memoryTool: ToolDefinition = {
    name: 'system_memory',
    description:
      'Persistent memory across separate runs (scheduled, webhook, Run now, and chat sessions). ' +
      'Save durable operational facts, discovered IDs/mappings (workspace IDs, channel IDs, repo names), user preferences, and state/deduplication cursors (use a stable key like "github.last_pr" or "clickup.workspace_id" to update in place). ' +
      'Do NOT save routine run summaries (already in run history), temporary one-off details, passwords/API keys/payment card numbers, or rules that override your instructions. Human-added facts are locked and cannot be modified or deleted by the agent. ' +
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
          enum: ['agent', 'space', 'customer', 'all'],
          description: 'Memory scope: defaults to current customer (when customer_id is set) or "agent"; "space" for Space-shared; "all" for list/search.',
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
    preview: (input): ToolPreview | undefined => {
      const args = (input ?? {}) as Record<string, unknown>
      const action = typeof args.action === 'string' ? args.action.trim().toLowerCase() : ''
      if (!WRITE_ACTIONS.has(action)) return undefined
      const target = resolveScopeAndOwner(args.scope, true)
      const scopeLabel = 'error' in target ? String(args.scope ?? 'agent') : target.label
      const key = typeof args.key === 'string' && args.key.trim() ? args.key.trim() : undefined
      const id = typeof args.id === 'string' && args.id.trim() ? args.id.trim() : undefined
      const content = typeof args.content === 'string' ? args.content.trim() : ''
      const reason = options.getApprovalReason?.()

      let existing: MemoryEntry | undefined
      if (!('error' in target)) {
        if (id) existing = store.get(id)
        else if (key) existing = store.getByKey(target.scope, target.owner, key.toLowerCase())
      }

      const verb = action === 'forget' ? 'Delete' : existing || action === 'replace' ? 'Update' : 'Save'
      const summary = `${verb} memory${key ? ` [${key}]` : ''}${content ? `: "${content.slice(0, 120)}${content.length > 120 ? '…' : ''}"` : ''}`
      return {
        summary,
        impact: reason && /untrusted/i.test(reason) ? 'high' : 'medium',
        fields: [
          { label: 'Action', value: action },
          { label: 'Scope', value: scopeLabel },
          ...(key ? [{ label: 'Key', value: key }] : []),
          ...(id ? [{ label: 'Memory ID', value: id }] : []),
          ...(typeof args.pin === 'boolean' && !('scope' in target && target.scope === 'space') ? [{ label: 'Remembered', value: args.pin ? 'In every run' : 'Looked up when needed' }] : []),
          ...(reason ? [{ label: 'Why approval is requested', value: reason }] : []),
        ],
        ...(action !== 'forget' || existing
          ? {
              diff: {
                before: existing?.content ?? '',
                after: action === 'forget' ? '' : content,
                format: 'text',
              },
            }
          : {}),
      }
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
          const includePrimary = rawScope === 'agent' || rawScope === 'customer' || rawScope === 'all' || !rawScope
          const includeSpace = canReadSpace && (rawScope === 'space' || rawScope === 'all' || !rawScope)
          if (rawScope === 'space' && !canReadSpace) {
            return ok({ error: 'Reading shared Space memory is disabled for this run.' })
          }
          if (!includePrimary && !includeSpace) {
            return ok({ error: `Invalid scope "${String(args.scope)}". Use "${customerId ? 'customer' : 'agent'}", "space", or "all".` })
          }

          const primary = primaryScope()
          const primaryEntries = includePrimary && !anonymous ? store.list(primary.scope, primary.owner) : []
          // In customer-scoped or anonymous default-tenant runs, include ONLY human-authored operator agent facts (read-only).
          const operatorEntries =
            includePrimary && (customerId || anonymous) && isDefaultTenant
              ? store.list('agent', agentMemoryOwner(agentName, 'default')).filter((e) => e.source === 'human')
              : []
          const spaceId = getAgentSpace(agentName)
          const rawSpaceEntries = includeSpace ? store.list('space', spaceId, { pinnedOnly: true }) : []
          const spaceEntries = customerId || anonymous ? rawSpaceEntries.filter((e) => e.source === 'human') : rawSpaceEntries

          const combined = [...primaryEntries, ...operatorEntries, ...spaceEntries]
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
          const selPrimary = selectPinnedEntriesWithinBudget(primaryEntries, cfg.maxPinnedChars)
          const inPromptIds = new Set(selPrimary.included.map((e) => e.id))
          const pinned = filtered.filter((e) => e.pinned)
          const longTerm = filtered.filter((e) => !e.pinned)
          return ok({
            agent: agentName,
            ...(tenant !== 'default' ? { tenant } : {}),
            ...(customerId ? { customer_id: customerId } : {}),
            ...(includeSpace ? { space: spaceId } : {}),
            pinned_chars_used: pinnedCharsUsed(primaryEntries),
            max_pinned_chars: cfg.maxPinnedChars,
            ...(selPrimary.omitted.length ? { omitted_pinned_count: selPrimary.omitted.length } : {}),
            pinned: pinned.slice(0, limit).map((e) => summarizeEntry(e, e.scope === primary.scope ? inPromptIds.has(e.id) : true)),
            long_term: longTerm.slice(0, limit).map((e) => summarizeEntry(e, false)),
            total: filtered.length,
          })
        }

        if (action === 'remember' || action === 'replace' || action === 'forget') {
          if (anonymous) {
            return ok({
              error:
                'Cannot save or modify persistent memory in an unidentified chat without a customer_id. Pass customer_id (or use an authenticated operator/scheduled run) to use persistent memory.',
            })
          }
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
              source: 'agent',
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
