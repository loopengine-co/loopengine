// The console's Context page (/context): a space's scope, the way its
// agents should see it.
//
// - What this space covers (the space's profile), and rules for every job.
// - Apps in this space: which of the workspace's connected apps are in
//   scope, and what agents here may read and change with each.
// - Work in this space: the recurring jobs, each opened as its own page
//   (?job=<id>) with how you do it: steps, rules, hand-offs, real examples
//   and attached documents. Automate next names the most ready job.
// - Documents, and the memory agents here share.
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
  .cx { max-width: 1040px; display: grid; gap: 22px; }
  .cx [hidden] { display: none !important; }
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
  .cx-rules { display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: center; font-size: 13px; }
  .cx-rules > b { font-weight: 600; }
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
  .cx-job.next { background: color-mix(in srgb, var(--accent) 6%, var(--bg)); }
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
  /* The job's result and usual steps: what must be true when done, and the guide to get there. */
  .cx-sec.cx-resultcard { gap: 12px; padding: 18px 20px; border: 1.5px solid color-mix(in srgb, var(--accent) 55%, var(--line)); border-radius: 14px; background: color-mix(in srgb, var(--accent) 4%, var(--bg)); }
  .cx-resultcard + .cx-sec { border-top: 0; padding-top: 0; }
  .cx-resultcard > .cx-head h2 { font-size: 18px; }
  .cx-resultcard > .cx-head + .cx-draft, .cx-resultcard > .cx-head + .cx-empty { padding: 0; border: 0; background: none; }
  .cx-result { margin: 0; font-size: 15.5px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; }
  .cx-sec.cx-stepcard { gap: 16px; padding: 20px 22px; border: 1.5px solid color-mix(in srgb, var(--accent) 55%, var(--line)); border-radius: 14px; box-shadow: 0 6px 20px color-mix(in srgb, var(--accent) 9%, transparent); }
  .cx-stepcard + .cx-sec { border-top: 0; padding-top: 0; }
  .cx-stepcard > .cx-head h2 { font-size: 20px; }
  .cx-stepcard > .cx-head + .cx-draft, .cx-stepcard > .cx-head + .cx-empty { padding: 0; border: 0; background: none; }
  .cx-steps { margin: 0; padding: 0; list-style: none; counter-reset: step; display: grid; gap: 12px; }
  .cx-steps > li { counter-increment: step; position: relative; min-height: 26px; padding: 2px 0 0 38px; box-sizing: border-box; font-size: 15px; line-height: 1.5; overflow-wrap: anywhere; }
  .cx-steps > li::before { content: counter(step); position: absolute; left: 0; top: 0; width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; font-size: 13px; font-weight: 650; line-height: 1; color: var(--accent-ink); background: color-mix(in srgb, var(--accent) 14%, var(--bg)); }
  .cx-substeps { margin: 6px 0 0; padding-left: 20px; display: grid; gap: 4px; font-size: 14px; line-height: 1.48; color: var(--ink-muted); }
  ol.cx-substeps { list-style: decimal; }
  ul.cx-substeps { list-style: disc; }
  .cx-substeps li { padding: 0; min-height: 0; overflow-wrap: anywhere; }
  .cx-substeps li::marker { color: var(--accent-ink); font-weight: 600; }
  .cx-subline { margin: 4px 0 0; font-size: 14px; line-height: 1.48; color: var(--ink-muted); }
  .cx-rows { display: grid; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
  /* A memory: its tick, its text, and Edit on the right, also on a phone. */
  .cx-rowi.cx-mem { flex-wrap: nowrap; align-items: flex-start; }
  .cx-mem label { flex: 1; min-width: 0; display: flex; align-items: flex-start; gap: 10px; cursor: pointer; }
  .cx-mem input { flex: none; width: 16px; height: 16px; margin: 2px 0 0; accent-color: var(--accent); cursor: pointer; }
  .cx-mem label > span { display: grid; gap: 2px; min-width: 0; overflow-wrap: anywhere; }
  .cx-mem.off .cx-mem-text { opacity: .45; }
  .cx-rowi { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 10px 14px; border-bottom: 1px solid var(--line); }
  .cx-rowi:last-child { border-bottom: 0; }
  .cx-used { display: grid; grid-template-columns: 170px minmax(0, 1fr); gap: 6px 16px; padding: 10px 14px; border-bottom: 1px solid var(--line); font-size: 13.5px; }
  .cx-used:last-child { border-bottom: 0; }
  .cx-used b { display: block; font-weight: 600; }
  .cx-used ul, .cx-used p { margin: 0; min-width: 0; overflow-wrap: anywhere; }
  .cx-used ul { padding-left: 18px; display: grid; align-content: start; gap: 6px; }
  .cx-used li::marker { color: var(--accent); }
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
    .cx-job-side { width: auto; }
    .cx-used { grid-template-columns: minmax(0, 1fr); }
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
  var CR = String.fromCharCode(13);
  var TAB = String.fromCharCode(9);
  var BUL = String.fromCharCode(8226);
  var FULL_COLON = String.fromCharCode(65306);
  var ARROW = ' ' + String.fromCharCode(8594);

  function lineIndent(s) {
    var n = 0;
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (ch === ' ') n += 1;
      else if (ch === TAB) n += 2;
      else break;
    }
    return n;
  }
  function stripOrderedPrefix(s) {
    var m = s.match(/^[0-9]+[.)][ ]+(.+)$/);
    return m ? m[1].trim() : null;
  }
  function stripBulletPrefix(s) {
    var c = s.charAt(0);
    if ((c === '-' || c === '*' || c === BUL) && s.length > 1 && (s.charAt(1) === ' ' || s.charAt(1) === TAB)) {
      return s.slice(2).trim();
    }
    return null;
  }
  function parseStepsInput(raw) {
    var lines = String(raw || '').split(CR).join('').split(NL);
    var minIndent = Infinity;
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].trim()) {
        var ind = lineIndent(lines[i]);
        if (ind < minIndent) minIndent = ind;
      }
    }
    if (!isFinite(minIndent)) return [];
    var out = [];
    for (var j = 0; j < lines.length; j++) {
      var trimmed = lines[j].trim();
      if (!trimmed) continue;
      var ind = lineIndent(lines[j]) - minIndent;
      var prev = out.length ? out[out.length - 1] : null;
      var prevLines = prev ? prev.split(NL) : [];
      var prevHead = prevLines.length ? prevLines[0] : '';
      var headLast = prevHead ? prevHead.charAt(prevHead.length - 1) : '';
      var prevEndsColon = headLast === ':' || headLast === FULL_COLON;
      var prevSubIsBullet = prevLines.length <= 1 || stripBulletPrefix(prevLines[prevLines.length - 1].trim()) !== null;
      if (prev && (ind > 0 || (prevEndsColon && prevSubIsBullet && stripBulletPrefix(trimmed) !== null))) {
        out[out.length - 1] = prev + NL + '  ' + trimmed;
      } else {
        var cleaned = stripOrderedPrefix(trimmed);
        if (cleaned === null) cleaned = stripBulletPrefix(trimmed);
        out.push(cleaned !== null ? cleaned : trimmed);
      }
    }
    return out;
  }
  function renderStepItem(step) {
    var lines = String(step || '').split(CR).join('').split(NL).map(function (l) { return l.trim(); }).filter(Boolean);
    if (!lines.length) return '';
    if (lines.length === 1) return '<li>' + esc(lines[0]) + '</li>';
    var html = '<li><div>' + esc(lines[0]) + '</div>';
    var i = 1;
    while (i < lines.length) {
      var ord = stripOrderedPrefix(lines[i]);
      if (ord !== null) {
        html += '<ol class="cx-substeps">';
        while (i < lines.length) {
          var o = stripOrderedPrefix(lines[i]);
          if (o === null) break;
          html += '<li>' + esc(o) + '</li>';
          i++;
        }
        html += '</ol>';
        continue;
      }
      var bul = stripBulletPrefix(lines[i]);
      if (bul !== null) {
        html += '<ul class="cx-substeps">';
        while (i < lines.length) {
          var b = stripBulletPrefix(lines[i]);
          if (b === null) break;
          html += '<li>' + esc(b) + '</li>';
          i++;
        }
        html += '</ul>';
        continue;
      }
      html += '<div class="cx-subline">' + esc(lines[i]) + '</div>';
      i++;
    }
    return html + '</li>';
  }
  var PER = { day: 'a day', week: 'a week', month: 'a month' };

  var scope = null;       // GET /context/scope
  var banner = null;      // { kind: 'info' | 'bad', text, href?, label? }
  var editing = '';       // the part open for editing: about, rule, addapp, app:<name>, addjob, facts, tools, result, steps, rule-add, handoff, example, doc
  var openJob = new URLSearchParams(location.search).get('job') || '';
  var pasteOpen = false;
  var busy = false;
  var building = '';        // the job an agent is being created for
  var drafting = '';        // the job whose result/steps Context Builder is drafting
  var choosing = '';        // the job Context Builder is suggesting a model for
  var resultFromDraft = false; // editing the drafted result rather than the job's own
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
  function agentDisplay(name) {
    var a = scope && scope.agents ? scope.agents.filter(function (x) { return x.name === name; })[0] : null;
    return (a && a.displayName) || name;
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
  var MAX_RULES = 20;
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
    var hasAgents = scope.agents && scope.agents.length > 0;
    var meta = [j.result ? 'result set' : '', j.steps.length ? plural(j.steps.length, 'step', 'steps') : (!j.result ? 'described' : ''), j.examples.length ? plural(j.examples.length, 'example', 'examples') : '', j.apps.length ? 'apps connected' : '',
      !hasAgents && j.startsOn && !j.startsOn.keyMissing ? 'on ' + modelName(j.startsOn) : ''].filter(Boolean).join(' · ');
    var ready = '<div class="cx-banner"><b>Automate next: ' + esc(j.name) + '</b><span class="cx-msrc">' + esc(meta) + '</span><span class="cx-gap"></span>';
    if (hasAgents) return ready + '<button type="button" class="cx-btn primary" data-open-job="' + esc(j.id) + '">Review &amp; automate' + ARROW + '</button></div>';
    if (noModel(j)) return ready + ADD_KEY + '</div>';
    return ready + '<button type="button" class="cx-link muted" data-open-job="' + esc(j.id) + '">Review</button>' +
      '<button type="button" class="cx-btn primary" data-build="' + esc(j.id) + '"' + (building ? ' disabled' : '') + '>' + (building === j.id ? 'Creating the agent' + String.fromCharCode(8230) : 'Build an agent for it') + '</button></div>';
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
    var toolCount = Object.keys(j.tools || {}).reduce(function (n, k) { return n + (Array.isArray(j.tools[k]) ? j.tools[k].length : 0); }, 0);
    var statusBits = [];
    if (j.result) statusBits.push('Result set');
    if (j.steps.length) statusBits.push(plural(j.steps.length, 'step', 'steps'));
    if (toolCount) statusBits.push(plural(toolCount, 'tool', 'tools'));
    if (r.examples) statusBits.push(plural(r.examples, 'example', 'examples'));
    var status = !r.described
      ? '<span class="cx-chip warn">Needs result or steps</span>'
      : '<span class="cx-chip ok">' + (statusBits.join(' · ') || 'Ready') + '</span>';
    if (j.agentMissing) status += '<span class="cx-chip warn">Its agent was removed</span>';
    else if (j.link === 'job-changed' || j.link === 'both-changed' || j.link === 'missing') status += '<span class="cx-chip warn">Not on the agent yet</span>';
    var side = j.agent
      ? '<span class="cx-job-side">Agent <b style="color:var(--ink)">' + esc(agentDisplay(j.agent)) + '</b>' + (j.skill ? ' · ' + esc(j.skill) : '') + '</span>'
      : !r.described ? '<span class="cx-job-side go">Open' + ARROW + '</span>' : '<span class="cx-job-side go">Automate' + ARROW + '</span>';
    var next = scope.automateNext === j.id;
    return '<button type="button" class="cx-job' + (next ? ' next' : '') + '" data-open-job="' + esc(j.id) + '"><span class="cx-job-main"><b>' + esc(j.name) + (next ? ' <span class="cx-chip tint">Automate next</span>' : '') + '</b>' +
      (jobMeta(j) ? '<span class="cx-msrc">' + esc(jobMeta(j)) + '</span>' : '') + '</span>' + status + side + '</button>';
  }
  function workHtml() {
    var adder = editing === 'addjob'
      ? '<div class="cx-box">' +
          '<input type="text" id="cxJobName" maxlength="120" placeholder="Job title, e.g. Daily GitHub progress summary">' +
          '<textarea class="cx-area" id="cxJobSummary" maxlength="600" style="min-height:64px" placeholder="Description (optional) ' + String.fromCharCode(8212) + ' add extra context, repos, format, or destination to help AI draft a better result and steps"></textarea>' +
          '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="addjob">' + (scope.canSuggest ? 'Add &amp; draft' : 'Add') + '</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div></div>'
      : '';
    var body = scope.jobs.length
      ? '<div class="cx-list">' + scope.jobs.map(jobRowHtml).join('') + '</div>'
      : '<div class="cx-empty">No jobs yet. Add a recurring job, or paste a few real emails below to extract jobs automatically.</div>';
    return '<section class="cx-sec" id="cx-sec-work"><div class="cx-head"><h2>Work in this space</h2><span class="cx-msrc">' + (scope.jobs.length ? plural(scope.jobs.length, 'job', 'jobs') + ' · ' : '') + 'recurring jobs you can turn into agents or Skills</span><span class="cx-gap"></span>' +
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
    var body = docs.length
      ? '<div class="cx-rows">' + rows + '</div>'
      : (adder ? '' : '<div class="cx-empty">No documents yet. Upload a PDF, Markdown or text file (policies, contracts, price lists, SOPs); agents in this space can search and quote them on demand.</div>');
    return '<section class="cx-sec" id="cx-sec-docs"><div class="cx-head"><h2>Documents in this space</h2><span class="cx-msrc">' + (docs.length ? plural(docs.length, 'document', 'documents') + ' · ' : '') + 'policies, contracts and SOPs agents here can search</span><span class="cx-gap"></span>' +
      '<button type="button" class="cx-btn" data-doc-upload>+ Upload file</button>' +
      (editing === 'adddoc' ? '' : '<button type="button" class="cx-btn" data-edit="adddoc">+ Paste text</button>') + '</div>' + adder + body + '</section>';
  }
  function spaceMemoryHtml() {
    var items = scope.memories || [];
    var budget = scope.memoryBudget || { pinnedChars: 0, maxPinnedChars: 2500 };
    var adder = editing === 'addmem'
      ? '<div class="cx-box">' +
          '<label>What should agents remember?<textarea class="cx-area" id="cxMemContent" maxlength="1000" style="min-height:68px" placeholder="e.g. The support channel in Slack is #cs-help"></textarea></label>' +
          '<label>Key (optional), a short name so adding it again updates this memory<input type="text" id="cxMemKey" maxlength="80" placeholder="e.g. slack.channel"></label>' +
          '<span class="cx-msrc">Never put passwords, API keys or card numbers here.</span>' +
          '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="addmem">Save memory</button><button type="button" class="cx-btn" data-cancel>Cancel</button></div>' +
        '</div>'
      : '';
    // Ticked: every agent here has it in every run. Unticked: agents never see it.
    var rows = items.map(function (m) {
      if (editing === 'mem:' + m.id) {
        return '<div class="cx-rowi"><div class="cx-box" style="flex:1 1 100%;margin:4px 0">' +
          '<label>What should agents remember?<textarea class="cx-area" id="cxMemEditContent" maxlength="1000" style="min-height:68px">' + esc(m.content) + '</textarea></label>' +
          (m.key ? '<span class="cx-msrc">Short name: <code>' + esc(m.key) + '</code></span>' : '') +
          '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="mem:' + esc(m.id) + '">Save</button><button type="button" class="cx-btn" data-cancel>Cancel</button><span class="cx-gap"></span>' +
          '<button type="button" class="cx-link" data-mem-promote="' + esc(m.id) + '">Make it a rule</button>' +
          '<button type="button" class="cx-link danger" data-mem-del="' + esc(m.id) + '">Remove</button></div>' +
        '</div></div>';
      }
      return '<div class="cx-rowi cx-mem' + (m.pinned ? '' : ' off') + '"><label><input type="checkbox" data-mem-on="' + esc(m.id) + '"' + (m.pinned ? ' checked' : '') + '>' +
        '<span><span class="cx-mem-text">' + esc(m.content) + '</span>' + (m.source === 'agent' ? '<span class="cx-msrc">Saved by an agent</span>' : '') + '</span></label>' +
        '<button type="button" class="cx-link muted" data-edit="mem:' + esc(m.id) + '">Edit</button></div>';
    }).join('');
    var body = items.length
      ? '<div class="cx-rows">' + rows + '</div>'
      : (adder ? '' : '<div class="cx-empty">Nothing here yet. Add what every agent in this space should remember, like channel names, IDs and dates.</div>');
    // The limit matters only once it is close.
    var full = budget.pinnedChars >= budget.maxPinnedChars * 0.8
      ? '<p class="cx-sync warn">' + (budget.pinnedChars >= budget.maxPinnedChars ? 'No room left' : 'Almost no room left') + ' in what agents here remember (' + budget.pinnedChars + ' of ' + budget.maxPinnedChars + ' characters). Shorten or untick some.</p>'
      : '';
    return '<section class="cx-sec" id="cx-sec-memory"><div class="cx-head"><h2>Memory in this space</h2><span class="cx-msrc">' + (items.length ? 'Agents here remember what' + String.fromCharCode(8217) + 's ticked. They don' + String.fromCharCode(8217) + 't know about the rest.' : 'What every agent here remembers') + '</span><span class="cx-gap"></span>' +
      (editing === 'addmem' ? '' : '<button type="button" class="cx-btn" data-edit="addmem">+ Add memory</button>') + '</div>' + full + adder + body + '</section>';
  }
  // On a job's page: what it gets from the space. The same things go to AI when it drafts the steps
  // (core/context/job-draft.ts) and to the agent when it runs; of the documents, a draft reads the parts that fit.
  function readMark(j, id) {
    return j.readDocs && j.readDocs.indexOf(id) >= 0 ? ' <span class="cx-chip tint">Read for these steps</span>' : '';
  }
  function docTitle(id) {
    var d = (scope.documents || []).filter(function (x) { return x.id === id; })[0];
    return d ? d.title : 'Removed document';
  }
  function fromSpaceHtml(j) {
    var row = function (name, what, items) {
      return items.length
        ? '<div class="cx-used"><div><b>' + name + '</b><span class="cx-msrc">' + what + '</span></div><ul>' + items.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul></div>'
        : '';
    };
    var about = (scope.profile.about || '').trim();
    var rows = (about ? '<div class="cx-used"><div><b>About</b><span class="cx-msrc">What this space is for</span></div><p>' + esc(about) + '</p></div>' : '') +
      row('Rules', 'Agents always follow these', scope.rules.map(esc)) +
      row('Memory', 'Agents always know these', (scope.memories || []).filter(function (m) { return m.pinned; }).map(function (m) { return esc(m.content); })) +
      row('Apps', 'Agents can be given these', scope.apps.map(function (a) { return esc(a.title); })) +
      row('Documents', 'Read when they fit the job', (scope.documents || []).filter(function (d) { return j.docs.indexOf(d.id) < 0; }).map(function (d) { return esc(d.title) + readMark(j, d.id); }));
    return '<section class="cx-sec" id="cx-from-space"><div class="cx-head"><h2>Used from this space</h2><span class="cx-msrc">Shared by every job in this space</span><span class="cx-gap"></span>' +
      '<button type="button" class="cx-link" data-back>' + (rows ? 'Edit in the space' : 'Add some') + '</button></div>' +
      (rows ? '<div class="cx-rows">' + rows + '</div>' : '<div class="cx-empty">This space has no rules, memory or documents yet.</div>') + '</section>';
  }
  function spaceHtml() {
    return bannerHtml() + aboutHtml() + nextHtml() + appsHtml() + workHtml() + spaceDocsHtml() + spaceMemoryHtml() + suggestionsHtml();
  }

  // ---- One job ----
  function jobToolNames(j) {
    var picked = j.tools || {};
    var count = function (a) { return Array.isArray(picked[a]) ? picked[a].length : 0; };
    return (j.apps || []).concat(Object.keys(picked).filter(function (a) { return count(a) && j.apps.indexOf(a) < 0; }));
  }
  function jobToolsHtml(j) {
    var picked = j.tools || {};
    var names = jobToolNames(j);
    var hasMainDraft = Boolean(j.proposal && (j.proposal.result || (j.proposal.steps && j.proposal.steps.length)));
    var pTools = j.proposal && j.proposal.tools && Object.keys(j.proposal.tools).length && !hasMainDraft ? j.proposal.tools : null;
    var isDrafting = drafting === j.id;
    var hasAnyTools = scope.connectedApps.some(function (a) { return a.tools && a.tools.length; });
    var canSuggestTools = scope.canSuggest && !j.draft && (Boolean(j.result) || j.steps.length > 0) && !pTools && hasAnyTools;
    if (editing === 'tools') {
      var pickFrom = scope.apps.length ? scope.apps : scope.connectedApps;
      // Apps the job already has stay on the list, connected or not, so saving
      // never drops one unseen and it can be taken off here.
      pickFrom = pickFrom.concat(names.filter(function (n) { return !pickFrom.some(function (a) { return a.appName === n; }); })
        .map(function (n) { return { appName: n, title: appTitle(n) }; }));
      var suggest = canSuggestTools
        ? '<button type="button" class="cx-btn" data-draft="' + esc(j.id) + '" data-draft-mode="tools"' + (isDrafting ? ' disabled' : '') + '>' + (isDrafting ? 'Suggesting' + String.fromCharCode(8230) : 'Suggest tools with AI') + '</button>'
        : '';
      return '<div class="cx-box">' + (pickFrom.length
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
        : '<p class="cx-lead">No apps are connected yet. <a class="cx-link" href="/config?section=apps">Connect an app</a> first.</p><div><button type="button" class="cx-btn" data-cancel>Close</button></div>') + '</div>';
    }
    var toolChips = toolPillsHtml(picked);
    var bareApps = names.filter(function (a) { return !Array.isArray(picked[a]) || !picked[a].length; });
    var appChips = bareApps.length ? '<span class="cx-chip plain">Apps: ' + esc(bareApps.map(appTitle).join(', ')) + '</span>' : '';
    var effectiveSkillId = j.skill || j.skillId || (j.proposal && j.proposal.skillId) || '';
    var skillIdChip = effectiveSkillId ? '<span class="cx-chip plain">Skill ID: <code style="font-size:12px">' + esc(effectiveSkillId) + '</code></span>' : '';
    var suggestBtn = canSuggestTools && !toolChips
      ? '<button type="button" class="cx-link" data-draft="' + esc(j.id) + '" data-draft-mode="tools"' + (isDrafting ? ' disabled' : '') + '>' + (isDrafting ? 'Picking tools' + String.fromCharCode(8230) : 'Suggest tools with AI') + '</button>'
      : '';
    var draftBox = pTools
      ? '<div class="cx-draft" style="margin-top:10px"><span class="cx-draft-by">Suggested tools by ' + esc(j.proposal.by) + '</span>' +
          '<div class="cx-facts" style="margin:6px 0">' + toolPillsHtml(pTools) + '</div>' +
          '<div class="cx-inline"><button type="button" class="cx-btn primary" data-steps-use>Use these tools</button><button type="button" class="cx-link muted" data-tools-discard>Dismiss</button></div></div>'
      : '';
    return '<div class="cx-facts">' + skillIdChip + toolChips + appChips +
      '<button type="button" class="cx-link" data-edit="tools">' + (names.length ? 'Edit apps &amp; tools' : '+ Pick apps &amp; tools') + '</button>' +
      suggestBtn + '</div>' + draftBox;
  }
  function factsHtml(j) {
    if (editing === 'facts') {
      return '<div class="cx-box">' +
        '<label>What is the job?<input type="text" id="cxFName" maxlength="120" value="' + esc(j.name) + '"></label>' +
        '<label>Anything else to know? (optional)<textarea class="cx-area" id="cxFSummary" maxlength="600" style="min-height:68px" placeholder="e.g. Check the order first, then write a reply. Post the summary to Slack.">' + esc(j.summary || '') + '</textarea></label>' +
        '<label>Short ID (optional). Names the skill this job becomes on an agent.<input type="text" id="cxFSkillId" maxlength="36" pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="Filled in for you, e.g. refund-requests" value="' + esc(j.skillId || (j.proposal && j.proposal.skillId) || '') + '"></label>' +
        '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="facts">Save</button>' +
          (scope.canSuggest && !j.draft ? '<button type="button" class="cx-btn" data-save="facts-redraft"' + (drafting === j.id ? ' disabled' : '') + '>' + (drafting === j.id ? 'Drafting' + String.fromCharCode(8230) : 'Save &amp; draft again') + '</button>' : '') +
          '<button type="button" class="cx-btn" data-cancel>Cancel</button></div></div>';
    }
    var summaryHtml = j.summary ? '<p class="cx-lead">' + esc(j.summary) + '</p>' : '';
    return summaryHtml + jobToolsHtml(j);
  }
  function resultHtml(j) {
    var p = j.proposal && j.proposal.result ? j.proposal : null;
    var pHasSteps = Boolean(j.proposal && j.proposal.steps && j.proposal.steps.length);
    var canDraft = scope.canSuggest && !j.draft;
    var isDrafting = drafting === j.id;
    var lead = 'The outcome the agent must reach';
    var body;
    if (editing === 'result') {
      body = '<textarea class="cx-area" id="cxResult" maxlength="600" style="min-height:80px" placeholder="e.g. The customer gets a correct refund, or a clear reason why not.">' + esc(resultFromDraft && p ? p.result : (j.result || '')) + '</textarea>' +
        '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="result">Save</button><button type="button" class="cx-btn" data-cancel>Cancel</button><span class="cx-msrc">Say what is true when the job is done, not every click to get there.</span></div>';
    } else if (!j.result && p) {
      lead = pHasSteps ? 'Check this draft' : 'Check this draft: use it, change it, or write your own';
      var hasPTools = Boolean(p.tools && Object.keys(p.tools).length);
      var pToolsOnly = !pHasSteps && hasPTools
        ? '<div class="cx-facts" style="margin:6px 0 8px"><span class="cx-msrc">Uses</span>' + toolPillsHtml(p.tools) + '</div>'
        : '';
      var draftActions = pHasSteps
        ? '<div class="cx-inline"><button type="button" class="cx-btn primary" data-steps-use>' + (hasPTools ? 'Use result, steps &amp; tools' : 'Use result &amp; steps') + '</button><button type="button" class="cx-btn" data-steps-edit>Edit draft</button><span class="cx-msrc">Drafted together with the steps below.</span></div>'
        : '<div class="cx-inline"><button type="button" class="cx-btn primary" data-steps-use>' + (hasPTools ? 'Use this result &amp; tools' : 'Use this result') + '</button><button type="button" class="cx-btn" data-result-edit>Edit</button>' +
            (canDraft ? '<button type="button" class="cx-btn" data-draft="' + esc(j.id) + '" data-draft-mode="all" data-draft-replace="1"' + (isDrafting ? ' disabled' : '') + '>' + (isDrafting ? 'Drafting' + String.fromCharCode(8230) : 'Draft again') + '</button>' : '') +
            '<button type="button" class="cx-link muted" data-result-own>Write my own</button></div>';
      body = '<div class="cx-draft"><span class="cx-draft-by">Drafted by ' + esc(p.by) + '</span><p class="cx-result">' + esc(p.result) + '</p>' +
        (!pHasSteps && p.readDocs && p.readDocs.length ? '<span class="cx-msrc">Read for this draft: ' + esc(p.readDocs.map(docTitle).join(', ')) + '</span>' : '') +
        pToolsOnly + draftActions + '</div>';
    } else if (j.result) {
      var draftNotice = '';
      if (p) {
        var hasPToolsR = Boolean(p.tools && Object.keys(p.tools).length);
        var replaceActions = pHasSteps
          ? '<span class="cx-msrc">Included with the new steps draft below.</span>'
          : '<div class="cx-inline"><button type="button" class="cx-btn primary" data-steps-use>' + (hasPToolsR ? 'Replace result &amp; tools' : 'Replace current result') + '</button><button type="button" class="cx-btn" data-result-edit>Edit draft</button>' +
              (canDraft ? '<button type="button" class="cx-btn" data-draft="' + esc(j.id) + '" data-draft-mode="all" data-draft-replace="1"' + (isDrafting ? ' disabled' : '') + '>' + (isDrafting ? 'Drafting' + String.fromCharCode(8230) : 'Draft again') + '</button>' : '') +
              '<button type="button" class="cx-link muted" data-steps-discard>Keep current</button></div>';
        draftNotice = '<div class="cx-draft" style="margin-top:10px"><span class="cx-draft-by">New draft by ' + esc(p.by) + '</span><p class="cx-result">' + esc(p.result) + '</p>' +
          (!pHasSteps && hasPToolsR ? '<div class="cx-facts" style="margin:6px 0 8px"><span class="cx-msrc">Uses</span>' + toolPillsHtml(p.tools) + '</div>' : '') +
          replaceActions + '</div>';
      }
      body = '<p class="cx-result">' + esc(j.result) + '</p>' + draftNotice;
    } else {
      body = '<div class="cx-empty">' +
        (canDraft
          ? 'Not written yet. Say what should be true when this job is done ' + String.fromCharCode(8212) + ' the agent works toward this even if a step doesn' + String.fromCharCode(8217) + 't fit.'
          : 'Not written yet. Say what should be true when this job is done, or <a class="cx-link" href="/config?section=models">add a model key</a> to draft it with AI.') +
        (canDraft ? '<div class="cx-inline" style="margin-top:10px"><button type="button" class="cx-btn primary" data-draft="' + esc(j.id) + '" data-draft-mode="all"' + (isDrafting ? ' disabled' : '') + '>' + (isDrafting ? 'Drafting' + String.fromCharCode(8230) : (j.steps.length ? 'Draft result with AI' : 'Draft result &amp; steps with AI')) + '</button></div>' : '') + '</div>';
    }
    var regenResultBtn = editing !== 'result' && j.result && canDraft && !p && !j.steps.length
      ? '<button type="button" class="cx-link" data-draft="' + esc(j.id) + '" data-draft-mode="all" data-draft-replace="1"' + (isDrafting ? ' disabled' : '') + '>' + (isDrafting ? 'Drafting' + String.fromCharCode(8230) : 'Draft again with AI') + '</button>'
      : '';
    return '<section class="cx-sec cx-resultcard" id="cx-result-card"><div class="cx-head"><h2>What should be true when it' + String.fromCharCode(8217) + 's done?</h2><span class="cx-msrc">' + lead + '</span><span class="cx-gap"></span>' +
      regenResultBtn +
      (editing === 'result' || (!j.result && p) ? '' : '<button type="button" class="cx-link" data-edit="result">' + (j.result ? 'Edit' : 'Write my own') + '</button>') + '</div>' + body + '</section>';
  }
  function stepsHtml(j) {
    var p = j.proposal && j.proposal.steps && j.proposal.steps.length ? j.proposal : null;
    var canDraft = scope.canSuggest && !j.draft;
    var isDrafting = drafting === j.id;
    var lead = 'Optional guide ' + String.fromCharCode(8212) + ' the agent can adapt if a step doesn' + String.fromCharCode(8217) + 't fit';
    var draftBox = function (replacing) {
      var hasPropResult = Boolean(p.result);
      var pToolsHtml = p.tools && Object.keys(p.tools).length
        ? '<div class="cx-facts" style="margin:8px 0 10px"><span class="cx-msrc">Uses</span>' + toolPillsHtml(p.tools) + '</div>'
        : '';
      var useLabel = replacing
        ? (hasPropResult
            ? (pToolsHtml ? 'Replace result, steps &amp; tools' : 'Replace result &amp; steps')
            : (pToolsHtml ? 'Replace steps &amp; tools' : 'Replace current steps'))
        : (hasPropResult
            ? (pToolsHtml ? 'Use result, steps &amp; tools' : 'Use result &amp; steps')
            : (pToolsHtml ? 'Use these steps &amp; tools' : 'Use these steps'));
      var regenBtn = canDraft
        ? '<button type="button" class="cx-btn" data-draft="' + esc(j.id) + '" data-draft-mode="all" data-draft-replace="1"' + (isDrafting ? ' disabled' : '') + '>' + (isDrafting ? 'Drafting' + String.fromCharCode(8230) : 'Draft again') + '</button>'
        : '';
      var tailBtn = replacing
        ? '<button type="button" class="cx-link muted" data-steps-discard>Keep current</button>'
        : '<button type="button" class="cx-link muted" data-steps-own>Write my own</button>';
      return '<div class="cx-draft"' + (replacing ? ' style="margin-top:12px"' : '') + '><span class="cx-draft-by">' + (replacing ? 'New draft by ' : 'Drafted by ') + esc(p.by) + '</span><ol class="cx-steps">' + p.steps.map(renderStepItem).join('') + '</ol>' +
        (p.readDocs && p.readDocs.length ? '<span class="cx-msrc">Read for this draft: ' + esc(p.readDocs.map(docTitle).join(', ')) + '</span>' : '') + pToolsHtml +
        '<div class="cx-inline"><button type="button" class="cx-btn primary" data-steps-use>' + useLabel + '</button><button type="button" class="cx-btn" data-steps-edit>' + (replacing ? 'Edit draft' : 'Edit') + '</button>' + regenBtn + tailBtn + '</div></div>';
    };
    var body;
    if (editing === 'steps') {
      var resultEdit = stepsFromDraft && p && p.result
        ? '<label>What should be true when it' + String.fromCharCode(8217) + 's done?<textarea class="cx-area" id="cxDraftResult" maxlength="600" style="min-height:68px">' + esc(p.result) + '</textarea></label>'
        : '';
      body = (resultEdit ? '<div class="cx-box">' + resultEdit + '<label>How you normally do it (optional, one step per line; indent for sub-steps)' : '') +
        '<textarea class="cx-area" id="cxSteps" style="min-height:140px" placeholder="One step per line, in your own words. Indent lines (2 spaces) for sub-steps or bullets. Leave empty to let the agent figure out the steps from the result.">' + esc((stepsFromDraft && p ? p.steps : j.steps).join(NL)) + '</textarea>' +
        (resultEdit ? '</label>' : '') +
        '<div class="cx-inline"><button type="button" class="cx-btn primary" data-save="steps">Save</button><button type="button" class="cx-btn" data-cancel>Cancel</button><span class="cx-msrc">One step per line; indent lines for sub-steps or bullets. Optional if the result is set.</span></div>' +
        (resultEdit ? '</div>' : '');
    } else if (!j.steps.length && p) {
      lead = 'Check this draft: use it, change it, or write your own';
      body = draftBox(false);
    } else if (j.steps.length) {
      body = '<ol class="cx-steps">' + j.steps.map(renderStepItem).join('') + '</ol>' + (p ? draftBox(true) : '');
    } else {
      body = '<div class="cx-empty">' +
        (j.result
          ? 'Optional. Since the result is set above, you can build an agent without steps ' + String.fromCharCode(8212) + ' or add steps as a guide.'
          : (canDraft
              ? 'No steps yet. Optional once you describe the result above, or AI can draft them for you to check.'
              : 'No steps yet. Optional once you describe the result above, or <a class="cx-link" href="/config?section=models">add a model key</a> to draft them with AI.')) +
        (canDraft ? '<div class="cx-inline" style="margin-top:10px"><button type="button" class="cx-btn' + (j.result ? '' : ' primary') + '" data-draft="' + esc(j.id) + '" data-draft-mode="all"' + (isDrafting ? ' disabled' : '') + '>' + (isDrafting ? 'Drafting' + String.fromCharCode(8230) : 'Draft steps with AI') + '</button></div>' : '') + '</div>';
    }
    var regenHeaderBtn = editing !== 'steps' && j.steps.length && canDraft && !p
      ? '<button type="button" class="cx-link" data-draft="' + esc(j.id) + '" data-draft-mode="all" data-draft-replace="1"' + (isDrafting ? ' disabled' : '') + '>' + (isDrafting ? 'Drafting' + String.fromCharCode(8230) : 'Draft again with AI') + '</button>'
      : '';
    return '<section class="cx-sec cx-stepcard" id="cx-steps-card"><div class="cx-head"><h2>How you normally do it</h2><span class="cx-msrc">' + lead + '</span><span class="cx-gap"></span>' +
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
    if (!j.rules.length) return '';
    var rows = j.rules.map(function (r, i) {
      return '<div class="cx-rowi"><span>' + esc(r.text) + (r.from === 'correction' ? '<br><span class="cx-msrc">Learned from your correction</span>' : '') + '</span>' +
        '<button type="button" class="cx-link danger" data-jrule-del="' + i + '">Remove</button></div>';
    }).join('');
    return '<section class="cx-sec"><div class="cx-head"><h2>Rules</h2></div><div class="cx-rows">' + rows + '</div></section>';
  }
  function handoffsHtml(j) {
    if (!j.handoffs.length) return '';
    var line = function (h) { return 'When ' + h.when + ' ' + String.fromCharCode(8594) + ' ' + h.to; };
    var rows = j.handoffs.map(function (h, i) {
      return '<div class="cx-rowi"><span>' + esc(line(h)) + '</span><button type="button" class="cx-link danger" data-handoff-del="' + i + '">Remove</button></div>';
    }).join('');
    return '<section class="cx-sec"><div class="cx-head"><h2>Ask a person</h2></div><div class="cx-rows">' + rows + '</div></section>';
  }
  function examplesHtml(j) {
    if (!j.examples.length) return '';
    // Examples a suggestion took from an agent's runs say what the agent did, not the person.
    var fromRuns = Boolean(j.fromAgent || (j.draft && j.draft.agent));
    var cards = j.examples.map(function (e, i) {
      return '<div class="cx-ex"><span class="cx-msrc">Came in' + (e.date ? ' · ' + esc(e.date) : '') + '</span><p>' + esc(e.input) + '</p>' +
        (e.outcome ? '<span class="cx-msrc">' + (fromRuns ? 'What happened' : 'You did') + '</span><p style="color:var(--ink-muted)">' + esc(e.outcome) + '</p>' : '') +
        '<div><button type="button" class="cx-link danger" data-example-del="' + i + '">Remove</button></div></div>';
    }).join('');
    return '<section class="cx-sec"><div class="cx-head"><h2>Examples</h2></div><div class="cx-examples">' + cards + '</div></section>';
  }
  function docsHtml(j) {
    if (!j.docs.length) return '';
    var rows = j.docs.map(function (id) { return '<div class="cx-rowi"><span>' + esc(docTitle(id)) + readMark(j, id) + '</span><button type="button" class="cx-link muted" data-doc-del="' + esc(id) + '">Detach</button></div>'; }).join('');
    return '<section class="cx-sec"><div class="cx-head"><h2>Documents</h2></div><div class="cx-rows">' + rows + '</div></section>';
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
      var skillNote = j.skill ? '<p class="cx-msrc" style="margin:0">Runs as skill <code style="font-size:12px">' + esc(j.skill) + '</code> on <b>' + esc(agentDisplay(j.agent)) + '</b>.</p>' : '';
      return '<aside class="cx-aside"><b>Done by an agent</b>' + skillNote + info + linkNote + updateBtn +
        '<a class="cx-btn' + (behind ? '' : ' primary') + '" style="justify-content:center" href="' + targetHref + '">' + (j.skill ? 'Open the skill' : 'Open the agent') + ARROW + '</a>' +
        '<p class="cx-msrc" style="margin:0">' + (j.skill
          ? 'Changes here reach the agent when you update it. To take away a tool or a test, do it on the agent.'
          : 'Edits on this page don' + String.fromCharCode(8217) + 't change this agent. Change it on its Setup page, or teach it on Evaluate.') + '</p>' +
        '<div><button type="button" class="cx-link muted" data-unlink="' + esc(j.id) + '">Unlink agent</button></div></aside>';
    }
    if (j.draft) return '<aside class="cx-aside"><b>Suggested</b><p class="cx-msrc" style="margin:0">Add it as a job first, then hand it to an agent.</p></aside>';
    // Without a result or steps there is nothing to hand over yet: say what comes first.
    if (!r.described) {
      var drafted = Boolean(j.proposal && (j.proposal.result || (j.proposal.steps && j.proposal.steps.length)));
      return '<aside class="cx-aside"><b>What to do next</b><ol class="cx-turns">' +
        '<li class="now"><span>1</span>' + (drafting === j.id ? 'Wait for the draft' : drafted ? 'Check the draft' : 'Describe the result (or add steps)') + '</li>' +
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
        ? '<button type="button" class="cx-btn primary" style="justify-content:center" data-give="' + esc(j.id) + '">Add it to ' + esc(agentDisplay(c.agent)) + '</button>'
      : editing === 'model' ? '' // a choice not saved yet would be left out
      : noModel(j) ? ADD_KEY
        : '<button type="button" class="cx-btn primary" style="justify-content:center" data-build="' + esc(j.id) + '"' + (building ? ' disabled' : '') + '>' + (building === j.id ? 'Creating the agent' + String.fromCharCode(8230) : 'Build an agent for this job') + '</button>' +
          (building ? '' : '<button type="button" class="cx-link muted" style="justify-self:center" data-customize="' + esc(j.id) + '">Customize first</button>');
    var after = notConnected.length
      ? 'This job uses an app that isn' + String.fromCharCode(8217) + 't connected. Connect it, or take it off under Edit apps &amp; tools.'
      : c.mode === 'agent'
      ? 'The agent gets this job as a new skill, with only the tools it needs. It keeps its own model.'
      : 'It asks you before changing anything until you decide otherwise.';
    return '<aside class="cx-aside"><b>' + (scope.agents.length ? 'Who should do this job?' : 'Ready to automate') + '</b>' + choice + info + (c.mode === 'new' ? modelHtml(j) : '') + go +
      '<p class="cx-msrc" style="margin:0">' + after + '</p></aside>';
  }
  function jobHtml(j) {
    var status = j.draft ? '<span class="cx-chip tint">Suggested</span>' : !j.readiness.described ? '<span class="cx-chip warn">Needs result or steps</span>' : '';
    var draftBar = j.draft
      ? '<div class="cx-banner"><b>Suggested by ' + esc(j.draft.by) + '</b><span class="cx-msrc">' + esc(j.draft.reason) + '</span><span class="cx-gap"></span><button type="button" class="cx-btn primary" data-accept="' + esc(j.id) + '">Add as a job</button><button type="button" class="cx-link muted" data-dismiss="' + esc(j.id) + '">Dismiss</button></div>'
      : '';
    var head = editing === 'facts' ? '' : '<div class="cx-title"><h1>' + esc(j.name) + '</h1>' + status + '<button type="button" class="cx-link" data-edit="facts">Edit</button></div>';
    var added = justAdded && justAdded.id === j.id
      ? '<div class="cx-banner added"><b>Added from a suggestion</b><span class="cx-msrc">' + esc(justAdded.reason) + ' Check what was filled in.</span><span class="cx-gap"></span><button type="button" class="cx-link muted" data-added-close>Dismiss</button></div>'
      : '';
    return bannerHtml() + added +
      '<div class="cx-crumb"><button type="button" class="cx-link" data-back>' + String.fromCharCode(8592) + ' All jobs</button></div>' + draftBar +
      '<div class="cx-jobpage"><div class="cx-jobmain"><section class="cx-sec">' + head + factsHtml(j) + '</section>' + resultHtml(j) + stepsHtml(j) + questionsHtml(j) + fromSpaceHtml(j) +
      rulesHtml(j) + handoffsHtml(j) + examplesHtml(j) + docsHtml(j) +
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
  function goJob(id) {
    openJob = id || '';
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
  function focusEdit(what) {
    var el = page.querySelector('[data-edit="' + what + '"]');
    if (el) el.focus({ preventScroll: true });
  }
  // A link to one section (/context#cx-sec-memory) goes to it. The rules are in the first one.
  function openFromHash() {
    var hash = location.hash || '';
    var key = hash.indexOf('#cx-sec-') === 0 ? hash.slice(8) : '';
    if (key === 'rules') key = 'about';
    if (!scope || openJob || ['about', 'apps', 'work', 'docs', 'memory', 'suggested'].indexOf(key) < 0) return;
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
    var el = editing === 'model' ? document.getElementById('cxModelPick')
      : editing === 'tools' ? page.querySelector('[name="cxFApp"]')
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
    if (t.hasAttribute('data-cancel')) { var from = editing; editing = ''; pasteOpen = false; resultFromDraft = false; stepsFromDraft = false; render(); focusEdit(from); return; }
    if ((id = t.getAttribute('data-edit'))) { editing = id; resultFromDraft = false; stepsFromDraft = false; render(); focusEditor(); return; }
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
        // Context Builder drafts the result & usual steps straight away.
        var nj = jobById(id);
        if (scope.canSuggest && nj && !nj.result && !nj.steps.length && !nj.proposal) draftSteps(id);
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
        banner = { kind: 'info', text: 'Added to ' + agentDisplay(gc.agent) + ' as skill ' + (d && d.skill ? d.skill : '') + '.' + extra + ' Its examples are now among its tests on Evaluate.' };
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
    if (j && t.hasAttribute('data-result-edit')) { resultFromDraft = true; editing = 'result'; render(); focusEditor(); return; }
    if (j && t.hasAttribute('data-result-own')) {
      api('POST', '/context/jobs/' + j.id + '/steps/discard', {}).then(function () { resultFromDraft = false; editing = 'result'; return reload(); }).then(focusEditor).catch(fail);
      return;
    }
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
    if ((id = t.getAttribute('data-mem-promote'))) {
      // The words in the open form are the ones to keep, saved or not.
      var words = val('cxMemEditContent');
      var known = (scope.memories || []).filter(function (m) { return m.id === id; })[0];
      var saved = words && known && words !== known.content ? api('PATCH', '/context/memory/' + encodeURIComponent(id), { content: words }) : Promise.resolve();
      saved.then(function () { return api('POST', '/context/memory/' + encodeURIComponent(id) + '/promote', {}); }).then(function () { editing = ''; return reload(); }).catch(fail);
      return;
    }
    if ((id = t.getAttribute('data-mem-del'))) {
      if (!armed(t)) return;
      api('DELETE', '/context/memory/' + encodeURIComponent(id) + '?space=' + encodeURIComponent(activeSpace())).then(function () { editing = ''; return reload(); }).catch(fail);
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
      // The server keeps the first 20 and drops the rest, so say so instead.
      if (scope.rules.length >= MAX_RULES) { fail(new Error('A space can have up to ' + MAX_RULES + ' rules. Remove one first.')); return; }
      api('PUT', '/context/scope/rules', { rules: scope.rules.concat([r]) }).then(function (d) { scope = d; editing = ''; render(); }).catch(fail);
    } else if (what === 'addmem') {
      var mc = val('cxMemContent');
      if (!mc) return;
      api('POST', '/context/memory', { content: mc, key: val('cxMemKey') || undefined, pinned: true }).then(function () { editing = ''; return reload(); }).catch(fail);
    } else if (what === 'addapp') {
      var name = val('cxAppPick');
      if (!name) return;
      api('PUT', '/context/scope/apps', { apps: scope.apps.concat([{ appName: name, reads: val('cxAppReads'), changes: val('cxAppChanges') }]) }).then(function (d) { scope = d; editing = ''; render(); }).catch(fail);
    } else if (what.indexOf('mem:') === 0) {
      var mid = what.slice(4);
      var emc = val('cxMemEditContent');
      if (!emc) return;
      api('PATCH', '/context/memory/' + encodeURIComponent(mid), { content: emc }).then(function () { editing = ''; return reload(); }).catch(fail);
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
    } else if (j && what === 'result') {
      var nextResult = val('cxResult');
      var fromResultDraft = resultFromDraft && j.proposal && j.proposal.result && !(j.proposal.steps && j.proposal.steps.length);
      var draftToolsR = fromResultDraft && j.proposal && j.proposal.tools && Object.keys(j.proposal.tools).length ? j.proposal.tools : null;
      var draftSkillIdR = fromResultDraft && j.proposal && j.proposal.skillId ? j.proposal.skillId : '';
      var patchR = { result: nextResult };
      if (draftToolsR) {
        var nextToolAppsR = Object.keys(draftToolsR);
        var offeredListR = j.proposal && Array.isArray(j.proposal.offeredApps) ? j.proposal.offeredApps : null;
        var keptBareR = (j.apps || []).filter(function (a) {
          if (nextToolAppsR.indexOf(a) >= 0) return false;
          if (j.tools && Array.isArray(j.tools[a]) && j.tools[a].length) return false;
          return offeredListR ? offeredListR.indexOf(a) < 0 : true;
        });
        patchR.tools = draftToolsR;
        patchR.apps = nextToolAppsR.concat(keptBareR);
      }
      if (draftSkillIdR) patchR.skillId = draftSkillIdR;
      api('PUT', '/context/jobs/' + j.id, patchR).then(function () {
        if (fromResultDraft) return api('POST', '/context/jobs/' + j.id + '/steps/discard', {});
      }).then(function () { editing = ''; resultFromDraft = false; return reload(); }).catch(fail);
    } else if (j && what === 'steps') {
      var steps = parseStepsInput(document.getElementById('cxSteps').value);
      var fromDraft = stepsFromDraft && j.proposal && j.proposal.steps && j.proposal.steps.length;
      var draftResultEl = document.getElementById('cxDraftResult');
      var draftTools = fromDraft && j.proposal && j.proposal.tools && Object.keys(j.proposal.tools).length ? j.proposal.tools : null;
      var draftSkillId = fromDraft && j.proposal && j.proposal.skillId ? j.proposal.skillId : '';
      var patch = { steps: steps };
      if (fromDraft && draftResultEl) patch.result = draftResultEl.value.trim();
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
    var mem = e.target.getAttribute('data-mem-on');
    if (mem) {
      api('PATCH', '/context/memory/' + encodeURIComponent(mem), { pinned: e.target.checked }).then(function () { return reload(); }).catch(fail).then(function () {
        var el = page.querySelector('[data-mem-on="' + mem + '"]');
        if (el) el.focus({ preventScroll: true });
      });
      return;
    }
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
      if (!j) { if (editing === 'adddoc') editing = ''; }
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
    reload(true);
  });
  window.addEventListener('hashchange', openFromHash);
  reload().then(openFromHash);
})();
</script>
</body>
</html>
`
