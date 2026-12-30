// Shared edit dialog and Agent Setup/Overview tab.
export const overviewScript: string = `  // An edit form in a dialog, written in place, so its handlers find its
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

  function closeEditDialog(form) {
    var dialog = form && form.closest('dialog.edit-dialog');
    if (dialog && dialog.open) dialog.close();
  }

  // Overview: its intro, its model and limits; its workflows under them.
  function paintOverview(cfg) {
    var o = detail.querySelector('[data-tab-panel="overview"]');
    if (o) o.innerHTML = renderOverviewHtml(cfg);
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
    var agentDialog = editDialogHtml('<h3>Edit agent</h3>', '<p>Its name, Space, and what it reads on every run: who it is and the rules it always follows.</p>',
      '<form class="add-source" id="agentForm" style="display:none">' +
        '<label>Name<input type="text" name="displayName" maxlength="60" placeholder="' + escapeHtml(cfg.name) + '" value="' + escapeHtml(cfg.displayName || '') + '"></label>' +
        '<p class="hint" style="margin:0">Leave it empty to show the id, <code>' + escapeHtml(cfg.name) + '</code>, which stays the same: its API address and saved runs use it.</p>' +
        '<label>Space<select name="space" id="agentSpaceSelect"><option value="default">Default</option></select></label>' +
        '<label>System prompt<textarea name="systemPrompt" class="ed-tall">' + escapeHtml(cfg.systemPrompt) + '</textarea></label>' +
        '<div class="error" id="agentFormError"></div>' +
        '<div class="ed-actions"><button type="button" data-dialog-cancel>Cancel</button><button type="submit" class="primary">Save</button></div>' +
      '</form>');
    var dupDialog = editDialogHtml('<h3>Duplicate agent</h3>', '<p>Copies connected apps, custom tools, skills, hooks and guardrails into a new focused agent with its own Evaluate &amp; Self-Improve loop.</p>',
      '<form class="add-source" id="dupAgentForm" style="display:none">' +
        '<label>New agent name<input type="text" name="displayName" maxlength="60" required value="' + escapeHtml((cfg.displayName || cfg.name) + ' copy') + '"></label>' +
        '<label>ID <span class="hint">(lowercase letters, numbers and hyphens)</span><input type="text" name="name" maxlength="40" pattern="[a-z0-9]+(-[a-z0-9]+)*" required autocapitalize="off" spellcheck="false" value="' + escapeHtml(cfg.name.slice(0, 34) + '-copy') + '"></label>' +
        '<label>Space<select name="space" id="dupSpaceSelect"><option value="default">Default</option></select></label>' +
        '<label>System prompt <span class="hint">(who this copy is: change it for its role)</span><textarea name="systemPrompt" class="ed-tall">' + escapeHtml(cfg.systemPrompt) + '</textarea></label>' +
        '<div class="error" id="dupAgentError"></div>' +
        '<div class="ed-actions"><button type="button" data-dialog-cancel>Cancel</button><button type="submit" class="primary">Duplicate &amp; Evaluate ' + String.fromCharCode(8594) + '</button></div>' +
      '</form>');
    var mascotTpl = document.getElementById('ovMascot');
    var runnableSkills = (cfg.skills || []).filter(function (s) { return s && s.name && s.name !== 'main'; });
    var skillCount = runnableSkills.length;
    function defaultTaskPromptOf(c) {
      var sp = String((c && c.systemPrompt) || '');
      var lines = sp.split(String.fromCharCode(10));
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (line.indexOf('Job:') === 0) {
          var goal = line.slice(4).trim();
          if (goal) return goal;
        }
      }
      if (runnableSkills.length === 1) {
        var s = runnableSkills[0];
        var desc = String(s.description || '').split(String.fromCharCode(10)).join(' ').trim();
        return 'Use the "' + s.name + '" skill' + (desc ? ': ' + desc : '.');
      }
      return '';
    }
    var defaultPrompt = defaultTaskPromptOf(cfg);
    function skillChipsRow(targetId, mode) {
      if (!runnableSkills.length) return '';
      return '<div class="ov-skill-chips"><span class="ov-skill-chips-label">Use skill:</span>' +
        runnableSkills.map(function (s) {
          var desc = String(s.description || '').split(String.fromCharCode(10)).join(' ').trim();
          var text = mode === 'webhook'
            ? ('Use the "' + s.name + '" skill to handle this event.')
            : ('Use the "' + s.name + '" skill' + (desc ? ': ' + desc : '.'));
          return '<button type="button" class="ov-skill-chip" data-skill-target="' + targetId + '" data-skill-prompt="' + escapeHtml(text) + '" title="' + escapeHtml(desc || s.name) + '">' + escapeHtml(s.name) + '</button>';
        }).join('') + '</div>';
    }
    var toolCount = (cfg.tools || []).length;
    var ruleCount = (cfg.permissions && cfg.permissions.rules ? cfg.permissions.rules.length : 0);
    var guardCount = cfg.guards && cfg.guards.state === 'active' ? cfg.guards.count : 0;
    var summaryBar =
      '<div class="ov-bar">' +
        '<div class="ov-bar-stats">' +
          '<a class="ov-pill" data-tab="skills" href="/agents/config?agent=' + encodeURIComponent(cfg.name) + '&tab=skills">' + skillCount + (skillCount === 1 ? ' skill' : ' skills') + '</a>' +
          '<a class="ov-pill" data-tab="tools" href="/agents/config?agent=' + encodeURIComponent(cfg.name) + '&tab=tools">' + toolCount + (toolCount === 1 ? ' tool' : ' tools') + '</a>' +
          '<a class="ov-pill' + (guardCount ? ' good' : '') + '" data-tab="guardrails" href="/agents/config?agent=' + encodeURIComponent(cfg.name) + '&tab=guardrails">' + ruleCount + (ruleCount === 1 ? ' rule' : ' rules') + (guardCount ? ' ' + String.fromCharCode(183) + ' ' + guardCount + (guardCount === 1 ? ' guard' : ' guards') : '') + '</a>' +
        '</div>' +
        '<div class="ov-bar-actions">' +
          '<a class="le-btn-dark" data-tab="evaluate" href="/agents/config?agent=' + encodeURIComponent(cfg.name) + '&tab=evaluate">Evaluate &amp; test ' + String.fromCharCode(8594) + '</a>' +
        '</div>' +
      '</div>';
    return '<div class="ov-block"><div class="ov-hero"><div class="ov-hero-text"><div class="ov-hero-title"><h2 class="le-display">' + escapeHtml(cfg.displayName || cfg.name) + '</h2>' +
        '<button type="button" class="edit-btn" id="editAgentBtn">Edit</button>' +
        '<button type="button" class="edit-btn" id="dupAgentBtn" title="Copy this agent with its apps, tools and guardrails into a new agent">Duplicate</button></div>' +
        (cfg.systemPrompt ? '<p class="ov-hero-sub">' + escapeHtml(cfg.systemPrompt) + '</p>' : '') + '</div>' + (mascotTpl ? mascotTpl.innerHTML : '') + agentDialog + dupDialog + '</div>' +
      summaryBar +
      // How this agent runs: always visible on Setup (Run now, Schedules, Webhooks, Messaging Channels & API).
      '<section class="ov-run-card" id="ovSchedules" data-default-prompt="' + escapeHtml(defaultPrompt) + '">' +
        '<div class="ov-run-head">' +
          '<div><h3>How this agent runs</h3><p class="hint" style="margin:2px 0 0">Give this agent a task on demand, schedule recurring jobs, or trigger it from webhooks, messaging, or API.</p></div>' +
          '<div class="ov-role-actions">' +
            '<button type="button" class="primary" id="ovRunNowToggle">Run now</button>' +
            '<button type="button" id="ovAddSchedToggle">+ Add schedule</button>' +
            '<button type="button" id="ovAddWebhookToggle">+ Add webhook</button>' +
          '</div>' +
        '</div>' +
        '<form class="ov-run-form" id="ovRunNowForm" hidden>' +
          '<label class="ov-run-label"><span>Task prompt for this run</span>' +
            '<textarea class="ov-run-textarea" id="ovRunNowInput" rows="2" placeholder="Describe the task for this run (e.g. Triage order #4821 refund, or summarize yesterday' + String.fromCharCode(39) + 's tickets). Leave blank only if this agent pulls its own work.">' + escapeHtml(defaultPrompt) + '</textarea>' +
          '</label>' +
          skillChipsRow('ovRunNowInput', 'run') +
          '<div class="ov-run-row">' +
            '<span class="hint">Tip: Cmd/Ctrl + Enter to run</span>' +
            '<span style="flex:1"></span>' +
            '<button type="submit" class="primary" id="ovRunNowGo">Start run</button>' +
          '</div>' +
          '<div id="ovRunNowOut" class="ov-run-out" hidden></div>' +
        '</form>' +
        '<form class="ov-run-form" id="ovAddSchedForm" hidden>' +
          '<div class="ov-run-grid">' +
            '<label><span>Repeat</span><select id="ovSchedEvery">' +
              '<option value="30m">Every 30 minutes</option>' +
              '<option value="1h">Every hour</option>' +
              '<option value="6h">Every 6 hours</option>' +
              '<option value="1d" selected>Every day</option>' +
              '<option value="7d">Every week</option>' +
            '</select></label>' +
            '<label id="ovSchedAtWrap"><span>Time (optional, 24h)</span><input type="text" id="ovSchedAt" value="09:00" placeholder="09:00"></label>' +
            '<label><span>Schedule label</span><input type="text" id="ovSchedName" placeholder="e.g. Morning ticket digest"></label>' +
          '</div>' +
          '<label class="ov-run-label"><span>Task prompt for each run</span><input type="text" id="ovSchedMsg" value="' + escapeHtml(defaultPrompt) + '" placeholder="e.g. Summarize yesterday' + String.fromCharCode(39) + 's open tickets and highlight urgent escalations"></label>' +
          skillChipsRow('ovSchedMsg', 'schedule') +
          '<div class="ov-run-row">' +
            '<label class="http-tool-inline-label" id="ovSchedNotifyWrap"><input type="checkbox" id="ovSchedNotify" checked> Send result to connected messaging channel</label>' +
            '<span style="flex:1"></span>' +
            '<button type="button" id="ovAddSchedCancel">Cancel</button>' +
            '<button type="submit" class="primary" id="ovAddSchedSave">Save schedule</button>' +
          '</div>' +
          '<p class="error" id="ovSchedErr" style="margin:0" hidden></p>' +
        '</form>' +
        '<form class="ov-run-form" id="ovAddWebhookForm" hidden>' +
          '<div class="ov-run-grid">' +
            '<label><span>Webhook label</span><input type="text" id="ovWhName" placeholder="e.g. Stripe disputes"></label>' +
            '<label><span>Signature check (optional)</span><select id="ovWhSender"><option value="">URL token only</option><option value="stripe">Stripe</option><option value="github">GitHub</option><option value="shopify">Shopify</option><option value="standard">Standard Webhooks (Svix)</option></select></label>' +
            '<label id="ovWhSecretWrap" hidden><span>Signing secret</span><input type="password" id="ovWhSecret" placeholder="whsec_..."></label>' +
          '</div>' +
          '<label class="ov-run-label"><span>Task prompt for incoming events (optional)</span><input type="text" id="ovWhPrompt" placeholder="e.g. Draft chargeback evidence for dispute {{data.object.id}} using our refund-policy skill"></label>' +
          skillChipsRow('ovWhPrompt', 'webhook') +
          '<div class="ov-run-row">' +
            '<label class="http-tool-inline-label"><input type="checkbox" id="ovWhNotify" checked> Send result to connected messaging channel</label>' +
            '<span style="flex:1"></span>' +
            '<button type="button" id="ovAddWhCancel">Cancel</button>' +
            '<button type="submit" class="primary" id="ovAddWhSave">Create webhook URL</button>' +
          '</div>' +
          '<p class="error" id="ovWhErr" style="margin:0" hidden></p>' +
        '</form>' +
        '<div class="ov-run-out" id="ovWebhookNew" hidden></div>' +
        '<div id="ovSchedList"><p class="hint" style="margin:0">Loading schedules' + String.fromCharCode(8230) + '</p></div>' +
        '<div id="ovWebhookList"></div>' +
        '<div class="ov-run-foot" id="ovChannelsSummary">' +
          '<span class="hint">Checking messaging channels' + String.fromCharCode(8230) + '</span>' +
        '</div>' +
      '</section>' +
      // Model and limits side by side under its intro.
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
          '<label>Model turns per run <span class="hint">(the most model calls in one chat turn or scheduled run; then it stops)</span>' +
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
      '</section>' + answerFormatHtml(cfg.outputSchema) + '</div></div>';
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
      '<p class="muted" style="margin:0">Deletes <strong>' + escapeHtml(cfg.displayName || cfg.name) + '</strong> and everything in its folder: its instructions, skills, tools, apps, permission rules, messaging and keys. Its schedules and webhooks stop. Past runs and chats are kept. This can&#39;t be undone.</p>' +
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
    var dupAgentBtn = overviewPanel.querySelector('#dupAgentBtn');
    if (dupAgentBtn) {
      var dupForm = overviewPanel.querySelector('#dupAgentForm');
      var dupError = overviewPanel.querySelector('#dupAgentError');
      var dupSpaceSelect = dupForm.querySelector('select[name="space"]');
      var dupDisplay = dupForm.querySelector('input[name="displayName"]');
      var dupId = dupForm.querySelector('input[name="name"]');
      var dupIdTouched = false;
      function slugDup(s) {
        return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 38).replace(/-+$/g, '');
      }
      dupDisplay.addEventListener('input', function () {
        if (!dupIdTouched) dupId.value = slugDup(dupDisplay.value);
      });
      dupId.addEventListener('input', function () { dupIdTouched = Boolean(dupId.value.trim()); });
      function openDupDialog() {
        dupError.textContent = '';
        if (dupSpaceSelect) {
          fetch('/spaces', { headers: { accept: 'application/json' } })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (data) {
              var list = (data && data.spaces) || [{ id: 'default', name: 'Default' }];
              var curSp = (data && data.agentSpaces && data.agentSpaces[name]) || 'default';
              dupSpaceSelect.innerHTML = list.map(function (s) {
                return '<option value="' + escapeHtml(s.id) + '"' + (s.id === curSp ? ' selected' : '') + '>' + escapeHtml(s.name) + '</option>';
              }).join('');
            })
            .catch(function () {});
        }
        dupForm.style.display = '';
        openEditDialog(dupForm);
        dupDisplay.select();
      }
      dupAgentBtn.addEventListener('click', openDupDialog);
      if (new URLSearchParams(location.search).get('duplicate') === '1') {
        var cleanQ = new URLSearchParams(location.search);
        cleanQ.delete('duplicate');
        try { history.replaceState(null, '', location.pathname + (cleanQ.toString() ? '?' + cleanQ.toString() : '')); } catch (e) {}
        setTimeout(openDupDialog, 30);
      }
      dupForm.querySelector('[data-dialog-cancel]').addEventListener('click', function () {
        dupForm.style.display = 'none';
        dupError.textContent = '';
      });
      dupForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        dupError.textContent = '';
        var btn = dupForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        btn.textContent = 'Duplicating' + String.fromCharCode(8230);
        fetch('/agents/' + encodeURIComponent(name) + '/duplicate', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: dupId.value.trim(),
            displayName: dupDisplay.value.trim(),
            systemPrompt: dupForm.querySelector('textarea[name="systemPrompt"]').value,
            space: dupSpaceSelect ? dupSpaceSelect.value : undefined,
          }),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not duplicate agent');
            location.href = (res.body && res.body.evaluateUrl) || ('/agents/config?agent=' + encodeURIComponent(res.body.name) + '&tab=evaluate');
          })
          .catch(function (err) {
            dupError.textContent = err.message || 'Could not duplicate agent';
            btn.disabled = false;
            btn.innerHTML = 'Duplicate &amp; Evaluate &rarr;';
          });
      });
    }
    if (editAgentBtn) {
      var agentForm = overviewPanel.querySelector('#agentForm');
      var agentFormError = overviewPanel.querySelector('#agentFormError');
      var spaceSelect = agentForm.querySelector('select[name="space"]');
      var originalSpace = 'default';
      editAgentBtn.addEventListener('click', function () {
        if (spaceSelect) {
          fetch('/spaces', { headers: { accept: 'application/json' } })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (data) {
              var list = (data && data.spaces) || [{ id: 'default', name: 'Default' }];
              originalSpace = (data && data.agentSpaces && data.agentSpaces[name]) || 'default';
              spaceSelect.innerHTML = list.map(function (s) {
                return '<option value="' + escapeHtml(s.id) + '"' + (s.id === originalSpace ? ' selected' : '') + '>' + escapeHtml(s.name) + '</option>';
              }).join('');
            })
            .catch(function () {});
        }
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
        var nextSpace = spaceSelect ? spaceSelect.value : originalSpace;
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
            if (nextSpace && nextSpace !== originalSpace) {
              return fetch('/agents/' + encodeURIComponent(name) + '/space', {
                method: 'PUT',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ space: nextSpace }),
              })
                .then(function (r2) { return r2.json().then(function (j2) { return { ok: r2.ok, body: j2 }; }); })
                .then(function (res2) {
                  if (!res2.ok) throw new Error((res2.body && res2.body.error) || 'Could not move agent to space');
                  if (leShell.setAgentSpaceLocal) leShell.setAgentSpaceLocal(name, nextSpace);
                  if (leShell.setSpace) leShell.setSpace(nextSpace);
                  return result;
                });
            }
            return result;
          })
          .then(function (result) {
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

    wireAnswerFormat(name);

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
  }

  // How this agent runs: Run now, Add/Pause/Resume/Remove schedules, and Messaging channel summary.
  function loadOverviewSchedules(name) {
    var card = detail.querySelector('#ovSchedules');
    if (!card) return;
    var listBox = card.querySelector('#ovSchedList');
    var chBox = card.querySelector('#ovChannelsSummary');

    // Wire Run now & + Add schedule once per render
    if (card.dataset.wired !== name) {
      card.dataset.wired = name;
      var runToggle = card.querySelector('#ovRunNowToggle');
      var runForm = card.querySelector('#ovRunNowForm');
      var runInput = card.querySelector('#ovRunNowInput');
      var runGo = card.querySelector('#ovRunNowGo');
      var runOut = card.querySelector('#ovRunNowOut');
      var addToggle = card.querySelector('#ovAddSchedToggle');
      var addForm = card.querySelector('#ovAddSchedForm');
      var whToggle = card.querySelector('#ovAddWebhookToggle');
      var whForm = card.querySelector('#ovAddWebhookForm');
      var whSender = card.querySelector('#ovWhSender');
      var whSecretWrap = card.querySelector('#ovWhSecretWrap');
      var whSecret = card.querySelector('#ovWhSecret');
      var whName = card.querySelector('#ovWhName');
      var whPrompt = card.querySelector('#ovWhPrompt');
      var whNotify = card.querySelector('#ovWhNotify');
      var whErr = card.querySelector('#ovWhErr');
      var whSave = card.querySelector('#ovAddWhSave');
      var whCancel = card.querySelector('#ovAddWhCancel');
      var whNewBox = card.querySelector('#ovWebhookNew');
      var everySel = card.querySelector('#ovSchedEvery');
      var atWrap = card.querySelector('#ovSchedAtWrap');
      var atInput = card.querySelector('#ovSchedAt');
      var nameInput = card.querySelector('#ovSchedName');
      var msgInput = card.querySelector('#ovSchedMsg');
      var notifyCb = card.querySelector('#ovSchedNotify');
      var notifyWrap = card.querySelector('#ovSchedNotifyWrap');
      var errEl = card.querySelector('#ovSchedErr');
      var saveBtn = card.querySelector('#ovAddSchedSave');
      var cancelBtn = card.querySelector('#ovAddSchedCancel');
      card._editingSchedId = null;

      function resetSchedForm() {
        card._editingSchedId = null;
        addForm.reset();
        atInput.value = '09:00';
        msgInput.value = card.getAttribute('data-default-prompt') || '';
        atWrap.hidden = false;
        if (notifyWrap) notifyWrap.hidden = false;
        saveBtn.textContent = 'Save schedule';
        errEl.hidden = true;
      }

      card.addEventListener('click', function (ev) {
        var chip = ev.target.closest && ev.target.closest('[data-skill-target]');
        if (!chip) return;
        var target = card.querySelector('#' + chip.getAttribute('data-skill-target'));
        if (!target) return;
        target.value = chip.getAttribute('data-skill-prompt') || '';
        target.focus();
        if (typeof target.setSelectionRange === 'function') {
          var len = target.value.length;
          target.setSelectionRange(len, len);
        }
      });

      runInput.addEventListener('keydown', function (ev) {
        if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') {
          ev.preventDefault();
          if (!runGo.disabled) runForm.requestSubmit ? runForm.requestSubmit() : runGo.click();
        }
      });

      runToggle.addEventListener('click', function () {
        runForm.hidden = !runForm.hidden;
        if (!runForm.hidden) {
          addForm.hidden = true;
          whForm.hidden = true;
          if (!runInput.value.trim()) runInput.value = card.getAttribute('data-default-prompt') || '';
          runInput.focus();
        }
      });
      addToggle.addEventListener('click', function () {
        var wasOpen = !addForm.hidden && !card._editingSchedId;
        resetSchedForm();
        addForm.hidden = wasOpen;
        if (!addForm.hidden) { runForm.hidden = true; whForm.hidden = true; msgInput.focus(); }
      });
      whToggle.addEventListener('click', function () {
        whForm.hidden = !whForm.hidden;
        if (!whForm.hidden) { runForm.hidden = true; addForm.hidden = true; whName.focus(); }
      });
      whCancel.addEventListener('click', function () { whForm.hidden = true; whErr.hidden = true; });
      whSender.addEventListener('change', function () { whSecretWrap.hidden = !whSender.value; });
      cancelBtn.addEventListener('click', function () { addForm.hidden = true; resetSchedForm(); });

      whForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        whErr.hidden = true;
        var payload = { name: whName.value.trim() || (name + ' webhook'), result_to_chat: whNotify.checked };
        if (whPrompt && whPrompt.value.trim()) payload.prompt = whPrompt.value.trim();
        if (whSender.value) {
          if (!whSecret.value.trim()) { whErr.textContent = 'Paste the signing secret for ' + whSender.value + '.'; whErr.hidden = false; return; }
          payload.verify = { sender: whSender.value, secret: whSecret.value.trim() };
        }
        whSave.disabled = true;
        whSave.textContent = 'Creating' + String.fromCharCode(8230);
        fetch('/agents/' + encodeURIComponent(name) + '/webhooks', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not create webhook');
            var fullUrl = location.origin + res.body.hookPath;
            whNewBox.hidden = false;
            whNewBox.innerHTML = '<strong>Webhook URL created (shown once ' + String.fromCharCode(8212) + ' copy now):</strong>' +
              '<div class="ov-run-row" style="margin-top:6px"><input type="text" readonly value="' + escapeHtml(fullUrl) + '" style="font-family:var(--font-mono);font-size:12px">' +
              '<button type="button" id="ovWhCopyBtn">Copy URL</button></div>';
            var copyBtn = whNewBox.querySelector('#ovWhCopyBtn');
            if (copyBtn) copyBtn.addEventListener('click', function () {
              if (navigator.clipboard) navigator.clipboard.writeText(fullUrl);
              copyBtn.textContent = 'Copied!';
            });
            whForm.reset();
            whSecretWrap.hidden = true;
            whForm.hidden = true;
            loadOverviewSchedules(name);
          })
          .catch(function (err) {
            whErr.textContent = err.message || 'Could not create webhook';
            whErr.hidden = false;
          })
          .finally(function () {
            whSave.disabled = false;
            whSave.textContent = 'Create webhook URL';
          });
      });
      everySel.addEventListener('change', function () {
        var days = everySel.value === '1d' || everySel.value === '7d';
        atWrap.hidden = !days;
      });

      runForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var prompt = runInput.value.trim();
        runGo.disabled = true;
        runGo.textContent = 'Running' + String.fromCharCode(8230);
        runOut.hidden = false;
        runOut.innerHTML = '<p class="hint" style="margin:0">Running agent' + String.fromCharCode(8230) + '</p>';
        var runPayload = prompt ? { source: 'console', wait: true, prompt: prompt } : { source: 'console', wait: true };
        var runUrl = '/agents/' + encodeURIComponent(name) + '/run';
        fetch(runUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-loopengine-console': '1' },
          body: JSON.stringify(runPayload),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error((res.body && res.body.error) || 'Run failed');
            var b = res.body || {};
            var text = b.text || b.reply || '';
            var inboxHref = b.runId ? ('/inbox?item=' + encodeURIComponent(b.runId)) : ('/inbox?agent=' + encodeURIComponent(name));
            var badge = b.pending
              ? '<p style="margin:0 0 6px"><span class="le-pill warn">Waiting for approval</span> <a href="' + inboxHref + '">Review in Inbox ' + String.fromCharCode(8594) + '</a></p>'
              : (b.running ? '<p style="margin:0 0 6px"><span class="le-pill accent">Running in background</span> <a href="' + inboxHref + '">Watch in Inbox ' + String.fromCharCode(8594) + '</a></p>' : '');
            var traceLink = b.runId ? '<button type="button" class="ag-trace-btn" id="ovRunTraceBtn">View trace</button> ' + String.fromCharCode(183) + ' ' : '';
            runOut.innerHTML =
              badge +
              (text ? '<div class="markdown-body">' + renderMarkdownPreview(text) + '</div>' : (badge ? '' : '<p class="hint" style="margin:0">Run completed.</p>')) +
              '<p class="hint" style="margin:8px 0 0;display:flex;align-items:center;gap:8px;flex-wrap:wrap">' + traceLink + '<a href="' + inboxHref + '">Rate &amp; review in Inbox ' + String.fromCharCode(8594) + '</a> ' + String.fromCharCode(183) + ' <a data-tab="runs" href="/agents/config?agent=' + encodeURIComponent(name) + '&tab=runs">All Runs</a></p>';
            var trBtn = runOut.querySelector('#ovRunTraceBtn');
            if (trBtn && b.runId) trBtn.addEventListener('click', function () {
              if (typeof openAgentRunTrace === 'function') openAgentRunTrace(name, b.runId, 'main');
            });
            fillOverviewCards(name);
          })
          .catch(function (err) {
            runOut.innerHTML = '<p class="error" style="margin:0">' + escapeHtml(err.message || 'Run failed') + '</p>';
          })
          .finally(function () {
            runGo.disabled = false;
            runGo.textContent = 'Start run';
          });
      });

      addForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        errEl.hidden = true;
        var every = everySel.value;
        var sched = { every: every };
        if ((every === '1d' || every === '7d') && atInput.value.trim()) sched.at = atInput.value.trim();
        var message = msgInput.value.trim();
        var editingId = card._editingSchedId;
        saveBtn.disabled = true;
        saveBtn.textContent = 'Saving' + String.fromCharCode(8230);
        var url = editingId
          ? ('/schedules/' + encodeURIComponent(editingId))
          : ('/agents/' + encodeURIComponent(name) + '/schedules');
        var method = editingId ? 'PUT' : 'POST';
        var schedBody = editingId
          ? { task_name: nameInput.value.trim() || ('Scheduled (' + every + ')'), schedule: sched, prompt: message, result_to_chat: notifyCb.checked }
          : { task_name: nameInput.value.trim() || ('Scheduled (' + every + ')'), schedule: sched, result_to_chat: notifyCb.checked };
        if (!editingId && message) schedBody.prompt = message;
        fetch(url, {
          method: method,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(schedBody),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not save schedule');
            resetSchedForm();
            addForm.hidden = true;
            loadOverviewSchedules(name);
          })
          .catch(function (err) {
            errEl.textContent = err.message || 'Could not save schedule';
            errEl.hidden = false;
          })
          .finally(function () {
            saveBtn.disabled = false;
            saveBtn.textContent = card._editingSchedId ? 'Save changes' : 'Save schedule';
          });
      });
      // Fallback for agents whose systemPrompt doesn't start with a "Job:" line:
      // pull the linked Context Job from /eval-seed so Run now & Add schedule still pre-fill.
      if (!card.getAttribute('data-default-prompt')) {
        fetch('/agents/' + encodeURIComponent(name) + '/eval-seed', { headers: { accept: 'application/json' } })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (d) {
            if (currentName !== name || !d || !Array.isArray(d.contextJobs) || !d.contextJobs.length) return;
            var cj = d.contextJobs[0];
            var fallback = cj.skill ? ('Use the "' + cj.skill + '" skill: ' + cj.name) : String(cj.name || '').trim();
            if (!fallback) return;
            card.setAttribute('data-default-prompt', fallback);
            if (runInput && !runInput.value.trim()) runInput.value = fallback;
            if (msgInput && !msgInput.value.trim() && !card._editingSchedId) msgInput.value = fallback;
          })
          .catch(function () {});
      }
    }

    // Load schedules
    if (card._schedPollTimer) { clearTimeout(card._schedPollTimer); card._schedPollTimer = null; }
    fetch('/agents/' + encodeURIComponent(name) + '/schedules', { headers: { accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (currentName !== name || !listBox) return;
        var tasks = ((data && data.tasks) || []).filter(function (t) { return t.status !== 'cancelled'; });
        if (!tasks.length) {
          listBox.innerHTML = '<p class="hint" style="margin:0">No timer set yet ' + String.fromCharCode(8212) + ' runs on demand via Chat, Run now, Messaging, or API. Click <strong>+ Add schedule</strong> to run automatically.</p>';
          return;
        }
        var tasksById = {};
        var runningMarks = card._runningSchedIds || {};
        var anyBusy = false;
        var justFinished = false;
        listBox.innerHTML = tasks.map(function (t) {
          tasksById[t.task_id] = t;
          var isPaused = t.status === 'paused';
          var isRunning = t.status === 'running';
          var isWaiting = t.status === 'awaiting_approval';
          var isLive = t.status === 'scheduled' || isRunning;
          var mark = runningMarks[t.task_id];
          var isStarting = false;
          if (mark) {
            var lastRunMs = t.last_run_at ? Date.parse(t.last_run_at) : 0;
            if (isRunning) {
              runningMarks[t.task_id] = 'seen';
            } else if (mark === 'seen' || isWaiting || (typeof mark === 'number' && ((lastRunMs && lastRunMs >= mark - 1000) || (Date.now() - mark > 8000)))) {
              delete runningMarks[t.task_id];
              justFinished = true;
            } else {
              isStarting = true;
            }
          }
          var busyRun = isRunning || isStarting;
          if (busyRun) anyBusy = true;
          var label = t.task_name || 'Scheduled run';
          var every = (t.schedule && t.schedule.every) ? ('Every ' + t.schedule.every) : (t.schedule && t.schedule.run_at ? t.schedule.run_at : 'Scheduled');
          var promptText = (t.task_prompt || (t.params && t.params.input) || t.message || '').trim();
          var badge = busyRun ? '<span class="le-pill accent">Running' + String.fromCharCode(8230) + '</span>'
            : isWaiting ? '<span class="le-pill warn">Waiting for approval</span>'
            : isPaused ? '<span class="le-pill warn">Paused</span>'
            : isLive ? '<span class="le-pill allow">Active</span>'
            : '<span class="le-pill neutral">' + escapeHtml(t.status) + '</span>';
          var postBadge = (t.result_to_chat || t.notify) ? '<span class="le-pill neutral">Posts to channel</span>' : '';
          var runBtn = busyRun
            ? '<button type="button" data-ov-sched="run" data-ov-tid="' + escapeHtml(t.task_id) + '" disabled>Running' + String.fromCharCode(8230) + '</button>'
            : isWaiting
              ? '<button type="button" data-ov-sched="run" data-ov-tid="' + escapeHtml(t.task_id) + '" disabled>Waiting' + String.fromCharCode(8230) + '</button>'
              : '<button type="button" data-ov-sched="run" data-ov-tid="' + escapeHtml(t.task_id) + '">Run now</button>';
          var toggleBtn = isPaused
            ? '<button type="button" class="primary" data-ov-sched="resume" data-ov-tid="' + escapeHtml(t.task_id) + '">Turn on</button>'
            : (isLive ? '<button type="button" data-ov-sched="pause" data-ov-tid="' + escapeHtml(t.task_id) + '">Pause</button>' : '');
          return '<div class="ov-sched-row"><div class="ov-sched-info"><div class="ov-role-main"><span class="ov-role-k">Schedule</span><strong class="ov-role-title">' + escapeHtml(label) + '</strong><span class="ov-role-meta">' + escapeHtml(every) + '</span>' + badge + postBadge + '</div>' +
            (promptText ? '<div class="ov-sched-prompt" title="' + escapeHtml(promptText) + '">' + escapeHtml(promptText) + '</div>' : '') + '</div>' +
            '<div class="ov-role-actions">' + runBtn + '<button type="button" data-ov-sched-edit="' + escapeHtml(t.task_id) + '">Edit</button>' + toggleBtn + '<button type="button" class="delete-btn" data-ov-sched="cancel" data-ov-tid="' + escapeHtml(t.task_id) + '">Remove</button></div></div>';
        }).join('');
        if (justFinished) fillOverviewCards(name);
        if (anyBusy && currentName === name) {
          card._schedPollTimer = setTimeout(function () {
            if (currentName === name) loadOverviewSchedules(name);
          }, 2500);
        }
        var editBtns = listBox.querySelectorAll('[data-ov-sched-edit]');
        for (var e = 0; e < editBtns.length; e++) {
          editBtns[e].addEventListener('click', function () {
            var tid = this.getAttribute('data-ov-sched-edit');
            var t = tasksById[tid];
            if (!t) return;
            card._editingSchedId = tid;
            var everySel2 = card.querySelector('#ovSchedEvery');
            var atWrap2 = card.querySelector('#ovSchedAtWrap');
            var atInput2 = card.querySelector('#ovSchedAt');
            var nameInput2 = card.querySelector('#ovSchedName');
            var msgInput2 = card.querySelector('#ovSchedMsg');
            var notifyCb2 = card.querySelector('#ovSchedNotify');
            var notifyWrap2 = card.querySelector('#ovSchedNotifyWrap');
            var saveBtn2 = card.querySelector('#ovAddSchedSave');
            var addForm2 = card.querySelector('#ovAddSchedForm');
            var runForm2 = card.querySelector('#ovRunNowForm');
            var whForm2 = card.querySelector('#ovAddWebhookForm');
            var evVal = (t.schedule && t.schedule.every) || '1d';
            if (everySel2) {
              var hasOpt = false;
              for (var k = 0; k < everySel2.options.length; k++) if (everySel2.options[k].value === evVal) hasOpt = true;
              everySel2.value = hasOpt ? evVal : '1d';
            }
            if (atWrap2) atWrap2.hidden = !(evVal === '1d' || evVal === '7d');
            if (atInput2 && t.schedule && t.schedule.anchor) {
              try {
                var d = new Date(t.schedule.anchor);
                var tz = (t.schedule && t.schedule.time_zone) || (data && data.time_zone) || undefined;
                atInput2.value = d.toLocaleTimeString('en-GB', tz ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz } : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
              } catch (err) {}
            }
            if (nameInput2) nameInput2.value = t.task_name || '';
            if (msgInput2) msgInput2.value = (t.task_prompt || (t.params && t.params.input) || t.message || '');
            if (notifyWrap2) notifyWrap2.hidden = false;
            if (notifyCb2) notifyCb2.checked = Boolean(t.result_to_chat != null ? t.result_to_chat : t.notify);
            if (saveBtn2) saveBtn2.textContent = 'Save changes';
            if (runForm2) runForm2.hidden = true;
            if (whForm2) whForm2.hidden = true;
            if (addForm2) { addForm2.hidden = false; if (msgInput2) msgInput2.focus(); }
          });
        }
        var btns = listBox.querySelectorAll('[data-ov-sched]');
        for (var i = 0; i < btns.length; i++) {
          btns[i].addEventListener('click', function () {
            var act = this.getAttribute('data-ov-sched');
            var tid = this.getAttribute('data-ov-tid');
            this.disabled = true;
            if (act === 'run') {
              this.textContent = 'Running' + String.fromCharCode(8230);
              card._runningSchedIds = card._runningSchedIds || {};
              card._runningSchedIds[tid] = Date.now();
            }
            fetch('/schedules/' + encodeURIComponent(tid) + '/' + act, { method: 'POST' })
              .then(function (r) {
                if (act === 'run' && !r.ok && card._runningSchedIds) delete card._runningSchedIds[tid];
                loadOverviewSchedules(name);
              })
              .catch(function () {
                if (act === 'run' && card._runningSchedIds) delete card._runningSchedIds[tid];
                loadOverviewSchedules(name);
              });
          });
        }
      })
      .catch(function () {});

    // Load webhooks
    var whListBox = card.querySelector('#ovWebhookList');
    fetch('/agents/' + encodeURIComponent(name) + '/webhooks', { headers: { accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (currentName !== name || !whListBox) return;
        var hooks = (data && data.webhooks) || [];
        if (!hooks.length) { whListBox.innerHTML = ''; return; }
        whListBox.innerHTML = hooks.map(function (h) {
          var count = (h.deliveries && h.deliveries.length) || 0;
          var promptText = (h.prompt || '').trim();
          return '<div class="ov-sched-row"><div class="ov-sched-info"><div class="ov-role-main"><span class="ov-role-k">Webhook</span><strong class="ov-role-title">' + escapeHtml(h.name) + '</strong><span class="ov-role-meta"><code>/hooks/agents/' + escapeHtml(h.token_hint || '') + '</code>' + (count ? ' ' + String.fromCharCode(183) + ' ' + count + ' calls' : '') + '</span><span class="le-pill allow">Active</span></div>' +
            (promptText ? '<div class="ov-sched-prompt" title="' + escapeHtml(promptText) + '">' + escapeHtml(promptText) + '</div>' : '') + '</div>' +
            '<div class="ov-role-actions"><button type="button" class="delete-btn" data-ov-wh-del="' + escapeHtml(h.trigger_id) + '">Remove</button></div></div>';
        }).join('');
        var delBtns = whListBox.querySelectorAll('[data-ov-wh-del]');
        for (var j = 0; j < delBtns.length; j++) {
          delBtns[j].addEventListener('click', function () {
            var id = this.getAttribute('data-ov-wh-del');
            this.disabled = true;
            fetch('/agents/' + encodeURIComponent(name) + '/webhooks/' + encodeURIComponent(id), { method: 'DELETE' })
              .then(function () { loadOverviewSchedules(name); })
              .catch(function () { loadOverviewSchedules(name); });
          });
        }
      })
      .catch(function () {});

    // Load messaging channel summary
    fetch('/agents/' + encodeURIComponent(name) + '/notifier', { headers: { accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (n) {
        if (currentName !== name || !chBox) return;
        var conns = (n && Array.isArray(n.connections)) ? n.connections : [];
        var labels = conns.map(function (c) { return (APP_NAMES && APP_NAMES[c.channel]) || c.channel || 'Channel'; });
        var chText = labels.length
          ? '<strong>Messaging:</strong> Connected to ' + escapeHtml(labels.join(', ')) + ' (approvals &amp; replies).'
          : '<strong>Messaging:</strong> Inbox only (no Slack, Telegram, Lark, or Email connected for this agent yet).';
        chBox.innerHTML =
          '<div class="ov-run-ch">' +
            '<span>' + chText + ' <span class="hint">API: <code>POST /agents/' + escapeHtml(name) + '/messages</code></span></span>' +
            '<span class="ov-role-actions"><a class="ov-pill" data-tab="channels" href="/agents/config?agent=' + encodeURIComponent(name) + '&tab=channels">Configure channels ' + String.fromCharCode(8594) + '</a><a class="ov-pill" href="/channels">Workspace Channels</a></span>' +
          '</div>';
      })
      .catch(function () {});
  }`
