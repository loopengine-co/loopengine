// CSS for the Agent Config page (web/agents-config-page.ts).

export const agentsConfigCss: string = `  /* Each tab panel is a .le-page column inside the shell's scrolling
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
  /* A workflow's own page stays inside its agent's header and tab shell; only
     the workflow-list intro gives way to the single-workflow view. */
  .wf-page-mode .wf-tab-head { display: none; }
  .wf-page { display: grid; gap: 20px; }
  /* Compact sub-bar inside the agent's Workflows tab: back link, Agents / Agent /
     Workflows / Workflow crumb, and Edit workflow; then the workflow hero card below. */
  .wf-page-head { display: grid; gap: 14px; }
  .wf-page-title-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
  .wf-page-title-row .wf-row-actions { flex: none; }
  .wf-page > :not(.wf-page-head), .wf-page-hero { max-width: 1076px; }
  .wf-page-title-row .wf-row-actions .le-btn-dark:hover:not(:disabled) { background: var(--primary); color: var(--on-primary); }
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
  .wf-st-item.is-warn .wf-st-v { color: var(--ink); }
  a.wf-st-wait { text-decoration: none; padding: 1px 8px; border-radius: 6px; background: var(--warn-soft, #fff4d6); }
  .wf-st-row { display: inline-flex; align-items: center; gap: 10px; }
  .wf-st-runs { font-size: 12.5px; }
  .wf-ov .wf-ov-head .wf-ov-edit { margin-left: auto; }
  /* The two groups: what it does (a draft), how it runs (at once). */
  .wf-ov-group { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 14px; padding-bottom: 10px; border-bottom: 1px solid var(--line); margin-bottom: -14px; }
  .wf-ov-group h3 { margin: 0; font-size: 20px; font-weight: 500; letter-spacing: -0.01em; }
  .wf-ov-group-how { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--ink-muted); }
  .wf-ov .wf-ways { grid-template-columns: repeat(2, minmax(0, 1fr)); }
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
  .wf-dev .wf-dev-url-row { max-width: 600px; }
  /* Fewer lines: on Overview, what a section holds sits on a soft fill
     instead of in a ruled box, and space separates the sections. */
  .wf-page .wf-page-hero { border: 0; padding: 0 0 22px; }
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
  .wf-page-id { margin: 0; font-size: 12.5px; color: var(--ink-faint); }
  .wf-page-id code { font-size: 12px; color: var(--ink-muted); background: var(--surface); padding: 1px 6px; border-radius: 5px; user-select: all; }
  .wf-page-meta { display: flex; flex-wrap: wrap; gap: 6px; font-size: 12.5px; margin-top: 4px; }
  .wf-page-meta-item { display: inline-flex; align-items: center; gap: 6px; min-height: 26px; padding: 2px 10px; border: 1px solid var(--line); border-radius: 7px; min-width: 0; color: var(--ink); }
  .wf-page-meta-k { font-size: 12px; font-weight: 400; color: var(--ink-faint); }
  .wf-page-meta-item a { color: var(--ink); font-weight: 600; text-decoration: none; }
  .wf-page-meta-item a:hover { text-decoration: underline; }
  @media (max-width: 860px) { .wf-page-hero { padding: 22px; } .wf-page-hero h1 { font-size: 28px; } }
  .wf-page .wf-page-body { padding: 0; gap: 16px; }
  /* Trial: a workflow's header in the agent Overview's style. */
  .wf-page-head.wf-page-ovstyle { gap: 0; max-width: 1076px; }
  .wf-page-ovstyle .ov-hero { padding: 30px 22px 24px; }
  .wf-page-ovstyle .ov-hero-text { gap: 8px; }
  .wf-page-ovstyle .ov-bar { margin-bottom: 0; }
  .wf-page-ovstyle .ov-pill { gap: 2px; color: var(--ink); font-size: 12.5px; }
  .wf-page-ovstyle .ov-pill[hidden] { display: none; }
  .wf-page-ovstyle button.ov-pill { cursor: pointer; }
  .wf-page-ovstyle .ov-bar-actions .le-btn-dark { height: 30px; padding: 0 13px; border-radius: 8px; font-size: 12.5px; }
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
  .wf-row-link { color: inherit; text-decoration: none; }
  .wf-row-head:hover .wf-row-link, .wf-row-link:focus-visible { text-decoration: underline; text-underline-offset: 3px; }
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
  /* An agent's workflows, as on Workflows: each its own box, lightly tinted with
     the main colour, two to a row on white with room between them. In a
     box: its icon, name and buttons, then how it starts, then its last run. */
  .wf-list-box.le-tile-list:not(.wf-page-box) { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; padding: 16px; background: var(--bg); border: 1px solid var(--line); border-radius: 6px; box-shadow: none; overflow: visible; }
  .wf-list-box.le-tile-list:not(.wf-page-box) > .wf-row { margin: 0; border: 1px solid color-mix(in srgb, var(--accent) 18%, var(--line)); border-radius: 12px; background: color-mix(in srgb, var(--accent) 6%, var(--bg)); box-shadow: 0 1px 2px rgba(0, 0, 0, .03); overflow: hidden; transition: border-color .12s, box-shadow .12s; }
  .wf-list-box.le-tile-list:not(.wf-page-box) > .wf-row:hover { border-color: color-mix(in srgb, var(--accent) 50%, var(--line)); box-shadow: 0 6px 18px rgba(0, 0, 0, .07); }
  .wf-list-box.le-tile-list:not(.wf-page-box) .wf-row-head { grid-template-columns: 34px minmax(0, 1fr) auto; grid-template-areas: "icon main actions" "chips chips chips"; align-items: start; row-gap: 8px; padding: 18px 20px; background: none; }
  .wf-list-box.le-tile-list:not(.wf-page-box) .wf-row-icon { grid-area: icon; width: 34px; height: 34px; border-radius: 10px; color: var(--accent); }
  .wf-list-box.le-tile-list:not(.wf-page-box) .wf-row-icon.live { color: var(--good); }
  .wf-list-box.le-tile-list:not(.wf-page-box) .wf-row-main { grid-area: main; align-self: center; }
  .wf-list-box.le-tile-list:not(.wf-page-box) .wf-row-main strong { font-size: 15px; font-weight: 600; }
  .wf-list-box.le-tile-list:not(.wf-page-box) .wf-row-head:hover .wf-row-link { text-decoration: none; }
  .wf-list-box.le-tile-list:not(.wf-page-box) .wf-row-head .wf-row-link:hover { text-decoration: underline; text-underline-offset: 3px; }
  .wf-list-box.le-tile-list:not(.wf-page-box) .wf-row-chips { grid-area: chips; padding-top: 4px; }
  /* Its chips, as on the Workflows page: how it starts (a shade deeper than
     the card, its icon in the main colour), then its last run. */
  .wf-row-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
  .wf-chip { display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--line); font-size: 12px; color: var(--ink-muted); white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  .wf-chip.wf-start { background: color-mix(in srgb, var(--accent) 11%, var(--bg)); border-color: transparent; font-weight: 500; }
  .wf-chip.wf-start svg { flex: none; color: var(--accent); }
  .wf-chip.wf-start.is-paused svg { color: var(--ink-faint); }
  .wf-chip.good { background: var(--good-soft); border-color: transparent; color: var(--good); font-weight: 600; }
  .wf-chip.warn { background: var(--warn-soft); border-color: transparent; color: var(--warn); font-weight: 600; }
  .wf-chip.bad { background: var(--bad-soft); border-color: transparent; color: var(--bad); font-weight: 600; }
  .wf-chip.run { background: var(--accent-soft); border-color: transparent; color: var(--accent-ink); font-weight: 600; }
  .wf-chip-next { font-size: 12px; color: var(--ink-faint); margin-left: 4px; white-space: nowrap; }
  .wf-list-box.le-tile-list:not(.wf-page-box) .wf-row-actions { grid-area: actions; }
  @media (prefers-reduced-motion: reduce) { .wf-list-box.le-tile-list:not(.wf-page-box) > .wf-row { transition: none; } }
  @media (max-width: 860px) { .wf-list-box.le-tile-list:not(.wf-page-box) { grid-template-columns: minmax(0, 1fr); padding: 12px; gap: 12px; } }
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
  .wfm-app input[name="msgUrl"] { margin: 0; max-width: none; }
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
  /* In a narrow box the pills drop under the name instead of squeezing it. */
  .hkc-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 6px 10px; padding: 12px 14px 0; }
  .hkc-title { display: grid; gap: 2px; min-width: 0; flex: 1 1 160px; }
  .hkc-title strong { font-size: 14px; font-weight: 600; color: var(--ink); overflow-wrap: anywhere; }
  .hkc-sub { font-size: 12px; color: var(--ink-muted); }
  .hkc-sub code { font-size: 11.5px; background: none; padding: 0; color: var(--ink-faint); }
  .hkc-pills { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; flex-shrink: 0; }
  .hkc-rules { display: flex; flex-wrap: wrap; gap: 6px; padding: 10px 14px 0; }
  /* One line of text (wrapping as text does), not a row of separate pieces. */
  .hkc-rule { display: inline-block; padding: 3px 9px; border-radius: 12px; background: var(--surface-2); font-size: 12px; line-height: 1.45; color: var(--ink-muted); max-width: 100%; overflow-wrap: anywhere; }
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
  .wf-dev-url-row { display: flex; gap: 8px; align-items: center; }
  .wf-dev-url-row .wf-dev-url { flex: 1 1 auto; min-width: 0; margin: 0; }
  .wf-dev-url-row { margin-top: 8px; }
  .wf-dev-url-save { flex: none; }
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
  .wf-dt-controls { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; margin: 0 0 26px; }
  /* Each: its icon, what it does, its switch; how it decides and what was saved under them. On, it takes the accent. */
  .wf-dt-card { display: grid; grid-template-columns: 38px minmax(0, 1fr) auto; column-gap: 14px; row-gap: 10px; align-items: start; padding: 16px 18px; border: 1px solid var(--line); border-radius: 14px; background: var(--bg); transition: border-color .15s, box-shadow .15s; }
  .wf-dt-card.is-on { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
  /* Delivery: the improvements row while Auto-improve is off. */
  .wfm-off { display: none; font-size: 12.5px; font-weight: 600; color: var(--ink-faint); }
  tr.wf-msg-nudges.is-off .wfm-always { display: none; }
  tr.wf-msg-nudges.is-off .wfm-off { display: inline; }
  tr.wf-msg-nudges.is-off .wfm-k { color: var(--ink-muted); }
  tr.wf-msg-nudges.is-off td { opacity: .5; }
  /* Improve from feedback: Auto-improve, how often, and Auto-publish. */
  .wf-ai { margin: 14px 0 16px; border: 1px solid var(--line); border-radius: 14px; background: var(--bg); overflow: hidden; transition: border-color .15s, box-shadow .15s; }
  .wf-ai.is-on { border-color: color-mix(in srgb, var(--accent) 55%, var(--line)); box-shadow: 0 0 0 3px var(--accent-soft); }
  .wf-ai-head { display: grid; grid-template-columns: 38px minmax(0, 1fr) auto; align-items: center; gap: 14px; padding: 16px 18px; }
  .wf-ai.is-on .wf-ai-head { background: linear-gradient(180deg, var(--accent-soft), transparent); }
  .wf-ai-icon { display: inline-grid; place-items: center; width: 38px; height: 38px; border-radius: 11px; background: var(--fill); color: var(--ink-muted); }
  .wf-ai-icon svg { width: 19px; height: 19px; }
  .wf-ai.is-on > .wf-ai-head .wf-ai-icon, .wf-ai-pub.is-on .wf-ai-icon { background: var(--accent); color: var(--on-accent); }
  .wf-ai-icon.is-sm { width: 30px; height: 30px; border-radius: 9px; }
  .wf-ai-icon.is-sm svg { width: 15px; height: 15px; }
  .wf-ai-text { display: grid; gap: 3px; min-width: 0; }
  .wf-ai-title { display: inline-flex; align-items: center; gap: 8px; font-size: 14.5px; font-weight: 650; color: var(--ink); }
  .wf-ai-title .le-pill { font-size: 11px; font-weight: 600; }
  .wf-ai-text .hint { font-size: 12.5px; line-height: 1.5; }
  .wf-ai-body { display: grid; gap: 0; padding: 0 18px 0 70px; border-top: 1px solid var(--line); }
  .wf-ai:not(.is-on) .wf-ai-body { opacity: .6; }
  .wf-ai-line { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; padding: 14px 0; border-bottom: 1px solid var(--line); }
  .wf-ai-k { width: 76px; font-size: 12.5px; font-weight: 600; color: var(--ink-muted); }
  .wf-ai-seg .wf-ai-cad { height: 28px; font-size: 12.5px; }
  .wf-ai-seg .wf-ai-cad:disabled { cursor: not-allowed; }
  .wf-ai-line > .hint { font-size: 12.5px; }
  .wf-ai-pub { display: grid; grid-template-columns: 30px minmax(0, 1fr) auto; gap: 12px; }
  .wf-ai .wf-fb-auto-more { padding: 10px 0 12px; }
  .wf-ai .wf-fb-auto-more summary { font-size: 12.5px; cursor: pointer; color: var(--ink-muted); }
  .wf-ai .wf-fb-auto-more p { margin: 6px 0 0; font-size: 12.5px; line-height: 1.5; }
  .wf-ai-status { display: block; padding: 0 18px 12px 70px; font-size: 12.5px; }
  .wf-ai-status:empty { display: none; }
  @media (max-width: 560px) { .wf-ai-head { grid-template-columns: minmax(0, 1fr) auto; } .wf-ai-head > .wf-ai-icon { display: none; } .wf-ai-k { width: auto; } .wf-ai-body, .wf-ai-status { padding-left: 18px; } }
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
  .wf-pub-anyway-box { display: grid; gap: 8px; margin-top: 8px; }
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
  .hd input:focus, .hd select:focus { outline: none; border-color: var(--accent); }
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
  .ed-body input:focus, .ed-body select:focus, .ed-body textarea:focus { outline: none; border-color: var(--accent); }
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
  /* Setup's Answer format: a field per box, its name, kind and note. */
  .af-section { grid-column: 1 / -1; }
  .af-section dt code { font-size: 12.5px; }
  #formatError { scroll-margin-bottom: 96px; }
  .af-kinds { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .ed-body form.add-source .af-kinds .hd-check { display: flex; flex-direction: row; align-items: flex-start; gap: 10px; }
  .ed-body form.add-source .af-kinds input, .ed-body form.add-source .af-req input { flex: none; width: 16px; height: 16px; min-height: 0; margin: 2px 0 0; padding: 0; accent-color: var(--accent); }
  .af-kinds .hd-check .hint { display: block; font-size: 12.5px; }
  #afRows { display: grid; gap: 10px; }
  .af-row { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) auto 32px; gap: 8px; align-items: center; padding: 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); }
  .af-row .af-choices, .af-row .af-about { grid-column: 1 / -1; }
  .ed-body form.add-source .af-row .af-req { display: inline-flex; flex-direction: row; align-items: center; gap: 6px; font-weight: 400; white-space: nowrap; }
  .af-row .af-remove { width: 32px; height: 32px; padding: 0; border: 0; border-radius: 8px; background: none; color: var(--ink-muted); font-size: 18px; }
  .af-row .af-remove:hover { background: var(--bad-soft); color: var(--bad); }
  .af-more { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 10px; }
  .af-more .af-link { margin-left: auto; }
  .af-link { padding: 0; border: 0; background: none; color: var(--ink-muted); font-size: 12.5px; text-decoration: underline; }
  @media (max-width: 520px) {
    .af-kinds { grid-template-columns: minmax(0, 1fr); }
    .af-row { grid-template-columns: minmax(0, 1fr) 32px; }
    .af-row .af-name { grid-column: 1; grid-row: 1; }
    .af-row .af-remove { grid-column: 2; grid-row: 1; }
    .af-row .af-type, .ed-body form.add-source .af-row .af-req { grid-column: 1 / -1; }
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
  .ov-settings { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ov-settings > section { margin: 0; padding: 20px 22px; background: var(--bg); min-width: 0; }
  .ov-settings > section.ov-wide { grid-column: 1 / -1; }
  .ov-settings pre { margin: 0; }
  @media (max-width: 860px) { .ov-hero { padding: 24px 22px 20px; } .ov-hero .le-mascot { display: none; } .ov-settings { grid-template-columns: minmax(0, 1fr); } }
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
  .agent-delete { display: grid; gap: 12px; padding: 20px 22px; border: 1px solid var(--bad-soft); background: color-mix(in srgb, var(--bad-soft) 35%, var(--bg)); }
  .agent-delete-row input { height: 34px; border-radius: 8px; }
  .agent-delete .delete-btn { height: 34px; border-radius: 8px; padding: 0 14px; }
  /* Advanced: a jump bar to its parts; Composio's tools as a list. */
  .adv-nav { margin: 0 0 28px; }
  .advanced-part { scroll-margin-top: 16px; }
  /* A tab's second part (Apps' keys, Settings' Advanced): set apart from the first. */
  .tab-panel.tab-part { margin-top: 36px; padding-top: 28px; border-top: 1px solid var(--line); }
  .tab-panel.tab-part::before { display: block; margin: 0 0 12px; font-size: 20px; font-weight: 600; letter-spacing: -0.01em; color: var(--ink); }
  /* Overview's workflows: part of one column with its intro. */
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
  .http-tool-keys-box {
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--surface);
    padding: 10px 12px;
    margin: 6px 0 12px;
    display: grid;
    gap: 8px;
  }
  .http-tool-keys-box[hidden] { display: none; }
  .http-tool-keys-title {
    font-size: 13px;
    font-weight: 600;
  }
  .http-tool-key-row {
    display: grid;
    gap: 6px;
  }
  .http-tool-key-head {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12.5px;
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
  /* Inside a Setup section (whose h2 is 18px), its subheadings sit a step below it. */
  .tab-panel[data-tab-panel^="setup-"] section h3,
  .tab-panel[data-tab-panel^="setup-"] .ab-add-head h3 { font-size: 15px; font-weight: 600; letter-spacing: 0; }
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
  .sched-chip.good { background: var(--good-soft); border-color: transparent; color: var(--good); font-weight: 600; }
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
  /* A channel that's set up: tinted and outlined, so it stands out from the ones that aren't. */
  .msg-card.is-set { background: color-mix(in srgb, var(--accent-soft) 55%, var(--bg)); box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--accent) 60%, transparent); }
  .msg-card.is-set .sched-icon { color: var(--accent-ink, var(--accent)); }
  .msg-card-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .msg-card-foot button { flex: none; height: 32px; padding: 0 14px; border-radius: 9px; font-size: 13px; }
  @media (max-width: 860px) { .msg-cards { grid-template-columns: minmax(0, 1fr); } }
  /* Setup → Tools: the apps the agent has, then Add more (the
     workspace's connected apps), all as cards. */
  .ab-intro { margin: 0 0 24px; max-width: 760px; }
  /* An agent's apps: each its own box, two to a row, so a lone app
     doesn't sit beside an empty cell. */
  .le-grid.le-tile-grid.ab-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-flow: dense; gap: 12px; padding: 0; background: none; box-shadow: none; border-radius: 0; }
  .le-grid.le-tile-grid.ab-cards > .ab-card { margin: 0; border: 1px solid var(--line); border-radius: 10px; }
  .ab-card { display: grid; gap: 12px; align-content: start; padding: 20px 22px; background: var(--bg); min-width: 0; }
  .ab-card:has(.app-pick) { grid-column: 1 / -1; }
  .ab-card .sched-icon svg { width: 16px; height: 16px; }
  .ab-card .sched-icon { position: relative; overflow: hidden; }
  .ab-card .sched-icon .ab-app-icon { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; padding: 3px; box-sizing: border-box; background: var(--bg); }
  /* An app added to this agent: highlighted like a channel that's set up (.msg-card.is-set). */
  .ab-card.is-added { background: var(--accent-soft); border-color: color-mix(in srgb, var(--accent) 32%, var(--line)); position: relative; z-index: 1; }
  .ab-card.is-added .sched-icon { color: var(--accent-ink, var(--accent)); }
  .ab-added-chip { display: inline-flex; align-items: center; gap: 4px; background: var(--good-soft); border-color: transparent; color: var(--good); font-weight: 600; }
  .ab-sub { font-size: 12px; color: var(--ink-faint); font-family: var(--font-mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ab-desc { margin: 0; font-size: 13px; line-height: 1.5; color: var(--ink-muted); overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
  .ab-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-top: auto; }
  .ab-actions { display: inline-flex; gap: 6px; flex-wrap: wrap; margin-left: auto; }
  .ab-actions button { height: 30px; padding: 0 12px; border-radius: 8px; font-size: 12.5px; white-space: nowrap; }
  .ab-actions .delete-btn { background: var(--bg); border-color: var(--line); color: var(--bad); }
  .ab-actions .delete-btn:hover:not(:disabled) { background: var(--bad-soft); border-color: var(--bad-soft); }
  .ab-card .app-pick { margin-top: 4px; }
  .rule-when { display: grid; gap: 8px; padding: 10px 12px; border: 1px solid var(--line); border-radius: var(--radius); }
  .rule-when-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; font-weight: 500; }
  .rule-when-head select { font: inherit; font-size: 12.5px; padding: 3px 6px; }
  #ruleWhenRows { display: grid; gap: 6px; }
  #ruleWhenRows:empty { display: none; }
  .rule-when-row { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) auto; gap: 6px; align-items: center; }
  .rule-when-row input, .rule-when-row select { font: inherit; font-size: 13px; padding: 5px 7px; min-width: 0; }
  .rule-when-remove { padding: 2px 8px; font-size: 15px; line-height: 1; }
  .rule-when-add { justify-self: start; font-size: 12.5px; }
  .ab-empty { padding: 22px; border: 1px dashed var(--line); font-size: 13px; color: var(--ink-muted); }
  .ab-add-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin: 36px 0 14px; }
  .tab-panel .ab-add-head h3 { margin: 0; }
  .ab-pane[hidden] { display: none; }
  .ab-pane-hint { margin: -2px 0 12px; }
  .ab-search { display: flex; gap: 8px; margin: 0 0 14px; max-width: 520px; }
  .ab-search .le-search { flex: 1; }
  .ab-search .le-search input { width: 100%; }
  .ab-search button { height: 36px; border-radius: 9px; }
  #appsUpdateStatus:empty, #appsInstallStatus:empty { display: none; }
  @media (max-width: 860px) { .le-grid.le-tile-grid.ab-cards { grid-template-columns: minmax(0, 1fr); } }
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
  /* A tool's other rules, opened from its note. */
  .pm-more summary { cursor: pointer; list-style: none; }
  .pm-more summary::-webkit-details-marker { display: none; }
  .pm-more summary::after { content: " ▾"; }
  .pm-more[open] summary::after { content: " ▴"; }
  .pm-others { list-style: none; margin: 6px 0 2px; padding: 0; display: grid; gap: 6px; font-size: 12px; }
  .pm-others li { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .pm-others .delete-btn { font-size: 12px; padding: 2px 8px; }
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

  /* Agent Overview quick-action & guardrail bar */
  /* Its week, joined under the bar: one block, then the gap. */
  .ov-week { display: flex; align-items: center; gap: 8px 22px; flex-wrap: wrap; padding: 12px 16px; border: 1px solid var(--line); border-top: 0; background: var(--bg); font-size: 13px; margin-bottom: 18px; }
  .ov-bar:has(+ .ov-week) { margin-bottom: 0; }
  .ov-week-k { font-size: 11.5px; font-family: var(--font-mono); color: var(--ink-faint); }
  .ov-week-cell { display: inline-flex; align-items: baseline; gap: 6px; color: var(--ink-muted); text-decoration: none; }
  .ov-week-cell b { font-size: 18px; font-weight: 600; color: var(--ink); }
  .ov-week-cell.warn b { color: var(--warn); }
  .ov-week-cell.bad b { color: var(--bad); }
  .ov-week-cell:hover span { text-decoration: underline; }
  .ov-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 12px 16px; border: 1px solid var(--line); border-top: 0; background: var(--surface); margin-bottom: 18px; }
  .ov-bar-stats, .ov-bar-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .ov-pill { display: inline-flex; align-items: center; height: 26px; padding: 0 10px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); font-size: 12px; font-weight: 500; color: var(--ink-muted); text-decoration: none; white-space: nowrap; }
  .ov-pill:hover { color: var(--ink); border-color: var(--ink-faint); }
  .ov-pill.strong { background: var(--accent-soft); color: var(--accent-ink); border-color: transparent; font-weight: 600; }
  .ov-pill.good { background: var(--good-soft); color: var(--good); border-color: transparent; }
  .ov-bar-actions .le-btn-dark { height: 30px; padding: 0 13px; border-radius: 8px; font-size: 12.5px; display: inline-flex; align-items: center; text-decoration: none; }
  .ov-action-ghost { height: 30px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 12.5px; font-weight: 500; display: inline-flex; align-items: center; text-decoration: none; }
  .ov-action-ghost:hover { background: var(--surface); }
  /* Promoted Policies & Guards tab card */
  .pol-guards-card { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; padding: 14px 18px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); margin: 0 0 16px; }
  .pol-guards-main { display: grid; gap: 4px; min-width: 0; flex: 1; }
  .pol-guards-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 14px; }
  .pol-sim-link { height: 32px; padding: 0 14px; border-radius: 8px; font-size: 12.5px; display: inline-flex; align-items: center; text-decoration: none; white-space: nowrap; }
  /* Agent Runs tab */
  .ov-recent { margin-top: 22px; display: grid; gap: 10px; }
  .ov-recent-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .ov-recent-head h3 { margin: 0; font-size: 15px; font-weight: 600; }
  .ov-recent-links { display: flex; gap: 14px; font-size: 12.5px; }
  .ov-recent-links a { color: var(--accent-ink); font-weight: 600; text-decoration: none; }
  .ov-recent-links a:hover { text-decoration: underline; }
  .ag-runs-list { border: 1px solid var(--line); border-radius: 12px; overflow: hidden; background: var(--bg); }
  .ag-run-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 16px; align-items: center; padding: 12px 16px; border-top: 1px solid var(--line); color: var(--ink); text-decoration: none; }
  .ag-run-row:first-child { border-top: 0; }
  .ag-run-row:hover { background: var(--surface); }
  .ag-run-main { display: grid; gap: 2px; min-width: 0; color: inherit; text-decoration: none; }
  a.ag-run-main:hover .ag-run-title { text-decoration: underline; }
  .ag-run-title { font-weight: 600; font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ag-run-sub { font-size: 12.5px; color: var(--ink-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ag-run-side { display: inline-flex; align-items: center; gap: 8px; white-space: nowrap; }
  .ag-trace-btn { height: 26px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 12px; font-weight: 500; cursor: pointer; }
  .ag-trace-btn:hover { background: var(--surface-2); border-color: var(--ink-faint); }
  /* Overview as joined rounded boxes (the reference dashboard's grid):
     every box has its own small radius and shares one line with its
     neighbours (they overlap by 1px); the grey behind shows in the corners,
     so each reads as a box of its own. */
  [data-tab-panel="overview"] .ov-block { background: var(--line); border-radius: 6px; display: grid; box-shadow: inset 0 0 0 1px var(--line); }
  [data-tab-panel="overview"] .ov-block > .ov-hero,
  [data-tab-panel="overview"] .ov-block > .ov-bar,
  [data-tab-panel="overview"] .ov-block > .ov-week,
  [data-tab-panel="overview"] .ov-block > .ov-roles { border: 1px solid var(--line); border-radius: 6px; margin: 0; position: relative; }
  [data-tab-panel="overview"] .ov-block > .ov-hero { background: var(--bg); }
  [data-tab-panel="overview"] .ov-block > .ov-bar,
  [data-tab-panel="overview"] .ov-block > .ov-week,
  [data-tab-panel="overview"] .ov-block > .ov-roles { margin-top: -1px; }
  /* Skills: Install from GitHub. */
  .skill-add-btns { display: flex; gap: 8px; flex-wrap: wrap; }
  .skill-import { margin-top: 12px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); display: grid; gap: 10px; }
  .skill-import[hidden] { display: none; }
  .skill-import label { display: grid; gap: 6px; font-size: 13px; }
  .skill-import-row { display: flex; gap: 8px; }
  .skill-import-row input { flex: 1; min-width: 0; }
  .skill-import-list { display: grid; gap: 8px; margin-bottom: 10px; }
  .skill-import-item { display: flex !important; grid-template-columns: none; gap: 10px; align-items: flex-start; }
  .skill-import-item > span { display: grid; gap: 2px; }
  .skill-import-status { margin: 0; }
  .skill-import-status:empty { display: none; }
  /* A <section>, so margin is set here: the page's "section { margin-bottom }"
     would leave a stripe of the block's line colour under it. */
  .ov-run-card { display: grid; gap: 12px; padding: 16px 18px; border: 1px solid var(--line); border-radius: 6px; margin: -1px 0 0; background: var(--bg); }
  .ov-run-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .ov-run-head h3 { margin: 0; font-size: 15px; font-weight: 600; }
  .ov-run-form { display: grid; gap: 10px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); }
  .ov-run-form[hidden] { display: none; }
  .ov-run-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .ov-run-row input[type="text"] { flex: 1; min-width: 200px; }
  .ov-run-textarea { width: 100%; box-sizing: border-box; resize: vertical; min-height: 54px; font-family: inherit; font-size: 13px; line-height: 1.45; }
  .ov-skill-chips { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .ov-skill-chips-label { font-size: 11.5px; color: var(--ink-faint); font-weight: 500; }
  .ov-skill-chip { display: inline-flex; align-items: center; height: 24px; padding: 0 9px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); color: var(--ink-muted); font-size: 11.5px; font-weight: 500; cursor: pointer; font-family: inherit; }
  .ov-skill-chip:hover { border-color: var(--accent); color: var(--accent-ink); background: var(--accent-soft); }
  .ov-run-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  .ov-run-grid label, .ov-run-label { display: grid; gap: 5px; font-size: 12.5px; color: var(--ink-muted); }
  .ov-run-grid input, .ov-run-grid select, .ov-run-label input { width: 100%; box-sizing: border-box; }
  .ov-run-out { padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); font-size: 13px; }
  .ov-sched-row { display: flex; align-items: center; justify-content: space-between; gap: 10px 16px; flex-wrap: wrap; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); }
  .ov-sched-row + .ov-sched-row { margin-top: 8px; }
  .ov-sched-info { display: grid; gap: 3px; min-width: 0; flex: 1; }
  .ov-sched-prompt { font-size: 12.5px; color: var(--ink-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 68ch; }
  .ov-run-foot { padding-top: 10px; border-top: 1px solid var(--line); font-size: 12.5px; color: var(--ink-muted); }
  .ov-run-ch { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
  .ov-run-ch code { font-size: 11.5px; }
  @media (max-width: 860px) { .ov-run-grid { grid-template-columns: minmax(0, 1fr); } }
  .ov-role { display: flex; align-items: center; justify-content: space-between; gap: 10px 16px; flex-wrap: wrap; padding: 12px 16px; }
  .ov-role + .ov-role { border-top: 1px solid var(--line); }
  .ov-role-main { display: flex; align-items: baseline; gap: 6px 10px; flex-wrap: wrap; min-width: 0; }
  .ov-role-k { font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--ink-faint); }
  .ov-role-title { font-size: 15px; }
  .ov-role-title code { font-size: 14px; font-weight: 600; background: none; padding: 0; }
  .ov-role-ver { font-weight: 500; color: var(--ink-muted); font-size: 13px; }
  .ov-role-meta { font-size: 12px; color: var(--ink-faint); }
  .ov-role-meta code { font-size: 11.5px; }
  .ov-role-chips { display: inline-flex; gap: 6px; flex-wrap: wrap; }
  .sched-chip.ov-role-feats { cursor: default; }
  .sched-chip.ov-role-keys { cursor: pointer; font-family: inherit; }
  .ov-role-app { border-left: 2px solid var(--warn); padding-left: 6px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12.5px; color: var(--ink); }
  .ov-role-app a { font-weight: 600; color: inherit; }
  .ov-role-app button { padding: 3px 10px; font-size: 12px; }
  .ov-role-actions { display: flex; gap: 8px; flex-wrap: wrap; }
  .ov-role-status:empty { display: none; }
  .ov-role-status { margin: 0; padding: 0 16px 10px; }
  [data-tab-panel="overview"] .ov-block > .ov-settings { gap: 0; border: 0; margin-top: -1px; background: none; }
  [data-tab-panel="overview"] .ov-block > .ov-settings > section { border: 1px solid var(--line); border-radius: 6px; background: var(--surface); }
  [data-tab-panel="overview"] .ov-block > .ov-settings > section + section { margin-left: -1px; }
  /* The full-width box lines up with both edges, and its values with the ones above. */
  [data-tab-panel="overview"] .ov-block > .ov-settings > section.af-section { margin: -1px 0 0; }
  .ov-settings .kv { grid-template-columns: minmax(120px, max-content) minmax(0, 1fr); }
  [data-tab-panel="runs"] .ov-week { border: 1px solid var(--line); border-radius: 10px; }
  [data-tab-panel="runs"] .ag-runs-list { border: 0; border-radius: 6px; background: var(--line); overflow: visible; display: grid; box-shadow: inset 0 0 0 1px var(--line); }
  [data-tab-panel="runs"] .ag-runs-list .ag-run-row { border: 1px solid var(--line); border-radius: 6px; background: var(--bg); }
  [data-tab-panel="runs"] .ag-runs-list .ag-run-row + .ag-run-row { margin-top: -1px; }
  [data-tab-panel="overview"] .ov-recent { margin-top: 22px; }
  [data-tab-panel="overview"] .ag-runs-list { border: 0; border-radius: 6px; background: var(--line); overflow: visible; display: grid; box-shadow: inset 0 0 0 1px var(--line); }
  [data-tab-panel="overview"] .ag-runs-list .ag-run-row { border: 1px solid var(--line); border-radius: 6px; background: var(--bg); }
  [data-tab-panel="overview"] .ag-runs-list .ag-run-row + .ag-run-row { margin-top: -1px; }
  @media (max-width: 860px) { [data-tab-panel="overview"] .ov-block > .ov-settings > section + section { margin-left: 0; margin-top: -1px; } }

  /* Lists that join their rows as rounded boxes (dev-ui-styles' .le-tile-list). */
  .wf-list-box.le-tile-list, .pm-list.le-tile-list { border: 0; border-radius: 6px; background: var(--line); overflow: visible; }
  .wf-list-box.le-tile-list > .wf-row + .wf-row, .pm-list.le-tile-list > .pm-row + .pm-row { border-top: 1px solid var(--line); }
  .pm-list.le-tile-list > .pm-row:hover { background: var(--surface); }
  /* Setup sections: rounded tables, unified Tools cards, collapsible Keys. */
  [data-tab-panel="setup-tools"] table { border: 1px solid var(--line); border-radius: 6px; border-spacing: 0; overflow: hidden; }
  [data-tab-panel="setup-danger"] .agent-delete { border-radius: 6px; }
  .code-tool-src { min-height: 220px; font: 12.5px/1.5 var(--font-mono); tab-size: 2; }
  .setup-sec-head { display: grid; gap: 3px; margin: 0 0 14px; }
  .setup-sec-head h2 { margin: 0; font-size: 18px; font-weight: 650; letter-spacing: -.015em; }
  .setup-sec-head p { margin: 0; font-size: 13px; }
  .setup-custom-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-top: 8px; }
  .setup-custom-card { display: flex; flex-direction: column; justify-content: space-between; align-items: flex-start; gap: 12px; padding: 14px 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }
  .setup-custom-card strong { font-size: 14px; display: block; margin-bottom: 4px; }
  .setup-custom-card p { margin: 0; font-size: 12.5px; line-height: 1.5; }
  .gw-status-card { display: grid; gap: 12px; padding: 14px 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); margin-bottom: 14px; }
  .gw-status-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
  .gw-status-title { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .gw-status-title strong { font-size: 14px; }
  .gw-status-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .gw-prov-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .gw-prov-item { display: grid; gap: 6px; align-content: space-between; padding: 11px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); }
  .gw-prov-item.is-connected { border-color: color-mix(in srgb, var(--good) 40%, var(--line)); }
  .gw-prov-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .gw-prov-top strong { font-size: 13.5px; }
  .gw-prov-sub { font-size: 12px; line-height: 1.4; }
  .gw-prov-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 2px; }
  /* Choose tools: a row per tool, its checkbox and name beside each
     other, its permission at the right. Each row's label sits in the
     popup's form, so the form's own field rules (".ed-body form.add-source
     label" a bold grid, "form.add-source select" full width) would win
     on specificity alone: these match them and override. */
  .ts-item { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 6px 2px; border-bottom: 1px solid var(--line); }
  .ts-item:last-child { border-bottom: none; }
  .ed-body form.add-source label.ts-item-main, form.add-source label.ts-item-main { display: flex; flex-direction: row; align-items: flex-start; gap: 8px; flex: 1; min-width: 0; margin: 0; cursor: pointer; font-size: 12.5px; font-weight: 400; }
  .ts-item-main input[type="checkbox"] { width: auto; margin-top: 3px; flex-shrink: 0; }
  .ed-body form.add-source select.ts-decision, form.add-source select.ts-decision { height: 26px; padding: 0 8px; font-size: 12px; border-radius: 6px; width: auto; flex-shrink: 0; margin-top: 1px; }
  @media (max-width: 720px) { .gw-prov-grid { grid-template-columns: minmax(0, 1fr); } }
  .setup-ab-subhead { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin: 20px 0 8px; font-size: 14px; font-weight: 600; }
  .setup-keys { margin-top: 18px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); overflow: hidden; }
  .setup-keys-sum { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 16px; cursor: pointer; font-size: 13.5px; font-weight: 600; list-style: none; }
  .setup-keys-sum::-webkit-details-marker { display: none; }
  .setup-keys-body { padding: 0 16px 14px; border-top: 1px solid var(--line); background: var(--bg); }
  .tools-active-sec { margin-bottom: 18px; }
  .tt-filters { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 10px; }
  .tt-filter-btn { display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 10px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); color: var(--ink-muted); font-size: 12px; font-weight: 500; cursor: pointer; }
  .tt-filter-btn:hover { background: var(--surface); color: var(--ink); }
  .tt-filter-btn.is-active { background: var(--primary); border-color: var(--primary); color: var(--on-primary); }
  .tt-filter-n { opacity: .8; font-size: 11px; }
  .tt-wrap { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .tt-pill { display: inline-flex; align-items: center; height: 21px; padding: 0 8px; border-radius: 999px; font-size: 11px; font-weight: 600; letter-spacing: .01em; border: 1px solid transparent; white-space: nowrap; }
  .tt-mcp { background: var(--accent-soft); color: var(--accent-ink); border-color: color-mix(in srgb, var(--accent) 28%, transparent); }
  .tt-http { background: var(--warn-soft); color: var(--warn); border-color: color-mix(in srgb, var(--warn) 30%, transparent); }
  .tt-code { background: var(--surface-2); color: var(--ink); border-color: var(--line); }
  .tt-gateway { background: color-mix(in srgb, #7c3aed 12%, transparent); color: #7c3aed; border-color: color-mix(in srgb, #7c3aed 26%, transparent); }
  .tt-agent { background: color-mix(in srgb, #0284c7 12%, transparent); color: #0284c7; border-color: color-mix(in srgb, #0284c7 26%, transparent); }
  .tt-src { font-size: 11.5px; color: var(--ink-muted); }
  @media (max-width: 720px) { .setup-custom-grid { grid-template-columns: minmax(0, 1fr); } }

  /* Evaluate & Improve tab */
  .ev-bench { display: grid; gap: 16px; max-width: 980px; }
  .ev-grad { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; padding: 14px 18px; border: 1px solid color-mix(in srgb, var(--good) 45%, var(--line)); border-radius: 12px; background: var(--good-soft); }
  .ev-bar-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .ev-cases { display: grid; gap: 14px; }
  .ev-case { display: grid; gap: 10px; padding: 16px 18px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg); }
  .ev-case.is-pass { border-color: color-mix(in srgb, var(--good) 45%, var(--line)); }
  .ev-case-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .ev-case-actions { display: flex; gap: 8px; align-items: center; }
  .ev-in { width: 100%; box-sizing: border-box; font-size: 13.5px; line-height: 1.5; border-radius: 8px; }
  .ev-out { display: grid; gap: 10px; padding: 14px 16px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); }
  .ev-md.markdown-body { min-height: 0; max-height: 420px; padding: 10px 12px; font-size: 13.5px; line-height: 1.55; background: var(--bg); }
  .ev-md.markdown-body > :first-child { margin-top: 0; }
  .ev-md.markdown-body > :last-child { margin-bottom: 0; }
  .ev-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12px; }
  .ev-tools code { padding: 2px 6px; border-radius: 5px; background: var(--bg); border: 1px solid var(--line); }
  .ev-sim { padding: 10px 12px; border-radius: 8px; border: 1px solid color-mix(in srgb, var(--warn) 40%, var(--line)); background: var(--warn-soft); font-size: 12.5px; display: grid; gap: 6px; }
  .ev-sim ul { margin: 0; padding-left: 18px; display: grid; gap: 4px; }
  .ev-judge-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .ev-teach { display: grid; gap: 10px; padding-top: 10px; border-top: 1px solid var(--line); }
  .ev-teach label { display: grid; gap: 6px; font-size: 13px; }
  .ev-teach textarea { min-height: 92px; width: 100%; box-sizing: border-box; }
  .ev-teach input, .ev-teach select { width: 100%; box-sizing: border-box; }
  .ev-add-row { display: flex; justify-content: flex-start; gap: 8px; flex-wrap: wrap; }
  .ev-case-title { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .ev-run-case-in { display: grid; gap: 4px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); font-size: 13px; white-space: pre-wrap; }
  .ev-case-judge { padding: 9px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); font-size: 12.5px; display: grid; gap: 4px; }
  .ev-case-judge ul { margin: 4px 0 0; padding-left: 18px; display: grid; gap: 3px; }
  .ev-empty { display: grid; gap: 10px; padding: 16px 18px; border: 1px dashed var(--line); border-radius: 12px; background: var(--surface); font-size: 13.5px; }
  .ev-new-case { display: grid; gap: 10px; padding: 14px 16px; border: 1px solid color-mix(in srgb, var(--accent) 35%, var(--line)); border-radius: 12px; background: var(--bg); }
  .ev-cand-card { padding: 14px 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }
  .ev-judge-select { height: 32px; min-width: 220px; max-width: 340px; font-size: 12.5px; }
  .ev-link-btn { display: inline-flex; align-items: center; height: 32px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-size: 13px; font-weight: 500; text-decoration: none; white-space: nowrap; }
  .ev-link-btn:hover { background: var(--surface); }
  .ev-link-btn.primary { background: var(--primary); border-color: var(--primary); color: var(--on-primary); }
  .ev-link-btn.primary:hover { opacity: .9; }
  /* Self-Improve engine panel inside Evaluate tab */
  .ev-auto-box-text { display: grid; gap: 3px; min-width: 0; }
  .ev-auto-box-text strong { font-size: 13.5px; }
  .ev-draft-pre { margin: 0; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); font-size: 12.5px; line-height: 1.5; white-space: pre-wrap; max-height: 200px; overflow: auto; font-family: var(--font-mono); }
  .ev-judge-list { display: grid; gap: 6px; }
  .ev-judge-item { display: flex; align-items: flex-start; gap: 8px; font-size: 12.5px; padding: 7px 10px; border-radius: 8px; background: var(--bg); border: 1px solid var(--line); }
  .ev-watch { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 12px 14px; border-radius: 10px; border: 1px solid var(--line); background: var(--surface); }
  .ev-watch.is-regressed { border-color: color-mix(in srgb, var(--bad) 45%, var(--line)); background: var(--bad-soft); }
  .ev-watch.is-improved { border-color: color-mix(in srgb, var(--good) 45%, var(--line)); background: var(--good-soft); }
  .ev-golden { display: grid; gap: 10px; padding: 14px 16px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); }
  .ev-golden-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
  .ev-golden-list, .ev-cand-list { display: grid; gap: 6px; }
  .ev-golden-row, .ev-cand-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); font-size: 13px; }
  .ev-golden-main { display: flex; align-items: baseline; gap: 6px; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .ev-cand-side { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .ev-cand-box { display: grid; gap: 8px; padding-top: 10px; border-top: 1px solid var(--line); }
  .ev-cand-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-size: 13px; }
  .ev-cand-main { display: grid; gap: 3px; min-width: 0; }
  .ev-cand-top { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .ev-bench > .ev-sec { margin: 0; }
  .ev-sec { display: grid; gap: 14px; padding: 18px 20px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg); min-width: 0; }
  .ev-sec h2 { margin: 0; font-size: 16px; font-weight: 650; letter-spacing: 0; }
  .ev-sec-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px 16px; flex-wrap: wrap; }
  .ev-sec-head > div:first-child { flex: 1 1 280px; min-width: 0; }
  .ev-review { border-color: color-mix(in srgb, var(--accent) 45%, var(--line)); scroll-margin-top: 12px; }
  .ev-n { font-weight: 500; color: var(--ink-faint); }
  .ev-status { margin: 0; }
  .ev-label { font-size: 12.5px; font-weight: 600; color: var(--ink); }
  .ev-why, .ev-notes { margin: 0; padding-left: 18px; display: grid; gap: 6px; font-size: 13.5px; color: var(--ink); }
  .ev-why .hint { display: block; }
  .ev-diffs, .ev-full { display: grid; gap: 10px; min-width: 0; }
  .ev-full { margin-top: 8px; }
  .ev-diff { display: grid; gap: 6px; min-width: 0; }
  .ev-diff-lines { border: 1px solid var(--line); border-radius: 8px; overflow: auto; max-height: 320px; font-size: 13px; line-height: 1.5; }
  .ev-diff-line { display: grid; grid-template-columns: 22px minmax(0, 1fr); padding: 4px 10px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .ev-diff-line.is-add { background: var(--good-soft); }
  .ev-diff-line.is-del { background: var(--bad-soft); }
  .ev-ask { display: grid; gap: 10px; padding: 12px 14px; border: 1px solid color-mix(in srgb, var(--warn) 40%, var(--line)); border-radius: 10px; background: var(--warn-soft); }
  .ev-ask label { display: grid; gap: 6px; font-size: 13px; }
  .ev-ask input, #evAnywayReason { width: 100%; box-sizing: border-box; }
  .ev-conflicts { display: grid; gap: 12px; padding: 12px 14px; border: 1px solid color-mix(in srgb, var(--warn) 45%, var(--line)); border-radius: 10px; background: var(--warn-soft); }
  .ev-conflict { display: grid; gap: 8px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); }
  .ev-conflict-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 10px; font-size: 13.5px; }
  .ev-conflict-cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .ev-conflict-side { display: grid; gap: 4px; min-width: 0; }
  .ev-conflict-pre { margin: 0; padding: 8px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); font-size: 12.5px; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 220px; overflow: auto; }
  .ev-conflict-picks { display: flex; flex-wrap: wrap; gap: 8px; }
  .ev-choice { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); font-size: 13px; cursor: pointer; }
  .ev-choice.is-on { border-color: var(--accent-ink); background: var(--accent-soft); font-weight: 600; }
  @media (max-width: 720px) { .ev-conflict-cols { grid-template-columns: minmax(0, 1fr); } }
  .ev-check summary, .ev-settings > summary, .ev-sec details > summary { cursor: pointer; }
  .ev-check { padding: 10px 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); font-size: 13.5px; }
  .ev-check.is-good { border-color: color-mix(in srgb, var(--good) 45%, var(--line)); background: var(--good-soft); }
  .ev-check.is-bad { border-color: color-mix(in srgb, var(--bad) 45%, var(--line)); background: var(--bad-soft); }
  .ev-check.is-warn { border-color: color-mix(in srgb, var(--warn) 45%, var(--line)); background: var(--warn-soft); }
  .ev-warn { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 8px 0 0; font-size: 13px; color: var(--ink-muted); }
  .ev-check .ev-judge-list { margin-top: 10px; }
  .ev-good-btn.is-on { background: var(--good-soft); border-color: color-mix(in srgb, var(--good) 45%, var(--line)); color: var(--good); }
  .ev-case-actions .ev-x { width: 32px; height: 32px; padding: 0; color: var(--ink-muted); }
  .ev-job { display: inline-flex; align-items: center; gap: 6px; }
  .ev-settings { gap: 0; }
  .ev-settings[open] { gap: 14px; }
  .ev-settings > summary h2 { display: inline; }
  .ev-set-row { display: flex; align-items: center; justify-content: space-between; gap: 12px 20px; flex-wrap: wrap; padding: 12px 0; border-top: 1px solid var(--line); }
  .ev-set-row .ev-auto-box-text { flex: 1 1 280px; }
  .ev-set-ctl { display: flex; align-items: center; gap: 10px; max-width: 100%; }
  .ev-set-ctl select { height: 32px; font-size: 12.5px; max-width: 100%; }
  .ev-versions { list-style: none; margin: 0; padding: 0; display: grid; }
  .ev-versions li { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 32px; padding: 8px 0; border-top: 1px solid var(--line); font-size: 13px; }
  .ev-versions li:first-child { border-top: 0; }
  .ev-more { display: flex; flex-wrap: wrap; gap: 6px 18px; margin: 0; }
  .ag-rate { display: inline-flex; align-items: center; gap: 6px; }
  .ag-rate-form { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 4px 0 0; }
  .ag-rate-form input { flex: 1 1 260px; min-width: 0; }
  @media (max-width: 760px) { .ag-run-row { grid-template-columns: minmax(0, 1fr); } .ag-run-side { flex-wrap: wrap; } .ev-case-head { flex-wrap: wrap; } }
  @media (max-width: 760px) { .ev-auto-grid { grid-template-columns: minmax(0, 1fr); } }
  /* Setup -> Memory panel */
  .mem-head-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
  .mem-status-left { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .mem-head-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .mem-meter { width: 92px; height: 6px; border-radius: 999px; background: var(--line); overflow: hidden; display: inline-block; }
  .mem-meter-fill { display: block; height: 100%; background: var(--accent); border-radius: 999px; }
  .mem-meter-fill.warn { background: var(--warn); }
  .mem-box { padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); margin-bottom: 12px; display: grid; gap: 10px; }
  .mem-settings-grid { display: grid; gap: 8px; }
  .mem-field { display: flex; align-items: center; gap: 10px; font-size: 13px; }
  .mem-field input[type="number"] { width: 120px; }
  .mem-check { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; cursor: pointer; }
  .mem-edit-grid { display: grid; gap: 8px; width: 100%; }
  .mem-edit-opts { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .mem-edit-opts input[type="text"] { flex: 1 1 200px; min-width: 0; }
  .mem-textarea { width: 100%; box-sizing: border-box; font: inherit; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); resize: vertical; }
  .mem-group { margin-top: 12px; }
  .mem-group-head { font-size: 13px; margin-bottom: 6px; }
  .mem-list { display: grid; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; background: var(--bg); }
  .mem-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 10px 12px; border-top: 1px solid var(--line); }
  .mem-row:first-child { border-top: 0; }
  .mem-main { min-width: 0; flex: 1; display: grid; gap: 4px; }
  .mem-text { font-size: 13.5px; line-height: 1.45; overflow-wrap: anywhere; }
  .mem-key { font: 11.5px/1.3 var(--font-mono); padding: 1px 5px; border-radius: 4px; background: var(--surface); border: 1px solid var(--line); }
  .mem-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 12px; }
  .mem-tag { font-size: 11px; padding: 1px 6px; }
  .mem-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .mem-empty { padding: 14px; border: 1px dashed var(--line); border-radius: 10px; color: var(--ink-muted); font-size: 13px; }
  .mem-space-note { margin-top: 12px; padding: 10px 12px; border-radius: 8px; background: var(--surface); border: 1px solid var(--line); font-size: 12.5px; color: var(--ink-muted); }
`
