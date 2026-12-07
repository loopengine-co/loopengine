import { createHmac } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentConfig } from '#core/agent-config.js'
import { runAgent, type ModelCall, type ModelResponse } from '#core/run-agent.js'
import { FileSchedulerStore, listScheduledTasks, setSchedulerStore } from '#core/scheduler.js'
import { FileTriggerStore, listTriggers, setTriggerStore } from '#core/workflow-triggers.js'
import { readEvals } from '#web/workflow-evidence.js'
import {
  buildPackRuntime,
  configurePack,
  createEcommercePack,
  createItHelpdeskPack,
  createLoopEngineClient,
  createLoopEngineHandler,
  createMockEcommerceBackend,
  installPack,
  loopengineOpenApiSpec,
  summarizePack,
  verifyLoopEngineWebhook,
  type PendingApprovalResult,
} from '../index.js'

function toolUseResponse(id: string, name: string, input: Record<string, unknown>): ModelResponse {
  return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] }
}

function textResponse(text: string): ModelResponse {
  return { stop_reason: 'end_turn', content: [{ type: 'text', text }] }
}

const origCwd = process.cwd()
const tempDirs: string[] = []

function makeWorkspace(agentName: string): { root: string; agentDir: string } {
  const root = mkdtempSync(join(tmpdir(), 'loopengine-phase2-'))
  tempDirs.push(root)
  const agentDir = join(root, 'agents', agentName)
  const schedDir = join(root, '.scheduler')
  mkdirSync(agentDir, { recursive: true })
  mkdirSync(schedDir, { recursive: true })
  process.chdir(root)
  setSchedulerStore(new FileSchedulerStore(schedDir))
  setTriggerStore(new FileTriggerStore(schedDir))
  return { root, agentDir }
}

afterEach(() => {
  process.chdir(origCwd)
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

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

  it('serves a valid OpenAPI 3.1 document with ToolPreview and Packs paths at GET /openapi.json', async () => {
    const spec = loopengineOpenApiSpec({ serverUrl: '/api/loopengine' })
    expect(spec.openapi).toBe('3.1.0')
    expect((spec.components as Record<string, Record<string, unknown>>).schemas).toHaveProperty('ToolPreview')
    expect(spec.paths).toHaveProperty('/pending-approvals/{pendingId}/resolve')
    expect(spec.paths).toHaveProperty('/agents/{agent}/packs/install')

    const engine = createLoopEngineHandler({
      basePath: '/api/loopengine',
      agents: {},
    })
    const res = await engine.fetchHandler(new Request('http://local/api/loopengine/openapi.json'))
    expect(res.status).toBe(200)
    const json = (await res.json()) as { openapi: string; servers: Array<{ url: string }> }
    expect(json.openapi).toBe('3.1.0')
    expect(json.servers[0]!.url).toBe('/api/loopengine')
  })
})

describe('Reference Pack #1: E-Commerce Operations Pack', () => {
  it('exposes all 5 selectable features, rich ToolPreview cards, dynamic thresholds, hard cap, PII redaction, and sandbox state', async () => {
    const backend = createMockEcommerceBackend()
    const pack = createEcommercePack(backend)

    const summary = summarizePack(pack)
    expect(summary.id).toBe('ecommerce-ops')
    expect(summary.features.map((f) => f.id)).toEqual([
      'order-support',
      'refunds',
      'returns-exchanges',
      'disputes-chargebacks',
      'low-stock-alerts',
    ])

    const runtime = buildPackRuntime(pack, {
      agentName: 'shop-ops',
      features: ['order-support', 'refunds', 'disputes-chargebacks'],
      config: { storeName: 'Northwind', currency: 'USD', refundAutoLimit: 50, refundHardCap: 500 },
    })

    const cfg: AgentConfig = {
      name: runtime.agentName,
      systemPrompt: runtime.systemPrompt,
      tools: runtime.tools,
      rules: runtime.rules,
      defaultDecision: runtime.defaultDecision,
      hooks: runtime.hooks,
    }

    // 1. Order lookup auto-allowed AND paymentToken deterministically redacted by afterToolCall hook!
    let lookupOutput = ''
    let t1 = 0
    const rLookup = await runAgent(
      cfg,
      vi.fn(async (msgs) => {
        if (++t1 === 1) return toolUseResponse('tu-1', 'lookup_order', { orderId: '4821' })
        const last = msgs[msgs.length - 1]
        if (Array.isArray(last?.content)) lookupOutput = String(last.content[0]?.content ?? '')
        return textResponse('Found order #4821.')
      }),
      'look up 4821',
    )
    expect(rLookup.text).toBe('Found order #4821.')
    expect(lookupOutput).toContain('[REDACTED]')
    expect(lookupOutput).not.toContain('pm_live_secret_4242')

    // 2. Small refund ($35 <= $50) -> auto-allowed and mutates mock sandbox state!
    let t2 = 0
    await runAgent(
      cfg,
      vi.fn(async () => (++t2 === 1 ? toolUseResponse('tu-2', 'issue_refund', { orderId: '4821', amount: 35, reason: 'damaged mug' }) : textResponse('Refunded $35.'))),
      'refund mug',
    )
    expect(backend.state.orders.get('4821')?.refundedAmount).toBe(35)
    expect(backend.state.orders.get('4821')?.status).toBe('partially_refunded')

    // 3. Large refund ($89 > $50, <= $500) -> pauses durably with rich ToolPreview (impact, fields, diff, Shopify link)
    const engine = createLoopEngineHandler({
      basePath: '/api/le',
      durableApprovals: true,
      packs: [pack],
      agents: {
        'shop-ops': {
          config: cfg,
          modelCall: vi.fn(async (msgs) => {
            const last = msgs[msgs.length - 1]
            if (typeof last?.content === 'string') {
              if (last.content.includes('dispute')) {
                return toolUseResponse('tu-dp', 'submit_dispute_evidence', {
                  disputeId: 'dp_901',
                  summary: 'UPS delivered 1Z999AA10123456784 with signature.',
                  trackingNumber: '1Z999AA10123456784',
                })
              }
              return toolUseResponse('tu-89', 'issue_refund', { orderId: '4821', amount: 89, reason: 'hoodie returned' })
            }
            return textResponse('Action completed.')
          }),
        },
      },
    })
    const client = createLoopEngineClient({
      baseUrl: 'http://local/api/le',
      fetch: (input, init) => engine.fetchHandler(new Request(input as RequestInfo, init)),
    })

    const pausedRefund = (await client.agents.sendMessage('shop-ops', 'refund $89 on #4821')) as PendingApprovalResult
    expect(pausedRefund.pending).toBe(true)
    expect(pausedRefund.preview?.summary).toContain('Refund $89.00 on order #4821 to Ada Lovelace')
    expect(pausedRefund.preview?.diff?.before).toContain('partially_refunded')
    expect(pausedRefund.preview?.diff?.after).toContain('status: refunded')
    expect(pausedRefund.preview?.links?.[0]?.url).toContain('admin.shopify.com/orders/4821')

    const resolvedRefund = await client.approvals.resolve(pausedRefund.id, { decision: 'approve', by: 'manager@acme.com' })
    expect(resolvedRefund.text).toBe('Action completed.')
    expect(backend.state.orders.get('4821')?.status).toBe('refunded')

    // 4. Refund on already-refunded order (#4823) -> denied deterministically by beforeToolCall hook!
    const rAlready = await runAgent(
      cfg,
      vi.fn(async () => toolUseResponse('tu-4823', 'issue_refund', { orderId: '4823', amount: 20, reason: 'duplicate' })),
      'refund 4823',
    )
    expect(rAlready.stopReason).toBe('denied')

    // 5. Refund above hard cap ($600 > $500) -> denied automatically by ActAuth rule!
    const rCap = await runAgent(
      cfg,
      vi.fn(async () => toolUseResponse('tu-600', 'issue_refund', { orderId: '4822', amount: 600, reason: 'full jacket refund' })),
      'refund $600',
    )
    expect(rCap.stopReason).toBe('denied')

    // 6. Chargeback evidence submission pauses with high-impact ToolPreview + Stripe deep link!
    const pausedDispute = (await client.agents.sendMessage('shop-ops', 'respond to dispute dp_901')) as PendingApprovalResult
    expect(pausedDispute.pending).toBe(true)
    expect(pausedDispute.preview?.impact).toBe('high')
    expect(pausedDispute.preview?.links?.[0]?.url).toContain('dashboard.stripe.com/disputes/dp_901')
  })

  it('installs all 5 features on disk with evals, Stripe/Shopify triggers, paused low-stock schedule, and supports live reconfiguration', async () => {
    const { agentDir } = makeWorkspace('shop-disk')
    const pack = createEcommercePack()

    const res = await installPack('shop-disk', pack, {
      features: ['order-support', 'refunds', 'returns-exchanges', 'disputes-chargebacks', 'low-stock-alerts'],
      config: { storeName: 'Acme Shop', refundAutoLimit: 50, refundHardCap: 500 },
    })

    expect(res.applied.workflowsAdded).toEqual([
      'order-status-inquiry',
      'handle-refund',
      'process-return-exchange',
      'respond-chargeback',
      'daily-low-stock-digest',
    ])
    expect(res.applied.evalsSeeded).toBe(6)
    expect(readEvals(agentDir, 'handle-refund').cases).toHaveLength(2)
    expect((await listScheduledTasks('shop-disk'))[0]?.status).toBe('paused')
    expect((await listTriggers('shop-disk')).map((t) => t.verify?.sender).sort()).toEqual(['shopify', 'stripe'])

    const updated = await configurePack('shop-disk', pack, { config: { refundAutoLimit: 100 } })
    expect(updated.record.config.refundAutoLimit).toBe(100)
  })
})

describe('2nd-Domain Pack Sanity Check: IT Helpdesk Pack', () => {
  it('enforces domain & MFA hooks, auto-allows readonly access, and escalates admin access with group diff ToolPreview', async () => {
    const pack = createItHelpdeskPack()
    const runtime = buildPackRuntime(pack, {
      agentName: 'it-bot',
      features: ['access-requests', 'incident-triage'],
      config: { companyDomain: 'acme.com', autoApproveReadonly: true },
    })
    const cfg: AgentConfig = {
      name: runtime.agentName,
      systemPrompt: runtime.systemPrompt,
      tools: runtime.tools,
      rules: runtime.rules,
      defaultDecision: runtime.defaultDecision,
      hooks: runtime.hooks,
    }

    // 1. Readonly group for internal user -> auto-allowed!
    let t1 = 0
    const rReadonly = await runAgent(
      cfg,
      vi.fn(async () => (++t1 === 1 ? toolUseResponse('tu-ro', 'grant_group_access', { email: 'alex@acme.com', group: 'analytics-read', tier: 'readonly', reason: 'Q4 dashboard' }) : textResponse('Granted readonly.'))),
      'grant readonly',
    )
    expect(rReadonly.text).toBe('Granted readonly.')

    // 2. Admin group for MFA-enabled user -> pauses for approval with high-impact ToolPreview + group diff!
    const durableApprover = { requestDurableApproval: vi.fn(() => ({ pendingId: 'it-p1' })) }
    const rAdmin = await runAgent(
      cfg,
      vi.fn(async () => toolUseResponse('tu-adm', 'grant_group_access', { email: 'alex@acme.com', group: 'prod-admin', tier: 'admin', reason: 'oncall' })),
      'grant admin',
      [],
      { approver: durableApprover },
    )
    expect(rAdmin.stopReason).toBe('pending_approval')
    expect(rAdmin.pending?.outstanding[0]?.preview?.impact).toBe('high')
    expect(rAdmin.pending?.outstanding[0]?.preview?.diff?.after).toContain('prod-admin')

    // 3. Admin group for user WITHOUT MFA (sam@acme.com) -> denied deterministically by Pack hook!
    const rNoMfa = await runAgent(
      cfg,
      vi.fn(async () => toolUseResponse('tu-mfa', 'grant_group_access', { email: 'sam@acme.com', group: 'prod-admin', tier: 'admin', reason: 'urgent' })),
      'grant sam admin',
    )
    expect(rNoMfa.stopReason).toBe('denied')

    // 4. External email domain -> denied deterministically by Pack hook!
    const rExt = await runAgent(
      cfg,
      vi.fn(async () => toolUseResponse('tu-ext', 'grant_group_access', { email: 'attacker@evil.com', group: 'eng-all', tier: 'readonly', reason: 'hi' })),
      'grant evil',
    )
    expect(rExt.stopReason).toBe('denied')
  })
})
