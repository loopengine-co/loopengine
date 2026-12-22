import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { OFFICIAL_PRESETS, PresetError, configuredPresetSpecs, presetSpecs, readPresetManifest } from '#core/presets.js'
import { PresetSettingsError, describePresetSettings, loadPresets, savePresetSettings } from '#web/presets-admin.js'
import { getSecretStore, setSecretStore, type SecretStore } from '#core/security/secret-store.js'
import { addWorkspaceAbility, WORKSPACE_ABILITIES_DIR_ENV } from '#core/abilities/workspace-abilities.js'
import { createAbilitiesRoutes } from '#web/http/abilities-routes.js'

const ECOM = resolve(process.cwd(), 'packages/agent-shopify-support')
const SHOPIFY_PRESET = resolve(process.cwd(), 'packages/preset-shopify')

/** npm as tests see it: LoopEngine's own packages, from their source in
 * packages/ (a copy each time, as a real fetch gives, its parent removed
 * after); anything else can't be fetched. */
async function officialFetch(spec: string): Promise<string> {
  const from = spec.startsWith('@loopengine-co/preset-shopify') ? SHOPIFY_PRESET : spec.startsWith('@loopengine-co/agent-shopify-support') ? ECOM : undefined
  if (!from) throw new Error(`Could not fetch '${spec}'`)
  const pkg = join(mkdtempSync(join(tmpdir(), 'le-npm-')), 'package')
  cpSync(from, pkg, { recursive: true })
  return pkg
}

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'le-presets-')) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function preset(at: string, manifest: unknown): string {
  mkdirSync(at, { recursive: true })
  writeFileSync(join(at, 'loopengine.preset.json'), JSON.stringify(manifest))
  return at
}

describe('a preset', () => {
  it('reads its title, tagline and agents, a relative folder made absolute from its own', () => {
    const p = preset(join(dir, 'preset-x'), { title: 'LoopEngine for X', tagline: 'Agents for X.', agents: [{ spec: 'file:../agent-a' }, '@acme/agent-b'] })
    expect(readPresetManifest(p)).toEqual({ title: 'LoopEngine for X', tagline: 'Agents for X.', agents: [{ spec: `file:${join(dir, 'agent-a')}` }, { spec: '@acme/agent-b' }] })
  })

  it('refuses one with no title or no agents', () => {
    expect(() => readPresetManifest(preset(join(dir, 'a'), { agents: [{ spec: 'x' }] }))).toThrow(PresetError)
    expect(() => readPresetManifest(preset(join(dir, 'b'), { title: 'T', agents: [] }))).toThrow(PresetError)
    expect(() => readPresetManifest(dir)).toThrow(/no loopengine.preset.json/)
  })

  it('is set by LOOPENGINE_PRESETS, else LoopEngine\'s own on npm (LoopEngine for Shopify)', () => {
    expect(configuredPresetSpecs({ LOOPENGINE_PRESETS: '@everymarket/preset, @loopengine-co/preset-shopify' })).toEqual(['@everymarket/preset', '@loopengine-co/preset-shopify'])
    expect(configuredPresetSpecs({})).toBeUndefined()
    expect(OFFICIAL_PRESETS).toEqual([{ spec: '@loopengine-co/preset-shopify', title: 'LoopEngine for Shopify' }])
    // The title shown without fetching is the published preset's own.
    expect(readPresetManifest(SHOPIFY_PRESET).title).toBe(OFFICIAL_PRESETS[0]!.title)
  })
})

describe('loadPresets', () => {
  it('describes each agent by its role and summary', async () => {
    const [shopify] = await loadPresets({ specs: ['@loopengine-co/preset-shopify'], fetchDir: officialFetch })
    expect(shopify!.title).toBe('LoopEngine for Shopify')
    expect(shopify!.agents).toEqual([expect.objectContaining({ name: '@loopengine-co/agent-shopify-support', role: 'Shopify Support Agent', sandbox: true, summary: expect.stringContaining('refunds') })])
  })

  it('fetches a published preset like an install, and refuses one whose agents are folders in it', async () => {
    const fetchDir = async (spec: string) => {
      const work = mkdtempSync(join(tmpdir(), 'le-preset-fetch-'))
      const pkg = join(work, 'package')
      if (spec === '@everymarket/preset') preset(pkg, { title: 'LoopEngine for Everymarket', agents: [{ spec: '@everymarket/agent-cs' }] })
      else if (spec === '@bad/preset') preset(pkg, { title: 'Bad', agents: [{ spec: 'file:./inside' }] })
      // An agent: a copy, as a real fetch gives (its folder's parent is
      // removed once read, so never the repo's own).
      else cpSync(ECOM, pkg, { recursive: true })
      return pkg
    }
    const [em, bad] = await loadPresets({ specs: ['@everymarket/preset', '@bad/preset'], fetchDir })
    expect(em!.title).toBe('LoopEngine for Everymarket')
    expect(em!.agents[0]).toMatchObject({ spec: '@everymarket/agent-cs', role: 'Shopify Support Agent' })
    expect(bad!.error).toMatch(/must be packages, not folders/)
  })
})

describe('GET /packs with presets', () => {
  const origAbilities = process.env[WORKSPACE_ABILITIES_DIR_ENV]
  afterEach(() => {
    if (origAbilities === undefined) delete process.env[WORKSPACE_ABILITIES_DIR_ENV]
    else process.env[WORKSPACE_ABILITIES_DIR_ENV] = origAbilities
  })

  it("marks a preset's agent the workspace already has, with its own copy to hire from", async () => {
    process.env[WORKSPACE_ABILITIES_DIR_ENV] = join(dir, 'abilities')
    const routes = createAbilitiesRoutes({ getEntry: () => undefined, secretsProtected: true, exitIfCodeChanged: () => {}, readJsonBody: async () => ({}), readLimitedJsonBody: async () => ({}), fetchAddDir: officialFetch })
    const call = async () => {
      let body = ''
      const res = { writeHead: () => res, setHeader: () => res, end: (c?: string) => { body = String(c ?? '') } } as unknown as ServerResponse
      await routes.handleAbilitiesRoute({ method: 'GET', url: '/packs', headers: {} } as unknown as IncomingMessage, res, '/packs')
      return JSON.parse(body) as { presets: Array<{ title: string; agents: Array<{ name: string; installed: boolean; spec: string }> }>; others: unknown[] }
    }
    const before = await call()
    const shopify = before.presets.find((p) => p.title === 'LoopEngine for Shopify')!
    expect(shopify.agents[0]).toMatchObject({ name: '@loopengine-co/agent-shopify-support', installed: false })

    addWorkspaceAbility(ECOM, `file:${ECOM}`)
    const after = await call()
    const agent = after.presets.find((p) => p.title === 'LoopEngine for Shopify')!.agents[0]!
    expect(agent.installed).toBe(true)
    expect(agent.spec).toContain(join(dir, 'abilities'))
    expect(after.others).toEqual([])
  })

  it('says which agents were hired from a ready-made agent', async () => {
    process.env[WORKSPACE_ABILITIES_DIR_ENV] = join(dir, 'abilities')
    addWorkspaceAbility(ECOM, `file:${ECOM}`)
    const cwd = process.cwd()
    mkdirSync(join(dir, 'agents', 'shop-support'), { recursive: true })
    writeFileSync(join(dir, 'agents', 'shop-support', '.loopengine-abilities.json'), JSON.stringify({
      '@loopengine-co/agent-shopify-support': { name: '@loopengine-co/agent-shopify-support', version: '1.0.0', spec: `file:${ECOM}`, tools: [], skills: [], actauthRules: [], env: [], pack: { enabledFeatures: [], config: {} } },
    }))
    process.chdir(dir)
    try {
      const routes = createAbilitiesRoutes({
        getEntry: ((name: string) => (name === 'shop-support' ? { config: { name, displayName: 'Shopify Support' } } : undefined)) as never,
        listAgents: () => ['shop-support', 'other'],
        secretsProtected: true, exitIfCodeChanged: () => {}, readJsonBody: async () => ({}), readLimitedJsonBody: async () => ({}), fetchAddDir: officialFetch,
      })
      let body = ''
      const res = { writeHead: () => res, setHeader: () => res, end: (c?: string) => { body = String(c ?? '') } } as unknown as ServerResponse
      await routes.handleAbilitiesRoute({ method: 'GET', url: '/packs', headers: {} } as unknown as IncomingMessage, res, '/packs')
      const agent = (JSON.parse(body) as { presets: Array<{ title: string; agents: Array<{ hiredAs?: unknown }> }> }).presets.find((p) => p.title === 'LoopEngine for Shopify')!.agents[0]!
      expect(agent.hiredAs).toEqual([{ agent: 'shop-support', displayName: 'Shopify Support' }])
    } finally {
      process.chdir(cwd)
    }
  })
})

describe('Settings → Presets', () => {
  class MemoryStore implements SecretStore {
    shared = new Map<string, string>()
    readAgentValues() { return {} }
    setShared(name: string, value: string) { this.shared.set(name, value) }
    unsetShared(name: string) { this.shared.delete(name) }
    setAgent() {}
    unsetAgent() {}
  }
  let original: SecretStore
  let store: MemoryStore
  const before = process.env.LOOPENGINE_PRESETS
  beforeEach(() => {
    original = getSecretStore()
    store = new MemoryStore()
    setSecretStore(store)
    delete process.env.LOOPENGINE_PRESETS
  })
  afterEach(() => {
    setSecretStore(original)
    if (before === undefined) delete process.env.LOOPENGINE_PRESETS
    else process.env.LOOPENGINE_PRESETS = before
  })

  it('"builtin" stands for the presets LoopEngine ships, kept beside the workspace\'s own', () => {
    const shipped = OFFICIAL_PRESETS.map((p) => p.spec)
    expect(presetSpecs({})).toEqual(shipped)
    expect(presetSpecs({ LOOPENGINE_PRESETS: 'builtin,github:acme/preset,github:acme/preset' })).toEqual([...shipped, 'github:acme/preset'])
    expect(presetSpecs({ LOOPENGINE_PRESETS: 'github:acme/preset' })).toEqual(['github:acme/preset'])
  })

  it('saves the workspace\'s presets into LOOPENGINE_PRESETS, with or without LoopEngine\'s', async () => {
    expect(describePresetSettings()).toMatchObject({ specs: [], includeBuiltIn: true, builtIn: expect.arrayContaining(['LoopEngine for Shopify']) })
    await savePresetSettings({ specs: ['github:VG-IT/loopengine-everymarket-preset'], includeBuiltIn: true })
    expect(store.shared.get('LOOPENGINE_PRESETS')).toBe('builtin,github:VG-IT/loopengine-everymarket-preset')
    expect(process.env.LOOPENGINE_PRESETS).toBe('builtin,github:VG-IT/loopengine-everymarket-preset')
    expect(describePresetSettings()).toMatchObject({ specs: ['github:VG-IT/loopengine-everymarket-preset'], includeBuiltIn: true })

    await savePresetSettings({ specs: ['@everymarket/preset@1.2.0', ' @everymarket/preset@1.2.0 '], includeBuiltIn: false })
    expect(process.env.LOOPENGINE_PRESETS).toBe('@everymarket/preset@1.2.0')
    expect(describePresetSettings().includeBuiltIn).toBe(false)

    // Only LoopEngine's again: the setting goes, and the default is back.
    await savePresetSettings({ specs: [], includeBuiltIn: true })
    expect(store.shared.has('LOOPENGINE_PRESETS')).toBe(false)
    expect(process.env.LOOPENGINE_PRESETS).toBeUndefined()
  })

  it('refuses a folder or something that isn\'t a package or repo', async () => {
    await expect(savePresetSettings({ specs: ['file:/etc'] })).rejects.toThrow(PresetSettingsError)
    await expect(savePresetSettings({ specs: ['--registry=https://evil.example'] })).rejects.toThrow(/isn't a preset's package or repo/)
    await expect(savePresetSettings({ specs: ['https://evil.example/x.tgz'] })).rejects.toThrow(PresetSettingsError)
    await expect(savePresetSettings({ hidden: ['--x'] })).rejects.toThrow(/isn't a preset to hide/)
    expect(store.shared.size).toBe(0)
  })

  it('keeps the private sources\' presets a workspace hid, and can offer none of LoopEngine\'s', async () => {
    await savePresetSettings({ specs: [], includeBuiltIn: true, hidden: ['github:VG-IT/loopengine-everymarket-preset'] })
    expect(process.env.LOOPENGINE_PRESETS).toBe('builtin,-github:VG-IT/loopengine-everymarket-preset')
    expect(describePresetSettings()).toMatchObject({ specs: [], includeBuiltIn: true, hidden: ['github:VG-IT/loopengine-everymarket-preset'] })
    // A hidden one is never fetched as one of the workspace's presets.
    expect(presetSpecs()).toEqual(OFFICIAL_PRESETS.map((p) => p.spec))
    // A save that doesn't mention hidden ones keeps them.
    await savePresetSettings({ specs: ['github:acme/preset'], includeBuiltIn: true })
    expect(describePresetSettings().hidden).toEqual(['github:VG-IT/loopengine-everymarket-preset'])
    await savePresetSettings({ specs: [], includeBuiltIn: false, hidden: [] })
    expect(process.env.LOOPENGINE_PRESETS).toBe('none')
    expect(presetSpecs()).toEqual([])
  })

  it('GET /config/presets says what each preset offers; PUT needs the admin sign-in', async () => {
    const make = (secretsProtected: boolean, body: Record<string, unknown> = {}) => createAbilitiesRoutes({ getEntry: () => undefined, secretsProtected, exitIfCodeChanged: () => {}, readJsonBody: async () => body, readLimitedJsonBody: async () => body, fetchAddDir: officialFetch })
    const call = async (routes: ReturnType<typeof make>, method: string) => {
      let status = 0
      let body = ''
      const res = { writeHead: (s: number) => { status = s; return res }, setHeader: () => res, end: (c?: string) => { body = String(c ?? '') } } as unknown as ServerResponse
      await routes.handleAbilitiesRoute({ method, url: '/config/presets', headers: {} } as unknown as IncomingMessage, res, '/config/presets')
      return { status, json: JSON.parse(body) as Record<string, unknown> }
    }
    const got = await call(make(true), 'GET')
    expect(got.json).toMatchObject({ includeBuiltIn: true, canSave: true, presets: [expect.objectContaining({ title: 'LoopEngine for Shopify', agents: 1 })] })
    expect((await call(make(false, { specs: ['github:acme/preset'] }), 'PUT')).status).toBe(403)
    expect(store.shared.size).toBe(0)
    const bad = await call(make(true, { specs: ['file:/etc'] }), 'PUT')
    expect(bad.status).toBe(400)
  })
})

describe('POST /packs/add: a preset or an agent, from Hire an agent', () => {
  class MemoryStore implements SecretStore {
    shared = new Map<string, string>()
    readAgentValues() { return {} }
    setShared(name: string, value: string) { this.shared.set(name, value) }
    unsetShared(name: string) { this.shared.delete(name) }
    setAgent() {}
    unsetAgent() {}
  }
  const origAbilities = process.env[WORKSPACE_ABILITIES_DIR_ENV]
  let original: SecretStore
  beforeEach(() => {
    original = getSecretStore()
    setSecretStore(new MemoryStore())
    delete process.env.LOOPENGINE_PRESETS
    process.env[WORKSPACE_ABILITIES_DIR_ENV] = join(dir, 'abilities')
  })
  afterEach(() => {
    setSecretStore(original)
    delete process.env.LOOPENGINE_PRESETS
    if (origAbilities === undefined) delete process.env[WORKSPACE_ABILITIES_DIR_ENV]
    else process.env[WORKSPACE_ABILITIES_DIR_ENV] = origAbilities
  })

  const post = async (spec: string, secretsProtected = true) => {
    // Each fetch gives a fresh copy, as a real one does (its parent is removed after).
    const fetchAddDir = async (s: string) => {
      const pkg = join(mkdtempSync(join(tmpdir(), 'le-add-')), 'package')
      if (s === 'github:acme/preset') preset(pkg, { title: 'LoopEngine for Acme', agents: [{ spec: '@acme/agent' }] })
      else if (s === 'github:acme/agent') cpSync(ECOM, pkg, { recursive: true })
      else throw new Error(`Could not fetch '${s}'`)
      return pkg
    }
    const routes = createAbilitiesRoutes({ getEntry: () => undefined, secretsProtected, exitIfCodeChanged: () => {}, readJsonBody: async () => ({ spec }), readLimitedJsonBody: async () => ({}), fetchAddDir })
    let status = 0
    let body = ''
    const res = { writeHead: (s: number) => { status = s; return res }, setHeader: () => res, end: (c?: string) => { body = String(c ?? '') } } as unknown as ServerResponse
    await routes.handleAbilitiesRoute({ method: 'POST', url: '/packs/add', headers: {} } as unknown as IncomingMessage, res, '/packs/add')
    return { status, json: JSON.parse(body) as Record<string, unknown> }
  }

  it('adds a preset to the workspace\'s presets, keeping LoopEngine\'s, and an agent to the workspace', async () => {
    expect(await post('github:acme/preset')).toEqual({ status: 200, json: { kind: 'preset', title: 'LoopEngine for Acme' } })
    expect(process.env.LOOPENGINE_PRESETS).toBe('builtin,github:acme/preset')
    expect((await post('github:acme/preset')).json).toEqual({ kind: 'preset', title: 'LoopEngine for Acme' })
    expect(process.env.LOOPENGINE_PRESETS).toBe('builtin,github:acme/preset')
    expect(await post('github:acme/agent')).toEqual({ status: 200, json: { kind: 'agent', title: '@loopengine-co/agent-shopify-support' } })
  })

  it('says why it can\'t, and needs the admin sign-in', async () => {
    expect((await post('github:acme/missing')).status).toBe(502)
    expect((await post('github:acme/preset', false)).status).toBe(403)
    expect(process.env.LOOPENGINE_PRESETS).toBeUndefined()
  })
})

describe("a private source's presets and agents on Hire an agent", () => {
  class MemoryStore implements SecretStore {
    shared = new Map<string, string>()
    readAgentValues() { return {} }
    setShared(name: string, value: string) { this.shared.set(name, value) }
    unsetShared(name: string) { this.shared.delete(name) }
    setAgent() {}
    unsetAgent() {}
  }
  const saved = { abilities: process.env[WORKSPACE_ABILITIES_DIR_ENV], sources: process.env.LOOPENGINE_ABILITY_SOURCES_FILE }
  let original: SecretStore
  let source: string
  beforeEach(() => {
    original = getSecretStore()
    setSecretStore(new MemoryStore())
    delete process.env.LOOPENGINE_PRESETS
    process.env[WORKSPACE_ABILITIES_DIR_ENV] = join(dir, 'abilities')
    // A folder source with a preset, its agent, a loose agent and a plain ability.
    source = join(dir, 'acme')
    preset(join(source, 'preset-acme'), { title: 'LoopEngine for Acme', agents: [{ spec: `file:${join(source, 'agent-acme-support')}` }] })
    cpSync(ECOM, join(source, 'agent-acme-support'), { recursive: true })
    writeFileSync(join(source, 'agent-acme-support', 'package.json'), JSON.stringify({ name: '@acme/agent-support', version: '1.0.0' }))
    cpSync(ECOM, join(source, 'agent-acme-ads'), { recursive: true })
    writeFileSync(join(source, 'agent-acme-ads', 'package.json'), JSON.stringify({ name: '@acme/agent-ads', version: '1.0.0' }))
    mkdirSync(join(source, 'lp-tools'), { recursive: true })
    writeFileSync(join(source, 'lp-tools', 'loopengine.ability.json'), JSON.stringify({ loopengineVersion: '>=0.1.0', tools: [] }))
    writeFileSync(join(source, 'lp-tools', 'package.json'), JSON.stringify({ name: 'lp-tools', version: '1.0.0' }))
    const yml = join(dir, 'ability-sources.yml')
    writeFileSync(yml, `sources:\n  - id: folder-acme\n    type: folder\n    path: ${source}\n`)
    process.env.LOOPENGINE_ABILITY_SOURCES_FILE = yml
  })
  afterEach(() => {
    setSecretStore(original)
    delete process.env.LOOPENGINE_PRESETS
    for (const [k, v] of [[WORKSPACE_ABILITIES_DIR_ENV, saved.abilities], ['LOOPENGINE_ABILITY_SOURCES_FILE', saved.sources]] as const) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  })

  const getPacks = async () => {
    const routes = createAbilitiesRoutes({ getEntry: () => undefined, secretsProtected: true, exitIfCodeChanged: () => {}, readJsonBody: async () => ({}), readLimitedJsonBody: async () => ({}), fetchAddDir: officialFetch })
    let body = ''
    const res = { writeHead: () => res, setHeader: () => res, end: (c?: string) => { body = String(c ?? '') } } as unknown as ServerResponse
    await routes.handleAbilitiesRoute({ method: 'GET', url: '/packs', headers: {} } as unknown as IncomingMessage, res, '/packs')
    return JSON.parse(body) as {
      presets: Array<{ title: string; source?: string; own: boolean; agents: Array<{ name: string }> }>
      sourceAgents: Array<{ name: string; role?: string; source: string }>
      hiddenPresets: Array<{ title: string }>
      sourceErrors: unknown[]
    }
  }

  it('shows the source\'s presets and its agents in no preset, without being asked; not its plain abilities', async () => {
    const got = await getPacks()
    expect(got.presets.map((p) => p.title)).toEqual(['LoopEngine for Shopify', 'LoopEngine for Acme'])
    const acme = got.presets.find((p) => p.title === 'LoopEngine for Acme')!
    expect(acme).toMatchObject({ own: false, source: expect.stringContaining('acme') })
    expect(acme.agents.map((a) => a.name)).toEqual(['@acme/agent-support'])
    expect(got.sourceAgents).toEqual([expect.objectContaining({ name: '@acme/agent-ads', role: 'Shopify Support Agent' })])
    expect(got.sourceErrors).toEqual([])
  })

  it('hides a source preset until it is shown again', async () => {
    const acmeSpec = `file:${join(source, 'preset-acme')}`
    await savePresetSettings({ specs: [], includeBuiltIn: true, hidden: [acmeSpec] })
    const hidden = await getPacks()
    expect(hidden.presets.map((p) => p.title)).toEqual(['LoopEngine for Shopify'])
    expect(hidden.hiddenPresets).toEqual([expect.objectContaining({ title: 'LoopEngine for Acme' })])
    await savePresetSettings({ specs: [], includeBuiltIn: true, hidden: [] })
    expect((await getPacks()).presets.map((p) => p.title)).toContain('LoopEngine for Acme')
  })
})
