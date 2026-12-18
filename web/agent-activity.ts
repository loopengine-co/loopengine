// An agent's week at a glance (GET /agents/:name/activity): what its tool
// calls did (ran on their own, waited for a person, or were stopped by a
// rule or a guard), and its conversations (chat and API), apart from its
// workflow runs, which the Inbox lists. Counted from tool calls traced with
// their agent, so a call from before that isn't counted.

export interface AgentActivity {
  days: number
  stats: { auto: number; asked: number; blocked: number; guards: number }
  conversations: Array<{ sessionId: string; firstAt: string; lastAt: string; calls: number }>
}

const RUN_SESSION = /^(run-|sched-)/

export function agentActivity(input: {
  days: number
  toolCalls: Array<{ status?: string; decided?: 'person' | 'rules' }>
  decisions: { people: number; guards: number }
  sessions: Array<{ sessionId: string; firstAt: string; lastAt: string; calls: number }>
}): AgentActivity {
  let auto = 0
  let blocked = 0
  let personDecided = 0
  for (const call of input.toolCalls) {
    if (!call.decided || /^(Skipped|Not run|Not asked)/.test(call.status ?? '')) continue
    if (call.decided === 'person') personDecided++
    else if (/^Denied/.test(call.status ?? '')) blocked++
    else auto++
  }
  return {
    days: input.days,
    stats: { auto, asked: personDecided + input.decisions.people, blocked, guards: Math.min(input.decisions.guards, blocked) },
    conversations: input.sessions.filter((s) => !RUN_SESSION.test(s.sessionId)),
  }
}
