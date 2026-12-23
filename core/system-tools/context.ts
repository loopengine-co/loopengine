// Space Context tools available to agents at runtime.
//
// The space's description, "For every job here" rules, and app boundaries are
// injected directly into the agent's system prompt (core/run-agent.ts).
// Uploaded Space documents (policies, contracts, price lists, SOPs) can be
// large, so they are exposed on demand through `system_context_documents` —
// scoped to the agent's space and its Context Access level (Off / Standard / Full).
import type { AgentConfig, ToolDefinition } from '../agent-config.js'
import { getAgentSpace, matchesSpace } from '../spaces.js'
import { isSensitiveItem, scopeAllowsSensitive, scopeKinds } from '../context/access.js'
import { readDoc, readLibrary, searchLibrary } from '../context/library.js'

type Scope = Exclude<AgentConfig['context'], false | undefined>

export interface ContextToolsOptions {
  /** Only include `system_context_documents` when this space actually has
   * readable documents, or when the prompt / conversation explicitly names it.
   * Keeps agents in spaces without documents from paying for an unused schema. */
  activeOnly?: boolean
  /** Prompt / user message / workflow instructions text. */
  namedText?: string
  /** Tool names already used in the conversation or listed in onlyTools. */
  usedTools?: Set<string>
}

/** The words a list allows; undefined (or "*") = every tag. */
function kinds(list: string[] | undefined): Set<string> | undefined {
  if (!list || list.includes('*')) return undefined
  return scopeKinds(list)
}

export function createContextTools(agentName: string, scope: Scope = {}, options: ContextToolsOptions = {}): ToolDefinition[] {
  const readable = kinds(scope.read)
  const allowSensitive = scopeAllowsSensitive(scope)
  const agentSpace = () => getAgentSpace(agentName)
  const ok = (value: unknown) => JSON.stringify(value)

  const documentsTool: ToolDefinition = {
    name: 'system_context_documents',
    untrusted: true,
    description:
      "This space's uploaded documents: policies, contracts, price lists, briefs and SOPs. Without arguments: list the documents you can read. " +
      'With query: find documents holding every word, with matching passages and where each starts. With id: read the text from at (a passage\'s start), in parts. ' +
      'Quote what a document says; never guess a term it does not state.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words to find, e.g. "refund" or "notice period"' },
        id: { type: 'string', description: 'A document to read (doc_…)' },
        at: { type: 'number', description: 'Where to start reading (from a passage or the last part\'s next)' },
      },
    },
    execute: async (input) => {
      const sp = agentSpace()
      const q = input as { query?: unknown; id?: unknown; at?: unknown }
      const docs = readLibrary().filter((d) => matchesSpace(d.space, sp) && (allowSensitive || !isSensitiveItem(d.sensitive, d.tag)) && (!readable || readable.has(d.tag)))
      if (typeof q.id === 'string' && q.id) {
        const doc = docs.find((d) => d.id === q.id)
        if (!doc) return ok({ error: `no document ${q.id} that you can read; call system_context_documents without arguments for the list` })
        return ok({ id: doc.id, title: doc.title, ...readDoc(doc.id, Number(q.at) || 0) })
      }
      if (typeof q.query === 'string' && q.query.trim()) {
        const hits = searchLibrary(q.query, readable ? new Set(docs.map((d) => d.tag)) : undefined, 10, allowSensitive, sp)
        return ok(hits.length ? { hits } : { hits: [], hint: 'No document holds all those words; try fewer.' })
      }
      const list = docs.map(({ createdAt: _c, tag: _t, ...d }) => d)
      return ok(list.length ? { documents: list } : { documents: [], hint: 'No documents yet: a person uploads them on the Context page.' })
    },
  }

  if (!options.activeOnly) return [documentsTool]

  const canReadAny = !readable || readable.size > 0
  if (!canReadAny) return []

  const requested = (...names: string[]) =>
    names.some(
      (name) =>
        Boolean(options.usedTools?.has(name)) ||
        (Boolean(options.namedText) && new RegExp(`(^|[^A-Za-z0-9_])${name}([^A-Za-z0-9_]|$)`).test(options.namedText!)),
    )

  const sp = agentSpace()
  const docs = readLibrary().filter((d) => matchesSpace(d.space, sp) && (allowSensitive || !isSensitiveItem(d.sensitive, d.tag)) && (!readable || readable.has(d.tag)))
  if (docs.length > 0 || (requested('system_context_documents', 'system_context_library', 'system_library') && (!readable || readable.has('documents')))) {
    return [documentsTool]
  }
  return []
}
