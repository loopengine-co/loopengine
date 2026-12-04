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
import { WORKFLOW_SECTIONS_CSS, WORKFLOW_SECTIONS_SCRIPT } from './workflow-sections.js'
import { devUiCss, themeHeadHtml } from './dev-ui-styles.js'
import { MESSAGING_ICONS } from './messaging-icons.js'
import { renderMarkdownScript } from './markdown-script.js'
import { MESSAGE_GLYPH, WORKFLOW_GLYPH, consoleShellScript, consoleSidebarHtml } from './console-shell.js'
import { MASCOT_CSS, mascotSvg } from './mascot.js'
import { newWorkflowDialogCss, newWorkflowDialogHtml, newWorkflowDialogScript } from './new-workflow-dialog.js'
import { REASONING_PROVIDERS } from './agent-file-admin.js'

export const agentsConfigPageHtml: string = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>LoopEngine Console</title>
${themeHeadHtml}<style>${devUiCss}${MASCOT_CSS}${newWorkflowDialogCss}
  /* Each tab panel is a .le-page column inside the shell's scrolling
     main area (see web/console-shell.ts); everything below styles the
     panels' own content. */
  #empty { color: var(--ink-muted); font-size: 13px; padding: 24px; }
  .env-cell { display: grid; gap: 6px; }
  .schedule-result { max-width: 420px; white-space: pre-wrap; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; font-size: 12.5px; }
  .schedule-result-full { max-width: 900px; max-height: 70vh; overflow: auto; margin: 6px 0 0; padding: 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); }
  .schedule-result-details { margin-top: 5px; }
  .schedule-result-details summary { cursor: pointer; color: var(--ink-muted); font-size: 12px; }
  .workflow-markdown { display: block; max-width: 420px; max-height: 6.2em; overflow: hidden; white-space: normal; overflow-wrap: anywhere; font-size: 12.5px; line-height: 1.5; }
  .workflow-markdown p { margin: 0 0 .45em; }
  .workflow-markdown p:last-child { margin-bottom: 0; }
  .workflow-markdown h1, .workflow-markdown h2, .workflow-markdown h3, .workflow-markdown h4, .workflow-markdown h5, .workflow-markdown h6 { margin: .35em 0 .25em; font-size: 1.05em; line-height: 1.3; }
  .workflow-markdown ul, .workflow-markdown ol { margin: .2em 0 .45em; padding-left: 1.5em; }
  .workflow-markdown li { margin: .1em 0; }
  .workflow-markdown pre { margin: .35em 0; padding: 8px 10px; overflow-x: auto; border-radius: 5px; background: var(--surface); }
  .workflow-markdown code { padding: 1px 4px; border-radius: 4px; background: var(--surface); font: 11.5px/1.4 var(--font-mono); }
  .workflow-markdown pre code { padding: 0; background: transparent; }
  .workflow-markdown a { color: var(--accent); }
  .workflow-markdown-table { max-width: 100%; overflow-x: auto; margin: .35em 0 .6em; }
  .workflow-markdown table { border-collapse: collapse; width: max-content; min-width: 100%; font-size: 12px; }
  .workflow-markdown th, .workflow-markdown td { padding: 5px 8px; border: 1px solid var(--line); text-align: left; vertical-align: top; }
  .workflow-markdown th { background: var(--surface); font-weight: 650; }
  .workflow-markdown-full { max-width: 900px; max-height: 70vh; overflow: auto; }
  .workflow-run-entry .workflow-markdown { max-width: none; }
  .schedule-history { list-style: none; margin: 6px 0 0; padding: 0; display: grid; gap: 8px; }
  /* A workflow card: a header (title, description, what starts it, and its
     actions), then rows that open: its message, instructions, run options
     and recent runs. */
  .le-tab .le-pending { margin-left: 4px; font-size: 11px; padding: 0 6px; border-radius: 999px; background: var(--warn-soft); color: var(--warn); }
  /* A workflow's own page: the agent's header and list intro give way to it. */
  .wf-page-mode > .le-head, .wf-page-mode .wf-tab-head { display: none; }
  .wf-page { display: grid; gap: 20px; }
  /* Its header, in the other pages' style: a top bar (Workflows / its
     agent / its name, and Edit workflow), then a big, light title, what
     it does and its facts as chips. */
  .wf-page-head { display: grid; gap: 0; }
  .wf-page-crumb-row { display: flex; align-items: center; gap: 12px; margin: -28px -32px 28px; padding: 10px 20px; min-height: 58px; box-sizing: border-box; border-bottom: 1px solid var(--line); }
  .wf-page-crumb-row .le-crumb { flex: 1; }
  /* The top bar spans the page; the rest keeps the page's width. */
  .wf-page-mode .le-page { max-width: none; }
  .wf-page > :not(.wf-page-head), .wf-page-hero { max-width: 1076px; }
  .wf-page-crumb-row .wf-row-actions .le-btn-dark:hover:not(:disabled) { background: var(--primary); color: var(--on-primary); }
  .wf-page-hero { display: grid; gap: 12px; padding: 32px 22px 26px; border: 1px solid var(--line); }
  /* Under the title: the start of its instructions. */
  .wf-page-instr { display: grid; gap: 6px; justify-items: start; max-width: 760px; padding: 12px 14px; border-left: 3px solid var(--accent); background: var(--surface); }
  .wf-page-instr p { margin: 0; font-size: 13.5px; line-height: 1.55; color: var(--ink); white-space: pre-line; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .wf-page-instr .wf-link { font-size: 12.5px; }
  .on-overview .wf-page-instr { display: none; }
  /* The Workflow tab: its instructions, then the facts about it. */
  .wf-ov-head { display: flex; align-items: baseline; gap: 10px; margin: 0 0 10px; }
  .wf-ov-head .wf-sub { margin: 0; }
  .wf-ov-edit { margin-left: auto; height: 30px; padding: 0 12px; border-radius: 8px; font-size: 12.5px; }
  .wf-ov-text { white-space: pre-wrap; overflow-wrap: anywhere; padding: 18px 20px; border: 1px solid var(--line); background: var(--bg); font-size: 14px; line-height: 1.65; }
  mark.wf-var { background: var(--accent-soft); color: var(--accent-ink); padding: 0 3px; border-radius: 4px; font-family: var(--font-mono); font-size: 12.5px; }
  .wf-ov-facts { grid-template-columns: repeat(2, minmax(0, 1fr)); margin: 0; }
  /* The Overview tab: one column of sections, each headed the same way
     (title, hint, action on the right) and spaced the same, no rules
     between them. */
  .wf-ov { display: grid; gap: 34px; min-width: 0; }
  .wf-ov > .wf-section { margin: 0; padding: 0; border: 0; gap: 12px; }
  .wf-ov .wf-ov-head { align-items: center; margin: 0; min-height: 30px; }
  .wf-ov .wf-ov-head .wf-sub { font-size: 16px; font-weight: 600; letter-spacing: 0; }
  .wf-ov .wf-ov-head .hint { font-size: 12.5px; }
  .wf-ov .wf-ov-text { border-radius: 12px; }
  .wf-ov .wf-ov-k { font-size: 13px; font-weight: 600; letter-spacing: 0; text-transform: none; color: var(--ink); }
  .wf-ov .wf-ov-fact { font-size: 13.5px; }
  .wf-ov .wf-original { margin: 0; }
  .wf-ov .wf-way h4 { font-size: 14.5px; font-weight: 600; letter-spacing: 0; }
  /* Overview's status strip: last run, next run, what needs you; Run now. */
  .wf-status { display: flex; flex-wrap: wrap; align-items: center; gap: 14px 28px; padding: 16px 18px; border: 1px solid var(--line); border-radius: 14px; background: var(--fill); }
  .wf-st-item { display: grid; gap: 4px; min-width: 0; }
  .wf-st-k { font-size: 12px; color: var(--ink-faint); }
  .wf-st-v { display: inline-flex; align-items: center; gap: 6px; font-size: 14px; font-weight: 600; color: var(--ink); }
  .wf-st-v.muted { font-weight: 400; color: var(--ink-muted); }
  .wf-st-item.is-warn .wf-st-v { color: var(--warn-ink, var(--ink)); }
  a.wf-st-wait { text-decoration: none; padding: 1px 8px; border-radius: 6px; background: var(--warn-soft, #fff4d6); }
  .wf-st-row { display: inline-flex; align-items: center; gap: 10px; }
  .wf-st-runs { font-size: 12.5px; }
  .wf-st-actions { margin-left: auto; display: flex; gap: 8px; }
  .wf-st-actions button, .wf-st-actions .wf-ov-edit { margin-left: 0; height: 34px; padding: 0 16px; border-radius: 9px; font-size: 13px; font-weight: 600; }
  .wf-ov .wf-ov-head .wf-ov-edit { margin-left: auto; }
  /* The two groups: what it does (a draft), how it runs (at once). */
  .wf-ov-group { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 14px; padding-bottom: 10px; border-bottom: 1px solid var(--line); margin-bottom: -14px; }
  .wf-ov-group h3 { margin: 0; font-size: 20px; font-weight: 500; letter-spacing: -0.01em; }
  .wf-ov-group-how { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--ink-muted); }
  .wf-ov .wf-ways { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  @media (max-width: 1000px) { .wf-ov .wf-ways { grid-template-columns: minmax(0, 1fr); } }
  /* The messages table: a column not usable yet is left out; locked cells say Always. */
  .wfm-no-chat th:nth-child(3), .wfm-no-chat td:nth-child(3), .wfm-no-app th:nth-child(4), .wfm-no-app td:nth-child(4) { display: none; }
  .wfm-always { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; font-weight: 600; color: var(--ink-muted); }
  .wf-msg-foot:has(.wf-msg-result:empty) { display: none; }
  /* For developers: folded at the foot. */
  .wf-ov > .wf-dev { display: block; border: 1px solid var(--line); border-radius: 14px; padding: 14px 18px; }
  .wf-dev > summary { cursor: pointer; list-style: none; }
  .wf-dev > summary::-webkit-details-marker { display: none; }
  .wf-dev > summary { display: flex; align-items: center; }
  .wf-dev-body { display: grid; gap: 20px; margin-top: 16px; }
  .wf-dev-part { display: grid; gap: 6px; min-width: 0; }
  .wf-dev .wfm-app { margin: 0; }
  .wf-dev .wf-dev-url { max-width: 520px; }
  /* Fewer lines: on Overview, what a section holds sits on a soft fill
     instead of in a ruled box, and space separates the sections. */
  .wf-page .wf-page-hero { border: 0; padding: 8px 0 22px; }
  .wf-ov .wf-status, .wf-ov > .wf-dev { border: 0; background: var(--fill); }
  .wf-ov-group { margin-bottom: -12px; }
  .wf-ov .wf-ov-text, .wf-ov .wf-model-row, .wf-ov .wf-tools-group { border: 0; background: var(--fill); border-radius: 12px; }
  .wf-ov .wf-ov-facts, .wf-ov .wf-ways { border: 0; gap: 10px; }
  .wf-ov .wf-ov-facts > *, .wf-ov .wf-way { border: 0; background: var(--fill); border-radius: 12px; }
  .wf-ov .wfm-grid { border: 0; border-radius: 12px; background: var(--fill); }
  .wf-ov .wfm-grid thead th { background: none; }
  .wf-ov .wfm-grid th, .wf-ov .wfm-grid td { border-top: 2px solid var(--bg); border-bottom: 0; box-shadow: none; }
  .wf-ov .wfm-grid thead th { border-top: 0; }
  .wf-page .wf-row-foot { border-top: 0; }
  /* Model › Change: the agent's model, or one of its own. */
  .wf-model-form { display: grid; gap: 12px; }
  .wf-model-form .wf-model-opt { display: flex; flex-direction: row; align-items: flex-start; gap: 10px; margin: 0; padding: 12px 14px; border-radius: 10px; background: var(--fill); cursor: pointer; }
  .wf-model-form .wf-model-opt input[type="radio"] { flex: none; width: 16px; height: 16px; margin: 2px 0 0; padding: 0; }
  .wf-model-opt > span { display: grid; gap: 2px; }
  .wf-model-opt .hint { font-size: 12.5px; }
  .wf-model-pick { display: grid; gap: 10px; padding: 2px 0 0; }
  .wf-model-pick label { display: grid; gap: 6px; font-size: 13px; font-weight: 600; }
  .wf-model-pick select, .wf-model-pick input { width: 100%; height: 36px; padding: 0 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); color: var(--ink); font: inherit; font-weight: 400; }
  .wf-model-form .ed-actions { margin-top: 6px; }
  .wf-model-pick[hidden] { display: none; }
  /* The Runs tab, as clean as Overview: the same headings and spacing,
     soft fills instead of ruled boxes, how feedback arrives folded. */
  .wf-panel[data-panel="runs"] .wf-sub { font-size: 16px; font-weight: 600; letter-spacing: 0; }
  .wf-panel[data-panel="runs"] .wf-act-main > .wf-section + .wf-section { margin-top: 34px; padding-top: 0; border-top: 0; }
  .wf-panel[data-panel="runs"] .wf-fb { display: grid; gap: 34px; margin-top: 34px; }
  .wf-panel[data-panel="runs"] .wf-fb > .wf-section { margin: 0; padding: 0; border: 0; }
  .wf-panel[data-panel="runs"] .wf-scores { border: 0; gap: 10px; }
  .wf-panel[data-panel="runs"] .wf-score { border: 0; border-radius: 12px; background: var(--fill); }
  .wf-panel[data-panel="runs"] .wf-run-rows { border: 0; border-radius: 12px; overflow: hidden; background: var(--fill); }
  .wf-panel[data-panel="runs"] .wf-run-rows > li + li { border-top: 2px solid var(--bg); }
  .wf-panel[data-panel="runs"] .wf-run-row { background: var(--fill); }
  .wf-panel[data-panel="runs"] .wf-run-row:hover:not(:disabled) { background: var(--fill-hover); }
  .wf-panel[data-panel="runs"] .wf-fb-stat, .wf-panel[data-panel="runs"] .wf-fb-way { border: 0; background: var(--fill); }
  /* Block, not grid: a closed details keeps a slot for its content, and a
     grid gap would add space under its title. */
  .wf-panel[data-panel="runs"] .wf-fb > .wf-fb-from { display: block; border-radius: 14px; padding: 16px 20px; background: var(--fill); }
  .wf-fb-from > summary { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; cursor: pointer; list-style: none; }
  .wf-fb-from > summary::-webkit-details-marker { display: none; }
  /* Folded parts (this, For developers): a chevron that turns when open. */
  .wf-fb-from > summary::before, .wf-dev > summary::before { content: ""; flex: none; width: 7px; height: 7px; margin: 0 6px 0 2px; border-right: 2px solid var(--ink-muted); border-bottom: 2px solid var(--ink-muted); transform: rotate(-45deg); transition: transform .15s; }
  .wf-fb-from[open] > summary::before, .wf-dev[open] > summary::before { transform: rotate(45deg); }
  .wf-fb-from > summary .wf-sub { margin: 0; }
  .wf-fb-from[open] .wf-fb-ways { margin-top: 14px; }
  .wf-panel[data-panel="runs"] .wf-fb-from .wf-fb-way { background: var(--bg); }
  /* Draft & Test, as clean as Overview: the numbered steps headed like
     its groups, sections headed like its sections, soft fills instead of
     ruled boxes, and no rules between steps. */
  .wf-panel[data-panel="draft"] .wf-dt-card { border: 0; background: var(--fill); box-shadow: none; }
  .wf-panel[data-panel="draft"] .wf-dt-card.is-on { background: var(--accent-soft); box-shadow: none; }
  .wf-panel[data-panel="draft"] .wf-dt-icon { border: 0; background: var(--bg); }
  .wf-panel[data-panel="draft"] .wf-step { padding-bottom: 0; }
  .wf-panel[data-panel="draft"] .wf-step + .wf-step { border-top: 0; padding-top: 36px; }
  .wf-panel[data-panel="draft"] .wf-step-head { padding-bottom: 10px; border-bottom: 1px solid var(--line); margin-bottom: 18px; }
  .wf-panel[data-panel="draft"] .wf-step-head h3 { font-size: 20px; font-weight: 500; }
  .wf-panel[data-panel="draft"] .wf-step-bar { border: 0; background: var(--fill); border-radius: 12px; }
  .wf-panel[data-panel="draft"] .wf-fb-improve { border: 0; background: var(--fill); border-radius: 12px; margin-bottom: 0; }
  .wf-panel[data-panel="draft"] .wf-fb-improve h3, .wf-panel[data-panel="draft"] .wf-steps .ev-sec-head .wf-sub { font-size: 16px; font-weight: 600; letter-spacing: 0; }
  .wf-panel[data-panel="draft"] .wf-steps .ev-col-cases, .wf-panel[data-panel="draft"] .wf-steps .ev-col-run { border: 0; padding: 0; border-radius: 0; }
  .wf-panel[data-panel="draft"] .wf-steps .ev-col-run { margin-top: 28px; }
  .wf-panel[data-panel="draft"] .wf-cand-list, .wf-panel[data-panel="draft"] .ev-step.ev-run, .wf-panel[data-panel="draft"] .ev-judge { border: 0; background: var(--fill); border-radius: 12px; }
  .wf-panel[data-panel="draft"] .ev-try { border-top: 0; padding-top: 4px; }
  /* Versions, and Runs' feedback list, as clean as Overview: one soft
     block, its rows apart by a thin gap; the live version tinted. */
  .wf-panel[data-panel="history"] .wf-version-cards, .wf-panel[data-panel="runs"] .wf-fb-list { border: 0; border-radius: 12px; overflow: hidden; background: var(--fill); }
  .wf-panel[data-panel="history"] .wf-version-card, .wf-panel[data-panel="runs"] .wf-fb-item { background: var(--fill); }
  .wf-panel[data-panel="history"] .wf-version-card + .wf-version-card, .wf-panel[data-panel="runs"] .wf-fb-item + .wf-fb-item { border-top: 2px solid var(--bg); }
  .wf-panel[data-panel="history"] .wf-version-card.is-current { background: var(--accent-soft); box-shadow: none; }
  .wf-tools-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 18px; }
  .wf-tools-foot p { margin: 0; }
  .wf-ov-fact { display: grid; gap: 6px; align-content: start; justify-items: start; padding: 16px 18px; background: var(--bg); min-width: 0; font-size: 13px; }
  .wf-ov-k { font-size: 11.5px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--ink-faint); }
  .wf-ov-v { overflow-wrap: anywhere; }
  .wf-ov-quote { padding-left: 10px; border-left: 2px solid var(--line); color: var(--ink); }
  .wf-ov-k2 { margin-top: 8px; }
  .wf-ov-inputs { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
  .wf-ov-inputs li { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; }
  .wf-ov-inputs .hint { flex-basis: 100%; }
  @media (max-width: 860px) { .wf-ov-facts { grid-template-columns: minmax(0, 1fr); } }
  .wf-page-hero h1 { margin: 0; font-size: 36px; font-weight: 400; letter-spacing: -0.03em; line-height: 1.15; overflow-wrap: anywhere; }
  .wf-page-desc { margin: 0; font-size: 15px; line-height: 1.5; color: var(--ink-muted); max-width: 80ch; }
  .wf-page-meta { display: flex; flex-wrap: wrap; gap: 6px; font-size: 12.5px; margin-top: 4px; }
  .wf-page-meta-item { display: inline-flex; align-items: center; gap: 6px; min-height: 26px; padding: 2px 10px; border: 1px solid var(--line); border-radius: 7px; min-width: 0; color: var(--ink); }
  .wf-page-meta-k { font-size: 12px; font-weight: 400; color: var(--ink-faint); }
  .wf-page-meta-item a { color: var(--ink); font-weight: 600; text-decoration: none; }
  .wf-page-meta-item a:hover { text-decoration: underline; }
  @media (max-width: 860px) { .wf-page-crumb-row { margin: -28px -16px 20px; } .wf-page-hero { padding: 22px; } .wf-page-hero h1 { font-size: 28px; } }
  .wf-page .wf-page-body { padding: 0; gap: 16px; }
  .wf-page-starts { display: inline-flex; flex-wrap: wrap; gap: 2px 8px; color: var(--ink); }
  .wf-page-last { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
  .wf-list-box.wf-page-box { border: 0; border-radius: 0; background: none; overflow: visible; }
  .wf-page .workflow-steps-text { margin: 0; padding: 14px 16px; border-radius: 10px; background: var(--surface); font-size: 13.5px; line-height: 1.6; max-height: 480px; overflow: auto; white-space: pre-wrap; }
  .wf-page .workflow-result:empty { display: none; }
  .wf-tab-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin: 0 0 20px; }
  .wf-tab-head p { margin: 0; max-width: 72ch; }
  .wf-new-btn { flex: none; display: inline-flex; align-items: center; height: 36px; padding: 0 16px; border-radius: 8px; background: var(--primary); color: var(--on-primary); font-size: 13.5px; font-weight: 600; text-decoration: none; white-space: nowrap; }
  .wf-new-btn:hover { filter: brightness(1.08); }
  .wf-card { margin: 0 0 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg); box-shadow: 0 1px 2px rgba(15, 23, 42, .04); overflow: hidden; }
  .wf-card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding: 18px 20px 16px; }
  .wf-card-title { min-width: 0; }
  .wf-card-title h3 { margin: 0; font-size: 16px; font-weight: 650; letter-spacing: -0.01em; color: var(--ink); }
  .wf-card-title p { margin: 4px 0 0; font-size: 13.5px; line-height: 1.5; color: var(--ink-muted); }
  .wf-card-actions { flex: none; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; max-width: 50%; }
  .wf-card-actions button { height: 32px; padding: 0 12px; border-radius: 8px; font-size: 13px; }
  .wf-card-actions .workflow-edit { border-color: var(--line); background: var(--bg); color: var(--ink); font-weight: 600; }
  .wf-card-actions .workflow-edit:hover:not(:disabled) { background: var(--surface); color: var(--ink); }
  .wf-card-actions .wf-remove { border-color: var(--bad); background: var(--bad-soft); color: var(--bad); font-weight: 600; }
  .wf-card-actions .wf-remove:hover:not(:disabled) { background: var(--bad); color: var(--bg); }
  .wf-card-actions .wf-remove[data-confirming="1"] { height: auto; min-height: 32px; padding: 6px 12px; text-align: left; white-space: normal; }
  .wf-empty { padding: 12px 20px; border-top: 1px solid var(--line); font-size: 13px; color: var(--ink-muted); }
  .wf-card > .workflow-result:empty { display: none; }
  .wf-card > .workflow-result { padding: 10px 20px; border-top: 1px solid var(--line); }
  /* The list: one row per workflow; a row opens to its tabs. */
  .wf-list-box { border: 1px solid var(--line); border-radius: 0; background: var(--bg); overflow: hidden; }
  .wf-row + .wf-row { border-top: 1px solid var(--line); }
  .wf-row.workflow-focus { box-shadow: inset 3px 0 0 var(--accent); }
  .wf-row-head { display: grid; grid-template-columns: 30px minmax(0, 1fr) 210px 200px auto; align-items: center; gap: 14px; padding: 12px 16px; cursor: pointer; }
  .wf-row-head:hover, .wf-row.is-open .wf-row-head { background: var(--surface); }
  .wf-row-head:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .wf-row-job { font-size: 12.5px; color: var(--ink-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .wf-row-job a { color: var(--accent-ink); }
  .wf-row-icon { width: 30px; height: 30px; display: grid; place-items: center; border-radius: 9px; border: 1px solid var(--line); background: var(--bg); color: var(--ink-muted); box-shadow: 0 1px 2px rgba(0, 0, 0, .05); }
  .wf-row-icon svg { width: 15px; height: 15px; }
  .wf-row-icon.live { color: var(--good); }
  .wf-row-main { min-width: 0; display: grid; gap: 2px; }
  .wf-row-main strong { font-size: 14px; font-weight: 650; color: var(--ink); }
  .wf-desc { margin: 0; font-size: 13.5px; line-height: 1.55; color: var(--ink-muted); overflow-wrap: anywhere; }
  .wf-row-starts { display: grid; gap: 2px; font-size: 12.5px; color: var(--ink-muted); min-width: 0; }
  .wf-start-line { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .wf-start-state { font-size: 11px; font-weight: 700; padding: 0 6px; margin-left: 2px; border-radius: 999px; }
  .wf-start-state + .wf-start-state { margin-left: 4px; }
  .wf-start-state.on { background: var(--good-soft); color: var(--good); }
  .wf-start-state.off { background: var(--warn-soft); color: var(--warn); }
  .wf-start-state.warn { background: var(--warn-soft); color: var(--warn); }
  .wf-row-last { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; font-size: 12px; white-space: nowrap; }
  .wf-row-last .hint { white-space: nowrap; }
  /* The row's grey notes ("Run now or API", "Last run …", "No runs yet",
     "+2 more schedules") at the same size as its schedule lines. */
  .wf-row-starts .hint, .wf-row-last .hint { font-size: 12.5px; }
  .wf-row-actions { display: flex; gap: 6px; }
  .wf-row-actions button, .wf-row-foot button { height: 30px; padding: 0 12px; border-radius: 9px; font-size: 13px; font-weight: 600; border: 1px solid var(--line); background: var(--bg); color: var(--ink); }
  .wf-row-actions button:hover:not(:disabled) { background: var(--surface); color: var(--ink); }
  .wf-row-body { padding: 4px 16px 16px 44px; display: grid; gap: 12px; }
  .wf-row-body[hidden], .wf-panel[hidden] { display: none; }
  /* Its tabs, as the segmented control the other pages use. */
  .wf-tabs { display: flex; gap: 2px; width: fit-content; max-width: 100%; padding: 3px; border-radius: 10px; background: var(--surface); overflow-x: auto; scrollbar-width: none; }
  .wf-tab { border: 0; border-radius: 8px; background: none; height: 30px; padding: 0 12px; font-size: 13px; font-weight: 500; color: var(--ink-muted); white-space: nowrap; }
  .wf-tab:hover:not(:disabled) { background: none; color: var(--ink); }
  .wf-tab[aria-selected="true"] { color: var(--ink); background: var(--bg); box-shadow: 0 1px 2px rgba(0, 0, 0, .08); }
  .wf-tab[aria-selected="true"]:hover:not(:disabled) { background: var(--bg); }
  .wf-msg-form { display: flex; flex-direction: column; gap: 14px; }
  .wf-draft-note { margin: 0; display: flex; gap: 8px; align-items: baseline; font-size: 13px; color: var(--ink-muted); }
  .wf-msg-notice { display: flex; flex-direction: column; gap: 4px; margin-top: 8px; font-weight: 400; }
  .wf-msg-notice[hidden] { display: none; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  .wf-msg-own { display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border-radius: 8px; background: var(--surface-2); }
  .wf-msg-foot { display: flex; justify-content: flex-end; align-items: center; gap: 12px; }
  .wfm { gap: 12px; }
  .wfm-intro { margin: 0; font-size: 13px; color: var(--ink-muted); }
  .wfm-h { margin: 10px 0 0; font-size: 14px; font-weight: 600; color: var(--ink); }
  .wfm-h .hint { font-weight: 400; margin-left: 4px; }
  .wfm-list { border: 1px solid var(--line); border-radius: 12px; background: var(--bg); overflow: hidden; }
  .wfm-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 16px; }
  .wfm-row + .wfm-row { border-top: 1px solid var(--line); }
  .wfm-text { display: grid; gap: 3px; min-width: 0; flex: 1; }
  .wfm-k { font-size: 13.5px; font-weight: 600; color: var(--ink); }
  .wfm-text .hint { margin: 0; }
  .wfm-ctl { flex-shrink: 0; }
  .wfm-always { font-size: 12.5px; color: var(--good); font-weight: 600; }
  .wfm-sub { margin: -4px 0 8px; }
  input.wfm-switch:disabled { opacity: .5; cursor: not-allowed; }
  .wfm .wf-msg-notice { margin-top: 8px; max-width: 420px; }
  .wfm-app input[name="msgUrl"] { margin-top: 8px; max-width: 520px; }
  input.wfm-switch { appearance: none; -webkit-appearance: none; position: relative; width: 36px; height: 21px; margin: 0; border: 0; border-radius: 999px; background: color-mix(in srgb, var(--ink-faint) 45%, transparent); cursor: pointer; transition: background .15s; }
  input.wfm-switch::after { content: ""; position: absolute; top: 3px; left: 3px; width: 15px; height: 15px; border-radius: 50%; background: var(--bg); box-shadow: 0 1px 2px rgba(0, 0, 0, .2); transition: left .15s; }
  input.wfm-switch:checked { background: var(--primary); }
  input.wfm-switch:checked::after { left: 18px; }
  @media (max-width: 640px) { .wfm-row { flex-wrap: wrap; } }
  .wf-tab-count { margin-left: 4px; font-size: 11px; padding: 0 6px; border-radius: 999px; background: var(--surface-2); color: var(--ink-muted); }
  .wf-row .workflow-steps-text { margin: 0; padding: 12px 14px; border-radius: 8px; background: var(--surface); font-size: 13px; line-height: 1.6; max-height: 420px; overflow: auto; white-space: pre-wrap; }
  .wf-original { margin-top: 10px; }
  .wf-original summary { cursor: pointer; font-size: 13px; font-weight: 600; color: var(--ink-muted); margin-bottom: 6px; }
  .wf-row .workflow-result:empty { display: none; }
  .wf-cb { display: grid; grid-template-columns: 76px minmax(0, 1fr); gap: 10px 14px; padding: 14px 16px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); font-size: 13px; line-height: 1.5; }
  .wf-cb-k { font-family: var(--font-mono); font-size: 12.5px; font-weight: 600; color: var(--accent-ink); padding-top: 1px; }
  .wf-cb-v { display: grid; gap: 3px; min-width: 0; }
  .wf-cb-line { display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: baseline; overflow-wrap: anywhere; }
  .wf-cb-line code { font-size: 12px; }
  .wf-cb-indent { padding-left: 14px; }
  .wf-cb-tools { flex: 1 1 260px; min-width: 0; }
  .wf-cb-named { font-weight: 700; color: var(--ink); }
  .wf-cb-decision { font-size: 11.5px; font-weight: 700; padding: 0 8px; border-radius: 999px; white-space: nowrap; }
  .wf-cb-decision.allow { background: var(--good-soft); color: var(--good); }
  .wf-cb-decision.ask { background: var(--warn-soft); color: var(--warn); }
  .wf-cb-decision.deny { background: var(--bad-soft); color: var(--bad); }
  @media (max-width: 520px) { .wf-cb { grid-template-columns: minmax(0, 1fr); gap: 2px; } .wf-cb-v { margin-bottom: 8px; } }
  .wf-ways { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0; border-top: 1px solid var(--line); border-left: 1px solid var(--line); }
  @media (max-width: 900px) { .wf-ways { grid-template-columns: minmax(0, 1fr); } }
  .wf-way { margin: 0; display: grid; gap: 10px; align-content: start; padding: 20px 22px; border: 0; border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); border-radius: 0; background: var(--bg); min-width: 0; font-size: 13px; }
  .wf-way h4 { margin: 0; font-size: 18px; font-weight: 400; letter-spacing: -0.01em; color: var(--ink); }
  .wf-way-what { margin: 0; font-size: 12.5px; color: var(--ink-muted); }
  .wf-way .hint[hidden], .wf-way [hidden] { display: none; }
  .wf-way .workflow-hooks:empty { display: none; }
  .wf-way .workflow-hook { padding: 0; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); overflow: hidden; }
  .hkc { display: grid; }
  .hkc-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 12px 14px 0; }
  .hkc-title { display: grid; gap: 2px; min-width: 0; }
  .hkc-title strong { font-size: 14px; font-weight: 600; color: var(--ink); overflow-wrap: anywhere; }
  .hkc-sub { font-size: 12px; color: var(--ink-muted); }
  .hkc-sub code { font-size: 11.5px; background: none; padding: 0; color: var(--ink-faint); }
  .hkc-pills { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; flex-shrink: 0; }
  .hkc-rules { display: flex; flex-wrap: wrap; gap: 6px; padding: 10px 14px 0; }
  .hkc-rule { display: inline-flex; align-items: center; gap: 4px; padding: 3px 9px; border-radius: 999px; background: var(--surface-2); font-size: 12px; color: var(--ink-muted); max-width: 100%; overflow-wrap: anywhere; }
  .hkc-rule code { font-size: 11.5px; background: none; padding: 0; color: var(--ink); }
  .hkc-setup { margin: 12px 14px 0; padding: 12px 14px; border-radius: 8px; background: var(--surface); border: 1px solid var(--line); }
  .hkc-setup-title { margin: 0 0 8px; font-size: 13px; font-weight: 600; color: var(--ink); }
  .hkc .hook-steps { margin: 0; padding-left: 20px; gap: 10px; font-size: 13px; line-height: 1.5; color: var(--ink); }
  .hkc .hook-steps li::marker { color: var(--ink-faint); }
  .hkc .hook-url { margin: 6px 0 0; background: var(--bg); border: 1px solid var(--line); }
  .hkc-secret { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
  .hkc-secret input { flex: 1; min-width: 180px; }
  .wf-way .hkc .hkc-secret button { padding: 0 14px; font-size: 13px; }
  .hkc-actions { display: flex; gap: 2px; flex-wrap: wrap; margin-top: 12px; padding: 6px 8px; border-top: 1px solid var(--line); background: var(--surface); }
  .wf-way .hkc .hkc-actions button { padding: 3px 10px; font-size: 12.5px; background: transparent; border: 0; color: var(--ink-muted); box-shadow: none; }
  .wf-way .hkc .hkc-actions button:hover:not(:disabled) { background: var(--surface-2); color: var(--ink); }
  .wf-way .hkc .hkc-actions .hook-delete { margin-left: auto; color: var(--bad); }
  .wf-way .hkc .hkc-actions .hook-delete:hover:not(:disabled) { background: var(--bad-soft); color: var(--bad); }
  .wf-way button { justify-self: start; }
  .wf-trigger-item { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .wf-trigger-item button, .wf-way .workflow-hook button { padding: 2px 10px; font-size: 12px; }
  .wf-api { display: grid; gap: 6px; }
  .wf-api pre { margin: 0; padding: 8px 10px; border-radius: 6px; background: var(--bg); border: 1px solid var(--line); font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .wf-run-bar { display: grid; gap: 10px; }
  .wf-run-bar .workflow-params { margin: 0; }
  .wf-run-bar-controls { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; justify-content: space-between; }
  .wf-sub { margin: 6px 0 0; font-size: 18px; font-weight: 400; letter-spacing: -0.01em; color: var(--ink); }
  /* Its numbers, in a hairline grid of cells. */
  .wf-scores { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0; border-top: 1px solid var(--line); border-left: 1px solid var(--line); }
  .wf-score { display: grid; gap: 2px; align-content: start; padding: 16px 18px; border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); }
  .wf-score-k { font-size: 12.5px; font-weight: 400; color: var(--ink-muted); }
  .wf-score-v { font-size: 28px; font-weight: 400; letter-spacing: -0.02em; line-height: 1.15; font-variant-numeric: tabular-nums; }
  .wf-evals-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .ev-sec { display: grid; gap: 10px; }
  .ev-sec-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .ev-sec-head .wf-sub { margin: 0; }
  .ev-sec-head .ev-step-n { width: 26px; height: 26px; font-size: 13px; background: var(--ink); color: var(--bg); }
  .ev-sec-status { margin-left: auto; display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--ink-muted); }
  .ev-sec-hint { margin: -4px 0 0 36px; }
  .ev-picks { list-style: none; margin: 0; padding: 0; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
  .ev-pick { font-size: 13px; }
  .ev-layout { display: grid; grid-template-columns: minmax(0, 400px) minmax(0, 1fr); align-items: start; }
  .ev-col { display: grid; gap: 0; min-width: 0; align-content: start; }
  .ev-col .ev-sec { align-content: start; }
  .ev-col-cases { position: sticky; top: 16px; max-height: calc(100vh - 32px); overflow-y: auto; padding-right: 28px; }
  .ev-col-run { min-height: 100%; border-left: 1px solid var(--line); padding-left: 28px; }
  .ev-col-cases .wf-cand-list li { flex-wrap: wrap; }
  @media (max-width: 960px) { .ev-layout { grid-template-columns: minmax(0, 1fr); gap: 24px; } .ev-col-cases { position: static; max-height: none; overflow: visible; } .ev-col-run { border-left: 0; margin-left: 0; padding-left: 0; border-top: 1px solid var(--line); padding-top: 20px; } }
  .ev-pick + .ev-pick { border-top: 1px solid var(--line); }
  .ev-progress { list-style: none; margin: 0; padding: 14px 16px; border: 1px solid var(--line); border-radius: 12px; display: grid; gap: 0; }
  .ev-prog { position: relative; display: grid; grid-template-columns: 24px 1fr; column-gap: 12px; padding-bottom: 14px; }
  .ev-prog:last-child { padding-bottom: 0; }
  .ev-prog:not(:last-child)::before { content: ''; position: absolute; left: 11px; top: 26px; bottom: 2px; width: 2px; background: var(--line); }
  .ev-prog-dot { width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center; font-size: 12px; font-weight: 700; box-sizing: border-box; }
  .ev-prog.is-done .ev-prog-dot { background: var(--good); color: var(--bg); }
  .ev-prog.is-failed .ev-prog-dot { background: var(--bad); color: var(--bg); }
  .ev-prog.is-now .ev-prog-dot { border: 2px solid var(--line); border-top-color: var(--primary); animation: ev-spin .9s linear infinite; }
  .ev-prog-title { font-size: 14px; font-weight: 600; line-height: 24px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .ev-prog-text { grid-column: 2; font-size: 13px; color: var(--ink-muted); }
  @keyframes ev-spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .ev-prog.is-now .ev-prog-dot { animation-duration: 2.4s; } }
  .ev-pick { position: relative; display: block; padding: 0; }
  .ev-pick .wf-case-remove { position: absolute; top: 10px; right: 12px; }
  .ev-pick-d > summary { list-style: none; cursor: pointer; display: grid; gap: 3px; padding: 9px 90px 9px 30px; position: relative; }
  .ev-pick-d > summary::-webkit-details-marker { display: none; }
  .ev-pick-d > summary::before { content: '▸'; position: absolute; left: 12px; top: 9px; font-size: 15px; line-height: 20px; color: var(--ink-muted); transition: transform .15s; }
  .ev-pick-d[open] > summary::before { transform: rotate(90deg); }
  .ev-pick-head { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .ev-pick-from { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 12.5px; }
  .ev-pick-calls { font-size: 12px; font-weight: 600; color: var(--good); }
  .ev-pick-calls.is-none { color: var(--warn); }
  .ev-pick-body { display: grid; gap: 12px; padding: 4px 12px 14px 30px; }
  .ev-pick-part { display: grid; gap: 4px; font-size: 13px; }
  .ev-pick-k { font-size: 11.5px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--ink-faint); }
  .ev-pick-inputs { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 2px 12px; margin: 0; }
  .ev-pick-inputs dt { color: var(--ink-muted); }
  .ev-pick-inputs dd { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  .ev-pick-replies { list-style: none; margin: 2px 0 0; padding: 0; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
  .ev-pick-replies li + li { border-top: 1px solid var(--line); }
  .ev-pick-replies summary { cursor: pointer; padding: 7px 10px; overflow-wrap: anywhere; }
  .ev-pick-reply { margin: 0; padding: 8px 10px; max-height: 260px; overflow: auto; background: var(--surface); border-top: 1px solid var(--line); font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .ev-pick-result > summary { cursor: pointer; color: var(--ink-muted); }
  .ev-pick-result .workflow-steps-text { margin-top: 6px; max-height: 320px; overflow: auto; }
  .ev-step.ev-run { display: grid; gap: 8px; padding: 14px 16px; border: 1px solid var(--line); border-radius: 12px; }
  .ev-run-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .ev-run-v { display: flex; align-items: center; gap: 8px; font-size: 15px; }
  .ev-run .hint { margin: 0; }
  .ev-try { display: grid; gap: 8px; padding-top: 14px; margin-top: 6px; border-top: 1px solid var(--line); }
  .ev-try .ev-sub { margin: 0; }
  .ev-try-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .ev-try-select { flex: 1 1 240px; min-width: 0; }
  .ev-try-new { margin: 0; font-size: 13.5px; }
  .ev-try .hint { margin: 0; }
  .ev-run .wf-evals-run.primary, .ev-run .wf-evals-run.primary:hover:not(:disabled) { height: 32px; padding: 0 16px; border-radius: 8px; font-size: 13px; font-weight: 600; background: var(--primary); border: 1px solid var(--primary); color: var(--on-primary); }
  .ev-run .wf-evals-run:disabled { opacity: .45; }
  .ev-sec-run .ev-rule { margin: 0; }
  .ev-results-head { margin-top: 8px; }
  .ev-steps { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-top: 1px solid var(--line); border-left: 1px solid var(--line); margin-bottom: 22px; }
  .ev-step { display: grid; gap: 6px; align-content: start; padding: 18px 20px; border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); min-width: 0; }
  .ev-step-k { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; color: var(--ink); }
  .ev-step-n { display: inline-grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; background: var(--surface-2); color: var(--ink-muted); font-size: 11.5px; font-weight: 600; }
  .ev-step-v { font-size: 18px; letter-spacing: -0.01em; color: var(--ink); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .ev-step-v .le-pill { font-size: 12.5px; }
  .ev-none { color: var(--ink-faint); }
  .ev-when { font-size: 12.5px; color: var(--ink-muted); }
  .ev-step .hint { margin: 0; }
  .ev-vs { display: grid; gap: 0; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
  .ev-vs-row.is-draft { transition: box-shadow .3s; }
  .ev-vs-row.is-flash { box-shadow: inset 0 0 0 2px var(--accent); }
  .ev-judge { display: grid; gap: 4px; padding: 10px 14px; border: 1px solid var(--line); border-radius: 10px; font-size: 13px; }
  .ev-judge-row { display: flex; align-items: center; gap: 12px; }
  .ev-judge-k { font-weight: 600; }
  .ev-judge-select { flex: 1; min-width: 0; height: 32px; font: inherit; font-size: 13px; padding: 0 8px; }
  .ev-judge-why { margin: 0; }
  .ev-rule { display: flex; align-items: center; gap: 12px; margin: 0; padding: 10px 14px; border: 1px solid var(--line); border-radius: 10px; cursor: pointer; }
  .ev-rule > span { display: grid; gap: 2px; font-size: 13px; }
  .ev-rule .hint { margin: 0; }
  .ev-rule input.wfm-switch { flex-shrink: 0; }
  .ev-steps.has-draft { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.6fr); }
  .ev-vs-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 10px; padding: 8px 10px; font-size: 13px; }
  .ev-vs-v .le-pill { white-space: nowrap; }
  .ev-vs-row + .ev-vs-row { border-top: 1px solid var(--line); }
  .ev-vs-row.is-draft { background: var(--surface); }
  .ev-vs-k { font-weight: 600; color: var(--ink); }
  .ev-vs-v { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
  .ev-vs-row .wf-evals-run { height: 30px; padding: 0 12px; border-radius: 8px; font-size: 12.5px; font-weight: 600; }
  .ev-vs-row .wf-evals-run.plain, .ev-vs-row .wf-evals-run.plain:hover:not(:disabled) { background: var(--bg); border: 1px solid var(--line); color: var(--ink); }
  .ev-steps .wf-evals-run:disabled { opacity: .45; }
  .ev-shown { margin-left: auto; }
  .ev-sides { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
  .ev-side { display: grid; gap: 6px; align-content: start; padding: 10px 12px; min-width: 0; }
  .ev-side + .ev-side { border-left: 1px solid var(--line); }
  .ev-side.is-draft { background: var(--surface); }
  details .ev-sides { margin-top: 8px; }
  @media (max-width: 760px) { .ev-sides { grid-template-columns: minmax(0, 1fr); } .ev-side + .ev-side { border-left: 0; border-top: 1px solid var(--line); } }
  .ev-compare { display: grid; gap: 14px; }
  .ev-verdict { display: grid; grid-template-columns: 36px minmax(0, 1fr); align-items: start; gap: 4px 14px; padding: 16px 18px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }
  .ev-verdict.better { border-color: var(--good); background: var(--good-soft); }
  .ev-verdict.worse { border-color: var(--bad); background: var(--bad-soft); }
  .ev-verdict.mixed { border-color: var(--warn); background: var(--warn-soft); }
  .ev-verdict-icon { width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; font-size: 18px; font-weight: 700; background: var(--surface-2); color: var(--ink-muted); }
  .ev-verdict.better .ev-verdict-icon { background: var(--good); color: var(--bg); }
  .ev-verdict.worse .ev-verdict-icon { background: var(--bad); color: var(--bg); }
  .ev-verdict.mixed .ev-verdict-icon { background: var(--warn); color: var(--bg); }
  .ev-verdict-head { margin: 0; font-size: 16px; font-weight: 650; color: var(--ink); line-height: 1.35; }
  .ev-verdict-next { margin: 2px 0 0; font-size: 13px; color: var(--ink-muted); }
  .ev-verdict-actions { grid-column: 2 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 12px; }
  .ev-verdict-actions:empty { display: none; }
  .ev-verdict-actions button, .ev-verdict > button { height: 32px; padding: 0 14px; border-radius: 8px; font-size: 13px; font-weight: 600; }
  .ev-stats { grid-column: 2 / -1; display: flex; align-items: center; gap: 18px; flex-wrap: wrap; margin-top: 10px; }
  .ev-stat { display: grid; gap: 1px; }
  .ev-stat-k { font-size: 12px; font-weight: 600; color: var(--ink-muted); }
  .ev-stat.is-draft .ev-stat-k { color: var(--warn); }
  .ev-stat-n { font-size: 22px; letter-spacing: -0.02em; color: var(--ink); line-height: 1.15; }
  .ev-stat-n small { font-size: 13px; letter-spacing: 0; color: var(--ink-muted); }
  .ev-stat .hint { font-size: 12px; }
  .ev-stat-arrow { font-size: 18px; color: var(--ink-faint); }
  .ev-ctable { width: 100%; border-collapse: separate; border-spacing: 0; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; font-size: 13px; }
  .ev-ctable th { text-align: left; font-size: 11.5px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--ink-faint); padding: 8px 12px; background: var(--surface); border-bottom: 1px solid var(--line); }
  .ev-ctable td { padding: 9px 12px; vertical-align: top; color: var(--ink); }
  .ev-ctable tr + tr td { border-top: 1px solid var(--line); }
  .ev-ctable th:not(:first-child), .ev-ctable td:not(:first-child) { width: 110px; white-space: nowrap; }
  .ev-mark-cell { text-align: left; }
  .ev-mark { display: inline-grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; font-size: 12px; font-weight: 700; background: var(--surface-2); color: var(--ink-faint); }
  .ev-mark.pass { background: var(--good-soft); color: var(--good); }
  .ev-mark.fail { background: var(--bad-soft); color: var(--bad); }
  .ev-why { margin: 4px 0 0; padding-left: 16px; display: grid; gap: 2px; font-size: 12.5px; color: var(--ink-muted); }
  .ev-rate { font-weight: 600; }
  .ev-rate.pass { color: var(--good); }
  .ev-rate.part { color: var(--warn); }
  .ev-rate.fail { color: var(--bad); }
  .ev-cases .ev-case { padding: 0; gap: 0; }
  .ev-case-summary { margin: 0; font-size: 13.5px; color: var(--ink); }
  .ev-points { display: grid; gap: 4px; font-size: 13px; }
  .ev-points-k { font-size: 11.5px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--ink-faint); }
  .ev-points.is-better .ev-points-k { color: var(--good); }
  .ev-points.is-worse .ev-points-k, .ev-points.is-miss .ev-points-k { color: var(--bad); }
  .ev-points ul { margin: 0; padding-left: 18px; display: grid; gap: 3px; color: var(--ink); }
  .ev-counts { gap: 8px; }
  .ev-cases .ev-case.is-bad { border-color: var(--bad); }
  .ev-case > details > summary.ev-case-sum, .ev-case > .ev-case-sum { list-style: none; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 12px; cursor: pointer; color: var(--ink); font-size: 13px; }
  .ev-case-sum::-webkit-details-marker { display: none; }
  .ev-case-sum::before { content: '▸'; font-size: 15px; line-height: 1; color: var(--ink-muted); transition: transform .15s; }
  .ev-case > .ev-case-sum::before { content: none; }
  .ev-case > details[open] > .ev-case-sum::before { transform: rotate(90deg); }
  .ev-case-title { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .ev-case-scores { margin-left: auto; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .ev-case-v { display: inline-flex; align-items: center; gap: 6px; }
  .ev-case-k { font-size: 12px; color: var(--ink-muted); }
  .ev-case-body { display: grid; gap: 10px; padding: 0 12px 12px; }
  .ev-case-error { margin: 0; }
  .ev-standins { margin: 0; font-size: 12.5px; }
  .ev-outputs > summary { cursor: pointer; color: var(--ink-muted); font-size: 12.5px; }
  .ev-sides.is-one { grid-template-columns: minmax(0, 1fr); }
  .ev-improve-panel { padding: 14px 16px; border: 1px solid var(--line); border-radius: 12px; }
  @media (max-width: 760px) { .ev-verdict { grid-template-columns: 36px minmax(0, 1fr); } .ev-verdict > button { grid-column: 2; justify-self: start; } .ev-case-scores { margin-left: 0; } }
  .ev-chip { display: inline-flex; align-items: center; justify-self: start; height: 22px; padding: 0 9px; border-radius: 999px; background: var(--surface-2); font-size: 12px; font-weight: 600; color: var(--ink-muted); white-space: nowrap; }
  .ev-chip.better { background: var(--good-soft); color: var(--good); }
  .ev-chip.worse { background: var(--bad-soft); color: var(--bad); }
  .ev-chip.miss { background: var(--warn-soft); color: var(--warn); }
  .ev-step .wf-evals-bar { margin-top: 4px; }
  .ev-step .wf-evals-run.primary, .ev-step .wf-evals-run.primary:hover:not(:disabled) { height: 32px; padding: 0 16px; border-radius: 8px; font-size: 13px; font-weight: 600; background: var(--primary); border: 1px solid var(--primary); color: var(--on-primary); }
  .ev-step .wf-evals-run:disabled { opacity: .45; }
  .ev-count { display: inline-grid; place-items: center; min-width: 20px; height: 20px; padding: 0 6px; margin-left: 4px; border-radius: 999px; background: var(--surface-2); font-size: 12px; color: var(--ink-muted); vertical-align: 2px; }
  .ev-sub { margin: 18px 0 6px; font-size: 13px; font-weight: 600; color: var(--ink); }
  @media (max-width: 860px) { .ev-steps, .ev-steps.has-draft { grid-template-columns: minmax(0, 1fr); } }
  .wf-evals-bar button { height: 30px; padding: 0 12px; border-radius: 8px; font-size: 13px; font-weight: 600; border: 1px solid var(--accent); background: var(--accent-soft); color: var(--accent-ink); }
  .wf-panel { min-width: 0; }
  .wf-model .wf-ov-head .wf-model-change { margin-left: auto; }
  /* Where its messages go: moments by places. */
  .wfm-grid { width: 100%; border-collapse: separate; border-spacing: 0; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; font-size: 13.5px; }
  .wfm-grid th, .wfm-grid td { padding: 11px 14px; text-align: center; vertical-align: middle; border-top: 1px solid var(--line); }
  .wfm-grid thead th { border-top: 0; font-size: 12px; font-weight: 600; color: var(--ink-muted); background: var(--surface); }
  .wfm-grid tbody th { text-align: left; font-weight: 400; }
  .wfm-grid tbody th .wfm-k { display: block; font-weight: 600; color: var(--ink); }
  .wfm-grid tbody th .hint { display: block; font-size: 12px; }
  .wfm-grid td { width: 18%; }
  .wfm-grid .wfm-switch { margin: 0 auto; display: block; }
  .wfm .wf-msg-notice, .wfm .wfm-app { display: grid; gap: 6px; margin-top: 14px; max-width: 520px; }
  .wfm .wfm-app { max-width: 640px; }
  .wfm-app-what { line-height: 1.5; }
  .wfm-app-how { margin-top: 8px; max-width: 640px; font-size: 12.5px; }
  .wfm-app-how summary { cursor: pointer; color: var(--ink-muted); }
  .wfm-app-how p { margin: 6px 0 0; line-height: 1.55; }
  .wfm .wf-msg-notice[hidden], .wfm .wfm-needs-url[hidden] { display: none; }
  .wfm .wfm-note { margin: 10px 0 0; }
  .wf-model-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; }
  .wf-model-name { font-size: 15px; font-weight: 600; font-family: var(--mono, ui-monospace, monospace); }
  /* Overview's parts: how it starts, where its messages go. */
  .wf-sec { margin-top: 28px; }
  .wf-sec-title { margin: 0 0 12px; font-size: 17px; font-weight: 600; }
  details.wf-sec > summary.wf-sec-title { cursor: pointer; }
  details.wf-sec > summary .hint { font-weight: 400; font-size: 12.5px; margin-left: 6px; }
  /* Draft & Test: featured Auto-improve + Eval gate cards, then three numbered steps. */
  .wf-tab-dot { display: inline-block; width: 7px; height: 7px; margin-left: 5px; border-radius: 50%; background: var(--warn, #d9a400); vertical-align: middle; }
  .wf-dt-controls { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin: 0 0 26px; }
  /* Each: its icon, what it does, its switch; how it decides and what was saved under them. On, it takes the accent. */
  .wf-dt-card { display: grid; grid-template-columns: 38px minmax(0, 1fr) auto; column-gap: 14px; row-gap: 10px; align-items: start; padding: 16px 18px; border: 1px solid var(--line); border-radius: 14px; background: var(--bg); transition: border-color .15s, box-shadow .15s; }
  .wf-dt-card.is-on { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
  .wf-dt-icon { width: 38px; height: 38px; display: grid; place-items: center; border-radius: 11px; border: 1px solid var(--line); background: var(--surface); color: var(--ink-muted); transition: background .15s, color .15s, border-color .15s; }
  .wf-dt-icon svg { width: 18px; height: 18px; }
  .wf-dt-card.is-on .wf-dt-icon { background: var(--accent-soft); border-color: transparent; color: var(--accent-ink, var(--accent)); }
  .wf-dt-text { display: grid; gap: 4px; min-width: 0; }
  .wf-dt-card-title { display: inline-flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 650; color: var(--ink); }
  .wf-dt-card-title .le-pill { font-size: 11px; }
  .wf-dt-card p.hint { margin: 0; font-size: 13px; line-height: 1.5; }
  .wf-dt-switch { padding-top: 6px; cursor: pointer; }
  .wf-dt-foot { grid-column: 2 / -1; display: grid; gap: 6px; min-width: 0; }
  .wf-dt-foot:not(:has(> :not(:empty))) { display: none; }
  .wf-dt-card .wf-fb-auto-more { margin: 0; font-size: 12.5px; }
  .wf-req-status:empty { display: none; }
  @media (max-width: 780px) { .wf-dt-controls { grid-template-columns: minmax(0, 1fr); } .wf-dt-card { grid-template-columns: 38px minmax(0, 1fr) auto; } }
  .wf-steps { display: grid; gap: 0; counter-reset: none; }
  .wf-step { position: relative; padding: 4px 0 26px 44px; }
  .wf-step + .wf-step { border-top: 1px solid var(--line); padding-top: 22px; }
  .wf-step-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; margin-bottom: 12px; }
  .wf-step-head h3 { margin: 0; font-size: 17px; font-weight: 600; }
  .wf-step-n { position: absolute; left: 0; width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; font-size: 13px; font-weight: 700; background: var(--surface-2); color: var(--ink-muted); }
  .wf-step.is-now .wf-step-n { background: var(--primary); color: var(--on-primary); }
  .wf-step.is-done .wf-step-n { background: var(--good-soft); color: var(--good); }
  .wf-step-body { display: grid; gap: 14px; min-width: 0; }
  .wf-step-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; font-size: 13.5px; }
  /* The evaluation inside step 2: its sections aren't numbered steps of their own,
     and each is its own full-width section, the cases first, then evaluating them. */
  .wf-steps .ev-step-n { display: none; }
  .wf-steps .ev-layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0; }
  .wf-steps .ev-col-cases, .wf-steps .ev-col-run { position: static; max-height: none; overflow: visible; padding: 18px 20px; border: 1px solid var(--line); border-radius: 12px; min-height: 0; }
  .wf-steps .ev-col-run { margin-top: 14px; }
  .wf-steps .ev-sec-head .wf-sub { font-size: 15px; font-weight: 600; }
  .wf-steps .ev-sec-hint { margin-left: 0; padding-left: 0; }
  .wf-steps .ev-col-cases .wf-cand-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 8px; }
  .wf-section { display: grid; gap: 10px; min-width: 0; }
  .wf-panel > .wf-section + .wf-section { margin-top: 24px; padding-top: 20px; border-top: 1px solid var(--line); }
  .wf-section .wf-sub { margin: 0; }
  .wf-run-lines, .wf-cand-list { min-width: 0; }
  .wf-run-line, .wf-run-link { min-width: 0; overflow: hidden; }
  .wf-run-lines, .wf-cand-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 0; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
  .wf-run-line, .wf-cand-list li { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; padding: 8px 12px; border-top: 1px solid var(--line); font-size: 13px; }
  .wf-run-line:first-child, .wf-cand-list li:first-child { border-top: 0; }
  .wf-cand-text { display: grid; gap: 2px; flex: 1; min-width: 0; }
  .wf-cand-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
  .wf-cand-run { font-weight: 600; color: var(--ink); text-decoration: none; }
  .wf-cand-run:hover { text-decoration: underline; text-underline-offset: 3px; }
  .wf-cand-detail { font-size: 12.5px; color: var(--ink-muted); }
  .wf-cand-preview { font-size: 12.5px; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .wf-run-link { display: flex; gap: 10px; flex: 1 1 320px; min-width: 0; color: var(--ink); text-decoration: none; }
  .wf-run-link:hover .wf-run-text { text-decoration: underline; }
  .wf-run-when { color: var(--ink-muted); white-space: nowrap; }
  .wf-run-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  .wf-run-line .wf-run-evidence { flex-basis: 100%; padding-left: 2px; }
  .wf-cand-text { display: grid; gap: 2px; flex: 1 1 320px; min-width: 0; }
  .wf-cand-text strong { font-weight: 600; overflow-wrap: anywhere; }
  .wf-health { display: grid; gap: 12px; margin-bottom: 8px; }
  .wf-health-alert { padding: 10px 12px; border-radius: 8px; background: var(--bad-soft); color: var(--bad); font-size: 13px; font-weight: 600; }
  /* The Summary's chart: runs per day against a scale, done and failed
     in each bar, a card on hover. */
  .hc { margin: 0; display: grid; gap: 6px; padding: 16px 0 4px; }
  .hc-plot { display: grid; grid-template-columns: 28px minmax(0, 1fr); gap: 8px; height: 150px; }
  .hc-y { display: flex; flex-direction: column; justify-content: space-between; align-items: flex-end; font-size: 11px; color: var(--ink-faint); line-height: 1; margin: -5px 0; }
  .hc-area { position: relative; min-width: 0; }
  .hc-grid { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: space-between; pointer-events: none; }
  .hc-grid i { display: block; border-top: 1px dashed var(--line); }
  .hc-grid i:last-child { border-top: 1px solid var(--line); }
  .hc-bars { position: absolute; inset: 0; display: flex; align-items: flex-end; gap: 2px; }
  .hc-col { position: relative; flex: 1; height: 100%; display: flex; align-items: flex-end; min-width: 0; cursor: default; }
  .hc-col:hover { background: var(--surface); }
  .hc-bar { width: 100%; min-height: 0; background: var(--accent); opacity: .8; border-radius: 3px 3px 0 0; display: flex; flex-direction: column-reverse; overflow: hidden; }
  .hc-col:hover .hc-bar { opacity: 1; }
  .hc-bad { display: block; width: 100%; background: var(--bad); }
  .hc-col:hover::after { content: attr(data-tip); position: absolute; bottom: calc(100% + 6px); left: 50%; transform: translateX(-50%); z-index: 5; white-space: pre; padding: 8px 10px; border-radius: 9px; background: var(--primary); color: var(--on-primary); font-size: 12px; line-height: 1.45; box-shadow: 0 6px 18px rgba(0, 0, 0, .18); pointer-events: none; }
  .hc-col.is-start:hover::after { left: 0; transform: none; }
  .hc-col.is-end:hover::after { left: auto; right: 0; transform: none; }
  .hc-x { position: relative; height: 16px; margin-left: 36px; font-size: 11px; color: var(--ink-faint); }
  .hc-x span { position: absolute; top: 0; transform: translateX(-50%); white-space: nowrap; }
  .hc-x span:first-child { transform: none; left: 0 !important; }
  .hc-x span:last-child { transform: none; left: auto !important; right: 0; }
  .hc figcaption { display: flex; gap: 14px; align-items: center; margin-left: 36px; font-size: 11.5px; color: var(--ink-faint); }
  .hc figcaption > span:last-child { margin-left: auto; }
  .hc-key { display: inline-flex; align-items: center; gap: 5px; }
  .hc-key i { width: 9px; height: 9px; border-radius: 2px; }
  .hc-key-ok { background: var(--accent); opacity: .8; }
  .hc-key-bad { background: var(--bad); }
  .wf-health-table { overflow-x: auto; }
  .wf-health-table table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  .wf-health-table th { text-align: left; font-weight: 600; color: var(--ink-muted); padding: 6px 8px; border-bottom: 1px solid var(--line); white-space: nowrap; }
  .wf-health-table td { padding: 6px 8px; border-bottom: 1px solid var(--line); white-space: nowrap; }
  .wf-audit-tools { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 4px; }
  .wf-audit-tools a { font-size: 13px; font-weight: 600; color: var(--accent-ink); text-decoration: none; padding: 6px 12px; border: 1px solid var(--line); border-radius: 8px; }
  .wf-audit-tools a.primary { background: var(--primary); border-color: var(--primary); color: var(--on-primary); }
  .wf-health-more { margin-top: 14px; border: 1px solid var(--line); background: var(--bg); }
  .wf-health-more > summary { cursor: pointer; padding: 12px 16px; font-size: 13.5px; font-weight: 500; color: var(--ink); }
  .wf-health-more > summary .hint { font-weight: 400; margin-left: 6px; }
  .wf-health-more[open] > summary { border-bottom: 1px solid var(--line); }
  .wf-health-more .wf-health-table th, .wf-health-more .wf-health-table td { padding: 10px 16px; }
  .wf-health-more .wf-health-table tr:last-child td { border-bottom: 0; }
  .wf-health-when { display: block; font-size: 11.5px; margin-top: 2px; }
  .wf-health-one { margin: 12px 0 0; font-size: 12.5px; color: var(--ink-muted); }
  .wf-sub-sub { font-size: 12px; font-weight: 700; color: var(--ink-muted); margin-top: 6px; }
  .wf-eval-last { margin: 0; font-size: 13px; }
  .wf-eval-details { display: inline; }
  .wf-eval-details summary { display: inline; cursor: pointer; color: var(--accent-ink); font-size: 12.5px; }
  .chg { display: grid; gap: 6px; margin-top: 4px; font-size: 12.5px; flex-basis: 100%; }
  .chg-field del { color: var(--bad); }
  .chg-field ins { color: var(--good); text-decoration: none; }
  .chg-lines { display: grid; gap: 1px; margin-top: 3px; font-family: var(--font-mono); font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .chg-del { background: var(--bad-soft); color: var(--bad); padding: 1px 6px; }
  .chg-ins { background: var(--good-soft); color: var(--good); padding: 1px 6px; }
  .chg-note { color: var(--ink-muted); font-family: inherit; font-weight: 400; }
  .chg details summary { cursor: pointer; color: var(--accent-ink); font-family: var(--font-sans, inherit); font-size: 12px; margin-top: 2px; }
  .wf-page-meta-item[hidden] { display: none; }
  .wf-fb { display: grid; gap: 26px; }
  .wf-fb-stats { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
  .wf-fb-stat { border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; display: grid; gap: 2px; }
  .wf-fb-stat b { font-size: 22px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .wf-fb-stat span { font-size: 12.5px; color: var(--ink-muted); }
  .wf-fb-stat.good b { color: var(--good); }
  .wf-fb-stat.bad b { color: var(--bad); }
  .wf-fb-sources { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 12.5px; color: var(--ink-muted); }
  .wf-fb-src { display: inline-flex; align-items: center; height: 24px; padding: 0 9px; border-radius: 7px; background: var(--surface); color: var(--ink); font-size: 12px; font-weight: 500; }
  .wf-fb-improve { display: grid; gap: 12px; padding: 18px 20px; border-radius: 14px; border: 1px solid var(--line); background: linear-gradient(180deg, color-mix(in srgb, var(--accent-soft) 55%, var(--bg)), var(--bg)); }
  .wf-fb-improve h3 { margin: 0; font-size: 17px; font-weight: 600; }
  .wf-fb-improve p { margin: 0; font-size: 13.5px; color: var(--ink-muted); }
  .wf-fb-improve-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .wf-fb-sugg { display: grid; gap: 14px; }
  .wf-fb-sugg[hidden] { display: none; }
  .wf-fb-sugg h4 { margin: 0; font-size: 12px; color: var(--ink-faint); font-family: var(--font-mono); font-weight: 500; }
  .wf-fb-changes { margin: 0; padding: 0; list-style: none; display: grid; gap: 8px; }
  .wf-fb-changes li { display: grid; gap: 2px; padding: 10px 12px; border-radius: 10px; background: var(--bg); border: 1px solid var(--line); font-size: 13.5px; }
  .wf-fb-changes li span { font-size: 12.5px; color: var(--ink-muted); }
  .wf-fb-open { display: grid; gap: 10px; }
  .wf-fb-q { display: grid; gap: 4px; font-size: 13.5px; }
  .wf-fb-q > span { color: var(--warn); }
  .wf-fb-q input { width: 100%; box-sizing: border-box; }
  .wf-fb-list { margin: 0; padding: 0; list-style: none; display: grid; gap: 8px; }
  .wf-fb-item { display: grid; gap: 6px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 12px; font-size: 13.5px; }
  .wf-fb-item-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
  .wf-fb-item-head .hint { margin-left: auto; }
  .wf-fb-note { margin: 0; overflow-wrap: anywhere; }
  .wf-imp { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 10px 14px; border-radius: 12px; font-size: 13.5px; margin-bottom: 14px; background: var(--bg); border: 1px solid var(--line); }
  .wf-imp > span:first-child { flex: 1 1 260px; }
  .wf-imp.is-good { background: var(--good-soft); border-color: transparent; }
  .wf-imp.is-warn { background: var(--warn-soft); border-color: transparent; }
  .wf-imp.is-bad { background: var(--bad-soft); border-color: transparent; }
  .wf-imp-actions { display: inline-flex; gap: 6px; }
  .wf-imp-status:empty { display: none; }
  .wf-fb-nudge-box { display: grid; gap: 10px; margin-bottom: 14px; }
  .wf-fb-nudge-box .wf-fb-nudge { margin-bottom: 0; }
  .wf-fb-nudge-box h4 { margin: 0; font-size: 12px; color: var(--ink-faint); font-family: var(--font-mono); font-weight: 500; }
  .wf-fb-notnow { white-space: nowrap; }
  .wf-fb-improve-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; }
  .wf-fb-auto { display: inline-flex; gap: 10px; align-items: center; font-size: 13.5px; font-weight: 600; cursor: pointer; }
  .wf-fb-auto input.wfm-switch { flex-shrink: 0; }
  .wf-fb-auto-more { margin-top: -6px; font-size: 12.5px; }
  .wf-fb-auto-more summary { cursor: pointer; color: var(--ink-muted); }
  .wf-fb-auto-more p { margin: 6px 0 0; }
  .wf-fb-auto-status:empty { display: none; }
  .wf-version-auto { margin-left: 2px; }
  .wf-versions-auto { margin: 0 0 10px; }
  .wf-versions-auto[hidden], .wf-page-auto[hidden] { display: none; }
  button.wf-page-auto { font: inherit; font-size: inherit; font-weight: 600; color: var(--accent-ink); background: var(--accent-soft); border-color: transparent; cursor: pointer; }
  .wf-fb-nudge { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 14px; border-radius: 12px; background: var(--good-soft); color: var(--ink); font-size: 13.5px; margin-bottom: 14px; }
  .wf-fb-cases { display: flex; gap: 8px; align-items: flex-start; font-size: 13.5px; }
  .wf-fb-cases input { margin-top: 3px; }
  .wf-fb-cases > span { display: grid; gap: 2px; }
  .wf-fb-cases .hint { font-size: 12.5px; }
  .wf-fb-act { display: grid; gap: 4px; padding: 8px 10px; border-radius: 10px; background: var(--bg); font-size: 13px; }
  .wf-fb-act .wf-fb-pair { margin-top: 0; }
  .wf-fb-item details summary { cursor: pointer; font-size: 12.5px; color: var(--ink-muted); }
  .wf-fb-pair { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 10px; margin-top: 6px; }
  .wf-fb-pair pre { margin: 0; max-height: 220px; overflow: auto; font-size: 12.5px; white-space: pre-wrap; }
  .wf-fb-ways { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  .wf-fb-way { border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; display: grid; gap: 4px; align-content: start; font-size: 13px; }
  .wf-fb-way b { font-size: 13.5px; }
  .wf-fb-way span { color: var(--ink-muted); }
  .wf-fb-way pre { margin: 4px 0 0; font-size: 11.5px; }
  @media (max-width: 760px) { .wf-fb-stats, .wf-fb-ways, .wf-fb-pair { grid-template-columns: minmax(0, 1fr); } }
  .wf-sub-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; }
  .wf-act-main[hidden], .wf-trace[hidden] { display: none; }
  .wf-act-main > .wf-section + .wf-section { margin-top: 24px; padding-top: 20px; border-top: 1px solid var(--line); }
  /* Runs, as rows sharing their lines. */
  .wf-run-cards { list-style: none; margin: 0; padding: 0; display: grid; gap: 0; border: 1px solid var(--line); }
  /* Runs: a filter and links in the heading, then a row per run. */
  .wf-runs-head { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin: 0 0 12px; }
  .wf-runs-head .wf-sub { margin: 0; }
  .wf-run-filter button { gap: 6px; }
  .wf-run-filter-n { font-size: 11.5px; color: var(--ink-faint); }
  .wf-version-pick { display: inline-flex; align-items: center; gap: 8px; margin-left: auto; font-size: 12.5px; color: var(--ink-muted); }
  .wf-version-pick[hidden] { display: none; }
  .wf-version-pick select { height: 32px; border-radius: 9px; font-size: 13px; padding: 0 28px 0 10px; }
  .wf-runs-more { display: block; width: 100%; height: 40px; margin-top: -1px; border: 1px solid var(--line); border-radius: 0; background: var(--bg); color: var(--ink-muted); font-size: 13px; }
  .wf-runs-more:hover:not(:disabled) { background: var(--surface); color: var(--ink); }
  .wf-runs-links { display: inline-flex; gap: 14px; margin-left: auto; }
  .wf-runs-links a { font-size: 12.5px; font-weight: 500; color: var(--ink-muted); text-decoration: none; }
  .wf-runs-links a:hover { color: var(--ink); text-decoration: underline; }
  .wf-run-rows { list-style: none; margin: 0; padding: 0; border: 1px solid var(--line); }
  .wf-run-rows > li[hidden] { display: none; }
  .wf-run-rows > li + li { border-top: 1px solid var(--line); }
  .wf-run-row { display: flex; align-items: center; gap: 14px; width: 100%; height: auto; padding: 12px 16px; border: 0; border-radius: 0; background: var(--bg); text-align: left; font: inherit; font-size: 13px; color: var(--ink); cursor: pointer; }
  .wf-run-row:hover:not(:disabled) { background: var(--surface); }
  .wf-run-ico { flex: none; width: 26px; height: 26px; display: grid; place-items: center; border-radius: 50%; background: var(--surface-2); color: var(--ink-muted); }
  .wf-run-ico svg { width: 13px; height: 13px; }
  .is-done .wf-run-ico { background: var(--good-soft); color: var(--good); }
  .is-error .wf-run-ico { background: var(--bad-soft); color: var(--bad); }
  .is-awaiting_approval .wf-run-ico { background: var(--warn-soft); color: var(--warn); }
  .wf-run-main { flex: 1; min-width: 0; display: grid; gap: 2px; }
  .wf-run-top { display: flex; align-items: baseline; gap: 10px; min-width: 0; }
  .wf-run-top strong { font-weight: 600; white-space: nowrap; }
  .wf-run-meta { font-size: 12px; color: var(--ink-faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .wf-run-out { color: var(--ink-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .is-error .wf-run-out { color: var(--bad); }
  .is-awaiting_approval .wf-run-out { color: var(--warn); }
  .wf-run-row .wf-run-evidence { display: flex; gap: 10px; flex-wrap: wrap; }
  .wf-run-in { flex: none; max-width: 220px; font-size: 12px; color: var(--ink-muted); background: var(--surface); border-radius: 7px; padding: 3px 9px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .wf-run-go { flex: none; font-size: 20px; line-height: 1; color: var(--ink-faint); }
  .wf-run-row:hover .wf-run-go { color: var(--ink); }
  @media (max-width: 700px) { .wf-run-in { display: none; } }
  .wf-run-card { display: grid; gap: 6px; padding: 14px 18px; border: 0; border-radius: 0; background: var(--bg); min-width: 0; font-size: 13px; }
  .wf-run-card + .wf-run-card { border-top: 1px solid var(--line); }
  .wf-run-card:hover { background: var(--surface); }
  .wf-run-card.is-failed { box-shadow: inset 3px 0 0 var(--bad); }
  .wf-run-card-head { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; }
  .wf-run-card-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; }
  .wf-run-card-actions .wf-run-trace, .wf-run-card-actions a.wf-link { display: inline-flex; align-items: center; text-decoration: none; box-sizing: border-box; height: 28px; padding: 0 10px; border-radius: 8px; font-size: 12.5px; font-weight: 600; border: 1px solid var(--line); background: var(--bg); color: var(--ink); }
  .wf-run-card-actions .wf-run-trace:hover, .wf-run-card-actions a.wf-link:hover { background: var(--surface); color: var(--ink); }
  .wf-run-version { font-family: var(--font-mono); font-size: 11.5px; font-weight: 700; padding: 1px 7px; border-radius: 999px; background: var(--surface-2); color: var(--ink-muted); }
  .wf-run-card-inputs { color: var(--ink-muted); overflow-wrap: anywhere; }
  .wf-run-card-out { overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .wf-run-card-out.error { color: var(--bad); }
  .wf-trace { display: grid; gap: 20px; min-width: 0; }
  /* A run, over the Activity list. */
  .wf-trace-dialog { width: min(1120px, calc(100vw - 32px)); max-height: calc(100vh - 40px); padding: 0; border: 1px solid var(--line); border-radius: 18px; background: var(--bg); color: var(--ink); box-shadow: 0 24px 60px rgba(0, 0, 0, .25); overflow: auto; }
  .wf-trace-dialog:focus, .wf-trace-dialog:focus-visible { outline: none; }
  .wf-trace-dialog::backdrop { background: rgba(20, 24, 25, .35); backdrop-filter: blur(3px); }
  .wf-trace-dialog .wf-trace { padding: 0 24px 24px; }
  .wf-trace-dialog .wf-trace-bar { position: sticky; top: 0; z-index: 2; margin: 0 -24px; padding: 14px 24px; background: var(--bg); border-bottom: 1px solid var(--line); }
  .wf-trace-dialog .wf-trace > .hint:first-child { padding-top: 24px; }
  .wf-trace-dialog .wf-xt { margin-top: -8px; padding-top: 20px; border-top: 1px solid var(--line); }
  .wf-trace-back { height: 32px; padding: 0 14px; border-radius: 9px; font-size: 13px; }
  /* Add a webhook: three questions on the left, how it works (and its
     secret and name) on the right. */
  dialog.hk-dialog { width: min(1040px, calc(100vw - 32px)); max-height: calc(100vh - 40px); padding: 0; border: 1px solid var(--line); border-radius: 18px; background: var(--bg); color: var(--ink); box-shadow: 0 24px 60px rgba(0, 0, 0, .22); overflow: hidden; }
  dialog.hk-dialog[open] { display: flex; }
  dialog.hk-dialog:focus { outline: none; }
  dialog.hk-dialog::backdrop { background: rgba(20, 24, 25, .35); backdrop-filter: blur(3px); }
  .hk { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; width: 100%; max-height: calc(100vh - 42px); margin: 0; }
  .hk-head { display: flex; align-items: center; gap: 8px; padding: 16px 22px; border-bottom: 1px solid var(--line); }
  .hk-title { margin-right: auto; display: grid; gap: 2px; min-width: 0; }
  .hk-title h2 { margin: 0; font-size: 18px; font-weight: 500; }
  .hk-title p { margin: 0; font-size: 12.5px; color: var(--ink-muted); }
  .hk-head button { height: 34px; padding: 0 14px; border-radius: 9px; font-size: 13px; white-space: nowrap; flex: none; }
  .hk-body { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); overflow: auto; min-height: 0; }
  .hk-main { display: grid; align-content: start; min-width: 0; }
  .hk-step { display: grid; gap: 10px; padding: 18px 22px; }
  .hk-step + .hk-step { border-top: 1px solid var(--line); }
  .hk-step h3 { margin: 0; display: flex; align-items: center; justify-content: flex-start; gap: 10px; font-size: 14.5px; font-weight: 600; }
  .hk-n { width: 22px; height: 22px; flex: none; display: grid; place-items: center; border-radius: 50%; background: var(--primary); color: var(--on-primary); font-size: 12px; font-weight: 600; }
  .hk-opt { font-size: 11.5px; font-weight: 400; color: var(--ink-faint); }
  .hk-hint { margin: 0; font-size: 12.5px; line-height: 1.5; color: var(--ink-muted); }
  .hk-hint code { font-size: 11.5px; }
  .hk-chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .hk-chips button { height: 32px; padding: 0 12px; border-radius: 999px; font-size: 13px; background: var(--bg); border: 1px solid var(--line); color: var(--ink); }
  .hk-chips button:hover:not(:disabled) { background: var(--surface-2); color: var(--ink); }
  .hk-chips button[aria-checked="true"], .hk-chips button[aria-checked="true"]:hover:not(:disabled) { background: var(--primary); border-color: var(--primary); color: var(--on-primary); }
  .hk-field { display: grid; gap: 6px; min-width: 0; }
  .hk-k { font-size: 12.5px; font-weight: 500; color: var(--ink); }
  .hk input, .hk select { width: 100%; box-sizing: border-box; height: 36px; border-radius: 9px; font-size: 13px; }
  .hk-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.6fr); gap: 8px; }
  .hook-custom .hk-row { grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr) minmax(0, 1fr); }
  .hk-map { display: grid; grid-template-columns: auto auto minmax(0, 1fr); gap: 8px 10px; align-items: center; }
  .hk-map code { font-size: 12.5px; padding: 4px 8px; border-radius: 6px; background: var(--surface); justify-self: start; }
  .hk-arrow { color: var(--ink-faint); }
  .hk-whole { margin-top: 4px; }
  .hk-side { display: grid; align-content: start; gap: 16px; padding: 18px 22px; border-left: 1px solid var(--line); background: var(--surface); min-width: 0; }
  .hk-side h3 { margin: 0; font-size: 14.5px; font-weight: 600; }
  .hk-how { margin: 0; padding-left: 20px; display: grid; gap: 8px; font-size: 13px; line-height: 1.5; color: var(--ink); }
  .hk-side .hook-secret { padding-top: 14px; border-top: 1px solid var(--line); }
  .hk-note { padding-top: 14px; border-top: 1px solid var(--line); }
  .hk-foot { padding: 0 22px; }
  .hk-foot:has(.hook-form-result:empty) { display: none; }
  .hk-foot .hook-form-result { display: block; padding: 10px 0; font-size: 13px; color: var(--ink-muted); }
  @media (max-width: 860px) { .hk-body { grid-template-columns: minmax(0, 1fr); } .hk-side { border-left: 0; border-top: 1px solid var(--line); } .hk-row { grid-template-columns: minmax(0, 1fr); } }
  .wf-run-row.is-last { box-shadow: inset 3px 0 0 var(--accent); background: var(--surface); }
  .wf-trace-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; }
  .wf-trace-bar a.wf-link { text-decoration: none; }
  .wf-trace-save-case { height: 30px; padding: 0 12px; border-radius: 8px; font-size: 13px; font-weight: 600; border: 1px solid var(--accent); background: var(--accent-soft); color: var(--accent-ink); }
  .wf-trace-case { display: grid; gap: 8px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); font-size: 13px; }
  .wf-trace-case[hidden] { display: none; }
  .wf-xd { padding: 14px 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }
  .wf-xd-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; }
  .wf-xd-head h3 { margin: 0; font-size: 16px; }
  .wf-xd-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px 16px; margin: 0; }
  .wf-xd-item { display: grid; gap: 2px; min-width: 0; }
  .wf-xd-item dt, .wf-xd-k { font-size: 11px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--ink-faint); }
  .wf-xd-item dd { margin: 0; font-size: 13px; overflow-wrap: anywhere; }
  .wf-xd-item dd a { color: var(--accent-ink); font-weight: 600; text-decoration: none; }
  .wf-xd-error { padding: 8px 12px; border-radius: 8px; background: var(--bad-soft); color: var(--bad); font-size: 13px; overflow-wrap: anywhere; }
  .wf-xd-io { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; }
  .wf-xd-io > div { display: grid; gap: 4px; align-content: start; min-width: 0; }
  .wf-xd-params { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 2px 10px; margin: 0; font-size: 13px; }
  .wf-xd-params dt { font-family: var(--font-mono); font-size: 12px; color: var(--ink-muted); }
  .wf-xd-params dd { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
  .wf-tv-pre { margin: 0; padding: 8px 10px; border-radius: 8px; background: var(--bg); border: 1px solid var(--line); font-family: var(--font-mono); font-size: 12px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 360px; overflow: auto; }
  .wf-tv-block { display: grid; gap: 4px; min-width: 0; }
  .wf-tv-block summary { cursor: pointer; color: var(--accent-ink); font-size: 12.5px; font-weight: 600; }
  .wf-tl-wrap { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 14px; align-items: start; }
  .wf-tl { list-style: none; margin: 0; padding: 0; display: grid; gap: 0; position: relative; }
  .wf-tl::before { content: ""; position: absolute; left: 15px; top: 14px; bottom: 14px; width: 2px; background: var(--line); }
  .wf-tl-step { position: relative; width: 100%; height: auto; display: grid; grid-template-columns: 14px minmax(0, 1fr) auto; grid-template-areas: "dot text time" ". bar bar"; gap: 2px 10px; align-items: start; padding: 8px 10px 8px 9px; border: 1px solid transparent; border-radius: 8px; background: none; text-align: left; font: inherit; font-size: 13px; color: var(--ink); cursor: pointer; }
  .wf-tl-step:hover { background: var(--surface); }
  .wf-tl-step[aria-pressed="true"] { background: var(--accent-soft); border-color: var(--accent); }
  .wf-tl-dot { grid-area: dot; width: 12px; height: 12px; margin-top: 3px; border-radius: 50%; background: var(--bg); border: 2px solid var(--ink-faint); position: relative; z-index: 1; }
  .wf-tl-step.k-model .wf-tl-dot { border-color: var(--accent); }
  .wf-tl-step.k-tool .wf-tl-dot { border-color: var(--good); }
  .wf-tl-step.k-person .wf-tl-dot { border-color: var(--warn); }
  .wf-tl-step.k-start .wf-tl-dot, .wf-tl-step.k-end .wf-tl-dot { background: var(--ink-faint); }
  .wf-tl-step.is-bad .wf-tl-dot { border-color: var(--bad); background: var(--bad); }
  .wf-tl-text { grid-area: text; display: grid; gap: 1px; min-width: 0; }
  .wf-tl-kind { font-size: 10.5px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--ink-faint); }
  .wf-tl-title { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .wf-tl-step.is-bad .wf-tl-title { color: var(--bad); }
  .wf-tl-meta { font-size: 12px; color: var(--ink-muted); }
  .wf-tl-time { grid-area: time; display: grid; justify-items: end; font-family: var(--font-mono); font-size: 11.5px; color: var(--ink-muted); }
  .wf-tl-bar { grid-area: bar; position: relative; height: 4px; border-radius: 2px; background: var(--surface-2); margin-top: 4px; }
  .wf-tl-bar span { position: absolute; top: 0; bottom: 0; border-radius: 2px; background: var(--ink-faint); }
  .wf-tl-step.k-model .wf-tl-bar span { background: var(--accent); }
  .wf-tl-step.k-tool .wf-tl-bar span { background: var(--good); }
  .wf-tl-step.is-bad .wf-tl-bar span { background: var(--bad); }
  .wf-tl-detail { position: sticky; top: 12px; display: grid; gap: 12px; padding: 14px 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); min-width: 0; }
  .wf-tl-detail-head { display: grid; gap: 2px; }
  .wf-tl-detail-head strong { font-size: 14px; overflow-wrap: anywhere; }
  @media (max-width: 860px) { .wf-tl-wrap, .wf-xd-io { grid-template-columns: minmax(0, 1fr); } .wf-tl-detail { position: static; } }
  .wf-versions { display: grid; gap: 10px; font-size: 13px; }
  .wf-version-cards { margin: 0; padding: 0; list-style: none; display: grid; gap: 10px; }
  .wf-version-card { display: grid; gap: 8px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); min-width: 0; }
  .wf-version-card.is-current { border-color: var(--accent); }
  .wf-version-head { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; }
  .wf-version-head strong { font-size: 14px; }
  .wf-version-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-left: auto; }
  .wf-version-actions button { height: 28px; padding: 0 10px; border-radius: 8px; font-size: 12.5px; font-weight: 600; border: 1px solid var(--line); background: var(--bg); color: var(--ink); }
  .wf-version-actions button[aria-pressed="true"] { border-color: var(--accent); background: var(--accent-soft); color: var(--accent-ink); }
  .wf-version-actions .wf-version-restore { border-color: var(--accent); background: var(--accent-soft); color: var(--accent-ink); }
  .wf-version-reason { margin: 0; color: var(--ink-muted); }
  .wf-version-text[hidden], .wf-version-diff[hidden] { display: none; }
  .wf-version-diff { margin: 0; display: grid; gap: 10px; }
  .wf-vd { display: grid; grid-template-columns: 120px minmax(0, 1fr); gap: 10px 16px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); font-size: 13px; line-height: 1.5; }
  .wf-vd-k { font-size: 11px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--ink-faint); padding-top: 2px; }
  .wf-vd-v { display: grid; gap: 4px; min-width: 0; overflow-wrap: anywhere; }
  .wf-vd-v .workflow-steps-text { margin: 0; }
  .wf-vc-summary { margin: 0; padding-left: 18px; display: grid; gap: 2px; font-size: 13px; }
  .wf-vc-part { display: grid; gap: 4px; }
  .wf-vc-part h5 { margin: 0; font-size: 11px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--ink-faint); }
  .wf-vc-body del { color: var(--bad); }
  .wf-vc-body ins { color: var(--good); text-decoration: none; }
  .wf-vc-body > div:not([class]) { padding: 1px 6px; font-family: var(--font-sans, inherit); }
  @media (max-width: 640px) { .wf-vd { grid-template-columns: minmax(0, 1fr); } }
  .wf-version-diff .chg-lines { margin: 0; max-height: 480px; overflow: auto; }
  .chg-same { color: var(--ink-muted); padding: 1px 6px; }
  .chg-gap { color: var(--ink-faint); font-family: var(--font-sans, inherit); font-style: italic; padding: 2px 6px; }
  .wf-cases { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  .wf-case { border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; display: grid; gap: 6px; font-size: 13px; }
  .wf-case summary { cursor: pointer; color: var(--ink-muted); font-size: 12.5px; }
  .wf-link { background: none; border: 0; padding: 0; height: auto; color: var(--accent-ink); font-size: 12.5px; font-weight: 600; cursor: pointer; }
  .wf-link.wf-case-remove { color: var(--bad); }
  .wf-run-evidence { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
  .wf-editor-part { margin: 8px 0 0; font-size: 13px; font-weight: 700; padding-top: 10px; border-top: 1px solid var(--line); }
  .wf-editor-part:first-of-type { border-top: 0; padding-top: 0; }
  .wp-model-row { display: flex; gap: 8px; flex-wrap: wrap; }
  .wf-draft { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin: 0 0 14px; padding: 10px 14px; border: 1px solid var(--warn, #d9a400); border-radius: 10px; background: var(--warn-soft, #fff8e1); font-size: 13.5px; }
  .wf-draft-actions { display: flex; gap: 6px; margin-left: auto; flex-wrap: wrap; }
  .wf-tools .wf-ov-head .wf-tools-choose { margin-left: auto; }
  .wf-tools-all-note { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; padding: 12px 14px; border-radius: 10px; background: var(--warn-soft, #fff8e1); font-size: 13.5px; }
  .wf-tools-groups { display: grid; gap: 8px; }
  .ev-points.is-chance { border-left: 3px solid var(--warn, #d9a400); padding-left: 10px; }
  .ev-change { margin: 0 0 8px; font-size: 13.5px; display: flex; flex-wrap: wrap; gap: 6px; align-items: baseline; }
  .ev-fold { margin: 6px 0; font-size: 13px; }
  .ev-fold > summary { cursor: pointer; color: var(--ink-muted); }
  .ev-fold > summary .hint { margin-left: 6px; font-size: 12px; }
  .ev-fold > .ev-points { margin-top: 6px; }
  .wf-fb-tools-note { margin: 0; padding: 8px 12px; border-radius: 8px; background: var(--warn-soft, #fff8e1); font-size: 13px; }
  .wf-fb-tools-note[hidden] { display: none; }
  .wf-tools-group { display: grid; gap: 10px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); }
  .wf-tool-btn { position: relative; cursor: pointer; color: var(--ink); }
  .wf-tool-btn:hover, .wf-tool-btn[aria-expanded="true"] { border-color: var(--ink-muted); background: var(--surface, var(--bg)); }
  .wf-tool-btn[data-tip]:hover::after { content: attr(data-tip); position: absolute; left: 0; top: calc(100% + 6px); z-index: 5; width: max-content; max-width: 320px; white-space: normal; padding: 7px 10px; border-radius: 8px; background: var(--ink); color: var(--bg); font: 400 12px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; text-align: left; box-shadow: 0 4px 14px rgba(0, 0, 0, .18); pointer-events: none; }
  .wf-tool-btn[aria-expanded="true"]::after { display: none; }
  .wf-tool-info { padding: 10px 12px; border-radius: 8px; background: var(--surface, var(--bg)); border: 1px solid var(--line); font-size: 13px; display: grid; gap: 4px; }
  .wf-tool-info[hidden] { display: none; }
  .wf-tool-info code { font-size: 12.5px; }
  .wf-tools-app, .wf-tp-ghead { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .wf-gi { position: relative; width: 22px; height: 22px; flex: none; border-radius: 6px; border: 1px solid var(--line); background: var(--surface, var(--bg)); color: var(--ink-muted); display: inline-flex; align-items: center; justify-content: center; overflow: hidden; }
  .wf-gi svg { width: 14px; height: 14px; }
  .wf-gi img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: var(--bg); padding: 2px; box-sizing: border-box; }
  .wf-gname { font-size: 13.5px; font-weight: 600; color: var(--ink); }
  .wf-gkind { font-size: 11.5px; color: var(--ink-muted); border: 1px solid var(--line); border-radius: 999px; padding: 0 7px; line-height: 18px; }
  .wf-tools-app .hint { margin-left: auto; }
  .wf-tools-chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .wf-tool { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; font-family: var(--mono, ui-monospace, monospace); padding: 2px 9px; border: 1px solid var(--line); border-radius: 999px; background: var(--bg); }
  .wf-tool-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--good, #2e7d32); flex-shrink: 0; }
  .wf-tool.ask .wf-tool-dot { background: var(--warn, #d9a400); }
  .wf-tool.deny .wf-tool-dot { background: var(--bad, #c0392b); }
  .wf-tools-sum { margin: 8px 0 0; }
  .wf-tools-legend { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center; margin: 6px 0 0; }
  .wf-tools-legend .wf-tool { font-family: inherit; border: 0; padding: 0; background: none; }
  .wf-tp { margin-top: 12px; border: 1px solid var(--line); border-radius: 12px; padding: 12px; display: grid; gap: 10px; background: var(--surface, var(--bg)); }
  .wf-tp[hidden] { display: none; }
  .wf-tp-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .wf-tp-filter { flex: 1 1 200px; max-width: 320px; }
  .wf-tp-list { max-height: 420px; overflow: auto; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); }
  .wf-tp-group + .wf-tp-group { border-top: 1px solid var(--line); }
  .wf-tp-ghead { display: flex; align-items: center; gap: 8px; padding: 6px 12px; font-size: 13px; background: var(--surface-2, var(--surface)); }
  .wf-tp-group.is-open .wf-tp-ghead { position: sticky; top: 0; z-index: 1; border-bottom: 1px solid var(--line); }
  .wf-tp-gtoggle { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; padding: 4px 0; border: 0; background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; }
  .wf-tp-gtoggle .hint { margin-left: auto; white-space: nowrap; }
  .wf-tp-chev { width: 8px; height: 8px; flex: none; border-right: 2px solid var(--ink-muted); border-bottom: 2px solid var(--ink-muted); transform: rotate(-45deg); transition: transform .15s; margin-right: 2px; }
  .wf-tp-gtoggle[aria-expanded="true"] .wf-tp-chev { transform: rotate(45deg); }
  .wf-tp-tool { display: flex; gap: 10px; align-items: flex-start; padding: 7px 12px 7px 28px; font-size: 13px; cursor: pointer; }
  .wf-tp-tool:hover { background: var(--surface); }
  .wf-tp-tool.is-fixed { cursor: default; }
  .wf-tp-tool input { margin-top: 3px; }
  .wf-tp-main { display: grid; gap: 2px; min-width: 0; }
  .wf-tp-name { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; }
  .wf-tp-name .wf-tool { font-family: inherit; border: 0; padding: 0; background: none; font-size: 12px; color: var(--ink-muted); }
  .wf-tp-desc { font-size: 12px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .wf-tp-foot { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; justify-content: space-between; }
  .wf-tp-actions { display: inline-flex; gap: 6px; }
  .wf-todos { margin: 0 0 14px; padding: 10px 14px; border: 1px solid var(--warn, #d9a400); border-radius: 10px; background: var(--warn-soft, #fff8e1); font-size: 13.5px; }
  .wf-todos ul { list-style: none; margin: 6px 0; padding: 0; display: grid; gap: 6px; }
  .wf-todos li { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
  .wf-todos li > span:first-child { flex: 1 1 260px; }
  .wf-todo-actions { display: inline-flex; align-items: center; gap: 10px; }
  .wf-publish { display: grid; gap: 12px; }
  .wf-publish h4 { margin: 4px 0 0; font-size: 13px; }
  .wf-pub-version { margin: 0; }
  .wf-pub-eval { display: grid; gap: 8px; justify-items: start; margin: 4px 0 8px; padding: 10px 12px; border-radius: 8px; font-size: 13px; }
  .wf-pub-eval p { margin: 0; }
  .wf-pub-eval.is-good { background: var(--good-soft); color: var(--good); }
  .wf-pub-eval.is-bad { background: var(--bad-soft); color: var(--bad); }
  .wf-pub-eval.is-warn { background: var(--warn-soft); color: var(--ink); }
  .wf-pub-eval.is-none { background: var(--surface); color: var(--ink-muted); }
  .wf-pub-eval .wf-pub-rule { font-weight: 600; color: var(--ink); }
  .wf-pub-anyway-row { display: flex; align-items: center; gap: 6px; font-weight: 600; color: var(--ink); }
  .wf-pub-anyway-row input { width: auto; margin: 0; }
  .wf-pub-stale { margin: 0; padding: 8px 10px; border-radius: 8px; background: var(--warn-soft, #fff8e1); font-size: 13px; }
  .wf-publish .ed-actions { align-items: center; }
  .wf-publish .ed-actions .hint { margin-right: auto; }
  .workflow-editor-dialog .ed-actions .hint { margin-right: auto; font-size: 12.5px; flex: 1 1 auto; min-width: 0; line-height: 1.4; }
  /* With Save and review there, Save as draft is the plain one. */
  .workflow-editor-dialog .ed-actions .wp-save-draft:not(.primary) { background: var(--bg); border-color: var(--line); color: var(--ink); }
  .workflow-editor-dialog .ed-actions .wp-save-draft:not(.primary):hover:not(:disabled) { background: var(--surface); opacity: 1; }
  .wp-schema { font-family: var(--font-mono); font-size: 12.5px; }
  .wf-schema { display: block; flex-basis: 100%; width: 100%; }
  .wf-schema summary { cursor: pointer; color: var(--ink-muted); font-size: 12.5px; }
  .wf-schema pre { margin: 6px 0 0; padding: 8px 10px; background: var(--surface); border-radius: 8px; font-size: 12px; max-height: 260px; overflow: auto; }
  .wp-model-row input { flex: 1 1 200px; }
  .wp-mono { font-family: var(--font-mono); font-size: 12.5px; }
  @media (max-width: 640px) { .wf-scores { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .wf-row-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding-top: 10px; border-top: 1px solid var(--line); }
  /* Triggers in the pink of .delete-btn, apart from Edit's accent. */
  .wf-page .wf-row-actions .workflow-edit { border-color: var(--primary); background: var(--primary); color: var(--on-primary); }
  .wf-page .wf-row-actions .workflow-edit:hover:not(:disabled) { background: var(--primary); color: var(--on-primary); opacity: 0.88; }
  .wf-row-actions .workflow-triggers-open { border-color: var(--line); background: var(--bg); color: var(--ink); }
  .wf-row-actions .workflow-triggers-open:hover:not(:disabled) { background: var(--surface); color: var(--ink); }
  .wf-row-foot .wf-remove { border-color: var(--bad); background: var(--bad-soft); color: var(--bad); }
  .wf-row-foot .wf-remove:hover:not(:disabled) { background: var(--bad); color: var(--bg); }
  @media (max-width: 760px) {
    .wf-row-head { grid-template-columns: 30px minmax(0, 1fr) auto; row-gap: 6px; }
    .wf-row-starts, .wf-row-last { white-space: normal; }
    .wf-row-starts, .wf-row-last { grid-column: 2 / 3; }
    .wf-row-actions { grid-column: 3; grid-row: 1; }
    .wf-row-body { padding-left: 16px; }
  }
  .wf-empty-state { display: grid; justify-items: start; gap: 8px; padding: 28px; border: 1px dashed var(--line); border-radius: 12px; background: var(--surface); }
  .wf-empty-state p { margin: 0; color: var(--ink-muted); max-width: 60ch; }
  .workflow-section { margin: 0; border-top: 1px solid var(--line); background: none; }
  .workflow-section-title { display: flex; align-items: center; gap: 10px; padding: 12px 20px; color: var(--ink); font-size: 13.5px; font-weight: 600; cursor: pointer; list-style: none; }
  .workflow-section-title:hover { background: var(--surface); }
  .workflow-section-title::-webkit-details-marker { display: none; }
  .workflow-section-title::before { content: ''; width: 7px; height: 7px; border-right: 2px solid var(--ink-muted); border-bottom: 2px solid var(--ink-muted); transform: rotate(-45deg); transition: transform .15s; margin-right: 2px; }
  .workflow-section[open] > .workflow-section-title::before { transform: rotate(45deg); }
  .workflow-section-content { padding: 4px 20px 24px; }
  .workflow-section-meta { margin-left: auto; color: var(--ink-muted); font-size: 12px; font-weight: 500; }
  .wf-card .workflow-steps-text { margin: 0; padding: 12px 14px; border-radius: 8px; background: var(--surface); font-size: 13px; line-height: 1.6; max-height: 320px; overflow: auto; }
  @media (max-width: 640px) {
    .wf-tab-head, .wf-card-head { flex-direction: column; }
    .wf-card-actions { max-width: none; justify-content: flex-start; }
  }
  .workflow-run-entry { padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); display: grid; gap: 8px; }
  .workflow-run-entry-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .workflow-run-time { font-size: 12px; }
  .workflow-run-source { margin-left: auto; font-size: 11px; }
  .workflow-run-entry-label { color: var(--ink-muted); font-size: 10px; font-weight: 650; letter-spacing: .04em; text-transform: uppercase; margin-bottom: 4px; }
  .workflow-run-params { display: flex; flex-wrap: wrap; gap: 5px; }
  .workflow-run-params span { padding: 3px 7px; border-radius: 5px; background: var(--surface); font-size: 11px; overflow-wrap: anywhere; }
  .workflow-option-value { display: inline-flex; align-items: center; padding: 3px 7px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: var(--ink, #1f2937); font-size: 11px; line-height: 1.3; }
  .workflow-run-entry .schedule-result { max-width: none; }
  form.add-source .schedule-when { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 13px; }
  form.add-source .schedule-when label { display: inline; font-size: 13px; }
  form.add-source .schedule-when input[type="radio"] { width: auto; margin: 0; }
  form.add-source .schedule-when input[type="number"] { width: 80px; }
  form.add-source .schedule-when select, form.add-source .schedule-when input[type="datetime-local"] { width: auto; }
  .workflow-card.workflow-focus { box-shadow: 0 0 0 2px var(--accent); transition: box-shadow 0.3s; }
  tr.schedule-focus td { background: var(--accent-soft); transition: background 0.3s; }
  .workflow-run-notify { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer; }
  .workflow-run-notify input { width: auto; margin: 0; }
  .workflow-steps-text { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 13px; margin: 6px 0 0; padding: 8px 10px; border-radius: 6px; background: var(--surface); }
  .workflow-params { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  .workflow-params[hidden] { display: none; }
  .workflow-hooks[hidden] { display: none; }
  .hook-custom[hidden] { display: none; }
  /* The add-webhook dialog: a header, sections that scroll, and a footer
     that stays with the buttons. */
  dialog.le-dialog { width: min(600px, calc(100vw - 24px)); max-width: none; max-height: calc(100vh - 48px); padding: 0; overflow: hidden; border: 1px solid var(--line); border-radius: 14px; background: var(--bg); color: var(--ink); box-shadow: 0 24px 64px rgba(15, 23, 42, .22), 0 2px 8px rgba(15, 23, 42, .08); }
  dialog.le-dialog::backdrop { background: rgba(15, 23, 42, .45); backdrop-filter: blur(2px); }
  .hd { display: flex; flex-direction: column; max-height: calc(100vh - 48px); margin: 0; }
  .hd [hidden] { display: none !important; }
  .hd-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding: 20px 24px 16px; border-bottom: 1px solid var(--line); }
  .hd-head h3 { margin: 0; font-size: 17px; font-weight: 650; letter-spacing: -0.01em; }
  .hd-head p { margin: 4px 0 0; font-size: 13px; line-height: 1.5; color: var(--ink-muted); }
  .hd-close { flex: none; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 8px; background: transparent; color: var(--ink-muted); font-size: 22px; line-height: 1; cursor: pointer; }
  .hd-close:hover:not(:disabled) { background: var(--surface); color: var(--ink); }
  .hd-body { overflow-y: auto; padding: 0 24px; }
  .hd-section { display: grid; gap: 14px; margin: 0; padding: 18px 0; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; background: none; box-shadow: none; }
  .hd-section:last-child { border-bottom: 0; }
  .hd-section h4 { margin: 0; font-size: 11.5px; font-weight: 650; letter-spacing: 0.06em; text-transform: uppercase; color: var(--ink-muted); }
  .hd-field { display: grid; gap: 6px; }
  .hd-label { font-size: 13px; font-weight: 600; color: var(--ink); }
  .hd-optional { font-weight: 400; color: var(--ink-muted); }
  .hd-hint { margin: 0; font-size: 12.5px; line-height: 1.45; color: var(--ink-muted); }
  .hd input:not([type="checkbox"]), .hd select { width: 100%; box-sizing: border-box; height: 38px; padding: 0 12px; font: inherit; font-size: 14px; color: var(--ink); background: var(--bg); border: 1px solid var(--line); border-radius: 8px; transition: border-color .15s, box-shadow .15s; }
  .hd input::placeholder { color: var(--ink-faint); }
  .hd input:focus, .hd select:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
  .hd-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); gap: 8px; }
  .hd-sig { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr); gap: 8px; }
  .hd-map { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 8px 10px; align-items: center; }
  .hd-map code { font-family: var(--font-mono); font-size: 12.5px; padding: 4px 8px; border-radius: 6px; background: var(--surface); }
  .hd-check { display: flex; gap: 10px; align-items: flex-start; padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; cursor: pointer; transition: border-color .15s, background .15s; }
  .hd-check:hover { border-color: var(--accent); }
  .hd-check:has(input:checked) { border-color: var(--accent); background: var(--accent-soft); }
  .hd-check input { width: 16px; height: 16px; margin: 2px 0 0; accent-color: var(--accent); }
  .hd-check strong { display: block; font-size: 13.5px; font-weight: 600; }
  .hd-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 24px; border-top: 1px solid var(--line); background: var(--surface); }
  .hd-foot .hook-form-result { font-size: 13px; color: var(--ink-muted); }
  .hd-actions { display: flex; gap: 8px; margin-left: auto; }
  .hd-actions button { height: 38px; padding: 0 16px; border-radius: 8px; font-weight: 600; }
  /* Edit forms in a dialog (Overview and Advanced). */
  dialog.edit-dialog { width: min(680px, calc(100vw - 24px)); }
  .ed-body { overflow-y: auto; padding: 20px 24px; }
  .ed-body form.add-source { display: grid; gap: 14px; max-width: none; margin: 0; padding: 0; border: 0; border-radius: 0; background: none; box-shadow: none; }
  .ed-body form.add-source label { display: grid; gap: 6px; font-size: 13px; font-weight: 600; color: var(--ink); }
  .ed-body form.add-source label .hint { font-weight: 400; }
  .ed-body input:not([type="checkbox"]):not([type="radio"]), .ed-body select, .ed-body textarea { width: 100%; box-sizing: border-box; font-family: inherit; font-weight: 400; font-size: 14px; color: var(--ink); background: var(--bg); border: 1px solid var(--line); border-radius: 8px; transition: border-color .15s, box-shadow .15s; }
  .ed-body input:not([type="checkbox"]):not([type="radio"]), .ed-body select { height: 38px; padding: 0 12px; }
  .ed-body input, .ed-body select, .ed-body textarea { font-weight: 400; }
  .ed-body .body-field { display: grid; gap: 6px; font-size: 13px; font-weight: 600; color: var(--ink); }
  .ed-body .body-field .hint { font-weight: 400; }
  .ed-body textarea { padding: 10px 12px; line-height: 1.5; min-height: 140px; }
  .ed-body textarea.ed-tall { min-height: min(55vh, 520px); font-family: var(--font-mono); font-size: 13px; }
  .ed-body input:focus, .ed-body select:focus, .ed-body textarea:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
  .ed-actions { position: sticky; bottom: -20px; z-index: 1; display: flex; justify-content: flex-end; gap: 8px; margin: 6px -24px -20px; padding: 14px 24px; border-top: 1px solid var(--line); background: var(--surface); }
  .ed-actions button { height: 38px; padding: 0 16px; border-radius: 8px; font-weight: 600; flex: none; white-space: nowrap; }
  .edit-dialog [data-dialog-cancel] { display: inline-block !important; }
  dialog.workflow-editor-dialog { width: min(760px, calc(100vw - 24px)); }
  /* The workflow editor: a head with its buttons, the instructions on the
     left, inputs and more options on the right. */
  dialog.wfe-dialog { width: min(1180px, calc(100vw - 32px)); max-height: calc(100vh - 40px); padding: 0; border: 1px solid var(--line); border-radius: 18px; background: var(--bg); color: var(--ink); box-shadow: 0 24px 60px rgba(0, 0, 0, .22); overflow: hidden; }
  dialog.wfe-dialog[open] { display: flex; }
  dialog.wfe-dialog::backdrop { background: rgba(20, 24, 25, .35); backdrop-filter: blur(3px); }
  .wfe { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; width: 100%; max-height: calc(100vh - 42px); margin: 0; }
  .wfe-head { display: flex; align-items: center; gap: 8px; padding: 16px 22px; border-bottom: 1px solid var(--line); }
  .wfe-title { margin-right: auto; display: flex; align-items: baseline; gap: 12px; min-width: 0; }
  .wfe-title h2 { margin: 0; font-size: 18px; font-weight: 500; }
  .wfe-id { font-size: 12px; color: var(--ink-faint); }
  .wfe-id code { font-size: 11.5px; }
  .wfe-head button { height: 34px; padding: 0 14px; border-radius: 9px; font-size: 13px; white-space: nowrap; }
  .wfe-head .wp-save-draft:not(.primary) { background: var(--bg); border-color: var(--line); color: var(--ink); }
  /* A submit button's hover is the dark primary one; this one stays light. */
  .wfe-head .wp-save-draft:not(.primary):hover:not(:disabled) { background: var(--surface-2); border-color: var(--line); color: var(--ink); }
  .wfe-body { display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr); overflow: auto; min-height: 0; }
  .wfe-main, .wfe-side { display: grid; align-content: start; gap: 18px; padding: 20px 22px; min-width: 0; }
  .wfe-side { border-left: 1px solid var(--line); background: var(--surface); }
  .wfe-field { display: grid; gap: 6px; min-width: 0; }
  .wfe-k { font-size: 13.5px; font-weight: 600; color: var(--ink); }
  .wfe-opt { font-size: 11.5px; font-weight: 400; color: var(--ink-faint); margin-left: 4px; }
  .wfe-hint { font-size: 12px; line-height: 1.45; color: var(--ink-muted); font-weight: 400; }
  .wfe-row { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
  .wfe-row .wp-preview { margin-left: auto; height: 28px; padding: 0 12px; border-radius: 8px; font-size: 12.5px; }
  .wfe input:not([type="checkbox"]), .wfe select, .wfe textarea { width: 100%; box-sizing: border-box; border-radius: 9px; font-size: 13.5px; }
  .wfe input:not([type="checkbox"]), .wfe select { height: 36px; }
  .wfe input[name="title"] { height: 40px; font-size: 16px; font-weight: 500; }
  .wfe #wpInstructions { min-height: 320px; font-family: var(--font-mono); font-size: 13px; line-height: 1.6; resize: vertical; }
  form.wfe .wp-sections { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; }
  .wfe .wp-sections .wp-section { height: 28px; padding: 0 10px; border-radius: 999px; font-size: 12px; }
  .wfe .wp-preview, .wfe .wp-sections .wp-section { background: var(--bg); border: 1px solid var(--line); color: var(--ink); }
  .wfe .wp-preview:hover:not(:disabled), .wfe .wp-sections .wp-section:hover:not(:disabled) { background: var(--surface-2); border-color: var(--line); color: var(--ink); }
  .wfe .wp-preview-box { border: 1px solid var(--line); border-radius: 9px; padding: 10px 12px; background: var(--surface); }
  .wfe .wp-preview-text { margin: 6px 0 0; white-space: pre-wrap; font-size: 12px; max-height: 260px; overflow: auto; }
  .wfe .workflow-param-rows { display: grid; gap: 10px; }
  .wfe .workflow-param-row { display: grid; gap: 6px; padding: 12px; border: 1px solid var(--line); border-radius: 11px; background: var(--bg); }
  .wfe .wp-line { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .wfe .wp-line .wp-name { flex: 1; min-width: 0; font-family: var(--font-mono); font-size: 13px; }
  .wfe .wp-line .wp-type { flex: 0 0 120px; }
  .wfe .wp-remove { flex: none; width: 30px; height: 30px; padding: 0; border: 0; background: none; color: var(--ink-faint); font-size: 18px; line-height: 1; border-radius: 8px; }
  .wfe .wp-remove:hover:not(:disabled) { background: var(--bad-soft); color: var(--bad); }
  .wfe .wp-line-foot { justify-content: space-between; align-items: flex-start; flex-wrap: wrap; }
  .wfe .wp-req { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; }
  .wfe .wp-more summary { cursor: pointer; font-size: 12px; color: var(--ink-muted); }
  .wfe .wp-more[open] { flex-basis: 100%; }
  .wfe .wp-limits { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 6px; padding-left: 0; }
  .wfe .wp-desc { min-width: 0; }
  .wfe .wp-add { justify-self: start; height: 32px; padding: 0 12px; border-radius: 8px; font-size: 12.5px; }
  .wfe-more { border-top: 1px solid var(--line); padding-top: 14px; }
  .wfe-more > summary { cursor: pointer; font-size: 13.5px; font-weight: 600; }
  .wfe-more > summary .wfe-hint { font-weight: 400; margin-left: 4px; }
  .wfe-more > .wfe-field { margin-top: 16px; }
  .wfe-foot { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; padding: 12px 22px; border-top: 1px solid var(--line); }
  .wfe-foot .wp-note-field { display: flex; align-items: center; gap: 10px; flex: 1 1 360px; }
  .wfe-foot .wp-note-field[hidden] { display: none; }
  .wfe-foot .wp-note-field .wfe-k { white-space: nowrap; font-size: 12.5px; }
  .wfe-foot .wp-note-field input { height: 32px; }
  .wfe-foot .wp-save-hint { flex: 1 1 260px; }
  .wfe-foot .workflow-editor-result:empty { display: none; }
  @media (max-width: 860px) { .wfe-body { grid-template-columns: minmax(0, 1fr); } .wfe-side { border-left: 0; border-top: 1px solid var(--line); } }
  .ed-body .workflow-param-row input:not([type="checkbox"]) { width: auto; }
  .ed-body .workflow-param-row select.wp-type { width: auto; flex: 0 0 140px; }
  .ed-body .workflow-param-row .wp-limits { padding-left: 176px; }
  .ed-body .workflow-param-row .wp-name { flex: 0 0 170px; font-family: var(--font-mono); font-size: 13px; }
  .ed-body .workflow-param-row .wp-desc { flex: 1 1 200px; }
  .ed-body .workflow-param-row label { display: flex; align-items: center; gap: 6px; font-weight: 400; }
  .ed-body .workflow-editor-form textarea[name="instructions"] { min-height: min(45vh, 420px); font-family: var(--font-mono); font-size: 13px; }
  .edit-dialog .hd-head h3 { margin: 0; font-size: 17px; font-weight: 650; letter-spacing: -0.01em; }
  @media (max-width: 520px) {
    .hd-row, .hd-sig, .hd-map { grid-template-columns: minmax(0, 1fr); }
    .ed-body { padding: 16px; }
    .ed-actions { bottom: -16px; margin: 6px -16px -16px; padding: 12px 16px; }
    .hd-head, .hd-foot { padding-left: 16px; padding-right: 16px; }
    .hd-body { padding: 0 16px; }
  }
  .workflow-hook { border-top: 1px solid var(--line); padding: 8px 0; }
  .hook-url { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; margin: 6px 0; border-radius: 6px; background: var(--surface); font-size: 13px; }
  .hook-url input { font-family: var(--font-mono); font-size: 12.5px; }
  .hook-steps { margin: 6px 0; padding-left: 20px; display: grid; gap: 8px; font-size: 13px; }
  .hook-steps .hook-url { margin: 4px 0 0; }
  .workflow-param-rows { display: flex; flex-direction: column; gap: 6px; margin: 6px 0; }
  ${WORKFLOW_SECTIONS_CSS}
  .workflow-editor-form .wp-sections { margin-top: -4px; }
  .wp-instructions-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
  .wp-instructions-head label { flex: 1 1 260px; }
  .wp-long-note { margin: -6px 0 0; }
  .wp-preview-text { max-height: 50vh; overflow: auto; white-space: pre-wrap; word-break: break-word; margin: 4px 0 0; padding: 10px 12px; border-radius: 6px; background: var(--surface); font-family: var(--font-mono); font-size: 12.5px; }
  .workflow-param-row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .workflow-param-row .wp-name { width: 160px; font-family: var(--font-mono); }
  .workflow-param-row .wp-desc { flex: 1; min-width: 200px; }
  .workflow-param-row select.wp-type { width: auto; flex: 0 0 140px; }
  .workflow-param-row .wp-limits { display: flex; gap: 6px; flex-basis: 100%; padding-left: 166px; }
  .workflow-param-row .wp-limits input { flex: 1; min-width: 140px; font-size: 12.5px; }
  .workflow-params select, .workflow-params input[type="number"], .workflow-params input[type="date"] { font: inherit; }
  .workflow-param { display: flex; flex-direction: column; gap: 3px; flex: 1 1 220px; font-size: 12px; min-width: 180px; }
  .workflow-param-k { display: flex; align-items: baseline; gap: 6px; }
  .workflow-param-k .hint { font-size: 11px; }
  .workflow-param textarea { width: 100%; box-sizing: border-box; resize: none; overflow-y: hidden; max-height: 18em; font: inherit; font-size: 13px; line-height: 1.45; }
  .advanced-part { font-size: 17px; font-weight: 600; margin: 28px 0 12px; padding-top: 16px; border-top: 1px solid var(--line); }
  .advanced-part#advanced-tools { margin-top: 0; padding-top: 0; border-top: 0; }
  .approvals-nudge { border: 1px solid var(--warn); background: var(--warn-soft); color: var(--ink); border-radius: var(--radius); padding: 12px 14px; margin-bottom: 24px; font-size: 13px; }
  /* Permissions: Allow / Ask me / Never, switched in place and saved at once. */
  .decision-switch { display: inline-flex; gap: 4px; flex-wrap: nowrap; }
  .actauth-rules td:nth-child(3) { white-space: nowrap; width: 1%; }
  .actauth-rules-full td:nth-child(3) { white-space: normal; width: auto; }
  .actauth-rules-full td:nth-child(5), .actauth-rules-full td:nth-child(6) { white-space: nowrap; width: 1%; }
  .actauth-rules td code { overflow-wrap: anywhere; }
  .decision-switch button { min-width: 64px; padding: 5px 10px; white-space: nowrap; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); color: var(--ink); font-size: 12.5px; font-weight: 600; cursor: pointer; }
  .decision-switch button:hover { border-color: var(--ink-faint); }
  .decision-switch button[aria-pressed="true"] { font-weight: 600; }
  .decision-switch button[aria-pressed="true"][data-decision="allow"] { background: var(--good-soft); border-color: transparent; color: var(--good); }
  .decision-switch button[aria-pressed="true"][data-decision="ask"] { background: var(--warn-soft); border-color: transparent; color: var(--warn); }
  .decision-switch button[aria-pressed="true"][data-decision="deny"] { background: var(--bad-soft); border-color: transparent; color: var(--bad); }
  .decision-switch.is-saving button { cursor: progress; opacity: 0.7; }
  /* Messaging: one section per app; the primary one is outlined. */
  .msg-conn-title { display: inline-flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; }
  .msg-conn-bot { font-weight: 500; font-size: 12.5px; color: var(--ink-muted); font-family: var(--font-mono); }
  .le-channel-icon { width: 18px; height: 18px; flex: none; }
  .env-desc { max-width: 340px; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  /* Environment: a row per setting, its project-wide and agent values. */
  .ev-group { margin: 0 0 24px; }
  .ev-row { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) minmax(0, 1fr); gap: 20px; padding: 16px 18px; align-items: start; }
  .ev-row + .ev-row { border-top: 1px solid var(--line); }
  .ev-name { display: grid; gap: 4px; min-width: 0; }
  .ev-name-k { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
  .ev-name-k code { font-size: 12.5px; font-weight: 600; background: none; padding: 0; overflow-wrap: anywhere; }
  .ev-desc { margin: 0; font-size: 12.5px; line-height: 1.5; color: var(--ink-muted); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .ev-meta { font-size: 11.5px; color: var(--ink-faint); }
  .ev-slot { display: grid; gap: 6px; min-width: 0; }
  .ev-slot-k { font-size: 11.5px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--ink-faint); }
  .ev-slot form.add-source.env-inline { max-width: none; }
  .ev-slot form.add-source.env-inline input, .ev-slot form.add-source.env-inline select { height: 32px; border-radius: 8px; }
  .ev-slot form.add-source.env-inline button { height: 32px; border-radius: 8px; padding: 0 12px; }
  .ev-slot form.add-source.env-inline button[type="submit"] { background: var(--bg); border-color: var(--line); color: var(--ink); }
  .ev-slot form.add-source.env-inline button[type="submit"]:hover:not(:disabled) { background: var(--surface); }
  @media (max-width: 860px) { .ev-row { grid-template-columns: minmax(0, 1fr); } }
  form.add-source.env-inline { border: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; max-width: 320px; }
  form.add-source.env-inline input, form.add-source.env-inline select { flex: 1 1 140px; width: auto; min-width: 0; }
  form.add-source.env-inline textarea { flex: 1 1 100%; }
  form.add-source.env-inline button { padding: 4px 10px; }
  .tab-panel .le-table-wrap table { border: 0; border-radius: 0; }
  /* Overview, in the other pages' style: a big title with the agent's
     instructions and the mascot, its parts in a hairline grid of cards,
     then its settings in another. */
  .ov-hero { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; padding: 36px 22px 28px; border: 1px solid var(--line); border-bottom: 0; }
  .ov-hero .le-mascot { flex: none; margin-bottom: -6px; filter: drop-shadow(0 8px 10px rgba(0, 0, 0, .12)); }
  .ov-hero-text { display: grid; gap: 10px; min-width: 0; }
  .ov-hero-title { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .ov-hero-title h2 { margin: 0; min-width: 0; overflow-wrap: anywhere; }
  .ov-hero-sub { margin: 0; font-size: 15px; line-height: 1.5; color: var(--ink-muted); max-width: 72ch; white-space: pre-wrap; }
  .ov-cards.le-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .ov-settings { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ov-settings > section { margin: 0; padding: 20px 22px; background: var(--bg); min-width: 0; }
  .ov-settings > section.ov-wide { grid-column: 1 / -1; }
  .ov-settings pre { margin: 0; }
  @media (max-width: 1100px) { .ov-cards.le-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-width: 860px) { .ov-hero { padding: 24px 22px 20px; } .ov-hero .le-mascot { display: none; } .ov-settings, .ov-cards.le-grid { grid-template-columns: minmax(0, 1fr); } }
  section { margin-bottom: 28px; }
  section h3 {
    font-size: 15px;
    font-weight: 600;
    color: var(--ink);
    margin: 0 0 10px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  section > table, .tab-panel table { border: 1px solid var(--line); border-radius: var(--radius); border-collapse: separate; border-spacing: 0; overflow: hidden; }
  .hint-btn {
    font-size: 11px;
    text-transform: none;
    letter-spacing: normal;
    padding: 2px 8px;
  }
  .admin-subsection {
    margin-top: 14px;
    padding-top: 14px;
    border-top: 1px dashed var(--line);
  }
  .admin-subsection h4 {
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--ink-muted);
    margin: 0 0 8px;
  }
  pre {
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: 6px;
    padding: 10px 12px;
    font-size: 12px;
    white-space: pre-wrap;
    word-break: break-word;
    margin: 0;
  }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td {
    text-align: left;
    padding: 6px 8px;
    border-bottom: 1px solid var(--line);
    vertical-align: top;
  }
  th { color: var(--ink-muted); font-weight: 600; }
  .decision-allow { color: var(--good); }
  .decision-ask { color: var(--warn); }
  .decision-deny { color: var(--bad); }
  .kv { display: grid; grid-template-columns: max-content 1fr; gap: 4px 16px; font-size: 13px; }
  .kv dt { color: var(--ink-muted); }
  .kv dd .hint { margin-left: 6px; }
  .kv dd { margin: 0; }
  .error { color: var(--bad); font-size: 13px; }
  .hint { font-size: 11px; color: var(--ink-muted); }
  #playgroundLink { font-size: 12px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; font-weight: normal; text-decoration: none; margin-left: 8px; }
  .source {
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 12px 14px;
    margin-bottom: 10px;
  }
  .source-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .source-head h4 { margin: 0; font-size: 14px; font-family: ui-monospace, monospace; }
  .status-ok { color: var(--good); }
  .status-error { color: var(--bad); }
  .tool-list { margin: 8px 0 0; padding-left: 0; font-size: 12px; }
  .tool-list li {
    margin-bottom: 2px;
    display: flex;
    align-items: baseline;
    gap: 8px;
  }
  .delete-btn {
    flex-shrink: 0;
    font-size: 12px;
    color: var(--bad);
    background: var(--bad-soft);
    border-color: var(--bad);
  }
  .delete-btn:hover { background: var(--bad-soft); }
  .agent-delete { display: grid; gap: 12px; max-width: 720px; padding: 20px 22px; border: 1px solid var(--bad-soft); background: color-mix(in srgb, var(--bad-soft) 35%, var(--bg)); }
  .agent-delete-row input { height: 34px; border-radius: 8px; }
  .agent-delete .delete-btn { height: 34px; border-radius: 8px; padding: 0 14px; }
  /* Advanced: a jump bar to its parts; Composio's tools as a list. */
  .adv-nav { margin: 0 0 28px; }
  .advanced-part { scroll-margin-top: 16px; }
  /* A tab's second part (Apps' keys, Settings' Advanced): set apart from the first. */
  .tab-panel.tab-part { margin-top: 36px; padding-top: 28px; border-top: 1px solid var(--line); }
  .tab-panel.tab-part::before { display: block; margin: 0 0 12px; font-size: 20px; font-weight: 600; letter-spacing: -0.01em; color: var(--ink); }
  /* Overview's workflows: part of one column with its intro. */
  .tab-panel.tab-part[data-tab-panel="workflows"] { margin-top: 0; padding: 20px 22px 22px; border: 1px solid var(--line); border-top: 0; }
  .tab-panel.tab-part[data-tab-panel="workflows"]::before { content: "Workflows"; font-size: 15px; margin-bottom: 8px; }
  .tab-panel.tab-part[data-tab-panel="workflows"] #workflowsSection { margin-bottom: 0; }
  .tab-panel.tab-part[data-tab-panel="env"]::before { content: "Keys"; }
  .tab-panel.tab-part[data-tab-panel="advanced"]::before { content: "Advanced"; }
  [data-tab-panel="advanced"] .tool-list { list-style: none; margin: 10px 0 0; border: 1px solid var(--line); }
  [data-tab-panel="advanced"] .tool-list li { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding: 10px 14px; margin: 0; border: 0; border-radius: 0; background: none; }
  [data-tab-panel="advanced"] .tool-list li + li { border-top: 1px solid var(--line); }
  [data-tab-panel="advanced"] .tool-list .tool-picker-label { font-size: 12.5px; line-height: 1.5; color: var(--ink-muted); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  [data-tab-panel="advanced"] .tool-list .tool-picker-label code { color: var(--ink); font-weight: 600; background: none; padding: 0; }
  [data-tab-panel="advanced"] .tool-list .delete-btn, [data-tab-panel="advanced"] .source .delete-btn { flex: none; height: 28px; padding: 0 10px; border-radius: 7px; background: var(--bg); border-color: var(--line); color: var(--bad); font-size: 12px; }
  [data-tab-panel="advanced"] .tool-list .delete-btn:hover:not(:disabled) { background: var(--bad-soft); border-color: var(--bad-soft); }
  .agent-delete-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 13px; }
  .agent-delete-row input { width: 220px; max-width: 100%; }
  .agent-delete .delete-btn:disabled { opacity: .5; cursor: not-allowed; }
  /* Explicit rather than relying on inherited font-size: .edit-rule-btn
     sits inside a 12px table, but .edit-skill-btn sits in .source-head
     (no font-size of its own, so it'd otherwise inherit the page's
     larger default) — without this the two Edit buttons render at
     visibly different sizes despite being the same component. */
  .edit-rule-btn, .edit-skill-btn { font-size: 12px; }
  /* Sits inside a section h3, which is uppercase/letter-spaced for its
     own heading text — without resetting both here, the button's own
     label ("Edit") would inherit that and render as "EDIT" with the
     heading's wide letter-spacing, not a normal-looking button. */
  .edit-btn { font-size: 11px; text-transform: none; letter-spacing: normal; margin-left: 6px; }
  /* Flex items default to min-width: auto, which means a long,
     unbreakable token (a slug like GITHUB_LIST_REPOSITORIES_FOR_THE_
     AUTHENTICATED_USER has no spaces for the browser to wrap at) simply
     doesn't shrink to fit — it overflows the row, and the row's
     ancestor forms, instead of wrapping. min-width: 0 lets it actually
     shrink to the available space; overflow-wrap lets it break mid-word
     once there's nowhere left to wrap normally. */
  .tool-picker-label { flex: 1; min-width: 0; overflow-wrap: break-word; }
  form.add-source {
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 14px;
    display: grid;
    gap: 10px;
    max-width: 480px;
  }
  form.add-source label { font-size: 12px; display: flex; flex-direction: column; gap: 4px; }
  form.add-source label[hidden] { display: none; }
  .schedule-notify { display: flex; align-items: center; gap: 6px; margin-top: 4px; font-size: 12px; cursor: pointer; }
  .schedule-notify input { width: auto; margin: 0; }
  form.add-source input, form.add-source select, form.add-source textarea { width: 100%; }
  form.add-source textarea { font-family: ui-monospace, monospace; min-height: 60px; }
  /* Overrides form.add-source's shared max-width/textarea defaults for
     the skill editor specifically — id selectors beat the class-level
     rules above without needing to touch what every other add-source
     form (gateway tools, actauth rules) looks like. A skill's
     description/body are real prose/markdown, not the short one-liners
     the shared 480px/60px defaults were sized for. */
  #skillForm { max-width: 720px; }
  #skillDescInput { font-family: inherit; min-height: 48px; resize: vertical; }
  #skillBodyInput { min-height: 280px; resize: vertical; }
  /* Same "field label" look form.add-source label gets, reproduced on a
     <div> instead of a <label> — a <label> wrapping the Write/Preview
     toggle buttons would make clicking them also fire the label's own
     default click-forwarding behavior, aimed at whatever form control
     the label wraps first (the textarea), which isn't what a toggle
     button click should do. */
  .body-field { font-size: 12px; display: flex; flex-direction: column; gap: 4px; }
  .body-field-head { display: flex; align-items: center; justify-content: space-between; }
  .md-toggle { display: flex; gap: 4px; }
  .md-toggle-btn { padding: 2px 8px; font-size: 11px; background: transparent; }
  .md-toggle-btn.active { background: var(--surface-2); font-weight: 600; }
  .markdown-body {
    border: 1px solid var(--line);
    border-radius: 6px;
    padding: 10px 14px;
    min-height: 280px;
    max-height: 480px;
    overflow-y: auto;
  }
  .markdown-body h1, .markdown-body h2 {
    border-bottom: 1px solid var(--line);
    padding-bottom: 4px;
  }
  .markdown-body pre {
    background: var(--surface);
    padding: 10px 12px;
    border-radius: 6px;
    overflow-x: auto;
  }
  .markdown-body code {
    background: var(--line);
    padding: 1px 5px;
    border-radius: 4px;
    font-family: ui-monospace, monospace;
    font-size: 12px;
  }
  .markdown-body pre code { background: none; padding: 0; }
  .tool-picker-controls {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 4px 0;
  }
  .tool-picker-controls button { font-size: 11px; padding: 3px 8px; }
  .tool-picker-list {
    max-height: 240px;
    overflow-y: auto;
    border: 1px solid var(--line);
    border-radius: 6px;
    padding: 6px 8px;
  }
  /* "form.add-source label { flex-direction: column; }" above is meant
     for the form's own top-level fields (Provider/App/Name/...), each a
     <label> wrapping a heading over its input — but .tool-picker-item is
     also a <label> inside that same form, so that rule matches it too,
     and (higher specificity: form+class+label vs. just one class here)
     wins over flex-direction on this rule alone, stacking the checkbox
     under the text instead of beside it. "label.tool-picker-item" adds
     the element back in to match that specificity and override it. */
  form.add-source label.tool-picker-item {
    display: flex;
    flex-direction: row;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    padding: 5px 2px;
    font-size: 12px;
    border-bottom: 1px solid var(--line);
  }
  .tool-picker-item:last-child { border-bottom: none; }
  /* Higher specificity than "form.add-source input { width: 100%; }" —
     without this, that rule wins (one more element in its selector) and
     stretches the checkbox to the full row width, which visually
     overlaps the description text under it instead of sitting beside it. */
  form.add-source input[type="checkbox"] { width: auto; flex-shrink: 0; margin-top: 2px; }
  /* Same column-stacking issue as .tool-picker-item above: .http-tool-
     inline-label (the "required" / "send as JSON body" checkboxes in the
     HTTP tool builder) is a <label> too, so "form.add-source label" wins
     on specificity alone and stacks the checkbox above its own text
     instead of beside it — this rule needs to match "label" too to win. */
  form.add-source label.http-tool-inline-label {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 6px;
  }
  form.add-source label.http-tool-inline-label[hidden] { display: none; }
  /* These three are plain <div>s of sibling inputs/selects/buttons, not
     <label>s, so none of the rules above touch them — without an explicit
     row layout they just wrap at the browser's default inline spacing,
     which reads as everything jammed together with no breathing room.
     form.add-source itself caps at max-width: 480px (see above), which
     isn't wide enough to hold a field row's 5 items (name/type/
     description/required/delete) on one line at a readable width, so
     this wraps rather than forcing a single cramped line — each item
     gets a min-width so text inputs wrap onto their own line instead of
     shrinking to an unreadable sliver. */
  .http-tool-field-row, .http-tool-header-row, .http-tool-method-url {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
  }
  /* Same "form.add-source input { width: 100% }" override as the checkbox
     fix above — each field here sits beside its siblings in a row, not
     stacked full-width above them. */
  .http-tool-field-row input[type="text"],
  .http-tool-field-row select,
  .http-tool-header-row input[type="text"],
  .http-tool-method-url input[type="text"],
  .http-tool-method-url select {
    width: auto;
  }
  .http-tool-field-row .http-tool-field-name { flex: 1 1 100px; min-width: 100px; }
  .http-tool-field-row .http-tool-field-type { flex: 0 0 auto; }
  .http-tool-field-row .http-tool-field-description { flex: 2 1 140px; min-width: 140px; }
  .http-tool-field-row .http-tool-inline-label { flex: 0 0 auto; white-space: nowrap; }
  .http-tool-header-row .http-tool-header-key { flex: 1 1 100px; min-width: 100px; }
  .http-tool-header-row .http-tool-header-value { flex: 2 1 140px; min-width: 140px; }
  .http-tool-method-url select { flex: 0 0 auto; }
  .http-tool-method-url input[type="text"] { flex: 1 1 160px; min-width: 160px; }
  .http-tool-field-row .http-tool-remove-row,
  .http-tool-header-row .http-tool-remove-row {
    flex: 0 0 auto;
    margin-left: auto;
  }
  /* Taller than .hint-btn's own 2px 8px default (shared with the Gateway
     Tools "Refresh" button, which sits inline in an <h3> and shouldn't
     grow) — these two sit on their own line below the field/header rows,
     so there's no header-row height to match. */
  #httpToolAddFieldBtn, #httpToolAddHeaderBtn {
    padding: 6px 12px;
  }
  .app-pick { border: 1px solid var(--line); border-radius: var(--radius); padding: 10px 12px; margin: 6px 0 12px; display: grid; gap: 8px; background: var(--surface); }
  .app-pick-bar { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .app-pick-bar input[type=search] { font: inherit; font-size: 12px; padding: 5px 7px; max-width: 240px; }
  .app-pick-list { display: grid; gap: 2px; max-height: 380px; overflow: auto; border: 1px solid var(--line); border-radius: var(--radius); padding: 4px; background: var(--bg); }
  .app-pick-tool { display: flex; gap: 8px; align-items: flex-start; padding: 5px 6px; border-radius: 6px; font-size: 12.5px; }
  .app-pick-tool:hover { background: var(--surface); }
  .app-pick-tool input { margin-top: 3px; }
  .app-pick-tool code { overflow-wrap: anywhere; }
  .app-pick-tool select { font: inherit; font-size: 11.5px; padding: 1px 4px; }
  .app-pick-desc { display: block; }

  /* ---------- the new style, across the tabs ----------
     Headings in the big, light type; boxes square, and side by side or
     one under another they share their lines; the teal-tinted buttons
     plain, as on the other pages. */
  .tab-panel:not([data-tab-panel="overview"]) section h3 { font-size: 20px; font-weight: 400; letter-spacing: -0.01em; }
  .advanced-part { font-size: 22px; font-weight: 400; letter-spacing: -0.02em; }
  /* Side by side: a hairline grid. */
  .wf-fb-stat strong, .wf-fb-stat b { font-weight: 400; }
  /* One under another: rows sharing their lines. */
  .wf-fb-list, .wf-version-cards { gap: 0; border: 1px solid var(--line); }
  .wf-fb-item, .wf-version-card { border: 0; border-radius: 0; }
  .wf-fb-item + .wf-fb-item, .wf-version-card + .wf-version-card { border-top: 1px solid var(--line); }
  .wf-fb-item, .wf-version-card { padding: 14px 18px; }
  .wf-version-card { background: var(--bg); }
  .wf-version-card.is-current { box-shadow: inset 3px 0 0 var(--accent); }
  .wf-version-cards { list-style: none; margin: 0; padding: 0; display: grid; }
  /* Boxes on their own: square. */
  .wf-cb, .wf-fb-improve, .approvals-nudge, .le-table-wrap, .source, .workflow-steps-text, .wf-run-lines, .wf-cand-list, .tab-panel form.add-source, .tab-panel table { border-radius: 0; }
  /* Plain buttons, as on the other pages. */
  .wf-evals-bar button { border-color: var(--line); background: var(--bg); color: var(--ink); }
  .wf-evals-bar button:hover:not(:disabled) { background: var(--surface); color: var(--ink); }

  /* The Schedules tab: + Add schedule, and its dialog, like Create
     schedule on the Schedules page. */
  .sched-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; margin-bottom: 24px; }
  .sched-top .le-btn-dark { flex: none; }
  .sched-dialog { width: min(920px, calc(100vw - 32px)); max-height: calc(100vh - 48px); padding: 0; border: 1px solid var(--line); border-radius: 18px; background: var(--bg); color: var(--ink); box-shadow: 0 24px 60px rgba(0, 0, 0, .22); overflow: hidden; }
  .sched-dialog::backdrop { background: rgba(20, 24, 25, .35); backdrop-filter: blur(3px); }
  .sched-dialog form { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; max-height: calc(100vh - 50px); margin: 0; }
  .sched-dlg-head { display: flex; align-items: center; gap: 8px; padding: 16px 22px; border-bottom: 1px solid var(--line); }
  .sched-dlg-head h2 { margin: 0 auto 0 0; font-size: 18px; font-weight: 500; }
  .sched-dlg-head button { height: 34px; padding: 0 14px; border-radius: 9px; font-size: 13px; }
  .sched-dlg-body { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); overflow: auto; }
  .sched-dlg-col { display: grid; align-content: start; }
  .sched-dlg-col + .sched-dlg-col { border-left: 1px solid var(--line); background: var(--surface); }
  .sched-field { display: grid; gap: 9px; padding: 16px 22px; border-bottom: 1px solid var(--line); font-size: 13px; }
  .sched-field[hidden] { display: none; }
  .sched-field-k { font-size: 14px; font-weight: 500; color: var(--ink); }
  .sched-field textarea { min-height: 90px; border-radius: 9px; }
  .sched-field input:not([type="radio"]):not([type="checkbox"]), .sched-field select { height: 36px; border-radius: 9px; }
  .sched-field .le-seg { display: flex; }
  .sched-field .le-seg button { flex: 1; justify-content: center; }
  .sched-field .le-seg[hidden], .sched-row[hidden], .sched-field select[hidden] { display: none; }
  .sched-row { display: flex; gap: 8px; }
  .sched-message { display: grid; gap: 6px; }
  .sched-message[hidden] { display: none; }
  .sched-row > * { flex: 1; min-width: 0; }
  .sched-switch-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .sched-dlg-foot { padding: 12px 22px; border-top: 1px solid var(--line); font-size: 13px; color: var(--ink-muted); min-height: 46px; display: flex; align-items: center; }
  .sched-dlg-foot:has(#scheduleResult:empty) { display: none; }
  @media (max-width: 760px) { .sched-dlg-body { grid-template-columns: minmax(0, 1fr); } .sched-dlg-col + .sched-dlg-col { border-left: 0; border-top: 1px solid var(--line); } .sched-top { flex-direction: column; } }

  /* Its schedules, as cards like the Schedules page's. */
  .sched-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sched-card { display: grid; gap: 14px; align-content: start; padding: 20px 22px; background: var(--bg); min-width: 0; }
  .sched-card.is-off .sched-card-text { opacity: .55; }
  .sched-card.schedule-focus { background: var(--accent-soft); }
  .sched-card-head { display: grid; grid-template-columns: 34px minmax(0, 1fr) auto auto; gap: 12px; align-items: start; }
  .sched-icon { width: 34px; height: 34px; display: grid; place-items: center; border-radius: 10px; border: 1px solid var(--line); color: var(--ink-muted); box-shadow: 0 1px 2px rgba(0, 0, 0, .05); }
  .sched-icon svg { width: 16px; height: 16px; margin: 0; opacity: 1; }
  .sched-card-text { display: grid; gap: 3px; min-width: 0; }
  .sched-card-title { font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
  button.sched-card-title, button.sched-card-title:hover:not(:disabled) { justify-self: start; height: auto; padding: 0; border: 0; background: none; color: var(--ink); text-align: left; cursor: pointer; }
  button.sched-card-title:hover:not(:disabled) { text-decoration: underline; text-underline-offset: 3px; }
  .sched-card-desc { font-size: 13px; color: var(--ink-muted); overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  .sched-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .sched-chip { display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--line); font-size: 12px; color: var(--ink-muted); white-space: nowrap; text-decoration: none; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  .sched-chip.strong { background: var(--surface); border-color: transparent; color: var(--ink); font-weight: 500; }
  .sched-chip.warn { background: var(--warn-soft); border-color: transparent; color: var(--warn); font-weight: 600; }
  .sched-chip.bad { background: var(--bad-soft); border-color: transparent; color: var(--bad); }
  a.sched-chip:hover { color: var(--ink); border-color: var(--ink-faint); }
  .sched-chip input { margin: 0; }
  .sched-next { font-size: 12px; color: var(--ink-faint); margin-left: 4px; white-space: nowrap; }
  .sched-last { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 13px; padding-top: 12px; border-top: 1px solid var(--line); }
  .sched-last-k { font-size: 12.5px; color: var(--ink-muted); margin-right: 2px; }
  .sched-last .schedule-result { flex-basis: 100%; font-size: 13px; color: var(--ink); max-height: 4.5em; overflow: hidden; }
  .sched-history summary { cursor: pointer; }
  .sched-menu { position: relative; }
  .sched-menu summary { list-style: none; width: 28px; height: 28px; display: grid; place-items: center; border-radius: 8px; cursor: pointer; color: var(--ink-muted); }
  .sched-menu summary::-webkit-details-marker { display: none; }
  .sched-menu summary:hover { background: var(--surface); color: var(--ink); }
  .sched-menu[open] .sched-menu-list { display: grid; }
  .sched-menu-list { display: none; position: absolute; right: 0; top: 32px; z-index: 20; min-width: 180px; padding: 5px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); box-shadow: 0 8px 24px rgba(0, 0, 0, .12); }
  .sched-menu-list a, .sched-menu-list button { display: block; width: 100%; text-align: left; height: auto; padding: 7px 10px; border: 0; border-radius: 7px; background: none; font-size: 13px; font-weight: 400; color: var(--ink); text-decoration: none; cursor: pointer; }
  .sched-menu-list a:hover, .sched-menu-list button:hover:not(:disabled) { background: var(--surface); }
  .sched-menu-list .delete-btn { color: var(--bad); }
  .sched-ended { margin-top: 18px; }
  .sched-ended summary { cursor: pointer; margin-bottom: 12px; }
  @media (max-width: 860px) { .sched-cards { grid-template-columns: minmax(0, 1fr); } }
  /* Messaging Apps: a card per app; its settings open in a dialog. */
  .msg-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .msg-card { display: grid; gap: 14px; align-content: space-between; padding: 20px 22px; background: var(--bg); min-width: 0; }
  .msg-card .sched-icon .le-channel-icon { width: 17px; height: 17px; }
  .msg-card-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .msg-card-foot button { flex: none; height: 32px; padding: 0 14px; border-radius: 9px; font-size: 13px; }
  @media (max-width: 860px) { .msg-cards { grid-template-columns: minmax(0, 1fr); } }
  /* Apps tab: what the agent has, then Add more (apps, official or
     private abilities), all as cards. */
  .ab-intro { margin: 0 0 24px; max-width: 760px; }
  .ab-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-flow: dense; }
  .ab-card { display: grid; gap: 12px; align-content: start; padding: 20px 22px; background: var(--bg); min-width: 0; }
  .ab-card:has(.ability-details-row), .ab-card:has(.app-pick) { grid-column: 1 / -1; }
  .ab-card .sched-icon svg { width: 16px; height: 16px; }
  .ab-card .sched-icon { position: relative; overflow: hidden; }
  .ab-card .sched-icon .ab-app-icon { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; padding: 3px; box-sizing: border-box; background: var(--bg); }
  .ab-card.is-added { box-shadow: inset 0 0 0 2px var(--good, #2e7d32); background: color-mix(in srgb, var(--good, #2e7d32) 6%, var(--bg)); }
  .ab-added-chip { display: inline-flex; align-items: center; gap: 4px; background: var(--good, #2e7d32); border-color: transparent; color: #fff; font-weight: 600; }
  .ab-sub { font-size: 12px; color: var(--ink-faint); font-family: var(--font-mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ab-desc { margin: 0; font-size: 13px; line-height: 1.5; color: var(--ink-muted); overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
  .ab-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-top: auto; }
  .ab-actions { display: inline-flex; gap: 6px; flex-wrap: wrap; margin-left: auto; }
  .ab-actions button { height: 30px; padding: 0 12px; border-radius: 8px; font-size: 12.5px; white-space: nowrap; }
  .ab-card .ability-details-row > div { margin-top: 4px; }
  .ab-actions .delete-btn { background: var(--bg); border-color: var(--line); color: var(--bad); }
  .ab-actions .delete-btn:hover:not(:disabled) { background: var(--bad-soft); border-color: var(--bad-soft); }
  .ab-card .app-pick { margin-top: 4px; }
  .ab-empty { padding: 22px; border: 1px dashed var(--line); font-size: 13px; color: var(--ink-muted); }
  .ab-add-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin: 36px 0 14px; }
  .tab-panel .ab-add-head h3 { margin: 0; }
  .ab-pane[hidden] { display: none; }
  .ab-pane-hint { margin: 0 0 14px; }
  .ab-search { display: flex; gap: 8px; margin: 0 0 14px; max-width: 520px; }
  .ab-search .le-search { flex: 1; }
  .ab-search .le-search input { width: 100%; }
  .ab-search button { height: 36px; border-radius: 9px; }
  #abilityUpgradeStatus:empty, #abilityInstallStatus:empty { display: none; }
  @media (max-width: 860px) { .ab-cards { grid-template-columns: minmax(0, 1fr); } }
  /* Permissions: counts and Anything else, then tools by where they
     come from. The switch is one rounded strip, its choice tinted. */
  .pm-intro { margin: 0 0 20px; max-width: 760px; }
  .pm-stats { grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(0, 1.6fr); margin-bottom: 32px; }
  .pm-stat { display: grid; gap: 6px; align-content: start; padding: 18px 22px; background: var(--bg); min-width: 0; }
  .pm-stat-k { font-size: 12.5px; color: var(--ink-muted); }
  .pm-stat-v { font-size: 30px; font-weight: 400; letter-spacing: -0.02em; line-height: 1.1; }
  .pm-allow .pm-stat-v { color: var(--good); }
  .pm-ask .pm-stat-v { color: var(--warn); }
  .pm-deny .pm-stat-v { color: var(--bad); }
  .pm-default { background: var(--surface); }
  .pm-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin: 0 0 14px; }
  .tab-panel .pm-head h3 { margin: 0; }
  .pm-search { min-width: 240px; }
  .pm-group { margin: 0 0 22px; }
  .pm-group[hidden], .pm-row[hidden] { display: none; }
  .pm-group-k { display: flex; align-items: center; gap: 8px; margin: 0 0 8px; font-size: 13px; font-weight: 600; }
  .pm-group-k code { font-size: 12.5px; background: none; padding: 0; }
  .pm-group-n { font-size: 11.5px; font-weight: 500; color: var(--ink-muted); background: var(--surface); border-radius: 6px; padding: 1px 7px; }
  .pm-list { border: 1px solid var(--line); }
  .pm-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 10px 16px; min-width: 0; }
  .pm-row + .pm-row { border-top: 1px solid var(--line); }
  .pm-row:hover { background: var(--surface); }
  .pm-name { display: grid; gap: 2px; min-width: 0; }
  .pm-name code { font-size: 12.5px; background: none; padding: 0; overflow-wrap: anywhere; }
  .pm-note { font-size: 11.5px; color: var(--ink-faint); }
  .pm-none { color: var(--ink-muted); font-size: 13px; }
  .tab-panel .decision-switch { gap: 2px; padding: 3px; border-radius: 10px; background: var(--surface); flex: none; }
  .tab-panel .decision-switch button { min-width: 0; height: 28px; padding: 0 12px; border: 0; border-radius: 8px; background: none; color: var(--ink-muted); font-size: 12.5px; font-weight: 500; }
  .tab-panel .decision-switch button:hover:not(:disabled) { background: var(--surface-2); color: var(--ink); }
  .tab-panel .decision-switch button[aria-pressed="true"][data-decision="allow"] { background: var(--good-soft); color: var(--good); }
  .tab-panel .decision-switch button[aria-pressed="true"][data-decision="ask"] { background: var(--warn-soft); color: var(--warn); }
  .tab-panel .decision-switch button[aria-pressed="true"][data-decision="deny"] { background: var(--bad-soft); color: var(--bad); }
  .pm-default .decision-switch { justify-self: start; background: var(--bg); }
  @media (max-width: 900px) { .pm-stats { grid-template-columns: repeat(3, minmax(0, 1fr)); } .pm-default { grid-column: 1 / -1; } }
  .msg-dialog { width: min(920px, calc(100vw - 32px)); max-height: calc(100vh - 48px); padding: 0; border: 1px solid var(--line); border-radius: 18px; background: var(--bg); color: var(--ink); box-shadow: 0 24px 60px rgba(0, 0, 0, .22); overflow: hidden; }
  .msg-dialog[open] { display: flex; flex-direction: column; }
  .msg-dialog::backdrop { background: rgba(20, 24, 25, .35); backdrop-filter: blur(3px); }
  .msg-dialog .sched-dlg-head { flex: none; }
  .msg-dialog .sched-dlg-head h2 { display: inline-flex; align-items: center; gap: 10px; }
  .msg-dlg-body { overflow: auto; }
  .msg-form { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); margin: 0; }
  .msg-col { display: grid; align-content: start; min-width: 0; }
  .msg-col + .msg-col { border-left: 1px solid var(--line); background: var(--surface); }
  .msg-sec { display: grid; gap: 14px; padding: 18px 22px; border-bottom: 1px solid var(--line); min-width: 0; }
  .msg-col .msg-sec:last-child { border-bottom: 0; }
  .msg-sec-k { font-size: 14px; font-weight: 500; color: var(--ink); }
  .msg-field { display: grid; gap: 6px; font-size: 13px; min-width: 0; }
  .msg-field-k { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 500; color: var(--ink); }
  .msg-field-k .le-pill { margin: 0; }
  .msg-field-hint { display: block; font-size: 12px; line-height: 1.45; color: var(--ink-muted); font-weight: 400; }
  .msg-dialog input:not([type="checkbox"]):not([type="radio"]), .msg-dialog select { height: 36px; border-radius: 9px; width: 100%; box-sizing: border-box; font-size: 13px; }
  .msg-dialog button:not(.primary) { height: 36px; border-radius: 9px; font-size: 13px; white-space: nowrap; }
  .msg-dialog .sched-dlg-head button { height: 34px; }
  .msg-inline { display: flex; gap: 6px; align-items: center; min-width: 0; }
  .msg-inline > input, .msg-inline > select { flex: 1; min-width: 0; }
  .msg-inline-start { flex-wrap: wrap; }
  .msg-or .msg-field-hint { flex: none; }
  .msg-or input { height: 32px !important; }
  .msg-check { display: grid; grid-template-columns: 16px minmax(0, 1fr); gap: 10px; align-items: start; font-size: 13px; cursor: pointer; }
  .msg-check input { margin: 2px 0 0; }
  .msg-check-k { display: flex; align-items: center; gap: 8px; font-weight: 500; color: var(--ink); }
  .msg-events { display: flex; flex-wrap: wrap; gap: 8px 18px; font-size: 13px; }
  .msg-events label { display: inline-flex; align-items: center; gap: 7px; cursor: pointer; }
  .msg-more summary, .msg-adv > summary, .msg-steps summary { cursor: pointer; font-size: 13px; color: var(--ink-muted); }
  .msg-more[open] { display: grid; gap: 8px; }
  .msg-adv > summary { font-size: 14px; font-weight: 500; color: var(--ink); }
  .msg-adv:not([open]) { gap: 0; }
  .msg-fine { display: grid; gap: 8px; font-size: 12px; line-height: 1.5; color: var(--ink-muted); }
  .msg-fine p { margin: 0; }
  .msg-fine p:empty { display: none; }
  .msg-steps { padding: 12px 14px; border-radius: 10px; background: var(--surface); }
  .msg-steps[open] { display: grid; gap: 8px; }
  .msg-steps summary { color: var(--ink); font-weight: 500; }
  .msg-steps ol { margin: 0; padding-left: 18px; display: grid; gap: 4px; font-size: 12.5px; line-height: 1.45; color: var(--ink-muted); }
  .msg-steps textarea { width: 100%; box-sizing: border-box; font-family: var(--font-mono); font-size: 11px; border-radius: 9px; background: var(--bg); }
  .msg-steps button { justify-self: start; }
  .msg-dlg-foot { grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 22px; border-top: 1px solid var(--line); font-size: 13px; color: var(--ink-muted); }
  .msg-dlg-foot:has(.notifier-result:empty):not(:has(button)) { display: none; }
  .msg-approvers { padding: 18px 22px; border-top: 1px solid var(--line); }
  .msg-approvers > summary { display: grid; gap: 4px; cursor: pointer; list-style: none; }
  .msg-approvers > summary::-webkit-details-marker { display: none; }
  .msg-approvers > summary .msg-sec-k::after { content: " +"; color: var(--ink-faint); }
  .msg-approvers[open] > summary .msg-sec-k::after { content: ""; }
  .msg-approvers[open] { display: grid; gap: 10px; }
  .msg-approvers p { margin: 0; }
  @media (max-width: 760px) { .msg-form { grid-template-columns: minmax(0, 1fr); } .msg-col + .msg-col { border-left: 0; border-top: 1px solid var(--line); } }

  /* A run, calm: plain buttons on top; its details as labels and values
     with no lines between them; its steps on one line through their dots,
     the picked one tinted; that step's details in one soft panel. */
  .wf-trace-bar a.wf-link, .wf-trace-save-case { display: inline-flex; align-items: center; height: 30px; padding: 0 12px; border-radius: 9px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 13px; font-weight: 500; text-decoration: none; }
  .wf-trace-bar a.wf-link:hover, .wf-trace-save-case:hover:not(:disabled) { background: var(--surface); color: var(--ink); }
  .wf-trace-bar { gap: 8px; }
  .wf-xd { padding: 0; border: 0; background: none; display: grid; gap: 16px; }
  .wf-xd-head { display: grid; gap: 6px; }
  .wf-xd-title { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .wf-xd-head h3 { margin: 0; font-size: 22px; font-weight: 400; letter-spacing: -0.02em; }
  .wf-xd-sub { font-size: 13px; color: var(--ink-muted); }
  .wf-xd-sub a { color: var(--accent-ink); font-weight: 500; text-decoration: none; }
  .wf-xd-grid { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 12px 20px; }
  .wf-xd-item dt, .wf-xd-k { font-size: 12px; font-weight: 400; letter-spacing: 0; text-transform: none; color: var(--ink-faint); }
  .wf-xd-item dd { font-size: 13.5px; }
  .wf-xd-error { padding: 4px 0 4px 12px; border-radius: 0; border-left: 3px solid var(--bad); background: none; }
  .wf-tv-pre { border: 0; border-radius: 8px; background: var(--surface); }
  .wf-tv-pre.is-text { font-family: inherit; font-size: 13.5px; line-height: 1.55; }
  .wf-tl-detail .wf-tv-pre { background: var(--bg); }
  .wf-tl { border: 0; background: none; padding: 0; }
  /* The line through the dots: centred on them (a step's dot sits 14px
     in, 12px wide). */
  .wf-tl::before { left: 19px; width: 2px; top: 20px; bottom: 20px; }
  .wf-tl-step { border: 0; border-radius: 10px; padding: 10px 14px 10px 14px; }
  .wf-tl-step:hover { background: var(--surface); }
  .wf-tl-step[aria-pressed="true"], .wf-tl-step[aria-pressed="true"]:hover:not(:disabled) { background: var(--accent-soft); border-color: transparent; box-shadow: none; }
  .wf-tl-step[aria-pressed="true"] .wf-tl-title { color: var(--ink); }
  .wf-tl-step.k-model[aria-pressed="true"] .wf-tl-dot { background: var(--accent); }
  .wf-tl-step.k-tool[aria-pressed="true"] .wf-tl-dot { background: var(--good); }
  .wf-tl-step.k-person[aria-pressed="true"] .wf-tl-dot { background: var(--warn); }
  .wf-tl-step.k-prompt[aria-pressed="true"] .wf-tl-dot { background: var(--ink-faint); }
  .wf-tl-kind { font-size: 11.5px; font-weight: 400; letter-spacing: 0; text-transform: none; }
  .wf-tl-time { font-family: inherit; font-size: 12px; font-variant-numeric: tabular-nums; gap: 1px; }
  .wf-tl-detail { border: 0; border-radius: 12px; background: var(--surface); padding: 16px 18px; }
  .wf-tl-when { margin: 0; font-size: 12.5px; color: var(--ink-muted); }
  /* Input, then Output, full width; a long text clamped to a dozen lines. */
  .wf-xd-io { grid-template-columns: minmax(0, 1fr); gap: 14px; }
  .lb { position: relative; display: grid; gap: 0; border-radius: 10px; background: var(--surface); min-width: 0; }
  .wf-tl-detail .lb { background: var(--bg); }
  .lb-bar { position: absolute; top: 6px; right: 6px; z-index: 1; display: flex; gap: 6px; align-items: center; }
  .lb-bar button { height: 26px; padding: 0 10px; border-radius: 7px; font-size: 12px; }
  .lb-copy { background: var(--bg); border: 1px solid var(--line); color: var(--ink-muted); }
  .lb-copy:hover:not(:disabled) { color: var(--ink); background: var(--surface-2); }
  .lb-modes { padding: 2px; }
  .lb-modes button { height: 22px; padding: 0 8px; font-size: 11.5px; }
  .lb-body { padding: 12px 14px; padding-right: 180px; min-width: 0; }
  .wf-tl-detail .lb-body { padding-right: 70px; }
  .lb.is-long:not(.is-open) .lb-body { max-height: 19em; overflow: hidden; -webkit-mask-image: linear-gradient(to bottom, #000 70%, transparent); mask-image: linear-gradient(to bottom, #000 70%, transparent); }
  .lb-raw { margin: 0; font-family: var(--font-mono); font-size: 12px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; }
  .lb-raw[hidden], .lb-md[hidden] { display: none; }
  .lb-md { font-size: 13.5px; line-height: 1.6; overflow-wrap: anywhere; }
  .lb-md > :first-child { margin-top: 0; }
  .lb-md > :last-child { margin-bottom: 0; }
  .lb-md h1, .lb-md h2, .lb-md h3, .lb-md h4 { margin: .6em 0 .3em; font-size: 15px; font-weight: 600; }
  .lb-md p { margin: 0 0 .6em; }
  .lb-md ul, .lb-md ol { margin: .2em 0 .6em; padding-left: 1.4em; }
  .lb-md li { margin: .2em 0; }
  .lb-md a { color: var(--accent-ink); }
  .lb-md code { padding: 1px 4px; border-radius: 4px; background: var(--surface-2); font-size: 12px; }
  .lb-md pre { padding: 8px 10px; border-radius: 6px; background: var(--bg); overflow-x: auto; }
  .lb-more { justify-self: start; margin: 0 14px 12px; height: 28px; padding: 0 12px; border-radius: 8px; font-size: 12.5px; background: var(--bg); border: 1px solid var(--line); color: var(--ink); }
  .lb-more:hover:not(:disabled) { background: var(--surface-2); }

  /* With no workflows yet, the empty state's Build a workflow is the one. */
  .tab-panel[data-tab-panel="workflows"]:has(.wf-empty-state) .wf-tab-head .wf-new-btn { display: none; }
</style>
</head>
<body data-le-page="agent-config">
<template id="ovMascot">${mascotSvg(92)}</template>
<div class="le-app">
${consoleSidebarHtml}
<main class="le-main">
  <div id="empty">Loading&hellip;</div>
  <div id="detail" style="display:none;flex-direction:column;flex:1;min-height:0"></div>
</main>
</div>
${newWorkflowDialogHtml}
${consoleShellScript}
${newWorkflowDialogScript}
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
    var q = new URLSearchParams(location.search);
    var agent = q.get('agent');
    if (location.pathname !== '/agents/config' || !agent) return;
    var base = '/agents/' + encodeURIComponent(agent);
    var urls = [base + '/config', base + '/notifier', base + '/pending', base + '/schedules', base + '/workflows'];
    var wf = q.get('tab') === 'workflows' && q.get('workflow');
    if (wf) {
      var b = base + '/workflows/' + encodeURIComponent(wf);
      urls.push(b + '/versions', b + '/health?days=30', b + '/evals/candidates', b + '/runs?days=30&offset=0');
    }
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
  var currentTab = 'overview';
  // Build a workflow opens the New workflow dialog with this agent
  // chosen (web/new-workflow-dialog.ts); one built there joins the list.
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-new-workflow]');
    if (!b || ev.metaKey || ev.ctrlKey || !window.leNewWorkflow) return;
    ev.preventDefault();
    window.leNewWorkflow.open({ agent: b.getAttribute('data-new-workflow') });
  });
  document.addEventListener('le-workflow-built', function (ev) {
    if (currentName && ev.detail && ev.detail.agent === currentName) loadWorkflowsSection(currentName);
  });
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

  function decisionClass(decision) {
    return 'decision-' + decision;
  }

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

  function renderTools(tools) {
    if (!tools.length) return '<p class="muted">None.</p>';
    var rows = tools.map(function (t) {
      return '<tr><td><code>' + escapeHtml(t.name) + '</code></td>' +
        '<td>' + escapeHtml(t.description) + '</td>' +
        '<td>' + runsPill(t.name) + '</td>' +
        '<td>' + (t.safe ? 'Yes' : 'No') + '</td></tr>';
    }).join('');
    return '<table><thead><tr><th>Name</th><th>What it does</th><th>Permission</th><th>Only reads</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  // Local tools' own table, unlike renderTools above (shared by Agent as
  // Tools, which has nothing editable through this UI) — adds an Actions
  // column with an Edit button, but only for tools describeAgent flagged
  // httpToolEditable: those created through this same Tools tab's HTTP
  // tool builder (web/http-tool-admin.ts's own sidecar spec file is what
  // that flag is actually derived from). A hand-written tools/<name>.ts
  // has no spec to repopulate an edit form from, so it just gets a blank
  // cell — not a button that would 404 the moment it's clicked.
  function renderLocalTools(tools) {
    if (!tools.length) return '<p class="muted">No tools yet. Install an ability, or add one below.</p>';
    var rows = tools.map(function (t) {
      var actions = t.httpToolEditable
        ? '<button type="button" class="edit-http-tool-btn" data-name="' + escapeHtml(t.name) + '">Edit</button>'
        : '';
      return '<tr><td><code>' + escapeHtml(t.name) + '</code></td>' +
        '<td>' + escapeHtml(t.description) + '</td>' +
        '<td>' + runsPill(t.name) + '</td>' +
        '<td>' + (t.safe ? 'Yes' : 'No') + '</td>' +
        '<td>' + actions + '</td></tr>';
    }).join('');
    return '<table><thead><tr><th>Name</th><th>What it does</th><th>Permission</th><th>Only reads</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  // Overview's own tools table, unlike the Tools tab's three separately-
  // headed sections (Local tools / Gateway Tools / Agent as Tools), is
  // one flat list (cfg.tools) — without a Type column there's no way to
  // tell, at a glance, where a given tool actually comes from. Built
  // from cfg.localTools/cfg.gatewayTools/cfg.agentAsTools directly
  // (same three arrays the Tools tab renders) rather than cfg.tools, so
  // each row can be tagged with which one it came from — same order as
  // the Tools tab's own sections, for consistency. Deliberately excludes
  // cfg.systemTools/cfg.systemSkills — infrastructure every agent gets
  // automatically (see run-agent.ts's systemTools/systemSkillsDir), not
  // something an operator configured, so this page hides them rather
  // than clutter the per-agent view with tools/skills that aren't
  // actually specific to this agent.
  function renderToolsWithType(cfg) {
    var rows = [];
    function addRows(tools, type) {
      for (var i = 0; i < tools.length; i++) {
        var t = tools[i];
        rows.push(
          '<tr><td><code>' + escapeHtml(t.name) + '</code></td>' +
            '<td>' + escapeHtml(t.description) + '</td>' +
            '<td>' + escapeHtml(type) + '</td>' +
            '<td>' + (t.safe ? 'yes' : 'no') + '</td></tr>',
        );
      }
    }
    addRows(cfg.localTools, 'Local');
    addRows(cfg.gatewayTools, 'Gateway');
    addRows(cfg.agentAsTools, 'Agent as Tool');
    if (!rows.length) return '<p class="muted">No tools.</p>';
    return '<table><thead><tr><th>Name</th><th>Description</th><th>Type</th><th>Only reads</th></tr></thead><tbody>' + rows.join('') + '</tbody></table>';
  }

  function renderSkills(skills) {
    if (!skills.length) return '<p class="muted">No skills.</p>';
    var rows = skills.map(function (s) {
      return '<tr><td><code>' + escapeHtml(s.name) + '</code></td>' +
        '<td>' + escapeHtml(s.description) + '</td></tr>';
    }).join('');
    return '<table><thead><tr><th>Name</th><th>Description</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  // The top of Overview: one card per other tab, each a summary that
  // links to the tab with the detail — Overview itself no longer repeats
  // the full tool/skill/rule tables those tabs already show.
  function renderOverviewCards(cfg) {
    var rules = cfg.permissions.rules;
    var asks = rules.filter(function (r) { return r.decision === 'ask'; }).length;
    var toolNames = cfg.tools.map(function (t) { return t.name; });
    var modelValue = typeof cfg.model === 'string' ? cfg.model : (cfg.model.model || cfg.model.provider);
    var modelDetail = typeof cfg.model === 'string' ? 'custom createModelCall' : cfg.model.provider + (cfg.model.maxTokens != null ? ' \u00b7 max tokens ' + cfg.model.maxTokens : '');
    function card(tab, label, value, detailText) {
      var inner = '<span class="le-card-label"><span>' + label + '</span>' + (tab ? '<span aria-hidden="true">&rarr;</span>' : '') + '</span>' +
        '<span class="le-card-value">' + value + '</span>' +
        '<span class="le-card-detail">' + detailText + '</span>';
      return tab
        ? '<a class="le-card" data-tab="' + tab + '" href="' + leShell.tabHref(cfg.name, tab) + '">' + inner + '</a>'
        : '<div class="le-card">' + inner + '</div>';
    }
    return '<div class="le-cards le-grid ov-cards">' +
      card(null, 'Model', escapeHtml(modelValue), escapeHtml(modelDetail)) +
      (cfg.abilityCount != null
        ? card('abilities', 'Apps', String(cfg.abilityCount), cfg.abilityCount ? 'Apps and abilities added to this agent' : 'Add apps and abilities, with the tools you choose')
        : card('abilities', 'Apps', 'Browse', 'Add apps and abilities, with the tools you choose')) +
      card('workflows', 'Workflows', '<span id="ovWorkflowsValue">&hellip;</span>', '<span id="ovWorkflowsDetail">Loading&hellip;</span>') +
      card('tools', 'Tools &amp; skills', cfg.tools.length + (cfg.tools.length === 1 ? ' tool' : ' tools'),
        (cfg.skills.length + (cfg.skills.length === 1 ? ' skill' : ' skills')) + (toolNames.length ? ' \u00b7 ' + escapeHtml(toolNames.slice(0, 2).join(', ') + (toolNames.length > 2 ? ', \u2026' : '')) : '')) +
      card('actauth', 'Permissions', rules.length + (rules.length === 1 ? ' rule' : ' rules'),
        (asks ? asks + ' ask you first \u00b7 ' : '') + escapeHtml(defaultDecisionText(cfg.permissions.defaultDecision).toLowerCase())) +
      card('messaging', 'Messaging', '<span id="ovMessagingValue">&hellip;</span>', '<span id="ovMessagingDetail">Loading&hellip;</span>') +
      card('schedules', 'Schedules', '<span id="ovSchedulesValue">&hellip;</span>', '<span id="ovSchedulesDetail">Loading&hellip;</span>') +
      card('env', 'Keys', 'Values', '<span data-le-env-count="' + escapeHtml(cfg.name) + '">' + leShell.envCountHtml(cfg.name) + '</span> Values your installed abilities read') +
    '</div>';
  }

  var APP_NAMES = { slack: 'Slack', telegram: 'Telegram', lark: 'Lark', webhook: 'Webhook', email: 'Email', database: 'Database', redis: 'Redis' };

  // Messaging and Schedules come from their own endpoints, so their
  // cards are filled in once those answer. Called after every render of
  // Overview, which is also re-rendered after edits.
  // ---- Overview: the agent's workflows (web/workflow-admin.ts), added
  // from "Describe a workflow": each with its instructions, what starts it
  // (its real schedules and webhooks), its recent runs and Run now. ----

  // A workflow's schedules, each with its state and Pause/Resume and
  // Remove, as lines of its contract's trigger row.
  // A schedule added in a draft, as it was asked for, in words.
  function draftScheduleText(d) {
    var s = d.schedule || {};
    if (s.run_at) return 'Once at ' + new Date(s.run_at).toLocaleString();
    var every = String(s.every || '');
    var when = s.at ? ' at ' + s.at + (s.weekday ? ' on ' + s.weekday : '') : s.start_at ? ', from ' + new Date(s.start_at).toLocaleString() : '';
    return 'Every ' + every + when;
  }
  function workflowScheduleItemsHtml(w, agentName) {
    var drafted = (w.draft && w.draft.schedules) || { add: [], remove: [] };
    var adds = (drafted.add || []).map(function (d) {
      var values = d.params ? Object.keys(d.params).map(function (k) { return escapeHtml(k) + ': ' + escapeHtml(d.params[k]); }).join(' ' + String.fromCharCode(183) + ' ') : '';
      return '<div class="wf-trigger-item"><span>' + escapeHtml((d.task_name ? d.task_name + ': ' : '') + draftScheduleText(d)) + '</span>' +
        '<span class="le-pill warn">Draft: starts when published</span>' + (values ? '<span class="hint">' + values + '</span>' : '') +
        '<span style="display:flex;gap:6px;margin-left:auto"><button type="button" class="delete-btn workflow-schedule-draft" data-id="' + escapeHtml(d.id) + '" data-action="remove">Remove</button></span></div>';
    }).join('');
    return adds + (w.schedules || []).map(function (x) {
      if ((drafted.remove || []).indexOf(x.taskId) !== -1) {
        return '<div class="wf-trigger-item"><span><s>' + escapeHtml(x.describe.charAt(0).toUpperCase() + x.describe.slice(1)) + '</s></span>' +
          '<span class="le-pill warn">Removed in the draft</span>' +
          '<span style="display:flex;gap:6px;margin-left:auto"><button type="button" class="workflow-schedule-draft" data-id="' + escapeHtml(x.taskId) + '" data-action="restore">Undo</button></span></div>';
      }
      var state = x.waiting ? '<span class="le-pill ask">Waiting for a decision</span>'
        : x.status === 'paused' ? '<span class="le-pill warn">Paused</span>'
        : x.status === 'running' ? '<span class="le-pill accent">Running</span>'
        : (x.nextRunAt ? '<span class="hint">next ' + escapeHtml(new Date(x.nextRunAt).toLocaleString()) + '</span>' : '');
      var values = x.params ? Object.keys(x.params).map(function (k) { return escapeHtml(k) + ': ' + escapeHtml(x.params[k]); }).join(' ' + String.fromCharCode(183) + ' ') : '';
      return '<div class="wf-trigger-item">' +
        '<span><button type="button" class="wf-link workflow-schedule-edit" data-task="' + escapeHtml(x.taskId) + '" title="Edit">' +
          escapeHtml(x.describe.charAt(0).toUpperCase() + x.describe.slice(1)) + '</button></span>' + state +
        (values ? '<span class="hint">' + values + '</span>' : '') +
        '<span style="display:flex;gap:6px;margin-left:auto">' +
          '<button type="button" class="workflow-schedule-edit" data-task="' + escapeHtml(x.taskId) + '">Edit</button>' +
          (x.status === 'paused' ? '<button type="button" class="workflow-schedule-action" data-id="' + escapeHtml(x.taskId) + '" data-action="resume">Resume</button>'
            : x.status === 'scheduled' ? '<button type="button" class="workflow-schedule-action" data-id="' + escapeHtml(x.taskId) + '" data-action="pause">Pause</button>' : '') +
          // Into the draft, as it says (Undo puts it back): the live
          // schedule keeps running until the draft is published.
          '<button type="button" class="delete-btn workflow-schedule-draft" data-id="' + escapeHtml(x.taskId) + '" data-action="remove">Remove in draft</button>' +
        '</span></div>';
    }).join('');
  }

  // Run now, above the tabs: the values a run is given, and whether its
  // result also goes to the messaging app.
  function workflowRunBarHtml(w, paramsHtml) {
    return '<div class="wf-run-bar">' +
      (paramsHtml ? '<div class="workflow-params">' + paramsHtml + '</div>' : '') +
      '<div class="wf-run-bar-controls">' +
        '<button type="button" class="workflow-run primary">Run now</button></div>' +
      '</div>';
  }

  // The call an app makes to start a run, folded under the trigger row.
  function workflowApiHtml(w, agentName) {
    var paramNames = Object.keys(w.parameters || {});
    // A body that shows what a call can carry: its values, and waiting
    // for the result.
    var example = '{ ' + (paramNames.length ? '"params": { ' + paramNames.map(function (p) { return '"' + p + '": "' + String.fromCharCode(8230) + '"'; }).join(', ') + ' }, ' : '') + '"wait": true }';
    var apiUrl = location.origin + '/agents/' + encodeURIComponent(agentName) + '/workflows/' + encodeURIComponent(w.id) + '/run';
    return '<div class="wf-api">' +
      '<pre>POST ' + escapeHtml(apiUrl) + String.fromCharCode(10) + escapeHtml(example) + '</pre>' +
      '<p class="hint" style="margin:0">' + (paramNames.length ? '<code>params</code>: ' + paramNames.map(function (p) { return '<code>' + escapeHtml(p) + '</code>' + (w.parameters[p].required ? ' (required)' : '') + (w.parameters[p].description ? ', ' + escapeHtml(w.parameters[p].description) : ''); }).join('; ') + '. ' : 'It takes no params. ') +
        'Optional: <code>"wait": true</code> answers with the result once the run finishes; without it you get the run' + String.fromCharCode(8217) + 's id back at once. Each run follows <strong>Where its messages go</strong>, above, for where its updates, approvals and result go. An app can send its own <code>"callback_url"</code> (and <code>"decisions": "callback"</code>) to get this run' + String.fromCharCode(8217) + 's updates itself.</p>' +
      '</div>';
  }



  // Which workflow is open in the list, and each one's chosen tab: kept
  // across redraws (a running run's refresh, a save), and in the URL.
  var openWorkflowId = null;
  var workflowTabs = {};
  // A workflow's own page: ?tab=workflows&workflow=<id> shows that one
  // workflow (its brief on top, its tabs below) in place of the agent's
  // header and list. Every link to a workflow lands here.
  var pageParams = new URLSearchParams(location.search);
  var workflowPageId = pageParams.get('tab') === 'workflows' && pageParams.get('workflow') || null;
  // Its four tabs: Overview (what it does, how it starts, where its messages
  // go), Runs (its activity and what people said), Draft & Test (edit,
  // check, publish) and History (its versions). Older tab names, in links
  // already sent, open the tab that has that part now, scrolled to it.
  var OLD_TABS = { activity: 'runs', evidence: 'runs', changes: 'runs', audit: 'runs', feedback: 'draft', evaluation: 'draft', improve: 'draft', triggers: 'overview', messages: 'overview', brief: 'overview', contract: 'overview', versions: 'history' };
  var TAB_SECTION = { triggers: '.wf-sec-triggers', messages: '.wf-sec-messages', feedback: '.wf-fb-improve-host', improve: '.wf-fb-improve-host', evaluation: '.wf-eval-host' };
  function wfTab(key) { return OLD_TABS[key] || key || 'overview'; }
  // A link to an older tab's part: scrolled to once the page is drawn.
  var pendingWfSection = workflowPageId && TAB_SECTION[pageParams.get('wtab')] || null;
  if (workflowPageId && pageParams.get('wtab')) workflowTabs[workflowPageId] = wfTab(pageParams.get('wtab'));
  function scrollToWfSection(card, sel) {
    var el = sel && card.querySelector(sel);
    if (!el) return;
    if (el.tagName === 'DETAILS') el.open = true;
    setTimeout(function () { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 30);
  }
  // A run's conversation in the Inbox.
  function inboxHref(runId) {
    return '/inbox?item=' + encodeURIComponent(runId);
  }

  function workflowPageHref(agent, id, tab) {
    return '/agents/config?agent=' + encodeURIComponent(agent) + '&tab=workflows&workflow=' + encodeURIComponent(id) + (tab ? '&wtab=' + encodeURIComponent(tab) : '');
  }

  function workflowLastRun(w) {
    return (w.recentRuns || []).slice().sort(function (a, b) { return String(b.started_at).localeCompare(String(a.started_at)); })[0] || null;
  }

  function workflowNeedsDecision(w) {
    return (w.recentRuns || []).some(function (r) { return r.status === 'awaiting_approval'; }) || (w.schedules || []).some(function (x) { return x.waiting; });
  }

  // How it starts, for its row: each schedule (saying when it's paused)
  // and its webhooks on or off, so its state shows without opening it.
  function workflowStartsSummary(w) {
    var lines = [];
    var state = function (text, kind) { return ' <span class="wf-start-state ' + kind + '">' + text + '</span>'; };
    var schedules = (w.schedules || []).filter(function (x) { return x.status !== 'cancelled'; });
    schedules.slice(0, 2).forEach(function (x) {
      lines.push(escapeHtml(x.describe.charAt(0).toUpperCase() + x.describe.slice(1)) + (x.status === 'paused' ? state('paused', 'off') : ''));
    });
    if (schedules.length > 2) {
      var more = schedules.slice(2);
      var pausedMore = more.filter(function (x) { return x.status === 'paused'; }).length;
      lines.push('<span class="hint">+' + more.length + ' more ' + (more.length === 1 ? 'schedule' : 'schedules') + '</span>' + (pausedMore ? state(pausedMore + ' paused', 'off') : ''));
    }
    var on = w.webhooks || 0, waiting = w.webhooksWaiting || 0, off = w.webhooksOff || 0;
    if (on + waiting + off) {
      var name = on + waiting + off === 1 ? 'Webhook' : 'Webhooks';
      var states = [];
      if (on) states.push(state((on + waiting + off > 1 ? on + ' ' : '') + 'on', 'on'));
      if (off) states.push(state((on + waiting + off > 1 ? off + ' ' : '') + 'off', 'off'));
      if (waiting) states.push(state('needs its signing secret', 'warn'));
      lines.push(name + states.join(''));
    }
    // Nothing starts it on its own: the ways it does start.
    if (!lines.length) return '<span class="hint">Run now or API</span>';
    return lines.map(function (l) { return '<span class="wf-start-line">' + l + '</span>'; }).join('');
  }

  function workflowLastRunHtml(r) {
    if (!r) return '<span class="hint">No runs yet</span>';
    var when = new Date(r.started_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    // A run that finished is just when it ran; the others say their state.
    if (r.status === 'done') return '<span class="hint">Last run ' + escapeHtml(when) + '</span>';
    var pill = r.status === 'error' ? '<span class="le-pill bad">Failed</span>'
      : r.status === 'awaiting_approval' ? '<span class="le-pill ask">Waiting for a decision</span>'
      : '<span class="le-pill accent">Running</span>';
    return pill + '<span class="hint">' + escapeHtml(when) + '</span>';
  }

  // Opens one workflow's row (closing the one open before), or closes it.
  function setWorkflowOpen(card, open) {
    if (card.classList.contains('wf-page')) return;
    var list = card.parentNode;
    if (open && list) {
      var others = list.querySelectorAll('.wf-row.is-open');
      for (var i = 0; i < others.length; i++) if (others[i] !== card) setWorkflowOpen(others[i], false);
    }
    card.classList.toggle('is-open', open);
    card.querySelector('.wf-row-head').setAttribute('aria-expanded', String(open));
    card.querySelector('.wf-row-body').hidden = !open;
    if (open) openWorkflowId = card.dataset.workflow;
    else if (openWorkflowId === card.dataset.workflow) openWorkflowId = null;
    try {
      var url = new URL(location.href);
      if (openWorkflowId) url.searchParams.set('workflow', openWorkflowId); else url.searchParams.delete('workflow');
      history.replaceState(history.state, '', url);
    } catch (e) { /* the list still works without it */ }
  }

  function showWorkflowTab(card, asked) {
    var key = wfTab(asked);
    workflowTabs[card.dataset.workflow] = key;
    // The start of its instructions under the title, unless they're
    // shown in full right below it.
    card.classList.toggle('on-overview', key === 'overview');
    // Run now's boxes grow with what's typed or pasted, up to their
    // max-height, then scroll.
    var growBoxes = card.querySelectorAll('.workflow-params textarea');
    for (var g = 0; g < growBoxes.length; g++) {
      growBoxes[g].addEventListener('input', function (ev) {
        var box = ev.currentTarget;
        box.style.height = 'auto';
        box.style.height = box.scrollHeight + 2 + 'px';
        box.style.overflowY = box.scrollHeight + 2 > box.clientHeight + 4 ? 'auto' : 'hidden';
      });
    }
    var tabs = card.querySelectorAll('.wf-tab');
    for (var i = 0; i < tabs.length; i++) tabs[i].setAttribute('aria-selected', String(tabs[i].dataset.tab === key));
    var panels = card.querySelectorAll('.wf-panel');
    for (var j = 0; j < panels.length; j++) panels[j].hidden = panels[j].dataset.panel !== key;
    // An older tab's name: its part, in the tab that has it now.
    scrollToWfSection(card, TAB_SECTION[asked]);
  }

  // The Summary: its runs over a time range (7 days to a year) and of
  // every version or one, as totals, day by day and per workflow version,
  // and any alert (a rate that just got worse). The Runs list below
  // follows the same range and version. Both stay for this page's visit.
  var HEALTH_RANGES = [[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, '1 year']];
  var healthDays = 30;
  var healthVersion = '';
  function activityQuery() {
    return 'days=' + healthDays + (healthVersion ? '&version=' + encodeURIComponent(healthVersion) : '');
  }
  function rangeWords() {
    return healthDays >= 365 ? 'the last year' : 'the last ' + healthDays + ' days';
  }
  function loadWorkflowHealth(card, base) {
    var box = card.querySelector('.wf-health');
    if (!box) return;
    if (!box.querySelector('.wf-range')) {
      box.innerHTML = '<div class="wf-runs-head"><h4 class="wf-sub">Summary</h4><div class="le-seg wf-range" role="group" aria-label="Time range">' +
          HEALTH_RANGES.map(function (r) { return '<button type="button" data-health-days="' + r[0] + '">' + r[1] + '</button>'; }).join('') + '</div>' +
          '<label class="wf-version-pick" hidden><span>Version</span><select aria-label="Workflow version"></select></label></div>' +
        '<div class="wf-health-body"><p class="hint" style="margin:0">Loading' + String.fromCharCode(8230) + '</p></div>';
      box.addEventListener('click', function (ev) {
        var b = ev.target.closest && ev.target.closest('[data-health-days]');
        if (!b || Number(b.dataset.healthDays) === healthDays) return;
        healthDays = Number(b.dataset.healthDays);
        reloadActivity(card);
      });
      box.querySelector('.wf-version-pick select').addEventListener('change', function (ev) {
        healthVersion = ev.target.value;
        reloadActivity(card);
      });
    }
    box.querySelectorAll('[data-health-days]').forEach(function (b) { b.setAttribute('aria-pressed', String(Number(b.dataset.healthDays) === healthDays)); });
    var body = box.querySelector('.wf-health-body');
    var want = activityQuery();
    body.style.opacity = '0.5';
    fetch(base + '/health?' + want, { headers: { accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : r.json().then(function (b) { throw new Error(b.error || 'HTTP ' + r.status); }); })
      .then(function (h) {
        if (want !== activityQuery()) return;
        body.style.opacity = '';
        body.innerHTML = improvementBannerHtml(h.improvement) + workflowHealthHtml(h);
        wireImprovementBanner(body, decodeURIComponent(base.split('/')[2]), card, base);
        // The versions that ran in this range, newest first; one picked
        // stays listed even when it didn't run in a shorter range.
        var versions = (h.versionsRun || []).map(function (v) { return v == null ? 'none' : String(v); });
        if (healthVersion && versions.indexOf(healthVersion) === -1) versions.push(healthVersion);
        var pick = box.querySelector('.wf-version-pick');
        pick.hidden = versions.length < 2 && !healthVersion;
        pick.querySelector('select').innerHTML = '<option value="">All versions</option>' + versions.map(function (v) {
          return '<option value="' + escapeHtml(v) + '"' + (v === healthVersion ? ' selected' : '') + '>' + (v === 'none' ? 'Before versions' : 'Version ' + escapeHtml(v)) + '</option>';
        }).join('');
      })
      .catch(function (err) { body.style.opacity = ''; body.innerHTML = '<p class="error">Could not load it: ' + escapeHtml(err.message) + '</p>'; });
  }
  // The range or version changed: the Summary and the Runs follow.
  function reloadActivity(card) {
    var name = currentName;
    var base = '/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(card.dataset.workflow);
    loadWorkflowHealth(card, base);
    loadWorkflowRuns(name, card, base);
  }

  function healthPct(part, whole) { return whole ? Math.round(100 * part / whole) + '%' : String.fromCharCode(8212); }
  function healthTime(ms) {
    if (ms == null) return String.fromCharCode(8212);
    if (ms < 60000) return (ms / 1000).toFixed(1) + ' s';
    var min = Math.round(ms / 60000);
    return min < 60 ? min + ' min' : Math.floor(min / 60) + ' h ' + (min % 60) + ' min';
  }
  function healthCost(usd) { return usd == null ? String.fromCharCode(8212) : '$' + (usd >= 0.1 ? usd.toFixed(2) : usd.toFixed(3)); }

  // Runs per day (a bar a week past two months) against a scale, the
  // failed part of each bar in red; hovering a bar says its day and numbers.
  function healthChartHtml(daily) {
    var unit = 'day';
    if (daily.length > 60) {
      unit = 'week';
      var weeks = [];
      for (var k = 0; k < daily.length; k += 7) {
        var part = daily.slice(k, k + 7);
        weeks.push({ date: part[0].date, to: part[part.length - 1].date, runs: part.reduce(function (n, d) { return n + d.runs; }, 0), failed: part.reduce(function (n, d) { return n + d.failed; }, 0) });
      }
      daily = weeks;
    }
    var most = 0;
    daily.forEach(function (d) { if (d.runs > most) most = d.runs; });
    // A round top for the scale: 1, 2, 5, 10, 20, 50...
    var top = 1;
    while (top < most) top = String(top).charAt(0) === '2' ? top * 2.5 : top * 2;
    var day = function (iso) { return new Date(iso + 'T00:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }); };
    var n = daily.length;
    var bars = daily.map(function (d, i) {
      var when = unit === 'week' ? day(d.date) + ' ' + String.fromCharCode(8211) + ' ' + day(d.to) : new Date(d.date + 'T00:00:00Z').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
      var tip = when + '&#10;' + (d.runs ? d.runs + (d.runs === 1 ? ' run' : ' runs') + '&#10;' + (d.runs - d.failed) + ' done' + DOT + d.failed + ' failed' : 'No runs');
      var side = i > n * 0.75 ? ' is-end' : i < n * 0.25 ? ' is-start' : '';
      return '<div class="hc-col' + side + (d.runs ? '' : ' is-empty') + '" data-tip="' + tip + '">' +
        '<div class="hc-bar" style="height:' + (d.runs / top * 100).toFixed(1) + '%">' +
          (d.failed ? '<span class="hc-bad" style="height:' + (d.failed / d.runs * 100).toFixed(1) + '%"></span>' : '') + '</div></div>';
    }).join('');
    // About six dates along the bottom, where their bars are.
    var ticks = [];
    var count = Math.min(6, n);
    for (var t = 0; t < count; t++) {
      var idx = count === 1 ? 0 : Math.round(t * (n - 1) / (count - 1));
      ticks.push('<span style="left:' + ((idx + 0.5) / n * 100).toFixed(2) + '%">' + escapeHtml(day(daily[idx].date)) + '</span>');
    }
    return '<figure class="hc">' +
      '<div class="hc-plot"><div class="hc-y"><span>' + top + '</span><span>' + (top % 2 ? (top / 2).toFixed(1) : top / 2) + '</span><span>0</span></div>' +
        '<div class="hc-area"><div class="hc-grid"><i></i><i></i><i></i></div><div class="hc-bars">' + bars + '</div></div></div>' +
      '<div class="hc-x">' + ticks.join('') + '</div>' +
      '<figcaption><span class="hc-key"><i class="hc-key-ok"></i>Done</span><span class="hc-key"><i class="hc-key-bad"></i>Failed</span><span>Runs per ' + unit + '</span></figcaption>' +
    '</figure>';
  }

  // The runs in range by the workflow version they ran: one line when
  // they all ran the same one; else each version side by side, with a
  // column for each number some version has.
  function healthVersionsHtml(h) {
    var vs = h.versions || [];
    var name = function (v) { return v.version == null ? 'Before versions' : 'Version ' + v.version; };
    // A version picked above already says which one.
    if (vs.length < 2 && healthVersion) return '';
    if (vs.length < 2) return vs.length ? '<p class="wf-health-one">All runs in this range used ' + (vs[0].version == null ? 'the workflow from before versions' : '<strong>version ' + vs[0].version + '</strong>') + '.</p>' : '';
    var day = function (iso) { return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
    var decided = function (v) { return v.approved + v.denied; };
    var cols = [
      ['Runs', function (v) { return String(v.runs); }, true],
      ['Failed', function (v) { return healthPct(v.failed, v.finished); }, true],
      ['Approved', function (v) { return healthPct(v.approved, decided(v)); }, vs.some(function (v) { return decided(v); })],
      ['Changed or denied', function (v) { return healthPct(v.changed + v.denied, decided(v)); }, vs.some(function (v) { return decided(v); })],
      ['Questions per run', function (v) { return v.runs ? (v.questions / v.runs).toFixed(1) : '0'; }, vs.some(function (v) { return v.questions; })],
      ['Used unedited', function (v) { return v.feedback ? healthPct(v.unedited, v.feedback) : String.fromCharCode(8212); }, vs.some(function (v) { return v.feedback; })],
      ['Time', function (v) { return healthTime(v.medianMs); }, true],
      ['Cost per run', function (v) { return healthCost(v.costPerRunUsd); }, vs.some(function (v) { return v.costPerRunUsd != null; })],
    ].filter(function (c) { return c[2]; });
    return '<details class="wf-health-more"><summary>Compare versions <span class="hint">' + vs.length + ' ran in this range</span></summary>' +
      '<div class="wf-health-table"><table><thead><tr><th>Version</th>' + cols.map(function (c) { return '<th>' + c[0] + '</th>'; }).join('') + '</tr></thead><tbody>' +
      vs.map(function (v) {
        return '<tr><td><strong>' + name(v) + '</strong><span class="hint wf-health-when">' + escapeHtml(day(v.from)) + (day(v.from) !== day(v.to) ? ' ' + String.fromCharCode(8211) + ' ' + escapeHtml(day(v.to)) : '') + '</span></td>' +
          cols.map(function (c) { return '<td>' + c[1](v) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table></div></details>';
  }

  function workflowHealthHtml(h) {
    var t = h.total;
    if (!t.runs) return '<div class="ab-empty">No runs in the last ' + (h.days >= 365 ? 'year' : h.days + ' days') + '.</div>';
    var decided = t.approved + t.denied;
    var alerts = (h.alerts || []).map(function (a) { return '<div class="wf-health-alert" role="alert">' + escapeHtml(a.text) + '</div>'; }).join('');
    var stat = function (label, value, detail) { return '<div class="wf-score"><span class="wf-score-k">' + label + '</span><strong class="wf-score-v">' + value + '</strong>' + (detail ? '<span class="hint">' + detail + '</span>' : '') + '</div>'; };
    var stats = '<div class="wf-scores">' +
      stat('Runs', String(t.runs), t.failed + ' failed (' + healthPct(t.failed, t.finished) + ')') +
      stat('Approved', healthPct(t.approved, decided), decided ? t.changed + ' changed first' + DOT + t.denied + ' denied' : 'none asked') +
      stat('Questions', t.runs ? (t.questions / t.runs).toFixed(1) : '0', 'per run') +
      stat('Time', healthTime(t.medianMs), 'middle run, start to finish') +
      stat('Cost', healthCost(t.costPerRunUsd), t.costPerRunUsd == null ? 'no price for its model' : 'per run' + (t.pricedRuns < t.runs ? ', from ' + t.pricedRuns + ' of ' + t.runs + ' runs' : '')) +
      '</div>';
    return alerts + stats + healthChartHtml(h.daily) + healthVersionsHtml(h);
  }

  // A change's details: each setting from and to, and for long texts the
  // lines added (+) and removed (−), a few shown and the rest folded.
  function changeDetailsHtml(d) {
    var list = d.changes || [];
    var version = d.version || d.brief;
    if (!list.length && !version) return '';
    var MINUS = String.fromCharCode(8722);
    var lineHtml = function (sign, cls, l) { return '<div class="' + cls + '">' + sign + ' ' + escapeHtml(l) + '</div>'; };
    var rows = list.map(function (c) {
      if (c.added || c.removed) {
        var lines = (c.removed || []).map(function (l) { return lineHtml(MINUS, 'chg-del', l); }).concat((c.added || []).map(function (l) { return lineHtml('+', 'chg-ins', l); }));
        var head = '<strong>' + escapeHtml(c.field) + '</strong>';
        var shown = lines.slice(0, 6).join('');
        var more = lines.length > 6 ? '<details><summary>' + (lines.length - 6) + ' more line' + (lines.length - 6 === 1 ? '' : 's') + '</summary>' + lines.slice(6).join('') + '</details>' : '';
        return '<div class="chg-field">' + head + '<div class="chg-lines">' + (shown || '<div class="chg-note">Only spacing changed.</div>') + more + '</div></div>';
      }
      return '<div class="chg-field"><strong>' + escapeHtml(c.field) + '</strong>: <del>' + escapeHtml(c.from) + '</del> ' + String.fromCharCode(8594) + ' <ins>' + escapeHtml(c.to) + '</ins></div>';
    }).join('');
    // The workflow's version before and after ("brief" on older changes).
    if (version) rows = '<div class="chg-note">Workflow v' + version.from + ' ' + String.fromCharCode(8594) + ' v' + version.to + '</div>' + rows;
    return '<div class="chg">' + rows + '</div>';
  }

  // ---- A workflow in three parts: its contract (what the system holds it
  // to: how it starts, its inputs, lookups, tools, model and result), its
  // brief (what the agent reads) and its evidence (how it's doing). ----
  var workflowsMeta = { policies: '', agentModel: '', messaging: null, agentTools: null, limits: null };
  var RSQ = String.fromCharCode(8217);
  var DOT = ' ' + String.fromCharCode(183) + ' ';

  // Where a workflow's approvals and questions go, as a phrase: its app
  // (the contract's address), or the agent's messaging app.
  function workflowDecisionsTo(w) {
    if (w.delivery && w.delivery.decisions_to === 'callback') return 'your app (' + escapeHtml(w.delivery.callback_url) + ')';
    return 'the agent' + String.fromCharCode(8217) + 's messaging app';
  }

  // Where the agent's approvals go by name ("Telegram", "Webhook"), or
  // null with none.
  function workflowChatName() {
    return workflowsMeta.messaging ? (APP_NAMES[workflowsMeta.messaging] || workflowsMeta.messaging) : null;
  }
  // Its chat app by name, for messages people read (Slack, Telegram or
  // Lark), or null.
  function workflowChatAppName() {
    return ['slack', 'telegram', 'lark'].indexOf(workflowsMeta.messaging) !== -1 ? workflowChatName() : null;
  }

  // Where it says it's worth improving (core/workflows.ts's
  // improveNudgeChannels): your app only by default when it has an address.
  function nudgeChannels(w) {
    var n = w.improveNudges || {};
    return { inbox: true, chat: n.chat !== false, app: typeof n.app === 'boolean' ? n.app : Boolean(w.delivery && w.delivery.callback_url), autoPublish: n.autoPublish === true };
  }

  // The Messaging tab's improving section, in words for whether fixes are
  // auto-published (adapters/http.ts's checkImproveNudge: a fix that goes
  // live is told to chat and your app; one that needs a person, everywhere).
  var LOCK_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  function nudgeText(auto) {
    var RSQ = String.fromCharCode(8217);
    var code = '<code>workflow.ready_to_improve</code>';
    return auto ? {
      title: 'When an improvement goes live',
      short: 'A fix that went live by itself, or one that needs you',
      hint: 'Auto-improve is on: a fix that passes its checks goes live by itself. You' + RSQ + 're told when one does, and asked only when one needs you: it didn' + RSQ + 't pass its checks or has a question. A version that gets worse is put back by itself, and you' + RSQ + 're told.',
      inbox: 'A row when a fix needs you, until it' + RSQ + 's published or someone says not now. Fixes that went live are in Versions.',
      chat: 'A message when a fix goes live, saying what changed; and when one needs you, with a link to review it.',
      app: 'A signed ' + code + ' event when a fix goes live (with its version) or needs you, to its address and the agent' + RSQ + 's webhook. On by default once it has an address.',
    } : {
      title: 'When an improvement is ready',
      short: 'A fix drafted from feedback and tested, for you to review',
      hint: 'LoopEngine suggests changes from the feedback, puts them in the draft, adds the runs behind them as test cases and tests the draft, then tells you how it did, so you only review and publish. A draft someone saved is never replaced.',
      inbox: 'A row that opens the tested draft, until it' + RSQ + 's published or someone says not now.',
      chat: 'A message saying how the draft did, with a link to review and publish it.',
      app: 'A signed ' + code + ' event to its address, and to the agent' + RSQ + 's webhook. On by default once it has an address.',
    };
  }

  // Its Messaging tab: where every run's messages go, however it starts,
  // moment by moment (a run starts, stops for an approval or question,
  // finishes or fails; and the workflow is worth improving), each with the
  // same three places: the Inbox, the agent's messaging app and your app.
  // What can't be turned off is shown on and locked: the Inbox keeps every
  // run (web/inbox-admin.ts). Your app's switches need its address, below;
  // what each sends is core/run-callbacks.ts's appGets.
  function workflowMessagesHtml(w, agentName) {
    var d = draftedDelivery(w) || w.delivery || {};
    var RSQ = String.fromCharCode(8217);
    var chatName = workflowChatName();
    var chat = workflowChatAppName();
    var chatTxt = escapeHtml(chatName || '');
    var hasUrl = Boolean(d.callback_url);
    var nudges = nudgeChannels(w);
    var appsHref = '?agent=' + encodeURIComponent(agentName) + '&amp;tab=messaging';
    // Without app_events: every decision, finish and failure, and the start
    // only when your app answers the decisions (appGets).
    var appOn = function (ev) {
      if (ev === 'decisions' && d.decisions_to === 'callback') return true;
      if (d.app_events) return d.app_events.indexOf(ev) !== -1;
      return ev === 'started' ? d.decisions_to === 'callback' : true;
    };
    var sw = function (name, on, label, disabled, title) {
      return '<input type="checkbox" class="wfm-switch" name="' + name + '"' + (on ? ' checked' : '') + (disabled ? ' disabled' : '') + (title ? ' title="' + escapeHtml(title) + '"' : '') + ' aria-label="' + label + '">';
    };
    // The Inbox keeps every run: said, not a switch that can't move.
    var locked = function (label) { return '<span class="wfm-always" title="The Inbox keeps every run, so this can' + RSQ + 't be turned off" aria-label="' + label + '">' + LOCK_ICON + 'Always</span>'; };
    var appSw = function (name, ev, label) { return sw(name, hasUrl && appOn(ev), label, !hasUrl, hasUrl ? '' : 'Give your app' + RSQ + 's address under For developers first'); };
    // Webhooks saved with settings of their own: their runs use those.
    var own = (w.triggers || []).filter(function (t) { return t.callback || t.decisions_to || t.chat_notice || t.result_to_chat; });
    // One table: each moment of a run (a row) by where it can go (a column).
    var tr = function (label, hint, inbox, chatCell, app, cls, labelCls) {
      return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><th scope="row"><span class="wfm-k' + (labelCls ? ' ' + labelCls : '') + '">' + label + '</span>' + (hint ? '<span class="hint">' + hint + '</span>' : '') + '</th>' +
        '<td>' + inbox + '</td><td>' + chatCell + '</td><td>' + app + '</td></tr>';
    };
    var tip = function (text) { return escapeHtml(text); };
    return '<form class="wf-msg-form wfm">' +
      (draftedDelivery(w) ? draftNoteHtml('Where messages go is changed in the draft: runs follow the published setting until then.') : '') +
      // A column that can't be used yet is left out: the messaging app's
      // until one is connected, your app's until it has an address.
      '<table class="wfm-grid' + (chatName ? '' : ' wfm-no-chat') + (hasUrl ? '' : ' wfm-no-app') + '"><thead><tr><th></th><th>Inbox</th><th>' + (chatName ? chatTxt : 'Messaging app') + '</th><th>Your app</th></tr></thead><tbody>' +
        tr('When a run starts', 'A heads-up that it has begun', locked('Inbox: always on'),
          sw('msgNoticeOn', Boolean(chat && d.chat_notice), 'Post a note when a run starts', !chat, chat ? 'A short note that it began' : ''),
          appSw('appStarted', 'started', 'Tell your app when a run starts (run.started)')) +
        tr('Approvals and questions', 'When it needs your OK, or an answer, to go on', locked('Inbox: always on'),
          sw('decideChat', Boolean(chatName) && !d.decisions_to, 'Send approvals and questions to the messaging app', !chatName, chatName ? 'Posted there, to answer there' : ''),
          appSw('appDecisions', 'decisions', 'Tell your app about approvals and questions (run.awaiting_approval); with the messaging app off, it answers them through the API')) +
        tr('When it finishes or fails', 'Its result, or what went wrong', locked('Inbox: always on'),
          sw('msgResult', Boolean(chatName && d.result_to_chat), 'Post each result', !chatName, chatName ? 'Its result, with Good and Needs work links' : ''),
          appSw('appFinished', 'finished', 'Tell your app when a run finishes or fails (run.done, run.failed)')) +
        // Worded for whether fixes are auto-published; saved as switched.
        tr(nudgeText(nudges.autoPublish).title, '<span class="wf-msg-nudges-short">' + nudgeText(nudges.autoPublish).short + '</span>', locked('Inbox: always on, a row to review the fix'),
          sw('nudgeChat', Boolean(chatName) && nudges.chat, 'Tell the messaging app', !chatName, chatName ? tip('A message saying how the fix did') : ''),
          sw('nudgeApp', nudges.app, 'Tell your app', false, tip('A signed workflow.ready_to_improve event')), 'wf-msg-nudges', 'wf-msg-nudges-h') +
      '</tbody></table>' +
      (chat ? '<label class="wf-msg-notice"' + (d.chat_notice ? '' : ' hidden') + '><span class="wfm-k">Note posted when a run starts</span><input name="msgNotice" maxlength="1000" placeholder="' + escapeHtml(w.title) + ' started" value="' + escapeHtml(d.chat_notice || '') + '"><span class="hint">{{name}} puts in an input' + RSQ + 's value, e.g. {{topic}}.</span></label>' : '') +
      (chatName ? '' : '<p class="hint wfm-note">No messaging app yet: <a href="' + appsHref + '">connect Slack, Telegram or Lark</a> to use that column.</p>') +
      '<p class="hint wfm-note wfm-needs-url"' + (hasUrl ? ' hidden' : '') + '>Your own app can get these too: give its address under <a href="#" class="wf-link wf-to-dev">For developers</a>, below.</p>' +
      (own.length
        ? '<div class="wf-msg-own">' + own.map(function (t) {
            return '<p class="hint" style="margin:0">The ' + escapeHtml(t.name) + ' webhook has settings of its own, so its runs use those instead. ' +
              '<button type="button" class="wf-msg-clear-hook" data-trigger="' + escapeHtml(t.trigger_id) + '">Use these instead</button></p>';
          }).join('') + '</div>'
        : '') +
      '<div class="wf-msg-foot"><span class="hint wf-msg-result" role="status"></span></div>' +
      '</form>';
  }

  // For developers, folded at the foot of Overview: starting a run from
  // code (the API), the address its updates go to in your own app, and
  // its id. Its address saves as it's changed, like the switches above.
  function workflowDevHtml(w, name) {
    var d = draftedDelivery(w) || w.delivery || {};
    var RSQ = String.fromCharCode(8217);
    return '<details class="wf-section wf-dev"><summary class="wf-ov-head"><h4 class="wf-sub">For developers</h4><span class="hint">Start runs from your code, and send its updates to your own app</span></summary>' +
      '<div class="wf-dev-body">' +
        '<div class="wf-dev-part"><span class="wfm-k">Start a run from your app (API)</span><span class="hint">Call this address with an API key.</span>' + workflowApiHtml(w, name) + '</div>' +
        '<label class="wf-dev-part wfm-app"><span class="wfm-k">Send updates to your own app</span>' +
          '<span class="hint wfm-app-what">If your team has its own app or backend, LoopEngine can send it this workflow' + RSQ + 's updates: the ones switched on in the <b>Your app</b> column above. Give the web address (webhook URL) it should receive them at. No app of your own? Leave it empty.</span>' +
          '<input class="wf-dev-url" name="msgUrl" inputmode="url" placeholder="https://your-app.com/hooks/loopengine" value="' + escapeHtml(d.callback_url || '') + '">' +
          '<span class="hint wf-dev-url-status" role="status"></span></label>' +
        '<details class="wfm-app-how"><summary>How your app receives them</summary><p class="hint">Each update is a <code>POST</code> with a JSON body: the event (<code>run.started</code>, <code>run.awaiting_approval</code>, <code>run.done</code>, <code>run.failed</code> or <code>workflow.ready_to_improve</code>) and the run. ' +
          'It' + RSQ + 's signed: the <code>X-LoopEngine-Signature</code> header is <code>t=&lt;time&gt;,v1=&lt;HMAC-SHA256 of "&lt;time&gt;.&lt;body&gt;"&gt;</code> with your workspace' + RSQ + 's callback secret (<a href="/runs/callback-secret" target="_blank" rel="noopener">see it</a>), so your app can check it came from here. Only https addresses on the public internet are accepted.</p></details>' +
        '<div class="wf-dev-part"><span class="wfm-k">Workflow ID</span><span><code>' + escapeHtml(w.id) + '</code> <span class="hint">used by the API, schedules and webhooks</span></span></div>' +
      '</div></details>';
  }

  // Its Triggers tab: the four ways a run starts, each in its own box
  // with what it is: Run now, a schedule, a webhook, the API.
  function workflowTriggersHtml(w, name, params) {
    var schedules = workflowScheduleItemsHtml(w, name);
    var hasHooks = Boolean(w.webhooks || w.webhooksWaiting || w.webhooksOff);
    var way = function (key, title, what, body) {
      return '<section class="wf-way wf-way-' + key + '"' + '><h4>' + title + '</h4><p class="wf-way-what">' + what + '</p>' + body + '</section>';
    };
    return '<div class="wf-ways">' +
      way('run', 'Run now', 'Starts a run right away. Follow it in Runs.', workflowRunBarHtml(w, params)) +
      way('schedule', 'Schedule', 'Runs it on a timer, like every day at 9:00.',
        (schedules || '<p class="hint" style="margin:0">None yet.</p>') +
        '<div><button type="button" class="workflow-add-schedule">+ Schedule</button></div>') +
      way('webhook', 'When another app says so', 'Stripe, GitHub, Shopify or your own app calls a private address (a webhook) when something happens, and each call starts a run.',
        '<div class="workflow-hooks"></div>' +
        (hasHooks ? '' : '<p class="hint wf-hooks-none" style="margin:0">None yet.</p>') +
        '<div class="workflow-hooks-add"' + (w.webhooksWaiting ? ' hidden' : '') + '><button type="button" class="workflow-hooks-btn">+ Webhook</button></div>') +
      // Starting it from code is under For developers.
      '</div>';
  }


  // Its instructions as text, each $input marked (no regular expression:
  // this script can't hold a backslash).
  function instructionsHtml(text) {
    var out = '';
    var s = String(text || '');
    var isStart = function (c) { return (c >= 'a' && c <= 'z') || c === '_'; };
    var isPart = function (c) { return isStart(c) || (c >= '0' && c <= '9'); };
    for (var i = 0; i < s.length; i++) {
      if (s.charAt(i) === '$' && isStart(s.charAt(i + 1))) {
        var j = i + 1;
        while (j < s.length && isPart(s.charAt(j))) j++;
        out += '<mark class="wf-var">' + escapeHtml(s.slice(i, j)) + '</mark>';
        i = j - 1;
      } else out += escapeHtml(s.charAt(i));
    }
    return out;
  }

  // The Workflow tab, first: what it is. Its instructions in full (what
  // the agent is told on every run), its inputs, how it starts, its
  // result and where that goes, what every run is held to, and the
  // shared policies it reads.
  function workflowOverviewHtml(w, name, params) {
    var inputs = Object.keys(w.parameters || {});
    // The draft's inputs, when it changes them (this tab shows what's published).
    var drafted = w.draft && w.draft.fields && w.draft.fields.parameters;
    var draftInputs = Boolean(drafted) && JSON.stringify(drafted) !== JSON.stringify(w.parameters || {});
    var head = function (title, extra) { return '<div class="wf-ov-head"><h4 class="wf-sub">' + title + '</h4>' + (extra || '') + '</div>'; };
    return '<section class="wf-section wf-ov-instr">' + head('Instructions', '<span class="hint">What the agent is told on every run</span><button type="button" class="wf-ov-edit">Edit</button>') +
        '<div class="wf-ov-text">' + instructionsHtml(w.instructions) + '</div></section>' +
      workflowModelHtml(w) +
      workflowToolsHtml(w) +
      '<section class="wf-section wf-ov-io">' + head('Inputs and reply', '<span class="hint">What a run is given, and what it gives back</span>') +
      '<div class="le-grid wf-ov-facts">' +
        '<div class="wf-ov-fact"><span class="wf-ov-k">Inputs' + (draftInputs ? ' <span class="le-pill warn" title="The published inputs are shown; Edit draft shows the draft' + RSQ + 's">Changed in the draft</span>' : '') + '</span>' + (inputs.length
          ? '<ul class="wf-ov-inputs">' + inputs.map(function (k) {
              var p = w.parameters[k] || {};
              return '<li><code>' + escapeHtml(k) + '</code>' + (p.required ? '<span class="le-pill neutral">required</span>' : '') + (p.description ? '<span class="hint">' + escapeHtml(p.description) + '</span>' : '') + '</li>';
            }).join('') + '</ul>'
          : '<span class="wf-ov-v">None: it does the same thing every run.</span>') + '</div>' +
        '<div class="wf-ov-fact"><span class="wf-ov-k">What it replies with</span>' + (w.output
            ? '<span class="wf-ov-v wf-ov-quote">' + escapeHtml(w.output) + '</span>'
            : '<span class="wf-ov-v">Its own words: no set format.</span>') + '</div>' +
      '</div>' +
      workflowBriefHtml(w) + '</section>';
  }

  // The model its runs use: its own, or the agent's; changed in its editor.
  function workflowModelHtml(w) {
    // The draft's model, when it changes it: what Change saved, marked Draft.
    var draftFields = w.draft && w.draft.fields;
    var drafted = Boolean(draftFields && draftFields.model !== undefined && JSON.stringify(draftFields.model || null) !== JSON.stringify(w.model || null));
    if (drafted) w = Object.assign({}, w, { model: draftFields.model });
    var own = w.model && w.model.model;
    var agentModel = workflowsMeta.agentModel || '';
    var parts = own ? [w.model.provider, w.model.model] : agentModel.split(' ');
    var provider = parts[0] || '';
    var model = parts.slice(1).join(' ') || agentModel || 'Not set';
    return '<section class="wf-section wf-model"><div class="wf-ov-head"><h4 class="wf-sub">Model</h4><span class="hint">What each run thinks with</span><button type="button" class="wf-model-change">Change</button></div>' +
      '<div class="wf-model-row">' + (drafted ? '<span class="le-pill warn" title="Changed in the draft: runs use the published model until it' + String.fromCharCode(8217) + 's published">Draft</span>' : '') + '<span class="wf-model-name">' + escapeHtml(model) + '</span>' + (provider ? '<span class="le-pill neutral">' + escapeHtml(provider) + '</span>' : '') +
        '<span class="hint">' + (own ? 'This workflow' + String.fromCharCode(8217) + 's own, instead of the agent' + String.fromCharCode(8217) + 's (' + escapeHtml(agentModel) + ').' : 'The agent' + String.fromCharCode(8217) + 's model. Set one for this workflow alone with Change.') + '</span></div>' +
      '</section>';
  }

  // Whether text names tool n (core/workflows.ts's namesTool): a compound
  // name (issue_refund) as a whole word; a plain word (search) only in
  // backticks.
  function textNamesTool(text, n) {
    text = text || '';
    var tick = String.fromCharCode(96);
    if (!/[_.-]/.test(n)) return text.indexOf(tick + n + tick) !== -1;
    for (var at = text.indexOf(n); at !== -1; at = text.indexOf(n, at + 1)) {
      if (!/[A-Za-z0-9_]/.test(text.charAt(at - 1)) && !/[A-Za-z0-9_]/.test(text.charAt(at + n.length))) return true;
    }
    return false;
  }
  var TOOL_DECISION = { allow: 'Runs on its own', ask: 'Asks you first', deny: 'Never runs' };
  function tokensText(n) { return n >= 1000 ? (Math.round(n / 100) / 10).toLocaleString() + 'k' : String(n); }
  // The agent's tools by the app or ability each comes from, in order:
  // its own first, then apps and abilities by name, other agents last.
  function toolGroups(tools) {
    var order = [];
    var by = {};
    tools.forEach(function (t) {
      var g = t.group || 'Its own tools';
      if (!by[g]) { by[g] = { name: g, kind: t.kind || 'own', icon: t.icon, tools: [] }; order.push(g); }
      by[g].tools.push(t);
    });
    var rank = function (g) { return by[g].kind === 'own' ? 0 : by[g].kind === 'agent' ? 2 : 1; };
    order.sort(function (a, b) { return rank(a) - rank(b) || a.localeCompare(b); });
    return order.map(function (g) { return by[g]; });
  }
  var TOOL_KIND = { app: 'App', ability: 'App', composio: 'Via Composio', own: 'Built for this agent', agent: 'Another agent' };
  var TOOL_KIND_ICON = {
    app: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2v6"/><path d="M15 2v6"/><path d="M6 8h12v4a6 6 0 0 1-12 0z"/><path d="M12 18v4"/></svg>',
    ability: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 3 7v10l9 5 9-5V7z"/><path d="m3 7 9 5 9-5"/><path d="M12 12v10"/></svg>',
    own: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/></svg>',
    agent: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V4"/><circle cx="9" cy="14" r="1"/><circle cx="15" cy="14" r="1"/></svg>',
  };
  // A group's logo, or its kind's icon when it has none or it won't load.
  function toolGroupHeadHtml(g, extra) {
    var fallback = TOOL_KIND_ICON[g.kind] || TOOL_KIND_ICON.app;
    var img = g.icon ? '<img src="' + escapeHtml(g.icon) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' : '';
    return '<span class="wf-gi" aria-hidden="true">' + fallback + img + '</span><span class="wf-gname">' + escapeHtml(g.name) + '</span>' +
      '<span class="wf-gkind">' + (TOOL_KIND[g.kind] || '') + '</span>' + (extra || '');
  }
  // Which of the agent's tools its runs are offered (core/workflows.ts's
  // workflowToolNames): its list and those its instructions name; every
  // tool when it has no list. Reflects any tool changes saved in the draft.
  function sameToolList(a, b) {
    if (!a && !b) return true;
    if (!a || !b || a.length !== b.length) return false;
    var sa = a.slice().sort(), sb = b.slice().sort();
    for (var i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) return false;
    return true;
  }
  function effectiveAllowedTools(w) {
    if (w.draft && w.draft.fields && w.draft.fields.allowedTools !== undefined) {
      return w.draft.fields.allowedTools || null;
    }
    return w.allowedTools || null;
  }
  function hasDraftedTools(w) {
    return Boolean(w.draft && w.draft.fields && w.draft.fields.allowedTools !== undefined && !sameToolList(w.draft.fields.allowedTools || null, w.allowedTools || null));
  }
  function effectiveInstructions(w) {
    return (w.draft && w.draft.fields && w.draft.fields.instructions !== undefined) ? w.draft.fields.instructions : w.instructions;
  }
  function offeredTools(w) {
    var all = workflowsMeta.agentTools || [];
    var allowed = effectiveAllowedTools(w);
    if (!allowed) return all;
    var listed = {};
    allowed.forEach(function (n) { listed[n] = true; });
    var instr = effectiveInstructions(w);
    return all.filter(function (t) { return listed[t.name] || textNamesTool(instr, t.name); });
  }
  function sumTokens(tools) { return tools.reduce(function (n, t) { return n + (t.tokens || 0); }, 0); }

  // The Workflow tab's Tools: what each run is offered, by app, with what
  // their definitions add to every model call; Choose tools to change it.
  function workflowToolsHtml(w) {
    var all = workflowsMeta.agentTools || [];
    var head = '<div class="wf-ov-head"><h4 class="wf-sub">Tools</h4><span class="hint">What each run can use</span>' + (all.length ? '<button type="button" class="wf-tools-choose">Choose tools</button>' : '') + '</div>';
    if (!all.length) return '<section class="wf-section wf-tools">' + head + '<p class="hint" style="margin:0">The agent has no tools yet. Add apps or abilities on its <a href="?agent=' + encodeURIComponent(currentName) + '&amp;tab=abilities">Apps</a> tab.</p></section>';
    var allowed = effectiveAllowedTools(w);
    var offered = offeredTools(w);
    var draftNote = hasDraftedTools(w) ? draftNoteHtml('These tools are changed in the draft: live runs keep the published tools until then.') : '';
    var body;
    if (!allowed) {
      body = '<div class="wf-tools-all-note"><span>Each run is offered <b>all ' + all.length + '</b> of the agent' + RSQ + 's tools, about ' + tokensText(sumTokens(all)) + ' tokens on every model call.</span>' +
        '<button type="button" class="primary wf-tools-only">Use only the tools it needs</button></div>' +
        '<p class="hint" style="margin:0">Picks the tools its instructions name. Fewer tools make each run cheaper and the model less likely to pick the wrong one; you can add more any time.</p>';
    } else {
      // Each app a card: its header, then its tools, each a button that
      // says what it does (on hover, and in full when clicked).
      var chips = toolGroups(offered).map(function (g) {
        var of = (workflowsMeta.agentTools || []).filter(function (t) { return (t.group || 'Its own tools') === g.name; }).length;
        return '<div class="wf-tools-group"><div class="wf-tools-app">' + toolGroupHeadHtml(g, '<span class="hint">' + g.tools.length + ' of its ' + of + ' tool' + (of === 1 ? '' : 's') + '</span>') + '</div>' +
          '<div class="wf-tools-chips">' + g.tools.map(function (t) {
            var desc = t.description || 'No description.';
            var tip = desc.length > 200 ? desc.slice(0, 200).replace(/\\s+\\S*$/, '') + String.fromCharCode(8230) + ' (click for more)' : desc;
            return '<button type="button" class="wf-tool wf-tool-btn ' + escapeHtml(t.decision) + '" data-tool="' + escapeHtml(t.name) + '" data-tip="' + escapeHtml(tip) + '" aria-expanded="false"><span class="wf-tool-dot" aria-hidden="true"></span>' + escapeHtml(t.name) + '</button>';
          }).join('') + '</div><div class="wf-tool-info" hidden></div></div>';
      }).join('');
      var n = offered.length;
      body = (chips ? '<div class="wf-tools-groups">' + chips + '</div>' : '<p class="hint" style="margin:0">None of the agent' + RSQ + 's tools: it only writes, decides and asks you.</p>') +
        // The cost in tokens on pointing: it matters to few.
        '<div class="wf-tools-foot"><p class="hint wf-tools-sum" title="' + escapeHtml('About ' + tokensText(sumTokens(offered)) + ' tokens of tool definitions per model call' + (all.length > n ? ' (all ' + all.length + ' would be ' + tokensText(sumTokens(all)) + ')' : '') + '. Fewer tools: cheaper runs, and fewer wrong picks.') + '">Uses <b>' + n + '</b> of the agent' + RSQ + 's ' + all.length + ' tools.</p>' +
        '<p class="hint wf-tools-legend"><span class="wf-tool allow"><span class="wf-tool-dot"></span>runs on its own</span><span class="wf-tool ask"><span class="wf-tool-dot"></span>asks you first</span><span class="wf-tool deny"><span class="wf-tool-dot"></span>never runs</span><span>It can always ask you a question.</span></p></div>';
    }
    return '<section class="wf-section wf-tools">' + head + draftNote + body + '<div class="wf-tp" hidden></div></section>';
  }

  // Choose tools: every tool the agent has, by app, to tick; those its
  // instructions name stay on. Counts and tokens follow the ticks.
  // Each app folds: its header (tick it for all its tools, click it to
  // open) is always in view, so no app's list is a long scroll away.
  // Searching opens every app with a match.
  function toolPickerHtml(w, picked, filter, expanded) {
    var all = workflowsMeta.agentTools || [];
    var f = (filter || '').toLowerCase();
    var instr = effectiveInstructions(w);
    var allowed = effectiveAllowedTools(w);
    expanded = expanded || {};
    var groups = toolGroups(all).map(function (g) {
      var shown = g.tools.filter(function (t) { return !f || (t.name + ' ' + (t.description || '') + ' ' + g.name).toLowerCase().indexOf(f) !== -1; });
      if (!shown.length) return '';
      var on = g.tools.filter(function (t) { return picked[t.name] || textNamesTool(instr, t.name); }).length;
      var open = Boolean(f) || Boolean(expanded[g.name]);
      var head = '<div class="wf-tp-ghead"><input type="checkbox" class="wf-tp-gcheck" data-group="' + escapeHtml(g.name) + '"' + (on === g.tools.length ? ' checked' : on ? ' data-some="1"' : '') + ' aria-label="All of ' + escapeHtml(g.name) + '">' +
        '<button type="button" class="wf-tp-gtoggle" data-group="' + escapeHtml(g.name) + '" aria-expanded="' + open + '"><span class="wf-tp-chev" aria-hidden="true"></span>' +
          toolGroupHeadHtml(g, '<span class="hint">' + (f ? shown.length + ' match' + (shown.length === 1 ? '' : 'es') + DOT : '') + on + ' of ' + g.tools.length + ' on</span>') + '</button></div>';
      if (!open) return '<div class="wf-tp-group">' + head + '</div>';
      return '<div class="wf-tp-group is-open">' + head +
        shown.map(function (t) {
          var fixed = textNamesTool(instr, t.name);
          return '<label class="wf-tp-tool' + (fixed ? ' is-fixed' : '') + '"><input type="checkbox" class="wf-tp-check" data-tool="' + escapeHtml(t.name) + '"' + (picked[t.name] || fixed ? ' checked' : '') + (fixed ? ' disabled' : '') + '>' +
            '<span class="wf-tp-main"><span class="wf-tp-name"><code>' + escapeHtml(t.name) + '</code><span class="wf-tool ' + escapeHtml(t.decision) + '"><span class="wf-tool-dot"></span>' + (TOOL_DECISION[t.decision] || escapeHtml(t.decision)) + '</span>' + (fixed ? '<span class="hint">named in its instructions</span>' : '') + '</span>' +
            (t.description ? '<span class="hint wf-tp-desc">' + escapeHtml(t.description) + '</span>' : '') + '</span></label>';
        }).join('') + '</div>';
    }).join('');
    var chosen = all.filter(function (t) { return picked[t.name] || textNamesTool(instr, t.name); });
    return '<div class="wf-tp-bar">' + (all.length > 8 ? '<input type="search" class="wf-tp-filter" placeholder="Search tools" aria-label="Search tools" value="' + escapeHtml(filter || '') + '">' : '') +
        '<button type="button" class="wf-tp-named">Only what its instructions name</button><button type="button" class="wf-tp-every">Select all</button></div>' +
      '<div class="wf-tp-list">' + (groups || '<p class="hint" style="margin:6px">No tool matches.</p>') + '</div>' +
      '<div class="wf-tp-foot"><span class="hint wf-tp-count"><b>' + chosen.length + ' of ' + all.length + '</b> tools' + DOT + 'about ' + tokensText(sumTokens(chosen)) + ' tokens per model call</span>' +
        '<span class="wf-tp-actions"><button type="button" class="wf-tp-cancel">Cancel</button><button type="button" class="primary wf-tp-save">Save to draft</button></span></div>' +
      '<p class="hint" style="margin:0">Saved to the draft ' + String.fromCharCode(8212) + ' live runs keep using the published tools until you publish. Permissions are set on the agent' + RSQ + 's Permissions tab.' + (allowed ? ' <button type="button" class="wf-link wf-tp-all">Offer every tool instead</button>' : '') + '</p>';
  }

  // The shared policies every workflow reads, and the message it was
  // first asked for in.
  function workflowBriefHtml(w) {
    var policies = workflowsMeta.policies;
    return (policies
        ? '<details class="wf-original"><summary>Shared policies, read by every workflow</summary><div class="workflow-steps-text">' + escapeHtml(policies) + '</div><p class="hint" style="margin:6px 0 0">Change them in <a href="/config?section=settings">Settings</a>.</p></details>'
        : '<p class="hint" style="margin:0">No shared policies yet. Rules every workflow should follow, like your refund window or who signs messages, go in <a href="/config?section=settings">Settings</a>, so you write them once.</p>') +
      (w.originalRequest ? '<details class="wf-original"><summary>Original message</summary><div class="workflow-steps-text">' + escapeHtml(w.originalRequest) + '</div></details>' : '');
  }


  // The Activity tab: its execution history over the last 30 days (runs
  // per day, failures, approvals, time and cost), then its runs, each a
  // card with the workflow version it ran and View trace. A trace takes
  // the tab's place: the run's execution details, then its execution
  // trace, step by step (see workflowTraceHtml).
  function workflowActivityHtml(w, runsHtml, name) {
    if (!workflowPageId) {
      return '<section class="wf-section"><h4 class="wf-sub">Latest runs</h4>' +
        (runsHtml ? '<ul class="wf-run-lines">' + runsHtml + '</ul>' : '<p class="hint" style="margin:0">No runs yet.</p>') + '</section>';
    }
    var loading = '<p class="hint" style="margin:0">Loading' + String.fromCharCode(8230) + '</p>';
    var auditHref = '/audit?agent=' + encodeURIComponent(name) + '&workflow=' + encodeURIComponent(w.id);
    return '<div class="wf-act-main">' +
        '<section class="wf-section wf-health">' + loading + '</section>' +
        '<section class="wf-section"><div class="wf-runs-head"><h4 class="wf-sub">Runs <span class="hint wf-runs-count"></span></h4>' +
          '<div class="le-seg wf-run-filter" role="group" aria-label="Show runs" hidden></div>' +
          '<span class="wf-runs-links"><a href="/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(w.id) + '/audit/report" title="A report of its runs, versions and changes, to share or print">Report</a>' +
          '<a href="' + auditHref + '" title="Who changed this workflow, and when, in Audit">Change history</a></span></div>' +
          '<div class="wf-runs">' + loading + '</div></section>' +
      '</div>' +
      // A run opens over the list, which stays as it was underneath.
      '<dialog class="wf-trace-dialog" aria-label="Run"><div class="wf-trace"></div></dialog>';
  }

  var RUN_PILLS = { done: ['good', 'Done'], error: ['bad', 'Failed'], awaiting_approval: ['ask', 'Waiting'], running: ['accent', 'Running'] };
  var RUN_SOURCES = { console: 'Run now', api: 'API', schedule: 'Schedule', webhook: 'Webhook', assignment: 'Assigned', chain: 'Another workflow' };
  function runPillHtml(status) {
    var p = RUN_PILLS[status] || ['', status];
    return '<span class="le-pill ' + p[0] + '">' + p[1] + '</span>';
  }
  function runWhen(iso) {
    return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function runVersionOf(r) {
    return r.versions ? (r.versions.workflow || r.versions.brief || null) : null;
  }

  // Its runs in the Summary's range and version, newest first, 50 at a
  // time: a filter by how they ended (counts for the whole range), then a
  // row per run that opens it (its result and trace).
  var RUN_FILTERS = [['', 'All'], ['done', 'Done'], ['error', 'Failed'], ['awaiting_approval', 'Waiting'], ['running', 'Running']];
  function loadWorkflowRuns(name, card, base) {
    var box = card.querySelector('.wf-runs');
    if (!box) return;
    var w = workflowsById[card.dataset.workflow];
    var filter = card.querySelector('.wf-run-filter');
    var state = card._runs = { status: (card._runs && card._runs.status) || '', offset: 0 };
    var draw = function (append) {
      var want = activityQuery() + (state.status ? '&status=' + state.status : '') + '&offset=' + state.offset;
      if (!append) box.style.opacity = '0.5';
      fetch(base + '/runs?' + want, { headers: { accept: 'application/json' } })
        .then(function (r) { return r.ok ? r.json() : r.json().then(function (b) { throw new Error(b.error || 'HTTP ' + r.status); }); })
        .then(function (data) {
          if (card._runs !== state) return;
          box.style.opacity = '';
          var runs = data.runs || [];
          var counts = data.counts || {};
          var all = data.all != null ? data.all : runs.length;
          var count = card.querySelector('.wf-runs-count');
          if (count) count.textContent = all ? all + ' in ' + rangeWords() : '';
          if (filter) {
            filter.innerHTML = RUN_FILTERS.filter(function (f) { return !f[0] || counts[f[0]]; }).map(function (f) {
              return '<button type="button" data-run-filter="' + f[0] + '" aria-pressed="' + (f[0] === state.status) + '">' + f[1] + ' <span class="wf-run-filter-n">' + (f[0] ? counts[f[0]] : all) + '</span></button>';
            }).join('');
            filter.hidden = !all;
          }
          var rows = runs.map(function (r) { return runCardHtml(w, r); }).join('');
          var more = data.total != null && state.offset + runs.length < data.total
            ? '<button type="button" class="wf-runs-more">Show more (' + (data.total - state.offset - runs.length) + ' more)</button>' : '';
          var list = box.querySelector('.wf-run-rows');
          if (append && list) {
            list.insertAdjacentHTML('beforeend', rows);
            var oldMore = box.querySelector('.wf-runs-more');
            if (oldMore) oldMore.remove();
            if (more) box.insertAdjacentHTML('beforeend', more);
          } else {
            box.innerHTML = runs.length ? '<ol class="wf-run-rows">' + rows + '</ol>' + more
              : '<div class="ab-empty">' + (all ? 'None of these in ' + rangeWords() + '.' : 'No runs in ' + rangeWords() + (healthVersion ? ' of this version' : '') + '. Start one from Triggers (Run now), an app, a schedule or a webhook.') + '</div>';
          }
        })
        .catch(function (err) { box.style.opacity = ''; box.innerHTML = '<p class="error">Could not load its runs: ' + escapeHtml(err.message) + '</p>'; });
    };
    state.draw = draw;
    draw(false);
    if (box.dataset.wired) return;
    box.dataset.wired = '1';
    box.addEventListener('click', function (ev) {
      var more = ev.target.closest('.wf-runs-more');
      if (more) { more.disabled = true; card._runs.offset += 50; card._runs.draw(true); return; }
      var b = ev.target.closest('.wf-run-trace');
      if (!b) return;
      openRunTrace(name, card, b.getAttribute('data-run'));
    });
    if (filter) filter.addEventListener('click', function (ev) {
      var f = ev.target.closest('[data-run-filter]');
      if (!f) return;
      card._runs.status = f.dataset.runFilter;
      card._runs.offset = 0;
      card._runs.draw(false);
    });
  }

  var RUN_ICONS = {
    done: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5 9-10"/></svg>',
    error: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    awaiting_approval: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 7v5l3 2"/></svg>',
    running: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 3a9 9 0 1 0 9 9"/></svg>',
  };
  // A run as a row: how it ended, when and how it started, a line of its
  // result (or error), its inputs and version. The whole row opens it.
  function runCardHtml(w, r) {
    var version = runVersionOf(r);
    var values = r.params ? Object.keys(r.params).map(function (k) { return k + ': ' + r.params[k]; }).join(DOT) : '';
    var outcome = r.status === 'error' ? (r.error || 'Failed') : r.status === 'awaiting_approval' ? 'Waiting for your approval' : r.status === 'running' ? 'Running' + String.fromCharCode(8230) : (r.result || '');
    var took = r.finished_at ? healthTime(Date.parse(r.finished_at) - Date.parse(r.started_at)) : '';
    var label = (RUN_PILLS[r.status] || ['', r.status])[1];
    return '<li><button type="button" class="wf-run-row wf-run-trace is-' + escapeHtml(r.status) + '" data-run="' + escapeHtml(r.run_id) + '" data-status="' + escapeHtml(r.status) + '">' +
      '<span class="wf-run-ico" title="' + escapeHtml(label) + '">' + (RUN_ICONS[r.status] || '') + '</span>' +
      '<span class="wf-run-main">' +
        '<span class="wf-run-top"><strong>' + escapeHtml(runWhen(r.started_at)) + '</strong>' +
          '<span class="wf-run-meta">' + escapeHtml(RUN_SOURCES[r.source] || r.source || '') + (took ? DOT + escapeHtml(took) : '') + (version ? DOT + 'v' + version : '') + '</span></span>' +
        (outcome ? '<span class="wf-run-out">' + escapeHtml(outcome.split(String.fromCharCode(10)).join(' ').slice(0, 240)) + '</span>' : '') +
        runEvidenceHtml(w || {}, r) +
      '</span>' +
      (values ? '<span class="wf-run-in" title="' + escapeHtml(values) + '">' + escapeHtml(values.length > 40 ? values.slice(0, 40) + String.fromCharCode(8230) : values) + '</span>' : '') +
      '<span class="wf-run-go" aria-hidden="true">' + String.fromCharCode(8250) + '</span>' +
    '</button></li>';
  }

  // The run whose trace is open on each workflow's page, and its step, so
  // a redraw (a running run refreshing) keeps it open.
  var openTraces = {};
  if (workflowPageId && pageParams.get('run')) openTraces[workflowPageId] = { run: pageParams.get('run'), step: null };

  function setRunParam(runId) {
    var q = new URLSearchParams(location.search);
    // The tab underneath stays as it is: a run opens over any of them.
    if (runId) q.set('run', runId); else q.delete('run');
    history.replaceState(null, '', location.pathname + '?' + q.toString());
  }

  function openRunTrace(name, card, runId) {
    var id = card.dataset.workflow;
    var prev = openTraces[id];
    openTraces[id] = { run: runId, step: prev && prev.run === runId ? prev.step : null };
    setRunParam(runId);
    var dlg = card.querySelector('.wf-trace-dialog');
    var box = card.querySelector('.wf-trace');
    if (!dlg || !box) return;
    // Out of the Activity tab's panel, so it opens over whichever tab is shown.
    if (dlg.parentNode !== card) card.appendChild(dlg);
    if (!dlg.dataset.wired) {
      dlg.dataset.wired = '1';
      // Esc, a click outside or Close: back to the list just as it was.
      dlg.addEventListener('close', function () { forgetRunTrace(card); });
      dlg.addEventListener('click', function (ev) { if (ev.target === dlg) dlg.close(); });
    }
    if (!prev || prev.run !== runId || !box.innerHTML) box.innerHTML = '<p class="hint">Loading the run' + String.fromCharCode(8230) + '</p>';
    if (!dlg.open) dlg.showModal();
    // The run last opened stays marked in the list.
    card.querySelectorAll('.wf-run-row.is-last').forEach(function (r) { r.classList.remove('is-last'); });
    var row = card.querySelector('.wf-run-row[data-run="' + runId + '"]');
    if (row) row.classList.add('is-last');
    fetch('/agents/' + encodeURIComponent(name) + '/runs/' + encodeURIComponent(runId) + '/trace', { headers: { accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : r.json().then(function (b) { throw new Error(b.error || 'HTTP ' + r.status); }); })
      .then(function (t) {
        if (!openTraces[id] || openTraces[id].run !== runId) return;
        box.innerHTML = workflowTraceHtml(name, t);
        wireTrace(name, card, box, t);
      })
      .catch(function (err) {
        box.innerHTML = traceBarHtml(name, runId) + '<p class="error">Could not load the trace: ' + escapeHtml(err.message) + '</p>';
        wireTrace(name, card, box, null);
      });
  }

  function closeRunTrace(card) {
    var dlg = card.querySelector('.wf-trace-dialog');
    if (dlg && dlg.open) dlg.close();
    else forgetRunTrace(card);
  }
  function forgetRunTrace(card) {
    delete openTraces[card.dataset.workflow];
    setRunParam(null);
    var box = card.querySelector('.wf-trace');
    if (box) box.innerHTML = '';
  }

  // Back to the runs; the run's conversation in the Inbox; its record (the
  // run, every event in it, its trace, and the workflow version and
  // policies it ran under) or just its trace, as a file; and, for a run
  // that finished, saving it as an eval case.
  function traceBarHtml(name, runId, t) {
    return '<div class="wf-trace-bar"><button type="button" class="wf-trace-back" aria-label="Close">Close</button>' +
      '<span style="flex:1"></span><a class="wf-link" href="' + inboxHref(runId) + '">Open in Inbox</a>' +
      '<a class="wf-link" href="/inbox/cases/' + encodeURIComponent(runId) + '/export" download>Download record</a>' +
      '<a class="wf-link" href="/agents/' + encodeURIComponent(name) + '/runs/' + encodeURIComponent(runId) + '/trace" download="trace-' + escapeHtml(runId) + '.json">Download trace</a>' +
      (t && t.status === 'done' ? '<button type="button" class="wf-trace-save-case">Save as test case</button>' : '') + '</div>' +
      '<div class="wf-trace-case" hidden></div>';
  }

  var STEP_KINDS = {
    start: ['Run started', 'start'], end: ['Run finished', 'end'], prompt: ['Prompt', 'prompt'], model_call: ['Model call', 'model'],
    tool_call: ['Tool call', 'tool'], decision: ['Approval', 'person'], answer: ['Answer', 'person'], feedback: ['Feedback', 'person'],
  };
  function traceMs(ms) {
    if (ms == null) return String.fromCharCode(8212);
    if (ms < 1000) return Math.round(ms) + ' ms';
    return healthTime(ms);
  }
  function traceTokens(n) { return n == null ? String.fromCharCode(8212) : Number(n).toLocaleString(); }

  // The steps from start to end: the run starting (its input), each step
  // the trace kept, and the run ending (its output or error).
  function traceSteps(t) {
    var steps = [{ type: 'start', at: t.started_at, input: t.input }].concat(t.step_events || []);
    if (t.finished_at) steps.push({ type: 'end', at: t.finished_at, status: t.status, output: t.final_output_json != null ? t.final_output_json : t.final_output, error: t.error });
    return steps;
  }

  function stepTitle(s, t) {
    if (s.type === 'tool_call') return s.name;
    if (s.type === 'model_call') return s.model || (t.model && t.model.model) || 'Model';
    if (s.type === 'decision') return (s.approved ? (s.changed ? 'Approved as changed: ' : 'Approved: ') : 'Denied: ') + s.tool;
    if (s.type === 'answer') return s.question;
    if (s.type === 'feedback') return [s.verdict, s.edit ? (s.edit === 'none' ? 'used unedited' : s.edit + ' edits') : ''].filter(Boolean).join(', ') || 'Given';
    if (s.type === 'prompt') return s.resumed ? 'Resumed' : 'System prompt, tools and input';
    if (s.type === 'end') return s.status === 'error' ? 'Failed' : s.status === 'done' ? 'Done' : s.status;
    return RUN_SOURCES[t.source] || 'Started';
  }
  function stepFailed(s) {
    return Boolean(s.error) || (s.type === 'decision' && !s.approved) || (s.type === 'end' && s.status === 'error') || (s.type === 'tool_call' && /denied|error|fail/i.test(s.status || ''));
  }

  // A long text in a run: its first dozen lines, fading out, with Show
  // all; Copy; and, for a reply in markdown, Formatted and Raw. Wired once
  // on the run's popup (wireLongBlocks).
  function longBlockHtml(text, markdown) {
    var s = String(text == null ? '' : text);
    var lines = s.split(String.fromCharCode(10)).length;
    var long = lines > 12 || s.length > 1200;
    return '<div class="lb' + (long ? ' is-long' : '') + '">' +
      '<div class="lb-bar">' + (markdown ? '<span class="le-seg lb-modes"><button type="button" data-lb-mode="md" aria-pressed="true">Formatted</button><button type="button" data-lb-mode="raw" aria-pressed="false">Raw</button></span>' : '') +
        '<button type="button" class="lb-copy">Copy</button></div>' +
      '<div class="lb-body">' +
        (markdown ? '<div class="lb-md">' + renderMarkdownPreview(s) + '</div>' : '') +
        '<pre class="lb-raw"' + (markdown ? ' hidden' : '') + '>' + escapeHtml(s) + '</pre>' +
      '</div>' +
      (long ? '<button type="button" class="lb-more">Show all (' + lines + (lines === 1 ? ' line' : ' lines') + ')</button>' : '') +
    '</div>';
  }
  function wireLongBlocks(root) {
    if (root.dataset.lbWired) return;
    root.dataset.lbWired = '1';
    root.addEventListener('click', function (ev) {
      var t = ev.target.closest && ev.target.closest('.lb-more, .lb-copy, [data-lb-mode]');
      if (!t) return;
      var lb = t.closest('.lb');
      if (t.classList.contains('lb-more')) {
        var open = lb.classList.toggle('is-open');
        var n = (lb.querySelector('.lb-raw').textContent.split(String.fromCharCode(10))).length;
        t.textContent = open ? 'Show less' : 'Show all (' + n + (n === 1 ? ' line' : ' lines') + ')';
      } else if (t.classList.contains('lb-copy')) {
        var text = lb.querySelector('.lb-raw').textContent;
        var done = function () { t.textContent = 'Copied'; setTimeout(function () { t.textContent = 'Copy'; }, 1500); };
        if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, function () {}); else done();
      } else {
        var raw = t.dataset.lbMode === 'raw';
        lb.querySelectorAll('[data-lb-mode]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === t)); });
        lb.querySelector('.lb-md').hidden = raw;
        lb.querySelector('.lb-raw').hidden = !raw;
      }
    });
  }

  function workflowTraceHtml(name, t) {
    var steps = traceSteps(t);
    var start = Date.parse(t.started_at);
    var end = t.finished_at ? Date.parse(t.finished_at) : start;
    steps.forEach(function (s) { var e = Date.parse(s.at) + (s.duration_ms || 0); if (e > end) end = e; });
    var total = Math.max(1, end - start);
    var cost = t.cost || {};
    // Its model calls as the trace kept them, where usage wasn't recorded.
    var calls = (t.step_events || []).filter(function (s) { return s.type === 'model_call'; });
    var sum = function (k) { return calls.reduce(function (n, s) { return n + (s[k] || 0); }, 0); };
    var tokensIn = cost.input_tokens || sum('input_tokens');
    var tokensOut = cost.output_tokens || sum('output_tokens');
    var item = function (k, v) { return '<div class="wf-xd-item"><dt>' + k + '</dt><dd>' + v + '</dd></div>'; };
    var params = Object.keys((t.input && t.input.params) || {});
    // When it ran, then which version, how it started and how long it
    // took; below, the rest of what's known about it (nothing shown as a
    // dash).
    var when = new Date(t.started_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    var sub = [
      t.workflow_version ? '<a href="#" class="wf-xd-version" data-version="' + t.workflow_version + '">Version ' + t.workflow_version + '</a>' : 'From before versions',
      escapeHtml(RUN_SOURCES[t.source] || t.source || ''),
      t.finished_at ? 'took ' + escapeHtml(traceMs(t.duration_ms)) : 'still running',
    ].filter(Boolean);
    var details = '<section class="wf-xd">' +
      '<div class="wf-xd-head"><div class="wf-xd-title">' + runPillHtml(t.status) + '<h3>' + escapeHtml(when) + '</h3></div>' +
        '<div class="wf-xd-sub">' + sub.join(DOT) + '</div></div>' +
      '<dl class="wf-xd-grid">' +
        (t.model ? item('Model', escapeHtml((t.model.provider ? t.model.provider + ' ' : '') + t.model.model)) : '') +
        item('Steps', String(steps.length - (t.finished_at ? 2 : 1)) + ' <span class="hint">' + calls.length + ' model, ' + (t.tool_calls || []).length + ' tool</span>') +
        (tokensIn || tokensOut ? item('Tokens', traceTokens(tokensIn) + ' in' + DOT + traceTokens(tokensOut) + ' out') : '') +
        (cost.usd != null ? item('Cost', escapeHtml(healthCost(cost.usd))) : '') +
        item('Started', escapeHtml(new Date(t.started_at).toLocaleTimeString())) +
        (t.finished_at ? item('Finished', escapeHtml(new Date(t.finished_at).toLocaleTimeString())) : '') +
        item('Execution ID', '<code>' + escapeHtml(t.execution_id) + '</code>') +
      '</dl>' +
      (t.error ? '<div class="wf-xd-error" role="alert"><strong>Error</strong> ' + escapeHtml(t.error) + '</div>' : '') +
      '<div class="wf-xd-io">' +
        '<div><div class="wf-xd-k">Input</div>' + (params.length
          ? '<dl class="wf-xd-params">' + params.map(function (k) { return '<dt>' + escapeHtml(k) + '</dt><dd>' + escapeHtml(t.input.params[k]) + '</dd>'; }).join('') + '</dl>'
          : '<p class="hint" style="margin:0">No inputs</p>') + '</div>' +
        '<div><div class="wf-xd-k">Output</div>' + (t.final_output_json != null || t.final_output
          ? longBlockHtml(traceValueText(t.final_output_json != null ? t.final_output_json : t.final_output), t.final_output_json == null)
          : '<p class="hint" style="margin:0">' + (t.status === 'error' ? 'None: it failed' : 'None yet') + '</p>') +
          (t.output_schema_check && t.output_schema_check.valid === false ? '<p class="error" style="margin:4px 0 0">Didn' + RSQ + 't match the output schema: ' + escapeHtml((t.output_schema_check.errors || []).join('; ')) + '</p>' : '') +
        '</div>' +
      '</div>' +
    '</section>';
    var rows = steps.map(function (s, i) {
      var kind = STEP_KINDS[s.type] || [s.type, 'other'];
      var at = Date.parse(s.at);
      var left = Math.min(100, Math.max(0, (at - start) / total * 100));
      var width = s.duration_ms ? Math.max(0.6, Math.min(100 - left, s.duration_ms / total * 100)) : 0;
      var meta = s.type === 'model_call' ? traceTokens(s.input_tokens) + ' / ' + traceTokens(s.output_tokens) + ' tokens'
        : s.type === 'tool_call' ? (s.status || '')
        : s.by ? s.by : '';
      return '<li><button type="button" class="wf-tl-step k-' + kind[1] + (stepFailed(s) ? ' is-bad' : '') + '" data-step="' + i + '" aria-pressed="false">' +
        '<span class="wf-tl-dot" aria-hidden="true"></span>' +
        '<span class="wf-tl-text"><span class="wf-tl-kind">' + kind[0] + '</span><span class="wf-tl-title">' + escapeHtml(stepTitle(s, t)) + '</span>' +
          (meta ? '<span class="wf-tl-meta">' + escapeHtml(meta) + '</span>' : '') + '</span>' +
        '<span class="wf-tl-time"><span>+' + escapeHtml(traceMs(at - start)) + '</span>' + (s.duration_ms != null ? '<span class="hint">' + escapeHtml(traceMs(s.duration_ms)) + '</span>' : '') + '</span>' +
        '<span class="wf-tl-bar" aria-hidden="true"><span style="left:' + left.toFixed(2) + '%;width:' + (width ? width.toFixed(2) + '%' : '2px') + '"></span></span>' +
      '</button></li>';
    }).join('');
    return traceBarHtml(name, t.execution_id, t) + details +
      '<section class="wf-section wf-xt"><div class="wf-sub-row"><h4 class="wf-sub">Execution trace</h4><span class="hint">' + steps.length + ' steps' + DOT + 'click one for its details</span></div>' +
        '<div class="wf-tl-wrap"><ol class="wf-tl">' + rows + '</ol><div class="wf-tl-detail" aria-live="polite"></div></div>' +
      '</section>';
  }

  // A value as text: a string as it is; model messages and replies as
  // what each said (its text, the tools it called, what they returned);
  // anything else as JSON.
  function blockText(b) {
    if (!b || typeof b !== 'object') return String(b);
    if (b.type === 'text') return b.text || '';
    if (b.type === 'tool_use') return String.fromCharCode(8594) + ' ' + b.name + ' ' + JSON.stringify(b.input || {}, null, 2);
    if (b.type === 'tool_result') return String.fromCharCode(8592) + ' result' + (b.is_error ? ' (error)' : '') + ': ' + (typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? b.content.map(blockText).join(String.fromCharCode(10)) : JSON.stringify(b.content, null, 2));
    return JSON.stringify(b, null, 2);
  }
  function traceValueText(v) {
    var NL = String.fromCharCode(10);
    if (v == null) return '';
    // A tool's JSON reply, laid out.
    if (typeof v === 'string' && /^[[{]/.test(v.trim())) {
      try { return JSON.stringify(JSON.parse(v), null, 2); } catch (e) { return v; }
    }
    if (typeof v === 'string') return v;
    if (Array.isArray(v) && v.length && v.every(function (m) { return m && typeof m === 'object' && m.role; })) {
      return v.map(function (m) { return '[' + m.role + ']' + NL + (typeof m.content === 'string' ? m.content : (m.content || []).map(blockText).join(NL)); }).join(NL + NL);
    }
    if (Array.isArray(v) && v.length && v.every(function (b) { return b && typeof b === 'object' && b.type; })) return v.map(blockText).join(NL);
    return JSON.stringify(v, null, 2);
  }

  // A step's details: what it was (tool, model, status, who), how long it
  // took and its tokens, any error, then its input and output in full.
  function stepDetailHtml(s, t) {
    var start = Date.parse(t.started_at);
    var kind = STEP_KINDS[s.type] || [s.type];
    var rows = [];
    var row = function (k, v) { rows.push('<div class="wf-xd-item"><dt>' + k + '</dt><dd>' + v + '</dd></div>'); };
    var block = function (k, v) { return v == null || v === '' ? '' : '<div class="wf-tv-block"><div class="wf-xd-k">' + k + '</div>' + longBlockHtml(traceValueText(v), false) + '</div>'; };
    if (s.type === 'tool_call') { row('Tool', '<code>' + escapeHtml(s.name) + '</code>'); if (s.status) row('Status', escapeHtml(s.status)); }
    if (s.type === 'model_call') {
      row('Model', escapeHtml(s.model || (t.model && t.model.model) || String.fromCharCode(8212)));
      row('Tokens', traceTokens(s.input_tokens) + ' in' + DOT + traceTokens(s.output_tokens) + ' out');
      if (s.stop_reason) row('Stop reason', escapeHtml(s.stop_reason));
      if (s.messages_sent != null) row('Messages sent', String(s.messages_sent));
    }
    if (s.type === 'prompt') { if (t.model) row('Model', escapeHtml((t.model.provider ? t.model.provider + ' ' : '') + t.model.model)); row('Tools offered', (s.tools || []).length ? s.tools.map(function (x) { return '<code>' + escapeHtml(x) + '</code>'; }).join(', ') : 'none'); if (s.prior_messages) row('Earlier messages', String(s.prior_messages)); }
    if (s.type === 'decision') { row('Tool', '<code>' + escapeHtml(s.tool) + '</code>'); row('Decision', s.approved ? (s.changed ? 'Approved as changed' : 'Approved') : 'Denied'); }
    if (s.by) row('By', escapeHtml(s.by));
    if (s.type === 'start') row('Started by', escapeHtml(RUN_SOURCES[t.source] || t.source || ''));
    // When, as a line: the time, how far into the run, how long it took.
    var whenLine = [escapeHtml(new Date(s.at).toLocaleTimeString()), '+' + escapeHtml(traceMs(Date.parse(s.at) - start)) + ' into the run'];
    if (s.duration_ms != null) whenLine.push('took ' + escapeHtml(traceMs(s.duration_ms)));
    if (s.type === 'end') whenLine.push(escapeHtml(traceMs(t.duration_ms)) + ' in all');
    var io = '';
    if (s.type === 'start') io = block('Input', s.input && Object.keys(s.input.params || {}).length ? s.input.params : null) + block('Message', s.input && s.input.message);
    else if (s.type === 'prompt') io = block('Input', s.input) + (s.system ? '<details class="wf-tv-block"><summary>System prompt</summary><pre class="wf-tv-pre">' + escapeHtml(s.system) + '</pre></details>' : '');
    else if (s.type === 'model_call' || s.type === 'tool_call') io = block('Input', s.input) + block('Output', s.output);
    else if (s.type === 'decision') io = block('Reason', s.reason);
    else if (s.type === 'answer') io = block('Question', s.question) + block('Answer', s.answer);
    else if (s.type === 'feedback') io = block('Note', s.note);
    else if (s.type === 'end') io = block('Output', s.output);
    return '<div class="wf-tl-detail-head"><span class="wf-tl-kind">' + kind[0] + '</span><strong>' + escapeHtml(stepTitle(s, t)) + '</strong>' +
        '<p class="wf-tl-when">' + whenLine.join(DOT) + '</p></div>' +
      (s.error ? '<div class="wf-xd-error" role="alert"><strong>Error</strong> ' + escapeHtml(s.error) + '</div>' : '') +
      (rows.length ? '<dl class="wf-xd-grid">' + rows.join('') + '</dl>' : '') + io;
  }

  // Save as eval case, from a trace: the run becomes one of the cases its
  // workflow's changes are evaluated on.
  function wireTraceEvalCase(name, card, box, t) {
    var btn = box.querySelector('.wf-trace-save-case');
    if (!btn) return;
    var id = card.dataset.workflow;
    var base = '/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(id);
    var panel = box.querySelector('.wf-trace-case');
    var w = workflowsById[id];
    var saved = function () { btn.disabled = true; btn.textContent = 'Saved as a test case'; };
    if (w && w.evals && (w.evals.cases || []).some(function (k) { return k.fromRun === t.execution_id; })) saved();
    btn.addEventListener('click', function () {
      btn.disabled = true;
      panel.hidden = false;
      panel.innerHTML = '<p class="hint" style="margin:0">Saving' + String.fromCharCode(8230) + '</p>';
      fetchJsonRetryOnce(base + '/evals/cases', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ runId: t.execution_id }) }).then(function (r) {
        if (!r.ok) { btn.disabled = false; panel.innerHTML = '<p class="error">' + escapeHtml(r.body.error || 'Could not save it') + '</p>'; return; }
        saved();
        // The workflow's test cases as the server now has them (the new
        // one with its id and inputs), and step 2 drawn from them.
        var now = workflowsById[id];
        if (now && r.body && r.body.cases) {
          var ev = Object.assign({}, now.evals || {}, { cases: r.body.cases, rounds: r.body.rounds || (now.evals && now.evals.rounds) || [] });
          ['running', 'requirePass', 'judge'].forEach(function (k) { if (r.body[k] !== undefined) ev[k] = r.body[k]; });
          now.evals = ev;
          var evPanel = card.querySelector('.wf-eval-host');
          if (evPanel) { evPanel.innerHTML = workflowEvaluationHtml(now); loadCandidates(name, card, base); loadCaseDetails(card, base); loadJudge(card, base); loadModelTry(card, base); }
        }
        panel.innerHTML = '<p style="margin:0"><span class="le-pill good">Saved</span> It' + RSQ + 's one of this workflow' + RSQ + 's test cases now. <a href="#" class="wf-link wf-trace-evals">See them in Draft &amp; Test</a></p>';
        panel.querySelector('.wf-trace-evals').addEventListener('click', function (ev) { ev.preventDefault(); closeRunTrace(card); showWorkflowTab(card, 'evaluation'); });
      });
    });
  }

  function wireTrace(name, card, box, t) {
    var id = card.dataset.workflow;
    box.querySelector('.wf-trace-back').addEventListener('click', function () { closeRunTrace(card); });
    wireLongBlocks(box);
    if (!t) return;
    wireTraceEvalCase(name, card, box, t);
    var steps = traceSteps(t);
    var detailBox = box.querySelector('.wf-tl-detail');
    var buttons = box.querySelectorAll('.wf-tl-step');
    function select(i) {
      for (var k = 0; k < buttons.length; k++) buttons[k].setAttribute('aria-pressed', String(k === i));
      detailBox.innerHTML = stepDetailHtml(steps[i], t);
      if (openTraces[id]) openTraces[id].step = i;
    }
    box.querySelector('.wf-tl').addEventListener('click', function (ev) {
      var b = ev.target.closest('.wf-tl-step');
      if (b) select(Number(b.getAttribute('data-step')));
    });
    // The step open before a redraw, else the first that failed, else the start.
    var kept = openTraces[id] && openTraces[id].step;
    var failed = steps.map(stepFailed).indexOf(true);
    select(kept != null && kept < steps.length ? kept : failed >= 0 ? failed : 0);
    var v = box.querySelector('.wf-xd-version');
    if (v) v.addEventListener('click', function (ev) { ev.preventDefault(); showWorkflowTab(card, 'versions'); });
  }

  // A workflow's draft over its live settings, for the tabs that draft:
  // where messages go (see workflowDraftBannerHtml).
  function draftedDelivery(w) {
    return w.draft && w.draft.messages ? (w.draft.messages.delivery || {}) : null;
  }
  function draftNoteHtml(what) {
    return '<p class="wf-draft-note"><span class="le-pill warn">Draft</span> ' + what + ' Publish the draft to make ' + (what.indexOf('These') === 0 ? 'them' : 'it') + ' live.</p>';
  }

  // Each workflow's eval cases, what each is: the run it came from
  // (GET .../evals/cases/details), kept so a refresh shows them at once.
  var caseDetails = {};
  function casePickFrom(c, d, loaded) {
    if (!c.fromRun) return '<span class="hint">Made from inputs, not from a run</span>';
    if (!d) return '<span class="hint">' + (loaded ? 'Its run is no longer kept' : 'Looking up its run' + String.fromCharCode(8230)) + '</span>';
    var when = new Date(d.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    var replies = d.calls.length
      ? '<span class="ev-pick-calls">' + d.calls.length + (d.calls.length === 1 ? ' tool reply' : ' tool replies') + ' recorded</span>'
      : '<span class="ev-pick-calls is-none">No tool replies recorded</span>';
    return '<span class="hint">From the run of ' + escapeHtml(when) + DOT + escapeHtml(RUN_SOURCES[d.source] || d.source) + (d.version ? DOT + 'v' + d.version : '') + '</span>' + replies;
  }
  function casePickBody(w, c, d, loaded) {
    var inputs = Object.keys(c.params || {});
    var parts = ['<div class="ev-pick-part"><span class="ev-pick-k">Inputs</span>' + (inputs.length
      ? '<dl class="ev-pick-inputs">' + inputs.map(function (k) { return '<dt>' + escapeHtml(k) + '</dt><dd>' + escapeHtml(String(c.params[k])) + '</dd>'; }).join('') + '</dl>'
      : '<span class="hint">None</span>') + '</div>'];
    if (!c.fromRun) return parts.join('');
    if (!d) return parts.join('') + '<p class="hint" style="margin:0">' + (loaded ? 'The run it was saved from is no longer kept, so a test has no recorded tool replies for it.' : 'Looking up its run' + String.fromCharCode(8230)) + '</p>';
    var href = workflowPageHref(currentName, w.id, 'activity') + '&run=' + encodeURIComponent(d.runId);
    parts.push('<div class="ev-pick-part"><span class="ev-pick-k">The run it came from</span><span>' +
      escapeHtml(new Date(d.at).toLocaleString()) + DOT + escapeHtml(RUN_SOURCES[d.source] || d.source) + (d.version ? DOT + 'v' + d.version : '') + DOT + escapeHtml(d.status === 'done' ? 'Finished' : d.status === 'error' ? 'Failed' : d.status) +
      ' <a class="wf-link ev-pick-trace" href="' + href + '" data-run="' + escapeHtml(d.runId) + '">Open trace</a></span></div>');
    parts.push('<div class="ev-pick-part"><span class="ev-pick-k">Tool replies a test replays</span>' + (d.calls.length
      ? '<span class="hint">A test doesn' + RSQ + 't call these tools: it gets the reply they gave in this run.</span><ul class="ev-pick-replies">' + d.calls.map(function (x) {
          var args = Object.keys(x.input || {}).map(function (k) { var v = typeof x.input[k] === 'string' ? x.input[k] : JSON.stringify(x.input[k]); return escapeHtml(k) + ': ' + escapeHtml(v.length > 80 ? v.slice(0, 80) + String.fromCharCode(8230) : v); }).join(DOT);
          return '<li><details><summary><code>' + escapeHtml(x.tool) + '</code>' + (x.failed ? ' <span class="le-pill bad">Failed</span>' : '') + (args ? ' <span class="hint">' + args + '</span>' : '') + '</summary><pre class="ev-pick-reply">' + escapeHtml(x.reply) + '</pre></details></li>';
        }).join('') + '</ul>'
      : '<span class="ev-pick-calls is-none">None recorded: a test' + RSQ + 's tool calls get a stand-in reply, not real data, so its results can' + RSQ + 't be judged fairly. A run whose tool calls succeeded makes a better case.</span>') + '</div>');
    parts.push('<div class="ev-pick-part"><span class="ev-pick-k">What it ended with</span>' + (d.result
      ? '<details class="ev-pick-result"><summary>Its result (what it did then, not what it should)</summary><div class="workflow-steps-text">' + escapeHtml(d.result) + '</div></details>'
      : '<span class="hint">' + escapeHtml(d.error ? 'Failed: ' + d.error : 'No result') + '</span>') + '</div>');
    return parts.join('');
  }
  // Fills step 1's cases with what each is, once per page (and after a case
  // is added); a refresh draws them from what's kept.
  function loadCaseDetails(card, base) {
    var id = card.dataset.workflow;
    var w = workflowsById[id];
    var evals = (w && w.evals) || { cases: [] };
    var have = caseDetails[id];
    if (!card.querySelector('.ev-picks') || (have && evals.cases.every(function (c) { return !c.fromRun || c.id in have; }))) return;
    fetchJsonRetryOnce(base + '/evals/cases/details').then(function (r) {
      if (!r.ok) return;
      // A case whose run is gone: null, so it isn't looked up again.
      var got = Object.assign({ loaded: true }, r.body.details || {});
      evals.cases.forEach(function (c) { if (c.fromRun && !(c.id in got)) got[c.id] = null; });
      caseDetails[id] = got;
      var items = card.querySelectorAll('.ev-pick');
      for (var i = 0; i < items.length; i++) {
        var c = evals.cases.filter(function (x) { return x.id === items[i].dataset.case; })[0];
        if (!c) continue;
        items[i].querySelector('.ev-pick-from').innerHTML = casePickFrom(c, caseDetails[id][c.id], true);
        items[i].querySelector('.ev-pick-body').innerHTML = casePickBody(w, c, caseDetails[id][c.id], true);
      }
    });
  }

  // Each workflow's judge (GET .../evals/judge): the model judging its
  // evaluations, why, and the models it could be; kept so a refresh shows
  // it at once.
  var judgeInfo = {};
  function judgeHtml(info) {
    if (!info) return '<span class="hint">Looking up its judge' + String.fromCharCode(8230) + '</span>';
    var label = function (j) { return j.provider + ' ' + j.model; };
    var auto = info.chosen ? null : info.judge;
    // A model set for it that isn't in the Models list (typed in) is still offered.
    var groups = info.options.map(function (o) {
      var listed = info.chosen && info.chosen.provider === o.provider && o.models.indexOf(info.chosen.model) === -1;
      return { provider: o.provider, models: listed ? o.models.concat([info.chosen.model]) : o.models };
    });
    var opts = '<option value="">' + (auto ? 'Automatic: ' + escapeHtml(label(auto)) : info.chosen ? 'Automatic' : 'Automatic (none available)') + '</option>' +
      groups.filter(function (o) { return o.models.length; }).map(function (o) {
        return '<optgroup label="' + escapeHtml(o.provider) + '">' + o.models.map(function (m) {
          var v = o.provider + '|' + m;
          return '<option value="' + escapeHtml(v) + '"' + (info.chosen && info.chosen.provider === o.provider && info.chosen.model === m ? ' selected' : '') + '>' + escapeHtml(o.provider + ' ' + m) + '</option>';
        }).join('') + '</optgroup>';
      }).join('');
    var own = info.workflowModel ? escapeHtml(info.workflowModel) : 'the agent' + RSQ + 's model';
    var j = info.judge;
    var why = !j ? 'No model can judge it yet: add a key for a provider under <a href="/config?section=models">Models</a>.'
      : j.why === 'other_provider' ? 'A model from another provider than the one the workflow runs on (' + own + '), as models favour their own writing.'
      : j.why === 'same_provider' ? 'Another model from the workflow' + RSQ + 's own provider (' + own + '), as no other provider has a key. A model from another provider judges more fairly: add a key under <a href="/config?section=models">Models</a>.'
      : (info.workflowModel && label(j) === info.workflowModel ? 'Set for this workflow. It' + RSQ + 's the model the workflow runs on, which may favour its own writing.'
        : info.workflowModel && info.workflowModel.indexOf(j.provider + ' ') === 0 ? 'Set for this workflow. It' + RSQ + 's from the workflow' + RSQ + 's own provider: one from another provider judges more fairly.'
        : 'Set for this workflow.');
    return '<label class="ev-judge-row"><span class="ev-judge-k">Judge</span><select class="ev-judge-select">' + opts + '</select></label><p class="hint ev-judge-why">' + why + '</p>';
  }
  function loadJudge(card, base) {
    var box = card.querySelector('.ev-judge');
    if (!box) return;
    fetchJsonRetryOnce(base + '/evals/judge').then(function (r) {
      if (!r.ok) { box.innerHTML = '<span class="hint">' + escapeHtml(r.body.error || 'Couldn' + RSQ + 't look up its judge.') + '</span>'; return; }
      judgeInfo[card.dataset.workflow] = r.body;
      var now = card.querySelector('.ev-judge');
      if (now) now.innerHTML = judgeHtml(r.body);
    });
  }

  function workflowEvaluationHtml(w) {
    var evals = w.evals || { cases: [], rounds: [] };
    var running = evals.running;
    var nCases = evals.cases.length;
    var RS = String.fromCharCode(8217), ELL = String.fromCharCode(8230);
    var plural = function (n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); };
    // A draft's round: the one of this draft as it
    // is now, an edit since makes it out of date. The published version's:
    // its latest on its own.
    var judged = evals.rounds;
    var draftTests = w.draft ? judged.filter(function (r) { return r.mode === 'compare'; }) : [];
    var draftRound = w.draft ? draftTests.filter(function (r) { return r.draft && r.draft.savedAt === w.draft.savedAt; })[0] : null;
    var pubRound = judged.filter(function (r) { return r.mode === 'instructions'; })[0];
    var round = draftRound || pubRound;
    var comparing = Boolean(draftRound);
    var byCase = function (r) { var m = {}; (r ? r.cases : []).forEach(function (c) { m[c.caseId] = c; }); return m; };
    var when = function (r) { return '<span class="ev-when">' + escapeHtml(new Date(r.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })) + '</span>'; };
    var vLabel = function (r) { return r && r.workflowVersion ? 'v' + r.workflowVersion : 'the published version'; };
    // A case's verdict, as a chip.
    var VERDICT = { better: ['better', 'Better'], same: ['', 'Same'], worse: ['worse', 'Worse'], mixed: ['miss', 'Mixed'] };
    var verdictChip = function (c) {
      if (!c || !c.judgment) return '<span class="ev-chip">Not tested</span>';
      if (c.judgment.judgeError) return '<span class="ev-chip">Couldn' + RS + 't judge</span>';
      var v = VERDICT[c.judgment.verdict] || ['', c.judgment.verdict];
      return '<span class="ev-chip ' + v[0] + '">' + v[1] + '</span>';
    };
    var meetsChip = function (c) {
      if (!c || !c.judgment) return '<span class="ev-chip">Not tested</span>';
      if (c.judgment.judgeError) return '<span class="ev-chip">Couldn' + RS + 't judge</span>';
      var n = c.judgment.misses.length;
      return n ? '<span class="ev-chip worse">Misses ' + n + '</span>' : '<span class="ev-chip better">Does all it asks</span>';
    };
    // A round's cases, counted by verdict (a draft's) or by whether they do
    // all their instructions ask (the published version's).
    var countOf = function (r) {
      var k = { better: 0, same: 0, worse: 0, mixed: 0, unjudged: 0, meets: 0, misses: 0 };
      evals.cases.forEach(function (c) {
        var x = byCase(r)[c.id];
        if (!x || !x.judgment || x.judgment.judgeError) { k.unjudged++; return; }
        if (r.mode === 'compare') k[x.judgment.verdict]++;
        else k[x.judgment.misses.length ? 'misses' : 'meets']++;
      });
      return k;
    };
    var countsText = function (k) {
      return [k.better ? k.better + ' better' : '', k.same ? k.same + ' the same' : '', k.worse ? k.worse + ' worse' : '', k.mixed ? k.mixed + ' mixed' : '', k.unjudged ? k.unjudged + ' not judged' : ''].filter(Boolean).join(DOT);
    };
    var resultOf = function (r) {
      var k = countOf(r);
      if (r.mode === 'compare') return '<span class="le-pill ' + (k.worse || k.mixed ? 'bad' : k.better ? 'good' : 'neutral') + '">' + countsText(k) + '</span> ' + when(r);
      return '<span class="le-pill ' + (k.misses || k.unjudged ? 'bad' : 'good') + '" title="Cases whose result does all its instructions ask">' + k.meets + ' of ' + nCases + ' do all it asks</span> ' + when(r);
    };
    var details = function (r) {
      return r ? '<details class="wf-eval-details"><summary>Details</summary>Ran with ' + escapeHtml(r.model) + DOT + 'judged by ' + escapeHtml(r.judge) + DOT + escapeHtml(new Date(r.at).toLocaleString()) +
        (r.fromDraft ? DOT + 'from its test as a draft, published as it was tested' : '') + '</details>' : '';
    };
    var runBtn = function (forDraft, label, primary) {
      var mine = running && Boolean(running.draft) === forDraft;
      var why = !nCases ? 'Add a test case first' : '';
      return '<button type="button" class="' + (primary ? 'primary ' : 'plain ') + 'wf-evals-run"' + (forDraft ? ' data-draft="1"' : '') + (why || running ? ' disabled' : '') + (why ? ' title="' + why + '"' : '') + '>' +
        (mine ? 'Testing' + ELL : label) + '</button>';
    };
    // The buttons: the published version alone, or, with a draft, the
    // draft against it.
    var evaluate = !w.draft
      ? '<div class="ev-step ev-run"><div class="ev-run-row"><span class="ev-run-v">' + (pubRound ? resultOf(pubRound) : '<span class="ev-none">Not run yet</span>') + '</span>' + runBtn(false, 'Run tests', true) + '</div>' +
          '<p class="hint">Runs every test case with the published version<span class="ev-pub-v"></span> and checks each result against its instructions. Nothing is sent, refunded or submitted.</p>' + details(pubRound) + '</div>'
      : '<div class="ev-step ev-run">' +
          '<div class="ev-vs">' +
            '<div class="ev-vs-row is-draft"><span class="ev-vs-k"><span class="le-pill warn">Draft</span></span><span class="ev-vs-v">' + (draftRound ? resultOf(draftRound) : '<span class="ev-none">' + (draftTests.length ? 'Changed since last test' : 'Not tested yet') + '</span>') + '</span>' + runBtn(true, 'Test draft', true) + '</div>' +
          '</div>' +
          '<p class="hint">Runs every test case with the draft and compares each result with the published version' + RS + 's. Nothing is sent, refunded or submitted.</p>' + details(draftRound) + '</div>';
    // While it runs: its steps, each case run (and the published version
    // too, when it has no result to reuse), then judged. A step shows once
    // it starts: a turning circle, then a check and how it came out.
    var progress = '';
    if (running) {
      var progStep = function (state, title, text) {
        var dot = state === 'done' ? String.fromCharCode(10003) : state === 'failed' ? '!' : '';
        return '<li class="ev-prog is-' + state + '"><span class="ev-prog-dot">' + dot + '</span><span class="ev-prog-title">' + title + '</span>' + (text ? '<span class="ev-prog-text">' + text + '</span>' : '') + '</li>';
      };
      var steps = (running.finished || []).map(function (f, i) {
        if (f.error) return progStep('failed', 'Case ' + (i + 1), 'Its run failed: see it when this finishes.');
        var chip = f.judgeError ? '<span class="ev-chip">Couldn' + RS + 't judge</span>'
          : running.draft ? '<span class="ev-chip ' + (VERDICT[f.verdict] || [''])[0] + '">' + (VERDICT[f.verdict] || ['', f.verdict])[1] + '</span>'
          : f.misses ? '<span class="ev-chip worse">Misses ' + f.misses + '</span>' : '<span class="ev-chip better">Does all it asks</span>';
        return progStep('done', 'Case ' + (i + 1) + ' ' + chip, '');
      });
      if (running.done < running.total) {
        var cur = running.current != null ? running.current : running.done;
        var doing = running.stage === 'run-published' ? 'Running it with the published version, to compare'
          : running.stage === 'judge' ? (running.draft ? 'Comparing the draft' + RS + 's result with the published one' + RS + 's' : 'Checking the result against its instructions')
          : 'Running it with ' + (running.draft ? 'the draft' : 'the published version') + ', its tool calls answered from the recorded run';
        steps.push(progStep('now', 'Case ' + (cur + 1), doing + ELL));
      }
      progress = '<h5 class="ev-sub">Testing ' + (running.draft ? 'the draft' : 'the published version') + '</h5><ol class="ev-progress">' + steps.join('') + '</ol>';
    }
    // Each tool once, with how many of its calls the test answered instead.
    var standInsHtml = function (label, last) {
      var groups = [];
      ((last && last.standIns) || []).forEach(function (x) {
        var g = groups.filter(function (y) { return y.tool === x.tool; })[0];
        if (!g) groups.push(g = { tool: x.tool, n: 0, replayed: 0, inputs: [] });
        g.n++; if (x.replayed) g.replayed++; g.inputs.push(JSON.stringify(x.input));
      });
      return groups.length ? '<p class="hint ev-standins">' + label + 'tool calls answered by the test, not really made: ' + groups.map(function (g) {
        return '<code title="' + escapeHtml(g.inputs.join(String.fromCharCode(10))) + '">' + escapeHtml(g.tool) + '</code>' + (g.n > 1 ? ' ' + String.fromCharCode(215) + g.n : '') +
          ' (' + (g.replayed === g.n ? 'with the recorded reply' : g.replayed ? g.replayed + ' with the recorded reply' : 'no recorded reply') + ')';
      }).join(', ') + '</p>' : '';
    };
    var resultBlock = function (label, last) {
      if (last && last.error) return '<div class="ev-result"><div class="workflow-run-entry-label">' + label + '</div><p class="error" style="margin:0">The run failed: ' + escapeHtml(last.error) + '</p></div>';
      return last && last.result ? '<div class="ev-result"><div class="workflow-run-entry-label">' + label + (last.tools && last.tools.length ? ' <span class="hint">(called ' + escapeHtml(last.tools.join(', ')) + ')</span>' : '') + '</div><div class="workflow-steps-text">' + escapeHtml(last.result) + '</div></div>' : '';
    };
    var listBlock = function (cls, title, items) {
      return items && items.length ? '<div class="ev-points ' + cls + '"><span class="ev-points-k">' + title + '</span><ul>' + items.map(function (x) { return '<li>' + escapeHtml(x) + '</li>'; }).join('') + '</ul></div>' : '';
    };
    var missesBlock = function (title, misses) {
      return misses && misses.length ? '<div class="ev-points is-miss"><span class="ev-points-k">' + title + '</span><ul>' + misses.map(function (m) { return '<li><strong>' + escapeHtml(m.rule) + '</strong>' + (m.why ? ': ' + escapeHtml(m.why) : '') + '</li>'; }).join('') + '</ul></div>' : '';
    };
    // Did the change work: the first thing a case says (CaseJudgment.change).
    var CHANGE = { worked: ['good', 'The change worked'], partly: ['warn', 'The change partly worked'], didnt: ['bad', 'The change didn' + String.fromCharCode(8217) + 't work'], untested: ['neutral', 'This case doesn' + String.fromCharCode(8217) + 't test the change'] };
    var changeBlock = function (c) {
      if (!c || !CHANGE[c.result]) return '';
      return '<p class="ev-change"><span class="le-pill ' + CHANGE[c.result][0] + '">' + CHANGE[c.result][1] + '</span>' + (c.why ? ' ' + escapeHtml(c.why) : '') + '</p>';
    };
    // Folded: what varies run to run, and each side's misses.
    var foldBlock = function (label, html) { return html ? '<details class="ev-fold"><summary>' + label + '</summary>' + html + '</details>' : ''; };
    var pubName = escapeHtml('Published ' + vLabel(round).replace('the published version', '').trim()).trim() || 'Published';
    var latest = byCase(round);
    var cases = evals.cases.map(function (c, i) {
      var values = Object.keys(c.params || {}).map(function (k) { var v = String(c.params[k]); return escapeHtml(k) + ': ' + escapeHtml(v.length > 60 ? v.slice(0, 60) + ELL : v); }).join(DOT);
      var title = '<span class="ev-case-title"><strong>Case ' + (i + 1) + '</strong><span class="hint">' + (values || 'no inputs') + '</span></span>';
      var x = latest[c.id];
      if (!x) return '<li class="wf-case ev-case" data-case="' + escapeHtml(c.id) + '"><div class="ev-case-sum">' + title + '<span class="ev-none">Not tested yet</span></div></li>';
      var j = x.judgment || { summary: '', misses: [] };
      var bad = comparing ? j.verdict === 'worse' || j.verdict === 'mixed' : j.misses.length > 0;
      var body = (j.summary ? '<p class="ev-case-summary">' + escapeHtml(j.summary) + '</p>' : '') +
        (comparing
          ? changeBlock(j.change) +
            listBlock('is-worse', j.change ? 'Got worse on rules both versions share' : 'Worse', j.worse) + listBlock('is-better', j.change ? 'Got better on rules both versions share' : 'Better', j.better) +
            // A shared rule broken because of what this run chose: worth fixing, not the change's fault.
            listBlock('is-chance', 'Broke a shared rule this run (not counted against the draft: it came with the topic or example this run chose, and the published version could do the same)', j.chanceBreaks) +
            foldBlock('Other differences (' + (j.variation || []).length + ', vary from run to run: not counted)', listBlock('is-vary', '', j.variation)) +
            foldBlock('Rules each misses (draft: ' + (j.misses || []).length + DOT + pubName + ': ' + (j.publishedMisses || []).length + ')', missesBlock('The draft misses from its instructions', j.misses) + missesBlock(pubName + ' misses from its instructions', j.publishedMisses)) +
            standInsHtml(pubName + ': ', x.published) + standInsHtml('Draft: ', x)
          : missesBlock('Misses from its instructions', j.misses) + standInsHtml('', x)) +
        '<details class="ev-outputs"><summary>' + (comparing ? 'See what each one wrote' : 'See what it wrote') + '</summary><div class="ev-sides' + (comparing ? '' : ' is-one') + '">' +
          (comparing ? '<div class="ev-side">' + (resultBlock(pubName, x.published) || '<span class="ev-none">No result</span>') + '</div>' : '') +
          '<div class="ev-side' + (comparing ? ' is-draft' : '') + '">' + (resultBlock(comparing ? 'Draft' : 'Result', x) || '<span class="ev-none">No result</span>') + '</div></div></details>';
      return '<li class="wf-case ev-case' + (bad ? ' is-bad' : '') + '" id="ev-case-' + escapeHtml(c.id) + '" data-case="' + escapeHtml(c.id) + '"><details data-keep="case-' + escapeHtml(c.id) + '"' + (bad && i < 3 ? ' open' : '') + '>' +
        '<summary class="ev-case-sum">' + title + '<span class="ev-case-scores">' + (comparing ? verdictChip(x) : meetsChip(x)) + '</span></summary>' +
        '<div class="ev-case-body">' + body + '</div></details></li>';
    }).join('');
    // The answer first: is the draft better, and what next.
    var verdict = '';
    if (round && !running) {
      var k = countOf(round), head, tone, next, action = '';
      if (comparing) {
        var against = 'published ' + vLabel(round).replace('the published version', '').trim();
        var cs = function (n) { return plural(n, 'case'); };
        var stillMiss = evals.cases.filter(function (c) { var y = latest[c.id]; return y && y.judgment && y.judgment.misses.length; }).length;
        if (k.worse + k.mixed && k.better) { tone = 'mixed'; head = 'The draft does better on ' + cs(k.better) + ' and worse on ' + cs(k.worse + k.mixed); }
        else if (k.worse + k.mixed) { tone = 'worse'; head = 'The draft does worse than ' + against + ' on ' + cs(k.worse + k.mixed); }
        else if (k.better) { tone = 'better'; head = 'The draft does better than ' + against + ' on ' + cs(k.better); }
        else if (k.same) { tone = ''; head = 'No difference from ' + against; }
        else { tone = ''; head = 'The cases couldn' + RS + 't be judged'; }
        next = tone === 'worse' || tone === 'mixed' ? 'Open the cases marked Worse or Mixed below to see what got worse. Improve the draft from these results, or edit it yourself, then test it again.'
          : tone === 'better' ? 'Ready to publish in step 3.' : tone === '' && k.same ? 'It makes no difference on these cases: add a test case the change is meant for to see it.' : 'Test the draft again.';
        if (stillMiss) next += ' The draft still misses part of its instructions on ' + cs(stillMiss) + '.';
        // What got worse, is missed, broke by chance, or only partly worked can be fixed from these results.
        var stillOther = evals.cases.filter(function (c) { var y = latest[c.id]; var j = y && y.judgment; return j && ((j.chanceBreaks && j.chanceBreaks.length) || (j.change && (j.change.result === 'didnt' || j.change.result === 'partly'))); }).length;
        var fixable = k.worse + k.mixed + stillMiss + stillOther > 0;
        action = '<div class="ev-verdict-actions">' + (fixable ? '<button type="button" class="primary ev-improve">Improve the draft from these results</button>' : '') +
          (tone === 'better' || (tone === '' && k.same) ? '<button type="button" class="' + (fixable ? 'plain' : 'primary') + ' ev-go-publish">Continue to publish &rarr;</button>' : tone ? '<button type="button" class="plain ev-go-edit">Edit draft</button>' : '') + '</div>';
      } else {
        var label = vLabel(round).replace('the published version', 'The published version');
        tone = k.misses || k.unjudged ? 'worse' : 'better';
        head = k.misses ? label + ' misses part of its instructions on ' + k.misses + ' of ' + plural(nCases, 'case') : k.unjudged ? 'Some cases couldn' + RS + 't be judged' : label + ' does all its instructions ask on every case';
        next = k.misses ? 'Open the cases below to see what it missed and why.' : k.unjudged ? 'Evaluate it again.' : 'Nothing to fix on these cases.';
      }
      var icon = tone === 'better' ? String.fromCharCode(10003) : tone === 'worse' ? String.fromCharCode(10007) : tone === 'mixed' ? String.fromCharCode(177) : '=';
      verdict = '<div class="ev-verdict ' + tone + '"><span class="ev-verdict-icon" aria-hidden="true">' + icon + '</span>' +
        '<div class="ev-verdict-main"><p class="ev-verdict-head">' + escapeHtml(head) + '</p><p class="ev-verdict-next">' + escapeHtml(next) + '</p></div>' +
        (comparing ? '<div class="ev-stats ev-counts">' + ['better', 'same', 'worse', 'mixed'].filter(function (v) { return k[v]; }).map(function (v) { return '<span class="ev-chip ' + VERDICT[v][0] + '">' + k[v] + ' ' + VERDICT[v][1].toLowerCase() + '</span>'; }).join('') + '</div>' : '') +
        // Its next steps, in a row under what it found.
        action + '</div>';
    }
    var shown = round ? '<span class="hint ev-shown">' + (comparing ? 'The draft against published ' + escapeHtml(vLabel(round).replace('the published version', '')) : 'Results from ' + escapeHtml(vLabel(round)) + (round.fromDraft ? ', tested as a draft' : '')) + DOT + escapeHtml(new Date(round.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })) + '</span>' : '';
    // A step of the page: its number, what to do, and where it stands.
    var stepSection = function (n, title, status, hint, body, cls) {
      return '<section class="wf-section ev-sec' + (cls ? ' ' + cls : '') + '" id="ev-step-' + n + '"><div class="ev-sec-head"><span class="ev-step-n">' + n + '</span><h4 class="wf-sub">' + title + '</h4><span class="ev-sec-status">' + status + '</span></div>' +
        (hint ? '<p class="hint ev-sec-hint">' + hint + '</p>' : '') + body + '</section>';
    };
    // Step 1 lists the cases: each its inputs and the run it came from,
    // opening to that run's result and the tool replies a test replays.
    var known = caseDetails[w.id] || {};
    var picked = evals.cases.map(function (c, i) {
      var values = Object.keys(c.params || {}).map(function (k) { var v = String(c.params[k]); return escapeHtml(k) + ': ' + escapeHtml(v.length > 60 ? v.slice(0, 60) + ELL : v); }).join(DOT);
      return '<li class="ev-pick" data-case="' + escapeHtml(c.id) + '"><details class="ev-pick-d" data-keep="pick-' + escapeHtml(c.id) + '"><summary><span class="ev-pick-head"><strong>Case ' + (i + 1) + '</strong>' + (c.auto ? '<span class="ev-chip" title="Self-Improve added it from the runs behind a suggestion. Once it keeps passing, it can make room for newer ones when the workflow has 30 cases; cases you save never do.">Added by Self-Improve</span>' : '') + '<span class="hint">' + (values || 'no inputs') + '</span></span>' +
        '<span class="ev-pick-from">' + casePickFrom(c, known[c.id], known.loaded) + '</span></summary>' +
        '<div class="ev-pick-body">' + casePickBody(w, c, known[c.id], known.loaded) + '</div></details>' +
        '<button type="button" class="wf-link wf-case-remove">Remove</button></li>';
    }).join('');
    // Test cases on top, then Run tests + results, with advanced options folded.
    return '<div class="ev-layout"><div class="ev-col ev-col-cases">' + stepSection(1, 'Test cases', nCases ? plural(nCases, 'test case') : '<span class="ev-none">None yet</span>',
        'Real past runs every change is tested against, replaying the recorded tool replies safely.',
        (picked ? '<ul class="ev-picks">' + picked + '</ul>' : '<p class="hint" style="margin:0">None yet. Pick a past run below to start testing changes.</p>') +
        (workflowPageId ? '<details class="ev-fold" data-keep="sug-runs"' + (nCases ? '' : ' open') + '><summary>' + (nCases ? 'Add more test cases from recent runs' : 'Suggested from recent runs') + '</summary><div class="wf-candidates" style="margin-top:8px"><p class="hint" style="margin:0">Looking through its runs' + ELL + '</p></div></details>' : '')) +
      '</div><div class="ev-col ev-col-run">' + stepSection(2, w.draft ? 'Run draft tests' : 'Run tests', !w.draft ? (pubRound ? resultOf(pubRound) : '<span class="ev-none">Not run yet</span>') : draftRound ? resultOf(draftRound) : '<span class="ev-none">Draft not tested yet</span>', '',
        evaluate + progress + (running ? '' : (verdict ? '<div class="ev-compare">' + verdict + (comparing ? '<div class="ev-improve-panel wf-fb-sugg" hidden></div>' : '') + '</div>' : '') +
        (round ? '<div class="wf-sub-row ev-results-head"><h5 class="ev-sub">Each case</h5>' + shown + '</div><ul class="wf-cases ev-cases">' + cases + '</ul>' : '') +
        '<details class="ev-fold" data-keep="ev-judge" style="margin-top:12px"><summary>Judge model</summary><div class="ev-judge" style="margin-top:8px">' + judgeHtml(judgeInfo[w.id]) + '</div></details>' +
        (running ? '' : '<details class="ev-fold" data-keep="ev-try"><summary>Compare with another model <span class="hint">does a different model do this better, or for less?</span></summary><div class="ev-try" style="margin-top:8px">' + modelTryHtml(modelTryInfo[w.id]) + '</div></details>')), 'ev-sec-run') + '</div></div>';
  }

  // Trying another model (GET .../evals/models): the models it could run
  // on, new ones first, each with how it did when tried; Try it puts the
  // chosen one in the draft and evaluates the draft. Kept so a refresh
  // shows it at once.
  var modelTryInfo = {};
  function modelTryHtml(info) {
    if (!info) return '<p class="hint" style="margin:0">Looking up its models' + String.fromCharCode(8230) + '</p>';
    if (!info.options.length) return '<p class="hint" style="margin:0">No other model has a key yet: add one under <a href="/config?section=models">Models</a> to compare it here.</p>';
    var day = function (at) { return new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
    var tried = function (t) {
      return 'tried ' + day(t.at) + ': ' + [t.better ? t.better + ' better' : '', t.same ? t.same + ' same' : '', t.worse ? t.worse + ' worse' : '', t.mixed ? t.mixed + ' mixed' : ''].filter(Boolean).join(', ');
    };
    var fresh = info.options.filter(function (o) { return o.new && !o.tried; });
    var opts = info.options.map(function (o, i) {
      var note = [o.new ? 'new' : '', o.tried ? tried(o.tried) : ''].filter(Boolean).join(DOT);
      return '<option value="' + i + '">' + escapeHtml(o.provider + ' ' + o.model) + (note ? escapeHtml(DOT + note) : '') + '</option>';
    }).join('');
    var why = !info.cases ? 'Add a test case first: the models are compared on your test cases.'
      : info.otherChanges.length ? 'The draft also changes its ' + escapeHtml(info.otherChanges.join(', ')) + ': publish or discard that first, so the test shows what the model alone does.'
      : '';
    return (fresh.length ? '<p class="ev-try-new"><span class="le-pill good">New</span> ' + fresh.map(function (o) { return '<b>' + escapeHtml(o.provider + ' ' + o.model) + '</b>'; }).join(', ') + (fresh.length === 1 ? ' was' : ' were') + ' added: see how this workflow does on ' + (fresh.length === 1 ? 'it' : 'them') + '.</p>' : '') +
      '<div class="ev-try-row"><select class="ev-try-select" aria-label="Model to try">' + opts + '</select><button type="button" class="plain ev-try-go"' + (why ? ' disabled' : '') + '>Compare</button></div>' +
      '<p class="hint ev-try-why">' + (why || 'Runs your test cases with the model you pick and with today' + RSQ + 's (' + escapeHtml(info.current || 'the agent' + RSQ + 's model') + '), and shows which did better, case by case. The model you pick goes into the draft; runs keep using today' + RSQ + 's until you publish it.') + '</p>';
  }
  function loadModelTry(card, base) {
    if (!card.querySelector('.ev-try')) return;
    fetchJsonRetryOnce(base + '/evals/models').then(function (r) {
      var box = card.querySelector('.ev-try');
      if (!box) return;
      if (!r.ok) { box.innerHTML = '<p class="hint" style="margin:0">' + escapeHtml(r.body.error || 'Couldn' + RSQ + 't look up its models.') + '</p>'; return; }
      modelTryInfo[card.dataset.workflow] = r.body;
      box.innerHTML = modelTryHtml(r.body);
    });
  }

  // Worth testing: runs from the last 30 days that would make good eval
  // cases, each with why (a person denied or changed what it did, a bad
  // result, a question it asked, a failure, or a typical good run).
  var WHY = { denied: ['bad', 'Denied'], changed: ['ask', 'Changed'], bad: ['bad', 'Bad result'], asked: ['ask', 'Asked'], failed: ['bad', 'Failed'], typical: ['good', 'Typical'] };
  function loadCandidates(name, card, base) {
    var box = card.querySelector('.wf-candidates');
    if (!box) return;
    fetch(base + '/evals/candidates', { headers: { accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : r.json().then(function (b) { throw new Error(b.error || 'HTTP ' + r.status); }); })
      .then(function (data) {
        var list = data.candidates || [];
        if (!list.length) { box.innerHTML = '<p class="hint" style="margin:0">Nothing new to suggest from the last 30 days.</p>'; return; }
        box.innerHTML = '<p class="hint" style="margin:0 0 8px">From the last 30 days, best first: runs a person denied or changed, bad results, questions it asked, and a typical good run.</p><ul class="wf-cand-list">' + list.map(function (c) {
          var why = WHY[c.why] || ['', c.why];
          // Which run: when, how it started, the version it ran, its inputs,
          // and its result's first line; the run's name opens its trace.
          var when = new Date(c.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
          var href = workflowPageHref(name, card.dataset.workflow, 'activity') + '&run=' + encodeURIComponent(c.runId);
          var meta = [c.source ? RUN_SOURCES[c.source] || c.source : '', c.version ? 'v' + c.version : '', c.inputs || ''].filter(Boolean).map(escapeHtml).join(DOT);
          return '<li><span class="le-pill ' + why[0] + '">' + why[1] + '</span>' +
            '<span class="wf-cand-text"><span class="wf-cand-head"><a class="wf-cand-trace wf-cand-run" href="' + href + '" data-run="' + escapeHtml(c.runId) + '">Run of ' + escapeHtml(when) + '</a>' + (meta ? '<span class="hint">' + meta + '</span>' : '') + '</span>' +
              '<span class="wf-cand-detail">' + escapeHtml(c.detail) + '</span>' +
              (c.preview ? '<span class="wf-cand-preview">' + String.fromCharCode(8220) + escapeHtml(c.preview) + String.fromCharCode(8221) + '</span>' : '') + '</span>' +
            '<a class="wf-link wf-cand-trace" href="' + workflowPageHref(name, card.dataset.workflow, 'activity') + '&run=' + encodeURIComponent(c.runId) + '" data-run="' + escapeHtml(c.runId) + '">Open trace</a>' +
            '<button type="button" class="wf-link wf-save-case" data-run="' + escapeHtml(c.runId) + '">Add as test case</button></li>';
        }).join('') + '</ul>';
      })
      .catch(function (err) { box.innerHTML = '<p class="error">Could not look through its runs: ' + escapeHtml(err.message) + '</p>'; });
    // Open trace: the run, over this tab; closing it comes back here.
    box.addEventListener('click', function (ev) {
      var a = ev.target.closest('.wf-cand-trace');
      if (!a || !card.querySelector('.wf-trace') || ev.metaKey || ev.ctrlKey) return;
      ev.preventDefault();
      openRunTrace(name, card, a.getAttribute('data-run'));
    });
  }

  // A run's evidence line: its feedback, and saving it as an eval case.
  function runEvidenceHtml(w, r) {
    var parts = [];
    if (r.feedback) {
      var fb = r.feedback;
      parts.push('<span class="hint">Feedback: ' + [fb.verdict ? escapeHtml(fb.verdict) : '', fb.edit ? (fb.edit === 'none' ? 'used unedited' : escapeHtml(fb.edit) + ' edits') : '', fb.note ? escapeHtml(fb.note) : ''].filter(Boolean).join(DOT) + '</span>');
    }
    if ((r.decisions || []).length) parts.push('<span class="hint">' + r.decisions.map(function (d) { return escapeHtml(d.tool) + (d.approved ? ' approved' : ' refused'); }).join(DOT) + '</span>');
    var saved = ((w.evals && w.evals.cases) || []).some(function (c) { return c.fromRun === r.run_id; });
    if (saved) parts.push('<span class="hint">Saved as test case</span>');
    return parts.length ? '<div class="wf-run-evidence">' + parts.join('') + '</div>' : '';
  }

  function renderWorkflowsHtml(name, workflows) {
    if (workflowPageId) {
      var page = workflows.filter(function (x) { return x.id === workflowPageId; });
      if (!page.length) return '<div class="wf-empty-state"><strong>No workflow ' + escapeHtml(workflowPageId) + ' on this agent</strong><p>It may have been removed.</p><a class="wf-new-btn" href="/agents/config?agent=' + encodeURIComponent(name) + '&tab=workflows">See its workflows</a></div>';
      workflows = page;
    }
    if (!workflows.length) {
      return '<div class="wf-empty-state"><strong>No workflows yet</strong><p>Say what this agent should do in a sentence or two, or start from an example, and it' + String.fromCharCode(8217) + 's planned and set up for you.</p><a class="wf-new-btn" data-new-workflow="' + escapeHtml(name) + '" href="/workflows?new=1&agent=' + encodeURIComponent(name) + '">Build a workflow</a></div>';
    }
    // Those that need someone first: waiting for a decision, then failed.
    var rank = function (w) { return workflowNeedsDecision(w) ? 0 : (workflowLastRun(w) || {}).status === 'error' ? 1 : 2; };
    var sorted = workflows.map(function (w, i) { return { w: w, i: i }; }).sort(function (a, b) { return rank(a.w) - rank(b.w) || a.i - b.i; }).map(function (x) { return x.w; });
    return '<div class="wf-list-box' + (workflowPageId ? ' wf-page-box' : '') + '">' + sorted.map(function (w) {
      var paramNames = Object.keys(w.parameters || {});
      var params = paramNames.map(function (p) {
        var spec = w.parameters[p];
        // One line to start, growing as an email or a thread is pasted in
        // (wireWorkflowCard sizes it).
        return '<label class="workflow-param"><span class="workflow-param-k">' + escapeHtml(p) + (spec.required ? '' : ' <span class="hint">optional</span>') + '</span>' +
          inputControlHtml(p, spec, spec.required) + '</label>';
      }).join('');
      // Recent runs, one line each, opening the case (where everything
      // about it is).
      var runs = (w.recentRuns || []).map(function (r) {
        var pill = r.status === 'done' ? '<span class="le-pill good">Done</span>'
          : r.status === 'error' ? '<span class="le-pill bad">Failed</span>'
          : r.status === 'awaiting_approval' ? '<span class="le-pill ask">Waiting</span>'
          : '<span class="le-pill accent">Running</span>';
        var values = r.params ? Object.keys(r.params).map(function (k) { return k + ': ' + r.params[k]; }).join(DOT) : '';
        var outcome = r.status === 'error' ? (r.error || '') : (r.result || '');
        var line = (values ? values + DOT : '') + outcome;
        return '<li class="wf-run-line">' + pill +
          '<a class="wf-run-link" href="' + inboxHref(r.run_id) + '"><span class="wf-run-when">' + escapeHtml(new Date(r.started_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })) + '</span>' +
          '<span class="wf-run-text">' + escapeHtml(line.length > 160 ? line.slice(0, 160) + String.fromCharCode(8230) : line) + '</span></a>' +
          (r.versions && (r.versions.workflow || r.versions.brief) ? '<span class="hint">v' + (r.versions.workflow || r.versions.brief) + '</span>' : '') +
          runEvidenceHtml(w, r) + '</li>';
      }).join('');
      var last = workflowLastRun(w);
      // What it is first; a link to one of its runs opens on Activity.
      var tab = wfTab(workflowTabs[w.id] || (workflowPageId && pageParams.get('run') ? 'runs' : 'overview'));
      var open = openWorkflowId === w.id;
      var panel = function (key, html) { return '<div class="wf-panel" data-panel="' + key + '"' + (tab === key ? '' : ' hidden') + '>' + html + '</div>'; };
      var tabBtn = function (key, label) { return '<button type="button" role="tab" class="wf-tab" data-tab="' + key + '" aria-selected="' + (tab === key) + '">' + label + '</button>'; };
      if (workflowPageId) {
        var agentLabel = currentCfg && currentCfg.displayName ? currentCfg.displayName : name;
        document.title = w.title + ' ' + String.fromCharCode(183) + ' ' + agentLabel;
        return '<article class="workflow-card wf-page is-open' + (tab === 'overview' ? ' on-overview' : '') + '" data-workflow="' + escapeHtml(w.id) + '">' +
          '<header class="wf-page-head">' +
            // A top bar like the other pages': where you are, and Edit.
            '<div class="wf-page-crumb-row"><button type="button" class="le-menu-btn" data-le-menu aria-label="Open navigation">&#9776;</button>' +
              '<div class="le-crumb"><a href="/workflows">Workflows</a><span class="le-crumb-sep" aria-hidden="true">/</span><a href="/agents/config?agent=' + encodeURIComponent(name) + '&tab=workflows">' + escapeHtml(agentLabel) + '</a><span class="le-crumb-sep" aria-hidden="true">/</span><span class="le-crumb-here">' + escapeHtml(w.title) + '</span></div>' +
              '<span class="wf-row-actions"><button type="button" class="workflow-edit le-btn-dark">Edit workflow</button></span></div>' +
            '<div class="wf-page-hero"><h1>' + escapeHtml(w.title) + '</h1>' +
            (w.description && w.description !== w.title ? '<p class="wf-page-desc">' + escapeHtml(w.description) + '</p>' : '') +
            // What it does, in its own words: the start of its instructions.
            (w.instructions ? '<div class="wf-page-instr"><p>' + escapeHtml(w.instructions) + '</p><button type="button" class="wf-link" data-goto-tab="overview">Read its instructions</button></div>' : '') +
            '<div class="wf-page-meta">' +
              '<span class="wf-page-meta-item"><span class="wf-page-meta-k">Agent</span><a href="/agents/config?agent=' + encodeURIComponent(name) + '">' + escapeHtml(agentLabel) + '</a></span>' +
              '<span class="wf-page-meta-item"><span class="wf-page-meta-k">Starts</span><span class="wf-page-starts">' + workflowStartsSummary(w) + '</span></span>' +
              '<span class="wf-page-meta-item"><span class="wf-page-last">' + workflowLastRunHtml(last) + '</span></span>' +
              // Filled by loadWorkflowVersions.
              '<span class="wf-page-meta-item wf-page-version-item" title="See past versions or go back to an earlier one" hidden><span class="wf-page-meta-k">Live</span><span class="wf-page-version"></span></span>' +
              '<button type="button" class="wf-page-meta-item wf-page-auto" data-goto-tab="draft" title="Improvements that pass their checks are published on their own. Change it in Draft &amp; Test."' + (nudgeChannels(w).autoPublish ? '' : ' hidden') + '>Auto-improve</button>' +
              (w.jobs && w.jobs.length ? '<span class="wf-page-meta-item"><span class="wf-page-meta-k">For goal</span><span>' + w.jobs.map(function (j) { return '<a href="/goals?goal=' + encodeURIComponent(j.id) + '">' + escapeHtml(j.title) + '</a>'; }).join(', ') + '</span></span>' : '') +
            '</div></div>' +
          '</header>' +
          workflowDraftBannerHtml(w) +
          workflowTodosHtml(w, name) +
          '<div class="wf-row-body wf-page-body">' +
            '<div class="wf-tabs" role="tablist">' + tabBtn('overview', 'Overview') + tabBtn('runs', 'Runs') + tabBtn('draft', 'Draft &amp; Test' + (w.draft ? ' <span class="wf-tab-dot" title="A draft is open"></span>' : '')) + tabBtn('history', 'Versions') + '</div>' +
            panel('overview', workflowOverviewTabHtml(w, name, params)) +
            panel('runs', workflowActivityHtml(w, runs, name) + workflowFeedbackHtml()) +
            panel('draft', workflowDraftTestHtml(w)) +
            panel('history', workflowVersionsHtml()) +
            '<div class="hint workflow-result"></div>' +
            '<div class="wf-row-foot"><span></span><button type="button" class="wf-remove workflow-forget" title="Its schedules and webhooks go; its instructions stay as a skill for Chat">Remove</button></div>' +
          '</div>' +
        '</article>';
      }
      return '<article class="workflow-card wf-row' + (open ? ' is-open' : '') + '" data-workflow="' + escapeHtml(w.id) + '">' +
        '<div class="wf-row-head" role="button" tabindex="0" aria-expanded="' + open + '">' +
          // The workflow icon the Workflows page uses; green when a
          // schedule or webhook starts it.
          '<span class="wf-row-icon' + (w.webhooks || (w.schedules || []).some(function (x) { return x.status !== 'paused' && x.status !== 'cancelled' && x.status !== 'done'; }) ? ' live' : '') + '" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/><path d="M7 11v3a3 3 0 0 0 3 3h3"/></svg></span>' +
          '<div class="wf-row-main"><strong>' + escapeHtml(w.title) + '</strong>' +
            // The job(s) it does, linking back to each job's page.
            (w.jobs && w.jobs.length ? '<span class="wf-row-job">For goal: ' + w.jobs.map(function (j) { return '<a href="/goals?goal=' + encodeURIComponent(j.id) + '">' + escapeHtml(j.title) + '</a>'; }).join(', ') + '</span>' : '') + '</div>' +
          '<span class="wf-row-starts">' + workflowStartsSummary(w) + '</span>' +
          '<span class="wf-row-last">' + workflowLastRunHtml(last) + '</span>' +
          '<span class="wf-row-actions"><button type="button" class="workflow-triggers-open">Triggers</button><button type="button" class="workflow-edit">Edit</button></span>' +
        '</div>' +
        '<div class="wf-row-body"' + (open ? '' : ' hidden') + '>' +
          // What it does, in full, once it's open (the row shows just its name).
          (w.description && w.description !== w.title ? '<p class="wf-desc">' + escapeHtml(w.description) + '</p>' : '') +
          workflowTodosHtml(w, name) +
          '<div class="wf-tabs" role="tablist">' + tabBtn('overview', 'Overview') + tabBtn('runs', 'Runs') + tabBtn('draft', 'Draft &amp; Test' + (w.draft ? ' <span class="wf-tab-dot" title="A draft is open"></span>' : '')) + tabBtn('history', 'Versions') + '</div>' +
          panel('overview', workflowOverviewTabHtml(w, name, params)) +
          panel('runs', workflowActivityHtml(w, runs, name) + workflowFeedbackHtml()) +
          panel('draft', workflowDraftTestHtml(w)) +
          panel('history', workflowVersionsHtml()) +
          '<div class="hint workflow-result"></div>' +
          '<div class="wf-row-foot"><span class="hint">Skill <code>' + escapeHtml(w.id) + '</code></span><button type="button" class="wf-remove workflow-forget" title="Its schedules and webhooks go; its instructions stay as a skill for Chat">Remove</button></div>' +
        '</div>' +
        '</article>';
    }).join('') + '</div>';
  }

  // The Overview's Workflows tile: how many, the next scheduled run, and
  // any waiting for a decision.
  function fillWorkflowsCard(workflows) {
    var value = detail.querySelector('#ovWorkflowsValue');
    var detailEl = detail.querySelector('#ovWorkflowsDetail');
    if (!value || !detailEl) return;
    value.textContent = String(workflows.length);
    var next = null;
    var waiting = 0;
    workflows.forEach(function (w) {
      (w.schedules || []).forEach(function (x) {
        if (x.waiting) waiting++;
        if (x.status === 'scheduled' && x.nextRunAt && (!next || x.nextRunAt < next)) next = x.nextRunAt;
      });
      (w.recentRuns || []).forEach(function (r) { if (r.status === 'awaiting_approval') waiting++; });
    });
    var parts = [];
    if (waiting) parts.push(waiting + ' waiting for a decision');
    if (next) parts.push('next run ' + new Date(next).toLocaleString());
    detailEl.textContent = parts.join(' \u00b7 ') || (workflows.length ? 'Run by hand, by an app or a webhook' : 'Build a workflow for this agent');
  }

  var workflowsRefreshTimer = null;
  // Set by a workflow's "Add a schedule", for the Schedules tab's form.
  var pendingScheduleWorkflow = null;
  // Set by a schedule's Edit on a workflow's Triggers: the schedule to open in Edit schedule.
  var pendingScheduleEdit = null;
  // Create schedule was opened from a workflow's Triggers: its card refreshes after.
  var scheduleFromWorkflow = false;
  // Set by a workflow's Edit on the Skills list: the workflow to open in
  // its editor once the Workflows tab has drawn it.
  var pendingWorkflowEdit = null;

  function openPendingWorkflowEdit() {
    if (!pendingWorkflowEdit) return;
    var card = detail.querySelector('.workflow-card[data-workflow="' + CSS.escape(pendingWorkflowEdit) + '"]');
    if (!card) return;
    pendingWorkflowEdit = null;
    openWorkflowEditor(currentName, card);
    card.scrollIntoView({ block: 'start' });
  }

  // Set by a schedule on a workflow card (or a #schedule-<id> link): the
  // Schedules tab's row to show.
  var pendingScheduleFocus = /^#schedule-/.test(location.hash) ? location.hash.slice('#schedule-'.length) : null;

  // Scrolls to that row and marks it for a moment, once the tab has drawn
  // it (it may still be loading).
  function focusScheduleRow(tries) {
    if (!pendingScheduleFocus) return;
    var row = detail.querySelector('#schedule-' + CSS.escape(pendingScheduleFocus));
    if (!row) {
      if ((tries || 0) < 40) setTimeout(function () { focusScheduleRow((tries || 0) + 1); }, 150);
      return;
    }
    pendingScheduleFocus = null;
    row.scrollIntoView({ block: 'center' });
    row.classList.add('schedule-focus');
    setTimeout(function () { row.classList.remove('schedule-focus'); }, 2500);
  }
  var workflowsById = {};
  // Set while a workflow's editor is open, so the running-run refresh
  // doesn't redraw the card under someone typing.
  var workflowEditing = false;
  // Whether redrawing the cards now would lose something: a dialog open,
  // a panel open (Choose tools, Improve from feedback's suggestions), or a
  // webhook secret or a run's values being typed. An input still holding
  // its default value hasn't been touched, so it doesn't count.
  function workflowInputInUse() {
    if (document.querySelector('dialog[open]')) return true;
    if (detail.querySelector('.wf-tp:not([hidden]), .wf-fb-sugg:not([hidden])')) return true;
    var inputs = detail.querySelectorAll('.workflow-hooks input, .workflow-params textarea, .workflow-params input, .workflow-params select');
    for (var i = 0; i < inputs.length; i++) {
      var el = inputs[i];
      if (el === document.activeElement) return true;
      var changed = el.tagName === 'SELECT' ? Array.prototype.some.call(el.options, function (o) { return o.selected !== o.defaultSelected; }) : el.value !== el.defaultValue;
      if (changed) return true;
    }
    return false;
  }
  // While something runs, the cards are redrawn every few seconds; while
  // redrawing would lose something, it waits and looks again, rather than
  // stopping for good.
  function scheduleWorkflowsRefresh(name) {
    if (workflowsRefreshTimer) clearTimeout(workflowsRefreshTimer);
    workflowsRefreshTimer = setTimeout(function () {
      workflowsRefreshTimer = null;
      if (currentName !== name || currentTab !== 'workflows') return;
      if (workflowEditing || workflowInputInUse()) { scheduleWorkflowsRefresh(name); return; }
      loadWorkflowsSection(name);
    }, 3000);
  }

  function loadWorkflowsSection(name) {
    var el = detail.querySelector('#workflowsContent');
    if (!el) return;
    // Keep the sidebar's workflow list in step (running or pending).
    if (window.leShell && window.leShell.reloadWorkflows) window.leShell.reloadWorkflows();
    if (workflowsRefreshTimer) { clearTimeout(workflowsRefreshTimer); workflowsRefreshTimer = null; }
    fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/workflows').then(function (r) {
      if (currentName !== name) return;
      if (!r.ok) { el.innerHTML = '<p class="error">Could not load workflows: ' + escapeHtml(r.body.error || 'unknown error') + '</p>'; return; }
      var workflows = r.body.workflows || [];
      workflowsMeta = { policies: r.body.policies || '', agentModel: r.body.agentModel || '', messaging: r.body.messaging || null, agentTools: r.body.agentTools || null, limits: r.body.limits || null };
      fillWorkflowsCard(workflows);
      leShell.setCount('workflows', workflows.length);
      workflowsById = {};
      workflows.forEach(function (w) { workflowsById[w.id] = w; });
      // A refresh keeps the suggestions it already shows until they're
      // fetched again, so what's below them doesn't jump up and back down.
      var shownCandidates = {};
      // And the rows someone opened or closed stay that way.
      var keptOpen = {};
      var openRows = el.querySelectorAll('.workflow-card details[data-keep]');
      for (var kp = 0; kp < openRows.length; kp++) keptOpen[openRows[kp].closest('.workflow-card').dataset.workflow + ' ' + openRows[kp].dataset.keep] = openRows[kp].open;
      var oldBoxes = el.querySelectorAll('.workflow-card .wf-candidates');
      for (var ob = 0; ob < oldBoxes.length; ob++) shownCandidates[oldBoxes[ob].closest('.workflow-card').dataset.workflow] = oldBoxes[ob].innerHTML;
      el.innerHTML = renderWorkflowsHtml(name, workflows);
      var newBoxes = el.querySelectorAll('.workflow-card .wf-candidates');
      for (var nb = 0; nb < newBoxes.length; nb++) {
        var kept = shownCandidates[newBoxes[nb].closest('.workflow-card').dataset.workflow];
        if (kept) newBoxes[nb].innerHTML = kept;
      }
      var keep = el.querySelectorAll('.workflow-card details[data-keep]');
      for (var kq = 0; kq < keep.length; kq++) {
        var was = keptOpen[keep[kq].closest('.workflow-card').dataset.workflow + ' ' + keep[kq].dataset.keep];
        if (was !== undefined) keep[kq].open = was;
      }
      var cards = el.querySelectorAll('.workflow-card');
      // Each card lists its webhooks as it's wired, a waiting one's setup
      // steps included.
      for (var i = 0; i < cards.length; i++) wireWorkflowCard(name, cards[i]);
      openPendingWorkflowEdit();
      // Keep a running run's status current while the Overview is open.
      var running = workflows.some(function (w) { return (w.recentRuns || []).some(function (x) { return x.status === 'running'; }) || (w.evals && w.evals.running); });
      if (running && currentTab === 'workflows') scheduleWorkflowsRefresh(name);
    });
  }

  // ---- An input's type (core/input-schema.ts), as the editor offers it:
  // a type, or text with a format. "" is plain text.
  var INPUT_KINDS = [['', 'Text'], ['string:email', 'Email'], ['string:date', 'Date'], ['string:uri', 'Link'], ['number', 'Number'], ['integer', 'Whole number'], ['boolean', 'Yes or no'], ['array', 'List (JSON)'], ['object', 'Object (JSON)']];
  function inputKindOf(spec) {
    if (!spec || !spec.type || spec.type === 'string') return spec && spec.format ? 'string:' + spec.format : '';
    return spec.type;
  }
  // An input's type and limits in words, for the contract.
  function inputTypeText(spec) {
    var kind = inputKindOf(spec);
    var label = INPUT_KINDS.filter(function (k) { return k[0] === kind; })[0];
    var parts = [];
    if (kind) parts.push(label ? label[1].toLowerCase() : kind);
    if (spec.enum) parts.push('one of ' + spec.enum.join(', '));
    if (spec.minimum != null) parts.push('at least ' + spec.minimum);
    if (spec.maximum != null) parts.push('at most ' + spec.maximum);
    if (spec.pattern) parts.push('matching ' + spec.pattern);
    if (spec.default !== undefined) parts.push('default ' + (typeof spec.default === 'string' ? spec.default : JSON.stringify(spec.default)));
    return parts.join(', ');
  }
  // The field a run's value is typed into: a choice for allowed values or
  // yes/no, a number or a date picker, else a box that grows.
  function inputControlHtml(fieldName, spec, required) {
    var req = required ? ' required' : '';
    var ph = escapeHtml(spec.description || '');
    var dflt = spec.default !== undefined ? (typeof spec.default === 'string' ? spec.default : JSON.stringify(spec.default)) : '';
    var opt = function (v, label, sel) { return '<option value="' + escapeHtml(v) + '"' + (sel ? ' selected' : '') + '>' + escapeHtml(label) + '</option>'; };
    if (spec.enum && spec.enum.length) {
      return '<select name="' + escapeHtml(fieldName) + '"' + req + '>' + opt('', required ? 'Choose' + String.fromCharCode(8230) : '(none)', !dflt) +
        spec.enum.map(function (v) { return opt(String(v), String(v), String(v) === dflt); }).join('') + '</select>';
    }
    if (spec.type === 'boolean') return '<select name="' + escapeHtml(fieldName) + '"' + req + '>' + opt('', required ? 'Choose' + String.fromCharCode(8230) : '(none)', !dflt) + opt('true', 'Yes', dflt === 'true') + opt('false', 'No', dflt === 'false') + '</select>';
    if (spec.type === 'number' || spec.type === 'integer') return '<input type="number" name="' + escapeHtml(fieldName) + '"' + req + (spec.type === 'integer' ? ' step="1"' : ' step="any"') + (spec.minimum != null ? ' min="' + spec.minimum + '"' : '') + (spec.maximum != null ? ' max="' + spec.maximum + '"' : '') + ' placeholder="' + ph + '" value="' + escapeHtml(dflt) + '">';
    if (spec.format === 'date') return '<input type="date" name="' + escapeHtml(fieldName) + '"' + req + ' value="' + escapeHtml(dflt) + '">';
    return '<textarea rows="1" name="' + escapeHtml(fieldName) + '"' + req + ' placeholder="' + ph + '">' + escapeHtml(dflt) + '</textarea>';
  }

  // ---- The workflow editor: its title, its instructions (the skill body)
  // and the values a run is given. What starts it is on the card.
  function workflowParamRowHtml(pname, spec) {
    var kind = inputKindOf(spec);
    var dflt = spec && spec.default !== undefined ? (typeof spec.default === 'string' ? spec.default : JSON.stringify(spec.default)) : '';
    // Limits the editor has no field for (a pattern, a minimum…), kept as
    // they are when the row is saved.
    var kept = {};
    ['pattern', 'minimum', 'maximum', 'minLength', 'maxLength'].forEach(function (k) { if (spec && spec[k] !== undefined) kept[k] = spec[k]; });
    var hasLimits = Boolean((spec && spec.enum && spec.enum.length) || dflt);
    return '<div class="workflow-param-row" data-kept="' + escapeHtml(JSON.stringify(kept)) + '">' +
      '<div class="wp-line"><input class="wp-name" aria-label="Input name" placeholder="order_number" value="' + escapeHtml(pname || '') + '">' +
        '<select class="wp-type" aria-label="Type">' + INPUT_KINDS.map(function (k) { return '<option value="' + k[0] + '"' + (k[0] === kind ? ' selected' : '') + '>' + k[1] + '</option>'; }).join('') + '</select>' +
        '<button type="button" class="wp-remove" aria-label="Remove this input" title="Remove">&times;</button></div>' +
      '<input class="wp-desc" aria-label="What it is" placeholder="What it is, e.g. The order to check" value="' + escapeHtml((spec && spec.description) || '') + '">' +
      '<div class="wp-line wp-line-foot"><label class="wp-req"><input type="checkbox" class="wp-required"' + (spec && spec.required ? ' checked' : '') + '> Required</label>' +
        '<details class="wp-more"' + (hasLimits ? ' open' : '') + '><summary>Allowed values and default</summary>' +
        '<div class="wp-limits"><input class="wp-enum" aria-label="Allowed values" placeholder="Allowed values, comma-separated" value="' + escapeHtml(spec && spec.enum ? spec.enum.join(', ') : '') + '">' +
          '<input class="wp-default" aria-label="Default" placeholder="Default" value="' + escapeHtml(dflt) + '"></div></details></div></div>';
  }
  // A row's input, as saved: its description, whether it's required, and
  // its type, allowed values and default. The server checks them.
  function paramFromRow(row) {
    var kind = row.querySelector('.wp-type').value;
    var p = { description: row.querySelector('.wp-desc').value.trim(), required: row.querySelector('.wp-required').checked };
    if (kind.indexOf('string:') === 0) p.format = kind.slice(7);
    else if (kind) p.type = kind;
    var numeric = p.type === 'number' || p.type === 'integer';
    var allowed = row.querySelector('.wp-enum').value.split(',').map(function (v) { return v.trim(); }).filter(Boolean);
    if (allowed.length) p.enum = numeric ? allowed.map(Number) : allowed;
    var d = row.querySelector('.wp-default').value.trim();
    if (d) p['default'] = d;
    // The limits it had, where they still fit its type.
    var kept = {};
    try { kept = JSON.parse(row.getAttribute('data-kept') || '{}'); } catch (e) {}
    Object.keys(kept).forEach(function (k) {
      var forNumbers = k === 'minimum' || k === 'maximum';
      if (forNumbers ? numeric : !p.type) p[k] = kept[k];
    });
    return p;
  }

  ${WORKFLOW_SECTIONS_SCRIPT}

  function workflowEditorHtml(w, heading) {
    var rows = Object.keys(w.parameters || {}).map(function (p) { return workflowParamRowHtml(p, w.parameters[p]); }).join('');
    var RSQ2 = String.fromCharCode(8217);
    // More options start open only when one of them is set.
    var moreOpen = Boolean(w.output || w.outputSchema || w.model);
    return '<form class="workflow-editor-form wfe">' +
      '<div class="wfe-head"><div class="wfe-title"><h2>' + heading + '</h2><span class="wfe-id">ID <code>' + escapeHtml(w.id) + '</code></span></div>' +
        '<button type="button" class="wp-cancel">Cancel</button><button type="submit" class="primary wp-save-draft">Save as draft</button><button type="submit" class="primary wp-save-publish" hidden>Save and review</button></div>' +
      '<div class="wfe-body">' +
        '<div class="wfe-main">' +
          '<label class="wfe-field"><span class="wfe-k">Title</span><input name="title" maxlength="120" value="' + escapeHtml(w.title) + '"></label>' +
          '<label class="wfe-field"><span class="wfe-k">Description</span><input name="description" maxlength="500" required value="' + escapeHtml(w.description) + '">' +
            '<span class="wfe-hint">One line on what it does. In Chat, the agent uses it to recognise the workflow.</span></label>' +
          '<div class="wfe-field wfe-instr"><div class="wfe-row"><label class="wfe-k" for="wpInstructions">Instructions</label><span class="wfe-hint">What the agent is told on every run. Write <code>$name</code> for an input' + RSQ2 + 's value.</span><button type="button" class="wp-preview">Preview</button></div>' +
            '<div class="wp-preview-box" hidden><div class="wfe-hint">What a run starts with, with sample values (not saved):</div><pre class="wp-preview-text"></pre></div>' +
            '<textarea id="wpInstructions" name="instructions" maxlength="30000" rows="16" required>' + escapeHtml(w.instructions) + '</textarea>' +
            '<div class="wp-sections"><span class="wfe-hint">Add a section:</span>' + workflowSectionButtonsHtml() + '</div>' +
            '<p class="wfe-hint workflow-editor-check" style="margin:0"></p></div>' +
        '</div>' +
        '<div class="wfe-side">' +
          '<div class="wfe-field"><div class="wfe-row"><span class="wfe-k">Inputs</span><span class="wfe-hint">Values each run is given; apps send them as params.</span></div>' +
            '<div class="workflow-param-rows">' + rows + '</div>' +
            '<button type="button" class="wp-add">+ Add input</button>' +
            '<p class="wfe-hint wp-long-note">A long input, like an email or a thread, is listed above the instructions: refer to it by name (the customer' + RSQ2 + 's email, above) rather than writing $name.</p></div>' +
          '<details class="wfe-more"' + (moreOpen ? ' open' : '') + '><summary>More options <span class="wfe-hint">result format, output schema, model</span></summary>' +
            '<label class="wfe-field"><span class="wfe-k">Result format <span class="wfe-opt">optional</span></span>' +
              '<span class="wfe-hint">Most workflows leave this empty, and the agent replies in its own words. Fill it in only when the reply must follow a set shape, e.g. ' + String.fromCharCode(8220) + 'The draft only, then a line Flag: reason if a person must act.' + String.fromCharCode(8221) + '</span>' +
              '<textarea name="output" rows="2" maxlength="2000">' + escapeHtml(w.output || '') + '</textarea></label>' +
            '<label class="wfe-field"><span class="wfe-k">Output schema <span class="wfe-opt">optional</span></span>' +
              '<span class="wfe-hint">A JSON Schema the result must match, for apps and the next workflow in a chain. A result that doesn' + RSQ2 + 't match goes back to the agent to fix, twice at most.</span>' +
              '<textarea name="outputSchema" class="wp-schema" rows="5" spellcheck="false" placeholder="' + escapeHtml('{ "type": "object", "properties": { "summary": { "type": "string" } }, "required": ["summary"] }') + '">' + escapeHtml(w.outputSchema ? JSON.stringify(w.outputSchema, null, 2) : '') + '</textarea></label>' +
            '<div class="wfe-field"><span class="wfe-k">Model <span class="wfe-opt">optional</span></span>' +
              '<span class="wfe-hint">For this workflow only. Empty uses the agent' + RSQ2 + 's' + (workflowsMeta.agentModel ? ', ' + escapeHtml(workflowsMeta.agentModel) : '') + '.</span>' +
              '<div class="wp-model-row"><select name="modelProvider" aria-label="Provider"><option value="">The agent' + RSQ2 + 's model</option>' +
                ['openai', 'anthropic', 'gemini', 'deepseek', 'kimi', 'glm', 'xai', 'meta'].map(function (p) { return '<option value="' + p + '"' + (w.model && w.model.provider === p ? ' selected' : '') + '>' + p + '</option>'; }).join('') +
              '</select><input name="modelName" aria-label="Model name" placeholder="e.g. gpt-6.1-sol" value="' + escapeHtml((w.model && w.model.model) || '') + '"></div></div>' +
          '</details>' +
        '</div>' +
      '</div>' +
      '<div class="wfe-foot">' +
        // Save and review shows once the workspace's Publishing setting is
        // known not to require review (openWorkflowEditor).
        '<label class="wp-note-field" hidden><span class="wfe-k">What changed <span class="wfe-opt">optional</span></span><input name="publishNote" maxlength="500" placeholder="e.g. Ask for the order number before looking it up"></label>' +
        '<span class="wfe-hint wp-save-hint">Runs keep using the published workflow until you publish.</span>' +
        '<div class="wfe-hint workflow-editor-result" role="status"></div>' +
      '</div></form>';
  }

  // Placeholders the instructions use that no parameter declares, and
  // declared parameters nothing uses.
  function workflowPlaceholderCheck(w, form) {
    var used = {};
    var pattern = new RegExp('[$]([a-z_][a-z0-9_]*)', 'g');
    var text = form.querySelector('[name="instructions"]').value;
    var m;
    while ((m = pattern.exec(text))) used[m[1]] = true;
    var declared = {};
    var names = form.querySelectorAll('.wp-name');
    for (var i = 0; i < names.length; i++) if (names[i].value.trim()) declared[names[i].value.trim()] = true;
    var notes = [];
    var missing = Object.keys(used).filter(function (n) { return !declared[n]; });
    var unused = Object.keys(declared).filter(function (n) { return !used[n]; });
    if (missing.length) notes.push('Uses ' + missing.map(function (n) { return '$' + n; }).join(', ') + ', which ' + (missing.length > 1 ? 'aren' : 'isn') + String.fromCharCode(8217) + 't an input: add ' + (missing.length > 1 ? 'them' : 'it') + ' under Inputs, or the text stays as written.');
    if (unused.length) notes.push(unused.join(', ') + ' ' + (unused.length > 1 ? 'aren' : 'isn') + String.fromCharCode(8217) + 't written in the instructions: each run adds ' + (unused.length > 1 ? 'them' : 'it') + ' with the inputs, above the instructions.');
    form.querySelector('.workflow-editor-check').textContent = notes.join(' ');
  }

  // A workflow with its draft's edits over it, for the editor.
  function withDraftFields(w) {
    if (!w.draft) return w;
    var f = w.draft.fields || {};
    var out = {};
    Object.keys(w).forEach(function (k) { out[k] = w[k]; });
    ['title', 'description', 'instructions', 'parameters', 'output', 'outputSchema', 'model'].forEach(function (k) {
      if (f[k] !== undefined) out[k] = f[k] === null ? undefined : f[k];
    });
    return out;
  }

  // A draft not yet published: who saved it and when, and what to do.
  function workflowDraftBannerHtml(w) {
    if (!w.draft) return '';
    var d = w.draft;
    var at = new Date(d.savedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    return '<div class="wf-draft" role="status"><span class="le-pill warn">Draft</span>' +
      '<span>Not published' + (d.savedBy ? ': saved by ' + escapeHtml(d.savedBy) : ': saved') + ', ' + escapeHtml(at) + '. Runs use the published workflow until you publish it.</span>' +
      '<span class="wf-draft-actions"><button type="button" class="primary wf-draft-publish">Review and publish</button><button type="button" class="wf-draft-edit">Edit draft</button><button type="button" class="delete-btn wf-draft-discard">Discard</button></span></div>';
  }

  // The steps it was created without a tool for (core/workflows.ts's
  // todos): where to add one, and Done once it has it.
  function workflowTodosHtml(w, name) {
    if (!w.todos || !w.todos.length) return '';
    var apps = '/agents/config?agent=' + encodeURIComponent(name) + '&tab=abilities';
    return '<div class="wf-todos" role="status"><strong>To do</strong><ul>' + w.todos.map(function (t) {
      return '<li><span>Find or add a tool for <b>' + escapeHtml(t.step) + '</b>' + (t.missing ? ': ' + escapeHtml(t.missing) : '') + '</span>' +
        '<span class="wf-todo-actions"><a href="' + apps + '">Abilities and apps</a><button type="button" class="plain wf-todo-done" data-step="' + escapeHtml(t.step) + '">Done</button></span></li>';
    }).join('') + '</ul><span class="hint">Then edit the workflow so that step uses the tool.</span></div>';
  }
  function wireTodos(name, card) {
    var id = card.dataset.workflow;
    var buttons = card.querySelectorAll('.wf-todo-done');
    for (var i = 0; i < buttons.length; i++) buttons[i].addEventListener('click', function (ev) {
      var btn = ev.currentTarget;
      btn.disabled = true;
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(id) + '/todos', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ step: btn.dataset.step }) }).then(function (r) {
        if (!r.ok) { btn.disabled = false; return; }
        if (workflowsById[id]) workflowsById[id].todos = r.body.todos;
        var li = btn.closest('li');
        var box = btn.closest('.wf-todos');
        if (li) li.remove();
        if (box && !box.querySelector('li')) box.remove();
      });
    });
  }

  // The Workflow tab's Tools: limit it to what it uses, or Choose tools
  // (ticks by app, search, Save). Saved straight away; its next run
  // follows it.
  function wireToolList(name, card) {
    var id = card.dataset.workflow;
    var section = card.querySelector('.wf-tools');
    if (!section) return;
    var panel = section.querySelector('.wf-tp');
    var w = function () { return workflowsById[id] || {}; };
    var picked = {};
    var filter = '';
    var expanded = {};
    var save = function (list, btn) {
      if (btn) { btn.disabled = true; btn.textContent = 'Saving' + String.fromCharCode(8230); }
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(id) + '/draft', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ allowedTools: list }) }).then(function (r) {
        if (!r.ok) { if (btn) { btn.disabled = false; btn.textContent = 'Save to draft'; } return; }
        workflowTabs[id] = 'overview';
        loadWorkflowsSection(name);
      }).catch(function () {
        if (btn) { btn.disabled = false; btn.textContent = 'Save to draft'; }
      });
    };
    var draw = function () {
      var keep = panel.querySelector('.wf-tp-list');
      var top = keep ? keep.scrollTop : 0;
      panel.innerHTML = toolPickerHtml(w(), picked, filter, expanded);
      var list = panel.querySelector('.wf-tp-list');
      if (list) list.scrollTop = top;
      // Some of an app's tools on: its box shows it.
      panel.querySelectorAll('.wf-tp-gcheck[data-some]').forEach(function (c) { c.indeterminate = true; });
    };
    var open = function () {
      picked = {};
      offeredTools(w()).forEach(function (t) { picked[t.name] = true; });
      filter = '';
      // Open: the apps it uses tools of, or the only one.
      expanded = {};
      var groups = toolGroups(workflowsMeta.agentTools || []);
      groups.forEach(function (g) { if (groups.length === 1 || g.tools.some(function (t) { return picked[t.name]; })) expanded[g.name] = true; });
      panel.hidden = false;
      draw();
      var chooseBtn = section.querySelector('.wf-tools-choose');
      if (chooseBtn) chooseBtn.textContent = 'Close';
    };
    var close = function () {
      panel.hidden = true;
      panel.innerHTML = '';
      var chooseBtn = section.querySelector('.wf-tools-choose');
      if (chooseBtn) chooseBtn.textContent = 'Choose tools';
    };
    section.addEventListener('click', function (ev) {
      var t = ev.target;
      if (t.closest('.wf-tools-choose')) { if (panel.hidden) open(); else close(); return; }
      // A tool: what it does, in full, under its app; again to close.
      var chip = t.closest('.wf-tool-btn');
      if (chip) {
        var group = chip.closest('.wf-tools-group');
        var info = group.querySelector('.wf-tool-info');
        var was = chip.getAttribute('aria-expanded') === 'true';
        group.querySelectorAll('.wf-tool-btn').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
        if (was) { info.hidden = true; return; }
        var tool = (workflowsMeta.agentTools || []).filter(function (x) { return x.name === chip.dataset.tool; })[0] || {};
        var fixed = textNamesTool(effectiveInstructions(w()), chip.dataset.tool);
        info.innerHTML = '<div><code>' + escapeHtml(chip.dataset.tool) + '</code> <span class="wf-tool ' + escapeHtml(tool.decision || '') + '" style="border:0;padding:0;background:none;font-family:inherit"><span class="wf-tool-dot"></span>' + (TOOL_DECISION[tool.decision] || '') + '</span></div>' +
          '<div>' + escapeHtml(tool.description || 'No description.') + '</div>' +
          '<div class="hint">' + (fixed ? 'Named in its instructions, so always offered.' : 'On its tool list: remove it with Choose tools.') + (tool.tokens ? ' About ' + tokensText(tool.tokens) + ' tokens per model call.' : '') + '</div>';
        info.hidden = false;
        chip.setAttribute('aria-expanded', 'true');
        return;
      }
      // The tools its instructions name, as the draft has them.
      if (t.closest('.wf-tools-only')) { save((workflowsMeta.agentTools || []).filter(function (x) { return textNamesTool(effectiveInstructions(w()), x.name); }).map(function (x) { return x.name; }), t.closest('button')); return; }
      if (t.closest('.wf-tp-cancel')) { close(); return; }
      var toggle = t.closest('.wf-tp-gtoggle');
      if (toggle) { expanded[toggle.dataset.group] = toggle.getAttribute('aria-expanded') !== 'true'; draw(); return; }
      if (t.closest('.wf-tp-all')) { save(null, t.closest('button')); return; }
      if (t.closest('.wf-tp-every')) { (workflowsMeta.agentTools || []).forEach(function (x) { picked[x.name] = true; }); draw(); return; }
      if (t.closest('.wf-tp-named')) { picked = {}; draw(); return; }
      if (t.closest('.wf-tp-save')) {
        // Those its instructions name are offered anyway: the list keeps the rest.
        save((workflowsMeta.agentTools || []).filter(function (x) { return picked[x.name] && !textNamesTool(effectiveInstructions(w()), x.name); }).map(function (x) { return x.name; }), t.closest('button'));
      }
    });
    section.addEventListener('change', function (ev) {
      var t = ev.target;
      if (t.classList.contains('wf-tp-check')) { picked[t.dataset.tool] = t.checked; draw(); }
      else if (t.classList.contains('wf-tp-gcheck')) {
        (workflowsMeta.agentTools || []).forEach(function (x) { if ((x.group || 'Its own tools') === t.dataset.group) picked[x.name] = t.checked; });
        draw();
      }
    });
    section.addEventListener('input', function (ev) {
      if (!ev.target.classList.contains('wf-tp-filter')) return;
      filter = ev.target.value;
      draw();
      var input = panel.querySelector('.wf-tp-filter');
      if (input) { input.focus(); input.setSelectionRange(filter.length, filter.length); }
    });
  }

  // Its draft's banner: review and publish, edit it, or discard it.
  function wireDraftBanner(name, card) {
    var id = card.dataset.workflow;
    var base = '/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(id);
    var pub = card.querySelector('.wf-draft-publish');
    if (pub) pub.addEventListener('click', function () { openPublishDialog(name, workflowsById[id]); });
    var editDraft = card.querySelector('.wf-draft-edit');
    if (editDraft) editDraft.addEventListener('click', function () { openWorkflowEditor(name, card); });
    var discard = card.querySelector('.wf-draft-discard');
    if (discard) discard.addEventListener('click', function () {
      if (discard.getAttribute('data-confirming') !== '1') { discard.setAttribute('data-confirming', '1'); discard.textContent = 'Click again to discard'; return; }
      discard.disabled = true;
      fetchJsonRetryOnce(base + '/draft', { method: 'DELETE' }).then(function () { loadWorkflowsSection(name); });
    });
  }
  // After a change made in place (a webhook's URL is on screen, so the
  // card isn't redrawn): the draft as it is now, and its banner.
  function refreshDraft(name, card) {
    var id = card.dataset.workflow;
    fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(id) + '/draft').then(function (r) {
      if (!r.ok || !workflowsById[id]) return;
      if (r.body.draft) workflowsById[id].draft = r.body.draft;
      else delete workflowsById[id].draft;
      var old = card.querySelector('.wf-draft');
      var html = workflowDraftBannerHtml(workflowsById[id]);
      if (old) old.outerHTML = html || '';
      else if (html) {
        var body = card.querySelector('.wf-row-body');
        if (body) body.insertAdjacentHTML('beforebegin', html);
      }
      wireDraftBanner(name, card);
    });
  }

  // Review and publish: how the draft did on its eval cases, above Publish
  // (core: draftEvalStatus). A draft that breaks a case needs "Publish
  // anyway"; a workflow that requires a passing evaluation can't publish
  // until it has one.
  function publishEvalHtml(ev) {
    if (!ev) return '';
    var plural = function (n) { return n + (n === 1 ? ' case' : ' cases'); };
    var rule = ev.requirePass && ev.state !== 'passed' && ev.state !== 'no_cases' ? '<p class="wf-pub-rule">Test before publishing is on: pass step 2 (Test your draft) in Draft &amp; Test first.</p>' : '';
    var test = '<button type="button" class="wf-pub-test">Test draft first</button>';
    if (ev.state === 'no_cases') return '<div class="wf-pub-eval is-none"><p>No test cases yet, so it' + String.fromCharCode(8217) + 's published untested. Add test cases in Draft &amp; Test, step 2, to check changes before they go live' + (ev.requirePass ? ': from then on, a draft must pass them to publish.' : '.') + '</p></div>';
    if (ev.state === 'untested' || ev.state === 'stale') return '<div class="wf-pub-eval is-warn"><p><strong>' + (ev.state === 'untested' ? 'The draft hasn' + String.fromCharCode(8217) + 't been tested.' : 'The draft changed since its last test.') + '</strong> Test it on the ' + plural(ev.total) + ' before it goes live.</p>' + rule + test + '</div>';
    var v = ev.verdicts || { better: 0, same: 0, worse: 0, mixed: 0, unjudged: 0 };
    var against = ' than published' + (ev.publishedVersion ? ' v' + ev.publishedVersion : '');
    var counts = [v.better ? v.better + ' better' : '', v.same ? v.same + ' the same' : '', v.worse ? v.worse + ' worse' : '', v.mixed ? v.mixed + ' mixed' : '', v.unjudged ? v.unjudged + ' not judged' : ''].filter(Boolean).join(', ');
    // A case the judge couldn't judge (an error, a rate limit) isn't a pass.
    if (ev.state === 'unjudged') return '<div class="wf-pub-eval is-warn"><p><strong>' + plural((ev.unjudged || []).length) + ' couldn' + String.fromCharCode(8217) + 't be judged</strong> (case ' + (ev.unjudged || []).join(', ') + '), so the test isn' + String.fromCharCode(8217) + 't finished. Of ' + plural(ev.total) + ': ' + counts + '.</p>' + rule + test + '</div>';
    if (ev.state === 'broken') return '<div class="wf-pub-eval is-bad"><p><strong>The draft does worse on ' + plural(ev.broken.length) + '</strong> (case ' + ev.broken.join(', ') + ')' + against + '. Of ' + plural(ev.total) + ': ' + counts + '.</p>' + rule +
      (ev.requirePass ? '' : '<label class="wf-pub-anyway-row"><input type="checkbox" class="wf-pub-anyway"> Publish anyway</label>') + '</div>';
    // Green when it does better somewhere; worse nowhere but no better is neutral.
    return '<div class="wf-pub-eval ' + (v.better ? 'is-good' : 'is-none') + '"><p><strong>Tested: the draft does worse on no case' + against + '.</strong> Of ' + plural(ev.total) + ': ' + counts + '.</p></div>';
  }

  // Review and publish: what the draft changes in the published workflow,
  // the version it will be, a note kept with it, then Publish.
  function openPublishDialog(name, w, note) {
    var base = '/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(w.id);
    var holder = document.createElement('div');
    holder.innerHTML = editDialogHtml('<h3>Publish changes</h3>', '<p>' + escapeHtml(w.title) + String.fromCharCode(8217) + 's draft, against the published workflow.</p>', '<div class="wf-publish"><p class="hint">Loading' + String.fromCharCode(8230) + '</p></div>');
    var dialog = holder.firstChild;
    dialog.classList.add('workflow-publish-dialog');
    document.body.appendChild(dialog);
    var body = dialog.querySelector('.wf-publish');
    var close = function () { if (dialog.open) dialog.close(); };
    dialog.addEventListener('close', function () { dialog.remove(); });
    dialog.addEventListener('click', function (ev) { if (ev.target === dialog) close(); });
    dialog.querySelector('.hd-close').addEventListener('click', close);
    dialog.showModal();
    fetchJsonRetryOnce(base + '/draft', { headers: { accept: 'application/json' } }).then(function (r) {
      if (!r.ok) { body.innerHTML = '<p class="error">' + escapeHtml(r.body.error || 'Could not load the draft') + '</p>'; return; }
      var v = r.body;
      if (!v.draft) { body.innerHTML = '<p class="hint">There' + String.fromCharCode(8217) + 's no draft: it was published or discarded.</p>'; return; }
      if (!v.changes.length) {
        body.innerHTML = '<p>The draft is the same as the published workflow: there' + String.fromCharCode(8217) + 's nothing to publish.</p><div class="ed-actions"><button type="button" class="delete-btn wf-pub-discard">Discard the draft</button></div>';
        body.querySelector('.wf-pub-discard').addEventListener('click', function () {
          fetchJsonRetryOnce(base + '/draft', { method: 'DELETE' }).then(function () { close(); loadWorkflowsSection(name); });
        });
        return;
      }
      body.innerHTML =
        '<p class="wf-pub-version">' + (v.current ? 'Publishing makes this <strong>v' + v.next + '</strong> live ' + String.fromCharCode(8212) + ' <strong>v' + v.current + '</strong> is kept in Versions so you can go back anytime.' : 'Publishing makes this live ' + String.fromCharCode(8212) + ' every published change is saved in Versions so you can go back anytime.') + '</p>' +
        (v.stale ? '<p class="wf-pub-stale">The published workflow changed since this draft began (it was version ' + v.draft.basedOn + '). Publishing replaces those changes with the draft' + String.fromCharCode(8217) + 's: check below.</p>' : '') +
        '<h4>What' + String.fromCharCode(8217) + 's changed</h4>' + changeDetailsHtml({ changes: v.changes }) +
        publishEvalHtml(v.evaluation) +
        '<label>Note <span class="hint">(optional: what changed and why, kept with the version)</span><textarea class="wf-pub-note" rows="2" maxlength="500" placeholder="e.g. Ask for the order number before looking it up">' + escapeHtml(note || (v.draft.restoredFrom ? 'Restored version ' + v.draft.restoredFrom : '')) + '</textarea></label>' +
        '<div class="ed-actions"><span class="hint wf-pub-result" role="status"></span><button type="button" class="wf-pub-cancel">Cancel</button><button type="button" class="primary wf-pub-go">Publish version ' + (v.next || '') + '</button></div>';
      body.querySelector('.wf-pub-cancel').addEventListener('click', close);
      var go = body.querySelector('.wf-pub-go');
      // Blocked by the workflow's rule, or held until "Publish anyway".
      var ev = v.evaluation;
      var blocked = ev && ev.requirePass && ev.state !== 'passed' && ev.state !== 'no_cases';
      var anyway = body.querySelector('.wf-pub-anyway');
      if (blocked) go.disabled = true;
      else if (anyway) {
        go.disabled = true;
        anyway.addEventListener('change', function () { go.disabled = !anyway.checked; });
      }
      var testFirst = body.querySelector('.wf-pub-test');
      if (testFirst) testFirst.addEventListener('click', function () {
        testFirst.disabled = true;
        fetchJsonRetryOnce(base + '/evals/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ draft: true }) }).then(function (r) {
          if (!r.ok) { testFirst.disabled = false; body.querySelector('.wf-pub-result').textContent = r.body.error || 'Could not start the evaluation'; return; }
          close();
          workflowTabs[w.id] = 'evaluation';
          loadWorkflowsSection(name);
        });
      });
      go.addEventListener('click', function () {
        go.disabled = true;
        var result = body.querySelector('.wf-pub-result');
        result.textContent = 'Publishing' + String.fromCharCode(8230);
        fetchJsonRetryOnce(base + '/publish', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ note: body.querySelector('.wf-pub-note').value }) }).then(function (p) {
          if (!p.ok) { go.disabled = false; result.textContent = p.body.error || 'Could not publish'; return; }
          body.innerHTML = '<p class="wf-pub-done"><span class="le-pill good">Published</span> Version ' + p.body.version + ' is live: every run from now on uses it.</p>' +
            '<div class="ed-actions"><button type="button" class="primary wf-pub-close">Done</button></div>';
          body.querySelector('.wf-pub-close').addEventListener('click', close);
          loadWorkflowsSection(name);
        });
      });
    });
  }

  // Whether this workspace requires review before publishing (Settings,
  // Publishing): then changes are only saved as drafts, published from
  // Review and publish; otherwise Save and review saves, then opens it.
  function reviewRequired() {
    return Promise.resolve(window.leShell && leShell.settings ? leShell.settings() : null).then(function (st) { return Boolean(st && st.requireReview); });
  }
  // Shows the one-step publish buttons in root unless review is required.
  function offerPublish(root) {
    reviewRequired().then(function (required) {
      if (required) return;
      var list = root.querySelectorAll('[data-publish-offer]');
      for (var i = 0; i < list.length; i++) list[i].hidden = false;
    });
  }
  // After "Save and review": the draft just saved, in Review and publish,
  // so it's published only after seeing what changed and how it did on its
  // eval cases (and, where the workflow requires it, once it passes).
  function publishSavedDraft(wfBase, note) {
    var parts = wfBase.split('/');
    var agent = decodeURIComponent(parts[2]), wid = decodeURIComponent(parts[4]);
    openPublishDialog(agent, workflowsById[wid] || { id: wid, title: wid }, note);
    return Promise.resolve({ ok: true, body: { reviewing: true } });
  }

  function openWorkflowEditor(name, card) {
    var published = workflowsById[card.dataset.workflow];
    if (!published) return;
    // With a draft, the editor picks up where it was left.
    var w = withDraftFields(published);
    workflowEditing = true;
    // In a dialog: the editor's code holds its own form, so it needn't sit
    // in the card. Closing it any way (Esc, the backdrop, x, Cancel)
    // discards the edits.
    var dialog = document.createElement('dialog');
    dialog.className = 'workflow-editor-dialog wfe-dialog';
    dialog.setAttribute('aria-label', published.draft ? 'Edit draft' : 'Edit workflow');
    dialog.innerHTML = workflowEditorHtml(w, published.draft ? 'Edit draft' : 'Edit workflow');
    document.body.appendChild(dialog);
    var form = dialog.querySelector('form');
    var rows = form.querySelector('.workflow-param-rows');
    var result = form.querySelector('.workflow-editor-result');
    function check() { workflowPlaceholderCheck(w, form); }
    function close() { workflowEditing = false; if (dialog.open) dialog.close(); }
    dialog.addEventListener('close', function () { workflowEditing = false; dialog.remove(); });
    dialog.addEventListener('click', function (ev) { if (ev.target === dialog) close(); });
    dialog.showModal();
    rows.addEventListener('click', function (ev) {
      var remove = ev.target.closest && ev.target.closest('.wp-remove');
      if (remove) { remove.closest('.workflow-param-row').remove(); check(); }
    });
    form.addEventListener('input', check);
    form.querySelector('.wp-add').addEventListener('click', function () {
      rows.insertAdjacentHTML('beforeend', workflowParamRowHtml('', null));
      rows.lastElementChild.querySelector('.wp-name').focus();
    });
    form.querySelector('.wp-sections').addEventListener('click', function (ev) {
      if (addWorkflowSection(form.instructions, ev.target.dataset && ev.target.dataset.section)) check();
    });
    var previewBox = form.querySelector('.wp-preview-box');
    function showPreview() {
      var parameters = {};
      var list = rows.querySelectorAll('.workflow-param-row');
      for (var i = 0; i < list.length; i++) {
        var pname = list[i].querySelector('.wp-name').value.trim();
        if (pname) parameters[pname] = { description: list[i].querySelector('.wp-desc').value.trim() };
      }
      var out = form.querySelector('.wp-preview-text');
      previewBox.hidden = false;
      out.textContent = 'Loading' + String.fromCharCode(8230);
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(w.id) + '/preview', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: form.title.value, instructions: form.instructions.value, parameters: parameters, output: form.output.value, outputSchema: form.outputSchema.value }),
      }).then(function (r) {
        out.textContent = r.ok ? r.body.message : (r.body.error || 'Could not preview');
      });
    }
    form.querySelector('.wp-preview').addEventListener('click', showPreview);
    // A preview shown goes stale as the instructions change: hide it.
    form.addEventListener('input', function () { previewBox.hidden = true; });
    form.querySelector('.wp-cancel').addEventListener('click', close);
    // Save and review (saves, then opens Review and publish), unless the
    // workspace requires review before publishing (Settings, Publishing):
    // then a change is saved as a draft and published from the banner.
    var draftBtn = form.querySelector('.wp-save-draft');
    var publishBtn = form.querySelector('.wp-save-publish');
    var publishing = false;
    draftBtn.addEventListener('click', function () { publishing = false; });
    publishBtn.addEventListener('click', function () { publishing = true; });
    reviewRequired().then(function (required) {
      if (required) {
        form.querySelector('.wp-save-hint').textContent = 'This workspace requires review: runs keep using the published workflow until the draft is reviewed and published.';
        return;
      }
      publishBtn.hidden = false;
      draftBtn.classList.remove('primary');
      form.querySelector('.wp-note-field').hidden = false;
      form.querySelector('.wp-save-hint').textContent = published.draft
        ? 'Publishing includes everything in the draft.'
        : 'Save as draft to publish later; until then runs keep the published version.';
    });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (ev.submitter) publishing = ev.submitter === publishBtn;
      var parameters = {};
      var problem = '';
      var list = rows.querySelectorAll('.workflow-param-row');
      for (var i = 0; i < list.length; i++) {
        var pname = list[i].querySelector('.wp-name').value.trim();
        if (!pname) continue;
        if (!/^[a-z_][a-z0-9_]*$/.test(pname)) { problem = 'Input "' + pname + '": use lowercase letters, digits and _, starting with a letter, e.g. order_number.'; break; }
        if (parameters[pname]) { problem = 'Input "' + pname + '" is listed twice.'; break; }
        parameters[pname] = paramFromRow(list[i]);
      }
      if (!problem && form.outputSchema.value.trim()) {
        try { JSON.parse(form.outputSchema.value); } catch (e) { problem = 'The output schema isn' + String.fromCharCode(8217) + 't valid JSON: ' + e.message; }
      }
      if (problem) { result.textContent = problem; return; }
      var wfBase = '/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(w.id);
      draftBtn.disabled = publishBtn.disabled = true;
      var done = function (message) {
        draftBtn.disabled = publishBtn.disabled = false;
        if (message) { result.textContent = message; return; }
        close();
        loadWorkflowsSection(name);
      };
      result.textContent = 'Saving the draft' + String.fromCharCode(8230);
      fetchJsonRetryOnce(wfBase + '/draft', {
        method: 'PUT', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: form.title.value, description: form.description.value, instructions: form.instructions.value, parameters: parameters, output: form.output.value, outputSchema: form.outputSchema.value, model: form.modelProvider.value && form.modelName.value.trim() ? { provider: form.modelProvider.value, model: form.modelName.value.trim() } : null, note: form.publishNote.value }),
      }).then(function (r) {
        if (!r.ok) return done(r.body.error || 'Could not save');
        if (!publishing) return done();
        return publishSavedDraft(wfBase, form.publishNote.value).then(function (p) { done(p.ok ? '' : p.body.error); });
      });
    });
    check();
    form.title.focus();
  }

  // ---- A workflow's webhook triggers (core/workflow-triggers.ts): secret
  // URLs an outside service posts its events to, to start a run.
  var HOOK_SENDERS = { stripe: 'Stripe', github: 'GitHub', shopify: 'Shopify', standard: 'Standard Webhooks', custom: 'your app' };
  var ARROW = String.fromCharCode(8594);
  // Where each sender takes the URL, and what it calls the secret.
  function hookSetupSteps(t) {
    var events = t.filter && t.filter.path === 'type' ? t.filter.values : (t.filter && t.filter.path === 'topic' ? t.filter.values : []);
    var pick = events.length ? ' and choose ' + (events.length === 1 ? 'the event ' : 'the events ') + events.map(function (e) { return '<code>' + escapeHtml(e) + '</code>'; }).join(', ') : '';
    switch (t.verify && t.verify.sender) {
      case 'stripe': return { where: 'In Stripe, open Developers ' + ARROW + ' Webhooks ' + ARROW + ' Add endpoint. Paste the address' + pick + '.', secret: 'Stripe then shows a signing secret starting with <code>whsec_</code>. Paste it here:' };
      case 'github': return { where: 'In GitHub, open the repository' + String.fromCharCode(8217) + 's Settings ' + ARROW + ' Webhooks ' + ARROW + ' Add webhook. Paste the address, set Content type to <code>application/json</code>, and make up a secret' + pick + '.', secret: 'Paste the same secret you gave GitHub:' };
      case 'shopify': return { where: 'In Shopify, open Settings ' + ARROW + ' Notifications ' + ARROW + ' Webhooks ' + ARROW + ' Create webhook. Paste the address' + pick + '.', secret: 'Shopify shows the key its webhooks are signed with under the list of webhooks. Paste it here:' };
      case 'standard': return { where: 'In the sender' + String.fromCharCode(8217) + 's webhook settings, add an endpoint with the address' + pick + '.', secret: 'It then shows a signing secret (often starting with <code>whsec_</code>). Paste it here:' };
      default: return { where: 'In your app' + String.fromCharCode(8217) + 's webhook settings, paste the address' + pick + '.', secret: 'Paste the secret your app signs requests with:' };
    }
  }

  // Where a webhook stands in its workflow's draft, if anywhere.
  function hookDraftState(t) {
    var w = workflowsById[t.workflow_id];
    var hooks = w && w.draft && w.draft.webhooks;
    if (t.draft) return 'added';
    if (!hooks) return '';
    if ((hooks.remove || []).indexOf(t.trigger_id) !== -1) return 'removed';
    if (hooks.update && hooks.update[t.trigger_id]) return 'changed';
    return '';
  }
  function hookRowHtml(t, shownUrl) {
    var state = hookDraftState(t);
    if (state === 'removed') {
      return '<div class="workflow-hook hkc" data-trigger="' + escapeHtml(t.trigger_id) + '"><div class="hkc-head"><div class="hkc-title"><s><strong>' + escapeHtml(t.name) + '</strong></s></div>' +
        '<span class="le-pill warn">Removed in the draft</span></div><div class="hkc-actions"><button type="button" class="hook-undo">Undo</button>' +
        '<span hidden><button class="hook-edit"></button><button class="hook-rotate"></button><button class="hook-delete"></button></span></div></div>';
    }
    var draftPill = state === 'added' ? '<span class="le-pill warn">Not live until published</span>' : state === 'changed' ? '<span class="le-pill warn">Changed in the draft</span>' : '';
    var sender = t.verify ? (HOOK_SENDERS[t.verify.sender] || t.verify.sender) : '';
    // What it does with each request, one chip per rule.
    var rules = [];
    if (t.filter) rules.push('Only when <code>' + escapeHtml(t.filter.path) + '</code> is ' + t.filter.values.map(function (v) { return '<code>' + escapeHtml(v) + '</code>'; }).join(' or '));
    if (t.mapping) Object.keys(t.mapping).forEach(function (p) { rules.push('<code>' + escapeHtml(p) + '</code> ' + String.fromCharCode(8592) + ' <code>' + escapeHtml(t.mapping[p]) + '</code>'); });
    if (t.payload_param) rules.push('Whole payload ' + ARROW + ' <code>' + escapeHtml(t.payload_param) + '</code>');
    if (t.verify) rules.push(t.verify.sender === 'custom'
      ? 'Checks the signature in ' + escapeHtml(t.verify.header || '(header not set yet)') + ' (' + escapeHtml(t.verify.algorithm || 'sha256') + ', ' + escapeHtml(t.verify.encoding || 'hex') + ')'
      : 'Checks the ' + escapeHtml(sender) + ' signature');
    if (t.chat_notice) rules.push('Posts a notice when it starts');
    if (t.callback_url) rules.push('Run updates ' + ARROW + ' ' + escapeHtml(t.callback_url));
    if (t.decisions_to === 'callback') rules.push('Approvals and questions go there too');
    // Made by the workflow planner without its secret: it turns on once
    // the sender's signing secret is added.
    var needsSecret = t.verify && !t.verify.secret_set;
    var setup = needsSecret ? hookSetupSteps(t) : null;
    var status = needsSecret ? '<span class="le-pill warn">Waiting for its secret</span>' : t.enabled ? '<span class="le-pill good">On</span>' : '<span class="le-pill">Off</span>';
    return '<div class="workflow-hook hkc" data-trigger="' + escapeHtml(t.trigger_id) + '">' +
      '<div class="hkc-head"><div class="hkc-title"><strong>' + escapeHtml(t.name) + '</strong>' +
          '<span class="hkc-sub">' + (sender ? 'From ' + escapeHtml(sender) + ' ' + String.fromCharCode(183) + ' ' : '') + '<code>/hooks/workflows/' + escapeHtml(t.token_hint) + '</code></span></div>' +
        '<div class="hkc-pills">' + status + draftPill + '</div></div>' +
      (rules.length ? '<div class="hkc-rules">' + rules.map(function (r) { return '<span class="hkc-rule">' + r + '</span>'; }).join('') + '</div>' : '') +
      (needsSecret
        // Set up and waiting: the steps that turn it on, in order.
        ? '<div class="hkc-setup"><p class="hkc-setup-title">Finish setting it up</p><ol class="hook-steps">' +
            '<li><strong>Copy its address.</strong> ' + (shownUrl
              ? hookUrlHtml(shownUrl)
              : '<span class="hint">It was shown once, when it was made. Lost it? <em>New address</em> below makes another.</span>') + '</li>' +
            '<li>' + setup.where + '</li>' +
            '<li>' + setup.secret +
              '<div class="hkc-secret">' +
                (t.verify.sender === 'custom' && !t.verify.header ? '<input class="hook-secret-header" placeholder="Signature header, e.g. X-Signature">' : '') +
                '<input class="hook-secret-input" type="password" autocomplete="off" placeholder="' + escapeHtml(t.verify.sender === 'custom' ? 'The secret your app signs with' : 'The signing secret ' + (HOOK_SENDERS[t.verify.sender] || 'the sender') + ' shows') + '">' +
                '<button type="button" class="primary hook-secret-save">Add and turn on</button></div></li>' +
          '</ol></div>'
        : (shownUrl ? hookUrlHtml(shownUrl) : '')) +
      '<div class="hkc-actions">' +
        '<button type="button" class="hook-edit">Edit</button>' +
        (needsSecret ? '' : '<button type="button" class="hook-toggle">' + (t.enabled ? 'Turn off' : 'Turn on') + '</button>') +
        '<button type="button" class="hook-rotate">New address</button>' +
        '<button type="button" class="delete-btn hook-delete">Delete</button></div></div>';
  }

  // The add-webhook dialog's form: where the events come from, which ones,
  // what the workflow gets from each, and what happens after each run.
  // With t, the same form changes that webhook (filled in by
  // fillHookForm); its URL stays the same.
  function hookFormHtml(w, t) {
    var params = Object.keys(w.parameters || {});
    var RSQ = String.fromCharCode(8217);
    var senders = [['stripe', 'Stripe'], ['github', 'GitHub'], ['shopify', 'Shopify'], ['standard', 'Standard Webhooks'], ['custom', 'Another service'], ['', 'Any app']];
    return '<form class="hook-form hk">' +
      '<div class="hk-head"><div class="hk-title"><h2>' + (t ? 'Edit webhook' : 'Add a webhook') + '</h2>' +
          '<p>' + (t ? 'Changes apply from the next call. Its address stays the same, so nothing changes in the sending app.'
            : 'Another app calls a private address when something happens, and each call starts a run of ' + String.fromCharCode(8220) + escapeHtml(w.title || w.id) + String.fromCharCode(8221) + '.') + '</p></div>' +
        '<button type="button" class="hook-dialog-cancel hook-dialog-close">Cancel</button><button type="submit" class="primary">' + (t ? 'Save' : 'Create webhook') + '</button></div>' +
      '<div class="hk-body">' +
        '<div class="hk-main">' +
          '<section class="hk-step"><h3><span class="hk-n">1</span>Which app sends it?</h3>' +
            '<select name="sender" hidden>' + senders.map(function (s) { return '<option value="' + s[0] + '">' + s[1] + '</option>'; }).join('') + '</select>' +
            '<div class="hk-chips" role="radiogroup" aria-label="Which app sends it">' + senders.map(function (s) { return '<button type="button" role="radio" data-sender="' + s[0] + '">' + s[1] + '</button>'; }).join('') + '</div>' +
            '<p class="hk-hint hk-sender-hint"></p>' +
            '<div class="hk-field hook-custom" hidden><span class="hk-k">How it signs its calls</span>' +
              '<div class="hk-row"><input name="sig_header" placeholder="Header, e.g. Linear-Signature" aria-label="Signature header">' +
                '<select name="sig_algorithm" aria-label="Hash"><option value="sha256">SHA-256</option><option value="sha1">SHA-1</option><option value="sha512">SHA-512</option></select>' +
                '<select name="sig_encoding" aria-label="Written as"><option value="hex">hex</option><option value="base64">base64</option></select></div>' +
              '<input name="sig_prefix" placeholder="Prefix before the signature, e.g. sha256= (if any)" aria-label="Signature prefix">' +
              '<p class="hk-hint">From its webhook docs: an HMAC of the request body, sent in a header.</p></div>' +
          '</section>' +
          '<section class="hk-step"><h3><span class="hk-n">2</span>Which events start a run? <span class="hk-opt">optional</span></h3>' +
            '<p class="hk-hint">Leave empty to run on every call. Otherwise, a field in what the app sends and the values that start a run; anything else is skipped.</p>' +
            '<div class="hk-row hk-filter"><label class="hk-field"><span class="hk-k">Field</span><input name="filter_path" placeholder="type"></label>' +
              '<label class="hk-field"><span class="hk-k">Values</span><input name="filter_values" placeholder="charge.dispute.created, charge.dispute.updated"></label></div>' +
          '</section>' +
          '<section class="hk-step"><h3><span class="hk-n">3</span>What the workflow gets</h3>' +
            (params.length
              ? '<p class="hk-hint">For each input, where to find it in the app' + RSQ + 's message, as a dot path like <code>data.object.id</code>. Leave one empty to skip it.</p>' +
                '<div class="hk-map">' + params.map(function (p) { return '<code>' + escapeHtml(p) + '</code><span class="hk-arrow" aria-hidden="true">' + String.fromCharCode(8592) + '</span><input name="map:' + escapeHtml(p) + '" placeholder="data.object.id" aria-label="Where ' + escapeHtml(p) + ' comes from">'; }).join('') + '</div>' +
                '<label class="hk-field hk-whole"><span class="hk-k">Or pass the whole message to</span><select name="payload_param"><option value="">(none)</option>' + params.map(function (p) { return '<option>' + escapeHtml(p) + '</option>'; }).join('') + '</select></label>'
              : '<p class="hk-hint">This workflow takes no inputs, so what the app sends isn' + RSQ + 't passed on. Add one with Edit workflow to use it.</p>') +
          '</section>' +
        '</div>' +
        '<aside class="hk-side">' +
          '<h3>How it works</h3>' +
          '<ol class="hk-how"></ol>' +
          '<div class="hk-field hook-secret" hidden><label class="hk-field"><span class="hk-k">Signing secret <span class="hk-opt">optional now</span></span><input name="secret" autocomplete="off" placeholder="whsec_' + String.fromCharCode(8230) + '"></label>' +
            '<p class="hk-hint">Most apps show it only after you give them the address: leave it empty and add it on the webhook once you have it.</p></div>' +
          '<label class="hk-field"><span class="hk-k">Name <span class="hk-opt">optional</span></span><input name="name" maxlength="80" placeholder="Stripe events"></label>' +
          '<p class="hk-hint hk-note">Where its runs' + RSQ + ' updates, approvals and questions go is set once for the workflow, under Where its messages go on its Overview.</p>' +
        '</aside>' +
      '</div>' +
      '<div class="hk-foot"><span class="hook-form-result" role="status"></span></div>' +
      '</form>';
  }

  // A webhook's saved settings, in the form. Its secret is never shown:
  // left empty, the saved one is kept.
  function fillHookForm(form, t) {
    form.sender.value = t.verify ? t.verify.sender : '';
    if (t.verify && t.verify.sender === 'custom') {
      form.sig_header.value = t.verify.header || '';
      form.sig_algorithm.value = t.verify.algorithm || 'sha256';
      form.sig_encoding.value = t.verify.encoding || 'hex';
      form.sig_prefix.value = t.verify.prefix || '';
    }
    if (t.verify && t.verify.secret_set) {
      form.secret.placeholder = 'Saved. Leave empty to keep it';
      var hint = form.querySelector('.hook-secret .hk-hint');
      if (hint) hint.textContent = 'Paste a new one only if the sender gave you a new secret.';
    }
    if (t.filter) { form.filter_path.value = t.filter.path; form.filter_values.value = t.filter.values.join(', '); }
    form.name.value = t.name || '';
    Object.keys(t.mapping || {}).forEach(function (p) { var input = form.querySelector('input[name="map:' + p + '"]'); if (input) input.value = t.mapping[p]; });
    if (form.payload_param && t.payload_param) form.payload_param.value = t.payload_param;
  }

  // existing: a webhook to change instead of making one; onDone then gets
  // only its new settings.
  function openHookFormDialog(w, base, onCreated, existing) {
    var dialog = document.createElement('dialog');
    dialog.className = 'hook-dialog hk-dialog';
    // The dialog itself takes focus, not its first button.
    dialog.tabIndex = -1;
    dialog.innerHTML = hookFormHtml(w, existing);
    document.body.appendChild(dialog);
    dialog.addEventListener('close', function () { dialog.remove(); });
    dialog.addEventListener('click', function (ev) { if (ev.target === dialog) dialog.close(); });
    dialog.querySelector('.hook-dialog-close').addEventListener('click', function () { dialog.close(); });
    dialog.querySelector('.hook-dialog-cancel').addEventListener('click', function () { dialog.close(); });

    var form = dialog.querySelector('.hook-form');
    var secretField = form.querySelector('.hook-secret');
    var customField = form.querySelector('.hook-custom');
    // The name it gets when none is given: "Stripe: charge.dispute.created".
    function defaultName() {
      var who = form.sender.value === 'custom' || !form.sender.value ? 'Webhook' : (HOOK_SENDERS[form.sender.value] || 'Webhook');
      var events = form.filter_values.value.split(',').map(function (v) { return v.trim(); }).filter(Boolean);
      return events.length ? who + ': ' + events.join(', ') : (who === 'Webhook' ? who : who + ' events');
    }
    // The chips pick the sender; what it means and the steps to finish
    // follow it.
    var SENDER_HINTS = {
      stripe: 'Its signature is checked, so only Stripe can start runs.',
      github: 'Its signature is checked, so only GitHub can start runs.',
      shopify: 'Its signature is checked, so only Shopify can start runs.',
      standard: 'For apps that sign the Standard Webhooks way: Clerk, Resend, OpenAI, Svix and others.',
      custom: 'Another app that signs its calls: say how, from its webhook docs.',
      '': 'No signature to check: anyone with the private address can start a run, so keep it secret.'
    };
    var EVENT_EXAMPLES = { stripe: ['type', 'charge.dispute.created, charge.dispute.updated'], github: ['action', 'opened, reopened'], shopify: ['financial_status', 'paid'] };
    function senderChanged() {
      var v = form.sender.value;
      var app = v === '' ? 'the app' : v === 'custom' || v === 'standard' ? 'the app' : HOOK_SENDERS[v] || 'the app';
      secretField.hidden = !v;
      customField.hidden = v !== 'custom';
      form.name.placeholder = defaultName();
      form.querySelectorAll('[data-sender]').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.sender === v)); });
      form.querySelector('.hk-sender-hint').textContent = SENDER_HINTS[v] || '';
      var ex = EVENT_EXAMPLES[v] || ['type', 'order.created, order.paid'];
      form.filter_path.placeholder = ex[0];
      form.filter_values.placeholder = ex[1];
      var steps = existing
        ? ['Save your changes: they apply from the next call.', 'Its address stays the same, so there' + String.fromCharCode(8217) + 's nothing to change in ' + app + '.']
        : ['Create it here.', 'Copy the private address it gives you into ' + app + String.fromCharCode(8217) + 's webhook settings.'];
      if (v && !existing) steps.push(app.charAt(0).toUpperCase() + app.slice(1) + ' shows a signing secret: paste it below, or on the webhook later, and it turns on.');
      if (!v && !existing) steps.push('Each call to the address starts a run.');
      form.querySelector('.hk-how').innerHTML = steps.map(function (x) { return '<li>' + escapeHtml(x) + '</li>'; }).join('');
    }
    form.sender.addEventListener('change', senderChanged);
    form.querySelector('.hk-chips').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-sender]');
      if (!b) return;
      form.sender.value = b.dataset.sender;
      senderChanged();
    });
    form.filter_values.addEventListener('input', function () { form.name.placeholder = defaultName(); });
    if (existing) fillHookForm(form, existing);
    senderChanged();
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var result = form.querySelector('.hook-form-result');
      var body = { name: form.name.value.trim() || defaultName() };
      if (form.sender.value) body.verify = { sender: form.sender.value, secret: form.secret.value.trim() };
      // No secret yet (most senders only show it once they have the URL):
      // made turned off, with steps to finish it. A change keeps the saved
      // secret, unless the sender changed and there is none for it.
      var keepsSecret = existing && existing.verify && existing.verify.secret_set && existing.verify.sender === form.sender.value;
      if (form.sender.value && !form.secret.value.trim()) { delete body.verify.secret; if (!keepsSecret) body.enabled = false; }
      if (form.sender.value === 'custom') {
        body.verify.header = form.sig_header.value.trim();
        body.verify.algorithm = form.sig_algorithm.value;
        body.verify.encoding = form.sig_encoding.value;
        if (form.sig_prefix.value.trim()) body.verify.prefix = form.sig_prefix.value.trim();
      }
      var values = form.filter_values.value.split(',').map(function (v) { return v.trim(); }).filter(Boolean);
      if (form.filter_path.value.trim() || values.length) body.filter = { path: form.filter_path.value.trim(), values: values };
      var mapping = {};
      var inputs = form.querySelectorAll('input[name^="map:"]');
      for (var j = 0; j < inputs.length; j++) if (inputs[j].value.trim()) mapping[inputs[j].name.slice(4)] = inputs[j].value.trim();
      if (Object.keys(mapping).length) body.mapping = mapping;
      if (form.payload_param && form.payload_param.value) body.payload_param = form.payload_param.value;
      // A change says what's cleared too; a setting left out is kept (its
      // own message settings, from before: the Messaging tab clears them).
      if (existing) {
        ['verify', 'filter', 'mapping'].forEach(function (k) { if (!(k in body)) body[k] = null; });
        if (!('payload_param' in body)) body.payload_param = '';
      }
      var failed = existing ? 'Could not save it' : 'Could not make it';
      result.textContent = (existing ? 'Saving' : 'Making it') + String.fromCharCode(8230);
      var submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      var request = existing
        ? fetchJsonRetryOnce(base + '/' + encodeURIComponent(existing.trigger_id), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
        : fetchJsonRetryOnce(base, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      request.then(function (r) {
        if (!r.ok) { result.textContent = r.body.error || failed; submit.disabled = false; return; }
        dialog.close();
        onCreated(r.body.url, r.body.trigger && r.body.trigger.trigger_id, r.body.trigger);
      }).catch(function (err) {
        result.textContent = err && err.message ? err.message : failed;
        submit.disabled = false;
      });
    });
    dialog.showModal();
    dialog.focus();
  }

  function hookUrlHtml(url) {
    return '<div class="hook-url"><span class="hint">Shown only this once; make a new one if it' + String.fromCharCode(8217) + 's lost.</span>' +
      '<input readonly value="' + escapeHtml(url) + '" onclick="this.select()"></div>';
  }

  // A workflow's webhooks, listed in its Webhook tile: each with its setup
  // steps while it waits for the sender's secret, and a way to add another.
  // With none, the tile shows just "Add a webhook". shown: a webhook just
  // made, whose URL appears in its first step.
  function loadWorkflowHooks(name, card, shown) {
    var w = workflowsById[card.dataset.workflow];
    var box = card.querySelector('.workflow-hooks');
    var addBox = card.querySelector('.workflow-hooks-add');
    if (!w || !box) return;
    var base = '/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(w.id) + '/triggers';
    // A webhook made or changed in a draft before webhooks went live at once.
    var draftBase = '/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(w.id) + '/draft/webhooks';
    var hooksById = {};
    function render(shownUrl, shownId) {
      if (!box.innerHTML) box.innerHTML = '<p class="hint" style="margin:0">Loading' + String.fromCharCode(8230) + '</p>';
      fetchJsonRetryOnce(base).then(function (r) {
        if (!r.ok) { box.innerHTML = '<p class="error">' + escapeHtml(r.body.error || 'Could not load webhooks') + '</p>'; return; }
        var list = r.body.triggers || [];
        hooksById = {};
        list.forEach(function (t) { hooksById[t.trigger_id] = t; });
        // Keep the card's summary in step with what was just changed.
        // A webhook made in the draft doesn't start runs yet.
        var live = list.filter(function (t) { return !t.draft; });
        w.webhooks = live.filter(function (t) { return t.enabled; }).length;
        w.webhooksWaiting = live.filter(function (t) { return !t.enabled && t.verify && !t.verify.secret_set; }).length;
        w.webhooksOff = live.length - w.webhooks - w.webhooksWaiting;
        var startsCell = card.querySelector('.wf-row-starts');
        if (startsCell) startsCell.innerHTML = workflowStartsSummary(w);
        // One waiting for its secret, or just made: open the Run options
        // row it's in, so its steps show.
        var row = box.closest('details');
        if (row && (shownId || w.webhooksWaiting)) row.open = true;
        var none = card.querySelector('.wf-hooks-none');
        if (none) none.hidden = list.length > 0;
        var setupPending = list.some(function (t) { return t.verify && !t.verify.secret_set; });
        // Finish a planned webhook's setup before offering a second one:
        // + Webhook beside + Schedule waits until then.
        if (addBox) addBox.hidden = setupPending;
        box.innerHTML = list.map(function (t) { return hookRowHtml(t, t.trigger_id === shownId ? shownUrl : null); }).join('') +
          (setupPending ? '<p class="hint" style="margin:8px 0 0">Finish setting up the webhook above before adding another.</p>' : '');
        wire();
      });
    }
    function act(id, path, opts) {
      return fetchJsonRetryOnce(base + '/' + encodeURIComponent(id) + path, opts).then(function (r) {
        if (!r.ok) { alert(r.body.error || 'That didn' + String.fromCharCode(8217) + 't work'); return; }
        render(r.body.url, id);
      });
    }
    function wire() {
      var rows = box.querySelectorAll('.workflow-hook');
      for (var i = 0; i < rows.length; i++) {
        (function (row) {
          var id = row.dataset.trigger;
          // A webhook is how the workflow starts, not what it does, so every
          // change to it is live at once (and in Audit), with no draft.
          row.querySelector('.hook-edit').addEventListener('click', function () {
            if (hooksById[id]) openHookFormDialog(w, base, function () { render(null, null); }, hooksById[id]);
          });
          var undo = row.querySelector('.hook-undo');
          if (undo) undo.addEventListener('click', function () {
            fetchJsonRetryOnce(draftBase + '/' + encodeURIComponent(id) + '/restore', { method: 'POST' }).then(function () { render(null, null); refreshDraft(name, card); });
          });
          var toggle = row.querySelector('.hook-toggle');
          if (toggle) toggle.addEventListener('click', function (ev) {
            act(id, '', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled: ev.currentTarget.textContent === 'Turn on' }) });
          });
          var saveSecret = row.querySelector('.hook-secret-save');
          if (saveSecret) saveSecret.addEventListener('click', function () {
            var t = hooksById[id];
            var secret = row.querySelector('.hook-secret-input').value.trim();
            if (!secret || !t) return;
            var verify = { sender: t.verify.sender, secret: secret };
            if (t.verify.sender === 'custom') {
              var headerInput = row.querySelector('.hook-secret-header');
              verify.header = headerInput ? headerInput.value.trim() : t.verify.header;
              verify.algorithm = t.verify.algorithm || 'sha256';
              verify.encoding = t.verify.encoding || 'hex';
              if (t.verify.prefix) verify.prefix = t.verify.prefix;
            }
            act(id, '', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ verify: verify, enabled: true }) });
          });
          row.querySelector('.hook-rotate').addEventListener('click', function (ev) {
            var btn = ev.currentTarget;
            if (btn.dataset.confirming !== '1') { btn.dataset.confirming = '1'; btn.textContent = 'Click again: the old address stops working'; return; }
            act(id, '/rotate', { method: 'POST' });
          });
          row.querySelector('.hook-delete').addEventListener('click', function (ev) {
            var btn = ev.currentTarget;
            if (btn.dataset.confirming !== '1') { btn.dataset.confirming = '1'; btn.textContent = 'Click again to delete'; return; }
            fetchJsonRetryOnce(base + '/' + encodeURIComponent(id), { method: 'DELETE' }).then(function (r) {
              if (!r.ok) { alert(r.body.error || 'That didn' + String.fromCharCode(8217) + 't work'); return; }
              loadWorkflowsSection(name);
            });
          });
        })(rows[i]);
      }
    }
    render(shown ? shown.url : null, shown ? shown.id : null);
  }

  // The Versions tab: each version of the workflow (its name, inputs,
  // model, tools, triggers, instructions and result format) as a card, newest first, with who saved it, when and why.
  // View shows it in full, Compare what changed from the version before
  // it, and Restore makes it the workflow's draft, to review and publish
  // as the next version. Filled by loadWorkflowVersions.
  // The Feedback tab: what people said about this workflow's results,
  // from the Inbox, a messaging app's links, an email or another platform
  // (each piece says where), and Self-Improve: changes to its prompt
  // suggested from that feedback, to review and add to its draft. Filled by loadWorkflowFeedback.
  // Overview: what it does, then how it starts (its triggers, in full) and
  // where its messages go (folded: a long form, set once).
  function workflowOverviewTabHtml(w, name, params) {
    // One column of sections, each the same: its title, a short hint and
    // its action, then what it holds.
    var head = function (title, hint) { return '<div class="wf-ov-head"><h4 class="wf-sub">' + title + '</h4><span class="hint">' + hint + '</span></div>'; };
    // Two groups, each saying how its changes take effect: how it works
    // (its instructions, model, tools, inputs, schedules and webhooks)
    // goes into a draft, live once published; who hears about it is saved
    // as it's switched.
    var group = function (title, how) { return '<div class="wf-ov-group"><h3>' + title + '</h3><span class="wf-ov-group-how">' + how + '</span></div>'; };
    return '<div class="wf-ov">' + workflowStatusHtml(w) +
      group('How it works', '<span class="le-pill warn">Draft</span> Changes here go into a draft, and go live when you publish it. Run now, Pause and Resume act at once.') +
      workflowOverviewHtml(w, name, params) +
      '<section class="wf-section wf-sec-triggers">' + head('How it starts', 'Now, on a schedule, or when another app says so') + workflowTriggersHtml(w, name, params) + '</section>' +
      group('Who hears about it', '<span class="le-pill good">Live</span> Saved as you switch, for every run from now on.') +
      // The group's heading says what the table is; it needs no title of its own.
      '<section class="wf-section wf-sec-messages">' + workflowMessagesHtml(w, name) + '</section>' +
      workflowDevHtml(w, name) + '</div>';
  }

  // The top of Overview: is it OK? Its last run, its next, what waits for
  // you; then Run now and Edit.
  function workflowStatusHtml(w) {
    var last = workflowLastRun(w);
    var when = function (t) { return new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); };
    var lastHtml = !last ? '<span class="wf-st-v muted">No runs yet</span>'
      : '<span class="wf-st-v">' + (last.status === 'done' ? '<span class="le-pill good">Done</span>'
          : last.status === 'error' ? '<span class="le-pill bad">Failed</span>'
          : last.status === 'awaiting_approval' ? '<span class="le-pill ask">Waiting</span>'
          : '<span class="le-pill accent">Running</span>') + ' ' + escapeHtml(when(last.started_at)) + '</span>';
    var next = (w.schedules || []).filter(function (x) { return x.status === 'scheduled' && x.nextRunAt; })
      .map(function (x) { return x.nextRunAt; }).sort()[0];
    var hooks = w.webhooks || 0;
    var nextHtml = next ? '<span class="wf-st-v">' + escapeHtml(when(next)) + '</span>'
      : '<span class="wf-st-v muted">' + (hooks ? 'When another app calls it' : 'When someone runs it') + '</span>';
    var waiting = (w.recentRuns || []).filter(function (r) { return r.status === 'awaiting_approval'; }).length;
    var waitHtml = waiting
      ? '<a class="wf-st-v wf-st-wait" href="/inbox">' + waiting + ' waiting for you</a>'
      : '<span class="wf-st-v muted">Nothing</span>';
    var item = function (k, v, cls) { return '<div class="wf-st-item' + (cls ? ' ' + cls : '') + '"><span class="wf-st-k">' + k + '</span>' + v + '</div>'; };
    return '<div class="wf-status">' +
      item('Last run', '<span class="wf-st-row">' + lastHtml + (last ? '<button type="button" class="wf-link wf-st-runs" data-goto-tab="runs">See runs</button>' : '') + '</span>') +
      item('Next run', nextHtml) +
      item('Needs you', waitHtml, waiting ? 'is-warn' : '') +
      '<div class="wf-st-actions"><button type="button" class="wf-ov-edit">Edit</button><button type="button" class="le-btn-dark wf-st-run">Run now</button></div>' +
    '</div>';
  }

  // Draft & Test's cards: sparks for Auto-improve, a shield with a tick
  // for Test before publishing.
  var DT_ICON_AUTO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>';
  var DT_ICON_TEST = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg>';

  // Draft & Test: changing it, in order. 1. Edit (the draft, and what
  // Self-Improve suggests from feedback); 2. Check the change on its test
  // cases; 3. Publish. The live version runs until then.
  function workflowDraftTestHtml(w) {
    var d = w.draft;
    var RSQ = String.fromCharCode(8217);
    var nudges = nudgeChannels(w);
    var evals = w.evals || { cases: [], rounds: [], requirePass: true };
    var step = function (n, title, hint, body, state) {
      return '<section class="wf-step' + (state ? ' is-' + state : '') + '"><div class="wf-step-head"><span class="wf-step-n">' + n + '</span><h3>' + title + '</h3>' + (hint ? '<span class="hint">' + hint + '</span>' : '') + '</div><div class="wf-step-body">' + body + '</div></section>';
    };
    // How a change goes live: Test before publishing, then Auto-improve,
    // each a card with its icon, what it does and its switch.
    var autoOn = nudges.autoPublish;
    var testOn = evals.requirePass !== false;
    var pill = function (on, cls) { return '<span class="le-pill ' + (on ? 'accent' : 'neutral') + ' ' + cls + '">' + (on ? 'On' : 'Off') + '</span>'; };
    var controls = '<div class="wf-dt-controls">' +
      '<div class="wf-dt-card is-test' + (testOn ? ' is-on' : '') + '">' +
        '<span class="wf-dt-icon">' + DT_ICON_TEST + '</span>' +
        '<div class="wf-dt-text"><span class="wf-dt-card-title">Test before publishing ' + pill(testOn, 'wf-test-pill') + '</span>' +
          '<p class="hint">Drafts can only go live after passing every test case. If you haven' + RSQ + 't added any yet, you can still publish.</p></div>' +
        '<label class="wf-dt-switch"><input type="checkbox" class="wfm-switch ev-require"' + (testOn ? ' checked' : '') + ' aria-label="Test before publishing"></label>' +
        '<div class="wf-dt-foot"><span class="hint wf-req-status" role="status"></span></div>' +
      '</div>' +
      '<div class="wf-dt-card is-auto' + (autoOn ? ' is-on' : '') + '">' +
        '<span class="wf-dt-icon">' + DT_ICON_AUTO + '</span>' +
        '<div class="wf-dt-text"><span class="wf-dt-card-title">Auto-improve ' + pill(autoOn, 'wf-auto-pill') + '</span>' +
          '<p class="hint">Automatically drafts and tests fixes from feedback, publishes them when they pass, and rolls back if results drop.</p></div>' +
        '<label class="wf-dt-switch"><input type="checkbox" class="wfm-switch wf-fb-auto-on"' + (autoOn ? ' checked' : '') + ' aria-label="Auto-improve"></label>' +
        '<div class="wf-dt-foot">' +
          '<details class="wf-fb-auto-more"><summary>' + (autoOn ? 'How it decides' : 'What auto-improve does') + '</summary><p class="hint">A prepared draft goes live without anyone pressing Publish only when it' + RSQ + 's better on the flagged runs, worse on none of its test cases, changes only the instructions and leaves no question for you. Where you' + RSQ + 're told: <a href="#" class="wf-link wf-fb-to-messages">Messaging</a>.</p></details>' +
          '<span class="hint wf-fb-auto-status" role="status"></span>' +
        '</div>' +
      '</div>' +
    '</div>';
    var nCases = (evals.cases || []).length;
    var draftRound = d ? (evals.rounds || []).filter(function (r) { return r.mode === 'compare' && r.draft && r.draft.savedAt === d.savedAt; })[0] : null;
    var draftPassed = Boolean(draftRound && nCases && (evals.cases || []).every(function (c) {
      var x = (draftRound.cases || []).filter(function (y) { return y.caseId === c.id; })[0];
      return x && x.judgment && !x.judgment.judgeError && x.judgment.verdict !== 'worse' && x.judgment.verdict !== 'mixed';
    }));
    var needsTest = Boolean(d && nCases > 0 && !draftPassed);
    var step1State = d ? 'done' : 'now';
    var step2State = !d ? '' : (nCases > 0 && draftPassed) ? 'done' : (nCases > 0 ? 'now' : '');
    var step3State = !d ? '' : (testOn && needsTest) ? '' : 'now';
    var at = d ? new Date(d.savedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    var edit = (d
        ? '<div class="wf-step-bar"><span><span class="le-pill warn">Draft</span> Saved' + (d.savedBy ? ' by ' + escapeHtml(d.savedBy) : '') + ', ' + escapeHtml(at) + '. Live runs keep using the published version until you publish.</span><span class="wf-draft-actions"><button type="button" class="wf-step-edit">Edit draft</button><button type="button" class="delete-btn wf-step-discard">Discard</button></span></div>'
        : '<div class="wf-step-bar"><span>No draft yet. Editing creates a draft ' + String.fromCharCode(8212) + ' live runs stay unchanged until you publish.</span><button type="button" class="le-btn-dark wf-step-edit">Edit workflow</button></div>') +
      '<div class="wf-fb-improve-host"><p class="hint" style="margin:0">Loading' + String.fromCharCode(8230) + '</p></div>';
    var publish = !d
      ? '<p class="hint" style="margin:0">Nothing to publish yet ' + String.fromCharCode(8212) + ' draft your changes in step 1 first.</p>'
      : (testOn && needsTest)
        ? '<div class="wf-step-bar"><span>Run and pass step 2 (Test your draft) first before publishing.</span><button type="button" class="plain wf-step-publish">Review draft</button></div>'
        : '<div class="wf-step-bar"><span>' + (draftPassed ? 'All test cases passed ' + String.fromCharCode(8212) + ' ready to make this version live.' : 'Review what changed, then make this version live.') + '</span><button type="button" class="le-btn-dark wf-step-publish">Review and publish</button></div>';
    return controls + '<div class="wf-steps">' +
      step(1, 'Draft your changes', 'edit manually, or apply suggestions from feedback', edit, step1State) +
      step(2, 'Test your draft', 'replay real past runs against the published version', '<div class="wf-eval-host">' + workflowEvaluationHtml(w) + '</div>', step2State) +
      step(3, 'Publish', 'make the draft the live version', publish, step3State) +
      '</div>';
  }

  function workflowFeedbackHtml() {
    return '<div class="wf-fb"><p class="hint" style="margin:0">Loading' + String.fromCharCode(8230) + '</p></div>';
  }

  var FB_SOURCES = { inbox: 'Inbox', console: 'Console', slack: 'Slack', telegram: 'Telegram', lark: 'Lark', email: 'Email', webhook: 'Your app (callback)', link: 'Link', api: 'API', unknown: 'Earlier' };

  function feedbackItemHtml(i, name) {
    var verdict = i.verdict === 'good' ? '<span class="le-pill good">Good</span>' : i.verdict === 'bad' ? '<span class="le-pill bad">Needs work</span>' : '';
    var remember = i.remember ? '<span class="le-pill good" title="Asked to follow this from now on">Always follow this</span>' : '';
    var edit = i.edit === 'heavy' ? '<span class="le-pill warn">Changed a lot</span>' : i.edit === 'light' ? '<span class="le-pill neutral">Changed a little</span>' : i.edit === 'none' ? '<span class="le-pill neutral">Used as is</span>' : '';
    var when = new Date(i.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    var overruled = (i.decisions || []).length ? '<span class="le-pill warn">' + ((i.decisions || []).some(function (d) { return d.edited; }) ? 'Action changed' : 'Action denied') + '</span>' : '';
    var asked = (i.answers || []).length ? '<span class="le-pill neutral">Asked again</span>' : '';
    var given = i.verdict || i.edit || i.note;
    return '<li class="wf-fb-item"><div class="wf-fb-item-head">' + verdict + edit + remember + overruled + asked +
        (given ? '<span class="wf-fb-src">' + escapeHtml(FB_SOURCES[i.source || 'unknown'] || i.source) + '</span>' : '') +
        (i.by ? '<span class="hint" style="margin-left:0">' + escapeHtml(i.by) + '</span>' : '') +
        '<span class="hint">' + escapeHtml(when) + (i.workflowVersion ? DOT + 'v' + i.workflowVersion : '') + DOT + '<a href="#" class="wf-link wf-fb-trace" data-run="' + escapeHtml(i.runId) + '">trace</a></span></div>' +
      (i.note ? '<p class="wf-fb-note">' + String.fromCharCode(8220) + escapeHtml(i.note) + String.fromCharCode(8221) + '</p>' : '') +
      (i.decisions || []).map(function (d) {
        var who = d.by ? ' <span class="hint" style="margin-left:0">' + escapeHtml(d.by) + '</span>' : '';
        return d.edited
          ? '<div class="wf-fb-act"><span><b>' + escapeHtml(d.tool) + '</b> changed before it ran' + who + '</span><div class="wf-fb-pair"><pre>' + escapeHtml(d.before || '') + '</pre><pre>' + escapeHtml(d.after || '') + '</pre></div></div>'
          : '<div class="wf-fb-act"><span><b>' + escapeHtml(d.tool) + '</b> denied' + who + '</span>' + (d.reason ? '<p class="wf-fb-note">' + String.fromCharCode(8220) + escapeHtml(d.reason) + String.fromCharCode(8221) + '</p>' : '') + '</div>';
      }).join('') +
      (i.answers || []).map(function (a) {
        return '<div class="wf-fb-act"><span>Asked in ' + a.asked + ' runs: <b>' + escapeHtml(a.question) + '</b></span><span class="hint" style="margin-left:0">Answered ' + String.fromCharCode(8220) + escapeHtml(a.answer) + String.fromCharCode(8221) + '</span></div>';
      }).join('') +
      (i.inputs ? '<span class="hint">' + escapeHtml(i.inputs) + '</span>' : '') +
      '<details><summary>' + (i.final ? 'Its result, and what was used instead' : 'Its result') + '</summary><div class="wf-fb-pair"' + (i.final ? '' : ' style="grid-template-columns:minmax(0,1fr)"') + '>' +
        '<pre>' + escapeHtml(i.result || '(none)') + '</pre>' + (i.final ? '<pre>' + escapeHtml(i.final) + '</pre>' : '') + '</div></details></li>';
  }

  // The nudge's label: how the draft prepared for it did.
  function nudgeLabel(prep) {
    if (!prep) return 'Ready to improve.';
    if (prep.open && prep.open.length) return 'Needs your input.';
    return prep.state === 'passed' ? 'Draft ready to review.' : prep.state === 'failed' ? 'Draft not ready.' : prep.state === 'untested' ? 'Draft ready, not tested.' : 'Ready to improve.';
  }

  // Whether it's worth improving from what people said since its current
  // version, and why not yet (FeedbackReadiness in web/workflow-feedback.ts).
  function readinessText(f) {
    var r = f.readiness || {};
    var since = f.version ? ' since v' + f.version : '';
    if (r.ready) return 'ready to improve' + since + (r.pattern ? ': ' + r.pattern : '');
    return 'not enough feedback yet' + since + (r.why ? ': ' + r.why : '');
  }

  // How a published Self-Improve version is doing (web/workflow-health.ts's
  // ImprovementOutcome), in a line on the Activity and Feedback tabs: still
  // watching, fixed, not fixed yet (suggest again, or restore the version
  // before), or got worse (restore it).
  function improvementBannerHtml(o) {
    if (!o) return '';
    var tone = { watching: 'neutral', improved: 'good', unchanged: 'warn', regressed: 'bad' }[o.status] || 'neutral';
    var restore = '<button type="button" class="' + (o.status === 'regressed' ? 'primary' : 'plain') + ' wf-imp-restore" data-version="' + o.previousVersion + '">Restore v' + o.previousVersion + '</button>';
    var actions = o.status === 'improved' ? '<button type="button" class="plain wf-imp-dismiss">Done</button>'
      : o.status === 'unchanged' ? '<button type="button" class="plain wf-imp-suggest">Suggest again</button>' + restore
      : o.status === 'regressed' ? restore : '';
    return '<div class="wf-imp is-' + tone + '"><span>' + escapeHtml(o.text) + '</span>' + (actions ? '<span class="wf-imp-actions">' + actions + '</span>' : '') + '<span class="hint wf-imp-status" role="status"></span></div>';
  }
  function wireImprovementBanner(box, name, card, base) {
    var bar = box.querySelector('.wf-imp');
    if (!bar) return;
    var status = bar.querySelector('.wf-imp-status');
    var dismiss = bar.querySelector('.wf-imp-dismiss');
    if (dismiss) dismiss.addEventListener('click', function () {
      dismiss.disabled = true;
      fetchJsonRetryOnce(base + '/improvement', { method: 'DELETE' }).then(function (r) { if (r.ok) bar.remove(); else dismiss.disabled = false; });
    });
    var again = bar.querySelector('.wf-imp-suggest');
    if (again) again.addEventListener('click', function () {
      showWorkflowTab(card, 'feedback');
      var go = card.querySelector('.wf-fb-go');
      if (go && !go.disabled) go.click();
    });
    var restore = bar.querySelector('.wf-imp-restore');
    // One click: the version before is live again, as the next version. A
    // draft someone is working on stays as it is.
    if (restore) restore.addEventListener('click', function () {
      restore.disabled = true;
      status.textContent = 'Restoring' + String.fromCharCode(8230);
      fetchJsonRetryOnce(base + '/rollback', { method: 'POST' }).then(function (r) {
        if (!r.ok) { restore.disabled = false; status.textContent = r.body.error || 'Could not restore it'; return; }
        bar.className = 'wf-imp is-good';
        bar.innerHTML = '<span>v' + r.body.to + ' is live again' + (r.body.version ? ' (saved as v' + r.body.version + ')' : '') + '.</span>';
        loadWorkflowsSection(name);
      });
    });
  }

  function loadWorkflowFeedback(name, card, base) {
    // What people said, under Runs; improving it from that, Draft & Test's step 1.
    var box = card.querySelector('.wf-fb');
    var imp = card.querySelector('.wf-fb-improve-host');
    if (!box) return;
    var id = card.dataset.workflow;
    fetchJsonRetryOnce(base + '/feedback').then(function (r) {
      if (!r.ok) { box.innerHTML = '<p class="error">Could not load its feedback: ' + escapeHtml(r.body.error || 'unknown error') + '</p>'; if (imp) imp.innerHTML = ''; return; }
      var f = r.body;
      var w = workflowsById[id] || {};
      var nudges = nudgeChannels(w);
      var nudge = f.nudge && f.nudge.kind !== 'regressed' ? f.nudge : null;
      var prep = nudge && nudge.prepared;
      var prepared = prep && w.draft && (prep.state === 'passed' || prep.state === 'failed' || prep.state === 'untested');
      var toChat = (w.delivery && w.delivery.result_to_chat) || (w.schedules || []).some(function (x) { return x.notify && x.status !== 'cancelled'; });
      var srcs = Object.keys(f.sources || {}).map(function (k) { return '<span class="wf-fb-src">' + escapeHtml(FB_SOURCES[k] || k) + ' ' + f.sources[k] + '</span>'; }).join('');
      var stat = function (cls, n, label) { return '<div class="wf-fb-stat ' + cls + '"><b>' + n + '</b><span>' + label + '</span></div>'; };
      box.innerHTML =
        '<section class="wf-section"><div class="wf-sub-row"><h4 class="wf-sub">What people said</h4><span class="hint">Last ' + f.days + ' days</span></div>' +
          '<div class="wf-fb-stats">' + stat('', f.total + '<span class="hint" style="font-size:13px;font-weight:400"> of ' + f.runs + '</span>', 'runs got feedback') + stat('good', f.good, 'Good') + stat('bad', f.bad, 'Needs work') + stat('', f.edited, 'Changed before use') + stat('', f.overruled, 'Actions denied or changed') + '</div>' +
          (srcs ? '<div class="wf-fb-sources">From ' + srcs + '</div>' : '') + '</section>' +
        '<section class="wf-section"><h4 class="wf-sub">Feedback</h4>' +
          (f.items.length ? '<ul class="wf-fb-list">' + f.items.map(function (i) { return feedbackItemHtml(i, name); }).join('') + '</ul>' : '<p class="hint" style="margin:0">None yet.</p>') + '</section>' +
        // How people give feedback: folded, like Overview's For developers.
        '<details class="wf-section wf-fb-from"><summary><h4 class="wf-sub">Where feedback comes from</h4><span class="hint">The Inbox, your messaging app, or your own app</span></summary><div class="wf-fb-ways">' +
          '<div class="wf-fb-way"><b>Inbox</b><span>Under each finished run' + RSQ + 's conversation: Good or Needs work, a note, and the result as it should have been.</span></div>' +
          '<div class="wf-fb-way"><b>Messaging apps</b><span>' + (toChat ? 'Each result posted to chat ends with Good and Needs work links.' : 'Turn on ' + String.fromCharCode(8220) + 'result to chat' + String.fromCharCode(8221) + ' in Messaging, and each result posted ends with Good and Needs work links.') + '</span></div>' +
          '<div class="wf-fb-way"><b>Other platforms</b><span>Each finished run' + RSQ + 's callback has a <code>feedback_url</code> to post to.</span>' +
            '<span>Or with an API key:</span><pre>POST /agents/' + escapeHtml(name) + '/runs/&lt;runId&gt;/feedback' + String.fromCharCode(10) + '{ "verdict": "bad", "note": "...", "final": "...", "remember": true, "source": "api", "by": "jane@acme.com" }</pre></div>' +
        '</div></details>';
      if (imp) imp.innerHTML =
        // A regression has the line above, with Restore: not this too.
        (nudge ? '<div class="wf-fb-nudge-box"><div class="wf-fb-nudge"><span><b>' + nudgeLabel(prep) + '</b> ' + escapeHtml(nudge.summary) + '</span><button type="button" class="wf-link wf-fb-notnow">Not now</button></div>' +
          // Questions the prepared draft left for a person: answered here, no new suggestion first.
          (prep && prep.open && prep.open.length ? openQuestionsHtml(prep.open) : '') + '</div>' : '') +
        '<section class="wf-fb-improve"><div class="wf-fb-improve-head"><h3>Improve from feedback</h3></div>' +
          '<p>Learns from your feedback on past runs and suggests improvements for your draft.</p>' +
          '<div class="wf-fb-improve-bar">' +
            // A draft prepared and tested already: reviewing it comes first.
            (prepared ? '<button type="button" class="le-btn-dark wf-fb-review">Review prepared draft</button><button type="button" class="plain wf-fb-go"' + (f.actionable ? '' : ' disabled') + '>Suggest again</button>'
              : '<button type="button" class="' + (f.actionable ? 'le-btn-dark' : 'plain') + ' wf-fb-go"' + (f.actionable ? '' : ' disabled') + '>Suggest improvements</button>') +
            '<span class="hint">' + (f.actionable ? f.actionable + ' run' + (f.actionable === 1 ? '' : 's') + ' to learn from' + DOT + readinessText(f) : 'No feedback to learn from yet ' + String.fromCharCode(8212) + ' mark a run as needs work or add a note in Inbox or Runs.') + '</span></div>' +
          '<div class="wf-fb-sugg" hidden></div>' +
          '</section>';
      var trace = function (ev) {
        var a = ev.target.closest('.wf-fb-trace');
        if (!a) return;
        ev.preventDefault();
        openRunTrace(name, card, a.getAttribute('data-run'));
      };
      box.addEventListener('click', trace);
      var ib = imp || box;
      var go = ib.querySelector('.wf-fb-go');
      if (go) go.addEventListener('click', function () {
        var banner = ib.querySelector('.wf-fb-nudge-box');
        if (banner) banner.remove();
        suggestImprovements(name, card, base, ib);
      });
      var nudgeBox = ib.querySelector('.wf-fb-nudge-box');
      if (nudgeBox) wireOpenQuestions(nudgeBox, name, card, base, ib, []);
      var review = ib.querySelector('.wf-fb-review');
      if (review) review.addEventListener('click', function () { scrollToWfSection(card, '.wf-eval-host'); });
      var notNow = ib.querySelector('.wf-fb-notnow');
      if (notNow) notNow.addEventListener('click', function () {
        notNow.disabled = true;
        fetchJsonRetryOnce(base + '/nudge', { method: 'DELETE' }).then(function (r) {
          if (!r.ok) { notNow.disabled = false; return; }
          ib.querySelector('.wf-fb-nudge-box').remove();
        });
      });
    });
  }

  // Self-Improve: ask for suggestions, show them (each change and why, the
  // prompt's diff, questions only a person can
  // answer), and add what's chosen to the draft.
  // answers: what a person said to the questions it asked last time,
  // written into the prompt this time.
  function suggestImprovements(name, card, base, box, answers) {
    answers = answers || [];
    var go = box.querySelector('.wf-fb-go');
    var panel = box.querySelector('.wf-fb-sugg');
    go.disabled = true;
    go.textContent = 'Reading the feedback' + String.fromCharCode(8230);
    panel.hidden = false;
    panel.innerHTML = '<p class="hint" style="margin:0">' + (answers.length ? 'Writing your answers into the prompt' : 'This takes a minute: the model reads each result and what people said about it') + String.fromCharCode(8230) + '</p>';
    fetchJsonRetryOnce(base + '/improve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(answers.length ? { answers: answers } : {}) }).then(function (r) {
      go.disabled = false;
      go.textContent = 'Suggest again';
      if (!r.ok) { panel.innerHTML = '<p class="error">' + escapeHtml(r.body.error || 'Could not suggest improvements') + '</p>'; return; }
      var sg = r.body;
      var promptChanged = sg.instructions !== sg.from.instructions;
      var toolsChanged = Boolean(sg.toolList);
      var changed = promptChanged || toolsChanged;
      if (!changed) {
        // It may need a fact first: its questions, to answer here.
        panel.innerHTML = (sg.open.length
          ? '<p style="margin:0">' + escapeHtml(sg.summary || 'It needs an answer before it can change the prompt.') + '</p>'
          : '<p style="margin:0"><span class="le-pill good">No changes needed</span> ' + escapeHtml(sg.summary || 'The feedback doesn' + RSQ + 't call for changes to the prompt.') + '</p>') +
          openQuestionsHtml(sg.open);
        wireOpenQuestions(panel, name, card, base, box, answers);
        return;
      }
      panel.innerHTML =
        (sg.summary ? '<p style="margin:0;color:var(--ink)">' + escapeHtml(sg.summary) + '</p>' : '') +
        (sg.changes.length ? '<h4>// Suggested changes</h4><ul class="wf-fb-changes">' + sg.changes.map(function (c) { return '<li><strong>' + escapeHtml(c.what) + '</strong>' + (c.why ? '<span>' + escapeHtml(c.why) + '</span>' : '') + '</li>'; }).join('') + '</ul>' : '') +
        (promptChanged ? '<h4>// The prompt, changed' + (sg.from.drafted ? ' (from its draft)' : '') + '</h4>' + versionDiffHtml(sg.from.instructions, sg.instructions) +
          '<label style="display:flex;gap:8px;align-items:center;font-size:13.5px"><input type="checkbox" class="wf-fb-take-prompt" checked> Add these prompt changes</label>' : '') +
        // Tools its runs would be offered, or no longer: each with the feedback behind it.
        (toolsChanged ? '<h4>// Its tools, changed</h4><ul class="wf-fb-changes wf-fb-tools">' +
            sg.addTools.map(function (t) { return '<li><strong><span class="le-pill good">Offer</span> <code>' + escapeHtml(t.name) + '</code></strong>' + (t.why ? '<span>' + escapeHtml(t.why) + '</span>' : '') + '</li>'; }).join('') +
            sg.removeTools.map(function (t) { return '<li><strong><span class="le-pill bad">Stop offering</span> <code>' + escapeHtml(t.name) + '</code></strong>' + (t.why ? '<span>' + escapeHtml(t.why) + '</span>' : '') + '</li>'; }).join('') +
          '</ul><label style="display:flex;gap:8px;align-items:center;font-size:13.5px"><input type="checkbox" class="wf-fb-take-tools" checked> Add these tool changes</label>' +
          '<p class="wf-fb-tools-note" hidden></p>' : '') +
        (changed ? evalCasesOfferHtml(sg.evalCases) : '') +
        openQuestionsHtml(sg.open) +
        '<div class="wf-fb-improve-bar"><button type="button" class="wf-fb-add">Add to draft</button><button type="button" class="le-btn-dark wf-fb-add wf-fb-add-publish" data-publish-offer hidden>Add and review</button><span class="hint wf-fb-add-status">Then test the draft in step 2, before you publish it.</span></div>' +
        '<p class="hint" style="margin:0">Suggested by ' + escapeHtml(sg.model) + ' from ' + sg.basedOn + ' piece' + (sg.basedOn === 1 ? '' : 's') + ' of feedback.</p>';
      offerPublish(panel);
      wireOpenQuestions(panel, name, card, base, box, answers);
      // A tool to offer that the changed prompt names is offered with the
      // prompt anyway (named tools always are): say so when only the prompt
      // changes are ticked.
      var namedNew = (sg.addTools || []).filter(function (t) { return textNamesTool(sg.instructions, t.name) && !textNamesTool(sg.from.instructions, t.name); }).map(function (t) { return t.name; });
      var toolsNote = panel.querySelector('.wf-fb-tools-note');
      var mismatch = function () {
        var p = panel.querySelector('.wf-fb-take-prompt');
        var t = panel.querySelector('.wf-fb-take-tools');
        return Boolean(namedNew.length && p && p.checked && t && !t.checked);
      };
      var syncToolsNote = function () {
        if (!toolsNote) return;
        toolsNote.hidden = !mismatch();
        toolsNote.innerHTML = namedNew.map(function (n) { return '<code>' + escapeHtml(n) + '</code>'; }).join(', ') + (namedNew.length === 1 ? ' is' : ' are') +
          ' named in the changed prompt, so its runs are offered ' + (namedNew.length === 1 ? 'it' : 'them') + ' with the prompt changes anyway. To leave ' + (namedNew.length === 1 ? 'it' : 'them') + ' out, untick the prompt changes too, or add them and edit the prompt in the draft.';
      };
      panel.querySelectorAll('.wf-fb-take-prompt, .wf-fb-take-tools').forEach(function (c) { c.addEventListener('change', syncToolsNote); });
      syncToolsNote();
      var addButtons = panel.querySelectorAll('.wf-fb-add');
      for (var ab = 0; ab < addButtons.length; ab++) addButtons[ab].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        var andPublish = btn.classList.contains('wf-fb-add-publish');
        var status = panel.querySelector('.wf-fb-add-status');
        var takePrompt = promptChanged && panel.querySelector('.wf-fb-take-prompt') && panel.querySelector('.wf-fb-take-prompt').checked;
        var takeTools = toolsChanged && panel.querySelector('.wf-fb-take-tools') && panel.querySelector('.wf-fb-take-tools').checked;
        var caseBox = panel.querySelector('.wf-fb-take-cases');
        var caseRuns = caseBox && caseBox.checked ? sg.evalCases.flagged.concat(sg.evalCases.good) : [];
        if (!takePrompt && !takeTools && !caseRuns.length) { status.textContent = 'Tick the changes to add them.'; return; }
        for (var d = 0; d < addButtons.length; d++) addButtons[d].disabled = true;
        status.textContent = (andPublish ? 'Publishing' : 'Adding') + String.fromCharCode(8230);
        var id = card.dataset.workflow;
        var w = withDraftFields(workflowsById[id]);
        // The whole editor form, as the workflow stands in its draft, with
        // the prompt changed: the draft keeps everything else as it is.
        var steps = [];
        if (takePrompt || takeTools) steps.push(function () {
          var fields = {
            title: w.title, description: w.description, instructions: takePrompt ? sg.instructions : w.instructions, parameters: w.parameters || {},
            output: w.output || '', outputSchema: w.outputSchema ? JSON.stringify(w.outputSchema, null, 2) : '', model: w.model || null,
          };
          if (takeTools) fields.allowedTools = sg.toolList;
          return fetchJsonRetryOnce(base + '/draft', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(fields) });
        });
        // The flagged runs (and, with no cases yet, good ones) as eval cases:
        // Evaluate checks the fix on them, and every later version too. One
        // that can't be added (already a case, or the case limit) is skipped.
        var casesAdded = 0, evalsNow = null;
        caseRuns.forEach(function (runId) {
          steps.push(function (prev) {
            return fetchJsonRetryOnce(base + '/evals/cases', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ runId: runId, auto: true }) })
              .then(function (r) { if (r.ok) { casesAdded++; evalsNow = r.body; } return prev; });
          });
        });
        steps.reduce(function (p, step) {
          return p.then(function (prev) { if (prev && !prev.ok) return prev; return step(prev); });
        }, Promise.resolve(null)).then(function (last) {
          return last && last.ok && andPublish ? publishSavedDraft(base, ('Self-Improve: ' + (sg.summary || 'changes from feedback')).slice(0, 480)) : last;
        }).then(function (last) {
          if (last && !last.ok) { for (var e = 0; e < addButtons.length; e++) addButtons[e].disabled = false; status.textContent = last.body.error || 'Could not add them'; return; }
          for (var h = 0; h < addButtons.length; h++) addButtons[h].hidden = addButtons[h] !== btn;
          // The Evaluation tab shows the new cases at once.
          if (evalsNow && workflowsById[id]) {
            var ev = { cases: evalsNow.cases, rounds: evalsNow.rounds };
            ['running', 'requirePass', 'judge'].forEach(function (k) { if (evalsNow[k] !== undefined) ev[k] = evalsNow[k]; });
            workflowsById[id].evals = ev;
            var reqToggle = card.querySelector('.wf-dt-controls .ev-require');
            if (reqToggle) reqToggle.checked = ev.requirePass !== false;
            var evPanel = card.querySelector('.wf-eval-host');
            if (evPanel) { evPanel.innerHTML = workflowEvaluationHtml(workflowsById[id]); loadCandidates(name, card, base); loadCaseDetails(card, base); loadJudge(card, base); loadModelTry(card, base); }
          }
          var cases = casesAdded + ' run' + (casesAdded === 1 ? '' : 's') + ' as test cases';
          if (!takePrompt && !takeTools) { btn.textContent = casesAdded ? 'Added ' + cases : 'No runs added'; status.textContent = casesAdded ? 'See them in step 2, Test your draft.' : 'They' + RSQ + 're already test cases, or the workflow has its 30.'; return; }
          var withCases = casesAdded ? ', and ' + cases : '';
          if (takePrompt && !takeTools && namedNew.length) withCases += ' (' + namedNew.join(', ') + ' offered too: the prompt names ' + (namedNew.length === 1 ? 'it' : 'them') + ')';
          if (andPublish) {
            btn.textContent = 'Added to the draft' + withCases;
            status.textContent = 'Review and publish is open: evaluate the draft there before it goes live.';
            return;
          }
          btn.textContent = 'Added to the draft' + withCases;
          status.innerHTML = 'Next: test the draft in step 2, then publish it in step 3.';
          // Draft & Test shows the draft now (step 1 done, step 2 to test it,
          // step 3 to publish), and step 2 is where to go next.
          workflowTabs[id] = 'draft';
          pendingWfSection = TAB_SECTION.evaluation;
          setTimeout(function () { loadWorkflowsSection(name); }, 1200);
          refreshDraft(name, card);
        });
      });
    });
  }

  // The questions only a person can answer, each with a box for the
  // answer; Apply answers & re-suggest writes them into the prompt.
  function openQuestionsHtml(open) {
    if (!open || !open.length) return '';
    return '<h4>// Only you can answer</h4><div class="wf-fb-open">' + open.map(function (q, i) {
      return '<label class="wf-fb-q"><span>' + escapeHtml(q) + '</span><input type="text" class="wf-fb-answer" data-question="' + escapeHtml(q) + '" maxlength="1000" placeholder="Your answer"></label>';
    }).join('') + '<div class="wf-fb-improve-bar"><button type="button" class="wf-fb-apply">Apply answers &amp; re-suggest</button><span class="hint wf-fb-apply-status">Leave one empty to skip it.</span></div></div>';
  }
  function wireOpenQuestions(panel, name, card, base, box, before) {
    var apply = panel.querySelector('.wf-fb-apply');
    if (!apply) return;
    apply.addEventListener('click', function () {
      var given = [].slice.call(panel.querySelectorAll('.wf-fb-answer')).filter(function (i) { return i.value.trim(); })
        .map(function (i) { return { question: i.dataset.question, answer: i.value.trim() }; });
      if (!given.length) { panel.querySelector('.wf-fb-apply-status').textContent = 'Answer at least one question first.'; return; }
      // Earlier answers stay, unless answered again.
      var asked = given.map(function (a) { return a.question; });
      suggestImprovements(name, card, base, box, before.filter(function (a) { return asked.indexOf(a.question) === -1; }).concat(given));
    });
  }

  // With a suggestion: its flagged runs (and, for a workflow with no eval
  // cases yet, good ones) to save as eval cases, ticked unless unticked.
  function evalCasesOfferHtml(offer) {
    if (!offer || !(offer.flagged.length + offer.good.length)) return '';
    var runs = function (n, kind) { return n + ' ' + kind + ' run' + (n === 1 ? '' : 's'); };
    var what = [offer.flagged.length ? runs(offer.flagged.length, 'flagged') : '', offer.good.length ? runs(offer.good.length, 'good') : ''].filter(Boolean).join(' and ');
    var why = offer.good.length
      ? 'Evaluate then checks the fix on the flagged ones, and that what worked still works; every later version is tested on them too.'
      : 'Evaluate then checks the fix on them, and every later version is tested on them too.';
    return '<label class="wf-fb-cases"><input type="checkbox" class="wf-fb-take-cases" checked><span>Add ' + what + ' as test cases<span class="hint">' + why + '</span></span></label>';
  }

  // A version Self-Improve published without a person (adapters/http.ts's
  // autoPublish), by its note: "auto-published", or the wording before.
  function autoPublished(v) {
    return v.by === 'Self-Improve' && /^Self-Improve, (auto-published|published on its own)/.test(v.reason || '');
  }

  function workflowVersionsHtml() {
    return '<div class="wf-versions"><p class="hint" style="margin:0">Loading' + String.fromCharCode(8230) + '</p></div>';
  }

  function loadWorkflowVersions(name, card, base) {
    var box = card.querySelector('.wf-versions');
    var meta = card.querySelector('.wf-page-version');
    fetch(base + '/versions', { headers: { accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data) {
          if (box) box.innerHTML = '<p class="hint" style="margin:0">This workspace keeps no versions.</p>';
          var unkept = card.querySelector('.wf-contract-version');
          if (unkept) unkept.textContent = 'not numbered: this workspace keeps no versions';
          return;
        }
        var versions = data.versions || [];
        var current = versions.filter(function (v) { return v.number === data.current; })[0] || versions[0];
        var contractVersion = card.querySelector('.wf-contract-version');
        if (contractVersion) contractVersion.innerHTML = current ? '<strong>v' + current.number + '</strong>' : 'not numbered yet';
        // The version Evaluate tests, named on the Evaluation tab.
        card.querySelectorAll('.ev-pub-v').forEach(function (el) { if (current) el.textContent = ' v' + current.number; });
        if (meta && current) {
          var draft = workflowsById[card.dataset.workflow] && workflowsById[card.dataset.workflow].draft;
          meta.innerHTML = '<a href="' + workflowPageHref(name, card.dataset.workflow, 'versions') + '">v' + current.number + '</a>' + (draft ? ' <span class="hint">+ draft</span>' : '');
          meta.querySelector('a').addEventListener('click', function (ev) { ev.preventDefault(); showWorkflowTab(card, 'versions'); });
          meta.parentNode.hidden = false;
        }
        if (box) renderWorkflowVersions(name, card, box, base, data);
      })
      .catch(function () {});
  }

  function versionWhen(v) {
    return new Date(v.at).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  // Two texts line by line (longest common subsequence): each line kept,
  // added or removed, in order. A very long pair is told by which lines
  // each has that the other hasn't.
  function versionLineDiff(before, after) {
    var NL = String.fromCharCode(10);
    var a = before.split(NL);
    var b = after.split(NL);
    var out = [];
    if (a.length * b.length > 4000000) {
      var inA = {}, inB = {};
      a.forEach(function (l) { inA[l] = true; });
      b.forEach(function (l) { inB[l] = true; });
      a.forEach(function (l) { if (!inB[l]) out.push({ t: '-', l: l }); });
      b.forEach(function (l) { out.push({ t: inA[l] ? ' ' : '+', l: l }); });
      return out;
    }
    var t = [];
    for (var i = a.length; i >= 0; i--) {
      t[i] = [];
      for (var j = b.length; j >= 0; j--) t[i][j] = i === a.length || j === b.length ? 0 : a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
    }
    i = 0; j = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { out.push({ t: ' ', l: a[i] }); i++; j++; }
      else if (t[i + 1][j] >= t[i][j + 1]) out.push({ t: '-', l: a[i++] });
      else out.push({ t: '+', l: b[j++] });
    }
    while (i < a.length) out.push({ t: '-', l: a[i++] });
    while (j < b.length) out.push({ t: '+', l: b[j++] });
    return out;
  }

  // The diff with three lines of context around each change; the
  // unchanged stretches between are folded into a line saying how many.
  function versionDiffHtml(before, after) {
    var lines = versionLineDiff(before, after);
    if (!lines.some(function (x) { return x.t !== ' '; })) return '<p class="hint" style="margin:0">Nothing changed from the version before.</p>';
    var near = lines.map(function () { return false; });
    lines.forEach(function (x, k) {
      if (x.t === ' ') return;
      for (var d = Math.max(0, k - 3); d <= Math.min(lines.length - 1, k + 3); d++) near[d] = true;
    });
    var html = '';
    var skipped = 0;
    var MINUS = String.fromCharCode(8722);
    lines.forEach(function (x, k) {
      if (!near[k]) { skipped++; return; }
      if (skipped) { html += '<div class="chg-gap">' + skipped + ' unchanged line' + (skipped === 1 ? '' : 's') + '</div>'; skipped = 0; }
      var cls = x.t === '+' ? 'chg-ins' : x.t === '-' ? 'chg-del' : 'chg-same';
      html += '<div class="' + cls + '">' + (x.t === '+' ? '+' : x.t === '-' ? MINUS : ' ') + ' ' + escapeHtml(x.l) + '</div>';
    });
    if (skipped) html += '<div class="chg-gap">' + skipped + ' unchanged line' + (skipped === 1 ? '' : 's') + '</div>';
    return '<div class="chg-lines">' + html + '</div>';
  }

  // A version laid out like the workflow itself: its name, prompt,
  // inputs, result, model, tools and triggers. A
  // version from when only the brief was numbered has just its prompt
  // and result format; one with nothing read back shows its text.
  var PERMISSIONS = { allow: 'runs on its own', ask: 'asks you first', deny: 'never runs' };
  function versionFull(v) { return Boolean(v.fields && v.fields.title !== undefined); }
  function versionInputsHtml(params) {
    var names = Object.keys(params || {});
    if (!names.length) return '<span class="hint">None: every run is the same</span>';
    return names.map(function (n) {
      var spec = params[n] || {};
      var typed = inputTypeText(spec);
      return '<div><code>' + escapeHtml(n) + '</code>' + (spec.required ? ' (required)' : '') + (typed ? ' ' + escapeHtml(typed) : '') + (spec.description ? ' <span class="hint">' + escapeHtml(spec.description) + '</span>' : '') + '</div>';
    }).join('');
  }
  function versionModelText(m) { return m ? m.provider + ' ' + m.model : 'The agent' + RSQ + 's model'; }
  function versionToolHtml(t) {
    return '<div><code>' + escapeHtml(t.name) + '</code> <span class="wf-cb-decision ' + escapeHtml(t.permission) + '">' + escapeHtml(PERMISSIONS[t.permission] || t.permission) + '</span></div>';
  }
  function versionDetailHtml(v) {
    var f = v.fields;
    if (!f) return '<div class="workflow-steps-text">' + escapeHtml(v.content) + '</div>';
    var row = function (k, html) { return '<div class="wf-vd-k">' + k + '</div><div class="wf-vd-v">' + html + '</div>'; };
    var list = function (items, empty, fn) { return items && items.length ? items.map(fn).join('') : '<span class="hint">' + empty + '</span>'; };
    var rows = '';
    if (versionFull(v)) rows += row('Name', '<strong>' + escapeHtml(f.title) + '</strong>' + (f.description ? '<div class="hint">' + escapeHtml(f.description) + '</div>' : ''));
    rows += row('Prompt', '<div class="workflow-steps-text">' + escapeHtml(f.instructions || '') + '</div>');
    if (versionFull(v)) rows += row('Inputs', versionInputsHtml(f.parameters));
    rows += row('Result', (f.output ? '<div class="workflow-steps-text">' + escapeHtml(f.output) + '</div>' : '<span class="hint">No result format set</span>') +
      (f.outputSchema ? '<details class="wf-schema"><summary>Output schema</summary><pre>' + escapeHtml(JSON.stringify(f.outputSchema, null, 2)) + '</pre></details>' : ''));
    if (versionFull(v)) rows += row('Model', escapeHtml(versionModelText(f.model)));
    if (f.tools) rows += row('Tools', list(f.tools, 'None named in its prompt', versionToolHtml));
    // Its own tool list (versions since it was kept): runs were offered only these.
    if (f.tools) rows += row('Offered', f.allowedTools ? (f.allowedTools.length ? f.allowedTools.map(function (t) { return '<code>' + escapeHtml(t) + '</code>'; }).join(', ') + ' <span class="hint">and any its instructions name</span>' : '<span class="hint">Only the tools its instructions name</span>') : '<span class="hint">Every tool the agent has</span>');
    return '<div class="wf-vd">' + rows + '</div>' + (versionFull(v) ? '' : '<p class="hint" style="margin:6px 0 0">An early version: only its prompt and result format were kept.</p>');
  }

  // What changed from one version to the next, part by part: a name or
  // model from and to; the prompt, result format and output schema line
  // by line; inputs, tools and triggers added, removed
  // or changed. A part the older version didn't record isn't compared.
  function versionCompareHtml(prev, v) {
    var a = prev.fields, b = v.fields;
    var intro = '<p class="hint" style="margin:0">What changed from version ' + prev.number + ' to version ' + v.number + '.</p>';
    if (!a || !b) return intro + versionDiffHtml(prev.content, v.content);
    var MINUS = String.fromCharCode(8722), ARROW = ' ' + String.fromCharCode(8594) + ' ';
    var parts = [];
    var add = function (label, html, summary) { parts.push({ label: label, html: html, summary: summary }); };
    var fromTo = function (x, y) { return '<del>' + escapeHtml(x || '(none)') + '</del>' + ARROW + '<ins>' + escapeHtml(y || '(none)') + '</ins>'; };
    var lines = function (x, y) {
      var d = versionLineDiff(x || '', y || '');
      var plus = d.filter(function (l) { return l.t === '+' && l.l.trim(); }).length, minus = d.filter(function (l) { return l.t === '-' && l.l.trim(); }).length;
      return plus + ' line' + (plus === 1 ? '' : 's') + ' added, ' + minus + ' removed';
    };
    var setDiff = function (xs, ys, key, show) {
      var ka = xs.map(key), kb = ys.map(key);
      var out = [];
      ys.forEach(function (y, i) { if (ka.indexOf(kb[i]) === -1) out.push('<div class="chg-ins">+ ' + show(y) + '</div>'); });
      xs.forEach(function (x, i) { if (kb.indexOf(ka[i]) === -1) out.push('<div class="chg-del">' + MINUS + ' ' + show(x) + '</div>'); });
      return out;
    };
    var full = versionFull(prev) && versionFull(v);
    if (full && (a.title !== b.title || (a.description || '') !== (b.description || ''))) {
      add('Name', (a.title !== b.title ? '<div>' + fromTo(a.title, b.title) + '</div>' : '') + ((a.description || '') !== (b.description || '') ? '<div>' + fromTo(a.description, b.description) + '</div>' : ''), a.title !== b.title ? 'renamed' : 'description changed');
    }
    if ((a.instructions || '') !== (b.instructions || '')) add('Prompt', versionDiffHtml(a.instructions || '', b.instructions || ''), lines(a.instructions, b.instructions));
    if (full) {
      var pa = a.parameters || {}, pb = b.parameters || {};
      var inputs = [];
      Object.keys(pb).forEach(function (n) { if (!(n in pa)) inputs.push('<div class="chg-ins">+ <code>' + escapeHtml(n) + '</code>' + (pb[n].required ? ' (required)' : '') + '</div>'); });
      Object.keys(pa).forEach(function (n) { if (!(n in pb)) inputs.push('<div class="chg-del">' + MINUS + ' <code>' + escapeHtml(n) + '</code></div>'); });
      Object.keys(pb).forEach(function (n) {
        if (!(n in pa) || JSON.stringify(pa[n]) === JSON.stringify(pb[n])) return;
        var said = function (spec) { return [spec.required ? 'required' : 'optional', inputTypeText(spec), spec.description || ''].filter(Boolean).join(', '); };
        inputs.push('<div><code>' + escapeHtml(n) + '</code>: ' + fromTo(said(pa[n]), said(pb[n])) + '</div>');
      });
      if (inputs.length) add('Inputs', inputs.join(''), inputs.length + ' changed');
    }
    if ((a.output || '') !== (b.output || '')) add('Result format', versionDiffHtml(a.output || '', b.output || ''), lines(a.output, b.output));
    if (prev.recordsOutputSchema && v.recordsOutputSchema && JSON.stringify(a.outputSchema || null) !== JSON.stringify(b.outputSchema || null)) {
      var sa = a.outputSchema ? JSON.stringify(a.outputSchema, null, 2) : '', sb = b.outputSchema ? JSON.stringify(b.outputSchema, null, 2) : '';
      add('Output schema', versionDiffHtml(sa, sb), !sa ? 'added' : !sb ? 'removed' : lines(sa, sb));
    }
    if (full && versionModelText(a.model) !== versionModelText(b.model)) add('Model', fromTo(versionModelText(a.model), versionModelText(b.model)), versionModelText(b.model));
    if (a.tools && b.tools) {
      var tools = setDiff(a.tools, b.tools, function (t) { return t.name; }, function (t) { return '<code>' + escapeHtml(t.name) + '</code> ' + escapeHtml(PERMISSIONS[t.permission] || t.permission); });
      b.tools.forEach(function (t) {
        var was = a.tools.filter(function (x) { return x.name === t.name; })[0];
        if (was && was.permission !== t.permission) tools.push('<div><code>' + escapeHtml(t.name) + '</code>: ' + fromTo(PERMISSIONS[was.permission] || was.permission, PERMISSIONS[t.permission] || t.permission) + '</div>');
      });
      if (tools.length) add('Tools', tools.join(''), tools.length + ' changed');
      // Its tool list: tools offered, or no longer; or every tool, or a list.
      var la = a.allowedTools, lb = b.allowedTools;
      var offered = [];
      if (la && lb) offered = setDiff(la, lb, function (t) { return t; }, function (t) { return '<code>' + escapeHtml(t) + '</code>'; });
      else if (la || lb) offered.push('<div>' + fromTo(la ? 'only ' + (la.join(', ') || 'those its instructions name') : 'every tool', lb ? 'only ' + (lb.join(', ') || 'those its instructions name') : 'every tool') + '</div>');
      if (offered.length) add('Tools offered', offered.join(''), offered.length + ' changed');
    }
    var unrecorded = !full ? '<p class="hint" style="margin:0">Version ' + (versionFull(prev) ? v.number : prev.number) + ' kept only its prompt and result format, so only those are compared.</p>' : '';
    if (!parts.length) return intro + unrecorded + '<p class="hint" style="margin:0">Nothing it holds changed' + (v.reason ? ': ' + escapeHtml(v.reason) : '') + '.</p>';
    return intro + unrecorded +
      '<ul class="wf-vc-summary">' + parts.map(function (p) { return '<li><strong>' + p.label + '</strong> <span class="hint">' + escapeHtml(p.summary) + '</span></li>'; }).join('') + '</ul>' +
      parts.map(function (p) { return '<section class="wf-vc-part"><h5>' + p.label + '</h5><div class="chg-lines wf-vc-body">' + p.html + '</div></section>'; }).join('');
  }

  function renderWorkflowVersions(name, card, box, base, data) {
    var versions = data.versions || [];
    if (!versions.length) { box.innerHTML = '<p class="hint" style="margin:0">No saved versions yet ' + String.fromCharCode(8212) + ' your first snapshot is saved automatically when this workflow runs or when you publish an edit.</p>'; return; }
    var current = versions.filter(function (v) { return v.number === data.current; })[0] || versions[0];
    var byNumber = {};
    versions.forEach(function (v) { byNumber[v.number] = v; });
    // The version before each: the next older one kept.
    var previous = function (v) {
      var older = versions.filter(function (x) { return x.number < v.number; });
      return older.length ? older[0] : null;
    };
    var hasDraft = Boolean(workflowsById[card.dataset.workflow] && workflowsById[card.dataset.workflow].draft);
    var autoOn = nudgeChannels(workflowsById[card.dataset.workflow] || {}).autoPublish;
    box.innerHTML = '<p class="wf-versions-auto hint"' + (autoOn ? '' : ' hidden') + '><span class="le-pill accent">Auto-improve is on</span> Improvements that pass their checks are published as new versions on their own. <a href="#" class="wf-link wf-versions-to-feedback">Change it in Draft &amp; Test</a></p>' +
      '<p class="hint" style="margin:0">Every time you publish, LoopEngine saves a copy. Check what changed anytime, or restore an earlier version if results drop ' + (hasDraft ? '(restoring loads it into your current draft so you can review before publishing).' : '(restoring loads it as a draft so you can review before publishing).') + '</p>' +
      '<ol class="wf-version-cards">' + versions.map(function (v) {
        var isCurrent = v.number === current.number;
        var prev = previous(v);
        var about = [v.by ? 'by ' + escapeHtml(v.by) : '', escapeHtml(versionWhen(v))].filter(Boolean).join(DOT);
        return '<li class="wf-version-card' + (isCurrent ? ' is-current' : '') + '" data-version="' + v.number + '">' +
          '<div class="wf-version-head"><strong>Version ' + v.number + '</strong>' +
            (isCurrent ? '<span class="le-pill good">Live now</span>' : '') +
            (autoPublished(v) ? '<span class="le-pill accent wf-version-auto" title="Published by Auto-improve, without anyone pressing Publish">Auto-improved</span>' : '') +
            '<span class="hint">' + about + '</span>' +
            '<span class="wf-version-actions">' +
              '<button type="button" class="wf-version-view" aria-pressed="false">View</button>' +
              (prev ? '<button type="button" class="wf-version-compare" aria-pressed="false" title="See what changed from version ' + prev.number + '">What changed</button>' : '') +
              (isCurrent ? '' : '<button type="button" class="wf-version-restore" title="Load this version into your draft so you can review and publish it">Restore</button>') +
            '</span></div>' +
          (v.reason ? '<p class="wf-version-reason">' + escapeHtml(v.reason) + '</p>' : '') +
          '<div class="wf-version-text" hidden></div>' +
          '<div class="wf-version-diff" hidden></div>' +
          '<span class="hint wf-version-status" role="status"></span>' +
        '</li>';
      }).join('') + '</ol>' +
      (versions.length === 1 ? '<p class="hint" style="margin:8px 0 0">This is your starting version. Future edits you publish in Draft &amp; Test will appear here so you can compare changes or roll back anytime.</p>' : '');
    var toFeedback = box.querySelector('.wf-versions-to-feedback');
    if (toFeedback) toFeedback.addEventListener('click', function (ev) { ev.preventDefault(); showWorkflowTab(card, 'feedback'); });
    box.querySelector('.wf-version-cards').addEventListener('click', function (ev) {
      var item = ev.target.closest('li[data-version]');
      var btn = ev.target.closest('button');
      if (!item || !btn) return;
      var v = byNumber[item.getAttribute('data-version')];
      var text = item.querySelector('.wf-version-text');
      var diff = item.querySelector('.wf-version-diff');
      var viewBtn = item.querySelector('.wf-version-view');
      var compareBtn = item.querySelector('.wf-version-compare');
      // View and Compare show one at a time.
      var show = function (which) {
        text.hidden = which !== 'view';
        diff.hidden = which !== 'compare';
        viewBtn.setAttribute('aria-pressed', String(which === 'view'));
        viewBtn.textContent = which === 'view' ? 'Hide' : 'View';
        if (compareBtn) {
          compareBtn.setAttribute('aria-pressed', String(which === 'compare'));
          compareBtn.textContent = which === 'compare' ? 'Hide changes' : 'Compare';
        }
      };
      if (btn.classList.contains('wf-version-view')) {
        if (!text.innerHTML) text.innerHTML = versionDetailHtml(v);
        show(text.hidden ? 'view' : null);
        return;
      }
      if (btn.classList.contains('wf-version-compare')) {
        if (!diff.hidden) { show(null); return; }
        var prev = previous(v);
        if (!diff.innerHTML) diff.innerHTML = versionCompareHtml(prev, v);
        show('compare');
        return;
      }
      if (btn.classList.contains('wf-version-restore')) {
        // A draft open with changes is replaced by the version: said first.
        var open = workflowsById[card.dataset.workflow] && workflowsById[card.dataset.workflow].draft;
        var hasEdits = Boolean(open && open.fields && Object.keys(open.fields).length);
        if (btn.getAttribute('data-confirming') !== '1') {
          btn.setAttribute('data-confirming', '1');
          btn.textContent = hasEdits ? 'Click again: replaces your draft' + String.fromCharCode(8217) + 's changes' : 'Click again to restore as a draft';
          if (hasEdits) item.querySelector('.wf-version-status').textContent = 'Your draft has unpublished changes to its instructions, model, tools or inputs. Restoring puts version ' + v.number + String.fromCharCode(8217) + 's in their place; its schedules, webhooks and messages stay.';
          return;
        }
        btn.disabled = true;
        var status = item.querySelector('.wf-version-status');
        status.textContent = 'Making a draft from version ' + v.number + String.fromCharCode(8230);
        fetchJsonRetryOnce(base + '/versions/' + v.number + '/restore', { method: 'POST' }).then(function (r) {
          if (!r.ok) { status.textContent = r.body.error || 'That did not work'; btn.disabled = false; return; }
          if (!r.body.draft || !r.body.changes.length) {
            status.textContent = 'Version ' + v.number + ' is the same as the published workflow: there' + RSQ + 's nothing to restore.';
            btn.disabled = false;
            btn.removeAttribute('data-confirming');
            btn.textContent = 'Restore';
            return;
          }
          var id = card.dataset.workflow;
          if (workflowsById[id]) workflowsById[id].draft = r.body.draft;
          workflowTabs[id] = 'versions';
          loadWorkflowsSection(name);
          // Straight to the review: what it changes, then Publish.
          openPublishDialog(name, workflowsById[id] || { id: id, title: '' });
        });
      }
    });
  }

  function wireWorkflowCard(name, card) {
    var id = card.dataset.workflow;
    var result = card.querySelector('.workflow-result');
    var base = '/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(id);
    // A row in the list opens the workflow's own page.
    var head = card.querySelector('.wf-row-head');
    if (head) {
      head.addEventListener('click', function (ev) {
        if (ev.target.closest('button, a')) return;
        location.href = workflowPageHref(name, id);
      });
      head.addEventListener('keydown', function (ev) {
        if (ev.target !== head || (ev.key !== 'Enter' && ev.key !== ' ')) return;
        ev.preventDefault();
        location.href = workflowPageHref(name, id);
      });
    }
    var tabs = card.querySelectorAll('.wf-tab');
    for (var t = 0; t < tabs.length; t++) tabs[t].addEventListener('click', function (ev) { showWorkflowTab(card, ev.currentTarget.dataset.tab); });
    loadWorkflowVersions(name, card, base);
    wireDraftBanner(name, card);
    wireTodos(name, card);
    wireToolList(name, card);
    // Draft & Test's own buttons: edit (the editor, as Edit workflow), and
    // review and publish (as the draft banner's).
    card.addEventListener('click', function (ev) {
      if (ev.target.closest('.wf-model-change')) openWorkflowModelDialog(name, card);
      else if (ev.target.closest('.wf-step-edit')) { var e = card.querySelector('.workflow-edit'); if (e) e.click(); }
      else if (ev.target.closest('.wf-step-publish')) openPublishDialog(name, workflowsById[card.dataset.workflow]);
      else if (ev.target.closest('.wf-step-discard')) {
        var btn = ev.target.closest('.wf-step-discard');
        if (btn.getAttribute('data-confirming') !== '1') { btn.setAttribute('data-confirming', '1'); btn.textContent = 'Click again to discard'; return; }
        btn.disabled = true;
        fetchJsonRetryOnce(base + '/draft', { method: 'DELETE' }).then(function () { loadWorkflowsSection(name); });
      }
    });
    // Opened by a link to an older tab: its part, scrolled to.
    if (pendingWfSection && card.dataset.workflow === workflowPageId) { scrollToWfSection(card, pendingWfSection); pendingWfSection = null; }
    loadWorkflowHealth(card, base);
    loadCandidates(name, card, base);
    loadCaseDetails(card, base);
    loadJudge(card, base);
    loadModelTry(card, base);
    // Compare with another model: into the draft, and evaluate it.
    card.addEventListener('click', function (ev) {
      var go = ev.target.closest && ev.target.closest('.ev-try-go');
      if (!go) return;
      var info = modelTryInfo[card.dataset.workflow];
      var pick = info && info.options[Number(card.querySelector('.ev-try-select').value)];
      if (!pick) return;
      go.disabled = true;
      go.textContent = 'Starting' + String.fromCharCode(8230);
      fetchJsonRetryOnce(base + '/evals/try', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: pick.provider, model: pick.model }) }).then(function (r) {
        if (!r.ok) { go.disabled = false; go.textContent = 'Compare'; var why = card.querySelector('.ev-try-why'); if (why) why.textContent = r.body.error || 'Couldn' + RSQ + 't start it.'; return; }
        workflowTabs[card.dataset.workflow] = 'evaluation';
        loadWorkflowsSection(name);
      });
    });
    // The judge: the workflow's own choice, or automatic.
    card.addEventListener('change', function (ev) {
      var sel = ev.target.closest && ev.target.closest('.ev-judge-select');
      if (!sel) return;
      var v = sel.value.split('|');
      sel.disabled = true;
      fetchJsonRetryOnce(base + '/evals/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ judge: sel.value ? { provider: v[0], model: v.slice(1).join('|') } : null }) }).then(function (r) {
        sel.disabled = false;
        if (!r.ok) { var why = card.querySelector('.ev-judge-why'); if (why) why.textContent = r.body.error || 'Couldn' + RSQ + 't change it.'; return; }
        loadJudge(card, base);
      });
    });
    // A case's run: its trace, over this tab.
    card.addEventListener('click', function (ev) {
      var a = ev.target.closest('.ev-pick-trace');
      if (!a || !card.querySelector('.wf-trace') || ev.metaKey || ev.ctrlKey) return;
      ev.preventDefault();
      openRunTrace(name, card, a.getAttribute('data-run'));
    });
    loadWorkflowRuns(name, card, base);
    loadWorkflowFeedback(name, card, base);
    if (openTraces[id] && card.querySelector('.wf-trace')) openRunTrace(name, card, openTraces[id].run);
    card.querySelectorAll('.workflow-edit, .wf-ov-edit').forEach(function (b) { b.addEventListener('click', function () { openWorkflowEditor(name, card); }); });
    // Links between its tabs (Read its instructions, Triggers, Messaging).
    card.addEventListener('click', function (ev) {
      var go = ev.target.closest && ev.target.closest('[data-goto-tab]');
      if (!go) return;
      showWorkflowTab(card, go.dataset.gotoTab);
      var tabs = card.querySelector('.wf-tabs');
      if (go.dataset.gotoTab === 'overview' && tabs) tabs.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    // The status strip's Run now: at once when it takes no inputs; else
    // to the Run now box, where its inputs are filled in.
    var stRun = card.querySelector('.wf-st-run');
    if (stRun) stRun.addEventListener('click', function () {
      var box = card.querySelector('.wf-way-run');
      var input = box && box.querySelector('.workflow-params input, .workflow-params textarea, .workflow-params select');
      if (input) { box.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(function () { input.focus(); }, 400); return; }
      var run = box && box.querySelector('.workflow-run');
      if (run) run.click();
    });
    // Opens the workflow's page on its Triggers tab.
    var triggersBtn = card.querySelector('.workflow-triggers-open');
    if (triggersBtn) triggersBtn.addEventListener('click', function () { location.href = workflowPageHref(name, id, 'triggers'); });
    // Messages: where every run's updates and decisions go.
    var msgForm = card.querySelector('.wf-msg-form');
    if (msgForm) {
      var msgResult = msgForm.querySelector('.wf-msg-result');
      var msgTable = msgForm.querySelector('.wfm-grid');
      var appSwitches = [msgForm.appStarted, msgForm.appDecisions, msgForm.appFinished];
      // Your app's address is under For developers; its column shows once
      // there is one, its switches on at what it gets by default.
      var urlInput = card.querySelector('.wf-dev-url');
      var urlStatus = card.querySelector('.wf-dev-url-status');
      var urlNow = function () { return urlInput ? urlInput.value.trim() : ''; };
      var hadUrl = Boolean(urlNow());
      var syncMsgForm = function () {
        var url = Boolean(urlNow());
        appSwitches.forEach(function (box) {
          box.disabled = !url;
          box.title = url ? '' : 'Give your app' + String.fromCharCode(8217) + 's address under For developers first';
          if (!url) box.checked = false;
          else if (!hadUrl) box.checked = box !== msgForm.appStarted;
        });
        if (msgTable) msgTable.classList.toggle('wfm-no-app', !url);
        msgForm.querySelectorAll('.wfm-needs-url').forEach(function (n) { n.hidden = url; });
        hadUrl = url;
      };
      // Every switch saves as it's switched: there's no Save button.
      // A switch whose save is refused goes back to how it was.
      var saveMessages = function (statusEl, changed) {
        var url = urlNow();
        var body = {};
        if (url) {
          body.callback_url = url;
          body.app_events = ['started', 'decisions', 'finished'].filter(function (e, i) { return appSwitches[i].checked; });
        }
        // Approvals and questions: the messaging app too (left out), your
        // app answering them ("callback"), or only the Inbox. Without a
        // messaging app they wait in the Inbox anyway: nothing is pinned.
        if (!msgForm.decideChat.disabled && !msgForm.decideChat.checked) body.decisions = url && msgForm.appDecisions.checked ? 'callback' : 'inbox';
        if (msgForm.msgNoticeOn && msgForm.msgNoticeOn.checked && msgForm.msgNotice) body.chat_notice = msgForm.msgNotice.value.trim() || msgForm.msgNotice.placeholder;
        if (msgForm.msgResult && msgForm.msgResult.checked) body.result_to_chat = true;
        var st = statusEl || msgResult;
        st.textContent = 'Saving' + String.fromCharCode(8230);
        fetchJsonRetryOnce(base + '/messages', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) {
          st.textContent = r.ok ? 'Saved. Every run from now on follows it.' : (r.body.error || 'Could not save');
          if (!r.ok && changed && changed.type === 'checkbox') changed.checked = !changed.checked;
          if (r.ok && workflowsById[id] && r.body && r.body.delivery !== undefined) workflowsById[id].delivery = r.body.delivery;
        }).catch(function (err) {
          st.textContent = (err && err.message) || 'Could not save';
          if (changed && changed.type === 'checkbox') changed.checked = !changed.checked;
        });
      };
      if (urlInput) {
        urlInput.addEventListener('input', syncMsgForm);
        urlInput.addEventListener('change', function () { syncMsgForm(); saveMessages(urlStatus); });
      }
      ['msgNoticeOn', 'decideChat', 'msgResult', 'appStarted', 'appDecisions', 'appFinished'].forEach(function (n) {
        if (msgForm[n]) msgForm[n].addEventListener('change', function () { saveMessages(null, msgForm[n]); });
      });
      if (msgForm.msgNotice) msgForm.msgNotice.addEventListener('change', function () { saveMessages(); });
      if (msgForm.msgNoticeOn && msgForm.msgNotice) msgForm.msgNoticeOn.addEventListener('change', function () {
        var notice = msgForm.querySelector('.wf-msg-notice');
        notice.hidden = !msgForm.msgNoticeOn.checked;
        if (msgForm.msgNoticeOn.checked) msgForm.msgNotice.focus();
      });
      msgForm.addEventListener('submit', function (ev) { ev.preventDefault(); saveMessages(); });
      syncMsgForm();
      var reloadOnMessages = function () { workflowTabs[id] = 'messages'; loadWorkflowsSection(name); };
      var toDev = msgForm.querySelector('.wf-to-dev');
      if (toDev) toDev.addEventListener('click', function (ev) {
        ev.preventDefault();
        var dev = card.querySelector('.wf-dev');
        if (!dev) return;
        dev.open = true;
        dev.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (urlInput) setTimeout(function () { urlInput.focus(); }, 400);
      });
      // The nudges save as they change, apart from the form.
      var nudgeBoxes = msgForm.querySelectorAll('.wf-msg-nudges input');
      for (var nb = 0; nb < nudgeBoxes.length; nb++) {
        nudgeBoxes[nb].addEventListener('change', function () {
          var was = nudgeChannels(workflowsById[id] || {});
          // A locked switch (no messaging app yet) keeps what's saved.
          var body = { inbox: true, chat: msgForm.nudgeChat.disabled ? was.chat : msgForm.nudgeChat.checked, app: msgForm.nudgeApp.checked, autoPublish: was.autoPublish };
          msgResult.textContent = 'Saving' + String.fromCharCode(8230);
          fetchJsonRetryOnce(base + '/nudges', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) {
            msgResult.textContent = r.ok ? 'Saved.' : (r.body.error || 'Could not save');
            if (r.ok && workflowsById[id]) workflowsById[id].improveNudges = r.body.improveNudges;
          });
        });
      }
      var clearButtons = msgForm.querySelectorAll('.wf-msg-clear-hook');
      for (var cb = 0; cb < clearButtons.length; cb++) {
        clearButtons[cb].addEventListener('click', function (ev) {
          var tid = ev.currentTarget.dataset.trigger;
          fetchJsonRetryOnce(base + '/triggers/' + encodeURIComponent(tid), {
            method: 'PUT', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ callback_url: null, decisions: null, chat_notice: null, result_to_chat: false }),
          }).then(function (r) {
            if (!r.ok) { msgResult.textContent = r.body.error || 'Could not change the webhook'; return; }
            reloadOnMessages();
          });
        });
      }
    }
    // Featured Draft & Test switches: Auto-improve and Require passing eval.
    var body = card.querySelector('.wf-row-body');
    var toMessages = card.querySelector('.wf-dt-controls .wf-fb-to-messages');
    if (toMessages) toMessages.addEventListener('click', function (ev) { ev.preventDefault(); showWorkflowTab(card, 'messages'); });
    var autoBox = card.querySelector('.wf-dt-controls .wf-fb-auto-on');
    if (autoBox) autoBox.addEventListener('change', function () {
      var autoCard = autoBox.closest('.wf-dt-card');
      var st = autoCard && autoCard.querySelector('.wf-fb-auto-status');
      if (st) st.textContent = 'Saving' + String.fromCharCode(8230);
      var now = nudgeChannels(workflowsById[id] || w);
      var reqBody = { inbox: now.inbox, chat: now.chat, app: now.app, autoPublish: autoBox.checked };
      fetchJsonRetryOnce(base + '/nudges', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(reqBody) }).then(function (r) {
        if (!r.ok) { autoBox.checked = !autoBox.checked; if (st) st.textContent = r.body.error || 'Could not save'; return; }
        if (st) st.textContent = autoBox.checked ? 'On: a draft that passes goes live on its own.' : 'Off: you review and publish each draft.';
        if (autoCard) autoCard.classList.toggle('is-on', autoBox.checked);
        var pill = autoCard && autoCard.querySelector('.wf-auto-pill');
        if (pill) { pill.textContent = autoBox.checked ? 'On' : 'Off'; pill.className = 'le-pill ' + (autoBox.checked ? 'accent' : 'neutral') + ' wf-auto-pill'; }
        var sum = autoCard && autoCard.querySelector('.wf-fb-auto-more summary');
        if (sum) sum.textContent = autoBox.checked ? 'How it decides' : 'What auto-improve does';
        var tag = card.querySelector('.wf-page-auto');
        if (tag) tag.hidden = !autoBox.checked;
        var vnote = card.querySelector('.wf-versions-auto');
        if (vnote) vnote.hidden = !autoBox.checked;
        var t = nudgeText(autoBox.checked);
        var fill = function (sel, html) { var el = card.querySelector(sel); if (el) el.innerHTML = html; };
        fill('.wf-msg-nudges-h', t.title);
        fill('.wf-msg-nudges-short', t.short);
        fill('.wf-msg-nudges-sub', t.hint);
        fill('.wf-msg-nudge-inbox', t.inbox);
        fill('.wf-msg-nudge-chat', t.chat);
        fill('.wf-msg-nudge-app', t.app);
        if (workflowsById[id]) workflowsById[id].improveNudges = r.body.improveNudges;
      }).catch(function (err) {
        autoBox.checked = !autoBox.checked;
        if (st) st.textContent = (err && err.message) || 'Could not save';
      });
    });
    var requireBox = card.querySelector('.wf-dt-controls .ev-require');
    if (requireBox) requireBox.addEventListener('change', function () {
      var reqSt = card.querySelector('.wf-dt-controls .wf-req-status');
      if (reqSt) reqSt.textContent = 'Saving' + String.fromCharCode(8230);
      requireBox.disabled = true;
      fetchJsonRetryOnce(base + '/evals/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requirePass: requireBox.checked }) }).then(function (r) {
        requireBox.disabled = false;
        if (!r.ok) { requireBox.checked = !requireBox.checked; if (reqSt) reqSt.textContent = r.body.error || 'Could not change it'; return; }
        if (reqSt) reqSt.textContent = requireBox.checked ? 'On: drafts must pass their tests before going live.' : 'Off: drafts can be published without passing tests.';
        var testCard = requireBox.closest('.wf-dt-card');
        if (testCard) testCard.classList.toggle('is-on', requireBox.checked);
        var testPill = testCard && testCard.querySelector('.wf-test-pill');
        if (testPill) { testPill.textContent = requireBox.checked ? 'On' : 'Off'; testPill.className = 'le-pill ' + (requireBox.checked ? 'accent' : 'neutral') + ' wf-test-pill'; }
        if (workflowsById[id] && workflowsById[id].evals) workflowsById[id].evals.requirePass = requireBox.checked;
      }).catch(function (err) {
        requireBox.disabled = false;
        requireBox.checked = !requireBox.checked;
        if (reqSt) reqSt.textContent = (err && err.message) || 'Could not change it';
      });
    });
    // Improve the draft from its evaluation: the suggested changes to its
    // instructions, each with why, and the diff, to add to the draft or not.
    body.addEventListener('click', function (ev) {
      var go = ev.target.closest('.ev-improve, .ev-improve-add, .ev-improve-cancel');
      if (!go) return;
      var panel = card.querySelector('.ev-improve-panel');
      if (!panel) return;
      if (go.classList.contains('ev-improve-cancel')) { panel.hidden = true; panel.innerHTML = ''; return; }
      if (go.classList.contains('ev-improve-add')) {
        var status = panel.querySelector('.ev-improve-status');
        go.disabled = true;
        status.textContent = 'Adding' + String.fromCharCode(8230);
        // Only the instructions: the draft keeps the rest as it is.
        fetchJsonRetryOnce(base + '/draft', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ instructions: panel.dataset.instructions }) }).then(function (r) {
          if (!r.ok) { go.disabled = false; status.textContent = r.body.error || 'Couldn' + RSQ + 't add them.'; return; }
          workflowTabs[id] = 'evaluation';
          loadWorkflowsSection(name);
        });
        return;
      }
      go.disabled = true;
      panel.hidden = false;
      panel.innerHTML = '<p class="hint" style="margin:0">Reading the cases' + String.fromCharCode(8230) + ' this takes a minute.</p>';
      panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      fetchJsonRetryOnce(base + '/evals/improve', { method: 'POST' }).then(function (r) {
        go.disabled = false;
        if (!r.ok) { panel.innerHTML = '<p class="error" style="margin:0">' + escapeHtml(r.body.error || 'Couldn' + RSQ + 't suggest changes.') + '</p>'; return; }
        var sg = r.body;
        if (sg.instructions === sg.from.instructions) {
          panel.innerHTML = '<p style="margin:0">' + escapeHtml(sg.summary || 'Nothing in the instructions would fix what got worse.') + '</p><p class="hint" style="margin:0">No change to the instructions is suggested: what got worse may come from the cases or their recorded tool replies, not the instructions.</p>';
          return;
        }
        panel.dataset.instructions = sg.instructions;
        panel.innerHTML = '<h4>// From ' + sg.basedOn + (sg.basedOn === 1 ? ' case' : ' cases') + ' that got worse or miss something</h4>' +
          (sg.summary ? '<p style="margin:0;color:var(--ink)">' + escapeHtml(sg.summary) + '</p>' : '') +
          (sg.changes.length ? '<h4>// Suggested changes</h4><ul class="wf-fb-changes">' + sg.changes.map(function (c) { return '<li><strong>' + escapeHtml(c.what) + '</strong>' + (c.why ? '<span>' + escapeHtml(c.why) + '</span>' : '') + '</li>'; }).join('') + '</ul>' : '') +
          '<h4>// The draft' + RSQ + 's instructions, changed</h4>' + versionDiffHtml(sg.from.instructions, sg.instructions) +
          '<div class="wf-fb-improve-bar"><button type="button" class="primary ev-improve-add">Add to draft</button><button type="button" class="plain ev-improve-cancel">Not now</button><span class="hint ev-improve-status">Then evaluate the draft again to check it.</span></div>' +
          '<p class="hint" style="margin:0">Suggested by ' + escapeHtml(sg.model) + '.</p>';
      });
    });
    // The verdict's next step: the draft bar's own buttons.
    body.addEventListener('click', function (ev) {
      var go = ev.target.closest('.ev-go-publish, .ev-go-edit');
      var target = go && card.querySelector(go.classList.contains('ev-go-publish') ? '.wf-draft-publish' : '.wf-draft-edit');
      if (target) target.click();
    });
    body.addEventListener('click', function (ev) {
      var btn = ev.target.closest('.wf-save-case, .wf-case-remove, .wf-evals-run');
      if (!btn) return;
      var caseEl = btn.closest('[data-case]');
      var request;
      if (btn.classList.contains('wf-save-case')) request = [base + '/evals/cases', { method: 'POST', body: { runId: btn.dataset.run } }];
      else if (btn.classList.contains('wf-case-remove')) {
        if (btn.dataset.confirming !== '1') { btn.dataset.confirming = '1'; btn.textContent = 'Click again to remove'; return; }
        request = [base + '/evals/cases/' + encodeURIComponent(caseEl.dataset.case), { method: 'DELETE' }];
      } else request = [base + '/evals/run', { method: 'POST', body: btn.dataset.draft ? { draft: true } : {} }];
      btn.disabled = true;
      var opts = { method: request[1].method, headers: { 'content-type': 'application/json' } };
      if (request[1].body) opts.body = JSON.stringify(request[1].body);
      fetchJsonRetryOnce(request[0], opts).then(function (r) {
        if (!r.ok) { btn.disabled = false; result.textContent = r.body.error || 'That didn' + String.fromCharCode(8217) + 't work.'; return; }
        workflowTabs[id] = 'evaluation';
        loadWorkflowsSection(name);
      });
    });
    // A schedule's Edit: Edit schedule, over this page.
    var scheduleEdits = card.querySelectorAll('.workflow-schedule-edit');
    for (var sl = 0; sl < scheduleEdits.length; sl++) {
      scheduleEdits[sl].addEventListener('click', function (ev) {
        pendingScheduleEdit = ev.currentTarget.dataset.task;
        scheduleFromWorkflow = true;
        loadSchedulesTab(name);
      });
    }
    // + Webhook, beside + Schedule: straight to the form; once made, it's
    // listed in the trigger row with its setup steps.
    card.querySelector('.workflow-hooks-btn').addEventListener('click', function () {
      var w = workflowsById[id];
      if (!w) return;
      // Live at once: its URL now, to set up in the sending app.
      openHookFormDialog(w, base + '/triggers', function (url, triggerId) {
        loadWorkflowHooks(name, card, { url: url, id: triggerId });
      });
    });
    var wf = workflowsById[id];
    if (wf && (wf.webhooks || wf.webhooksWaiting || wf.webhooksOff)) loadWorkflowHooks(name, card);
    // Add a schedule: the Schedules tab's form, with this workflow chosen.
    // Create schedule, over this page, with this workflow chosen; the
    // Schedules tab's dialog, drawn without switching to it.
    card.querySelector('.workflow-add-schedule').addEventListener('click', function () {
      pendingScheduleWorkflow = id;
      scheduleFromWorkflow = true;
      loadSchedulesTab(name);
    });
    // Undoing a removal drafted before schedules went live at once.
    var draftScheduleBtns = card.querySelectorAll('.workflow-schedule-draft');
    for (var dsb = 0; dsb < draftScheduleBtns.length; dsb++) {
      draftScheduleBtns[dsb].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        btn.disabled = true;
        var path = base + '/draft/schedules/' + encodeURIComponent(btn.dataset.id);
        (btn.dataset.action === 'restore' ? fetchJsonRetryOnce(path + '/restore', { method: 'POST' }) : fetchJsonRetryOnce(path, { method: 'DELETE' })).then(function () { loadWorkflowsSection(name); });
      });
    }
    var scheduleBtns = card.querySelectorAll('.workflow-schedule-action');
    for (var sb = 0; sb < scheduleBtns.length; sb++) {
      scheduleBtns[sb].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        var action = btn.dataset.action;
        btn.disabled = true;
        // Pause and Resume act on the live schedule at once (and in Audit).
        var request = fetchJsonRetryOnce('/schedules/' + encodeURIComponent(btn.dataset.id) + '/' + action, { method: 'POST' });
        request.then(function () {
          loadWorkflowsSection(name);
          // The Schedules tab's count, and the Overview's tile.
          fillOverviewCards(name);
        });
      });
    }
    card.querySelector('.workflow-run').addEventListener('click', function (ev) {
      var btn = ev.currentTarget;
      var params = {};
      var inputs = card.querySelectorAll('.workflow-params textarea, .workflow-params input, .workflow-params select');
      for (var i = 0; i < inputs.length; i++) {
        var value = inputs[i].value.trim();
        if (!value && inputs[i].required) { result.textContent = 'Fill in ' + inputs[i].name + ' first.'; inputs[i].focus(); return; }
        if (value) params[inputs[i].name] = value;
      }
      btn.disabled = true;
      result.textContent = 'Starting' + String.fromCharCode(8230);
      fetchJsonRetryOnce(base + '/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ params: params, source: 'console' }) }).then(function (r) {
        btn.disabled = false;
        if (!r.ok) { result.textContent = r.body.error || 'Could not start it.'; return; }
        var started = workflowsById[id];
        result.innerHTML = 'Started. Questions and approvals go to ' + workflowDecisionsTo(started || {}) + '; follow it in Runs.' + (started && started.delivery && started.delivery.result_to_chat ? ' The result will also be posted to the messaging app when it finishes.' : '') +
          (r.body.warnings ? ' ' + escapeHtml(r.body.warnings.join(' ')) : '');
        setTimeout(function () { loadWorkflowsSection(name); }, 800);
      });
    });
    card.querySelector('.workflow-forget').addEventListener('click', function (ev) {
      var btn = ev.currentTarget;
      if (btn.dataset.confirming !== '1') { btn.dataset.confirming = '1'; btn.textContent = 'Click again to remove'; return; }
      fetchJsonRetryOnce(base, { method: 'DELETE' }).then(function () { loadWorkflowsSection(name); });
    });
  }

  function fillOverviewCards(name) {
    Promise.all([
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/notifier'),
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/pending'),
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/schedules'),
    ]).then(function (results) {
      if (currentName !== name) return;
      var set = function (id, html) { var el = detail.querySelector('#' + id); if (el) el.innerHTML = html; };
      var n = results[0].ok ? results[0].body : null;
      showMessagingCount(n);
      var pending = (results[1].ok && results[1].body.pending) || [];
      var connected = n && (n.source === 'file' || n.source === 'code' || n.source === 'default');
      set('ovMessagingValue', !n ? '&mdash;' : connected ? escapeHtml(APP_NAMES[n.channel] || n.channel) + (n.source === 'default' ? ' (default)' : '') : 'Not connected');
      var messagingDetail = [];
      if (pending.length) messagingDetail.push(pending.length + ' waiting for a decision');
      if (n && connected && n.channel === 'slack' && n.plan !== 'free' && (!n.file || n.file.conversations !== false)) messagingDetail.push('answers replies in threads');
      if (n && !connected) messagingDetail.push(n.missingSecret ? 'Saved, but its secret isn' + String.fromCharCode(8217) + 't set' : 'Send approvals and questions to Telegram, Slack, Lark, email or a webhook');
      if (!messagingDetail.length && n) messagingDetail.push('Sends ' + escapeHtml((n.events || []).join(', ')));
      set('ovMessagingDetail', messagingDetail.join(' \u00b7 '));
      showPendingCount(pending.length);

      var tasks = (results[2].ok && results[2].body.tasks) || [];
      var active = tasks.filter(function (t) { return t.status !== 'cancelled' && t.status !== 'done'; });
      var waiting = active.filter(function (t) { return t.status === 'awaiting_approval'; }).length;
      var next = active.map(function (t) { return t.next_run_at; }).filter(Boolean).sort()[0];
      set('ovSchedulesValue', String(active.length));
      leShell.setCount('schedules', active.length);
      var schedulesDetail = [];
      if (waiting) schedulesDetail.push(waiting + ' waiting for approval');
      if (next) schedulesDetail.push('Next run ' + escapeHtml(new Date(next).toLocaleString()));
      set('ovSchedulesDetail', schedulesDetail.join(' \u00b7 ') || (active.length ? 'None due' : 'Run this agent on a timer'));
    });
  }

  // Overview's Model › Change: just the model, in a small dialog. The
  // agent's own, or one for this workflow (provider, then the models its
  // key lists); saved into the draft like the rest of How it works.
  function openWorkflowModelDialog(name, card) {
    var w = workflowsById[card.dataset.workflow];
    if (!w) return;
    var RSQ = String.fromCharCode(8217);
    var cur = (w.draft && w.draft.fields && w.draft.fields.model !== undefined) ? w.draft.fields.model : w.model;
    var own = Boolean(cur && cur.model);
    var agentModel = workflowsMeta.agentModel || '';
    var old = document.querySelector('dialog.wf-model-dialog');
    if (old) old.remove();
    var holder = document.createElement('div');
    holder.innerHTML = editDialogHtml('<h3>Model</h3>', '<p>What each run of ' + escapeHtml(w.title) + ' thinks with. Saved into the draft, and live once you publish it.</p>',
      '<form class="wf-model-form">' +
        '<label class="wf-model-opt"><input type="radio" name="which" value="agent"' + (own ? '' : ' checked') + '><span><b>The agent' + RSQ + 's model</b>' + (agentModel ? '<span class="hint">' + escapeHtml(agentModel) + '</span>' : '') + '</span></label>' +
        '<label class="wf-model-opt"><input type="radio" name="which" value="own"' + (own ? ' checked' : '') + '><span><b>One for this workflow only</b><span class="hint">e.g. a cheaper model for a simple job</span></span></label>' +
        '<div class="wf-model-pick"' + (own ? '' : ' hidden') + '>' +
          '<label>Provider<select name="provider">' + ['openai', 'anthropic', 'gemini', 'deepseek', 'kimi', 'glm', 'xai', 'meta'].map(function (p) {
            return '<option value="' + p + '"' + ((cur && cur.provider ? cur.provider : (agentModel.split(' ')[0] || 'openai')) === p ? ' selected' : '') + '>' + escapeHtml(providerName(p)) + '</option>';
          }).join('') + '</select></label>' +
          '<label>Model<input type="text" name="modelName" value="' + escapeHtml(own ? cur.model : '') + '"></label>' +
        '</div>' +
        '<div class="error wf-model-error"></div>' +
        '<div class="ed-actions"><button type="button" data-dialog-cancel>Cancel</button><button type="submit" class="primary">Save to draft</button></div>' +
      '</form>');
    var dialog = holder.firstChild;
    dialog.classList.add('wf-model-dialog');
    document.body.appendChild(dialog);
    var form = dialog.querySelector('form');
    var pick = form.querySelector('.wf-model-pick');
    var wired = false;
    var sync = function () {
      var mine = form.which.value === 'own';
      pick.hidden = !mine;
      // The model list loads once a model of its own is wanted.
      if (mine && !wired) {
        wired = true;
        leShell.wireModelPicker(form);
        // A workflow's own model is named: the picker's "(provider
        // default)" choice (Anthropic's) isn't one it can save, so it's
        // left out, and the first listed model is picked instead.
        var list = form.querySelector('select[aria-label="Model name"]');
        if (list && window.MutationObserver) new MutationObserver(function () {
          var blank = list.querySelector('option[value=""]');
          if (!blank) return;
          blank.remove();
          if (!list.value && list.options.length) { list.selectedIndex = 0; list.dispatchEvent(new Event('change')); }
        }).observe(list, { childList: true });
      }
    };
    Array.prototype.forEach.call(form.querySelectorAll('input[name="which"]'), function (r) { r.addEventListener('change', sync); });
    sync();
    form.querySelector('[data-dialog-cancel]').addEventListener('click', function () { setTimeout(function () { dialog.remove(); }, 0); });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var err = form.querySelector('.wf-model-error');
      err.textContent = '';
      var mine = form.which.value === 'own';
      var model = mine ? form.modelName.value.trim() : '';
      if (mine && !model) { err.textContent = 'Choose a model, or use the agent' + RSQ + 's.'; return; }
      var btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      btn.textContent = 'Saving' + String.fromCharCode(8230);
      var base = '/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(w.id);
      fetchJsonRetryOnce(base + '/draft', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: mine ? { provider: form.provider.value, model: model } : null }) }).then(function (r) {
        if (!r.ok) { btn.disabled = false; btn.textContent = 'Save to draft'; err.textContent = r.body.error || 'Could not save'; return; }
        dialog.close();
        dialog.remove();
        workflowTabs[w.id] = 'overview';
        loadWorkflowsSection(name);
      }).catch(function (e2) { btn.disabled = false; btn.textContent = 'Save to draft'; err.textContent = (e2 && e2.message) || 'Could not save'; });
    });
    openEditDialog(form);
  }

  // An edit form in a dialog, written in place, so its handlers find its
  // fields where they always did and a save that redraws the section takes
  // the dialog with it. titleHtml is the header (an h3, which may carry an
  // id the form's code retitles); its Cancel carries data-dialog-cancel.
  function editDialogHtml(titleHtml, leadHtml, formHtml) {
    return '<dialog class="le-dialog edit-dialog"><div class="hd">' +
      '<header class="hd-head"><div>' + titleHtml + (leadHtml || '') + '</div><button type="button" class="hd-close" aria-label="Close">&times;</button></header>' +
      '<div class="ed-body">' + formHtml + '</div></div></dialog>';
  }

  // Opens the dialog an edit form sits in. Esc, the backdrop and the close
  // button press the form's own Cancel, so the page puts itself back as
  // its Cancel always did.
  function openEditDialog(form) {
    var dialog = form && form.closest('dialog.edit-dialog');
    if (!dialog) return;
    if (!dialog.dataset.wired) {
      dialog.dataset.wired = '1';
      var cancel = dialog.querySelector('[data-dialog-cancel]');
      var byCancel = false;
      if (cancel) cancel.addEventListener('click', function () { byCancel = true; if (dialog.open) dialog.close(); });
      dialog.querySelector('.hd-close').addEventListener('click', function () { dialog.close(); });
      dialog.addEventListener('click', function (ev) { if (ev.target === dialog) dialog.close(); });
      dialog.addEventListener('close', function () {
        if (!byCancel && cancel) cancel.click();
        byCancel = false;
      });
    }
    if (!dialog.open) dialog.showModal();
  }

  // Overview: its intro, its model and limits; its workflows under them.
  function paintOverview(cfg) {
    var o = detail.querySelector('[data-tab-panel="overview"]');
    if (o) o.innerHTML = renderOverviewHtml(cfg);
  }

  function renderOverviewHtml(cfg) {
    // Only editable when cfg.model is the resolved {provider, model,
    // maxTokens} object — a custom createModelCall (the string case) has
    // no config.model at all for agent-file-admin.ts's editAgentFile to
    // find and edit; see its own doc comment for why it refuses rather
    // than guessing at that case.
    var modelSection;
    if (typeof cfg.model === 'string') {
      modelSection = '<h3>Model</h3><p class="muted">' + escapeHtml(cfg.model) + '</p>';
    } else {
      modelSection =
        '<h3>Model <button type="button" class="edit-btn" id="editModelBtn">Edit</button></h3>' +
        '<dl class="kv" id="modelDisplay">' +
          '<dt>Provider</dt><dd>' + escapeHtml(providerName(cfg.model.provider)) + '</dd>' +
          '<dt>Model</dt><dd>' + escapeHtml(cfg.model.model || '(provider default)') + '</dd>' +
          '<dt>Longest reply</dt><dd>' + escapeHtml(cfg.model.maxTokens != null ? Number(cfg.model.maxTokens).toLocaleString() + ' tokens' : 'The provider' + String.fromCharCode(8217) + 's default') + '</dd>' +
          // Unset is low for OpenAI's reasoning models (core/model-calls/openai-model-call.ts).
          '<dt>Reasoning effort</dt><dd>' + escapeHtml(cfg.model.reasoningEffort ||
            (cfg.model.provider === 'openai' && /^(gpt-[5-9]|o[0-9])/i.test(cfg.model.model || '') ? 'low (default)'
              : REASONING_PROVIDERS.indexOf(cfg.model.provider) !== -1 ? 'The model' + String.fromCharCode(8217) + 's default' : 'Not supported by this provider')) + '</dd>' +
        '</dl>' +
        editDialogHtml('<h3>Edit model</h3>', '<p>The model this agent uses, and how much it may write and think.</p>',
        '<form class="add-source" id="modelForm" style="display:none">' +
          '<label>Provider' +
            '<select name="provider">' +
              ['openai', 'anthropic', 'gemini', 'meta', 'xai', 'deepseek', 'kimi', 'glm'].map(function (p) {
                return '<option value="' + p + '"' + (p === cfg.model.provider ? ' selected' : '') + '>' + p + '</option>';
              }).join('') +
            '</select>' +
          '</label>' +
          '<label>Model name <span class="hint">(choose Other&hellip; to type a model not in the list)</span>' +
            '<input type="text" name="modelName" value="' + escapeHtml(cfg.model.model || '') + '">' +
          '</label>' +
          '<label>Max tokens <span class="hint">(blank for provider default)</span>' +
            '<input type="number" name="maxTokens" min="1" step="1" value="' + (cfg.model.maxTokens != null ? escapeHtml(cfg.model.maxTokens) : '') + '">' +
          '</label>' +
          '<label id="reasoningEffortField">Reasoning effort <span class="hint">(how much the model thinks before answering: none turns it off, unset uses the model\\\'s default, and low for OpenAI\\\'s reasoning models)</span>' +
            '<select name="reasoningEffort">' +
              ['', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map(function (v) {
                return '<option value="' + v + '"' + (v === (cfg.model.reasoningEffort || '') ? ' selected' : '') + '>' + (v || '(unset)') + '</option>';
              }).join('') +
            '</select>' +
          '</label>' +
          '<div class="error" id="modelError"></div>' +
          '<div class="ed-actions"><button type="button" id="cancelModelBtn" data-dialog-cancel>Cancel</button><button type="submit" class="primary">Save</button></div>' +
        '</form>');
    }

    // Its name and instructions, with Edit beside the name. The name is
    // what people see; the id is fixed (its folder, API address and saved
    // records all use it).
    var agentDialog = editDialogHtml('<h3>Edit agent</h3>', '<p>Its name, and what it reads on every run: who it is and the rules it always follows.</p>',
      '<form class="add-source" id="agentForm" style="display:none">' +
        '<label>Name<input type="text" name="displayName" maxlength="60" placeholder="' + escapeHtml(cfg.name) + '" value="' + escapeHtml(cfg.displayName || '') + '"></label>' +
        '<p class="hint" style="margin:0">Leave it empty to show the id, <code>' + escapeHtml(cfg.name) + '</code>, which stays the same: its API address and saved runs use it.</p>' +
        '<label>Instructions<textarea name="systemPrompt" class="ed-tall">' + escapeHtml(cfg.systemPrompt) + '</textarea></label>' +
        '<div class="error" id="agentFormError"></div>' +
        '<div class="ed-actions"><button type="button" data-dialog-cancel>Cancel</button><button type="submit" class="primary">Save</button></div>' +
      '</form>');
    var mascotTpl = document.getElementById('ovMascot');
    return '<div class="ov-hero"><div class="ov-hero-text"><div class="ov-hero-title"><h2 class="le-display">' + escapeHtml(cfg.displayName || cfg.name) + '</h2>' +
        '<button type="button" class="edit-btn" id="editAgentBtn">Edit</button></div>' +
        (cfg.systemPrompt ? '<p class="ov-hero-sub">' + escapeHtml(cfg.systemPrompt) + '</p>' : '') + '</div>' + (mascotTpl ? mascotTpl.innerHTML : '') + agentDialog + '</div>' +
      // Its model and limits side by side under its intro; its workflows
      // under them, all one column.
      '<div class="le-grid ov-settings">' +
      '<section>' + modelSection + '</section>' +
      '<section><h3>Limits <button type="button" class="edit-btn" id="editLimitsBtn">Edit</button></h3>' +
        '<dl class="kv kv-wide" id="limitsDisplay">' +
          '<dt>Model turns per run</dt><dd>' + escapeHtml(cfg.maxTurns) + ' <span class="hint">then the run stops</span></dd>' +
          '<dt>Conversation size</dt><dd>' + escapeHtml(Number(cfg.contextBudgetTokens).toLocaleString()) + ' tokens <span class="hint">older steps are summarised beyond this</span></dd>' +
          '<dt>Skill list size</dt><dd>' + escapeHtml(Number(cfg.skillIndexBudgetTokens).toLocaleString()) + ' tokens <span class="hint">for the names and descriptions of its skills</span></dd>' +
        '</dl>' +
        editDialogHtml('<h3>Edit limits</h3>', '<p>How long a run may go on, and how much of its conversation it keeps.</p>',
        '<form class="add-source" id="limitsForm" style="display:none">' +
          '<label>Model turns per run <span class="hint">(the most model calls in one chat turn or workflow run; then it stops)</span>' +
            '<input type="number" name="maxTurns" min="1" step="1" value="' + escapeHtml(cfg.maxTurns) + '">' +
          '</label>' +
          '<label>Conversation size <span class="hint">(tokens; beyond this, older steps are summarised)</span>' +
            '<input type="number" name="contextBudgetTokens" min="1" step="1" value="' + escapeHtml(cfg.contextBudgetTokens) + '">' +
          '</label>' +
          '<label>Skill list size <span class="hint">(tokens for the names and descriptions of its skills, which it always reads)</span>' +
            '<input type="number" name="skillIndexBudgetTokens" min="1" step="1" value="' + escapeHtml(cfg.skillIndexBudgetTokens) + '">' +
          '</label>' +
          '<div class="error" id="limitsError"></div>' +
          '<div class="ed-actions"><button type="button" id="cancelLimitsBtn" data-dialog-cancel>Cancel</button><button type="submit" class="primary">Save</button></div>' +
        '</form>') +
      '</section></div>';
  }

  // Wires the Instructions / Model / Limits Edit buttons rendered by
  // renderOverviewHtml above — called every time that HTML gets (re)set
  // (renderDetail, refreshOverviewPanel, refreshSkillsDependentPanels),
  // same pattern every other tab's own wireXHandlers already follows.
  // PUT /agents/:name persists via agent-file-admin.ts's editAgentFile
  // (see its own doc comment for why some agents' index.ts files can't
  // be safely edited this way at all — no editModelBtn is rendered for
  // those in the first place) and applies the change live; the response
  // is the freshly-resolved config, so this re-renders the whole
  // Overview panel from it directly instead of a second GET.
  // Advanced > Delete this agent: typing its name enables the button.
  function renderDeleteAgentHtml(cfg) {
    return '<div class="agent-delete">' +
      '<p class="muted" style="margin:0">Deletes <strong>' + escapeHtml(cfg.displayName || cfg.name) + '</strong> and everything in its folder: its instructions, workflows, skills, tools, apps, permission rules, messaging and keys. Its schedules and webhooks stop. Past runs and chats are kept. This can&#39;t be undone.</p>' +
      '<div class="agent-delete-row"><label for="deleteAgentName">Type <code>' + escapeHtml(cfg.name) + '</code> to confirm</label>' +
        '<input id="deleteAgentName" type="text" autocomplete="off" spellcheck="false">' +
        '<button type="button" class="delete-btn" id="deleteAgentBtn" disabled>Delete agent</button></div>' +
      '<p class="hint" id="deleteAgentStatus" style="margin:0"></p></div>';
  }
  // Advanced's jump bar: to one of its parts.
  detail.addEventListener('click', function (ev) {
    var jump = ev.target.closest && ev.target.closest('[data-adv-jump]');
    if (!jump) return;
    var part = detail.querySelector('#' + jump.dataset.advJump);
    if (part) part.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  function wireDeleteAgent(name) {
    var input = detail.querySelector('#deleteAgentName');
    var btn = detail.querySelector('#deleteAgentBtn');
    var status = detail.querySelector('#deleteAgentStatus');
    if (!input || !btn) return;
    input.addEventListener('input', function () { btn.disabled = input.value.trim() !== name; });
    btn.addEventListener('click', function () {
      if (input.value.trim() !== name) return;
      btn.disabled = true;
      input.disabled = true;
      status.className = 'hint';
      status.textContent = 'Deleting' + String.fromCharCode(8230);
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name), { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: name }) })
        .then(function (r) {
          if (!r.ok) throw new Error((r.body && r.body.error) || 'Could not delete it.');
          location.href = '/agents';
        })
        .catch(function (err) {
          status.className = 'hint status-error';
          status.textContent = err.message;
          input.disabled = false;
          btn.disabled = input.value.trim() !== name;
        });
    });
  }

  function wireOverviewHandlers(name) {
    // Overview's edit buttons: the agent (by its name), its model above its
    // workflows, its limits below them.
    var overviewPanel = detail;
    if (!overviewPanel) return;

    // Edit agent: its name and instructions, saved together.
    var editAgentBtn = overviewPanel.querySelector('#editAgentBtn');
    if (editAgentBtn) {
      var agentForm = overviewPanel.querySelector('#agentForm');
      var agentFormError = overviewPanel.querySelector('#agentFormError');
      editAgentBtn.addEventListener('click', function () {
        agentForm.style.display = '';
        openEditDialog(agentForm);
        agentForm.querySelector('input').select();
      });
      agentForm.querySelector('[data-dialog-cancel]').addEventListener('click', function () {
        agentForm.style.display = 'none';
        agentFormError.textContent = '';
      });
      agentForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        agentFormError.textContent = '';
        var submitBtn = agentForm.querySelector('button[type="submit"]');
        submitBtn.disabled = true;
        fetch('/agents/' + encodeURIComponent(name), {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            displayName: agentForm.querySelector('input[name="displayName"]').value,
            systemPrompt: agentForm.querySelector('textarea[name="systemPrompt"]').value,
          }),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (result) {
            if (!result.ok) throw new Error(result.body.error || 'request failed');
            currentCfg = result.body;
            paintOverview(result.body);
            fillOverviewCards(currentName);
            wireOverviewHandlers(name);
            leShell.setDisplayName(name, result.body.displayName || '');
          })
          .catch(function (err) {
            agentFormError.textContent = err.message;
            submitBtn.disabled = false;
          });
      });
    }

    var editModelBtn = overviewPanel.querySelector('#editModelBtn');
    if (editModelBtn) {
      var modelDisplay = overviewPanel.querySelector('#modelDisplay');
      var modelForm = overviewPanel.querySelector('#modelForm');
      var modelError = overviewPanel.querySelector('#modelError');

      // Only OpenAI and Anthropic models take a reasoning effort: the
      // field shows for those, and is cleared for any other provider so
      // it's never saved with one.
      var providerSelect = modelForm.querySelector('select[name="provider"]');
      var reasoningField = modelForm.querySelector('#reasoningEffortField');
      function syncReasoningField() {
        var supported = REASONING_PROVIDERS.indexOf(providerSelect.value) !== -1;
        reasoningField.style.display = supported ? '' : 'none';
        if (!supported) reasoningField.querySelector('select').value = '';
      }
      providerSelect.addEventListener('change', syncReasoningField);
      editModelBtn.addEventListener('click', function () {
        syncReasoningField();
        modelForm.style.display = '';
        openEditDialog(modelForm);
        // Only providers with a key saved can be chosen; the agent's
        // current one stays selectable either way. Then the model dropdown.
        var currentProvider = modelForm.querySelector('select[name="provider"] option[selected]');
        leShell.loadProviderKeys().then(function (keys) {
          leShell.applyProviderKeys(modelForm, keys, currentProvider && currentProvider.value);
          leShell.wireModelPicker(modelForm);
        });
      });
      overviewPanel.querySelector('#cancelModelBtn').addEventListener('click', function () {
        modelForm.style.display = 'none';
        modelDisplay.style.display = '';
        editModelBtn.style.display = '';
        modelError.textContent = '';
      });
      modelForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        modelError.textContent = '';
        var data = new FormData(modelForm);
        var submitBtn = modelForm.querySelector('button[type="submit"]');
        submitBtn.disabled = true;
        var body = { model: { provider: data.get('provider') } };
        var modelName = data.get('modelName');
        if (modelName && modelName.trim()) body.model.model = modelName;
        var maxTokens = data.get('maxTokens');
        if (maxTokens && String(maxTokens).trim()) body.model.maxTokens = parseInt(maxTokens, 10);
        var reasoningEffort = data.get('reasoningEffort');
        if (reasoningEffort) body.model.reasoningEffort = reasoningEffort;
        fetchJsonRetryOnce('/agents/' + encodeURIComponent(name), {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
          .then(function (result) {
            if (!result.ok) throw new Error(result.body.error || 'request failed');
            currentCfg = result.body;
            paintOverview(result.body);
            fillOverviewCards(currentName);
            wireOverviewHandlers(name);
          })
          .catch(function (err) {
            modelError.textContent = err.message;
            submitBtn.disabled = false;
          });
      });
    }

    var editLimitsBtn = overviewPanel.querySelector('#editLimitsBtn');
    if (editLimitsBtn) {
      var limitsDisplay = overviewPanel.querySelector('#limitsDisplay');
      var limitsForm = overviewPanel.querySelector('#limitsForm');
      var limitsError = overviewPanel.querySelector('#limitsError');

      editLimitsBtn.addEventListener('click', function () {
        limitsForm.style.display = '';
        openEditDialog(limitsForm);
      });
      overviewPanel.querySelector('#cancelLimitsBtn').addEventListener('click', function () {
        limitsForm.style.display = 'none';
        limitsDisplay.style.display = '';
        editLimitsBtn.style.display = '';
        limitsError.textContent = '';
      });
      limitsForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        limitsError.textContent = '';
        var data = new FormData(limitsForm);
        var submitBtn = limitsForm.querySelector('button[type="submit"]');
        submitBtn.disabled = true;
        var body = {
          maxTurns: Number(data.get('maxTurns')),
          contextBudgetTokens: Number(data.get('contextBudgetTokens')),
          skillIndexBudgetTokens: Number(data.get('skillIndexBudgetTokens')),
        };
        fetch('/agents/' + encodeURIComponent(name), {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (result) {
            if (!result.ok) throw new Error(result.body.error || 'request failed');
            currentCfg = result.body;
            paintOverview(result.body);
            fillOverviewCards(currentName);
            wireOverviewHandlers(name);
          })
          .catch(function (err) {
            limitsError.textContent = err.message;
            submitBtn.disabled = false;
          });
      });
    }
  }

  // ---- Overview's own Actauth section: read-only, from cfg.permissions
  // (already resolved by run-agent.ts's own loadRules — 3-segment
  // scopePattern, "when" conditions included). The dedicated Actauth tab
  // below is a *different* view: editable, and reading/writing the raw
  // 2-segment scope actauth.yml itself has, via a separately-fetched
  // GET /agents/:name/actauth — see renderActauthTabPlaceholder. Keeping
  // these two independent avoids a scope-format mismatch: round-tripping
  // cfg.permissions' own expanded 3-segment scopePattern back through an
  // edit would permanently "expand" a hand-authored 2-segment rule the
  // moment anyone touched it. ----

  function renderRules(permissions) {
    var header = '<dl class="kv">' +
      '<dt>Source</dt><dd>' + escapeHtml(permissions.source) + '</dd>' +
      '<dt>Default decision</dt><dd class="' + decisionClass(permissions.defaultDecision) + '">' + escapeHtml(permissions.defaultDecision) + '</dd>' +
      '</dl>';
    if (!permissions.rules.length) return header + '<p class="muted">No explicit rules — every tool call falls through to the default decision above.</p>';
    var rows = permissions.rules.map(function (r) {
      return '<tr>' +
        '<td><code>' + escapeHtml(r.scopePattern) + '</code></td>' +
        '<td><code>' + escapeHtml(r.tool) + '</code></td>' +
        '<td class="' + decisionClass(r.decision) + '">' + escapeHtml(r.decision) + '</td>' +
        '<td>' + (r.when ? '<pre>' + escapeHtml(JSON.stringify(r.when, null, 2)) + '</pre>' : '') + '</td>' +
        '</tr>';
    }).join('');
    return header + '<table style="margin-top:10px"><thead><tr><th>Scope</th><th>Tool</th><th>Decision</th><th>When</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  // ---- Actauth tab: editable — add/edit/delete rules and set
  // default_decision via actauth-admin.ts, working directly against the
  // file's own raw scope strings (see the comment above). Lazily loaded
  // the same way Gateway Tools is (see loadActauthTab/actauthLoadedFor):
  // not because reading it is expensive here (it's a plain file read,
  // unlike describeGatewayTools' live reconnects), just to avoid a
  // redundant fetch on every agent switch for a tab that isn't always
  // opened. ----

  function renderActauthTabPlaceholder() {
    return '<div id="pendingNote"></div>' +
      '<section id="actauthSection"><div id="actauthContent"><p class="hint">Loading&hellip;</p></div></section>';
  }

  // The Messaging tab: the decisions still waiting, where approval
  // requests and questions go, and whether the agent answers replies
  // there. Filled by loadApprovalsSection.
  function renderMessagingTabPlaceholder() {
    return '<div id="pendingContent"></div>' +
      '<div id="approvalsContent"><p class="hint">Loading&hellip;</p></div>';
  }

  // The Messaging tab's count, like the other tabs': the messaging apps
  // it's connected to (a notifier in its code, or the server's default,
  // counts as one when none is saved).
  function showMessagingCount(n) {
    if (!n) return;
    var saved = (n.connections || []).length;
    leShell.setCount('messaging', saved || (n.source === 'code' || n.source === 'default' ? 1 : 0));
  }

  // How many decisions are waiting: an amber badge beside the Messaging
  // tab's count, seen from every tab, and a line at the top of Permissions.
  function showPendingCount(n) {
    var link = detail.querySelector('.le-tab[data-tab="messaging"]');
    var badge = link && link.querySelector('.le-pending');
    if (link && n && !badge) { badge = document.createElement('span'); badge.className = 'le-pending'; link.appendChild(badge); }
    if (badge) {
      if (n) { badge.textContent = String(n); badge.title = (n === 1 ? '1 request is' : n + ' requests are') + ' waiting for a decision'; }
      else badge.remove();
    }
    var note = detail.querySelector('#pendingNote');
    if (note) {
      note.innerHTML = n
        ? '<div class="approvals-nudge">' + (n === 1 ? '1 request is' : n + ' requests are') + ' waiting for a decision. <a href="?agent=' + encodeURIComponent(currentName || '') + '&tab=messaging" data-tab="messaging">See Messaging</a></div>'
        : '';
    }
  }

  function refreshPendingCount(name) {
    fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/pending').then(function (r) {
      if (currentName === name && r.ok) showPendingCount((r.body.pending || []).length);
    });
  }

  // A decision in words, as on the homepage: Allow, Ask me (wait for a
  // person) or Never.
  var DECISION_LABELS = { allow: 'Allow', ask: 'Ask me', deny: 'Never' };

  // Three buttons for a decision; the pressed one is current. attrs
  // says what the switch sets (a rule, or the default decision).
  function decisionSwitch(current, label, attrs) {
    return '<div class="decision-switch" role="group" aria-label="' + escapeHtml(label) + '" ' + attrs + '>' +
      ['allow', 'ask', 'deny'].map(function (d) {
        return '<button type="button" data-decision="' + d + '" aria-pressed="' + (current === d ? 'true' : 'false') + '">' + DECISION_LABELS[d] + '</button>';
      }).join('') + '</div>';
  }

  // The App/Ability column: an app by its name (Stripe), an ability by
  // its package name.
  function abilityCellHtml(x) {
    if (x.app) return '<span title="' + escapeHtml(x.ability || '') + '">' + escapeHtml(x.app) + '</span>';
    return x.ability ? '<code>' + escapeHtml(x.ability) + '</code>' : '<span class="hint">The agent' + String.fromCharCode(8217) + 's own</span>';
  }

  // The Permissions tab: how many tool calls run on their own, ask first
  // or never run, and what anything else does; then every tool the agent
  // has, grouped by where it comes from, each with Allow / Ask me / Never
  // (saved at once: its rule for everyone is updated, or added). Rules in
  // full (scopes, names, adding and removing) are under it, in Permission rules.
  function renderPermissionsHtml(cfg) {
    var tools = cfg.tools || [];
    var groups = [];
    var byFrom = {};
    tools.forEach(function (t) {
      var key = t.app || t.ability || '';
      if (!byFrom[key]) { byFrom[key] = { label: abilityCellHtml(t), tools: [] }; groups.push(key); }
      byFrom[key].tools.push(t);
    });
    var row = function (t) {
      var decision = t.editable
        ? decisionSwitch(t.decision, 'Decision for ' + t.tool, 'data-tool="' + escapeHtml(t.tool) + '"')
        : '<span class="le-pill ' + escapeHtml(t.decision) + '">' + escapeHtml(DECISION_LABELS[t.decision] || t.decision) + '</span>';
      var note = t.isDefault ? 'No rule: uses Anything else' : t.scopeNote;
      return '<div class="pm-row" data-tool-name="' + escapeHtml(String(t.tool).toLowerCase()) + '">' +
        '<div class="pm-name"><code>' + escapeHtml(t.tool) + '</code>' + (note ? '<span class="pm-note">' + escapeHtml(note) + '</span>' : '') + '</div>' +
        decision + '</div>';
    };
    var stat = function (d, label) {
      return '<div class="pm-stat pm-' + d + '"><span class="pm-stat-k">' + label + '</span><span class="pm-stat-v" data-pm-count="' + d + '">0</span></div>';
    };
    return '<p class="muted pm-intro">Decide which tool calls run on their own, which wait for you to approve, and which never run. A change is saved at once.</p>' +
      '<div class="le-grid pm-stats">' + stat('allow', 'Run on their own') + stat('ask', 'Ask you first') + stat('deny', 'Never run') +
        '<div class="pm-stat pm-default"><span class="pm-stat-k">Anything else</span>' +
          decisionSwitch(cfg.defaultDecision, 'Decision when no rule matches', 'id="defaultDecisionSwitch"') +
          '<span class="pm-note">A tool with no rule, and any call no rule covers.</span>' +
          '<p class="error" id="defaultDecisionError" style="margin:0"></p></div></div>' +
      '<div class="pm-head"><h3>Tools (' + tools.length + ')</h3>' +
        (tools.length > 8 ? '<label class="le-search pm-search"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input type="search" id="pmFilter" placeholder="Find a tool" aria-label="Find a tool"></label>' : '') + '</div>' +
      (tools.length
        ? groups.map(function (k) {
            var g = byFrom[k];
            return '<section class="pm-group"><div class="pm-group-k">' + g.label + '<span class="pm-group-n">' + g.tools.length + '</span></div>' +
              '<div class="pm-list">' + g.tools.map(row).join('') + '</div></section>';
          }).join('') + '<p class="pm-none" id="pmNone" hidden>No tool matches.</p>'
        : '<div class="ab-empty">This agent has no tools yet. Add an app or ability on its <a href="?tab=abilities" data-tab="abilities">Apps</a> tab.</div>') +
      '<p class="error" id="toolsDecisionError" style="margin:6px 0 0"></p>';
  }

  // The counts at the top of Permissions, from the switches as they are.
  function countPermissions(perm) {
    var counts = { allow: 0, ask: 0, deny: 0 };
    perm.querySelectorAll('.decision-switch[data-tool] [aria-pressed="true"], .pm-row > .le-pill').forEach(function (el) {
      var d = el.dataset.decision || (el.classList.contains('allow') ? 'allow' : el.classList.contains('ask') ? 'ask' : el.classList.contains('deny') ? 'deny' : '');
      if (counts[d] != null) counts[d]++;
    });
    Object.keys(counts).forEach(function (d) {
      var el = perm.querySelector('[data-pm-count="' + d + '"]');
      if (el) el.textContent = String(counts[d]);
    });
  }
  function wirePermissionsView(perm) {
    countPermissions(perm);
    perm.addEventListener('click', function (ev) {
      if (ev.target.closest && ev.target.closest('.decision-switch')) setTimeout(function () { countPermissions(perm); }, 0);
    });
    var filter = perm.querySelector('#pmFilter');
    if (!filter) return;
    filter.addEventListener('input', function () {
      var q = filter.value.trim().toLowerCase();
      var shown = 0;
      perm.querySelectorAll('.pm-group').forEach(function (g) {
        var any = 0;
        g.querySelectorAll('.pm-row').forEach(function (r) { var hit = !q || r.dataset.toolName.indexOf(q) !== -1; r.hidden = !hit; if (hit) any++; });
        g.hidden = !any;
        shown += any;
      });
      perm.querySelector('#pmNone').hidden = shown > 0;
    });
  }

  // Under Permission rules' switches: Add a rule, for one tenant or
  // environment or a group of tools (the switches set the rest).
  function renderRulesEditorHtml(cfg) {
    return '<p class="error" id="rulesError" style="margin:6px 0 0"></p>' +
      '<div style="margin-top:16px"><button type="button" class="open-rule-form">Add a rule</button></div>' +
      editDialogHtml('<h3 id="ruleFormHeading">Add a rule</h3>', '<p>The first rule that matches a call decides it.</p>',
        '<form class="add-source" id="ruleForm">' +
          '<label>Name' +
            '<input name="name" id="ruleNameInput" required placeholder="my-rule-name">' +
          '</label>' +
          '<label>Who <span class="hint">(tenant/environment, e.g. "default/production" or "*/*" for everyone)</span>' +
            '<input name="scope" id="ruleScopeInput" required placeholder="default/production">' +
          '</label>' +
          '<label>Tool' +
            '<input name="tool" id="ruleToolInput" required placeholder="write_file">' +
          '</label>' +
          '<label>Decision' +
            '<select name="decision" id="ruleDecisionInput">' +
              '<option value="allow">Allow</option>' +
              '<option value="ask" selected>Ask me</option>' +
              '<option value="deny">Never</option>' +
            '</select>' +
          '</label>' +
          '<div id="ruleFormError" class="error"></div>' +
          '<div class="ed-actions"><button type="button" id="ruleCancelBtn" data-dialog-cancel style="display:none">Cancel</button><button type="submit" id="ruleSubmitBtn" class="primary">Add</button></div>' +
        '</form>') + '</section>';
  }

  // ---- Messaging tab: the decisions still waiting (GET .../pending),
  // where "ask" decisions go when nobody is in Chat, and whether the
  // agent answers replies there (web/notifier-admin.ts behind
  // GET/PUT/DELETE .../notifier), plus recent deliveries. Reloaded every
  // time the tab opens, so the waiting list is current. ----

  var lastNotifier = null;
  var NOTIFIER_EVENTS = [
    ['approval', 'Approvals'], ['question', 'Questions'], ['run_finish', 'Run finished'], ['run_start', 'Run started']
  ];

  function approvalsContentEl() {
    return detail.querySelector('#approvalsContent');
  }

  function renderPendingTable(pending) {
    if (!pending.length) return '<p class="hint">Nothing is waiting for a decision.</p>';
    return '<div class="le-table-wrap"><table><thead><tr><th>Waiting</th><th>Details</th><th>Session</th><th></th></tr></thead><tbody>' +
      pending.map(function (p) {
        var details = p.kind === 'question'
          ? escapeHtml((p.args && p.args.question) || p.reason)
          : '<code>' + escapeHtml(p.tool) + '</code> <span class="hint">' + escapeHtml(JSON.stringify(p.args)) + '</span>';
        var actions = p.kind === 'question'
          ? '<form class="pending-answer" data-id="' + escapeHtml(p.pendingId) + '" style="display:flex;gap:6px"><input name="answer" placeholder="Answer" required style="min-width:0"><button type="submit">Answer</button></form>'
          : '<div style="display:flex;gap:6px"><button type="button" class="primary pending-decide" data-id="' + escapeHtml(p.pendingId) + '" data-decision="approve">Approve</button>' +
            '<button type="button" class="pending-decide" data-id="' + escapeHtml(p.pendingId) + '" data-decision="deny">Deny</button></div>';
        if (p.decidePath) {
          actions += '<button type="button" class="pending-copy" data-path="' + escapeHtml(p.decidePath) + '" title="A link anyone can open to decide, no login needed" style="margin-top:6px">Copy link</button>';
        }
        return '<tr><td><span class="le-pill ' + (p.kind === 'question' ? 'accent' : 'ask') + '">' + (p.kind === 'question' ? 'question' : 'approval') + '</span>' +
          (p.createdAt ? '<div class="hint">' + escapeHtml(new Date(p.createdAt).toLocaleString()) + '</div>' : '') + '</td>' +
          '<td>' + details + '</td><td><code>' + escapeHtml(p.sessionId) + '</code></td><td>' + actions + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  // The Messaging tab lists one section per app; each is set up and
  // saved on its own. A webhook always sends once set up; of the
  // messaging apps, only the primary one does.
  var CHANNEL_TITLES = { webhook: 'Webhook', telegram: 'Telegram', slack: 'Slack', lark: 'Lark / Feishu', email: 'Email' };
  // Each app's icon (web/messaging-icons.ts).
  var CHANNEL_ICONS = ${JSON.stringify(MESSAGING_ICONS)};
  var CHANNEL_BLURBS = {
    webhook: 'Your own app receives each request as a signed POST.',
    telegram: 'A Telegram bot posts requests to a group, channel or person.',
    slack: 'A Slack app posts requests to a channel, with buttons and replies in threads.',
    lark: 'A Lark or Feishu app posts requests to a chat.',
    email: 'Requests are emailed through Resend, SendGrid or Postmark.'
  };

  function connectionFor(n, channel) {
    var list = n.connections || [];
    for (var i = 0; i < list.length; i++) if (list[i].channel === channel) return list[i];
    return null;
  }

  function renderNotifierStatus(n) {
    if (n.source === 'code') return 'Set in this agent&#39;s <code>index.ts</code> (<code>httpNotifier</code>, ' + escapeHtml(n.channel) + '). Edit it there; code always wins over the connections below.';
    var rule = ' A webhook always sends once set up; of Telegram, Slack, Lark and email, only the primary one does.';
    var active = n.active || [];
    var sending = active.filter(function (a) { return !a.missingSecret; }).map(function (a) {
      return a.channel === 'webhook' ? 'your <strong>webhook</strong>' : '<strong>' + escapeHtml(CHANNEL_TITLES[a.channel] || a.channel) + '</strong> (primary)';
    });
    var waiting = active.filter(function (a) { return a.missingSecret; }).map(function (a) {
      return escapeHtml(CHANNEL_TITLES[a.channel] || a.channel) + ' is waiting for its secret (<code>' + escapeHtml(a.missingSecret) + '</code>)';
    });
    var appsSaved = (n.connections || []).some(function (c) { return c.channel !== 'webhook'; });
    var noPrimary = appsSaved && !n.primary ? ' No messaging app is primary: make one primary below.' : '';
    var html = sending.length ? 'Sending to ' + sending.join(' and ') + '.' : '';
    if (waiting.length) html += (html ? ' ' : '') + waiting.join('; ') + '.';
    if (html) return html + noPrimary + rule;
    var fallback = n.source === 'default' ? ' Until then the project-wide default webhook (<code>LOOPENGINE_DEFAULT_WEBHOOK_URL</code>, ' + escapeHtml(n.defaultWebhookUrl) + ') is used.' : ' Until then nobody is notified.';
    if (appsSaved) return '<strong>Nothing is sending.</strong>' + noPrimary + fallback + rule;
    return '<strong>Nowhere yet.</strong> Set up an app below; the first messaging app you save becomes primary.' + fallback + rule;
  }

  // The setup dialog's pieces. A field: its name, the control and at most
  // one short line of help.
  function msgField(label, control, hint) {
    return '<label class="msg-field"><span class="msg-field-k">' + label + '</span>' + control + (hint ? '<span class="msg-field-hint">' + hint + '</span>' : '') + '</label>';
  }
  // A switch-like checkbox row: what it does, and one line on it.
  function msgCheck(attrs, title, hint) {
    return '<label class="msg-check"><input type="checkbox"' + attrs + '><span><span class="msg-check-k">' + title + '</span>' + (hint ? '<span class="msg-field-hint">' + hint + '</span>' : '') + '</span></label>';
  }

  // Slack and Telegram: whether replies to a request are answered. On
  // unless turned off; locked on LoopEngine Cloud's free plan.
  function renderConversationsField(n, f, app) {
    var free = n.plan === 'free';
    var on = !free && f.conversations !== false;
    return msgCheck(' name="conversations" id="' + app + 'Conversations"' + (on ? ' checked' : '') + (free ? ' disabled' : ''),
      'Answer replies' + (free ? ' <span class="le-pill accent">Pro</span>' : ''),
      free ? 'Needs LoopEngine Pro. Approve and Deny buttons work on every plan.'
        : app === 'telegram' ? 'People reply to a request to ask about it; approvers can decide that way.' : 'People ask about a request in its thread; approvers can decide there.');
  }

  // Slack and Telegram: whether a DM to the bot, or a mention of it,
  // runs the agent. Off unless turned on; locked on the free plan.
  function renderJobsField(n, f, app) {
    var free = n.plan === 'free';
    var on = !free && f.jobs === true;
    return msgCheck(' name="jobs" id="' + app + 'Jobs"' + (on ? ' checked' : '') + (free ? ' disabled' : ''),
      'Start runs from messages' + (free ? ' <span class="le-pill accent">Pro</span>' : ''),
      free ? 'Needs LoopEngine Pro.' : 'A direct message or @mention runs the agent on it. Once approvers are listed, only they can.');
  }

  // A secret's state at a glance: a pill by the field's name, and a
  // placeholder saying whether typing replaces a saved one. Its value is
  // never shown.
  function secretPill(isSet) {
    return isSet ? '<span class="le-pill good">Saved</span>' : '';
  }
  function secretPlaceholder(isSet, missing) {
    return isSet ? 'Saved ' + String.fromCharCode(8212) + ' type a new one only to replace it' : missing;
  }
  var SECRET_HINTS = {
    slack: 'xoxb-' + String.fromCharCode(8230),
    webhook: 'A long random string, or Generate',
    telegram: '123456:ABC' + String.fromCharCode(8230),
    lark: 'App Secret',
    email: 'API key'
  };
  function secretField(n, channel, label, hint) {
    var isSet = n.secretsSet && n.secretsSet[channel];
    return msgField(label + secretPill(isSet),
      '<span class="msg-inline"><input type="password" name="secret" autocomplete="off" placeholder="' + escapeHtml(secretPlaceholder(isSet, SECRET_HINTS[channel] || '')) + '">' +
      (channel === 'webhook' ? '<button type="button" class="notifier-generate">Generate</button>' : '') + '</span>', hint);
  }
  // First-time steps, folded away once the app is set up.
  function msgSteps(open, title, items, extra) {
    return '<details class="msg-steps"' + (open ? ' open' : '') + '><summary>' + title + '</summary><ol>' +
      items.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ol>' + (extra || '') + '</details>';
  }

  // The settings only this app has: what to fill in to connect it
  // (connect), what it can do (options) and the fine print (advanced).
  function renderChannelFields(n, channel, f) {
    var input = function (name, placeholder, value, type) {
      return '<input' + (type ? ' type="' + type + '"' : '') + ' name="' + name + '" placeholder="' + placeholder + '" value="' + escapeHtml(value || '') + '">';
    };
    if (channel === 'webhook') {
      return {
        connect: msgField('Webhook URL', input('url', 'https://your-app.example.com/hooks/loopengine', f.url, 'url'), 'Each request is POSTed here.') +
          secretField(n, 'webhook', 'Signing secret', 'Your app checks it to know a request is real.'),
        options: '',
        advanced: '<p>Your app checks the <code>X-Actauth-Signature</code> header (HMAC-SHA256 of the body with the signing secret). Each payload carries a <code>decideUrl</code> it can forward to a person, or it can decide itself by sending <code>{"decision":"approve"}</code> or <code>{"decision":"deny"}</code> to <code>resolveUrl</code>.</p>'
      };
    }
    if (channel === 'telegram') {
      var hooked = n.telegram && n.telegram.webhookSet;
      var tokenSet = n.secretsSet && n.secretsSet.telegram;
      return {
        connect: msgSteps(!tokenSet, 'First time? Create the bot', [
            'Message <a href="https://t.me/BotFather" target="_blank" rel="noopener">@BotFather</a>, send /newbot and copy the token it gives you.',
            'Add the bot to the group or channel for requests, or start a chat with it.',
            'Send a message there, open api.telegram.org/bot&lt;token&gt;/getUpdates and copy <code>chat.id</code>.'
          ]) +
          secretField(n, 'telegram', 'Bot token', 'From @BotFather.') +
          msgField('Chat ID', input('chatId', '-1001234567890 or @channelname', f.chatId), '') +
          '<div class="msg-field"><span class="msg-field-k">Buttons and replies' + (hooked ? '<span class="le-pill good">On</span>' : '') + '</span>' +
            '<span class="msg-field-hint">' + (hooked ? 'Requests have Approve and Deny buttons, and replies reach the agent.' : 'Connect the bot (after saving its token) to add Approve and Deny buttons.') + '</span>' +
            '<span class="msg-inline msg-inline-start"><button type="button" id="telegramWebhookSet"' + (tokenSet ? '' : ' disabled') + '>' + (hooked ? 'Connect again' : 'Connect the bot') + '</button>' +
            (hooked ? '<button type="button" id="telegramWebhookCheck">Check</button>' : '') + '</span>' +
            '<span class="msg-field-hint" id="telegramWebhookResult"></span></div>',
        options: renderConversationsField(n, f, 'telegram') + renderJobsField(n, f, 'telegram'),
        advanced: '<p>In a group the bot only sees mentions when it&#39;s an admin or its privacy mode is off (@BotFather, /setprivacy); replies to its own messages always reach it.</p>'
      };
    }
    if (channel === 'slack') {
      var tokenSaved = n.secretsSet && n.secretsSet.slack;
      var signing = n.slack && n.slack.signingSecretSet;
      return {
        connect: msgSteps(!tokenSaved, 'First time? Create the Slack app', [
            'Open <a href="https://api.slack.com/apps?new_app=1" target="_blank" rel="noopener">Slack apps</a>, choose Create New App, then From a manifest.',
            'Paste the manifest (Copy manifest below), create the app and Install to Workspace.',
            'Copy the Bot User OAuth Token (xoxb-) into Bot token below.'
          ], '<textarea id="slackManifest" readonly rows="6" hidden></textarea><button type="button" id="slackManifestCopy">Copy manifest</button>') +
          secretField(n, 'slack', 'Bot token', 'From OAuth &amp; Permissions.') +
          '<div class="msg-field"><span class="msg-field-k">Channel</span>' +
            '<span class="msg-inline"><select id="slackChannelSelect"><option value="">' + (f.channelId ? 'Saved: ' + escapeHtml(f.channelId) : 'Load channels to pick one') + '</option></select>' +
            '<button type="button" id="slackLoadChannels">Load channels</button></span>' +
            '<span class="msg-inline msg-or"><span class="msg-field-hint">or its ID</span>' + input('channelId', 'C0123ABC456', f.channelId) + '</span>' +
            '<span class="msg-field-hint">For a private channel, /invite the bot there first.</span></div>' +
          msgField('Signing secret' + secretPill(signing),
            '<input type="password" name="signingSecret" autocomplete="off" placeholder="' + escapeHtml(secretPlaceholder(signing, 'From Basic Information')) + '">',
            'Turns on buttons and replies in Slack. Without it, messages carry a link to decide.'),
        options: renderConversationsField(n, f, 'slack') + renderJobsField(n, f, 'slack'),
        advanced: '<p>Buttons send their clicks to <code id="slackInteractivityUrl"></code> (the manifest already points there).</p><p id="slackEventsNote"></p>'
      };
    }
    if (channel === 'lark') {
      return {
        connect: msgField('App ID', input('appId', 'cli_' + String.fromCharCode(8230), f.appId), '') +
          msgField('Chat ID', input('chatId', 'oc_' + String.fromCharCode(8230), f.chatId), '') +
          secretField(n, 'lark', 'App secret', 'From the Lark developer console.'),
        options: '',
        advanced: ''
      };
    }
    return {
      connect: msgField('Send to', input('emailTo', 'ops@example.com, lead@example.com', f.to), 'Separate several addresses with commas.') +
        msgField('Sent from', input('emailFrom', 'LoopEngine &lt;approvals@example.com&gt;', f.from), 'Your email provider must allow this address.') +
        msgField('Email provider', '<select name="emailProvider">' +
          [['resend', 'Resend'], ['sendgrid', 'SendGrid'], ['postmark', 'Postmark']].map(function (p) { return '<option value="' + p[0] + '"' + (f.provider === p[0] ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') +
          '</select>', '') +
        secretField(n, 'email', 'API key', ''),
      options: '',
      advanced: ''
    };
  }

  // A messaging app's dialog says whether it's the primary one, or offers
  // to make it primary on Save (ticked already when none is). The webhook
  // has neither: it always sends.
  function renderPrimaryField(n, channel, saved, isPrimary) {
    if (channel === 'webhook') return '<p class="msg-field-hint" style="margin:0">A webhook always sends once saved, alongside the primary messaging app.</p>';
    if (isPrimary) return '<p class="msg-field-hint" style="margin:0"><span class="le-pill accent">Primary</span> Requests are sent here. To switch, make another app primary.</p>';
    return msgCheck(' name="makePrimary"' + (n.primary ? '' : ' checked'), 'Make this the primary app',
      n.primary ? 'Only the primary app sends; now that&#39;s ' + escapeHtml(CHANNEL_TITLES[n.primary] || n.primary) + '.' : 'No app is primary yet, so this one will be.');
  }

  // Which bot each saved app connects as (@username on Telegram, the bot
  // and its workspace on Slack), next to the app's name once the apps
  // answer, so a slow one doesn't hold up the tab.
  function showMessagingIdentities(name, content) {
    fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/notifier/identities').then(function (r) {
      if (currentName !== name || !r.ok) return;
      var label = {
        telegram: r.body.telegram && '@' + r.body.telegram.username,
        slack: r.body.slack && r.body.slack.bot + (r.body.slack.team ? ' in ' + r.body.slack.team : ''),
      };
      Object.keys(label).forEach(function (channel) {
        var title = label[channel] && content.querySelector('.msg-card[data-channel="' + channel + '"] .msg-conn-title');
        if (!title || title.querySelector('.msg-conn-bot')) return;
        title.insertAdjacentHTML('beforeend', '<span class="msg-conn-bot">' + escapeHtml(label[channel]) + '</span>');
      });
    }).catch(function () { /* the tab works without the names */ });
  }

  // One app: its card in the grid (part 'card'), or its settings dialog.
  function renderConnectionSection(n, channel, part) {
    var saved = connectionFor(n, channel);
    var f = saved || { channel: channel, events: ['approval', 'question'] };
    var isPrimary = n.primary === channel;
    var isWebhook = channel === 'webhook';
    var secretSet = n.secretsSet && n.secretsSet[channel];
    var pills = isPrimary ? '<span class="sched-chip strong">Primary</span>' : isWebhook && saved ? '<span class="sched-chip strong">Always on</span>' : '';
    pills += saved ? (secretSet ? '<span class="sched-chip">Saved</span>' : '<span class="sched-chip warn">Secret not set</span>') : '<span class="sched-chip">Not set up</span>';
    var events = f.events || [];
    function eventBox(e) {
      return '<label><input type="checkbox" name="events" value="' + e[0] + '"' + (events.indexOf(e[0]) !== -1 ? ' checked' : '') + '> ' + e[1] + '</label>';
    }
    var locked = n.canSave === false;
    // Every dialog starts closed; loadApprovalsSection reopens the one
    // that was open before a save redrew the tab.
    var inUse = isPrimary || (isWebhook && saved);
    if (part === 'card') {
      return '<div class="msg-card' + (inUse ? ' is-primary' : '') + '" data-channel="' + channel + '">' +
        '<div class="sched-card-head"><span class="sched-icon">' + (CHANNEL_ICONS[channel] || '') + '</span>' +
          '<span class="sched-card-text"><span class="sched-card-title msg-conn-title">' + escapeHtml(CHANNEL_TITLES[channel] || channel) + '</span>' +
          '<span class="sched-card-desc">' + escapeHtml(CHANNEL_BLURBS[channel] || '') + '</span></span></div>' +
        '<div class="msg-card-foot"><span class="sched-chips">' + pills + '</span>' +
          '<button type="button" class="msg-open" data-channel="' + channel + '">' + (saved ? 'Settings' : 'Set up') + '</button></div>' +
      '</div>';
    }
    var fields = renderChannelFields(n, channel, f);
    var title = escapeHtml(CHANNEL_TITLES[channel] || channel);
    var moreEvents = events.indexOf('run_finish') !== -1 || events.indexOf('run_start') !== -1;
    var approvers = channel === 'slack' || channel === 'telegram' ? renderApproversHtml(n, channel) : '';
    return '<dialog class="msg-dialog" data-channel="' + channel + '" aria-label="' + title + '">' +
      '<div class="sched-dlg-head"><h2>' + (CHANNEL_ICONS[channel] || '') + title + '</h2>' +
        '<button type="button" class="msg-close">' + (saved ? 'Close' : 'Cancel') + '</button>' +
        '<button type="submit" class="primary" form="msgForm-' + channel + '"' + (locked ? ' disabled' : '') + '>Save</button></div>' +
      '<div class="msg-dlg-body">' +
      '<form class="notifier-form msg-form" id="msgForm-' + channel + '" data-channel="' + channel + '">' +
        '<div class="msg-col">' +
          '<div class="msg-sec"><span class="msg-sec-k">Connect</span>' + fields.connect + '</div>' +
        '</div>' +
        '<div class="msg-col">' +
          '<div class="msg-sec"><span class="msg-sec-k">Send</span>' +
            '<div class="msg-events">' + NOTIFIER_EVENTS.slice(0, moreEvents ? 4 : 2).map(eventBox).join('') + '</div>' +
            (moreEvents ? '' : '<details class="msg-more"><summary>More events</summary><div class="msg-events">' + NOTIFIER_EVENTS.slice(2).map(eventBox).join('') + '</div>' +
              '<span class="msg-field-hint">Run finished tells your app the agent&#39;s final reply.</span></details>') +
            renderPrimaryField(n, channel, saved, isPrimary) + '</div>' +
          (fields.options ? '<div class="msg-sec">' + fields.options + '</div>' : '') +
          '<details class="msg-sec msg-adv"><summary>Advanced</summary>' +
            msgField('Link address', '<input type="url" name="publicUrl" class="notifier-public-url" value="' + escapeHtml(n.publicUrl || f.publicUrl || location.origin) + '"' + (n.publicUrl ? ' disabled title="Set by LOOPENGINE_PUBLIC_URL"' : '') + '>',
              'Messages link here so people can decide without logging in; use an address they can reach.') +
            '<div class="msg-fine">' + fields.advanced + '<p>The secret is stored in this agent&#39;s env as <code>' + escapeHtml(n.secretVars[channel]) + '</code>.</p></div>' +
          '</details>' +
        '</div>' +
        '<div class="msg-dlg-foot"><span class="notifier-result"></span>' +
          (saved ? '<span class="msg-inline msg-inline-start"><button type="button" class="notifier-test">Send test</button>' +
            '<button type="button" class="delete-btn notifier-remove"' + (locked ? ' disabled' : '') + '>Remove</button></span>' : '') + '</div>' +
      '</form>' +
      approvers +
      '</div></dialog>';
  }

  function renderConnectionsHtml(n) {
    var channels = n.channels || ['slack', 'telegram', 'lark', 'email', 'webhook'];
    return (n.canSave === false ? leShell.adminNote('Saving needs <code>LOOPENGINE_ADMIN_AUTH</code> set on the server, because this stores a secret. Add <code>LOOPENGINE_ADMIN_AUTH=user:pass</code> to <code>.env</code> and restart.') : '') +
      '<div class="le-grid msg-cards">' + channels.map(function (c) { return renderConnectionSection(n, c, 'card'); }).join('') + (channels.length % 2 ? '<div class="msg-card" aria-hidden="true"></div>' : '') + '</div>' +
      channels.map(function (c) { return renderConnectionSection(n, c, 'dialog'); }).join('');
  }

  function renderDeliveries(list) {
    if (!list.length) return '<p class="hint">No deliveries since the server started.</p>';
    return '<div class="le-table-wrap"><table><thead><tr><th>When</th><th>What</th><th>Attempt</th><th>Result</th></tr></thead><tbody>' +
      list.slice(0, 15).map(function (d) {
        return '<tr><td>' + escapeHtml(new Date(d.at).toLocaleTimeString()) + '</td><td>' + escapeHtml(d.kind) + '</td><td>' + d.attempt + '</td>' +
          '<td>' + (d.ok ? '<span class="le-pill good">' + (d.status || 'ok') + '</span>' : '<span class="le-pill bad">' + escapeHtml(d.error || 'failed') + '</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  // Tools that can stop for approval: a rule that asks, or "ask" as the
  // decision when no rule matches.
  function askingTools() {
    var perms = currentCfg && currentCfg.permissions;
    if (!perms) return [];
    var tools = [];
    perms.rules.forEach(function (r) { if (r.decision === 'ask' && tools.indexOf(r.tool) === -1) tools.push(r.tool); });
    if (perms.defaultDecision === 'ask') tools.push('any tool without a rule');
    return tools;
  }

  // The top of the tab: a nudge when approvals over HTTP would reach
  // nobody, and whatever is waiting right now.
  function renderPendingHtml(pending, n) {
    var html = '';
    var tools = askingTools();
    if (tools.length && n && n.source === 'none') {
      html += '<div class="approvals-nudge"><strong>Approval requests aren&#39;t sent anywhere yet.</strong> ' +
        escapeHtml(tools.slice(0, 3).join(', ')) + (tools.length > 3 ? ' and more' : '') + ' can stop for approval, but when an app calls this agent over HTTP nobody is notified. ' +
        'Choose where they go below.</div>';
    }
    if (pending.length) html += '<section><h3>Waiting for a decision (' + pending.length + ')</h3>' + renderPendingTable(pending) + '</section>';
    return html;
  }

  // Slack and Telegram: the people who can decide by replying to a
  // request, whose button clicks count once any are listed, and who can
  // give the agent jobs. Shown once that app's connection is saved.
  function renderApproversHtml(n, app) {
    var conn = connectionFor(n, app);
    if (n.source === 'code' || !conn) return '';
    var title = CHANNEL_TITLES[app];
    var approvers = conn.approvers || [];
    var rows = approvers.map(function (a) {
      return '<tr><td>' + escapeHtml(a.name || a.user) + '</td><td><code>' + escapeHtml(a.user) + '</code></td>' +
        '<td><button type="button" class="delete-btn approver-remove" data-user="' + escapeHtml(a.user) + '"' + (n.canSave === false ? ' disabled' : '') + '>Remove</button></td></tr>';
    }).join('');
    var where = app === 'telegram' ? 'by replying to it' : 'by replying in its thread';
    return '<details class="approvers-section msg-approvers" data-app="' + app + '"><summary><span class="msg-sec-k">Approvers' + (approvers.length ? ' (' + approvers.length + ')' : '') + '</span>' +
        '<span class="msg-field-hint">People who can decide a request ' + where + ', like &ldquo;yes, go ahead&rdquo; or &ldquo;make it $40&rdquo;. Once anyone is listed, only they can use the buttons and start runs.</span></summary>' +
      (n.primary !== app ? '<p class="msg-field-hint">' + title + ' isn&#39;t primary, so requests aren&#39;t sent there until it is.</p>' : '') +
      (approvers.length
        ? '<div class="le-table-wrap"><table><thead><tr><th>Name</th><th>' + title + ' ID</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<p class="msg-field-hint">No approvers yet: anyone can use the buttons, and deciding by reply is off.</p>') +
      (n.canSave === false
        ? leShell.adminNote('Changing approvers needs <code>LOOPENGINE_ADMIN_AUTH</code> set on the server.')
        : '<p style="margin:10px 0 0"><button type="button" class="approvers-load">' + (app === 'telegram' ? 'Add people who messaged the bot' : 'Add people from the channel') + '</button></p>' +
          (app === 'telegram' ? '<p class="msg-field-hint" style="margin:8px 0 6px">People show up once they&#39;ve written to the bot. Or add someone by their user id:</p>' +
            '<span class="msg-inline"><input class="approver-manual-id" placeholder="User id, like 123456789"><input class="approver-manual-name" placeholder="Name"><button type="button" class="approver-manual-add">Add</button></span>' : '') +
          '<div class="approvers-picker"></div>') +
      '<div class="msg-field-hint approvers-result"></div></details>';
  }

  function wireApproversHandlers(name, n) {
    var sections = detail.querySelectorAll('.approvers-section');
    for (var s = 0; s < sections.length; s++) wireApproversSection(name, n, sections[s]);
  }

  function wireApproversSection(name, n, section) {
    var app = section.dataset.app;
    var result = section.querySelector('.approvers-result');
    var conn = connectionFor(n, app);
    var current = (conn && conn.approvers) || [];
    function save(list, message) {
      result.textContent = 'Saving' + String.fromCharCode(8230);
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/notifier/approvers', {
        method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app: app, approvers: list }),
      }).then(function (r) {
        if (!r.ok) { result.textContent = r.body.error || 'Could not save'; return; }
        loadApprovalsSection(name, message);
      });
    }
    var removes = section.querySelectorAll('.approver-remove');
    for (var i = 0; i < removes.length; i++) {
      removes[i].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        if (btn.dataset.confirming !== '1') { btn.dataset.confirming = '1'; btn.textContent = 'Click again to remove'; return; }
        save(current.filter(function (a) { return a.user !== btn.dataset.user; }), CHANNEL_TITLES[app] + ' approver removed.');
      });
    }
    var manualAdd = section.querySelector('.approver-manual-add');
    if (manualAdd) {
      manualAdd.addEventListener('click', function () {
        var id = section.querySelector('.approver-manual-id').value.trim();
        var who = section.querySelector('.approver-manual-name').value.trim();
        if (!/^[0-9]{1,20}$/.test(id)) { result.textContent = 'A Telegram user id is a number, like 123456789.'; return; }
        if (current.some(function (a) { return a.user === id; })) { result.textContent = 'They are already an approver.'; return; }
        save(current.concat([who ? { user: id, name: who } : { user: id }]), 'Added 1 ' + CHANNEL_TITLES[app] + ' approver.');
      });
    }
    var load = section.querySelector('.approvers-load');
    if (!load) return;
    load.addEventListener('click', function () {
      load.disabled = true;
      result.textContent = 'Loading people' + String.fromCharCode(8230);
      var path = app === 'telegram' ? '/notifier/telegram-people' : '/notifier/slack-members';
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + path).then(function (r) {
        load.disabled = false;
        if (!r.ok) { result.textContent = r.body.error || 'Could not load people'; return; }
        var taken = current.map(function (a) { return a.user; });
        var people = (r.body.members || r.body.people || []).filter(function (m) { return taken.indexOf(m.id) === -1; });
        result.textContent = '';
        var picker = section.querySelector('.approvers-picker');
        if (!people.length) {
          picker.innerHTML = '<p class="hint">' + (app === 'telegram' ? (taken.length ? 'Everyone who has written to the bot is already an approver.' : 'Nobody has written to the bot yet. Send it a message, then try again.') : 'Everyone in the channel is already an approver.') + '</p>';
          return;
        }
        picker.innerHTML = '<div class="tool-picker" style="max-width:560px;margin-top:8px">' + people.map(function (m) {
          var label = m.name + (m.username && m.name !== '@' + m.username ? ' (@' + m.username + ')' : '');
          return '<label class="tool-picker-item" style="justify-content:flex-start"><input type="checkbox" value="' + escapeHtml(m.id) + '" data-name="' + escapeHtml(m.name) + '"> ' + escapeHtml(label) + ' <span class="hint">' + escapeHtml(m.id) + '</span></label>';
        }).join('') + '</div><p style="margin:8px 0 0"><button type="button" class="primary approvers-add">Add selected</button></p>';
        picker.querySelector('.approvers-add').addEventListener('click', function () {
          var picked = picker.querySelectorAll('input:checked');
          if (!picked.length) { result.textContent = 'Pick at least one person.'; return; }
          var list = current.slice();
          for (var k = 0; k < picked.length; k++) list.push({ user: picked[k].value, name: picked[k].dataset.name });
          save(list, picked.length === 1 ? 'Added 1 ' + CHANNEL_TITLES[app] + ' approver.' : 'Added ' + picked.length + ' ' + CHANNEL_TITLES[app] + ' approvers.');
        });
      });
    });
  }

  function renderApprovalsHtml(n) {
    return '<p class="muted" style="margin:0 0 20px">Connect a messaging app, so this agent can reach people when nobody is in Chat. When an app calls it over HTTP or a scheduled task runs, and a tool call needs approval or the agent asks a question, the request is sent here. In Chat it shows up in the conversation instead.</p>' +
      '<section id="approvalsSetup"><h3>Connections</h3>' +
      '<p class="muted" style="margin:0 0 20px">' + renderNotifierStatus(n) + '</p>' +
        (n.error ? '<p class="error">' + escapeHtml(n.error) + '</p>' : '') +
        (n.source === 'code' ? '' : renderConnectionsHtml(n)) + '</section>' +

      '<section><h3>Recent deliveries</h3>' + renderDeliveries(n.deliveries || []) + '</section>';
  }

  function wirePendingHandlers(name) {
    var content = detail.querySelector('#pendingContent');
    if (!content) return;
    var copyBtns = content.querySelectorAll('.pending-copy');
    for (var c = 0; c < copyBtns.length; c++) {
      copyBtns[c].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        var link = location.origin + btn.dataset.path;
        var done = function () { btn.textContent = 'Copied'; setTimeout(function () { btn.textContent = 'Copy link'; }, 1500); };
        if (navigator.clipboard) navigator.clipboard.writeText(link).then(done, function () { window.prompt('Copy this link', link); });
        else window.prompt('Copy this link', link);
      });
    }
    var decideBtns = content.querySelectorAll('.pending-decide');
    for (var i = 0; i < decideBtns.length; i++) {
      decideBtns[i].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        btn.disabled = true;
        fetchJsonRetryOnce('/pending-approvals/' + encodeURIComponent(btn.dataset.id) + '/resolve', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision: btn.dataset.decision }),
        }).then(function () { loadApprovalsSection(name); });
      });
    }
    var answerForms = content.querySelectorAll('.pending-answer');
    for (var j = 0; j < answerForms.length; j++) {
      answerForms[j].addEventListener('submit', function (ev) {
        ev.preventDefault();
        var form = ev.currentTarget;
        fetchJsonRetryOnce('/pending-questions/' + encodeURIComponent(form.dataset.id) + '/answer', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ answer: new FormData(form).get('answer') }),
        }).then(function () { loadApprovalsSection(name); });
      });
    }
  }

  function wireApprovalsHandlers(name) {
    var content = approvalsContentEl();
    if (!content) return;
    var forms = content.querySelectorAll('.notifier-form');
    for (var i = 0; i < forms.length; i++) wireConnectionForm(name, forms[i]);
  }

  // One app's section: Save (with its "make primary" box), Send test and Remove act on
  // that app's connection only.
  function wireConnectionForm(name, form) {
    var channel = form.dataset.channel;
    var result = form.querySelector('.notifier-result');
    var base = '/agents/' + encodeURIComponent(name) + '/notifier';
    var generate = form.querySelector('.notifier-generate');
    if (generate) {
      generate.addEventListener('click', function () {
        var bytes = new Uint8Array(24);
        crypto.getRandomValues(bytes);
        var input = form.querySelector('input[name="secret"]');
        input.type = 'text';
        input.value = Array.prototype.map.call(bytes, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
        result.textContent = 'Copy this secret into your app before saving; it is not shown again.';
      });
    }
    if (channel === 'slack') wireSlackFields(name, form, result);
    if (channel === 'telegram') wireTelegramFields(name, form);

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var data = new FormData(form);
      var body = { channel: channel, events: data.getAll('events'), publicUrl: data.get('publicUrl') };
      if (channel === 'webhook') body.url = data.get('url');
      if (channel === 'telegram') body.chatId = data.get('chatId');
      if (channel === 'slack') body.channelId = data.get('channelId');
      if (channel === 'lark') { body.appId = data.get('appId'); body.chatId = data.get('chatId'); }
      if (channel === 'email') { body.to = data.get('emailTo'); body.from = data.get('emailFrom'); body.provider = data.get('emailProvider'); }
      if (data.get('secret')) body.secret = data.get('secret');
      if (channel === 'slack' && data.get('signingSecret')) body.signingSecret = data.get('signingSecret');
      if (channel === 'slack' || channel === 'telegram') {
        var conversationsBox = form.querySelector('#' + channel + 'Conversations');
        var jobsBox = form.querySelector('#' + channel + 'Jobs');
        var savedConn = lastNotifier && connectionFor(lastNotifier, channel);
        // A locked switch (free plan) keeps whatever was saved before.
        if (conversationsBox && !conversationsBox.disabled) body.conversations = conversationsBox.checked;
        else if (savedConn && savedConn.conversations !== undefined) body.conversations = savedConn.conversations;
        if (jobsBox && !jobsBox.disabled) body.jobs = jobsBox.checked;
        else if (savedConn && savedConn.jobs !== undefined) body.jobs = savedConn.jobs;
      }
      // Ticked "Make this the primary messaging app" (or none is primary yet,
      // which the server treats the same) makes this one primary.
      var makePrimaryBox = form.querySelector('input[name="makePrimary"]');
      if (makePrimaryBox && makePrimaryBox.checked) body.primary = true;
      var first = Boolean(makePrimaryBox && makePrimaryBox.checked) || (channel !== 'webhook' && lastNotifier && !lastNotifier.primary);
      result.textContent = 'Saving' + String.fromCharCode(8230);
      fetchJsonRetryOnce(base, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) {
        if (!r.ok) { result.textContent = r.body.error || 'Could not save'; return; }
        loadApprovalsSection(name, first ? CHANNEL_TITLES[channel] + ' saved and made primary.' : CHANNEL_TITLES[channel] + ' saved.');
      });
    });

    var testBtn = form.querySelector('.notifier-test');
    if (testBtn) {
      testBtn.addEventListener('click', function () {
        result.textContent = 'Sending' + String.fromCharCode(8230);
        fetchJsonRetryOnce(base + '/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel: channel }) }).then(function (r) {
          var t = r.body;
          result.textContent = t.ok ? 'Test delivered (' + (t.status || 'ok') + ').' : 'Test failed: ' + (t.error || 'unknown error');
        });
      });
    }

    var removeBtn = form.querySelector('.notifier-remove');
    if (removeBtn) {
      removeBtn.addEventListener('click', function () {
        if (removeBtn.dataset.confirming !== '1') {
          removeBtn.dataset.confirming = '1';
          removeBtn.textContent = lastNotifier && lastNotifier.primary === channel ? 'Click again: no messaging app will be primary' : 'Click again to remove';
          return;
        }
        fetchJsonRetryOnce(base + '?channel=' + encodeURIComponent(channel), { method: 'DELETE' }).then(function () {
          loadApprovalsSection(name, CHANNEL_TITLES[channel] + ' removed.');
        });
      });
    }
  }

  // Telegram's section: Connect the bot points its updates at this
  // server; Check connection says where they go now.
  function wireTelegramFields(name, form) {
    var out = form.querySelector('#telegramWebhookResult');
    var url = '/agents/' + encodeURIComponent(name) + '/notifier/telegram-webhook';
    var setBtn = form.querySelector('#telegramWebhookSet');
    if (setBtn) {
      setBtn.addEventListener('click', function () {
        setBtn.disabled = true;
        out.textContent = 'Connecting' + String.fromCharCode(8230);
        fetchJsonRetryOnce(url, { method: 'POST' }).then(function (r) {
          setBtn.disabled = false;
          if (!r.ok) { out.textContent = r.body.error || 'Could not connect the bot'; return; }
          loadApprovalsSection(name, 'Telegram connected' + (r.body.botUsername ? ': people can now reply to @' + r.body.botUsername + String.fromCharCode(8217) + 's requests.' : '.'));
        });
      });
    }
    var checkBtn = form.querySelector('#telegramWebhookCheck');
    if (checkBtn) {
      checkBtn.addEventListener('click', function () {
        out.textContent = 'Checking' + String.fromCharCode(8230);
        fetchJsonRetryOnce(url).then(function (r) {
          if (!r.ok) { out.textContent = r.body.error || 'Could not check'; return; }
          var b = r.body;
          // Telegram keeps its last error until a newer one, so it says when.
          var when = '';
          if (b.lastErrorAt) {
            var mins = Math.max(0, Math.round((Date.now() - Date.parse(b.lastErrorAt)) / 60000));
            when = mins < 2 ? 'just now' : mins < 120 ? mins + ' minutes ago' : mins < 2880 ? Math.round(mins / 60) + ' hours ago' : Math.round(mins / 1440) + ' days ago';
            when = ' (' + when + ', ' + new Date(b.lastErrorAt).toLocaleString() + ')';
          }
          out.textContent = (b.pointsHere ? 'Connected' + (b.botUsername ? ' (@' + b.botUsername + ')' : '') + '.' : b.url ? 'The bot sends its updates somewhere else: ' + b.url + '. Connect again to point it here.' : 'The bot isn' + String.fromCharCode(8217) + 't sending its updates anywhere. Connect again.') +
            (b.pending ? ' ' + b.pending + ' update' + (b.pending === 1 ? '' : 's') + ' waiting to be delivered.' : '') +
            (b.lastError ? ' Telegram' + String.fromCharCode(8217) + 's last delivery error' + when + ': ' + b.lastError + (b.pointsHere && !b.pending ? ' Nothing is waiting, so it' + String.fromCharCode(8217) + 's likely from before and since fixed.' : '') : '');
        });
      });
    }
  }

  // Slack's section: the manifest follows the link address; Load channels
  // fills the picker.
  function wireSlackFields(name, form, result) {
    var n0 = lastNotifier;
    var manifestEl = form.querySelector('#slackManifest');
    var linkInput = form.querySelector('.notifier-public-url');
    function refreshSlackManifest() {
      if (!manifestEl || !n0 || !n0.slack) return;
      var url = (linkInput.value || location.origin).replace(/[/]+$/, '') + n0.slack.interactivityPath;
      // Slack checks an events URL when the app is created, which a
      // local address can't answer, so thread replies are left out there.
      var manifest = JSON.parse(JSON.stringify(n0.slack.manifestTemplate));
      var host = url.split('//')[1] || '';
      var local = host.indexOf('localhost') === 0 || host.indexOf('127.0.0.1') === 0 || host.indexOf('.localhost') !== -1;
      if (local && manifest.settings) delete manifest.settings.event_subscriptions;
      manifestEl.value = JSON.stringify(manifest, null, 2).split('__INTERACTIVITY_URL__').join(url);
      var eventsNote = form.querySelector('#slackEventsNote');
      if (eventsNote) eventsNote.textContent = local ? 'Replies in a request thread need a public link address; the agent answers them once the manifest has one.' : 'Replies in a request thread go to ' + url + '/events, and the agent answers questions about the request there.';
      var urlEl = form.querySelector('#slackInteractivityUrl');
      if (urlEl) urlEl.textContent = url;
    }
    if (linkInput) linkInput.addEventListener('input', refreshSlackManifest);
    refreshSlackManifest();
    var copyManifest = form.querySelector('#slackManifestCopy');
    if (copyManifest) {
      copyManifest.addEventListener('click', function () {
        manifestEl.select();
        var done = function () { copyManifest.textContent = 'Copied'; setTimeout(function () { copyManifest.textContent = 'Copy manifest'; }, 1500); };
        if (navigator.clipboard) navigator.clipboard.writeText(manifestEl.value).then(done, done); else done();
      });
    }
    var loadChannels = form.querySelector('#slackLoadChannels');
    var channelSelect = form.querySelector('#slackChannelSelect');
    if (!loadChannels) return;
    loadChannels.addEventListener('click', function () {
      loadChannels.disabled = true;
      result.textContent = 'Loading channels' + String.fromCharCode(8230);
      var token = form.querySelector('input[name="secret"]').value;
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/notifier/slack-channels', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ botToken: token }),
      }).then(function (r) {
        loadChannels.disabled = false;
        if (!r.ok) { result.textContent = r.body.error || 'Could not load channels'; return; }
        var current = form.querySelector('input[name="channelId"]').value;
        channelSelect.innerHTML = '<option value="">Pick a channel</option>' + r.body.channels.map(function (c) {
          return '<option value="' + escapeHtml(c.id) + '"' + (c.id === current ? ' selected' : '') + '>' + (c.isPrivate ? '&#128274; ' : '#') + escapeHtml(c.name) + (c.isMember ? '' : ' (bot not in channel yet)') + '</option>';
        }).join('');
        result.textContent = r.body.channels.length + ' channels found.';
      });
    });
    channelSelect.addEventListener('change', function () {
      if (channelSelect.value) form.querySelector('input[name="channelId"]').value = channelSelect.value;
    });
  }

  // Set up / Settings on an app's card opens its dialog.
  function wireMessagingDialogs(content) {
    content.querySelectorAll('.msg-open').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var dlg = content.querySelector('dialog.msg-dialog[data-channel="' + btn.dataset.channel + '"]');
        if (dlg) dlg.showModal();
      });
    });
    content.querySelectorAll('dialog.msg-dialog').forEach(function (dlg) {
      dlg.querySelector('.msg-close').addEventListener('click', function () { dlg.close(); });
      dlg.addEventListener('click', function (ev) { if (ev.target === dlg) dlg.close(); });
    });
  }

  function loadApprovalsSection(name, message) {
    var content = approvalsContentEl();
    if (!content) return;
    Promise.all([
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/notifier'),
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/pending'),
    ]).then(function (results) {
      if (currentName !== name) return;
      if (!results[0].ok) throw new Error(results[0].body.error || 'request failed');
      lastNotifier = results[0].body;
      showMessagingCount(results[0].body);
      // Keep open the app's dialog that was open (a save redraws the tab).
      var wasOpen = Array.prototype.map.call(content.querySelectorAll('dialog.msg-dialog[open]'), function (d) { return d.dataset.channel; });
      content.innerHTML = renderApprovalsHtml(results[0].body);
      wireMessagingDialogs(content);
      wasOpen.forEach(function (channel) {
        var dlg = content.querySelector('dialog.msg-dialog[data-channel="' + channel + '"]');
        if (dlg) dlg.showModal();
      });
      wireApprovalsHandlers(name);
      wireApproversHandlers(name, results[0].body);
      showMessagingIdentities(name, content);
      var pendingEl = detail.querySelector('#pendingContent');
      var pending = (results[1].ok && results[1].body.pending) || [];
      if (pendingEl) {
        pendingEl.innerHTML = renderPendingHtml(pending, results[0].body);
        wirePendingHandlers(name);
      }
      showPendingCount(pending.length);
      if (message) {
        var approverApp = message.indexOf('Telegram') !== -1 ? 'telegram' : 'slack';
        // Otherwise the section that was open, which is the one just saved.
        var r = message.indexOf('pprover') !== -1
          ? content.querySelector('.approvers-section[data-app="' + approverApp + '"] .approvers-result')
          : content.querySelector('dialog.msg-dialog[open] .notifier-result') || content.querySelector('#notifierResult');
        if (r) r.textContent = message;
        var folded = r && r.closest('details.msg-approvers');
        if (folded) folded.open = true;
      }
    }).catch(function (err) {
      if (currentName !== name) return;
      content.innerHTML = '<p class="error">Could not load approvals: ' + escapeHtml(err.message) + '</p>';
    });
  }

  // ---- Schedules tab: messages this agent receives on a timer (core/
  // scheduler.ts behind GET/POST .../schedules and POST /schedules/:id/
  // run|pause|resume|cancel). Reloaded every time the tab opens, and
  // every few seconds while a run is in progress. ----

  var schedulesRefreshTimer = null;

  function schedulesContentEl() {
    return detail.querySelector('#schedulesContent');
  }

  function renderSchedulesTabPlaceholder() {
    return '<div id="schedulesContent"><p class="hint">Loading&hellip;</p></div>';
  }

  var SCHEDULE_PILLS = {
    scheduled: 'good', running: 'accent', awaiting_approval: 'ask', paused: 'neutral', done: 'neutral', cancelled: 'neutral'
  };
  var SCHEDULE_LABELS = {
    scheduled: 'scheduled', running: 'running', awaiting_approval: 'waiting for approval', paused: 'paused', done: 'done', cancelled: 'cancelled'
  };

  // The workspace's time zone, from GET /agents/:name/schedules (an
  // older project adapter doesn't send it: then the browser's own).
  var schedulesTimeZone = null;
  // The agent's workflows, from the same response: a new schedule can run
  // one of them instead of a message.
  var schedulesWorkflows = [];
  // The agent's schedules as last loaded, for Edit schedule.
  var schedulesTasks = [];

  function fmtScheduleTime(iso) {
    var d = new Date(iso);
    if (schedulesTimeZone) {
      try { return d.toLocaleString(undefined, { timeZone: schedulesTimeZone, timeZoneName: 'short' }); } catch (e) {}
    }
    return d.toLocaleString();
  }

  function scheduleText(s) {
    // A repeating task's anchor is its first run, so it says when the
    // later ones fall (e.g. every 1d from 9:00).
    return s.run_at ? 'Once, ' + escapeHtml(fmtScheduleTime(s.run_at)) : 'Every ' + escapeHtml(s.every) + (s.anchor ? '<div class="hint">from ' + escapeHtml(fmtScheduleTime(s.anchor)) + '</div>' : '');
  }

  // How often, in words, as the Schedules page says it: Daily at 09:00,
  // Weekly on Friday at 10:30, Every 6 hours, Once, Nov 27, 09:00.
  function scheduleClock(ms) {
    try { return new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', timeZone: schedulesTimeZone || undefined }); }
    catch (e) { return new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); }
  }
  function describeSchedule(t) {
    var s = t.schedule || {};
    if (s.run_at) return 'Once, ' + fmtScheduleTime(s.run_at);
    var m = String(s.every || '').match(/^([0-9]+)([smhd])$/);
    if (!m) return String(s.every || '');
    var n = Number(m[1]);
    var at = t.next_run_at ? Date.parse(t.next_run_at) : (s.anchor ? Date.parse(s.anchor) : 0);
    var weekday = function (ms) { try { return new Date(ms).toLocaleDateString('en-US', { weekday: 'long', timeZone: schedulesTimeZone || undefined }); } catch (e) { return ''; } };
    if (m[2] === 'd' && n === 1 && at) return 'Daily at ' + scheduleClock(at);
    if (m[2] === 'd' && n === 7 && at) return 'Weekly on ' + weekday(at) + ' at ' + scheduleClock(at);
    if (m[2] === 'd') return 'Every ' + n + ' days' + (at ? ' at ' + scheduleClock(at) : '');
    var unit = { s: 'second', m: 'minute', h: 'hour' }[m[2]];
    return n === 1 ? 'Every ' + unit : 'Every ' + n + ' ' + unit + 's';
  }
  function scheduleUntil(iso) {
    var ms = Date.parse(iso) - Date.now();
    if (!(ms > 0)) return 'any moment';
    var min = Math.round(ms / 60000);
    if (min < 60) return 'in ' + min + 'm';
    var h = Math.floor(min / 60);
    if (h < 48) return 'in ' + h + 'h ' + (min % 60) + 'm';
    return 'in ' + Math.round(h / 24) + ' days';
  }
  // What a schedule runs, as its card's icon: a workflow or a message.
  var SCHED_ICON_WORKFLOW = '${WORKFLOW_GLYPH}';
  var SCHED_ICON_MESSAGE = '${MESSAGE_GLYPH}';
  var SCHED_ICON_DOTS = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="12" cy="19" r="1.7"/></svg>';

  // A schedule as a card, as on the Schedules page: what it runs, a switch
  // to pause or resume it, Run now and the rest in its menu; how often, its
  // state and next run as chips; then its last run and history.
  function renderScheduleRow(t) {
    var ended = t.status === 'cancelled' || t.status === 'done';
    var on = t.status !== 'paused';
    var title = t.task_name || (t.workflow && t.workflow.title) || String(t.message || '').split(String.fromCharCode(10))[0] || 'Untitled';
    var desc = t.workflow ? (t.workflow.description || t.workflow.start_message || '') : t.workflow_missing ? '' : (t.task_name ? t.message : '');
    var params = t.params ? Object.keys(t.params).map(function (k) { return escapeHtml(k) + ': ' + escapeHtml(t.params[k]); }).join(' ' + String.fromCharCode(183) + ' ') : '';
    var menu = [];
    if (!ended) menu.push('<button type="button" class="schedule-edit" data-id="' + escapeHtml(t.task_id) + '">Edit</button>');
    if (t.status !== 'running' && t.status !== 'awaiting_approval' && !ended) menu.push('<button type="button" class="schedule-action" data-id="' + escapeHtml(t.task_id) + '" data-action="run">Run now</button>');
    if (t.workflow) menu.push('<a href="' + escapeHtml(workflowPageHref(currentName, t.workflow.id)) + '">Open its workflow</a>');
    menu.push(ended
      ? '<button type="button" class="schedule-action delete-btn" data-id="' + escapeHtml(t.task_id) + '" data-action="delete">Delete</button>'
      : '<button type="button" class="schedule-action delete-btn" data-id="' + escapeHtml(t.task_id) + '" data-action="cancel">Remove</button>');
    var state = t.status === 'awaiting_approval' ? '<a href="#" class="sched-chip warn schedule-to-approvals">Waiting for approval</a>'
      : t.status === 'running' ? '<span class="sched-chip strong">Running now</span>'
      : t.status === 'done' ? '<span class="sched-chip">Done</span>'
      : t.status === 'cancelled' ? '<span class="sched-chip">Removed</span>'
      : t.last_status === 'error' ? '<span class="sched-chip bad">Last run failed</span>' : '';
    var next = ended ? '' : !on ? 'Paused' : t.next_run_at ? 'Next run ' + scheduleUntil(t.next_run_at) : '';
    return '<div class="sched-card' + (on && !ended ? '' : ' is-off') + '" id="schedule-' + escapeHtml(t.task_id) + '">' +
      '<div class="sched-card-head"><span class="sched-icon" title="' + (t.workflow_id ? 'Runs a workflow' : 'Sends the agent a message') + '">' + (t.workflow_id ? SCHED_ICON_WORKFLOW : SCHED_ICON_MESSAGE) + '</span>' +
        '<span class="sched-card-text">' + (ended ? '<span class="sched-card-title">' + escapeHtml(title) + '</span>' : '<button type="button" class="sched-card-title schedule-edit" data-id="' + escapeHtml(t.task_id) + '" title="Edit">' + escapeHtml(title) + '</button>') +
          (t.workflow_missing ? '<span class="le-pill bad" style="justify-self:start">Its workflow was removed</span>' : desc ? '<span class="sched-card-desc">' + escapeHtml(desc) + '</span>' : '') +
          (params ? '<span class="hint">' + params + '</span>' : '') + '</span>' +
        (ended ? '<span></span>' : '<button type="button" class="le-switch schedule-action" role="switch" aria-checked="' + on + '" aria-label="' + (on ? 'Pause ' : 'Resume ') + escapeHtml(title) + '" data-id="' + escapeHtml(t.task_id) + '" data-action="' + (on ? 'pause' : 'resume') + '"' + (t.status === 'running' || t.status === 'awaiting_approval' ? ' disabled' : '') + '></button>') +
        '<details class="sched-menu"><summary aria-label="More">' + SCHED_ICON_DOTS + '</summary><div class="sched-menu-list">' + menu.join('') + '</div></details></div>' +
      '<div class="sched-chips"><span class="sched-chip strong">' + escapeHtml(describeSchedule(t)) + '</span>' +
        (t.workflow ? '<a class="sched-chip" href="' + escapeHtml(workflowPageHref(currentName, t.workflow.id)) + '">Workflow: ' + escapeHtml(t.workflow.title) + '</a>' : '') +
        // A message's result to chat, switched here; a workflow's follows its Messaging tab.
        (!ended && !t.workflow_id ? '<label class="sched-chip"><input type="checkbox" class="schedule-notify-toggle" data-id="' + escapeHtml(t.task_id) + '"' + (t.notify ? ' checked' : '') + '> Result to chat</label>' : '') +
        state + (next ? '<span class="sched-next">' + escapeHtml(next) + '</span>' : '') + '</div>' +
    '</div>';
  }

  function renderSchedulesHtml(tasks) {
    var active = tasks.filter(function (t) { return t.status !== 'cancelled' && t.status !== 'done'; });
    var ended = tasks.filter(function (t) { return t.status === 'cancelled' || t.status === 'done'; });
    var grid = function (list) { return '<div class="le-grid sched-cards">' + list.map(renderScheduleRow).join('') + (list.length % 2 ? '<div class="sched-card" aria-hidden="true"></div>' : '') + '</div>'; };
    var list = (active.length ? grid(active) : '<p class="hint">Nothing scheduled yet. Add one with + Add schedule.</p>') +
      (ended.length ? '<details class="sched-ended"><summary class="hint">Ended (' + ended.length + ')</summary>' + grid(ended) + '</details>' : '');
    return '<div class="sched-top"><p class="muted" style="margin:0">Workflows and messages this agent runs on a timer, like a cron job. A workflow schedule runs the workflow&#39;s instructions as they are at each run. Each run works like an app calling it over HTTP: an approval goes wherever the Messaging Apps tab sends it, and with nowhere set, a call that needs approval is denied. The agent can also schedule its own tasks when asked in Chat (&ldquo;remind me tomorrow at 9&rdquo;); they appear here too.</p><button type="button" class="le-btn-dark" id="scheduleAddBtn">+ Add schedule</button></div>' +
      '<section><h3>Scheduled (' + active.length + ' active)</h3>' + list + '</section>' +
      // + Add schedule opens this, like Create schedule on the Schedules page.
      '<dialog class="sched-dialog" id="scheduleDialog" aria-labelledby="scheduleDlgTitle">' +
        '<form id="scheduleForm">' +
          '<div class="sched-dlg-head"><h2 id="scheduleDlgTitle">Create schedule</h2><button type="button" id="scheduleCancel">Cancel</button><button type="submit" class="primary">Save</button></div>' +
          // The same settings as Create schedule on the Schedules page, and
          // here a message can run instead of a workflow.
          '<div class="sched-dlg-body"><div class="sched-dlg-col">' +
          '<div class="sched-field"><span class="sched-field-k">Runs</span>' +
            '<input type="hidden" name="runs" value="' + (schedulesWorkflows.length ? 'workflow' : 'message') + '">' +
            (schedulesWorkflows.length ? '<span class="le-seg" id="scheduleRuns"><button type="button" data-runs="workflow" aria-pressed="true">A workflow</button><button type="button" data-runs="message" aria-pressed="false">A message</button></span>' : '') +
            (schedulesWorkflows.length ? '<select name="workflow_id" aria-label="Workflow" id="scheduleWorkflowField">' + schedulesWorkflows.map(function (w) {
              return '<option value="' + escapeHtml(w.id) + '">' + escapeHtml(w.title) + '</option>';
            }).join('') + '</select>' : '') +
            '<div id="scheduleMessageField" class="sched-message"' + (schedulesWorkflows.length ? ' hidden' : '') + '><textarea name="message" placeholder="Summarize yesterday&#39;s support tickets and post the summary."></textarea><span class="hint">What the agent receives each time, as if someone typed it.</span></div>' +
          '</div>' +
          '<label class="sched-field"><span class="sched-field-k">Name <span class="hint">(optional)</span></span><input name="task_name" maxlength="80" placeholder="e.g. Monday sales summary"></label>' +
          '<div class="sched-field"><span class="sched-field-k">Schedule</span>' +
            '<span class="le-seg" id="scheduleKind"><button type="button" data-skind="repeat" aria-pressed="true">Recurring</button><button type="button" data-skind="once" aria-pressed="false">One time</button></span>' +
            '<span class="le-seg" id="scheduleFreq"><button type="button" data-sfreq="interval" aria-pressed="false">Interval</button><button type="button" data-sfreq="daily" aria-pressed="true">Daily</button><button type="button" data-sfreq="weekly" aria-pressed="false">Weekly</button></span>' +
            '<div class="sched-row" data-swhen="interval" hidden><input type="number" name="everyN" min="1" step="1" value="1" aria-label="Every"><select name="everyUnit" aria-label="Unit"><option value="m">minutes</option><option value="h" selected>hours</option><option value="d">days</option></select></div>' +
            '<div class="sched-row" data-swhen="daily"><input type="time" name="dailyAt" value="09:00" aria-label="At"></div>' +
            '<div class="sched-row" data-swhen="weekly" hidden><select name="weekday" aria-label="On">' + ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(function (d) { return '<option value="' + d + '">' + d.charAt(0).toUpperCase() + d.slice(1) + '</option>'; }).join('') + '</select><input type="time" name="weeklyAt" value="09:00" aria-label="At"></div>' +
            '<div class="sched-row" data-swhen="once" hidden><input type="date" name="onceDate" aria-label="Date"><input type="time" name="onceAt" value="09:00" aria-label="At"></div>' +
            (schedulesTimeZone ? '<p class="hint" style="margin:0">Times are in ' + escapeHtml(schedulesTimeZone.replace(/_/g, ' ')) + ', the workspace' + String.fromCharCode(8217) + 's time zone (<a href="/config?section=settings">change</a>).</p>' : '') +
          '</div>' +
          '</div><div class="sched-dlg-col">' +
          (schedulesWorkflows.length ? '<div class="sched-field" id="scheduleInputsField"><span class="sched-field-k">Inputs for every run</span><div class="workflow-params" id="scheduleParams"></div><p class="hint" style="margin:0">Each run follows the workflow&#39;s instructions as they are then, so changing the workflow changes what runs.</p></div>' : '') +
          '<div class="sched-field" id="scheduleNotifyField"' + (schedulesWorkflows.length ? ' hidden' : '') + '><div class="sched-switch-row"><span class="sched-field-k">Send each result to chat</span><input type="checkbox" name="notify" aria-label="Send each result to chat"></div><p class="hint" style="margin:0">After every run, its result goes to the agent&#39;s messaging app (Slack, Telegram, Lark or email), if it has one. A workflow&#39;s results go where its Messaging tab says.</p></div>' +
          '<div class="sched-field" id="scheduleStartsField"><span class="sched-field-k">When it starts</span><p class="hint" style="margin:0">Right away: the first run is at the next time you chose. Pause or remove it from the list.</p></div>' +
          '</div></div>' +
          '<div class="sched-dlg-foot"><span id="scheduleResult"></span></div>' +
        '</form></dialog>';
  }

  // The New schedule form's parameter fields ("param:<name>"), filled ones only.
  function scheduleParams(data) {
    var params = {};
    data.forEach(function (value, key) {
      if (key.indexOf('param:') === 0 && String(value).trim()) params[key.slice(6)] = String(value).trim();
    });
    return params;
  }

  // A date field's value ("2026-11-02T09:00") goes as it is, for the
  // server to read in the workspace's time zone; with no workspace time
  // zone known, it's the browser's.
  function scheduleFormTime(value) {
    return schedulesTimeZone ? value : new Date(value).toISOString();
  }

  function wireSchedulesHandlers(name) {
    var content = schedulesContentEl();
    if (!content) return;
    var actionBtns = content.querySelectorAll('.schedule-action');
    for (var i = 0; i < actionBtns.length; i++) {
      actionBtns[i].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        var action = btn.dataset.action;
        if ((action === 'cancel' || action === 'delete') && btn.dataset.confirming !== '1') {
          btn.dataset.confirming = '1';
          btn.textContent = action === 'cancel' ? 'Click again to remove' : 'Click again to delete';
          return;
        }
        btn.disabled = true;
        var request = action === 'delete'
          ? fetchJsonRetryOnce('/schedules/' + encodeURIComponent(btn.dataset.id), { method: 'DELETE' })
          : fetchJsonRetryOnce('/schedules/' + encodeURIComponent(btn.dataset.id) + '/' + action, { method: 'POST' });
        request.then(function () { setTimeout(function () { loadSchedulesTab(name); }, action === 'run' ? 800 : 0); });
      });
    }
    var notifyToggles = content.querySelectorAll('.schedule-notify-toggle');
    for (var n = 0; n < notifyToggles.length; n++) {
      notifyToggles[n].addEventListener('change', function (ev) {
        var box = ev.currentTarget;
        box.disabled = true;
        fetchJsonRetryOnce('/schedules/' + encodeURIComponent(box.dataset.id) + '/result-to-chat', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ result_to_chat: box.checked }),
        }).then(function (r) {
          box.disabled = false;
          if (!r.ok) { box.checked = !box.checked; alert('Could not change it: ' + (r.body.error || 'unknown error')); }
        });
      });
    }
    var toApprovals = content.querySelectorAll('.schedule-to-approvals');
    for (var j = 0; j < toApprovals.length; j++) {
      toApprovals[j].addEventListener('click', function (ev) { ev.preventDefault(); switchTab('messaging'); });
    }
    var form = content.querySelector('#scheduleForm');
    var result = content.querySelector('#scheduleResult');
    var messageField = content.querySelector('#scheduleMessageField');
    var paramsBox = content.querySelector('#scheduleParams');
    var workflowSelect = form.querySelector('select[name="workflow_id"]');
    // One field per parameter of the chosen workflow.
    function renderScheduleParams() {
      if (!paramsBox || !workflowSelect) return;
      var w = schedulesWorkflows.filter(function (x) { return x.id === workflowSelect.value; })[0];
      var parameters = (w && w.parameters) || {};
      paramsBox.innerHTML = Object.keys(parameters).map(function (p) {
        return '<label class="workflow-param"><span class="workflow-param-k">' + escapeHtml(p) + (parameters[p].required ? '' : ' <span class="hint">optional</span>') + '</span>' +
          inputControlHtml('param:' + p, parameters[p], false) + '</label>';
      }).join('');
    }
    // + Add schedule opens the form in a dialog.
    var dialog = content.querySelector('#scheduleDialog');
    var openDialog = function () {
      result.textContent = '';
      // From a workflow's Triggers the Schedules tab is hidden: the dialog
      // opens over the page, and the tab is drawn afresh once it closes.
      var panel = dialog.closest('.tab-panel');
      if (panel && getComputedStyle(panel).display === 'none') {
        document.body.appendChild(dialog);
        dialog.addEventListener('close', function () {
          dialog.remove();
          loadSchedulesTab(name);
          if (scheduleFromWorkflow) { scheduleFromWorkflow = false; loadWorkflowsSection(name); }
        });
      }
      if (!dialog.open) dialog.showModal();
    };
    content.querySelector('#scheduleAddBtn').addEventListener('click', openDialog);
    content.querySelector('#scheduleCancel').addEventListener('click', function () { dialog.close(); });
    dialog.addEventListener('click', function (ev) { if (ev.target === dialog) dialog.close(); });
    // Opened from a workflow's "Add a schedule": that workflow, chosen.
    // Only that workflow: no message, no other workflow.
    if (pendingScheduleWorkflow && workflowSelect) {
      workflowSelect.value = pendingScheduleWorkflow;
      workflowSelect.disabled = true;
      var runsChoice = content.querySelector('#scheduleRuns');
      if (runsChoice) runsChoice.hidden = true;
      openDialog();
    }
    pendingScheduleWorkflow = null;
    focusScheduleRow();
    renderScheduleParams();
    if (workflowSelect) workflowSelect.addEventListener('change', renderScheduleParams);
    // A workflow or a message; Recurring (an interval, daily or weekly) or
    // one time: segmented controls, as on the Schedules page.
    var press = function (box, attr, value) {
      var bs = box ? box.querySelectorAll('[' + attr + ']') : [];
      for (var q = 0; q < bs.length; q++) bs[q].setAttribute('aria-pressed', String(bs[q].getAttribute(attr) === value));
    };
    var runsBox = form.querySelector('#scheduleRuns');
    if (runsBox) runsBox.addEventListener('click', function (ev) {
      var bt = ev.target.closest('[data-runs]');
      if (!bt) return;
      var byMessage = bt.getAttribute('data-runs') === 'message';
      form.runs.value = byMessage ? 'message' : 'workflow';
      press(runsBox, 'data-runs', form.runs.value);
      messageField.hidden = byMessage ? false : true;
      if (workflowSelect) workflowSelect.hidden = byMessage;
      var inputs = form.querySelector('#scheduleInputsField');
      if (inputs) inputs.hidden = byMessage;
      // A workflow's result goes where its Messaging tab says.
      form.querySelector('#scheduleNotifyField').hidden = !byMessage;
    });
    var skind = 'repeat', sfreq = 'daily';
    var showWhen = function () {
      form.querySelector('#scheduleFreq').hidden = skind !== 'repeat';
      var rows = form.querySelectorAll('[data-swhen]');
      for (var q = 0; q < rows.length; q++) rows[q].hidden = rows[q].getAttribute('data-swhen') !== (skind === 'once' ? 'once' : sfreq);
    };
    form.querySelector('#scheduleKind').addEventListener('click', function (ev) {
      var bt = ev.target.closest('[data-skind]');
      if (!bt) return;
      skind = bt.getAttribute('data-skind'); press(form.querySelector('#scheduleKind'), 'data-skind', skind); showWhen();
    });
    form.querySelector('#scheduleFreq').addEventListener('click', function (ev) {
      var bt = ev.target.closest('[data-sfreq]');
      if (!bt) return;
      sfreq = bt.getAttribute('data-sfreq'); press(form.querySelector('#scheduleFreq'), 'data-sfreq', sfreq); showWhen();
    });
    var tomorrow = new Date(Date.now() + 86400000);
    form.onceDate.value = tomorrow.getFullYear() + '-' + String(tomorrow.getMonth() + 1).padStart(2, '0') + '-' + String(tomorrow.getDate()).padStart(2, '0');
    // Edit schedule: the same form, filled in from a schedule, saved in
    // place. What it runs (a workflow or a message) stays as it is.
    var editingId = null;
    var inZone = function (o) { if (schedulesTimeZone) o.timeZone = schedulesTimeZone; return o; };
    var hhmm = function (iso) { return new Date(iso).toLocaleTimeString('en-GB', inZone({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })); };
    var openEdit = function (t) {
      editingId = t.task_id;
      content.querySelector('#scheduleDlgTitle').textContent = 'Edit schedule';
      var byMessage = !t.workflow_id;
      form.runs.value = byMessage ? 'message' : 'workflow';
      if (runsBox) runsBox.hidden = true;
      messageField.hidden = !byMessage;
      if (byMessage) form.message.value = t.message || '';
      if (workflowSelect) {
        workflowSelect.hidden = byMessage;
        if (!byMessage) { workflowSelect.value = t.workflow_id; workflowSelect.disabled = true; }
      }
      var inputs = form.querySelector('#scheduleInputsField');
      if (inputs) inputs.hidden = byMessage;
      form.querySelector('#scheduleNotifyField').hidden = true;
      form.querySelector('#scheduleStartsField').hidden = true;
      form.task_name.value = t.task_name || '';
      var sc = t.schedule || {};
      if (sc.run_at) {
        skind = 'once';
        form.onceDate.value = new Date(sc.run_at).toLocaleDateString('en-CA', inZone({ year: 'numeric', month: '2-digit', day: '2-digit' }));
        form.onceAt.value = hhmm(sc.run_at);
      } else {
        skind = 'repeat';
        var every = String(sc.every || '1h').trim();
        var unit = every.charAt(every.length - 1);
        var n = parseInt(every, 10) || 1;
        if (every === '1d' && sc.anchor) { sfreq = 'daily'; form.dailyAt.value = hhmm(sc.anchor); }
        else if (every === '7d' && sc.anchor) {
          sfreq = 'weekly';
          form.weeklyAt.value = hhmm(sc.anchor);
          form.weekday.value = new Date(sc.anchor).toLocaleDateString('en-US', inZone({ weekday: 'long' })).toLowerCase();
        } else {
          sfreq = 'interval';
          if (unit === 's') { n = Math.max(1, Math.round(n / 60)); unit = 'm'; }
          form.everyN.value = String(n);
          form.everyUnit.value = unit;
        }
      }
      press(form.querySelector('#scheduleKind'), 'data-skind', skind);
      press(form.querySelector('#scheduleFreq'), 'data-sfreq', sfreq);
      showWhen();
      renderScheduleParams();
      Object.keys(t.params || {}).forEach(function (k) {
        var el = form.elements['param:' + k];
        if (!el) return;
        if (el.type === 'checkbox') el.checked = t.params[k] === 'true'; else el.value = t.params[k];
      });
      openDialog();
    };
    var editBtns = content.querySelectorAll('.schedule-edit');
    for (var eb = 0; eb < editBtns.length; eb++) {
      editBtns[eb].addEventListener('click', function (ev) {
        var id = ev.currentTarget.dataset.id;
        var menu = ev.currentTarget.closest('details');
        if (menu) menu.open = false;
        var t = schedulesTasks.filter(function (x) { return x.task_id === id; })[0];
        if (t) openEdit(t);
      });
    }
    // Closed without saving: drawn afresh, so + Add schedule starts blank.
    dialog.addEventListener('close', function () { if (editingId && dialog.isConnected && content.contains(dialog)) loadSchedulesTab(name); });
    if (pendingScheduleEdit) {
      var pendingTask = schedulesTasks.filter(function (x) { return x.task_id === pendingScheduleEdit; })[0];
      pendingScheduleEdit = null;
      if (pendingTask) openEdit(pendingTask);
    }
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var data = new FormData(form);
      var runsWorkflow = data.get('runs') === 'workflow';
      if (!runsWorkflow && !String(data.get('message') || '').trim()) { result.textContent = 'Write the message the agent receives.'; return; }
      var schedule;
      if (skind === 'once') {
        if (!data.get('onceDate') || !data.get('onceAt')) { result.textContent = 'Pick a date and time.'; return; }
        schedule = { run_at: scheduleFormTime(data.get('onceDate') + 'T' + data.get('onceAt')) };
      } else if (sfreq === 'interval') {
        schedule = { every: String(Math.max(1, Number(data.get('everyN')) || 1)) + data.get('everyUnit') };
      } else if (sfreq === 'weekly') {
        schedule = { every: '7d', at: data.get('weeklyAt') || '09:00', weekday: data.get('weekday') };
      } else {
        schedule = { every: '1d', at: data.get('dailyAt') || '09:00' };
      }
      if (editingId) {
        result.textContent = 'Saving' + String.fromCharCode(8230);
        fetchJsonRetryOnce('/schedules/' + encodeURIComponent(editingId), {
          method: 'PUT', headers: { 'content-type': 'application/json' },
          body: JSON.stringify(Object.assign(
            runsWorkflow ? { params: scheduleParams(data) } : { message: data.get('message') },
            { schedule: schedule, task_name: data.get('task_name') || '' }
          )),
        }).then(function (r) {
          if (!r.ok) { result.innerHTML = '<span class="error">' + escapeHtml(r.body.error || 'Could not save') + '</span>'; return; }
          dialog.close();
        });
        return;
      }
      result.textContent = 'Scheduling' + String.fromCharCode(8230);
      // Live at once, a workflow's schedule too (it's how the workflow
      // starts, not what it does), and in Audit.
      var target = '/agents/' + encodeURIComponent(name) + '/schedules';
      fetchJsonRetryOnce(target, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(Object.assign(
          runsWorkflow ? { workflow_id: workflowSelect.value, params: scheduleParams(data) } : { message: data.get('message') },
          { schedule: schedule, task_name: data.get('task_name'), result_to_chat: !runsWorkflow && data.get('notify') === 'on' }
        )),
      }).then(function (r) {
        if (!r.ok) { result.innerHTML = '<span class="error">' + escapeHtml(r.body.error || 'Could not schedule') + '</span>'; return; }
        dialog.close();
        loadSchedulesTab(name);
      });
    });
  }

  function loadSchedulesTab(name) {
    var content = schedulesContentEl();
    if (!content) return;
    if (schedulesRefreshTimer) { clearTimeout(schedulesRefreshTimer); schedulesRefreshTimer = null; }
    // Not while someone is filling in Create schedule: try again shortly.
    var openDlg = content.querySelector('#scheduleDialog');
    if (openDlg && openDlg.open) { schedulesRefreshTimer = setTimeout(function () { loadSchedulesTab(name); }, 3000); return; }
    fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/schedules').then(function (r) {
      if (currentName !== name) return;
      if (!r.ok) throw new Error(r.body.error || 'request failed');
      var tasks = r.body.tasks || [];
      schedulesTimeZone = r.body.time_zone || null;
      schedulesWorkflows = r.body.workflows || [];
      schedulesTasks = tasks;
      content.innerHTML = renderSchedulesHtml(tasks);
      wireSchedulesHandlers(name);
      leShell.setCount('schedules', tasks.filter(function (t) { return t.status !== 'cancelled' && t.status !== 'done'; }).length);
      if (tasks.some(function (t) { return t.status === 'running'; }) && currentTab === 'schedules') {
        schedulesRefreshTimer = setTimeout(function () { loadSchedulesTab(name); }, 3000);
      }
    }).catch(function (err) {
      if (currentName !== name) return;
      content.innerHTML = '<p class="error">Could not load schedules: ' + escapeHtml(err.message) + '</p>';
    });
  }

  function actauthContentEl() {
    return detail.querySelector('#actauthContent');
  }

  function advancedRulesEl() {
    return detail.querySelector('#advancedRulesContent');
  }

  // Permission rules: one switch per tool, the default, and Add a rule.
  function wireActauthHandlers(name, cfg) {
    var perm = actauthContentEl();
    var content = advancedRulesEl();
    if (!content || !perm) return;

    function resetRuleForm() {
      var form = content.querySelector('#ruleForm');
      form.reset();
      content.querySelector('#ruleNameInput').disabled = false;
      content.querySelector('#ruleFormHeading').textContent = 'Add a rule';
      content.querySelector('#ruleSubmitBtn').textContent = 'Add';
      content.querySelector('#ruleCancelBtn').style.display = 'none';
      content.querySelector('#ruleFormError').textContent = '';
    }

    content.querySelector('#ruleCancelBtn').addEventListener('click', resetRuleForm);
    content.querySelector('.open-rule-form').addEventListener('click', function () {
      resetRuleForm();
      openEditDialog(content.querySelector('#ruleForm'));
      content.querySelector('#ruleNameInput').focus();
    });

    var ruleForm = content.querySelector('#ruleForm');
    ruleForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var errorEl = content.querySelector('#ruleFormError');
      errorEl.textContent = '';
      var data = new FormData(ruleForm);
      var scope = data.get('scope');
      var tool = data.get('tool');
      var decision = data.get('decision');
      var submitBtn = content.querySelector('#ruleSubmitBtn');
      submitBtn.disabled = true;

      var request = fetch('/agents/' + encodeURIComponent(name) + '/actauth/rules', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: data.get('name'), scope: scope, tool: tool, decision: decision }),
          });

      request
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (result) {
          if (!result.ok) throw new Error(result.body.error || 'request failed');
          applyActauthConfig(name, result.body);
          refreshOverviewPanel(name);
        })
        .catch(function (err) {
          errorEl.textContent = err.message;
          submitBtn.disabled = false;
        });
    });

    // Allow / Ask me / Never: a click saves at once. The pressed button
    // moves straight away and moves back if the save fails.
    function wireDecisionSwitch(group, errorEl, save) {
      group.addEventListener('click', function (ev) {
        var btn = ev.target.closest('button[data-decision]');
        if (!btn || btn.getAttribute('aria-pressed') === 'true' || group.classList.contains('is-saving')) return;
        var buttons = group.querySelectorAll('button[data-decision]');
        var before = group.querySelector('button[aria-pressed="true"]');
        function press(target) {
          for (var k = 0; k < buttons.length; k++) buttons[k].setAttribute('aria-pressed', buttons[k] === target ? 'true' : 'false');
        }
        press(btn);
        group.classList.add('is-saving');
        errorEl.textContent = '';
        save(btn.getAttribute('data-decision'))
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (result) {
            if (!result.ok) throw new Error(result.body.error || 'request failed');
            applyActauthConfig(name, result.body);
            refreshOverviewPanel(name);
          })
          .catch(function (err) {
            press(before);
            group.classList.remove('is-saving');
            errorEl.textContent = 'Could not save: ' + err.message;
          });
      });
    }

    var toolSwitches = perm.querySelectorAll('.decision-switch[data-tool]');
    for (var ts = 0; ts < toolSwitches.length; ts++) {
      (function (group) {
        var tool = group.getAttribute('data-tool');
        wireDecisionSwitch(group, perm.querySelector('#toolsDecisionError'), function (decision) {
          return fetch('/agents/' + encodeURIComponent(name) + '/actauth/tools/' + encodeURIComponent(tool), {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ decision: decision }),
          });
        });
      })(toolSwitches[ts]);
    }

    wireDecisionSwitch(perm.querySelector('#defaultDecisionSwitch'), perm.querySelector('#defaultDecisionError'), function (decision) {
      return fetch('/agents/' + encodeURIComponent(name) + '/actauth/default-decision', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ decision: decision }),
      });
    });
  }

  function applyActauthConfig(name, cfg) {
    var content = actauthContentEl();
    var advanced = advancedRulesEl();
    if (!content || !advanced) return;
    content.innerHTML = renderPermissionsHtml(cfg);
    advanced.innerHTML = renderRulesEditorHtml(cfg);
    wireActauthHandlers(name, cfg);
    wirePermissionsView(content);
    actauthLoadedFor = name;
  }

  function loadActauthTab(name) {
    var content = actauthContentEl();
    if (!content) return;
    content.innerHTML = '<p class="hint">Loading&hellip;</p>';
    var advanced = advancedRulesEl();
    if (advanced) advanced.innerHTML = '<p class="hint">Loading&hellip;</p>';
    fetch('/agents/' + encodeURIComponent(name) + '/actauth')
      .then(function (r) { return r.json(); })
      .then(function (cfg) {
        if (currentName !== name) return;
        applyActauthConfig(name, cfg);
      })
      .catch(function (err) {
        if (currentName !== name) return;
        content.innerHTML = '<p class="error">Could not load actauth rules: ' + escapeHtml(err.message) + '</p>';
      });
  }

  // ---- Environment tab: every env var an ability (see ABILITIES.md,
  // bin/ability-manager.ts) declared it needs for this agent, across
  // every ability installed — status only, a value is never shown once
  // set, matching env-admin.ts's own never-echo-a-secret rule. Lazily
  // loaded the same way Actauth is, for the same reason (avoid a
  // redundant fetch on every agent switch for a tab that isn't always
  // opened). ----

  function renderEnvTabPlaceholder() {
    return '<section id="envSection"><div id="envContent"><p class="hint">Loading&hellip;</p></div></section>';
  }

  // One slot's cell: its current value (never a secret's), a form to set
  // it, and Remove once set. Slot "shared" is the project .env, slot
  // "agent" this agent's own agents/<name>/.env — see env-admin.ts's
  // DeclaredEnvVar.slot. The form/button classes and data-* attributes
  // are what wireEnvHandlers below binds to.
  function renderEnvSlotCell(v) {
    var status = !v.set
      ? (v.slot === 'agent' && v.scope === 'agent'
          ? '<span class="le-pill bad">missing</span>'
          : v.slot === 'agent'
            ? '<span class="hint">uses project-wide</span>'
            : '<span class="hint">not set</span>')
      : v.secret
        ? '<span class="le-pill good">set</span>'
        : '<code>' + escapeHtml(v.value || '') + '</code>';
    if (v.set && v.source === 'legacy') {
      status += ' <span class="hint" title="Read from the older prefixed project variable. Saving a value here moves it into this agent&#39;s own .env.">(from ' + escapeHtml(v.legacyName || '') + ')</span>';
    }
    var field = v.options
      ? '<select name="value">' + v.options.map(function (opt) {
          return '<option value="' + escapeHtml(opt) + '"' + (v.value === opt ? ' selected' : '') + '>' + escapeHtml(opt) + '</option>';
        }).join('') + '</select>'
      : v.multiline
        ? '<textarea name="value" rows="4" placeholder="' + (v.set ? 'paste a new value to replace it' : 'paste the full value') + '" required></textarea>'
        : '<input type="' + (v.secret ? 'password' : 'text') + '" name="value" placeholder="' + (v.set ? 'new value' : 'value') + '" required>';
    var remove = v.set
      ? '<button type="button" class="env-var-remove" data-name="' + escapeHtml(v.name) + '" data-slot="' + escapeHtml(v.slot) + '">Remove</button>'
      : '';
    return '<div class="env-cell"><div>' + status + '</div>' +
      '<form class="add-source env-var-form env-inline" data-name="' + escapeHtml(v.name) + '" data-slot="' + escapeHtml(v.slot) + '">' +
        field + '<button type="submit">' + (v.set ? 'Change' : 'Set') + '</button>' + remove +
      '</form></div>';
  }

  var ENV_SCOPE_LABELS = {
    shared: 'Shared by every agent',
    overridable: 'Shared; an agent can set its own',
    agent: 'Set per agent; never shared',
  };

  // One setting per row, its project-wide and per-agent values side by
  // side, plus which one this agent's tools actually read.
  function renderEnvSettingRow(shared, own) {
    var v = own || shared;
    var description = (shared && shared.description) || (own && own.description) || '';
    var alsoDeclared = v.abilityNames.length > 1
      ? ' <span class="hint" title="Also declared by: ' + escapeHtml(v.abilityNames.join(', ')) + '">(+' + (v.abilityNames.length - 1) + ' more)</span>'
      : '';
    var used = own && own.set
      ? 'this agent'
      : v.scope === 'agent'
        ? '<span class="error">nothing &mdash; its tools fail</span>'
        : shared && shared.set ? 'project-wide' : '<span class="hint">not set</span>';
    return '<div class="ev-row">' +
      '<div class="ev-name"><div class="ev-name-k"><code>' + escapeHtml(v.name) + '</code>' + (v.secret ? '<span class="le-pill neutral">secret</span>' : '') + alsoDeclared + '</div>' +
        (description ? '<p class="ev-desc">' + escapeHtml(description) + '</p>' : '') +
        '<span class="ev-meta">' + escapeHtml(ENV_SCOPE_LABELS[v.scope] || '') + ' &middot; this agent uses: ' + used + '</span></div>' +
      '<div class="ev-slot"><span class="ev-slot-k">Project-wide</span>' + (shared ? renderEnvSlotCell(shared) : '<span class="hint">Not used</span>') + '</div>' +
      '<div class="ev-slot"><span class="ev-slot-k">This agent</span>' + (own ? renderEnvSlotCell(own) : '<span class="hint">Not used</span>') + '</div>' +
      '</div>';
  }

  function renderEnvAbilityCard(abilityName, vars) {
    var names = [];
    var bySlot = {};
    vars.forEach(function (v) {
      if (!bySlot[v.name]) { bySlot[v.name] = {}; names.push(v.name); }
      bySlot[v.name][v.slot] = v;
    });
    var rows = names.map(function (n) { return renderEnvSettingRow(bySlot[n].shared, bySlot[n].agent); }).join('');
    return '<section class="ev-group"><div class="pm-group-k">' + escapeHtml(abilityName) + '<span class="pm-group-n">' + names.length + '</span></div>' +
      '<div class="pm-list">' + rows + '</div></section>';
  }

  function renderEnvConfigHtml(vars) {
    var summaryHtml = '<p class="muted pm-intro">Keys and settings the agent' + String.fromCharCode(8217) + 's apps and abilities read, like an API key. A secret is never shown again once saved. A project-wide value is shared by every agent (the project <code>.env</code>); one set for this agent wins over it (<code>agents/&lt;name&gt;/.env</code>).</p>';
    if (!vars.length) return summaryHtml + '<div class="ab-empty">Nothing to set. When this agent gets an ability that needs a key or setting (Gmail' + String.fromCharCode(8217) + 's, say), it shows up here. Add one on its <a href="?tab=abilities" data-tab="abilities">Apps</a> tab.</div>';
    var missing = vars.filter(function (v) { return v.slot === 'agent' && v.scope === 'agent' && !v.set; }).length;
    if (missing) summaryHtml += '<div class="approvals-nudge">' + (missing === 1 ? '1 setting is' : missing + ' settings are') + ' missing, so tools that need ' + (missing === 1 ? 'it' : 'them') + ' fail until set.</div>';

    // Grouped by declaring ability, not a single flat list — a var
    // declared by more than one ability (rare, but see renderEnvRow's
    // own comment) appears once under each, since either ability's own
    // card is a place an operator setting that ability up would
    // reasonably look for it.
    var byAbility = {};
    var abilityNames = [];
    vars.forEach(function (v) {
      v.abilityNames.forEach(function (abilityName) {
        if (!byAbility[abilityName]) {
          byAbility[abilityName] = [];
          abilityNames.push(abilityName);
        }
        byAbility[abilityName].push(v);
      });
    });
    abilityNames.sort();

    return summaryHtml + abilityNames.map(function (abilityName) {
      return renderEnvAbilityCard(abilityName, byAbility[abilityName]);
    }).join('');
  }

  function envContentEl() {
    return detail.querySelector('#envContent');
  }

  function wireEnvHandlers(name) {
    var content = envContentEl();
    if (!content) return;
    var forms = content.querySelectorAll('.env-var-form');
    for (var i = 0; i < forms.length; i++) {
      forms[i].addEventListener('submit', function (ev) {
        ev.preventDefault();
        var form = ev.currentTarget;
        var varName = form.getAttribute('data-name');
        var slot = form.getAttribute('data-slot');
        var value = new FormData(form).get('value');
        var submitBtn = form.querySelector('button[type="submit"]');
        submitBtn.disabled = true;
        fetch('/agents/' + encodeURIComponent(name) + '/env/' + encodeURIComponent(varName) + '?slot=' + encodeURIComponent(slot), {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ value: value }),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (result) {
            if (!result.ok) throw new Error(result.body.error || 'request failed');
            loadEnvTab(name);
          })
          .catch(function (err) {
            alert('Could not set value: ' + err.message);
            submitBtn.disabled = false;
          });
      });
    }
    var removeButtons = content.querySelectorAll('.env-var-remove');
    for (var j = 0; j < removeButtons.length; j++) {
      removeButtons[j].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        var varName = btn.getAttribute('data-name');
        var slot = btn.getAttribute('data-slot');
        // A destructive action (clearing a configured value, possibly a
        // secret nothing else has a copy of) gets the one confirm() this
        // whole tab uses — every other action here is a plain upsert,
        // nothing else to lose by clicking it again.
        var what = slot === 'agent' ? 'the agent-specific value of ' + varName : varName;
        if (!confirm('Remove ' + what + '? Any tool/ability relying on it falls back to its own default (if it has one) or starts failing until it is set again.')) return;
        btn.disabled = true;
        fetch('/agents/' + encodeURIComponent(name) + '/env/' + encodeURIComponent(varName) + '?slot=' + encodeURIComponent(slot), { method: 'DELETE' })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (result) {
            if (!result.ok) throw new Error(result.body.error || 'request failed');
            loadEnvTab(name);
          })
          .catch(function (err) {
            alert('Could not remove value: ' + err.message);
            btn.disabled = false;
          });
      });
    }
  }

  function applyEnvConfig(name, vars) {
    var content = envContentEl();
    if (!content) return;
    content.innerHTML = renderEnvConfigHtml(vars);
    wireEnvHandlers(name);
    envLoadedFor = name;
  }

  function loadEnvTab(name) {
    var content = envContentEl();
    if (!content) return;
    content.innerHTML = '<p class="hint">Loading&hellip;</p>';
    fetch('/agents/' + encodeURIComponent(name) + '/env')
      .then(function (r) { return r.json(); })
      .then(function (vars) {
        if (currentName !== name) return;
        applyEnvConfig(name, vars);
      })
      .catch(function (err) {
        if (currentName !== name) return;
        content.innerHTML = '<p class="error">Could not load environment variables: ' + escapeHtml(err.message) + '</p>';
      });
  }

  // ---- Apps tab: what's already installed for this agent, a
  // search box over official (@loopengine-co on npm) abilities,
  // and a plain spec field for a private ability (a git URL, a local
  // file:../path, or a private registry name) — both installs go
  // through the same POST .../abilities, since installAbility itself
  // already resolves any spec npm pack accepts (see
  // bin/ability-manager.ts's own doc comment on fetchAbilityDir).
  // Lazily loaded the same way Actauth/Environment are. ----

  function renderAbilitiesTabPlaceholder() {
    return '<section id="abilitiesSection"><div id="abilitiesContent"><p class="hint">Loading&hellip;</p></div></section>';
  }

  var AB_ICON_ABILITY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 3 7v10l9 5 9-5V7z"/><path d="m3 7 9 5 9-5"/><path d="M12 12v10"/></svg>';
  var AB_ICON_APP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2v6"/><path d="M15 2v6"/><path d="M6 8h12v4a6 6 0 0 1-12 0z"/><path d="M12 18v4"/></svg>';
  // Which list "Add more" shows: apps, official or private abilities.
  // Apps first, unless none is connected and nobody picked one yet.
  var abilitiesPane = 'apps';
  var abilitiesPanePicked = false;

  // A card in the tab's grids: icon, name and a line under it, a
  // description, then chips and buttons. Details open at its end.
  function abCard(icon, title, sub, desc, chips, actions, extra) {
    return '<div class="ab-card" data-details-host>' +
      '<div class="sched-card-head"><span class="sched-icon">' + icon + '</span>' +
        '<span class="sched-card-text"><span class="sched-card-title">' + title + '</span>' + (sub ? '<span class="ab-sub">' + sub + '</span>' : '') + '</span></div>' +
      (desc ? '<p class="ab-desc">' + desc + '</p>' : '') +
      '<div class="ab-foot"><span class="sched-chips">' + chips + '</span><span class="ab-actions">' + actions + '</span></div>' +
      (extra || '') +
    '</div>';
  }
  function abGrid(cards) {
    return '<div class="le-grid ab-cards">' + cards.join('') + (cards.length % 2 ? '<div class="ab-card ab-filler" aria-hidden="true"></div>' : '') + '</div>';
  }
  function abName(name) {
    return escapeHtml(String(name).replace(/^@loopengine-co[/]/, ''));
  }

  function renderInstalledAbilityRow(a) {
    // a.upToDate only ever comes back true when the npm registry lookup
    // (handleAbilitiesGet's own fetchLatestAbilityVersion) actually
    // succeeded and matched — a private/file:/git-installed ability, or
    // any registry hiccup, leaves it false, so the button still shows
    // rather than silently hiding on an unknown instead of a genuine
    // "nothing to upgrade".
    var actionHtml = a.upToDate ? '' : '<button type="button" class="ability-upgrade-btn" data-name="' + escapeHtml(a.name) + '">Upgrade</button>';
    // Same reasoning as upToDate above — missingDependencies (see
    // hasNodeModule) only ever hides this once the server actually
    // found every dependency already present in node_modules; anything
    // it can't confirm still shows the button.
    var deps = a.missingDependencies || [];
    if (deps.length) {
      actionHtml += '<button type="button" class="ability-install-deps-btn" data-name="' + escapeHtml(a.name) + '" title="npm install ' + escapeHtml(deps.join(' ')) + '">Install deps</button>';
    }
    // Details: what it can do, with this agent's own permissions. Fetched
    // by its install spec, pinned to the installed version for an npm name.
    var spec = a.spec || a.name;
    if (!/^(git[+:]|github:|https?:|file:|[.]|[/])/.test(spec) && spec.lastIndexOf('@') <= 0 && a.version) spec += '@' + a.version;
    var detailsHtml = '<button type="button" class="ability-details-btn" data-spec="' + escapeHtml(spec) + '" data-agent="' + escapeHtml(currentName) + '">Details</button>';
    var tools = (a.tools || []).concat(a.mcp ? a.mcp.tools.map(function (t) { return t.name; }) : []);
    var isApp = a.origin && a.origin.kind === 'app';
    var chips = '<span class="sched-chip strong">' + tools.length + (tools.length === 1 ? ' tool' : ' tools') + '</span>' +
      (a.origin ? '<span class="sched-chip" title="' + escapeHtml(a.origin.label || '') + '">' + (isApp ? 'App' : a.origin.kind === 'private' ? 'Private' : a.origin.kind === 'official' ? 'Official' : 'Public') + '</span>' : '') +
      (a.upToDate ? '' : '<span class="sched-chip warn">Update available</span>');
    return abCard(isApp ? AB_ICON_APP : AB_ICON_ABILITY, abName(a.name), a.version ? 'v' + escapeHtml(a.version) : '',
      tools.length ? escapeHtml(tools.join(', ')) : '', chips,
      detailsHtml + actionHtml + '<button type="button" class="delete-btn ability-uninstall-btn" data-name="' + escapeHtml(a.name) + '">Remove</button>');
  }

  var ADDED_CHIP = '<span class="sched-chip ab-added-chip"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>Added to this agent</span>';

  // An official or private ability not installed here yet: its
  // details show the permissions it ships with.
  function renderAbilitySearchResultRow(pkg, installedNames, spec) {
    var installSpec = spec || pkg.name;
    var installed = installedNames.indexOf(pkg.name) !== -1;
    var actionHtml = installed ? '' : '<button type="button" class="primary ability-install-btn" data-spec="' + escapeHtml(installSpec) + '">Add</button>';
    var detailsSpec = spec || (pkg.version ? pkg.name + '@' + pkg.version : pkg.name);
    var desc = String(pkg.description || '').replace(/^A loopengine ability: */i, '');
    var card = abCard(AB_ICON_ABILITY, abName(pkg.name), pkg.version ? 'v' + escapeHtml(pkg.version) : '',
      escapeHtml(desc.charAt(0).toUpperCase() + desc.slice(1)),
      installed ? ADDED_CHIP : '',
      '<button type="button" class="ability-details-btn" data-spec="' + escapeHtml(detailsSpec) + '">Details</button>' + actionHtml);
    return installed ? card.replace('<div class="ab-card"', '<div class="ab-card is-added"') : card;
  }

  function renderAbilitiesConfigHtml(data) {
    var installed = data.abilities || [];
    var installedHtml = installed.length
      ? abGrid(installed.map(renderInstalledAbilityRow))
      : '<div class="ab-empty">Nothing yet. Add an app or ability from the list below, and its tools become this agent' + String.fromCharCode(8217) + 's.</div>';
    var pane = function (id, label) {
      return '<button type="button" role="tab" data-ab-pane="' + id + '" aria-selected="' + (abilitiesPane === id) + '">' + label + '</button>';
    };
    // What this agent has first; then what it could add: the workspace's
    // connected apps, official abilities and private ones, one at a time.
    return '<p class="muted ab-intro">Apps and abilities give this agent its tools. An <b>app</b> is a service connected once for the workspace (Gmail, Slack' + String.fromCharCode(8230) + '); an <b>ability</b> is a pack of tools and skills installed into this agent.</p>' +
      '<h3>On this agent' + (installed.length ? ' (' + installed.length + ')' : '') + '</h3>' +
      installedHtml +
      '<p id="abilityUpgradeStatus" class="hint"></p>' +
      // Installing by name or spec is on the console's Abilities page.
      '<p id="abilityInstallStatus" class="hint"></p>' +
      '<div class="ab-add-head"><h3>Add more</h3><div class="le-seg" role="tablist" aria-label="Add more">' +
        pane('apps', 'Apps') + pane('official', 'Official abilities') + pane('private', 'Private abilities') + '</div></div>' +
      '<div class="ab-pane" data-pane="apps"' + (abilitiesPane === 'apps' ? '' : ' hidden') + '>' +
        '<p class="hint ab-pane-hint">Apps connected in this workspace. Add one and choose which of its tools this agent gets. <a href="/config?section=apps">Connect another app</a></p>' +
        '<div id="agentApps"><p class="hint">Loading&hellip;</p></div></div>' +
      '<div class="ab-pane" data-pane="official"' + (abilitiesPane === 'official' ? '' : ' hidden') + '>' +
        '<form id="abilitySearchForm" class="ab-search"><label class="le-search"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input type="search" name="q" placeholder="Search abilities, e.g. gmail" aria-label="Search official abilities"></label><button type="submit">Search</button></form>' +
        '<div id="abilitySearchResults"></div></div>' +
      '<div class="ab-pane" data-pane="private"' + (abilitiesPane === 'private' ? '' : ' hidden') + '>' +
        '<p class="hint ab-pane-hint">Your own abilities, installed in this workspace. <a href="/config?section=abilities#private-abilities">Install more</a></p>' +
        '<div id="abilityPrivateResults"><p class="hint">Loading&hellip;</p></div></div>';
  }

  function abilitiesContentEl() {
    return detail.querySelector('#abilitiesContent');
  }

  // Shared by both the search-results "Install" button and the
  // spec-form submit — same endpoint either way, installAbility itself
  // doesn't distinguish "found via search" from "pasted directly".
  function installAbilitySpec(name, spec, statusEl, btn) {
    if (btn) { btn.disabled = true; }
    statusEl.className = 'hint';
    statusEl.textContent = 'Installing ' + spec + '…';
    fetch('/agents/' + encodeURIComponent(name) + '/abilities', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ spec: spec }),
    })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (result) {
        if (!result.ok) throw new Error(result.body.error || 'request failed');
        // Same "is this dev or serve" distinction the CLI's own
        // add-ability command prints after installing — a web install
        // doesn't splice into an already-running server's in-memory
        // registry any more than the CLI does (see installAbility's own
        // doc comment on why), so the operator needs the same nudge here.
        var message = 'Installed: ' + escapeHtml(result.body.installed.join(', ')) + '. Already running under npx loopengine dev? It becomes active automatically. Running under serve (or nothing yet)? Restart the server to pick it up.';
        var deps = result.body.dependencies || [];
        if (deps.length) {
          // installAbility only ever copies the ability's own files —
          // never touches package.json/node_modules — so a real npm
          // dependency the ability's own tool code imports (e.g. sharp)
          // has to be installed separately, or the tool fails at runtime
          // with an opaque "Cannot find package" the very next time this
          // agent's config is loaded. Surfaced here, loudly, instead of
          // leaving that as a silent trap discovered later — the
          // Installed table below now has its own "Install deps" button
          // for exactly this (see handleAbilityInstallDepsPost).
          message += ' <strong>This ability also needs: <code>' + escapeHtml(deps.join(', ')) + '</code></strong> — use the "Install deps" button below, or run <code>npm install ' + escapeHtml(deps.join(' ')) + '</code> yourself.';
        }
        statusEl.innerHTML = message;
        loadAbilitiesTab(name);
      })
      .catch(function (err) {
        statusEl.className = 'error';
        statusEl.textContent = 'Could not install: ' + err.message;
        if (btn) { btn.disabled = false; }
      });
  }

  // Upgrades an already-installed ability to whatever it currently
  // resolves to — same endpoint upgradeAbility (bin/ability-manager.ts)
  // backs, which three-way merges tool/skill files instead of blindly
  // overwriting a hand-edited one, so a merge conflict is a real,
  // expected outcome here, not an error — surfaced distinctly from a
  // request actually failing.
  function upgradeAbility(name, abilityName, statusEl, btn) {
    if (btn) { btn.disabled = true; }
    statusEl.className = 'hint';
    statusEl.textContent = 'Upgrading ' + abilityName + '…';
    fetch('/agents/' + encodeURIComponent(name) + '/abilities/' + encodeURIComponent(abilityName) + '/upgrade', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (result) {
        if (!result.ok) throw new Error(result.body.error || 'request failed');
        var files = result.body.files || [];
        // added/removed: new rules, and tool files a version dropped (its tools now come from the app's MCP server).
        var updated = files.filter(function (f) { return f.status === 'updated' || f.status === 'added' || f.status === 'removed'; });
        var conflicts = files.filter(function (f) { return f.status === 'conflict'; });
        var message;
        if (!files.length || (!updated.length && !conflicts.length)) {
          message = escapeHtml(abilityName) + ' is already up to date.';
        } else {
          message = 'Upgraded ' + escapeHtml(abilityName) + ': ' + escapeHtml(updated.map(function (f) { return f.path; }).join(', ') || 'no files changed') +
            '. Already running under npx loopengine dev? It becomes active automatically. Running under serve (or nothing yet)? Restart the server to pick it up.';
          if (conflicts.length) {
            message += ' <strong>' + conflicts.length + ' file(s) need resolving by hand: ' + escapeHtml(conflicts.map(function (f) { return f.path; }).join(', ')) + '</strong> — a hand-edited file with upstream changes too, left alone rather than overwritten.';
          }
        }
        statusEl.className = conflicts.length ? 'error' : 'hint';
        statusEl.innerHTML = message;
        loadAbilitiesTab(name);
      })
      .catch(function (err) {
        statusEl.className = 'error';
        statusEl.textContent = 'Could not upgrade: ' + err.message;
        if (btn) { btn.disabled = false; }
      });
  }

  // Runs npm install for an ability's own missing dependencies
  // (handleAbilityInstallDepsPost) — the server reads the dependency
  // list back off this ability's own installed record, not anything
  // this form could tamper with, so there's nothing to pass except
  // which ability. Can take a while (a native module like sharp
  // especially), so the button stays disabled and the status line says
  // so rather than looking hung.
  function installAbilityDeps(name, abilityName, statusEl, btn) {
    if (btn) { btn.disabled = true; }
    statusEl.className = 'hint';
    statusEl.textContent = 'Running npm install for ' + abilityName + '’s dependencies… this can take a minute.';
    fetch('/agents/' + encodeURIComponent(name) + '/abilities/' + encodeURIComponent(abilityName) + '/install-deps', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (result) {
        if (!result.ok) throw new Error(result.body.error || 'request failed');
        var installed = result.body.installed || [];
        statusEl.className = 'hint';
        statusEl.textContent = installed.length
          ? 'Installed: ' + installed.join(', ') + '. Restart the server to pick it up.'
          : abilityName + ' had no dependencies to install.';
        loadAbilitiesTab(name);
      })
      .catch(function (err) {
        statusEl.className = 'error';
        statusEl.textContent = 'Could not install dependencies: ' + err.message;
        if (btn) { btn.disabled = false; }
      });
  }

  // Deletes an ability's tool/skill files and actauth rules
  // (handleAbilityUninstallDelete / bin/ability-manager.ts's own
  // removeAbility). A file hand-modified since install is left in place
  // and reported back as refused rather than silently deleted — the
  // confirm() below offers to retry with force once the operator has
  // seen exactly which files those are, same two-step the CLI itself
  // takes with --force. Always reloads the tab afterward: a partial
  // uninstall (some files refused) still changes what is installed,
  // it just does not remove the ability entirely from provenance.
  function uninstallAbility(name, abilityName, statusEl, btn, force) {
    if (btn) { btn.disabled = true; }
    statusEl.className = 'hint';
    statusEl.textContent = 'Uninstalling ' + abilityName + '...';
    var url = '/agents/' + encodeURIComponent(name) + '/abilities/' + encodeURIComponent(abilityName) + (force ? '?force=true' : '');
    fetch(url, { method: 'DELETE' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (result) {
        if (!result.ok) throw new Error(result.body.error || 'request failed');
        var removed = result.body.removed || [];
        var refused = result.body.refused || [];
        if (refused.length && !force) {
          var retry = confirm(
            abilityName + ': ' + refused.length + ' file(s) were hand-modified since install and left in place (' + refused.join(', ') + '). Remove them anyway?',
          );
          if (retry) {
            uninstallAbility(name, abilityName, statusEl, btn, true);
            return;
          }
        }
        statusEl.className = refused.length ? 'error' : 'hint';
        statusEl.textContent = removed.length
          ? 'Removed ' + removed.join(', ') + '.' + (refused.length ? ' Left in place (hand-modified): ' + refused.join(', ') + '.' : '')
          : 'Nothing removed.';
        if (btn) { btn.disabled = false; }
        loadAbilitiesTab(name);
      })
      .catch(function (err) {
        statusEl.className = 'error';
        statusEl.textContent = 'Could not uninstall: ' + err.message;
        if (btn) { btn.disabled = false; }
      });
  }

  // The workspace's private abilities (installed from the console's
  // Abilities page, core/workspace-abilities.ts), each with Details and
  // Install into this agent. With none, a link to install some there.
  function loadPrivateAbilitiesFor(name, content, installedNames) {
    var el = content.querySelector('#abilityPrivateResults');
    if (!el) return;
    fetch('/abilities/workspace')
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (currentName !== name) return;
        // Connected apps are listed under Apps, above.
        var abilities = (d.abilities || []).filter(function (a) { return !a.app; });
        if (!abilities.length) {
          el.innerHTML = '<div class="ab-empty">No private abilities yet. <a href="/config?section=abilities#private-abilities">Install one for the workspace</a>, then add it here.</div>';
          return;
        }
        el.innerHTML = abGrid(abilities.map(function (a) { return renderAbilitySearchResultRow(a, installedNames, a.spec); }));
        var installBtns = el.querySelectorAll('.ability-install-btn');
        for (var i = 0; i < installBtns.length; i++) {
          installBtns[i].addEventListener('click', function (ev) {
            installAbilitySpec(name, ev.currentTarget.dataset.spec, content.querySelector('#abilityInstallStatus'), ev.currentTarget);
          });
        }
      })
      .catch(function (err) { el.innerHTML = '<p class="error">Could not list private abilities: ' + escapeHtml(err.message) + '</p>'; });
  }

  // Shared by the initial (empty-query) load right after the tab opens
  // and the search form's own submit — the empty-query case is just
  // "list every published ability" (the keyword filter alone, no extra
  // search text), so an operator sees what's out there immediately
  // instead of having to search for something before anything shows up.
  function runAbilitySearch(name, q, content, resultsEl, installedNames) {
    resultsEl.innerHTML = '<p class="hint">Loading&hellip;</p>';
    fetch('/agents/' + encodeURIComponent(name) + '/abilities/search' + (q ? '?q=' + encodeURIComponent(q) : ''))
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (result) {
        if (!result.ok) throw new Error(result.body.error || 'search failed');
        var results = result.body.results || [];
        resultsEl.innerHTML = results.length
          ? abGrid(results.map(function (pkg) { return renderAbilitySearchResultRow(pkg, installedNames); }))
          : '<div class="ab-empty">No official abilities found.</div>';
        var installBtns = resultsEl.querySelectorAll('.ability-install-btn');
        for (var i = 0; i < installBtns.length; i++) {
          installBtns[i].addEventListener('click', function (ev2) {
            var btn = ev2.currentTarget;
            installAbilitySpec(name, btn.dataset.spec, content.querySelector('#abilityInstallStatus'), btn);
          });
        }
      })
      .catch(function (err) {
        resultsEl.innerHTML = '<p class="error">' + escapeHtml(err.message) + '</p>';
      });
  }

  function wireAbilitiesHandlers(name, installedNames) {
    var content = abilitiesContentEl();
    if (!content) return;

    // Details buttons anywhere in the tab, including search results that
    // arrive later. The tab's container outlives each redraw, so wired once.
    if (!content.dataset.detailsWired) {
      content.dataset.detailsWired = '1';
      content.addEventListener('click', function (ev) {
        var btn = ev.target.closest && ev.target.closest('.ability-details-btn');
        if (btn) leShell.toggleAbilityDetails(btn);
      });
    }

    var upgradeStatusEl = content.querySelector('#abilityUpgradeStatus');
    var upgradeBtns = content.querySelectorAll('.ability-upgrade-btn');
    for (var u = 0; u < upgradeBtns.length; u++) {
      upgradeBtns[u].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        upgradeAbility(name, btn.dataset.name, upgradeStatusEl, btn);
      });
    }

    var installDepsBtns = content.querySelectorAll('.ability-install-deps-btn');
    for (var d = 0; d < installDepsBtns.length; d++) {
      installDepsBtns[d].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        installAbilityDeps(name, btn.dataset.name, upgradeStatusEl, btn);
      });
    }

    var uninstallBtns = content.querySelectorAll('.ability-uninstall-btn');
    for (var r = 0; r < uninstallBtns.length; r++) {
      uninstallBtns[r].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        var abilityName = btn.dataset.name;
        if (!confirm('Remove ' + abilityName + ' from this agent? This deletes its tool and skill files and permission rules here.')) return;
        uninstallAbility(name, abilityName, upgradeStatusEl, btn, false);
      });
    }

    var searchForm = content.querySelector('#abilitySearchForm');
    var resultsEl = content.querySelector('#abilitySearchResults');
    if (searchForm && resultsEl) {
      searchForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var q = new FormData(searchForm).get('q');
        runAbilitySearch(name, q, content, resultsEl, installedNames);
      });
      // List every published ability immediately, not just after the
      // operator explicitly searches for something.
      runAbilitySearch(name, '', content, resultsEl, installedNames);
    }
    loadPrivateAbilitiesFor(name, content, installedNames);
    loadAgentApps(name, content);
    // Add more: one list at a time.
    content.querySelectorAll('[data-ab-pane]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        abilitiesPane = btn.dataset.abPane;
        abilitiesPanePicked = true;
        content.querySelectorAll('[data-ab-pane]').forEach(function (b) { b.setAttribute('aria-selected', String(b === btn)); });
        content.querySelectorAll('.ab-pane').forEach(function (p) { p.hidden = p.dataset.pane !== abilitiesPane; });
      });
    });
  }

  // ---- Apps: a connected app's tools for this agent ----
  // The workspace's connected apps (the console's Apps page). Adding one,
  // or Choose tools on one already added, opens a picker: each tool with a
  // checkbox and this agent's permission for it; Save installs the app
  // with just those tools, or changes the agent's choice.

  var agentApps = { name: null, connected: [], pickers: {} };
  var DECISION_NAMES = { allow: 'Allow', ask: 'Ask me', deny: 'Never' };

  function loadAgentApps(name, content) {
    var el = content.querySelector('#agentApps');
    if (!el) return;
    if (agentApps.name !== name) agentApps = { name: name, connected: [], pickers: {} };
    fetch('/config/apps', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (currentName !== name) return;
        agentApps.connected = d.connected || [];
        // The catalog: each app's logo, category and what it does.
        agentApps.catalog = d.apps || [];
        agentApps.canChange = Boolean(d.canConnect);
        if (!agentApps.connected.length && !abilitiesPanePicked && abilitiesPane === 'apps') {
          var official = content.querySelector('[data-ab-pane="official"]');
          if (official) { official.click(); abilitiesPanePicked = false; }
        }
        renderAgentApps();
      })
      .catch(function (err) { el.innerHTML = '<p class="error">Could not list apps: ' + escapeHtml(err.message) + '</p>'; });
    if (!content.dataset.appsWired) {
      content.dataset.appsWired = '1';
      content.addEventListener('click', onAgentAppsClick);
      content.addEventListener('change', onAgentAppsChange);
      content.addEventListener('input', onAgentAppsInput);
    }
  }

  function renderAgentApps() {
    var content = abilitiesContentEl();
    var el = content && content.querySelector('#agentApps');
    if (!el) return;
    var name = agentApps.name;
    if (!agentApps.connected.length) {
      el.innerHTML = '<div class="ab-empty">No apps connected yet. <a href="/config?section=apps">Connect one on the Apps page</a>, then add it here.</div>';
      return;
    }
    var notice = agentApps.notice ? '<p class="' + (agentApps.noticeBad ? 'error' : 'hint') + ' app-pick-notice">' + escapeHtml(agentApps.notice) + '</p>' : '';
    // Those on this agent first, plainly marked; each with what it is and
    // its tools (Details), like an ability's card.
    var catalog = agentApps.catalog || [];
    var sorted = agentApps.connected.slice().sort(function (a, b) { return Number(b.agents.indexOf(name) !== -1) - Number(a.agents.indexOf(name) !== -1) || a.title.localeCompare(b.title); });
    el.innerHTML = notice + abGrid(sorted.map(function (c) {
      var added = c.agents.indexOf(name) !== -1;
      var open = agentApps.pickers[c.ability];
      var entry = catalog.filter(function (a) { return a.id === c.id || a.url === c.url; })[0] || {};
      var icon = entry.icon ? '<img class="ab-app-icon" src="' + escapeHtml(entry.icon) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' + AB_ICON_APP : AB_ICON_APP;
      var n = (c.tools || []).length;
      var sub = [entry.category, n ? n + ' tool' + (n === 1 ? '' : 's') : ''].filter(Boolean).join(DOT);
      var button = added || open
        ? '<button type="button" class="app-pick-open" data-ability="' + escapeHtml(c.ability) + '">' + (open ? 'Close' : 'Choose tools') + '</button>'
        : '<button type="button" class="app-add primary" data-ability="' + escapeHtml(c.ability) + '" data-title="' + escapeHtml(c.title) + '"' + (agentApps.adding === c.ability ? ' disabled' : '') + '>' + (agentApps.adding === c.ability ? 'Adding' + String.fromCharCode(8230) : 'Add') + '</button>';
      var card = abCard(icon, escapeHtml(c.title), escapeHtml(sub || c.ability), escapeHtml(entry.description || ''),
        added ? ADDED_CHIP : '',
        '<button type="button" class="ability-details-btn" data-spec="' + escapeHtml(c.spec) + '" data-agent="' + escapeHtml(name) + '">Details</button>' + button,
        open ? pickerHtml(c.ability) : '');
      return added ? card.replace('<div class="ab-card"', '<div class="ab-card is-added"') : card;
    }));
  }

  function pickerHtml(ability) {
    var p = agentApps.pickers[ability];
    if (p.error) return '<div class="app-pick"><p class="error" style="margin:0">' + escapeHtml(p.error) + '</p></div>';
    if (!p.tools) return '<div class="app-pick"><p class="hint" style="margin:0">Asking the app for its tools' + String.fromCharCode(8230) + '</p></div>';
    var chosen = p.tools.filter(function (t) { return t.selected; }).length;
    var f = (p.filter || '').toLowerCase();
    var shown = p.tools.filter(function (t) { return !f || (t.remote + ' ' + t.description).toLowerCase().indexOf(f) !== -1; });
    var disabled = agentApps.canChange && !p.busy ? '' : ' disabled';
    return '<div class="app-pick">' +
      '<p class="hint" style="margin:0">' + (p.installed ? 'The tools this agent can use' : 'All its tools are selected') + ', and what each may do on its own: Allow runs it, Ask me waits for your OK, Never blocks it. Each starts at the app' + String.fromCharCode(8217) + 's default: read-only tools run on their own, the rest ask you first. A workflow' + String.fromCharCode(8217) + 's runs are offered only the tools it uses.</p>' +
      '<div class="app-pick-bar">' +
        (p.tools.length > 12 ? '<input type="search" class="app-pick-filter" data-ability="' + escapeHtml(ability) + '" placeholder="Filter tools" value="' + escapeHtml(p.filter || '') + '" aria-label="Filter tools">' : '') +
        '<button type="button" class="app-pick-all" data-ability="' + escapeHtml(ability) + '"' + disabled + '>Select all</button>' +
        '<button type="button" class="app-pick-readonly" data-ability="' + escapeHtml(ability) + '"' + disabled + '>Select read-only tools</button>' +
        '<button type="button" class="app-pick-none" data-ability="' + escapeHtml(ability) + '"' + disabled + '>Clear</button>' +
        '<span class="hint">' + chosen + ' of ' + p.tools.length + ' selected' + (chosen > 20 ? '. Chat with the agent sees every one of them; its workflows, only those they use.' : '') + '</span>' +
      '</div>' +
      '<div class="app-pick-list">' + shown.map(function (t) {
        return '<label class="app-pick-tool"><input type="checkbox" class="app-pick-check" data-ability="' + escapeHtml(ability) + '" data-tool="' + escapeHtml(t.remote) + '"' + (t.selected ? ' checked' : '') + disabled + '>' +
          '<span><code>' + escapeHtml(t.name) + '</code> ' +
            '<select class="app-pick-decision" data-ability="' + escapeHtml(ability) + '" data-tool="' + escapeHtml(t.remote) + '" aria-label="Permission for ' + escapeHtml(t.name) + '"' + disabled + '>' +
              ['allow', 'ask', 'deny'].map(function (d) { return '<option value="' + d + '"' + (d === t.decision ? ' selected' : '') + '>' + DECISION_NAMES[d] + '</option>'; }).join('') + '</select>' +
            (t.destructive ? ' <span class="hint">destructive</span>' : t.readOnly ? ' <span class="hint">read-only</span>' : '') +
            (t.description ? '<span class="hint app-pick-desc">' + escapeHtml(t.description) + '</span>' : '') +
          '</span></label>';
      }).join('') + '</div>' +
      '<div class="app-pick-bar"><button type="button" class="app-pick-save" data-ability="' + escapeHtml(ability) + '"' + (chosen && !p.busy && agentApps.canChange ? '' : ' disabled') + '>' + (p.installed ? 'Save' : 'Add with ' + chosen + ' tool' + (chosen === 1 ? '' : 's')) + '</button>' +
        (agentApps.canChange ? '' : leShell.adminNote('Changing an agent' + String.fromCharCode(8217) + 's tools needs <code>LOOPENGINE_ADMIN_AUTH</code> set.')) +
        (p.message ? '<span class="' + (p.messageBad ? 'error' : 'hint') + '">' + escapeHtml(p.message) + '</span>' : '') + '</div>' +
      '</div>';
  }

  function pickerTool(ability, remote) {
    var tools = agentApps.pickers[ability].tools;
    for (var i = 0; i < tools.length; i++) if (tools[i].remote === remote) return tools[i];
    return null;
  }

  function openPicker(ability) {
    var name = agentApps.name;
    agentApps.pickers[ability] = { tools: null, filter: '' };
    renderAgentApps();
    fetch('/agents/' + encodeURIComponent(name) + '/apps/' + encodeURIComponent(ability), { cache: 'no-store' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) {
        var p = agentApps.pickers[ability];
        if (!p || agentApps.name !== name) return;
        if (!r.ok) p.error = r.body.error || 'Could not list its tools.';
        else { p.tools = r.body.tools; p.installed = r.body.installed; }
        renderAgentApps();
      })
      .catch(function (err) { var p = agentApps.pickers[ability]; if (p) { p.error = err.message; renderAgentApps(); } });
  }

  function savePicker(ability) {
    var name = agentApps.name;
    var p = agentApps.pickers[ability];
    var tools = p.tools.filter(function (t) { return t.selected; }).map(function (t) { return { remote: t.remote, decision: t.decision }; });
    p.busy = true;
    p.message = 'Saving' + String.fromCharCode(8230);
    p.messageBad = false;
    renderAgentApps();
    fetch('/agents/' + encodeURIComponent(name) + '/apps/' + encodeURIComponent(ability), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tools: tools }) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) {
        p.busy = false;
        if (!r.ok) { p.message = r.body.error || 'Could not save.'; p.messageBad = true; renderAgentApps(); return; }
        delete agentApps.pickers[ability];
        // Its workflows that were offered every tool now keep to theirs.
        var kept = r.body.workflowsKept || [];
        agentApps.notice = kept.length ? (kept.length === 1 ? 'Its workflow ' + kept[0] + ' keeps' : kept.length + ' of its workflows keep') + ' the tools ' + (kept.length === 1 ? 'it' : 'they') + ' had, so the new ones aren' + String.fromCharCode(8217) + 't sent with their runs. Offer them, or narrow a workflow to what it needs, on its Workflow tab.' : '';
        // The Installed table and the counts change too.
        loadAbilitiesTab(name);
      })
      .catch(function (err) { p.busy = false; p.message = err.message; p.messageBad = true; renderAgentApps(); });
  }

  // Adds an app with all its tools at their default permissions, in one
  // click (PUT { all: true }).
  function addApp(ability, title) {
    var name = agentApps.name;
    agentApps.adding = ability;
    agentApps.notice = '';
    renderAgentApps();
    fetch('/agents/' + encodeURIComponent(name) + '/apps/' + encodeURIComponent(ability), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ all: true }) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) {
        agentApps.adding = null;
        if (!r.ok) { agentApps.notice = 'Could not add ' + (title || ability) + ': ' + (r.body.error || 'unknown error'); agentApps.noticeBad = true; renderAgentApps(); return; }
        var n = (r.body.tools || []).filter(function (t) { return t.selected; }).length;
        var kept = r.body.workflowsKept || [];
        agentApps.noticeBad = false;
        agentApps.notice = 'Added ' + (title || ability) + ' with ' + n + ' tool' + (n === 1 ? '' : 's') + ' (read-only ones run on their own, the rest ask you first). Choose tools to change them.' +
          (kept.length ? ' ' + (kept.length === 1 ? 'Its workflow ' + kept[0] + ' keeps' : kept.length + ' of its workflows keep') + ' the tools ' + (kept.length === 1 ? 'it' : 'they') + ' had, so the new ones aren' + String.fromCharCode(8217) + 't sent with their runs.' : '');
        loadAbilitiesTab(name);
      })
      .catch(function (err) { agentApps.adding = null; agentApps.notice = err.message; agentApps.noticeBad = true; renderAgentApps(); });
  }

  function onAgentAppsClick(ev) {
    var t = ev.target;
    if (!t.dataset || !t.dataset.ability) return;
    var ability = t.dataset.ability;
    if (t.classList.contains('app-add')) {
      addApp(ability, t.dataset.title || ability);
    } else if (t.classList.contains('app-pick-open')) {
      if (agentApps.pickers[ability]) { delete agentApps.pickers[ability]; renderAgentApps(); }
      else openPicker(ability);
    } else if (t.classList.contains('app-pick-readonly') || t.classList.contains('app-pick-none') || t.classList.contains('app-pick-all')) {
      var readOnly = t.classList.contains('app-pick-readonly');
      var every = t.classList.contains('app-pick-all');
      agentApps.pickers[ability].tools.forEach(function (tool) { tool.selected = every || (readOnly ? tool.default === 'allow' : false); });
      renderAgentApps();
    } else if (t.classList.contains('app-pick-save')) {
      savePicker(ability);
    }
  }

  function onAgentAppsChange(ev) {
    var t = ev.target;
    if (!t.dataset || !t.dataset.tool || !agentApps.pickers[t.dataset.ability]) return;
    var tool = pickerTool(t.dataset.ability, t.dataset.tool);
    if (!tool) return;
    if (t.classList.contains('app-pick-check')) tool.selected = t.checked;
    if (t.classList.contains('app-pick-decision')) { tool.decision = t.value; tool.selected = true; }
    renderAgentApps();
  }

  function onAgentAppsInput(ev) {
    var t = ev.target;
    if (!t.classList.contains('app-pick-filter')) return;
    agentApps.pickers[t.dataset.ability].filter = t.value;
    renderAgentApps();
    var again = abilitiesContentEl().querySelector('.app-pick-filter[data-ability="' + t.dataset.ability + '"]');
    if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
  }

  function applyAbilitiesConfig(name, data) {
    var content = abilitiesContentEl();
    if (!content) return;
    content.innerHTML = renderAbilitiesConfigHtml(data);
    var installedNames = (data.abilities || []).map(function (a) { return a.name; });
    // Keeps the tab badge right after an install or uninstall here.
    leShell.setCount('abilities', installedNames.length);
    wireAbilitiesHandlers(name, installedNames);
    abilitiesLoadedFor = name;
  }

  function loadAbilitiesTab(name) {
    var content = abilitiesContentEl();
    if (!content) return;
    content.innerHTML = '<p class="hint">Loading&hellip;</p>';
    fetch('/agents/' + encodeURIComponent(name) + '/abilities')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (currentName !== name) return;
        applyAbilitiesConfig(name, data);
      })
      .catch(function (err) {
        if (currentName !== name) return;
        content.innerHTML = '<p class="error">Could not load abilities: ' + escapeHtml(err.message) + '</p>';
      });
  }

  // ---- Skills tab: editable — add/edit/delete SKILL.md files via
  // skills-admin.ts, restricted (see that file's own doc comment) to
  // flat, non-nested skill ids. Unlike the Tools tab's Gateway Tools
  // section, this doesn't need its own lazy-loaded endpoint — cfg.skills
  // (SkillGarden's own index: name + description, no body) is already
  // free from the same /config fetch that opened the agent; only Edit
  // needs a further per-skill GET, to pull the body that index doesn't
  // carry. ----

  // A skill that's a workflow is labelled, and its Edit opens the workflow
  // editor: its instructions are one text there, with its title,
  // description and parameters.
  function renderSkillCard(s) {
    return '<div class="source">' +
      '<div class="source-head">' +
        '<h4>' + escapeHtml(s.name) + (s.workflow ? ' <span class="le-pill accent">Workflow</span>' : '') + '</h4>' +
        '<span>' +
          (s.workflow
            ? '<button type="button" class="edit-workflow-skill-btn" data-id="' + escapeHtml(s.name) + '" title="Edit it as a workflow, on the Workflows tab">Edit</button> '
            : '<button type="button" class="edit-skill-btn" data-id="' + escapeHtml(s.name) + '">Edit</button> ') +
          '<button type="button" class="delete-btn delete-skill-btn" data-id="' + escapeHtml(s.name) + '" title="Delete this skill" aria-label="Delete this skill">Delete</button>' +
        '</span>' +
      '</div>' +
      '<p class="hint">' + escapeHtml(s.description) + '</p>' +
      '</div>';
  }

  function renderSkillsTabHtml(cfg) {
    var listHtml = cfg.skills.length ? cfg.skills.map(renderSkillCard).join('') : '<p class="hint">No skills yet.</p>';
    // Under Settings' own Skills heading: no second one.
    return '<section><div id="skillList">' + listHtml + '</div></section>' +
      '<section><button type="button" class="open-skill-form">Add a skill</button>' +
      editDialogHtml('<h3 id="skillFormHeading">Add a skill</h3>', '<p>Know-how the agent opens when a request matches its description.</p>',
        '<form class="add-source" id="skillForm">' +
          '<label>Id <span class="hint">(lowercase, hyphen-separated — becomes the SKILL.md folder name; nested skills aren\\'t editable here)</span>' +
            '<input name="id" id="skillIdInput" required pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="summarize-files">' +
          '</label>' +
          '<label>Description <span class="hint">(what should make the agent reach for this? newlines are collapsed to spaces on save)</span>' +
            '<textarea name="description" id="skillDescInput" required></textarea>' +
          '</label>' +
          '<div class="body-field">' +
            '<div class="body-field-head">' +
              '<span>Body <span class="hint">(markdown)</span></span>' +
              '<span class="md-toggle">' +
                '<button type="button" class="md-toggle-btn active" id="skillBodyWriteBtn">Write</button>' +
                '<button type="button" class="md-toggle-btn" id="skillBodyPreviewBtn">Preview</button>' +
              '</span>' +
            '</div>' +
            '<textarea name="body" id="skillBodyInput" required></textarea>' +
            '<div class="markdown-body" id="skillBodyPreview" style="display:none"></div>' +
          '</div>' +
          '<div id="skillFormError" class="error"></div>' +
          '<div class="ed-actions"><button type="button" id="skillCancelBtn" data-dialog-cancel style="display:none">Cancel</button><button type="submit" id="skillSubmitBtn" class="primary">Add</button></div>' +
        '</form>') + '</section>';
  }

  function skillsPanelEl() {
    return detail.querySelector('[data-tab-panel="skills"]');
  }

  function wireSkillsHandlers(name) {
    var panel = skillsPanelEl();
    if (!panel) return;
    var editingSkillId = null;

    // Write/Preview toggle for the Body field — same idea as GitHub's own
    // issue/PR editor: the textarea and the rendered preview show/hide
    // each other, the textarea's value is the only source of truth (the
    // preview is just a render of it on demand, not a second place edits
    // could get made), so switching back to Write can never lose anything
    // typed before switching to Preview.
    var bodyTextarea = panel.querySelector('#skillBodyInput');
    var bodyPreview = panel.querySelector('#skillBodyPreview');
    var bodyWriteBtn = panel.querySelector('#skillBodyWriteBtn');
    var bodyPreviewBtn = panel.querySelector('#skillBodyPreviewBtn');

    function showBodyWrite() {
      bodyTextarea.style.display = '';
      bodyPreview.style.display = 'none';
      bodyWriteBtn.classList.add('active');
      bodyPreviewBtn.classList.remove('active');
    }
    function showBodyPreview() {
      bodyPreview.innerHTML = renderMarkdownPreview(bodyTextarea.value);
      bodyTextarea.style.display = 'none';
      bodyPreview.style.display = 'block';
      bodyPreviewBtn.classList.add('active');
      bodyWriteBtn.classList.remove('active');
    }
    bodyWriteBtn.addEventListener('click', showBodyWrite);
    bodyPreviewBtn.addEventListener('click', showBodyPreview);

    function resetSkillForm() {
      var form = panel.querySelector('#skillForm');
      form.reset();
      panel.querySelector('#skillIdInput').disabled = false;
      panel.querySelector('#skillFormHeading').textContent = 'Add a skill';
      panel.querySelector('#skillSubmitBtn').textContent = 'Add';
      panel.querySelector('#skillCancelBtn').style.display = 'none';
      panel.querySelector('#skillFormError').textContent = '';
      editingSkillId = null;
      showBodyWrite();
    }

    var deleteButtons = panel.querySelectorAll('.delete-skill-btn');
    for (var i = 0; i < deleteButtons.length; i++) {
      deleteButtons[i].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        var id = btn.getAttribute('data-id');
        if (!confirm('Delete skill "' + id + '"? This removes its SKILL.md.')) return;
        btn.disabled = true;
        fetch('/agents/' + encodeURIComponent(name) + '/skills/' + encodeURIComponent(id), { method: 'DELETE' })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (result) {
            if (!result.ok) throw new Error(result.body.error || 'request failed');
            refreshSkillsDependentPanels(name);
          })
          .catch(function (err) {
            alert('Could not delete: ' + err.message);
            btn.disabled = false;
          });
      });
    }

    var workflowEditButtons = panel.querySelectorAll('.edit-workflow-skill-btn');
    for (var we = 0; we < workflowEditButtons.length; we++) {
      workflowEditButtons[we].addEventListener('click', function (ev) {
        pendingWorkflowEdit = ev.currentTarget.getAttribute('data-id');
        switchTab('workflows');
        openPendingWorkflowEdit();
      });
    }

    var editButtons = panel.querySelectorAll('.edit-skill-btn');
    for (var i = 0; i < editButtons.length; i++) {
      editButtons[i].addEventListener('click', function (ev) {
        var id = ev.currentTarget.getAttribute('data-id');
        var errorEl = panel.querySelector('#skillFormError');
        errorEl.textContent = '';
        fetch('/agents/' + encodeURIComponent(name) + '/skills/' + encodeURIComponent(id))
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (result) {
            if (!result.ok) throw new Error(result.body.error || 'request failed');
            panel.querySelector('#skillIdInput').value = result.body.id;
            panel.querySelector('#skillIdInput').disabled = true;
            panel.querySelector('#skillDescInput').value = result.body.description;
            panel.querySelector('#skillBodyInput').value = result.body.body;
            panel.querySelector('#skillFormHeading').textContent = 'Edit skill "' + result.body.id + '"';
            panel.querySelector('#skillSubmitBtn').textContent = 'Save';
            panel.querySelector('#skillCancelBtn').style.display = '';
            editingSkillId = result.body.id;
            showBodyWrite();
            openEditDialog(panel.querySelector('#skillForm'));
          })
          .catch(function (err) {
            errorEl.textContent = 'Could not load skill: ' + err.message;
          });
      });
    }

    panel.querySelector('#skillCancelBtn').addEventListener('click', resetSkillForm);
    panel.querySelector('.open-skill-form').addEventListener('click', function () {
      resetSkillForm();
      openEditDialog(panel.querySelector('#skillForm'));
      panel.querySelector('#skillIdInput').focus();
    });

    var form = panel.querySelector('#skillForm');
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var errorEl = panel.querySelector('#skillFormError');
      errorEl.textContent = '';
      var data = new FormData(form);
      // writeSkill (both routes go through the same PUT) creates-or-
      // replaces — so "Add" with an id that already exists just
      // overwrites it, same as editing it directly would.
      var id = editingSkillId || data.get('id');
      var submitBtn = panel.querySelector('#skillSubmitBtn');
      submitBtn.disabled = true;
      fetch('/agents/' + encodeURIComponent(name) + '/skills/' + encodeURIComponent(id), {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ description: data.get('description'), body: data.get('body') }),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (result) {
          if (!result.ok) throw new Error(result.body.error || 'request failed');
          refreshSkillsDependentPanels(name);
        })
        .catch(function (err) {
          errorEl.textContent = err.message;
          submitBtn.disabled = false;
        });
    });
  }

  // ---- Tools tab: three sections, one per where a tool actually comes
  // from -- Local tools (agents/name/tools/), Agent as Tools (subagents,
  // via agentAsTool), and Gateway Tools (gateway-tools.ts's registry,
  // this section ported from the old standalone /agents/gateway-tools
  // page). Local tools/Agent as Tools render immediately from cfg --
  // already fetched to open the agent at all, no extra cost. Gateway
  // Tools alone loads lazily, only once this tab is opened (see
  // loadGatewayTab): unlike the other two, resolving it means actually
  // connecting to each registered source (see gateway-tools.ts's
  // describeGatewayTools), a real cost not worth paying up front. ----

  function renderToolsTabHtml(cfg) {
    // Under Settings' own Tools heading: its tools straight away, then
    // Composio's and its subagents, which keep headings of their own.
    return '<section>' + renderLocalTools(cfg.localTools) +
      '<div class="admin-subsection"><button type="button" class="open-http-tool-form">Create an HTTP tool</button>' +
        editDialogHtml('<h3 id="httpToolFormHeading">Create an HTTP tool</h3>', '<p>A tool that calls a web address, with the fields the agent fills in.</p>', renderHttpToolFormHtml()) + '</div>' +
      '</section>' +
      // Shown only for an agent that already has Composio tools
      // (gateway-tools.yml): see applyGatewaySources.
      '<section id="gatewayToolsSection" style="display:none">' +
        '<h3>From Composio <button type="button" id="gatewayToolsRefreshBtn" class="hint-btn">Refresh</button></h3>' +
        '<div id="gatewayToolsContent"><p class="hint">Loading&hellip;</p></div>' +
      '</section>' +
      '<section><h3>Subagents (' + cfg.agentAsTools.length + ')</h3>' + renderTools(cfg.agentAsTools) + '</section>';
  }

  // ---- Create an HTTP tool: generates a real agents/:name/tools/<tool>.ts
  // file from this form (loopengine's own createHttpTool), never arbitrary
  // code — only one shape, a parameterized HTTP call. See
  // web/http-tool-admin.ts's own header comment for why this is the line
  // this repo draws instead of, say, storing code in a SKILL.md and
  // executing it at request time. ----

  var httpToolFieldRowCount = 0;
  var httpToolHeaderRowCount = 0;

  function renderHttpToolFieldRow(index) {
    return '<div class="http-tool-field-row" data-row="' + index + '">' +
      '<input type="text" class="http-tool-field-name" placeholder="field_name" pattern="[a-zA-Z_][a-zA-Z0-9_]*">' +
      '<select class="http-tool-field-type">' +
        '<option value="string">string</option>' +
        '<option value="number">number</option>' +
        '<option value="boolean">boolean</option>' +
      '</select>' +
      '<input type="text" class="http-tool-field-description" placeholder="description (optional)">' +
      '<label class="http-tool-inline-label"><input type="checkbox" class="http-tool-field-required" checked> required</label>' +
      '<button type="button" class="delete-btn http-tool-remove-row" title="Remove this field" aria-label="Remove this field">Delete</button>' +
      '</div>';
  }

  function renderHttpToolHeaderRow(index) {
    return '<div class="http-tool-header-row" data-row="' + index + '">' +
      '<input type="text" class="http-tool-header-key" placeholder="Header-Name">' +
      '<input type="text" class="http-tool-header-value" placeholder="value, {field}, or {{ENV_VAR}}">' +
      '<button type="button" class="delete-btn http-tool-remove-row" title="Remove this header" aria-label="Remove this header">Delete</button>' +
      '</div>';
  }

  function renderHttpToolFormHtml() {
    httpToolFieldRowCount = 0;
    httpToolHeaderRowCount = 0;
    return '<form class="add-source" id="httpToolForm">' +
      '<label>Name <span class="hint">(snake_case, e.g. lookup_order_status)</span>' +
        '<input type="text" name="name" id="httpToolNameInput" required pattern="[a-z][a-z0-9_]*" placeholder="lookup_order_status">' +
      '</label>' +
      '<label>Description' +
        '<textarea name="description" id="httpToolDescriptionInput" required placeholder="What this tool does"></textarea>' +
      '</label>' +
      '<label>Fields' +
        '<div id="httpToolFieldRows"></div>' +
        '<button type="button" id="httpToolAddFieldBtn" class="hint-btn">Add field</button>' +
      '</label>' +
      '<label>Method &amp; URL <span class="hint">(use {field} for a field defined above)</span>' +
        '<div class="http-tool-method-url">' +
          '<select name="method">' +
            '<option value="GET">GET</option>' +
            '<option value="POST">POST</option>' +
            '<option value="PUT">PUT</option>' +
            '<option value="PATCH">PATCH</option>' +
            '<option value="DELETE">DELETE</option>' +
          '</select>' +
          '<input type="text" name="url" required placeholder="https://api.example.com/orders/{orderId}">' +
        '</div>' +
      '</label>' +
      '<label>Headers <span class="hint">(a value may reference {field} or {{ENV_VAR}} &mdash; never paste a real secret here)</span>' +
        '<div id="httpToolHeaderRows"></div>' +
        '<button type="button" id="httpToolAddHeaderBtn" class="hint-btn">Add header</button>' +
      '</label>' +
      '<label class="http-tool-inline-label"><input type="checkbox" name="sendFieldsAsJsonBody"> Send fields as a JSON body (POST/PUT/PATCH only)</label>' +
      '<label class="http-tool-inline-label"><input type="checkbox" name="safe"> Only reads data <span class="hint">(changes nothing: it runs in test runs, and alongside other calls)</span></label>' +
      '<label>Response JSON path <span class="hint">(optional &mdash; e.g. data.status; leave blank to return the raw response text)</span>' +
        '<input type="text" name="responseJsonPath" placeholder="data.status">' +
      '</label>' +
      '<label id="httpToolDecisionField">Grant permission <span class="hint">(optional &mdash; leave blank to leave this tool at actauth&#39;s own default, typically deny)</span>' +
        '<select name="decision">' +
          '<option value="">(leave unset)</option>' +
          '<option value="allow">allow</option>' +
          '<option value="ask">ask</option>' +
          '<option value="deny">deny</option>' +
        '</select>' +
      '</label>' +
      '<div id="httpToolError" class="error"></div>' +
      '<div class="ed-actions"><button type="button" id="httpToolCancelBtn" data-dialog-cancel style="display:none">Cancel</button><button type="submit" id="httpToolSubmitBtn" class="primary">Create tool</button></div>' +
      '</form>';
  }

  function wireHttpToolRemoveButton(row) {
    var btn = row.querySelector('.http-tool-remove-row');
    btn.addEventListener('click', function () {
      row.parentNode.removeChild(row);
    });
  }

  function wireHttpToolFormHandlers(name) {
    var form = detail.querySelector('#httpToolForm');
    if (!form) return;

    var fieldRows = detail.querySelector('#httpToolFieldRows');
    var headerRows = detail.querySelector('#httpToolHeaderRows');
    var addFieldBtn = detail.querySelector('#httpToolAddFieldBtn');
    var addHeaderBtn = detail.querySelector('#httpToolAddHeaderBtn');
    var errorEl = detail.querySelector('#httpToolError');
    var submitBtn = detail.querySelector('#httpToolSubmitBtn');
    var cancelBtn = detail.querySelector('#httpToolCancelBtn');
    var nameInput = detail.querySelector('#httpToolNameInput');
    var decisionField = detail.querySelector('#httpToolDecisionField');
    var headingEl = detail.querySelector('#httpToolFormHeading');
    // Non-null only while editing an existing tool — the name field is
    // disabled then (renaming isn't supported, see updateHttpTool's own
    // doc comment), so the submitted name always has to come from here,
    // never from the (excluded-from-FormData) disabled input.
    var editingHttpToolName = null;

    addFieldBtn.addEventListener('click', function () {
      fieldRows.insertAdjacentHTML('beforeend', renderHttpToolFieldRow(httpToolFieldRowCount++));
      wireHttpToolRemoveButton(fieldRows.lastElementChild);
    });
    addHeaderBtn.addEventListener('click', function () {
      headerRows.insertAdjacentHTML('beforeend', renderHttpToolHeaderRow(httpToolHeaderRowCount++));
      wireHttpToolRemoveButton(headerRows.lastElementChild);
    });

    // Repopulates the (blank, create-mode-shaped) form from a saved spec
    // — same field/header row-building addFieldBtn/addHeaderBtn already
    // do, just filled in immediately instead of left blank for typing.
    function populateHttpToolForm(spec) {
      nameInput.value = spec.name;
      form.querySelector('#httpToolDescriptionInput').value = spec.description;

      fieldRows.innerHTML = '';
      for (var i = 0; i < spec.fields.length; i++) {
        var f = spec.fields[i];
        fieldRows.insertAdjacentHTML('beforeend', renderHttpToolFieldRow(httpToolFieldRowCount++));
        var row = fieldRows.lastElementChild;
        row.querySelector('.http-tool-field-name').value = f.name;
        row.querySelector('.http-tool-field-type').value = f.type;
        row.querySelector('.http-tool-field-description').value = f.description || '';
        row.querySelector('.http-tool-field-required').checked = f.required;
        wireHttpToolRemoveButton(row);
      }

      form.querySelector('[name="method"]').value = spec.method;
      form.querySelector('[name="url"]').value = spec.url;

      headerRows.innerHTML = '';
      for (var j = 0; j < spec.headers.length; j++) {
        var h = spec.headers[j];
        headerRows.insertAdjacentHTML('beforeend', renderHttpToolHeaderRow(httpToolHeaderRowCount++));
        var hrow = headerRows.lastElementChild;
        hrow.querySelector('.http-tool-header-key').value = h.key;
        hrow.querySelector('.http-tool-header-value').value = h.value;
        wireHttpToolRemoveButton(hrow);
      }

      form.querySelector('[name="sendFieldsAsJsonBody"]').checked = spec.sendFieldsAsJsonBody;
      form.querySelector('[name="safe"]').checked = spec.safe === true;
      form.querySelector('[name="responseJsonPath"]').value = spec.responseJsonPath || '';
    }

    function resetHttpToolForm() {
      form.reset();
      fieldRows.innerHTML = '';
      headerRows.innerHTML = '';
      nameInput.disabled = false;
      if (headingEl) headingEl.textContent = 'Create an HTTP tool';
      submitBtn.textContent = 'Create tool';
      cancelBtn.style.display = 'none';
      decisionField.style.display = '';
      errorEl.textContent = '';
      editingHttpToolName = null;
    }

    cancelBtn.addEventListener('click', resetHttpToolForm);
    var openHttpToolBtn = detail.querySelector('.open-http-tool-form');
    if (openHttpToolBtn) openHttpToolBtn.addEventListener('click', function () {
      resetHttpToolForm();
      openEditDialog(form);
    });

    // Local tools table's own Edit buttons (renderLocalTools) — only
    // present for tools describeAgent flagged httpToolEditable, so this
    // GET should never actually 404 in normal use.
    var editButtons = detail.querySelectorAll('.edit-http-tool-btn');
    for (var k = 0; k < editButtons.length; k++) {
      editButtons[k].addEventListener('click', function (ev) {
        var toolName = ev.currentTarget.getAttribute('data-name');
        errorEl.textContent = '';
        fetch('/agents/' + encodeURIComponent(name) + '/tools/http/' + encodeURIComponent(toolName))
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (result) {
            if (!result.ok) throw new Error(result.body.error || 'request failed');
            populateHttpToolForm(result.body);
            nameInput.disabled = true;
            if (headingEl) headingEl.textContent = 'Edit HTTP tool "' + toolName + '"';
            submitBtn.textContent = 'Save';
            cancelBtn.style.display = '';
            decisionField.style.display = 'none';
            editingHttpToolName = toolName;
            openEditDialog(form);
          })
          .catch(function (err) {
            errorEl.textContent = 'Could not load tool "' + toolName + '": ' + err.message;
          });
      });
    }

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      errorEl.textContent = '';

      var fields = [];
      var fieldRowEls = fieldRows.querySelectorAll('.http-tool-field-row');
      for (var i = 0; i < fieldRowEls.length; i++) {
        var row = fieldRowEls[i];
        var fieldName = row.querySelector('.http-tool-field-name').value.trim();
        if (!fieldName) continue;
        fields.push({
          name: fieldName,
          type: row.querySelector('.http-tool-field-type').value,
          description: row.querySelector('.http-tool-field-description').value.trim() || undefined,
          required: row.querySelector('.http-tool-field-required').checked,
        });
      }

      var headers = [];
      var headerRowEls = headerRows.querySelectorAll('.http-tool-header-row');
      for (var j = 0; j < headerRowEls.length; j++) {
        var hrow = headerRowEls[j];
        var headerKey = hrow.querySelector('.http-tool-header-key').value.trim();
        if (!headerKey) continue;
        headers.push({ key: headerKey, value: hrow.querySelector('.http-tool-header-value').value });
      }

      var formData = new FormData(form);
      var payload = {
        name: editingHttpToolName || formData.get('name'),
        description: formData.get('description'),
        fields: fields,
        method: formData.get('method'),
        url: formData.get('url'),
        headers: headers,
        sendFieldsAsJsonBody: formData.get('sendFieldsAsJsonBody') === 'on',
        safe: formData.get('safe') === 'on',
        responseJsonPath: formData.get('responseJsonPath') ? formData.get('responseJsonPath') : undefined,
        decision: formData.get('decision') ? formData.get('decision') : undefined,
      };

      var isEdit = !!editingHttpToolName;
      var url = '/agents/' + encodeURIComponent(name) + '/tools/http' + (isEdit ? '/' + encodeURIComponent(editingHttpToolName) : '');

      submitBtn.disabled = true;
      fetch(url, {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (result) {
          if (!result.ok) throw new Error(result.body.error || 'request failed');
          selectAgent(name);
        })
        .catch(function (err) {
          errorEl.textContent = err.message;
          submitBtn.disabled = false;
        });
    });
  }

  // Removing a source used to be one "Remove" button per source, at the
  // bottom of the card — dropping every tool it produces at once, with
  // no way to remove just one. Each slug now gets its own remove icon
  // instead, right where it's listed — a source disappears on its own,
  // via removeGatewayToolSlug, once its last slug is gone (see that
  // function's own doc comment).
  function renderGatewaySource(s) {
    var errorHtml = s.status === 'error' ? '<p class="error">' + escapeHtml(s.error) + '</p>' : '';
    var rowsHtml = !s.entry.slugs.length
      ? '<p class="hint">No tools registered.</p>'
      : '<ul class="tool-list">' + s.entry.slugs.map(function (slug, i) {
          var tool = s.status === 'ok' ? s.tools[i] : null;
          var label = tool
            ? '<code>' + escapeHtml(tool.name) + '</code> &mdash; ' + escapeHtml(tool.description)
            : '<code>' + escapeHtml(s.entry.name + '_' + slug) + '</code>';
          return '<li><span class="tool-picker-label">' + label + '</span>' +
            ' <button type="button" class="delete-btn" data-source="' + escapeHtml(s.entry.name) + '" data-slug="' + escapeHtml(slug) + '" title="Remove this tool" aria-label="Remove this tool">Delete</button>' +
            '</li>';
        }).join('') + '</ul>';

    return '<div class="source">' +
      '<div class="source-head">' +
        '<h4>' + escapeHtml(s.entry.name) + ' <span class="hint">(' + escapeHtml(s.entry.provider) + ')</span></h4>' +
        '<span class="' + (s.status === 'ok' ? 'status-ok' : 'status-error') + '">' + escapeHtml(s.status) + '</span>' +
      '</div>' +
      errorHtml +
      rowsHtml +
      '</div>';
  }

  function renderGatewayHtml(sources) {
    var listHtml = sources.length
      ? sources.map(renderGatewaySource).join('')
      : '<p class="hint">No gateway tools registered yet.</p>';

    // App + tool picker instead of freeform slug entry — pulled from
    // GET /composio/connections and GET /composio/tools?toolkit=X (see
    // wireGatewayHandlers below), so adding a source means checking boxes
    // for what's already connected and available, not needing to already
    // know a toolkit's exact slug strings by heart.
    return '<section><div id="sourceList">' + listHtml + '</div></section>' +
      '<section><h3>Add a gateway tool</h3>' +
      '<form class="add-source" id="addForm">' +
        '<label>Provider' +
          '<select name="provider"><option value="composio">Composio</option></select>' +
        '</label>' +
        '<label>App <span class="hint">(already connected via composio link)</span>' +
          '<select name="toolkit" id="toolkitSelect" required><option value="">Loading apps&hellip;</option></select>' +
        '</label>' +
        '<label>Name <span class="hint">(namespaces every tool it produces, e.g. "gh")</span>' +
          '<input name="name" required pattern="[a-z0-9_]+" placeholder="gh">' +
        '</label>' +
        '<label>Tools' +
          '<input type="text" id="toolFilter" placeholder="Filter by name or slug&hellip;">' +
          '<div class="tool-picker-controls">' +
            '<button type="button" id="selectAllToolsBtn" disabled>Select all</button>' +
            '<span class="hint" id="selectedCount"></span>' +
          '</div>' +
          '<div class="tool-picker-list" id="toolPickerList"><p class="hint">Pick an app above first.</p></div>' +
        '</label>' +
        '<label>Grant permission <span class="hint">(optional — leave blank to leave every new tool at actauth\\'s own default, typically deny)</span>' +
          '<select name="decision">' +
            '<option value="">(leave unset)</option>' +
            '<option value="auto" selected>auto — allow read-only tools, ask for the rest</option>' +
            '<option value="allow">allow</option>' +
            '<option value="ask">ask</option>' +
            '<option value="deny">deny</option>' +
          '</select>' +
        '</label>' +
        '<button type="submit" id="addSubmitBtn" disabled>Add</button>' +
        '<div id="addError" class="error"></div>' +
      '</form></section>';
  }

  function gatewayContentEl() {
    return detail.querySelector('#gatewayToolsContent');
  }

  function wireGatewayHandlers(name) {
    var content = gatewayContentEl();
    var removeToolButtons = content.querySelectorAll('.delete-btn');
    for (var i = 0; i < removeToolButtons.length; i++) {
      removeToolButtons[i].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        var sourceName = btn.getAttribute('data-source');
        var slug = btn.getAttribute('data-slug');
        btn.disabled = true;
        fetch('/agents/' + encodeURIComponent(name) + '/gateway-tools/' + encodeURIComponent(sourceName) + '/' + encodeURIComponent(slug), { method: 'DELETE' })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (result) {
            if (!result.ok) throw new Error(result.body.error || 'request failed');
            // Same shortcut as the add-form's own success handler — the
            // DELETE response already carries the freshly-resolved
            // sources, so applying it directly skips a second,
            // redundant live-reconnect round trip for the same data.
            applyGatewaySources(name, result.body.sources || []);
            // Removing a tool also drops its auto-seeded actauth rule
            // (see removeGatewayToolSlug) — keep Overview/Actauth in
            // sync with that.
            refreshActauthDependentPanels(name);
          })
          .catch(function (err) {
            alert('Could not remove: ' + err.message);
            btn.disabled = false;
          });
      });
    }

    var form = content.querySelector('#addForm');
    var toolkitSelect = content.querySelector('#toolkitSelect');
    var nameInput = form.querySelector('input[name="name"]');
    var toolFilter = content.querySelector('#toolFilter');
    var toolPickerList = content.querySelector('#toolPickerList');
    var selectAllBtn = content.querySelector('#selectAllToolsBtn');
    var selectedCountEl = content.querySelector('#selectedCount');
    var submitBtn = content.querySelector('#addSubmitBtn');
    var currentTools = [];
    // Tracks whichever toolkit slug the Name field was last auto-filled
    // with, so switching apps updates an untouched Name along with it —
    // but the moment a person types their own value in, it stops
    // clobbering that on the next app switch.
    var nameAutoFilledAs = '';

    function updateSelectedCount() {
      var boxes = toolPickerList.querySelectorAll('input[name="slugs"]');
      var checked = toolPickerList.querySelectorAll('input[name="slugs"]:checked').length;
      selectedCountEl.textContent = checked ? checked + ' of ' + boxes.length + ' selected' : '';
    }

    function renderToolPicker(tools, filterText) {
      var q = (filterText || '').toLowerCase();
      var filtered = !q
        ? tools
        : tools.filter(function (t) {
            return t.slug.toLowerCase().indexOf(q) !== -1 || t.name.toLowerCase().indexOf(q) !== -1 || t.description.toLowerCase().indexOf(q) !== -1;
          });
      if (!filtered.length) {
        toolPickerList.innerHTML = '<p class="hint">No matching tools.</p>';
        updateSelectedCount();
        return;
      }
      toolPickerList.innerHTML = filtered.map(function (t) {
        return '<label class="tool-picker-item">' +
          '<span class="tool-picker-label"><strong>' + escapeHtml(t.name) + '</strong> <span class="hint">' + escapeHtml(t.slug) + '</span>' +
          '<br><span class="hint">' + escapeHtml(t.description) + '</span></span>' +
          '<input type="checkbox" name="slugs" value="' + escapeHtml(t.slug) + '">' +
          '</label>';
      }).join('');
      var boxes = toolPickerList.querySelectorAll('input[name="slugs"]');
      for (var i = 0; i < boxes.length; i++) {
        boxes[i].addEventListener('change', updateSelectedCount);
      }
      updateSelectedCount();
    }

    // Acts only on the currently-filtered/visible tools, not every tool
    // the toolkit has — filtering to "issue" and hitting Select all is
    // meant to select the issue-related tools shown, not silently pull
    // in everything else the toolkit offers too. Toggles: if everything
    // visible is already checked, this unchecks it instead.
    selectAllBtn.addEventListener('click', function () {
      var boxes = toolPickerList.querySelectorAll('input[name="slugs"]');
      if (!boxes.length) return;
      var allChecked = Array.prototype.every.call(boxes, function (b) { return b.checked; });
      for (var i = 0; i < boxes.length; i++) boxes[i].checked = !allChecked;
      updateSelectedCount();
    });

    function loadToolsForToolkit(toolkit) {
      toolPickerList.innerHTML = '<p class="hint">Loading tools&hellip;</p>';
      submitBtn.disabled = true;
      selectAllBtn.disabled = true;
      fetch('/composio/tools?toolkit=' + encodeURIComponent(toolkit))
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (result) {
          if (!result.ok) throw new Error(result.body.error || 'request failed');
          currentTools = result.body.tools || [];
          renderToolPicker(currentTools, toolFilter.value);
          submitBtn.disabled = false;
          selectAllBtn.disabled = false;
        })
        .catch(function (err) {
          toolPickerList.innerHTML = '<p class="error">Could not load tools: ' + escapeHtml(err.message) + '</p>';
        });
    }

    fetch('/composio/connections')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        var active = (data.connections || []).filter(function (c) { return c.status === 'ACTIVE'; });
        var toolkits = [];
        for (var i = 0; i < active.length; i++) {
          if (toolkits.indexOf(active[i].toolkit) === -1) toolkits.push(active[i].toolkit);
        }
        if (!toolkits.length) {
          toolkitSelect.innerHTML = '<option value="">No connected apps</option>';
          toolPickerList.innerHTML = '<p class="hint">Run "composio link &lt;toolkit&gt;" on the machine running this server, then reopen this tab.</p>';
          return;
        }
        toolkitSelect.innerHTML = '<option value="">Choose an app&hellip;</option>' +
          toolkits.map(function (t) { return '<option value="' + escapeHtml(t) + '">' + escapeHtml(t) + '</option>'; }).join('');
      })
      .catch(function (err) {
        toolkitSelect.innerHTML = '<option value="">Could not load apps</option>';
        toolPickerList.innerHTML = '<p class="error">Could not load connected apps: ' + escapeHtml(err.message) + '</p>';
      });

    toolkitSelect.addEventListener('change', function () {
      var toolkit = toolkitSelect.value;
      if (!toolkit) {
        toolPickerList.innerHTML = '<p class="hint">Pick an app above first.</p>';
        submitBtn.disabled = true;
        selectAllBtn.disabled = true;
        selectedCountEl.textContent = '';
        return;
      }
      if (!nameInput.value || nameInput.value === nameAutoFilledAs) {
        nameInput.value = toolkit;
        nameAutoFilledAs = toolkit;
      }
      loadToolsForToolkit(toolkit);
    });

    toolFilter.addEventListener('input', function () {
      renderToolPicker(currentTools, toolFilter.value);
    });

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var addError = content.querySelector('#addError');
      addError.textContent = '';
      var checked = form.querySelectorAll('input[name="slugs"]:checked');
      var slugs = Array.prototype.map.call(checked, function (cb) { return cb.value; });
      if (!slugs.length) {
        addError.textContent = 'Pick at least one tool.';
        return;
      }
      var data = new FormData(form);
      var body = { provider: data.get('provider'), name: data.get('name'), slugs: slugs };
      var decision = data.get('decision');
      if (decision) body.decision = decision;

      // Immediate feedback the instant Add is clicked — without this,
      // the button just sits there through the whole POST (which itself
      // does a live connect to every registered source, not a quick
      // write — see gateway-tools.ts's describeGatewayTools), so nothing
      // visibly happens until it's already done.
      submitBtn.disabled = true;
      submitBtn.textContent = 'Adding…';

      fetch('/agents/' + encodeURIComponent(name) + '/gateway-tools', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (result) {
          if (!result.ok) throw new Error(result.body.error || 'request failed');
          // The POST response already carries the freshly-resolved
          // sources (handleToolSourcesPost returns exactly what
          // describeGatewayTools would) — applying it directly instead
          // of calling loadGatewayTab skips a second, fully-redundant
          // live-reconnect round trip for the exact same data.
          applyGatewaySources(name, result.body.sources || []);
          // A decision (if given) just seeded a new actauth rule — keep
          // Overview/Actauth in sync with that instead of showing it
          // only after the agent is re-selected.
          refreshActauthDependentPanels(name);
        })
        .catch(function (err) {
          addError.textContent = err.message;
          submitBtn.disabled = false;
          submitBtn.textContent = 'Add';
        });
    });
  }

  function applyGatewaySources(name, sources) {
    var content = gatewayContentEl();
    if (!content) return;
    var section = detail.querySelector('#gatewayToolsSection');
    if (section) section.style.display = sources.length ? '' : 'none';
    content.innerHTML = renderGatewayHtml(sources);
    wireGatewayHandlers(name);
    gatewayLoadedFor = name;
  }

  // force: true bypasses describeGatewayTools' own cache (see its own
  // doc comment) — the "Refresh" button's case, for when an operator
  // actually wants a live re-check (e.g. after reconnecting an account),
  // not the default tab-open case, which is happy with whatever a prior
  // load in this same gateway-tools.yml's lifetime already found.
  function loadGatewayTab(name, force) {
    var content = gatewayContentEl();
    if (!content) return;
    content.innerHTML = '<p class="hint">Loading&hellip;</p>';
    fetch('/agents/' + encodeURIComponent(name) + '/gateway-tools' + (force ? '?refresh=1' : ''))
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (currentName !== name) return;
        applyGatewaySources(name, data.sources || []);
      })
      .catch(function (err) {
        if (currentName !== name) return;
        content.innerHTML = '<p class="error">Could not load gateway tools: ' + escapeHtml(err.message) + '</p>';
      });
  }

  // ---- Tab switching + agent selection ----

  var CONFIG_TABS = ['overview', 'workflows', 'abilities', 'messaging', 'schedules', 'settings'];
  // A tab can show more than one panel, in this order: Apps, its apps and
  // abilities then the keys they need; Settings: tools, skills, then permission rules.
  // Overview: its intro, its workflows, then its details. A workflow's own page
  // (?tab=workflows&workflow=<id>) is still the workflows panel alone.
  var TAB_PANELS = { overview: ['overview', 'workflows'], abilities: ['abilities', 'env'], settings: ['advanced'] };
  // Older tabs, and parts of one: opened in the tab that has them now, at
  // that part (the old Tools and Skills tabs are parts of Advanced; the
  // Apps tab keeps the id 'abilities', and ?tab=apps opens it too).
  var TAB_ALIASES = { tools: 'settings', skills: 'settings', apps: 'abilities', env: 'abilities', keys: 'abilities', actauth: 'settings', permissions: 'settings', advanced: 'settings' };
  var TAB_PARTS = { workflows: '[data-tab-panel="workflows"]', tools: '#advanced-tools', skills: '#advanced-skills', env: '[data-tab-panel="env"]', keys: '[data-tab-panel="env"]', actauth: '#advanced-rules', permissions: '#advanced-rules' };

  function resolveTab(tab) {
    if (tab === 'workflows' && !workflowPageId) return 'overview';
    tab = TAB_ALIASES[tab] || tab;
    return CONFIG_TABS.indexOf(tab) === -1 ? 'overview' : tab;
  }

  function switchTab(requested) {
    var tab = resolveTab(requested);
    currentTab = tab;
    leShell.setTab(tab);
    // Same URL a fresh load of this tab would have, so reload, back/forward
    // and a copied link all land here — without a navigation per click.
    var url = new URL(location.href);
    if (tab === 'overview') url.searchParams.delete('tab'); else url.searchParams.set('tab', tab);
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
    if (has('advanced') && gatewayLoadedFor !== currentName) {
      loadGatewayTab(currentName);
    }
    // Opened through an older tab's link: scroll to that part.
    if (TAB_PARTS[requested]) {
      var part = detail.querySelector(TAB_PARTS[requested]);
      // Again once what's above it has loaded and moved it down.
      if (part) [50, 700, 1600].forEach(function (ms) { setTimeout(function () { if (currentTab === tab) part.scrollIntoView({ block: 'start' }); }, ms); });
    }
    if (has('advanced') && actauthLoadedFor !== currentName) {
      loadActauthTab(currentName);
    }
    if (tab === 'messaging') loadApprovalsSection(currentName);
    if (has('advanced')) refreshPendingCount(currentName);
    if (has('env') && envLoadedFor !== currentName) {
      loadEnvTab(currentName);
    }
    if (has('abilities') && abilitiesLoadedFor !== currentName) {
      loadAbilitiesTab(currentName);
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

  function renderDetail(cfg) {
    currentCfg = cfg;
    detail.classList.toggle('wf-page-mode', Boolean(workflowPageId) && cfg.name === pageParams.get('agent'));
    detail.innerHTML =
      leShell.renderHead({
        name: cfg.name,
        displayName: cfg.displayName,
        prompt: cfg.systemPrompt,
        chips: [modelChip(cfg), { text: defaultDecisionText(cfg.permissions.defaultDecision) }],
        tab: currentTab,
        counts: { tools: cfg.tools.length, skills: cfg.skills.length, abilities: cfg.abilityCount, workflows: cfg.skills.filter(function (s) { return s.workflow; }).length },
      }) +
      '<div class="le-scroll"><div class="le-page" style="display:block">' +
      '<div class="tab-panel" data-tab-panel="overview">' + renderOverviewHtml(cfg) + '</div>' +
      // Workflows: the jobs this agent does, each with what starts it.
      '<div class="tab-panel" data-tab-panel="workflows">' +
        '<div class="wf-tab-head"><p class="muted">What this agent does on its own, as workflows: what each does, the ways to run it (a schedule, a webhook, Run now or an app&#39;s API call) and how its runs went. In Chat it can do them too, when you ask.</p>' +
          '<a class="wf-new-btn" data-new-workflow="' + escapeHtml(cfg.name) + '" href="/workflows?new=1&agent=' + encodeURIComponent(cfg.name) + '">Build a workflow</a></div>' +
        '<section id="workflowsSection"><div id="workflowsContent"><p class="hint">Loading&hellip;</p></div></section>' +
      '</div>' +
      // Advanced: the agent's own tools (and Composio, subagents), then its
      // own skills. Each part keeps its old data-tab-panel name, which the
      // code that redraws it looks for; only .tab-panel is shown or hidden.
      '<div class="tab-panel" data-tab-panel="advanced">' +
        '<p class="muted pm-intro">Its own tools and skills (those that don&#39;t come from an app or ability, Composio tools and subagents), then what it may do on its own: its permission rules. What each ability adds is in its Details on the Apps tab.</p>' +
        '<nav class="le-seg adv-nav" aria-label="Advanced">' +
          [['advanced-tools', 'Tools'], ['advanced-skills', 'Skills'], ['advanced-rules', 'Permission rules'], ['advanced-delete', 'Delete agent']].map(function (x) {
            return '<button type="button" data-adv-jump="' + x[0] + '">' + x[1] + '</button>';
          }).join('') + '</nav>' +
        '<h2 class="advanced-part" id="advanced-tools">Tools</h2>' +
        '<div data-tab-panel="tools">' + renderToolsTabHtml(cfg) + '</div>' +
        '<h2 class="advanced-part" id="advanced-skills">Skills</h2>' +
        '<div data-tab-panel="skills">' + renderSkillsTabHtml(cfg) + '</div>' +
        // Permission rules: a switch per tool and the default, and Add a rule.
        '<h2 class="advanced-part" id="advanced-rules">Permission rules</h2>' +
        renderActauthTabPlaceholder() +
        '<div id="advancedRulesContent"><p class="hint">Loading&hellip;</p></div>' +
        '<h2 class="advanced-part" id="advanced-delete">Delete this agent</h2>' +
        renderDeleteAgentHtml(cfg) +
      '</div>' +
      '<div class="tab-panel" data-tab-panel="messaging">' + renderMessagingTabPlaceholder() + '</div>' +
      '<div class="tab-panel" data-tab-panel="env">' + renderEnvTabPlaceholder() + '</div>' +
      '<div class="tab-panel" data-tab-panel="abilities">' + renderAbilitiesTabPlaceholder() + '</div>' +
      '<div class="tab-panel" data-tab-panel="schedules">' + renderSchedulesTabPlaceholder() + '</div>' +
      '</div></div>';

    wireSkillsHandlers(cfg.name);
    wireOverviewHandlers(cfg.name);
    wireDeleteAgent(cfg.name);
    wireHttpToolFormHandlers(cfg.name);
    var gatewayRefreshBtn = detail.querySelector('#gatewayToolsRefreshBtn');
    if (gatewayRefreshBtn) {
      gatewayRefreshBtn.addEventListener('click', function () { loadGatewayTab(cfg.name, true); });
    }

    empty.style.display = 'none';
    detail.style.display = 'flex';
    switchTab(initialAdvancedPart || currentTab);
    initialAdvancedPart = null;
    fillOverviewCards(cfg.name);
    loadWorkflowsSection(cfg.name);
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
    actauthLoadedFor = null;
    envLoadedFor = null;
    abilitiesLoadedFor = null;
    if (workflowsRefreshTimer) { clearTimeout(workflowsRefreshTimer); workflowsRefreshTimer = null; }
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
    if (workflowPageId) return;
    if (document.querySelector('dialog[open]')) return;
    ev.preventDefault();
    var name = link.dataset.leAgent;
    if (name === currentName) return;
    history.pushState(null, '', leShell.tabHref(name, currentTab));
    selectAgent(name);
  });
  window.addEventListener('popstate', function () {
    var params = new URLSearchParams(location.search);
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

  var initialParams = new URLSearchParams(location.search);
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
        : 'No agents yet. <a href="/agents?new=1">Create one</a> or add a folder under agents/.';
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
