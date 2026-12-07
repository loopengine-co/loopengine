---
name: handle-return
title: Handle Return Label Request
description: Verify return window ({{returnWindowDays}} days) and generate a prepaid return label
workflow: true
tools:
  - lookup_order
  - create_return_label
parameters:
  order_id:
    description: Customer order number
    required: true
  sku:
    description: SKU being returned
    required: true
  reason:
    description: Return reason
    required: false
---

Look up order `$order_id` for {{storeName}} and confirm the SKU `$sku` belongs to the order within the {{returnWindowDays}}-day return window.
Call `create_return_label` for `$order_id` and `$sku`.
