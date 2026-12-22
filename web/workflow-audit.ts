// Compatibility shim: canonical Agent-first implementation lives in `web/agent-audit.ts`.
export {
  type AuditCounts,
  type AuditPerson,
  type AuditDecision,
  type AuditVersion,
  type AuditCase,
  type AgentAudit as WorkflowAudit,
  type AgentAuditInput as WorkflowAuditInput,
  lineDiff,
  buildAgentAudit as buildWorkflowAudit,
} from './agent-audit.js'
