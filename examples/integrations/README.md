# Integrating LoopEngine Into Any Third-Party App

LoopEngine is an **AI Operations & Trust Middle Layer** that exposes one consistent HTTP JSON + SSE + HMAC-signed webhook protocol (`GET /openapi.json`).

- **Node.js / TypeScript backends** can either call a hosted LoopEngine server with `createLoopEngineClient`, **or** embed LoopEngine directly inside their existing server with `createLoopEngineHandler` (`handle`, `middleware`, or `fetchHandler`).
- **Any other stack (Ruby on Rails, Python, Go, PHP, Java, C#)** connects to LoopEngine Cloud or a self-hosted LoopEngine container over standard HTTP JSON + signed webhooks—no Node runtime required inside your app.

## Examples

| Stack | Files | Pattern |
|---|---|---|
| **Next.js (App Router + React)** | [`nextjs/route.ts`](./nextjs/route.ts), [`nextjs/ApprovalCard.tsx`](./nextjs/ApprovalCard.tsx) | Embedded `fetchHandler` + `createLoopEngineClient` + `ToolPreview` UI |
| **Vue 3 (Composition API)** | [`vue/useLoopEngine.ts`](./vue/useLoopEngine.ts), [`vue/ApprovalInbox.vue`](./vue/ApprovalInbox.vue) | `createLoopEngineClient` + SSE streaming + `ToolPreview` approval inbox |
| **Ruby on Rails** | [`rails/loopengine_client.rb`](./rails/loopengine_client.rb), [`rails/loopengine_callbacks_controller.rb`](./rails/loopengine_callbacks_controller.rb), [`rails/_approval_card.html.erb`](./rails/_approval_card.html.erb) | Stdlib `Net::HTTP` client + signed callback controller + ERB `ToolPreview` partial |
| **Python (FastAPI)** | [`python/loopengine_client.py`](./python/loopengine_client.py), [`python/fastapi_app.py`](./python/fastapi_app.py) | `httpx`/stdlib client + FastAPI webhook receiver with constant-time HMAC check |
| **Go (stdlib)** | [`go/client.go`](./go/client.go), [`go/callback_handler.go`](./go/callback_handler.go) | Zero-dependency Go client, `ToolPreview` structs, `net/http` callback handler |
| **PHP (Laravel)** | [`php/LoopEngineClient.php`](./php/LoopEngineClient.php), [`php/LoopEngineCallbackController.php`](./php/LoopEngineCallbackController.php) | Laravel HTTP client + signed callback controller |

## The 4 Touchpoints (Same Across Every Language)

1. **Start a workflow or send a message:**
   `POST /agents/:agent/workflows/:workflowId/run` (with `callback_url` & `decisions: "callback"`) or `POST /agents/:agent/messages`.
2. **Receive signed callbacks:**
   Verify `X-LoopEngine-Signature: t=<unix>,v1=<hex>` (`HMAC-SHA256(secret, "<t>.<rawBody>")`) and read `X-LoopEngine-Event` (`run.started`, `run.awaiting_approval`, `run.done`, `run.failed`, `workflow.ready_to_improve`).
3. **Approve, edit arguments, or deny:**
   Render `pending[].preview` (`summary`, `impact`, `fields`, `diff`, `links`) in your app UI (or link directly to LoopEngine's signed `decideUrl`), then call `POST /pending-approvals/:pendingId/resolve`.
4. **Close the quality loop:**
   Send human edits or thumbs-up/down via `POST /agents/:agent/runs/:runId/feedback` to feed LoopEngine's replay evals and Self-Improve workflow.

## OpenAPI Schema

Every LoopEngine server (and embedded `createLoopEngineHandler`) serves its OpenAPI 3.1 schema at:

```bash
curl http://localhost:3000/openapi.json
```
