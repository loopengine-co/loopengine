// Agent template schedule & setup type definitions and time-zone schedule
// start helper (used by time-zone arithmetic and tests).
import type { AgentCandidate } from './interviewer.js'
import type { AgentJobParameter } from '../agent-jobs.js'
import { nextTimeOfDay, parseTimeOfDay, workspaceTimeZone } from '../utils/time-zone.js'

export interface TemplateRule {
  name: string
  tool: string
  decision: 'allow' | 'ask' | 'deny'
}

export interface TemplateSkill {
  /** Folder name under agents/<name>/skills/: lowercase-hyphenated. */
  id: string
  description: string
  body: string
  /** Makes it a runnable job, with `body` as its instructions. */
  workflow?: { title: string; parameters?: Record<string, AgentJobParameter>; webhook?: boolean }
}

export interface TemplateSchedule {
  /** How often, in the scheduler's terms: "10m", "1h", "7d". */
  every: string
  /** Optional first run, as a time of day in the workspace's time zone
   * ("09:00"), and for weekly schedules a weekday (1 = Monday). Without
   * it, the first run is one interval after the schedule is turned on. */
  at?: string
  weekday?: number
  name: string
  /** What the agent receives on each run. */
  message: string
  /** Optional job id that the schedule runs rather than `message`. */
  workflowId?: string
  /** Send each run's result through the agent's notifier. */
  notify?: boolean
}

export interface TemplateApp {
  /** Its MCP Registry name, as in the Apps catalog. */
  id: string
  title: string
  tools: string[]
}

export interface TemplateSetup {
  abilities: string[]
  apps?: TemplateApp[]
  keys: (string | string[])[]
  env?: Record<string, string>
  skills?: TemplateSkill[]
  rules: TemplateRule[]
  schedule?: TemplateSchedule
  needsApprovals: boolean
  notes?: string[]
}

export interface StarterTemplate {
  id: string
  category: string
  candidate: AgentCandidate
  setup: TemplateSetup
}

/** The first run of a template's schedule: its time of day (and weekday)
 * next, in the workspace's time zone; undefined when it has none. */
export function templateScheduleStart(schedule: TemplateSchedule, nowMs = Date.now(), timeZone = workspaceTimeZone()): string | undefined {
  const at = schedule.at ? parseTimeOfDay(schedule.at) : undefined
  if (!at) return undefined
  return new Date(nextTimeOfDay(at, nowMs, timeZone, schedule.weekday)).toISOString()
}
