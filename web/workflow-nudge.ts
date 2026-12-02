// Telling people when a workflow has enough feedback to improve: once
// what people said since its current version is enough to act on
// (FeedbackReadiness in ./workflow-feedback.ts), a nudge goes to the
// Inbox, the messaging app and the apps that run it (their callback
// addresses, and the agent's webhook), each of which the workflow can
// turn off. It names what people flagged and links to the workflow's
// Feedback tab, where the suggestions are made: nothing here calls a model
// or changes the workflow.
//
// One nudge per version: another only after it's closed (someone said
// "not now" or asked for suggestions) and three more signals came in, or
// someone asked it to remember something, or once a new version is
// published; and at most one a day per workflow.
import type { FeedbackReadiness, FeedbackSignal } from './workflow-feedback.js'

/** Where a workflow's nudges go; each on unless turned off. */
export interface NudgeChannels {
  inbox: boolean
  chat: boolean
  app: boolean
}

/** A workflow's latest nudge. */
export interface NudgeRecord {
  /** The version it was about. */
  version?: number
  sentAt: string
  /** Signals counted when it was sent. */
  signals: number
  /** Still waiting on a person: shown in the Inbox. */
  open: boolean
  /** Its message, in a line, for the Inbox. */
  summary: string
  /** When it was closed, and the signals counted then. */
  closedAt?: string
  closedSignals?: number
  /** Where it went. */
  sentTo: ('inbox' | 'chat' | 'app')[]
}

/** Every workflow's latest nudge, by "agent/workflowId". */
export type NudgeBook = Record<string, NudgeRecord>

export const nudgeKey = (agent: string, workflowId: string) => `${agent}/${workflowId}`

const DAY = 24 * 60 * 60 * 1000
/** Signals needed after a nudge was closed, before another for the same
 * version. */
export const MORE_AFTER_CLOSE = 3

/** Whether to send a nudge now. */
export function shouldNudge(readiness: FeedbackReadiness, last: NudgeRecord | undefined, version: number | undefined, now = Date.now()): boolean {
  if (!readiness.ready) return false
  if (!last) return true
  if (now - Date.parse(last.sentAt) < DAY) return false
  if (last.version !== version) return true
  if (last.open) return false
  // Asked to remember something since: that alone is enough.
  if (readiness.signals.some((s) => s.remember && s.at > (last.closedAt ?? last.sentAt))) return true
  return readiness.strong + readiness.weak >= (last.closedSignals ?? last.signals) + MORE_AFTER_CLOSE
}

/** Whether a nudge still waits on a person: open, and about the current
 * version. */
export function isOpen(record: NudgeRecord | undefined, version: number | undefined): boolean {
  return Boolean(record?.open && record.version === version)
}

/** The nudge closed: someone said not now, or asked for suggestions. */
export function closeNudge(record: NudgeRecord, signals: number, now = new Date()): NudgeRecord {
  return { ...record, open: false, closedAt: now.toISOString(), closedSignals: signals }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** What people flagged, in words: "2 actions changed, 1 result marked
 * needs work". */
export function flaggedText(signals: FeedbackSignal[]): string {
  const count = (kind: FeedbackSignal['kind']) => signals.filter((s) => s.kind === kind).length
  return [
    count('action_changed') && plural(count('action_changed'), 'action changed', 'actions changed') + ' before it ran',
    count('action_denied') && plural(count('action_denied'), 'action denied', 'actions denied'),
    count('result_needs_work') && plural(count('result_needs_work'), 'result marked needs work', 'results marked needs work'),
    count('result_changed') && plural(count('result_changed'), 'result changed before use', 'results changed before use'),
    count('note') && plural(count('note'), 'note', 'notes'),
    count('question_repeated') && plural(count('question_repeated'), 'question runs keep asking', 'questions runs keep asking'),
  ].filter(Boolean).join(', ')
}

/** The nudge's message: the workflow, what people flagged since its
 * version, the latest thing someone said, and where to review it. */
export function nudgeText(input: { title: string; version?: number; readiness: FeedbackReadiness; reviewUrl?: string }): { summary: string; text: string } {
  const since = input.version ? ` since v${input.version}` : ''
  // Asked to remember: that, in their words, first.
  const remembered = input.readiness.signals.find((s) => s.remember)
  if (remembered) {
    const what = remembered.note ? ` \u201c${remembered.note.length > 160 ? remembered.note.slice(0, 159) + '\u2026' : remembered.note}\u201d` : ' a corrected result'
    const review = input.reviewUrl ? `\n[Review suggested changes](${input.reviewUrl})` : '\nReview suggested changes on its Feedback tab.'
    return { summary: `Asked to remember for next time:${what}`, text: `*${input.title}*: someone asked it to remember for next time:${what}${review}` }
  }
  const said = input.readiness.signals.find((s) => s.note && s.kind !== 'question_repeated')?.note
  const summary = `Enough feedback to improve${since}: ${flaggedText(input.readiness.signals)}.`
  const quote = said ? ` “${said.length > 160 ? said.slice(0, 159) + '…' : said}”` : ''
  const review = input.reviewUrl ? `\n[Review suggested changes](${input.reviewUrl})` : '\nReview suggested changes on its Feedback tab.'
  return { summary: summary + quote, text: `*${input.title}* has enough feedback to improve${since}: ${flaggedText(input.readiness.signals)}.${quote}${review}` }
}

/** The signed JSON an app gets (event workflow.ready_to_improve). */
export function nudgePayload(input: { agent: string; workflowId: string; title: string; version?: number; readiness: FeedbackReadiness; reviewUrl?: string }): Record<string, unknown> {
  const { readiness: r } = input
  return {
    event: 'workflow.ready_to_improve',
    agent: input.agent,
    workflow_id: input.workflowId,
    workflow_title: input.title,
    ...(input.version ? { version: input.version } : {}),
    ...(r.since ? { since: r.since } : {}),
    readiness: { strong: r.strong, weak: r.weak, runs: r.runs },
    signals: r.signals.map((s) => ({ run_id: s.runId, kind: s.kind, strength: s.strength, at: s.at, ...(s.tool ? { tool: s.tool } : {}), ...(s.note ? { note: s.note } : {}), ...(s.remember ? { remember: true } : {}) })),
    ...(input.reviewUrl ? { review_url: input.reviewUrl } : {}),
    // POST with an API key: the suggested changes, as JSON. Nothing is saved.
    improve_path: `/agents/${encodeURIComponent(input.agent)}/workflows/${encodeURIComponent(input.workflowId)}/improve`,
  }
}
