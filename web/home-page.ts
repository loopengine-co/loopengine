// The console's home page (/ and /home). Under its top bar, a two-line
// question, "What should your agents take care of today?", and the box
// to answer it in, with the mascot perched on its edge. Two ways to send
// it: Suggest workflows (the default) starts a goal (web/goals-page.ts,
// which suggests the workflows it takes), One workflow plans a single one
// for the agent chosen (web/workflow-page.ts). Under the box, a link to
// connect apps, three ideas to start from, then what's waiting for you
// and the latest runs, from the Inbox's data (/inbox/items), each opening
// its conversation. Every workflow, as a table, is at /workflows.
// Once there are workflows (day 30, not day 1), it leads with what needs
// you, a pulse of the week (/home/overview), schedules still paused to turn
// on, and the workflows themselves, with the hero made compact and the
// starter ideas gone. New workflow opens its dialog right here.
// Like the other console pages, its inline script avoids backslashes and
// template placeholders, since it lives inside a template literal.
import { devUiCss, themeHeadHtml } from './dev-ui-styles.js'
import { consoleShellScript, consoleSidebarHtml } from './console-shell.js'
import { MASCOT_CSS, mascotSvg } from './mascot.js'
import { newWorkflowDialogCss, newWorkflowDialogHtml, newWorkflowDialogScript } from './new-workflow-dialog.js'

const IDEA_ICONS = {
  mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/></svg>',
  invoice: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6"/><path d="M9 13h6"/><path d="M9 17h4"/></svg>',
}

export const homePageHtml: string = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Home</title>
${themeHeadHtml}<style>${devUiCss}${MASCOT_CSS}${newWorkflowDialogCss}
  .hm { width: 100%; max-width: 860px; margin: 0 auto; display: grid; gap: 44px; padding: 0 0 56px; }
  /* The hero, between two guide lines. */
  .hm-hero { position: relative; display: grid; justify-items: center; gap: 0; padding: 7vh 56px 44px; border-left: 1px solid var(--line); border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); }
  .hm-q { margin: 0 0 18px; text-align: center; font-size: 40px; line-height: 1.15; font-weight: 400; letter-spacing: -0.03em; }
  .hm-q .soft { display: block; color: var(--ink-faint); }
  .hm-sub { margin: 0 0 22px; max-width: 560px; text-align: center; font-size: 14.5px; line-height: 1.5; color: var(--ink-muted); }
  .hm-start-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; margin: 0 0 26px; }
  .hm-start-actions a { height: 38px; padding: 0 16px; border-radius: 10px; font-size: 13.5px; font-weight: 600; display: inline-flex; align-items: center; text-decoration: none; }
  .hm-btn-ghost { border: 1px solid var(--line); background: var(--bg); color: var(--ink); }
  .hm-btn-ghost:hover { background: var(--surface); }
  .hm-or-flow { margin: 0 0 10px; font-size: 12.5px; color: var(--ink-faint); text-align: center; }
  .hm-topbar-ghost { height: 32px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 12.5px; font-weight: 500; display: inline-flex; align-items: center; text-decoration: none; }
  .hm-topbar-ghost:hover { background: var(--surface); }
  .hm-pack-badges { display: inline-flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .hm-pack-badge { font-size: 11px; font-weight: 600; padding: 1px 8px; border-radius: 999px; background: var(--surface); color: var(--ink-muted); border: 1px solid var(--line); }
  .hm-pack-badge.strong { background: var(--accent-soft); color: var(--accent-ink); border-color: transparent; }
  .hm-mascot { margin: 0 0 -16px; position: relative; z-index: 1; filter: drop-shadow(0 8px 10px rgba(0, 0, 0, .12)); }
  .hm-composer { width: 100%; max-width: 620px; border-radius: 18px; background: var(--surface); padding: 0 0 2px; }
  .hm-box { display: grid; gap: 12px; padding: 16px 16px 14px; border: 1px solid var(--line); border-radius: 18px; background: var(--bg); box-shadow: 0 3px 14px rgba(0, 0, 0, .06); transition: border-color .15s, box-shadow .15s; }
  .hm-box:focus-within { border-color: var(--ink-faint); box-shadow: 0 6px 22px rgba(0, 0, 0, .09); }
  .hm-box textarea { border: 0; padding: 2px 2px; min-height: 54px; max-height: 240px; resize: none; font-size: 15.5px; line-height: 1.5; background: none; }
  .hm-box textarea:focus { outline: none; }
  .hm-box-foot { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .hm-box-foot .le-seg { margin-right: auto; }
  .hm-agent { height: 34px; border: 0; background: none; font-size: 13px; color: var(--ink-muted); padding: 0 6px; }
  .hm-agent[hidden] { display: none; }
  .hm-send { width: 38px; height: 38px; padding: 0; border-radius: 11px; border: 0; background: var(--primary); color: var(--on-primary); display: grid; place-items: center; }
  .hm-send:hover:not(:disabled) { background: var(--primary); opacity: .88; }
  .hm-send:disabled { opacity: .3; }
  .hm-send svg { width: 17px; height: 17px; }
  .hm-connect { display: flex; align-items: center; gap: 8px; padding: 10px 16px 9px; font-size: 13px; color: var(--ink-muted); text-decoration: none; }
  .hm-connect:hover { color: var(--ink); }
  .hm-connect svg { width: 15px; height: 15px; flex: none; }
  .hm-keycard { width: 100%; max-width: 620px; margin-top: 14px; padding: 14px 16px; border-radius: 14px; background: var(--warn-soft); display: grid; gap: 8px; box-sizing: border-box; }
  .hm-keycard[hidden] { display: none; }
  .hm-keycard-title { font-size: 13.5px; font-weight: 600; color: var(--ink); }
  .hm-keycard-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .hm-keycard select { height: 36px; border-radius: 9px; font-size: 13px; width: auto; }
  .hm-keycard input[type="password"] { flex: 1; min-width: 200px; height: 36px; border-radius: 9px; font-size: 13px; }
  .hm-keycard .le-btn-dark { height: 36px; padding: 0 14px; border-radius: 9px; font-size: 13px; font-weight: 600; }
  .hm-guide { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .hm-guide-step { padding: 18px 20px; background: var(--bg); display: grid; gap: 6px; align-content: start; }
  .hm-guide-n { width: 22px; height: 22px; border-radius: 50%; background: var(--surface); color: var(--ink-muted); font-size: 11.5px; font-weight: 700; display: grid; place-items: center; }
  .hm-guide-step b { font-size: 14px; font-weight: 600; color: var(--ink); }
  .hm-guide-step span { font-size: 12.5px; line-height: 1.45; color: var(--ink-muted); }
  .hm-guide-foot { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 12px 18px; align-items: center; padding: 12px 20px; background: var(--surface); font-size: 13px; color: var(--ink-muted); }
  .hm-guide-foot a { color: var(--accent-ink); font-weight: 600; text-decoration: none; }
  .hm-guide-foot a:hover { text-decoration: underline; }
  .hm-ideas { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .hm-top { display: grid; }
  .hm-top .hm-ideas { border-top: 0; }
  .hm-top .hm-ideas::before, .hm-top .hm-ideas::after { display: none; }
  .hm-idea { display: flex; align-items: center; gap: 14px; padding: 22px 20px; border: 0; border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); border-radius: 0; background: var(--bg); text-align: left; font-size: 14px; line-height: 1.35; color: var(--ink-muted); height: auto; cursor: pointer; transition: background .15s, color .15s; }
  .hm-idea:hover:not(:disabled) { background: var(--surface); color: var(--ink); }
  .hm-idea-icon { width: 40px; height: 40px; flex: none; display: grid; place-items: center; border-radius: 11px; border: 1px solid var(--line); background: var(--bg); color: var(--ink-muted); box-shadow: 0 1px 2px rgba(0, 0, 0, .05); }
  .hm-idea-icon svg { width: 18px; height: 18px; }
  .hm-section { display: grid; gap: 12px; }
  .hm-section[hidden] { display: none; }
  .hm-section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
  .hm-label { margin: 0; font-size: 12px; color: var(--ink-faint); font-family: var(--font-mono); }
  .hm-section-head a { font-size: 12.5px; font-weight: 600; color: var(--ink-muted); text-decoration: none; }
  .hm-section-head a:hover { color: var(--ink); }
  .hm-list { grid-template-columns: minmax(0, 1fr); }
  .hm-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 16px; align-items: center; padding: 14px 18px; color: var(--ink); text-decoration: none; background: var(--bg); }
  .hm-row:hover { background: var(--surface); }
  .hm-row-main { display: grid; gap: 2px; min-width: 0; }
  .hm-row-title { font-weight: 600; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hm-row-sub { font-size: 12.5px; color: var(--ink-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hm-row-side { display: grid; justify-items: end; gap: 3px; font-size: 12px; color: var(--ink-faint); white-space: nowrap; }
  .hm-empty { padding: 20px 18px; font-size: 13px; color: var(--ink-muted); text-align: center; }
  .hm-state { font-size: 11.5px; font-weight: 600; padding: 1px 8px; border-radius: 999px; background: var(--surface-2); color: var(--ink-muted); }
  .hm-state.warn { background: var(--warn-soft); color: var(--warn); }
  .hm-state.good { background: var(--good-soft); color: var(--good); }
  .hm-state.bad { background: var(--bad-soft); color: var(--bad); }
  .hm-state.run { background: var(--accent-soft); color: var(--accent-ink); }
  .hm-page { padding-top: 0; max-width: none; }
  /* Day 30: what needs you and the week's pulse first, a compact hero, the
     starter ideas gone. */
  .hm.hm-active { gap: 28px; padding-top: 22px; }
  .hm.hm-active .hm-hero { padding: 26px 40px 24px; border-top: 1px solid var(--line); }
  .hm.hm-active .hm-q { font-size: 24px; margin-bottom: 16px; }
  .hm.hm-active .hm-q .soft { display: inline; margin-right: .3em; }
  .hm.hm-active .hm-mascot, .hm.hm-active #hmIdeas, .hm.hm-active .hm-sub, .hm.hm-active .hm-start-actions, .hm.hm-active .hm-or-flow { display: none; }
  .hm.hm-active #hmControl { order: -4; }
  .hm.hm-active #hmWaiting { order: -3; }
  .hm.hm-active #hmPulse { order: -2; }
  .hm.hm-active .hm-top { order: -1; }
  .hm.hm-active #hmAgents { order: 0; }
  .hm.hm-active #hmFlows { order: 1; }
  .hm.hm-active #hmRecent { order: 3; }
  .hm-pulse { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  /* Control plane: the safety switch, then four numbers for the week. */
  .hm-control { display: grid; gap: 12px; }
  .hm-control.le-tiles { gap: 0; }
  /* The prompt card: a rounded box of its own, like the rest. */
  .hm-hero { border-top: 1px solid var(--line); border-radius: 6px; }
  .hm-safety { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; padding: 12px 18px; border: 1px solid var(--line); border-radius: 14px; background: var(--bg); font-size: 13.5px; }
  .hm-safety.on { border-color: color-mix(in srgb, var(--warn) 45%, var(--line)); background: color-mix(in srgb, var(--warn-soft) 55%, var(--bg)); }
  .hm-safety svg { width: 18px; height: 18px; flex: none; color: var(--ink-muted); }
  .hm-safety.on svg { color: var(--warn); }
  .hm-safety-text { flex: 1; min-width: 240px; }
  .hm-safety-text b { font-weight: 600; }
  .hm-safety-text .hint { margin-left: 6px; }
  .hm-safety a { color: var(--accent-ink); font-size: 12.5px; font-weight: 600; text-decoration: none; white-space: nowrap; }
  .hm-safety a:hover { text-decoration: underline; }
  .hm-safety button { height: 32px; padding: 0 12px; border-radius: 9px; font-size: 12.5px; font-weight: 600; }
  .hm-kpi { display: grid; gap: 3px; padding: 14px 18px; background: var(--bg); color: var(--ink); text-decoration: none; align-content: start; }
  .hm-kpi:hover { background: var(--surface); }
  .hm-kpi-k { font-size: 12px; font-weight: 500; color: var(--ink-muted); }
  .hm-kpi b { font-size: 24px; font-weight: 500; letter-spacing: -0.02em; }
  .hm-kpi b small { font-size: 13px; font-weight: 400; color: var(--ink-faint); margin-left: 4px; letter-spacing: 0; }
  .hm-kpi-sub { font-size: 12px; color: var(--ink-muted); line-height: 1.45; }
  .hm-kpi.is-warn b { color: var(--warn); }
  .hm-kpi.is-bad b { color: var(--bad); }
  .hm-guide-step a.go, .hm-guide-step button.go { justify-self: start; margin-top: 4px; font-size: 13px; font-weight: 600; color: var(--accent-ink); text-decoration: none; background: none; border: 0; padding: 0; cursor: pointer; }
  .hm-guide-step a.go:hover, .hm-guide-step button.go:hover { text-decoration: underline; }
  .hm-guide-step .hm-guide-links { display: flex; flex-wrap: wrap; gap: 0 16px; }
  .hm-stat { display: grid; gap: 2px; padding: 14px 18px; background: var(--bg); color: var(--ink); text-decoration: none; }
  .hm-stat:hover { background: var(--surface); }
  .hm-stat b { font-size: 24px; font-weight: 500; letter-spacing: -0.02em; }
  .hm-stat span { font-size: 12.5px; color: var(--ink-muted); }
  .hm-stat.is-warn b { color: var(--warn); }
  .hm-stat.is-bad b { color: var(--bad); }
  .hm-row .hm-row-title a { color: inherit; text-decoration: none; }
  .hm-row .hm-row-title a:hover { text-decoration: underline; }
  .hm-acts { display: inline-flex; gap: 6px; }
  .hm-acts button, .hm-acts a { height: 28px; padding: 0 10px; border-radius: 8px; font-size: 12px; font-weight: 600; display: inline-flex; align-items: center; text-decoration: none; border: 1px solid var(--line); background: var(--bg); color: var(--ink); cursor: pointer; }
  .hm-acts .go { background: var(--primary); color: var(--on-primary); border-color: transparent; }
  .hm-row-args { font-size: 12.5px; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hm-row-args code { font-size: 12px; }
  .hm-impact { font-size: 11px; font-weight: 700; padding: 1px 7px; border-radius: 999px; text-transform: uppercase; letter-spacing: .04em; margin-right: 6px; }
  .hm-impact.low { background: var(--good-soft); color: var(--good); }
  .hm-impact.medium { background: var(--warn-soft); color: var(--warn); }
  .hm-impact.high { background: var(--bad-soft); color: var(--bad); }
  .hm-pv-fields { font-size: 12px; color: var(--ink-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hm-acts button:disabled { opacity: .5; }
  .hm-callout { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; padding: 12px 18px; background: var(--warn-soft); font-size: 13.5px; }
  .hm-callout + .hm-callout { border-top: 1px solid var(--bg); }
  .hm-callout .hm-acts { margin-left: auto; }
  .hm-chips { display: inline-flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .hm-chip { padding: 2px 9px; border-radius: 999px; background: var(--bg); border: 1px solid var(--line); font-size: 12px; color: var(--ink); }
  @media (max-width: 720px) { .hm-pulse { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .hm:not(.hm-active) #hmControl { display: none; }
  .hm.hm-active #hmControl { display: grid; }
  .hint { font-size: 12.5px; color: var(--ink-muted); }
  .error { font-size: 13px; color: var(--bad); margin: 0; }
  @media (max-width: 720px) {
    .hm-hero { padding: 32px 18px 30px; }
    .hm-q { font-size: 30px; }
    .hm-ideas, .hm-guide { grid-template-columns: minmax(0, 1fr); }
    .hm-row { grid-template-columns: minmax(0, 1fr); }
    .hm-row-side { justify-items: start; grid-auto-flow: column; justify-content: start; gap: 8px; }
  }
</style>
</head>
<body data-le-page="home">
<div class="le-app">
${consoleSidebarHtml}
<main class="le-main">
  <header class="le-topbar">
    <button type="button" class="le-menu-btn" data-le-menu aria-label="Open navigation">&#9776;</button>
    <h1 class="le-topbar-title">Home</h1>
    <span class="le-topbar-gap"></span>
    <a class="hm-topbar-ghost" href="/workflows?new=1" id="hmNew">+ New workflow</a>
    <a class="le-btn-dark" href="/agents?view=hire" id="hmNewAgent">Hire an agent</a>
  </header>
  <div class="le-scroll"><div class="le-page hm-page">
    <div class="hm">
      <script>
        // Day 30 on the last visit: laid out that way before the first
        // paint, so the day 1 hero never flashes and collapses.
        try { if (localStorage.getItem('loopengine.home-active') === '1') document.currentScript.parentNode.classList.add('hm-active'); } catch (e) {}
      </script>
      <div class="hm-top">
      <section class="hm-hero">
        <h2 class="hm-q"><span class="soft" id="hmGreet">Hello,</span>hire an agent with hard guardrails.</h2>
        <p class="hm-sub">Start with a ready-made agent or build your own. LoopEngine enforces code guards, conditional approval rules, human-in-the-loop previews, and a hash-chained audit trail.</p>
        <div class="hm-start-actions">
          <a class="le-btn-dark" href="/agents?view=hire">Hire a ready-made agent</a>
          <a class="hm-btn-ghost" href="/agents?new=1">+ Custom agent</a>
          <a class="hm-btn-ghost" href="/policies">Policies &amp; Guards</a>
        </div>
        <p class="hm-or-flow">Have a specific workflow in mind? Describe it below:</p>
        <span class="hm-mascot">${mascotSvg(76)}</span>
        <div class="hm-composer">
          <form class="hm-box" id="hmForm">
            <textarea id="hmText" rows="2" maxlength="500" aria-label="Describe a workflow" placeholder="Describe what you want your agents to handle, in your own words"></textarea>
            <div class="hm-box-foot">
              <span class="le-seg" role="group" aria-label="What to make">
                <button type="button" data-mode="goal" aria-pressed="true" title="Your agents suggest the workflows it takes">Suggest workflows</button>
                <button type="button" data-mode="one" aria-pressed="false" title="Plan a single workflow for one agent">One workflow</button>
              </span>
              <select class="hm-agent" id="hmAgent" aria-label="Agent" hidden><option value="">Any agent</option></select>
              <button type="submit" class="hm-send" id="hmSend" aria-label="Send" disabled><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4z"/></svg></button>
            </div>
          </form>
          <a class="hm-connect" id="hmConnect" href="/config?section=apps"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 2v6"/><path d="M15 2v6"/><path d="M6 8h12v4a6 6 0 0 1-12 0z"/><path d="M12 18v4"/></svg>Connect workspace apps to give your agents tools</a>
        </div>
        <div class="hm-keycard" id="hmKeyCard" hidden>
          <span class="hm-keycard-title">First, add an AI model key</span>
          <p class="hint" style="margin:0">Paste an API key from your preferred provider to run agents and workflows. Kept in your workspace settings.</p>
          <div class="hm-keycard-row">
            <select id="hmKeyProvider" aria-label="Model provider"><option value="openai">OpenAI</option><option value="anthropic">Anthropic</option><option value="gemini">Google Gemini</option><option value="deepseek">DeepSeek</option><option value="xai">xAI</option><option value="kimi">Kimi</option><option value="glm">GLM</option><option value="meta">Meta</option></select>
            <input type="password" id="hmKeyValue" autocomplete="off" placeholder="API key" aria-label="API key">
            <button type="button" class="le-btn-dark" id="hmKeySave">Save</button>
          </div>
          <p class="hint" id="hmKeyMsg" style="margin:0"></p>
        </div>
      </section>
      <div class="le-grid le-tile-grid hm-ideas" id="hmIdeas">
        <button type="button" class="hm-idea" data-mode="goal" title="An outcome: your agents suggest the workflows it takes"><span class="hm-idea-icon">${IDEA_ICONS.mail}</span><span>Handle customer refunds under $50 automatically and ask me before approving anything higher</span></button>
        <button type="button" class="hm-idea" data-mode="one" title="One workflow: a trigger and its steps"><span class="hm-idea-icon">${IDEA_ICONS.chart}</span><span>Every Monday at 9:00, summarise last week's Stripe sales and send it to me</span></button>
        <button type="button" class="hm-idea" data-mode="one" title="One workflow: a trigger and its steps"><span class="hm-idea-icon">${IDEA_ICONS.invoice}</span><span>Every week, find unpaid invoices and draft a reminder for each, asking me before sending</span></button>
      </div>
      </div>
      <section class="hm-section" id="hmPacks" hidden></section>
      <section class="hm-section hm-control le-tiles" id="hmControl"></section>
      <section class="hm-section" id="hmWaiting" hidden></section>
      <section class="hm-section" id="hmPulse" hidden></section>
      <section class="hm-section" id="hmAgents" hidden></section>
      <section class="hm-section" id="hmFlows" hidden></section>
      <section class="hm-section" id="hmRecent"><div class="hm-section-head"><p class="hm-label">// Latest runs</p></div><p class="hint">Loading&hellip;</p></section>
    </div>
  </div></div>
</main>
</div>
${newWorkflowDialogHtml}
${consoleShellScript}
${newWorkflowDialogScript}
<script>
(function () {
  var esc = window.leShell.esc;
  var DOT = ' ' + String.fromCharCode(183) + ' ';
  var text = document.getElementById('hmText');
  var send = document.getElementById('hmSend');
  var agentPick = document.getElementById('hmAgent');
  var mode = 'goal';

  var hour = new Date().getHours();
  document.getElementById('hmGreet').textContent = (hour < 5 ? 'Working late?' : hour < 12 ? 'Good morning,' : hour < 18 ? 'Good afternoon,' : 'Good evening,');

  // The box grows with what's typed, and sends on Enter (Shift+Enter for
  // a new line).
  function sync() {
    send.disabled = text.value.trim().length < 5;
    text.style.height = 'auto';
    text.style.height = Math.min(240, text.scrollHeight) + 'px';
  }
  text.addEventListener('input', sync);
  text.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); if (!send.disabled) go(); }
  });
  // One workflow opens New workflow here, filled in and building at once;
  // Suggest workflows starts a goal on its own page.
  function go() {
    var said = text.value.trim();
    if (mode === 'one' && window.leNewWorkflow) return window.leNewWorkflow.open({ description: said, agent: agentPick.value || undefined, go: Boolean(agentPick.value) });
    if (mode === 'one') location.href = '/workflows?new=1&description=' + encodeURIComponent(said) + (agentPick.value ? '&agent=' + encodeURIComponent(agentPick.value) : '');
    else location.href = '/goals?new=1&go=1&text=' + encodeURIComponent(said);
  }
  // What to type, said for each mode.
  var PLACEHOLDER = {
    goal: 'Describe an outcome, e.g. Answer every customer email within a day',
    one: 'Describe the trigger and steps, e.g. Every Monday at 9:00, summarise Stripe revenue and post it to Slack',
  };
  function setMode(m) {
    mode = m;
    document.querySelectorAll('.hm-box .le-seg [data-mode]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-mode') === m)); });
    agentPick.hidden = m !== 'one';
    text.placeholder = PLACEHOLDER[m];
  }
  setMode('goal');
  var newBtn = document.getElementById('hmNew');
  newBtn.addEventListener('click', function (ev) { if (!window.leNewWorkflow) return; ev.preventDefault(); window.leNewWorkflow.open({}); });
  document.getElementById('hmForm').addEventListener('submit', function (ev) { ev.preventDefault(); if (!send.disabled) go(); });
  // Suggest workflows, or One workflow (for the agent chosen).
  document.querySelector('.hm-box .le-seg').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-mode]');
    if (!b) return;
    setMode(b.getAttribute('data-mode'));
    text.focus();
  });
  window.leShell.ready.then(function (agents) {
    agentPick.innerHTML = '<option value="">Any agent</option>' + (agents || []).map(function (a) { return '<option value="' + esc(a.name) + '">' + esc(a.displayName || a.name) + '</option>'; }).join('');
  });
  document.getElementById('hmIdeas').addEventListener('click', function (ev) {
    var b = ev.target.closest('.hm-idea');
    if (!b) return;
    text.value = b.textContent.trim();
    // Each idea is an outcome or a workflow: the mode follows it.
    if (b.getAttribute('data-mode')) setMode(b.getAttribute('data-mode'));
    sync();
    text.focus();
  });
  text.focus();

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
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  var STATES = { needs: ['warn', 'Needs you'], running: ['run', 'Running'], completed: ['good', 'Completed'], failed: ['bad', 'Failed'] };
  function rowHtml(i) {
    var improve = i.waiting && i.waiting.indexOf('improve') !== -1;
    var st = improve ? (i.nudgeKind === 'regressed' ? ['bad', 'Got worse'] : ['good', 'Ready to improve']) : i.waiting && i.waiting.length ? ['warn', i.waiting.indexOf('approval') !== -1 ? 'Approval needed' : 'Question for you'] : (STATES[i.state] || ['', i.state]);
    // A workflow ready to improve opens its Feedback tab.
    var href = improve ? '/workflows/' + encodeURIComponent(i.agent) + '/' + encodeURIComponent(i.workflowId) + '?wtab=' + encodeURIComponent(i.openTab || 'feedback') : '/inbox?item=' + encodeURIComponent(i.id);
    return '<a class="hm-row" href="' + esc(href) + '">' +
      '<span class="hm-row-main"><span class="hm-row-title">' + esc(i.title) + '</span>' +
        '<span class="hm-row-sub">' + esc(i.agentLabel || i.agent) + DOT + esc(i.workflowTitle) + (i.summary ? DOT + esc(i.summary) : '') + '</span></span>' +
      '<span class="hm-row-side"><span class="hm-state ' + st[0] + '">' + esc(st[1]) + '</span><span>' + esc(ago(i.waitingSince || i.lastActivity)) + '</span></span></a>';
  }

  // First-run model key setup right on Home when no provider has a key yet.
  fetch('/config/models', { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (m) {
      if (!m || !Array.isArray(m.providers)) return;
      if (m.providers.some(function (p) { return p.configured; })) return;
      var card = document.getElementById('hmKeyCard');
      var prov = document.getElementById('hmKeyProvider');
      var inp = document.getElementById('hmKeyValue');
      var btn = document.getElementById('hmKeySave');
      var msg = document.getElementById('hmKeyMsg');
      card.hidden = false;
      if (m.canSave === false) msg.innerHTML = '<span class="error">Only your workspace admin can add a model key. Ask them to add one under Models.</span>';
      inp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); btn.click(); } });
      btn.addEventListener('click', function () {
        var key = inp.value.trim();
        if (!key) { msg.innerHTML = '<span class="error">Paste the key first.</span>'; inp.focus(); return; }
        btn.disabled = true;
        msg.textContent = 'Saving' + String.fromCharCode(8230);
        fetch('/config/models/' + encodeURIComponent(prov.value) + '/key', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: key }) })
          .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not save it.'); }); })
          .then(function () {
            inp.value = '';
            card.hidden = true;
            text.focus();
          })
          .catch(function (err) { btn.disabled = false; msg.innerHTML = '<span class="error">' + esc(err.message) + '</span>'; });
      });
    })
    .catch(function () {});

  // Everything below the box comes from two reads, done again while
  // something runs and whenever the tab comes back: the Inbox's items
  // (what waits, the latest runs) and the workspace's overview (its
  // workflows and the week). Day 1 (no workflows yet) keeps the hero and
  // the getting-started guide; day 30 leads with what needs you.
  var ARROW = ' ' + String.fromCharCode(8594);
  var hm = document.querySelector('.hm');
  function when(iso) {
    var d = new Date(iso);
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var day = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - today) / 86400000);
    var time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    return day === 0 ? 'today ' + time : day === 1 ? 'tomorrow ' + time : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) + ' ' + time;
  }
  function post(url, body) {
    return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'That didn' + String.fromCharCode(8217) + 't go through.'); return j; }); });
  }
  // A waiting case: what it wants to run, and for a single approval,
  // Approve / Deny right here.
  function waitRowHtml(i) {
    var base = rowHtml(i);
    // Approved here only when what will actually run (its arguments, not
    // just the tool's preview of them) can be shown in a line, and not
    // for a high-impact or diff-bearing preview that deserves full review.
    var single = i.pending && i.pending.length === 1 && i.pending[0].kind === 'approval' ? i.pending[0] : null;
    var tool = single || (i.pending && i.pending.filter(function (p) { return p.kind === 'approval'; })[0]);
    if (!tool) return base;
    var pv = tool.preview && typeof tool.preview.summary === 'string' && tool.preview.summary ? tool.preview : null;
    var canInline = !!(single && single.details && !(pv && (pv.impact === 'high' || pv.diff)));
    var href = '/inbox?item=' + encodeURIComponent(i.id);
    var st = i.waiting.indexOf('question') !== -1 ? ['warn', 'Question for you'] : ['warn', 'Approval needed'];
    var subSummary = i.summary && (!pv || i.summary !== pv.summary) ? DOT + esc(i.summary) : '';
    var detailLine = '';
    if (pv) {
      var imp = pv.impact === 'high' || pv.impact === 'medium' || pv.impact === 'low'
        ? '<span class="hm-impact ' + pv.impact + '">' + esc(pv.impact) + '</span>'
        : '';
      var pvFields = Array.isArray(pv.fields) && pv.fields.length
        ? '<span class="hm-pv-fields">' + pv.fields.slice(0, 3).map(function (f) { return esc(f.label) + ': ' + esc(f.value); }).join(DOT) + '</span>'
        : '';
      detailLine = '<span class="hm-row-args">' + imp + esc(pv.summary) + '</span>' + pvFields +
        (canInline ? '<span class="hm-row-args"><code>' + esc(single.tool) + '</code> ' + esc(single.details) + '</span>' : '');
    } else if (single && single.details) {
      detailLine = '<span class="hm-row-args"><code>' + esc(single.tool) + '</code> ' + esc(single.details) + (single.reason ? '<span class="hint"> ' + String.fromCharCode(8212) + ' ' + esc(single.reason) + '</span>' : '') + '</span>';
    }
    var actionBtn = canInline
      ? '<span class="hm-acts"><button type="button" class="go" data-decide="approve" data-pending="' + esc(single.pendingId) + '">Approve</button><button type="button" data-decide="deny" data-pending="' + esc(single.pendingId) + '">Deny</button><a href="' + esc(href) + '">Open</a></span>'
      : '<span class="hm-acts"><a class="go" href="' + esc(href) + '">' + (pv && (pv.impact === 'high' || pv.diff) ? 'Open to review' : 'Open to decide') + '</a></span>';
    return '<div class="hm-row">' +
      '<span class="hm-row-main"><span class="hm-row-title"><a href="' + esc(href) + '">' + esc(i.title) + '</a></span>' +
        '<span class="hm-row-sub">' + esc(i.agentLabel || i.agent) + DOT + 'wants to run ' + esc(tool.tool) + subSummary + '</span>' +
        detailLine + '</span>' +
      '<span class="hm-row-side"><span class="hm-state ' + st[0] + '">' + esc(st[1]) + '</span>' +
        actionBtn +
      '</span></div>';
  }
  function statHtml(n, label, href, tone) {
    return '<a class="hm-stat' + (tone && n ? ' is-' + tone : '') + '" href="' + href + '"><b>' + n + '</b><span>' + label + '</span></a>';
  }
  function flowRowHtml(w) {
    var href = '/workflows/' + encodeURIComponent(w.agent) + '/' + encodeURIComponent(w.id);
    var last = w.lastRun ? (w.lastRun.status === 'error' ? ['bad', 'Last run failed'] : w.lastRun.status === 'running' ? ['run', 'Running'] : w.lastRun.status === 'awaiting_approval' ? ['warn', 'Waiting'] : ['good', 'Last run ' + ago(w.lastRun.at).toLowerCase()]) : ['', 'No runs yet'];
    var next = w.nextRunAt ? 'Next ' + when(w.nextRunAt) : (w.starts || []).join(', ');
    return '<div class="hm-row"><span class="hm-row-main"><span class="hm-row-title"><a href="' + esc(href) + '">' + esc(w.title) + '</a></span>' +
      '<span class="hm-row-sub">' + esc(w.agentLabel || w.agent) + DOT + esc(next) + '</span></span>' +
      '<span class="hm-row-side"><span class="hm-state ' + last[0] + '">' + esc(last[1]) + '</span>' +
      '<span class="hm-acts"><button type="button" data-run-agent="' + esc(w.agent) + '" data-run-id="' + esc(w.id) + '">Run now</button><a href="' + esc(href) + '">Open</a></span></span></div>';
  }
  var pollTimer = null;
  // ---- The control strip: Safe Mode, then the week in four numbers,
  // each opening where you'd act on it. ----
  var SHIELD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z"/></svg>';
  function pct(part, whole) { return whole ? Math.round(100 * part / whole) + '%' : String.fromCharCode(8212); }
  function money(usd) { return '$' + (usd >= 100 ? Math.round(usd) : usd.toFixed(2)); }
  function kpiHtml(key, big, sub, href, tone) {
    return '<a class="hm-kpi' + (tone ? ' is-' + tone : '') + '" href="' + href + '"><span class="hm-kpi-k">' + key + '</span><b>' + big + '</b><span class="hm-kpi-sub">' + sub + '</span></a>';
  }
  function renderControl(c) {
    var box = document.getElementById('hmControl');
    var s = c.safety;
    var safety = '<div class="hm-safety' + (s.safeMode ? ' on' : '') + '">' + SHIELD +
      '<span class="hm-safety-text"><b>Safe Mode is ' + (s.safeMode ? 'on' : 'off') + '.</b> ' +
        (s.safeMode ? 'Every agent asks before anything that changes something.' : 'Agents act on their own where their rules allow.') +
        '<span class="hint">Review before publishing: ' + (s.requireReview ? 'on' : 'off') + '</span></span>' +
      '<a href="/policies">Policies &amp; Guards' + ARROW + '</a>' +
      (s.canChange ? '<button type="button" id="hmSafeBtn"' + (s.safeMode ? '' : ' class="le-btn-dark"') + '>' + (s.safeMode ? 'Turn off Safe Mode' : 'Turn on Safe Mode') + '</button>' : '') +
      '</div>';
    var w = c.waiting, a = c.autonomy, q = c.quality, sp = c.spend;
    var waitSub = w.count ? [w.oldestSince ? 'oldest ' + esc(ago(w.oldestSince)).toLowerCase() : '', w.highImpact ? w.highImpact + ' high impact' : ''].filter(Boolean).join(DOT) || 'waiting for a person' : 'Nothing waiting';
    var ownSub = a.total ? a.own + ' ran on their own' + DOT + a.asked + ' asked' + DOT + a.blocked + ' blocked' : 'No tool calls yet';
    var qSub = q.runs ? q.runs + (q.runs === 1 ? ' run' : ' runs') + DOT + (q.attention ? q.attention + ' need attention' : 'none need attention') : 'No runs yet';
    var top = sp.byAgent[0];
    var spSub = (top ? 'most: ' + esc(top.label) + ' ' + money(top.usd) : 'No model calls yet') + (sp.unpriced ? DOT + sp.unpriced + ' calls without a price' : '');
    box.innerHTML = safety + '<div class="le-grid le-tile-grid hm-pulse">' +
      kpiHtml('Waiting for approval', String(w.count), waitSub, '/inbox?view=needs', w.highImpact ? 'bad' : w.count ? 'warn' : '') +
      kpiHtml('Ran on their own, ' + c.days + ' days', pct(a.own, a.total), ownSub, '/policies', '') +
      kpiHtml('Runs that went fine', pct(q.succeeded, q.finished), qSub, q.attention ? '/inbox?view=failed' : '/workflows', q.attention ? 'warn' : '') +
      kpiHtml('Model spend, ' + c.days + ' days', (sp.usd || !sp.unpriced ? '' : '~') + money(sp.usd), spSub, '/config?section=models', '') +
      '</div>';
    var btn = document.getElementById('hmSafeBtn');
    if (btn) btn.addEventListener('click', function () {
      btn.disabled = true;
      fetch('/config/safe-mode', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: !s.safeMode }) })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (r) {
          if (!r.ok) { btn.disabled = false; btn.textContent = r.body.error || 'Couldn' + String.fromCharCode(8217) + 't change it'; return; }
          s.safeMode = r.body.safeMode === true;
          if (window.leShell.showSafeMode) window.leShell.showSafeMode(s.safeMode);
          renderControl(c);
        })
        .catch(function () { btn.disabled = false; });
    });
  }

  function packCardTitle(name) {
    var base = String(name || '').replace(/^@[^/]+[/]/, '').replace(/^loopengine-ability-/, '');
    return base.split('-').map(function (w) { return w ? w.charAt(0).toUpperCase() + w.slice(1) : w; }).join(' ');
  }

  function agentRowHtml(a, flowsByAgent, needsByAgent) {
    var qs = '?agent=' + encodeURIComponent(a.name);
    var list = flowsByAgent[a.name] || [];
    var live = list.filter(function (w) { return w.live; }).length;
    var waiting = needsByAgent[a.name] || 0;
    var kits = (a.kit || []).slice(0, 3).map(function (k) { return k.title; }).join(', ');
    var subParts = [];
    subParts.push(list.length ? list.length + (list.length === 1 ? ' workflow' : ' workflows') + (live ? ' (' + live + ' live)' : '') : 'No workflows yet');
    subParts.push(a.guards ? a.guards + (a.guards === 1 ? ' guard active' : ' guards active') : 'No code guards');
    if (kits) subParts.push(kits);
    if (a.toSet) subParts.push(a.toSet + (a.toSet === 1 ? ' setting to set' : ' settings to set'));
    return '<div class="hm-row"><span class="hm-row-main"><span class="hm-row-title"><a href="/agents/config' + qs + '">' + esc(a.displayName || a.name) + '</a></span>' +
      '<span class="hm-row-sub">' + esc(subParts.join(DOT)) + '</span></span>' +
      '<span class="hm-row-side">' +
      (waiting ? '<span class="hm-state warn">' + waiting + ' waiting</span>' : (a.toSet ? '<span class="hm-state warn">' + a.toSet + ' to set</span>' : '<span class="hm-state good">Ready</span>')) +
      '<span class="hm-acts"><a class="go" href="/playground' + qs + '">Chat</a><a href="/agents/config' + qs + '">Open</a><a href="/agents/config' + qs + '&tab=policies">Policies</a></span></span></div>';
  }

  function load() {
    return Promise.all([
      fetch('/inbox/items?view=all', { headers: { accept: 'application/json' }, cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }),
      fetch('/workflows/overview', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      fetch('/home/control', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      fetch('/packs', { cache: 'no-store', headers: { accept: 'application/json' } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      fetch('/agents', { cache: 'no-store', headers: { accept: 'application/json' } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
    ]).then(function (got) {
      var items = got[0].items || [];
      var ov = got[1];
      if (got[2]) renderControl(got[2]);
      // Its ready-made agents: each preset's (core/presets.ts), then any in no preset.
      var workspacePacks = ((got[3] && got[3].presets) || []).reduce(function (all, p) { return all.concat(p.agents.filter(function (a) { return !a.error; })); }, []).concat((got[3] && got[3].others) || []);
      var agentsList = (got[4] && got[4].agents) || [];
      var flows = (ov && ov.workflows) || [];
      var active = flows.length > 0 || items.length > 0;
      hm.classList.toggle('hm-active', active);
      try { if (active) localStorage.setItem('loopengine.home-active', '1'); else localStorage.removeItem('loopengine.home-active'); } catch (e) {}
      var packsEl = document.getElementById('hmPacks');
      packsEl.hidden = active || !workspacePacks.length;
      if (!active && workspacePacks.length) {
        packsEl.innerHTML = '<div class="hm-section-head"><p class="hm-label">// Hire a ready-made agent</p><a href="/agents?view=hire">Hire an agent' + ARROW + '</a></div>' +
          '<div class="le-grid le-tile-grid hm-guide">' +
            workspacePacks.slice(0, 3).map(function (p) {
              var da = p.defaultAgent;
              var title = p.role || (da && da.displayName) || packCardTitle(p.name);
              var sub = p.summary || p.description || 'Its workflows, tools, guards and rules, ready to configure.';
              return '<div class="hm-guide-step">' +
                '<span class="hm-pack-badges"><span class="hm-pack-badge strong">Ready-made agent</span>' + (p.sandbox ? '<span class="hm-pack-badge">Starts in sandbox mode</span>' : '') + '</span>' +
                '<b>' + esc(title) + '</b>' +
                '<span>' + esc(sub) + '</span>' +
                '<a class="go" href="/agents?view=hire&launch=' + encodeURIComponent(p.name) + '">Hire' + ARROW + '</a>' +
              '</div>';
            }).join('') +
          '</div>';
      }
      var needs = items.filter(function (i) { return i.state === 'needs'; });
      var rest = items.filter(function (i) { return i.state !== 'needs'; }).slice(0, 6);
      var waiting = document.getElementById('hmWaiting');
      waiting.hidden = !needs.length;
      if (needs.length) {
        waiting.innerHTML = '<div class="hm-section-head"><p class="hm-label">// Waiting for you ' + String.fromCharCode(183) + ' ' + needs.length + '</p><a href="/inbox?view=needs">Open the Inbox' + ARROW + '</a></div>' +
          '<div class="le-grid le-tile-grid hm-list">' + needs.slice(0, 5).map(waitRowHtml).join('') + '</div>';
      }
      // The week's numbers are in the control strip above (renderControl).
      document.getElementById('hmPulse').hidden = true;
      // Your agents: first-class operators ahead of their workflows on active Home.
      var agentsBox = document.getElementById('hmAgents');
      agentsBox.hidden = !active || !agentsList.length;
      if (active && agentsList.length) {
        var flowsByAgent = {};
        flows.forEach(function (w) { (flowsByAgent[w.agent] = flowsByAgent[w.agent] || []).push(w); });
        var needsByAgent = {};
        needs.forEach(function (i) { needsByAgent[i.agent] = (needsByAgent[i.agent] || 0) + 1; });
        agentsBox.innerHTML = '<div class="hm-section-head"><p class="hm-label">// Your agents ' + String.fromCharCode(183) + ' ' + agentsList.length + '</p><a href="/agents">All agents' + ARROW + '</a></div>' +
          '<div class="le-grid le-tile-grid hm-list">' + agentsList.slice(0, 6).map(function (a) { return agentRowHtml(a, flowsByAgent, needsByAgent); }).join('') + '</div>';
      }
      // Its workflows: schedules still paused (to turn on), then each with
      // its next run, Run now and Open.
      var box = document.getElementById('hmFlows');
      box.hidden = !active || !flows.length;
      if (active && flows.length) {
        var paused = [];
        flows.forEach(function (w) { (w.paused || []).forEach(function (p) { paused.push({ w: w, p: p }); }); });
        var shown = flows.slice().sort(function (a, b) { return (b.live - a.live) || String((b.lastRun && b.lastRun.at) || '').localeCompare(String((a.lastRun && a.lastRun.at) || '')); }).slice(0, 6);
        var live = flows.filter(function (w) { return w.live; }).length;
        box.innerHTML = '<div class="hm-section-head"><p class="hm-label">// Your workflows ' + String.fromCharCode(183) + ' ' + live + ' of ' + flows.length + ' live</p><a href="/workflows">All workflows' + ARROW + '</a></div>' +
          (paused.length ? '<div class="le-grid le-tile-grid hm-list">' + paused.slice(0, 3).map(function (x) {
            return '<div class="hm-callout"><span><b>' + esc(x.w.title) + '</b>: its schedule, ' + esc(x.p.describe) + ', is paused. Turn it on once it works.</span><span class="hm-acts"><button type="button" class="go" data-resume="' + esc(x.p.taskId) + '">Turn on</button></span></div>';
          }).join('') + '</div>' : '') +
          '<div class="le-grid le-tile-grid hm-list">' + shown.map(flowRowHtml).join('') + '</div><p class="hint" style="margin:0" data-flow-msg></p>';
      }
      var recent = document.getElementById('hmRecent');
      if (rest.length) {
        recent.innerHTML = '<div class="hm-section-head"><p class="hm-label">// Latest runs</p><a href="/inbox?view=all">All runs' + ARROW + '</a></div>' +
          '<div class="le-grid le-tile-grid hm-list">' + rest.map(rowHtml).join('') + '</div>';
      } else if (active) {
        recent.innerHTML = '';
      } else {
        recent.innerHTML = '<div class="hm-section-head"><p class="hm-label">// Get started</p><a href="/agents?view=hire">Hire an agent' + ARROW + '</a></div>' +
          '<div class="le-grid le-tile-grid hm-guide">' +
            '<div class="hm-guide-step"><span class="hm-guide-n">1</span><b>Hire a ready-made agent</b><span>Start with one that comes with its workflows, tools, deterministic code guards and approval rules, or create a custom agent from scratch.</span><a class="go" href="/agents?view=hire">Hire an agent' + ARROW + '</a></div>' +
            '<div class="hm-guide-step"><span class="hm-guide-n">2</span><b>Connect apps or your own API</b><span>Connect Slack, Gmail, Stripe, or call agents from Rails, Next.js, or Python over HTTP with signed callbacks and multi-channel approvals.</span><span class="hm-guide-links"><a class="go" href="/config?section=apps">Connect an app' + ARROW + '</a><a class="go" href="/channels">Channels &amp; API' + ARROW + '</a></span></div>' +
            '<div class="hm-guide-step"><span class="hm-guide-n">3</span><b>Add a workflow or policy rule</b><span>Have a repeatable process in mind? Describe a workflow, set auto-approve limits, or dry-run rules in the Policy Simulator first.</span><button type="button" class="go" data-hm-focus>Describe a workflow' + ARROW + '</button></div>' +
            '<div class="hm-guide-foot"><span>Quick links:</span><a href="/agents?view=hire">Hire an agent</a><a href="/config?section=apps">Apps &amp; abilities</a><a href="/policies">Policies &amp; Simulator</a><a href="/workflows?view=examples">Workflow examples</a></div>' +
          '</div>';
        var focusBtn = recent.querySelector('[data-hm-focus]');
        if (focusBtn) focusBtn.addEventListener('click', function () { text.focus(); text.scrollIntoView({ block: 'center' }); });
      }
      // Kept fresh while something runs or waits.
      if (pollTimer) clearTimeout(pollTimer);
      var busy = items.some(function (i) { return i.state === 'running' || i.state === 'needs'; });
      if (busy) pollTimer = setTimeout(function () { if (!document.hidden) load(); }, 20000);
    }).catch(function (err) { document.getElementById('hmRecent').innerHTML = '<p class="error">Couldn' + String.fromCharCode(8217) + 't load your runs: ' + esc(err.message) + '</p>'; });
  }
  load();
  document.addEventListener('visibilitychange', function () { if (!document.hidden) load(); });
  document.addEventListener('le-workflow-built', function () { load(); });
  // Approve / Deny, Turn on, Run now: done here, then the page looks again.
  document.querySelector('.hm').addEventListener('click', function (ev) {
    var t = ev.target.closest('[data-decide], [data-resume], [data-run-id], [data-new-workflow]');
    if (!t) return;
    if (t.hasAttribute('data-new-workflow')) { if (window.leNewWorkflow) { ev.preventDefault(); window.leNewWorkflow.open({}); } return; }
    var msg = document.querySelector('[data-flow-msg]');
    // Said beside the button (or under Your workflows), never in a dialog.
    var fail = function (err) {
      t.disabled = false;
      if (msg && !t.hasAttribute('data-decide')) { msg.innerHTML = '<span class="error">' + esc(err.message) + '</span>'; return; }
      t.title = err.message;
      t.insertAdjacentHTML('afterend', '<span class="error" style="font-size:12px">' + esc(err.message) + '</span>');
    };
    t.disabled = true;
    if (t.hasAttribute('data-decide')) {
      // Both locked while it's sent (approving runs the action, which can
      // take a moment), saying which.
      var acts = t.closest('.hm-acts');
      var both = acts ? acts.querySelectorAll('[data-decide]') : [t];
      Array.prototype.forEach.call(both, function (b) { b.disabled = true; });
      var label = t.textContent;
      t.textContent = t.getAttribute('data-decide') === 'approve' ? 'Approving' + String.fromCharCode(8230) : 'Denying' + String.fromCharCode(8230);
      post('/pending-approvals/' + encodeURIComponent(t.getAttribute('data-pending')) + '/resolve', { decision: t.getAttribute('data-decide') }).then(load).catch(function (err) {
        Array.prototype.forEach.call(both, function (b) { b.disabled = false; });
        t.textContent = label;
        fail(err);
      });
    } else if (t.hasAttribute('data-resume')) {
      post('/schedules/' + encodeURIComponent(t.getAttribute('data-resume')) + '/resume').then(load).catch(fail);
    } else {
      post('/agents/' + encodeURIComponent(t.getAttribute('data-run-agent')) + '/workflows/' + encodeURIComponent(t.getAttribute('data-run-id')) + '/run', { source: 'console' })
        .then(function () { t.textContent = 'Started'; if (msg) msg.textContent = ''; setTimeout(load, 1500); }).catch(fail);
    }
  });

  // The apps your agents can already reach, under the box.
  fetch('/config/apps', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    var names = ((d && d.connected) || []).map(function (c) { return c.title; }).filter(Boolean);
    if (!names.length) return;
    var link = document.getElementById('hmConnect');
    link.innerHTML = '<span class="hm-chips">' + names.slice(0, 6).map(function (n) { return '<span class="hm-chip">' + esc(n) + '</span>'; }).join('') + (names.length > 6 ? '<span class="hm-chip">+' + (names.length - 6) + '</span>' : '') + '</span><span>+ Connect an app</span>';
  }).catch(function () {});
})();
</script>
</body>
</html>`
