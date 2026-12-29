// What a scoped API key may do (a hosted workspace's key, made in the
// dashboard, its scopes and agents in the router's signed identity, with
// role "api-scoped" so a workspace from before scopes treats it as a
// viewer rather than full access). A key with role "api" has full access.
// A scoped one reaches only these routes, for the agents it lists (all
// agents when it lists none):
//   run       send messages, run workflows, and read those runs and
//             conversations (an app talking to agents for its customers)
//   decide    approve, deny or answer what those agents ask (an app showing
//             its own approval screens)
//   remember  save an answered question as a permanent decision for similar
//             future cases (used alongside decide)
// Everything else (the console, settings, rules, secrets, installing) is
// refused.

export type ApiKeyScope = 'run' | 'decide' | 'remember'
export const API_KEY_SCOPES: readonly ApiKeyScope[] = ['run', 'decide', 'remember']

/** A key's scopes from its identity; undefined (full access) when it has none. */
export function apiKeyScopes(raw: unknown): ApiKeyScope[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const scopes = raw.filter((s): s is ApiKeyScope => API_KEY_SCOPES.includes(s as ApiKeyScope))
  return scopes.length ? [...new Set(scopes)] : undefined
}

export type DecisionRef = { kind: 'durable-approval' | 'durable-question' | 'live-approval' | 'live-question'; id: string }

/** Where a request goes, for a scoped key: 'open' (no agent involved), an
 * agent's route, a decision to look up, or undefined when its scopes
 * don't reach it. Paths are the workspace's own (/agents/:name/workflows…,
 * after legacy /tasks addresses are rewritten). */
export function scopedRoute(method: string | undefined, path: string, scopes: readonly ApiKeyScope[]): 'open' | { agent: string } | { decision: DecisionRef } | undefined {
  const m = (method ?? 'GET').toUpperCase()
  if (m === 'GET' && (path === '/healthz' || path === '/openapi.json')) return 'open'
  const agent = (re: RegExp) => {
    const hit = path.match(re)
    return hit ? { agent: decodeURIComponent(hit[1]!) } : undefined
  }
  if (scopes.includes('run')) {
    const hit =
      (m === 'POST' && (agent(/^\/agents\/([^/]+)\/messages(?:\/stream)?$/) ?? agent(/^\/agents\/([^/]+)\/run$/) ?? agent(/^\/agents\/([^/]+)\/workflows\/[a-z0-9-]+\/run$/) ?? agent(/^\/agents\/([^/]+)\/runs\/[A-Za-z0-9_-]+\/feedback$/))) ||
      (m === 'GET' && (agent(/^\/agents\/([^/]+)\/runs$/) ?? agent(/^\/agents\/([^/]+)\/workflows$/) ?? agent(/^\/agents\/([^/]+)\/runs\/[A-Za-z0-9_-]+$/) ?? agent(/^\/agents\/([^/]+)\/sessions\/[^/]+(?:\/approvals|\/questions)?$/)))
    if (hit) return hit
  }
  if (scopes.includes('decide') && m === 'POST') {
    const id = (re: RegExp) => {
      const hit = path.match(re)
      return hit ? decodeURIComponent(hit[1]!) : undefined
    }
    const durableApproval = id(/^\/pending-approvals\/([^/]+)\/resolve$/)
    if (durableApproval) return { decision: { kind: 'durable-approval', id: durableApproval } }
    const durableQuestion = id(/^\/pending-questions\/([^/]+)\/answer$/)
    if (durableQuestion) return { decision: { kind: 'durable-question', id: durableQuestion } }
    const liveApproval = id(/^\/approvals\/([^/]+)\/(?:approve|deny)$/)
    if (liveApproval) return { decision: { kind: 'live-approval', id: liveApproval } }
    const liveQuestion = id(/^\/questions\/([^/]+)\/answer$/)
    if (liveQuestion) return { decision: { kind: 'live-question', id: liveQuestion } }
  }
  return undefined
}

/** What a key with these scopes may do, for a refusal. */
export function describeScopes(scopes: readonly ApiKeyScope[], agents?: readonly string[]): string {
  const parts = [
    scopes.includes('run') ? 'send messages and run workflows' : '',
    scopes.includes('decide') ? 'answer approvals and questions' : '',
    scopes.includes('remember') ? 'remember decisions' : '',
  ].filter(Boolean)
  if (!parts.length) return 'This API key has no access: it was made with scopes this workspace does not know. Update the workspace, or make a new key.'
  const can = parts.length <= 2 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
  return `This API key may only ${can}${agents?.length ? ` for ${agents.join(', ')}` : ''}.`
}
