// Gateway tools (Composio) and HTTP tool builder admin routes:
//   GET    /composio/connections
//   GET    /composio/tools
//   POST   /config/gateways/composio/connect
//   POST   /config/gateways/composio/disconnect
//   GET    /agents/:name/gateway-tools
//   POST   /agents/:name/gateway-tools
//   DELETE /agents/:name/gateway-tools/:source
//   DELETE /agents/:name/gateway-tools/:source/:slug
//   POST   /agents/:name/tools/http
//   GET    /agents/:name/tools/http/:tool
//   PUT    /agents/:name/tools/http/:tool
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Decision } from 'actauth'
import type { AgentConfig, ToolDefinition } from '#core/agent-config.js'
import type { AgentModule } from '#core/discover-agents.js'
import {
  GATEWAY_PROVIDER_IDS,
  GatewayToolExistsError,
  GatewayToolNotFoundError,
  addGatewayTool,
  describeGatewayTools,
  isGatewayProviderId,
  listGatewayConnections,
  listGatewayTools,
  removeGatewayTool,
  removeGatewayToolSlug,
  type GatewayProviderId,
  type GatewayToolDecision,
  type GatewayToolEntry,
} from '#core/gateways/index.js'
import { loadDefaultTools } from '#core/run-agent.js'
import { checkKeyName, checkSites, getKeyInfo, saveKeyInfo } from '#core/security/workspace-keys.js'
import { addActauthRule } from '../actauth-admin.js'
import { EnvVarNameError, setEnvVar } from '../env-admin.js'
import { GatewayKeyError, connectGateway, describeGateways, disconnectGateway } from '../global-config.js'
import {
  HttpToolExistsError,
  HttpToolIndexShapeError,
  HttpToolNameError,
  HttpToolNotEditableError,
  HttpToolNotFoundError,
  createHttpTool,
  extractHttpToolEnvVars,
  readHttpToolSpec,
  updateHttpTool,
  type HttpToolSpec,
} from '../http-tool-admin.js'
import {
  describeTool,
  errorMessage,
  isDecision,
  queryParams,
  requireAgent,
  requireSecretsProtected,
  sendError,
  sendJson,
  type ReadJsonBodyFn,
} from './respond.js'

export interface ToolsAdminRoutesDeps {
  getEntry: (name: string) => AgentModule | undefined
  updateAgent: (name: string, patch: { config?: Partial<AgentConfig> }) => void
  secretsProtected: boolean
  readJsonBody: ReadJsonBodyFn
}

export function parseGatewayToolEntry(
  body: Record<string, unknown>,
): { ok: true; value: GatewayToolEntry } | { ok: false; error: string } {
  if (!isGatewayProviderId(body.provider)) {
    return {
      ok: false,
      error: `unsupported provider '${String(body.provider)}' — supported: ${GATEWAY_PROVIDER_IDS.join(', ')}`,
    }
  }
  if (typeof body.name !== 'string' || !body.name) return { ok: false, error: 'name is required' }
  if (!Array.isArray(body.slugs) || body.slugs.length === 0 || !body.slugs.every((s) => typeof s === 'string' && s)) {
    return { ok: false, error: 'slugs must be a non-empty array of strings' }
  }
  const toolkit = typeof body.toolkit === 'string' && body.toolkit.trim() ? body.toolkit.trim() : undefined
  const connectionId = typeof body.connectionId === 'string' && body.connectionId.trim() ? body.connectionId.trim() : undefined
  return {
    ok: true,
    value: {
      provider: body.provider,
      name: body.name,
      slugs: body.slugs as string[],
      ...(toolkit ? { toolkit } : {}),
      ...(connectionId ? { connectionId } : {}),
    },
  }
}

export function isGatewayToolDecision(value: unknown): value is GatewayToolDecision {
  return isDecision(value) || value === 'auto'
}

export function parseHttpToolBody(
  body: Record<string, unknown>,
): { ok: true; value: HttpToolSpec; decision?: Decision } | { ok: false; error: string } {
  if (typeof body.name !== 'string' || !body.name) return { ok: false, error: 'name is required' }
  if (typeof body.description !== 'string' || !body.description) return { ok: false, error: 'description is required' }
  if (!Array.isArray(body.fields) || !body.fields.every((f) => f && typeof f === 'object')) {
    return { ok: false, error: 'fields must be an array' }
  }
  const fields = body.fields as Record<string, unknown>[]
  for (const f of fields) {
    if (typeof f.name !== 'string' || !f.name) return { ok: false, error: 'every field needs a name' }
    if (f.type !== 'string' && f.type !== 'number' && f.type !== 'boolean') {
      return { ok: false, error: `field "${f.name}" has an invalid type` }
    }
  }
  const method = body.method
  if (method !== 'GET' && method !== 'POST' && method !== 'PUT' && method !== 'PATCH' && method !== 'DELETE') {
    return { ok: false, error: 'method must be one of GET, POST, PUT, PATCH, DELETE' }
  }
  if (typeof body.url !== 'string' || !body.url) return { ok: false, error: 'url is required' }
  if (
    !Array.isArray(body.headers) ||
    !body.headers.every(
      (h) => h && typeof h === 'object' && typeof (h as Record<string, unknown>).key === 'string' && typeof (h as Record<string, unknown>).value === 'string',
    )
  ) {
    return { ok: false, error: 'headers must be an array of {key, value} strings' }
  }
  if (body.responseJsonPath !== undefined && typeof body.responseJsonPath !== 'string') {
    return { ok: false, error: 'responseJsonPath must be a string' }
  }
  if (body.decision !== undefined && !isDecision(body.decision)) {
    return { ok: false, error: 'decision must be allow, ask, or deny' }
  }

  return {
    ok: true,
    value: {
      name: body.name,
      description: body.description,
      fields: fields as unknown as HttpToolSpec['fields'],
      method,
      url: body.url,
      headers: body.headers as HttpToolSpec['headers'],
      sendFieldsAsJsonBody: body.sendFieldsAsJsonBody === true,
      responseJsonPath: body.responseJsonPath as string | undefined,
      safe: body.safe === true,
    },
    decision: body.decision as Decision | undefined,
  }
}

function parseHttpToolSecrets(
  body: Record<string, unknown>,
  spec: HttpToolSpec,
): { ok: true; secrets: Record<string, string> } | { ok: false; error: string } {
  if (body.secrets === undefined) return { ok: true, secrets: {} }
  if (!body.secrets || typeof body.secrets !== 'object' || Array.isArray(body.secrets)) {
    return { ok: false, error: 'secrets must be an object mapping env var names to values' }
  }
  const referenced = new Set(extractHttpToolEnvVars(spec.headers))
  const secrets: Record<string, string> = {}
  for (const [key, raw] of Object.entries(body.secrets as Record<string, unknown>)) {
    if (typeof raw !== 'string') return { ok: false, error: `secret "${key}" must be a string` }
    const val = raw.trim()
    if (!val) continue
    if (!referenced.has(key)) {
      return { ok: false, error: `secret "${key}" is not referenced as {{${key}}} in this tool's headers` }
    }
    if (val.length > 4000) return { ok: false, error: `secret "${key}" is too long` }
    secrets[key] = val
  }
  return { ok: true, secrets }
}

function hostOfHttpToolUrl(url: string): string {
  try {
    return new URL(url.replace(/\{[a-zA-Z_][a-zA-Z0-9_]*\}/g, 'x')).hostname.toLowerCase()
  } catch {
    return ''
  }
}

async function saveHttpToolSecrets(spec: HttpToolSpec, secrets: Record<string, string>): Promise<void> {
  const entries = Object.entries(secrets)
  if (entries.length === 0) return
  const host = hostOfHttpToolUrl(spec.url)
  for (const [name, value] of entries) {
    await setEnvVar(name, value)
    // Best-effort site pinning so if this key is reused by Context sources,
    // it is already tied to this tool's host (skips localhost / model keys).
    if (host) {
      try {
        const keyName = checkKeyName(name)
        const sites = checkSites([host])
        const existing = getKeyInfo(keyName)?.sites ?? []
        saveKeyInfo(keyName, { sites: [...new Set([...existing, ...sites])] })
      } catch {
        // Non-public host (e.g. localhost) or reserved workspace key name — env var itself is saved.
      }
    }
  }
}

export function createToolsAdminRoutes(deps: ToolsAdminRoutesDeps) {
  async function handleToolSourcesGet(res: ServerResponse, agentName: string, force: boolean): Promise<void> {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    const sources = await describeGatewayTools(agentName, { force })
    sendJson(res, 200, { sources })
  }

  async function handleToolSourcesPost(req: IncomingMessage, res: ServerResponse, agentName: string): Promise<void> {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    const body = await deps.readJsonBody(req)
    const parsed = parseGatewayToolEntry(body)
    if (!parsed.ok) {
      sendJson(res, 400, { error: parsed.error })
      return
    }
    const decision = isGatewayToolDecision(body.decision) ? body.decision : undefined
    try {
      addGatewayTool(agentName, parsed.value, decision)
    } catch (err) {
      sendError(res, err instanceof GatewayToolExistsError ? 409 : 500, err)
      return
    }
    const sources = await describeGatewayTools(agentName)
    sendJson(res, 200, { sources })
  }

  function handleToolSourcesDelete(res: ServerResponse, agentName: string, sourceName: string): void {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    try {
      removeGatewayTool(agentName, sourceName)
    } catch (err) {
      sendError(res, err instanceof GatewayToolNotFoundError ? 404 : 500, err)
      return
    }
    sendJson(res, 200, { ok: true })
  }

  async function handleGatewayToolSlugDelete(res: ServerResponse, agentName: string, sourceName: string, slug: string): Promise<void> {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    try {
      removeGatewayToolSlug(agentName, sourceName, slug)
    } catch (err) {
      sendError(res, err instanceof GatewayToolNotFoundError ? 404 : 500, err)
      return
    }
    const sources = await describeGatewayTools(agentName)
    sendJson(res, 200, { sources })
  }

  async function handleHttpToolPost(req: IncomingMessage, res: ServerResponse, agentName: string): Promise<void> {
    if (!requireSecretsProtected(res, deps.secretsProtected, 'Creating an HTTP tool writes executable code on this server, so it needs LOOPENGINE_ADMIN_AUTH set first.')) return
    const entry = requireAgent(res, deps.getEntry, agentName)
    if (!entry) return
    const body = await deps.readJsonBody(req)
    const parsed = parseHttpToolBody(body)
    if (!parsed.ok) {
      sendJson(res, 400, { error: parsed.error })
      return
    }
    const parsedSecrets = parseHttpToolSecrets(body, parsed.value)
    if (!parsedSecrets.ok) {
      sendJson(res, 400, { error: parsedSecrets.error })
      return
    }
    const currentTools = entry.config.tools ?? (await loadDefaultTools(entry.config))

    let tool: ToolDefinition
    try {
      const result = await createHttpTool(agentName, parsed.value)
      tool = result.tool
    } catch (err) {
      const status = err instanceof HttpToolExistsError ? 409 : err instanceof HttpToolNameError || err instanceof HttpToolIndexShapeError ? 400 : 500
      sendError(res, status, err)
      return
    }

    try {
      await saveHttpToolSecrets(parsed.value, parsedSecrets.secrets)
    } catch (err) {
      sendError(res, err instanceof EnvVarNameError ? 400 : 500, err)
      return
    }

    deps.updateAgent(agentName, { config: { tools: [...currentTools, tool] } })

    if (parsed.decision) {
      try {
        addActauthRule(agentName, { name: `${parsed.value.name}-admin-created`, scope: '*/*', tool: parsed.value.name, decision: parsed.decision })
      } catch (err) {
        sendJson(res, 200, { tool: describeTool(tool), ruleWarning: errorMessage(err) })
        return
      }
    }

    sendJson(res, 200, { tool: describeTool(tool) })
  }

  function handleHttpToolGet(res: ServerResponse, agentName: string, toolName: string): void {
    if (!requireAgent(res, deps.getEntry, agentName)) return
    const spec = readHttpToolSpec(agentName, toolName)
    if (!spec) {
      sendJson(res, 404, {
        error: `No admin-created HTTP tool named '${toolName}' for '${agentName}' — hand-written tools aren't editable through this form.`,
      })
      return
    }
    const envStatus: Record<string, boolean> = {}
    for (const varName of extractHttpToolEnvVars(spec.headers ?? [])) {
      envStatus[varName] = Boolean(process.env[varName])
    }
    sendJson(res, 200, { ...spec, envStatus })
  }

  async function handleHttpToolPut(req: IncomingMessage, res: ServerResponse, agentName: string, toolName: string): Promise<void> {
    if (!requireSecretsProtected(res, deps.secretsProtected, 'Editing an HTTP tool writes executable code on this server, so it needs LOOPENGINE_ADMIN_AUTH set first.')) return
    const entry = requireAgent(res, deps.getEntry, agentName)
    if (!entry) return
    const body = await deps.readJsonBody(req)
    const parsed = parseHttpToolBody(body)
    if (!parsed.ok) {
      sendJson(res, 400, { error: parsed.error })
      return
    }
    const parsedSecrets = parseHttpToolSecrets(body, parsed.value)
    if (!parsedSecrets.ok) {
      sendJson(res, 400, { error: parsedSecrets.error })
      return
    }
    const currentTools = entry.config.tools ?? (await loadDefaultTools(entry.config))

    let tool: ToolDefinition
    try {
      const result = await updateHttpTool(agentName, toolName, parsed.value)
      tool = result.tool
    } catch (err) {
      const status =
        err instanceof HttpToolNotFoundError
          ? 404
          : err instanceof HttpToolNotEditableError
            ? 409
            : err instanceof HttpToolNameError || err instanceof HttpToolIndexShapeError
              ? 400
              : 500
      sendError(res, status, err)
      return
    }

    try {
      await saveHttpToolSecrets(parsed.value, parsedSecrets.secrets)
    } catch (err) {
      sendError(res, err instanceof EnvVarNameError ? 400 : 500, err)
      return
    }

    const nextTools = currentTools.map((t) => (t.name === toolName ? tool : t))
    deps.updateAgent(agentName, { config: { tools: nextTools } })
    sendJson(res, 200, { tool: describeTool(tool) })
  }

  async function handleGatewayConnections(res: ServerResponse, provider: GatewayProviderId): Promise<void> {
    try {
      const connections = await listGatewayConnections(provider)
      sendJson(res, 200, { connections })
    } catch (err) {
      sendError(res, 502, err)
    }
  }

  async function handleGatewayTools(res: ServerResponse, provider: GatewayProviderId, toolkit: string | undefined): Promise<void> {
    if (!toolkit) {
      sendJson(res, 400, { error: 'toolkit query parameter is required' })
      return
    }
    try {
      const tools = await listGatewayTools(provider, toolkit)
      sendJson(res, 200, { tools })
    } catch (err) {
      sendError(res, 502, err)
    }
  }

  async function handleGatewayConnect(req: IncomingMessage, res: ServerResponse, provider: GatewayProviderId): Promise<void> {
    if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to store gateway credentials without LOOPENGINE_ADMIN_AUTH configured: set it first, or add them in .env.')) return
    let body: Record<string, unknown>
    try {
      body = await deps.readJsonBody(req)
    } catch (err) {
      sendError(res, 400, err)
      return
    }
    try {
      await connectGateway(provider, body)
    } catch (err) {
      const status = err instanceof GatewayKeyError ? 400 : 502
      sendError(res, status, err)
      return
    }
    sendJson(res, 200, { ...(await describeGateways()), canConnect: deps.secretsProtected }, { noStore: true })
  }

  async function handleGatewayDisconnect(res: ServerResponse, provider: GatewayProviderId): Promise<void> {
    if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to disconnect a gateway without LOOPENGINE_ADMIN_AUTH configured.')) return
    try {
      await disconnectGateway(provider)
    } catch (err) {
      sendError(res, 502, err)
      return
    }
    sendJson(res, 200, { ...(await describeGateways()), canConnect: deps.secretsProtected }, { noStore: true })
  }

  async function handleComposioDisconnect(res: ServerResponse): Promise<void> {
    await handleGatewayDisconnect(res, 'composio')
  }

  async function handleToolsAdminRoute(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
    const gatewayConnectMatch = req.method === 'POST' && pathname.match(/^\/config\/gateways\/([^/]+)\/connect$/)
    if (gatewayConnectMatch) {
      const provider = decodeURIComponent(gatewayConnectMatch[1])
      if (!isGatewayProviderId(provider)) {
        sendJson(res, 404, { error: `unknown gateway provider '${provider}'` })
        return true
      }
      await handleGatewayConnect(req, res, provider)
      return true
    }
    const gatewayDisconnectMatch = req.method === 'POST' && pathname.match(/^\/config\/gateways\/([^/]+)\/disconnect$/)
    if (gatewayDisconnectMatch) {
      const provider = decodeURIComponent(gatewayDisconnectMatch[1])
      if (!isGatewayProviderId(provider)) {
        sendJson(res, 404, { error: `unknown gateway provider '${provider}'` })
        return true
      }
      await handleGatewayDisconnect(res, provider)
      return true
    }
    const gatewayConnMatch = req.method === 'GET' && pathname.match(/^\/gateways\/([^/]+)\/connections$/)
    if (gatewayConnMatch) {
      const provider = decodeURIComponent(gatewayConnMatch[1])
      if (!isGatewayProviderId(provider)) {
        sendJson(res, 404, { error: `unknown gateway provider '${provider}'` })
        return true
      }
      await handleGatewayConnections(res, provider)
      return true
    }
    const gatewayToolsMatch = req.method === 'GET' && pathname.match(/^\/gateways\/([^/]+)\/tools$/)
    if (gatewayToolsMatch) {
      const provider = decodeURIComponent(gatewayToolsMatch[1])
      if (!isGatewayProviderId(provider)) {
        sendJson(res, 404, { error: `unknown gateway provider '${provider}'` })
        return true
      }
      await handleGatewayTools(res, provider, queryParams(req).get('toolkit') ?? undefined)
      return true
    }
    if (req.method === 'GET' && pathname === '/composio/connections') {
      await handleGatewayConnections(res, 'composio')
      return true
    }
    if (req.method === 'GET' && pathname === '/composio/tools') {
      await handleGatewayTools(res, 'composio', queryParams(req).get('toolkit') ?? undefined)
      return true
    }

    const slugDeleteMatch = req.method === 'DELETE' && pathname.match(/^\/agents\/([^/]+)\/gateway-tools\/([^/]+)\/([^/]+)$/)
    if (slugDeleteMatch) {
      await handleGatewayToolSlugDelete(res, decodeURIComponent(slugDeleteMatch[1]), decodeURIComponent(slugDeleteMatch[2]), decodeURIComponent(slugDeleteMatch[3]))
      return true
    }

    const deleteMatch = req.method === 'DELETE' && pathname.match(/^\/agents\/([^/]+)\/gateway-tools\/([^/]+)$/)
    if (deleteMatch) {
      handleToolSourcesDelete(res, decodeURIComponent(deleteMatch[1]), decodeURIComponent(deleteMatch[2]))
      return true
    }

    const gatewayMatch = pathname.match(/^\/agents\/([^/]+)\/gateway-tools$/)
    if (gatewayMatch && req.method === 'GET') {
      const force = queryParams(req).get('refresh') === '1'
      await handleToolSourcesGet(res, decodeURIComponent(gatewayMatch[1]), force)
      return true
    }
    if (gatewayMatch && req.method === 'POST') {
      await handleToolSourcesPost(req, res, decodeURIComponent(gatewayMatch[1]))
      return true
    }

    const httpToolMatch = req.method === 'POST' && pathname.match(/^\/agents\/([^/]+)\/tools\/http$/)
    if (httpToolMatch) {
      await handleHttpToolPost(req, res, decodeURIComponent(httpToolMatch[1]))
      return true
    }

    const httpToolItemMatch = pathname.match(/^\/agents\/([^/]+)\/tools\/http\/([^/]+)$/)
    if (httpToolItemMatch && req.method === 'GET') {
      handleHttpToolGet(res, decodeURIComponent(httpToolItemMatch[1]), decodeURIComponent(httpToolItemMatch[2]))
      return true
    }
    if (httpToolItemMatch && req.method === 'PUT') {
      await handleHttpToolPut(req, res, decodeURIComponent(httpToolItemMatch[1]), decodeURIComponent(httpToolItemMatch[2]))
      return true
    }

    return false
  }

  return { handleComposioDisconnect, handleToolsAdminRoute }
}
