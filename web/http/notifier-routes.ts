// Messaging / Notifier admin routes:
//   GET        /agents/:name/notifier/identities
//   GET/PUT/DEL /agents/:name/notifier
//   POST       /agents/:name/notifier/test
//   PUT        /agents/:name/notifier/primary
//   PUT        /agents/:name/notifier/approvers
//   GET        /agents/:name/notifier/telegram-people
//   GET/POST   /agents/:name/notifier/telegram-webhook
//   GET        /agents/:name/notifier/slack-members
//   POST       /agents/:name/notifier/slack-channels
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AgentModule } from '#core/discover-agents.js'
import { NotifierFileError } from '#core/notifiers/notifier-file.js'
import {
  agentMessagingIdentities,
  agentTelegramWebhookInfo,
  describeAgentNotifier,
  listAgentSlackChannels,
  listAgentSlackMembers,
  listAgentTelegramPeople,
  removeAgentNotifier,
  saveAgentNotifier,
  setAgentApprovers,
  setAgentPrimaryNotifier,
  setupAgentTelegramWebhook,
  testAgentNotifier,
  type DefaultWebhook,
} from '../notifier-admin.js'
import { queryParams, requireAgent, requireSecretsProtected, sendError, sendJson, type ReadJsonBodyFn } from './respond.js'

export interface NotifierRoutesDeps {
  getEntry: (name: string) => AgentModule | undefined
  defaultWebhook?: DefaultWebhook
  secretsProtected: boolean
  readJsonBody: ReadJsonBodyFn
}

export function createNotifierRoutes(deps: NotifierRoutesDeps) {
  function handleNotifierGet(res: ServerResponse, agentName: string): void {
    const entry = requireAgent(res, deps.getEntry, agentName)
    if (!entry) return
    sendJson(res, 200, { ...describeAgentNotifier(entry.config, deps.defaultWebhook), canSave: deps.secretsProtected })
  }

  async function handleNotifierPut(req: IncomingMessage, res: ServerResponse, agentName: string): Promise<void> {
    if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to save a notifier without LOOPENGINE_ADMIN_AUTH configured — set it first, since this stores a secret.')) return
    const entry = requireAgent(res, deps.getEntry, agentName)
    if (!entry) return
    try {
      await saveAgentNotifier(entry.config, await deps.readJsonBody(req))
    } catch (err) {
      sendError(res, err instanceof NotifierFileError ? 400 : 500, err)
      return
    }
    sendJson(res, 200, { ...describeAgentNotifier(entry.config, deps.defaultWebhook), canSave: deps.secretsProtected })
  }

  function handleNotifierDelete(res: ServerResponse, agentName: string, channel?: string): void {
    if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to remove a notifier without LOOPENGINE_ADMIN_AUTH configured.')) return
    const entry = requireAgent(res, deps.getEntry, agentName)
    if (!entry) return
    removeAgentNotifier(entry.config, channel)
    sendJson(res, 200, { ...describeAgentNotifier(entry.config, deps.defaultWebhook), canSave: deps.secretsProtected })
  }

  async function handleNotifierTest(req: IncomingMessage, res: ServerResponse, agentName: string): Promise<void> {
    const entry = requireAgent(res, deps.getEntry, agentName)
    if (!entry) return
    const body = await deps.readJsonBody(req).catch(() => ({}) as Record<string, unknown>)
    const channel = typeof body.channel === 'string' ? body.channel : undefined
    sendJson(res, 200, await testAgentNotifier(entry.config, deps.defaultWebhook, channel))
  }

  async function handleNotifierPrimaryPut(req: IncomingMessage, res: ServerResponse, agentName: string): Promise<void> {
    if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to change the notifier without LOOPENGINE_ADMIN_AUTH configured.')) return
    const entry = requireAgent(res, deps.getEntry, agentName)
    if (!entry) return
    try {
      setAgentPrimaryNotifier(entry.config, (await deps.readJsonBody(req)).channel)
    } catch (err) {
      sendError(res, err instanceof NotifierFileError ? 400 : 500, err)
      return
    }
    sendJson(res, 200, { ...describeAgentNotifier(entry.config, deps.defaultWebhook), canSave: deps.secretsProtected })
  }

  async function handleSlackChannels(req: IncomingMessage, res: ServerResponse, agentName: string): Promise<void> {
    const entry = requireAgent(res, deps.getEntry, agentName)
    if (!entry) return
    const body = await deps.readJsonBody(req)
    try {
      const channels = await listAgentSlackChannels(entry.config, typeof body.botToken === 'string' ? body.botToken : undefined)
      sendJson(res, 200, { channels })
    } catch (err) {
      sendError(res, 400, err)
    }
  }

  async function handleApproversPut(req: IncomingMessage, res: ServerResponse, agentName: string): Promise<void> {
    const entry = requireAgent(res, deps.getEntry, agentName)
    if (!entry) return
    if (!requireSecretsProtected(res, deps.secretsProtected, 'Changing approvers needs LOOPENGINE_ADMIN_AUTH set on the server.')) return
    const body = await deps.readJsonBody(req)
    try {
      const approvers = setAgentApprovers(entry.config, body.approvers, body.app === 'telegram' ? 'telegram' : 'slack')
      sendJson(res, 200, { approvers })
    } catch (err) {
      sendError(res, err instanceof NotifierFileError ? 400 : 500, err)
    }
  }

  async function handleTelegramWebhookSetup(req: IncomingMessage, res: ServerResponse, agentName: string): Promise<void> {
    const entry = requireAgent(res, deps.getEntry, agentName, { noStore: true })
    if (!entry) return
    try {
      if (req.method === 'GET') {
        sendJson(res, 200, await agentTelegramWebhookInfo(entry.config), { noStore: true })
        return
      }
      if (!requireSecretsProtected(res, deps.secretsProtected, 'Setting up the Telegram webhook needs LOOPENGINE_ADMIN_AUTH set on the server.', { noStore: true })) return
      const forwardedProto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0]
      const base = `${forwardedProto || ((req.socket as { encrypted?: boolean }).encrypted ? 'https' : 'http')}://${String(req.headers['x-forwarded-host'] ?? req.headers.host ?? 'localhost')}`
      sendJson(res, 200, await setupAgentTelegramWebhook(entry.config, base), { noStore: true })
    } catch (err) {
      sendError(res, 400, err, { noStore: true })
    }
  }

  async function handleSlackMembers(res: ServerResponse, agentName: string): Promise<void> {
    const entry = requireAgent(res, deps.getEntry, agentName)
    if (!entry) return
    try {
      const members = await listAgentSlackMembers(entry.config)
      sendJson(res, 200, { members })
    } catch (err) {
      sendError(res, 400, err)
    }
  }

  async function handleNotifierRoute(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
    const identitiesMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/notifier\/identities$/)
    if (identitiesMatch) {
      const entry = deps.getEntry(decodeURIComponent(identitiesMatch[1]))
      if (!entry) {
        sendJson(res, 404, { error: 'unknown agent' })
        return true
      }
      sendJson(res, 200, await agentMessagingIdentities(entry.config), { noStore: true })
      return true
    }

    const notifierMatch = pathname.match(/^\/agents\/([^/]+)\/notifier$/)
    if (notifierMatch && req.method === 'GET') {
      handleNotifierGet(res, decodeURIComponent(notifierMatch[1]))
      return true
    }
    if (notifierMatch && req.method === 'PUT') {
      await handleNotifierPut(req, res, decodeURIComponent(notifierMatch[1]))
      return true
    }
    if (notifierMatch && req.method === 'DELETE') {
      handleNotifierDelete(res, decodeURIComponent(notifierMatch[1]), queryParams(req).get('channel') ?? undefined)
      return true
    }

    const testMatch = req.method === 'POST' && pathname.match(/^\/agents\/([^/]+)\/notifier\/test$/)
    if (testMatch) {
      await handleNotifierTest(req, res, decodeURIComponent(testMatch[1]))
      return true
    }

    const primaryMatch = req.method === 'PUT' && pathname.match(/^\/agents\/([^/]+)\/notifier\/primary$/)
    if (primaryMatch) {
      await handleNotifierPrimaryPut(req, res, decodeURIComponent(primaryMatch[1]))
      return true
    }

    const approversMatch = req.method === 'PUT' && pathname.match(/^\/agents\/([^/]+)\/notifier\/approvers$/)
    if (approversMatch) {
      await handleApproversPut(req, res, decodeURIComponent(approversMatch[1]))
      return true
    }

    const telegramPeopleMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/notifier\/telegram-people$/)
    if (telegramPeopleMatch) {
      const entry = deps.getEntry(decodeURIComponent(telegramPeopleMatch[1]))
      if (!entry) sendJson(res, 404, { error: 'unknown agent' })
      else sendJson(res, 200, { people: listAgentTelegramPeople(entry.config) })
      return true
    }

    const telegramWebhookMatch = (req.method === 'GET' || req.method === 'POST') && pathname.match(/^\/agents\/([^/]+)\/notifier\/telegram-webhook$/)
    if (telegramWebhookMatch) {
      await handleTelegramWebhookSetup(req, res, decodeURIComponent(telegramWebhookMatch[1]))
      return true
    }

    const slackMembersMatch = req.method === 'GET' && pathname.match(/^\/agents\/([^/]+)\/notifier\/slack-members$/)
    if (slackMembersMatch) {
      await handleSlackMembers(res, decodeURIComponent(slackMembersMatch[1]))
      return true
    }

    const slackChannelsMatch = req.method === 'POST' && pathname.match(/^\/agents\/([^/]+)\/notifier\/slack-channels$/)
    if (slackChannelsMatch) {
      await handleSlackChannels(req, res, decodeURIComponent(slackChannelsMatch[1]))
      return true
    }

    return false
  }

  return { handleNotifierRoute }
}
