# LoopEngine

**AI Agent Operations & Control Platform.**

Run AI agents over your daily work with shared context, repeatable workflows, human-in-the-loop approvals, and self-improvement. Self-host free under the **MIT License**, or run managed workspaces on **[LoopEngine Cloud](https://loopengine.co)**.

[Website](https://loopengine.co) · [Docs](https://loopengine.co/docs) · [Ready-made Agents](https://loopengine.co/agents) · [Apps](https://loopengine.co/apps) · [Developer Tour](https://loopengine.co/developers)

---

## What LoopEngine Does

- **Shared Workspace Context** — Give your agents one organized place to understand your work: **Memory** (notes & documents), **Data** (metrics & live app records), and **Plans** (targets, deadlines & decisions), with per-agent privacy (`Off` / `Standard` / `Full + Sensitive`).
- **Pre-Built Daily Ops Agent** — Every new workspace starts with **Daily Ops** and four ready-to-run workflows over your context: **Morning Brief**, **Cost Watch**, **Daily & Weekly Report**, and **Workflow Suggestions** — run manually, chat anytime, or put on a schedule.
- **Repeatable Workflows & 24/7 Schedules** — Launch ready-made agents from Packs or describe recurring and event-driven workflows in plain English.
- **Human Approvals & Hard Safety Guards** — Risky actions pause for one-click approval (with edit-before-approve) in Console Inbox, Slack, Telegram, Lark, Email, or Webhooks — backed by deterministic code guards, global **Safe Mode**, and a tamper-evident audit trail.
- **Closed-Loop Self-Improvement** — Your edits and feedback turn into evaluated workflow improvements, tested against past runs before going live.

---

## Open Source vs. LoopEngine Cloud

| | **Open Source (Self-Hosted · MIT)** | **LoopEngine Cloud ([loopengine.co](https://loopengine.co))** |
| --- | --- | --- |
| **Setup** | Run locally, on a VPS, or with Docker | Managed workspace ready in minutes — no servers or setup |
| **24/7 Operations** | Self-managed server & scheduler | Managed scheduling, HTTPS webhooks & decision links built in |
| **Team & Access** | Admin login or custom proxy auth | Built-in team sign-in, workspace roles & API keys |
| **Data & Control** | 100% on your own infrastructure | Isolated hosted workspaces with managed secrets & upgrades |
| **Lock-in** | None — plain git-reviewable files | Same open-source engine — move to self-hosted anytime |

---

## Get Started

### LoopEngine Cloud
Launch a hosted workspace with zero setup at **[loopengine.co](https://loopengine.co)**.

### Self-Host (Open Source)

```bash
npx create-loopengine my-agents
cd my-agents
npx loopengine dev
```

Open `http://localhost:8787` to launch the console, or run `docker compose up --build` for Docker + Redis.

---

## Works With Your Stack

- **Models:** Anthropic, OpenAI, Gemini, DeepSeek, Kimi, GLM, xAI, and Meta — with retries, automatic fallbacks, and daily/monthly spend caps.
- **Apps & Channels:** Connect MCP apps (Gmail, Slack, Stripe, Shopify, GitHub, Linear, and more) and approve actions in Inbox, Slack, Telegram, Lark, Email, or signed Webhooks.
- **Any Backend:** Callable over plain HTTP + SSE with a live OpenAPI 3.1 schema (`GET /openapi.json`).

---

## Documentation

- **Full Documentation:** [loopengine.co/docs](https://loopengine.co/docs)
- **Human-in-the-Loop & Approvals:** [`HUMAN_IN_THE_LOOP.md`](HUMAN_IN_THE_LOOP.md)
- **Packs, Presets & Abilities:** [`ABILITIES.md`](ABILITIES.md)
- **Streaming Event Protocol:** [`PROTOCOL.md`](PROTOCOL.md)

---

## License

Open source under the [MIT License](LICENSE).
