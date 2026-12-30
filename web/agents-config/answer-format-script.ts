// Setup's Answer format: how a run's answer must look. Normal text, or
// fields an app can read (a JSON Schema, core/utils/output-schema.ts). The
// fields are shown as rows when the schema is a flat list of simple ones;
// anything else is edited as its JSON, unchanged. Part of the agents
// config page's inline script (no backslashes or template placeholders).
export const answerFormatScript = `
  var AF_TYPES = [['text', 'Text'], ['choice', 'One of these'], ['number', 'Number'], ['whole', 'Whole number'], ['yesno', 'Yes or no'], ['list', 'List of texts']];
  var AF_BLANK = { name: '', type: 'text', choices: '', about: '', required: true };
  var AF_NAME = new RegExp('^[A-Za-z_][A-Za-z0-9_]*$');

  function afOnly(obj, keys) {
    return Object.keys(obj).every(function (k) { return keys.indexOf(k) !== -1; });
  }

  // A schema read into rows: "keep" is what goes back with them unseen (a
  // title, no other fields allowed), "lost" what rows can't show, in words.
  function afRead(schema) {
    var out = { rows: [], keep: {}, lost: [] };
    if (!schema || typeof schema !== 'object' || schema.type !== 'object') {
      out.lost.push('a format that is not a set of fields');
      return out;
    }
    var props = schema.properties || {};
    var required = Array.isArray(schema.required) ? schema.required : [];
    Object.keys(schema).forEach(function (k) {
      if (k === 'type' || k === 'required' || k === 'properties') return;
      if (typeof schema[k] === (k === 'additionalProperties' ? 'boolean' : 'string') && ['additionalProperties', 'title', 'description', '$schema'].indexOf(k) !== -1) out.keep[k] = schema[k];
      else out.lost.push('the setting ' + k);
    });
    required.forEach(function (r) { if (!Object.prototype.hasOwnProperty.call(props, r)) out.lost.push(r + ' (needed, but not one of the fields)'); });
    Object.keys(props).forEach(function (name) {
      var row = afRowOf(name, props[name], required.indexOf(name) !== -1);
      if (typeof row === 'string') out.lost.push(name + ' (' + row + ')');
      else out.rows.push(row);
    });
    return out;
  }

  // One field as a row, or why it can't be one.
  function afRowOf(name, p, required) {
    if (!p || typeof p !== 'object') return 'any answer';
    if (!AF_NAME.test(name)) return 'its name';
    var row = { name: name, type: '', choices: '', about: p.description || '', required: required };
    if (typeof row.about !== 'string') return 'its description';
    if (p.enum) {
      if (p.type !== 'string' || !afOnly(p, ['type', 'enum', 'description']) || !p.enum.length || !p.enum.every(function (c) { return typeof c === 'string' && c && c === c.trim() && c.indexOf(',') === -1; })) return 'its choices';
      row.type = 'choice';
      row.choices = p.enum.join(', ');
      return row;
    }
    if (p.type === 'object') return 'a group of fields';
    if (p.type === 'array') {
      if (!p.items || p.items.type !== 'string' || !afOnly(p.items, ['type'])) return 'a list of something other than texts';
      if (!afOnly(p, ['type', 'items', 'description'])) return 'extra limits';
      row.type = 'list';
      return row;
    }
    row.type = { string: 'text', number: 'number', integer: 'whole', boolean: 'yesno' }[Array.isArray(p.type) ? '' : p.type];
    if (!row.type) return 'more than one kind of answer';
    return afOnly(p, ['type', 'description']) ? row : 'extra limits';
  }

  // The rows for a schema, or null when it says more than rows can show.
  function afRowsOf(schema) {
    var read = afRead(schema);
    return read.rows.length && !read.lost.length ? read.rows : null;
  }

  // The schema for the rows. Throws saying what to fix.
  function afSchemaOf(rows, keep) {
    var props = {};
    var required = [];
    if (!rows.length) throw new Error('Add at least one field.');
    rows.forEach(function (r) {
      var name = r.name.trim();
      if (!name) throw new Error('Give every field a name.');
      if (!AF_NAME.test(name)) throw new Error('"' + name + '": use only letters, numbers and _ in a field name, for example made_in.');
      if (Object.prototype.hasOwnProperty.call(props, name)) throw new Error('Two fields are called "' + name + '".');
      var p = r.type === 'number' ? { type: 'number' } : r.type === 'whole' ? { type: 'integer' } : r.type === 'yesno' ? { type: 'boolean' } : r.type === 'list' ? { type: 'array', items: { type: 'string' } } : { type: 'string' };
      if (r.type === 'choice') {
        var list = r.choices.split(',').map(function (c) { return c.trim(); }).filter(function (c, i, all) { return c && all.indexOf(c) === i; });
        if (list.length < 2) throw new Error('"' + name + '": write at least two choices, with commas between them.');
        p.enum = list;
      }
      if (r.about.trim()) p.description = r.about.trim();
      props[name] = p;
      if (r.required) required.push(name);
    });
    return Object.assign({}, keep || {}, { type: 'object', required: required, properties: props });
  }

  function afSummaryHtml(schema) {
    if (!schema) return '<p class="hint" style="margin:0">Normal text: the agent answers in its own words.</p>';
    var rows = afRowsOf(schema);
    var note = '<p class="hint" style="margin:10px 0 0">Each run ends with these fields, for an app to read. Chats stay normal text.</p>';
    if (!rows) {
      var top = Object.keys(schema.properties || {});
      return '<p style="margin:0">A custom JSON format' + (top.length ? ': ' + escapeHtml(top.slice(0, 6).join(', ')) + (top.length > 6 ? ' and ' + (top.length - 6) + ' more' : '') : '') + '</p>' + note;
    }
    return '<dl class="kv kv-wide">' + rows.map(function (r) {
      var type = AF_TYPES.filter(function (t) { return t[0] === r.type; })[0][1];
      return '<dt><code>' + escapeHtml(r.name) + '</code></dt><dd>' + escapeHtml(r.type === 'choice' ? r.choices : type) + (r.required ? '' : ' <span class="hint">may be left out</span>') + '</dd>';
    }).join('') + '</dl>' + note;
  }

  function afRowHtml(r) {
    return '<div class="af-row">' +
      '<input type="text" class="af-name" aria-label="Field name" placeholder="Name, e.g. decision" maxlength="60" autocapitalize="off" spellcheck="false" value="' + escapeHtml(r.name) + '">' +
      '<select class="af-type" aria-label="What kind of answer">' + AF_TYPES.map(function (t) { return '<option value="' + t[0] + '"' + (t[0] === r.type ? ' selected' : '') + '>' + t[1] + '</option>'; }).join('') + '</select>' +
      '<label class="af-req"><input type="checkbox"' + (r.required ? ' checked' : '') + '> Always needed</label>' +
      '<button type="button" class="af-remove" aria-label="Remove this field">&times;</button>' +
      '<input type="text" class="af-choices" aria-label="Choices" placeholder="Choices with commas, e.g. yes, no, needs a person" value="' + escapeHtml(r.choices) + '"' + (r.type === 'choice' ? '' : ' hidden') + '>' +
      '<input type="text" class="af-about" aria-label="Tell the agent what to put here" placeholder="Tell the agent what to put here (optional)" maxlength="300" value="' + escapeHtml(r.about) + '">' +
    '</div>';
  }

  function answerFormatHtml(schema) {
    var rows = afRowsOf(schema);
    var json = Boolean(schema && !rows);
    return '<section class="af-section"><h3>Answer format <button type="button" class="edit-btn" id="editFormatBtn">Edit</button></h3>' + afSummaryHtml(schema) +
      editDialogHtml('<h3>Answer format</h3>', '<p>How the answer looks when a run finishes. It goes live when you save.</p>',
      '<form class="add-source" id="formatForm" style="display:none">' +
        '<div class="af-kinds" role="radiogroup" aria-label="Answer format">' +
          '<label class="hd-check"><input type="radio" name="afKind" value="text"' + (schema ? '' : ' checked') + '><span><strong>Normal text</strong><span class="hint">Best when people read it.</span></span></label>' +
          '<label class="hd-check"><input type="radio" name="afKind" value="fields"' + (schema ? ' checked' : '') + '><span><strong>Fixed fields</strong><span class="hint">Best when an app reads it. A run that still misses them after two more tries fails.</span></span></label>' +
        '</div>' +
        '<div id="afFields"' + (schema ? '' : ' hidden') + '>' +
          '<div id="afSimple"' + (json ? ' hidden' : '') + '><div id="afRows">' + (rows || [AF_BLANK]).map(afRowHtml).join('') + '</div>' +
            '<div class="af-more"><button type="button" id="afAdd">+ Add field</button><button type="button" class="af-link" id="afToJson">Edit as JSON</button></div></div>' +
          '<div id="afJson"' + (json ? '' : ' hidden') + '><label>JSON schema <span class="hint">(for developers)</span><textarea class="ed-tall" id="afText" spellcheck="false">' + escapeHtml(json ? JSON.stringify(schema, null, 2) : '') + '</textarea></label>' +
            '<div class="af-more"><button type="button" class="af-link" id="afToRows">Edit as simple fields</button></div></div>' +
        '</div>' +
        '<div class="error" id="formatError" role="alert"></div>' +
        '<div class="ed-actions"><button type="button" data-dialog-cancel>Cancel</button><button type="submit" class="primary">Save</button></div>' +
      '</form>') + '</section>';
  }

  function wireAnswerFormat(name) {
    var btn = detail.querySelector('#editFormatBtn');
    if (!btn) return;
    var form = detail.querySelector('#formatForm');
    var error = form.querySelector('#formatError');
    var list = form.querySelector('#afRows');
    var text = form.querySelector('#afText');
    var keep = afRead(currentCfg.outputSchema).keep;
    // Said where it can be seen: the JSON box can push it out of view.
    function say(message) {
      error.textContent = message;
      error.scrollIntoView({ block: 'nearest' });
    }
    function showRows(rows) {
      list.innerHTML = (rows.length ? rows : [AF_BLANK]).map(afRowHtml).join('');
      showJson(false);
    }
    function showJson(on) {
      form.querySelector('#afJson').hidden = !on;
      form.querySelector('#afSimple').hidden = on;
      error.textContent = '';
    }
    function readRows() {
      return Array.prototype.map.call(list.querySelectorAll('.af-row'), function (row) {
        return {
          name: row.querySelector('.af-name').value, type: row.querySelector('.af-type').value, choices: row.querySelector('.af-choices').value,
          about: row.querySelector('.af-about').value, required: row.querySelector('.af-req input').checked,
        };
      });
    }
    function readJson() {
      try { return JSON.parse(text.value); } catch (e) { throw new Error('This isn' + String.fromCharCode(8217) + 't valid JSON: ' + e.message); }
    }
    btn.addEventListener('click', function () {
      form.style.display = '';
      openEditDialog(form);
    });
    // Cancel puts back what was saved.
    form.querySelector('[data-dialog-cancel]').addEventListener('click', function () {
      form.style.display = 'none';
      wireOverviewReset();
    });
    function wireOverviewReset() {
      paintOverview(currentCfg);
      fillOverviewCards(currentName);
      wireOverviewHandlers(name);
    }
    form.addEventListener('input', function () { error.textContent = ''; });
    form.addEventListener('change', function (ev) {
      if (ev.target.name === 'afKind') {
        form.querySelector('#afFields').hidden = ev.target.value !== 'fields';
        error.textContent = '';
      }
      if (ev.target.classList.contains('af-type')) ev.target.closest('.af-row').querySelector('.af-choices').hidden = ev.target.value !== 'choice';
    });
    form.addEventListener('click', function (ev) {
      if (ev.target.classList.contains('af-remove')) ev.target.closest('.af-row').remove();
      if (ev.target.id === 'afAdd') {
        list.insertAdjacentHTML('beforeend', afRowHtml(AF_BLANK));
        list.lastElementChild.querySelector('.af-name').focus();
      }
      if (ev.target.id === 'afToJson') {
        // A row with no name yet is left out.
        var named = readRows().filter(function (r) { return r.name.trim(); });
        try {
          text.value = JSON.stringify(named.length ? afSchemaOf(named, keep) : Object.assign({}, keep, { type: 'object', required: [], properties: {} }), null, 2);
          showJson(true);
        } catch (e) { say(e.message); }
      }
      if (ev.target.id === 'afToRows') {
        try {
          var read = text.value.trim() ? afRead(readJson()) : { rows: [], keep: {}, lost: [] };
          if (!read.lost.length) {
            keep = read.keep;
            showRows(read.rows);
          } else {
            say('Simple fields can' + String.fromCharCode(8217) + 't show ' + read.lost.slice(0, 5).join(', ') + (read.lost.length > 5 ? ' and ' + (read.lost.length - 5) + ' more' : '') + '. Keep editing here, or ');
            error.insertAdjacentHTML('beforeend', '<button type="button" class="af-link" id="afAnyway">switch and leave ' + (read.lost.length === 1 ? 'it' : 'them') + ' out</button>');
            error.scrollIntoView({ block: 'nearest' });
          }
        } catch (e) { say(e.message); }
      }
      if (ev.target.id === 'afAnyway') {
        var kept = afRead(readJson());
        keep = kept.keep;
        showRows(kept.rows);
      }
    });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      error.textContent = '';
      var schema = null;
      try {
        if (form.querySelector('input[name="afKind"]:checked').value === 'fields') schema = form.querySelector('#afJson').hidden ? afSchemaOf(readRows(), keep) : readJson();
      } catch (e) { say(e.message); return; }
      var save = form.querySelector('button[type="submit"]');
      save.disabled = true;
      fetch('/agents/' + encodeURIComponent(name), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ outputSchema: schema }) })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error(res.body.error || 'It could not be saved.');
          currentCfg = res.body;
          wireOverviewReset();
        })
        .catch(function (err) { say(err.message); save.disabled = false; });
    });
  }
`
