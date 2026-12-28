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

  async function openPage(first: Record<string, unknown>, openDialog: (prefill: Record<string, unknown>) => void = () => {}, rules: string[] = []) {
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
    const scope = () => ({ space: 'default', profile: {}, rules: state.rules, apps: [], connectedApps: [], jobs: [state.job], suggestions: [], automateNext: null, agents: [], documents: [], canSuggest: true })
    const fetch = async (url: string, o: { method: string; body?: string }) => {
      if (o.method === 'GET') return { ok: true, json: async () => scope() }
      state.sent.push({ method: o.method, url, body: o.body ? (JSON.parse(o.body) as Record<string, unknown>) : {} })
      const reply = await state.reply(o.method, url)
      if (reply instanceof Error) throw reply
      return { ok: true, json: async () => reply }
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

  it('keeps a rule being typed, and the cursor, when a draft arrives', async () => {
    const p = await openPage(job({ steps: [] }))
    let arrive = () => {}
    p.state.reply = () => new Promise((r) => { arrive = () => r({}) })
    await p.press('data-draft')
    await p.press('data-edit', 'rule-add')
    const typing = p.field('cxJRule')!
    typing.value = 'Never promise a date'
    typing.focus()
    typing.setSelectionRange(5, 5)
    p.state.job = job({ steps: [], proposal: { by: 'Context Builder', steps: ['Drafted'], questions: [] } })
    arrive()
    await settle()
    expect(p.page.innerHTML).toContain('Drafted')
    expect(p.field('cxJRule')).not.toBe(typing)
    expect(p.field('cxJRule')).toMatchObject({ value: 'Never promise a date', selectionStart: 5 })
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

  it('shows what agents should know as closed rows, opened on a click', async () => {
    const p = await openPage(job(), undefined, ['Never promise a date', 'Say thanks'])
    await p.press('data-back')
    const row = (key: string) => p.page.children.find((e) => e.attrs['data-part'] === key)!
    const removes = () => p.page.children.filter((e) => 'data-rule-del' in e.attrs).length
    expect(['about', 'rules', 'memory', 'apps', 'docs'].map((k) => row(k).attrs['aria-expanded'])).toEqual(Array(5).fill('false'))
    expect(p.page.children.some((e) => 'data-open-job' in e.attrs)).toBe(true)
    expect(removes()).toBe(0)
    await p.press('data-part', 'rules')
    expect(row('rules').attrs['aria-expanded']).toBe('true')
    expect(removes()).toBe(2)
    await p.press('data-part', 'rules')
    expect(removes()).toBe(0)
  })

  it('opens the editor from an empty row, and saves from it', async () => {
    const p = await openPage(job())
    await p.press('data-back')
    await p.press('data-part', 'about')
    p.field('cxAbout')!.value = 'A ceramics shop'
    await p.press('data-save', 'about')
    expect(p.state.sent.at(-1)).toMatchObject({ method: 'PUT', url: '/context/profile', body: { about: 'A ceramics shop' } })
    expect(p.field('cxAbout')).toBeUndefined()
  })

  it('keeps a job\u2019s optional detail in closed rows, and says what comes first when it has no steps', async () => {
    const rule = { text: 'Offer an exchange', from: 'you' }
    const p = await openPage(job({ rules: [rule] }))
    const row = (key: string) => p.page.children.find((e) => e.attrs['data-part'] === key)!
    const removes = () => p.page.children.filter((e) => 'data-jrule-del' in e.attrs).length
    expect(['jtools', 'jrules', 'jask', 'jexamples', 'jdocs'].map((k) => row(k).attrs['aria-expanded'])).toEqual(Array(5).fill('false'))
    expect(removes()).toBe(0)
    await p.press('data-part', 'jrules')
    expect(removes()).toBe(1)

    const blank = await openPage(job({ steps: [], readiness: { described: false, examples: 0, appsMissing: [], ready: false } }))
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
})
