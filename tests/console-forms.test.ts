// The Build dialog and the Context page, run against a small stand-in for the
// page: enough of the DOM for the fields, buttons and requests they use.
import { describe, expect, it } from 'vitest'
import { buildAgentDialogBody, buildAgentDialogHtml } from '#web/build-agent-dialog.js'
import { contextPageHtml } from '#web/context-page.js'
import * as styles from '#web/dev-ui-styles.js'

type Listener = (e: Record<string, unknown>) => void
class El {
  value = ''
  checked = false
  hidden = false
  disabled = false
  textContent = ''
  style: Record<string, string> = {}
  dataset: Record<string, string> = {}
  classList = { toggle() {}, remove() {}, add() {} }
  options: Array<{ value: string }> = []
  selectionStart: number | null = null
  selectionEnd: number | null = null
  listeners: Record<string, Listener[]> = {}
  private html = ''
  children: El[] = []
  constructor(public tagName: string, public attrs: Record<string, string> = {}, public owner?: Page) {
    this.hidden = 'hidden' in attrs
    this.value = attrs.value ?? ''
    this.checked = 'checked' in attrs
  }
  get id() { return this.attrs.id ?? '' }
  get name() { return this.attrs.name ?? '' }
  get type() { return this.tagName === 'INPUT' ? this.attrs.type ?? 'text' : this.tagName.toLowerCase() }
  get innerHTML() { return this.html }
  set innerHTML(html: string) {
    this.html = html
    this.children = parse(html, this.owner)
    if (this.owner && this.owner.active && this.owner.active !== this) this.owner.active = null
  }
  getAttribute(n: string) { return this.attrs[n] ?? null }
  hasAttribute(n: string) { return n in this.attrs }
  setAttribute(n: string, v: string) { this.attrs[n] = v }
  addEventListener(t: string, f: Listener) { (this.listeners[t] ??= []).push(f) }
  fire(t: string, e: Record<string, unknown> = {}) { for (const f of this.listeners[t] ?? []) f.call(this, { target: this, preventDefault() {}, ...e }) }
  click() { this.fire('click') }
  focus() { if (this.owner) this.owner.active = this }
  setSelectionRange(a: number, b: number) { this.selectionStart = a; this.selectionEnd = b }
  closest(sel: string) { return sel === 'button' && this.tagName === 'BUTTON' ? this : null }
  querySelectorAll(sel: string): El[] {
    const all = this.children
    if (sel === 'input, textarea, select') return all.filter((e) => ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.tagName))
    const m = sel.match(/^(?:(\w+))?(?:\[([\w-]+)(?:="([^"]*)")?\])?(:checked)?$/)
    if (!m) return []
    return all.filter((e) => (!m[1] || e.tagName === m[1].toUpperCase()) && (!m[2] || (m[2] in e.attrs && (m[3] === undefined || e.attrs[m[2]] === m[3]))) && (!m[4] || e.checked))
  }
  querySelector(sel: string): El | null {
    return sel.split(',').map((s) => this.querySelectorAll(s.trim())[0]).find(Boolean) ?? null
  }
}
interface Page { active: El | null }
function parse(html: string, owner?: Page): El[] {
  return [...html.matchAll(/<([a-z0-9]+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*>([^<]*)/g)].map((m) => {
    const attrs = Object.fromEntries([...m[2]!.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map((a) => [a[1]!, a[2] ?? '']))
    const el = new El(m[1]!.toUpperCase(), attrs, owner)
    if (m[1] === 'textarea') el.value = m[3]!
    return el
  })
}
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }

describe('the Build dialog', () => {
  function openDialog(prefill: Record<string, unknown> = {}) {
    const sent: Array<{ url: string; body?: Record<string, unknown> }> = []
    const all = parse(buildAgentDialogHtml)
    const byId = (id: string) => all.find((e) => e.id === id)!
    const dlg = Object.assign(byId('baDialog'), { children: all, showModal() {}, close() {}, open: false })
    Object.assign(byId('baForm'), { children: all, reset() {} })
    const window: Record<string, unknown> = {}
    const fetch = (url: string, o?: { method?: string; body?: string }) => {
      sent.push({ url, ...(o?.body ? { body: JSON.parse(o.body) as Record<string, unknown> } : {}) })
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ connectedApps: [], workspaceTools: [] }) })
    }
    new Function('document', 'window', 'fetch', 'location', buildAgentDialogBody)({ getElementById: byId, addEventListener() {}, querySelector: () => null }, window, fetch, {})
    void dlg
    ;(window.leBuildAgent as { open: (p: unknown) => void }).open(prefill)
    return { byId, submit: () => byId('baForm').fire('submit'), builds: () => sent.filter((s) => s.url === '/agents/build') }
  }

  it('goes on to the apps when Enter is pressed on step 1, and builds from step 2', async () => {
    const d = openDialog({ displayName: 'Refunds' })
    d.submit()
    await settle()
    expect(d.builds()).toHaveLength(0)
    expect(d.byId('baStepHint').textContent).toBe('Step 2 of 2')
    expect(d.byId('baCreate').hidden).toBe(false)
    d.submit()
    await settle()
    expect(d.builds()).toHaveLength(1)
  })

  it('stays on step 1 when there is no name', () => {
    const d = openDialog()
    d.submit()
    expect(d.byId('baStepHint').textContent).toBe('Step 1 of 2')
    expect(d.byId('baError').textContent).toContain('name')
  })

  it('sends an HTTP tool that was filled in, and won\u2019t build with half of one', async () => {
    const d = openDialog({ displayName: 'Refunds' })
    d.byId('baNext').click()
    d.byId('baToggleHttp').click()
    d.byId('baHttpName').value = 'lookup_order'
    d.submit()
    await settle()
    expect(d.builds()).toHaveLength(0)
    expect(d.byId('baError').textContent).toContain('URL')
    d.byId('baHttpUrl').value = 'https://api.example.com/{id}'
    d.submit()
    await settle()
    expect(d.builds()[0]!.body!.httpTool).toMatchObject({ name: 'lookup_order', url: 'https://api.example.com/{id}' })
  })

  it('really hides the parts marked hidden', () => {
    const css = Object.values(styles).filter((v): v is string => typeof v === 'string').join('\n')
    for (const el of parse(buildAgentDialogHtml).filter((e) => e.hidden)) {
      for (const cls of (el.attrs.class ?? '').split(' ').filter(Boolean)) {
        const shows = new RegExp(`\\.${cls} \\{[^}]*display:`).test(css)
        if (shows) expect(css, `${el.id} is .${cls}`).toContain(`.${cls}[hidden] { display: none; }`)
      }
    }
  })
})

describe('the Context page', () => {
  const job = (over: Record<string, unknown> = {}) => ({ id: 'job_1', name: 'Refunds', apps: [], steps: ['One'], rules: [], handoffs: [], examples: [], docs: [], readiness: { described: true, examples: 0, appsMissing: [], ready: true }, ...over })

  async function openPage(
    first: Record<string, unknown>,
    openDialog: (prefill: Record<string, unknown>) => void = () => {},
    rules: string[] = [],
    scopeExtra: Record<string, unknown> = {},
  ) {
    const state = { job: first, rules, sent: [] as Array<{ method: string; url: string; body: Record<string, unknown> }>, reply: (_method: string, _url: string): unknown => ({}) }
    const doc: Page = { active: null }
    const page = new El('DIV', { id: 'cxPage' }, doc)
    const file = new El('INPUT', { id: 'cxDocFile' })
    const document = {
      getElementById: (id: string) => (id === 'cxPage' ? page : id === 'cxDocFile' ? file : page.children.find((e) => e.id === id) ?? null),
      querySelector: () => null,
      addEventListener() {},
      get activeElement() { return doc.active },
    }
    const window = { leShell: { esc: (s: unknown) => String(s ?? ''), space: () => 'default', spaceName: () => 'Default' }, leBuildAgent: { open: openDialog }, addEventListener() {} }
    const scope = () => ({ space: 'default', profile: {}, rules: state.rules, apps: [], connectedApps: [], jobs: [state.job], suggestions: [], automateNext: null, agents: [], documents: [], memories: [], canSuggest: true, ...scopeExtra })
    const fetch = async (url: string, o: { method: string; body?: string }) => {
      if (o.method === 'GET') return { ok: true, json: async () => scope() }
      state.sent.push({ method: o.method, url, body: o.body ? (JSON.parse(o.body) as Record<string, unknown>) : {} })
      const reply = await state.reply(o.method, url)
      if (reply instanceof Error) throw reply
      // Like the server, which sends the page's data back with most changes.
      return { ok: true, json: async () => ({ ...scope(), ...(reply as object) }) }
    }
    const location = { search: '?job=job_1', href: 'http://x/context?job=job_1' }
    const script = [...contextPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!).find((s) => s.includes('cxPage'))!
    new Function('document', 'window', 'fetch', 'location', 'history', script)(document, window, fetch, location, { pushState() {}, replaceState() {} })
    await settle()
    const press = async (attr: string, value?: string) => {
      const btn = page.children.find((e) => e.tagName === 'BUTTON' && attr in e.attrs && (value === undefined || e.attrs[attr] === value))
      expect(btn, `button ${attr}=${value}`).toBeTruthy()
      page.fire('click', { target: btn })
      await settle()
    }
    return { state, page, press, field: (id: string) => page.children.find((e) => e.id === id) }
  }

  it('keeps typed steps when saving them fails, then saves them', async () => {
    const p = await openPage(job())
    await p.press('data-edit', 'steps')
    p.field('cxSteps')!.value = 'My step\nAnother'
    p.state.reply = () => new Error('Failed to fetch')
    await p.press('data-save', 'steps')
    expect(p.page.innerHTML).toContain('Failed to fetch')
    expect(p.field('cxSteps')!.value).toBe('My step\nAnother')
    p.state.reply = () => ({})
    await p.press('data-save', 'steps')
    expect(p.state.sent.at(-1)!.body.steps).toEqual(['My step', 'Another'])
    expect(p.field('cxSteps')).toBeUndefined()
  })

  it('keeps indented sub-steps and bullets nested inside their parent step and renders sub-lists', async () => {
    const p = await openPage(job())
    await p.press('data-edit', 'steps')
    p.field('cxSteps')!.value = [
      '      1. Extract standardized facts from the listing.',
      '      2. Follow the strict decision ladder:',
      '          1. Over weight/size limit or hard US ban -> no.',
      '          2. Critical fact unknown -> ask a person.',
      '      3. Unsettled / gray zone -> call system_ask_user with:',
      '          \u2022 options: ["Yes", "No"]',
      '          \u2022 reasons: 2-4 short tappable reasons',
    ].join('\n')
    const savedSteps = [
      'Extract standardized facts from the listing.',
      'Follow the strict decision ladder:\n  1. Over weight/size limit or hard US ban -> no.\n  2. Critical fact unknown -> ask a person.',
      'Unsettled / gray zone -> call system_ask_user with:\n  \u2022 options: ["Yes", "No"]\n  \u2022 reasons: 2-4 short tappable reasons',
    ]
    p.state.reply = () => {
      p.state.job = job({ steps: savedSteps })
      return {}
    }
    await p.press('data-save', 'steps')
    expect(p.state.sent.at(-1)!.body.steps).toEqual(savedSteps)
    expect(p.page.innerHTML).toContain('<ol class="cx-substeps"><li>Over weight/size limit or hard US ban -> no.</li><li>Critical fact unknown -> ask a person.</li></ol>')
    expect(p.page.innerHTML).toContain('<ul class="cx-substeps"><li>options: ["Yes", "No"]</li><li>reasons: 2-4 short tappable reasons</li></ul>')
    // Re-opening and saving again round-trips identically without duplicating numbers or breaking nesting.
    await p.press('data-edit', 'steps')
    expect(p.field('cxSteps')!.value).toBe(savedSteps.join('\n'))
    await p.press('data-save', 'steps')
    expect(p.state.sent.at(-1)!.body.steps).toEqual(savedSteps)
  })

  it('keeps text being typed, and the cursor, when a draft arrives', async () => {
    const p = await openPage(job({ steps: [] }))
    let arrive = () => {}
    p.state.reply = () => new Promise((r) => { arrive = () => r({}) })
    await p.press('data-draft')
    await p.press('data-edit', 'facts')
    const typing = p.field('cxFSummary')!
    typing.value = 'Never promise a date'
    typing.focus()
    typing.setSelectionRange(5, 5)
    p.state.job = job({ steps: [], proposal: { by: 'Context Builder', steps: ['Drafted'], questions: [] } })
    arrive()
    await settle()
    expect(p.page.innerHTML).toContain('Drafted')
    expect(p.field('cxFSummary')).not.toBe(typing)
    expect(p.field('cxFSummary')).toMatchObject({ value: 'Never promise a date', selectionStart: 5 })
  })

  it('still saves a draft\u2019s tools after the first try failed', async () => {
    const p = await openPage(job({ steps: [], proposal: { by: 'Context Builder', steps: ['Drafted'], questions: [], tools: { shop: ['get_order'] } } }))
    await p.press('data-steps-edit')
    p.state.reply = () => new Error('Failed to fetch')
    await p.press('data-save', 'steps')
    p.state.reply = () => ({})
    p.state.sent.length = 0
    await p.press('data-save', 'steps')
    expect(p.state.sent.map((s) => s.url)).toEqual(['/context/jobs/job_1', '/context/jobs/job_1/steps/discard'])
    expect(p.state.sent[0]!.body).toMatchObject({ steps: ['Drafted'], tools: { shop: ['get_order'] } })
  })

  it('does not carry text over to another editor, or back after Cancel', async () => {
    const p = await openPage(job())
    await p.press('data-edit', 'steps')
    p.field('cxSteps')!.value = 'Dropped'
    await p.press('data-cancel')
    await p.press('data-edit', 'steps')
    expect(p.field('cxSteps')!.value).toBe('One')
  })

  it('offers to update the agent only when the page is ahead, asking twice if that replaces edits', async () => {
    const current = await openPage(job({ agent: 'shop', skill: 'refunds', link: 'current' }))
    expect(current.page.innerHTML).not.toContain('data-update-agent')
    const ahead = await openPage(job({ agent: 'shop', skill: 'refunds', link: 'job-changed' }))
    expect(ahead.page.innerHTML).toContain('not on the agent yet')
    await ahead.press('data-update-agent')
    expect(ahead.state.sent).toMatchObject([{ url: '/agents/shop/jobs/from-context', body: { jobId: 'job_1', update: true } }])
    expect(ahead.state.sent[0]!.body.replace).toBeUndefined()
    const both = await openPage(job({ agent: 'shop', skill: 'refunds', link: 'both-changed' }))
    await both.press('data-update-agent')
    expect(both.state.sent).toHaveLength(0)
    await both.press('data-update-agent')
    expect(both.state.sent[0]!.body).toMatchObject({ update: true, replace: true })
  })

  it('builds an agent in one click, without the dialog, and links to its tests', async () => {
    const p = await openPage(job())
    let done = (_v: unknown) => {}
    p.state.reply = () => new Promise((r) => { done = r })
    await p.press('data-build')
    expect(p.state.sent).toEqual([{ method: 'POST', url: '/agents/build', body: { jobId: 'job_1', space: 'default' } }])
    expect(p.page.innerHTML).toContain('Creating the agent')
    await p.press('data-build')
    expect(p.state.sent).toHaveLength(1)
    p.state.job = job({ agent: 'refunds', skill: 'refunds', link: 'current' })
    done({ ok: true, name: 'refunds', displayName: 'Refunds', registered: true, evaluateUrl: '/agents/config?agent=refunds&tab=evaluate' })
    await settle()
    expect(p.page.innerHTML).toContain('Created the agent Refunds.')
    expect(p.page.innerHTML).toContain('href="/agents/config?agent=refunds&tab=evaluate">Test it')
    expect(p.page.innerHTML).toContain('Done by an agent')
  })

  it('shows why it failed, and can be clicked again', async () => {
    const p = await openPage(job())
    p.state.reply = () => new Error('No model is ready')
    await p.press('data-build')
    expect(p.page.innerHTML).toContain('No model is ready')
    p.state.reply = () => ({ displayName: 'Refunds' })
    await p.press('data-build')
    expect(p.state.sent).toHaveLength(2)
  })

  it('opens the dialog from Customize first', async () => {
    const opened: Array<Record<string, unknown>> = []
    const p = await openPage(job(), (prefill) => opened.push(prefill))
    await p.press('data-customize')
    expect(opened).toMatchObject([{ displayName: 'Refunds', jobId: 'job_1' }])
    expect(p.state.sent).toHaveLength(0)
  })

  it('offers to connect a missing app instead of building', async () => {
    const p = await openPage(job({ apps: ['mcp-slack'], readiness: { described: true, examples: 0, appsMissing: ['mcp-slack'], ready: false } }))
    expect(p.page.innerHTML).toContain('href="/config?section=apps">Connect mcp-slack')
    expect(p.page.innerHTML).not.toContain('data-build')
  })

  it('shows the space as one flat page, with everything in view', async () => {
    const memories = [{ id: 'mem_1', content: 'Emma is allergic to nuts', pinned: true, source: 'human' }]
    const p = await openPage(job(), undefined, ['Never promise a date', 'Say thanks'], { memories, automateNext: 'job_1', profile: { about: 'A ceramics shop' } })
    await p.press('data-back')
    const order = ['A ceramics shop', 'Never promise a date', 'Automate next: Refunds', 'Apps in this space', 'Work in this space', 'Documents in this space', 'Memory in this space', 'Emma is allergic to nuts', 'Suggested jobs'].map((s) => p.page.innerHTML.indexOf(s))
    expect(order).not.toContain(-1)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    // Removing a rule asks first.
    await p.press('data-rule-del', '0')
    expect(p.state.sent).toHaveLength(0)
  })

  it('opens the editor from an empty section, and saves from it', async () => {
    const p = await openPage(job())
    await p.press('data-back')
    await p.press('data-edit', 'about')
    p.field('cxAbout')!.value = 'A ceramics shop'
    await p.press('data-save', 'about')
    expect(p.state.sent.at(-1)).toMatchObject({ method: 'PUT', url: '/context/profile', body: { about: 'A ceramics shop' } })
    expect(p.field('cxAbout')).toBeUndefined()
  })

  it('omits the More detail section, shows existing job rules directly, and says what comes first without steps', async () => {
    const rule = { text: 'Offer an exchange', from: 'you' }
    const p = await openPage(job({ rules: [rule] }))
    expect(p.page.innerHTML).not.toContain('More detail')
    expect(p.page.innerHTML).toContain('Offer an exchange')
    expect(p.page.children.filter((e) => 'data-jrule-del' in e.attrs)).toHaveLength(1)

    const blank = await openPage(job({ steps: [], readiness: { described: false, examples: 0, appsMissing: [], ready: false } }))
    expect(blank.page.innerHTML).not.toContain('More detail')
    expect(blank.page.innerHTML).toContain('What to do next')
    expect(blank.page.innerHTML).not.toContain('data-build')
  })

  it('lists an app the job uses even when it is not connected, so it can be taken off', async () => {
    const p = await openPage(job({ apps: ['mcp-slack'], tools: { 'mcp-slack': ['post_message'] }, readiness: { described: true, examples: 0, appsMissing: ['mcp-slack'], ready: false } }))
    await p.press('data-edit', 'tools')
    expect(p.page.innerHTML).toContain('name="cxFApp" value="mcp-slack" checked')
    expect(p.page.innerHTML).toContain('data-app="mcp-slack" value="post_message" checked')
  })

  it('says which model a new agent starts on and why, and lets the person choose another', async () => {
    const startsOn = { provider: 'deepseek', model: 'deepseek-flash', from: 'suggested', cost: 'low', why: 'Only reads tickets.' }
    const p = await openPage(job({ startsOn }))
    expect(p.page.innerHTML).toContain('<b>Model:</b> deepseek-flash \u00b7 low cost')
    expect(p.page.innerHTML).toContain('Suggested: Only reads tickets.')
    await p.press('data-edit', 'model')
    // Building now would leave out a choice that isn't saved yet.
    expect(p.page.innerHTML).not.toContain('data-build')
    p.field('cxModelPick')!.value = 'openai/ft:gpt/custom'
    await p.press('data-save', 'model')
    expect(p.state.sent.at(-1)).toMatchObject({ method: 'PUT', body: { model: { provider: 'openai', model: 'ft:gpt/custom' } } })
    await p.press('data-edit', 'model')
    p.field('cxModelPick')!.value = ''
    await p.press('data-save', 'model')
    expect(p.state.sent.at(-1)).toMatchObject({ body: { model: null } })
  })

  it('offers a suggestion when there is none, and a key instead of building without one', async () => {
    const p = await openPage(job({ startsOn: { provider: 'deepseek', model: 'deepseek-v4-pro', from: 'default' } }))
    await p.press('data-draft-mode', 'model')
    expect(p.state.sent).toMatchObject([{ method: 'POST', url: '/context/jobs/job_1/draft', body: { mode: 'model' } }])
    for (const startsOn of [null, { provider: 'openai', model: 'x', from: 'you', keyMissing: true }]) {
      const none = await openPage(job({ startsOn }))
      expect(none.page.innerHTML).toContain('href="/config?section=models">Add a model key')
      expect(none.page.innerHTML).not.toContain('data-build')
    }
  })

  it('lets a person edit a Space memory fact inline and keeps typed changes on failure', async () => {
    const memories = [{ id: 'mem_1', content: 'Mom birthday is May 14', pinned: true, source: 'human' }]
    const p = await openPage(job(), undefined, [], { memories })
    await p.press('data-back')
    await p.press('data-edit', 'mem:mem_1')
    p.field('cxMemEditContent')!.value = 'Mom birthday is May 15'
    p.state.reply = () => new Error('Network error')
    await p.press('data-save', 'mem:mem_1')
    expect(p.page.innerHTML).toContain('Network error')
    expect(p.field('cxMemEditContent')!.value).toBe('Mom birthday is May 15')
    p.state.reply = () => ({ ok: true })
    await p.press('data-save', 'mem:mem_1')
    expect(p.state.sent.at(-1)).toMatchObject({
      method: 'PATCH',
      url: '/context/memory/mem_1',
      body: { content: 'Mom birthday is May 15', space: 'default' },
    })
  })

  it('shows picked and suggested apps & tools in the main job section, not inside the right aside', async () => {
    const connectedApps = [{ appName: 'github', title: 'GitHub', tools: [{ remote: 'list_repos', decision: 'allow' }, { remote: 'create_issue', decision: 'ask' }] }]
    const emptyTools = await openPage(job(), undefined, [], { connectedApps })
    expect(emptyTools.page.innerHTML).toContain('Suggest tools with AI')
    expect(emptyTools.page.innerHTML).toContain('+ Pick apps &amp; tools')
    expect(emptyTools.page.innerHTML).not.toContain('<b>Apps &amp; tools:</b>')

    const suggested = await openPage(job({ proposal: { by: 'Context Builder', steps: [], tools: { github: ['list_repos', 'create_issue'] }, questions: [] } }), undefined, [], { connectedApps })
    expect(suggested.page.innerHTML).toContain('Suggested tools by Context Builder')
    expect(suggested.page.innerHTML).toContain('list_repos, create_issue (Ask me)')
    expect(suggested.page.innerHTML).toContain('Use these tools')
    expect(suggested.page.innerHTML.indexOf('Suggested tools by Context Builder')).toBeLessThan(suggested.page.innerHTML.indexOf('<aside class="cx-aside">'))

    const withTools = await openPage(job({ apps: ['github'], tools: { github: ['list_repos', 'create_issue'] } }), undefined, [], { connectedApps })
    expect(withTools.page.innerHTML).toContain('<b>GitHub:</b> list_repos, create_issue (Ask me)')
    expect(withTools.page.innerHTML.indexOf('<b>GitHub:</b>')).toBeLessThan(withTools.page.innerHTML.indexOf('<aside class="cx-aside">'))
    await withTools.press('data-edit', 'tools')
    expect(withTools.page.innerHTML).toContain('Suggest tools with AI')
  })

  it('shows agent displayName in the job aside and routes Ready to automate to Review when agents exist', async () => {
    const agents = [{ name: 'support-bot', displayName: 'Support Bot' }]
    const unlinked = await openPage(job({ fromAgent: 'support-bot' }), undefined, [], { agents, automateNext: 'job_1' })
    expect(unlinked.page.innerHTML).toContain('Add it to Support Bot')
    expect(unlinked.page.innerHTML).not.toContain('Add it to support-bot')
    await unlinked.press('data-back')
    expect(unlinked.page.innerHTML).toContain('Review &amp; automate')
    expect(unlinked.page.innerHTML).not.toContain('Build an agent for it')

    const linked = await openPage(job({ agent: 'support-bot', skill: 'refunds', link: 'current' }), undefined, [], { agents })
    expect(linked.page.innerHTML).toContain('on <b>Support Bot</b>')
  })

  it('adds a rule and a fact, each in its own place', async () => {
    const p = await openPage(job(), undefined, ['Say thanks'])
    await p.press('data-back')
    await p.press('data-edit', 'rule')
    p.field('cxRuleNew')!.value = 'Never suggest nuts'
    await p.press('data-save', 'rule')
    expect(p.state.sent).toMatchObject([{ method: 'PUT', url: '/context/scope/rules', body: { rules: ['Say thanks', 'Never suggest nuts'] } }])

    const q = await openPage(job())
    await q.press('data-back')
    await q.press('data-edit', 'addmem')
    // The fact comes first, and has the cursor.
    expect(q.page.innerHTML.indexOf('cxMemContent')).toBeLessThan(q.page.innerHTML.indexOf('cxMemKey'))
    expect(q.field('cxMemContent')!.owner!.active).toBe(q.field('cxMemContent'))
    q.field('cxMemKey')!.value = 'family.allergies'
    q.field('cxMemContent')!.value = 'Emma is allergic to nuts'
    q.state.reply = () => new Error('Network error')
    await q.press('data-save', 'addmem')
    expect([q.field('cxMemKey')!.value, q.field('cxMemContent')!.value]).toEqual(['family.allergies', 'Emma is allergic to nuts'])
    q.state.reply = () => ({})
    await q.press('data-save', 'addmem')
    expect(q.state.sent.at(-1)).toMatchObject({ method: 'POST', url: '/context/memory', body: { content: 'Emma is allergic to nuts', key: 'family.allergies', pinned: true } })
  })

  it('shows on a job what it uses from the space, without what agents do not know', async () => {
    const p = await openPage(job({ docs: ['doc_2'], readDocs: ['doc_1', 'doc_2'] }), undefined, ['Never promise a date'], {
      profile: { about: 'A ceramics shop' },
      apps: [{ appName: 'mcp-shop', title: 'Shopify' }],
      memories: [{ id: 'mem_1', content: 'Support is #cs-help', pinned: true, source: 'human' }, { id: 'mem_3', content: 'Returns take 14 days', pinned: true, source: 'human' }, { id: 'mem_2', content: 'Unticked', pinned: false, source: 'human' }],
      documents: [{ id: 'doc_1', title: 'Refund policy' }, { id: 'doc_2', title: 'Attached guide' }, { id: 'doc_3', title: 'Opening hours' }],
    })
    const used = p.page.innerHTML.slice(p.page.innerHTML.indexOf('id="cx-from-space"')).split('</section>')[0]!
    for (const text of ['A ceramics shop', 'Never promise a date', 'Support is #cs-help', 'Shopify', 'Refund policy <span class="cx-chip tint">Read for these steps</span>', '<li>Opening hours</li>', 'Shared by every job in this space', 'Read when they fit the job']) expect(used).toContain(text)
    // Each item stands on its own, and says what it is.
    expect(used).toContain('<b>Memory</b><span class="cx-msrc">Agents always know these</span></div><ul><li>Support is #cs-help</li><li>Returns take 14 days</li></ul>')
    // Off for agents; and an attached document has its own section.
    expect(used).not.toMatch(/Unticked|Attached guide/)
    expect(p.page.innerHTML).toContain('Attached guide <span class="cx-chip tint">Read for these steps</span>')
    expect((await openPage(job())).page.innerHTML).toContain('This space has no rules, memory or documents yet.')
  })

  it('sets the steps apart from the other sections, written, drafted or missing', async () => {
    const proposal = { steps: ['Find the order'], questions: [], by: 'Context Builder', at: '' }
    for (const over of [{}, { steps: [] }, { steps: [], proposal }, { proposal }]) {
      const p = await openPage(job(over))
      expect(p.page.innerHTML.match(/cx-stepcard/g)).toHaveLength(1)
      expect(p.page.innerHTML).toContain('<section class="cx-sec cx-stepcard" id="cx-steps-card"><div class="cx-head"><h2>How you normally do it</h2>')
      expect(p.page.innerHTML).toContain('<section class="cx-sec cx-resultcard" id="cx-result-card"><div class="cx-head"><h2>What should be true when it\u2019s done?</h2>')
      expect(p.page.innerHTML.indexOf('id="cx-result-card"')).toBeLessThan(p.page.innerHTML.indexOf('id="cx-steps-card"'))
    }
  })

  it('lets a person write or edit the job result, and automate a result-only job without steps', async () => {
    const connectedApps = [{ appName: 'github', title: 'GitHub', tools: [{ remote: 'list_repos', decision: 'allow' }] }]
    const resultOnly = await openPage(
      job({
        result: 'The customer gets a correct refund, or a clear reason why not.',
        steps: [],
        readiness: { described: true, examples: 0, appsMissing: [], ready: true },
      }),
      undefined,
      [],
      { connectedApps },
    )
    expect(resultOnly.page.innerHTML).toContain('The customer gets a correct refund, or a clear reason why not.')
    expect(resultOnly.page.innerHTML).toContain('data-build="job_1"')
    expect(resultOnly.page.innerHTML).toContain('Suggest tools with AI')
    await resultOnly.press('data-edit', 'result')
    resultOnly.field('cxResult')!.value = 'Updated done condition'
    await resultOnly.press('data-save', 'result')
    expect(resultOnly.state.sent.at(-1)).toMatchObject({ method: 'PUT', url: '/context/jobs/job_1', body: { result: 'Updated done condition' } })
    await resultOnly.press('data-back')
    expect(resultOnly.page.innerHTML).toContain('<span class="cx-chip ok">Result set</span>')

    const combinedDraft = await openPage(
      job({
        steps: [],
        readiness: { described: false, examples: 0, appsMissing: [], ready: false },
        proposal: { by: 'Context Builder', result: 'Customer gets refund or reason.', steps: ['Find order', 'Check date'], tools: { github: ['list_repos'] }, questions: [] },
      }),
      undefined,
      [],
      { connectedApps },
    )
    expect(combinedDraft.page.innerHTML).toContain('Customer gets refund or reason.')
    expect(combinedDraft.page.innerHTML).toContain('Use result, steps &amp; tools')
    await combinedDraft.press('data-steps-edit')
    combinedDraft.field('cxDraftResult')!.value = 'Edited result'
    combinedDraft.field('cxSteps')!.value = 'Find order\nCheck policy'
    await combinedDraft.press('data-save', 'steps')
    expect(combinedDraft.state.sent.map((s) => s.url)).toEqual(['/context/jobs/job_1', '/context/jobs/job_1/steps/discard'])
    expect(combinedDraft.state.sent[0]!.body).toMatchObject({
      result: 'Edited result',
      steps: ['Find order', 'Check policy'],
      tools: { github: ['list_repos'] },
    })
  })

  it('names the documents read for a draft', async () => {
    const proposal = { steps: ['Find the order'], questions: [], by: 'Context Builder', at: '', readDocs: ['doc_1', 'doc_gone'] }
    const p = await openPage(job({ steps: [], proposal }), undefined, [], { documents: [{ id: 'doc_1', title: 'Refund policy' }] })
    expect(p.page.innerHTML).toContain('Read for this draft: Refund policy, Removed document')
  })

  it('has one tick per memory: remembered by agents, or unknown to them', async () => {
    const memories = [{ id: 'mem_1', content: 'A memory', pinned: true, source: 'human' }, { id: 'mem_2', content: 'Another', pinned: false, source: 'agent' }]
    const open = async (pinnedChars: number) => {
      const p = await openPage(job(), undefined, [], { memories, memoryBudget: { pinnedChars, maxPinnedChars: 2500 } })
      await p.press('data-back')
      return p
    }
    const p = await open(126)
    const tick = (id: string) => p.page.children.find((e) => e.attrs['data-mem-on'] === id)!
    expect([tick('mem_1').checked, tick('mem_2').checked]).toEqual([true, false])
    // Said once, not on every row; who saved it only when an agent did.
    expect(p.page.innerHTML.match(/Agents here remember what\u2019s ticked. They don\u2019t know about the rest./g)).toHaveLength(1)
    expect(p.page.innerHTML.match(/class="cx-rowi cx-mem off"/g)).toHaveLength(1)
    expect(p.page.innerHTML.match(/Saved by an agent/g)).toHaveLength(1)
    expect(p.page.innerHTML).not.toMatch(/data-mem-promote|data-mem-del/)
    // The limit shows only when it is close.
    expect(p.page.innerHTML).not.toContain('2500')
    expect((await open(2100)).page.innerHTML).toContain('Almost no room left in what agents here remember (2100 of 2500 characters)')

    tick('mem_1').checked = false
    p.page.fire('change', { target: tick('mem_1') })
    await new Promise((r) => setTimeout(r, 5))
    expect(p.state.sent).toMatchObject([{ method: 'PATCH', url: '/context/memory/mem_1', body: { pinned: false } }])
    // A change that wasn't saved doesn't look saved.
    p.state.reply = () => new Error('Network error')
    tick('mem_2').checked = true
    p.page.fire('change', { target: tick('mem_2') })
    await new Promise((r) => setTimeout(r, 5))
    expect(p.page.innerHTML).toContain('Network error')
    expect(tick('mem_2').checked).toBe(false)
  })

  it('makes a memory a rule, or removes it, from its Edit form', async () => {
    const memories = [{ id: 'mem_1', key: 'nuts', content: 'No nuts', pinned: true, source: 'human' }]
    const p = await openPage(job(), undefined, [], { memories })
    await p.press('data-back')
    await p.press('data-edit', 'mem:mem_1')
    expect(p.page.innerHTML).toContain('Short name: <code>nuts</code>')
    // What was typed goes into the rule, not the words from before.
    p.field('cxMemEditContent')!.value = 'Never any nuts'
    await p.press('data-mem-promote', 'mem_1')
    expect(p.state.sent.map((s) => [s.method, s.url, s.body.content])).toEqual([
      ['PATCH', '/context/memory/mem_1', 'Never any nuts'],
      ['POST', '/context/memory/mem_1/promote', undefined],
    ])
    expect(p.page.innerHTML).not.toContain('cxMemEditContent')

    await p.press('data-edit', 'mem:mem_1')
    await p.press('data-mem-del', 'mem_1')
    expect(p.state.sent).toHaveLength(2)
    await p.press('data-mem-del', 'mem_1')
    expect(p.state.sent.at(-1)).toMatchObject({ method: 'DELETE', url: '/context/memory/mem_1?space=default' })
    expect(p.page.innerHTML).not.toContain('cxMemEditContent')
  })

  it('says so when there are too many rules, and keeps what was typed', async () => {
    const p = await openPage(job(), undefined, Array.from({ length: 20 }, (_, i) => `Rule ${i}`))
    await p.press('data-back')
    await p.press('data-edit', 'rule')
    p.field('cxRuleNew')!.value = 'One more'
    await p.press('data-save', 'rule')
    expect(p.state.sent).toHaveLength(0)
    expect(p.page.innerHTML).toContain('up to 20 rules')
    expect(p.field('cxRuleNew')!.value).toBe('One more')
  })
})
