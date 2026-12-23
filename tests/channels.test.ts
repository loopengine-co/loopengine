import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { writeNotifierFile } from '#core/channels/notifier-file.js'
import type { AgentTrigger } from '#core/agent-triggers.js'
import { channelsOverview } from '#web/channels-overview.js'
import { channelsPageHtml } from '#web/channels-page.js'
import { inboxOnlyAllows } from '#core/security/workspace-roles.js'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})
function dir(): string {
  const d = mkdtempSync(join(tmpdir(), 'channels-'))
  dirs.push(d)
  return d
}

const trigger = (over: Partial<AgentTrigger>): AgentTrigger => ({
  trigger_id: 't1', agent: 'shop', workflow_id: 'refunds', name: 'Shopify refunds', token_hash: 'x', token_hint: 'whk_8f3k…', enabled: true, created_at: '2026-12-01T00:00:00Z', ...over,
})

describe('channelsOverview', () => {
  it("shows each agent's messaging apps without secrets, its webhooks, and the API", () => {
    const shop = dir()
    writeNotifierFile(shop, { channel: 'slack', events: ['approval'], channelId: 'C0OPS' }, { makePrimary: true })
    writeNotifierFile(shop, { channel: 'webhook', events: ['approval'], url: 'https://hooks.example.com/in/secret-token-123' })
    const quiet = dir()
    const view = channelsOverview({
      agents: [{ name: 'shop', label: 'Shop', dir: shop }, { name: 'quiet', label: 'Quiet', dir: quiet }],
      triggers: [
        trigger({ verify: { sender: 'shopify', secret: 'shpss_secret' } }),
        trigger({ trigger_id: 't2', name: 'Draft hook', draft: true }),
        trigger({ trigger_id: 't3', agent: 'gone', name: 'Old' }),
      ],
      workflowTitle: (_agent, id) => (id === 'refunds' ? 'Handle refunds' : undefined),
    })
    expect(view.agents[0].connections).toEqual([
      { channel: 'slack', target: 'C0OPS', primary: true },
      { channel: 'webhook', target: 'hooks.example.com', primary: false },
    ])
    expect(view.agents[1].connections).toEqual([])
    expect(view.webhooks.map((w) => [w.name, w.sender, w.status, w.workflowTitle])).toEqual([
      ['Shopify refunds', 'shopify', 'on', 'Handle refunds'],
      ['Draft hook', undefined, 'draft', 'Handle refunds'],
    ])
    const json = JSON.stringify(view)
    expect(json).not.toContain('secret-token-123')
    expect(json).not.toContain('shpss_secret')
    expect(view.api.openApiPath).toBe('/openapi.json')
  })
})

describe('the Channels & API page', () => {
  it('parses, and is not open to Inbox-only roles', () => {
    for (const s of [...channelsPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])) expect(() => new Function(s)).not.toThrow()
    expect(channelsPageHtml).toContain('data-le-page="channels"')
    // Four views: Approvals, Webhooks, Your app (a numbered guide, then the reference) and Activity.
    // One page: each part a section, no view switcher.
    for (const v of ['approvals', 'webhooks', 'api', 'activity']) expect(channelsPageHtml).toContain(`sec('${v}', `.replace("sec('api', ", 'id="ch-api"'))
    expect(channelsPageHtml).not.toContain('id="chViews"')
    // Tabs on top that go to each section.
    for (const v of ['approvals', 'webhooks', 'api', 'activity']) expect(channelsPageHtml).toContain(`data-go="${v}"`)
    expect(channelsPageHtml).toContain('Approve from your app (optional)')
    expect(channelsPageHtml).toContain('Start an agent run')
    expect(channelsPageHtml).toContain('data-snip-agent')
    expect(channelsPageHtml).toContain('/agents/{agent}/run')
    expect(channelsPageHtml).toContain('/agents/{agent}/runs/{runId}/trace')
    expect(channelsPageHtml).not.toContain('/workflows/{workflow}/run')
    expect(channelsPageHtml).not.toContain('wtab=delivery')
    expect(channelsPageHtml).toContain('class="ch-ref"')
    expect(inboxOnlyAllows('GET', '/channels')).toBe(false)
    expect(inboxOnlyAllows('GET', '/channels/overview')).toBe(false)
  })
})
