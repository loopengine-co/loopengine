// Hire an agent's ready-made agents (on /agents?view=hire), by preset
// (GET /packs: each preset the workspace offers, core/presets.ts, then its
// ready-made agents in no preset). Each card is titled by the agent's
// role ("Shopify Support Agent"), with Hire, Details and, for one in
// the workspace, Remove. Hire opens the configurator inside the card:
// hire it as a new agent (POST /packs/launch) or add it to one you have
// (POST /agents/:name/abilities), with its features (and the tasks each
// brings) and its settings. One not in the workspace yet is copied in
// first (POST /abilities/workspace). Below them, a box adds a preset or
// an agent by name (POST /packs/add); a preset the workspace added has
// Remove, and LoopEngine's can be hidden (PUT /config/presets).
// (Inside, a ready-made agent is still a Pack: an ability with a "pack"
// section.)
//
// The page includes PACK_HIRE_CSS in its <style> and PACK_HIRE_SCRIPT in
// a <script>, then calls window.lePackHire.load(el, { launch }).

export const PACK_HIRE_CSS = `
  .ph-preset-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .ph-preset-btn { height: 28px; padding: 0 10px; border-radius: 8px; font-size: 12px; white-space: nowrap; }
  .ph-link-btn { border: 0; background: none; padding: 0; color: var(--accent-ink, var(--ink)); text-decoration: underline; cursor: pointer; font: inherit; }
  .ph-hidden-note { margin: 4px 0 14px; }
  .ph-from { margin-left: 10px; font-size: 12px; font-weight: 500; color: var(--ink-faint); }
  .ph-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ph-card { display: grid; gap: 12px; align-content: start; padding: 20px 22px; background: var(--bg); min-width: 0; }
  .ph-card:has(.pack-launch), .ph-card:has(.ability-details-row) { grid-column: 1 / -1; }
  .ph-filler { background: var(--bg); }
  /* Ready-made agents on grey, with a slightly darker line, as on Your
     agents; the empty filler stays white. */
  .le-tile-grid > .ph-card { background: var(--surface); border-color: color-mix(in srgb, var(--ink) 8%, var(--line)); position: relative; z-index: 1; }
  .le-tile-grid > .ph-card .ph-ico { background: var(--bg); }
  .ph-grid:has(.pack-launch) .ph-filler, .ph-grid:has(.ability-details-row) .ph-filler { display: none; }
  .ph-head { display: grid; grid-template-columns: 34px minmax(0, 1fr); gap: 12px; align-items: start; }
  .ph-ico { width: 34px; height: 34px; display: grid; place-items: center; border-radius: 10px; border: 1px solid var(--line); color: var(--accent); box-shadow: 0 1px 2px rgba(0, 0, 0, .05); }
  .ph-ico svg { width: 18px; height: 18px; }
  .ph-text { display: grid; gap: 3px; min-width: 0; }
  .ph-title { font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
  .ph-sub { font-size: 12px; color: var(--ink-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ph-hired { margin: 0; font-size: 12.5px; color: var(--ink-muted); }
  .ph-hired a { font-weight: 600; }
  .ph-desc { margin: 0; font-size: 13px; line-height: 1.5; color: var(--ink-muted); overflow: hidden; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; }
  .ph-foot { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .ph-foot button { height: 30px; padding: 0 12px; border-radius: 8px; font-size: 12.5px; white-space: nowrap; }
  .ph-foot .delete-btn { background: var(--bg); border-color: var(--line); color: var(--bad); }
  .ph-foot .delete-btn:hover:not(:disabled) { background: var(--bad-soft); border-color: var(--bad-soft); }
  .ph-chip { display: inline-flex; align-items: center; height: 26px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--line); font-size: 12px; color: var(--ink-muted); white-space: nowrap; }
  .ph-chip.strong { background: var(--surface); border-color: transparent; color: var(--ink); font-weight: 500; }
  .ph-chip.ask { background: var(--warn-soft); border-color: transparent; color: var(--warn); font-weight: 500; }
  .ph-install { display: grid; gap: 8px; padding: 16px 22px; background: var(--bg); border: 1px solid var(--line); border-top: 0; }
  #hirePacks > .ag-sec + .ag-sec .ag-sec-head { border-top: 0; }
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
  .pl-app { font-size: 12.5px; }
  .pl-app.needs { color: var(--ink); border-left: 2px solid var(--warn); padding-left: 6px; }
  .pl-app a { font-weight: 600; color: inherit; }
  .pl-apps-after { margin: 6px 0 0; font-size: 12.5px; }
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
  var SANDBOX_TITLE = 'Starts on a sandbox store: no real money moves until its settings connect a real store';
  // Its sandbox on hiring: by default ("starts"), or a setting away ("can").
  function sandboxChip(atHire) {
    if (atHire === 'starts') return '<span class="ph-chip ask" title="' + SANDBOX_TITLE + '">Starts in sandbox mode</span>';
    if (atHire === 'can') return '<span class="ph-chip" title="It works on the real thing by default; a setting switches it to sandbox data for trying it out">Can start in sandbox mode</span>';
    return '';
  }
  // The robot of the sidebar's Agents (web/console-shell.ts): a card here is an agent.
  var PACK_ICON = '<span class="ph-ico" aria-hidden="true"><svg viewBox="3 3 18 18" fill="currentColor"><path d="M11 12a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm3.5 1.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z"/><path fill-rule="evenodd" clip-rule="evenodd" d="M12 5.5a1 1 0 0 1 1 1V7h4a3 3 0 0 1 3 3v3.5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V10a3 3 0 0 1 3-3h4v-.5a1 1 0 0 1 1-1ZM7 9h10a1 1 0 0 1 1 1v3.5a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V10a1 1 0 0 1 1-1Z"/></svg></span>';

  var host = null;
  var data = null;
  var requestedLaunch = '';

  function esc(s) {
    return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function json(r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, body: j }; }); }
  // A package name as people read it: "@loopengine-co/agent-shopify-support" is "Pack Ecommerce".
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

  // A ready-made agent's card: titled by its role ("E-Commerce Support
  // Agent"), what it does, and Hire. One not in this workspace yet is
  // copied in when hired (data-starter).
  function cardHtml(a) {
    var installed = a.installed !== false;
    var hiredAs = a.hiredAs || [];
    if (a.error) {
      return '<div class="ph-card"><div class="ph-head">' + PACK_ICON + '<div class="ph-text"><span class="ph-title">' + esc(a.role || a.name) + '</span>' +
        '<span class="ph-sub">' + esc(a.name) + '</span></div></div><p class="error" style="margin:0">' + esc(a.error) + '</p></div>';
    }
    return '<div class="ph-card" data-details-host data-pack="' + esc(a.name) + '">' +
      '<div class="ph-head">' + PACK_ICON + '<div class="ph-text"><span class="ph-title">' + esc(a.role || titleOf(a.name)) + '</span>' +
        '<span class="ph-sub">' + esc(a.name) + (a.version ? ' ' + esc(a.version) : '') + '</span></div></div>' +
      ((a.summary || a.description) ? '<p class="ph-desc">' + esc(a.summary || a.description) + '</p>' : '') +
      // Already hired: which agents, and hiring another is the quieter choice.
      (hiredAs.length ? '<p class="ph-hired">Hired as ' + hiredAs.map(function (h) {
        return '<a href="/agents/config?agent=' + encodeURIComponent(h.agent) + '">' + esc(h.displayName || h.agent) + '</a>';
      }).join(', ') + '</p>' : '') +
      '<div class="ph-foot">' +
        '<button type="button" class="' + (hiredAs.length ? '' : 'primary ') + 'ph-hire-btn" data-spec="' + esc(a.spec) + '" data-name="' + esc(a.name) + '" data-role="' + esc(a.role || '') + '" data-label="' + (hiredAs.length ? 'Hire another' : 'Hire') + '"' + (installed ? '' : ' data-starter="1"') + '>' + (hiredAs.length ? 'Hire another' : 'Hire') + '</button>' +
        sandboxChip(a.sandboxAtHire || (a.sandbox ? 'starts' : '')) +
        '<button type="button" class="ability-details-btn" data-spec="' + esc(a.spec) + '">Details</button>' +
        (installed && a.removable !== false ? '<button type="button" class="delete-btn ph-remove-btn" data-name="' + esc(a.name) + '">Remove</button>' : '') +
      '</div></div>';
  }

  function grid(cards) {
    return '<div class="le-grid le-tile-grid ph-grid">' + cards.join('') + (cards.length % 2 ? '<div class="ph-filler" aria-hidden="true"></div>' : '') + '</div>';
  }

  // "Support Agent, Ads Agent and Catalog Agent".
  function listOf(names) {
    return names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  }

  function presetHtml(p) {
    var ok = p.agents.filter(function (a) { return !a.error; });
    var lead = p.error
      ? '<p class="error" style="margin:0">' + esc(p.error) + '</p>'
      : '<p class="hint">' + esc(p.title) + ' comes with ' + ok.length + ' ready-made agent' + (ok.length === 1 ? '' : 's') + ': ' + esc(listOf(ok.map(function (a) { return a.role; }))) + '. Click Hire to configure and launch one.</p>';
    // A preset the workspace added can be removed; LoopEngine's are hidden
    // (all together, as Settings did). Two clicks, like Remove on a card.
    // One from a private source is hidden by itself.
    var manage = !data.canManage ? ''
      : p.own ? '<button type="button" class="ph-preset-btn" data-preset-remove="' + esc(p.spec) + '">Remove preset</button>'
      : p.source ? '<button type="button" class="ph-preset-btn" data-preset-hide-spec="' + esc(p.spec) + '">Hide</button>'
      : '<button type="button" class="ph-preset-btn" data-preset-hide="1">Hide</button>';
    var from = p.source ? '<span class="ph-from">From ' + esc(p.source) + '</span>' : '';
    var unreadable = p.error ? '<p class="hint" style="margin:0">If it' + String.fromCharCode(8217) + 's private, add where it comes from (its GitHub org or npm registry) under <a href="/config?section=settings#private-sources">Settings ' + String.fromCharCode(8594) + ' Private sources</a>.</p>' : '';
    return '<section class="ag-sec"><div class="ag-sec-head"><div class="ph-preset-top"><h3>' + esc(p.title) + '</h3>' + manage + '</div>' + (p.tagline ? '<p class="hint">' + esc(p.tagline) + '</p>' : '') + lead + unreadable + '</div>' +
      (p.agents.length ? grid(p.agents.map(cardHtml)) : '') + '</section>';
  }

  // Saves the workspace's presets (PUT /config/presets), then reloads.
  function savePresets(specs, includeBuiltIn, btn, hidden) {
    if (btn) { btn.disabled = true; btn.textContent = 'Saving' + ELLIPSIS; }
    var body = { specs: specs, includeBuiltIn: includeBuiltIn };
    if (hidden) body.hidden = hidden;
    return fetch('/config/presets', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(json)
      .then(function (res) { if (!res.ok) throw new Error(res.body.error || 'Could not save'); return load(); })
      .catch(function (err) {
        if (!btn) return;
        btn.disabled = false;
        btn.textContent = btn.dataset.presetRemove ? 'Remove preset' : btn.dataset.presetUnhide || btn.dataset.presetShow ? 'Show' : 'Hide';
        delete btn.dataset.confirm;
        var note = document.createElement('p');
        note.className = 'error';
        note.style.margin = '6px 0 0';
        note.textContent = err.message;
        btn.closest('.ag-sec-head').appendChild(note);
      });
  }

  // A private source's ready-made agents in no preset, a section per
  // source; hiring one copies it into the workspace first.
  function sourceAgentsHtml() {
    var bySource = {};
    (data.sourceAgents || []).forEach(function (a) { (bySource[a.source] = bySource[a.source] || []).push(a); });
    return Object.keys(bySource).map(function (source) {
      var cards = bySource[source].map(function (a) {
        return cardHtml({ spec: a.spec, name: a.name, version: a.version, role: a.role || titleOf(a.name), summary: a.summary, description: a.description, sandbox: false, installed: false });
      });
      return '<section class="ag-sec"><div class="ag-sec-head"><h3>More ready-made agents<span class="ph-from">From ' + esc(source) + '</span></h3><p class="hint">In no preset. Hire one to add it to this workspace.</p></div>' + grid(cards) + '</section>';
    }).join('');
  }

  // fresh: the list just came from /packs. Only then is a requested
  // agent opened: the list shown while it loads is the old one, where an
  // agent just added still looks uninstalled, and opening it there would
  // add it again and be wiped when the new list lands.
  function render(fresh) {
    if (!host) return;
    if (!data) { host.innerHTML = '<div class="ph-loading"><p class="hint" style="margin:0">Loading ready-made agents' + ELLIPSIS + '</p></div>'; return; }
    var others = data.others.map(function (o) { return { spec: o.spec, name: o.name, version: o.version, role: o.role || (o.defaultAgent && o.defaultAgent.displayName) || titleOf(o.name), summary: o.summary, description: o.description, sandbox: o.sandbox, sandboxAtHire: o.sandboxAtHire, installed: true, hiredAs: o.hiredAs }; });
    host.innerHTML = data.presets.map(presetHtml).join('') +
      (others.length ? '<section class="ag-sec"><div class="ag-sec-head"><h3>More ready-made agents</h3><p class="hint">In this workspace, from no preset.</p></div>' + grid(others.map(cardHtml)) + '</section>' : '') +
      (!data.presets.length && !others.length ? '<section class="ag-sec"><div class="ag-sec-head"><h3>Ready-made agents</h3><p class="hint">None yet. Add one below.</p></div></section>' : '') +
      sourceAgentsHtml() +
      (data.sourceErrors || []).map(function (e) {
        return '<p class="hint ph-hidden-note"><span class="error">Can' + String.fromCharCode(8217) + 't read ' + esc(e.source) + ':</span> ' + esc(e.error) + ' <a href="/config?section=settings#private-sources">Private sources</a></p>';
      }).join('') +
      (data.presetSettings && !data.presetSettings.includeBuiltIn && data.canManage
        ? '<p class="hint ph-hidden-note">LoopEngine' + String.fromCharCode(8217) + 's presets (' + esc((data.presetSettings.builtIn || []).join(', ')) + ') are hidden. <button type="button" class="ph-link-btn" data-preset-show="1">Show them</button></p>'
        : '') +
      (data.canManage ? (data.hiddenPresets || []).map(function (h) {
        return '<p class="hint ph-hidden-note">' + esc(h.title) + ' (from ' + esc(h.source) + ') is hidden. <button type="button" class="ph-link-btn" data-preset-unhide="' + esc(h.spec) + '">Show it</button></p>';
      }).join('') : '') +
      '<div class="ph-install"><b>Add a preset or ready-made agent</b>' +
        '<form class="ph-install-form"><input type="text" name="spec" placeholder="github:your-org/your-preset, @your-org/agent-name, or file:/path" aria-label="Preset or ready-made agent to add" autocapitalize="off" spellcheck="false" required>' +
        '<button type="submit">Add</button><span class="hint" data-ph-status></span></form>' +
        '<p class="hint">A preset (a set of agents for a kind of business) or one agent, from npm, GitHub, or a folder on this server. Private ones are read through <a href="/config?section=settings#private-sources">Settings ' + String.fromCharCode(8594) + ' Private sources</a>. To upload a folder or .tgz from your computer, use <a href="/config?section=abilities#private-abilities">Private abilities</a>.</p></div>';
    if (fresh) openRequested();
  }

  function load(el, opts) {
    host = el || host;
    if (opts && opts.launch) requestedLaunch = opts.launch;
    render();
    return fetch('/packs', { cache: 'no-store', headers: { accept: 'application/json' } })
      .then(json)
      .then(function (res) {
        if (!res.ok) throw new Error(res.body.error || 'Could not load ready-made agents');
        data = { presets: res.body.presets || [], others: res.body.others || [], sourceAgents: res.body.sourceAgents || [], hiddenPresets: res.body.hiddenPresets || [], sourceErrors: res.body.sourceErrors || [], presetSettings: res.body.presetSettings, canManage: res.body.canManage !== false };
        render(true);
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
    if (b) b.textContent = b.dataset.label || 'Hire';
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
        if (!res.ok) throw new Error(res.body.error || 'Could not add this agent to the workspace');
        requestedLaunch = btn.dataset.name;
        return load();
      })
      .catch(function (err) {
        btn.disabled = false;
        btn.textContent = btn.dataset.label || 'Hire';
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
    panel.innerHTML = '<p class="hint" style="margin:0">Loading the agent' + ELLIPSIS + '</p>';
    card.appendChild(panel);
    btn.textContent = 'Close';

    Promise.all([
      fetch('/abilities/details?spec=' + encodeURIComponent(spec)).then(json),
      fetch('/agents').then(function (r) { return r.ok ? r.json() : { agents: [] }; }).catch(function () { return { agents: [] }; })
    ]).then(function (pair) {
      var detailRes = pair[0];
      if (!detailRes.ok || !detailRes.body.pack) {
        panel.innerHTML = '<p class="error" style="margin:0">' + esc((detailRes.body && detailRes.body.error) || 'Could not load this agent.') + '</p>';
        return;
      }
      var d = detailRes.body;
      var pack = d.pack;
      var da = pack.defaultAgent || {};
      var agents = (pair[1] && pair[1].agents) || [];
      var existingNames = agents.map(function (ag) { return ag.name; });
      // Its own name for the agent it makes, else its role on the card.
      var role = btn.dataset.role || (pack.role || '');
      var suggestedId = uniqueAgentId(da.name || (role ? slugifyAgentId(role.replace(/ agent$/i, '')) : slugifyAgentId(d.name || packName)), existingNames);
      var suggestedTitle = da.displayName || role || titleOf(d.name || packName);

      // The workspace apps its features use: added on hiring when
      // connected, else to connect first (Apps page, opened on it).
      var appById = {};
      (d.apps || []).forEach(function (a) { appById[a.id] = a; });
      function appLine(id) {
        var a = appById[id] || { id: id, title: id, state: 'connect' };
        if (a.state === 'missing' || a.state === 'on-agent') return '<span class="hint pl-app">Uses ' + esc(a.title) + ': connected, added to the agent on hiring</span>';
        return '<span class="pl-app needs">Needs ' + esc(a.title) + ': <a href="' + connectHref(a.id) + '" target="_blank" rel="noopener">' + (a.state === 'reconnect' ? 'Reconnect ' : 'Connect ') + esc(a.title) + ' first ' + ARROW + '</a></span>';
      }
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
          (parts.length ? '<span class="hint">' + esc(parts.join(DOT)) + '</span>' : '') +
          (f.apps || []).map(appLine).join('') + '</span></label>';
      }).join('');

      // Shared settings, then each feature's (shown while it's on).
      var allFields = [];
      (pack.configFields || []).forEach(function (f) { allFields.push({ field: f, featureId: '' }); });
      (pack.features || []).forEach(function (feat) { (feat.configFields || []).forEach(function (f) { allFields.push({ field: f, featureId: feat.id }); }); });
      var configHtml = allFields.map(function (item) { return '<div class="pl-cfg-slot" data-pl-owner="' + esc(item.featureId) + '">' + fieldHtml(item.field) + '</div>'; }).join('');
      var envHint = (d.settings && d.settings.length)
        ? '<p class="hint" style="margin:0">Keys it needs (' + esc(d.settings.map(function (s) { return s.name; }).join(', ')) + ') are set after hiring, in <b>Features and settings</b> on the agent' + String.fromCharCode(8217) + 's Overview, never here.</p>'
        : '';

      panel.innerHTML =
        // A ready-made agent is hired as an agent of its own: its role.
        '<div class="pl-head"><strong>Hire ' + esc(suggestedTitle) + '</strong></div>' +
        '<form class="pl-form">' +
          '<div class="pl-row" data-pl-new>' +
            '<label class="pl-field"><span>Display name</span><input type="text" name="displayName" value="' + esc(suggestedTitle) + '" placeholder="e.g. Shopify Support"></label>' +
            '<label class="pl-field"><span>Agent ID</span><input type="text" name="agentName" value="' + esc(suggestedId) + '" pattern="[a-z0-9]+(-[a-z0-9]+)*" required placeholder="e.g. shopify-support"><span class="hint">Lowercase letters, numbers and hyphens.</span></label>' +
          '</div>' +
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
      form.addEventListener('change', function (ev) { if (ev.target && ev.target.hasAttribute('data-pl-feature')) syncFeatureConfig(); });
      panel.querySelector('[data-pl-cancel]').addEventListener('click', function () { closeLaunch(card); });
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
              '<span class="pl-result-links">' + ((d.settings && d.settings.length) ? '<a href="/agents/config?agent=' + encodeURIComponent(target) + '&tab=overview&keys=1">Set its keys ' + ARROW + '</a>' : '') + '<a href="/agents/config?agent=' + encodeURIComponent(target) + '&tab=tasks">See its tasks ' + ARROW + '</a><a href="/playground?agent=' + encodeURIComponent(target) + '">Chat with it ' + ARROW + '</a></span></div>' +
              appsAfterHire(res.body.apps || [], target);
            submitBtn.disabled = false;
          })
          .catch(fail);
      });
    }).catch(function (err) {
      panel.innerHTML = '<p class="error" style="margin:0">Could not load this agent: ' + esc(err.message) + '</p>';
    });
  }

  // An app's Connect on the Apps page, opened on it.
  function connectHref(id) {
    return '/config?section=apps&view=apps&connect=' + encodeURIComponent(id);
  }
  // What hiring did with the apps its features use.
  function appsAfterHire(apps, agent) {
    if (!apps.length) return '';
    return apps.map(function (a) {
      if (a.state === 'added' || a.state === 'on-agent') return '<p class="pl-apps-after">' + esc(a.title) + ' is added to it (reads allowed, changes ask you first).</p>';
      if (a.state === 'failed') return '<p class="pl-apps-after pl-app needs">' + esc(a.title) + ' couldn' + String.fromCharCode(8217) + 't be added: ' + esc(a.error || '') + '. Add it from the agent' + String.fromCharCode(8217) + 's Overview ' + ARROW + ' Role.</p>';
      return '<p class="pl-apps-after pl-app needs">' + esc(a.features.join(', ')) + ' needs ' + esc(a.title) + ': <a href="' + connectHref(a.id) + '" target="_blank" rel="noopener">' + (a.state === 'reconnect' ? 'Reconnect ' : 'Connect ') + esc(a.title) + ' ' + ARROW + '</a>, then add it from <a href="/agents/config?agent=' + encodeURIComponent(agent) + '&tab=overview">the agent' + String.fromCharCode(8217) + 's Role</a>.</p>';
    }).join('');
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
    else if (btn.dataset.presetRemove || btn.dataset.presetHide || btn.dataset.presetHideSpec) {
      if (!btn.dataset.confirm) { btn.dataset.confirm = '1'; btn.textContent = btn.dataset.presetRemove ? 'Remove this preset?' : btn.dataset.presetHideSpec ? 'Hide this preset?' : 'Hide LoopEngine' + String.fromCharCode(8217) + 's presets?'; return; }
      var set = data.presetSettings || { specs: [], includeBuiltIn: true, hidden: [] };
      if (btn.dataset.presetRemove) savePresets(set.specs.filter(function (s) { return s !== btn.dataset.presetRemove; }), set.includeBuiltIn, btn);
      else if (btn.dataset.presetHideSpec) savePresets(set.specs, set.includeBuiltIn, btn, (set.hidden || []).concat([btn.dataset.presetHideSpec]));
      else savePresets(set.specs, false, btn);
    }
    else if (btn.dataset.presetShow) {
      var cur = data.presetSettings || { specs: [] };
      savePresets(cur.specs, true, btn);
    }
    else if (btn.dataset.presetUnhide) {
      var now = data.presetSettings || { specs: [], includeBuiltIn: true, hidden: [] };
      savePresets(now.specs, now.includeBuiltIn, btn, (now.hidden || []).filter(function (s) { return s !== btn.dataset.presetUnhide; }));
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
    status.textContent = 'Adding' + ELLIPSIS;
    fetch('/packs/add', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ spec: form.spec.value.trim() }) })
      .then(json)
      .then(function (res) { if (!res.ok) throw new Error(res.body.error || 'Could not add it'); return load(); })
      .catch(function (err) { button.disabled = false; status.className = 'error'; status.textContent = err.message; });
  });

  window.lePackHire = { load: load };
})();
`
