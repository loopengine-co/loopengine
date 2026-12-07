// Safe Mode: one workspace switch under which every agent asks a person
// before any tool that changes something (sends, pays, posts, edits),
// whatever its own rules allow. Reading still runs on its own, and a tool
// set to Never stays Never. For a new workspace, an incident, or a client
// handoff: everything waits in the Inbox until someone turns it off.
// Saved like the other workspace settings, as LOOPENGINE_SAFE_MODE in the
// project's .env (set by web/global-config.ts's setSafeMode).
export const SAFE_MODE_ENV = 'LOOPENGINE_SAFE_MODE'

export function safeMode(): boolean {
  return /^(1|true|yes|on)$/i.test(process.env[SAFE_MODE_ENV]?.trim() ?? '')
}
