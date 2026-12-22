// "Test a tool call" on Policies & Guards: what would happen if an agent
// called this tool with these arguments, step by step, the same checks a
// real call goes through in core/run-agent.ts: its input schema, the
// agent's guards (beforeToolCall hooks), its permission rules, Safe Mode.
// The tool itself never runs. Its guards do (they're the checks being
// tested), so one that reads a store or an API reads it.
import type { Rule, RuleSet, Scope } from 'actauth'
import type { AgentConfig, AgentHooks, ToolDefinition } from '#core/agent-config.js'
import { inputError, runBeforeToolCall } from '#core/security/tool-guards.js'
import { describeCondition } from './policies-overview.js'

export type SimulatedOutcome = 'allow' | 'ask' | 'deny' | 'invalid' | 'unknown'

export interface SimulationStep {
  step: 'tool' | 'schema' | 'guards' | 'rules' | 'safe-mode'
  /** What this step found, in words. */
  text: string
  /** Whether this step decided the outcome. */
  decided?: boolean
}

export interface ToolCallSimulation {
  outcome: SimulatedOutcome
  /** In words: "Runs on its own", "Asks a person first", "Blocked". */
  summary: string
  steps: SimulationStep[]
  /** The arguments after the guards, when a guard changed them. */
  args?: Record<string, unknown>
  /** The rule that matched, when one did. */
  rule?: { name: string; decision: string; when?: string }
}

const DECISIONS: Record<string, string> = { allow: 'Allow', ask: 'Ask me', deny: 'Never' }
const SUMMARY: Record<SimulatedOutcome, string> = {
  allow: 'Runs on its own',
  ask: 'Asks a person first',
  deny: 'Blocked',
  invalid: 'Sent back to the agent: its arguments are invalid',
  unknown: 'No such tool on this agent',
}

export async function simulateToolCall(input: {
  config: AgentConfig
  tool: ToolDefinition | undefined
  toolName: string
  args: Record<string, unknown>
  rules: RuleSet
  hooks: AgentHooks | undefined
  safeMode: boolean
  scope: Scope
}): Promise<ToolCallSimulation> {
  const steps: SimulationStep[] = []
  const done = (outcome: SimulatedOutcome, extra: Partial<ToolCallSimulation> = {}): ToolCallSimulation => ({ outcome, summary: SUMMARY[outcome], steps, ...extra })
  if (!input.tool) {
    steps.push({ step: 'tool', text: `${input.config.name} has no tool named ${input.toolName}.`, decided: true })
    return done('unknown')
  }
  const reads = input.config.isSafeTool
    ? input.config.isSafeTool({ id: '', name: input.tool.name, execute: async () => undefined })
    : input.tool.safe === true
  steps.push({ step: 'tool', text: reads ? `${input.tool.name} only reads.` : `${input.tool.name} changes something.` })

  const bad = inputError(input.args, input.tool.input_schema as Record<string, unknown> | undefined)
  if (bad) {
    steps.push({ step: 'schema', text: `Its arguments don't fit the tool: ${bad}.`, decided: true })
    return done('invalid')
  }
  steps.push({ step: 'schema', text: 'Its arguments fit the tool.' })

  const before = await runBeforeToolCall(input.hooks, { agent: input.config.name, tenant: input.scope.tenant, tool: input.tool.name, args: input.args, toolUseId: 'simulated' })
  const args = before.action === 'deny' ? input.args : before.args
  const changed = before.action !== 'deny' && JSON.stringify(args) !== JSON.stringify(input.args)
  if (before.action === 'deny') {
    steps.push({ step: 'guards', text: `A guard blocks it: ${before.reason}`, decided: true })
    return done('deny')
  }
  if (!input.hooks?.beforeToolCall) steps.push({ step: 'guards', text: 'No guard checks it before it runs.' })
  else if (before.action === 'ask') steps.push({ step: 'guards', text: `A guard asks for a person: ${before.reason}` })
  else steps.push({ step: 'guards', text: changed ? 'Its guards let it through, after changing its arguments.' : 'Its guards let it through.' })
  if (changed && inputError(args, input.tool.input_schema as Record<string, unknown> | undefined)) {
    steps.push({ step: 'schema', text: 'A guard changed its arguments into ones that don\'t fit the tool.', decided: true })
    return done('deny', { args })
  }

  const [decision, matched] = input.rules.resolve(input.tool.name, args, input.scope) as [string, Rule | null]
  const rule = matched ? { name: matched.name ?? matched.tool, decision, ...(matched.when ? { when: describeCondition(matched.when) } : {}) } : undefined
  steps.push({
    step: 'rules',
    text: matched
      ? `Rule ${rule!.name}${rule!.when ? ` (when ${rule!.when})` : ''} says ${DECISIONS[decision] ?? decision}.`
      : `No rule matches; tools without one get ${DECISIONS[decision] ?? decision}.`,
  })
  const extra = { ...(changed ? { args } : {}), ...(rule ? { rule } : {}) }
  if (decision === 'deny') {
    steps[steps.length - 1].decided = true
    return done('deny', extra)
  }
  if (before.action === 'ask') {
    steps.find((s) => s.step === 'guards')!.decided = true
    return done('ask', extra)
  }
  if (decision === 'allow' && input.safeMode && !reads) {
    steps.push({ step: 'safe-mode', text: 'Safe Mode is on, so it asks first.', decided: true })
    return done('ask', extra)
  }
  steps[steps.length - 1].decided = true
  return done(decision === 'allow' ? 'allow' : 'ask', extra)
}
