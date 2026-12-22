// Global workspace Config & Settings HTTP routes:
//   GET            /config
//   GET            /config/settings
//   GET/POST       /config/upgrade
//   GET            /config/models
//   GET            /config/models/:provider/models
//   PUT/DELETE     /config/models/:provider/key
//   GET            /config/policies/versions
//   POST           /config/policies/versions/:number/restore
//   GET/PUT        /config/policies
//   PUT            /config/publishing
//   GET/PUT        /config/time-zone
//   GET/PUT        /config/spend-caps
//   GET            /config/gateways
import { safeMode } from '#core/security/safe-mode.js'
import { SPEND_CAP_DAILY_ENV, SPEND_CAP_MONTHLY_ENV, agentSpendSince, effectiveSpendCaps, workspaceSpendCaps } from '../spend-caps.js'
import { setEnvVar, unsetEnvVar } from '../env-admin.js'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { getVersion, listVersions } from '#core/audit-store.js'
import type { AgentModule } from '#core/discover-agents.js'
import { workspaceTimeZone } from '#core/utils/time-zone.js'
import { TRUSTED_PROXY_IDENTITY_HEADER, verifyProxyIdentity } from '#core/security/trusted-proxy.js'
import { loopengineVersion } from '#core/utils/version.js'
import { readWorkspacePolicies, writeWorkspacePolicies } from '#core/agent-jobs.js'
import {
  ModelKeyError,
  TimeZoneError,
  clearModelProviderKey,
  describeGateways,
  describeModelProviders,
  describeTimeZone,
  listProviderModels,
  requireReview,
  setModelProviderKey,
  setRequireReview,
  setSafeMode,
  setWorkspaceTimeZone,
} from '../global-config.js'
import { globalConfigPageHtml } from '../global-config-page.js'
import { UpgradeError, describeUpgrade, runUpgrade } from '../upgrade-admin.js'
import { queryParams, requireSecretsProtected, sendError, sendJson, type ReadJsonBodyFn } from './respond.js'

export interface ConfigRoutesDeps {
  listAgents: () => string[]
  getEntry: (name: string) => AgentModule | undefined
  adminAuth: boolean
  trustedProxySecret?: string
  secretsProtected: boolean
  exitOnCodeChange: boolean
  exitIfCodeChanged: (res: ServerResponse) => void
  callerRole: (req: IncomingMessage) => string
  changedBy: (req: IncomingMessage) => string
  isBusy: () => boolean
  notePolicies: (meta?: { by?: string; reason?: string }) => number | undefined
  readJsonBody: ReadJsonBodyFn
}

export function createConfigRoutes(deps: ConfigRoutesDeps) {
  async function handleConfigRoute(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
    if (req.method === 'GET' && pathname === '/config') {
      res.writeHead(200, { 'content-type': 'text/html' }).end(globalConfigPageHtml)
      return true
    }

    if (req.method === 'GET' && pathname === '/config/settings') {
      const identity = deps.trustedProxySecret
        ? verifyProxyIdentity(req.headers[TRUSTED_PROXY_IDENTITY_HEADER], deps.trustedProxySecret)
        : undefined
      const signIn = identity
        ? {
            mode: 'hosted',
            email: identity.email ?? null,
            role: deps.callerRole(req),
            dashboardUrl: identity.dashboardUrl && /^https?:\/\//.test(identity.dashboardUrl) ? identity.dashboardUrl : null,
          }
        : { mode: deps.adminAuth ? 'basic' : 'open', role: 'owner' }
      sendJson(
        res,
        200,
        {
          signIn,
          version: loopengineVersion(),
          environment: process.env.LOOPENGINE_ENV ?? 'production',
          publicUrl: process.env.LOOPENGINE_PUBLIC_URL ?? null,
          scheduler: process.env.LOOPENGINE_SCHEDULER === 'off' ? 'off' : 'on',
          timeZone: workspaceTimeZone(),
          requireReview: requireReview(),
          safeMode: safeMode(),
          canChangeSettings: deps.secretsProtected,
        },
        { noStore: true },
      )
      return true
    }

    if (req.method === 'GET' && pathname === '/config/upgrade') {
      sendJson(
        res,
        200,
        {
          ...(await describeUpgrade(undefined, { refresh: queryParams(req).get('refresh') === '1' })),
          canUpgrade: deps.secretsProtected,
          restartsItself: deps.exitOnCodeChange,
        },
        { noStore: true },
      )
      return true
    }

    if (req.method === 'POST' && pathname === '/config/upgrade') {
      if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to upgrade without LOOPENGINE_ADMIN_AUTH configured.')) return true
      try {
        const outcome = await runUpgrade({ busy: deps.isBusy })
        sendJson(res, 200, { ok: true, outcome, restarting: deps.exitOnCodeChange })
      } catch (err) {
        sendError(res, err instanceof UpgradeError ? 409 : 500, err)
        return true
      }
      deps.exitIfCodeChanged(res)
      return true
    }

    if (req.method === 'GET' && pathname === '/config/models') {
      sendJson(res, 200, {
        ...describeModelProviders(deps.listAgents(), (name) => deps.getEntry(name)?.config),
        canSave: deps.secretsProtected,
      })
      return true
    }

    const providerModelsMatch = req.method === 'GET' && pathname.match(/^\/config\/models\/([a-z]+)\/models$/)
    if (providerModelsMatch) {
      try {
        const view = await listProviderModels(providerModelsMatch[1])
        sendJson(res, 200, view, { noStore: true })
      } catch (err) {
        sendError(res, err instanceof ModelKeyError ? 400 : 500, err)
      }
      return true
    }

    const modelKeyMatch = (req.method === 'PUT' || req.method === 'DELETE') && pathname.match(/^\/config\/models\/([a-z]+)\/key$/)
    if (modelKeyMatch) {
      if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to store an API key without LOOPENGINE_ADMIN_AUTH configured: set it first, or put the key in .env.')) return true
      try {
        if (req.method === 'PUT') await setModelProviderKey(modelKeyMatch[1], (await deps.readJsonBody(req)).key)
        else await clearModelProviderKey(modelKeyMatch[1])
      } catch (err) {
        sendError(res, err instanceof ModelKeyError ? 400 : 500, err)
        return true
      }
      sendJson(res, 200, { ok: true })
      return true
    }

    if (req.method === 'GET' && pathname === '/config/policies/versions') {
      const current = deps.notePolicies()
      sendJson(res, 200, { current: current ?? null, versions: listVersions({ agent: '', workflowId: '', kind: 'policies' }) }, { noStore: true })
      return true
    }

    const policyRestore = req.method === 'POST' && pathname.match(/^\/config\/policies\/versions\/([1-9][0-9]*)\/restore$/)
    if (policyRestore) {
      if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to change settings without LOOPENGINE_ADMIN_AUTH configured: set it first, or edit policies.md in the project.')) return true
      const version = getVersion({ agent: '', workflowId: '', kind: 'policies' }, Number(policyRestore[1]))
      if (!version) {
        sendJson(res, 404, { error: `No version ${policyRestore[1]} of the shared policies.` }, { noStore: true })
        return true
      }
      deps.notePolicies()
      writeWorkspacePolicies(process.cwd(), version.content)
      const current = deps.notePolicies({ by: deps.changedBy(req), reason: `Restored version ${version.number}` })
      sendJson(res, 200, { current: current ?? null, versions: listVersions({ agent: '', workflowId: '', kind: 'policies' }) }, { noStore: true })
      return true
    }

    if (req.method === 'GET' && pathname === '/config/policies') {
      sendJson(res, 200, { policies: readWorkspacePolicies(process.cwd()), canSave: deps.secretsProtected }, { noStore: true })
      return true
    }

    if (req.method === 'PUT' && pathname === '/config/policies') {
      if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to change settings without LOOPENGINE_ADMIN_AUTH configured: set it first, or edit policies.md in the project.')) return true
      const body = await deps.readJsonBody(req)
      if (typeof body.policies !== 'string') {
        sendJson(res, 400, { error: 'policies must be text.' })
        return true
      }
      deps.notePolicies()
      writeWorkspacePolicies(process.cwd(), body.policies)
      deps.notePolicies({ by: deps.changedBy(req), reason: 'Edited in Settings' })
      sendJson(res, 200, { policies: readWorkspacePolicies(process.cwd()), canSave: deps.secretsProtected }, { noStore: true })
      return true
    }

    if (req.method === 'PUT' && pathname === '/config/publishing') {
      if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to change settings without LOOPENGINE_ADMIN_AUTH configured: set it first, or put LOOPENGINE_REQUIRE_REVIEW=1 in .env.', { noStore: true })) return true
      const body = await deps.readJsonBody(req)
      sendJson(res, 200, { requireReview: await setRequireReview(body.requireReview === true) }, { noStore: true })
      return true
    }

    // Safe Mode: every agent asks before anything that changes something.
    if (req.method === 'PUT' && pathname === '/config/safe-mode') {
      if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to change settings without LOOPENGINE_ADMIN_AUTH configured: set it first, or put LOOPENGINE_SAFE_MODE=1 in .env.', { noStore: true })) return true
      const body = await deps.readJsonBody(req)
      sendJson(res, 200, { safeMode: await setSafeMode(body.on === true) }, { noStore: true })
      return true
    }

    // Spend caps: the workspace's, and each agent's with what it spent.
    if (req.method === 'GET' && pathname === '/config/spend-caps') {
      const now = Date.now()
      const day = new Date(now - 24 * 60 * 60 * 1000).toISOString()
      const month = new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString()
      const agents = deps.listAgents().flatMap((name) => {
        const entry = deps.getEntry(name)
        if (!entry) return []
        const round = (n: number) => Math.round(n * 100) / 100
        return [{ agent: name, label: entry.config.displayName ?? name, caps: effectiveSpendCaps(entry.config), own: entry.config.spendCap ?? null, spentDayUsd: round(agentSpendSince(name, day)), spentMonthUsd: round(agentSpendSince(name, month)) }]
      })
      sendJson(res, 200, { caps: workspaceSpendCaps(), agents, canSave: deps.secretsProtected }, { noStore: true })
      return true
    }

    if (req.method === 'PUT' && pathname === '/config/spend-caps') {
      if (!requireSecretsProtected(res, deps.secretsProtected, `Refusing to change settings without LOOPENGINE_ADMIN_AUTH configured: set it first, or put ${SPEND_CAP_DAILY_ENV} / ${SPEND_CAP_MONTHLY_ENV} in .env.`, { noStore: true })) return true
      const body = await deps.readJsonBody(req)
      const parse = (v: unknown, what: string): number | null | Error => {
        if (v === null || v === undefined || v === '' || v === 0) return null
        const n = Number(v)
        return Number.isFinite(n) && n > 0 ? n : new Error(`${what} must be a positive number of US dollars, or empty for no cap`)
      }
      const daily = parse(body.dailyUsd, 'dailyUsd')
      const monthly = parse(body.monthlyUsd, 'monthlyUsd')
      const bad = [daily, monthly].find((v): v is Error => v instanceof Error)
      if (bad) {
        sendJson(res, 400, { error: bad.message }, { noStore: true })
        return true
      }
      for (const [name, value] of [[SPEND_CAP_DAILY_ENV, daily], [SPEND_CAP_MONTHLY_ENV, monthly]] as const) {
        if (value === null) await unsetEnvVar(name)
        else await setEnvVar(name, String(value))
      }
      sendJson(res, 200, { caps: workspaceSpendCaps() }, { noStore: true })
      return true
    }

    if (req.method === 'GET' && pathname === '/config/time-zone') {
      sendJson(res, 200, { ...describeTimeZone(), canSave: deps.secretsProtected }, { noStore: true })
      return true
    }

    if (req.method === 'PUT' && pathname === '/config/time-zone') {
      if (!requireSecretsProtected(res, deps.secretsProtected, 'Refusing to change settings without LOOPENGINE_ADMIN_AUTH configured: set it first, or put LOOPENGINE_TIME_ZONE in .env.')) return true
      try {
        const body = await deps.readJsonBody(req)
        const outcome = await setWorkspaceTimeZone(body.timeZone, { moveSchedules: body.moveSchedules === true })
        sendJson(res, 200, { ok: true, ...outcome })
      } catch (err) {
        sendError(res, err instanceof TimeZoneError ? 400 : 500, err)
      }
      return true
    }

    if (req.method === 'GET' && pathname === '/config/gateways') {
      sendJson(res, 200, { ...(await describeGateways()), canConnect: deps.secretsProtected }, { noStore: true })
      return true
    }

    return false
  }

  return { handleConfigRoute }
}
