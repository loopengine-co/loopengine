import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AbilityManifestError,
  listInstalledAbilities,
  packDefaultAgent,
  preparePackLaunch,
} from '#bin/ability-manager.js'
import { readAbilityDetails } from '#core/abilities/ability-details.js'
import { addWorkspaceAbility, WORKSPACE_ABILITIES_DIR_ENV } from '#core/abilities/workspace-abilities.js'
import { abilitiesEnvScript } from '#web/agents-config/abilities-env-script.js'
import { agentsListPageHtml } from '#web/agents-list-page.js'
import { consoleSidebarHtml } from '#web/console-shell.js'
import { agentsConfigPageHtml } from '#web/agents-config-page.js'
import { globalConfigPageHtml } from '#web/global-config-page.js'
import { homePageHtml } from '#web/home-page.js'
import { createAbilitiesRoutes } from '#web/http/abilities-routes.js'
import { loopengineOpenApiSpec } from '#web/http/openapi.js'

const ECOM_PACK_DIR = resolve(process.cwd(), 'packages/agent-shopify-support')

function fakeReq(method: string, url: string): IncomingMessage {
  return { method, url, headers: {} } as unknown as IncomingMessage
}

function fakeRes() {
  let status = 200
  let body = ''
  const headers: Record<string, string | number | string[]> = {}
  const res = {
    get statusCode() {
      return status
    },
    set statusCode(s: number) {
      status = s
    },
    writeHead(s: number, h?: Record<string, string | number | string[]>) {
      status = s
      if (h) Object.assign(headers, h)
      return res
    },
    end(chunk?: string | Buffer) {
      if (chunk !== undefined) body += String(chunk)
      return res
    },
    getHeader(k: string) {
      return headers[k.toLowerCase()]
    },
  } as unknown as ServerResponse
  return {
    res,
    status: () => status,
    json: () => JSON.parse(body || '{}') as Record<string, unknown>,
  }
}

describe('pack.defaultAgent & preparePackLaunch', () => {
  it('reads pack.defaultAgent from packages/agent-shopify-support via readAbilityDetails and packDefaultAgent', () => {
    const details = readAbilityDetails(ECOM_PACK_DIR)
    expect(details.kind).toBe('pack')
    expect(details.pack?.defaultAgent).toEqual({
      name: 'shopify-support',
      displayName: 'Shopify Support',
      systemPrompt: expect.stringContaining('{{storeName}}'),
    })
    expect(packDefaultAgent(`file:${ECOM_PACK_DIR}`)).toEqual(details.pack?.defaultAgent)
    expect(packDefaultAgent('/nonexistent/pack')).toBeUndefined()
  })

  it('renders {{configKey}} placeholders in systemPrompt and honors explicit overrides', async () => {
    const prepared = await preparePackLaunch(`file:${ECOM_PACK_DIR}`, {
      fetchAbilityDir: () => ECOM_PACK_DIR,
      packConfig: { storeName: 'Nova Shop', currency: 'EUR', returnWindowDays: 45 },
    })
    try {
      expect(prepared.agentName).toBe('shopify-support')
      expect(prepared.displayName).toBe('Shopify Support')
      expect(prepared.systemPrompt).toContain('Nova Shop (EUR)')
      expect(prepared.systemPrompt).toContain('45 days')
      expect(prepared.enabledFeatures).toEqual(['order-support', 'refunds'])
    } finally {
      prepared.cleanup()
    }

    const custom = await preparePackLaunch(`file:${ECOM_PACK_DIR}`, {
      fetchAbilityDir: () => ECOM_PACK_DIR,
      agentName: 'eu-support',
      displayName: 'EU Support Desk',
      features: ['order-support'],
      packConfig: { storeName: 'Nova EU', currency: 'EUR' },
    })
    try {
      expect(custom.agentName).toBe('eu-support')
      expect(custom.displayName).toBe('EU Support Desk')
      expect(custom.enabledFeatures).toEqual(['order-support'])
    } finally {
      custom.cleanup()
    }
  })

  it('rejects non-Pack abilities and invalid pack.defaultAgent.name fail-closed', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'le-pack-validate-'))
    try {
      const plainDir = join(tmp, 'plain')
      mkdirSync(plainDir, { recursive: true })
      writeFileSync(join(plainDir, 'package.json'), JSON.stringify({ name: 'plain-ability', version: '1.0.0' }))
      writeFileSync(join(plainDir, 'loopengine.ability.json'), JSON.stringify({ loopengineVersion: '>=0.1.0' }))
      await expect(preparePackLaunch('file:' + plainDir, { fetchAbilityDir: () => plainDir })).rejects.toThrow(AbilityManifestError)

      const badPackDir = join(tmp, 'bad-pack')
      mkdirSync(badPackDir, { recursive: true })
      writeFileSync(join(badPackDir, 'package.json'), JSON.stringify({ name: 'bad-pack', version: '1.0.0' }))
      writeFileSync(
        join(badPackDir, 'loopengine.ability.json'),
        JSON.stringify({
          loopengineVersion: '>=0.1.0',
          pack: {
            defaultAgent: { name: 'Bad Name!' },
            features: [{ id: 'core', title: 'Core' }],
          },
        }),
      )
      await expect(preparePackLaunch('file:' + badPackDir, { fetchAbilityDir: () => badPackDir })).rejects.toThrow(AbilityManifestError)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})

describe('POST /packs/launch atomic route', () => {
  const origCwd = process.cwd()
  const origAbilitiesDir = process.env[WORKSPACE_ABILITIES_DIR_ENV]
  let workDir: string

  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), 'le-pack-launch-'))
    writeFileSync(join(workDir, 'package.json'), JSON.stringify({ name: 'test-workspace', dependencies: { loopengine: '^0.5.58' } }))
    process.chdir(workDir)
    process.env[WORKSPACE_ABILITIES_DIR_ENV] = join(workDir, 'abilities')
  })

  afterEach(() => {
    process.chdir(origCwd)
    if (origAbilitiesDir === undefined) delete process.env[WORKSPACE_ABILITIES_DIR_ENV]
    else process.env[WORKSPACE_ABILITIES_DIR_ENV] = origAbilitiesDir
    rmSync(workDir, { recursive: true, force: true })
  })

  it('refuses 403 when LOOPENGINE_ADMIN_AUTH is not configured', async () => {
    const routes = createAbilitiesRoutes({
      getEntry: () => undefined,
      secretsProtected: false,
      exitIfCodeChanged: () => {},
      readJsonBody: async () => ({ spec: `file:${ECOM_PACK_DIR}` }),
      readLimitedJsonBody: async () => ({}),
      projectDir: () => workDir,
      fetchAbilityDir: () => ECOM_PACK_DIR,
    })
    const out = fakeRes()
    const handled = await routes.handleAbilitiesRoute(fakeReq('POST', '/packs/launch'), out.res, '/packs/launch')
    expect(handled).toBe(true)
    expect(out.status()).toBe(403)
    expect(existsSync(join(workDir, 'agents', 'shopify-support'))).toBe(false)
  })

  it('scaffolds agent, installs Pack, registers live, records audit, and prevents duplicate 409', async () => {
    const registeredPaths: string[] = []
    const auditEvents: Array<{ agent: string; label: string; path: string }> = []
    const exitSpy = vi.fn()
    const bodyQueue: Array<Record<string, unknown>> = [
      {
        spec: `file:${ECOM_PACK_DIR}`,
        config: { storeName: 'Nova Shop', currency: 'EUR', returnWindowDays: 45, refundAutoLimit: 75, refundHardCap: 600 },
      },
      { spec: `file:${ECOM_PACK_DIR}` },
    ]
    const routes = createAbilitiesRoutes({
      getEntry: () => undefined,
      secretsProtected: true,
      exitIfCodeChanged: exitSpy,
      readJsonBody: async () => bodyQueue.shift() ?? {},
      readLimitedJsonBody: async () => ({}),
      projectDir: () => workDir,
      fetchAbilityDir: () => ECOM_PACK_DIR,
      registerNewAgent: async (indexPath) => {
        registeredPaths.push(indexPath)
        return { registered: true }
      },
      recordAudit: (_req, ev) => auditEvents.push({ agent: ev.agent, label: ev.label, path: ev.path }),
    })

    const out1 = fakeRes()
    await routes.handleAbilitiesRoute(fakeReq('POST', '/packs/launch'), out1.res, '/packs/launch')
    expect(out1.status()).toBe(200)
    const json1 = out1.json()
    expect(json1.agent).toBe('shopify-support')
    expect(json1.displayName).toBe('Shopify Support')
    expect(json1.registered).toBe(true)
    expect(exitSpy).toHaveBeenCalledTimes(1)
    expect(registeredPaths).toEqual([join(workDir, 'agents', 'shopify-support', 'index.ts')])
    expect(auditEvents).toEqual([{ agent: 'shopify-support', label: 'Launched an agent from a pack', path: '/packs/launch' }])

    const indexSrc = readFileSync(join(workDir, 'agents', 'shopify-support', 'index.ts'), 'utf8')
    expect(indexSrc).toContain("name: 'shopify-support'")
    expect(indexSrc).toContain("displayName: 'Shopify Support'")
    expect(indexSrc).toContain('Nova Shop (EUR)')

    const installed = listInstalledAbilities('shopify-support')
    expect(installed).toHaveLength(1)
    expect(installed[0]!.name).toBe('@loopengine-co/agent-shopify-support')
    expect(installed[0]!.hooks).toContain('refund_guard')
    expect(installed[0]!.hooks).toContain('pii_redactor')

    // Second launch with same default name must return 409 without overwriting.
    const out2 = fakeRes()
    await routes.handleAbilitiesRoute(fakeReq('POST', '/packs/launch'), out2.res, '/packs/launch')
    expect(out2.status()).toBe(409)
  })

  it('returns 422 and leaves zero orphan folder on invalid config, and rolls back on install failure', async () => {
    const badConfigRoutes = createAbilitiesRoutes({
      getEntry: () => undefined,
      secretsProtected: true,
      exitIfCodeChanged: () => {},
      readJsonBody: async () => ({
        spec: `file:${ECOM_PACK_DIR}`,
        agentName: 'never-created',
        config: { apiKey: 'sk-should-fail' },
      }),
      readLimitedJsonBody: async () => ({}),
      projectDir: () => workDir,
      fetchAbilityDir: () => ECOM_PACK_DIR,
    })
    const badOut = fakeRes()
    await badConfigRoutes.handleAbilitiesRoute(fakeReq('POST', '/packs/launch'), badOut.res, '/packs/launch')
    expect(badOut.status()).toBe(422)
    expect(existsSync(join(workDir, 'agents', 'never-created'))).toBe(false)

    // Rollback when install throws after scaffoldAgent succeeded:
    const failInstallRoutes = createAbilitiesRoutes({
      getEntry: () => undefined,
      secretsProtected: true,
      exitIfCodeChanged: () => {},
      readJsonBody: async () => ({ spec: `file:${ECOM_PACK_DIR}`, agentName: 'rollback-me' }),
      readLimitedJsonBody: async () => ({}),
      projectDir: () => workDir,
      fetchAbilityDir: () => ECOM_PACK_DIR,
      installPack: async () => {
        throw new Error('simulated disk error during pack install')
      },
    })
    const failOut = fakeRes()
    await failInstallRoutes.handleAbilitiesRoute(fakeReq('POST', '/packs/launch'), failOut.res, '/packs/launch')
    expect(failOut.status()).toBe(500)
    expect(existsSync(join(workDir, 'agents', 'rollback-me'))).toBe(false)
  })

  it('exposes defaultAgent on GET /abilities/workspace for workspace Packs and documents /packs/launch in OpenAPI', async () => {
    addWorkspaceAbility(ECOM_PACK_DIR, `file:${ECOM_PACK_DIR}`)
    const routes = createAbilitiesRoutes({
      getEntry: () => undefined,
      secretsProtected: true,
      exitIfCodeChanged: () => {},
      readJsonBody: async () => ({}),
      readLimitedJsonBody: async () => ({}),
    })
    const out = fakeRes()
    await routes.handleAbilitiesRoute(fakeReq('GET', '/abilities/workspace'), out.res, '/abilities/workspace')
    expect(out.status()).toBe(200)
    const abilities = out.json().abilities as Array<{ name: string; kind: string; defaultAgent?: { name?: string; displayName?: string } }>
    expect(abilities[0]?.kind).toBe('pack')
    expect(abilities[0]?.defaultAgent?.name).toBe('shopify-support')
    expect(abilities[0]?.defaultAgent?.displayName).toBe('Shopify Support')

    const spec = loopengineOpenApiSpec() as { paths: Record<string, unknown> }
    expect(spec.paths['/packs/launch']).toBeDefined()
  })

  it("GET /packs lists the workspace's ready-made agents", async () => {
    const routes = createAbilitiesRoutes({
      getEntry: () => undefined,
      secretsProtected: true,
      exitIfCodeChanged: () => {},
      readJsonBody: async () => ({}),
      readLimitedJsonBody: async () => ({}),
      // No npm here: LoopEngine's presets are listed as unreadable.
      fetchAddDir: async (spec) => { throw new Error(`Could not fetch '${spec}'`) },
    })
    const before = fakeRes()
    await routes.handleAbilitiesRoute(fakeReq('GET', '/packs'), before.res, '/packs')
    expect(before.status()).toBe(200)
    expect(before.json().packs).toEqual([])

    addWorkspaceAbility(ECOM_PACK_DIR, `file:${ECOM_PACK_DIR}`)
    const after = fakeRes()
    await routes.handleAbilitiesRoute(fakeReq('GET', '/packs'), after.res, '/packs')
    expect((after.json().packs as Array<{ name: string }>).map((p) => p.name)).toEqual(['@loopengine-co/agent-shopify-support'])
  })
})

describe('Agent-first UI pages & scripts', () => {
  it('Hire an agent (its own menu item) has the 1-click pack configurator; Apps & Abilities no longer does', () => {
    expect(consoleSidebarHtml).toContain('href="/agents?view=hire" data-le-nav-head="hire"')
    expect(agentsListPageHtml).toContain('id="hirePacks"')
    expect(agentsListPageHtml).toContain("fetch('/packs'")
    expect(agentsListPageHtml).toContain("'/packs/launch'")
    // An agent just added opens once the new list lands, not on the old one.
    expect(agentsListPageHtml).toContain('if (fresh) openRequested();')
    expect(agentsListPageHtml).toContain('render(true);')
    // A ready-made agent is hired as its own agent, never added to another.
    expect(agentsListPageHtml).not.toContain('Give its tasks and tools to an existing agent')
    expect(agentsListPageHtml).not.toContain('existingAgent')
    // A ready-made agent already hired says as whom; hiring another is quieter.
    expect(agentsListPageHtml).toContain('<span>Hired as ')
    expect(agentsListPageHtml).toContain("(hiredAs.length ? 'Hire another' : 'Hire')")
    // A feature's apps: added on hiring when connected, else connect first.
    expect(agentsListPageHtml).toContain("'/config?section=apps&view=apps&connect='")
    expect(agentsListPageHtml).toContain('(f.apps || []).map(appLine)')
    expect(agentsListPageHtml).toContain('appsAfterHire(res.body.apps || [], target)')
    expect(agentsListPageHtml).toContain('Add an agent set or agent from a package')
    expect(agentsListPageHtml).toContain('href="/radar"')
    expect(agentsListPageHtml).not.toContain('+ Add a workflow')
    expect(globalConfigPageHtml).not.toContain('pack-launch-btn')
    expect(globalConfigPageHtml).not.toContain('data-cf-view="packs"')
    for (const page of [agentsListPageHtml, globalConfigPageHtml]) {
      for (const s of [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])) {
        expect(() => new Function(s)).not.toThrow()
      }
    }
  })

  it('Day-1 Home leads with Agents and Packs while keeping workflows and control strip intact', () => {
    expect(homePageHtml).toContain('id="hmNewAgent"')
    expect(homePageHtml).toContain('id="hmPacks"')
    expect(homePageHtml).toContain('/agents?view=hire')
    expect(homePageHtml).toContain('Hire a ready-made agent')
    expect(homePageHtml).not.toContain('/config?section=packs')
    expect(homePageHtml).toContain('id="hmKeyCard"')
    expect(homePageHtml).toContain('hm-guide-step')
    expect(homePageHtml).toContain('id="hmControl"')
    expect(homePageHtml).toContain("fetch('/home/control'")
    expect(homePageHtml).toContain('href="/channels"')
    for (const s of [...homePageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])) {
      expect(() => new Function(s)).not.toThrow()
    }
  })

  it("agent Apps tab is apps and abilities; the ready-made agent it was hired from is its Role on Overview", () => {
    expect(abilitiesEnvScript).not.toContain('an <b>ability</b> is a pack of tools')
    expect(abilitiesEnvScript).toContain('Apps and abilities give this agent its tools')
    expect(abilitiesEnvScript).toContain("var installed = (data.abilities || []).filter(function (a) { return a.kind !== 'pack'; });")
    expect(abilitiesEnvScript).toContain("pkg.kind !== 'pack' && pkg.pack !== true")
    // Hired from <its package> is the headline; no ROLE label over it.
    expect(abilitiesEnvScript).toContain("(i === 0 ? '' : '<span class=\"ov-role-k\">Added from</span>')")
    expect(abilitiesEnvScript).toContain("(i === 0 ? 'Hired from ' : '')")
    expect(agentsConfigPageHtml).toContain('id="ovRole"')
    // After an update the server restarts to load it: the reload waits it
    // out, and the status line keeps its message across the redraw.
    expect(abilitiesEnvScript).toContain('loadAbilitiesTab(name, attempt + 1, kept)')
    expect(abilitiesEnvScript).toContain("restoreStatus(detail.querySelector('#ovRole'), 'roleStatus', roleKept)")
    for (const s of [...agentsConfigPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])) {
      expect(() => new Function(s)).not.toThrow()
    }
  })
})
