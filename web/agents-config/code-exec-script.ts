// Browser script fragment embedded in web/agents-config-page.ts:
// powers the Setup -> Code Execution card (sandbox status badge, enable toggle,
// language picker, timeout, Programmatic Tool Calling toggle, and ActAuth permission).
export const codeExecScript: string = `
  var codeExecLoadedFor = null;
  var lastCodeExecData = null;
  var codeExecEditing = false;
  var codeExecError = '';

  function renderCodeExecPlaceholder() {
    return '<div id="setupCodeExecBody"><p class="hint">Loading code sandbox status' + String.fromCharCode(8230) + '</p></div>';
  }

  function loadCodeExecTab(name) {
    codeExecLoadedFor = name;
    codeExecEditing = false;
    codeExecError = '';
    var host = detail.querySelector('#setupCodeExecBody');
    if (host) host.innerHTML = '<p class="hint">Loading code sandbox status' + String.fromCharCode(8230) + '</p>';
    fetch('/agents/' + encodeURIComponent(name) + '/code-execution', { cache: 'no-store' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (currentName !== name) return;
        if (!res.ok) throw new Error(res.body.error || 'Could not load code execution config');
        lastCodeExecData = res.body;
        paintCodeExecPanel(name);
      })
      .catch(function (err) {
        if (currentName !== name) return;
        var h = detail.querySelector('#setupCodeExecBody');
        if (h) h.innerHTML = '<p class="error">' + escapeHtml(err.message || String(err)) + '</p>';
      });
  }

  function paintCodeExecPanel(name) {
    var host = detail.querySelector('#setupCodeExecBody');
    if (!host || !lastCodeExecData) return;
    var data = lastCodeExecData;
    var cfg = data.config || { enabled: false, languages: ['python', 'javascript'], timeoutMs: 30000, allowTools: false, maxToolCalls: 30 };
    var sb = data.sandbox || {};
    var perm = data.permission || 'ask';
    var permLabel = perm === 'allow' ? 'Runs on its own' : perm === 'ask' ? 'Asks you first' : 'Never runs';
    var pyB = sb.backendFor && sb.backendFor.python;
    var jsB = sb.backendFor && sb.backendFor.javascript;
    var unsafeWarn = (pyB === 'unsafe-local' || jsB === 'unsafe-local')
      ? '<span class="le-pill warn">unsafe-local (no OS sandbox)</span>'
      : (pyB === 'node-permission' || jsB === 'node-permission')
        ? '<span class="le-pill warn">node-permission (no network isolation)</span>'
        : '';

    var errBanner = codeExecError ? '<p class="error" style="margin:0 0 10px">' + escapeHtml(codeExecError) + '</p>' : '';

    var summaryBar = '<div class="mem-head-bar">' +
      '<div class="mem-status-left">' +
        '<span class="le-pill ' + (cfg.enabled ? 'good' : 'neutral') + '">' + (cfg.enabled ? 'Enabled' : 'Off') + '</span>' +
        (cfg.enabled ? '<span class="le-pill neutral">' + escapeHtml(permLabel) + '</span>' : '') +
        unsafeWarn +
        '<span class="hint">' + escapeHtml(sb.summary || 'Checking sandbox') + '</span>' +
      '</div>' +
      '<div class="mem-head-actions">' +
        '<button type="button" class="' + (cfg.enabled ? 'edit-btn' : 'primary') + '" data-ce-toggle-edit>' + (codeExecEditing ? 'Close' : (cfg.enabled ? 'Configure' : 'Enable sandbox')) + '</button>' +
      '</div>' +
    '</div>';

    var details = !codeExecEditing
      ? (cfg.enabled
          ? '<div class="mem-space-note" style="margin-top:0">Languages: <b>' + escapeHtml((cfg.languages || []).join(', ')) + '</b> · Timeout: <b>' + Math.round((cfg.timeoutMs || 30000) / 1000) + 's</b> · Programmatic tool calling (read-only RPC): <b>' + (cfg.allowTools ? 'On (max ' + (cfg.maxToolCalls || 30) + ' calls)' : 'Off') + '</b> · Output files written to <code>output/</code> automatically return signed download links.</div>'
          : '<div class="mem-empty">Code execution is off for this agent (opt-in). Enable it to let the agent run sandboxed Python or JavaScript scripts for math, CSV/JSON/data processing, report generation, or multi-step read-only tool loops — with zero network access and stripped secrets.</div>')
      : '<form class="mem-box" id="ceForm">' +
          '<div class="mem-settings-grid">' +
            '<label class="mem-check"><input type="checkbox" id="ceEnabled"' + (cfg.enabled ? ' checked' : '') + '> Enable <code>system_execute_code</code> for this agent</label>' +
            '<div class="mem-edit-opts">' +
              '<label class="mem-check"><input type="checkbox" id="ceLangPy"' + ((cfg.languages || []).indexOf('python') >= 0 ? ' checked' : '') + '> Python' + (sb.pythonAvailable ? '' : ' <span class="hint">(no sandbox/runtime)</span>') + '</label>' +
              '<label class="mem-check"><input type="checkbox" id="ceLangJs"' + ((cfg.languages || []).indexOf('javascript') >= 0 ? ' checked' : '') + '> JavaScript (Node)' + (sb.javascriptAvailable ? '' : ' <span class="hint">(no sandbox)</span>') + '</label>' +
            '</div>' +
            '<label class="mem-field"><span>Permission rule (<code>actauth.yml</code>)</span><select id="cePerm">' +
              '<option value="ask"' + (perm === 'ask' ? ' selected' : '') + '>Ask me first (shows code preview card)</option>' +
              '<option value="allow"' + (perm === 'allow' ? ' selected' : '') + '>Allow automatically (runs inside sandbox)</option>' +
              '<option value="deny"' + (perm === 'deny' ? ' selected' : '') + '>Never run</option>' +
            '</select></label>' +
            '<label class="mem-field"><span>Timeout (seconds, 1–120)</span><input type="number" id="ceTimeoutSec" min="1" max="120" value="' + Math.round((cfg.timeoutMs || 30000) / 1000) + '"></label>' +
            '<label class="mem-check"><input type="checkbox" id="ceAllowTools"' + (cfg.allowTools ? ' checked' : '') + '> Allow Programmatic Tool Calling (scripts can call this agent' + String.fromCharCode(8217) + 's read-only <code>Allow</code> tools via local Unix socket)</label>' +
            '<label class="mem-field"><span>Max tool calls per script (1–100)</span><input type="number" id="ceMaxCalls" min="1" max="100" value="' + (cfg.maxToolCalls || 30) + '"></label>' +
          '</div>' +
          '<div class="ed-actions"><button type="submit" class="primary">Save</button><button type="button" data-ce-toggle-edit>Cancel</button></div>' +
        '</form>';

    host.innerHTML = errBanner + summaryBar + details;

    host.querySelectorAll('[data-ce-toggle-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        codeExecEditing = !codeExecEditing;
        codeExecError = '';
        paintCodeExecPanel(name);
      });
    });

    var form = host.querySelector('#ceForm');
    if (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var enabled = !!host.querySelector('#ceEnabled').checked;
        var langs = [];
        if (host.querySelector('#ceLangPy').checked) langs.push('python');
        if (host.querySelector('#ceLangJs').checked) langs.push('javascript');
        if (enabled && !langs.length) {
          codeExecError = 'Select at least one language (Python or JavaScript).';
          paintCodeExecPanel(name);
          return;
        }
        var timeoutSec = Number(host.querySelector('#ceTimeoutSec').value) || 30;
        var allowTools = !!host.querySelector('#ceAllowTools').checked;
        var maxToolCalls = Number(host.querySelector('#ceMaxCalls').value) || 30;
        var permission = host.querySelector('#cePerm').value;
        codeExecError = '';
        fetch('/agents/' + encodeURIComponent(name) + '/code-execution', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            enabled: enabled,
            languages: langs.length ? langs : ['python', 'javascript'],
            timeoutSec: timeoutSec,
            allowTools: allowTools,
            maxToolCalls: maxToolCalls,
            permission: permission,
          }),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error(res.body.error || 'Could not save code execution settings');
            lastCodeExecData = res.body;
            codeExecEditing = false;
            paintCodeExecPanel(name);
            if (typeof actauthLoadedFor !== 'undefined' && actauthLoadedFor === name && typeof loadActauthTab === 'function') {
              loadActauthTab(name);
            }
          })
          .catch(function (err) {
            codeExecError = err.message || String(err);
            paintCodeExecPanel(name);
          });
      });
    }
  }
`
