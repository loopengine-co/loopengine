// Agent Run Trace renderer + shared Agent overview & schedule form helpers.
// Extracted cleanly for /agents/config so no legacy /workflows UI scripts remain.
// Inline script convention: plain string concatenation, ZERO backslashes.
export const agentTraceScript: string = `  var DOT = ' ' + String.fromCharCode(183) + ' ';
  var RSQ = String.fromCharCode(8217);

  function inboxHref(runId) {
    return '/inbox?item=' + encodeURIComponent(runId);
  }

  function healthTime(ms) {
    if (ms == null) return String.fromCharCode(8212);
    if (ms < 60000) return (ms / 1000).toFixed(1) + ' s';
    var min = Math.round(ms / 60000);
    return min < 60 ? min + ' min' : Math.floor(min / 60) + ' h ' + (min % 60) + ' min';
  }
  function healthCost(usd) {
    return usd == null ? String.fromCharCode(8212) : '$' + (usd >= 0.1 ? usd.toFixed(2) : usd.toFixed(3));
  }

  var RUN_PILLS = { done: ['good', 'Done'], error: ['bad', 'Failed'], awaiting_approval: ['ask', 'Waiting'], running: ['accent', 'Running'] };
  var RUN_SOURCES = { console: 'Run now', api: 'API', schedule: 'Schedule', webhook: 'Webhook', assignment: 'Assigned', chain: 'Chained run', message: 'A message' };
  var RUN_VIA = { telegram: 'Telegram', slack: 'Slack', lark: 'Lark', chat: 'Chat' };
  function runSourceLabel(r) {
    if (r.source === 'message') return [RUN_VIA[r.via] || 'A message', r.asked_by || ''].filter(Boolean).join(DOT);
    return RUN_SOURCES[r.source] || r.source || '';
  }
  function runPillHtml(status) {
    var p = RUN_PILLS[status] || ['', status];
    return '<span class="le-pill ' + p[0] + '">' + p[1] + '</span>';
  }

  // Dynamic input control for typed parameters (used by Schedules form).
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

  // ---- Agent Run Trace viewer ----
  function traceBarHtml(name, runId, t) {
    return '<div class="wf-trace-bar"><button type="button" class="wf-trace-back" aria-label="Close">Close</button>' +
      '<span style="flex:1"></span><a class="wf-link" href="' + inboxHref(runId) + '">Open in Inbox</a>' +
      '<a class="wf-link" href="/inbox/cases/' + encodeURIComponent(runId) + '/export" download>Download record</a>' +
      '<a class="wf-link" href="/agents/' + encodeURIComponent(name) + '/runs/' + encodeURIComponent(runId) + '/trace" download="trace-' + escapeHtml(runId) + '.json">Download trace</a>' +
      (t && t.status === 'done' ? '<button type="button" class="wf-trace-save-case">Save as eval case</button>' : '') + '</div>' +
      '<div class="wf-trace-case" hidden></div>';
  }

  var STEP_KINDS = {
    start: ['Run started', 'start'], end: ['Run finished', 'end'], prompt: ['Prompt', 'prompt'], model_call: ['Model call', 'model'],
    tool_call: ['Tool call', 'tool'], decision: ['Approval', 'person'], answer: ['Answer', 'person'], feedback: ['Feedback', 'person'],
  };
  function traceMs(ms) {
    if (ms == null) return String.fromCharCode(8212);
    if (ms < 1000) return Math.round(ms) + ' ms';
    return healthTime(ms);
  }
  function traceTokens(n) { return n == null ? String.fromCharCode(8212) : Number(n).toLocaleString(); }

  function traceSteps(t) {
    var steps = [{ type: 'start', at: t.started_at, input: t.input }].concat(t.step_events || []);
    if (t.finished_at) steps.push({ type: 'end', at: t.finished_at, status: t.status, output: t.final_output_json != null ? t.final_output_json : t.final_output, error: t.error });
    return steps;
  }

  function stepTitle(s, t) {
    if (s.type === 'tool_call') return s.name;
    if (s.type === 'model_call') return s.model || (t.model && t.model.model) || 'Model';
    if (s.type === 'decision') return (s.approved ? (s.changed ? 'Approved as changed: ' : 'Approved: ') : 'Denied: ') + s.tool;
    if (s.type === 'answer') return s.question;
    if (s.type === 'feedback') return [s.verdict, s.edit ? (s.edit === 'none' ? 'used unedited' : s.edit + ' edits') : ''].filter(Boolean).join(', ') || 'Given';
    if (s.type === 'prompt') return s.resumed ? 'Resumed' : 'System prompt, tools and input';
    if (s.type === 'end') return s.status === 'error' ? 'Failed' : s.status === 'done' ? 'Done' : s.status;
    return runSourceLabel(t) || 'Started';
  }
  function stepFailed(s) {
    return Boolean(s.error) || (s.type === 'decision' && !s.approved) || (s.type === 'end' && s.status === 'error') || (s.type === 'tool_call' && /denied|error|fail/i.test(s.status || ''));
  }

  function longBlockHtml(text, markdown) {
    var s = String(text == null ? '' : text);
    var lines = s.split(String.fromCharCode(10)).length;
    var long = lines > 12 || s.length > 1200;
    return '<div class="lb' + (long ? ' is-long' : '') + '">' +
      '<div class="lb-bar">' + (markdown ? '<span class="le-seg lb-modes"><button type="button" data-lb-mode="md" aria-pressed="true">Formatted</button><button type="button" data-lb-mode="raw" aria-pressed="false">Raw</button></span>' : '') +
        '<button type="button" class="lb-copy">Copy</button></div>' +
      '<div class="lb-body">' +
        (markdown ? '<div class="lb-md">' + renderMarkdownPreview(s) + '</div>' : '') +
        '<pre class="lb-raw"' + (markdown ? ' hidden' : '') + '>' + escapeHtml(s) + '</pre>' +
      '</div>' +
      (long ? '<button type="button" class="lb-more">Show all (' + lines + (lines === 1 ? ' line' : ' lines') + ')</button>' : '') +
    '</div>';
  }
  function wireLongBlocks(root) {
    if (root.dataset.lbWired) return;
    root.dataset.lbWired = '1';
    root.addEventListener('click', function (ev) {
      var t = ev.target.closest && ev.target.closest('.lb-more, .lb-copy, [data-lb-mode]');
      if (!t) return;
      var lb = t.closest('.lb');
      if (t.classList.contains('lb-more')) {
        var open = lb.classList.toggle('is-open');
        var n = (lb.querySelector('.lb-raw').textContent.split(String.fromCharCode(10))).length;
        t.textContent = open ? 'Show less' : 'Show all (' + n + (n === 1 ? ' line' : ' lines') + ')';
      } else if (t.classList.contains('lb-copy')) {
        var text = lb.querySelector('.lb-raw').textContent;
        var done = function () { t.textContent = 'Copied'; setTimeout(function () { t.textContent = 'Copy'; }, 1500); };
        if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, function () {}); else done();
      } else {
        var raw = t.dataset.lbMode === 'raw';
        lb.querySelectorAll('[data-lb-mode]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === t)); });
        lb.querySelector('.lb-md').hidden = raw;
        lb.querySelector('.lb-raw').hidden = !raw;
      }
    });
  }

  function agentRunTraceHtml(name, t) {
    var steps = traceSteps(t);
    var start = Date.parse(t.started_at);
    var end = t.finished_at ? Date.parse(t.finished_at) : start;
    steps.forEach(function (s) { var e = Date.parse(s.at) + (s.duration_ms || 0); if (e > end) end = e; });
    var total = Math.max(1, end - start);
    var cost = t.cost || {};
    var calls = (t.step_events || []).filter(function (s) { return s.type === 'model_call'; });
    var sum = function (k) { return calls.reduce(function (n, s) { return n + (s[k] || 0); }, 0); };
    var tokensIn = cost.input_tokens || sum('input_tokens');
    var tokensCached = cost.cached_input_tokens || sum('cached_input_tokens');
    var tokensOut = cost.output_tokens || sum('output_tokens');
    var item = function (k, v) { return '<div class="wf-xd-item"><dt>' + k + '</dt><dd>' + v + '</dd></div>'; };
    var params = Object.keys((t.input && t.input.params) || {});
    var when = new Date(t.started_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    var sub = [
      t.workflow_version ? '<a href="#" class="wf-xd-version" data-version="' + t.workflow_version + '">Version ' + t.workflow_version + '</a>' : 'From before versions',
      escapeHtml(runSourceLabel(t)),
      t.finished_at ? 'took ' + escapeHtml(traceMs(t.duration_ms)) : 'still running',
    ].filter(Boolean);
    var details = '<section class="wf-xd">' +
      '<div class="wf-xd-head"><div class="wf-xd-title">' + runPillHtml(t.status) + '<h3>' + escapeHtml(when) + '</h3></div>' +
        '<div class="wf-xd-sub">' + sub.join(DOT) + '</div></div>' +
      '<dl class="wf-xd-grid">' +
        (t.model ? item('Model', escapeHtml((t.model.provider ? t.model.provider + ' ' : '') + t.model.model)) : '') +
        item('Steps', String(steps.length - (t.finished_at ? 2 : 1)) + ' <span class="hint">' + calls.length + ' model, ' + (t.tool_calls || []).length + ' tool</span>') +
        (tokensIn || tokensOut ? item('Tokens', traceTokens(tokensIn) + ' in' + (tokensCached ? ' <span class="hint">(' + traceTokens(tokensCached) + ' cached)</span>' : '') + DOT + traceTokens(tokensOut) + ' out') : '') +
        (cost.usd != null ? item('Cost', escapeHtml(healthCost(cost.usd))) : '') +
        item('Started', escapeHtml(new Date(t.started_at).toLocaleTimeString())) +
        (t.finished_at ? item('Finished', escapeHtml(new Date(t.finished_at).toLocaleTimeString())) : '') +
        item('Execution ID', '<code>' + escapeHtml(t.execution_id) + '</code>') +
      '</dl>' +
      (t.error ? '<div class="wf-xd-error" role="alert"><strong>Error</strong> ' + escapeHtml(t.error) + '</div>' : '') +
      '<div class="wf-xd-io">' +
        '<div><div class="wf-xd-k">Input</div>' + (params.length
          ? '<dl class="wf-xd-params">' + params.map(function (k) { return '<dt>' + escapeHtml(k) + '</dt><dd>' + escapeHtml(t.input.params[k]) + '</dd>'; }).join('') + '</dl>'
          : '<p class="hint" style="margin:0">No inputs</p>') + '</div>' +
        '<div><div class="wf-xd-k">Output</div>' + (t.final_output_json != null || t.final_output
          ? longBlockHtml(traceValueText(t.final_output_json != null ? t.final_output_json : t.final_output), t.final_output_json == null)
          : '<p class="hint" style="margin:0">' + (t.status === 'error' ? 'None: it failed' : 'None yet') + '</p>') +
          (t.output_schema_check && t.output_schema_check.valid === false ? '<p class="error" style="margin:4px 0 0">Didn' + RSQ + 't match the output schema: ' + escapeHtml((t.output_schema_check.errors || []).join('; ')) + '</p>' : '') +
        '</div>' +
      '</div>' +
    '</section>';
    var rows = steps.map(function (s, i) {
      var kind = STEP_KINDS[s.type] || [s.type, 'other'];
      var at = Date.parse(s.at);
      var left = Math.min(100, Math.max(0, (at - start) / total * 100));
      var width = s.duration_ms ? Math.max(0.6, Math.min(100 - left, s.duration_ms / total * 100)) : 0;
      var meta = s.type === 'model_call' ? traceTokens(s.input_tokens) + (s.cached_input_tokens ? ' (' + traceTokens(s.cached_input_tokens) + ' cached)' : '') + ' / ' + traceTokens(s.output_tokens) + ' tokens'
        : s.type === 'tool_call' ? (s.status || '')
        : s.by ? s.by : '';
      return '<li><button type="button" class="wf-tl-step k-' + kind[1] + (stepFailed(s) ? ' is-bad' : '') + '" data-step="' + i + '" aria-pressed="false">' +
        '<span class="wf-tl-dot" aria-hidden="true"></span>' +
        '<span class="wf-tl-text"><span class="wf-tl-kind">' + kind[0] + '</span><span class="wf-tl-title">' + escapeHtml(stepTitle(s, t)) + '</span>' +
          (meta ? '<span class="wf-tl-meta">' + escapeHtml(meta) + '</span>' : '') + '</span>' +
        '<span class="wf-tl-time"><span>+' + escapeHtml(traceMs(at - start)) + '</span>' + (s.duration_ms != null ? '<span class="hint">' + escapeHtml(traceMs(s.duration_ms)) + '</span>' : '') + '</span>' +
        '<span class="wf-tl-bar" aria-hidden="true"><span style="left:' + left.toFixed(2) + '%;width:' + (width ? width.toFixed(2) + '%' : '2px') + '"></span></span>' +
      '</button></li>';
    }).join('');
    return traceBarHtml(name, t.execution_id, t) + details +
      '<section class="wf-section wf-xt"><div class="wf-sub-row"><h4 class="wf-sub">Execution trace</h4><span class="hint">' + steps.length + ' steps' + DOT + 'click one for its details</span></div>' +
        '<div class="wf-tl-wrap"><ol class="wf-tl">' + rows + '</ol><div class="wf-tl-detail" aria-live="polite"></div></div>' +
      '</section>';
  }

  function blockText(b) {
    if (!b || typeof b !== 'object') return String(b);
    if (b.type === 'text') return b.text || '';
    if (b.type === 'tool_use') return String.fromCharCode(8594) + ' ' + b.name + ' ' + JSON.stringify(b.input || {}, null, 2);
    if (b.type === 'tool_result') return String.fromCharCode(8592) + ' result' + (b.is_error ? ' (error)' : '') + ': ' + (typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? b.content.map(blockText).join(String.fromCharCode(10)) : JSON.stringify(b.content, null, 2));
    return JSON.stringify(b, null, 2);
  }
  function traceValueText(v) {
    var NL = String.fromCharCode(10);
    if (v == null) return '';
    if (typeof v === 'string' && /^[[{]/.test(v.trim())) {
      try { return JSON.stringify(JSON.parse(v), null, 2); } catch (e) { return v; }
    }
    if (typeof v === 'string') return v;
    if (Array.isArray(v) && v.length && v.every(function (m) { return m && typeof m === 'object' && m.role; })) {
      return v.map(function (m) { return '[' + m.role + ']' + NL + (typeof m.content === 'string' ? m.content : (m.content || []).map(blockText).join(NL)); }).join(NL + NL);
    }
    if (Array.isArray(v) && v.length && v.every(function (b) { return b && typeof b === 'object' && b.type; })) return v.map(blockText).join(NL);
    return JSON.stringify(v, null, 2);
  }

  function stepDetailHtml(s, t) {
    var start = Date.parse(t.started_at);
    var kind = STEP_KINDS[s.type] || [s.type];
    var rows = [];
    var row = function (k, v) { rows.push('<div class="wf-xd-item"><dt>' + k + '</dt><dd>' + v + '</dd></div>'); };
    var block = function (k, v) { return v == null || v === '' ? '' : '<div class="wf-tv-block"><div class="wf-xd-k">' + k + '</div>' + longBlockHtml(traceValueText(v), false) + '</div>'; };
    if (s.type === 'tool_call') { row('Tool', '<code>' + escapeHtml(s.name) + '</code>'); if (s.status) row('Status', escapeHtml(s.status)); }
    if (s.type === 'model_call') {
      row('Model', escapeHtml(s.model || (t.model && t.model.model) || String.fromCharCode(8212)));
      row('Tokens', traceTokens(s.input_tokens) + ' in' + (s.cached_input_tokens ? ' <span class="hint">(' + traceTokens(s.cached_input_tokens) + ' cached)</span>' : '') + DOT + traceTokens(s.output_tokens) + ' out');
      if (s.stop_reason) row('Stop reason', escapeHtml(s.stop_reason));
      if (s.messages_sent != null) row('Messages sent', String(s.messages_sent));
    }
    if (s.type === 'prompt') { if (t.model) row('Model', escapeHtml((t.model.provider ? t.model.provider + ' ' : '') + t.model.model)); row('Tools offered', (s.tools || []).length ? s.tools.map(function (x) { return '<code>' + escapeHtml(x) + '</code>'; }).join(', ') : 'none'); if (s.prior_messages) row('Earlier messages', String(s.prior_messages)); }
    if (s.type === 'decision') { row('Tool', '<code>' + escapeHtml(s.tool) + '</code>'); row('Decision', s.approved ? (s.changed ? 'Approved as changed' : 'Approved') : 'Denied'); }
    if (s.by) row('By', escapeHtml(s.by));
    if (s.type === 'start') row('Started by', escapeHtml(runSourceLabel(t)));
    var whenLine = [escapeHtml(new Date(s.at).toLocaleTimeString()), '+' + escapeHtml(traceMs(Date.parse(s.at) - start)) + ' into the run'];
    if (s.duration_ms != null) whenLine.push('took ' + escapeHtml(traceMs(s.duration_ms)));
    if (s.type === 'end') whenLine.push(escapeHtml(traceMs(t.duration_ms)) + ' in all');
    var io = '';
    if (s.type === 'start') io = block('Input', s.input && Object.keys(s.input.params || {}).length ? s.input.params : null) + block('Message', s.input && s.input.message);
    else if (s.type === 'prompt') io = block('Input', s.input) + (s.system ? '<details class="wf-tv-block"><summary>System prompt</summary><pre class="wf-tv-pre">' + escapeHtml(s.system) + '</pre></details>' : '');
    else if (s.type === 'model_call' || s.type === 'tool_call') io = block('Input', s.input) + block('Output', s.output);
    else if (s.type === 'decision') io = block('Reason', s.reason);
    else if (s.type === 'answer') io = block('Question', s.question) + block('Answer', s.answer);
    else if (s.type === 'feedback') io = block('Note', s.note);
    else if (s.type === 'end') io = block('Output', s.output);
    return '<div class="wf-tl-detail-head"><span class="wf-tl-kind">' + kind[0] + '</span><strong>' + escapeHtml(stepTitle(s, t)) + '</strong>' +
        '<p class="wf-tl-when">' + whenLine.join(DOT) + '</p></div>' +
      (s.error ? '<div class="wf-xd-error" role="alert"><strong>Error</strong> ' + escapeHtml(s.error) + '</div>' : '') +
      (rows.length ? '<dl class="wf-xd-grid">' + rows.join('') + '</dl>' : '') + io;
  }

  // Schedules row deep-link focus helper
  var pendingScheduleFocus = /^#schedule-/.test(location.hash) ? location.hash.slice('#schedule-'.length) : null;
  function focusScheduleRow(tries) {
    if (!pendingScheduleFocus) return;
    var row = detail.querySelector('#schedule-' + CSS.escape(pendingScheduleFocus));
    if (!row) {
      if ((tries || 0) < 40) setTimeout(function () { focusScheduleRow((tries || 0) + 1); }, 150);
      return;
    }
    pendingScheduleFocus = null;
    row.scrollIntoView({ block: 'center' });
    row.classList.add('is-focus');
    setTimeout(function () { row.classList.remove('is-focus'); }, 2200);
  }

  // Agent Setup tab's 7-day summary strip & overview card refresh
  function fillAgentWeek(name) {
    var el = detail.querySelector('#ovWeek');
    if (!el) return;
    fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/activity?days=7').then(function (r) {
      if (currentName !== name || !r.ok) return;
      var s = r.body.stats;
      var total = s.auto + s.asked + s.blocked;
      var cell = function (n, label, tone, href) {
        return '<a class="ov-week-cell' + (tone ? ' ' + tone : '') + '" href="' + href + '"><b>' + n + '</b><span>' + label + '</span></a>';
      };
      var audit = '/audit?agent=' + encodeURIComponent(name) + '&kind=decision&period=7';
      el.innerHTML = '<span class="ov-week-k">Last 7 days</span>' +
        cell(s.auto, 'ran on their own', '', '/inbox?agent=' + encodeURIComponent(name)) +
        cell(s.asked, 'asked a person', s.asked ? 'warn' : '', audit) +
        cell(s.blocked, 'blocked' + (s.guards ? ' (' + s.guards + ' by guards)' : ''), s.blocked ? 'bad' : '', audit) +
        (total ? '' : '<span class="hint">No actions yet this week.</span>');
    });
  }

  function fillOverviewCards(name) {
    fillAgentWeek(name);
    loadOverviewSchedules(name);
    loadRecentActivity(name);
    Promise.all([
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/notifier'),
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/pending'),
    ]).then(function (results) {
      if (currentName !== name) return;
      var n = results[0].ok ? results[0].body : null;
      showMessagingCount(n);
      var pending = (results[1].ok && results[1].body.pending) || [];
      showPendingCount(pending.length);
    });
  }`
