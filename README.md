# LoopEngine

**Open-source AI Operations & Approval Control Plane for production agents.**

Launch turnkey agents from **Packs** or define your own in TypeScript — then run them with **deterministic code guards** (not prompt promises), **conditional approval policies**, **rich `ToolPreview` human-in-the-loop reviews** across Console, Slack, Telegram, Lark, Email, and Webhooks, a global **Safe Mode** kill-switch, a **Policy Simulator**, and a **cryptographically hash-chained audit trail**.

Callable over plain HTTP + Server-Sent Events from any stack — Rails, Next.js, Python, Go, Laravel, or Node — with a live **OpenAPI 3.1** specification at `GET /openapi.json`.

---

## Why LoopEngine

Most AI agent frameworks stop at the prompt-and-tool loop. The moment an agent touches real money, customer communications, or production APIs, prompt instructions like *"ask before issuing refunds over $50"* are not enforceable controls.

LoopEngine separates **model reasoning** from **hard execution enforcement**:

```text
Model proposes tool call
  │
  ├─► 1. Ajv JSON-Schema validation (strict input check)
  ├─► 2. Global Safe Mode & Conditional ActAuth rules (allow / ask / deny)
  ├─► 3. Disk-loaded hooks/ beforeToolCall (deterministic TypeScript guards: hard caps, split-refund detection, rate limits)
  ├─► 4. Rich ToolPreview + Durable Human Approval (Console Inbox, Slack, Telegram, Lark, Email, Signed Webhook)
  ├─► 5. Tool execution
  ├─► 6. hooks/ afterToolCall (deterministic PII redaction & output scrubbing)
  └─► 7. Hash-chained tamper-evident Audit Trail + Run Trace

Model writes a reply to the customer
  │
  ├─► hooks/ beforeReply (rewrite or block: card numbers, secrets, a refund promised that no refund backs up)
  └─► Audit Trail (each rewrite or block, as a guard's decision)
```

Outside text (a customer's message, a webhook's payload, an email or page an app returned) is screened for instructions aimed at the agent (`AgentConfig.inputScreen`: `flag` by default logs `input:flagged`; `ask` makes the rest of that turn ask before changing anything). A tool marked `untrusted: true` (every MCP app tool is) has its results wrapped in `<untrusted>` tags that the model is told to treat as data. Pass `customer_id` on a message or task run to tie it to the customer it's for: guards get `customerId` and `pastCalls(tool, days)` for per-customer limits, and `GET /customers/:id/activity` shows what was done for them.

| Capability | Prompt-only Agents / Bots | Raw Agent SDKs (Vercel AI, LangChain) | **LoopEngine** |
| --- | --- | --- | --- |
| **Hard guardrails before tools run** | Prompt instructions (probabilistic) | DIY per project | Built-in `SafeRuleSet` + conditional `actauth` + disk-loaded TS `hooks/` |
| **Durable human approvals** | Ad-hoc or none | DIY state machine + UI | Live & durable resumable checkpoints, `ToolPreview`, edit-before-approve |
| **Multi-channel approval delivery** | Single app or none | DIY webhooks/bots | Console Inbox, Slack, Telegram, Lark, Email, signed Webhooks out of the box |
| **Emergency Safe Mode & Simulator** | None | DIY | One-click global Safe Mode + dry-run Policy Simulator |
| **Turnkey vertical bundles (Packs)** | Prompt templates | Boilerplate repos | Installable **Packs** (tools + hooks + rules + skills + `defaultAgent`) with 1-click launch |
| **Tamper-evident Audit & Evals** | Basic logs | External SaaS | Built-in SHA-256 hash-chained audit log, traces, feedback & workflow evals |
| **Backend integration** | Locked to one UI/vendor | JS/Python library only | Self-hosted HTTP + SSE Control Plane + OpenAPI 3.1 (use from any language) |

**No magic, no lock-in:** every agent is a plain TypeScript folder (`agents/<name>/`), every Pack installs reviewable files into your repo (three-way merged on upgrade), and every model provider (Anthropic, OpenAI, Gemini, DeepSeek, Kimi, GLM, xAI, Meta) is wired cleanly.

---

## Quick start

```bash
npx create-loopengine my-agents
cd my-agents
npx loopengine dev
```

Open `http://localhost:8787` to launch the **LoopEngine Control Plane Console**.

### Option 1: Launch a ready-made agent from a Pack (1 click)

A **Pack** bundles everything an operational agent needs for a job: tools, deterministic `hooks/` guards, conditional `actauth` rules, `SKILL.md` playbooks, non-secret settings, and a `pack.defaultAgent` starter identity.

Try the Shopify Support Agent ([`@loopengine-co/agent-shopify-support`](https://www.npmjs.com/package/@loopengine-co/agent-shopify-support), from the preset `@loopengine-co/preset-shopify`; its source is in `packages/`). It starts on a local practice store, so no real money moves; set its **Store connection** to `shopify` or `stripe` (with `SHOPIFY_STORE_DOMAIN` + `SHOPIFY_ADMIN_TOKEN`, or `STRIPE_SECRET_KEY`, in the agent's settings) for real order lookups and refunds. Its return labels and customer replies stay practice-only:

1. Open **Hire an agent** in the sidebar (`/agents?view=hire`), or click **Hire from a Pack** on Day-1 Home. It's listed under **LoopEngine for Shopify**, which every workspace offers unless it's hidden there; add other presets or agents in the box at the bottom.
2. Click **Hire**, choose its features (each lists the tasks it brings) and store settings (auto-approve refund threshold, hard refund cap, return window), then **Hire agent**.
3. Or call the atomic HTTP launch endpoint directly:

```bash
curl -X POST http://localhost:8787/packs/launch \
  -H 'content-type: application/json' \
  -u "$LOOPENGINE_ADMIN_AUTH" \
  -d '{
    "spec": "@loopengine-co/agent-shopify-support",
    "config": {
      "storeName": "Acme Store",
      "currency": "USD",
      "refundAutoLimit": 50,
      "refundHardCap": 500
    }
  }'
```

This validates the Pack manifest and settings fail-closed, scaffolds `agents/shopify-support/`, installs the Pack's tools, `refund_guard.ts` + `pii_redactor.ts` hooks, skills, and conditional rules, registers the agent live, and records an audit event.

### Option 2: Define your first agent

Create a custom agent from the console (**+ New agent**) or via the CLI:

```bash
npx loopengine add-agent weather-agent
# -> Created agents/weather-agent/index.ts
```

The simplest possible agent is one file:

```ts
import type { AgentConfig } from 'loopengine'

export const config: AgentConfig = {
  name: 'weather-agent',
  displayName: 'Weather Ops',
  systemPrompt: 'You answer questions about the weather.',
  model: { provider: 'anthropic', model: 'claude-sonnet-5-5' }, // reads ANTHROPIC_API_KEY
}
```

Tools (`tools/index.ts`), deterministic guards (`hooks/index.ts`), skills (`skills/*/SKILL.md`), and permission rules (`actauth.yml`) are automatically discovered from the agent's folder.

### Option 3: Call from any backend (HTTP + OpenAPI 3.1)

Every agent is callable over plain HTTP from Rails, Next.js, Python, Go, or Laravel. Inspect the full schema at `GET /openapi.json`.

```bash
# 1. Send a message to an agent
curl -X POST http://localhost:8787/agents/shopify-support/messages \
  -H 'content-type: application/json' \
  -d '{"sessionId": "ticket-42", "message": "Refund $120 for order ORD-1001 — damaged item"}'

# When a conditional rule requires human sign-off, LoopEngine pauses durably (HTTP 202)
# with a structured ToolPreview (summary, impact, fields, diff, links) and a pendingId.

# 2. Approve (or edit args and approve, or deny) from your app, Slack, Email, or Inbox:
curl -X POST http://localhost:8787/pending-approvals/<pendingId>/resolve \
  -H 'content-type: application/json' \
  -d '{"decision": "approve", "by": "ops@acme.com"}'
```

---

## Admin UI

Run `npx loopengine dev` (or `npx loopengine serve`) and open `http://localhost:8787` for the **Control Plane Console**, organized into three clear areas:

| Area | Page | What you do |
| --- | --- | --- |
| **Operate** | **Home** (`/`) | Day-1 Agent-first onboarding (launch from a Pack, create an agent, or describe a workflow). Day-30 Control Strip: global **Safe Mode** toggle, 7-day KPIs (waiting approvals, autonomy rate, run health, model spend), inline approvals, and latest runs. |
| **Operate** | **Inbox** (`/inbox`) | Triage every waiting approval and question with rich `ToolPreview` cards, impact/agent filters, keyboard shortcuts, edit-before-approve, and auto-approve limit hints. |
| **Agents** | **Tasks & Goals** (`/tasks`, `/goals`), under each agent | Have a repeatable process in mind? Plan, draft, test (with Safe Mode on), publish versioned tasks, attach schedules/webhooks, run evals, and self-improve from human feedback. Task addresses (`/tasks`, `/agents/:name/tasks/…`, `/hooks/tasks/<token>`) replace the older `workflows` ones, which keep working. |
| **Govern** | **Policies & Guards** (`/policies`) | Workspace-wide Safe Mode, visual **Only when** conditional rule builder, live disk-loaded hook guard status, threshold bands, and the **Policy Simulator** to dry-run any tool call before going live. |
| **Govern** | **Audit Trail** (`/audit`) | Cryptographically hash-chained log of every tool call, guard block, approval decision, and config change — with one-click chain verification, outcome filters, and JSON/CSV export. |
| **Agents** | **Agents** (`/agents`, `/agents/config`) | **Your agents** and **Hire an agent** (`/agents?view=hire`): hire a ready-made agent in one click, from presets (LoopEngine for Shopify, or your own) and the workspace's own agents; add a preset or agent by name; or start from scratch. Manage every agent's instructions, model, tools, skills, permissions, schedules, workflows, apps/packs, messaging, and per-agent secrets. Chat live in **Playground** (`/playground`). |
| **Configure** | **Apps & Abilities** (`/config?section=apps`) | Connect workspace MCP Apps (Slack, Gmail, Stripe, etc.), browse official abilities, or install and upload private abilities. (`/config?section=packs` now opens Hire an agent.) |
| **Configure** | **Channels & API** (`/channels`) | Configure Slack, Telegram, Lark, Email, and signed Webhooks, inspect recent webhook deliveries, and copy ready-to-run `curl`, Ruby, and JS snippets. |

Every console view reads from the exact same API and policy evaluation path that `runAgent()` executes — zero drift between UI and runtime.

---

## Human in the loop

Risky tool calls (`actauth` `ask` rules, Safe Mode overrides, or a `beforeToolCall` hook escalating to `ask`) and agent questions both flow through one unified approval system:

- **Live** — interactive sessions (CLI, Playground, SSE `/messages/stream`) pause in place and resume immediately on decision.
- **Durable** — asynchronous runs (webhooks, schedules, API triggers) return `202` with a resumable checkpoint (`core/durable-approvals.ts`, file or Redis backed) and notify approvers across your configured channels, resuming minutes or days later without holding a process open.

### Rich `ToolPreview` + Edit-before-Approve

Tools can return a structured `ToolPreview` (`summary`, `impact: 'low' | 'medium' | 'high'`, labeled `fields`, `before`/`after` `diff`, and clickable `links`). Approvers always see both the human-readable preview **and** the raw tool arguments, and can edit arguments before approving (re-validated against the tool's JSON schema, conditional rules, and hooks before execution).

### Built-in notification channels

| Channel | What it does |
| --- | --- |
| `webhook` | Signed HMAC-SHA256 POST (`X-Actauth-Signature`) with retry & delivery log |
| `slack` | Interactive Block Kit approval cards with Approve/Deny buttons + thread Q&A + approver allowlists |
| `telegram` | Interactive inline-keyboard approval cards and thread replies |
| `lark` | Lark/Feishu interactive approval cards |
| `email` | Resend / SendGrid / Postmark or custom `sendEmail`, with signed expiring decision links |
| `database` / `redis` | Persist or enqueue pending approvals for your own worker/dashboard |

Every notification includes a signed, single-use **decision page** link (`/decide/<token>`, valid 7 days) so reviewers can approve, edit, or deny without building a custom frontend. See [`HUMAN_IN_THE_LOOP.md`](HUMAN_IN_THE_LOOP.md) for the complete guide.

---

## Ability system

LoopEngine has three clear building blocks for giving agents capabilities:

- **App** — a remote MCP or OAuth service connected once for the workspace (Gmail, Slack, Stripe, Shopify), where each agent selects which tools it gets.
- **Pack** — a turnkey vertical bundle for a complete job (`loopengine.ability.json` with a `pack` section): selectable features, non-secret `configFields`, `tools/`, deterministic `hooks/` guards, conditional `actauth/rules.yml`, `skills/`, optional `pack.sandbox` marker, and `pack.defaultAgent` for 1-click agent launch.
- **Ability** — a focused bundle of tools, hooks, skills, and permission rules installed directly into an agent.

```bash
# Install an ability or Pack onto an existing agent
npx loopengine add-ability <spec> --agent shopify-support

# Three-way merge upgrade (preserves your local edits; marks conflicts cleanly)
npx loopengine upgrade-ability <abilityName> --agent shopify-support

# Safe uninstall (refuses to delete locally edited files unless --force)
npx loopengine remove-ability <abilityName> --agent shopify-support
```

`<spec>` can be an npm package, private scoped registry package, git URL, local `file:` path, or workspace upload. Files copy directly into `agents/<name>/` so every tool, guard hook, skill, and rule is reviewable in git. Secrets are never stored in Pack config — they are declared in `env` and stored exclusively in `.env` / `SecretStore`. See [`ABILITIES.md`](ABILITIES.md) for authoring and publishing Packs & abilities.

---

## Presets: ready-made agents for a business

A **preset** is a named set of ready-made agents ("LoopEngine for Shopify", "LoopEngine for Everymarket"), published as a package with a `loopengine.preset.json`:

```json
{
  "title": "LoopEngine for Everymarket",
  "tagline": "Ready-made agents for Everymarket's stores.",
  "agents": [{ "spec": "@everymarket/agent-cs" }, { "spec": "@everymarket/agent-ads" }]
}
```

Each agent is a package with a `pack` section; its `pack.role` ("Shopify Support Agent") titles its card on **Hire an agent**, and `pack.summary` says what it does. Presets and agents can be public, or private in your npm registry or GitHub org (set up as a private ability source). A workspace offers the presets in `LOOPENGINE_PRESETS` (comma-separated specs); without it, the ones LoopEngine ships (LoopEngine for Shopify).

## Scheduled tasks

One built-in scheduler (`core/scheduler.ts`) runs workflows or prompts on a timer — once (`run_at`) or recurring (`every: "1h"`, daily at `at: "09:00"`, weekly with `weekday: "monday"`) in the workspace's time zone (`LOOPENGINE_TIME_ZONE`), DST-safe and crash-resilient.

Agents can also self-schedule via built-in `system_schedule_task`, `system_list_scheduled_tasks`, `system_check_scheduled_task`, and `system_cancel_scheduled_task` tools (set `selfScheduling: false` on `AgentConfig` to disable). Behind a hosting platform, `GET /internal/activity` reports `nextWakeAt` and `POST /internal/scheduler/tick` fires due tasks.

## Workspace context

Every run is told today's date (in the workspace's time zone, and in UTC) and the workspace's name (`LOOPENGINE_WORKSPACE_NAME`, else from `LOOPENGINE_PUBLIC_URL`), after the agent's own prompt. `LOOPENGINE_WORKSPACE_FACTS=off` turns that off.

Agents share one context: short, dated notes (`kind`, its tag; `text`; `about` tags; `link`) any agent can write with `system_context_note` and find with `system_context_search`, so what one agent learns is there for the others. Each finished scheduled task and workflow run leaves a `run` note on its own. A note's tag is never the name of a kind of context: `metrics`, `insight`, `data` and `records` on a note are saved (and read, for older notes) as `report`. An agent's `context` setting limits the tags it reads and writes (`context: { read: ['metrics', 'report', 'release'], write: ['report'] }`), or `false` leaves the tools out. A source's tag works the same way for what it brings in (`metrics` for a metrics source, `report` for a notes source, `records` for a records source, or a narrower one like `sales`); `data` and `records` are the same in a scope. `GET /context/notes` lists them (`query`, `kind`, `about`, `from`, `to`, `limit`).

A workspace's context, whether the workspace is a business, a team or one person's own work, comes in six kinds, and every fact has one place. The console's **Context** page has a tab for each, after an **Overview**, and each tab says where its content comes from and lists the sources that bring it in:

| Tab | Holds | Comes from |
| --- | --- | --- |
| Overview | Not a kind of context: what **needs you** (every draft to approve, targets off track, deadlines overdue or due soon, decisions to check, what checks found) and **coverage**: each area of the work (sales and customers, money, support, operations, team, marketing) with its owners, sources, checks, targets, plans and documents, what's missing, or marked not relevant | The other tabs |
| Profile | What this work is (the Goals page's About, with its kind: a kind of business, a team, or one person's work), and **people**: each person's role, the areas they own, other things they own (a vendor, a customer) and what they approve; names and roles only | People |
| Plans | **Targets**: a metric at least or at most a value a day, week or month (a budget is an at most target), optionally for a goal, with its status (on track, at risk, off track) computed from the metrics and the forecast. **Projects, deadlines, commitments and decisions**, each with an owner, a due date and its state (overdue, due soon, to review) computed; a decision has the result it should bring, and its outcome once known | People, Context Builder's targets, the Library's dates, agents' proposals (`system_propose_plan`) |
| Metrics | Numbers over time, with each one's chart and forecast | Its metrics sources, checks |
| Notes | Dated facts in words: facts, decisions, reports, reviews, finished runs | People (+ Teach), agents, finished tasks, checks, its notes sources |
| Records | An app's rows (payments, seats, tickets), read live and never kept, except an uploaded CSV; and the checks over them | Its records sources |
| Library | Contracts, policies, price lists and briefs, as text (pasted, or a .txt or .md file, up to 300,000 characters), each with a tag that decides which agents read it. **Find dates** has the model read a contract's terms once and proposes its end and its last notice date as deadlines on Plans | People |

A source is a JSON API. A **metrics** source keeps the numbers picked from the answer as metrics, exactly, with no model and no note (a list of dated rows, like npm's last month, brings its history at once). A **notes** source (`mode: 'digest'`) hands the whole answer, what to look for (`lookFor`), its own earlier notes and the workspace's metrics to its model, which writes a note on what changed and what stands out: one model call a run. Only the picked numbers are kept, never an app's records. Agents query metrics, period totals and comparisons with `system_metrics`, get a computed forecast (trend and weekday pattern, with an 80% range) from `system_metrics_forecast`, and read the profile and targets with their status through `system_targets`. A source's key is its own, or a saved workspace key (`auth.keyFrom`). The console's **Keys** page (Govern & configure → Keys) lists the workspace's keys, the ones saved there and any its sources and HTTP tools use, with what uses each; a value is typed once and never shown again. Each key is tied to the sites it may be sent to, and a source never sends it anywhere else. Context Builder asks for a key it needs with an Add key card, never in the chat.

A **records** source (`mode: 'records'`) says where an app's rows are: an API's list (one page, numbered pages, a next link on the same site, or a cursor; `{from_date}`, `{to_date}`, `{from_unix}`, `{to_unix}` in its address), or an uploaded CSV. Agents ask it questions with `system_records` (filters, count, sum, average, min, max, by group, duplicates, sorting), answered exactly with a few rows as evidence; an API's rows are never kept, and `columns` limits what agents see. **Checks** run over a records source on a schedule, with no model, and write what they find as a `check` note with its amount, keeping the count and amount as metrics: `duplicates`, `unused`, `increases` (price rises), `recurring` (what is charged every month) and `over_limit` (rows breaking a rule). The Weekly business review example reads them for its Costs and holes section.

Agents read the team with `system_people` (scope word `people` or `about`), the plans with `system_plans` (`plans`), the documents with `system_library` (each document's tag), and the gaps with `system_coverage`; `system_propose_plan` leaves a plan item for a person to keep. The Weekly business review uses all of them, and ends with the blind spots coverage shows.

**Context Builder**, a panel on that page, sets sources up for an admin who doesn't know what to add: they say which apps they use and what they want to watch; it looks at the agents, the APIs their HTTP tools already call and the existing sources, tests endpoints, works area by area through the coverage gaps and proposes sources (metrics for the history, notes for the why, records for an app's rows, each with its area), checks over records (each with what it would find today), and targets chosen from the metrics' history, all as drafts. A draft never runs until the admin approves it. It runs on the workspace's model, never fetches this machine or a private network, and uses a saved key only on a host an HTTP tool already sends that key to. `LOOPENGINE_CONTEXT_BUILDER=off` turns it off.

---

## Running an agent

```bash
npx loopengine run shopify-support --session s1 "Check order ORD-1001"
npx loopengine serve   # HTTP Control Plane & API on :8787
npx loopengine dev     # Same server with tsx watch auto-reload
```

You can also invoke `adapters/cli.ts` or `adapters/http.ts` directly with `tsx`, stream SSE events via `POST /agents/<name>/messages/stream`, or build custom frontends with `core/client.ts` and the typed `LoopEvent` protocol ([`PROTOCOL.md`](PROTOCOL.md), `protocol/loop-event.schema.json`, and `examples/chatbox/react` / `vue`).

---

## Wiring a real model

Declare `AgentConfig.model` (or configure API keys in **Models** in the console) and LoopEngine constructs the model client automatically:

| `provider` | Env var | `model` required? |
| --- | --- | --- |
| `'anthropic'` | `ANTHROPIC_API_KEY` | no (defaults to `claude-sonnet-5-5`) |
| `'openai'` | `OPENAI_API_KEY` | yes |
| `'gemini'` | `GEMINI_API_KEY` | yes |
| `'deepseek'` | `DEEPSEEK_API_KEY` | yes |
| `'kimi'` | `MOONSHOT_API_KEY` | yes |
| `'glm'` | `GLM_API_KEY` | yes |
| `'xai'` | `XAI_API_KEY` | yes |
| `'meta'` | `META_API_KEY` | yes |

You can override available model lists per provider with a `models.yaml` file (`LOOPENGINE_MODELS_FILE`), or export a custom `createModelCall(): ModelCall` from your agent for custom gateways or deterministic test mocks.

**When a model fails or costs too much:**

```ts
model: {
  provider: 'anthropic', model: 'claude-sonnet-5-5',
  maxRetries: 3,          // retries of a rate-limited, overloaded or dropped request (default 3)
  timeoutMs: 120_000,     // each request's time limit
  fallbacks: [{ provider: 'openai', model: 'gpt-6-luna' }], // answers when it still fails that way
},
spendCap: { dailyUsd: 20, monthlyUsd: 300 }, // over the workspace's caps (Models page)
```

A fallback answers only for a failure that passes (HTTP 408/409/429/5xx, a dropped connection, a timeout), never for a bad request; the run logs `model:fallback` and prices the call as the model that answered. At a spend cap (a rolling 24 hours or 30 days, priced from `models.yaml`), the run stops before its next model call with `stopReason: 'spend_cap'`.

---

## Built on

| Module / Package | Responsibility |
| --- | --- |
| [`actauth`](https://www.npmjs.com/package/actauth) | Conditional permission gating (`allow` / `ask` / `deny`) with live and durable approval hooks |
| `core/tool-guards.ts` | `SafeRuleSet`, Ajv schema validation, timed `beforeToolCall` / `afterToolCall` / `beforeReply` guard execution, idempotency keys |
| `core/safe-mode.ts` | Global Safe Mode kill-switch (forces human approval on non-read-only actions workspace-wide) |
| `core/durable-approvals.ts` | Resumable `TurnCheckpoint` / `CheckpointStore` (file or Redis) for async approvals |
| `core/audit-store.ts` | SQLite-backed SHA-256 hash-chained audit trail with cryptographic verification |
| `core/budget.ts` / `core/compaction.ts` / `core/recovery.ts` | Context-window budget tracking, tail-preserving compaction, and prompt-too-long recovery |
| `core/sessionknit.ts` / `core/session-store.ts` | Durable session logs (file, SQLite, or Redis) with crash recovery |
| `core/skillgarden/` | `SKILL.md` discovery, budgeted indexing, and lazy loading |
| `core/toollane.ts` | Parallel vs. solo tool-call execution scheduling |
| `core/mcp-abilities.ts` / `core/mcpplug.ts` | MCP App & gateway tool integration |

---

## Deployment

```bash
docker compose up --build
```

Runs the HTTP Control Plane alongside Redis. For production deployments, set `LOOPENGINE_ADMIN_AUTH`, `REDIS_URL`, `LOOPENGINE_PUBLIC_URL`, and your provider API keys.

Incoming calls that change something, and webhook calls, are limited per client: `LOOPENGINE_RATE_LIMIT_PER_MINUTE` (default 300, `0` for off) answers 429 with `Retry-After` past it. Behind a proxy, set `LOOPENGINE_TRUST_FORWARDED_FOR=1` so each client counts by its own address (a hosted workspace with `LOOPENGINE_TRUSTED_PROXY_SECRET` does this already).

### Hosting behind a platform

| Setting | What it does |
| --- | --- |
| `LOOPENGINE_ADMIN_AUTH` | The server's admin login, as `user:password`: every request (the console, the API, Pack launch, ability installation) sends it as HTTP Basic auth. Unset, the server is open to anyone who can reach it. It has full access, so keep it on your server; on LoopEngine Cloud, apps use API keys from the workspace dashboard instead. |
| `LOOPENGINE_TRUSTED_PROXY_SECRET` | Verifies signed `X-LoopEngine-Identity` headers (`signProxyIdentity`) with role-based access (`admin`, `operator`, `approver`, `viewer`) and enables `GET /internal/activity`. |
| `LOOPENGINE_EXIT_ON_CODE_CHANGE=1` | Gracefully drains and exits after Pack launch or ability code changes so your supervisor/platform restarts cleanly. |
| `LOOPENGINE_USAGE_LOG` | Emits JSONL token/cost usage records per model call (or call `setUsageSink()` in code). |
| `setSecretStore()` | Swap the default `.env` `FileSecretStore` for AWS Secrets Manager, Vault, or any custom secret backend. |

`GET /healthz` returns `{"ok":true}` with no auth (and `503` while draining). `deploy/workspace/Dockerfile` serves a mounted workspace at `/workspace`.

---

## License

LoopEngine is open source under the [MIT License](LICENSE): use, change, self-host, and redistribute it for anything, commercial use included.

Third-party software included in LoopEngine keeps its own license — see `package.json` and vendored notices.
