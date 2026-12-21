// Unifies 1 Agent = 1 Job = 1 Self-Improving Loop:
// Keeps each agent's systemPrompt (agents/<name>/index.ts) and its primary
// versioned job (agents/<name>/skills/main/SKILL.md) 100% in sync so:
//   - Setup -> Edit agent & Evaluate -> Edit & teach update both
//   - Auto-Improve publish, Auto-Publish, and Auto-Rollback sync back to index.ts + live registry
//   - Run now, Schedules, Webhooks, and Evaluate all run on the exact same versioned job
import { join } from 'node:path'
import type { AgentConfig } from '../core/agent-config.js'
import { agentDir } from '../core/agent-env.js'
import { readWorkflow, readWorkflows, setWorkflowFields, setWorkflowName, writeSkillFile, type Workflow } from '../core/workflows.js'
import { editAgentFile } from './agent-file-admin.js'

export const PRIMARY_JOB_ID = 'main'

export const DEFAULT_JOB_PARAMETERS = {
  input: {
    description: 'Task, message, or trigger input for this run',
    required: false,
  },
}

/** Returns the agent's primary runnable job for Evaluate, Auto-Improve, Run now,
 * and Schedules. For a focused 1-job agent, creates skills/main/SKILL.md from
 * its systemPrompt on first use. For legacy multi-workflow agents (e.g.
 * daily-ops), returns the first existing workflow without clobbering it. */
export function ensurePrimaryJob(
  agentName: string,
  config: Pick<AgentConfig, 'displayName' | 'systemPrompt'>,
): Workflow {
  const dir = agentDir(agentName)
  const existingMain = readWorkflow(dir, PRIMARY_JOB_ID)
  if (existingMain) {
    if (Object.keys(existingMain.parameters).length === 0) {
      setWorkflowFields(dir, PRIMARY_JOB_ID, {
        title: existingMain.title,
        instructions: existingMain.instructions,
        parameters: DEFAULT_JOB_PARAMETERS,
      })
      return readWorkflow(dir, PRIMARY_JOB_ID) ?? existingMain
    }
    return existingMain
  }
  const all = readWorkflows(dir)
  if (all.length > 0) return all[0]!

  const title = config.displayName?.trim() || agentName
  const instructions =
    (config.systemPrompt || '').trim() ||
    `You are ${title}. Complete the requested job carefully and ask a human before making external changes.`
  writeSkillFile(
    join(dir, 'skills', PRIMARY_JOB_ID, 'SKILL.md'),
    {
      name: PRIMARY_JOB_ID,
      description: `Primary job for ${title}`,
      workflow: true,
      title,
      parameters: DEFAULT_JOB_PARAMETERS,
    },
    instructions,
  )
  return readWorkflow(dir, PRIMARY_JOB_ID)!
}

/** Mirrors a systemPrompt or displayName change from Setup / Evaluate -> Edit & teach
 * into skills/main/SKILL.md so Auto-Improve and version history stay in sync. */
export function syncMainJobFromAgent(
  agentName: string,
  config: Pick<AgentConfig, 'displayName' | 'systemPrompt'>,
): Workflow | undefined {
  const dir = agentDir(agentName)
  const existingMain = readWorkflow(dir, PRIMARY_JOB_ID)
  const all = readWorkflows(dir)
  // Do not overwrite multi-job legacy agents that don't have a `main` job.
  if (!existingMain && all.length > 0) return undefined
  const job = ensurePrimaryJob(agentName, config)
  if (job.id !== PRIMARY_JOB_ID) return undefined

  const nextPrompt = (config.systemPrompt || '').trim()
  const nextTitle = config.displayName?.trim() || agentName
  const effectiveTitle = nextTitle || job.title
  const effectiveParams = Object.keys(job.parameters).length ? job.parameters : DEFAULT_JOB_PARAMETERS
  if (nextPrompt && nextPrompt !== job.instructions.trim()) {
    setWorkflowFields(dir, PRIMARY_JOB_ID, {
      title: effectiveTitle,
      instructions: nextPrompt,
      parameters: effectiveParams,
    })
  } else if (nextTitle && nextTitle !== job.title) {
    setWorkflowName(dir, PRIMARY_JOB_ID, { title: nextTitle })
  }
  return readWorkflow(dir, PRIMARY_JOB_ID)
}

/** Mirrors published / auto-published / rolled-back `main` job instructions back
 * into agents/<name>/index.ts and the live in-memory AgentConfig so Chat,
 * Setup, and direct API calls all run the improved prompt immediately. */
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
    // Non-AST-editable custom index.ts files still run the updated SKILL.md on job runs.
    updateLive?.(nextPrompt)
    return false
  }
}
