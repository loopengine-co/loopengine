// Settings -> Skills, Tools, HTTP tool builder, and Gateway Tools.
export const toolsSkillsScript: string = `  // ---- Skills tab: editable — add/edit/delete SKILL.md files via
  // skills-admin.ts, restricted (see that file's own doc comment) to
  // flat, non-nested skill ids. Unlike the Tools tab's Gateway Tools
  // section, this doesn't need its own lazy-loaded endpoint — cfg.skills
  // (SkillGarden's own index: name + description, no body) is already
  // free from the same /config fetch that opened the agent; only Edit
  // needs a further per-skill GET, to pull the body that index doesn't
  // carry. ----

  // A skill that's a workflow is labelled, and its Edit opens the workflow
  // editor: its instructions are one text there, with its title,
  // description and parameters.
  function renderSkillCard(s) {
    return '<div class="source">' +
      '<div class="source-head">' +
        '<h4>' + escapeHtml(s.name) + '</h4>' +
        '<span>' +
          '<button type="button" class="read-skill-btn" data-id="' + escapeHtml(s.name) + '">Read</button> ' +
          '<button type="button" class="edit-skill-btn" data-id="' + escapeHtml(s.name) + '">Edit</button> ' +
          '<button type="button" class="delete-btn delete-skill-btn" data-id="' + escapeHtml(s.name) + '" title="Delete this skill" aria-label="Delete this skill">Delete</button>' +
        '</span>' +
      '</div>' +
      '<p class="hint">' + escapeHtml(s.description) + '</p>' +
      '</div>';
  }

  function renderSkillsTabHtml(cfg) {
    var visibleSkills = (cfg.skills || []).filter(function (s) { return s.name !== 'main'; });
    var listHtml = visibleSkills.length ? visibleSkills.map(renderSkillCard).join('') : '<p class="hint">No skills yet. Add reusable playbooks (policies, tone guides, domain rules) that this agent can consult when relevant.</p>';
    // Under Settings' own Skills heading: no second one.
    return '<section><div id="skillList">' + listHtml + '</div></section>' +
      '<section><div class="skill-add-btns"><button type="button" class="open-skill-form">Add a skill</button><button type="button" class="open-skill-import">Install from GitHub</button></div>' +
      // Skills shared on GitHub: find what a repo holds, pick, install.
      '<div class="skill-import" hidden>' +
        '<form class="skill-import-find"><label>GitHub repo or folder <span class="hint">(owner/repo, or a github.com link to the repo or one skill' + String.fromCharCode(8217) + 's folder; a private one needs its owner under Settings ' + String.fromCharCode(8594) + ' Private sources)</span>' +
          '<span class="skill-import-row"><input name="source" required placeholder="anthropics/skills" autocapitalize="off" spellcheck="false"><button type="submit">Find skills</button></span></label></form>' +
        '<div class="skill-import-found"></div><p class="hint skill-import-status"></p>' +
      '</div>' +
      editDialogHtml('<h3 id="skillFormHeading">Add a skill</h3>', '<p>Know-how the agent opens when a request matches its description.</p>',
        '<form class="add-source" id="skillForm">' +
          '<label>Id <span class="hint">(lowercase, hyphen-separated — becomes the SKILL.md folder name; nested skills aren\\'t editable here)</span>' +
            '<input name="id" id="skillIdInput" required pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="summarize-files">' +
          '</label>' +
          '<label>Description <span class="hint">(what should make the agent reach for this? newlines are collapsed to spaces on save)</span>' +
            '<textarea name="description" id="skillDescInput" required></textarea>' +
          '</label>' +
          '<div class="body-field">' +
            '<div class="body-field-head">' +
              '<span>Body <span class="hint">(markdown)</span></span>' +
              '<span class="md-toggle">' +
                '<button type="button" class="md-toggle-btn active" id="skillBodyWriteBtn">Write</button>' +
                '<button type="button" class="md-toggle-btn" id="skillBodyPreviewBtn">Preview</button>' +
              '</span>' +
            '</div>' +
            '<textarea name="body" id="skillBodyInput" required></textarea>' +
            '<div class="markdown-body" id="skillBodyPreview" style="display:none"></div>' +
          '</div>' +
          '<div id="skillFormError" class="error"></div>' +
          '<div class="ed-actions"><button type="button" id="skillCancelBtn" data-dialog-cancel style="display:none">Cancel</button><button type="submit" id="skillSubmitBtn" class="primary">Add</button></div>' +
        '</form>') + '</section>';
  }

  function skillsPanelEl() {
    return detail.querySelector('[data-tab-panel="skills"]');
  }

  // Install from GitHub: the repo's skills, each to tick, then Install.
  function wireSkillImport(name, panel) {
    var box = panel.querySelector('.skill-import');
    var openBtn = panel.querySelector('.open-skill-import');
    if (!box || !openBtn) return;
    var status = box.querySelector('.skill-import-status');
    var found = box.querySelector('.skill-import-found');
    var source = '';
    var say = function (text, bad) { status.className = (bad ? 'error' : 'hint') + ' skill-import-status'; status.textContent = text; };
    var post = function (path, body) {
      return fetch('/agents/' + encodeURIComponent(name) + '/skills/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'request failed'); return j; }); });
    };
    openBtn.addEventListener('click', function () {
      box.hidden = !box.hidden;
      if (!box.hidden) box.querySelector('input[name="source"]').focus();
    });
    box.querySelector('.skill-import-find').addEventListener('submit', function (ev) {
      ev.preventDefault();
      source = ev.target.source.value.trim();
      found.innerHTML = '';
      say('Looking in ' + source + String.fromCharCode(8230));
      post('find-from-github', { source: source }).then(function (d) {
        var have = (currentCfg && currentCfg.skills || []).map(function (s) { return s.name; });
        found.innerHTML = '<div class="skill-import-list">' + d.skills.map(function (s) {
          var size = s.bytes >= 1048576 ? (s.bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(s.bytes / 1024)) + ' KB';
          var already = have.indexOf(s.id) !== -1;
          return '<label class="skill-import-item"><input type="checkbox" value="' + escapeHtml(s.id) + '"' + (d.skills.length === 1 ? ' checked' : '') + '>' +
            '<span><strong>' + escapeHtml(s.name) + '</strong>' + (already ? ' <span class="sched-chip warn">Replaces this agent' + String.fromCharCode(8217) + 's ' + escapeHtml(s.id) + '</span>' : '') +
            '<span class="hint">' + escapeHtml(s.description) + '</span>' +
            '<span class="hint">' + escapeHtml(s.path) + ' ' + String.fromCharCode(183) + ' ' + s.files + (s.files === 1 ? ' file' : ' files') + ', ' + size +
              (s.scripts ? ' ' + String.fromCharCode(183) + ' has scripts, which won' + String.fromCharCode(8217) + 't run here' : '') + '</span></span></label>';
        }).join('') + '</div><button type="button" class="primary skill-import-go">Install</button>';
        say('Found ' + d.skills.length + (d.skills.length === 1 ? ' skill' : ' skills') + ' in ' + d.source + '. Tick the ones to install.');
        found.querySelector('.skill-import-go').addEventListener('click', function (e) {
          var btn = e.currentTarget;
          var ids = Array.prototype.map.call(found.querySelectorAll('input[type="checkbox"]:checked'), function (c) { return c.value; });
          if (!ids.length) { say('Tick at least one skill.', true); return; }
          var replace = ids.some(function (id) { return have.indexOf(id) !== -1; });
          btn.disabled = true;
          say('Installing' + String.fromCharCode(8230));
          post('install-from-github', { source: source, skills: ids, replace: replace }).then(function (r) {
            say('Installed ' + r.installed.map(function (s) { return s.name; }).join(', ') + '. The agent can use ' + (r.installed.length === 1 ? 'it' : 'them') + ' from its next message.');
            found.innerHTML = '';
            refreshSkillsDependentPanels(name);
          }).catch(function (err) { btn.disabled = false; say(err.message, true); });
        });
      }).catch(function (err) { say(err.message, true); });
    });
  }

  function wireSkillsHandlers(name) {
    var panel = skillsPanelEl();
    if (!panel) return;
    wireSkillImport(name, panel);
    var editingSkillId = null;

    // Write/Preview toggle for the Body field — same idea as GitHub's own
    // issue/PR editor: the textarea and the rendered preview show/hide
    // each other, the textarea's value is the only source of truth (the
    // preview is just a render of it on demand, not a second place edits
    // could get made), so switching back to Write can never lose anything
    // typed before switching to Preview.
    var bodyTextarea = panel.querySelector('#skillBodyInput');
    var bodyPreview = panel.querySelector('#skillBodyPreview');
    var bodyWriteBtn = panel.querySelector('#skillBodyWriteBtn');
    var bodyPreviewBtn = panel.querySelector('#skillBodyPreviewBtn');

    function showBodyWrite() {
      bodyTextarea.style.display = '';
      bodyPreview.style.display = 'none';
      bodyWriteBtn.classList.add('active');
      bodyPreviewBtn.classList.remove('active');
    }
    function showBodyPreview() {
      bodyPreview.innerHTML = renderMarkdownPreview(bodyTextarea.value);
      bodyTextarea.style.display = 'none';
      bodyPreview.style.display = 'block';
      bodyPreviewBtn.classList.add('active');
      bodyWriteBtn.classList.remove('active');
    }
    bodyWriteBtn.addEventListener('click', showBodyWrite);
    bodyPreviewBtn.addEventListener('click', showBodyPreview);

    function resetSkillForm() {
      var form = panel.querySelector('#skillForm');
      form.reset();
      panel.querySelector('#skillIdInput').disabled = false;
      panel.querySelector('#skillFormHeading').textContent = 'Add a skill';
      panel.querySelector('#skillSubmitBtn').textContent = 'Add';
      panel.querySelector('#skillCancelBtn').style.display = 'none';
      panel.querySelector('#skillFormError').textContent = '';
      editingSkillId = null;
      showBodyWrite();
    }

    var deleteButtons = panel.querySelectorAll('.delete-skill-btn');
    for (var i = 0; i < deleteButtons.length; i++) {
      deleteButtons[i].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        var id = btn.getAttribute('data-id');
        if (!confirm('Delete skill "' + id + '"? This removes its SKILL.md.')) return;
        btn.disabled = true;
        fetch('/agents/' + encodeURIComponent(name) + '/skills/' + encodeURIComponent(id), { method: 'DELETE' })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (result) {
            if (!result.ok) throw new Error(result.body.error || 'request failed');
            refreshSkillsDependentPanels(name);
          })
          .catch(function (err) {
            alert('Could not delete: ' + err.message);
            btn.disabled = false;
          });
      });
    }

    var workflowEditButtons = panel.querySelectorAll('.edit-workflow-skill-btn');
    for (var we = 0; we < workflowEditButtons.length; we++) {
      workflowEditButtons[we].addEventListener('click', function (ev) {
        openSkillModal(ev.currentTarget.getAttribute('data-id'), false);
      });
    }

    function openSkillModal(id, previewFirst) {
      var errorEl = panel.querySelector('#skillFormError');
      errorEl.textContent = '';
      fetch('/agents/' + encodeURIComponent(name) + '/skills/' + encodeURIComponent(id))
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (result) {
          if (!result.ok) throw new Error(result.body.error || 'request failed');
          panel.querySelector('#skillIdInput').value = result.body.id;
          panel.querySelector('#skillIdInput').disabled = true;
          panel.querySelector('#skillDescInput').value = result.body.description;
          panel.querySelector('#skillBodyInput').value = result.body.body;
          panel.querySelector('#skillFormHeading').textContent = (previewFirst ? 'Skill: ' : 'Edit skill "') + result.body.id + (previewFirst ? '' : '"');
          panel.querySelector('#skillSubmitBtn').textContent = 'Save';
          panel.querySelector('#skillCancelBtn').style.display = '';
          editingSkillId = result.body.id;
          if (previewFirst) showBodyPreview(); else showBodyWrite();
          openEditDialog(panel.querySelector('#skillForm'));
        })
        .catch(function (err) {
          errorEl.textContent = 'Could not load skill: ' + err.message;
        });
    }

    var readButtons = panel.querySelectorAll('.read-skill-btn');
    for (var rb = 0; rb < readButtons.length; rb++) {
      readButtons[rb].addEventListener('click', function (ev) {
        openSkillModal(ev.currentTarget.getAttribute('data-id'), true);
      });
    }

    var editButtons = panel.querySelectorAll('.edit-skill-btn');
    for (var i = 0; i < editButtons.length; i++) {
      editButtons[i].addEventListener('click', function (ev) {
        openSkillModal(ev.currentTarget.getAttribute('data-id'), false);
      });
    }

    panel.querySelector('#skillCancelBtn').addEventListener('click', resetSkillForm);
    panel.querySelector('.open-skill-form').addEventListener('click', function () {
      resetSkillForm();
      openEditDialog(panel.querySelector('#skillForm'));
      panel.querySelector('#skillIdInput').focus();
    });

    var form = panel.querySelector('#skillForm');
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var errorEl = panel.querySelector('#skillFormError');
      errorEl.textContent = '';
      var data = new FormData(form);
      // writeSkill (both routes go through the same PUT) creates-or-
      // replaces — so "Add" with an id that already exists just
      // overwrites it, same as editing it directly would.
      var id = editingSkillId || data.get('id');
      var submitBtn = panel.querySelector('#skillSubmitBtn');
      submitBtn.disabled = true;
      fetch('/agents/' + encodeURIComponent(name) + '/skills/' + encodeURIComponent(id), {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ description: data.get('description'), body: data.get('body') }),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (result) {
          if (!result.ok) throw new Error(result.body.error || 'request failed');
          refreshSkillsDependentPanels(name);
        })
        .catch(function (err) {
          errorEl.textContent = err.message;
          submitBtn.disabled = false;
        });
    });
  }

  // ---- Tools tab: three sections, one per where a tool actually comes
  // from -- Local tools (agents/name/tools/), Agent as Tools (subagents,
  // via agentAsTool), and Gateway Tools (gateway-tools.ts's registry,
  // this section ported from the old standalone /agents/gateway-tools
  // page). Local tools/Agent as Tools render immediately from cfg --
  // already fetched to open the agent at all, no extra cost. Gateway
  // Tools alone loads lazily, only once this tab is opened (see
  // loadGatewayTab): unlike the other two, resolving it means actually
  // connecting to each registered source (see gateway-tools.ts's
  // describeGatewayTools), a real cost not worth paying up front. ----

  var activeToolTypeFilter = 'all';
  var lastGatewaySources = null;
  var lastGatewayStatus = null;

  function renderToolsTabHtml(cfg) {
    var allTools = cfg.tools || [];
    return '<section class="tools-active-sec">' +
        '<h3>Active tools on this agent (' + allTools.length + ')</h3>' +
        '<div id="unifiedToolsList">' + renderUnifiedToolsTable(allTools, activeToolTypeFilter) + '</div>' +
      '</section>' +
      editDialogHtml('<h3 id="httpToolFormHeading">Create an HTTP tool</h3>', '<p>A tool that calls a web address, with the fields the agent fills in.</p>', renderHttpToolFormHtml()) +
      editDialogHtml('<h3 id="codeToolFormHeading">Write TypeScript code tool</h3>', '<p>Saves a real <code>agents/&lt;id&gt;/tools/&lt;name&gt;.ts</code> file exporting a <code>ToolDefinition</code>, compiles and attaches it live, and governs it via <code>actauth.yml</code>.</p>', renderCodeToolFormHtml()) +
      editDialogHtml('<h3 id="gatewayConnectHeading">Connect Gateway</h3>', '<p id="gatewayConnectLead">Save gateway credentials on this server so any agent can browse and attach tools &mdash; no CLI or code edits needed.</p>', renderGatewayConnectFormHtml()) +
      editDialogHtml('<h3 id="gatewayToolFormHeading">Add a gateway tool</h3>', '<p>Pick a connected gateway and app, then select which tools to attach to this agent.</p>', renderGatewayToolFormHtml()) +
      editDialogHtml('<h3 id="toolSelectHeading">Choose tools</h3>', '<p id="toolSelectLead">Select which tools to attach to this agent and set each tool&#39;s permission.</p>', renderToolSelectFormHtml());
  }

  function renderToolSelectFormHtml() {
    return '<form class="add-source" id="toolSelectForm">' +
      '<label>Tools' +
        '<input type="text" id="toolSelectFilter" placeholder="Filter by name or description&hellip;">' +
        '<div class="tool-picker-controls">' +
          '<button type="button" id="toolSelectAllBtn">Select all</button>' +
          '<button type="button" id="toolSelectReadOnlyBtn">Select read-only</button>' +
          '<button type="button" id="toolSelectClearBtn">Clear</button>' +
          '<span class="hint" id="toolSelectCount"></span>' +
        '</div>' +
        '<div class="tool-picker-list" id="toolSelectList"><p class="hint">Loading tools&hellip;</p></div>' +
      '</label>' +
      '<div id="toolSelectError" class="error"></div>' +
      '<div class="ed-actions"><button type="button" id="toolSelectCancelBtn" data-dialog-cancel>Cancel</button><button type="submit" id="toolSelectSubmitBtn" class="primary" disabled>Add</button></div>' +
    '</form>';
  }

  function wireUnifiedToolsFilter(cfg) {
    var host = detail.querySelector('#unifiedToolsList');
    if (!host) return;
    host.addEventListener('click', function (ev) {
      var btn = ev.target && ev.target.closest && ev.target.closest('[data-tool-filter]');
      if (!btn) return;
      activeToolTypeFilter = btn.getAttribute('data-tool-filter') || 'all';
      host.innerHTML = renderUnifiedToolsTable((currentCfg && currentCfg.tools) || cfg.tools || [], activeToolTypeFilter);
    });
  }

  // ---- Create an HTTP tool: generates a real agents/:name/tools/<tool>.ts
  // file from this form (loopengine's own createHttpTool), never arbitrary
  // code — only one shape, a parameterized HTTP call. See
  // web/http-tool-admin.ts's own header comment for why this is the line
  // this repo draws instead of, say, storing code in a SKILL.md and
  // executing it at request time. ----

  var httpToolFieldRowCount = 0;
  var httpToolHeaderRowCount = 0;

  function renderHttpToolFieldRow(index) {
    return '<div class="http-tool-field-row" data-row="' + index + '">' +
      '<input type="text" class="http-tool-field-name" placeholder="field_name" pattern="[a-zA-Z_][a-zA-Z0-9_]*">' +
      '<select class="http-tool-field-type">' +
        '<option value="string">string</option>' +
        '<option value="number">number</option>' +
        '<option value="boolean">boolean</option>' +
      '</select>' +
      '<input type="text" class="http-tool-field-description" placeholder="description (optional)">' +
      '<label class="http-tool-inline-label"><input type="checkbox" class="http-tool-field-required" checked> required</label>' +
      '<button type="button" class="delete-btn http-tool-remove-row" title="Remove this field" aria-label="Remove this field">Delete</button>' +
      '</div>';
  }

  function renderHttpToolHeaderRow(index) {
    return '<div class="http-tool-header-row" data-row="' + index + '">' +
      '<input type="text" class="http-tool-header-key" placeholder="Header-Name">' +
      '<input type="text" class="http-tool-header-value" placeholder="value, {field}, or {{ENV_VAR}}">' +
      '<button type="button" class="delete-btn http-tool-remove-row" title="Remove this header" aria-label="Remove this header">Delete</button>' +
      '</div>';
  }

  function renderHttpToolFormHtml() {
    httpToolFieldRowCount = 0;
    httpToolHeaderRowCount = 0;
    return '<form class="add-source" id="httpToolForm">' +
      '<label>Name <span class="hint">(snake_case, e.g. lookup_order_status)</span>' +
        '<input type="text" name="name" id="httpToolNameInput" required pattern="[a-z][a-z0-9_]*" placeholder="lookup_order_status">' +
      '</label>' +
      '<label>Description' +
        '<textarea name="description" id="httpToolDescriptionInput" required placeholder="What this tool does"></textarea>' +
      '</label>' +
      '<label>Fields' +
        '<div id="httpToolFieldRows"></div>' +
        '<button type="button" id="httpToolAddFieldBtn" class="hint-btn">Add field</button>' +
      '</label>' +
      '<label>Method &amp; URL <span class="hint">(use {field} for a field defined above)</span>' +
        '<div class="http-tool-method-url">' +
          '<select name="method">' +
            '<option value="GET">GET</option>' +
            '<option value="POST">POST</option>' +
            '<option value="PUT">PUT</option>' +
            '<option value="PATCH">PATCH</option>' +
            '<option value="DELETE">DELETE</option>' +
          '</select>' +
          '<input type="text" name="url" required placeholder="https://api.example.com/orders/{orderId}">' +
        '</div>' +
      '</label>' +
      '<label>Headers <span class="hint">(reference {field} or {{ENV_VAR}} for API keys &mdash; key values are entered below and stored securely, never in tool code)</span>' +
        '<div id="httpToolHeaderRows"></div>' +
        '<button type="button" id="httpToolAddHeaderBtn" class="hint-btn">Add header</button>' +
      '</label>' +
      '<div id="httpToolKeysSection" class="http-tool-keys-box" hidden></div>' +
      '<label class="http-tool-inline-label"><input type="checkbox" name="sendFieldsAsJsonBody"> Send fields as a JSON body (POST/PUT/PATCH only)</label>' +
      '<label class="http-tool-inline-label"><input type="checkbox" name="safe"> Only reads data <span class="hint">(changes nothing: it runs in test runs, and alongside other calls)</span></label>' +
      '<label>Response JSON path <span class="hint">(optional &mdash; e.g. data.status; leave blank to return the raw response text)</span>' +
        '<input type="text" name="responseJsonPath" placeholder="data.status">' +
      '</label>' +
      '<label id="httpToolDecisionField">Grant permission <span class="hint">(optional &mdash; leave blank to leave this tool at actauth&#39;s own default, typically deny)</span>' +
        '<select name="decision">' +
          '<option value="">(leave unset)</option>' +
          '<option value="allow">allow</option>' +
          '<option value="ask">ask</option>' +
          '<option value="deny">deny</option>' +
        '</select>' +
      '</label>' +
      '<div id="httpToolError" class="error"></div>' +
      '<div class="ed-actions"><button type="button" id="httpToolCancelBtn" data-dialog-cancel style="display:none">Cancel</button><button type="submit" id="httpToolSubmitBtn" class="primary">Create tool</button></div>' +
      '</form>';
  }

  function wireHttpToolRemoveButton(row, onRemove) {
    var btn = row.querySelector('.http-tool-remove-row');
    btn.addEventListener('click', function () {
      row.parentNode.removeChild(row);
      if (onRemove) onRemove();
    });
  }

  function extractHeaderEnvVarNames(headerRowsEl) {
    var seen = {};
    var out = [];
    var inputs = headerRowsEl.querySelectorAll('.http-tool-header-value');
    for (var i = 0; i < inputs.length; i++) {
      var text = String(inputs[i].value || '');
      var idx = 0;
      while (idx < text.length) {
        var open = text.indexOf('{{', idx);
        if (open === -1) break;
        var close = text.indexOf('}}', open + 2);
        if (close === -1) break;
        var candidate = text.slice(open + 2, close);
        var valid = candidate.length > 0;
        for (var c = 0; valid && c < candidate.length; c++) {
          var code = candidate.charCodeAt(c);
          var isUpper = code >= 65 && code <= 90;
          var isDigit = code >= 48 && code <= 57;
          var isUnderscore = code === 95;
          if (c === 0 ? !(isUpper || isUnderscore) : !(isUpper || isDigit || isUnderscore)) valid = false;
        }
        if (valid && candidate.indexOf('LOOPENGINE_') !== 0 && !seen[candidate]) {
          seen[candidate] = true;
          out.push(candidate);
        }
        idx = close + 2;
      }
    }
    return out;
  }

  function wireHttpToolFormHandlers(name) {
    var form = detail.querySelector('#httpToolForm');
    if (!form) return;

    var fieldRows = detail.querySelector('#httpToolFieldRows');
    var headerRows = detail.querySelector('#httpToolHeaderRows');
    var keysSection = detail.querySelector('#httpToolKeysSection');
    var addFieldBtn = detail.querySelector('#httpToolAddFieldBtn');
    var addHeaderBtn = detail.querySelector('#httpToolAddHeaderBtn');
    var errorEl = detail.querySelector('#httpToolError');
    var submitBtn = detail.querySelector('#httpToolSubmitBtn');
    var cancelBtn = detail.querySelector('#httpToolCancelBtn');
    var nameInput = detail.querySelector('#httpToolNameInput');
    var decisionField = detail.querySelector('#httpToolDecisionField');
    var headingEl = detail.querySelector('#httpToolFormHeading');
    // Non-null only while editing an existing tool — the name field is
    // disabled then (renaming isn't supported, see updateHttpTool's own
    // doc comment), so the submitted name always has to come from here,
    // never from the (excluded-from-FormData) disabled input.
    var editingHttpToolName = null;
    var knownKeyStatus = {};

    function renderHttpToolKeysSection() {
      if (!keysSection) return;
      var drafts = {};
      var existingInputs = keysSection.querySelectorAll('.http-tool-secret-input');
      for (var d = 0; d < existingInputs.length; d++) {
        var dn = existingInputs[d].getAttribute('data-env-name');
        if (dn) drafts[dn] = existingInputs[d].value;
      }
      var varNames = extractHeaderEnvVarNames(headerRows);
      if (!varNames.length) {
        keysSection.hidden = true;
        keysSection.innerHTML = '';
        return;
      }
      keysSection.hidden = false;
      var html = '<div class="http-tool-keys-title">API keys referenced in headers</div>' +
        '<p class="hint" style="margin:0 0 8px">Saved securely in workspace secrets (never written into tool code). You can also manage these later under API Keys &amp; Environment.</p>';
      for (var i = 0; i < varNames.length; i++) {
        var v = varNames[i];
        var isSet = !!knownKeyStatus[v];
        var pill = isSet ? '<span class="le-pill good">Set</span>' : '<span class="le-pill bad">Not set</span>';
        var ph = isSet ? 'Saved — paste a new value to replace (optional)' : 'Paste API key value';
        html += '<div class="http-tool-key-row">' +
          '<div class="http-tool-key-head"><code>' + escapeHtml(v) + '</code> ' + pill + '</div>' +
          '<input type="password" class="http-tool-secret-input" data-env-name="' + escapeHtml(v) + '" autocomplete="off" placeholder="' + ph + '">' +
        '</div>';
      }
      keysSection.innerHTML = html;
      var nextInputs = keysSection.querySelectorAll('.http-tool-secret-input');
      for (var n = 0; n < nextInputs.length; n++) {
        var nn = nextInputs[n].getAttribute('data-env-name');
        if (nn && drafts[nn]) nextInputs[n].value = drafts[nn];
      }
    }

    function refreshKnownKeysStatus() {
      fetch('/config/keys')
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (data) {
          if (!data || !Array.isArray(data.keys)) return;
          for (var i = 0; i < data.keys.length; i++) {
            var k = data.keys[i];
            if (k && k.name) knownKeyStatus[k.name] = !!k.set;
          }
          renderHttpToolKeysSection();
        })
        .catch(function () {});
    }

    addFieldBtn.addEventListener('click', function () {
      fieldRows.insertAdjacentHTML('beforeend', renderHttpToolFieldRow(httpToolFieldRowCount++));
      wireHttpToolRemoveButton(fieldRows.lastElementChild);
    });
    addHeaderBtn.addEventListener('click', function () {
      headerRows.insertAdjacentHTML('beforeend', renderHttpToolHeaderRow(httpToolHeaderRowCount++));
      wireHttpToolRemoveButton(headerRows.lastElementChild, renderHttpToolKeysSection);
    });
    headerRows.addEventListener('input', function () {
      renderHttpToolKeysSection();
    });

    // Repopulates the (blank, create-mode-shaped) form from a saved spec
    // — same field/header row-building addFieldBtn/addHeaderBtn already
    // do, just filled in immediately instead of left blank for typing.
    function populateHttpToolForm(spec) {
      nameInput.value = spec.name;
      form.querySelector('#httpToolDescriptionInput').value = spec.description;

      fieldRows.innerHTML = '';
      for (var i = 0; i < spec.fields.length; i++) {
        var f = spec.fields[i];
        fieldRows.insertAdjacentHTML('beforeend', renderHttpToolFieldRow(httpToolFieldRowCount++));
        var row = fieldRows.lastElementChild;
        row.querySelector('.http-tool-field-name').value = f.name;
        row.querySelector('.http-tool-field-type').value = f.type;
        row.querySelector('.http-tool-field-description').value = f.description || '';
        row.querySelector('.http-tool-field-required').checked = f.required;
        wireHttpToolRemoveButton(row);
      }

      form.querySelector('[name="method"]').value = spec.method;
      form.querySelector('[name="url"]').value = spec.url;

      headerRows.innerHTML = '';
      for (var j = 0; j < spec.headers.length; j++) {
        var h = spec.headers[j];
        headerRows.insertAdjacentHTML('beforeend', renderHttpToolHeaderRow(httpToolHeaderRowCount++));
        var hrow = headerRows.lastElementChild;
        hrow.querySelector('.http-tool-header-key').value = h.key;
        hrow.querySelector('.http-tool-header-value').value = h.value;
        wireHttpToolRemoveButton(hrow, renderHttpToolKeysSection);
      }

      if (spec.envStatus && typeof spec.envStatus === 'object') {
        Object.keys(spec.envStatus).forEach(function (k) {
          knownKeyStatus[k] = !!spec.envStatus[k];
        });
      }
      renderHttpToolKeysSection();

      form.querySelector('[name="sendFieldsAsJsonBody"]').checked = spec.sendFieldsAsJsonBody;
      form.querySelector('[name="safe"]').checked = spec.safe === true;
      form.querySelector('[name="responseJsonPath"]').value = spec.responseJsonPath || '';
    }

    function resetHttpToolForm() {
      form.reset();
      fieldRows.innerHTML = '';
      headerRows.innerHTML = '';
      if (keysSection) { keysSection.hidden = true; keysSection.innerHTML = ''; }
      nameInput.disabled = false;
      if (headingEl) headingEl.textContent = 'Create an HTTP tool';
      submitBtn.textContent = 'Create tool';
      cancelBtn.style.display = 'none';
      decisionField.style.display = '';
      errorEl.textContent = '';
      editingHttpToolName = null;
    }

    cancelBtn.addEventListener('click', resetHttpToolForm);
    var toolsHost = detail.querySelector('[data-tab-panel="setup-tools"]') || detail;
    toolsHost.addEventListener('click', function (ev) {
      var openHit = ev.target && ev.target.closest && ev.target.closest('.open-http-tool-form');
      if (openHit) {
        resetHttpToolForm();
        refreshKnownKeysStatus();
        openEditDialog(form);
        return;
      }
      var editHit = ev.target && ev.target.closest && ev.target.closest('.edit-http-tool-btn');
      if (editHit) {
        var toolName = editHit.getAttribute('data-name');
        errorEl.textContent = '';
        fetch('/agents/' + encodeURIComponent(name) + '/tools/http/' + encodeURIComponent(toolName))
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (result) {
            if (!result.ok) throw new Error(result.body.error || 'request failed');
            populateHttpToolForm(result.body);
            refreshKnownKeysStatus();
            nameInput.disabled = true;
            if (headingEl) headingEl.textContent = 'Edit HTTP tool "' + toolName + '"';
            submitBtn.textContent = 'Save';
            cancelBtn.style.display = '';
            decisionField.style.display = 'none';
            editingHttpToolName = toolName;
            openEditDialog(form);
          })
          .catch(function (err) {
            errorEl.textContent = 'Could not load tool "' + toolName + '": ' + err.message;
          });
      }
    });

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      errorEl.textContent = '';

      var fields = [];
      var fieldRowEls = fieldRows.querySelectorAll('.http-tool-field-row');
      for (var i = 0; i < fieldRowEls.length; i++) {
        var row = fieldRowEls[i];
        var fieldName = row.querySelector('.http-tool-field-name').value.trim();
        if (!fieldName) continue;
        fields.push({
          name: fieldName,
          type: row.querySelector('.http-tool-field-type').value,
          description: row.querySelector('.http-tool-field-description').value.trim() || undefined,
          required: row.querySelector('.http-tool-field-required').checked,
        });
      }

      var headers = [];
      var headerRowEls = headerRows.querySelectorAll('.http-tool-header-row');
      for (var j = 0; j < headerRowEls.length; j++) {
        var hrow = headerRowEls[j];
        var headerKey = hrow.querySelector('.http-tool-header-key').value.trim();
        if (!headerKey) continue;
        headers.push({ key: headerKey, value: hrow.querySelector('.http-tool-header-value').value });
      }

      var secrets = {};
      var hasSecrets = false;
      if (keysSection) {
        var secretInputs = keysSection.querySelectorAll('.http-tool-secret-input');
        for (var s = 0; s < secretInputs.length; s++) {
          var sName = secretInputs[s].getAttribute('data-env-name');
          var sVal = secretInputs[s].value.trim();
          if (sName && sVal) {
            secrets[sName] = sVal;
            hasSecrets = true;
          }
        }
      }

      var formData = new FormData(form);
      var payload = {
        name: editingHttpToolName || formData.get('name'),
        description: formData.get('description'),
        fields: fields,
        method: formData.get('method'),
        url: formData.get('url'),
        headers: headers,
        sendFieldsAsJsonBody: formData.get('sendFieldsAsJsonBody') === 'on',
        safe: formData.get('safe') === 'on',
        responseJsonPath: formData.get('responseJsonPath') ? formData.get('responseJsonPath') : undefined,
        decision: formData.get('decision') ? formData.get('decision') : undefined,
      };
      if (hasSecrets) payload.secrets = secrets;

      var isEdit = !!editingHttpToolName;
      var url = '/agents/' + encodeURIComponent(name) + '/tools/http' + (isEdit ? '/' + encodeURIComponent(editingHttpToolName) : '');

      submitBtn.disabled = true;
      fetch(url, {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (result) {
          if (!result.ok) throw new Error(result.body.error || 'request failed');
          selectAgent(name);
        })
        .catch(function (err) {
          errorEl.textContent = err.message;
          submitBtn.disabled = false;
        });
    });
  }

  // Removing a source used to be one "Remove" button per source, at the
  // bottom of the card — dropping every tool it produces at once, with
  // no way to remove just one. Each slug now gets its own remove icon
  // instead, right where it's listed — a source disappears on its own,
  // via removeGatewayToolSlug, once its last slug is gone (see that
  // function's own doc comment).
  function renderGatewaySource(s) {
    var errorHtml = s.status === 'error' ? '<p class="error">' + escapeHtml(s.error) + '</p>' : '';
    var rowsHtml = !s.entry.slugs.length
      ? '<p class="hint">No tools registered.</p>'
      : '<ul class="tool-list">' + s.entry.slugs.map(function (slug, i) {
          var tool = s.status === 'ok' ? s.tools[i] : null;
          var fallbackPrefix = s.entry.provider || s.entry.name;
          var safeSlug = String(slug).replace(/[^a-zA-Z0-9_-]+/g, '_');
          var label = tool
            ? '<code>' + escapeHtml(tool.name) + '</code> &mdash; ' + escapeHtml(tool.description)
            : '<code>' + escapeHtml(fallbackPrefix + '_' + safeSlug) + '</code>';
          return '<li><span class="tool-picker-label">' + label + '</span>' +
            ' <button type="button" class="delete-btn" data-source="' + escapeHtml(s.entry.name) + '" data-slug="' + escapeHtml(slug) + '" title="Remove this tool" aria-label="Remove this tool">Delete</button>' +
            '</li>';
        }).join('') + '</ul>';

    return '<div class="source">' +
      '<div class="source-head">' +
        '<h4>' + escapeHtml(s.entry.name) + ' <span class="hint">(' + escapeHtml(s.entry.provider) + ')</span></h4>' +
        '<span class="' + (s.status === 'ok' ? 'status-ok' : 'status-error') + '">' + escapeHtml(s.status) + '</span>' +
      '</div>' +
      errorHtml +
      rowsHtml +
      '</div>';
  }

  var GW_META = {
    composio: {
      name: 'Composio',
      envHint: 'COMPOSIO_API_KEY',
      docsUrl: 'https://platform.composio.dev/settings',
      docsLabel: 'platform.composio.dev/settings',
      summary: '1,000+ managed SaaS & OAuth tools via API key or CLI.',
      fields: [
        { name: 'apiKey', label: 'Composio API key', type: 'password', required: true, placeholder: 'Paste Composio API key', hint: 'stored as COMPOSIO_API_KEY and never shown again' },
        { name: 'userId', label: 'User / Entity ID', type: 'text', required: false, placeholder: 'default', hint: 'optional — matches your connected Composio accounts' },
      ],
    },
    scalekit: {
      name: 'Scalekit',
      envHint: 'SCALEKIT_ENV_URL',
      docsUrl: 'https://app.scalekit.com',
      docsLabel: 'app.scalekit.com',
      summary: 'Agent Actions & per-user Token Vault via OAuth2 client credentials.',
      fields: [
        { name: 'envUrl', label: 'Environment URL', type: 'url', required: true, placeholder: 'https://your-env.scalekit.dev', hint: 'from Scalekit dashboard Settings' },
        { name: 'clientId', label: 'Client ID', type: 'text', required: true, placeholder: 'skc_...', hint: 'stored as SCALEKIT_CLIENT_ID' },
        { name: 'clientSecret', label: 'Client Secret', type: 'password', required: true, placeholder: 'Paste Client Secret', hint: 'stored as SCALEKIT_CLIENT_SECRET and never shown again' },
        { name: 'identifier', label: 'User Identifier', type: 'text', required: false, placeholder: 'default', hint: 'optional — user identifier for scoped tools' },
      ],
    },
    nango: {
      name: 'Nango',
      envHint: 'NANGO_SECRET_KEY',
      docsUrl: 'https://app.nango.dev',
      docsLabel: 'app.nango.dev',
      summary: 'Unified OAuth connections & custom TypeScript actions.',
      fields: [
        { name: 'secretKey', label: 'Nango Secret Key', type: 'password', required: true, placeholder: 'Paste Nango environment secret key', hint: 'stored as NANGO_SECRET_KEY and never shown again' },
        { name: 'host', label: 'Host URL', type: 'url', required: false, placeholder: 'https://api.nango.dev', hint: 'optional — override for self-hosted Nango' },
        { name: 'connectionId', label: 'Default Connection ID', type: 'text', required: false, placeholder: 'optional connection id', hint: 'optional — used if not set per source' },
      ],
    },
    arcade: {
      name: 'Arcade',
      envHint: 'ARCADE_API_KEY',
      docsUrl: 'https://api.arcade.dev',
      docsLabel: 'api.arcade.dev',
      summary: 'Authenticated AI toolkits & user-scoped tool execution.',
      fields: [
        { name: 'apiKey', label: 'Arcade API key', type: 'password', required: true, placeholder: 'Paste Arcade API key', hint: 'stored as ARCADE_API_KEY and never shown again' },
        { name: 'userId', label: 'User ID', type: 'text', required: false, placeholder: 'default', hint: 'optional — end-user identifier for Arcade auth' },
        { name: 'apiUrl', label: 'API URL', type: 'url', required: false, placeholder: 'https://api.arcade.dev', hint: 'optional — override for self-hosted Arcade' },
      ],
    },
  };

  function renderGatewayConnectFields(provider, currentInfo) {
    var meta = GW_META[provider] || GW_META.composio;
    return meta.fields.map(function (f) {
      var prefill = '';
      if (currentInfo) {
        if ((f.name === 'envUrl' || f.name === 'host' || f.name === 'apiUrl') && currentInfo.baseUrl) prefill = currentInfo.baseUrl;
        if ((f.name === 'userId' || f.name === 'identifier' || f.name === 'connectionId') && currentInfo.userId && currentInfo.userId !== 'default') prefill = currentInfo.userId;
      }
      return '<label>' + escapeHtml(f.label) + ' <span class="hint">(' + escapeHtml(f.hint) + ')</span>' +
        '<input type="' + f.type + '" name="' + escapeHtml(f.name) + '"' + (f.required ? ' required' : '') +
        ' autocomplete="off" spellcheck="false" placeholder="' + escapeHtml(f.placeholder) + '"' +
        (prefill ? ' value="' + escapeHtml(prefill) + '"' : '') + '>' +
      '</label>';
    }).join('');
  }

  function renderGatewayConnectFormHtml() {
    return '<form class="add-source" id="gatewayConnectForm">' +
      '<input type="hidden" name="provider" id="gatewayConnectProviderInput" value="composio">' +
      '<div id="gatewayConnectFields">' + renderGatewayConnectFields('composio', null) + '</div>' +
      '<div id="gatewayConnectError" class="error"></div>' +
      '<div class="ed-actions"><button type="button" id="gatewayConnectCancelBtn" data-dialog-cancel>Cancel</button><button type="submit" id="gatewayConnectSubmitBtn" class="primary">Connect</button></div>' +
    '</form>';
  }

  function renderGatewayToolFormHtml() {
    return '<form class="add-source" id="addForm">' +
      '<label>Provider' +
        '<select name="provider" id="gatewayProviderSelect">' +
          '<option value="composio">Composio</option>' +
          '<option value="scalekit">Scalekit</option>' +
          '<option value="nango">Nango</option>' +
          '<option value="arcade">Arcade</option>' +
        '</select>' +
      '</label>' +
      '<label>App / Integration <span class="hint">(connected in your gateway account)</span>' +
        '<select name="toolkit" id="toolkitSelect" required><option value="">Loading apps&hellip;</option></select>' +
      '</label>' +
      '<label>Source label <span class="hint" id="gatewayToolNameHint">(groups these tools in gateway-tools.yml, e.g. "firecrawl" &mdash; tools are named <code>composio_&lt;SLUG&gt;</code>)</span>' +
        '<input name="name" required pattern="[a-z0-9_-]+" placeholder="firecrawl">' +
      '</label>' +
      '<label>Tools' +
        '<input type="text" id="toolFilter" placeholder="Filter by name or slug&hellip;">' +
        '<div class="tool-picker-controls">' +
          '<button type="button" id="selectAllToolsBtn" disabled>Select all</button>' +
          '<span class="hint" id="selectedCount"></span>' +
        '</div>' +
        '<div class="tool-picker-list" id="toolPickerList"><p class="hint">Pick an app above first.</p></div>' +
      '</label>' +
      '<label>Grant permission <span class="hint">(optional &mdash; leave blank to leave every new tool at actauth&#39;s own default, typically deny)</span>' +
        '<select name="decision">' +
          '<option value="">(leave unset)</option>' +
          '<option value="auto" selected>auto &mdash; allow read-only tools, ask for the rest</option>' +
          '<option value="allow">allow</option>' +
          '<option value="ask">ask</option>' +
          '<option value="deny">deny</option>' +
        '</select>' +
      '</label>' +
      '<div id="addError" class="error"></div>' +
      '<div class="ed-actions"><button type="button" id="gatewayToolCancelBtn" data-dialog-cancel>Cancel</button><button type="submit" id="addSubmitBtn" class="primary" disabled>Add</button></div>' +
    '</form>';
  }

  function renderGatewayStatusCard(status) {
    var gateways = (status && status.gateways) || [
      { provider: 'composio', supported: true, connected: false },
      { provider: 'scalekit', supported: true, connected: false },
      { provider: 'nango', supported: true, connected: false },
      { provider: 'arcade', supported: true, connected: false },
    ];
    var canConnect = !status || status.canConnect !== false;
    var connectedCount = gateways.filter(function (g) { return g.connected; }).length;
    var summaryPill = connectedCount
      ? '<span class="le-pill good">' + connectedCount + ' of ' + gateways.length + ' connected</span>'
      : '<span class="le-pill warn">None connected</span>';
    var items = gateways.map(function (g) {
      var meta = GW_META[g.provider] || { name: g.provider, envHint: '', summary: '' };
      var modeLabel = g.mode === 'cli' ? 'CLI' : g.mode === 'oauth' ? 'OAuth' : 'API key';
      var pill = g.connected
        ? '<span class="le-pill good">Connected ' + String.fromCharCode(183) + ' ' + modeLabel + '</span>'
        : '<span class="le-pill neutral">Not connected</span>';
      var sub = g.connected
        ? (g.email ? escapeHtml(g.email + (g.org ? ' ' + String.fromCharCode(183) + ' ' + g.org : ''))
            : (g.baseUrl ? '<code>' + escapeHtml(g.baseUrl) + '</code>' : '<code>' + escapeHtml(meta.envHint) + '</code>'))
        : escapeHtml(meta.summary);
      var btns = canConnect
        ? (g.connected
            ? '<button type="button" class="open-gateway-connect-form" data-gw-provider="' + escapeHtml(g.provider) + '">Update</button>' +
              '<button type="button" class="delete-btn gateway-disconnect-btn" data-gw-provider="' + escapeHtml(g.provider) + '">Disconnect</button>'
            : '<button type="button" class="open-gateway-connect-form" data-gw-provider="' + escapeHtml(g.provider) + '">Connect</button>')
        : '<span class="hint"><code>' + escapeHtml(meta.envHint) + '</code></span>';
      return '<div class="gw-prov-item' + (g.connected ? ' is-connected' : '') + '">' +
        '<div class="gw-prov-top"><strong>' + escapeHtml(meta.name) + '</strong>' + pill + '</div>' +
        '<div class="gw-prov-sub hint">' + sub + '</div>' +
        '<div class="gw-prov-actions">' + btns + '</div>' +
      '</div>';
    }).join('');
    return '<div class="gw-status-head">' +
        '<div class="gw-status-title"><strong>Tool Gateways</strong>' + summaryPill + '</div>' +
        '<div class="gw-status-actions">' +
          '<button type="button" class="primary open-gateway-tool-form">+ Add a gateway tool</button>' +
          '<a class="hint" href="/config?section=apps&view=gateways">Workspace Gateways ' + String.fromCharCode(8594) + '</a>' +
        '</div>' +
      '</div>' +
      '<div class="gw-prov-grid">' + items + '</div>';
  }

  function applyGatewayStatus(status) {
    lastGatewayStatus = status;
    var el = detail.querySelector('#gatewayStatusCard');
    if (el) el.innerHTML = renderGatewayStatusCard(status);
  }

  function loadGatewayStatus(name) {
    var el = detail.querySelector('#gatewayStatusCard');
    if (el && !lastGatewayStatus) el.innerHTML = '<p class="hint" style="margin:0">Checking gateway connection&hellip;</p>';
    fetch('/config/gateways', { cache: 'no-store' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (currentName !== name) return;
        if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not check gateway status');
        applyGatewayStatus(res.body);
      })
      .catch(function (err) {
        if (currentName !== name) return;
        var card = detail.querySelector('#gatewayStatusCard');
        if (card) card.innerHTML = '<p class="error" style="margin:0">Could not check gateway status: ' + escapeHtml(err.message) + '</p>';
      });
  }

  function renderGatewayHtml(sources) {
    var listHtml = sources.length
      ? sources.map(renderGatewaySource).join('')
      : '<p class="hint">No gateway tools registered on this agent yet. Click <strong>+ Add a gateway tool</strong> above to attach tools from Composio, Scalekit, Nango, or Arcade.</p>';
    return '<section><div id="sourceList">' + listHtml + '</div></section>';
  }

  function gatewayContentEl() {
    return detail.querySelector('#gatewayToolsContent');
  }

  function wireGatewayHandlers(name) {
    var content = gatewayContentEl();
    if (!content) return;
    var removeToolButtons = content.querySelectorAll('.delete-btn');
    for (var i = 0; i < removeToolButtons.length; i++) {
      removeToolButtons[i].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        var sourceName = btn.getAttribute('data-source');
        var slug = btn.getAttribute('data-slug');
        btn.disabled = true;
        fetch('/agents/' + encodeURIComponent(name) + '/gateway-tools/' + encodeURIComponent(sourceName) + '/' + encodeURIComponent(slug), { method: 'DELETE' })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (result) {
            if (!result.ok) throw new Error(result.body.error || 'request failed');
            applyGatewaySources(name, result.body.sources || []);
            refreshActauthDependentPanels(name);
          })
          .catch(function (err) {
            alert('Could not remove: ' + err.message);
            btn.disabled = false;
          });
      });
    }
  }

  function wireGatewayPopupHandlers(name) {
    var connectForm = detail.querySelector('#gatewayConnectForm');
    var connectHeading = detail.querySelector('#gatewayConnectHeading');
    var connectLead = detail.querySelector('#gatewayConnectLead');
    var connectProviderInput = detail.querySelector('#gatewayConnectProviderInput');
    var connectFieldsHost = detail.querySelector('#gatewayConnectFields');
    var connectError = detail.querySelector('#gatewayConnectError');
    var connectSubmit = detail.querySelector('#gatewayConnectSubmitBtn');
    var connectCancel = detail.querySelector('#gatewayConnectCancelBtn');

    var addForm = detail.querySelector('#addForm');
    var providerSelect = detail.querySelector('#gatewayProviderSelect');
    var toolkitSelect = detail.querySelector('#toolkitSelect');
    var nameInput = addForm ? addForm.querySelector('input[name="name"]') : null;
    var nameHintEl = detail.querySelector('#gatewayToolNameHint');
    var toolFilter = detail.querySelector('#toolFilter');
    var toolPickerList = detail.querySelector('#toolPickerList');
    var selectAllBtn = detail.querySelector('#selectAllToolsBtn');
    var selectedCountEl = detail.querySelector('#selectedCount');
    var addSubmitBtn = detail.querySelector('#addSubmitBtn');
    var addError = detail.querySelector('#addError');
    var addCancelBtn = detail.querySelector('#gatewayToolCancelBtn');

    var currentTools = [];
    var currentConnections = [];
    var nameAutoFilledAs = '';

    function selectedProvider() {
      return (providerSelect && providerSelect.value) || 'composio';
    }

    function syncNameHint(provider) {
      if (!nameHintEl) return;
      nameHintEl.innerHTML = '(groups these tools in gateway-tools.yml, e.g. "firecrawl" &mdash; tools are named <code>' + escapeHtml(provider) + '_&lt;SLUG&gt;</code>)';
    }

    function updateSelectedCount() {
      if (!toolPickerList || !selectedCountEl) return;
      var boxes = toolPickerList.querySelectorAll('input[name="slugs"]');
      var checked = toolPickerList.querySelectorAll('input[name="slugs"]:checked').length;
      selectedCountEl.textContent = checked ? checked + ' of ' + boxes.length + ' selected' : '';
    }

    function renderToolPicker(tools, filterText) {
      if (!toolPickerList) return;
      var q = (filterText || '').toLowerCase();
      var filtered = !q
        ? tools
        : tools.filter(function (t) {
            return t.slug.toLowerCase().indexOf(q) !== -1 || t.name.toLowerCase().indexOf(q) !== -1 || t.description.toLowerCase().indexOf(q) !== -1;
          });
      if (!filtered.length) {
        toolPickerList.innerHTML = '<p class="hint">No matching tools.</p>';
        updateSelectedCount();
        return;
      }
      toolPickerList.innerHTML = filtered.map(function (t) {
        return '<label class="tool-picker-item">' +
          '<span class="tool-picker-label"><strong>' + escapeHtml(t.name) + '</strong> <span class="hint">' + escapeHtml(t.slug) + '</span>' +
          '<br><span class="hint">' + escapeHtml(t.description) + '</span></span>' +
          '<input type="checkbox" name="slugs" value="' + escapeHtml(t.slug) + '">' +
          '</label>';
      }).join('');
      var boxes = toolPickerList.querySelectorAll('input[name="slugs"]');
      for (var i = 0; i < boxes.length; i++) {
        boxes[i].addEventListener('change', updateSelectedCount);
      }
      updateSelectedCount();
    }

    function loadToolsForToolkit(provider, toolkit) {
      if (!toolPickerList || !addSubmitBtn || !selectAllBtn) return;
      toolPickerList.innerHTML = '<p class="hint">Loading tools&hellip;</p>';
      addSubmitBtn.disabled = true;
      selectAllBtn.disabled = true;
      fetch('/gateways/' + encodeURIComponent(provider) + '/tools?toolkit=' + encodeURIComponent(toolkit))
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (result) {
          if (!result.ok) throw new Error(result.body.error || 'request failed');
          currentTools = result.body.tools || [];
          renderToolPicker(currentTools, toolFilter ? toolFilter.value : '');
          addSubmitBtn.disabled = false;
          selectAllBtn.disabled = false;
        })
        .catch(function (err) {
          toolPickerList.innerHTML = '<p class="error">Could not load tools: ' + escapeHtml(err.message) + '</p>';
        });
    }

    function loadGatewayConnectionsFor(provider) {
      if (!toolkitSelect || !toolPickerList) return;
      var meta = GW_META[provider] || { name: provider, docsUrl: '', docsLabel: '' };
      currentConnections = [];
      currentTools = [];
      if (addSubmitBtn) addSubmitBtn.disabled = true;
      if (selectAllBtn) selectAllBtn.disabled = true;
      if (selectedCountEl) selectedCountEl.textContent = '';
      toolkitSelect.innerHTML = '<option value="">Loading apps&hellip;</option>';
      toolPickerList.innerHTML = '<p class="hint">Pick an app above first.</p>';
      fetch('/gateways/' + encodeURIComponent(provider) + '/connections', { cache: 'no-store' })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not load connected apps');
          var active = (res.body.connections || []).filter(function (c) { return c.status === 'ACTIVE'; });
          currentConnections = active;
          var toolkits = [];
          for (var i = 0; i < active.length; i++) {
            if (toolkits.indexOf(active[i].toolkit) === -1) toolkits.push(active[i].toolkit);
          }
          if (!toolkits.length) {
            toolkitSelect.innerHTML = '<option value="">No connected apps</option>';
            toolPickerList.innerHTML = '<p class="hint">No active apps found in your ' + escapeHtml(meta.name) + ' account yet. Connect apps in your ' + escapeHtml(meta.name) + ' dashboard, then reopen this popup.</p>';
            return;
          }
          toolkitSelect.innerHTML = '<option value="">Choose an app&hellip;</option>' +
            toolkits.map(function (t) { return '<option value="' + escapeHtml(t) + '">' + escapeHtml(t) + '</option>'; }).join('');
        })
        .catch(function (err) {
          toolkitSelect.innerHTML = '<option value="">Gateway not connected</option>';
          toolPickerList.innerHTML = '<p class="error">Could not load connected apps: ' + escapeHtml(err.message) + '</p>' +
            '<p class="hint">Click <strong>Connect</strong> on ' + escapeHtml(meta.name) + ' first to add credentials.</p>';
        });
    }

    function resetAddForm() {
      if (!addForm) return;
      addForm.reset();
      currentTools = [];
      currentConnections = [];
      nameAutoFilledAs = '';
      if (addError) addError.textContent = '';
      if (selectedCountEl) selectedCountEl.textContent = '';
      if (selectAllBtn) selectAllBtn.disabled = true;
      if (addSubmitBtn) {
        addSubmitBtn.disabled = true;
        addSubmitBtn.textContent = 'Add';
      }
      if (toolPickerList) toolPickerList.innerHTML = '<p class="hint">Pick an app above first.</p>';
    }

    function resetConnectForm() {
      if (!connectForm) return;
      connectForm.reset();
      if (connectError) connectError.textContent = '';
      if (connectSubmit) connectSubmit.disabled = false;
    }

    if (connectCancel) connectCancel.addEventListener('click', resetConnectForm);
    if (addCancelBtn) addCancelBtn.addEventListener('click', resetAddForm);

    if (selectAllBtn) {
      selectAllBtn.addEventListener('click', function () {
        var boxes = toolPickerList.querySelectorAll('input[name="slugs"]');
        if (!boxes.length) return;
        var allChecked = Array.prototype.every.call(boxes, function (b) { return b.checked; });
        for (var i = 0; i < boxes.length; i++) boxes[i].checked = !allChecked;
        updateSelectedCount();
      });
    }

    if (providerSelect) {
      providerSelect.addEventListener('change', function () {
        var prov = selectedProvider();
        syncNameHint(prov);
        loadGatewayConnectionsFor(prov);
      });
    }

    if (toolkitSelect) {
      toolkitSelect.addEventListener('change', function () {
        var toolkit = toolkitSelect.value;
        if (!toolkit) {
          toolPickerList.innerHTML = '<p class="hint">Pick an app above first.</p>';
          addSubmitBtn.disabled = true;
          selectAllBtn.disabled = true;
          selectedCountEl.textContent = '';
          return;
        }
        var cleanLabel = toolkit.toLowerCase().replace(/[^a-z0-9_-]+/g, '_');
        if (nameInput && (!nameInput.value || nameInput.value === nameAutoFilledAs)) {
          nameInput.value = cleanLabel;
          nameAutoFilledAs = cleanLabel;
        }
        loadToolsForToolkit(selectedProvider(), toolkit);
      });
    }

    if (toolFilter) {
      toolFilter.addEventListener('input', function () {
        renderToolPicker(currentTools, toolFilter.value);
      });
    }

    if (connectForm) {
      connectForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        if (connectError) connectError.textContent = '';
        var provider = (connectProviderInput && connectProviderInput.value) || 'composio';
        var formData = new FormData(connectForm);
        var payload = {};
        formData.forEach(function (val, key) {
          if (key === 'provider') return;
          var s = String(val || '').trim();
          if (s) payload[key] = s;
        });
        connectSubmit.disabled = true;
        connectSubmit.textContent = 'Verifying' + String.fromCharCode(8230);
        fetch('/config/gateways/' + encodeURIComponent(provider) + '/connect', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not connect gateway');
            connectForm.querySelectorAll('input[type="password"]').forEach(function (inp) { inp.value = ''; });
            applyGatewayStatus(res.body);
            closeEditDialog(connectForm);
            loadGatewayTab(name, true);
          })
          .catch(function (err) {
            if (connectError) connectError.textContent = err.message || 'Could not connect gateway';
            connectSubmit.disabled = false;
            connectSubmit.textContent = 'Connect';
          });
      });
    }

    if (addForm) {
      addForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        if (addError) addError.textContent = '';
        var checked = addForm.querySelectorAll('input[name="slugs"]:checked');
        var slugs = Array.prototype.map.call(checked, function (cb) { return cb.value; });
        if (!slugs.length) {
          if (addError) addError.textContent = 'Pick at least one tool.';
          return;
        }
        var data = new FormData(addForm);
        var toolkit = String(data.get('toolkit') || '');
        var matchedConn = currentConnections.filter(function (c) { return c.toolkit === toolkit && c.wordId; })[0];
        var body = {
          provider: data.get('provider'),
          name: data.get('name'),
          slugs: slugs,
        };
        if (toolkit) body.toolkit = toolkit;
        if (matchedConn && matchedConn.wordId) body.connectionId = matchedConn.wordId;
        var decision = data.get('decision');
        if (decision) body.decision = decision;

        addSubmitBtn.disabled = true;
        addSubmitBtn.textContent = 'Adding' + String.fromCharCode(8230);

        fetch('/agents/' + encodeURIComponent(name) + '/gateway-tools', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (result) {
            if (!result.ok) throw new Error(result.body.error || 'request failed');
            closeEditDialog(addForm);
            applyGatewaySources(name, result.body.sources || []);
            refreshActauthDependentPanels(name);
          })
          .catch(function (err) {
            if (addError) addError.textContent = err.message;
            addSubmitBtn.disabled = false;
            addSubmitBtn.textContent = 'Add';
          });
      });
    }

    var toolsHost = detail.querySelector('[data-tab-panel="setup-tools"]') || detail;
    toolsHost.addEventListener('click', function (ev) {
      var openTool = ev.target && ev.target.closest && ev.target.closest('.open-gateway-tool-form');
      if (openTool && addForm) {
        resetAddForm();
        var gateways = (lastGatewayStatus && lastGatewayStatus.gateways) || [];
        var firstConnected = gateways.filter(function (g) { return g.connected; })[0];
        var initialProv = firstConnected ? firstConnected.provider : 'composio';
        if (providerSelect) providerSelect.value = initialProv;
        syncNameHint(initialProv);
        loadGatewayConnectionsFor(initialProv);
        openEditDialog(addForm);
        return;
      }
      var openConnect = ev.target && ev.target.closest && ev.target.closest('.open-gateway-connect-form');
      if (openConnect && connectForm) {
        var prov = openConnect.getAttribute('data-gw-provider') || 'composio';
        var meta = GW_META[prov] || GW_META.composio;
        var gatewaysList = (lastGatewayStatus && lastGatewayStatus.gateways) || [];
        var info = gatewaysList.filter(function (g) { return g.provider === prov; })[0];
        var isUpdate = Boolean(info && info.connected);
        if (connectProviderInput) connectProviderInput.value = prov;
        if (connectFieldsHost) connectFieldsHost.innerHTML = renderGatewayConnectFields(prov, info);
        if (connectError) connectError.textContent = '';
        if (connectHeading) connectHeading.textContent = (isUpdate ? 'Update ' : 'Connect ') + meta.name + ' Gateway';
        if (connectLead) connectLead.innerHTML = escapeHtml(meta.summary) + ' Credentials are stored on this server in workspace <code>.env</code>.';
        if (connectSubmit) {
          connectSubmit.disabled = false;
          connectSubmit.textContent = isUpdate ? 'Save credentials' : 'Connect';
        }
        openEditDialog(connectForm);
        var firstInput = connectFieldsHost && connectFieldsHost.querySelector('input');
        if (firstInput) firstInput.focus();
        return;
      }
      var disconnectBtn = ev.target && ev.target.closest && ev.target.closest('.gateway-disconnect-btn');
      if (disconnectBtn) {
        var dProv = disconnectBtn.getAttribute('data-gw-provider') || 'composio';
        var dMeta = GW_META[dProv] || { name: dProv };
        if (!confirm('Disconnect ' + dMeta.name + ' Gateway for this workspace? Agents cannot browse or execute ' + dMeta.name + ' gateway tools until reconnected.')) return;
        disconnectBtn.disabled = true;
        fetch('/config/gateways/' + encodeURIComponent(dProv) + '/disconnect', { method: 'POST' })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not disconnect gateway');
            applyGatewayStatus(res.body);
            loadGatewayTab(name, true);
          })
          .catch(function (err) {
            alert('Could not disconnect: ' + err.message);
            disconnectBtn.disabled = false;
          });
      }
    });
  }

  function applyGatewaySources(name, sources) {
    lastGatewaySources = sources || [];
    var content = gatewayContentEl();
    if (!content) return;
    gatewayLoadedFor = name;
    content.innerHTML = renderGatewayHtml(lastGatewaySources);
    wireGatewayHandlers(name);
  }

  // force: true bypasses describeGatewayTools' own cache (see its own
  // doc comment) — the "Refresh" button's case, for when an operator
  // actually wants a live re-check (e.g. after reconnecting an account),
  // not the default tab-open case, which is happy with whatever a prior
  // load in this same gateway-tools.yml's lifetime already found.
  function renderCodeToolFormHtml() {
    return '<form class="add-source" id="codeToolForm">' +
      '<label>Tool name <span class="hint">(snake_case, e.g. check_inventory)</span>' +
        '<span style="display:flex;gap:8px"><input type="text" name="name" id="codeToolNameInput" required pattern="[a-z][a-z0-9_]*" placeholder="check_inventory" style="flex:1"><button type="button" id="codeToolLoadBtn">Load template</button></span>' +
      '</label>' +
      '<label>TypeScript source <span class="hint">(must export camelCase ToolDefinition matching name)</span>' +
        '<textarea name="code" id="codeToolCodeInput" class="code-tool-src" required spellcheck="false"></textarea>' +
      '</label>' +
      '<label>Permission' +
        '<select name="decision" id="codeToolDecision">' +
          '<option value="">Auto (allow if safe: true, ask otherwise)</option>' +
          '<option value="allow">allow</option>' +
          '<option value="ask">ask</option>' +
          '<option value="deny">deny</option>' +
        '</select>' +
      '</label>' +
      '<label class="http-tool-inline-label"><input type="checkbox" name="overwrite" id="codeToolOverwrite"> Overwrite if file already exists</label>' +
      '<div id="codeToolError" class="error"></div>' +
      '<div class="ed-actions"><button type="button" data-dialog-cancel>Cancel</button><button type="submit" id="codeToolSubmitBtn" class="primary">Save &amp; attach tool</button></div>' +
    '</form>';
  }

  function wireCodeToolFormHandlers(name) {
    var form = detail.querySelector('#codeToolForm');
    if (!form) return;
    var nameInput = detail.querySelector('#codeToolNameInput');
    var codeInput = detail.querySelector('#codeToolCodeInput');
    var loadBtn = detail.querySelector('#codeToolLoadBtn');
    var overwriteInput = detail.querySelector('#codeToolOverwrite');
    var errEl = detail.querySelector('#codeToolError');
    var submitBtn = detail.querySelector('#codeToolSubmitBtn');

    function fetchTemplate(toolName) {
      var tn = String(toolName || 'custom_tool').trim() || 'custom_tool';
      errEl.textContent = '';
      fetch('/agents/' + encodeURIComponent(name) + '/tools/code?name=' + encodeURIComponent(tn), { headers: { accept: 'application/json' } })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not load template');
          if (res.body.enabled === false) {
            errEl.textContent = 'In-browser TypeScript code tools are disabled on this server (LOOPENGINE_CODE_TOOLS=off).';
            submitBtn.disabled = true;
            return;
          }
          codeInput.value = res.body.code || '';
          overwriteInput.checked = Boolean(res.body.exists);
        })
        .catch(function (err) { errEl.textContent = err.message || 'Could not load template'; });
    }

    var toolsHost = detail.querySelector('[data-tab-panel="setup-tools"]') || detail;
    toolsHost.addEventListener('click', function (ev) {
      var openHit = ev.target && ev.target.closest && ev.target.closest('.open-code-tool-form');
      if (openHit) {
        errEl.textContent = '';
        if (!nameInput.value.trim()) nameInput.value = 'custom_tool';
        if (!codeInput.value.trim()) fetchTemplate(nameInput.value.trim());
        openEditDialog(form);
        return;
      }
      var editHit = ev.target && ev.target.closest && ev.target.closest('.edit-code-tool-btn');
      if (editHit) {
        var tn = editHit.getAttribute('data-name') || 'custom_tool';
        errEl.textContent = '';
        nameInput.value = tn;
        fetchTemplate(tn);
        openEditDialog(form);
      }
    });
    loadBtn.addEventListener('click', function () { fetchTemplate(nameInput.value.trim()); });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      errEl.textContent = '';
      submitBtn.disabled = true;
      submitBtn.textContent = 'Compiling & attaching' + String.fromCharCode(8230);
      var decisionVal = detail.querySelector('#codeToolDecision').value;
      var payload = {
        name: nameInput.value.trim(),
        code: codeInput.value,
        overwrite: overwriteInput.checked,
      };
      if (decisionVal) payload.decision = decisionVal;
      fetch('/agents/' + encodeURIComponent(name) + '/tools/code', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not save code tool');
          closeEditDialog(form);
          selectAgent(name);
        })
        .catch(function (err) {
          errEl.textContent = err.message || 'Could not save code tool';
          submitBtn.disabled = false;
          submitBtn.textContent = 'Save & attach tool';
        });
    });
  }

  function loadGatewayTab(name, force) {
    var content = gatewayContentEl();
    if (!content) return;
    content.innerHTML = '<p class="hint">Loading&hellip;</p>';
    fetch('/agents/' + encodeURIComponent(name) + '/gateway-tools' + (force ? '?refresh=1' : ''))
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (currentName !== name) return;
        applyGatewaySources(name, data.sources || []);
      })
      .catch(function (err) {
        if (currentName !== name) return;
        content.innerHTML = '<p class="error">Could not load gateway tools: ' + escapeHtml(err.message) + '</p>';
      });
  }`
