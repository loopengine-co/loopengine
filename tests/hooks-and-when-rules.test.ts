import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runAgent, type ModelCall, type ModelResponse } from '#core/run-agent.js'
import type { AgentConfig, ToolDefinition } from '#core/agent-config.js'
import { FileSchedulerStore, setSchedulerStore } from '#core/scheduler.js'
import { FileAgentTriggerStore, setAgentTriggerStore } from '#core/agent-triggers.js'
import { addActauthRule, readActauthConfig, updateActauthRule } from '#web/actauth-admin.js'
import { composeHooks } from '#core/security/tool-guards.js'

function toolUseResponse(id: string, name: string, input: Record<string, unknown>): ModelResponse {
  return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] }
}

function textResponse(text: string): ModelResponse {
  return { stop_reason: 'end_turn', content: [{ type: 'text', text }] }
}

const origCwd = process.cwd()
const tempDirs: string[] = []
function makeTempDir(prefix = 'loopengine-hooks-'): string {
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
  setAgentTriggerStore(new FileAgentTriggerStore(schedDir))
  return { root, agentDir: dir, schedDir }
}

afterEach(() => {
  process.chdir(origCwd)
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
