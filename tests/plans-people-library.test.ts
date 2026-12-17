import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { createPerson, deletePerson, readPeople, updatePerson } from '#core/context/people.js'
import { createPlan, planState, planViews, readPlans, updatePlan } from '#core/context/plans.js'
import { checkTerms, createDoc, deleteDoc, findTerms, readDoc, readLibrary, searchLibrary, termsToPlans, updateDoc } from '#core/context/library.js'
import { guessArea } from '#core/context/areas.js'
import { readList, writeList } from '#core/context/lists.js'
import { createContextTools } from '#core/system-tools/context.js'
import { contextPageHtml } from '#web/context-page.js'

const dir = () => join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'context')
beforeEach(() => rmSync(dir(), { recursive: true, force: true }))

const tools = (scope: { read?: string[]; write?: string[] } = {}) => {
  const all = Object.fromEntries(createContextTools('chief', scope).map((t) => [t.name, t]))
  return async (name: string, input: Record<string, unknown> = {}) => JSON.parse(String(await all[name]!.execute(input as never, {} as never)))
}

describe('people', () => {
  it('have a name, a role, the areas they own and what they approve', () => {
    const maria = createPerson({ name: ' Maria ', role: 'Head of sales', areas: ['sales', 'sales', 'marketing'], owns: ['customer: Acme', ' '], approves: 'discounts over 20%' })
    expect(maria).toMatchObject({ name: 'Maria', areas: ['sales', 'marketing'], owns: ['customer: Acme'] })
    expect(() => createPerson({ name: 'x', areas: ['finance' as never] })).toThrow('area must be one of')
    expect(() => createPerson({ name: '' })).toThrow('name is required')
    const changed = updatePerson(maria.id, { role: '', areas: ['sales'] })!
    expect(changed.role).toBeUndefined()
    expect(changed.approves).toBe('discounts over 20%')
    expect(deletePerson(maria.id)).toBe(true)
    expect(readPeople()).toEqual([])
  })
})

describe('plans', () => {
  const today = '2026-12-16'

  it('say what needs doing: overdue, due soon, a decision to check', () => {
    const late = createPlan({ type: 'deadline', name: 'File VAT', due: '2026-12-10' })
    const soon = createPlan({ type: 'commitment', name: "Acme's export", due: '2026-12-20' })
    const later = createPlan({ type: 'project', name: 'Second shop', due: '2027-03-01' })
    const decision = createPlan({ type: 'decision', name: 'Raise prices 8%', expected: 'Revenue up 5%, churn flat', due: '2026-12-01' })
    expect(planState(late, today)).toEqual({ state: 'overdue', daysLeft: -6 })
    expect(planState(soon, today)).toEqual({ state: 'due_soon', daysLeft: 4 })
    expect(planState(later, today).state).toBe('open')
    expect(planState(decision, today).state).toBe('to_review')
    expect(planViews(today).map((p) => p.state)).toEqual(['overdue', 'to_review', 'due_soon', 'open'])
  })

  it('a decision is done once its outcome is in; only a decision has one', () => {
    const d = createPlan({ type: 'decision', name: 'Annual plans', expected: 'Churn under 3%', due: '2026-12-01' })
    const done = updatePlan(d.id, { outcome: { result: 'partly', note: 'churn 3.4%' } })!
    expect(done).toMatchObject({ status: 'done', outcome: { result: 'partly', note: 'churn 3.4%' } })
    const p = createPlan({ type: 'project', name: 'x' })
    expect(() => updatePlan(p.id, { outcome: { result: 'worked' } })).toThrow('only a decision')
    expect(() => updatePlan(p.id, { outcome: { result: 'great' } })).toThrow('outcome.result')
  })

  it('an owner is someone under About, shown by name; fields clear with null', () => {
    expect(() => createPlan({ type: 'project', name: 'x', ownerId: 'pe_nobody' })).toThrow('About')
    const sam = createPerson({ name: 'Sam' })
    const p = createPlan({ type: 'deadline', name: 'Lease notice', ownerId: sam.id, due: '2027-01-31', amount: 2400, unit: '$' })
    expect(planViews(today).find((x) => x.id === p.id)).toMatchObject({ owner: 'Sam', amount: 2400 })
    expect(updatePlan(p.id, { amount: null, ownerId: null })).not.toHaveProperty('amount')
    expect(() => createPlan({ type: 'project', name: 'x', due: '31/01/2027' })).toThrow('YYYY-MM-DD')
  })
})

describe('the Library', () => {
  const lease = 'OFFICE LEASE\nTerm: 12 months from 1 March 2026.\nThis lease renews automatically for a further 12 months unless either party gives 60 days notice in writing.\nRent: $2,400 per month.\n' + 'Other terms. '.repeat(1000)

  it('keeps a document’s text, finds passages and reads it in parts', () => {
    const doc = createDoc({ title: 'Office lease', type: 'contract', area: 'money', text: lease })
    expect(existsSync(join(dir(), 'library', `${doc.id}.txt`))).toBe(true)
    expect(doc).toMatchObject({ tag: 'documents', chars: lease.trim().length })
    const [hit] = searchLibrary('notice renews')
    expect(hit!.passages[0]!.text).toContain('60 days notice')
    expect(searchLibrary('notice', new Set(['legal']))).toEqual([])
    const first = readDoc(doc.id, 0, 1000)
    expect(first).toMatchObject({ at: 0, next: 1000 })
    expect(readDoc(doc.id, first.next).text.length).toBeGreaterThan(0)
    expect(() => createDoc({ title: 'Empty', text: ' ' })).toThrow('needs its text')
    expect(updateDoc(doc.id, { text: 'Short now' })!.chars).toBe(9)
    expect(deleteDoc(doc.id)).toBe(true)
    expect(existsSync(join(dir(), 'library', `${doc.id}.txt`))).toBe(false)
  })

  it('turns a contract’s terms into deadline drafts, once', async () => {
    const doc = createDoc({ title: 'Office lease', type: 'contract', area: 'money', text: lease })
    const reader = async () => checkTerms({ summary: 'Office rent', parties: ['Us', 'Landlord'], starts: '2026-03-01', ends: '2027-02-28', autoRenews: true, noticeDays: 60, amount: 2400, unit: '$', every: 'month', junk: 1, noticeDaysWrong: 'x' })
    const { doc: read, proposed } = await findTerms(doc.id, reader, new Date('2026-12-16T09:00:00Z'))
    expect(read.terms).toMatchObject({ ends: '2027-02-28', noticeDays: 60, autoRenews: true })
    expect(proposed.map((p) => [p.name, p.due])).toEqual([
      ['Decide on Office lease: last day to give notice', '2026-12-30'],
      ['Office lease renews', '2027-02-28'],
    ])
    expect(proposed[0]).toMatchObject({ type: 'deadline', area: 'money', amount: 2400, docId: doc.id, draft: { by: 'Documents' } })
    // Read again: nothing new.
    expect((await findTerms(doc.id, reader, new Date('2026-12-16T09:00:00Z'))).proposed).toEqual([])
    expect(termsToPlans({ ...read, terms: { ...read.terms!, ends: '2026-01-01' } }, '2026-12-16')).toEqual([])
    // Drafts wait for a person: agents don't see them.
    expect(planViews('2026-12-16')).toEqual([])
    expect(readPlans()).toHaveLength(2)
  })

  it('reads documents saved under the old "library" tag as "documents"', async () => {
    const doc = createDoc({ title: 'Refund policy', type: 'policy', text: 'Refunds within 30 days.' })
    writeList('library.json', readList<Record<string, unknown>>('library.json').map((d) => ({ ...d, tag: 'library' })))
    expect(readLibrary()[0]).toMatchObject({ id: doc.id, tag: 'documents' })
    expect((await tools({ read: ['documents'] })('system_context_documents')).documents).toHaveLength(1)
  })

  it('keeps only well-formed terms', () => {
    expect(checkTerms({ ends: 'next spring', noticeDays: 9999, amount: '12', parties: 'x', summary: 'ok' })).toEqual({ summary: 'ok' })
  })
})

describe('areas', () => {
  it('guesses common areas from names and addresses', () => {
    expect(guessArea('Stripe charges')).toBe('money')
    expect(guessArea('Website visits')).toBe('marketing')
  })
})

describe('agents’ tools', () => {
  it('read the team and the plans within their scope, never drafts', async () => {
    createPerson({ name: 'Maria', role: 'Sales', areas: ['sales'] })
    createPlan({ type: 'deadline', name: 'File VAT', due: '2026-12-10' })
    createPlan({ type: 'project', name: 'Proposed', due: '2027-01-10' }, new Date(), { by: 'Library', reason: 'r' })
    const all = tools()
    expect((await all('system_context_people')).people).toMatchObject([{ name: 'Maria', role: 'Sales', areas: ['sales'] }])
    const plans = (await all('system_context_plans', { type: 'deadline' })).plans
    expect(plans.map((p: { name: string }) => p.name)).toEqual(['File VAT'])
    expect(plans[0]).not.toHaveProperty('createdAt')
    const narrow = tools({ read: ['report'] })
    expect((await narrow('system_context_people')).error).toContain('may not read the team')
    expect((await narrow('system_context_plans')).error).toContain('may not read the plans')
    expect((await tools({ read: ['about', 'plans'] })('system_context_people')).people).toHaveLength(1)
  })

  it('hide a sensitive plan from Standard agents, and a sensitive document’s dates too', async () => {
    createPlan({ type: 'decision', name: 'Cut two roles', due: '2027-02-01', sensitive: true })
    const open = createPlan({ type: 'deadline', name: 'File VAT', due: '2027-01-31' })
    expect(updatePlan(open.id, { note: 'quarterly' })).not.toHaveProperty('sensitive')
    const names = async (scope: { sensitive?: boolean }) => (await tools(scope as never)('system_context_plans')).plans.map((p: { name: string }) => p.name)
    expect(await names({ sensitive: false })).toEqual(['File VAT'])
    expect((await names({ sensitive: true })).sort()).toEqual(['Cut two roles', 'File VAT'])
    const hr = createDoc({ title: 'Payroll contract', type: 'contract', tag: 'payroll', text: 'Renews on 2027-06-30.' })
    termsToPlans({ ...hr, terms: { ends: '2027-06-30', autoRenews: true, noticeDays: 30 } }, '2026-12-16')
    expect(readPlans().filter((p) => p.docId === hr.id).every((p) => p.sensitive)).toBe(true)
  })

  it('propose a decision once, with its owner by name', async () => {
    createPerson({ name: 'Maria', areas: ['sales'] })
    const chief = tools()
    const input = { type: 'decision', name: 'Try: annual plans', expected: 'Churn under 3% by 2027-03-31', due: '2027-03-31', owner: 'maria', reason: 'Churn 4.1% for 6 weeks.' }
    expect(await chief('system_context_propose_plan', input)).toMatchObject({ status: 'waiting for a person on the Plans tab' })
    expect(readPlans()[0]).toMatchObject({ draft: { by: 'chief' }, ownerId: readPeople()[0]!.id })
    expect((await chief('system_context_propose_plan', input)).error).toContain('already on the plan')
    expect((await chief('system_context_propose_plan', { ...input, name: 'x', reason: '' })).error).toContain('reason')
    expect((await tools({ write: ['report'] })('system_context_propose_plan', { ...input, name: 'y' })).error).toContain('may not propose plans')
  })

  it('search and read documents by their tag, with uniform system_context_* tool names', async () => {
    const open = createDoc({ title: 'Refund policy', type: 'policy', text: 'Refunds within 30 days. Over $200 needs the owner.' })
    createDoc({ title: 'Salaries', type: 'other', tag: 'hr', text: 'Refunds of expenses go through payroll.' })
    const chief = tools({ read: ['library'] })
    expect((await chief('system_context_documents')).documents.map((d: { title: string }) => d.title)).toEqual(['Refund policy'])
    expect((await chief('system_context_documents', { query: 'refunds' })).hits.map((h: { id: string }) => h.id)).toEqual([open.id])
    expect((await chief('system_context_documents', { id: open.id })).text).toContain('$200')
    expect((await tools()('system_context_documents', { query: 'refunds' })).hits).toHaveLength(2)
    const names = createContextTools('chief', {}).map((t) => t.name)
    expect(names.every((n) => n.startsWith('system_context_'))).toBe(true)
    expect(names).not.toContain('system_coverage')
    expect(readLibrary()).toHaveLength(2)
  })
})

describe('the Context page', () => {
  it('has the four tabs, About and the team on Overview, quick ingest, recipes and approve-all, without Coverage', () => {
    for (const s of [...contextPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)) expect(() => new Function(s)).not.toThrow()
    for (const id of [
      'data-view="overview"',
      'data-view="plans"',
      'data-view="data"',
      'data-view="memory"',
      'id="cxDraftBadge"',
      'id="cxAddMenu"',
      'id="cxDropOverlay"',
      'id="cxSRecipes"',
      'id="cxHeroForm"',
      'id="cxERemove"',
      'data-approve-all',
      '&query=',
      'id="cxPerson"',
      'id="cxPlan"',
      'id="cxDoc"',
      'data-pl-approve',
    ]) expect(contextPageHtml).toContain(id)
    // Coverage removed and no raw internal tool names shown in user-facing records descriptions.
    expect(contextPageHtml).not.toContain('/context/coverage')
    expect(contextPageHtml).not.toContain('data-cov-skip')
    expect(contextPageHtml).not.toContain('system_context_records')
    expect(contextPageHtml).not.toContain('system_records')
  })

  it('add forms share one layout: choice cards, quick dates, required fields and a two-step source picker', () => {
    for (const id of ['data-choices="cxLType"', 'data-choices="cxDType"', 'data-choices="cxCType"', 'data-date-for="cxLDue"', 'id="cxSSetup"', 'id="cxSPickFile"', 'id="cxDDrop"', 'id="cxDTerms"', 'id="cxGPreview"']) {
      expect(contextPageHtml).toContain(id)
    }
    // Every dialog saves from its footer, and names what's missing before it asks the server.
    expect(contextPageHtml.match(/class="cx-dlg-foot"/g)).toHaveLength(7)
    for (const id of ['cxTText', 'cxSName', 'cxEName', 'cxLName', 'cxDName', 'cxGValue']) expect(contextPageHtml).toMatch(new RegExp(`id="${id}"[^>]*data-required`))
  })
})
