---
name: daily-report
description: Operations scorecard covering metric trends, target progress,
  recent agent runs, decisions due for review, and open deadlines.
workflow: true
title: Daily & Weekly Report
---

Write a concise Daily & Weekly Operations Report from the workspace's shared Context.

1. Call system_context_targets to review the workspace profile and every target with its current period, projection, and status (on_track, at_risk, off_track).
2. Call system_context_metrics (list), then query key metrics for 7-day comparisons (and call system_context_metrics_forecast when a key metric has at least 7 days of history and a trend matters).
3. Call system_context_plans to check open deadlines, projects, and decisions whose review date has arrived (state: to_review).
4. Call system_context_search (limit 25) to capture notable changes, releases, customer feedback, and completed agent workflow runs.

Format the reply in clean markdown:
- **Scorecard (Targets & Metrics)** — current pace vs. target and week-over-week movement
- **What changed** — key updates from notes and completed agent runs
- **Deadlines & decisions to review** — what is slipping or ready for an outcome check
- **Suggested next actions** — 2 to 4 concrete follow-ups

If you uncover a clear untracked deadline or follow-up decision backed by numbers, you may optionally propose it with system_context_propose_plan (it waits for human approval on Context → Plans). Use ONLY real data from the tools.
