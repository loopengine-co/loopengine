import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { describeModelProviders, describeGateways, connectComposioGateway, connectGateway, GatewayKeyError } from '../web/global-config.js'
import {
  ARCADE_API_KEY_ENV,
  ARCADE_USER_ID_ENV,
  COMPOSIO_API_KEY_ENV,
  COMPOSIO_USER_ID_ENV,
  NANGO_CONNECTION_ID_ENV,
  NANGO_SECRET_KEY_ENV,
  SCALEKIT_CLIENT_ID_ENV,
  SCALEKIT_CLIENT_SECRET_ENV,
  SCALEKIT_ENV_URL_ENV,
  SCALEKIT_IDENTIFIER_ENV,
  clearScalekitTokenCache,
  listArcadeConnections,
  listArcadeTools,
  listComposioConnections,
  listComposioTools,
  listNangoConnections,
  listNangoTools,
  listScalekitConnections,
  listScalekitTools,
  verifyArcadeCredentials,
  verifyComposioApiKey,
  verifyNangoCredentials,
  verifyScalekitCredentials,
} from '../core/gateways/index.js'
import { listAgents, getEntry } from '../core/agent-registry.js'

const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-composio-cli.mjs')

describe('describeModelProviders', () => {
  const originalKeys = {
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY,
    MOONSHOT_API_KEY: process.env.MOONSHOT_API_KEY,
    GLM_API_KEY: process.env.GLM_API_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    XAI_API_KEY: process.env.XAI_API_KEY,
    META_API_KEY: process.env.META_API_KEY,
  }

  afterEach(() => {
    for (const [key, value] of Object.entries(originalKeys)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })

  it('reports every known provider with its env var and configured status', () => {
    delete process.env.ANTHROPIC_API_KEY
    process.env.OPENAI_API_KEY = 'sk-test'
    delete process.env.DEEPSEEK_API_KEY
    delete process.env.MOONSHOT_API_KEY
    delete process.env.GLM_API_KEY
    delete process.env.GEMINI_API_KEY
    delete process.env.XAI_API_KEY
    delete process.env.META_API_KEY

    const { providers } = describeModelProviders(listAgents(), (name) => getEntry(name)?.config)
    expect(providers).toEqual([
      { provider: 'openai', envVar: 'OPENAI_API_KEY', configured: true },
      { provider: 'anthropic', envVar: 'ANTHROPIC_API_KEY', configured: false },
      { provider: 'gemini', envVar: 'GEMINI_API_KEY', configured: false },
      { provider: 'meta', envVar: 'META_API_KEY', configured: false },
      { provider: 'xai', envVar: 'XAI_API_KEY', configured: false },
      { provider: 'deepseek', envVar: 'DEEPSEEK_API_KEY', configured: false },
      { provider: 'kimi', envVar: 'MOONSHOT_API_KEY', configured: false },
      { provider: 'glm', envVar: 'GLM_API_KEY', configured: false },
    ])
  })

  it('lists every registered agent with a resolved model config, from the real agents/ registry', () => {
    const { agents } = describeModelProviders(listAgents(), (name) => getEntry(name)?.config)
    // core/agent-registry.ts discovers the repo's own real agents/ directory
    // at import time (see its own top-level await) — customer-service is
    // one of this repo's real demo agents, with a known, hand-set model.
    expect(agents).toContainEqual({ agent: 'customer-service', provider: 'deepseek', model: 'deepseek-v4-pro' })
  })
})

describe('describeGateways', () => {
  const gatewayEnvKeys = [
    COMPOSIO_API_KEY_ENV,
    COMPOSIO_USER_ID_ENV,
    SCALEKIT_ENV_URL_ENV,
    SCALEKIT_CLIENT_ID_ENV,
    SCALEKIT_CLIENT_SECRET_ENV,
    SCALEKIT_IDENTIFIER_ENV,
    NANGO_SECRET_KEY_ENV,
    NANGO_CONNECTION_ID_ENV,
    ARCADE_API_KEY_ENV,
    ARCADE_USER_ID_ENV,
  ] as const
  const origEnv = Object.fromEntries(gatewayEnvKeys.map((k) => [k, process.env[k]]))

  afterEach(() => {
    vi.restoreAllMocks()
    clearScalekitTokenCache()
    for (const k of gatewayEnvKeys) {
      if (origEnv[k] === undefined) delete process.env[k]
      else process.env[k] = origEnv[k]
    }
  })

  it('reports composio as connected when the CLI whoami succeeds', async () => {
    const { gateways } = await describeGateways(FAKE_CLI)
    const composio = gateways.find((g) => g.provider === 'composio')
    expect(composio).toEqual({ provider: 'composio', supported: true, connected: true, mode: 'cli', email: 'test@example.com', org: 'test-org' })
  })

  it('reports composio as not connected when the CLI whoami fails', async () => {
    const original = process.env.COMPOSIO_FAKE_WHOAMI_FAIL
    process.env.COMPOSIO_FAKE_WHOAMI_FAIL = '1'
    try {
      const { gateways } = await describeGateways(FAKE_CLI)
      const composio = gateways.find((g) => g.provider === 'composio')
      expect(composio).toEqual({ provider: 'composio', supported: true, connected: false, email: undefined, org: undefined })
    } finally {
      if (original === undefined) delete process.env.COMPOSIO_FAKE_WHOAMI_FAIL
      else process.env.COMPOSIO_FAKE_WHOAMI_FAIL = original
    }
  })

  it('lists all four supported gateway providers (composio, scalekit, nango, arcade)', async () => {
    for (const k of gatewayEnvKeys) delete process.env[k]
    const { gateways } = await describeGateways(FAKE_CLI)
    const names = gateways.map((g) => g.provider)
    expect(names).toEqual(['composio', 'scalekit', 'nango', 'arcade'])
    for (const provider of ['scalekit', 'nango', 'arcade']) {
      expect(gateways.find((g) => g.provider === provider)).toEqual({ provider, supported: true, connected: false })
    }
  })

  it('supports Scalekit, Nango, and Arcade REST providers end-to-end', async () => {
    process.env[SCALEKIT_ENV_URL_ENV] = 'https://demo.scalekit.dev'
    process.env[SCALEKIT_CLIENT_ID_ENV] = 'skc_test_client'
    process.env[SCALEKIT_CLIENT_SECRET_ENV] = 'sks_test_secret_123'
    process.env[SCALEKIT_IDENTIFIER_ENV] = 'user_42'
    process.env[NANGO_SECRET_KEY_ENV] = 'nango_sec_test_12345'
    process.env[NANGO_CONNECTION_ID_ENV] = 'conn-nango-1'
    process.env[ARCADE_API_KEY_ENV] = 'arc_test_key_12345'
    process.env[ARCADE_USER_ID_ENV] = 'user@example.com'

    const { gateways } = await describeGateways(FAKE_CLI)
    expect(gateways.find((g) => g.provider === 'scalekit')).toMatchObject({
      provider: 'scalekit',
      supported: true,
      connected: true,
      mode: 'oauth',
      baseUrl: 'https://demo.scalekit.dev',
      userId: 'user_42',
    })
    expect(gateways.find((g) => g.provider === 'nango')).toMatchObject({
      provider: 'nango',
      supported: true,
      connected: true,
      mode: 'api_key',
      userId: 'conn-nango-1',
    })
    expect(gateways.find((g) => g.provider === 'arcade')).toMatchObject({
      provider: 'arcade',
      supported: true,
      connected: true,
      mode: 'api_key',
      userId: 'user@example.com',
    })

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const u = String(url)
      if (u === 'https://demo.scalekit.dev/oauth/token') {
        return new Response(JSON.stringify({ access_token: 'sk_tok_1', expires_in: 600 }), { status: 200 })
      }
      if (u.startsWith('https://demo.scalekit.dev/api/v1/connected_accounts')) {
        return new Response(JSON.stringify({
          connected_accounts: [{ id: 'sc-1', connector: 'slack', status: 'ACTIVE', identifier: 'user_42' }],
        }), { status: 200 })
      }
      if (u.startsWith('https://demo.scalekit.dev/api/v1/tools/scoped')) {
        return new Response(JSON.stringify({
          tools: [{ tool_name: 'slack_send_message', description: 'Send a Slack message', input_schema: { type: 'object', properties: { text: { type: 'string' } } } }],
        }), { status: 200 })
      }
      if (u === 'https://api.nango.dev/connections') {
        return new Response(JSON.stringify({
          connections: [{ id: 'conn-nango-1', provider_config_key: 'hubspot', tags: { end_user_id: 'u1' } }],
        }), { status: 200 })
      }
      if (u.startsWith('https://api.nango.dev/scripts/config')) {
        return new Response(JSON.stringify([
          { type: 'function', provider_config_key: 'hubspot', function: { name: 'create-contact', description: 'Create CRM contact', parameters: { type: 'object', properties: { email: { type: 'string' } } } } },
        ]), { status: 200 })
      }
      if (u.startsWith('https://api.arcade.dev/v1/tools')) {
        return new Response(JSON.stringify({
          items: [{
            fully_qualified_name: 'GoogleCalendar.ListEvents',
            name: 'ListEvents',
            toolkit: { name: 'GoogleCalendar' },
            description: 'List calendar events',
            input: { parameters: [{ name: 'calendar_id', required: true, value_schema: { val_type: 'string' } }] },
          }],
        }), { status: 200 })
      }
      return new Response('Not Found', { status: 404 })
    })

    await expect(verifyScalekitCredentials('https://demo.scalekit.dev/', 'skc_test_client', 'sks_test_secret_123')).resolves.toBe('https://demo.scalekit.dev')
    expect(await listScalekitConnections()).toEqual([{ toolkit: 'slack', status: 'ACTIVE', alias: 'user_42', wordId: 'sc-1' }])
    expect(await listScalekitTools('slack')).toEqual([
      { slug: 'slack_send_message', name: 'slack_send_message', description: 'Send a Slack message', input_schema: { type: 'object', properties: { text: { type: 'string' } } } },
    ])

    await expect(verifyNangoCredentials('nango_sec_test_12345')).resolves.toBe('https://api.nango.dev')
    expect(await listNangoConnections()).toEqual([{ toolkit: 'hubspot', status: 'ACTIVE', alias: 'u1', wordId: 'conn-nango-1' }])
    expect(await listNangoTools('hubspot')).toEqual([
      { slug: 'create-contact', name: 'create-contact', description: 'Create CRM contact', input_schema: { type: 'object', properties: { email: { type: 'string' } } } },
    ])

    await expect(verifyArcadeCredentials('arc_test_key_12345')).resolves.toBe('https://api.arcade.dev')
    expect(await listArcadeConnections()).toEqual([{ toolkit: 'GoogleCalendar', status: 'ACTIVE', alias: 'user@example.com', wordId: null }])
    expect(await listArcadeTools('GoogleCalendar')).toEqual([
      {
        slug: 'GoogleCalendar.ListEvents',
        name: 'ListEvents',
        description: 'List calendar events',
        input_schema: { type: 'object', properties: { calendar_id: { type: 'string' } }, required: ['calendar_id'] },
      },
    ])

    // Rejects invalid URLs / keys via GatewayKeyError
    await expect(connectGateway('scalekit', { envUrl: 'ftp://bad.example.com', clientId: 'skc_1234', clientSecret: 'sks_12345678' })).rejects.toBeInstanceOf(GatewayKeyError)
    await expect(connectGateway('nango', { secretKey: 'short' })).rejects.toBeInstanceOf(GatewayKeyError)
    await expect(connectGateway('arcade', { apiKey: 'short' })).rejects.toBeInstanceOf(GatewayKeyError)
  })

  it('supports Composio API-key mode via REST without requiring the CLI', async () => {
    process.env[COMPOSIO_API_KEY_ENV] = 'ck_test_api_key_12345'
    process.env[COMPOSIO_USER_ID_ENV] = 'workspace-admin'

    const { gateways } = await describeGateways()
    const composio = gateways.find((g) => g.provider === 'composio')
    expect(composio).toEqual({
      provider: 'composio',
      supported: true,
      connected: true,
      mode: 'api_key',
      userId: 'workspace-admin',
      email: undefined,
      org: undefined,
    })

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const u = String(url)
      if (u.includes('/connected_accounts')) {
        return new Response(JSON.stringify({
          items: [
            { id: 'conn-1', toolkit: { slug: 'github' }, status: 'ACTIVE', created_at: '2026-01-01T00:00:00Z' },
          ],
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (u.includes('/tools?toolkit_slug=github')) {
        return new Response(JSON.stringify({
          items: [
            { slug: 'GITHUB_LIST_ISSUES', name: 'List issues', description: 'List repo issues' },
          ],
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return new Response('Unauthorized', { status: 401 })
    })

    await expect(verifyComposioApiKey('ck_test_api_key_12345')).resolves.toBeUndefined()
    const conns = await listComposioConnections()
    expect(conns).toEqual([{ toolkit: 'github', status: 'ACTIVE', alias: null, wordId: 'conn-1' }])
    const tools = await listComposioTools('github')
    expect(tools).toEqual([{ slug: 'GITHUB_LIST_ISSUES', name: 'List issues', description: 'List repo issues' }])

    fetchMock.mockResolvedValueOnce(new Response('Invalid API key', { status: 401 }))
    await expect(verifyComposioApiKey('ck_bad_key_12345')).rejects.toThrow(/Invalid Composio API key|401/)
  })

  it('rejects malformed keys in connectComposioGateway', async () => {
    await expect(connectComposioGateway('short')).rejects.toBeInstanceOf(GatewayKeyError)
    await expect(connectComposioGateway('has spaces inside key')).rejects.toBeInstanceOf(GatewayKeyError)
  })
})
