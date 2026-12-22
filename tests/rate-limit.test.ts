import { mkdtempSync, rmSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RateLimiter, clientKey, isLimitedRequest, rateLimiterFromEnv } from '#core/security/rate-limit.js'
import { countDecisionsSince, openAuditDb, recordEvent, setAuditDb } from '#core/audit-store.js'

describe('RateLimiter', () => {
  it('lets a client make its limit at once, then refills at that rate', () => {
    let now = 0
    const limiter = new RateLimiter(3, () => now)
    expect([1, 2, 3].map(() => limiter.take('a').ok)).toEqual([true, true, true])
    expect(limiter.take('a')).toEqual({ ok: false, retryAfterS: 20 })
    expect(limiter.take('b').ok).toBe(true)
    now = 20_000
    expect(limiter.take('a').ok).toBe(true)
    expect(limiter.take('a').ok).toBe(false)
  })

  it('is on at 300 a minute by default, and off at 0', () => {
    expect(rateLimiterFromEnv({})?.perMinute).toBe(300)
    expect(rateLimiterFromEnv({ LOOPENGINE_RATE_LIMIT_PER_MINUTE: '60' })?.perMinute).toBe(60)
    expect(rateLimiterFromEnv({ LOOPENGINE_RATE_LIMIT_PER_MINUTE: '0' })).toBeUndefined()
  })

  it('counts changes and webhook calls, not reading', () => {
    expect(isLimitedRequest('POST', '/agents/a/messages')).toBe(true)
    expect(isLimitedRequest('GET', '/hooks/tasks/abc')).toBe(true)
    expect(isLimitedRequest('GET', '/agents')).toBe(false)
    expect(isLimitedRequest('OPTIONS', '/agents/a/messages')).toBe(false)
  })

  it('takes the forwarded address only behind a trusted proxy', () => {
    const req = { headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' }, socket: { remoteAddress: '10.0.0.1' } } as unknown as IncomingMessage
    expect(clientKey(req, {})).toBe('10.0.0.1')
    expect(clientKey(req, { LOOPENGINE_TRUST_FORWARDED_FOR: '1' })).toBe('203.0.113.9')
    expect(clientKey(req, { LOOPENGINE_TRUSTED_PROXY_SECRET: 's' })).toBe('203.0.113.9')
  })
})

describe('countDecisionsSince', () => {
  it("counts people's decisions apart from guards' blocks, and leaves reply checks out of both", () => {
    const dir = mkdtempSync(join(tmpdir(), 'le-decisions-'))
    setAuditDb(openAuditDb(dir))
    try {
      recordEvent({ agent: 'a', kind: 'decision', by: 'pat', data: { tool: 't', approved: true } })
      recordEvent({ agent: 'a', kind: 'decision', data: { tool: 't', approved: false } })
      recordEvent({ agent: 'a', kind: 'decision', by: 'guard', data: { tool: 't', approved: false, guard: true } })
      recordEvent({ agent: 'a', kind: 'decision', by: 'guard', data: { reply: true, action: 'block', approved: false, guard: true } })
      expect(countDecisionsSince('2000-01-01T00:00:00Z')).toEqual({ people: 2, guards: 1 })
    } finally {
      setAuditDb(undefined)
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
