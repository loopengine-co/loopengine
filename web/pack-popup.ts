// The popup a ready-made agent is set up in: hiring it (Hire an agent,
// web/pack-hire.ts) and changing it later (an agent's Overview → Features
// and settings, web/agents-config/abilities-env-script.ts). One look for
// both: a header, sections that scroll (what it does, its settings, its
// keys), and a footer that stays with the buttons. Each page includes
// PACK_POPUP_CSS in its <style>.

export const PACK_POPUP_CSS = `
  dialog.pp-dialog { width: min(820px, calc(100vw - 24px)); max-width: none; max-height: calc(100vh - 48px); padding: 0; overflow: hidden; border: 1px solid var(--line); border-radius: 14px; background: var(--bg); color: var(--ink); box-shadow: 0 24px 64px rgba(15, 23, 42, .22); }
  dialog.pp-dialog::backdrop { background: rgba(15, 23, 42, .45); backdrop-filter: blur(2px); }
  .pp-wrap { display: flex; flex-direction: column; max-height: calc(100vh - 48px); }
  .pp-wrap > .pack-cfg, .pp-wrap > .pp-form { display: flex; flex-direction: column; min-height: 0; flex: 1; margin: 0; padding: 0; border: 0; background: none; }
  .pp-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding: 20px 24px 16px; border-bottom: 1px solid var(--line); }
  .pp-head h3 { margin: 0; font-size: 17px; font-weight: 650; letter-spacing: -0.01em; }
  .pp-head p { margin: 4px 0 0; font-size: 13px; line-height: 1.5; color: var(--ink-muted); }
  .pp-head code { font-size: 12.5px; }
  .pp-close { flex: none; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 8px; background: transparent; color: var(--ink-muted); font-size: 22px; line-height: 1; cursor: pointer; }
  .pp-close:hover { background: var(--surface); color: var(--ink); }
  .pp-body { overflow-y: auto; padding: 0 24px; min-height: 0; flex: 1; }
  .pp-dialog .pp-sec { margin: 0; padding: 20px 0; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; background: none; box-shadow: none; }
  .pp-dialog .pp-sec:last-child { border-bottom: 0; }
  .pp-sec-h { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
  .pp-sec-h h4 { margin: 0; font-size: 14.5px; font-weight: 650; }
  .pp-count { font-size: 12px; color: var(--ink-muted); }
  .pp-sec-sub { margin: 3px 0 14px; font-size: 12.5px; line-height: 1.5; color: var(--ink-muted); }
  .pp-sec-h + .pp-fields { margin-top: 12px; }

  /* What it does: a card per feature, a switch on its right. */
  .pp-feats { display: grid; gap: 8px; }
  .pp-feat { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 14px; align-items: start; padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); cursor: pointer; transition: border-color .12s, background .12s; }
  .pp-feat:hover { border-color: color-mix(in srgb, var(--ink) 22%, var(--line)); }
  .pp-feat.is-on { background: var(--surface); border-color: color-mix(in srgb, var(--accent) 45%, var(--line)); }
  .pp-feat-main { display: grid; gap: 3px; min-width: 0; }
  .pp-feat-title { font-size: 14px; font-weight: 600; }
  .pp-feat-desc { font-size: 12.5px; line-height: 1.5; color: var(--ink-muted); }
  .pp-adds { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
  .pp-tag { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; background: color-mix(in srgb, var(--ink) 6%, transparent); font-size: 11.5px; color: var(--ink-muted); white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  .pp-tag b { font-weight: 600; color: var(--ink); }
  .pp-app { margin-top: 6px; font-size: 12.5px; color: var(--ink-muted); }
  .pp-app.needs { color: var(--ink); padding-left: 8px; border-left: 2px solid var(--warn); }
  .pp-app a { font-weight: 600; color: inherit; }
  input.pp-switch { appearance: none; -webkit-appearance: none; flex: none; width: 36px; height: 20px; margin: 2px 0 0; padding: 0; border: 0; border-radius: 999px; background: color-mix(in srgb, var(--ink) 18%, transparent); position: relative; cursor: pointer; transition: background .15s; }
  input.pp-switch::after { content: ""; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0, 0, 0, .25); transition: transform .15s; }
  input.pp-switch:checked { background: var(--accent); }
  input.pp-switch:checked::after { transform: translateX(16px); }
  input.pp-switch:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  input.pp-switch:disabled { opacity: .5; cursor: default; }

  /* Settings: General, then a group per feature that's on. */
  .pp-callout { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; margin: 0 0 14px; border-radius: 10px; font-size: 12.5px; line-height: 1.5; background: var(--warn-soft); }
  .pp-callout.live { background: var(--good-soft); }
  .pp-callout b { font-weight: 650; }
  .pp-group + .pp-group { margin-top: 18px; }
  .pp-group[hidden] { display: none; }
  .pp-group-h { margin: 0 0 10px; font-size: 11.5px; font-weight: 650; letter-spacing: .05em; text-transform: uppercase; color: var(--ink-muted); }
  .pp-fields { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 14px 16px; }
  .pp-field { display: grid; gap: 6px; align-content: start; min-width: 0; }
  .pp-label { font-size: 13px; font-weight: 600; color: var(--ink); }
  .pp-req { font-weight: 400; color: var(--ink-muted); }
  .pp-hint { margin: 0; font-size: 12px; line-height: 1.45; color: var(--ink-muted); }
  .pp-dialog input:not([type="checkbox"]):not([type="radio"]), .pp-dialog select { width: 100%; box-sizing: border-box; height: 38px; padding: 0 12px; font: inherit; font-size: 14px; color: var(--ink); background: var(--bg); border: 1px solid var(--line); border-radius: 8px; }
  .pp-dialog input:focus, .pp-dialog select:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
  .pp-check { display: flex; gap: 10px; align-items: center; padding: 9px 12px; border: 1px solid var(--line); border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer; }

  /* Keys: one row each, its state and one box to set it. */
  .pp-keys { display: grid; gap: 8px; }
  .pp-key { display: grid; grid-template-columns: minmax(0, 1fr) minmax(220px, 300px); gap: 8px 16px; align-items: center; padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; }
  .pp-key-name { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .pp-key-name code { font-size: 12.5px; font-weight: 600; }
  .pp-key-desc { margin: 3px 0 0; font-size: 12.5px; line-height: 1.45; color: var(--ink-muted); }
  .pp-pill { display: inline-flex; align-items: center; height: 20px; padding: 0 8px; border-radius: 999px; font-size: 11.5px; font-weight: 600; background: color-mix(in srgb, var(--ink) 7%, transparent); color: var(--ink-muted); }
  .pp-pill.good { background: var(--good-soft); color: var(--good); }
  .pp-pill.warn { background: var(--warn-soft); color: var(--ink); }
  .pp-key-form { display: flex; gap: 6px; }
  .pp-key-form input { height: 34px !important; font-size: 13px !important; }
  .pp-key-form button { height: 34px; padding: 0 12px; border-radius: 8px; font-size: 13px; }
  .pp-key-side { display: grid; gap: 4px; justify-items: end; }
  .pp-link { border: 0; background: none; padding: 0; font: inherit; font-size: 12px; color: var(--ink-muted); text-decoration: underline; cursor: pointer; }
  .pp-names { display: flex; flex-wrap: wrap; gap: 6px; }

  .pp-foot { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 14px 24px; border-top: 1px solid var(--line); background: var(--bg); }
  .pp-foot button, .pp-foot a.pp-btn { height: 36px; padding: 0 16px; border-radius: 8px; font-size: 13.5px; }
  .pp-foot a.pp-btn { display: inline-flex; align-items: center; text-decoration: none; border: 1px solid var(--line); color: var(--ink); background: var(--bg); font-weight: 500; }
  .pp-foot a.pp-btn.primary { background: var(--ink); color: var(--bg); border-color: var(--ink); }
  .pp-msg { font-size: 12.5px; }
  .pp-msg.error { color: var(--bad, #b42318); }

  /* Hired: what happened and what's next. */
  .pp-done { display: grid; gap: 14px; padding: 22px 0; }
  .pp-done-h { display: flex; align-items: center; gap: 10px; font-size: 16px; font-weight: 650; }
  .pp-done-h span { display: inline-grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: var(--good-soft); color: var(--good); font-size: 14px; }
  .pp-next { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
  .pp-next li { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; font-size: 13px; }
  .pp-next li.needs { border-color: color-mix(in srgb, var(--warn) 60%, var(--line)); background: var(--warn-soft); }
  .pp-next a { font-weight: 600; color: var(--ink); white-space: nowrap; }

  @media (max-width: 640px) {
    .pp-head, .pp-foot { padding-left: 16px; padding-right: 16px; }
    .pp-body { padding: 0 16px; }
    .pp-key { grid-template-columns: 1fr; }
    .pp-key-side { justify-items: stretch; }
  }
`
