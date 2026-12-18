---
name: morning-brief
description: Concise 2-minute morning brief covering today's top priorities,
  deadlines due soon, off-track targets, and overnight updates.
workflow: true
title: Morning Brief
---

Prepare a concise 2-minute Morning Brief from the workspace's live Context.

1. Call system_context_targets to read the workspace profile and target statuses (worst first).
2. Call system_context_plans to check overdue items, deadlines or renewals due soon, and decisions awaiting review.
3. Call system_context_metrics (list) and inspect any metric that moved sharply or backs an at-risk target.
4. Call system_context_search (limit 20) to review fresh notes and recent workflow runs.
5. If team members are listed, call system_context_people so you can name the right owner for each item.

Format the reply in clean, scannable markdown with short bullets:
- **Top priorities today** (3 to 5 highest-leverage items)
- **Deadlines & renewals** (overdue or due soon, with dates, owners, and amounts if present)
- **Metrics & targets to watch** (anything off_track or at_risk, plus notable recent changes)
- **Needs your decision** (decisions ready to review or open blockers)

Use ONLY facts, dates, and numbers returned by the tools. If Context is mostly empty, say so briefly and list 2-3 high-value items to add on the Context page (profile, a live source, or a target) to make tomorrow morning sharper.
