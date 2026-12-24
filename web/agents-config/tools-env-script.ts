// Actauth rule handlers, Environment/Keys tab, and 5-source Tools + MCP App picker.
export const toolsEnvScript: string = `  function actauthContentEl() {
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

  // ---- Environment tab: every env var an MCP app or Custom HTTP tool
  // declared it needs for this agent — status only, a value is never shown
  // once set, matching env-admin.ts's own never-echo-a-secret rule. ----

  function renderEnvTabPlaceholder() {
    return '<section id="envSection"><div id="envContent"><p class="hint">Loading&hellip;</p></div></section>';
  }

  function isHttpToolEnvVar(v) {
    return (v.appNames || []).some(function (n) { return String(n).indexOf('HTTP tool: ') === 0; });
  }

  function isMissingRequiredEnv(v) {
    if (v.set) return false;
    if (v.slot === 'agent' && v.scope === 'agent') return true;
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
    var alsoDeclared = v.appNames.length > 1
      ? ' <span class="hint" title="Also declared by: ' + escapeHtml(v.appNames.join(', ')) + '">(+' + (v.appNames.length - 1) + ' more)</span>'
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

  function renderEnvAppCard(appName, vars) {
    var names = [];
    var bySlot = {};
    vars.forEach(function (v) {
      if (!bySlot[v.name]) { bySlot[v.name] = {}; names.push(v.name); }
      bySlot[v.name][v.slot] = v;
    });
    var rows = names.map(function (n) { return renderEnvSettingRow(bySlot[n].shared, bySlot[n].agent); }).join('');
    return '<section class="ev-group"><div class="pm-group-k">' + escapeHtml(appName) + '<span class="pm-group-n">' + names.length + '</span></div>' +
      '<div class="pm-list">' + rows + '</div></section>';
  }

  function renderEnvConfigHtml(vars) {
    var summaryHtml = '<p class="muted pm-intro">Keys and settings this agent' + String.fromCharCode(8217) + 's connected MCP apps and Custom HTTP tools read, like an API key. A secret is never shown again once saved. A project-wide value is shared by every agent (the project <code>.env</code>); one set for this agent wins over it (<code>agents/&lt;name&gt;/.env</code>).</p>';
    if (!vars.length) return summaryHtml + '<div class="ab-empty">Nothing to set. Keys needed by this agent' + String.fromCharCode(8217) + 's MCP apps or Custom HTTP tools (<code>{{ENV_VAR}}</code>) show up here automatically.</div>';
    var missing = vars.filter(isMissingRequiredEnv).length;
    if (missing) summaryHtml += '<div class="approvals-nudge">' + (missing === 1 ? '1 setting is' : missing + ' settings are') + ' missing, so tools that need ' + (missing === 1 ? 'it' : 'them') + ' fail until set.</div>';

    var bySource = {};
    var sourceNames = [];
    vars.forEach(function (v) {
      v.appNames.forEach(function (sourceName) {
        if (!bySource[sourceName]) {
          bySource[sourceName] = [];
          sourceNames.push(sourceName);
        }
        bySource[sourceName].push(v);
      });
    });
    sourceNames.sort();
    return summaryHtml + sourceNames.map(function (sourceName) {
      return renderEnvAppCard(sourceName, bySource[sourceName]);
    }).join('');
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
        if (!confirm('Remove ' + what + '? Any tool relying on it falls back to its own default (if it has one) or starts failing until it is set again.')) return;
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
    var missing = (vars || []).filter(isMissingRequiredEnv).length;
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

  // ---- Tools sources (5 sources): MCP Apps, HTTP, Code, Gateway, Subagents ----

  function renderToolsTabPlaceholder() {
    return '<section id="toolsSection"><div id="toolsContent"><p class="hint">Loading&hellip;</p></div></section>';
  }

  var AB_ICON_APP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2v6"/><path d="M15 2v6"/><path d="M6 8h12v4a6 6 0 0 1-12 0z"/><path d="M12 18v4"/></svg>';
  var toolsPane = 'apps';
  var toolsPanePicked = false;

  function abCard(icon, title, sub, desc, chips, actions, extra) {
    return '<div class="ab-card">' +
      '<div class="sched-card-head"><span class="sched-icon">' + icon + '</span>' +
        '<span class="sched-card-text"><span class="sched-card-title">' + title + '</span>' + (sub ? '<span class="ab-sub">' + sub + '</span>' : '') + '</span></div>' +
      (desc ? '<p class="ab-desc">' + desc + '</p>' : '') +
      '<div class="ab-foot"><span class="sched-chips">' + chips + '</span><span class="ab-actions">' + actions + '</span></div>' +
      (extra || '') +
    '</div>';
  }
  function abGrid(cards) {
    return '<div class="le-grid le-tile-grid ab-cards">' + cards.join('') + '</div>';
  }
  function abName(name) {
    return escapeHtml(String(name).replace(/^mcp-/, ''));
  }

  var ADDED_CHIP = '<span class="sched-chip ab-added-chip"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>Added to this agent</span>';

  function renderInstalledAppRow(a) {
    var tools = a.tools || [];
    var chips = '<span class="sched-chip strong">' + tools.length + (tools.length === 1 ? ' tool' : ' tools') + '</span>' +
      '<span class="sched-chip">MCP App</span>' +
      (a.mcpError ? '<span class="sched-chip warn" title="' + escapeHtml(a.mcpError) + '">Connection issue</span>' : '');
    return abCard(
      AB_ICON_APP,
      abName(a.name),
      a.version ? 'v' + escapeHtml(a.version) : '',
      tools.length ? escapeHtml(tools.join(', ')) : '',
      chips,
      '<button type="button" class="app-pick-open" data-app-name="' + escapeHtml(a.name) + '" data-title="' + escapeHtml(abName(a.name)) + '">Choose tools</button>' +
      '<button type="button" class="delete-btn app-detach-btn" data-name="' + escapeHtml(a.name) + '">Remove</button>'
    );
  }

  function renderToolsConfigHtml(data) {
    var installedApps = data.apps || [];
    var cfg = currentCfg || {};
    var httpList = (cfg.tools || []).filter(function (t) { return t.toolType === 'http'; });
    var codeList = (cfg.tools || []).filter(function (t) { return t.toolType === 'code'; });
    var subList = cfg.agentAsTools || [];
    var pane = function (id, label) {
      return '<button type="button" role="tab" data-ab-pane="' + id + '" aria-selected="' + (toolsPane === id) + '">' + label + '</button>';
    };
    return '<p id="appsUpdateStatus" class="hint"></p>' +
      '<div class="ab-add-head"><h3>Add &amp; manage tools</h3><div class="le-seg" role="tablist" aria-label="Tool sources">' +
        pane('apps', 'MCP') +
        pane('http', 'HTTP') +
        pane('code', 'Code') +
        pane('gateway', 'Gateway') +
        pane('subagents', 'Subagents') +
      '</div></div>' +
      // 1) MCP Apps
      '<div class="ab-pane" data-pane="apps"' + (toolsPane === 'apps' ? '' : ' hidden') + '>' +
        (installedApps.length ? '<h4 class="setup-ab-subhead">Connected MCP apps on this agent (' + installedApps.length + ')</h4>' + abGrid(installedApps.map(renderInstalledAppRow)) : '') +
        '<h4 class="setup-ab-subhead">Workspace MCP apps</h4>' +
        '<p class="hint ab-pane-hint">Attach one and pick which tools this agent gets. <a href="/config?section=apps">Connect another app ' + String.fromCharCode(8594) + '</a></p>' +
        '<div id="agentApps"><p class="hint">Loading&hellip;</p></div></div>' +
      // 2) Custom HTTP tools
      '<div class="ab-pane" data-pane="http"' + (toolsPane === 'http' ? '' : ' hidden') + '>' +
        '<div class="setup-custom-card"><div><strong>Custom HTTP API tool</strong><p class="hint">Call any REST endpoint with typed fields, headers, and <code>{{ENV_VAR}}</code> secrets. Saved in <code>agents/' + escapeHtml(currentName || '') + '/tools/</code>.</p></div>' +
          '<button type="button" class="primary open-http-tool-form">+ Create HTTP tool</button></div>' +
        (httpList.length ? '<h4 class="setup-ab-subhead">HTTP tools on this agent (' + httpList.length + ')</h4>' + renderUnifiedToolsTable(httpList, 'all') : '') +
      '</div>' +
      // 3) Custom TypeScript Code tools
      '<div class="ab-pane" data-pane="code"' + (toolsPane === 'code' ? '' : ' hidden') + '>' +
        '<div class="setup-custom-card"><div><strong>Custom TypeScript code tool</strong><p class="hint">Write a <code>ToolDefinition</code> in <code>agents/' + escapeHtml(currentName || '') + '/tools/&lt;name&gt;.ts</code>, compiled and attached live with full <code>actauth.yml</code> governance.</p></div>' +
          '<button type="button" class="primary open-code-tool-form">+ Write TypeScript code tool</button></div>' +
        (codeList.length ? '<h4 class="setup-ab-subhead">Code tools on this agent (' + codeList.length + ')</h4>' + renderUnifiedToolsTable(codeList, 'all') : '') +
      '</div>' +
      // 4) Gateway tools (Composio / Scalekit / Nango / Arcade)
      '<div class="ab-pane" data-pane="gateway"' + (toolsPane === 'gateway' ? '' : ' hidden') + '>' +
        '<div id="gatewayStatusCard" class="gw-status-card"><p class="hint" style="margin:0">Checking gateway connection&hellip;</p></div>' +
        '<div class="setup-ab-subhead"><span>Registered gateway tools on this agent</span><button type="button" id="gatewayToolsRefreshBtn" class="hint-btn">Refresh</button></div>' +
        '<div id="gatewayToolsSection"><div id="gatewayToolsContent"><p class="hint">Loading&hellip;</p></div></div>' +
      '</div>' +
      // 5) Subagents (Agent as tool)
      '<div class="ab-pane" data-pane="subagents"' + (toolsPane === 'subagents' ? '' : ' hidden') + '>' +
        '<div class="setup-custom-card"><div><strong>Subagents (Agent as tool)</strong>' +
          '<p class="hint">Delegate specialized work to child agents wrapped as tools via <code>agentAsTool</code>. Drop a child agent at <code>agents/' + escapeHtml(currentName || '') + '/subagents/&lt;child&gt;/index.ts</code> and it auto-loads here with its own prompt, skills, tools, and guardrails.</p>' +
        '</div></div>' +
        '<h4 class="setup-ab-subhead">Subagents on this agent (' + subList.length + ')</h4>' +
        (subList.length ? renderTools(subList) : '<p class="hint">No subagents yet for this agent.</p>') +
      '</div>';
  }

  function toolsContentEl() {
    return detail.querySelector('#toolsContent');
  }

  function detachAgentApp(name, appName, statusEl, btn) {
    if (btn) btn.disabled = true;
    statusEl.className = 'hint';
    statusEl.textContent = 'Removing ' + appName + String.fromCharCode(8230);
    fetch('/agents/' + encodeURIComponent(name) + '/apps/' + encodeURIComponent(appName), { method: 'DELETE' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (result) {
        if (!result.ok) throw new Error(result.body.error || 'request failed');
        statusEl.className = 'hint';
        statusEl.textContent = 'Removed ' + appName + ' from this agent.';
        loadToolsTab(name);
        refreshActauthDependentPanels(name);
      })
      .catch(function (err) {
        statusEl.className = 'error';
        statusEl.textContent = 'Could not remove app: ' + err.message;
        if (btn) btn.disabled = false;
      });
  }

  function wireToolsHandlers(name) {
    var content = toolsContentEl();
    if (!content) return;
    var statusEl = content.querySelector('#appsUpdateStatus');
    content.querySelectorAll('.app-detach-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var appName = btn.dataset.name;
        if (!confirm('Remove ' + appName + ' from this agent? Its MCP tools and permission rules on this agent will be removed (the workspace app connection stays intact).')) return;
        detachAgentApp(name, appName, statusEl, btn);
      });
    });
    loadAgentApps(name, content);
    content.querySelectorAll('[data-ab-pane]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        toolsPane = btn.dataset.abPane;
        toolsPanePicked = true;
        content.querySelectorAll('[data-ab-pane]').forEach(function (b) { b.setAttribute('aria-selected', String(b === btn)); });
        content.querySelectorAll('.ab-pane').forEach(function (p) { p.hidden = p.dataset.pane !== toolsPane; });
      });
    });
  }

  // ---- Apps: a connected app's tools for this agent ----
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
        agentApps.catalog = d.apps || [];
        agentApps.canChange = Boolean(d.canConnect);
        if (!agentApps.connected.length && !toolsPanePicked && toolsPane === 'apps') {
          var httpPaneBtn = content.querySelector('[data-ab-pane="http"]');
          if (httpPaneBtn) { httpPaneBtn.click(); toolsPanePicked = false; }
        }
        renderAgentApps();
      })
      .catch(function (err) { el.innerHTML = '<p class="error">Could not list apps: ' + escapeHtml(err.message) + '</p>'; });
    if (!content.dataset.appsWired) {
      content.dataset.appsWired = '1';
      content.addEventListener('click', onAgentAppsClick);
    }
  }

  function renderAgentApps() {
    var content = toolsContentEl();
    var el = content && content.querySelector('#agentApps');
    if (!el) return;
    var name = agentApps.name;
    if (!agentApps.connected.length) {
      el.innerHTML = '<div class="ab-empty">No apps connected yet. <a href="/config?section=apps">Connect one on Apps &amp; Gateways</a>, then add it here.</div>';
      return;
    }
    var notice = agentApps.notice ? '<p class="' + (agentApps.noticeBad ? 'error' : 'hint') + ' app-pick-notice">' + escapeHtml(agentApps.notice) + '</p>' : '';
    var catalog = agentApps.catalog || [];
    var sorted = agentApps.connected.slice().sort(function (a, b) { return Number(b.agents.indexOf(name) !== -1) - Number(a.agents.indexOf(name) !== -1) || a.title.localeCompare(b.title); });
    el.innerHTML = notice + abGrid(sorted.map(function (c) {
      var added = c.agents.indexOf(name) !== -1;
      var entry = catalog.filter(function (a) { return a.id === c.id || a.url === c.url; })[0] || {};
      var icon = entry.icon ? '<img class="ab-app-icon" src="' + escapeHtml(entry.icon) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' + AB_ICON_APP : AB_ICON_APP;
      var n = (c.tools || []).length;
      var sub = [entry.category, n ? n + ' tool' + (n === 1 ? '' : 's') : ''].filter(Boolean).join(DOT);
      var button = added
        ? '<button type="button" class="app-pick-open" data-app-name="' + escapeHtml(c.appName) + '" data-title="' + escapeHtml(c.title) + '">Choose tools</button>'
        : '<button type="button" class="app-add primary" data-app-name="' + escapeHtml(c.appName) + '" data-title="' + escapeHtml(c.title) + '">Add</button>';
      var card = abCard(icon, escapeHtml(c.title), escapeHtml(sub || c.appName), escapeHtml(entry.description || ''),
        added ? ADDED_CHIP : '',
        button,
        '');
      return added ? card.replace('<div class="ab-card"', '<div class="ab-card is-added"') : card;
    }));
  }

  // ---- Choose-tools modal popup for MCP Apps ----
  var toolSelectState = {
    agentName: null,
    installed: false,
    appName: null,
    title: '',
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
    var prevScroll = listEl.scrollTop;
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
    listEl.scrollTop = prevScroll;
  }

  function openMcpToolSelectDialog(agentName, appName, title) {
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
      installed: false,
      appName: appName,
      title: title || appName,
      tools: [],
      filter: '',
      busy: false,
    };
    if (heading) heading.textContent = 'Choose tools: ' + (title || appName);
    if (lead) lead.textContent = 'Select which MCP tools from ' + (title || appName) + ' this agent can use, and set each tool' + String.fromCharCode(8217) + 's permission (Allow, Ask me, or Never).';
    if (filterEl) filterEl.value = '';
    if (errEl) errEl.textContent = '';
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Loading' + String.fromCharCode(8230); }
    if (listEl) listEl.innerHTML = '<p class="hint">Asking the app for its tools&hellip;</p>';
    openEditDialog(form);
    fetch('/agents/' + encodeURIComponent(agentName) + '/apps/' + encodeURIComponent(appName), { cache: 'no-store' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (toolSelectState.appName !== appName) return;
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

  function submitToolSelectDialog() {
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
      submitBtn.textContent = (toolSelectState.installed ? 'Saving' : 'Adding') + String.fromCharCode(8230);
    }
    var mcpTools = chosen.map(function (t) { return { remote: t.key, decision: t.decision }; });
    fetch('/agents/' + encodeURIComponent(agentName) + '/apps/' + encodeURIComponent(toolSelectState.appName), {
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
        loadToolsTab(agentName);
        refreshActauthDependentPanels(agentName);
      })
      .catch(function (err) {
        toolSelectState.busy = false;
        if (errEl) errEl.textContent = err.message || 'Could not save app tools';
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
      submitToolSelectDialog();
    });
  }

  function onAgentAppsClick(ev) {
    var t = ev.target && ev.target.closest && ev.target.closest('.app-add, .app-pick-open');
    if (!t || !t.dataset || !t.dataset.appName) return;
    openMcpToolSelectDialog(agentApps.name || currentName, t.dataset.appName, t.dataset.title || t.dataset.appName);
  }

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

  function applyToolsConfig(name, data, kept) {
    var content = toolsContentEl();
    if (!content) return;
    content.innerHTML = renderToolsConfigHtml(data);
    restoreStatus(content, 'appsUpdateStatus', kept);
    wireToolsHandlers(name);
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
    toolsLoadedFor = name;
  }

  function loadToolsTab(name, attempt, kept) {
    var content = toolsContentEl();
    if (!content) return;
    attempt = attempt || 0;
    if (!attempt) {
      kept = keptStatus(content, 'appsUpdateStatus');
      content.innerHTML = '<p class="hint">Loading&hellip;</p>';
    }
    fetch('/agents/' + encodeURIComponent(name) + '/apps', { cache: 'no-store' })
      .then(function (r) {
        if (r.status >= 500) throw new Error('the server answered ' + r.status);
        return r.json();
      })
      .then(function (data) {
        if (currentName !== name) return;
        applyToolsConfig(name, data, kept);
      })
      .catch(function (err) {
        if (currentName !== name) return;
        if (attempt < 12) {
          setTimeout(function () { loadToolsTab(name, attempt + 1, kept); }, 1500);
          return;
        }
        content.innerHTML = '<p class="error">Could not load apps: ' + escapeHtml(err.message) + '</p>';
      });
  }`
