// HTTP routes for per-agent Sandboxed Code Execution (`system_execute_code`):
// - GET /agents/:name/code-execution   Current config, effective ActAuth permission, and host sandbox capabilities
// - PUT /agents/:name/code-execution   Update config in agents/<name>/index.ts (+ optional ActAuth rule sync)
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Decision } from 'actauth'
import type { AgentCodeExecutionConfig, AgentConfig, CodeExecutionLanguage } from '../../core/agent-config.js'
import {
  clampCodeTimeoutMs,
  detectSandboxCapabilities,
  resolveCodeExecutionConfig,
} from '../../core/security/code-sandbox.js'
import { addActauthRule, readActauthConfig, updateActauthRule } from '../actauth-admin.js'
import { AgentEditNotSupportedError, AgentFileNotFoundError, editAgentFile } from '../agent-file-admin.js'
import { sendJson, type ReadJsonBodyFn } from './respond.js'

export interface CodeExecutionRoutesDeps {
  readJsonBody: ReadJsonBodyFn
  getEntry: (name: string) => { config: AgentConfig } | undefined
  updateAgent: (name: string, patch: { config: Partial<AgentConfig> }) => void
}

export interface CodeExecutionRoutes {
  handle(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean>
}

const VALID_DECISIONS = new Set<Decision>(['allow', 'ask', 'deny'])
const RULE_NAME = 'code-execution-sandbox'

function permissionOf(agentName: string): { decision: Decision; ruleName?: string } {
  const cfg = readActauthConfig(agentName)
  const hit = cfg.rules.find((r) => r.tool === 'system_execute_code')
  if (hit && VALID_DECISIONS.has(hit.decision)) {
    return { decision: hit.decision, ruleName: hit.name }
  }
  return { decision: cfg.defaultDecision }
}

function syncPermissionRule(agentName: string, decision: Decision): void {
  const cfg = readActauthConfig(agentName)
  const existing = cfg.rules.find((r) => r.tool === 'system_execute_code')
  if (existing) {
    updateActauthRule(agentName, existing.name, {
      scope: existing.scope || '*/*',
      tool: 'system_execute_code',
      decision,
      ...(existing.when ? { when: existing.when } : {}),
    })
  } else {
    addActauthRule(agentName, {
      name: RULE_NAME,
      scope: '*/*',
      tool: 'system_execute_code',
      decision,
    })
  }
}

export function createCodeExecutionRoutes(deps: CodeExecutionRoutesDeps): CodeExecutionRoutes {
  const noStore = { noStore: true }

  const payload = (agentName: string, config: AgentConfig) => {
    const resolved = resolveCodeExecutionConfig(config)
    const caps = detectSandboxCapabilities()
    const perm = permissionOf(agentName)
    return {
      agent: agentName,
      config: resolved,
      permission: perm.decision,
      sandbox: {
        mode: caps.modeEnv,
        platform: caps.platform,
        bwrap: caps.bwrap,
        seatbelt: caps.seatbelt,
        docker: caps.docker,
        pythonAvailable: Boolean(caps.backendFor.python),
        javascriptAvailable: Boolean(caps.backendFor.javascript),
        backendFor: caps.backendFor,
        summary: caps.summary,
      },
    }
  }

  return {
    async handle(req, res, pathname): Promise<boolean> {
      const m = pathname.match(/^\/agents\/([^/]+)\/code-execution$/)
      if (!m) return false
      const agentName = decodeURIComponent(m[1]!)
      const entry = deps.getEntry(agentName)
      if (!entry) {
        sendJson(res, 404, { error: `Agent "${agentName}" not found` }, noStore)
        return true
      }

      if (req.method === 'GET') {
        sendJson(res, 200, payload(agentName, entry.config), noStore)
        return true
      }

      if (req.method === 'PUT') {
        try {
          const body = await deps.readJsonBody(req)
          const current = resolveCodeExecutionConfig(entry.config)
          const enabled = typeof body.enabled === 'boolean' ? body.enabled : current.enabled
          const rawLangs = Array.isArray(body.languages)
            ? body.languages.filter((l): l is CodeExecutionLanguage => l === 'python' || l === 'javascript')
            : current.languages
          const languages = rawLangs.length ? ([...new Set(rawLangs)] as CodeExecutionLanguage[]) : current.languages
          const timeoutMs =
            body.timeoutMs !== undefined
              ? clampCodeTimeoutMs(body.timeoutMs)
              : body.timeoutSec !== undefined
                ? clampCodeTimeoutMs(Number(body.timeoutSec) * 1000)
                : current.timeoutMs
          const allowTools =
            typeof body.allowTools === 'boolean'
              ? body.allowTools
              : Array.isArray(body.allowTools)
                ? body.allowTools.filter((s): s is string => typeof s === 'string' && Boolean(s.trim())).map((s) => s.trim())
                : current.allowTools
          const maxToolCalls =
            body.maxToolCalls !== undefined && Number.isFinite(Number(body.maxToolCalls))
              ? Math.min(Math.max(Math.floor(Number(body.maxToolCalls)), 1), 100)
              : current.maxToolCalls

          const nextConfig: AgentCodeExecutionConfig = !enabled
            ? false
            : {
                enabled: true,
                languages,
                timeoutMs,
                allowTools,
                maxToolCalls,
                ...(current.dockerImage ? { dockerImage: current.dockerImage } : {}),
              }

          editAgentFile(agentName, { codeExecution: nextConfig })
          deps.updateAgent(agentName, { config: { codeExecution: nextConfig } })

          const requestedPerm = typeof body.permission === 'string' ? (body.permission.trim().toLowerCase() as Decision) : undefined
          if (enabled && requestedPerm && VALID_DECISIONS.has(requestedPerm)) {
            syncPermissionRule(agentName, requestedPerm)
          } else if (enabled) {
            // Ensure an explicit rule exists so default_decision:'deny' doesn't silently block newly enabled code execution.
            const curPerm = permissionOf(agentName)
            if (!curPerm.ruleName && curPerm.decision === 'deny') {
              syncPermissionRule(agentName, 'ask')
            }
          }

          const live = deps.getEntry(agentName)?.config ?? { ...entry.config, codeExecution: nextConfig }
          sendJson(res, 200, { ok: true, ...payload(agentName, live) }, noStore)
        } catch (err) {
          const status =
            err instanceof AgentEditNotSupportedError
              ? 400
              : err instanceof AgentFileNotFoundError
                ? 404
                : 500
          sendJson(res, status, { error: err instanceof Error ? err.message : String(err) }, noStore)
        }
        return true
      }

      return false
    },
  }
}
