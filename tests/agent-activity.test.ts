import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { agentActivity } from '#web/agent-activity.js'
import { agentDecisionsSince, agentToolSpansSince, openAuditDb, recordEvent, recordTraceSpan, setAuditDb } from '#core/audit-store.js'
import { consoleSidebarHtml, consoleShellScript } from '#web/console-shell.js'

describe("an agent's week", () => {
  it('counts calls that ran on their own, asked a person, or were stopped, and leaves task runs out of conversations', () => {
    const a = agentActivity({
      days: 7,
      toolCalls: [{ status: 'Approved.', decided: 'rules' }, { status: 'Denied.', decided: 'rules' }, { status: 'Approved.', decided: 'person' }, { status: 'Skipped.', decided: 'rules' }, { status: 'Approved.' }],
      decisions: { people: 2, guards: 1 },
      sessions: [{ sessionId: 'chat-1', firstAt: 'a', lastAt: 'b', calls: 3 }, { sessionId: 'run-abc', firstAt: 'a', lastAt: 'b', calls: 2 }, { sessionId: 'sched-x', firstAt: 'a', lastAt: 'b', calls: 1 }],
    })
    expect(a.stats).toEqual({ auto: 1, asked: 3, blocked: 1, guards: 1 })
    expect(a.conversations.map((c) => c.sessionId)).toEqual(['chat-1'])
  })

  it('reads one agent\'s traced calls and decisions', () => {
    const dir = mkdtempSync(join(tmpdir(), 'le-agent-week-'))
    setAuditDb(openAuditDb(dir))
    try {
      const at = new Date().toISOString()
      recordTraceSpan({ sessionId: 's', at, kind: 'tool', name: 'refund', meta: { status: 'Approved.', decided: 'rules', agent: 'shop' } })
      recordTraceSpan({ sessionId: 's', at, kind: 'tool', name: 'refund', meta: { status: 'Approved.', decided: 'rules', agent: 'other' } })
      recordEvent({ agent: 'shop', kind: 'decision', by: 'pat', data: { tool: 'refund', approved: true } })
      recordEvent({ agent: 'shop', kind: 'decision', by: 'guard', data: { tool: 'refund', approved: false, guard: true } })
      recordEvent({ agent: 'other', kind: 'decision', by: 'pat', data: { tool: 'refund', approved: true } })
      expect(agentToolSpansSince('shop', '2000-01-01T00:00:00Z')).toEqual([{ name: 'refund', status: 'Approved.', decided: 'rules' }])
      expect(agentDecisionsSince('shop', '2000-01-01T00:00:00Z')).toEqual({ people: 1, guards: 1 })
    } finally {
      setAuditDb(undefined)
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("the agent's tabs", () => {
  it('are Overview, Workflows, Apps & Tools, Policies & Guards, Channels and Settings, with Chat as a header button', () => {
    expect(consoleShellScript).not.toContain("['runs', 'Runs']")
    const order = ['Overview', 'Workflows', 'Apps & Tools', 'Policies & Guards', 'Channels', 'Settings'].map((t) => consoleShellScript.indexOf(`'${t}']`))
    expect(order.every((i) => i > 0)).toBe(true)
    expect(order).toEqual([...order].sort((x, y) => x - y))
    expect(consoleShellScript).not.toContain("['chat', 'Chat']")
    expect(consoleShellScript).toContain('le-head-chat')
    expect(consoleSidebarHtml).toBeTruthy()
  })
})
