// Workflow input schema, editor, draft/publish dialogs, and webhook trigger forms.
import { WORKFLOW_SECTIONS_SCRIPT } from '../workflow-sections.js'

export const workflowsEditorScript: string = `  // ---- An input's type (core/input-schema.ts), as the editor offers it:
  // a type, or text with a format. "" is plain text.
  var INPUT_KINDS = [['', 'Text'], ['string:email', 'Email'], ['string:date', 'Date'], ['string:uri', 'Link'], ['number', 'Number'], ['integer', 'Whole number'], ['boolean', 'Yes or no'], ['array', 'List (JSON)'], ['object', 'Object (JSON)']];
  function inputKindOf(spec) {
    if (!spec || !spec.type || spec.type === 'string') return spec && spec.format ? 'string:' + spec.format : '';
    return spec.type;
  }
  // An input's type and limits in words, for the contract.
  function inputTypeText(spec) {
    var kind = inputKindOf(spec);
    var label = INPUT_KINDS.filter(function (k) { return k[0] === kind; })[0];
    var parts = [];
    if (kind) parts.push(label ? label[1].toLowerCase() : kind);
    if (spec.enum) parts.push('one of ' + spec.enum.join(', '));
    if (spec.minimum != null) parts.push('at least ' + spec.minimum);
    if (spec.maximum != null) parts.push('at most ' + spec.maximum);
    if (spec.pattern) parts.push('matching ' + spec.pattern);
    if (spec.default !== undefined) parts.push('default ' + (typeof spec.default === 'string' ? spec.default : JSON.stringify(spec.default)));
    return parts.join(', ');
  }
  // The field a run's value is typed into: a choice for allowed values or
  // yes/no, a number or a date picker, else a box that grows.
  function inputControlHtml(fieldName, spec, required) {
    var req = required ? ' required' : '';
    var ph = escapeHtml(spec.description || '');
    var dflt = spec.default !== undefined ? (typeof spec.default === 'string' ? spec.default : JSON.stringify(spec.default)) : '';
    var opt = function (v, label, sel) { return '<option value="' + escapeHtml(v) + '"' + (sel ? ' selected' : '') + '>' + escapeHtml(label) + '</option>'; };
    if (spec.enum && spec.enum.length) {
      return '<select name="' + escapeHtml(fieldName) + '"' + req + '>' + opt('', required ? 'Choose' + String.fromCharCode(8230) : '(none)', !dflt) +
        spec.enum.map(function (v) { return opt(String(v), String(v), String(v) === dflt); }).join('') + '</select>';
    }
    if (spec.type === 'boolean') return '<select name="' + escapeHtml(fieldName) + '"' + req + '>' + opt('', required ? 'Choose' + String.fromCharCode(8230) : '(none)', !dflt) + opt('true', 'Yes', dflt === 'true') + opt('false', 'No', dflt === 'false') + '</select>';
    if (spec.type === 'number' || spec.type === 'integer') return '<input type="number" name="' + escapeHtml(fieldName) + '"' + req + (spec.type === 'integer' ? ' step="1"' : ' step="any"') + (spec.minimum != null ? ' min="' + spec.minimum + '"' : '') + (spec.maximum != null ? ' max="' + spec.maximum + '"' : '') + ' placeholder="' + ph + '" value="' + escapeHtml(dflt) + '">';
    if (spec.format === 'date') return '<input type="date" name="' + escapeHtml(fieldName) + '"' + req + ' value="' + escapeHtml(dflt) + '">';
    return '<textarea rows="1" name="' + escapeHtml(fieldName) + '"' + req + ' placeholder="' + ph + '">' + escapeHtml(dflt) + '</textarea>';
  }

  // ---- The workflow editor: its title, its instructions (the skill body)
  // and the values a run is given. What starts it is on the card.
  function workflowParamRowHtml(pname, spec) {
    var kind = inputKindOf(spec);
    var dflt = spec && spec.default !== undefined ? (typeof spec.default === 'string' ? spec.default : JSON.stringify(spec.default)) : '';
    // Limits the editor has no field for (a pattern, a minimum…), kept as
    // they are when the row is saved.
    var kept = {};
    ['pattern', 'minimum', 'maximum', 'minLength', 'maxLength'].forEach(function (k) { if (spec && spec[k] !== undefined) kept[k] = spec[k]; });
    var hasLimits = Boolean((spec && spec.enum && spec.enum.length) || dflt);
    return '<div class="workflow-param-row" data-kept="' + escapeHtml(JSON.stringify(kept)) + '">' +
      '<div class="wp-line"><input class="wp-name" aria-label="Input name" placeholder="order_number" value="' + escapeHtml(pname || '') + '">' +
        '<select class="wp-type" aria-label="Type">' + INPUT_KINDS.map(function (k) { return '<option value="' + k[0] + '"' + (k[0] === kind ? ' selected' : '') + '>' + k[1] + '</option>'; }).join('') + '</select>' +
        '<button type="button" class="wp-remove" aria-label="Remove this input" title="Remove">&times;</button></div>' +
      '<input class="wp-desc" aria-label="What it is" placeholder="What it is, e.g. The order to check" value="' + escapeHtml((spec && spec.description) || '') + '">' +
      '<div class="wp-line wp-line-foot"><label class="wp-req"><input type="checkbox" class="wp-required"' + (spec && spec.required ? ' checked' : '') + '> Required</label>' +
        '<details class="wp-more"' + (hasLimits ? ' open' : '') + '><summary>Allowed values and default</summary>' +
        '<div class="wp-limits"><input class="wp-enum" aria-label="Allowed values" placeholder="Allowed values, comma-separated" value="' + escapeHtml(spec && spec.enum ? spec.enum.join(', ') : '') + '">' +
          '<input class="wp-default" aria-label="Default" placeholder="Default" value="' + escapeHtml(dflt) + '"></div></details></div></div>';
  }
  // A row's input, as saved: its description, whether it's required, and
  // its type, allowed values and default. The server checks them.
  function paramFromRow(row) {
    var kind = row.querySelector('.wp-type').value;
    var p = { description: row.querySelector('.wp-desc').value.trim(), required: row.querySelector('.wp-required').checked };
    if (kind.indexOf('string:') === 0) p.format = kind.slice(7);
    else if (kind) p.type = kind;
    var numeric = p.type === 'number' || p.type === 'integer';
    var allowed = row.querySelector('.wp-enum').value.split(',').map(function (v) { return v.trim(); }).filter(Boolean);
    if (allowed.length) p.enum = numeric ? allowed.map(Number) : allowed;
    var d = row.querySelector('.wp-default').value.trim();
    if (d) p['default'] = d;
    // The limits it had, where they still fit its type.
    var kept = {};
    try { kept = JSON.parse(row.getAttribute('data-kept') || '{}'); } catch (e) {}
    Object.keys(kept).forEach(function (k) {
      var forNumbers = k === 'minimum' || k === 'maximum';
      if (forNumbers ? numeric : !p.type) p[k] = kept[k];
    });
    return p;
  }

  ${WORKFLOW_SECTIONS_SCRIPT}

  function workflowEditorHtml(w, heading) {
    var rows = Object.keys(w.parameters || {}).map(function (p) { return workflowParamRowHtml(p, w.parameters[p]); }).join('');
    var RSQ2 = String.fromCharCode(8217);
    // More options start open only when one of them is set.
    var moreOpen = Boolean(w.output || w.outputSchema || w.model);
    return '<form class="workflow-editor-form wfe">' +
      '<div class="wfe-head"><div class="wfe-title"><h2>' + heading + '</h2><span class="wfe-id">ID <code>' + escapeHtml(w.id) + '</code></span></div>' +
        '<button type="button" class="wp-cancel">Cancel</button><button type="submit" class="primary wp-save-draft">Save as draft</button><button type="submit" class="primary wp-save-publish" hidden>Save and review</button></div>' +
      '<div class="wfe-body">' +
        '<div class="wfe-main">' +
          '<label class="wfe-field"><span class="wfe-k">Title</span><input name="title" maxlength="120" value="' + escapeHtml(w.title) + '"></label>' +
          '<label class="wfe-field"><span class="wfe-k">Description</span><input name="description" maxlength="500" required value="' + escapeHtml(w.description) + '">' +
            '<span class="wfe-hint">One line on what it does. In Chat, the agent uses it to recognise the workflow.</span></label>' +
          '<div class="wfe-field wfe-instr"><div class="wfe-row"><label class="wfe-k" for="wpInstructions">Instructions</label><span class="wfe-hint">What the agent is told on every run. Write <code>$name</code> for an input' + RSQ2 + 's value.</span><button type="button" class="wp-preview">Preview</button></div>' +
            '<div class="wp-preview-box" hidden><div class="wfe-hint">What a run starts with, with sample values (not saved):</div><pre class="wp-preview-text"></pre></div>' +
            '<textarea id="wpInstructions" name="instructions" maxlength="30000" rows="16" required>' + escapeHtml(w.instructions) + '</textarea>' +
            '<div class="wp-sections"><span class="wfe-hint">Add a section:</span>' + workflowSectionButtonsHtml() + '</div>' +
            '<p class="wfe-hint workflow-editor-check" style="margin:0"></p></div>' +
        '</div>' +
        '<div class="wfe-side">' +
          '<div class="wfe-field"><div class="wfe-row"><span class="wfe-k">Inputs</span><span class="wfe-hint">Values each run is given; apps send them as params.</span></div>' +
            '<div class="workflow-param-rows">' + rows + '</div>' +
            '<button type="button" class="wp-add">+ Add input</button>' +
            '<p class="wfe-hint wp-long-note">A long input, like an email or a thread, is listed above the instructions: refer to it by name (the customer' + RSQ2 + 's email, above) rather than writing $name.</p></div>' +
          '<details class="wfe-more"' + (moreOpen ? ' open' : '') + '><summary>More options <span class="wfe-hint">result format, output schema, model</span></summary>' +
            '<label class="wfe-field"><span class="wfe-k">Result format <span class="wfe-opt">optional</span></span>' +
              '<span class="wfe-hint">Most workflows leave this empty, and the agent replies in its own words. Fill it in only when the reply must follow a set shape, e.g. ' + String.fromCharCode(8220) + 'The draft only, then a line Flag: reason if a person must act.' + String.fromCharCode(8221) + '</span>' +
              '<textarea name="output" rows="2" maxlength="2000">' + escapeHtml(w.output || '') + '</textarea></label>' +
            '<label class="wfe-field"><span class="wfe-k">Output schema <span class="wfe-opt">optional</span></span>' +
              '<span class="wfe-hint">A JSON Schema the result must match, for apps and the next workflow in a chain. A result that doesn' + RSQ2 + 't match goes back to the agent to fix, twice at most.</span>' +
              '<textarea name="outputSchema" class="wp-schema" rows="5" spellcheck="false" placeholder="' + escapeHtml('{ "type": "object", "properties": { "summary": { "type": "string" } }, "required": ["summary"] }') + '">' + escapeHtml(w.outputSchema ? JSON.stringify(w.outputSchema, null, 2) : '') + '</textarea></label>' +
            '<div class="wfe-field"><span class="wfe-k">Model <span class="wfe-opt">optional</span></span>' +
              '<span class="wfe-hint">For this workflow only. Empty uses the agent' + RSQ2 + 's' + (workflowsMeta.agentModel ? ', ' + escapeHtml(workflowsMeta.agentModel) : '') + '.</span>' +
              '<div class="wp-model-row"><select name="modelProvider" aria-label="Provider"><option value="">The agent' + RSQ2 + 's model</option>' +
                ['openai', 'anthropic', 'gemini', 'deepseek', 'kimi', 'glm', 'xai', 'meta'].map(function (p) { return '<option value="' + p + '"' + (w.model && w.model.provider === p ? ' selected' : '') + '>' + p + '</option>'; }).join('') +
              '</select><input name="modelName" aria-label="Model name" placeholder="e.g. gpt-6.1-sol" value="' + escapeHtml((w.model && w.model.model) || '') + '"></div></div>' +
          '</details>' +
        '</div>' +
      '</div>' +
      '<div class="wfe-foot">' +
        // Save and review shows once the workspace's Publishing setting is
        // known not to require review (openWorkflowEditor).
        '<label class="wp-note-field" hidden><span class="wfe-k">What changed <span class="wfe-opt">optional</span></span><input name="publishNote" maxlength="500" placeholder="e.g. Ask for the order number before looking it up"></label>' +
        '<span class="wfe-hint wp-save-hint">Runs keep using the published workflow until you publish.</span>' +
        '<div class="wfe-hint workflow-editor-result" role="status"></div>' +
      '</div></form>';
  }

  // Placeholders the instructions use that no parameter declares, and
  // declared parameters nothing uses.
  function workflowPlaceholderCheck(w, form) {
    var used = {};
    var pattern = new RegExp('[$]([a-z_][a-z0-9_]*)', 'g');
    var text = form.querySelector('[name="instructions"]').value;
    var m;
    while ((m = pattern.exec(text))) used[m[1]] = true;
    var declared = {};
    var names = form.querySelectorAll('.wp-name');
    for (var i = 0; i < names.length; i++) if (names[i].value.trim()) declared[names[i].value.trim()] = true;
    var notes = [];
    var missing = Object.keys(used).filter(function (n) { return !declared[n]; });
    var unused = Object.keys(declared).filter(function (n) { return !used[n]; });
    if (missing.length) notes.push('Uses ' + missing.map(function (n) { return '$' + n; }).join(', ') + ', which ' + (missing.length > 1 ? 'aren' : 'isn') + String.fromCharCode(8217) + 't an input: add ' + (missing.length > 1 ? 'them' : 'it') + ' under Inputs, or the text stays as written.');
    if (unused.length) notes.push(unused.join(', ') + ' ' + (unused.length > 1 ? 'aren' : 'isn') + String.fromCharCode(8217) + 't written in the instructions: each run adds ' + (unused.length > 1 ? 'them' : 'it') + ' with the inputs, above the instructions.');
    form.querySelector('.workflow-editor-check').textContent = notes.join(' ');
  }

  // A workflow with its draft's edits over it, for the editor.
  function withDraftFields(w) {
    if (!w.draft) return w;
    var f = w.draft.fields || {};
    var out = {};
    Object.keys(w).forEach(function (k) { out[k] = w[k]; });
    ['title', 'description', 'instructions', 'parameters', 'output', 'outputSchema', 'model'].forEach(function (k) {
      if (f[k] !== undefined) out[k] = f[k] === null ? undefined : f[k];
    });
    return out;
  }

  // A draft not yet published: who saved it and when, and what to do.
  function workflowDraftBannerHtml(w) {
    if (!w.draft) return '';
    var d = w.draft;
    var at = new Date(d.savedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    return '<div class="wf-draft" role="status"><span class="le-pill warn">Draft</span>' +
      '<span>Not published' + (d.savedBy ? ': saved by ' + escapeHtml(d.savedBy) : ': saved') + ', ' + escapeHtml(at) + '. Runs use the published workflow until you publish it.</span>' +
      '<span class="wf-draft-actions"><button type="button" class="primary wf-draft-publish">Review and publish</button><button type="button" class="wf-draft-edit">Edit draft</button><button type="button" class="delete-btn wf-draft-discard">Discard</button></span></div>';
  }

  // The steps it was created without a tool for (core/workflows.ts's
  // todos): where to add one, and Done once it has it.
  function workflowTodosHtml(w, name) {
    if (!w.todos || !w.todos.length) return '';
    var apps = '/agents/config?agent=' + encodeURIComponent(name) + '&tab=abilities';
    return '<div class="wf-todos" role="status"><strong>To do</strong><ul>' + w.todos.map(function (t) {
      return '<li><span>Find or add a tool for <b>' + escapeHtml(t.step) + '</b>' + (t.missing ? ': ' + escapeHtml(t.missing) : '') + '</span>' +
        '<span class="wf-todo-actions"><a href="' + apps + '">Abilities and apps</a><button type="button" class="plain wf-todo-done" data-step="' + escapeHtml(t.step) + '">Done</button></span></li>';
    }).join('') + '</ul><span class="hint">Then edit the workflow so that step uses the tool.</span></div>';
  }
  function wireTodos(name, card) {
    var id = card.dataset.workflow;
    var buttons = card.querySelectorAll('.wf-todo-done');
    for (var i = 0; i < buttons.length; i++) buttons[i].addEventListener('click', function (ev) {
      var btn = ev.currentTarget;
      btn.disabled = true;
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(id) + '/todos', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ step: btn.dataset.step }) }).then(function (r) {
        if (!r.ok) { btn.disabled = false; return; }
        if (workflowsById[id]) workflowsById[id].todos = r.body.todos;
        var li = btn.closest('li');
        var box = btn.closest('.wf-todos');
        if (li) li.remove();
        if (box && !box.querySelector('li')) box.remove();
      });
    });
  }

  // The Workflow tab's Tools: limit it to what it uses, or Choose tools
  // (ticks by app, search, Save). Saved straight away; its next run
  // follows it.
  function wireToolList(name, card) {
    var id = card.dataset.workflow;
    var section = card.querySelector('.wf-tools');
    if (!section) return;
    var panel = section.querySelector('.wf-tp');
    var w = function () { return workflowsById[id] || {}; };
    var picked = {};
    var filter = '';
    var expanded = {};
    var save = function (list, btn) {
      if (btn) { btn.disabled = true; btn.textContent = 'Saving' + String.fromCharCode(8230); }
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(id) + '/draft', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ allowedTools: list }) }).then(function (r) {
        if (!r.ok) { if (btn) { btn.disabled = false; btn.textContent = 'Save to draft'; } return; }
        workflowTabs[id] = 'overview';
        loadWorkflowsSection(name);
      }).catch(function () {
        if (btn) { btn.disabled = false; btn.textContent = 'Save to draft'; }
      });
    };
    var draw = function () {
      var keep = panel.querySelector('.wf-tp-list');
      var top = keep ? keep.scrollTop : 0;
      panel.innerHTML = toolPickerHtml(w(), picked, filter, expanded);
      var list = panel.querySelector('.wf-tp-list');
      if (list) list.scrollTop = top;
      // Some of an app's tools on: its box shows it.
      panel.querySelectorAll('.wf-tp-gcheck[data-some]').forEach(function (c) { c.indeterminate = true; });
    };
    var open = function () {
      picked = {};
      offeredTools(w()).forEach(function (t) { picked[t.name] = true; });
      filter = '';
      // Open: the apps it uses tools of, or the only one.
      expanded = {};
      var groups = toolGroups(workflowsMeta.agentTools || []);
      groups.forEach(function (g) { if (groups.length === 1 || g.tools.some(function (t) { return picked[t.name]; })) expanded[g.name] = true; });
      panel.hidden = false;
      draw();
      var chooseBtn = section.querySelector('.wf-tools-choose');
      if (chooseBtn) chooseBtn.textContent = 'Close';
    };
    var close = function () {
      panel.hidden = true;
      panel.innerHTML = '';
      var chooseBtn = section.querySelector('.wf-tools-choose');
      if (chooseBtn) chooseBtn.textContent = 'Choose tools';
    };
    section.addEventListener('click', function (ev) {
      var t = ev.target;
      if (t.closest('.wf-tools-choose')) { if (panel.hidden) open(); else close(); return; }
      // A tool: what it does, in full, under its app; again to close.
      var chip = t.closest('.wf-tool-btn');
      if (chip) {
        var group = chip.closest('.wf-tools-group');
        var info = group.querySelector('.wf-tool-info');
        var was = chip.getAttribute('aria-expanded') === 'true';
        group.querySelectorAll('.wf-tool-btn').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
        if (was) { info.hidden = true; return; }
        var tool = (workflowsMeta.agentTools || []).filter(function (x) { return x.name === chip.dataset.tool; })[0] || {};
        var fixed = textNamesTool(effectiveInstructions(w()), chip.dataset.tool);
        info.innerHTML = '<div><code>' + escapeHtml(chip.dataset.tool) + '</code> <span class="wf-tool ' + escapeHtml(tool.decision || '') + '" style="border:0;padding:0;background:none;font-family:inherit"><span class="wf-tool-dot"></span>' + (TOOL_DECISION[tool.decision] || '') + '</span></div>' +
          '<div>' + escapeHtml(tool.description || 'No description.') + '</div>' +
          '<div class="hint">' + (fixed ? 'Named in its instructions, so always offered.' : 'On its tool list: remove it with Choose tools.') + (tool.tokens ? ' About ' + tokensText(tool.tokens) + ' tokens per model call.' : '') + '</div>';
        info.hidden = false;
        chip.setAttribute('aria-expanded', 'true');
        return;
      }
      // The tools its instructions name, as the draft has them.
      if (t.closest('.wf-tools-only')) { save((workflowsMeta.agentTools || []).filter(function (x) { return textNamesTool(effectiveInstructions(w()), x.name); }).map(function (x) { return x.name; }), t.closest('button')); return; }
      if (t.closest('.wf-tp-cancel')) { close(); return; }
      var toggle = t.closest('.wf-tp-gtoggle');
      if (toggle) { expanded[toggle.dataset.group] = toggle.getAttribute('aria-expanded') !== 'true'; draw(); return; }
      if (t.closest('.wf-tp-all')) { save(null, t.closest('button')); return; }
      if (t.closest('.wf-tp-every')) { (workflowsMeta.agentTools || []).forEach(function (x) { picked[x.name] = true; }); draw(); return; }
      if (t.closest('.wf-tp-named')) { picked = {}; draw(); return; }
      if (t.closest('.wf-tp-save')) {
        // Those its instructions name are offered anyway: the list keeps the rest.
        save((workflowsMeta.agentTools || []).filter(function (x) { return picked[x.name] && !textNamesTool(effectiveInstructions(w()), x.name); }).map(function (x) { return x.name; }), t.closest('button'));
      }
    });
    section.addEventListener('change', function (ev) {
      var t = ev.target;
      if (t.classList.contains('wf-tp-check')) { picked[t.dataset.tool] = t.checked; draw(); }
      else if (t.classList.contains('wf-tp-gcheck')) {
        (workflowsMeta.agentTools || []).forEach(function (x) { if ((x.group || 'Its own tools') === t.dataset.group) picked[x.name] = t.checked; });
        draw();
      }
    });
    section.addEventListener('input', function (ev) {
      if (!ev.target.classList.contains('wf-tp-filter')) return;
      filter = ev.target.value;
      draw();
      var input = panel.querySelector('.wf-tp-filter');
      if (input) { input.focus(); input.setSelectionRange(filter.length, filter.length); }
    });
  }

  // Its draft's banner: review and publish, edit it, or discard it.
  function wireDraftBanner(name, card) {
    var id = card.dataset.workflow;
    var base = '/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(id);
    var pub = card.querySelector('.wf-draft-publish');
    if (pub) pub.addEventListener('click', function () { openPublishDialog(name, workflowsById[id]); });
    var editDraft = card.querySelector('.wf-draft-edit');
    if (editDraft) editDraft.addEventListener('click', function () { openWorkflowEditor(name, card); });
    var discard = card.querySelector('.wf-draft-discard');
    if (discard) discard.addEventListener('click', function () {
      if (discard.getAttribute('data-confirming') !== '1') { discard.setAttribute('data-confirming', '1'); discard.textContent = 'Click again to discard'; return; }
      discard.disabled = true;
      fetchJsonRetryOnce(base + '/draft', { method: 'DELETE' }).then(function () { loadWorkflowsSection(name); });
    });
  }
  // After a change made in place (a webhook's URL is on screen, so the
  // card isn't redrawn): the draft as it is now, and its banner.
  function refreshDraft(name, card) {
    var id = card.dataset.workflow;
    fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(id) + '/draft').then(function (r) {
      if (!r.ok || !workflowsById[id]) return;
      if (r.body.draft) workflowsById[id].draft = r.body.draft;
      else delete workflowsById[id].draft;
      var old = card.querySelector('.wf-draft');
      var html = workflowDraftBannerHtml(workflowsById[id]);
      if (old) old.outerHTML = html || '';
      else if (html) {
        var body = card.querySelector('.wf-row-body');
        if (body) body.insertAdjacentHTML('beforebegin', html);
      }
      wireDraftBanner(name, card);
    });
  }

  // Review and publish: how the draft did on its eval cases, above Publish
  // (core: draftEvalStatus). A draft that breaks a case needs "Publish
  // anyway"; a workflow that requires a passing evaluation can't publish
  // until it has one.
  function publishEvalHtml(ev) {
    if (!ev) return '';
    var plural = function (n) { return n + (n === 1 ? ' case' : ' cases'); };
    var rule = '';
    // Worse on a case, or a case its judge couldn't judge: published only
    // with "Publish anyway" and a reason, kept with the version.
    var anyway = '<div class="wf-pub-anyway-box"><label class="wf-pub-anyway-row"><input type="checkbox" class="wf-pub-anyway"> Publish anyway</label>' +
      '<input class="wf-pub-anyway-why" maxlength="300" placeholder="Why? e.g. it no longer offers refunds, on purpose" hidden></div>';
    var test = '<button type="button" class="wf-pub-test">Evaluate draft first</button>';
    if (ev.state === 'no_cases') return '<div class="wf-pub-eval is-none"><p>No eval cases yet, so it' + String.fromCharCode(8217) + 's published unevaluated. Add eval cases in Draft &amp; Eval, step 2, to check changes before they go live' + ': from then on, a draft must pass them to publish.' + '</p></div>';
    if (ev.state === 'untested' || ev.state === 'stale') return '<div class="wf-pub-eval is-warn"><p><strong>' + (ev.state === 'untested' ? 'The draft hasn' + String.fromCharCode(8217) + 't been evaluated.' : 'The draft changed since its last eval.') + '</strong> Evaluate it on the ' + plural(ev.total) + ' before it goes live.</p>' + rule + test + '</div>';
    var v = ev.verdicts || { better: 0, same: 0, worse: 0, mixed: 0, unjudged: 0 };
    var against = ' than published' + (ev.publishedVersion ? ' v' + ev.publishedVersion : '');
    var counts = [v.better ? v.better + ' better' : '', v.same ? v.same + ' the same' : '', v.worse ? v.worse + ' worse' : '', v.mixed ? v.mixed + ' mixed' : '', v.unjudged ? v.unjudged + ' not judged' : ''].filter(Boolean).join(', ');
    // A case the judge couldn't judge (an error, a rate limit) isn't a pass.
    if (ev.state === 'unjudged') return '<div class="wf-pub-eval is-warn"><p><strong>' + plural((ev.unjudged || []).length) + ' couldn' + String.fromCharCode(8217) + 't be judged</strong> (case ' + (ev.unjudged || []).join(', ') + '), so the eval isn' + String.fromCharCode(8217) + 't finished. Of ' + plural(ev.total) + ': ' + counts + '.</p>' + rule + test + anyway + '</div>';
    if (ev.state === 'broken') return '<div class="wf-pub-eval is-bad"><p><strong>The draft does worse on ' + plural(ev.broken.length) + '</strong> (case ' + ev.broken.join(', ') + ')' + against + '. Of ' + plural(ev.total) + ': ' + counts + '.</p>' + rule +
      anyway + '</div>';
    // Green when it does better somewhere; worse nowhere but no better is neutral.
    return '<div class="wf-pub-eval ' + (v.better ? 'is-good' : 'is-none') + '"><p><strong>Evaluated: the draft does worse on no case' + against + '.</strong> Of ' + plural(ev.total) + ': ' + counts + '.</p></div>';
  }

  // Review and publish: what the draft changes in the published workflow,
  // the version it will be, a note kept with it, then Publish.
  function openPublishDialog(name, w, note) {
    var base = '/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(w.id);
    var holder = document.createElement('div');
    holder.innerHTML = editDialogHtml('<h3>Publish changes</h3>', '<p>' + escapeHtml(w.title) + String.fromCharCode(8217) + 's draft, against the published workflow.</p>', '<div class="wf-publish"><p class="hint">Loading' + String.fromCharCode(8230) + '</p></div>');
    var dialog = holder.firstChild;
    dialog.classList.add('workflow-publish-dialog');
    document.body.appendChild(dialog);
    var body = dialog.querySelector('.wf-publish');
    var close = function () { if (dialog.open) dialog.close(); };
    dialog.addEventListener('close', function () { dialog.remove(); });
    dialog.addEventListener('click', function (ev) { if (ev.target === dialog) close(); });
    dialog.querySelector('.hd-close').addEventListener('click', close);
    dialog.showModal();
    fetchJsonRetryOnce(base + '/draft', { headers: { accept: 'application/json' } }).then(function (r) {
      if (!r.ok) { body.innerHTML = '<p class="error">' + escapeHtml(r.body.error || 'Could not load the draft') + '</p>'; return; }
      var v = r.body;
      if (!v.draft) { body.innerHTML = '<p class="hint">There' + String.fromCharCode(8217) + 's no draft: it was published or discarded.</p>'; return; }
      if (!v.changes.length) {
        body.innerHTML = '<p>The draft is the same as the published workflow: there' + String.fromCharCode(8217) + 's nothing to publish.</p><div class="ed-actions"><button type="button" class="delete-btn wf-pub-discard">Discard the draft</button></div>';
        body.querySelector('.wf-pub-discard').addEventListener('click', function () {
          fetchJsonRetryOnce(base + '/draft', { method: 'DELETE' }).then(function () { close(); loadWorkflowsSection(name); });
        });
        return;
      }
      body.innerHTML =
        '<p class="wf-pub-version">' + (v.current ? 'Publishing makes this <strong>v' + v.next + '</strong> live ' + String.fromCharCode(8212) + ' <strong>v' + v.current + '</strong> is kept in Versions so you can go back anytime.' : 'Publishing makes this live ' + String.fromCharCode(8212) + ' every published change is saved in Versions so you can go back anytime.') + '</p>' +
        (v.stale ? '<p class="wf-pub-stale">The published workflow changed since this draft began (it was version ' + v.draft.basedOn + '). Publishing replaces those changes with the draft' + String.fromCharCode(8217) + 's: check below.</p>' : '') +
        '<h4>What' + String.fromCharCode(8217) + 's changed</h4>' + changeDetailsHtml({ changes: v.changes }) +
        publishEvalHtml(v.evaluation) +
        '<label>Note <span class="hint">(optional: what changed and why, kept with the version)</span><textarea class="wf-pub-note" rows="2" maxlength="500" placeholder="e.g. Ask for the order number before looking it up">' + escapeHtml(note || (v.draft.restoredFrom ? 'Restored version ' + v.draft.restoredFrom : '')) + '</textarea></label>' +
        '<div class="ed-actions"><span class="hint wf-pub-result" role="status"></span><button type="button" class="wf-pub-cancel">Cancel</button><button type="button" class="primary wf-pub-go">Publish version ' + (v.next || '') + '</button></div>';
      body.querySelector('.wf-pub-cancel').addEventListener('click', close);
      var go = body.querySelector('.wf-pub-go');
      // Not evaluated (or changed since): blocked. Worse on a case, or not
      // judged: held until "Publish anyway", with a reason.
      var ev = v.evaluation;
      var anyway = body.querySelector('.wf-pub-anyway');
      var anywayWhy = body.querySelector('.wf-pub-anyway-why');
      var blocked = ev && ev.state !== 'passed' && ev.state !== 'no_cases';
      if (blocked) go.disabled = true;
      if (anyway) {
        var syncAnyway = function () { anywayWhy.hidden = !anyway.checked; go.disabled = !(anyway.checked && anywayWhy.value.trim()); };
        anyway.addEventListener('change', function () { syncAnyway(); if (anyway.checked) anywayWhy.focus(); });
        anywayWhy.addEventListener('input', syncAnyway);
      }
      var testFirst = body.querySelector('.wf-pub-test');
      if (testFirst) testFirst.addEventListener('click', function () {
        testFirst.disabled = true;
        fetchJsonRetryOnce(base + '/evals/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ draft: true }) }).then(function (r) {
          if (!r.ok) { testFirst.disabled = false; body.querySelector('.wf-pub-result').textContent = r.body.error || 'Could not start the evaluation'; return; }
          close();
          workflowTabs[w.id] = 'evaluation';
          loadWorkflowsSection(name);
        });
      });
      go.addEventListener('click', function () {
        go.disabled = true;
        var result = body.querySelector('.wf-pub-result');
        result.textContent = 'Publishing' + String.fromCharCode(8230);
        fetchJsonRetryOnce(base + '/publish', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({ note: body.querySelector('.wf-pub-note').value }, anyway && anyway.checked ? { anyway: anywayWhy.value.trim() } : {})) }).then(function (p) {
          if (!p.ok) { go.disabled = false; result.textContent = p.body.error || 'Could not publish'; return; }
          body.innerHTML = '<p class="wf-pub-done"><span class="le-pill good">Published</span> Version ' + p.body.version + ' is live: every run from now on uses it.</p>' +
            '<div class="ed-actions"><button type="button" class="primary wf-pub-close">Done</button></div>';
          body.querySelector('.wf-pub-close').addEventListener('click', close);
          loadWorkflowsSection(name);
        });
      });
    });
  }

  // Whether this workspace requires review before publishing (Settings,
  // Publishing): then changes are only saved as drafts, published from
  // Review and publish; otherwise Save and review saves, then opens it.
  function reviewRequired() {
    return Promise.resolve(window.leShell && leShell.settings ? leShell.settings() : null).then(function (st) { return Boolean(st && st.requireReview); });
  }
  // Shows the one-step publish buttons in root unless review is required.
  function offerPublish(root) {
    reviewRequired().then(function (required) {
      if (required) return;
      var list = root.querySelectorAll('[data-publish-offer]');
      for (var i = 0; i < list.length; i++) list[i].hidden = false;
    });
  }
  // After "Save and review": the draft just saved, in Review and publish,
  // so it's published only after seeing what changed and how it did on its
  // eval cases (and, where the workflow requires it, once it passes).
  function publishSavedDraft(wfBase, note) {
    var parts = wfBase.split('/');
    var agent = decodeURIComponent(parts[2]), wid = decodeURIComponent(parts[4]);
    openPublishDialog(agent, workflowsById[wid] || { id: wid, title: wid }, note);
    return Promise.resolve({ ok: true, body: { reviewing: true } });
  }

  function openWorkflowEditor(name, card) {
    var published = workflowsById[card.dataset.workflow];
    if (!published) return;
    // With a draft, the editor picks up where it was left.
    var w = withDraftFields(published);
    workflowEditing = true;
    // In a dialog: the editor's code holds its own form, so it needn't sit
    // in the card. Closing it any way (Esc, the backdrop, x, Cancel)
    // discards the edits.
    var dialog = document.createElement('dialog');
    dialog.className = 'workflow-editor-dialog wfe-dialog';
    dialog.setAttribute('aria-label', published.draft ? 'Edit draft' : 'Edit workflow');
    dialog.innerHTML = workflowEditorHtml(w, published.draft ? 'Edit draft' : 'Edit workflow');
    document.body.appendChild(dialog);
    var form = dialog.querySelector('form');
    var rows = form.querySelector('.workflow-param-rows');
    var result = form.querySelector('.workflow-editor-result');
    function check() { workflowPlaceholderCheck(w, form); }
    function close() { workflowEditing = false; if (dialog.open) dialog.close(); }
    dialog.addEventListener('close', function () { workflowEditing = false; dialog.remove(); });
    dialog.addEventListener('click', function (ev) { if (ev.target === dialog) close(); });
    dialog.showModal();
    rows.addEventListener('click', function (ev) {
      var remove = ev.target.closest && ev.target.closest('.wp-remove');
      if (remove) { remove.closest('.workflow-param-row').remove(); check(); }
    });
    form.addEventListener('input', check);
    form.querySelector('.wp-add').addEventListener('click', function () {
      rows.insertAdjacentHTML('beforeend', workflowParamRowHtml('', null));
      rows.lastElementChild.querySelector('.wp-name').focus();
    });
    form.querySelector('.wp-sections').addEventListener('click', function (ev) {
      if (addWorkflowSection(form.instructions, ev.target.dataset && ev.target.dataset.section)) check();
    });
    var previewBox = form.querySelector('.wp-preview-box');
    function showPreview() {
      var parameters = {};
      var list = rows.querySelectorAll('.workflow-param-row');
      for (var i = 0; i < list.length; i++) {
        var pname = list[i].querySelector('.wp-name').value.trim();
        if (pname) parameters[pname] = { description: list[i].querySelector('.wp-desc').value.trim() };
      }
      var out = form.querySelector('.wp-preview-text');
      previewBox.hidden = false;
      out.textContent = 'Loading' + String.fromCharCode(8230);
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(w.id) + '/preview', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: form.title.value, instructions: form.instructions.value, parameters: parameters, output: form.output.value, outputSchema: form.outputSchema.value }),
      }).then(function (r) {
        out.textContent = r.ok ? r.body.message : (r.body.error || 'Could not preview');
      });
    }
    form.querySelector('.wp-preview').addEventListener('click', showPreview);
    // A preview shown goes stale as the instructions change: hide it.
    form.addEventListener('input', function () { previewBox.hidden = true; });
    form.querySelector('.wp-cancel').addEventListener('click', close);
    // Save and review (saves, then opens Review and publish), unless the
    // workspace requires review before publishing (Settings, Publishing):
    // then a change is saved as a draft and published from the banner.
    var draftBtn = form.querySelector('.wp-save-draft');
    var publishBtn = form.querySelector('.wp-save-publish');
    var publishing = false;
    draftBtn.addEventListener('click', function () { publishing = false; });
    publishBtn.addEventListener('click', function () { publishing = true; });
    reviewRequired().then(function (required) {
      if (required) {
        form.querySelector('.wp-save-hint').textContent = 'This workspace requires review: runs keep using the published workflow until the draft is reviewed and published.';
        return;
      }
      publishBtn.hidden = false;
      draftBtn.classList.remove('primary');
      form.querySelector('.wp-note-field').hidden = false;
      form.querySelector('.wp-save-hint').textContent = published.draft
        ? 'Publishing includes everything in the draft.'
        : 'Save as draft to publish later; until then runs keep the published version.';
    });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (ev.submitter) publishing = ev.submitter === publishBtn;
      var parameters = {};
      var problem = '';
      var list = rows.querySelectorAll('.workflow-param-row');
      for (var i = 0; i < list.length; i++) {
        var pname = list[i].querySelector('.wp-name').value.trim();
        if (!pname) continue;
        if (!/^[a-z_][a-z0-9_]*$/.test(pname)) { problem = 'Input "' + pname + '": use lowercase letters, digits and _, starting with a letter, e.g. order_number.'; break; }
        if (parameters[pname]) { problem = 'Input "' + pname + '" is listed twice.'; break; }
        parameters[pname] = paramFromRow(list[i]);
      }
      if (!problem && form.outputSchema.value.trim()) {
        try { JSON.parse(form.outputSchema.value); } catch (e) { problem = 'The output schema isn' + String.fromCharCode(8217) + 't valid JSON: ' + e.message; }
      }
      if (problem) { result.textContent = problem; return; }
      var wfBase = '/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(w.id);
      draftBtn.disabled = publishBtn.disabled = true;
      var done = function (message) {
        draftBtn.disabled = publishBtn.disabled = false;
        if (message) { result.textContent = message; return; }
        close();
        loadWorkflowsSection(name);
      };
      result.textContent = 'Saving the draft' + String.fromCharCode(8230);
      fetchJsonRetryOnce(wfBase + '/draft', {
        method: 'PUT', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: form.title.value, description: form.description.value, instructions: form.instructions.value, parameters: parameters, output: form.output.value, outputSchema: form.outputSchema.value, model: form.modelProvider.value && form.modelName.value.trim() ? { provider: form.modelProvider.value, model: form.modelName.value.trim() } : null, note: form.publishNote.value }),
      }).then(function (r) {
        if (!r.ok) return done(r.body.error || 'Could not save');
        if (!publishing) return done();
        return publishSavedDraft(wfBase, form.publishNote.value).then(function (p) { done(p.ok ? '' : p.body.error); });
      });
    });
    check();
    form.title.focus();
  }

  // ---- A workflow's webhook triggers (core/workflow-triggers.ts): secret
  // URLs an outside service posts its events to, to start a run.
  var HOOK_SENDERS = { stripe: 'Stripe', github: 'GitHub', shopify: 'Shopify', standard: 'Standard Webhooks', custom: 'your app' };
  var ARROW = String.fromCharCode(8594);
  // Where each sender takes the URL, and what it calls the secret.
  function hookSetupSteps(t) {
    var events = t.filter && t.filter.path === 'type' ? t.filter.values : (t.filter && t.filter.path === 'topic' ? t.filter.values : []);
    var pick = events.length ? ' and choose ' + (events.length === 1 ? 'the event ' : 'the events ') + events.map(function (e) { return '<code>' + escapeHtml(e) + '</code>'; }).join(', ') : '';
    switch (t.verify && t.verify.sender) {
      case 'stripe': return { where: 'In Stripe, open Developers ' + ARROW + ' Webhooks ' + ARROW + ' Add endpoint. Paste the address' + pick + '.', secret: 'Stripe then shows a signing secret starting with <code>whsec_</code>. Paste it here:' };
      case 'github': return { where: 'In GitHub, open the repository' + String.fromCharCode(8217) + 's Settings ' + ARROW + ' Webhooks ' + ARROW + ' Add webhook. Paste the address, set Content type to <code>application/json</code>, and make up a secret' + pick + '.', secret: 'Paste the same secret you gave GitHub:' };
      case 'shopify': return { where: 'In Shopify, open Settings ' + ARROW + ' Notifications ' + ARROW + ' Webhooks ' + ARROW + ' Create webhook. Paste the address' + pick + '.', secret: 'Shopify shows the key its webhooks are signed with under the list of webhooks. Paste it here:' };
      case 'standard': return { where: 'In the sender' + String.fromCharCode(8217) + 's webhook settings, add an endpoint with the address' + pick + '.', secret: 'It then shows a signing secret (often starting with <code>whsec_</code>). Paste it here:' };
      default: return { where: 'In your app' + String.fromCharCode(8217) + 's webhook settings, paste the address' + pick + '.', secret: 'Paste the secret your app signs requests with:' };
    }
  }

  // Where a webhook stands in its workflow's draft, if anywhere.
  function hookDraftState(t) {
    var w = workflowsById[t.workflow_id];
    var hooks = w && w.draft && w.draft.webhooks;
    if (t.draft) return 'added';
    if (!hooks) return '';
    if ((hooks.remove || []).indexOf(t.trigger_id) !== -1) return 'removed';
    if (hooks.update && hooks.update[t.trigger_id]) return 'changed';
    return '';
  }
  function hookRowHtml(t, shownUrl) {
    var state = hookDraftState(t);
    if (state === 'removed') {
      return '<div class="workflow-hook hkc" data-trigger="' + escapeHtml(t.trigger_id) + '"><div class="hkc-head"><div class="hkc-title"><s><strong>' + escapeHtml(t.name) + '</strong></s></div>' +
        '<span class="le-pill warn">Removed in the draft</span></div><div class="hkc-actions"><button type="button" class="hook-undo">Undo</button>' +
        '<span hidden><button class="hook-edit"></button><button class="hook-rotate"></button><button class="hook-delete"></button></span></div></div>';
    }
    var draftPill = state === 'added' ? '<span class="le-pill warn">Not live until published</span>' : state === 'changed' ? '<span class="le-pill warn">Changed in the draft</span>' : '';
    var sender = t.verify ? (HOOK_SENDERS[t.verify.sender] || t.verify.sender) : '';
    // What it does with each request, one chip per rule.
    var rules = [];
    if (t.filter) rules.push('Only when <code>' + escapeHtml(t.filter.path) + '</code> is ' + t.filter.values.map(function (v) { return '<code>' + escapeHtml(v) + '</code>'; }).join(' or '));
    if (t.mapping) Object.keys(t.mapping).forEach(function (p) { rules.push('<code>' + escapeHtml(p) + '</code> ' + String.fromCharCode(8592) + ' <code>' + escapeHtml(t.mapping[p]) + '</code>'); });
    if (t.payload_param) rules.push('Whole payload ' + ARROW + ' <code>' + escapeHtml(t.payload_param) + '</code>');
    if (t.verify) rules.push(t.verify.sender === 'custom'
      ? 'Checks the signature in ' + escapeHtml(t.verify.header || '(header not set yet)') + ' (' + escapeHtml(t.verify.algorithm || 'sha256') + ', ' + escapeHtml(t.verify.encoding || 'hex') + ')'
      : 'Checks the ' + escapeHtml(sender) + ' signature');
    if (t.chat_notice) rules.push('Posts a notice when it starts');
    if (t.callback_url) rules.push('Run updates ' + ARROW + ' ' + escapeHtml(t.callback_url));
    if (t.decisions_to === 'callback') rules.push('Approvals and questions go there too');
    // Made by the workflow planner without its secret: it turns on once
    // the sender's signing secret is added.
    var needsSecret = t.verify && !t.verify.secret_set;
    var setup = needsSecret ? hookSetupSteps(t) : null;
    var status = needsSecret ? '<span class="le-pill warn">Waiting for its secret</span>' : t.enabled ? '<span class="le-pill good">On</span>' : '<span class="le-pill">Off</span>';
    return '<div class="workflow-hook hkc" data-trigger="' + escapeHtml(t.trigger_id) + '">' +
      '<div class="hkc-head"><div class="hkc-title"><strong>' + escapeHtml(t.name) + '</strong>' +
          '<span class="hkc-sub">' + (sender ? 'From ' + escapeHtml(sender) + ' ' + String.fromCharCode(183) + ' ' : '') + '<code>/hooks/workflows/' + escapeHtml(t.token_hint) + '</code></span></div>' +
        '<div class="hkc-pills">' + status + draftPill + '</div></div>' +
      (rules.length ? '<div class="hkc-rules">' + rules.map(function (r) { return '<span class="hkc-rule">' + r + '</span>'; }).join('') + '</div>' : '') +
      (needsSecret
        // Set up and waiting: the steps that turn it on, in order.
        ? '<div class="hkc-setup"><p class="hkc-setup-title">Finish setting it up</p><ol class="hook-steps">' +
            '<li><strong>Copy its address.</strong> ' + (shownUrl
              ? hookUrlHtml(shownUrl)
              : '<span class="hint">It was shown once, when it was made. Lost it? <em>New address</em> below makes another.</span>') + '</li>' +
            '<li>' + setup.where + '</li>' +
            '<li>' + setup.secret +
              '<div class="hkc-secret">' +
                (t.verify.sender === 'custom' && !t.verify.header ? '<input class="hook-secret-header" placeholder="Signature header, e.g. X-Signature">' : '') +
                '<input class="hook-secret-input" type="password" autocomplete="off" placeholder="' + escapeHtml(t.verify.sender === 'custom' ? 'The secret your app signs with' : 'The signing secret ' + (HOOK_SENDERS[t.verify.sender] || 'the sender') + ' shows') + '">' +
                '<button type="button" class="primary hook-secret-save">Add and turn on</button></div></li>' +
          '</ol></div>'
        : (shownUrl ? hookUrlHtml(shownUrl) : '')) +
      '<div class="hkc-actions">' +
        '<button type="button" class="hook-edit">Edit</button>' +
        (needsSecret ? '' : '<button type="button" class="hook-toggle">' + (t.enabled ? 'Turn off' : 'Turn on') + '</button>') +
        '<button type="button" class="hook-rotate">New address</button>' +
        '<button type="button" class="delete-btn hook-delete">Delete</button></div></div>';
  }

  // The add-webhook dialog's form: where the events come from, which ones,
  // what the workflow gets from each, and what happens after each run.
  // With t, the same form changes that webhook (filled in by
  // fillHookForm); its URL stays the same.
  function hookFormHtml(w, t) {
    var params = Object.keys(w.parameters || {});
    var RSQ = String.fromCharCode(8217);
    var senders = [['stripe', 'Stripe'], ['github', 'GitHub'], ['shopify', 'Shopify'], ['standard', 'Standard Webhooks'], ['custom', 'Another service'], ['', 'Any app']];
    return '<form class="hook-form hk">' +
      '<div class="hk-head"><div class="hk-title"><h2>' + (t ? 'Edit webhook' : 'Add a webhook') + '</h2>' +
          '<p>' + (t ? 'Changes apply from the next call. Its address stays the same, so nothing changes in the sending app.'
            : 'Another app calls a private address when something happens, and each call starts a run of ' + String.fromCharCode(8220) + escapeHtml(w.title || w.id) + String.fromCharCode(8221) + '.') + '</p></div>' +
        '<button type="button" class="hook-dialog-cancel hook-dialog-close">Cancel</button><button type="submit" class="primary">' + (t ? 'Save' : 'Create webhook') + '</button></div>' +
      '<div class="hk-body">' +
        '<div class="hk-main">' +
          '<section class="hk-step"><h3><span class="hk-n">1</span>Which app sends it?</h3>' +
            '<select name="sender" hidden>' + senders.map(function (s) { return '<option value="' + s[0] + '">' + s[1] + '</option>'; }).join('') + '</select>' +
            '<div class="hk-chips" role="radiogroup" aria-label="Which app sends it">' + senders.map(function (s) { return '<button type="button" role="radio" data-sender="' + s[0] + '">' + s[1] + '</button>'; }).join('') + '</div>' +
            '<p class="hk-hint hk-sender-hint"></p>' +
            '<div class="hk-field hook-custom" hidden><span class="hk-k">How it signs its calls</span>' +
              '<div class="hk-row"><input name="sig_header" placeholder="Header, e.g. Linear-Signature" aria-label="Signature header">' +
                '<select name="sig_algorithm" aria-label="Hash"><option value="sha256">SHA-256</option><option value="sha1">SHA-1</option><option value="sha512">SHA-512</option></select>' +
                '<select name="sig_encoding" aria-label="Written as"><option value="hex">hex</option><option value="base64">base64</option></select></div>' +
              '<input name="sig_prefix" placeholder="Prefix before the signature, e.g. sha256= (if any)" aria-label="Signature prefix">' +
              '<p class="hk-hint">From its webhook docs: an HMAC of the request body, sent in a header.</p></div>' +
          '</section>' +
          '<section class="hk-step"><h3><span class="hk-n">2</span>Which events start a run? <span class="hk-opt">optional</span></h3>' +
            '<p class="hk-hint">Leave empty to run on every call. Otherwise, a field in what the app sends and the values that start a run; anything else is skipped.</p>' +
            '<div class="hk-row hk-filter"><label class="hk-field"><span class="hk-k">Field</span><input name="filter_path" placeholder="type"></label>' +
              '<label class="hk-field"><span class="hk-k">Values</span><input name="filter_values" placeholder="charge.dispute.created, charge.dispute.updated"></label></div>' +
          '</section>' +
          '<section class="hk-step"><h3><span class="hk-n">3</span>What the workflow gets</h3>' +
            (params.length
              ? '<p class="hk-hint">For each input, where to find it in the app' + RSQ + 's message, as a dot path like <code>data.object.id</code>. Leave one empty to skip it.</p>' +
                '<div class="hk-map">' + params.map(function (p) { return '<code>' + escapeHtml(p) + '</code><span class="hk-arrow" aria-hidden="true">' + String.fromCharCode(8592) + '</span><input name="map:' + escapeHtml(p) + '" placeholder="data.object.id" aria-label="Where ' + escapeHtml(p) + ' comes from">'; }).join('') + '</div>' +
                '<label class="hk-field hk-whole"><span class="hk-k">Or pass the whole message to</span><select name="payload_param"><option value="">(none)</option>' + params.map(function (p) { return '<option>' + escapeHtml(p) + '</option>'; }).join('') + '</select></label>'
              : '<p class="hk-hint">This workflow takes no inputs, so what the app sends isn' + RSQ + 't passed on. Add one with Edit workflow to use it.</p>') +
          '</section>' +
        '</div>' +
        '<aside class="hk-side">' +
          '<h3>How it works</h3>' +
          '<ol class="hk-how"></ol>' +
          '<div class="hk-field hook-secret" hidden><label class="hk-field"><span class="hk-k">Signing secret <span class="hk-opt">optional now</span></span><input name="secret" autocomplete="off" placeholder="whsec_' + String.fromCharCode(8230) + '"></label>' +
            '<p class="hk-hint">Most apps show it only after you give them the address: leave it empty and add it on the webhook once you have it.</p></div>' +
          '<label class="hk-field"><span class="hk-k">Name <span class="hk-opt">optional</span></span><input name="name" maxlength="80" placeholder="Stripe events"></label>' +
          '<p class="hk-hint hk-note">Where its runs' + RSQ + ' updates, approvals and questions go is set once for the workflow, under Where its messages go on its Overview.</p>' +
        '</aside>' +
      '</div>' +
      '<div class="hk-foot"><span class="hook-form-result" role="status"></span></div>' +
      '</form>';
  }

  // A webhook's saved settings, in the form. Its secret is never shown:
  // left empty, the saved one is kept.
  function fillHookForm(form, t) {
    form.sender.value = t.verify ? t.verify.sender : '';
    if (t.verify && t.verify.sender === 'custom') {
      form.sig_header.value = t.verify.header || '';
      form.sig_algorithm.value = t.verify.algorithm || 'sha256';
      form.sig_encoding.value = t.verify.encoding || 'hex';
      form.sig_prefix.value = t.verify.prefix || '';
    }
    if (t.verify && t.verify.secret_set) {
      form.secret.placeholder = 'Saved. Leave empty to keep it';
      var hint = form.querySelector('.hook-secret .hk-hint');
      if (hint) hint.textContent = 'Paste a new one only if the sender gave you a new secret.';
    }
    if (t.filter) { form.filter_path.value = t.filter.path; form.filter_values.value = t.filter.values.join(', '); }
    form.name.value = t.name || '';
    Object.keys(t.mapping || {}).forEach(function (p) { var input = form.querySelector('input[name="map:' + p + '"]'); if (input) input.value = t.mapping[p]; });
    if (form.payload_param && t.payload_param) form.payload_param.value = t.payload_param;
  }

  // existing: a webhook to change instead of making one; onDone then gets
  // only its new settings.
  function openHookFormDialog(w, base, onCreated, existing) {
    var dialog = document.createElement('dialog');
    dialog.className = 'hook-dialog hk-dialog';
    // The dialog itself takes focus, not its first button.
    dialog.tabIndex = -1;
    dialog.innerHTML = hookFormHtml(w, existing);
    document.body.appendChild(dialog);
    dialog.addEventListener('close', function () { dialog.remove(); });
    dialog.addEventListener('click', function (ev) { if (ev.target === dialog) dialog.close(); });
    dialog.querySelector('.hook-dialog-close').addEventListener('click', function () { dialog.close(); });
    dialog.querySelector('.hook-dialog-cancel').addEventListener('click', function () { dialog.close(); });

    var form = dialog.querySelector('.hook-form');
    var secretField = form.querySelector('.hook-secret');
    var customField = form.querySelector('.hook-custom');
    // The name it gets when none is given: "Stripe: charge.dispute.created".
    function defaultName() {
      var who = form.sender.value === 'custom' || !form.sender.value ? 'Webhook' : (HOOK_SENDERS[form.sender.value] || 'Webhook');
      var events = form.filter_values.value.split(',').map(function (v) { return v.trim(); }).filter(Boolean);
      return events.length ? who + ': ' + events.join(', ') : (who === 'Webhook' ? who : who + ' events');
    }
    // The chips pick the sender; what it means and the steps to finish
    // follow it.
    var SENDER_HINTS = {
      stripe: 'Its signature is checked, so only Stripe can start runs.',
      github: 'Its signature is checked, so only GitHub can start runs.',
      shopify: 'Its signature is checked, so only Shopify can start runs.',
      standard: 'For apps that sign the Standard Webhooks way: Clerk, Resend, OpenAI, Svix and others.',
      custom: 'Another app that signs its calls: say how, from its webhook docs.',
      '': 'No signature to check: anyone with the private address can start a run, so keep it secret.'
    };
    var EVENT_EXAMPLES = { stripe: ['type', 'charge.dispute.created, charge.dispute.updated'], github: ['action', 'opened, reopened'], shopify: ['financial_status', 'paid'] };
    function senderChanged() {
      var v = form.sender.value;
      var app = v === '' ? 'the app' : v === 'custom' || v === 'standard' ? 'the app' : HOOK_SENDERS[v] || 'the app';
      secretField.hidden = !v;
      customField.hidden = v !== 'custom';
      form.name.placeholder = defaultName();
      form.querySelectorAll('[data-sender]').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.sender === v)); });
      form.querySelector('.hk-sender-hint').textContent = SENDER_HINTS[v] || '';
      var ex = EVENT_EXAMPLES[v] || ['type', 'order.created, order.paid'];
      form.filter_path.placeholder = ex[0];
      form.filter_values.placeholder = ex[1];
      var steps = existing
        ? ['Save your changes: they apply from the next call.', 'Its address stays the same, so there' + String.fromCharCode(8217) + 's nothing to change in ' + app + '.']
        : ['Create it here.', 'Copy the private address it gives you into ' + app + String.fromCharCode(8217) + 's webhook settings.'];
      if (v && !existing) steps.push(app.charAt(0).toUpperCase() + app.slice(1) + ' shows a signing secret: paste it below, or on the webhook later, and it turns on.');
      if (!v && !existing) steps.push('Each call to the address starts a run.');
      form.querySelector('.hk-how').innerHTML = steps.map(function (x) { return '<li>' + escapeHtml(x) + '</li>'; }).join('');
    }
    form.sender.addEventListener('change', senderChanged);
    form.querySelector('.hk-chips').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-sender]');
      if (!b) return;
      form.sender.value = b.dataset.sender;
      senderChanged();
    });
    form.filter_values.addEventListener('input', function () { form.name.placeholder = defaultName(); });
    if (existing) fillHookForm(form, existing);
    senderChanged();
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var result = form.querySelector('.hook-form-result');
      var body = { name: form.name.value.trim() || defaultName() };
      if (form.sender.value) body.verify = { sender: form.sender.value, secret: form.secret.value.trim() };
      // No secret yet (most senders only show it once they have the URL):
      // made turned off, with steps to finish it. A change keeps the saved
      // secret, unless the sender changed and there is none for it.
      var keepsSecret = existing && existing.verify && existing.verify.secret_set && existing.verify.sender === form.sender.value;
      if (form.sender.value && !form.secret.value.trim()) { delete body.verify.secret; if (!keepsSecret) body.enabled = false; }
      if (form.sender.value === 'custom') {
        body.verify.header = form.sig_header.value.trim();
        body.verify.algorithm = form.sig_algorithm.value;
        body.verify.encoding = form.sig_encoding.value;
        if (form.sig_prefix.value.trim()) body.verify.prefix = form.sig_prefix.value.trim();
      }
      var values = form.filter_values.value.split(',').map(function (v) { return v.trim(); }).filter(Boolean);
      if (form.filter_path.value.trim() || values.length) body.filter = { path: form.filter_path.value.trim(), values: values };
      var mapping = {};
      var inputs = form.querySelectorAll('input[name^="map:"]');
      for (var j = 0; j < inputs.length; j++) if (inputs[j].value.trim()) mapping[inputs[j].name.slice(4)] = inputs[j].value.trim();
      if (Object.keys(mapping).length) body.mapping = mapping;
      if (form.payload_param && form.payload_param.value) body.payload_param = form.payload_param.value;
      // A change says what's cleared too; a setting left out is kept (its
      // own message settings, from before: the Messaging tab clears them).
      if (existing) {
        ['verify', 'filter', 'mapping'].forEach(function (k) { if (!(k in body)) body[k] = null; });
        if (!('payload_param' in body)) body.payload_param = '';
      }
      var failed = existing ? 'Could not save it' : 'Could not make it';
      result.textContent = (existing ? 'Saving' : 'Making it') + String.fromCharCode(8230);
      var submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      var request = existing
        ? fetchJsonRetryOnce(base + '/' + encodeURIComponent(existing.trigger_id), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
        : fetchJsonRetryOnce(base, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      request.then(function (r) {
        if (!r.ok) { result.textContent = r.body.error || failed; submit.disabled = false; return; }
        dialog.close();
        onCreated(r.body.url, r.body.trigger && r.body.trigger.trigger_id, r.body.trigger);
      }).catch(function (err) {
        result.textContent = err && err.message ? err.message : failed;
        submit.disabled = false;
      });
    });
    dialog.showModal();
    dialog.focus();
  }

  function hookUrlHtml(url) {
    return '<div class="hook-url"><span class="hint">Shown only this once; make a new one if it' + String.fromCharCode(8217) + 's lost.</span>' +
      '<input readonly value="' + escapeHtml(url) + '" onclick="this.select()"></div>';
  }

  // A workflow's webhooks, listed in its Webhook tile: each with its setup
  // steps while it waits for the sender's secret, and a way to add another.
  // With none, the tile shows just "Add a webhook". shown: a webhook just
  // made, whose URL appears in its first step.
  function loadWorkflowHooks(name, card, shown) {
    var w = workflowsById[card.dataset.workflow];
    var box = card.querySelector('.workflow-hooks');
    var addBox = card.querySelector('.workflow-hooks-add');
    if (!w || !box) return;
    var base = '/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(w.id) + '/triggers';
    // A webhook made or changed in a draft before webhooks went live at once.
    var draftBase = '/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(w.id) + '/draft/webhooks';
    var hooksById = {};
    function render(shownUrl, shownId) {
      if (!box.innerHTML) box.innerHTML = '<p class="hint" style="margin:0">Loading' + String.fromCharCode(8230) + '</p>';
      fetchJsonRetryOnce(base).then(function (r) {
        if (!r.ok) { box.innerHTML = '<p class="error">' + escapeHtml(r.body.error || 'Could not load webhooks') + '</p>'; return; }
        var list = r.body.triggers || [];
        hooksById = {};
        list.forEach(function (t) { hooksById[t.trigger_id] = t; });
        // Keep the card's summary in step with what was just changed.
        // A webhook made in the draft doesn't start runs yet.
        var live = list.filter(function (t) { return !t.draft; });
        w.webhooks = live.filter(function (t) { return t.enabled; }).length;
        w.webhooksWaiting = live.filter(function (t) { return !t.enabled && t.verify && !t.verify.secret_set; }).length;
        w.webhooksOff = live.length - w.webhooks - w.webhooksWaiting;
        var startsCell = card.querySelector('.wf-row-starts');
        if (startsCell) startsCell.innerHTML = workflowStartsSummary(w);
        // One waiting for its secret, or just made: open the Run options
        // row it's in, so its steps show.
        var row = box.closest('details');
        if (row && (shownId || w.webhooksWaiting)) row.open = true;
        var none = card.querySelector('.wf-hooks-none');
        if (none) none.hidden = list.length > 0;
        var setupPending = list.some(function (t) { return t.verify && !t.verify.secret_set; });
        // Finish a planned webhook's setup before offering a second one:
        // + Webhook beside + Schedule waits until then.
        if (addBox) addBox.hidden = setupPending;
        box.innerHTML = list.map(function (t) { return hookRowHtml(t, t.trigger_id === shownId ? shownUrl : null); }).join('') +
          (setupPending ? '<p class="hint" style="margin:8px 0 0">Finish setting up the webhook above before adding another.</p>' : '');
        wire();
      });
    }
    function act(id, path, opts) {
      return fetchJsonRetryOnce(base + '/' + encodeURIComponent(id) + path, opts).then(function (r) {
        if (!r.ok) { alert(r.body.error || 'That didn' + String.fromCharCode(8217) + 't work'); return; }
        render(r.body.url, id);
      });
    }
    function wire() {
      var rows = box.querySelectorAll('.workflow-hook');
      for (var i = 0; i < rows.length; i++) {
        (function (row) {
          var id = row.dataset.trigger;
          // A webhook is how the workflow starts, not what it does, so every
          // change to it is live at once (and in Audit), with no draft.
          row.querySelector('.hook-edit').addEventListener('click', function () {
            if (hooksById[id]) openHookFormDialog(w, base, function () { render(null, null); }, hooksById[id]);
          });
          var undo = row.querySelector('.hook-undo');
          if (undo) undo.addEventListener('click', function () {
            fetchJsonRetryOnce(draftBase + '/' + encodeURIComponent(id) + '/restore', { method: 'POST' }).then(function () { render(null, null); refreshDraft(name, card); });
          });
          var toggle = row.querySelector('.hook-toggle');
          if (toggle) toggle.addEventListener('click', function (ev) {
            act(id, '', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled: ev.currentTarget.textContent === 'Turn on' }) });
          });
          var saveSecret = row.querySelector('.hook-secret-save');
          if (saveSecret) saveSecret.addEventListener('click', function () {
            var t = hooksById[id];
            var secret = row.querySelector('.hook-secret-input').value.trim();
            if (!secret || !t) return;
            var verify = { sender: t.verify.sender, secret: secret };
            if (t.verify.sender === 'custom') {
              var headerInput = row.querySelector('.hook-secret-header');
              verify.header = headerInput ? headerInput.value.trim() : t.verify.header;
              verify.algorithm = t.verify.algorithm || 'sha256';
              verify.encoding = t.verify.encoding || 'hex';
              if (t.verify.prefix) verify.prefix = t.verify.prefix;
            }
            act(id, '', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ verify: verify, enabled: true }) });
          });
          row.querySelector('.hook-rotate').addEventListener('click', function (ev) {
            var btn = ev.currentTarget;
            if (btn.dataset.confirming !== '1') { btn.dataset.confirming = '1'; btn.textContent = 'Click again: the old address stops working'; return; }
            act(id, '/rotate', { method: 'POST' });
          });
          row.querySelector('.hook-delete').addEventListener('click', function (ev) {
            var btn = ev.currentTarget;
            if (btn.dataset.confirming !== '1') { btn.dataset.confirming = '1'; btn.textContent = 'Click again to delete'; return; }
            fetchJsonRetryOnce(base + '/' + encodeURIComponent(id), { method: 'DELETE' }).then(function (r) {
              if (!r.ok) { alert(r.body.error || 'That didn' + String.fromCharCode(8217) + 't work'); return; }
              loadWorkflowsSection(name);
            });
          });
        })(rows[i]);
      }
    }
    render(shown ? shown.url : null, shown ? shown.id : null);
  }`
