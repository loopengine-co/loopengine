import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { createDoc, deleteDoc, readDoc, readLibrary, searchLibrary, updateDoc } from '#core/context/library.js'
import { readList, writeList } from '#core/context/lists.js'
import { createContextTools } from '#core/system-tools/context.js'

const dir = () => join(process.env.LOOPENGINE_SCHEDULER_DIR!, 'context')
beforeEach(() => rmSync(dir(), { recursive: true, force: true }))

const tools = (scope: { read?: string[]; write?: string[]; sensitive?: boolean } = {}) => {
  const all = Object.fromEntries(createContextTools('chief', scope).map((t) => [t.name, t]))
  return async (name: string, input: Record<string, unknown> = {}) => JSON.parse(String(await all[name]!.execute(input as never, {} as never)))
}

describe('Space documents (library)', () => {
  const lease = 'OFFICE LEASE\nTerm: 12 months from 1 March 2026.\nThis lease renews automatically for a further 12 months unless either party gives 60 days notice in writing.\nRent: $2,400 per month.\n' + 'Other terms. '.repeat(1000)

  it('keeps a document’s text, finds passages and reads it in parts', () => {
    const doc = createDoc({ title: 'Office lease', type: 'contract', text: lease })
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

  it('reads documents saved under the old "library" tag as "documents"', async () => {
    const doc = createDoc({ title: 'Refund policy', type: 'policy', text: 'Refunds within 30 days.' })
    writeList('library.json', readList<Record<string, unknown>>('library.json').map((d) => ({ ...d, tag: 'library' })))
    expect(readLibrary()[0]).toMatchObject({ id: doc.id, tag: 'documents' })
    expect((await tools({ read: ['documents'] })('system_context_documents')).documents).toHaveLength(1)
  })

  it('searches and reads documents by tag and sensitivity via system_context_documents', async () => {
    const open = createDoc({ title: 'Refund policy', type: 'policy', text: 'Refunds within 30 days. Over $200 needs the owner.' })
    createDoc({ title: 'Salaries', type: 'other', tag: 'hr', text: 'Refunds of expenses go through payroll.' })
    const chief = tools({ read: ['library'] })
    expect((await chief('system_context_documents')).documents.map((d: { title: string }) => d.title)).toEqual(['Refund policy'])
    expect((await chief('system_context_documents', { query: 'refunds' })).hits.map((h: { id: string }) => h.id)).toEqual([open.id])
    expect((await chief('system_context_documents', { id: open.id })).text).toContain('$200')
    expect((await tools({ sensitive: false })('system_context_documents', { query: 'refunds' })).hits).toHaveLength(1)
    expect((await tools({ sensitive: true })('system_context_documents', { query: 'refunds' })).hits).toHaveLength(2)
    expect(createContextTools('chief', {}).map((t) => t.name)).toEqual(['system_context_documents'])
    expect(readLibrary()).toHaveLength(2)
  })
})
