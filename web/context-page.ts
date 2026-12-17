// The console's Context page (/context): what the workspace's agents know.
// A workspace may be a whole business, a team, or one person's work. Four
// human-first tabs over the context stores in core/context/:
//
// - Overview: what needs a person right now (Hero Context Builder when
//   starting out, every draft to approve with 1-click Approve all, off-track
//   targets, deadlines due, what checks found) and area coverage.
// - Goals & People: what this work is (Profile), who owns what (People),
//   numeric Targets, and Plans (projects, deadlines, commitments, decisions).
// - Live Data: Metrics (charts, forecasts, delete, sources), Records (live
//   API rows or uploaded CSVs) and Checks (cost/leak rules over records).
// - Memory & Docs: Library documents (contracts/policies + Find dates) and
//   Notes (dated facts, digests, run logs, server-backed search).
//
// Drop any .csv (becomes live Records ready for cost checks) or .txt/.md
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
  .cx-dlg-head button { height: 34px; padding: 0 14px; border-radius: 9px; font-size: 13px; }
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
  .cx-foot { padding: 12px 22px; font-size: 13px; color: var(--bad); min-height: 20px; }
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
  .cx-profile { display: grid; gap: 8px; padding: 16px 18px; border-radius: 14px; border: 1px solid var(--line); }
  .cx-profile h3 { margin: 0; font-size: 14px; }
  .cx-profile p { margin: 0; font-size: 14px; line-height: 1.5; white-space: pre-wrap; }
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
  .cx-cover-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; align-items: start; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; font-size: 14px; }
  .cx-cover-row .gaps { grid-column: 1 / -1; font-size: 12.5px; color: var(--ink-muted); }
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
  .cx-hero h2 { margin: 0; font-size: 18px; font-weight: 600; }
  .cx-hero p { margin: 0; font-size: 13.5px; color: var(--ink-muted); max-width: 680px; }
  .cx-hero-form { display: flex; gap: 8px; flex-wrap: wrap; align-items: stretch; }
  .cx-hero-form input { flex: 1 1 280px; height: 40px; padding: 0 12px; border-radius: 10px; font-size: 14px; }
  .cx-hero-form button { height: 40px; padding: 0 16px; border-radius: 10px; font-size: 13.5px; font-weight: 600; }
  .cx-hero-quick { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 13px; color: var(--ink-muted); }
  .cx-hero-quick button { height: 30px; padding: 0 12px; border-radius: 8px; font-size: 12.5px; }
  .cx-banner { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 12px 16px; border-radius: 12px; border: 1px solid color-mix(in srgb, var(--accent) 28%, var(--line)); background: color-mix(in srgb, var(--accent) 9%, var(--bg)); font-size: 13.5px; }
  .cx-banner b { font-weight: 600; }
  .cx-banner .cx-banner-act { margin-left: auto; display: flex; gap: 8px; align-items: center; }
  .cx-subnav { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .cx-subnav button { height: 28px; padding: 0 11px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); color: var(--ink-muted); font-size: 12.5px; cursor: pointer; }
  .cx-subnav button:hover { color: var(--ink); background: var(--surface); }
  .cx-block { display: grid; gap: 12px; padding-top: 6px; }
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
  .cx-oversight { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .cx-os-card { display: grid; gap: 8px; padding: 15px 17px; border-radius: 14px; border: 1px solid var(--line); background: var(--bg); align-content: start; }
  .cx-os-card-head { display: flex; align-items: center; gap: 8px; justify-content: space-between; }
  .cx-os-card-head h4 { margin: 0; font-size: 14.5px; font-weight: 600; }
  .cx-os-sub { margin: 0; font-size: 12.5px; color: var(--ink-muted); line-height: 1.4; }
  .cx-os-sum { margin: 0; font-size: 13px; color: var(--ink); line-height: 1.4; }
  .cx-os-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 2px; }
  .cx-os-actions button, .cx-btn-link { height: 30px; padding: 0 12px; border-radius: 8px; font-size: 12.5px; display: inline-flex; align-items: center; text-decoration: none; }
  .cx-btn-link { border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-weight: 500; }
  .cx-btn-link:hover { background: var(--surface); border-color: var(--accent); }
  .cx-os-out { display: grid; gap: 10px; padding: 16px 18px; border-radius: 14px; border: 1px solid color-mix(in srgb, var(--accent) 26%, var(--line)); background: color-mix(in srgb, var(--accent) 4%, var(--bg)); }
  .cx-os-out-body { font-size: 13.5px; line-height: 1.55; }
  .cx-os-out-body h3, .cx-os-out-body h4 { margin: 8px 0 4px; font-size: 14px; }
  .cx-os-out-body p { margin: 0 0 8px; }
  .cx-os-out-body ul { margin: 4px 0 8px; padding-left: 20px; }
  .cx-sug-list { display: grid; gap: 8px; }
  .cx-sug { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--line); background: var(--bg); }
  .cx-sug > div { flex: 1 1 260px; font-size: 13px; }
  .cx-access-list { display: grid; gap: 8px; }
  .cx-access-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 11px 14px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg); }
  .cx-access-info { flex: 1 1 220px; min-width: 0; }
  .cx-access-info b { font-size: 14px; }
  .cx-tiers { display: inline-flex; border: 1px solid var(--line); border-radius: 9px; overflow: hidden; }
  .cx-tiers button { height: 28px; padding: 0 10px; border: 0; border-radius: 0; background: var(--bg); color: var(--ink-muted); font-size: 12px; font-weight: 500; cursor: pointer; }
  .cx-tiers button + button { border-left: 1px solid var(--line); }
  .cx-tiers button[aria-pressed="true"] { background: color-mix(in srgb, var(--accent) 16%, var(--bg)); color: var(--ink); font-weight: 700; }
  @media (max-width: 760px) { .cx-cover-row { grid-template-columns: minmax(0, 1fr); } .cx-oversight, .cx-targets, .cx-sources, .cx-modes { grid-template-columns: minmax(0, 1fr); } .cx-pick { grid-template-columns: 20px minmax(0, 1fr); } .cx-pick .sample, .cx-pick input[type="text"] { grid-column: 2; } }
</style>
</head>
<body data-le-page="context">
<div class="le-app">
${consoleSidebarHtml}
<main class="le-main">
  <header class="le-topbar">
    <button type="button" class="le-menu-btn" data-le-menu aria-label="Open navigation">&#9776;</button>
    <h1 class="le-topbar-title">Context</h1>
    <span class="le-seg" role="tablist" aria-label="View">
      <button type="button" role="tab" data-view="overview" aria-selected="true">Overview<span class="cx-tab-badge" id="cxDraftBadge" hidden></span></button>
      <button type="button" role="tab" data-view="goals" aria-selected="false">Goals &amp; People</button>
      <button type="button" role="tab" data-view="data" aria-selected="false">Live Data</button>
      <button type="button" role="tab" data-view="memory" aria-selected="false">Memory &amp; Docs</button>
    </span>
    <span class="le-topbar-gap"></span>
    <label class="le-search" id="cxSearchWrap" hidden><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input type="search" id="cxSearch" placeholder="Search notes" aria-label="Search notes"></label>
    <button type="button" id="cxBuild" hidden>Context Builder</button>
    <div class="cx-add-wrap">
      <button type="button" class="le-btn-dark" id="cxAdd" aria-haspopup="menu" aria-expanded="false">+ Add</button>
      <div class="cx-add-menu" id="cxAddMenu" role="menu" hidden>
        <button type="button" role="menuitem" data-quick-add="teach"><b>Teach a fact</b><small>Short dated note agents search</small></button>
        <button type="button" role="menuitem" data-quick-add="source"><b>Connect an app or API</b><small>Pick a recipe or custom JSON feed</small></button>
        <button type="button" role="menuitem" data-quick-add="file"><b>Upload CSV or document</b><small>CSV &rarr; Records &middot; .txt / .md &rarr; Library</small></button>
        <button type="button" role="menuitem" data-quick-add="doc"><b>Paste a document</b><small>Contract, policy or price list</small></button>
        <button type="button" role="menuitem" data-quick-add="plan"><b>Add target or plan</b><small>Goal, deadline, commitment or decision</small></button>
        <button type="button" role="menuitem" data-quick-add="person"><b>Add a person</b><small>Role, owned areas and what they approve</small></button>
      </div>
    </div>
    <input type="file" id="cxQuickFile" accept=".csv,.txt,.md,text/csv,text/plain,text/markdown" hidden>
  </header>
  <div class="le-scroll"><div class="le-page">
    <div class="cx" id="cxPage"><p class="hint">Loading&hellip;</p></div>
  </div></div>
</main>
</div>
<div class="cx-drop" id="cxDropOverlay" hidden>
  <div class="cx-drop-box">
    <strong>Drop file to add to Context</strong>
    <span><code>.csv</code> becomes live queryable Records (ready for cost checks) &middot; <code>.txt</code> / <code>.md</code> goes into Library (ready for Find dates).</span>
  </div>
</div>

<dialog class="cx-dialog" id="cxTeach" aria-labelledby="cxTeachTitle">
  <form method="dialog" class="cx-form" id="cxTeachForm" novalidate>
    <div class="cx-dlg-head"><h2 id="cxTeachTitle">Teach your agents</h2><button type="button" data-close>Cancel</button><button type="submit" class="primary">Save</button></div>
    <div class="cx-dlg-body">
      <div class="cx-field"><label for="cxTText">What should they know?</label><textarea id="cxTText" maxlength="1000" placeholder="e.g. Our return window is 30 days. Refunds over $200 need my OK."></textarea><p class="hint">One fact, decision or thing to keep in mind. Every agent can find it.</p></div>
      <div class="cx-field"><label for="cxTKind">Tag</label><input id="cxTKind" list="cxKinds" value="fact" maxlength="40"><datalist id="cxKinds"><option value="fact"><option value="decision"><option value="report"><option value="posted"><option value="release"><option value="feedback"><option value="customers"><option value="product"></datalist><p class="hint">One short word agents filter by: fact, decision, report, release, feedback&hellip;</p></div>
      <div class="cx-field"><label for="cxTTags">About <span class="hint">(optional)</span></label><input id="cxTTags" placeholder="e.g. campaign:spring-sale, refunds"><p class="hint">Tags, separated by commas, so it can be found with related notes.</p></div>
      <div class="cx-field"><div class="cx-row"><label for="cxTDate" class="cx-field-k">Day</label><input type="date" id="cxTDate"><label for="cxTLink" class="cx-field-k">Link <span class="hint">(optional)</span></label><input id="cxTLink" placeholder="https://&hellip;"></div></div>
    </div>
    <div class="cx-foot" id="cxTeachFoot"></div>
  </form>
</dialog>

<dialog class="cx-dialog" id="cxSource" aria-labelledby="cxSourceTitle">
  <form method="dialog" class="cx-form" id="cxSourceForm" novalidate>
    <div class="cx-dlg-head"><h2 id="cxSourceTitle">Connect an app or source</h2><button type="button" data-close>Cancel</button><button type="submit" class="primary" id="cxSSave">Save</button></div>
    <div class="cx-dlg-body">
      <div class="cx-field" id="cxSRecipesWrap">
        <span class="cx-field-k">Your connected Apps (MCP)</span>
        <div class="cx-recipes" id="cxSMcpApps"></div>
        <p class="hint" id="cxSMcpAppsHint">Reuse 1-click OAuth apps from <a href="/config?section=apps">Apps &amp; Abilities</a> — read-only, no extra API keys.</p>
        <span class="cx-field-k" style="margin-top:6px">Popular recipes &amp; files</span>
        <div class="cx-recipes" id="cxSRecipes"></div>
        <div class="cx-callout" id="cxSRecipeCallout" hidden></div>
        <p class="hint" id="cxSRecipeHint">Pick a connected app or recipe above, upload a CSV, or open Advanced below for any custom JSON API.</p>
      </div>
      <div class="cx-field" id="cxSMcpWrap" hidden>
        <div class="cx-row"><label for="cxSMcpApp" class="cx-field-k">Connected app</label><select id="cxSMcpApp"></select><button type="button" id="cxSMcpRefresh">Refresh tools</button></div>
        <div class="cx-row"><label for="cxSMcpTool" class="cx-field-k">Read-only tool</label><select id="cxSMcpTool"></select></div>
        <p class="hint" id="cxSMcpToolDesc">Only read-only MCP tools are shown; Context sources never write or delete data.</p>
        <details class="cx-adv" id="cxSMcpArgsAdv"><summary>Tool arguments (optional JSON)</summary><div class="cx-adv-body"><textarea id="cxSMcpArgs" maxlength="4000" placeholder="{&quot;limit&quot;: 50}"></textarea><p class="hint">Supports {today}, {yesterday}, {from_date}, {to_date}, {from_unix} and {to_unix}.</p></div></details>
      </div>
      <div class="cx-field"><label for="cxSName">Name</label><input id="cxSName" maxlength="60" placeholder="e.g. Stripe charges, Linear issues"></div>
      <div class="cx-field" id="cxSModeWrap"><span class="cx-field-k">What it brings in</span>
        <div class="cx-modes" role="radiogroup" aria-label="What it brings in">
          <label class="cx-mode"><input type="radio" name="cxSMode" value="fields" checked><span>Metrics</span><small>The numbers you pick, kept day by day. Exact, no model.</small></label>
          <label class="cx-mode"><input type="radio" name="cxSMode" value="digest"><span>Notes</span><small>A model reads the answer and writes what stands out, as a note. One model call a run.</small></label>
          <label class="cx-mode"><input type="radio" name="cxSMode" value="records"><span>Records</span><small>An app&rsquo;s rows (payments, seats, tickets). Agents read them live; nothing is kept.</small></label>
        </div></div>
      <div class="cx-field" id="cxSLookWrap" hidden><label for="cxSLook">What to look for</label><textarea id="cxSLook" maxlength="1000" placeholder="e.g. Which issues are overdue or blocked? Anything unusual against last week?"></textarea><p class="hint">The questions each day&rsquo;s note answers. It compares with its earlier notes.</p></div>
      <div class="cx-field" id="cxSRecWrap" hidden><span class="cx-field-k">Rows &amp; CSV</span>
        <div class="cx-row" id="cxSRecRowsWrap"><input id="cxSRows" placeholder="Where the list is, e.g. data (Test auto-detects)" aria-label="Where the rows are"><input id="cxSCols" placeholder="Only these fields for agents (optional), e.g. date, vendor, amount"></div>
        <div class="cx-row" id="cxSFileWrap"><label for="cxSFile" class="cx-field-k" id="cxSFileK">Or upload a CSV</label><input type="file" id="cxSFile" accept=".csv,text/csv"></div>
        <p class="hint" id="cxSFileHint">An upload is kept in the workspace, as it&rsquo;s the only copy (up to 5 MB). Rows from an app or API never are.</p></div>
      <div class="cx-field" id="cxSTestWrap"><div class="cx-row"><span class="cx-field-k" id="cxSKeepK">What to keep</span><span class="le-topbar-gap"></span><button type="button" id="cxSTest">Test</button></div>
        <p class="cx-test hint" id="cxSTestOut">Test fetches it once, then you tick the fields to keep.</p>
        <div class="cx-fields" id="cxSFields" hidden></div></div>
      <div class="cx-field" id="cxSEveryWrap"><span class="cx-field-k">How often</span>
        <div class="cx-row"><select id="cxSEvery" aria-label="How often"><option value="1d">Daily</option><option value="12h">Every 12 hours</option><option value="6h">Every 6 hours</option><option value="1h">Every hour</option></select><input type="time" id="cxSAt" value="08:00" aria-label="At"></div>
        <p class="hint" id="cxSZone">One note a day: a later run the same day updates it.</p></div>
      <div class="cx-field" id="cxSApiAdvWrap"><details class="cx-adv" id="cxSApiAdv"><summary>Advanced: Custom JSON API (HTTP GET)</summary><div class="cx-adv-body">
        <div class="cx-field" id="cxSUrlWrap"><label for="cxSUrl">Address</label><input id="cxSUrl" placeholder="https://api.example.com/stats?day={yesterday}">
          <p class="hint" id="cxSUrlHint">A JSON GET address. Placeholders: {yesterday}, {today}, {yesterday_start_ms}, {yesterday_end_ms}; for Records: {from_date}, {to_date}, {from_unix}, {to_unix}.</p></div>
        <div class="cx-field" id="cxSKeyWrap"><span class="cx-field-k">Key</span>
          <div class="cx-row"><select id="cxSKeyFrom" aria-label="Which key"><option value="">Its own key</option></select></div>
          <div class="cx-row"><select id="cxSAuth" aria-label="How the key is sent"><option value="none">No key</option><option value="bearer">Bearer token</option><option value="header">In a header</option><option value="query">In the address</option></select><input id="cxSAuthName" placeholder="Header name, e.g. x-api-key" hidden><input id="cxSKey" type="password" autocomplete="off" placeholder="Key" hidden></div>
          <p class="hint" id="cxSKeyHint">Saved as a workspace setting, never shown again.</p></div>
        <div class="cx-field" id="cxSRecApi" hidden><span class="cx-field-k">API pagination</span>
          <div class="cx-row"><select id="cxSPage" aria-label="Pages"><option value="none">One page</option><option value="page">Numbered pages (?page=1, 2…)</option><option value="next">A next-page link</option><option value="cursor">A cursor (after the last row)</option></select><input id="cxSPageParam" placeholder="Parameter, e.g. page or starting_after" hidden><input id="cxSPageFrom" placeholder="Cursor from, e.g. id" hidden><input id="cxSPageMore" placeholder="More flag or next link field, e.g. has_more" hidden></div></div>
      </div></details></div>
      <div class="cx-field"><details class="cx-adv" id="cxSAdv"><summary>Advanced: Area, visibility &amp; labels</summary><div class="cx-adv-body"><div class="cx-row"><label for="cxSArea" class="cx-field-k">Area</label><select id="cxSArea" data-area-select></select><label for="cxSVis" class="cx-field-k">Visibility</label><select id="cxSVis"><option value="shared">Shared (all agents)</option><option value="internal" selected>Internal (team &amp; ops agents)</option><option value="sensitive">Sensitive (full-access agents only)</option></select></div><div class="cx-row"><label for="cxSKind" class="cx-field-k">Tag</label><input id="cxSKind" list="cxKinds" value="metrics" maxlength="40"><label for="cxSTags" class="cx-field-k">About</label><input id="cxSTags" placeholder="e.g. team:sales"></div><p class="hint">Visibility sets which agent access tier can read this source (manage agent tiers under Goals &amp; People &rarr; Agent Access).</p></div></details></div>
    </div>
    <div class="cx-foot" id="cxSourceFoot"></div>
  </form>
</dialog>
<dialog class="cx-dialog" id="cxPerson" aria-labelledby="cxPersonTitle">
  <form method="dialog" class="cx-form" id="cxPersonForm" novalidate>
    <div class="cx-dlg-head"><h2 id="cxPersonTitle">Add a person</h2><button type="button" data-close>Cancel</button><button type="submit" class="primary">Save</button></div>
    <div class="cx-dlg-body">
      <div class="cx-field"><div class="cx-row"><label for="cxEName" class="cx-field-k">Name</label><input id="cxEName" maxlength="80" placeholder="e.g. Maria"><label for="cxERole" class="cx-field-k">Role</label><input id="cxERole" maxlength="80" placeholder="e.g. Head of sales"></div><p class="hint">Only a name and a role: agents never need contact details here.</p></div>
      <div class="cx-field"><span class="cx-field-k">Owns these areas</span><div class="cx-checks" id="cxEAreas"></div></div>
      <div class="cx-field"><label for="cxEOwns">Also owns <span class="hint">(optional)</span></label><textarea id="cxEOwns" maxlength="3000" placeholder="One a line, e.g.&#10;vendor: our hosting&#10;customer: Acme&#10;metric: Orders"></textarea></div>
      <div class="cx-field"><label for="cxEApproves">Approves <span class="hint">(optional)</span></label><input id="cxEApproves" maxlength="300" placeholder="e.g. refunds over $200, new vendors, discounts over 20%"></div>
      <div class="cx-field"><label for="cxENote">Note <span class="hint">(optional)</span></label><input id="cxENote" maxlength="500"></div>
    </div>
    <div class="cx-foot" id="cxPersonFoot"></div>
  </form>
</dialog>
<dialog class="cx-dialog" id="cxPlan" aria-labelledby="cxPlanTitle">
  <form method="dialog" class="cx-form" id="cxPlanForm" novalidate>
    <div class="cx-dlg-head"><h2 id="cxPlanTitle">Add to the plan</h2><button type="button" data-close>Cancel</button><button type="submit" class="primary">Save</button></div>
    <div class="cx-dlg-body">
      <div class="cx-field"><label for="cxLType">What is it?</label><select id="cxLType"><option value="project">A project: work with an end</option><option value="deadline">A deadline: a renewal, notice date or filing</option><option value="commitment">A commitment to a customer or partner</option><option value="decision">A decision, and the result it should bring</option><option value="target">A target: a number to reach or stay under</option></select></div>
      <div class="cx-field"><label for="cxLName">Name</label><input id="cxLName" maxlength="120" placeholder="e.g. Open the second shop"></div>
      <div class="cx-field" id="cxLExpWrap" hidden><label for="cxLExpected">Expected result</label><textarea id="cxLExpected" maxlength="500" placeholder="e.g. Refunds down 10% by March, without fewer orders"></textarea></div>
      <div class="cx-field"><div class="cx-row"><label for="cxLDue" class="cx-field-k" id="cxLDueK">Due</label><input type="date" id="cxLDue"><label for="cxLOwner" class="cx-field-k">Owner</label><select id="cxLOwner"></select></div>
        <div class="cx-row"><label for="cxLArea" class="cx-field-k">Area</label><select id="cxLArea" data-area-select></select><input id="cxLAmount" type="number" step="any" placeholder="Amount (optional)" aria-label="Amount"><input id="cxLUnit" maxlength="20" placeholder="Unit, e.g. $" aria-label="Unit"></div></div>
      <div class="cx-field" id="cxLStatusWrap" hidden><label for="cxLStatus">Status</label><select id="cxLStatus"><option value="open">Open</option><option value="done">Done</option><option value="dropped">Dropped</option></select></div>
      <div class="cx-field" id="cxLOutWrap" hidden><span class="cx-field-k">Result</span><div class="cx-row"><select id="cxLResult" aria-label="Result"><option value="">Not known yet</option><option value="worked">Worked</option><option value="partly">Partly worked</option><option value="did_not">Did not work</option><option value="unclear">Unclear</option></select><input id="cxLOutNote" maxlength="500" placeholder="What happened" aria-label="What happened"></div></div>
      <div class="cx-field"><label for="cxLNote">Note <span class="hint">(optional)</span></label><input id="cxLNote" maxlength="1000"></div>
    </div>
    <div class="cx-foot" id="cxPlanFoot"></div>
  </form>
</dialog>
<dialog class="cx-dialog" id="cxDoc" aria-labelledby="cxDocTitle">
  <form method="dialog" class="cx-form" id="cxDocForm" novalidate>
    <div class="cx-dlg-head"><h2 id="cxDocTitle">Add a document</h2><button type="button" data-close>Cancel</button><button type="submit" class="primary">Save</button></div>
    <div class="cx-dlg-body">
      <div class="cx-field"><label for="cxDName">Title</label><input id="cxDName" maxlength="120" placeholder="e.g. Office lease, Refund policy, Supplier price list 2027"></div>
      <div class="cx-field"><div class="cx-row"><label for="cxDType" class="cx-field-k">Type</label><select id="cxDType"><option value="contract">Contract</option><option value="policy">Policy</option><option value="price_list">Price list</option><option value="other">Other</option></select><label for="cxDArea" class="cx-field-k">Area</label><select id="cxDArea" data-area-select></select></div></div>
      <div class="cx-field"><label for="cxDText">Text</label><textarea id="cxDText" maxlength="300000" placeholder="Paste the document's text"></textarea>
        <div class="cx-row"><label for="cxDFile" class="cx-field-k">Or upload</label><input type="file" id="cxDFile" accept=".txt,.md,text/plain,text/markdown"></div>
        <p class="hint">A .txt or .md file, up to 300,000 characters. For a PDF, copy its text and paste it here.</p></div>
      <div class="cx-field"><div class="cx-row"><label for="cxDVis" class="cx-field-k">Visibility</label><select id="cxDVis"><option value="shared">Shared (all agents)</option><option value="internal">Internal (team &amp; ops agents)</option><option value="sensitive">Sensitive (full-access agents only)</option></select><label for="cxDTag" class="cx-field-k">Tag</label><input id="cxDTag" maxlength="40" value="library"></div><div class="cx-row"><label for="cxDLink" class="cx-field-k">Link</label><input id="cxDLink" maxlength="500" placeholder="Where the original is (optional)"></div><p class="hint">Shared docs (e.g. refund policy) are readable by every agent. Sensitive docs (legal, HR, payroll) stay hidden from Shared and Internal agents.</p></div>
    </div>
    <div class="cx-foot" id="cxDocFoot"></div>
  </form>
</dialog>
<dialog class="cx-dialog" id="cxTarget" aria-labelledby="cxTargetTitle">
  <form method="dialog" class="cx-form" id="cxTargetForm" novalidate>
    <div class="cx-dlg-head"><h2 id="cxTargetTitle">Add a target</h2><button type="button" data-close>Cancel</button><button type="submit" class="primary">Save</button></div>
    <div class="cx-dlg-body">
      <div class="cx-field"><label for="cxGName">Name</label><input id="cxGName" maxlength="80" placeholder="e.g. Weekly orders, Monthly software spend"></div>
      <div class="cx-field"><label for="cxGMetric">Metric</label><select id="cxGMetric"></select><input id="cxGPart" maxlength="80" placeholder="One part only (optional), e.g. one product or channel"><p class="hint">From Live Data (Metrics): what a metrics source keeps.</p></div>
      <div class="cx-field"><span class="cx-field-k">Target</span>
        <div class="cx-row"><select id="cxGDir" aria-label="At least or at most"><option value="at_least">At least</option><option value="at_most">At most (a budget, a limit)</option></select><input id="cxGValue" type="number" step="any" placeholder="Value" aria-label="Value"><input id="cxGUnit" maxlength="20" placeholder="Unit, e.g. $ or sign-ups" aria-label="Unit"></div>
        <div class="cx-row"><select id="cxGPeriod" aria-label="Period"><option value="week">a week</option><option value="month">a month</option><option value="day">a day</option></select><select id="cxGAgg" aria-label="How the days add up"><option value="sum">total of the days</option><option value="average">daily average</option><option value="last">value at the end</option></select></div>
        <p class="hint">Total for counts and spend; daily average for times and rates; value at the end for things like stars or MRR.</p></div>
      <div class="cx-field"><label for="cxGGoal">For goal <span class="hint">(optional)</span></label><select id="cxGGoal"></select></div>
      <div class="cx-field"><label for="cxGNote">Note <span class="hint">(optional)</span></label><input id="cxGNote" maxlength="500" placeholder="Why this number, or what it's for"></div>
    </div>
    <div class="cx-foot" id="cxTargetFoot"></div>
  </form>
</dialog>

<dialog class="cx-dialog" id="cxCheck" aria-labelledby="cxCheckTitle">
  <form method="dialog" class="cx-form" id="cxCheckForm" novalidate>
    <div class="cx-dlg-head"><h2 id="cxCheckTitle">Add a check</h2><button type="button" data-close>Cancel</button><button type="submit" class="primary">Save</button></div>
    <div class="cx-dlg-body">
      <div class="cx-field"><label for="cxCName">Name</label><input id="cxCName" maxlength="80" placeholder="e.g. Duplicate payments, Unused seats"></div>
      <div class="cx-field"><div class="cx-row"><label for="cxCType" class="cx-field-k">Looks for</label><select id="cxCType"><option value="duplicates">Duplicates</option><option value="unused">Unused</option><option value="increases">Price rises</option><option value="recurring">Recurring charges</option><option value="over_limit">Over a limit</option></select><label for="cxCSource" class="cx-field-k">In</label><select id="cxCSource"></select></div>
        <p class="hint" id="cxCTypeHint"></p><p class="hint" id="cxCFieldsHint"></p><datalist id="cxCFieldList"></datalist></div>
      <div class="cx-field"><span class="cx-field-k">Fields</span>
        <div class="cx-row" id="cxCKeysWrap"><span class="cx-field-k" id="cxCKeysK">Copies share</span><input id="cxCKeys" list="cxCFieldList"></div>
        <div class="cx-row"><span class="cx-field-k">Amount</span><input id="cxCAmount" list="cxCFieldList" placeholder="e.g. amount"><span class="cx-field-k" id="cxCDateK">Date</span><input id="cxCDate" list="cxCFieldList" placeholder="e.g. date"></div>
        <div class="cx-row" id="cxCRuleWrap"><span class="cx-field-k">Rule</span><input id="cxCRuleField" list="cxCFieldList" placeholder="Field, e.g. amount"><select id="cxCRuleOp" aria-label="Compare"><option value=">">&gt;</option><option value=">=">&ge;</option><option value="<">&lt;</option><option value="<=">&le;</option><option value="=">=</option><option value="!=">&ne;</option><option value="contains">contains</option><option value="empty">is empty</option><option value="older_than_days">older than (days)</option></select><input id="cxCRuleValue" placeholder="Value"></div>
        <div class="cx-row"><span class="cx-field-k">Show</span><input id="cxCShow" list="cxCFieldList" placeholder="Fields shown for each row found, e.g. id, vendor"></div></div>
      <div class="cx-field"><div class="cx-row"><span id="cxCDaysWrap" class="cx-row"><span class="cx-field-k" id="cxCDaysK">Within (days)</span><input id="cxCDays" type="number" min="1" placeholder="3"></span><span id="cxCPercentWrap" class="cx-row"><span class="cx-field-k">Rise over (%)</span><input id="cxCPercent" type="number" min="1" placeholder="10"></span><span id="cxCCostWrap" class="cx-row"><span class="cx-field-k">Cost each a month</span><input id="cxCCost" type="number" min="0" step="any" placeholder="When no amount field"></span><span class="cx-field-k">Unit</span><input id="cxCUnit" maxlength="10" placeholder="$" style="max-width:80px"></div></div>
      <div class="cx-field"><div class="cx-row"><span class="cx-field-k">Runs</span><select id="cxCEvery"><option value="7d">Mondays</option><option value="1d">Daily</option></select><input type="time" id="cxCAt" value="07:00" aria-label="At"></div><p class="hint">Before the weekly review, which reads what it found as notes.</p></div>
    </div>
    <div class="cx-foot" id="cxCheckFoot"></div>
  </form>
</dialog>

<dialog class="cx-builder" id="cxBuilder" aria-labelledby="cxBuilderTitle">
  <div class="cx-builder-head"><h2 id="cxBuilderTitle">Context Builder</h2><button type="button" id="cxBuilderReset">Start over</button><button type="button" id="cxBuilderClose">Close</button></div>
  <div class="cx-chat" id="cxChat"></div>
  <form class="cx-compose" id="cxCompose">
    <textarea id="cxSay" maxlength="4000" placeholder="e.g. We sell online and use a CRM, a helpdesk and accounting software. I want to know where money leaks and why customers leave."></textarea>
    <div class="cx-compose-row"><p class="hint" id="cxSayHint">It proposes sources; nothing runs until you approve.</p><button type="submit" class="primary" id="cxSend">Send</button></div>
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
  var VIEWS = ['overview', 'goals', 'data', 'memory'];
  // Older tab links and section names still land on their exact section.
  var ALIAS = { about: 'goals', profile: 'goals', plans: 'goals', targets: 'goals', access: 'goals', metrics: 'data', records: 'data', checks: 'data', sources: 'overview', notes: 'memory', library: 'memory' };
  var ANCHOR = { about: 'cx-sec-profile', profile: 'cx-sec-profile', targets: 'cx-sec-targets', plans: 'cx-sec-plans', access: 'cx-sec-access', metrics: 'cx-sec-metrics', records: 'cx-sec-records', checks: 'cx-sec-checks', library: 'cx-sec-library', notes: 'cx-sec-notes' };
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
  var cover = [];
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
  var checks = [];
  var savedKeys = [];
  var editingCheck = null;
  var builderBusy = false;
  var banner = null;
  var accessData = { agents: [], tiers: [], sensitiveTags: ['sensitive', 'payroll', 'hr', 'legal', 'confidential'] };
  var oversightData = { cards: [], canGenerate: false };
  var oversightOut = null;
  var oversightBusy = '';
  var SHARED_TAG_LIST = ['fact', 'policy', 'library', 'release', 'posted', 'product', 'decision', 'report', 'run', 'docs'];
  function visForTag(tag) {
    var k = String(tag || '').trim().toLowerCase();
    if (!k) return 'shared';
    if ((accessData.sensitiveTags || []).indexOf(k) >= 0) return 'sensitive';
    if (SHARED_TAG_LIST.indexOf(k) >= 0) return 'shared';
    return 'internal';
  }
  function visChip(tag) {
    var v = visForTag(tag);
    return v === 'sensitive' ? '<span class="cx-chip sens" title="Restricted to Sensitive-tier agents">Sensitive</span>' : '';
  }

  function api(method, url, body) {
    var opts = { method: method, headers: { 'content-type': 'application/json' } };
    if (body !== undefined) opts.body = JSON.stringify(body);
    return fetch(url, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) throw new Error(data.error || ('HTTP ' + r.status));
        return data;
      });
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
    if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function bannerHtml() {
    if (!banner) return '';
    var act = '';
    if (banner.kind === 'csv' && banner.sourceId) {
      act = '<button type="button" class="primary" data-cadd-src="' + esc(banner.sourceId) + '">+ Add a cost check</button>';
    } else if (banner.kind === 'doc' && banner.docId && canReadTerms) {
      act = '<button type="button" class="primary" data-doc-terms="' + esc(banner.docId) + '">Find renewal &amp; notice dates</button>';
    }
    var cls = banner.kind === 'error' ? ' cx-last bad' : '';
    return '<div class="cx-banner" role="status"><div class="' + cls.trim() + '"><b>' + esc(banner.title) + '</b>' + (banner.detail ? ' &mdash; ' + esc(banner.detail) : '') + '</div>' +
      '<div class="cx-banner-act">' + act + '<button type="button" class="cx-link" data-banner-close>Dismiss</button></div></div>';
  }
  function allDrafts() {
    return {
      sources: sources.filter(function (x) { return x.draft; }),
      checks: checks.filter(function (x) { return x.draft; }),
      targets: targets.filter(function (x) { return x.draft; }),
      plans: plans.filter(function (x) { return x.draft; })
    };
  }
  function sourceBlocked(s) {
    return s.kind === 'mcp' ? !s.keySaved : (s.auth.type !== 'none' && !s.keySaved);
  }
  function mcpAppTitle(ability) {
    var a = mcpApps.filter(function (x) { return x.ability === ability; })[0];
    return a ? a.title : ability;
  }
  function sourceSubtitle(s) {
    if (s.kind === 'mcp' && s.mcp) return 'MCP · ' + mcpAppTitle(s.mcp.ability) + ' → ' + s.mcp.tool;
    return s.url;
  }
  function readyDrafts(d) {
    var readySources = d.sources.filter(function (s) { return !sourceBlocked(s); });
    var readyChecks = d.checks.filter(function (c) {
      var src = sources.filter(function (x) { return x.id === c.sourceId; })[0];
      return !src || !src.draft || !sourceBlocked(src);
    });
    return { sources: readySources, checks: readyChecks, targets: d.targets, plans: d.plans };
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
  function noteHtml(n) {
    // A source tags its notes with its id (source:src_…); its name already shows as the author.
    var shownTags = n.about.filter(function (t) { return t.indexOf('source:src_') !== 0; });
    var tags = shownTags.length ? '<div class="cx-tags">' + shownTags.map(function (t) { return '<span class="cx-chip tag">' + esc(t) + '</span>'; }).join('') + '</div>' : '';
    var link = n.link ? ' <a class="cx-link" href="' + esc(window.leShell.safeWebUrl(n.link) || '#') + '" target="_blank" rel="noopener">Open link</a>' : '';
    var meta = 'by ' + esc(sourceLabel(n.source)) + ' &middot; ' + esc(ago(n.edited || n.at)) + (n.edited ? ' (edited)' : '');
    var body;
    if (editing === n.id) {
      body = '<div class="cx-edit"><textarea data-edit-text maxlength="1000">' + esc(n.text) + '</textarea>' +
        '<input data-edit-tags value="' + esc(shownTags.join(', ')) + '" placeholder="Tags, separated by commas">' +
        '<div class="cx-actions"><button type="button" class="primary" data-save="' + esc(n.id) + '">Save</button><button type="button" data-cancel>Cancel</button></div></div>';
    } else {
      body = '<p class="cx-text">' + esc(n.text) + '</p>' + tags;
    }
    var actions = confirming === n.id
      ? '<span class="cx-actions">Remove this note? <button type="button" class="cx-link danger" data-del-yes="' + esc(n.id) + '">Remove</button><button type="button" class="cx-link" data-del-no>Keep</button></span>'
      : '<span class="cx-actions"><button type="button" class="cx-link" data-edit="' + esc(n.id) + '">Edit</button><button type="button" class="cx-link danger" data-del="' + esc(n.id) + '">Remove</button></span>';
    return '<article class="cx-note"><div class="cx-note-top"><span class="cx-chip kind">' + esc(n.kind) + '</span><span class="cx-meta">' + meta + link + '</span></div>' + body + (editing === n.id ? '' : actions) + '</article>';
  }
  function notesSectionHtml() {
    var noteSources = sources.filter(function (x) { return x.mode === 'digest' && !x.draft; });
    var head = '<div class="cx-block-head"><h2>Notes</h2><span class="le-topbar-gap"></span><button type="button" data-teach-add>+ Teach a fact</button></div>';
    var lead = '<p class="cx-lead">Dated facts in words: what happened, what was decided, what was found. Agents search them before they report or decide, within what each may read.</p>' +
      '<p class="cx-from"><b>Comes from:</b> you (+ Teach), your agents, finished tasks' + (checks.length ? ', ' + checks.length + (checks.length === 1 ? ' check' : ' checks') : '') + (noteSources.length ? ', and ' + noteSources.length + ' notes ' + (noteSources.length === 1 ? 'source' : 'sources') : '') + '. Numbers and rows are on <button type="button" data-go="data">Live Data</button>.</p>';
    var srcs = sourcesBlock('digest', 'notes');
    var hasFilter = !!(query.trim() || kindFilter);
    if (!notes.length && !hasFilter) {
      return '<section class="cx-block" id="cx-sec-notes">' + head + lead + srcs + '<div class="cx-empty"><strong>No notes yet.</strong><span>Notes appear as agents finish tasks and sources run. Add one yourself with + Teach a fact: a rule, a decision, or what you just shipped.</span></div></section>';
    }
    var kinds = allNoteKinds.slice();
    if (kindFilter && kinds.indexOf(kindFilter) < 0) kinds.push(kindFilter);
    var bar = kinds.length ? '<div class="cx-bar" aria-label="Tags"><button type="button" class="cx-kind" data-kind="" aria-pressed="' + (kindFilter ? 'false' : 'true') + '">All</button>' +
      kinds.map(function (k) { return '<button type="button" class="cx-kind" data-kind="' + esc(k) + '" aria-pressed="' + (kindFilter === k ? 'true' : 'false') + '">' + esc(k) + '</button>'; }).join('') + '</div>' : '';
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
      '<div class="cx-tags">' + feedsChip(s) + mcpChip + visChip(s.noteKind) + areaChip(s) + (s.mode === 'records' ? '' : '<span class="cx-chip">' + esc(when) + '</span>') + (s.mode === 'digest' ? '<span class="cx-chip">Uses a model</span>' : '') + (s.mode === 'records' ? '' : status) + key + '</div>' + lookHtml(s) +
      (s.mode === 'records' ? '<p class="cx-last">' + (s.kind === 'file' ? 'Kept as uploaded: ' + fmt(s.rows || 0) + ' rows. Read live by agents and checks; replace it with Edit.' : 'Read live by agents when needed; rows are never stored here.') + (s.columns ? ' Fields shown: ' + esc(s.columns.join(', ')) + '.' : '') + '</p>' : last) +
      (confirming === s.id
        ? '<div class="cx-actions">Remove this source? Its notes stay. <button type="button" class="cx-link danger" data-sdel-yes="' + esc(s.id) + '">Remove</button><button type="button" class="cx-link" data-del-no>Keep</button></div>'
        : '<div class="cx-actions">' + (s.mode === 'records' ? '' : '<button type="button" class="cx-link" data-run="' + esc(s.id) + '">Run now</button>') + '<button type="button" class="cx-link" data-sedit="' + esc(s.id) + '">Edit</button><button type="button" class="cx-link danger" data-sdel="' + esc(s.id) + '">Remove</button></div>') +
      '</article>';
  }
  function lookHtml(s) {
    return s.mode === 'digest' && s.lookFor ? '<p class="cx-look"><b>Looks for:</b> ' + esc(s.lookFor) + '</p>' : '';
  }
  function keyLine(s) {
    if (s.kind === 'mcp') return s.keySaved ? 'Uses your connected MCP app sign-in.' : 'Needs its app signed in on Apps & Abilities before approving.';
    if (s.auth.type === 'none') return 'No key needed.';
    if (s.auth.keyFrom && !s.ownKey) return 'Uses your saved setting ' + s.auth.keyFrom + (s.keySaved ? '.' : ', which is empty: add the key with Edit.');
    return s.keySaved ? 'Key saved.' : 'Needs a key: add it with Edit before approving.';
  }
  function draftHtml(s) {
    var when = EVERY[s.every] + (s.every === '1d' && s.at ? ' at ' + s.at : '');
    var blocked = sourceBlocked(s);
    var would = s.draft.preview
      ? '<p class="cx-would">' + (s.mode === 'digest' ? 'Sample from today&rsquo;s data: ' : 'Would keep: ') + esc(s.draft.preview) + '</p>'
      : (s.mode === 'records'
          ? '<p class="cx-would">Read live by agents and checks once approved; nothing is kept.</p>'
          : '<p class="cx-would">' + (s.mode === 'digest' ? 'Its first note appears when you approve it.' : 'Not tested yet: Edit, then Test, to see what it keeps.') + '</p>');
    return '<article class="cx-source is-draft">' +
      '<div class="cx-source-head"><div><div class="cx-source-name">' + esc(s.name) + '</div><div class="cx-url">' + esc(sourceSubtitle(s)) + '</div></div><span class="cx-chip">Proposed</span></div>' +
      '<p class="cx-why">' + esc(s.draft.reason) + '</p>' + lookHtml(s) + would +
      '<div class="cx-tags">' + feedsChip(s) + (s.kind === 'mcp' ? '<span class="cx-chip">MCP</span>' : '') + visChip(s.noteKind) + (s.mode === 'records' ? '' : '<span class="cx-chip">' + esc(when) + '</span>') + (s.mode === 'digest' ? '<span class="cx-chip">Uses a model</span>' : '') + '</div>' +
      '<p class="cx-last' + (blocked ? ' bad' : '') + '">' + esc(keyLine(s)) + '</p>' +
      '<div class="cx-draft-actions"><button type="button" class="primary" data-approve="' + esc(s.id) + '"' + (blocked ? ' disabled' : '') + '>Approve</button><button type="button" data-sedit="' + esc(s.id) + '">Edit</button><button type="button" class="cx-link danger" data-sdel-yes="' + esc(s.id) + '">Discard</button></div>' +
      '</article>';
  }
  // The sources that fill a section: open when there are none yet, folded once they run.
  function sourcesBlock(mode, what) {
    var mine = sources.filter(function (x) { return (x.mode || 'fields') === mode && !x.draft; });
    var waiting = sources.filter(function (x) { return (x.mode || 'fields') === mode && x.draft; }).length;
    var add = '<button type="button" data-sadd="' + mode + '">+ Add ' + what + ' source</button>';
    var head = (mine.length ? mine.length + ' ' + what + ' ' + (mine.length === 1 ? 'source brings' : 'sources bring') + ' these in' : 'No ' + what + ' sources yet') +
      (waiting ? ' &middot; ' + waiting + ' waiting on Overview' : '');
    var open = srcOpen[mode] === undefined ? !mine.length : srcOpen[mode];
    return '<details class="cx-srcs" data-srcs="' + mode + '"' + (open ? ' open' : '') + '><summary>' + head + '</summary>' +
      (mine.length ? '<div class="cx-sources">' + mine.map(sourceHtml).join('') + '</div>' : '') +
      '<div class="cx-actions" style="margin-bottom:12px">' + add + (builder.enabled ? '<span class="hint">or ask Context Builder which to add</span>' : '') + '</div></details>';
  }
  // Whether each section's sources are open, kept across redraws.
  var srcOpen = {};
  page.addEventListener('toggle', function (e) {
    var d = e.target;
    if (d && d.getAttribute && d.getAttribute('data-srcs')) srcOpen[d.getAttribute('data-srcs')] = d.open;
  }, true);

  // ---- Records ----
  function recordsSectionHtml() {
    var mine = sources.filter(function (x) { return x.mode === 'records' && !x.draft; });
    var waiting = sources.filter(function (x) { return x.mode === 'records' && x.draft; }).length;
    var head = '<div class="cx-block-head"><h2>Records</h2><span class="le-topbar-gap"></span><button type="button" data-quick-file>Upload CSV</button><button type="button" data-sadd="records">+ Add records</button></div>';
    var lead = '<p class="cx-lead">An app&rsquo;s rows: payments, invoices, subscriptions, seats, tickets. Read live from your apps when agents need them, and answered exactly. Never copied here, except a CSV you upload, which is the only copy.</p>' +
      '<p class="cx-from"><b>Comes from:</b> ' + (mine.length ? mine.length + ' records ' + (mine.length === 1 ? 'source' : 'sources') : 'records sources, and there are none yet') + (waiting ? ', and ' + waiting + ' waiting on <button type="button" data-go="overview">Overview</button>' : '') + '. Drop any .csv file onto this page, or add an API source.</p>';
    var list = mine.length ? '<div class="cx-sources">' + mine.map(sourceHtml).join('') + '</div>' : '<div class="cx-empty"><strong>No records yet.</strong><span>Point at an app&rsquo;s list of payments, seats or tickets, or drop a CSV export anywhere on this page. Checks then look for money leaking and work slipping in it.</span></div>';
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
    var metricSources = sources.filter(function (x) { return (!x.mode || x.mode === 'fields') && !x.draft; });
    var head = '<div class="cx-block-head"><h2>Metrics</h2><span class="le-topbar-gap"></span><button type="button" data-sadd="fields">+ Add metrics source</button></div>';
    var lead = '<p class="cx-lead">Numbers over time: the history agents query for trends, period totals and forecasts, even after the app itself forgets it. Only these numbers are kept, never the app&rsquo;s records.</p>' +
      '<p class="cx-from"><b>Comes from:</b> ' + (metricSources.length ? metricSources.length + ' metrics ' + (metricSources.length === 1 ? 'source' : 'sources') + ' (' + metricSources.map(function (x) { return esc(x.name); }).join(', ') + ')' : 'metrics sources, and there are none yet') + (checks.length ? ', and checks (what each found)' : '') + '.</p>';
    var srcs = sourcesBlock('fields', 'metrics');
    if (!metrics.length) {
      return '<section class="cx-block" id="cx-sec-metrics">' + head + lead + srcs + '<div class="cx-empty"><strong>No metrics yet.</strong><span>Every metrics source keeps its numbers here when it runs. An API that answers with a list of days (a last-30-days report) brings its whole history at once.</span></div></section>';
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
    return api('GET', '/context/targets').then(function (data) { targets = data.targets || []; profile = data.profile || { about: '' }; goals = data.goals || []; });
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
      return '<article class="cx-target is-draft"><div class="cx-source-head"><div><div class="cx-source-name">' + esc(t.name) + '</div><div class="rule">' + esc(t.metric) + ': ' + esc(t.rule) + '</div></div><span class="cx-chip">Proposed</span></div>' +
        '<p class="cx-why">' + esc(t.draft.reason) + '</p>' + (t.current ? '<p class="cx-last">' + periodWord(t) + ' so far: ' + amount(t, t.current.toDate) + ', heading for about ' + amount(t, t.current.projected) + '.</p>' : '') +
        '<div class="cx-draft-actions"><button type="button" class="primary" data-tapprove="' + esc(t.id) + '">Approve</button><button type="button" data-tedit="' + esc(t.id) + '">Edit</button><button type="button" class="cx-link danger" data-tdel-yes="' + esc(t.id) + '">Discard</button></div></article>';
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
  function profileHtml() {
    if (editingProfile) {
      return '<section class="cx-profile"><h3>About this work</h3><textarea id="cxPAbout" maxlength="2000" placeholder="What this work is: what you sell or do, and for whom; how it makes money or how it is judged; what matters most right now.">' + esc(profile.about || '') + '</textarea>' +
        '<div class="cx-row"><select id="cxPKind" aria-label="What kind of work"><option value="">What kind of work&hellip;</option>' + KINDS.map(function (k) { return '<option value="' + k[0] + '"' + (profile.businessKind === k[0] ? ' selected' : '') + '>' + k[1] + '</option>'; }).join('') + '</select>' +
        '<button type="button" class="primary" data-psave>Save</button><button type="button" data-pcancel>Cancel</button></div></section>';
    }
    return '<section class="cx-profile"><h3>About this work' + (profile.businessKind ? ' <span class="cx-chip">' + esc(kindLabel(profile.businessKind)) + '</span>' : '') + '</h3>' +
      (profile.about ? '<p>' + esc(profile.about) + '</p>' : '<p class="hint">Not written yet. Agents read it before every review: what this work is, for whom, how it&rsquo;s judged, what matters now.</p>') +
      '<div class="cx-actions"><button type="button" class="cx-link" data-pedit>' + (profile.about ? 'Edit' : 'Write it') + '</button></div></section>';
  }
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
  function personHtml(p) {
    var areas = p.areas.map(function (a) { return '<span class="cx-chip kind">' + esc(areaName(a)) + '</span>'; }).join('');
    return '<article class="cx-source"><div class="cx-source-head"><div><div class="cx-source-name">' + esc(p.name) + '</div>' + (p.role ? '<div class="cx-url">' + esc(p.role) + '</div>' : '') + '</div></div>' +
      (areas ? '<div class="cx-tags">' + areas + '</div>' : '') +
      (p.owns.length ? '<p class="cx-look"><b>Owns:</b> ' + esc(p.owns.join('; ')) + '</p>' : '') +
      (p.approves ? '<p class="cx-look"><b>Approves:</b> ' + esc(p.approves) + '</p>' : '') +
      (p.note ? '<p class="cx-last">' + esc(p.note) + '</p>' : '') +
      (confirming === p.id
        ? '<div class="cx-actions">Remove ' + esc(p.name) + '? <button type="button" class="cx-link danger" data-ppl-del-yes="' + esc(p.id) + '">Remove</button><button type="button" class="cx-link" data-del-no>Keep</button></div>'
        : '<div class="cx-actions"><button type="button" class="cx-link" data-ppl-edit="' + esc(p.id) + '">Edit</button><button type="button" class="cx-link danger" data-ppl-del="' + esc(p.id) + '">Remove</button></div>') + '</article>';
  }
  function profileSectionHtml() {
    var unowned = areaList.filter(function (a) { return !people.some(function (p) { return p.areas.indexOf(a.id) >= 0; }); });
    var head = '<div class="cx-block-head"><h2>About &amp; Team</h2><span class="le-topbar-gap"></span><button type="button" data-ppl-add>+ Add person</button></div>';
    var lead = '<p class="cx-lead">What this work is, and who owns each area. Agents read this before every review so they know what matters and whose a problem is.</p>';
    var team = '<h3 class="cx-section">People and what they own</h3>' +
      (people.length
        ? '<div class="cx-sources">' + people.map(personHtml).join('') + '</div>' + (unowned.length ? '<p class="hint">No one owns: ' + unowned.map(function (a) { return esc(a.label); }).join(', ') + '.</p>' : '')
        : '<div class="cx-empty"><strong>No one listed yet.</strong><span>Add who&rsquo;s involved (you, your team, the people who sign off), the areas each owns and what they approve. Many holes are ownership holes: a tool nobody owns that renews by itself, a number falling that nobody answers for.</span></div>');
    return '<section class="cx-block" id="cx-sec-profile">' + head + lead + profileHtml() + team + '</section>';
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
    document.getElementById('cxPersonFoot').textContent = '';
    edlg.showModal();
  }
  document.getElementById('cxPersonForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var val = function (id) { return document.getElementById(id).value.trim(); };
    var body = {
      name: val('cxEName'), role: val('cxERole'), approves: val('cxEApproves'), note: val('cxENote'),
      areas: [].slice.call(document.querySelectorAll('#cxEAreas input:checked')).map(function (x) { return x.value; }),
      owns: document.getElementById('cxEOwns').value.split(String.fromCharCode(10)).map(function (x) { return x.trim(); }).filter(Boolean)
    };
    var save = editingPerson ? api('PUT', '/context/people/' + editingPerson.id, body) : api('POST', '/context/people', body);
    save.then(function () { edlg.close(); return reload(); }).catch(function (err) { document.getElementById('cxPersonFoot').textContent = err.message; });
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
    var meta = '<div class="cx-url">' + PLAN_TYPE[p.type] + (p.area ? ' &middot; ' + esc(areaName(p.area)) : '') + ' &middot; ' + (p.owner ? esc(p.owner) : 'no owner') + (p.amount !== undefined ? ' &middot; ' + moneyText(p.amount, p.unit) : '') + '</div>';
    var lines = (p.due ? '<p class="cx-last' + (p.state === 'overdue' ? ' bad' : '') + '">' + dueText(p) + '</p>' : '') +
      (p.expected ? '<p class="cx-look"><b>Expected:</b> ' + esc(p.expected) + '</p>' : '') +
      (p.outcome ? '<p class="cx-look"><b>Result:</b> ' + RESULT[p.outcome.result] + (p.outcome.note ? '. ' + esc(p.outcome.note) : '') + '</p>' : '') +
      (p.note ? '<p class="cx-last">' + esc(p.note) + '</p>' : '');
    if (p.draft) {
      return '<article class="cx-source is-draft"><div class="cx-source-head"><div><div class="cx-source-name">' + esc(p.name) + '</div>' + meta + '</div><span class="cx-chip">Proposed</span></div><p class="cx-why">' + esc(p.draft.reason) + '</p>' + lines +
        '<div class="cx-draft-actions"><button type="button" class="primary" data-pl-approve="' + esc(p.id) + '">Keep</button><button type="button" data-pl-edit="' + esc(p.id) + '">Edit</button><button type="button" class="cx-link danger" data-pl-del-yes="' + esc(p.id) + '">Discard</button></div></article>';
    }
    var act = p.status !== 'open' ? '' : (p.type === 'decision'
      ? '<button type="button" class="cx-link" data-pl-edit="' + esc(p.id) + '">Record the result</button>'
      : '<button type="button" class="cx-link" data-pl-done="' + esc(p.id) + '">Mark done</button>');
    return '<article class="cx-source' + (p.status === 'open' ? '' : ' is-off') + '"><div class="cx-source-head"><div><div class="cx-source-name">' + esc(p.name) + '</div>' + meta + '</div><span class="cx-chip ' + st[0] + '">' + st[1] + '</span></div>' + lines +
      (confirming === p.id
        ? '<div class="cx-actions">Remove this? <button type="button" class="cx-link danger" data-pl-del-yes="' + esc(p.id) + '">Remove</button><button type="button" class="cx-link" data-del-no>Keep</button></div>'
        : '<div class="cx-actions">' + act + '<button type="button" class="cx-link" data-pl-edit="' + esc(p.id) + '">Edit</button><button type="button" class="cx-link danger" data-pl-del="' + esc(p.id) + '">Remove</button></div>') + '</article>';
  }
  function targetsSectionHtml() {
    var ordered = targets.filter(function (t) { return !t.draft; });
    var waiting = targets.filter(function (t) { return t.draft; }).length;
    var head = '<div class="cx-block-head"><h2>Targets</h2><span class="le-topbar-gap"></span>' + (metrics.length ? '<button type="button" data-tadd>+ Add target</button>' : '') + '</div>';
    var lead = '<p class="cx-lead">Numbers to reach or stay under (a budget is an at-most target), checked against <button type="button" class="cx-link" data-go="metrics">Live Data &rarr; Metrics</button>.</p>';
    var tlist = ordered.length ? '<div class="cx-targets">' + ordered.map(targetHtml).join('') + '</div>'
      : '<div class="cx-empty"><strong>No targets yet.</strong><span>' + (metrics.length ? 'Add one: pick a metric and the number you want it to reach or stay under.' : 'A target tracks a metric, and there are no metrics yet.') + '</span>' + (metrics.length ? '' : '<span class="cx-actions"><button type="button" data-sadd="fields">+ Add metrics source</button>' + (builder.enabled ? '<button type="button" data-ask-builder="Help me track the numbers that matter for this work, so I can set targets.">Ask Context Builder</button>' : '') + '</span>') + '</div>';
    var review = targets.length ? '<p class="hint">Want a weekly review of these, with causes, what to try and forecasts? Start the <a href="/tasks?view=examples">Weekly business review</a> example (under Management).</p>' : '';
    return '<section class="cx-block" id="cx-sec-targets">' + head + lead + (waiting ? '<p class="hint">' + waiting + ' proposed, waiting on <button type="button" class="cx-link" data-go="overview">Overview</button>.</p>' : '') + tlist + review + '</section>';
  }
  function plansSectionHtml() {
    var drafts = plans.filter(function (p) { return p.draft; });
    var work = plans.filter(function (p) { return !p.draft && p.type !== 'decision'; });
    var decisions = plans.filter(function (p) { return !p.draft && p.type === 'decision'; });
    var head = '<div class="cx-block-head"><h2>Plans &amp; Decisions</h2><span class="le-topbar-gap"></span><button type="button" data-pl-add="project">+ Add plan</button><button type="button" data-pl-add="decision">+ Add decision</button></div>';
    var lead = '<p class="cx-lead">What&rsquo;s been committed to and by when: projects, renewal deadlines, customer promises, and decisions with the result each should bring. Contract dates from <button type="button" class="cx-link" data-go="library">Library</button> land here too.</p>';
    var html = '<section class="cx-block" id="cx-sec-plans">' + head + lead + (drafts.length ? '<p class="hint">' + drafts.length + ' proposed, waiting on <button type="button" class="cx-link" data-go="overview">Overview</button>.</p>' : '');
    html += '<h3 class="cx-section">Projects, deadlines and commitments</h3>' +
      (work.length ? '<div class="cx-sources">' + work.map(planHtml).join('') + '</div>' : '<div class="cx-empty"><span>None yet. Add what has a date: a launch, a renewal or the last day to cancel one, a filing, a promise to a customer.</span></div>');
    html += '<h3 class="cx-section">Decisions</h3>' +
      (decisions.length ? '<div class="cx-sources">' + decisions.map(planHtml).join('') + '</div>' : '<div class="cx-empty"><span>None yet. Write down what you decided, the result it should bring and when to check: then you, and the weekly review, can see what worked.</span></div>');
    return html + '</section>';
  }
  // ---- Agent Access (3 tiers: Off / Shared / Internal / Sensitive) ----
  function loadAccess() {
    return api('GET', '/context/access').then(function (data) {
      if (data && data.agents) accessData = data;
    }).catch(function () {});
  }
  function accessSectionHtml() {
    var head = '<div class="cx-block-head"><h2>Agent Access</h2></div>';
    var lead = '<p class="cx-lead">Choose how much of this workspace each agent can read. Changes apply on the agent&rsquo;s very next run &mdash; no code edits or restarts needed.</p>' +
      '<p class="cx-from"><b>Shared:</b> policies, facts, releases, general docs &middot; <b>Internal:</b> + metrics, targets, plans, live records &amp; checks (blocks sensitive/HR/legal) &middot; <b>Sensitive:</b> full workspace access.</p>';
    var list = accessData.agents || [];
    if (!list.length) {
      return '<section class="cx-block" id="cx-sec-access">' + head + lead + '<div class="cx-empty"><strong>No agents in this workspace yet.</strong><span>Once you hire or create an agent, set its Context tier (Off / Shared / Internal / Sensitive) right here.</span></div></section>';
    }
    var tiers = [['off', 'Off'], ['shared', 'Shared'], ['internal', 'Internal'], ['sensitive', 'Sensitive']];
    var rows = list.map(function (a) {
      var label = a.displayName ? esc(a.displayName) + ' <span class="cx-msrc">(' + esc(a.name) + ')</span>' : esc(a.name);
      var pills = '<span class="cx-tiers" role="group" aria-label="Context access for ' + esc(a.name) + '">' +
        tiers.map(function (pair) {
          return '<button type="button" data-agent-tier="' + esc(a.name) + '" data-tier="' + pair[0] + '" aria-pressed="' + (a.tier === pair[0] ? 'true' : 'false') + '">' + pair[1] + '</button>';
        }).join('') + '</span>';
      var customChip = a.tier === 'custom' ? ' <span class="cx-chip">Custom</span>' : '';
      var reset = a.overridden ? '<button type="button" class="cx-link" data-agent-tier-reset="' + esc(a.name) + '">Reset</button>' : '';
      return '<div class="cx-access-row"><div class="cx-access-info"><b>' + label + '</b>' + customChip + '<div class="cx-url">' + esc(a.summary || '') + '</div></div>' + pills + reset + '</div>';
    }).join('');
    return '<section class="cx-block" id="cx-sec-access">' + head + lead + '<div class="cx-access-list">' + rows + '</div></section>';
  }
  function renderGoals() {
    var subnav = '<div class="cx-subnav"><button type="button" data-jump="cx-sec-profile">About &amp; Team</button><button type="button" data-jump="cx-sec-targets">Targets</button><button type="button" data-jump="cx-sec-plans">Plans &amp; Decisions</button><button type="button" data-jump="cx-sec-access">Agent Access</button></div>';
    page.innerHTML = bannerHtml() + subnav + profileSectionHtml() + targetsSectionHtml() + plansSectionHtml() + accessSectionHtml();
  }
  var ldlg = document.getElementById('cxPlan');
  function syncPlanType() {
    var t = document.getElementById('cxLType').value;
    var decision = t === 'decision';
    document.getElementById('cxLExpWrap').hidden = !decision;
    document.getElementById('cxLDueK').textContent = decision ? 'Check on' : 'Due';
    document.getElementById('cxLOutWrap').hidden = !decision || !editingPlan;
    document.getElementById('cxLName').placeholder = decision ? 'e.g. Raise prices 8% from January' : (t === 'deadline' ? 'e.g. Last day to cancel the office lease' : (t === 'commitment' ? 'e.g. Acme’s data export' : 'e.g. Open the second shop'));
  }
  document.getElementById('cxLType').addEventListener('change', function () {
    if (this.value === 'target') { ldlg.close(); openTarget(null); return; }
    syncPlanType();
  });
  function openPlan(p, type) {
    editingPlan = p || null;
    document.getElementById('cxPlanTitle').textContent = p ? 'Edit' : 'Add to the plan';
    var v = function (id, val) { document.getElementById(id).value = val === undefined || val === null ? '' : val; };
    v('cxLType', p ? p.type : (type || 'project'));
    document.getElementById('cxLType').disabled = !!p;
    v('cxLName', p ? p.name : '');
    v('cxLExpected', p ? p.expected : '');
    v('cxLDue', p ? p.due : '');
    document.getElementById('cxLOwner').innerHTML = '<option value="">No owner</option>' + people.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.name) + '</option>'; }).join('');
    v('cxLOwner', p ? p.ownerId : '');
    document.getElementById('cxLArea').innerHTML = areaOptions(p ? p.area : '');
    v('cxLAmount', p ? p.amount : '');
    v('cxLUnit', p ? p.unit : '');
    v('cxLStatus', p ? p.status : 'open');
    document.getElementById('cxLStatusWrap').hidden = !p;
    v('cxLResult', p && p.outcome ? p.outcome.result : '');
    v('cxLOutNote', p && p.outcome ? p.outcome.note : '');
    v('cxLNote', p ? p.note : '');
    document.getElementById('cxPlanFoot').textContent = '';
    syncPlanType();
    ldlg.showModal();
  }
  document.getElementById('cxPlanForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var val = function (id) { return document.getElementById(id).value.trim(); };
    var type = val('cxLType');
    var body = { type: type, name: val('cxLName') };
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
    save.then(function () { ldlg.close(); return reload(); }).catch(function (err) { document.getElementById('cxPlanFoot').textContent = err.message; });
  });

  // ---- Library ----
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
    return '<article class="cx-source"><div class="cx-source-head"><div><div class="cx-source-name">' + esc(d.title) + '</div><div class="cx-url">' + DOC_TYPE[d.type] + (d.area ? ' &middot; ' + esc(areaName(d.area)) : '') + ' &middot; ' + fmt(d.chars) + ' characters' + (d.tag !== 'library' ? ' &middot; tag ' + esc(d.tag) : '') + '</div></div>' + visChip(d.tag) + '</div>' +
      (d.terms ? termsHtml(d.terms) : '') + (from ? '<p class="cx-last">' + from + (from === 1 ? ' date' : ' dates') + ' on <button type="button" class="cx-link" data-go="plans">Goals &amp; People</button>.</p>' : '') + text +
      (confirming === d.id
        ? '<div class="cx-actions">Remove this document? <button type="button" class="cx-link danger" data-doc-del-yes="' + esc(d.id) + '">Remove</button><button type="button" class="cx-link" data-del-no>Keep</button></div>'
        : '<div class="cx-actions"><button type="button" class="cx-link" data-doc-view="' + esc(d.id) + '">' + (viewingDoc === d.id ? 'Hide text' : 'Show text') + '</button>' +
          (canReadTerms ? '<button type="button" class="cx-link" data-doc-terms="' + esc(d.id) + '">' + (d.terms ? 'Read dates again' : 'Find dates') + '</button>' : '') +
          (d.link ? '<a class="cx-link" href="' + esc(window.leShell.safeWebUrl(d.link) || '#') + '" target="_blank" rel="noopener">Original</a>' : '') +
          '<button type="button" class="cx-link" data-doc-edit="' + esc(d.id) + '">Edit</button><button type="button" class="cx-link danger" data-doc-del="' + esc(d.id) + '">Remove</button></div>') + '</article>';
  }
  function librarySectionHtml() {
    var head = '<div class="cx-block-head"><h2>Library</h2><span class="le-topbar-gap"></span><button type="button" data-quick-file>Upload .txt / .md</button><button type="button" data-doc-add>+ Add document</button></div>';
    var lead = '<p class="cx-lead">What&rsquo;s agreed in writing: contracts, policies, price lists, briefs. Agents search them and quote what they say; a contract&rsquo;s end and notice deadline land on <button type="button" class="cx-link" data-go="plans">Goals &amp; People</button>' + (canReadTerms ? ' when you press Find dates (one model call)' : '') + '.</p>' +
      '<p class="cx-from"><b>Comes from:</b> you &mdash; paste a document&rsquo;s text or drop a .txt or .md file anywhere on this page.</p>';
    return '<section class="cx-block" id="cx-sec-library">' + head + lead + (docs.length ? '<div class="cx-sources">' + docs.map(docHtml).join('') + '</div>'
      : '<div class="cx-empty"><strong>No documents yet.</strong><span>Start with what costs money if missed: contracts that renew by themselves (software, rent, suppliers), then the policies agents should follow (refunds, discounts).</span></div>') + '</section>';
  }
  function renderMemory() {
    var subnav = '<div class="cx-subnav"><button type="button" data-jump="cx-sec-library">Library</button><button type="button" data-jump="cx-sec-notes">Notes</button></div>';
    page.innerHTML = bannerHtml() + subnav + librarySectionHtml() + notesSectionHtml();
  }
  function renderData() {
    var subnav = '<div class="cx-subnav"><button type="button" data-jump="cx-sec-metrics">Metrics</button><button type="button" data-jump="cx-sec-records">Records</button><button type="button" data-jump="cx-sec-checks">Checks</button></div>';
    page.innerHTML = bannerHtml() + subnav + metricsSectionHtml() + recordsSectionHtml() + checksHtml();
  }
  var ddlg = document.getElementById('cxDoc');
  function openDoc(d, prefill) {
    editingDoc = d || null;
    document.getElementById('cxDocTitle').textContent = d ? 'Edit ' + d.title : 'Add a document';
    document.getElementById('cxDName').value = d ? d.title : (prefill && prefill.title ? prefill.title : '');
    document.getElementById('cxDType').value = d ? d.type : (prefill && prefill.type ? prefill.type : 'contract');
    document.getElementById('cxDArea').innerHTML = areaOptions(d ? d.area : '');
    document.getElementById('cxDLink').value = d && d.link ? d.link : '';
    var dtag = d ? d.tag : 'library';
    document.getElementById('cxDTag').value = dtag;
    document.getElementById('cxDVis').value = visForTag(dtag);
    document.getElementById('cxDFile').value = '';
    var ta = document.getElementById('cxDText');
    ta.value = !d && prefill && prefill.text ? prefill.text : '';
    ta.placeholder = d ? 'Loading…' : 'Paste the document' + String.fromCharCode(8217) + 's text';
    document.getElementById('cxDocFoot').textContent = '';
    if (d) api('GET', '/context/library/' + d.id).then(function (r) { ta.value = r.text || ''; ta.setAttribute('data-was', ta.value); ta.placeholder = ''; });
    ddlg.showModal();
  }
  document.getElementById('cxDVis').addEventListener('change', function () {
    var v = this.value;
    document.getElementById('cxDTag').value = v === 'sensitive' ? 'sensitive' : (v === 'internal' ? 'internal' : 'library');
  });
  document.getElementById('cxDTag').addEventListener('input', function () {
    document.getElementById('cxDVis').value = visForTag(this.value);
  });
  document.getElementById('cxDFile').addEventListener('change', function () {
    var f = this.files && this.files[0];
    if (!f) return;
    f.text().then(function (t) {
      document.getElementById('cxDText').value = t;
      var name = document.getElementById('cxDName');
      if (!name.value) name.value = f.name.replace(/[.][a-z]+$/i, '');
    });
  });
  document.getElementById('cxDocForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var val = function (id) { return document.getElementById(id).value.trim(); };
    var ta = document.getElementById('cxDText');
    var body = { title: val('cxDName'), type: val('cxDType'), area: val('cxDArea') || null, link: val('cxDLink') || null, tag: val('cxDTag') || 'library' };
    if (!editingDoc || ta.value !== ta.getAttribute('data-was')) body.text = ta.value;
    var wasNew = !editingDoc;
    var save = editingDoc ? api('PUT', '/context/library/' + editingDoc.id, body) : api('POST', '/context/library', body);
    save.then(function (r) {
      ddlg.close();
      if (editingDoc) delete docText[editingDoc.id];
      if (wasNew && r && r.document && r.document.type === 'contract' && canReadTerms) {
        banner = { kind: 'doc', title: 'Saved ' + r.document.title, detail: 'Scan it for renewal and notice deadlines?', docId: r.document.id };
      }
      return reload().then(function () { if (wasNew) goTo('memory', 'cx-sec-library'); });
    }).catch(function (err) { document.getElementById('cxDocFoot').textContent = err.message; });
  });

  // ---- Daily Oversight, Coverage & Overview ----
  function loadOversight() {
    return api('GET', '/context/oversight').then(function (data) {
      if (data && data.cards) oversightData = data;
    }).catch(function () {});
  }
  function oversightOutHtml() {
    if (!oversightOut) return '';
    var sugs = (oversightOut.suggestions || []).length
      ? '<div class="cx-sug-list">' + oversightOut.suggestions.map(function (s) {
          return '<div class="cx-sug"><div><b>' + esc(s.title) + '</b><div class="hint">' + esc(s.why) + '</div></div>' +
            '<a class="cx-btn-link" href="' + esc(s.href) + '">Build this workflow &rarr;</a></div>';
        }).join('') + '</div>'
      : '';
    return '<div class="cx-os-out"><div class="cx-row"><h4 style="margin:0;font-size:15px">' + esc(oversightOut.title) + '</h4><span class="cx-msrc">' + esc(ago(oversightOut.at)) + '</span><span class="le-topbar-gap"></span>' +
      '<button type="button" class="cx-link" data-os-save>Save as Note</button><button type="button" class="cx-link" data-os-close>Close</button></div>' +
      '<div class="cx-os-out-body">' + renderMarkdownPreview(oversightOut.markdown || '') + '</div>' + sugs + '</div>';
  }
  function oversightHtml() {
    var cards = oversightData.cards || [];
    if (!cards.length) return '';
    var items = cards.map(function (c) {
      var chipCls = c.status === 'active' ? 'ok' : (c.status === 'ready' ? 'kind' : '');
      var busy = oversightBusy === c.id;
      var runBtn = c.canRun
        ? '<button type="button" class="primary" data-os-run="' + esc(c.id) + '"' + (oversightBusy ? ' disabled' : '') + '>' + (busy ? 'Running…' : esc(c.runLabel)) + '</button>'
        : (c.needsModel && !oversightData.canGenerate
            ? '<a class="cx-btn-link" href="/config?section=models">Add model key</a>'
            : (c.id === 'cost-watch' ? '<button type="button" data-quick-file>Upload CSV</button>' : ''));
      return '<article class="cx-os-card"><div class="cx-os-card-head"><h4>' + esc(c.title) + '</h4><span class="cx-chip ' + chipCls + '">' + esc(c.statusLabel) + '</span></div>' +
        '<p class="cx-os-sub">' + esc(c.subtitle) + '</p>' +
        '<p class="cx-os-sum">' + esc(c.summary) + '</p>' +
        '<div class="cx-os-actions">' + runBtn + '<a class="cx-btn-link" href="' + esc(c.scheduleHref) + '">' + esc(c.scheduleLabel) + '</a></div></article>';
    }).join('');
    return '<h3 class="cx-section">Daily Oversight</h3><div class="cx-oversight" id="cxOversight">' + items + '</div>' + oversightOutHtml();
  }
  function runOversightCard(kind) {
    if (oversightBusy) return;
    oversightBusy = kind;
    render();
    api('POST', '/context/oversight/' + encodeURIComponent(kind)).then(function (r) {
      oversightOut = r;
      oversightBusy = '';
      if (kind === 'cost-watch') return reload();
      render();
    }).catch(function (err) {
      oversightBusy = '';
      banner = { kind: 'error', title: 'Could not run ' + kind, detail: err.message };
      render();
    });
  }
  function loadCoverage() {
    return api('GET', '/context/coverage').then(function (data) { cover = data.areas || []; });
  }
  var COVER = { covered: ['ok', 'Covered'], partial: ['warn', 'Partly'], missing: ['bad', 'Missing'], not_relevant: ['', 'Not relevant'] };
  function coverageHtml() {
    if (!cover.length) return '';
    var count = function (n, one, many) { return n ? n + ' ' + (n === 1 ? one : many) : ''; };
    var rows = cover.map(function (a) {
      var st = COVER[a.level];
      var feeds = function (k) { return a.sources.filter(function (x) { return x.feeds === k; }).length; };
      var has = [count(feeds('metrics'), 'metrics source', 'metrics sources'), count(feeds('notes'), 'notes source', 'notes sources'), count(feeds('data'), 'data source', 'data sources'), count(a.checks, 'check', 'checks'), count(a.targets, 'target', 'targets'), count(a.plans, 'plan', 'plans'), count(a.documents, 'document', 'documents')].filter(Boolean);
      var guessed = a.sources.some(function (x) { return x.guessed; }) ? ' (some placed by a guess: set a source&rsquo;s area with Edit)' : '';
      var off = a.level === 'not_relevant';
      return '<div class="cx-cover-row"><div><b>' + esc(a.label) + '</b> <span class="cx-chip ' + st[0] + '">' + st[1] + '</span>' +
        '<div class="cx-url">' + (a.owners.length ? 'Owner: ' + esc(a.owners.join(', ')) + ' &middot; ' : '') + (has.length ? esc(has.join(', ')) : 'Nothing yet') + guessed + '</div></div>' +
        '<div class="cx-actions">' + (off ? '<button type="button" class="cx-link" data-cov-on="' + esc(a.id) + '">It applies</button>'
          : (a.gaps.length && builder.enabled ? '<button type="button" class="cx-link" data-cov-ask="' + esc(a.id) + '">Ask Context Builder</button>' : '') + '<button type="button" class="cx-link" data-cov-skip="' + esc(a.id) + '">Not relevant</button>') + '</div>' +
        (!off && a.gaps.length ? '<div class="gaps">Missing: ' + esc(a.gaps.join('; ')) + '.</div>' : '') + '</div>';
    });
    var relevant = cover.filter(function (a) { return a.level !== 'not_relevant'; });
    var done = relevant.filter(function (a) { return a.level === 'covered'; }).length;
    return '<h3 class="cx-section">Coverage: ' + done + ' of ' + relevant.length + ' areas covered</h3>' +
      '<p class="cx-lead">Complete context covers every area of the work, not only the ones easiest to connect; mark an area Not relevant when it doesn&rsquo;t apply. An area is covered when someone owns it, something brings in its numbers or rows, and a target says what good is.</p>' +
      '<div class="cx-cover">' + rows.join('') + '</div>';
  }
  function attentionRow(title, chip, line, go, label) {
    return '<div class="cx-cover-row"><div><b>' + title + '</b> ' + chip + '<div class="cx-url">' + line + '</div></div><div class="cx-actions"><button type="button" class="cx-link" data-go="' + go + '">' + label + '</button></div></div>';
  }
  function heroHtml() {
    var form = builder.enabled
      ? (builder.ready
          ? '<form class="cx-hero-form" id="cxHeroForm"><input id="cxHeroInput" maxlength="2000" placeholder="e.g. We run a SaaS using Stripe, GitHub and Linear. Watch for duplicate charges and churn."><button type="submit" class="primary">Ask Context Builder</button></form>'
          : '<p class="hint">Context Builder needs a model key first. <a href="/config?section=models">Add any provider API key under Models</a> &mdash; no agent required.</p>')
      : '';
    return '<section class="cx-hero"><h2>Set up your workspace context in 2 minutes</h2>' +
      '<p>Tell Context Builder what you do and which tools you use: it discovers read-only API feeds, checks and targets for you to approve. Or drop any CSV or .txt / .md document anywhere on this page.</p>' +
      form +
      '<div class="cx-hero-quick"><span>Or start manually:</span>' +
      '<button type="button" data-hero-action="profile">Write profile</button>' +
      '<button type="button" data-hero-action="source">Connect an app</button>' +
      '<button type="button" data-hero-action="file">Upload CSV / doc</button>' +
      '<button type="button" data-hero-action="teach">Teach a fact</button></div></section>';
  }
  function renderOverview() {
    var drafts = allDrafts();
    var nDrafts = drafts.sources.length + drafts.checks.length + drafts.targets.length + drafts.plans.length;
    var ready = readyDrafts(drafts);
    var nReady = ready.sources.length + ready.checks.length + ready.targets.length + ready.plans.length;
    var rows = [];
    targets.filter(function (t) { return !t.draft && (t.status === 'off_track' || t.status === 'at_risk'); }).forEach(function (t) {
      var st = STATUS[t.status];
      rows.push(attentionRow(esc(t.name), '<span class="cx-chip ' + st[0] + '">' + st[1] + '</span>', esc(t.metric) + ': ' + esc(t.rule) + (t.current ? '; heading for about ' + amount(t, t.current.projected) : ''), 'targets', 'Goals &amp; People'));
    });
    plans.filter(function (p) { return !p.draft && (p.state === 'overdue' || p.state === 'due_soon' || p.state === 'to_review'); }).forEach(function (p) {
      var st = PLAN_STATE[p.state];
      rows.push(attentionRow(esc(p.name), '<span class="cx-chip ' + st[0] + '">' + st[1] + '</span>', (p.due ? dueText(p) : '') + (p.owner ? ' Owner: ' + esc(p.owner) + '.' : ' No owner.') + (p.amount !== undefined ? ' ' + moneyText(p.amount, p.unit) + ' at stake.' : ''), 'plans', 'Goals &amp; People'));
    });
    checks.filter(function (c) { return !c.draft && c.lastRun && c.lastRun.ok && c.lastRun.found; }).forEach(function (c) {
      var r = c.lastRun;
      rows.push(attentionRow(esc(c.name), '<span class="cx-chip warn">' + r.found + ' found' + (r.amount ? ' &middot; ' + checkMoney(c, r.amount) : '') + '</span>', esc((r.text || '').slice(0, 220)), 'checks', 'Live Data'));
    });
    var empty = !sources.length && !people.length && !targets.length && !docs.length && !plans.length && !profile.about;
    var lead = '<p class="cx-lead">What needs you right now, and how much of the work your agents can see. Everything lives across three tabs: <b>Goals &amp; People</b> (about, owners, targets, plans), <b>Live Data</b> (metrics, live records, checks) and <b>Memory &amp; Docs</b> (library, dated notes).</p>';
    var start = empty ? heroHtml() : '';
    var approvals = nDrafts
      ? '<div class="cx-row" style="margin-top:4px"><h3 class="cx-section" style="margin:0">Waiting for your approval (' + nDrafts + ')</h3><span class="le-topbar-gap"></span>' +
        (nReady ? '<button type="button" class="primary" data-approve-all>Approve all ready (' + nReady + ')</button>' : '') + '</div>' +
        '<div class="cx-sources">' + drafts.sources.map(draftHtml).join('') + drafts.checks.map(checkHtml).join('') + drafts.targets.map(targetHtml).join('') + drafts.plans.map(planHtml).join('') + '</div>'
      : '';
    var needs = rows.length
      ? '<h3 class="cx-section">Needs you</h3><div class="cx-cover">' + rows.join('') + '</div>'
      : (!empty && !nDrafts ? '<h3 class="cx-section">Needs you</h3><p class="hint">Nothing needs you right now.</p>' : '');
    page.innerHTML = bannerHtml() + lead + start + approvals + oversightHtml() + needs + coverageHtml();
  }
  function approveAllReady(btn) {
    var ready = readyDrafts(allDrafts());
    var steps = [];
    ready.sources.forEach(function (s) { steps.push({ name: s.name, url: '/context/sources/' + s.id + '/approve' }); });
    ready.checks.forEach(function (c) { steps.push({ name: c.name, url: '/context/checks/' + c.id + '/approve' }); });
    ready.targets.forEach(function (t) { steps.push({ name: t.name, url: '/context/targets/' + t.id + '/approve' }); });
    ready.plans.forEach(function (p) { steps.push({ name: p.name, url: '/context/plans/' + p.id + '/approve' }); });
    if (!steps.length) return;
    btn.disabled = true;
    btn.textContent = 'Approving ' + steps.length + '…';
    var ok = 0;
    var errs = [];
    steps.reduce(function (p, item) {
      return p.then(function () {
        return api('POST', item.url).then(function () { ok += 1; }).catch(function (err) { errs.push(item.name + ': ' + err.message); });
      });
    }, Promise.resolve()).then(function () {
      banner = errs.length
        ? { kind: 'error', title: 'Approved ' + ok + ' of ' + steps.length, detail: errs.slice(0, 2).join('; ') }
        : { kind: 'info', title: 'Approved ' + ok + (ok === 1 ? ' item' : ' items'), detail: 'Everything ready is now live.' };
      return reload();
    });
  }
  function setCoverage(id, relevant) {
    var off = cover.filter(function (a) { return a.level === 'not_relevant' && a.id !== id; }).map(function (a) { return a.id; });
    if (!relevant) off.push(id);
    return api('PUT', '/context/coverage', { notRelevant: off }).then(function (data) { cover = data.areas || cover; render(); });
  }

  var tdlg = document.getElementById('cxTarget');
  function openTarget(t) {
    editingTarget = t || null;
    document.getElementById('cxTargetTitle').textContent = t ? 'Edit target' : 'Add a target';
    var msel = document.getElementById('cxGMetric');
    var names = metrics.map(function (m) { return m.metric; });
    if (t && names.indexOf(t.metric) < 0) names.unshift(t.metric);
    msel.innerHTML = names.length ? names.map(function (n) { return '<option value="' + esc(n) + '">' + esc(n) + '</option>'; }).join('') : '<option value="">No metrics yet</option>';
    msel.value = t ? t.metric : (names[0] || '');
    document.getElementById('cxGGoal').innerHTML = '<option value="">None</option>' + goals.map(function (g) { return '<option value="' + esc(g.id) + '">' + esc(g.goal.length > 80 ? g.goal.slice(0, 79) + '…' : g.goal) + '</option>'; }).join('');
    document.getElementById('cxGName').value = t ? t.name : '';
    document.getElementById('cxGPart').value = t && t.part ? t.part : '';
    document.getElementById('cxGDir').value = t ? t.direction : 'at_least';
    document.getElementById('cxGValue').value = t ? t.value : '';
    document.getElementById('cxGUnit').value = t && t.unit ? t.unit : '';
    document.getElementById('cxGPeriod').value = t ? t.period : 'week';
    document.getElementById('cxGAgg').value = t ? t.aggregate : 'sum';
    document.getElementById('cxGGoal').value = t && t.goalId ? t.goalId : '';
    document.getElementById('cxGNote').value = t && t.note ? t.note : '';
    document.getElementById('cxTargetFoot').textContent = '';
    tdlg.showModal();
    document.getElementById('cxGName').focus();
  }
  document.getElementById('cxTargetForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var val = function (id) { return document.getElementById(id).value.trim(); };
    var body = { name: val('cxGName'), metric: val('cxGMetric'), direction: val('cxGDir'), value: val('cxGValue') === '' ? null : Number(val('cxGValue')), period: val('cxGPeriod'), aggregate: val('cxGAgg') };
    ['part', 'unit', 'goalId', 'note'].forEach(function (k) {
      var v = val({ part: 'cxGPart', unit: 'cxGUnit', goalId: 'cxGGoal', note: 'cxGNote' }[k]);
      if (v) body[k] = v; else if (editingTarget) body[k] = null;
    });
    var save = editingTarget ? api('PUT', '/context/targets/' + editingTarget.id, body) : api('POST', '/context/targets', body);
    save.then(function () { tdlg.close(); return reload(); }).catch(function (err) { document.getElementById('cxTargetFoot').textContent = err.message; });
  });

  // ---- Checks ----
  function loadSavedKeys() {
    return api('GET', '/config/keys').then(function (data) { savedKeys = data.keys || []; }).catch(function () { savedKeys = []; });
  }
  function loadChecks() {
    return api('GET', '/context/checks').then(function (data) { checks = data.checks || []; });
  }
  var CHECK_TYPES = {
    duplicates: ['Duplicates', 'The same charge more than once within a few days'],
    unused: ['Unused', 'Seats, licences or subscriptions not used for a while'],
    increases: ['Price rises', 'A vendor charging more than the time before'],
    recurring: ['Recurring', 'Everything charged every month, with its cost'],
    over_limit: ['Over a limit', 'Rows that break a rule: a refund over 200, a discount over 20%']
  };
  function checkMoney(c, n) {
    var cur = ['$', '€', '£', '¥'].indexOf(c.unit) >= 0;
    var v = Number(n).toLocaleString(undefined, cur && Math.round(n) !== n ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 2 });
    return cur ? c.unit + v : v + (c.unit ? ' ' + esc(c.unit) : '');
  }
  function checkHtml(c) {
    var src = sources.filter(function (x) { return x.id === c.sourceId; })[0];
    var r = c.lastRun;
    var last = r ? (r.ok ? '<p class="cx-last">' + esc(ago(r.at)) + ': ' + esc(r.text || '') + '</p>' : '<p class="cx-last bad">' + esc(ago(r.at)) + ': ' + esc(r.error || 'failed') + '</p>') : '<p class="cx-last">Not run yet' + (c.nextRunAt ? '; first run ' + esc(new Date(c.nextRunAt).toLocaleString()) : '') + '.</p>';
    var found = r && r.ok ? (r.found ? '<span class="cx-chip warn">' + r.found + ' found' + (r.amount ? ' &middot; ' + checkMoney(c, r.amount) : '') + '</span>' : '<span class="cx-chip ok">Nothing found</span>') : '';
    if (c.draft) {
      var srcMissingKey = !!(src && src.draft && sourceBlocked(src));
      var srcReadyDraft = !!(src && src.draft && !srcMissingKey);
      var srcNote = srcMissingKey ? (src && src.kind === 'mcp' ? ' (sign in to its app first)' : ' (add key to its source first)') : (srcReadyDraft ? ' (approves its source too)' : '');
      return '<article class="cx-source is-draft"><div class="cx-source-head"><div><div class="cx-source-name">' + esc(c.name) + '</div><div class="rule cx-msrc">' + esc(CHECK_TYPES[c.type][0]) + ' in ' + esc(src ? src.name : 'a removed source') + srcNote + '</div></div><span class="cx-chip">Proposed</span></div>' +
        '<p class="cx-why">' + esc(c.draft.reason) + '</p>' + (c.draft.preview ? '<p class="cx-would">Would find today: ' + esc(c.draft.preview) + '</p>' : '') +
        '<div class="cx-draft-actions"><button type="button" class="primary" data-capprove="' + esc(c.id) + '"' + (srcMissingKey ? ' disabled title="Connect or add key to its source first"' : (srcReadyDraft ? ' title="Approves its source and runs this check"' : '')) + '>' + (srcReadyDraft ? 'Approve (+ source)' : 'Approve') + '</button><button type="button" data-cedit="' + esc(c.id) + '">Edit</button><button type="button" class="cx-link danger" data-cdel-yes="' + esc(c.id) + '">Discard</button></div></article>';
    }
    return '<article class="cx-source' + (c.enabled ? '' : ' is-off') + '"><div class="cx-source-head"><div><div class="cx-source-name">' + esc(c.name) + '</div><div class="rule cx-msrc">' + esc(CHECK_TYPES[c.type][0]) + ' in ' + esc(src ? src.name : 'a removed source') + '</div></div>' +
      '<button type="button" class="le-switch" role="switch" aria-checked="' + (c.enabled ? 'true' : 'false') + '" aria-label="On" data-ctoggle="' + esc(c.id) + '"></button></div>' +
      '<div class="cx-tags"><span class="cx-chip kind">Check &rarr; Notes</span><span class="cx-chip">' + (c.every === '1d' ? 'Daily' : 'Mondays') + ' at ' + esc(c.at) + '</span>' + found + '</div>' + last +
      (confirming === c.id
        ? '<div class="cx-actions">Remove this check? Its notes stay. <button type="button" class="cx-link danger" data-cdel-yes="' + esc(c.id) + '">Remove</button><button type="button" class="cx-link" data-del-no>Keep</button></div>'
        : '<div class="cx-actions"><button type="button" class="cx-link" data-crun="' + esc(c.id) + '">Run now</button><button type="button" class="cx-link" data-cedit="' + esc(c.id) + '">Edit</button><button type="button" class="cx-link danger" data-cdel="' + esc(c.id) + '">Remove</button></div>') + '</article>';
  }
  function checksHtml() {
    var recordSources = sources.filter(function (x) { return x.mode === 'records' && !x.draft; });
    var head = '<div class="cx-block-head"><h2>Checks</h2><span class="le-topbar-gap"></span>' + (recordSources.length ? '<button type="button" data-cadd>+ Add check</button>' : '') + '</div>' +
      '<p class="cx-lead">Rules that look for money leaking and work slipping in your records, on a schedule, with no model: each writes what it finds as a note on <button type="button" class="cx-link" data-go="notes">Memory &amp; Docs</button>, with its amount and the rows behind it.</p>';
    var live = checks.filter(function (c) { return !c.draft; });
    var waiting = checks.length - live.length;
    var body = !live.length
      ? (waiting ? '<p class="hint">' + waiting + ' proposed, waiting on <button type="button" class="cx-link" data-go="overview">Overview</button>.</p>' : '') + '<div class="cx-empty"><span>' + (recordSources.length ? 'No checks yet. Add one: duplicate payments, unused seats, price rises, recurring charges, or rows over a limit.' : 'Checks read records: add some first (an API&rsquo;s list of payments or seats, or drop a bank CSV onto this page).') + '</span></div>'
      : (waiting ? '<p class="hint">' + waiting + ' more proposed, waiting on <button type="button" class="cx-link" data-go="overview">Overview</button>.</p>' : '') + '<div class="cx-sources">' + live.map(checkHtml).join('') + '</div>';
    return '<section class="cx-block" id="cx-sec-checks">' + head + body + '</section>';
  }
  var cdlg = document.getElementById('cxCheck');
  function syncCheckType() {
    var t = document.getElementById('cxCType').value;
    document.getElementById('cxCTypeHint').textContent = CHECK_TYPES[t][1];
    var show = function (id, on) { document.getElementById(id).hidden = !on; };
    show('cxCKeysWrap', t !== 'unused' && t !== 'over_limit');
    show('cxCRuleWrap', t === 'over_limit');
    show('cxCDaysWrap', t === 'duplicates' || t === 'unused');
    show('cxCPercentWrap', t === 'increases');
    show('cxCCostWrap', t === 'unused');
    document.getElementById('cxCKeysK').textContent = t === 'duplicates' ? 'Copies share' : 'Per';
    document.getElementById('cxCKeys').placeholder = t === 'duplicates' ? 'Fields, e.g. vendor, amount' : 'One field, e.g. vendor';
    document.getElementById('cxCDateK').textContent = t === 'unused' ? 'Last used' : 'Date';
    document.getElementById('cxCDaysK').textContent = t === 'unused' ? 'Unused for (days)' : 'Within (days)';
  }
  document.getElementById('cxCType').addEventListener('change', syncCheckType);
  function loadCheckFields() {
    var id = document.getElementById('cxCSource').value;
    var list = document.getElementById('cxCFieldList');
    var hint = document.getElementById('cxCFieldsHint');
    list.innerHTML = '';
    if (!id) return;
    hint.textContent = 'Reading its fields…';
    api('GET', '/context/sources/' + id + '/fields').then(function (r) {
      list.innerHTML = r.fields.map(function (f) { return '<option value="' + esc(f.field) + '">' + esc(f.type + ', e.g. ' + f.sample) + '</option>'; }).join('');
      hint.textContent = r.rows + ' rows; its fields: ' + r.fields.slice(0, 14).map(function (f) { return f.field; }).join(', ') + (r.fields.length > 14 ? '…' : '') + '.';
    }).catch(function (err) { hint.textContent = 'Couldn' + String.fromCharCode(8217) + 't read it: ' + err.message; });
  }
  document.getElementById('cxCSource').addEventListener('change', loadCheckFields);
  function openCheck(c, sourceId) {
    editingCheck = c || null;
    var recordSources = sources.filter(function (x) { return x.mode === 'records' && !x.draft; });
    document.getElementById('cxCheckTitle').textContent = c ? 'Edit check' : 'Add a check';
    document.getElementById('cxCSource').innerHTML = recordSources.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.name) + '</option>'; }).join('');
    var v = function (id, val) { document.getElementById(id).value = val === undefined || val === null ? '' : val; };
    v('cxCName', c ? c.name : '');
    v('cxCType', c ? c.type : 'duplicates');
    v('cxCSource', c ? c.sourceId : (sourceId || (recordSources[0] ? recordSources[0].id : '')));
    v('cxCKeys', c && c.keyFields ? c.keyFields.join(', ') : '');
    v('cxCAmount', c ? c.amountField : '');
    v('cxCDate', c ? c.dateField : '');
    v('cxCDays', c ? c.days : '');
    v('cxCPercent', c ? c.percent : '');
    v('cxCCost', c ? c.costEach : '');
    var w = c && c.where && c.where[0];
    v('cxCRuleField', w ? w.field : '');
    v('cxCRuleOp', w ? w.op : '>');
    v('cxCRuleValue', w ? w.value : '');
    v('cxCShow', c && c.showFields ? c.showFields.join(', ') : '');
    v('cxCUnit', c ? c.unit : '$');
    v('cxCEvery', c ? c.every : '7d');
    v('cxCAt', c ? c.at : '07:00');
    document.getElementById('cxCheckFoot').textContent = '';
    syncCheckType();
    loadCheckFields();
    cdlg.showModal();
  }
  document.getElementById('cxCheckForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var val = function (id) { return document.getElementById(id).value.trim(); };
    var t = val('cxCType');
    var body = { name: val('cxCName'), type: t, sourceId: val('cxCSource'), every: val('cxCEvery'), at: val('cxCAt') || '07:00', unit: val('cxCUnit') || null };
    if (t !== 'unused' && t !== 'over_limit') body.keyFields = tagsOf(val('cxCKeys'));
    if (val('cxCAmount')) body.amountField = val('cxCAmount'); else if (editingCheck) body.amountField = null;
    if (val('cxCDate')) body.dateField = val('cxCDate'); else if (editingCheck) body.dateField = null;
    if (t === 'duplicates' || t === 'unused') { if (val('cxCDays')) body.days = Number(val('cxCDays')); else if (editingCheck) body.days = null; }
    if (t === 'increases') { if (val('cxCPercent')) body.percent = Number(val('cxCPercent')); else if (editingCheck) body.percent = null; }
    if (t === 'unused') { if (val('cxCCost')) body.costEach = Number(val('cxCCost')); else if (editingCheck) body.costEach = null; }
    if (t === 'over_limit') {
      var raw = val('cxCRuleValue');
      body.where = [{ field: val('cxCRuleField'), op: val('cxCRuleOp'), value: raw !== '' && !isNaN(Number(raw)) ? Number(raw) : raw }];
    }
    var show = tagsOf(val('cxCShow'));
    if (show.length) body.showFields = show; else if (editingCheck) body.showFields = [];
    var save = editingCheck ? api('PUT', '/context/checks/' + editingCheck.id, body) : api('POST', '/context/checks', body);
    save.then(function (r) {
      cdlg.close();
      // A new check runs once at once, so it shows what it finds.
      return (editingCheck ? Promise.resolve() : api('POST', '/context/checks/' + r.check.id + '/run')).then(reload);
    }).catch(function (err) { document.getElementById('cxCheckFoot').textContent = err.message; });
  });

  function render() {
    document.querySelectorAll('[data-view]').forEach(function (b) { b.setAttribute('aria-selected', b.getAttribute('data-view') === view ? 'true' : 'false'); });
    var drafts = allDrafts();
    var nDrafts = drafts.sources.length + drafts.checks.length + drafts.targets.length + drafts.plans.length;
    var badge = document.getElementById('cxDraftBadge');
    if (badge) { badge.hidden = !nDrafts; badge.textContent = nDrafts ? String(nDrafts) : ''; }
    document.getElementById('cxSearchWrap').hidden = view !== 'memory';
    document.getElementById('cxBuild').hidden = !builder.enabled;
    if (view === 'goals') renderGoals(); else if (view === 'data') renderData(); else if (view === 'memory') renderMemory(); else renderOverview();
  }
  function reload() {
    return Promise.all([loadNotes(), loadSources(), loadRecipes(), loadAccess(), loadOversight(), loadMetrics(), loadTargets(), loadChecks(), loadSavedKeys(), loadPeople(), loadPlans(), loadLibrary(), loadCoverage()]).then(function () {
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
      openBuilder();
      sendToBuilder(text);
    }
  });
  page.addEventListener('click', function (e) {
    var row = e.target.closest('tr[data-metric]');
    if (row) { showMetric(row.getAttribute('data-metric')); return; }
    var t = e.target.closest('button');
    if (!t) return;
    if (t.hasAttribute('data-go')) { goTo(t.getAttribute('data-go')); return; }
    var id;
    if ((id = t.getAttribute('data-jump'))) { scrollToAnchor(id); return; }
    if (t.hasAttribute('data-banner-close')) { banner = null; render(); return; }
    if ((id = t.getAttribute('data-cadd-src'))) { openCheck(null, id); return; }
    if (t.hasAttribute('data-doc-add')) { openDoc(null); return; }
    if (t.hasAttribute('data-teach-add')) { openTeach(); return; }
    if (t.hasAttribute('data-quick-file')) { document.getElementById('cxQuickFile').click(); return; }
    if ((id = t.getAttribute('data-hero-action'))) {
      if (id === 'profile') { editingProfile = true; goTo('profile'); var pa = document.getElementById('cxPAbout'); if (pa) pa.focus(); }
      else if (id === 'source') openSource(null, 'fields');
      else if (id === 'file') document.getElementById('cxQuickFile').click();
      else if (id === 'teach') openTeach();
      return;
    }
    if (t.hasAttribute('data-approve-all')) { approveAllReady(t); return; }
    if ((id = t.getAttribute('data-os-run'))) { runOversightCard(id); return; }
    if (t.hasAttribute('data-os-close')) { oversightOut = null; render(); return; }
    if (t.hasAttribute('data-os-save') && oversightOut) {
      t.disabled = true; t.textContent = 'Saving…';
      var plain = String(oversightOut.markdown || '').replace(/[*#]+/g, '').split(String.fromCharCode(96)).join('').trim().slice(0, 980);
      api('POST', '/context/notes', { kind: 'review', text: (oversightOut.title + ': ' + plain).slice(0, 995), about: ['oversight:' + oversightOut.kind], date: today() })
        .then(function () {
          banner = { kind: 'info', title: 'Saved to Notes', detail: oversightOut.title + ' is now searchable by agents on Memory & Docs.' };
          return reload();
        })
        .catch(function (err) { t.disabled = false; t.textContent = err.message; });
      return;
    }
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
      var kept = note ? note.about.filter(function (x) { return x.indexOf('source:src_') === 0; }) : [];
      api('PUT', '/context/notes/' + id, { text: box.querySelector('[data-edit-text]').value, about: kept.concat(tagsOf(box.querySelector('[data-edit-tags]').value)) })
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
    if (t.hasAttribute('data-cadd')) { openCheck(null); return; }
    if ((id = t.getAttribute('data-capprove'))) {
      t.disabled = true; t.textContent = 'Approving…';
      api('POST', '/context/checks/' + id + '/approve').then(reload).catch(function (err) { t.disabled = false; t.textContent = err.message; });
      return;
    }
    if ((id = t.getAttribute('data-tapprove'))) {
      t.disabled = true;
      api('POST', '/context/targets/' + id + '/approve').then(reload).catch(function (err) { t.disabled = false; t.textContent = err.message; });
      return;
    }
    if ((id = t.getAttribute('data-ctoggle'))) {
      var con = t.getAttribute('aria-checked') !== 'true';
      api('PUT', '/context/checks/' + id, { enabled: con }).then(reload);
      return;
    }
    if ((id = t.getAttribute('data-cedit'))) { openCheck(checks.filter(function (x) { return x.id === id; })[0]); return; }
    if ((id = t.getAttribute('data-cdel'))) { confirming = id; render(); return; }
    if ((id = t.getAttribute('data-cdel-yes'))) { api('DELETE', '/context/checks/' + id).then(function () { confirming = ''; return reload(); }); return; }
    if ((id = t.getAttribute('data-crun'))) {
      t.disabled = true; t.textContent = 'Running…';
      api('POST', '/context/checks/' + id + '/run').then(reload).catch(function (err) { t.textContent = err.message; });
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
    if ((id = t.getAttribute('data-cov-skip'))) { setCoverage(id, false); return; }
    if ((id = t.getAttribute('data-cov-on'))) { setCoverage(id, true); return; }
    if ((id = t.getAttribute('data-cov-ask'))) {
      var area = cover.filter(function (x) { return x.id === id; })[0];
      if (!panel.open) openBuilder();
      say.value = 'Help me cover ' + area.label.toLowerCase() + '. It is missing: ' + area.gaps.join('; ') + '.';
      say.focus();
      return;
    }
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
    else if (what === 'source') openSource(null, 'fields');
    else if (what === 'file') document.getElementById('cxQuickFile').click();
    else if (what === 'doc') openDoc(null);
    else if (what === 'plan') openPlan(null);
    else if (what === 'person') openPerson(null);
  });

  function friendlyFileName(name, fallback) {
    var base = String(name || '').replace(/[.][a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim();
    return (base || fallback).slice(0, 60);
  }
  function ingestFile(file) {
    if (!file) return;
    var lower = String(file.name || '').toLowerCase();
    var isCsv = lower.slice(-4) === '.csv' || file.type === 'text/csv';
    var isDoc = lower.slice(-4) === '.txt' || lower.slice(-3) === '.md' || file.type === 'text/plain' || file.type === 'text/markdown';
    if (isCsv) {
      if (file.size > 5000000) { banner = { kind: 'error', title: 'CSV too large', detail: 'Uploads can be up to 5 MB.' }; render(); return; }
      var name = friendlyFileName(file.name, 'Uploaded CSV');
      file.text().then(function (csv) {
        return api('POST', '/context/sources/upload', { name: name, csv: csv });
      }).then(function (r) {
        banner = { kind: 'csv', title: 'Uploaded ' + r.source.name, detail: fmt(r.source.rows || 0) + ' rows saved as live Records.', sourceId: r.source.id };
        return reload().then(function () { goTo('data', 'cx-sec-records'); });
      }).catch(function (err) {
        banner = { kind: 'error', title: 'Upload failed', detail: err.message };
        render();
      });
      return;
    }
    if (isDoc) {
      if (file.size > 300000) { banner = { kind: 'error', title: 'Document too large', detail: 'Library documents can be up to 300,000 characters.' }; render(); return; }
      file.text().then(function (text) {
        openDoc(null, { title: friendlyFileName(file.name, 'Document'), text: text });
      });
      return;
    }
    banner = { kind: 'error', title: 'Unsupported file type', detail: 'Drop a .csv (for Records) or .txt / .md file (for Library). For a PDF, copy its text and paste into Add document.' };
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
    document.getElementById('cxTKind').value = 'fact';
    document.getElementById('cxTTags').value = '';
    document.getElementById('cxTDate').value = today();
    document.getElementById('cxTLink').value = '';
    document.getElementById('cxTeachFoot').textContent = '';
    teach.showModal();
    document.getElementById('cxTText').focus();
  }
  document.getElementById('cxTeachForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var body = { kind: document.getElementById('cxTKind').value, text: document.getElementById('cxTText').value, about: tagsOf(document.getElementById('cxTTags').value), date: document.getElementById('cxTDate').value };
    var link = document.getElementById('cxTLink').value.trim();
    if (link) body.link = link;
    api('POST', '/context/notes', body).then(function () { teach.close(); kindFilter = ''; return reload(); })
      .catch(function (err) { document.getElementById('cxTeachFoot').textContent = err.message; });
  });

  // ---- Add or edit a source (Recipes & MCP bridge first; raw JSON API under Advanced) ----
  var dlg = document.getElementById('cxSource');
  var authSel = document.getElementById('cxSAuth');
  var everySel = document.getElementById('cxSEvery');
  var mcpAppSel = document.getElementById('cxSMcpApp');
  var mcpToolSel = document.getElementById('cxSMcpTool');
  var apiAdv = document.getElementById('cxSApiAdv');

  function renderSourcePicker() {
    var appsBox = document.getElementById('cxSMcpApps');
    var appsHint = document.getElementById('cxSMcpAppsHint');
    if (mcpApps.length) {
      appsBox.innerHTML = mcpApps.map(function (a) {
        var dot = '<span class="cx-dot' + (a.keySet ? '' : ' warn') + '"></span>';
        return '<button type="button" class="cx-recipe" data-mcp-app="' + esc(a.ability) + '">' + dot + esc(a.title) + (a.keySet ? '' : ' (sign in)') + '</button>';
      }).join('');
      appsHint.innerHTML = 'Pick a connected app to read it via MCP (read-only, reuses your OAuth sign-in). Manage apps on <a href="/config?section=apps">Apps &amp; Abilities</a>.';
    } else {
      appsBox.innerHTML = '';
      appsHint.innerHTML = 'No MCP apps connected yet &mdash; <a href="/config?section=apps">connect Stripe, Linear, Notion, GitHub &amp; 70+ apps with 1-click OAuth</a>, then pick them here without API keys.';
    }
    var recBox = document.getElementById('cxSRecipes');
    recBox.innerHTML = recipeList.map(function (r) {
      var dot = r.connected ? '<span class="cx-dot' + (r.keySet ? '' : ' warn') + '" title="Connected via MCP"></span>' : '';
      return '<button type="button" class="cx-recipe" data-recipe="' + esc(r.id) + '" title="' + esc(r.description) + '">' + dot + esc(r.title) + '</button>';
    }).join('');
  }
  function markPickerSelection(recipeId, mcpAbility) {
    document.querySelectorAll('#cxSRecipes [data-recipe]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-recipe') === recipeId ? 'true' : 'false');
    });
    document.querySelectorAll('#cxSMcpApps [data-mcp-app]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-mcp-app') === mcpAbility ? 'true' : 'false');
    });
  }
  function syncMcpToolDesc() {
    var ability = mcpAppSel.value;
    var toolName = mcpToolSel.value;
    var list = mcpToolsByApp[ability] || [];
    var info = list.filter(function (t) { return t.name === toolName; })[0];
    document.getElementById('cxSMcpToolDesc').textContent = info && info.description
      ? info.description + ' (read-only MCP tool)'
      : 'Only read-only MCP tools are shown; Context sources never write or delete data.';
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
  function fillMcpAppSelect(selectedAbility) {
    var list = mcpApps.slice();
    if (selectedAbility && !list.some(function (a) { return a.ability === selectedAbility; })) {
      list.push({ ability: selectedAbility, title: selectedAbility, keySet: false });
    }
    mcpAppSel.innerHTML = list.length
      ? list.map(function (a) { return '<option value="' + esc(a.ability) + '">' + esc(a.title) + (a.keySet ? '' : ' (needs sign-in)') + '</option>'; }).join('')
      : '<option value="">No connected MCP apps</option>';
    if (selectedAbility) mcpAppSel.value = selectedAbility;
  }
  function loadMcpToolsFor(ability, preferTool, preferNames, preferWords, fresh) {
    var desc = document.getElementById('cxSMcpToolDesc');
    if (!ability) { mcpToolSel.innerHTML = '<option value="">Pick a connected app first</option>'; return; }
    mcpToolSel.innerHTML = '<option value="">Loading read-only tools…</option>';
    desc.textContent = 'Reading available read-only tools from ' + mcpAppTitle(ability) + '…';
    api('GET', '/context/mcp/' + encodeURIComponent(ability) + '/tools' + (fresh ? '?fresh=1' : '')).then(function (data) {
      var tools = data.tools || [];
      mcpToolsByApp[ability] = tools;
      if (mcpAppSel.value !== ability) return;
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
      if (mcpAppSel.value !== ability) return;
      mcpToolSel.innerHTML = preferTool ? '<option value="' + esc(preferTool) + '">' + esc(preferTool) + '</option>' : '<option value="">Could not load tools</option>';
      desc.textContent = err.message;
    });
  }
  function selectMcpApp(ability, recipe) {
    sourceKind = 'mcp';
    activeRecipe = recipe || null;
    markPickerSelection(recipe ? recipe.id : '', ability);
    var app = mcpApps.filter(function (a) { return a.ability === ability; })[0];
    fillMcpAppSelect(ability);
    apiAdv.open = false;
    var callout = document.getElementById('cxSRecipeCallout');
    if (app && !app.keySet) {
      callout.hidden = false;
      callout.innerHTML = '<span><b>' + esc(app.title) + '</b> is connected but needs sign-in.</span> <a href="/config?section=apps">Sign in on Apps &amp; Abilities &rarr;</a>';
    } else {
      callout.hidden = true;
      callout.innerHTML = '';
    }
    document.getElementById('cxSRecipeHint').textContent = recipe ? recipe.hint : ('Reads directly from ' + mcpAppTitle(ability) + ' via MCP — pick a read-only tool below and press Test.');
    document.getElementById('cxSName').value = recipe ? recipe.title : (app ? app.title : ability);
    var mode = recipe ? recipe.mode : 'records';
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
    loadMcpToolsFor(ability, '', recipe && recipe.mcpTools, recipe && recipe.toolMatch, false);
  }
  function applyApiFallback(recipe) {
    var apiCfg = recipe.api;
    if (!apiCfg) return;
    sourceKind = 'api';
    activeRecipe = recipe;
    markPickerSelection(recipe.id, '');
    document.getElementById('cxSRecipeCallout').hidden = true;
    document.getElementById('cxSRecipeHint').textContent = apiCfg.hint || recipe.hint;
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
    apiAdv.open = true;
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
    if (r.fileUpload) {
      sourceKind = 'file';
      markPickerSelection(r.id, '');
      document.getElementById('cxSRecipeCallout').hidden = true;
      document.getElementById('cxSRecipeHint').textContent = r.hint;
      document.querySelectorAll('input[name="cxSMode"]').forEach(function (x) { x.checked = x.value === 'records'; });
      apiAdv.open = false;
      syncMode();
      var fin = document.getElementById('cxSFile');
      if (fin && fin.scrollIntoView) fin.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (r.connected && r.ability) {
      selectMcpApp(r.ability, r);
      return;
    }
    if (r.appId) {
      markPickerSelection(r.id, '');
      var callout = document.getElementById('cxSRecipeCallout');
      callout.hidden = false;
      callout.innerHTML = '<span><b>' + esc(r.title) + '</b> works best via 1-click OAuth MCP.</span> ' +
        '<a href="/config?section=apps">Connect on Apps &amp; Abilities &rarr;</a>' +
        (r.api ? ' <button type="button" data-use-api-fallback>Or use direct API key</button>' : '');
      document.getElementById('cxSRecipeHint').textContent = r.description;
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
  apiAdv.addEventListener('toggle', function () {
    if (apiAdv.open && !editingSource && sourceKind !== 'api') {
      sourceKind = 'api';
      markPickerSelection('', '');
      document.getElementById('cxSRecipeCallout').hidden = true;
      syncMode();
    }
  });
  document.getElementById('cxSFile').addEventListener('change', function () {
    var f = this.files && this.files[0];
    if (f) {
      if (!editingSource) sourceKind = 'file';
      if (!document.getElementById('cxSName').value.trim()) {
        document.getElementById('cxSName').value = friendlyFileName(f.name, 'Uploaded CSV');
      }
      syncMode();
    }
  });
  function syncAuth() {
    var type = authSel.value;
    var nameIn = document.getElementById('cxSAuthName');
    var keyIn = document.getElementById('cxSKey');
    nameIn.hidden = type !== 'header' && type !== 'query';
    nameIn.placeholder = type === 'query' ? 'Parameter name, e.g. api_key' : 'Header name, e.g. x-api-key';
    var fromSel = document.getElementById('cxSKeyFrom');
    var borrowed = type === 'none' ? '' : fromSel.value;
    var saved = savedKeys.filter(function (k) { return k.name === borrowed; })[0];
    fromSel.hidden = type === 'none';
    keyIn.hidden = type === 'none' || !!borrowed;
    keyIn.placeholder = editingSource && editingSource.ownKey ? 'Saved; type a new one to replace it' : 'Key';
    document.getElementById('cxSKeyHint').innerHTML = type === 'none' ? 'For an API that needs no key.'
      : borrowed ? 'Uses the saved key ' + esc(borrowed) + (saved && saved.saved ? ', sent only to ' + esc(saved.sites.join(', ')) : '') + '. Manage keys on the <a href="/keys">Keys</a> page.'
      : (canSaveKeys ? 'Saved for this source only, never shown again. To reuse a key across sources, save it on the <a href="/keys">Keys</a> page.' : 'Saving a key needs the console protected by a sign-in (LOOPENGINE_ADMIN_AUTH).');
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
    document.getElementById('cxSFileWrap').hidden = mcp;
    document.getElementById('cxSFileHint').hidden = mcp;
    document.getElementById('cxSFileK').textContent = editingSource && editingSource.kind === 'file' ? 'Replace the file' : (file ? 'Upload CSV' : 'Or upload a CSV');
    document.getElementById('cxSModeWrap').hidden = file;
    document.getElementById('cxSApiAdvWrap').hidden = file || mcp;
    document.getElementById('cxSRecApi').hidden = mode !== 'records' || file || mcp;
    document.getElementById('cxSTestWrap').hidden = file;
    document.getElementById('cxSEveryWrap').hidden = mode === 'records' || file;
    document.getElementById('cxSKeepK').textContent = mode === 'digest' ? 'Check the answer' : (mode === 'records' ? 'Check the rows' : 'What to keep');
    document.getElementById('cxSFields').hidden = mode !== 'fields' || !testFields.length;
    var tag = document.getElementById('cxSKind');
    if (['metrics', 'report', 'data', 'insight', 'records'].indexOf(tag.value) >= 0) tag.value = DEFAULT_TAG[mode];
    document.getElementById('cxSVis').value = visForTag(tag.value);
    syncPage();
  }
  document.getElementById('cxSVis').addEventListener('change', function () {
    var v = this.value;
    var tag = document.getElementById('cxSKind');
    if (v === 'sensitive') tag.value = 'sensitive';
    else if (v === 'shared') tag.value = 'report';
    else tag.value = modeNow() === 'digest' ? 'internal' : (DEFAULT_TAG[modeNow()] || 'internal');
  });
  document.getElementById('cxSKind').addEventListener('input', function () {
    document.getElementById('cxSVis').value = visForTag(this.value);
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
  document.getElementById('cxSKeyFrom').addEventListener('change', syncAuth);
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
    var body = {
      name: document.getElementById('cxSName').value,
      every: everySel.value,
      noteKind: document.getElementById('cxSKind').value,
      about: tagsOf(document.getElementById('cxSTags').value),
      area: document.getElementById('cxSArea').value || null,
      mode: modeNow()
    };
    if (sourceKind === 'mcp') {
      body.kind = 'mcp';
      body.mcp = { ability: mcpAppSel.value, tool: mcpToolSel.value };
      var args = parseMcpArgs();
      if (args) body.mcp.args = args;
    } else {
      body.kind = sourceKind === 'file' ? 'file' : 'api';
      body.url = document.getElementById('cxSUrl').value.trim();
      body.auth = type === 'header' || type === 'query' ? { type: type, name: document.getElementById('cxSAuthName').value.trim() } : { type: type };
      var keyFrom = document.getElementById('cxSKeyFrom').value;
      var key = document.getElementById('cxSKey').value;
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
    renderSourcePicker();
    markPickerSelection('', '');
    document.getElementById('cxSRecipesWrap').hidden = !!s;
    document.getElementById('cxSRecipeCallout').hidden = true;
    document.getElementById('cxSRecipeCallout').innerHTML = '';
    document.getElementById('cxSRecipeHint').textContent = 'Pick a connected app or recipe above, upload a CSV, or open Advanced below for any custom JSON API.';
    apiAdv.open = !!(s && s.kind === 'api');
    document.getElementById('cxSAdv').open = !!(s && (s.area || s.about.length || ['metrics', 'report', 'records'].indexOf(s.noteKind) < 0));
    document.getElementById('cxSourceTitle').textContent = s ? 'Edit source' : 'Connect an app or source';
    document.getElementById('cxSName').value = s ? s.name : '';
    document.getElementById('cxSUrl').value = s ? s.url : '';
    authSel.value = s ? s.auth.type : 'none';
    var fromSel = document.getElementById('cxSKeyFrom');
    var usable = savedKeys.filter(function (k) { return k.set; });
    var current = s && s.auth.keyFrom && !s.ownKey ? s.auth.keyFrom : '';
    if (current && !usable.some(function (k) { return k.name === current; })) usable.push({ name: current, sites: [], saved: false });
    fromSel.innerHTML = '<option value="">Its own key</option>' + usable.map(function (k) { return '<option value="' + esc(k.name) + '">Saved key: ' + esc(k.name) + (k.saved && k.sites.length ? ' (' + esc(k.sites.join(', ')) + ')' : '') + '</option>'; }).join('');
    fromSel.value = current;
    document.getElementById('cxSAuthName').value = s && s.auth.name ? s.auth.name : '';
    document.getElementById('cxSKey').value = '';
    everySel.value = s ? s.every : '1d';
    document.getElementById('cxSAt').value = s && s.at ? s.at : '08:00';
    document.getElementById('cxSKind').value = s ? s.noteKind : 'metrics';
    document.getElementById('cxSTags').value = s ? s.about.join(', ') : '';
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
    fillMcpAppSelect(s && s.mcp ? s.mcp.ability : '');
    document.getElementById('cxSMcpArgs').value = s && s.mcp && s.mcp.args ? JSON.stringify(s.mcp.args, null, 2) : '';
    document.getElementById('cxSMcpArgsAdv').open = !!(s && s.mcp && s.mcp.args);
    if (s && s.kind === 'mcp' && s.mcp) {
      loadMcpToolsFor(s.mcp.ability, s.mcp.tool, null, null, false);
    }
    var out = document.getElementById('cxSTestOut');
    out.className = 'cx-test hint';
    if (s && s.mode === 'records') {
      out.textContent = 'Test fetches a sample, to check where the rows are and what fields they have.';
    } else if (s && s.mode === 'digest') {
      out.textContent = 'Test fetches it once, so you can check the answer holds what to look for.';
    } else if (s) {
      s.fields.forEach(function (f) { picked[f.path] = f.label; });
      testFields = s.fields.map(function (f) { return { path: f.path, sample: 'run Test to see its value', type: '' }; });
      out.textContent = 'Kept now: ' + s.fields.map(function (f) { return f.label; }).join(', ') + '. Test to see the answer and change them.';
    } else {
      out.textContent = 'Test fetches it once, then you tick the fields to keep.';
    }
    showFields();
    syncAuth();
    syncEvery();
    syncMode();
    dlg.showModal();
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
        out.textContent = 'Found ' + rec.rows + ' rows' + (rec.rowsPath ? ' at ' + rec.rowsPath : '') + ', with fields: ' + rec.fields.slice(0, 12).map(function (f) { return f.field; }).join(', ') + (rec.fields.length > 12 ? '…' : '') + '.';
        return;
      }
      if (r.textPreview && !r.fields.length) {
        if (modeNow() === 'digest') {
          out.textContent = 'It answered with text (for ' + r.day + '): "' + r.textPreview.slice(0, 120) + (r.textPreview.length > 120 ? '…' : '') + '". A model summarises it each run.';
        } else {
          out.className = 'cx-test bad';
          out.textContent = 'This MCP tool returned plain text rather than JSON numbers — switch "What it brings in" to Notes.';
        }
        testFields = [];
        showFields();
        return;
      }
      out.textContent = modeNow() === 'digest'
        ? 'It answered (for ' + r.day + ') with ' + r.fields.length + ' fields and lists. A model reads all of it each run.'
        : 'It answered (for ' + r.day + '). Tick what each note should keep, and name it.';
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
    try { body = sourceBody(); } catch (err) { foot.textContent = err.message; return; }
    var fileIn = document.getElementById('cxSFile');
    var file = body.mode === 'records' && sourceKind !== 'mcp' && fileIn.files && fileIn.files[0];
    var save;
    if (file) {
      if (file.size > 5000000) { foot.textContent = 'The file is over 5 MB.'; return; }
      save = file.text().then(function (csv) {
        if (editingSource && editingSource.kind === 'file') {
          return api('POST', '/context/sources/' + editingSource.id + '/upload', { csv: csv }).then(function () { return api('PUT', '/context/sources/' + editingSource.id, { name: body.name, noteKind: body.noteKind, columns: body.columns, about: body.about }); });
        }
        return api('POST', '/context/sources/upload', { name: body.name, csv: csv, noteKind: body.noteKind, columns: body.columns || undefined });
      });
    } else if (editingSource && editingSource.kind === 'file') {
      save = api('PUT', '/context/sources/' + editingSource.id, { name: body.name, noteKind: body.noteKind, columns: body.columns, about: body.about });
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
    }).catch(function (err) { foot.textContent = err.message; });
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
  // A key Context Builder asked for: saved straight to the Keys page, never through the chat.
  function keyCardHtml(k) {
    var saved = savedKeys.filter(function (x) { return x.name === k.name && x.set; })[0];
    if (saved) return '<div class="cx-keycard"><b>' + esc(k.name) + '</b> is saved.</div>';
    return '<div class="cx-keycard" data-keycard="' + esc(k.name) + '"><b>Add the key ' + esc(k.name) + '</b><p>' + esc(k.why) + '</p>' + (k.howToGet ? '<p class="hint">' + esc(k.howToGet) + '</p>' : '') +
      '<input type="password" autocomplete="off" data-key-value placeholder="Paste the key here, not in the chat" aria-label="Key">' +
      '<input data-key-sites value="' + esc(k.sites.join(', ')) + '" aria-label="May be sent to">' +
      '<div class="cx-row"><button type="button" class="primary" data-key-save="' + esc(k.name) + '">Save key</button><span class="hint" data-key-msg>Only sent to ' + esc(k.sites.join(', ')) + '. Kept on the <a href="/keys">Keys</a> page.</span></div></div>';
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
    return fetch('/context/builder').then(function (r) {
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
    api('DELETE', '/context/builder').then(function (data) { builder.display = data.display || []; builder.ready = !!data.ready; renderChat(); });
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

  render();
  reload();
  loadBuilder().then(function () { if (builder.enabled && params.get('builder') === '1') openBuilder(); });
})();
</script>
</body>
</html>
`
