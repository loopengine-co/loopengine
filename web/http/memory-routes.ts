// HTTP routes for Agent & Space persistent Memory:
// - GET    /agents/:name/memory                List agent's memory entries, partitioned customer/tenant entries, config, pinned char budget, and Space memory
// - POST   /agents/:name/memory                Add/upsert an agent memory entry { content, key?, pinned?, tags? }
// - PUT    /agents/:name/memory/settings       Update agent memory config { enabled?, maxPinnedChars?, spaceRead?, spaceWrite?, allowUntrustedWrites? }
// - PATCH  /agents/:name/memory/:id            Update an agent (or customer/tenant partition) memory entry { content?, pinned?, tags? }
// - DELETE /agents/:name/memory/:id            Delete one agent (or customer/tenant partition) memory entry
// - DELETE /agents/:name/memory                Clear all memory entries for this agent (across all partitions)
//
// - GET    /context/memory?space=              List Space shared memory entries
// - POST   /context/memory                     Add/upsert a Space memory entry { space?, content, key?, pinned?, tags? }
// - PATCH  /context/memory/:id                 Update a Space memory entry { space?, content?, pinned?, tags? }
// - DELETE /context/memory/:id?space=          Delete one Space memory entry
// - POST   /context/memory/:id/promote         Promote a Space memory entry into Shared rules for this space
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AgentConfig, AgentMemoryConfig } from '../../core/agent-config.js'
import { readScope, writeScopeRules } from '../../core/context/space-scope.js'
import {
  DEFAULT_SPACE_MAX_PINNED_CHARS,
  MemoryError,
  agentMemoryOwner,
  clampMaxPinnedChars,
  clearAllAgentMemories,
  clearOwnerMemories,
  forgetMemory,
  getMemoryStore,
  parseMemoryOwnerMeta,
  pinnedCharsUsed,
  rememberMemory,
  replaceMemory,
  resolveMemoryConfig,
  selectPinnedEntriesWithinBudget,
  type MemoryEntry,
} from '../../core/memory.js'
import { getAgentSpace, normalizeSpaceId } from '../../core/spaces.js'
import { AgentEditNotSupportedError, AgentFileNotFoundError, editAgentFile } from '../agent-file-admin.js'
import { queryParams, sendJson, type ReadJsonBodyFn } from './respond.js'

const SPACE_MAX_RULES = 20
const SPACE_MAX_RULE_CHARS = 300

export interface MemoryRoutesDeps {
  readJsonBody: ReadJsonBodyFn
  getEntry: (name: string) => { config: AgentConfig } | undefined
  updateAgent: (name: string, patch: { config: Partial<AgentConfig> }) => void
  changedBy?: (req: IncomingMessage) => string | undefined
}

export interface MemoryRoutes {
  handle(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean>
}

export function createMemoryRoutes(deps: MemoryRoutesDeps): MemoryRoutes {
  const noStore = { noStore: true }

  const annotateEntries = (entries: MemoryEntry[], maxPinnedChars: number) => {
    const sel = selectPinnedEntriesWithinBudget(entries, maxPinnedChars)
    const inPromptIds = new Set(sel.included.map((e) => e.id))
    return {
      entries: entries.map((e) => ({
        ...e,
        inPrompt: e.pinned ? inPromptIds.has(e.id) : false,
      })),
      omittedPinnedCount: sel.omitted.length,
    }
  }

  const agentMemoryPayload = (agentName: string, config: AgentConfig) => {
    const resolved = resolveMemoryConfig(config)
    const space = getAgentSpace(agentName)
    const store = getMemoryStore()
    const baseOwner = agentMemoryOwner(agentName, 'default')
    const baseEntries = store.list('agent', baseOwner)
    const { entries, omittedPinnedCount } = annotateEntries(baseEntries, resolved.maxPinnedChars)
    const pinnedChars = pinnedCharsUsed(baseEntries)
    const partitionedEntries = store
      .listForAgentAllPartitions(agentName)
      .filter((e) => !(e.scope === 'agent' && e.owner === baseOwner))
      .map((e) => ({
        ...e,
        ...parseMemoryOwnerMeta(e.scope, e.owner),
      }))
    const spaceEntries = resolved.spaceRead ? store.list('space', space, { pinnedOnly: true }) : []
    return {
      agent: agentName,
      space,
      contextEnabled: config.context !== false,
      config: resolved,
      pinnedChars,
      maxPinnedChars: resolved.maxPinnedChars,
      overBudget: pinnedChars > resolved.maxPinnedChars,
      omittedPinnedCount,
      entries,
      partitionedEntries,
      spaceEntries,
    }
  }

  const spaceMemoryPayload = (space?: string) => {
    const id = normalizeSpaceId(space)
    const raw = getMemoryStore().list('space', id)
    const { entries, omittedPinnedCount } = annotateEntries(raw, DEFAULT_SPACE_MAX_PINNED_CHARS)
    const pinnedChars = pinnedCharsUsed(raw)
    return {
      space: id,
      pinnedChars,
      maxPinnedChars: DEFAULT_SPACE_MAX_PINNED_CHARS,
      overBudget: pinnedChars > DEFAULT_SPACE_MAX_PINNED_CHARS,
      omittedPinnedCount,
      entries,
    }
  }

  return {
    async handle(req, res, pathname): Promise<boolean> {
      const by = deps.changedBy?.(req)

      // ---------- Agent memory settings ----------
      const settingsMatch = pathname.match(/^\/agents\/([^/]+)\/memory\/settings$/)
      if (settingsMatch && req.method === 'PUT') {
        const agentName = decodeURIComponent(settingsMatch[1]!)
        const entry = deps.getEntry(agentName)
        if (!entry) {
          sendJson(res, 404, { error: `Agent "${agentName}" not found` }, noStore)
          return true
        }
        try {
          const body = await deps.readJsonBody(req)
          const current = resolveMemoryConfig(entry.config)
          const enabled = typeof body.enabled === 'boolean' ? body.enabled : current.enabled
          const maxPinnedChars =
            body.maxPinnedChars !== undefined ? clampMaxPinnedChars(body.maxPinnedChars) : current.maxPinnedChars
          const spaceRead = typeof body.spaceRead === 'boolean' ? body.spaceRead : current.spaceRead
          const spaceWrite = typeof body.spaceWrite === 'boolean' ? body.spaceWrite : current.spaceWrite
          const allowUntrustedWrites =
            typeof body.allowUntrustedWrites === 'boolean' ? body.allowUntrustedWrites : current.allowUntrustedWrites
          // Always persist the full object (even when enabled: false) so toggling
          // Memory off and back on never wipes maxPinnedChars or spaceRead/spaceWrite.
          const nextMemory: AgentMemoryConfig = {
            enabled,
            maxPinnedChars,
            spaceRead,
            spaceWrite,
            ...(allowUntrustedWrites ? { allowUntrustedWrites: true } : {}),
          }
          editAgentFile(agentName, { memory: nextMemory })
          deps.updateAgent(agentName, { config: { memory: nextMemory } })
          const live = deps.getEntry(agentName)?.config ?? { ...entry.config, memory: nextMemory }
          sendJson(res, 200, { ok: true, ...agentMemoryPayload(agentName, live) }, noStore)
        } catch (err) {
          const status =
            err instanceof AgentEditNotSupportedError || err instanceof MemoryError
              ? 400
              : err instanceof AgentFileNotFoundError
                ? 404
                : 500
          sendJson(res, status, { error: err instanceof Error ? err.message : String(err) }, noStore)
        }
        return true
      }

      // ---------- Single agent memory entry (including customer/tenant partitions belonging to this agent) ----------
      const agentEntryMatch = pathname.match(/^\/agents\/([^/]+)\/memory\/([^/]+)$/)
      if (agentEntryMatch) {
        const agentName = decodeURIComponent(agentEntryMatch[1]!)
        const id = decodeURIComponent(agentEntryMatch[2]!)
        const entry = deps.getEntry(agentName)
        if (!entry) {
          sendJson(res, 404, { error: `Agent "${agentName}" not found` }, noStore)
          return true
        }
        const resolved = resolveMemoryConfig(entry.config)
        const existing = getMemoryStore().get(id)
        const existingMeta = existing ? parseMemoryOwnerMeta(existing.scope, existing.owner) : undefined
        const ownsEntry = Boolean(existing && existing.scope !== 'space' && existingMeta?.agent === agentName)

        if (req.method === 'PATCH') {
          if (!ownsEntry || !existing) {
            sendJson(res, 404, { error: `Memory "${id}" not found` }, noStore)
            return true
          }
          try {
            const body = await deps.readJsonBody(req)
            const out = replaceMemory({
              scope: existing.scope,
              owner: existing.owner,
              id,
              ...(body.content !== undefined ? { content: body.content } : {}),
              ...(typeof body.pinned === 'boolean' ? { pinned: body.pinned } : {}),
              ...(body.tags !== undefined ? { tags: body.tags } : {}),
              source: 'human',
              maxPinnedChars: resolved.maxPinnedChars,
              auditAgent: agentName,
              by,
            })
            sendJson(res, 200, { ok: true, entry: out.entry, ...agentMemoryPayload(agentName, entry.config) }, noStore)
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err)
            const status = err instanceof MemoryError ? (/No matching memory/i.test(msg) ? 404 : 400) : 500
            sendJson(res, status, { error: msg }, noStore)
          }
          return true
        }
        if (req.method === 'DELETE') {
          if (!ownsEntry || !existing) {
            sendJson(res, 404, { error: `Memory "${id}" not found` }, noStore)
            return true
          }
          const out = forgetMemory({ scope: existing.scope, owner: existing.owner, id, source: 'human', auditAgent: agentName, by })
          if (!out.deleted) {
            sendJson(res, 404, { error: `Memory "${id}" not found` }, noStore)
            return true
          }
          sendJson(res, 200, { ok: true, deleted: true, ...agentMemoryPayload(agentName, entry.config) }, noStore)
          return true
        }
        return false
      }

      // ---------- Agent memory collection ----------
      const agentMemMatch = pathname.match(/^\/agents\/([^/]+)\/memory$/)
      if (agentMemMatch) {
        const agentName = decodeURIComponent(agentMemMatch[1]!)
        const entry = deps.getEntry(agentName)
        if (!entry) {
          sendJson(res, 404, { error: `Agent "${agentName}" not found` }, noStore)
          return true
        }
        if (req.method === 'GET') {
          sendJson(res, 200, agentMemoryPayload(agentName, entry.config), noStore)
          return true
        }
        if (req.method === 'POST') {
          try {
            const body = await deps.readJsonBody(req)
            const resolved = resolveMemoryConfig(entry.config)
            const out = rememberMemory({
              scope: 'agent',
              owner: agentMemoryOwner(agentName, 'default'),
              content: body.content,
              key: body.key,
              ...(typeof body.pinned === 'boolean' ? { pinned: body.pinned } : {}),
              ...(body.tags !== undefined ? { tags: body.tags } : {}),
              source: 'human',
              maxPinnedChars: resolved.maxPinnedChars,
              auditAgent: agentName,
              by,
            })
            sendJson(res, out.created ? 201 : 200, { ok: true, entry: out.entry, created: out.created, ...agentMemoryPayload(agentName, entry.config) }, noStore)
          } catch (err) {
            const status = err instanceof MemoryError ? 400 : 500
            sendJson(res, status, { error: err instanceof Error ? err.message : String(err) }, noStore)
          }
          return true
        }
        if (req.method === 'DELETE') {
          const cleared = clearAllAgentMemories(agentName, { by })
          sendJson(res, 200, { ok: true, cleared, ...agentMemoryPayload(agentName, entry.config) }, noStore)
          return true
        }
        return false
      }

      // ---------- Space memory: promote to Shared Rule ----------
      const promoteMatch = pathname.match(/^\/context\/memory\/([^/]+)\/promote$/)
      if (promoteMatch && req.method === 'POST') {
        const id = decodeURIComponent(promoteMatch[1]!)
        const q = queryParams(req)
        const body = await deps.readJsonBody(req).catch(() => ({} as Record<string, unknown>))
        const space = normalizeSpaceId(typeof body.space === 'string' ? body.space : q.get('space') ?? undefined)
        const item = getMemoryStore().get(id)
        if (!item || item.scope !== 'space' || item.owner !== space) {
          sendJson(res, 404, { error: `Space memory "${id}" not found` }, noStore)
          return true
        }
        const ruleText = item.content.trim()
        if (ruleText.length > SPACE_MAX_RULE_CHARS) {
          sendJson(
            res,
            400,
            {
              error: `Shared rules have a ${SPACE_MAX_RULE_CHARS}-character limit (this memory is ${ruleText.length} chars). Shorten it before promoting it to a rule.`,
            },
            noStore,
          )
          return true
        }
        const currentRules = readScope(space).rules
        const alreadyRule = currentRules.includes(ruleText)
        if (!alreadyRule && currentRules.length >= SPACE_MAX_RULES) {
          sendJson(
            res,
            400,
            {
              error: `This space already has the maximum of ${SPACE_MAX_RULES} shared rules. Remove an existing rule before promoting another memory.`,
            },
            noStore,
          )
          return true
        }
        const nextRules = alreadyRule ? currentRules : [...currentRules, ruleText]
        const updatedScope = writeScopeRules(space, nextRules)
        if (!updatedScope.rules.includes(ruleText)) {
          sendJson(res, 400, { error: 'Could not add this memory to shared rules; it was kept as a memory.' }, noStore)
          return true
        }
        forgetMemory({ scope: 'space', owner: space, id, source: 'human', auditAgent: `space:${space}`, by })
        sendJson(res, 200, { ok: true, rules: updatedScope.rules, ...spaceMemoryPayload(space) }, noStore)
        return true
      }

      // ---------- Single Space memory entry ----------
      const spaceEntryMatch = pathname.match(/^\/context\/memory\/([^/]+)$/)
      if (spaceEntryMatch) {
        const id = decodeURIComponent(spaceEntryMatch[1]!)
        const q = queryParams(req)
        if (req.method === 'PATCH') {
          try {
            const body = await deps.readJsonBody(req)
            const space = normalizeSpaceId(typeof body.space === 'string' ? body.space : q.get('space') ?? undefined)
            const out = replaceMemory({
              scope: 'space',
              owner: space,
              id,
              ...(body.content !== undefined ? { content: body.content } : {}),
              ...(typeof body.pinned === 'boolean' ? { pinned: body.pinned } : {}),
              ...(body.tags !== undefined ? { tags: body.tags } : {}),
              source: 'human',
              maxPinnedChars: DEFAULT_SPACE_MAX_PINNED_CHARS,
              auditAgent: `space:${space}`,
              by,
            })
            sendJson(res, 200, { ok: true, entry: out.entry, ...spaceMemoryPayload(space) }, noStore)
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err)
            const status = err instanceof MemoryError ? (/No matching memory/i.test(msg) ? 404 : 400) : 500
            sendJson(res, status, { error: msg }, noStore)
          }
          return true
        }
        if (req.method === 'DELETE') {
          const space = normalizeSpaceId(q.get('space') ?? undefined)
          const out = forgetMemory({ scope: 'space', owner: space, id, source: 'human', auditAgent: `space:${space}`, by })
          if (!out.deleted) {
            sendJson(res, 404, { error: `Space memory "${id}" not found` }, noStore)
            return true
          }
          sendJson(res, 200, { ok: true, deleted: true, ...spaceMemoryPayload(space) }, noStore)
          return true
        }
        return false
      }

      // ---------- Space memory collection ----------
      if (pathname === '/context/memory') {
        const q = queryParams(req)
        if (req.method === 'GET') {
          sendJson(res, 200, spaceMemoryPayload(q.get('space') ?? undefined), noStore)
          return true
        }
        if (req.method === 'POST') {
          try {
            const body = await deps.readJsonBody(req)
            const space = normalizeSpaceId(typeof body.space === 'string' ? body.space : q.get('space') ?? undefined)
            const out = rememberMemory({
              scope: 'space',
              owner: space,
              content: body.content,
              key: body.key,
              ...(typeof body.pinned === 'boolean' ? { pinned: body.pinned } : {}),
              ...(body.tags !== undefined ? { tags: body.tags } : {}),
              source: 'human',
              maxPinnedChars: DEFAULT_SPACE_MAX_PINNED_CHARS,
              auditAgent: `space:${space}`,
              by,
            })
            sendJson(res, out.created ? 201 : 200, { ok: true, entry: out.entry, created: out.created, ...spaceMemoryPayload(space) }, noStore)
          } catch (err) {
            const status = err instanceof MemoryError ? 400 : 500
            sendJson(res, status, { error: err instanceof Error ? err.message : String(err) }, noStore)
          }
          return true
        }
        if (req.method === 'DELETE') {
          const space = normalizeSpaceId(q.get('space') ?? undefined)
          const cleared = clearOwnerMemories({ scope: 'space', owner: space, auditAgent: `space:${space}`, by })
          sendJson(res, 200, { ok: true, cleared, ...spaceMemoryPayload(space) }, noStore)
          return true
        }
        return false
      }

      return false
    },
  }
}
