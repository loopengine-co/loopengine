# LoopEngine Architecture & User Guide

LoopEngine is an **AI Agent Operations & Control Platform**. It organizes daily work around a continuous loop:

```text
  Workspace Context  ──▶  Focused Agents  ──▶  Inbox & Channels
  (what you know)        (Setup · Tools ·     (approvals, answers,
                          Skills · Guards)     results & traces)
         ▲                                          │
         └──────────  Evaluate & Self-Improve  ◀────┘
                      (dry-runs, LLM Judge, skill-aware updates & auto-rollback)
```

Everything in LoopEngine is backed by plain, git-reviewable files (`agents/<name>/`, `.env`, `policies.md`) paired with a browser console so admins can configure, run, govern, and improve agents without editing code files.

---

## 1. Repository & Runtime Structure

```text
loopengine/
├── core/                  # Runtime engine (framework-agnostic TypeScript)
│   ├── run-agent.ts       # Agent execution loop, tool dispatch, actauth enforcement
│   ├── spaces.ts          # Multi-space scoping (Default + custom spaces)
│   ├── scheduler.ts       # Cron / interval recurring run scheduler
│   ├── agent-jobs.ts      # Agent eval jobs, versions, skill snapshots, self-improve state
│   ├── agent-runs.ts      # Run records, traces, replay data
│   ├── agent-triggers.ts  # Webhook & event triggers
│   ├── audit-store.ts     # Hash-chained tamper-evident audit log
│   ├── context/           # Space Context (profile, space-scope, jobs, job-suggest, job-draft, job-runs, library documents, access)
│   ├── channels/          # Unified inbound & outbound messaging (Slack, Telegram, Lark, Email, Webhook)
│   ├── gateways/          # External tool gateways (Composio, Scalekit, Nango, Arcade)
│   ├── mcp/               # MCP app catalog, OAuth, workspace app store & per-agent tool selection
│   ├── model-calls/       # LLM provider adapters (OpenAI, Anthropic, Gemini, DeepSeek, Kimi, GLM, xAI, Meta)
│   ├── security/          # Code guards (hooks), Safe Mode, spend caps, approval links, secret store, roles
│   ├── sessions/          # Session storage (File / SQLite / Redis), context compaction, crash recovery
│   ├── skillgarden/       # On-demand SKILL.md discovery, indexing, and token-budget loading
│   ├── system-tools/      # Built-in tools (ask_user, system_context_documents, schedule tools, read_file, read_skill_file)
│   ├── system-agents/     # Built-in helper agents (Interviewer & candidate templates)
│   └── utils/             # Schema helpers, time zones, vector search
├── web/                   # Browser Console pages, admin services & HTTP route modules (`web/http/`)
├── adapters/              # HTTP + SSE server (`adapters/http.ts`) and CLI entrypoints
├── bin/                   # `loopengine` CLI (`add-agent`, `add-subagent`, `run`, `serve`, `dev`)
├── agents/                # Agent folders on disk (`agents/<id>/index.ts`, `skills/`, `tools/`, `actauth.yml`, …)
└── docs/                  # Architecture & specification docs (`ARCHITECTURE.md`, `HUMAN_IN_THE_LOOP.md`, `PROTOCOL.md`)
```

---

## 2. Core Parts Overview

LoopEngine's primary workspace is built around **four top-level sections** in the left sidebar:

| Section | Route | Purpose |
| :--- | :--- | :--- |
| **Inbox** | `/inbox` | Central operations queue where every approval request, agent question, and run outcome lands automatically. |
| **Context** | `/context` | Shared Space scope — what the space covers, shared rules, in-scope apps & boundaries, recurring jobs (with examples & steps), and uploaded reference documents. |
| **Schedules** | `/schedules` | Recurring run calendar (**Month** & **Week** views) and schedule management — defaults to **This space** with an **All spaces** toggle. |
| **Agents** | `/agents` & `/agents/config` | The workers themselves — each configured with a prompt, on-demand Skills, typed Tools, deterministic Guardrails, Triggers, Channels, and its own Evaluate & Self-Improve loop. |

---

## 3. Context (`/context`)

Context describes a Space's scope: which apps it works with, what recurring work happens in it, and how that work is done. It is what you build agents from.

### What's on the page

1. **What this space covers**: the Space's description (`profile.ts`) and **Shared rules for this space** (`space-scope.ts`). Both are injected directly into the system prompt of every agent run in that Space (unless its Context Access is `Off`).
2. **Apps in this space** (`space-scope.ts`): which of the workspace's connected MCP apps are in scope, with what agents here may read and change with each (also injected into agent runs). Apps are connected once for the workspace (Configure → Apps); **Build an agent** in a Space offers only its picked apps, or every connected app until it picks some.
3. **Work in this space** (`jobs.ts`): the recurring jobs. Each opens as its own page (`/context?job=<id>`) with:
   - facts: how often, who does it today, what starts it, which apps it uses;
   - **How you do it**: the steps, in your own words;
   - **Rules** and **Hand it to a person when**;
   - **Examples**: real requests and what was done;
   - **Attached** documents (policies, price lists, SOPs).
   With examples but no steps, the workspace model drafts the steps (**Use these steps**, **Edit** or **Write my own**) and asks up to two questions the examples don't settle; each one-click answer becomes a rule or a hand-off (`job-draft.ts`).
   **Who should do this job?** builds a new agent, or adds the job to an existing agent as a skill (`SKILL.md`) it loads on demand — automatically attaching any missing job apps, adding the job's examples as Evaluate test cases, and recording `{ agent, skill }` on the job (`POST /agents/:name/jobs/from-context`). Teaching a correction rule on an agent's **Evaluate** tab syncs that rule back onto the linked Context Job as a verified correction (`from: 'correction'`). You can unlink an agent from a job anytime (**Unlink agent**, `POST /context/jobs/:id/unlink`), and deleting an agent automatically unlinks its jobs.
   **Automate next** names the most ready job: described, with an example, its apps ready, and coming up most often. **Build an agent for this job** seeds the agent's instructions from the steps, rules and hand-offs, offers its apps, uses its examples as the first Evaluate tests, and records the agent on the job.
4. **Documents in this space** (`library.ts` + `pdf-text.ts`): upload `.pdf`, `.txt`, or `.md` files (or paste text) for policies, contracts, price lists, and SOPs. View, mark **Sensitive**, or remove them directly on `/context` (deleting a document also detaches it from any jobs). When a space has readable documents, agents automatically get the untrusted `system_context_documents` tool to search and quote them on demand (zero tool overhead in spaces without documents).
5. **Suggested jobs**: paste a few real emails or messages and the workspace model suggests the recurring jobs it sees (`job-suggest.ts`). Once a week per space it also looks at the agents' own runs for requests they asked a person about or had turned down, and suggests a job when at least 3 look alike (`job-runs.ts`), naming the agent they came from. Click a suggestion's title or **Preview** to inspect its summary and examples first; nothing is added until you click **Add as a job**, which drafts the steps straight away. **Still not sure what to build?** links to the interview (`/interview`).

### Privacy & Access Control (`core/context/access.ts`)

Any Space document can be marked **Sensitive** (or tagged `hr`, `legal`, `payroll`, `private`, `confidential`). Each agent has an explicit Context Access tier (set on the agent's **Guardrails** tab):
- **`Off`**: Agent receives no Space Context in its system prompt and cannot access Space documents.
- **`Standard`** (default): Agent receives Space description, rules, and app boundaries, and can search/read non-sensitive Space documents.
- **`Full (+ Sensitive)`**: Agent can also search and read Space documents marked Sensitive.

---

## 4. Schedules (`/schedules`) & Finding your first agent (`/interview`)

- **Schedules (`/schedules`, `web/schedules-page.ts`)**: Promoted right under Context in the sidebar, opening on a **Month** calendar view with a **Week** toggle beside it (in your workspace time zone). Defaults to **This space**, with a one-click **All spaces** toggle when you have multiple spaces.
- **Find your first agent (`/interview`, `core/system-agents/interviewer.ts`)**: Shown in the sidebar while a space has no agents and linked from `/context` and `/agents`. Works even in a **0-agent workspace** using any configured model key under **Configure → Models**. It asks a short back-and-forth about your work, tools and recurring tasks, ranks up to 3 candidate agents, previews their setup, and creates one with safe defaults (`ask` on mutations).

Agent Radar, which scanned apps, files and Context to suggest agents, was retired; old `/radar` and `/goals` links redirect to `/context`.

---

## 5. Agents (`/agents` & `/agents/config?agent=<name>`)

Each agent lives in its own folder (`agents/<id>/`) and is managed through **5 flat tabs** in the Console:
**`Setup` · `Runs` · `Channels` · `Guardrails` · `Evaluate`** (plus **Chat** in `/playground`).

### 5.1 How to Set Up an Agent (`Setup` tab)

You can create an agent (or expand an existing one) in four ways:
1. **From a Context Job**: Describe a recurring job on `/context?job=<id>` and either click **Build an agent for this job** (seeding instructions, apps, and Evaluate test cases) or **Add it to an agent** (adding it as an on-demand Skill + attaching its apps).
2. **Find your first agent**: Answer a few questions in `/interview` and create the suggested agent.
3. **Build custom agent**: Click **`+`** / **Build an agent** in the sidebar to scaffold a new agent with a name, Space, model, instructions, and starter tools.
4. **Duplicate an existing agent**: Click **Duplicate** on any agent's Setup header to clone its connected apps, custom tools, skills, hooks, and guardrails into a new focused agent with its own system prompt and Evaluate loop.

On the **Setup** tab you configure:
- **Identity & System Prompt (`Edit`)**: Display name, **Space** assignment, and the base **System Prompt** (`agents/<id>/index.ts`) — describing who the agent is and the rules it always follows.
- **How this agent runs**: On-demand **Run now**, **Schedules**, **Webhooks**, and a summary of connected messaging channels.
- **Model (`Edit`)**: Provider (`OpenAI`, `Anthropic`, `Gemini`, `Meta`, `xAI`, `DeepSeek`, `Kimi`, `GLM`), model ID, `maxTokens`, `reasoningEffort`, and **Fallback model** (used automatically if the primary model is rate-limited or down).
- **Limits (`Edit`)**:
  - `maxTurns`: Max model turns per run before stopping.
  - `contextBudgetTokens`: Conversation context window budget before older steps are summarized.
  - `skillIndexBudgetTokens`: Token budget for the on-demand skill index.
- **Skills** & **Tools** sections (detailed below).
- **Delete this agent**: Type the agent ID to permanently delete the agent folder (automatically unlinks any Context Jobs that pointed to it; past run history and audit records are preserved).

---

### 5.2 Skills, Tools (5 Sources), and Rules / Guardrails

#### Skills (`Setup → Skills`)

While the System Prompt describes *who* the agent is overall, **Skills** hold **job-specific playbooks, SOPs, tone guides, and domain rules** stored as Markdown files (`agents/<id>/skills/<skill-id>/SKILL.md`). Powered by **SkillGarden** (`core/skillgarden/`), only skill names and short descriptions are injected into the prompt index; the full body is loaded on demand when a run matches it.

- **Add a skill manually**: Click **Add a skill** to open the skill editor modal (`id`, trigger `description`, and Markdown `body` with live **Write / Preview** toggle).
- **Install from GitHub**: Click **Install from GitHub**, enter `owner/repo` (or a direct GitHub URL to a repo or skill folder), click **Find skills**, tick the skills you want, and click **Install** (private repos use `GITHUB_TOKEN` from `.env`).
- **Read / Edit / Delete**: Every skill card supports previewing, editing, or deleting directly in the browser. Self-Improve also targets and refines individual skills automatically.

#### Tools (`Setup → Tools` — All 5 Tool Sources)

At the top of **Setup → Tools**, the **Active tools on this agent** table lists every tool attached to the agent in one unified view, with **type filter pills** (`All · MCP · HTTP · Code · Gateway · Agent`), type/source badges, effective permission pill (`Runs on its own` / `Asks you first` / `Never runs` / `Depends`), read-only indicator, and quick inline **Edit** buttons for HTTP & Code tools.

Below it, **Add & manage tools** organizes all **5 tool sources** into dedicated tabs:

1. **MCP (`MCP` tab)**
   - Workspace-connected MCP servers (from **Configure → Apps & Gateways → Apps**).
   - Clicking **Add** (or **Choose tools** on an attached app) opens a filterable **Choose tools** popup where you select the exact MCP tools to attach (`Select all` / `Select read-only` / `Clear`) and set each tool's permission (`Allow` / `Ask me` / `Never`). Detaching an app removes it from the agent while keeping the workspace connection intact.
2. **HTTP (`HTTP` tab — Custom HTTP API Tools)**
   - Click **+ Create HTTP tool** to open a modal builder that generates a real typed `agents/<id>/tools/<name>.ts` file without writing code: define snake_case name, typed input fields (`string`/`number`/`boolean`), HTTP method & URL with `{field}` interpolation, headers with `{{ENV_VAR}}` secret references (referencing `{{ENV_VAR}}` automatically reveals inline write-only key inputs right inside the modal and auto-pins the key to the tool's host), optional JSON body, `safe` (read-only) flag, response JSON path, and initial permission.
3. **Code (`Code` tab — Custom TypeScript Code Tools)**
   - Click **+ Write TypeScript code tool** to write or edit a full `ToolDefinition` in `agents/<id>/tools/<name>.ts` directly in the browser (with a starter template loader). Compiled, attached live, and governed by `actauth.yml`.
4. **Gateway (`Gateway` tab — External Tool Gateways)**
   - Backed by `core/gateways/`, supporting **4 providers**: **Composio**, **Scalekit**, **Nango**, and **Arcade**.
   - **Browser-first connection**: The top **Tool Gateways** status card shows all 4 providers with live connection status (`Connected · API key / OAuth / CLI` or `Not connected`) and **Connect / Update / Disconnect** popups — storing credentials safely in workspace `.env` with zero code edits or CLI required.
   - **Add a gateway tool popup**: Click **+ Add a gateway tool**, pick a connected provider and app/integration, filter and check the exact tools you want, and choose permission (`auto` allows read-only tools and asks on mutating ones).
   - **Consistent naming**: Every gateway tool is automatically namespaced by provider as `<provider>_<SLUG>` (e.g. `composio_FIRECRAWL_AGENT_CANCEL`, `scalekit_slack_send_message`, `nango_create-contact`, `arcade_GoogleCalendar_CreateEvent`).
5. **Subagents (`Subagents` tab — Agent as Tool)**
   - Child agents located under `agents/<parent>/subagents/<child>/index.ts` are automatically wrapped via `agentAsTool` and exposed as tools with type **`Agent`**, each keeping its own isolated prompt, skills, tools, and guardrails.

At the bottom of **Setup → Tools**, the collapsible **API Keys & Environment** drawer (`#setup-keys`) shows every env var needed by the agent's connected MCP apps or referenced via `{{ENV_VAR}}` in its Custom HTTP tools, split side by side into **Project-wide** (`.env`) and **This agent** (`agents/<id>/.env`) overrides. Secrets are write-only and never echoed back.

#### Rules & Guardrails (`Guardrails` tab)

Deterministic safety controls enforced on every tool call before execution:

1. **Permission Rules (`agents/<id>/actauth.yml`)**
   - Every tool has a 3-way permission switch:
     - **`Allow`**: Runs autonomously without interrupting a human.
     - **`Ask me`**: Pauses execution, creates a durable approval request, and waits for a human to **Approve**, **Edit arguments & Approve**, or **Deny**.
     - **`Never`**: Hard-blocked; the tool is refused automatically.
   - Set the agent's **Default decision** for tools without an explicit rule.
   - **Conditional Rules (`+ Add a rule`)**: Write argument-level `when` conditions (`is`, `is not`, `>`, `≥`, `<`, `≤`, `is one of`, `contains` — combinable with `all` / `any`) and tenant/environment scopes (e.g., *allow `issue_refund` under $50, ask when `amount > 50`*).
2. **Code Guards (`agents/<id>/hooks/`)**
   - Deterministic TypeScript `beforeToolCall`, `afterToolCall`, and `beforeReply` hooks (e.g. PII redaction, refund caps, compliance checks) that run in code regardless of what the LLM decides. Includes a direct link to the **Policy Simulator (`/policies`)**.
3. **Workspace Context Access**
   - Inline toggle (`Off` / `Standard` / `Full (+ Sensitive)`) controlling what Workspace Context this agent may read.

---

### 5.3 Agent Runs, Approvals/Questions, Run Traces & Inbox

#### How to Run an Agent

1. **Chat (`/playground?agent=<id>`)**: Interactive multi-turn chat with live SSE streaming and inline approval/question cards.
2. **Run now (`Setup → How this agent runs`)**: Trigger a single run immediately with a task prompt (and one-click **`Use skill:`** chips that insert skill-targeted prompts).
3. **Schedules (`Setup → + Add schedule`)**: Run on a recurring cadence (`Every 30m`, `1h`, `6h`, `Daily at HH:MM`, or `Weekly`) in the workspace time zone, optionally notifying a connected channel.
4. **Webhooks (`Setup → + Add webhook`)**: Generate a dedicated webhook URL with optional signature verification (`Stripe`, `GitHub`, `Shopify`, `Standard Webhooks / Svix`) and a `{{payload.field}}` prompt template.
5. **Two-way Messaging Channels**: Message the agent directly in Slack, Telegram, or Lark (when enabled on the **Channels** tab).
6. **HTTP & SSE API**: Trigger programmatically via `POST /agents/:name/run` (JSON or SSE stream — see [docs/PROTOCOL.md](PROTOCOL.md) and `GET /openapi.json`).

#### Where Approvals, Questions & Results Go

- **Always in Inbox (`/inbox`)**: Every paused tool approval (`Ask me`), every clarifying question (`ask_user`), and every completed or failed run result automatically lands in the Console **Inbox** — zero channel setup required.
- **Optionally pushed to Channels**: If you connect Slack, Telegram, Lark, Email, or a Webhook on the agent's **Channels** tab, pending approvals, questions, and run results are also pushed there with signed decision links and interactive buttons (including **Edit before approve**).

#### Run History & Step-by-Step Traces (`Runs` tab)

The **Runs** tab shows a 7-day operational summary plus a unified timeline of recent runs and conversations:
- Click **`View trace`** on any run to open the **Run Trace popup** (`agentRunTraceHtml`), which visualizes every step on a timeline: trigger/input prompt, model reasoning & token usage, each tool call's exact arguments and outputs, guard/policy evaluations, human approvals, and latency — automatically focusing on the first failed step if a run errored.
- Click **`+ Eval case`** directly from either the Runs list or inside the Run Trace popup to turn any real historical run into a reusable golden evaluation case (with tool-call replay data preserved).

#### Inbox (`/inbox`)

The Inbox is the operator command center across all agents:
- **Views**: `All`, `Needs attention` (badge count in the sidebar), `Completed`, `Failed`, and `Archived`.
- **Filters**: Space scope (`This space` / `All spaces`), specific agent, impact level (`High` / `Medium` / `Low`), and full-text search.
- **Actions**: Review proposed tool calls and diffs, **Approve**, **Edit parameters & Approve**, **Deny**, answer agent questions, inspect the full run transcript, and receive smart policy suggestions (e.g. when a threshold keeps getting approved manually).

---

### 5.4 Messaging Channels (`Channels` tab & `/channels`)

Backed by the unified `core/channels/` engine, Channels handle **both outbound notifications and two-way inbound interaction** without splitting notifiers and messaging into separate concepts.

- **Supported Channels**:
  - **Slack** (Socket/Events API, interactive approve/edit/deny modals, channel threads & direct job triggers)
  - **Telegram** (Bot webhook, inline buttons, thread replies, allowed people list)
  - **Lark / Feishu** (Interactive cards & callback handling)
  - **Email** (Resend / SMTP / custom sender with signed one-click decision links)
  - **Webhook** (HMAC-signed JSON payloads to your own app or workflow tool)
- **Per-Agent (`Channels` tab)**: Review pending approval requests for this agent, connect/configure channels, choose which approvers can decide, toggle two-way conversations or scheduled run notifications, send a test notification, and inspect recent delivery history.
- **Workspace-wide (`/channels`)**: Overview of all connected channels, endpoints, and API access across agents.

---

### 5.5 Evaluate & Self-Improving (`Evaluate` tab)

LoopEngine closes the reliability loop on every agent's **Evaluate** tab (`evaluate-script.ts` + `web/agent-self-improve.ts`), making agents steadily improve from real feedback while preventing regressions.

1. **Unified Eval Cases**
   - Combines **manual test prompts** (added directly on Evaluate) and **saved historical runs** (captured from the Runs tab or Run Trace popup with recorded tool outputs for deterministic replay).
2. **Safe Dry-Run & Teach**
   - Click **Dry-run** (or **Run all**) to execute cases safely: read-only tools can run or replay while **all mutating tools are simulated** (never touching production APIs or sending real messages).
   - Inspect the agent's reply, tools called, and simulated writes.
   - Click **Teach** on any unsatisfactory output to describe what should happen instead — saving the lesson directly into the **relevant Skill (`SKILL.md`)** or the agent's **System Prompt**, and recording the rule on the linked Context Job as a verified human correction (`from: 'correction'`).
3. **LLM Judge & Model Picker**
   - Choose which **LLM Judge model** evaluates your cases (defaulting to the agent's model, or pick any other configured provider/model from the dropdown).
   - The Judge grades each case against your expected behavior and feedback rules with clear pass/fail verdicts and per-case reasoning.
4. **Skill-Aware Self-Improve, Versioning & Auto-Rollback**
   - **Auto-Improve** (`Weekly` or `Continuous` cadence): Watches run feedback and eval failures, then drafts candidate updates to both the **System Prompt** and the specific **Skills (`SKILL.md`)** involved.
   - **Pre-publish Gate**: Every candidate draft is evaluated by the LLM Judge across your eval suite before it can go live — review exact diffs for both instructions and changed Skills, then **Publish** or **Discard** (or enable **Auto-Publish** once a draft beats the baseline).
   - **Skill Snapshots, Health Watch & Auto-Rollback**: Every published change snapshots the agent's prompt and Skills into version history. Post-publish Health Watch monitors live runs; if quality regresses, **Auto-Rollback** (or 1-click manual rollback) immediately restores the previous working snapshot.

---

## 6. Spaces (`core/spaces.ts`)

**Spaces** let you run multiple distinct functional areas inside a single LoopEngine workspace (for example: `Default`, `Customer Service`, `Growth & Ads`, `Personal`).

- **Space Switcher**: Located at the top of the left sidebar. Click it to switch spaces, **Rename** any space (including the `Default` space), or click **`+ New space`** to create a new one. Your active Space stays sticky across sidebar navigation.
- **What Is Scoped Per Space**:
  - **Context**: Space description, shared rules, in-scope apps & boundaries, recurring jobs, suggested jobs, and uploaded reference documents.
  - **Agents**: Each agent belongs to a Space (changeable anytime via **Setup → Edit** or when duplicating/building).
  - **Inbox** & **Schedules**: Default to **This space**, with a one-click **`All spaces`** toggle to see every pending item or scheduled run across the workspace.
- **What Is Workspace-Global (Shared Across Spaces)**:
  - **Models & API keys**, **Connected MCP Apps**, **Tool Gateways** (Composio, Scalekit, Nango, Arcade), **Channels & API**, **Policies / Safe Mode**, **Audit Log**, and **Settings**.

---

## 7. Govern & Configure Settings

Found at the bottom of the left sidebar under **Govern & configure**:

### Govern
- **Policies & Guards (`/policies`)**:
  - **Global Safe Mode**: One-click emergency switch that forces *every* agent to ask human approval before executing any mutating tool call.
  - **Policy Simulator**: Test how `actauth.yml` rules and code guards (`hooks/`) evaluate hypothetical tool calls before deploying changes.
- **Audit (`/audit`)**:
  - Filterable, hash-chained audit trail of every agent run, tool execution, human decision, and configuration edit, with CSV export and chain verification.

### Configure
- **Models (`/config?section=models`)**:
  - Manage write-only API keys for all 8 supported model providers (**OpenAI**, **Anthropic**, **Gemini**, **Meta**, **xAI**, **DeepSeek**, **Kimi**, **GLM**), see which agents use each provider, and configure rolling **daily and 30-day Spend Caps**.
- **Apps & Gateways (`/config?section=apps`)** — 2 sub-tabs:
  1. **Apps**: Connect popular remote MCP servers (OAuth sign-in or API key) or register your own custom MCP server URL.
  2. **Gateways** (`/config?section=gateways` or `?section=apps&view=gateways`): Connect, update, or disconnect **Composio**, **Scalekit**, **Nango**, and **Arcade** workspace-wide from the browser.
- **Channels & API (`/channels`)**:
  - Centralized view of connected messaging channels, webhooks, and the HTTP/SSE API surface (`GET /openapi.json`).
- **Settings (`/config?section=settings`)**:
  - **Appearance**: `System`, `Light`, or `Dark` theme.
  - **Time zone**: Workspace time zone for schedules and templates (can automatically shift existing daily/weekly schedules to keep the same wall-clock time).
  - **Shared policies (`policies.md`)**: Workspace-wide rules injected across agent runs (with version history and rollback).
  - **Server & Updates**: Shows Admin sign-in mode (`LOOPENGINE_ADMIN_AUTH` / LoopEngine Cloud), version, `LOOPENGINE_ENV`, `LOOPENGINE_PUBLIC_URL`, scheduler status, and version update checks.
