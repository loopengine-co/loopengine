---
name: workflow-suggestions
description: Review workspace context, active sources, documents, and recent
  notes to recommend the highest-ROI workflows to hand to agents next.
workflow: true
title: Workflow Suggestions
---

Recommend the top 3 high-ROI automated workflows this workspace should hand to agents next, grounded strictly in its real Context.

1. Call system_context_targets to understand what this workspace does (profile) and what outcomes it tracks (targets).
2. Call system_context_metrics (list) and system_context_records (list) to see which live data sources are already connected.
3. Call system_context_plans and system_context_documents (list) to see recurring deadlines, contracts, policies, and commitments.
4. Call system_context_search (limit 25) to spot repeated manual work, recurring alerts, customer questions, or operational friction.

Propose 3 concrete workflows ranked by expected time or money saved. For each workflow include:
- **Workflow title**
- **Why it pays off** (grounded in specific facts, sources, or issues from this workspace)
- **Suggested trigger or schedule** (e.g. Every weekday at 08:00, Every Monday at 09:00, or When a new order/ticket arrives)
- **Ready-to-paste prompt** (a clear 1-2 sentence description starting with "Every ..." or "When ..." that the user can paste into + New workflow)
- **Approval guardrail** (which step, if any, should ask a human first)

Never invent apps, data sources, or metrics not present in Context. If Context is still sparse, explain briefly what is missing and suggest 2-3 quick things to add via Context Builder so recommendations can be tailored.
