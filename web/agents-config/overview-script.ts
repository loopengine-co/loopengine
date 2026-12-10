// Workflow model picker dialog, shared edit dialog, and Agent Overview tab.
export const overviewScript: string = `  // Overview's Model › Change: just the model, in a small dialog. The
  // agent's own, or one for this workflow (provider, then the models its
  // key lists); saved into the draft like the rest of How it works.
  function openWorkflowModelDialog(name, card) {
    var w = workflowsById[card.dataset.workflow];
    if (!w) return;
    var RSQ = String.fromCharCode(8217);
    var cur = (w.draft && w.draft.fields && w.draft.fields.model !== undefined) ? w.draft.fields.model : w.model;
    var own = Boolean(cur && cur.model);
    var agentModel = workflowsMeta.agentModel || '';
    var old = document.querySelector('dialog.wf-model-dialog');
    if (old) old.remove();
    var holder = document.createElement('div');
    holder.innerHTML = editDialogHtml('<h3>Model</h3>', '<p>What each run of ' + escapeHtml(w.title) + ' thinks with. Saved into the draft, and live once you publish it.</p>',
      '<form class="wf-model-form">' +
        '<label class="wf-model-opt"><input type="radio" name="which" value="agent"' + (own ? '' : ' checked') + '><span><b>The agent' + RSQ + 's model</b>' + (agentModel ? '<span class="hint">' + escapeHtml(agentModel) + '</span>' : '') + '</span></label>' +
        '<label class="wf-model-opt"><input type="radio" name="which" value="own"' + (own ? ' checked' : '') + '><span><b>One for this task only</b><span class="hint">e.g. a cheaper model for a simple job</span></span></label>' +
        '<div class="wf-model-pick"' + (own ? '' : ' hidden') + '>' +
          '<label>Provider<select name="provider">' + ['openai', 'anthropic', 'gemini', 'deepseek', 'kimi', 'glm', 'xai', 'meta'].map(function (p) {
            return '<option value="' + p + '"' + ((cur && cur.provider ? cur.provider : (agentModel.split(' ')[0] || 'openai')) === p ? ' selected' : '') + '>' + escapeHtml(providerName(p)) + '</option>';
          }).join('') + '</select></label>' +
          '<label>Model<input type="text" name="modelName" value="' + escapeHtml(own ? cur.model : '') + '"></label>' +
        '</div>' +
        '<div class="error wf-model-error"></div>' +
        '<div class="ed-actions"><button type="button" data-dialog-cancel>Cancel</button><button type="submit" class="primary">Save to draft</button></div>' +
      '</form>');
    var dialog = holder.firstChild;
    dialog.classList.add('wf-model-dialog');
    document.body.appendChild(dialog);
    var form = dialog.querySelector('form');
    var pick = form.querySelector('.wf-model-pick');
    var wired = false;
    var sync = function () {
      var mine = form.which.value === 'own';
      pick.hidden = !mine;
      // The model list loads once a model of its own is wanted.
      if (mine && !wired) {
        wired = true;
        leShell.wireModelPicker(form);
        // A workflow's own model is named: the picker's "(provider
        // default)" choice (Anthropic's) isn't one it can save, so it's
        // left out, and the first listed model is picked instead.
        var list = form.querySelector('select[aria-label="Model name"]');
        if (list && window.MutationObserver) new MutationObserver(function () {
          var blank = list.querySelector('option[value=""]');
          if (!blank) return;
          blank.remove();
          if (!list.value && list.options.length) { list.selectedIndex = 0; list.dispatchEvent(new Event('change')); }
        }).observe(list, { childList: true });
      }
    };
    Array.prototype.forEach.call(form.querySelectorAll('input[name="which"]'), function (r) { r.addEventListener('change', sync); });
    sync();
    form.querySelector('[data-dialog-cancel]').addEventListener('click', function () { setTimeout(function () { dialog.remove(); }, 0); });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var err = form.querySelector('.wf-model-error');
      err.textContent = '';
      var mine = form.which.value === 'own';
      var model = mine ? form.modelName.value.trim() : '';
      if (mine && !model) { err.textContent = 'Choose a model, or use the agent' + RSQ + 's.'; return; }
      var btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      btn.textContent = 'Saving' + String.fromCharCode(8230);
      var base = '/agents/' + encodeURIComponent(name) + '/tasks/' + encodeURIComponent(w.id);
      fetchJsonRetryOnce(base + '/draft', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: mine ? { provider: form.provider.value, model: model } : null }) }).then(function (r) {
        if (!r.ok) { btn.disabled = false; btn.textContent = 'Save to draft'; err.textContent = r.body.error || 'Could not save'; return; }
        dialog.close();
        dialog.remove();
        workflowTabs[w.id] = 'overview';
        loadWorkflowsSection(name);
      }).catch(function (e2) { btn.disabled = false; btn.textContent = 'Save to draft'; err.textContent = (e2 && e2.message) || 'Could not save'; });
    });
    openEditDialog(form);
  }

  // An edit form in a dialog, written in place, so its handlers find its
  // fields where they always did and a save that redraws the section takes
  // the dialog with it. titleHtml is the header (an h3, which may carry an
  // id the form's code retitles); its Cancel carries data-dialog-cancel.
  function editDialogHtml(titleHtml, leadHtml, formHtml) {
    return '<dialog class="le-dialog edit-dialog"><div class="hd">' +
      '<header class="hd-head"><div>' + titleHtml + (leadHtml || '') + '</div><button type="button" class="hd-close" aria-label="Close">&times;</button></header>' +
      '<div class="ed-body">' + formHtml + '</div></div></dialog>';
  }

  // Opens the dialog an edit form sits in. Esc, the backdrop and the close
  // button press the form's own Cancel, so the page puts itself back as
  // its Cancel always did.
  function openEditDialog(form) {
    var dialog = form && form.closest('dialog.edit-dialog');
    if (!dialog) return;
    if (!dialog.dataset.wired) {
      dialog.dataset.wired = '1';
      var cancel = dialog.querySelector('[data-dialog-cancel]');
      var byCancel = false;
      if (cancel) cancel.addEventListener('click', function () { byCancel = true; if (dialog.open) dialog.close(); });
      dialog.querySelector('.hd-close').addEventListener('click', function () { dialog.close(); });
      dialog.addEventListener('click', function (ev) { if (ev.target === dialog) dialog.close(); });
      dialog.addEventListener('close', function () {
        if (!byCancel && cancel) cancel.click();
        byCancel = false;
      });
    }
    if (!dialog.open) dialog.showModal();
  }

  // Overview: its intro, its model and limits; its workflows under them.
  function paintOverview(cfg) {
    var o = detail.querySelector('[data-tab-panel="overview"]');
    if (o) o.innerHTML = renderOverviewHtml(cfg);
    if (currentCfg && currentCfg.name === cfg.name) currentCfg.packs = cfg.packs;
  }

  function renderOverviewHtml(cfg) {
    // Only editable when cfg.model is the resolved {provider, model,
    // maxTokens} object — a custom createModelCall (the string case) has
    // no config.model at all for agent-file-admin.ts's editAgentFile to
    // find and edit; see its own doc comment for why it refuses rather
    // than guessing at that case.
    var modelSection;
    if (typeof cfg.model === 'string') {
      modelSection = '<h3>Model</h3><p class="muted">' + escapeHtml(cfg.model) + '</p>';
    } else {
      var fallbacks = cfg.model.fallbacks || [];
      modelSection =
        '<h3>Model <button type="button" class="edit-btn" id="editModelBtn">Edit</button></h3>' +
        '<dl class="kv" id="modelDisplay">' +
          '<dt>Provider</dt><dd>' + escapeHtml(providerName(cfg.model.provider)) + '</dd>' +
          '<dt>Model</dt><dd>' + escapeHtml(cfg.model.model || '(provider default)') + '</dd>' +
          '<dt>Longest reply</dt><dd>' + escapeHtml(cfg.model.maxTokens != null ? Number(cfg.model.maxTokens).toLocaleString() + ' tokens' : 'The provider' + String.fromCharCode(8217) + 's default') + '</dd>' +
          // Unset is low for OpenAI's reasoning models (core/model-calls/openai-model-call.ts).
          '<dt>Reasoning effort</dt><dd>' + escapeHtml(cfg.model.reasoningEffort ||
            (cfg.model.provider === 'openai' && /^(gpt-[5-9]|o[0-9])/i.test(cfg.model.model || '') ? 'low (default)'
              : REASONING_PROVIDERS.indexOf(cfg.model.provider) !== -1 ? 'The model' + String.fromCharCode(8217) + 's default' : 'Not supported by this provider')) + '</dd>' +
          // When the model is rate-limited, overloaded or down.
          '<dt>If it' + String.fromCharCode(8217) + 's down</dt><dd>' + escapeHtml(fallbacks.length
            ? fallbacks.map(function (f) { return providerName(f.provider) + ' ' + (f.model || ''); }).join(', then ')
            : 'Nothing: the run fails') + '</dd>' +
        '</dl>' +
        editDialogHtml('<h3>Edit model</h3>', '<p>The model this agent uses, and how much it may write and think.</p>',
        '<form class="add-source" id="modelForm" style="display:none">' +
          '<label>Provider' +
            '<select name="provider">' +
              ['openai', 'anthropic', 'gemini', 'meta', 'xai', 'deepseek', 'kimi', 'glm'].map(function (p) {
                return '<option value="' + p + '"' + (p === cfg.model.provider ? ' selected' : '') + '>' + p + '</option>';
              }).join('') +
            '</select>' +
          '</label>' +
          '<label>Model name <span class="hint">(choose Other&hellip; to type a model not in the list)</span>' +
            '<input type="text" name="modelName" value="' + escapeHtml(cfg.model.model || '') + '">' +
          '</label>' +
          '<label>Max tokens <span class="hint">(blank for provider default)</span>' +
            '<input type="number" name="maxTokens" min="1" step="1" value="' + (cfg.model.maxTokens != null ? escapeHtml(cfg.model.maxTokens) : '') + '">' +
          '</label>' +
          '<label id="reasoningEffortField">Reasoning effort <span class="hint">(how much the model thinks before answering: none turns it off, unset uses the model\\\'s default, and low for OpenAI\\\'s reasoning models)</span>' +
            '<select name="reasoningEffort">' +
              ['', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map(function (v) {
                return '<option value="' + v + '"' + (v === (cfg.model.reasoningEffort || '') ? ' selected' : '') + '>' + (v || '(unset)') + '</option>';
              }).join('') +
            '</select>' +
          '</label>' +
          '<label>Fallback model <span class="hint">(answers when this one is rate-limited, overloaded or down' + (fallbacks.length > 1 ? '; this agent has ' + fallbacks.length + ' in its file, the first shown here' : '') + ')</span>' +
            '<span class="fb-row"><select name="fallbackProvider"><option value="">None</option>' +
              ['openai', 'anthropic', 'gemini', 'meta', 'xai', 'deepseek', 'kimi', 'glm'].map(function (p) {
                return '<option value="' + p + '"' + (fallbacks[0] && p === fallbacks[0].provider ? ' selected' : '') + '>' + p + '</option>';
              }).join('') +
            '</select><input type="text" name="fallbackModel" placeholder="Model name" value="' + escapeHtml(fallbacks[0] ? fallbacks[0].model || '' : '') + '"></span>' +
          '</label>' +
          '<div class="error" id="modelError"></div>' +
          '<div class="ed-actions"><button type="button" id="cancelModelBtn" data-dialog-cancel>Cancel</button><button type="submit" class="primary">Save</button></div>' +
        '</form>');
    }

    // Its name and instructions, with Edit beside the name. The name is
    // what people see; the id is fixed (its folder, API address and saved
    // records all use it).
    var agentDialog = editDialogHtml('<h3>Edit agent</h3>', '<p>Its name, and what it reads on every run: who it is and the rules it always follows.</p>',
      '<form class="add-source" id="agentForm" style="display:none">' +
        '<label>Name<input type="text" name="displayName" maxlength="60" placeholder="' + escapeHtml(cfg.name) + '" value="' + escapeHtml(cfg.displayName || '') + '"></label>' +
        '<p class="hint" style="margin:0">Leave it empty to show the id, <code>' + escapeHtml(cfg.name) + '</code>, which stays the same: its API address and saved runs use it.</p>' +
        '<label>Instructions<textarea name="systemPrompt" class="ed-tall">' + escapeHtml(cfg.systemPrompt) + '</textarea></label>' +
        '<div class="error" id="agentFormError"></div>' +
        '<div class="ed-actions"><button type="button" data-dialog-cancel>Cancel</button><button type="submit" class="primary">Save</button></div>' +
      '</form>');
    var mascotTpl = document.getElementById('ovMascot');
    var taskCount = (cfg.skills || []).filter(function (s) { return s.workflow; }).length;
    var toolCount = (cfg.tools || []).length;
    var ruleCount = (cfg.permissions && cfg.permissions.rules ? cfg.permissions.rules.length : 0);
    var guardCount = cfg.guards && cfg.guards.state === 'active' ? cfg.guards.count : 0;
    var packs = cfg.packs || [];
    // Its role (the ready-made agent it was hired from): to the Role section below.
    var packPills = packs.map(function (p) {
      return '<a class="ov-pill strong" href="#ovRole" data-jump="ovRole">' + escapeHtml(p.role || p.name) + (p.sandbox ? ' (Sandbox)' : '') + '</a>';
    }).join('');
    var summaryBar =
      '<div class="ov-bar">' +
        '<div class="ov-bar-stats">' +
          packPills +
          '<a class="ov-pill" data-tab="workflows" href="/agents/config?agent=' + encodeURIComponent(cfg.name) + '&tab=tasks">' + taskCount + (taskCount === 1 ? ' task' : ' tasks') + '</a>' +
          '<a class="ov-pill" data-tab="abilities" href="/agents/config?agent=' + encodeURIComponent(cfg.name) + '&tab=abilities">' + toolCount + (toolCount === 1 ? ' tool' : ' tools') + '</a>' +
          '<a class="ov-pill' + (guardCount ? ' good' : '') + '" data-tab="policies" href="/agents/config?agent=' + encodeURIComponent(cfg.name) + '&tab=policies">' + ruleCount + (ruleCount === 1 ? ' rule' : ' rules') + (guardCount ? ' ' + String.fromCharCode(183) + ' ' + guardCount + (guardCount === 1 ? ' guard' : ' guards') : '') + '</a>' +
        '</div>' +
        '<div class="ov-bar-actions">' +
          // Chat is in the header, Runs is a tab: here, only what's new.
          '<a class="le-btn-dark" data-new-workflow="' + escapeHtml(cfg.name) + '" href="/tasks?new=1&agent=' + encodeURIComponent(cfg.name) + '">+ New task</a>' +
        '</div>' +
      '</div>';
    return '<div class="ov-block"><div class="ov-hero"><div class="ov-hero-text"><div class="ov-hero-title"><h2 class="le-display">' + escapeHtml(cfg.displayName || cfg.name) + '</h2>' +
        '<button type="button" class="edit-btn" id="editAgentBtn">Edit</button></div>' +
        (cfg.systemPrompt ? '<p class="ov-hero-sub">' + escapeHtml(cfg.systemPrompt) + '</p>' : '') + '</div>' + (mascotTpl ? mascotTpl.innerHTML : '') + agentDialog + '</div>' +
      summaryBar +
      // Its role: the ready-made agent it was hired from (filled by setRolePacks).
      '<section class="ov-roles" id="ovRole" hidden></section>' +
      // Its week: what its tool calls did (filled by fillAgentWeek).
      '<div class="ov-week" id="ovWeek"><span class="hint">This week' + String.fromCharCode(8230) + '</span></div>' +
      // Its model and limits side by side under its intro; its workflows
      // under them, all one column.
      '<div class="le-grid ov-settings">' +
      '<section>' + modelSection + '</section>' +
      '<section><h3>Limits <button type="button" class="edit-btn" id="editLimitsBtn">Edit</button></h3>' +
        '<dl class="kv kv-wide" id="limitsDisplay">' +
          '<dt>Model turns per run</dt><dd>' + escapeHtml(cfg.maxTurns) + ' <span class="hint">then the run stops</span></dd>' +
          '<dt>Conversation size</dt><dd>' + escapeHtml(Number(cfg.contextBudgetTokens).toLocaleString()) + ' tokens <span class="hint">older steps are summarised beyond this</span></dd>' +
          '<dt>Skill list size</dt><dd>' + escapeHtml(Number(cfg.skillIndexBudgetTokens).toLocaleString()) + ' tokens <span class="hint">for the names and descriptions of its skills</span></dd>' +
        '</dl>' +
        editDialogHtml('<h3>Edit limits</h3>', '<p>How long a run may go on, and how much of its conversation it keeps.</p>',
        '<form class="add-source" id="limitsForm" style="display:none">' +
          '<label>Model turns per run <span class="hint">(the most model calls in one chat turn or task run; then it stops)</span>' +
            '<input type="number" name="maxTurns" min="1" step="1" value="' + escapeHtml(cfg.maxTurns) + '">' +
          '</label>' +
          '<label>Conversation size <span class="hint">(tokens; beyond this, older steps are summarised)</span>' +
            '<input type="number" name="contextBudgetTokens" min="1" step="1" value="' + escapeHtml(cfg.contextBudgetTokens) + '">' +
          '</label>' +
          '<label>Skill list size <span class="hint">(tokens for the names and descriptions of its skills, which it always reads)</span>' +
            '<input type="number" name="skillIndexBudgetTokens" min="1" step="1" value="' + escapeHtml(cfg.skillIndexBudgetTokens) + '">' +
          '</label>' +
          '<div class="error" id="limitsError"></div>' +
          '<div class="ed-actions"><button type="button" id="cancelLimitsBtn" data-dialog-cancel>Cancel</button><button type="submit" class="primary">Save</button></div>' +
        '</form>') +
      '</section></div></div>' +
      // What it did lately: runs and conversations (filled by loadRecentActivity).
      '<section class="ov-recent" id="ovRecent"><div class="ov-recent-head"><h3>Recent activity</h3></div><p class="hint">Loading' + String.fromCharCode(8230) + '</p></section>';
  }

  // Wires the Instructions / Model / Limits Edit buttons rendered by
  // renderOverviewHtml above — called every time that HTML gets (re)set
  // (renderDetail, refreshOverviewPanel, refreshSkillsDependentPanels),
  // same pattern every other tab's own wireXHandlers already follows.
  // PUT /agents/:name persists via agent-file-admin.ts's editAgentFile
  // (see its own doc comment for why some agents' index.ts files can't
  // be safely edited this way at all — no editModelBtn is rendered for
  // those in the first place) and applies the change live; the response
  // is the freshly-resolved config, so this re-renders the whole
  // Overview panel from it directly instead of a second GET.
  // Advanced > Delete this agent: typing its name enables the button.
  function renderDeleteAgentHtml(cfg) {
    return '<div class="agent-delete">' +
      '<p class="muted" style="margin:0">Deletes <strong>' + escapeHtml(cfg.displayName || cfg.name) + '</strong> and everything in its folder: its instructions, tasks, skills, tools, apps, permission rules, messaging and keys. Its schedules and webhooks stop. Past runs and chats are kept. This can&#39;t be undone.</p>' +
      '<div class="agent-delete-row"><label for="deleteAgentName">Type <code>' + escapeHtml(cfg.name) + '</code> to confirm</label>' +
        '<input id="deleteAgentName" type="text" autocomplete="off" spellcheck="false">' +
        '<button type="button" class="delete-btn" id="deleteAgentBtn" disabled>Delete agent</button></div>' +
      '<p class="hint" id="deleteAgentStatus" style="margin:0"></p></div>';
  }
  // Advanced's jump bar: to one of its parts.
  detail.addEventListener('click', function (ev) {
    var jump = ev.target.closest && ev.target.closest('[data-adv-jump]');
    if (!jump) return;
    var part = detail.querySelector('#' + jump.dataset.advJump);
    if (part) part.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  function wireDeleteAgent(name) {
    var input = detail.querySelector('#deleteAgentName');
    var btn = detail.querySelector('#deleteAgentBtn');
    var status = detail.querySelector('#deleteAgentStatus');
    if (!input || !btn) return;
    input.addEventListener('input', function () { btn.disabled = input.value.trim() !== name; });
    btn.addEventListener('click', function () {
      if (input.value.trim() !== name) return;
      btn.disabled = true;
      input.disabled = true;
      status.className = 'hint';
      status.textContent = 'Deleting' + String.fromCharCode(8230);
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name), { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: name }) })
        .then(function (r) {
          if (!r.ok) throw new Error((r.body && r.body.error) || 'Could not delete it.');
          location.href = '/agents';
        })
        .catch(function (err) {
          status.className = 'hint status-error';
          status.textContent = err.message;
          input.disabled = false;
          btn.disabled = input.value.trim() !== name;
        });
    });
  }

  function wireOverviewHandlers(name) {
    // Overview's edit buttons: the agent (by its name), its model above its
    // workflows, its limits below them.
    var overviewPanel = detail;
    if (!overviewPanel) return;

    // Edit agent: its name and instructions, saved together.
    var editAgentBtn = overviewPanel.querySelector('#editAgentBtn');
    if (editAgentBtn) {
      var agentForm = overviewPanel.querySelector('#agentForm');
      var agentFormError = overviewPanel.querySelector('#agentFormError');
      editAgentBtn.addEventListener('click', function () {
        agentForm.style.display = '';
        openEditDialog(agentForm);
        agentForm.querySelector('input').select();
      });
      agentForm.querySelector('[data-dialog-cancel]').addEventListener('click', function () {
        agentForm.style.display = 'none';
        agentFormError.textContent = '';
      });
      agentForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        agentFormError.textContent = '';
        var submitBtn = agentForm.querySelector('button[type="submit"]');
        submitBtn.disabled = true;
        fetch('/agents/' + encodeURIComponent(name), {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            displayName: agentForm.querySelector('input[name="displayName"]').value,
            systemPrompt: agentForm.querySelector('textarea[name="systemPrompt"]').value,
          }),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (result) {
            if (!result.ok) throw new Error(result.body.error || 'request failed');
            currentCfg = result.body;
            paintOverview(result.body);
            fillOverviewCards(currentName);
            wireOverviewHandlers(name);
            leShell.setDisplayName(name, result.body.displayName || '');
          })
          .catch(function (err) {
            agentFormError.textContent = err.message;
            submitBtn.disabled = false;
          });
      });
    }

    var editModelBtn = overviewPanel.querySelector('#editModelBtn');
    if (editModelBtn) {
      var modelDisplay = overviewPanel.querySelector('#modelDisplay');
      var modelForm = overviewPanel.querySelector('#modelForm');
      var modelError = overviewPanel.querySelector('#modelError');

      // Only OpenAI and Anthropic models take a reasoning effort: the
      // field shows for those, and is cleared for any other provider so
      // it's never saved with one.
      var providerSelect = modelForm.querySelector('select[name="provider"]');
      var reasoningField = modelForm.querySelector('#reasoningEffortField');
      function syncReasoningField() {
        var supported = REASONING_PROVIDERS.indexOf(providerSelect.value) !== -1;
        reasoningField.style.display = supported ? '' : 'none';
        if (!supported) reasoningField.querySelector('select').value = '';
      }
      providerSelect.addEventListener('change', syncReasoningField);
      editModelBtn.addEventListener('click', function () {
        syncReasoningField();
        modelForm.style.display = '';
        openEditDialog(modelForm);
        // Only providers with a key saved can be chosen; the agent's
        // current one stays selectable either way. Then the model dropdown.
        var currentProvider = modelForm.querySelector('select[name="provider"] option[selected]');
        leShell.loadProviderKeys().then(function (keys) {
          leShell.applyProviderKeys(modelForm, keys, currentProvider && currentProvider.value);
          leShell.wireModelPicker(modelForm);
        });
      });
      overviewPanel.querySelector('#cancelModelBtn').addEventListener('click', function () {
        modelForm.style.display = 'none';
        modelDisplay.style.display = '';
        editModelBtn.style.display = '';
        modelError.textContent = '';
      });
      modelForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        modelError.textContent = '';
        var data = new FormData(modelForm);
        var submitBtn = modelForm.querySelector('button[type="submit"]');
        submitBtn.disabled = true;
        var body = { model: { provider: data.get('provider') } };
        var modelName = data.get('modelName');
        if (modelName && modelName.trim()) body.model.model = modelName;
        var maxTokens = data.get('maxTokens');
        if (maxTokens && String(maxTokens).trim()) body.model.maxTokens = parseInt(maxTokens, 10);
        var reasoningEffort = data.get('reasoningEffort');
        if (reasoningEffort) body.model.reasoningEffort = reasoningEffort;
        // The fallback, only when it changed (so more than one, set in the
        // agent's file, stays as it is).
        var was = (currentCfg && currentCfg.model && currentCfg.model.fallbacks || [])[0] || { provider: '', model: '' };
        var fbProvider = String(data.get('fallbackProvider') || '');
        var fbModel = String(data.get('fallbackModel') || '').trim();
        if (fbProvider !== (was.provider || '') || (fbProvider && fbModel !== (was.model || ''))) {
          body.model.fallbacks = fbProvider ? [{ provider: fbProvider, model: fbModel || undefined }] : null;
        }
        fetchJsonRetryOnce('/agents/' + encodeURIComponent(name), {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
          .then(function (result) {
            if (!result.ok) throw new Error(result.body.error || 'request failed');
            currentCfg = result.body;
            paintOverview(result.body);
            fillOverviewCards(currentName);
            wireOverviewHandlers(name);
          })
          .catch(function (err) {
            modelError.textContent = err.message;
            submitBtn.disabled = false;
          });
      });
    }

    var editLimitsBtn = overviewPanel.querySelector('#editLimitsBtn');
    if (editLimitsBtn) {
      var limitsDisplay = overviewPanel.querySelector('#limitsDisplay');
      var limitsForm = overviewPanel.querySelector('#limitsForm');
      var limitsError = overviewPanel.querySelector('#limitsError');

      editLimitsBtn.addEventListener('click', function () {
        limitsForm.style.display = '';
        openEditDialog(limitsForm);
      });
      overviewPanel.querySelector('#cancelLimitsBtn').addEventListener('click', function () {
        limitsForm.style.display = 'none';
        limitsDisplay.style.display = '';
        editLimitsBtn.style.display = '';
        limitsError.textContent = '';
      });
      limitsForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        limitsError.textContent = '';
        var data = new FormData(limitsForm);
        var submitBtn = limitsForm.querySelector('button[type="submit"]');
        submitBtn.disabled = true;
        var body = {
          maxTurns: Number(data.get('maxTurns')),
          contextBudgetTokens: Number(data.get('contextBudgetTokens')),
          skillIndexBudgetTokens: Number(data.get('skillIndexBudgetTokens')),
        };
        fetch('/agents/' + encodeURIComponent(name), {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (result) {
            if (!result.ok) throw new Error(result.body.error || 'request failed');
            currentCfg = result.body;
            paintOverview(result.body);
            fillOverviewCards(currentName);
            wireOverviewHandlers(name);
          })
          .catch(function (err) {
            limitsError.textContent = err.message;
            submitBtn.disabled = false;
          });
      });
    }
  }`
