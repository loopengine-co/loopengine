// Tells loopengine.co the workspace's agents' names, so its dashboard can
// offer them when an owner or admin chooses which agents an approver or
// viewer sees. Only the names: nothing about what the agents do. Sent when
// the server starts and whenever an agent is added or removed; a send that
// fails is tried again a few minutes later.
//
// Signed with X-LoopEngine-Workspace + X-LoopEngine-Signature
// (`t=<unix seconds>,v1=<HMAC-SHA256 of "<t>.<body>">`) using
// LOOPENGINE_TRUSTED_PROXY_SECRET. Off outside LoopEngine Cloud.
import { createHmac } from 'node:crypto'

export const AGENT_NAMES_PATH = '/api/workspace/agents'
const RETRY_MS = 5 * 60 * 1000

function cloudSyncConfig(env: NodeJS.ProcessEnv): { url: string; slug: string; secret: string } | { off: string } {
  const secret = env.LOOPENGINE_TRUSTED_PROXY_SECRET
  if (!secret) return { off: 'not a LoopEngine Cloud workspace' }
  let slug: string | undefined
  try {
    slug = env.LOOPENGINE_PUBLIC_URL ? new URL(env.LOOPENGINE_PUBLIC_URL).hostname.split('.')[0] : undefined
  } catch {}
  if (!slug) return { off: 'LOOPENGINE_PUBLIC_URL is needed to name the workspace' }
  const url = `${(env.LOOPENGINE_CONTROL_PLANE_URL || 'https://loopengine.co').replace(/\/+$/, '')}${AGENT_NAMES_PATH}`
  return { url, slug, secret }
}

function signCloudBody(body: string, timestamp: number, secret: string): string {
  return `t=${timestamp},v1=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`
}

export interface AgentNamesReporter {
  /** Sends the names if they changed since the last send that worked. */
  report(): Promise<void>
}

export function createAgentNamesReporter(
  list: () => string[],
  deps: { env?: NodeJS.ProcessEnv; fetch?: typeof fetch; log?: (message: string) => void; retryMs?: number } = {},
): AgentNamesReporter {
  const config = cloudSyncConfig(deps.env ?? process.env)
  const doFetch = deps.fetch ?? fetch
  let sent: string | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  async function report(): Promise<void> {
    if ('off' in config) return
    const body = JSON.stringify({ agents: [...new Set(list())].sort() })
    if (body === sent) return
    if (retry) clearTimeout(retry)
    retry = undefined
    try {
      const res = await doFetch(config.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-loopengine-workspace': config.slug, 'x-loopengine-signature': signCloudBody(body, Math.floor(Date.now() / 1000), config.secret) },
        body,
        signal: AbortSignal.timeout(10_000),
      })
      // An older loopengine.co doesn't take them yet; nothing to retry.
      if (res.status === 404) {
        sent = body
        return
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      sent = body
    } catch (err) {
      deps.log?.(`[loopengine] couldn't send the agent list to loopengine.co (trying again shortly): ${err instanceof Error ? err.message : String(err)}`)
      retry = setTimeout(() => void report(), deps.retryMs ?? RETRY_MS)
      retry.unref?.()
    }
  }
  return { report }
}
