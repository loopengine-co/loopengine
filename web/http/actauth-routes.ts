// Actauth / Permissions tab HTTP routes:
//   GET    /agents/:name/actauth
//   PUT    /agents/:name/actauth/default-decision
//   PUT    /agents/:name/actauth/tools/:tool
//   POST   /agents/:name/actauth/rules
//   PUT    /agents/:name/actauth/rules/:ruleName
//   DELETE /agents/:name/actauth/rules/:ruleName
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Condition, Decision } from 'actauth'
import { listInstalledAbilities } from '#bin/ability-manager.js'
import type { AgentModule } from '#core/discover-agents.js'
import { conditionError } from '#core/security/tool-guards.js'
import { loadRules, resolveAgentHooks } from '#core/run-agent.js'
import { safeMode } from '#core/security/safe-mode.js'
import { simulateToolCall } from '../policy-simulator.js'
import {
  ActauthRuleExistsError,
  ActauthRuleNotFoundError,
  addActauthRule,
  readActauthConfig,
  removeActauthRule,
  setDefaultDecision,
  updateActauthRule,
} from '../actauth-admin.js'
import { isDecision, loadAllAgentTools, requireAgent, sendError, sendJson, type ReadJsonBodyFn } from './respond.js'

export interface ActauthRoutesDeps {
  getEntry: (name: string) => AgentModule | undefined
  connectedAppTitles: () => Map<string, string>
  readJsonBody: ReadJsonBodyFn
}

export function parseActauthRuleBody(
  body: Record<string, unknown>,
  requireName: boolean,
): { ok: true; value: { name: string; scope: string; tool: string; decision: Decision; when?: Condition } } | { ok: false; error: string } {
  if (requireName && (typeof body.name !== 'string' || !body.name)) return { ok: false, error: 'name is required' }
  if (typeof body.scope !== 'string' || !body.scope) return { ok: false, error: 'scope is required' }
  if (typeof body.tool !== 'string' || !body.tool) return { ok: false, error: 'tool is required' }
  if (!isDecision(body.decision)) return { ok: false, error: "decision must be 'allow', 'ask', or 'deny'" }
  if (body.when !== undefined && body.when !== null && (typeof body.when !== 'object' || Array.isArray(body.when))) {
    return { ok: false, error: 'when must be a condition object' }
  }
  if (body.when !== undefined && body.when !== null) {
    const err = conditionError(body.when)
    if (err) return { ok: false, error: err }
  }
  return {
    ok: true,
    value: {
      name: typeof body.name === 'string' ? body.name : '',
      scope: body.scope,
      tool: body.tool,
      decision: body.decision,
      ...(body.when && typeof body.when === 'object' ? { when: body.when as Condition } : {}),
    },
  }
}

export function createActauthRoutes(deps: ActauthRoutesDeps) {
  async function actauthConfigWithAbilities(agentName: string) {
    const config = readActauthConfig(agentName)
    let installed: Array<{ name: string; tools: string[]; actauthRules: string[]; mcp?: { tools: { name: string }[] } }> = []
    try {
      installed = listInstalledAbilities(agentName)
    } catch {}
    const abilityFor = (tool: string, ruleName?: string) =>
      (installed.find((a) => ruleName && a.actauthRules.includes(ruleName)) ??
        installed.find((a) => a.tools.includes(tool) || a.mcp?.tools.some((t) => t.name === tool)))?.name ?? null
    let appTitles = new Map<string, string>()
    try {
      appTitles = deps.connectedAppTitles()
    } catch {}
    const appFor = (ability: string | null) => (ability ? appTitles.get(ability) ?? null : null)
    const rules = config.rules.map((rule) => {
      const ability = abilityFor(rule.tool, rule.name)
      return { ...rule, ability, app: appFor(ability) }
    })

    const entry = deps.getEntry(agentName)
    let toolNames: string[] = []
    if (entry) {
      try {
        const { all } = await loadAllAgentTools(entry.config)
        toolNames = [...new Set(all.map((t) => t.name))]
      } catch {}
    }
    const tools = toolNames.map((tool) => {
      const forTool = rules.filter((r) => r.tool === tool)
      const rule = forTool.find((r) => r.scope === '*/*') ?? forTool[0]
      // Rules for other scopes, and rules for the same scope that the one
      // shown comes before (so they never apply).
      const scoped = forTool.filter((r) => r !== rule && r.scope !== rule?.scope).length
      const shadowed = forTool.filter((r) => r !== rule && r.scope === rule?.scope).length
      const scopeNote =
        rule && rule.scope !== '*/*'
          ? `${rule.scope} only`
          : scoped || shadowed
            ? [
                scoped ? `+${scoped} scoped ${scoped === 1 ? 'rule' : 'rules'}` : '',
                shadowed ? `+${shadowed} ${shadowed === 1 ? 'rule' : 'rules'} this one overrides` : '',
              ].filter(Boolean).join(', ')
            : null
      return {
        tool,
        ability: rule?.ability ?? abilityFor(tool),
        app: rule ? rule.app : appFor(abilityFor(tool)),
        decision: rule?.decision ?? config.defaultDecision,
        isDefault: !rule,
        editable: !rule || Boolean(rule.name),
        scopeNote,
        // The tool's other rules, listed under the note: who each covers,
        // what it decides, and whether the one shown wins over it.
        others: forTool
          .filter((r) => r !== rule)
          .map((r) => ({ ...(r.name ? { name: r.name } : {}), scope: r.scope, decision: r.decision, ...(r.when ? { when: r.when } : {}), overridden: r.scope === rule?.scope })),
      }
    })
    return { ...config, rules, tools }
  }

  async function handleActauthToolPut(req: IncomingMessage, res: ServerResponse, agentName: string, tool: string): Promise<void> {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    const body = await deps.readJsonBody(req)
    if (!isDecision(body.decision)) {
      sendJson(res, 400, { error: "decision must be 'allow', 'ask', or 'deny'" })
      return
    }
    const { rules } = readActauthConfig(agentName)
    const existing = rules.find((r) => r.tool === tool && r.scope === '*/*' && r.name)
    try {
      if (existing) {
        updateActauthRule(agentName, existing.name!, { scope: existing.scope, tool, decision: body.decision })
      } else {
        const base = `tool-${tool}`.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 80)
        let name = base
        for (let i = 2; rules.some((r) => r.name === name); i++) name = `${base}-${i}`
        addActauthRule(agentName, { name, scope: '*/*', tool, decision: body.decision })
      }
    } catch (err) {
      sendError(res, 500, err)
      return
    }
    sendJson(res, 200, await actauthConfigWithAbilities(agentName))
  }

  async function handleActauthGet(res: ServerResponse, agentName: string): Promise<void> {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    sendJson(res, 200, await actauthConfigWithAbilities(agentName))
  }

  async function handleActauthRulePost(req: IncomingMessage, res: ServerResponse, agentName: string): Promise<void> {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    const body = await deps.readJsonBody(req)
    const parsed = parseActauthRuleBody(body, true)
    if (!parsed.ok) {
      sendJson(res, 400, { error: parsed.error })
      return
    }
    try {
      addActauthRule(agentName, parsed.value)
    } catch (err) {
      sendError(res, err instanceof ActauthRuleExistsError ? 409 : 500, err)
      return
    }
    sendJson(res, 200, await actauthConfigWithAbilities(agentName))
  }

  async function handleActauthRulePut(req: IncomingMessage, res: ServerResponse, agentName: string, ruleName: string): Promise<void> {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    const body = await deps.readJsonBody(req)
    const parsed = parseActauthRuleBody(body, false)
    if (!parsed.ok) {
      sendJson(res, 400, { error: parsed.error })
      return
    }
    try {
      updateActauthRule(agentName, ruleName, parsed.value)
    } catch (err) {
      sendError(res, err instanceof ActauthRuleNotFoundError ? 404 : 500, err)
      return
    }
    sendJson(res, 200, await actauthConfigWithAbilities(agentName))
  }

  async function handleActauthRuleDelete(res: ServerResponse, agentName: string, ruleName: string): Promise<void> {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    try {
      removeActauthRule(agentName, ruleName)
    } catch (err) {
      sendError(res, err instanceof ActauthRuleNotFoundError ? 404 : 500, err)
      return
    }
    sendJson(res, 200, await actauthConfigWithAbilities(agentName))
  }

  async function handleActauthDefaultDecisionPut(req: IncomingMessage, res: ServerResponse, agentName: string): Promise<void> {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    const body = await deps.readJsonBody(req)
    if (!isDecision(body.decision)) {
      sendJson(res, 400, { error: "decision must be 'allow', 'ask', or 'deny'" })
      return
    }
    setDefaultDecision(agentName, body.decision)
    sendJson(res, 200, await actauthConfigWithAbilities(agentName))
  }

  // Test a tool call: what would happen, without running the tool
  // (web/policy-simulator.ts). Its guards run: they're what's tested.
  async function handleActauthSimulatePost(req: IncomingMessage, res: ServerResponse, agentName: string): Promise<void> {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    const config = deps.getEntry(agentName)!.config
    const body = await deps.readJsonBody(req)
    if (typeof body.tool !== 'string' || !body.tool) return void sendJson(res, 400, { error: 'tool is required' })
    if (body.args !== undefined && (typeof body.args !== 'object' || body.args === null || Array.isArray(body.args))) return void sendJson(res, 400, { error: 'args must be an object' })
    try {
      const { all } = await loadAllAgentTools(config)
      const tenant = typeof body.tenant === 'string' && body.tenant ? body.tenant : 'default'
      sendJson(res, 200, await simulateToolCall({
        config,
        tool: all.find((t) => t.name === body.tool),
        toolName: body.tool,
        args: (body.args as Record<string, unknown> | undefined) ?? {},
        rules: loadRules(config),
        hooks: await resolveAgentHooks(config),
        safeMode: safeMode(),
        scope: { tenant, environment: process.env.LOOPENGINE_ENV ?? 'production', agent: config.name },
      }), { noStore: true })
    } catch (err) {
      sendError(res, 500, err)
    }
  }

  async function handleActauthRoute(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
    const simulateMatch = req.method === 'POST' && pathname.match(/^\/agents\/([^/]+)\/actauth\/simulate$/)
    if (simulateMatch) {
      await handleActauthSimulatePost(req, res, decodeURIComponent(simulateMatch[1]))
      return true
    }
    const defaultMatch = req.method === 'PUT' && pathname.match(/^\/agents\/([^/]+)\/actauth\/default-decision$/)
    if (defaultMatch) {
      await handleActauthDefaultDecisionPut(req, res, decodeURIComponent(defaultMatch[1]))
      return true
    }

    const toolMatch = req.method === 'PUT' && pathname.match(/^\/agents\/([^/]+)\/actauth\/tools\/([^/]+)$/)
    if (toolMatch) {
      await handleActauthToolPut(req, res, decodeURIComponent(toolMatch[1]), decodeURIComponent(toolMatch[2]))
      return true
    }

    const ruleMatch = pathname.match(/^\/agents\/([^/]+)\/actauth\/rules\/([^/]+)$/)
    if (ruleMatch && req.method === 'PUT') {
      await handleActauthRulePut(req, res, decodeURIComponent(ruleMatch[1]), decodeURIComponent(ruleMatch[2]))
      return true
    }
    if (ruleMatch && req.method === 'DELETE') {
      await handleActauthRuleDelete(res, decodeURIComponent(ruleMatch[1]), decodeURIComponent(ruleMatch[2]))
      return true
    }

    const rulesMatch = pathname.match(/^\/agents\/([^/]+)\/actauth\/rules$/)
    if (rulesMatch && req.method === 'POST') {
      await handleActauthRulePost(req, res, decodeURIComponent(rulesMatch[1]))
      return true
    }

    const actauthMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/actauth$/)
    if (actauthMatch) {
      await handleActauthGet(res, decodeURIComponent(actauthMatch[1]))
      return true
    }

    return false
  }

  return { actauthConfigWithAbilities, handleActauthRoute }
}
