// A note in the shared context each time a scheduled task or a workflow
// run finishes (core/context/notes.ts), so every workspace has context
// without anyone writing it: what ran, whether it worked, and its output
// (up to MAX_TEXT characters, with a link to the full run when available).
//
// Run notes inherit sensitivity 1-to-1 from the agent that ran the workflow:
// - Off agent:                no run note written (isolated from Context)
// - Standard agent:           Standard run note
// - Full (+ Sensitive) agent: Sensitive run note (never leaks down to Standard)
import type { AgentConfig } from '../agent-config.js'
import { getAgentSpace } from '../spaces.js'
import { effectiveContextScope, scopeAllowsSensitive } from './access.js'
import { addNote, MAX_TEXT, type ContextNote } from './notes.js'

const MAX_NAME = 120
const NO_OP_RESULT = /^(?:nothing\s+new(?:\s+to\s+(?:do|report|send|update|act\s+on))?|nothing\s+to\s+(?:do|report|send|update|act\s+on)|no\s+(?:new\s+)?(?:items?|updates?|changes?|emails?|tickets?|issues?|actions?|alerts?)(?:\s+(?:found|needed|required|to\s+report))?|all\s+(?:clear|caught\s+up))(?:\s+(?:today|yet|right\s+now|this\s+\w+))?[\s.!]*$/i

/** Returns true when a successful run explicitly reported nothing to do,
 * so routine no-op polls don't bury useful facts in Context. */
export function isNoOpRunResult(text: string): boolean {
  return Boolean(text && text.length <= 100 && NO_OP_RESULT.test(text))
}

function cleanText(text: string | null | undefined): string {
  return (text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function clipText(text: string, max: number): string {
  if (max <= 0) return ''
  if (text.length <= max) return text
  if (max === 1) return '…'
  const slice = text.slice(0, max - 1)
  const floor = Math.floor((max - 1) * 0.7)
  const breakAt = Math.max(slice.lastIndexOf('\n'), slice.lastIndexOf(' '))
  const trimmed = (breakAt >= floor ? slice.slice(0, breakAt) : slice).trimEnd()
  return `${trimmed || slice.trimEnd()}…`
}

export function noteRunFinished(run: {
  agent: string
  name: string
  ok: boolean
  result?: string | null
  error?: string | null
  /** Optional link to the full run (http(s) URL or local path). */
  link?: string | null
  /** Code-defined AgentConfig.context for the agent (optional). */
  codeContext?: AgentConfig['context']
  /** True when a human explicitly approved or edited this run's outcome. */
  approved?: boolean
}): void {
  const scope = effectiveContextScope(run.agent, run.codeContext)
  if (scope === false) return
  const sensitive = scopeAllowsSensitive(scope)
  const outcome = run.ok ? 'done' : 'failed'
  const label = run.name.trim().slice(0, MAX_NAME) || 'run'
  const header = `${label}: ${outcome}`
  const body = cleanText(run.ok ? run.result : run.error)
  if (run.ok && isNoOpRunResult(body)) return
  let text = header
  if (body) {
    const multiline = body.includes('\n')
    const sep = multiline ? '\n' : ' — '
    const clipped = clipText(body, MAX_TEXT - header.length - sep.length)
    if (clipped) text = `${header}${sep}${clipped}`
  }
  const link = typeof run.link === 'string' && /^(?:https?:\/\/|\/(?!\/))/.test(run.link) && run.link.length <= 500 ? run.link : undefined
  try {
    addNote(
      {
        kind: 'run',
        text,
        about: [`agent:${run.agent}`.slice(0, 80), `workflow:${label}`.slice(0, 80)],
        trust: run.approved ? 'human_approved' : 'unreviewed',
        space: getAgentSpace(run.agent),
        ...(link ? { link } : {}),
        ...(sensitive ? { sensitive: true } : {}),
      },
      run.agent,
    )
  } catch {
    // Context is a convenience: a note that can't be written never fails a run.
  }
}

/** Captures a high-trust rule learned from a human edit or approval feedback
 * into shared Context (kind: "rule", trust: "human_approved"). */
export function addLearnedRule(input: {
  agent: string
  rule: string
  workflow?: string
  link?: string | null
  space?: string
  codeContext?: AgentConfig['context']
}): ContextNote | null {
  const scope = effectiveContextScope(input.agent, input.codeContext)
  if (scope === false) return null
  const text = cleanText(input.rule)
  if (!text) return null
  const sensitive = scopeAllowsSensitive(scope)
  const link = typeof input.link === 'string' && /^(?:https?:\/\/|\/(?!\/))/.test(input.link) && input.link.length <= 500 ? input.link : undefined
  const about = [`agent:${input.agent}`.slice(0, 80)]
  if (input.workflow?.trim()) about.push(`workflow:${input.workflow.trim()}`.slice(0, 80))
  try {
    return addNote(
      {
        kind: 'rule',
        text: clipText(text, MAX_TEXT),
        about,
        trust: 'human_approved',
        space: input.space ?? getAgentSpace(input.agent),
        ...(link ? { link } : {}),
        ...(sensitive ? { sensitive: true } : {}),
      },
      'human',
    )
  } catch {
    return null
  }
}
