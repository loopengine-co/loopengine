// The console's Context page (/context): a space's scope, the way its
// agents should see it.
//
// - What agents should know: five rows that open on a click. About (the
//   space's profile), Rules for every job, Memory (shared facts), Apps
//   (which connected apps are in scope, and what agents may read and
//   change with each) and Documents.
// - Jobs: the recurring work, each opened as its own page (?job=<id>) with
//   its steps, any questions about them, and rows of optional detail that
//   open on a click: apps and tools, rules, when to ask a person, real
//   examples, documents. Ready to automate names the most ready job.
// - Suggested jobs: drafts Context Builder made from emails a person
//   pasted; nothing is added until someone says so. Still not sure? The
//   interview (/interview) suggests a first agent.
//
// The box beside a job says who does it and, for a new agent, on which
// model: the person's choice, else the one Context Builder suggests.
//
// Build an agent starts from a job: its steps, rules and hand-offs become
// the instructions, its apps the tools offered, its examples the first
// tests (web/build-agent-dialog.ts, POST /agents/build with jobId).
//
// Its data is /context/scope and /context/jobs (web/http/context-routes.ts).
// Like the other console pages, its inline script avoids backslashes and
// template placeholders, since it lives inside a template literal.
import { devUiCss, themeHeadHtml } from './dev-ui-styles.js'
import { consoleShellScript, consoleSidebarHtml } from './console-shell.js'

export const contextPageHtml: string = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Context</title>
${themeHeadHtml}<style>${devUiCss}
  .cx { max-width: 1040px; display: grid; gap: 36px; }
  .cx [hidden] { display: none !important; }
  .cx-group { display: grid; gap: 14px; }
  .cx-group-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; }
  .cx-group-head > div { flex: 1 1 320px; display: grid; gap: 3px; }
  .cx-group-head h2 { margin: 0; font-size: 20px; font-weight: 650; letter-spacing: -0.01em; }
  .cx-group-sub { margin: 0; font-size: 14px; color: var(--ink-muted); }
  .cx-uses { margin: 0; font-size: 13px; color: var(--ink-muted); }
  /* What agents should know: one row per part, opened on a click */
  .cx-parts { border: 1px solid var(--line); border-radius: 12px; background: var(--bg); }
  .cx-part { scroll-margin-top: 16px; }
  .cx-part + .cx-part { border-top: 1px solid var(--line); }
  .cx-part-row { display: flex; align-items: center; gap: 12px; padding-right: 16px; }
  .cx-part-row > .cx-link { flex: none; white-space: nowrap; padding: 6px 0; }
  .cx-part-toggle { flex: 1 1 auto; min-width: 0; display: grid; grid-template-columns: 18px 150px minmax(0, 1fr); align-items: center; gap: 12px; padding: 15px 0 15px 16px; border: 0; border-radius: 12px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .cx-part-toggle:hover .cx-part-name { color: var(--accent-ink); }
  .cx-part-toggle[disabled] { cursor: default; }
  .cx-part-toggle[disabled]:hover .cx-part-name { color: inherit; }
  .cx-part-mark { width: 18px; height: 18px; box-sizing: border-box; border-radius: 50%; border: 1.5px dashed var(--ink-faint); display: grid; place-items: center; font-size: 11px; font-weight: 700; line-height: 1; }
  .cx-part-mark.on { border: 0; background: var(--good-soft); color: var(--good); }
  .cx-part-mark.warn { border: 0; background: var(--warn-soft); color: var(--warn); }
  .cx-part-name { font-size: 15px; font-weight: 600; }
  .cx-part-count { color: var(--ink-muted); font-weight: 500; font-size: 13px; margin-left: 4px; }
  .cx-part-text { color: var(--ink-muted); font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cx-part-chev { flex: none; width: 8px; height: 8px; border-right: 1.5px solid var(--ink-muted); border-bottom: 1.5px solid var(--ink-muted); transform: rotate(45deg) translate(-2px, -2px); }
  .open > .cx-part-row .cx-part-chev { transform: rotate(225deg) translate(-2px, -2px); }
  .cx-part-body { display: grid; gap: 12px; padding: 0 16px 18px 46px; }
  .cx-sec { display: grid; gap: 12px; }
  .cx-sec + .cx-sec { border-top: 1px solid var(--line); padding-top: 20px; }
  .cx-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 12px; }
  .cx-head h2 { margin: 0; font-size: 17px; font-weight: 650; }
  .cx-gap { flex: 1 1 auto; }
  .cx-lead { margin: 0; color: var(--ink-muted); font-size: 13.5px; max-width: 760px; }
  .cx-msrc { font-size: 12.5px; color: var(--ink-faint); }
  .cx-link { font-size: 13px; color: var(--accent-ink); background: none; border: 0; padding: 0; cursor: pointer; text-decoration: none; font-weight: 500; }
  .cx-link:hover { text-decoration: underline; text-underline-offset: 3px; }
  .cx-link.muted { color: var(--ink-muted); }
  .cx-link.danger { color: var(--bad); }
  .cx-btn { display: inline-flex; align-items: center; height: 32px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 13px; font-weight: 500; text-decoration: none; cursor: pointer; }
  .cx-btn:hover { background: var(--surface); }
  .cx-btn.primary { background: var(--accent-ink); border-color: var(--accent-ink); color: var(--on-accent); font-weight: 600; }
  .cx-btn.primary:hover { opacity: .9; }
  .cx-btn[disabled] { opacity: .55; cursor: not-allowed; }
  .cx-chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 9px; border-radius: 7px; font-size: 12px; font-weight: 600; background: var(--surface); color: var(--ink-muted); white-space: nowrap; }
  .cx-chip.ok { background: var(--good-soft); color: var(--good); }
  .cx-chip.warn { background: var(--warn-soft); color: var(--warn); }
  .cx-chip.tint { background: var(--accent-soft); color: var(--accent-ink); }
  .cx-chip.plain { font-weight: 500; color: var(--ink); white-space: normal; }
  .cx-chip button { border: 0; background: none; color: inherit; cursor: pointer; padding: 0 0 0 2px; font-size: 13px; line-height: 1; }
  .cx-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--good); flex: none; }
  .cx-dot.warn { background: var(--warn); }
  .cx-banner { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; padding: 12px 16px; border-radius: 12px; border: 1px solid color-mix(in srgb, var(--accent) 30%, var(--line)); background: color-mix(in srgb, var(--accent) 7%, var(--bg)); }
  .cx-banner.bad { border-color: color-mix(in srgb, var(--bad) 30%, var(--line)); background: var(--bad-soft); }
  .cx-title { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
  .cx-title h1 { margin: 0; font-size: 24px; font-weight: 650; letter-spacing: -0.01em; }
  .cx-about { margin: 0; font-size: 15px; max-width: 820px; white-space: pre-wrap; }
  textarea.cx-area { width: 100%; min-height: 90px; font: inherit; font-size: 14px; box-sizing: border-box; }
  .cx-inline { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .cx-inline input, .cx-inline select { flex: 1 1 200px; min-width: 0; }
  .cx-box label { display: grid; gap: 4px; font-size: 12.5px; color: var(--ink-muted); }
  /* Job facts: apps and tools picker */
  .cx-picks { display: grid; gap: 8px; }
  .cx-picks-title { font-size: 13px; font-weight: 600; color: var(--ink); }
  .cx-pick { border: 1px solid var(--line); border-radius: 10px; background: var(--bg); min-width: 0; }
  .cx-pick-head { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; padding: 10px 12px; }
  .cx-pick-head .cx-msrc { margin-left: auto; }
  .cx-box .cx-pick label, .cx-pick label { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 13.5px; color: var(--ink); cursor: pointer; }
  .cx-pick b { font-weight: 600; }
  .cx-pick input[type=checkbox] { flex: none; width: 16px; height: 16px; margin: 0; accent-color: var(--accent); }
  .cx-pick details { border-top: 1px solid var(--line); }
  .cx-pick summary { padding: 8px 12px; font-size: 12.5px; color: var(--ink-muted); cursor: pointer; }
  .cx-pick details[open] summary { padding-bottom: 4px; }
  .cx-tools { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 0 16px; padding: 2px 12px 10px; max-height: 260px; overflow: auto; }
  .cx-box .cx-tools label { padding: 5px 0; font-size: 13px; }
  .cx-tool-name { font-family: var(--font-mono); font-size: 12.5px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cx-tools .cx-chip { flex: none; padding: 0 6px; font-size: 11px; }
  /* Apps */
  .cx-apps { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .cx-app { display: grid; gap: 6px; align-content: start; padding: 14px 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg); min-width: 0; }
  .cx-app.off { border-style: dashed; border-color: color-mix(in srgb, var(--warn) 45%, var(--line)); background: color-mix(in srgb, var(--warn) 5%, var(--bg)); }
  .cx-app-top { display: flex; align-items: center; gap: 8px; }
  .cx-app-top b { font-weight: 600; }
  .cx-app-line { font-size: 13px; color: var(--ink-muted); }
  .cx-app-line b { color: var(--ink); font-weight: 600; }
  .cx-box { display: grid; gap: 10px; padding: 14px 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }
  /* Jobs */
  .cx-list { display: grid; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
  .cx-job { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; padding: 14px 16px; background: var(--bg); color: inherit; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; text-align: left; font: inherit; cursor: pointer; width: 100%; box-sizing: border-box; }
  .cx-job:last-child { border-bottom: 0; }
  .cx-job:hover { background: var(--surface); }
  .cx-job-main { flex: 1 1 300px; display: grid; gap: 3px; min-width: 0; }
  .cx-job-main b { font-weight: 600; }
  .cx-job-state { width: 210px; display: flex; }
  .cx-job-state .cx-chip { white-space: normal; }
  .cx-job-side { width: 110px; font-size: 13px; text-align: right; color: var(--accent-ink); font-weight: 600; }
  .cx-empty { padding: 16px; border: 1.5px dashed var(--line); border-radius: 12px; color: var(--ink-muted); font-size: 13.5px; }
  .cx-help { display: grid; gap: 10px; }
  .cx-help .cx-lead { flex: none; }
  #cx-sec-suggested { margin-top: 14px; }
  /* One job */
  .cx-crumb { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--ink-muted); }
  .cx-jobpage { display: flex; flex-wrap: wrap; gap: 28px; align-items: flex-start; }
  .cx-jobmain { flex: 999 1 560px; min-width: 0; display: grid; gap: 22px; }
  .cx-aside { flex: 1 1 280px; min-width: 0; display: grid; gap: 12px; padding: 18px; border-radius: 14px; background: color-mix(in srgb, var(--accent) 7%, var(--bg)); border: 1px solid color-mix(in srgb, var(--accent) 25%, var(--line)); }
  .cx-aside > b { font-size: 15px; font-weight: 650; }
  .cx-check { display: grid; gap: 6px; font-size: 13px; }
  .cx-check .no { color: var(--ink-faint); }
  .cx-check .no::before { content: "○ "; }
  .cx-model { display: grid; gap: 4px; font-size: 13px; }
  .cx-model-top { display: flex; align-items: baseline; gap: 8px; }
  .cx-model-top > span { min-width: 0; overflow-wrap: anywhere; }
  .cx-model select { width: 100%; }
  .cx-sync { margin: 0; font-size: 13px; line-height: 1.45; color: var(--ink-muted); }
  .cx-sync.warn { color: var(--warn); font-weight: 600; }
  .cx-turns { margin: 0; padding: 0; list-style: none; display: grid; gap: 8px; font-size: 13.5px; }
  .cx-turns li { display: flex; align-items: baseline; gap: 8px; color: var(--ink-muted); }
  .cx-turns li.now { color: var(--ink); font-weight: 600; }
  .cx-turns li > span { flex: none; width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; font-size: 12px; font-weight: 600; background: var(--surface); }
  .cx-turns li.now > span { background: var(--accent-ink); color: var(--on-accent); }
  .cx-facts { display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: center; }
  .cx-steps { margin: 0; padding: 0 0 0 22px; display: grid; gap: 6px; }
  .cx-rows { display: grid; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
  .cx-rowi { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 10px 14px; border-bottom: 1px solid var(--line); }
  .cx-rowi:last-child { border-bottom: 0; }
  .cx-rowi > span:first-child { flex: 1 1 300px; min-width: 0; }
  .cx-examples { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  .cx-ex { display: grid; gap: 6px; align-content: start; padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; font-size: 13px; }
  .cx-ex .cx-msrc { font-size: 12px; }
  .cx-ex p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  .cx-draft { display: grid; gap: 10px; padding: 14px 16px; border-radius: 12px; border: 1px dashed color-mix(in srgb, var(--accent) 45%, var(--line)); background: color-mix(in srgb, var(--accent) 5%, var(--bg)); }
  .cx-draft-by { font-size: 12px; font-weight: 600; color: var(--accent-ink); }
  .cx-q { display: grid; gap: 8px; padding: 14px 16px; border: 1px solid var(--line); border-radius: 12px; }
  .cx-q b { font-weight: 600; }
  .cx-who-list { display: grid; gap: 8px; }
  .cx-who { display: grid; gap: 6px; padding: 12px 14px; border-radius: 10px; border: 1px solid var(--line); background: var(--bg); cursor: pointer; font-size: 13px; }
  .cx-who.on { border: 1.5px solid var(--accent-ink); }
  .cx-who-top { display: flex; align-items: center; gap: 8px; }
  .cx-who-top b { font-weight: 600; }
  .cx-who select { width: 100%; }
  .cx-btn.dashed { border-style: dashed; color: var(--ink-muted); }
  .cx-banner.added { border-color: color-mix(in srgb, #8b5cf6 30%, var(--line)); background: color-mix(in srgb, #8b5cf6 7%, var(--bg)); }
  .cx-doc-preview { padding: 12px 14px; border-bottom: 1px solid var(--line); background: var(--surface); }
  .cx-doc-preview:last-child { border-bottom: 0; }
  .cx-doc-preview pre { margin: 0; max-height: 280px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12.5px; line-height: 1.5; font-family: var(--mono, ui-monospace, monospace); }
  @media (max-width: 760px) {
    .cx-apps, .cx-examples { grid-template-columns: minmax(0, 1fr); }
    .cx-part-toggle { grid-template-columns: 18px minmax(0, 1fr); gap: 2px 12px; }
    .cx-part-text { grid-column: 2; }
    .cx-part-body { padding-left: 16px; }
    .cx-job-state { width: auto; flex: 1 1 auto; }
    .cx-job-side { width: auto; }
  }
</style>
</head>
<body data-le-page="context">
<div class="le-app">
${consoleSidebarHtml}
<main class="le-main">
  <header class="le-topbar">
    <button type="button" class="le-menu-btn" data-le-menu aria-label="Open navigation">&#9776;</button>
    <h1 class="le-topbar-title">Context</h1>
    <span class="le-pill accent" id="cxSpacePill" hidden></span>
    <span class="le-topbar-gap"></span>
    <a class="le-btn-dark" href="/agents?build=1" data-le-build-agent>+ Build an agent</a>
  </header>
  <div class="le-scroll"><div class="le-page">
    <div class="cx" id="cxPage"><p class="hint">Loading&hellip;</p></div>
  </div></div>
</main>
</div>
<input type="file" id="cxDocFile" accept=".pdf,.txt,.md,.markdown" hidden>
${consoleShellScript}
<script>
(function () {
  var esc = window.leShell.esc;
  var page = document.getElementById('cxPage');
  var NL = String.fromCharCode(10);
  var ARROW = ' ' + String.fromCharCode(8594);
  var PER = { day: 'a day', week: 'a week', month: 'a month' };

  var scope = null;       // GET /context/scope
  var banner = null;      // { kind: 'info' | 'bad', text, href?, label? }
  var editing = '';       // the part open for editing: about, rule, addapp, app:<name>, addjob, facts, tools, steps, rule-add, handoff, example, doc
  var openJob = new URLSearchParams(location.search).get('job') || '';
  var pasteOpen = false;
  var busy = false;
  var building = '';        // the job an agent is being created for
  var drafting = '';        // the job whose steps Context Builder is drafting
  var choosing = '';        // the job Context Builder is suggesting a model for
  var stepsFromDraft = false; // editing the drafted steps rather than the job's own
  var justAdded = null;     // { id, reason }: a suggestion just added, for its banner
  var who = {};             // job id -> { mode: 'new' | 'agent', agent }: who should do it
  var viewingDoc = null;    // { id, text } | null: space document open for inline preview
  var opened = {};          // which parts of What agents should know are open
  var memDraft = null;      // { key, content, pinned } | null: preserved on failed Space fact save
  function activeSpace() {
    return (window.leShell && window.leShell.space) ? window.leShell.space() : 'default';
  }
  function spaceLabel() {
    var nm = window.leShell && window.leShell.spaceName ? window.leShell.spaceName() : '';
    return nm || 'This space';
  }
  function updateSpacePill() {
    var pill = document.getElementById('cxSpacePill');
    if (!pill || !window.leShell || !window.leShell.spaceName) return;
    var nm = window.leShell.spaceName();
    var multi = (window.leShell.spaces && window.leShell.spaces().length > 1) || activeSpace() !== 'default' || nm !== 'Default';
    pill.textContent = nm;
    pill.hidden = !multi;
  }
  // Every call carries the space: in the query for a read, in the body for a write.
  function api(method, url, body) {
    var sp = activeSpace();
    var target = method === 'GET' && url.indexOf('space=') === -1 ? url + (url.indexOf('?') >= 0 ? '&' : '?') + 'space=' + encodeURIComponent(sp) : url;
    var payload = body && typeof body === 'object' && body.space === undefined ? Object.assign({}, body, { space: sp }) : body;
    var opts = { method: method, headers: { 'content-type': 'application/json' } };
    if (payload !== undefined && method !== 'GET' && method !== 'DELETE') opts.body = JSON.stringify(payload);
    return fetch(target, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) throw new Error(data.error || ('HTTP ' + r.status));
        return data;
      });
    });
  }
  function fail(err) {
    busy = false;
    drafting = '';
    choosing = '';
    building = '';
    banner = { kind: 'bad', text: err && err.message ? err.message : String(err) };
    render();
    var shown = page.querySelector('.cx-banner');
    if (shown && shown.scrollIntoView) shown.scrollIntoView({ block: 'nearest' });
  }

  // What is being edited: text typed there survives the page being drawn again
  // (a draft arriving, a save that failed) until the editor is closed.
  var drawnForm = '';
  function formKey() {
    var part = editing;
    if (editing.indexOf('own:') === 0) {
      var j = openJob ? jobById(openJob) : null;
      var q = j && j.proposal && j.proposal.questions ? j.proposal.questions[Number(editing.slice(4))] : null;
      part = 'own:' + (q ? q.question : '');
    }
    return [openJob, part, pasteOpen ? 'paste' : ''].join(NL);
  }
  function formFields() {
    return [].filter.call(page.querySelectorAll('input, textarea, select'), function (el) {
      return el.type === 'checkbox' ? el.name : el.type !== 'radio' && el.id && el.id !== 'cxWhoAgent';
    });
  }
  function fieldKey(el) {
    return el.type === 'checkbox' ? [el.name, el.getAttribute('data-app') || '', el.value].join(NL) : '#' + el.id;
  }
  function readForm() {
    var typed = {};
    formFields().forEach(function (el) { typed[fieldKey(el)] = el.type === 'checkbox' ? el.checked : el.value; });
    var at = document.activeElement;
    var inForm = at && at.id && typed['#' + at.id] !== undefined;
    return { typed: typed, focus: inForm ? at.id : '', from: inForm ? at.selectionStart : null, to: inForm ? at.selectionEnd : null };
  }
  function restoreForm(form) {
    formFields().forEach(function (el) {
      var was = form.typed[fieldKey(el)];
      if (was === undefined) return;
      if (el.type === 'checkbox') { el.checked = was; return; }
      if (el.tagName === 'SELECT' && ![].some.call(el.options, function (o) { return o.value === was; })) return;
      el.value = was;
    });
    var el = form.focus ? document.getElementById(form.focus) : null;
    if (!el) return;
    el.focus({ preventScroll: true });
    if (form.from !== null && el.setSelectionRange) el.setSelectionRange(form.from, form.to);
  }

  function appTitle(name) {
    var a = scope ? scope.connectedApps.filter(function (x) { return x.appName === name; })[0] : null;
    return a ? a.title : name;
  }
  function jobById(id) {
    if (!scope) return null;
    return scope.jobs.concat(scope.suggestions).filter(function (j) { return j.id === id; })[0] || null;
  }
  function volumeText(v) {
    return v ? '~' + v.count + ' ' + PER[v.per] : '';
  }
  function jobMeta(j) {
    return [j.summary || '', j.apps.length ? j.apps.map(appTitle).join(', ') : ''].filter(Boolean).join(' · ');
  }
  function plural(n, one, many) {
    return n + ' ' + (n === 1 ? one : many);
  }
  function appToolCatalog(appName) {
    var list = (scope && scope.connectedApps) || [];
    for (var i = 0; i < list.length; i++) if (list[i].appName === appName) return list[i].tools || [];
    return [];
  }
  function toolDecision(appName, remote) {
    var tools = appToolCatalog(appName);
    for (var i = 0; i < tools.length; i++) if (tools[i].remote === remote) return tools[i].decision;
    return 'ask';
  }
  function toolPillsHtml(toolsMap) {
    if (!toolsMap || typeof toolsMap !== 'object') return '';
    var keys = Object.keys(toolsMap).filter(function (k) { return Array.isArray(toolsMap[k]) && toolsMap[k].length; });
    if (!keys.length) return '';
    return keys.map(function (appName) {
      var names = toolsMap[appName].map(function (remote) {
        var ask = toolDecision(appName, remote) !== 'allow';
        return esc(remote) + (ask ? ' (Ask me)' : '');
      }).join(', ');
      return '<span class="cx-chip plain"><b>' + esc(appTitle(appName)) + ':</b> ' + names + '</span>';
    }).join('');
  }
  // One click: the server takes the name, tools, skill and model from the job.
  function createFromJob(j) {
    if (building) return;
    building = j.id;
    banner = null;
    render();
    api('POST', '/agents/build', { jobId: j.id }).then(function (d) {
      building = '';
      banner = d.registered === false
        ? { kind: 'info', text: 'Created the agent ' + d.displayName + '. Restart LoopEngine to load it.' }
        : { kind: 'info', text: 'Created the agent ' + d.displayName + '. ' + (d.model ? 'It uses ' + d.model + ', runs' : 'It runs') + ' on demand and starts in Ask-me-first mode.', href: d.evaluateUrl, label: 'Test it' };
      if (window.leShell.reloadAgents) window.leShell.reloadAgents();
      return reload();
    }).catch(fail);
  }
  // The dialog, filled in from the job, to choose a name, model, schedule or custom tools first.
  function customizeFromJob(j) {
    if (!window.leBuildAgent) { location.href = '/agents?build=1'; return; }
    var rawName = String(j.name || '').trim();
    var wordCount = rawName ? rawName.split(' ').filter(Boolean).length : 0;
    var isShortTitle = rawName.length > 0 && rawName.length <= 30 && wordCount <= 4;
    var inDefaultSpace = activeSpace() === 'default';
    var roleLine = isShortTitle
      ? ('You are the ' + rawName + ' agent.')
      : (!inDefaultSpace ? ('You are a ' + spaceLabel() + ' agent.') : 'You are a focused operations agent.');
    var rolePrompt = roleLine + ' Follow the relevant skill for each request and work accurately with the tools available to you.';
    var effectiveTools = (j.tools && Object.keys(j.tools).length)
      ? j.tools
      : ((j.proposal && j.proposal.tools && Object.keys(j.proposal.tools).length) ? j.proposal.tools : {});
    var effectiveApps = (j.apps || []).slice();
    Object.keys(effectiveTools).forEach(function (a) {
      if (effectiveApps.indexOf(a) < 0) effectiveApps.push(a);
    });
    window.leBuildAgent.open({
      displayName: isShortTitle ? rawName : '',
      instructions: rolePrompt,
      apps: effectiveApps,
      appTools: effectiveTools,
      exampleInputs: j.examples.map(function (e) { return e.input; }),
      jobId: j.id,
      hasSteps: true,
      model: j.startsOn && !j.startsOn.keyMissing ? { provider: j.startsOn.provider, model: j.startsOn.model || '' } : null
    });
  }

  // ---- The space page ----
  function bannerHtml() {
    if (!banner) return '';
    return '<div class="cx-banner' + (banner.kind === 'bad' ? ' bad' : '') + '" role="status"><span>' + esc(banner.text) + '</span><span class="cx-gap"></span>' +
      (banner.href ? '<a class="cx-btn primary" href="' + esc(banner.href) + '">' + esc(banner.label) + ARROW + '</a>' : '') + '<button type="button" class="cx-link muted" data-banner-close>Dismiss</button></div>';
  }
  // Which row the open editor is in: What agents should know, or a job's More detail.
  function partOf(what) {
    if (what === 'rule') return 'rules';
    if (what === 'addmem') return 'memory';
    if (what === 'addapp' || what.indexOf('app:') === 0) return 'apps';
    if (what === 'adddoc') return 'docs';
    var inJob = { tools: 'jtools', 'rule-add': 'jrules', handoff: 'jask', example: 'jexamples', doc: 'jdocs' };
    if (inJob[what]) return inJob[what];
    return what === 'about' ? 'about' : '';
  }
  // One part: a row with what's in it, and its content when open. An empty part's row opens its editor.
  function partHtml(p) {
    var inEditor = partOf(editing) === p.key;
    var open = inEditor || p.force || (p.filled && opened[p.key]);
    var bodyId = 'cx-body-' + p.key;
    var mark = p.warn ? '<span class="cx-part-mark warn" aria-hidden="true">!</span>'
      : '<span class="cx-part-mark' + (p.filled ? ' on' : '') + '" aria-hidden="true">' + (p.filled ? String.fromCharCode(10003) : '') + '</span>';
    return '<section class="cx-part' + (open ? ' open' : '') + '" id="cx-sec-' + p.key + '"><div class="cx-part-row">' +
      '<button type="button" class="cx-part-toggle" data-part="' + p.key + '"' + (p.filled ? '' : ' data-part-add="' + p.add + '"') + ' aria-expanded="' + (open ? 'true' : 'false') + '"' + (open ? ' aria-controls="' + bodyId + '"' : '') + (inEditor ? ' disabled' : '') + '>' +
        mark + '<span class="cx-part-name">' + p.name + (p.count ? '<span class="cx-part-count">' + p.count + '</span>' : '') + '</span><span class="cx-part-text">' + (open && p.filled ? p.hint : p.filled ? p.preview : p.hint) + '</span></button>' +
      (p.warn ? '<span class="cx-chip warn">' + p.warn + '</span>' : '') +
      (inEditor ? '' : '<button type="button" class="cx-link" data-edit="' + p.add + '" aria-label="' + p.addLabel + '">' + (p.action || (p.filled && p.key === 'about' ? 'Edit' : '+ Add')) + '</button>') +
      (p.filled ? '<span class="cx-part-chev" aria-hidden="true"></span>' : '') + '</div>' +
      (open ? '<div class="cx-part-body" id="' + bodyId + '">' + p.body + '</div>' : '') + '</section>';
  }
  function aboutHtml() {
    var about = scope.profile.about || '';
    var body = editing === 'about'
      ? '<textarea class="cx-area" id="cxAbout" maxlength="2000" aria-label="About" placeholder="e.g. We run an online shop for handmade ceramics. This space handles customer support. Wholesale requests are out of scope.">' + esc(about) + '</textarea>' +
        '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="about">Save</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div>'
      : '<p class="cx-about">' + esc(about) + '</p>';
    return partHtml({ key: 'about', name: 'About', add: 'about', addLabel: about ? 'Edit About' : 'Write About', filled: Boolean(about.trim()), preview: esc(about), hint: 'What you do, who it is for, and what is out of scope', body: body });
  }
  function rulesPartHtml() {
    var rows = scope.rules.map(function (r, i) {
      return '<div class="cx-rowi"><span>' + esc(r) + '</span><button type="button" class="cx-link danger" data-rule-del="' + i + '">Remove</button></div>';
    }).join('');
    var body = (editing === 'rule'
        ? '<div class="cx-inline"><input type="text" id="cxRuleNew" maxlength="300" aria-label="New rule" placeholder="e.g. Never promise a delivery date for EU orders"><button type="button" class="cx-btn primary" data-save="rule">Add rule</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div>'
        : '') + (rows ? '<div class="cx-rows">' + rows + '</div>' : '');
    return partHtml({ key: 'rules', name: 'Rules', count: scope.rules.length, add: 'rule', addLabel: 'Add a rule', filled: scope.rules.length > 0, preview: esc(scope.rules.join(' · ')), hint: 'What every agent must always or never do', body: body });
  }
  var ADD_KEY = '<a class="cx-btn primary" style="justify-content:center" href="/config?section=models">Add a model key' + ARROW + '</a>';
  function modelName(m) { return m.model || m.provider + ' default'; }
  // null: no provider has a key. keyMissing: the chosen one's key is gone.
  function noModel(j) { return j.startsOn === null || Boolean(j.startsOn && j.startsOn.keyMissing); }
  // The model a new agent starts on, why, and how to change it.
  function modelHtml(j) {
    var s = j.startsOn;
    if (!s) return s === null ? '<p class="cx-sync">An agent needs a model. Add a key for one first.</p>' : '';
    var models = scope.models || [];
    var suggested = j.suggestedModel;
    if (suggested && !models.some(function (m) { return m.provider === suggested.provider && m.model === suggested.model; })) suggested = null;
    if (editing === 'model') {
      var first = suggested ? 'Suggested: ' + suggested.model : scope.defaultModel ? 'Default: ' + modelName(scope.defaultModel) : 'Default';
      var mine = j.model ? j.model.provider + '/' + j.model.model : '';
      var groups = [];
      models.forEach(function (m) { if (groups.indexOf(m.provider) < 0) groups.push(m.provider); });
      var listed = models.some(function (m) { return m.provider + '/' + m.model === mine; });
      return '<div class="cx-model"><label for="cxModelPick"><b>Model</b></label><select id="cxModelPick"><option value="">' + esc(first) + '</option>' +
        (mine && !listed ? '<option value="' + esc(mine) + '" selected>' + esc(j.model.model) + '</option>' : '') +
        groups.map(function (g) {
          return '<optgroup label="' + esc(g) + '">' + models.filter(function (m) { return m.provider === g; }).map(function (m) {
            var v = m.provider + '/' + m.model;
            return '<option value="' + esc(v) + '"' + (v === mine ? ' selected' : '') + '>' + esc(m.model) + (m.cost ? ' · ' + m.cost + ' cost' : '') + '</option>';
          }).join('') + '</optgroup>';
        }).join('') + '</select><div class="cx-inline"><button type="button" class="cx-btn primary" data-save="model">Save</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div></div>';
    }
    var ask = scope.canSuggest && choosing !== j.id ? function (label) { return ' <button type="button" class="cx-link" data-draft="' + esc(j.id) + '" data-draft-mode="model">' + label + '</button>'; } : function () { return ''; };
    var why = choosing === j.id ? 'Choosing a model for this job' + String.fromCharCode(8230)
      : s.keyMissing ? 'Its provider has no key. Add one, or choose another model.'
      : s.from === 'you' ? 'You chose this model.'
      : s.from === 'suggested' ? (s.why ? 'Suggested: ' + esc(s.why) : 'Suggested for this job.') + (s.stale ? ' The job has changed since.' + ask('Suggest again') : '')
      : 'The default model.' + ask('Suggest one for this job');
    return '<div class="cx-model"><div class="cx-model-top"><span><b>Model:</b> ' + esc(modelName(s)) + (s.cost ? ' · ' + s.cost + ' cost' : '') + '</span><span class="cx-gap"></span><button type="button" class="cx-link" data-edit="model" aria-label="Change the model">Change</button></div>' +
      '<span class="cx-msrc">' + why + '</span></div>';
  }
  function nextHtml() {
    var j = scope.automateNext ? jobById(scope.automateNext) : null;
    if (!j) return '';
    var ready = '<div class="cx-banner"><span><b>Ready to automate:</b> ' + esc(j.name) +
      (j.startsOn && !j.startsOn.keyMissing ? ' <span class="cx-msrc">on ' + esc(modelName(j.startsOn)) + '</span>' : '') + '</span><span class="cx-gap"></span>';
    if (noModel(j)) return ready + ADD_KEY + '</div>';
    return ready + '<button type="button" class="cx-btn primary" data-build="' + esc(j.id) + '"' + (building ? ' disabled' : '') + '>' + (building === j.id ? 'Creating the agent' + String.fromCharCode(8230) : 'Build an agent for it') + '</button></div>';
  }
  function appCardHtml(a) {
    var ready = a.connected && a.keySet;
    var state = !a.connected ? 'Not connected · <a class="cx-link" href="/config?section=apps">Connect</a>' : !a.keySet ? 'Needs its key or sign-in · <a class="cx-link" href="/config?section=apps">Finish</a>' : '';
    var lines = editing === 'app:' + a.appName
      ? '<input type="text" id="cxAppReads" maxlength="200" placeholder="Reads, e.g. orders, customers, products" value="' + esc(a.reads || '') + '">' +
        '<input type="text" id="cxAppChanges" maxlength="200" placeholder="Changes, e.g. refunds (asks you first)" value="' + esc(a.changes || '') + '">' +
        '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save-app="' + esc(a.appName) + '">Save</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div>'
      : (a.reads ? '<span class="cx-app-line"><b>Can read</b> ' + esc(a.reads) + '</span>' : '') + (a.changes ? '<span class="cx-app-line"><b>Can change</b> ' + esc(a.changes) + '</span>' : '') +
        (a.reads || a.changes ? '' : '<span class="cx-app-line">Use Edit to say what agents may read and change here.</span>') +
        (state ? '<span class="cx-app-line" style="color:var(--warn);font-weight:600">' + state + '</span>' : '');
    return '<div class="cx-app' + (ready ? '' : ' off') + '"><div class="cx-app-top"><span class="cx-dot' + (ready ? '' : ' warn') + '"></span><b>' + esc(a.title) + '</b><span class="cx-gap"></span>' +
      (editing === 'app:' + a.appName ? '' : '<button type="button" class="cx-link muted" data-edit="app:' + esc(a.appName) + '">Edit</button><button type="button" class="cx-link danger" data-app-del="' + esc(a.appName) + '">Remove</button>') +
      '</div>' + lines + '</div>';
  }
  function appsHtml() {
    var picked = scope.apps.map(function (a) { return a.appName; });
    var free = scope.connectedApps.filter(function (a) { return picked.indexOf(a.appName) < 0; });
    var adder = editing === 'addapp'
      ? '<div class="cx-box">' +
          (free.length
            ? '<div class="cx-inline"><select id="cxAppPick">' + free.map(function (a) { return '<option value="' + esc(a.appName) + '">' + esc(a.title) + '</option>'; }).join('') + '</select></div>' +
              '<div class="cx-inline"><input type="text" id="cxAppReads" maxlength="200" placeholder="What agents here may read, e.g. the support inbox"><input type="text" id="cxAppChanges" maxlength="200" placeholder="What they may change, e.g. sends replies (asks you first)"></div>' +
              '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="addapp">Add to this space</button><button type="button" class="cx-btn" data-cancel>Cancel</button><span class="cx-msrc">Apps are connected once for the workspace: <a class="cx-link" href="/config?section=apps">connect another</a></span></div>'
            : '<p class="cx-lead">' + (scope.connectedApps.length ? 'Every connected app is already in this space.' : 'No apps are connected to the workspace yet.') + ' <a class="cx-link" href="/config?section=apps">Connect an app</a> first.</p><div><button type="button" class="cx-btn" data-cancel>Close</button></div>') +
        '</div>'
      : '';
    var body = adder + (scope.apps.length ? '<div class="cx-apps">' + scope.apps.map(appCardHtml).join('') + '</div>' : '');
    var broken = scope.apps.filter(function (a) { return !a.connected || !a.keySet; }).length;
    return partHtml({ key: 'apps', name: 'Apps', count: scope.apps.length, add: 'addapp', addLabel: 'Add an app', filled: scope.apps.length > 0, warn: broken ? broken + (broken === 1 ? ' needs' : ' need') + ' setup' : '', preview: esc(scope.apps.map(function (a) { return a.title; }).join(', ')), hint: 'The accounts agents here may read and change', body: body });
  }
  function jobRowHtml(j) {
    var state = 'ok', text = 'Ready', go = 'Automate';
    if (j.agent) {
      var known = scope.agents.filter(function (a) { return a.name === j.agent; })[0];
      var behind = j.link === 'job-changed' || j.link === 'both-changed' || j.link === 'missing';
      state = j.agentMissing || behind ? 'warn' : 'ok';
      text = j.agentMissing ? 'Its agent was removed' : behind ? 'Agent needs an update' : 'Done by ' + ((known && known.displayName) || j.agent);
      go = 'Open';
    } else if (!j.readiness.described) {
      state = 'warn';
      text = 'Needs steps';
      go = 'Add steps';
    } else if (j.readiness.appsMissing.length) {
      state = 'warn';
      text = 'Needs an app set up';
      go = 'Open';
    }
    return '<button type="button" class="cx-job" data-open-job="' + esc(j.id) + '"><span class="cx-job-main"><b>' + esc(j.name) + '</b>' +
      (jobMeta(j) ? '<span class="cx-msrc">' + esc(jobMeta(j)) + '</span>' : '') + '</span>' +
      '<span class="cx-job-state"><span class="cx-chip ' + state + '">' + esc(text) + '</span></span><span class="cx-job-side">' + go + ARROW + '</span></button>';
  }
  function workHtml() {
    var adder = editing === 'addjob'
      ? '<div class="cx-box">' +
          '<label>What is the job?<input type="text" id="cxJobName" maxlength="120" placeholder="e.g. Answer refund requests"></label>' +
          '<label>Anything else to know? (optional)<textarea class="cx-area" id="cxJobSummary" maxlength="600" style="min-height:64px" placeholder="e.g. Check the order first, then write a reply. Post the summary to Slack."></textarea></label>' +
          (scope.canSuggest ? '<span class="cx-msrc">AI drafts the steps for you to check, using what this space knows.</span>' : '') +
          '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="addjob">' + (scope.canSuggest ? 'Add &amp; draft steps' : 'Add') + '</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div></div>'
      : '';
    return adder + (scope.jobs.length ? '<div class="cx-list" id="cx-sec-work">' + scope.jobs.map(jobRowHtml).join('') + '</div>'
      : adder ? '' : '<div class="cx-empty" id="cx-sec-work">No jobs yet. Start with one thing you do every day or week, like answering refund requests or posting a morning summary.</div>');
  }
  function suggestionsHtml() {
    var rows = scope.suggestions.map(function (j) {
      return '<div class="cx-rowi"><span><button type="button" class="cx-link" style="font-size:14px;font-weight:600;color:var(--ink)" data-open-job="' + esc(j.id) + '">' + esc(j.name) + '</button><br><span class="cx-msrc">' + esc(j.draft.reason) + '</span></span>' +
        (j.draft.agent ? '<span class="cx-chip tint">From ' + esc(j.draft.agent) + String.fromCharCode(8217) + 's runs</span>' : '') +
        '<button type="button" class="cx-link muted" data-open-job="' + esc(j.id) + '">Preview</button>' +
        '<button type="button" class="cx-btn" data-accept="' + esc(j.id) + '">Add as a job</button><button type="button" class="cx-link muted" data-dismiss="' + esc(j.id) + '">Dismiss</button></div>';
    }).join('');
    return rows
      ? '<section class="cx-sec" id="cx-sec-suggested"><div class="cx-head"><h2>Suggested jobs</h2><span class="cx-msrc">Not on your list until you add them</span></div><div class="cx-rows">' + rows + '</div></section>'
      : '';
  }
  function helpHtml() {
    var paste = '<textarea class="cx-area" id="cxPasteText" maxlength="30000" aria-label="Emails or messages" placeholder="Paste 3 to 12 real emails, chats or tickets you handled this week."></textarea>' +
      '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="paste"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Reading' + String.fromCharCode(8230) : 'Suggest jobs') + '</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div>';
    return '<div class="cx-help">' +
      (pasteOpen ? paste
        : '<div class="cx-inline"><span class="cx-lead">Not sure what to add?</span>' + (scope.canSuggest ? '<button type="button" class="cx-btn" data-paste-open>Get ideas from my emails</button>' : '') +
          '<a class="cx-btn" href="/interview">Answer a few questions</a>' +
          (scope.canSuggest ? '' : '<span class="cx-msrc"><a class="cx-link" href="/config?section=models">Add a model key</a> to get ideas from your emails too.</span>') + '</div>') + '</div>';
  }
  function formatChars(n) {
    if (!n) return '0 chars';
    return n >= 1000 ? Math.round(n / 100) / 10 + 'k chars' : n + ' chars';
  }
  function spaceDocsHtml() {
    var docs = scope.documents || [];
    var adder = editing === 'adddoc'
      ? '<div class="cx-box">' +
          '<div class="cx-inline"><button type="button" class="cx-btn" data-doc-upload>Upload a file</button><span class="cx-msrc">PDF, Markdown or text. Or paste the text:</span></div>' +
          '<label>Title<input type="text" id="cxDocTitle" maxlength="120" placeholder="e.g. Refund policy"></label>' +
          '<label>Text<textarea class="cx-area" id="cxDocText" style="min-height:110px" placeholder="Paste a policy, price list, contract or how-to."></textarea></label>' +
          '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="adddoc">Save document</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div>' +
        '</div>'
      : '';
    var rows = docs.map(function (d) {
      var isOpen = viewingDoc && viewingDoc.id === d.id;
      var row = '<div class="cx-rowi"><span><b>' + esc(d.title) + '</b> <span class="cx-msrc">' + esc(formatChars(d.chars)) + '</span></span>' +
        '<button type="button" class="cx-link" data-doc-view="' + esc(d.id) + '">' + (isOpen ? 'Hide' : 'View') + '</button>' +
        '<button type="button" class="cx-link danger" data-space-doc-del="' + esc(d.id) + '">Remove</button></div>';
      var preview = isOpen ? '<div class="cx-doc-preview"><pre>' + esc(viewingDoc.text) + '</pre></div>' : '';
      return row + preview;
    }).join('');
    return partHtml({ key: 'docs', name: 'Documents', count: docs.length, add: 'adddoc', addLabel: 'Add a document', filled: docs.length > 0, preview: esc(docs.map(function (d) { return d.title; }).join(', ')), hint: 'Policies, price lists and how-tos agents can look things up in', body: adder + (docs.length ? '<div class="cx-rows">' + rows + '</div>' : '') });
  }
  function spaceMemoryHtml() {
    var items = scope.memories || [];
    var budget = scope.memoryBudget || { pinnedChars: 0, maxPinnedChars: 2500 };
    var md = memDraft || { key: '', content: '', pinned: true };
    var adder = editing === 'addmem'
      ? '<div class="cx-box">' +
          '<label>Fact<textarea class="cx-area" id="cxMemContent" maxlength="1000" style="min-height:68px" placeholder="e.g. The support channel in Slack is #cs-help">' + esc(md.content) + '</textarea></label>' +
          '<label>Short name (optional), so agents can update this fact later<input type="text" id="cxMemKey" maxlength="80" placeholder="e.g. slack.channel" value="' + esc(md.key) + '"></label>' +
          '<label style="display:flex;align-items:center;gap:8px;font-size:13px"><input type="checkbox" id="cxMemPinned"' + (md.pinned ? ' checked' : '') + '> Always show this to agents. If off, they look it up when needed.</label>' +
          '<span class="cx-msrc">Never put passwords, API keys or card numbers here.</span>' +
          '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="addmem">Save fact</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div>' +
        '</div>'
      : '';
    var rows = items.map(function (m) {
      return '<div class="cx-rowi"><span>' + esc(m.content) + '<br><span class="cx-msrc">' +
        (m.pinned ? 'Always shown' : 'Looked up when needed') + ' · ' + (m.source === 'human' ? 'Added by a person' : 'Saved by an agent') + (m.key ? ' · ' + esc(m.key) : '') +
        '</span></span>' +
        '<button type="button" class="cx-link muted" data-mem-pin="' + esc(m.id) + '" data-mem-pinned="' + (m.pinned ? '1' : '0') + '">' + (m.pinned ? 'Only when needed' : 'Always show') + '</button>' +
        '<button type="button" class="cx-link muted" data-mem-promote="' + esc(m.id) + '">Make it a rule</button>' +
        '<button type="button" class="cx-link danger" data-mem-del="' + esc(m.id) + '">Remove</button></div>';
    }).join('');
    // The limit matters only once it is close.
    var full = budget.pinnedChars >= budget.maxPinnedChars * 0.8
      ? '<p class="cx-sync warn">' + (budget.pinnedChars >= budget.maxPinnedChars ? 'No room left' : 'Almost no room left') + ' for facts that are always shown (' + budget.pinnedChars + ' of ' + budget.maxPinnedChars + ' characters). Set some to Only when needed.</p>'
      : '';
    return partHtml({ key: 'memory', name: 'Memory', count: items.length, add: 'addmem', addLabel: 'Add a fact', filled: items.length > 0, preview: esc(items.map(function (m) { return m.content; }).join(' · ')), hint: 'Facts to remember, like channel names, IDs and dates', body: adder + full + (rows ? '<div class="cx-rows">' + rows + '</div>' : '') });
  }
  // On a job's page: the shared parts it also uses.
  function sharedLineHtml() {
    var has = [
      (scope.profile.about || '').trim() ? 'About' : '',
      scope.rules.length ? plural(scope.rules.length, 'rule', 'rules') : '',
      (scope.memories || []).length ? plural(scope.memories.length, 'fact', 'facts') : '',
      scope.apps.length ? plural(scope.apps.length, 'app', 'apps') : '',
      (scope.documents || []).length ? plural(scope.documents.length, 'document', 'documents') : ''
    ].filter(Boolean);
    return '<p class="cx-uses">' + (has.length ? 'Also uses what this space knows: ' + has.join(', ') + '.' : 'This space has no shared knowledge yet.') + ' <button type="button" class="cx-link" data-back>' + (has.length ? 'See it' : 'Add some') + '</button></p>';
  }
  function spaceHtml() {
    var contextPart =
      '<section class="cx-group" id="cx-part-context"><div class="cx-group-head"><div><h2>What agents should know</h2>' +
        '<p class="cx-group-sub">Write it once here, and every agent in this space can use it.</p></div></div>' +
        '<div class="cx-parts">' + aboutHtml() + rulesPartHtml() + spaceMemoryHtml() + appsHtml() + spaceDocsHtml() + '</div></section>';
    var jobsPart =
      '<section class="cx-group" id="cx-part-jobs"><div class="cx-group-head"><div><h2>Jobs</h2>' +
        '<p class="cx-group-sub">Work you do again and again. Describe a job, then hand it to an agent.</p></div>' +
        (editing === 'addjob' ? '' : '<button type="button" class="cx-btn primary" data-edit="addjob">+ Add a job</button>') + '</div>' +
        nextHtml() + workHtml() + suggestionsHtml() + helpHtml() + '</section>';
    return bannerHtml() + contextPart + jobsPart;
  }

  // ---- One job ----
  function factsHtml(j) {
    if (editing !== 'facts') return j.summary ? '<p class="cx-lead">' + esc(j.summary) + '</p>' : '';
    return '<div class="cx-box">' +
      '<label>What is the job?<input type="text" id="cxFName" maxlength="120" value="' + esc(j.name) + '"></label>' +
      '<label>Anything else to know? (optional)<textarea class="cx-area" id="cxFSummary" maxlength="600" style="min-height:68px" placeholder="e.g. Check the order first, then write a reply. Post the summary to Slack.">' + esc(j.summary || '') + '</textarea></label>' +
      '<label>Short ID (optional). Names the skill this job becomes on an agent.<input type="text" id="cxFSkillId" maxlength="36" pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="Filled in for you, e.g. refund-requests" value="' + esc(j.skillId || (j.proposal && j.proposal.skillId) || '') + '"></label>' +
      '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="facts">Save</button>' +
        (scope.canSuggest && !j.draft ? '<button type="button" class="cx-btn" data-save="facts-redraft"' + (drafting === j.id ? ' disabled' : '') + '>' + (drafting === j.id ? 'Drafting' + String.fromCharCode(8230) : 'Save &amp; draft new steps') + '</button>' : '') +
        '<button type="button" class="cx-btn" data-cancel>Cancel</button></div></div>';
  }
  function toolsPartHtml(j) {
    var picked = j.tools || {};
    var count = function (a) { return Array.isArray(picked[a]) ? picked[a].length : 0; };
    var names = (j.apps || []).concat(Object.keys(picked).filter(function (a) { return count(a) && j.apps.indexOf(a) < 0; }));
    var pTools = j.proposal && j.proposal.tools && Object.keys(j.proposal.tools).length && !(j.proposal.steps && j.proposal.steps.length) ? j.proposal.tools : null;
    var isDrafting = drafting === j.id;
    var hasAnyTools = scope.connectedApps.some(function (a) { return a.tools && a.tools.length; });
    var body = pTools
      ? '<div class="cx-draft"><span class="cx-draft-by">Suggested by ' + esc(j.proposal.by) + '</span><div class="cx-facts">' + toolPillsHtml(pTools) + '</div>' +
          '<div class="cx-inline"><button type="button" class="cx-btn primary" data-steps-use>Use these tools</button><button type="button" class="cx-link muted" data-tools-discard>Dismiss</button></div></div>'
      : '';
    if (editing === 'tools') {
      var pickFrom = scope.apps.length ? scope.apps : scope.connectedApps;
      // Apps the job already has stay on the list, connected or not, so saving
      // never drops one unseen and it can be taken off here.
      pickFrom = pickFrom.concat(names.filter(function (n) { return !pickFrom.some(function (a) { return a.appName === n; }); })
        .map(function (n) { return { appName: n, title: appTitle(n) }; }));
      var suggest = scope.canSuggest && !j.draft && j.steps.length && !names.some(count) && !pTools && hasAnyTools
        ? '<button type="button" class="cx-btn" data-draft="' + esc(j.id) + '" data-draft-mode="tools"' + (isDrafting ? ' disabled' : '') + '>Suggest tools with AI</button>'
        : '';
      body += pickFrom.length
        ? '<span class="cx-msrc">Tick the apps this job needs, then the actions it uses. If you pick no actions, the agent can only read.</span><div class="cx-picks">' + pickFrom.map(function (a) {
            var avail = appToolCatalog(a.appName);
            var chosen = Array.isArray(picked[a.appName]) ? picked[a.appName] : [];
            avail = avail.concat(chosen.filter(function (n) { return !avail.some(function (t) { return t.remote === n; }); })
              .map(function (n) { return { remote: n, decision: toolDecision(a.appName, n) }; }));
            var toolList = avail.length
              ? '<details' + (chosen.length ? ' open' : '') + '><summary>' + (chosen.length ? chosen.length + ' of ' + plural(avail.length, 'action', 'actions') + ' picked' : 'Pick actions (' + avail.length + ')') + '</summary><div class="cx-tools">' +
                avail.map(function (t) {
                  return '<label title="' + esc(t.remote) + '"><input type="checkbox" name="cxFTool" data-app="' + esc(a.appName) + '" value="' + esc(t.remote) + '"' + (chosen.indexOf(t.remote) >= 0 ? ' checked' : '') + '>' +
                    '<span class="cx-tool-name">' + esc(t.remote) + '</span>' + (t.decision !== 'allow' ? '<span class="cx-chip warn">Asks you first</span>' : '') + '</label>';
                }).join('') + '</div></details>'
              : '';
            return '<div class="cx-pick"><div class="cx-pick-head"><label><input type="checkbox" name="cxFApp" value="' + esc(a.appName) + '"' + (names.indexOf(a.appName) >= 0 ? ' checked' : '') + '><b>' + esc(a.title) + '</b></label></div>' + toolList + '</div>';
          }).join('') + '</div><div class="cx-inline"><button type="button" class="cx-btn primary" data-save="tools">Save</button>' + suggest + '<button type="button" class="cx-btn" data-cancel>Cancel</button></div>'
        : '<p class="cx-lead">No apps are connected yet. <a class="cx-link" href="/config?section=apps">Connect an app</a> first.</p><div><button type="button" class="cx-btn" data-cancel>Close</button></div>';
    } else if (names.length) {
      body += '<div class="cx-rows">' + names.map(function (a) {
        return '<div class="cx-rowi"><span><b>' + esc(appTitle(a)) + '</b><br><span class="cx-msrc">' + (count(a)
          ? picked[a].map(function (t) { return esc(t) + (toolDecision(a, t) !== 'allow' ? ' (asks you first)' : ''); }).join(', ')
          : 'Read only') + '</span></span></div>';
      }).join('') + '</div>';
    }
    return partHtml({ key: 'jtools', name: 'Apps and tools', count: names.length, add: 'tools', action: names.length ? 'Edit' : '', addLabel: names.length ? 'Edit apps and tools' : 'Pick apps and tools', filled: names.length > 0, force: Boolean(pTools),
      preview: names.map(function (a) { return esc(appTitle(a)) + (count(a) ? ' (' + plural(count(a), 'action', 'actions') + ')' : ''); }).join(', '),
      hint: isDrafting && !pTools && j.steps.length && !names.length ? 'Working on it' + String.fromCharCode(8230) : 'What the agent may use for this job', body: body });
  }
  function stepsHtml(j) {
    var p = j.proposal && j.proposal.steps && j.proposal.steps.length ? j.proposal : null;
    var canDraft = scope.canSuggest && !j.draft;
    var isDrafting = drafting === j.id;
    var lead = 'What the agent does, in order';
    var draftBox = function (replacing) {
      var pToolsHtml = p.tools && Object.keys(p.tools).length
        ? '<div class="cx-facts" style="margin:8px 0 10px"><span class="cx-msrc">Uses</span>' + toolPillsHtml(p.tools) + '</div>'
        : '';
      var useLabel = replacing
        ? (pToolsHtml ? 'Replace steps &amp; tools' : 'Replace current steps')
        : (pToolsHtml ? 'Use these steps &amp; tools' : 'Use these steps');
      var regenBtn = canDraft
        ? '<button type="button" class="cx-btn" data-draft="' + esc(j.id) + '" data-draft-mode="all" data-draft-replace="1"' + (isDrafting ? ' disabled' : '') + '>' + (isDrafting ? 'Drafting' + String.fromCharCode(8230) : 'Draft again') + '</button>'
        : '';
      var tailBtn = replacing
        ? '<button type="button" class="cx-link muted" data-steps-discard>Keep current</button>'
        : '<button type="button" class="cx-link muted" data-steps-own>Write my own</button>';
      return '<div class="cx-draft"' + (replacing ? ' style="margin-top:12px"' : '') + '><span class="cx-draft-by">' + (replacing ? 'New draft by ' : 'Drafted by ') + esc(p.by) + '</span><ol class="cx-steps">' + p.steps.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol>' + pToolsHtml +
        '<div class="cx-inline"><button type="button" class="cx-btn primary" data-steps-use>' + useLabel + '</button><button type="button" class="cx-btn" data-steps-edit>' + (replacing ? 'Edit draft' : 'Edit') + '</button>' + regenBtn + tailBtn + '</div></div>';
    };
    var body;
    if (editing === 'steps') {
      body = '<textarea class="cx-area" id="cxSteps" style="min-height:140px" placeholder="One step per line, in your own words.">' + esc((stepsFromDraft && p ? p.steps : j.steps).join(NL)) + '</textarea>' +
        '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="steps">Save</button><button type="button" class="cx-btn" data-cancel>Cancel</button><span class="cx-msrc">One step per line.</span></div>';
    } else if (!j.steps.length && p) {
      lead = 'Check this draft: use it, change it, or write your own';
      body = draftBox(false);
    } else if (j.steps.length) {
      body = '<ol class="cx-steps">' + j.steps.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol>' + (p ? draftBox(true) : '');
    } else {
      body = '<div class="cx-empty">' +
        (canDraft
          ? 'No steps yet. AI can draft them for you to check, or you can write your own.'
          : 'No steps yet. Write them in your own words, or <a class="cx-link" href="/config?section=models">add a model key</a> to draft them with AI.') +
        (canDraft ? '<div class="cx-inline" style="margin-top:10px"><button type="button" class="cx-btn primary" data-draft="' + esc(j.id) + '" data-draft-mode="all"' + (isDrafting ? ' disabled' : '') + '>' + (isDrafting ? 'Drafting' + String.fromCharCode(8230) : 'Draft steps with AI') + '</button></div>' : '') + '</div>';
    }
    var regenHeaderBtn = editing !== 'steps' && j.steps.length && canDraft && !p
      ? '<button type="button" class="cx-link" data-draft="' + esc(j.id) + '" data-draft-mode="all" data-draft-replace="1"' + (isDrafting ? ' disabled' : '') + '>' + (isDrafting ? 'Drafting' + String.fromCharCode(8230) : 'Draft again with AI') + '</button>'
      : '';
    return '<section class="cx-sec"><div class="cx-head"><h2>Steps</h2><span class="cx-msrc">' + lead + '</span><span class="cx-gap"></span>' +
      regenHeaderBtn +
      (editing === 'steps' || (!j.steps.length && p) ? '' : '<button type="button" class="cx-link" data-edit="steps">' + (j.steps.length ? 'Edit' : 'Write my own') + '</button>') + '</div>' + body + '</section>';
  }
  // Context Builder's questions about what the examples don't settle; each answer becomes a rule or a hand-off.
  function questionsHtml(j) {
    var qs = j.proposal && j.proposal.questions ? j.proposal.questions : [];
    if (!qs.length) return '';
    var cards = qs.map(function (q, qi) {
      var own = editing === 'own:' + qi
        ? '<div class="cx-inline"><input type="text" id="cxOwnAnswer" maxlength="400" placeholder="Your answer, as a rule the agent follows"><button type="button" class="cx-btn primary" data-save="own:' + qi + '">Save</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div>'
        : '';
      return '<div class="cx-q"><b>' + esc(q.question) + '</b><div class="cx-inline">' +
        q.options.map(function (o, oi) { return '<button type="button" class="cx-btn" data-answer="' + qi + ':' + oi + '" title="' + esc(o.handoff ? 'Hand-off: ' + o.handoff.when + ' ' + String.fromCharCode(8594) + ' ' + o.handoff.to : 'Rule: ' + (o.rule || '')) + '">' + esc(o.label) + '</button>'; }).join('') +
        (own ? '' : '<button type="button" class="cx-btn dashed" data-edit="own:' + qi + '">Something else' + String.fromCharCode(8230) + '</button>') + '</div>' + own + '</div>';
    }).join('');
    return '<section class="cx-sec"><div class="cx-head"><h2>' + plural(qs.length, 'question', 'questions') + ' for you</h2><span class="cx-msrc">Your answer is added to this job</span></div>' + cards + '</section>';
  }
  function rulesHtml(j) {
    var rows = j.rules.map(function (r, i) {
      return '<div class="cx-rowi"><span>' + esc(r.text) + (r.from === 'correction' ? '<br><span class="cx-msrc">Learned from your correction</span>' : '') + '</span>' +
        '<button type="button" class="cx-link danger" data-jrule-del="' + i + '">Remove</button></div>';
    }).join('');
    var add = editing === 'rule-add'
      ? '<div class="cx-inline"><input type="text" id="cxJRule" maxlength="400" aria-label="New rule" placeholder="e.g. Shipping is refunded only when the item arrived broken"><button type="button" class="cx-btn primary" data-save="rule-add">Add rule</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div>'
      : '';
    return partHtml({ key: 'jrules', name: 'Rules', count: j.rules.length, add: 'rule-add', addLabel: 'Add a rule', filled: j.rules.length > 0, preview: esc(j.rules.map(function (r) { return r.text; }).join(' · ')), hint: 'What it must always or never do in this job', body: add + (rows ? '<div class="cx-rows">' + rows + '</div>' : '') });
  }
  function handoffsHtml(j) {
    var line = function (h) { return 'When ' + h.when + ' ' + String.fromCharCode(8594) + ' ' + h.to; };
    var rows = j.handoffs.map(function (h, i) {
      return '<div class="cx-rowi"><span>' + esc(line(h)) + '</span><button type="button" class="cx-link danger" data-handoff-del="' + i + '">Remove</button></div>';
    }).join('');
    var add = editing === 'handoff'
      ? '<div class="cx-box"><label>When<input type="text" id="cxHWhen" maxlength="300" placeholder="e.g. the refund is over $200"></label><label>Ask whom?<input type="text" id="cxHTo" maxlength="120" placeholder="e.g. a manager"></label><div class="cx-inline"><button type="button" class="cx-btn primary" data-save="handoff">Add</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div></div>'
      : '';
    return partHtml({ key: 'jask', name: 'Ask a person', count: j.handoffs.length, add: 'handoff', addLabel: 'Add when to ask a person', filled: j.handoffs.length > 0, preview: esc(j.handoffs.map(line).join(' · ')), hint: 'When the agent should stop and ask someone', body: add + (rows ? '<div class="cx-rows">' + rows + '</div>' : '') });
  }
  function examplesHtml(j) {
    // Examples a suggestion took from an agent's runs say what the agent did, not the person.
    var fromRuns = Boolean(j.fromAgent || (j.draft && j.draft.agent));
    var cards = j.examples.map(function (e, i) {
      return '<div class="cx-ex"><span class="cx-msrc">Came in' + (e.date ? ' · ' + esc(e.date) : '') + '</span><p>' + esc(e.input) + '</p>' +
        (e.outcome ? '<span class="cx-msrc">' + (fromRuns ? 'What happened' : 'You did') + '</span><p style="color:var(--ink-muted)">' + esc(e.outcome) + '</p>' : '') +
        '<div><button type="button" class="cx-link danger" data-example-del="' + i + '">Remove</button></div></div>';
    }).join('');
    var add = editing === 'example'
      ? '<div class="cx-box"><label>What came in<textarea class="cx-area" id="cxExIn" maxlength="4000" style="min-height:70px" placeholder="e.g. My mug arrived broken, can I get my money back?"></textarea></label><label>What you did (optional)<input type="text" id="cxExOut" maxlength="2000" placeholder="e.g. Refunded it in full"></label>' +
        '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="example">Add</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div></div>'
      : '';
    return partHtml({ key: 'jexamples', name: 'Examples', count: j.examples.length, add: 'example', addLabel: 'Add an example', filled: j.examples.length > 0, preview: esc(j.examples.map(function (e) { return e.input; }).join(' · ')), hint: 'Real requests, used to test the agent', body: add + (cards ? '<div class="cx-examples">' + cards + '</div>' : '') });
  }
  function docsHtml(j) {
    var titleOf = function (id) { var d = scope.documents.filter(function (x) { return x.id === id; })[0]; return d ? d.title : 'Removed document'; };
    var rows = j.docs.map(function (id) { return '<div class="cx-rowi"><span>' + esc(titleOf(id)) + '</span><button type="button" class="cx-link muted" data-doc-del="' + esc(id) + '">Detach</button></div>'; }).join('');
    var others = scope.documents.filter(function (d) { return j.docs.indexOf(d.id) < 0; });
    var add = editing === 'doc'
      ? '<div class="cx-inline">' + (others.length ? '<select id="cxDocPick" aria-label="Document">' + others.map(function (d) { return '<option value="' + esc(d.id) + '">' + esc(d.title) + '</option>'; }).join('') + '</select><button type="button" class="cx-btn primary" data-save="doc">Attach</button>' : '') +
        '<button type="button" class="cx-btn" data-doc-upload>Upload a file</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div>'
      : '';
    return partHtml({ key: 'jdocs', name: 'Documents', count: j.docs.length, add: 'doc', addLabel: 'Attach a document', filled: j.docs.length > 0, preview: esc(j.docs.map(titleOf).join(', ')), hint: 'Policies or price lists this job follows', body: add + (rows ? '<div class="cx-rows">' + rows + '</div>' : '') });
  }
  function asideHtml(j) {
    var r = j.readiness;
    var info = r.appsMissing.length ? '<div class="cx-check"><span class="no">Needs app setup: ' + esc(r.appsMissing.map(appTitle).join(', ')) + '</span></div>' : '';
    if (j.agent) {
      if (j.agentMissing) {
        return '<aside class="cx-aside"><b>Agent removed</b>' +
          '<p class="cx-msrc" style="margin:0">Previously linked to <b>' + esc(j.agent) + '</b>, which no longer exists. Unlink it to build a new agent or assign another one.</p>' +
          info +
          '<button type="button" class="cx-btn primary" style="justify-content:center" data-unlink="' + esc(j.id) + '" data-unlink-now="1">Unlink agent</button></aside>';
      }
      var behind = j.link === 'job-changed' || j.link === 'both-changed' || j.link === 'missing';
      var linkText = j.link === 'job-changed' ? 'Your changes here are not on the agent yet.'
        : j.link === 'both-changed' ? 'This page and the agent' + String.fromCharCode(8217) + 's skill differ. Updating replaces the skill with this page, including any edits made on the agent.'
        : j.link === 'missing' ? 'The agent' + String.fromCharCode(8217) + 's skill file is gone. Updating writes it again.'
        : j.link === 'agent-changed' ? 'The skill was edited on the agent, so its steps may differ from this page.'
        : j.link === 'current' ? 'The agent has this version of the job.' : '';
      var linkNote = linkText ? '<p class="cx-sync' + (behind ? ' warn' : '') + '">' + linkText + '</p>' : '';
      var updateBtn = behind
        ? '<button type="button" class="cx-btn primary" style="justify-content:center" data-update-agent="' + esc(j.id) + '"' + (j.link === 'both-changed' ? ' data-replace="1"' : '') + '>Update the agent</button>'
        : '';
      var targetHref = '/agents/config?agent=' + encodeURIComponent(j.agent) + (j.skill ? '&tab=skills' : '');
      var skillNote = j.skill ? '<p class="cx-msrc" style="margin:0">Runs as skill <code style="font-size:12px">' + esc(j.skill) + '</code> on <b>' + esc(j.agent) + '</b>.</p>' : '';
      return '<aside class="cx-aside"><b>Done by an agent</b>' + skillNote + info + linkNote + updateBtn +
        '<a class="cx-btn' + (behind ? '' : ' primary') + '" style="justify-content:center" href="' + targetHref + '">' + (j.skill ? 'Open the skill' : 'Open the agent') + ARROW + '</a>' +
        '<p class="cx-msrc" style="margin:0">' + (j.skill
          ? 'Changes here reach the agent when you update it. To take away a tool or a test, do it on the agent.'
          : 'Edits on this page don' + String.fromCharCode(8217) + 't change this agent. Change it on its Setup page, or teach it on Evaluate.') + '</p>' +
        '<div><button type="button" class="cx-link muted" data-unlink="' + esc(j.id) + '">Unlink agent</button></div></aside>';
    }
    if (j.draft) return '<aside class="cx-aside"><b>Suggested</b><p class="cx-msrc" style="margin:0">Add it as a job first, then hand it to an agent.</p></aside>';
    // Without steps there is nothing to hand over yet: say what comes first.
    if (!r.described) {
      var drafted = Boolean(j.proposal && j.proposal.steps && j.proposal.steps.length);
      return '<aside class="cx-aside"><b>What to do next</b><ol class="cx-turns">' +
        '<li class="now"><span>1</span>' + (drafting === j.id ? 'Wait for the draft' : drafted ? 'Check the drafted steps' : 'Add the steps') + '</li>' +
        '<li><span>2</span>Choose which agent does it</li></ol></aside>';
    }
    var c = whoOf(j);
    var agentLabel = function (a) { return a.displayName || a.name; };
    var choice = scope.agents.length
      ? '<div class="cx-who-list" role="radiogroup" aria-label="Who should do this job?">' +
          '<label class="cx-who' + (c.mode === 'agent' ? ' on' : '') + '"><span class="cx-who-top"><input type="radio" name="cxWho" value="agent"' + (c.mode === 'agent' ? ' checked' : '') + '><b>Add it to an agent</b>' + (j.fromAgent ? '<span class="cx-chip tint">Suggested</span>' : '') + '</span>' +
            '<select id="cxWhoAgent" aria-label="Which agent">' + scope.agents.map(function (a) { return '<option value="' + esc(a.name) + '"' + (a.name === c.agent ? ' selected' : '') + '>' + esc(agentLabel(a)) + '</option>'; }).join('') + '</select>' +
            '<span class="cx-msrc">' + (j.fromAgent && c.agent === j.fromAgent ? 'These requests already reach it. ' : '') + 'Teach this job to an agent you already have.</span></label>' +
          '<label class="cx-who' + (c.mode === 'new' ? ' on' : '') + '"><span class="cx-who-top"><input type="radio" name="cxWho" value="new"' + (c.mode === 'new' ? ' checked' : '') + '><b>Build a new agent</b></span>' +
            '<span class="cx-msrc">Make an agent just for this job.</span></label></div>'
      : '';
    var notConnected = r.appsMissing.filter(function (a) { return !scope.connectedApps.some(function (x) { return x.appName === a; }); });
    var go = notConnected.length
        ? '<a class="cx-btn primary" style="justify-content:center" href="/config?section=apps">Connect ' + esc(notConnected.map(appTitle).join(', ')) + ARROW + '</a>'
      : c.mode === 'agent'
        ? '<button type="button" class="cx-btn primary" style="justify-content:center" data-give="' + esc(j.id) + '">Add it to ' + esc(c.agent) + '</button>'
      : editing === 'model' ? '' // a choice not saved yet would be left out
      : noModel(j) ? ADD_KEY
        : '<button type="button" class="cx-btn primary" style="justify-content:center" data-build="' + esc(j.id) + '"' + (building ? ' disabled' : '') + '>' + (building === j.id ? 'Creating the agent' + String.fromCharCode(8230) : 'Build an agent for this job') + '</button>' +
          (building ? '' : '<button type="button" class="cx-link muted" style="justify-self:center" data-customize="' + esc(j.id) + '">Customize first</button>');
    var after = notConnected.length
      ? 'This job uses an app that isn' + String.fromCharCode(8217) + 't connected. Connect it, or take it off under Apps and tools.'
      : c.mode === 'agent'
      ? 'The agent gets this job as a new skill, with only the tools it needs. It keeps its own model.'
      : 'It asks you before changing anything until you decide otherwise.';
    return '<aside class="cx-aside"><b>' + (scope.agents.length ? 'Who should do this job?' : 'Ready to automate') + '</b>' + choice + info + (c.mode === 'new' ? modelHtml(j) : '') + go +
      '<p class="cx-msrc" style="margin:0">' + after + '</p></aside>';
  }
  function jobHtml(j) {
    var status = j.draft ? '<span class="cx-chip tint">Suggested</span>' : !j.readiness.described ? '<span class="cx-chip warn">Needs steps</span>' : '';
    var draftBar = j.draft
      ? '<div class="cx-banner"><b>Suggested by ' + esc(j.draft.by) + '</b><span class="cx-msrc">' + esc(j.draft.reason) + '</span><span class="cx-gap"></span><button type="button" class="cx-btn primary" data-accept="' + esc(j.id) + '">Add as a job</button><button type="button" class="cx-link muted" data-dismiss="' + esc(j.id) + '">Dismiss</button></div>'
      : '';
    var head = editing === 'facts' ? '' : '<div class="cx-title"><h1>' + esc(j.name) + '</h1>' + status + '<button type="button" class="cx-link" data-edit="facts">Edit</button></div>';
    var added = justAdded && justAdded.id === j.id
      ? '<div class="cx-banner added"><b>Added from a suggestion</b><span class="cx-msrc">' + esc(justAdded.reason) + ' Check what was filled in.</span><span class="cx-gap"></span><button type="button" class="cx-link muted" data-added-close>Dismiss</button></div>'
      : '';
    return bannerHtml() + added +
      '<div class="cx-crumb"><button type="button" class="cx-link" data-back>' + String.fromCharCode(8592) + ' All jobs</button></div>' + draftBar +
      '<div class="cx-jobpage"><div class="cx-jobmain"><section class="cx-sec">' + head + factsHtml(j) + '</section>' + stepsHtml(j) + questionsHtml(j) +
      '<section class="cx-sec"><div class="cx-head"><h2>More detail</h2><span class="cx-msrc">Optional. Helps the agent get it right.</span></div>' +
        '<div class="cx-parts">' + toolsPartHtml(j) + rulesHtml(j) + handoffsHtml(j) + examplesHtml(j) + docsHtml(j) + '</div>' + sharedLineHtml() + '</section>' +
      '<div><button type="button" class="cx-link danger" data-job-del="' + esc(j.id) + '">Remove this job</button></div></div>' + asideHtml(j) + '</div>';
  }

  function render() {
    updateSpacePill();
    if (!scope) return;
    var j = openJob ? jobById(openJob) : null;
    if (openJob && !j) { openJob = ''; setUrl(true); }
    var key = formKey();
    var form = key === drawnForm ? readForm() : null;
    page.innerHTML = j ? jobHtml(j) : spaceHtml();
    drawnForm = key;
    if (form) restoreForm(form);
  }
  function setUrl(replace) {
    var u = new URL(location.href);
    if (openJob) u.searchParams.set('job', openJob); else u.searchParams.delete('job');
    if (u.toString() === location.href) return;
    if (replace) history.replaceState(null, '', u.toString()); else history.pushState(null, '', u.toString());
  }
  // Another job starts with its rows closed.
  function closeJobRows() {
    ['jtools', 'jrules', 'jask', 'jexamples', 'jdocs'].forEach(function (k) { delete opened[k]; });
  }
  function goJob(id) {
    openJob = id || '';
    closeJobRows();
    editing = '';
    banner = null;
    setUrl();
    render();
    var sc = document.querySelector('.le-scroll');
    if (sc) sc.scrollTop = 0;
  }
  function reload(otherSpace) {
    return api('GET', '/context/scope').then(function (d) { scope = d; render(); }).catch(function (err) {
      if (scope && otherSpace !== true) { fail(err); return; }
      page.innerHTML = '<p class="hint">Could not load Context: ' + esc(err.message) + '</p>';
    });
  }
  // Who should do a job: what the person picked, else the agent it came from, else a new agent.
  function whoOf(j) {
    var known = function (n) { return scope.agents.some(function (a) { return a.name === n; }); };
    var c = who[j.id];
    if (c && (c.mode === 'new' || known(c.agent))) return c;
    if (j.fromAgent && known(j.fromAgent)) return { mode: 'agent', agent: j.fromAgent };
    return { mode: 'new', agent: scope.agents.length ? scope.agents[0].name : '' };
  }
  function draftSteps(id, mode, replaceSteps) {
    if (mode === 'model') choosing = id; else drafting = id;
    render();
    var body = {};
    if (mode) body.mode = mode;
    if (replaceSteps) body.replaceSteps = true;
    return api('POST', '/context/jobs/' + id + '/draft', body).then(function () { drafting = ''; choosing = ''; return reload(); }).catch(fail);
  }
  function saveJob(j, patch) {
    return api('PUT', '/context/jobs/' + j.id, patch).then(function () { editing = ''; return reload(); }).catch(fail);
  }
  function val(id) {
    var el = document.getElementById(id);
    return el ? el.value.trim() : '';
  }
  // Drawing the page again drops the focus: put it back on the part's row.
  function focusPart(key) {
    var el = page.querySelector('[data-part="' + key + '"]');
    if (el) el.focus({ preventScroll: true });
  }
  // A link to one part (/context#cx-sec-memory) opens it.
  function openFromHash() {
    var hash = location.hash || '';
    var key = hash.indexOf('#cx-sec-') === 0 ? hash.slice(8) : '';
    if (!scope || openJob || ['about', 'rules', 'memory', 'apps', 'docs'].indexOf(key) < 0) return;
    opened[key] = true;
    render();
    var el = document.getElementById('cx-sec-' + key);
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' });
  }
  // The first click on a Remove asks; the second one removes.
  function armed(t) {
    if (t.hasAttribute('data-armed')) return true;
    t.setAttribute('data-armed', '1');
    t.textContent = 'Remove it? Click again';
    return false;
  }
  function focusEditor() {
    // An editor in a row: its first field, or its first button when it has none.
    var box = partOf(editing) && document.getElementById('cx-body-' + partOf(editing));
    var el = editing === 'model' ? document.getElementById('cxModelPick')
      : box ? box.querySelector('input, textarea, select') || box.querySelector('button')
      : page.querySelector('textarea, input[type="text"], select');
    if (el) el.focus();
  }

  // ---- Clicks ----
  page.addEventListener('click', function (e) {
    var t = e.target.closest('button');
    if (!t) return;
    var j = openJob ? jobById(openJob) : null;
    var id;
    if (t.hasAttribute('data-banner-close')) { banner = null; render(); return; }
    if (t.hasAttribute('data-cancel')) { var was = partOf(editing); editing = ''; memDraft = null; pasteOpen = false; stepsFromDraft = false; render(); if (was) focusPart(was); return; }
    if ((id = t.getAttribute('data-part-add'))) { editing = id; render(); focusEditor(); return; }
    if ((id = t.getAttribute('data-part'))) { opened[id] = !opened[id]; render(); focusPart(id); return; }
    if ((id = t.getAttribute('data-edit'))) { editing = id; stepsFromDraft = false; render(); focusEditor(); return; }
    if ((id = t.getAttribute('data-open-job'))) { goJob(id); return; }
    if (t.hasAttribute('data-back')) { goJob(''); return; }
    if ((id = t.getAttribute('data-build'))) { var bj = jobById(id); if (bj) createFromJob(bj); return; }
    if ((id = t.getAttribute('data-customize'))) { var kj = jobById(id); if (kj) customizeFromJob(kj); return; }
    if (t.hasAttribute('data-paste-open')) { pasteOpen = true; render(); focusEditor(); return; }
    if ((id = t.getAttribute('data-accept'))) {
      var sug = jobById(id);
      api('POST', '/context/jobs/' + id + '/accept', {}).then(function () {
        justAdded = { id: id, reason: sug && sug.draft ? sug.draft.reason : '' };
        openJob = id;
        setUrl();
        return reload();
      }).then(function () {
        // Context Builder drafts the steps straight away.
        var nj = jobById(id);
        if (scope.canSuggest && nj && !nj.steps.length && !nj.proposal) draftSteps(id);
      }).catch(fail);
      return;
    }
    if (t.hasAttribute('data-added-close')) { justAdded = null; render(); return; }
    if ((id = t.getAttribute('data-draft'))) { if (editing === 'tools') editing = ''; draftSteps(id, t.getAttribute('data-draft-mode') || 'all', t.getAttribute('data-draft-replace') === '1'); return; }
    if ((id = t.getAttribute('data-give'))) {
      var gj = jobById(id), gc = gj ? whoOf(gj) : null;
      if (!gc || !gc.agent) return;
      t.disabled = true;
      api('POST', '/agents/' + encodeURIComponent(gc.agent) + '/jobs/from-context', { jobId: id }).then(function (d) {
        var extra = d && d.appsAttached && d.appsAttached.length ? ' Attached apps: ' + d.appsAttached.map(appTitle).join(', ') + '.' : '';
        banner = { kind: 'info', text: 'Added to ' + gc.agent + ' as skill ' + (d && d.skill ? d.skill : '') + '.' + extra + ' Its examples are now among its tests on Evaluate.' };
        return reload();
      }).catch(fail);
      return;
    }
    if ((id = t.getAttribute('data-update-agent'))) {
      var uj = jobById(id);
      if (!uj) return;
      var replacing = t.hasAttribute('data-replace');
      if (replacing && !t.hasAttribute('data-armed')) { t.setAttribute('data-armed', '1'); t.textContent = 'Replace the skill? Click again'; return; }
      t.disabled = true;
      api('POST', '/agents/' + encodeURIComponent(uj.agent) + '/jobs/from-context', replacing ? { jobId: id, update: true, replace: true } : { jobId: id, update: true }).then(function () {
        banner = { kind: 'info', text: 'Updated the agent. Its next run uses this version of the job.' };
        return reload();
      }).catch(function (err) { return reload().then(function () { fail(err); }); });
      return;
    }
    if ((id = t.getAttribute('data-unlink'))) {
      if (!t.hasAttribute('data-unlink-now') && !t.hasAttribute('data-armed')) { t.setAttribute('data-armed', '1'); t.textContent = 'Unlink agent? Click again'; return; }
      api('POST', '/context/jobs/' + id + '/unlink', {}).then(function () {
        banner = { kind: 'info', text: 'Unlinked from this job. You can assign another agent or build a new one.' };
        return reload();
      }).catch(fail);
      return;
    }
    if (j && t.hasAttribute('data-steps-use')) { api('POST', '/context/jobs/' + j.id + '/steps/use', {}).then(reload).catch(fail); return; }
    if (j && t.hasAttribute('data-steps-edit')) { stepsFromDraft = true; editing = 'steps'; render(); focusEditor(); return; }
    if (j && (t.hasAttribute('data-tools-discard') || t.hasAttribute('data-steps-discard'))) {
      api('POST', '/context/jobs/' + j.id + '/steps/discard', {}).then(reload).catch(fail);
      return;
    }
    if (j && t.hasAttribute('data-steps-own')) {
      api('POST', '/context/jobs/' + j.id + '/steps/discard', {}).then(function () { stepsFromDraft = false; editing = 'steps'; return reload(); }).then(focusEditor).catch(fail);
      return;
    }
    if (j && (id = t.getAttribute('data-answer'))) {
      var parts = id.split(':');
      api('POST', '/context/jobs/' + j.id + '/answer', { question: Number(parts[0]), option: Number(parts[1]) }).then(function () {
        // Questions after the answered one move up.
        var own = editing.indexOf('own:') === 0 ? Number(editing.slice(4)) : -1;
        if (own === Number(parts[0])) editing = '';
        else if (own > Number(parts[0])) editing = 'own:' + (own - 1);
        return reload();
      }).catch(fail);
      return;
    }
    if ((id = t.getAttribute('data-dismiss'))) {
      api('DELETE', '/context/jobs/' + id).then(function () { if (openJob === id) { openJob = ''; setUrl(); } return reload(); }).catch(fail);
      return;
    }
    if ((id = t.getAttribute('data-job-del'))) {
      if (!t.hasAttribute('data-armed')) { t.setAttribute('data-armed', '1'); t.textContent = 'Remove it? Click again'; return; }
      api('DELETE', '/context/jobs/' + id).then(function () { openJob = ''; setUrl(); return reload(); }).catch(fail);
      return;
    }
    if ((id = t.getAttribute('data-rule-del')) !== null) {
      if (!armed(t)) return;
      var rules = scope.rules.filter(function (_, i) { return String(i) !== id; });
      api('PUT', '/context/scope/rules', { rules: rules }).then(function (d) { scope = d; render(); }).catch(fail);
      return;
    }
    if ((id = t.getAttribute('data-app-del'))) {
      if (!armed(t)) return;
      var left = scope.apps.filter(function (a) { return a.appName !== id; });
      api('PUT', '/context/scope/apps', { apps: left }).then(function (d) { scope = d; render(); }).catch(fail);
      return;
    }
    if ((id = t.getAttribute('data-save-app'))) {
      var apps = scope.apps.map(function (a) { return a.appName === id ? { appName: a.appName, reads: val('cxAppReads'), changes: val('cxAppChanges') } : a; });
      api('PUT', '/context/scope/apps', { apps: apps }).then(function (d) { scope = d; editing = ''; render(); }).catch(fail);
      return;
    }
    if (j && (id = t.getAttribute('data-jrule-del')) !== null) { if (!armed(t)) return; saveJob(j, { rules: j.rules.filter(function (_, i) { return String(i) !== id; }) }); return; }
    if (j && (id = t.getAttribute('data-handoff-del')) !== null) { if (!armed(t)) return; saveJob(j, { handoffs: j.handoffs.filter(function (_, i) { return String(i) !== id; }) }); return; }
    if (j && (id = t.getAttribute('data-example-del')) !== null) { if (!armed(t)) return; saveJob(j, { examples: j.examples.filter(function (_, i) { return String(i) !== id; }) }); return; }
    if (j && (id = t.getAttribute('data-doc-del'))) { saveJob(j, { docs: j.docs.filter(function (d) { return d !== id; }) }); return; }
    if ((id = t.getAttribute('data-doc-view'))) {
      if (viewingDoc && viewingDoc.id === id) { viewingDoc = null; render(); return; }
      api('GET', '/context/library/' + encodeURIComponent(id)).then(function (d) {
        viewingDoc = { id: id, text: d.text || '' };
        render();
      }).catch(fail);
      return;
    }
    if ((id = t.getAttribute('data-space-doc-del'))) {
      if (!t.hasAttribute('data-armed')) { t.setAttribute('data-armed', '1'); t.textContent = 'Remove it? Click again'; return; }
      api('DELETE', '/context/library/' + encodeURIComponent(id)).then(function () {
        if (viewingDoc && viewingDoc.id === id) viewingDoc = null;
        return reload();
      }).catch(fail);
      return;
    }
    if ((id = t.getAttribute('data-mem-pin'))) {
      var nextPin = t.getAttribute('data-mem-pinned') !== '1';
      api('PATCH', '/context/memory/' + encodeURIComponent(id), { pinned: nextPin }).then(function () { return reload(); }).catch(fail);
      return;
    }
    if ((id = t.getAttribute('data-mem-promote'))) {
      api('POST', '/context/memory/' + encodeURIComponent(id) + '/promote', {}).then(function () { opened.rules = true; return reload(); }).catch(fail);
      return;
    }
    if ((id = t.getAttribute('data-mem-del'))) {
      if (!armed(t)) return;
      api('DELETE', '/context/memory/' + encodeURIComponent(id) + '?space=' + encodeURIComponent(activeSpace())).then(function () { return reload(); }).catch(fail);
      return;
    }
    if (t.hasAttribute('data-doc-upload')) { document.getElementById('cxDocFile').click(); return; }
    if ((id = t.getAttribute('data-save'))) { save(id, j); return; }
  });
  function save(what, j) {
    // A part stays open after saving, to show what was added.
    if (partOf(what)) opened[partOf(what)] = true;
    if (what === 'about') {
      api('PUT', '/context/profile', { about: val('cxAbout') }).then(function () { editing = ''; return reload(); }).catch(fail);
    } else if (what === 'rule') {
      var r = val('cxRuleNew');
      if (!r) return;
      api('PUT', '/context/scope/rules', { rules: scope.rules.concat([r]) }).then(function (d) { scope = d; editing = ''; render(); }).catch(fail);
    } else if (what === 'addapp') {
      var name = val('cxAppPick');
      if (!name) return;
      api('PUT', '/context/scope/apps', { apps: scope.apps.concat([{ appName: name, reads: val('cxAppReads'), changes: val('cxAppChanges') }]) }).then(function (d) { scope = d; editing = ''; render(); }).catch(fail);
    } else if (what === 'addmem') {
      var mc = val('cxMemContent');
      var mk = val('cxMemKey');
      var mp = document.getElementById('cxMemPinned');
      var mpin = mp ? !!mp.checked : true;
      memDraft = { key: mk, content: mc, pinned: mpin };
      if (!mc) return;
      api('POST', '/context/memory', { content: mc, key: mk || undefined, pinned: mpin }).then(function () { editing = ''; memDraft = null; return reload(); }).catch(fail);
    } else if (what === 'addjob') {
      var jn = val('cxJobName');
      if (!jn) return;
      var js = val('cxJobSummary');
      api('POST', '/context/jobs', js ? { name: jn, summary: js } : { name: jn }).then(function (d) {
        editing = '';
        openJob = d.job.id;
        setUrl();
        return reload().then(function () {
          if (scope && scope.canSuggest) return draftSteps(d.job.id, 'all');
        });
      }).catch(fail);
    } else if (what === 'paste') {
      var text = val('cxPasteText');
      if (!text) return;
      busy = true;
      render();
      api('POST', '/context/jobs/suggest', { text: text }).then(function (d) {
        busy = false;
        pasteOpen = false;
        scope = d.scope;
        banner = { kind: 'info', text: d.suggested ? plural(d.suggested, 'job', 'jobs') + ' suggested below. Add the ones that are real.' : 'No recurring jobs found in that text. Try a few more examples.' };
        render();
      }).catch(fail);
    } else if (j && what === 'model') {
      var picked = val('cxModelPick');
      var cut = picked.indexOf('/');
      saveJob(j, { model: picked ? { provider: picked.slice(0, cut), model: picked.slice(cut + 1) } : null });
    } else if (j && what === 'tools') {
      var appsPicked = [].map.call(page.querySelectorAll('input[name="cxFApp"]:checked'), function (x) { return x.value; });
      var toolsPicked = {};
      [].forEach.call(page.querySelectorAll('input[name="cxFTool"]:checked'), function (x) {
        var an = x.getAttribute('data-app');
        if (!an) return;
        if (!toolsPicked[an]) toolsPicked[an] = [];
        toolsPicked[an].push(x.value);
        if (appsPicked.indexOf(an) < 0) appsPicked.push(an);
      });
      saveJob(j, { apps: appsPicked, tools: Object.keys(toolsPicked).length ? toolsPicked : null });
    } else if (j && (what === 'facts' || what === 'facts-redraft')) {
      var nextName = val('cxFName');
      var nextSummary = val('cxFSummary');
      var nextSkillId = val('cxFSkillId');
      var titleChanged = nextName && nextName !== j.name;
      var oldEffectiveSkill = j.skillId || (j.proposal && j.proposal.skillId) || '';
      var skillForSave = (what === 'facts-redraft' && titleChanged && nextSkillId === oldEffectiveSkill) ? null : (nextSkillId || null);
      var patch = {
        name: nextName,
        summary: nextSummary,
        skillId: skillForSave
      };
      if (what === 'facts-redraft') {
        api('PUT', '/context/jobs/' + j.id, patch).then(function () {
          editing = '';
          return draftSteps(j.id, 'all', true);
        }).catch(fail);
      } else {
        saveJob(j, patch);
      }
    } else if (j && what === 'steps') {
      var steps = document.getElementById('cxSteps').value.split(NL).map(function (s) { return s.trim(); }).filter(Boolean);
      var fromDraft = stepsFromDraft && j.proposal && j.proposal.steps && j.proposal.steps.length;
      var draftTools = fromDraft && j.proposal && j.proposal.tools && Object.keys(j.proposal.tools).length ? j.proposal.tools : null;
      var draftSkillId = fromDraft && j.proposal && j.proposal.skillId ? j.proposal.skillId : '';
      var patch = { steps: steps };
      if (draftTools) {
        var nextToolApps = Object.keys(draftTools);
        var offeredList = j.proposal && Array.isArray(j.proposal.offeredApps) ? j.proposal.offeredApps : null;
        var keptBare = (j.apps || []).filter(function (a) {
          if (nextToolApps.indexOf(a) >= 0) return false;
          if (j.tools && Array.isArray(j.tools[a]) && j.tools[a].length) return false;
          return offeredList ? offeredList.indexOf(a) < 0 : true;
        });
        patch.tools = draftTools;
        patch.apps = nextToolApps.concat(keptBare);
      }
      if (draftSkillId) patch.skillId = draftSkillId;
      api('PUT', '/context/jobs/' + j.id, patch).then(function () {
        if (fromDraft) return api('POST', '/context/jobs/' + j.id + '/steps/discard', {});
      }).then(function () { editing = ''; stepsFromDraft = false; return reload(); }).catch(fail);
    } else if (j && what.indexOf('own:') === 0) {
      var own = val('cxOwnAnswer');
      if (own) api('POST', '/context/jobs/' + j.id + '/answer', { question: Number(what.slice(4)), text: own }).then(function () { editing = ''; return reload(); }).catch(fail);
    } else if (j && what === 'rule-add') {
      var jr = val('cxJRule');
      if (jr) saveJob(j, { rules: j.rules.concat([{ text: jr }]) });
    } else if (j && what === 'handoff') {
      var when = val('cxHWhen');
      if (when) saveJob(j, { handoffs: j.handoffs.concat([{ when: when, to: val('cxHTo') || 'a person' }]) });
    } else if (j && what === 'example') {
      var input = val('cxExIn');
      if (input) saveJob(j, { examples: j.examples.concat([{ input: input, outcome: val('cxExOut') }]) });
    } else if (what === 'adddoc') {
      var dTitle = val('cxDocTitle');
      var dText = document.getElementById('cxDocText') ? document.getElementById('cxDocText').value.trim() : '';
      if (!dTitle || !dText) return;
      api('POST', '/context/library', { title: dTitle, type: 'other', tag: 'documents', text: dText }).then(function () { editing = ''; return reload(); }).catch(fail);
    } else if (j && what === 'doc') {
      var docId = val('cxDocPick');
      if (docId) saveJob(j, { docs: j.docs.concat([docId]) });
    }
  }
  page.addEventListener('change', function (e) {
    var j = openJob ? jobById(openJob) : null;
    if (!j) return;
    if (e.target.name === 'cxWho' || e.target.id === 'cxWhoAgent') {
      var c = whoOf(j);
      var mode = e.target.name === 'cxWho' ? e.target.value : 'agent';
      var sel = document.getElementById('cxWhoAgent');
      who[j.id] = { mode: mode, agent: sel ? sel.value : c.agent };
      render();
    }
  });
  // Enter in a one-line field saves it.
  page.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
    var box = e.target.closest('.cx-inline, .cx-box, .cx-app');
    var btn = box && box.querySelector('[data-save], [data-save-app]');
    if (btn) { e.preventDefault(); btn.click(); }
  });

  // A document uploaded from the space page is saved to the space; on a job page it is also attached to the job.
  function toBase64(buf) {
    var bytes = new Uint8Array(buf);
    var bin = '';
    for (var i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
    return btoa(bin);
  }
  document.getElementById('cxDocFile').addEventListener('change', function () {
    var f = this.files && this.files[0];
    this.value = '';
    if (!f) return;
    var j = openJob ? jobById(openJob) : null;
    var title = f.name.replace(/[.][^.]+$/, '');
    var isPdf = /[.]pdf$/i.test(f.name);
    var read = isPdf ? f.arrayBuffer().then(function (buf) { return api('POST', '/context/library/upload-pdf', { filename: f.name, title: title, dataBase64: toBase64(buf) }); })
      : f.text().then(function (text) { return api('POST', '/context/library', { title: title, type: 'other', text: text, tag: 'documents' }); });
    banner = { kind: 'info', text: 'Uploading ' + f.name + String.fromCharCode(8230) };
    render();
    read.then(function (d) {
      banner = null;
      if (!j) { opened.docs = true; if (editing === 'adddoc') editing = ''; }
      if (j) opened.jdocs = true;
      if (j) return saveJob(j, { docs: j.docs.concat([d.document.id]) });
      return reload();
    }).catch(fail);
  });

  window.addEventListener('popstate', function () {
    openJob = new URLSearchParams(location.search).get('job') || '';
    editing = '';
    closeJobRows();
    render();
  });
  if (window.leShell && window.leShell.spacesReady) window.leShell.spacesReady.then(render);
  document.addEventListener('le-space-change', function () {
    banner = null;
    editing = '';
    viewingDoc = null;
    opened = {};
    if (openJob) { openJob = ''; setUrl(true); }
    reload(true);
  });
  window.addEventListener('hashchange', openFromHash);
  reload().then(openFromHash);
})();
</script>
</body>
</html>
`
