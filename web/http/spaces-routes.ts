// HTTP routes for Workspace Spaces:
// - GET    /spaces                 List all spaces + agent -> space assignments
// - POST   /spaces                 Create a new space { name, description? }
// - PUT    /spaces/:id             Rename / update any space (including "default")
// - DELETE /spaces/:id             Delete a non-default space (moves its agents to "default")
// - PUT    /agents/:name/space     Move an agent to a space { space }
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  createSpace,
  deleteSpace,
  listAgentSpaces,
  readSpaces,
  renameSpace,
  setAgentSpace,
  SpaceError,
} from '../../core/spaces.js'
import { sendJson, type ReadJsonBodyFn } from './respond.js'

export interface SpacesRoutesDeps {
  readJsonBody: ReadJsonBodyFn
  getEntry?: (name: string) => unknown
}

export interface SpacesRoutes {
  handle(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean>
}

export function createSpacesRoutes(deps: SpacesRoutesDeps): SpacesRoutes {
  const noStore = { noStore: true }

  return {
    async handle(req, res, pathname): Promise<boolean> {
      if (pathname === '/spaces') {
        if (req.method === 'GET') {
          sendJson(res, 200, { spaces: readSpaces(), agentSpaces: listAgentSpaces() }, noStore)
          return true
        }
        if (req.method === 'POST') {
          try {
            const body = await deps.readJsonBody(req)
            const space = createSpace({
              name: typeof body.name === 'string' ? body.name : '',
              description: typeof body.description === 'string' ? body.description : undefined,
            })
            sendJson(res, 201, { ok: true, space, spaces: readSpaces() }, noStore)
          } catch (err) {
            const status = err instanceof SpaceError ? 400 : 500
            sendJson(res, status, { error: err instanceof Error ? err.message : String(err) }, noStore)
          }
          return true
        }
        return false
      }

      const spaceMatch = pathname.match(/^\/spaces\/([^/]+)$/)
      if (spaceMatch) {
        const id = decodeURIComponent(spaceMatch[1]!)
        if (req.method === 'PUT') {
          try {
            const body = await deps.readJsonBody(req)
            const space = renameSpace(id, {
              ...(body.name !== undefined ? { name: String(body.name) } : {}),
              ...(body.description !== undefined ? { description: String(body.description) } : {}),
            })
            sendJson(res, 200, { ok: true, space, spaces: readSpaces() }, noStore)
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err)
            const status = err instanceof SpaceError ? (/no such space/i.test(msg) ? 404 : 400) : 500
            sendJson(res, status, { error: msg }, noStore)
          }
          return true
        }
        if (req.method === 'DELETE') {
          try {
            deleteSpace(id)
            sendJson(res, 200, { ok: true, deleted: true, spaces: readSpaces(), agentSpaces: listAgentSpaces() }, noStore)
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err)
            const status = err instanceof SpaceError ? (/no such space/i.test(msg) ? 404 : 400) : 500
            sendJson(res, status, { error: msg }, noStore)
          }
          return true
        }
        return false
      }

      const agentSpaceMatch = pathname.match(/^\/agents\/([^/]+)\/space$/)
      if (agentSpaceMatch && req.method === 'PUT') {
        const agentName = decodeURIComponent(agentSpaceMatch[1]!)
        if (deps.getEntry && !deps.getEntry(agentName)) {
          sendJson(res, 404, { error: `Agent "${agentName}" not found` }, noStore)
          return true
        }
        try {
          const body = await deps.readJsonBody(req)
          const space = setAgentSpace(agentName, typeof body.space === 'string' ? body.space : '')
          sendJson(res, 200, { ok: true, agent: agentName, space, agentSpaces: listAgentSpaces() }, noStore)
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          const status = err instanceof SpaceError ? (/no such space/i.test(msg) ? 404 : 400) : 500
          sendJson(res, status, { error: msg }, noStore)
        }
        return true
      }

      return false
    },
  }
}
