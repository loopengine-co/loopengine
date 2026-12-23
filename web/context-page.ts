// The console's Context page (/context): what the workspace's agents know.
// A workspace may be a whole business, a team, or one person's work. Four
// human-first tabs over the context stores in core/context/:
//
// - Overview: Waiting for you (off-track targets, deadlines due, and drafts
//   to accept), About this space and its team (Profile, People), Add context
//   to this space (Context Builder, apps & feeds, files, rules) and Agent
//   access (folded).
// - Memory: Notes (dated facts, digests, run logs, server-backed search) and
//   Documents (contracts/policies + Find dates).
// - Data: Metrics (charts, forecasts, delete, sources) and Records (live
//   API rows or uploaded CSVs).
// - Plans: a section each for Targets, Projects, Deadlines, Commitments
//   and Decisions.
//
// Drop any .csv (becomes live Records) or .txt/.md
// (opens Add document ready for Find dates) anywhere on the page. Older tab
// links (?view=profile|plans|targets|metrics|records|notes|library|sources)
// land on their new section cleanly.
//
// Its data is /context/* (web/http/context-routes.ts). Like the other console
// pages, its inline script avoids backslashes and template placeholders, since
// it lives inside a template literal.
import { devUiCss, themeHeadHtml } from './dev-ui-styles.js'
import { consoleShellScript, consoleSidebarHtml } from './console-shell.js'
import { renderMarkdownScript } from './markdown-script.js'

export const contextPageHtml: string = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Context</title>
${themeHeadHtml}<style>${devUiCss}
  .cx { max-width: 1040px; display: grid; gap: 18px; }
  /* Their own display rules would otherwise show them while hidden. */
  .cx-fields[hidden], .le-search[hidden], .cx-row > [hidden], .le-topbar > button[hidden], .cx-field[hidden], .cx-row[hidden] { display: none !important; }
  .cx-lead { margin: 0; color: var(--ink-muted); font-size: 14px; max-width: 720px; }
  .cx-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .cx-kind { height: 28px; padding: 0 11px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); color: var(--ink-muted); font-size: 12.5px; cursor: pointer; }
  .cx-kind[aria-pressed="true"] { background: color-mix(in srgb, var(--accent) 12%, var(--bg)); border-color: transparent; color: var(--ink); font-weight: 600; }
  .cx-day { margin: 10px 0 2px; font-size: 12px; font-weight: 600; letter-spacing: .02em; text-transform: uppercase; color: var(--ink-faint); }
  .cx-notes { display: grid; gap: 8px; }
  .cx-note { display: grid; gap: 8px; padding: 14px 16px; border-radius: 12px; background: color-mix(in srgb, var(--accent) 5%, var(--bg)); border: 1px solid color-mix(in srgb, var(--accent) 14%, var(--line)); }
  .cx-note-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .cx-chip { display: inline-flex; align-items: center; height: 22px; padding: 0 8px; border-radius: 6px; font-size: 11.5px; font-weight: 600; background: var(--bg); border: 1px solid var(--line); color: var(--ink-muted); }
  .cx-chip.kind { background: color-mix(in srgb, var(--accent) 13%, var(--bg)); border-color: transparent; color: var(--ink); }
  .cx-chip.tag { font-weight: 500; }
  .cx-chip.ok { color: var(--good, #2f855a); }
  .cx-chip.bad { color: var(--bad); }
  .cx-meta { margin-left: auto; font-size: 12px; color: var(--ink-faint); }
  .cx-text { margin: 0; font-size: 14px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  .cx-tags { display: flex; flex-wrap: wrap; gap: 5px; }
  .cx-actions { display: flex; gap: 6px; align-items: center; }
  .cx-link { font-size: 12.5px; color: var(--ink-muted); background: none; border: 0; padding: 0; cursor: pointer; text-decoration: none; }
  .cx-link:hover { color: var(--ink); text-decoration: underline; text-underline-offset: 3px; }
  .cx-link.danger { color: var(--bad); }
  .cx-edit { display: grid; gap: 8px; }
  .cx-edit textarea, .cx-form textarea { width: 100%; min-height: 72px; resize: vertical; font: inherit; font-size: 14px; }
  .cx-empty { padding: 28px 22px; border: 1px dashed var(--line); border-radius: 14px; color: var(--ink-muted); font-size: 14px; display: grid; gap: 8px; }
  .cx-empty strong { color: var(--ink); font-weight: 600; }
  .cx-sources { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .cx-source { display: grid; gap: 10px; padding: 16px 18px; border-radius: 14px; background: color-mix(in srgb, var(--accent) 5%, var(--bg)); border: 1px solid color-mix(in srgb, var(--accent) 14%, var(--line)); }
  .cx-source.is-off { opacity: .6; }
  .cx-source-head { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px; align-items: start; }
  .cx-source-name { font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
  .cx-url { font-family: var(--mono, ui-monospace, monospace); font-size: 12px; color: var(--ink-muted); overflow-wrap: anywhere; }
  .cx-last { font-size: 13px; color: var(--ink-muted); overflow-wrap: anywhere; }
  .cx-last.bad { color: var(--bad); }
  .cx-dialog { width: min(720px, calc(100vw - 32px)); max-height: calc(100vh - 48px); padding: 0; border: 1px solid var(--line); border-radius: 18px; background: var(--bg); color: var(--ink); box-shadow: 0 24px 60px rgba(0, 0, 0, .22); }
  .cx-dialog::backdrop { background: rgba(20, 24, 25, .35); backdrop-filter: blur(3px); }
  .cx-form { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; max-height: calc(100vh - 50px); }
  .cx-dlg-head { display: flex; align-items: center; gap: 8px; padding: 16px 22px; border-bottom: 1px solid var(--line); }
  .cx-dlg-head h2 { margin: 0 auto 0 0; font-size: 18px; font-weight: 500; }
  .cx-dlg-body { overflow: auto; }
  .cx-field { display: grid; gap: 8px; padding: 14px 22px; border-bottom: 1px solid var(--line); }
  .cx-field > label, .cx-field-k { font-size: 14px; font-weight: 500; }
  .cx-field .hint { margin: 0; }
  .cx-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .cx-row > input, .cx-row > select { flex: 1 1 160px; }
  .cx-fields { display: grid; gap: 4px; max-height: 280px; overflow: auto; border: 1px solid var(--line); border-radius: 10px; padding: 6px; }
  .cx-pick { display: grid; grid-template-columns: 20px minmax(0, 1.2fr) minmax(0, 1.4fr) minmax(0, 1fr); gap: 8px; align-items: center; padding: 4px 6px; border-radius: 7px; font-size: 13px; }
  .cx-pick:hover { background: var(--surface); }
  .cx-pick code { font-size: 12px; overflow-wrap: anywhere; }
  .cx-pick .sample { color: var(--ink-muted); overflow-wrap: anywhere; }
  .cx-pick input[type="text"] { height: 28px; font-size: 12.5px; }
  .cx-test { font-size: 13px; }
  .cx-test.ok { color: var(--good, #2f855a); }
  .cx-test.bad { color: var(--bad); }
  .cx-mtable { width: 100%; border-collapse: collapse; font-size: 13.5px; }
  .cx-mtable th { text-align: left; font-size: 12px; font-weight: 600; color: var(--ink-faint); padding: 6px 10px; border-bottom: 1px solid var(--line); }
  .cx-mtable td { padding: 9px 10px; border-bottom: 1px solid var(--line); vertical-align: middle; }
  .cx-mtable tr[data-metric] { cursor: pointer; }
  .cx-mtable tr[data-metric]:hover td, .cx-mtable tr.is-on td { background: color-mix(in srgb, var(--accent) 6%, var(--bg)); }
  .cx-mtable .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .cx-mname { font-weight: 600; overflow-wrap: anywhere; }
  .cx-msrc { font-size: 12px; color: var(--ink-faint); }
  .cx-up { color: var(--good, #2f855a); } .cx-down { color: var(--bad); }
  .cx-spark { display: block; }
  .cx-spark path { fill: none; stroke: var(--accent); stroke-width: 1.6; }
  .cx-detail { display: grid; gap: 10px; padding: 16px 18px; border-radius: 14px; border: 1px solid color-mix(in srgb, var(--accent) 14%, var(--line)); background: color-mix(in srgb, var(--accent) 4%, var(--bg)); }
  .cx-detail h3 { margin: 0; font-size: 15px; }
  .cx-chart { width: 100%; height: auto; }
  .cx-chart .hist { fill: none; stroke: var(--accent); stroke-width: 2; }
  .cx-chart .fc { fill: none; stroke: var(--accent); stroke-width: 2; stroke-dasharray: 5 4; opacity: .8; }
  .cx-chart .band { fill: var(--accent); opacity: .12; }
  .cx-chart .axis { stroke: var(--line); }
  .cx-chart text { fill: var(--ink-faint); font-size: 11px; }
  .cx-facts { display: flex; flex-wrap: wrap; gap: 6px 18px; font-size: 13px; color: var(--ink-muted); }
  .cx-facts b { color: var(--ink); font-weight: 600; }
  .cx-chip.warn { color: #b7791f; }
  .cx-from { margin: -6px 0 0; font-size: 13px; color: var(--ink-muted); }
  .cx-from b { color: var(--ink); font-weight: 600; }
  .cx-from button { padding: 0; border: 0; background: none; color: inherit; font: inherit; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
  .cx-profile { gap: 8px; }
  .cx-profile p { margin: 0; font-size: 14px; line-height: 1.5; white-space: pre-wrap; }
  .cx-about-text { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .cx-about-text.is-open { display: block; }
  .cx-team { font-size: 13.5px; }
  .cx-profile textarea { width: 100%; min-height: 90px; font: inherit; font-size: 14px; }
  .cx-targets { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .cx-target { display: grid; gap: 8px; padding: 16px 18px; border-radius: 14px; background: color-mix(in srgb, var(--accent) 5%, var(--bg)); border: 1px solid color-mix(in srgb, var(--accent) 14%, var(--line)); }
  .cx-target .rule { font-size: 13px; color: var(--ink-muted); }
  .cx-bar-track { position: relative; height: 8px; border-radius: 999px; background: var(--surface); overflow: visible; }
  .cx-bar-fill { position: absolute; inset: 0 auto 0 0; border-radius: 999px; background: var(--accent); }
  .cx-bar-proj { position: absolute; top: -3px; width: 2px; height: 14px; background: var(--ink-muted); }
  .cx-bar-goal { position: absolute; top: -4px; width: 2px; height: 16px; background: var(--ink); }
  .cx-section { margin: 4px 0 0; font-size: 13px; font-weight: 600; color: var(--ink-muted); }
  .cx-source.is-draft, .cx-target.is-draft { border-style: dashed; background: var(--bg); }
  .cx-look { margin: 0; font-size: 13px; color: var(--ink-muted); overflow-wrap: anywhere; }
  .cx-look b { color: var(--ink); font-weight: 600; }
  .cx-modes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .cx-mode { display: grid; grid-template-columns: 18px minmax(0, 1fr); gap: 2px 8px; align-items: start; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; cursor: pointer; font-size: 13.5px; }
  .cx-mode:has(input:checked) { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 7%, var(--bg)); }
  .cx-mode input { margin: 3px 0 0; }
  .cx-mode span { font-weight: 600; }
  .cx-mode small { grid-column: 2; color: var(--ink-muted); font-size: 12.5px; }
  .cx-why { margin: 0; font-size: 13.5px; line-height: 1.45; }
  .cx-would { margin: 0; padding: 8px 10px; border-radius: 8px; background: var(--surface); font-size: 13px; color: var(--ink-muted); overflow-wrap: anywhere; }
  .cx-draft-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .cx-draft-actions button { height: 32px; padding: 0 14px; border-radius: 8px; font-size: 13px; }
  .cx-builder { position: fixed; inset: 0 0 0 auto; width: min(440px, 100vw); height: 100vh; max-height: none; margin: 0; padding: 0; border: 0; border-left: 1px solid var(--line); border-radius: 0; background: var(--bg); color: var(--ink); box-shadow: -18px 0 48px rgba(0, 0, 0, .14); z-index: 40; }
  .cx-builder[open] { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; }
  .cx-builder-head { display: flex; align-items: center; gap: 8px; padding: 14px 18px; border-bottom: 1px solid var(--line); }
  .cx-builder-head h2 { margin: 0 auto 0 0; font-size: 16px; font-weight: 600; }
  .cx-builder-head button { height: 30px; padding: 0 12px; border-radius: 8px; font-size: 12.5px; }
  .cx-chat { overflow: auto; padding: 16px 18px; display: grid; gap: 12px; align-content: start; }
  .cx-msg { max-width: 92%; padding: 10px 13px; border-radius: 12px; font-size: 14px; line-height: 1.5; overflow-wrap: anywhere; }
  .cx-msg p { margin: 0 0 8px; } .cx-msg p:last-child { margin-bottom: 0; } .cx-msg ul, .cx-msg ol { margin: 4px 0 8px; padding-left: 20px; }
  .cx-msg.user { justify-self: end; background: color-mix(in srgb, var(--accent) 14%, var(--bg)); white-space: pre-wrap; }
  .cx-msg.assistant { justify-self: start; background: var(--surface); }
  .cx-msg.wait { color: var(--ink-muted); font-style: italic; }
  .cx-msg .cx-review { margin-top: 8px; height: 30px; padding: 0 12px; border-radius: 8px; font-size: 12.5px; }
  .cx-keycard { display: grid; gap: 8px; margin-top: 10px; padding: 12px; border-radius: 10px; border: 1px solid var(--line); background: var(--bg); }
  .cx-keycard p { margin: 0; font-size: 13px; }
  .cx-keycard input { width: 100%; }
  .cx-keybox { display: grid; gap: 8px; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--line); background: var(--surface); }
  .cx-keybox[hidden] { display: none; }
  .cx-compose { display: grid; gap: 8px; padding: 12px 18px 16px; border-top: 1px solid var(--line); }
  .cx-compose textarea { width: 100%; min-height: 64px; max-height: 200px; resize: vertical; font: inherit; font-size: 14px; }
  .cx-compose-row { display: flex; align-items: center; gap: 8px; }
  .cx-compose-row .hint { margin: 0 auto 0 0; font-size: 12px; }
  .cx-srcs { margin: 4px 0 16px; border: 1px solid var(--line); border-radius: 10px; padding: 0 12px; }
  .cx-srcs > summary { cursor: pointer; padding: 10px 0; font-size: 13.5px; color: var(--ink-muted); }
  .cx-srcs[open] > summary { border-bottom: 1px solid var(--line); margin-bottom: 12px; }
  .cx-srcs .cx-sources { margin-bottom: 12px; }
  .le-topbar .le-seg { overflow-x: auto; max-width: 100%; }
  .cx-cover { display: grid; gap: 8px; margin: 0 0 18px; }
  #cx-sec-review .cx-cover { margin: 0 0 6px; }
  .cx-cover-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; align-items: start; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; font-size: 14px; }
  .cx-checks { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 13.5px; }
  .cx-checks label { display: inline-flex; gap: 6px; align-items: center; }
  .cx-doc-text { white-space: pre-wrap; max-height: 320px; overflow: auto; margin: 0; padding: 10px 12px; border-radius: 8px; background: var(--surface); font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; }
  #cxDText { min-height: 180px; }
  .cx-tab-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 18px; padding: 0 5px; margin-left: 6px; border-radius: 999px; background: var(--accent); color: var(--on-accent, #fff); font-size: 11px; font-weight: 700; line-height: 1; }
  .cx-tab-badge[hidden] { display: none !important; }
  .cx-add-wrap { position: relative; }
  .cx-add-menu { position: absolute; right: 0; top: calc(100% + 6px); min-width: 240px; padding: 6px; border-radius: 12px; border: 1px solid var(--line); background: var(--bg); box-shadow: 0 16px 40px rgba(0, 0, 0, .18); display: grid; gap: 2px; z-index: 30; }
  .cx-add-menu[hidden] { display: none !important; }
  .cx-add-menu button { display: grid; gap: 1px; text-align: left; padding: 8px 10px; border: 0; border-radius: 8px; background: none; color: var(--ink); font-size: 13.5px; cursor: pointer; }
  .cx-add-menu button:hover { background: var(--surface); }
  .cx-add-menu button small { font-size: 12px; color: var(--ink-muted); }
  .cx-hero { display: grid; gap: 12px; padding: 20px 22px; border-radius: 16px; border: 1px solid color-mix(in srgb, var(--accent) 24%, var(--line)); background: color-mix(in srgb, var(--accent) 6%, var(--bg)); }
  .cx-hero.is-compact { gap: 8px; padding: 13px 16px; border-radius: 13px; }
  .cx-hero-label { font-size: 14px; font-weight: 600; }
  .cx-hero-form { display: flex; gap: 8px; flex-wrap: wrap; align-items: stretch; }
  .cx-hero-form input { flex: 1 1 280px; height: 40px; padding: 0 12px; border-radius: 10px; font-size: 14px; }
  .cx-hero-form button { height: 40px; padding: 0 16px; border-radius: 10px; font-size: 13.5px; font-weight: 600; }
  .cx-banner { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 12px 16px; border-radius: 12px; border: 1px solid color-mix(in srgb, var(--accent) 28%, var(--line)); background: color-mix(in srgb, var(--accent) 9%, var(--bg)); font-size: 13.5px; }
  .cx-banner b { font-weight: 600; }
  .cx-banner .cx-banner-act { margin-left: auto; display: flex; gap: 8px; align-items: center; }
  .cx-subnav { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .cx-subnav button { height: 28px; padding: 0 11px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); color: var(--ink-muted); font-size: 12.5px; cursor: pointer; }
  .cx-subnav button:hover { color: var(--ink); background: var(--surface); }
  .cx-block { display: grid; gap: 12px; padding-top: 6px; }
  #cx-sec-plans { display: grid; gap: 18px; }
  .cx-block + .cx-block { border-top: 1px solid var(--line); padding-top: 20px; margin-top: 4px; }
  .cx-block-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .cx-block-head h2 { margin: 0; font-size: 16px; font-weight: 600; }
  .cx-drop { position: fixed; inset: 0; display: grid; place-items: center; padding: 24px; background: color-mix(in srgb, var(--bg) 88%, transparent); backdrop-filter: blur(4px); z-index: 60; pointer-events: none; }
  .cx-drop[hidden] { display: none !important; }
  .cx-drop-box { max-width: 480px; width: 100%; padding: 34px 28px; border-radius: 18px; border: 2px dashed var(--accent); background: var(--bg); text-align: center; display: grid; gap: 8px; box-shadow: 0 20px 50px rgba(0, 0, 0, .18); }
  .cx-drop-box strong { font-size: 17px; }
  .cx-drop-box span { font-size: 13.5px; color: var(--ink-muted); }
  .cx-recipes { display: flex; flex-wrap: wrap; gap: 6px; }
  .cx-recipe { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 11px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 12.5px; cursor: pointer; }
  .cx-recipe:hover { background: var(--surface); border-color: var(--accent); }
  .cx-recipe[aria-pressed="true"] { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, var(--bg)); font-weight: 600; }
  .cx-dot { width: 7px; height: 7px; border-radius: 999px; background: var(--good, #2f855a); display: inline-block; flex: 0 0 auto; }
  .cx-dot.warn { background: #b7791f; }
  .cx-callout { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; padding: 10px 12px; border-radius: 10px; border: 1px solid color-mix(in srgb, var(--accent) 26%, var(--line)); background: color-mix(in srgb, var(--accent) 7%, var(--bg)); font-size: 13px; }
  .cx-callout[hidden] { display: none !important; }
  .cx-callout a { color: var(--ink); font-weight: 600; text-underline-offset: 3px; }
  .cx-adv { border: 1px solid var(--line); border-radius: 10px; padding: 0 12px; }
  .cx-adv > summary { cursor: pointer; padding: 9px 0; font-size: 13px; color: var(--ink-muted); }
  .cx-adv[open] > summary { border-bottom: 1px solid var(--line); margin-bottom: 10px; }
  .cx-adv-body { display: grid; gap: 10px; padding-bottom: 12px; }
  .cx-adv-body .cx-field { padding: 8px 0; border-bottom: 1px solid var(--line); }
  .cx-adv-body .cx-field:last-child { border-bottom: 0; padding-bottom: 0; }
  .cx-chip.sens { background: color-mix(in srgb, var(--bad) 11%, var(--bg)); border-color: color-mix(in srgb, var(--bad) 30%, var(--line)); color: var(--bad); }
  .cx-btn-link { height: 30px; padding: 0 12px; border-radius: 8px; font-size: 12.5px; display: inline-flex; align-items: center; text-decoration: none; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-weight: 500; }
  .cx-btn-link:hover { background: var(--surface); border-color: var(--accent); }
  .cx-access-list { display: grid; gap: 8px; }
  .cx-access > summary { cursor: pointer; list-style: none; }
  .cx-access > summary::-webkit-details-marker { display: none; }
  .cx-access-open, .cx-access-close { font-size: 13px; color: var(--accent-ink); font-weight: 500; }
  .cx-access[open] .cx-access-open, .cx-access:not([open]) .cx-access-close { display: none; }
  .cx-access-body { display: grid; gap: 10px; margin-top: 12px; }
  .cx-access-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 11px 14px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg); }
  .cx-access-info { flex: 1 1 220px; min-width: 0; }
  .cx-access-info b { font-size: 14px; }
  .cx-tiers { display: inline-flex; border: 1px solid var(--line); border-radius: 9px; overflow: hidden; }
  .cx-tiers button { height: 28px; padding: 0 10px; border: 0; border-radius: 0; background: var(--bg); color: var(--ink-muted); font-size: 12px; font-weight: 500; cursor: pointer; }
  .cx-tiers button + button { border-left: 1px solid var(--line); }
  .cx-tiers button[aria-pressed="true"] { background: color-mix(in srgb, var(--accent) 16%, var(--bg)); color: var(--ink); font-weight: 700; }
  .cx-x { display: inline-grid; box-sizing: border-box; flex: 0 0 auto; place-items: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 8px; background: none; color: var(--ink-muted); cursor: pointer; }
  .cx-x svg { display: block; }
  .cx-x:hover { background: var(--surface); color: var(--ink); }
  .cx-dlg-foot { display: flex; align-items: center; gap: 8px; padding: 12px 22px; border-top: 1px solid var(--line); }
  .cx-dlg-foot button { height: 36px; padding: 0 16px; border-radius: 9px; font-size: 13.5px; }
  .cx-dlg-foot button[hidden] { display: none; }
  .cx-err { margin: 0 auto 0 0; font-size: 13px; color: var(--bad); }
  .cx-field small.hint, .cx-f small { font-weight: 400; color: var(--ink-faint); }
  .cx-stack { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; align-items: end; }
  .cx-stack > [hidden] { display: none !important; }
  .cx-f { display: grid; gap: 6px; font-size: 13px; font-weight: 500; color: var(--ink-muted); }
  .cx-f[hidden] { display: none !important; }
  .cx-f > input, .cx-f > select, .cx-f > textarea, .cx-stack > input, .cx-stack > select { width: 100%; }
  .cx-field > input, .cx-field > select { width: 100%; }
  .cx-choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; }
  .cx-choices.compact { grid-template-columns: repeat(auto-fit, minmax(100px, 1fr)); }
  .cx-choice { display: grid; gap: 2px; text-align: left; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); color: var(--ink); font-size: 13.5px; font-weight: 600; cursor: pointer; }
  .cx-choice small { font-size: 12px; font-weight: 400; color: var(--ink-muted); }
  .cx-choice:hover { border-color: var(--accent); }
  .cx-choice[aria-pressed="true"] { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 9%, var(--bg)); box-shadow: inset 0 0 0 1px var(--accent); }
  .cx-choice:disabled { opacity: .55; cursor: default; }
  .cx-quick { display: flex; flex-wrap: wrap; gap: 6px; }
  .cx-quick button { height: 28px; padding: 0 11px; border-radius: 999px; font-size: 12.5px; }
  .cx-pills label { padding: 5px 11px; border: 1px solid var(--line); border-radius: 999px; cursor: pointer; }
  .cx-pills label:has(input:checked) { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 9%, var(--bg)); }
  .cx-pills input { margin: 0; }
  .cx-count { justify-self: end; margin-top: -4px; font-size: 11.5px; color: var(--ink-faint); }
  /* An on/off setting in a form: its words, with a switch at the end; the whole row toggles it. */
  .cx-sens { display: flex; flex-direction: row-reverse; justify-content: space-between; align-items: center; gap: 14px; cursor: pointer; font-size: 14px; user-select: none; }
  .cx-sens input { -webkit-appearance: none; appearance: none; position: relative; box-sizing: border-box; flex: 0 0 auto; width: 40px; height: 24px; margin: 0; padding: 0; border: 0; border-radius: 999px; background: color-mix(in srgb, var(--ink) 18%, var(--bg)); cursor: pointer; transition: background .15s; }
  .cx-sens input::after { content: ""; position: absolute; top: 50%; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0, 0, 0, .3); transform: translateY(-50%); transition: transform .15s; }
  .cx-sens input:checked { background: var(--accent); }
  .cx-sens input:checked::after { transform: translate(16px, -50%); }
  .cx-sens input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .cx-sens span { display: grid; gap: 1px; }
  .cx-sens small { font-size: 12.5px; color: var(--ink-muted); }
  .cx-dropzone { display: grid; place-items: center; gap: 3px; padding: 16px; border: 1.5px dashed var(--line); border-radius: 12px; text-align: center; font-size: 13px; color: var(--ink-muted); cursor: pointer; }
  .cx-dropzone:hover, .cx-dropzone.is-over { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 5%, var(--bg)); }
  .cx-dropzone b { color: var(--ink); font-weight: 600; }
  .cx-dropzone input { display: none; }
  .cx-preview { margin: 0; padding: 9px 12px; border-radius: 9px; background: var(--surface); font-size: 13.5px; }
  .cx-preview:empty { display: none; }
  .cx-pickgroup { display: grid; gap: 8px; }
  .cx-pickgroup[hidden] { display: none; }
  .cx-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
  .cx-tile { position: relative; display: grid; gap: 2px; align-content: start; text-align: left; padding: 11px 12px; border: 1px solid var(--line); border-radius: 11px; background: var(--bg); color: var(--ink); font-size: 13.5px; font-weight: 600; cursor: pointer; }
  .cx-tile[hidden] { display: none; }
  .cx-tile small { font-size: 12px; font-weight: 400; color: var(--ink-muted); }
  .cx-tile:hover { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 4%, var(--bg)); }
  .cx-tile[aria-pressed="true"] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
  .cx-tile .cx-dot { position: absolute; top: 10px; right: 10px; }
  .cx-picked { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-radius: 10px; background: color-mix(in srgb, var(--accent) 7%, var(--bg)); font-size: 14px; }
  /* Inside a form, hidden always wins over a row's own display. */
  .cx-dialog [hidden] { display: none !important; }
  .cx-invalid { border-color: var(--bad) !important; }
  #cxSSetup .cx-field:first-child { padding-top: 16px; }
  /* Pillar 1: Plug-in & Drop-in Context hub + folded Structured Data menu */
  .cx-more-views { position: relative; }
  .cx-more-views > summary { list-style: none; cursor: pointer; display: inline-flex; align-items: center; height: 32px; padding: 0 11px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--ink-muted); font-size: 13px; font-weight: 500; user-select: none; }
  .cx-more-views > summary::-webkit-details-marker { display: none; }
  .cx-more-views > summary:hover, .cx-more-views[open] > summary { color: var(--ink); background: var(--surface); }
  .cx-more-views.is-active > summary { border-color: var(--accent); color: var(--accent-ink); }
  .cx-more-menu { position: absolute; left: 0; top: calc(100% + 6px); z-index: 30; min-width: 210px; padding: 6px; border: 1px solid var(--line); border-radius: 11px; background: var(--bg); box-shadow: 0 12px 30px rgba(0, 0, 0, .14); display: grid; gap: 2px; }
  .cx-more-menu button { text-align: left; border: 0; background: transparent; padding: 8px 10px; border-radius: 8px; font-size: 13px; color: var(--ink); cursor: pointer; }
  .cx-more-menu button:hover, .cx-more-menu button[aria-selected="true"] { background: var(--surface); color: var(--accent-ink); font-weight: 600; }
  .cx-next { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px 12px; font-size: 13px; color: var(--ink-muted); }
  .cx-intake-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
  .cx-intake-card { display: grid; gap: 10px; align-content: start; padding: 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg); }
  .cx-intake-card h3 { margin: 0; font-size: 14.5px; font-weight: 650; }
  .cx-intake-card p { margin: 0; font-size: 13px; line-height: 1.45; color: var(--ink-muted); }
  .cx-app-chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .cx-app-chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 9px; border-radius: 8px; border: 1px solid var(--line); background: var(--surface); font-size: 12.5px; color: var(--ink); text-decoration: none; }
  .cx-app-chip:hover { border-color: var(--accent); color: var(--accent-ink); }
  .cx-intake-acts .cx-msrc { margin-left: 5px; }
  .cx-intake-acts { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 2px; }
  .cx-intake-drop { display: grid; gap: 4px; padding: 12px; border: 1.5px dashed var(--line); border-radius: 10px; text-align: center; font-size: 12.5px; color: var(--ink-muted); cursor: pointer; background: var(--surface); }
  .cx-intake-drop:hover { border-color: var(--accent); color: var(--ink); }
  .cx-paste-box { display: grid; gap: 8px; padding-top: 6px; }
  .cx-paste-box[hidden] { display: none; }
  .cx-paste-box textarea { min-height: 82px; width: 100%; box-sizing: border-box; font-size: 13px; }
  .cx-paste-box input { width: 100%; box-sizing: border-box; font-size: 13px; }
  .cx-mem-stats { display: flex; flex-wrap: wrap; gap: 8px; font-size: 12.5px; }
  .cx-mem-stat { padding: 3px 9px; border-radius: 7px; background: var(--surface); border: 1px solid var(--line); color: var(--ink); font-weight: 500; }
  .cx-rule-mini { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; font-size: 12.5px; color: var(--ink-muted); }
  .cx-rule-mini li { padding: 6px 8px; border-radius: 7px; background: var(--surface); border-left: 2.5px solid var(--good); color: var(--ink); }
  @media (max-width: 960px) { .cx-intake-grid { grid-template-columns: minmax(0, 1fr); } }
  @media (max-width: 760px) { .cx-cover-row { grid-template-columns: minmax(0, 1fr); } .cx-targets, .cx-sources, .cx-modes { grid-template-columns: minmax(0, 1fr); } .cx-pick { grid-template-columns: 20px minmax(0, 1fr); } .cx-pick .sample, .cx-pick input[type="text"] { grid-column: 2; } }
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
    <span class="le-seg" role="tablist" aria-label="View">
      <button type="button" role="tab" data-view="overview" aria-selected="true">Overview<span class="cx-tab-badge" id="cxDraftBadge" hidden></span></button>
      <button type="button" role="tab" data-view="memory" aria-selected="false">Memory</button>
    </span>
    <details class="cx-more-views" id="cxMoreViews">
      <summary>Structured data &#9662;</summary>
      <div class="cx-more-menu" role="tablist" aria-label="Structured data views">
        <button type="button" role="tab" data-view="data" aria-selected="false">Data (Metrics &amp; Records)</button>
        <button type="button" role="tab" data-view="plans" aria-selected="false">Plans &amp; Targets</button>
      </div>
    </details>
    <span class="le-topbar-gap"></span>
    <label class="le-search" id="cxSearchWrap" hidden><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input type="search" id="cxSearch" placeholder="Search notes" aria-label="Search notes"></label>
    <button type="button" id="cxBuild" hidden>Context Builder</button>
    <a class="cx-link" href="/radar?autoscan=context" style="padding:0 8px;font-weight:600;color:var(--accent-ink)">Scan with Radar &rarr;</a>
    <div class="cx-add-wrap">
      <button type="button" class="le-btn-dark" id="cxAdd" aria-haspopup="menu" aria-expanded="false">+ Add</button>
      <div class="cx-add-menu" id="cxAddMenu" role="menu" hidden>
        <button type="button" role="menuitem" data-quick-add="teach"><b>Teach a rule or fact</b><small>Saved into agent memory</small></button>
        <button type="button" role="menuitem" data-quick-add="source"><b>Connect a source</b><small>An MCP app, CSV, or HTTP API</small></button>
        <button type="button" role="menuitem" data-quick-add="doc"><b>Add a document</b><small>PDF, policy, contract, or emails</small></button>
        <button type="button" role="menuitem" data-quick-add="plan"><b>Add a plan or target</b><small>Optional structured tracking</small></button>
        <button type="button" role="menuitem" data-quick-add="person"><b>Add a person</b><small>For teams</small></button>
      </div>
    </div>
    <input type="file" id="cxQuickFile" accept=".pdf,.csv,.txt,.md,.eml,application/pdf,text/csv,text/plain,text/markdown,message/rfc822" hidden>
  </header>
  <div class="le-scroll"><div class="le-page">
    <div class="cx" id="cxPage"><p class="hint">Loading&hellip;</p></div>
  </div></div>
</main>
</div>
<div class="cx-drop" id="cxDropOverlay" hidden>
  <div class="cx-drop-box">
    <strong>Drop to add to Context</strong>
    <span>.pdf, .txt, .md, or .eml goes to Documents &middot; .csv becomes Records</span>
  </div>
</div>

<dialog class="cx-dialog" id="cxTeach" aria-labelledby="cxTeachTitle">
  <form method="dialog" class="cx-form" id="cxTeachForm" novalidate>
    <div class="cx-dlg-head"><h2 id="cxTeachTitle">Teach your agents</h2><button type="button" class="cx-x" data-close aria-label="Close"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12"/></svg></button></div>
    <div class="cx-dlg-body">
      <div class="cx-field"><label for="cxTText">What should they know?</label><textarea id="cxTText" maxlength="1000" data-count data-required="Write what they should know." placeholder="e.g. Our return window is 30 days. Refunds over $200 need my OK." autofocus></textarea><span class="cx-count"></span></div>
      <div class="cx-field"><label class="cx-sens"><input type="checkbox" id="cxTSens"><span><b>Sensitive</b><small>Only agents with Full access can read it</small></span></label></div>
      <div class="cx-field"><details class="cx-adv" id="cxTAdv"><summary>More options</summary><div class="cx-adv-body"><div class="cx-stack"><label class="cx-f"><span>Date</span><input type="date" id="cxTDate"></label><label class="cx-f"><span>Link</span><input id="cxTLink" placeholder="https://&hellip;"></label></div></div></details></div>
    </div>
    <div class="cx-dlg-foot"><p class="cx-err" id="cxTeachFoot" role="alert"></p><button type="button" data-close>Cancel</button><button type="submit" class="primary">Save</button></div>
  </form>
</dialog>

<dialog class="cx-dialog" id="cxSource" aria-labelledby="cxSourceTitle">
  <form method="dialog" class="cx-form" id="cxSourceForm" novalidate>
    <div class="cx-dlg-head"><h2 id="cxSourceTitle">Connect a source</h2><button type="button" class="cx-x" data-close aria-label="Close"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12"/></svg></button></div>
    <div class="cx-dlg-body">
      <div class="cx-field" id="cxSRecipesWrap">
        <p class="cx-picked" id="cxSLockedHint" style="margin:0" hidden></p>
        <div class="cx-pickgroup" id="cxSMcpAppsWrap"><span class="cx-field-k">Your connected apps</span><div class="cx-tiles" id="cxSMcpApps"></div></div>
        <div class="cx-pickgroup"><span class="cx-field-k">Popular</span><div class="cx-tiles" id="cxSRecipes"></div></div>
        <div class="cx-callout" id="cxSRecipeCallout" hidden></div>
        <div class="cx-pickgroup"><span class="cx-field-k">Something else</span><div class="cx-tiles">
          <button type="button" class="cx-tile" id="cxSPickFile">Upload a CSV<small>A bank or app export</small></button>
          <button type="button" class="cx-tile" id="cxSPickApi">Custom API<small>Any JSON web address</small></button>
        </div></div>
        <p class="hint" id="cxSMcpAppsHint"></p>
      </div>
      <div id="cxSSetup" hidden>
        <div class="cx-field" id="cxSPickedWrap"><div class="cx-picked"><span id="cxSPicked"></span><span class="le-topbar-gap"></span><button type="button" class="cx-link" id="cxSChange">Change</button></div><p class="hint" id="cxSRecipeHint"></p></div>
        <div class="cx-field" id="cxSMcpWrap" hidden>
          <div class="cx-stack"><label class="cx-f"><span>App</span><select id="cxSMcpApp"></select></label><label class="cx-f"><span>What to read</span><select id="cxSMcpTool"></select></label></div>
          <p class="hint" id="cxSMcpToolDesc">Read-only: a source never changes anything in the app.</p>
          <details class="cx-adv" id="cxSMcpArgsAdv"><summary>Tool settings</summary><div class="cx-adv-body"><textarea id="cxSMcpArgs" maxlength="4000" placeholder="{&quot;limit&quot;: 50}"></textarea><p class="hint">JSON. Dates fill in each run: {today}, {yesterday}, {from_date}, {to_date}.</p><div class="cx-row"><button type="button" id="cxSMcpRefresh">Reload the list</button></div></div></details>
        </div>
        <div id="cxSApiAdvWrap"><div id="cxSApiAdv">
          <div class="cx-field" id="cxSUrlWrap"><label for="cxSUrl">Web address</label><input id="cxSUrl" placeholder="https://api.example.com/stats?day={yesterday}">
            <p class="hint" id="cxSUrlHint">Must answer with JSON. Dates fill in each run: {today}, {yesterday}, {from_date}, {to_date}.</p></div>
          <div class="cx-field" id="cxSKeyWrap"><span class="cx-field-k">Key</span>
            <div class="cx-stack"><select id="cxSAuth" aria-label="How the key is sent"><option value="none">No key needed</option><option value="bearer">Bearer token</option><option value="header">In a header</option><option value="query">In the address</option></select><select id="cxSKeyFrom" aria-label="Which key"><option value="">Its own key</option></select></div>
            <div class="cx-stack"><input id="cxSAuthName" placeholder="Header name, e.g. x-api-key" hidden><input id="cxSKey" type="password" autocomplete="off" placeholder="Key" hidden></div>
            <div class="cx-keybox" id="cxSNewKeyBox" hidden>
              <div class="cx-stack"><input id="cxSNewKeyName" maxlength="64" placeholder="Key name, e.g. STRIPE_KEY" autocomplete="off" aria-label="Shared key name"><input id="cxSNewKeyVal" type="password" autocomplete="off" placeholder="Paste the key or token" aria-label="Shared key value"></div>
              <input id="cxSNewKeySites" placeholder="May be sent to, e.g. api.stripe.com, *.stripe.com" autocomplete="off" aria-label="May be sent to">
              <div class="cx-row"><button type="button" class="primary" id="cxSNewKeySave">Save shared key</button><button type="button" id="cxSNewKeyCancel">Cancel</button><span class="hint" id="cxSNewKeyMsg"></span></div>
            </div>
            <p class="hint" id="cxSKeyHint">Saved as a workspace setting, never shown again.</p></div>
          <div class="cx-field" id="cxSRecApi" hidden><span class="cx-field-k">More than one page?</span>
            <div class="cx-stack"><select id="cxSPage" aria-label="Pages"><option value="none">One page</option><option value="page">Numbered pages (?page=1, 2&hellip;)</option><option value="next">A next-page link</option><option value="cursor">A cursor (after the last row)</option></select><input id="cxSPageParam" placeholder="Parameter, e.g. page" hidden><input id="cxSPageFrom" placeholder="Cursor from, e.g. id" hidden><input id="cxSPageMore" placeholder="More flag, e.g. has_more" hidden></div></div>
        </div></div>
        <div class="cx-field" id="cxSRecWrap" hidden>
          <div id="cxSFileWrap"><label class="cx-dropzone" id="cxSFileDrop"><input type="file" id="cxSFile" accept=".csv,text/csv"><b id="cxSFileK">Choose a CSV file</b><span id="cxSFileName">or drop it here</span></label>
            <p class="hint" id="cxSFileHint">Up to 5 MB. Kept here, since it&rsquo;s the only copy.</p></div>
          <div class="cx-stack" id="cxSRecRowsWrap"><label class="cx-f"><span>Where the rows are</span><input id="cxSRows" placeholder="Found by Test, e.g. data"></label><label class="cx-f"><span>Only these fields <small>(optional)</small></span><input id="cxSCols" placeholder="e.g. date, vendor, amount"></label></div>
        </div>
        <div class="cx-field"><label for="cxSName">Name</label><input id="cxSName" maxlength="60" data-required="Give the source a name." placeholder="e.g. Stripe charges"></div>
        <div class="cx-field" id="cxSModeWrap"><span class="cx-field-k">What should it bring in?</span>
          <div class="cx-modes" role="radiogroup" aria-label="What it brings in">
            <label class="cx-mode"><input type="radio" name="cxSMode" value="fields" checked><span>Numbers</span><small>Tracked day by day</small></label>
            <label class="cx-mode"><input type="radio" name="cxSMode" value="digest"><span>A daily summary</span><small>A model notes what changed</small></label>
            <label class="cx-mode"><input type="radio" name="cxSMode" value="records"><span>Rows</span><small>Read live, never stored</small></label>
          </div></div>
        <div class="cx-field" id="cxSLookWrap" hidden><label for="cxSLook">What should the summary look for?</label><textarea id="cxSLook" maxlength="1000" placeholder="e.g. Which issues are overdue or blocked? Anything unusual against last week?"></textarea></div>
        <div class="cx-field" id="cxSTestWrap"><div class="cx-row"><span class="cx-field-k" id="cxSKeepK">Numbers to keep</span><span class="le-topbar-gap"></span><button type="button" id="cxSTest">Test</button></div>
          <p class="cx-test hint" id="cxSTestOut">Press Test, then tick the numbers to keep.</p>
          <div class="cx-fields" id="cxSFields" hidden></div></div>
        <div class="cx-field" id="cxSEveryWrap"><span class="cx-field-k">How often</span>
          <div class="cx-stack"><select id="cxSEvery" aria-label="How often"><option value="1d">Daily</option><option value="12h">Every 12 hours</option><option value="6h">Every 6 hours</option><option value="1h">Every hour</option></select><input type="time" id="cxSAt" value="08:00" aria-label="At"></div></div>
        <div class="cx-field"><label class="cx-sens"><input type="checkbox" id="cxSSens"><span><b>Sensitive</b><small>Only agents with Full access can read it</small></span></label></div>
        <div class="cx-field"><details class="cx-adv" id="cxSAdv"><summary>More options</summary><div class="cx-adv-body"><label class="cx-f"><span>Area</span><select id="cxSArea" data-area-select></select></label></div></details></div>
      </div>
    </div>
    <div class="cx-dlg-foot"><p class="cx-err" id="cxSourceFoot" role="alert"></p><button type="button" data-close>Cancel</button><button type="submit" class="primary" id="cxSSave">Save</button></div>
  </form>
</dialog>

<dialog class="cx-dialog" id="cxPerson" aria-labelledby="cxPersonTitle">
  <form method="dialog" class="cx-form" id="cxPersonForm" novalidate>
    <div class="cx-dlg-head"><h2 id="cxPersonTitle">Add a person</h2><button type="button" class="cx-x" data-close aria-label="Close"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12"/></svg></button></div>
    <div class="cx-dlg-body">
      <div class="cx-field"><div class="cx-stack"><label class="cx-f"><span>Name</span><input id="cxEName" maxlength="80" data-required="Add their name." placeholder="e.g. Maria" autofocus></label><label class="cx-f"><span>Role</span><input id="cxERole" maxlength="80" placeholder="e.g. Head of sales"></label></div></div>
      <div class="cx-field"><label for="cxEApproves">What do they approve? <small class="hint">(optional)</small></label><input id="cxEApproves" maxlength="300" placeholder="e.g. refunds over $200, new vendors"></div>
      <div class="cx-field"><span class="cx-field-k">Areas they own <small class="hint">(optional)</small></span><div class="cx-checks cx-pills" id="cxEAreas"></div></div>
      <div class="cx-field"><details class="cx-adv" id="cxEAdv"><summary>More options</summary><div class="cx-adv-body">
        <label class="cx-f"><span>Also owns <small>(one a line)</small></span><textarea id="cxEOwns" maxlength="3000" placeholder="vendor: our hosting&#10;customer: Acme"></textarea></label>
        <label class="cx-f"><span>Note</span><input id="cxENote" maxlength="500"></label>
      </div></details></div>
    </div>
    <div class="cx-dlg-foot"><button type="button" class="cx-link danger" id="cxERemove" hidden>Remove</button><p class="cx-err" id="cxPersonFoot" role="alert"></p><button type="button" data-close>Cancel</button><button type="submit" class="primary">Save</button></div>
  </form>
</dialog>

<dialog class="cx-dialog" id="cxPlan" aria-labelledby="cxPlanTitle">
  <form method="dialog" class="cx-form" id="cxPlanForm" novalidate>
    <div class="cx-dlg-head"><h2 id="cxPlanTitle">Add a plan</h2><button type="button" class="cx-x" data-close aria-label="Close"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12"/></svg></button></div>
    <div class="cx-dlg-body">
      <div class="cx-field"><span class="cx-field-k">What is it?</span>
        <select id="cxLType" hidden><option value="project" data-desc="Something to finish">Project</option><option value="deadline" data-desc="A date not to miss">Deadline</option><option value="commitment" data-desc="A promise to someone">Commitment</option><option value="decision" data-desc="A bet to check later">Decision</option><option value="target" data-desc="A number to hit">Target</option></select>
        <div class="cx-choices" data-choices="cxLType"></div></div>
      <div class="cx-field"><label for="cxLName">Name</label><input id="cxLName" maxlength="120" data-required="Give it a name." placeholder="e.g. Open the second shop"></div>
      <div class="cx-field" id="cxLExpWrap" hidden><label for="cxLExpected">What should it lead to?</label><textarea id="cxLExpected" maxlength="500" placeholder="e.g. Refunds down 10% by March, without fewer orders"></textarea></div>
      <div class="cx-field"><label for="cxLDue" id="cxLDueK">Due</label><div class="cx-row"><input type="date" id="cxLDue" style="flex:0 1 180px"><div class="cx-quick" data-date-for="cxLDue"><button type="button" data-days="7">In a week</button><button type="button" data-days="30">In a month</button><button type="button" data-days="90">In 3 months</button><button type="button" data-days="">No date</button></div></div></div>
      <div class="cx-field" id="cxLStatusWrap" hidden><label class="cx-f"><span>Status</span><select id="cxLStatus"><option value="open">Open</option><option value="done">Done</option><option value="dropped">Dropped</option></select></label></div>
      <div class="cx-field" id="cxLOutWrap" hidden><span class="cx-field-k">How did it go?</span><div class="cx-stack"><select id="cxLResult" aria-label="Result"><option value="">Not known yet</option><option value="worked">Worked</option><option value="partly">Partly worked</option><option value="did_not">Did not work</option><option value="unclear">Unclear</option></select><input id="cxLOutNote" maxlength="500" placeholder="What happened" aria-label="What happened"></div></div>
      <div class="cx-field"><label class="cx-sens"><input type="checkbox" id="cxLSens"><span><b>Sensitive</b><small>Only agents with Full access can read it</small></span></label></div>
      <div class="cx-field"><details class="cx-adv" id="cxLAdv"><summary>More options</summary><div class="cx-adv-body">
        <div class="cx-stack"><label class="cx-f"><span>Amount</span><input id="cxLAmount" type="number" step="any" placeholder="e.g. 2400"></label><label class="cx-f"><span>Unit</span><input id="cxLUnit" maxlength="20" placeholder="e.g. $"></label></div>
        <div class="cx-stack"><label class="cx-f" id="cxLOwnerWrap"><span>Owner</span><select id="cxLOwner"></select></label><label class="cx-f"><span>Area</span><select id="cxLArea" data-area-select></select></label></div>
        <label class="cx-f"><span>Note</span><input id="cxLNote" maxlength="1000"></label>
      </div></details></div>
    </div>
    <div class="cx-dlg-foot"><p class="cx-err" id="cxPlanFoot" role="alert"></p><button type="button" data-close>Cancel</button><button type="submit" class="primary">Save</button></div>
  </form>
</dialog>

<dialog class="cx-dialog" id="cxDoc" aria-labelledby="cxDocTitle">
  <form method="dialog" class="cx-form" id="cxDocForm" novalidate>
    <div class="cx-dlg-head"><h2 id="cxDocTitle">Add a document</h2><button type="button" class="cx-x" data-close aria-label="Close"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12"/></svg></button></div>
    <div class="cx-dlg-body">
      <div class="cx-field"><span class="cx-field-k">What kind?</span>
        <select id="cxDType" hidden><option value="contract">Contract</option><option value="policy">Policy</option><option value="price_list">Price list</option><option value="other">Other</option></select>
        <div class="cx-choices compact" data-choices="cxDType"></div></div>
      <div class="cx-field"><label for="cxDName">Title</label><input id="cxDName" maxlength="120" data-required="Give it a title." placeholder="e.g. Office lease"></div>
      <div class="cx-field"><span class="cx-field-k">Text</span>
        <label class="cx-dropzone" id="cxDDrop"><input type="file" id="cxDFile" accept=".txt,.md,text/plain,text/markdown"><b>Choose a .txt or .md file</b><span id="cxDFileName">or drop it here, or paste the text below</span></label>
        <textarea id="cxDText" maxlength="300000" data-count data-required="Paste the text, or choose a file." placeholder="Paste the text here"></textarea><span class="cx-count"></span></div>
      <div class="cx-field" id="cxDTermsWrap" hidden><label class="cx-sens"><input type="checkbox" id="cxDTerms" checked><span><b>Find renewal and notice dates</b><small>Puts them on Plans for you to approve (one model call)</small></span></label></div>
      <div class="cx-field"><label class="cx-sens"><input type="checkbox" id="cxDSens"><span><b>Sensitive</b><small>Only agents with Full access can read it</small></span></label></div>
      <div class="cx-field"><details class="cx-adv" id="cxDAdv"><summary>More options</summary><div class="cx-adv-body">
        <div class="cx-stack"><label class="cx-f"><span>Link to the original</span><input id="cxDLink" maxlength="500" placeholder="https://&hellip;"></label><label class="cx-f"><span>Area</span><select id="cxDArea" data-area-select></select></label></div>
      </div></details></div>
    </div>
    <div class="cx-dlg-foot"><p class="cx-err" id="cxDocFoot" role="alert"></p><button type="button" data-close>Cancel</button><button type="submit" class="primary">Save</button></div>
  </form>
</dialog>

<dialog class="cx-dialog" id="cxTarget" aria-labelledby="cxTargetTitle">
  <form method="dialog" class="cx-form" id="cxTargetForm" novalidate>
    <div class="cx-dlg-head"><h2 id="cxTargetTitle">Add a target</h2><button type="button" class="cx-x" data-close aria-label="Close"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12"/></svg></button></div>
    <div class="cx-dlg-body">
      <div class="cx-field" id="cxGNone" hidden><p class="hint" style="margin:0">A target follows a number, and nothing brings numbers in yet.</p><div class="cx-row"><button type="button" class="primary" id="cxGAddSrc">Connect a source</button></div></div>
      <div id="cxGForm">
        <div class="cx-field"><label for="cxGMetric">Which number?</label><select id="cxGMetric"></select><p class="hint" id="cxGLatest"></p></div>
        <div class="cx-field"><span class="cx-field-k">The goal</span>
          <div class="cx-stack"><select id="cxGDir" aria-label="At least or at most"><option value="at_least">At least</option><option value="at_most">At most</option></select><input id="cxGValue" type="number" step="any" placeholder="Number" aria-label="Number" data-required="Enter the number to reach."><input id="cxGUnit" maxlength="20" placeholder="Unit, e.g. $" aria-label="Unit"><select id="cxGPeriod" aria-label="Period"><option value="week">a week</option><option value="month">a month</option><option value="day">a day</option></select></div>
          <p class="cx-preview" id="cxGPreview"></p></div>
        <div class="cx-field"><label for="cxGName">Name <small class="hint">(optional)</small></label><input id="cxGName" maxlength="80" placeholder="e.g. Weekly orders"></div>
        <div class="cx-field"><details class="cx-adv" id="cxGAdv"><summary>More options</summary><div class="cx-adv-body">
          <div class="cx-stack"><label class="cx-f"><span>Count it as</span><select id="cxGAgg"><option value="sum">Total of the days</option><option value="average">Daily average</option><option value="last">Latest value</option></select></label><label class="cx-f"><span>One part only</span><input id="cxGPart" maxlength="80" placeholder="optional"></label></div>
          <label class="cx-f"><span>Note</span><input id="cxGNote" maxlength="500" placeholder="Why this number"></label>
        </div></details></div>
      </div>
    </div>
    <div class="cx-dlg-foot"><p class="cx-err" id="cxTargetFoot" role="alert"></p><button type="button" data-close>Cancel</button><button type="submit" class="primary" id="cxGSave">Save</button></div>
  </form>
</dialog>

<dialog class="cx-builder" id="cxBuilder" aria-labelledby="cxBuilderTitle">
  <div class="cx-builder-head"><h2 id="cxBuilderTitle">Context Builder</h2><button type="button" id="cxBuilderReset">Start over</button><button type="button" id="cxBuilderClose">Close</button></div>
  <div class="cx-chat" id="cxChat"></div>
  <form class="cx-compose" id="cxCompose">
    <textarea id="cxSay" maxlength="4000" placeholder="e.g. We sell online and use a CRM, a helpdesk and accounting software. I want to know where money leaks and why customers leave."></textarea>
    <div class="cx-compose-row"><p class="hint" id="cxSayHint">Nothing runs until you approve.</p><button type="submit" class="primary" id="cxSend">Send</button></div>
  </form>
</dialog>
${consoleShellScript}
<script>
${renderMarkdownScript}
(function () {
  var esc = window.leShell.esc;
  var ago = window.leShell.ago;
  var page = document.getElementById('cxPage');
  var params = new URLSearchParams(location.search);
  var VIEWS = ['overview', 'memory', 'data', 'plans'];
  // Older tab links and section names still land on their exact section.
  var ALIAS = { goals: 'plans', about: 'overview', profile: 'overview', targets: 'plans', access: 'overview', metrics: 'data', records: 'data', sources: 'overview', notes: 'memory', library: 'memory', documents: 'memory' };
  var ANCHOR = { about: 'cx-sec-profile', profile: 'cx-sec-profile', targets: 'cx-sec-targets', plans: 'cx-sec-plans', access: 'cx-sec-access', metrics: 'cx-sec-metrics', records: 'cx-sec-records', library: 'cx-sec-library', documents: 'cx-sec-library', notes: 'cx-sec-notes' };
  function viewOf(name) { return VIEWS.indexOf(name) >= 0 ? name : (ALIAS[name] || 'overview'); }
  var initialParam = params.get('view');
  var view = viewOf(initialParam);
  var pendingAnchor = ANCHOR[initialParam] || '';
  var targets = [];
  var people = [];
  var areaList = [];
  var plans = [];
  var docs = [];
  var canReadTerms = false;
  var docText = {};
  var viewingDoc = '';
  var editingPerson = null;
  var editingPlan = null;
  var editingDoc = null;
  var profile = { about: '' };
  var goals = [];
  var editingProfile = false;
  var editingTarget = null;
  var metrics = [];
  var openMetric = '';
  var metricDetail = null;
  var notes = [];
  var allNoteKinds = [];
  var notesReq = 0;
  var searchTimer = 0;
  var sources = [];
  var mcpApps = [];
  var recipeList = [];
  var mcpToolsByApp = {};
  var sourceKind = 'api';
  var activeRecipe = null;
  var canSaveKeys = false;
  var kindFilter = '';
  var query = '';
  var editing = '';
  var confirming = '';
  var editingSource = null;
  var picked = {};
  var testFields = [];
  var builder = { enabled: false, ready: false, display: [] };
  var savedKeys = [];
  var builderBusy = false;
  var banner = null;
  var accessData = { agents: [], tiers: [], sensitiveTags: ['sensitive', 'payroll', 'hr', 'legal', 'confidential'] };
  var SENS_WORDS = ['payroll', 'salary', 'salaries', 'confidential', 'private', 'nda', 'tax return', 'legal', 'hr'];
  function isSensitiveTagClient(tag) {
    var k = String(tag || '').trim().toLowerCase();
    var list = accessData.sensitiveTags || ['sensitive', 'private', 'payroll', 'hr', 'legal', 'confidential'];
    return !!k && list.indexOf(k) >= 0;
  }
  function isItemSensitive(item, tag) {
    if (item && item.sensitive === true) return true;
    if (item && item.sensitive === false) return false;
    return isSensitiveTagClient(tag);
  }
  function looksSensitiveTitle(text) {
    var s = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
    return SENS_WORDS.some(function (w) { return s.indexOf(' ' + w + ' ') >= 0; });
  }
  function visChip(item, tag) {
    return isItemSensitive(item, tag)
      ? '<span class="cx-chip sens" title="Hidden from Standard agents; only Full (+ Sensitive) agents can read it">Sensitive</span>'
      : '';
  }

  function activeSpace() {
    return (window.leShell && window.leShell.space) ? window.leShell.space() : 'default';
  }
  function spaceLabel() {
    var nm = window.leShell && window.leShell.spaceName ? window.leShell.spaceName() : '';
    return nm || 'this space';
  }
  function updateSpacePill() {
    var pill = document.getElementById('cxSpacePill');
    if (!pill || !window.leShell || !window.leShell.spaceName) return;
    var nm = window.leShell.spaceName();
    var multi = (window.leShell.spaces && window.leShell.spaces().length > 1) || activeSpace() !== 'default' || nm !== 'Default';
    pill.textContent = nm;
    pill.hidden = !multi;
  }
  function api(method, url, body) {
    var sp = activeSpace();
    var target = url;
    var payload = body;
    if (method === 'GET' && url.indexOf('/context/') === 0 && url.indexOf('space=') === -1 && url.indexOf('/context/recipes') !== 0 && url.indexOf('/context/mcp/') !== 0 && url.indexOf('/context/metrics') !== 0) {
      target = url + (url.indexOf('?') >= 0 ? '&' : '?') + 'space=' + encodeURIComponent(sp);
    }
    if ((method === 'POST' || (method === 'PUT' && url === '/context/profile')) && url.indexOf('/context/') === 0 && payload && typeof payload === 'object' && payload.space === undefined) {
      payload = Object.assign({}, payload, { space: sp });
    }
    var opts = { method: method, headers: { 'content-type': 'application/json' } };
    if (payload !== undefined) opts.body = JSON.stringify(payload);
    return fetch(target, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) throw new Error(data.error || ('HTTP ' + r.status));
        return data;
      });
    });
  }
  // ---- Form helpers shared by every add/edit dialog ----
  // Choice cards stand in for a hidden select (data-choices="selectId"), so
  // the code that reads and sets the select's value stays the same.
  function syncChoices(root) {
    (root || document).querySelectorAll('[data-choices]').forEach(function (box) {
      var sel = document.getElementById(box.getAttribute('data-choices'));
      if (!sel) return;
      box.innerHTML = [].map.call(sel.options, function (o) {
        var desc = o.getAttribute('data-desc');
        return '<button type="button" class="cx-choice" data-choice="' + esc(o.value) + '" aria-pressed="' + (o.value === sel.value ? 'true' : 'false') + '"' + (sel.disabled ? ' disabled' : '') + '>' + esc(o.textContent) + (desc ? '<small>' + esc(desc) + '</small>' : '') + '</button>';
      }).join('');
    });
  }
  function dayPlus(n) {
    var d = new Date(Date.now() + n * 86400000);
    var m = String(d.getMonth() + 1); if (m.length < 2) m = '0' + m;
    var day = String(d.getDate()); if (day.length < 2) day = '0' + day;
    return d.getFullYear() + '-' + m + '-' + day;
  }
  function syncCounts(root) {
    (root || document).querySelectorAll('textarea[data-count]').forEach(function (ta) {
      var out = ta.nextElementSibling;
      if (out && out.classList.contains('cx-count')) out.textContent = ta.value.length ? ta.value.length.toLocaleString() + ' / ' + Number(ta.maxLength).toLocaleString() : '';
    });
  }
  function setBusy(form, on) {
    var btn = form && form.querySelector('.cx-dlg-foot [type="submit"]');
    if (!btn) return;
    if (on) { if (!btn.hasAttribute('data-label')) btn.setAttribute('data-label', btn.textContent); btn.disabled = true; btn.textContent = 'Saving…'; }
    else if (btn.hasAttribute('data-label')) { btn.disabled = false; btn.textContent = btn.getAttribute('data-label'); btn.removeAttribute('data-label'); }
  }
  function formError(id, msg) {
    var el = document.getElementById(id);
    if (!el) return;
    el.textContent = msg;
    setBusy(el.closest('form'), false);
  }
  // Opens a dialog with its choices, counters and Save button fresh.
  function show(d) {
    var form = d.querySelector('form');
    setBusy(form, false);
    d.querySelectorAll('.cx-invalid').forEach(function (x) { x.classList.remove('cx-invalid'); });
    syncChoices(d);
    syncCounts(d);
    d.showModal();
    // Start typing at once: the first text field showing.
    var first = [].filter.call(d.querySelectorAll('.cx-dlg-body input:not([type]), .cx-dlg-body input[type="number"], .cx-dlg-body textarea'), function (x) { return !x.closest('[hidden]') && !x.closest('details:not([open])'); })[0];
    if (first) first.focus();
  }
  document.addEventListener('click', function (e) {
    var c = e.target.closest('[data-choice]');
    if (c) {
      var box = c.closest('[data-choices]');
      var sel = document.getElementById(box.getAttribute('data-choices'));
      if (sel.disabled) return;
      sel.value = c.getAttribute('data-choice');
      sel.dispatchEvent(new Event('change'));
      syncChoices(box.parentNode);
      return;
    }
    var q = e.target.closest('[data-date-for] [data-days]');
    if (q) {
      var days = q.getAttribute('data-days');
      document.getElementById(q.closest('[data-date-for]').getAttribute('data-date-for')).value = days === '' ? '' : dayPlus(Number(days));
    }
  });
  document.addEventListener('input', function (e) {
    if (e.target.matches && e.target.matches('textarea[data-count]')) syncCounts(e.target.parentNode);
    if (e.target.classList && e.target.classList.contains('cx-invalid') && String(e.target.value).trim()) e.target.classList.remove('cx-invalid');
  });
  // Before any dialog's own submit handler: required fields, then "Saving…".
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form.classList || !form.classList.contains('cx-form')) return;
    var missing = [].filter.call(form.querySelectorAll('[data-required]'), function (el) { return !el.closest('[hidden]') && !String(el.value).trim(); })[0];
    if (missing) {
      e.preventDefault();
      e.stopImmediatePropagation();
      var err = form.querySelector('.cx-err');
      if (err) err.textContent = missing.getAttribute('data-required');
      missing.classList.add('cx-invalid');
      missing.focus();
      return;
    }
    var err2 = form.querySelector('.cx-err');
    if (err2) err2.textContent = '';
    setBusy(form, true);
  }, true);
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return;
    var form = e.target.closest && e.target.closest('dialog.cx-dialog form');
    if (form) { e.preventDefault(); form.requestSubmit(); }
  });
  document.querySelectorAll('dialog.cx-dialog').forEach(function (d) {
    d.addEventListener('close', function () { setBusy(d.querySelector('form'), false); });
    // A click on the dimmed backdrop (it lands on the dialog itself) closes it;
    // a drag that starts inside, like selecting text, doesn't.
    var downOutside = false;
    d.addEventListener('mousedown', function (e) { downOutside = e.target === d; });
    d.addEventListener('click', function (e) { if (e.target === d && downOutside) d.close(); downOutside = false; });
  });
  // A drop zone: a file dropped on it goes to its file input.
  function dropZone(zoneId, inputId) {
    var zone = document.getElementById(zoneId);
    var input = document.getElementById(inputId);
    zone.addEventListener('dragover', function (e) { e.preventDefault(); zone.classList.add('is-over'); });
    zone.addEventListener('dragleave', function () { zone.classList.remove('is-over'); });
    zone.addEventListener('drop', function (e) {
      e.preventDefault();
      zone.classList.remove('is-over');
      if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
      input.files = e.dataTransfer.files;
      input.dispatchEvent(new Event('change'));
    });
  }
  function tagsOf(text) {
    return String(text || '').split(',').map(function (t) { return t.trim(); }).filter(Boolean);
  }
  function today() {
    var d = new Date();
    var m = String(d.getMonth() + 1); if (m.length < 2) m = '0' + m;
    var day = String(d.getDate()); if (day.length < 2) day = '0' + day;
    return d.getFullYear() + '-' + m + '-' + day;
  }
  function sourceLabel(s) {
    if (s === 'person') return 'you';
    return s;
  }
  function scrollToAnchor(id) {
    if (!id) return;
    var el = document.getElementById(id);
    var fold = el && el.querySelector('details.cx-access');
    if (fold) { fold.open = true; accessOpen = true; }
    if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function bannerHtml() {
    if (!banner) return '';
    var act = '';
    if (banner.kind === 'csv' && banner.sourceId) {
      act = '<a class="cx-btn-link primary" href="/radar?autoscan=context">Scan with Agent Radar &rarr;</a>';
    } else if (banner.kind === 'doc') {
      act = '<a class="cx-btn-link primary" href="/radar?autoscan=context">Scan with Agent Radar &rarr;</a>' +
        (banner.docId && canReadTerms ? '<button type="button" data-doc-terms="' + esc(banner.docId) + '">Find dates</button>' : '');
    } else if (banner.kind === 'radar') {
      act = '<a class="cx-btn-link primary" href="/radar?autoscan=context">Scan with Agent Radar &rarr;</a>';
    }
    var cls = banner.kind === 'error' ? ' cx-last bad' : '';
    return '<div class="cx-banner" role="status"><div class="' + cls.trim() + '"><b>' + esc(banner.title) + '</b>' + (banner.detail ? ' &mdash; ' + esc(banner.detail) : '') + '</div>' +
      '<div class="cx-banner-act">' + act + '<button type="button" class="cx-link" data-banner-close>Dismiss</button></div></div>';
  }
  function allDrafts() {
    return {
      sources: sources.filter(function (x) { return x.draft; }),
      targets: targets.filter(function (x) { return x.draft; }),
      plans: plans.filter(function (x) { return x.draft; })
    };
  }
  function sourceBlocked(s) {
    return s.kind === 'mcp' ? !s.keySaved : (s.auth.type !== 'none' && !s.keySaved);
  }
  function mcpAppTitle(appName) {
    var a = mcpApps.filter(function (x) { return x.appName === appName; })[0];
    return a ? a.title : appName;
  }
  function sourceSubtitle(s) {
    if (s.kind === 'mcp' && s.mcp) return 'MCP · ' + mcpAppTitle(s.mcp.appName) + ' → ' + s.mcp.tool;
    return s.url;
  }
  function readyDrafts(d) {
    var readySources = d.sources.filter(function (s) { return !sourceBlocked(s); });
    return { sources: readySources, targets: d.targets, plans: d.plans };
  }

  // ---- Notes ----
  function loadNotes() {
    var seq = ++notesReq;
    var url = '/context/notes?limit=100';
    var q = query.trim();
    if (q) url += '&query=' + encodeURIComponent(q);
    if (kindFilter) url += '&kind=' + encodeURIComponent(kindFilter);
    return api('GET', url).then(function (data) {
      if (seq !== notesReq) return;
      notes = data.notes || [];
      if (!q && !kindFilter) {
        allNoteKinds = [];
        notes.forEach(function (n) { if (allNoteKinds.indexOf(n.kind) < 0) allNoteKinds.push(n.kind); });
        allNoteKinds.sort();
      } else {
        notes.forEach(function (n) { if (allNoteKinds.indexOf(n.kind) < 0) allNoteKinds.push(n.kind); });
        allNoteKinds.sort();
      }
    });
  }
  var NOTE_KIND_LABEL = {
    report: 'From source',
    run: 'From agent run',
    fact: 'From you'
  };
  function noteKindLabel(k, note) {
    if (k === 'report' && note && !(note.about || []).some(function (t) { return t.indexOf('source:src_') === 0; })) {
      return note.source === 'person' ? 'From you' : 'From agent';
    }
    return NOTE_KIND_LABEL[k] || k;
  }
  function noteHtml(n) {
    // A source tags its notes with its id (source:src_…); its name already shows as the author.
    // Older workflow run notes saved before the task -> workflow rename carry task:…; show workflow:….
    var shownTags = n.about
      .filter(function (t) { return t.indexOf('source:src_') !== 0; })
      .map(function (t) { return n.kind === 'run' && t.indexOf('task:') === 0 ? 'workflow:' + t.slice(5) : t; });
    var tags = shownTags.length ? '<div class="cx-tags">' + shownTags.map(function (t) { return '<span class="cx-chip tag">' + esc(t) + '</span>'; }).join('') + '</div>' : '';
    var linkHref = n.link ? window.leShell.safeWebUrl(n.link) : '';
    var link = linkHref ? ' <a class="cx-link" href="' + esc(linkHref) + '"' + (linkHref.charAt(0) === '/' ? '' : ' target="_blank" rel="noopener"') + '>' + (n.kind === 'run' ? 'View run' : 'Open link') + '</a>' : '';
    var meta = 'by ' + esc(sourceLabel(n.source)) + ' &middot; ' + esc(ago(n.edited || n.at)) + (n.edited ? ' (edited)' : '');
    var body;
    if (editing === n.id) {
      var sensNow = isItemSensitive(n, n.kind);
      body = '<div class="cx-edit"><textarea data-edit-text maxlength="1000">' + esc(n.text) + '</textarea>' +
        '<label class="cx-checks"><input type="checkbox" data-edit-sens' + (sensNow ? ' checked' : '') + '><span>Sensitive</span></label>' +
        '<div class="cx-actions"><button type="button" class="primary" data-save="' + esc(n.id) + '">Save</button><button type="button" data-cancel>Cancel</button></div></div>';
    } else {
      body = '<p class="cx-text">' + esc(n.text) + '</p>' + tags;
    }
    var actions = confirming === n.id
      ? '<span class="cx-actions">Remove this note? <button type="button" class="cx-link danger" data-del-yes="' + esc(n.id) + '">Remove</button><button type="button" class="cx-link" data-del-no>Keep</button></span>'
      : '<span class="cx-actions"><button type="button" class="cx-link" data-edit="' + esc(n.id) + '">Edit</button><button type="button" class="cx-link danger" data-del="' + esc(n.id) + '">Remove</button></span>';
    var kindChip = n.kind ? '<span class="cx-chip kind">' + esc(n.kind === 'rule' ? 'Learned rule' : noteKindLabel(n.kind, n)) + '</span>' : '';
    var trustChip = n.trust === 'human_approved' ? '<span class="cx-chip ok">Verified</span>' : (n.kind === 'run' && n.trust === 'unreviewed' ? '<span class="cx-chip">Auto run</span>' : '');
    return '<article class="cx-note"><div class="cx-note-top">' + kindChip + trustChip + visChip(n, n.kind) + '<span class="cx-meta">' + meta + link + '</span></div>' + body + (editing === n.id ? '' : actions) + '</article>';
  }
  function notesSectionHtml() {
    var head = '<div class="cx-block-head"><h2>Notes</h2><span class="le-topbar-gap"></span><button type="button" data-sadd="digest">+ Add daily summary</button><button type="button" data-teach-add>+ Teach a fact</button></div>';
    var lead = '<p class="cx-lead">Dated facts from you, your agents and your sources.</p>';
    var srcs = sourcesBlock('digest', 'notes');
    var hasFilter = !!(query.trim() || kindFilter);
    if (!notes.length && !hasFilter) {
      return '<section class="cx-block" id="cx-sec-notes">' + head + lead + srcs + '<div class="cx-empty"><strong>No notes yet.</strong><span>They appear as agents work. Add one with + Teach a fact.</span></div></section>';
    }
    var kinds = allNoteKinds.slice();
    if (kindFilter && kinds.indexOf(kindFilter) < 0) kinds.push(kindFilter);
    var bar = kinds.length ? '<div class="cx-bar" aria-label="Filter notes by source"><button type="button" class="cx-kind" data-kind="" aria-pressed="' + (kindFilter ? 'false' : 'true') + '">All</button>' +
      kinds.map(function (k) { return '<button type="button" class="cx-kind" data-kind="' + esc(k) + '" aria-pressed="' + (kindFilter === k ? 'true' : 'false') + '">' + esc(noteKindLabel(k)) + '</button>'; }).join('') + '</div>' : '';
    var html = '';
    var day = '';
    notes.forEach(function (n) {
      if (n.date !== day) { day = n.date; html += '<h3 class="cx-day">' + esc(day) + '</h3>'; }
      html += noteHtml(n);
    });
    var emptySearch = query.trim() ? '<p class="hint">No notes match &ldquo;' + esc(query.trim()) + '&rdquo;.</p>' : '<p class="hint">No notes match.</p>';
    return '<section class="cx-block" id="cx-sec-notes">' + head + lead + srcs + bar + '<div class="cx-notes">' + (html || emptySearch) + '</div></section>';
  }

  // ---- Sources ----
  function loadSources() {
    return api('GET', '/context/sources').then(function (data) { sources = data.sources || []; canSaveKeys = !!data.canSaveKeys; });
  }
  function loadRecipes() {
    return api('GET', '/context/recipes').then(function (data) {
      mcpApps = data.connectedApps || [];
      recipeList = data.recipes || [];
    }).catch(function () { mcpApps = []; recipeList = []; });
  }
  var EVERY = { '1h': 'Every hour', '6h': 'Every 6 hours', '12h': 'Every 12 hours', '1d': 'Daily' };
  // A notes source's last note; a metrics source's count of numbers kept, and them when they're few.
  function lastRunText(s) {
    var r = s.lastRun;
    if (s.mode === 'digest' || r.points === undefined) return esc(r.text || '');
    var kept = 'kept ' + r.points + (r.points === 1 ? ' number' : ' numbers');
    return (r.points <= 3 && r.text ? esc(r.text) + ' (' + kept + ')' : kept) + ' &middot; <button type="button" class="cx-link" data-go="metrics">See on Metrics</button>';
  }
  function areaChip(s) {
    return s.area ? '<span class="cx-chip">' + esc(areaName(s.area)) + '</span>' : '';
  }
  function feedsChip(s) {
    if (s.mode === 'records') return '<span class="cx-chip kind">&rarr; Records &middot; ' + (s.kind === 'file' ? 'uploaded file' : 'read live') + '</span>';
    return s.mode === 'digest' ? '<span class="cx-chip kind">&rarr; Notes</span>' : '<span class="cx-chip kind">&rarr; Metrics</span>';
  }
  function sourceHtml(s) {
    var when = EVERY[s.every] + (s.every === '1d' && s.at ? ' at ' + s.at : '');
    var last = s.lastRun
      ? (s.lastRun.ok ? '<p class="cx-last">' + esc(ago(s.lastRun.at)) + ': ' + lastRunText(s) + '</p>' : '<p class="cx-last bad">' + esc(ago(s.lastRun.at)) + ': ' + esc(s.lastRun.error || 'failed') + '</p>')
      : '<p class="cx-last">Not run yet' + (s.nextRunAt ? '; first run ' + esc(new Date(s.nextRunAt).toLocaleString()) : '') + '.</p>';
    var status = s.lastRun ? (s.lastRun.ok ? '<span class="cx-chip ok">Working</span>' : '<span class="cx-chip bad">Failing</span>') : '';
    var mcpChip = s.kind === 'mcp' ? '<span class="cx-chip">MCP</span>' : '';
    var key = s.kind === 'mcp'
      ? (s.keySaved ? '' : '<span class="cx-chip bad">Needs sign-in</span>')
      : (s.auth.type === 'none' ? '' : (s.keySaved ? '<span class="cx-chip">Key saved</span>' : '<span class="cx-chip bad">Key missing</span>'));
    return '<article class="cx-source' + (s.enabled ? '' : ' is-off') + '">' +
      '<div class="cx-source-head"><div><div class="cx-source-name">' + esc(s.name) + '</div><div class="cx-url">' + esc(sourceSubtitle(s)) + '</div></div>' +
      '<button type="button" class="le-switch" role="switch" aria-checked="' + (s.enabled ? 'true' : 'false') + '" aria-label="On" data-toggle="' + esc(s.id) + '"></button></div>' +
      '<div class="cx-tags">' + feedsChip(s) + mcpChip + visChip(s, s.noteKind) + areaChip(s) + (s.mode === 'records' ? '' : '<span class="cx-chip">' + esc(when) + '</span>') + (s.mode === 'digest' ? '<span class="cx-chip">Uses a model</span>' : '') + (s.mode === 'records' ? '' : status) + key + '</div>' + lookHtml(s) +
      (s.mode === 'records' ? '<p class="cx-last">' + (s.kind === 'file' ? fmt(s.rows || 0) + ' rows uploaded.' : 'Read live.') + (s.columns ? ' Fields: ' + esc(s.columns.join(', ')) + '.' : '') + '</p>' : last) +
      (confirming === s.id
        ? '<div class="cx-actions">Remove this source? Its notes stay. <button type="button" class="cx-link danger" data-sdel-yes="' + esc(s.id) + '">Remove</button><button type="button" class="cx-link" data-del-no>Keep</button></div>'
        : '<div class="cx-actions">' + (s.mode === 'records' ? '' : '<button type="button" class="cx-link" data-run="' + esc(s.id) + '">Run now</button>') + '<button type="button" class="cx-link" data-sedit="' + esc(s.id) + '">Edit</button><button type="button" class="cx-link danger" data-sdel="' + esc(s.id) + '">Remove</button></div>') +
      '</article>';
  }
  function lookHtml(s) {
    return s.mode === 'digest' && s.lookFor ? '<p class="cx-look"><b>Looks for:</b> ' + esc(s.lookFor) + '</p>' : '';
  }
  function draftBadgeHtml(kindLabel, draft) {
    var by = draft && draft.by ? ' &middot; by ' + esc(draft.by) : '';
    return '<span class="cx-chip kind">' + esc(kindLabel) + by + '</span>';
  }
  function keyLine(s) {
    if (s.kind === 'mcp') return s.keySaved ? 'Uses your connected MCP app sign-in.' : 'Needs its app signed in on Apps & Gateways before accepting.';
    if (s.auth.type === 'none') return 'No key needed.';
    if (s.auth.keyFrom && !s.ownKey) return 'Uses your saved setting ' + s.auth.keyFrom + (s.keySaved ? '.' : ', which is empty: add the key with Edit.');
    return s.keySaved ? 'Key saved.' : 'Needs a key: add it with Edit before accepting.';
  }
  function draftHtml(s) {
    var when = EVERY[s.every] + (s.every === '1d' && s.at ? ' at ' + s.at : '');
    var blocked = sourceBlocked(s);
    var would = s.draft.preview
      ? '<p class="cx-would">' + (s.mode === 'digest' ? 'Sample from today&rsquo;s data: ' : 'Would keep: ') + esc(s.draft.preview) + '</p>'
      : (s.mode === 'records'
          ? '<p class="cx-would">Read live by agents once accepted; nothing is kept.</p>'
          : '<p class="cx-would">' + (s.mode === 'digest' ? 'Its first note appears when you accept it.' : 'Not tested yet: Edit, then Test, to see what it keeps.') + '</p>');
    return '<article class="cx-source is-draft">' +
      '<div class="cx-source-head"><div><div class="cx-source-name">' + esc(s.name) + '</div><div class="cx-url">' + esc(sourceSubtitle(s)) + '</div></div>' + draftBadgeHtml('Source', s.draft) + '</div>' +
      '<p class="cx-why">' + esc(s.draft.reason) + '</p>' + lookHtml(s) + would +
      '<div class="cx-tags">' + feedsChip(s) + (s.kind === 'mcp' ? '<span class="cx-chip">MCP</span>' : '') + visChip(s, s.noteKind) + (s.mode === 'records' ? '' : '<span class="cx-chip">' + esc(when) + '</span>') + (s.mode === 'digest' ? '<span class="cx-chip">Uses a model</span>' : '') + '</div>' +
      '<p class="cx-last' + (blocked ? ' bad' : '') + '">' + esc(keyLine(s)) + '</p>' +
      '<div class="cx-draft-actions"><button type="button" class="primary" data-approve="' + esc(s.id) + '"' + (blocked ? ' disabled' : '') + '>Accept</button><button type="button" data-sedit="' + esc(s.id) + '">Edit</button><button type="button" class="cx-link danger" data-sdel-yes="' + esc(s.id) + '">Discard</button></div>' +
      '</article>';
  }
  // The sources that fill a section: open when there are none yet, folded once they run.
  function sourcesBlock(mode, what) {
    var mine = sources.filter(function (x) { return (x.mode || 'fields') === mode && !x.draft; });
    var waiting = sources.filter(function (x) { return (x.mode || 'fields') === mode && x.draft; }).length;
    // None yet: the section's own + Add a source is enough.
    if (!mine.length && !waiting) return '';
    var add = '<button type="button" data-sadd="' + mode + '">' + ADD_LABEL[mode] + '</button>';
    var head = (mine.length ? 'Sources (' + mine.length + ')' : 'No sources yet') +
      (waiting ? ' &middot; ' + waiting + ' suggested on Overview' : '');
    var open = srcOpen[mode] === undefined ? !mine.length : srcOpen[mode];
    return '<details class="cx-srcs" data-srcs="' + mode + '"' + (open ? ' open' : '') + '><summary>' + head + '</summary>' +
      (mine.length ? '<div class="cx-sources">' + mine.map(sourceHtml).join('') + '</div>' : '') +
      '<div class="cx-actions" style="margin-bottom:12px">' + add + '</div></details>';
  }
  // Whether each section's sources are open, kept across redraws.
  var srcOpen = {};
  page.addEventListener('toggle', function (e) {
    var d = e.target;
    if (d && d.getAttribute && d.getAttribute('data-srcs')) srcOpen[d.getAttribute('data-srcs')] = d.open;
    if (d && d.classList && d.classList.contains('cx-access')) accessOpen = d.open;
  }, true);

  // ---- Records ----
  function recordsSectionHtml() {
    var mine = sources.filter(function (x) { return x.mode === 'records' && !x.draft; });
    var waiting = sources.filter(function (x) { return x.mode === 'records' && x.draft; }).length;
    var head = '<div class="cx-block-head"><h2>Records</h2><span class="le-topbar-gap"></span><button type="button" data-sadd="records">+ Add records</button></div>';
    var lead = '<p class="cx-lead">Rows from your apps, like payments and seats. Read live, not copied.</p>' +
      (waiting ? '<p class="hint">' + waiting + ' suggested on <button type="button" class="cx-link" data-go="overview">Overview</button>.</p>' : '');
    var list = mine.length ? '<div class="cx-sources">' + mine.map(sourceHtml).join('') + '</div>' : '<div class="cx-empty"><strong>No records yet.</strong><span>Connect an app, or drop a CSV export on this page.</span></div>';
    return '<section class="cx-block" id="cx-sec-records">' + head + lead + list + '</section>';
  }

  // ---- Metrics ----
  function loadMetrics() {
    return api('GET', '/context/metrics?recent=30').then(function (data) { metrics = data.metrics || []; });
  }
  function fmt(n) {
    if (n === null || n === undefined) return '&mdash;';
    return Number(n).toLocaleString(undefined, { maximumFractionDigits: Math.abs(n) >= 100 ? 0 : 2 });
  }
  function changeHtml(c) {
    if (!c || c.percent === null) return '<span class="cx-msrc">&mdash;</span>';
    var cls = c.percent > 0 ? 'cx-up' : (c.percent < 0 ? 'cx-down' : '');
    return '<span class="' + cls + '">' + (c.percent > 0 ? '+' : '') + fmt(c.percent) + '%</span>';
  }
  function spark(points) {
    if (!points || points.length < 2) return '';
    var w = 120, h = 28;
    var vals = points.map(function (p) { return p.value; });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    var span = hi - lo || 1;
    var d = points.map(function (p, i) { return (i ? 'L' : 'M') + (i * w / (points.length - 1)).toFixed(1) + ' ' + (h - 2 - (p.value - lo) / span * (h - 4)).toFixed(1); }).join(' ');
    return '<svg class="cx-spark" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true"><path d="' + d + '"/></svg>';
  }
  function shortName(m) {
    var prefix = m.source + ' · ';
    return m.metric.indexOf(prefix) === 0 ? m.metric.slice(prefix.length) : m.metric;
  }
  function chart(hist, fc) {
    var W = 640, H = 200, L = 64, R = 12, T = 12, B = 26;
    var all = hist.concat(fc ? fc.daily : []);
    if (all.length < 2) return '<p class="hint">Not enough days to draw yet.</p>';
    var vals = [];
    all.forEach(function (p) { vals.push(p.value); if (p.high !== undefined) { vals.push(p.high); vals.push(p.low); } });
    var lo = Math.min(0, Math.min.apply(null, vals)), hi = Math.max.apply(null, vals) || 1;
    var x = function (i) { return L + i * (W - L - R) / (all.length - 1); };
    var y = function (v) { return T + (H - T - B) * (1 - (v - lo) / (hi - lo)); };
    var path = function (pts, off) { return pts.map(function (p, i) { return (i ? 'L' : 'M') + x(i + off).toFixed(1) + ' ' + y(p.value).toFixed(1); }).join(' '); };
    var out = '<svg class="cx-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="History and forecast">';
    out += '<line class="axis" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(lo) + '" y2="' + y(lo) + '"/>';
    out += '<text x="' + (L - 6) + '" y="' + (y(hi) + 4) + '" text-anchor="end">' + fmt(hi) + '</text><text x="' + (L - 6) + '" y="' + (y(lo) + 4) + '" text-anchor="end">' + fmt(lo) + '</text>';
    if (fc && fc.daily.length) {
      var off = hist.length - 1;
      var top = fc.daily.map(function (p, i) { return x(i + hist.length).toFixed(1) + ' ' + y(p.high).toFixed(1); });
      var bottom = fc.daily.slice().reverse().map(function (p, i) { return x(hist.length + fc.daily.length - 1 - i).toFixed(1) + ' ' + y(p.low).toFixed(1); });
      out += '<path class="band" d="M' + top.join(' L') + ' L' + bottom.join(' L') + ' Z"/>';
      out += '<path class="fc" d="' + path([hist[hist.length - 1]].concat(fc.daily), off) + '"/>';
    }
    out += '<path class="hist" d="' + path(hist, 0) + '"/>';
    out += '<text x="' + L + '" y="' + (H - 6) + '">' + esc(all[0].day) + '</text><text x="' + (W - R) + '" y="' + (H - 6) + '" text-anchor="end">' + esc(all[all.length - 1].day) + '</text>';
    return out + '</svg>';
  }
  function detailHtml() {
    if (!openMetric) return '';
    if (!metricDetail) return '<div class="cx-detail"><p class="hint">Loading&hellip;</p></div>';
    var s = metricDetail.series, f = metricDetail.forecast, st = s.stats || {};
    var facts = '<div class="cx-facts"><span>Days <b>' + fmt(st.days) + '</b></span><span>Average <b>' + fmt(st.average) + '</b></span>' +
      (st.max ? '<span>Highest <b>' + fmt(st.max.value) + '</b> on ' + esc(st.max.day) + '</span>' : '') +
      (st.change ? '<span>Last 7 days <b>' + fmt(st.change.recent) + '</b> vs ' + fmt(st.change.before) + ' before (' + changeHtml(st.change) + ')</span>' : '') +
      (f ? '<span>Next 14 days <b>' + fmt(f.total.value) + '</b> (80%: ' + fmt(f.total.low) + '&ndash;' + fmt(f.total.high) + ')</span>' : '') + '</div>';
    var parts = metricDetail.parts && metricDetail.parts.length ? '<p class="cx-look"><b>Largest parts (last 90 days):</b> ' + metricDetail.parts.slice(0, 8).map(function (p) { return esc(p.part) + ' ' + fmt(p.total); }).join(', ') + '</p>' : '';
    var note = f ? '<p class="hint">Dashed: forecast from the trend and weekday pattern (' + esc(f.caution || '') + ').</p>' : '<p class="hint">A forecast needs 7 days of history.</p>';
    var delKey = 'metric:' + openMetric;
    var del = confirming === delKey
      ? '<div class="cx-actions">Remove all history for this metric? <button type="button" class="cx-link danger" data-mdel-yes="' + esc(openMetric) + '">Remove</button><button type="button" class="cx-link" data-del-no>Keep</button></div>'
      : '<div class="cx-actions"><button type="button" class="cx-link danger" data-mdel="' + esc(openMetric) + '">Remove metric</button></div>';
    return '<div class="cx-detail"><h3>' + esc(openMetric) + '</h3>' + chart(s.points, f) + facts + parts + note + del + '</div>';
  }
  function metricsSectionHtml() {
    var head = '<div class="cx-block-head"><h2>Metrics</h2><span class="le-topbar-gap"></span><button type="button" data-sadd="fields">+ Add metrics</button></div>';
    var lead = '<p class="cx-lead">Numbers over time, for trends, targets and forecasts.</p>';
    var srcs = sourcesBlock('fields', 'metrics');
    if (!metrics.length) {
      return '<section class="cx-block" id="cx-sec-metrics">' + head + lead + srcs + '<div class="cx-empty"><strong>No metrics yet.</strong><span>Add a source to start tracking numbers.</span></div></section>';
    }
    var rows = metrics.map(function (m) {
      var tg = targets.filter(function (t) { return t.metric === m.metric && !t.part; })[0];
      var tgChip = tg ? ' <span class="cx-chip ' + (STATUS[tg.status] || STATUS.no_data)[0] + '" title="' + esc(tg.name + ': ' + tg.rule) + '">' + (STATUS[tg.status] || STATUS.no_data)[1] + '</span>' : '';
      return '<tr data-metric="' + esc(m.metric) + '"' + (openMetric === m.metric ? ' class="is-on"' : '') + '><td><div class="cx-mname">' + esc(shortName(m)) + (m.parts ? ' <span class="cx-msrc">by ' + m.parts + ' parts</span>' : '') + tgChip + '</div><div class="cx-msrc">' + esc(m.source) + '</div></td>' +
        '<td class="num">' + fmt(m.latest.value) + '<div class="cx-msrc">' + esc(m.latest.day) + '</div></td>' +
        '<td class="num">' + changeHtml(m.change) + '</td><td>' + spark(m.recent) + '</td><td class="num">' + m.days + '</td></tr>';
    }).join('');
    return '<section class="cx-block" id="cx-sec-metrics">' + head + lead + srcs + '<table class="cx-mtable"><thead><tr><th>Metric</th><th class="num">Latest</th><th class="num">7 days vs before</th><th>Last 30 days</th><th class="num">Days</th></tr></thead><tbody>' + rows + '</tbody></table>' + detailHtml() + '</section>';
  }
  function showMetric(name) {
    if (openMetric === name) { openMetric = ''; metricDetail = null; render(); return; }
    openMetric = name;
    metricDetail = null;
    render();
    var from = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
    var q = 'metric=' + encodeURIComponent(name);
    Promise.all([
      api('GET', '/context/metrics/series?' + q + '&from=' + from),
      api('GET', '/context/metrics/forecast?' + q + '&days=14').catch(function () { return null; }),
      api('GET', '/context/metrics/series?' + q + '&from=' + from + '&part=*').catch(function () { return null; })
    ]).then(function (r) {
      if (openMetric !== name) return;
      metricDetail = { series: r[0], forecast: r[1], parts: r[2] && r[2].parts };
      render();
    }).catch(function (err) { metricDetail = null; openMetric = ''; page.insertAdjacentHTML('beforeend', '<p class="cx-last bad">' + esc(err.message) + '</p>'); });
  }

  // ---- Targets ----
  function loadTargets() {
    return api('GET', '/context/targets').then(function (data) { targets = data.targets || []; profile = data.profile || { about: '' }; });
  }
  var STATUS = { on_track: ['ok', 'On track'], at_risk: ['warn', 'At risk'], off_track: ['bad', 'Off track'], no_data: ['', 'No data yet'] };
  var KINDS = [['ecommerce', 'Online store'], ['saas', 'Software or app'], ['agency', 'Agency or services'], ['local', 'Local business'], ['creator', 'Creator or media'], ['nonprofit', 'Nonprofit'], ['team', 'A team in a company'], ['individual', 'My own work'], ['other', 'Something else']];
  function kindLabel(k) { var m = KINDS.filter(function (x) { return x[0] === k; })[0]; return m ? m[1] : k; }
  function amount(t, v) {
    var n = fmt(v);
    return t.unit === '$' ? '$' + n : n + (t.unit ? ' ' + esc(t.unit) : '');
  }
  function periodWord(t) { return t.period === 'day' ? 'Today' : (t.period === 'week' ? 'This week' : 'This month'); }
  function targetHtml(t) {
    if (t.draft) {
      return '<article class="cx-target is-draft"><div class="cx-source-head"><div><div class="cx-source-name">' + esc(t.name) + '</div><div class="rule">' + esc(t.metric) + ': ' + esc(t.rule) + '</div></div>' + draftBadgeHtml('Target', t.draft) + '</div>' +
        '<p class="cx-why">' + esc(t.draft.reason) + '</p>' + (t.current ? '<p class="cx-last">' + periodWord(t) + ' so far: ' + amount(t, t.current.toDate) + ', heading for about ' + amount(t, t.current.projected) + '.</p>' : '') +
        '<div class="cx-draft-actions"><button type="button" class="primary" data-tapprove="' + esc(t.id) + '">Accept</button><button type="button" data-tedit="' + esc(t.id) + '">Edit</button><button type="button" class="cx-link danger" data-tdel-yes="' + esc(t.id) + '">Discard</button></div></article>';
    }
    var st = STATUS[t.status] || STATUS.no_data;
    var goal = t.goalId ? goals.filter(function (g) { return g.id === t.goalId; })[0] : null;
    var body = '';
    var c = t.current;
    if (c) {
      var scale = Math.max(t.value, c.projected, c.toDate, c.high || 0) || 1;
      var pct = function (v) { return Math.max(0, Math.min(100, v / scale * 100)).toFixed(1) + '%'; };
      body += '<div class="cx-bar-track" aria-hidden="true"><div class="cx-bar-fill" style="width:' + pct(t.aggregate === 'sum' ? c.toDate : c.projected) + '"></div>' +
        (t.aggregate === 'sum' ? '<div class="cx-bar-proj" style="left:' + pct(c.projected) + '"></div>' : '') + '<div class="cx-bar-goal" style="left:' + pct(t.value) + '"></div></div>';
      var range = c.low !== undefined ? ' (80%: ' + amount(t, c.low) + '&ndash;' + amount(t, c.high) + ')' : '';
      body += '<p class="cx-last">' + periodWord(t) + ' (' + esc(c.period) + ', ' + c.daysWithData + ' of ' + c.daysInPeriod + ' days): ' +
        (t.aggregate === 'sum' ? amount(t, c.toDate) + ' so far, heading for about ' + amount(t, c.projected) + range : 'heading for about ' + amount(t, c.projected) + range) + '.</p>';
    }
    if (t.last) body += '<p class="cx-last">Last (' + esc(t.last.period) + '): ' + amount(t, t.last.value) + (t.last.met ? ', met.' : ', missed.') + '</p>';
    if (!c && !t.last) body += '<p class="cx-last">The metric has no days in this period or the last yet.</p>';
    return '<article class="cx-target"><div class="cx-source-head"><div><div class="cx-source-name">' + esc(t.name) + '</div><div class="rule">' + esc(t.metric) + (t.part ? ' &middot; ' + esc(t.part) : '') + ': ' + esc(t.rule) + '</div></div><span class="cx-chip ' + st[0] + '">' + st[1] + '</span></div>' +
      body + (goal ? '<p class="cx-look"><b>For goal:</b> ' + esc(goal.goal) + '</p>' : '') + (t.note ? '<p class="cx-look">' + esc(t.note) + '</p>' : '') +
      (confirming === t.id
        ? '<div class="cx-actions">Remove this target? <button type="button" class="cx-link danger" data-tdel-yes="' + esc(t.id) + '">Remove</button><button type="button" class="cx-link" data-del-no>Keep</button></div>'
        : '<div class="cx-actions"><button type="button" class="cx-link" data-tedit="' + esc(t.id) + '">Edit</button><button type="button" class="cx-link danger" data-tdel="' + esc(t.id) + '">Remove</button></div>') + '</article>';
  }
  // About this space, and who's on its team.
  function profileSectionHtml() {
    var head = function (extra) { return '<div class="cx-block-head"><h2>About this space</h2>' + extra + '</div>'; };
    if (editingProfile) {
      return '<section class="cx-block cx-profile" id="cx-sec-profile">' + head('') + '<p class="cx-lead">What this space is for: what you do, for whom, and what matters most right now. Its agents read it before every review.</p>' +
        '<textarea id="cxPAbout" maxlength="2000" placeholder="What you do, for whom, and what matters most right now.">' + esc(profile.about || '') + '</textarea>' +
        '<div class="cx-row"><select id="cxPKind" aria-label="What kind of work"><option value="">What kind of work&hellip;</option>' + KINDS.map(function (k) { return '<option value="' + k[0] + '"' + (profile.businessKind === k[0] ? ' selected' : '') + '>' + k[1] + '</option>'; }).join('') + '</select>' +
        '<button type="button" class="primary" data-psave>Save</button><button type="button" data-pcancel>Cancel</button></div></section>';
    }
    var long = (profile.about || '').length > 240;
    var team = people.length
      ? people.map(function (x) { return '<button type="button" class="cx-link" data-ppl-edit="' + esc(x.id) + '" title="' + esc(x.role || '') + '">' + esc(x.name) + '</button>'; }).join(', ') + ' &middot; '
      : '';
    return '<section class="cx-block cx-profile" id="cx-sec-profile">' +
      head((profile.businessKind ? '<span class="cx-chip">' + esc(kindLabel(profile.businessKind)) + '</span>' : '') + '<span class="le-topbar-gap"></span><button type="button" data-pedit>' + (profile.about ? 'Edit' : 'Write it') + '</button>') +
      (profile.about ? '<p class="cx-about-text' + (aboutOpen ? ' is-open' : '') + '">' + esc(profile.about) + '</p>' + (long ? '<button type="button" class="cx-link" data-about-more>' + (aboutOpen ? 'Less' : 'More') + '</button>' : '') : '<p class="cx-lead">Not written yet. Say what this space is for; its agents read it before every review.</p>') +
      '<div class="cx-team"><span class="cx-msrc">Team:</span> ' + team + '<button type="button" class="cx-link" data-ppl-add>+ Add a person</button></div></section>';
  }
  var aboutOpen = false;
  function areaName(id) {
    var a = areaList.filter(function (x) { return x.id === id; })[0];
    return a ? a.label : id;
  }
  function areaOptions(value) {
    return '<option value="">No area</option>' + areaList.map(function (a) { return '<option value="' + esc(a.id) + '"' + (a.id === value ? ' selected' : '') + '>' + esc(a.label) + '</option>'; }).join('');
  }

  // ---- About: the profile, and people and owners ----
  function loadPeople() {
    return api('GET', '/context/people').then(function (data) { people = data.people || []; areaList = data.areas || []; });
  }
  var edlg = document.getElementById('cxPerson');
  function openPerson(p) {
    editingPerson = p || null;
    document.getElementById('cxPersonTitle').textContent = p ? 'Edit ' + p.name : 'Add a person';
    document.getElementById('cxEName').value = p ? p.name : '';
    document.getElementById('cxERole').value = p && p.role ? p.role : '';
    document.getElementById('cxEAreas').innerHTML = areaList.map(function (a) { return '<label><input type="checkbox" value="' + esc(a.id) + '"' + (p && p.areas.indexOf(a.id) >= 0 ? ' checked' : '') + '>' + esc(a.label) + '</label>'; }).join('');
    document.getElementById('cxEOwns').value = p ? p.owns.join(String.fromCharCode(10)) : '';
    document.getElementById('cxEApproves').value = p && p.approves ? p.approves : '';
    document.getElementById('cxENote').value = p && p.note ? p.note : '';
    document.getElementById('cxEAdv').open = !!(p && ((p.owns && p.owns.length) || p.note));
    document.getElementById('cxPersonFoot').textContent = '';
    var rm = document.getElementById('cxERemove');
    rm.hidden = !p;
    rm.textContent = 'Remove';
    rm.removeAttribute('data-armed');
    show(edlg);
  }
  // Remove asks once more on the same button, then deletes.
  document.getElementById('cxERemove').addEventListener('click', function () {
    var rm = this;
    if (!editingPerson) return;
    if (!rm.hasAttribute('data-armed')) { rm.setAttribute('data-armed', '1'); rm.textContent = 'Remove ' + editingPerson.name + '?'; return; }
    api('DELETE', '/context/people/' + editingPerson.id).then(function () { edlg.close(); return reload(); }).catch(function (err) { formError('cxPersonFoot', err.message); });
  });
  document.getElementById('cxPersonForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var val = function (id) { return document.getElementById(id).value.trim(); };
    var body = {
      name: val('cxEName'), role: val('cxERole'), approves: val('cxEApproves'), note: val('cxENote'),
      areas: [].slice.call(document.querySelectorAll('#cxEAreas input:checked')).map(function (x) { return x.value; }),
      owns: document.getElementById('cxEOwns').value.split(String.fromCharCode(10)).map(function (x) { return x.trim(); }).filter(Boolean)
    };
    var save = editingPerson ? api('PUT', '/context/people/' + editingPerson.id, body) : api('POST', '/context/people', body);
    save.then(function () { edlg.close(); return reload(); }).catch(function (err) { formError('cxPersonFoot', err.message); });
  });

  // ---- Plans: targets, and projects, deadlines, commitments and decisions ----
  function loadPlans() {
    return api('GET', '/context/plans').then(function (data) { plans = data.plans || []; });
  }
  var PLAN_STATE = { overdue: ['bad', 'Overdue'], due_soon: ['warn', 'Due soon'], to_review: ['warn', 'Check the result'], open: ['', 'Open'], done: ['ok', 'Done'], dropped: ['', 'Dropped'] };
  var PLAN_TYPE = { project: 'Project', deadline: 'Deadline', commitment: 'Commitment', decision: 'Decision' };
  var RESULT = { worked: 'Worked', partly: 'Partly worked', did_not: 'Did not work', unclear: 'Unclear' };
  function moneyText(v, unit) {
    return unit === '$' ? '$' + fmt(v) : fmt(v) + (unit ? ' ' + esc(unit) : '');
  }
  function dueText(p) {
    var d = p.daysLeft;
    var when = d === 0 ? 'today' : (d > 0 ? 'in ' + d + (d === 1 ? ' day' : ' days') : (-d) + (d === -1 ? ' day' : ' days') + ' ago');
    return (p.type === 'decision' ? 'Check the result on ' : 'Due ') + esc(p.due) + (p.status === 'open' ? ' (' + when + ')' : '') + '.';
  }
  function planHtml(p) {
    var st = PLAN_STATE[p.state] || PLAN_STATE.open;
    var meta = (p.sensitive ? ' ' + visChip(p, '') : '') + '<div class="cx-url">' + PLAN_TYPE[p.type] + (p.area ? ' &middot; ' + esc(areaName(p.area)) : '') + (p.owner ? ' &middot; ' + esc(p.owner) : '') + (p.amount !== undefined ? ' &middot; ' + moneyText(p.amount, p.unit) : '') + '</div>';
    var lines = (p.due ? '<p class="cx-last' + (p.state === 'overdue' ? ' bad' : '') + '">' + dueText(p) + '</p>' : '') +
      (p.expected ? '<p class="cx-look"><b>Expected:</b> ' + esc(p.expected) + '</p>' : '') +
      (p.outcome ? '<p class="cx-look"><b>Result:</b> ' + RESULT[p.outcome.result] + (p.outcome.note ? '. ' + esc(p.outcome.note) : '') + '</p>' : '') +
      (p.note ? '<p class="cx-last">' + esc(p.note) + '</p>' : '');
    if (p.draft) {
      return '<article class="cx-source is-draft"><div class="cx-source-head"><div><div class="cx-source-name">' + esc(p.name) + '</div>' + meta + '</div>' + draftBadgeHtml(PLAN_TYPE[p.type] || 'Plan', p.draft) + '</div><p class="cx-why">' + esc(p.draft.reason) + '</p>' + lines +
        '<div class="cx-draft-actions"><button type="button" class="primary" data-pl-approve="' + esc(p.id) + '">Accept</button><button type="button" data-pl-edit="' + esc(p.id) + '">Edit</button><button type="button" class="cx-link danger" data-pl-del-yes="' + esc(p.id) + '">Discard</button></div></article>';
    }
    var act = p.status !== 'open' ? '' : (p.type === 'decision'
      ? '<button type="button" class="cx-link" data-pl-edit="' + esc(p.id) + '">Record the result</button>'
      : '<button type="button" class="cx-link" data-pl-done="' + esc(p.id) + '">Mark done</button>');
    return '<article class="cx-source' + (p.status === 'open' ? '' : ' is-off') + '"><div class="cx-source-head"><div><div class="cx-source-name">' + esc(p.name) + '</div>' + meta + '</div><span class="cx-chip ' + st[0] + '">' + st[1] + '</span></div>' + lines +
      (confirming === p.id
        ? '<div class="cx-actions">Remove this? <button type="button" class="cx-link danger" data-pl-del-yes="' + esc(p.id) + '">Remove</button><button type="button" class="cx-link" data-del-no>Keep</button></div>'
        : '<div class="cx-actions">' + act + '<button type="button" class="cx-link" data-pl-edit="' + esc(p.id) + '">Edit</button><button type="button" class="cx-link danger" data-pl-del="' + esc(p.id) + '">Remove</button></div>') + '</article>';
  }
  // The Plans tab: one section for each kind, each with its own + Add.
  var PLAN_KINDS = [
    ['project', 'Projects', 'Work with an end.', 'None yet, like opening a second shop.'],
    ['deadline', 'Deadlines', 'Dates not to miss: renewals, notice periods, filings.', 'None yet. Contract dates from Documents land here.'],
    ['commitment', 'Commitments', 'Promises to customers or partners.', 'None yet, like a customer’s export by Friday.'],
    ['decision', 'Decisions', 'What you decided, and when to check if it worked.', 'None yet.']
  ];
  function planBlock(id, title, lead, addBtn, body) {
    return '<section class="cx-block" id="' + id + '"><div class="cx-block-head"><h2>' + title + '</h2><span class="le-topbar-gap"></span>' + addBtn + '</div><p class="cx-lead">' + lead + '</p>' + body + '</section>';
  }
  function targetsSectionHtml() {
    var ordered = targets.filter(function (t) { return !t.draft; });
    var body = ordered.length ? '<div class="cx-targets">' + ordered.map(targetHtml).join('') + '</div>' + '<p class="hint">Want an agent to track these weekly? <a href="/radar">Scan with Agent Radar</a>.</p>'
      : '<div class="cx-empty"><span>' + (metrics.length ? 'None yet. Pick a number and the goal for it.' : 'None yet. Targets follow metrics, so add some first.') + '</span>' + (metrics.length ? '' : '<span class="cx-actions"><button type="button" data-sadd="fields">+ Add metrics</button>' + (builder.enabled ? '<button type="button" data-ask-builder="Help me track the numbers that matter for this work, so I can set targets.">Ask Context Builder</button>' : '') + '</span>') + '</div>';
    return planBlock('cx-sec-targets', 'Targets', 'Numbers to hit, or stay under.', '<button type="button" data-tadd>+ Add target</button>', body);
  }
  function plansSectionHtml() {
    var waiting = plans.filter(function (p) { return p.draft; }).length + targets.filter(function (t) { return t.draft; }).length;
    var html = '<div id="cx-sec-plans">' + (waiting ? '<p class="hint">' + waiting + ' suggested on <button type="button" class="cx-link" data-go="overview">Overview</button>.</p>' : '') + targetsSectionHtml();
    PLAN_KINDS.forEach(function (k) {
      var mine = plans.filter(function (p) { return !p.draft && p.type === k[0]; });
      var body = mine.length ? '<div class="cx-sources">' + mine.map(planHtml).join('') + '</div>' : '<div class="cx-empty"><span>' + k[3] + '</span></div>';
      html += planBlock('cx-sec-' + k[0] + 's', k[1], k[2], '<button type="button" data-pl-add="' + k[0] + '">+ Add ' + k[1].slice(0, -1).toLowerCase() + '</button>', body);
    });
    return html + '</div>';
  }
  // ---- Agent Access (3 tiers: Off / Shared / Internal / Sensitive) ----
  function loadAccess() {
    return api('GET', '/context/access').then(function (data) {
      if (data && data.agents) accessData = data;
    }).catch(function () {});
  }
  // Folded to a one-line count until opened: it's a setting, rarely changed.
  var accessOpen = false;
  var TIER_LABEL = { off: 'Off', standard: 'Standard', full: 'Full', custom: 'Custom' };
  function accessSectionHtml() {
    var list = accessData.agents || [];
    var counts = {};
    list.forEach(function (a) { counts[a.tier] = (counts[a.tier] || 0) + 1; });
    var tally = Object.keys(TIER_LABEL).filter(function (k) { return counts[k]; }).map(function (k) { return counts[k] + ' ' + TIER_LABEL[k]; }).join(', ');
    var sum = '<summary class="cx-block-head"><h2>Agent access</h2><span class="cx-msrc">' + (list.length ? list.length + (list.length === 1 ? ' agent' : ' agents') + ': ' + tally : 'No agents yet') + '</span>' +
      '<span class="le-topbar-gap"></span><span class="cx-access-open">Change</span><span class="cx-access-close">Hide</span></summary>';
    var lead = '<p class="cx-lead">Which agents can read this Context. Standard hides items marked Sensitive; Full sees everything.</p>';
    if (!list.length) {
      return '<section class="cx-block" id="cx-sec-access"><details class="cx-access"' + (accessOpen ? ' open' : '') + '>' + sum + '<div class="cx-access-body">' + lead + '<p class="hint">New agents start on Standard.</p></div></details></section>';
    }
    var tiers = [['off', 'Off'], ['standard', 'Standard'], ['full', 'Full (+ Sensitive)']];
    var rows = list.map(function (a) {
      var href = '/agents/config?agent=' + encodeURIComponent(a.name) + '&tab=policies';
      var label = '<a href="' + href + '" style="color:inherit;text-decoration:none">' + (a.displayName ? esc(a.displayName) + ' <span class="cx-msrc">(' + esc(a.name) + ')</span>' : esc(a.name)) + '</a>';
      var pills = '<span class="cx-tiers" role="group" aria-label="Context access for ' + esc(a.name) + '">' +
        tiers.map(function (pair) {
          return '<button type="button" data-agent-tier="' + esc(a.name) + '" data-tier="' + pair[0] + '" aria-pressed="' + (a.tier === pair[0] ? 'true' : 'false') + '">' + pair[1] + '</button>';
        }).join('') + '</span>';
      var srcChip = a.source === 'override'
        ? ' <span class="cx-chip warn">Set here</span>'
        : (a.source === 'code' ? ' <span class="cx-chip kind">Set in code</span>' : '');
      var customChip = a.tier === 'custom' ? ' <span class="cx-chip">Custom</span>' : '';
      var resetLabel = a.baseSource === 'code' ? 'Reset to code' : 'Reset to default';
      var reset = a.overridden ? '<button type="button" class="cx-link" data-agent-tier-reset="' + esc(a.name) + '">' + resetLabel + '</button>' : '';
      var sub = a.overridden ? 'Instead of ' + (a.baseSource === 'code' ? 'the code&rsquo;s' : 'the default') + ': ' + esc(a.baseSummary || '') : (a.tier === 'custom' ? esc(a.summary || '') : '');
      return '<div class="cx-access-row"><div class="cx-access-info"><b>' + label + '</b>' + srcChip + customChip + (sub ? '<div class="cx-url">' + sub + '</div>' : '') + '</div>' + pills + reset + '</div>';
    }).join('');
    return '<section class="cx-block" id="cx-sec-access"><details class="cx-access"' + (accessOpen ? ' open' : '') + '>' + sum + '<div class="cx-access-body">' + lead + '<div class="cx-access-list">' + rows + '</div></div></details></section>';
  }
  function renderPlans() {
    var count = function (n) { return n ? ' <span class="cx-msrc">' + n + '</span>' : ''; };
    var subnav = '<div class="cx-subnav"><button type="button" data-jump="cx-sec-targets">Targets' + count(targets.filter(function (t) { return !t.draft; }).length) + '</button>' +
      PLAN_KINDS.map(function (k) {
        return '<button type="button" data-jump="cx-sec-' + k[0] + 's">' + k[1] + count(plans.filter(function (p) { return !p.draft && p.type === k[0]; }).length) + '</button>';
      }).join('') + '</div>';
    page.innerHTML = bannerHtml() + subnav + plansSectionHtml();
  }
  var ldlg = document.getElementById('cxPlan');
  function syncPlanType() {
    var t = document.getElementById('cxLType').value;
    var decision = t === 'decision';
    document.getElementById('cxLExpWrap').hidden = !decision;
    document.getElementById('cxLDueK').textContent = decision ? 'When to check the result' : 'Due';
    document.getElementById('cxLOutWrap').hidden = !decision || !editingPlan;
    document.getElementById('cxLName').placeholder = decision ? 'e.g. Raise prices 8% from January' : (t === 'deadline' ? 'e.g. Last day to cancel the office lease' : (t === 'commitment' ? 'e.g. Acme’s data export' : 'e.g. Open the second shop'));
  }
  document.getElementById('cxLType').addEventListener('change', function () {
    if (this.value === 'target') { ldlg.close(); openTarget(null); return; }
    syncPlanType();
  });
  function openPlan(p, type) {
    editingPlan = p || null;
    document.getElementById('cxPlanTitle').textContent = p ? 'Edit ' + p.name : 'Add a plan';
    var v = function (id, val) { document.getElementById(id).value = val === undefined || val === null ? '' : val; };
    v('cxLType', p ? p.type : (type || 'project'));
    document.getElementById('cxLType').disabled = !!p;
    v('cxLName', p ? p.name : '');
    v('cxLExpected', p ? p.expected : '');
    v('cxLDue', p ? p.due : '');
    document.getElementById('cxLOwner').innerHTML = '<option value="">None (optional)</option>' + people.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.name) + '</option>'; }).join('');
    v('cxLOwner', p ? p.ownerId : '');
    document.getElementById('cxLOwnerWrap').hidden = !people.length;
    document.getElementById('cxLArea').innerHTML = areaOptions(p ? p.area : '');
    v('cxLAmount', p ? p.amount : '');
    v('cxLUnit', p ? p.unit : '');
    v('cxLStatus', p ? p.status : 'open');
    document.getElementById('cxLStatusWrap').hidden = !p;
    v('cxLResult', p && p.outcome ? p.outcome.result : '');
    v('cxLOutNote', p && p.outcome ? p.outcome.note : '');
    v('cxLNote', p ? p.note : '');
    document.getElementById('cxLAdv').open = !!(p && (p.amount !== undefined || p.ownerId || p.area || p.note));
    var lSens = document.getElementById('cxLSens');
    lSens.checked = !!(p && p.sensitive);
    lSens.dataset.manual = p ? '1' : '';
    document.getElementById('cxPlanFoot').textContent = '';
    syncPlanType();
    show(ldlg);
  }
  document.getElementById('cxLSens').addEventListener('change', function () { this.dataset.manual = '1'; });
  document.getElementById('cxLName').addEventListener('input', function () {
    var cb = document.getElementById('cxLSens');
    if (!cb.dataset.manual) cb.checked = looksSensitiveTitle(this.value);
  });
  document.getElementById('cxPlanForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var val = function (id) { return document.getElementById(id).value.trim(); };
    var type = val('cxLType');
    var body = { type: type, name: val('cxLName'), sensitive: document.getElementById('cxLSens').checked };
    var fields = { due: 'cxLDue', ownerId: 'cxLOwner', area: 'cxLArea', unit: 'cxLUnit', note: 'cxLNote', expected: 'cxLExpected' };
    Object.keys(fields).forEach(function (k) {
      var x = val(fields[k]);
      if (x) body[k] = x; else if (editingPlan) body[k] = null;
    });
    if (val('cxLAmount') !== '') body.amount = Number(val('cxLAmount')); else if (editingPlan) body.amount = null;
    if (editingPlan) {
      body.status = val('cxLStatus');
      if (type === 'decision') body.outcome = val('cxLResult') ? { result: val('cxLResult'), note: val('cxLOutNote') } : null;
    }
    var save = editingPlan ? api('PUT', '/context/plans/' + editingPlan.id, body) : api('POST', '/context/plans', body);
    save.then(function () { ldlg.close(); return reload(); }).catch(function (err) { formError('cxPlanFoot', err.message); });
  });

  // ---- Documents ----
  function loadLibrary() {
    return api('GET', '/context/library').then(function (data) { docs = data.documents || []; canReadTerms = !!data.canReadTerms; });
  }
  var DOC_TYPE = { contract: 'Contract', policy: 'Policy', price_list: 'Price list', other: 'Document' };
  function termsHtml(t) {
    var bits = [];
    if (t.parties && t.parties.length) bits.push('Between ' + esc(t.parties.join(', ')));
    if (t.starts) bits.push('from ' + esc(t.starts));
    if (t.ends) bits.push((t.autoRenews ? 'renews by itself on ' : 'ends ') + esc(t.ends));
    if (t.noticeDays) bits.push(t.noticeDays + ' days&rsquo; notice');
    if (t.amount !== undefined) bits.push(moneyText(t.amount, t.unit) + (t.every && t.every !== 'once' ? ' a ' + esc(t.every) : ''));
    return '<p class="cx-look">' + (t.summary ? esc(t.summary) + ' ' : '') + (bits.length ? '<b>' + bits.join(' &middot; ') + '.</b>' : '') + '</p>';
  }
  function docHtml(d) {
    var from = plans.filter(function (p) { return p.docId === d.id; }).length;
    var text = viewingDoc === d.id ? (docText[d.id] === undefined ? '<p class="hint">Loading&hellip;</p>' : '<pre class="cx-doc-text">' + esc(docText[d.id]) + '</pre>') : '';
    return '<article class="cx-source"><div class="cx-source-head"><div><div class="cx-source-name">' + esc(d.title) + '</div><div class="cx-url">' + DOC_TYPE[d.type] + (d.area ? ' &middot; ' + esc(areaName(d.area)) : '') + (d.tag !== 'documents' ? ' &middot; tag ' + esc(d.tag) : '') + '</div></div>' + visChip(d, d.tag) + '</div>' +
      (d.terms ? termsHtml(d.terms) : '') + (from ? '<p class="cx-last">' + from + (from === 1 ? ' date' : ' dates') + ' on <button type="button" class="cx-link" data-go="plans">Plans</button>.</p>' : '') + text +
      (confirming === d.id
        ? '<div class="cx-actions">Remove this document? <button type="button" class="cx-link danger" data-doc-del-yes="' + esc(d.id) + '">Remove</button><button type="button" class="cx-link" data-del-no>Keep</button></div>'
        : '<div class="cx-actions"><button type="button" class="cx-link" data-doc-view="' + esc(d.id) + '">' + (viewingDoc === d.id ? 'Hide text' : 'Show text') + '</button>' +
          (canReadTerms ? '<button type="button" class="cx-link" data-doc-terms="' + esc(d.id) + '">' + (d.terms ? 'Read dates again' : 'Find dates') + '</button>' : '') +
          (d.link ? '<a class="cx-link" href="' + esc(window.leShell.safeWebUrl(d.link) || '#') + '" target="_blank" rel="noopener">Original</a>' : '') +
          '<button type="button" class="cx-link" data-doc-edit="' + esc(d.id) + '">Edit</button><button type="button" class="cx-link danger" data-doc-del="' + esc(d.id) + '">Remove</button></div>') + '</article>';
  }
  function librarySectionHtml() {
    var head = '<div class="cx-block-head"><h2>Documents</h2><span class="le-topbar-gap"></span><button type="button" data-doc-add>+ Add document</button></div>';
    var lead = '<p class="cx-lead">Contracts, policies and price lists your agents can quote.</p>';
    return '<section class="cx-block" id="cx-sec-library">' + head + lead + (docs.length ? '<div class="cx-sources">' + docs.map(docHtml).join('') + '</div>'
      : '<div class="cx-empty"><strong>No documents yet.</strong><span>Start with contracts that renew by themselves.</span></div>') + '</section>';
  }
  function renderMemory() {
    var subnav = '<div class="cx-subnav"><button type="button" data-jump="cx-sec-notes">Notes</button><button type="button" data-jump="cx-sec-library">Documents</button></div>';
    page.innerHTML = bannerHtml() + subnav + notesSectionHtml() + librarySectionHtml();
  }
  function renderData() {
    var subnav = '<div class="cx-subnav"><button type="button" data-jump="cx-sec-metrics">Metrics</button><button type="button" data-jump="cx-sec-records">Records</button></div>';
    page.innerHTML = bannerHtml() + subnav + metricsSectionHtml() + recordsSectionHtml();
  }
  var ddlg = document.getElementById('cxDoc');
  function openDoc(d, prefill) {
    editingDoc = d || null;
    document.getElementById('cxDocTitle').textContent = d ? 'Edit ' + d.title : 'Add a document';
    document.getElementById('cxDName').value = d ? d.title : (prefill && prefill.title ? prefill.title : '');
    document.getElementById('cxDType').value = d ? d.type : (prefill && prefill.type ? prefill.type : 'contract');
    document.getElementById('cxDArea').innerHTML = areaOptions(d ? d.area : '');
    document.getElementById('cxDLink').value = d && d.link ? d.link : '';
    document.getElementById('cxDAdv').open = !!(d && (d.link || d.area));
    var dSens = document.getElementById('cxDSens');
    dSens.checked = d ? isItemSensitive(d, d.tag) : looksSensitiveTitle(prefill && prefill.title);
    dSens.dataset.manual = d ? '1' : '';
    document.getElementById('cxDFile').value = '';
    var ta = document.getElementById('cxDText');
    ta.value = !d && prefill && prefill.text ? prefill.text : '';
    ta.placeholder = d ? 'Loading…' : 'Paste the text here';
    document.getElementById('cxDFileName').textContent = d ? 'or drop it here, to replace the text below' : 'or drop it here, or paste the text below';
    document.getElementById('cxDTerms').checked = true;
    syncDocType();
    document.getElementById('cxDocFoot').textContent = '';
    if (d) api('GET', '/context/library/' + d.id).then(function (r) { ta.value = r.text || ''; ta.setAttribute('data-was', ta.value); ta.placeholder = ''; });
    show(ddlg);
  }
  // Only a new contract offers to find its dates.
  function syncDocType() {
    document.getElementById('cxDTermsWrap').hidden = !!editingDoc || !canReadTerms || document.getElementById('cxDType').value !== 'contract';
  }
  document.getElementById('cxDType').addEventListener('change', syncDocType);
  dropZone('cxDDrop', 'cxDFile');
  document.getElementById('cxDSens').addEventListener('change', function () { this.dataset.manual = '1'; });
  document.getElementById('cxDName').addEventListener('input', function () {
    var cb = document.getElementById('cxDSens');
    if (!cb.dataset.manual) cb.checked = looksSensitiveTitle(this.value);
  });
  document.getElementById('cxDFile').addEventListener('change', function () {
    var f = this.files && this.files[0];
    if (!f) return;
    document.getElementById('cxDFileName').textContent = f.name;
    f.text().then(function (t) {
      document.getElementById('cxDText').value = t;
      syncCounts(ddlg);
      var name = document.getElementById('cxDName');
      if (!name.value) name.value = f.name.replace(/[.][a-z]+$/i, '');
      var cb = document.getElementById('cxDSens');
      if (!cb.dataset.manual && looksSensitiveTitle(name.value)) cb.checked = true;
    });
  });
  document.getElementById('cxDocForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var val = function (id) { return document.getElementById(id).value.trim(); };
    var ta = document.getElementById('cxDText');
    var body = { title: val('cxDName'), type: val('cxDType'), area: val('cxDArea') || null, link: val('cxDLink') || null, tag: (editingDoc && editingDoc.tag) || 'documents', sensitive: document.getElementById('cxDSens').checked };
    if (!editingDoc || ta.value !== ta.getAttribute('data-was')) body.text = ta.value;
    var wasNew = !editingDoc;
    var save = editingDoc ? api('PUT', '/context/library/' + editingDoc.id, body) : api('POST', '/context/library', body);
    save.then(function (r) {
      ddlg.close();
      if (editingDoc) delete docText[editingDoc.id];
      var findDates = wasNew && r && r.document && r.document.type === 'contract' && canReadTerms && document.getElementById('cxDTerms').checked;
      if (!findDates) return reload().then(function () { if (wasNew) goTo('memory', 'cx-sec-library'); });
      banner = { kind: 'info', title: 'Saved ' + r.document.title, detail: 'Finding its dates…' };
      render();
      return api('POST', '/context/library/' + r.document.id + '/terms').then(function (t) {
        var n = (t.proposed || []).length;
        banner = n
          ? { kind: 'info', title: 'Found ' + n + (n === 1 ? ' date' : ' dates') + ' in ' + r.document.title, detail: 'Accept below to add them to Plans.' }
          : { kind: 'info', title: 'Saved ' + r.document.title, detail: 'No renewal or notice dates found.' };
        return reload().then(function () { goTo(n ? 'overview' : 'memory', n ? '' : 'cx-sec-library'); });
      }, function (err) {
        banner = { kind: 'error', title: 'Saved ' + r.document.title + ', but could not read its dates', detail: err.message };
        return reload().then(function () { goTo('memory', 'cx-sec-library'); });
      });
    }).catch(function (err) { formError('cxDocFoot', err.message); });
  });

  // ---- Overview ----
  function attentionRow(title, chip, line, go, label) {
    return '<div class="cx-cover-row"><div><b>' + title + '</b> ' + chip + '<div class="cx-url">' + line + '</div></div><div class="cx-actions"><button type="button" class="cx-link" data-go="' + go + '">' + label + '</button></div></div>';
  }
  function builderAskHtml(empty) {
    if (!builder.enabled) return '';
    var form = builder.ready
      ? '<form class="cx-hero-form" id="cxHeroForm"><input id="cxHeroInput" maxlength="2000" placeholder="' + (empty ? 'e.g. We sell online with Shopify and Stripe. Watch refunds and costs.' : 'e.g. Track daily Stripe revenue, or pull open issues every morning') + '"><button type="submit" class="primary">Ask</button></form>'
      : '<p class="hint" style="margin:0">Context Builder needs a model key. <a href="/config?section=models">Add one under Models</a>.</p>';
    return '<div class="cx-hero is-compact"><div class="cx-row"><strong class="cx-hero-label">Ask Context Builder</strong><span class="cx-msrc">Say what you do or what to watch; it suggests what to connect, and you decide.</span><span class="le-topbar-gap"></span>' +
      (builder.display.length ? '<button type="button" class="cx-link" data-open-builder>Continue chat</button>' : '') +
      '</div>' + form + '</div>';
  }
  var wsTools = [];
  var wsCodeToolsEnabled = true;
  function loadWsTools() {
    return api('GET', '/workspace-tools').then(function (data) {
      wsTools = (data && data.tools) || [];
      wsCodeToolsEnabled = !(data && data.codeToolsEnabled === false);
    }).catch(function () { wsTools = []; });
  }
  function defaultWsCode(name) {
    var safe = String(name || 'custom_tool').replace(/[^a-z0-9_]/g, '') || 'custom_tool';
    var exp = safe.replace(/_([a-z0-9])/g, function (_, c) { return c.toUpperCase(); });
    return "import type { ToolDefinition } from 'loopengine'" + String.fromCharCode(10, 10) +
      "export const " + exp + ": ToolDefinition = {" + String.fromCharCode(10) +
      "  name: '" + safe + "'," + String.fromCharCode(10) +
      "  description: 'Shared workspace tool'," + String.fromCharCode(10) +
      "  input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] }," + String.fromCharCode(10) +
      "  safe: true," + String.fromCharCode(10) +
      "  execute: async (input) => ({ ok: true, query: String(input.query || '') })," + String.fromCharCode(10) +
      "}" + String.fromCharCode(10);
  }
  function addSectionHtml(empty) {
    var readyApps = (mcpApps || []).filter(function (a) { return a.keySet; });
    var appChips = readyApps.length
      ? '<div class="cx-app-chips">' + readyApps.slice(0, 6).map(function (a) {
          return '<a class="cx-app-chip" href="/radar?autoscan=app:' + encodeURIComponent(a.appName) + '" title="Scan ' + esc(a.title) + ' with Agent Radar">' +
            '<span class="cx-dot ok" aria-hidden="true"></span><span>' + esc(a.title) + '</span><span class="cx-msrc">Scan &rarr;</span></a>';
        }).join('') + '</div>'
      : '<p class="hint" style="margin:0">No MCP apps connected yet. Plug in Gmail, Slack, Stripe, Linear, or any MCP server.</p>';

    var wsToolChips = wsTools.length
      ? '<div class="cx-app-chips">' + wsTools.map(function (t) {
          return '<span class="cx-app-chip" title="' + esc(t.description) + '"><code>' + esc(t.name) + '</code><span class="cx-msrc">' + (t.kind === 'code' ? 'TS' : 'HTTP') + '</span>' +
            '<button type="button" class="cx-link danger" data-ws-tool-del="' + esc(t.name) + '" title="Delete shared tool" style="padding:0 2px">' + String.fromCharCode(215) + '</button></span>';
        }).join('') + '</div>'
      : '';

    var verifiedRules = (notes || []).filter(function (n) { return n.kind === 'rule' && n.trust === 'human_approved'; });
    var rulesPreview = verifiedRules.length
      ? '<ul class="cx-rule-mini">' + verifiedRules.slice(0, 3).map(function (r) { return '<li>' + esc(r.text.length > 110 ? r.text.slice(0, 109) + String.fromCharCode(8230) : r.text) + '</li>'; }).join('') + '</ul>'
      : '<p class="hint" style="margin:0">Rules you teach on an agent' + String.fromCharCode(8217) + 's Evaluate tab appear here automatically as Verified memory.</p>';

    return '<section class="cx-block" id="cxIntakeHub">' +
      '<div class="cx-block-head"><h2>Add context to ' + esc(spaceLabel()) + '</h2></div>' +
      '<p class="cx-lead">Feeds, files and rules added here belong to this space: only its agents read them.</p>' +
      builderAskHtml(empty) +
      '<div class="cx-intake-grid">' +
        '<div class="cx-intake-card">' +
          '<h3>Apps &amp; feeds</h3>' +
          '<p>Click a connected app to scan it for this space with Radar, or add an API / CSV feed that keeps this space up to date.</p>' +
          appChips + wsToolChips +
          '<div class="cx-intake-acts">' +
            '<button type="button" data-hero-action="source">+ API / CSV feed</button>' +
            '<a class="cx-btn-link" href="/config?section=apps" title="Apps are connected once for the whole workspace">+ Connect MCP app <span class="cx-msrc">all spaces</span></a>' +
            '<button type="button" data-ws-tool-toggle title="Shared tools can be given to an agent in any space">+ Shared HTTP / .ts tool <span class="cx-msrc">all spaces</span></button>' +
          '</div>' +
          '<form class="cx-paste-box" id="cxWsToolForm" hidden>' +
            '<div class="cx-intake-acts">' +
              '<select id="cxWsToolKind"><option value="http">HTTP API tool</option>' + (wsCodeToolsEnabled ? '<option value="code">TypeScript code tool</option>' : '') + '</select>' +
              '<input type="text" id="cxWsToolName" placeholder="tool_name (snake_case)" style="flex:1">' +
            '</div>' +
            '<div id="cxWsHttpWrap" style="display:grid;gap:6px">' +
              '<div class="cx-intake-acts"><select id="cxWsToolMethod"><option value="GET">GET</option><option value="POST">POST</option><option value="PUT">PUT</option><option value="DELETE">DELETE</option></select>' +
              '<input type="url" id="cxWsToolUrl" placeholder="https://api.example.com/orders/{orderId}" style="flex:1"></div>' +
              '<input type="text" id="cxWsToolDesc" placeholder="What this tool returns or does">' +
            '</div>' +
            '<div id="cxWsCodeWrap" hidden><textarea id="cxWsToolCode" spellcheck="false" style="min-height:110px;font-family:var(--font-mono);font-size:12px"></textarea></div>' +
            '<div class="cx-intake-acts"><button type="submit" class="primary" id="cxWsToolSave">Save shared tool</button><button type="button" data-ws-tool-toggle>Cancel</button></div>' +
          '</form>' +
        '</div>' +
        '<div class="cx-intake-card">' +
          '<h3>Files &amp; examples</h3>' +
          '<p>No sign-in needed. Drop a PDF, CSV or Markdown doc, or paste a few real emails you handled this week.</p>' +
          '<button type="button" class="cx-intake-drop" data-quick-file><b>Drop or choose .pdf, .csv, .md, .txt, .eml</b><span>Extracts the text and saves it to this space</span></button>' +
          '<div class="cx-intake-acts">' +
            '<button type="button" data-paste-toggle>Paste 3 emails / notes</button>' +
          '</div>' +
          '<form class="cx-paste-box" id="cxQuickPasteForm" hidden>' +
            '<input type="text" id="cxQuickPasteTitle" placeholder="Label (e.g. Recent support emails)">' +
            '<textarea id="cxQuickPasteText" placeholder="Paste 3-5 recent emails, Slack requests, or SOP notes' + String.fromCharCode(8230) + '"></textarea>' +
            '<div class="cx-intake-acts"><button type="submit" class="primary" id="cxQuickPasteSave">Save &amp; ready for Radar</button><button type="button" data-paste-toggle>Cancel</button></div>' +
          '</form>' +
        '</div>' +
        '<div class="cx-intake-card">' +
          '<h3>Rules &amp; memory</h3>' +
          '<div class="cx-mem-stats">' +
            '<span class="cx-mem-stat">' + verifiedRules.length + ' Verified ' + (verifiedRules.length === 1 ? 'rule' : 'rules') + '</span>' +
            '<span class="cx-mem-stat">' + docs.length + ' ' + (docs.length === 1 ? 'doc' : 'docs') + '</span>' +
            '<span class="cx-mem-stat">' + notes.length + ' ' + (notes.length === 1 ? 'note' : 'notes') + '</span>' +
          '</div>' +
          rulesPreview +
          '<div class="cx-intake-acts">' +
            '<button type="button" data-teach-add>+ Teach a rule</button>' +
            '<button type="button" class="cx-link" data-go="memory">Browse all memory &rarr;</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="cx-next"><span>Added what you have? See which agent this space needs first.</span><a class="cx-btn-link" href="/radar?autoscan=context">Scan with Radar &rarr;</a></div>' +
    '</section>';
  }
  function renderOverview() {
    var drafts = allDrafts();
    var nDrafts = drafts.sources.length + drafts.targets.length + drafts.plans.length;
    var ready = readyDrafts(drafts);
    var nReady = ready.sources.length + ready.targets.length + ready.plans.length;
    var rows = [];
    targets.filter(function (t) { return !t.draft && (t.status === 'off_track' || t.status === 'at_risk'); }).forEach(function (t) {
      var st = STATUS[t.status];
      rows.push(attentionRow(esc(t.name), '<span class="cx-chip ' + st[0] + '">' + st[1] + '</span>', esc(t.metric) + ': ' + esc(t.rule) + (t.current ? '; heading for about ' + amount(t, t.current.projected) : ''), 'targets', 'Plans'));
    });
    plans.filter(function (p) { return !p.draft && (p.state === 'overdue' || p.state === 'due_soon' || p.state === 'to_review'); }).forEach(function (p) {
      var st = PLAN_STATE[p.state];
      rows.push(attentionRow(esc(p.name), '<span class="cx-chip ' + st[0] + '">' + st[1] + '</span>', (p.due ? dueText(p) : '') + (p.owner ? ' Owner: ' + esc(p.owner) + '.' : '') + (p.amount !== undefined ? ' ' + moneyText(p.amount, p.unit) + ' at stake.' : ''), 'plans', 'Plans'));
    });
    var empty = !sources.length && !people.length && !targets.length && !docs.length && !plans.length && !profile.about;
    var waiting = '';
    if (nDrafts || rows.length) {
      waiting = '<section class="cx-block" id="cx-sec-review"><div class="cx-block-head"><h2>Waiting for you</h2><span class="cx-msrc">' + (nDrafts + rows.length) + '</span><span class="le-topbar-gap"></span>' +
        (nReady ? '<button type="button" class="primary" data-approve-all>Accept all suggestions (' + nReady + ')</button>' : '') + '</div>' +
        (rows.length ? '<h3 class="cx-section">Off track or due</h3><div class="cx-cover">' + rows.join('') + '</div>' : '') +
        (nDrafts ? '<h3 class="cx-section">Suggested (' + nDrafts + ')</h3><p class="hint" style="margin:-6px 0 0">From Context Builder, your agents or uploaded contracts. Nothing is saved until you accept it.</p>' +
          '<div class="cx-sources">' + drafts.sources.map(draftHtml).join('') + drafts.targets.map(targetHtml).join('') + drafts.plans.map(planHtml).join('') + '</div>' : '') +
        '</section>';
    }
    page.innerHTML = bannerHtml() + waiting + profileSectionHtml() + addSectionHtml(empty) + accessSectionHtml();
  }
  function approveAllReady(btn) {
    var ready = readyDrafts(allDrafts());
    var steps = [];
    ready.sources.forEach(function (s) { steps.push({ name: s.name, url: '/context/sources/' + s.id + '/approve' }); });
    ready.targets.forEach(function (t) { steps.push({ name: t.name, url: '/context/targets/' + t.id + '/approve' }); });
    ready.plans.forEach(function (p) { steps.push({ name: p.name, url: '/context/plans/' + p.id + '/approve' }); });
    if (!steps.length) return;
    btn.disabled = true;
    btn.textContent = 'Accepting ' + steps.length + '…';
    var ok = 0;
    var errs = [];
    steps.reduce(function (p, item) {
      return p.then(function () {
        return api('POST', item.url).then(function () { ok += 1; }).catch(function (err) { errs.push(item.name + ': ' + err.message); });
      });
    }, Promise.resolve()).then(function () {
      banner = errs.length
        ? { kind: 'error', title: 'Accepted ' + ok + ' of ' + steps.length, detail: errs.slice(0, 2).join('; ') }
        : { kind: 'info', title: 'Accepted ' + ok + (ok === 1 ? ' suggestion' : ' suggestions'), detail: 'Everything ready is now live in your Context.' };
      return reload();
    });
  }

  var tdlg = document.getElementById('cxTarget');
  function openTarget(t) {
    editingTarget = t || null;
    document.getElementById('cxTargetTitle').textContent = t ? 'Edit target' : 'Add a target';
    var msel = document.getElementById('cxGMetric');
    var names = metrics.map(function (m) { return m.metric; });
    if (t && names.indexOf(t.metric) < 0) names.unshift(t.metric);
    var none = !names.length;
    document.getElementById('cxGNone').hidden = !none;
    document.getElementById('cxGForm').hidden = none;
    document.getElementById('cxGSave').hidden = none;
    msel.innerHTML = names.map(function (n) { return '<option value="' + esc(n) + '">' + esc(n) + '</option>'; }).join('');
    msel.value = t ? t.metric : (names[0] || '');
    document.getElementById('cxGName').value = t ? t.name : '';
    document.getElementById('cxGPart').value = t && t.part ? t.part : '';
    document.getElementById('cxGDir').value = t ? t.direction : 'at_least';
    document.getElementById('cxGValue').value = t ? t.value : '';
    document.getElementById('cxGUnit').value = t && t.unit ? t.unit : '';
    document.getElementById('cxGPeriod').value = t ? t.period : 'week';
    document.getElementById('cxGAgg').value = t ? t.aggregate : 'sum';
    document.getElementById('cxGNote').value = t && t.note ? t.note : '';
    document.getElementById('cxGAdv').open = !!(t && (t.part || t.note || (t.aggregate && t.aggregate !== 'sum')));
    document.getElementById('cxTargetFoot').textContent = '';
    syncTarget();
    show(tdlg);
  }
  // What the chosen metric did lately, and the target in words.
  function syncTarget() {
    var name = document.getElementById('cxGMetric').value;
    var m = metrics.filter(function (x) { return x.metric === name; })[0];
    var latest = document.getElementById('cxGLatest');
    if (m && m.latest) {
      var recent = (m.recent || []).slice(-7);
      var week = recent.reduce(function (sum, p) { return sum + p.value; }, 0);
      latest.innerHTML = 'Latest: <b>' + fmt(m.latest.value) + '</b> on ' + esc(m.latest.day) + (recent.length >= 2 ? ' &middot; last ' + recent.length + ' days: <b>' + fmt(week) + '</b> in total, <b>' + fmt(week / recent.length) + '</b> a day' : '');
    } else latest.textContent = '';
    var value = document.getElementById('cxGValue').value;
    var unit = document.getElementById('cxGUnit').value.trim();
    var dirSel = document.getElementById('cxGDir');
    var perSel = document.getElementById('cxGPeriod');
    document.getElementById('cxGPreview').textContent = name && value !== ''
      ? (m ? shortName(m) : name) + ': ' + dirSel.options[dirSel.selectedIndex].text.toLowerCase() + ' ' + (unit === '$' ? '$' + value : value + (unit ? ' ' + unit : '')) + ' ' + perSel.options[perSel.selectedIndex].text + '.'
      : '';
    document.getElementById('cxGName').placeholder = name ? (m ? shortName(m) : name) : 'e.g. Weekly orders';
  }
  ['cxGMetric', 'cxGDir', 'cxGValue', 'cxGUnit', 'cxGPeriod'].forEach(function (id) {
    document.getElementById(id).addEventListener('input', syncTarget);
    document.getElementById(id).addEventListener('change', syncTarget);
  });
  document.getElementById('cxGAddSrc').addEventListener('click', function () { tdlg.close(); openSource(null, 'fields'); });
  document.getElementById('cxTargetForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var val = function (id) { return document.getElementById(id).value.trim(); };
    var body = { name: val('cxGName') || document.getElementById('cxGName').placeholder, metric: val('cxGMetric'), direction: val('cxGDir'), value: val('cxGValue') === '' ? null : Number(val('cxGValue')), period: val('cxGPeriod'), aggregate: val('cxGAgg') };
    ['part', 'unit', 'note'].forEach(function (k) {
      var v = val({ part: 'cxGPart', unit: 'cxGUnit', note: 'cxGNote' }[k]);
      if (v) body[k] = v; else if (editingTarget) body[k] = null;
    });
    var save = editingTarget ? api('PUT', '/context/targets/' + editingTarget.id, body) : api('POST', '/context/targets', body);
    save.then(function () { tdlg.close(); return reload(); }).catch(function (err) { formError('cxTargetFoot', err.message); });
  });

  function loadSavedKeys() {
    return api('GET', '/config/keys').then(function (data) { savedKeys = data.keys || []; }).catch(function () { savedKeys = []; });
  }

  function render() {
    document.querySelectorAll('[data-view]').forEach(function (b) { b.setAttribute('aria-selected', b.getAttribute('data-view') === view ? 'true' : 'false'); });
    var moreViews = document.getElementById('cxMoreViews');
    if (moreViews) {
      moreViews.classList.toggle('is-active', view === 'data' || view === 'plans');
      moreViews.open = false;
    }
    var drafts = allDrafts();
    var nDrafts = drafts.sources.length + drafts.targets.length + drafts.plans.length;
    var badge = document.getElementById('cxDraftBadge');
    if (badge) { badge.hidden = !nDrafts; badge.textContent = nDrafts ? String(nDrafts) : ''; }
    document.getElementById('cxSearchWrap').hidden = view !== 'memory';
    document.getElementById('cxBuild').hidden = !builder.enabled;
    if (view === 'plans') renderPlans(); else if (view === 'data') renderData(); else if (view === 'memory') renderMemory(); else renderOverview();
  }
  function reload() {
    return Promise.all([loadNotes(), loadSources(), loadRecipes(), loadAccess(), loadMetrics(), loadTargets(), loadSavedKeys(), loadPeople(), loadPlans(), loadLibrary(), loadWsTools()]).then(function () {
      render();
      if (pendingAnchor) { var a = pendingAnchor; pendingAnchor = ''; scrollToAnchor(a); }
    }).catch(function (err) {
      page.innerHTML = '<p class="cx-last bad">Could not load the context: ' + esc(err.message) + '</p>';
    });
  }

  // ---- Forms and clicks inside the page ----
  page.addEventListener('submit', function (e) {
    if (e.target && e.target.id === 'cxHeroForm') {
      e.preventDefault();
      var inp = document.getElementById('cxHeroInput');
      var text = inp ? inp.value.trim() : '';
      if (!text) return;
      inp.value = '';
      openBuilder();
      sendToBuilder(text);
      return;
    }
    if (e.target && e.target.id === 'cxQuickPasteForm') {
      e.preventDefault();
      var tInp = document.getElementById('cxQuickPasteTitle');
      var bInp = document.getElementById('cxQuickPasteText');
      var saveBtn = document.getElementById('cxQuickPasteSave');
      var bodyText = bInp ? bInp.value.trim() : '';
      if (!bodyText) return;
      var title = (tInp && tInp.value.trim()) || 'Pasted emails / notes';
      if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving' + String.fromCharCode(8230); }
      var req = bodyText.length > 900
        ? api('POST', '/context/library', { title: title, type: 'other', text: bodyText, tag: 'documents' })
        : api('POST', '/context/notes', { kind: 'sample', text: (title + ': ' + bodyText).slice(0, 980) });
      req.then(function () {
        banner = { kind: 'radar', title: 'Saved "' + title + '" to Context', detail: 'Ready for Agent Radar to spot your highest-ROI agent.' };
        return reload();
      }).catch(function (err) {
        banner = { kind: 'error', title: 'Could not save sample', detail: err.message };
        render();
      });
      return;
    }
    if (e.target && e.target.id === 'cxWsToolForm') {
      e.preventDefault();
      var kind = document.getElementById('cxWsToolKind').value;
      var name = document.getElementById('cxWsToolName').value.trim();
      var saveBtn2 = document.getElementById('cxWsToolSave');
      if (!name) { banner = { kind: 'error', title: 'Tool name required', detail: 'Use lowercase snake_case, e.g. lookup_order.' }; render(); return; }
      var payload = { name: name, kind: kind };
      if (kind === 'code') {
        payload.code = document.getElementById('cxWsToolCode').value;
      } else {
        payload.method = document.getElementById('cxWsToolMethod').value;
        payload.url = document.getElementById('cxWsToolUrl').value.trim();
        payload.description = document.getElementById('cxWsToolDesc').value.trim() || ('HTTP tool ' + name);
      }
      if (saveBtn2) { saveBtn2.disabled = true; saveBtn2.textContent = 'Saving' + String.fromCharCode(8230); }
      api('POST', '/workspace-tools', payload).then(function () {
        banner = { kind: 'radar', title: 'Saved shared tool "' + name + '"', detail: 'Tick it inside Build an agent to attach it to any new agent.' };
        return reload();
      }).catch(function (err) {
        banner = { kind: 'error', title: 'Could not save tool', detail: err.message };
        render();
      });
    }
  });
  page.addEventListener('change', function (e) {
    if (e.target && e.target.id === 'cxWsToolKind') {
      var isCode = e.target.value === 'code';
      var hw = document.getElementById('cxWsHttpWrap');
      var cw = document.getElementById('cxWsCodeWrap');
      if (hw) hw.hidden = isCode;
      if (cw) cw.hidden = !isCode;
      if (isCode) {
        var codeEl = document.getElementById('cxWsToolCode');
        var nmEl = document.getElementById('cxWsToolName');
        if (codeEl && !codeEl.value.trim()) codeEl.value = defaultWsCode((nmEl && nmEl.value.trim()) || 'custom_tool');
      }
    }
  });
  page.addEventListener('click', function (e) {
    var row = e.target.closest('tr[data-metric]');
    if (row) { showMetric(row.getAttribute('data-metric')); return; }
    var t = e.target.closest('button');
    if (!t) return;
    if (t.hasAttribute('data-ws-tool-toggle')) {
      var wf = document.getElementById('cxWsToolForm');
      if (wf) { wf.hidden = !wf.hidden; if (!wf.hidden) { var ni = document.getElementById('cxWsToolName'); if (ni) ni.focus(); } }
      return;
    }
    var delWs = t.getAttribute('data-ws-tool-del');
    if (delWs) {
      api('DELETE', '/workspace-tools/' + encodeURIComponent(delWs)).then(function () { return reload(); }).catch(function () {});
      return;
    }
    if (t.hasAttribute('data-paste-toggle')) {
      var box = document.getElementById('cxQuickPasteForm');
      if (box) { box.hidden = !box.hidden; if (!box.hidden) { var ta = document.getElementById('cxQuickPasteText'); if (ta) ta.focus(); } }
      return;
    }
    if (t.hasAttribute('data-open-builder')) { openBuilder(); return; }
    if (t.hasAttribute('data-go')) { goTo(t.getAttribute('data-go')); return; }
    var id;
    if ((id = t.getAttribute('data-jump'))) { scrollToAnchor(id); return; }
    if (t.hasAttribute('data-banner-close')) { banner = null; render(); return; }
    if (t.hasAttribute('data-doc-add')) { openDoc(null); return; }
    if (t.hasAttribute('data-teach-add')) { openTeach(); return; }
    if (t.hasAttribute('data-quick-file')) { document.getElementById('cxQuickFile').click(); return; }
    if ((id = t.getAttribute('data-hero-action'))) {
      if (id === 'profile') { editingProfile = true; goTo('profile'); var pa = document.getElementById('cxPAbout'); if (pa) pa.focus(); }
      else if (id === 'source') openSource(null);
      else if (id === 'doc') openDoc(null);
      else if (id === 'teach') openTeach();
      return;
    }
    if (t.hasAttribute('data-approve-all')) { approveAllReady(t); return; }
    if ((id = t.getAttribute('data-agent-tier'))) {
      var nextTier = t.getAttribute('data-tier');
      t.disabled = true;
      api('PUT', '/context/access/' + encodeURIComponent(id), { tier: nextTier }).then(function (data) {
        if (data && data.agents) accessData = data;
        render();
      }).catch(function (err) {
        banner = { kind: 'error', title: 'Could not update access', detail: err.message };
        render();
      });
      return;
    }
    if ((id = t.getAttribute('data-agent-tier-reset'))) {
      t.disabled = true;
      api('PUT', '/context/access/' + encodeURIComponent(id), { tier: null }).then(function (data) {
        if (data && data.agents) accessData = data;
        render();
      }).catch(function (err) {
        banner = { kind: 'error', title: 'Could not reset access', detail: err.message };
        render();
      });
      return;
    }
    if (t.hasAttribute('data-kind')) { kindFilter = t.getAttribute('data-kind'); loadNotes().then(render); return; }
    if ((id = t.getAttribute('data-edit'))) { editing = id; confirming = ''; render(); return; }
    if (t.hasAttribute('data-cancel')) { editing = ''; render(); return; }
    if ((id = t.getAttribute('data-save'))) {
      var box = t.closest('.cx-edit');
      // The source tag stays, so the source still updates this note.
      var note = notes.filter(function (x) { return x.id === id; })[0];
      var sensBox = box.querySelector('[data-edit-sens]');
      api('PUT', '/context/notes/' + id, {
        text: box.querySelector('[data-edit-text]').value,
        sensitive: sensBox ? sensBox.checked : false
      })
        .then(function () { editing = ''; return reload(); })
        .catch(function (err) { t.textContent = err.message; });
      return;
    }
    if ((id = t.getAttribute('data-mdel'))) { confirming = 'metric:' + id; render(); return; }
    if ((id = t.getAttribute('data-mdel-yes'))) {
      api('DELETE', '/context/metrics?metric=' + encodeURIComponent(id)).then(function () {
        if (openMetric === id) { openMetric = ''; metricDetail = null; }
        confirming = '';
        return reload();
      });
      return;
    }
    if ((id = t.getAttribute('data-del')) || (id = t.getAttribute('data-sdel'))) { confirming = id; render(); return; }
    if (t.hasAttribute('data-del-no')) { confirming = ''; render(); return; }
    if ((id = t.getAttribute('data-del-yes'))) { api('DELETE', '/context/notes/' + id).then(function () { confirming = ''; return reload(); }); return; }
    if ((id = t.getAttribute('data-sdel-yes'))) { api('DELETE', '/context/sources/' + id).then(function () { confirming = ''; return reload(); }); return; }
    if ((id = t.getAttribute('data-run'))) {
      t.disabled = true; t.textContent = 'Running…';
      api('POST', '/context/sources/' + id + '/run').then(reload).catch(function (err) { t.textContent = err.message; });
      return;
    }
    if ((id = t.getAttribute('data-approve'))) {
      t.disabled = true; t.textContent = 'Approving…';
      api('POST', '/context/sources/' + id + '/approve').then(reload).catch(function (err) { t.disabled = false; t.textContent = err.message; });
      return;
    }
    if ((id = t.getAttribute('data-toggle'))) {
      var on = t.getAttribute('aria-checked') !== 'true';
      api('PUT', '/context/sources/' + id, { enabled: on }).then(reload);
      return;
    }
    if ((id = t.getAttribute('data-sedit'))) { openSource(sources.filter(function (s) { return s.id === id; })[0]); return; }
    if ((id = t.getAttribute('data-tapprove'))) {
      t.disabled = true;
      api('POST', '/context/targets/' + id + '/approve').then(reload).catch(function (err) { t.disabled = false; t.textContent = err.message; });
      return;
    }
    if ((id = t.getAttribute('data-tedit'))) { openTarget(targets.filter(function (x) { return x.id === id; })[0]); return; }
    if ((id = t.getAttribute('data-tdel'))) { confirming = id; render(); return; }
    if ((id = t.getAttribute('data-tdel-yes'))) { api('DELETE', '/context/targets/' + id).then(function () { confirming = ''; return reload(); }); return; }
    if (t.hasAttribute('data-tadd')) { openTarget(null); return; }
    if ((id = t.getAttribute('data-sadd'))) { openSource(null, id); return; }
    if ((id = t.getAttribute('data-ask-builder'))) {
      if (!panel.open) openBuilder();
      say.value = id;
      say.focus();
      return;
    }
    if (t.hasAttribute('data-ppl-add')) { openPerson(null); return; }
    if ((id = t.getAttribute('data-ppl-edit'))) { openPerson(people.filter(function (x) { return x.id === id; })[0]); return; }
    if ((id = t.getAttribute('data-ppl-del'))) { confirming = id; render(); return; }
    if ((id = t.getAttribute('data-ppl-del-yes'))) { api('DELETE', '/context/people/' + id).then(function () { confirming = ''; return reload(); }); return; }
    if ((id = t.getAttribute('data-pl-add'))) { openPlan(null, id); return; }
    if ((id = t.getAttribute('data-pl-edit'))) { openPlan(plans.filter(function (x) { return x.id === id; })[0]); return; }
    if ((id = t.getAttribute('data-pl-del'))) { confirming = id; render(); return; }
    if ((id = t.getAttribute('data-pl-del-yes'))) { api('DELETE', '/context/plans/' + id).then(function () { confirming = ''; return reload(); }); return; }
    if ((id = t.getAttribute('data-pl-done'))) { t.disabled = true; api('PUT', '/context/plans/' + id, { status: 'done' }).then(reload); return; }
    if ((id = t.getAttribute('data-pl-approve'))) { t.disabled = true; api('POST', '/context/plans/' + id + '/approve').then(reload).catch(function (err) { t.disabled = false; t.textContent = err.message; }); return; }
    if ((id = t.getAttribute('data-doc-edit'))) { openDoc(docs.filter(function (x) { return x.id === id; })[0]); return; }
    if ((id = t.getAttribute('data-doc-del'))) { confirming = id; render(); return; }
    if ((id = t.getAttribute('data-doc-del-yes'))) { api('DELETE', '/context/library/' + id).then(function () { confirming = ''; return reload(); }); return; }
    if ((id = t.getAttribute('data-doc-view'))) {
      viewingDoc = viewingDoc === id ? '' : id;
      render();
      if (viewingDoc && docText[id] === undefined) api('GET', '/context/library/' + id).then(function (r) { docText[id] = r.text || ''; render(); });
      return;
    }
    if ((id = t.getAttribute('data-doc-terms'))) {
      t.disabled = true; t.textContent = 'Reading…';
      api('POST', '/context/library/' + id + '/terms').then(function (r) {
        var n = (r.proposed || []).length;
        banner = n
          ? { kind: 'info', title: 'Found ' + n + (n === 1 ? ' date' : ' dates'), detail: 'Review and approve the proposed deadline' + (n === 1 ? '' : 's') + ' below.' }
          : { kind: 'info', title: 'Read document', detail: 'No renewal or notice dates were found to schedule.' };
        return reload().then(function () { if (n) goTo('overview'); });
      }).catch(function (err) { t.disabled = false; t.textContent = err.message; });
      return;
    }
    if (t.hasAttribute('data-about-more')) { aboutOpen = !aboutOpen; render(); return; }
    if (t.hasAttribute('data-pedit')) { editingProfile = true; render(); var ta = document.getElementById('cxPAbout'); if (ta) ta.focus(); return; }
    if (t.hasAttribute('data-pcancel')) { editingProfile = false; render(); return; }
    if (t.hasAttribute('data-psave')) {
      t.disabled = true;
      api('PUT', '/context/profile', { about: document.getElementById('cxPAbout').value, businessKind: document.getElementById('cxPKind').value || null })
        .then(function (data) { profile = data.profile || profile; editingProfile = false; render(); })
        .catch(function (err) { t.disabled = false; t.textContent = err.message; });
      return;
    }
  });

  function goTo(next, anchor) {
    var targetAnchor = anchor || ANCHOR[next] || '';
    view = viewOf(next);
    editing = ''; confirming = '';
    var u = new URL(location.href);
    if (view !== 'overview') u.searchParams.set('view', view); else u.searchParams.delete('view');
    history.replaceState(null, '', u.toString());
    render();
    if (targetAnchor) scrollToAnchor(targetAnchor);
  }
  document.querySelectorAll('[data-view]').forEach(function (b) {
    b.addEventListener('click', function () { goTo(b.getAttribute('data-view')); });
  });
  document.getElementById('cxSearch').addEventListener('input', function (e) {
    query = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      loadNotes().then(function () { if (view === 'memory') render(); });
    }, query.trim() ? 220 : 0);
  });

  // ---- Unified + Add menu & universal drag-and-drop file ingest ----
  var addBtn = document.getElementById('cxAdd');
  var addMenu = document.getElementById('cxAddMenu');
  function closeAddMenu() { addMenu.hidden = true; addBtn.setAttribute('aria-expanded', 'false'); }
  addBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    var open = addMenu.hidden;
    addMenu.hidden = !open;
    addBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  document.addEventListener('click', function (e) {
    if (!addMenu.hidden && !addMenu.contains(e.target) && e.target !== addBtn) closeAddMenu();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !addMenu.hidden) closeAddMenu();
  });
  addMenu.addEventListener('click', function (e) {
    var item = e.target.closest('[data-quick-add]');
    if (!item) return;
    closeAddMenu();
    var what = item.getAttribute('data-quick-add');
    if (what === 'teach') openTeach();
    else if (what === 'source') openSource(null);
    else if (what === 'doc') openDoc(null);
    else if (what === 'plan') openPlan(null);
    else if (what === 'person') openPerson(null);
  });

  function friendlyFileName(name, fallback) {
    var base = String(name || '').replace(/[.][a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim();
    return (base || fallback).slice(0, 60);
  }
  function arrayBufferToBase64(buf) {
    var bytes = new Uint8Array(buf);
    var chunks = [];
    for (var i = 0; i < bytes.length; i += 8192) {
      chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)));
    }
    return btoa(chunks.join(''));
  }
  function ingestFile(file) {
    if (!file) return;
    var lower = String(file.name || '').toLowerCase();
    var isPdf = lower.slice(-4) === '.pdf' || file.type === 'application/pdf';
    var isCsv = lower.slice(-4) === '.csv' || file.type === 'text/csv';
    var isDoc = lower.slice(-4) === '.txt' || lower.slice(-3) === '.md' || lower.slice(-4) === '.eml' || file.type === 'text/plain' || file.type === 'text/markdown' || file.type === 'message/rfc822';
    if (isPdf) {
      if (file.size > 10000000) { banner = { kind: 'error', title: 'PDF too large', detail: 'PDF uploads can be up to 10 MB.' }; render(); return; }
      var pdfTitle = friendlyFileName(file.name, 'Uploaded PDF');
      var pdfSens = looksSensitiveTitle(pdfTitle);
      banner = { kind: 'info', title: 'Extracting text from ' + file.name + String.fromCharCode(8230), detail: '' };
      render();
      file.arrayBuffer().then(function (buf) {
        return api('POST', '/context/library/upload-pdf', { filename: file.name, title: pdfTitle, dataBase64: arrayBufferToBase64(buf), sensitive: pdfSens });
      }).then(function (r) {
        banner = { kind: 'doc', title: 'Added ' + r.document.title, detail: fmt(r.chars || 0) + ' characters extracted from PDF and saved to Context.', docId: r.document.id };
        return reload();
      }).catch(function (err) {
        banner = { kind: 'error', title: 'Could not read PDF', detail: err.message };
        render();
      });
      return;
    }
    if (isCsv) {
      if (file.size > 5000000) { banner = { kind: 'error', title: 'CSV too large', detail: 'Uploads can be up to 5 MB.' }; render(); return; }
      var name = friendlyFileName(file.name, 'Uploaded CSV');
      var autoSens = looksSensitiveTitle(name);
      file.text().then(function (csv) {
        return api('POST', '/context/sources/upload', { name: name, csv: csv, sensitive: autoSens });
      }).then(function (r) {
        banner = { kind: 'csv', title: 'Uploaded ' + r.source.name + (autoSens ? ' (marked Sensitive)' : ''), detail: fmt(r.source.rows || 0) + ' rows added to Records.', sourceId: r.source.id };
        return reload().then(function () { goTo('data', 'cx-sec-records'); });
      }).catch(function (err) {
        banner = { kind: 'error', title: 'Upload failed', detail: err.message };
        render();
      });
      return;
    }
    if (isDoc) {
      if (file.size > 300000) { banner = { kind: 'error', title: 'Document too large', detail: 'Documents can be up to 300,000 characters.' }; render(); return; }
      file.text().then(function (text) {
        openDoc(null, { title: friendlyFileName(file.name, 'Document'), text: text });
      });
      return;
    }
    banner = { kind: 'error', title: 'Unsupported file type', detail: 'Drop a .pdf, .csv, .txt, .md, or .eml file.' };
    render();
  }
  document.getElementById('cxQuickFile').addEventListener('change', function () {
    var f = this.files && this.files[0];
    this.value = '';
    ingestFile(f);
  });
  var dropOverlay = document.getElementById('cxDropOverlay');
  var dragDepth = 0;
  function hasFiles(e) {
    return e.dataTransfer && e.dataTransfer.types && [].indexOf.call(e.dataTransfer.types, 'Files') >= 0;
  }
  document.addEventListener('dragenter', function (e) {
    if (!hasFiles(e) || document.querySelector('dialog[open]')) return;
    dragDepth += 1;
    dropOverlay.hidden = false;
  });
  document.addEventListener('dragover', function (e) {
    if (!hasFiles(e) || document.querySelector('dialog[open]')) return;
    e.preventDefault();
  });
  document.addEventListener('dragleave', function (e) {
    if (dropOverlay.hidden) return;
    dragDepth -= 1;
    if (dragDepth <= 0) { dragDepth = 0; dropOverlay.hidden = true; }
  });
  document.addEventListener('drop', function (e) {
    if (dropOverlay.hidden) return;
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.hidden = true;
    var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) ingestFile(f);
  });
  document.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', function () { b.closest('dialog').close(); }); });

  // ---- Teach ----
  var teach = document.getElementById('cxTeach');
  function openTeach() {
    document.getElementById('cxTText').value = '';
    document.getElementById('cxTDate').value = today();
    document.getElementById('cxTLink').value = '';
    document.getElementById('cxTAdv').open = false;
    var tSens = document.getElementById('cxTSens');
    tSens.checked = false;
    tSens.dataset.manual = '';
    document.getElementById('cxTeachFoot').textContent = '';
    show(teach);
    document.getElementById('cxTText').focus();
  }
  document.getElementById('cxTSens').addEventListener('change', function () { this.dataset.manual = '1'; });
  document.getElementById('cxTText').addEventListener('input', function () {
    var cb = document.getElementById('cxTSens');
    if (!cb.dataset.manual) cb.checked = looksSensitiveTitle(this.value);
  });
  document.getElementById('cxTeachForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var body = { kind: 'fact', text: document.getElementById('cxTText').value, about: [], date: document.getElementById('cxTDate').value, sensitive: document.getElementById('cxTSens').checked };
    var link = document.getElementById('cxTLink').value.trim();
    if (link) body.link = link;
    api('POST', '/context/notes', body).then(function () { teach.close(); kindFilter = ''; return reload(); })
      .catch(function (err) { formError('cxTeachFoot', err.message); });
  });

  // ---- Add or edit a source: pick a connected app, a recipe, a CSV or a custom API, then set it up ----
  var dlg = document.getElementById('cxSource');
  var authSel = document.getElementById('cxSAuth');
  var everySel = document.getElementById('cxSEvery');
  var mcpAppSel = document.getElementById('cxSMcpApp');
  var mcpToolSel = document.getElementById('cxSMcpTool');
  // Opened from Metrics, Records or Notes, the form only makes that kind of source.
  var lockedMode = '';
  var ADD_LABEL = { fields: '+ Add metrics', records: '+ Add records', digest: '+ Add daily summary' };
  var LOCKED_TITLE = { fields: 'Add metrics', records: 'Add records', digest: 'Add a daily summary' };
  var LOCKED_HINT = {
    fields: 'Saves numbers from an app every day, like orders or visits, so you can see trends and set targets.',
    records: 'Lets agents look up an app&rsquo;s rows, like payments or seats, live when they need them. Nothing is copied.',
    digest: 'Every day, a model reads an app and writes a short note on what changed or stands out. The notes land here, and agents search them.'
  };
  dropZone('cxSFileDrop', 'cxSFile');

  function renderSourcePicker() {
    var appsBox = document.getElementById('cxSMcpApps');
    var appsHint = document.getElementById('cxSMcpAppsHint');
    document.getElementById('cxSMcpAppsWrap').hidden = !mcpApps.length;
    appsBox.innerHTML = mcpApps.map(function (a) {
      return '<button type="button" class="cx-tile" data-mcp-app="' + esc(a.appName) + '">' + esc(a.title) + '<small>' + (a.keySet ? 'Connected' : 'Needs sign-in') + '</small><span class="cx-dot' + (a.keySet ? '' : ' warn') + '"></span></button>';
    }).join('');
    appsHint.innerHTML = mcpApps.length
      ? 'Manage apps on <a href="/config?section=apps">Apps &amp; Gateways</a>.'
      : 'Tip: <a href="/config?section=apps">connect your apps</a> once, then pick them here with no keys to copy.';
    var recipes = recipeList.filter(function (r) { return !r.fileUpload && (!lockedMode || r.mode === lockedMode); });
    document.getElementById('cxSRecipes').parentNode.hidden = !recipes.length;
    document.getElementById('cxSPickFile').hidden = !!lockedMode && lockedMode !== 'records';
    document.getElementById('cxSRecipes').innerHTML = recipes.map(function (r) {
      var dot = r.connected ? '<span class="cx-dot' + (r.keySet ? '' : ' warn') + '"></span>' : '';
      return '<button type="button" class="cx-tile" data-recipe="' + esc(r.id) + '" title="' + esc(r.description) + '">' + esc(r.title) + '<small>' + esc(r.category || '') + '</small>' + dot + '</button>';
    }).join('');
  }
  // A new source is two steps: pick what to connect, then set it up.
  function sourceStep(step, picked) {
    var pick = step === 'pick';
    document.getElementById('cxSRecipesWrap').hidden = !pick;
    document.getElementById('cxSSetup').hidden = pick;
    document.getElementById('cxSSave').hidden = pick;
    document.getElementById('cxSPickedWrap').hidden = pick || !!editingSource;
    if (picked) document.getElementById('cxSPicked').innerHTML = picked;
    var lockedHint = document.getElementById('cxSLockedHint');
    lockedHint.hidden = !lockedMode || !pick;
    lockedHint.innerHTML = lockedMode ? LOCKED_HINT[lockedMode] : '';
    document.getElementById('cxSourceTitle').textContent = editingSource ? 'Edit ' + editingSource.name : (lockedMode ? LOCKED_TITLE[lockedMode] : (pick ? 'Connect a source' : 'Set up the source'));
    document.getElementById('cxSourceFoot').textContent = '';
  }
  function chooseFile() {
    sourceKind = 'file';
    activeRecipe = null;
    document.querySelectorAll('input[name="cxSMode"]').forEach(function (x) { x.checked = x.value === 'records'; });
    document.getElementById('cxSRecipeHint').textContent = 'Rows from a CSV export: bank transactions, invoices, seats. Agents read it live.';
    sourceStep('setup', '<b>CSV file</b>');
    syncMode();
    document.getElementById('cxSFile').click();
  }
  function chooseApi() {
    sourceKind = 'api';
    activeRecipe = null;
    document.getElementById('cxSRecipeHint').textContent = 'Any web address that answers with JSON. Press Test to see what it sends.';
    sourceStep('setup', '<b>Custom API</b>');
    syncMode();
    document.getElementById('cxSUrl').focus();
  }
  document.getElementById('cxSPickFile').addEventListener('click', chooseFile);
  document.getElementById('cxSPickApi').addEventListener('click', chooseApi);
  document.getElementById('cxSChange').addEventListener('click', function () {
    markPickerSelection('', '');
    document.getElementById('cxSRecipeCallout').hidden = true;
    sourceStep('pick');
  });
  function markPickerSelection(recipeId, mcpApp) {
    document.querySelectorAll('#cxSRecipes [data-recipe]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-recipe') === recipeId ? 'true' : 'false');
    });
    document.querySelectorAll('#cxSMcpApps [data-mcp-app]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-mcp-app') === mcpApp ? 'true' : 'false');
    });
  }
  function syncMcpToolDesc() {
    var appName = mcpAppSel.value;
    var toolName = mcpToolSel.value;
    var list = mcpToolsByApp[appName] || [];
    var info = list.filter(function (t) { return t.name === toolName; })[0];
    document.getElementById('cxSMcpToolDesc').textContent = info && info.description
      ? info.description
      : 'Read-only: a source never changes anything in the app.';
  }
  function pickBestTool(tools, preferNames, preferWords) {
    if (!tools.length) return '';
    if (preferNames && preferNames.length) {
      for (var i = 0; i < preferNames.length; i++) {
        var exact = tools.filter(function (t) { return t.name === preferNames[i]; })[0];
        if (exact) return exact.name;
      }
    }
    if (preferWords && preferWords.length) {
      for (var j = 0; j < preferWords.length; j++) {
        var w = preferWords[j].toLowerCase();
        var hit = tools.filter(function (t) { return t.name.toLowerCase().indexOf(w) >= 0; })[0];
        if (hit) return hit.name;
      }
    }
    return tools[0].name;
  }
  function fillMcpAppSelect(selectedApp) {
    var list = mcpApps.slice();
    if (selectedApp && !list.some(function (a) { return a.appName === selectedApp; })) {
      list.push({ appName: selectedApp, title: selectedApp, keySet: false });
    }
    mcpAppSel.innerHTML = list.length
      ? list.map(function (a) { return '<option value="' + esc(a.appName) + '">' + esc(a.title) + (a.keySet ? '' : ' (needs sign-in)') + '</option>'; }).join('')
      : '<option value="">No connected MCP apps</option>';
    if (selectedApp) mcpAppSel.value = selectedApp;
  }
  function loadMcpToolsFor(appName, preferTool, preferNames, preferWords, fresh) {
    var desc = document.getElementById('cxSMcpToolDesc');
    if (!appName) { mcpToolSel.innerHTML = '<option value="">Pick a connected app first</option>'; return; }
    mcpToolSel.innerHTML = '<option value="">Loading read-only tools…</option>';
    desc.textContent = 'Reading available read-only tools from ' + mcpAppTitle(appName) + '…';
    api('GET', '/context/mcp/' + encodeURIComponent(appName) + '/tools' + (fresh ? '?fresh=1' : '')).then(function (data) {
      var tools = data.tools || [];
      mcpToolsByApp[appName] = tools;
      if (mcpAppSel.value !== appName) return;
      if (!tools.length) {
        mcpToolSel.innerHTML = '<option value="">No read-only tools found on this app</option>';
        desc.textContent = 'This MCP server did not advertise any read-only tools.';
        return;
      }
      mcpToolSel.innerHTML = tools.map(function (t) { return '<option value="' + esc(t.name) + '">' + esc(t.name) + '</option>'; }).join('');
      var chosen = preferTool && tools.some(function (t) { return t.name === preferTool; })
        ? preferTool
        : pickBestTool(tools, preferNames, preferWords);
      mcpToolSel.value = chosen;
      syncMcpToolDesc();
    }).catch(function (err) {
      if (mcpAppSel.value !== appName) return;
      mcpToolSel.innerHTML = preferTool ? '<option value="' + esc(preferTool) + '">' + esc(preferTool) + '</option>' : '<option value="">Could not load tools</option>';
      desc.textContent = err.message;
    });
  }
  function selectMcpApp(appName, recipe) {
    sourceKind = 'mcp';
    activeRecipe = recipe || null;
    markPickerSelection(recipe ? recipe.id : '', appName);
    var app = mcpApps.filter(function (a) { return a.appName === appName; })[0];
    fillMcpAppSelect(appName);
    document.getElementById('cxSRecipeCallout').hidden = true;
    var hint = document.getElementById('cxSRecipeHint');
    if (app && !app.keySet) hint.innerHTML = '<b>' + esc(app.title) + '</b> needs sign-in first: <a href="/config?section=apps">sign in on Apps &amp; Gateways</a>.';
    else hint.textContent = recipe ? recipe.hint : 'Pick what to read, then press Test.';
    sourceStep('setup', '<b>' + esc(recipe ? recipe.title : mcpAppTitle(appName)) + '</b>' + (recipe ? ' &middot; ' + esc(mcpAppTitle(appName)) : ''));
    document.getElementById('cxSName').value = recipe ? recipe.title : (app ? app.title : appName);
    var mode = lockedMode || (recipe ? recipe.mode : 'records');
    document.querySelectorAll('input[name="cxSMode"]').forEach(function (x) { x.checked = x.value === mode; });
    document.getElementById('cxSLook').value = recipe && recipe.lookFor ? recipe.lookFor : '';
    document.getElementById('cxSRows').value = recipe && recipe.rowsPath ? recipe.rowsPath : '';
    document.getElementById('cxSMcpArgs').value = recipe && recipe.args ? JSON.stringify(recipe.args, null, 2) : '';
    document.getElementById('cxSMcpArgsAdv').open = !!(recipe && recipe.args);
    if (recipe && recipe.area) document.getElementById('cxSArea').value = recipe.area;
    testFields = [];
    picked = {};
    showFields();
    syncMode();
    loadMcpToolsFor(appName, '', recipe && recipe.mcpTools, recipe && recipe.toolMatch, false);
  }
  function applyApiFallback(recipe) {
    var apiCfg = recipe.api;
    if (!apiCfg) return;
    sourceKind = 'api';
    activeRecipe = recipe;
    markPickerSelection(recipe.id, '');
    document.getElementById('cxSRecipeCallout').hidden = true;
    document.getElementById('cxSRecipeHint').textContent = apiCfg.hint || recipe.hint;
    sourceStep('setup', '<b>' + esc(recipe.title) + '</b> &middot; with an API key');
    document.getElementById('cxSName').value = recipe.title || '';
    document.getElementById('cxSUrl').value = apiCfg.url || '';
    authSel.value = (apiCfg.auth && apiCfg.auth.type) || 'none';
    document.getElementById('cxSKeyFrom').value = '';
    if (apiCfg.every) everySel.value = apiCfg.every;
    document.querySelectorAll('input[name="cxSMode"]').forEach(function (x) { x.checked = x.value === recipe.mode; });
    document.getElementById('cxSLook').value = recipe.lookFor || '';
    document.getElementById('cxSRows').value = apiCfg.rowsPath || recipe.rowsPath || '';
    var pg = apiCfg.pagination || { type: 'none' };
    document.getElementById('cxSPage').value = pg.type;
    document.getElementById('cxSPageParam').value = pg.param || '';
    document.getElementById('cxSPageFrom').value = pg.from || '';
    document.getElementById('cxSPageMore').value = pg.more || pg.path || '';
    if (recipe.area) document.getElementById('cxSArea').value = recipe.area;
    testFields = [];
    picked = {};
    showFields();
    syncAuth();
    syncEvery();
    syncMode();
  }
  function applyRecipe(id) {
    var r = recipeList.filter(function (x) { return x.id === id; })[0];
    if (!r) return;
    activeRecipe = r;
    if (r.fileUpload) { chooseFile(); return; }
    if (r.connected && r.appName) {
      selectMcpApp(r.appName, r);
      return;
    }
    if (r.appId) {
      markPickerSelection(r.id, '');
      var callout = document.getElementById('cxSRecipeCallout');
      callout.hidden = false;
      callout.innerHTML = '<span><b>' + esc(r.title) + ':</b> connect it once, then pick it here.</span> ' +
        '<a href="/config?section=apps">Connect on Apps &amp; Gateways &rarr;</a>' +
        (r.api ? ' <button type="button" data-use-api-fallback>Use an API key instead</button>' : '');
      return;
    }
    if (r.api) applyApiFallback(r);
  }
  document.getElementById('cxSMcpApps').addEventListener('click', function (e) {
    var b = e.target.closest('[data-mcp-app]');
    if (b) selectMcpApp(b.getAttribute('data-mcp-app'), null);
  });
  document.getElementById('cxSRecipes').addEventListener('click', function (e) {
    var b = e.target.closest('[data-recipe]');
    if (b) applyRecipe(b.getAttribute('data-recipe'));
  });
  document.getElementById('cxSRecipeCallout').addEventListener('click', function (e) {
    if (e.target.closest('[data-use-api-fallback]') && activeRecipe) applyApiFallback(activeRecipe);
  });
  mcpAppSel.addEventListener('change', function () {
    loadMcpToolsFor(mcpAppSel.value, '', null, null, false);
  });
  mcpToolSel.addEventListener('change', syncMcpToolDesc);
  document.getElementById('cxSMcpRefresh').addEventListener('click', function () {
    loadMcpToolsFor(mcpAppSel.value, mcpToolSel.value, null, null, true);
  });
  document.getElementById('cxSFile').addEventListener('change', function () {
    var f = this.files && this.files[0];
    document.getElementById('cxSFileName').textContent = f ? f.name + ' (' + Math.max(1, Math.round(f.size / 1024)) + ' KB)' : 'or drop it here';
    if (f) {
      if (!editingSource) sourceKind = 'file';
      if (!document.getElementById('cxSName').value.trim()) {
        document.getElementById('cxSName').value = friendlyFileName(f.name, 'Uploaded CSV');
      }
      syncMode();
    }
  });
  var editingSharedKey = '';
  function urlHostGuess() {
    try { return new URL(document.getElementById('cxSUrl').value.trim()).hostname.toLowerCase(); } catch (e) { return ''; }
  }
  function fillKeyFromOptions(selected) {
    var fromSel = document.getElementById('cxSKeyFrom');
    var usable = savedKeys.filter(function (k) { return k.set; });
    if (selected && selected !== '__new__' && !usable.some(function (k) { return k.name === selected; })) {
      usable.push({ name: selected, sites: [], saved: false });
    }
    var opts = '<option value="">Its own key</option>' +
      usable.map(function (k) { return '<option value="' + esc(k.name) + '">Saved key: ' + esc(k.name) + (k.saved && k.sites.length ? ' (' + esc(k.sites.join(', ')) + ')' : '') + '</option>'; }).join('') +
      (canSaveKeys ? '<option value="__new__">+ New shared key&hellip;</option>' : '');
    fromSel.innerHTML = opts;
    fromSel.value = selected || '';
  }
  function syncAuth() {
    var type = authSel.value;
    var nameIn = document.getElementById('cxSAuthName');
    var keyIn = document.getElementById('cxSKey');
    var fromSel = document.getElementById('cxSKeyFrom');
    var keyBox = document.getElementById('cxSNewKeyBox');
    var newName = document.getElementById('cxSNewKeyName');
    var newVal = document.getElementById('cxSNewKeyVal');
    var newSites = document.getElementById('cxSNewKeySites');
    var newMsg = document.getElementById('cxSNewKeyMsg');
    nameIn.hidden = type !== 'header' && type !== 'query';
    nameIn.placeholder = type === 'query' ? 'Parameter name, e.g. api_key' : 'Header name, e.g. x-api-key';
    var selVal = type === 'none' ? '' : fromSel.value;
    var isNew = selVal === '__new__';
    var borrowed = isNew ? '' : selVal;
    if (borrowed !== editingSharedKey) editingSharedKey = '';
    var saved = savedKeys.filter(function (k) { return k.name === borrowed; })[0];
    fromSel.hidden = type === 'none';
    keyIn.hidden = type === 'none' || isNew || !!borrowed;
    keyIn.placeholder = editingSource && editingSource.ownKey ? 'Saved; type a new one to replace it' : 'Key';
    if (isNew) {
      keyBox.hidden = false;
      newName.disabled = false;
      newVal.placeholder = 'Paste the key or token';
      if (!newSites.value.trim()) newSites.value = urlHostGuess();
    } else if (borrowed && editingSharedKey === borrowed) {
      keyBox.hidden = false;
    } else {
      keyBox.hidden = true;
      newMsg.textContent = '';
    }
    var borrowedActions = canSaveKeys
      ? ' <button type="button" class="cx-link" data-edit-shared-key="' + esc(borrowed) + '">Replace or change sites</button> &middot; <button type="button" class="cx-link danger" data-del-shared-key="' + esc(borrowed) + '">Remove key</button>'
      : '';
    document.getElementById('cxSKeyHint').innerHTML = type === 'none' ? ''
      : isNew ? 'Creates a reusable workspace key pinned to its allowed sites.'
      : borrowed ? 'Uses the saved key ' + esc(borrowed) + (saved && saved.saved ? ', sent only to ' + esc(saved.sites.join(', ')) : '') + '.' + borrowedActions
      : (canSaveKeys ? 'Saved for this source only, never shown again. Choose "+ New shared key" above to reuse a key across sources.' : 'Saving a key needs the console protected by a sign-in (LOOPENGINE_ADMIN_AUTH).');
  }
  function syncEvery() {
    document.getElementById('cxSAt').hidden = everySel.value !== '1d';
  }
  function modeNow() {
    var on = document.querySelector('input[name="cxSMode"]:checked');
    return on ? on.value : 'fields';
  }
  var DEFAULT_TAG = { fields: 'metrics', digest: 'report', records: 'records' };
  function syncMode() {
    var mode = modeNow();
    var file = sourceKind === 'file' || !!(editingSource && editingSource.kind === 'file');
    var mcp = sourceKind === 'mcp';
    document.getElementById('cxSMcpWrap').hidden = !mcp;
    document.getElementById('cxSLookWrap').hidden = mode !== 'digest' || file;
    document.getElementById('cxSRecWrap').hidden = mode !== 'records';
    document.getElementById('cxSRecRowsWrap').hidden = file;
    document.getElementById('cxSFileWrap').hidden = !file;
    document.getElementById('cxSFileK').textContent = editingSource && editingSource.kind === 'file' ? 'Choose a new file to replace it' : 'Choose a CSV file';
    document.getElementById('cxSModeWrap').hidden = file || !!lockedMode;
    document.getElementById('cxSApiAdvWrap').hidden = file || mcp;
    document.getElementById('cxSRecApi').hidden = mode !== 'records' || file || mcp;
    document.getElementById('cxSTestWrap').hidden = file;
    document.getElementById('cxSEveryWrap').hidden = mode === 'records' || file;
    document.getElementById('cxSKeepK').textContent = mode === 'digest' ? 'Check what it sends' : (mode === 'records' ? 'Check the rows' : 'Numbers to keep');
    document.getElementById('cxSFields').hidden = mode !== 'fields' || !testFields.length;
    var sSens = document.getElementById('cxSSens');
    if (!sSens.dataset.manual) sSens.checked = looksSensitiveTitle(document.getElementById('cxSName').value);
    syncPage();
  }
  document.getElementById('cxSSens').addEventListener('change', function () { this.dataset.manual = '1'; });
  document.getElementById('cxSName').addEventListener('input', function () {
    var cb = document.getElementById('cxSSens');
    if (!cb.dataset.manual) cb.checked = looksSensitiveTitle(this.value);
  });
  function syncPage() {
    var t = document.getElementById('cxSPage').value;
    var param = document.getElementById('cxSPageParam');
    document.getElementById('cxSPageParam').hidden = t !== 'page' && t !== 'cursor';
    document.getElementById('cxSPageFrom').hidden = t !== 'cursor';
    document.getElementById('cxSPageMore').hidden = t !== 'cursor' && t !== 'next';
    document.getElementById('cxSPageMore').placeholder = t === 'next' ? 'Next link field (empty: the Link header)' : 'More flag, e.g. has_more';
    param.placeholder = t === 'cursor' ? 'Parameter, e.g. starting_after' : 'Parameter, e.g. page';
  }
  document.getElementById('cxSPage').addEventListener('change', syncPage);
  function pagination() {
    var t = document.getElementById('cxSPage').value;
    var v = function (id) { return document.getElementById(id).value.trim(); };
    if (t === 'page') return { type: 'page', param: v('cxSPageParam') || 'page' };
    if (t === 'next') return v('cxSPageMore') ? { type: 'next', path: v('cxSPageMore') } : { type: 'next' };
    if (t === 'cursor') { var c = { type: 'cursor', param: v('cxSPageParam'), from: v('cxSPageFrom') || 'id' }; if (v('cxSPageMore')) c.more = v('cxSPageMore'); return c; }
    return { type: 'none' };
  }
  document.querySelectorAll('input[name="cxSMode"]').forEach(function (r) { r.addEventListener('change', syncMode); });
  authSel.addEventListener('change', syncAuth);
  document.getElementById('cxSKeyFrom').addEventListener('change', function () {
    editingSharedKey = '';
    if (this.value === '__new__') {
      document.getElementById('cxSNewKeyName').value = '';
      document.getElementById('cxSNewKeyVal').value = '';
      document.getElementById('cxSNewKeySites').value = urlHostGuess();
      document.getElementById('cxSNewKeyMsg').textContent = '';
    }
    syncAuth();
    if (this.value === '__new__') document.getElementById('cxSNewKeyName').focus();
  });
  document.getElementById('cxSNewKeyCancel').addEventListener('click', function () {
    var fromSel = document.getElementById('cxSKeyFrom');
    editingSharedKey = '';
    if (fromSel.value === '__new__') fromSel.value = '';
    document.getElementById('cxSNewKeyMsg').textContent = '';
    syncAuth();
  });
  document.getElementById('cxSNewKeySave').addEventListener('click', function () {
    var btn = this;
    var msg = document.getElementById('cxSNewKeyMsg');
    var nameIn = document.getElementById('cxSNewKeyName');
    var valIn = document.getElementById('cxSNewKeyVal');
    var sitesIn = document.getElementById('cxSNewKeySites');
    var name = (editingSharedKey || nameIn.value).trim();
    var value = valIn.value;
    var sites = sitesIn.value.trim();
    if (!name) { msg.textContent = 'Enter a key name, like STRIPE_KEY.'; return; }
    if (!editingSharedKey && !value) { msg.textContent = 'Paste the key value.'; return; }
    var body = { sites: sites };
    if (value) body.value = value;
    btn.disabled = true;
    msg.textContent = 'Saving…';
    api('PUT', '/config/keys/' + encodeURIComponent(name), body).then(function (data) {
      var savedName = (data && data.key && data.key.name) || name;
      return loadSavedKeys().then(function () {
        editingSharedKey = '';
        valIn.value = '';
        msg.textContent = '';
        fillKeyFromOptions(savedName);
        syncAuth();
      });
    }).catch(function (err) {
      msg.textContent = err.message;
    }).then(function () { btn.disabled = false; });
  });
  document.getElementById('cxSKeyHint').addEventListener('click', function (e) {
    var editBtn = e.target.closest('[data-edit-shared-key]');
    if (editBtn) {
      var kname = editBtn.getAttribute('data-edit-shared-key');
      var found = savedKeys.filter(function (k) { return k.name === kname; })[0];
      editingSharedKey = kname;
      var nameIn = document.getElementById('cxSNewKeyName');
      nameIn.value = kname;
      nameIn.disabled = true;
      var valIn = document.getElementById('cxSNewKeyVal');
      valIn.value = '';
      valIn.placeholder = found && found.set ? 'Saved; paste a new value to replace it (optional)' : 'Paste the key or token';
      document.getElementById('cxSNewKeySites').value = (found && found.sites ? found.sites.join(', ') : '') || urlHostGuess();
      document.getElementById('cxSNewKeyMsg').textContent = '';
      syncAuth();
      document.getElementById('cxSNewKeySites').focus();
      return;
    }
    var delBtn = e.target.closest('[data-del-shared-key]');
    if (delBtn) {
      var dname = delBtn.getAttribute('data-del-shared-key');
      if (!confirm('Remove shared key ' + dname + '? Any source using it will stop working until updated.')) return;
      api('DELETE', '/config/keys/' + encodeURIComponent(dname)).then(function () {
        editingSharedKey = '';
        return loadSavedKeys();
      }).then(function () {
        fillKeyFromOptions('');
        syncAuth();
      }).catch(function (err) {
        formError('cxSourceFoot', err.message);
      });
    }
  });
  everySel.addEventListener('change', syncEvery);
  function fieldsHtml() {
    if (!testFields.length) return '';
    return testFields.map(function (f, i) {
      var on = !!picked[f.path];
      var label = on ? picked[f.path] : (f.path.split('.').pop() || 'value');
      return '<label class="cx-pick"><input type="checkbox" data-pick="' + i + '"' + (on ? ' checked' : '') + '><code>' + esc(f.path || '(the whole answer)') + '</code><span class="sample">' + esc(f.sample) + '</span><input type="text" data-label="' + i + '" value="' + esc(label) + '" aria-label="Name in the note"></label>';
    }).join('');
  }
  function showFields() {
    var box = document.getElementById('cxSFields');
    box.innerHTML = fieldsHtml();
    box.hidden = !testFields.length || modeNow() !== 'fields';
  }
  document.getElementById('cxSFields').addEventListener('change', function (e) {
    var i = e.target.getAttribute('data-pick');
    var j = e.target.getAttribute('data-label');
    if (i !== null) {
      var f = testFields[Number(i)];
      if (e.target.checked) picked[f.path] = e.target.parentNode.querySelector('[data-label]').value || f.path;
      else delete picked[f.path];
    } else if (j !== null) {
      var g = testFields[Number(j)];
      if (picked[g.path] !== undefined) picked[g.path] = e.target.value;
    }
  });
  function parseMcpArgs() {
    var raw = document.getElementById('cxSMcpArgs').value.trim();
    if (!raw) return undefined;
    var parsed;
    try { parsed = JSON.parse(raw); } catch (err) { throw new Error('Tool arguments must be valid JSON.'); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Tool arguments must be a JSON object, e.g. {"limit": 50}.');
    return parsed;
  }
  function sourceBody() {
    var type = authSel.value;
    var mode = modeNow();
    var body = {
      name: document.getElementById('cxSName').value,
      every: everySel.value,
      noteKind: (editingSource && editingSource.noteKind) || DEFAULT_TAG[mode],
      sensitive: document.getElementById('cxSSens').checked,
      about: (editingSource && editingSource.about) || [],
      area: document.getElementById('cxSArea').value || null,
      mode: mode
    };
    if (sourceKind === 'mcp') {
      body.kind = 'mcp';
      body.mcp = { appName: mcpAppSel.value, tool: mcpToolSel.value };
      var args = parseMcpArgs();
      if (args) body.mcp.args = args;
    } else {
      body.kind = sourceKind === 'file' ? 'file' : 'api';
      body.url = document.getElementById('cxSUrl').value.trim();
      body.auth = type === 'header' || type === 'query' ? { type: type, name: document.getElementById('cxSAuthName').value.trim() } : { type: type };
      var keyFrom = document.getElementById('cxSKeyFrom').value;
      var key = document.getElementById('cxSKey').value;
      if (type !== 'none' && keyFrom === '__new__') throw new Error('Click "Save shared key" first, or choose "Its own key".');
      if (type !== 'none' && keyFrom) body.auth.keyFrom = keyFrom;
      else if (type !== 'none' && key) body.key = key;
    }
    if (body.mode === 'digest') body.lookFor = document.getElementById('cxSLook').value.trim();
    else if (body.mode === 'records') {
      body.rowsPath = document.getElementById('cxSRows').value.trim();
      if (sourceKind === 'api') body.pagination = pagination();
      var cols = tagsOf(document.getElementById('cxSCols').value);
      body.columns = cols.length ? cols : null;
    }
    else body.fields = Object.keys(picked).map(function (p) { return { path: p, label: picked[p] }; });
    if (everySel.value === '1d') body.at = document.getElementById('cxSAt').value || '08:00';
    return body;
  }
  function openSource(s, newMode) {
    editingSource = s || null;
    activeRecipe = null;
    picked = {};
    testFields = [];
    sourceKind = s ? (s.kind || 'api') : 'api';
    lockedMode = s ? '' : (newMode || '');
    renderSourcePicker();
    markPickerSelection('', '');
    document.getElementById('cxSRecipeCallout').hidden = true;
    document.getElementById('cxSRecipeCallout').innerHTML = '';
    document.getElementById('cxSRecipeHint').textContent = '';
    document.getElementById('cxSAdv').open = !!(s && s.area);
    sourceStep(s ? 'setup' : 'pick');
    document.getElementById('cxSName').value = s ? s.name : '';
    document.getElementById('cxSUrl').value = s ? s.url : '';
    authSel.value = s ? s.auth.type : 'none';
    editingSharedKey = '';
    var current = s && s.auth.keyFrom && !s.ownKey ? s.auth.keyFrom : '';
    fillKeyFromOptions(current);
    document.getElementById('cxSNewKeyName').value = '';
    document.getElementById('cxSNewKeyVal').value = '';
    document.getElementById('cxSNewKeySites').value = '';
    document.getElementById('cxSNewKeyMsg').textContent = '';
    document.getElementById('cxSAuthName').value = s && s.auth.name ? s.auth.name : '';
    document.getElementById('cxSKey').value = '';
    everySel.value = s ? s.every : '1d';
    document.getElementById('cxSAt').value = s && s.at ? s.at : '08:00';
    var sSens = document.getElementById('cxSSens');
    sSens.checked = s ? isItemSensitive(s, s.noteKind) : false;
    sSens.dataset.manual = s ? '1' : '';
    document.getElementById('cxSArea').innerHTML = areaOptions(s ? s.area : '');
    document.getElementById('cxSourceFoot').textContent = '';
    var mode = s ? (s.mode === 'digest' || s.mode === 'records' ? s.mode : 'fields') : (newMode || 'fields');
    document.querySelectorAll('input[name="cxSMode"]').forEach(function (r) { r.checked = r.value === mode; });
    document.getElementById('cxSLook').value = s && s.lookFor ? s.lookFor : '';
    var pg = (s && s.pagination) || { type: 'none' };
    document.getElementById('cxSRows').value = s && s.rowsPath ? s.rowsPath : '';
    document.getElementById('cxSPage').value = pg.type;
    document.getElementById('cxSPageParam').value = pg.param || '';
    document.getElementById('cxSPageFrom').value = pg.from || '';
    document.getElementById('cxSPageMore').value = pg.more || pg.path || '';
    document.getElementById('cxSCols').value = s && s.columns ? s.columns.join(', ') : '';
    document.getElementById('cxSFile').value = '';
    document.getElementById('cxSFileName').textContent = 'or drop it here';
    fillMcpAppSelect(s && s.mcp ? s.mcp.appName : '');
    document.getElementById('cxSMcpArgs').value = s && s.mcp && s.mcp.args ? JSON.stringify(s.mcp.args, null, 2) : '';
    document.getElementById('cxSMcpArgsAdv').open = !!(s && s.mcp && s.mcp.args);
    if (s && s.kind === 'mcp' && s.mcp) {
      loadMcpToolsFor(s.mcp.appName, s.mcp.tool, null, null, false);
    }
    var out = document.getElementById('cxSTestOut');
    out.className = 'cx-test hint';
    if (s && s.mode === 'records') {
      out.textContent = 'Press Test to check the rows it finds.';
    } else if (s && s.mode === 'digest') {
      out.textContent = 'Press Test to see what it sends.';
    } else if (s) {
      s.fields.forEach(function (f) { picked[f.path] = f.label; });
      testFields = s.fields.map(function (f) { return { path: f.path, sample: 'run Test to see its value', type: '' }; });
      out.textContent = 'Keeping: ' + s.fields.map(function (f) { return f.label; }).join(', ') + '. Press Test to change them.';
    } else {
      out.textContent = 'Press Test, then tick the numbers to keep.';
    }
    showFields();
    syncAuth();
    syncEvery();
    syncMode();
    show(dlg);
  }
  document.getElementById('cxSTest').addEventListener('click', function () {
    var out = document.getElementById('cxSTestOut');
    var body;
    try { body = sourceBody(); } catch (err) { out.className = 'cx-test bad'; out.textContent = err.message; return; }
    var probe = body.kind === 'mcp'
      ? { kind: 'mcp', mcp: body.mcp, mode: body.mode }
      : { kind: 'api', url: body.url, auth: body.auth, mode: body.mode };
    if (body.mode === 'records' && body.rowsPath) probe.rowsPath = body.rowsPath;
    if (body.key) probe.key = body.key;
    if (editingSource) probe.id = editingSource.id;
    out.className = 'cx-test hint';
    out.textContent = 'Fetching…';
    api('POST', '/context/sources/test', probe).then(function (r) {
      if (!r.ok) { out.className = 'cx-test bad'; out.textContent = (r.status ? 'It answered ' + r.status + ': ' : '') + r.error; testFields = []; showFields(); return; }
      out.className = 'cx-test ok';
      if (modeNow() === 'records') {
        var rec = r.records || { rows: 0, fields: [] };
        if (rec.error || !rec.rows) { out.className = 'cx-test bad'; out.textContent = 'It answered, but ' + (rec.error || 'the list there is empty') + '.'; return; }
        if (!document.getElementById('cxSRows').value.trim()) document.getElementById('cxSRows').value = rec.rowsPath;
        out.textContent = 'It works: ' + rec.rows + ' rows' + (rec.rowsPath ? ' at ' + rec.rowsPath : '') + '. Fields: ' + rec.fields.slice(0, 12).map(function (f) { return f.field; }).join(', ') + (rec.fields.length > 12 ? '…' : '') + '.';
        return;
      }
      if (r.textPreview && !r.fields.length) {
        if (modeNow() === 'digest') {
          out.textContent = 'It works (' + r.day + '): "' + r.textPreview.slice(0, 120) + (r.textPreview.length > 120 ? '…' : '') + '"';
        } else {
          out.className = 'cx-test bad';
          out.textContent = 'It sends text, not numbers: choose A daily summary above.';
        }
        testFields = [];
        showFields();
        return;
      }
      out.textContent = modeNow() === 'digest'
        ? 'It works (' + r.day + '): ' + r.fields.length + ' fields. A model reads them each run.'
        : 'It works (' + r.day + '). Tick the numbers to keep, and name them.';
      var known = {};
      r.fields.forEach(function (f) { known[f.path] = true; });
      Object.keys(picked).forEach(function (p) { if (!known[p]) delete picked[p]; });
      testFields = r.fields;
      showFields();
    }).catch(function (err) { out.className = 'cx-test bad'; out.textContent = err.message; });
  });
  document.getElementById('cxSourceForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var foot = document.getElementById('cxSourceFoot');
    foot.textContent = '';
    var body;
    try { body = sourceBody(); } catch (err) { formError('cxSourceFoot', err.message); return; }
    var fileIn = document.getElementById('cxSFile');
    var file = body.mode === 'records' && sourceKind !== 'mcp' && fileIn.files && fileIn.files[0];
    var save;
    if (file) {
      if (file.size > 5000000) { formError('cxSourceFoot', 'The file is over 5 MB.'); return; }
      save = file.text().then(function (csv) {
        if (editingSource && editingSource.kind === 'file') {
          return api('POST', '/context/sources/' + editingSource.id + '/upload', { csv: csv }).then(function () { return api('PUT', '/context/sources/' + editingSource.id, { name: body.name, noteKind: body.noteKind, sensitive: body.sensitive, columns: body.columns, about: body.about }); });
        }
        return api('POST', '/context/sources/upload', { name: body.name, csv: csv, noteKind: body.noteKind, sensitive: body.sensitive, columns: body.columns || undefined });
      });
    } else if (editingSource && editingSource.kind === 'file') {
      save = api('PUT', '/context/sources/' + editingSource.id, { name: body.name, noteKind: body.noteKind, sensitive: body.sensitive, columns: body.columns, about: body.about });
    } else {
      save = editingSource ? api('PUT', '/context/sources/' + editingSource.id, body) : api('POST', '/context/sources', body);
    }
    save.then(function (r) {
      dlg.close();
      var target = body.mode === 'digest' ? 'memory' : 'data';
      var anchor = body.mode === 'digest' ? 'cx-sec-notes' : (body.mode === 'records' ? 'cx-sec-records' : 'cx-sec-metrics');
      if (file && r && r.source) {
        banner = { kind: 'csv', title: 'Uploaded ' + r.source.name, detail: fmt(r.source.rows || 0) + ' rows saved as live Records.', sourceId: r.source.id };
      }
      return reload().then(function () { goTo(target, anchor); return r; });
    }).catch(function (err) { formError('cxSourceFoot', err.message); });
  });

  // ---- Context Builder ----
  var panel = document.getElementById('cxBuilder');
  var chat = document.getElementById('cxChat');
  var say = document.getElementById('cxSay');
  function lineHtml(m) {
    if (m.role === 'user') return '<div class="cx-msg user">' + esc(m.text) + '</div>';
    var review = m.proposed && m.proposed.length ? '<button type="button" class="cx-review" data-review="overview">Review ' + m.proposed.length + (m.proposed.length === 1 ? ' proposal' : ' proposals') + '</button>' : '';
    var cards = (m.keyRequests || []).map(keyCardHtml).join('');
    return '<div class="cx-msg assistant">' + renderMarkdownPreview(m.text) + review + cards + '</div>';
  }
  // A key Context Builder asked for: saved straight to workspace secrets, never through the chat.
  function keyCardHtml(k) {
    var saved = savedKeys.filter(function (x) { return x.name === k.name && x.set; })[0];
    if (saved) return '<div class="cx-keycard"><b>' + esc(k.name) + '</b> is saved.</div>';
    return '<div class="cx-keycard" data-keycard="' + esc(k.name) + '"><b>Add the key ' + esc(k.name) + '</b><p>' + esc(k.why) + '</p>' + (k.howToGet ? '<p class="hint">' + esc(k.howToGet) + '</p>' : '') +
      '<input type="password" autocomplete="off" data-key-value placeholder="Paste the key here, not in the chat" aria-label="Key">' +
      '<input data-key-sites value="' + esc(k.sites.join(', ')) + '" aria-label="May be sent to">' +
      '<div class="cx-row"><button type="button" class="primary" data-key-save="' + esc(k.name) + '">Save key</button><span class="hint" data-key-msg>Only sent to ' + esc(k.sites.join(', ')) + '. Saved securely and reusable across sources.</span></div></div>';
  }
  function renderChat(waiting) {
    var html = builder.display.map(lineHtml).join('');
    if (waiting) html += '<div class="cx-msg user">' + esc(waiting) + '</div><div class="cx-msg assistant wait">Looking at your workspace and testing what I can&hellip; this can take a minute.</div>';
    if (!builder.ready) html += '<div class="cx-msg assistant wait">No model is ready yet: add any provider API key under Models (or set a model on an agent).</div>';
    chat.innerHTML = html;
    chat.scrollTop = chat.scrollHeight;
    document.getElementById('cxSend').disabled = builderBusy || !builder.ready;
  }
  function loadBuilder() {
    return fetch('/context/builder?space=' + encodeURIComponent(activeSpace())).then(function (r) {
      if (r.status === 404) { builder.enabled = false; return; }
      return r.json().then(function (data) { builder = { enabled: true, ready: !!data.ready, display: data.display || [] }; });
    }).catch(function () { builder.enabled = false; }).then(render);
  }
  function openBuilder() {
    renderChat();
    panel.show();
    say.focus();
  }
  document.getElementById('cxBuild').addEventListener('click', function () { if (panel.open) panel.close(); else openBuilder(); });
  document.getElementById('cxBuilderClose').addEventListener('click', function () { panel.close(); });
  document.getElementById('cxBuilderReset').addEventListener('click', function () {
    if (builderBusy) return;
    api('DELETE', '/context/builder?space=' + encodeURIComponent(activeSpace())).then(function (data) { builder.display = data.display || []; builder.ready = !!data.ready; renderChat(); });
  });
  chat.addEventListener('click', function (e) {
    var saveBtn = e.target.closest('[data-key-save]');
    if (saveBtn) {
      var card = saveBtn.closest('[data-keycard]');
      var name = saveBtn.getAttribute('data-key-save');
      var value = card.querySelector('[data-key-value]').value;
      var sites = card.querySelector('[data-key-sites]').value;
      var msg = card.querySelector('[data-key-msg]');
      if (!value) { msg.textContent = 'Paste the key first.'; return; }
      saveBtn.disabled = true;
      api('PUT', '/config/keys/' + encodeURIComponent(name), { value: value, sites: sites }).then(function () {
        return loadSavedKeys();
      }).then(function () {
        renderChat();
        sendToBuilder('(I added the key ' + name + ' for ' + sites + '. Go on.)');
      }).catch(function (err) { saveBtn.disabled = false; msg.textContent = err.message; });
      return;
    }
    var rv = e.target.closest('[data-review]');
    if (!rv) return;
    reload().then(function () { goTo(rv.getAttribute('data-review') || 'overview'); });
  });
  say.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); document.getElementById('cxCompose').requestSubmit(); }
  });
  function sendToBuilder(text) {
    if (!text || builderBusy) return;
    builderBusy = true;
    say.value = '';
    renderChat(text);
    api('POST', '/context/builder/messages', { text: text }).then(function (data) {
      builder.display = data.display || [];
      var last = builder.display[builder.display.length - 1];
      if (last && last.proposed && last.proposed.length) reload();
    }).catch(function (err) {
      say.value = text;
      builder.display = builder.display.concat([{ role: 'assistant', text: 'That did not work: ' + err.message }]);
    }).then(function () { builderBusy = false; renderChat(); });
  }
  document.getElementById('cxCompose').addEventListener('submit', function (e) {
    e.preventDefault();
    sendToBuilder(say.value.trim());
  });

  updateSpacePill();
  if (window.leShell && window.leShell.spacesReady) window.leShell.spacesReady.then(function () { updateSpacePill(); render(); });
  document.addEventListener('le-space-change', function () {
    updateSpacePill();
    banner = null;
    viewingDoc = '';
    reload();
    loadBuilder().then(function () { if (panel.open) renderChat(); });
  });

  render();
  reload();
  loadBuilder().then(function () { if (builder.enabled && params.get('builder') === '1') openBuilder(); });
})();
</script>
</body>
</html>
`
