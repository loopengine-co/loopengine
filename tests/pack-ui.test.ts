import { describe, expect, it, vi } from 'vitest'
import { abilitiesEnvScript } from '#web/agents-config/abilities-env-script.js'
import { consoleShellScript } from '#web/console-shell.js'
import { agentsConfigPageHtml } from '#web/agents-config-page.js'

// The page script's own functions, taken out by name (two-space indent,
// as the script is written) and run with small stand-ins for the page.
function fn(source: string, name: string): string {
  const match = source.match(new RegExp(`\\n  function ${name}\\([\\s\\S]*?\\n  }\\n`))
  if (!match) throw new Error(`no function ${name}`)
  return match[0]
}

const escapeHtml = (v: unknown) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const HELPERS = ['abCard', 'abName', 'packBase', 'plural', 'packFieldsFor', 'packFieldHtml', 'packPanelHtml', 'packConfigToSend', 'packKeysHtml', 'packKeyHtml', 'packAddsHtml', 'packAppHtml', 'packInSandbox', 'renderInstalledAbilityRow', 'renderAbilitySearchResultRow', 'submitPack']

function load(stubs: Record<string, unknown> = {}) {
  const body = [
    "var DOT = ' · ';",
    "var AB_ICON_ABILITY = '<i>a</i>'; var AB_ICON_APP = '<i>p</i>';",
    "var ADDED_CHIP = '<span>Added</span>';",
    "var currentName = 'shop';",
    'var abilityNotice = null;',
    "var ENV_SCOPE_LABELS = { shared: 'Shared by every agent', overridable: 'Shared; an agent can set its own', agent: 'Set per agent; never shared' };",
    ...HELPERS.map((n) => fn(abilitiesEnvScript, n)),
    `return { ${HELPERS.join(', ')}, notice: function () { return abilityNotice; } };`,
  ].join('\n')
  const names = ['escapeHtml', 'fetch', 'confirm', 'closePackPanel', 'loadAbilitiesTab', 'refreshActauthDependentPanels', 'window']
  const values = [
    escapeHtml,
    stubs.fetch ?? vi.fn(),
    stubs.confirm ?? vi.fn(() => false),
    stubs.closePackPanel ?? vi.fn(),
    stubs.loadAbilitiesTab ?? vi.fn(),
    stubs.refreshActauthDependentPanels ?? vi.fn(),
    {},
  ]
  return new Function(...names, body)(...values) as Record<string, (...args: unknown[]) => unknown> & { notice: () => { text: string; bad: boolean } | null }
}

const PACK = {
  configFields: [
    { key: 'storeName', label: 'Store name', type: 'string', required: true, default: 'Acme' },
    { key: 'currency', label: 'Currency', type: 'select', options: ['USD', 'EUR'], default: 'USD' },
  ],
  features: [
    { id: 'orders', title: 'Orders', description: 'Look up orders', defaultEnabled: true, tools: ['tools/lookup_order.ts'], hooks: [], skills: ['skills/orders'], actauthRules: [], env: [], configFields: [] },
    {
      id: 'refunds',
      title: 'Refunds',
      defaultEnabled: false,
      tools: ['tools/issue_refund.ts'],
      hooks: ['hooks/refund_guard.ts'],
      skills: [],
      actauthRules: [],
      env: [],
      configFields: [
        { key: 'refundAutoLimit', label: 'Auto-approve limit', type: 'number', default: 50, min: 0 },
        { key: 'autoLabels', label: 'Auto labels', type: 'boolean', default: false },
      ],
    },
  ],
}

function state(features: string[], config: Record<string, unknown> = {}, mode = 'add') {
  return { mode, ability: '@loopengine-co/agent-shopify-support', pack: PACK, features, config, draw: vi.fn() }
}

describe('Pack cards', () => {
  it('marks an installed Pack with a chip, its features on and guards, and offers Configure', () => {
    const ui = load()
    const html = ui.renderInstalledAbilityRow({ name: '@loopengine-co/agent-shopify-support', version: '1.0.0', kind: 'pack', tools: ['lookup_order', 'issue_refund'], hooks: ['refund_guard'], pack: { enabledFeatures: ['orders', 'refunds'], config: {} }, upToDate: true }) as string
    expect(html).toContain('pack-chip">Pack<')
    expect(html).toContain('2 features on')
    expect(html).toContain('1 guard')
    expect(html).toContain('ability-pack-configure-btn')
    const plain = ui.renderInstalledAbilityRow({ name: 'plain', version: '1.0.0', kind: 'ability', tools: ['x'], upToDate: true }) as string
    expect(plain).not.toContain('Pack')
    expect(plain).not.toContain('Configure')
  })

  it('marks an available Pack with a chip', () => {
    const ui = load()
    expect(ui.renderAbilitySearchResultRow({ name: 'p', kind: 'pack', description: 'd' }, [], 'file:/p')).toContain('pack-chip">Pack<')
    expect(ui.renderAbilitySearchResultRow({ name: 'q', description: 'd' }, [], 'file:/q')).not.toContain('pack-chip')
  })
})

describe('Pack configurator', () => {
  it('lists each feature with a switch and what it adds, and only the settings of features that are on', () => {
    const ui = load()
    const off = ui.packPanelHtml(state(['orders'])) as string
    expect(off).toMatch(/class="pack-feature-check pp-switch" value="orders" checked/)
    expect(off).toMatch(/class="pack-feature-check pp-switch" value="refunds" aria-label/)
    expect(off).toContain('<span class="pp-tag" title="lookup_order">1 tool</span>')
    expect(off).toContain('<span class="pp-tag" title="refund_guard">1 guard</span>')
    expect(off).toContain('1 of 2 on')
    expect(off).toContain('<p class="pp-group-h">General</p>')
    expect(off).toContain('data-key="storeName" data-type="string"')
    expect(off).toContain('<select class="pack-config" data-key="currency"')
    expect(off).not.toContain('refundAutoLimit')
    expect(off).toContain('Add with 1 feature')

    const on = ui.packPanelHtml(state(['orders', 'refunds'], { refundAutoLimit: '75' })) as string
    expect(on).toMatch(/type="number" class="pack-config" data-key="refundAutoLimit" data-type="number" step="any" min="0" value="75"/)
    expect(on).toMatch(/type="checkbox" class="pack-config pp-switch" data-key="autoLabels" data-type="boolean"/)
  })

  it('shows the keys it reads beside its settings, each set or not, with one box to set it', () => {
    const ui = load()
    const key = (name: string, slot: string, set: boolean) => ({ name, slot, scope: 'overridable', set, secret: true, description: name + ' for the store', abilityNames: ['shopify-pack'] })
    const html = ui.packPanelHtml({ ...state(['orders']), keys: [key('SHOPIFY_TOKEN', 'shared', false), key('SHOPIFY_TOKEN', 'agent', false), key('STRIPE_KEY', 'shared', true), key('STRIPE_KEY', 'agent', false)] }) as string
    expect(html).toContain('<h4>Keys</h4><span class="pp-count">1 not set</span>')
    expect(html).toContain('<code>SHOPIFY_TOKEN</code><span class="pp-pill warn">Not set</span>')
    expect(html).toContain('<code>STRIPE_KEY</code><span class="pp-pill" title="Set for every agent in this workspace">Set for all agents</span>')
    expect(html).toContain('class="env-var-form pp-key-form" data-name="SHOPIFY_TOKEN" data-slot="agent"')
    expect(ui.packPanelHtml(state(['orders'])) as string).not.toContain('<h4>Keys</h4>')
  })

  it('says whether it is in sandbox mode or live, by its sandbox setting', () => {
    const ui = load()
    const base = state(['orders']) as { pack: Record<string, unknown> }
    const pack = { ...base.pack, sandboxSetting: { key: 'currency', value: 'USD' } }
    expect(ui.packPanelHtml({ ...base, pack }) as string).toContain('<b>Sandbox mode.</b>')
    expect(ui.packPanelHtml({ ...base, pack, config: { currency: 'EUR' } }) as string).toContain('<b>Live.</b>')
  })

  it('sends numbers as numbers, yes/no as booleans, and only the settings shown', () => {
    const ui = load()
    const sent = ui.packConfigToSend(state(['orders', 'refunds'], { storeName: 'Northwind', refundAutoLimit: '75', autoLabels: true })) as { config: Record<string, unknown> }
    expect(sent.config).toEqual({ storeName: 'Northwind', currency: 'USD', refundAutoLimit: 75, autoLabels: true })
    const fewer = ui.packConfigToSend(state(['orders'], { refundAutoLimit: '75' })) as { config: Record<string, unknown> }
    expect(fewer.config).not.toHaveProperty('refundAutoLimit')
    expect((ui.packConfigToSend(state(['orders'], { storeName: '' })) as { error: string }).error).toMatch(/Store name is required/)
  })

  it('adds a Pack with POST { spec, features, config } and shows a refusal in the panel', async () => {
    const fetch = vi.fn(async () => ({ ok: false, json: async () => ({ error: 'Pack config field refundAutoLimit must be >= 0' }) }))
    const ui = load({ fetch })
    const s = state(['orders'], { storeName: 'Northwind' })
    ui.submitPack('shop', 'file:/packs/ecom', s, false)
    await vi.waitFor(() => expect(s.draw).toHaveBeenCalledTimes(2))
    const [url, init] = fetch.mock.calls[0] as unknown as [string, { method: string; body: string }]
    expect(url).toBe('/agents/shop/abilities')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ spec: 'file:/packs/ecom', features: ['orders'], config: { storeName: 'Northwind', currency: 'USD' } })
    expect((s as unknown as { message: string; messageBad: boolean }).message).toMatch(/must be >= 0/)
  })

  it('saves with PATCH, asks before removing hand-edited files, and retries with force', async () => {
    const responses = [
      { added: [], removed: ['tools/issue_refund.ts'], updated: [], refused: ['hooks/refund_guard.ts'], codeChanged: true },
      { added: [], removed: ['hooks/refund_guard.ts'], updated: [], refused: [], codeChanged: true },
    ]
    const fetch = vi.fn(async () => ({ ok: true, json: async () => responses.shift() }))
    const confirm = vi.fn(() => true)
    const loadAbilitiesTab = vi.fn()
    const refreshActauthDependentPanels = vi.fn()
    const ui = load({ fetch, confirm, loadAbilitiesTab, refreshActauthDependentPanels })
    ui.submitPack('shop', '@loopengine-co/agent-shopify-support', state(['orders'], { storeName: 'Northwind' }, 'configure'), false)
    await vi.waitFor(() => expect(loadAbilitiesTab).toHaveBeenCalled())
    const calls = fetch.mock.calls as unknown as Array<[string, { method: string; body: string }]>
    expect(calls[0][0]).toBe('/agents/shop/abilities/%40loopengine-co%2Fagent-shopify-support/pack')
    expect(calls[0][1].method).toBe('PATCH')
    expect(JSON.parse(calls[0][1].body)).toEqual({ features: ['orders'], config: { storeName: 'Northwind', currency: 'USD' }, force: false })
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('hooks/refund_guard.ts'))
    expect(JSON.parse(calls[1][1].body).force).toBe(true)
    expect(ui.notice()?.text).toMatch(/restart the server/)
    expect(refreshActauthDependentPanels).toHaveBeenCalledWith('shop')
  })

  it('says a settings-only change took effect right away', async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ added: [], removed: [], updated: ['actauth:refund-auto-under-limit'], refused: [], codeChanged: false }) }))
    const loadAbilitiesTab = vi.fn()
    const ui = load({ fetch, loadAbilitiesTab })
    ui.submitPack('shop', 'p', state(['orders', 'refunds'], { storeName: 'N', refundAutoLimit: '100' }, 'configure'), false)
    await vi.waitFor(() => expect(loadAbilitiesTab).toHaveBeenCalled())
    expect(ui.notice()?.text).toMatch(/took effect right away/)
  })
})

describe('Pack details', () => {
  it("lists a Pack's features, guards and settings in Details", () => {
    const script = [...consoleShellScript.matchAll(/<script>([\s\S]*?)<\/script>/g)][0][1]
    const body = [
      'var DECISION_LABELS = { allow: "Allow", ask: "Ask me", deny: "Never" };',
      'function decisionPill() { return ""; }',
      fn(script, 'renderAbilityDetails'),
      fn(script, 'packDetailsHtml'),
      'return renderAbilityDetails;',
    ].join('\n')
    const render = new Function('esc', body)(escapeHtml) as (d: unknown) => string
    const html = render({ name: 'pack-ecommerce', version: '1.0.0', kind: 'pack', tools: [], skills: [], settings: [], hooks: ['hooks/refund_guard.ts'], pack: PACK })
    expect(html).toContain('>Pack<')
    expect(html).toContain('2 features')
    expect(html).toContain('Off by default')
    expect(html).toContain('Auto-approve limit')
    expect(html).toContain('refund_guard')
  })
})

describe('page scripts still parse', () => {
  it('parses the agent page script with the Pack configurator in it', () => {
    for (const s of [...agentsConfigPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])) {
      expect(() => new Function(s)).not.toThrow()
    }
    expect(agentsConfigPageHtml).toContain('function configurePack(')
    expect(agentsConfigPageHtml).toContain('function addAbility(')
  })
})
