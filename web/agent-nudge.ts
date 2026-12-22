// Telling people a workflow has a tested draft to publish: once what
// people said about its current version is worth acting on
// (FeedbackReadiness in ./workflow-feedback.ts), the server suggests
// changes, puts them in the draft, adds the runs behind them as eval cases
// and evaluates the draft (PreparedAgentDraft), then a nudge says how it did:
// to the Inbox, the messaging app and the apps that run it (their
// callback addresses, and the agent's webhook), each of which the
// workflow can turn off. A person still publishes it.
//
// One attempt per version: another only after it's closed (someone said
// "not now" or asked for suggestions, or it came to nothing) and three
// more signals came in, or someone asked it to remember something, or
// once a new version is published; and at most one a day per workflow.
import type { FeedbackReadiness, FeedbackSignal } from './agent-feedback.js'

/** Where a workflow's nudges go; each on unless turned off. */
export interface AgentNudgeChannels {
  inbox: boolean
  chat: boolean
  app: boolean
}

/** A draft prepared once a workflow is worth improving: its prompt
 * changed from the feedback, the runs behind it added as eval cases, and
 * evaluated against the published version. `passed`: better on some
 * case, worse on none; `failed`: worse or mixed somewhere, or better on
 * none; `untested`: no cases to test it on; `no_change`: the feedback
 * didn't call for a change; `error`: it couldn't be made (no model to
 * suggest or judge with, or a failure). A person still publishes it. */
export interface PreparedAgentDraft {
  state: 'passed' | 'failed' | 'untested' | 'no_change' | 'error'
  version?: number
  changes: string[]
  /** Questions only a person can answer. */
  open: string[]
  better: number
  same: number
  worse: number
  mixed: number
  total: number
  /** The cases from the runs it learned from, and how many came out better. */
  flagged: number
  flaggedBetter: number
}

/** A workflow's latest nudge. */
export interface AgentNudgeRecord {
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
  /** The draft prepared first, if one was. */
  prepared?: PreparedAgentDraft
  /** "regressed": not a nudge to improve, but a Self-Improve version
   * that got worse (web/workflow-health.ts), with the one to restore. */
  kind?: 'regressed'
}

/** Every workflow's latest nudge, by "agent/workflowId". */
export type AgentNudgeBook = Record<string, AgentNudgeRecord>

export const agentNudgeKey = (agent: string, workflowId: string) => `${agent}/${workflowId}`

const DAY = 24 * 60 * 60 * 1000
/** Signals needed after a nudge was closed, before another for the same
 * version. */
export const MORE_AFTER_CLOSE = 3

export const WEEK = 7 * DAY

/** Whether to send a nudge now: at most once a day (Auto-improve
 * continuously), or `every` (a week, weekly). */
export function shouldNudgeAgent(readiness: FeedbackReadiness, last: AgentNudgeRecord | undefined, version: number | undefined, now = Date.now(), every = DAY): boolean {
  if (!readiness.ready) return false
  if (!last) return true
  if (now - Date.parse(last.sentAt) < every) return false
  if (last.version !== version) return true
  if (last.open) return false
  // Asked to remember something since: that alone is enough.
  if (readiness.signals.some((s) => s.remember && s.at > (last.closedAt ?? last.sentAt))) return true
  return readiness.strong + readiness.weak >= (last.closedSignals ?? last.signals) + MORE_AFTER_CLOSE
}

/** Whether a nudge still waits on a person: open, and about the current
 * version. */
export function isAgentNudgeOpen(record: AgentNudgeRecord | undefined, version: number | undefined): boolean {
  return Boolean(record?.open && record.version === version)
}

/** The nudge closed: someone said not now, or asked for suggestions. */
export function closeAgentNudge(record: AgentNudgeRecord, signals: number, now = new Date()): AgentNudgeRecord {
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
export function agentNudgeText(input: { title: string; version?: number; readiness: FeedbackReadiness; reviewUrl?: string }): { summary: string; text: string } {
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

/** Whether a prepared draft may be published without a person: it passed
 * (better somewhere, worse nowhere), leaves no question only a person can
 * answer, is better on the flagged runs it came from, was also tested on
 * at least AUTO_PUBLISH_OTHER_CASES other cases, and changes only the
 * instructions and/or on-demand skills (never its tools, inputs, model,
 * triggers, messages or the agent's approval rules, which aren't part of
 * a draft). */
export const AUTO_PUBLISH_OTHER_CASES = 2
export function autoPublishableAgentDraft(prepared: PreparedAgentDraft, changes: string[]): string | undefined {
  if (prepared.state !== 'passed') return 'it did not pass its evaluation'
  if (prepared.open.length) return 'it has questions only a person can answer'
  if (!prepared.flagged || prepared.flaggedBetter * 2 < prepared.flagged) return 'it is not better on the flagged runs'
  if (prepared.total - prepared.flagged < AUTO_PUBLISH_OTHER_CASES) return `it was evaluated on fewer than ${AUTO_PUBLISH_OTHER_CASES} other cases`
  if (prepared.worse || prepared.mixed) return 'it does worse on a case'
  if (changes.some((c) => c !== 'instructions' && !c.startsWith('skill:'))) return 'it changes more than the instructions'
  return undefined
}

/** The nudge for a prepared draft: how it did, and where to review it. */
export function preparedAgentDraftText(input: { title: string; version?: number; prepared: PreparedAgentDraft; reviewUrl?: string }): { summary: string; text: string } {
  const p = input.prepared
  const since = input.version ? ` since v${input.version}` : ''
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
  const link = (label: string) => (input.reviewUrl ? `\n[${label}](${input.reviewUrl})` : '')
  const open = p.open.length ? ` Only you can answer: ${p.open.join(' ')}` : ''
  const changed = p.changes.length ? ` It ${p.changes.length === 1 ? 'changes one thing' : `makes ${p.changes.length} changes`}: ${p.changes.slice(0, 2).join('; ')}${p.changes.length > 2 ? '…' : ''}.` : ''
  if (p.state === 'passed') {
    const flagged = p.flagged ? `better on ${p.flaggedBetter} of ${plural(p.flagged, 'flagged run')}, ` : `better on ${plural(p.better, 'case')}, `
    const summary = `Draft ready from feedback${since}: ${flagged}worse on none of ${plural(p.total, 'eval case')}.${changed}`
    return { summary: summary + open, text: `*${input.title}*: ${summary.charAt(0).toLowerCase() + summary.slice(1)}${open}${link('Review and publish')}` }
  }
  if (p.state === 'failed') {
    const how = p.worse + p.mixed ? `worse on ${p.worse + p.mixed} of ${plural(p.total, 'eval case')}` : `no better on any of ${plural(p.total, 'eval case')}`
    const summary = `A draft from feedback${since} isn't ready: ${how}.${changed}`
    return { summary: summary + open, text: `*${input.title}*: ${summary.charAt(0).toLowerCase() + summary.slice(1)}${open}${link('Review the feedback')}` }
  }
  const summary = `Draft ready from feedback${since}, not evaluated: it has no eval cases to evaluate it on.${changed}`
  return { summary: summary + open, text: `*${input.title}*: ${summary.charAt(0).toLowerCase() + summary.slice(1)}${open}${link('Review it')}` }
}

/** The signed JSON an app gets (event workflow.ready_to_improve). */
export function agentNudgePayload(input: { agent: string; workflowId: string; title: string; version?: number; readiness: FeedbackReadiness; reviewUrl?: string }): Record<string, unknown> {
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
