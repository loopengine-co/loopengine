// Shared look for every browser page adapters/http.ts serves — the agent
// console (agents-config-page.ts), its Chat tab (playground.ts), the
// agents home (agents-list-page.ts) and the Models/Abilities pages
// (global-config-page.ts). All four render inside the same app shell
// (web/console-shell.ts), so the shell's own classes (.le-*) live here
// too, alongside the shared base: color tokens, type, form controls,
// tables, pills. Each page still owns its page-specific rules (chat
// bubbles, trace events, the HTTP tool builder, ...) in its own <style>
// block, written against these same tokens.
//
// Colors match the loopengine.co site (teal accent). The look: the app is
// one white panel on a light grey canvas, with the sidebar on the canvas;
// soft lines, round corners and flat cards; near-black primary buttons,
// with teal kept for the brand, links and what's selected. Fonts are the
// system's own (SF Pro, Segoe UI, Roboto...): never a web font download,
// so a self-hosted server works offline and loads nothing from a third
// party.
// The dark theme's colours, used for the system's dark mode and for Dark
// picked in the console.
const DARK_TOKENS = `
      color-scheme: dark;
      --bg: #101617; --canvas: #070b0c; --surface: #151d1e; --surface-2: #1c2627; --sidebar: var(--canvas);
      --fill: #1b2526; --fill-hover: #232f30;
      --ink: #e8eded; --ink-muted: #a2b0ae; --ink-faint: #6b7a78; --line: #222d2e; --code-bg: #141c1d;
      --primary: #eef2f1; --on-primary: #0c1112;
      --accent: #57cdb8; --accent-ink: #7ee0cd; --accent-soft: #16302c; --on-accent: #06221d;
      --good: #6fd08f; --good-soft: #12301d; --warn: #f0b75c; --warn-soft: #33270f; --bad: #f2877c; --bad-soft: #3a1714;
    `

// Each page's <head> runs this before its styles, so a theme picked in
// the console (System, Light or Dark, kept in this browser) applies
// before anything is drawn: no flash of the other one.
export const themeHeadHtml: string =
  '<script>(function(){try{var t=localStorage.getItem("loopengine.theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}})()</script>'

export const devUiCss: string = `
  :root {
    color-scheme: light;
    --bg: #ffffff;
    --canvas: #f2f3f2;
    --surface: #f5f6f5;
    --surface-2: #ebedec;
    /* A soft fill that holds a section's content, apart from the page
       in both themes (in dark, --surface is too close to --bg). */
    --fill: #f4f5f4;
    --fill-hover: #ebedec;
    --sidebar: var(--canvas);
    --ink: #111516;
    --ink-muted: #51595a;
    --ink-faint: #858c8c;
    --line: #e5e8e7;
    --code-bg: #eef0ef;
    --primary: #151a1b;
    --on-primary: #ffffff;
    --accent: #0c7a6a;
    --accent-ink: #0c7a6a;
    --accent-soft: #d7f0e9;
    --on-accent: #ffffff;
    --good: #1f7a3d; --good-soft: #dff3e5;
    --warn: #9a5b00; --warn-soft: #fbeccf;
    --bad: #b42318; --bad-soft: #fde4e1;
    --font-sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    --font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    --radius: 12px;
  }
  /* Dark: the system's choice, unless Light was picked here; or Dark
     picked here (data-theme on <html>, set by themeHeadHtml below). */
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {${DARK_TOKENS}}
  }
  :root[data-theme="dark"] {${DARK_TOKENS}}
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body {
    margin: 0;
    font-family: var(--font-sans);
    font-size: 14px;
    line-height: 1.5;
    background: var(--canvas);
    color: var(--ink);
    -webkit-font-smoothing: antialiased;
  }
  a { color: var(--accent-ink); }
  :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  select, input, textarea, button {
    font: inherit;
    font-size: 13px;
    color: inherit;
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 6px 10px;
  }
  input:focus, textarea:focus, select:focus { border-color: var(--ink-faint); }
  /* A focused field shows one line: its own border in the accent colour, no outline around it. */
  input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):focus-visible, textarea:focus-visible, select:focus-visible { outline: none; border-color: var(--accent); }
  input:focus:not(:focus-visible), textarea:focus:not(:focus-visible), select:focus:not(:focus-visible) { outline: none; }
  textarea { line-height: 1.45; }
  button {
    cursor: pointer;
    font-weight: 500;
  }
  select { cursor: pointer; }
  select:disabled { cursor: default; }
  button:hover:not(:disabled) { background: var(--surface); }
  button[type="submit"], button.primary {
    background: var(--primary);
    border-color: var(--primary);
    color: var(--on-primary);
  }
  button[type="submit"]:hover:not(:disabled), button.primary:hover:not(:disabled) { background: var(--primary); opacity: 0.88; }
  button:disabled { opacity: 0.5; cursor: default; }
  code {
    font-family: var(--font-mono);
    background: var(--code-bg);
    padding: 1px 5px;
    border-radius: 4px;
    font-size: 12px;
  }
  .badge {
    display: inline-block;
    font-size: 11px;
    font-weight: 500;
    padding: 1px 8px;
    border-radius: 999px;
    background: var(--surface-2);
    color: var(--ink-muted);
  }
  .badge-custom { background: var(--good-soft); color: var(--good); }
  .badge-default { background: var(--surface-2); color: var(--ink-muted); }
  .muted { color: var(--ink-muted); font-size: 13px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 8px 12px; border-bottom: 1px solid var(--line); vertical-align: top; }
  th { color: var(--ink-faint); font-weight: 500; font-size: 12px; background: transparent; white-space: nowrap; }
  tbody tr:last-child td { border-bottom: 0; }

  /* ---------- pills: one shape for every allow/ask/deny or status word ---------- */
  .le-pill { display: inline-block; font-size: 11.5px; font-weight: 500; padding: 1px 8px; border-radius: 999px; white-space: nowrap; }
  .le-pill.allow, .le-pill.good { background: var(--good-soft); color: var(--good); }
  .le-pill.ask, .le-pill.warn { background: var(--warn-soft); color: var(--warn); }
  .le-pill.deny, .le-pill.bad { background: var(--bad-soft); color: var(--bad); }
  /* An ability's details (leShell.toggleAbilityDetails), on Settings → Apps
     and each agent's Apps & Tools tab. */
  .ability-details-row > td { padding: 0 10px 14px; border-top: 0; background: transparent; }
  .ability-details { border: 1px solid var(--line); border-radius: 12px; background: var(--bg); overflow: hidden; }
  .ad-head { display: grid; gap: 10px; padding: 16px 18px; background: var(--surface); border-bottom: 1px solid var(--line); }
  .ad-title { font-size: 14px; font-weight: 600; }
  .ad-title code { font-size: 13px; background: none; padding: 0; }
  .ad-ver { font-size: 12px; font-weight: 400; color: var(--ink-faint); font-family: var(--font-mono); }
  .ad-chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .ad-chip { display: inline-flex; align-items: center; height: 24px; padding: 0 9px; border-radius: 7px; border: 1px solid var(--line); background: var(--bg); font-size: 12px; color: var(--ink-muted); white-space: nowrap; }
  .ad-chip.strong { border-color: transparent; background: var(--surface-2); color: var(--ink); font-weight: 500; }
  .ad-chip.allow { border-color: transparent; background: var(--good-soft); color: var(--good); }
  .ad-chip.ask { border-color: transparent; background: var(--warn-soft); color: var(--warn); }
  .ad-chip.deny { border-color: transparent; background: var(--bad-soft); color: var(--bad); }
  .ad-about { margin: 0; font-size: 13px; line-height: 1.5; color: var(--ink-muted); }
  .ad-sec { padding: 14px 18px 16px; }
  .ad-sec + .ad-sec { border-top: 1px solid var(--line); }
  .ad-k { display: flex; justify-content: space-between; gap: 12px; margin: 0 0 8px; font-size: 11.5px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--ink-faint); }
  .ad-list { display: grid; }
  .ad-row { display: grid; gap: 3px; padding: 10px 0; min-width: 0; }
  .ad-row + .ad-row { border-top: 1px solid var(--line); }
  .ad-row:first-child { padding-top: 2px; }
  .ad-row:last-child { padding-bottom: 0; }
  .ad-row-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-width: 0; }
  .ad-name { font-size: 12.5px; font-weight: 600; background: none; padding: 0; color: var(--ink); overflow-wrap: anywhere; }
  .ad-perm { display: inline-flex; align-items: center; gap: 6px; flex: none; }
  .ad-perm .le-pill { margin: 0; }
  .ad-ships { font-size: 11.5px; color: var(--ink-faint); }
  .ad-desc { margin: 0; font-size: 12.5px; line-height: 1.5; color: var(--ink-muted); max-width: 760px; }
  .ad-none { margin: 0; font-size: 13px; color: var(--ink-muted); }
  .ability-details-btn.is-open { background: var(--surface); }
  .le-pill.neutral { background: var(--surface-2); color: var(--ink-muted); }
  .le-pill.accent { background: var(--accent-soft); color: var(--accent-ink); }

  /* ---------- app shell (web/console-shell.ts) ---------- */
  .le-app { display: grid; grid-template-columns: auto minmax(0, 1fr); height: 100%; background: var(--canvas); }
  /* One column: each section by icon and name, the current one's list open under it. */
  .le-sidebar { position: relative; background: var(--sidebar); display: flex; min-height: 0; }
  .le-rail { width: 236px; flex: none; display: flex; flex-direction: column; gap: 1px; padding: 12px 10px 10px; min-height: 0; overflow-y: auto; overflow-x: hidden; transition: width .15s; }
  .le-rail-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin: 0 0 6px; }
  .le-brand { display: flex; align-items: center; gap: 9px; height: 36px; padding: 0 4px; min-width: 0; text-decoration: none; color: var(--ink); }
  .le-brand-mark { width: 28px; height: 28px; border-radius: 9px; background: var(--accent); display: grid; place-items: center; flex-shrink: 0; }
  .le-brand-name { font-size: 14.5px; font-weight: 650; letter-spacing: -.01em; white-space: nowrap; }
  .le-collapse-btn { display: grid; place-items: center; width: 30px; height: 30px; flex: none; border: 0; border-radius: 8px; background: none; color: var(--ink-faint); cursor: pointer; }
  .le-collapse-btn:hover { background: var(--surface-2); color: var(--ink); }
  .le-collapse-btn .le-nav-icon { width: 17px; height: 17px; }
  .le-rail-item { position: relative; display: flex; align-items: center; gap: 10px; height: 36px; padding: 0 10px; flex: none; min-width: 0; border-radius: 9px; color: var(--ink-muted); text-decoration: none; font-size: 13.5px; font-weight: 500; }
  .le-rail-item .le-nav-icon { width: 18px; height: 18px; flex: none; }
  .le-rail-item .le-label { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: left; }
  .le-rail-item:hover { background: var(--surface-2); color: var(--ink); }
  .le-rail-item.is-current { background: var(--bg); color: var(--ink); font-weight: 600; box-shadow: 0 1px 2px rgba(0, 0, 0, .06); }
  .le-rail-item.is-current .le-nav-icon { color: var(--accent-ink); }
  .le-rail-item .le-inbox-count { margin: 0 0 0 auto; padding: 0 6px; font-size: 10.5px; }
  .le-inbox-count[hidden] { display: none; }
  .le-rail-item .le-safe-pill { margin: 0 0 0 auto; padding: 0 6px; font-size: 10.5px; }
  .le-safe-pill[hidden] { display: none; }
  .le-sidebar.is-collapsed .le-rail-item .le-safe-pill { position: absolute; top: 4px; right: 6px; width: 8px; height: 8px; padding: 0; font-size: 0; }
  /* A section with things to make: + beside it, shown on pointing (always on the current one). */
  /* The row is the pill (its hover and current look), with + inside it at the right. */
  .le-rail-row { display: flex; align-items: center; border-radius: 9px; }
  /* Hire an agent, first in the agents: an action, in the main colour,
     lined up with the agents' names below it. */
  .le-sidebar:not(.is-collapsed) .le-hire-item { height: 32px; margin-left: 18px; padding: 0 8px; gap: 8px; font-size: 13px; color: var(--accent-ink); }
  .le-sidebar:not(.is-collapsed) .le-hire-item .le-nav-icon { width: 16px; height: 16px; }
  .le-sidebar:not(.is-collapsed) .le-hire-item:hover { background: var(--surface-2); color: var(--accent-ink); }
  /* A menu item hidden for now (Home, Goals): gone in either width. */
  .le-rail .le-rail-item[hidden], .le-rail .le-rail-row[hidden] { display: none !important; }
  .le-rail-row:hover { background: var(--surface-2); }
  .le-rail-row.is-current { background: var(--bg); box-shadow: 0 1px 2px rgba(0, 0, 0, .06); }
  .le-rail-row .le-rail-item { flex: 1; background: none; box-shadow: none; }
  /* Goals and Schedules sit under Workflows, a step in. */
  .le-sidebar:not(.is-collapsed) .le-rail-child.le-rail-item, .le-sidebar:not(.is-collapsed) .le-rail-child .le-rail-item { padding-left: 22px; font-size: 13px; }
  .le-sidebar:not(.is-collapsed) .le-rail-child .le-nav-icon { width: 15px; height: 15px; }
  .le-rail-row .le-rail-item:hover { background: none; }
  .le-rail-new { display: grid; place-items: center; width: 26px; height: 26px; flex: none; margin-right: 5px; border-radius: 7px; color: var(--ink-faint); text-decoration: none; font-size: 17px; line-height: 1; opacity: 0; transition: opacity .1s; }
  .le-rail-row:hover .le-rail-new, .le-rail-row.is-current .le-rail-new, .le-rail-new:focus-visible { opacity: 1; }
  .le-rail-new:hover { background: var(--surface-2); color: var(--ink); }
  .le-rail-row.is-current .le-rail-new:hover { background: var(--surface); }
  .le-rail-group { display: block; padding: 0 10px; font-size: 10.5px; font-weight: 650; letter-spacing: .05em; text-transform: uppercase; color: var(--ink-faint); margin: 14px 0 4px; user-select: none; }
  .le-rail-top + .le-rail-group { margin-top: 6px; }
  .le-rail-sep { display: none; }
  .le-rail-gap { flex: 1; min-height: 12px; }
  /* Home and Inbox on top; the agents (and their workflows) take the room
     between and scroll on their own; Govern and Configure stay at the
     bottom, always in view. */
  .le-rail-scroll { flex: 1 1 auto; min-height: 120px; overflow-y: auto; overflow-x: hidden; display: flex; flex-direction: column; gap: 1px; }
  .le-rail-bottom { flex: none; display: flex; flex-direction: column; gap: 1px; padding-top: 6px; border-top: 1px solid var(--line); margin-top: 6px; }
  /* Govern & configure, folded into one row until opened. */
  .le-rail-more { display: flex; flex-direction: column; gap: 1px; }
  .le-sidebar:not(.is-collapsed) .le-rail-bottom:not(.is-open) .le-rail-more { display: none; }
  .le-more-btn { width: 100%; border: 0; background: none; cursor: pointer; font: inherit; font-size: 13.5px; font-weight: 500; }
  .le-more-chev { flex: none; color: var(--ink-faint); transition: transform .12s; }
  .le-rail-bottom.is-open .le-more-chev { transform: rotate(90deg); }
  .le-rail-bottom.is-open .le-rail-more .le-rail-group:first-child { margin-top: 6px; }
  .le-sidebar.is-collapsed .le-more-btn { display: none; }
  @media (prefers-reduced-motion: reduce) { .le-more-chev { transition: none; } }
  .le-rail-agents .le-rail-item .le-label { font-weight: 650; color: var(--ink); }
  .le-sidebar.is-collapsed .le-rail-scroll, .le-sidebar.is-collapsed .le-rail-bottom { border-top: 0; padding-top: 0; }
  button.le-rail-item { width: 100%; flex: none; border: 0; background: none; cursor: pointer; font: inherit; font-size: 13.5px; }
  button.le-rail-item:hover:not(:disabled) { background: var(--surface-2); color: var(--ink); }
  /* The current section's list, under it. */
  .le-sub { display: none; margin: 2px 0 8px 19px; padding-left: 8px; border-left: 1px solid var(--line); }
  .le-sub.is-shown { display: block; }
  .le-sub .le-agent-list { padding: 0; max-height: 42vh; }
  .le-sub .le-settings-menu { padding: 0; }
  .le-sub .le-sub-link { display: block; margin: 2px 0 0; padding: 7px 10px; }
  .le-sub .le-sub-link[hidden] { display: none; }
  /* Collapsed: icons only, each name beside it on pointing. */
  .le-sidebar.is-collapsed .le-rail { width: 62px; padding: 12px 6px 10px; }
  .le-sidebar.is-collapsed .le-rail-top { flex-direction: column; gap: 4px; }
  .le-sidebar.is-collapsed .le-brand { padding: 0; }
  .le-sidebar.is-collapsed .le-brand-name, .le-sidebar.is-collapsed .le-sub, .le-sidebar.is-collapsed .le-rail-new { display: none; }
  .le-sidebar.is-collapsed .le-collapse-btn .le-nav-icon { transform: scaleX(-1); }
  /* Collapsed: a group's name doesn't fit, so a short rule stands for it. */
  .le-sidebar.is-collapsed .le-rail-group { padding: 0; margin: 10px auto 6px; width: 18px; height: 0; border-top: 1px solid var(--line); font-size: 0; overflow: hidden; }
  .le-sidebar.is-collapsed .le-rail-item { justify-content: center; padding: 0; height: 40px; flex: none; }
  .le-sidebar.is-collapsed .le-rail-item .le-label { position: absolute; left: calc(100% + 8px); top: 50%; flex: none; overflow: visible; transform: translate(-4px, -50%); padding: 4px 9px; border-radius: 7px; background: var(--primary); color: var(--on-primary); font-size: 12px; font-weight: 500; opacity: 0; pointer-events: none; transition: opacity .12s, transform .12s; z-index: 60; }
  .le-sidebar.is-collapsed .le-rail-item:hover .le-label, .le-sidebar.is-collapsed .le-rail-item:focus-visible .le-label { opacity: 1; transform: translate(0, -50%); }
  .le-sidebar.is-collapsed .le-rail-item .le-inbox-count { position: absolute; top: 2px; right: 4px; padding: 0 5px; font-size: 10px; }
  .le-sidebar.is-collapsed .le-rail-row { display: block; background: none; box-shadow: none; }
  .le-sidebar.is-collapsed .le-rail-row .le-rail-item:hover { background: var(--surface-2); }
  .le-sidebar.is-collapsed .le-rail-row.is-current .le-rail-item { background: var(--bg); box-shadow: 0 1px 2px rgba(0, 0, 0, .06); }
  .le-nav-icon { width: 15px; height: 15px; flex-shrink: 0; }
  .le-glyph { width: 13px; height: 13px; flex-shrink: 0; margin-right: 5px; opacity: .8; }
  .le-goal-item .le-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  /* Workflows: each with its agent under its name. */
  .le-wf-list .le-agent-item { align-items: start; }
  .le-wf-list .le-dot { margin-top: 5px; }
  .le-wf-text { display: grid; gap: 1px; min-width: 0; }
  .le-wf-text .le-name, .le-wf-text .le-meta { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .le-agent-list { list-style: none; margin: 0; padding: 0 8px; overflow-y: auto; flex: 0 1 auto; max-height: 40vh; min-height: 0; display: grid; gap: 2px; align-content: start; }
  /* Find your first agent: one more item under Agents. */
  .le-sub-link { margin: 2px 8px 0; padding: 8px 10px 8px 28px; flex: none; border-radius: 8px; font-size: 13px; font-weight: 500; color: var(--accent-ink); text-decoration: none; }
  .le-sub-link:hover { background: var(--surface-2); }
  .le-sub-link[aria-current="page"] { background: var(--accent-soft); font-weight: 600; }
  /* List items read smaller than their section's head. */
  /* The agent tree: each agent, a chevron to open it, its workflows under it. */
  .le-agents-tree { margin-left: 8px; padding-left: 0; border-left: 0; }
  .le-agents-tree .le-agent-list { max-height: none; overflow: visible; }
  .le-agent-row { display: grid; grid-template-columns: minmax(0, 1fr); align-items: center; }
  .le-agent-toggle { display: grid; place-items: center; width: 18px; height: 26px; padding: 0; border: 0; background: none; color: var(--ink-faint); cursor: pointer; border-radius: 6px; }
  .le-agent-toggle:hover { color: var(--ink); background: var(--surface-2); }
  .le-agent-toggle svg { transition: transform .12s; }
  .le-agent-node.is-open > .le-agent-row .le-agent-toggle svg { transform: rotate(90deg); }
  /* An agent in the tree: a small robot, then its name. */
  .le-agent-row > .le-agent-item { grid-template-columns: 16px minmax(0, 1fr) auto; gap: 8px; }
  .le-avatar { display: grid; place-items: center; width: 16px; height: 16px; color: var(--ink-muted); }
  .le-agent-item[aria-current="page"] .le-avatar { color: var(--accent-ink); }
  .le-avatar-robot { width: 15px; height: 15px; }
  .le-workflow-list { display: none; list-style: none; margin: 1px 0 4px 26px; padding: 0 0 0 6px; border-left: 1px solid var(--line); gap: 1px; }
  .le-agent-node.is-open > .le-workflow-list { display: grid; }
  .le-workflow-item { grid-template-columns: 14px minmax(0, 1fr) auto; gap: 8px; padding: 6px 8px; font-size: 12.5px; }
  .le-workflow-item .le-avatar, .le-workflow-item .le-avatar-robot { width: 14px; height: 14px; }
  /* A long workflow title wraps to a second line, then ends in an ellipsis
     (its whole title is on pointing): its icon and dot stay by line one. */
  .le-workflow-list .le-workflow-item { align-items: start; }
  .le-workflow-item .le-avatar { margin-top: 2px; }
  .le-workflow-item .le-dot { margin-top: 5px; }
  .le-workflow-list .le-workflow-item .le-name { white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; line-height: 1.35; overflow-wrap: anywhere; }
  .le-workflow-more { display: block; padding: 5px 8px; font-size: 12px; font-weight: 500; color: var(--accent-ink); text-decoration: none; border-radius: 8px; }
  .le-workflow-more:hover { background: var(--surface-2); }
  .le-workflow-new { display: block; padding: 5px 8px; font-size: 12px; font-weight: 500; color: var(--ink-faint); text-decoration: none; border-radius: 8px; }
  .le-workflow-new:hover { color: var(--accent-ink); background: var(--surface-2); }
  .le-agent-item { display: grid; grid-template-columns: 8px minmax(0, 1fr) auto; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 8px; color: var(--ink); text-decoration: none; font-size: 13px; }
  .le-agent-item:hover { background: var(--surface-2); }
  .le-agent-item[aria-current="page"] { background: var(--bg); box-shadow: 0 1px 2px rgba(0, 0, 0, .06); }
  .le-agent-item .le-name { font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .le-agent-item .le-meta { font-size: 11.5px; color: var(--ink-faint); }
  .le-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--good); }
  .le-dot.warn { background: var(--warn); }
  .le-dot.tint { background: var(--accent); }
  .le-dot.pending { background: #E8B06A; }
  /* A workflow that runs when started: a ring, nothing to worry about. */
  .le-dot.ring { background: transparent; box-shadow: inset 0 0 0 1.5px var(--ink-faint); }
  /* A workflow running now. */
  .le-dot.run { background: var(--accent); animation: le-dot-pulse 1.6s ease-in-out infinite; }
  @keyframes le-dot-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .35; } }
  @media (prefers-reduced-motion: reduce) { .le-dot.run { animation: none; } }
  .le-inbox-count { margin-left: auto; font-size: 11px; padding: 0 7px; }
  .le-inbox-only .le-rail-item:not([data-le-section="inbox"]):not(.le-theme-btn), .le-inbox-only .le-rail-row, .le-inbox-only .le-rail-group, .le-inbox-only .le-sub, .le-inbox-only .le-rail-scroll, .le-inbox-only .le-rail-bottom { display: none; }
  .le-dot.idle { background: var(--ink-faint); }
  .le-settings-menu { display: grid; gap: 2px; padding: 0 8px; }
  .le-settings-menu a { padding: 8px 10px; border-radius: 8px; color: var(--ink-muted); text-decoration: none; font-size: 13px; }
  .le-settings-menu a:hover { background: var(--surface-2); color: var(--ink); }
  .le-settings-menu a[aria-current="page"] { background: var(--bg); color: var(--ink); box-shadow: 0 1px 2px rgba(0, 0, 0, .06); }
  .le-who { position: relative; display: flex; align-items: center; padding: 8px 6px 0; }
  .le-sidebar.is-collapsed .le-who { justify-content: center; padding: 8px 0 0; }
  .le-who[hidden] { display: none; }
  .le-who-badge { width: 30px; height: 30px; border-radius: 50%; border: 0; background: var(--surface-2); color: var(--ink); font: inherit; font-size: 13px; font-weight: 700; cursor: default; }
  /* Who's signed in, on pointing at the badge: above it, inside the menu
     (the menu scrolls, so anything past its edge would be cut off);
     beside the menu when it's folded to icons. A strip between the two
     keeps it open on the way to its link. */
  .le-who-card { position: absolute; left: 0; right: 0; bottom: calc(100% + 6px); z-index: 40; display: none; gap: 6px; padding: 10px 12px; background: var(--bg); border: 1px solid var(--line); border-radius: 10px; box-shadow: 0 8px 24px rgba(0, 0, 0, .14); font-size: 12.5px; color: var(--ink-muted); }
  .le-who-card::after { content: ""; position: absolute; left: 0; right: 0; top: 100%; height: 8px; }
  .le-sidebar.is-collapsed .le-who-card { position: fixed; left: 58px; right: auto; bottom: 10px; width: 240px; }
  .le-sidebar.is-collapsed .le-who-card::after { top: 0; bottom: 0; left: -14px; right: auto; width: 14px; height: auto; }
  .le-who:hover .le-who-card, .le-who:focus-within .le-who-card { display: grid; }
  .le-who-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  .le-who-card a { color: var(--accent-ink); font-weight: 600; text-decoration: none; }
  .le-main { display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; background: var(--bg); margin: 8px 8px 8px 0; border-radius: 16px; border: 1px solid var(--line); box-shadow: 0 1px 3px rgba(0, 0, 0, .04); }
  .le-scroll { flex: 1; min-height: 0; overflow-y: auto; }
  .le-page { padding: 28px 32px; max-width: 1140px; display: grid; gap: 28px; }
  .le-head { padding: 26px 32px 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; border-bottom: 1px solid var(--line); }
  .le-head.plain { padding-bottom: 20px; }
  .le-head-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
  .le-title { display: flex; gap: 10px; align-items: flex-start; min-width: 0; }
  .le-title h1 { font-size: 24px; font-weight: 600; letter-spacing: -0.02em; margin: 0; overflow-wrap: anywhere; }
  .le-head-id { margin-left: 10px; font-family: var(--font-mono); font-size: 12.5px; font-weight: 400; color: var(--ink-faint); letter-spacing: 0; vertical-align: middle; }
  .le-title p { margin: 4px 0 0; color: var(--ink-muted); max-width: 72ch; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .le-chips { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
  .le-head-chat { height: 28px; padding: 0 11px 0 9px; gap: 6px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 12.5px; font-weight: 600; display: inline-flex; align-items: center; text-decoration: none; flex: none; }
  .le-head-chat svg { width: 14px; height: 14px; color: var(--ink-muted); }
  .le-head-chat:hover { background: var(--surface); }
  .le-head-chat[aria-current="page"] { background: var(--ink); border-color: var(--ink); color: var(--bg); }
  .le-head-chat[aria-current="page"] svg { color: var(--bg); }
  .le-chip { display: inline-flex; align-items: center; height: 26px; font-size: 12px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--line); color: var(--ink-muted); white-space: nowrap; }
  .le-chip.mono { font-family: var(--font-mono); font-size: 11.5px; }
  /* An agent's header: a top bar (Agents / its name, its chips), then its
     tabs as a segmented control. */
  .le-agent-head { padding: 0; gap: 0; }
  .le-agent-bar { display: flex; align-items: center; gap: 14px; min-height: 58px; padding: 10px 20px; }
  .le-crumb { display: flex; align-items: baseline; gap: 8px; min-width: 0; margin: 0; font-size: 15px; font-weight: 600; letter-spacing: 0; }
  .le-crumb a { color: var(--ink-muted); text-decoration: none; }
  .le-crumb a:hover { color: var(--ink); text-decoration: underline; text-underline-offset: 3px; }
  .le-crumb-sep { color: var(--ink-faint); font-weight: 400; }
  .le-crumb-here { color: var(--ink); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .le-agent-head .le-head-id { font-size: 12px; margin-left: 8px; }
  .le-tabs { display: flex; gap: 2px; width: fit-content; max-width: calc(100% - 40px); margin: 0 20px 14px; padding: 3px; border-radius: 10px; background: var(--surface); overflow-x: auto; scrollbar-width: none; }
  .le-tab { height: 30px; padding: 0 12px; border-radius: 8px; color: var(--ink-muted); white-space: nowrap; display: flex; gap: 6px; align-items: center; text-decoration: none; font-size: 13px; font-weight: 500; }
  .le-tab:hover { color: var(--ink); background: var(--surface-2); }
  .le-tab[aria-selected="true"] { color: var(--ink); background: var(--bg); box-shadow: 0 1px 2px rgba(0, 0, 0, .08); }
  .le-count { font-size: 11px; background: var(--surface-2); color: var(--ink-muted); padding: 0 6px; border-radius: 6px; }
  .le-count.warn { background: var(--warn-soft); color: var(--warn); }
  .le-menu-btn { display: none; border: 0; background: transparent; padding: 2px 6px; font-size: 18px; line-height: 1; color: var(--ink-muted); }
  .le-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px; }
  /* Cards in a hairline grid (.le-grid): cells share their lines. */
  .le-grid.le-cards { gap: 0; }
  .le-grid > .le-card { border-width: 0 1px 1px 0; border-radius: 0; padding: 20px 22px; gap: 4px; }
  .le-grid > a.le-card:hover { border-color: var(--line); box-shadow: none; background: var(--surface); }
  .le-grid > .le-card .le-card-value { font-size: 28px; font-weight: 400; letter-spacing: -0.02em; }
  .le-grid > .le-card.attention { box-shadow: none; background: var(--warn-soft); }
  .le-card { border: 1px solid var(--line); border-radius: var(--radius); padding: 16px; display: grid; gap: 6px; align-content: start; color: var(--ink); text-decoration: none; background: var(--bg); transition: border-color .15s, box-shadow .15s; }
  a.le-card:hover { border-color: var(--ink-faint); box-shadow: 0 2px 8px rgba(0, 0, 0, .05); }
  .le-card .le-card-label { font-size: 12px; color: var(--ink-faint); display: flex; justify-content: space-between; }
  .le-card .le-card-value { font-size: 22px; font-weight: 600; letter-spacing: -0.01em; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  .le-card .le-card-detail { font-size: 12.5px; color: var(--ink-muted); overflow-wrap: anywhere; }
  .le-card.attention { border-color: var(--warn); box-shadow: inset 0 3px 0 var(--warn-soft); }
  .le-table-wrap { overflow-x: auto; border: 1px solid var(--line); border-radius: var(--radius); }
  .le-empty { color: var(--ink-faint); padding: 24px; text-align: center; border: 1px dashed var(--line); border-radius: var(--radius); }

  /* ---------- page language: top bar, display title, hairline grid ---------- */
  /* A page's top bar: its name and tabs, then search and actions. */
  .le-topbar { display: flex; align-items: center; gap: 14px; min-height: 58px; padding: 10px 20px; border-bottom: 1px solid var(--line); flex: none; }
  .le-topbar-title { font-size: 15px; font-weight: 600; margin: 0 6px 0 0; white-space: nowrap; }
  .le-topbar-gap { flex: 1; }
  .le-seg { display: inline-flex; gap: 2px; padding: 3px; border-radius: 10px; background: var(--surface); }
  .le-seg button, .le-seg a { border: 0; background: none; height: 30px; padding: 0 13px; border-radius: 8px; font-size: 13px; font-weight: 500; color: var(--ink-muted); text-decoration: none; display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
  .le-seg button:hover:not(:disabled), .le-seg a:hover { background: var(--surface-2); color: var(--ink); }
  .le-seg [aria-selected="true"], .le-seg [aria-pressed="true"], .le-seg [aria-checked="true"], .le-seg button[aria-selected="true"]:hover:not(:disabled), .le-seg button[aria-pressed="true"]:hover:not(:disabled), .le-seg button[aria-checked="true"]:hover:not(:disabled), .le-seg a[aria-selected="true"]:hover, .le-seg a[aria-pressed="true"]:hover, .le-seg a[aria-checked="true"]:hover { background: var(--bg); color: var(--ink); box-shadow: 0 1px 2px rgba(0, 0, 0, .08); }
  .le-btn-dark { display: inline-flex; align-items: center; gap: 7px; height: 36px; padding: 0 15px; border-radius: 10px; border: 0; background: var(--primary); color: var(--on-primary); font-size: 13.5px; font-weight: 600; text-decoration: none; cursor: pointer; white-space: nowrap; }
  .le-btn-dark:hover:not(:disabled) { background: var(--primary); opacity: .88; }
  .le-search { display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 12px; border-radius: 10px; background: var(--surface); color: var(--ink-faint); min-width: 200px; }
  .le-search input { border: 0; background: none; padding: 0; height: 100%; font-size: 13px; flex: 1; min-width: 0; }
  .le-search input:focus:not(:focus-visible) { outline: none; }
  .le-search:focus-within { box-shadow: inset 0 0 0 1px var(--accent); }
  /* A big, light title: a sentence, with its key words darker. */
  .le-display { margin: 0; font-size: 40px; line-height: 1.12; font-weight: 400; letter-spacing: -0.03em; color: var(--ink); }
  .le-display .soft { color: var(--ink-faint); }
  .le-display-sub { margin: 8px 0 0; font-size: 15px; color: var(--ink-muted); }
  /* A hairline grid: cells share their lines. */
  .le-grid { position: relative; display: grid; border-top: 1px solid var(--line); border-left: 1px solid var(--line); }
  .le-grid > * { border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); min-width: 0; }
  /* Joined rounded boxes (opt in). .le-tiles: a block whose boxes stack,
     sharing one line (each overlaps the one before by 1px); .le-tile-grid:
     a .le-grid whose cells do the same. Every box keeps a small radius and
     the grey behind shows in the corners, so each reads as its own box. */
  /* Each block also draws its outline beneath its boxes, so where two boxes'
     rounded corners meet at its edge the outer line still runs on unbroken.
     Behind the boxes is the line colour, so where corners meet the joint is
     filled in and the block reads as one. */
  .le-tiles { display: grid; background: var(--line); border-radius: 6px; box-shadow: inset 0 0 0 1px var(--line); }
  .le-tiles[hidden] { display: none; }
  .le-tiles > :not(.le-tile-grid) { border: 1px solid var(--line); border-radius: 6px; }
  :where(.le-tiles > :not(.le-tile-grid)) { background: var(--bg); }
  /* Doubled class: wins over a page's own margin on a box (e.g. margin: 0). */
  .le-tiles.le-tiles > * + * { margin-top: -1px; }
  .le-grid.le-tile-grid { border: 0; padding: 1px 0 0 1px; background: var(--line); border-radius: 6px; box-shadow: inset 0 0 0 1px var(--line); }
  .le-tiles > .le-grid.le-tile-grid { background: none; border-radius: 0; box-shadow: none; }
  .le-grid.le-tile-grid > * { border: 1px solid var(--line); border-radius: 6px; margin: -1px 0 0 -1px; }
  :where(.le-grid.le-tile-grid > *) { background: var(--bg); }
  /* .le-tile-list: rows of a list, joined the same way. */
  .le-tile-list { display: grid; background: var(--line); border-radius: 6px; box-shadow: inset 0 0 0 1px var(--line); }
  .le-tile-list > * { border: 1px solid var(--line); border-radius: 6px; }
  :where(.le-tile-list > *) { background: var(--bg); }
  .le-tile-list > * + * { margin-top: -1px; }
  /* An on/off switch. */
  .le-switch { position: relative; width: 36px; height: 21px; flex: none; border-radius: 999px; border: 0; padding: 0; background: var(--surface-2); cursor: pointer; transition: background .15s; }
  .le-switch::after { content: ""; position: absolute; top: 3px; left: 3px; width: 15px; height: 15px; border-radius: 50%; background: var(--bg); box-shadow: 0 1px 2px rgba(0, 0, 0, .2); transition: left .15s; }
  .le-switch[aria-checked="true"] { background: var(--primary); }
  .le-switch[aria-checked="true"]::after { left: 18px; }
  .le-switch:hover:not(:disabled) { background: var(--surface-2); filter: brightness(.96); }
  .le-switch[aria-checked="true"]:hover:not(:disabled) { background: var(--primary); }
  .le-mascot { display: block; }
  /* Sidebar Space switcher (web/console-shell.ts). */
  .le-space-bar { position: relative; margin: 0 0 8px; }
  .le-space-btn { width: 100%; display: flex; align-items: center; gap: 8px; padding: 6px 8px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); color: var(--ink); cursor: pointer; text-align: left; transition: border-color .12s, background .12s; }
  .le-space-btn:hover { border-color: var(--ink-faint); background: var(--surface); }
  .le-space-dot { width: 24px; height: 24px; border-radius: 7px; background: var(--accent-soft); color: var(--accent-ink); font-size: 12px; font-weight: 700; display: grid; place-items: center; flex: none; }
  .le-space-meta { flex: 1; min-width: 0; display: grid; gap: 1px; }
  .le-space-k { font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: .05em; color: var(--ink-faint); line-height: 1.1; }
  .le-space-name { font-size: 13px; font-weight: 600; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.25; }
  .le-space-chev { flex: none; color: var(--ink-faint); }
  .le-space-pop { margin-top: 6px; padding: 8px; border: 1px solid var(--line); border-radius: 11px; background: var(--bg); box-shadow: 0 10px 26px rgba(0, 0, 0, .12); display: grid; gap: 6px; }
  .le-space-pop[hidden] { display: none; }
  .le-space-pop-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 0 4px 2px; font-size: 11px; font-weight: 650; text-transform: uppercase; letter-spacing: .04em; color: var(--ink-faint); }
  .le-space-list { display: grid; gap: 2px; max-height: 190px; overflow-y: auto; }
  .le-space-row { display: flex; align-items: center; gap: 2px; border-radius: 8px; }
  .le-space-row.is-active { background: var(--surface); }
  .le-space-item { flex: 1; min-width: 0; display: flex; align-items: center; gap: 7px; padding: 6px 7px; border: 0; border-radius: 8px; background: none; color: var(--ink); font-size: 13px; font-weight: 500; text-align: left; cursor: pointer; }
  .le-space-item:hover { background: var(--surface-2); }
  .le-space-row.is-active .le-space-item { font-weight: 600; }
  .le-space-mini-dot { width: 19px; height: 19px; border-radius: 5px; background: var(--surface-2); color: var(--ink-muted); font-size: 10.5px; font-weight: 700; display: grid; place-items: center; flex: none; }
  .le-space-row.is-active .le-space-mini-dot { background: var(--accent-soft); color: var(--accent-ink); }
  .le-space-item-name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .le-space-check { font-size: 12px; color: var(--accent-ink); flex: none; }
  .le-space-del { border: 0; background: none; color: var(--ink-faint); font-size: 13px; padding: 4px 6px; border-radius: 6px; cursor: pointer; flex: none; }
  .le-space-del:hover { background: var(--bad-soft); color: var(--bad); }
  .le-space-del.is-confirm { background: var(--bad-soft); color: var(--bad); font-size: 11px; font-weight: 600; }
  .le-space-add { width: 100%; border: 1px dashed var(--line); border-radius: 8px; background: none; color: var(--accent-ink); font-size: 12.5px; font-weight: 600; padding: 6px 8px; text-align: left; cursor: pointer; }
  .le-space-add:hover { background: var(--surface); border-color: var(--accent-ink); }
  .le-space-form { display: grid; gap: 6px; padding: 6px; border-radius: 8px; background: var(--surface); }
  .le-space-form[hidden] { display: none; }
  .le-space-form input { width: 100%; box-sizing: border-box; height: 30px; padding: 0 8px; font-size: 12.5px; border-radius: 7px; }
  .le-space-form-row { display: flex; justify-content: flex-end; gap: 6px; }
  .le-space-mini { height: 24px; padding: 0 8px; border-radius: 6px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 11.5px; font-weight: 500; cursor: pointer; }
  .le-space-mini:hover { background: var(--surface-2); }
  .le-space-mini.primary { border-color: var(--primary); background: var(--primary); color: var(--on-primary); }
  .le-space-err { margin: 0; font-size: 11.5px; color: var(--bad); padding: 0 4px; }
  .le-space-err[hidden] { display: none; }
  .le-sidebar.is-collapsed .le-space-btn { justify-content: center; padding: 5px; }
  .le-sidebar.is-collapsed .le-space-pop { position: fixed; left: 68px; top: 56px; width: 224px; z-index: 40; margin-top: 0; }
  .le-app.le-inbox-only .le-space-bar { display: none; }
  /* Unified Build Agent dialog (opened from sidebar on any page or from Radar / Agents). */
  .ba-dialog { width: min(920px, calc(100vw - 32px)); max-height: calc(100vh - 48px); padding: 0; border: 1px solid var(--line); border-radius: 18px; background: var(--bg); color: var(--ink); box-shadow: 0 24px 60px rgba(0, 0, 0, .22); overflow: hidden; }
  .ba-dialog::backdrop { background: rgba(20, 24, 25, .35); backdrop-filter: blur(3px); }
  .ba-dialog form { display: grid; grid-template-rows: auto auto minmax(0, 1fr) auto; max-height: calc(100vh - 50px); margin: 0; }
  .ba-head { display: flex; align-items: center; gap: 8px; padding: 16px 22px; border-bottom: 1px solid var(--line); }
  .ba-head h2 { margin: 0 auto 0 0; font-size: 18px; font-weight: 500; }
  .ba-head button { height: 34px; padding: 0 14px; border-radius: 9px; font-size: 13px; }
  .ba-steps { list-style: none; margin: 0; padding: 10px 22px; display: flex; flex-wrap: wrap; gap: 8px 18px; border-bottom: 1px solid var(--line); background: var(--surface); font-size: 12.5px; color: var(--ink-faint); }
  .ba-step { display: inline-flex; align-items: center; gap: 7px; cursor: pointer; }
  .ba-step-n { width: 20px; height: 20px; border-radius: 50%; border: 1px solid var(--line); background: var(--bg); color: var(--ink-faint); font-size: 11px; font-weight: 600; display: inline-grid; place-items: center; }
  .ba-step.is-active { color: var(--ink); font-weight: 600; }
  .ba-step.is-active .ba-step-n { border-color: var(--primary); background: var(--primary); color: var(--on-primary); }
  .ba-step.is-done { color: var(--ink-muted); }
  .ba-step.is-done .ba-step-n { border-color: transparent; background: var(--good-soft); color: var(--good); }
  .ba-body { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); overflow: auto; }
  .ba-body.single { grid-template-columns: minmax(0, 1fr); }
  .ba-body[hidden] { display: none; }
  .ba-col { display: grid; align-content: start; }
  .ba-col + .ba-col { border-left: 1px solid var(--line); background: var(--surface); }
  .ba-field { display: grid; gap: 8px; padding: 15px 22px; border-bottom: 1px solid var(--line); }
  .ba-field:last-child { border-bottom: 0; }
  .ba-field > label, .ba-field-k { font-size: 13.5px; font-weight: 600; }
  .ba-field .hint { margin: 0; line-height: 1.45; }
  .ba-field input[type="text"], .ba-field input[type="url"], .ba-field select { height: 38px; border-radius: 9px; font-size: 13.5px; width: 100%; box-sizing: border-box; }
  .ba-field textarea { min-height: 108px; border-radius: 9px; font-size: 13.5px; width: 100%; box-sizing: border-box; line-height: 1.5; }
  .ba-field textarea.mono { font-family: var(--font-mono); font-size: 12.5px; min-height: 150px; }
  .ba-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .ba-row > input, .ba-row > select { flex: 1 1 160px; }
  .ba-chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .ba-app-pick { display: grid; gap: 8px; }
  .ba-app-item { display: flex; align-items: center; gap: 10px; padding: 9px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); font-size: 13px; cursor: pointer; }
  .ba-app-item:hover { border-color: var(--ink-faint); }
  .ba-app-item input { width: auto; height: auto; margin: 0; }
  .ba-tool-card { display: grid; gap: 8px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); }
  .ba-tool-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; }
  .ba-safe-box { display: grid; gap: 6px; padding: 14px 16px; border-radius: 12px; background: var(--good-soft); color: var(--ink); font-size: 13px; line-height: 1.45; }
  .ba-safe-box strong { color: var(--good); }
  .ba-foot { padding: 12px 22px; border-top: 1px solid var(--line); font-size: 13px; color: var(--ink-muted); display: flex; align-items: center; gap: 10px; }
  .ba-foot .error { margin: 0 auto 0 0; }
  .ba-foot .ba-spacer { margin-right: auto; }
  @media (max-width: 860px) {
    .ba-body { grid-template-columns: minmax(0, 1fr); }
    .ba-col + .ba-col { border-left: 0; border-top: 1px solid var(--line); }
    .le-app { grid-template-columns: minmax(0, 1fr); }
    .le-sidebar { position: fixed; inset: 0 auto 0 0; z-index: 20; transform: translateX(-100%); transition: transform .2s; box-shadow: 0 0 24px rgba(0, 0, 0, .25); }
    .le-app.nav-open .le-sidebar { transform: none; }
    .le-menu-btn { display: block; }
    .le-head, .le-page { padding-left: 16px; padding-right: 16px; }
    .le-main { margin: 0; border-radius: 0; border: 0; box-shadow: none; }
  }
  @media (prefers-reduced-motion: reduce) { .le-sidebar { transition: none; } }
`
