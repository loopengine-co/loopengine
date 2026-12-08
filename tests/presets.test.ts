import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PresetError, builtInPresetDirs, configuredPresetSpecs, readPresetManifest } from '#core/presets.js'
import { loadPresets } from '#web/presets-admin.js'
import { addWorkspaceAbility, WORKSPACE_ABILITIES_DIR_ENV } from '#core/workspace-abilities.js'
import { createAbilitiesRoutes } from '#web/http/abilities-routes.js'

const ECOM = resolve(process.cwd(), 'examples/pack-ecommerce')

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

  it('is set by LOOPENGINE_PRESETS, else the ones LoopEngine ships (LoopEngine for Shopify)', () => {
    expect(configuredPresetSpecs({ LOOPENGINE_PRESETS: '@everymarket/preset, @loopengine-co/preset-shopify' })).toEqual(['@everymarket/preset', '@loopengine-co/preset-shopify'])
    expect(configuredPresetSpecs({})).toBeUndefined()
    const shipped = builtInPresetDirs()
    expect(shipped.map((d) => readPresetManifest(d).title)).toContain('LoopEngine for Shopify')
  })
})

describe('loadPresets', () => {
  it('describes each agent by its role and summary', async () => {
    const [shopify] = await loadPresets({ specs: [`file:${resolve(process.cwd(), 'examples/preset-shopify')}`] })
    expect(shopify!.title).toBe('LoopEngine for Shopify')
    expect(shopify!.agents).toEqual([expect.objectContaining({ name: '@loopengine-co/pack-ecommerce', role: 'E-Commerce Support Agent', sandbox: true, summary: expect.stringContaining('refunds') })])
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
    expect(em!.agents[0]).toMatchObject({ spec: '@everymarket/agent-cs', role: 'E-Commerce Support Agent' })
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
    const routes = createAbilitiesRoutes({ getEntry: () => undefined, secretsProtected: true, exitIfCodeChanged: () => {}, readJsonBody: async () => ({}), readLimitedJsonBody: async () => ({}) })
    const call = async () => {
      let body = ''
      const res = { writeHead: () => res, setHeader: () => res, end: (c?: string) => { body = String(c ?? '') } } as unknown as ServerResponse
      await routes.handleAbilitiesRoute({ method: 'GET', url: '/packs', headers: {} } as unknown as IncomingMessage, res, '/packs')
      return JSON.parse(body) as { presets: Array<{ title: string; agents: Array<{ name: string; installed: boolean; spec: string }> }>; others: unknown[] }
    }
    const before = await call()
    const shopify = before.presets.find((p) => p.title === 'LoopEngine for Shopify')!
    expect(shopify.agents[0]).toMatchObject({ name: '@loopengine-co/pack-ecommerce', installed: false })

    addWorkspaceAbility(ECOM, `file:${ECOM}`)
    const after = await call()
    const agent = after.presets.find((p) => p.title === 'LoopEngine for Shopify')!.agents[0]!
    expect(agent.installed).toBe(true)
    expect(agent.spec).toContain(join(dir, 'abilities'))
    expect(after.others).toEqual([])
  })
})
