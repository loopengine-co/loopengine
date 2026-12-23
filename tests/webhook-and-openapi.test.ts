import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { loopengineOpenApiSpec, verifyLoopEngineWebhook } from '../index.js'

describe('verifyLoopEngineWebhook + OpenAPI 3.1 endpoint', () => {
  it('verifies timestamped t=<unix>,v1=<hex> run callbacks with replay tolerance and sha256=<hex> webhooks', () => {
    const body = JSON.stringify({ run_id: 'r1', status: 'awaiting_approval' })
    const secret = 'cb_secret_xyz'
    const now = 1_700_000_500
    const ts = String(now - 30)
    const v1 = createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex')

    expect(verifyLoopEngineWebhook(body, `t=${ts},v1=${v1}`, secret, { nowSeconds: now })).toBe(true)
    expect(verifyLoopEngineWebhook(body, `t=${ts},v1=${v1}`, 'wrong', { nowSeconds: now })).toBe(false)
    // Expired (>300s) rejected unless toleranceSeconds=0
    expect(verifyLoopEngineWebhook(body, `t=${ts},v1=${v1}`, secret, { nowSeconds: now + 600 })).toBe(false)
    expect(verifyLoopEngineWebhook(body, `t=${ts},v1=${v1}`, secret, { nowSeconds: now + 600, toleranceSeconds: 0 })).toBe(true)

    // Standard notifier webhook format (`sha256=<hex>`)
    const sha = createHmac('sha256', secret).update(body).digest('hex')
    expect(verifyLoopEngineWebhook(body, `sha256=${sha}`, secret)).toBe(true)
    expect(verifyLoopEngineWebhook(body + '!', `sha256=${sha}`, secret)).toBe(false)
  })

  it('serves a valid OpenAPI 3.1 document with ToolPreview paths', async () => {
    const spec = loopengineOpenApiSpec({ serverUrl: '/api/loopengine' })
    expect(spec.openapi).toBe('3.1.0')
    expect((spec.components as Record<string, Record<string, unknown>>).schemas).toHaveProperty('ToolPreview')
    expect((spec.components as Record<string, Record<string, unknown>>).schemas).toHaveProperty('AgentRunRequest')
    expect(spec.paths).toHaveProperty('/agents/{agent}/run')
    expect(spec.paths).toHaveProperty('/agents/{agent}/runs')
    expect(spec.paths).toHaveProperty('/agents/{agent}/runs/{runId}/trace')
    expect(spec.paths).toHaveProperty('/pending-approvals/{pendingId}/resolve')
    expect(spec.paths).not.toHaveProperty('/agents/{agent}/workflows/{workflowId}/run')
    expect(spec.paths).not.toHaveProperty('/agents/{agent}/packs/install')
  })
})
