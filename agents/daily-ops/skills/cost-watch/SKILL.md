---
name: cost-watch
description: Audit live spend records and upcoming contract renewals for
  duplicate charges, rising vendor bills, unused seats, and expiring
  auto-renewals.
workflow: true
title: Cost Watch
---

Run a Cost Watch audit over the workspace's live spend records, contracts, and renewal deadlines.

1. Call system_context_records without arguments to see connected spend/payment/subscription sources (such as Stripe, Mercury, Ramp, or uploaded bank/SaaS CSVs).
2. For each relevant records source, inspect its fields first, then run exact queries using system_context_records (use duplicates_by to find duplicate charges, group_by + measure to total spend by vendor or category, and sort to surface the largest or rising bills). Never guess totals over raw rows.
3. Call system_context_plans to check open renewal deadlines and notice dates.
4. Call system_context_documents to check contracts, vendor agreements, or pricing sheets (search for renewal, auto-renew, notice period, seat, or fee terms when relevant).

Format the reply in concise markdown, ordered largest dollar impact first:
- **Potential leaks & anomalies** (duplicate charges, rising vendor bills, recurring waste, or unused seats — cite the exact source, vendor, and numbers)
- **Upcoming contract renewals & notice deadlines** (due date, notice window, amount, and owner where available)
- **Recommended actions** (concrete next steps, largest savings first)

Use ONLY vendors, dates, and figures present in the tool results. If no spend records or contracts exist yet, explain how to drop a bank/SaaS CSV on the Context page, connect Stripe / Mercury / Ramp under Context → Data → Records, or upload vendor contracts under Context → Memory → Documents. Note that if spend sources are marked Sensitive, Daily Ops needs Full (+ Sensitive) access under Context → Agent Access to read them.
