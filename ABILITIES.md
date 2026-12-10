# loopengine abilities: installable tool+skill+actauth bundles

**Status: implemented.** `add-ability`/`upgrade-ability`/`remove-ability`
all work end-to-end as specified below — this document is now the design
reference for how they work, not a pre-implementation spec.

## The problem this solves

Today, giving an agent a new capability that talks to some external
system means hand-authoring three independent artifacts, with nothing
tying them together:

1. One or more tool files in `agents/<name>/tools/*.ts` (hand-written,
   or admin-generated via `web/http-tool-admin.ts`).
2. A skill (`SKILL.md`) teaching the agent how/when to use them, if the
   usage pattern isn't obvious from the tool's own description alone.
3. One or more `actauth.yml` rules — without them, `default_decision`
   (usually `deny`) blocks the tool outright.

A real integration (see the FreeScout/Everymarket work this spec grew
out of) is always *all three together* — two order-lookup tools, a skill
describing the inbound message format, and the actauth rules allowing
them. There is currently no way to package that as one shareable,
installable unit; every agent that wants it re-derives it from scratch.

A **loopengine ability** is that unit: a bundle of tool files, skill
directories, and actauth rule snippets, installed by copying files into
an agent's own tree — not by adding a runtime `node_modules` dependency.

## Private vs. public abilities

The FreeScout/Everymarket example above is a **private** ability, and
it's worth being explicit about that rather than implying broader reuse
than it actually has: `get_order_onway`/`get_order_shipments_detail`
hardcode Everymarket's own API shape (its specific ransack-style query
params, its specific endpoint structure) — reusable across Everymarket's
*own* agents and environments (staging vs. prod, different mailboxes),
not by some other company, since nobody else's backend speaks that exact
API.

That's a legitimate, common case on its own — most abilities most
companies will ever write are private, internal-reuse abilities like
this one, published to a private registry or just a git repo, never
intended for a public catalog. A **public** ability is the narrower
case: built against a genuinely multi-tenant API (Stripe, Shopify,
Zendesk) that many different companies' agents could equally call.
Nothing in the format above distinguishes the two — the difference is
just where you publish it and who your tools' own `fetch()` calls
actually point at — but the public catalog considered under "out of
scope for v1" below only makes sense for the latter kind.

## Why copy, not import

The alternative — publish tools as an npm package, `import` them at
runtime — was deliberately rejected. It's inconsistent with a rule
already established for admin-generated tools (`web/http-tool-admin.ts`'s
own header comment on `generateToolCode`): a tool should be "the same
class of artifact a human would have written by hand," real, readable,
hand-editable, sitting in the agent's own `tools/` directory — not an
opaque import whose behavior lives outside the project and outside
actauth's ability to have been reasoned about at review time.

Copying means:

- An ability's tool code is reviewable in the same PR that installs it —
  it's just files in the repo, like any other change.
- It can be hand-edited after install, same as an admin-generated HTTP
  tool already can be (with the same tradeoff: hand-edits and future
  ability upgrades can now conflict — see "Upgrading" below, which
  reuses the exact merge machinery `create-loopengine upgrade` already
  has for this reason).
- No new "trust this code at import time" surface — actauth already
  governs *calling* a tool; this keeps *installing* one just as visible.

## Ability format

An ability is a directory (published to npm or git, same distribution
`create-loopengine` itself already uses) with this shape:

```
my-order-tools/
  package.json                # name, version — an ordinary npm package
  loopengine.ability.json      # the manifest (see below)
  tools/
    get_order_onway.ts
    get_order_shipments_detail.ts
  skills/
    order-lookup/
      SKILL.md
  actauth/
    rules.yml
```

`loopengine.ability.json`:

```json
{
  "loopengineVersion": "^0.1.10",
  "tools": ["tools/get_order_onway.ts", "tools/get_order_shipments_detail.ts"],
  "skills": ["skills/order-lookup"],
  "actauth": "actauth/rules.yml",
  "env": [
    { "name": "EM_ACCESS_TOKEN", "description": "Everymarket API access token", "secret": true },
    { "name": "EM_BEARER_TOKEN", "description": "Bearer token for onway/shipments_detail", "secret": true }
  ]
}
```

No `name`/`version` here — those are read off the ability's own sibling
`package.json` instead, which already has to exist (and already has to
carry real values) for `npm pack` to treat the directory as a fetchable
package at all. Declaring them a second time in this file would just be
two numbers to keep in sync instead of one.

- `tools` — file paths, relative to the ability root, each expected to
  `export const <camelCase> : ToolDefinition`, one per file — same
  shape `generateToolCode`'s own output already has, so hand-written and
  admin-generated tools are both valid ability contents unmodified. Two
  abilities declaring the same tool name (both ship a "web_search" tool,
  say) can coexist too: if the bare name is already taken, the second
  one installs as `tools/<ability-name>__<name>.ts` instead, with its
  actual model-facing `name` field overridden to match (via a small
  generated wrapper in `tools/index.ts`, not by editing the ability's
  own file — see "Installing" below for why a tool needs this extra step
  where a skill doesn't).
- `skills` — directory paths, each a complete `SKILL.md` (+ any
  scripts/assets alongside it), copied as-is into the installing agent's
  `skills/` directory. Two abilities declaring the same skill id (both
  ship a "web-search" skill, say) can coexist: if the bare id is already
  taken, the second one installs namespaced under its own ability name
  instead (`skills/<ability-name>/<id>/`) rather than refusing outright
  — see "Installing" below for why this is safe for skills specifically,
  unlike an actauth rule name collision.
- `actauth` — one YAML file of rule objects (`name`, `scope`, `tool`,
  `decision` — same shape `agents/<name>/actauth.yml` already uses),
  appended into the installing agent's own `actauth.yml` rather than
  replacing it.
- `loopengineVersion` — a semver range, checked against the installing
  project's own `loopengine` dependency before anything is written;
  refuse rather than install something that imports an export the
  installed `loopengine` version doesn't have yet (this is exactly the
  gap that caused the Parallel-safe checkbox to silently do nothing
  earlier — an ability install is a second place that exact failure mode
  can recur if unchecked).
- `env` — optional. Every `process.env.X` an ability's tools actually
  read (the same env-sourced secrets the HTTP tool builder's own
  `{{ENV_VAR}}` header syntax already produces, or a hand-written tool's
  own `process.env` read — either way, declared once here rather than
  buried in each tool file for an installer/admin to have to go find).
  `secret: true` means the Admin UI never echoes the value back once
  set — see "Managing ability secrets in the Admin UI" below.
  `scope` says how the value is shared across the agents that install
  the ability — see "Per-agent values" below.

### Per-agent values

Several agents in one project can install the same ability and need
different values for some of its settings — each agent's own Telegram
bot token, or a different default chat to post to. Declare that with
`scope` on the `env` entry:

| `scope` | Agent with its own value | Agent without one |
| --- | --- | --- |
| `shared` (default) | — (not offered) | the project `.env` value |
| `overridable` | its own value | falls back to the project `.env` value |
| `agent` | its own value | not set — `ctx.env.require` throws |

```json
"env": [
  { "name": "TELEGRAM_BOT_TOKEN", "secret": true, "scope": "agent" },
  { "name": "TELEGRAM_DEFAULT_CHAT_ID", "scope": "overridable" }
]
```

Use `agent` when sharing a value would be a bug rather than a sensible
default: a bot token decides *who* the agent speaks as, and two agents
silently sharing one would post as the same bot (and fight over the
same incoming updates). `perAgent: true`, from before `scope` existed,
still works and means `overridable`.

Per-agent values live in the agent's own `agents/<name>/.env`
(gitignored by the same `.env` rule as the project's). Tools read them
through `ctx`, `execute`'s second argument, rather than `process.env` —
the runtime resolves the right agent, including for a subagent:

```ts
execute: async (input, ctx) => {
  const token = ctx.env.require('TELEGRAM_BOT_TOKEN')     // throws: "... is not set for agent 'growth-agent'"
  const chatId = input.chatId ?? ctx.env.get('TELEGRAM_DEFAULT_CHAT_ID')
  // ctx.agentName, ctx.tenant, ctx.sessionId are there too
}
```

`ctx.env.get(name)` checks, in order: the agent's own `.env`; the older
prefixed project var `<AGENT_NAME>_<name>` (so projects configured that
way keep working); then `process.env[name]`, unless an installed ability
declared `name` with `scope: "agent"`. Per-agent values are never copied
into `process.env`, since that's shared by every agent in the process.

### Files for people, and work that takes minutes

Two more things a tool gets from `ctx` when it runs on a server:

- **`ctx.files`**: where the agent keeps files it makes for people
  (`files/<agent>/` in the project; create subfolders as you need), and
  `ctx.files.link(path)`, a signed link to one file or a whole folder.
  The link opens without signing in, so it works from Slack, Telegram or
  an email, and expires after 30 days (`LOOPENGINE_SHARED_LINK_TTL_DAYS`).
  A folder opens as a page of its images and its other files, each with
  a download; `link(path, { download: true })` downloads a file instead
  of opening it. Nothing outside `files/` can be linked.
- **`ctx.background(label, work)`**: for work longer than a chat turn
  should wait (an export, a report, a batch of images). Return at once
  ("started"); when `work` settles, the agent gets one more turn in the
  same conversation with what it resolved to (or why it failed). Its
  answer goes to the Slack or Telegram thread the conversation is in;
  otherwise it stays in the session (the console's chat shows it as it
  lands) and goes to the agent's Delivery (its chat app, webhook or "Your
  app").

```ts
execute: async (input, ctx) => {
  const run = makeExport(input)                    // a Promise
  if (!ctx.background) return await finish(run)    // nothing to carry it on: do it now
  ctx.background('the March sales export', run.then((file) => `Ready: ${ctx.files!.link(file)}`))
  return { status: 'started' }
}
```

`background` is unset when nothing can carry the work on (no session, an
eval, a tool called directly), so always keep the do-it-now path. The
work runs in the server's memory: a restart loses work still running,
and nobody is told. When that matters, keep your own record (a status
file next to the output) so the tool can say "interrupted" when asked.

### Tools from an MCP server

An ability can take its tools from an MCP server instead of shipping
`tools/*.ts`. Its rules and skills stay ordinary files, so an MCP
ability is usually just a manifest, a rules file and a skill:

```
lp-linear/
├── package.json
├── loopengine.ability.json
├── actauth/rules.yml
└── skills/linear/SKILL.md
```

```json
{
  "loopengineVersion": ">=0.1.99",
  "mcp": {
    "url": "https://mcp.linear.app/mcp",
    "auth": { "type": "key", "env": "LINEAR_API_KEY" },
    "tools": ["list_issues", "get_issue", "create_issue"]
  },
  "skills": ["skills/linear"],
  "actauth": "actauth/rules.yml",
  "env": [{ "name": "LINEAR_API_KEY", "secret": true, "scope": "overridable" }]
}
```

- **`url`** (a remote server) or **`command`** + `args` (a local one,
  started as a child process): exactly one. A remote server must be
  `https` (plain `http` only for localhost). `transport: "sse"` selects
  the older SSE transport; the default is streamable HTTP.
- **`auth`**: `{ "type": "none" }` (the default), or `{ "type": "key",
  "env": "<SETTING>" }`, sent as `Authorization: Bearer <value>`. Set
  `header` (e.g. `"X-Api-Key"`) and `prefix` (`""` for none) to change
  that. Or `{ "type": "oauth", "env": "<SETTING>" }` for a remote server
  connected by signing in: the Apps page's Connect does the OAuth sign-in
  (dynamic client registration and PKCE) and keeps it, tokens included,
  as one JSON setting, refreshed as needed. You don't write this by hand.
- **`tools`**: the server tools to expose. Nothing else on the server
  is, so a tool the vendor adds later never appears without a new
  version of the ability that lists it (and a rule for it).
- **`prefix`**: installed tools are named `<prefix>_<tool>` in
  snake_case (`list_issues` → `linear_list_issues`, `addNumbers` →
  `linear_add_numbers`). Defaults to the package name without `lp-`.
  Write `actauth/rules.yml` against these installed names.
- **`headers`**, **`args`**, **`env`** (the local server's
  environment): values may use `${SETTING}` to read one of the agent's
  settings. A local server gets only these plus a minimal safe set
  (`PATH`, `HOME`, ...), not the whole project environment.
- **`maxOutputChars`**: longest result passed to the model (default
  20000); longer ones are cut off with a note.

Declare every setting the server needs under `env` as usual, so the
Admin UI asks for it.

At run time the server's tool descriptions and input schemas are
fetched once and cached in `agents/<name>/.loopengine-mcp-cache.json`
(cleared on upgrade); connections are opened on first use and reused.
If the server can't be reached or a setting is missing, the ability's
tools are left out of the agent rather than failing it, and the reason
is available from `mcpAbilityLoadError`. A tool result marked as an
error becomes a thrown error, which the agent sees like any failed
tool call.

Upgrading an MCP ability takes the new version's server and tool list
as they are (there's no file to merge); removing it removes its tools,
rules and skills.

### Apps: abilities made from an app's MCP server

People don't have to write an MCP ability by hand. An app with its own
MCP server is **connected** to the workspace, and each agent then
**chooses** which of its tools it gets.

**Connecting** (the console's **Apps** page, Workspace → Apps): popular
apps' own MCP servers as tiles, a search of the official MCP Registry
(`registry.modelcontextprotocol.io`) for the rest, and the workspace's
saved servers. Only remote servers are offered; the app's own server
ranks first, and one not on its publisher's verified domain is labeled
*Unverified*. Connecting checks the key (saved project-wide as
`<APP>_MCP_KEY`), lists **every tool** the server offers, gives each a
default permission, writes a skill, and saves it all as a workspace
ability named `mcp-<app>` (source `mcp:<url>`). Default permissions are
strict: a tool runs on its own only when the server marks it read-only
(or, with no mark, its name reads as a lookup); anything else, and
anything marked destructive, asks.

The app's page lists every tool with its default permission and the
agents using it. A changed default applies to agents that add the tool
from then on; **Check for new tools** adds tools the server gained since,
at their default.

**Adding it to an agent** (the agent's Apps tab): choose its
tools (none are preselected; *Select read-only tools* is one click) and
each one's permission for this agent. Only those tools load, with those
permissions; choose again any time. Programmatically:
`installAbility(agent, spec, { mcpTools, mcpDecisions })` and
`configureAgentMcpTools`. Without a choice, an app's ability installs
with its read-only tools only.

**Templates and Describe a workflow** add just the tools they need. A
template lists them (`setup.apps`); the workflow builder works them out:
when a step no installed, workspace or public ability can do, the
planner can pick an app's MCP server, and Create connects the app if it
isn't yet (with the key typed on the plan), finds the server tool for
each step (using the planning model), and adds the app to the agent
with only those tools; an approval step's tool asks first. If a server
can't be set up (it needs a key, or a sign-in, which isn't supported
yet), its steps are left as missing and appear first in the checklist.

Saved servers, for internal or private ones, go in `mcp-servers.yml` in
the project root (or the file `LOOPENGINE_MCP_SERVERS_FILE` names):

```yaml
servers:
  - id: acme-crm
    title: Acme CRM
    description: Our internal CRM
    url: https://mcp.acme.internal/mcp
    auth: { header: X-Api-Key, prefix: "" }   # optional; default Authorization: Bearer
```

`LOOPENGINE_MCP_REGISTRY_URL` points at another registry, or turns
registry search off with `off`.

## Installing

```
npx loopengine add-ability <npm-package> --agent customer-service
```

A `loopengine` subcommand, not a `create-loopengine` one — two reasons.
First, precedent: `bin/cli.ts` already has `scaffoldAgent`, adding a new
*agent* to an already-scaffolded project, the same granularity of
operation as adding an *ability* to one — that's `loopengine`'s own
territory already, not `create-loopengine`'s (whole-project creation and
template-file upgrades only). Second, reliability: `create-loopengine`
is never a dependency of the scaffolded project itself (its own
template's `package.json` only lists `loopengine`/`actauth`), so every
`npx create-loopengine@latest ...` invocation
re-fetches the CLI package over the network — fine for `upgrade`, a
rare per-release operation, but not for something that could be invoked
as often as adding an ability might be. `loopengine add-ability` runs
off the project's own already-installed `node_modules/.bin/loopengine`
instead.

Named `add-ability` — `add`, not `install`, for the same reasoning
shadcn/ui's own `npx shadcn add <component>` already uses: "install"
implies a live dependency you `import`; this copies files into the
project instead, and the verb should say so. The `-ability` suffix (not
just bare `add`) keeps it alongside `upgrade-ability`/`remove-ability`
as one clearly-related family, and leaves `add` itself free — `add-agent`/
`add-subagent` already exist as their own, unrelated commands on this
same CLI.

What it does, in order — refusing outright, before writing anything, on
the first check that fails:

1. **Version check.** Read the installing project's own `package.json`
   `dependencies.loopengine`; refuse if it doesn't satisfy the ability's
   `loopengineVersion` range.
2. **Fetch.** `npm pack <package>` into a temp dir and extract — the
   exact technique `fetchPublishedTemplateDir` already uses to pull a
   historical `create-loopengine` template; no new fetch mechanism
   needed.
3. **Collision check.** For every actauth rule, check whether a rule of
   that `name` already exists in the target `actauth.yml` — refuse the
   whole install if it does, same "refuse rather than guess" rule
   `HttpToolExistsError`/`HttpToolIndexShapeError` already enforce for a
   single admin-created tool, just applied ability-wide so an install is
   all-or-nothing, never half-applied. An actauth rule name has no
   coexistence option: two rules can't share one name in the same
   `actauth.yml`, and there's no namespacing convention for rule names
   the way there is for tools/skills below.

   A tool or skill name collision is handled differently — namespaced
   under the ability's own name instead of refused outright, since both
   have somewhere to put the disambiguated name that a *caller* (the
   model) can still resolve:
   - A **tool** name is what the model calls by, directly — `run-agent.ts`'s
     own `dedupeToolsByName` keeps only the *last* same-named entry and
     silently drops the rest before the model ever sees them (see that
     function's own doc comment), so two same-named tools could never
     actually both be callable without a name change. If
     `agents/<agent>/tools/<name>.ts` already exists, this ability's own
     tool installs as `tools/<ability-name>__<name>.ts` instead (refusing
     only if even *that* is somehow already taken) — the file's own
     content is untouched (so a later upgrade's three-way merge still
     works unmodified), and only the *generated* `tools/index.ts` is
     taught the disambiguated name, via a small wrapper object that
     overrides `name` (see step 4).
   - A **skill** id is only ever addressed through the `Skill` meta-tool's
     own argument, which already supports a `<namespace>:<id>` form
     (`SkillGarden`'s existing nested-directory convention). If
     `agents/<agent>/skills/<id>/` already exists, this ability's own
     skill installs under `agents/<agent>/skills/<ability-name>/<id>/`
     instead (refusing only if even *that* is somehow already taken)
     — addressable as `<ability-name>:<id>`, no changes needed on the
     loading side at all.
4. **Write tool files**, then patch `tools/index.ts` — reusing
   `addToolToIndex` (`web/http-tool-admin.ts`), called once per tool in
   the ability. For a plain (non-namespaced) tool this is exactly the
   bare `import { x } from './x.js'` / `[x]` array-entry shape it's
   always been; for a namespaced one, `addToolToIndex` also inserts one
   `const <name>: ToolDefinition = { ...<aliasedImport>, name: '<ability-name>__<name>' }`
   line between the import and the array — the only place the
   disambiguated model-facing name actually gets set.
5. **Copy skill directories** into `agents/<agent>/skills/`.
6. **Append actauth rules** into `agents/<agent>/actauth.yml`, under a
   generated comment marking which ability/version they came from (see
   next section — this comment is what upgrade/uninstall key off of).
7. **Record provenance** in `agents/<agent>/.loopengine-abilities.json`:

   ```json
   {
     "everymarket-order-tools": {
       "version": "1.0.0",
       "files": ["tools/get_order_onway.ts", "..."],
       "env": ["EM_ACCESS_TOKEN", "EM_BEARER_TOKEN"]
     }
   }
   ```

   Same role `.create-loopengine.json` already plays for template
   files — the merge base a future `upgrade` needs, the manifest
   `uninstall` needs to know what's safe to remove, and (new) the `env`
   list is what the Admin UI reads to know which vars to prompt for —
   see next section. Installing doesn't write `.env` itself; it only
   registers that these names are now relevant.

## Managing ability secrets in the Admin UI

Two things make this feature more sensitive than the rest of the admin
surface, and the design accounts for both directly.

First: `.env` is already gitignored (both the main repo's and the
scaffold template's `_gitignore`), so writing secrets there is safe from
the "don't commit a token" angle — but `LOOPENGINE_ADMIN_AUTH` itself is
**optional today**, just a startup warning if unset
(`adapters/http.ts:1443-1446` — "every route on this server ... is open
to anyone who can reach it"), not enforced. Letting the UI write raw
secret values makes an already-open deployment meaningfully worse than
today's gap (config/business data vs. actual credentials). So: **this
specific feature refuses to run at all if `LOOPENGINE_ADMIN_AUTH` isn't
set** — a hard requirement, not a warning, unlike the rest of the admin
surface.

Second: once set, a `secret: true` value is never echoed back — same
rule `web/http-tool-admin.ts` already established for a header value
referencing `{{ENV_VAR}}` (never persisted as a literal, never returned
through the admin API). The UI shows only `set` / `not set` status per
declared var, never the value.

Mechanically:

- The Admin UI reads every installed ability's `env` list (from every
  agent's `.loopengine-abilities.json`) and shows one row per declared
  var name and slot: a shared row for the project `.env` (unless the var
  is `scope: "agent"`), plus an agent row for `agents/<name>/.env` when
  its scope allows one (see "Per-agent values" above) — description,
  which ability(ies) declare it, and whether that slot currently has a
  value. More than one ability
  declaring the same name merges into that one row rather than hiding
  all but the first — see the "Open questions" section below for why
  that's surfaced, not resolved.
- Submitting a new value on an agent row writes only to that agent's
  own `.env` (`PUT .../env/<NAME>?slot=agent`), never `process.env`.
  Submitting one on a shared row does two things, not one: upserts the
  `KEY=VALUE` line into the project's `.env` file (a new small
  parse-and-upsert utility — preserve every other line/comment, replace
  or append the one key), and sets `process.env[name]` on the *current*
  running process immediately, so a newly-installed ability's tools
  work without a restart.

## Upgrading

```
npx loopengine upgrade-ability everymarket-order-tools --agent customer-service
```

Per file the ability manages, the same three-way merge technique
`create-loopengine upgrade` already uses for template files
(`threeWayMerge`, `git merge-file --diff3`) — reimplemented here rather
than shared as code, since `loopengine` and `create-loopengine` are
separate published packages and a runtime depending on a scaffolding
tool (or vice versa) isn't a dependency direction worth introducing just
to share ~30 lines: "mine" is the file
currently in the agent's tree (possibly hand-edited since install),
"base" is the version recorded at the install/last-upgrade's own
published version (fetched via `npm pack <package>@<old-version>`,
same technique), "theirs" is the newly published version. A clean merge
writes through; a real conflict leaves `<<<<<<<` markers for a human,
identical to how a template-file upgrade conflict already surfaces
today — no new conflict-resolution UX to design.

actauth rules and skills upgrade the same way: a rule/skill unchanged
between the recorded base and the new version is left alone; a hand-edit
gets three-way-merged, not silently overwritten.

## Uninstalling

```
npx loopengine remove-ability everymarket-order-tools --agent customer-service
```

Removes exactly the files `.loopengine-abilities.json` recorded —
refuses if any of them look hand-modified beyond what a normal upgrade
would have produced (same conflict-detection the upgrade path already
needs, reused here as a safety check rather than silently deleting
edited work).

## Publishing an ability

No new tooling needed beyond `loopengine.ability.json` itself — an
ability is an ordinary npm package. `npm publish` from a directory
shaped as above is a complete, valid loopengine ability, whether that's
`npm publish` to the public registry, to a private one (a scoped
`@company/pkg`, GitHub Packages, a self-hosted Verdaccio), or just a
tagged commit in a private git repo with no registry involved at all —
`npm pack` accepts any of those as its target, not just a public
registry name, so `loopengine add-ability`/`upgrade-ability` take
whatever string the operator would already pass to `npm pack`
(`@company/pkg`, `github:org/repo#v1.0.0`, `git+ssh://...`, even
`file:../local-path` for testing) rather than assuming public npm. Auth
for a private target comes entirely from whatever `.npmrc` token or SSH
key/git-credential helper is already configured in the environment
running the command — no new auth system for loopengine itself to own.

One correction to the fetch step above: it's the same `npm pack`
*command* `fetchPublishedTemplateDir` already uses, generalized to a
caller-supplied spec instead of a hardcoded package name — that function
itself only ever fetches `create-loopengine@<version>`, so "already
handles git/npm sources" would overstate what it currently demonstrates;
accepting an arbitrary spec (public, private-registry, or git) is a
small but real generalization, not something already proven to work
today.

## Explicitly out of scope for v1

- **A public catalog/marketplace UI.** The Admin UI's Skills tab used to
  have a small bundled-skill catalog browser, removed once it became
  clear a two-entry, hand-maintained registry wasn't earning its keep —
  see `add-ability` install straight from a spec instead of a curated
  catalog. A real catalog/marketplace UI for abilities is a bigger,
  separate bet, not required to ship v1's install/upgrade mechanics.
- **Inter-ability dependencies.** An ability can't declare "requires
  ability X installed first." Every ability is self-contained.
- **Semver-range installs** (`add-ability <package>@^1.0.0`) — v1 always
  installs latest; ranges are a straightforward follow-on once the
  provenance-tracking above exists to check against.
- **Per-user enable/disable of an installed ability** (Pi's own
  extension model supports this) — v1's install is binary, in the
  agent's tree or not; toggling without uninstalling is a real gap this
  spec doesn't attempt to close yet.

## Open questions — not yet decided

- Should an ability be allowed to target more than one agent in a single
  install (a monorepo with several agents that all want the same
  tools), or is `--agent` always singular and a multi-agent install is
  just running the command more than once?
- `actauth` rule scope today is written relative to one agent
  (`run-agent.ts` appends `/<agentName>` automatically) — does an
  ability's `actauth/rules.yml` ever need to express a scope narrower
  than "this whole agent," and if so, how does the manifest express
  that without the ability author needing to know the installing
  agent's name in advance?
- Does `loopengineVersion` need to be checked against `actauth`'s own
  version too, given an ability's tool content could equally depend on
  an actauth feature that's version-gated?
- There's one `.env` per *project*, not per agent — if two abilities
  happen to declare the same env var name for an unrelated purpose,
  there is genuinely only one value for it, shared by both, whether
  that's actually correct or a coincidence. Unlike a tool or skill name
  collision, this can't be resolved by namespacing: an env var name is a
  literal `process.env.X` reference baked into the ability's own code,
  not a label loopengine's generated glue controls, so there's nothing
  safe to rename here the way there is for those two. What the Admin UI
  *does* do: `listDeclaredEnvVars` (web/env-admin.ts) surfaces every
  ability that declares a given name instead of silently keeping only
  the first one seen — so the Environment tab's "Required by" column
  makes the overlap visible, even though it still can't tell a real
  conflict (two unrelated services, one ability's own var needs
  renaming) apart from an intentional shared credential. Still open:
  should the manifest format itself encourage/require a namespaced
  default (e.g. an ability's own name as an implicit prefix) rather than
  leaving collision-avoidance entirely up to each author picking a
  specific enough name?
