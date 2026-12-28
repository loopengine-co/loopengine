// The parts of a space's documents that fit a job, for drafting its steps
// (job-draft.ts). Few or short documents go in whole; otherwise their text is
// cut into parts, ranked by the job's own words, rare ones counting most, and
// the best are taken up to a limit. No model is called for this.
import { readDocText, type LibraryDoc } from './library.js'

export interface DocParts {
  id: string
  title: string
  /** The parts in the order they stand in the document, "…" where text is left out. */
  text: string
}

/** Characters of documents sent with one draft. */
export const DRAFT_DOC_CHARS = 6000
const PART_CHARS = 900
const PARTS_PER_DOC = 4
/** Read at most this much text for one draft, attached and newest documents first. */
const SCAN_CHARS = 3_000_000

const COMMON = new Set(
  ('a an and any are as at be but by can do does for from get had has have how if in into is it its me my no not of on or our out over per please she he so '
    + 'than that the their them then there these they this to up us use using was we were what when where which who will with would you your '
    + 'job task agent daily weekly monthly every day week month new').split(' '),
)
const CJK = String.raw`\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}`
const WORD = new RegExp(`[${CJK}]+|(?:(?![${CJK}])[\\p{L}\\p{N}])+`, 'gu')
const IS_CJK = new RegExp(`^[${CJK}]`, 'u')

/** A word without its common English ending, so "refunds" and "refunded" match "refund". */
function stem(word: string): string {
  let w = word
  if (w.length > 4 && w.endsWith('ies')) w = `${w.slice(0, -3)}y`
  else if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3)
  else if (w.length > 4 && (w.endsWith('ed') || /(ss|sh|ch|x)es$/.test(w))) w = w.slice(0, -2)
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1)
  if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1)
  return w.length > 3 && w.at(-1) === w.at(-2) ? w.slice(0, -1) : w
}

/** The words of a text to match on. Chinese, Japanese and Korean have no
 * spaces to split at, so each pair of characters counts as one. */
export function matchWords(text: string): string[] {
  return (text.toLowerCase().match(WORD) ?? []).flatMap((w) => {
    if (IS_CJK.test(w)) {
      const chars = [...w]
      return chars.length < 2 ? chars : chars.slice(1).map((c, i) => chars[i]! + c)
    }
    return (w.length > 1 && !COMMON.has(w)) ? [stem(w)] : []
  })
}

function splitParts(text: string): string[] {
  const parts: string[] = []
  let part = ''
  for (const line of text.split('\n')) {
    for (let i = 0; i === 0 || i < line.length; i += PART_CHARS) {
      const piece = line.slice(i, i + PART_CHARS)
      if (part && part.length + piece.length + 1 > PART_CHARS) {
        parts.push(part.trim())
        part = ''
      }
      part += `${part ? '\n' : ''}${piece}`
    }
  }
  if (part.trim()) parts.push(part.trim())
  return parts.filter(Boolean)
}

/** The parts of `docs` that fit `about` (a job in its own words). An attached
 * document always gives at least one part; others only when they match. */
export function docPartsFor(about: string, docs: LibraryDoc[], attached: string[] = [], budget = DRAFT_DOC_CHARS): DocParts[] {
  const isAttached = (d: LibraryDoc) => attached.includes(d.id)
  const ordered = [...docs].sort((a, b) => Number(isAttached(b)) - Number(isAttached(a)) || b.updatedAt.localeCompare(a.updatedAt))
  const texts: Array<{ doc: LibraryDoc; text: string }> = []
  let scanned = 0
  for (const doc of ordered) {
    if (scanned >= SCAN_CHARS) break
    const text = readDocText(doc.id).trim()
    if (text) texts.push({ doc, text })
    scanned += text.length
  }
  if (texts.reduce((n, t) => n + t.text.length, 0) <= budget) return texts.map(({ doc, text }) => ({ id: doc.id, title: doc.title, text }))

  const wanted = new Set(matchWords(about))
  const all = texts.flatMap(({ doc, text }, d) => {
    const title = new Set(matchWords(doc.title))
    return splitParts(text).map((part, at) => {
      const counts = new Map<string, number>()
      for (const w of matchWords(part)) if (wanted.has(w)) counts.set(w, (counts.get(w) ?? 0) + 1)
      return { d, at, part, title, counts, attached: isAttached(doc) }
    })
  })
  const holding = new Map<string, number>()
  for (const p of all) for (const w of new Set([...p.counts.keys(), ...[...p.title].filter((t) => wanted.has(t))])) holding.set(w, (holding.get(w) ?? 0) + 1)
  const rarity = (w: string) => Math.log(1 + all.length / (holding.get(w) ?? 1))
  const ranked = all
    .map((p) => {
      let score = 0
      for (const [w, n] of p.counts) score += rarity(w) * (1 + n / (n + 2))
      for (const w of p.title) if (wanted.has(w)) score += rarity(w) * 0.5
      return { ...p, score }
    })
    .sort((a, b) => b.score - a.score || a.d - b.d || a.at - b.at)

  const taken: typeof ranked = []
  let left = budget
  const take = (p: (typeof ranked)[number]) => {
    if (taken.includes(p) || p.part.length > left || taken.filter((t) => t.d === p.d).length >= PARTS_PER_DOC) return
    taken.push(p)
    left -= p.part.length
  }
  const seen = new Set<number>()
  for (const p of ranked) {
    if (!p.attached || seen.has(p.d)) continue
    seen.add(p.d)
    take(p)
  }
  // Well below the best match is a shared word, not the job's subject.
  const enough = (ranked[0]?.score ?? 0) * 0.35
  for (const p of ranked) if (p.score > 0 && p.score >= enough) take(p)

  return texts.flatMap(({ doc }, d) => {
    const mine = taken.filter((p) => p.d === d).sort((a, b) => a.at - b.at)
    if (!mine.length) return []
    const count = all.filter((p) => p.d === d).length
    const text = mine.map((p, i) => ((i ? mine[i - 1]!.at + 1 : 0) < p.at ? `…\n${p.part}` : p.part)).join('\n')
    return [{ id: doc.id, title: doc.title, text: mine.at(-1)!.at < count - 1 ? `${text}\n…` : text }]
  })
}
