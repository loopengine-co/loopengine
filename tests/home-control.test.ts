import { describe, expect, it } from 'vitest'
import { homeControl } from '#web/home-control.js'
import { decidedBy } from '#core/trace.js'
import { homePageHtml } from '#web/home-page.js'
import type { AgentRun } from '#core/agent-runs.js'

const now = Date.parse('2026-12-07T12:00:00Z')
const day = (d: number) => new Date(now - d * 24 * 60 * 60 * 1000).toISOString()
const run = (over: Partial<AgentRun>): AgentRun => ({ run_id: Math.random().toString(36).slice(2), agent: 'shop', workflow_id: 'w', status: 'done', started_at: day(1), session_id: 's', ...over }) as AgentRun

describe('homeControl', () => {
  it('counts the week: waiting, who decided tool calls, runs that went fine, and spend', () => {
    const c = homeControl({
      now,
      safety: { safeMode: true, requireReview: false, canChange: true },
      items: [
        { state: 'needs', waitingSince: day(0.5), pending: [{ kind: 'approval', preview: { impact: 'high' } }] },
        { state: 'needs', waitingSince: day(2), pending: [{ kind: 'approval' }] },
        { state: 'done' },
      ],
      runs: [
        run({}),
        run({ status: 'error' }),
        run({ decisions: [{ approved: false } as never] }),
        run({ feedback: { verdict: 'bad' } as never }),
        run({ test: true, status: 'error' }),
        run({ started_at: day(10), status: 'error' }),
      ],
      toolCalls: [
        { status: 'Done.', decided: 'rules' },
        { status: 'Done.', decided: 'rules' },
        { status: 'Denied.', decided: 'rules' },
        { status: 'Done.', decided: 'person' },
        { status: 'Skipped.', decided: 'rules' },
        { status: 'Done.' },
      ],
      decisions: 2,
      usage: [
        { id: 1, at: day(1), agent: 'shop', tenant: 'd', inputTokens: 1, outputTokens: 1, costUsd: 1.5 },
        { id: 2, at: day(2), agent: 'ops', tenant: 'd', inputTokens: 1, outputTokens: 1, costUsd: 0.25 },
        { id: 3, at: day(1), agent: 'ops', tenant: 'd', inputTokens: 1, outputTokens: 1 },
        { id: 4, at: day(9), agent: 'shop', tenant: 'd', inputTokens: 1, outputTokens: 1, costUsd: 99 },
      ],
      labelOf: (a) => (a === 'shop' ? 'Shop' : a),
    })
    expect(c.safety.safeMode).toBe(true)
    expect(c.waiting).toEqual({ count: 2, oldestSince: day(2), highImpact: 1 })
    expect(c.autonomy).toEqual({ total: 6, own: 2, asked: 3, blocked: 1 })
    expect(c.quality).toMatchObject({ runs: 4, finished: 4, succeeded: 3, failed: 1, overruled: 1, badFeedback: 1, attention: 3 })
    expect(c.spend).toEqual({ usd: 1.75, unpriced: 1, byAgent: [{ agent: 'shop', label: 'Shop', usd: 1.5 }, { agent: 'ops', label: 'ops', usd: 0.25 }] })
  })

  it('applies cached_input pricing when usage rows carry cachedInputTokens', () => {
    // 1M gpt-6.2-sol input with 900k cached = 100k*$2 + 900k*$0.10 = $0.29 (even if host passed $2.00 uncached).
    const c = homeControl({
      now,
      safety: { safeMode: false, requireReview: false, canChange: true },
      items: [],
      runs: [],
      toolCalls: [],
      decisions: 0,
      usage: [{ id: 1, at: day(1), agent: 'shop', tenant: 'd', provider: 'openai', model: 'gpt-6.2-sol', inputTokens: 1_000_000, cachedInputTokens: 900_000, outputTokens: 0, costUsd: 2.0 }],
      labelOf: (a) => a,
    })
    expect(c.spend.usd).toBe(0.29)
    expect(c.spend.byAgent).toEqual([{ agent: 'shop', label: 'shop', usd: 0.29 }])
  })
})

describe('tool-call decisions in traces', () => {
  it('tells a person from the rules', () => {
    expect(decidedBy("matched rule 'refunds' — human approved")).toBe('person')
    expect(decidedBy("matched rule 'big' — human denied")).toBe('person')
    expect(decidedBy("matched rule 'refunds'")).toBe('rules')
    expect(decidedBy('system tool — always allowed')).toBe('rules')
  })
})

describe('Home', () => {
  it('has the control strip and the first-day cards, and its scripts parse', () => {
    expect(homePageHtml).toContain('id="hmControl"')
    expect(homePageHtml).toContain("fetch('/home/control'")
    expect(homePageHtml).toContain('href="/channels"')
    for (const s of [...homePageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])) expect(() => new Function(s)).not.toThrow()
  })
})
