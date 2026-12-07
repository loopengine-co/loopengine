import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runAgent, type ModelCall, type ModelResponse } from '#core/run-agent.js'
import type { AgentConfig, ToolDefinition } from '#core/agent-config.js'
import { FileSchedulerStore, listScheduledTasks, setSchedulerStore } from '#core/scheduler.js'
import { FileTriggerStore, listTriggers, setTriggerStore } from '#core/workflow-triggers.js'
import { readWorkflow } from '#core/workflows.js'
import { addActauthRule, readActauthConfig, updateActauthRule } from '#web/actauth-admin.js'
import { readEvals } from '#web/workflow-evidence.js'
import { readSkill, writeSkill } from '#web/skills-admin.js'
import {
  PackValidationError,
  buildPackRuntime,
  clearCatalogPacks,
  composeHooks,
  definePack,
  getCatalogPack,
  listCatalogPacks,
  registerPack,
  resolvePackSelection,
  summarizePack,
  type PackDefinition,
} from '#packs/index.js'

function toolUseResponse(id: string, name: string, input: Record<string, unknown>): ModelResponse {
  return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] }
}

function textResponse(text: string): ModelResponse {
  return { stop_reason: 'end_turn', content: [{ type: 'text', text }] }
}

function mockReq(method: string, url: string): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage
  req.method = method
  req.url = url
  req.headers = {}
  return req
}

function mockRes() {
  let status = 0
  let body = ''
  const res = {
    writableEnded: false,
    writeHead(s: number) {
      status = s
      return res
    },
    end(chunk?: string) {
      if (chunk) body += chunk
      res.writableEnded = true
      return res
    },
  } as unknown as ServerResponse
  return {
    res,
    status: () => status,
    json: () => JSON.parse(body),
  }
}

const origCwd = process.cwd()
const tempDirs: string[] = []
function makeTempDir(prefix = 'loopengine-pack-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function makeTempAgentWorkspace(agentName: string): { root: string; agentDir: string; schedDir: string } {
  const root = makeTempDir('loopengine-ws-')
  const dir = join(root, 'agents', agentName)
  const schedDir = join(root, '.scheduler')
  mkdirSync(dir, { recursive: true })
  mkdirSync(schedDir, { recursive: true })
  process.chdir(root)
  setSchedulerStore(new FileSchedulerStore(schedDir))
  setTriggerStore(new FileTriggerStore(schedDir))
  return { root, agentDir: dir, schedDir }
}

function makeSamplePack(): PackDefinition {
  return definePack({
    id: 'shop-ops',
    name: 'E-Commerce Operations',
    version: '1.0.0',
    description: 'Order support, refunds, and low-stock monitoring with policy guardrails.',
    category: 'ecommerce',
    tags: ['shopify', 'support', 'refunds'],
    systemPrompt: (cfg) => `You operate ${cfg.storeName ?? 'the store'} (${cfg.currency ?? 'USD'}).`,
    configFields: [
      { key: 'storeName', label: 'Store name', type: 'string', required: true, default: 'Acme Shop' },
      { key: 'currency', label: 'Currency', type: 'select', options: ['USD', 'EUR', 'GBP'], default: 'USD' },
      { key: 'shopifyToken', label: 'Shopify API token', type: 'secret', envVar: 'SHOPIFY_API_TOKEN' },
    ],
    sharedTools: [
      {
        name: 'lookup_order',
        description: 'Look up an order by number',
        safe: true,
        input_schema: { type: 'object', properties: { orderId: { type: 'string' } } },
        execute: async (input) => ({ orderId: input.orderId, total: 89, status: 'paid' }),
      },
    ],
    sharedPolicies: [
      { name: 'allow-lookup-order', tool: 'lookup_order', decision: 'allow' },
    ],
    sharedSkills: [
      {
        id: 'brand-voice',
        description: 'Store brand voice and escalation rules',
        body: (cfg) => `Always represent ${cfg.storeName} warmly and quote amounts in ${cfg.currency}.`,
      },
    ],
    features: [
      {
        id: 'refunds',
        title: 'Refund Processing',
        description: 'Auto-approve small refunds and escalate larger refunds for human approval.',
        defaultEnabled: true,
        configFields: [
          { key: 'refundAutoLimit', label: 'Auto-approve ceiling', type: 'number', default: 50 },
        ],
        tools: [
          {
            name: 'issue_refund',
            description: 'Issue a refund on an order',
            input_schema: { type: 'object', properties: { orderId: { type: 'string' }, amount: { type: 'number' } } },
            preview: (input) => ({
              summary: `Refund $${input.amount} on order #${input.orderId}`,
              impact: Number(input.amount) > 50 ? 'high' : 'low',
              fields: [{ label: 'Amount', value: `$${input.amount}` }],
            }),
            execute: async (input) => ({ refunded: true, orderId: input.orderId, amount: input.amount }),
          },
        ],
        policies: [
          {
            name: 'refund-auto-under-limit',
            tool: 'issue_refund',
            decision: 'allow',
            enabled: (cfg) => Number(cfg.refundAutoLimit ?? 0) > 0,
            when: (cfg) => ({ field: 'amount', op: 'lte', value: Number(cfg.refundAutoLimit ?? 50) }),
          },
          {
            name: 'refund-ask-over-limit',
            tool: 'issue_refund',
            decision: 'ask',
          },
        ],
        workflows: [
          {
            id: 'handle-refund',
            title: 'Handle Refund Request',
            description: 'Verify eligibility and issue or escalate a customer refund',
            instructions: (cfg) => `Inspect order $order_id. Auto-approve refunds up to $${cfg.refundAutoLimit} ${cfg.currency}.`,
            parameters: {
              order_id: { description: 'Order identifier', required: true },
              reason: { description: 'Customer reason', required: false },
            },
            allowedTools: ['lookup_order', 'issue_refund'],
            trigger: {
              name: 'Shopify Refund Webhook',
              sender: 'shopify',
              mapping: { order_id: 'order_id' },
            },
            evals: [{ params: { order_id: '4821', reason: 'damaged item' } }],
          },
        ],
        integrations: [{ id: 'shopify', title: 'Shopify', required: true, envVars: ['SHOPIFY_API_TOKEN'] }],
      },
      {
        id: 'low-stock',
        title: 'Low-Stock Alerts',
        description: 'Daily inventory scan that flags low-stock SKUs.',
        defaultEnabled: false,
        workflows: [
          {
            id: 'daily-stock-check',
            title: 'Daily Low-Stock Digest',
            description: 'Scan inventory and report SKUs below safety stock',
            instructions: 'Check inventory levels and list SKUs below threshold.',
            schedule: { every: '1d', at: '09:00', notify: true, paused: true },
          },
        ],
        policies: [
          { name: 'allow-inventory-read', tool: 'list_inventory', decision: 'allow' },
        ],
      },
    ],
    hooks: {
      beforeToolCall: ({ tool, args }) => {
        if (tool === 'issue_refund' && Number(args.amount) <= 0) {
          return { action: 'deny', reason: 'refund amount must be positive' }
        }
        return undefined
      },
    },
  })
}

afterEach(() => {
  process.chdir(origCwd)
  clearCatalogPacks()
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('deterministic lifecycle hooks in runAgent', () => {
  it('supports beforeToolCall arg mutation, deny, escalation to ask with preview, and fail-closed on throw', async () => {
    const executedInputs: Record<string, unknown>[] = []
    const tool: ToolDefinition = {
      name: 'send_credit',
      description: 'Grant store credit',
      input_schema: { type: 'object' },
      preview: (input) => ({ summary: `Credit $${input.amount} to ${input.email}`, impact: 'high' }),
      execute: async (input) => {
        executedInputs.push(input)
        return { ok: true, ssn: '123-45-6789', amount: input.amount }
      },
    }

    // 1. Mutate args + afterToolCall redaction + onRunComplete.
    const completed: Array<{ text: string; resumed: boolean }> = []
    let turn = 0
    const seenToolOutputs: string[] = []
    const model1: ModelCall = vi.fn(async (msgs) => {
      turn++
      if (turn === 1) return toolUseResponse('tu-1', 'send_credit', { email: '  ADA@EXAMPLE.COM ', amount: 25 })
      const last = msgs[msgs.length - 1]
      if (Array.isArray(last?.content)) {
        for (const b of last.content) {
          if (b.type === 'tool_result' && typeof b.content === 'string') seenToolOutputs.push(b.content)
        }
      }
      return textResponse('Credited.')
    })

    const cfg1: AgentConfig = {
      name: 'hook-agent',
      systemPrompt: 'test',
      tools: [tool],
      rules: [],
      defaultDecision: 'allow',
      hooks: {
        beforeToolCall: ({ args }) => ({
          action: 'continue',
          args: { ...args, email: String(args.email).trim().toLowerCase() },
        }),
        afterToolCall: ({ result }) => {
          const obj = result as Record<string, unknown>
          return { result: { ...obj, ssn: '[REDACTED]' } }
        },
        onRunComplete: (ctx) => {
          completed.push({ text: ctx.text, resumed: ctx.resumed })
        },
      },
    }
    const r1 = await runAgent(cfg1, model1, 'credit Ada')
    expect(r1.text).toBe('Credited.')
    expect(executedInputs).toEqual([{ email: 'ada@example.com', amount: 25 }])
    expect(seenToolOutputs[0]).toContain('[REDACTED]')
    expect(seenToolOutputs[0]).not.toContain('123-45-6789')
    expect(completed).toEqual([{ text: 'Credited.', resumed: false }])

    // 2. beforeToolCall escalates an 'allow' tool to 'ask' -> triggers preview, onApprovalRequested, and onApprovalResolved.
    const approvalEvents: string[] = []
    let t2 = 0
    const model2: ModelCall = vi.fn(async () => {
      t2++
      return t2 === 1 ? toolUseResponse('tu-2', 'send_credit', { email: 'vip@example.com', amount: 999 }) : textResponse('Approved!')
    })
    const liveApprover = {
      requestApproval: vi.fn(async (_tool, _args, _scope, _reason, preview?: { summary: string }) => {
        approvalEvents.push(`approver:${preview?.summary}`)
        return true
      }),
    }
    const r2 = await runAgent(
      {
        ...cfg1,
        hooks: {
          beforeToolCall: ({ args }) => (Number(args.amount) > 500 ? { action: 'ask', reason: 'VIP high credit' } : undefined),
          onApprovalRequested: (ctx) => {
            approvalEvents.push(`requested:${ctx.preview?.summary}`)
          },
          onApprovalResolved: (ctx) => {
            approvalEvents.push(`resolved:${ctx.decision}`)
          },
        },
      },
      model2,
      'credit VIP',
      [],
      { approver: liveApprover },
    )
    expect(r2.text).toBe('Approved!')
    expect(approvalEvents).toEqual([
      'requested:Credit $999 to vip@example.com',
      'approver:Credit $999 to vip@example.com',
      'resolved:approve',
    ])

    // 3. beforeToolCall deny + fail-closed on exception.
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const rDeny = await runAgent(
      {
        ...cfg1,
        hooks: { beforeToolCall: () => ({ action: 'deny', reason: 'blocked customer' }) },
      },
      vi.fn(async () => toolUseResponse('tu-3', 'send_credit', { email: 'bad@example.com', amount: 10 })),
      'credit bad',
    )
    expect(rDeny.stopReason).toBe('denied')

    const rThrow = await runAgent(
      {
        ...cfg1,
        hooks: {
          beforeToolCall: () => {
            throw new Error('fraud service unreachable')
          },
        },
      },
      vi.fn(async () => toolUseResponse('tu-4', 'send_credit', { email: 'x@example.com', amount: 10 })),
      'credit x',
    )
    expect(rThrow.stopReason).toBe('denied')
    consoleError.mockRestore()
  })

  it('composeHooks chains args, results, escalation, and deny short-circuiting', async () => {
    const composed = composeHooks(
      {
        beforeToolCall: ({ args }) => ({ args: { ...args, step1: true }, action: 'ask', reason: 'needs review' }),
        afterToolCall: ({ result }) => ({ result: `${result}-a` }),
      },
      {
        beforeToolCall: ({ args }) => ({ args: { ...args, step2: true } }),
        afterToolCall: ({ result }) => ({ result: `${result}-b` }),
      },
    )!
    const before = await composed.beforeToolCall!({ agent: 'a', tenant: 't', tool: 'x', args: {}, toolUseId: '1' })
    expect(before).toEqual({ action: 'ask', args: { step1: true, step2: true }, reason: 'needs review' })
    const after = await composed.afterToolCall!({ agent: 'a', tenant: 't', tool: 'x', args: {}, toolUseId: '1', result: 'ok', isError: false, durationMs: 1 })
    expect(after).toEqual({ result: 'ok-a-b' })
  })
})

describe('actauth-admin conditional when rules', () => {
  it('reads, writes, and updates conditional when rules while preserving YAML comments', () => {
    const agentName = 'actauth-when-test'
    const { agentDir: dir } = makeTempAgentWorkspace(agentName)
    writeFileSync(join(dir, 'actauth.yml'), '# keep this comment\ndefault_decision: ask\nrules: []\n')

    addActauthRule(agentName, {
      name: 'small-refunds',
      scope: '*/*',
      tool: 'issue_refund',
      decision: 'allow',
      when: { field: 'amount', op: 'lte', value: 50 },
    })

    const afterAdd = readActauthConfig(agentName)
    expect(afterAdd.rules[0]).toEqual({
      name: 'small-refunds',
      scope: '*/*',
      tool: 'issue_refund',
      decision: 'allow',
      when: { field: 'amount', op: 'lte', value: 50 },
    })
    expect(readFileSync(join(dir, 'actauth.yml'), 'utf8')).toContain('# keep this comment')

    updateActauthRule(agentName, 'small-refunds', {
      scope: '*/*',
      tool: 'issue_refund',
      decision: 'allow',
      when: { field: 'amount', op: 'lte', value: 100 },
    })
    expect(readActauthConfig(agentName).rules[0]!.when).toEqual({ field: 'amount', op: 'lte', value: 100 })
  })
})

describe('Pack standard, runtime builder, and catalog', () => {
  it('validates pack definitions and supports in-memory buildPackRuntime with dynamic refund thresholds', async () => {
    expect(() => definePack({ id: 'Bad Id', name: 'x', version: '1.0.0', description: 'd', features: [] })).toThrow(PackValidationError)

    const pack = makeSamplePack()
    registerPack(pack)
    expect(listCatalogPacks()).toHaveLength(1)
    expect(getCatalogPack('shop-ops')?.name).toBe('E-Commerce Operations')
    expect(summarizePack(pack).features.map((f) => f.id)).toEqual(['refunds', 'low-stock'])

    const runtime = buildPackRuntime(pack, {
      agentName: 'demo-shop',
      features: ['refunds'],
      config: { storeName: 'Northwind', refundAutoLimit: 50 },
    })
    const agentCfg: AgentConfig = {
      name: runtime.agentName,
      systemPrompt: runtime.systemPrompt,
      tools: runtime.tools,
      rules: runtime.rules,
      defaultDecision: runtime.defaultDecision,
      hooks: runtime.hooks,
    }

    // $30 refund -> auto-allowed by dynamic when(config) rule!
    let turnSmall = 0
    const rSmall = await runAgent(
      agentCfg,
      vi.fn(async () => (++turnSmall === 1 ? toolUseResponse('t1', 'issue_refund', { orderId: '1001', amount: 30 }) : textResponse('Refunded $30.'))),
      'refund $30',
    )
    expect(rSmall.text).toBe('Refunded $30.')

    // $89 refund -> pauses for durable approval WITH ToolPreview!
    const durableApprover = { requestDurableApproval: vi.fn(() => ({ pendingId: 'p-89' })) }
    const rLarge = await runAgent(
      agentCfg,
      vi.fn(async () => toolUseResponse('t2', 'issue_refund', { orderId: '4821', amount: 89 })),
      'refund $89',
      [],
      { approver: durableApprover },
    )
    expect(rLarge.stopReason).toBe('pending_approval')
    expect(rLarge.pending?.outstanding[0]?.preview?.summary).toBe('Refund $89 on order #4821')

    // $0 refund -> denied deterministically by pack's beforeToolCall hook!
    const rZero = await runAgent(
      agentCfg,
      vi.fn(async () => toolUseResponse('t3', 'issue_refund', { orderId: '4821', amount: 0 })),
      'refund $0',
    )
    expect(rZero.stopReason).toBe('denied')

    // Resolution separates secrets from safeConfig.
    const sel = resolvePackSelection(pack, { config: { storeName: 'Northwind', shopifyToken: 'shpat_secret' } })
    expect(sel.safeConfig).not.toHaveProperty('shopifyToken')
    expect(sel.envVars).toEqual({ SHOPIFY_API_TOKEN: 'shpat_secret' })
  })
})
