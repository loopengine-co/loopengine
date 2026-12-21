// The app shell every console page renders inside: a sidebar listing the
// agents (plus Models, Apps and Settings), and, for a page about one agent,
// a header with its name, prompt and tabs. The tabs span two pages —
// Chat is playground.ts, every other tab is agents-config-page.ts — so
// both render the header through this one script and read as one app.
//
// A page opts in with <body data-le-page="...">, the sidebar markup
// (consoleSidebarHtml) inside a .le-app grid, and consoleShellScript
// before its own script. Pages talk to it through window.leShell:
//   leShell.ready            Promise of the /agents list
//   leShell.setActive(name)  highlight the agent this page shows
//   leShell.setDisplayName(name, displayName)  show a renamed agent's new name
//   leShell.displayNameOf(name)  an agent's display name, or its id
//   leShell.renderHead(opts) agent header + tabs HTML (see below)
//   leShell.setTab(tab)      move the tab highlight without a reload
//   leShell.esc(s)           HTML-escape
//   leShell.wireModelPicker(form)  model dropdown for a provider select
//   leShell.loadProviderKeys()     Promise of {provider: key saved?}, or null
//   leShell.applyProviderKeys(form, keys, keep)  only providers with a key
//   leShell.abilityOriginBadge(origin)    Official/Public/Private badge for an ability
//   leShell.toggleAbilityDetails(btn)     an ability's tools, skills and settings
//   leShell.adminNote(tech)  "Only your workspace admin can change this",
//                            with the technical how-to
// Same embedded-string conventions as the pages themselves: plain
// string concatenation and no backslashes inside the script, so nothing
// here needs double-escaping in the template literal.
import { buildAgentDialogBody, buildAgentDialogHtml } from './build-agent-dialog.js'

const BRAND_MARK =
  '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
  '<path d="M3 7a4 4 0 1 0 4-4" stroke="var(--on-accent)" stroke-width="1.8" stroke-linecap="round"/>' +
  '<path d="M7 1.2v3.6L9.2 3z" fill="var(--on-accent)"/></svg>'

// A robot: one agent. It's drawn smaller in its 24 box than the other
// icons: cropped to its middle 18, it shows at the same size.
const AGENT_ROBOT = '<svg class="le-nav-icon" viewBox="3 3 18 18" fill="currentColor" aria-hidden="true"><path d="M11 12a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm3.5 1.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z"/><path fill-rule="evenodd" clip-rule="evenodd" d="M12 5.5a1 1 0 0 1 1 1V7h4a3 3 0 0 1 3 3v3.5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V10a3 3 0 0 1 3-3h4v-.5a1 1 0 0 1 1-1ZM7 9h10a1 1 0 0 1 1 1v3.5a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V10a1 1 0 0 1 1-1Z"/></svg>'

const AGENTS_ICON = AGENT_ROBOT

// Two linked steps going round, for Workflows.
const WORKFLOWS_ICON = '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><path d="M10 6.5h4a3.5 3.5 0 0 1 3.5 3.5v4"/><path d="M14 17.5h-4A3.5 3.5 0 0 1 6.5 14v-4"/></svg>'

// The same two, small, for a chip or a line naming an agent or a
// workflow, and a speech bubble for a message.
export const AGENT_GLYPH: string = AGENT_ROBOT.replace('class="le-nav-icon"', 'class="le-glyph"')
export const WORKFLOW_GLYPH: string = WORKFLOWS_ICON.replace('class="le-nav-icon"', 'class="le-glyph"')
export const MESSAGE_GLYPH = '<svg class="le-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>'

// An inbox tray, for the Inbox.
const INBOX_ICON = '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>'

// A house, for Home.
const HOME_ICON = '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/></svg>'

// A shield with a tick, for Policies & Guards.
// Hire an agent: a plus, first in the agents.
const HIRE_ICON = '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'

// Build an agent: a wrench, above Hire an agent.
const BUILD_ICON = '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>'

// Agent Radar: concentric signal sweep, for finding agents to build.
const RADAR_ICON = '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 12 17.5 6.5"/><path d="M12 7a5 5 0 1 1-5 5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>'

const POLICIES_ICON = '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z"/><path d="m9 12 2 2 4-4"/></svg>'

// Two arrows, in and out, for Channels & API.
const CHANNELS_ICON = '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 7h11l-3-3"/><path d="M17 17H6l3 3"/></svg>'

// A target, for Goals.
const GOALS_ICON = '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></svg>'

// A 2x2 grid, for Apps.
const APPS_ICON = '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>'

// A clock, for Schedules.
// Context: stacked layers, what the workspace knows.
// A key: the workspace's API keys and tokens (/keys).
const KEYS_ICON = '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.7 12.3 21 2"/><path d="m16 7 3 3"/><path d="m19 4 2 2"/></svg>'
const CONTEXT_ICON = '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/></svg>'
const SCHEDULES_ICON = '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'

// A chip, for Models.
const MODELS_ICON = '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/><rect x="10" y="10" width="4" height="4"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/></svg>'

// A clipboard with lines, for the Audit log.
const AUDIT_ICON = '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 2h6v4H9z"/><path d="M9 11h6M9 15h4"/></svg>'

// A panel with its side folding in, for collapsing the menu.
const COLLAPSE_ICON = '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/><path d="m15 10-2 2 2 2"/></svg>'
// A gear, for Settings.
// Sliders: the folded Govern & configure.
const SLIDERS_ICON = '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/></svg>'

const SETTINGS_ICON = '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>'

// One column: the pages first, always in the same place (Inbox, All
// workflows, Schedules; Home and Goals are hidden for now, Home still a
// click on the brand), then your agents, Build and Hire an agent first, each
// with its workflows (one agent open at a time), then Govern and Configure,
// folded into one row so the agents have the room.
// Collapsed (remembered in the browser), it's icons only, each name
// shown on pointing.
export const consoleSidebarHtml: string = `<aside class="le-sidebar" aria-label="Console navigation">
  <nav class="le-rail" aria-label="Sections">
    <div class="le-rail-top">
      <a class="le-brand" href="/" title="Home"><span class="le-brand-mark">${BRAND_MARK}</span><span class="le-brand-name">LoopEngine</span></a>
      <button type="button" class="le-collapse-btn" id="leCollapseBtn" aria-label="Collapse the menu" title="Collapse the menu">${COLLAPSE_ICON}</button>
    </div>
    <div class="le-space-bar" id="leSpaceBar">
      <button type="button" class="le-space-btn" id="leSpaceBtn" aria-expanded="false" aria-haspopup="true" title="Switch or rename space">
        <span class="le-space-dot" id="leSpaceDot" aria-hidden="true">D</span>
        <span class="le-space-meta le-label">
          <span class="le-space-k">Space</span>
          <span class="le-space-name" id="leSpaceName">Default</span>
        </span>
        <svg class="le-space-chev le-label" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>
      </button>
      <div class="le-space-pop" id="leSpacePop" hidden>
        <div class="le-space-pop-head">
          <span>Spaces</span>
          <button type="button" class="le-space-mini" id="leSpaceRenameToggle" title="Rename current space">Rename</button>
        </div>
        <form class="le-space-form" id="leSpaceRenameForm" hidden>
          <input type="text" id="leSpaceRenameInput" maxlength="48" placeholder="Space name" required>
          <div class="le-space-form-row">
            <button type="button" class="le-space-mini" id="leSpaceRenameCancel">Cancel</button>
            <button type="submit" class="le-space-mini primary">Save</button>
          </div>
        </form>
        <div class="le-space-list" id="leSpaceList"></div>
        <button type="button" class="le-space-add" id="leSpaceNewToggle">+ New space</button>
        <form class="le-space-form" id="leSpaceNewForm" hidden>
          <input type="text" id="leSpaceNewInput" maxlength="48" placeholder="e.g. Ads, Customer Service" required>
          <div class="le-space-form-row">
            <button type="button" class="le-space-mini" id="leSpaceNewCancel">Cancel</button>
            <button type="submit" class="le-space-mini primary">Create</button>
          </div>
        </form>
        <p class="le-space-err" id="leSpaceErr" hidden></p>
      </div>
    </div>
    <a class="le-rail-item" href="/" data-le-nav-head="home" data-le-section="home" hidden>${HOME_ICON}<span class="le-label">Home</span></a>
    <a class="le-rail-item" href="/inbox" data-le-nav-head="inbox" data-le-section="inbox">${INBOX_ICON}<span class="le-label">Inbox</span><span class="le-pill warn le-inbox-count" id="leInboxCount" hidden></span></a>
    <a class="le-rail-item" href="/context" data-le-nav-head="context" data-le-section="context">${CONTEXT_ICON}<span class="le-label">Context</span></a>
    <a class="le-rail-item" href="/radar" data-le-nav-head="radar" data-le-section="radar">${RADAR_ICON}<span class="le-label">Radar</span></a>
    <div class="le-rail-row" data-le-row="goals" hidden><a class="le-rail-item" href="/goals" data-le-nav-head="goals" data-le-section="goals">${GOALS_ICON}<span class="le-label">Goals</span></a><a class="le-rail-new" href="/goals?new=1" data-le-goal-new title="New goal" aria-label="New goal">+</a></div>
    <div class="le-rail-scroll">
    <div class="le-rail-row le-rail-agents" data-le-row="agents"><a class="le-rail-item" href="/agents" data-le-nav-head="agents" data-le-section="agents">${AGENTS_ICON}<span class="le-label">Agents</span></a><a class="le-rail-new" href="/agents?build=1" data-le-build-agent title="Build an agent" aria-label="Build an agent">+</a></div>
    <a class="le-rail-item le-hire-item" href="/agents?build=1" data-le-section="build" data-le-build-agent>${BUILD_ICON}<span class="le-label">Build an agent</span></a>
    <a class="le-rail-item le-hire-item" href="/agents?view=hire" data-le-nav-head="hire" data-le-section="hire" hidden>${HIRE_ICON}<span class="le-label">Hire an agent</span></a>
    <div class="le-sub le-agents-tree">
      <ul class="le-agent-list" id="leAgentList"></ul>
      <a class="le-sub-link" href="/radar" data-le-nav="interview" id="leFirstAgent" hidden>Find your first agent</a>
    </div>
    </div>
    <div class="le-rail-bottom" id="leRailBottom">
    <button type="button" class="le-rail-item le-more-btn" id="leMoreBtn" aria-expanded="false" aria-controls="leRailMore">${SLIDERS_ICON}<span class="le-label">Govern &amp; configure</span><span class="le-pill warn le-safe-pill" id="leSafeModeMore" title="Safe Mode is on: every agent asks before anything that changes something" hidden>Safe</span><svg class="le-more-chev" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>
    <div class="le-rail-more" id="leRailMore">
    <span class="le-rail-group">Govern</span>
    <a class="le-rail-item" href="/policies" data-le-nav-head="policies" data-le-section="policies">${POLICIES_ICON}<span class="le-label">Policies &amp; Guards</span><span class="le-pill warn le-safe-pill" id="leSafeMode" title="Safe Mode is on: every agent asks before anything that changes something" aria-label="Safe Mode is on" hidden>On</span></a>
    <a class="le-rail-item" href="/audit" data-le-nav-head="audit" data-le-section="audit">${AUDIT_ICON}<span class="le-label">Audit</span></a>
    <span class="le-rail-group">Configure</span>
    <a class="le-rail-item" href="/config?section=models" data-le-nav-head="models" data-le-section="models">${MODELS_ICON}<span class="le-label">Models</span></a>
    <a class="le-rail-item" href="/keys" data-le-nav-head="keys" data-le-section="keys">${KEYS_ICON}<span class="le-label">Keys</span></a>
    <a class="le-rail-item" href="/config?section=apps" data-le-nav-head="apps" data-le-section="apps">${APPS_ICON}<span class="le-label">Apps &amp; Abilities</span></a>
    <a class="le-rail-item" href="/channels" data-le-nav-head="channels" data-le-section="channels">${CHANNELS_ICON}<span class="le-label">Channels &amp; API</span></a>
    <a class="le-rail-item" href="/config?section=settings" data-le-nav-head="settings" data-le-section="settings">${SETTINGS_ICON}<span class="le-label">Settings</span></a>
    </div>
    </div>
    <button type="button" class="le-rail-item le-theme-btn" id="leThemeBtn" aria-label="Theme"></button>
    <div class="le-who" id="leWho" hidden></div>
  </nav>
</aside>${buildAgentDialogHtml}`

export const consoleShellScript: string = `<script>
(function () {
  // A setting only the workspace's admin can change: said plainly, with
  // the technical how-to.
  function adminNote(tech) {
    return '<p class="hint le-admin-note">Only your workspace admin can change this. ' + tech + '</p>';
  }
  var page = document.body.getAttribute('data-le-page') || '';
  // A workflow's own page is /workflows/<agent>/<workflow> (legacy /tasks/…
  // still opens too): read as the agent page's ?agent=…&tab=workflows&workflow=…
  // it stands for (its ?wtab= and ?run= kept).
  // A link from before (/agents/config?…&workflow=…) shows the new address.
  function leQuery() {
    var q = new URLSearchParams(location.search);
    var m = location.pathname.match(/^[/](?:workflows|tasks)[/]([^/]+)[/]([^/]+)[/]?$/);
    if (m) { q.set('agent', decodeURIComponent(m[1])); q.set('tab', 'workflows'); q.set('workflow', decodeURIComponent(m[2])); }
    return q;
  }
  window.leQuery = leQuery;
  if (page === 'agent-config' && location.pathname === '/agents/config') {
    var oldQ = new URLSearchParams(location.search);
    var oldWorkflow = (oldQ.get('tab') === 'workflows' || oldQ.get('tab') === 'tasks') && (oldQ.get('workflow') || oldQ.get('task'));
    if (oldQ.get('agent') && oldWorkflow) {
      ['agent', 'tab', 'task', 'workflow'].forEach(function (k) { oldQ.delete(k); });
      var rest = oldQ.toString();
      try { history.replaceState(history.state, '', '/workflows/' + encodeURIComponent(new URLSearchParams(location.search).get('agent')) + '/' + encodeURIComponent(oldWorkflow) + (rest ? '?' + rest : '') + location.hash); } catch (e) { /* works either way */ }
    }
  }
  var params = leQuery();
  var app = document.querySelector('.le-app');
  var list = document.getElementById('leAgentList');
  var agents = [];
  var activeAgent = null;
  // ---- Spaces: each functional area (Default, Ads, Customer Service, ...)
  // scopes Context, Radar, Agents and (optionally) Inbox. The default space
  // keeps id "default" and can be renamed anytime.
  var SPACE_KEY = 'loopengine.space';
  var spaces = [{ id: 'default', name: 'Default' }];
  var spacesLoaded = false;
  var activeSpace = 'default';
  var manualSpacePick = false;
  (function initSpace() {
    var cached = recall('spaces');
    if (cached && Array.isArray(cached.spaces) && cached.spaces.length) {
      spaces = cached.spaces;
    }
    var qsSpace = params.get('space');
    if (qsSpace && qsSpace !== 'all') {
      activeSpace = qsSpace.toLowerCase();
      manualSpacePick = true;
      try { localStorage.setItem(SPACE_KEY, activeSpace); } catch (e) {}
      return;
    }
    try {
      var saved = localStorage.getItem(SPACE_KEY);
      if (saved) activeSpace = saved;
    } catch (e) {}
  })();
  function currentSpaceObj() {
    for (var i = 0; i < spaces.length; i++) if (spaces[i].id === activeSpace) return spaces[i];
    if (!spacesLoaded && activeSpace && activeSpace !== 'default') {
      return { id: activeSpace, name: activeSpace };
    }
    return spaces[0] || { id: 'default', name: 'Default' };
  }
  function getSpace() { return activeSpace || 'default'; }
  function getSpaceName() { return currentSpaceObj().name || 'Default'; }
  function getSpaces() { return spaces.slice(); }
  function showSpaceErr(msg) {
    var err = document.getElementById('leSpaceErr');
    if (!err) return;
    err.textContent = msg || '';
    err.hidden = !msg;
  }
  function renderSpaces() {
    var cur = currentSpaceObj();
    var nameEl = document.getElementById('leSpaceName');
    var dotEl = document.getElementById('leSpaceDot');
    var btnEl = document.getElementById('leSpaceBtn');
    var listEl = document.getElementById('leSpaceList');
    if (nameEl) nameEl.textContent = cur.name;
    if (dotEl) dotEl.textContent = (cur.name || 'D').charAt(0).toUpperCase();
    if (btnEl) btnEl.title = 'Space: ' + cur.name + ' (click to switch or rename)';
    if (!listEl) return;
    listEl.innerHTML = spaces.map(function (s) {
      var on = s.id === activeSpace;
      return '<div class="le-space-row' + (on ? ' is-active' : '') + '">' +
        '<button type="button" class="le-space-item" data-le-space-pick="' + esc(s.id) + '">' +
          '<span class="le-space-mini-dot">' + esc((s.name || '?').charAt(0).toUpperCase()) + '</span>' +
          '<span class="le-space-item-name">' + esc(s.name) + '</span>' +
          (on ? '<span class="le-space-check" aria-hidden="true">&#10003;</span>' : '') +
        '</button>' +
        (s.id !== 'default' ? '<button type="button" class="le-space-del" data-le-space-del="' + esc(s.id) + '" title="Delete space (moves its agents to Default)" aria-label="Delete ' + esc(s.name) + '">&times;</button>' : '') +
      '</div>';
    }).join('');
  }
  function setSpace(id, opts) {
    var target = id || 'default';
    if (spacesLoaded && !spaces.some(function (s) { return s.id === target; })) target = 'default';
    activeSpace = target;
    try { localStorage.setItem(SPACE_KEY, activeSpace); } catch (e) {}
    renderSpaces();
    renderList();
    if (!opts || !opts.silent) {
      document.dispatchEvent(new CustomEvent('le-space-change', { detail: { id: activeSpace, name: getSpaceName() } }));
    }
  }
  function setAgentSpaceLocal(agentName, spaceId) {
    var sid = spaceId || 'default';
    agents.forEach(function (a) { if (a.name === agentName) a.space = sid; });
    remember('agents', { agents: agents });
    renderList();
  }
  function wireSpaceSwitcher() {
    var bar = document.getElementById('leSpaceBar');
    var btn = document.getElementById('leSpaceBtn');
    var pop = document.getElementById('leSpacePop');
    var listEl = document.getElementById('leSpaceList');
    var renToggle = document.getElementById('leSpaceRenameToggle');
    var renForm = document.getElementById('leSpaceRenameForm');
    var renInput = document.getElementById('leSpaceRenameInput');
    var renCancel = document.getElementById('leSpaceRenameCancel');
    var newToggle = document.getElementById('leSpaceNewToggle');
    var newForm = document.getElementById('leSpaceNewForm');
    var newInput = document.getElementById('leSpaceNewInput');
    var newCancel = document.getElementById('leSpaceNewCancel');
    if (!bar || !btn || !pop) return;
    function setPop(open) {
      pop.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      if (!open) {
        if (renForm) renForm.hidden = true;
        if (newForm) newForm.hidden = true;
        showSpaceErr('');
      }
    }
    btn.addEventListener('click', function () { setPop(pop.hidden); });
    document.addEventListener('click', function (ev) {
      if (!pop.hidden && !bar.contains(ev.target)) setPop(false);
    });
    if (renToggle) renToggle.addEventListener('click', function () {
      showSpaceErr('');
      if (newForm) newForm.hidden = true;
      renForm.hidden = !renForm.hidden;
      if (!renForm.hidden) { renInput.value = getSpaceName(); renInput.focus(); renInput.select(); }
    });
    if (renCancel) renCancel.addEventListener('click', function () { renForm.hidden = true; showSpaceErr(''); });
    if (renForm) renForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var nm = renInput.value.trim();
      if (!nm) return;
      showSpaceErr('');
      fetch('/spaces/' + enc(activeSpace), {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: nm })
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not rename space');
          spaces = (res.body && res.body.spaces) || spaces;
          remember('spaces', { spaces: spaces });
          renForm.hidden = true;
          renderSpaces();
          document.dispatchEvent(new CustomEvent('le-space-change', { detail: { id: activeSpace, name: getSpaceName() } }));
        })
        .catch(function (err) { showSpaceErr(err.message); });
    });
    if (newToggle) newToggle.addEventListener('click', function () {
      showSpaceErr('');
      if (renForm) renForm.hidden = true;
      newForm.hidden = !newForm.hidden;
      if (!newForm.hidden) { newInput.value = ''; newInput.focus(); }
    });
    if (newCancel) newCancel.addEventListener('click', function () { newForm.hidden = true; showSpaceErr(''); });
    if (newForm) newForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var nm = newInput.value.trim();
      if (!nm) return;
      showSpaceErr('');
      fetch('/spaces', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: nm })
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not create space');
          spaces = (res.body && res.body.spaces) || spaces;
          remember('spaces', { spaces: spaces });
          newForm.hidden = true;
          manualSpacePick = true;
          setSpace(res.body.space.id);
          setPop(false);
        })
        .catch(function (err) { showSpaceErr(err.message); });
    });
    if (listEl) listEl.addEventListener('click', function (ev) {
      var pick = ev.target.closest && ev.target.closest('[data-le-space-pick]');
      if (pick) {
        manualSpacePick = true;
        setSpace(pick.getAttribute('data-le-space-pick'));
        setPop(false);
        return;
      }
      var del = ev.target.closest && ev.target.closest('[data-le-space-del]');
      if (del) {
        var did = del.getAttribute('data-le-space-del');
        if (!del.classList.contains('is-confirm')) {
          del.classList.add('is-confirm');
          del.textContent = 'Delete?';
          return;
        }
        showSpaceErr('');
        fetch('/spaces/' + enc(did), { method: 'DELETE' })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not delete space');
            spaces = (res.body && res.body.spaces) || spaces;
            remember('spaces', { spaces: spaces });
            agents.forEach(function (a) { if (a.space === did) a.space = 'default'; });
            remember('agents', { agents: agents });
            if (activeSpace === did) setSpace('default');
            else { renderSpaces(); renderList(); }
          })
          .catch(function (err) { showSpaceErr(err.message); });
      }
    });
  }
  renderSpaces();
  wireSpaceSwitcher();
  // Settings an installed ability declared scope "agent" for and this
  // agent hasn't set — the only kind with no fallback, so the only kind
  // that's certainly missing (see core/agent-env.ts). Filled in per agent
  // after the list loads.
  var toSet = {};
  // Tools and Skills live under Advanced (an agent's own tools and skills,
  // Composio, subagents): what an agent can do is shown per app and
  // ability on the Apps tab (id 'abilities', so older links still work).
  // ?tab=tools and ?tab=skills still open Advanced.
  // Agent-first tabs: identity & overview, its workflows, its unified runs/activity,
  // live chat, connected apps/packs, promoted Policies & Guards, approval messaging,
  // and advanced settings (tools, skills, delete).
  var TABS = [
    ['setup', 'Setup'], ['runs', 'Runs'],
    ['guardrails', 'Guardrails'], ['evaluate', 'Evaluate']
  ];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function enc(s) { return encodeURIComponent(s); }

  // The sidebar's lists, kept in this tab's session storage: a page shows
  // the last ones at once, then fetches them again and redraws only if
  // something changed. Each console page is a full page load, so without
  // this every click would redraw the lists from empty.
  function recall(key) {
    try { var v = sessionStorage.getItem('le-side:' + key); return v ? JSON.parse(v) : null; } catch (e) { return null; }
  }
  function remember(key, value) {
    try { sessionStorage.setItem('le-side:' + key, JSON.stringify(value)); } catch (e) {}
  }
  // A list asked for again while it's still loading, or within a couple
  // of seconds of arriving (a page reloading the sidebar as it opens),
  // reuses that answer instead of another round trip.
  var recent = {};
  function getJson(url) {
    var hit = recent[url];
    if (hit && (!hit.at || Date.now() - hit.at < 2000)) return hit.promise;
    var entry = { at: 0, promise: null };
    entry.promise = fetch(url, { headers: { accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .then(function (data) { entry.at = Date.now(); return data; });
    recent[url] = entry;
    return entry.promise;
  }
  function cachedFetch(key, url, render) {
    var seen = recall(key);
    if (seen) { try { render(seen); } catch (e) {} }
    return getJson(url)
      .then(function (data) {
        if (!data) return;
        if (!seen || JSON.stringify(seen) !== JSON.stringify(data)) render(data);
        remember(key, data);
      })
      .catch(function () {});
  }

  // Who is signed in and their role (GET /config/settings), read once;
  // pages read it through leShell.settings() rather than asking again.
  var settings = getJson('/config/settings');
  // An approver or viewer sees the Inbox only, with the rest of the
  // sidebar hidden. The server knows the role from the request and marks
  // the page before it's sent (and those roles can't open any other
  // page), so the lists draw at once instead of waiting on a role check.
  var markedInboxOnly = Boolean(app && app.classList.contains('le-inbox-only'));
  if (markedInboxOnly) {
    var inboxBrand = document.querySelector('.le-brand');
    if (inboxBrand) inboxBrand.setAttribute('href', '/inbox');
  }
  var fullAccess = Promise.resolve(!markedInboxOnly);
  // Safe Mode on: said beside Policies & Guards on every page, so nobody
  // wonders why everything is waiting in the Inbox.
  function showSafeMode(on) {
    var pill = document.getElementById('leSafeMode');
    if (pill) pill.hidden = !on;
    var folded = document.getElementById('leSafeModeMore');
    if (folded) folded.hidden = !on;
  }
  settings.then(function (s) { if (s) showSafeMode(s.safeMode === true); });

  function tabHref(name, tab) {
    if (tab === 'chat') return '/playground?agent=' + enc(name);
    if (tab === 'tasks') tab = 'workflows';
    return '/agents/config?agent=' + enc(name) + (tab && tab !== 'setup' && tab !== 'overview' ? '&tab=' + enc(tab) : '');
  }

  // An agent in the list opens its Setup tab. Switching agents keeps you
  // where you are: on a config tab you land on the same tab for the other
  // agent, and in Chat on its Chat.
  function agentHref(name) {
    // Read live: the agent page changes tabs and agents without reloading.
    if (page === 'agent-config') return tabHref(name, leQuery().get('tab') || 'setup');
    if (page === 'chat') return tabHref(name, 'chat');
    return tabHref(name, 'setup');
  }

  // Flat list of focused agents; status dots read from /workflows/overview quietly.
  var workflowsByAgent = null;
  var currentWorkflow = null;
  var openAgent = null;
  // Each agent's icon: the outlined robot on its card on Agents.
  var ROBOT = '<svg class="le-avatar-robot" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="7" width="16" height="12" rx="3"/><path d="M12 3v4"/><circle cx="9" cy="13" r="1"/><circle cx="15" cy="13" r="1"/></svg>';
  function workflowState(w) {
    if (w.waiting || (w.lastRun && w.lastRun.status === 'error')) return ['warn', w.waiting ? 'Waiting for you' : 'Its last run failed'];
    if (w.running) return ['run', 'Running now'];
    if (w.auto || (w.live && w.running === undefined)) return ['tint', 'Starts on its own: a schedule or webhook'];
    return ['ring', 'Runs when you start it'];
  }
  function renderList() {
    if (!list) return;
    var shownAgents = agents.filter(function (a) { return (a.space || 'default') === activeSpace; });
    // Find your first agent: for a space with none yet.
    var first = document.getElementById('leFirstAgent');
    if (first) first.hidden = shownAgents.length > 0;
    if (!shownAgents.length) {
      list.innerHTML = '<li class="le-agent-item"><span></span><span class="le-meta">No agents in ' + esc(getSpaceName()) + '</span><span></span></li>';
      return;
    }
    var here = currentWorkflow ? currentWorkflow.agent : activeAgent;
    list.innerHTML = shownAgents.map(function (a) {
      var n = toSet[a.name] || 0;
      var workflows = workflowsByAgent ? (workflowsByAgent[a.name] || []) : [];
      var needs = workflows.filter(function (w) { return workflowState(w)[0] === 'warn'; }).length;
      var live = workflows.some(function (w) { return workflowState(w)[0] === 'run'; });
      // Flat focused agent row: settings still to set, else needs-you dot, else live dot.
      var meta = n ? '<span class="le-pill warn" title="Settings this agent must set before its tools work">' + n + ' to set</span>'
        : needs ? '<span class="le-dot warn" title="' + needs + (needs === 1 ? ' item needs' : ' items need') + ' your decision"></span>'
        : live ? '<span class="le-dot run" title="Active on a schedule or webhook"></span>' : '';
      return '<li class="le-agent-node">' +
        '<div class="le-agent-row">' +
        '<a class="le-agent-item" href="' + agentHref(a.name) + '" data-le-agent="' + esc(a.name) + '"' + (a.displayName ? ' title="' + esc(a.name) + '"' : '') + (a.name === activeAgent ? ' aria-current="page"' : '') + '>' +
        '<span class="le-avatar" aria-hidden="true">' + ROBOT + '</span>' +
        '<span class="le-name">' + esc(a.displayName || a.name) + '</span>' + meta + '</a></div>' +
        '</li>';
    }).join('');
    // The agent or workflow you're on, in view in the scrolling part.
    var here = list.querySelector('[aria-current="page"]');
    var box = list.closest('.le-rail-scroll');
    if (here && box) {
      var top = here.getBoundingClientRect().top - box.getBoundingClientRect().top;
      if (top < 0 || top > box.clientHeight - 40) box.scrollTop += top - box.clientHeight / 3;
    }
  }
  if (list) list.addEventListener('click', function (ev) {
    var t = ev.target.closest && ev.target.closest('[data-le-toggle]');
    if (!t) return;
    var name = t.getAttribute('data-le-toggle');
    var node = t.closest('.le-agent-node');
    var open = !node.classList.contains('is-open');
    // Opening one folds the others.
    var nodes = list.querySelectorAll('.le-agent-node');
    for (var i = 0; i < nodes.length; i++) {
      var on = open && nodes[i] === node;
      nodes[i].classList.toggle('is-open', on);
      var tg = nodes[i].querySelector('[data-le-toggle]');
      if (tg) tg.setAttribute('aria-expanded', String(on));
    }
    openAgent = open ? name : '';
  });

  function envCountHtml(name) {
    var n = toSet[name] || 0;
    return n ? '<span class="le-count warn">' + n + ' to set</span>' : '';
  }

  // Each agent's count comes with GET /agents (toSet).
  function loadToSet() {
    var next = {};
    agents.forEach(function (a) { next[a.name] = a.toSet || 0; });
    var changed = JSON.stringify(next) !== JSON.stringify(toSet);
    toSet = next;
    remember('toSet', toSet);
    if (changed) renderList();
    agents.forEach(function (a) {
      var slots = document.querySelectorAll('[data-le-env-count="' + a.name + '"]');
      for (var i = 0; i < slots.length; i++) slots[i].innerHTML = envCountHtml(a.name);
    });
  }

  // ---- Goals: + New opens a new one. The Goals page reloads its list
  // when it adds or removes one (leShell.reloadGoals); the menu has none.
  var agentsHead = document.querySelector('[data-le-nav-head="agents"]');
  if (agentsHead && page === 'agents' && params.get('view') !== 'hire') agentsHead.setAttribute('aria-current', 'page');
  // The agents and their workflows show on every page: they're the main thing.
  var agentsTree = document.querySelector('.le-agents-tree');
  if (agentsTree) agentsTree.classList.add('is-shown');
  var goalList = document.getElementById('leGoalList');
  function reloadGoals() {
    if (!goalList) return Promise.resolve();
    return cachedFetch('goals', '/goals', function (data) {
        var goals = data.goals || [];
        var current = page === 'goals' ? new URLSearchParams(location.search).get('goal') : null;
        var newLink = document.querySelector('[data-le-goal-new]');
        var creating = page === 'goals' && !current && (location.pathname === '/' || new URLSearchParams(location.search).has('new'));
        var head = document.querySelector('[data-le-nav-head="goals"]');
        if (head) { if (page === 'goals' && !current && !creating) head.setAttribute('aria-current', 'page'); else head.removeAttribute('aria-current'); }
        if (newLink) { if (creating) newLink.setAttribute('aria-current', 'page'); else newLink.removeAttribute('aria-current'); }
        goalList.innerHTML = goals.length ? goals.map(function (g) {
          return '<li><a class="le-agent-item le-goal-item" href="/goals?goal=' + enc(g.id) + '" title="' + esc(g.goal) + '"' + (g.id === current ? ' aria-current="page"' : '') + '>' +
            '<span class="le-dot' + (g.status === 'planning' ? ' warn' : '') + '" aria-hidden="true"></span><span class="le-name">' + esc(g.goal) + '</span></a></li>';
        }).join('') : '<li class="le-agent-item"><span></span><span class="le-meta">No goals yet</span><span></span></li>';
      });
  }
  fullAccess.then(function (full) { if (full) reloadGoals(); });

  // Jobs are gone: a goal holds workflows and groups. Kept so a page that
  // still asks to reload them does nothing.
  function reloadJobs() { return Promise.resolve(); }

  // ---- Workflows, listed under the agents (GET /workflows/overview),
  // each opening on its agent's Workflows tab. A tinted dot is running (a
  // run under way, or a schedule or webhook on); yellow is pending (it
  // only runs when someone starts it).
  // ---- Workflows, under their agents above: each opens on its agent's
  // Workflows tab, its dot as workflowState says.
  function reloadWorkflows() {
    var q = leQuery();
    var onWorkflow = q.get('tab') === 'workflows' || q.get('tab') === 'tasks';
    var currentAgent = page === 'agent-config' && onWorkflow ? q.get('agent') : null;
    var workflowId = q.get('workflow') || q.get('task');
    currentWorkflow = currentAgent && workflowId ? { agent: currentAgent, id: workflowId } : null;
    return cachedFetch('workflows', '/workflows/overview', function (data) {
        var next = {};
        (data.workflows || []).slice().sort(function (a, b) { return a.title.localeCompare(b.title); }).forEach(function (w) {
          (next[w.agent] = next[w.agent] || []).push(w);
        });
        workflowsByAgent = next;
        renderList();
      });
  }
  var DOT_SEP = ', ';
  fullAccess.then(function (full) { if (full) reloadWorkflows(); });

  // ---- The Inbox, at the top: how many cases wait on a person, kept
  // current. The Inbox page marks itself.
  var inboxCount = document.getElementById('leInboxCount');
  var inboxHead = document.querySelector('[data-le-nav-head="inbox"]');
  if (inboxHead && page === 'inbox') inboxHead.setAttribute('aria-current', 'page');
  var workflowsHead = document.querySelector('[data-le-nav-head="workflows"]');
  if (workflowsHead && page === 'workflows-overview') workflowsHead.setAttribute('aria-current', 'page');
  function reloadInboxCount() {
    if (!inboxCount) return;
    cachedFetch('inbox', '/inbox/count', function (d) { inboxCount.textContent = String(d.open || 0); inboxCount.hidden = !d.open; inboxCount.title = (d.open || 0) + ' waiting for a decision'; });
  }
  reloadInboxCount();
  setInterval(function () { if (!document.hidden) reloadInboxCount(); }, 30000);

  var loadError = null;
  var spacesReady = fullAccess.then(function (full) {
    if (!full) return spaces;
    var seenSp = recall('spaces');
    if (seenSp && Array.isArray(seenSp.spaces) && seenSp.spaces.length) {
      spaces = seenSp.spaces;
      renderSpaces();
    }
    return getJson('/spaces').then(function (data) {
      if (data && Array.isArray(data.spaces) && data.spaces.length) {
        spaces = data.spaces;
        spacesLoaded = true;
        remember('spaces', { spaces: spaces });
        var fellBack = false;
        if (!spaces.some(function (s) { return s.id === activeSpace; })) {
          activeSpace = 'default';
          fellBack = true;
          try { localStorage.setItem(SPACE_KEY, activeSpace); } catch (e) {}
        }
        renderSpaces();
        renderList();
        if (fellBack) {
          document.dispatchEvent(new CustomEvent('le-space-change', { detail: { id: activeSpace, name: getSpaceName() } }));
        }
      }
      return spaces;
    });
  });
  var ready = fullAccess.then(function (full) { return full ? loadAgents() : []; });
  function loadAgents() {
    // The last list at once (with how many settings each still needs);
    // the fresh one replaces it below.
    var seen = recall('agents');
    if (seen && seen.agents) {
      agents = seen.agents;
      toSet = recall('toSet') || {};
      renderList();
    }
    return fetch('/agents', { headers: { accept: 'application/json' } })
    .then(function (r) {
      if (!r.ok) throw new Error(r.status === 401 ? 'sign-in required (HTTP 401)' : 'HTTP ' + r.status);
      return r.json();
    })
    .then(function (data) {
      agents = data.agents || [];
      if ((page === 'agent-config' || page === 'chat') && activeAgent && !manualSpacePick) {
        var curAg = agents.filter(function (x) { return x.name === activeAgent; })[0];
        if (curAg && (curAg.space || 'default') !== activeSpace) {
          setSpace(curAg.space || 'default', { silent: true });
        }
      }
      if (!seen || JSON.stringify(seen.agents) !== JSON.stringify(agents)) renderList();
      remember('agents', { agents: agents });
      loadToSet();
      return agents;
    })
    .catch(function (err) {
      loadError = err.message;
      if (list) list.innerHTML = '<li class="le-agent-item"><span></span><span class="le-meta">Could not load agents: ' + esc(err.message) + '</span><span></span></li>';
      return [];
    });
  }

  // opts: { name, displayName, prompt, chips: [{ text, mono }], tab, counts: { tools, skills, abilities, actauth } }
  function renderHead(opts) {
    var counts = opts.counts || {};
    var chips = (opts.chips || []).map(function (c) {
      return '<span class="le-chip' + (c.mono ? ' mono' : '') + '">' + esc(c.text) + '</span>';
    }).join('');
    var tabs = TABS.map(function (t) {
      // Setup shows missing-keys badge; Guardrails shows rules+guards count.
      var count = (counts[t[0]] != null ? '<span class="le-count">' + counts[t[0]] + '</span>' : '') +
        (t[0] === 'setup' ? '<span data-le-env-count="' + esc(opts.name) + '">' + envCountHtml(opts.name) + '</span>' : '');
      return '<a class="le-tab" data-tab="' + t[0] + '" href="' + tabHref(opts.name, t[0]) + '" aria-selected="' + (t[0] === opts.tab) + '">' + t[1] + count + '</a>';
    }).join('');
    // A top bar like the other pages': where you are (Agents / its name)
    // with Chat beside it, its model and permissions as chips at the right; then its tabs, as a segmented
    // control. Its instructions are on Overview.
    return '<div class="le-head le-agent-head"><div class="le-agent-bar">' +
      '<button type="button" class="le-menu-btn" data-le-menu aria-label="Open navigation">&#9776;</button>' +
      '<h1 class="le-crumb"><a href="/agents">Agents</a><span class="le-crumb-sep" aria-hidden="true">/</span>' +
        (opts.workflow
          // A workflow's own page: Agents / its agent / Workflows / the workflow.
          ? '<a href="' + tabHref(opts.name, 'overview') + '" data-le-head-name>' + esc(opts.displayName || opts.name) + '</a><span class="le-crumb-sep" aria-hidden="true">/</span>' +
            '<a href="' + tabHref(opts.name, 'workflows') + '">Workflows</a><span class="le-crumb-sep" aria-hidden="true">/</span>' +
            '<span class="le-crumb-here" data-le-head-workflow>' + esc(opts.workflow) + '</span></h1>'
          : '<span class="le-crumb-here"><span data-le-head-name>' + esc(opts.displayName || opts.name) + '</span>' +
            '<span class="le-head-id" data-le-head-id' + (opts.displayName ? '' : ' hidden') + '>' + esc(opts.name) + '</span></span></h1>') +
      // Talking to it is an action, not a tab: right beside its name.
      '<a class="le-head-chat" href="' + tabHref(opts.name, 'chat') + '"' + (opts.tab === 'chat' ? ' aria-current="page"' : '') + '><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>Chat</a>' +
      '<span class="le-topbar-gap"></span>' + (opts.workflow ? '' : '<div class="le-chips">' + chips + '</div>') + '</div>' +
      // A workflow's page has its own tabs, not the agent's.
      (opts.workflow ? '' : '<nav class="le-tabs" aria-label="Agent sections">' + tabs + '</nav>') + '</div>';
  }

  function setTab(tab) {
    var links = document.querySelectorAll('.le-tab');
    for (var i = 0; i < links.length; i++) links[i].setAttribute('aria-selected', String(links[i].getAttribute('data-tab') === tab));
    if (tab === 'setup') params.delete('tab'); else params.set('tab', tab);
    renderList();
  }

  // Updates one tab's count badge in place (e.g. after an install).
  function setCount(tab, n) {
    var link = document.querySelector('.le-tab[data-tab="' + tab + '"]');
    if (!link) return;
    var badge = link.querySelector('.le-count');
    if (!badge) { badge = document.createElement('span'); badge.className = 'le-count'; link.appendChild(badge); }
    badge.textContent = String(n);
  }

  function setActive(name) {
    activeAgent = name;
    // Going to an agent opens it, folding the one opened by hand, and aligns
    // the active space when the user opened a direct agent link.
    openAgent = null;
    if (!manualSpacePick && agents.length) {
      var curAg = agents.filter(function (x) { return x.name === name; })[0];
      if (curAg && (curAg.space || 'default') !== activeSpace) {
        setSpace(curAg.space || 'default', { silent: true });
        return;
      }
    }
    renderList();
  }

  // After the agent's name for people changes: the sidebar and the
  // header show it, with the id beside it, or the id alone when cleared.
  function setDisplayName(name, displayName) {
    agents.forEach(function (a) { if (a.name === name) { if (displayName) a.displayName = displayName; else delete a.displayName; } });
    renderList();
    var title = document.querySelector('[data-le-head-name]');
    var id = document.querySelector('[data-le-head-id]');
    if (title) title.textContent = displayName || name;
    if (id) id.hidden = !displayName;
  }

  /** An agent's name for people: its display name, or its id. */
  function displayNameOf(name) {
    var a = agents.filter(function (x) { return x.name === name; })[0];
    return (a && a.displayName) || name;
  }

  var section = params.get('section');
  var foot = page === 'config'
    ? (section === 'abilities' || section === 'packs' || section === 'gateways' || section === 'apps' ? 'apps' : section === 'settings' ? 'settings' : 'models')
    : page === 'interview' || page === 'workflows' || page === 'schedules' || page === 'audit' || page === 'policies' || page === 'channels' || page === 'keys' ? page : '';
  // The section this page is in, whose column shows beside the sections.
  var sidebar = document.querySelector('.le-sidebar');
  // An agent's own pages (and its workflows) are marked in the agent tree
  // itself, so the rows above it are lit only for their own pages.
  var section0 = page === 'goals' ? 'goals'
    : page === 'radar' || page === 'interview' ? 'radar'
    : page === 'agents' && params.get('view') === 'hire' ? 'hire'
    : page === 'agents' ? 'agents'
    : page === 'agent-config' || page === 'chat' ? ''
    : page === 'workflows' || page === 'workflows-overview' ? 'workflows'
    : page === 'schedules' ? 'schedules'
    : page === 'context' ? 'context'
    : page === 'config' ? (section === 'settings' ? 'settings' : section === 'abilities' || section === 'packs' || section === 'gateways' || section === 'apps' ? 'apps' : 'models')
    : page === 'audit' ? 'audit'
    : page === 'policies' ? 'policies'
    : page === 'channels' ? 'channels'
    : page === 'keys' ? 'keys'
    : page === 'inbox' ? 'inbox'
    : page === 'home' ? 'home'
    : '';
  // Govern & configure: folded, open on one of its pages or when opened
  // by hand (remembered in this browser).
  var MORE_KEY = 'loopengine.menu-more';
  var railBottom = document.getElementById('leRailBottom');
  var moreBtn = document.getElementById('leMoreBtn');
  function setMore(on) {
    if (!railBottom || !moreBtn) return;
    railBottom.classList.toggle('is-open', on);
    moreBtn.setAttribute('aria-expanded', String(on));
  }
  var moreSaved = false;
  try { moreSaved = localStorage.getItem(MORE_KEY) === '1'; } catch (e) {}
  setMore(moreSaved || ['policies', 'audit', 'models', 'keys', 'apps', 'channels', 'settings'].indexOf(section0) !== -1);
  if (moreBtn) moreBtn.addEventListener('click', function () {
    var on = !railBottom.classList.contains('is-open');
    setMore(on);
    try { if (on) localStorage.setItem(MORE_KEY, '1'); else localStorage.removeItem(MORE_KEY); } catch (e) {}
  });
  var railItems = document.querySelectorAll('[data-le-section]');
  for (var ri = 0; ri < railItems.length; ri++) {
    if (railItems[ri].getAttribute('data-le-section') === section0) railItems[ri].classList.add('is-current');
  }
  // The current section's list, open under it; the rest stay folded.
  var subs = document.querySelectorAll('[data-le-pane]');
  for (var pi = 0; pi < subs.length; pi++) subs[pi].classList.toggle('is-shown', subs[pi].getAttribute('data-le-pane') === section0);
  var rows = document.querySelectorAll('[data-le-row]');
  for (var ro = 0; ro < rows.length; ro++) rows[ro].classList.toggle('is-current', rows[ro].getAttribute('data-le-row') === section0);
  // Collapsed to icons, or not: remembered in this browser.
  var COLLAPSED_KEY = 'loopengine.menu-collapsed';
  function setCollapsed(on) {
    if (!sidebar) return;
    sidebar.classList.toggle('is-collapsed', on);
    var btn = document.getElementById('leCollapseBtn');
    if (btn) { btn.setAttribute('aria-label', on ? 'Expand the menu' : 'Collapse the menu'); btn.title = on ? 'Expand the menu' : 'Collapse the menu'; btn.setAttribute('aria-expanded', String(!on)); }
  }
  var collapsedSaved = false;
  try { collapsedSaved = localStorage.getItem(COLLAPSED_KEY) === '1'; } catch (e) {}
  setCollapsed(collapsedSaved);
  var collapseBtn = document.getElementById('leCollapseBtn');
  if (collapseBtn) collapseBtn.addEventListener('click', function () {
    var on = !sidebar.classList.contains('is-collapsed');
    setCollapsed(on);
    try { if (on) localStorage.setItem(COLLAPSED_KEY, '1'); else localStorage.removeItem(COLLAPSED_KEY); } catch (e) {}
  });
  var currentHead = section0 && document.querySelector('[data-le-nav-head="' + section0 + '"]');
  if (currentHead) currentHead.setAttribute('aria-current', 'page');
  var footLinks = document.querySelectorAll('[data-le-nav]');
  for (var i = 0; i < footLinks.length; i++) {
    if (footLinks[i].getAttribute('data-le-nav') === foot) footLinks[i].setAttribute('aria-current', 'page');
  }

  // Who is signed in, at the foot of the sections: a round badge with
  // their initial, and on pointing, the email and a link back to the
  // dashboard when a hosting router signs requests, otherwise how this
  // server is protected.
  var who = document.getElementById('leWho');
  if (who) {
    settings
      .then(function (s) {
        if (!s || !s.signIn) return;
        var si = s.signIn;
        var card, initial;
        if (si.mode === 'hosted') {
          var roleName = si.role && si.role !== 'owner' ? si.role.charAt(0).toUpperCase() + si.role.slice(1) : '';
          initial = (si.email || '?').charAt(0).toUpperCase();
          var dashUrl = typeof si.dashboardUrl === 'string' && (si.dashboardUrl.indexOf('https://') === 0 || si.dashboardUrl.indexOf('http://') === 0) ? si.dashboardUrl : '';
          card = '<span class="le-who-name">' + esc(si.email || 'Signed in') + (roleName ? ' (' + esc(roleName) + ')' : '') + '</span>' +
            (dashUrl ? '<a href="' + esc(dashUrl) + '">Dashboard</a>' : '');
        } else {
          initial = '?';
          card = '<span class="le-who-name">' + (si.mode === 'basic' ? 'Signed in with Basic Auth' : 'No sign-in configured') + '</span>';
        }
        who.innerHTML = '<button type="button" class="le-who-badge" aria-label="Account">' + esc(initial) + '</button><span class="le-who-card">' + card + '</span>';
        who.hidden = false;
      })
      .catch(function () {});
  }

  document.addEventListener('click', function (ev) {
    if (!app) return;
    if (ev.target.closest('[data-le-menu]')) { app.classList.toggle('nav-open'); return; }
    if (app.classList.contains('nav-open') && !ev.target.closest('.le-sidebar')) app.classList.remove('nav-open');
  });

  // A model dropdown for a form with select[name=provider] and
  // input[name=modelName] (New agent, and an agent's Model form): the
  // provider's models from GET /config/models/:provider/models, reloaded
  // when the provider changes. The text input is still what the form
  // submits; it shows for "Other", which is all the dropdown offers when
  // a provider has no models to list. A short or empty list says why
  // (no key saved, provider down) under it. Safe to call more than once
  // for the same form.
  var OTHER_MODEL = '__other__';
  function wireModelPicker(form) {
    var providerSelect = form.querySelector('select[name="provider"]');
    var input = form.querySelector('input[name="modelName"]');
    if (!providerSelect || !input || input.getAttribute('data-le-model-picker')) return;
    input.setAttribute('data-le-model-picker', '1');
    var select = document.createElement('select');
    select.setAttribute('aria-label', 'Model name');
    var note = document.createElement('span');
    note.className = 'hint';
    note.style.display = 'none';
    input.parentNode.insertBefore(select, input);
    input.parentNode.insertBefore(note, input.nextSibling);
    var request = 0;

    function showInput(show) { input.style.display = show ? '' : 'none'; }
    function showNote(message) {
      note.textContent = message || '';
      note.style.display = message ? '' : 'none';
    }

    select.addEventListener('change', function () {
      if (select.value === OTHER_MODEL) {
        input.value = '';
        showInput(true);
        input.focus();
      } else {
        input.value = select.value;
        showInput(false);
      }
    });

    function load() {
      var provider = providerSelect.value;
      var current = input.value.trim();
      var mine = ++request;
      select.innerHTML = '<option>Loading models&hellip;</option>';
      select.disabled = true;
      showNote('');
      showInput(false);
      fetch('/config/models/' + encodeURIComponent(provider) + '/models')
        .then(function (r) { return r.json(); })
        .then(function (data) {
          if (mine !== request) return;
          var models = data.models || [];
          showNote(data.error);
          // Only Anthropic has a default model (see agents' model config).
          var options = provider === 'anthropic' ? '<option value="">(provider default)</option>' : '';
          if (current && models.indexOf(current) === -1) options += '<option value="' + esc(current) + '">' + esc(current) + '</option>';
          options += models.map(function (m) { return '<option value="' + esc(m) + '">' + esc(m) + '</option>'; }).join('');
          options += '<option value="' + OTHER_MODEL + '">Other&hellip;</option>';
          select.innerHTML = options;
          select.disabled = false;
          if (current || provider === 'anthropic' || models.length) {
            select.value = current || (provider === 'anthropic' ? '' : models[0]);
            input.value = select.value;
          } else {
            // Nothing listed: "Other" with the name box open.
            select.value = OTHER_MODEL;
            showInput(true);
          }
        })
        .catch(function (err) {
          if (mine !== request) return;
          select.innerHTML = '<option value="' + OTHER_MODEL + '">Other&hellip;</option>';
          select.disabled = false;
          showInput(true);
          showNote('Could not list models: ' + err.message);
        });
    }

    providerSelect.addEventListener('change', function () { input.value = ''; load(); });
    // form.reset() (after New agent creates one) puts the provider and
    // the hidden model name back to their defaults, but not this
    // dropdown's options; reload once the reset has happened.
    form.addEventListener('reset', function () { setTimeout(load, 0); });
    load();
  }

  // Which model providers have a key saved, from GET /config/models:
  // {provider: true/false}, or null when that can't be read.
  function loadProviderKeys() {
    return fetch('/config/models')
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data) return null;
        var keys = {};
        data.providers.forEach(function (p) { keys[p.provider] = p.configured; });
        return keys;
      })
      .catch(function () { return null; });
  }

  // Lets a form's select[name=provider] choose only providers with a key
  // saved, since an agent on one without a key can't answer. The rest stay
  // listed, disabled and marked "(no key)", with a note under the select
  // linking to the Models page. keepProvider (an agent's current provider)
  // stays selectable without a key, so its other settings can still be
  // saved. Moves a disabled choice to the first provider with a key and
  // fires change, so the model dropdown follows. Returns that first
  // provider with a key, or null when there's none.
  function applyProviderKeys(form, keys, keepProvider) {
    var select = form.querySelector('select[name="provider"]');
    if (!select || !keys) return null;
    var note = form.querySelector('[data-le-provider-note]');
    if (!note) {
      note = document.createElement('p');
      note.className = 'hint';
      note.style.margin = '0';
      note.setAttribute('data-le-provider-note', '');
      var label = select.closest('label') || select;
      label.parentNode.insertBefore(note, label.nextSibling);
    }
    var firstWithKey = null;
    var withoutKey = 0;
    Array.prototype.forEach.call(select.options, function (option) {
      var hasKey = Boolean(keys[option.value]);
      option.disabled = !hasKey && option.value !== keepProvider;
      option.textContent = hasKey ? option.value : option.value + ' (no key)';
      if (hasKey && !firstWithKey) firstWithKey = option.value;
      if (!hasKey) withoutKey++;
    });
    var modelsLink = '<a href="/config?section=models">Models page</a>';
    note.innerHTML = firstWithKey
      ? 'Add a key on the ' + modelsLink + ' to use more providers.'
      : 'No model provider has a key yet. Add one on the ' + modelsLink + ' to choose a model.';
    note.style.display = withoutKey ? '' : 'none';
    var chosen = select.options[select.selectedIndex];
    if (firstWithKey && chosen && chosen.disabled) {
      select.value = firstWithKey;
      var input = form.querySelector('input[name="modelName"]');
      if (input) input.value = '';
      select.dispatchEvent(new Event('change'));
    }
    return firstWithKey;
  }

  // ---- Abilities: where one came from, and what it can do ----
  // Used by the Abilities page and each agent's Apps tab.

  var DECISION_LABELS = { allow: 'Allow', ask: 'Ask me', deny: 'Never' };

  function decisionPill(decision) {
    return decision ? '<span class="le-pill ' + decision + '">' + DECISION_LABELS[decision] + '</span>' : '<span class="hint">No rule</span>';
  }

  // Official (@loopengine-co), Public (other npm), Private or App (a
  // connected app's MCP server), with where it came from on hover.
  var ORIGIN_LABELS = { official: 'Official', public: 'Public', private: 'Private', app: 'App' };
  function abilityOriginBadge(origin) {
    if (!origin) return '';
    return '<span class="le-pill ' + (origin.kind === 'private' || origin.kind === 'app' ? 'accent' : '') + '" title="' + esc(origin.label) + '">' +
      (ORIGIN_LABELS[origin.kind] || 'Public') + '</span> <span class="hint">' + esc(origin.label) + '</span>';
  }





  // What an ability can do: its tools (what each one does and its
  // permission: this agent's own when it's installed, else the one it
  // ships with), skills and settings.
  function renderAbilityDetails(d) {
    // A pack's sandbox on hiring: "starts" (its default), "can" (a setting
    // away), or nothing (core/ability-details.ts sandboxAtHire).
    function packSandboxAtHire(pack) {
      if (pack.sandboxSetting) {
        var field = (pack.configFields || []).filter(function (f) { return f.key === pack.sandboxSetting.key; })[0];
        return String(field && field.default !== undefined ? field.default : '') === pack.sandboxSetting.value ? 'starts' : 'can';
      }
      return pack.sandbox ? 'starts' : '';
    }
    var tools = d.tools || [];
    var workflows = (d.skills || []).filter(function (s) { return s.workflow; });
    var skills = (d.skills || []).filter(function (s) { return !s.workflow; });
    var settings = d.settings || [];
    var pack = d.pack || null;
    var packFeatures = pack ? pack.features || [] : [];
    var hooks = d.hooks || [];
    var base = function (path) { var parts = String(path).split('/'); return parts[parts.length - 1].replace(/[.]ts$/, ''); };
    // At the top: how many tools, by permission, skills and settings.
    var counts = {};
    tools.forEach(function (t) {
      var decision = d.agent ? t.agentDecision : t.decision;
      if (decision) counts[decision] = (counts[decision] || 0) + 1;
    });
    var chips = '<span class="ad-chip strong">' + tools.length + (tools.length === 1 ? ' tool' : ' tools') + '</span>' +
      ['allow', 'ask', 'deny'].filter(function (k) { return counts[k]; }).map(function (k) { return '<span class="ad-chip ' + k + '">' + counts[k] + ' ' + DECISION_LABELS[k] + '</span>'; }).join('') +
      (workflows.length ? '<span class="ad-chip">' + workflows.length + (workflows.length === 1 ? ' workflow' : ' workflows') + '</span>' : '') +
      '<span class="ad-chip">' + skills.length + (skills.length === 1 ? ' skill' : ' skills') + '</span>' +
      (settings.length ? '<span class="ad-chip">' + settings.length + (settings.length === 1 ? ' setting' : ' settings') + '</span>' : '') +
      (pack ? '<span class="ad-chip strong">Pack</span>' + (packSandboxAtHire(pack) === 'starts' ? '<span class="ad-chip ask" title="Starts on a sandbox store: no real money moves until its settings connect a real store">Starts in sandbox mode</span>' : packSandboxAtHire(pack) === 'can' ? '<span class="ad-chip" title="A setting switches it to sandbox data for trying it out">Can start in sandbox mode</span>' : '') + '<span class="ad-chip">' + packFeatures.length + (packFeatures.length === 1 ? ' feature' : ' features') + '</span>' : '') +
      (hooks.length ? '<span class="ad-chip">' + hooks.length + (hooks.length === 1 ? ' guard' : ' guards') + '</span>' : '');
    var row = function (name, desc, right) {
      return '<div class="ad-row"><div class="ad-row-head"><code class="ad-name">' + esc(name) + '</code>' + (right || '') + '</div>' +
        (desc ? '<p class="ad-desc">' + esc(desc) + '</p>' : '') + '</div>';
    };
    var toolRows = tools.map(function (t) {
      var permission = d.agent
        ? decisionPill(t.agentDecision) + (t.decision && t.decision !== t.agentDecision ? '<span class="ad-ships">ships as ' + DECISION_LABELS[t.decision] + '</span>' : '')
        : decisionPill(t.decision);
      return row(t.name, t.description || '', '<span class="ad-perm">' + permission + '</span>');
    }).join('');
    var description = String(d.description || '').replace(/^A loopengine ability: */i, '');
    return '<div class="ability-details">' +
      '<div class="ad-head"><div class="ad-title">What <code>' + esc(d.name) + '</code>' + (d.version ? ' <span class="ad-ver">v' + esc(d.version) + '</span>' : '') + ' can do</div>' +
        '<div class="ad-chips">' + chips + '</div>' +
        (description ? '<p class="ad-about">' + esc(description.charAt(0).toUpperCase() + description.slice(1)) + '</p>' : '') + '</div>' +
      '<div class="ad-sec"><div class="ad-k"><span>Tools</span><span>' + (d.agent ? 'Permission in ' + esc(d.agent) : 'Permission it ships with') + '</span></div>' +
        (tools.length ? '<div class="ad-list">' + toolRows + '</div>' : '<p class="ad-none">No tools.</p>') + '</div>' +
      (workflows.length ? '<div class="ad-sec"><div class="ad-k"><span>Workflows</span></div><div class="ad-list">' + workflows.map(function (s) { return row(s.title || s.name, s.description || ''); }).join('') + '</div></div>' : '') +
      (skills.length ? '<div class="ad-sec"><div class="ad-k"><span>Skills</span></div><div class="ad-list">' + skills.map(function (s) { return row(s.name, s.description || ''); }).join('') + '</div></div>' : '') +
      (settings.length ? '<div class="ad-sec"><div class="ad-k"><span>Settings it needs</span></div><div class="ad-list">' + settings.map(function (s) { return row(s.name, s.description || ''); }).join('') + '</div></div>' : '') +
      (pack ? packDetailsHtml(pack, packFeatures, base) : '') +
      (hooks.length ? '<div class="ad-sec"><div class="ad-k"><span>Guards</span><span>Checks run before or after its tools</span></div><div class="ad-list">' + hooks.map(function (h) { return row(base(h), ''); }).join('') + '</div></div>' : '') +
      '</div>';
  }

  // A Pack's features (each with what it brings, and whether it starts
  // on) and its settings (never secrets: those are env settings, above).
  function packDetailsHtml(pack, features, base) {
    var da = pack.defaultAgent;
    var defaultAgentHtml = da && (da.displayName || da.name)
      ? '<div class="ad-sec"><div class="ad-k"><span>Default agent</span><span>Used when launching a new agent from this pack</span></div><div class="ad-list"><div class="ad-row"><div class="ad-row-head"><span class="ad-name">' + esc(da.displayName || da.name) + '</span>' + (da.name ? '<span class="ad-ships"><code>' + esc(da.name) + '</code></span>' : '') + '</div>' + (da.systemPrompt ? '<p class="ad-desc">' + esc(da.systemPrompt.length > 180 ? da.systemPrompt.slice(0, 179) + String.fromCharCode(8230) : da.systemPrompt) + '</p>' : '') + '</div></div></div>'
      : '';
    var featureRows = features.map(function (f) {
      var brings = [];
      if (f.tools && f.tools.length) brings.push(f.tools.length + (f.tools.length === 1 ? ' tool: ' : ' tools: ') + f.tools.map(base).join(', '));
      if (f.hooks && f.hooks.length) brings.push(f.hooks.length + (f.hooks.length === 1 ? ' guard: ' : ' guards: ') + f.hooks.map(base).join(', '));
      if (f.workflows && f.workflows.length) brings.push(f.workflows.length + (f.workflows.length === 1 ? ' workflow: ' : ' workflows: ') + f.workflows.map(function (t) { return t.title; }).join(', '));
      if (f.skills && f.skills.length) brings.push(f.skills.length + (f.skills.length === 1 ? ' skill: ' : ' skills: ') + f.skills.map(base).join(', '));
      return '<div class="ad-row"><div class="ad-row-head"><span class="ad-name">' + esc(f.title) + '</span><span class="ad-perm"><span class="ad-chip">' + (f.defaultEnabled ? 'On by default' : 'Off by default') + '</span></span></div>' +
        (f.description ? '<p class="ad-desc">' + esc(f.description) + '</p>' : '') +
        (brings.length ? '<p class="ad-desc">' + esc(brings.join(' ' + String.fromCharCode(183) + ' ')) + '</p>' : '') + '</div>';
    }).join('');
    var fields = (pack.configFields || []).slice();
    features.forEach(function (f) { (f.configFields || []).forEach(function (c) { if (!fields.some(function (x) { return x.key === c.key; })) fields.push(c); }); });
    var fieldRows = fields.map(function (c) {
      var about = [c.type === 'select' ? 'one of ' + (c.options || []).join(', ') : c.type];
      if (c.default !== undefined) about.push('default ' + String(c.default));
      if (c.required) about.push('required');
      return '<div class="ad-row"><div class="ad-row-head"><span class="ad-name">' + esc(c.label) + '</span><span class="ad-ships">' + esc(about.join(', ')) + '</span></div>' +
        (c.description ? '<p class="ad-desc">' + esc(c.description) + '</p>' : '') + '</div>';
    }).join('');
    return defaultAgentHtml +
      '<div class="ad-sec"><div class="ad-k"><span>Features</span><span>Chosen when it' + String.fromCharCode(8217) + 's added; Configure changes them</span></div><div class="ad-list">' + featureRows + '</div></div>' +
      (fields.length ? '<div class="ad-sec"><div class="ad-k"><span>Pack settings</span></div><div class="ad-list">' + fieldRows + '</div></div>' : '');
  }

  // Opens (or closes) an ability's details in a row right under its own.
  // Under the button's table row, or at the end of its card
  // ([data-details-host]).
  function toggleAbilityDetails(btn) {
    var tr = btn.closest('tr');
    var host = tr ? null : btn.closest('[data-details-host]');
    if (!tr && !host) return;
    var next = tr ? tr.nextElementSibling : host.querySelector('.ability-details-row');
    if (next && next.classList.contains('ability-details-row')) {
      next.remove();
      btn.textContent = 'Details';
      btn.classList.remove('is-open');
      return;
    }
    var reading = '<div class="ability-details"><p class="hint" style="margin:0">Reading what it can do' + String.fromCharCode(8230) + '</p></div>';
    var row = document.createElement(tr ? 'tr' : 'div');
    row.className = 'ability-details-row';
    if (tr) {
      row.innerHTML = '<td colspan="' + tr.children.length + '">' + reading + '</td>';
      tr.parentNode.insertBefore(row, tr.nextSibling);
    } else {
      row.innerHTML = '<div>' + reading + '</div>';
      host.appendChild(row);
    }
    btn.textContent = 'Hide details';
    btn.classList.add('is-open');
    var agent = btn.dataset.agent;
    fetch('/abilities/details?spec=' + encodeURIComponent(btn.dataset.spec) + (agent ? '&agent=' + encodeURIComponent(agent) : ''))
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) {
        row.firstChild.innerHTML = r.ok ? renderAbilityDetails(r.body) : '<div class="ability-details"><p class="error" style="margin:0">Could not read it: ' + esc(r.body.error || 'unknown error') + '</p></div>';
      })
      .catch(function (err) { row.firstChild.innerHTML = '<div class="ability-details"><p class="error" style="margin:0">Could not read it: ' + esc(err.message) + '</p></div>'; });
  }


  // Theme: System (follows the computer), Light or Dark, kept in this
  // browser. The rail's button goes round the three; Settings has them too.
  var THEME_ICONS = {
    system: '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/></svg>',
    light: '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    dark: '<svg class="le-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>'
  };
  var THEME_NAMES = { system: 'System', light: 'Light', dark: 'Dark' };
  function getTheme() {
    try { var t = localStorage.getItem('loopengine.theme'); return t === 'light' || t === 'dark' ? t : 'system'; } catch (e) { return 'system'; }
  }
  function setTheme(t) {
    try { if (t === 'system') localStorage.removeItem('loopengine.theme'); else localStorage.setItem('loopengine.theme', t); } catch (e) {}
    if (t === 'system') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', t);
    drawThemeButton();
    document.dispatchEvent(new CustomEvent('le-theme', { detail: t }));
  }
  function drawThemeButton() {
    var btn = document.getElementById('leThemeBtn');
    if (!btn) return;
    var t = getTheme();
    btn.innerHTML = THEME_ICONS[t] + '<span class="le-label">Theme: ' + THEME_NAMES[t] + '</span>';
    btn.title = 'Theme: ' + THEME_NAMES[t] + ' (click to change)';
  }
  var themeBtn = document.getElementById('leThemeBtn');
  if (themeBtn) {
    drawThemeButton();
    themeBtn.addEventListener('click', function () {
      var order = ['system', 'light', 'dark'];
      setTheme(order[(order.indexOf(getTheme()) + 1) % order.length]);
    });
  }

  function safeWebUrl(u) {
    if (!u || typeof u !== 'string') return '';
    var s = u.trim(), lo = s.toLowerCase();
    return (lo.indexOf('https://') === 0 || lo.indexOf('http://') === 0 || (s.charAt(0) === '/' && s.charAt(1) !== '/')) ? s : '';
  }
  function ago(iso) {
    var t = typeof iso === 'number' ? iso : Date.parse(iso);
    if (!isFinite(t)) return '';
    var s = Math.max(0, Math.floor((Date.now() - t) / 1000));
    if (s < 60) return 'just now';
    var m = Math.floor(s / 60);
    if (m < 60) return m + 'm ago';
    var h = Math.floor(m / 60);
    if (h < 24) return h + 'h ago';
    var d = Math.floor(h / 24);
    return d + 'd ago';
  }

  window.leShell = { getTheme: getTheme, setTheme: setTheme, space: getSpace, spaceName: getSpaceName, spaces: getSpaces, spacesReady: spacesReady, setSpace: setSpace, setAgentSpaceLocal: setAgentSpaceLocal, adminNote: adminNote, loadError: function () { return loadError; }, ready: ready, settings: function () { return settings; }, getJson: getJson, reloadAgents: loadAgents, reloadGoals: reloadGoals, showSafeMode: showSafeMode, reloadJobs: reloadJobs, reloadWorkflows: reloadWorkflows, reloadInboxCount: reloadInboxCount, renderHead: renderHead, setTab: setTab, setActive: setActive, setDisplayName: setDisplayName, displayNameOf: displayNameOf, esc: esc, safeWebUrl: safeWebUrl, ago: ago, tabHref: tabHref, envCountHtml: envCountHtml, setCount: setCount, wireModelPicker: wireModelPicker, loadProviderKeys: loadProviderKeys, applyProviderKeys: applyProviderKeys, abilityOriginBadge: abilityOriginBadge, toggleAbilityDetails: toggleAbilityDetails };
})();
${buildAgentDialogBody}
</script>`
