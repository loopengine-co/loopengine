// A note in the shared context each time a scheduled task or a workflow
// run finishes (core/context/notes.ts), so every workspace has context
// without anyone writing it: what ran, whether it worked, its first line.
//
// Run notes inherit sensitivity 1-to-1 from the agent that ran the workflow:
// - Off agent:                no run note written (isolated from Context)
// - Standard agent:           Standard run note
// - Full (+ Sensitive) agent: Sensitive run note (never leaks down to Standard)
import type { AgentConfig } from '../agent-config.js'
import { effectiveContextScope, scopeAllowsSensitive } from './access.js'
import { addNote } from './notes.js'

function firstLine(text: string | null | undefined, max = 240): string {
  const line = (text ?? '').split('\n').map((l) => l.trim()).find(Boolean) ?? ''
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

export function noteRunFinished(run: {
  agent: string
  name: string
  ok: boolean
  result?: string | null
  error?: string | null
  /** Code-defined AgentConfig.context for the agent (optional). */
  codeContext?: AgentConfig['context']
}): void {
  const scope = effectiveContextScope(run.agent, run.codeContext)
  if (scope === false) return
  const sensitive = scopeAllowsSensitive(scope)
  const outcome = run.ok ? 'done' : 'failed'
  const detail = firstLine(run.ok ? run.result : run.error)
  try {
    addNote(
      {
        kind: 'run',
        text: `${run.name}: ${outcome}${detail ? ` — ${detail}` : ''}`,
        about: [`agent:${run.agent}`, `workflow:${run.name}`.slice(0, 80)],
        ...(sensitive ? { sensitive: true } : {}),
      },
      run.agent,
    )
  } catch {
    // Context is a convenience: a note that can't be written never fails a run.
  }
}
