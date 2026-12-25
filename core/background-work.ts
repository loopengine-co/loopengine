// Work a tool carries on with after its call returns (ToolContext.
// background): an export, a report or a batch of images that takes
// minutes, say. The tool
// answers at once; when the work settles, the server gives the agent one
// more turn in the same conversation with the result, and posts its
// answer where the conversation is: the Slack or Telegram thread it came
// from; otherwise the session keeps it (the console's chat shows it as it
// lands) and the agent's Delivery gets it. The server sets how that's
// done (setBackgroundFinisher); with none set (a script calling runAgent,
// an eval) tools don't get `background` at all, and do the work before
// returning.
//
// The work runs in the server's memory: a restart loses work still
// running, and nobody is told. A tool whose work matters past a restart
// keeps its own record (a status file, say) and says "interrupted" when
// asked about one that never finished.

export interface BackgroundJob {
  agentName: string
  tenant: string
  sessionId: string
  customerId?: string
  memoryAccess?: 'shared' | 'anonymous'
  /** What the work is, in a few words: "the March sales export". */
  label: string
  work: Promise<string>
}

let finisher: ((job: BackgroundJob) => void) | undefined

// How many pieces of work are still running (or not yet reported) per
// conversation, so the console can wait for the follow-up.
const running = new Map<string, number>()
const runningKey = (agentName: string, tenant: string, sessionId: string) => `${tenant}\u0000${agentName}\u0000${sessionId}`

export function backgroundRunning(agentName: string, tenant: string, sessionId: string): number {
  return running.get(runningKey(agentName, tenant, sessionId)) ?? 0
}

/** The server calls this once a job's follow-up has been given (or
 * couldn't be). */
export function backgroundReported(job: Pick<BackgroundJob, 'agentName' | 'tenant' | 'sessionId'>): void {
  const key = runningKey(job.agentName, job.tenant, job.sessionId)
  const left = (running.get(key) ?? 1) - 1
  if (left > 0) running.set(key, left)
  else running.delete(key)
}

export function setBackgroundFinisher(fn: ((job: BackgroundJob) => void) | undefined): void {
  finisher = fn
}

/** ToolContext.background for a run, or undefined when no server carries
 * background work on, or the run has no session to come back to. */
export function backgroundFor(
  agentName: string,
  tenant: string,
  sessionId: string | undefined,
  meta?: { customerId?: string; memoryAccess?: 'shared' | 'anonymous' },
): ((label: string, work: Promise<string>) => void) | undefined {
  const finish = finisher
  if (!finish || !sessionId) return undefined
  return (label, work) => {
    // Nobody may be listening yet: keep an early failure from being an
    // unhandled rejection before the finisher attaches.
    work.catch(() => {})
    const key = runningKey(agentName, tenant, sessionId)
    running.set(key, (running.get(key) ?? 0) + 1)
    finish({
      agentName,
      tenant,
      sessionId,
      ...(meta?.customerId ? { customerId: meta.customerId } : {}),
      ...(meta?.memoryAccess ? { memoryAccess: meta.memoryAccess } : {}),
      label: String(label).slice(0, 200),
      work,
    })
  }
}

/** The message the agent gets when the work settles. */
export function backgroundResultMessage(label: string, outcome: { ok: true; text: string } | { ok: false; error: string }): string {
  return outcome.ok
    ? `[Background work you started has finished: ${label}]\n${outcome.text}\n\nTell the person in this conversation how it went.`
    : `[Background work you started failed: ${label}]\n${outcome.error}\n\nTell the person in this conversation it didn't work, and what they can do.`
}
