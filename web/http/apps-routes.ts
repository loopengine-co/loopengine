// Workspace Apps (MCP directory, OAuth sign-in, per-agent tool selection):
//   GET/POST/DELETE /config/apps*
//   GET             /agents/:name/apps
//   GET/PUT/DELETE  /agents/:name/apps/:app
import { readFileSync, rmSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  McpAppCollisionError,
  McpAppManifestError,
  McpAppNotInstalledError,
  configureAgentMcpTools,
  installAgentMcpApp,
  listAgentMcpApps,
  removeAgentMcpApp,
} from '#core/mcp/mcp-agent-apps.js'
import type { AgentModule } from '#core/discover-agents.js'
import { agentDir } from '#core/agent-env.js'
import { readAgentJobs, setAgentTools } from '#core/agent-jobs.js'
import { isMcpAuthError, listMcpServerTools, mcpAppLoadError } from '#core/mcp/mcp-runtime.js'
import { McpAppGenerationError, generateMcpApp, mcpAppNames } from '#core/mcp/mcp-app-generator.js'
import {
  AppToolsError,
  appCatalog,
  appServer,
  appTools,
  connectedApps,
  isConnectedApp,
  loadAppIcons,
  refreshAppTools,
  setAppDefault,
  type AgentAppTools,
} from '#core/mcp/mcp-apps.js'
import {
  McpServerInputError,
  ownMcpServer,
  removeSavedMcpServer,
  saveMcpServer,
  savedMcpServers,
  searchMcpServers,
  type McpDirectoryServer,
} from '#core/mcp/mcp-directory.js'
import {
  McpSignInError,
  finishMcpSignIn,
  mcpOAuthEnvName,
  mcpSignInSupport,
  startMcpSignIn,
} from '#core/mcp/mcp-oauth.js'
import {
  WorkspaceMcpAppError,
  addWorkspaceMcpApp,
  listWorkspaceMcpApps,
  removeWorkspaceMcpApp,
} from '#core/mcp/mcp-store.js'
import { setEnvVar, unsetEnvVar } from '../env-admin.js'
import { pickInterviewModel, type InterviewAgentSource } from '../interview-admin.js'
import {
  errorMessage,
  isDecision,
  queryParams,
  requireAgent,
  requireSecretsProtected,
  sendJson,
  type ReadJsonBodyFn,
} from './respond.js'
import { appManifestPath } from '#core/mcp/app-files.js'

export type SavedServerView = { id: string; title: string; description: string; url: string; header?: string }

export interface AppsRoutesDeps {
  listAgents: () => string[]
  getEntry: (name: string) => AgentModule | undefined
  interviewAgents: () => InterviewAgentSource[]
  agentAppTools: (appName: string) => AgentAppTools
  agentToolNames: (agent: string) => Promise<string[]>
  /** @deprecated Legacy multi-workflow tool freeze; kept optional for backwards compatibility with older project hosts and no longer called on manual tool changes. */
  keepWorkflowTools?: (agent: string, before: string[]) => Promise<string[]>
  requestBaseUrl: (req: IncomingMessage) => string
  secretsProtected: boolean
  readJsonBody: ReadJsonBodyFn
}

export function createAppsRoutes(deps: AppsRoutesDeps) {
  function describeApps(): {
    apps: ReturnType<typeof appCatalog>
    connected: ReturnType<typeof connectedApps>
    saved: SavedServerView[]
    canConnect: boolean
  } {
    const agentApps: Record<string, string[]> = {}
    for (const name of deps.listAgents()) {
      try {
        agentApps[name] = listAgentMcpApps(name).map((a) => a.name)
      } catch {}
    }
    const connected = connectedApps(listWorkspaceMcpApps(), agentApps, (name) => process.env[name])
    const saved = savedMcpServers().map((s) => ({
      id: s.id,
      title: s.title,
      description: s.description,
      url: s.url,
      ...(s.auth?.header ? { header: s.auth.header } : {}),
    }))
    return { apps: appCatalog(connected), connected, saved, canConnect: deps.secretsProtected }
  }

  async function appSignInUrl(server: McpDirectoryServer, oauthEnv: string, consoleBase: string): Promise<string> {
    const support = await mcpSignInSupport(server.url)
    if (!support.ok) {
      throw new McpAppGenerationError(
        support.reason === 'no-registration'
          ? `${server.title} needs an API key: its sign-in only works for apps registered with ${server.title} by hand.`
          : `${server.title} doesn't offer a sign-in. Connect it with an API key.`,
      )
    }
    const { authorizeUrl } = await startMcpSignIn({
      serverUrl: server.url,
      envName: oauthEnv,
      appId: server.id,
      appTitle: server.title,
      redirectUrl: `${consoleBase}/config/apps/oauth/callback`,
      discovery: support.discovery,
    })
    return authorizeUrl
  }

  async function connectAppServer(
    server: McpDirectoryServer,
    key: string,
    consoleBase?: string,
    method?: 'signin',
  ): Promise<{ connectedAppName: string } | { signIn: string }> {
    const oauthEnv = mcpOAuthEnvName(mcpAppNames(server).prefix)
    if (method === 'signin') {
      if (!consoleBase) throw new McpSignInError("Signing in needs the console's address.")
      if (process.env[oauthEnv] !== undefined) await unsetEnvVar(oauthEnv)
      return { signIn: await appSignInUrl(server, oauthEnv, consoleBase) }
    }
    let picked: ReturnType<typeof pickInterviewModel>
    try {
      picked = pickInterviewModel(deps.interviewAgents())
    } catch {
      picked = undefined
    }
    const signedIn = !key && process.env[oauthEnv] !== undefined
    let generated: Awaited<ReturnType<typeof generateMcpApp>>
    try {
      generated = await generateMcpApp({
        server,
        ...(key ? { key } : { signedIn }),
        workflow: { name: `${server.title} for this workspace`, summary: `Everyday work with ${server.title}`, steps: [] },
        ...(picked ? { modelCall: picked.modelCall } : {}),
      })
    } catch (err) {
      if (key || !consoleBase || !(err instanceof McpAppGenerationError) || !err.needsAuth) throw err
      if (signedIn) await unsetEnvVar(oauthEnv)
      return { signIn: await appSignInUrl(server, oauthEnv, consoleBase) }
    }
    try {
      addWorkspaceMcpApp(generated.dir, `mcp:${server.url}`)
    } finally {
      rmSync(generated.dir, { recursive: true, force: true })
    }
    if (key && generated.keyEnv) await setEnvVar(generated.keyEnv, key)
    return { connectedAppName: generated.name }
  }

  async function appConnectOptions(server: McpDirectoryServer): Promise<{ signIn: boolean; open: boolean }> {
    const within = <T>(p: Promise<T>, fallback: T) =>
      Promise.race([p.catch(() => fallback), new Promise<T>((resolve) => setTimeout(() => resolve(fallback), 12_000))])
    const [support, open] = await Promise.all([
      within(mcpSignInSupport(server.url), { ok: false as const, reason: 'none' as const }),
      within(
        listMcpServerTools(
          {
            url: server.url,
            ...(server.headers ? { headers: server.headers } : {}),
            ...(server.transport === 'sse' ? { transport: 'sse' as const } : {}),
            auth: { type: 'none' },
          },
          { get: () => undefined, require: (n) => { throw new Error(`${n} is not set`) } },
        ).then((tools) => tools.length > 0),
        false,
      ),
    ])
    return { signIn: support.ok, open }
  }

  function consoleBaseUrl(req: IncomingMessage): string {
    return (process.env.LOOPENGINE_PUBLIC_URL?.trim() || deps.requestBaseUrl(req)).replace(/\/+$/, '')
  }

  function handleAgentAppsList(res: ServerResponse, agent: string): void {
    if (!requireAgent(res, deps.getEntry, agent, { noStore: true })) return
    const dir = agentDir(agent)
    const apps = listAgentMcpApps(agent).map((a) => {
      const mcpError = mcpAppLoadError(dir, a.name)
      return {
        name: a.name,
        version: a.version,
        tools: a.mcp?.tools.map((t) => t.name) ?? [],
        ...(mcpError ? { mcpError } : {}),
      }
    })
    sendJson(res, 200, { apps }, { noStore: true })
  }

  async function handleAgentApp(req: IncomingMessage, res: ServerResponse, agent: string, appName: string): Promise<void> {
    const json = (status: number, body: unknown) => sendJson(res, status, body, { noStore: true })
    try {
      if (!requireAgent(res, deps.getEntry, agent, { noStore: true })) return
      if (req.method === 'DELETE') {
        if (!requireSecretsProtected(res, deps.secretsProtected, "Changing an agent's tools needs LOOPENGINE_ADMIN_AUTH set first.", { noStore: true })) return
        removeAgentMcpApp(agent, appName)
        return json(200, { ok: true, removed: appName })
      }
      const app = describeApps().connected.find((c) => c.appName === appName)
      if (!app) return json(400, { error: "That app isn't connected." })
      const dir = app.spec.replace(/^file:/, '')
      const envValue = (name: string) => process.env[name]
      const view = async () => {
        const mine = deps.agentAppTools(appName)[agent]
        const all = await appTools(app.spec, envValue, {})
        return {
          app: { title: app.title, appName },
          installed: Boolean(mine),
          tools: all.map((t) => {
            const chosen = mine?.find((m) => m.remote === t.remote)
            return {
              remote: t.remote,
              name: t.name,
              description: t.description,
              ...(t.readOnly !== undefined ? { readOnly: t.readOnly } : {}),
              ...(t.destructive ? { destructive: true } : {}),
              default: t.decision,
              selected: mine ? Boolean(chosen) : true,
              decision: chosen?.decision ?? t.decision,
            }
          }),
        }
      }
      if (req.method === 'GET') return json(200, await view())
      if (req.method !== 'PUT') return json(404, { error: 'not found' })
      if (!requireSecretsProtected(res, deps.secretsProtected, "Changing an agent's tools needs LOOPENGINE_ADMIN_AUTH set first.", { noStore: true })) return
      const body = await deps.readJsonBody(req)
      const choice =
        body.all === true
          ? (await appTools(app.spec, envValue, {})).map((t) => ({ remote: t.remote, decision: t.decision }))
          : (Array.isArray(body.tools) ? body.tools : []).flatMap((t: unknown) => {
              const e = (t ?? {}) as { remote?: unknown; decision?: unknown }
              return typeof e.remote === 'string' && isDecision(e.decision) ? [{ remote: e.remote, decision: e.decision }] : []
            })
      if (!choice.length) return json(400, { error: 'Choose at least one tool, or remove the app from the agent instead.' })
      const saved = (): string[] => {
        try {
          return (JSON.parse(readFileSync(appManifestPath(dir), 'utf8')) as { mcp?: { tools?: string[] } }).mcp?.tools ?? []
        } catch {
          return []
        }
      }
      if (choice.some((c) => !saved().includes(c.remote))) await refreshAppTools(app.spec, envValue).catch(() => undefined)
      const listed = saved()
      const usable = choice.filter((c) => listed.includes(c.remote))
      if (!usable.length) {
        return json(400, { error: `${app.title}'s tools couldn't be read from its server just now: try again, or Check for new tools on the Apps page.` })
      }
      if (deps.agentAppTools(appName)[agent]) configureAgentMcpTools(agent, appName, dir, usable)
      else {
        await installAgentMcpApp(agent, app.spec, {
          mcpTools: usable.map((c) => c.remote),
          mcpDecisions: Object.fromEntries(usable.map((c) => [c.remote, c.decision])),
        })
      }
      // Clear any stale per-job `allowed_tools` freeze (e.g. written by legacy
      // `keepWorkflowTools`) so every tool the operator just chose is actually offered.
      const dirForAgent = agentDir(agent)
      for (const job of readAgentJobs(dirForAgent)) {
        if (job.allowedTools !== undefined) {
          try {
            setAgentTools(dirForAgent, job.id, null)
          } catch {}
        }
      }
      return json(200, await view())
    } catch (err) {
      const message = errorMessage(err)
      if (err instanceof McpAppNotInstalledError) return json(404, { error: message })
      if (err instanceof McpAppManifestError || err instanceof McpAppCollisionError || err instanceof AppToolsError) return json(400, { error: message })
      console.error('[loopengine] agent app failed:', err)
      return json(502, { error: message })
    }
  }

  async function handleApps(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
    const json = (status: number, body: unknown) => sendJson(res, status, body, { noStore: true })
    try {
      if (pathname === '/config/apps' && req.method === 'GET') {
        await Promise.race([loadAppIcons(), new Promise((resolve) => setTimeout(resolve, 2500))])
        return json(200, describeApps())
      }
      if (pathname === '/config/apps/connect-options' && req.method === 'GET') {
        const id = queryParams(req).get('id') ?? ''
        const server = id ? await appServer(id) : undefined
        if (!server) return json(400, { error: 'No such app.' })
        return json(200, { title: server.title, ...(await appConnectOptions(server)) })
      }
      if (pathname === '/config/apps/search' && req.method === 'GET') {
        const q = queryParams(req).get('q')?.trim() ?? ''
        if (q.length < 2) return json(400, { error: 'Type at least two letters.' })
        return json(200, { servers: await searchMcpServers(q, 15) })
      }
      if (pathname === '/config/apps/connect' && req.method === 'POST') {
        if (!requireSecretsProtected(res, deps.secretsProtected, 'Connecting an app saves its key on this server, so it needs LOOPENGINE_ADMIN_AUTH set first.', { noStore: true })) return
        const body = await deps.readJsonBody(req)
        const id = typeof body.id === 'string' ? body.id.trim() : ''
        const key = typeof body.key === 'string' ? body.key.trim() : ''
        const server = id ? await appServer(id) : undefined
        if (!server) return json(400, { error: 'No such app.' })
        const result = await connectAppServer(server, key, body.method === 'none' ? undefined : consoleBaseUrl(req), body.method === 'signin' ? 'signin' : undefined)
        return json(200, { ...describeApps(), ...result })
      }
      if (pathname === '/config/apps/oauth/callback' && req.method === 'GET') {
        const params = queryParams(req)
        const back = (query: Record<string, string>) => {
          res.writeHead(302, { location: `/config?${new URLSearchParams({ section: 'apps', ...query })}`, 'cache-control': 'no-store' }).end()
        }
        if (!deps.secretsProtected) return back({ signin_error: 'Connecting an app needs LOOPENGINE_ADMIN_AUTH set first.' })
        const error = params.get('error')
        if (error) {
          return back({ signin_error: error === 'access_denied' ? 'The sign-in was cancelled.' : `The app said: ${params.get('error_description') || error}` })
        }
        try {
          const { appId } = await finishMcpSignIn(params.get('state') ?? '', params.get('code') ?? '')
          return back({ signed_in: appId })
        } catch (err) {
          return back({ signin_error: errorMessage(err) })
        }
      }
      if (pathname === '/config/apps/servers' && req.method === 'POST') {
        if (!requireSecretsProtected(res, deps.secretsProtected, 'Connecting an app saves its key on this server, so it needs LOOPENGINE_ADMIN_AUTH set first.', { noStore: true })) return
        const body = await deps.readJsonBody(req)
        const server = ownMcpServer(body)
        if (describeApps().connected.some((c) => c.url === server.url)) return json(400, { error: `${server.url} is already connected.` })
        const key = body.method === 'key' && typeof body.key === 'string' ? body.key.trim() : ''
        if (body.method === 'key' && !key) return json(400, { error: 'Paste the API key, or choose another way it connects.' })
        const result = await connectAppServer(server, key, body.method === 'none' ? undefined : consoleBaseUrl(req), body.method === 'signin' ? 'signin' : undefined)
        saveMcpServer(server)
        return json(200, { ...describeApps(), ...result })
      }
      if (pathname === '/config/apps/servers' && req.method === 'DELETE') {
        if (!requireSecretsProtected(res, deps.secretsProtected, 'Removing a server needs LOOPENGINE_ADMIN_AUTH set first.', { noStore: true })) return
        const id = queryParams(req).get('id') ?? ''
        const server = savedMcpServers().find((s) => s.id === id)
        if (!server) return json(400, { error: "There's no saved server with that id." })
        if (describeApps().connected.some((c) => c.url === server.url)) return json(400, { error: `Disconnect ${server.title} first.` })
        removeSavedMcpServer(id)
        return json(200, describeApps())
      }
      if (pathname === '/config/apps/tools' || pathname === '/config/apps/refresh') {
        const params = queryParams(req)
        const body = req.method === 'POST' ? await deps.readJsonBody(req) : {}
        // `ability` is the older name, from pages loaded before the rename.
        const appName = String(req.method === 'POST' ? body.appName ?? body.ability ?? '' : params.get('appName') ?? params.get('ability') ?? '')
        const app = listWorkspaceMcpApps().find((a) => a.name === appName && isConnectedApp(a))
        if (!app) return json(400, { error: "That app isn't connected." })
        const envValue = (name: string) => process.env[name]
        const list = async (fresh = false) => appTools(app.spec, envValue, deps.agentAppTools(app.name), { fresh })
        if (req.method === 'GET') return json(200, { tools: await list(params.get('fresh') === '1') })
        if (req.method !== 'POST') return json(404, { error: 'not found' })
        if (!requireSecretsProtected(res, deps.secretsProtected, 'Changing an app needs LOOPENGINE_ADMIN_AUTH set first.', { noStore: true })) return
        if (pathname === '/config/apps/refresh') {
          const changed = await refreshAppTools(app.spec, envValue)
          return json(200, { tools: await list(), ...changed, ...describeApps() })
        }
        const tool = typeof body.tool === 'string' ? body.tool : ''
        const decision = isDecision(body.decision) ? body.decision : undefined
        if (!tool || !decision) return json(400, { error: 'tool and decision are required' })
        setAppDefault(app.spec, tool, decision)
        return json(200, { tools: await list() })
      }
      if (pathname === '/config/apps/connect' && req.method === 'DELETE') {
        if (!requireSecretsProtected(res, deps.secretsProtected, 'Disconnecting an app needs LOOPENGINE_ADMIN_AUTH set first.', { noStore: true })) return
        const appName = queryParams(req).get('appName') ?? queryParams(req).get('ability') ?? ''
        const found = listWorkspaceMcpApps().find((a) => a.name === appName && isConnectedApp(a))
        if (!found) return json(400, { error: "That app isn't connected." })
        const oauthEnv = describeApps().connected.find((c) => c.appName === found.name)?.oauthEnv
        removeWorkspaceMcpApp(found.name)
        if (oauthEnv) await unsetEnvVar(oauthEnv)
        return json(200, describeApps())
      }
      return json(404, { error: 'not found' })
    } catch (err) {
      const message = errorMessage(err)
      if (
        err instanceof McpAppGenerationError ||
        err instanceof WorkspaceMcpAppError ||
        err instanceof AppToolsError ||
        err instanceof McpServerInputError ||
        err instanceof McpSignInError
      ) {
        return json(400, { error: message })
      }
      if (isMcpAuthError(err)) return json(400, { error: 'The app turned down its saved key; reconnect it with a new one.' })
      console.error('[loopengine] apps failed:', err)
      return json(502, { error: message })
    }
  }

  return { describeApps, connectAppServer, appSignInUrl, appConnectOptions, consoleBaseUrl, handleAgentAppsList, handleAgentApp, handleApps }
}
