// 2nd-Domain Pack Sanity Check: IT Helpdesk Pack (`it-helpdesk`).
// Proves the composable Pack standard (selectable features, conditional ActAuth
// `when` policies, ToolPreview approval cards, lifecycle hooks, triggers, and
// starter evals) generalizes cleanly beyond e-commerce with zero core changes.
import type { ToolDefinition } from '#core/agent-config.js'
import { definePack, type PackDefinition } from '../index.js'

export interface ItHelpdeskBackend {
  lookupUser(email: string): Promise<{ email: string; department: string; manager: string; groups: string[]; mfaEnabled: boolean } | undefined>
  grantGroupAccess(input: { email: string; group: string; tier: 'readonly' | 'standard' | 'admin'; reason: string }): Promise<{ granted: boolean; group: string }>
  resetPassword(input: { email: string; revokeSessions: boolean }): Promise<{ resetLinkSent: boolean; email: string }>
  createIncidentTicket(input: { title: string; severity: 'sev1' | 'sev2' | 'sev3'; summary: string }): Promise<{ ticketId: string; status: string }>
}

export function createMockItHelpdeskBackend(): ItHelpdeskBackend {
  const users = new Map([
    ['alex@acme.com', { email: 'alex@acme.com', department: 'Engineering', manager: 'maya@acme.com', groups: ['eng-all', 'staging-read'], mfaEnabled: true }],
    ['sam@acme.com', { email: 'sam@acme.com', department: 'Finance', manager: 'dana@acme.com', groups: ['finance-read'], mfaEnabled: false }],
  ])
  let seq = 1
  return {
    async lookupUser(email) {
      const u = users.get(email.toLowerCase())
      return u ? { ...u, groups: [...u.groups] } : undefined
    },
    async grantGroupAccess(input) {
      const u = users.get(input.email.toLowerCase())
      if (u && !u.groups.includes(input.group)) u.groups.push(input.group)
      return { granted: true, group: input.group }
    },
    async resetPassword(input) {
      return { resetLinkSent: true, email: input.email }
    },
    async createIncidentTicket(input) {
      return { ticketId: `INC-${seq++}`, status: input.severity === 'sev1' ? 'paged' : 'open' }
    },
  }
}

export function createItHelpdeskPack(backend: ItHelpdeskBackend = createMockItHelpdeskBackend()): PackDefinition {
  const lookupUserTool: ToolDefinition = {
    name: 'lookup_directory_user',
    description: 'Look up an employee directory profile, manager, groups, and MFA status.',
    safe: true,
    input_schema: { type: 'object', required: ['email'], properties: { email: { type: 'string' } } },
    execute: async (input) => (await backend.lookupUser(String(input.email ?? ''))) ?? { error: 'User not found' },
  }

  const grantAccessTool: ToolDefinition = {
    name: 'grant_group_access',
    description: 'Add an employee to an Okta / Google Workspace group.',
    input_schema: {
      type: 'object',
      required: ['email', 'group', 'tier', 'reason'],
      properties: {
        email: { type: 'string' },
        group: { type: 'string' },
        tier: { type: 'string', enum: ['readonly', 'standard', 'admin'] },
        reason: { type: 'string' },
      },
    },
    preview: async (input) => {
      const email = String(input.email ?? '')
      const group = String(input.group ?? '')
      const tier = String(input.tier ?? 'standard')
      const user = await backend.lookupUser(email)
      return {
        summary: `Grant ${tier} group "${group}" to ${email}`,
        impact: tier === 'admin' ? 'high' : tier === 'standard' ? 'medium' : 'low',
        fields: [
          { label: 'Employee', value: email },
          ...(user ? [{ label: 'Department', value: user.department }, { label: 'Manager', value: user.manager }, { label: 'MFA enabled', value: user.mfaEnabled ? 'Yes' : 'No' }] : []),
          { label: 'Access tier', value: tier },
          { label: 'Justification', value: String(input.reason ?? '') },
        ],
        ...(user
          ? {
              diff: {
                before: `groups: [${user.groups.join(', ')}]`,
                after: `groups: [${[...user.groups, group].join(', ')}]`,
                format: 'text' as const,
              },
            }
          : {}),
      }
    },
    execute: async (input) =>
      backend.grantGroupAccess({
        email: String(input.email ?? ''),
        group: String(input.group ?? ''),
        tier: (input.tier as 'readonly' | 'standard' | 'admin') ?? 'standard',
        reason: String(input.reason ?? ''),
      }),
  }

  const resetPasswordTool: ToolDefinition = {
    name: 'reset_user_password',
    description: 'Send a one-time password reset link and optionally revoke active sessions.',
    input_schema: {
      type: 'object',
      required: ['email'],
      properties: { email: { type: 'string' }, revokeSessions: { type: 'boolean' } },
    },
    preview: (input) => ({
      summary: `Reset password for ${String(input.email ?? '')}${input.revokeSessions ? ' and revoke active sessions' : ''}`,
      impact: 'medium',
      fields: [
        { label: 'Employee', value: String(input.email ?? '') },
        { label: 'Revoke sessions', value: input.revokeSessions ? 'Yes' : 'No' },
      ],
    }),
    execute: async (input) => backend.resetPassword({ email: String(input.email ?? ''), revokeSessions: Boolean(input.revokeSessions) }),
  }

  const createIncidentTool: ToolDefinition = {
    name: 'create_incident_ticket',
    description: 'Create an IT/SRE incident ticket and page on-call for sev1 issues.',
    input_schema: {
      type: 'object',
      required: ['title', 'severity', 'summary'],
      properties: { title: { type: 'string' }, severity: { type: 'string', enum: ['sev1', 'sev2', 'sev3'] }, summary: { type: 'string' } },
    },
    preview: (input) => ({
      summary: `Open ${String(input.severity ?? 'sev2').toUpperCase()} incident: ${String(input.title ?? '')}`,
      impact: input.severity === 'sev1' ? 'high' : 'low',
      fields: [
        { label: 'Severity', value: String(input.severity ?? 'sev2') },
        { label: 'Summary', value: String(input.summary ?? '') },
      ],
    }),
    execute: async (input) =>
      backend.createIncidentTicket({
        title: String(input.title ?? ''),
        severity: (input.severity as 'sev1' | 'sev2' | 'sev3') ?? 'sev2',
        summary: String(input.summary ?? ''),
      }),
  }

  return definePack({
    id: 'it-helpdesk',
    name: 'IT Helpdesk & Access Governance',
    version: '1.0.0',
    description: 'Employee access provisioning, password resets, and incident triage with least-privilege approval guardrails.',
    category: 'it-ops',
    author: 'LoopEngine',
    tags: ['it', 'okta', 'access', 'security', 'helpdesk'],
    configFields: [
      { key: 'companyDomain', label: 'Company email domain', type: 'string', required: true, default: 'acme.com' },
      { key: 'autoApproveReadonly', label: 'Auto-approve readonly groups', type: 'boolean', default: true },
    ],
    sharedTools: [lookupUserTool],
    sharedPolicies: [{ name: 'allow-directory-lookup', tool: 'lookup_directory_user', decision: 'allow' }],
    features: [
      {
        id: 'access-requests',
        title: 'Access Provisioning',
        description: 'Auto-approve read-only groups when enabled, and require human approval with group diffs for standard/admin access.',
        defaultEnabled: true,
        tools: [grantAccessTool],
        policies: [
          {
            name: 'allow-readonly-access',
            tool: 'grant_group_access',
            decision: 'allow',
            enabled: (cfg) => Boolean(cfg.autoApproveReadonly ?? true),
            when: { field: 'tier', op: 'eq', value: 'readonly' },
          },
          { name: 'ask-privileged-access', tool: 'grant_group_access', decision: 'ask' },
        ],
        workflows: [
          {
            id: 'handle-access-request',
            title: 'Handle Access Request',
            description: 'Verify employee identity & MFA and grant or escalate requested group access',
            instructions: (cfg) =>
              `Look up $email (must belong to ${cfg.companyDomain ?? 'acme.com'}), verify MFA status, and grant group $group (tier $tier).`,
            parameters: {
              email: { description: 'Requester email', required: true },
              group: { description: 'Target group name', required: true },
              tier: { description: 'readonly, standard, or admin', required: true },
            },
            allowedTools: ['lookup_directory_user', 'grant_group_access'],
            evals: [{ params: { email: 'alex@acme.com', group: 'prod-admin', tier: 'admin' } }],
          },
        ],
      },
      {
        id: 'password-reset',
        title: 'Password & Session Resets',
        description: 'Verify employee identity and trigger password reset links with operator approval.',
        defaultEnabled: true,
        tools: [resetPasswordTool],
        policies: [{ name: 'ask-password-reset', tool: 'reset_user_password', decision: 'ask' }],
      },
      {
        id: 'incident-triage',
        title: 'Incident Triage',
        description: 'Open incident tickets from alerts, asking for approval before paging on-call on sev1.',
        defaultEnabled: false,
        tools: [createIncidentTool],
        policies: [
          { name: 'ask-sev1-incident', tool: 'create_incident_ticket', decision: 'ask', when: { field: 'severity', op: 'eq', value: 'sev1' } },
          { name: 'allow-non-sev1-incident', tool: 'create_incident_ticket', decision: 'allow' },
        ],
        workflows: [
          {
            id: 'triage-alert',
            title: 'Triage Infrastructure Alert',
            description: 'Classify incoming monitoring alert severity and open an incident ticket',
            instructions: 'Classify alert $alert_title ($alert_body) as sev1/sev2/sev3 and open an incident ticket.',
            parameters: {
              alert_title: { description: 'Alert headline', required: true },
              alert_body: { description: 'Alert payload summary', required: false },
            },
            allowedTools: ['create_incident_ticket'],
            trigger: { name: 'Monitoring Webhook', sender: 'standard', mapping: { alert_title: 'title', alert_body: 'message' } },
          },
        ],
      },
    ],
    hooks: (cfg) => ({
      beforeToolCall: async ({ tool, args }) => {
        const domain = String(cfg.companyDomain ?? 'acme.com').toLowerCase()
        if ((tool === 'grant_group_access' || tool === 'reset_user_password') && typeof args.email === 'string') {
          if (!args.email.toLowerCase().endsWith(`@${domain}`)) {
            return { action: 'deny', reason: `email must belong to company domain @${domain}` }
          }
          if (tool === 'grant_group_access' && args.tier === 'admin') {
            const user = await backend.lookupUser(args.email)
            if (user && !user.mfaEnabled) {
              return { action: 'deny', reason: `cannot grant admin access to ${args.email}: MFA is disabled` }
            }
          }
        }
        return undefined
      },
    }),
  })
}

export const itHelpdeskPack: PackDefinition = createItHelpdeskPack()
