// A local dev page: a single self-contained HTML page (no build step, no
// framework, no CDN) served by adapters/http.ts at GET /config — the
// account-wide counterpart to web/agents-config-page.ts's per-agent
// Overview/Skills/Tools/ActAuth tabs (served separately at
// /agents/config, deliberately left untouched by this page). A left
// sidebar picks between Models (which providers this deployment can
// call, and which agents use which), Abilities (what each agent has
// installed, and adding more) and Settings — see global-config.ts for
// where most of that data comes from. "Agents" is a plain link out to
// /agents/config, not a third client-rendered section here: that page
// already owns the full per-agent picture, duplicating or embedding it
// would just be two places for the same UI to drift apart.
//
// Embedded as a TS string (not a separate .html file), same reasoning as
// web/playground.ts: tsc's ordinary compile emits it straight into
// dist/adapters/ alongside http.js, no asset-copy step needed. Plain
// string concatenation, not a nested template literal, for the same
// backtick/${}-escaping reason playground.ts's own header comment
// explains — see also the memory note on this file's double-escaping
// hazard (template-literal escapes run twice: once when this constant
// is built, once when a browser parses the served <script> as JS).
import { devUiCss, themeHeadHtml } from './dev-ui-styles.js'
import { consoleShellScript, consoleSidebarHtml } from './console-shell.js'
import { PROVIDER_ICONS } from './provider-icons.js'

export const globalConfigPageHtml: string = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>LoopEngine Settings</title>
${themeHeadHtml}<style>${devUiCss}
  .ability-name { display: grid; gap: 1px; }
  .ability-name .hint { white-space: nowrap; }
  .ability-name .hint code { font-size: 11px; }
  .policy-versions { margin-top: 12px; max-width: 720px; font-size: 13px; }
  .policy-versions summary { cursor: pointer; font-weight: 600; color: var(--accent-ink); }
  .policy-versions ol { list-style: none; margin: 10px 0 0; padding: 0 0 0 12px; border-left: 2px solid var(--line); display: grid; gap: 10px; }
  .policy-versions pre { white-space: pre-wrap; margin: 4px 0 0; }
  .policy-versions .link-btn { background: none; border: 0; padding: 0; height: auto; color: var(--accent-ink); font: inherit; font-weight: 600; cursor: pointer; }
  section { margin-bottom: 28px; }
  .provider-name { display: inline-flex; align-items: center; gap: 8px; white-space: nowrap; }
  .le-provider-icon { width: 18px; height: 18px; flex: none; }
  section h3 { font-size: 15px; font-weight: 600; margin: 0 0 10px; }
  section > table { border: 1px solid var(--line); border-radius: var(--radius); border-collapse: separate; border-spacing: 0; overflow: hidden; }
  section h4 { font-size: 13px; font-weight: 600; margin: 18px 0 8px; }
  section h4 .hint { font-weight: 400; margin-left: 4px; }
  .source {
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 12px 14px;
    margin-bottom: 10px;
  }
  .source.unsupported { opacity: 0.6; }
  /* Settings → Private ability sources: one field per row, label above. */
  .source-form { display: grid; gap: 12px; max-width: 520px; margin-top: 12px; }
  .source-form label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; font-weight: 500; }
  .source-form label .hint { font-weight: 400; }
  .source-form input, .source-form select { width: 100%; box-sizing: border-box; }
  .source-form button[type="submit"] { justify-self: start; }
  .source-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .source-head h4 { margin: 0; font-size: 14px; font-family: ui-monospace, monospace; }
  .hint { font-size: 11px; color: var(--ink-muted); }
  pre {
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: 6px;
    padding: 8px 10px;
    font-size: 12px;
    white-space: pre-wrap;
    word-break: break-word;
    margin: 6px 0;
  }
  /* Same palette as agents-config-page.ts's own .delete-btn — kept in
     sync by hand since each admin page owns its own <style> block (no
     shared component CSS beyond devUiCss's base tokens), not because
     this pink-for-destructive convention is meant to drift between them. */
  .delete-btn {
    font-size: 12px;
    color: var(--bad);
    background: var(--bad-soft);
    border-color: var(--bad);
  }
  .delete-btn:hover { background: var(--bad-soft); }
  form.key-form { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin: 0; }
  form.key-form input[type=password] { width: 240px; max-width: 100%; font-family: ui-monospace, monospace; font-size: 12px; }
  form.key-form button { font-size: 12px; }
  .key-msg { font-size: 11px; margin-top: 4px; }
  .key-msg.bad { color: var(--bad); }
  .app-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 10px; }
  .app-tile { border: 1px solid var(--line); border-radius: var(--radius); padding: 12px; display: grid; gap: 8px; align-content: start; background: var(--bg); }
  .app-head { display: flex; gap: 10px; align-items: center; min-width: 0; }
  .app-head strong { overflow-wrap: anywhere; }
  .app-icon { width: 32px; height: 32px; border-radius: 8px; flex: none; object-fit: contain; background: var(--surface); border: 1px solid var(--line); }
  .app-letter { width: 32px; height: 32px; border-radius: 8px; flex: none; display: grid; place-items: center; font-weight: 700; font-size: 15px; background: var(--accent-soft, var(--surface)); color: var(--accent); border: 1px solid var(--line); }
  .app-desc { font-size: 12.5px; color: var(--ink-muted); margin: 0; }
  .app-foot { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .app-form { display: grid; gap: 6px; }
  /* A quieter second way to connect, under the main one. */
  button.app-link { background: none; border: 0; padding: 2px 0; color: var(--accent-ink); font-weight: 500; text-decoration: underline; text-underline-offset: 2px; }
  button.app-link:hover:not(:disabled) { background: none; }
  .app-how { display: flex; gap: 14px; flex-wrap: wrap; border: 0; margin: 0; padding: 0; }
  .app-how label { display: inline-flex; gap: 6px; align-items: center; font-weight: 500; white-space: nowrap; }
  .app-form .app-how input { width: auto; margin: 0; }
  .app-form input { font: inherit; font-size: 12px; font-family: ui-monospace, monospace; padding: 5px 7px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: var(--ink); width: 100%; box-sizing: border-box; }
  .app-row { display: flex; gap: 12px; align-items: flex-start; flex-wrap: wrap; padding: 10px 12px; border-top: 1px solid var(--line); }
  .app-row:first-child { border-top: 0; }
  .app-row-main { flex: 1; min-width: 200px; display: grid; gap: 3px; }
  .app-list { border: 1px solid var(--line); border-radius: var(--radius); }
  .app-tools { display: grid; gap: 8px; margin-top: 8px; font-size: 12.5px; }
  .app-tools input[type=search] { font: inherit; font-size: 12px; padding: 5px 7px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: var(--ink); max-width: 280px; }
  .app-tool-list { display: grid; gap: 2px; max-height: 360px; overflow: auto; border: 1px solid var(--line); border-radius: var(--radius); padding: 4px; }
  .app-tool { display: flex; gap: 8px; align-items: flex-start; padding: 5px 6px; border-radius: 6px; cursor: pointer; }
  .app-tool:hover { background: var(--surface); }
  .app-tool input { margin-top: 3px; }
  .app-tool code { overflow-wrap: anywhere; }
  .app-tool-desc { display: block; }
  .app-decision { font: inherit; font-size: 11.5px; padding: 1px 4px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: var(--ink); }
  .app-cats { display: flex; gap: 6px; flex-wrap: wrap; margin: 0 0 10px; }
  .app-cats button { font-size: 12px; }
  .app-cats button.active { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
  /* Apps: apps, official and private abilities, as cards in hairline
     grids (the agent Apps tab's look). */
  .cf-views { margin: 0 0 26px; }
  .cf-view[hidden] { display: none; }
  .cf-sec { margin: 0 0 40px; }
  .cf-sec-head { display: grid; gap: 4px; margin: 0 0 14px; }
  .cf-sec-head h3 { margin: 0; font-size: 18px; font-weight: 500; letter-spacing: -0.01em; }
  .cf-sec-head .hint { margin: 0; font-size: 12.5px; }
  .cf-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); grid-auto-flow: dense; max-width: 1100px; }
  .cf-card { display: grid; gap: 10px; align-content: start; padding: 18px 20px; background: var(--bg); min-width: 0; }
  .cf-card:has(.ability-details-row), .cf-card:has(.app-tools), .cf-card:has(.app-form), .cf-card:has(.pack-launch) { grid-column: 1 / -1; }
  .pack-launch { border-top: 1px solid var(--line); padding-top: 14px; margin-top: 4px; display: grid; gap: 12px; font-size: 13px; }
  .pl-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
  .pl-head strong { font-size: 14px; }
  .pl-mode { display: inline-flex; gap: 14px; flex-wrap: wrap; border: 0; margin: 0; padding: 0; }
  .pl-mode label { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 500; cursor: pointer; }
  .pl-mode input { width: auto; margin: 0; }
  .pl-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; max-width: 720px; }
  .pl-field { display: grid; gap: 4px; font-size: 12.5px; }
  .pl-field > span { font-weight: 500; }
  .pl-field input[type=text], .pl-field input[type=number], .pl-field select { width: 100%; box-sizing: border-box; height: 34px; border-radius: 8px; }
  .pl-sec-title { margin: 0 0 6px; font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--ink-muted); }
  .pl-features { display: grid; gap: 6px; max-width: 760px; }
  .pl-feat { display: flex; gap: 8px; align-items: flex-start; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); cursor: pointer; }
  .pl-feat input { width: auto; margin: 3px 0 0; flex: none; }
  .pl-feat-body { display: grid; gap: 2px; min-width: 0; }
  .pl-feat-title { font-weight: 600; font-size: 13px; }
  .pl-config { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; max-width: 760px; }
  .pl-check { display: inline-flex; align-items: center; gap: 8px; font-size: 12.5px; font-weight: 500; padding-top: 6px; cursor: pointer; }
  .pl-check input { width: auto; margin: 0; }
  .pl-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .pl-actions button { height: 34px; padding: 0 14px; border-radius: 8px; font-size: 13px; }
  .pl-result { padding: 10px 12px; border: 1px solid var(--good); border-radius: 8px; background: var(--good-soft); display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; font-size: 13px; }
  .pl-result-links { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
  .cf-card-head { display: flex; gap: 12px; align-items: center; min-width: 0; }
  .cf-ico { width: 34px; height: 34px; flex: none; display: grid; place-items: center; border-radius: 10px; border: 1px solid var(--line); color: var(--ink-muted); box-shadow: 0 1px 2px rgba(0, 0, 0, .05); }
  .cf-ico svg { width: 16px; height: 16px; }
  .cf-card .app-icon, .cf-card .app-letter { width: 34px; height: 34px; border-radius: 10px; }
  .cf-card-text { display: grid; gap: 2px; min-width: 0; }
  .cf-card-text strong { font-size: 14.5px; font-weight: 600; overflow-wrap: anywhere; }
  .cf-sub { font-size: 12px; color: var(--ink-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cf-desc { margin: 0; font-size: 13px; line-height: 1.5; color: var(--ink-muted); overflow: hidden; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
  .cf-problem { margin: 0; font-size: 12.5px; }
  .cf-foot { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: auto; }
  .cf-foot .app-slot { display: flex; gap: 6px; flex-wrap: wrap; flex: 1; min-width: 0; }
  .cf-foot button, .cf-own-form > button { height: 30px; padding: 0 12px; border-radius: 8px; font-size: 12.5px; white-space: nowrap; }
  .cf-foot .delete-btn { background: var(--bg); border-color: var(--line); color: var(--bad); }
  .cf-foot .delete-btn:hover:not(:disabled) { background: var(--bad-soft); border-color: var(--bad-soft); }
  .cf-foot .app-form { flex: 1; max-width: 520px; gap: 8px; }
  .cf-foot .app-form > button { justify-self: start; height: 34px; padding: 0 16px; }
  .cf-foot .app-form > input { max-width: 360px; height: 34px; }
  .cf-foot button.app-link { height: auto; padding: 2px 0; }
  .cf-chip { display: inline-flex; align-items: center; height: 26px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--line); font-size: 12px; color: var(--ink-muted); white-space: nowrap; }
  .cf-chip.strong { background: var(--surface); border-color: transparent; color: var(--ink); font-weight: 500; }
  .cf-chip.good { background: var(--good-soft); border-color: transparent; color: var(--good); }
  .cf-empty { padding: 22px; border: 1px dashed var(--line); font-size: 13px; color: var(--ink-muted); max-width: 1100px; box-sizing: border-box; }
  .cf-cats { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 14px; }
  .cf-cats button { height: 30px; padding: 0 12px; border-radius: 999px; font-size: 12.5px; }
  .cf-cats button[aria-pressed="true"] { background: var(--primary); border-color: var(--primary); color: var(--on-primary); }
  .cf-search { display: flex; gap: 8px; margin: 0 0 14px; max-width: 520px; }
  .cf-search .le-search { flex: 1; }
  .cf-search .le-search input { width: 100%; }
  .cf-search button { height: 36px; border-radius: 9px; }
  .cf-source { margin: 0 0 18px; }
  .cf-source-k { margin: 0 0 8px; font-size: 13px; font-weight: 600; }
  .cf-box { display: grid; gap: 12px; max-width: 620px; padding: 18px 20px; border: 1px solid var(--line); background: var(--surface); }
  .cf-inline { display: flex; gap: 8px; }
  .cf-inline input { flex: 1; min-width: 0; height: 36px; border-radius: 9px; }
  .cf-inline button { height: 36px; border-radius: 9px; }
  .cf-inline-start { flex-wrap: wrap; }
  .cf-or { font-size: 12.5px; color: var(--ink-muted); }
  .cf-own-form { margin-top: 12px; }
  #abilityInstallStatus:empty { display: none; }
  /* General: settings in groups, each a row with its name and what it
     does on the left, and the setting itself on the right. */
  .gn-group { margin: 0 0 36px; max-width: 1000px; }
  .gn-group > h3 { font-size: 18px; font-weight: 500; letter-spacing: -0.01em; margin: 0 0 12px; }
  .gn-card { border: 1px solid var(--line); background: var(--bg); }
  .gn-row { display: grid; grid-template-columns: minmax(0, 300px) minmax(0, 1fr); gap: 28px; padding: 20px 22px; }
  .gn-row + .gn-row { border-top: 1px solid var(--line); }
  .gn-k h4 { margin: 0 0 4px; font-size: 14px; font-weight: 600; }
  .gn-k p { margin: 0; font-size: 12.5px; line-height: 1.5; color: var(--ink-muted); }
  .gn-v { min-width: 0; font-size: 13px; }
  .gn-v p { margin: 0 0 8px; }
  .gn-v > div > :last-child { margin-bottom: 0; }
  .gn-info { display: grid; grid-template-columns: minmax(0, 300px) minmax(0, 1fr); column-gap: 28px; margin: 0; padding: 14px 22px; border-bottom: 1px solid var(--line); }
  .gn-info dt, .gn-info dd { margin: 0; padding: 7px 0; font-size: 13px; }
  .gn-info dt { color: var(--ink-muted); }
  .gn-info dd { min-width: 0; overflow-wrap: anywhere; }
  .gn-info dt + dd { border: 0; }
  .gn-info dt:not(:first-of-type), .gn-info dt:not(:first-of-type) + dd { border-top: 1px solid var(--line); }
  .gn-info + .gn-row { border-top: 0; }
  @media (max-width: 760px) { .gn-info { grid-template-columns: minmax(0, 1fr); } .gn-info dd { padding-top: 0; } .gn-info dt:not(:first-of-type) + dd { border-top: 0; } }
  .gn-v select, .gn-v input[type=text], .gn-v input[type=password], .gn-v textarea { max-width: 460px; }
  .gn-v textarea { width: 100%; min-height: 120px; border-radius: 9px; }
  .gn-v button { height: 32px; border-radius: 8px; padding: 0 14px; }
  .gn-v .source-form { margin-top: 10px; }
  @media (max-width: 760px) { .gn-row { grid-template-columns: minmax(0, 1fr); gap: 10px; } }
  /* Models: provider cards, and each agent's model. */
  .md-card .cf-card-head { align-items: center; }
  .md-card .cf-card-text { flex: 1; }
  .md-card.is-needed { background: var(--bad-soft); }
  .md-ico svg, .md-ico img { width: 18px; height: 18px; }
  .md-ico .le-provider-icon { width: 18px; height: 18px; }
  .md-agent .cf-card-text { flex: 1; }
  .md-agent .cf-sub code { font-size: 11.5px; background: none; padding: 0; }
  .cf-sub code { font-size: 11.5px; }
  .cf-chip.bad { background: var(--bad-soft); border-color: transparent; color: var(--bad); font-weight: 500; }
  .md-card.is-needed .cf-chip.bad { background: var(--bg); }
  .cf-card form.key-form { display: flex; gap: 6px; flex-wrap: nowrap; }
  .cf-card form.key-form input[type=password] { flex: 1; width: auto; min-width: 0; height: 32px; border-radius: 8px; }
  .cf-card form.key-form button { height: 32px; padding: 0 12px; border-radius: 8px; flex: none; }
  .cf-card .key-msg:empty { display: none; }
  .md-note { margin: 0; font-size: 12px; line-height: 1.45; color: var(--ink-faint); }
  .md-card .cf-foot:empty { display: none; }
  .cf-link { font-size: 12.5px; color: var(--accent-ink); font-weight: 500; }
  @media (max-width: 1000px) { .cf-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .cf-filler { display: none; } }
  @media (max-width: 640px) { .cf-grid { grid-template-columns: minmax(0, 1fr); } }
</style>
</head>
<body data-le-page="config">
<div class="le-app">
${consoleSidebarHtml}
<main class="le-main">
  <div class="section-panel" data-section-panel="models" style="display:contents">
    <div class="le-head plain"><div class="le-title"><button type="button" class="le-menu-btn" data-le-menu aria-label="Open navigation">&#9776;</button>
      <div><h1>Models</h1><p>API keys for each model provider, and which agents use each one. A saved key is stored on this server and never shown again.</p></div></div></div>
    <div class="le-scroll"><div class="le-page" style="display:block"><div id="modelsContent"><p class="hint">Loading&hellip;</p></div></div></div>
  </div>
  <div class="section-panel" data-section-panel="apps" style="display:none">
    <div class="le-head plain"><div class="le-title"><button type="button" class="le-menu-btn" data-le-menu aria-label="Open navigation">&#9776;</button>
      <div><h1>Apps &amp; Packs</h1><p>Launch ready-made agents from Packs, connect workspace apps, and manage abilities.</p></div></div></div>
    <div class="le-scroll"><div class="le-page" style="display:block">
      <div class="le-seg cf-views" role="tablist" aria-label="Apps and abilities">
        <button type="button" role="tab" data-cf-view="apps" aria-selected="true">Apps</button>
        <button type="button" role="tab" data-cf-view="packs" aria-selected="false">Packs</button>
        <button type="button" role="tab" data-cf-view="official" aria-selected="false">Official abilities</button>
        <button type="button" role="tab" data-cf-view="private" aria-selected="false">Private abilities</button>
      </div>
      <div class="cf-view" data-view="apps"><div id="appsContent"><p class="hint">Loading&hellip;</p></div></div>
      <div id="abilitiesContent"></div>
    </div></div>
  </div>
  <div class="section-panel" data-section-panel="settings" style="display:none">
    <div class="le-head plain"><div class="le-title"><button type="button" class="le-menu-btn" data-le-menu aria-label="Open navigation">&#9776;</button>
      <div><h1>General</h1><p>How this workspace works, and the server it runs on.</p></div></div></div>
    <div class="le-scroll"><div class="le-page" style="display:block"><div id="settingsContent"><p class="hint">Loading&hellip;</p></div></div></div>
  </div>
</main>
</div>
${consoleShellScript}
<script>
(function () {
  var main = document.querySelector('main');
  var currentSection = 'models';
  var loadedSections = {};

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // ---- Models section ----

  // Each provider's logo (web/provider-icons.ts), shown beside its name.
  var PROVIDER_ICONS = ${JSON.stringify(PROVIDER_ICONS)};
  var PROVIDER_NAMES = { openai: 'OpenAI', anthropic: 'Anthropic', gemini: 'Gemini', meta: 'Meta', xai: 'xAI', deepseek: 'DeepSeek', kimi: 'Kimi', glm: 'GLM' };

  // The Models page: a card per provider (its key, and who uses it), then
  // the model each agent uses. A key form opens inside its card.
  var lastModels = null;
  var openKey = {};
  function renderModels(data) {
    lastModels = data;
    var usedBy = {};
    data.agents.forEach(function (a) { (usedBy[a.provider] = usedBy[a.provider] || []).push(a.agent); });
    // Ones agents need but have no key first, then ones with a key.
    var rank = function (p) { return !p.configured && usedBy[p.provider] ? 0 : p.configured ? 1 : 2; };
    var providers = data.providers.slice().sort(function (a, b) { return rank(a) - rank(b); });
    var cards = providers.map(function (p) {
      var users = usedBy[p.provider] || [];
      var needed = !p.configured && users.length;
      var chip = p.configured ? '<span class="cf-chip good">Key set</span>' : needed ? '<span class="cf-chip bad">Needed</span>' : '<span class="cf-chip">No key</span>';
      var who = users.length
        ? 'Used by ' + users.slice(0, 3).map(escapeHtml).join(', ') + (users.length > 3 ? ' and ' + (users.length - 3) + ' more' : '') + (needed ? ': add its key so they can run.' : '.')
        : p.configured ? 'Ready for any agent to use.' : 'Add a key to use its models.';
      var open = openKey[p.provider];
      // Write-only: the field is always empty; the server never sends a
      // key back, only whether one is set.
      var form = data.canSave && open
        ? '<form class="key-form" data-provider="' + escapeHtml(p.provider) + '">' +
            '<input type="password" name="key" autocomplete="off" spellcheck="false" placeholder="' + (p.configured ? 'Paste a new key to replace it' : 'Paste API key') + '" aria-label="' + escapeHtml(p.provider) + ' API key">' +
            '<button type="submit" class="primary">Save</button><button type="button" data-key-close="' + escapeHtml(p.provider) + '">Cancel</button></form>' +
          '<p class="md-note">Saved on this server as <code>' + escapeHtml(p.envVar) + '</code>, and never shown again.</p>'
        : '';
      var actions = !data.canSave ? '<span class="cf-sub">Set <code>' + escapeHtml(p.envVar) + '</code> in .env</span>'
        : open ? ''
        : '<button type="button" class="' + (needed ? 'primary' : '') + '" data-key-open="' + escapeHtml(p.provider) + '">' + (p.configured ? 'Replace key' : 'Add key') + '</button>' +
          (p.configured ? '<button type="button" class="delete-btn" data-remove-key="' + escapeHtml(p.provider) + '">Remove</button>' : '');
      return '<div class="cf-card md-card' + (needed ? ' is-needed' : '') + '">' +
        '<div class="cf-card-head"><span class="cf-ico md-ico">' + (PROVIDER_ICONS[p.provider] || '') + '</span>' +
          '<div class="cf-card-text"><strong>' + escapeHtml(PROVIDER_NAMES[p.provider] || p.provider) + '</strong></div>' + chip + '</div>' +
        '<p class="cf-desc">' + who + '</p>' + form +
        '<div class="cf-foot">' + actions + '</div>' +
        '<div class="key-msg" data-key-msg="' + escapeHtml(p.provider) + '"></div></div>';
    });
    // Without the admin sign-in, keys can't be saved here: said once.
    var keysNote = data.canSave ? '' : leShell.adminNote('To add keys here, set <code>LOOPENGINE_ADMIN_AUTH</code> first. Or put each key in the project' + String.fromCharCode(8217) + 's <code>.env</code> under the name on its card.');
    var configured = {};
    data.providers.forEach(function (p) { configured[p.provider] = p.configured; });
    var agentCards = data.agents.map(function (a) {
      var missing = configured[a.provider] === false;
      return '<div class="cf-card md-agent">' +
        '<div class="cf-card-head"><span class="cf-ico md-ico">' + (PROVIDER_ICONS[a.provider] || '') + '</span>' +
          '<div class="cf-card-text"><strong>' + escapeHtml(leShell.displayNameOf ? leShell.displayNameOf(a.agent) : a.agent) + '</strong><span class="cf-sub"><code>' + escapeHtml(a.model) + '</code> &middot; ' + escapeHtml(PROVIDER_NAMES[a.provider] || a.provider) + '</span></div>' +
          (missing ? '<span class="cf-chip bad">No key</span>' : '') + '</div>' +
        '<div class="cf-foot"><a class="cf-link" href="/agents/config?agent=' + encodeURIComponent(a.agent) + '">Change model</a></div></div>';
    });
    var cols = function (list, n) {
      var fill = list.length % n ? n - (list.length % n) : 0;
      return list.join('') + new Array(fill + 1).join('<div class="cf-card cf-filler" aria-hidden="true"></div>');
    };
    var keyed = data.providers.filter(function (p) { return p.configured; }).length;
    return keysNote +
      '<section class="cf-sec">' + cfHead('Providers', keyed ? keyed + ' of ' + data.providers.length + ' have a key. Agents can use any provider with one.' : 'Add a key for at least one provider, so your agents can run.') +
        '<div class="le-grid cf-grid">' + cols(cards, 3) + '</div></section>' +
      '<section class="cf-sec">' + cfHead('Which model each agent uses', 'Change it on the agent' + String.fromCharCode(8217) + 's Overview.') +
        (agentCards.length ? '<div class="le-grid cf-grid md-agents">' + cols(agentCards, 3) + '</div>'
          : '<div class="cf-empty">No agents with a model set here (an agent with its own model code has nothing to report).</div>') + '</section>';
  }

  function keyMessage(provider, text, bad) {
    var el = document.querySelector('[data-key-msg="' + provider + '"]');
    if (!el) return;
    el.textContent = text;
    el.className = 'key-msg' + (bad ? ' bad' : '');
  }

  function sendKey(provider, method, body) {
    keyMessage(provider, method === 'PUT' ? 'Saving' + String.fromCharCode(8230) : 'Removing' + String.fromCharCode(8230), false);
    return fetch('/config/models/' + encodeURIComponent(provider) + '/key', {
      method: method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.body.error || 'request failed');
        loadModels();
      })
      .catch(function (err) { keyMessage(provider, err.message, true); });
  }

  document.getElementById('modelsContent').addEventListener('submit', function (ev) {
    var form = ev.target.closest('form.key-form');
    if (!form) return;
    ev.preventDefault();
    var input = form.querySelector('input[name=key]');
    var key = input.value.trim();
    if (!key) { keyMessage(form.getAttribute('data-provider'), 'Paste a key first.', true); return; }
    // Cleared at once, so the key doesn't sit in the page while saving.
    input.value = '';
    delete openKey[form.getAttribute('data-provider')];
    sendKey(form.getAttribute('data-provider'), 'PUT', { key: key });
  });

  document.getElementById('modelsContent').addEventListener('click', function (ev) {
    var opener = ev.target.closest('[data-key-open], [data-key-close]');
    if (opener) {
      var which = opener.getAttribute('data-key-open') || opener.getAttribute('data-key-close');
      if (opener.hasAttribute('data-key-open')) openKey[which] = true; else delete openKey[which];
      document.getElementById('modelsContent').innerHTML = renderModels(lastModels);
      var field = document.querySelector('form.key-form[data-provider="' + which + '"] input');
      if (field) field.focus();
      return;
    }
    var btn = ev.target.closest('[data-remove-key]');
    if (!btn) return;
    var provider = btn.getAttribute('data-remove-key');
    if (btn.getAttribute('data-armed') !== '1') {
      btn.setAttribute('data-armed', '1');
      btn.textContent = 'Click again to remove';
      return;
    }
    sendKey(provider, 'DELETE');
  });

  function loadModels() {
    var content = document.getElementById('modelsContent');
    fetch('/config/models')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        content.innerHTML = renderModels(data);
        loadedSections.models = true;
      })
      .catch(function (err) {
        content.innerHTML = '<p class="error">Could not load models: ' + escapeHtml(err.message) + '</p>';
      });
  }

  // ---- Abilities section ----
  // How agents reach outside apps. Official abilities (npm) are browsed
  // here and installed from an agent's own Apps tab. A private one
  // (from the sources in Settings) is installed here into the workspace
  // (core/workspace-abilities.ts), then added to any agent from its tab.

  // An ability's details (tools with their permissions, skills, settings)
  // come from the console shell, shared with each agent's Apps tab.
  var toggleAbilityDetails = leShell.toggleAbilityDetails;

  function detailsButton(spec) {
    return '<button type="button" class="ability-details-btn" data-spec="' + escapeHtml(spec) + '">Details</button>';
  }

  var lastSearch = { q: null, results: [] };
  var lastPrivate = null;
  var workspaceAbilities = null;

  var AB_ICON = '<span class="cf-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 3 7v10l9 5 9-5V7z"/><path d="m3 7 9 5 9-5"/><path d="M12 12v10"/></svg></span>';

  // A card in the page's grids: icon, name and a line under it, what it
  // does, then its buttons. Details and forms open inside it.
  function cfCard(icon, title, sub, desc, foot, extra) {
    return '<div class="cf-card" data-details-host><div class="cf-card-head">' + icon +
      '<div class="cf-card-text"><strong>' + title + '</strong>' + (sub ? '<span class="cf-sub">' + sub + '</span>' : '') + '</div></div>' +
      (desc ? '<p class="cf-desc">' + desc + '</p>' : '') + (extra || '') +
      '<div class="cf-foot">' + foot + '</div></div>';
  }
  function cfGrid(cards) {
    var n = cards.length % 3 ? 3 - (cards.length % 3) : 0;
    return '<div class="le-grid cf-grid">' + cards.join('') + new Array(n + 1).join('<div class="cf-card cf-filler" aria-hidden="true"></div>') + '</div>';
  }
  function cfHead(title, hint) {
    return '<div class="cf-sec-head"><h3>' + title + '</h3>' + (hint ? '<p class="hint">' + hint + '</p>' : '') + '</div>';
  }

  function renderAbilities() {
    var content = document.getElementById('abilitiesContent');
    content.innerHTML =
      // Packs: turnkey vertical bundles (tools, deterministic guards, policies,
      // skills, and optional defaultAgent) — launch a new agent in one click or
      // attach to an existing agent.
      '<div class="cf-view" data-view="packs"' + (cfView === 'packs' ? '' : ' hidden') + '>' +
        '<section class="cf-sec">' + cfHead('Packs in this workspace', 'Launch a ready-made agent in one click — or attach a pack to an existing agent. Each pack bundles tools, deterministic guards, permission rules, tasks, and skills.') +
          '<div id="workspacePacks"><p class="hint">Loading&hellip;</p></div></section></div>' +
      '<div class="cf-view" data-view="official"' + (cfView === 'official' ? '' : ' hidden') + '>' +
        '<section class="cf-sec">' + cfHead('Official abilities', 'Published by LoopEngine. Add one to an agent from its Apps tab.') +
        '<form id="abilitySearchForm" class="cf-search"><label class="le-search"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>' +
          '<input type="search" name="q" placeholder="Search abilities, e.g. gmail" aria-label="Search official abilities"></label><button type="submit">Search</button></form>' +
        '<div id="abilitySearchResults"><p class="hint">Loading&hellip;</p></div></section></div>' +
      '<div class="cf-view" data-view="private"' + (cfView === 'private' ? '' : ' hidden') + '>' +
        '<p id="abilityInstallStatus" class="hint"></p>' +
        '<section class="cf-sec" id="private-abilities">' + cfHead('In this workspace', 'Your own abilities, ready to add to agents from their Apps tab.') +
          '<div id="workspaceAbilities"></div></section>' +
        '<section class="cf-sec">' + cfHead('From your sources', 'Private GitHub orgs or npm registries, set in <a href="/config?section=settings">Settings → General</a>.') +
          '<div id="privateAbilities"><p class="hint">Loading&hellip;</p></div></section>' +
        '<section class="cf-sec">' + cfHead('Install one yourself', '') +
          '<div class="cf-box">' +
            '<form id="abilitySpecForm" class="cf-inline"><input name="spec" placeholder="By name or spec: @company/lp-x, github:org/repo" aria-label="Ability name or spec"><button type="submit">Install</button></form>' +
            '<div class="cf-or">or upload it from your computer: a .zip or .tgz, or its folder (up to 25 MB)</div>' +
            '<input type="file" id="abilityUploadFile" accept=".zip,.tgz,.gz" hidden>' +
            '<input type="file" id="abilityUploadFolder" webkitdirectory hidden>' +
            '<div class="cf-inline cf-inline-start"><button type="button" id="abilityUploadFileBtn">Choose a file' + String.fromCharCode(8230) + '</button>' +
            '<button type="button" id="abilityUploadFolderBtn">Choose a folder' + String.fromCharCode(8230) + '</button></div>' +
          '</div></section></div>';
    var form = document.getElementById('abilitySearchForm');
    form.addEventListener('submit', function (ev) { ev.preventDefault(); searchAbilities(form.q.value.trim()); });
    var specForm = document.getElementById('abilitySpecForm');
    specForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var spec = specForm.spec.value.trim();
      if (spec) installIntoWorkspace(spec, specForm.querySelector('button'));
    });
    wireAbilityUpload();
    searchAbilities('');
    loadWorkspaceAbilities();
    loadPrivateAbilities();
  }

  // ---- Uploading an ability from your computer ----

  // A file's contents as base64 (the part after a data: URL's comma).
  function readBase64(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result).split(',')[1] || ''); };
      reader.onerror = function () { reject(reader.error || new Error('Could not read ' + file.name)); };
      reader.readAsDataURL(file);
    });
  }

  function uploadAbility(body, label, buttons) {
    var status = document.getElementById('abilityInstallStatus');
    buttons.forEach(function (b) { b.disabled = true; });
    status.className = 'hint';
    status.textContent = 'Uploading ' + label + String.fromCharCode(8230);
    return fetch('/abilities/workspace/upload', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.body.error || 'upload failed');
        status.textContent = 'Uploaded ' + label + ' into the workspace. Add it to an agent from the agent' + String.fromCharCode(8217) + 's Apps tab.';
        workspaceAbilities = r.body.abilities || [];
        renderWorkspaceAbilities();
        renderPrivateAbilities();
      })
      .catch(function (err) {
        status.className = 'error';
        status.textContent = 'Could not upload ' + label + ': ' + err.message;
      })
      .then(function () { buttons.forEach(function (b) { b.disabled = false; }); });
  }

  function wireAbilityUpload() {
    var fileInput = document.getElementById('abilityUploadFile');
    var folderInput = document.getElementById('abilityUploadFolder');
    var fileBtn = document.getElementById('abilityUploadFileBtn');
    var folderBtn = document.getElementById('abilityUploadFolderBtn');
    var buttons = [fileBtn, folderBtn];
    var MAX = 25 * 1024 * 1024;
    fileBtn.addEventListener('click', function () { fileInput.value = ''; fileInput.click(); });
    folderBtn.addEventListener('click', function () { folderInput.value = ''; folderInput.click(); });
    fileInput.addEventListener('change', function () {
      var file = fileInput.files[0];
      if (!file) return;
      if (file.size > MAX) { document.getElementById('abilityInstallStatus').textContent = file.name + ' is larger than 25 MB.'; return; }
      readBase64(file).then(function (data) { return uploadAbility({ kind: 'archive', fileName: file.name, data: data }, file.name, buttons); });
    });
    folderInput.addEventListener('change', function () {
      // Leaves out what an ability never needs: installed packages, git
      // data and hidden files.
      var files = Array.prototype.filter.call(folderInput.files, function (f) {
        return !f.webkitRelativePath.split('/').some(function (part) { return part === 'node_modules' || part.charAt(0) === '.'; });
      });
      if (!files.length) return;
      var folderName = files[0].webkitRelativePath.split('/')[0];
      var total = files.reduce(function (sum, f) { return sum + f.size; }, 0);
      if (total > MAX) { document.getElementById('abilityInstallStatus').textContent = folderName + ' is larger than 25 MB.'; return; }
      Promise.all(files.map(function (f) { return readBase64(f).then(function (data) { return { path: f.webkitRelativePath, data: data }; }); }))
        .then(function (list) { return uploadAbility({ kind: 'files', folderName: folderName, files: list }, folderName, buttons); });
    });
  }

  // Details, Launch, Install and Remove buttons anywhere in the section.
  document.getElementById('abilitiesContent').addEventListener('click', function (ev) {
    var btn = ev.target.closest && ev.target.closest('button');
    if (!btn) return;
    if (btn.classList.contains('ability-details-btn')) toggleAbilityDetails(btn);
    else if (btn.classList.contains('pack-launch-btn')) togglePackLaunch(btn);
    else if (btn.classList.contains('workspace-install-btn')) installIntoWorkspace(btn.dataset.spec, btn);
    else if (btn.classList.contains('workspace-remove-btn')) removeFromWorkspace(btn);
  });

  // An ability as people read it: its name (Gmail, from @loopengine-co/gmail)
  // with its package and version under it.
  function abilityTitle(name) {
    var base = String(name).replace(/^@[^/]+[/]/, '').replace(/^loopengine-ability-/, '');
    return escapeHtml(base.split('-').map(function (w) { return w ? w.charAt(0).toUpperCase() + w.slice(1) : w; }).join(' '));
  }
  // Its description without the "A loopengine ability:" every one begins with.
  function abilityAbout(text) {
    return escapeHtml(String(text || '').replace(/^an? loopengine ability: */i, '').replace(/^./, function (c) { return c.toUpperCase(); }));
  }

  function renderSearchResults() {
    var resultsEl = document.getElementById('abilitySearchResults');
    var results = lastSearch.results;
    resultsEl.innerHTML = results.length
      ? cfGrid(results.map(function (pkg) {
          return cfCard(AB_ICON, abilityTitle(pkg.name), escapeHtml(pkg.name) + (pkg.version ? ' ' + escapeHtml(pkg.version) : ''), abilityAbout(pkg.description), detailsButton(pkg.name + '@' + pkg.version));
        }))
      : '<div class="cf-empty">No published abilities match.</div>';
  }

  function workspaceCopy(name) {
    return (workspaceAbilities || []).filter(function (a) { return a.name === name; })[0];
  }

  // What's already in the workspace, ready to add to agents.
  function renderWorkspaceAbilities() {
    var el = document.getElementById('workspaceAbilities');
    if (!el || !workspaceAbilities) return;
    // Abilities made from a connected app are listed under Apps.
    var fromApps = workspaceAbilities.filter(function (a) { return a.app || a.source.indexOf('mcp:') === 0; }).length;
    var own = workspaceAbilities.filter(function (a) { return !a.app && a.source.indexOf('mcp:') !== 0; });
    el.innerHTML = own.length
      ? cfGrid(own.map(function (a) {
          return cfCard(AB_ICON, abilityTitle(a.name), escapeHtml(a.name) + (a.version ? ' ' + escapeHtml(a.version) : ''),
            escapeHtml(a.source.indexOf('upload:') === 0 ? 'Uploaded ' + a.source.slice(7) : 'From ' + a.source),
            (a.kind === 'pack' ? '<span class="cf-chip strong" title="Features and settings are chosen when it' + String.fromCharCode(8217) + 's added to an agent">Pack</span>' : '') +
            (a.sandbox ? '<span class="cf-chip" title="A practice version: it never moves real money or sends real messages">Sandbox</span>' : '') +
            detailsButton(a.spec) + '<button type="button" class="delete-btn workspace-remove-btn" data-name="' + escapeHtml(a.name) + '">Remove</button>');
        }))
      : '<div class="cf-empty">None yet. Install one from your sources below, by name, or by uploading it.' + (fromApps ? ' (Connected apps are under Apps.)' : '') + '</div>';
    renderWorkspacePacks(own.filter(function (a) { return a.kind === 'pack'; }));
  }

  function slugifyAgentId(raw) {
    var base = String(raw || '').replace(/^@[^/]+[/]/, '').replace(/^(lp|pack)-/, '');
    var slug = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return slug || 'pack-agent';
  }

  function uniqueAgentId(base, existingNames) {
    if (existingNames.indexOf(base) === -1) return base;
    for (var n = 2; n < 100; n++) {
      var candidate = base + '-' + n;
      if (existingNames.indexOf(candidate) === -1) return candidate;
    }
    return base + '-' + Date.now();
  }

  function renderPackLaunchField(f) {
    var req = f.required ? ' *' : '';
    var help = f.description ? '<span class="hint">' + escapeHtml(f.description) + '</span>' : '';
    if (f.type === 'boolean') {
      return '<div class="pl-field" data-pl-field="' + escapeHtml(f.key) + '">' +
        '<label class="pl-check"><input type="checkbox" data-cfg-key="' + escapeHtml(f.key) + '" data-cfg-type="boolean"' + (f.default ? ' checked' : '') + '><span>' + escapeHtml(f.label) + '</span></label>' +
        help + '</div>';
    }
    if (f.type === 'select') {
      var opts = (f.options || []).map(function (o) {
        return '<option value="' + escapeHtml(o) + '"' + (String(f.default || '') === o ? ' selected' : '') + '>' + escapeHtml(o) + '</option>';
      }).join('');
      return '<label class="pl-field" data-pl-field="' + escapeHtml(f.key) + '"><span>' + escapeHtml(f.label) + req + '</span>' +
        '<select data-cfg-key="' + escapeHtml(f.key) + '" data-cfg-type="select">' + opts + '</select>' + help + '</label>';
    }
    if (f.type === 'number') {
      var attrs = '';
      if (typeof f.min === 'number') attrs += ' min="' + f.min + '"';
      if (typeof f.max === 'number') attrs += ' max="' + f.max + '"';
      return '<label class="pl-field" data-pl-field="' + escapeHtml(f.key) + '"><span>' + escapeHtml(f.label) + req + '</span>' +
        '<input type="number" step="any"' + attrs + ' data-cfg-key="' + escapeHtml(f.key) + '" data-cfg-type="number" value="' + escapeHtml(f.default !== undefined ? String(f.default) : '') + '"' + (f.required ? ' required' : '') + '>' +
        help + '</label>';
    }
    return '<label class="pl-field" data-pl-field="' + escapeHtml(f.key) + '"><span>' + escapeHtml(f.label) + req + '</span>' +
      '<input type="text" data-cfg-key="' + escapeHtml(f.key) + '" data-cfg-type="string" value="' + escapeHtml(f.default !== undefined ? String(f.default) : '') + '"' + (f.required ? ' required' : '') + '>' +
      help + '</label>';
  }

  function togglePackLaunch(btn) {
    var host = btn.closest('[data-details-host]');
    if (!host) return;
    var existing = host.querySelector('.pack-launch');
    if (existing) {
      existing.remove();
      btn.textContent = 'Launch agent';
      return;
    }
    // Close any other open launch panels so the grid stays clean.
    var others = document.querySelectorAll('#workspacePacks .pack-launch');
    for (var i = 0; i < others.length; i++) {
      var otherCard = others[i].closest('[data-details-host]');
      others[i].remove();
      var otherBtn = otherCard && otherCard.querySelector('.pack-launch-btn');
      if (otherBtn) otherBtn.textContent = 'Launch agent';
    }
    var spec = btn.dataset.spec;
    var packName = btn.dataset.name || '';
    var panel = document.createElement('div');
    panel.className = 'pack-launch';
    panel.innerHTML = '<p class="hint" style="margin:0">Loading pack configuration' + String.fromCharCode(8230) + '</p>';
    host.appendChild(panel);
    btn.textContent = 'Close';

    Promise.all([
      fetch('/abilities/details?spec=' + encodeURIComponent(spec)).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); }),
      fetch('/agents').then(function (r) { return r.ok ? r.json() : { agents: [] }; }).catch(function () { return { agents: [] }; })
    ]).then(function (pair) {
      var detailRes = pair[0];
      var agentsData = pair[1];
      if (!detailRes.ok || !detailRes.body.pack) {
        panel.innerHTML = '<p class="error" style="margin:0">' + escapeHtml((detailRes.body && detailRes.body.error) || 'Could not load pack details.') + '</p>';
        return;
      }
      var d = detailRes.body;
      var pack = d.pack;
      var da = pack.defaultAgent || {};
      var agents = (agentsData && agentsData.agents) || [];
      var existingNames = agents.map(function (ag) { return ag.name; });
      var suggestedId = uniqueAgentId(da.name || slugifyAgentId(d.name || packName), existingNames);
      var suggestedTitle = da.displayName || abilityTitle(d.name || packName).replace(/&amp;/g, '&').replace(/&#39;/g, "'");
      var modeName = 'plMode_' + Math.random().toString(36).slice(2, 8);

      var agentOptions = agents.map(function (ag) {
        var label = ag.displayName ? ag.displayName + ' (' + ag.name + ')' : ag.name;
        return '<option value="' + escapeHtml(ag.name) + '">' + escapeHtml(label) + '</option>';
      }).join('');

      var featuresHtml = (pack.features || []).map(function (f) {
        var parts = [];
        if (f.tools && f.tools.length) parts.push(f.tools.length + (f.tools.length === 1 ? ' tool' : ' tools'));
        if (f.hooks && f.hooks.length) parts.push(f.hooks.length + (f.hooks.length === 1 ? ' guard' : ' guards'));
        if (f.tasks && f.tasks.length) parts.push(f.tasks.length + (f.tasks.length === 1 ? ' task' : ' tasks'));
        if (f.skills && f.skills.length) parts.push(f.skills.length + (f.skills.length === 1 ? ' skill' : ' skills'));
        return '<label class="pl-feat">' +
          '<input type="checkbox" data-pl-feature="' + escapeHtml(f.id) + '"' + (f.defaultEnabled !== false ? ' checked' : '') + '>' +
          '<span class="pl-feat-body"><span class="pl-feat-title">' + escapeHtml(f.title) + '</span>' +
          (f.description ? '<span class="hint">' + escapeHtml(f.description) + '</span>' : '') +
          (parts.length ? '<span class="hint">' + escapeHtml(parts.join(' ' + String.fromCharCode(183) + ' ')) + '</span>' : '') +
          '</span></label>';
      }).join('');

      // Collect shared + feature-scoped config fields, tagging each with its owning feature (if any).
      var allFields = [];
      (pack.configFields || []).forEach(function (f) { allFields.push({ field: f, featureId: '' }); });
      (pack.features || []).forEach(function (feat) {
        (feat.configFields || []).forEach(function (f) { allFields.push({ field: f, featureId: feat.id }); });
      });

      var configHtml = allFields.map(function (item) {
        return '<div class="pl-cfg-slot" data-pl-owner="' + escapeHtml(item.featureId) + '">' + renderPackLaunchField(item.field) + '</div>';
      }).join('');

      var envHint = (d.settings && d.settings.length)
        ? '<p class="hint" style="margin:0">Secrets needed after launch (' + escapeHtml(d.settings.map(function (s) { return s.name; }).join(', ')) + ') stay in the agent' + String.fromCharCode(8217) + 's Secrets tab, never in pack config.</p>'
        : '';

      panel.innerHTML =
        '<div class="pl-head"><strong>Launch ' + abilityTitle(d.name || packName) + '</strong>' +
          '<fieldset class="pl-mode">' +
            '<label><input type="radio" name="' + modeName + '" value="new" checked> Create new agent</label>' +
            '<label><input type="radio" name="' + modeName + '" value="existing"' + (agents.length ? '' : ' disabled') + '> Add to existing agent' + (agents.length ? '' : ' (none yet)') + '</label>' +
          '</fieldset></div>' +
        '<form class="pl-form">' +
          '<div class="pl-row" data-pl-new>' +
            '<label class="pl-field"><span>Display name</span><input type="text" name="displayName" value="' + escapeHtml(suggestedTitle) + '" placeholder="e.g. E-Commerce Ops"></label>' +
            '<label class="pl-field"><span>Agent ID</span><input type="text" name="agentName" value="' + escapeHtml(suggestedId) + '" pattern="[a-z0-9]+(-[a-z0-9]+)*" required placeholder="e.g. ecommerce-ops"><span class="hint">Lowercase letters, numbers, and hyphens.</span></label>' +
          '</div>' +
          '<div class="pl-row" data-pl-existing hidden>' +
            '<label class="pl-field"><span>Target agent</span><select name="existingAgent">' + agentOptions + '</select></label>' +
          '</div>' +
          '<div><p class="pl-sec-title">Features</p><div class="pl-features">' + featuresHtml + '</div></div>' +
          (allFields.length ? '<div><p class="pl-sec-title">Pack settings</p><div class="pl-config">' + configHtml + '</div></div>' : '') +
          envHint +
          '<div class="pl-actions">' +
            '<button type="submit" class="primary" data-pl-submit>Launch agent</button>' +
            '<button type="button" data-pl-cancel>Cancel</button>' +
            '<span class="hint" data-pl-status></span>' +
          '</div>' +
          '<div data-pl-result></div>' +
        '</form>';

      var form = panel.querySelector('.pl-form');
      var newBox = panel.querySelector('[data-pl-new]');
      var existingBox = panel.querySelector('[data-pl-existing]');
      var submitBtn = panel.querySelector('[data-pl-submit]');
      var statusEl = panel.querySelector('[data-pl-status]');
      var resultEl = panel.querySelector('[data-pl-result]');
      var modeRadios = panel.querySelectorAll('input[name="' + modeName + '"]');

      function currentMode() {
        for (var r = 0; r < modeRadios.length; r++) {
          if (modeRadios[r].checked) return modeRadios[r].value;
        }
        return 'new';
      }

      function syncMode() {
        var isNew = currentMode() === 'new';
        newBox.hidden = !isNew;
        existingBox.hidden = isNew;
        form.agentName.required = isNew;
        submitBtn.textContent = isNew ? 'Launch agent' : 'Add pack to agent';
      }

      function syncFeatureConfig() {
        var enabled = {};
        var boxes = form.querySelectorAll('[data-pl-feature]');
        for (var b = 0; b < boxes.length; b++) {
          if (boxes[b].checked) enabled[boxes[b].getAttribute('data-pl-feature')] = true;
        }
        var slots = form.querySelectorAll('.pl-cfg-slot');
        for (var s = 0; s < slots.length; s++) {
          var owner = slots[s].getAttribute('data-pl-owner');
          var visible = !owner || Boolean(enabled[owner]);
          slots[s].hidden = !visible;
          var inputs = slots[s].querySelectorAll('input, select');
          for (var k = 0; k < inputs.length; k++) inputs[k].disabled = !visible;
        }
      }

      for (var r = 0; r < modeRadios.length; r++) modeRadios[r].addEventListener('change', syncMode);
      form.addEventListener('change', function (ev) {
        if (ev.target && ev.target.hasAttribute('data-pl-feature')) syncFeatureConfig();
      });
      panel.querySelector('[data-pl-cancel]').addEventListener('click', function () {
        panel.remove();
        btn.textContent = 'Launch agent';
      });
      syncMode();
      syncFeatureConfig();

      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var features = [];
        var boxes = form.querySelectorAll('[data-pl-feature]');
        for (var b = 0; b < boxes.length; b++) {
          if (boxes[b].checked) features.push(boxes[b].getAttribute('data-pl-feature'));
        }
        if (!features.length) {
          statusEl.className = 'error';
          statusEl.textContent = 'Select at least one feature.';
          return;
        }
        var config = {};
        var cfgInputs = form.querySelectorAll('[data-cfg-key]');
        for (var c = 0; c < cfgInputs.length; c++) {
          var inp = cfgInputs[c];
          if (inp.disabled) continue;
          var key = inp.getAttribute('data-cfg-key');
          var type = inp.getAttribute('data-cfg-type');
          if (type === 'boolean') {
            config[key] = inp.checked;
          } else if (type === 'number') {
            if (inp.value !== '') config[key] = Number(inp.value);
          } else {
            if (inp.value !== '' || inp.required) config[key] = inp.value;
          }
        }
        submitBtn.disabled = true;
        statusEl.className = 'hint';
        resultEl.innerHTML = '';

        var mode = currentMode();
        if (mode === 'new') {
          var agentName = form.agentName.value.trim();
          var displayName = form.displayName.value.trim();
          statusEl.textContent = 'Launching ' + agentName + String.fromCharCode(8230);
          fetch('/packs/launch', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ spec: spec, agentName: agentName, displayName: displayName || undefined, features: features, config: config })
          })
            .then(function (res) { return res.json().then(function (j) { return { ok: res.ok, body: j }; }); })
            .then(function (res) {
              if (!res.ok) throw new Error(res.body.error || 'Could not launch agent');
              if (window.leShell && window.leShell.reloadAgents) window.leShell.reloadAgents();
              statusEl.textContent = '';
              var target = res.body.agent || agentName;
              resultEl.innerHTML =
                '<div class="pl-result">' +
                  '<span><strong>' + escapeHtml(res.body.displayName || target) + '</strong> (<code>' + escapeHtml(target) + '</code>) is ready with ' + res.body.installed.length + ' installed items.</span>' +
                  '<span class="pl-result-links">' +
                    '<a class="cf-link" href="/agents/config?agent=' + encodeURIComponent(target) + '">Configure agent ' + String.fromCharCode(8594) + '</a>' +
                    '<a class="cf-link" href="/playground?agent=' + encodeURIComponent(target) + '">Try in Playground ' + String.fromCharCode(8594) + '</a>' +
                  '</span>' +
                '</div>';
              submitBtn.disabled = false;
            })
            .catch(function (err) {
              statusEl.className = 'error';
              statusEl.textContent = err.message;
              submitBtn.disabled = false;
            });
        } else {
          var targetAgent = form.existingAgent.value;
          statusEl.textContent = 'Adding pack to ' + targetAgent + String.fromCharCode(8230);
          fetch('/agents/' + encodeURIComponent(targetAgent) + '/abilities', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ spec: spec, features: features, config: config })
          })
            .then(function (res) { return res.json().then(function (j) { return { ok: res.ok, body: j }; }); })
            .then(function (res) {
              if (!res.ok) throw new Error(res.body.error || 'Could not install pack');
              statusEl.textContent = '';
              resultEl.innerHTML =
                '<div class="pl-result">' +
                  '<span>Added to <strong>' + escapeHtml(targetAgent) + '</strong>.</span>' +
                  '<span class="pl-result-links">' +
                    '<a class="cf-link" href="/agents/config?agent=' + encodeURIComponent(targetAgent) + '&tab=apps">Open agent Apps ' + String.fromCharCode(8594) + '</a>' +
                  '</span>' +
                '</div>';
              submitBtn.disabled = false;
            })
            .catch(function (err) {
              statusEl.className = 'error';
              statusEl.textContent = err.message;
              submitBtn.disabled = false;
            });
        }
      });
    }).catch(function (err) {
      panel.innerHTML = '<p class="error" style="margin:0">Could not load pack: ' + escapeHtml(err.message) + '</p>';
    });
  }

  var requestedLaunch = new URLSearchParams(location.search).get('launch') || '';

  // The Packs view: the workspace's packs, each with Launch agent, Details
  // (features, guards, settings), and Remove.
  function renderWorkspacePacks(packs) {
    var el = document.getElementById('workspacePacks');
    if (!el) return;
    el.innerHTML = packs.length
      ? cfGrid(packs.map(function (a) {
          var agentHint = a.defaultAgent && (a.defaultAgent.displayName || a.defaultAgent.name)
            ? '<p class="hint" style="margin:0">Launches <b>' + escapeHtml(a.defaultAgent.displayName || a.defaultAgent.name) + '</b>' + (a.defaultAgent.name ? ' (<code>' + escapeHtml(a.defaultAgent.name) + '</code>)' : '') + '</p>'
            : '';
          return cfCard(AB_ICON, abilityTitle(a.name), escapeHtml(a.name) + (a.version ? ' ' + escapeHtml(a.version) : ''),
            escapeHtml(a.description || ''),
            '<button type="button" class="primary pack-launch-btn" data-spec="' + escapeHtml(a.spec) + '" data-name="' + escapeHtml(a.name) + '">Launch agent</button>' +
            '<span class="cf-chip strong">Pack</span>' +
            (a.sandbox ? '<span class="cf-chip" title="A practice version: it never moves real money or sends real messages">Sandbox</span>' : '<span class="cf-chip">Live</span>') +
            detailsButton(a.spec) + '<button type="button" class="delete-btn workspace-remove-btn" data-name="' + escapeHtml(a.name) + '">Remove</button>',
            agentHint);
        }))
      : '<div class="cf-empty">No packs yet. Install one under <a href="/config?section=abilities#private-abilities">Private abilities</a>: from your sources, by name or path, or by uploading it. Once installed, you can launch a new agent from it in one click.</div>';
    if (requestedLaunch && packs.length) {
      var launchBtns = el.querySelectorAll('.pack-launch-btn');
      var targetBtn = null;
      for (var i = 0; i < launchBtns.length; i++) {
        if (launchBtns[i].dataset.name === requestedLaunch || launchBtns[i].dataset.spec === requestedLaunch) {
          targetBtn = launchBtns[i];
          break;
        }
      }
      if (targetBtn) {
        requestedLaunch = '';
        togglePackLaunch(targetBtn);
      }
    }
  }

  // Each source's abilities: Install puts one into the workspace; one
  // already there shows so, with Update when the source has another version.
  function renderPrivateAbilities() {
    var el = document.getElementById('privateAbilities');
    if (!el || !lastPrivate) return;
    var sources = lastPrivate.sources || [];
    if (lastPrivate.error) { el.innerHTML = '<p class="error">' + escapeHtml(lastPrivate.error) + '</p>'; return; }
    if (!sources.length) {
      el.innerHTML = '<div class="cf-empty">No private sources yet. <a href="/config?section=settings">Add one in Settings → General</a>: a GitHub org or user, or a private npm registry.</div>';
      return;
    }
    el.innerHTML = sources.map(function (s) {
      var body = s.error
        ? '<p class="error" style="margin:0">' + escapeHtml(s.error) + '</p>'
        : s.abilities.length
          ? cfGrid(s.abilities.map(function (a) {
              var copy = workspaceCopy(a.name);
              var action = !copy
                ? '<button type="button" class="primary workspace-install-btn" data-spec="' + escapeHtml(a.spec) + '">Install</button>'
                : copy.version && a.version && copy.version !== a.version
                  ? '<span class="cf-chip">In workspace (' + escapeHtml(copy.version) + ')</span><button type="button" class="workspace-install-btn" data-spec="' + escapeHtml(a.spec) + '">Update to ' + escapeHtml(a.version) + '</button>'
                  : '<span class="cf-chip strong">In workspace</span>';
              return cfCard(AB_ICON, abilityTitle(a.name), escapeHtml(a.name) + (a.version ? ' ' + escapeHtml(a.version) : ''), abilityAbout(a.description), detailsButton(a.spec) + action);
            }))
          : '<div class="cf-empty">No abilities found here.</div>';
      return '<div class="cf-source"><p class="cf-source-k">' + escapeHtml(s.label) + '</p>' + body + '</div>';
    }).join('');
  }

  // Linked from an agent's Apps tab (/config?section=abilities#private-abilities):
  // once every list has loaded, so the official results don't push it down.
  var scrolledToPrivate = false;
  function scrollToPrivateIfLinked() {
    if (scrolledToPrivate || location.hash !== '#private-abilities' || !lastPrivate || !workspaceAbilities || lastSearch.q === null) return;
    var heading = document.getElementById('private-abilities');
    if (!heading) return;
    scrolledToPrivate = true;
    heading.scrollIntoView({ block: 'start' });
  }

  function loadWorkspaceAbilities() {
    return fetch('/abilities/workspace')
      .then(function (r) { return r.json(); })
      .then(function (d) {
        workspaceAbilities = d.abilities || [];
        renderWorkspaceAbilities();
        renderPrivateAbilities();
        scrollToPrivateIfLinked();
      })
      .catch(function (err) {
        var el = document.getElementById('workspaceAbilities');
        if (el) el.innerHTML = '<p class="error">Could not list the workspace' + String.fromCharCode(8217) + 's abilities: ' + escapeHtml(err.message) + '</p>';
      });
  }

  function loadPrivateAbilities() {
    fetch('/abilities/private')
      .then(function (r) { return r.json(); })
      .then(function (d) {
        lastPrivate = d;
        renderPrivateAbilities();
        scrollToPrivateIfLinked();
      })
      .catch(function (err) {
        var el = document.getElementById('privateAbilities');
        if (el) el.innerHTML = '<p class="error">Could not list private abilities: ' + escapeHtml(err.message) + '</p>';
      });
  }

  function searchAbilities(q) {
    var resultsEl = document.getElementById('abilitySearchResults');
    if (lastSearch.q === q) { renderSearchResults(); return; }
    resultsEl.innerHTML = '<p class="hint">Loading&hellip;</p>';
    fetch('/abilities/search' + (q ? '?q=' + encodeURIComponent(q) : ''))
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.body.error || 'search failed');
        lastSearch = { q: q, results: r.body.results || [] };
        renderSearchResults();
        scrollToPrivateIfLinked();
      })
      .catch(function (err) { resultsEl.innerHTML = '<p class="error">Could not search abilities: ' + escapeHtml(err.message) + '</p>'; });
  }

  function installIntoWorkspace(spec, btn) {
    var status = document.getElementById('abilityInstallStatus');
    btn.disabled = true;
    status.className = 'hint';
    status.textContent = 'Installing ' + spec + ' into the workspace' + String.fromCharCode(8230);
    fetch('/abilities/workspace', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ spec: spec }) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.body.error || 'request failed');
        status.textContent = 'Installed ' + spec + ' into the workspace. Add it to an agent from the agent' + String.fromCharCode(8217) + 's Apps tab.';
        workspaceAbilities = r.body.abilities || [];
        renderWorkspaceAbilities();
        renderPrivateAbilities();
        btn.disabled = false;
      })
      .catch(function (err) {
        btn.disabled = false;
        status.className = 'error';
        status.textContent = 'Could not install: ' + err.message;
      });
  }

  // A second click confirms. Agents that added it keep their own copies.
  function removeFromWorkspace(btn) {
    if (btn.dataset.confirming !== '1') { btn.dataset.confirming = '1'; btn.textContent = 'Click again to remove'; return; }
    btn.disabled = true;
    fetch('/abilities/workspace?name=' + encodeURIComponent(btn.dataset.name), { method: 'DELETE' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        workspaceAbilities = d.abilities || [];
        renderWorkspaceAbilities();
        renderPrivateAbilities();
      });
  }

  function loadAbilities() {
    renderAbilities();
    loadedSections.abilities = true;
  }

  // The Apps page's three views: apps, official and private abilities.
  var cfView = 'apps';
  function showCfView(view) {
    cfView = view;
    if (view !== 'apps' && !loadedSections.abilities) loadAbilities();
    document.querySelectorAll('[data-cf-view]').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.cfView === view)); });
    document.querySelectorAll('.cf-view').forEach(function (v) { v.hidden = v.dataset.view !== view; });
  }
  document.querySelectorAll('[data-cf-view]').forEach(function (b) {
    b.addEventListener('click', function () {
      showCfView(b.dataset.cfView);
      var url = new URL(location.href);
      url.searchParams.set('section', b.dataset.cfView === 'apps' ? 'apps' : b.dataset.cfView === 'packs' ? 'packs' : 'abilities');
      if (b.dataset.cfView === 'private') url.hash = 'private-abilities'; else url.hash = '';
      history.replaceState(null, '', url);
    });
  });

  // ---- Apps section ----
  // Popular apps' own MCP servers (core/mcp-apps.ts) and the connected
  // ones. Connecting makes a workspace ability from the server; agents
  // add it from their Apps tab.

  var apps = null;
  // What happened to a sign-in the browser just came back from.
  var signInNote = null;
  var appCategory = 'All';
  // Open tool panels, by ability: { tools, filter, error, busy }.
  var openTools = {};
  var appSearch = { q: '', servers: null, error: '' };
  // The "Add your own server" form: open, and what's typed in it.
  var ownForm = { open: false, method: 'signin' };

  function appLetter(title) {
    return '<span class="app-letter" aria-hidden="true">' + escapeHtml((title || '?').charAt(0).toUpperCase()) + '</span>';
  }
  function safeWebUrl(u) {
    if (!u || typeof u !== 'string') return '';
    var s = u.trim(), lo = s.toLowerCase();
    return (lo.indexOf('https://') === 0 || lo.indexOf('http://') === 0 || (s.charAt(0) === '/' && s.charAt(1) !== '/')) ? s : '';
  }
  function appIcon(app) {
    var iconUrl = safeWebUrl(app.icon);
    return iconUrl
      ? '<img class="app-icon" src="' + escapeHtml(iconUrl) + '" alt="" data-title="' + escapeHtml(app.title || '') + '" loading="lazy" referrerpolicy="no-referrer">'
      : appLetter(app.title);
  }
  // An icon that doesn't load becomes the app's first letter.
  document.getElementById('appsContent').addEventListener('error', function (ev) {
    var img = ev.target;
    if (!img.classList || !img.classList.contains('app-icon')) return;
    var holder = document.createElement('span');
    holder.innerHTML = appLetter(img.dataset.title);
    img.replaceWith(holder.firstChild);
  }, true);

  // How each app connects, once asked (/config/apps/connect-options):
  // { title, signIn, open }. Connect then offers what works: signing in
  // first when the app has a sign-in, else a plain Connect when it needs
  // nothing, else a key; the other ways stay one click away.
  var connectOpts = {};

  function connectPanel(id, mode) {
    var o = connectOpts[id];
    var title = escapeHtml(o.title);
    mode = mode || (o.signIn ? 'signin' : o.open ? 'open' : 'key');
    var others = [];
    if (mode !== 'signin' && o.signIn) others.push('<button type="button" class="app-link app-mode" data-id="' + escapeHtml(id) + '" data-mode="signin">Sign in instead</button>');
    if (mode !== 'key') others.push('<button type="button" class="app-link app-mode" data-id="' + escapeHtml(id) + '" data-mode="key">' + (mode === 'open' ? 'Add an API key' : 'Use an API key instead') + '</button>');
    if (mode !== 'open' && o.open) others.push('<button type="button" class="app-link app-mode" data-id="' + escapeHtml(id) + '" data-mode="open">Connect without a key</button>');
    var main = mode === 'signin'
      ? '<button type="button" class="primary app-signin" data-id="' + escapeHtml(id) + '">Sign in with ' + title + '</button>' +
        '<p class="hint" style="margin:0">You approve LoopEngine on ' + title + String.fromCharCode(8217) + 's site, then come back here.</p>'
      : mode === 'open'
        ? '<button type="button" class="primary app-open" data-id="' + escapeHtml(id) + '">Connect</button>' +
          '<p class="hint" style="margin:0">' + title + ' needs no key or sign-in.</p>'
        : '<input type="password" name="key" autocomplete="off" placeholder="' + title + ' API key" aria-label="' + title + ' API key" required>' +
          '<div class="app-foot"><button type="submit">Connect</button></div>' +
          '<p class="hint" style="margin:0">Saved in this workspace' + String.fromCharCode(8217) + 's settings.</p>';
    return '<form class="app-form" data-connect="' + escapeHtml(id) + '">' + main +
      '<div class="app-foot">' + others.join(' ') + ' <button type="button" class="app-link app-cancel">Cancel</button></div>' +
      '<p class="hint app-msg" style="margin:0"></p></form>';
  }

  // Connects the app one way (method: signin or none); a sign-in goes
  // off to the app's own page and comes back (finishSignIn).
  function connectWith(id, method, el) {
    var form = el.closest('form');
    var msg = form.querySelector('.app-msg');
    form.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
    msg.className = 'hint app-msg';
    msg.textContent = method === 'signin'
      ? 'Taking you to ' + connectOpts[id].title + ' to sign in' + String.fromCharCode(8230)
      : 'Connecting' + String.fromCharCode(8230) + ' it looks at the app' + String.fromCharCode(8217) + 's tools and sets their permissions, which can take a minute.';
    fetch('/config/apps/connect', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: id, method: method }) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.body.error || 'request failed');
        if (r.body.signIn) { location.href = r.body.signIn; return; }
        apps = r.body;
        if (r.body.connectedAbility) loadTools(r.body.connectedAbility, false);
        else renderApps();
      })
      .catch(function (err) {
        form.querySelectorAll('button').forEach(function (b) { b.disabled = false; });
        msg.className = 'error app-msg';
        msg.textContent = err.message;
      });
  }

  // Your company's own servers (mcp-servers.yml): each connects like any
  // app; a saved one not connected can be connected again or removed.
  function renderOwnServers() {
    var saved = apps.saved || [];
    var rows = saved.map(function (s) {
      var connected = apps.connected.some(function (c) { return c.url === s.url; });
      return cfCard(appLetter(s.title), escapeHtml(s.title), escapeHtml(s.url),
        escapeHtml(s.description || '') + (s.header ? (s.description ? ' &middot; ' : '') + 'Key sent in ' + escapeHtml(s.header) : ''),
        '<div class="app-slot">' + (connected
          ? '<span class="cf-chip strong">Connected</span>'
          : '<button type="button" class="app-connect" data-id="' + escapeHtml(s.id) + '"' + (apps.canConnect ? '' : ' disabled') + '>Connect</button><button type="button" class="delete-btn app-forget" data-id="' + escapeHtml(s.id) + '"' + (apps.canConnect ? '' : ' disabled') + '>Remove</button>') + '</div>');
    });
    var form = ownForm.open
      ? '<form id="ownServerForm" class="app-form" style="max-width:560px">' +
          '<label>Name<input name="title" required maxlength="60" placeholder="Acme CRM"></label>' +
          '<label>Address<input name="url" type="url" required placeholder="https://mcp.yourcompany.com/mcp"></label>' +
          '<label>What it does <span class="hint">(optional)</span><input name="description" maxlength="200" placeholder="Our customers, orders and support tickets"></label>' +
          '<fieldset class="app-how"><legend class="hint" style="padding:0 0 4px">How it connects</legend>' +
            [['signin', 'Sign in'], ['key', 'API key'], ['none', 'Nothing needed']].map(function (m) {
              return '<label><input type="radio" name="method" value="' + m[0] + '"' + (ownForm.method === m[0] ? ' checked' : '') + '> ' + m[1] + '</label>';
            }).join('') + '</fieldset>' +
          (ownForm.method === 'key'
            ? '<label>API key <span class="hint">(saved in this workspace' + String.fromCharCode(8217) + 's settings)</span><input name="key" type="password" autocomplete="off" required></label>' +
              '<label>Header for the key <span class="hint">(optional; empty sends it as Authorization: Bearer ' + String.fromCharCode(8230) + ')</span><input name="header" placeholder="X-Api-Key" pattern="[A-Za-z0-9-]+"></label>'
            : ownForm.method === 'signin'
              ? '<p class="hint" style="margin:0">You sign in on the server' + String.fromCharCode(8217) + 's own page (OAuth) and come back here.</p>'
              : '') +
          '<div class="app-foot"><button type="submit">Connect</button><button type="button" class="own-cancel">Cancel</button></div>' +
          '<p class="hint app-msg" style="margin:0"></p></form>'
      : '<button type="button" class="own-add"' + (apps.canConnect ? '' : ' disabled') + '>Add your own server</button>';
    return '<section class="cf-sec" id="own-servers">' + cfHead('Your own servers', 'Your company' + String.fromCharCode(8217) + 's own MCP server, by its address. Only this workspace sees it.') +
      (rows.length ? cfGrid(rows) : '') + '<div class="cf-own-form">' + form + '</div></section>';
  }

  // By name: form.title is the form's own title attribute.
  function ownField(form, name) { return form.querySelector('[name=' + name + ']').value; }

  function renderApps() {
    var el = document.getElementById('appsContent');
    if (!apps) return;
    var categories = ['All'];
    apps.apps.forEach(function (a) { if (categories.indexOf(a.category) === -1) categories.push(a.category); });
    var shown = apps.apps.filter(function (a) { return appCategory === 'All' || a.category === appCategory; });
    el.innerHTML =
      (apps.canConnect ? '' : leShell.adminNote('Connecting an app saves its key on this server, so it needs <code>LOOPENGINE_ADMIN_AUTH</code> set first.')) +
      (signInNote ? '<p class="' + (signInNote.bad ? 'error' : 'hint') + '">' + escapeHtml(signInNote.text) + '</p>' : '') +
      '<section class="cf-sec">' + cfHead('Connected' + (apps.connected.length ? ' (' + apps.connected.length + ')' : ''), apps.connected.length ? 'Each agent picks which of their tools it gets, from its Apps tab.' : '') + (apps.connected.length
        ? cfGrid(apps.connected.map(function (c) {
            var used = c.agents.length ? 'Used by ' + c.agents.map(escapeHtml).join(', ') : 'Not on an agent yet: add it from an agent' + String.fromCharCode(8217) + 's Apps tab.';
            var problem = (c.keyEnv && !c.keySet ? '<p class="error cf-problem">Its key, ' + escapeHtml(c.keyEnv) + ', isn' + String.fromCharCode(8217) + 't set.</p>' : '') +
              (c.oauthEnv && !c.keySet ? '<p class="error cf-problem">Its sign-in is gone. Disconnect it and connect it again to sign in.</p>' : '');
            return cfCard(appIcon(findApp(c) || c), escapeHtml(c.title), c.tools.length + ' tool' + (c.tools.length === 1 ? '' : 's') + (c.oauthEnv ? ' &middot; signed in' : ''), used,
              '<button type="button" class="app-tools-btn" data-ability="' + escapeHtml(c.ability) + '">' + (openTools[c.ability] ? 'Hide tools' : 'Tools') + '</button><button type="button" class="delete-btn app-disconnect" data-ability="' + escapeHtml(c.ability) + '">Disconnect</button>',
              problem + (openTools[c.ability] ? toolsPanel(c.ability) : ''));
          }))
        : '<div class="cf-empty">No apps connected yet. Pick one below: its tools become available to your agents.</div>') + '</section>' +
      '<section class="cf-sec">' + cfHead('Popular apps', 'Each connects through the app' + String.fromCharCode(8217) + 's own MCP server: by signing in, or with an API key.') +
        '<div class="cf-cats">' + categories.map(function (c) { return '<button type="button" aria-pressed="' + (c === appCategory) + '" data-app-cat="' + escapeHtml(c) + '">' + escapeHtml(c) + '</button>'; }).join('') + '</div>' +
        cfGrid(shown.map(function (a) {
          return cfCard(appIcon(a), escapeHtml(a.title), escapeHtml(a.category), escapeHtml(a.description),
            '<div class="app-slot">' + (a.connected ? '<span class="cf-chip strong">Connected</span>' : '<button type="button" class="app-connect" data-id="' + escapeHtml(a.id) + '"' + (apps.canConnect ? '' : ' disabled') + '>Connect</button>') + '</div>');
        })) +
      '</section>' +
      renderOwnServers() +
      '<section class="cf-sec">' + cfHead('More apps', 'Thousands of apps publish an MCP server. Search the MCP Registry.') +
        '<form id="appSearchForm" class="cf-search"><label class="le-search"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input type="search" name="q" placeholder="Search, e.g. calendly" aria-label="Search apps" value="' + escapeHtml(appSearch.q) + '"></label><button type="submit">Search</button></form>' +
        '<div id="appSearchResults">' + renderAppSearch() + '</div>' +
      '</section>';
  }

  var DECISION_LABEL = { allow: 'Allow', ask: 'Ask me', deny: 'Never' };

  function toolsPanel(ability) {
    var panel = openTools[ability];
    if (panel.error) return '<div class="app-tools"><p class="error" style="margin:0">' + escapeHtml(panel.error) + '</p></div>';
    if (!panel.tools) return '<div class="app-tools"><p class="hint" style="margin:0">Asking the app for its tools' + String.fromCharCode(8230) + '</p></div>';
    var used = panel.tools.filter(function (t) { return t.usedBy.length; }).length;
    var f = (panel.filter || '').toLowerCase();
    var shown = panel.tools.filter(function (t) { return !f || (t.remote + ' ' + t.description).toLowerCase().indexOf(f) !== -1; });
    return '<div class="app-tools">' +
      '<p class="hint" style="margin:0">All ' + panel.tools.length + ' tools are available to this workspace; ' + used + ' are used by an agent. Agents choose their own tools and permissions when you add the app to them (their Apps tab). The permission here is the default an agent starts from: Allow runs it, Ask me waits for your OK, Never blocks it.</p>' +
      '<div class="app-foot">' + (panel.tools.length > 12 ? '<input type="search" class="app-tools-filter" data-ability="' + escapeHtml(ability) + '" placeholder="Filter tools" value="' + escapeHtml(panel.filter || '') + '" aria-label="Filter tools">' : '') +
        '<button type="button" class="app-refresh" data-ability="' + escapeHtml(ability) + '"' + (apps.canConnect && !panel.busy ? '' : ' disabled') + '>Check for new tools</button></div>' +
      (panel.message ? '<p class="' + (panel.messageBad ? 'error' : 'hint') + '" style="margin:0">' + escapeHtml(panel.message) + '</p>' : '') +
      '<div class="app-tool-list">' + shown.map(function (t) {
        var who = t.usedBy.length
          ? 'Used by ' + t.usedBy.map(function (u) { return escapeHtml(u.agent) + ' (' + escapeHtml(DECISION_LABEL[u.decision]) + ')'; }).join(', ')
          : 'Not used by an agent';
        return '<div class="app-tool"><span><code>' + escapeHtml(t.name) + '</code> ' +
          '<select class="app-decision" data-tool="' + escapeHtml(t.remote) + '" data-ability="' + escapeHtml(ability) + '" aria-label="Default permission for ' + escapeHtml(t.name) + '"' + (apps.canConnect && !panel.busy ? '' : ' disabled') + '>' +
            ['allow', 'ask', 'deny'].map(function (d) { return '<option value="' + d + '"' + (d === t.decision ? ' selected' : '') + '>' + DECISION_LABEL[d] + '</option>'; }).join('') + '</select>' +
          (t.destructive ? ' <span class="hint">destructive</span>' : t.readOnly ? ' <span class="hint">read-only</span>' : '') +
          (t.description ? '<span class="hint app-tool-desc">' + escapeHtml(t.description) + '</span>' : '') +
          '<span class="hint app-tool-desc">' + who + '</span></span></div>';
      }).join('') + '</div></div>';
  }

  function loadTools(ability, fresh) {
    openTools[ability] = { tools: null, filter: openTools[ability] ? openTools[ability].filter : '' };
    renderApps();
    fetch('/config/apps/tools?ability=' + encodeURIComponent(ability) + (fresh ? '&fresh=1' : ''), { cache: 'no-store' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) {
        if (!openTools[ability]) return;
        if (!r.ok) openTools[ability].error = r.body.error || 'Could not list its tools.';
        else openTools[ability].tools = r.body.tools;
        renderApps();
      })
      .catch(function (err) { if (openTools[ability]) { openTools[ability].error = err.message; renderApps(); } });
  }

  // Sets a tool's default permission, or (tool null) checks the server
  // for tools it added since.
  function setDefault(ability, tool, decision) {
    var panel = openTools[ability];
    panel.busy = true;
    panel.message = (tool ? 'Setting ' + tool + String.fromCharCode(8217) + 's default to ' + DECISION_LABEL[decision] : 'Checking the app for new tools') + String.fromCharCode(8230);
    panel.messageBad = false;
    renderApps();
    var path = tool ? '/config/apps/tools' : '/config/apps/refresh';
    fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ability: ability, tool: tool, decision: decision }) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) {
        panel.busy = false;
        if (!r.ok) { panel.message = r.body.error || 'Could not change it.'; panel.messageBad = true; renderApps(); return; }
        panel.tools = r.body.tools;
        if (r.body.connected) apps = { apps: r.body.apps, connected: r.body.connected, canConnect: r.body.canConnect };
        panel.message = tool
          ? tool + ' now starts at ' + DECISION_LABEL[decision] + ' for agents that add it; agents that have it keep theirs.'
          : (r.body.added.length || r.body.removed.length
            ? (r.body.added.length ? 'New: ' + r.body.added.join(', ') + '. ' : '') + (r.body.removed.length ? 'No longer offered: ' + r.body.removed.join(', ') + '.' : '')
            : 'No new tools.');
        renderApps();
      })
      .catch(function (err) { panel.busy = false; panel.message = err.message; panel.messageBad = true; renderApps(); });
  }

  function findApp(c) {
    for (var i = 0; i < apps.apps.length; i++) if (apps.apps[i].id === c.id || apps.apps[i].url === c.url) return apps.apps[i];
    return null;
  }

  function renderAppSearch() {
    if (appSearch.error) return '<p class="error">' + escapeHtml(appSearch.error) + '</p>';
    if (!appSearch.servers) return '<p class="hint">Verified means it' + String.fromCharCode(8217) + 's on its publisher' + String.fromCharCode(8217) + 's own domain; only add a key to one you trust.</p>';
    if (!appSearch.servers.length) return '<div class="cf-empty">Nothing found for ' + escapeHtml(appSearch.q) + '.</div>';
    return cfGrid(appSearch.servers.map(function (s) {
      var connected = apps.connected.some(function (c) { return c.url === s.url; });
      return cfCard(appIcon(s), escapeHtml(s.title), escapeHtml(s.url), escapeHtml(s.description || ''),
        '<span class="cf-chip' + (s.verified ? ' good' : '') + '">' + (s.verified ? 'Verified' : 'Unverified') + '</span>' +
        '<div class="app-slot">' + (connected ? '<span class="cf-chip strong">Connected</span>' : '<button type="button" class="app-connect" data-id="' + escapeHtml(s.id) + '"' + (apps.canConnect ? '' : ' disabled') + '>Connect</button>') + '</div>');
    }));
  }

  function loadApps() {
    loadedSections.apps = true;
    fetch('/config/apps', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) { apps = d; renderApps(); finishSignIn(); })
      .catch(function (err) { document.getElementById('appsContent').innerHTML = '<p class="error">Could not load apps: ' + escapeHtml(err.message) + '</p>'; });
  }

  // Back from an app's sign-in page (/config/apps/oauth/callback sends
  // the browser here): connect the app with the sign-in just saved.
  function finishSignIn() {
    var params = new URLSearchParams(location.search);
    var id = params.get('signed_in');
    var error = params.get('signin_error');
    if (!id && !error) return;
    params.delete('signed_in');
    params.delete('signin_error');
    history.replaceState(null, '', location.pathname + '?' + params.toString());
    // Opened from New workflow's Connect (a small window): it's told
    // how it went, and this window closes once the app is connected.
    var opener = null;
    try { opener = window.opener && window.opener !== window && window.opener.location.origin === location.origin ? window.opener : null; } catch (e) { opener = null; }
    var tell = function (data) { if (opener) try { opener.postMessage(data, location.origin); } catch (e) {} };
    if (error) { tell({ type: 'le-app-signin-error', id: id, error: error }); signInNote = { text: 'Not connected: ' + error, bad: true }; renderApps(); return; }
    var title = id;
    (apps.apps || []).concat(apps.saved || []).forEach(function (a) { if (a.id === id) title = a.title; });
    signInNote = { text: 'Signed in to ' + title + '. Connecting it' + String.fromCharCode(8230) + ' it looks at the app' + String.fromCharCode(8217) + 's tools and sets their permissions, which can take a minute.' };
    renderApps();
    fetch('/config/apps/connect', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: id, key: '' }) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.body.error || 'request failed');
        if (r.body.signIn) { location.href = r.body.signIn; return; }
        apps = r.body;
        if (opener) {
          tell({ type: 'le-app-connected', id: id });
          signInNote = { text: 'Connected ' + title + '. You can close this window.' };
          renderApps();
          setTimeout(function () { window.close(); }, 800);
          return;
        }
        signInNote = { text: 'Connected ' + title + '. Choose what agents may do with it below, then add it to an agent from its Apps tab.' };
        if (r.body.connectedAbility) loadTools(r.body.connectedAbility, false);
        else renderApps();
      })
      .catch(function (err) { tell({ type: 'le-app-signin-error', id: id, error: err.message }); signInNote = { text: 'Signed in, but ' + title + ' didn' + String.fromCharCode(8217) + 't connect: ' + err.message, bad: true }; renderApps(); });
  }

  document.getElementById('appsContent').addEventListener('click', function (ev) {
    var t = ev.target;
    if (t.dataset && t.dataset.appCat) { appCategory = t.dataset.appCat; renderApps(); return; }
    if (t.classList.contains('app-refresh')) { setDefault(t.dataset.ability, null, null); return; }
    if (t.classList.contains('app-tools-btn')) {
      if (openTools[t.dataset.ability]) { delete openTools[t.dataset.ability]; renderApps(); }
      else loadTools(t.dataset.ability, false);
      return;
    }
    if (t.classList.contains('app-connect')) {
      var slot = t.parentNode;
      var cid = t.dataset.id;
      var show = function (mode) {
        slot.innerHTML = connectPanel(cid, mode);
        var first = slot.querySelector('input, button.primary');
        if (first) first.focus();
      };
      if (connectOpts[cid]) { show(); return; }
      slot.innerHTML = '<p class="hint" style="margin:0">Checking how it connects' + String.fromCharCode(8230) + '</p>';
      fetch('/config/apps/connect-options?id=' + encodeURIComponent(cid), { cache: 'no-store' })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (r) {
          if (!r.ok) throw new Error(r.body.error || 'request failed');
          connectOpts[cid] = r.body;
          show();
        })
        // Unknown: offer a key, with signing in as the other way.
        .catch(function () { connectOpts[cid] = { title: cid, signIn: true, open: false }; show('key'); });
      return;
    }
    if (t.classList.contains('app-mode')) {
      var holder = t.closest('.app-slot');
      holder.innerHTML = connectPanel(t.dataset.id, t.dataset.mode);
      var focus = holder.querySelector('input, button.primary');
      if (focus) focus.focus();
      return;
    }
    if (t.classList.contains('app-signin')) { connectWith(t.dataset.id, 'signin', t); return; }
    if (t.classList.contains('app-open')) { connectWith(t.dataset.id, 'none', t); return; }
    if (t.classList.contains('app-cancel')) { renderApps(); return; }
    if (t.classList.contains('own-add')) {
      ownForm.open = true;
      renderApps();
      document.querySelector('#ownServerForm input[name=title]').focus();
      return;
    }
    if (t.classList.contains('own-cancel')) { ownForm.open = false; renderApps(); return; }
    if (t.classList.contains('app-forget')) {
      if (t.dataset.confirming !== '1') { t.dataset.confirming = '1'; t.textContent = 'Click again to remove'; return; }
      t.disabled = true;
      fetch('/config/apps/servers?id=' + encodeURIComponent(t.dataset.id), { method: 'DELETE' })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (r) {
          if (!r.ok) throw new Error(r.body.error || 'request failed');
          apps = r.body;
          renderApps();
        })
        .catch(function (err) { t.disabled = false; t.textContent = 'Could not remove: ' + err.message; });
      return;
    }
    if (t.classList.contains('app-disconnect')) {
      if (t.dataset.confirming !== '1') { t.dataset.confirming = '1'; t.textContent = 'Click again to disconnect'; return; }
      t.disabled = true;
      fetch('/config/apps/connect?ability=' + encodeURIComponent(t.dataset.ability), { method: 'DELETE' })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (r) {
          if (!r.ok) throw new Error(r.body.error || 'request failed');
          apps = r.body;
          renderApps();
        })
        .catch(function (err) { t.disabled = false; t.textContent = 'Could not disconnect: ' + err.message; });
    }
  });

  document.getElementById('appsContent').addEventListener('change', function (ev) {
    var t = ev.target;
    if (t.name === 'method' && t.closest('#ownServerForm')) {
      // Keep what's typed while the fields for the chosen way appear.
      var f = t.closest('form');
      ownForm.values = { title: ownField(f, 'title'), url: ownField(f, 'url'), description: ownField(f, 'description') };
      ownForm.method = t.value;
      renderApps();
      var again = document.getElementById('ownServerForm');
      ['title', 'url', 'description'].forEach(function (n) { again.querySelector('[name=' + n + ']').value = ownForm.values[n] || ''; });
      var keyInput = again.querySelector('[name=key]');
      if (keyInput) keyInput.focus();
      return;
    }
    if (t.classList.contains('app-decision')) setDefault(t.dataset.ability, t.dataset.tool, t.value);
  });
  document.getElementById('appsContent').addEventListener('input', function (ev) {
    var t = ev.target;
    if (!t.classList.contains('app-tools-filter')) return;
    openTools[t.dataset.ability].filter = t.value;
    renderApps();
    var again = document.querySelector('.app-tools-filter[data-ability="' + t.dataset.ability + '"]');
    if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
  });

  document.getElementById('appsContent').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var form = ev.target;
    if (form.id === 'appSearchForm') {
      var q = form.q.value.trim();
      appSearch = { q: q, servers: null, error: '' };
      document.getElementById('appSearchResults').innerHTML = '<p class="hint">Searching' + String.fromCharCode(8230) + '</p>';
      fetch('/config/apps/search?q=' + encodeURIComponent(q))
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (r) {
          if (!r.ok) throw new Error(r.body.error || 'search failed');
          appSearch.servers = r.body.servers || [];
          document.getElementById('appSearchResults').innerHTML = renderAppSearch();
        })
        .catch(function (err) { appSearch.error = 'Could not search: ' + err.message; document.getElementById('appSearchResults').innerHTML = renderAppSearch(); });
      return;
    }
    if (form.id === 'ownServerForm') {
      var ownBtn = form.querySelector('button[type=submit]');
      var ownMsg = form.querySelector('.app-msg');
      ownBtn.disabled = true;
      ownMsg.className = 'hint app-msg';
      ownMsg.textContent = 'Connecting' + String.fromCharCode(8230) + ' it asks the server for its tools and sets their permissions, which can take a minute.';
      fetch('/config/apps/servers', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: ownField(form, 'title'), url: ownField(form, 'url'), description: ownField(form, 'description'), method: ownForm.method, key: ownForm.method === 'key' ? ownField(form, 'key') : '', header: ownForm.method === 'key' ? ownField(form, 'header') : '' }) })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (r) {
          if (!r.ok) throw new Error(r.body.error || 'request failed');
          if (r.body.signIn) { ownMsg.textContent = 'Taking you to the server' + String.fromCharCode(8217) + 's sign-in' + String.fromCharCode(8230); location.href = r.body.signIn; return; }
          apps = r.body;
          ownForm.open = false;
          if (r.body.connectedAbility) loadTools(r.body.connectedAbility, false);
          else renderApps();
        })
        .catch(function (err) {
          ownBtn.disabled = false;
          ownMsg.className = 'error app-msg';
          ownMsg.textContent = err.message;
        });
      return;
    }
    if (!form.dataset.connect) return;
    var btn = form.querySelector('button[type=submit]');
    var msg = form.querySelector('.app-msg');
    btn.disabled = true;
    msg.className = 'hint app-msg';
    msg.textContent = 'Connecting' + String.fromCharCode(8230) + ' it looks at the app' + String.fromCharCode(8217) + 's tools and sets their permissions, which can take a minute.';
    if (!form.key) return;
    fetch('/config/apps/connect', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: form.dataset.connect, key: form.key.value }) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.body.error || 'request failed');
        // No key and the app offers a sign-in: off to it; it comes back
        // here to finish (finishSignIn).
        if (r.body.signIn) { msg.textContent = 'Taking you to the app to sign in' + String.fromCharCode(8230); location.href = r.body.signIn; return; }
        apps = r.body;
        // Straight to its tools, to choose what agents may use.
        if (r.body.connectedAbility) loadTools(r.body.connectedAbility, false);
        else renderApps();
      })
      .catch(function (err) {
        btn.disabled = false;
        msg.className = 'error app-msg';
        msg.textContent = err.message;
      });
  });

  // ---- Settings section ----

  // Appearance: System, Light or Dark (leShell keeps it), in step with
  // the rail's theme button.
  function wireThemeSeg() {
    var seg = document.getElementById('themeSeg');
    if (!seg) return;
    var draw = function () { seg.querySelectorAll('[data-theme-pick]').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.themePick === leShell.getTheme())); }); };
    seg.addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-theme-pick]');
      if (b) leShell.setTheme(b.dataset.themePick);
    });
    document.addEventListener('le-theme', draw);
  }

  function renderSettings(d) {
    var si = d.signIn || {};
    var dashUrl = safeWebUrl(si.dashboardUrl);
    var signIn = si.mode === 'hosted'
      ? 'Managed by your LoopEngine Cloud account' + (si.email ? ' (' + escapeHtml(si.email) + ')' : '') +
        (dashUrl ? ' &middot; <a href="' + escapeHtml(dashUrl) + '">Dashboard</a>' : '')
      : si.mode === 'basic'
        ? 'Basic Auth (<code>LOOPENGINE_ADMIN_AUTH</code>)'
        : '<span class="error">None: anyone who can reach this workspace can use it.</span><span class="hint"> Set <code>LOOPENGINE_ADMIN_AUTH</code>.</span>';
    var rows = [
      ['Admin sign-in', signIn],
      ['LoopEngine version', '<code>' + escapeHtml(d.version) + '</code>'],
      ['Environment name', '<code>' + escapeHtml(d.environment) + '</code> <span class="hint">(LOOPENGINE_ENV)</span>', true],
      ['Public address', d.publicUrl ? '<code>' + escapeHtml(d.publicUrl) + '</code>' : '<span class="hint">Not set (LOOPENGINE_PUBLIC_URL); links in notifications use the address saved with each notifier</span>', true],
      ['Scheduled tasks', d.scheduler === 'off' ? 'Off on this server (LOOPENGINE_SCHEDULER=off)' : 'Run by this server', true],
      // With a time zone to choose, it has its own section below.
      d.timeZone ? null : ['Time zone', '<span class="hint">The server' + String.fromCharCode(8217) + 's own. Update the template below to choose one here.</span>'],
    ];
    var row = function (title, about, body) {
      return '<div class="gn-row"><div class="gn-k"><h4>' + title + '</h4>' + (about ? '<p>' + about + '</p>' : '') + '</div><div class="gn-v">' + body + '</div></div>';
    };
    var group = function (title, rows) { return '<section class="gn-group"><h3>' + title + '</h3><div class="gn-card">' + rows + '</div></section>'; };
    var loading = '<p class="hint">Loading' + String.fromCharCode(8230) + '</p>';
    return group('Workspace',
        row('Appearance', 'System follows your computer. Kept in this browser; the theme button in the left rail changes it too.',
          '<div class="le-seg" role="radiogroup" aria-label="Theme" id="themeSeg">' +
            ['system', 'light', 'dark'].map(function (t) { return '<button type="button" role="radio" data-theme-pick="' + t + '" aria-checked="' + (leShell.getTheme() === t) + '">' + { system: 'System', light: 'Light', dark: 'Dark' }[t] + '</button>'; }).join('') + '</div>') +
        (d.timeZone ? row('Time zone', 'For times of day in schedules and templates: &ldquo;daily at 09:00&rdquo; runs at 9:00 here, through clock changes.', '<div id="timeZoneBox">' + loading + '</div>') : '') +
        row('Publishing', 'A change to what a task does (its prompt, inputs, model or result) becomes a new version when published. Schedules, webhooks and messaging change at once, and show in Audit.', '<div id="publishingBox"></div>')) +
      group('Every task',
        row('Shared policies', 'Rules every task follows, written once: your refund window, delivery promises, tone, who signs messages. A task' + String.fromCharCode(8217) + 's own instructions win where they say more.', '<div id="policiesBox">' + loading + '</div>')) +
      group('Your own abilities',
        row('Private ability sources', 'Where your own abilities come from: a GitHub org or user, or a private npm registry. They' + String.fromCharCode(8217) + 're listed under <a href="/config?section=abilities#private-abilities">Apps &rarr; Private abilities</a>.', '<div id="abilitySourcesBox">' + loading + '</div>')) +
      group('This server',
        '<dl class="gn-info">' + rows.filter(Boolean).map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>'; }).join('') + '</dl>' +
        row('Updates', 'Newer versions of LoopEngine and this project' + String.fromCharCode(8217) + 's template.', '<div id="upgradeBox"><p class="hint">Checking for a newer LoopEngine' + String.fromCharCode(8230) + '</p></div>'));
  }

  // ---- Private ability sources (Settings) ----
  // Where this project's own abilities come from, next to the official ones
  // on npm: a GitHub org or user, or a private npm registry
  // (core/ability-sources.ts). There's no folder kind here: this server
  // may run in the cloud, so local files are uploaded on the Abilities
  // page instead. A token is write-only, like a model key.

  var SOURCE_TYPES = [
    ['github', 'GitHub org or user', 'Each ability is a repo with loopengine.ability.json at its root.'],
    ['npm', 'Private npm registry', 'Packages in one scope, tagged loopengine-ability.']
  ];

  function renderAbilitySources(d) {
    var box = document.getElementById('abilitySourcesBox');
    if (!box) return;
    var rows = (d.sources || []).map(function (s) {
      var token = s.tokenVar
        ? (s.tokenSet ? '<span class="le-pill good">Token saved</span>' : '<span class="le-pill warn">No token</span>') + ' <span class="hint">' + escapeHtml(s.tokenVar) + '</span>'
        : '<span class="hint">No token needed</span>';
      return '<tr><td>' + escapeHtml(s.label) + '</td><td>' + token + '</td>' +
        '<td><button type="button" class="delete-btn source-remove" data-id="' + escapeHtml(s.source.id) + '"' + (d.canSave ? '' : ' disabled') + '>Remove</button></td></tr>';
    }).join('');
    box.innerHTML =
      (d.error ? '<p class="error">' + escapeHtml(d.error) + '</p>' : '') +
      (rows
        ? '<table><thead><tr><th>Source</th><th>Token</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>'
        : '<p class="hint" style="margin-top:0">No private sources yet. Abilities from npm are always listed; add a source to also list your own.</p>') +
      (d.canSave
        ? '<form id="sourceForm" class="source-form">' +
            '<label>Kind<select name="type" id="sourceType">' + SOURCE_TYPES.map(function (t) { return '<option value="' + t[0] + '">' + t[1] + '</option>'; }).join('') + '</select></label>' +
            '<p class="hint" id="sourceTypeHint" style="margin:0"></p>' +
            '<label data-source-field="github">Org or user<input name="owner" placeholder="loopengine-co"></label>' +
            '<label data-source-field="npm">Registry URL<input name="registry" placeholder="https://npm.pkg.github.com"></label>' +
            '<label data-source-field="npm">Scope<input name="scope" placeholder="@your-company"></label>' +
            '<label data-source-field="github npm">Token <span class="hint" id="sourceTokenHint"></span><input type="password" name="token" autocomplete="off" spellcheck="false"></label>' +
            '<button type="submit">Add source</button>' +
            '<div class="error" id="sourceError"></div>' +
          '</form>'
        : leShell.adminNote('Adding a source needs <code>LOOPENGINE_ADMIN_AUTH</code> set, because it stores a token. Or edit <code>ability-sources.yml</code> and <code>.env</code>.'));
    var form = document.getElementById('sourceForm');
    if (!form) return;
    var TOKEN_HINTS = {
      github: '(needed for private repos: a token that can read their contents)',
      npm: '(the registry' + String.fromCharCode(8217) + 's auth token, if it needs one)'
    };
    function showFields() {
      var type = form.type.value;
      var fields = form.querySelectorAll('[data-source-field]');
      for (var i = 0; i < fields.length; i++) fields[i].style.display = fields[i].dataset.sourceField.split(' ').indexOf(type) !== -1 ? '' : 'none';
      SOURCE_TYPES.forEach(function (t) { if (t[0] === type) document.getElementById('sourceTypeHint').textContent = t[2]; });
      document.getElementById('sourceTokenHint').textContent = TOKEN_HINTS[type] || '';
    }
    form.type.addEventListener('change', showFields);
    showFields();
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var type = form.type.value;
      var body = { type: type };
      if (type === 'github') body.owner = form.owner.value;
      if (type === 'npm') { body.registry = form.registry.value; body.scope = form.scope.value; }
      if (form.token.value) body.token = form.token.value;
      sendAbilitySources('PUT', '/config/ability-sources', body, document.getElementById('sourceError'));
    });
  }

  function sendAbilitySources(method, url, body, errorEl) {
    if (errorEl) errorEl.textContent = '';
    return fetch(url, { method: method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.body.error || 'request failed');
        renderAbilitySources(r.body);
        // The Abilities page lists what the sources offer; reload it next time.
        loadedSections.abilities = false;
      })
      .catch(function (err) { if (errorEl) errorEl.textContent = err.message; });
  }

  function loadAbilitySources() {
    fetch('/config/ability-sources')
      .then(function (r) { return r.json(); })
      .then(renderAbilitySources)
      .catch(function (err) {
        var box = document.getElementById('abilitySourcesBox');
        if (box) box.innerHTML = '<p class="error">Could not load the sources: ' + escapeHtml(err.message) + '</p>';
      });
  }

  // Remove a source: a second click confirms. Installed abilities stay.
  document.getElementById('settingsContent').addEventListener('click', function (ev) {
    var btn = ev.target.closest && ev.target.closest('.source-remove');
    if (!btn) return;
    if (btn.dataset.confirming !== '1') { btn.dataset.confirming = '1'; btn.textContent = 'Click again to remove'; return; }
    btn.disabled = true;
    sendAbilitySources('DELETE', '/config/ability-sources/' + encodeURIComponent(btn.dataset.id), null, null);
  });

  // ---- Time zone ----

  function renderTimeZone(t) {
    var box = document.getElementById('timeZoneBox');
    if (!box) return;
    var intro = t.chosen ? '' : '<p class="hint" style="margin:0 0 8px">Not chosen yet, so it' + String.fromCharCode(8217) + 's the server' + String.fromCharCode(8217) + 's (<code>' + escapeHtml(t.server) + '</code>).</p>';
    if (!t.canSave) {
      box.innerHTML = intro + '<p>In use: <code>' + escapeHtml(t.timeZone) + '</code></p>' + leShell.adminNote('Set <code>LOOPENGINE_ADMIN_AUTH</code> to change it here, or put <code>LOOPENGINE_TIME_ZONE</code> in .env.');
      return;
    }
    var browserZone = '';
    try { browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    var options = t.zones.map(function (z) {
      return '<option value="' + escapeHtml(z) + '"' + (z === t.timeZone ? ' selected' : '') + '>' + escapeHtml(z.replace(/_/g, ' ')) + '</option>';
    }).join('');
    box.innerHTML = intro +
      '<form id="timeZoneForm" style="display:flex;flex-direction:column;gap:10px;max-width:480px">' +
        '<label for="timeZoneSelect">Time zone</label>' +
        '<select id="timeZoneSelect" name="timeZone">' + options + '</select>' +
        (browserZone && browserZone !== t.timeZone && t.zones.indexOf(browserZone) >= 0
          ? '<p class="hint" style="margin:0"><a href="#" id="timeZoneUseBrowser">Use this browser' + String.fromCharCode(8217) + 's, ' + escapeHtml(browserZone) + '</a></p>' : '') +
        '<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="moveSchedules" checked> Move existing daily and weekly schedules too, keeping their time of day</label>' +
        '<div><button type="submit" class="primary">Save</button></div>' +
        '<div id="timeZoneMsg" class="hint"></div>' +
      '</form>';
    var form = document.getElementById('timeZoneForm');
    var useBrowser = document.getElementById('timeZoneUseBrowser');
    if (useBrowser) useBrowser.addEventListener('click', function (ev) { ev.preventDefault(); form.timeZone.value = browserZone; });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var msg = document.getElementById('timeZoneMsg');
      var btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      msg.textContent = 'Saving' + String.fromCharCode(8230);
      fetch('/config/time-zone', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ timeZone: form.timeZone.value, moveSchedules: form.moveSchedules.checked }),
      })
        .then(function (r) { return r.json().then(function (b) { return { ok: r.ok, body: b }; }); })
        .then(function (r) {
          btn.disabled = false;
          if (!r.ok) { msg.innerHTML = '<span class="error">' + escapeHtml(r.body.error || 'Could not save') + '</span>'; return; }
          msg.textContent = 'Saved: ' + r.body.timeZone.replace(/_/g, ' ') + '.' +
            (r.body.moved ? ' Moved ' + r.body.moved + ' schedule' + (r.body.moved === 1 ? '' : 's') + '.' : '');
        })
        .catch(function (err) { btn.disabled = false; msg.innerHTML = '<span class="error">' + escapeHtml(err.message) + '</span>'; });
    });
  }

  // ---- Publishing: whether a change to what a workflow's runs do (its
  // prompt, inputs, model, result format) can be
  // published in one click from the editor, or must be saved as a draft
  // and published after its review. Schedules, webhooks and where messages
  // go change straight away either way. ----
  function renderPublishing(d) {
    var box = document.getElementById('publishingBox');
    if (!box) return;
    var on = d.requireReview === true;
    var intro = '';
    if (!d.canChangeSettings) {
      box.innerHTML = intro + '<p>' + (on ? 'Review is required before publishing.' : 'Changes can be saved and published in one step.') + '</p>' +
        leShell.adminNote('Set <code>LOOPENGINE_ADMIN_AUTH</code> to change it here, or put <code>LOOPENGINE_REQUIRE_REVIEW=1</code> in .env.');
      return;
    }
    box.innerHTML = intro +
      '<label style="display:flex;gap:8px;align-items:flex-start;max-width:560px"><input type="checkbox" id="requireReview"' + (on ? ' checked' : '') + ' style="margin-top:3px">' +
        '<span><strong>Require review before publishing</strong><br><span class="hint">Every change is saved as a draft first, then published from Review and publish. Off, the editor also offers Save and publish.</span></span></label>' +
      '<div id="publishingMsg" class="hint" style="margin-top:8px"></div>';
    var box2 = document.getElementById('requireReview');
    box2.addEventListener('change', function () {
      var msg = document.getElementById('publishingMsg');
      box2.disabled = true;
      msg.textContent = 'Saving' + String.fromCharCode(8230);
      fetch('/config/publishing', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ requireReview: box2.checked }),
      })
        .then(function (r) { return r.json().then(function (b) { return { ok: r.ok, body: b }; }); })
        .then(function (r) {
          box2.disabled = false;
          if (!r.ok) { box2.checked = !box2.checked; msg.innerHTML = '<span class="error">' + escapeHtml(r.body.error || 'Could not save') + '</span>'; return; }
          box2.checked = r.body.requireReview === true;
          msg.textContent = r.body.requireReview ? 'Saved: changes now wait for review.' : 'Saved: changes can be published in one step.';
        })
        .catch(function (err) { box2.disabled = false; box2.checked = !box2.checked; msg.innerHTML = '<span class="error">' + escapeHtml(err.message) + '</span>'; });
    });
  }

  // ---- Shared policies: the business's rules every workflow run reads,
  // above its own instructions (policies.md in the project). ----
  function renderPolicies(p) {
    var box = document.getElementById('policiesBox');
    if (!box) return;
    var intro = '';
    if (!p.canSave) {
      box.innerHTML = intro + (p.policies ? '<pre class="hint" style="white-space:pre-wrap;margin:0">' + escapeHtml(p.policies) + '</pre>' : '<p class="hint">None yet.</p>') + leShell.adminNote('Set <code>LOOPENGINE_ADMIN_AUTH</code> to change them here, or edit <code>policies.md</code> in the project.');
      return;
    }
    box.innerHTML = intro +
      '<form id="policiesForm" style="display:flex;flex-direction:column;gap:10px;max-width:720px">' +
        '<label for="policiesText" class="hint">One rule per line, with its real numbers</label>' +
        '<textarea id="policiesText" rows="8" placeholder="- Refunds within 30 days of purchase.&#10;- Never share customer details with other customers.&#10;- Reply in the language the customer wrote in.&#10;- Sign emails: The Support Team">' + escapeHtml(p.policies || '') + '</textarea>' +
        '<div><button type="submit" class="primary">Save</button></div>' +
        '<div id="policiesMsg" class="hint"></div>' +
      '</form>' +
      '<div id="policiesVersions" class="policy-versions"></div>';
    loadPolicyVersions();
    var form = document.getElementById('policiesForm');
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var msg = document.getElementById('policiesMsg');
      var btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      msg.textContent = 'Saving' + String.fromCharCode(8230);
      fetch('/config/policies', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ policies: document.getElementById('policiesText').value }) })
        .then(function (r) { return r.json().then(function (b) { return { ok: r.ok, body: b }; }); })
        .then(function (r) {
          btn.disabled = false;
          msg.innerHTML = r.ok ? 'Saved. Every task' + String.fromCharCode(8217) + 's next run reads them.' : '<span class="error">' + escapeHtml(r.body.error || 'Could not save') + '</span>';
          if (r.ok) loadPolicyVersions();
        })
        .catch(function (err) { btn.disabled = false; msg.innerHTML = '<span class="error">' + escapeHtml(err.message) + '</span>'; });
    });
  }

  // Every saved version of the policies: who saved it, when and why; any
  // earlier one can be read or restored (saved as a new version).
  function loadPolicyVersions() {
    var box = document.getElementById('policiesVersions');
    if (!box) return;
    fetch('/config/policies/versions', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        var versions = (data && data.versions) || [];
        if (versions.length < 2) { box.innerHTML = ''; return; }
        var when = function (v) { return new Date(v.at).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
        box.innerHTML = '<details><summary>History (' + versions.length + ' versions)</summary><ol>' + versions.map(function (v) {
          var current = v.number === data.current;
          return '<li data-version="' + v.number + '"><div><strong>v' + v.number + '</strong> <span class="hint">' + [v.by ? 'by ' + escapeHtml(v.by) : '', escapeHtml(when(v)), v.reason ? escapeHtml(v.reason) : ''].filter(Boolean).join(' ' + String.fromCharCode(183) + ' ') + '</span>' +
            (current ? ' <span class="le-pill good">In use</span>' : ' <button type="button" class="link-btn" data-restore>Restore</button>') + '</div>' +
            '<pre class="hint">' + escapeHtml(v.content || '(empty)') + '</pre></li>';
        }).join('') + '</ol></details>';
        box.querySelectorAll('[data-restore]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            if (btn.getAttribute('data-confirming') !== '1') { btn.setAttribute('data-confirming', '1'); btn.textContent = 'Click again to restore'; return; }
            btn.disabled = true;
            var n = btn.closest('li').getAttribute('data-version');
            fetch('/config/policies/versions/' + n + '/restore', { method: 'POST' })
              .then(function (r) { return r.json().then(function (b) { if (!r.ok) throw new Error(b.error || 'Could not restore'); }); })
              .then(loadPolicies)
              .catch(function (err) { btn.disabled = false; btn.textContent = err.message; });
          });
        });
      })
      .catch(function () {});
  }

  function loadPolicies() {
    if (!document.getElementById('policiesBox')) return;
    fetch('/config/policies', { cache: 'no-store' })
      .then(function (r) {
        if (r.status === 404) throw new Error('this server' + String.fromCharCode(8217) + 's template is older; update it (Updates, below) to set shared policies here');
        return r.json();
      })
      .then(renderPolicies)
      .catch(function (err) {
        var box = document.getElementById('policiesBox');
        if (box) box.innerHTML = '<p class="hint">Shared policies aren' + String.fromCharCode(8217) + 't available: ' + escapeHtml(err.message) + '.</p>';
      });
  }

  function loadTimeZone() {
    if (!document.getElementById('timeZoneBox')) return;
    fetch('/config/time-zone', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(renderTimeZone)
      .catch(function (err) {
        var box = document.getElementById('timeZoneBox');
        if (box) box.innerHTML = '<p class="error">Could not load the time zone: ' + escapeHtml(err.message) + '</p>';
      });
  }

  // ---- Upgrade ----

  var UPGRADE_NOTE = 'Updates this server' + String.fromCharCode(8217) + 's LoopEngine code and restarts it, which takes a minute or two. ' +
    'Your agents, abilities, conversations, approvals, schedules and settings are kept. ' +
    'A template file you edited (such as adapters/http.ts) is left exactly as it is.';

  function upgradeBox() { return document.getElementById('upgradeBox'); }

  // When npm was last asked, and a link to ask again now.
  function upgradeCheckedLine(u) {
    var when = u.checkedAt ? 'Checked at ' + escapeHtml(new Date(u.checkedAt).toLocaleTimeString()) + '. ' : '';
    return '<p class="hint" style="margin:6px 0 0">' + when + '<a href="#" id="upgradeRecheck">Check again</a></p>';
  }

  function renderUpgrade(u) {
    var box = upgradeBox();
    if (!box) return;
    if (u.unavailableReason && !u.updateAvailable) {
      box.innerHTML = '<p class="hint">' + escapeHtml(u.unavailableReason) + '</p>' + (u.templateVersion ? upgradeCheckedLine(u) : '');
    } else if (!u.updateAvailable) {
      box.innerHTML = '<p>You' + String.fromCharCode(8217) + 're on the latest version, <code>' + escapeHtml(u.current) + '</code>.</p>' + upgradeCheckedLine(u);
    } else {
      // Only the template behind (a fix in adapters/http.ts and the like,
      // with loopengine already current) is offered too.
      var headline = u.templateUpdateAvailable
        ? '<p>A template update is available: <code>' + escapeHtml(u.latestTemplate) + '</code> (this project' + String.fromCharCode(8217) + 's template is <code>' + escapeHtml(u.templateVersion) + '</code>). LoopEngine stays at <code>' + escapeHtml(u.current) + '</code>.</p>'
        : '<p>LoopEngine <code>' + escapeHtml(u.latest) + '</code> is available (this server runs <code>' + escapeHtml(u.current) + '</code>).</p>';
      var label = u.templateUpdateAvailable ? 'Update the template to ' + escapeHtml(u.latestTemplate) : 'Upgrade to ' + escapeHtml(u.latest);
      if (u.unavailableReason) {
        box.innerHTML = headline + '<p class="hint">' + escapeHtml(u.unavailableReason) + '</p>';
      } else if (!u.canUpgrade) {
        box.innerHTML = headline + leShell.adminNote('Set <code>LOOPENGINE_ADMIN_AUTH</code> to upgrade from here, or run <code>npx create-loopengine@latest upgrade</code>.');
      } else {
        box.innerHTML = headline +
          '<p class="hint">' + UPGRADE_NOTE + (u.restartsItself ? '' : ' This server has nothing to restart it, so restart it yourself afterwards.') + '</p>' +
          '<p><button type="button" class="primary" id="upgradeBtn">' + label + '</button></p>' +
          '<div id="upgradeMsg" class="hint"></div>';
      }
    }
  }

  function loadUpgrade(refresh) {
    fetch('/config/upgrade' + (refresh ? '?refresh=1' : ''), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(renderUpgrade)
      .catch(function (err) {
        var box = upgradeBox();
        if (box) box.innerHTML = '<p class="error">Could not check for updates: ' + escapeHtml(err.message) + '</p>';
      });
  }

  function upgradeMsg(html, bad) {
    var el = document.getElementById('upgradeMsg');
    if (!el) return;
    el.innerHTML = html;
    el.className = bad ? 'error' : 'hint';
  }

  // After a successful upgrade the server restarts: wait for it to answer
  // again on the new versions (loopengine, and the template's), then
  // reload so the page runs the new code.
  function waitForRestart(target, tries) {
    if (tries > 90) { upgradeMsg('The server hasn' + String.fromCharCode(8217) + 't come back yet. Reload this page in a minute.', true); return; }
    setTimeout(function () {
      fetch('/config/upgrade', { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (u) {
          var ready = u && !u.running && (!target.version || u.current === target.version) && (!target.template || u.templateVersion === target.template);
          if (ready && tries > 0) location.reload();
          else waitForRestart(target, tries + 1);
        })
        .catch(function () { waitForRestart(target, tries + 1); });
    }, 2000);
  }

  document.getElementById('settingsContent').addEventListener('click', function (ev) {
    var recheck = ev.target.closest('#upgradeRecheck');
    if (recheck) {
      ev.preventDefault();
      var box = upgradeBox();
      if (box) box.innerHTML = '<p class="hint">Checking for a newer LoopEngine' + String.fromCharCode(8230) + '</p>';
      loadUpgrade(true);
      return;
    }
    var btn = ev.target.closest('#upgradeBtn');
    if (!btn) return;
    if (btn.getAttribute('data-armed') !== '1') {
      btn.setAttribute('data-armed', '1');
      btn.textContent = 'Click again to upgrade';
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Upgrading' + String.fromCharCode(8230);
    upgradeMsg('Installing the new version. This takes a minute or two; keep this page open.', false);
    fetch('/config/upgrade', { method: 'POST' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.body.error || 'upgrade failed');
        var o = r.body.outcome;
        var changed = o.files.filter(function (f) { return f.status === 'updated'; }).map(function (f) { return f.file; });
        var kept = o.files.filter(function (f) { return f.status === 'kept'; }).map(function (f) { return f.file; });
        var deps = o.dependencies.map(function (d) { return d.name + ' ' + d.from + ' ' + String.fromCharCode(8594) + ' ' + d.to; });
        var loopengineTo = (o.dependencies.filter(function (d) { return d.name === 'loopengine'; })[0] || {}).to;
        var target = { version: loopengineTo ? loopengineTo.replace(/[^0-9.]/g, '') : null, template: o.toVersion || null };
        var summary = (deps.length ? 'Installed ' + escapeHtml(deps.join(', ')) + '. ' : '') +
          (changed.length ? 'Updated ' + escapeHtml(changed.join(', ')) + '. ' : '') +
          (kept.length ? 'Left as you edited them: ' + escapeHtml(kept.join(', ')) + '. ' : '');
        btn.textContent = 'Upgraded';
        if (r.body.restarting && (target.version || target.template)) {
          upgradeMsg(summary + 'Restarting' + String.fromCharCode(8230), false);
          waitForRestart(target, 0);
        } else {
          upgradeMsg(summary + 'Restart the server to finish.', false);
        }
      })
      .catch(function (err) {
        btn.disabled = false;
        btn.removeAttribute('data-armed');
        btn.textContent = 'Try again';
        upgradeMsg(escapeHtml(err.message) + ' Nothing was changed.', true);
      });
  });

  function loadSettings() {
    var content = document.getElementById('settingsContent');
    fetch('/config/settings')
      .then(function (r) { return r.json(); })
      .then(function (d) {
        content.innerHTML = renderSettings(d);
        loadedSections.settings = true;
        renderPublishing(d);
        wireThemeSeg();
        loadTimeZone();
        loadPolicies();
        loadAbilitySources();
        loadUpgrade();
      })
      .catch(function (err) {
        content.innerHTML = '<p class="error">Could not load settings: ' + escapeHtml(err.message) + '</p>';
      });
  }

  // ---- Section switching ----

  function switchSection(section) {
    currentSection = section;
    var panels = main.querySelectorAll('.section-panel');
    for (var j = 0; j < panels.length; j++) {
      panels[j].style.display = panels[j].dataset.sectionPanel === section ? 'contents' : 'none';
    }
    if (section === 'models' && !loadedSections.models) loadModels();
    if (section === 'apps' && !loadedSections.apps) loadApps();
    if (section === 'settings' && !loadedSections.settings) loadSettings();
  }

  // Deep-linked from the console sidebar's Models/Abilities/Settings
  // links (/config?section=abilities, say) — preselect it if it names a
  // real section, same "trust the query param only if it's valid"
  // caution playground.ts's own ?agent= handling already uses.
  var searchParams = new URLSearchParams(location.search);
  var requestedSection = searchParams.get('section');
  var requestedView = searchParams.get('view');
  // ?section=gateways is the old Integrations page's link.
  if (requestedSection === 'gateways') requestedSection = 'abilities';
  // Abilities and Packs live on the Apps & Packs page.
  var initialSection = requestedSection === 'abilities' || requestedSection === 'packs' || requestedSection === 'apps' || requestedSection === 'models' || requestedSection === 'settings' ? requestedSection : currentSection;
  if (initialSection === 'abilities') {
    initialSection = 'apps';
    showCfView(location.hash === '#private-abilities' ? 'private' : 'official');
  } else if (initialSection === 'packs') {
    initialSection = 'apps';
    showCfView('packs');
  } else if (initialSection === 'apps' && (requestedView === 'packs' || requestedView === 'official' || requestedView === 'private' || requestedView === 'apps')) {
    showCfView(requestedView);
  }
  switchSection(initialSection);
})();
</script>
</body>
</html>
`
