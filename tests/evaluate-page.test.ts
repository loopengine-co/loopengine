// The Evaluate tab and the Runs tab's rating, run as the page runs them
// against a stand-in page (tests/mini-dom.ts) and server.
import { describe, expect, it } from 'vitest'
import { agentsConfigPageHtml } from '#web/agents-config-page.js'
import { evaluateScript } from '#web/agents-config/evaluate-script.js'
import { MiniDoc, settle, type MiniEl } from './mini-dom.js'

type Json = Record<string, any>
interface Sent { method: string; url: string; body: Json }
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const CASE = { id: 'c1', params: { input: 'Where is order 1?' }, createdAt: '2026-12-01T00:00:00Z' }
const SAVED_AT = '2026-12-20T00:00:00Z'
const draftView = (over: Json = {}, draft: Json = {}): Json => ({
  draft: { savedAt: SAVED_AT, savedBy: 'Self-Improve', basedOn: 1, fields: { instructions: 'Be polite.\nGive tracking.' }, suggestion: { summary: 'People ask for tracking.', changes: [{ what: 'Always give tracking', why: '2 runs needed work' }], open: ['Which carrier?'] }, ...draft },
  changes: [{ field: 'instructions', added: ['Give tracking.'], removed: ['Say hello.'] }],
  current: 1, next: 2, stale: false, evaluation: { state: 'passed' }, ...over,
})
const compared = (verdict = 'better'): Json => ({ mode: 'compare', at: '2026-12-20T01:00:00Z', workflowVersion: 1, draft: { savedAt: SAVED_AT }, cases: [{ caseId: 'c1', result: 'On its way. Tracking 1Z.', judgment: { verdict, summary: 'It gives tracking.', misses: [] } }] })

async function openEvaluate(server: Json = {}) {
  const state: Json = {
    seed: { seed: { inputs: [] }, schedules: [], jobs: [], skills: [], primaryWorkflow: 'main' },
    feedback: { version: 1, actionable: 0, items: [] }, draft: { draft: null, changes: [] },
    evals: { cases: [CASE], rounds: [] }, versions: { current: 1, versions: [{ number: 1 }] },
    candidates: { candidates: [] }, judge: { judge: { provider: 'kimi', model: 'k', why: 'other_provider' }, chosen: null, options: [] },
    job: { job: { id: 'main' }, autoImprove: { autoImprove: true, cadence: 'weekly', autoPublish: false } },
    ...server,
  }
  const sent: Sent[] = []
  // What a change answers with; an Error is a refusal.
  const page = { reply: (_s: Sent): unknown => ({}) }
  const read = (url: string): unknown => {
    const u = url.replace(/[?].*/, '')
    const key = u.endsWith('/eval-seed') ? 'seed' : u.endsWith('/candidates') ? 'candidates' : u.endsWith('/evals/judge') ? 'judge' : u.split('/').pop()!
    return state[key]
  }
  const fetch = async (url: string, o: { method?: string; body?: string } = {}) => {
    if (!o.method || o.method === 'GET') return { ok: true, json: async () => structuredClone(read(url)) }
    const s = { method: o.method, url: url.replace('/agents/shop', ''), body: o.body ? (JSON.parse(o.body) as Json) : {} }
    sent.push(s)
    const out = await page.reply(s)
    return out instanceof Error ? { ok: false, json: async () => ({ error: out.message }) } : { ok: true, json: async () => out ?? {} }
  }
  const document = new MiniDoc()
  document.body.innerHTML = '<div id="detail"><div id="evBench"></div></div>'
  const detail = document.body.querySelector('#detail')!
  const tabs: string[] = []
  const run = new Function('document', 'fetch', 'detail', 'escapeHtml', 'renderMarkdownPreview', 'leShell', 'switchTab', 'openAgentRunTrace', 'refreshOverviewPanel', 'refreshActauthDependentPanels',
    `var currentName = 'shop', currentTab = 'evaluate';${evaluateScript}; return { load: loadEvaluateTab, stop: clearEvalPoll };`)
  const api = run(document, fetch, detail, esc, esc, { ago: () => 'today' }, (t: string) => tabs.push(t), () => {}, () => {}, () => {}) as { load(name: string): void; stop(): void }
  api.load('shop')
  await settle()
  const $ = (sel: string): MiniEl => {
    const el = detail.querySelector(sel)
    if (!el) throw new Error(`no ${sel} in: ${detail.textContent.slice(0, 1500)}`)
    return el
  }
  const press = async (sel: string) => { $(sel).click(); await settle() }
  return { state, sent, page, document, detail, $, press, tabs, stop: api.stop, has: (sel: string) => Boolean(detail.querySelector(sel)), text: (sel = '#evBench') => $(sel).textContent }
}

describe('the Evaluate tab', () => {
  it('goes from tests to feedback to settings, with a change to review first', async () => {
    const quiet = await openEvaluate()
    expect(quiet.has('#evReview')).toBe(false)
    expect(quiet.$('#evSettings').open).toBe(false)
    const p = await openEvaluate({ draft: draftView(), evals: { cases: [CASE], rounds: [compared()] } })
    const all = p.text()
    const order = ['Review this change', 'Requests this agent should handle well', 'Improve from feedback', 'Settings'].map((t) => all.indexOf(t))
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(order[0]).toBeGreaterThanOrEqual(0)
    expect(all).not.toMatch(/dry-run|LLM Judge|golden|eval case|Self-Improve Engine/i)
  })

  it('says what a change does, why, and what only a person can answer', async () => {
    const p = await openEvaluate({ draft: draftView(), evals: { cases: [CASE], rounds: [compared()] } })
    const review = p.text('#evReview')
    for (const t of ['People ask for tracking.', 'Always give tracking', 'Why: 2 runs needed work', 'Give tracking.', 'Say hello.', 'Which carrier?', 'Better on 1 of 1 test.']) expect(review).toContain(t)
    expect(p.$('#evPublishBtn').disabled).toBe(false)

    p.$('[data-ev-answer]').value = 'UPS'
    p.page.reply = (s) => (s.url === '/improve' ? { instructions: 'Be polite.\nName UPS.', from: { instructions: 'Be polite.' }, changes: [], open: [] } : {})
    await p.press('#evAnswerBtn')
    expect(p.sent.find((s) => s.url === '/improve')!.body).toEqual({ answers: [{ question: 'Which carrier?', answer: 'UPS' }] })
  })

  it('asks why before publishing a change that does worse', async () => {
    const p = await openEvaluate({ draft: draftView({ evaluation: { state: 'broken' } }), evals: { cases: [CASE], rounds: [compared('worse')] } })
    expect(p.text('#evReview')).toContain('Worse on 1 of 1 test.')
    await p.press('#evPublishBtn')
    expect(p.sent).toHaveLength(0)
    // By the button, not above a card taller than the screen.
    expect(p.text('#evReview .ev-status')).toBe('Say why you want to publish it anyway.')
    p.$('#evAnywayReason').value = 'It is a new policy'
    p.page.reply = () => ({ version: 2 })
    await p.press('#evPublishBtn')
    expect(p.sent).toEqual([{ method: 'POST', url: '/publish', body: { note: 'Self-Improve: Always give tracking', anyway: 'It is a new policy' } }])
    expect(p.text()).toContain('Published. Version 2 is live now.')
  })

  it('hides Suggest again when current version has no feedback, offers Update to vN, and lets Suggest again work when feedback exists', async () => {
    // No feedback on v2 -> no Suggest again button; shows Update to v2 and Rate a v2 run first
    const noFb = await openEvaluate({ draft: draftView({ stale: true, current: 2 }), versions: { current: 2, versions: [] }, feedback: { version: 2, actionable: 0, items: [] } })
    expect(noFb.has('#evPublishBtn')).toBe(false)
    expect(noFb.has('#evAgainBtn')).toBe(false)
    expect(noFb.has('#evRebaseBtn')).toBe(true)
    expect(noFb.text('#evReview')).toContain('Update to v2')
    expect(noFb.text('#evReview')).toContain('Rate a v2 run first')
    await noFb.press('#evRateStaleRuns')
    expect(noFb.tabs).toEqual(['runs'])

    // With actionable feedback on v2 -> Suggest again is shown and never deletes the old draft first
    const p = await openEvaluate({ draft: draftView({ stale: true, current: 2 }), versions: { current: 2, versions: [] }, feedback: { version: 2, actionable: 1, items: [{ verdict: 'bad', note: 'Fix it' }] } })
    expect(p.has('#evPublishBtn')).toBe(false)
    expect(p.has('#evAgainBtn')).toBe(true)
    p.page.reply = () => new Error('Could not suggest right now.')
    await p.press('#evAgainBtn')
    expect(p.sent.map((s) => s.method + ' ' + s.url)).toEqual(['POST /improve'])
    expect(p.text()).toContain('Could not suggest right now.')
    expect(p.has('#evReview')).toBe(true)

    p.page.reply = (s) => (s.url === '/improve' ? { replacesDraft: true, instructions: 'Be brief.\nGive tracking.', from: { instructions: 'Be brief.' }, summary: 'S', changes: [{ what: 'W', why: 'Y' }], open: ['Q?'] } : {})
    await p.press('#evAgainBtn')
    expect(p.sent.some((s) => s.method === 'DELETE')).toBe(false)
    expect(p.sent.find((s) => s.url === '/draft')!.body).toEqual({ replace: true, instructions: 'Be brief.\nGive tracking.', suggestion: { summary: 'S', changes: [{ what: 'W', why: 'Y' }], open: ['Q?'] } })
  })

  it('updates a stale draft to the current version, and lets the user resolve same-line conflicts', async () => {
    const p = await openEvaluate({ draft: draftView({ stale: true, current: 14 }), versions: { current: 14, versions: [] } })
    expect(p.text('#evReview')).toContain('Update to v14')
    // First try returns a conflict on Instructions
    p.page.reply = () => ({
      status: 'conflicts',
      current: 14,
      conflicts: [{ id: 'instructions:1', label: 'Instructions', kind: 'text', live: 'Reply in Chinese.', draft: 'Reply in bullets.' }],
    })
    await p.press('#evRebaseBtn')
    expect(p.sent.at(-1)).toEqual({ method: 'POST', url: '/draft/rebase', body: {} })
    expect(p.text('#evConflicts')).toContain('v14 (live)')
    expect(p.text('#evConflicts')).toContain('Reply in Chinese.')
    expect(p.text('#evConflicts')).toContain('Reply in bullets.')

    // Clicking Apply before picking an option asks the user to choose
    await p.press('#evApplyRebaseBtn')
    expect(p.sent).toHaveLength(1)
    expect(p.text('#evReview .ev-status')).toContain('Choose what to keep')

    // Pick "Keep both" and apply
    const bothRadio = p.detail.querySelectorAll('input[data-ev-conflict="instructions:1"]').find((e) => e.value === 'both')!
    bothRadio.fire('change')
    await settle()
    p.page.reply = () => {
      p.state.draft = draftView({ stale: false, current: 14, evaluation: { state: 'passed' } }, { basedOn: 14 })
      return { status: 'rebased', current: 14, checked: true }
    }
    await p.press('#evApplyRebaseBtn')
    expect(p.sent.at(-1)).toEqual({ method: 'POST', url: '/draft/rebase', body: { resolutions: { 'instructions:1': 'both' } } })
    expect(p.has('#evConflicts')).toBe(false)
    expect(p.has('#evPublishBtn')).toBe(true)
    expect(p.text()).toContain('Updated to v14')
  })

  it('tries an edited request with one click, though saving it redraws the page', async () => {
    const p = await openEvaluate()
    const box = p.$('[data-ev-case-in]')
    box.value = 'Where is order 7?'
    // The mouse goes down on Try it: the box loses focus, which saves it.
    const button = p.$('[data-ev-run-case]')
    p.document.fire('pointerdown', button)
    box.fire('change')
    await settle()
    expect(p.detail.contains(button)).toBe(true)
    p.document.fire('pointerup', button)
    button.click()
    await settle()
    expect(p.sent.filter((s) => s.url === '/evaluate').map((s) => s.body)).toMatchObject([{ input: 'Where is order 7?', params: { input: 'Where is order 7?' } }])
  })

  it('closes the form once a lesson is saved, and tries the test again', async () => {
    const p = await openEvaluate()
    p.page.reply = (s) => (s.url === '/evaluate' ? { output: 'On its way.' } : {})
    await p.press('[data-ev-run-case]')
    await p.press('[data-ev-edit-case]')
    await p.press('[data-ev-save-teach-case]')
    expect(p.text('.ev-teach')).toContain('Say what it should do differently first.')
    expect(p.sent.some((s) => s.url === '/evaluate/teach')).toBe(false)

    p.$('[data-ev-rule-case]').value = 'Sign off as Maya'
    p.page.reply = (s) => (s.url === '/evaluate' ? { output: 'On its way. Maya' } : {})
    await p.press('[data-ev-save-teach-case]')
    expect(p.sent.find((s) => s.url === '/evaluate/teach')!.body).toMatchObject({ caseId: 'c1', verdict: 'edit', rule: 'Sign off as Maya', editedOutput: '', output: 'On its way.' })
    expect(p.has('.ev-teach')).toBe(false)
    expect(p.text('.ev-out')).toContain('On its way. Maya')
  })

  it('keeps the form, and what was typed, when a lesson could not be saved', async () => {
    const p = await openEvaluate({ evals: { cases: [{ ...CASE, approved: { at: '2026-12-02T00:00:00Z', output: 'On its way.' } }], rounds: [] } })
    expect(p.$('[data-ev-good-case]').getAttribute('aria-pressed')).toBe('true')
    await p.press('[data-ev-edit-case]')
    p.$('[data-ev-rule-case]').value = 'Sign off as Maya'
    p.page.reply = () => new Error('Disk full')
    await p.press('[data-ev-save-teach-case]')
    expect(p.text('.ev-teach')).toContain('Disk full')
    expect(p.$('[data-ev-rule-case]').value).toBe('Sign off as Maya')
  })

  it('stops saying it is checking once the check is done', async () => {
    const p = await openEvaluate({ evals: { cases: [CASE], rounds: [], running: { done: 0, total: 1 } } })
    p.stop()
    expect(p.text('#evTests')).toContain('Checking answers')
    p.state.evals = { cases: [CASE], rounds: [{ mode: 'instructions', at: '2026-12-20T00:00:00Z', workflowVersion: 1, cases: [{ caseId: 'c1', result: 'On its way.', judgment: { summary: '', misses: [] } }] }] }
    await p.press('#evAddCaseBtn')
    p.$('#evNewCaseInput').value = 'Another'
    await p.press('#evSaveNewCaseBtn')
    expect(p.text('#evTests')).not.toContain('Checking answers' + String.fromCharCode(8230))
    expect(p.text('#evTests')).toContain('Follows its instructions')
  })

  it('counts the runs that need work, and says when only older versions have ratings', async () => {
    const item = { verdict: 'bad', note: 'Give tracking', by: 'ana', workflowVersion: 1 }
    const p = await openEvaluate({ feedback: { version: 1, actionable: 1, items: [item] } })
    expect(p.text('#evAutoSec')).toContain('1 run needs work')
    expect(p.text('#evAutoSec')).toContain('Give tracking')
    expect(p.has('#evSuggestBtn')).toBe(true)
    const old = await openEvaluate({ versions: { current: 2, versions: [] }, feedback: { version: 2, actionable: 0, items: [item] } })
    expect(old.text('#evAutoSec')).toContain('No feedback on version 2 yet')
    expect(old.has('#evSuggestBtn')).toBe(false)
    await old.press('#evRateRuns')
    expect(old.tabs).toEqual(['runs'])
  })

  it('brings an earlier version back as a change to review', async () => {
    const p = await openEvaluate({ versions: { current: 2, versions: [{ number: 2 }, { number: 1, reason: 'First version' }] } })
    p.page.reply = () => { p.state.draft = draftView({}, { restoredFrom: 1, savedBy: 'ana', suggestion: undefined }); return p.state.draft }
    await p.press('[data-ev-restore="1"]')
    expect(p.sent.map((s) => s.url)).toEqual(['/versions/1/restore'])
    expect(p.text('#evReview')).toContain('Brings back version 1')
    expect(p.$('[data-ev-restore="1"]').disabled).toBe(true)
  })

  it('shows "No test tried this change" warning without blocking Publish, and hides it for model-only changes', async () => {
    const untestedRound = {
      mode: 'compare', at: '2026-12-20T01:00:00Z', workflowVersion: 1, draft: { savedAt: SAVED_AT },
      cases: [{ caseId: 'c1', result: 'On its way.', judgment: { verdict: 'same', summary: 'Same.', change: { result: 'untested', why: 'Not an EU order.' }, misses: [] } }],
    }
    const warn = await openEvaluate({
      draft: draftView({ evaluation: { state: 'passed', changeUntested: true } }),
      evals: { cases: [CASE], rounds: [untestedRound] },
    })
    expect(warn.text('#evReview')).toContain('No test tried this change')
    expect(warn.$('#evPublishBtn').disabled).toBe(false)

    const modelRound = {
      mode: 'compare', at: '2026-12-20T01:00:00Z', workflowVersion: 1, draft: { savedAt: SAVED_AT },
      cases: [{ caseId: 'c1', result: 'On its way.', judgment: { verdict: 'same', summary: 'Same.', misses: [] } }],
    }
    const modelOnly = await openEvaluate({
      draft: draftView({ evaluation: { state: 'passed' }, changes: [{ field: 'model', from: 'gpt-5', to: 'gpt-6' }] }),
      evals: { cases: [CASE], rounds: [modelRound] },
    })
    expect(modelOnly.text('#evReview')).not.toContain('No test tried this change')
    expect(modelOnly.$('#evPublishBtn').disabled).toBe(false)
  })

  it('shows judge error summary instead of boolean "true", and shows a non-blocking note when space rules changed', async () => {
    const judgeErrRound = {
      mode: 'compare', at: '2026-12-20T01:00:00Z', workflowVersion: 1, draft: { savedAt: SAVED_AT },
      cases: [{ caseId: 'c1', result: 'On its way.', judgment: { judgeError: true, summary: 'Couldn’t judge this case: rate limit', misses: [] } }],
    }
    const errPage = await openEvaluate({
      draft: draftView({ evaluation: { state: 'unjudged', unjudged: [1] } }),
      evals: { cases: [CASE], rounds: [judgeErrRound] },
    })
    expect(errPage.text('#evReview')).toContain('Couldn’t judge this case: rate limit')
    expect(errPage.text('#evReview')).not.toContain('Test 1 true')

    const ctxPage = await openEvaluate({
      draft: draftView({ evaluation: { state: 'passed', contextChanged: true } }),
      evals: { cases: [CASE], rounds: [compared('better')] },
    })
    expect(ctxPage.text('#evReview')).toContain('Space rules or memory changed since this check.')
    expect(ctxPage.$('#evPublishBtn').disabled).toBe(false)
  })
})

describe('rating a run on the Runs tab', () => {
  function openRuns(feedback: Json | null = null) {
    const from = agentsConfigPageHtml.indexOf('function runRatingHtml')
    const source = agentsConfigPageHtml.slice(from, agentsConfigPageHtml.indexOf("// Runs tab: this agent's recent runs", from))
    const document = new MiniDoc()
    const sent: Sent[] = []
    const tabs: string[] = []
    const fetch = async (url: string, o: { method: string; body: string }) => { sent.push({ method: o.method, url, body: JSON.parse(o.body) as Json }); return { ok: true, json: async () => ({}) } }
    const api = new Function('document', 'fetch', 'escapeHtml', 'switchTab', `var evalLoadedFor = 'shop';${source}; return { html: runRatingHtml, wire: wireRunRating, loaded: function () { return evalLoadedFor; } };`)(document, fetch, esc, (t: string) => tabs.push(t)) as { html(f: Json | null): string; wire(h: MiniEl): void; loaded(): string | null }
    document.body.innerHTML = `<div class="ag-run-row"><span data-ag-rate="run_1">${api.html(feedback)}</span></div>`
    api.wire(document.body)
    return { body: document.body, sent, tabs, loaded: api.loaded }
  }

  it('sends Needs work with what should change, then leads to Evaluate', async () => {
    const p = openRuns()
    p.body.querySelector('[data-ag-verdict="bad"]')!.click()
    expect(p.sent).toHaveLength(0)
    p.body.querySelector('form')!.querySelector('input')!.value = ' Give tracking '
    p.body.querySelector('form')!.fire('submit')
    await settle()
    expect(p.sent).toEqual([{ method: 'POST', url: '/inbox/cases/run_1/feedback', body: { verdict: 'bad', note: 'Give tracking' } }])
    expect(p.body.querySelector('form')).toBeNull()
    expect(p.loaded()).toBeNull()
    p.body.querySelector('[data-ag-improve]')!.click()
    expect(p.tabs).toEqual(['evaluate'])
  })

  it('sends Good at once, and shows a rating given before', async () => {
    const p = openRuns()
    p.body.querySelector('[data-ag-verdict="good"]')!.click()
    await settle()
    expect(p.sent.map((s) => s.body)).toEqual([{ verdict: 'good' }])
    expect(openRuns({ verdict: 'bad', note: 'x' }).body.textContent).toContain('Needs work')
  })

  it('leaves out the sessions made by trying tests', () => {
    expect(agentsConfigPageHtml).toContain("indexOf('eval-') !== 0")
  })
})
