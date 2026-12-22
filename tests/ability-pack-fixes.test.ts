import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AbilityManifestError, configureAbilityPack, installAbility, removeAbility, upgradeAbility } from '#bin/ability-manager.js'
import type { AgentConfig } from '#core/agent-config.js'
import { resolveAgentHooks } from '#core/run-agent.js'
import { composeHooks } from '#core/security/tool-guards.js'
import { readActauthConfig } from '#web/actauth-admin.js'

process.env.LOOPENGINE_ALLOW_UNOFFICIAL_ABILITIES = '1'

const createdAgents: string[] = []
const tempDirs: string[] = []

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

afterEach(() => {
  while (createdAgents.length) rmSync(join(process.cwd(), 'agents', createdAgents.pop()!), { recursive: true, force: true })
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

/** An ability with one hook that denies every call to `tool`, saying `why`. */
function hookAbility(name: string, version: string, hookFile: string, tool: string, why: string, extra: Record<string, unknown> = {}): string {
  const dir = makeTempDir(`${name}-`)
  mkdirSync(join(dir, 'hooks'), { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version }))
  writeFileSync(join(dir, 'loopengine.ability.json'), JSON.stringify({ loopengineVersion: '*', hooks: [`hooks/${hookFile}.ts`], ...extra }))
  const exportName = hookFile.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase())
  writeFileSync(
    join(dir, 'hooks', `${hookFile}.ts`),
    `import type { AgentHooks } from 'loopengine'\nexport const ${exportName}: AgentHooks = {\n  beforeToolCall: ({ tool }) => (tool === '${tool}' ? { action: 'deny', reason: '${why}' } : undefined),\n}\n`,
  )
  return dir
}

const ctx = (tool: string) => ({ agent: 'x', tenant: 'default', tool, args: {}, toolUseId: '1' })

describe('hooks on disk take effect without a restart, and never run stale', () => {
  it('picks up a guard installed or removed while the server runs', async () => {
    const agent = uniqueAgent('hooks-reload')
    const config: AgentConfig = { name: agent, systemPrompt: 't' }
    await installAbility(agent, 'guard-a', { fetchAbilityDir: () => hookAbility('guard-a', '1.0.0', 'guard_a', 'refund', 'A says no') })
    const first = await resolveAgentHooks(config)
    expect(await first?.beforeToolCall?.(ctx('refund'))).toMatchObject({ action: 'deny', reason: 'A says no' })
    expect(await first?.beforeToolCall?.(ctx('ship'))).toBeFalsy()

    await installAbility(agent, 'guard-b', { fetchAbilityDir: () => hookAbility('guard-b', '1.0.0', 'guard_b', 'ship', 'B says no') })
    const second = await resolveAgentHooks(config)
    expect(await second?.beforeToolCall?.(ctx('ship'))).toMatchObject({ action: 'deny', reason: 'B says no' })
  })

  it('refuses to run, saying to restart, once a loaded hook file changes in place', async () => {
    const agent = uniqueAgent('hooks-stale')
    const config: AgentConfig = { name: agent, systemPrompt: 't' }
    await installAbility(agent, 'guard-c', { fetchAbilityDir: () => hookAbility('guard-c', '1.0.0', 'guard_c', 'refund', 'C says no') })
    await resolveAgentHooks(config)
    const hookPath = join(process.cwd(), 'agents', agent, 'hooks', 'guard_c.ts')
    writeFileSync(hookPath, readFileSync(hookPath, 'utf8').replace('C says no', 'C says yes now'))
    const later = new Date(Date.now() + 5_000)
    utimesSync(hookPath, later, later)
    await expect(resolveAgentHooks(config)).rejects.toThrow(/restart the server/)
  })

  it('refuses to run when a removed hook comes back changed at the same path', async () => {
    const agent = uniqueAgent('hooks-reinstall')
    const config: AgentConfig = { name: agent, systemPrompt: 't' }
    await installAbility(agent, 'guard-e', { fetchAbilityDir: () => hookAbility('guard-e', '1.0.0', 'guard_e', 'refund', 'E v1') })
    await resolveAgentHooks(config)
    removeAbility(agent, 'guard-e')
    await resolveAgentHooks(config)
    await installAbility(agent, 'guard-e', { fetchAbilityDir: () => hookAbility('guard-e', '2.0.0', 'guard_e', 'refund', 'E v2 is different') })
    const hookPath = join(process.cwd(), 'agents', agent, 'hooks', 'guard_e.ts')
    const later = new Date(Date.now() + 5_000)
    utimesSync(hookPath, later, later)
    await expect(resolveAgentHooks(config)).rejects.toThrow(/restart the server/)
  })

  it('refuses a hooks list with an entry that is not a hooks object', async () => {
    const agent = uniqueAgent('hooks-bad-entry')
    const hooksDir = join(process.cwd(), 'agents', agent, 'hooks')
    mkdirSync(hooksDir, { recursive: true })
    writeFileSync(join(hooksDir, 'index.ts'), `import type { AgentHooks } from 'loopengine'\nconst missing = undefined as unknown as AgentHooks\nexport const hooks: AgentHooks[] = [missing]\n`)
    await expect(resolveAgentHooks({ name: agent, systemPrompt: 't' })).rejects.toThrow(/hooks\[0\] isn't a hooks object/)
  })
})

describe('composeHooks', () => {
  it('a failing notification handler never stops the others', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const seen: string[] = []
    const composed = composeHooks(
      { onRunComplete: () => { throw new Error('ability handler broke') } },
      { onRunComplete: () => { seen.push('audit') } },
    )
    await composed?.onRunComplete?.({ agent: 'x', tenant: 'default', text: 'done', resumed: false } as never)
    quiet.mockRestore()
    expect(seen).toEqual(['audit'])
  })
})

describe('the installer', () => {
  it('refuses before writing anything when hooks/index.ts has another shape', async () => {
    const agent = uniqueAgent('hooks-shape')
    const root = join(process.cwd(), 'agents', agent)
    mkdirSync(join(root, 'hooks'), { recursive: true })
    writeFileSync(join(root, 'hooks', 'index.ts'), `export const hooks = { beforeToolCall: () => undefined }\n`)
    const dir = hookAbility('guard-d', '1.0.0', 'guard_d', 'refund', 'no')
    mkdirSync(join(dir, 'tools'), { recursive: true })
    writeFileSync(join(dir, 'tools', 'do_thing.ts'), `export const doThing = { name: 'do_thing', description: 'd', input_schema: { type: 'object' }, execute: async () => 'ok' }\n`)
    const manifest = JSON.parse(readFileSync(join(dir, 'loopengine.ability.json'), 'utf8'))
    writeFileSync(join(dir, 'loopengine.ability.json'), JSON.stringify({ ...manifest, tools: ['tools/do_thing.ts'] }))
    await expect(installAbility(agent, 'guard-d', { fetchAbilityDir: () => dir })).rejects.toThrow(AbilityManifestError)
    expect(existsSync(join(root, 'tools', 'do_thing.ts'))).toBe(false)
  })

  it('refuses before writing anything when tools/index.ts has another shape', async () => {
    const agent = uniqueAgent('tools-shape')
    const root = join(process.cwd(), 'agents', agent)
    mkdirSync(join(root, 'tools'), { recursive: true })
    writeFileSync(join(root, 'tools', 'index.ts'), `export const tools = []\n`)
    const dir = makeTempDir('tools-shape-')
    mkdirSync(join(dir, 'tools'), { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'tool-ability', version: '1.0.0' }))
    writeFileSync(join(dir, 'loopengine.ability.json'), JSON.stringify({ loopengineVersion: '*', tools: ['tools/do_thing.ts'] }))
    writeFileSync(join(dir, 'tools', 'do_thing.ts'), `export const doThing = { name: 'do_thing', description: 'd', input_schema: { type: 'object' }, execute: async () => 'ok' }\n`)
    await expect(installAbility(agent, 'tool-ability', { fetchAbilityDir: () => dir })).rejects.toThrow(AbilityManifestError)
    expect(existsSync(join(root, 'tools', 'do_thing.ts'))).toBe(false)
  })

  it('removes a rule the new version drops, and keeps one that was hand-edited', async () => {
    const agent = uniqueAgent('upgrade-drops-rule')
    const make = (version: string, rules: string) => {
      const dir = makeTempDir(`rules-${version}-`)
      mkdirSync(join(dir, 'actauth'), { recursive: true })
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'rule-ability', version }))
      writeFileSync(join(dir, 'loopengine.ability.json'), JSON.stringify({ loopengineVersion: '*', actauth: 'actauth/rules.yml' }))
      writeFileSync(join(dir, 'actauth', 'rules.yml'), rules)
      return dir
    }
    const rule = (name: string, tool: string) => `- name: ${name}\n  scope: "*/*"\n  tool: ${tool}\n  decision: allow\n`
    const v1 = make('1.0.0', rule('allow-pay', 'pay') + rule('allow-ship', 'ship'))
    const v2 = make('2.0.0', rule('allow-ship', 'ship'))
    await installAbility(agent, 'rule-ability', { fetchAbilityDir: () => v1 })
    const up = await upgradeAbility(agent, 'rule-ability', { fetchAbilityDir: (spec) => (spec.includes('1.0.0') ? v1 : v2) })
    expect(up.files).toContainEqual({ path: 'actauth:allow-pay', status: 'removed' })
    expect(readActauthConfig(agent).rules.map((r) => r.name)).toEqual(['allow-ship'])
  })

  it('refuses a text setting whose name says it is a credential', async () => {
    const agent = uniqueAgent('secret-like')
    const dir = makeTempDir('secret-like-')
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'leaky-pack', version: '1.0.0' }))
    writeFileSync(
      join(dir, 'loopengine.ability.json'),
      JSON.stringify({ loopengineVersion: '*', pack: { configFields: [{ key: 'apiToken', label: 'API token', type: 'string' }], features: [{ id: 'main', title: 'Main', description: 'd' }] } }),
    )
    await expect(installAbility(agent, 'leaky-pack', { fetchAbilityDir: () => dir })).rejects.toThrow(/looks like a secret/)
  })

  it("changes a Pack's features only from the installed version, never a newer one", async () => {
    const agent = uniqueAgent('configure-pinned')
    const make = (version: string) => {
      const dir = makeTempDir(`pinned-${version}-`)
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'pinned-pack', version }))
      writeFileSync(
        join(dir, 'loopengine.ability.json'),
        JSON.stringify({ loopengineVersion: '*', pack: { features: [{ id: 'a', title: 'A', description: 'a', defaultEnabled: true }, { id: 'b', title: 'B', description: 'b' }] } }),
      )
      return dir
    }
    const v1 = make('1.0.0')
    const v2 = make('2.0.0')
    await installAbility(agent, 'pinned-pack', { fetchAbilityDir: () => v1 })
    const asked: string[] = []
    await configureAbilityPack(agent, 'pinned-pack', { features: ['a', 'b'], fetchAbilityDir: (spec) => (asked.push(spec), v1) })
    expect(asked).toEqual(['pinned-pack@1.0.0'])
    await expect(configureAbilityPack(agent, 'pinned-pack', { features: ['a'], fetchAbilityDir: () => v2 })).rejects.toThrow(/upgrade it first/)
  })
})
