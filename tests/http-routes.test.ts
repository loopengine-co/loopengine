import { EventEmitter } from 'node:events'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { describe, expect, it } from 'vitest'
import {
  createActauthRoutes,
  createConfigRoutes,
  createNotifierRoutes,
  createSchedulesRoutes,
  createSkillsEnvRoutes,
  createToolsAdminRoutes,
  handleFilesRoute,
  isDecision,
  parseActauthRuleBody,
  parseGatewayToolEntry,
  parseHttpToolBody,
  sanitizeAttachmentFilename,
  storageSessionKey,
} from '../index.js'

function mockReq(method: string, url: string, headers: Record<string, string> = {}): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage
  req.method = method
  req.url = url
  req.headers = headers
  return req
}

function mockRes() {
  let status = 0
  let headers: Record<string, string> = {}
  let body = ''
  const res = {
    writableEnded: false,
    writeHead(s: number, h: Record<string, string> = {}) {
      status = s
      headers = h
      return res
    },
    end(chunk?: string) {
      if (chunk) body += chunk
      res.writableEnded = true
      return res
    },
  } as unknown as ServerResponse
  return {
    res,
    status: () => status,
    headers: () => headers,
    json: () => JSON.parse(body),
    text: () => body,
  }
}

describe('web/http shared helpers', () => {
  it('validates actauth decisions and builds storage session keys', () => {
    expect(isDecision('allow')).toBe(true)
    expect(isDecision('ask')).toBe(true)
    expect(isDecision('deny')).toBe(true)
    expect(isDecision('pending')).toBe(false)
    expect(isDecision('auto')).toBe(false)
    expect(storageSessionKey('bot', 's1', 'acme')).toMatch(/^acme:[^:]+:bot:s1$/)
    expect(sanitizeAttachmentFilename('../evil"\r\n;name.png')).toBe('evil____name.png')
  })

  it('validates actauth, gateway-tool, and http-tool payloads', () => {
    expect(parseActauthRuleBody({ scope: '*/*', tool: 'refund', decision: 'ask' }, true).ok).toBe(false)
    expect(parseActauthRuleBody({ name: 'r1', scope: '*/*', tool: 'refund', decision: 'ask' }, true)).toEqual({
      ok: true,
      value: { name: 'r1', scope: '*/*', tool: 'refund', decision: 'ask' },
    })
    expect(parseGatewayToolEntry({ provider: 'other', name: 'x', slugs: ['a'] }).ok).toBe(false)
    expect(parseGatewayToolEntry({ provider: 'composio', name: 'gmail', slugs: ['GMAIL_SEND'] }).ok).toBe(true)
    expect(parseHttpToolBody({ name: 't', description: 'd', fields: [], method: 'TRACE', url: 'https://x.test', headers: [] }).ok).toBe(false)
    expect(parseHttpToolBody({ name: 't', description: 'd', fields: [], method: 'POST', url: 'https://x.test', headers: [] }).ok).toBe(true)
  })
})

describe('web/http extracted route modules', () => {
  it('handleFilesRoute rejects path escapes, dotfiles, and unknown storage providers', async () => {
    const r1 = mockRes()
    expect(await handleFilesRoute(mockReq('GET', '/local-file?path=../../etc/passwd'), r1.res, '/local-file')).toBe(true)
    expect(r1.status()).toBe(403)

    const r2 = mockRes()
    expect(await handleFilesRoute(mockReq('GET', '/local-file?path=.gitignore'), r2.res, '/local-file')).toBe(true)
    expect(r2.status()).toBe(403)

    const r3 = mockRes()
    expect(await handleFilesRoute(mockReq('GET', '/storage-redirect?provider=nope&bucket=b&object=o'), r3.res, '/storage-redirect')).toBe(true)
    expect(r3.status()).toBe(400)

    const r4 = mockRes()
    expect(await handleFilesRoute(mockReq('GET', '/unrelated'), r4.res, '/unrelated')).toBe(false)
  })

  it('route modules return 404 for unknown agents and 403 when admin auth is missing', async () => {
    const missing = () => undefined
    const readJson = async () => ({})

    const actauth = createActauthRoutes({ getEntry: missing, connectedAppTitles: () => new Map(), readJsonBody: readJson })
    const r1 = mockRes()
    expect(await actauth.handleActauthRoute(mockReq('GET', '/agents/ghost/actauth'), r1.res, '/agents/ghost/actauth')).toBe(true)
    expect(r1.status()).toBe(404)

    const tools = createToolsAdminRoutes({ getEntry: missing, updateAgent: () => {}, secretsProtected: false, readJsonBody: readJson })
    const r2 = mockRes()
    expect(await tools.handleToolsAdminRoute(mockReq('POST', '/agents/ghost/tools/http'), r2.res, '/agents/ghost/tools/http')).toBe(true)
    expect(r2.status()).toBe(403)

    const skillsEnv = createSkillsEnvRoutes({ getEntry: missing, secretsProtected: false, readJsonBody: readJson })
    const r3 = mockRes()
    expect(await skillsEnv.handleSkillsEnvRoute(mockReq('PUT', '/agents/ghost/env/FOO'), r3.res, '/agents/ghost/env/FOO')).toBe(true)
    expect(r3.status()).toBe(403)

    const notifier = createNotifierRoutes({ getEntry: missing, secretsProtected: false, readJsonBody: readJson })
    const r4 = mockRes()
    expect(await notifier.handleNotifierRoute(mockReq('PUT', '/agents/ghost/notifier'), r4.res, '/agents/ghost/notifier')).toBe(true)
    expect(r4.status()).toBe(403)

    const schedules = createSchedulesRoutes({ getEntry: missing, tickScheduler: () => {}, readJsonBody: readJson })
    const r5 = mockRes()
    expect(await schedules.handleSchedulesRoute(mockReq('GET', '/agents/ghost/schedules'), r5.res, '/agents/ghost/schedules')).toBe(true)
    expect(r5.status()).toBe(404)

    const config = createConfigRoutes({
      listAgents: () => [],
      getEntry: missing,
      adminAuth: false,
      secretsProtected: false,
      exitOnCodeChange: false,
      exitIfCodeChanged: () => {},
      callerRole: () => 'owner',
      changedBy: () => 'test',
      isBusy: () => false,
      notePolicies: () => undefined,
      readJsonBody: readJson,
    })
    const r6 = mockRes()
    expect(await config.handleConfigRoute(mockReq('PUT', '/config/policies'), r6.res, '/config/policies')).toBe(true)
    expect(r6.status()).toBe(403)
    const r7 = mockRes()
    expect(await config.handleConfigRoute(mockReq('GET', '/config/apps'), r7.res, '/config/apps')).toBe(false)
  })
})
