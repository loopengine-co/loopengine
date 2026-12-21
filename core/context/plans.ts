// Plans: what the business has committed to, and by when. Targets
// (core/context/targets.ts) are the numeric part; this is the rest:
//   project     work with an end: "Open the second shop", due 2027-03-01
//   deadline    a date that costs money if missed: a renewal, a notice
//               period, a filing
//   commitment  a promise to someone outside: "Acme's export by Friday"
//   decision    what was decided, the result it should bring (expected),
//               and when to check (due); its outcome is filled in later,
//               so the chief agent can see what worked
// Each may have an owner (core/context/people.ts), an area, and be marked
// sensitive (only Full-access agents read it). What's late is
// computed (planState), never typed. A draft is one proposed (by the
// Library's "Find dates", or an agent) and waits for a person.
//
// Kept in <scheduler dir>/context/plans.json; shown on the Plans tab.
import { randomBytes } from 'node:crypto'
import { checkArea, type AreaId } from './areas.js'
import { DEFAULT_SPACE_ID, normalizeSpaceId } from '../spaces.js'
import { ContextError } from './notes.js'
import { dayOf, readList, textOf, workspaceToday, writeList } from './lists.js'
import { readPeople } from './people.js'

export const PLAN_TYPES = ['project', 'deadline', 'commitment', 'decision'] as const
export type PlanType = (typeof PLAN_TYPES)[number]
export type PlanStatus = 'open' | 'done' | 'dropped'
export type OutcomeResult = 'worked' | 'partly' | 'did_not' | 'unclear'

export interface PlanItem {
  id: string
  type: PlanType
  name: string
  area?: AreaId
  ownerId?: string
  /** When it's due; for a decision, when to check its result. */
  due?: string
  status: PlanStatus
  /** Money at stake (a renewal's price, a budget), with its unit. */
  amount?: number
  unit?: string
  /** A decision: the result it should bring. */
  expected?: string
  /** A decision: what actually happened. */
  outcome?: { result: OutcomeResult; note?: string; at: string }
  /** Where it came from: a Library document. */
  docId?: string
  note?: string
  /** Hidden from Standard agents; only Full-access agents read it. */
  sensitive?: boolean
  space?: string
  draft?: { by: string; reason: string }
  createdAt: string
  updatedAt: string
}

/** What a plan item needs now. */
export type PlanState = 'overdue' | 'due_soon' | 'to_review' | 'open' | 'done' | 'dropped'

export interface PlanView extends PlanItem {
  state: PlanState
  owner?: string
  /** Days until due (negative: past it). */
  daysLeft?: number
}

export type PlanInput = Partial<Pick<PlanItem, 'type' | 'name' | 'area' | 'ownerId' | 'due' | 'status' | 'amount' | 'unit' | 'expected' | 'docId' | 'note' | 'sensitive' | 'space'>> & { outcome?: { result?: unknown; note?: unknown } | null }

const FILE = 'plans.json'
const MAX_ITEMS = 500
/** Due within this many days: "due soon". */
export const DUE_SOON_DAYS = 14
const RESULTS: OutcomeResult[] = ['worked', 'partly', 'did_not', 'unclear']

export function readPlans(): PlanItem[] {
  return readList<PlanItem>(FILE)
}

function check(input: PlanInput, old?: PlanItem, now = new Date()): Omit<PlanItem, 'id' | 'createdAt' | 'updatedAt' | 'draft'> {
  const pick = <K extends keyof PlanInput>(k: K) => (input[k] === undefined ? old?.[k as keyof PlanItem] : input[k]) as PlanInput[K]
  const type = (pick('type') ?? 'project') as PlanType
  if (!PLAN_TYPES.includes(type)) throw new ContextError(`type must be one of ${PLAN_TYPES.join(', ')}`)
  const name = textOf(pick('name'), 120)
  if (!name) throw new ContextError('name is required (up to 120 characters)')
  const status = (pick('status') ?? 'open') as PlanStatus
  if (!['open', 'done', 'dropped'].includes(status)) throw new ContextError('status must be open, done or dropped')
  const ownerId = textOf(pick('ownerId'), 40)
  if (ownerId && !readPeople().some((p) => p.id === ownerId)) throw new ContextError('ownerId must be someone under About → People')
  const amountIn = pick('amount')
  const amount = amountIn === undefined || amountIn === null || (amountIn as unknown) === '' ? undefined : Number(amountIn)
  if (amount !== undefined && !Number.isFinite(amount)) throw new ContextError('amount must be a number')
  const area = checkArea(pick('area'))
  const due = dayOf(pick('due'), 'due')
  const unit = textOf(pick('unit'), 20)
  const expected = type === 'decision' ? textOf(pick('expected'), 500) : undefined
  const docId = textOf(pick('docId'), 40)
  const note = textOf(pick('note'), 1000)
  let outcome = old?.outcome
  if (input.outcome === null) outcome = undefined
  else if (input.outcome) {
    const result = String(input.outcome.result ?? '') as OutcomeResult
    if (!RESULTS.includes(result)) throw new ContextError(`outcome.result must be one of ${RESULTS.join(', ')}`)
    const onote = textOf(input.outcome.note, 500)
    outcome = { result, ...(onote ? { note: onote } : {}), at: now.toISOString() }
  }
  if (outcome && type !== 'decision') throw new ContextError('only a decision has an outcome')
  return {
    type,
    name,
    ...(area ? { area } : {}),
    ...(ownerId ? { ownerId } : {}),
    ...(due ? { due } : {}),
    // A decision whose outcome is in is done.
    status: outcome && status === 'open' ? 'done' : status,
    ...(amount !== undefined ? { amount } : {}),
    ...(unit ? { unit } : {}),
    ...(expected ? { expected } : {}),
    ...(outcome ? { outcome } : {}),
    ...(docId ? { docId } : {}),
    ...(normalizeSpaceId(pick('space')) !== DEFAULT_SPACE_ID ? { space: normalizeSpaceId(pick('space')) } : {}),
    ...(note ? { note } : {}),
    ...(pick('sensitive') === true ? { sensitive: true } : {}),
  }
}

/** Adds a plan item; with `draft`, a proposal that waits for a person. */
export function createPlan(input: PlanInput, now = new Date(), draft?: { by: string; reason: string }): PlanItem {
  const list = readPlans()
  if (list.length >= MAX_ITEMS) throw new ContextError(`a workspace can have up to ${MAX_ITEMS} plan items`)
  const item: PlanItem = { id: `pl_${randomBytes(5).toString('hex')}`, ...check(input, undefined, now), ...(draft ? { draft: { by: draft.by.slice(0, 60), reason: draft.reason.trim().slice(0, 600) } } : {}), createdAt: now.toISOString(), updatedAt: now.toISOString() }
  writeList(FILE, [...list, item])
  return item
}

const CLEARABLE = ['area', 'ownerId', 'due', 'amount', 'unit', 'expected', 'docId', 'note'] as const

/** Changes a plan item; a field sent as null (or "") is removed. */
export function updatePlan(id: string, patch: PlanInput | Record<string, unknown>, now = new Date()): PlanItem | undefined {
  const list = readPlans()
  const i = list.findIndex((p) => p.id === id)
  if (i < 0) return undefined
  const old = { ...list[i]! }
  const raw = patch as Record<string, unknown>
  for (const k of CLEARABLE) if (raw[k] === null || raw[k] === '') delete old[k]
  const clean = Object.fromEntries(Object.entries(raw).filter(([k, v]) => k === 'outcome' || (v !== null && v !== ''))) as PlanInput
  list[i] = { id, ...check(clean, old, now), ...(old.draft ? { draft: old.draft } : {}), createdAt: old.createdAt, updatedAt: now.toISOString() }
  writeList(FILE, list)
  return list[i]
}

export function approvePlan(id: string, now = new Date()): PlanItem | undefined {
  const list = readPlans()
  const i = list.findIndex((p) => p.id === id)
  if (i < 0 || !list[i]!.draft) return undefined
  const { draft: _d, ...rest } = list[i]!
  list[i] = { ...rest, updatedAt: now.toISOString() }
  writeList(FILE, list)
  return list[i]
}

export function deletePlan(id: string): boolean {
  const list = readPlans()
  const kept = list.filter((p) => p.id !== id)
  if (kept.length === list.length) return false
  writeList(FILE, kept)
  return true
}

const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`)

/** What an item needs on `today`. */
export function planState(item: PlanItem, today: string): { state: PlanState; daysLeft?: number } {
  const daysLeft = item.due ? Math.round((dayMs(item.due) - dayMs(today)) / 86_400_000) : undefined
  if (item.status !== 'open') return { state: item.status, ...(daysLeft !== undefined ? { daysLeft } : {}) }
  if (daysLeft === undefined) return { state: 'open' }
  // A decision past its check date waits for its outcome, not a deadline.
  if (daysLeft < 0) return { state: item.type === 'decision' ? 'to_review' : 'overdue', daysLeft }
  if (daysLeft <= DUE_SOON_DAYS && item.type !== 'decision') return { state: 'due_soon', daysLeft }
  return { state: 'open', daysLeft }
}

const ORDER: Record<PlanState, number> = { overdue: 0, to_review: 1, due_soon: 2, open: 3, done: 4, dropped: 5 }

/** Every item with its state and owner's name, what needs doing first.
 * Drafts only with `withDrafts` (the Plans tab). */
export function planViews(today = workspaceToday(), withDrafts = false): PlanView[] {
  const people = new Map(readPeople().map((p) => [p.id, p.name]))
  return readPlans()
    .filter((p) => withDrafts || !p.draft)
    .map((p) => ({ ...p, ...planState(p, today), ...(p.ownerId && people.has(p.ownerId) ? { owner: people.get(p.ownerId)! } : {}) }))
    .sort((a, b) => ORDER[a.state] - ORDER[b.state] || (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.name.localeCompare(b.name))
}
