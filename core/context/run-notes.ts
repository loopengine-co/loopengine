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
import { effectiveContextScope, scopeAllowsSensitive } from './access.js'
import { addNote, MAX_TEXT } from './notes.js'

const MAX_NAME = 120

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
}): void {
  const scope = effectiveContextScope(run.agent, run.codeContext)
  if (scope === false) return
  const sensitive = scopeAllowsSensitive(scope)
  const outcome = run.ok ? 'done' : 'failed'
  const label = run.name.trim().slice(0, MAX_NAME) || 'run'
  const header = `${label}: ${outcome}`
  const body = cleanText(run.ok ? run.result : run.error)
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
        ...(link ? { link } : {}),
        ...(sensitive ? { sensitive: true } : {}),
      },
      run.agent,
    )
  } catch {
    // Context is a convenience: a note that can't be written never fails a run.
  }
}
