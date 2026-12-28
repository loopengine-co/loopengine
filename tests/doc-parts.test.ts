import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { docPartsFor, DRAFT_DOC_CHARS, matchWords } from '../core/context/doc-parts.js'
import { createDoc, readLibrary } from '../core/context/library.js'

let dir = ''
let prev: string | undefined
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'doc-parts-'))
  prev = process.env.LOOPENGINE_SCHEDULER_DIR
  process.env.LOOPENGINE_SCHEDULER_DIR = dir
})
afterEach(() => {
  if (prev === undefined) delete process.env.LOOPENGINE_SCHEDULER_DIR
  else process.env.LOOPENGINE_SCHEDULER_DIR = prev
  rmSync(dir, { recursive: true, force: true })
})

/** Lines about nothing the jobs below are about. */
const filler = (n: number) => Array.from({ length: n }, (_, i) => `Paragraph ${i} covers parking, lunch menus and the office garden in some detail.`).join('\n')

describe('the parts of documents that fit a job', () => {
  it('matches word forms, and text without spaces', () => {
    expect(matchWords('Refunds refunded refunding')).toEqual(matchWords('refund refund refund'))
    expect(matchWords('the job of an agent')).toEqual([])
    expect(matchWords('退款政策')).toEqual(['退款', '款政', '政策'])
  })

  it('sends short documents whole', () => {
    createDoc({ title: 'Refund policy', text: 'Over $200 needs a manager.' })
    createDoc({ title: 'Hours', text: 'Open 9 to 5.' })
    expect(docPartsFor('Answer refund requests', readLibrary()).map((d) => d.text).sort()).toEqual(['Open 9 to 5.', 'Over $200 needs a manager.'])
  })

  it('finds the fitting part deep in a long document, and leaves out documents about something else', () => {
    createDoc({ title: 'Staff handbook', text: `${filler(400)}\nRefunds over $200 need a manager to approve them.\n${filler(400)}` })
    createDoc({ title: 'Garden plan', text: filler(300) })
    const parts = docPartsFor('Answer a refund request', readLibrary())
    expect(parts.map((d) => d.title)).toEqual(['Staff handbook'])
    expect(parts[0]!.text).toContain('Refunds over $200 need a manager')
    expect(parts[0]!.text).toMatch(/^…\n[\s\S]*\n…$/)
    expect(parts[0]!.text.length).toBeLessThan(1500)
  })

  it('works for Chinese documents', () => {
    createDoc({ title: '员工手册', text: `${'办公室的花园和午餐安排。\n'.repeat(900)}超过两百元的退款需要经理批准。\n${'停车场的使用说明。\n'.repeat(900)}` })
    expect(docPartsFor('处理退款申请', readLibrary())[0]!.text).toContain('退款需要经理批准')
  })

  it('stays within the limit, and always reads something of an attached document', () => {
    for (let i = 0; i < 12; i++) createDoc({ title: `Refund notes ${i}`, text: `Refund rule ${i} for customers. `.repeat(400) })
    const attached = createDoc({ title: 'Garden plan', text: filler(300) })
    const parts = docPartsFor('Answer refund requests', readLibrary(), [attached.id])
    expect(parts.map((d) => d.title)).toContain('Garden plan')
    expect(parts.length).toBeGreaterThan(1)
    // "…" lines mark what was left out.
    expect(parts.reduce((n, d) => n + d.text.replaceAll('…', '').trim().length, 0)).toBeLessThanOrEqual(DRAFT_DOC_CHARS + 50)
  })

  it('reads nothing when no document fits', () => {
    createDoc({ title: 'Garden plan', text: filler(300) })
    expect(docPartsFor('Answer refund requests', readLibrary())).toEqual([])
    expect(docPartsFor('', readLibrary())).toEqual([])
  })
})
