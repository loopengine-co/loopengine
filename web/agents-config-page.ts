// A local dev page: a single self-contained HTML page (no build step, no
// framework, no CDN) served by adapters/http.ts at GET /agents/config. It's
// a browser client on top of the existing GET /agents, GET
// /agents/:name/config, and GET/POST/DELETE /agents/:name/gateway-tools
// routes — nothing here talks to runAgent, SessionStore, or ActAuth
// directly; it only renders/writes through what those routes already
// resolve, so what's shown here is always what a real request would
// actually get (see describeAgent in adapters/http.ts).
//
// Once an agent is picked, its detail pane is a submenu — Overview /
// Actauth / Gateway tools — rather than one long scrolling page. Gateway
// tools used to be its own top-level page (adapters/gateway-tools-page.ts,
// now removed) with its own agent-picker sidebar; folded in here instead
// so there's one place to pick an agent and one place to see everything
// about it, not two parallel agent pickers for two halves of the same
// picture. The Gateway tools tab's own content is fetched lazily, only
// when that tab is actually opened — unlike Overview/Actauth (both free,
// pulled from the same /config fetch already made to open the agent at
// all), resolving gateway tools means actually connecting to each one
// (see gateway-tools.ts's describeGatewayTools), a real cost not worth
// paying for an agent whose gateway tools nobody looked at this visit.
//
// Embedded as a TS string (not a separate .html file), same reasoning as
// web/playground.ts: tsc's ordinary compile emits it straight into
// dist/adapters/ alongside http.js, no asset-copy step needed. Plain string
// concatenation, not a nested template literal, for the same
// backtick/${}-escaping reason playground.ts's own header comment explains.
import { devUiCss, themeHeadHtml } from './dev-ui-styles.js'
import { renderMarkdownScript } from './markdown-script.js'
import { consoleShellScript, consoleSidebarHtml } from './console-shell.js'
import { MASCOT_CSS, PAGE_ART_CSS, mascotSvg, workflowArtSvg } from './mascot.js'
import { REASONING_PROVIDERS } from './agent-file-admin.js'
import { agentsConfigCss } from './agents-config/styles.js'
import { PACK_POPUP_CSS } from './pack-popup.js'
import { agentTraceScript } from './agents-config/agent-trace-script.js'
import { overviewScript } from './agents-config/overview-script.js'
import { messagingSchedulesScript } from './agents-config/messaging-schedules-script.js'
import { abilitiesEnvScript } from './agents-config/abilities-env-script.js'
import { toolsSkillsScript } from './agents-config/tools-skills-script.js'
import { evaluateScript } from './agents-config/evaluate-script.js'

export const agentsConfigPageHtml: string = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>LoopEngine Console</title>
${themeHeadHtml}<style>${devUiCss}${MASCOT_CSS}${PAGE_ART_CSS}
  .fb-row { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: 8px; } .fb-row > * { width: 100%; min-width: 0; box-sizing: border-box; }
${agentsConfigCss}${PACK_POPUP_CSS}
</style>
</head>
<body data-le-page="agent-config">
<template id="ovMascot">${mascotSvg(92)}</template>
<template id="wfMascot">${workflowArtSvg(92)}</template>
<div class="le-app">
${consoleSidebarHtml}
<main class="le-main">
  <div id="empty">Loading&hellip;</div>
  <div id="detail" style="display:none;flex-direction:column;flex:1;min-height:0"></div>
</main>
</div>
${consoleShellScript}
<script>
(function () {
  // Every request this page's address already settles (the agent's
  // config, messaging, pending decisions, schedules and workflows, and on
  // a workflow's page its versions, health, eval candidates and runs)
  // starts now, together, instead of each waiting for the one before it:
  // on a hosted workspace every round trip costs hundreds of
  // milliseconds, and the chain was four of them deep. The page's own
  // request for one of these URLs then gets the response already on its
  // way; each is used once, so a later reload of it fetches fresh.
  var plainFetch = window.fetch.bind(window);
  var early = {};
  (function () {
    var q = window.leQuery();
    var agent = q.get('agent');
    if (!agent) return;
    var base = '/agents/' + encodeURIComponent(agent);
    var urls = [base + '/config', base + '/notifier', base + '/pending'];
    urls.forEach(function (u) { early[u] = plainFetch(u, { headers: { accept: 'application/json' } }); });
  })();
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : '';
    var method = String((init && init.method) || 'GET').toUpperCase();
    if (method === 'GET' && Object.prototype.hasOwnProperty.call(early, url)) {
      var pending = early[url];
      delete early[url];
      return pending.catch(function () { return plainFetch(input, init); });
    }
    return plainFetch(input, init);
  };
})();
(function () {
  // The providers whose models take a reasoning effort (web/agent-file-admin.ts).
  var REASONING_PROVIDERS = ${JSON.stringify(REASONING_PROVIDERS)};
  var empty = document.getElementById('empty');
  var detail = document.getElementById('detail');
  var currentName = null;
  var currentTab = 'setup';
  // Which agent's Gateway tools tab has already been fetched — reset on
  // every agent switch so a stale agent's sources are never shown under
  // a new one, and re-fetched the next time that tab is opened.
  var gatewayLoadedFor = null;
  // Same idea, for the Actauth tab's own separately-fetched GET
  // .../actauth (see renderActauthTabPlaceholder's own doc comment).
  var actauthLoadedFor = null;
  // Same idea again, for the Environment tab's own GET .../env.
  var envLoadedFor = null;
  // Same idea again, for the Apps tab's own GET .../abilities.
  var abilitiesLoadedFor = null;
  // The full /agents/:name/config response the currently-open agent was
  // last rendered from — kept around so refreshActauthDependentPanels/
  // refreshSkillsDependentPanels below can re-fetch and re-render just
  // the panels that read cfg (Overview, Skills) after a change, without
  // touching the Tools/Actauth tabs' own already-current state.
  var currentCfg = null;

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // A stale keep-alive TCP connection reused right after the server (or
  // whatever's proxying it) closed it server-side fails silently — an
  // empty/truncated response, surfaced here as "Unexpected end of JSON
  // input" from r.json() — not a real request failure; a fresh
  // connection on an immediate retry works. Retried exactly once, not
  // looped: a genuine server-side error fails the retry too and should
  // still surface, not get masked by retrying forever.
  function fetchJsonRetryOnce(url, options) {
    function attempt() {
      return fetch(url, options).then(function (r) {
        return r.json().then(function (j) { return { ok: r.ok, body: j }; });
      });
    }
    return attempt().catch(function () { return attempt(); });
  }

${renderMarkdownScript}

  // ---- Overview tab ----

  // Whether a call to this tool runs on its own, waits for a person, or
  // never runs — read off the agent's resolved rules (cfg.permissions).
  // A tool whose rules disagree by tenant/environment, or depend on a
  // "when" condition, shows "depends" rather than picking one.
  function runsPill(toolName) {
    var perms = currentCfg && currentCfg.permissions;
    if (!perms) return '';
    var matching = perms.rules.filter(function (r) { return r.tool === toolName || r.tool === '*'; });
    var decisions = [];
    matching.forEach(function (r) { if (decisions.indexOf(r.decision) === -1) decisions.push(r.decision); });
    var conditional = matching.some(function (r) { return r.when; });
    var word = function (d) { return DEFAULT_DECISIONS[d] ? DEFAULT_DECISIONS[d].charAt(0).toUpperCase() + DEFAULT_DECISIONS[d].slice(1) : d; };
    if (!matching.length) return '<span class="le-pill ' + perms.defaultDecision + '" title="No rule names this tool; the default applies">' + escapeHtml(word(perms.defaultDecision)) + '</span>';
    if (decisions.length === 1 && !conditional) return '<span class="le-pill ' + decisions[0] + '">' + escapeHtml(word(decisions[0])) + '</span>';
    return '<span class="le-pill neutral" title="' + escapeHtml(decisions.map(word).join(' / ')) + ', depending on who, where or the call' + String.fromCharCode(8217) + 's values">Depends</span>';
  }

  var TOOL_TYPE_META = {
    mcp: ['MCP', 'tt-mcp'],
    ability: ['Ability', 'tt-ability'],
    http: ['HTTP', 'tt-http'],
    code: ['Code', 'tt-code'],
    gateway: ['Gateway', 'tt-gateway'],
    agent: ['Agent', 'tt-agent'],
  };

  function toolTypeBadge(t) {
    var kind = (t && t.toolType) || 'code';
    var meta = TOOL_TYPE_META[kind] || ['Tool', 'tt-code'];
    var src = t && t.toolSource ? '<span class="tt-src">' + escapeHtml(String(t.toolSource).replace(/^@loopengine-co[/]/, '')) + '</span>' : '';
    return '<span class="tt-wrap"><span class="tt-pill ' + meta[1] + '">' + meta[0] + '</span>' + src + '</span>';
  }

  function renderTools(tools) {
    if (!tools.length) return '<p class="muted">None.</p>';
    var rows = tools.map(function (t) {
      return '<tr><td><code>' + escapeHtml(t.name) + '</code></td>' +
        '<td>' + toolTypeBadge(t) + '</td>' +
        '<td>' + escapeHtml(t.description) + '</td>' +
        '<td>' + runsPill(t.name) + '</td>' +
        '<td>' + (t.safe ? 'Yes' : 'No') + '</td></tr>';
    }).join('');
    return '<table><thead><tr><th>Name</th><th>Type</th><th>What it does</th><th>Permission</th><th>Only reads</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  // Unified tool list for this agent: every tool (MCP, Ability, HTTP, Code,
  // Gateway, Agent/Subagent) in one table with its Type pill and quick Edit
  // actions for HTTP and TypeScript code tools.
  function renderUnifiedToolsTable(tools, activeType) {
    var list = tools || [];
    if (!list.length) return '<p class="muted">No tools attached yet. Add MCP apps, abilities, custom HTTP/Code tools, gateway tools, or subagents below.</p>';
    var counts = { all: list.length, mcp: 0, ability: 0, http: 0, code: 0, gateway: 0, agent: 0 };
    list.forEach(function (t) {
      var k = (t && t.toolType) || 'code';
      if (counts[k] !== undefined) counts[k]++;
    });
    var order = [['all', 'All'], ['mcp', 'MCP'], ['ability', 'Ability'], ['http', 'HTTP'], ['code', 'Code'], ['gateway', 'Gateway'], ['agent', 'Agent']];
    var filterBar = '<div class="tt-filters" role="tablist" aria-label="Filter tools by type">' +
      order.filter(function (o) { return o[0] === 'all' || counts[o[0]] > 0; }).map(function (o) {
        var sel = (activeType || 'all') === o[0];
        return '<button type="button" class="tt-filter-btn' + (sel ? ' is-active' : '') + '" data-tool-filter="' + o[0] + '" aria-pressed="' + sel + '">' +
          o[1] + ' <span class="tt-filter-n">' + counts[o[0]] + '</span></button>';
      }).join('') + '</div>';
    var filtered = (!activeType || activeType === 'all') ? list : list.filter(function (t) { return ((t && t.toolType) || 'code') === activeType; });
    var rows = filtered.map(function (t) {
      var actions = t.httpToolEditable
        ? '<button type="button" class="edit-http-tool-btn" data-name="' + escapeHtml(t.name) + '">Edit</button>'
        : (t.codeToolEditable
            ? '<button type="button" class="edit-code-tool-btn" data-name="' + escapeHtml(t.name) + '">Edit</button>'
            : '');
      return '<tr data-tool-type="' + escapeHtml((t && t.toolType) || 'code') + '">' +
        '<td><code>' + escapeHtml(t.name) + '</code></td>' +
        '<td>' + toolTypeBadge(t) + '</td>' +
        '<td>' + escapeHtml(t.description) + '</td>' +
        '<td>' + runsPill(t.name) + '</td>' +
        '<td>' + (t.safe ? 'Yes' : 'No') + '</td>' +
        '<td>' + actions + '</td></tr>';
    }).join('');
    return filterBar + '<table><thead><tr><th>Name</th><th>Type</th><th>What it does</th><th>Permission</th><th>Only reads</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function renderLocalTools(tools) {
    return renderUnifiedToolsTable(tools, 'all');
  }

  var APP_NAMES = { slack: 'Slack', telegram: 'Telegram', lark: 'Lark', webhook: 'Webhook', email: 'Email', database: 'Database', redis: 'Redis' };

${agentTraceScript}

${overviewScript}

${messagingSchedulesScript}

${abilitiesEnvScript}

${toolsSkillsScript}

${evaluateScript}

  // ---- Tab switching + agent selection ----

  var CONFIG_TABS = ['setup', 'runs', 'channels', 'guardrails', 'evaluate'];
  // 5 flat Agent tabs:
  //   Setup      -> Overview (Identity, Triggers, Model) + Skills + unified Tools (Apps, Custom, Abilities, Keys) + Delete
  //   Runs       -> 7-day summary + Recent runs & conversations
  //   Channels   -> Optional Slack/Telegram/Lark/Email/Webhook channels & pending approvals
  //   Guardrails -> Code Guards + Context Access + Permission Rules
  //   Evaluate   -> Unified Eval Cases (dry-run & teach) + LLM Judge & Self-Improve
  var TAB_PANELS = {
    setup: ['overview', 'setup-skills', 'setup-tools', 'setup-danger'],
    runs: ['runs'],
    channels: ['messaging'],
    guardrails: ['policies'],
    evaluate: ['evaluate'],
  };
  var TAB_ALIASES = {
    overview: 'setup', abilities: 'setup', apps: 'setup', env: 'setup', keys: 'setup',
    tools: 'setup', skills: 'setup', settings: 'setup', advanced: 'setup', schedules: 'setup',
    activity: 'runs',
    messaging: 'channels',
    policies: 'guardrails', actauth: 'guardrails', permissions: 'guardrails', guards: 'guardrails', context: 'guardrails',
    eval: 'evaluate', test: 'evaluate',
  };
  var TAB_PARTS = {
    skills: '#setup-skills',
    tools: '#setup-tools',
    abilities: '#setup-tools',
    apps: '#setup-tools',
    env: '#setup-keys',
    keys: '#setup-keys',
    settings: '#setup-danger',
    actauth: '#advanced-rules',
    permissions: '#advanced-rules',
    context: '#agentContextAccessCard',
  };

  function resolveTab(tab) {
    if (tab === 'workflows' || tab === 'tasks') return 'setup';
    tab = TAB_ALIASES[tab] || tab;
    return CONFIG_TABS.indexOf(tab) === -1 ? 'setup' : tab;
  }

  function switchTab(requested) {
    var tab = resolveTab(requested);
    currentTab = tab;
    leShell.setTab(tab);
    // Same URL a fresh load of this tab would have, so reload, back/forward
    // and a copied link all land here — without a navigation per click.
    var url = new URL(location.href);
    if (tab === 'setup') url.searchParams.delete('tab'); else url.searchParams.set('tab', tab);
    history.replaceState(null, '', url.pathname + url.search);
    var shown = TAB_PANELS[tab] || [tab];
    var panels = detail.querySelectorAll('.tab-panel');
    for (var i = 0; i < panels.length; i++) {
      panels[i].style.display = shown.indexOf(panels[i].dataset.tabPanel) !== -1 ? 'block' : 'none';
    }
    // Its panels in their order, one after another.
    shown.forEach(function (id, k) {
      var el = detail.querySelector('.tab-panel[data-tab-panel="' + id + '"]');
      if (!el) return;
      el.classList.toggle('tab-part', k > 0);
      if (k > 0) { var prev = detail.querySelector('.tab-panel[data-tab-panel="' + shown[k - 1] + '"]'); if (prev && prev.nextSibling !== el) prev.parentNode.insertBefore(el, prev.nextSibling); }
    });
    var has = function (id) { return shown.indexOf(id) !== -1; };
    if (has('setup-tools') && gatewayLoadedFor !== currentName) {
      loadGatewayTab(currentName);
    }
    // Opened through an older tab's link: scroll to that part.
    if (TAB_PARTS[requested]) {
      var part = detail.querySelector(TAB_PARTS[requested]);
      if ((requested === 'env' || requested === 'keys') && part && part.tagName === 'DETAILS') part.open = true;
      // Again once what's above it has loaded and moved it down.
      if (part) [50, 700, 1600].forEach(function (ms) { setTimeout(function () { if (currentTab === tab) part.scrollIntoView({ block: 'start' }); }, ms); });
    }
    if (has('policies') && actauthLoadedFor !== currentName) {
      loadActauthTab(currentName);
    }
    if (has('messaging')) loadApprovalsSection(currentName);
    if (has('policies')) {
      refreshPendingCount(currentName);
      loadAgentContextAccess(currentName);
    }
    if (has('setup-tools') && envLoadedFor !== currentName) {
      loadEnvTab(currentName);
    }
    if (has('setup-tools') && abilitiesLoadedFor !== currentName) {
      loadAbilitiesTab(currentName);
    }
    if (tab === 'evaluate' && evalLoadedFor !== currentName) {
      loadEvaluateTab(currentName);
    }
    if (tab === 'schedules') loadSchedulesTab(currentName);
  }

  // Refreshes just Overview's own summary — used after anything that
  // changes tools/skills/permissions but already has its own tab
  // reflecting the change directly from the response (applyGatewaySources,
  // applyActauthConfig, refreshSkillsDependentPanels's own Skills half),
  // so only Overview is left needing a re-fetch.
  function refreshOverviewPanel(name) {
    fetch('/agents/' + encodeURIComponent(name) + '/config')
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (result) {
        if (currentName !== name) return;
        // A non-ok body is {error: "..."}, not a real config — bail out
        // to the catch below rather than rendering it as one (same risk
        // selectAgent's own /config fetch has — see its own comment).
        if (!result.ok) throw new Error(result.body.error || 'request failed');
        var cfg = result.body;
        currentCfg = cfg;
        var overviewPanel = detail.querySelector('[data-tab-panel="overview"]');
        if (overviewPanel) {
          paintOverview(cfg);
          fillOverviewCards(currentName);
          wireOverviewHandlers(name);
        }
        var toolsListHost = detail.querySelector('#unifiedToolsList');
        if (toolsListHost) {
          toolsListHost.innerHTML = renderUnifiedToolsTable(cfg.tools || [], activeToolTypeFilter);
        }
        var toolsHeading = detail.querySelector('.tools-active-sec h3');
        if (toolsHeading) {
          toolsHeading.textContent = 'Active tools on this agent (' + (cfg.tools || []).length + ')';
        }
        leShell.setCount('tools', (cfg.tools || []).length);
      })
      .catch(function () {
        // Best-effort — the tab that triggered this already reflects the
        // change either way, this is only about keeping Overview in sync.
      });
  }

  // Adding or removing a gateway tool changes actauth.yml (a decision
  // seeds/drops a rule for it — see gateway-tools.ts's addGatewayTool/
  // removeGatewayToolSlug) but Overview's own Actauth section and the
  // dedicated Actauth tab were both rendered once, from whatever cfg
  // /agents/:name/config (and, for the Actauth tab, GET .../actauth)
  // returned when the agent/tab was first opened — without this, a rule
  // added or removed from the Tools tab wouldn't show up there until the
  // agent was re-selected or the page reloaded. Only re-loads the
  // Actauth tab if it's actually been opened already (actauthLoadedFor)
  // — otherwise it'll load fresh, gateway-tool-seeded rules included,
  // the first time it is.
  function refreshActauthDependentPanels(name) {
    refreshOverviewPanel(name);
    if (actauthLoadedFor === name) loadActauthTab(name);
  }

  // Skills tab isn't lazily loaded like Gateway Tools/Actauth (see its
  // own header comment — it's already free from cfg, no live connection
  // needed) — so refreshing it after an add/edit/delete just means
  // re-rendering both it and Overview from a fresh /config fetch.
  function refreshSkillsDependentPanels(name) {
    fetch('/agents/' + encodeURIComponent(name) + '/config')
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (result) {
        if (currentName !== name) return;
        // Same "don't render an {error: ...} body as if it were a real
        // config" guard as refreshOverviewPanel/selectAgent above.
        if (!result.ok) throw new Error(result.body.error || 'request failed');
        var cfg = result.body;
        currentCfg = cfg;
        var overviewPanel = detail.querySelector('[data-tab-panel="overview"]');
        var skillsPanel = skillsPanelEl();
        if (overviewPanel) {
          paintOverview(cfg);
          fillOverviewCards(currentName);
          wireOverviewHandlers(name);
        }
        var toolsListHost = detail.querySelector('#unifiedToolsList');
        if (toolsListHost) {
          toolsListHost.innerHTML = renderUnifiedToolsTable(cfg.tools || [], activeToolTypeFilter);
        }
        var toolsHeading = detail.querySelector('.tools-active-sec h3');
        if (toolsHeading) {
          toolsHeading.textContent = 'Active tools on this agent (' + (cfg.tools || []).length + ')';
        }
        leShell.setCount('tools', (cfg.tools || []).length);
        if (skillsPanel) {
          skillsPanel.innerHTML = renderSkillsTabHtml(cfg);
          wireSkillsHandlers(name);
        }
      })
      .catch(function () {});
  }

  // A model provider by its name: OpenAI, Anthropic, Gemini...
  var PROVIDER_NAMES = { openai: 'OpenAI', anthropic: 'Anthropic', gemini: 'Gemini', meta: 'Meta', xai: 'xAI', deepseek: 'DeepSeek', kimi: 'Kimi', glm: 'GLM' };
  function providerName(p) { return PROVIDER_NAMES[p] || p; }
  // What a call no rule covers does, in words.
  var DEFAULT_DECISIONS = { allow: 'runs on its own', ask: 'asks you first', deny: 'never runs' };
  var OTHER_CALLS = { allow: 'run on their own', ask: 'ask you first', deny: 'never run' };
  function defaultDecisionText(d) { return 'Other tool calls ' + (OTHER_CALLS[d] || d); }
  function modelChip(cfg) {
    if (typeof cfg.model === 'string') return { text: cfg.model, mono: true };
    return { text: providerName(cfg.model.provider) + ' \u00b7 ' + (cfg.model.model || 'default model') };
  }

  function guardChip(cfg) {
    var g = cfg.guards;
    if (!g || g.state === 'none') return null;
    if (g.state === 'active') return { text: g.count + (g.count === 1 ? ' code guard' : ' code guards') };
    return { text: 'Guards: ' + g.state };
  }

  function renderAgentGuardsCard(cfg) {
    var g = cfg.guards || { state: 'none', count: 0, names: [] };
    var pill = g.state === 'active'
      ? '<span class="le-pill good">Active</span>'
      : g.state === 'none'
        ? '<span class="le-pill neutral">None installed</span>'
        : '<span class="le-pill warn">' + escapeHtml(g.state) + '</span>';
    var body = g.state === 'active'
      ? (g.names && g.names.length
          ? 'Deterministic hooks run before and after tool calls: ' + g.names.map(function (n) { return '<code>' + escapeHtml(n) + '</code>'; }).join(', ') + '.'
          : 'Deterministic code hooks are active on this agent.')
      : g.state === 'none'
        ? 'No code hooks yet. Install a Pack or add files under <code>agents/' + escapeHtml(cfg.name) + '/hooks/</code> for deterministic pre/post-tool checks.'
        : escapeHtml(g.message || 'Guard hooks need attention before mutating calls can run.');
    return '<div class="pol-guards-card">' +
      '<div class="pol-guards-main"><div class="pol-guards-head"><strong>Code guards (hooks/)</strong>' + pill + '</div><p class="hint" style="margin:0">' + body + '</p></div>' +
      '<a class="le-btn-dark pol-sim-link" href="/policies">Test in Policy Simulator ' + String.fromCharCode(8594) + '</a>' +
    '</div>';
  }

  function renderAgentContextAccess(host, name, entry, errorMsg) {
    if (!host) return;
    if (errorMsg) {
      host.innerHTML = '<div class="pol-guards-main"><div class="pol-guards-head"><strong>Workspace Context access</strong></div><p class="hint" style="margin:0">' + escapeHtml(errorMsg) + '</p></div>';
      return;
    }
    if (!entry) {
      host.innerHTML = '<div class="pol-guards-main"><div class="pol-guards-head"><strong>Workspace Context access</strong></div><p class="hint" style="margin:0">Manage which workspace context this agent can read on <a href="/context?view=access">Context &rarr; Overview</a>.</p></div>';
      return;
    }
    var tiers = [['off', 'Off'], ['standard', 'Standard'], ['full', 'Full (+ Sensitive)']];
    var tierLabels = { off: 'Off', standard: 'Standard', full: 'Full (+ Sensitive)', custom: 'Custom' };
    var pillCls = entry.tier === 'off' ? 'neutral' : (entry.tier === 'full' ? 'warn' : 'good');
    var pill = '<span class="le-pill ' + pillCls + '">' + escapeHtml(tierLabels[entry.tier] || entry.tier) + '</span>';
    var srcPill = entry.source === 'override'
      ? '<span class="le-pill warn">Set here</span>'
      : (entry.source === 'code' ? '<span class="le-pill neutral">Set in code</span>' : '<span class="le-pill neutral">Default</span>');
    var pills = '<span class="pol-tiers" role="group" aria-label="Workspace Context access for ' + escapeHtml(name) + '">' +
      tiers.map(function (pair) {
        return '<button type="button" data-ctx-tier="' + pair[0] + '" aria-pressed="' + (entry.tier === pair[0] ? 'true' : 'false') + '">' + pair[1] + '</button>';
      }).join('') + '</span>';
    var resetLabel = entry.baseSource === 'code' ? 'Reset to code' : 'Reset to default';
    var reset = entry.overridden ? '<button type="button" class="pol-ctx-reset" data-ctx-tier-reset>' + resetLabel + '</button>' : '';
    var summary = (entry.summary || 'Choose how much workspace context this agent can read on its next run.') +
      (entry.overridden ? ' Overrides ' + (entry.baseSource === 'code' ? 'code' : 'default') + ': ' + (entry.baseSummary || '') + '.' : '');
    host.innerHTML =
      '<div class="pol-guards-main">' +
        '<div class="pol-guards-head"><strong>Workspace Context access</strong>' + pill + srcPill +
          '<a class="hint" style="margin-left:4px" href="/context?view=access">All agents &rarr;</a></div>' +
        '<p class="hint" style="margin:0">' + escapeHtml(summary) + ' Changes apply on the next run.</p>' +
      '</div>' +
      '<div class="pol-context-actions">' + pills + reset + '</div>';
    host.querySelectorAll('[data-ctx-tier]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        saveAgentContextTier(host, name, btn.getAttribute('data-ctx-tier'));
      });
    });
    var resetBtn = host.querySelector('[data-ctx-tier-reset]');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        saveAgentContextTier(host, name, null);
      });
    }
  }

  function loadAgentContextAccess(name) {
    var host = detail.querySelector('#agentContextAccessCard');
    if (!host || !name) return;
    fetch('/context/access', { headers: { accept: 'application/json' }, cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (currentName !== name) return;
        var list = (data && data.agents) || [];
        var entry = list.filter(function (a) { return a.name === name; })[0] || null;
        renderAgentContextAccess(host, name, entry, '');
      })
      .catch(function () {
        if (currentName !== name) return;
        renderAgentContextAccess(host, name, null, '');
      });
  }

  function saveAgentContextTier(host, name, tier) {
    host.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
    fetch('/context/access/' + encodeURIComponent(name), {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tier: tier }),
    })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not save'); return j; }); })
      .then(function (data) {
        if (currentName !== name) return;
        var list = (data && data.agents) || [];
        var entry = list.filter(function (a) { return a.name === name; })[0] || null;
        renderAgentContextAccess(host, name, entry, '');
      })
      .catch(function (err) {
        if (currentName !== name) return;
        renderAgentContextAccess(host, name, null, err.message || 'Could not update context access.');
      });
  }

  // Agent-level Run Trace popup (powered by agentTraceScript directly on
  // the Agent's Runs tab and Setup Run now).
  var openedRunParam = null;
  function setAgentRunParam(runId) {
    var q = new URLSearchParams(location.search);
    if (runId) q.set('run', runId); else q.delete('run');
    var s = q.toString();
    try { history.replaceState(history.state, '', location.pathname + (s ? '?' + s : '') + location.hash); } catch (e) {}
  }
  function openAgentRunTrace(name, runId, workflowId) {
    var dlg = detail.querySelector('#agRunTraceDlg');
    var box = detail.querySelector('#agRunTraceBox');
    if (!dlg || !box || !runId) return;
    if (!dlg.dataset.wired) {
      dlg.dataset.wired = '1';
      dlg.addEventListener('close', function () {
        setAgentRunParam(null);
        box.innerHTML = '';
      });
      dlg.addEventListener('click', function (ev) { if (ev.target === dlg) dlg.close(); });
    }
    setAgentRunParam(runId);
    box.innerHTML = '<p class="hint" style="margin:0">Loading run trace' + String.fromCharCode(8230) + '</p>';
    if (!dlg.open) dlg.showModal();
    fetch('/agents/' + encodeURIComponent(name) + '/runs/' + encodeURIComponent(runId) + '/trace', { headers: { accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : r.json().then(function (b) { throw new Error(b.error || 'HTTP ' + r.status); }); })
      .then(function (t) {
        if (!dlg.open) return;
        box.innerHTML = agentRunTraceHtml(name, t);
        var backBtn = box.querySelector('.wf-trace-back');
        if (backBtn) backBtn.addEventListener('click', function () { dlg.close(); });
        wireLongBlocks(box);
        var steps = traceSteps(t);
        var detailBox = box.querySelector('.wf-tl-detail');
        var buttons = box.querySelectorAll('.wf-tl-step');
        function selectStep(i) {
          for (var k = 0; k < buttons.length; k++) buttons[k].setAttribute('aria-pressed', String(k === i));
          if (detailBox && steps[i]) detailBox.innerHTML = stepDetailHtml(steps[i], t);
        }
        var tl = box.querySelector('.wf-tl');
        if (tl) tl.addEventListener('click', function (ev) {
          var b = ev.target.closest('.wf-tl-step');
          if (b) selectStep(Number(b.getAttribute('data-step')));
        });
        var failedIdx = steps.map(stepFailed).indexOf(true);
        selectStep(failedIdx >= 0 ? failedIdx : 0);
        var verLink = box.querySelector('.wf-xd-version');
        if (verLink) verLink.addEventListener('click', function (ev) {
          ev.preventDefault();
          dlg.close();
          switchTab('evaluate');
        });
        var saveBtn = box.querySelector('.wf-trace-save-case');
        var savePanel = box.querySelector('.wf-trace-case');
        if (saveBtn) saveBtn.addEventListener('click', function () {
          var targetWf = t.workflow_id || workflowId || 'main';
          saveBtn.disabled = true;
          if (savePanel) { savePanel.hidden = false; savePanel.innerHTML = '<p class="hint" style="margin:0">Saving' + String.fromCharCode(8230) + '</p>'; }
          var saveUrl = (!targetWf || targetWf === 'main')
            ? ('/agents/' + encodeURIComponent(name) + '/evals/cases')
            : ('/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(targetWf) + '/evals/cases');
          fetchJsonRetryOnce(saveUrl, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ runId: t.execution_id }),
          }).then(function (res) {
            if (!res.ok) {
              saveBtn.disabled = false;
              if (savePanel) savePanel.innerHTML = '<p class="error">' + escapeHtml((res.body && res.body.error) || 'Could not save eval case') + '</p>';
              return;
            }
            saveBtn.textContent = 'Saved as eval case';
            evalLoadedFor = null;
            if (savePanel) {
              savePanel.innerHTML = '<p style="margin:0"><span class="le-pill good">Saved</span> Added to this agent' + String.fromCharCode(8217) + 's golden eval cases. <a href="#" class="wf-link ag-trace-to-eval">Open Evaluate</a></p>';
              var toEval = savePanel.querySelector('.ag-trace-to-eval');
              if (toEval) toEval.addEventListener('click', function (ev) { ev.preventDefault(); dlg.close(); switchTab('evaluate'); });
            }
          });
        });
      })
      .catch(function (err) {
        if (!dlg.open) return;
        box.innerHTML = traceBarHtml(name, runId) + '<p class="error">Could not load the trace: ' + escapeHtml(err.message) + '</p>';
        var backBtn = box.querySelector('.wf-trace-back');
        if (backBtn) backBtn.addEventListener('click', function () { dlg.close(); });
      });
  }

  // Runs tab: this agent's recent runs and conversations together, newest first,
  // with inline View trace popup on every run.
  function loadRecentActivity(name) {
    var host = detail.querySelector('#ovRecent');
    if (!host) return;
    Promise.all([
      fetch('/inbox/items?view=all&agent=' + encodeURIComponent(name), { headers: { accept: 'application/json' }, cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : { items: [] }; }).catch(function () { return { items: [] }; }),
      fetch('/agents/' + encodeURIComponent(name) + '/activity', { headers: { accept: 'application/json' }, cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : { conversations: [] }; }).catch(function () { return { conversations: [] }; }),
      fetch('/agents/' + encodeURIComponent(name) + '/evals', { headers: { accept: 'application/json' }, cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : { cases: [] }; }).catch(function () { return { cases: [] }; }),
    ]).then(function (triple) {
      if (currentName !== name) return;
      var savedRunIds = {};
      ((triple[2] && triple[2].cases) || []).forEach(function (c) {
        if (c && c.fromRun) savedRunIds[c.fromRun] = true;
      });
      var STATES = { needs: ['warn', 'Needs you'], running: ['accent', 'Running'], completed: ['good', 'Completed'], failed: ['bad', 'Failed'] };
      var DOT = ' ' + String.fromCharCode(183) + ' ';
      var runs = ((triple[0] && triple[0].items) || []).map(function (it) {
        var st = it.waiting && it.waiting.length
          ? ['warn', it.waiting.indexOf('approval') !== -1 ? 'Approval needed' : 'Question for you']
          : (STATES[it.state] || ['neutral', it.state || 'Run']);
        return {
          kind: 'run',
          id: it.id,
          workflowId: it.workflowId || 'main',
          at: it.waitingSince || it.lastActivity || '',
          href: '/inbox?item=' + encodeURIComponent(it.id),
          title: it.title || it.workflowTitle || 'Agent run',
          sub: [it.workflowTitle && it.workflowTitle !== it.title ? it.workflowTitle : 'Run', it.summary || ''].filter(Boolean).join(DOT),
          pill: st,
        };
      });
      var chats = ((triple[1] && triple[1].conversations) || []).map(function (c) {
        return {
          kind: 'chat',
          at: c.lastAt,
          href: '/playground?agent=' + encodeURIComponent(name) + '&session=' + encodeURIComponent(c.sessionId),
          title: 'Conversation',
          sub: c.sessionId + DOT + c.calls + (c.calls === 1 ? ' model call' : ' model calls'),
          pill: ['neutral', 'Chat'],
        };
      });
      var all = runs.concat(chats).sort(function (x, y) { return String(y.at).localeCompare(String(x.at)); }).slice(0, 25);
      var links = '<span class="ov-recent-links"><a href="/inbox?agent=' + encodeURIComponent(name) + '">All runs in the Inbox ' + String.fromCharCode(8594) + '</a>' +
        '<a href="/audit?agent=' + encodeURIComponent(name) + '">Audit trail ' + String.fromCharCode(8594) + '</a></span>';
      host.innerHTML = '<div class="ov-recent-head"><h3>Recent runs &amp; conversations</h3>' + links + '</div>' +
        (all.length
          ? '<div class="ag-runs-list">' + all.map(function (r) {
              var caseBtn = '';
              if (r.kind === 'run' && r.id) {
                caseBtn = savedRunIds[r.id]
                  ? '<span class="le-pill allow">Eval case</span>'
                  : '<button type="button" class="ag-trace-btn ag-case-btn" data-ag-add-case="' + escapeHtml(r.id) + '" data-ag-wf="' + escapeHtml(r.workflowId || 'main') + '">+ Eval case</button>';
              }
              var traceBtn = r.kind === 'run' && r.id
                ? '<button type="button" class="ag-trace-btn" data-ag-trace="' + escapeHtml(r.id) + '" data-ag-wf="' + escapeHtml(r.workflowId || 'main') + '">View trace</button>'
                : '';
              return '<div class="ag-run-row"><a class="ag-run-main" href="' + r.href + '"><span class="ag-run-title">' + escapeHtml(r.title) + '</span>' +
                (r.sub ? '<span class="ag-run-sub">' + escapeHtml(r.sub) + '</span>' : '') + '</a>' +
                '<span class="ag-run-side">' + caseBtn + traceBtn + '<span class="le-pill ' + r.pill[0] + '">' + escapeHtml(r.pill[1]) + '</span>' +
                (r.at ? '<span class="hint">' + escapeHtml(leShell.ago(r.at)) + '</span>' : '') + '</span></div>';
            }).join('') + '</div>'
          : '<p class="hint" style="margin:0">No runs yet. Dry-run this agent on Evaluate, click Run now on Setup, or start a Chat.</p>');
      if (!host.dataset.traceWired) {
        host.dataset.traceWired = '1';
        host.addEventListener('click', function (ev) {
          var addBtn = ev.target.closest && ev.target.closest('[data-ag-add-case]');
          if (addBtn) {
            ev.preventDefault();
            var runId = addBtn.getAttribute('data-ag-add-case');
            var wf = addBtn.getAttribute('data-ag-wf') || 'main';
            var saveUrl = (!wf || wf === 'main')
              ? ('/agents/' + encodeURIComponent(currentName) + '/evals/cases')
              : ('/agents/' + encodeURIComponent(currentName) + '/workflows/' + encodeURIComponent(wf) + '/evals/cases');
            addBtn.disabled = true;
            addBtn.textContent = 'Saving' + String.fromCharCode(8230);
            fetch(saveUrl, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ runId: runId }),
            })
              .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
              .then(function (res) {
                if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not add eval case');
                evalLoadedFor = null;
                var pill = document.createElement('span');
                pill.className = 'le-pill allow';
                pill.textContent = 'Eval case';
                if (addBtn.parentNode) addBtn.parentNode.replaceChild(pill, addBtn);
              })
              .catch(function (err) {
                addBtn.disabled = false;
                addBtn.textContent = '+ Eval case';
                alert(err.message || 'Could not save eval case');
              });
            return;
          }
          var btn = ev.target.closest && ev.target.closest('[data-ag-trace]');
          if (!btn) return;
          ev.preventDefault();
          openAgentRunTrace(currentName, btn.getAttribute('data-ag-trace'), btn.getAttribute('data-ag-wf'));
        });
      }
      var requestedRun = new URLSearchParams(location.search).get('run');
      if (requestedRun && currentTab === 'runs' && openedRunParam !== requestedRun) {
        openedRunParam = requestedRun;
        var matchedRun = runs.filter(function (x) { return x.id === requestedRun; })[0];
        openAgentRunTrace(name, requestedRun, matchedRun ? matchedRun.workflowId : 'main');
      }
    });
  }

  function renderDetail(cfg) {
    currentCfg = cfg;
    var gChip = guardChip(cfg);
    var headChips = [modelChip(cfg)].concat(gChip ? [gChip] : []).concat([{ text: defaultDecisionText(cfg.permissions.defaultDecision) }]);
    var policyCount = (cfg.permissions && cfg.permissions.rules ? cfg.permissions.rules.length : 0) + (cfg.guards && cfg.guards.state === 'active' ? cfg.guards.count : 0);
    detail.innerHTML =
      leShell.renderHead({
        name: cfg.name,
        displayName: cfg.displayName,
        prompt: cfg.systemPrompt,
        chips: headChips,
        tab: currentTab,
        counts: { tools: cfg.tools.length, skills: (cfg.skills || []).filter(function (s) { return s.name !== 'main'; }).length, abilities: cfg.abilityCount, guardrails: policyCount },
      }) +
      '<div class="le-scroll"><div class="le-page" style="display:block">' +
      '<div class="tab-panel" data-tab-panel="overview">' + renderOverviewHtml(cfg) + '</div>' +
      '<div class="tab-panel" data-tab-panel="runs">' +
        '<div class="ov-week" id="ovWeek"><span class="hint">This week' + String.fromCharCode(8230) + '</span></div>' +
        '<section class="ov-recent" id="ovRecent"><div class="ov-recent-head"><h3>Recent runs &amp; conversations</h3></div><p class="hint">Loading' + String.fromCharCode(8230) + '</p></section>' +
      '</div>' +
      '<dialog class="wf-trace-dialog" id="agRunTraceDlg" aria-label="Run trace"><div class="wf-trace" id="agRunTraceBox"></div></dialog>' +
      '<div class="tab-panel" data-tab-panel="evaluate">' + renderEvaluatePlaceholder() + '</div>' +
      '<div class="tab-panel" data-tab-panel="policies">' +
        '<p class="muted pm-intro">Deterministic guardrails for this agent: code hooks (<code>hooks/</code>), workspace context access, and conditional permission rules (<code>actauth.yml</code>) enforced on every tool call.</p>' +
        renderAgentGuardsCard(cfg) +
        '<div class="pol-context-card" id="agentContextAccessCard"><div class="pol-guards-main"><div class="pol-guards-head"><strong>Workspace Context access</strong></div><p class="hint" style="margin:0">Loading&hellip;</p></div></div>' +
        '<h2 class="advanced-part" id="advanced-rules">Permission rules</h2>' +
        renderActauthTabPlaceholder() +
        '<div id="advancedRulesContent"><p class="hint">Loading&hellip;</p></div>' +
      '</div>' +
      // Setup -> Skills section (first-class, right after Overview & Model)
      '<div class="tab-panel" data-tab-panel="setup-skills">' +
        '<div class="setup-sec-head" id="setup-skills"><h2>Skills</h2><p class="hint">Job-specific playbooks and SOPs loaded on demand when needed, and refined by Self-Improve.</p></div>' +
        '<div data-tab-panel="skills">' + renderSkillsTabHtml(cfg) + '</div>' +
      '</div>' +
      // Setup -> Unified Tools section (All tools typed + 6-source Add/Manage + Tool Keys)
      '<div class="tab-panel" data-tab-panel="setup-tools">' +
        '<div class="setup-sec-head" id="setup-tools"><h2>Tools</h2><p class="hint">All tools on this agent ' + String.fromCharCode(8212) + ' MCP apps, ability packages, custom HTTP &amp; TypeScript code tools, gateway tools, and subagents (agent as tool).</p></div>' +
        '<div data-tab-panel="tools">' + renderToolsTabHtml(cfg) + '</div>' +
        renderAbilitiesTabPlaceholder() +
        '<details class="setup-keys" id="setup-keys">' +
          '<summary class="setup-keys-sum"><span>API Keys &amp; Environment</span><span id="setupKeysBadge" class="le-pill neutral">Checking' + String.fromCharCode(8230) + '</span></summary>' +
          '<div class="setup-keys-body">' + renderEnvTabPlaceholder() + '</div>' +
        '</details>' +
      '</div>' +
      // Setup -> Danger zone
      '<div class="tab-panel" data-tab-panel="setup-danger">' +
        '<div class="setup-sec-head" id="setup-danger"><h2 id="advanced-delete">Delete this agent</h2></div>' +
        renderDeleteAgentHtml(cfg) +
      '</div>' +
      '<div class="tab-panel" data-tab-panel="messaging">' + renderMessagingTabPlaceholder() + '</div>' +
      '<div class="tab-panel" data-tab-panel="schedules">' + renderSchedulesTabPlaceholder() + '</div>' +
      '</div></div>';

    wireSkillsHandlers(cfg.name);
    wireOverviewHandlers(cfg.name);
    wireDeleteAgent(cfg.name);
    wireUnifiedToolsFilter(cfg);
    wireHttpToolFormHandlers(cfg.name);
    wireCodeToolFormHandlers(cfg.name);
    wireGatewayPopupHandlers(cfg.name);
    wireToolSelectDialogHandlers();

    empty.style.display = 'none';
    detail.style.display = 'flex';
    switchTab(initialAdvancedPart || currentTab);
    initialAdvancedPart = null;
    fillOverviewCards(cfg.name);
  }

  function fetchAgentConfig(name) {
    return fetch('/agents/' + encodeURIComponent(name) + '/config')
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); });
  }

  // prefetched: the config request already under way for this agent, as
  // on a first load, which asks for it alongside the agent list.
  function selectAgent(name, prefetched) {
    currentName = name;
    gatewayLoadedFor = null;
    lastGatewaySources = null;
    lastGatewayStatus = null;
    activeToolTypeFilter = 'all';
    actauthLoadedFor = null;
    envLoadedFor = null;
    abilitiesLoadedFor = null;
    evalLoadedFor = null;
    leShell.setActive(name);
    // On a first load the page's own "Loading…" stays up; only a switch
    // from an agent already shown needs one in its place.
    if (detail.style.display !== 'none') detail.innerHTML = '<p class="muted" style="padding:24px">Loading&hellip;</p>';
    (prefetched || fetchAgentConfig(name))
      .then(function (result) {
        if (currentName !== name) return;
        // A non-ok response's body is {error: "..."}, not a real config
        // — rendering it as one would crash somewhere deep in
        // renderDetail (e.g. reading .model.provider off an object with
        // no .model at all) with a confusing, unrelated-looking message
        // instead of the actual server-side error this route already
        // went out of its way to surface clearly (see handleAgentConfig
        // Get's own doc comment).
        if (!result.ok) throw new Error(result.body.error || 'request failed');
        renderDetail(result.body);
      })
      .catch(function (err) {
        if (currentName !== name) return;
        empty.style.display = 'none';
        detail.style.display = 'flex';
        detail.innerHTML = '<p class="error">Could not load config: ' + escapeHtml(err.message) + '</p>';
      });
  }

  // Another agent in the sidebar opens in place, on the same tab: the
  // address changes as a click on the link would, without reloading the
  // page or the agent list.
  document.addEventListener('click', function (ev) {
    var link = ev.target.closest('a[data-le-agent]');
    if (!link || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    if (document.querySelector('dialog[open]')) return;
    ev.preventDefault();
    var name = link.dataset.leAgent;
    if (name === currentName) return;
    history.pushState(null, '', leShell.tabHref(name, currentTab));
    selectAgent(name);
  });
  window.addEventListener('popstate', function () {
    var params = window.leQuery();
    var name = params.get('agent');
    if (!name) return;
    currentTab = resolveTab(params.get('tab'));
    if (name !== currentName) selectAgent(name); else switchTab(currentTab);
  });

  // Chat is a real link to the playground; every other tab, and every
  // Overview card pointing at one, switches in place. Delegated once
  // here because Overview's cards are re-rendered after every edit.
  detail.addEventListener('click', function (ev) {
    var link = ev.target.closest('a[data-tab]');
    if (!link || link.dataset.tab === 'chat' || ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
    ev.preventDefault();
    switchTab(link.dataset.tab);
  });

  var initialParams = window.leQuery();
  currentTab = resolveTab(initialParams.get('tab'));
  // An old ?tab=tools or ?tab=skills link: scrolled to that part once loaded.
  var initialAdvancedPart = TAB_ALIASES[initialParams.get('tab')] ? initialParams.get('tab') : null;
  // The agent asked for is fetched alongside the list, not after it.
  var requestedAgent = initialParams.get('agent');
  var prefetchedConfig = requestedAgent ? fetchAgentConfig(requestedAgent) : null;
  if (prefetchedConfig) prefetchedConfig.catch(function () {});
  leShell.ready.then(function (agents) {
    if (!agents.length) {
      empty.innerHTML = leShell.loadError()
        ? 'Could not load agents: ' + escapeHtml(leShell.loadError()) + '. Reload the page to try again.'
        : 'No agents yet. <a href="/agents?view=hire">Hire one</a> or add a folder under agents/.';
      return;
    }
    var found = agents.some(function (a) { return a.name === requestedAgent; });
    selectAgent(found ? requestedAgent : agents[0].name, found ? prefetchedConfig : null);
  });
})();
</script>
</body>
</html>
`