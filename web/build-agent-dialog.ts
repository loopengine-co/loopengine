// Unified Build Agent dialog (window.leBuildAgent.open(prefill)):
// Shared across every console page via web/console-shell.ts, and opened
// blank from the sidebar's "Build an agent" / "+" action, or pre-filled by
// a caller that passes a prefill.
//
// 2 steps:
//   1. Role & Trigger (name, auto-slug id, trigger, system prompt, model)
//   2. Apps & Custom Tools (workspace MCP apps + inline HTTP tool + inline TS code tool)
//
// Starts safely in Ask-me-first mode automatically (and forwards any prefilled
// exampleInputs from a Context Job without making users type test cases up front).
// Submits POST /agents/build and opens
// /agents/config?agent=<id>&tab=evaluate straight into the Evaluate bench.
// Inline script uses plain string concatenation and zero backslashes.

export const buildAgentDialogHtml: string = `<dialog class="ba-dialog" id="baDialog" aria-labelledby="baDlgTitle">
  <form id="baForm">
    <div class="ba-head">
      <h2 id="baDlgTitle">Build an agent</h2>
      <button type="button" id="baCancel">Cancel</button>
      <button type="button" id="baBack" hidden>Back</button>
      <button type="button" class="primary" id="baNext">Next: Tools &rarr;</button>
      <button type="submit" class="primary" id="baCreate" hidden>Build &amp; Evaluate &rarr;</button>
    </div>
    <ol class="ba-steps" id="baSteps" aria-label="Build steps">
      <li class="ba-step is-active" data-ba-step="1"><span class="ba-step-n">1</span><span>Role &amp; Trigger</span></li>
      <li class="ba-step" data-ba-step="2"><span class="ba-step-n">2</span><span>Apps &amp; Custom Tools</span></li>
    </ol>

    <div class="ba-body" data-ba-pane="1">
      <div class="ba-col">
        <div class="ba-field">
          <label for="baDisplay">Agent name</label>
          <input type="text" id="baDisplay" name="displayName" placeholder="e.g. Shipping Inquiry Drafter" required>
          <div class="ba-row"><span class="hint">ID:</span><input type="text" id="baId" name="name" placeholder="shipping-inquiry-drafter" pattern="[a-z0-9]+(-[a-z0-9]+)*" maxlength="40" required autocapitalize="off" spellcheck="false" style="height:30px;font-family:var(--font-mono);font-size:12px"></div>
        </div>
        <div class="ba-field">
          <label for="baInstructions">System prompt</label>
          <textarea id="baInstructions" name="instructions" placeholder="You are the shipping support agent for Acme. You answer customers who ask where their order is: look up the order and its carrier tracking, and reply in three clear sentences with the tracking link. Always ask me before sending anything to a customer."></textarea>
          <p class="hint" id="baInstrHint">Who this agent is: its role, what it handles, and the rules it follows. You can change it later on the agent&apos;s Setup tab.</p>
        </div>
      </div>
      <div class="ba-col">
        <div class="ba-field">
          <label for="baTriggerKind">How does it start?</label>
          <select id="baTriggerKind" name="triggerKind">
            <option value="on_request">On demand (Chat or manual run)</option>
            <option value="schedule">On a schedule (starts paused until evaluated)</option>
            <option value="event">Inbound event / Webhook</option>
          </select>
          <div id="baEveryWrap" hidden>
            <label for="baEvery" class="hint">Run every (e.g. 24h, 7d, 1h)</label>
            <input type="text" id="baEvery" name="triggerEvery" value="24h" placeholder="24h">
          </div>
        </div>
        <div class="ba-field">
          <label for="baProvider">Model provider</label>
          <select id="baProvider" name="provider">
            <option value="openai" selected>openai</option>
            <option value="anthropic">anthropic</option>
            <option value="gemini">gemini</option>
            <option value="deepseek">deepseek</option>
            <option value="kimi">kimi</option>
            <option value="glm">glm</option>
            <option value="xai">xai</option>
            <option value="meta">meta</option>
          </select>
        </div>
        <div class="ba-field" id="baModelWrap">
          <label>Model name <input type="text" name="modelName" value="" placeholder="model name"></label>
          <p class="hint">Uses your saved provider keys from Models.</p>
        </div>
      </div>
    </div>

    <div class="ba-body" data-ba-pane="2" hidden>
      <div class="ba-col">
        <div class="ba-field">
          <span class="ba-field-k">Connected Workspace Apps</span>
          <p class="hint">Tick any apps this agent should be able to read or act on. Need another app? <a href="/config?section=apps">Connect apps &rarr;</a></p>
          <div class="ba-app-pick" id="baAppsList"><p class="hint">Loading connected apps&hellip;</p></div>
        </div>
        <div class="ba-field" id="baWsToolsWrap" hidden>
          <span class="ba-field-k">Shared Workspace Custom Tools</span>
          <p class="hint">Shared HTTP &amp; TypeScript tools. Tick any to attach to this agent.</p>
          <div class="ba-app-pick" id="baWsToolsList"></div>
        </div>
      </div>
      <div class="ba-col">
        <div class="ba-field">
          <span class="ba-field-k">Custom Tools (Optional)</span>
          <p class="hint">Define your own HTTP API tool or write a manual TypeScript tool right here &mdash; governed by the same approval rules as third-party apps.</p>
          <div class="ba-row">
            <button type="button" id="baToggleHttp">+ HTTP API tool</button>
            <button type="button" id="baToggleCode">+ TypeScript code tool</button>
          </div>
        </div>
        <div class="ba-field" id="baHttpBox" hidden>
          <span class="ba-field-k">Custom HTTP Tool</span>
          <input type="text" id="baHttpName" placeholder="tool_name (snake_case, e.g. lookup_order)">
          <div class="ba-row">
            <select id="baHttpMethod" style="flex:0 0 96px"><option value="GET">GET</option><option value="POST">POST</option><option value="PUT">PUT</option><option value="DELETE">DELETE</option></select>
            <input type="url" id="baHttpUrl" placeholder="https://api.example.com/orders/{orderId}">
          </div>
          <input type="text" id="baHttpDesc" placeholder="What this tool returns or does">
        </div>
        <div class="ba-field" id="baCodeBox" hidden>
          <span class="ba-field-k">Manual TypeScript Tool (<code>agents/&lt;id&gt;/tools/&lt;name&gt;.ts</code>)</span>
          <input type="text" id="baCodeName" placeholder="tool_name (snake_case, e.g. check_inventory)">
          <textarea id="baCodeSrc" class="mono" spellcheck="false"></textarea>
          <p class="hint">Exports a standard <code>ToolDefinition</code> with <code>input_schema</code> and <code>execute(input, ctx)</code>.</p>
        </div>
      </div>
    </div>

    <div class="ba-foot">
      <p class="error" id="baError" hidden></p>
      <span class="hint">Starts in Ask-me-first mode &mdash; external writes pause for approval.</span>
      <span class="ba-spacer"></span>
      <span class="hint" id="baStepHint">Step 1 of 2</span>
    </div>
  </form>
</dialog>`

export const buildAgentDialogBody: string = `(function () {
  var dlg = document.getElementById('baDialog');
  if (!dlg) return;
  var form = document.getElementById('baForm');
  var titleEl = document.getElementById('baDlgTitle');
  var displayInput = document.getElementById('baDisplay');
  var idInput = document.getElementById('baId');
  var instrInput = document.getElementById('baInstructions');
  var instrHint = document.getElementById('baInstrHint');
  var triggerKind = document.getElementById('baTriggerKind');
  var everyWrap = document.getElementById('baEveryWrap');
  var everyInput = document.getElementById('baEvery');
  var providerSelect = document.getElementById('baProvider');
  var modelWrap = document.getElementById('baModelWrap');
  var appsList = document.getElementById('baAppsList');
  var wsToolsWrap = document.getElementById('baWsToolsWrap');
  var wsToolsList = document.getElementById('baWsToolsList');
  var httpBox = document.getElementById('baHttpBox');
  var codeBox = document.getElementById('baCodeBox');
  var codeName = document.getElementById('baCodeName');
  var codeSrc = document.getElementById('baCodeSrc');
  var errEl = document.getElementById('baError');
  var stepHint = document.getElementById('baStepHint');
  var backBtn = document.getElementById('baBack');
  var nextBtn = document.getElementById('baNext');
  var createBtn = document.getElementById('baCreate');
  var cancelBtn = document.getElementById('baCancel');

  var step = 1;
  var idTouched = false;
  var instrTouched = false;
  var autoRolePrefix = '';
  var prefillSummary = '';
  // Built from a job on the Context page: its id, and the apps it uses.
  var prefillJobId = '';
  var prefillApps = [];
  var prefillAppTools = {};
  var prefillExamples = [];
  var providerKeys = null;
  var appsLoadSeq = 0;
  var appsLoaded = false;
  var renderedAppNames = {};

  var SLUG_STOP = { and: 1, or: 1, to: 1, for: 1, of: 1, the: 1, a: 1, an: 1, in: 1, on: 1, with: 1, from: 1, by: 1, into: 1, about: 1 };
  function slugOf(s) {
    var words = String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
    if (!words.length) return '';
    var full = words.join('-');
    if (full.length <= 28) return full;
    var filtered = words.filter(function (w) { return !SLUG_STOP[w]; });
    var pick = filtered.length ? filtered : words;
    var out = '';
    for (var i = 0; i < pick.length; i++) {
      var next = out ? (out + '-' + pick[i]) : pick[i];
      if (next.length <= 28) out = next;
      else break;
    }
    return out || pick[0].slice(0, 28);
  }
  function toCamel(s) {
    return String(s || '').replace(/_([a-z0-9])/g, function (_, c) { return c.toUpperCase(); });
  }
  function defaultTsCode(name) {
    var safe = String(name || 'custom_tool').replace(/[^a-z0-9_]/g, '') || 'custom_tool';
    var exp = toCamel(safe);
    return "import type { ToolDefinition } from 'loopengine'" + String.fromCharCode(10, 10) +
      "export const " + exp + ": ToolDefinition = {" + String.fromCharCode(10) +
      "  name: '" + safe + "'," + String.fromCharCode(10) +
      "  description: 'Custom TypeScript tool'," + String.fromCharCode(10) +
      "  input_schema: {" + String.fromCharCode(10) +
      "    type: 'object'," + String.fromCharCode(10) +
      "    properties: { query: { type: 'string', description: 'Input' } }," + String.fromCharCode(10) +
      "    required: ['query']," + String.fromCharCode(10) +
      "  }," + String.fromCharCode(10) +
      "  safe: true," + String.fromCharCode(10) +
      "  execute: async (input) => {" + String.fromCharCode(10) +
      "    return { ok: true, query: String(input.query || '') }" + String.fromCharCode(10) +
      "  }," + String.fromCharCode(10) +
      "}" + String.fromCharCode(10);
  }

  function showErr(msg) {
    errEl.textContent = msg || '';
    errEl.hidden = !msg;
  }

  function goStep(n) {
    step = Math.max(1, Math.min(2, n));
    showErr('');
    var panes = dlg.querySelectorAll('[data-ba-pane]');
    for (var i = 0; i < panes.length; i++) panes[i].hidden = Number(panes[i].getAttribute('data-ba-pane')) !== step;
    var items = dlg.querySelectorAll('[data-ba-step]');
    for (var j = 0; j < items.length; j++) {
      var sn = Number(items[j].getAttribute('data-ba-step'));
      items[j].classList.toggle('is-active', sn === step);
      items[j].classList.toggle('is-done', sn < step);
    }
    backBtn.hidden = step === 1;
    nextBtn.hidden = step === 2;
    createBtn.hidden = step !== 2;
    nextBtn.innerHTML = 'Next: Tools &rarr;';
    stepHint.textContent = 'Step ' + step + ' of 2';
  }

  displayInput.addEventListener('input', function () {
    if (!idTouched) idInput.value = slugOf(displayInput.value);
    if (!instrTouched && autoRolePrefix && instrInput.value.indexOf(autoRolePrefix) === 0) {
      var clean = displayInput.value.trim();
      var nextPrefix = clean ? ('You are the ' + clean + ' agent.') : 'You are a focused operations agent.';
      instrInput.value = nextPrefix + instrInput.value.slice(autoRolePrefix.length);
      autoRolePrefix = nextPrefix;
    }
  });
  idInput.addEventListener('input', function () { idTouched = Boolean(idInput.value.trim()); });
  instrInput.addEventListener('input', function () { instrTouched = true; });
  triggerKind.addEventListener('change', function () { everyWrap.hidden = triggerKind.value !== 'schedule'; });

  document.getElementById('baToggleHttp').addEventListener('click', function () {
    httpBox.hidden = !httpBox.hidden;
    if (!httpBox.hidden) document.getElementById('baHttpName').focus();
  });
  document.getElementById('baToggleCode').addEventListener('click', function () {
    codeBox.hidden = !codeBox.hidden;
    if (!codeBox.hidden) {
      if (!codeName.value.trim()) codeName.value = 'custom_lookup';
      if (!codeSrc.value.trim()) codeSrc.value = defaultTsCode(codeName.value.trim());
      codeName.focus();
    }
  });
  codeName.addEventListener('change', function () {
    var nm = codeName.value.trim();
    if (nm && !codeSrc.dataset.edited) codeSrc.value = defaultTsCode(nm);
  });
  codeSrc.addEventListener('input', function () { codeSrc.dataset.edited = '1'; });

  var stepNodes = dlg.querySelectorAll('[data-ba-step]');
  for (var si = 0; si < stepNodes.length; si++) {
    stepNodes[si].addEventListener('click', function () {
      var target = Number(this.getAttribute('data-ba-step'));
      if (target <= step || (displayInput.value.trim() && idInput.value.trim())) goStep(target);
    });
  }
  backBtn.addEventListener('click', function () { goStep(step - 1); });
  nextBtn.addEventListener('click', function () {
    if (step === 1) {
      if (!displayInput.value.trim()) { showErr('Give your agent a name first.'); displayInput.focus(); return; }
      if (!idInput.value.trim()) idInput.value = slugOf(displayInput.value) || 'custom-agent';
    }
    goStep(step + 1);
  });
  cancelBtn.addEventListener('click', function () { dlg.close(); });
  dlg.addEventListener('click', function (ev) { if (ev.target === dlg) dlg.close(); });

  function currentSpace() {
    return (window.leShell && window.leShell.space) ? window.leShell.space() : 'default';
  }
  function tickPrefillApps() {
    Array.prototype.forEach.call(form.querySelectorAll('input[name="apps"]'), function (el) {
      if (prefillApps.indexOf(el.value) >= 0) el.checked = true;
    });
  }
  // Always fetch fresh apps & workspace tools for the active space on open so
  // Space app changes on /context take effect immediately.
  function loadApps() {
    var sp = currentSpace();
    var seq = ++appsLoadSeq;
    appsLoaded = false;
    renderedAppNames = {};
    var url = '/agents/build/options?space=' + encodeURIComponent(sp) + (prefillJobId ? '&jobId=' + encodeURIComponent(prefillJobId) : '');
    fetch(url, { headers: { accept: 'application/json' }, cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('load failed'); return r.json(); })
      .then(function (data) {
        if (seq !== appsLoadSeq) return;
        appsLoaded = true;
        var apps = (data && data.connectedApps) || [];
        var wsTools = (data && data.workspaceTools) || [];
        var codeToggle = document.getElementById('baToggleCode');
        if (data && data.codeToolsEnabled === false && codeToggle) codeToggle.hidden = true;
        if (wsToolsWrap && wsToolsList) {
          wsToolsWrap.hidden = !wsTools.length;
          wsToolsList.innerHTML = wsTools.map(function (t) {
            return '<label class="ba-app-item"><input type="checkbox" name="workspaceTools" value="' + window.leShell.esc(t.name) + '"><span><strong><code>' + window.leShell.esc(t.name) + '</code></strong> <span class="hint">(' + (t.kind === 'code' ? 'TypeScript' : 'HTTP') + ') ' + window.leShell.esc(t.description || '') + '</span></span></label>';
          }).join('');
        }
        if (!apps.length) {
          appsList.innerHTML = '<p class="hint">No workspace apps connected yet. You can add a custom HTTP/TypeScript tool on the right, or <a href="/config?section=apps">connect an app</a> anytime.</p>';
          return;
        }
        apps.forEach(function (a) { renderedAppNames[a.appName] = true; });
        appsList.innerHTML = apps.map(function (a) {
          var picked = Array.isArray(prefillAppTools[a.appName]) ? prefillAppTools[a.appName] : [];
          var roCount = Array.isArray(a.tools) ? a.tools.filter(function (t) { return t && t.decision === 'allow'; }).length : 0;
          var totalCount = Array.isArray(a.tools) ? a.tools.length : 0;
          var toolNote = picked.length
            ? '<br><span class="hint">Only ' + picked.length + (picked.length === 1 ? ' tool' : ' tools') + ': ' + window.leShell.esc(picked.join(', ')) + '</span>'
            : (roCount ? '<br><span class="hint">Default: ' + roCount + ' read-only ' + (roCount === 1 ? 'tool' : 'tools') + '</span>' : (totalCount ? '<br><span class="hint">Default: ' + totalCount + (totalCount === 1 ? ' tool' : ' tools') + '</span>' : ''));
          return '<label class="ba-app-item"><input type="checkbox" name="apps" value="' + window.leShell.esc(a.appName) + '"><span><strong>' + window.leShell.esc(a.title) + '</strong>' + (a.category ? ' <span class="hint">(' + window.leShell.esc(a.category) + ')</span>' : '') + toolNote + '</span></label>';
        }).join('');
        tickPrefillApps();
      })
      .catch(function () {
        if (seq !== appsLoadSeq) return;
        appsLoaded = false;
        renderedAppNames = {};
        appsList.innerHTML = '<p class="hint">Could not load connected apps.</p>';
      });
  }

  function applyKeys() {
    if (!providerKeys || !window.leShell) return;
    var any = window.leShell.applyProviderKeys(form, providerKeys);
    providerSelect.disabled = !any;
    modelWrap.style.display = any ? '' : 'none';
  }

  function open(prefill) {
    prefill = prefill || {};
    form.reset();
    delete codeSrc.dataset.edited;
    httpBox.hidden = true;
    codeBox.hidden = true;
    prefillSummary = prefill.summary || '';
    prefillJobId = prefill.jobId || '';
    prefillApps = Array.isArray(prefill.apps) ? prefill.apps.slice() : [];
    prefillAppTools = (prefill.appTools && typeof prefill.appTools === 'object') ? prefill.appTools : {};
    Object.keys(prefillAppTools).forEach(function (an) {
      if (prefillApps.indexOf(an) < 0) prefillApps.push(an);
    });
    appsLoaded = false;
    renderedAppNames = {};
    prefillExamples = Array.isArray(prefill.exampleInputs) ? prefill.exampleInputs.map(function (s) { return String(s || '').trim(); }).filter(Boolean) : [];
    idTouched = Boolean(prefill.name);
    instrTouched = false;
    titleEl.textContent = 'Build an agent' + (window.leShell && window.leShell.spaceName ? ' in ' + window.leShell.spaceName() : '');
    displayInput.value = prefill.displayName || prefill.title || '';
    idInput.value = prefill.name || slugOf(displayInput.value);
    instrInput.value = prefill.instructions || prefill.systemPrompt || '';
    autoRolePrefix = instrInput.value.indexOf('You are a focused operations agent.') === 0 ? 'You are a focused operations agent.' : '';
    if (instrHint) {
      instrHint.textContent = prefillJobId
        ? 'Short role description for this agent. The job' + String.fromCharCode(8217) + 's title becomes the Skill description and its result, usual steps, rules, and hand-offs become the Skill body.'
        : 'Who this agent is, what it handles, and the rules it follows. You can refine it anytime on Setup or Evaluate.';
    }
    var tk = prefill.trigger && prefill.trigger.kind ? prefill.trigger.kind : 'on_request';
    triggerKind.value = tk;
    everyWrap.hidden = tk !== 'schedule';
    everyInput.value = (prefill.trigger && prefill.trigger.every) || '24h';
    goStep(1);
    if (!dlg.open) dlg.showModal();
    displayInput.focus();
    loadApps();
    if (window.leShell) {
      window.leShell.loadProviderKeys().then(function (keys) {
        providerKeys = keys;
        applyKeys();
        if (!providerSelect.disabled) window.leShell.wireModelPicker(form);
        // The job's model, when its provider can be used.
        var want = prefill.model;
        if (want && want.provider && keys && keys[want.provider]) {
          providerSelect.value = want.provider;
          form.querySelector('input[name="modelName"]').setAttribute('data-le-wanted', want.model || '');
          providerSelect.dispatchEvent(new Event('change'));
        }
      });
    }
  }

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    // Enter in a field on step 1 goes on to the apps; only step 2 builds.
    if (step === 1) { nextBtn.click(); return; }
    showErr('');
    var httpName = document.getElementById('baHttpName').value.trim();
    var httpUrl = document.getElementById('baHttpUrl').value.trim();
    if (!httpBox.hidden && Boolean(httpName) !== Boolean(httpUrl)) { showErr('Give the HTTP tool both a name and a URL, or clear them.'); return; }
    var nameVal = idInput.value.trim() || slugOf(displayInput.value);
    if (!nameVal) { goStep(1); showErr('Give your agent an ID.'); return; }
    createBtn.disabled = true;
    createBtn.textContent = 'Building' + String.fromCharCode(8230);

    var apps;
    if (!appsLoaded) {
      apps = prefillApps.slice();
    } else {
      apps = Array.prototype.map.call(form.querySelectorAll('input[name="apps"]:checked'), function (el) { return el.value; });
      prefillApps.forEach(function (an) {
        if (!renderedAppNames[an] && apps.indexOf(an) < 0) apps.push(an);
      });
    }
    var selectedAppTools = {};
    apps.forEach(function (an) {
      if (Array.isArray(prefillAppTools[an]) && prefillAppTools[an].length) selectedAppTools[an] = prefillAppTools[an];
    });
    var workspaceTools = Array.prototype.map.call(form.querySelectorAll('input[name="workspaceTools"]:checked'), function (el) { return el.value; });
    var body = {
      space: (window.leShell && window.leShell.space) ? window.leShell.space() : 'default',
      name: nameVal,
      displayName: displayInput.value.trim() || nameVal,
      summary: prefillSummary || undefined,
      systemPrompt: instrInput.value.trim() || undefined,
      instructions: instrInput.value.trim() || undefined,
      trigger: { kind: triggerKind.value, every: triggerKind.value === 'schedule' ? everyInput.value.trim() : undefined },
      apps: apps,
      appTools: Object.keys(selectedAppTools).length ? selectedAppTools : undefined,
      workspaceTools: workspaceTools,
      exampleInputs: prefillExamples,
      jobId: prefillJobId || undefined,
    };
    if (!providerSelect.disabled && providerSelect.value) {
      var mn = form.querySelector('input[name="modelName"]');
      body.model = { provider: providerSelect.value, model: mn && mn.value.trim() ? mn.value.trim() : undefined };
    }
    if (!httpBox.hidden && httpName && httpUrl) {
      body.httpTool = {
        name: httpName,
        method: document.getElementById('baHttpMethod').value,
        url: httpUrl,
        description: document.getElementById('baHttpDesc').value.trim() || 'Custom HTTP tool',
      };
    }
    if (!codeBox.hidden && codeName.value.trim() && codeSrc.value.trim()) {
      body.codeTool = { name: codeName.value.trim(), code: codeSrc.value };
    }

    var endpoint = '/agents/build';
    fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not build agent');
        dlg.close();
        location.href = (res.body && res.body.evaluateUrl) || ('/agents/config?agent=' + encodeURIComponent(nameVal) + '&tab=evaluate');
      })
      .catch(function (err) {
        showErr(err.message || 'Could not build agent');
        createBtn.disabled = false;
        createBtn.innerHTML = 'Build &amp; Evaluate &rarr;';
      });
  });

  // Intercept any [data-le-build-agent] click anywhere in the console!
  document.addEventListener('click', function (ev) {
    var btn = ev.target.closest && ev.target.closest('[data-le-build-agent]');
    if (!btn || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    ev.preventDefault();
    var appEl = document.querySelector('.le-app');
    if (appEl) appEl.classList.remove('nav-open');
    open();
  });

  window.leBuildAgent = { open: open };
})();`
