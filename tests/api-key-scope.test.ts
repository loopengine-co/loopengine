import { describe, expect, it } from 'vitest'
import { apiKeyScopes, describeScopes, scopedRoute } from '#core/security/api-key-scope.js'
import { inboxOnly, workspaceRole } from '#core/security/workspace-roles.js'

describe('API key scopes', () => {
  it('reads known scopes; none (or none known) is full access', () => {
    expect(apiKeyScopes(['run', 'decide', 'remember', 'run'])).toEqual(['run', 'decide', 'remember'])
    expect(apiKeyScopes(['admin'])).toBeUndefined()
    expect(apiKeyScopes(undefined)).toBeUndefined()
    expect(apiKeyScopes('run')).toBeUndefined()
  })

  it("lets a 'run' key send messages, run tasks and read them, for an agent", () => {
    const run = ['run'] as const
    expect(scopedRoute('POST', '/agents/shop/messages', run)).toEqual({ agent: 'shop' })
    expect(scopedRoute('POST', '/agents/shop/messages/stream', run)).toEqual({ agent: 'shop' })
    expect(scopedRoute('POST', '/agents/shop/workflows/refund-check/run', run)).toEqual({ agent: 'shop' })
    expect(scopedRoute('GET', '/agents/shop/workflows', run)).toEqual({ agent: 'shop' })
    expect(scopedRoute('GET', '/agents/shop/runs/r-1', run)).toEqual({ agent: 'shop' })
    expect(scopedRoute('GET', '/agents/shop/sessions/s1', run)).toEqual({ agent: 'shop' })
    expect(scopedRoute('GET', '/openapi.json', run)).toBe('open')
  })

  it('refuses the console, settings, rules, secrets, traces and installs', () => {
    const run = ['run', 'decide'] as const
    for (const [m, p] of [
      ['GET', '/'], ['GET', '/agents/config'], ['GET', '/config/settings'], ['PUT', '/agents/shop/actauth/rules/x'], ['PUT', '/agents/shop/env/KEY'],
      ['POST', '/agents/shop/abilities'], ['GET', '/agents/shop/runs/r-1/trace'], ['POST', '/agents/shop/workflows/x/publish'], ['GET', '/customers/c/activity'],
      ['GET', '/runs/callback-secret'], ['DELETE', '/agents/shop'],
    ] as const) expect(scopedRoute(m, p, run)).toBeUndefined()
  })

  it("lets a 'decide' key answer approvals and questions, and only that", () => {
    expect(scopedRoute('POST', '/pending-approvals/p1/resolve', ['decide'])).toEqual({ decision: { kind: 'durable-approval', id: 'p1' } })
    expect(scopedRoute('POST', '/pending-questions/q1/answer', ['decide'])).toEqual({ decision: { kind: 'durable-question', id: 'q1' } })
    expect(scopedRoute('POST', '/approvals/a1/deny', ['decide'])).toEqual({ decision: { kind: 'live-approval', id: 'a1' } })
    expect(scopedRoute('POST', '/questions/q2/answer', ['decide'])).toEqual({ decision: { kind: 'live-question', id: 'q2' } })
    expect(scopedRoute('POST', '/agents/shop/messages', ['decide'])).toBeUndefined()
    expect(scopedRoute('POST', '/pending-approvals/p1/resolve', ['run'])).toBeUndefined()
  })

  it('says what the key may do', () => {
    expect(describeScopes(['run'], ['shop'])).toBe('This API key may only send messages and run workflows for shop.')
    expect(describeScopes([])).toMatch(/^This API key has no access/)
    expect(describeScopes(['run', 'decide'])).toBe('This API key may only send messages and run workflows and answer approvals and questions.')
    expect(describeScopes(['run', 'decide', 'remember'])).toBe(
      'This API key may only send messages and run workflows, answer approvals and questions and remember decisions.',
    )
  })
})

describe('a scoped key on a workspace from before scopes', () => {
  it("fails closed: role api-scoped isn't a known role, so it's a viewer (the Inbox, read-only), never full access", () => {
    expect(workspaceRole('api-scoped')).toBe('viewer')
    expect(inboxOnly(workspaceRole('api-scoped'))).toBe(true)
  })
})
