// Backs the console's Templates page (/templates): the ready-made agents
// in core/system-agents/templates.ts, previewed and created with their
// whole setup in one go — instructions, permission rules, abilities,
// skills, settings and a paused schedule — before the agent first loads,
// so nothing needs a restart. What only the person can do (their keys,
// where approvals go, turning the schedule on) becomes the checklist.
//
// Every agent made from a template asks before anything not covered by a
// rule. Its template's rules are written before its abilities' own, so
// they take precedence where both name the same tool.
import { createScheduledTask, pauseScheduledTask } from '../core/scheduler.js'
import { workspaceTimeZone } from '../core/time-zone.js'
import { STARTER_TEMPLATES, starterTemplate, templateScheduleStart, type StarterTemplate, type TemplateSchedule } from '../core/system-agents/templates.js'
import { ActauthRuleExistsError, addActauthRule, applyPlannedRules, setDefaultDecision } from './actauth-admin.js'
import { setAgentEnvVar } from './env-admin.js'
import { freeAgentName } from './interview-admin.js'
import { writeSkill } from './skills-admin.js'
import { agentDir } from '../core/agent-env.js'
import { setAgentJobFields } from '../core/agent-jobs.js'


/** What a template's schedule runs (its workflow, when it comes from one,
 * or its message), and whether it sends each result. */
function scheduleRuns(schedule: { message: string; workflowId?: string; notify?: boolean }): { message?: string; workflow_id?: string; notify?: boolean } {
  return { ...(schedule.workflowId ? { workflow_id: schedule.workflowId } : { message: schedule.message }), ...(schedule.notify ? { notify: true } : {}) }
}

export class TemplateError extends Error {}

export interface TemplateCreateDeps {
  agentExists(name: string): boolean
  /** Writes agents/<name>/index.ts, as Agents → + New does, without loading it. */
  scaffoldAgent(name: string, systemPrompt: string): Promise<void>
  /** Loads the finished agent into the running server. */
  registerAgent(name: string): Promise<void>
  /** Installs an ability (an npm spec) into the agent. Absent where
   * installing isn't allowed (no admin login): the abilities then head the
   * checklist instead. */
  installAbility?: (name: string, spec: string, options?: { mcpTools?: string[] }) => Promise<void>
  /** The workspace ability of a connected app (by catalog id), if it's
   * connected. */
  prepareApp?: (id: string) => Promise<string | undefined>
  /** A setting as the agent sees it (its own, else the shared one). */
  envValue(name: string, variable: string): string | undefined
  /** Whether approval requests from the agent reach anyone. */
  messagingConfigured(name: string): boolean
}

/** What a project's adapters/http.ts from before full template setups
 * (create-loopengine 0.1.74) passes: one call that writes and loads the
 * agent. Still accepted, so upgrading loopengine alone doesn't break the
 * Templates page; it just can't install abilities before the agent loads. */
export interface LegacyTemplateCreateDeps {
  agentExists(name: string): boolean
  createAgent(name: string, systemPrompt: string): Promise<void>
}

export interface TemplateChecklistItem {
  label: string
  href?: string
  /** Keys this item asks for, for a page to take them in place (each
   * set on the agent's Keys); `oneOf`: any one of them is enough. */
  keys?: string[]
  oneOf?: boolean
  /** A skill of the agent's to fill in (a policy with [brackets]), for a
   * page to edit in place. */
  skill?: string
}

/** A template as the page's cards show it. */
export interface TemplateSummary {
  id: string
  category: string
  title: string
  summary: string
  trigger: string
  asksFirst: string[]
  abilities: string[]
  apps: string[]
  schedule: string | null
}

export interface TemplatePreview {
  name: string
  systemPrompt: string
  abilities: string[]
  /** Apps it uses, by title. */
  apps: string[]
  skills: string[]
  rules: { tool: string; decision: string }[]
  keys: { names: string[]; set: boolean }[]
  settings: Record<string, string>
  schedule: string | null
  needsApprovals: boolean
  notes: string[]
}

export interface CreatedTemplateAgent {
  name: string
  abilities: { installed: string[]; failed: { name: string; error: string }[] }
  checklist: TemplateChecklistItem[]
  exampleMessage?: string
  /** taskId: the schedule made, paused, for a page to turn on. */
  schedule?: { description: string; timeZone?: string; next_run_at?: string; taskId?: string }
  /** Set when the schedule couldn't be created; the agent still was. */
  scheduleError?: string
  /** Set when the agent was written but couldn't be loaded. */
  loadError?: string
}

/** A failed install, in a line the checklist can show: npm's own output
 * runs to many lines of command and log paths. */
export function installFailureReason(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err)
  if (/E404|404 Not Found|is not in this registry/i.test(text)) return "it isn't published on npm yet"
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN/.test(text)) return 'npm could not be reached; try again from the Apps & Tools tab'
  const line = text.split('\n').map((l) => l.trim()).find((l) => l && !/^Command failed:/.test(l)) ?? text.split('\n')[0]
  return line.length > 200 ? `${line.slice(0, 200)}…` : line
}

function templateAt(id: string): StarterTemplate {
  const template = starterTemplate(id)
  if (!template) throw new TemplateError('No such template')
  return template
}

const UNITS: Record<string, [string, string]> = { s: ['second', 'seconds'], m: ['minute', 'minutes'], h: ['hour', 'hours'], d: ['day', 'days'] }
const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays']

export function describeTemplateSchedule(schedule: TemplateSchedule): string {
  if (schedule.at && schedule.weekday !== undefined && schedule.every === '7d') return `${WEEKDAYS[schedule.weekday]} at ${schedule.at}`
  if (schedule.at && schedule.every === '1d') return `daily at ${schedule.at}`
  const match = /^(\d+)([smhd])$/.exec(schedule.every)
  if (!match) return `every ${schedule.every}`
  const n = Number(match[1])
  const [one, many] = UNITS[match[2]]
  return `every ${n === 1 ? one : `${n} ${many}`}${schedule.at ? `, from ${schedule.at}` : ''}`
}

export function listTemplates(): TemplateSummary[] {
  return STARTER_TEMPLATES.map(({ id, category, candidate: c, setup }) => ({
    id,
    category,
    title: c.title,
    summary: c.summary,
    trigger: setup.schedule ? describeTemplateSchedule(setup.schedule) : c.trigger.description,
    asksFirst: c.asksFirst,
    abilities: setup.abilities,
    apps: (setup.apps ?? []).map((a) => a.title),
    schedule: setup.schedule ? describeTemplateSchedule(setup.schedule) : null,
  }))
}

function keyGroups(template: StarterTemplate): string[][] {
  return template.setup.keys.map((k) => (Array.isArray(k) ? k : [k]))
}

export function previewTemplate(id: string, deps: Pick<TemplateCreateDeps, 'agentExists'> & Partial<Pick<TemplateCreateDeps, 'envValue'>>): TemplatePreview {
  const template = templateAt(id)
  const name = freeAgentName(template.candidate.agent.name, deps.agentExists)
  const envValue = deps.envValue ?? (() => undefined)
  const { setup } = template
  return {
    name,
    systemPrompt: template.candidate.agent.systemPrompt,
    abilities: setup.abilities,
    apps: (setup.apps ?? []).map((a) => a.title),
    skills: (setup.skills ?? []).map((s) => s.id),
    rules: setup.rules.map((r) => ({ tool: r.tool, decision: r.decision })),
    // A key set for the whole project already counts for a new agent.
    keys: keyGroups(template).map((names) => ({ names, set: names.some((n) => Boolean(envValue(name, n))) })),
    settings: setup.env ?? {},
    schedule: setup.schedule ? `${describeTemplateSchedule(setup.schedule)} (created paused)${setup.schedule.notify ? '; it messages you the result when it finishes, through its Channels tab: Slack, email, Lark or a webhook' : ''}` : null,
    needsApprovals: setup.needsApprovals,
    notes: setup.notes ?? [],
  }
}

/** What's left once the agent exists, each linked to where it's done. */
export function templateChecklist(template: StarterTemplate, name: string, deps: Pick<TemplateCreateDeps, 'envValue' | 'messagingConfigured'>, failed: { name: string; error: string }[] = [], appsToConnect: string[] = []): TemplateChecklistItem[] {
  const tab = (t: string) => `/agents/config?agent=${encodeURIComponent(name)}&tab=${t}`
  const items: TemplateChecklistItem[] = []
  for (const title of appsToConnect) items.push({ label: `Connect ${title} on the Apps page, then add it to ${name} from its Apps & Tools tab`, href: '/config?section=apps' })
  for (const f of failed) items.push({ label: `Install the ${f.name} ability (it couldn't be installed: ${f.error})`, href: tab('abilities') })

  const missing = keyGroups(template).filter((names) => !names.some((n) => deps.envValue(name, n)))
  const single = missing.filter((g) => g.length === 1).map((g) => g[0])
  if (single.length) items.push({ label: `Add ${single.length === 1 ? 'its key' : 'its keys'}: ${single.join(', ')}`, href: tab('env'), keys: single })
  for (const group of missing.filter((g) => g.length > 1)) {
    items.push({ label: `Add one of ${group.slice(0, -1).join(', ')} or ${group.at(-1)}`, href: tab('env'), keys: group, oneOf: true })
  }

  // A schedule or webhook that sends each result needs the same connection.
  const webhookWorkflows = (template.setup.skills ?? []).filter((s) => s.workflow?.webhook)
  const sendsResults = Boolean(template.setup.schedule?.notify) || webhookWorkflows.length > 0
  if ((template.setup.needsApprovals || sendsResults) && !deps.messagingConfigured(name)) {
    items.push({
      label: template.setup.needsApprovals
        ? `Choose where approval requests${sendsResults ? ' and results' : ''} go: Slack, email, Lark or a webhook`
        : 'Choose where its results go: Slack, email, Lark or a webhook',
      href: tab('messaging'),
    })
  }
  for (const skill of webhookWorkflows) {
    items.push({ label: `Add a webhook to the "${skill.workflow!.title}" workflow with "Message me the result when it finishes" on, then paste its URL into the app that sends the alerts`, href: tab('workflows') })
  }
  for (const note of template.setup.notes ?? []) {
    const skill = /into its ([a-z0-9-]+) skill/.exec(note)?.[1]
    items.push({ label: note, ...(skill ? { skill } : {}) })
  }
  if (template.setup.schedule) {
    items.push({ label: `Turn on its schedule (${describeTemplateSchedule(template.setup.schedule)}) once it works in Chat`, href: tab('schedules') })
  }
  return items
}

/** Creates a new agent from the template, with its whole setup, under the
 * first free name, so the same template can be used more than once. */
export async function createFromTemplate(id: string, deps: TemplateCreateDeps | LegacyTemplateCreateDeps): Promise<CreatedTemplateAgent> {
  if (!('scaffoldAgent' in deps)) return createFromTemplateLegacy(id, deps)
  return createFromTemplateObject(templateAt(id), deps)
}

/** createFromTemplate for a template that isn't one of the built-in ones:
 * a workflow planned from a description (web/workflow-admin.ts). */
export async function createFromTemplateObject(template: StarterTemplate, deps: TemplateCreateDeps): Promise<CreatedTemplateAgent> {
  const { candidate, setup } = template
  const name = freeAgentName(candidate.agent.name, deps.agentExists)

  // 1. The agent: everything asks unless a rule says otherwise.
  await deps.scaffoldAgent(name, candidate.agent.systemPrompt)
  setDefaultDecision(name, 'ask')

  // 2. Abilities: their tools, skills and rules. One failing doesn't stop
  //    the rest; it heads the checklist.
  const installed: string[] = []
  const failed: { name: string; error: string }[] = []
  for (const spec of setup.abilities) {
    if (!deps.installAbility) {
      failed.push({ name: spec, error: 'installing abilities needs LOOPENGINE_ADMIN_AUTH set on the server' })
      continue
    }
    try {
      await deps.installAbility(name, spec)
      installed.push(spec)
    } catch (err) {
      failed.push({ name: spec, error: installFailureReason(err) })
    }
  }

  // Apps: a connected one is added with just the tools the template relies
  // on; one not connected heads the checklist.
  const appsToConnect: string[] = []
  for (const app of setup.apps ?? []) {
    let spec: string | undefined
    try {
      spec = deps.prepareApp ? await deps.prepareApp(app.id) : undefined
    } catch (err) {
      failed.push({ name: app.title, error: err instanceof Error ? err.message : String(err) })
      continue
    }
    if (!spec) {
      appsToConnect.push(app.title)
      continue
    }
    if (!deps.installAbility) {
      failed.push({ name: app.title, error: 'adding apps needs LOOPENGINE_ADMIN_AUTH set on the server' })
      continue
    }
    try {
      // Just the tools the template relies on.
      await deps.installAbility(name, spec, { mcpTools: app.tools })
      installed.push(app.title)
    } catch (err) {
      failed.push({ name: app.title, error: installFailureReason(err) })
    }
  }

  // The template's rules, now that abilities and apps have added theirs:
  // none twice, a stricter one placed so it counts, none loosened.
  applyPlannedRules(name, setup.rules.map((r) => ({ name: r.name, tool: r.tool, decision: r.decision })))

  // 3. Its own skills and non-secret settings.
  for (const skill of setup.skills ?? []) {
    writeSkill(name, skill.id, { description: skill.description, body: skill.body })
    if (skill.workflow) setAgentJobFields(agentDir(name), skill.id, { title: skill.workflow.title, instructions: skill.body, ...(skill.workflow.parameters ? { parameters: skill.workflow.parameters } : {}) })
  }
  for (const [variable, value] of Object.entries(setup.env ?? {})) await setAgentEnvVar(name, variable, value)

  // 4. Load it, now that everything is in place.
  let loadError: string | undefined
  try {
    await deps.registerAgent(name)
  } catch (err) {
    loadError = err instanceof Error ? err.message : String(err)
  }

  // 5. Its schedule, paused until the person turns it on.
  let schedule: CreatedTemplateAgent['schedule']
  let scheduleError: string | undefined
  if (setup.schedule) {
    try {
      const startAt = templateScheduleStart(setup.schedule)
      const task = await createScheduledTask({
        agent: name,
        ...scheduleRuns(setup.schedule),
        schedule: { every: setup.schedule.every, ...(startAt ? { start_at: startAt } : {}) },
        task_name: setup.schedule.name,
      })
      await pauseScheduledTask(task.task_id)
      schedule = { description: describeTemplateSchedule(setup.schedule), timeZone: workspaceTimeZone(), ...(startAt ? { next_run_at: startAt } : {}) }
    } catch (err) {
      scheduleError = err instanceof Error ? err.message : String(err)
    }
  }

  return {
    name,
    abilities: { installed, failed },
    checklist: templateChecklist(template, name, deps, failed, appsToConnect),
    ...(candidate.agent.exampleMessage ? { exampleMessage: candidate.agent.exampleMessage } : {}),
    ...(schedule ? { schedule } : {}),
    ...(scheduleError ? { scheduleError } : {}),
    ...(loadError ? { loadError } : {}),
  }
}

/** An older project adapter's create: the agent with its instructions,
 * permissions and paused schedule, as before; its abilities head the
 * checklist with how to get them installed automatically. */
async function createFromTemplateLegacy(id: string, deps: LegacyTemplateCreateDeps): Promise<CreatedTemplateAgent> {
  const template = templateAt(id)
  const { candidate, setup } = template
  const name = freeAgentName(candidate.agent.name, deps.agentExists)
  await deps.createAgent(name, candidate.agent.systemPrompt)
  setDefaultDecision(name, 'ask')
  for (const rule of setup.rules) {
    try {
      addActauthRule(name, { name: rule.name, scope: '*/*', tool: rule.tool, decision: rule.decision })
    } catch (err) {
      if (!(err instanceof ActauthRuleExistsError)) throw err
    }
  }
  const failed = setup.abilities.map((spec) => ({ name: spec, error: "this project's server is from an older LoopEngine template; update it from Settings → Upgrade to have templates install abilities" }))
  let schedule: CreatedTemplateAgent['schedule']
  let scheduleError: string | undefined
  if (setup.schedule) {
    try {
      const startAt = templateScheduleStart(setup.schedule)
      const task = await createScheduledTask({ agent: name, ...scheduleRuns(setup.schedule), schedule: { every: setup.schedule.every, ...(startAt ? { start_at: startAt } : {}) }, task_name: setup.schedule.name })
      await pauseScheduledTask(task.task_id)
      schedule = { description: describeTemplateSchedule(setup.schedule), timeZone: workspaceTimeZone(), ...(startAt ? { next_run_at: startAt } : {}) }
    } catch (err) {
      scheduleError = err instanceof Error ? err.message : String(err)
    }
  }
  return {
    name,
    abilities: { installed: [], failed },
    checklist: templateChecklist(template, name, { envValue: () => undefined, messagingConfigured: () => false }, failed),
    ...(candidate.agent.exampleMessage ? { exampleMessage: candidate.agent.exampleMessage } : {}),
    ...(schedule ? { schedule } : {}),
    ...(scheduleError ? { scheduleError } : {}),
  }
}
