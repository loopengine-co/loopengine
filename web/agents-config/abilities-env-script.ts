// Actauth rule handlers, Environment/Keys tab, and Apps/Abilities + connected app tool picker.
export const abilitiesEnvScript: string = `  function actauthContentEl() {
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

    // The Only when builder: a row per condition (argument, comparison,
    // value). Values are typed as written: 500 is a number, true a yes/no,
    // and for "is one of", a comma-separated list.
    var WHEN_OPS = [['eq', 'is'], ['ne', 'is not'], ['gt', '>'], ['gte', String.fromCharCode(8805)], ['lt', '<'], ['lte', String.fromCharCode(8804)], ['in', 'is one of'], ['contains', 'contains']];
    function addWhenRow() {
      var rows = content.querySelector('#ruleWhenRows');
      var row = document.createElement('div');
      row.className = 'rule-when-row';
      row.innerHTML = '<input class="rule-when-field" placeholder="amount" aria-label="Argument">' +
        '<select class="rule-when-op" aria-label="Comparison">' + WHEN_OPS.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === 'gt' ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
        '<input class="rule-when-value" placeholder="500" aria-label="Value">' +
        '<button type="button" class="rule-when-remove" aria-label="Remove this condition">' + String.fromCharCode(215) + '</button>';
      rows.appendChild(row);
      row.querySelector('.rule-when-remove').addEventListener('click', function () { row.remove(); syncWhenJoin(); });
      syncWhenJoin();
      row.querySelector('.rule-when-field').focus();
    }
    function syncWhenJoin() {
      content.querySelector('#ruleWhenJoin').hidden = content.querySelectorAll('.rule-when-row').length < 2;
    }
    function typedValue(raw) {
      var t = String(raw).trim();
      if (t === 'true' || t === 'false') return t === 'true';
      if (t !== '' && !isNaN(Number(t))) return Number(t);
      return t;
    }
    // The rule's when, or undefined; throws with what's missing.
    function whenFromForm() {
      var rows = Array.prototype.slice.call(content.querySelectorAll('.rule-when-row'));
      var conditions = rows.map(function (row) {
        var field = row.querySelector('.rule-when-field').value.trim();
        var op = row.querySelector('.rule-when-op').value;
        var raw = row.querySelector('.rule-when-value').value;
        if (!field) throw new Error('Each condition needs the argument it checks (e.g. amount).');
        if (!String(raw).trim()) throw new Error('Each condition needs a value to compare with.');
        var value = op === 'in' ? String(raw).split(',').map(typedValue) : typedValue(raw);
        return { field: field, op: op, value: value };
      });
      if (!conditions.length) return undefined;
      if (conditions.length === 1) return conditions[0];
      var join = content.querySelector('#ruleWhenJoin').value;
      var out = {};
      out[join] = conditions;
      return out;
    }
    content.querySelector('#ruleWhenAdd').addEventListener('click', addWhenRow);

    function resetRuleForm() {
      var form = content.querySelector('#ruleForm');
      form.reset();
      content.querySelector('#ruleWhenRows').innerHTML = '';
      syncWhenJoin();
      content.querySelector('#ruleNameInput').disabled = false;
      content.querySelector('#ruleFormHeading').textContent = 'Add a rule';
      content.querySelector('#ruleSubmitBtn').textContent = 'Add';
      content.querySelector('#ruleCancelBtn').style.display = 'none';
      content.querySelector('#ruleFormError').textContent = '';
    }

    content.querySelector('#ruleCancelBtn').addEventListener('click', resetRuleForm);

    // A tool's other rule, from the list under its note: Remove, then
    // Remove? to confirm.
    // Wired once: the list re-renders inside the same element.
    if (perm.dataset.removeWired !== name) perm.dataset.removeWired = name, perm.addEventListener('click', function (ev) {
      var btn = ev.target.closest('.pm-rule-remove');
      if (!btn) return;
      if (btn.dataset.armed !== '1') {
        btn.dataset.armed = '1';
        btn.textContent = 'Remove?';
        return;
      }
      btn.disabled = true;
      fetch('/agents/' + encodeURIComponent(name) + '/actauth/rules/' + encodeURIComponent(btn.dataset.rule), { method: 'DELETE' })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (result) {
          if (!result.ok) throw new Error(result.body.error || 'request failed');
          applyActauthConfig(name, result.body);
          refreshOverviewPanel(name);
        })
        .catch(function (err) {
          btn.disabled = false;
          btn.textContent = 'Remove';
          btn.dataset.armed = '';
          var e = content.querySelector('#rulesError');
          if (e) e.textContent = err.message;
        });
    });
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
      var when;
      try { when = whenFromForm(); } catch (e) { errorEl.textContent = e.message; return; }
      var submitBtn = content.querySelector('#ruleSubmitBtn');
      submitBtn.disabled = true;
      var rule = { name: data.get('name'), scope: scope, tool: tool, decision: decision };
      if (when) rule.when = when;

      var request = fetch('/agents/' + encodeURIComponent(name) + '/actauth/rules', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(rule),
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
  function isHttpToolEnvVar(v) {
    return (v.abilityNames || []).some(function (n) { return String(n).indexOf('HTTP tool: ') === 0; });
  }

  function isMissingRequiredEnv(v, packKeys) {
    if (v.set) return false;
    if (v.slot === 'agent' && v.scope === 'agent') {
      return !(v.abilityNames || []).every(function (n) { return packKeys[n]; });
    }
    return v.slot === 'shared' && isHttpToolEnvVar(v);
  }

  function renderEnvSlotCell(v) {
    var status = !v.set
      ? ((v.slot === 'agent' && v.scope === 'agent') || (v.slot === 'shared' && isHttpToolEnvVar(v))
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
    var summaryHtml = '<p class="muted pm-intro">Keys and settings the agent' + String.fromCharCode(8217) + 's abilities and Custom HTTP tools read, like an API key. A secret is never shown again once saved. A project-wide value is shared by every agent (the project <code>.env</code>); one set for this agent wins over it (<code>agents/&lt;name&gt;/.env</code>).</p>';
    if (!vars.length) return summaryHtml + '<div class="ab-empty">Nothing to set. Keys needed by this agent' + String.fromCharCode(8217) + 's installed abilities or Custom HTTP tools (<code>{{ENV_VAR}}</code>) show up here automatically.</div>';
    var packKeys = packNamesOf();
    var missing = vars.filter(function (v) { return isMissingRequiredEnv(v, packKeys); }).length;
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

    // A ready-made agent's keys live with its settings (Overview, Features
    // and settings): here, one line pointing there.
    var packs = packNamesOf();
    var pointers = abilityNames.filter(function (n) { return packs[n]; }).map(function (n) {
      var count = {};
      byAbility[n].forEach(function (v) { count[v.name] = true; });
      var k = Object.keys(count).length;
      return '<p class="hint ev-pack-pointer">' + escapeHtml(packs[n]) + String.fromCharCode(8217) + 's ' + (k === 1 ? 'key is' : k + ' keys are') + ' in <a href="?agent=' + encodeURIComponent(currentName) + '&tab=overview&keys=1" class="ev-pack-link">Features and settings on its Overview ' + String.fromCharCode(8594) + '</a></p>';
    }).join('');
    return summaryHtml + pointers + abilityNames.filter(function (n) { return !packs[n]; }).map(function (abilityName) {
      return renderEnvAbilityCard(abilityName, byAbility[abilityName]);
    }).join('');
  }
  // This agent's ready-made agents (packs): name -> what to call it.
  function packNamesOf() {
    var out = {};
    if (rolePacksFor === currentName) rolePacks.forEach(function (p) { out[p.name] = p.role || abName(p.name); });
    Object.keys(installedAbilities).forEach(function (n) { if (installedAbilities[n].pack && !out[n]) out[n] = installedAbilities[n].role || abName(n); });
    return out;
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
    var badge = detail.querySelector('#setupKeysBadge');
    var det = detail.querySelector('#setup-keys');
    var packKeys = packNamesOf();
    var missing = (vars || []).filter(function (v) { return isMissingRequiredEnv(v, packKeys); }).length;
    var uniqueNames = {};
    (vars || []).forEach(function (v) { uniqueNames[v.name] = true; });
    var totalVars = Object.keys(uniqueNames).length;
    if (badge) {
      if (missing > 0) {
        badge.className = 'le-pill warn';
        badge.textContent = missing + ' missing';
      } else if (totalVars > 0) {
        badge.className = 'le-pill good';
        badge.textContent = totalVars + ' configured';
      } else {
        badge.className = 'le-pill neutral';
        badge.textContent = 'None needed';
      }
    }
    if (det && missing > 0) det.open = true;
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
    return '<div class="le-grid le-tile-grid ab-cards">' + cards.join('') + (cards.length % 2 ? '<div class="ab-card ab-filler" aria-hidden="true"></div>' : '') + '</div>';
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
    // Update when not known to be up to date (unknown: null).
    var actionHtml = a.upToDate === true ? '' : '<button type="button" class="ability-upgrade-btn" data-name="' + escapeHtml(a.name) + '">Update</button>';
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
    var isPack = a.kind === 'pack';
    var guards = (a.hooks || []).length;
    var on = isPack && a.pack ? (a.pack.enabledFeatures || []).length : 0;
    var chips = '<span class="sched-chip strong">' + tools.length + (tools.length === 1 ? ' tool' : ' tools') + '</span>' +
      (isPack ? '<span class="sched-chip pack-chip">Pack</span>' + (a.pack && a.pack.sandbox ? SANDBOX_CHIP : '') + '<span class="sched-chip">' + on + (on === 1 ? ' feature on' : ' features on') + '</span>' : '') +
      (guards ? '<span class="sched-chip" title="Checks that run before or after its tools">' + guards + (guards === 1 ? ' guard' : ' guards') + '</span>' : '') +
      (a.origin ? '<span class="sched-chip" title="' + escapeHtml(a.origin.label || '') + '">' + (isApp ? 'App' : a.origin.kind === 'private' ? 'Private' : a.origin.kind === 'official' ? 'Official' : 'Public') + '</span>' : '') +
      (a.upToDate === false ? '<span class="sched-chip warn">Update available</span>' : '');
    var configureHtml = isPack
      ? '<button type="button" class="ability-pack-configure-btn" data-name="' + escapeHtml(a.name) + '" data-spec="' + escapeHtml(spec) + '">Configure</button>'
      : isApp
        ? '<button type="button" class="app-pick-open" data-ability="' + escapeHtml(a.name) + '" data-title="' + escapeHtml(abName(a.name)) + '">Choose tools</button>'
        : (a.tools && a.tools.length)
          ? '<button type="button" class="ability-choose-tools-btn" data-name="' + escapeHtml(a.name) + '" data-title="' + escapeHtml(abName(a.name)) + '">Choose tools</button>'
          : '';
    // Every card here is on this agent, so none is highlighted; Add more
    // highlights the ones already added.
    return abCard(isApp ? AB_ICON_APP : AB_ICON_ABILITY, abName(a.name), a.version ? 'v' + escapeHtml(a.version) : '',
      tools.length ? escapeHtml(tools.join(', ')) : '', chips,
      detailsHtml + configureHtml + actionHtml + '<button type="button" class="delete-btn ability-uninstall-btn" data-name="' + escapeHtml(a.name) + '">Remove</button>');
  }

  // A sandbox Pack: a local store or test mode, never real money or messages.
  // An agent in its sandbox now (its setting says so).
  var SANDBOX_NOW_CHIP = '<span class="sched-chip warn" title="It works on sandbox data (sample orders, a test store): nothing real is read or changed until its settings switch to the real thing">Sandbox mode</span>';
  var SANDBOX_CHIP = '<span class="sched-chip warn" title="Starts on a sandbox store: no real money moves until its settings connect a real store">Sandbox</span>';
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
      (pkg.kind === 'pack' || pkg.pack === true ? '<span class="sched-chip pack-chip">Pack</span>' : '') + (pkg.sandbox ? SANDBOX_CHIP : '') + (installed ? ADDED_CHIP : ''),
      '<button type="button" class="ability-details-btn" data-spec="' + escapeHtml(detailsSpec) + '">Details</button>' + actionHtml);
    return installed ? card.replace('<div class="ab-card"', '<div class="ab-card is-added"') : card;
  }

  function renderAbilitiesConfigHtml(data) {
    // The ready-made agent it was hired from is its Role, on Overview.
    var installed = (data.abilities || []).filter(function (a) { return a.kind !== 'pack'; });
    var installedApps = installed.filter(function (a) { return a.origin && a.origin.kind === 'app'; });
    var installedPkgs = installed.filter(function (a) { return !(a.origin && a.origin.kind === 'app'); });
    var cfg = currentCfg || {};
    var httpList = (cfg.tools || []).filter(function (t) { return t.toolType === 'http'; });
    var codeList = (cfg.tools || []).filter(function (t) { return t.toolType === 'code'; });
    var subList = cfg.agentAsTools || [];
    var pane = function (id, label) {
      return '<button type="button" role="tab" data-ab-pane="' + id + '" aria-selected="' + (abilitiesPane === id) + '">' + label + '</button>';
    };
    return '<p id="abilityUpgradeStatus" class="' + (abilityNotice && abilityNotice.bad ? 'error' : 'hint') + '">' + (abilityNotice ? escapeHtml(abilityNotice.text) : '') + '</p>' +
      '<p id="abilityInstallStatus" class="hint"></p>' +
      '<div class="ab-add-head"><h3>Add &amp; manage tools</h3><div class="le-seg" role="tablist" aria-label="Tool sources">' +
        pane('apps', 'MCP') +
        pane('abilities', 'Abilities') +
        pane('http', 'HTTP') +
        pane('code', 'Code') +
        pane('gateway', 'Gateway') +
        pane('subagents', 'Subagents') +
      '</div></div>' +
      // 1) MCP tools
      '<div class="ab-pane" data-pane="apps"' + (abilitiesPane === 'apps' ? '' : ' hidden') + '>' +
        (installedApps.length ? '<h4 class="setup-ab-subhead">Connected MCP apps on this agent (' + installedApps.length + ')</h4>' + abGrid(installedApps.map(renderInstalledAbilityRow)) : '') +
        '<p class="hint ab-pane-hint">Workspace MCP apps. Attach one and pick which tools this agent gets. <a href="/config?section=apps">Connect another app ' + String.fromCharCode(8594) + '</a></p>' +
        '<div id="agentApps"><p class="hint">Loading&hellip;</p></div></div>' +
      // 2) Ability tools (Official + Private)
      '<div class="ab-pane" data-pane="abilities"' + (abilitiesPane === 'abilities' ? '' : ' hidden') + '>' +
        (installedPkgs.length ? '<h4 class="setup-ab-subhead">Installed ability packages (' + installedPkgs.length + ')</h4>' + abGrid(installedPkgs.map(renderInstalledAbilityRow)) : '') +
        '<p class="hint ab-pane-hint">Reusable ability packages (tools + default permissions + guides). Search official packages or add private workspace abilities below.</p>' +
        '<form id="abilitySearchForm" class="ab-search"><label class="le-search"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input type="search" name="q" placeholder="Search official abilities, e.g. gmail" aria-label="Search official abilities"></label><button type="submit">Search</button></form>' +
        '<div id="abilitySearchResults"></div>' +
        '<h4 class="setup-ab-subhead">Private workspace abilities <a href="/config?section=abilities#private-abilities" class="hint" style="font-weight:500">Install more ' + String.fromCharCode(8594) + '</a></h4>' +
        '<div id="abilityPrivateResults"><p class="hint">Loading&hellip;</p></div></div>' +
      // 3) Custom HTTP tools
      '<div class="ab-pane" data-pane="http"' + (abilitiesPane === 'http' ? '' : ' hidden') + '>' +
        '<div class="setup-custom-card"><div><strong>Custom HTTP API tool</strong><p class="hint">Call any REST endpoint with typed fields, headers, and <code>{{ENV_VAR}}</code> secrets. Saved in <code>agents/' + escapeHtml(currentName || '') + '/tools/</code>.</p></div>' +
          '<button type="button" class="primary open-http-tool-form">+ Create HTTP tool</button></div>' +
        (httpList.length ? '<h4 class="setup-ab-subhead">HTTP tools on this agent (' + httpList.length + ')</h4>' + renderUnifiedToolsTable(httpList, 'all') : '') +
      '</div>' +
      // 4) Custom TypeScript Code tools
      '<div class="ab-pane" data-pane="code"' + (abilitiesPane === 'code' ? '' : ' hidden') + '>' +
        '<div class="setup-custom-card"><div><strong>Custom TypeScript code tool</strong><p class="hint">Write a <code>ToolDefinition</code> in <code>agents/' + escapeHtml(currentName || '') + '/tools/&lt;name&gt;.ts</code>, compiled and attached live with full <code>actauth.yml</code> governance.</p></div>' +
          '<button type="button" class="primary open-code-tool-form">+ Write TypeScript code tool</button></div>' +
        (codeList.length ? '<h4 class="setup-ab-subhead">Code tools on this agent (' + codeList.length + ')</h4>' + renderUnifiedToolsTable(codeList, 'all') : '') +
      '</div>' +
      // 5) Gateway tools (Composio / gateway-tools.yml)
      '<div class="ab-pane" data-pane="gateway"' + (abilitiesPane === 'gateway' ? '' : ' hidden') + '>' +
        '<div id="gatewayStatusCard" class="gw-status-card"><p class="hint" style="margin:0">Checking gateway connection&hellip;</p></div>' +
        '<div class="setup-ab-subhead"><span>Registered gateway tools on this agent</span><button type="button" id="gatewayToolsRefreshBtn" class="hint-btn">Refresh</button></div>' +
        '<div id="gatewayToolsSection"><div id="gatewayToolsContent"><p class="hint">Loading&hellip;</p></div></div>' +
      '</div>' +
      // 6) Subagents (Agent as tool)
      '<div class="ab-pane" data-pane="subagents"' + (abilitiesPane === 'subagents' ? '' : ' hidden') + '>' +
        '<div class="setup-custom-card"><div><strong>Subagents (Agent as tool)</strong>' +
          '<p class="hint">Delegate specialized work to child agents wrapped as tools via <code>agentAsTool</code>. Drop a child agent at <code>agents/' + escapeHtml(currentName || '') + '/subagents/&lt;child&gt;/index.ts</code> and it auto-loads here with its own prompt, skills, tools, and guardrails.</p>' +
        '</div></div>' +
        '<h4 class="setup-ab-subhead">Subagents on this agent (' + subList.length + ')</h4>' +
        (subList.length ? renderTools(subList) : '<p class="hint">No subagents yet for this agent.</p>') +
      '</div>';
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
          message = 'Updated ' + escapeHtml(abilityName) + ' (' + updated.length + (updated.length === 1 ? ' file' : ' files') + ' changed). It takes effect once the server reloads, in a few seconds; on a server of your own without automatic restarts, restart it.';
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
        // Connected apps are listed under Apps; ready-made agents are hired.
        var abilities = (d.abilities || []).filter(function (a) { return !a.app && a.kind !== 'pack' && !a.pack; });
        if (!abilities.length) {
          el.innerHTML = '<div class="ab-empty">No private abilities yet. <a href="/config?section=abilities#private-abilities">Install one for the workspace</a>, then add it here.</div>';
          return;
        }
        el.innerHTML = abGrid(abilities.map(function (a) { return renderAbilitySearchResultRow(a, installedNames, a.spec); }));
        var installBtns = el.querySelectorAll('.ability-install-btn');
        for (var i = 0; i < installBtns.length; i++) {
          installBtns[i].addEventListener('click', function (ev) {
            addAbility(name, ev.currentTarget.dataset.spec, content.querySelector('#abilityInstallStatus'), ev.currentTarget);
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
        // Ready-made agents are hired (Agents, Hire an agent), not added.
        var results = (result.body.results || []).filter(function (pkg) { return pkg.kind !== 'pack' && pkg.pack !== true; });
        resultsEl.innerHTML = results.length
          ? abGrid(results.map(function (pkg) { return renderAbilitySearchResultRow(pkg, installedNames); }))
          : '<div class="ab-empty">No official abilities found.</div>';
        var installBtns = resultsEl.querySelectorAll('.ability-install-btn');
        for (var i = 0; i < installBtns.length; i++) {
          installBtns[i].addEventListener('click', function (ev2) {
            var btn = ev2.currentTarget;
            addAbility(name, btn.dataset.spec, content.querySelector('#abilityInstallStatus'), btn);
          });
        }
      })
      .catch(function (err) {
        resultsEl.innerHTML = '<p class="error">' + escapeHtml(err.message) + '</p>';
      });
  }

  // Upgrade, Install deps, Configure and Remove on the cards in root:
  // the Apps & Tools list, or the Overview's Role section.
  function wireAbilityButtons(name, root, statusEl) {
    root.querySelectorAll('.ability-upgrade-btn').forEach(function (btn) {
      btn.addEventListener('click', function () { upgradeAbility(name, btn.dataset.name, statusEl, btn); });
    });
    root.querySelectorAll('.ability-install-deps-btn').forEach(function (btn) {
      btn.addEventListener('click', function () { installAbilityDeps(name, btn.dataset.name, statusEl, btn); });
    });
    root.querySelectorAll('.role-app-add').forEach(function (btn) {
      btn.addEventListener('click', function () { addRoleApps(name, btn.dataset.name, statusEl, btn); });
    });
    root.querySelectorAll('.ability-pack-configure-btn').forEach(function (btn) {
      btn.addEventListener('click', function () { configurePack(name, btn.dataset.name, btn.dataset.spec, btn); });
    });
    root.querySelectorAll('.ability-choose-tools-btn').forEach(function (btn) {
      btn.addEventListener('click', function () { openAbilityToolsDialog(name, btn.dataset.name, btn.dataset.title || abName(btn.dataset.name)); });
    });
    root.querySelectorAll('.ability-uninstall-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var abilityName = btn.dataset.name;
        var what = btn.dataset.role
          ? 'Remove the role ' + btn.dataset.role + ' from this agent? Its tools, workflows, skills and permission rules here are deleted; the agent itself stays.'
          : 'Remove ' + abilityName + ' from this agent? This deletes its tool and skill files and permission rules here.';
        if (!confirm(what)) return;
        uninstallAbility(name, abilityName, statusEl, btn, false);
      });
    });
  }

  // ---- Role: the ready-made agent it was hired from (Overview) ----
  // Drawn from the agent's config at once, then again once its packages
  // are read (whether an update is out). A pack added to the agent before
  // that option went away shows as "Added from", after its role.
  var rolePacksFor = null;
  var rolePacks = [];
  function setRolePacks(name, packs) {
    var byName = {};
    rolePacks.forEach(function (p) { byName[p.name] = p; });
    rolePacks = packs.map(function (p) {
      var was = rolePacksFor === name ? byName[p.name] || {} : {};
      var pk = p.pack || {};
      return {
        name: p.name,
        version: p.version || was.version,
        spec: p.spec || was.spec || p.name,
        role: p.role || was.role,
        // In its sandbox now: the server reads the agent's own setting.
        sandbox: p.sandboxNow !== undefined ? p.sandboxNow === true : p.sandbox === true || pk.sandbox === true,
        on: (p.enabledFeatures || pk.enabledFeatures || []).length,
        total: p.featureCount !== undefined ? p.featureCount : was.total,
        upToDate: p.upToDate !== undefined ? p.upToDate : was.upToDate,
        deps: p.missingDependencies || was.deps || [],
        enabledFeatures: p.enabledFeatures || pk.enabledFeatures || [],
        config: p.config || pk.config || {},
        // The apps its features use, and whether this agent has them.
        apps: p.apps || was.apps || [],
        featureTitles: p.featureTitles || was.featureTitles || [],
      };
    });
    rolePacksFor = name;
    loadRoleKeys(name);
    // Configure reads the features and settings on from here.
    rolePacks.forEach(function (p) {
      if (!installedAbilities[p.name]) installedAbilities[p.name] = { name: p.name, pack: { enabledFeatures: p.enabledFeatures, config: p.config, sandbox: p.sandbox } };
    });
    renderRoleSection(name);
  }
  // Keys its packs read that aren't set (this agent's own, or shared),
  // for a chip on the Role that opens Features and settings.
  function loadRoleKeys(name) {
    fetch('/agents/' + encodeURIComponent(name) + '/env', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (vars) {
        if (rolePacksFor !== name) return;
        rolePacks.forEach(function (p) {
          var setBy = {};
          (vars || []).forEach(function (v) {
            if ((v.abilityNames || []).indexOf(p.name) === -1) return;
            setBy[v.name] = setBy[v.name] || v.set;
          });
          p.keysMissing = Object.keys(setBy).filter(function (k) { return !setBy[k]; }).length;
        });
        // Only the chips change: an open panel stays open.
        detail.querySelectorAll('#ovRole .ov-role-keyslot').forEach(function (slot) {
          var p = rolePacks.filter(function (x) { return x.name === slot.dataset.pack; })[0];
          slot.innerHTML = keysChipHtml(p && !p.sandbox && p.keysMissing);
        });
        // From Hire an agent's "Set its keys": open Features and settings once.
        var params = new URLSearchParams(location.search);
        if (params.get('keys') === '1') {
          params.delete('keys');
          history.replaceState(null, '', location.pathname + '?' + params.toString());
          var first = detail.querySelector('#ovRole .ov-role-actions .ability-pack-configure-btn');
          if (first && !detail.querySelector('#ovRole .pack-cfg')) first.click();
        }
      })
      .catch(function () {});
  }
  function keysChipHtml(n) {
    return n ? '<button type="button" class="sched-chip warn ov-role-keys" title="Set them in Features and settings">' + (n === 1 ? '1 key not set' : n + ' keys not set') + '</button>' : '';
  }
  // The features chip's hover: each feature, on or off.
  function featuresTip(p) {
    var on = (p.featureTitles || []).filter(function (f) { return f.on; }).map(function (f) { return f.title; });
    var off = (p.featureTitles || []).filter(function (f) { return !f.on; }).map(function (f) { return f.title; });
    var tip = (on.length ? 'On: ' + on.join(', ') : 'None on') + (off.length ? '. Off: ' + off.join(', ') : '');
    return tip + '.';
  }
  // An app a feature uses that this agent doesn't have: Connect it on the
  // Apps page first, or Add it here once connected.
  function roleAppsHtml(p) {
    return (p.apps || []).filter(function (a) { return a.state !== 'on-agent' && a.state !== 'added'; }).map(function (a) {
      var needs = escapeHtml(a.features.join(', ')) + ' needs ' + escapeHtml(a.title) + ': ';
      var action = a.state === 'connect' || a.state === 'reconnect'
        ? '<a href="/config?section=apps&view=apps&connect=' + encodeURIComponent(a.id) + '">' + (a.state === 'reconnect' ? 'Reconnect ' : 'Connect ') + escapeHtml(a.title) + ' ' + String.fromCharCode(8594) + '</a>'
        : '<button type="button" class="role-app-add" data-name="' + escapeHtml(p.name) + '">Add ' + escapeHtml(a.title) + '</button>';
      return '<span class="ov-role-app">' + needs + action + '</span>';
    }).join('');
  }
  function addRoleApps(name, packName, statusEl, btn) {
    btn.disabled = true;
    statusEl.className = 'hint';
    statusEl.textContent = 'Adding' + String.fromCharCode(8230);
    fetch('/agents/' + encodeURIComponent(name) + '/abilities/' + encodeURIComponent(packName) + '/pack/apps', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (result) {
        if (!result.ok) throw new Error(result.body.error || 'request failed');
        var failed = (result.body.apps || []).filter(function (a) { return a.state === 'failed'; });
        statusEl.className = failed.length ? 'error' : 'hint';
        statusEl.textContent = failed.length
          ? failed.map(function (a) { return a.title + ' couldn' + String.fromCharCode(8217) + 't be added: ' + a.error; }).join(' ')
          : (result.body.apps || []).filter(function (a) { return a.state === 'added'; }).map(function (a) { return a.title + ' is added (reads allowed, changes ask you first).'; }).join(' ');
        loadAbilitiesTab(name);
      })
      .catch(function (err) {
        statusEl.className = 'error';
        statusEl.textContent = 'Could not add it: ' + err.message;
        btn.disabled = false;
      });
  }
  function renderRoleSection(name) {
    var el = detail.querySelector('#ovRole');
    if (!el || rolePacksFor !== name) return;
    if (!rolePacks.length) { el.innerHTML = ''; el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = rolePacks.map(function (p, i) {
      var title = p.role || abName(p.name);
      var features = p.total !== undefined ? p.on + ' of ' + p.total + ' features on' : p.on + (p.on === 1 ? ' feature on' : ' features on');
      var spec = p.spec;
      if (!/^(git[+:]|github:|https?:|file:|[.]|[/])/.test(spec) && spec.lastIndexOf('@') <= 0 && p.version) spec += '@' + p.version;
      return '<div class="ov-role" data-details-host>' +
        // Where it was hired from is what says what it is: the role's name
        // would repeat the agent's own.
        '<div class="ov-role-main">' + (i === 0 ? '' : '<span class="ov-role-k">Added from</span>') +
          '<strong class="ov-role-title" title="' + escapeHtml(title) + '">' + (i === 0 ? 'Hired from ' : '') + '<code>' + escapeHtml(p.name) + '</code>' + (p.version ? ' <span class="ov-role-ver">v' + escapeHtml(p.version) + '</span>' : '') + '</strong>' +

          '<span class="ov-role-chips"><span class="sched-chip ov-role-feats" title="' + escapeHtml(featuresTip(p)) + '">' + escapeHtml(features) + '</span><span class="ov-role-keyslot" data-pack="' + escapeHtml(p.name) + '">' + keysChipHtml(!p.sandbox && p.keysMissing) + '</span>' + (p.sandbox ? SANDBOX_NOW_CHIP : '') + (p.upToDate === false ? '<span class="sched-chip warn">Update available</span>' : '') + '</span>' +
          roleAppsHtml(p) + '</div>' +
        '<div class="ov-role-actions">' +
          '<button type="button" class="ability-pack-configure-btn" data-name="' + escapeHtml(p.name) + '" data-spec="' + escapeHtml(spec) + '">Features and settings</button>' +
          '<button type="button" class="ability-details-btn" data-spec="' + escapeHtml(spec) + '" data-agent="' + escapeHtml(name) + '">Details</button>' +
          (p.upToDate !== true ? '<button type="button" class="ability-upgrade-btn" data-name="' + escapeHtml(p.name) + '">Update</button>' : '') +
          (p.deps.length ? '<button type="button" class="ability-install-deps-btn" data-name="' + escapeHtml(p.name) + '">Install deps</button>' : '') +
          '<button type="button" class="delete-btn ability-uninstall-btn" data-name="' + escapeHtml(p.name) + '" data-role="' + escapeHtml(title) + '">Remove</button>' +
        '</div></div>';
    }).join('') + '<p class="hint ov-role-status" id="roleStatus"></p>';
    if (!el.dataset.detailsWired) {
      el.dataset.detailsWired = '1';
      el.addEventListener('click', function (ev) {
        // The keys chip (redrawn on its own) opens Features and settings.
        var keys = ev.target.closest && ev.target.closest('.ov-role-keys');
        if (keys) {
          var open = keys.closest('.ov-role').querySelector('.ov-role-actions .ability-pack-configure-btn');
          if (open && !keys.closest('.ov-role').querySelector('.pack-cfg')) open.click();
          return;
        }
        var btn = ev.target.closest && ev.target.closest('.ability-details-btn');
        if (btn) { closePackSettings(btn.closest('[data-details-host]')); leShell.toggleAbilityDetails(btn); }
      });
    }
    wireAbilityButtons(name, el, el.querySelector('#roleStatus'));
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
        if (btn) { closePackSettings(btn.closest('[data-details-host]')); leShell.toggleAbilityDetails(btn); }
      });
    }

    wireAbilityButtons(name, content, content.querySelector('#abilityUpgradeStatus'));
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

  // ---- Packs: its features and settings, before adding or after ----
  // A Pack is an ability with features to switch on or off and settings
  // (a refund limit, a store name). Add on one, or Configure on one already
  // on this agent, opens this panel in its card: each feature with what it
  // brings, and the settings of the features that are on.

  var installedAbilities = {};
  // A message for the status line, kept across the redraw that follows a
  // change (the tab is drawn again from scratch).
  var abilityNotice = null;

  function packBase(path) {
    var parts = String(path).split('/');
    return parts[parts.length - 1].replace(/[.]ts$/, '');
  }
  function plural(n, one) { return n + ' ' + one + (n === 1 ? '' : 's'); }

  // The settings shown: the Pack's own, then each feature's that is on.
  function packFieldsFor(pack, features) {
    var fields = (pack.configFields || []).slice();
    (pack.features || []).forEach(function (f) {
      if (features.indexOf(f.id) === -1) return;
      (f.configFields || []).forEach(function (c) {
        if (!fields.some(function (x) { return x.key === c.key; })) fields.push(c);
      });
    });
    return fields;
  }

  function packFieldHtml(c, value, disabled) {
    var key = escapeHtml(c.key);
    var hint = c.description ? '<p class="pp-hint">' + escapeHtml(c.description) + '</p>' : '';
    if (c.type === 'boolean') {
      return '<div class="pp-field"><label class="pp-check"><input type="checkbox" class="pack-config pp-switch" data-key="' + key + '" data-type="boolean"' + (value === true || value === 'true' ? ' checked' : '') + disabled + '><span>' + escapeHtml(c.label) + '</span></label>' + hint + '</div>';
    }
    var control;
    if (c.type === 'select') {
      control = '<select class="pack-config" data-key="' + key + '" data-type="select"' + disabled + '>' + (c.options || []).map(function (o) {
        return '<option value="' + escapeHtml(o) + '"' + (String(value) === o ? ' selected' : '') + '>' + escapeHtml(o) + '</option>';
      }).join('') + '</select>';
    } else {
      var number = c.type === 'number';
      control = '<input type="' + (number ? 'number' : 'text') + '" class="pack-config" data-key="' + key + '" data-type="' + (number ? 'number' : 'string') + '"' +
        (number ? ' step="any"' + (typeof c.min === 'number' ? ' min="' + c.min + '"' : '') + (typeof c.max === 'number' ? ' max="' + c.max + '"' : '') : '') +
        ' value="' + escapeHtml(value === undefined || value === null ? '' : String(value)) + '"' + (c.required ? ' required' : '') + disabled + '>';
    }
    return '<label class="pp-field"><span class="pp-label">' + escapeHtml(c.label) + (c.required ? ' <span class="pp-req">(required)</span>' : '') + '</span>' + control + hint + '</label>';
  }

  // What a feature adds, as tags: its workflows by name, then counts.
  function packAddsHtml(f) {
    var tags = (f.workflows || []).map(function (t) { return '<span class="pp-tag">Workflow <b>' + escapeHtml(t.title) + '</b></span>'; });
    var tool = function (n, one, list) { return n ? '<span class="pp-tag" title="' + escapeHtml(list.map(packBase).join(', ')) + '">' + plural(n, one) + '</span>' : ''; };
    tags.push(tool((f.tools || []).length, 'tool', f.tools || []));
    tags.push(tool((f.hooks || []).length, 'guard', f.hooks || []));
    tags.push(tool((f.skills || []).length, 'guide', f.skills || []));
    var html = tags.join('');
    return html ? '<span class="pp-adds">' + html + '</span>' : '';
  }
  // An app a feature uses: on the agent, added on Save, or to connect.
  function packAppHtml(id, s) {
    var a = (s.apps || []).filter(function (x) { return x.id === id; })[0] || { id: id, title: id, state: 'connect' };
    if (a.state === 'on-agent' || a.state === 'added') return '<span class="pp-app">Uses <b>' + escapeHtml(a.title) + '</b>, on this agent</span>';
    if (a.state === 'missing') return '<span class="pp-app">Uses <b>' + escapeHtml(a.title) + '</b>: connected, added to this agent when it' + String.fromCharCode(8217) + 's on</span>';
    return '<span class="pp-app needs">Needs <b>' + escapeHtml(a.title) + '</b>: <a href="/config?section=apps&view=apps&connect=' + encodeURIComponent(a.id) + '" target="_blank" rel="noopener">' + (a.state === 'reconnect' ? 'Reconnect ' : 'Connect ') + escapeHtml(a.title) + ' ' + String.fromCharCode(8594) + '</a></span>';
  }
  // In its sandbox with these settings: its sandbox setting at its value.
  function packInSandbox(p, s) {
    var sb = p.sandboxSetting;
    // An older pack that only says sandbox: true: by what the agent says.
    if (!sb) return p.sandbox ? { on: s.sandboxNow !== false, label: '', legacy: true } : null;
    var field = (p.configFields || []).filter(function (c) { return c.key === sb.key; })[0];
    var value = s.config[sb.key] !== undefined ? s.config[sb.key] : field && field.default;
    return { on: String(value === undefined ? '' : value) === sb.value, label: field ? field.label : sb.key };
  }

  function packPanelHtml(s) {
    var p = s.pack;
    var disabled = s.busy ? ' disabled' : '';
    var features = (p.features || []).map(function (f) {
      var on = s.features.indexOf(f.id) !== -1;
      return '<label class="pp-feat' + (on ? ' is-on' : '') + '"><span class="pp-feat-main">' +
          '<span class="pp-feat-title">' + escapeHtml(f.title) + '</span>' +
          (f.description ? '<span class="pp-feat-desc">' + escapeHtml(f.description) + '</span>' : '') +
          packAddsHtml(f) + (f.apps || []).map(function (id) { return packAppHtml(id, s); }).join('') +
        '</span><input type="checkbox" class="pack-feature-check pp-switch" value="' + escapeHtml(f.id) + '"' + (on ? ' checked' : '') + disabled + ' aria-label="' + escapeHtml(f.title) + '"></label>';
    }).join('');
    var value = function (c) { return s.config[c.key] !== undefined ? s.config[c.key] : c.default; };
    // General settings, then each feature's that's on.
    var groups = [];
    if ((p.configFields || []).length) groups.push({ title: 'General', fields: p.configFields });
    (p.features || []).forEach(function (f) {
      if (s.features.indexOf(f.id) === -1 || !(f.configFields || []).length) return;
      groups.push({ title: f.title, fields: f.configFields });
    });
    var sandbox = packInSandbox(p, s);
    var callout = sandbox
      ? (sandbox.on
          ? '<div class="pp-callout"><span><b>Sandbox mode.</b> It works on sample data: nothing real is read or changed, and it needs no keys yet. ' + (sandbox.legacy ? 'It goes live once its settings connect your real service.' : 'To go live, change <b>' + escapeHtml(sandbox.label) + '</b>.') + '</span></div>'
          : '<div class="pp-callout live"><span><b>Live.</b> It works on your real data, with the keys below.</span></div>')
      : '';
    var settings = groups.map(function (g) {
      return '<div class="pp-group"><p class="pp-group-h">' + escapeHtml(g.title) + '</p><div class="pp-fields">' +
        g.fields.map(function (c) { return packFieldHtml(c, value(c), disabled); }).join('') + '</div></div>';
    }).join('');
    var onCount = s.features.length + ' of ' + (p.features || []).length + ' on';
    var label = s.mode === 'add' ? 'Add with ' + plural(s.features.length, 'feature') : 'Save changes';
    return '<div class="pp-body">' +
        '<section class="pp-sec"><div class="pp-sec-h"><h4>What it does</h4><span class="pp-count">' + onCount + '</span></div>' +
          '<p class="pp-sec-sub">Switch on the jobs it should do. Switching one off removes its workflows, tools and rules from this agent.</p>' +
          '<div class="pp-feats">' + features + '</div></section>' +
        (settings ? '<section class="pp-sec"><div class="pp-sec-h"><h4>Settings</h4></div>' +
          '<p class="pp-sec-sub">Your business' + String.fromCharCode(8217) + 's details and limits. They go into its instructions and permission rules.</p>' +
          callout + settings + '</section>' : '') +
        packKeysHtml(s, sandbox && sandbox.on) +
      '</div>' +
      '<div class="pp-foot"><button type="button" class="primary pack-save"' + (s.features.length && !s.busy ? '' : ' disabled') + '>' + (s.busy ? (s.mode === 'add' ? 'Adding' : 'Saving') + String.fromCharCode(8230) : label) + '</button>' +
        '<button type="button" class="pack-cancel"' + disabled + '>Cancel</button>' +
        (s.message ? '<span class="pp-msg ' + (s.messageBad ? 'error' : 'hint') + ' pack-message">' + escapeHtml(s.message) + '</span>' : '') + '</div>';
  }

  // The keys it reads: each with whether it's set and one box to set it
  // (for this agent; for every agent when it's a shared one). Saved as
  // soon as it's set, apart from Save.
  function packKeyHtml(shared, own) {
    var v = own || shared;
    var slot = own ? 'agent' : 'shared';
    var pill = own && own.set
      ? '<span class="pp-pill good">Set</span>'
      : shared && shared.set
        ? '<span class="pp-pill" title="Set for every agent in this workspace">Set for all agents</span>'
        : '<span class="pp-pill warn">Not set</span>';
    var isSet = (own && own.set) || (shared && shared.set);
    var field = v.options
      ? '<select name="value">' + v.options.map(function (o) { return '<option value="' + escapeHtml(o) + '"' + (v.value === o ? ' selected' : '') + '>' + escapeHtml(o) + '</option>'; }).join('') + '</select>'
      : '<input type="' + (v.secret ? 'password' : 'text') + '" name="value" placeholder="' + (isSet ? 'Replace it' : (v.secret ? 'Paste the key' : 'Enter it')) + '" autocomplete="off" required>';
    return '<div class="pp-key"><div><div class="pp-key-name"><code>' + escapeHtml(v.name) + '</code>' + pill + '</div>' +
        (v.description ? '<p class="pp-key-desc">' + escapeHtml(v.description) + '</p>' : '') + '</div>' +
      '<div class="pp-key-side"><form class="env-var-form pp-key-form" data-name="' + escapeHtml(v.name) + '" data-slot="' + slot + '">' + field + '<button type="submit">' + (isSet ? 'Change' : 'Set') + '</button></form>' +
        (own && own.set ? '<button type="button" class="env-var-remove pp-link" data-name="' + escapeHtml(v.name) + '" data-slot="agent">Remove</button>' : '') + '</div></div>';
  }
  function packKeysHtml(s, inSandbox) {
    if (!s.keys || !s.keys.length) return '';
    var names = [];
    var bySlot = {};
    s.keys.forEach(function (v) {
      if (!bySlot[v.name]) { bySlot[v.name] = {}; names.push(v.name); }
      bySlot[v.name][v.slot] = v;
    });
    var missing = names.filter(function (n) {
      var own = bySlot[n].agent, shared = bySlot[n].shared;
      return !(own && own.set) && !(shared && shared.set);
    }).length;
    return '<section class="pp-sec"><div class="pp-sec-h"><h4>Keys</h4><span class="pp-count">' + (missing ? missing + ' not set' : 'All set') + '</span></div>' +
      '<p class="pp-sec-sub">API keys its tools use to reach your services. ' + (inSandbox ? 'In sandbox mode it needs none yet. ' : '') + 'Each is saved when you set it; a secret is never shown again.</p>' +
      '<div class="pp-keys">' + names.map(function (n) { return packKeyHtml(bySlot[n].shared, bySlot[n].agent); }).join('') + '</div></section>';
  }

  function loadPackKeys(name, abilityName, s) {
    return fetch('/agents/' + encodeURIComponent(name) + '/env', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (vars) {
        s.keys = (vars || []).filter(function (v) { return (v.abilityNames || []).indexOf(abilityName) !== -1; });
        if (s.draw) s.draw();
      })
      .catch(function () {});
  }
  // A key set or removed in the panel: saved now, then the panel and the
  // Apps & Tools Keys list read again.
  function wirePackKeys(name, abilityName, s) {
    var after = function () { loadPackKeys(name, abilityName, s); if (envLoadedFor === name) loadEnvTab(name); if (rolePacksFor === name) loadRoleKeys(name); };
    s.panel.addEventListener('submit', function (ev) {
      var form = ev.target.closest && ev.target.closest('.env-var-form');
      if (!form) return;
      ev.preventDefault();
      var btn = form.querySelector('button[type="submit"]');
      if (btn) btn.disabled = true;
      fetch('/agents/' + encodeURIComponent(name) + '/env/' + encodeURIComponent(form.dataset.name) + '?slot=' + encodeURIComponent(form.dataset.slot), {
        method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: new FormData(form).get('value') }),
      })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'request failed'); }); })
        .then(after)
        .catch(function (err) { s.message = 'Could not set ' + form.dataset.name + ': ' + err.message; s.messageBad = true; s.draw(); });
    });
    s.panel.addEventListener('click', function (ev) {
      var btn = ev.target.closest && ev.target.closest('.env-var-remove');
      if (!btn) return;
      if (!confirm('Remove ' + btn.dataset.name + (btn.dataset.slot === 'agent' ? ' for this agent' : ' for every agent') + '? Tools that need it fail until it' + String.fromCharCode(8217) + 's set again.')) return;
      btn.disabled = true;
      fetch('/agents/' + encodeURIComponent(name) + '/env/' + encodeURIComponent(btn.dataset.name) + '?slot=' + encodeURIComponent(btn.dataset.slot), { method: 'DELETE' })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'request failed'); }); })
        .then(after)
        .catch(function (err) { s.message = 'Could not remove ' + btn.dataset.name + ': ' + err.message; s.messageBad = true; s.draw(); });
    });
  }

  // The settings as typed: numbers as numbers, yes/no as true/false, an
  // empty box left out (its default applies). Only the settings shown.
  function packConfigToSend(s) {
    var out = {};
    var bad = '';
    packFieldsFor(s.pack, s.features).forEach(function (c) {
      var raw = s.config[c.key] !== undefined ? s.config[c.key] : c.default;
      if (c.type === 'boolean') { out[c.key] = raw === true || raw === 'true'; return; }
      if (raw === undefined || raw === null || String(raw).trim() === '') {
        if (c.required && !bad) bad = c.label + ' is required.';
        return;
      }
      if (c.type === 'number') {
        var n = Number(raw);
        if (!isFinite(n)) { if (!bad) bad = c.label + ' must be a number.'; return; }
        out[c.key] = n;
        return;
      }
      out[c.key] = String(raw);
    });
    return { config: out, error: bad };
  }

  // Opens the panel in a popup like the Overview's Edit: its header, the
  // features, settings and keys scrolling under it. Esc, the backdrop and
  // the close button cancel. Kept in the card holding btn, so the card
  // knows it's open.
  function openPackPanel(btn, s) {
    // On the page itself: the row it opened from may be redrawn meanwhile.
    var dialog = document.createElement('dialog');
    dialog.className = 'pp-dialog';
    var title = s.mode === 'add' ? 'Add ' + escapeHtml(abName(s.ability)) : escapeHtml(s.title || 'Features and settings');
    dialog.innerHTML = '<div class="pp-wrap"><header class="pp-head"><div><h3>' + title + '</h3>' +
      '<p>' + (s.mode === 'add' ? 'From' : 'Hired from') + ' <code>' + escapeHtml(s.ability) + '</code>' + (s.mode === 'add' ? '' : ': what it does, its settings and its keys') + '</p></div>' +
      '<button type="button" class="pp-close" aria-label="Close">&times;</button></header>' +
      '<div class="pack-cfg"></div></div>';
    document.body.appendChild(dialog);
    var panel = dialog.querySelector('.pack-cfg');
    s.panel = panel;
    s.dialog = dialog;
    dialog.querySelector('.pp-close').addEventListener('click', function () { dialog.close(); });
    dialog.addEventListener('click', function (ev) { if (ev.target === dialog) dialog.close(); });
    dialog.addEventListener('close', function () { closePackPanel(s); });
    dialog.showModal();
    // Redrawn on each change (and when its keys load): keeps the place.
    var draw = function () {
      var old = panel.querySelector('.pp-body');
      var top = old ? old.scrollTop : 0;
      panel.innerHTML = packPanelHtml(s);
      var body = panel.querySelector('.pp-body');
      if (body) body.scrollTop = top;
    };
    s.draw = draw;
    draw();
    var sandboxKey = s.pack.sandboxSetting && s.pack.sandboxSetting.key;
    panel.addEventListener('change', function (ev) {
      var t = ev.target;
      if (t.classList.contains('pack-feature-check')) {
        var checked = Array.prototype.map.call(panel.querySelectorAll('.pack-feature-check:checked'), function (c) { return c.value; });
        s.features = (s.pack.features || []).map(function (f) { return f.id; }).filter(function (id) { return checked.indexOf(id) !== -1; });
        s.message = '';
        draw();
      } else if (t.classList.contains('pack-config')) {
        s.config[t.dataset.key] = t.dataset.type === 'boolean' ? t.checked : t.value;
        // Sandbox or live: the note and the keys say which.
        if (t.dataset.key === sandboxKey) draw();
      }
    });
    panel.addEventListener('input', function (ev) {
      var t = ev.target;
      if (t.classList.contains('pack-config') && t.dataset.type !== 'boolean') s.config[t.dataset.key] = t.value;
    });
    panel.addEventListener('click', function (ev) {
      var t = ev.target;
      if (t.classList.contains('pack-cancel')) closePackPanel(s);
      else if (t.classList.contains('pack-save')) s.submit();
    });
  }
  function closePackPanel(s) {
    if (s.dialog) {
      var d = s.dialog;
      s.dialog = null;
      if (d.open) d.close();
      d.remove();
    } else if (s.panel) s.panel.remove();
    if (s.btn) { s.btn.disabled = false; s.btn.textContent = s.btnLabel; }
  }

  // Add: a Pack opens its panel; any ability with tools opens the Choose-tools
  // popup (just like Gateway tools); a skills/hooks-only ability installs in one click.
  function addAbility(name, spec, statusEl, btn) {
    var host = btn.closest('[data-details-host]');
    var open = host && host.querySelector('.pack-cfg');
    if (open) { open.remove(); btn.textContent = 'Add'; return; }
    btn.disabled = true;
    btn.textContent = 'Checking' + String.fromCharCode(8230);
    fetch('/abilities/details?spec=' + encodeURIComponent(spec) + '&agent=' + encodeURIComponent(name))
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) {
        btn.disabled = false;
        btn.textContent = 'Add';
        if (!r.ok) { installAbilitySpec(name, spec, statusEl, btn); return; }
        if (r.body.pack) {
          var pack = r.body.pack;
          var s = {
            mode: 'add', ability: r.body.name, pack: pack, btn: btn, btnLabel: 'Add',
            features: pack.features.filter(function (f) { return f.defaultEnabled; }).map(function (f) { return f.id; }),
            config: {},
          };
          s.submit = function () { submitPack(name, spec, s, false); };
          openPackPanel(btn, s);
          return;
        }
        var tools = r.body.tools || [];
        if (tools.length > 0) {
          openAbilityInstallToolSelectDialog(name, spec, r.body, statusEl);
          return;
        }
        installAbilitySpec(name, spec, statusEl, btn);
      })
      .catch(function () { btn.disabled = false; btn.textContent = 'Add'; installAbilitySpec(name, spec, statusEl, btn); });
  }

  // Configure, on one already here: its panel, as it is now.
  // One panel at a time under a pack: Details and Features and settings
  // each close the other.
  function closePackSettings(host) {
    var open = host && host.querySelector('.pack-cfg');
    if (!open) return;
    var d = open.closest('dialog');
    (d || open).remove();
    var b = host.querySelector('.ability-pack-configure-btn');
    if (b) { b.disabled = false; b.textContent = b.dataset.label || 'Configure'; }
  }
  function closePackDetails(host) {
    var row = host && host.querySelector('.ability-details-row');
    if (!row) return;
    row.remove();
    var d = host.querySelector('.ability-details-btn.is-open');
    if (d) { d.textContent = 'Details'; d.classList.remove('is-open'); }
  }
  function configurePack(name, abilityName, spec, btn) {
    // Its own label (Features and settings on the Role, Configure in the
    // list), put back when it closes.
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    var label = btn.dataset.label;
    var host = btn.closest('[data-details-host]');
    var open = host && host.querySelector('.pack-cfg');
    if (open) { var d = open.closest('dialog'); (d || open).remove(); btn.textContent = label; return; }
    closePackDetails(host);
    var record = installedAbilities[abilityName] || {};
    btn.disabled = true;
    btn.textContent = 'Opening' + String.fromCharCode(8230);
    fetch('/abilities/details?spec=' + encodeURIComponent(spec) + '&agent=' + encodeURIComponent(name))
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) {
        btn.disabled = false;
        if (!r.ok || !r.body.pack) {
          btn.textContent = label;
          alertInline('Could not read ' + abilityName + String.fromCharCode(8217) + 's features: ' + ((r.body && r.body.error) || 'it isn' + String.fromCharCode(8217) + 't a Pack'));
          return;
        }
        var current = record.pack || {};
        var config = {};
        Object.keys(current.config || {}).forEach(function (k) { config[k] = current.config[k]; });
        // Each app its features use: this agent's own state first, else
        // whether the workspace has it connected.
        var rolePack = rolePacks.filter(function (x) { return x.name === abilityName; })[0];
        var mine = (rolePack && rolePack.apps) || [];
        var apps = mine.concat((r.body.apps || []).filter(function (a) { return !mine.some(function (m) { return m.id === a.id; }); }));
        var s = { mode: 'configure', ability: abilityName, title: (rolePack && rolePack.role) || '', sandboxNow: rolePack ? rolePack.sandbox === true : undefined, apps: apps, pack: r.body.pack, btn: btn, btnLabel: label, features: (current.enabledFeatures || []).slice(), config: config };
        btn.textContent = label;
        s.submit = function () { submitPack(name, abilityName, s, false); };
        openPackPanel(btn, s);
        wirePackKeys(name, abilityName, s);
        loadPackKeys(name, abilityName, s);
      })
      .catch(function (err) { btn.disabled = false; btn.textContent = label; alertInline(err.message); });
  }
  function alertInline(text) {
    var st = detail.querySelector('#roleStatus') || abilitiesContentEl().querySelector('#abilityUpgradeStatus');
    if (st) { st.className = 'error'; st.textContent = text; }
  }

  // Adds the Pack (POST .../abilities) or saves its new features and
  // settings (PATCH .../pack). A file edited by hand since it was added is
  // left in place when its feature goes off; the person is asked first
  // whether to remove it anyway, as Remove does.
  function submitPack(name, target, s, force) {
    var sent = packConfigToSend(s);
    if (!s.features.length) { s.message = 'Turn on at least one feature.'; s.messageBad = true; s.draw(); return; }
    if (sent.error) { s.message = sent.error; s.messageBad = true; s.draw(); return; }
    s.busy = true;
    s.message = '';
    s.draw();
    var add = s.mode === 'add';
    var url = '/agents/' + encodeURIComponent(name) + '/abilities' + (add ? '' : '/' + encodeURIComponent(target) + '/pack');
    var body = add ? { spec: target, features: s.features, config: sent.config } : { features: s.features, config: sent.config, force: Boolean(force) };
    fetch(url, { method: add ? 'POST' : 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) {
        s.busy = false;
        if (!r.ok) { s.message = r.body.error || 'That didn' + String.fromCharCode(8217) + 't go through.'; s.messageBad = true; s.draw(); return; }
        if (add) {
          var deps = r.body.dependencies || [];
          abilityNotice = { text: 'Added ' + abName(s.ability) + ' with ' + plural(s.features.length, 'feature') + '. Running under npx loopengine dev? It becomes active automatically. Under serve, restart the server to pick it up.' + (deps.length ? ' It also needs ' + deps.join(', ') + ': use Install deps.' : ''), bad: false };
        } else {
          var refused = r.body.refused || [];
          if (refused.length && !force) {
            if (confirm(abName(s.ability) + ': ' + refused.length + ' file(s) were edited by hand since they were added and were left in place (' + refused.join(', ') + '). Remove them anyway?')) {
              submitPack(name, target, s, true);
              return;
            }
          }
          var changed = (r.body.added || []).length + (r.body.removed || []).length + (r.body.updated || []).length;
          abilityNotice = {
            text: (changed ? 'Saved ' + abName(s.ability) + '. ' : abName(s.ability) + ' was already set that way. ') +
              (r.body.codeChanged
                ? 'Its tools or guards changed: under npx loopengine dev that takes effect automatically; under serve, restart the server.'
                : changed ? 'Its settings and rules took effect right away.' : '') +
              (refused.length && !force ? ' Left in place (edited by hand): ' + refused.join(', ') + '.' : ''),
            bad: Boolean(refused.length && !force),
          };
        }
        closePackPanel(s);
        loadAbilitiesTab(name);
        // Its rules and workflows changed too.
        refreshActauthDependentPanels(name);
        if (window.leShell && window.leShell.reloadWorkflows) window.leShell.reloadWorkflows();
      })
      .catch(function (err) { s.busy = false; s.message = err.message; s.messageBad = true; s.draw(); });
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
          var httpPaneBtn = content.querySelector('[data-ab-pane="http"]');
          if (httpPaneBtn) { httpPaneBtn.click(); abilitiesPanePicked = false; }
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
      var button = added
        ? '<button type="button" class="app-pick-open" data-ability="' + escapeHtml(c.ability) + '" data-title="' + escapeHtml(c.title) + '">Choose tools</button>'
        : '<button type="button" class="app-add primary" data-ability="' + escapeHtml(c.ability) + '" data-title="' + escapeHtml(c.title) + '">Add</button>';
      var card = abCard(icon, escapeHtml(c.title), escapeHtml(sub || c.ability), escapeHtml(entry.description || ''),
        added ? ADDED_CHIP : '',
        '<button type="button" class="ability-details-btn" data-spec="' + escapeHtml(c.spec) + '" data-agent="' + escapeHtml(name) + '">Details</button>' + button,
        '');
      return added ? card.replace('<div class="ab-card"', '<div class="ab-card is-added"') : card;
    }));
  }

  // ---- Shared Choose-tools modal popup for MCP Apps & Ability packages ----
  // Works identically to Gateway tools' popup: filterable checklist, Select all /
  // Select read-only / Clear, per-tool Allow / Ask me / Never selector, and
  // explicit Add N tools / Save N tools confirmation before modifying the agent.
  var toolSelectState = {
    agentName: null,
    kind: null, // 'mcp' | 'ability'
    installed: false,
    ability: null,
    spec: null,
    title: '',
    statusEl: null,
    tools: [],
    filter: '',
    busy: false,
  };

  function renderToolSelectDialogList() {
    var listEl = detail.querySelector('#toolSelectList');
    var countEl = detail.querySelector('#toolSelectCount');
    var submitBtn = detail.querySelector('#toolSelectSubmitBtn');
    var allBtn = detail.querySelector('#toolSelectAllBtn');
    var roBtn = detail.querySelector('#toolSelectReadOnlyBtn');
    var clrBtn = detail.querySelector('#toolSelectClearBtn');
    if (!listEl) return;
    var tools = toolSelectState.tools || [];
    var q = (toolSelectState.filter || '').toLowerCase();
    var shown = !q
      ? tools
      : tools.filter(function (t) {
          return (t.name + ' ' + t.key + ' ' + (t.description || '')).toLowerCase().indexOf(q) !== -1;
        });
    var chosen = tools.filter(function (t) { return t.selected; }).length;
    if (countEl) countEl.textContent = chosen + ' of ' + tools.length + ' selected';
    var hasTools = tools.length > 0;
    if (allBtn) allBtn.disabled = !hasTools || toolSelectState.busy;
    if (roBtn) roBtn.disabled = !hasTools || toolSelectState.busy;
    if (clrBtn) clrBtn.disabled = !hasTools || toolSelectState.busy;
    if (submitBtn) {
      submitBtn.disabled = !chosen || toolSelectState.busy;
      if (!toolSelectState.busy) {
        submitBtn.textContent = (toolSelectState.installed ? 'Save ' : 'Add ') + chosen + (chosen === 1 ? ' tool' : ' tools');
      }
    }
    if (!shown.length) {
      listEl.innerHTML = '<p class="hint">No matching tools.</p>';
      return;
    }
    var dis = toolSelectState.busy ? ' disabled' : '';
    listEl.innerHTML = shown.map(function (t) {
      var tag = t.destructive ? ' <span class="hint">destructive</span>' : (t.readOnly ? ' <span class="hint">read-only</span>' : '');
      var opts = ['allow', 'ask', 'deny'].map(function (d) {
        return '<option value="' + d + '"' + (d === t.decision ? ' selected' : '') + '>' + DECISION_NAMES[d] + '</option>';
      }).join('');
      return '<div class="tool-picker-item ts-item">' +
        '<label class="ts-item-main">' +
          '<input type="checkbox" class="ts-check" data-ts-key="' + escapeHtml(t.key) + '"' + (t.selected ? ' checked' : '') + dis + '>' +
          '<span class="tool-picker-label"><strong><code>' + escapeHtml(t.name) + '</code></strong>' + tag +
            (t.description ? '<br><span class="hint">' + escapeHtml(t.description) + '</span>' : '') +
          '</span>' +
        '</label>' +
        '<select class="ts-decision" data-ts-key="' + escapeHtml(t.key) + '" aria-label="Permission for ' + escapeHtml(t.name) + '"' + dis + '>' + opts + '</select>' +
      '</div>';
    }).join('');
  }

  function openMcpToolSelectDialog(agentName, ability, title) {
    var form = detail.querySelector('#toolSelectForm');
    if (!form) return;
    var heading = detail.querySelector('#toolSelectHeading');
    var lead = detail.querySelector('#toolSelectLead');
    var listEl = detail.querySelector('#toolSelectList');
    var errEl = detail.querySelector('#toolSelectError');
    var filterEl = detail.querySelector('#toolSelectFilter');
    var submitBtn = detail.querySelector('#toolSelectSubmitBtn');
    toolSelectState = {
      agentName: agentName,
      kind: 'mcp',
      installed: false,
      ability: ability,
      spec: null,
      title: title || ability,
      statusEl: null,
      tools: [],
      filter: '',
      busy: false,
    };
    if (heading) heading.textContent = 'Choose tools: ' + (title || ability);
    if (lead) lead.textContent = 'Select which MCP tools from ' + (title || ability) + ' this agent can use, and set each tool' + String.fromCharCode(8217) + 's permission (Allow, Ask me, or Never).';
    if (filterEl) filterEl.value = '';
    if (errEl) errEl.textContent = '';
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Loading' + String.fromCharCode(8230); }
    if (listEl) listEl.innerHTML = '<p class="hint">Asking the app for its tools&hellip;</p>';
    openEditDialog(form);
    fetch('/agents/' + encodeURIComponent(agentName) + '/apps/' + encodeURIComponent(ability), { cache: 'no-store' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (toolSelectState.kind !== 'mcp' || toolSelectState.ability !== ability) return;
        if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not list app tools');
        toolSelectState.installed = Boolean(res.body.installed);
        toolSelectState.tools = (res.body.tools || []).map(function (t) {
          return {
            key: t.remote,
            name: t.name,
            description: t.description || '',
            decision: t.decision || t.default || 'ask',
            defaultDecision: t.default || 'ask',
            readOnly: Boolean(t.readOnly || t.default === 'allow'),
            destructive: Boolean(t.destructive),
            selected: Boolean(t.selected),
          };
        });
        renderToolSelectDialogList();
      })
      .catch(function (err) {
        if (listEl) listEl.innerHTML = '<p class="error">Could not load tools: ' + escapeHtml(err.message) + '</p>';
        if (submitBtn) submitBtn.disabled = true;
      });
  }

  function openAbilityInstallToolSelectDialog(agentName, spec, details, statusEl) {
    var form = detail.querySelector('#toolSelectForm');
    if (!form) return;
    var heading = detail.querySelector('#toolSelectHeading');
    var lead = detail.querySelector('#toolSelectLead');
    var errEl = detail.querySelector('#toolSelectError');
    var filterEl = detail.querySelector('#toolSelectFilter');
    var title = abName(details.name || spec);
    toolSelectState = {
      agentName: agentName,
      kind: 'ability',
      installed: false,
      ability: details.name,
      spec: spec,
      title: title,
      statusEl: statusEl,
      tools: (details.tools || []).map(function (t) {
        var def = t.decision || 'ask';
        return {
          key: t.name,
          name: t.name,
          description: t.description || '',
          decision: def,
          defaultDecision: def,
          readOnly: def === 'allow',
          destructive: false,
          selected: true,
        };
      }),
      filter: '',
      busy: false,
    };
    if (heading) heading.textContent = 'Add ' + title + ': Choose tools';
    if (lead) lead.textContent = 'Pick which tools from ' + title + ' to install on this agent, and set each tool' + String.fromCharCode(8217) + 's permission.';
    if (filterEl) filterEl.value = '';
    if (errEl) errEl.textContent = '';
    renderToolSelectDialogList();
    openEditDialog(form);
  }

  function openAbilityToolsDialog(agentName, abilityName, title) {
    var form = detail.querySelector('#toolSelectForm');
    if (!form) return;
    var heading = detail.querySelector('#toolSelectHeading');
    var lead = detail.querySelector('#toolSelectLead');
    var listEl = detail.querySelector('#toolSelectList');
    var errEl = detail.querySelector('#toolSelectError');
    var filterEl = detail.querySelector('#toolSelectFilter');
    var submitBtn = detail.querySelector('#toolSelectSubmitBtn');
    toolSelectState = {
      agentName: agentName,
      kind: 'ability',
      installed: true,
      ability: abilityName,
      spec: null,
      title: title || abName(abilityName),
      statusEl: null,
      tools: [],
      filter: '',
      busy: false,
    };
    if (heading) heading.textContent = 'Choose tools: ' + (title || abName(abilityName));
    if (lead) lead.textContent = 'Add or remove individual tools from ' + (title || abName(abilityName)) + ', and adjust their permissions.';
    if (filterEl) filterEl.value = '';
    if (errEl) errEl.textContent = '';
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Loading' + String.fromCharCode(8230); }
    if (listEl) listEl.innerHTML = '<p class="hint">Loading ability tools&hellip;</p>';
    openEditDialog(form);
    fetch('/agents/' + encodeURIComponent(agentName) + '/abilities/' + encodeURIComponent(abilityName) + '/tools', { cache: 'no-store' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (toolSelectState.kind !== 'ability' || toolSelectState.ability !== abilityName) return;
        if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not load ability tools');
        toolSelectState.tools = (res.body.tools || []).map(function (t) {
          var def = t.default || 'ask';
          return {
            key: t.name,
            name: t.name,
            description: t.description || '',
            decision: t.decision || def,
            defaultDecision: def,
            readOnly: def === 'allow',
            destructive: false,
            selected: Boolean(t.selected),
          };
        });
        renderToolSelectDialogList();
      })
      .catch(function (err) {
        if (listEl) listEl.innerHTML = '<p class="error">Could not load tools: ' + escapeHtml(err.message) + '</p>';
        if (submitBtn) submitBtn.disabled = true;
      });
  }

  function submitToolSelectDialog(force) {
    var form = detail.querySelector('#toolSelectForm');
    var errEl = detail.querySelector('#toolSelectError');
    var submitBtn = detail.querySelector('#toolSelectSubmitBtn');
    if (!form) return;
    if (errEl) errEl.textContent = '';
    var chosen = (toolSelectState.tools || []).filter(function (t) { return t.selected; });
    if (!chosen.length) {
      if (errEl) errEl.textContent = 'Pick at least one tool.';
      return;
    }
    var agentName = toolSelectState.agentName;
    toolSelectState.busy = true;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = (toolSelectState.installed ? 'Saving' : 'Installing') + String.fromCharCode(8230);
    }

    if (toolSelectState.kind === 'mcp') {
      var mcpTools = chosen.map(function (t) { return { remote: t.key, decision: t.decision }; });
      fetch('/agents/' + encodeURIComponent(agentName) + '/apps/' + encodeURIComponent(toolSelectState.ability), {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tools: mcpTools }),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          toolSelectState.busy = false;
          if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not save app tools');
          agentApps.noticeBad = false;
          agentApps.notice = (toolSelectState.installed ? 'Updated ' : 'Added ') + toolSelectState.title + ' with ' + chosen.length + (chosen.length === 1 ? ' tool.' : ' tools.');
          closeEditDialog(form);
          loadAbilitiesTab(agentName);
          refreshActauthDependentPanels(agentName);
        })
        .catch(function (err) {
          toolSelectState.busy = false;
          if (errEl) errEl.textContent = err.message || 'Could not save app tools';
          renderToolSelectDialogList();
        });
      return;
    }

    var selectedNames = chosen.map(function (t) { return t.key; });
    var decisions = {};
    chosen.forEach(function (t) { decisions[t.key] = t.decision; });

    if (!toolSelectState.installed) {
      fetch('/agents/' + encodeURIComponent(agentName) + '/abilities', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ spec: toolSelectState.spec, tools: selectedNames, toolDecisions: decisions }),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          toolSelectState.busy = false;
          if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not install ability');
          var deps = res.body.dependencies || [];
          abilityNotice = {
            text: 'Installed ' + toolSelectState.title + ' with ' + selectedNames.length + (selectedNames.length === 1 ? ' tool' : ' tools') + '. Running under npx loopengine dev? It becomes active automatically; under serve, restart the server to pick it up.' +
              (deps.length ? ' Also needs: ' + deps.join(', ') + '.' : ''),
            bad: false,
          };
          closeEditDialog(form);
          loadAbilitiesTab(agentName);
          refreshActauthDependentPanels(agentName);
        })
        .catch(function (err) {
          toolSelectState.busy = false;
          if (errEl) errEl.textContent = err.message || 'Could not install ability';
          renderToolSelectDialogList();
        });
      return;
    }

    fetch('/agents/' + encodeURIComponent(agentName) + '/abilities/' + encodeURIComponent(toolSelectState.ability) + '/tools', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tools: selectedNames, toolDecisions: decisions, force: Boolean(force) }),
    })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        toolSelectState.busy = false;
        if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not update ability tools');
        var refused = res.body.refused || [];
        if (refused.length && !force) {
          if (confirm(toolSelectState.title + ': ' + refused.length + ' file(s) were edited by hand since install and were left in place (' + refused.join(', ') + '). Remove them anyway?')) {
            submitToolSelectDialog(true);
            return;
          }
        }
        abilityNotice = {
          text: 'Saved ' + toolSelectState.title + ' (' + selectedNames.length + (selectedNames.length === 1 ? ' tool' : ' tools') + ').' +
            (res.body.codeChanged ? ' Under npx loopengine dev this takes effect automatically; under serve, restart the server.' : '') +
            (refused.length && !force ? ' Left in place (edited by hand): ' + refused.join(', ') + '.' : ''),
          bad: Boolean(refused.length && !force),
        };
        closeEditDialog(form);
        loadAbilitiesTab(agentName);
        refreshActauthDependentPanels(agentName);
      })
      .catch(function (err) {
        toolSelectState.busy = false;
        if (errEl) errEl.textContent = err.message || 'Could not update ability tools';
        renderToolSelectDialogList();
      });
  }

  function wireToolSelectDialogHandlers() {
    var form = detail.querySelector('#toolSelectForm');
    if (!form) return;
    var filterEl = detail.querySelector('#toolSelectFilter');
    var listEl = detail.querySelector('#toolSelectList');
    var allBtn = detail.querySelector('#toolSelectAllBtn');
    var roBtn = detail.querySelector('#toolSelectReadOnlyBtn');
    var clrBtn = detail.querySelector('#toolSelectClearBtn');

    function visibleTools() {
      var q = (toolSelectState.filter || '').toLowerCase();
      var tools = toolSelectState.tools || [];
      return !q ? tools : tools.filter(function (t) { return (t.name + ' ' + t.key + ' ' + (t.description || '')).toLowerCase().indexOf(q) !== -1; });
    }

    if (filterEl) {
      filterEl.addEventListener('input', function () {
        toolSelectState.filter = filterEl.value;
        renderToolSelectDialogList();
      });
    }
    if (allBtn) {
      allBtn.addEventListener('click', function () {
        visibleTools().forEach(function (t) { t.selected = true; });
        renderToolSelectDialogList();
      });
    }
    if (roBtn) {
      roBtn.addEventListener('click', function () {
        visibleTools().forEach(function (t) { t.selected = Boolean(t.readOnly); });
        renderToolSelectDialogList();
      });
    }
    if (clrBtn) {
      clrBtn.addEventListener('click', function () {
        visibleTools().forEach(function (t) { t.selected = false; });
        renderToolSelectDialogList();
      });
    }
    if (listEl) {
      listEl.addEventListener('change', function (ev) {
        var el = ev.target;
        var key = el && el.getAttribute && el.getAttribute('data-ts-key');
        if (!key) return;
        var item = (toolSelectState.tools || []).filter(function (t) { return t.key === key; })[0];
        if (!item) return;
        if (el.classList.contains('ts-check')) {
          item.selected = el.checked;
        } else if (el.classList.contains('ts-decision')) {
          item.decision = el.value;
          item.selected = true;
        }
        renderToolSelectDialogList();
      });
    }
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      submitToolSelectDialog(false);
    });
  }

  function onAgentAppsClick(ev) {
    var t = ev.target && ev.target.closest && ev.target.closest('.app-add, .app-pick-open');
    if (!t || !t.dataset || !t.dataset.ability) return;
    openMcpToolSelectDialog(agentApps.name || currentName, t.dataset.ability, t.dataset.title || t.dataset.ability);
  }

  function onAgentAppsChange() {}

  function onAgentAppsInput() {}

  // A status line's message, kept across the redraw that follows a change.
  function keptStatus(root, id) {
    var el = root && root.querySelector('#' + id);
    return el && el.innerHTML ? { cls: el.className, html: el.innerHTML } : null;
  }
  function restoreStatus(root, id, kept) {
    var el = kept && root && root.querySelector('#' + id);
    if (!el || el.innerHTML) return;
    el.className = kept.cls;
    el.innerHTML = kept.html;
  }

  function applyAbilitiesConfig(name, data, kept) {
    var content = abilitiesContentEl();
    if (!content) return;
    var roleKept = keptStatus(detail.querySelector('#ovRole'), 'roleStatus');
    content.innerHTML = renderAbilitiesConfigHtml(data);
    if (!abilityNotice) restoreStatus(content, 'abilityUpgradeStatus', kept);
    abilityNotice = null;
    installedAbilities = {};
    (data.abilities || []).forEach(function (a) { installedAbilities[a.name] = a; });
    var installedNames = (data.abilities || []).map(function (a) { return a.name; });
    // Keeps the tab badge right after an install or uninstall here: apps
    // and abilities only; the role is on Overview.
    leShell.setCount('abilities', (data.abilities || []).filter(function (a) { return a.kind !== 'pack'; }).length);
    setRolePacks(name, (data.abilities || []).filter(function (a) { return a.kind === 'pack'; }));
    restoreStatus(detail.querySelector('#ovRole'), 'roleStatus', roleKept);
    wireAbilitiesHandlers(name, installedNames);
    var gwRefresh = content.querySelector('#gatewayToolsRefreshBtn');
    if (gwRefresh) gwRefresh.addEventListener('click', function () { loadGatewayStatus(name); loadGatewayTab(name, true); });
    if (lastGatewayStatus !== null) {
      applyGatewayStatus(lastGatewayStatus);
    } else {
      loadGatewayStatus(name);
    }
    if (lastGatewaySources !== null) {
      applyGatewaySources(name, lastGatewaySources);
    } else {
      loadGatewayTab(name);
    }
    abilitiesLoadedFor = name;
  }

  // Right after an install, update or removal the server may restart to
  // load the changed code (a few seconds): a failed load is tried again
  // for a while before it's an error, and the tab's status line is kept.
  function loadAbilitiesTab(name, attempt, kept) {
    var content = abilitiesContentEl();
    if (!content) return;
    attempt = attempt || 0;
    if (!attempt) {
      kept = keptStatus(content, 'abilityUpgradeStatus');
      content.innerHTML = '<p class="hint">Loading&hellip;</p>';
    }
    fetch('/agents/' + encodeURIComponent(name) + '/abilities', { cache: 'no-store' })
      .then(function (r) {
        if (r.status >= 500) throw new Error('the server answered ' + r.status);
        return r.json();
      })
      .then(function (data) {
        if (currentName !== name) return;
        applyAbilitiesConfig(name, data, kept);
      })
      .catch(function (err) {
        if (currentName !== name) return;
        if (attempt < 12) {
          setTimeout(function () { loadAbilitiesTab(name, attempt + 1, kept); }, 1500);
          return;
        }
        content.innerHTML = '<p class="error">Could not load abilities: ' + escapeHtml(err.message) + '</p>';
      });
  }`
