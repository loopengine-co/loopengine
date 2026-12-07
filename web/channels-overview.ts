// What the console's Channels & API page (/channels) shows: how the
// workspace talks to the outside, in one place. Each agent's messaging
// apps (where its approvals and questions go), every workflow's incoming
// webhooks (what starts runs from Shopify, Stripe or your own app), and
// the API (its address, the OpenAPI spec, signed run callbacks). Read
// only: each is set up where it lives (an agent's Messaging tab, a
// workflow's triggers). Never a secret or a full webhook URL: a URL can
// carry a token, so only its host is shown.
import { readMessagingConnections, type NotifierFile } from '#core/notifier-file.js'
import type { WorkflowTrigger } from '#core/workflow-triggers.js'

export interface ChannelConnectionView {
  channel: string
  /** Where it goes, without secrets: "#ops", a chat id, an email, a host. */
  target?: string
  primary: boolean
}

export interface AgentChannelsView {
  agent: string
  label: string
  connections: ChannelConnectionView[]
  error?: string
}

export interface WebhookView {
  agent: string
  agentLabel: string
  workflowId: string
  workflowTitle: string
  name: string
  /** Who signs its calls (stripe, shopify, github…), or none when unsigned. */
  sender?: string
  status: 'on' | 'off' | 'draft'
  tokenHint: string
}

export interface ChannelsOverview {
  agents: AgentChannelsView[]
  webhooks: WebhookView[]
  api: {
    publicUrl: string | null
    openApiPath: string
    callbackHeader: string
    defaultWebhookHost: string | null
  }
}

function host(url: string | undefined): string | undefined {
  if (!url) return undefined
  try {
    return new URL(url).host
  } catch {
    return undefined
  }
}

function targetOf(c: NotifierFile): string | undefined {
  if (c.channel === 'webhook') return host(c.url)
  if (c.channel === 'slack') return c.channelId
  if (c.channel === 'email') return c.to
  return c.chatId
}

export function channelsOverview(input: {
  agents: Array<{ name: string; label: string; dir: string }>
  triggers: WorkflowTrigger[]
  workflowTitle: (agent: string, workflowId: string) => string | undefined
}): ChannelsOverview {
  const labelOf = new Map(input.agents.map((a) => [a.name, a.label]))
  const agents = input.agents.map(({ name, label, dir }): AgentChannelsView => {
    try {
      const saved = readMessagingConnections(dir)
      const connections = saved.connections.map((c) => {
        const target = targetOf(c)
        return { channel: c.channel, ...(target ? { target } : {}), primary: saved.primary === c.channel }
      })
      return { agent: name, label, connections }
    } catch (err) {
      return { agent: name, label, connections: [], error: err instanceof Error ? err.message : String(err) }
    }
  })
  const webhooks = input.triggers
    .filter((t) => labelOf.has(t.agent))
    .map((t): WebhookView => ({
      agent: t.agent,
      agentLabel: labelOf.get(t.agent) ?? t.agent,
      workflowId: t.workflow_id,
      workflowTitle: input.workflowTitle(t.agent, t.workflow_id) ?? t.workflow_id,
      name: t.name,
      ...(t.verify?.sender ? { sender: t.verify.sender } : {}),
      status: t.draft ? 'draft' : t.enabled ? 'on' : 'off',
      tokenHint: t.token_hint,
    }))
    .sort((a, b) => a.agentLabel.localeCompare(b.agentLabel) || a.workflowTitle.localeCompare(b.workflowTitle))
  return {
    agents,
    webhooks,
    api: {
      publicUrl: process.env.LOOPENGINE_PUBLIC_URL ?? null,
      openApiPath: '/openapi.json',
      callbackHeader: 'X-LoopEngine-Signature',
      defaultWebhookHost: host(process.env.LOOPENGINE_DEFAULT_WEBHOOK_URL) ?? null,
    },
  }
}
