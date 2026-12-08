// OpenAPI 3.1 specification for LoopEngine's Operations & Trust HTTP API
// (served at GET /openapi.json on both adapters/http.ts and embedded handlers).
// Enables any language (Rails, Python, Go, PHP, Java, C#, TypeScript) to
// inspect endpoints or generate typed clients against one canonical schema.
import { loopengineVersion } from '#core/version.js'

export interface OpenApiOptions {
  serverUrl?: string
  title?: string
}

export function loopengineOpenApiSpec(options: OpenApiOptions = {}): Record<string, unknown> {
  return {
    openapi: '3.1.0',
    info: {
      title: options.title ?? 'LoopEngine Operations & Trust API',
      version: loopengineVersion(),
      description:
        'HTTP API for running AI agents and workflows with ActAuth policies, rich ToolPreview human-in-the-loop approvals, Inbox triage, feedback, and tamper-evident audit logs.',
    },
    ...(options.serverUrl ? { servers: [{ url: options.serverUrl }] } : {}),
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer' },
        basicAuth: { type: 'http', scheme: 'basic' },
      },
      schemas: {
        ToolPreview: {
          type: 'object',
          required: ['summary'],
          properties: {
            summary: { type: 'string', description: 'One-line human-readable summary of what approving the tool call will do.' },
            impact: { type: 'string', enum: ['low', 'medium', 'high'] },
            fields: {
              type: 'array',
              items: {
                type: 'object',
                required: ['label', 'value'],
                properties: { label: { type: 'string' }, value: { type: 'string' } },
              },
            },
            diff: {
              type: 'object',
              required: ['before', 'after'],
              properties: {
                before: { type: 'string' },
                after: { type: 'string' },
                format: { type: 'string', enum: ['text', 'json', 'code'] },
              },
            },
            links: {
              type: 'array',
              items: {
                type: 'object',
                required: ['label', 'url'],
                properties: { label: { type: 'string' }, url: { type: 'string', format: 'uri' } },
              },
            },
          },
        },
        ActauthCondition: {
          type: 'object',
          description: 'ActAuth conditional predicate: { field, op, value }, { all: [...] }, or { any: [...] }.',
        },
        ActauthRule: {
          type: 'object',
          required: ['name', 'scope', 'tool', 'decision'],
          properties: {
            name: { type: 'string' },
            scope: { type: 'string', example: '*/*' },
            tool: { type: 'string' },
            decision: { type: 'string', enum: ['allow', 'ask', 'deny'] },
            when: { $ref: '#/components/schemas/ActauthCondition' },
          },
        },
        ResolveApprovalRequest: {
          type: 'object',
          required: ['decision'],
          properties: {
            decision: { type: 'string', enum: ['approve', 'deny'] },
            editedArgs: { type: 'object', additionalProperties: true },
            reason: { type: 'string' },
            by: { type: 'string' },
          },
        },
        WorkflowRunRequest: {
          type: 'object',
          properties: {
            params: { type: 'object', additionalProperties: true },
            wait: { type: 'boolean' },
            test: { type: 'boolean' },
            callback_url: { type: 'string', format: 'uri' },
            decisions: { type: 'string', enum: ['inbox', 'callback'] },
            chat_notice: { type: 'string' },
            result_to_chat: { type: 'boolean' },
            customer_id: { type: 'string', maxLength: 200, description: "Who the run is for, in your own system's terms: kept on the run, its approvals and audit events, and given to guards (per-customer limits)." },
          },
        },
        RunFeedbackRequest: {
          type: 'object',
          properties: {
            verdict: { type: 'string', enum: ['good', 'bad'] },
            final: { type: 'string' },
            note: { type: 'string' },
            remember: { type: 'boolean' },
            source: { type: 'string', enum: ['api', 'console', 'email', 'slack', 'telegram', 'lark'] },
            by: { type: 'string' },
          },
        },
      },
    },
    paths: {
      '/openapi.json': {
        get: { summary: 'OpenAPI 3.1 schema for this LoopEngine instance', responses: { '200': { description: 'OpenAPI JSON document' } } },
      },
      '/agents': {
        get: { summary: 'List registered agents', responses: { '200': { description: 'Registered agents' } } },
      },
      '/agents/{agent}/config': {
        get: { summary: 'Get agent configuration, tools, and rules', parameters: [{ name: 'agent', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Agent config' } } },
      },
      '/agents/{agent}/messages': {
        post: {
          summary: 'Send a message to an agent (returns 200 done or 202 pending approval/question with ToolPreview)',
          parameters: [{ name: 'agent', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['message'], properties: { message: { type: 'string' }, sessionId: { type: 'string' }, customer_id: { type: 'string', maxLength: 200, description: 'Who the conversation is for; see WorkflowRunRequest.customer_id.' } } } } } },
          responses: { '200': { description: 'Turn finished' }, '202': { description: 'Awaiting human approval or question' } },
        },
      },
      '/agents/{agent}/messages/stream': {
        post: {
          summary: 'Stream a turn as Server-Sent Events (LoopEvent frames including approval:pending with ToolPreview)',
          parameters: [{ name: 'agent', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'text/event-stream of LoopEvent frames' } },
        },
      },
      '/agents/{agent}/sessions/{sessionId}': {
        get: {
          summary: 'Fetch stored session conversation history',
          parameters: [
            { name: 'agent', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'sessionId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Session history' } },
        },
      },
      '/agents/{agent}/pending': {
        get: {
          summary: 'List open durable pending approvals and questions for an agent (includes ToolPreview)',
          parameters: [{ name: 'agent', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Pending durable items' } },
        },
      },
      '/pending-approvals/{pendingId}/resolve': {
        post: {
          summary: 'Approve, edit-and-approve, or deny a durable pending approval and resume the run',
          parameters: [{ name: 'pendingId', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/ResolveApprovalRequest' } } } },
          responses: { '200': { description: 'Approval resolved and run resumed' } },
        },
      },
      '/pending-questions/{pendingId}/answer': {
        post: {
          summary: 'Answer a durable pending question and resume the run',
          parameters: [{ name: 'pendingId', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['answer'], properties: { answer: { type: 'string' }, by: { type: 'string' } } } } } },
          responses: { '200': { description: 'Question answered' } },
        },
      },
      '/approvals/{id}/approve': {
        post: { summary: 'Approve a live pending approval', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Turn resumed and finished' }, '202': { description: 'Another approval requested' } } },
      },
      '/approvals/{id}/deny': {
        post: { summary: 'Deny a live pending approval', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Turn finished after denial' } } },
      },
      // Tasks (called workflows before): the older /agents/{agent}/workflows…
      // addresses still work the same.
      '/agents/{agent}/tasks': {
        get: { summary: 'List the tasks configured on an agent', parameters: [{ name: 'agent', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Tasks' } } },
      },
      '/agents/{agent}/tasks/{taskId}/run': {
        post: {
          summary: 'Start a task run (supports signed callback_url notifications and decisions routing)',
          parameters: [
            { name: 'agent', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'taskId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/WorkflowRunRequest' } } } },
          responses: { '202': { description: 'Run started asynchronously' }, '200': { description: 'Run finished synchronously (wait: true)' } },
        },
      },
      '/agents/{agent}/runs/{runId}': {
        get: {
          summary: 'Get workflow run status and result',
          parameters: [
            { name: 'agent', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'runId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Workflow run' } },
        },
      },
      '/agents/{agent}/runs/{runId}/feedback': {
        post: {
          summary: 'Submit human verdict or final edited text on a finished run (feeds Evals & Self-Improve)',
          parameters: [
            { name: 'agent', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'runId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/RunFeedbackRequest' } } } },
          responses: { '200': { description: 'Updated run with feedback' } },
        },
      },
      '/inbox/items': {
        get: {
          summary: 'List Inbox items (waiting approvals, questions, completed/failed runs)',
          parameters: [
            { name: 'view', in: 'query', schema: { type: 'string', enum: ['all', 'needs', 'completed', 'failed', 'archived'] } },
            { name: 'agent', in: 'query', schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Inbox items' } },
        },
      },
      '/agents/{agent}/actauth': {
        get: { summary: 'Read live ActAuth policy rules for an agent', parameters: [{ name: 'agent', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'ActAuth config' } } },
      },
      '/agents/{agent}/actauth/rules': {
        post: {
          summary: 'Add an ActAuth policy rule (supports conditional when predicates)',
          parameters: [{ name: 'agent', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/ActauthRule' } } } },
          responses: { '200': { description: 'Updated ActAuth config' } },
        },
      },
      '/customers/{customerId}/activity': {
        get: {
          summary: 'One customer\'s history: the tool calls that ran for them, their task runs, and the audit events about them',
          parameters: [
            { name: 'customerId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'days', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 365, default: 90 } },
          ],
          responses: { '200': { description: '{ customer, days, calls, runs, events }' } },
        },
      },
      '/packs': {
        get: {
          summary: "The packs an agent can be hired from: the workspace's (packs), then the Starter Packs LoopEngine ships that the workspace doesn't have yet (starters, each installable by its spec)",
          responses: { '200': { description: '{ packs, starters }' } },
        },
      },
      '/packs/launch': {
        post: {
          summary: 'Launch a new agent pre-configured from a Pack ability (scaffolds agent, installs Pack tools/hooks/skills/policies, and registers live)',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['spec'],
                  properties: {
                    spec: { type: 'string', description: 'Pack spec (e.g. file:/path/to/pack or @scope/pack-name)' },
                    agentName: { type: 'string', description: 'Optional lowercase hyphen-separated agent ID; defaults to pack.defaultAgent.name' },
                    displayName: { type: 'string', description: 'Optional human-readable display name; defaults to pack.defaultAgent.displayName' },
                    systemPrompt: { type: 'string', description: 'Optional system prompt override' },
                    features: { type: 'array', items: { type: 'string' }, description: 'Pack feature IDs to enable' },
                    config: { type: 'object', additionalProperties: true, description: 'Non-secret Pack configuration values' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'New agent scaffolded, Pack installed, and registered' },
            '409': { description: 'An agent with this name already exists' },
            '422': { description: 'Spec is not a valid Pack or config/features failed validation' },
          },
        },
      },
      '/agents/{agent}/abilities': {
        get: {
          summary: 'List installed abilities, apps, and packs on an agent (with kind: ability | app | pack)',
          parameters: [{ name: 'agent', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Installed abilities' } },
        },
        post: {
          summary: 'Install an ability, app, or pack onto an agent (supports pack features and non-secret config)',
          parameters: [{ name: 'agent', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['spec'],
                  properties: {
                    spec: { type: 'string' },
                    features: { type: 'array', items: { type: 'string' } },
                    config: { type: 'object', additionalProperties: true },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Installed files, hooks, skills, and rules' } },
        },
      },
      '/agents/{agent}/abilities/{ability}/pack': {
        patch: {
          summary: 'Toggle features or update non-secret configuration on an installed Pack ability',
          parameters: [
            { name: 'agent', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'ability', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    features: { type: 'array', items: { type: 'string' } },
                    config: { type: 'object', additionalProperties: true },
                    force: { type: 'boolean' },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Updated pack installation diff' } },
        },
      },
      '/audit/events': {
        get: { summary: 'Query hash-chained tamper-evident audit events', responses: { '200': { description: 'Audit events page' } } },
      },
      '/audit/verify': {
        get: { summary: 'Verify cryptographic integrity of the audit hash chain', responses: { '200': { description: 'Verification result' } } },
      },
    },
  }
}
