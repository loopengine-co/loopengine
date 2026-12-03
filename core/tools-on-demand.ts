// Tools loaded when needed. An agent with many tools (apps add all theirs)
// would otherwise send every tool's full definition on every model call,
// even for "hi": slower, costlier, and the model picks the wrong tool more
// often. Past ON_DEMAND_THRESHOLD of its own tools, a call is sent only the
// built-in ones and use_tools, with a one-line index of the rest by app in
// the system prompt; use_tools loads the definitions a turn needs, and they
// stay for the rest of the turn. Tools the conversation already used come
// loaded. A workflow's run (RunAgentOptions.onlyTools) has its own short
// list and is never on demand.
import type { ToolSchema } from './agent-config.js'
import type { Message } from './run-agent.js'

/** More of its own tools than this: they're loaded when needed.
 * AgentConfig.toolsOnDemand overrides it (a number), or turns it off. */
export const ON_DEMAND_THRESHOLD = 20

export const USE_TOOLS = 'use_tools'

export const USE_TOOLS_SCHEMA: ToolSchema = {
  name: USE_TOOLS,
  description: "Loads tools to call. This agent's tools are listed by name in the system prompt; give the names you need in `names`, and they can be called straight after. Or give `query` to find tools by what they do.",
  input_schema: {
    type: 'object',
    properties: {
      names: { type: 'array', items: { type: 'string' }, description: 'Tool names from the list, exactly as written.' },
      query: { type: 'string', description: 'Words for what you need done, to find tools by name and description.' },
    },
  },
}

const MAX_SEARCH = 15

/** A tool's description in a line: its first sentence, cut at a word. */
function oneLine(text: string, max = 100): string {
  const first = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s/)[0] ?? ''
  return first.length <= max ? first : `${first.slice(0, max).replace(/\s+\S*$/, '')}…`
}

// The app or ability a tool's name says it's from: its first part, when
// another tool shares it (firecrawl_search, firecrawl_map); else "other".
function groupsOf(names: string[]): Map<string, string[]> {
  const prefix = (n: string) => n.split(/[_.-]/)[0]!.toLowerCase()
  const count = new Map<string, number>()
  for (const n of names) count.set(prefix(n), (count.get(prefix(n)) ?? 0) + 1)
  const groups = new Map<string, string[]>()
  for (const n of names) {
    const g = (count.get(prefix(n)) ?? 0) > 1 ? prefix(n) : 'other'
    groups.set(g, [...(groups.get(g) ?? []), n])
  }
  return new Map([...groups.entries()].sort(([a], [b]) => (a === 'other' ? 1 : b === 'other' ? -1 : a.localeCompare(b))))
}

export class OnDemandTools {
  /** Every tool that can be loaded, by name. */
  readonly all: Map<string, ToolSchema>
  readonly loaded = new Set<string>()

  constructor(tools: ToolSchema[]) {
    this.all = new Map(tools.map((t) => [t.name, t]))
  }

  /** For the system prompt: the tools by app, a line each. */
  index(): string {
    const lines = [...groupsOf([...this.all.keys()])].map(([g, names]) => `${g}: ${names.join(', ')}`)
    return `Tools to load: call ${USE_TOOLS} with the names you need (or a query), then call them. Load only what this request needs.\n${lines.join('\n')}`
  }

  /** Loads tools by name into `schemas` (sent with the next model call);
   * returns those it loaded and those it doesn't know. */
  load(names: string[], schemas: ToolSchema[]): { loaded: string[]; unknown: string[] } {
    const loaded: string[] = []
    const unknown: string[] = []
    for (const name of names) {
      const schema = this.all.get(name)
      if (!schema) { unknown.push(name); continue }
      if (!this.loaded.has(name)) {
        this.loaded.add(name)
        schemas.push(schema)
      }
      loaded.push(name)
    }
    return { loaded, unknown }
  }

  /** The tools a conversation already called, loaded before its next turn. */
  loadUsed(history: Message[], schemas: ToolSchema[]): string[] {
    const used = new Set<string>()
    for (const m of history) {
      if (typeof m.content === 'string') continue
      for (const b of m.content) if (b.type === 'tool_use' && b.name && this.all.has(b.name)) used.add(b.name)
    }
    return this.load([...used], schemas).loaded
  }

  /** Tools whose name or description has the query's words, best first. */
  search(query: string): ToolSchema[] {
    const words = query.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1)
    if (!words.length) return []
    return [...this.all.values()]
      .map((t) => {
        const text = `${t.name} ${t.description ?? ''}`.toLowerCase()
        return { t, score: words.filter((w) => text.includes(w)).length + (words.some((w) => t.name.toLowerCase().includes(w)) ? 1 : 0) }
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_SEARCH)
      .map((x) => x.t)
  }

  /** What a use_tools call gets back, its tools loaded into `schemas`. */
  answer(input: Record<string, unknown> | undefined, schemas: ToolSchema[]): { content: string; loaded: string[]; isError?: boolean } {
    const names = Array.isArray(input?.names) ? input!.names.filter((n): n is string => typeof n === 'string') : []
    const query = typeof input?.query === 'string' ? input.query.trim() : ''
    if (!names.length && !query) return { content: `Give the tool names to load in "names", or a "query" to find tools.`, loaded: [], isError: true }
    const parts: string[] = []
    const { loaded, unknown } = this.load(names, schemas)
    if (loaded.length) parts.push(`Loaded: ${loaded.join(', ')}. Call them now.`)
    if (unknown.length) {
      const near = unknown.flatMap((u) => this.search(u.replace(/[_.-]/g, ' ')).slice(0, 3).map((t) => t.name))
      parts.push(`Not tools of this agent: ${unknown.join(', ')}.${near.length ? ` Close: ${[...new Set(near)].join(', ')}.` : ''}`)
    }
    if (query) {
      const found = this.search(query)
      parts.push(found.length ? `Tools for "${query}" (load them by name):\n${found.map((t) => `- ${t.name}: ${oneLine(t.description ?? '')}`).join('\n')}` : `No tool matches "${query}".`)
    }
    return { content: parts.join('\n'), loaded, ...(!loaded.length && !query ? { isError: true } : {}) }
  }
}
