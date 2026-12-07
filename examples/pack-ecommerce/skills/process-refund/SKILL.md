---
name: process-refund
title: Process Customer Refund
description: Verify order eligibility and issue a policy-gated refund for {{storeName}}
workflow: true
tools:
  - lookup_order
  - issue_refund
parameters:
  order_id:
    description: Customer order number
    required: true
  amount:
    description: Refund amount in {{currency}}
    required: true
  reason:
    description: Reason for the refund
    required: true
---

Look up order `$order_id` for {{storeName}} ({{currency}}) using `lookup_order`.
Verify the order is not already fully refunded and that `$amount` does not exceed the remaining refundable balance.
Auto-approve limit is `{{refundAutoLimit}}` {{currency}} and hard cap is `{{refundHardCap}}` {{currency}}.
Call `issue_refund` with the exact verified amount and clear reason.
