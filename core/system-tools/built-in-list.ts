// What every agent can do without connecting an app, a line each: told to a
// model that plans an agent's work (core/context/job-draft.ts), which would
// otherwise only see the connected apps and reach for those. Kept to what a
// person would plan with; tests/context-jobs.test.ts checks that a new
// built-in tool is either here or left out on purpose.
export interface BuiltInTool {
  tool: string
  what: string
}

export const PLANNABLE_BUILT_IN_TOOLS: BuiltInTool[] = [
  { tool: 'system_agent_runs', what: "the run history of LoopEngine's own agents in this space: what each one ran and when, its result, and what failed and why; by agent, day or status" },
  { tool: 'system_context_documents', what: "the documents uploaded to this space (policies, price lists, briefs, how-tos): search and read them" },
  { tool: 'system_ask_user', what: 'ask a person a question and wait for the answer' },
  { tool: 'system_schedule_task', what: 'in a chat, set a reminder or a follow-up for later (how often the job itself runs is set outside its steps)' },
]

/** Built-in tools that aren't something to plan with for every agent: they manage or support the ones above, or are opt-in per agent (`system_execute_code`). */
export const OTHER_BUILT_IN_TOOLS = ['system_list_scheduled_tasks', 'system_check_scheduled_task', 'system_cancel_scheduled_task', 'system_read_file', 'system_read_skill_file', 'system_memory', 'system_execute_code']

export function builtInToolsText(): string {
  return PLANNABLE_BUILT_IN_TOOLS.map((a) => `- ${a.tool}: ${a.what}`).join('\n')
}
