import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AbilityManifestError,
  abilityKindOfManifest,
  configureAbilityPack,
  installAbility,
  isPackAbility,
  listInstalledAbilities,
  readInstalledPackConfig,
  removeAbility,
  upgradeAbility,
} from '#bin/ability-manager.js'
import { readAbilityDetails } from '#core/abilities/ability-details.js'
import type { AgentConfig, ToolPreview } from '#core/agent-config.js'
import { loadDefaultHooks, loadDefaultTools, loadRules, resolveAgentHooks, runAgent, type ModelResponse } from '#core/run-agent.js'
import { composeHooks } from '#core/security/tool-guards.js'
import { readAgentJobs } from '#core/agent-jobs.js'
import { addWorkspaceAbility, WORKSPACE_ABILITIES_DIR_ENV } from '#core/abilities/workspace-abilities.js'
import { readActauthConfig } from '#web/actauth-admin.js'
import { createAbilitiesRoutes } from '#web/http/abilities-routes.js'
import { readAgentEvals } from '#web/agent-evals.js'

process.env.LOOPENGINE_ALLOW_UNOFFICIAL_ABILITIES = '1'

const ECOM_PACK_DIR = resolve(process.cwd(), 'packages', 'agent-shopify-support')

const createdAgents: string[] = []
const tempDirs: string[] = []
let savedWorkspaceEnv: string | undefined

function uniqueAgent(prefix: string): string {
  const name = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  createdAgents.push(name)
  return name
}

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function toolUseResponse(id: string, name: string, input: Record<string, unknown>): ModelResponse {
  return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] }
}

function textResponse(text: string): ModelResponse {
  return { stop_reason: 'end_turn', content: [{ type: 'text', text }] }
}

afterEach(() => {
  while (createdAgents.length) {
    rmSync(join(process.cwd(), 'agents', createdAgents.pop()!), { recursive: true, force: true })
  }
  while (tempDirs.length) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
  if (savedWorkspaceEnv === undefined) delete process.env[WORKSPACE_ABILITIES_DIR_ENV]
  else process.env[WORKSPACE_ABILITIES_DIR_ENV] = savedWorkspaceEnv
  savedWorkspaceEnv = undefined
})

describe('Pack detection, details & manifest validation', () => {
  it('identifies Pack abilities alongside App and plain Abilities', () => {
    expect(isPackAbility(ECOM_PACK_DIR)).toBe(true)
    expect(isPackAbility({ spec: `file:${ECOM_PACK_DIR}` })).toBe(true)
    expect(abilityKindOfManifest({ pack: { features: [] } })).toBe('pack')
    expect(abilityKindOfManifest({ mcp: { url: 'https://mcp.example.com' } })).toBe('app')
    expect(abilityKindOfManifest({ tools: ['tools/foo.ts'] })).toBe('ability')

    const details = readAbilityDetails(ECOM_PACK_DIR)
    expect(details.kind).toBe('pack')
    expect(details.name).toBe('@loopengine-co/agent-shopify-support')
    expect(details.hooks).toEqual(['pii_redactor', 'reply_guard', 'refund_guard'])
    expect(details.tools.map((t) => t.name)).toEqual([
      'lookup_order',
      'send_customer_reply',
      'issue_refund',
      'create_return_label',
    ])
    expect(details.skills.map((s) => s.name)).toEqual([
      'store-policy',
      'order-status-inquiry',
      'process-refund',
      'handle-return',
    ])
    expect(details.pack?.features.map((f) => f.id)).toEqual(['order-support', 'refunds', 'returns-exchanges'])
    // Its jobs are workflows; the store policy stays a skill.
    expect(details.pack?.features.map((f) => f.workflows.map((t) => t.dir))).toEqual([['skills/order-status-inquiry'], ['skills/process-refund'], ['skills/handle-return']])
    expect(details.pack?.features.every((f) => f.skills.length === 0)).toBe(true)
    expect(details.skills.filter((s) => s.workflow).length).toBe(3)
  })

  it('rejects secret configFields, unknown packConfig keys, invalid config types, and invalid when conditions', async () => {
    const agent = uniqueAgent('pack-validate')

    // Unknown / secret key passed into packConfig is refused before writing anything.
    await expect(
      installAbility(agent, `file:${ECOM_PACK_DIR}`, {
        fetchAbilityDir: () => ECOM_PACK_DIR,
        packConfig: { stripeSecretKey: 'sk_live_nope' },
      }),
    ).rejects.toThrow(AbilityManifestError)
    expect(existsSync(join(process.cwd(), 'agents', agent))).toBe(false)

    // Negative refund limit or wrong type refused.
    await expect(
      installAbility(agent, `file:${ECOM_PACK_DIR}`, {
        fetchAbilityDir: () => ECOM_PACK_DIR,
        packConfig: { refundAutoLimit: -5 },
      }),
    ).rejects.toThrow(AbilityManifestError)
    await expect(
      installAbility(agent, `file:${ECOM_PACK_DIR}`, {
        fetchAbilityDir: () => ECOM_PACK_DIR,
        packConfig: { currency: 'BTC' },
      }),
    ).rejects.toThrow(AbilityManifestError)

    // Manifest declaring type: 'secret' inside pack.configFields is refused.
    const badPackDir = makeTempDir('bad-pack-secret-')
    writeFileSync(join(badPackDir, 'package.json'), JSON.stringify({ name: 'bad-pack', version: '1.0.0' }))
    writeFileSync(
      join(badPackDir, 'loopengine.ability.json'),
      JSON.stringify({
        loopengineVersion: '*',
        pack: {
          configFields: [{ key: 'apiKey', label: 'API Key', type: 'secret' }],
          features: [{ id: 'core', title: 'Core' }],
        },
      }),
    )
    await expect(installAbility(agent, 'bad-pack', { fetchAbilityDir: () => badPackDir })).rejects.toThrow(/cannot have type 'secret'/i)

    // Manifest with malformed actauth `when` condition is refused at install time.
    const badWhenDir = makeTempDir('bad-when-')
    mkdirSync(join(badWhenDir, 'actauth'), { recursive: true })
    writeFileSync(join(badWhenDir, 'package.json'), JSON.stringify({ name: 'bad-when-ability', version: '1.0.0' }))
    writeFileSync(join(badWhenDir, 'loopengine.ability.json'), JSON.stringify({ loopengineVersion: '*', actauth: 'actauth/rules.yml' }))
    writeFileSync(join(badWhenDir, 'actauth', 'rules.yml'), '- name: broken\n  scope: "*/*"\n  tool: foo\n  decision: deny\n  when: {}\n')
    await expect(installAbility(agent, 'bad-when-ability', { fetchAbilityDir: () => badWhenDir })).rejects.toThrow(AbilityManifestError)
  })
})

describe('End-to-end Pack ability install -> real disk-loaded runAgent()', () => {
  it('installs tools, hooks, workflows + evals, and conditional rules, and enforces all guardrails on runAgent()', async () => {
    const agent = uniqueAgent('ecom-e2e')
    const agentRoot = join(process.cwd(), 'agents', agent)

    const result = await installAbility(agent, `file:${ECOM_PACK_DIR}`, {
      fetchAbilityDir: () => ECOM_PACK_DIR,
      features: ['order-support', 'refunds'],
      packConfig: { storeName: 'Northwind', currency: 'USD', refundAutoLimit: 50, refundHardCap: 500 },
    })

    expect(result.installed).toContain('tools/lookup_order.ts')
    expect(result.installed).toContain('tools/issue_refund.ts')
    expect(result.installed).toContain('hooks/pii_redactor.ts')
    expect(result.installed).toContain('hooks/refund_guard.ts')
    expect(result.installed).toContain('skills/process-refund/')
    expect(result.installed).not.toContain('tools/create_return_label.ts')
    expect(existsSync(join(agentRoot, 'tools', 'create_return_label.ts'))).toBe(false)

    // Config placeholders rendered into SKILL.md and numeric values into actauth.yml!
    expect(readFileSync(join(agentRoot, 'skills', 'store-policy', 'SKILL.md'), 'utf8')).toContain('Northwind')
    expect(readFileSync(join(agentRoot, 'skills', 'process-refund', 'SKILL.md'), 'utf8')).toContain('`50` USD')
    expect(readAgentJobs(agentRoot).map((w) => w.id).sort()).toEqual(['order-status-inquiry', 'process-refund'])
    expect(readAgentEvals(agentRoot, 'process-refund').cases).toHaveLength(2)

    const actauth = readActauthConfig(agent)
    const hardCapRule = actauth.rules.find((r) => r.name === 'refund-hard-cap-deny')
    const autoRule = actauth.rules.find((r) => r.name === 'refund-auto-under-limit')
    expect(hardCapRule?.when).toEqual({ field: 'amount', op: 'gt', value: 500 })
    expect(autoRule?.when).toEqual({ field: 'amount', op: 'lte', value: 50 })

    // Non-secret config persisted cleanly for hooks.
    expect(readInstalledPackConfig(agent, '@loopengine-co/agent-shopify-support')).toEqual({
      store: 'sandbox',
      storeName: 'Northwind',
      currency: 'USD',
      returnWindowDays: 30,
      refundAutoLimit: 50,
      refundsPerCustomer: 2,
      refundHardCap: 500,
    })

    // Zero inline tools, rules, or hooks on AgentConfig: everything comes off disk!
    const cfg: AgentConfig = {
      name: agent,
      systemPrompt: 'You are Northwind Ops.',
    }
    expect((await loadDefaultTools(cfg)).map((t) => t.name).sort()).toEqual(['issue_refund', 'lookup_order', 'send_customer_reply'])
    expect(await loadDefaultHooks(cfg)).toBeDefined()
    expect(loadRules(cfg).rules.length).toBeGreaterThanOrEqual(5)

    // 1. lookup_order is auto-allowed AND paymentToken is redacted by disk-loaded hooks/pii_redactor.ts!
    let lookupResultText = ''
    let t1 = 0
    const rLookup = await runAgent(
      cfg,
      vi.fn(async (msgs) => {
        if (++t1 === 1) return toolUseResponse('tu-1', 'lookup_order', { orderId: '4821' })
        const last = msgs[msgs.length - 1]
        if (Array.isArray(last?.content)) lookupResultText = String(last.content[0]?.content ?? '')
        return textResponse('Order 4821 found.')
      }),
      'look up 4821',
    )
    expect(rLookup.text).toBe('Order 4821 found.')
    expect(lookupResultText).toContain('[REDACTED]')
    expect(lookupResultText).not.toContain('pm_live_secret_4242')

    // 2. Small refund ($30 <= $50) runs automatically without approval!
    const previews: Array<ToolPreview | undefined> = []
    const approver = {
      requestApproval: vi.fn(async (_tool: string, _args: unknown, _scope: unknown, _reason: string, preview?: ToolPreview) => {
        previews.push(preview)
        return true
      }),
    }
    let t2 = 0
    const rSmall = await runAgent(
      cfg,
      vi.fn(async () => (++t2 === 1 ? toolUseResponse('tu-2', 'issue_refund', { orderId: '4821', amount: 30, reason: 'broken mug' }) : textResponse('Refunded $30.'))),
      'refund $30',
      [],
      { approver },
    )
    expect(rSmall.text).toBe('Refunded $30.')
    expect(approver.requestApproval).not.toHaveBeenCalled()

    // 3. Second $30 refund on same order -> cumulative $60 > $50 -> escalated to 'ask' by disk-loaded hooks/refund_guard.ts with ToolPreview!
    let t3 = 0
    const rSplit = await runAgent(
      cfg,
      vi.fn(async () => (++t3 === 1 ? toolUseResponse('tu-3', 'issue_refund', { orderId: '4821', amount: 30, reason: 'split refund' }) : textResponse('Refunded second $30.'))),
      'refund another $30',
      [],
      { approver },
    )
    expect(rSplit.text).toBe('Refunded second $30.')
    expect(approver.requestApproval).toHaveBeenCalledTimes(1)
    expect(previews[0]?.summary).toContain('Refund USD 30.00 on order #4821 to Ada Lovelace')
    expect(previews[0]?.diff?.before).toContain('refunded: USD 30.00')
    expect(previews[0]?.diff?.after).toContain('refunded: USD 60.00')

    // 4. Amount above hard cap ($600 > $500) -> denied by conditional actauth rule!
    const rCap = await runAgent(
      cfg,
      vi.fn(async () => toolUseResponse('tu-4', 'issue_refund', { orderId: '4822', amount: 600, reason: 'too large' })),
      'refund $600',
      [],
      { approver },
    )
    expect(rCap.stopReason).toBe('denied')

    // 5. Already-refunded order (#4823) -> denied by disk-loaded hooks/refund_guard.ts!
    const rAlready = await runAgent(
      cfg,
      vi.fn(async () => toolUseResponse('tu-5', 'issue_refund', { orderId: '4823', amount: 10, reason: 'duplicate' })),
      'refund 4823',
      [],
      { approver },
    )
    expect(rAlready.stopReason).toBe('denied')

    // 6. Sub-cent amount (0.105) -> denied by disk-loaded hooks/refund_guard.ts!
    const rPrecision = await runAgent(
      cfg,
      vi.fn(async () => toolUseResponse('tu-6', 'issue_refund', { orderId: '4821', amount: 0.105, reason: 'odd cent' })),
      'refund 0.105',
      [],
      { approver },
    )
    expect(rPrecision.stopReason).toBe('denied')

    // 7. String bypass ("$1,000") -> rejected by input schema check before rules/tool!
    let badInputResult = ''
    let t7 = 0
    await runAgent(
      cfg,
      vi.fn(async (msgs) => {
        if (++t7 === 1) return toolUseResponse('tu-7', 'issue_refund', { orderId: '4822', amount: '$1,000', reason: 'bypass' })
        const last = msgs[msgs.length - 1]
        if (Array.isArray(last?.content)) badInputResult = String(last.content[0]?.content ?? '')
        return textResponse('Could not refund.')
      }),
      'bypass',
      [],
      { approver },
    )
    expect(badInputResult).toMatch(/invalid arguments.*amount.*number/i)
  })
})

describe('configureAbilityPack: live threshold updates, rule ordering, feature toggles, dirty protection', () => {
  it('updates thresholds, preserves ActAuth rule priority when re-enabling a rule, toggles features, and protects hand-edited files', async () => {
    const agent = uniqueAgent('ecom-reconfig')
    const agentRoot = join(process.cwd(), 'agents', agent)

    await installAbility(agent, `file:${ECOM_PACK_DIR}`, {
      fetchAbilityDir: () => ECOM_PACK_DIR,
      features: ['order-support', 'refunds'],
      packConfig: { storeName: 'Northwind', refundAutoLimit: 50, refundHardCap: 500 },
    })

    // 1. Set refundAutoLimit: 0 -> removes refund-auto-under-limit without changing .ts files!
    const rZero = await configureAbilityPack(agent, '@loopengine-co/agent-shopify-support', {
      fetchAbilityDir: () => ECOM_PACK_DIR,
      config: { refundAutoLimit: 0 },
    })
    expect(rZero.codeChanged).toBe(false)
    expect(rZero.removed).toContain('actauth:refund-auto-under-limit')
    expect(readActauthConfig(agent).rules.some((r) => r.name === 'refund-auto-under-limit')).toBe(false)

    // 2. Re-enable refundAutoLimit: 100 -> inserts refund-auto-under-limit BEFORE refund-ask-over-limit!
    const rHundred = await configureAbilityPack(agent, '@loopengine-co/agent-shopify-support', {
      fetchAbilityDir: () => ECOM_PACK_DIR,
      config: { refundAutoLimit: 100 },
    })
    expect(rHundred.codeChanged).toBe(false)
    expect(rHundred.added).toContain('actauth:refund-auto-under-limit')
    const refundRuleOrder = readActauthConfig(agent).rules.filter((r) => r.tool === 'issue_refund').map((r) => r.name)
    expect(refundRuleOrder).toEqual(['refund-hard-cap-deny', 'refund-auto-under-limit', 'refund-ask-over-limit'])
    expect(readFileSync(join(agentRoot, 'skills', 'process-refund', 'SKILL.md'), 'utf8')).toContain('`100` USD')
    expect(readInstalledPackConfig(agent, '@loopengine-co/agent-shopify-support').refundAutoLimit).toBe(100)

    // 3. Toggle ON returns-exchanges (default autoIssueReturnLabels: false -> ask rule)
    const rReturnsOn = await configureAbilityPack(agent, '@loopengine-co/agent-shopify-support', {
      fetchAbilityDir: () => ECOM_PACK_DIR,
      features: ['order-support', 'refunds', 'returns-exchanges'],
    })
    expect(rReturnsOn.codeChanged).toBe(true)
    expect(rReturnsOn.added).toContain('tools/create_return_label.ts')
    expect(rReturnsOn.added).toContain('skills/handle-return/')
    expect(rReturnsOn.added).toContain('actauth:return-label-ask')

    // Opt into autoIssueReturnLabels: true -> swaps ask -> allow cleanly!
    const rAutoReturn = await configureAbilityPack(agent, '@loopengine-co/agent-shopify-support', {
      fetchAbilityDir: () => ECOM_PACK_DIR,
      config: { autoIssueReturnLabels: true },
    })
    expect(rAutoReturn.removed).toContain('actauth:return-label-ask')
    expect(rAutoReturn.added).toContain('actauth:return-label-auto')

    // 4. Hand-edit a hook and a SKILL.md -> configureAbilityPack refuses to delete/overwrite dirty files without force!
    const refundGuardPath = join(agentRoot, 'hooks', 'refund_guard.ts')
    writeFileSync(refundGuardPath, readFileSync(refundGuardPath, 'utf8') + '\n// custom operator note\n')
    const rDisableRefunds = await configureAbilityPack(agent, '@loopengine-co/agent-shopify-support', {
      fetchAbilityDir: () => ECOM_PACK_DIR,
      features: ['order-support'],
    })
    expect(rDisableRefunds.refused).toContain('hooks/refund_guard.ts')
    expect(existsSync(refundGuardPath)).toBe(true)

    // With force: true, dirty file IS removed and hooks/index.ts stays valid!
    const rForce = await configureAbilityPack(agent, '@loopengine-co/agent-shopify-support', {
      fetchAbilityDir: () => ECOM_PACK_DIR,
      features: ['order-support'],
      force: true,
    })
    expect(rForce.removed).toContain('hooks/refund_guard.ts')
    expect(existsSync(refundGuardPath)).toBe(false)
    expect(readFileSync(join(agentRoot, 'hooks', 'index.ts'), 'utf8')).not.toContain('refund_guard')
  })
})

describe('Hook coexistence, composeHooks edge cases, upgrade 3-way merge & dirty-safe uninstall', () => {
  it('namespaces colliding hooks from two abilities so both run, and composes ask/deny/timeout cleanly', async () => {
    const agent = uniqueAgent('hook-coexist')
    const ab1 = makeTempDir('hook-ab1-')
    const ab2 = makeTempDir('hook-ab2-')

    for (const [dir, name, tag] of [
      [ab1, 'ab-one', 'one'],
      [ab2, 'ab-two', 'two'],
    ] as const) {
      mkdirSync(join(dir, 'hooks'), { recursive: true })
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0' }))
      writeFileSync(join(dir, 'loopengine.ability.json'), JSON.stringify({ loopengineVersion: '*', hooks: ['hooks/tag_hook.ts'] }))
      writeFileSync(
        join(dir, 'hooks', 'tag_hook.ts'),
        `import type { AgentHooks } from 'loopengine'\nexport const tagHook: AgentHooks = {\n  afterToolCall: ({ result }) => ({ result: String(result) + ':${tag}' }),\n}\n`,
      )
    }

    await installAbility(agent, 'ab-one', { fetchAbilityDir: () => ab1 })
    const r2 = await installAbility(agent, 'ab-two', { fetchAbilityDir: () => ab2 })
    expect(r2.installed).toContain('hooks/ab_two__tag_hook.ts')

    const hooks = await resolveAgentHooks({ name: agent, systemPrompt: '' })
    const out = await hooks?.afterToolCall?.({
      agent,
      tenant: 'default',
      tool: 'demo',
      args: {},
      toolUseId: '1',
      result: 'start',
      isError: false,
      durationMs: 1,
    })
    expect(out?.result).toBe('start:one:two')

    // composeHooks preserves { action: 'ask' } even with no reason, rejects non-object args, and keeps
    // each hook's own timeout (the composed one only covers the whole chain).
    const composed = composeHooks(
      { timeoutMs: 5000, beforeToolCall: () => ({ action: 'ask' }) },
      { timeoutMs: 2000, beforeToolCall: ({ args }) => ({ action: 'continue', args: { ...args, extra: 1 } }) },
    )
    expect(composed?.timeoutMs).toBeGreaterThanOrEqual(7000)
    const quick = composeHooks(
      { timeoutMs: 20, beforeToolCall: () => undefined },
      { timeoutMs: 200, beforeToolCall: async () => { await new Promise((r) => setTimeout(r, 60)); return { action: 'deny', reason: 'slow but in time' } } },
    )
    expect(await quick?.beforeToolCall?.({ agent, tenant: 'default', tool: 'x', args: {}, toolUseId: '1' })).toMatchObject({ action: 'deny', reason: 'slow but in time' })
    const beforeOut = await composed?.beforeToolCall?.({ agent, tenant: 'default', tool: 'x', args: { a: 1 }, toolUseId: '1' })
    expect(beforeOut).toEqual({ action: 'ask', args: { a: 1, extra: 1 } })

    const badComposed = composeHooks(
      { beforeToolCall: () => ({ action: 'continue', args: 'not-an-object' as unknown as Record<string, unknown> }) },
      { beforeToolCall: () => ({ action: 'continue' }) },
    )
    const badOut = await badComposed?.beforeToolCall?.({ agent, tenant: 'default', tool: 'x', args: {}, toolUseId: '1' })
    expect(badOut?.action).toBe('deny')
  })

  it('3-way merges hooks and updates conditional when rules on upgradeAbility, and protects dirty hooks & evals.json on removeAbility', async () => {
    const agent = uniqueAgent('hook-upgrade-remove')
    const agentRoot = join(process.cwd(), 'agents', agent)
    const v1 = makeTempDir('hook-v1-')
    const v2 = makeTempDir('hook-v2-')

    const makeVer = (dir: string, version: string, limit: number, hookLine: string) => {
      mkdirSync(join(dir, 'hooks'), { recursive: true })
      mkdirSync(join(dir, 'skills', 'wf-one'), { recursive: true })
      mkdirSync(join(dir, 'actauth'), { recursive: true })
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'upgradable-ability', version }))
      writeFileSync(
        join(dir, 'loopengine.ability.json'),
        JSON.stringify({ loopengineVersion: '*', hooks: ['hooks/guard.ts'], skills: ['skills/wf-one'], actauth: 'actauth/rules.yml' }),
      )
      writeFileSync(
        join(dir, 'hooks', 'guard.ts'),
        `// header\nimport type { AgentHooks } from 'loopengine'\nexport const guard: AgentHooks = {\n  beforeToolCall: () => { ${hookLine} return undefined },\n}\n// footer\n`,
      )
      writeFileSync(join(dir, 'skills', 'wf-one', 'SKILL.md'), `---\nname: wf-one\ndescription: demo\n---\nBody ${version}\n`)
      writeFileSync(join(dir, 'skills', 'wf-one', 'evals.json'), JSON.stringify({ cases: [{ id: 'c1', params: {}, createdAt: '2026-01-01T00:00:00Z' }], rounds: [] }))
      writeFileSync(
        join(dir, 'actauth', 'rules.yml'),
        `- name: cap\n  scope: "*/*"\n  tool: pay\n  decision: deny\n  when:\n    field: amount\n    op: gt\n    value: ${limit}\n`,
      )
    }

    makeVer(v1, '1.0.0', 100, '/* v1 */')
    makeVer(v2, '2.0.0', 250, '/* v2 */')

    await installAbility(agent, 'upgradable-ability', { fetchAbilityDir: () => v1 })

    // Hand-edit non-conflicting line in hooks/guard.ts
    const guardPath = join(agentRoot, 'hooks', 'guard.ts')
    writeFileSync(guardPath, readFileSync(guardPath, 'utf8').replace('// footer', '// operator custom footer'))

    const up = await upgradeAbility(agent, 'upgradable-ability', {
      fetchAbilityDir: (spec) => (spec.includes('1.0.0') ? v1 : v2),
    })
    expect(up.files).toContainEqual({ path: 'hooks/guard.ts', status: 'updated' })
    expect(up.files).toContainEqual({ path: 'actauth:cap', status: 'updated' })
    const mergedHook = readFileSync(guardPath, 'utf8')
    expect(mergedHook).toContain('/* v2 */')
    expect(mergedHook).toContain('// operator custom footer')
    expect(readActauthConfig(agent).rules.find((r) => r.name === 'cap')?.when).toEqual({ field: 'amount', op: 'gt', value: 250 })

    // Dirty evals.json and dirty hook are refused by removeAbility without force!
    writeFileSync(guardPath, mergedHook + '\n// edited after upgrade\n')
    const evalsPath = join(agentRoot, 'skills', 'wf-one', 'evals.json')
    writeFileSync(evalsPath, JSON.stringify({ cases: [{ id: 'custom-case', params: {}, createdAt: '2026-01-02T00:00:00Z' }], rounds: [] }))

    const rmSoft = removeAbility(agent, 'upgradable-ability', false)
    expect(rmSoft.refused).toContain('hooks/guard.ts')
    expect(rmSoft.refused).toContain('skills/wf-one/evals.json')
    expect(existsSync(guardPath)).toBe(true)
    expect(existsSync(evalsPath)).toBe(true)

    const rmForce = removeAbility(agent, 'upgradable-ability', true)
    expect(rmForce.refused).toEqual([])
    expect(rmForce.removed).toContain('hooks/guard.ts')
    expect(rmForce.removed).toContain('skills/wf-one/')
    expect(existsSync(guardPath)).toBe(false)
    expect(listInstalledAbilities(agent)).toEqual([])
  })
})

describe('HTTP Abilities API: kind + Pack install & PATCH /pack reconfiguration', () => {
  async function startAbilitiesServer(agentName: string) {
    let codeReloads = 0
    const routes = createAbilitiesRoutes({
      getEntry: (name) => (name === agentName ? ({ config: { name, systemPrompt: '' }, createModelCall: vi.fn() } as never) : undefined),
      secretsProtected: true,
      exitIfCodeChanged: () => {
        codeReloads++
      },
      readJsonBody: (req: IncomingMessage) =>
        new Promise((resolveBody, reject) => {
          const chunks: Buffer[] = []
          req.on('data', (c) => chunks.push(Buffer.from(c)))
          req.on('end', () => {
            try {
              resolveBody(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {})
            } catch (e) {
              reject(e)
            }
          })
          req.on('error', reject)
        }),
      readLimitedJsonBody: async () => ({}),
    })

    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
      void routes.handleAbilitiesRoute(req, res, pathname).then((handled) => {
        if (!handled) {
          res.writeHead(404)
          res.end()
        }
      })
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const port = (server.address() as { port: number }).port
    return {
      baseUrl: `http://127.0.0.1:${port}`,
      getCodeReloads: () => codeReloads,
      close: () => new Promise<void>((r) => server.close(() => r())),
    }
  }

  it('exposes kind: pack on workspace & agent abilities and supports POST install + PATCH reconfiguration', async () => {
    const agent = uniqueAgent('http-pack-agent')
    const wsDir = makeTempDir('ws-abilities-')
    savedWorkspaceEnv = process.env[WORKSPACE_ABILITIES_DIR_ENV]
    process.env[WORKSPACE_ABILITIES_DIR_ENV] = wsDir

    const wsCopy = addWorkspaceAbility(ECOM_PACK_DIR, `file:${ECOM_PACK_DIR}`)
    const srv = await startAbilitiesServer(agent)
    try {
      // 1. Workspace list tags pack: true, app: false, kind: 'pack'
      const wsRes = await fetch(`${srv.baseUrl}/abilities/workspace`)
      expect(wsRes.status).toBe(200)
      const wsBody = (await wsRes.json()) as { abilities: Array<{ name: string; app: boolean; pack: boolean; kind: string }> }
      expect(wsBody.abilities).toHaveLength(1)
      expect(wsBody.abilities[0]).toMatchObject({ name: '@loopengine-co/agent-shopify-support', app: false, pack: true, kind: 'pack' })

      // 2. POST /agents/:name/abilities installs Pack with features + config
      const postRes = await fetch(`${srv.baseUrl}/agents/${agent}/abilities`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          spec: wsCopy.spec,
          features: ['order-support', 'refunds'],
          config: { storeName: 'Orbit Goods', refundAutoLimit: 75 },
        }),
      })
      expect(postRes.status).toBe(200)
      expect(srv.getCodeReloads()).toBe(1)

      // 3. GET /agents/:name/abilities returns kind: 'pack' and persisted non-secret config
      const getRes = await fetch(`${srv.baseUrl}/agents/${agent}/abilities`)
      expect(getRes.status).toBe(200)
      const getBody = (await getRes.json()) as { abilities: Array<{ name: string; kind: string; pack?: { enabledFeatures: string[]; config: Record<string, unknown> } }> }
      expect(getBody.abilities[0]?.kind).toBe('pack')
      expect(getBody.abilities[0]?.pack?.enabledFeatures).toEqual(['order-support', 'refunds'])
      expect(getBody.abilities[0]?.pack?.config.refundAutoLimit).toBe(75)

      // 4. PATCH /agents/:name/abilities/:ability/pack config-only -> codeChanged: false (no server reload!)
      const patchCfgRes = await fetch(`${srv.baseUrl}/agents/${agent}/abilities/${encodeURIComponent('@loopengine-co/agent-shopify-support')}/pack`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ config: { refundAutoLimit: 120 } }),
      })
      expect(patchCfgRes.status).toBe(200)
      const patchCfgBody = (await patchCfgRes.json()) as { codeChanged: boolean; updated: string[] }
      expect(patchCfgBody.codeChanged).toBe(false)
      expect(patchCfgBody.updated).toContain('actauth:refund-auto-under-limit')
      expect(srv.getCodeReloads()).toBe(1)

      // 5. PATCH toggling ON returns-exchanges -> codeChanged: true (triggers server reload!)
      const patchFeatRes = await fetch(`${srv.baseUrl}/agents/${agent}/abilities/${encodeURIComponent('@loopengine-co/agent-shopify-support')}/pack`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ features: ['order-support', 'refunds', 'returns-exchanges'] }),
      })
      expect(patchFeatRes.status).toBe(200)
      const patchFeatBody = (await patchFeatRes.json()) as { codeChanged: boolean; added: string[] }
      expect(patchFeatBody.codeChanged).toBe(true)
      expect(patchFeatBody.added).toContain('tools/create_return_label.ts')
      expect(srv.getCodeReloads()).toBe(2)
    } finally {
      await srv.close()
    }
  })
})

describe('Example e-commerce pack: money safety', () => {
  async function shop(packConfig: Record<string, unknown> = {}) {
    const agent = uniqueAgent('ecom-money')
    await installAbility(agent, `file:${ECOM_PACK_DIR}`, {
      fetchAbilityDir: () => ECOM_PACK_DIR,
      features: ['order-support', 'refunds', 'returns-exchanges'],
      packConfig: { storeName: 'Northwind', currency: 'USD', refundAutoLimit: 50, refundHardCap: 500, ...packConfig },
    })
    const cfg: AgentConfig = { name: agent, systemPrompt: 'Northwind Ops.' }
    const asked: string[] = []
    const approver = { requestApproval: vi.fn(async (tool: string) => (asked.push(tool), true)) }
    const call = (tool: string, input: Record<string, unknown>) => {
      let turn = 0
      return runAgent(cfg, vi.fn(async () => (++turn === 1 ? toolUseResponse(`tu-${Math.random()}`, tool, input) : textResponse('ok'))), 'go', [], { approver })
    }
    return { agent, cfg, asked, call }
  }

  it('refuses a refund past what is left to refund on the order', async () => {
    const { asked, call } = await shop()
    await call('issue_refund', { orderId: '4821', amount: 100, reason: 'most of it' })
    expect(asked).toEqual(['issue_refund'])
    const over = await call('issue_refund', { orderId: '4821', amount: 30, reason: 'the rest and more' })
    expect(over.stopReason).toBe('denied')
  })

  it('makes a refund once per idempotency key', async () => {
    const { agent, cfg } = await shop()
    const refund = (await loadDefaultTools(cfg)).find((t) => t.name === 'issue_refund')!
    const ctx = { agentName: agent, tenant: 'default', idempotencyKey: 'le_same' } as Parameters<typeof refund.execute>[1]
    const first = (await refund.execute({ orderId: '4821', amount: 10, reason: 'x' }, ctx)) as Record<string, unknown>
    const again = (await refund.execute({ orderId: '4821', amount: 10, reason: 'x' }, ctx)) as Record<string, unknown>
    expect(again.refundId).toBe(first.refundId)
    expect(again.deduplicated).toBe(true)
    const sandbox = JSON.parse(readFileSync(join(process.cwd(), 'agents', agent, '.ecommerce-sandbox.json'), 'utf8'))
    expect(sandbox.orders['4821'].refundedMinor).toBe(1000)
  })

  it('denies every refund when the hard cap is 0', async () => {
    const { call } = await shop({ refundHardCap: 0 })
    expect((await call('issue_refund', { orderId: '4821', amount: 5, reason: 'small' })).stopReason).toBe('denied')
  })

  it('asks before creating a return label unless the store opts in', async () => {
    const off = await shop()
    await off.call('create_return_label', { orderId: '4821', sku: 'SKU-MUG-01', reason: 'broken' })
    expect(off.asked).toEqual(['create_return_label'])
    const on = await shop({ autoIssueReturnLabels: true })
    await on.call('create_return_label', { orderId: '4821', sku: 'SKU-MUG-01', reason: 'broken' })
    expect(on.asked).toEqual([])
  })
})
