// The console's Context page (/context): a space's scope, the way its
// agents should see it.
//
// - What this space covers (the space's profile), and rules for every job.
// - Apps in this space: which of the workspace's connected apps are in
//   scope, and what agents here may read and change with each.
// - Work in this space: the recurring jobs, each opened as its own page
//   (?job=<id>) with how you do it: steps, rules, hand-offs, real examples
//   and attached documents. Automate next names the most ready job.
// - Suggested jobs: drafts Context Builder made from emails a person
//   pasted; nothing is added until someone says so. Still not sure? The
//   interview (/interview) suggests a first agent.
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
  .cx { max-width: 1040px; display: grid; gap: 22px; }
  .cx [hidden] { display: none !important; }
  .cx-sec { display: grid; gap: 12px; }
  .cx-sec + .cx-sec { border-top: 1px solid var(--line); padding-top: 22px; }
  .cx-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 12px; }
  .cx-head h2 { margin: 0; font-size: 17px; font-weight: 650; }
  .cx-gap { flex: 1 1 auto; }
  .cx-lead { margin: 0; color: var(--ink-muted); font-size: 13.5px; max-width: 760px; }
  .cx-msrc { font-size: 12.5px; color: var(--ink-faint); }
  .cx-link { font-size: 13px; color: var(--accent-ink); background: none; border: 0; padding: 0; cursor: pointer; text-decoration: none; font-weight: 500; }
  .cx-link:hover { text-decoration: underline; text-underline-offset: 3px; }
  .cx-link.muted { color: var(--ink-muted); }
  .cx-link.danger { color: var(--bad); }
  .cx-btn { display: inline-flex; align-items: center; height: 32px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 13px; text-decoration: none; cursor: pointer; }
  .cx-btn:hover { background: var(--surface); }
  .cx-btn.primary { background: var(--accent-ink); border-color: var(--accent-ink); color: #fff; font-weight: 600; }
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
  /* What this space covers */
  .cx-title { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
  .cx-title h1 { margin: 0; font-size: 24px; font-weight: 650; letter-spacing: -0.01em; }
  .cx-about { margin: 0; font-size: 15px; max-width: 820px; white-space: pre-wrap; }
  .cx-rules { display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: center; font-size: 13px; }
  .cx-rules > b { font-weight: 600; }
  textarea.cx-area { width: 100%; min-height: 90px; font: inherit; font-size: 14px; box-sizing: border-box; }
  .cx-inline { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .cx-inline input, .cx-inline select { flex: 1 1 200px; min-width: 0; }
  .cx-box label { display: grid; gap: 4px; font-size: 12.5px; color: var(--ink-muted); }
  /* Apps in this space */
  .cx-apps { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .cx-app { display: grid; gap: 6px; align-content: start; padding: 14px 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg); min-width: 0; }
  .cx-app.off { border-style: dashed; border-color: color-mix(in srgb, var(--warn) 45%, var(--line)); background: color-mix(in srgb, var(--warn) 5%, var(--bg)); }
  .cx-app-top { display: flex; align-items: center; gap: 8px; }
  .cx-app-top b { font-weight: 600; }
  .cx-app-line { font-size: 13px; color: var(--ink-muted); }
  .cx-app-line b { color: var(--ink); font-weight: 600; }
  .cx-box { display: grid; gap: 10px; padding: 14px 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }
  /* Work in this space */
  .cx-list { display: grid; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
  .cx-job { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; padding: 14px 16px; background: var(--bg); color: inherit; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; text-align: left; font: inherit; cursor: pointer; width: 100%; box-sizing: border-box; }
  .cx-job:last-child { border-bottom: 0; }
  .cx-job:hover { background: var(--surface); }
  .cx-job.next { background: color-mix(in srgb, var(--accent) 6%, var(--bg)); }
  .cx-job-main { flex: 1 1 300px; display: grid; gap: 3px; min-width: 0; }
  .cx-job-main b { font-weight: 600; }
  .cx-job-side { width: 200px; font-size: 13px; color: var(--ink-muted); }
  .cx-job-side.go { color: var(--accent-ink); font-weight: 600; }
  .cx-empty { padding: 16px; border: 1.5px dashed var(--line); border-radius: 12px; color: var(--ink-muted); font-size: 13.5px; }
  .cx-paste { display: grid; gap: 8px; padding: 12px 14px; border-radius: 12px; border: 1.5px dashed var(--line); background: color-mix(in srgb, var(--surface) 60%, var(--bg)); }
  .cx-paste-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .cx-paste-row span { flex: 1 1 320px; color: var(--ink-muted); font-size: 13px; }
  /* One job */
  .cx-crumb { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--ink-muted); }
  .cx-jobpage { display: flex; flex-wrap: wrap; gap: 28px; align-items: flex-start; }
  .cx-jobmain { flex: 999 1 560px; min-width: 0; display: grid; gap: 22px; }
  .cx-aside { flex: 1 1 280px; min-width: 0; display: grid; gap: 12px; padding: 18px; border-radius: 14px; background: color-mix(in srgb, var(--accent) 7%, var(--bg)); border: 1px solid color-mix(in srgb, var(--accent) 25%, var(--line)); }
  .cx-aside > b { font-size: 15px; font-weight: 650; }
  .cx-check { display: grid; gap: 6px; font-size: 13px; }
  .cx-check .yes::before { content: "✓ "; color: var(--good); font-weight: 700; }
  .cx-check .no { color: var(--ink-faint); }
  .cx-check .no::before { content: "○ "; }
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
  @media (max-width: 760px) { .cx-apps, .cx-examples { grid-template-columns: minmax(0, 1fr); } .cx-job-side { width: auto; } }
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
  var banner = null;      // { kind: 'info' | 'bad', text }
  var editing = '';       // the part open for editing: about, rule, addapp, app:<name>, addjob, facts, steps, rule-add, handoff, example, doc
  var openJob = new URLSearchParams(location.search).get('job') || '';
  var pasteOpen = false;
  var busy = false;
  var drafting = '';        // the job whose steps Context Builder is drafting
  var stepsFromDraft = false; // editing the drafted steps rather than the job's own
  var justAdded = null;     // { id, reason }: a suggestion just added, for its banner
  var who = {};             // job id -> { mode: 'new' | 'agent', agent }: who should do it
  var viewingDoc = null;    // { id, text } | null: space document open for inline preview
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
    banner = { kind: 'bad', text: err && err.message ? err.message : String(err) };
    render();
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
    return [volumeText(j.volume), j.doneBy ? j.doneBy + ' today' : '', j.apps.map(appTitle).join(', ')].filter(Boolean).join(' · ');
  }
  function plural(n, one, many) {
    return n + ' ' + (n === 1 ? one : many);
  }
  // The instructions an agent built for this job starts with (core/context/jobs.ts jobInstructions).
  function jobInstructions(j) {
    var parts = [];
    if (j.summary) parts.push(j.summary);
    if (j.steps.length) parts.push('How to do it:' + NL + j.steps.map(function (s, i) { return (i + 1) + '. ' + s; }).join(NL));
    var rules = scope.rules.concat(j.rules.map(function (r) { return r.text; }));
    if (rules.length) parts.push('Rules:' + NL + rules.map(function (r) { return '- ' + r; }).join(NL));
    if (j.handoffs.length) parts.push('Hand it to a person when:' + NL + j.handoffs.map(function (h) { return '- ' + h.when + ' ' + String.fromCharCode(8594) + ' ' + h.to; }).join(NL));
    return parts.join(NL + NL);
  }
  function buildFromJob(j) {
    if (!window.leBuildAgent) { location.href = '/agents?build=1'; return; }
    window.leBuildAgent.open({
      displayName: j.name,
      instructions: jobInstructions(j),
      summary: j.summary || '',
      apps: j.apps,
      exampleInputs: j.examples.map(function (e) { return e.input; }),
      jobId: j.id
    });
  }

  // ---- The space page ----
  function bannerHtml() {
    if (!banner) return '';
    return '<div class="cx-banner' + (banner.kind === 'bad' ? ' bad' : '') + '" role="status"><span>' + esc(banner.text) + '</span><span class="cx-gap"></span><button type="button" class="cx-link muted" data-banner-close>Dismiss</button></div>';
  }
  function aboutHtml() {
    var about = scope.profile.about || '';
    var head = '<div class="cx-title"><h1>' + esc(spaceLabel()) + '</h1><span class="cx-msrc">What this space covers</span><span class="cx-gap"></span>' +
      (editing === 'about' ? '' : '<button type="button" class="cx-link" data-edit="about">' + (about ? 'Edit' : 'Write it') + '</button>') + '</div>';
    var body = editing === 'about'
      ? '<textarea class="cx-area" id="cxAbout" maxlength="2000" placeholder="What this space covers, for whom, and what is out of scope.">' + esc(about) + '</textarea>' +
        '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="about">Save</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div>'
      : (about ? '<p class="cx-about">' + esc(about) + '</p>' : '<p class="cx-lead">Not written yet. Say what this space covers and what is out of scope; its agents read it before every run.</p>');
    var rules = '<div class="cx-rules"><b>Shared rules for this space:</b>' +
      (scope.rules.length
        ? scope.rules.map(function (r, i) { return '<span class="cx-chip plain">' + esc(r) + '<button type="button" data-rule-del="' + i + '" aria-label="Remove">' + String.fromCharCode(215) + '</button></span>'; }).join('')
        : (editing === 'rule' ? '' : '<span class="cx-msrc">None yet — rules every agent here must follow (e.g. tone, limits, never-dos).</span>')) +
      (editing === 'rule'
        ? '<span class="cx-inline" style="flex:1 1 320px"><input type="text" id="cxRuleNew" maxlength="300" placeholder="e.g. Never promise a delivery date for EU orders"><button type="button" class="cx-btn primary" data-save="rule">Add</button><button type="button" class="cx-btn" data-cancel>Cancel</button></span>'
        : '<button type="button" class="cx-link" data-edit="rule">+ Add rule</button>') + '</div>';
    return '<section class="cx-sec" id="cx-sec-about">' + head + body + rules + '</section>';
  }
  function nextHtml() {
    var j = scope.automateNext ? jobById(scope.automateNext) : null;
    if (!j) return '';
    return '<div class="cx-banner"><b>Automate next: ' + esc(j.name) + '</b><span class="cx-msrc">' + esc([volumeText(j.volume), 'described', plural(j.examples.length, 'example', 'examples'), j.apps.length ? 'apps connected' : ''].filter(Boolean).join(' · ')) + '</span>' +
      '<span class="cx-gap"></span><button type="button" class="cx-btn primary" data-build="' + esc(j.id) + '">Build an agent for it' + ARROW + '</button></div>';
  }
  function appCardHtml(a) {
    var ready = a.connected && a.keySet;
    var state = !a.connected ? 'Not connected · <a class="cx-link" href="/config?section=apps">Connect</a>' : !a.keySet ? 'Needs its key or sign-in · <a class="cx-link" href="/config?section=apps">Finish</a>' : '';
    var lines = editing === 'app:' + a.appName
      ? '<input type="text" id="cxAppReads" maxlength="200" placeholder="Reads, e.g. orders, customers, products" value="' + esc(a.reads || '') + '">' +
        '<input type="text" id="cxAppChanges" maxlength="200" placeholder="Changes, e.g. refunds (asks you first)" value="' + esc(a.changes || '') + '">' +
        '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save-app="' + esc(a.appName) + '">Save</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div>'
      : '<span class="cx-app-line"><b>Reads</b> ' + esc(a.reads || 'not said yet') + '</span><span class="cx-app-line"><b>Changes</b> ' + esc(a.changes || 'not said yet') + '</span>' +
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
    var body = scope.apps.length
      ? '<div class="cx-apps">' + scope.apps.map(appCardHtml).join('') + '</div>'
      : '<div class="cx-empty">No apps picked for this space yet. Pick the accounts its work uses' + (scope.connectedApps.length ? '' : ', after <a class="cx-link" href="/config?section=apps">connecting them</a>') + '. Until then, Build an agent offers every connected app.</div>';
    return '<section class="cx-sec" id="cx-sec-apps"><div class="cx-head"><h2>Apps in this space</h2><span class="cx-msrc">' + (scope.apps.length ? plural(scope.apps.length, 'app', 'apps') + ' · ' : '') + 'what agents here may read and change</span><span class="cx-gap"></span>' +
      (editing === 'addapp' ? '' : '<button type="button" class="cx-btn" data-edit="addapp">+ Add an app</button>') + '</div>' + adder + body + '</section>';
  }
  function jobRowHtml(j) {
    var r = j.readiness;
    var status = !r.described ? '<span class="cx-chip warn">Steps missing</span>' : '<span class="cx-chip ok">Described · ' + plural(r.examples, 'example', 'examples') + '</span>';
    var side = j.agent
      ? '<span class="cx-job-side">Agent <b style="color:var(--ink)">' + esc(j.agent) + '</b>' + (j.skill ? ' · ' + esc(j.skill) : '') + '</span>'
      : !r.described ? '<span class="cx-job-side go">Describe it' + ARROW + '</span>' : '<span class="cx-job-side go">Not automated · Open' + ARROW + '</span>';
    var next = scope.automateNext === j.id;
    return '<button type="button" class="cx-job' + (next ? ' next' : '') + '" data-open-job="' + esc(j.id) + '"><span class="cx-job-main"><b>' + esc(j.name) + (next ? ' <span class="cx-chip tint">Automate next</span>' : '') + '</b>' +
      '<span class="cx-msrc">' + esc(jobMeta(j) || 'How often, who and which apps: not said yet') + '</span></span>' + status + side + '</button>';
  }
  function workHtml() {
    var adder = editing === 'addjob'
      ? '<div class="cx-box"><div class="cx-inline"><input type="text" id="cxJobName" maxlength="120" placeholder="Name the job as a verb and its object, e.g. Process refund requests"><button type="button" class="cx-btn primary" data-save="addjob">Add</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div></div>'
      : '';
    var body = scope.jobs.length
      ? '<div class="cx-list">' + scope.jobs.map(jobRowHtml).join('') + '</div>'
      : '<div class="cx-empty">No jobs yet. List the recurring work done in this space, like answering order-status emails or processing refunds, or paste a few real emails below and get suggestions.</div>';
    return '<section class="cx-sec" id="cx-sec-work"><div class="cx-head"><h2>Work in this space</h2><span class="cx-msrc">' + (scope.jobs.length ? plural(scope.jobs.length, 'job', 'jobs') + ' · ' : '') + 'the recurring work, and how far each is described</span><span class="cx-gap"></span>' +
      (editing === 'addjob' ? '' : '<button type="button" class="cx-btn" data-edit="addjob">+ Add a job</button>') + '</div>' + adder + body + '</section>';
  }
  function suggestionsHtml() {
    var rows = scope.suggestions.map(function (j) {
      return '<div class="cx-rowi"><span><button type="button" class="cx-link" style="font-size:14px;font-weight:600;color:var(--ink)" data-open-job="' + esc(j.id) + '">' + esc(j.name) + '</button><br><span class="cx-msrc">' + esc(j.draft.reason) + '</span></span>' +
        (j.draft.agent ? '<span class="cx-chip tint">From ' + esc(j.draft.agent) + String.fromCharCode(8217) + 's runs</span>' : '<span class="cx-chip tint">From pasted emails</span>') +
        '<button type="button" class="cx-link muted" data-open-job="' + esc(j.id) + '">Preview</button>' +
        '<button type="button" class="cx-btn primary" data-accept="' + esc(j.id) + '">Add as a job</button><button type="button" class="cx-link muted" data-dismiss="' + esc(j.id) + '">Dismiss</button></div>';
    }).join('');
    var paste = pasteOpen
      ? '<textarea class="cx-area" id="cxPasteText" maxlength="30000" placeholder="Paste 3 to 12 real emails, chats or tickets you handled this week."></textarea>' +
        '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="paste"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Reading' + String.fromCharCode(8230) : 'Suggest jobs') + '</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div>'
      : '';
    var box = '<div class="cx-paste"><div class="cx-paste-row"><span>' + (scope.canSuggest
        ? 'Not sure what to list? Paste a few emails or messages you handled this week, and Context Builder suggests the jobs it sees.'
        : 'Suggestions from pasted emails need a model: <a class="cx-link" href="/config?section=models">add a model key</a>.') + '</span>' +
      (scope.canSuggest && !pasteOpen ? '<button type="button" class="cx-btn" data-paste-open>Paste examples</button>' : '') + '</div>' + paste + '</div>';
    var interview = '<div class="cx-paste-row"><span>Still not sure what to build? Answer a few questions about your work and get a suggestion for your first agent.</span><a class="cx-btn" href="/interview">Find your first agent' + ARROW + '</a></div>';
    return '<section class="cx-sec" id="cx-sec-suggested"><div class="cx-head"><h2>Suggested jobs</h2><span class="cx-msrc">Work noticed that is not on your list yet. Nothing is added until you say so.</span></div>' +
      (rows ? '<div class="cx-rows">' + rows + '</div>' : '') + box + interview + '</section>';
  }
  function formatChars(n) {
    if (!n) return '0 chars';
    return n >= 1000 ? Math.round(n / 100) / 10 + 'k chars' : n + ' chars';
  }
  function spaceDocsHtml() {
    var docs = scope.documents || [];
    var adder = editing === 'adddoc'
      ? '<div class="cx-box">' +
          '<label>Title<input type="text" id="cxDocTitle" maxlength="120" placeholder="e.g. Refund Policy 2026"></label>' +
          '<label>Text<textarea class="cx-area" id="cxDocText" style="min-height:110px" placeholder="Paste the policy, price list, contract or SOP text here."></textarea></label>' +
          '<label class="cx-inline" style="display:inline-flex;cursor:pointer"><input type="checkbox" id="cxDocSens"> Mark as Sensitive (Full access agents only)</label>' +
          '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="adddoc">Save document</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div>' +
        '</div>'
      : '';
    var rows = docs.map(function (d) {
      var isOpen = viewingDoc && viewingDoc.id === d.id;
      var row = '<div class="cx-rowi"><span><b>' + esc(d.title) + '</b> <span class="cx-msrc">' + esc(formatChars(d.chars)) + '</span>' +
        (d.sensitive ? ' <span class="cx-chip warn">Sensitive</span>' : '') + '</span>' +
        '<button type="button" class="cx-link" data-doc-view="' + esc(d.id) + '">' + (isOpen ? 'Hide' : 'View') + '</button>' +
        '<button type="button" class="cx-link muted" data-doc-sens="' + esc(d.id) + '">' + (d.sensitive ? 'Unmark sensitive' : 'Mark sensitive') + '</button>' +
        '<button type="button" class="cx-link danger" data-space-doc-del="' + esc(d.id) + '">Remove</button></div>';
      var preview = isOpen ? '<div class="cx-doc-preview"><pre>' + esc(viewingDoc.text) + '</pre></div>' : '';
      return row + preview;
    }).join('');
    var body = docs.length
      ? '<div class="cx-rows">' + rows + '</div>'
      : (adder ? '' : '<div class="cx-empty">No documents yet. Upload a PDF, Markdown or text file (policies, contracts, price lists, SOPs); agents in this space can search and quote them on demand.</div>');
    return '<section class="cx-sec" id="cx-sec-docs"><div class="cx-head"><h2>Documents in this space</h2><span class="cx-msrc">' + (docs.length ? plural(docs.length, 'document', 'documents') + ' · ' : '') + 'policies, contracts and SOPs agents here can search</span><span class="cx-gap"></span>' +
      '<button type="button" class="cx-btn" data-doc-upload>+ Upload file</button>' +
      (editing === 'adddoc' ? '' : '<button type="button" class="cx-btn" data-edit="adddoc">+ Paste text</button>') + '</div>' + adder + body + '</section>';
  }
  function spaceHtml() {
    return bannerHtml() + aboutHtml() + nextHtml() + appsHtml() + workHtml() + spaceDocsHtml() + suggestionsHtml();
  }

  // ---- One job ----
  function factsHtml(j) {
    if (editing === 'facts') {
      var pickFrom = scope.apps.length ? scope.apps : scope.connectedApps;
      var v = j.volume || { count: '', per: 'week' };
      return '<div class="cx-box">' +
        '<label>Name<input type="text" id="cxFName" maxlength="120" value="' + esc(j.name) + '"></label>' +
        '<label>What it is, and what done looks like<textarea class="cx-area" id="cxFSummary" maxlength="600" style="min-height:60px">' + esc(j.summary || '') + '</textarea></label>' +
        '<div class="cx-inline"><label style="flex:1 1 220px">How often<span class="cx-inline"><input type="number" id="cxFCount" min="0" step="any" value="' + esc(String(v.count)) + '" placeholder="8"><select id="cxFPer">' +
          ['day', 'week', 'month'].map(function (p) { return '<option value="' + p + '"' + (v.per === p ? ' selected' : '') + '>' + PER[p] + '</option>'; }).join('') + '</select></span></label>' +
          '<label style="flex:1 1 200px">Done by, today<input type="text" id="cxFDoneBy" maxlength="80" value="' + esc(j.doneBy || '') + '" placeholder="e.g. Lisa"></label></div>' +
        '<label>Starts from<input type="text" id="cxFStarts" maxlength="160" value="' + esc(j.startsFrom || '') + '" placeholder="e.g. an email to support@"></label>' +
        '<div><span class="cx-msrc">Uses these apps</span><div class="cx-inline" style="margin-top:6px">' + (pickFrom.length ? pickFrom.map(function (a) {
          return '<label class="cx-chip plain" style="cursor:pointer;display:inline-flex"><input type="checkbox" name="cxFApp" value="' + esc(a.appName) + '"' + (j.apps.indexOf(a.appName) >= 0 ? ' checked' : '') + '> ' + esc(a.title) + '</label>';
        }).join('') : '<span class="cx-msrc">No apps connected yet.</span>') + '</div></div>' +
        '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="facts">Save</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div></div>';
    }
    var chips = [volumeText(j.volume), j.doneBy ? 'Done by ' + j.doneBy + ' today' : '', j.startsFrom ? 'Starts from: ' + j.startsFrom : '', j.apps.length ? 'Uses: ' + j.apps.map(appTitle).join(', ') : '']
      .filter(Boolean).map(function (t) { return '<span class="cx-chip plain">' + esc(t) + '</span>'; }).join('');
    return '<div class="cx-facts">' + (chips || '<span class="cx-msrc">How often, who does it and which apps: not said yet.</span>') + '<button type="button" class="cx-link" data-edit="facts">Edit</button></div>' +
      (j.summary ? '<p class="cx-lead">' + esc(j.summary) + '</p>' : '');
  }
  function stepsHtml(j) {
    var p = j.proposal && j.proposal.steps && j.proposal.steps.length ? j.proposal : null;
    var lead = 'In your own words. Becomes the agent' + String.fromCharCode(8217) + 's instructions.';
    var body;
    if (editing === 'steps') {
      body = '<textarea class="cx-area" id="cxSteps" style="min-height:140px" placeholder="One step per line, in your own words.">' + esc((stepsFromDraft && p ? p.steps : j.steps).join(NL)) + '</textarea>' +
        '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="steps">Save</button><button type="button" class="cx-btn" data-cancel>Cancel</button><span class="cx-msrc">One step per line.</span></div>';
    } else if (!j.steps.length && p) {
      lead = 'Drafted from the ' + plural(j.examples.length, 'example', 'examples') + '. Correct it rather than write it.';
      body = '<div class="cx-draft"><span class="cx-draft-by">Draft by ' + esc(p.by) + '</span><ol class="cx-steps">' + p.steps.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol>' +
        '<div class="cx-inline"><button type="button" class="cx-btn primary" data-steps-use>Use these steps</button><button type="button" class="cx-btn" data-steps-edit>Edit</button><button type="button" class="cx-link muted" data-steps-own>Write my own</button></div></div>';
    } else if (j.steps.length) {
      body = '<ol class="cx-steps">' + j.steps.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol>';
    } else {
      var canDraft = scope.canSuggest && j.examples.length && !j.draft;
      body = '<div class="cx-empty">Not written yet. Write the steps the way you would explain them to a new teammate' +
        (canDraft ? ', or let Context Builder draft them from the ' + plural(j.examples.length, 'example', 'examples') + '.' : '.') +
        (canDraft ? '<div class="cx-inline" style="margin-top:10px"><button type="button" class="cx-btn primary" data-draft="' + esc(j.id) + '"' + (drafting === j.id ? ' disabled' : '') + '>' + (drafting === j.id ? 'Drafting' + String.fromCharCode(8230) : 'Draft the steps') + '</button></div>' : '') + '</div>';
    }
    return '<section class="cx-sec"><div class="cx-head"><h2>How you do it</h2><span class="cx-msrc">' + lead + '</span><span class="cx-gap"></span>' +
      (editing === 'steps' || (!j.steps.length && p) ? '' : '<button type="button" class="cx-link" data-edit="steps">' + (j.steps.length ? 'Edit' : 'Write the steps') + '</button>') + '</div>' + body + '</section>';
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
    return '<section class="cx-sec"><div class="cx-head"><h2>' + (qs.length === 1 ? '1 thing' : qs.length + ' things') + ' the examples don' + String.fromCharCode(8217) + 't show</h2><span class="cx-msrc">Your answers become rules and hand-offs.</span></div>' + cards + '</section>';
  }
  function rulesHtml(j) {
    var rows = j.rules.map(function (r, i) {
      return '<div class="cx-rowi"><span>' + esc(r.text) + '</span>' + (r.from === 'correction' ? '<span class="cx-chip ok">Verified · from your correction</span>' : '<span class="cx-chip">Added by you</span>') +
        '<button type="button" class="cx-link danger" data-jrule-del="' + i + '">Remove</button></div>';
    }).join('');
    var add = editing === 'rule-add'
      ? '<div class="cx-inline"><input type="text" id="cxJRule" maxlength="400" placeholder="e.g. Shipping is refunded only when the item arrived broken"><button type="button" class="cx-btn primary" data-save="rule-add">Add</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div>'
      : '';
    return '<section class="cx-sec"><div class="cx-head"><h2>Rules</h2><span class="cx-msrc">' + (scope.rules.length ? 'Plus ' + plural(scope.rules.length, 'shared rule', 'shared rules') + ' in ' + esc(spaceLabel()) : 'Only for this job') + '</span><span class="cx-gap"></span>' +
      (editing === 'rule-add' ? '' : '<button type="button" class="cx-link" data-edit="rule-add">+ Add a rule</button>') + '</div>' + (rows ? '<div class="cx-rows">' + rows + '</div>' : '') + add + '</section>';
  }
  function handoffsHtml(j) {
    var rows = j.handoffs.map(function (h, i) {
      return '<div class="cx-rowi"><span>' + esc(h.when) + '</span><span class="cx-msrc">' + String.fromCharCode(8594) + ' ' + esc(h.to) + '</span><button type="button" class="cx-link danger" data-handoff-del="' + i + '">Remove</button></div>';
    }).join('');
    var add = editing === 'handoff'
      ? '<div class="cx-inline"><input type="text" id="cxHWhen" maxlength="300" placeholder="When, e.g. the refund is over $200"><input type="text" id="cxHTo" maxlength="120" placeholder="To whom, e.g. Lisa approves"><button type="button" class="cx-btn primary" data-save="handoff">Add</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div>'
      : '';
    return '<section class="cx-sec"><div class="cx-head"><h2>Hand it to a person when</h2><span class="cx-gap"></span>' + (editing === 'handoff' ? '' : '<button type="button" class="cx-link" data-edit="handoff">+ Add</button>') + '</div>' +
      (rows ? '<div class="cx-rows">' + rows + '</div>' : (add ? '' : '<p class="cx-lead">Nothing yet. Say when the agent should stop and ask someone.</p>')) + add + '</section>';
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
      ? '<div class="cx-box"><textarea class="cx-area" id="cxExIn" maxlength="4000" style="min-height:70px" placeholder="What came in: the customer' + String.fromCharCode(8217) + 's message or the request"></textarea><input type="text" id="cxExOut" maxlength="2000" placeholder="What you did about it">' +
        '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="example">Add</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div></div>'
      : '';
    return '<section class="cx-sec"><div class="cx-head"><h2>Examples</h2><span class="cx-msrc">' + (fromRuns ? 'Real requests from the agent' + String.fromCharCode(8217) + 's runs.' : 'Real ones you handled.') + ' Become the agent' + String.fromCharCode(8217) + 's first tests.</span><span class="cx-gap"></span>' +
      (editing === 'example' ? '' : '<button type="button" class="cx-link" data-edit="example">+ Add an example</button>') + '</div>' +
      (cards ? '<div class="cx-examples">' + cards + '</div>' : (add ? '' : '<p class="cx-lead">None yet. Add two or three real ones, including one you said no to.</p>')) + add + '</section>';
  }
  function docsHtml(j) {
    var titleOf = function (id) { var d = scope.documents.filter(function (x) { return x.id === id; })[0]; return d ? d.title : 'Removed document'; };
    var chips = j.docs.map(function (id) { return '<span class="cx-chip plain">' + esc(titleOf(id)) + '<button type="button" data-doc-del="' + esc(id) + '" aria-label="Detach">' + String.fromCharCode(215) + '</button></span>'; }).join('');
    var others = scope.documents.filter(function (d) { return j.docs.indexOf(d.id) < 0; });
    var add = editing === 'doc'
      ? '<div class="cx-inline">' + (others.length ? '<select id="cxDocPick">' + others.map(function (d) { return '<option value="' + esc(d.id) + '">' + esc(d.title) + '</option>'; }).join('') + '</select><button type="button" class="cx-btn primary" data-save="doc">Attach</button>' : '') +
        '<button type="button" class="cx-btn" data-doc-upload>Upload a file</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div>'
      : '';
    return '<section class="cx-sec"><div class="cx-head"><h2>Attached</h2><span class="cx-msrc">Policies, price lists or SOPs this job follows</span><span class="cx-gap"></span>' + (editing === 'doc' ? '' : '<button type="button" class="cx-link" data-edit="doc">+ Attach a document</button>') + '</div>' +
      (chips ? '<div class="cx-inline">' + chips + '</div>' : '') + add + '</section>';
  }
  function asideHtml(j) {
    var r = j.readiness;
    var check = '<div class="cx-check">' +
      '<span class="' + (r.described ? 'yes' : 'no') + '">Steps written</span>' +
      '<span class="' + (j.rules.length || j.handoffs.length ? 'yes' : 'no') + '">' + plural(j.rules.length, 'rule', 'rules') + ', ' + plural(j.handoffs.length, 'hand-off', 'hand-offs') + '</span>' +
      '<span class="' + (r.examples ? 'yes' : 'no') + '">' + plural(r.examples, 'example', 'examples') + '</span>' +
      (j.proposal && j.proposal.questions && j.proposal.questions.length ? '<span class="no">' + plural(j.proposal.questions.length, 'question', 'questions') + ' to answer</span>' : '') +
      '<span class="' + (r.appsMissing.length ? 'no' : 'yes') + '">' + (j.apps.length ? (r.appsMissing.length ? 'Not ready: ' + esc(r.appsMissing.map(appTitle).join(', ')) : esc(j.apps.map(appTitle).join(' and ')) + ' connected') : 'No apps needed') + '</span></div>';
    if (j.agent) {
      if (j.agentMissing) {
        return '<aside class="cx-aside"><b>Agent removed</b>' +
          '<p class="cx-msrc" style="margin:0">Previously linked to <b>' + esc(j.agent) + '</b>, which no longer exists. Unlink it to build a new agent or assign another one.</p>' +
          check +
          '<button type="button" class="cx-btn primary" style="justify-content:center" data-unlink="' + esc(j.id) + '" data-unlink-now="1">Unlink agent</button></aside>';
      }
      var targetHref = '/agents/config?agent=' + encodeURIComponent(j.agent) + (j.skill ? '&tab=skills' : '');
      var skillNote = j.skill ? '<p class="cx-msrc" style="margin:0">Runs as skill <code style="font-size:12px">' + esc(j.skill) + '</code> on <b>' + esc(j.agent) + '</b>.</p>' : '';
      return '<aside class="cx-aside"><b>Done by an agent</b>' + skillNote + check + '<a class="cx-btn primary" style="justify-content:center" href="' + targetHref + '">Open ' + esc(j.agent) + (j.skill ? ' skills' : '') + ARROW + '</a>' +
        '<p class="cx-msrc" style="margin:0">Changed how you do it? Update the agent' + String.fromCharCode(8217) + 's instructions on Setup or Skills, or teach it on Evaluate (taught rules sync back here).</p>' +
        '<div><button type="button" class="cx-link muted" data-unlink="' + esc(j.id) + '">Unlink agent</button></div></aside>';
    }
    if (j.draft) return '<aside class="cx-aside"><b>Suggested</b><p class="cx-msrc" style="margin:0">Add it as a job first, then write how you do it.</p></aside>';
    var c = whoOf(j);
    var agentLabel = function (a) { return a.displayName || a.name; };
    var choice = scope.agents.length
      ? '<div class="cx-who-list" role="radiogroup" aria-label="Who should do this job?">' +
          '<label class="cx-who' + (c.mode === 'agent' ? ' on' : '') + '"><span class="cx-who-top"><input type="radio" name="cxWho" value="agent"' + (c.mode === 'agent' ? ' checked' : '') + '><b>Add it to an agent</b>' + (j.fromAgent ? '<span class="cx-chip tint">Suggested</span>' : '') + '</span>' +
            '<select id="cxWhoAgent" aria-label="Which agent">' + scope.agents.map(function (a) { return '<option value="' + esc(a.name) + '"' + (a.name === c.agent ? ' selected' : '') + '>' + esc(agentLabel(a)) + '</option>'; }).join('') + '</select>' +
            '<span class="cx-msrc">' + (j.fromAgent && c.agent === j.fromAgent ? 'These requests already reach it. ' : '') + 'It gets this as one more skill, with no hand-off between agents.</span></label>' +
          '<label class="cx-who' + (c.mode === 'new' ? ' on' : '') + '"><span class="cx-who-top"><input type="radio" name="cxWho" value="new"' + (c.mode === 'new' ? ' checked' : '') + '><b>Build a new agent</b></span>' +
            '<span class="cx-msrc">Keeps the other agents focused. This one gets its own instructions and tests.</span></label></div>'
      : '';
    var go = !r.described ? '<button type="button" class="cx-btn" style="justify-content:center" disabled>Write the steps first</button>'
      : c.mode === 'agent' ? '<button type="button" class="cx-btn primary" style="justify-content:center" data-give="' + esc(j.id) + '">Add it to ' + esc(c.agent) + '</button>'
      : '<button type="button" class="cx-btn primary" style="justify-content:center" data-build="' + esc(j.id) + '">Build an agent for this job</button>';
    var after = c.mode === 'agent'
      ? 'It becomes a skill of ' + esc(c.agent) + ': the steps, rules and hand-offs it follows when a request like this comes in. The examples join its tests.'
      : 'Its instructions come from the steps, rules and hand-offs; its tools from this job' + String.fromCharCode(8217) + 's apps; its first tests from the examples. It starts by asking you before anything that changes something.';
    return '<aside class="cx-aside"><b>' + (scope.agents.length ? 'Who should do this job?' : r.ready ? 'Ready to automate' : 'Before you automate') + '</b>' + choice + check + go +
      '<p class="cx-msrc" style="margin:0">' + after + '</p></aside>';
  }
  function jobHtml(j) {
    var status = j.draft ? '<span class="cx-chip tint">Suggested</span>' : !j.readiness.described ? '<span class="cx-chip warn">Steps missing</span>' : '';
    var draftBar = j.draft
      ? '<div class="cx-banner"><b>Suggested by ' + esc(j.draft.by) + '</b><span class="cx-msrc">' + esc(j.draft.reason) + '</span><span class="cx-gap"></span><button type="button" class="cx-btn primary" data-accept="' + esc(j.id) + '">Add as a job</button><button type="button" class="cx-link muted" data-dismiss="' + esc(j.id) + '">Dismiss</button></div>'
      : '';
    var head = editing === 'facts' ? '' : '<div class="cx-title"><h1>' + esc(j.name) + '</h1>' + status + '</div>';
    var added = justAdded && justAdded.id === j.id
      ? '<div class="cx-banner added"><b>Added from a suggestion</b><span class="cx-msrc">' + esc(justAdded.reason) + ' Check what was filled in.</span><span class="cx-gap"></span><button type="button" class="cx-link muted" data-added-close>Dismiss</button></div>'
      : '';
    return bannerHtml() + added +
      '<div class="cx-crumb"><button type="button" class="cx-link" data-back>' + String.fromCharCode(8592) + ' ' + esc(spaceLabel()) + '</button><span>/</span><span>' + esc(j.name) + '</span></div>' + draftBar +
      '<div class="cx-jobpage"><div class="cx-jobmain"><section class="cx-sec">' + head + factsHtml(j) + '</section>' + stepsHtml(j) + questionsHtml(j) + rulesHtml(j) + handoffsHtml(j) + examplesHtml(j) + docsHtml(j) +
      '<div><button type="button" class="cx-link danger" data-job-del="' + esc(j.id) + '">Remove this job</button></div></div>' + asideHtml(j) + '</div>';
  }

  function render() {
    updateSpacePill();
    if (!scope) return;
    var j = openJob ? jobById(openJob) : null;
    if (openJob && !j) { openJob = ''; setUrl(true); }
    page.innerHTML = j ? jobHtml(j) : spaceHtml();
  }
  function setUrl(replace) {
    var u = new URL(location.href);
    if (openJob) u.searchParams.set('job', openJob); else u.searchParams.delete('job');
    if (u.toString() === location.href) return;
    if (replace) history.replaceState(null, '', u.toString()); else history.pushState(null, '', u.toString());
  }
  function goJob(id) {
    openJob = id || '';
    editing = '';
    banner = null;
    setUrl();
    render();
    var sc = document.querySelector('.le-scroll');
    if (sc) sc.scrollTop = 0;
  }
  function reload() {
    return api('GET', '/context/scope').then(function (d) { scope = d; render(); }).catch(function (err) {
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
  function draftSteps(id) {
    drafting = id;
    render();
    return api('POST', '/context/jobs/' + id + '/draft', {}).then(function () { drafting = ''; return reload(); }).catch(fail);
  }
  function saveJob(j, patch) {
    return api('PUT', '/context/jobs/' + j.id, patch).then(function () { editing = ''; return reload(); }).catch(fail);
  }
  function val(id) {
    var el = document.getElementById(id);
    return el ? el.value.trim() : '';
  }
  function focusEditor() {
    var el = page.querySelector('textarea, input[type="text"], select');
    if (el) el.focus();
  }

  // ---- Clicks ----
  page.addEventListener('click', function (e) {
    var t = e.target.closest('button');
    if (!t) return;
    var j = openJob ? jobById(openJob) : null;
    var id;
    if (t.hasAttribute('data-banner-close')) { banner = null; render(); return; }
    if (t.hasAttribute('data-cancel')) { editing = ''; pasteOpen = false; stepsFromDraft = false; render(); return; }
    if ((id = t.getAttribute('data-edit'))) { editing = id; render(); focusEditor(); return; }
    if ((id = t.getAttribute('data-open-job'))) { goJob(id); return; }
    if (t.hasAttribute('data-back')) { goJob(''); return; }
    if ((id = t.getAttribute('data-build'))) { var bj = jobById(id); if (bj) buildFromJob(bj); return; }
    if (t.hasAttribute('data-paste-open')) { pasteOpen = true; render(); focusEditor(); return; }
    if ((id = t.getAttribute('data-accept'))) {
      var sug = jobById(id);
      api('POST', '/context/jobs/' + id + '/accept', {}).then(function () {
        justAdded = { id: id, reason: sug && sug.draft ? sug.draft.reason : '' };
        openJob = id;
        setUrl();
        return reload();
      }).then(function () {
        // Context Builder drafts the steps from its examples straight away.
        var nj = jobById(id);
        if (scope.canSuggest && nj && nj.examples.length && !nj.steps.length && !nj.proposal) draftSteps(id);
      }).catch(fail);
      return;
    }
    if (t.hasAttribute('data-added-close')) { justAdded = null; render(); return; }
    if ((id = t.getAttribute('data-draft'))) { draftSteps(id); return; }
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
    if (j && t.hasAttribute('data-steps-own')) {
      api('POST', '/context/jobs/' + j.id + '/steps/discard', {}).then(function () { stepsFromDraft = false; editing = 'steps'; return reload(); }).then(focusEditor).catch(fail);
      return;
    }
    if (j && (id = t.getAttribute('data-answer'))) {
      var parts = id.split(':');
      api('POST', '/context/jobs/' + j.id + '/answer', { question: Number(parts[0]), option: Number(parts[1]) }).then(reload).catch(fail);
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
      var rules = scope.rules.filter(function (_, i) { return String(i) !== id; });
      api('PUT', '/context/scope/rules', { rules: rules }).then(function (d) { scope = d; render(); }).catch(fail);
      return;
    }
    if ((id = t.getAttribute('data-app-del'))) {
      var left = scope.apps.filter(function (a) { return a.appName !== id; });
      api('PUT', '/context/scope/apps', { apps: left }).then(function (d) { scope = d; render(); }).catch(fail);
      return;
    }
    if ((id = t.getAttribute('data-save-app'))) {
      var apps = scope.apps.map(function (a) { return a.appName === id ? { appName: a.appName, reads: val('cxAppReads'), changes: val('cxAppChanges') } : a; });
      api('PUT', '/context/scope/apps', { apps: apps }).then(function (d) { scope = d; editing = ''; render(); }).catch(fail);
      return;
    }
    if (j && (id = t.getAttribute('data-jrule-del')) !== null) { saveJob(j, { rules: j.rules.filter(function (_, i) { return String(i) !== id; }) }); return; }
    if (j && (id = t.getAttribute('data-handoff-del')) !== null) { saveJob(j, { handoffs: j.handoffs.filter(function (_, i) { return String(i) !== id; }) }); return; }
    if (j && (id = t.getAttribute('data-example-del')) !== null) { saveJob(j, { examples: j.examples.filter(function (_, i) { return String(i) !== id; }) }); return; }
    if (j && (id = t.getAttribute('data-doc-del'))) { saveJob(j, { docs: j.docs.filter(function (d) { return d !== id; }) }); return; }
    if ((id = t.getAttribute('data-doc-view'))) {
      if (viewingDoc && viewingDoc.id === id) { viewingDoc = null; render(); return; }
      api('GET', '/context/library/' + encodeURIComponent(id)).then(function (d) {
        viewingDoc = { id: id, text: d.text || '' };
        render();
      }).catch(fail);
      return;
    }
    if ((id = t.getAttribute('data-doc-sens'))) {
      var curDoc = scope && scope.documents ? scope.documents.filter(function (d) { return d.id === id; })[0] : null;
      if (!curDoc) return;
      api('PUT', '/context/library/' + encodeURIComponent(id), { sensitive: !curDoc.sensitive }).then(reload).catch(fail);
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
    if (t.hasAttribute('data-doc-upload')) { document.getElementById('cxDocFile').click(); return; }
    if ((id = t.getAttribute('data-save'))) { save(id, j); return; }
  });
  function save(what, j) {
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
    } else if (what === 'addjob') {
      var jn = val('cxJobName');
      if (!jn) return;
      api('POST', '/context/jobs', { name: jn }).then(function (d) { editing = ''; openJob = d.job.id; setUrl(); return reload(); }).catch(fail);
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
    } else if (j && what === 'facts') {
      var count = Number(val('cxFCount'));
      saveJob(j, {
        name: val('cxFName'),
        summary: val('cxFSummary'),
        volume: count > 0 ? { count: count, per: val('cxFPer') } : null,
        doneBy: val('cxFDoneBy'),
        startsFrom: val('cxFStarts'),
        apps: [].map.call(page.querySelectorAll('input[name="cxFApp"]:checked'), function (x) { return x.value; })
      });
    } else if (j && what === 'steps') {
      var steps = document.getElementById('cxSteps').value.split(NL).map(function (s) { return s.trim(); }).filter(Boolean);
      var fromDraft = stepsFromDraft && j.proposal && j.proposal.steps && j.proposal.steps.length;
      stepsFromDraft = false;
      (fromDraft ? api('POST', '/context/jobs/' + j.id + '/steps/discard', {}) : Promise.resolve()).then(function () { return saveJob(j, { steps: steps }); }).catch(fail);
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
      var dSensEl = document.getElementById('cxDocSens');
      if (!dTitle || !dText) return;
      api('POST', '/context/library', { title: dTitle, type: 'other', tag: 'documents', text: dText, sensitive: Boolean(dSensEl && dSensEl.checked) }).then(function () { editing = ''; return reload(); }).catch(fail);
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
      if (j) return saveJob(j, { docs: j.docs.concat([d.document.id]) });
      return reload();
    }).catch(fail);
  });

  window.addEventListener('popstate', function () {
    openJob = new URLSearchParams(location.search).get('job') || '';
    editing = '';
    render();
  });
  if (window.leShell && window.leShell.spacesReady) window.leShell.spacesReady.then(render);
  document.addEventListener('le-space-change', function () {
    banner = null;
    editing = '';
    viewingDoc = null;
    if (openJob) { openJob = ''; setUrl(true); }
    reload();
  });
  reload();
})();
</script>
</body>
</html>
`
