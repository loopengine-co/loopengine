// People and owners: who is on the team, what each one owns (an area of
// the business, a vendor, a metric, a customer) and what they approve.
// Many management holes are ownership holes — a tool nobody owns that
// renews by itself, a metric falling with nobody answering for it — so
// the chief agent reads this to say whose a problem is.
//
// Only what agents need: a name and a role, never contact details.
// Kept in <scheduler dir>/context/people.json; shown under About.
import { randomBytes } from 'node:crypto'
import { checkAreas, type AreaId } from './areas.js'
import { DEFAULT_SPACE_ID, normalizeSpaceId } from '../spaces.js'
import { ContextError } from './notes.js'
import { readList, textOf, writeList } from './lists.js'

export interface Person {
  id: string
  name: string
  role?: string
  /** The areas of the business they own (core/context/areas.ts). */
  areas: AreaId[]
  /** Other things they own, in words: "vendor: Fly.io", "metric: Orders · count", "customer: Acme". */
  owns: string[]
  /** What they approve, in words: "refunds over $200, new vendors". */
  approves?: string
  note?: string
  space?: string
  createdAt: string
  updatedAt: string
}

export type PersonInput = Partial<Pick<Person, 'name' | 'role' | 'areas' | 'owns' | 'approves' | 'note' | 'space'>>

const FILE = 'people.json'
const MAX_PEOPLE = 200

export function readPeople(): Person[] {
  return readList<Person>(FILE)
}

function check(input: PersonInput, old?: Person): Omit<Person, 'id' | 'createdAt' | 'updatedAt'> {
  const pick = <K extends keyof PersonInput>(k: K) => (input[k] === undefined ? old?.[k] : input[k])
  const name = textOf(pick('name'), 80)
  if (!name) throw new ContextError('name is required (up to 80 characters)')
  const ownsIn = pick('owns') ?? []
  if (!Array.isArray(ownsIn) || ownsIn.length > 30) throw new ContextError('owns must be a list of up to 30 things')
  const owns = [...new Set(ownsIn.map((o) => textOf(o, 120)).filter((o): o is string => Boolean(o)))]
  const role = textOf(pick('role'), 80)
  const approves = textOf(pick('approves'), 300)
  const note = textOf(pick('note'), 500)
  const spaceId = normalizeSpaceId(pick('space'))
  return { name, ...(role ? { role } : {}), areas: checkAreas(pick('areas')), owns, ...(approves ? { approves } : {}), ...(note ? { note } : {}), ...(spaceId !== DEFAULT_SPACE_ID ? { space: spaceId } : {}) }
}

export function createPerson(input: PersonInput, now = new Date()): Person {
  const list = readPeople()
  if (list.length >= MAX_PEOPLE) throw new ContextError(`a workspace can list up to ${MAX_PEOPLE} people`)
  const person: Person = { id: `pe_${randomBytes(5).toString('hex')}`, ...check(input), createdAt: now.toISOString(), updatedAt: now.toISOString() }
  writeList(FILE, [...list, person])
  return person
}

/** Changes a person; role, approves or note sent as "" or null is removed. */
export function updatePerson(id: string, patch: PersonInput | Record<string, unknown>, now = new Date()): Person | undefined {
  const list = readPeople()
  const i = list.findIndex((p) => p.id === id)
  if (i < 0) return undefined
  const old = { ...list[i]! }
  for (const k of ['role', 'approves', 'note'] as const) if ((patch as Record<string, unknown>)[k] === null || (patch as Record<string, unknown>)[k] === '') delete old[k]
  const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== null && v !== '')) as PersonInput
  list[i] = { id, ...check(clean, old), createdAt: old.createdAt, updatedAt: now.toISOString() }
  writeList(FILE, list)
  return list[i]
}

export function deletePerson(id: string): boolean {
  const list = readPeople()
  const kept = list.filter((p) => p.id !== id)
  if (kept.length === list.length) return false
  writeList(FILE, kept)
  return true
}

/** The people who own an area. */
export function ownersOf(area: AreaId, people: Person[] = readPeople()): Person[] {
  return people.filter((p) => p.areas.includes(area))
}
