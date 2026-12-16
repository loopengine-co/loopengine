// The areas of a business that its context should cover, whatever the
// business: a café, a law firm and a software company all sell, handle
// money, look after customers, deliver, have a team and get found.
// People own areas (core/context/people.ts); sources, plans and documents belong
// to one (core/context/sources.ts, core/context/plans.ts, core/context/library.ts); and
// the coverage view (core/context/coverage.ts) shows what each area has and lacks.
import { ContextError } from './notes.js'

export const AREAS = [
  { id: 'sales', label: 'Sales and customers', hint: 'orders, deals, customers, subscriptions' },
  { id: 'money', label: 'Money in and out', hint: 'payments, invoices, spend, bank' },
  { id: 'support', label: 'Support', hint: 'tickets, complaints, response times' },
  { id: 'operations', label: 'Operations and delivery', hint: 'delivery, stock, projects, uptime' },
  { id: 'team', label: 'Team', hint: 'people, hiring, seats, hours' },
  { id: 'marketing', label: 'Marketing and website', hint: 'visits, campaigns, where people come from' },
] as const

export type AreaId = (typeof AREAS)[number]['id']

const IDS = AREAS.map((a) => a.id) as string[]

/** An area id, or undefined for none; a ContextError for anything else. */
export function checkArea(value: unknown): AreaId | undefined {
  if (value === undefined || value === null || value === '') return undefined
  const v = String(value).trim().toLowerCase()
  if (!IDS.includes(v)) throw new ContextError(`area must be one of ${IDS.join(', ')}`)
  return v as AreaId
}

export function checkAreas(value: unknown): AreaId[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new ContextError('areas must be a list')
  return [...new Set(value.map(checkArea).filter((a): a is AreaId => Boolean(a)))]
}

// Words that suggest an area, for what was set up before areas existed.
// A guess, shown as one: a person or Context Builder sets the real area.
const WORDS: [AreaId, RegExp][] = [
  ['money', /payment|charge|invoice|expense|spend|bank|bill|cost|accounting|payroll|refund|budget|ledger|transaction/],
  ['support', /ticket|support|helpdesk|complaint|inbox|conversation|csat|nps/],
  ['sales', /sale|deal|order|revenue|crm|customer|lead|pipeline|sign-?up|subscription|mrr|arr|checkout|shop|booking/],
  ['team', /team|staff|employee|hiring|candidate|seat|leave|timesheet|\bhr\b/],
  ['operations', /deliver|shipping|inventory|stock|uptime|incident|deploy|server|fulfil|project|task|issue|warehouse/],
  ['marketing', /visit|traffic|campaign|referr|seo|\bads?\b|newsletter|social|download|website|pageview|page|star|clone|view/],
]

export function guessArea(text: string): AreaId | undefined {
  const t = text.toLowerCase()
  return WORDS.find(([, re]) => re.test(t))?.[0]
}
