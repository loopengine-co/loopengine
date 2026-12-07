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
import { loopengineOpenApiSpec, verifyLoopEngineWebhook } from '../index.js'
import { buildPackRuntime, resolvePackSelection, summarizePack } from '#packs/index.js'
import { createEcommercePack, createMockEcommerceBackend } from '#packs/ecommerce/index.js'
import { createItHelpdeskPack } from '#packs/it-helpdesk/index.js'
import type { ToolPreview } from '#core/agent-config.js'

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

  it('serves a valid OpenAPI 3.1 document with ToolPreview paths', async () => {
    const spec = loopengineOpenApiSpec({ serverUrl: '/api/loopengine' })
    expect(spec.openapi).toBe('3.1.0')
    expect((spec.components as Record<string, Record<string, unknown>>).schemas).toHaveProperty('ToolPreview')
    expect(spec.paths).toHaveProperty('/pending-approvals/{pendingId}/resolve')
    expect(spec.paths).not.toHaveProperty('/agents/{agent}/packs/install')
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

    // 3. Large refund ($89 > $50, <= $500) -> asks, with a rich ToolPreview (impact, fields, diff, Shopify link)
    const previews: Array<ToolPreview | undefined> = []
    const approver = {
      requestApproval: vi.fn(async (_tool: string, _args: unknown, _scope: unknown, _reason: string, preview?: ToolPreview) => {
        previews.push(preview)
        return true
      }),
    }
    let t3 = 0
    const rRefund = await runAgent(
      cfg,
      vi.fn(async () => (++t3 === 1 ? toolUseResponse('tu-89', 'issue_refund', { orderId: '4821', amount: 89, reason: 'hoodie returned' }) : textResponse('Action completed.'))),
      'refund $89 on #4821',
      [],
      { approver },
    )
    expect(rRefund.text).toBe('Action completed.')
    expect(previews[0]?.summary).toContain('Refund $89.00 on order #4821 to Ada Lovelace')
    expect(previews[0]?.diff?.before).toContain('partially_refunded')
    expect(previews[0]?.diff?.after).toContain('status: refunded')
    expect(previews[0]?.links?.[0]?.url).toContain('admin.shopify.com/orders/4821')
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

    // 6. Chargeback evidence submission asks with a high-impact ToolPreview + Stripe deep link
    let t6 = 0
    await runAgent(
      cfg,
      vi.fn(async () =>
        ++t6 === 1
          ? toolUseResponse('tu-dp', 'submit_dispute_evidence', { disputeId: 'dp_901', summary: 'UPS delivered 1Z999AA10123456784 with signature.', trackingNumber: '1Z999AA10123456784' })
          : textResponse('Submitted.'),
      ),
      'respond to dispute dp_901',
      [],
      { approver },
    )
    const dispute = previews[previews.length - 1]
    expect(dispute?.impact).toBe('high')
    expect(dispute?.links?.[0]?.url).toContain('dashboard.stripe.com/disputes/dp_901')
  })
})

describe('E-Commerce refunds: money safety', () => {
  function shop(config: Record<string, unknown> = {}) {
    const backend = createMockEcommerceBackend()
    const runtime = buildPackRuntime(createEcommercePack(backend), {
      agentName: 'shop-ops',
      features: ['order-support', 'refunds', 'returns-exchanges'],
      config: { storeName: 'Northwind', currency: 'USD', refundAutoLimit: 50, refundHardCap: 500, ...config },
    })
    const cfg: AgentConfig = { name: runtime.agentName, systemPrompt: runtime.systemPrompt, tools: runtime.tools, rules: runtime.rules, defaultDecision: runtime.defaultDecision, hooks: runtime.hooks }
    const asked: string[] = []
    const approver = { requestApproval: vi.fn(async (tool: string) => { asked.push(tool); return true }) }
    const call = (tool: string, input: Record<string, unknown>) => {
      let turn = 0
      return runAgent(cfg, vi.fn(async () => (++turn === 1 ? toolUseResponse(`tu-${Math.random()}`, tool, input) : textResponse('ok'))), 'go', [], { approver })
    }
    return { backend, cfg, asked, call }
  }

  it('asks once refunds on an order add up past the auto-approve limit, even split into small ones', async () => {
    const { backend, asked, call } = shop()
    await call('issue_refund', { orderId: '4821', amount: 30, reason: 'mug' })
    expect(asked).toEqual([])
    await call('issue_refund', { orderId: '4821', amount: 30, reason: 'mug again' })
    expect(asked).toEqual(['issue_refund'])
    expect(backend.state.orders.get('4821')?.refundedAmount).toBe(60)
  })

  it('refuses a refund past what is left to refund on the order', async () => {
    const { backend, call } = shop()
    await call('issue_refund', { orderId: '4821', amount: 100, reason: 'most of it' })
    const over = await call('issue_refund', { orderId: '4821', amount: 30, reason: 'the rest and more' })
    expect(over.stopReason).toBe('denied')
    expect(backend.state.orders.get('4821')?.refundedAmount).toBe(100)
  })

  it('refuses amounts with more decimals than the currency has, and works in minor units', async () => {
    const { backend, call } = shop()
    expect((await call('issue_refund', { orderId: '4821', amount: 0.105, reason: 'odd' })).stopReason).toBe('denied')
    await call('issue_refund', { orderId: '4821', amount: 0.1, reason: 'a' })
    await call('issue_refund', { orderId: '4821', amount: 0.2, reason: 'b' })
    expect(backend.state.orders.get('4821')?.refundedAmount).toBe(0.3)
  })

  it('never keeps a secret, or any undeclared key, in the saved config', () => {
    const sel = resolvePackSelection(createEcommercePack(createMockEcommerceBackend()), {
      features: ['refunds'],
      config: { shopifyAccessToken: 'shpat_x', stripeSecretKey: 'sk_live_x', somethingElse: 'y' },
    })
    expect(JSON.stringify(sel.safeConfig)).not.toMatch(/shpat_x|sk_live_x|somethingElse/)
  })

  it('makes a refund once per idempotency key', async () => {
    const backend = createMockEcommerceBackend()
    const first = await backend.issueRefund({ orderId: '4821', amountMinor: 1000, currency: 'USD', reason: 'x', idempotencyKey: 'k1' })
    const again = await backend.issueRefund({ orderId: '4821', amountMinor: 1000, currency: 'USD', reason: 'x', idempotencyKey: 'k1' })
    expect(again).toEqual(first)
    expect(backend.state.orders.get('4821')?.refundedAmount).toBe(10)
  })

  it('passes the harness idempotency key to the backend', async () => {
    const { backend, call } = shop()
    const spy = vi.spyOn(backend, 'issueRefund')
    await call('issue_refund', { orderId: '4821', amount: 10, reason: 'x' })
    expect(spy.mock.calls[0]?.[0].idempotencyKey).toMatch(/^le_[0-9a-f]{40}$/)
  })

  it('asks before creating a return label unless the store opts in', async () => {
    const off = shop()
    await off.call('create_return_label', { orderId: '4821', sku: 'SKU-MUG-01', reason: 'broken' })
    expect(off.asked).toEqual(['create_return_label'])
    const on = shop({ autoIssueReturnLabels: true })
    await on.call('create_return_label', { orderId: '4821', sku: 'SKU-MUG-01', reason: 'broken' })
    expect(on.asked).toEqual([])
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
