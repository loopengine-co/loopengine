---
name: order-status-inquiry
title: Order Status Inquiry
description: Look up an order for {{storeName}} and prepare a helpful customer update
workflow: true
tools:
  - lookup_order
  - send_customer_reply
parameters:
  order_id:
    description: Customer order number
    required: true
  customer_email:
    description: Customer email address
    required: true
  customer_message:
    description: What the customer asked
    required: false
---

Look up order `$order_id` for {{storeName}} using `lookup_order`.
Summarize the order status, line items, and tracking number clearly, then use `send_customer_reply` to draft a warm update to `$customer_email`.
