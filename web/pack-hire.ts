// Hire an agent's ready-made agents (on /agents?view=hire, the menu's
// Hire an agent), by preset
// (GET /packs: each preset the workspace offers, core/presets.ts, then its
// ready-made agents in no preset). Each card is titled by the agent's
// role ("Shopify Support Agent"), with Hire, Details and, for one in
// the workspace, Remove. Hire opens the configurator inside the card:
// hire it as a new agent (POST /packs/launch) or add it to one you have
// (POST /agents/:name/abilities), with its features (and the workflows each
// brings) and its settings. One not in the workspace yet is copied in
// first (POST /abilities/workspace). Below them, a box adds a preset or
// an agent by name (POST /packs/add); a preset the workspace added has
// Remove (PUT /config/presets).
// (Inside, a ready-made agent is still a Pack: an ability with a "pack"
// section.)
//
// The page includes PACK_HIRE_CSS in its <style> and PACK_HIRE_SCRIPT in
// a <script>, then calls window.lePackHire.load(el, { launch }).

export const PACK_HIRE_CSS = `
  /* Finding one: a search box and a chip per set, above the sets. */
  .ph-toolbar { display: grid; gap: 12px; padding: 14px 22px; background: var(--bg); border: 1px solid var(--line); border-radius: 6px; margin: -1px 0 0; }
  .ph-search { display: flex; align-items: center; gap: 8px; height: 38px; padding: 0 12px; border: 1px solid var(--line); border-radius: 9px; background: var(--bg); color: var(--ink-faint); max-width: 460px; }
  .ph-search:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 18%, transparent); }
  .ph-search input { flex: 1; min-width: 0; height: 100%; border: 0; padding: 0; background: none; font-size: 13.5px; color: var(--ink); outline: none; box-shadow: none; }
  .ph-chips { display: flex; gap: 6px; flex-wrap: wrap; }
  .ph-chip-btn { display: inline-flex; align-items: center; gap: 7px; height: 30px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); color: var(--ink-muted); font-size: 12.5px; font-weight: 500; cursor: pointer; }
  .ph-chip-btn span { font-size: 11.5px; color: var(--ink-faint); }
  .ph-chip-btn:hover { color: var(--ink); border-color: color-mix(in srgb, var(--ink) 20%, var(--line)); }
  /* The chosen chip: the main colour, light, like the cards it shows. */
  .ph-chip-btn[aria-pressed="true"] { background: var(--accent-soft); border-color: color-mix(in srgb, var(--accent) 45%, var(--line)); color: var(--accent-ink); font-weight: 600; }
  .ph-chip-btn[aria-pressed="true"] span { color: inherit; opacity: .75; }
  #hirePacks .ag-sec[hidden], #hirePacks .ph-card[hidden], #hirePacks [data-ph-none][hidden] { display: none !important; }
  .ph-none { margin: -1px 0 0; padding: 28px 22px; text-align: center; font-size: 13.5px; color: var(--ink-muted); background: var(--bg); border: 1px solid var(--line); border-radius: 6px; }
  .ph-link { border: 0; background: none; padding: 0; font: inherit; color: var(--accent-ink, var(--ink)); text-decoration: underline; cursor: pointer; }

  /* A set's heading: its name and how many agents, its tagline below. */
  .ph-preset-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .ph-preset-top h3 { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .ph-count { display: inline-flex; align-items: center; height: 22px; padding: 0 8px; border-radius: 999px; background: var(--surface); font-size: 11.5px; font-weight: 500; color: var(--ink-muted); }
  .ph-preset-btn { height: 28px; padding: 0 10px; border-radius: 8px; font-size: 12px; white-space: nowrap; }
  .ph-hidden-note { margin: 4px 0 14px; }
  .ph-from { font-size: 12px; font-weight: 500; color: var(--ink-faint); }

  /* Each agent its own box, lightly tinted with the main colour, two to
     a row on the page's white with room between them: one agent reads as
     one thing to hire. Its icon and buttons stay white on the tint, and
     its buttons sit at the bottom, so a row's line up. */
  .ph-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  #hirePacks .le-grid.le-tile-grid.ph-grid { gap: 14px; padding: 16px; margin-top: -1px; background: var(--bg); border: 1px solid var(--line); border-radius: 6px; box-shadow: none; }
  .le-grid.le-tile-grid.ph-grid > .ph-card { margin: 0; border: 1px solid color-mix(in srgb, var(--accent) 18%, var(--line)); border-radius: 12px; background: color-mix(in srgb, var(--accent) 6%, var(--bg)); box-shadow: 0 1px 2px rgba(0, 0, 0, .03); transition: border-color .12s, box-shadow .12s; }
  .le-grid.le-tile-grid.ph-grid > .ph-card:hover { border-color: color-mix(in srgb, var(--accent) 50%, var(--line)); box-shadow: 0 6px 18px rgba(0, 0, 0, .07); }
  @media (prefers-reduced-motion: reduce) { .le-grid.le-tile-grid.ph-grid > .ph-card { transition: none; } }
  .ph-card { display: flex; flex-direction: column; gap: 12px; padding: 20px 22px; min-width: 0; }
  .ph-card:has(.ability-details-row) { grid-column: 1 / -1; }
  .ph-head { display: grid; grid-template-columns: 38px minmax(0, 1fr); gap: 12px; align-items: start; }
  .ph-ico { width: 38px; height: 38px; display: grid; place-items: center; border-radius: 10px; background: var(--bg); color: var(--accent); }
  .ph-ico svg { width: 20px; height: 20px; }
  .ph-text { display: grid; gap: 6px; min-width: 0; align-content: center; min-height: 38px; }
  .ph-title { font-size: 15px; font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
  .ph-badges { display: flex; gap: 6px; flex-wrap: wrap; }
  .ph-badges .ph-chip { height: 22px; padding: 0 8px; border-radius: 999px; font-size: 11.5px; }
  /* What it does, in full: it's what picking one comes down to. */
  .ph-desc { margin: 0; font-size: 13.5px; line-height: 1.55; color: var(--ink-muted); }
  .ph-hired { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 12.5px; color: var(--ink-muted); }
  .ph-hired svg { flex: none; color: var(--good); }
  .ph-hired a { font-weight: 600; }
  .ph-foot { display: flex; align-items: center; gap: 8px; margin-top: auto; padding-top: 4px; }
  .ph-foot button { height: 32px; padding: 0 14px; border-radius: 8px; font-size: 13px; white-space: nowrap; }
  .ph-foot .ph-hire-btn.primary { padding: 0 18px; }
  .ph-foot button:not(.primary):not(.ph-remove-btn) { background: var(--bg); }
  /* Remove: apart from Hire, quiet until pointed at. */
  .ph-foot .ph-remove-btn { margin-left: auto; height: 28px; padding: 0 8px; border: 0; background: none; color: var(--ink-faint); font-size: 12px; font-weight: 500; }
  .ph-foot .ph-remove-btn:hover:not(:disabled), .ph-foot .ph-remove-btn[data-confirm] { color: var(--bad); background: var(--bad-soft); }
  .ph-chip { display: inline-flex; align-items: center; height: 26px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--line); font-size: 12px; color: var(--ink-muted); white-space: nowrap; }
  .ph-chip.strong { background: var(--surface); border-color: transparent; color: var(--ink); font-weight: 500; }
  .ph-chip.ask { background: var(--warn-soft); border-color: transparent; color: var(--warn); font-weight: 500; }

  /* Adding from a package: last, folded. */
  .ph-install { display: grid; gap: 10px; padding: 14px 22px; background: var(--bg); border: 1px solid var(--line); border-radius: 6px; margin: -1px 0 0; }
  .ph-adv > summary { cursor: pointer; font-size: 13px; font-weight: 500; color: var(--ink-muted); list-style: none; display: flex; align-items: center; gap: 8px; }
  .ph-adv > summary::-webkit-details-marker { display: none; }
  .ph-adv > summary::before { content: ''; width: 6px; height: 6px; border-right: 1.6px solid currentColor; border-bottom: 1.6px solid currentColor; transform: rotate(-45deg); transition: transform .12s; }
  .ph-adv[open] > summary::before { transform: rotate(45deg); }
  .ph-adv > summary:hover { color: var(--ink); }
  .ph-install form { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .ph-install input { flex: 1; min-width: 200px; max-width: 460px; height: 34px; border-radius: 8px; box-sizing: border-box; }
  .ph-install button { height: 34px; padding: 0 14px; border-radius: 8px; font-size: 13px; }
  .ph-install .hint { margin: 0; }
  @media (max-width: 860px) { .ph-grid { grid-template-columns: minmax(0, 1fr); } .le-grid.le-tile-grid.ph-grid { padding: 12px; gap: 12px; } .ph-toolbar { padding: 12px 16px; } }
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

  var CHECK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
  var SEARCH = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>';

  var host = null;
  var data = null;
  // What the search box and the set chips narrow the list to; kept when
  // the list is drawn again (after a hire, an add or a remove).
  var query = '';
  var only = '';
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
  // Agent"), what it does, whether it starts in sandbox and where it's
  // already hired, then Hire and Details; Remove sits apart, quietly.
  // Its package name is on pointing at the title (and in Details). One
  // not in this workspace yet is copied in when hired (data-starter).
  function cardHtml(a, setTitle) {
    var installed = a.installed !== false;
    var hiredAs = a.hiredAs || [];
    var what = a.summary || a.description || '';
    var find = esc([a.role, a.name, what, setTitle || ''].join(' ').toLowerCase());
    var pkg = esc(a.name) + (a.version ? ' ' + esc(a.version) : '');
    if (a.error) {
      return '<div class="ph-card" data-ph-find="' + find + '"><div class="ph-head">' + PACK_ICON + '<div class="ph-text"><span class="ph-title" title="' + pkg + '">' + esc(a.role || a.name) + '</span></div></div>' +
        '<p class="error" style="margin:0">' + esc(a.error) + '</p></div>';
    }
    var badges = sandboxChip(a.sandboxAtHire || (a.sandbox ? 'starts' : ''));
    return '<div class="ph-card" data-details-host data-pack="' + esc(a.name) + '" data-ph-find="' + find + '">' +
      '<div class="ph-head">' + PACK_ICON + '<div class="ph-text"><span class="ph-title" title="' + pkg + '">' + esc(a.role || titleOf(a.name)) + '</span>' +
        (badges ? '<span class="ph-badges">' + badges + '</span>' : '') + '</div></div>' +
      (what ? '<p class="ph-desc">' + esc(what) + '</p>' : '') +
      // Already hired: which agents, and hiring another is the quieter choice.
      (hiredAs.length ? '<p class="ph-hired">' + CHECK + '<span>Hired as ' + hiredAs.map(function (h) {
        return '<a href="/agents/config?agent=' + encodeURIComponent(h.agent) + '">' + esc(h.displayName || h.agent) + '</a>';
      }).join(', ') + '</span></p>' : '') +
      '<div class="ph-foot">' +
        '<button type="button" class="' + (hiredAs.length ? '' : 'primary ') + 'ph-hire-btn" data-spec="' + esc(a.spec) + '" data-name="' + esc(a.name) + '" data-role="' + esc(a.role || '') + '" data-label="' + (hiredAs.length ? 'Hire another' : 'Hire') + '"' + (installed ? '' : ' data-starter="1"') + '>' + (hiredAs.length ? 'Hire another' : 'Hire') + '</button>' +
        '<button type="button" class="ability-details-btn" data-spec="' + esc(a.spec) + '">Details</button>' +
        (installed && a.removable !== false ? '<button type="button" class="ph-remove-btn" data-name="' + esc(a.name) + '" title="Take this ready-made agent out of the workspace. Agents already hired from it stay.">Remove</button>' : '') +
      '</div></div>';
  }

  function grid(cards) {
    return '<div class="le-grid le-tile-grid ph-grid">' + cards.join('') + '</div>';
  }

  // A section: its heading (title, how many agents, a button) over its
  // cards. data-ph-sec names it for the filter above.
  function sectionHtml(key, title, count, side, extra, cards) {
    return '<section class="ag-sec" data-ph-sec="' + esc(key) + '"><div class="ag-sec-head"><div class="ph-preset-top"><h3>' + title +
        (count ? '<span class="ph-count">' + count + ' agent' + (count === 1 ? '' : 's') + '</span>' : '') + '</h3>' + (side || '') + '</div>' + (extra || '') + '</div>' +
      (cards.length ? grid(cards) : '') + '</section>';
  }

  // A preset: its title ("LoopEngine for Shopify"), tagline and how many
  // agents. Its cards say the rest, so the header doesn't list them.
  // A set the workspace added can be removed (two clicks, like Remove
  // on a card); the others stay.
  function presetHtml(p, i) {
    var ok = p.agents.filter(function (a) { return !a.error; });
    var lead = p.error ? '<p class="error" style="margin:0">' + esc(p.error) + '</p>' : '';
    var manage = data.canManage && p.own ? '<button type="button" class="ph-preset-btn" data-preset-remove="' + esc(p.spec) + '" title="Take this set off Hire an agent. Agents already hired from it stay.">Remove set</button>' : '';
    var from = p.source ? '<span class="ph-from">From ' + esc(p.source) + '</span>' : '';
    var unreadable = p.error ? '<p class="hint" style="margin:0">If it' + String.fromCharCode(8217) + 's private, add where it comes from (its GitHub org or npm registry) under <a href="/config?section=settings#private-sources">Settings ' + String.fromCharCode(8594) + ' Private sources</a>.</p>' : '';
    return sectionHtml('set-' + i, esc(p.title) + from, ok.length, manage, (p.tagline ? '<p class="hint">' + esc(p.tagline) + '</p>' : '') + lead + unreadable,
      p.agents.map(function (a) { return cardHtml(a, p.title); }));
  }

  // "LoopEngine for Shopify" on its chip is "Shopify".
  function chipLabel(title) {
    return String(title).replace(/^LoopEngine for /i, '');
  }

  // Saves the workspace's presets (PUT /config/presets), then reloads.
  function savePresets(specs, includeBuiltIn, btn) {
    if (btn) { btn.disabled = true; btn.textContent = 'Saving' + ELLIPSIS; }
    var body = { specs: specs, includeBuiltIn: includeBuiltIn };
    return fetch('/config/presets', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(json)
      .then(function (res) { if (!res.ok) throw new Error(res.body.error || 'Could not save'); return load(); })
      .catch(function (err) {
        if (!btn) return;
        btn.disabled = false;
        btn.textContent = 'Remove set';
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
        return cardHtml({ spec: a.spec, name: a.name, version: a.version, role: a.role || titleOf(a.name), summary: a.summary, description: a.description, sandbox: false, installed: false }, source);
      });
      return sectionHtml('src-' + source, 'More ready-made agents<span class="ph-from">From ' + esc(source) + '</span>', cards.length, '', '<p class="hint">Not in any agent set. Hire one to add it to this workspace.</p>', cards);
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
    // The chips: All, then each set by its short name, then the rest.
    var chips = data.presets.map(function (p, i) { return ['set-' + i, chipLabel(p.title), p.agents.length]; });
    if (others.length) chips.push(['others', 'More', others.length]);
    Object.keys((data.sourceAgents || []).reduce(function (m, a) { m[a.source] = 1; return m; }, {})).forEach(function (src) {
      chips.push(['src-' + src, src, data.sourceAgents.filter(function (a) { return a.source === src; }).length]);
    });
    var total = chips.reduce(function (n, c) { return n + c[2]; }, 0);
    if (only && !chips.some(function (c) { return c[0] === only; })) only = '';
    var toolbar = total > 1
      ? '<div class="ph-toolbar"><label class="ph-search">' + SEARCH + '<input type="search" data-ph-search placeholder="Search by job, e.g. refunds, ads, listings" aria-label="Search ready-made agents" value="' + esc(query) + '"></label>' +
        (chips.length > 1 ? '<div class="ph-chips" role="group" aria-label="Show agents for">' +
          [['', 'All', total]].concat(chips).map(function (c) {
            return '<button type="button" class="ph-chip-btn" data-ph-only="' + esc(c[0]) + '" aria-pressed="' + String(c[0] === only) + '">' + esc(c[1]) + '<span>' + c[2] + '</span></button>';
          }).join('') + '</div>' : '') +
        '</div>'
      : '';
    host.innerHTML = toolbar + data.presets.map(presetHtml).join('') +
      (others.length ? sectionHtml('others', 'More ready-made agents', others.length, '', '<p class="hint">In this workspace, not in any agent set.</p>', others.map(function (o) { return cardHtml(o, ''); })) : '') +
      (!data.presets.length && !others.length && !(data.sourceAgents || []).length ? '<section class="ag-sec"><div class="ag-sec-head"><h3>Ready-made agents</h3><p class="hint">None yet. Build your own below, or add an agent set from a package.</p></div></section>' : '') +
      sourceAgentsHtml() +
      (data.sourceErrors || []).map(function (e) {
        return '<p class="hint ph-hidden-note"><span class="error">Can' + String.fromCharCode(8217) + 't read ' + esc(e.source) + ':</span> ' + esc(e.error) + ' <a href="/config?section=settings#private-sources">Private sources</a></p>';
      }).join('') +
      '<p class="ph-none" data-ph-none hidden>No ready-made agent matches. Try another word, or <button type="button" class="ph-link" data-ph-clear>show them all</button>.</p>';
    // Adding from a package is for admins and rare: last on the page,
    // folded, below Build your own (#hireAdd), or here without it.
    var add = '<details class="ph-install ph-adv"><summary>Add an agent set or agent from a package</summary>' +
        '<form class="ph-install-form"><input type="text" name="spec" placeholder="github:your-org/your-preset, @your-org/agent-name, or file:/path" aria-label="Agent set or ready-made agent to add" autocapitalize="off" spellcheck="false" required>' +
        '<button type="submit">Add</button><span class="hint" data-ph-status></span></form>' +
        '<p class="hint">An agent set (ready-made agents for one kind of business, published as a preset) or one agent, from npm, GitHub, or a folder on this server. Private ones are read through <a href="/config?section=settings#private-sources">Settings ' + String.fromCharCode(8594) + ' Private sources</a>. To upload a folder or .tgz from your computer, use <a href="/config?section=abilities#private-abilities">Private abilities</a>.</p></details>';
    var addHost = document.getElementById('hireAdd');
    if (addHost) addHost.innerHTML = add; else host.insertAdjacentHTML('beforeend', add);
    applyFilter();
    if (fresh) openRequested();
  }

  // Shows the cards the search and the chosen set leave, each section
  // only while it has one, and a note when none is left.
  function applyFilter() {
    if (!host) return;
    var q = query.trim().toLowerCase();
    var secs = host.querySelectorAll('[data-ph-sec]');
    var any = false;
    for (var i = 0; i < secs.length; i++) {
      var inSet = !only || secs[i].getAttribute('data-ph-sec') === only;
      var cards = secs[i].querySelectorAll('.ph-card');
      var shown = 0;
      for (var c = 0; c < cards.length; c++) {
        var hit = inSet && (!q || (cards[c].getAttribute('data-ph-find') || '').indexOf(q) !== -1);
        cards[c].hidden = !hit;
        if (hit) shown++;
      }
      secs[i].hidden = !shown && (cards.length > 0 || !inSet || Boolean(q));
      if (shown) any = true;
    }
    var none = host.querySelector('[data-ph-none]');
    if (none) none.hidden = any || !secs.length;
    var chips = host.querySelectorAll('[data-ph-only]');
    for (var k = 0; k < chips.length; k++) chips[k].setAttribute('aria-pressed', String(chips[k].getAttribute('data-ph-only') === only));
  }

  function load(el, opts) {
    host = el || host;
    if (opts && opts.launch) requestedLaunch = opts.launch;
    render();
    return fetch('/packs', { cache: 'no-store', headers: { accept: 'application/json' } })
      .then(json)
      .then(function (res) {
        if (!res.ok) throw new Error(res.body.error || 'Could not load ready-made agents');
        data = { presets: res.body.presets || [], others: res.body.others || [], sourceAgents: res.body.sourceAgents || [], sourceErrors: res.body.sourceErrors || [], presetSettings: res.body.presetSettings, canManage: res.body.canManage !== false };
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

  // Hire: a Starter Pack is copied into the workspace first, then its
  // configurator opens like any workspace pack's.
  function hire(btn) {
    var card = btn.closest('.ph-card');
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
    var req = f.required ? ' <span class="pp-req">(required)</span>' : '';
    var help = f.description ? '<p class="pp-hint">' + esc(f.description) + '</p>' : '';
    if (f.type === 'boolean') {
      return '<div class="pp-field"><label class="pp-check"><input type="checkbox" class="pp-switch" data-cfg-key="' + esc(f.key) + '" data-cfg-type="boolean"' + (f.default ? ' checked' : '') + '><span>' + esc(f.label) + '</span></label>' + help + '</div>';
    }
    if (f.type === 'select') {
      var opts = (f.options || []).map(function (o) { return '<option value="' + esc(o) + '"' + (String(f.default || '') === o ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('');
      return '<label class="pp-field"><span class="pp-label">' + esc(f.label) + req + '</span><select data-cfg-key="' + esc(f.key) + '" data-cfg-type="select">' + opts + '</select>' + help + '</label>';
    }
    if (f.type === 'number') {
      var attrs = (typeof f.min === 'number' ? ' min="' + f.min + '"' : '') + (typeof f.max === 'number' ? ' max="' + f.max + '"' : '');
      return '<label class="pp-field"><span class="pp-label">' + esc(f.label) + req + '</span><input type="number" step="any"' + attrs + ' data-cfg-key="' + esc(f.key) + '" data-cfg-type="number" value="' + esc(f.default !== undefined ? String(f.default) : '') + '"' + (f.required ? ' required' : '') + '>' + help + '</label>';
    }
    return '<label class="pp-field"><span class="pp-label">' + esc(f.label) + req + '</span><input type="text" data-cfg-key="' + esc(f.key) + '" data-cfg-type="string" value="' + esc(f.default !== undefined ? String(f.default) : '') + '"' + (f.required ? ' required' : '') + '>' + help + '</label>';
  }
  function tagsHtml(f) {
    var tags = (f.workflows || []).map(function (t) { return '<span class="pp-tag">Workflow <b>' + esc(t.title) + '</b></span>'; });
    var count = function (n, one) { return n ? '<span class="pp-tag">' + n + ' ' + one + (n === 1 ? '' : 's') + '</span>' : ''; };
    tags.push(count((f.tools || []).length, 'tool'), count((f.hooks || []).length, 'guard'), count((f.skills || []).length, 'guide'));
    var html = tags.join('');
    return html ? '<span class="pp-adds">' + html + '</span>' : '';
  }

  // Hire: a popup like the agent's Features and settings. Its name, what
  // it does, its settings and the keys it'll need; then what's next.
  function openLaunch(card, spec, packName) {
    var btn = card.querySelector('.ph-hire-btn');
    var dialog = document.createElement('dialog');
    dialog.className = 'pp-dialog';
    dialog.innerHTML = '<div class="pp-wrap"><header class="pp-head"><div><h3>Hire ' + esc(btn.dataset.role || titleOf(packName)) + '</h3><p>Loading' + ELLIPSIS + '</p></div>' +
      '<button type="button" class="pp-close" aria-label="Close">&times;</button></header><div class="pp-body"></div></div>';
    document.body.appendChild(dialog);
    var close = function () { if (dialog.open) dialog.close(); };
    dialog.querySelector('.pp-close').addEventListener('click', close);
    dialog.addEventListener('click', function (ev) { if (ev.target === dialog) close(); });
    dialog.addEventListener('close', function () { dialog.remove(); });
    dialog.showModal();
    var fail = function (msg) { dialog.querySelector('.pp-body').innerHTML = '<p class="error" style="margin:20px 0">' + esc(msg) + '</p>'; };

    Promise.all([
      fetch('/abilities/details?spec=' + encodeURIComponent(spec)).then(json),
      fetch('/agents').then(function (r) { return r.ok ? r.json() : { agents: [] }; }).catch(function () { return { agents: [] }; })
    ]).then(function (pair) {
      var detailRes = pair[0];
      if (!detailRes.ok || !detailRes.body.pack) { fail((detailRes.body && detailRes.body.error) || 'Could not load this agent.'); return; }
      var d = detailRes.body;
      var pack = d.pack;
      var da = pack.defaultAgent || {};
      var agents = (pair[1] && pair[1].agents) || [];
      var existingNames = agents.map(function (ag) { return ag.name; });
      // Its own name for the agent it makes, else its role on the card.
      var role = btn.dataset.role || (pack.role || '');
      var suggestedId = uniqueAgentId(da.name || (role ? slugifyAgentId(role.replace(/ agent$/i, '')) : slugifyAgentId(d.name || packName)), existingNames);
      var suggestedTitle = da.displayName || role || titleOf(d.name || packName);
      dialog.querySelector('.pp-head p').innerHTML = 'From <code>' + esc(d.name || packName) + '</code>' + (d.version ? ' v' + esc(d.version) : '') + (pack.summary ? DOT + esc(pack.summary) : '');

      // The workspace apps its features use: added on hiring when
      // connected, else to connect first (Apps page, opened on it).
      var appById = {};
      (d.apps || []).forEach(function (a) { appById[a.id] = a; });
      function appLine(id) {
        var a = appById[id] || { id: id, title: id, state: 'connect' };
        if (a.state === 'missing' || a.state === 'on-agent') return '<span class="pp-app">Uses <b>' + esc(a.title) + '</b>: connected, added to the agent when hired</span>';
        return '<span class="pp-app needs">Needs <b>' + esc(a.title) + '</b>: <a href="' + connectHref(a.id) + '" target="_blank" rel="noopener">' + (a.state === 'reconnect' ? 'Reconnect ' : 'Connect ') + esc(a.title) + ' first ' + ARROW + '</a></span>';
      }
      var featuresHtml = (pack.features || []).map(function (f) {
        var on = f.defaultEnabled !== false;
        return '<label class="pp-feat' + (on ? ' is-on' : '') + '"><span class="pp-feat-main"><span class="pp-feat-title">' + esc(f.title) + '</span>' +
          (f.description ? '<span class="pp-feat-desc">' + esc(f.description) + '</span>' : '') + tagsHtml(f) +
          (f.apps || []).map(appLine).join('') + '</span>' +
          '<input type="checkbox" class="pp-switch" data-pl-feature="' + esc(f.id) + '"' + (on ? ' checked' : '') + ' aria-label="' + esc(f.title) + '"></label>';
      }).join('');

      // General settings, then each feature's (shown while it's on).
      var groups = [];
      if ((pack.configFields || []).length) groups.push({ title: 'General', owner: '', fields: pack.configFields });
      (pack.features || []).forEach(function (f) { if ((f.configFields || []).length) groups.push({ title: f.title, owner: f.id, fields: f.configFields }); });
      var settingsHtml = groups.map(function (g) {
        return '<div class="pp-group pl-cfg-slot" data-pl-owner="' + esc(g.owner) + '"><p class="pp-group-h">' + esc(g.title) + '</p><div class="pp-fields">' + g.fields.map(fieldHtml).join('') + '</div></div>';
      }).join('');
      var keys = d.settings || [];
      var keysHtml = keys.length
        ? '<section class="pp-sec"><div class="pp-sec-h"><h4>Keys</h4><span class="pp-count">' + keys.length + ' to set after hiring</span></div>' +
          '<p class="pp-sec-sub">API keys its tools use. You set them after hiring, in its <b>Features and settings</b>, never here.<span data-pl-keys-sandbox> In sandbox mode it needs none yet.</span></p>' +
          '<div class="pp-keys">' + keys.map(function (k) { return '<div class="pp-key"><div><div class="pp-key-name"><code>' + esc(k.name) + '</code></div>' + (k.description ? '<p class="pp-key-desc">' + esc(k.description) + '</p>' : '') + '</div></div>'; }).join('') + '</div></section>'
        : '';

      var wrap = dialog.querySelector('.pp-wrap');
      wrap.querySelector('.pp-body').remove();
      var form = document.createElement('form');
      form.className = 'pp-form pl-form';
      form.innerHTML =
        '<div class="pp-body">' +
          '<section class="pp-sec"><div class="pp-sec-h"><h4>Name</h4></div>' +
            '<div class="pp-fields">' +
              '<label class="pp-field"><span class="pp-label">Display name</span><input type="text" name="displayName" value="' + esc(suggestedTitle) + '" placeholder="e.g. Shopify Support"><p class="pp-hint">What people see. You can change it any time.</p></label>' +
              '<label class="pp-field"><span class="pp-label">Agent ID</span><input type="text" name="agentName" value="' + esc(suggestedId) + '" pattern="[a-z0-9]+(-[a-z0-9]+)*" required placeholder="e.g. shopify-support"><p class="pp-hint">Used in links and the API: lowercase letters, numbers and hyphens. It can' + String.fromCharCode(8217) + 't be changed later.</p></label>' +
            '</div></section>' +
          '<section class="pp-sec"><div class="pp-sec-h"><h4>What it does</h4><span class="pp-count" data-pl-count></span></div>' +
            '<p class="pp-sec-sub">Switch on the jobs it should do. You can change this any time after hiring.</p><div class="pp-feats">' + featuresHtml + '</div></section>' +
          (settingsHtml ? '<section class="pp-sec"><div class="pp-sec-h"><h4>Settings</h4></div><p class="pp-sec-sub">Your business' + String.fromCharCode(8217) + 's details and limits. They go into its instructions and permission rules.</p><div data-pl-callout></div>' + settingsHtml + '</section>' : '') +
          keysHtml +
        '</div>' +
        '<div class="pp-foot"><button type="submit" class="primary" data-pl-submit>Hire agent</button><button type="button" data-pl-cancel>Cancel</button><span class="pp-msg hint" data-pl-status></span></div>';
      wrap.appendChild(form);

      var submitBtn = form.querySelector('[data-pl-submit]');
      var statusEl = form.querySelector('[data-pl-status]');
      var idInput = form.agentName;
      var idTouched = false;
      idInput.addEventListener('input', function () { idTouched = true; });
      // The ID follows the name until it's edited.
      form.displayName.addEventListener('input', function () {
        if (!idTouched && form.displayName.value.trim()) idInput.value = uniqueAgentId(slugifyAgentId(form.displayName.value), existingNames);
      });
      function sync() {
        var enabled = {};
        var boxes = form.querySelectorAll('[data-pl-feature]');
        var on = 0;
        for (var b = 0; b < boxes.length; b++) {
          boxes[b].closest('.pp-feat').classList.toggle('is-on', boxes[b].checked);
          if (boxes[b].checked) { enabled[boxes[b].getAttribute('data-pl-feature')] = true; on++; }
        }
        var count = form.querySelector('[data-pl-count]');
        if (count) count.textContent = on + ' of ' + boxes.length + ' on';
        var slots = form.querySelectorAll('.pl-cfg-slot');
        for (var s = 0; s < slots.length; s++) {
          var owner = slots[s].getAttribute('data-pl-owner');
          var visible = !owner || Boolean(enabled[owner]);
          slots[s].hidden = !visible;
          var inputs = slots[s].querySelectorAll('input, select');
          for (var k = 0; k < inputs.length; k++) inputs[k].disabled = !visible;
        }
        // Sandbox or live, by its sandbox setting.
        var sb = pack.sandboxSetting;
        var callout = form.querySelector('[data-pl-callout]');
        var sbInput = sb && form.querySelector('[data-cfg-key="' + sb.key + '"]');
        var inSandbox = sbInput ? String(sbInput.value) === sb.value : Boolean(pack.sandbox);
        if (callout) {
          var lbl = sbInput ? (sbInput.closest('.pp-field').querySelector('.pp-label') || {}).textContent : '';
          callout.innerHTML = !sb && pack.sandbox
            ? '<div class="pp-callout"><span><b>Starts in sandbox mode.</b> It works on sample data until its settings connect your real service.</span></div>'
            : sb
            ? (inSandbox
                ? '<div class="pp-callout"><span><b>Starts in sandbox mode.</b> It works on sample data: nothing real is read or changed. To go live later, change <b>' + esc(lbl || sb.key) + '</b>.</span></div>'
                : '<div class="pp-callout live"><span><b>Live.</b> It works on your real data once its keys are set after hiring.</span></div>')
            : '';
        }
        var note = form.querySelector('[data-pl-keys-sandbox]');
        if (note) note.hidden = !inSandbox;
        return { enabled: enabled, inSandbox: inSandbox };
      }
      form.addEventListener('change', sync);
      form.querySelector('[data-pl-cancel]').addEventListener('click', close);
      sync();

      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var features = [];
        var boxes = form.querySelectorAll('[data-pl-feature]');
        for (var b = 0; b < boxes.length; b++) if (boxes[b].checked) features.push(boxes[b].getAttribute('data-pl-feature'));
        if (!features.length) { statusEl.className = 'pp-msg error'; statusEl.textContent = 'Switch on at least one job.'; return; }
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
        var state = sync();
        submitBtn.disabled = true;
        statusEl.className = 'pp-msg hint';
        var agentName = idInput.value.trim();
        statusEl.textContent = 'Hiring' + ELLIPSIS;
        fetch('/packs/launch', { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ spec: spec, agentName: agentName, displayName: form.displayName.value.trim() || undefined, features: features, config: config }) })
          .then(json)
          .then(function (res) {
            if (!res.ok) throw new Error(res.body.error || 'Could not hire the agent');
            if (window.leShell && window.leShell.reloadAgents) window.leShell.reloadAgents();
            document.dispatchEvent(new CustomEvent('le-agent-hired', { detail: { agent: res.body.agent || agentName } }));
            var target = res.body.agent || agentName;
            var name = res.body.displayName || target;
            var workflows = 0;
            (pack.features || []).forEach(function (f) { if (features.indexOf(f.id) !== -1) workflows += (f.workflows || []).length; });
            dialog.querySelector('.pp-head h3').textContent = name + ' is hired';
            form.innerHTML = '<div class="pp-body"><div class="pp-done">' +
                '<div class="pp-done-h"><span>' + String.fromCharCode(10003) + '</span>' + esc(name) + ' (<code>' + esc(target) + '</code>) is ready</div>' +
                '<p class="pp-hint">' + features.length + ' of ' + (pack.features || []).length + ' jobs on' + DOT + workflows + (workflows === 1 ? ' workflow' : ' workflows') + (state.inSandbox ? DOT + 'in sandbox mode' : '') + '</p>' +
                appsAfterHire(res.body.apps || [], target) +
                '<ul class="pp-next">' +
                  (keys.length && !state.inSandbox ? '<li class="needs"><span>Set its ' + keys.length + (keys.length === 1 ? ' key' : ' keys') + ' so its tools can reach your services</span><a href="/agents/config?agent=' + encodeURIComponent(target) + '&tab=overview&keys=1">Set keys ' + ARROW + '</a></li>' : '') +
                  '<li><span>Try it: ask it something in chat</span><a href="/playground?agent=' + encodeURIComponent(target) + '">Chat with it ' + ARROW + '</a></li>' +
                  '<li><span>See its workflows, and run or schedule them</span><a href="/agents/config?agent=' + encodeURIComponent(target) + '&tab=workflows">Its workflows ' + ARROW + '</a></li>' +
                '</ul></div></div>' +
              '<div class="pp-foot"><a class="pp-btn primary" href="/agents/config?agent=' + encodeURIComponent(target) + '&tab=overview">Open ' + esc(name) + '</a><button type="button" data-pl-done>Done</button></div>';
            form.querySelector('[data-pl-done]').addEventListener('click', close);
          })
          .catch(function (err) { statusEl.className = 'pp-msg error'; statusEl.textContent = err.message; submitBtn.disabled = false; });
      });
    }).catch(function (err) { fail('Could not load this agent: ' + err.message); });
  }

  // An app's Connect on the Apps page, opened on it.
  function connectHref(id) {
    return '/config?section=apps&view=apps&connect=' + encodeURIComponent(id);
  }
  // What hiring did with the apps its features use.
  function appsAfterHire(apps, agent) {
    if (!apps.length) return '';
    return '<ul class="pp-next">' + apps.map(function (a) {
      if (a.state === 'added' || a.state === 'on-agent') return '<li><span>' + esc(a.title) + ' is added to it: reads allowed, changes ask you first</span></li>';
      if (a.state === 'failed') return '<li class="needs"><span>' + esc(a.title) + ' couldn' + String.fromCharCode(8217) + 't be added: ' + esc(a.error || '') + '</span><a href="/agents/config?agent=' + encodeURIComponent(agent) + '&tab=overview">Add it ' + ARROW + '</a></li>';
      return '<li class="needs"><span>' + esc(a.features.join(', ')) + ' needs ' + esc(a.title) + '. Connect it, then add it from the agent' + String.fromCharCode(8217) + 's Overview</span><a href="' + connectHref(a.id) + '" target="_blank" rel="noopener">' + (a.state === 'reconnect' ? 'Reconnect ' : 'Connect ') + esc(a.title) + ' ' + ARROW + '</a></li>';
    }).join('') + '</ul>';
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
    if (btn.hasAttribute('data-ph-only')) { only = btn.getAttribute('data-ph-only'); applyFilter(); }
    else if (btn.hasAttribute('data-ph-clear')) {
      query = ''; only = '';
      var box = host.querySelector('[data-ph-search]');
      if (box) { box.value = ''; box.focus(); }
      applyFilter();
    }
    else if (btn.classList.contains('ph-hire-btn')) hire(btn);
    else if (btn.classList.contains('ability-details-btn') && window.leShell) window.leShell.toggleAbilityDetails(btn);
    else if (btn.classList.contains('ph-remove-btn')) {
      if (btn.dataset.confirm) remove(btn);
      else { btn.dataset.confirm = '1'; btn.textContent = 'Remove from workspace?'; }
    }
    else if (btn.dataset.presetRemove) {
      if (!btn.dataset.confirm) { btn.dataset.confirm = '1'; btn.textContent = 'Remove this set?'; return; }
      var set = data.presetSettings || { specs: [], includeBuiltIn: true };
      savePresets(set.specs.filter(function (s) { return s !== btn.dataset.presetRemove; }), set.includeBuiltIn, btn);
    }
  });
  document.addEventListener('input', function (ev) {
    if (!ev.target.hasAttribute || !ev.target.hasAttribute('data-ph-search')) return;
    query = ev.target.value;
    applyFilter();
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
