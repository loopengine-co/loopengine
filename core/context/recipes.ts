// Curated Context recipes: one-click starting points for common daily-ops
// sources. Each recipe prefers an app already connected via MCP (reusing its
// OAuth sign-in or saved key on Apps & Abilities) and optionally includes a
// direct JSON GET fallback for public APIs or direct API keys.
import { APP_CATALOG } from '../mcp/mcp-apps.js'
import type { AreaId } from './areas.js'
import { listConnectedContextApps, type ConnectedContextApp } from './mcp-bridge.js'
import type { Pagination } from './records.js'
import type { SourceAuth, SourceEvery, SourceMode } from './sources.js'

export interface RecipeApiFallback {
  url: string
  auth: SourceAuth
  rowsPath?: string
  pagination?: Pagination
  every?: SourceEvery
  hint: string
}

export interface ContextRecipe {
  id: string
  title: string
  category: 'Payments' | 'Finance' | 'Projects' | 'Support' | 'Docs' | 'Engineering' | 'Analytics' | 'Marketing' | 'Files'
  description: string
  area: AreaId
  /** Official MCP catalog app id (core/mcp-apps.ts), when backed by an MCP app. */
  appId?: string
  /** Preferred read-only MCP tool names to auto-select if offered by the server. */
  mcpTools?: string[]
  /** Fallback lowercase substrings to match a read-only tool if names vary. */
  toolMatch?: string[]
  /** True for the CSV file upload recipe. */
  fileUpload?: boolean
  mode: SourceMode
  lookFor?: string
  rowsPath?: string
  args?: Record<string, unknown>
  /** Direct HTTP GET fallback (public APIs or optional API key). */
  api?: RecipeApiFallback
  hint: string
}

export interface RecipeView extends ContextRecipe {
  connected: boolean
  ability?: string
  keySet?: boolean
}

export const CONTEXT_RECIPES: ContextRecipe[] = [
  {
    id: 'stripe_charges',
    title: 'Stripe charges',
    category: 'Payments',
    description: 'Live payments and charges for spend analysis and Cost Watch.',
    area: 'money',
    appId: 'com.stripe/mcp',
    mcpTools: ['list_charges', 'list_payment_intents', 'list_invoices'],
    toolMatch: ['charge', 'payment', 'invoice'],
    mode: 'records',
    rowsPath: 'data',
    hint: 'Reads live Stripe payments through your connected Stripe app — no extra API key needed.',
    api: {
      url: 'https://api.stripe.com/v1/charges?limit=100&created[gte]={from_unix}&created[lte]={to_unix}',
      auth: { type: 'bearer' },
      rowsPath: 'data',
      pagination: { type: 'cursor', param: 'starting_after', from: 'id', more: 'has_more' },
      hint: 'Direct Stripe REST API: paste a read-only restricted Stripe key (rk_live_…) under Key, then press Test.',
    },
  },
  {
    id: 'mercury_transactions',
    title: 'Mercury transactions',
    category: 'Finance',
    description: 'Bank transactions for spend tracking, duplicates and vendor price rises.',
    area: 'money',
    appId: 'com.mercury/mcp',
    mcpTools: ['list_transactions', 'get_transactions', 'list_accounts'],
    toolMatch: ['transaction', 'account'],
    mode: 'records',
    hint: 'Reads Mercury bank transactions through your connected Mercury MCP app.',
  },
  {
    id: 'ramp_spend',
    title: 'Ramp spend & bills',
    category: 'Finance',
    description: 'Corporate card spend and vendor bills for live spend analysis and Cost Watch.',
    area: 'money',
    appId: 'com.ramp/mcp',
    mcpTools: ['list_transactions', 'get_transactions', 'list_bills'],
    toolMatch: ['transaction', 'bill', 'spend'],
    mode: 'records',
    hint: 'Reads Ramp spend and bills through your connected Ramp MCP app.',
  },
  {
    id: 'linear_issues',
    title: 'Linear issues',
    category: 'Projects',
    description: 'Daily digest of blocked, overdue and high-priority engineering work.',
    area: 'operations',
    appId: 'app.linear/linear',
    mcpTools: ['list_issues', 'search_issues'],
    toolMatch: ['issue', 'project'],
    mode: 'digest',
    lookFor: 'Which issues are overdue, blocked, or slipping against priorities? Any urgent bugs or newly escalated work?',
    hint: 'Summarises open Linear work into a daily Note using your connected Linear sign-in.',
  },
  {
    id: 'github_repo',
    title: 'GitHub repo',
    category: 'Engineering',
    description: 'Stars, open issues and repository activity tracked day by day.',
    area: 'operations',
    appId: 'io.github.github/github-mcp-server',
    mcpTools: ['get_repository', 'list_issues', 'list_pull_requests'],
    toolMatch: ['repo', 'issue', 'pull'],
    mode: 'fields',
    hint: 'Reads your connected GitHub app (or use the direct public REST API below for any public repo).',
    api: {
      url: 'https://api.github.com/repos/OWNER/REPO',
      auth: { type: 'none' },
      every: '1d',
      hint: 'Replace OWNER/REPO with your repository. Public repos need no key; for private repos switch Key to Bearer token.',
    },
  },
  {
    id: 'intercom_support',
    title: 'Intercom support',
    category: 'Support',
    description: 'Daily digest of top customer issues, friction and churn signals.',
    area: 'support',
    appId: 'com.intercom/mcp',
    mcpTools: ['list_conversations', 'search_conversations'],
    toolMatch: ['conversation', 'ticket'],
    mode: 'digest',
    lookFor: 'What are customers asking about most, which accounts look frustrated or at churn risk, and are any bugs spiking?',
    hint: 'Reads Intercom conversations through your connected Intercom MCP app.',
  },
  {
    id: 'notion_docs',
    title: 'Notion updates',
    category: 'Docs',
    description: 'Daily digest of updated plans, specs and team docs.',
    area: 'operations',
    appId: 'com.notion/mcp',
    mcpTools: ['search', 'API-post-search', 'notion-search'],
    toolMatch: ['search', 'page', 'database'],
    mode: 'digest',
    lookFor: 'Which plans, policies or project pages changed recently, and what decisions or deadlines stand out?',
    hint: 'Reads Notion through your connected Notion MCP app.',
  },
  {
    id: 'posthog_analytics',
    title: 'PostHog analytics',
    category: 'Analytics',
    description: 'Daily product analytics digest across sign-ups, retention and traffic.',
    area: 'marketing',
    appId: 'io.github.PostHog/mcp',
    mcpTools: ['insights-get-all', 'list_insights'],
    toolMatch: ['insight', 'metric', 'trend'],
    mode: 'digest',
    lookFor: 'What moved most in sign-ups, activation, retention or traffic compared to recent days?',
    hint: 'Reads PostHog insights through your connected PostHog MCP app.',
  },
  {
    id: 'npm_downloads',
    title: 'npm downloads',
    category: 'Marketing',
    description: 'Daily npm package downloads — public API, no key required.',
    area: 'marketing',
    mode: 'fields',
    hint: 'Replace PACKAGE with your npm package name. Needs no key — press Test to pick the downloads field.',
    api: {
      url: 'https://api.npmjs.org/downloads/point/last-day/PACKAGE',
      auth: { type: 'none' },
      every: '1d',
      hint: 'Replace PACKAGE with your npm package name. Needs no key — press Test to pick the downloads field.',
    },
  },
  {
    id: 'csv_upload',
    title: 'Upload CSV',
    category: 'Files',
    description: 'Bank export, invoices, SaaS seats or tickets as live queryable Records.',
    area: 'money',
    fileUpload: true,
    mode: 'records',
    hint: 'Choose a CSV export below (up to 5 MB) — or drop any .csv onto the Context page anytime.',
  },
]

/** Recipes enriched with which workspace MCP apps are already connected. */
export function describeRecipes(): { connectedApps: ConnectedContextApp[]; recipes: RecipeView[] } {
  const connected = listConnectedContextApps()
  const recipes: RecipeView[] = CONTEXT_RECIPES.map((r) => {
    if (!r.appId) return { ...r, connected: false }
    const cat = APP_CATALOG.find((a) => a.id === r.appId)
    const match = connected.find((c) => c.id === r.appId || (cat && c.url === cat.url))
    return {
      ...r,
      connected: Boolean(match),
      ...(match ? { ability: match.ability, keySet: match.keySet } : {}),
    }
  })
  return { connectedApps: connected, recipes }
}
