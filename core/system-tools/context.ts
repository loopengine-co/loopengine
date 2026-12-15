// The two tools every agent gets for the workspace's shared context
// (core/context-store.ts): write a note, and search the notes. Bound to
// the calling agent: its notes carry its name as their source, and it
// reads and writes only the kinds its config allows (AgentConfig.context).
import type { AgentConfig, ToolDefinition } from '../agent-config.js'
import { addNote, ContextError, searchNotes } from '../context-store.js'

type Scope = Exclude<AgentConfig['context'], false | undefined>

/** The kinds a list allows; undefined (or "*") = every kind. */
function kinds(list: string[] | undefined): Set<string> | undefined {
  if (!list || list.includes('*')) return undefined
  return new Set(list.map((k) => k.trim().toLowerCase()))
}

export function createContextTools(agentName: string, scope: Scope = {}): ToolDefinition[] {
  const readable = kinds(scope.read)
  const writable = kinds(scope.write)
  const listed = (s: Set<string> | undefined) => (s ? [...s].join(', ') : 'any')
  const ok = (value: unknown) => JSON.stringify(value)
  const fail = (err: unknown) => {
    if (err instanceof ContextError) return JSON.stringify({ error: err.message })
    throw err
  }
  return [
    {
      name: 'system_context_note',
      description:
        "Add a note to the workspace's shared context, which every agent and the people in this workspace can read. " +
        'A note is one short, dated fact or summary (under 1000 characters), not raw data: e.g. kind "metrics", "420 visits; top referrer x.com; 2 sign-ups (1 from hn)". ' +
        'Tag what it is about (about: ["campaign:hn-launch", "release:0.5.84"]) so it can be found and linked later. ' +
        `Kinds you may write: ${listed(writable)}. Never include personal details (names, emails) of customers or users.`,
      input_schema: {
        type: 'object',
        properties: {
          kind: { type: 'string', description: 'A short lowercase word: metrics, release, posted, feedback, decision…' },
          text: { type: 'string', description: 'The note: one fact or summary, with numbers where there are some.' },
          about: { type: 'array', items: { type: 'string' }, description: 'Tags like "campaign:hn-launch", "release:0.5.84", "channel:x" (up to 10).' },
          date: { type: 'string', description: 'The day it is about, YYYY-MM-DD (default: today in the workspace).' },
          link: { type: 'string', description: 'Where the detail is (http/https URL), optional.' },
        },
        required: ['kind', 'text'],
      },
      execute: async (input) => {
        try {
          const kind = String((input as { kind?: unknown }).kind ?? '').trim().toLowerCase()
          if (writable && !writable.has(kind)) throw new ContextError(`this agent may write only these kinds: ${listed(writable)}`)
          return ok({ added: addNote(input as Record<string, unknown> as never, agentName) })
        } catch (err) {
          return fail(err)
        }
      },
    },
    {
      name: 'system_context_search',
      description:
        "Search the workspace's shared context: dated notes written by agents (and people) about what happened — numbers, releases, posts, feedback, finished runs. " +
        'Use it before reporting or deciding, to compare with earlier days and see what others noted. Newest first. ' +
        `Kinds you can read: ${listed(readable)}.`,
      input_schema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Words that must all appear in the note or its tags.' },
          kind: { type: 'string', description: 'Only notes of this kind.' },
          about: { type: 'string', description: 'Only notes with this tag, or tags starting with it when it ends in ":" (e.g. "campaign:").' },
          from: { type: 'string', description: 'From this day, YYYY-MM-DD.' },
          to: { type: 'string', description: 'Up to this day, YYYY-MM-DD.' },
          limit: { type: 'number', description: 'How many (default 20, at most 100).' },
        },
      },
      execute: async (input) => {
        const q = input as Record<string, unknown>
        const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
        const notes = searchNotes({ query: str(q.query), kind: str(q.kind), about: str(q.about), from: str(q.from), to: str(q.to), limit: Number(q.limit) || undefined }, readable)
        return ok({ count: notes.length, notes })
      },
    },
  ]
}
