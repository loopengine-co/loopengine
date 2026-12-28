# LoopEngine Architecture & User Guide

LoopEngine is an **AI Agent Operations & Control Platform**. It organizes daily work around a continuous loop:

```text
  Workspace Context  ──▶  Focused Agents  ──▶  Inbox & Channels
  (what you know)        (Setup · Tools ·     (approvals, answers,
                          Skills · Guards)     results & traces)
         ▲                                          │
         └──────────  Evaluate & Self-Improve  ◀────┘
                      (safe tests, checked answers, skill-aware updates & auto-rollback)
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
│   ├── context/           # Space Context (profile, space-scope, jobs, job-suggest, job-draft, job-runs, library documents)
│   ├── channels/          # Unified inbound & outbound messaging (Slack, Telegram, Lark, Email, Webhook)
│   ├── gateways/          # External tool gateways (Composio, Scalekit, Nango, Arcade)
│   ├── mcp/               # MCP app catalog, OAuth, workspace app store & per-agent tool selection
│   ├── model-calls/       # LLM provider adapters (OpenAI, Anthropic, Gemini, DeepSeek, Kimi, GLM, xAI, Meta)
│   ├── security/          # Code guards (hooks), Safe Mode, spend caps, approval links, secret store, roles
│   ├── sessions/          # Session storage (File / SQLite / Redis), context compaction, crash recovery
│   ├── skillgarden/       # On-demand SKILL.md discovery, indexing, and token-budget loading
│   ├── system-tools/      # Built-in tools (ask_user, system_memory, system_execute_code, system_context_documents, system_agent_runs, schedule tools, read_file, read_skill_file)
│   ├── system-agents/     # Built-in helper agents (the Interviewer)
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

**Context** is the shared handbook and job blueprint for one **Space** (e.g., *Customer Service*, *Growth*, *Operations*). It serves two roles:

1. **Guides every agent in the Space at runtime** — its description, shared rules, app boundaries, and uploaded documents are available automatically on every run.
2. **Turns recurring human work into agents or Skills** — write down a recurring job once (or let AI draft it from real examples), convert it into a new agent or an existing agent's Skill, and keep rules synced as you teach the agent.

```text
  Space Handbook (live at runtime)          Recurring Work (blueprint)
  ────────────────────────────────          ──────────────────────────
  • What this space covers                  • Suggested jobs (pasted emails / agent runs)
  • Shared rules for this space                   │  Preview → Add as a job
  • Apps & read/change boundaries                 ▼
  • Reference documents (PDF/TXT/MD)        • Job page (/context?job=<id>)
        │                                     (steps, rules, hand-offs, examples, docs)
        │ injected into every run                 │
        ▼                                         ├──▶ Build a new agent
  Agents in this Space  ◀─────────────────────────┴──▶ Add as a Skill to an existing agent
        │
        └──────── Evaluate → Teach (corrections sync back to Job rules) ────────▶ Job page
```

### 3.1 The Space Handbook (Always Available to Agents Here)

| Section on `/context` | What you put here | How agents use it at runtime |
| :--- | :--- | :--- |
| **What this space covers** (`profile.ts`) | A short plain-English description of the team/domain and what is out of scope. | Injected directly into every agent's system prompt in this Space. |
| **Shared rules for this space** (`space-scope.ts`) | Always-on rules every agent here must follow (tone, limits, never-dos). | Injected directly into every agent's system prompt in this Space. |
| **Apps in this space** (`space-scope.ts`) | Which workspace MCP apps belong to this Space, plus plain-English **Reads** and **Changes** boundaries. | Boundaries are injected into the system prompt; **Build an agent** offers only these apps (or all connected apps until you pick some). |
| **Documents in this space** (`library.ts`, `pdf-text.ts`) | Uploaded `.pdf`, `.txt`, `.md` files or pasted text (policies, price lists, contracts, SOPs). View or remove inline. | Automatically exposes the untrusted `system_context_documents` search/read tool when docs exist in this Space (zero tool overhead when empty). Deleting a doc also detaches it from jobs. |
| **Memory in this space** (`core/memory.ts`) | Persistent shared facts (workspace IDs, channel mappings, repo names) saved by humans or agents with `memory.spaceWrite: true`. Tick/untick, or **Edit** to reword it, make it a rule or remove it. | Ticked (`pinned`) entries are injected at turn start for every agent in this Space; agents can't see, search or change unticked ones. |

### 3.2 Work in This Space: From Job to Agent or Skill

Every recurring piece of work lives as a **Job** (`jobs.ts`) with its own page (`/context?job=<id>`).

1. **Discover or add a job**
   - **Add manually**: Click **+ Add a job** and name it as a verb + object (e.g., *"Process refund requests"*).
   - **Paste real examples** (`job-suggest.ts`): Under **Suggested jobs**, paste 3–12 real emails, chats, or tickets and let the model surface the recurring jobs inside them.
   - **Automatic weekly suggestions** (`job-runs.ts`): Once a week per Space, LoopEngine checks recent agent runs for requests that repeatedly asked a human or got turned down (≥3 similar cases) and suggests a new job.
   - Click a suggestion's title or **Preview** to inspect its summary and examples first; nothing is added until you click **Add as a job**.

2. **Describe or auto-draft how it's done (`/context?job=<id>`)**
   - Provide either a short plain-English **description (`What it is`)** or numbered **Steps (*How you do it*)** — everything else (**Apps**, **Rules**, **Hand it to a person when**, **Examples**, and **Attached** docs) is optional.
   - **Draft steps with AI (`job-draft.ts`)**: Works with or without examples, using the job's name, description, Space Handbook (`about` + shared rules), apps, attached docs, and any examples. Auto-runs right after clicking **+ Add a job** or accepting a suggestion when a model key is configured, drafting starter steps (**Use these steps**, **Edit**, or **Write my own**) plus up to **2 clarifying questions** whose 1-click answers become rules or hand-offs.

3. **Convert to an agent or Skill (*Who should do this job?*)**
   - On `/context`, **Automate next** highlights a ready job (has a description or steps, all picked apps connected, and no agent yet).
   - On the Job page, pick either option:

| Path | What it creates | What stays linked |
| :--- | :--- | :--- |
| **Build a new agent** (`POST /agents/build`) | One click: sent just `{ jobId }`, it creates the agent with the job's title (or skill ID, if the title is long) as its name, `steps` + `rules` + `handoffs` as its first skill, its `apps` and `tools`, `examples` as Evaluate test cases, and a model whose provider has a key. Starts on demand in **Ask-me-first** mode. **Customize first** opens the Build dialog pre-filled instead. | Records `job.agent`. Taught rules on **Evaluate → Teach** sync back to the job as verified corrections (`from: 'correction'`). |
| **Add it to an existing agent** (`POST /agents/:name/jobs/from-context`) | Writes `agents/<agent>/skills/<slug>/SKILL.md` (loaded on demand when matching requests arrive), attaches any missing `job.apps`, and adds `examples` to the agent's Evaluate tests. | Records `{ agent, skill }` on the job and links to that agent's Skills section. Rules taught to that skill sync back to the exact job. |

   - **Editing a linked job**: changes on the job page don't reach the agent until you click **Update the agent**, which rewrites the skill and adds new tools and example tests (it never removes tools or tests). If the skill was also edited on the agent, it asks before replacing it. Adding tools to an app the agent already has never changes that agent's existing permission rules.

   - Click **Unlink agent** (`POST /context/jobs/:id/unlink`) anytime to reassign or rebuild a job; deleting an agent also unlinks its jobs automatically.
   - **Isolation via Spaces**: Every agent reads its own Space's Context. Keep separate domains (e.g., *Customer Service* vs *Finance & HR*) in separate Spaces so each agent only sees its own Space's rules and documents (code-defined agents can also opt out with `context: false`).

---

## 4. Schedules (`/schedules`) & Finding your first agent (`/interview`)

- **Schedules (`/schedules`, `web/schedules-page.ts`)**: Promoted right under Context in the sidebar, opening on a **Month** calendar view with a **Week** toggle beside it (in your workspace time zone). Defaults to **This space**, with a one-click **All spaces** toggle when you have multiple spaces.
- **Find your first agent (`/interview`, `core/system-agents/interviewer.ts`)**: Shown in the sidebar while a space has no agents and linked from `/context` and `/agents`. Works even in a **0-agent workspace** using any configured model key under **Configure → Models**. It asks a short back-and-forth about your work, tools and recurring tasks, ranks up to 3 candidate agents, previews their setup, and creates one with safe defaults (`ask` on mutations).

---

## 5. Agents (`/agents` & `/agents/config?agent=<name>`)

Each agent lives in its own folder (`agents/<id>/`) and is managed through **5 flat tabs** in the Console:
**`Setup` · `Runs` · `Channels` · `Guardrails` · `Evaluate`** (plus **Chat** in `/playground`).

### 5.1 How to Set Up an Agent (`Setup` tab)

You can create an agent (or expand an existing one) in four ways:
1. **From a Context Job**: Describe a recurring job on `/context?job=<id>` and either click **Build an agent for this job** (one click: its name, tools, skill, model and Evaluate test cases come from the job; **Customize first** opens the Build dialog) or **Add it to an agent** (adding it as an on-demand Skill + attaching its apps).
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
- **Skills**, **Tools**, **Memory** (`Setup → Memory`, `core/memory.ts` + `system_memory` — persistent cross-run pinned working memory & searchable long-term notes with injection/secret screening and `evalMode` isolation), and **Code Execution (Sandbox)** (`Setup → Code Execution`, opt-in `system_execute_code` via Linux `bwrap` / macOS Seatbelt / Docker / Node `--permission` with zero network, stripped secrets, `actauth.yml` + preview approvals, signed artifact links, and optional read-only Unix-socket Programmatic Tool Calling) sections.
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
- Mark any finished run **Good** or **Needs work** (with what should change), the same rating the Inbox takes. **Improve it** then opens Evaluate, which learns from those ratings.
- Click **`+ Add to tests`** on a run, or **Add to tests** in the Run Trace popup, to try the same request again on Evaluate (its tools give the same replies as in that run).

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

From top to bottom:

1. **Review this change** (only when there is a draft)
   - What the change does and why, the lines it adds and removes in the **System Prompt** or a **Skill (`SKILL.md`)**, and any question only a person can answer. Answers go into the change.
   - How it did against the live version on every test. **Publish** or **Discard**; one that does worse needs a reason to publish.
   - A change made before the live agent was edited can't be published. **Suggest again** starts from the live version, and the old change is kept until there is a new one.
2. **Tests**
   - Requests typed in, and past runs (whose tools give the replies recorded in the run). **Try it** or **Try all** is safe: tools that change anything are simulated.
   - Mark an answer **Good**, or **Needs work** and say what it should do differently. That is saved at once to the live agent (its prompt, or one skill), to an open change, and to the linked Context job as a correction.
   - **Check answers** has another model read every answer against the agent's instructions.
3. **Improve from feedback**
   - How many runs of the live version need work, and **Suggest a fix**, which becomes a change to review. Ratings on older versions aren't used, as the live version may already fix them.
4. **Settings** (closed)
   - Suggest fixes automatically (weekly, or as feedback arrives) and publish them automatically once they pass; the model that checks answers (by default from another provider than the agent's, so a model never grades itself).
   - Every version, each of which can be restored as a change to review. After a suggested change is published, live runs are watched: **Go back** is one click, and with automatic publishing a version that got worse is rolled back on its own.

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
