// The HTML face of GET /agents. adapters/http.ts content-negotiates that
// route: a browser navigating there (Accept: text/html, ...) gets this
// page; a client fetching it programmatically (fetch()'s default
// Accept: */*, same as playground.ts and agents-config-page.ts's own
// fetch('/agents') calls) still gets the plain {agents: [...]} JSON body
// that route always returned, unchanged. See web/dev-ui-styles.ts for
// why the look is a shared import rather than a third copy of the same CSS.
import { devUiCss, themeHeadHtml } from './dev-ui-styles.js'
import { WORKFLOW_GLYPH, consoleShellScript, consoleSidebarHtml } from './console-shell.js'
import { MASCOT_CSS, mascotSvg } from './mascot.js'
import { PACK_HIRE_CSS, PACK_HIRE_SCRIPT } from './pack-hire.js'
import { PACK_POPUP_CSS } from './pack-popup.js'

export const agentsListPageHtml: string = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>LoopEngine Agents</title>
${themeHeadHtml}<style>${devUiCss}${MASCOT_CSS}${PACK_HIRE_CSS}${PACK_POPUP_CSS}
  .ag { max-width: 1120px; display: grid; gap: 0; }
  .ag-hero { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; padding: 36px 22px 28px; border: 1px solid var(--line); border-bottom: 0; }
  .ag-hero .le-mascot { flex: none; margin-bottom: -6px; filter: drop-shadow(0 8px 10px rgba(0, 0, 0, .12)); }
  .ag-cols2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  /* Hire an agent as one block of joined rounded boxes: its wrappers
     (#hirePacks, each .ag-sec) lay out nothing, so every heading, grid,
     note and the add box is a box in the block, as on Your agents. */
  .ag-hire > #hireBuiltIn, .ag-hire > #hirePacks, .ag-hire > #hireAdd, .ag-hire .ag-sec { display: contents; }
  .ag-hire .ag-sec-head, .ag-hire .ph-install, .ag-hire .ph-loading, .ag-hire #hirePacks > p { border: 1px solid var(--line); border-radius: 6px; background: var(--bg); margin: -1px 0 0; }
  .ag-hire .ph-loading { padding: 18px 22px; }
  .ag-hire #hirePacks > .ag-sec + .ag-sec .ag-sec-head, .ag-hire .ag-sec + .ag-sec .ag-sec-head { border-top: 1px solid var(--line); }
  .ag-hire #hirePacks > p { padding: 12px 22px; }
  .ag-hire .le-grid.le-tile-grid { margin-top: -1px; background: none; border-radius: 0; }
  #hireBuiltIn .le-grid.le-tile-grid.ph-grid { gap: 14px; padding: 16px; margin-top: -1px; background: var(--bg); border: 1px solid var(--line); border-radius: 6px; box-shadow: none; }
  .ph-foot a.ph-open-btn { display: inline-flex; align-items: center; height: 32px; padding: 0 14px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 13px; font-weight: 500; text-decoration: none; white-space: nowrap; }
  .ph-foot a.ph-open-btn:hover { background: var(--surface); }
  .ag-cols1 { grid-template-columns: minmax(0, 1fr); }
  .ag-cols3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .ag-cols1[hidden] { display: none; }
  .ag-card { display: grid; gap: 14px; align-content: start; padding: 20px 22px; background: var(--bg); }
  .ag-filler { background: var(--bg); }
  /* Your agents: the agents themselves on grey, with a slightly darker
     line, so they stand apart from the title and the Hire / Not sure boxes. */
  #agentUl > .ag-card { background: var(--surface); border-color: color-mix(in srgb, var(--ink) 8%, var(--line)); position: relative; z-index: 1; }
  #agentUl > .ag-card .ag-icon { background: var(--bg); }
  /* Your agents, as Hire an agent's: each its own box, lightly tinted with
     the main colour, two to a row on white with room between them; its
     icon and Open stay white on the tint. */
  .le-tiles > .le-grid.le-tile-grid.ag-agent-grid { gap: 14px; padding: 16px; margin-top: -1px; background: var(--bg); border: 1px solid var(--line); border-radius: 6px; box-shadow: none; }
  #agentUl.ag-agent-grid > .ag-card { margin: 0; border: 1px solid color-mix(in srgb, var(--accent) 18%, var(--line)); border-radius: 12px; background: color-mix(in srgb, var(--accent) 6%, var(--bg)); box-shadow: 0 1px 2px rgba(0, 0, 0, .03); transition: border-color .12s, box-shadow .12s; }
  #agentUl.ag-agent-grid > .ag-card:hover { border-color: color-mix(in srgb, var(--accent) 50%, var(--line)); box-shadow: 0 6px 18px rgba(0, 0, 0, .07); }
  #agentUl.ag-agent-grid > .ag-empty { border: 0; }
  #agentUl[hidden], #agentTiles[hidden] { display: none; }
  /* Its workflows: a shade deeper than the card's tint, no edge, quiet text,
     the icon in the main colour (as how a workflow starts, on Workflows). */
  #agentUl .ag-chip.ag-wf { gap: 6px; background: color-mix(in srgb, var(--accent) 11%, var(--bg)); border-color: transparent; color: var(--ink-muted); font-weight: 500; }
  #agentUl .ag-chip.ag-wf .le-glyph { color: var(--accent); }
  #agentUl a.ag-chip.ag-wf:hover { background: color-mix(in srgb, var(--accent) 18%, var(--bg)); border-color: transparent; color: var(--ink); }
  @media (prefers-reduced-motion: reduce) { #agentUl.ag-agent-grid > .ag-card { transition: none; } }
  @media (max-width: 860px) { .le-tiles > .le-grid.le-tile-grid.ag-agent-grid { padding: 12px; gap: 12px; } }
  .ag-card-head { display: grid; grid-template-columns: 34px minmax(0, 1fr) auto; gap: 12px; align-items: start; }
  .ag-icon { width: 34px; height: 34px; display: grid; place-items: center; border-radius: 10px; border: 1px solid var(--line); color: var(--accent); box-shadow: 0 1px 2px rgba(0, 0, 0, .05); }
  .ag-icon svg { width: 16px; height: 16px; }
  .ag-icon.live { color: var(--good); }
  .ag-card-text { display: grid; gap: 3px; min-width: 0; }
  .ag-card-title { font-size: 15px; font-weight: 600; overflow-wrap: anywhere; color: var(--ink); text-decoration: none; }
  a.ag-card-title:hover { text-decoration: underline; }
  .ag-id { font-family: var(--font-mono); font-size: 11.5px; color: var(--ink-faint); font-weight: 400; margin-left: 6px; }
  .ag-card-desc { font-size: 13px; line-height: 1.5; color: var(--ink-muted); overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  .ag-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .ag-chip { display: inline-flex; align-items: center; height: 26px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--line); font-size: 12px; color: var(--ink-muted); white-space: nowrap; text-decoration: none; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  .ag-chip.strong { background: var(--surface); border-color: transparent; color: var(--ink); font-weight: 500; }
  .ag-chip.good { background: var(--good-soft); border-color: transparent; color: var(--good); font-weight: 600; }
  .ag-chip.warn { background: var(--warn-soft); border-color: transparent; color: var(--warn); font-weight: 600; }
  a.ag-chip:hover { color: var(--ink); border-color: var(--ink-faint); }
  /* Its apps and abilities: logo and name, quiet. */
  .ag-kits { display: flex; flex-wrap: wrap; gap: 4px 12px; text-decoration: none; }
  .ag-kit { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--ink-muted); white-space: nowrap; }
  .ag-kits:hover .ag-kit { color: var(--ink); }
  .ag-kit-icon { position: relative; width: 18px; height: 18px; flex: none; border-radius: 5px; border: 1px solid var(--line); background: var(--surface); color: var(--ink-faint); display: inline-grid; place-items: center; overflow: hidden; }
  .ag-kit-icon svg { width: 11px; height: 11px; }
  .ag-kit-icon img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; padding: 2px; box-sizing: border-box; background: var(--bg); }
  /* A workflow: in the theme's colour. */
  .ag-chip.ag-wf { color: var(--accent-ink); font-weight: 500; }
  a.ag-chip.ag-wf:hover { color: var(--accent-ink); border-color: var(--accent-ink); background: var(--accent-soft); }
  .ag-add-wf { display: inline-flex; align-items: center; height: 26px; padding: 0 10px; border-radius: 7px; border: 1px dashed var(--ink-faint); font-size: 12px; font-weight: 500; color: var(--ink-muted); text-decoration: none; white-space: nowrap; }
  .ag-add-wf:hover { border-style: solid; border-color: var(--ink-muted); color: var(--ink); background: var(--surface); }
  .ag-actions { display: flex; gap: 8px; align-items: center; }
  .ag-actions a { display: inline-flex; align-items: center; height: 30px; padding: 0 12px; border-radius: 9px; font-size: 13px; font-weight: 600; text-decoration: none; border: 1px solid var(--line); color: var(--ink); background: var(--bg); }
  .ag-actions a:hover { background: var(--surface); }
  .ag-actions a.dark { background: var(--primary); border-color: var(--primary); color: var(--on-primary); }
  .ag-actions a.dark:hover { opacity: .88; }
  .ag-tile { display: grid; gap: 6px; align-content: start; padding: 22px; background: var(--bg); text-decoration: none; color: inherit; transition: background .15s; }
  .ag-tile:hover { background: var(--surface); }
  .ag-tile b { font-size: 15px; font-weight: 600; color: var(--ink); }
  .ag-tile span { font-size: 13px; color: var(--ink-muted); line-height: 1.45; }
  /* Hire an agent: its sections, each a heading over a grid. */
  .ag-view[hidden] { display: none; }
  .ag-sec { display: grid; gap: 0; }
  .ag-sec-head { display: grid; gap: 4px; padding: 22px 22px 14px; border: 1px solid var(--line); border-bottom: 0; }
  .ag-sec-head h3 { margin: 0; font-size: 16px; font-weight: 600; }
  .ag-sec-head .hint { margin: 0; }
  .ag-sec + .ag-sec .ag-sec-head { border-top: 0; }
  .ag-tile button.ag-tile-btn { justify-self: start; height: 32px; padding: 0 14px; border-radius: 9px; font-size: 13px; margin-top: 6px; }
  .ag-empty { padding: 40px 32px; text-align: center; color: var(--ink-muted); font-size: 14px; background: var(--bg); grid-column: 1 / -1; margin: 0; }
  .ag-topbar-link { display: inline-flex; align-items: center; height: 36px; padding: 0 14px; border-radius: 10px; border: 1px solid var(--line); font-size: 13.5px; font-weight: 500; color: var(--ink); text-decoration: none; }
  .ag-topbar-link:hover { background: var(--surface); }
  .hint { font-size: 12.5px; color: var(--ink-muted); }
  .error { font-size: 13px; color: var(--bad); }
  #newAgentResult { margin: 12px 2px 0; }
  /* New agent, in a dialog like Create schedule. */
  .ag-dialog { width: min(920px, calc(100vw - 32px)); max-height: calc(100vh - 48px); padding: 0; border: 1px solid var(--line); border-radius: 18px; background: var(--bg); color: var(--ink); box-shadow: 0 24px 60px rgba(0, 0, 0, .22); overflow: hidden; }
  .ag-dialog::backdrop { background: rgba(20, 24, 25, .35); backdrop-filter: blur(3px); }
  .ag-dialog form { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; max-height: calc(100vh - 50px); }
  .ag-dlg-head { display: flex; align-items: center; gap: 8px; padding: 16px 22px; border-bottom: 1px solid var(--line); }
  .ag-dlg-head h2 { margin: 0 auto 0 0; font-size: 18px; font-weight: 500; }
  .ag-dlg-head button { height: 34px; padding: 0 14px; border-radius: 9px; font-size: 13px; }
  .ag-dlg-body { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); overflow: auto; }
  .ag-dlg-col { display: grid; align-content: start; }
  .ag-dlg-col + .ag-dlg-col { border-left: 1px solid var(--line); background: var(--surface); }
  .ag-field { display: grid; gap: 9px; padding: 16px 22px; border-bottom: 1px solid var(--line); }
  .ag-field:last-child { border-bottom: 0; }
  .ag-field > label, .ag-field-k { font-size: 14px; font-weight: 500; }
  .ag-field label { display: grid; gap: 9px; }
  .ag-field .hint { margin: 0; line-height: 1.45; }
  .ag-field input, .ag-field select { height: 38px; border-radius: 9px; font-size: 13.5px; width: 100%; box-sizing: border-box; }
  .ag-field textarea { min-height: 110px; border-radius: 9px; font-size: 13.5px; width: 100%; box-sizing: border-box; }
  .ag-dlg-foot { padding: 12px 22px; border-top: 1px solid var(--line); font-size: 13px; color: var(--ink-muted); min-height: 46px; display: flex; align-items: center; }
  .ag-dlg-foot:not(:has(.error[style*="block"])) { display: none; }
  @media (max-width: 860px) {
    .ag-hero { padding: 24px 22px 20px; }
    .ag-hero .le-mascot { display: none; }
    .ag-cols2, .ag-cols3 { grid-template-columns: minmax(0, 1fr); }
    .ag-dlg-body { grid-template-columns: minmax(0, 1fr); }
    .ag-dlg-col + .ag-dlg-col { border-left: 0; border-top: 1px solid var(--line); }
    .le-search, .ag-topbar-link { display: none; }
  }
</style>
</head>
<body data-le-page="agents">
<div class="le-app">
${consoleSidebarHtml}
<main class="le-main">
  <header class="le-topbar">
    <button type="button" class="le-menu-btn" data-le-menu aria-label="Open navigation">&#9776;</button>
    <h1 class="le-topbar-title" id="agTitle">Agents</h1>
    <span class="le-pill accent" id="agSpacePill" hidden></span>
    <span class="le-topbar-gap"></span>
    <label class="le-search"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input type="search" id="agSearch" placeholder="Search agents" aria-label="Search agents"></label>
    <a class="le-btn-dark" href="/agents?view=hire" data-to-view="hire" id="hireBtn">Hire an agent</a>
  </header>
  <div class="le-scroll"><div class="le-page">
  <div class="ag ag-view le-tiles" id="agYours">
    <div class="ag-hero"><div><h2 class="le-display">Your agents</h2><p class="le-display-sub" id="agSub">Each agent owns one focused job, with its own instructions, skills, tools, triggers and guards. Open one to chat, evaluate or configure it.</p></div>${mascotSvg(92)}</div>
    <div class="le-grid le-tile-grid ag-cols2 ag-agent-grid" id="agentUl"><p class="ag-empty">Loading&hellip;</p></div>
    <div class="le-grid le-tile-grid ag-cols3" id="agentTiles"></div>
    <p class="hint" id="newAgentResult" style="display:none"></p>
  </div>
  <div class="ag ag-view le-tiles ag-hire" id="agHire" hidden>
    <div class="ag-hero"><div><h2 class="le-display">Hire an agent</h2><p class="le-display-sub">Pick a ready-made agent for your business. Each one already knows the job: it comes with its skills, tools and guards, and asks you before anything you haven't allowed.</p></div>${mascotSvg(92)}</div>
    <div id="hireBuiltIn"></div>
    <div id="hirePacks"></div>
    <section class="ag-sec"><div class="ag-sec-head"><h3>Or build your own</h3></div>
      <div class="le-grid le-tile-grid ag-cols2">
        <div class="ag-tile"><b>Start from scratch</b><span>A focused agent: set its job, connect apps or write custom HTTP/TypeScript tools, and dry-run it safely.</span><button type="button" id="newAgentBtn" class="ag-tile-btn" data-le-build-agent>+ Build an agent</button></div>
        <a class="ag-tile" href="/radar"><b>Not sure what to build?</b><span>Run Agent Radar on a sample, 1 connected app, or 3 quick questions to find your highest-ROI agent.</span></a>
      </div></section>
    <div id="hireAdd"></div>
  </div>
  </div></div>
</main>
</div>
<dialog class="ag-dialog" id="newAgentDialog" aria-labelledby="agDlgTitle">
  <form id="newAgentForm">
    <div class="ag-dlg-head"><h2 id="agDlgTitle">New agent</h2><button type="button" id="cancelNewAgentBtn">Cancel</button><button type="submit" class="primary">Create agent</button></div>
    <div class="ag-dlg-body">
      <div class="ag-dlg-col">
        <div class="ag-field"><label for="agId">ID</label><input type="text" id="agId" name="name" placeholder="support-agent" pattern="[a-z0-9]+(-[a-z0-9]+)*" maxlength="40" required autocapitalize="off" spellcheck="false"><p class="hint">Lowercase letters, numbers and hyphens. Its folder agents/&lt;id&gt;/ and API address use it, so it can't be changed later; give it a display name any time on its Overview.</p></div>
        <div class="ag-field"><label for="agPrompt">Instructions</label><textarea id="agPrompt" name="systemPrompt" placeholder="You are ..."></textarea><p class="hint">Who it is, its focused job, and the rules it always follows.</p></div>
      </div>
      <div class="ag-dlg-col">
        <div class="ag-field"><label for="agProvider">Model provider</label>
          <select id="agProvider" name="provider">
            <option value="openai" selected>openai</option>
            <option value="anthropic">anthropic</option>
            <option value="gemini">gemini</option>
            <option value="meta">meta</option>
            <option value="xai">xai</option>
            <option value="deepseek">deepseek</option>
            <option value="kimi">kimi</option>
            <option value="glm">glm</option>
          </select></div>
        <div class="ag-field" id="modelNameLabel"><label>Model name
          <input type="text" name="modelName" value="gpt-6-luna" placeholder="model name"></label><p class="hint">Choose Other&hellip; to type a model that isn't listed.</p></div>
        <div class="ag-field"><span class="ag-field-k">Not sure what to build?</span><p class="hint"><a href="/radar">Open Agent Radar</a>: scan a work sample, 1 connected app, or 3 quick questions to find your highest-ROI agent.</p></div>
      </div>
    </div>
    <div class="ag-dlg-foot"><p class="error" id="newAgentError" style="display:none;margin:0"></p></div>
  </form>
</dialog>
${consoleShellScript}
<script>${PACK_HIRE_SCRIPT}</script>
<script>
(function () {
  var agentUl = document.getElementById('agentUl');
  var agentTiles = document.getElementById('agentTiles');
  var hireBuiltIn = document.getElementById('hireBuiltIn');
  var newAgentBtn = document.getElementById('newAgentBtn');
  var newAgentDialog = document.getElementById('newAgentDialog');
  var newAgentForm = document.getElementById('newAgentForm');
  var newAgentError = document.getElementById('newAgentError');
  var newAgentResult = document.getElementById('newAgentResult');
  var cancelNewAgentBtn = document.getElementById('cancelNewAgentBtn');
  var search = document.getElementById('agSearch');
  var GLYPH_FLOW = '${WORKFLOW_GLYPH}';
  var KIT_KIND = { app: 'App', ability: 'Ability', composio: 'Via Composio' };
  var KIT_ICONS = {
    app: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2v6"/><path d="M15 2v6"/><path d="M6 8h12v4a6 6 0 0 1-12 0z"/><path d="M12 18v4"/></svg>',
    ability: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 3 7v10l9 5 9-5V7z"/><path d="m3 7 9 5 9-5"/><path d="M12 12v10"/></svg>'
  };
  KIT_ICONS.composio = KIT_ICONS.app;
  var ICON_AGENT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="7" width="16" height="12" rx="3"/><path d="M12 3v4"/><circle cx="9" cy="13" r="1"/><circle cx="15" cy="13" r="1"/></svg>';
  var ICON_BUILTIN = '<span class="ph-ico" aria-hidden="true"><svg viewBox="3 3 18 18" fill="currentColor"><path d="M11 12a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm3.5 1.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z"/><path fill-rule="evenodd" clip-rule="evenodd" d="M12 5.5a1 1 0 0 1 1 1V7h4a3 3 0 0 1 3 3v3.5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V10a3 3 0 0 1 3-3h4v-.5a1 1 0 0 1 1-1ZM7 9h10a1 1 0 0 1 1 1v3.5a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V10a1 1 0 0 1 1-1Z"/></svg></span>';
  var ICON_CHECK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

  var agents = [];
  var workflowsBy = null;
  var dailyOpsBusy = false;
  var dailyOpsErr = '';

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Each agent as a focused operator card: status, apps/tools, Chat, Evaluate and Open.
  function cardHtml(agent) {
    var qs = '?agent=' + encodeURIComponent(agent.name);
    var list = workflowsBy ? workflowsBy[agent.name] || [] : null;
    var live = list ? list.filter(function (w) { return w.live; }).length : 0;
    // What it has installed: each app and ability by its logo and name.
    var kit = (agent.kit || []).map(function (k) {
      var fallback = KIT_ICONS[k.kind] || KIT_ICONS.ability;
      return '<span class="ag-kit" title="' + escapeHtml(k.title + ' (' + (KIT_KIND[k.kind] || k.kind) + ')') + '"><span class="ag-kit-icon" aria-hidden="true">' + fallback +
        (k.icon ? '<img src="' + escapeHtml(k.icon) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' : '') + '</span>' + escapeHtml(k.title) + '</span>';
    }).join('');
    var chips = (live ? '<span class="ag-chip good">Running</span>' : '<span class="ag-chip">On demand</span>') +
      (agent.skillCount && agent.skillCount > 1 ? '<span class="ag-chip">' + agent.skillCount + ' skills</span>' : '');
    return '<div class="ag-card">' +
      '<div class="ag-card-head"><span class="ag-icon' + (live ? ' live' : '') + '">' + ICON_AGENT + '</span>' +
        '<span class="ag-card-text"><a class="ag-card-title" href="/agents/config' + qs + '">' + escapeHtml(agent.displayName || agent.name) + (agent.displayName ? '<span class="ag-id">' + escapeHtml(agent.name) + '</span>' : '') + '</a>' +
          (agent.systemPrompt ? '<span class="ag-card-desc">' + escapeHtml(agent.systemPrompt) + '</span>' : '') + '</span>' +
        '<span class="ag-actions"><a class="dark" href="/playground' + qs + '">Chat</a><a href="/agents/config' + qs + '&tab=evaluate">Evaluate</a><a href="/agents/config' + qs + '&duplicate=1" title="Copy this agent with its apps, tools and guardrails">Duplicate</a><a href="/agents/config' + qs + '">Open</a></span></div>' +
      (kit ? '<a class="ag-kits" href="/agents/config' + qs + '&tab=abilities" title="Its apps and abilities">' + kit + '</a>' : '') +
      '<div class="ag-chips">' + chips + (agent.toSet ? '<a class="ag-chip warn" href="/agents/config' + qs + '&tab=env">' + agent.toSet + (agent.toSet === 1 ? ' setting' : ' settings') + ' to set</a>' : '') + '</div>' +
    '</div>';
  }

  function activeSpace() {
    return (window.leShell && window.leShell.space) ? window.leShell.space() : 'default';
  }
  function updateSpacePill() {
    var pill = document.getElementById('agSpacePill');
    if (!pill || !window.leShell || !window.leShell.spaceName) return;
    var nm = window.leShell.spaceName();
    var multi = (window.leShell.spaces && window.leShell.spaces().length > 1) || activeSpace() !== 'default' || nm !== 'Default';
    pill.textContent = nm;
    pill.hidden = !multi;
  }

  function render() {
    updateSpacePill();
    var sp = activeSpace();
    var inSpace = agents.filter(function (a) { return (a.space || 'default') === sp; });
    var q = (search.value || '').trim().toLowerCase();
    var shown = inSpace.filter(function (a) { return !q || [a.name, a.displayName || '', a.systemPrompt || ''].join(' ').toLowerCase().indexOf(q) !== -1; });
    var spLabel = (window.leShell && window.leShell.spaceName) ? window.leShell.spaceName() : 'Default';
    if (inSpace.length) document.getElementById('agSub').textContent = inSpace.length + (inSpace.length === 1 ? ' focused agent' : ' focused agents') + ' in ' + spLabel + '. Open one to evaluate, chat with it, or adjust its tools and guards.';
    else document.getElementById('agSub').textContent = 'No agents in ' + spLabel + ' yet. Build a focused agent or scan this space with Agent Radar.';
    var tiles = q ? [] : ['<a class="ag-tile" href="/agents?build=1" data-le-build-agent><b>+ Build an agent</b><span>Define a focused job, attach apps or custom HTTP/TypeScript tools, and test it safely in Evaluate.</span></a>',
      '<a class="ag-tile" href="/agents?view=hire" data-to-view="hire"><b>+ Hire an agent</b><span>A ready-made agent that already knows the job: its skills, tools and guards.</span></a>',
      '<a class="ag-tile" href="/radar"><b>Not sure what to build?</b><span>Agent Radar scans a sample, 1 connected app, or 3 quick questions to suggest your highest-ROI agent.</span></a>'];
    // As Hire an agent: the agents, each its own box, then Build, Hire and Not
    // sure in their own row below (alone, with no agents yet).
    agentUl.hidden = !inSpace.length && !q;
    agentUl.innerHTML = shown.length ? shown.map(cardHtml).join('') : '<p class="ag-empty">No agent matches.</p>';
    agentTiles.hidden = !tiles.length;
    agentTiles.innerHTML = tiles.join('');
    renderBuiltIn();
  }
  function renderBuiltIn() {
    if (!hireBuiltIn) return;
    var existing = agents.filter(function (a) { return a.name === 'daily-ops'; })[0];
    var label = existing ? (existing.displayName || existing.name) : 'Daily Ops';
    var installedLine = existing
      ? '<p class="ph-hired">' + ICON_CHECK + '<span>Already installed as <a href="/agents/config?agent=daily-ops">' + escapeHtml(label) + '</a></span></p>'
      : '';
    var action = existing
      ? '<a class="ph-open-btn" href="/agents/config?agent=daily-ops">Open ' + escapeHtml(label) + '</a>'
      : '<button type="button" class="primary ph-hire-btn" id="hireDailyOpsBtn"' + (dailyOpsBusy ? ' disabled' : '') + '>' + (dailyOpsBusy ? 'Installing' + String.fromCharCode(8230) : 'Hire') + '</button>';
    hireBuiltIn.innerHTML =
      '<section class="ag-sec"><div class="ag-sec-head"><div class="ph-preset-top"><h3>Built-in<span class="ph-count">1 agent</span></h3></div>' +
      '<p class="hint">Included with LoopEngine ' + String.fromCharCode(8212) + ' ready to run over your shared workspace Context.</p></div>' +
      '<div class="le-grid le-tile-grid ph-grid"><div class="ph-card">' +
      '<div class="ph-head">' + ICON_BUILTIN + '<div class="ph-text"><span class="ph-title">Daily Ops</span>' +
      '<span class="ph-badges"><span class="ph-chip strong">Built-in</span><span class="ph-chip">4 skills</span></span></div></div>' +
      '<p class="ph-desc">Chief-of-staff over your shared Context with 4 built-in skills: Morning Brief, Cost Watch, Daily &amp; Weekly Report, and Agent Suggestions.</p>' +
      installedLine +
      (dailyOpsErr ? '<p class="error" style="margin:0">' + escapeHtml(dailyOpsErr) + '</p>' : '') +
      '<div class="ph-foot">' + action + '</div></div></div></section>';
    var btn = document.getElementById('hireDailyOpsBtn');
    if (btn) btn.addEventListener('click', function () {
      if (dailyOpsBusy) return;
      dailyOpsBusy = true;
      dailyOpsErr = '';
      renderBuiltIn();
      fetch('/agents', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ preset: 'daily-ops', space: activeSpace() }),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error(res.body.error || 'Could not install Daily Ops');
          dailyOpsBusy = false;
          if (!res.body.registered) {
            dailyOpsErr = 'Created ' + res.body.path + ', but it could not be loaded live. Restart the server to pick it up.';
          }
          loadAgents();
        })
        .catch(function (err) {
          dailyOpsBusy = false;
          dailyOpsErr = err.message;
          renderBuiltIn();
        });
    });
  }
  search.addEventListener('input', render);
  if (window.leShell && window.leShell.spacesReady) window.leShell.spacesReady.then(render);
  document.addEventListener('le-space-change', render);

  // What each agent does, from its workflows.
  function fillWorkflows() {
    return fetch('/workflows/overview', { headers: { accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        workflowsBy = {};
        ((d && d.workflows) || []).forEach(function (w) { (workflowsBy[w.agent] = workflowsBy[w.agent] || []).push(w); });
        render();
      })
      .catch(function () {});
  }

  // (Re)loads the list from GET /agents.
  function loadAgents() {
    fetch('/agents')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        agents = data.agents || [];
        // With no agents yet (and no view asked for), start on Hire an agent.
        if (!agents.length && !params.get('view') && view !== 'hire') setView('hire');
        render();
      })
      .then(fillWorkflows)
      .catch(function (err) {
        agentUl.innerHTML = '<p class="ag-empty">Could not load agents: ' + escapeHtml(err.message) + '</p>';
      });
  }

  // handleCreateAgent (adapters/http.ts) loads and registers the new
  // agent into the *running* server immediately — see its own doc
  // comment for why that's safe (a module that's never been imported
  // before has nothing stale to invalidate, unlike hot-reloading an
  // already-loaded agent's code would). registered: true means it's
  // genuinely live already, so this just re-fetches the list rather than
  // telling the operator to restart anything. registered: false is
  // the rare fallback (the file was scaffolded, but loading it back
  // failed for some reason) — that case still needs a real restart,
  // same as before this existed; loopengine dev picks it up
  // automatically via its own --include 'agents/*/index.ts' (see
  // bin/cli.ts's own comment there).
  // Only providers with a key saved can be chosen (leShell.applyProviderKeys).
  // With no key at all, the agent is created without a model (the
  // scaffold's default), so the provider and model fields are switched off
  // and the note says so. If the keys can't be read, nothing is disabled.
  var providerSelect = newAgentForm.querySelector('select[name="provider"]');
  var modelNameLabel = document.getElementById('modelNameLabel');
  var providerKeys = null;

  function applyProviderKeys() {
    if (!providerKeys) return;
    var any = leShell.applyProviderKeys(newAgentForm, providerKeys);
    providerSelect.disabled = !any;
    modelNameLabel.style.display = any ? '' : 'none';
  }

  // form.reset() after an agent is created goes back to the markup's
  // openai default even without a key; apply the keys again first. The
  // model dropdown's own reset listener is added later, so runs after.
  newAgentForm.addEventListener('reset', function () { setTimeout(applyProviderKeys, 0); });

  newAgentBtn.addEventListener('click', function () {
    newAgentResult.style.display = 'none';
    newAgentError.style.display = 'none';
    if (!newAgentDialog.open) newAgentDialog.showModal();
    newAgentForm.querySelector('input[name="name"]').focus();
    // Checks which providers have keys, then loads the chosen provider's
    // models; both when the form opens, not on every visit to this page.
    // Starts on openai / gpt-6-luna (the markup's defaults) when openai
    // has a key.
    leShell.loadProviderKeys().then(function (keys) {
      providerKeys = keys;
      applyProviderKeys();
      if (!providerSelect.disabled) leShell.wireModelPicker(newAgentForm);
    });
  });


  newAgentDialog.addEventListener('click', function (ev) { if (ev.target === newAgentDialog) newAgentDialog.close(); });
  cancelNewAgentBtn.addEventListener('click', function () {
    newAgentDialog.close();
    newAgentError.style.display = 'none';
  });

  newAgentForm.addEventListener('submit', function (ev) {
    ev.preventDefault();
    newAgentError.style.display = 'none';
    var data = new FormData(newAgentForm);
    var submitBtn = newAgentForm.querySelector('button[type="submit"]');
    submitBtn.disabled = true;

    // A blank system prompt or model name is left out of the body — see
    // adapters/http.ts's parseAgentTemplateOptions for the defaults
    // scaffoldAgent falls back to then.
    var body = { name: data.get('name'), space: activeSpace() };
    var systemPrompt = data.get('systemPrompt');
    if (systemPrompt && systemPrompt.trim()) body.systemPrompt = systemPrompt;
    var provider = data.get('provider');
    if (provider) {
      body.model = { provider: provider };
      var modelName = data.get('modelName');
      if (modelName && modelName.trim()) body.model.model = modelName;
    }

    fetch('/agents', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (result) {
        if (!result.ok) throw new Error(result.body.error || 'request failed');
        newAgentDialog.close();
        newAgentForm.reset();
        newAgentResult.style.display = 'block';
        if (result.body.registered) {
          // Straight to the new agent, which also refreshes the sidebar's
          // agent list; or back to planning a workflow that didn't fit the
          // agent it was first planned for, now in this one.
          var workflow = new URLSearchParams(location.search).get('workflow');
          location.href = workflow !== null
            ? '/workflows?new=1&agent=' + encodeURIComponent(body.name) + '&description=' + encodeURIComponent(workflow)
            : '/agents/config?agent=' + encodeURIComponent(body.name);
        } else {
          newAgentResult.textContent =
            'Created ' + result.body.path + ', but it could not be loaded into this running server' +
            (result.body.error ? ' (' + result.body.error + ')' : '') +
            '. Restart the server to pick it up — loopengine dev does this automatically.';
        }
      })
      .catch(function (err) {
        newAgentError.style.display = 'block';
        newAgentError.textContent = err.message;
      })
      .finally(function () {
        submitBtn.disabled = false;
      });
  });

  // ---- Your agents, or Hire an agent (its own item in the menu). ----
  var params = new URLSearchParams(location.search);
  var view = 'yours';
  // The menu marks the view shown: Agents, or Hire an agent.
  function markMenu() {
    var heads = { agents: view === 'yours', hire: view === 'hire' };
    Object.keys(heads).forEach(function (k) {
      var el = document.querySelector('[data-le-section="' + k + '"]');
      if (!el) return;
      el.classList.toggle('is-current', heads[k]);
      if (heads[k]) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
      var row = el.closest('[data-le-row]');
      if (row) row.classList.toggle('is-current', heads[k]);
    });
  }
  var packsLoaded = false;
  function setView(v) {
    view = v === 'hire' ? 'hire' : 'yours';
    document.getElementById('agTitle').textContent = view === 'hire' ? 'Hire an agent' : 'Agents';
    document.title = 'LoopEngine ' + (view === 'hire' ? 'Hire an agent' : 'Agents');
    markMenu();
    document.getElementById('agYours').hidden = view !== 'yours';
    document.getElementById('agHire').hidden = view !== 'hire';
    search.parentNode.style.visibility = view === 'yours' ? '' : 'hidden';
    document.getElementById('hireBtn').style.display = view === 'hire' ? 'none' : '';
    var q = new URLSearchParams(location.search);
    if (view === 'hire') q.set('view', 'hire'); else q.delete('view');
    q.delete('new');
    history.replaceState(null, '', '/agents' + (q.toString() ? '?' + q.toString() : ''));
    if (view === 'hire' && !packsLoaded) {
      packsLoaded = true;
      window.lePackHire.load(document.getElementById('hirePacks'), { launch: params.get('launch') || '' });
    }
    document.querySelector('.le-scroll').scrollTop = 0;
  }
  document.addEventListener('click', function (ev) {
    var to = ev.target.closest && ev.target.closest('[data-to-view]');
    if (to && !ev.metaKey && !ev.ctrlKey) { ev.preventDefault(); setView(to.getAttribute('data-to-view')); }
  });
  // Build an agent, in the menu or via ?build=1: delegate to the unified
  // 3-step Build Agent dialog (window.leBuildAgent) embedded in console-shell.
  function openBuild() {
    if (window.leBuildAgent) { window.leBuildAgent.open(); return; }
    newAgentBtn.click();
  }
  // A hired agent joins Your agents.
  document.addEventListener('le-agent-hired', function () { loadAgents(); });

  if (params.get('view') === 'hire' || params.get('launch')) setView('hire');
  loadAgents();
  // ?new=1 / ?build=1: open the unified Build Agent modal.
  if (params.get('new') || params.get('build')) {
    var bq = new URLSearchParams(location.search);
    bq.delete('build');
    bq.delete('new');
    history.replaceState(null, '', '/agents' + (bq.toString() ? '?' + bq.toString() : ''));
    openBuild();
  }
})();
</script>
</body>
</html>
`
