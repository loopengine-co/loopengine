// Browser script fragment embedded in web/agents-config-page.ts:
// powers the Setup -> Memory section (settings toggle, limit bar for what is remembered every run (pinned),
// over-budget warning & omitted badges, inline add/edit/pin/delete/clear with
// draft preservation on error, customer/tenant partition view, and Space memory summary).
export const memoryScript: string = `
  var memoryLoadedFor = null;
  var lastMemoryData = null;
  var memoryEditingId = null;
  var memoryAdding = false;
  var memorySettingsOpen = false;
  var memoryError = '';
  var memoryAddDraft = null;
  var memoryEditDraft = null;
  var memorySettingsDraft = null;

  function renderMemoryTabPlaceholder() {
    return '<div id="setupMemoryBody"><p class="hint">Loading memory' + String.fromCharCode(8230) + '</p></div>';
  }

  function loadMemoryTab(name) {
    memoryLoadedFor = name;
    memoryEditingId = null;
    memoryAdding = false;
    memorySettingsOpen = false;
    memoryError = '';
    memoryAddDraft = null;
    memoryEditDraft = null;
    memorySettingsDraft = null;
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

  function renderMemoryEntryRow(e, extraBadge) {
    var editing = memoryEditingId === e.id;
    if (editing) {
      var draft = memoryEditDraft || { content: e.content, tags: (e.tags || []).join(', '), pinned: !!e.pinned };
      return '<div class="mem-row mem-row-edit" data-mem-id="' + escapeHtml(e.id) + '">' +
        '<div class="mem-edit-grid">' +
          '<textarea class="mem-textarea" id="memEditContent" rows="2" maxlength="1000">' + escapeHtml(draft.content) + '</textarea>' +
          '<div class="mem-edit-opts">' +
            '<input type="text" id="memEditTags" placeholder="Tags (comma-separated)" value="' + escapeHtml(draft.tags) + '">' +
            '<label class="mem-check"><input type="checkbox" id="memEditPinned"' + (draft.pinned ? ' checked' : '') + '> Remember this in every run. If off, the agent looks it up when needed.</label>' +
          '</div>' +
          '<div class="ed-actions">' +
            '<button type="button" class="primary" data-mem-save-edit="' + escapeHtml(e.id) + '">Save</button>' +
            '<button type="button" data-mem-cancel-edit>Cancel</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    }
    var tagsHtml = (e.tags || []).map(function (t) { return '<span class="le-pill neutral mem-tag">' + escapeHtml(t) + '</span>'; }).join('');
    var omittedPill = e.pinned && e.inPrompt === false
      ? '<span class="le-pill warn mem-tag" title="Over the limit for what the agent remembers in every run, so it only sees this if it searches">Left out (no room)</span>'
      : '';
    var lockedPill = e.source === 'human'
      ? '<span class="le-pill neutral mem-tag" title="Added by a person — agents cannot modify or delete this">Locked (human)</span>'
      : '';
    var scopePill = extraBadge ? '<span class="le-pill neutral mem-tag">' + escapeHtml(extraBadge) + '</span>' : '';
    var meta = (e.decided_by ? 'Decided by ' + escapeHtml(e.decided_by) : (e.source === 'human' ? 'Added by human' : 'Saved by agent')) + (e.updated_at ? ' · ' + escapeHtml(String(e.updated_at).slice(0, 16).replace('T', ' ')) : '');
    return '<div class="mem-row" data-mem-id="' + escapeHtml(e.id) + '">' +
      '<div class="mem-main">' +
        '<div class="mem-text">' +
          (e.key ? '<code class="mem-key">' + escapeHtml(e.key) + '</code> ' : '') +
          '<span>' + escapeHtml(e.content) + '</span>' +
        '</div>' +
        '<div class="mem-meta">' + scopePill + lockedPill + omittedPill + tagsHtml + '<span class="hint">' + meta + '</span></div>' +
      '</div>' +
      '<div class="mem-actions">' +
        '<button type="button" class="edit-btn" data-mem-toggle-pin="' + escapeHtml(e.id) + '" data-mem-pinned="' + (e.pinned ? '1' : '0') + '">' + (e.pinned ? 'Only when needed' : 'Always remember') + '</button>' +
        '<button type="button" class="edit-btn" data-mem-edit="' + escapeHtml(e.id) + '">Edit</button>' +
        '<button type="button" class="edit-btn danger" data-mem-del="' + escapeHtml(e.id) + '">Delete</button>' +
      '</div>' +
    '</div>';
  }

  function paintMemoryPanel(name) {
    var host = detail.querySelector('#setupMemoryBody');
    if (!host || !lastMemoryData) return;
    var data = lastMemoryData;
    var cfg = data.config || { enabled: true, maxPinnedChars: 2500, spaceRead: true, spaceWrite: false, allowUntrustedWrites: false };
    var entries = data.entries || [];
    var partitioned = data.partitionedEntries || [];
    var pinned = entries.filter(function (e) { return e.pinned; });
    var longTerm = entries.filter(function (e) { return !e.pinned; });
    var used = data.pinnedChars || 0;
    var max = data.maxPinnedChars || cfg.maxPinnedChars || 2500;
    var pct = Math.min(100, Math.round((used / Math.max(1, max)) * 100));
    var overBudget = !!data.overBudget || used > max;

    var errBanner = memoryError ? '<p class="error" style="margin:0 0 10px">' + escapeHtml(memoryError) + '</p>' : '';
    var budgetWarn = overBudget
      ? '<p class="error" style="margin:0 0 10px;background:var(--warn-soft);color:var(--warn);padding:8px 10px;border-radius:8px">' +
          'What the agent remembers in every run (' + used + ' characters) is over the ' + max + '-character limit' +
          (data.omittedPinnedCount ? ' — ' + data.omittedPinnedCount + (data.omittedPinnedCount === 1 ? ' is' : ' are') + ' left out of what the agent sees.' : '.') +
          ' Shorten or delete some, set some to Only when needed, or raise the limit in Settings.' +
        '</p>'
      : '';

    var bar = '<div class="mem-head-bar">' +
      '<div class="mem-status-left">' +
        '<span class="le-pill ' + (cfg.enabled ? 'good' : 'neutral') + '">' + (cfg.enabled ? 'Enabled' : 'Disabled') + '</span>' +
        '<span class="hint">Remembered every run: <b>' + used + ' of ' + max + ' characters</b>' +
          (data.contextEnabled ? (cfg.spaceWrite ? ' · Space read/write' : cfg.spaceRead ? ' · Space read-only' : ' · Private only') : ' · Private only (context: false)') +
        '</span>' +
        '<span class="mem-meter" aria-hidden="true"><span class="mem-meter-fill' + (pct >= 85 || overBudget ? ' warn' : '') + '" style="width:' + pct + '%"></span></span>' +
      '</div>' +
      '<div class="mem-head-actions">' +
        (cfg.enabled ? '<button type="button" class="primary" data-mem-open-add>+ Add memory</button>' : '') +
        '<button type="button" class="edit-btn" data-mem-toggle-settings>' + (memorySettingsOpen ? 'Close settings' : 'Settings') + '</button>' +
        ((entries.length || partitioned.length) ? '<button type="button" class="edit-btn danger" data-mem-clear-all>Clear all</button>' : '') +
      '</div>' +
    '</div>';

    var sd = memorySettingsDraft || cfg;
    var settingsBox = memorySettingsOpen
      ? '<form class="mem-box" id="memSettingsForm">' +
          '<div class="mem-settings-grid">' +
            '<label class="mem-check"><input type="checkbox" id="memSetEnabled"' + (sd.enabled ? ' checked' : '') + '> Enable persistent memory (<code>system_memory</code>)</label>' +
            '<label class="mem-field"><span>Limit for what it remembers in every run, in characters (200–20,000)</span><input type="number" id="memSetMax" min="200" max="20000" step="100" value="' + (sd.maxPinnedChars || max) + '"></label>' +
            (data.contextEnabled
              ? '<label class="mem-check"><input type="checkbox" id="memSetSpaceRead"' + (sd.spaceRead ? ' checked' : '') + '> Use the memory in this space</label>' +
                '<label class="mem-check"><input type="checkbox" id="memSetSpaceWrite"' + (sd.spaceWrite ? ' checked' : '') + '> Let this agent add to the memory in this space</label>'
              : '<p class="hint" style="margin:0">Space memory is unavailable because this agent sets <code>context: false</code>.</p>') +
            '<label class="mem-check"><input type="checkbox" id="memSetUntrusted"' + (sd.allowUntrustedWrites ? ' checked' : '') + '> Auto-save memory after reading untrusted external content without asking approval (off by default for safety)</label>' +
          '</div>' +
          '<div class="ed-actions"><button type="submit" class="primary">Save settings</button><button type="button" data-mem-toggle-settings>Cancel</button></div>' +
        '</form>'
      : '';

    var ad = memoryAddDraft || { key: '', content: '', tags: '', pinned: true };
    var addBox = memoryAdding
      ? '<form class="mem-box" id="memAddForm">' +
          '<div class="mem-edit-grid">' +
            '<input type="text" id="memAddKey" maxlength="80" placeholder="Optional stable key (e.g. clickup.workspace_id, github.repos)" value="' + escapeHtml(ad.key) + '">' +
            '<textarea class="mem-textarea" id="memAddContent" rows="2" maxlength="1000" placeholder="Fact, ID mapping, user preference, or state cursor (never store passwords, API keys, or card numbers)">' + escapeHtml(ad.content) + '</textarea>' +
            '<div class="mem-edit-opts">' +
              '<input type="text" id="memAddTags" placeholder="Optional tags (comma-separated, e.g. clickup, ids)" value="' + escapeHtml(ad.tags) + '">' +
              '<label class="mem-check"><input type="checkbox" id="memAddPinned"' + (ad.pinned ? ' checked' : '') + '> Remember this in every run. If off, the agent looks it up when needed.</label>' +
            '</div>' +
            '<div class="ed-actions"><button type="submit" class="primary">Save memory</button><button type="button" data-mem-cancel-add>Cancel</button></div>' +
          '</div>' +
        '</form>'
      : '';

    var listsHtml = '';
    if (!entries.length && !partitioned.length) {
      listsHtml = '<div class="mem-empty">' +
        (cfg.enabled
          ? 'No agent memories saved yet. Facts you add here are locked so the agent cannot alter them; the agent can also save its own working notes across runs via <code>system_memory</code>.'
          : 'Memory is disabled for this agent. Enable it in Settings to remember facts across runs.') +
      '</div>';
    } else {
      if (pinned.length) {
        listsHtml += '<div class="mem-group"><div class="mem-group-head"><b>Remembered every run</b> <span class="hint">(' + pinned.length + ')</span></div>' +
          '<div class="mem-list">' + pinned.map(function (e) { return renderMemoryEntryRow(e, ''); }).join('') + '</div></div>';
      }
      if (longTerm.length) {
        listsHtml += '<div class="mem-group"><div class="mem-group-head"><b>Looked up when needed</b> <span class="hint">(' + longTerm.length + ' · the agent searches for these)</span></div>' +
          '<div class="mem-list">' + longTerm.map(function (e) { return renderMemoryEntryRow(e, ''); }).join('') + '</div></div>';
      }
      if (partitioned.length) {
        listsHtml += '<div class="mem-group"><div class="mem-group-head"><b>Customer &amp; tenant-isolated memories</b> <span class="hint">(' + partitioned.length + ' · strictly isolated per customer_id / tenant)</span></div>' +
          '<div class="mem-list">' + partitioned.map(function (e) {
            var badge = e.customerId
              ? 'Customer: ' + e.customerId + (e.tenant && e.tenant !== 'default' ? ' (' + e.tenant + ')' : '')
              : 'Tenant: ' + (e.tenant || 'default');
            return renderMemoryEntryRow(e, badge);
          }).join('') + '</div></div>';
      }
    }

    var spaceEntries = data.spaceEntries || [];
    var spaceHtml = cfg.spaceRead && spaceEntries.length
      ? '<div class="mem-space-note"><b>Memory in this space (' + spaceEntries.length + ')</b>: ' +
          spaceEntries.slice(0, 3).map(function (s) { return '<span>' + (s.key ? '<code>' + escapeHtml(s.key) + '</code> ' : '') + escapeHtml(s.content.slice(0, 90)) + '</span>'; }).join(' · ') +
          (spaceEntries.length > 3 ? ' +' + (spaceEntries.length - 3) + ' more' : '') +
          ' — <a href="/context#cx-sec-memory">Manage on Context</a></div>'
      : '';

    host.innerHTML = errBanner + budgetWarn + bar + settingsBox + addBox + listsHtml + spaceHtml;
    wireMemoryHandlers(name, host);
  }

  function wireMemoryHandlers(name, host) {
    var openAdd = host.querySelector('[data-mem-open-add]');
    if (openAdd) openAdd.addEventListener('click', function () { memoryAdding = true; memoryAddDraft = null; memoryError = ''; paintMemoryPanel(name); });
    var cancelAdd = host.querySelector('[data-mem-cancel-add]');
    if (cancelAdd) cancelAdd.addEventListener('click', function () { memoryAdding = false; memoryAddDraft = null; memoryError = ''; paintMemoryPanel(name); });
    host.querySelectorAll('[data-mem-toggle-settings]').forEach(function (btn) {
      btn.addEventListener('click', function () { memorySettingsOpen = !memorySettingsOpen; memorySettingsDraft = null; memoryError = ''; paintMemoryPanel(name); });
    });

    var addForm = host.querySelector('#memAddForm');
    if (addForm) {
      addForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var key = (host.querySelector('#memAddKey').value || '').trim();
        var content = (host.querySelector('#memAddContent').value || '').trim();
        var tagsRaw = (host.querySelector('#memAddTags').value || '').trim();
        var pinned = !!host.querySelector('#memAddPinned').checked;
        // Preserve typed draft so a failed save never clears user input.
        memoryAddDraft = { key: key, content: content, tags: tagsRaw, pinned: pinned };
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
            memoryAddDraft = null;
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
        var ut = host.querySelector('#memSetUntrusted');
        var spaceRead = sr ? !!sr.checked : false;
        var spaceWrite = sw ? !!sw.checked : false;
        var allowUntrustedWrites = ut ? !!ut.checked : false;
        memorySettingsDraft = { enabled: enabled, maxPinnedChars: maxPinnedChars, spaceRead: spaceRead, spaceWrite: spaceWrite, allowUntrustedWrites: allowUntrustedWrites };
        memoryError = '';
        fetch('/agents/' + encodeURIComponent(name) + '/memory/settings', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(memorySettingsDraft),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error(res.body.error || 'Could not save memory settings');
            lastMemoryData = res.body;
            memorySettingsOpen = false;
            memorySettingsDraft = null;
            paintMemoryPanel(name);
          })
          .catch(function (err) { memoryError = err.message || String(err); paintMemoryPanel(name); });
      });
    }

    host.querySelectorAll('[data-mem-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        memoryEditingId = btn.getAttribute('data-mem-edit');
        memoryEditDraft = null;
        memoryError = '';
        paintMemoryPanel(name);
      });
    });
    var cancelEdit = host.querySelector('[data-mem-cancel-edit]');
    if (cancelEdit) cancelEdit.addEventListener('click', function () { memoryEditingId = null; memoryEditDraft = null; memoryError = ''; paintMemoryPanel(name); });

    var saveEdit = host.querySelector('[data-mem-save-edit]');
    if (saveEdit) {
      saveEdit.addEventListener('click', function () {
        var id = saveEdit.getAttribute('data-mem-save-edit');
        var content = (host.querySelector('#memEditContent').value || '').trim();
        var tagsRaw = (host.querySelector('#memEditTags').value || '').trim();
        var pinned = !!host.querySelector('#memEditPinned').checked;
        // Preserve typed edit draft so a failed save never clears user input.
        memoryEditDraft = { content: content, tags: tagsRaw, pinned: pinned };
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
            memoryEditDraft = null;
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
