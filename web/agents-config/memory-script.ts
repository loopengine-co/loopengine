// Browser script fragment embedded in web/agents-config-page.ts:
// powers the Setup -> Memory section (settings toggle, pinned char budget bar,
// inline add/edit/pin/delete/clear for agent memory, plus Space memory summary).
export const memoryScript: string = `
  var memoryLoadedFor = null;
  var lastMemoryData = null;
  var memoryEditingId = null;
  var memoryAdding = false;
  var memorySettingsOpen = false;
  var memoryError = '';

  function renderMemoryTabPlaceholder() {
    return '<div id="setupMemoryBody"><p class="hint">Loading memory' + String.fromCharCode(8230) + '</p></div>';
  }

  function loadMemoryTab(name) {
    memoryLoadedFor = name;
    memoryEditingId = null;
    memoryAdding = false;
    memorySettingsOpen = false;
    memoryError = '';
    var host = detail.querySelector('#setupMemoryBody');
    if (host) host.innerHTML = '<p class="hint">Loading memory' + String.fromCharCode(8230) + '</p>';
    fetch('/agents/' + encodeURIComponent(name) + '/memory', { cache: 'no-store' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (currentName !== name) return;
        if (!res.ok) throw new Error(res.body.error || 'Could not load memory');
        lastMemoryData = res.body;
        paintMemoryPanel(name);
      })
      .catch(function (err) {
        if (currentName !== name) return;
        var h = detail.querySelector('#setupMemoryBody');
        if (h) h.innerHTML = '<p class="error">' + escapeHtml(err.message || String(err)) + '</p>';
      });
  }

  function renderMemoryEntryRow(e) {
    var editing = memoryEditingId === e.id;
    if (editing) {
      return '<div class="mem-row mem-row-edit" data-mem-id="' + escapeHtml(e.id) + '">' +
        '<div class="mem-edit-grid">' +
          '<textarea class="mem-textarea" id="memEditContent" rows="2" maxlength="1000">' + escapeHtml(e.content) + '</textarea>' +
          '<div class="mem-edit-opts">' +
            '<input type="text" id="memEditTags" placeholder="Tags (comma-separated)" value="' + escapeHtml((e.tags || []).join(', ')) + '">' +
            '<label class="mem-check"><input type="checkbox" id="memEditPinned"' + (e.pinned ? ' checked' : '') + '> Pinned (always in system prompt)</label>' +
          '</div>' +
          '<div class="ed-actions">' +
            '<button type="button" class="primary" data-mem-save-edit="' + escapeHtml(e.id) + '">Save</button>' +
            '<button type="button" data-mem-cancel-edit>Cancel</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    }
    var tagsHtml = (e.tags || []).map(function (t) { return '<span class="le-pill neutral mem-tag">' + escapeHtml(t) + '</span>'; }).join('');
    var meta = (e.source === 'human' ? 'Added by human' : 'Saved by agent') + (e.updated_at ? ' · ' + escapeHtml(String(e.updated_at).slice(0, 16).replace('T', ' ')) : '');
    return '<div class="mem-row" data-mem-id="' + escapeHtml(e.id) + '">' +
      '<div class="mem-main">' +
        '<div class="mem-text">' +
          (e.key ? '<code class="mem-key">' + escapeHtml(e.key) + '</code> ' : '') +
          '<span>' + escapeHtml(e.content) + '</span>' +
        '</div>' +
        '<div class="mem-meta">' + tagsHtml + '<span class="hint">' + meta + '</span></div>' +
      '</div>' +
      '<div class="mem-actions">' +
        '<button type="button" class="edit-btn" data-mem-toggle-pin="' + escapeHtml(e.id) + '" data-mem-pinned="' + (e.pinned ? '1' : '0') + '">' + (e.pinned ? 'Unpin' : 'Pin') + '</button>' +
        '<button type="button" class="edit-btn" data-mem-edit="' + escapeHtml(e.id) + '">Edit</button>' +
        '<button type="button" class="edit-btn danger" data-mem-del="' + escapeHtml(e.id) + '">Delete</button>' +
      '</div>' +
    '</div>';
  }

  function paintMemoryPanel(name) {
    var host = detail.querySelector('#setupMemoryBody');
    if (!host || !lastMemoryData) return;
    var data = lastMemoryData;
    var cfg = data.config || { enabled: true, maxPinnedChars: 2500, spaceRead: true, spaceWrite: false };
    var entries = data.entries || [];
    var pinned = entries.filter(function (e) { return e.pinned; });
    var longTerm = entries.filter(function (e) { return !e.pinned; });
    var used = data.pinnedChars || 0;
    var max = data.maxPinnedChars || cfg.maxPinnedChars || 2500;
    var pct = Math.min(100, Math.round((used / Math.max(1, max)) * 100));

    var errBanner = memoryError ? '<p class="error" style="margin:0 0 10px">' + escapeHtml(memoryError) + '</p>' : '';

    var bar = '<div class="mem-head-bar">' +
      '<div class="mem-status-left">' +
        '<span class="le-pill ' + (cfg.enabled ? 'good' : 'neutral') + '">' + (cfg.enabled ? 'Enabled' : 'Disabled') + '</span>' +
        '<span class="hint">Pinned budget: <b>' + used + ' / ' + max + ' chars</b>' +
          (data.contextEnabled ? (cfg.spaceWrite ? ' · Space read/write' : cfg.spaceRead ? ' · Space read-only' : ' · Private only') : ' · Private only (context: false)') +
        '</span>' +
        '<span class="mem-meter" aria-hidden="true"><span class="mem-meter-fill' + (pct >= 85 ? ' warn' : '') + '" style="width:' + pct + '%"></span></span>' +
      '</div>' +
      '<div class="mem-head-actions">' +
        (cfg.enabled ? '<button type="button" class="primary" data-mem-open-add>+ Add memory</button>' : '') +
        '<button type="button" class="edit-btn" data-mem-toggle-settings>' + (memorySettingsOpen ? 'Close settings' : 'Settings') + '</button>' +
        (entries.length ? '<button type="button" class="edit-btn danger" data-mem-clear-all>Clear all</button>' : '') +
      '</div>' +
    '</div>';

    var settingsBox = memorySettingsOpen
      ? '<form class="mem-box" id="memSettingsForm">' +
          '<div class="mem-settings-grid">' +
            '<label class="mem-check"><input type="checkbox" id="memSetEnabled"' + (cfg.enabled ? ' checked' : '') + '> Enable persistent memory (<code>system_memory</code>)</label>' +
            '<label class="mem-field"><span>Pinned char budget (200–20,000)</span><input type="number" id="memSetMax" min="200" max="20000" step="100" value="' + max + '"></label>' +
            (data.contextEnabled
              ? '<label class="mem-check"><input type="checkbox" id="memSetSpaceRead"' + (cfg.spaceRead ? ' checked' : '') + '> Read shared Space memory</label>' +
                '<label class="mem-check"><input type="checkbox" id="memSetSpaceWrite"' + (cfg.spaceWrite ? ' checked' : '') + '> Allow agent to write shared Space memory</label>'
              : '<p class="hint" style="margin:0">Space memory is unavailable because this agent sets <code>context: false</code>.</p>') +
          '</div>' +
          '<div class="ed-actions"><button type="submit" class="primary">Save settings</button><button type="button" data-mem-toggle-settings>Cancel</button></div>' +
        '</form>'
      : '';

    var addBox = memoryAdding
      ? '<form class="mem-box" id="memAddForm">' +
          '<div class="mem-edit-grid">' +
            '<input type="text" id="memAddKey" maxlength="80" placeholder="Optional stable key (e.g. clickup.workspace_id, github.repos)">' +
            '<textarea class="mem-textarea" id="memAddContent" rows="2" maxlength="1000" placeholder="Fact, ID mapping, user preference, or state cursor (never store API keys or secrets)"></textarea>' +
            '<div class="mem-edit-opts">' +
              '<input type="text" id="memAddTags" placeholder="Optional tags (comma-separated, e.g. clickup, ids)">' +
              '<label class="mem-check"><input type="checkbox" id="memAddPinned" checked> Pin into future system prompts</label>' +
            '</div>' +
            '<div class="ed-actions"><button type="submit" class="primary">Save memory</button><button type="button" data-mem-cancel-add>Cancel</button></div>' +
          '</div>' +
        '</form>'
      : '';

    var listsHtml = '';
    if (!entries.length) {
      listsHtml = '<div class="mem-empty">' +
        (cfg.enabled
          ? 'No agent memories saved yet. This agent can save discovered IDs, preferences, and cursors automatically across runs via <code>system_memory</code>, or you can add one above.'
          : 'Memory is disabled for this agent. Enable it in Settings to remember facts across runs.') +
      '</div>';
    } else {
      if (pinned.length) {
        listsHtml += '<div class="mem-group"><div class="mem-group-head"><b>Pinned working memory</b> <span class="hint">(' + pinned.length + ' · injected at turn start)</span></div>' +
          '<div class="mem-list">' + pinned.map(renderMemoryEntryRow).join('') + '</div></div>';
      }
      if (longTerm.length) {
        listsHtml += '<div class="mem-group"><div class="mem-group-head"><b>Long-term searchable notes</b> <span class="hint">(' + longTerm.length + ' · loaded on demand via search)</span></div>' +
          '<div class="mem-list">' + longTerm.map(renderMemoryEntryRow).join('') + '</div></div>';
      }
    }

    var spaceEntries = data.spaceEntries || [];
    var spaceHtml = cfg.spaceRead && spaceEntries.length
      ? '<div class="mem-space-note"><b>Shared Space memory (' + spaceEntries.length + ')</b>: ' +
          spaceEntries.slice(0, 3).map(function (s) { return '<span>' + (s.key ? '<code>' + escapeHtml(s.key) + '</code> ' : '') + escapeHtml(s.content.slice(0, 90)) + '</span>'; }).join(' · ') +
          (spaceEntries.length > 3 ? ' +' + (spaceEntries.length - 3) + ' more' : '') +
          ' — <a href="/context#cx-sec-memory">Manage on Context</a></div>'
      : '';

    host.innerHTML = errBanner + bar + settingsBox + addBox + listsHtml + spaceHtml;
    wireMemoryHandlers(name, host);
  }

  function wireMemoryHandlers(name, host) {
    var openAdd = host.querySelector('[data-mem-open-add]');
    if (openAdd) openAdd.addEventListener('click', function () { memoryAdding = true; memoryError = ''; paintMemoryPanel(name); });
    var cancelAdd = host.querySelector('[data-mem-cancel-add]');
    if (cancelAdd) cancelAdd.addEventListener('click', function () { memoryAdding = false; memoryError = ''; paintMemoryPanel(name); });
    host.querySelectorAll('[data-mem-toggle-settings]').forEach(function (btn) {
      btn.addEventListener('click', function () { memorySettingsOpen = !memorySettingsOpen; memoryError = ''; paintMemoryPanel(name); });
    });

    var addForm = host.querySelector('#memAddForm');
    if (addForm) {
      addForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var key = (host.querySelector('#memAddKey').value || '').trim();
        var content = (host.querySelector('#memAddContent').value || '').trim();
        var tagsRaw = (host.querySelector('#memAddTags').value || '').trim();
        var pinned = !!host.querySelector('#memAddPinned').checked;
        if (!content) { memoryError = 'Enter memory content.'; paintMemoryPanel(name); return; }
        memoryError = '';
        fetch('/agents/' + encodeURIComponent(name) + '/memory', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            content: content,
            key: key || undefined,
            pinned: pinned,
            tags: tagsRaw ? tagsRaw.split(',').map(function (s) { return s.trim(); }).filter(Boolean) : undefined,
          }),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error(res.body.error || 'Could not save memory');
            lastMemoryData = res.body;
            memoryAdding = false;
            paintMemoryPanel(name);
          })
          .catch(function (err) { memoryError = err.message || String(err); paintMemoryPanel(name); });
      });
    }

    var settingsForm = host.querySelector('#memSettingsForm');
    if (settingsForm) {
      settingsForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var enabled = !!host.querySelector('#memSetEnabled').checked;
        var maxPinnedChars = Number(host.querySelector('#memSetMax').value) || 2500;
        var sr = host.querySelector('#memSetSpaceRead');
        var sw = host.querySelector('#memSetSpaceWrite');
        memoryError = '';
        fetch('/agents/' + encodeURIComponent(name) + '/memory/settings', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            enabled: enabled,
            maxPinnedChars: maxPinnedChars,
            spaceRead: sr ? !!sr.checked : false,
            spaceWrite: sw ? !!sw.checked : false,
          }),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error(res.body.error || 'Could not save memory settings');
            lastMemoryData = res.body;
            memorySettingsOpen = false;
            paintMemoryPanel(name);
          })
          .catch(function (err) { memoryError = err.message || String(err); paintMemoryPanel(name); });
      });
    }

    host.querySelectorAll('[data-mem-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        memoryEditingId = btn.getAttribute('data-mem-edit');
        memoryError = '';
        paintMemoryPanel(name);
      });
    });
    var cancelEdit = host.querySelector('[data-mem-cancel-edit]');
    if (cancelEdit) cancelEdit.addEventListener('click', function () { memoryEditingId = null; memoryError = ''; paintMemoryPanel(name); });

    var saveEdit = host.querySelector('[data-mem-save-edit]');
    if (saveEdit) {
      saveEdit.addEventListener('click', function () {
        var id = saveEdit.getAttribute('data-mem-save-edit');
        var content = (host.querySelector('#memEditContent').value || '').trim();
        var tagsRaw = (host.querySelector('#memEditTags').value || '').trim();
        var pinned = !!host.querySelector('#memEditPinned').checked;
        memoryError = '';
        fetch('/agents/' + encodeURIComponent(name) + '/memory/' + encodeURIComponent(id), {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            content: content,
            pinned: pinned,
            tags: tagsRaw ? tagsRaw.split(',').map(function (s) { return s.trim(); }).filter(Boolean) : [],
          }),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error(res.body.error || 'Could not update memory');
            lastMemoryData = res.body;
            memoryEditingId = null;
            paintMemoryPanel(name);
          })
          .catch(function (err) { memoryError = err.message || String(err); paintMemoryPanel(name); });
      });
    }

    host.querySelectorAll('[data-mem-toggle-pin]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-mem-toggle-pin');
        var nextPinned = btn.getAttribute('data-mem-pinned') !== '1';
        memoryError = '';
        fetch('/agents/' + encodeURIComponent(name) + '/memory/' + encodeURIComponent(id), {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ pinned: nextPinned }),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error(res.body.error || 'Could not update memory');
            lastMemoryData = res.body;
            paintMemoryPanel(name);
          })
          .catch(function (err) { memoryError = err.message || String(err); paintMemoryPanel(name); });
      });
    });

    host.querySelectorAll('[data-mem-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-mem-del');
        memoryError = '';
        fetch('/agents/' + encodeURIComponent(name) + '/memory/' + encodeURIComponent(id), { method: 'DELETE' })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error(res.body.error || 'Could not delete memory');
            lastMemoryData = res.body;
            paintMemoryPanel(name);
          })
          .catch(function (err) { memoryError = err.message || String(err); paintMemoryPanel(name); });
      });
    });

    var clearBtn = host.querySelector('[data-mem-clear-all]');
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        if (!clearBtn.hasAttribute('data-armed')) {
          clearBtn.setAttribute('data-armed', '1');
          clearBtn.textContent = 'Clear all? Click again';
          return;
        }
        memoryError = '';
        fetch('/agents/' + encodeURIComponent(name) + '/memory', { method: 'DELETE' })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error(res.body.error || 'Could not clear memories');
            lastMemoryData = res.body;
            paintMemoryPanel(name);
          })
          .catch(function (err) { memoryError = err.message || String(err); paintMemoryPanel(name); });
      });
    }
  }
`
