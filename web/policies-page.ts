// The console's Policies & Guards page (/policies): what each agent may do
// on its own, in one place. Every agent's permission rules (Allow / Ask me
// / Never, with conditions such as "amount > 500", and which ability put
// each there) and the guards (hooks) that check its tools in code. Read
// only: a rule is changed on its agent's Settings tab. Its data is
// web/policies-overview.ts's, behind /policies/overview. Owners, admins
// and editors see it; approvers and viewers use the Inbox only. Like the
// other console pages, its inline script avoids backslashes and template
// placeholders, since it lives inside a template literal.
import { devUiCss, themeHeadHtml } from './dev-ui-styles.js'
import { consoleShellScript, consoleSidebarHtml } from './console-shell.js'

export const policiesPageHtml: string = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Policies &amp; Guards</title>
${themeHeadHtml}<style>${devUiCss}
  .pg { max-width: 1100px; display: grid; gap: 16px; }
  .pg-intro { margin: 0; color: var(--ink-muted); font-size: 13.5px; line-height: 1.55; max-width: 760px; }
  .pg-totals { display: flex; flex-wrap: wrap; gap: 6px; }
  .pg-chip { display: inline-flex; align-items: center; height: 24px; padding: 0 10px; border-radius: 999px; font-size: 12px; font-weight: 500; background: var(--surface); color: var(--ink-muted); }
  .pg-chip.strong { color: var(--ink); font-weight: 600; }
  .pg-pill { display: inline-flex; align-items: center; height: 22px; padding: 0 9px; border-radius: 999px; font-size: 12px; font-weight: 600; white-space: nowrap; }
  .pg-pill.allow { background: var(--good-soft); color: var(--good); }
  .pg-pill.ask { background: var(--warn-soft); color: var(--warn); }
  .pg-pill.deny { background: var(--bad-soft); color: var(--bad); }
  .pg-agent { border: 1px solid var(--line); border-radius: 14px; background: var(--bg); overflow: hidden; }
  .pg-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; padding: 14px 18px; }
  .pg-head h2 { margin: 0; font-size: 16px; font-weight: 600; }
  .pg-head h2 a { color: inherit; text-decoration: none; }
  .pg-head h2 a:hover { text-decoration: underline; }
  .pg-head .hint { font-size: 12.5px; }
  .pg-gap { flex: 1; }
  .pg-edit { font-size: 13px; font-weight: 600; color: var(--accent-ink); text-decoration: none; }
  .pg-edit:hover { text-decoration: underline; }
  .pg-row, .pg-th { display: grid; grid-template-columns: minmax(0, 1.1fr) 96px minmax(0, 1.4fr) minmax(0, 1fr); gap: 14px; align-items: baseline; padding: 10px 18px; border-top: 1px solid var(--line); font-size: 13px; }
  .pg-th { padding-top: 8px; padding-bottom: 8px; background: var(--surface); font-size: 11.5px; font-weight: 500; color: var(--ink-faint); }
  .pg-row code { font-size: 12.5px; overflow-wrap: anywhere; justify-self: start; max-width: 100%; }
  .pg-row .pg-pill { justify-self: start; }
  .pg-cond { color: var(--ink); overflow-wrap: anywhere; }
  .pg-cond.none { color: var(--ink-faint); }
  .pg-from { color: var(--ink-muted); font-size: 12.5px; overflow-wrap: anywhere; }
  .pg-sub { padding: 10px 18px 14px; border-top: 1px solid var(--line); display: grid; gap: 6px; }
  .pg-k { font-size: 11.5px; font-weight: 600; color: var(--ink-faint); text-transform: uppercase; letter-spacing: .04em; }
  .pg-guards { display: flex; flex-wrap: wrap; gap: 6px; }
  .pg-guard { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 8px; background: var(--surface); font-size: 12.5px; }
  .pg-guard .hint { font-size: 11.5px; }
  .pg-empty { padding: 14px 18px; border-top: 1px solid var(--line); font-size: 13px; color: var(--ink-muted); }
  .pg-safe { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; padding: 16px 18px; border: 1px solid var(--line); border-radius: 14px; background: var(--bg); }
  .pg-safe.on { border-color: color-mix(in srgb, var(--warn) 45%, var(--line)); background: color-mix(in srgb, var(--warn-soft) 55%, var(--bg)); }
  .pg-safe-text { flex: 1; min-width: 260px; display: grid; gap: 3px; }
  .pg-safe-text b { font-size: 14px; }
  .pg-safe-text span { font-size: 13px; color: var(--ink-muted); line-height: 1.5; }
  .pg-safe button { height: 34px; padding: 0 14px; border-radius: 9px; font-size: 13px; font-weight: 600; }
  .pg-safe .le-admin-note { flex-basis: 100%; margin: 0; }
  .pg-bands { padding: 10px 18px 12px; border-top: 1px solid var(--line); display: grid; gap: 8px; }
  .pg-band-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12.5px; }
  .pg-band-row code { font-size: 12.5px; margin-right: 4px; }
  .pg-band-row .hint { margin-right: 4px; }
  .pg-band { display: inline-flex; align-items: center; gap: 6px; padding: 3px 4px 3px 10px; border-radius: 9px; background: var(--surface); }
  .pg-band .pg-pill { height: 20px; }
  .pg-arrow { color: var(--ink-faint); }
  .pg-gstate { display: inline-flex; align-items: center; height: 20px; padding: 0 8px; border-radius: 999px; font-size: 11.5px; font-weight: 600; margin-left: 6px; }
  .pg-gstate.active { background: var(--good-soft); color: var(--good); }
  .pg-gstate.restart, .pg-gstate.rebuild, .pg-gstate.error { background: var(--bad-soft); color: var(--bad); }
  .pg-gmsg { font-size: 12.5px; color: var(--bad); margin: 0; }
  .pg-test { padding: 12px 18px 16px; border-top: 1px solid var(--line); display: grid; gap: 10px; background: var(--surface); }
  .pg-test-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .pg-test select { height: 34px; padding: 0 10px; border-radius: 9px; font-size: 13px; }
  .pg-test textarea { width: 100%; box-sizing: border-box; min-height: 84px; font-family: var(--font-mono); font-size: 12.5px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 9px; background: var(--bg); color: var(--ink); resize: vertical; }
  .pg-test button { height: 34px; padding: 0 14px; border-radius: 9px; font-size: 13px; font-weight: 600; }
  .pg-result { display: grid; gap: 6px; padding: 12px 14px; border-radius: 10px; background: var(--bg); border: 1px solid var(--line); font-size: 13px; }
  .pg-result-head { display: flex; align-items: center; gap: 8px; font-weight: 600; }
  .pg-result ol { margin: 0; padding-left: 20px; display: grid; gap: 3px; color: var(--ink-muted); }
  .pg-result li.decided { color: var(--ink); font-weight: 600; }
  .pg-test-btn { height: 30px; padding: 0 12px; border-radius: 8px; font-size: 12.5px; font-weight: 600; }
  .pg-none { padding: 28px; text-align: center; border: 1px dashed var(--line); border-radius: 14px; color: var(--ink-muted); font-size: 13.5px; }
  .error { font-size: 13px; color: var(--bad); margin: 0; }
  @media (max-width: 720px) {
    .le-search { display: none; }
    .pg-th { display: none; }
    .pg-row { grid-template-columns: minmax(0, 1fr) auto; }
    .pg-row .pg-cond, .pg-row .pg-from { grid-column: 1 / -1; }
  }
</style>
</head>
<body data-le-page="policies">
<div class="le-app">
${consoleSidebarHtml}
<main class="le-main">
  <header class="le-topbar">
    <button type="button" class="le-menu-btn" data-le-menu aria-label="Open navigation">&#9776;</button>
    <h1 class="le-topbar-title">Policies &amp; Guards</h1>
    <span class="le-topbar-gap"></span>
    <label class="le-search"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input type="search" id="pgQ" placeholder="Find an agent or tool" aria-label="Find an agent or tool"></label>
  </header>
  <div class="le-scroll"><div class="le-page"><div class="pg">
    <p class="pg-intro">What each agent may do on its own. <b>Allow</b> runs a tool, <b>Ask me</b> waits for a person, <b>Never</b> blocks it; a condition narrows a rule (a refund over 500 asks, say). <b>Guards</b> check tools in code, before or after they run. Change an agent's rules on its Settings tab.</p>
    <div class="pg-safe" id="pgSafe" hidden></div>
    <div class="pg-totals" id="pgTotals"></div>
    <div id="pgList"><p class="hint">Loading&hellip;</p></div>
  </div></div></div>
</main>
</div>
${consoleShellScript}
<script>
(function () {
  var DECISIONS = { allow: 'Allow', ask: 'Ask me', deny: 'Never' };
  var OUTCOMES = { allow: ['allow', 'Runs on its own'], ask: ['ask', 'Asks a person first'], deny: ['deny', 'Blocked'], invalid: ['deny', 'Sent back: invalid arguments'], unknown: ['deny', 'No such tool'] };
  var GUARD_STATES = { active: 'Active', restart: 'Restart needed', rebuild: 'Rebuild needed', error: 'Not loading' };
  var NUM_OPS = { gt: 1, gte: 1, lt: 1, lte: 1 };
  var testing = {};

  // A tool whose rules all compare one number (amount <= 50 Allow, <= 500
  // Ask me, > 500 Never), with at most a rule without a condition after
  // them, drawn as bands: what each range of the number gets. Null when
  // its rules don't fit that (then they're listed as they are).
  function bandsFor(rules, def) {
    var field = null;
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (r.scope) return null;
      if (!r.condition) continue;
      var c = r.condition;
      if (!c.field || !NUM_OPS[c.op] || typeof c.value !== 'number') return null;
      if (field && field !== c.field) return null;
      field = c.field;
    }
    if (!field) return null;
    var cuts = rules.filter(function (r) { return r.condition; }).map(function (r) { return r.condition.value; });
    cuts = cuts.filter(function (v, i) { return cuts.indexOf(v) === i; }).sort(function (a, b) { return a - b; });
    function holds(c, x) { return c.op === 'gt' ? x > c.value : c.op === 'gte' ? x >= c.value : c.op === 'lt' ? x < c.value : x <= c.value; }
    function decisionAt(x) {
      for (var i = 0; i < rules.length; i++) if (!rules[i].condition || holds(rules[i].condition, x)) return rules[i].decision;
      return def;
    }
    var segs = [{ kind: 'below', v: cuts[0], x: cuts[0] - 1 }];
    cuts.forEach(function (v, i) {
      segs.push({ kind: 'at', v: v, x: v });
      if (i < cuts.length - 1) segs.push({ kind: 'between', a: v, b: cuts[i + 1], x: (v + cuts[i + 1]) / 2 });
    });
    segs.push({ kind: 'above', v: cuts[cuts.length - 1], x: cuts[cuts.length - 1] + 1 });
    var bands = [];
    segs.forEach(function (sg) {
      var d = decisionAt(sg.x);
      var last = bands[bands.length - 1];
      if (last && last.decision === d) last.to = sg; else bands.push({ decision: d, from: sg, to: sg });
    });
    function lower(sg) { return sg.kind === 'below' ? '' : sg.kind === 'at' ? String.fromCharCode(8805) + ' ' + sg.v : '> ' + (sg.kind === 'between' ? sg.a : sg.v); }
    function upper(sg) { return sg.kind === 'above' ? '' : sg.kind === 'at' ? String.fromCharCode(8804) + ' ' + sg.v : '< ' + (sg.kind === 'between' ? sg.b : sg.v); }
    return { field: field, bands: bands.map(function (b) {
      var lo = lower(b.from), hi = upper(b.to);
      return { decision: b.decision, label: lo && hi ? lo + ' and ' + hi : lo || hi || 'any' };
    }) };
  }

  function bandsHtml(a) {
    var tools = [];
    a.rules.forEach(function (r) { if (tools.indexOf(r.tool) === -1) tools.push(r.tool); });
    var rows = tools.map(function (t) {
      var b = bandsFor(a.rules.filter(function (r) { return r.tool === t; }), a.defaultDecision);
      if (!b) return '';
      return '<div class="pg-band-row"><code>' + esc(t) + '</code><span class="hint">by ' + esc(b.field) + '</span>' +
        b.bands.map(function (x) { return '<span class="pg-band">' + esc(x.label) + pill(x.decision) + '</span>'; }).join('<span class="pg-arrow">' + String.fromCharCode(8594) + '</span>') + '</div>';
    }).join('');
    return rows ? '<div class="pg-bands"><span class="pg-k">Thresholds</span>' + rows + '</div>' : '';
  }

  function testHtml(a) {
    var t = testing[a.agent];
    if (!t) return '';
    var tool = a.tools.filter(function (x) { return x.name === t.tool; })[0];
    var result = '';
    if (t.result) {
      var o = OUTCOMES[t.result.outcome] || ['ask', t.result.outcome];
      result = '<div class="pg-result"><div class="pg-result-head"><span class="pg-pill ' + o[0] + '">' + esc(o[1]) + '</span></div><ol>' +
        t.result.steps.map(function (st) { return '<li' + (st.decided ? ' class="decided"' : '') + '>' + esc(st.text) + '</li>'; }).join('') + '</ol>' +
        (t.result.args ? '<span class="hint">Arguments after its guards: <code>' + esc(JSON.stringify(t.result.args)) + '</code></span>' : '') + '</div>';
    } else if (t.error) {
      result = '<p class="error">' + esc(t.error) + '</p>';
    }
    return '<div class="pg-test" data-test-agent="' + esc(a.agent) + '">' +
      '<span class="hint">What would happen if ' + esc(a.label) + ' called a tool with these arguments. The tool doesn' + String.fromCharCode(8217) + 't run; its guards do, since they' + String.fromCharCode(8217) + 're what' + String.fromCharCode(8217) + 's being tested.</span>' +
      '<div class="pg-test-bar"><select data-test-tool aria-label="Tool">' + a.tools.map(function (x) { return '<option value="' + esc(x.name) + '"' + (x.name === t.tool ? ' selected' : '') + '>' + esc(x.name) + (x.reads ? ' (reads)' : '') + '</option>'; }).join('') + '</select>' +
        '<button type="button" class="primary" data-test-run' + (t.busy ? ' disabled' : '') + '>' + (t.busy ? 'Testing' + String.fromCharCode(8230) : 'Test') + '</button></div>' +
      '<textarea data-test-args aria-label="Arguments (JSON)" spellcheck="false">' + esc(t.args) + '</textarea>' + result + '</div>';
  }
  var data = null;
  function esc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function pill(d) { return '<span class="pg-pill ' + esc(d) + '">' + esc(DECISIONS[d] || d) + '</span>'; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function abilityName(name) { return String(name).replace(/^@loopengine-co[/]/, ''); }

  function totalsHtml(t) {
    return '<span class="pg-chip strong">' + plural(t.rules, 'rule', 'rules') + '</span>' +
      ['allow', 'ask', 'deny'].filter(function (k) { return t[k]; }).map(function (k) { return '<span class="pg-chip">' + t[k] + ' ' + DECISIONS[k] + '</span>'; }).join('') +
      (t.conditional ? '<span class="pg-chip">' + plural(t.conditional, 'with a condition', 'with conditions') + '</span>' : '') +
      '<span class="pg-chip strong">' + plural(t.guards, 'guard', 'guards') + '</span>';
  }

  function agentHtml(a, q) {
    var rules = a.rules.filter(function (r) { return !q || (a.label + ' ' + a.agent + ' ' + r.tool + ' ' + (r.ability || '')).toLowerCase().indexOf(q) !== -1; });
    var editUrl = '/agents/config?agent=' + encodeURIComponent(a.agent) + '&tab=policies';
    var rows = rules.map(function (r) {
      return '<div class="pg-row"><code title="' + esc(r.name) + '">' + esc(r.tool) + '</code>' + pill(r.decision) +
        '<span class="pg-cond' + (r.when ? '' : ' none') + '">' + (r.when ? 'when ' + esc(r.when) : 'always') + (r.scope ? ' <span class="hint">(' + esc(r.scope) + ')</span>' : '') + '</span>' +
        '<span class="pg-from">' + (r.ability ? esc(abilityName(r.ability)) : 'Written by hand') + '</span></div>';
    }).join('');
    var guards = a.guards.map(function (g) {
      return '<span class="pg-guard"><code>' + esc(g.name) + '</code>' + (g.ability ? '<span class="hint">' + esc(abilityName(g.ability)) + '</span>' : '<span class="hint">its own</span>') + '</span>';
    }).concat(a.codeHooks.map(function (h) { return '<span class="pg-guard"><code>' + esc(h) + '</code><span class="hint">in its code</span></span>'; })).join('');
    var gs = a.guardsState || { state: 'none' };
    return '<section class="pg-agent">' +
      '<div class="pg-head"><h2><a href="' + editUrl + '">' + esc(a.label) + '</a></h2>' +
        '<span class="hint">Tools without a rule: ' + pill(a.defaultDecision) + '</span><span class="pg-gap"></span>' +
        (a.tools.length ? '<button type="button" class="pg-test-btn" data-test-open="' + esc(a.agent) + '">' + (testing[a.agent] ? 'Close test' : 'Test a tool call') + '</button>' : '') +
        '<a class="pg-edit" href="' + editUrl + '">Edit rules</a></div>' +
      testHtml(a) +
      bandsHtml(a) +
      (a.error ? '<div class="pg-empty"><p class="error">Its rules couldn' + String.fromCharCode(8217) + 't be read: ' + esc(a.error) + '</p></div>' : '') +
      (rules.length
        ? '<div class="pg-th"><span>Tool</span><span>Permission</span><span>Condition</span><span>From</span></div>' + rows
        : a.error ? '' : '<div class="pg-empty">' + (q ? 'No rules match.' : 'No rules: every tool gets ' + esc(DECISIONS[a.defaultDecision] || a.defaultDecision) + '.') + '</div>') +
      (guards || gs.state !== 'none' ? '<div class="pg-sub"><span class="pg-k">Guards' + (GUARD_STATES[gs.state] ? '<span class="pg-gstate ' + esc(gs.state) + '">' + GUARD_STATES[gs.state] + '</span>' : '') + '</span>' +
        (gs.message ? '<p class="pg-gmsg">' + esc(gs.message) + '</p>' : '') +
        (guards ? '<div class="pg-guards">' + guards + '</div>' : '') + '</div>' : '') +
      '</section>';
  }

  function render() {
    var list = document.getElementById('pgList');
    if (!data) return;
    var q = (document.getElementById('pgQ').value || '').trim().toLowerCase();
    document.getElementById('pgTotals').innerHTML = totalsHtml(data.totals);
    var agents = data.agents.filter(function (a) {
      if (!q) return true;
      var text = (a.label + ' ' + a.agent + ' ' + a.rules.map(function (r) { return r.tool + ' ' + (r.ability || ''); }).join(' ') + ' ' + a.guards.map(function (g) { return g.name; }).join(' ')).toLowerCase();
      return text.indexOf(q) !== -1;
    });
    list.innerHTML = agents.length
      ? '<div style="display:grid;gap:14px">' + agents.map(function (a) { return agentHtml(a, (a.label + ' ' + a.agent).toLowerCase().indexOf(q) !== -1 ? '' : q); }).join('') + '</div>'
      : '<div class="pg-none">' + (data.agents.length ? 'Nothing matches.' : 'No agents yet.') + '</div>';
  }

  // Safe Mode: every agent asks before anything that changes something.
  function renderSafe(s, msg, bad) {
    var box = document.getElementById('pgSafe');
    var on = s.safeMode === true;
    box.hidden = false;
    box.className = 'pg-safe' + (on ? ' on' : '');
    box.innerHTML = '<div class="pg-safe-text"><b>Safe Mode is ' + (on ? 'on' : 'off') + '</b>' +
      '<span>' + (on
        ? 'Every agent asks before anything that changes something (sending, paying, posting, editing), whatever its rules allow. Reading still runs on its own, and Never stays Never.'
        : 'Turn it on to have every agent ask before anything that changes something, whatever its rules allow: for a new workspace, an incident, or handing over to a client.') + '</span>' +
      (msg ? '<span class="' + (bad ? 'error' : '') + '">' + esc(msg) + '</span>' : '') + '</div>' +
      (s.canChangeSettings
        ? '<button type="button" id="pgSafeBtn" class="' + (on ? '' : 'primary') + '">' + (on ? 'Turn off Safe Mode' : 'Turn on Safe Mode') + '</button>'
        : window.leShell.adminNote('Set <code>LOOPENGINE_ADMIN_AUTH</code> to change it here, or put <code>LOOPENGINE_SAFE_MODE=1</code> in .env.'));
    var btn = document.getElementById('pgSafeBtn');
    if (!btn) return;
    btn.addEventListener('click', function () {
      btn.disabled = true;
      btn.textContent = (on ? 'Turning off' : 'Turning on') + String.fromCharCode(8230);
      fetch('/config/safe-mode', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: !on }) })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (r) {
          if (!r.ok) { renderSafe(s, r.body.error || 'That didn' + String.fromCharCode(8217) + 't go through.', true); return; }
          s.safeMode = r.body.safeMode === true;
          window.leShell.showSafeMode(s.safeMode);
          renderSafe(s, s.safeMode ? 'On: from the next tool call, everything that changes something waits for a person in the Inbox.' : 'Off: each agent' + String.fromCharCode(8217) + 's own rules apply again.', false);
        })
        .catch(function (err) { renderSafe(s, err.message, true); });
    });
  }
  window.leShell.settings().then(function (s) { if (s) renderSafe(s); });

  document.getElementById('pgQ').addEventListener('input', render);
  var listEl = document.getElementById('pgList');
  function agentOf(name) { return data.agents.filter(function (a) { return a.agent === name; })[0]; }
  listEl.addEventListener('click', function (ev) {
    var open = ev.target.closest('[data-test-open]');
    if (open) {
      var name = open.getAttribute('data-test-open');
      if (testing[name]) delete testing[name];
      else {
        var a = agentOf(name);
        var first = a.tools.filter(function (t) { return !t.reads; })[0] || a.tools[0];
        testing[name] = { tool: first.name, args: JSON.stringify(first.example, null, 2) };
      }
      render();
      return;
    }
    var run = ev.target.closest('[data-test-run]');
    if (!run) return;
    var box = run.closest('[data-test-agent]');
    var agent = box.getAttribute('data-test-agent');
    var t = testing[agent];
    t.args = box.querySelector('[data-test-args]').value;
    var args;
    try { args = t.args.trim() ? JSON.parse(t.args) : {}; } catch (e) { t.error = 'The arguments aren' + String.fromCharCode(8217) + 't valid JSON: ' + e.message; t.result = null; render(); return; }
    t.busy = true; t.error = ''; render();
    fetch('/agents/' + encodeURIComponent(agent) + '/actauth/simulate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tool: t.tool, args: args }) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) { t.busy = false; if (!r.ok) { t.error = r.body.error || 'The test didn' + String.fromCharCode(8217) + 't run.'; t.result = null; } else t.result = r.body; render(); })
      .catch(function (err) { t.busy = false; t.error = err.message; render(); });
  });
  listEl.addEventListener('change', function (ev) {
    var sel = ev.target.closest('[data-test-tool]');
    if (!sel) return;
    var agent = sel.closest('[data-test-agent]').getAttribute('data-test-agent');
    var tool = agentOf(agent).tools.filter(function (x) { return x.name === sel.value; })[0];
    testing[agent] = { tool: tool.name, args: JSON.stringify(tool.example, null, 2) };
    render();
  });
  listEl.addEventListener('input', function (ev) {
    var ta = ev.target.closest('[data-test-args]');
    if (ta) testing[ta.closest('[data-test-agent]').getAttribute('data-test-agent')].args = ta.value;
  });
  fetch('/policies/overview', { cache: 'no-store' })
    .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
    .then(function (r) {
      if (!r.ok) throw new Error(r.body.error || 'request failed');
      data = r.body;
      render();
    })
    .catch(function (err) { document.getElementById('pgList').innerHTML = '<p class="error">Could not load the policies: ' + esc(err.message) + '</p>'; });
})();
</script>
</body>
</html>`
