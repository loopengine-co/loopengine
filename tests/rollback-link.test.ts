import { describe, expect, it } from 'vitest'
import { createRollbackToken, createFeedbackToken, verifyRollbackToken } from '#core/security/approval-links.js'
import { rollbackPageHtml } from '#web/rollback-page.js'

describe('a rollback link', () => {
  it('names the workflow and both versions, and refuses a changed, expired or other kind of token', () => {
    const token = createRollbackToken('cs', 'refunds', 4, 3, 1_000)
    expect(verifyRollbackToken(token, 2_000)).toEqual({ agent: 'cs', workflowId: 'refunds', from: 4, to: 3 })
    const [body, sig] = token.split('.')
    const forged = Buffer.from(JSON.stringify({ r: 'rollback', a: 'cs', w: 'refunds', from: 4, to: 1, exp: 9e15 })).toString('base64url')
    expect(verifyRollbackToken(`${forged}.${sig}`, 2_000)).toBeNull()
    expect(verifyRollbackToken(`${body}.x${sig}`, 2_000)).toBeNull()
    expect(verifyRollbackToken(token, 1_000 + 8 * 86_400_000)).toBeNull()
    // A feedback link can't be used as one.
    expect(verifyRollbackToken(createFeedbackToken('cs', 'r1', 'slack', 1_000), 2_000)).toBeNull()
  })

  it('opens a page with one button: a GET changes nothing', () => {
    const ask = rollbackPageHtml({ state: 'ask', title: 'Refunds', from: 4, to: 3, why: 'v4 got worse: failures jumped 0% → 33% (3 runs).' })
    expect(ask).toContain('<form class="rb-card" method="post">')
    expect(ask).toContain('Restore v3 of Refunds?')
    expect(ask).toContain('v4 got worse: failures jumped 0% → 33% (3 runs).')
    expect(rollbackPageHtml({ state: 'done', title: 'Refunds', to: 3, version: 5 })).toContain('v3 is live again')
    expect(rollbackPageHtml({ state: 'invalid' })).toContain('This link has expired')
  })
})
