// Shared HTTP response, guard, and tool-loading helpers used across
// LoopEngine's console/admin route modules (web/http/*.ts) and adapters/http.ts.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { basename } from 'node:path'
import type { AgentConfig, ToolDefinition } from '#core/agent-config.js'
import { agentDir } from '#core/agent-env.js'
import type { AgentModule } from '#core/discover-agents.js'
import { loadGatewayToolsFromDir } from '#core/gateway-tools.js'
import { loadDefaultTools, loadSubagentAsTools } from '#core/run-agent.js'

export type ReadJsonBodyFn = (req: IncomingMessage, maxBytes?: number) => Promise<Record<string, unknown>>
export type ReadLimitedJsonBodyFn = (req: IncomingMessage, maxBytes: number) => Promise<Record<string, unknown>>

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export function sendJson(res: ServerResponse, status: number, body: unknown, opts?: { noStore?: boolean }): void {
  const headers: Record<string, string> = opts?.noStore
    ? { 'content-type': 'application/json', 'cache-control': 'no-store' }
    : { 'content-type': 'application/json' }
  res.writeHead(status, headers).end(JSON.stringify(body))
}

export function sendError(res: ServerResponse, status: number, err: unknown, opts?: { noStore?: boolean }): void {
  sendJson(res, status, { error: errorMessage(err) }, opts)
}

export function sendHtml(res: ServerResponse, status: number, html: string, extraHeaders?: Record<string, string>): void {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...extraHeaders }).end(html)
}

export function queryParams(req: IncomingMessage): URLSearchParams {
  return new URL(req.url ?? '/', 'http://localhost').searchParams
}

export function requireAgent(
  res: ServerResponse,
  getEntry: (name: string) => AgentModule | undefined,
  agentName: string,
  opts?: { noStore?: boolean },
): AgentModule | undefined {
  const entry = getEntry(agentName)
  if (!entry) {
    sendJson(res, 404, { error: `unknown agent '${agentName}'` }, opts)
    return undefined
  }
  return entry
}

export function requireSecretsProtected(
  res: ServerResponse,
  secretsProtected: boolean,
  message: string,
  opts?: { noStore?: boolean },
): boolean {
  if (!secretsProtected) {
    sendJson(res, 403, { error: message }, opts)
    return false
  }
  return true
}

export function isDecision(value: unknown): value is 'allow' | 'ask' | 'deny' {
  return value === 'allow' || value === 'ask' || value === 'deny'
}

export function storageSessionKey(agent: string, rawSessionId: string, tenant = 'default'): string {
  const env = process.env.LOOPENGINE_ENV ?? 'production'
  return `${tenant}:${env}:${agent}:${rawSessionId}`
}

export function describeTool(t: { name: string; description: string; safe?: boolean; input_schema: Record<string, unknown> }) {
  return { name: t.name, description: t.description, safe: t.safe === true, input_schema: t.input_schema }
}

export async function loadAllAgentTools(config: AgentConfig): Promise<{
  localTools: ToolDefinition[]
  agentAsTools: ToolDefinition[]
  gatewayTools: ToolDefinition[]
  all: ToolDefinition[]
}> {
  const localTools = config.tools ?? (await loadDefaultTools(config))
  const agentAsTools = await loadSubagentAsTools(config)
  const gatewayTools = await loadGatewayToolsFromDir(agentDir(config.name))
  return { localTools, agentAsTools, gatewayTools, all: [...localTools, ...agentAsTools, ...gatewayTools] }
}

export function sanitizeAttachmentFilename(raw: string): string {
  return basename(raw).replace(/["\\\r\n;]/g, '_').replace(/[^\x20-\x7e]/g, '_') || 'download'
}
