import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runAgent, type ModelCall, type ModelResponse } from '#core/run-agent.js'
import type { AgentConfig } from '#core/agent-config.js'
import type { LoopEvent } from '#core/loop-events.js'
import { isTemporaryModelError, withModelFallbacks } from '#core/model-calls/model-fallback.js'
import { setSpendCheck } from '#core/security/spend-check.js'
import { openAuditDb, setAuditDb } from '#core/audit-store.js'
import { recordUsage } from '#core/usage.js'
import { SPEND_CAP_DAILY_ENV, SPEND_CAP_MONTHLY_ENV, effectiveSpendCaps, spendCapReason } from '#web/spend-caps.js'
import { editAgentFile } from '../web/agent-file-admin.js'

const ok = (t: string): ModelResponse => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: t }], usage: { input_tokens: 10, output_tokens: 5 } })
const fail = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status })

describe('falling back to another model', () => {
  it('knows a failure that passes from a mistake in the request', () => {
    expect(isTemporaryModelError(fail(429))).toBe(true)
    expect(isTemporaryModelError(fail(529))).toBe(true)
    expect(isTemporaryModelError(fail(503))).toBe(true)
    expect(isTemporaryModelError(Object.assign(new Error('reset'), { code: 'ECONNRESET' }))).toBe(true)
    expect(isTemporaryModelError(Object.assign(new Error('x'), { name: 'APIConnectionTimeoutError' }))).toBe(true)
    expect(isTemporaryModelError(fail(400))).toBe(false)
    expect(isTemporaryModelError(fail(401))).toBe(false)
    expect(isTemporaryModelError(Object.assign(new Error('aborted'), { name: 'AbortError' }))).toBe(false)
  })

  it('tries the next model on a failure that passes, says which one answered, and stops on one that won\'t', async () => {
    const second = vi.fn(async () => ok('from b'))
    const call = withModelFallbacks([
      { label: { provider: 'anthropic', model: 'a' }, call: () => async () => { throw fail(529) } },
      { label: { provider: 'openai', model: 'b' }, call: () => second },
    ])
    const res = await call([], '', [])
    expect(res.model).toEqual({ provider: 'openai', model: 'b' })
    expect(res.fallback?.from).toEqual({ provider: 'anthropic', model: 'a' })
    expect(res.fallback?.reason).toContain('HTTP 529')

    const notTried = vi.fn(async () => ok('never'))
    const strict = withModelFallbacks([
      { label: { provider: 'anthropic', model: 'a' }, call: () => async () => { throw fail(400) } },
      { label: { provider: 'openai', model: 'b' }, call: () => notTried },
    ])
    await expect(strict([], '', [])).rejects.toThrow('HTTP 400')
    expect(notTried).not.toHaveBeenCalled()
  })

  it('logs the switch in the run, and prices the call as the model that answered', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'le-fallback-'))
    setAuditDb(openAuditDb(dir))
    try {
      const events: LoopEvent[] = []
      const call = withModelFallbacks([
        { label: { provider: 'anthropic', model: 'a' }, call: () => async () => { throw fail(429) } },
        { label: { provider: 'openai', model: 'b' }, call: () => async () => ok('hello') },
      ])
      const cfg: AgentConfig = { name: 'fb', systemPrompt: 't', tools: [], rules: [], defaultDecision: 'allow', model: { provider: 'anthropic', model: 'a' } }
      const r = await runAgent(cfg, call, 'hi', [], { onEvent: (e) => events.push(e), sessionId: 's' })
      expect(r.text).toBe('hello')
      expect(events.find((e) => e.type === 'model:fallback')).toMatchObject({ type: 'model:fallback', from: { provider: 'anthropic', model: 'a' }, to: { provider: 'openai', model: 'b' } })
      const { sessionUsage } = await import('#core/usage.js')
      expect(sessionUsage('fb', 's').map((u) => `${u.provider}/${u.model}`)).toEqual(['openai/b'])
    } finally {
      setAuditDb(undefined)
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('spend caps', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'le-spend-'))
    setAuditDb(openAuditDb(dir))
  })
  afterEach(() => {
    setAuditDb(undefined)
    setSpendCheck(undefined)
    delete process.env[SPEND_CAP_DAILY_ENV]
    delete process.env[SPEND_CAP_MONTHLY_ENV]
    rmSync(dir, { recursive: true, force: true })
  })

  it("takes the agent's own caps over the workspace's, and 0 as no cap", () => {
    process.env[SPEND_CAP_DAILY_ENV] = '5'
    process.env[SPEND_CAP_MONTHLY_ENV] = '50'
    expect(effectiveSpendCaps({})).toEqual({ dailyUsd: 5, monthlyUsd: 50 })
    expect(effectiveSpendCaps({ spendCap: { dailyUsd: 1 } })).toEqual({ dailyUsd: 1, monthlyUsd: 50 })
    expect(effectiveSpendCaps({ spendCap: { dailyUsd: 0 } })).toEqual({ monthlyUsd: 50 })
  })

  it('says when an agent is at its cap, priced from models.yaml', () => {
    process.env[SPEND_CAP_DAILY_ENV] = '0.000001'
    expect(spendCapReason('capped', {})).toBeUndefined()
    // A priced model (models.yaml has claude-sonnet-5-5).
    recordUsage({ at: new Date().toISOString(), agent: 'capped', tenant: 'd', provider: 'anthropic', model: 'claude-sonnet-5-5', inputTokens: 1000, outputTokens: 1000 })
    expect(spendCapReason('capped', {})).toMatch(/reached its spend cap: \$\d+\.\d\d on models in the last 24 hours/)
    expect(spendCapReason('someone-else', {})).toBeUndefined()
  })

  it('discounts cached input tokens when checking spend caps', () => {
    // gpt-6.2-sol: $2/1M input, $0.10/1M cached_input.
    // 1M input tokens with 950k cached = 50k * $2 + 950k * $0.10 = $0.195 (not $2.00).
    recordUsage({
      at: new Date().toISOString(),
      agent: 'cached-agent',
      tenant: 'd',
      provider: 'openai',
      model: 'gpt-6.2-sol',
      inputTokens: 1_000_000,
      cachedInputTokens: 950_000,
      outputTokens: 0,
    })
    expect(spendCapReason('cached-agent', { spendCap: { dailyUsd: 0.5 } })).toBeUndefined()
    expect(spendCapReason('cached-agent', { spendCap: { dailyUsd: 0.15 } })).toMatch(/reached its spend cap: \$0\.20/)
  })

  it('stops a run before its next model call, with a reason and an event', async () => {
    setSpendCheck((agent) => (agent === 'capped' ? 'capped reached its spend cap' : undefined))
    const events: LoopEvent[] = []
    const model: ModelCall = vi.fn(async () => ok('should not be called'))
    const cfg: AgentConfig = { name: 'capped', systemPrompt: 't', tools: [], rules: [], defaultDecision: 'allow' }
    const r = await runAgent(cfg, model, 'hi', [], { onEvent: (e) => events.push(e) })
    expect(r.stopReason).toBe('spend_cap')
    expect(r.text).toBe('Stopped: capped reached its spend cap')
    expect(model).not.toHaveBeenCalled()
    expect(events).toContainEqual({ type: 'spend:capped', reason: 'capped reached its spend cap' })
  })
})

describe("editing an agent's model keeps what the form doesn't edit", () => {
  const name = 'model-reliability-fixture'
  const agentDir = join(process.cwd(), 'agents', name)
  afterEach(() => rmSync(agentDir, { recursive: true, force: true }))

  it('keeps timeoutMs, maxRetries and fallbacks it was not given, and sets or clears fallbacks when given', () => {
    mkdirSync(agentDir, { recursive: true })
    writeFileSync(join(agentDir, 'index.ts'), `import type { AgentConfig } from 'loopengine'

export const config: AgentConfig = {
  name: '${name}',
  systemPrompt: 'x',
  model: { provider: 'anthropic', model: 'claude-sonnet-5', timeoutMs: 60000, maxRetries: 5, fallbacks: [{ provider: 'openai', model: 'gpt-x' }] },
}
`)
    editAgentFile(name, { model: { provider: 'anthropic', model: 'claude-opus-5' } })
    let src = readFileSync(join(agentDir, 'index.ts'), 'utf8')
    expect(src).toContain("model: 'claude-opus-5'")
    expect(src).toContain('timeoutMs: 60000')
    expect(src).toContain('maxRetries: 5')
    expect(src).toContain("fallbacks: [{ provider: 'openai', model: 'gpt-x' }]")

    const result = editAgentFile(name, { model: { provider: 'anthropic', model: 'claude-opus-5', fallbacks: [{ provider: 'deepseek', model: 'deepseek-v4' }] } })
    expect(result.model?.fallbacks).toEqual([{ provider: 'deepseek', model: 'deepseek-v4' }])
    src = readFileSync(join(agentDir, 'index.ts'), 'utf8')
    expect(src).toContain("fallbacks: [{ provider: 'deepseek', model: 'deepseek-v4' }]")
    expect(src).not.toContain('gpt-x')

    editAgentFile(name, { model: { provider: 'anthropic', model: 'claude-opus-5', fallbacks: null } })
    src = readFileSync(join(agentDir, 'index.ts'), 'utf8')
    expect(src).not.toContain('fallbacks')
    expect(src).toContain('maxRetries: 5')
  })
})
