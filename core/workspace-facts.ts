// What every run is told about where and when it is: today's date in the
// workspace's time zone (and the UTC date, which day-based data uses),
// and the workspace's name. Appended to each run's system prompt
// (run-agent.ts). Dates, not the time: the system prompt is part of the
// cached prefix, and a value that changed every minute would undo the
// cache on every call; a date changes once a day.
import { formatWallTime, workspaceTimeZone } from './utils/time-zone.js'

/** LOOPENGINE_WORKSPACE_NAME, else the first label of LOOPENGINE_PUBLIC_URL's
 * host (a Cloud workspace's slug: vine.loopengine.app → vine). */
export function workspaceName(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const explicit = env.LOOPENGINE_WORKSPACE_NAME?.trim()
  if (explicit) return explicit.slice(0, 80)
  if (!env.LOOPENGINE_PUBLIC_URL) return undefined
  try {
    const host = new URL(env.LOOPENGINE_PUBLIC_URL).hostname
    if (host === 'localhost' || /^[\d.]+$/.test(host) || host.startsWith('[')) return undefined
    return host.split('.')[0] || undefined
  } catch {
    return undefined
  }
}

/** Off with LOOPENGINE_WORKSPACE_FACTS=off (tests that check a prompt
 * word for word turn it off). */
export function workspaceFactsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.LOOPENGINE_WORKSPACE_FACTS !== 'off'
}

export function workspaceFacts(now: Date = new Date(), env: NodeJS.ProcessEnv = process.env): string {
  const timeZone = workspaceTimeZone()
  const localDate = formatWallTime(now.getTime(), timeZone).slice(0, 10)
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone }).format(now)
  const utcDate = now.toISOString().slice(0, 10)
  const name = workspaceName(env)
  return [
    'Workspace facts:',
    `- Today is ${weekday}, ${localDate} in the workspace's time zone (${timeZone}); the UTC date is ${utcDate}.`,
    ...(name ? [`- LoopEngine workspace: ${name} (LoopEngine workspace name, not a third-party app workspace_id)`] : []),
  ].join('\n')
}
