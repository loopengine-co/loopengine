// A note in the shared context each time a scheduled task or a workflow
// run finishes (core/context-store.ts), so every workspace has context
// without anyone writing it: what ran, whether it worked, its first line.
import { addNote } from './context-store.js'

function firstLine(text: string | null | undefined, max = 240): string {
  const line = (text ?? '').split('\n').map((l) => l.trim()).find(Boolean) ?? ''
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

export function noteRunFinished(run: { agent: string; name: string; ok: boolean; result?: string | null; error?: string | null }): void {
  const outcome = run.ok ? 'done' : 'failed'
  const detail = firstLine(run.ok ? run.result : run.error)
  try {
    addNote({ kind: 'run', text: `${run.name}: ${outcome}${detail ? ` — ${detail}` : ''}`, about: [`agent:${run.agent}`, `task:${run.name}`.slice(0, 80)] }, run.agent)
  } catch {
    // Context is a convenience: a note that can't be written never fails a run.
  }
}
