// Hire an agent's Agent Packs (on /agents?view=hire): the workspace's
// packs and the Starter Packs loopengine ships (GET /packs), each with
// Hire, Details and Remove, and the configurator Hire opens inside its
// card: hire it as a new agent (POST /packs/launch) or add it to one you
// have (POST /agents/:name/abilities), with its features (and the tasks
// each brings) and its settings. Hiring from a Starter Pack copies it
// into the workspace first (POST /abilities/workspace). Below them, a
// compact box installs a pack by name or path.
//
// The page includes PACK_HIRE_CSS in its <style> and PACK_HIRE_SCRIPT in
// a <script>, then calls window.lePackHire.load(el, { launch }).

export const PACK_HIRE_CSS = `
  .ph-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ph-card { display: grid; gap: 12px; align-content: start; padding: 20px 22px; background: var(--bg); min-width: 0; }
  .ph-card:has(.pack-launch), .ph-card:has(.ability-details-row) { grid-column: 1 / -1; }
  .ph-filler { background: var(--bg); }
  .ph-grid:has(.pack-launch) .ph-filler, .ph-grid:has(.ability-details-row) .ph-filler { display: none; }
  .ph-head { display: grid; grid-template-columns: 34px minmax(0, 1fr); gap: 12px; align-items: start; }
  .ph-ico { width: 34px; height: 34px; display: grid; place-items: center; border-radius: 10px; border: 1px solid var(--line); color: var(--ink-muted); box-shadow: 0 1px 2px rgba(0, 0, 0, .05); }
  .ph-ico svg { width: 16px; height: 16px; }
  .ph-text { display: grid; gap: 3px; min-width: 0; }
  .ph-title { font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
  .ph-sub { font-size: 12px; color: var(--ink-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ph-desc { margin: 0; font-size: 13px; line-height: 1.5; color: var(--ink-muted); overflow: hidden; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; }
  .ph-foot { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .ph-foot button { height: 30px; padding: 0 12px; border-radius: 8px; font-size: 12.5px; white-space: nowrap; }
  .ph-foot .delete-btn { background: var(--bg); border-color: var(--line); color: var(--bad); }
  .ph-foot .delete-btn:hover:not(:disabled) { background: var(--bad-soft); border-color: var(--bad-soft); }
  .ph-chip { display: inline-flex; align-items: center; height: 26px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--line); font-size: 12px; color: var(--ink-muted); white-space: nowrap; }
  .ph-chip.strong { background: var(--surface); border-color: transparent; color: var(--ink); font-weight: 500; }
  .ph-chip.ask { background: var(--warn-soft); border-color: transparent; color: var(--warn); font-weight: 500; }
  .ph-install { display: grid; gap: 8px; padding: 16px 22px; background: var(--bg); grid-column: 1 / -1; }
  .ph-install b { font-size: 14px; font-weight: 600; }
  .ph-install form { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .ph-install input { flex: 1; min-width: 200px; max-width: 420px; height: 34px; border-radius: 8px; box-sizing: border-box; }
  .ph-install button { height: 34px; padding: 0 14px; border-radius: 8px; font-size: 13px; }
  .ph-install .hint { margin: 0; }
  .pack-launch { border-top: 1px solid var(--line); padding-top: 14px; margin-top: 4px; display: grid; gap: 12px; font-size: 13px; }
  .pl-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
  .pl-head strong { font-size: 14px; }
  .pl-mode { display: inline-flex; gap: 14px; flex-wrap: wrap; border: 0; margin: 0; padding: 0; }
  .pl-mode label { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 500; cursor: pointer; }
  .pl-mode input { width: auto; margin: 0; }
  .pl-form { display: grid; gap: 12px; }
  .pl-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; max-width: 720px; }
  .pl-row[hidden] { display: none; }
  .pl-field { display: grid; gap: 4px; font-size: 12.5px; }
  .pl-field > span { font-weight: 500; }
  .pl-field input[type=text], .pl-field input[type=number], .pl-field select { width: 100%; box-sizing: border-box; height: 34px; border-radius: 8px; }
  .pl-sec-title { margin: 0 0 6px; font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--ink-muted); }
  .pl-features { display: grid; gap: 6px; max-width: 760px; }
  .pl-feat { display: flex; gap: 8px; align-items: flex-start; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); cursor: pointer; }
  .pl-feat input { width: auto; margin: 3px 0 0; flex: none; }
  .pl-feat-body { display: grid; gap: 2px; min-width: 0; }
  .pl-feat-title { font-weight: 600; font-size: 13px; }
  .pl-config { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; max-width: 760px; }
  .pl-cfg-slot[hidden] { display: none; }
  .pl-check { display: inline-flex; align-items: center; gap: 8px; font-size: 12.5px; font-weight: 500; padding-top: 6px; cursor: pointer; }
  .pl-check input { width: auto; margin: 0; }
  .pl-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .pl-actions button { height: 34px; padding: 0 14px; border-radius: 8px; font-size: 13px; }
  .pl-result { padding: 10px 12px; border: 1px solid var(--good); border-radius: 8px; background: var(--good-soft); display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; font-size: 13px; }
  .pl-result-links { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
  .pl-result-links a { font-weight: 600; color: var(--ink); }
  @media (max-width: 860px) { .ph-grid { grid-template-columns: minmax(0, 1fr); } .ph-filler { display: none; } }
`

export const PACK_HIRE_SCRIPT = `
(function () {
  var ARROW = String.fromCharCode(8594);
  var ELLIPSIS = String.fromCharCode(8230);
  var DOT = ' ' + String.fromCharCode(183) + ' ';
  var SANDBOX_TITLE = 'Starts on a practice store: no real money moves until its settings connect a real store';
  var PACK_ICON = '<span class="ph-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 3 7v10l9 5 9-5V7z"/><path d="m3 7 9 5 9-5"/><path d="M12 12v10"/></svg></span>';

  var host = null;
  var data = null;
  var requestedLaunch = '';

  function esc(s) {
    return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function json(r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, body: j }; }); }
  // A package name as people read it: "@loopengine-co/pack-ecommerce" is "Pack Ecommerce".
  function titleOf(name) {
    var base = String(name).replace(/^@[^/]+[/]/, '').replace(/^loopengine-ability-/, '');
    return base.split('-').map(function (w) { return w ? w.charAt(0).toUpperCase() + w.slice(1) : w; }).join(' ');
  }
  function slugifyAgentId(raw) {
    var base = String(raw || '').replace(/^@[^/]+[/]/, '').replace(/^(lp|pack)-/, '');
    var slug = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return slug || 'pack-agent';
  }
  function uniqueAgentId(base, existingNames) {
    if (existingNames.indexOf(base) === -1) return base;
    for (var n = 2; n < 100; n++) {
      var candidate = base + '-' + n;
      if (existingNames.indexOf(candidate) === -1) return candidate;
    }
    return base + '-' + Date.now();
  }

  function cardHtml(p, starter) {
    var da = p.defaultAgent || {};
    var who = da.displayName || da.name;
    return '<div class="ph-card" data-details-host data-pack="' + esc(p.name) + '">' +
      '<div class="ph-head">' + PACK_ICON + '<div class="ph-text"><span class="ph-title">' + esc(who || titleOf(p.name)) + '</span>' +
        '<span class="ph-sub">' + esc(p.name) + (p.version ? ' ' + esc(p.version) : '') + '</span></div></div>' +
      (p.description ? '<p class="ph-desc">' + esc(p.description) + '</p>' : '') +
      '<div class="ph-foot">' +
        '<button type="button" class="primary ph-hire-btn" data-spec="' + esc(p.spec) + '" data-name="' + esc(p.name) + '"' + (starter ? ' data-starter="1"' : '') + '>Hire</button>' +
        (starter ? '<span class="ph-chip strong" title="Ships with LoopEngine; hiring copies it into this workspace">Starter Pack</span>' : '<span class="ph-chip strong">Pack</span>') +
        (p.sandbox ? '<span class="ph-chip ask" title="' + SANDBOX_TITLE + '">Sandbox</span>' : '<span class="ph-chip">Live</span>') +
        '<button type="button" class="ability-details-btn" data-spec="' + esc(p.spec) + '">Details</button>' +
        (starter ? '' : '<button type="button" class="delete-btn ph-remove-btn" data-name="' + esc(p.name) + '">Remove</button>') +
      '</div></div>';
  }

  function render() {
    if (!host) return;
    if (!data) { host.innerHTML = '<div class="ph-install"><p class="hint">Loading packs' + ELLIPSIS + '</p></div>'; return; }
    var cards = data.packs.map(function (p) { return cardHtml(p, false); }).concat(data.starters.map(function (p) { return cardHtml(p, true); }));
    host.innerHTML = (cards.length ? cards.join('') + (cards.length % 2 ? '<div class="ph-filler" aria-hidden="true"></div>' : '')
      : '<div class="ph-install"><p class="hint" style="margin:0">No packs yet. Install one below, and hire an agent from it in one click.</p></div>') +
      '<div class="ph-install"><b>Install or upload a Pack</b>' +
        '<form class="ph-install-form"><input type="text" name="spec" placeholder="@scope/pack-name, github:owner/repo, or file:/path" aria-label="Pack to install" autocapitalize="off" spellcheck="false" required>' +
        '<button type="submit">Install</button><span class="hint" data-ph-status></span></form>' +
        '<p class="hint">From npm, GitHub or a folder on this server, into this workspace. To upload a folder or .tgz from your computer, use <a href="/config?section=abilities#private-abilities">Private abilities</a>.</p></div>';
    openRequested();
  }

  function load(el, opts) {
    host = el || host;
    if (opts && opts.launch) requestedLaunch = opts.launch;
    render();
    return fetch('/packs', { cache: 'no-store', headers: { accept: 'application/json' } })
      .then(json)
      .then(function (res) {
        if (!res.ok) throw new Error(res.body.error || 'Could not load packs');
        data = { packs: res.body.packs || [], starters: res.body.starters || [] };
        render();
      })
      .catch(function (err) { host.innerHTML = '<div class="ph-install"><p class="error" style="margin:0">' + esc(err.message) + '</p></div>'; });
  }

  // ?launch=<pack name>: its configurator, open.
  function openRequested() {
    if (!requestedLaunch) return;
    var btns = host.querySelectorAll('.ph-hire-btn');
    for (var i = 0; i < btns.length; i++) {
      if (btns[i].dataset.name === requestedLaunch || btns[i].dataset.spec === requestedLaunch) {
        requestedLaunch = '';
        hire(btns[i]);
        btns[i].closest('.ph-card').scrollIntoView({ block: 'start' });
        return;
      }
    }
  }

  function closeLaunch(card) {
    var panel = card.querySelector('.pack-launch');
    if (panel) panel.remove();
    var b = card.querySelector('.ph-hire-btn');
    if (b) b.textContent = 'Hire';
  }

  // Hire: a Starter Pack is copied into the workspace first, then its
  // configurator opens like any workspace pack's.
  function hire(btn) {
    var card = btn.closest('.ph-card');
    if (card.querySelector('.pack-launch')) { closeLaunch(card); return; }
    var open = host.querySelectorAll('.pack-launch');
    for (var i = 0; i < open.length; i++) closeLaunch(open[i].closest('.ph-card'));
    if (!btn.dataset.starter) { openLaunch(card, btn.dataset.spec, btn.dataset.name); return; }
    btn.disabled = true;
    btn.textContent = 'Adding to workspace' + ELLIPSIS;
    fetch('/abilities/workspace', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ spec: btn.dataset.spec }) })
      .then(json)
      .then(function (res) {
        if (!res.ok) throw new Error(res.body.error || 'Could not add the pack to this workspace');
        requestedLaunch = btn.dataset.name;
        return load();
      })
      .catch(function (err) {
        btn.disabled = false;
        btn.textContent = 'Hire';
        var foot = card.querySelector('.ph-foot');
        var e = document.createElement('p');
        e.className = 'error';
        e.style.margin = '0';
        e.textContent = err.message;
        foot.parentNode.insertBefore(e, foot.nextSibling);
      });
  }

  function fieldHtml(f) {
    var req = f.required ? ' *' : '';
    var help = f.description ? '<span class="hint">' + esc(f.description) + '</span>' : '';
    if (f.type === 'boolean') {
      return '<div class="pl-field"><label class="pl-check"><input type="checkbox" data-cfg-key="' + esc(f.key) + '" data-cfg-type="boolean"' + (f.default ? ' checked' : '') + '><span>' + esc(f.label) + '</span></label>' + help + '</div>';
    }
    if (f.type === 'select') {
      var opts = (f.options || []).map(function (o) { return '<option value="' + esc(o) + '"' + (String(f.default || '') === o ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('');
      return '<label class="pl-field"><span>' + esc(f.label) + req + '</span><select data-cfg-key="' + esc(f.key) + '" data-cfg-type="select">' + opts + '</select>' + help + '</label>';
    }
    if (f.type === 'number') {
      var attrs = (typeof f.min === 'number' ? ' min="' + f.min + '"' : '') + (typeof f.max === 'number' ? ' max="' + f.max + '"' : '');
      return '<label class="pl-field"><span>' + esc(f.label) + req + '</span><input type="number" step="any"' + attrs + ' data-cfg-key="' + esc(f.key) + '" data-cfg-type="number" value="' + esc(f.default !== undefined ? String(f.default) : '') + '"' + (f.required ? ' required' : '') + '>' + help + '</label>';
    }
    return '<label class="pl-field"><span>' + esc(f.label) + req + '</span><input type="text" data-cfg-key="' + esc(f.key) + '" data-cfg-type="string" value="' + esc(f.default !== undefined ? String(f.default) : '') + '"' + (f.required ? ' required' : '') + '>' + help + '</label>';
  }

  function openLaunch(card, spec, packName) {
    var btn = card.querySelector('.ph-hire-btn');
    var panel = document.createElement('div');
    panel.className = 'pack-launch';
    panel.innerHTML = '<p class="hint" style="margin:0">Loading the pack' + ELLIPSIS + '</p>';
    card.appendChild(panel);
    btn.textContent = 'Close';

    Promise.all([
      fetch('/abilities/details?spec=' + encodeURIComponent(spec)).then(json),
      fetch('/agents').then(function (r) { return r.ok ? r.json() : { agents: [] }; }).catch(function () { return { agents: [] }; })
    ]).then(function (pair) {
      var detailRes = pair[0];
      if (!detailRes.ok || !detailRes.body.pack) {
        panel.innerHTML = '<p class="error" style="margin:0">' + esc((detailRes.body && detailRes.body.error) || 'Could not load the pack.') + '</p>';
        return;
      }
      var d = detailRes.body;
      var pack = d.pack;
      var da = pack.defaultAgent || {};
      var agents = (pair[1] && pair[1].agents) || [];
      var existingNames = agents.map(function (ag) { return ag.name; });
      var suggestedId = uniqueAgentId(da.name || slugifyAgentId(d.name || packName), existingNames);
      var suggestedTitle = da.displayName || titleOf(d.name || packName);
      var modeName = 'plMode_' + Math.random().toString(36).slice(2, 8);
      var agentOptions = agents.map(function (ag) {
        return '<option value="' + esc(ag.name) + '">' + esc(ag.displayName ? ag.displayName + ' (' + ag.name + ')' : ag.name) + '</option>';
      }).join('');

      // Each feature, with what it brings: its tasks by title first.
      var featuresHtml = (pack.features || []).map(function (f) {
        var parts = [];
        if (f.tasks && f.tasks.length) parts.push((f.tasks.length === 1 ? 'Task: ' : 'Tasks: ') + f.tasks.map(function (t) { return t.title; }).join(', '));
        if (f.tools && f.tools.length) parts.push(f.tools.length + (f.tools.length === 1 ? ' tool' : ' tools'));
        if (f.hooks && f.hooks.length) parts.push(f.hooks.length + (f.hooks.length === 1 ? ' guard' : ' guards'));
        if (f.skills && f.skills.length) parts.push(f.skills.length + (f.skills.length === 1 ? ' skill' : ' skills'));
        return '<label class="pl-feat"><input type="checkbox" data-pl-feature="' + esc(f.id) + '"' + (f.defaultEnabled !== false ? ' checked' : '') + '>' +
          '<span class="pl-feat-body"><span class="pl-feat-title">' + esc(f.title) + '</span>' +
          (f.description ? '<span class="hint">' + esc(f.description) + '</span>' : '') +
          (parts.length ? '<span class="hint">' + esc(parts.join(DOT)) + '</span>' : '') + '</span></label>';
      }).join('');

      // Shared settings, then each feature's (shown while it's on).
      var allFields = [];
      (pack.configFields || []).forEach(function (f) { allFields.push({ field: f, featureId: '' }); });
      (pack.features || []).forEach(function (feat) { (feat.configFields || []).forEach(function (f) { allFields.push({ field: f, featureId: feat.id }); }); });
      var configHtml = allFields.map(function (item) { return '<div class="pl-cfg-slot" data-pl-owner="' + esc(item.featureId) + '">' + fieldHtml(item.field) + '</div>'; }).join('');
      var envHint = (d.settings && d.settings.length)
        ? '<p class="hint" style="margin:0">Secrets it needs (' + esc(d.settings.map(function (s) { return s.name; }).join(', ')) + ') are set afterwards on the agent' + String.fromCharCode(8217) + 's Secrets tab, never here.</p>'
        : '';

      panel.innerHTML =
        '<div class="pl-head"><strong>Hire ' + esc(suggestedTitle) + '</strong>' +
          '<fieldset class="pl-mode">' +
            '<label><input type="radio" name="' + modeName + '" value="new" checked> Hire as a new agent</label>' +
            '<label><input type="radio" name="' + modeName + '" value="existing"' + (agents.length ? '' : ' disabled') + '> Add pack to an existing agent' + (agents.length ? '' : ' (none yet)') + '</label>' +
          '</fieldset></div>' +
        '<form class="pl-form">' +
          '<div class="pl-row" data-pl-new>' +
            '<label class="pl-field"><span>Display name</span><input type="text" name="displayName" value="' + esc(suggestedTitle) + '" placeholder="e.g. E-Commerce Ops"></label>' +
            '<label class="pl-field"><span>Agent ID</span><input type="text" name="agentName" value="' + esc(suggestedId) + '" pattern="[a-z0-9]+(-[a-z0-9]+)*" required placeholder="e.g. ecommerce-ops"><span class="hint">Lowercase letters, numbers and hyphens.</span></label>' +
          '</div>' +
          '<div class="pl-row" data-pl-existing hidden><label class="pl-field"><span>Agent</span><select name="existingAgent">' + agentOptions + '</select></label></div>' +
          '<div><p class="pl-sec-title">Features and the tasks they bring</p><div class="pl-features">' + featuresHtml + '</div></div>' +
          (allFields.length ? '<div><p class="pl-sec-title">Settings</p><div class="pl-config">' + configHtml + '</div></div>' : '') +
          envHint +
          '<div class="pl-actions"><button type="submit" class="primary" data-pl-submit>Hire agent</button><button type="button" data-pl-cancel>Cancel</button><span class="hint" data-pl-status></span></div>' +
          '<div data-pl-result></div>' +
        '</form>';

      var form = panel.querySelector('.pl-form');
      var submitBtn = panel.querySelector('[data-pl-submit]');
      var statusEl = panel.querySelector('[data-pl-status]');
      var resultEl = panel.querySelector('[data-pl-result]');
      var modeRadios = panel.querySelectorAll('input[name="' + modeName + '"]');
      function currentMode() {
        for (var r = 0; r < modeRadios.length; r++) if (modeRadios[r].checked) return modeRadios[r].value;
        return 'new';
      }
      function syncMode() {
        var isNew = currentMode() === 'new';
        panel.querySelector('[data-pl-new]').hidden = !isNew;
        panel.querySelector('[data-pl-existing]').hidden = isNew;
        form.agentName.required = isNew;
        submitBtn.textContent = isNew ? 'Hire agent' : 'Add pack to agent';
      }
      function syncFeatureConfig() {
        var enabled = {};
        var boxes = form.querySelectorAll('[data-pl-feature]');
        for (var b = 0; b < boxes.length; b++) if (boxes[b].checked) enabled[boxes[b].getAttribute('data-pl-feature')] = true;
        var slots = form.querySelectorAll('.pl-cfg-slot');
        for (var s = 0; s < slots.length; s++) {
          var owner = slots[s].getAttribute('data-pl-owner');
          var visible = !owner || Boolean(enabled[owner]);
          slots[s].hidden = !visible;
          var inputs = slots[s].querySelectorAll('input, select');
          for (var k = 0; k < inputs.length; k++) inputs[k].disabled = !visible;
        }
      }
      for (var r = 0; r < modeRadios.length; r++) modeRadios[r].addEventListener('change', syncMode);
      form.addEventListener('change', function (ev) { if (ev.target && ev.target.hasAttribute('data-pl-feature')) syncFeatureConfig(); });
      panel.querySelector('[data-pl-cancel]').addEventListener('click', function () { closeLaunch(card); });
      syncMode();
      syncFeatureConfig();

      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var features = [];
        var boxes = form.querySelectorAll('[data-pl-feature]');
        for (var b = 0; b < boxes.length; b++) if (boxes[b].checked) features.push(boxes[b].getAttribute('data-pl-feature'));
        if (!features.length) { statusEl.className = 'error'; statusEl.textContent = 'Choose at least one feature.'; return; }
        var config = {};
        var cfgInputs = form.querySelectorAll('[data-cfg-key]');
        for (var c = 0; c < cfgInputs.length; c++) {
          var inp = cfgInputs[c];
          if (inp.disabled) continue;
          var key = inp.getAttribute('data-cfg-key');
          var type = inp.getAttribute('data-cfg-type');
          if (type === 'boolean') config[key] = inp.checked;
          else if (type === 'number') { if (inp.value !== '') config[key] = Number(inp.value); }
          else if (inp.value !== '' || inp.required) config[key] = inp.value;
        }
        submitBtn.disabled = true;
        statusEl.className = 'hint';
        resultEl.innerHTML = '';
        var fail = function (err) { statusEl.className = 'error'; statusEl.textContent = err.message; submitBtn.disabled = false; };
        if (currentMode() === 'new') {
          var agentName = form.agentName.value.trim();
          statusEl.textContent = 'Hiring ' + agentName + ELLIPSIS;
          fetch('/packs/launch', { method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ spec: spec, agentName: agentName, displayName: form.displayName.value.trim() || undefined, features: features, config: config }) })
            .then(json)
            .then(function (res) {
              if (!res.ok) throw new Error(res.body.error || 'Could not hire the agent');
              if (window.leShell && window.leShell.reloadAgents) window.leShell.reloadAgents();
              document.dispatchEvent(new CustomEvent('le-agent-hired', { detail: { agent: res.body.agent || agentName } }));
              statusEl.textContent = '';
              var target = res.body.agent || agentName;
              resultEl.innerHTML = '<div class="pl-result"><span><strong>' + esc(res.body.displayName || target) + '</strong> (<code>' + esc(target) + '</code>) is hired, with ' + res.body.installed.length + ' items installed.</span>' +
                '<span class="pl-result-links"><a href="/agents/config?agent=' + encodeURIComponent(target) + '&tab=tasks">See its tasks ' + ARROW + '</a><a href="/playground?agent=' + encodeURIComponent(target) + '">Chat with it ' + ARROW + '</a></span></div>';
              submitBtn.disabled = false;
            })
            .catch(fail);
        } else {
          var targetAgent = form.existingAgent.value;
          statusEl.textContent = 'Adding the pack to ' + targetAgent + ELLIPSIS;
          fetch('/agents/' + encodeURIComponent(targetAgent) + '/abilities', { method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ spec: spec, features: features, config: config }) })
            .then(json)
            .then(function (res) {
              if (!res.ok) throw new Error(res.body.error || 'Could not add the pack');
              statusEl.textContent = '';
              resultEl.innerHTML = '<div class="pl-result"><span>Added to <strong>' + esc(targetAgent) + '</strong>.</span>' +
                '<span class="pl-result-links"><a href="/agents/config?agent=' + encodeURIComponent(targetAgent) + '&tab=tasks">See its tasks ' + ARROW + '</a></span></div>';
              submitBtn.disabled = false;
            })
            .catch(fail);
        }
      });
    }).catch(function (err) {
      panel.innerHTML = '<p class="error" style="margin:0">Could not load the pack: ' + esc(err.message) + '</p>';
    });
  }

  function remove(btn) {
    btn.disabled = true;
    fetch('/abilities/workspace?name=' + encodeURIComponent(btn.dataset.name), { method: 'DELETE' })
      .then(json)
      .then(function (res) { if (!res.ok) throw new Error(res.body.error || 'Could not remove it'); return load(); })
      .catch(function (err) { btn.disabled = false; btn.textContent = 'Remove'; btn.title = err.message; });
  }

  document.addEventListener('click', function (ev) {
    if (!host || !host.contains(ev.target)) return;
    var btn = ev.target.closest && ev.target.closest('button');
    if (!btn) return;
    if (btn.classList.contains('ph-hire-btn')) hire(btn);
    else if (btn.classList.contains('ability-details-btn') && window.leShell) window.leShell.toggleAbilityDetails(btn);
    else if (btn.classList.contains('ph-remove-btn')) {
      if (btn.dataset.confirm) remove(btn);
      else { btn.dataset.confirm = '1'; btn.textContent = 'Remove from workspace?'; }
    }
  });
  document.addEventListener('submit', function (ev) {
    var form = ev.target;
    if (!form.classList || !form.classList.contains('ph-install-form')) return;
    ev.preventDefault();
    var status = form.querySelector('[data-ph-status]');
    var button = form.querySelector('button');
    button.disabled = true;
    status.className = 'hint';
    status.textContent = 'Installing' + ELLIPSIS;
    fetch('/abilities/workspace', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ spec: form.spec.value.trim() }) })
      .then(json)
      .then(function (res) { if (!res.ok) throw new Error(res.body.error || 'Could not install it'); return load(); })
      .catch(function (err) { button.disabled = false; status.className = 'error'; status.textContent = err.message; });
  });

  window.lePackHire = { load: load };
})();
`
