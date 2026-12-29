// The console's Inbox, for acting: every workflow run as a conversation
// between the agent and the people it works for. The list (All, Needs
// attention, Completed, Failed, Archived) shows each as its title, its
// agent and workflow, where it stands, what it last said and when; one
// opens beside it as a thread: what started it, what the agent said and
// did, what it asked and the answers and decisions people gave, how it
// ended, and (when it waits) the question to answer or the approval to
// give, right there (web/inbox-admin.ts behind /inbox/*). A run's trace,
// its record to download and saving it as an eval case are on its
// workflow's Activity tab. An approver or viewer sees only this page; a
// viewer can't decide. Like the other console pages, its inline script avoids
// backslashes and template placeholders, since it lives inside a template
// literal.
import { devUiCss, themeHeadHtml } from './dev-ui-styles.js'
import { consoleShellScript, consoleSidebarHtml } from './console-shell.js'
import { renderMarkdownScript } from './markdown-script.js'

export const inboxPageHtml: string = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Inbox</title>
${themeHeadHtml}<style>${devUiCss}
  .ib { max-width: 980px; display: grid; gap: 16px; }
  .ib-state { display: inline-flex; align-items: center; height: 24px; padding: 0 9px; border-radius: 7px; font-size: 12px; font-weight: 600; background: var(--surface); color: var(--ink-muted); white-space: nowrap; }
  .ib-state.warn { background: var(--warn-soft); color: var(--warn); }
  .ib-state.good { background: var(--good-soft); color: var(--good); }
  .ib-state.bad { background: var(--bad-soft); color: var(--bad); }
  .ib-state.run { background: var(--accent-soft); color: var(--accent-ink); }
  body[data-le-page="inbox"] .le-page { max-width: 1320px; }
  .ib.is-inbox { max-width: none; }
  .ib-topbar { flex-wrap: wrap; row-gap: 8px; }
  .ib-tabs { flex-wrap: wrap; }
  .ib-tabs .ib-count { margin-left: 6px; font-size: 11px; font-weight: 600; padding: 0 6px; border-radius: 6px; background: var(--surface-2); color: var(--ink-muted); }
  .ib-hint { display: grid; gap: 4px; margin: 8px; padding: 10px 12px; border-radius: 10px; background: var(--accent-soft); font-size: 12.5px; line-height: 1.45; }
  .ib-hint b { font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: var(--accent-ink); }
  .ib-hint a { color: var(--accent-ink); font-weight: 600; text-decoration: none; }
  .ib-keys { margin: 6px 0 0; font-size: 11.5px; }
  .ib-keys kbd { font-family: var(--font-mono); font-size: 11px; padding: 0 5px; border: 1px solid var(--line); border-radius: 4px; background: var(--bg); }
  .ib-select { height: 36px; padding: 0 10px; border-radius: 10px; border: 0; background: var(--surface); font-size: 13px; color: var(--ink); max-width: 220px; }
  .ib-tabs button[data-view="needs"] .ib-count.on { background: var(--warn-soft); color: var(--warn); }
  /* The list and the open conversation side by side, in one hairline grid. */
  /* It fills the window, like an email app: the list and the
     conversation each scroll on their own, however short either is. */
  .ib-split { grid-template-columns: minmax(280px, 380px) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); align-items: stretch; height: calc(100vh - 140px); min-height: 420px; }
  .ib-items { display: grid; align-content: start; min-height: 0; overflow: auto; background: var(--bg); }
  .ib-item { position: relative; display: grid; gap: 6px; padding: 14px 18px; border-bottom: 1px solid var(--line); background: var(--bg); color: var(--ink); text-decoration: none; transition: background .15s; }
  .ib-item:hover { background: var(--surface); }
  .ib-item.is-selected { background: var(--surface); }
  .ib-item.is-selected::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--ink); }
  .ib-item.is-needs .ib-item-title::before { content: ""; display: inline-block; width: 7px; height: 7px; margin-right: 7px; border-radius: 50%; background: var(--warn); vertical-align: 1px; }
  .ib-item-title { font-weight: 600; font-size: 14px; line-height: 1.3; overflow-wrap: anywhere; }
  .ib-item-meta { font-size: 12.5px; color: var(--ink-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ib-item .ib-state { justify-self: start; }
  .ib-item-summary { margin: 0; font-size: 13px; line-height: 1.45; color: var(--ink); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
  .ib-item-time { font-size: 12px; color: var(--ink-faint); }
  .ib-item-time.late { color: var(--warn); font-weight: 700; }
  .ib-thread { background: var(--bg); min-width: 0; min-height: 0; display: grid; grid-template-rows: auto minmax(0, 1fr); overflow: hidden; }
  .ib-thread-empty { align-self: center; }
  .ib-thread-empty { padding: 48px 24px; text-align: center; color: var(--ink-muted); font-size: 13.5px; }
  .ib-thread-head { display: grid; gap: 8px; padding: 18px 22px; border-bottom: 1px solid var(--line); }
  .ib-thread-head h2 { margin: 0; font-size: 22px; font-weight: 400; letter-spacing: -0.02em; overflow-wrap: anywhere; }
  .ib-thread-top { display: flex; align-items: flex-start; gap: 10px; }
  .ib-thread-top h2 { flex: 1; min-width: 0; }
  .ib-thread-tools { display: flex; gap: 8px; align-items: center; flex-shrink: 0; }
  .ib-thread-tools a, .ib-thread-tools button { height: 30px; padding: 0 12px; border-radius: 9px; font-size: 12.5px; font-weight: 600; border: 1px solid var(--line); background: var(--bg); color: var(--ink); text-decoration: none; display: inline-flex; align-items: center; cursor: pointer; }
  .ib-thread-tools .ib-thread-back { display: none; }
  /* The back button's place, empty on a wide screen: no gap before the title. */
  .ib-thread-top > .ib-thread-tools:first-child { display: none; }
  /* The conversation, as a chat: what started it on the right like a
     message sent, the agent on the left with its icon, people's answers
     and decisions on the right with their initial; a name and time once
     for each run of messages from the same one. */
  .ib-msgs { list-style: none; margin: 0; padding: 18px 22px 22px; display: grid; gap: 14px; overflow: auto; align-content: start; }
  .ib-day { justify-self: center; font-size: 12px; color: var(--ink-faint); }
  .ib-msg { display: grid; grid-template-columns: 32px minmax(0, auto); gap: 10px; align-items: start; justify-self: start; max-width: min(78%, 760px); min-width: 0; }
  .ib-msg.person { grid-template-columns: minmax(0, auto) 32px; justify-self: end; }
  .ib-msg.person .ib-avatar { order: 2; }
  .ib-msg.cont { margin-top: -8px; }
  .ib-msg.cont .ib-avatar { visibility: hidden; height: 0; }
  .ib-msg.cont .ib-msg-who { display: none; }
  .ib-avatar { width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; background: var(--surface-2); color: var(--ink-muted); font-size: 13px; font-weight: 600; flex: none; }
  .ib-avatar svg { width: 16px; height: 16px; }
  .ib-msg.agent .ib-avatar { background: var(--ink); color: var(--bg); }
  .ib-msg.person .ib-avatar { background: var(--accent-soft); color: var(--accent-ink); }
  .ib-msg-body { display: grid; gap: 4px; min-width: 0; justify-items: start; }
  .ib-msg.person .ib-msg-body { justify-items: end; }
  .ib-msg-who { font-size: 12px; color: var(--ink-muted); }
  .ib-msg-who strong { color: var(--ink); font-weight: 600; }
  .ib-bubble { padding: 10px 14px; border-radius: 16px; background: var(--surface); font-size: 14px; line-height: 1.5; min-width: 0; max-width: 100%; overflow-wrap: anywhere; box-sizing: border-box; }
  .ib-msg.agent .ib-bubble { border-top-left-radius: 4px; }
  .ib-msg.person .ib-bubble { background: var(--accent-soft); color: var(--ink); border-top-right-radius: 4px; }
  .ib-msg.request .ib-bubble { display: grid; gap: 6px; }
  .ib-msg.request .ib-kv { grid-template-columns: max-content 1fr; gap: 2px 12px; font-size: 13px; }
  .ib-msg.person.is-denied .ib-bubble { background: var(--bad-soft); }
  .ib-msg.failed .ib-bubble { background: var(--bad-soft); color: var(--bad); }
  .ib-msg.ask { max-width: 100%; width: 100%; grid-template-columns: 32px minmax(0, 1fr); }
  .ib-msg.ask .ib-bubble { background: var(--bg); border: 1px solid var(--warn); box-shadow: 0 0 0 3px var(--warn-soft); width: 100%; display: grid; gap: 10px; }
  .ib-msg.ask .ib-msg-body { justify-items: stretch; }
  .ib-msg.ask .ib-card { border: 0; padding: 0; box-shadow: none; background: none; }
  /* The tools it used: light lines under its messages, in line with them. */
  .ib-act { justify-self: start; display: grid; gap: 4px; margin: -6px 0 0 42px; font-size: 12.5px; color: var(--ink-muted); max-width: calc(100% - 42px); min-width: 0; }
  .ib-act summary { cursor: pointer; list-style: none; display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); }
  .ib-act summary::-webkit-details-marker { display: none; }
  .ib-act summary:hover { background: var(--surface); }
  .ib-act summary code { font-size: 12px; background: none; padding: 0; }
  .ib-act .ib-pre { margin-top: 6px; }
  .ib-act.failed summary { color: var(--bad); border-color: var(--bad-soft); }
  .ib-typing { margin-left: 42px; font-size: 13px; color: var(--ink-muted); font-style: italic; }
  .ib-fb { margin-left: 42px; }
  .ib-fb { display: grid; gap: 10px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg); }
  .ib-fb-ask { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .ib-fb-ask[hidden], .ib-fb-form[hidden], .ib-fb-given[hidden] { display: none; }
  .ib-fb-q { font-size: 14px; font-weight: 600; margin-right: auto; }
  .ib-fb-pick { display: inline-flex; gap: 6px; }
  .ib-fb-pick button { height: 34px; padding: 0 14px; border-radius: 9px; font-size: 13.5px; font-weight: 600; background: var(--bg); }
  .ib-fb-pick button[aria-pressed="true"], .ib-fb-pick button[aria-pressed="true"]:hover:not(:disabled) { background: var(--primary); border-color: var(--primary); color: var(--on-primary); }
  .ib-fb-form { display: grid; gap: 8px; }
  .ib-fb-form textarea { width: 100%; box-sizing: border-box; min-height: 64px; font-size: 13.5px; border-radius: 9px; }
  .ib-fb-form textarea.ib-fb-final { min-height: 140px; margin-top: 6px; }
  .ib-fb-form details summary { cursor: pointer; font-size: 13px; color: var(--ink-muted); }
  .ib-fb-remember { display: flex; align-items: flex-start; gap: 8px; font-size: 13.5px; cursor: pointer; }
  .ib-fb-remember[hidden] { display: none; }
  .ib-fb-remember input { margin-top: 3px; }
  .ib-fb-remember > span { display: grid; gap: 2px; }
  .ib-fb-remember .hint { font-size: 12.5px; }
  .ib-fb-given { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; font-size: 13.5px; }
  .ib-fb-given .ib-fb-change { margin-left: auto; height: 28px; padding: 0 10px; font-size: 12.5px; }
  @media (max-width: 860px) {
    .ib-split { grid-template-columns: minmax(0, 1fr); }
    .ib-split.has-thread .ib-items { display: none; }
    .ib-split:not(.has-thread) .ib-thread { display: none; }
    .ib-thread-tools .ib-thread-back { display: inline-flex; }
    .ib-thread-top > .ib-thread-tools:first-child { display: flex; }
    .ib-split { height: auto; min-height: 0; }
    .ib-items, .ib-thread { max-height: none; overflow: visible; }
    .ib-split { grid-template-columns: minmax(0, 1fr); }
    .le-search { min-width: 0; flex: 1; }
  }
  .ib-empty { margin: 0; padding: 36px 20px; text-align: center; color: var(--ink-muted); font-size: 13.5px; }
  .ib-link { color: var(--accent-ink); font-weight: 600; text-decoration: none; }
  .ib-link:hover { text-decoration: underline; }
  .ib-chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 12.5px; color: var(--ink-muted); }
  .ib-card { border: 1px solid var(--line); border-radius: 0; background: var(--bg); padding: 14px 16px; display: grid; gap: 10px; }
  .ib-card h3 { margin: 0; font-size: 12px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--ink-muted); }
  .ib-card.needs { border-color: var(--warn); box-shadow: 0 0 0 3px var(--warn-soft); }
  .ib-kv { display: grid; grid-template-columns: minmax(110px, max-content) 1fr; gap: 6px 14px; font-size: 13.5px; }
  .ib-kv dt { color: var(--ink-muted); font-family: var(--font-mono); font-size: 12.5px; padding-top: 1px; }
  .ib-kv dd { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  .ib-pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 13px; background: var(--surface); padding: 10px 12px; border-radius: 8px; max-height: 360px; overflow: auto; }
  .ib-question { margin: 0; font-size: 14.5px; }
  .ib-card textarea { width: 100%; box-sizing: border-box; min-height: 80px; font: inherit; font-size: 14px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); color: var(--ink); resize: vertical; }
  .ib-card textarea.mono { font-family: var(--font-mono); font-size: 12.5px; min-height: 200px; }
  .ib-remember { display: grid; gap: 8px; }
  .ib-remember-check { display: inline-flex; align-items: center; gap: 8px; font-size: 13.5px; font-weight: 500; cursor: pointer; }
  .ib-remember-check input { width: 15px; height: 15px; margin: 0; accent-color: var(--accent); cursor: pointer; }
  .ib-remember-box { display: grid; gap: 8px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); }
  .ib-remember-box[hidden] { display: none; }
  .ib-remember-label { font-size: 12.5px; font-weight: 600; color: var(--ink-muted); }
  .ib-card textarea.ib-remember-text { min-height: 58px; font-size: 13.5px; background: var(--bg); }
  .ib-remember-note { margin: 0; font-size: 12.5px; }
  .ib-remember-note.warn { color: var(--warn); font-weight: 600; }
  .ib-remember-similar { display: grid; gap: 6px; padding-top: 6px; border-top: 1px solid var(--line); font-size: 13px; }
  .ib-remember-similar[hidden] { display: none; }
  .ib-remember-scope { display: grid; gap: 6px; padding-top: 6px; border-top: 1px solid var(--line); font-size: 13px; }
  .ib-remember-reasons { display: grid; gap: 6px; }
  .ib-reason-chip[aria-pressed="true"] { background: var(--primary); color: var(--on-primary); border-color: var(--primary); }
  .ib-remember-sim-title { font-size: 12px; font-weight: 600; color: var(--ink-muted); }
  .ib-remember-opt { display: flex; align-items: flex-start; gap: 8px; cursor: pointer; line-height: 1.4; }
  .ib-remember-opt input { margin-top: 3px; flex: none; accent-color: var(--accent); }
  .ib-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .ib-btn { height: 34px; padding: 0 14px; border-radius: 9px; font-size: 13.5px; font-weight: 600; border: 1px solid var(--primary); background: var(--primary); color: var(--on-primary); cursor: pointer; }
  .ib-btn.plain { background: none; border-color: var(--line); color: var(--ink); font-weight: 500; }
  .ib-btn.bad { background: var(--bad-soft); border-color: var(--bad); color: var(--bad); }
  .ib-btn.opt { background: var(--accent-soft); color: var(--accent-ink); border-color: transparent; font-weight: 500; }
  /* Over the global button hover, which would leave white text on a light fill. */
  .ib-btn:hover:not(:disabled) { background: var(--primary); color: var(--on-primary); opacity: .88; }
  .ib-btn.plain:hover:not(:disabled) { background: var(--surface); color: var(--ink); opacity: 1; }
  .ib-btn.bad:hover:not(:disabled) { background: var(--bad-soft); color: var(--bad); opacity: .85; }
  .ib-btn.opt:hover:not(:disabled) { background: var(--accent-soft); color: var(--accent-ink); opacity: .85; }
  .ib-change { display: grid; gap: 2px; margin: 2px 0 0 12px; font-size: 12.5px; }
  .ib-change del { color: var(--bad); }
  .ib-change ins { color: var(--good); text-decoration: none; }
  .hint { font-size: 12.5px; color: var(--ink-muted); }
  .ib-md { font-size: 14px; line-height: 1.55; overflow-wrap: anywhere; }
  .ib-md > :first-child { margin-top: 0; }
  .ib-md > :last-child { margin-bottom: 0; }
  .ib-md p, .ib-md ul, .ib-md ol, .ib-md pre { margin: 0 0 .6em; }
  .ib-md ul, .ib-md ol { padding-left: 1.4em; }
  .ib-md li + li { margin-top: .25em; }
  .ib-md h1, .ib-md h2, .ib-md h3, .ib-md h4, .ib-md h5, .ib-md h6 { margin: .8em 0 .4em; font-size: 15px; line-height: 1.35; }
  .ib-md h1, .ib-md h2 { font-size: 16px; }
  .ib-md a { color: var(--accent-ink); }
  .ib-md code { font-family: var(--font-mono); font-size: .9em; background: var(--code-bg); padding: 1px 4px; border-radius: 4px; }
  .ib-md pre { background: var(--code-bg); padding: 10px 12px; border-radius: 8px; overflow-x: auto; }
  .ib-md pre code { background: none; padding: 0; }
  .ib-md hr { border: 0; border-top: 1px solid var(--line); margin: .8em 0; }
  .ib-md .workflow-markdown-table { overflow-x: auto; margin: 0 0 .6em; }
  .ib-md table { border-collapse: collapse; font-size: 13px; }
  .ib-md th, .ib-md td { border: 1px solid var(--line); padding: 4px 8px; text-align: left; }
  .error { font-size: 13px; color: var(--bad); margin: 0; }
  .ib-pv { border: 1px solid var(--line); border-radius: 8px; background: var(--surface); padding: 12px 14px; display: grid; gap: 10px; }
  .ib-pv-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .ib-pv-summary { margin: 0; font-size: 14.5px; font-weight: 600; }
  .ib-impact { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; text-transform: uppercase; letter-spacing: .04em; }
  .ib-impact.low { background: var(--good-soft); color: var(--good); }
  .ib-impact.medium { background: var(--warn-soft); color: var(--warn); }
  .ib-impact.high { background: var(--bad-soft); color: var(--bad); }
  .ib-diff { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .ib-diff-col { display: grid; gap: 4px; min-width: 0; }
  .ib-diff-col span { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--ink-muted); }
  .ib-pv-links { display: flex; flex-wrap: wrap; gap: 10px; font-size: 13px; }
  .ib-raw-args summary { cursor: pointer; font-size: 12.5px; color: var(--ink-muted); }
  .ib-raw-args[open] > dl, .ib-raw-args[open] > p { margin-top: 8px; }
  @media (max-width: 640px) { .ib-kv { grid-template-columns: 1fr; } .ib-diff { grid-template-columns: minmax(0, 1fr); } }
</style>
</head>
<body data-le-page="inbox">
<div class="le-app">
${consoleSidebarHtml}
<main class="le-main">
  <header class="le-topbar ib-topbar">
    <button type="button" class="le-menu-btn" data-le-menu aria-label="Open navigation">&#9776;</button>
    <h1 class="le-topbar-title">Inbox</h1>
    <span class="le-seg ib-tabs" role="tablist" aria-label="Show"></span>
    <span class="le-seg" id="ibSpaceSeg" role="group" aria-label="Space filter" hidden><button type="button" data-ib-scope="space" aria-selected="true">This space</button><button type="button" data-ib-scope="all" aria-selected="false">All spaces</button></span>
    <span class="le-topbar-gap"></span>
    <select id="ibAgent" class="ib-select" aria-label="Agent"><option value="">All agents</option></select>
    <select id="ibImpact" class="ib-select" aria-label="Impact"><option value="">Any impact</option><option value="high">High impact</option><option value="medium">Medium impact</option><option value="low">Low impact</option></select>
    <select id="ibWorkflow" class="ib-select" aria-label="Job" hidden><option value="">All jobs</option></select>
    <label class="le-search"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="ibSearch" type="search" placeholder="Search conversations" aria-label="Search conversations, inputs or people"></label>
  </header>
  <div class="le-scroll"><div class="le-page"><div class="ib" id="ibPage"><p class="hint">Loading&hellip;</p></div></div></div>
</main>
</div>
${consoleShellScript}
<script>
(function () {
${renderMarkdownScript}
  var page = document.getElementById('ibPage');
  var ELLIPSIS = String.fromCharCode(8230);
  var DOT = ' ' + String.fromCharCode(183) + ' ';
  var params = new URLSearchParams(location.search);
  // All, Needs attention, Completed, Failed or Archived; none asked:
  // Needs attention when anything waits, else All. Recent (the older view)
  // is All now. ?item= is the conversation open beside the list.
  var VIEWS = [['all', 'All'], ['needs', 'Needs attention'], ['completed', 'Completed'], ['failed', 'Failed'], ['archived', 'Archived']];
  var asked = params.get('open') === '1' ? 'needs' : params.get('view') === 'recent' ? 'all' : params.get('view') || '';
  var state = { view: VIEWS.some(function (v) { return v[0] === asked; }) ? asked : '', q: params.get('q') || '', workflow: params.get('workflow') || '', item: params.get('item') || '', agent: params.get('agent') || '', impact: ['high', 'medium', 'low'].indexOf(params.get('impact')) >= 0 ? params.get('impact') : '', scope: params.get('scope') === 'all' ? 'all' : 'space' };
  var listed = null;
  var openThread = null;
  // The conversation the address opens on (?item=) is asked for now,
  // alongside the list, not after it: on a hosted workspace that saves a
  // round trip of hundreds of milliseconds. Used once.
  var earlyThread = state.item ? { id: state.item, response: fetch('/inbox/cases/' + encodeURIComponent(state.item), { headers: { accept: 'application/json' } }) } : null;
  var fullAccess = !document.querySelector('.le-app.le-inbox-only');
  var role = 'owner';
  var workflows = {};

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // 1 hour ago, Yesterday, 3 days ago, then the date.
  function ago(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    var s = Math.max(0, (Date.now() - d.getTime()) / 1000);
    if (s < 60) return 'Just now';
    if (s < 3600) { var m = Math.floor(s / 60); return m + (m === 1 ? ' minute ago' : ' minutes ago'); }
    var today = new Date(); today.setHours(0, 0, 0, 0);
    if (d >= today) { var h = Math.floor(s / 3600); return h + (h === 1 ? ' hour ago' : ' hours ago'); }
    var days = Math.round((today - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
    if (days === 1) return 'Yesterday';
    if (days < 7) return days + ' days ago';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
  }
  function when(iso) { return iso ? new Date(iso).toLocaleString() : ''; }
  function canDecide() { return role !== 'viewer'; }

  // How long a case has waited: "Waiting 3 h", "Waiting 12 days".
  function waitedFor(ms) {
    var h = Math.floor(ms / 3600000);
    if (h < 1) return 'Waiting ' + Math.max(1, Math.floor(ms / 60000)) + ' min';
    if (h < 48) return 'Waiting ' + h + ' h';
    return 'Waiting ' + Math.floor(h / 24) + ' days';
  }
  // The run on its agent's Runs tab, with its trace popup open.
  function traceHref(c) {
    return '/agents/config?agent=' + encodeURIComponent(c.agent) + '&tab=runs&run=' + encodeURIComponent(c.id);
  }

  function stateHtml(item) {
    if (item.waiting && item.waiting.indexOf('improve') !== -1) return item.nudgeKind === 'regressed' ? '<span class="ib-state bad">Got worse</span>' : '<span class="ib-state good">Ready to improve</span>';
    if (item.waiting && item.waiting.length) return '<span class="ib-state warn">' + (item.waiting.indexOf('approval') !== -1 ? 'Approval needed' : 'Question for you') + '</span>';
    if (item.status === 'running') return '<span class="ib-state run">Running</span>';
    if (item.status === 'awaiting_approval') return '<span class="ib-state warn">Waiting</span>';
    if (item.status === 'error') return '<span class="ib-state bad">Failed</span>';
    if (item.status === 'done') return '<span class="ib-state good">Completed</span>';
    return '<span class="ib-state">' + esc(item.status) + '</span>';
  }

  function activeSpace() {
    return (window.leShell && window.leShell.space) ? window.leShell.space() : 'default';
  }
  function renderSpaceSeg() {
    var seg = document.getElementById('ibSpaceSeg');
    if (!seg || !window.leShell || !window.leShell.spaces) return;
    var multi = window.leShell.spaces().length > 1;
    seg.hidden = !multi;
    if (!multi) return;
    var bSpace = seg.querySelector('[data-ib-scope="space"]');
    var bAll = seg.querySelector('[data-ib-scope="all"]');
    if (bSpace) {
      bSpace.textContent = window.leShell.spaceName();
      bSpace.setAttribute('aria-selected', String(state.scope !== 'all'));
    }
    if (bAll) bAll.setAttribute('aria-selected', String(state.scope === 'all'));
  }

  function listUrl() {
    var q = new URLSearchParams();
    q.set('view', state.view || 'auto');
    if (state.scope !== 'all') q.set('space', activeSpace());
    if (state.q) q.set('q', state.q);
    if (state.workflow) q.set('workflow', state.workflow);
    if (state.agent) q.set('agent', state.agent);
    if (state.impact) q.set('impact', state.impact);
    return '/inbox/items?' + q.toString();
  }
  function pageUrl() {
    var q = new URLSearchParams();
    if (state.view) q.set('view', state.view);
    if (state.q) q.set('q', state.q);
    if (state.workflow) q.set('workflow', state.workflow);
    if (state.agent) q.set('agent', state.agent);
    if (state.impact) q.set('impact', state.impact);
    if (state.item) q.set('item', state.item);
    var s = q.toString();
    return '/inbox' + (s ? '?' + s : '');
  }

  // A conversation in the list: its title, its agent and workflow, where
  // it stands, what it last said, and when.
  // A workflow ready to improve opens its Feedback tab, where the
  // suggestions are made.
  function feedbackHref(i) {
    return '/agents/config?agent=' + encodeURIComponent(i.agent) + '&tab=evaluate';
  }

  function itemHtml(i) {
    var waited = i.waitingSince ? Date.now() - new Date(i.waitingSince).getTime() : 0;
    var late = waited > 3 * 86400000;
    var improve = i.waiting && i.waiting.indexOf('improve') !== -1;
    return '<a class="ib-item' + (i.id === state.item ? ' is-selected' : '') + (i.state === 'needs' ? ' is-needs' : '') + '" href="' + (improve ? esc(feedbackHref(i)) : '/inbox?item=' + encodeURIComponent(i.id)) + '"' + (improve ? '' : ' data-item="' + esc(i.id) + '"') + '>' +
      '<span class="ib-item-title">' + esc(i.title) + '</span>' +
      // The workflow, unless the title already says it ("Daily digest", or
      // "Refund check: A-1043").
      '<span class="ib-item-meta">' + esc(i.agentLabel || i.agent) + (i.workflowTitle && String(i.title || '').indexOf(i.workflowTitle) !== 0 ? DOT + esc(i.workflowTitle) : '') + '</span>' +
      stateHtml(i) +
      (i.summary ? '<p class="ib-item-summary">' + esc(i.summary) + '</p>' : '') +
      '<span class="ib-item-time' + (late ? ' late' : '') + '" title="' + esc(when(i.lastActivity)) + '">' + esc(i.state === 'needs' ? (late ? waitedFor(waited) : ago(i.waitingSince || i.lastActivity)) : ago(i.lastActivity)) + '</span>' +
    '</a>';
  }

  var EMPTY = {
    all: 'Nothing here yet. Every agent run shows here as a conversation: what it asks you, what it did and how it ended.',
    needs: 'Nothing needs you right now. Questions and approvals from your agents land here, however long ago they were asked.',
    completed: 'No completed runs.',
    failed: 'Nothing failed.',
    archived: 'Nothing archived. Archive a finished conversation to clear it from All.',
  };

  // The page around the list: the tabs, the filters, the list and the
  // open conversation. Drawn once; the list and tabs redraw in place.
  function renderInbox() {
    page.classList.add('is-inbox');
    page.innerHTML =
      '<div class="ib-split le-grid le-tile-grid"><div class="ib-items" role="list"><p class="hint" style="padding:16px">Loading' + ELLIPSIS + '</p></div>' +
        '<section class="ib-thread" aria-live="polite"><div class="ib-thread-empty">Pick a conversation to see it here.</div></section></div>';
    document.getElementById('ibSearch').value = state.q;
    document.querySelector('.ib-tabs').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-view]');
      if (!b) return;
      state.view = b.getAttribute('data-view');
      refreshList();
    });
    var spaceSeg = document.getElementById('ibSpaceSeg');
    if (spaceSeg) spaceSeg.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-ib-scope]');
      if (!b) return;
      state.scope = b.getAttribute('data-ib-scope') === 'all' ? 'all' : 'space';
      state.agent = '';
      renderSpaceSeg();
      refreshList();
    });
    renderSpaceSeg();
    if (window.leShell && window.leShell.spacesReady) window.leShell.spacesReady.then(renderSpaceSeg);
    document.addEventListener('le-space-change', function () {
      renderSpaceSeg();
      if (state.scope !== 'all') { state.agent = ''; refreshList(); }
    });
    document.getElementById('ibWorkflow').addEventListener('change', function (ev) { state.workflow = ev.currentTarget.value; refreshList(); });
    document.getElementById('ibAgent').addEventListener('change', function (ev) { state.agent = ev.currentTarget.value; refreshList(); });
    var impactSelect = document.getElementById('ibImpact');
    impactSelect.value = state.impact;
    impactSelect.addEventListener('change', function (ev) { state.impact = ev.currentTarget.value; refreshList(); });
    var search = document.getElementById('ibSearch');
    var timer = null;
    search.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () { state.q = search.value.trim(); refreshList(); }, 300);
    });
    page.querySelector('.ib-items').addEventListener('click', function (ev) {
      var a = ev.target.closest('[data-item]');
      if (!a || ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
      ev.preventDefault();
      selectItem(a.getAttribute('data-item'));
    });
  }

  function renderList(data) {
    listed = data;
    var items = data.items || [];
    (data.workflows || []).forEach(function (w) { workflows[w.id] = w.title; });
    state.view = data.view || state.view || 'all';
    var counts = data.counts || {};
    document.querySelector('.ib-tabs').innerHTML = VIEWS.map(function (v) {
      var n = counts[v[0]];
      return '<button type="button" role="tab" data-view="' + v[0] + '" aria-selected="' + (state.view === v[0]) + '">' + v[1] +
        (n ? '<span class="ib-count' + (v[0] === 'needs' ? ' on' : '') + '">' + n + '</span>' : '') + '</button>';
    }).join('');
    var select = document.getElementById('ibWorkflow');
    select.innerHTML = '<option value="">All workflows</option>' + Object.keys(workflows).sort(function (a, b) { return workflows[a].localeCompare(workflows[b]); })
      .map(function (id) { return '<option value="' + esc(id) + '"' + (id === state.workflow ? ' selected' : '') + '>' + esc(workflows[id]) + '</option>'; }).join('');
    var agentSelect = document.getElementById('ibAgent');
    agentSelect.innerHTML = '<option value="">All agents</option>' + (data.agents || []).map(function (a) { return '<option value="' + esc(a.name) + '"' + (a.name === state.agent ? ' selected' : '') + '>' + esc(a.label) + '</option>'; }).join('');
    var box = page.querySelector('.ib-items');
    var top = box.scrollTop;
    // Suggestions first: a limit people keep approving past.
    var hints = (data.hints || []).map(function (h) {
      return '<div class="ib-hint"><b>Suggestion</b><span>' + esc(h.text) + '</span><a href="' + esc(h.href) + '">' + 'Open its permission rules' + '</a></div>';
    }).join('');
    box.innerHTML = hints + (items.length ? items.map(itemHtml).join('') : '<p class="ib-empty">' + esc(EMPTY[state.view] || EMPTY.all) + '</p>');
    box.scrollTop = top;
    // Wide enough for both: the first conversation opens beside the list.
    // The first conversation opens beside the list; a workflow ready to
    // improve isn't one (it links to its Feedback tab).
    var first = items.filter(function (i) { return !(i.waiting && i.waiting.indexOf('improve') !== -1); })[0];
    if (!state.item && first && window.matchMedia('(min-width: 861px)').matches) selectItem(first.id, true);
    // The open one changed (a decision, a new step): shown again, unless
    // someone is typing in it.
    var current = items.filter(function (i) { return i.id === state.item; })[0];
    if (current && openThread && openThread.lastActivity !== current.lastActivity && !threadInUse()) loadThread(state.item);
  }

  function refreshList() {
    history.replaceState(null, '', pageUrl());
    return fetch(listUrl(), { headers: { accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : r.json().then(function (b) { throw new Error(b.error || 'HTTP ' + r.status); }); })
      .then(renderList)
      .catch(function (err) { var box = page.querySelector('.ib-items'); if (box) box.innerHTML = '<p class="error">Could not load the Inbox: ' + esc(err.message) + '</p>'; });
  }

  function selectItem(id, quiet) {
    // A workflow ready to improve ("i-<agent>/<workflow>") has no conversation.
    if (String(id).indexOf('i-') === 0 && String(id).indexOf('/') !== -1) return;
    state.item = id;
    history.replaceState(null, '', pageUrl());
    var cards = page.querySelectorAll('.ib-item');
    for (var i = 0; i < cards.length; i++) cards[i].classList.toggle('is-selected', cards[i].getAttribute('data-item') === id);
    page.querySelector('.ib-split').classList.toggle('has-thread', !quiet);
    loadThread(id);
  }

  // Something being written in the open conversation: an answer, a
  // reason, changed arguments.
  function threadInUse() {
    var boxes = page.querySelectorAll('.ib-thread textarea');
    for (var i = 0; i < boxes.length; i++) if ((boxes[i].value && !boxes[i].hidden && boxes[i].className.indexOf('ib-args') === -1) || boxes[i] === document.activeElement) return true;
    return false;
  }

  function loadThread(id) {
    var box = page.querySelector('.ib-thread');
    if (!openThread || openThread.id !== id) box.innerHTML = '<div class="ib-thread-empty">Loading' + ELLIPSIS + '</div>';
    var early = earlyThread && earlyThread.id === id ? earlyThread.response : null;
    earlyThread = null;
    return (early || fetch('/inbox/cases/' + encodeURIComponent(id), { headers: { accept: 'application/json' } }))
      .then(function (r) { return r.ok ? r.json() : r.json().then(function (b) { throw new Error(b.error || 'HTTP ' + r.status); }); })
      .then(function (c) {
        if (state.item !== id) return;
        var item = listed && (listed.items || []).filter(function (i) { return i.id === id; })[0];
        openThread = { id: id, lastActivity: item ? item.lastActivity : null };
        renderThread(c);
      })
      .catch(function (err) { if (state.item === id) box.innerHTML = '<div class="ib-thread-empty"><p class="error">Could not open it: ' + esc(err.message) + '</p></div>'; });
  }

  var SOURCES = { webhook: 'a webhook', schedule: 'a schedule', console: 'Run now', api: 'an app', assignment: 'an assignment', chain: 'another agent', message: 'a message' };
  // Who a run's first message is from, by what started it.
  var STARTERS = { webhook: 'Webhook', schedule: 'Schedule', console: 'Run now', api: 'An app', assignment: 'Assignment', chain: 'Another agent', message: 'A message' };
  var VIAS = { telegram: 'Telegram', slack: 'Slack', lark: 'Lark', chat: 'Chat' };

  var ICON_AGENT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="7" width="16" height="12" rx="3"/><path d="M12 3v4"/><circle cx="9" cy="13" r="1"/><circle cx="15" cy="13" r="1"/></svg>';
  var ICON_GEAR = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/></svg>';
  // Who said it, as a chat shows it: the agent's icon, or a person's
  // initial.
  function avatarHtml(kind, who) {
    var face = kind === 'agent' ? ICON_AGENT : esc(String(who || '?').trim().charAt(0).toUpperCase() || '?');
    return '<span class="ib-avatar" aria-hidden="true">' + face + '</span>';
  }
  // The last one to speak in the thread being drawn: a run of messages
  // from the same one shows its name and time once.
  var lastSpeaker = '';
  function msgHtml(kind, who, at, body, extra) {
    var speaker = kind + '|' + (who || '');
    var cont = speaker === lastSpeaker && kind !== 'system';
    lastSpeaker = speaker;
    return '<li class="ib-msg ' + kind + (extra ? ' ' + extra : '') + (cont ? ' cont' : '') + '">' + avatarHtml(kind, who) +
      '<div class="ib-msg-body">' + (who || at ? '<span class="ib-msg-who">' + (who ? '<strong>' + esc(who) + '</strong>' : '') + (who && at ? DOT : '') + (at ? '<span title="' + esc(when(at)) + '">' + esc(ago(at)) + '</span>' : '') + '</span>' : '') +
      '<div class="ib-bubble">' + body + '</div></div></li>';
  }
  function activityHtml(s) {
    return '<li class="ib-act' + (s.failed ? ' failed' : '') + '"><details><summary>' + ICON_GEAR + (s.failed ? 'Tried ' : 'Used ') + '<code>' + esc(s.tool) + '</code>' + (s.failed ? ' (failed)' : '') + '</summary>' +
      '<pre class="ib-pre">' + esc(JSON.stringify(s.args, null, 2)) + '</pre>' + (s.result != null ? '<pre class="ib-pre" style="margin-top:6px">' + esc(s.result) + '</pre>' : '') + '</details></li>';
  }

  // The conversation, in order: what started it, then the agent's words,
  // the tools it used, what it asked and what people answered or decided,
  // then what it waits on now (answer or decide right there) or how it
  // ended.
  function threadMessagesHtml(c) {
    var run = c.run;
    var agent = c.agentLabel || c.agent;
    var out = [];
    lastSpeaker = '';
    if (run) {
      // What started it, as the first message: from whoever started it,
      // with the workflow and its inputs.
      var params = run.params && Object.keys(run.params).length ? kvHtml(run.params) : '';
      var from = run.source === 'schedule' ? (run.task_name || 'Schedule') : run.source === 'message' ? (run.asked_by || VIAS[run.via] || 'A message') : (STARTERS[run.source] || 'Started');
      var startedAt = new Date(run.started_at);
      out.push('<li class="ib-day" title="' + esc(when(run.started_at)) + '">' + esc(startedAt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: startedAt.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) + ', ' + startedAt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })) + '</li>');
      out.push(msgHtml('person', from, run.started_at, '<div>Run <strong>' + esc(c.workflowTitle || c.agentLabel || c.agent) + '</strong></div>' + params, 'request'));
    }
    var decisions = ((run && run.decisions) || []).slice().sort(function (a, b) { return String(a.at).localeCompare(String(b.at)); });
    var answers = ((run && run.answers) || []).slice().sort(function (a, b) { return String(a.at).localeCompare(String(b.at)); });
    var waitingTools = c.pending.filter(function (p) { return p.kind === 'approval'; }).map(function (p) { return p.tool; });
    var lastText = '';
    c.steps.forEach(function (s) {
      lastText = s.kind === 'text' ? s.text.trim() : '';
      if (s.kind === 'text') { out.push(msgHtml('agent', agent, '', '<div class="ib-md">' + renderMarkdownPreview(s.text) + '</div>')); return; }
      if (s.kind === 'question') {
        if (s.answer == null) return;
        var a = answers.shift();
        out.push(msgHtml('agent', agent, '', '<div class="ib-md">' + renderMarkdownPreview(s.question) + '</div>'));
        out.push(msgHtml('person', a && a.by ? a.by : 'Answer', a && a.at, '<div style="white-space:pre-wrap">' + esc(s.answer) + '</div>'));
        return;
      }
      var di = -1;
      for (var k = 0; k < decisions.length; k++) if (decisions[k].tool === s.tool) { di = k; break; }
      if (di >= 0) {
        var d = decisions.splice(di, 1)[0];
        out.push(msgHtml('agent', agent, '', 'Wants to run <code>' + esc(s.tool) + '</code>' + '<details><summary class="hint">With these values</summary>' + kvHtml(d.edited && d.before ? d.before : s.args) + '</details>'));
        var change = d.edited ? changeOf(d.before, d.after) : '';
        out.push(msgHtml('person', d.by || 'Decision', d.at, '<strong>' + (d.approved ? (d.edited ? 'Approved with changes' : 'Approved') : 'Denied') + '</strong>' +
          (d.reason ? '<div>' + String.fromCharCode(8220) + esc(d.reason) + String.fromCharCode(8221) + '</div>' : '') + (change ? '<div class="ib-change">' + change + '</div>' : ''), d.approved ? '' : 'is-denied'));
        if (d.approved) out.push(activityHtml(s));
        return;
      }
      // Waiting on a decision: asked below, with its buttons.
      if (s.result == null && waitingTools.indexOf(s.tool) !== -1) return;
      out.push(activityHtml(s));
    });
    c.pending.forEach(function (p) { out.push('<li class="ib-msg agent ask">' + avatarHtml('agent', agent) + '<div class="ib-msg-body"><span class="ib-msg-who"><strong>' + esc(agent) + '</strong>' + (p.createdAt ? DOT + esc(ago(p.createdAt)) : '') + '</span><div class="ib-bubble">' + pendingHtml(p) + '</div></div></li>'); lastSpeaker = ''; });
    if (run && !c.pending.length) {
      if (run.status === 'running') out.push('<li class="ib-msg agent"><span class="ib-typing">' + esc(agent) + ' is working' + ELLIPSIS + '</span></li>');
      if (run.status === 'error') out.push(msgHtml('agent', agent, run.finished_at, '<strong>Failed.</strong> ' + esc(run.error || 'It stopped with an error.') +
        (run.output_errors && run.output_errors.length ? '<ul class="ib-schema-errors">' + run.output_errors.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul>' : ''), 'failed'));
      // Its result, unless that's what it just said.
      if (run.status === 'done' && !(run.output === undefined && lastText && lastText === String(run.result || '').trim())) out.push(msgHtml('agent', agent, run.finished_at, run.output !== undefined
        ? '<pre class="ib-pre">' + esc(JSON.stringify(run.output, null, 2)) + '</pre>'
        : '<div class="ib-md">' + renderMarkdownPreview(run.result || 'Done.') + '</div>'));
      if (run.status === 'done') out.push(feedbackHtml(run));
    }
    return out.join('');
  }

  // How a finished run did, in a person's words: Good or Needs work, a
  // note, and the result as it should have been. It feeds the workflow's
  // Feedback tab and Self-Improve. Shown as given once given, to change.
  function feedbackHtml(run) {
    var f = run.feedback;
    if (!canDecide()) return f ? '<li class="ib-fb"><span class="hint">Feedback: ' + esc(f.verdict === 'good' ? 'Good' : f.verdict === 'bad' ? 'Needs work' : 'given') + (f.note ? DOT + esc(f.note) : '') + '</span></li>' : '';
    var given = f ? '<div class="ib-fb-given"><span class="ib-state ' + (f.verdict === 'bad' ? 'bad' : 'good') + '">' + (f.verdict === 'bad' ? 'Needs work' : f.verdict === 'good' ? 'Good' : 'Feedback given') + '</span>' +
        (f.note ? '<span>' + String.fromCharCode(8220) + esc(f.note) + String.fromCharCode(8221) + '</span>' : '') +
        (f.remember ? '<span class="ib-state">Always follow this</span>' : '') +
        '<span class="hint">' + esc((f.by ? f.by + DOT : '') + ago(f.at)) + '</span>' + (f.verdict === 'bad' && fullAccess && run.agent ? '<a href="' + esc(feedbackHref(run)) + '">Improve this agent</a>' : '') + '<button type="button" class="ib-fb-change">Change</button></div>' : '';
    return '<li class="ib-fb" data-run="' + esc(run.run_id) + '">' + given +
      '<div class="ib-fb-ask"' + (f ? ' hidden' : '') + '><span class="ib-fb-q">How did it do?</span>' +
        '<span class="ib-fb-pick"><button type="button" data-verdict="good"' + (f && f.verdict === 'good' ? ' aria-pressed="true"' : '') + '>' + String.fromCodePoint(128077) + ' Good</button>' +
        '<button type="button" data-verdict="bad"' + (f && f.verdict === 'bad' ? ' aria-pressed="true"' : '') + '>' + String.fromCodePoint(128078) + ' Needs work</button></span></div>' +
      '<form class="ib-fb-form" hidden>' +
        '<textarea name="note" maxlength="1000" placeholder="What should change? (optional) e.g. give the tracking number, keep it shorter">' + esc(f && f.note ? f.note : '') + '</textarea>' +
        '<details><summary>Fix the result yourself (optional)</summary><textarea name="final" class="ib-fb-final">' + esc(f && f.final != null ? f.final : (run.result || '')) + '</textarea><span class="hint">Change it to what you' + String.fromCharCode(8217) + 'd actually send. The agent learns from the difference.</span></details>' +
        // A rule from this one note or fix, at once: only once there's a
        // note or a changed result to make it from.
        '<label class="ib-fb-remember"' + (f && (f.note || (f.final != null && f.final !== run.result)) ? '' : ' hidden') + '><input type="checkbox" name="remember"' + (f && f.remember ? ' checked' : '') + '><span><b>Always follow this from now on</b><span class="hint">Drafts an improvement to this agent right away, instead of waiting for more feedback. It' + String.fromCharCode(8217) + 's evaluated on past runs before it goes live.</span></span></label>' +
        '<div class="ib-actions"><button type="submit" class="ib-btn">Send feedback</button><button type="button" class="ib-btn plain ib-fb-cancel">Cancel</button><span class="hint ib-fb-result" role="status"></span></div>' +
      '</form></li>';
  }

  function wireFeedback(c) {
    var box = page.querySelector('.ib-thread .ib-fb[data-run]');
    if (!box) return;
    var run = c.run;
    var verdict = run.feedback && run.feedback.verdict;
    var ask = box.querySelector('.ib-fb-ask');
    var form = box.querySelector('.ib-fb-form');
    var change = box.querySelector('.ib-fb-change');
    if (change) change.addEventListener('click', function () { box.querySelector('.ib-fb-given').hidden = true; ask.hidden = false; form.hidden = false; });
    ask.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-verdict]');
      if (!b) return;
      verdict = b.getAttribute('data-verdict');
      var all = ask.querySelectorAll('[data-verdict]');
      for (var i = 0; i < all.length; i++) all[i].setAttribute('aria-pressed', String(all[i] === b));
      form.hidden = false;
      form.querySelector('textarea[name="note"]').focus();
    });
    // Always follow this: offered once there's a note or a changed result.
    var remember = form.querySelector('.ib-fb-remember');
    var noteBox = form.querySelector('textarea[name="note"]');
    var finalBox = form.querySelector('textarea[name="final"]');
    var syncRemember = function () {
      var show = Boolean(noteBox.value.trim()) || finalBox.value !== (run.result || '');
      remember.hidden = !show;
      if (!show) remember.querySelector('input').checked = false;
    };
    noteBox.addEventListener('input', syncRemember);
    finalBox.addEventListener('input', syncRemember);
    form.querySelector('.ib-fb-cancel').addEventListener('click', function () {
      form.hidden = true;
      var given = box.querySelector('.ib-fb-given');
      if (given) { given.hidden = false; ask.hidden = true; }
    });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var result = form.querySelector('.ib-fb-result');
      if (!verdict) { result.textContent = 'Choose Good or Needs work first.'; return; }
      var body = { verdict: verdict };
      var note = form.querySelector('textarea[name="note"]').value.trim();
      if (note) body.note = note;
      var final = form.querySelector('textarea[name="final"]').value;
      if (final !== (run.result || '')) body.final = final;
      if (form.querySelector('input[name="remember"]').checked) body.remember = true;
      var send = form.querySelector('[type="submit"]');
      send.disabled = true;
      result.textContent = 'Sending' + ELLIPSIS;
      fetch('/inbox/cases/' + encodeURIComponent(run.run_id) + '/feedback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().then(function (b) { if (!r.ok) throw new Error(b.error || 'Could not send it'); return b; }); })
        .then(function () { openThread = null; loadThread(c.id); })
        .catch(function (err) { send.disabled = false; result.textContent = err.message; });
    });
  }

  function renderThread(c) {
    var box = page.querySelector('.ib-thread');
    var run = c.run;
    var status = stateHtml({ waiting: c.pending.map(function (p) { return p.kind; }), status: run ? run.status : 'awaiting_approval' });
    var canArchive = canDecide() && !c.pending.length && run && run.status !== 'running';
    var msgs = box.querySelector('.ib-msgs');
    var keepScroll = openThread && msgs && msgs.getAttribute('data-id') === c.id ? msgs.scrollTop : null;
    box.innerHTML =
      '<header class="ib-thread-head"><div class="ib-thread-top"><div class="ib-thread-tools"><button type="button" class="ib-thread-back">' + String.fromCharCode(8592) + ' Inbox</button></div><h2>' + esc(c.title) + '</h2>' +
        '<div class="ib-thread-tools">' + (canArchive ? '<button type="button" data-act="archive">' + (c.archived ? 'Unarchive' : 'Archive') + '</button>' : '') +
          (fullAccess && run ? '<a href="' + esc(traceHref(c)) + '">View trace</a>' : '') + '</div></div>' +
        '<div class="ib-chips">' + status + (c.archived ? '<span class="ib-state">Archived</span>' : '') + '<span>' + caseLinks(c) + '</span></div></header>' +
      '<ol class="ib-msgs" data-id="' + esc(c.id) + '">' + threadMessagesHtml(c) + '</ol>';
    msgs = box.querySelector('.ib-msgs');
    // The latest at the bottom, in view; a redraw keeps where it was.
    msgs.scrollTop = keepScroll != null ? keepScroll : msgs.scrollHeight;
    box.querySelector('.ib-thread-back').addEventListener('click', function () {
      state.item = '';
      openThread = null;
      history.replaceState(null, '', pageUrl());
      page.querySelector('.ib-split').classList.remove('has-thread');
    });
    var archive = box.querySelector('[data-act="archive"]');
    if (archive) archive.addEventListener('click', function () {
      archive.disabled = true;
      fetch('/inbox/cases/' + encodeURIComponent(c.id) + '/archive', { method: c.archived ? 'DELETE' : 'POST' })
        .then(function (r) { return r.json().then(function (b) { if (!r.ok) throw new Error(b.error || 'That did not work'); }); })
        .then(function () { openThread = null; loadThread(c.id); refreshList(); })
        .catch(function (err) { archive.disabled = false; archive.textContent = err.message; });
    });
    wireCase(c);
    wireFeedback(c);
  }

  function valueHtml(v) {
    if (v == null) return '<span class="hint">(empty)</span>';
    if (typeof v === 'object') return '<pre class="ib-pre">' + esc(JSON.stringify(v, null, 2)) + '</pre>';
    return esc(String(v));
  }
  function kvHtml(obj) {
    var keys = Object.keys(obj || {});
    if (!keys.length) return '<p class="hint" style="margin:0">None.</p>';
    return '<dl class="ib-kv">' + keys.map(function (k) { return '<dt>' + esc(k) + '</dt><dd>' + valueHtml(obj[k]) + '</dd>'; }).join('') + '</dl>';
  }

  function safePreviewUrl(u) {
    if (typeof u !== 'string') return '';
    var t = u.trim();
    if (t.indexOf('https://') === 0 || t.indexOf('http://') === 0) return t;
    return '';
  }
  function previewHtml(pv) {
    if (!pv || typeof pv.summary !== 'string' || !pv.summary) return '';
    var imp = pv.impact === 'high' || pv.impact === 'medium' || pv.impact === 'low'
      ? '<span class="ib-impact ' + pv.impact + '">' + esc(pv.impact) + ' impact</span>'
      : '';
    var fields = Array.isArray(pv.fields) && pv.fields.length
      ? '<dl class="ib-kv">' + pv.fields.map(function (f) { return '<dt>' + esc(f.label) + '</dt><dd>' + esc(f.value) + '</dd>'; }).join('') + '</dl>'
      : '';
    var diff = pv.diff && typeof pv.diff.before === 'string' && typeof pv.diff.after === 'string'
      ? '<div class="ib-diff">' +
          '<div class="ib-diff-col"><span>Before</span><pre class="ib-pre">' + esc(pv.diff.before) + '</pre></div>' +
          '<div class="ib-diff-col"><span>After</span><pre class="ib-pre">' + esc(pv.diff.after) + '</pre></div>' +
        '</div>'
      : '';
    var links = Array.isArray(pv.links) && pv.links.length
      ? '<div class="ib-pv-links">' + pv.links.map(function (l) {
          var href = safePreviewUrl(l && l.url);
          return href ? '<a class="ib-link" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + esc(l.label || href) + '</a>' : '';
        }).filter(Boolean).join('') + '</div>'
      : '';
    return '<div class="ib-pv"><div class="ib-pv-head">' + imp + '<p class="ib-pv-summary">' + esc(pv.summary) + '</p></div>' + fields + diff + links + '</div>';
  }

  function pendingHtml(p) {
    var locked = canDecide() ? '' : '<p class="hint" style="margin:0">Your role can see this but not decide.</p>';
    if (p.kind === 'question') {
      var rem = p.remember && p.remember.enabled ? p.remember : null;
      var reasonList = Array.isArray(p.reasons) && p.reasons.length ? p.reasons : (rem && Array.isArray(rem.reasons) ? rem.reasons : []);
      var reasonsHtml = reasonList.length
        ? '<div class="ib-remember-reasons"><span class="ib-remember-sim-title">Common reasons (tap to include):</span><div class="ib-actions">' +
            reasonList.map(function (r) { return '<button type="button" class="ib-btn opt ib-reason-chip" data-reason="' + esc(r) + '" aria-pressed="false">' + esc(r) + '</button>'; }).join('') +
          '</div></div>'
        : '';
      var rememberHtml = '';
      if (rem) {
        var isCust = rem.scope === 'customer';
        var scopeRadioName = 'ibRemScope_' + esc(p.pendingId);
        var scopeChooserHtml = isCust
          ? '<div class="ib-remember-scope"><span class="ib-remember-sim-title">Who should this apply to?</span>' +
              '<label class="ib-remember-opt"><input type="radio" name="' + scopeRadioName + '" class="ib-remember-scope-radio" value="customer" checked><span>Only for this customer (' + esc(rem.customerId || '') + ')</span></label>' +
              '<label class="ib-remember-opt"><input type="radio" name="' + scopeRadioName + '" class="ib-remember-scope-radio" value="agent"><span>For all customers (general rule)</span></label>' +
            '</div>'
          : '';
        var scopeNote = isCust
          ? '<p class="hint ib-remember-note ib-remember-scope-cust">Saved only for this customer (' + esc(rem.customerId || '') + ').</p>' +
            '<p class="hint ib-remember-note warn ib-remember-scope-all" hidden>Visible to every customer' + String.fromCharCode(8217) + 's runs ' + String.fromCharCode(8212) + ' remove names, order numbers, and personal details before saving.</p>'
          : (rem.anonymousWarning ? '<p class="hint ib-remember-note warn">Visible to all runs of this agent ' + String.fromCharCode(8212) + ' remove any personal details before saving.</p>' : '');
        var simBlock = function (list, cls, hidden) {
          if (!Array.isArray(list) || !list.length) return '';
          var rName = 'ibRemReplace_' + cls + '_' + esc(p.pendingId);
          return '<div class="ib-remember-similar ' + cls + '"' + (hidden ? ' hidden' : '') + '><span class="ib-remember-sim-title">Similar past decision found:</span>' +
            '<label class="ib-remember-opt"><input type="radio" name="' + rName + '" class="ib-remember-replace-radio" value="" checked><span>Save as a separate decision</span></label>' +
            list.map(function (m) {
              var byBits = [m.decidedBy ? 'by ' + m.decidedBy : '', m.updatedAt ? String(m.updatedAt).slice(0, 10) : ''].filter(Boolean).join(DOT);
              return '<label class="ib-remember-opt"><input type="radio" name="' + rName + '" class="ib-remember-replace-radio" value="' + esc(m.id) + '">' +
                '<span><b>Update existing:</b> ' + esc(m.content) + (byBits ? ' <span class="hint">(' + esc(byBits) + ')</span>' : '') + '</span></label>';
            }).join('') +
          '</div>';
        };
        var simHtml = simBlock(rem.similar, 'ib-sim-primary', false) + (isCust ? simBlock(rem.similarAgent, 'ib-sim-agent', true) : '');
        rememberHtml = '<div class="ib-remember">' +
          '<label class="ib-remember-check"><input type="checkbox" class="ib-remember-toggle"><span>Remember this for similar cases</span></label>' +
          '<div class="ib-remember-box" hidden>' +
            '<span class="ib-remember-label">What the agent will remember (lead with the deciding facts and why, not just this one item):</span>' +
            '<textarea class="ib-remember-text" maxlength="1000" placeholder="Deciding facts ' + String.fromCharCode(8594) + ' decision and why (Example: specific item or request)"></textarea>' +
            '<p class="hint ib-remember-note ib-remember-why" hidden>Add a short reason (why) so this applies to similar cases, not just this one item.</p>' +
            scopeChooserHtml + scopeNote + simHtml +
          '</div></div>';
      }
      return '<div class="ib-card needs" data-pending="' + esc(p.pendingId) + '" data-kind="question"><h3>Question for you</h3>' +
        '<div class="ib-question ib-md">' + renderMarkdownPreview(p.question || '') + '</div>' +
        (canDecide()
          ? (p.options && p.options.length ? '<div class="ib-actions">' + p.options.map(function (o) { return '<button type="button" class="ib-btn opt" data-option="' + esc(o) + '">' + esc(o) + '</button>'; }).join('') + '</div>' : '') +
            reasonsHtml +
            '<textarea class="ib-answer" placeholder="Your answer"></textarea>' +
            rememberHtml +
            '<div class="ib-actions"><button type="button" class="ib-btn" data-act="answer">Answer</button><span class="hint ib-result" role="status"></span></div>'
          : locked) +
        '</div>';
    }
    var pvCard = p.preview ? previewHtml(p.preview) : '';
    var body = pvCard
      ? pvCard + '<details class="ib-raw-args" open><summary>What will run (<code>' + esc(p.tool) + '</code>)</summary>' + kvHtml(p.args) + '</details>'
      : '<p class="ib-question">The agent wants to run <code>' + esc(p.tool) + '</code> with:</p>' + kvHtml(p.args);
    var impact = p.preview && (p.preview.impact === 'high' || p.preview.impact === 'medium' || p.preview.impact === 'low') ? p.preview.impact : '';
    return '<div class="ib-card needs" data-pending="' + esc(p.pendingId) + '" data-kind="approval"' + (impact ? ' data-impact="' + impact + '"' : '') + '><h3>Approve this?</h3>' +
      body +
      (canDecide()
        ? (pvCard ? '<p class="hint ib-pv-stale" hidden>The preview above describes the original request. What runs is what you enter here.</p>' : '') +
          '<textarea class="ib-args mono" hidden>' + esc(JSON.stringify(p.args, null, 2)) + '</textarea>' +
          '<textarea class="ib-deny-reason" hidden placeholder="Why not? (optional) The agent reads this, and it' + String.fromCharCode(8217) + 's kept with the run."></textarea>' +
          '<div class="ib-actions"><button type="button" class="ib-btn" data-act="approve">Approve</button>' +
            '<button type="button" class="ib-btn plain" data-act="change">Change</button>' +
            '<button type="button" class="ib-btn bad" data-act="deny">Deny</button><span class="hint ib-result" role="status"></span></div>' +
          '<p class="hint ib-keys">Keys: <kbd>A</kbd> approve' + (impact === 'high' ? ' (high impact: <kbd>Shift</kbd>+<kbd>A</kbd>)' : '') + DOT + '<kbd>D</kbd> deny' + DOT + '<kbd>E</kbd> change the arguments</p>'
        : locked) +
      '</div>';
  }

  // What a person changed before approving: each field whose value
  // differs, from what the agent asked for to what ran.
  function changeOf(before, after) {
    if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return '';
    var keys = Object.keys(before).concat(Object.keys(after).filter(function (k) { return !(k in before); }));
    var show = function (v) { var t = v === undefined ? '(none)' : typeof v === 'string' ? v : JSON.stringify(v); return esc(t.length > 160 ? t.slice(0, 160) + String.fromCharCode(8230) : t); };
    return keys.filter(function (k) { return JSON.stringify(before[k]) !== JSON.stringify(after[k]); }).map(function (k) {
      return '<div><code>' + esc(k) + '</code>: <del>' + show(before[k]) + '</del> ' + String.fromCharCode(8594) + ' <ins>' + show(after[k]) + '</ins></div>';
    }).join('');
  }

  // The case's workflow and agent, each opening its page. An approver or
  // viewer can open only the Inbox, so for them they're plain text.
  function caseLinks(c) {
    if (document.querySelector('.le-app.le-inbox-only')) return esc(c.agentLabel || c.agent) + DOT + esc(c.workflowTitle);
    var agentUrl = '/agents/config?agent=' + encodeURIComponent(c.agent);
    var wf = c.workflowId ? '<a class="ib-link" href="' + agentUrl + '">' + esc(c.workflowTitle) + '</a>' : esc(c.workflowTitle);
    return '<a class="ib-link" href="' + agentUrl + '">' + esc(c.agentLabel || c.agent) + '</a>' + DOT + wf;
  }

  function send(card, path, body) {
    var result = card.querySelector('.ib-result');
    var buttons = card.querySelectorAll('button');
    for (var i = 0; i < buttons.length; i++) buttons[i].disabled = true;
    result.textContent = 'Sending' + ELLIPSIS;
    return fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (b) { return { ok: r.ok, body: b }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.body.error || 'That did not work');
        var waitMs = 1200;
        if (r.body.remembered === false && r.body.rememberError) {
          result.textContent = 'Answer sent, but it wasn' + String.fromCharCode(8217) + 't remembered: ' + r.body.rememberError;
          waitMs = 4000;
        } else if (r.body.remembered === true) {
          result.textContent = (r.body.rememberedEntry && r.body.rememberedEntry.replaced ? 'Done. Updated the saved decision.' : 'Done. Remembered for similar cases.') + ' The agent is carrying on' + ELLIPSIS;
        } else {
          result.textContent = 'Done. The agent is carrying on' + ELLIPSIS;
        }
        if (window.leShell && window.leShell.reloadInboxCount) window.leShell.reloadInboxCount();
        setTimeout(function () { openThread = null; if (state.item) loadThread(state.item); refreshList(); }, waitMs);
      })
      .catch(function (err) {
        result.textContent = err.message;
        for (var j = 0; j < buttons.length; j++) buttons[j].disabled = false;
      });
  }

  function wireCase(c) {
    var cards = page.querySelectorAll('[data-pending]');
    for (var i = 0; i < cards.length; i++) {
      (function (card) {
        var id = card.getAttribute('data-pending');
        if (card.getAttribute('data-kind') === 'question') {
          var pObj = (c.pending || []).filter(function (x) { return x.pendingId === id; })[0] || {};
          var remInfo = pObj.remember && pObj.remember.enabled ? pObj.remember : null;
          var answer = card.querySelector('.ib-answer');
          var remToggle = card.querySelector('.ib-remember-toggle');
          var remBox = card.querySelector('.ib-remember-box');
          var remText = card.querySelector('.ib-remember-text');
          var remWhy = card.querySelector('.ib-remember-why');
          var rememberEdited = false;
          var selectedOption = '';
          var selectedReason = '';
          var answerManual = false;
          var stripEndPunct = function (s) {
            var out = String(s || '').trim();
            while (out.length && '.!?'.indexOf(out.charAt(out.length - 1)) >= 0) out = out.slice(0, -1).trim();
            return out;
          };
          var composeAnswer = function () {
            if (selectedOption && selectedReason) return stripEndPunct(selectedOption) + '. ' + stripEndPunct(selectedReason) + '.';
            return selectedOption || selectedReason;
          };
          var updateWhyHint = function () {
            if (!remWhy) return;
            var ans = answer.value.trim();
            var words = ans ? ans.split(' ').filter(Boolean).length : 0;
            remWhy.hidden = !(remToggle && remToggle.checked && !rememberEdited && !selectedReason && words > 0 && words <= 2);
          };
          var defaultRememberLine = function () {
            var ans = answer.value.trim();
            var summary = remInfo && remInfo.caseSummary ? String(remInfo.caseSummary).trim() : '';
            if (summary) return ans ? summary + ' ' + String.fromCharCode(8594) + ' ' + ans : summary;
            var qText = String(pObj.question || '').trim();
            return ans ? (qText ? qText + ' ' + String.fromCharCode(8212) + ' ' + ans : ans) : qText;
          };
          var syncRememberLine = function () {
            if (remText && !rememberEdited) remText.value = defaultRememberLine();
            updateWhyHint();
          };
          if (remText) remText.addEventListener('input', function () { rememberEdited = true; updateWhyHint(); });
          if (answer) answer.addEventListener('input', function () { answerManual = true; syncRememberLine(); });
          var reasonBtns = card.querySelectorAll('[data-reason]');
          for (var rIdx = 0; rIdx < reasonBtns.length; rIdx++) {
            reasonBtns[rIdx].addEventListener('click', function (ev) {
              var b = ev.currentTarget;
              var val = b.getAttribute('data-reason') || '';
              selectedReason = selectedReason === val ? '' : val;
              for (var k = 0; k < reasonBtns.length; k++) {
                reasonBtns[k].setAttribute('aria-pressed', reasonBtns[k].getAttribute('data-reason') === selectedReason ? 'true' : 'false');
              }
              if (!answerManual) {
                answer.value = composeAnswer();
              } else if (selectedReason && answer.value.indexOf(selectedReason) < 0) {
                var curA = answer.value.trim();
                answer.value = curA ? stripEndPunct(curA) + '. ' + stripEndPunct(selectedReason) + '.' : selectedReason;
              }
              syncRememberLine();
              answer.focus();
            });
          }
          var scopeRadios = card.querySelectorAll('.ib-remember-scope-radio');
          var syncScopeUi = function () {
            var pickedScope = card.querySelector('.ib-remember-scope-radio:checked');
            var isAll = Boolean(pickedScope && pickedScope.value === 'agent');
            var noteCust = card.querySelector('.ib-remember-scope-cust');
            var noteAll = card.querySelector('.ib-remember-scope-all');
            var simPrim = card.querySelector('.ib-sim-primary');
            var simAg = card.querySelector('.ib-sim-agent');
            if (noteCust) noteCust.hidden = isAll;
            if (noteAll) noteAll.hidden = !isAll;
            if (simPrim) simPrim.hidden = isAll;
            if (simAg) simAg.hidden = !isAll;
          };
          for (var sIdx = 0; sIdx < scopeRadios.length; sIdx++) scopeRadios[sIdx].addEventListener('change', syncScopeUi);
          if (remToggle && remBox) {
            remToggle.addEventListener('change', function () {
              remBox.hidden = !remToggle.checked;
              if (remToggle.checked && remText && (!rememberEdited || !remText.value.trim())) {
                rememberEdited = false;
                remText.value = defaultRememberLine();
              }
              syncScopeUi();
              updateWhyHint();
            });
          }
          var opts = card.querySelectorAll('[data-option]');
          for (var o = 0; o < opts.length; o++) opts[o].addEventListener('click', function (ev) {
            selectedOption = ev.currentTarget.getAttribute('data-option') || '';
            answerManual = false;
            answer.value = composeAnswer();
            syncRememberLine();
            answer.focus();
          });
          var btn = card.querySelector('[data-act="answer"]');
          if (btn) btn.addEventListener('click', function () {
            var ans = answer.value.trim();
            if (!ans) { card.querySelector('.ib-result').textContent = 'Write an answer first.'; return; }
            var payload = { answer: ans };
            if (remToggle && remToggle.checked) {
              var line = remText ? remText.value.trim() : '';
              if (!line) { card.querySelector('.ib-result').textContent = 'Write what should be remembered, or untick Remember.'; return; }
              payload.remember = true;
              payload.rememberText = line;
              var pickedScope = card.querySelector('.ib-remember-scope-radio:checked');
              var activeSimSel = pickedScope && pickedScope.value === 'agent' ? '.ib-sim-agent .ib-remember-replace-radio:checked' : '.ib-sim-primary .ib-remember-replace-radio:checked';
              if (pickedScope && pickedScope.value) payload.rememberScope = pickedScope.value;
              var picked = card.querySelector(activeSimSel);
              if (picked && picked.value) payload.rememberReplaceId = picked.value;
            }
            send(card, '/pending-questions/' + encodeURIComponent(id) + '/answer', payload);
          });
          return;
        }
        var args = card.querySelector('.ib-args');
        var approve = card.querySelector('[data-act="approve"]');
        var change = card.querySelector('[data-act="change"]');
        var deny = card.querySelector('[data-act="deny"]');
        if (change) change.addEventListener('click', function () {
          args.hidden = !args.hidden;
          var stale = card.querySelector('.ib-pv-stale');
          if (stale) stale.hidden = args.hidden;
          approve.textContent = args.hidden ? 'Approve' : 'Approve as changed';
          change.textContent = args.hidden ? 'Change' : 'Cancel change';
          if (!args.hidden) args.focus();
        });
        if (approve) approve.addEventListener('click', function () {
          var body = { decision: 'approve' };
          if (!args.hidden) {
            try { body.editedArgs = JSON.parse(args.value); }
            catch (e) { card.querySelector('.ib-result').textContent = 'The changed arguments are not valid JSON: ' + e.message; return; }
          }
          send(card, '/pending-approvals/' + encodeURIComponent(id) + '/resolve', body);
        });
        if (deny) deny.addEventListener('click', function (ev) {
          var b = ev.currentTarget;
          var reason = card.querySelector('.ib-deny-reason');
          if (b.getAttribute('data-confirming') !== '1') { b.setAttribute('data-confirming', '1'); b.textContent = 'Confirm deny'; reason.hidden = false; reason.focus(); return; }
          var body = { decision: 'deny' };
          if (reason.value.trim()) body.reason = reason.value.trim();
          send(card, '/pending-approvals/' + encodeURIComponent(id) + '/resolve', body);
        });
      })(cards[i]);
    }
  }

  // Keyboard triage on the open conversation's approval: A approves (a
  // high-impact one only with Shift, so a stray key can't approve it), D
  // denies (asking for a reason first, like the button), E opens its
  // arguments to change. Never while typing.
  document.addEventListener('keydown', function (ev) {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    var t = ev.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    var key = String(ev.key || '').toLowerCase();
    if (key !== 'a' && key !== 'd' && key !== 'e') return;
    var card = page.querySelector('.ib-thread .ib-card.needs[data-kind="approval"]');
    if (!card) return;
    var act = key === 'a' ? 'approve' : key === 'd' ? 'deny' : 'change';
    var btn = card.querySelector('[data-act="' + act + '"]');
    if (!btn || btn.disabled) return;
    ev.preventDefault();
    if (act === 'approve' && card.getAttribute('data-impact') === 'high' && !ev.shiftKey) {
      var note = card.querySelector('.ib-result');
      if (note) note.textContent = 'High impact: press Shift+A, or click Approve.';
      return;
    }
    btn.click();
  });

  function start() {
    renderInbox();
    refreshList().then(function () { if (state.item && (!openThread || openThread.id !== state.item)) selectItem(state.item); });
    // The list keeps itself current while it's open.
    setInterval(function () {
      if (document.hidden) return;
      if (document.activeElement && document.activeElement.id === 'ibSearch') return;
      refreshList();
    }, 15000);
  }

  // The list doesn't wait for the person's role: only whether they can
  // decide depends on it, so a conversation already open is drawn again
  // if they turn out not to.
  start();
  (window.leShell && window.leShell.settings ? window.leShell.settings() : fetch('/config/settings').then(function (r) { return r.ok ? r.json() : null; }))
    .then(function (s) {
      var was = role;
      if (s && s.signIn && s.signIn.role) role = s.signIn.role;
      if (role !== was && state.item && openThread) { openThread = null; loadThread(state.item); }
    })
    .catch(function () {});
})();
</script>
</body>
</html>`

/** What an Inbox-only role sees on any other page. */
export function renderInboxOnlyPage(message: string): string {
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Inbox only</title>
${themeHeadHtml}<style>${devUiCss} .io { max-width: 460px; margin: 18vh auto 0; padding: 0 20px; display: grid; gap: 12px; } .io a { color: var(--accent-ink); font-weight: 600; }</style></head>
<body><div class="io"><h1 style="margin:0;font-size:20px">Inbox only</h1><p style="margin:0">${esc(message)}</p><p style="margin:0"><a href="/inbox">Open the Inbox</a></p></div></body></html>`
}
