// What an agent's own history says it's ready for, shown on its Evaluate tab:
// - graduation: enough clean, unedited runs on an ask-first agent that its
//   routine tool calls could run on their own;
// - blind_spot: it keeps asking a person the same question.
import { agentDir } from '../core/agent-env.js'
import { listAgentRuns } from '../core/agent-runs.js'
import { readAgentJobs } from '../core/agent-jobs.js'
import { agentFeedbackSummary } from './agent-feedback.js'

export interface AgentSummary {
  name: string
  displayName?: string
  systemPrompt?: string
  rules?: { tool: string; decision: string }[]
  defaultDecision?: string
}

export interface AgentSignal {
  id: string
  kind: 'graduation' | 'blind_spot'
  agent: string
  displayName: string
  title: string
  detail: string
  /** For graduation: the tool ready to move from ask to allow. */
  tool?: string
  streak?: number
  href: string
}

/** Signals from an agent's real runs and approvals:
 * 1) Earned Graduation: >= 5 clean zero-edit runs on an agent with ask rules
 * 2) Blind Spots: repeated human questions indicating a missing tool/context */
export async function computeAgentSignals(agents: AgentSummary[]): Promise<AgentSignal[]> {
  const blips: AgentSignal[] = []
  for (const agent of agents) {
    const runs = await listAgentRuns(agent.name, { limit: 50 })
    if (!runs.length) continue
    const wfs = readAgentJobs(agentDir(agent.name))
    const wfIds = [...new Set([...wfs.map((w) => w.id), ...runs.map((r) => r.workflow_id).filter(Boolean)])]
    const label = agent.displayName || agent.name

    for (const wfId of wfIds) {
      const wfRuns = runs.filter((r) => r.workflow_id === wfId && r.status === 'done')
      const summary = agentFeedbackSummary(wfRuns, 30)
      const askTools = (agent.rules ?? []).filter((r) => r.decision === 'ask').map((r) => r.tool)

      // 1) Earned Graduation: >= 5 approved / good zero-edit runs in a row
      const cleanGood = summary.items.filter((it) => it.verdict === 'good' && (!it.edit || it.edit === 'none')).length
      const badOrHeavy = summary.items.filter((it) => it.verdict === 'bad' || it.edit === 'heavy').length
      if (cleanGood >= 5 && badOrHeavy === 0 && (askTools.length > 0 || agent.defaultDecision === 'ask')) {
        const candidateTool = askTools[0]
        blips.push({
          id: `grad_${agent.name}_${wfId}`,
          kind: 'graduation',
          agent: agent.name,
          displayName: label,
          title: `Ready to graduate ${label} to Auto`,
          detail: `${cleanGood} straight clean approvals with zero heavy edits${candidateTool ? ` on ${candidateTool}` : ''}. Consider switching routine runs from Ask-me to Allow.`,
          ...(candidateTool ? { tool: candidateTool } : {}),
          streak: cleanGood,
          href: `/agents/config?agent=${encodeURIComponent(agent.name)}&tab=guardrails`,
        })
      }

      // 2) Blind Spot: repeated unanswered/recurring questions across runs
      const repeatedAnswers = summary.items.flatMap((it) => it.answers ?? []).filter((a) => a.asked >= 2)
      if (repeatedAnswers.length > 0) {
        const top = repeatedAnswers[0]!
        blips.push({
          id: `blind_${agent.name}_${wfId}`,
          kind: 'blind_spot',
          agent: agent.name,
          displayName: label,
          title: `${label} keeps asking the same question`,
          detail: `Asked "${top.question.slice(0, 90)}" ${top.asked} times recently. Teach a rule in Evaluate, add a rule on its Context job, or connect a lookup tool so it stops blocking.`,
          href: `/agents/config?agent=${encodeURIComponent(agent.name)}&tab=evaluate`,
        })
      }
    }
  }
  return blips.slice(0, 6)
}
