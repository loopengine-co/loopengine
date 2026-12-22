import { describe, expect, it } from 'vitest'
import type { ConnectedApp } from '#core/mcp/mcp-apps.js'
import { addPackApps, appsForFeatures, packAppsStatus } from '#web/pack-apps.js'

const pack = {
  features: [
    { id: 'orders', title: 'Orders', apps: [] as string[] },
    { id: 'stripe-disputes', title: 'Stripe disputes', apps: ['com.stripe/mcp'] },
  ],
}

const stripe = (over: Partial<ConnectedApp> = {}): ConnectedApp => ({
  id: 'com.stripe/mcp',
  title: 'Stripe',
  url: 'https://mcp.stripe.com',
  ability: 'mcp-stripe',
  spec: 'file:/ws/mcp-stripe',
  tools: [],
  keySet: true,
  agents: [],
  connectedAt: '2026-12-01T00:00:00Z',
  ...over,
})

describe("a ready-made agent's apps", () => {
  it('are the apps its enabled features use', () => {
    expect([...appsForFeatures(pack as never, ['orders', 'stripe-disputes'])]).toEqual([['com.stripe/mcp', ['Stripe disputes']]])
    expect(appsForFeatures(pack as never, ['orders']).size).toBe(0)
  })

  it('says whether each is on the agent, connected, or to connect first', () => {
    const needs = appsForFeatures(pack as never, ['stripe-disputes'])
    expect(packAppsStatus('cs', needs, [])[0]).toMatchObject({ id: 'com.stripe/mcp', title: 'Stripe', state: 'connect', features: ['Stripe disputes'] })
    expect(packAppsStatus('cs', needs, [stripe({ keySet: false })])[0].state).toBe('reconnect')
    expect(packAppsStatus('cs', needs, [stripe()])[0].state).toBe('missing')
    expect(packAppsStatus('cs', needs, [stripe({ agents: ['cs'] })])[0].state).toBe('on-agent')
    // Found by its server address too, when the id wasn't recorded.
    expect(packAppsStatus('cs', needs, [stripe({ id: undefined })])[0].state).toBe('missing')
  })

  it('adds a connected app with each tool at its usual permission, and leaves the rest to connect', async () => {
    const installs: Array<{ agent: string; spec: string; options: unknown }> = []
    const install = (async (agent: string, spec: string, options: unknown) => {
      installs.push({ agent, spec, options })
      return {} as never
    }) as never
    const tools = (async () => [
      { remote: 'list_disputes', decision: 'allow' },
      { remote: 'update_dispute', decision: 'ask' },
    ]) as never
    const needs = appsForFeatures(pack as never, ['stripe-disputes'])
    const added = await addPackApps('cs', needs, [stripe()], { install, tools })
    expect(added).toEqual([{ id: 'com.stripe/mcp', title: 'Stripe', features: ['Stripe disputes'], ability: 'mcp-stripe', state: 'added' }])
    expect(installs).toEqual([{ agent: 'cs', spec: 'file:/ws/mcp-stripe', options: { mcpTools: ['list_disputes', 'update_dispute'], mcpDecisions: { list_disputes: 'allow', update_dispute: 'ask' } } }])

    installs.length = 0
    expect((await addPackApps('cs', needs, [], { install, tools }))[0].state).toBe('connect')
    expect((await addPackApps('cs', needs, [stripe({ agents: ['cs'] })], { install, tools }))[0].state).toBe('on-agent')
    expect(installs).toHaveLength(0)

    const broken = (async () => { throw new Error('Stripe is down') }) as never
    expect((await addPackApps('cs', needs, [stripe()], { install, tools: broken }))[0]).toMatchObject({ state: 'failed', error: 'Stripe is down' })
  })
})
