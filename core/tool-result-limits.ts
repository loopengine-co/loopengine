// How much of a tool's result goes to the model. A result is capped as it
// comes in (capToolResult): one large web page or JSON reply can't fill the
// context on its own. And when a call still comes back "prompt too long"
// with no earlier history to compact (a workflow run, or any first turn),
// the run's own tool results are shortened (shrinkToolResults), older turns
// first, so the retry isn't the same request that just failed.
import type { Message } from './run-agent.js'

/** About 10,000 tokens: enough for a long page or a big list, with room
 * for several in one turn. AgentConfig.maxToolResultChars overrides it. */
export const MAX_TOOL_RESULT_CHARS = 40_000

/** The start of a tool's result, up to `max` characters, and a note saying
 * how much was cut and what to do about it. Text within the limit is
 * returned as it is. */
export function capToolResult(text: string, max = MAX_TOOL_RESULT_CHARS, why = 'too long to show in full'): string {
  if (text.length <= max) return text
  const cut = text.length - max
  return `${text.slice(0, max)}\n[…cut: ${cut.toLocaleString('en-US')} more characters, ${why}. If you need what's missing, ask the tool for less at a time: a page, a section, fewer rows or fields.]`
}

// How much of a result is its own text: a result already cut is measured
// up to its note, so it isn't cut again to the same length.
const CUT_NOTE = '\n[\u2026cut: '
function keptLength(text: string): number {
  const at = text.lastIndexOf(CUT_NOTE)
  return at >= 0 ? at : text.length
}

/** Shortens the tool results in `messages` to `max` characters each, but
 * not in the last `keepLast` messages (the latest turn, kept whole).
 * Changes the messages in place; returns how many results it shortened. */
export function shrinkToolResults(messages: Message[], options: { keepLast: number; max: number }): number {
  let shrunk = 0
  const until = Math.max(0, messages.length - options.keepLast)
  for (let i = 0; i < until; i++) {
    const m = messages[i]!
    if (typeof m.content === 'string') continue
    let changed = false
    const content = m.content.map((b) => {
      if (b.type !== 'tool_result' || typeof b.content !== 'string' || keptLength(b.content) <= options.max) return b
      changed = true
      shrunk++
      return { ...b, content: capToolResult(b.content.slice(0, keptLength(b.content)), options.max, 'shortened to fit the conversation') }
    })
    if (changed) messages[i] = { ...m, content }
  }
  return shrunk
}

/** When there's nothing older to compact: shorten this run's own tool
 * results in stages, earlier turns first, then the latest one too, each
 * stage only if the one before changed nothing. Returns how many it
 * shortened (0: nothing left to shorten). */
export function shrinkRunToolResults(messages: Message[]): number {
  const stages = [
    { keepLast: 2, max: 4_000 },
    { keepLast: 0, max: 8_000 },
    { keepLast: 0, max: 2_000 },
  ]
  for (const stage of stages) {
    const n = shrinkToolResults(messages, stage)
    if (n) return n
  }
  return 0
}
