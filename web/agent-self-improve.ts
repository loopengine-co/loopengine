// Unifies 1 Agent = 1 Job = 1 Self-Improving Loop:
// `agents/<name>/index.ts` (`systemPrompt` + `displayName`) is the single
// source of truth for a focused agent's primary `main` job — no mirrored
// `skills/main/SKILL.md` file is created on disk.
//   - Setup -> Edit agent & Evaluate -> Edit & teach update `index.ts` + live registry
//   - Auto-Improve publish, Auto-Publish, and Auto-Rollback write straight to `index.ts` + live registry
//   - Run now, Schedules, Webhooks, Chat, and Evaluate all read the exact same prompt
import type { AgentConfig } from '../core/agent-config.js'
import { agentDir } from '../core/agent-env.js'
import { readAgentJob, readAgentJobs, setAgentJobFields, setAgentJobName, type AgentJob } from '../core/agent-jobs.js'
import { editAgentFile } from './agent-file-admin.js'

export const PRIMARY_JOB_ID = 'main'

export const DEFAULT_JOB_PARAMETERS = {
  input: {
    description: 'Task, message, or trigger input for this run',
    required: false,
  },
}

/** Returns the agent's primary runnable job for Evaluate, Auto-Improve, Run now,
 * and Schedules. For a focused 1-job agent, reads the `index.ts`-backed `main`
 * job directly without creating any `skills/main/SKILL.md` file. For legacy
 * multi-workflow agents (e.g. daily-ops), returns the first existing workflow. */
export function ensurePrimaryJob(
  agentName: string,
  config: Pick<AgentConfig, 'displayName' | 'systemPrompt'>,
): AgentJob {
  const dir = agentDir(agentName)
  const all = readAgentJobs(dir)
  if (all.length > 0) return all[0]!

  const existingMain = readAgentJob(dir, PRIMARY_JOB_ID)
  if (existingMain) return existingMain

  const title = config.displayName?.trim() || agentName
  const instructions =
    (config.systemPrompt || '').trim() ||
    `You are ${title}. Complete the requested job carefully and ask a human before making external changes.`
  return {
    id: PRIMARY_JOB_ID,
    title,
    description: `Primary job for ${title}`,
    promptBacked: true,
    startMessage: '',
    trigger: 'When asked',
    parameters: { ...DEFAULT_JOB_PARAMETERS },
    steps: instructions,
    instructions,
  }
}

/** Ensures a `systemPrompt` or `displayName` update is reflected in the agent's
 * primary `main` job (`agents/<name>/index.ts`). Leaves legacy multi-workflow
 * agents untouched. */
export function syncMainJobFromAgent(
  agentName: string,
  config: Pick<AgentConfig, 'displayName' | 'systemPrompt'>,
): AgentJob | undefined {
  const dir = agentDir(agentName)
  const all = readAgentJobs(dir)
  if (all.length > 0 && !all.some((w) => w.id === PRIMARY_JOB_ID)) return undefined
  const job = readAgentJob(dir, PRIMARY_JOB_ID)
  if (!job) return undefined

  const nextPrompt = (config.systemPrompt || '').trim()
  const nextTitle = config.displayName?.trim() || agentName
  try {
    if (nextPrompt && nextPrompt !== job.instructions.trim()) {
      setAgentJobFields(dir, PRIMARY_JOB_ID, {
        title: nextTitle || job.title,
        instructions: nextPrompt,
        parameters: Object.keys(job.parameters).length ? job.parameters : DEFAULT_JOB_PARAMETERS,
      })
    } else if (nextTitle && nextTitle !== job.title) {
      setAgentJobName(dir, PRIMARY_JOB_ID, { title: nextTitle })
    }
  } catch {
    // Non-literal custom index.ts files stay readable via the live registry resolver.
  }
  return readAgentJob(dir, PRIMARY_JOB_ID)
}

/** Persists published / auto-published / rolled-back `main` job instructions
 * into `agents/<name>/index.ts` and updates the live in-memory AgentConfig so
 * Chat, Setup, Schedules, and API calls all run the improved prompt immediately. */
export function syncAgentPromptFromMainJob(
  agentName: string,
  instructions: string,
  updateLive?: (systemPrompt: string) => void,
): boolean {
  const nextPrompt = instructions.trim()
  if (!nextPrompt) return false
  try {
    editAgentFile(agentName, { systemPrompt: nextPrompt })
    updateLive?.(nextPrompt)
    return true
  } catch {
    // Non-AST-editable custom index.ts files still apply the updated prompt in live memory.
    updateLive?.(nextPrompt)
    return false
  }
}
