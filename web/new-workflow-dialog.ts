// The New workflow dialog, shared by the Workflows page and an agent's
// Workflows tab (window.leNewWorkflow.open({ agent, description, goal,
// goalJob, goalStep, go })): an example or a goal's suggestion opens it
// filled in, a goal's at once (go), and a workflow built for a goal is
// linked to it. The agent and the
// workflow in words; Build plans it (POST /workflows/plan), stops only for
// what's missing (an app or key, each with where to add it, then Check
// again) or a workflow that isn't the agent's kind of work, creates it
// (POST /workflows/create) and shows what's
// left to set up. When it's made, it fires le-workflow-built on document
// (detail: what /workflows/create answered) for the page to show it. Like
// the console pages, its script avoids backslashes and template
// placeholders, since it lives inside a template literal.

export const newWorkflowDialogCss: string = `
  /* New workflow, in a dialog like New agent and Create schedule. */
  .wo-dialog { width: min(920px, calc(100vw - 32px)); max-height: calc(100vh - 48px); padding: 0; border: 1px solid var(--line); border-radius: 18px; background: var(--bg); color: var(--ink); box-shadow: 0 24px 60px rgba(0, 0, 0, .22); overflow: hidden; }
  .wo-dialog::backdrop { background: rgba(20, 24, 25, .35); backdrop-filter: blur(3px); }
  .wo-dialog form { display: grid; grid-template-rows: auto auto minmax(0, 1fr) auto; max-height: calc(100vh - 50px); margin: 0; }
  .wo-dlg-head { display: flex; align-items: center; gap: 8px; padding: 16px 22px; border-bottom: 1px solid var(--line); }
  .wo-dlg-head h2 { margin: 0 auto 0 0; font-size: 18px; font-weight: 500; }
  .wo-dlg-head button { height: 34px; padding: 0 14px; border-radius: 9px; font-size: 13px; }
  .wo-steps { list-style: none; margin: 0; padding: 10px 22px; display: flex; flex-wrap: wrap; gap: 8px 18px; border-bottom: 1px solid var(--line); background: var(--surface); font-size: 12.5px; color: var(--ink-faint); }
  .wo-step { display: inline-flex; align-items: center; gap: 7px; }
  .wo-step-n { width: 20px; height: 20px; border-radius: 50%; border: 1px solid var(--line); background: var(--bg); color: var(--ink-faint); font-size: 11px; font-weight: 600; display: inline-grid; place-items: center; }
  .wo-step.is-active { color: var(--ink); font-weight: 600; }
  .wo-step.is-active .wo-step-n { border-color: var(--primary); background: var(--primary); color: var(--on-primary); }
  .wo-step.is-done { color: var(--ink-muted); }
  .wo-step.is-done .wo-step-n { border-color: transparent; background: var(--good-soft); color: var(--good); }
  .wo-beat { display: grid; gap: 14px; }
  .wo-beat[hidden] { display: none; }
  .wo-nudge { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 10px 14px; border-radius: 10px; background: var(--warn-soft); color: var(--warn); font-size: 13px; }
  .wo-nudge[hidden] { display: none; }
  .wo-dlg-body { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); overflow: auto; }
  .wo-dlg-col { display: grid; align-content: start; }
  .wo-dlg-col + .wo-dlg-col { border-left: 1px solid var(--line); background: var(--surface); }
  .wo-field { display: grid; gap: 9px; padding: 16px 22px; border-bottom: 1px solid var(--line); }
  .wo-field > label, .wo-field-k { font-size: 14px; font-weight: 500; }
  .wo-field .hint { margin: 0; line-height: 1.45; }
  .wo-field .hint a { color: var(--accent-ink); }
  .wo-field select { height: 38px; border-radius: 9px; font-size: 13.5px; width: 100%; }
  .wo-field textarea { min-height: 150px; border-radius: 9px; font-size: 14px; width: 100%; box-sizing: border-box; }
  .wo-dlg-status { padding: 22px 24px; display: grid; gap: 14px; overflow: auto; font-size: 14px; line-height: 1.5; }
  .wo-dlg-status[hidden], .wo-dlg-body[hidden] { display: none; }
  .wo-dlg-status h3 { margin: 0; font-size: 22px; font-weight: 400; letter-spacing: -0.02em; }
  .wo-dlg-status p { margin: 0; }
  .wo-progress { display: flex; align-items: center; gap: 10px; color: var(--ink-muted); }
  .wo-spinner { width: 14px; height: 14px; border: 2px solid var(--line); border-top-color: var(--accent); border-radius: 50%; animation: wo-spin .8s linear infinite; flex: none; }
  @keyframes wo-spin { to { transform: rotate(360deg); } }
  .wo-list { list-style: none; margin: 0; padding: 0; border: 1px solid var(--line); }
  .wo-list li { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; padding: 10px 14px; font-size: 13.5px; }
  .wo-list li + li { border-top: 1px solid var(--line); }
  .wo-list a { color: var(--accent-ink); font-weight: 600; }
  .wo-tag { font-size: 11.5px; font-weight: 600; padding: 1px 8px; border-radius: 6px; }
  .wo-tag.bad { background: var(--bad-soft); color: var(--bad); }
  .wo-tag.warn { background: var(--warn-soft); color: var(--warn); }
  .wo-tag.good { background: var(--good-soft); color: var(--good); }
  .wo-k { font-size: 12.5px; color: var(--ink-muted); }
  .wo-row-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .wo-row-actions .le-btn-dark, .wo-row-actions .wo-plain { height: 34px; padding: 0 14px; border-radius: 9px; font-size: 13px; font-weight: 600; text-decoration: none; display: inline-flex; align-items: center; }
  .wo-plain { border: 1px solid var(--line); background: var(--bg); color: var(--ink); cursor: pointer; }
  .wo-plain:hover { background: var(--surface); }
  .wo-hook { display: flex; gap: 8px; }
  .wo-hook input { flex: 1; min-width: 0; height: 34px; border-radius: 9px; font-family: var(--font-mono); font-size: 12px; }
  /* Step 3, in place: a card per app to connect, and the keys it needs. */
  .wo-ccs { display: grid; gap: 10px; }
  .wo-cc { display: grid; gap: 10px; padding: 14px 16px; border-radius: 12px; background: var(--fill, var(--surface)); }
  .wo-cc-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
  .wo-cc-head strong { font-size: 15px; }
  .wo-cc-body { display: grid; gap: 8px; }
  .wo-cc-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .wo-cc input[type="password"], .wo-cc input[type="text"] { flex: 1; min-width: 220px; height: 36px; border-radius: 9px; font-size: 13.5px; }
  .wo-cc .le-btn-dark, .wo-cc .wo-plain { height: 36px; padding: 0 14px; border-radius: 9px; font-size: 13px; font-weight: 600; }
  .wo-link { border: 0; background: none; padding: 0; color: var(--accent-ink); font-size: 12.5px; font-weight: 600; cursor: pointer; }
  .wo-cc .error { margin: 0; font-size: 13px; }
  .wo-cc.is-done { background: var(--good-soft); }
  .wo-key-k { font-family: var(--font-mono); font-size: 12px; min-width: 200px; }
  /* Step 5: run it once here, its approvals in place, then turn it on. */
  .wo-try-out { display: grid; gap: 10px; }
  .wo-try-out:empty { display: none; }
  .wo-try-res { margin: 0; max-height: 220px; overflow: auto; padding: 10px 12px; border-radius: 9px; background: var(--bg); font-family: inherit; font-size: 13px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  .wo-ask { display: grid; gap: 8px; padding: 12px 14px; border-radius: 10px; background: var(--bg); border: 1px solid var(--warn); }
  .wo-ask code { font-size: 12.5px; }
  .wo-ask pre { margin: 0; max-height: 160px; overflow: auto; font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--ink-muted); }
  /* Step 1 (a model key) and Step 4 (permissions, your specifics). */
  .wo-keycard { display: grid; gap: 8px; padding: 14px 16px; border-radius: 12px; background: var(--warn-soft); }
  .wo-keycard[hidden] { display: none; }
  .wo-keycard .wo-cc-row select { height: 36px; border-radius: 9px; font-size: 13.5px; width: auto; }
  .wo-perm { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 8px 0; border-top: 1px solid var(--line); }
  .wo-perm:first-child { border-top: 0; }
  .wo-perm code { font-size: 12.5px; }
  .wo-perm .wo-k { flex-basis: 100%; }
  .wo-pills { display: inline-flex; margin-left: auto; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
  .wo-pills button { height: 28px; padding: 0 10px; border: 0; border-radius: 0; background: var(--bg); color: var(--ink-muted); font-size: 12px; font-weight: 600; cursor: pointer; }
  .wo-pills button + button { border-left: 1px solid var(--line); }
  .wo-pills button[aria-pressed="true"][data-d="allow"] { background: var(--good-soft); color: var(--good); }
  .wo-pills button[aria-pressed="true"][data-d="ask"] { background: var(--warn-soft); color: var(--warn); }
  .wo-pills button[aria-pressed="true"][data-d="deny"] { background: var(--bad-soft); color: var(--bad); }
  .wo-cc details summary { cursor: pointer; font-size: 12.5px; color: var(--ink-muted); }
  .wo-cc textarea[data-spec] { width: 100%; min-height: 180px; box-sizing: border-box; border-radius: 9px; font-size: 13px; line-height: 1.5; font-family: var(--font-mono); }
  .wo-dlg-foot { padding: 12px 22px; border-top: 1px solid var(--line); font-size: 13px; color: var(--ink-muted); min-height: 46px; display: flex; align-items: center; }
  .wo-dlg-foot:has(#woFoot:empty) { display: none; }
  @media (max-width: 860px) { .wo-dlg-body { grid-template-columns: minmax(0, 1fr); } .wo-dlg-col + .wo-dlg-col { border-left: 0; border-top: 1px solid var(--line); } }
`

export const newWorkflowDialogHtml: string = `<dialog class="wo-dialog" id="woDialog" aria-labelledby="woDlgTitle">
  <form id="woForm">
    <div class="wo-dlg-head"><h2 id="woDlgTitle">New workflow</h2><button type="button" id="woCancel">Cancel</button><button type="submit" class="primary" id="woBuild">Build</button></div>
    <ol class="wo-steps" id="woSteps" aria-label="Setup steps">
      <li class="wo-step is-active" data-step="1"><span class="wo-step-n">1</span><span>Describe</span></li>
      <li class="wo-step" data-step="2"><span class="wo-step-n">2</span><span>Connect</span></li>
      <li class="wo-step" data-step="3"><span class="wo-step-n">3</span><span>Configure</span></li>
      <li class="wo-step" data-step="4"><span class="wo-step-n">4</span><span>Test &amp; turn on</span></li>
    </ol>
    <div class="wo-dlg-status" id="woStatus" hidden></div>
    <div class="wo-dlg-body" id="woFormBody">
      <div class="wo-dlg-col">
        <div class="wo-field wo-keycard" id="woKey" hidden><span class="wo-field-k">First, a model</span><p class="hint" id="woKeyWhy">LoopEngine needs an AI model to plan and run your workflows. Paste a key from one of these; it's kept in your workspace's settings.</p>
          <div class="wo-cc-row"><select id="woKeyProvider"><option value="openai">OpenAI</option><option value="anthropic">Anthropic</option><option value="gemini">Google Gemini</option><option value="deepseek">DeepSeek</option><option value="xai">xAI</option><option value="kimi">Kimi</option><option value="glm">GLM</option><option value="meta">Meta</option></select><input type="password" id="woKeyValue" autocomplete="off" placeholder="API key" aria-label="API key"><button type="button" class="le-btn-dark" id="woKeySave">Save</button></div>
          <p class="hint" id="woKeyMsg"></p></div>
        <div class="wo-field"><label for="woAgent">Agent</label><select id="woAgent"><option value="">Loading&hellip;</option></select><p class="hint">The agent that runs it, with its tools and permissions.</p></div>
        <div class="wo-field"><label for="woText">Your workflow</label><textarea id="woText" placeholder="Every Monday, find blog ideas on the web, ask me on Slack to pick one, draft it, and let me review it before it goes up."></textarea><p class="hint">What starts it, the steps in order, and where you want to choose or approve.</p></div>
      </div>
      <div class="wo-dlg-col">
        <div class="wo-field"><span class="wo-field-k">What happens next</span><p class="hint">LoopEngine builds it on the agent: each step matched to a tool, where it asks you, and its permissions. You'll connect any missing apps, review permissions, and run one safe test right here.</p></div>
        <div class="wo-field"><span class="wo-field-k">Only know the outcome, not the steps?</span><p class="hint"><button type="button" class="wo-link" id="woToGoals">Let LoopEngine suggest workflows from your goal &rarr;</button></p></div>
        <div class="wo-field"><span class="wo-field-k">Rather start from something ready-made?</span><p class="hint"><a href="/workflows?view=examples">Choose a workflow example</a>, or <a href="/interview">find your first agent</a>.</p></div>
      </div>
    </div>
    <div class="wo-dlg-foot"><span id="woFoot"></span></div>
  </form>
</dialog>
`

export const newWorkflowDialogScript: string = `<script>
(function () {
  var ELLIPSIS = String.fromCharCode(8230);
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var dlg = document.getElementById('woDialog');
  var form = document.getElementById('woForm');
  var foot = document.getElementById('woFoot');
  var agentSelect = document.getElementById('woAgent');
  var built = null;
  var wantAgent = '';
  // A goal's suggestion being built: linked to it once it's made.
  var forGoal = null;
  var startNow = false;
  // Step 1: the model. Without one, a key is asked for right here, before
  // anything else (none needed once a provider's key is saved).
  var NEW_AGENT = '__new';
  // The person picked a provider in the key card: it isn't reset under them.
  var keyTouched = false;
  var savedProvider = '';
  var models = { providers: [], agents: [] };
  function keyedProvider() {
    var pref = ['openai', 'anthropic', 'gemini', 'deepseek', 'xai', 'kimi', 'glm', 'meta'];
    var on = (models.providers || []).filter(function (p) { return p.configured; }).map(function (p) { return p.provider; });
    if (savedProvider && on.indexOf(savedProvider) !== -1) return savedProvider;
    return pref.filter(function (p) { return on.indexOf(p) !== -1; })[0] || on[0] || '';
  }
  function providerOf(agent) {
    var a = (models.agents || []).filter(function (x) { return x.agent === agent; })[0];
    return a ? a.provider : '';
  }
  function loadModels() {
    return fetch('/config/models', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (m) {
      models = m || models;
      var card = document.getElementById('woKey');
      // The planner uses an agent's model: with agents, theirs needs its
      // key; with none, any provider's key will do (the new agent uses it).
      var hasAgents = agentSelect.value !== NEW_AGENT && (built.agents || []).length > 0;
      var need = hasAgents ? !built.ready : !keyedProvider();
      card.hidden = !need;
      if (need) {
        var chosen = agentSelect.value && agentSelect.value !== NEW_AGENT ? agentSelect.value : ((built.agents[0] && (built.agents[0].name || built.agents[0])) || '');
        var p = hasAgents ? providerOf(chosen) : '';
        if (p && !keyTouched) document.getElementById('woKeyProvider').value = p;
        document.getElementById('woKeyWhy').textContent = hasAgents && p
          ? 'Your agents use ' + p + ', which has no key yet. Paste one to plan and run workflows; it' + String.fromCharCode(8217) + 's kept in your workspace' + String.fromCharCode(8217) + 's settings.'
          : 'LoopEngine needs an AI model to plan and run your workflows. Paste a key from one of these; it' + String.fromCharCode(8217) + 's kept in your workspace' + String.fromCharCode(8217) + 's settings.';
        if (m && m.canSave === false) document.getElementById('woKeyMsg').innerHTML = '<span class="error">Only your workspace admin can add a model key. Ask them to add one under Models.</span>';
      }
      foot.textContent = '';
    }).catch(function () {});
  }
  document.getElementById('woKeyProvider').addEventListener('change', function () { keyTouched = true; });
  agentSelect.addEventListener('change', function () { if (built) loadModels(); });
  document.getElementById('woKeySave').addEventListener('click', function () {
    var provider = document.getElementById('woKeyProvider').value;
    var input = document.getElementById('woKeyValue');
    var msg = document.getElementById('woKeyMsg');
    if (!input.value.trim()) { msg.innerHTML = '<span class="error">Paste the key first.</span>'; input.focus(); return; }
    var btn = this;
    btn.disabled = true;
    msg.textContent = 'Saving' + ELLIPSIS;
    fetch('/config/models/' + encodeURIComponent(provider) + '/key', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: input.value.trim() }) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not save it.'); }); })
      .then(function () {
        input.value = '';
        msg.textContent = 'Saved.';
        btn.disabled = false;
        savedProvider = provider;
        // Ready now? Look again. A key for a provider none of the agents
        // uses doesn't let them plan: a new agent on it does, so that's
        // offered (and picked) instead of leaving the card stuck.
        return fetch('/workflows', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
          built.ready = d.ready;
          var used = (models.agents || []).map(function (a) { return a.provider; });
          var note = '';
          if (!d.ready && used.length && used.indexOf(provider) === -1) {
            agentSelect.value = NEW_AGENT;
            note = 'Saved. Your agents use ' + used.filter(function (x, i) { return used.indexOf(x) === i; }).join(', ') + ', so it' + String.fromCharCode(8217) + 's built on a new agent on ' + provider + ' instead.';
          }
          return loadModels().then(function () { if (note) foot.textContent = note; });
        });
      })
      .catch(function (err) { btn.disabled = false; msg.innerHTML = '<span class="error">' + esc(err.message) + '</span>'; });
  });
  // Step 2: an agent made for a workflow (none yet, or the job isn't the
  // chosen one's kind of work): named after the job, on a model with a key.
  function modelFor(provider) {
    if (!provider || provider === 'anthropic') return Promise.resolve('');
    return fetch('/config/models/' + encodeURIComponent(provider) + '/models', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
      var first = (d && d.models || [])[0];
      if (!first) throw new Error('Couldn' + String.fromCharCode(8217) + 't list ' + provider + String.fromCharCode(8217) + 's models' + (d && d.error ? ': ' + d.error : '') + '. Check its key under Models.');
      return first;
    });
  }
  function makeAgent(label, about, provider) {
    var taken = (built.agents || []).map(function (a) { return typeof a === 'string' ? a : a.name; });
    var stem = String(label || 'assistant').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'assistant';
    var name = stem;
    for (var i = 2; taken.indexOf(name) !== -1; i++) name = stem + '-' + i;
    var body = { name: name, systemPrompt: 'You do one job for your team: ' + label + '. ' + (about || '') + ' Ask before anything risky.' };
    // A model by name: only Anthropic has a default, every other provider
    // needs one named; the first its key lists (as the Models page offers).
    return modelFor(provider).then(function (model) {
      if (provider) body.model = model ? { provider: provider, model: model } : { provider: provider };
      return api('/agents', body);
    }).then(function (r) {
      if (!r.ok) throw new Error(r.body.error || 'Could not make the agent.');
      // Written but not loaded is an error too (POST /agents says so with a 200).
      if (r.body.registered === false) throw new Error('The agent was made but didn' + String.fromCharCode(8217) + 't load: ' + (r.body.error || 'unknown error'));
      built.ready = true;
      (built.agents = built.agents || []).push({ name: name });
      (models.agents = models.agents || []).push({ agent: name, provider: provider || 'anthropic' });
      if (!agentSelect.querySelector('option[value="' + CSS.escape(name) + '"]')) agentSelect.insertAdjacentHTML('beforeend', '<option value="' + esc(name) + '">' + esc(name) + '</option>');
      agentSelect.value = name;
      if (window.leShell && window.leShell.reloadAgents) window.leShell.reloadAgents();
      return name;
    });
  }
  var stepsEl = document.getElementById('woSteps');
  function setStep(n) {
    if (!stepsEl) return;
    stepsEl.querySelectorAll('.wo-step').forEach(function (el) {
      var idx = Number(el.getAttribute('data-step'));
      el.classList.toggle('is-active', idx === n);
      el.classList.toggle('is-done', idx < n);
      var num = el.querySelector('.wo-step-n');
      if (num) num.textContent = idx < n ? String.fromCharCode(10003) : String(idx);
    });
  }
  function goToGoals() {
    var said = document.getElementById('woText').value.trim();
    location.href = '/goals?new=1' + (said.length >= 5 ? '&go=1&text=' + encodeURIComponent(said) : '');
  }
  var toGoalsBtn = document.getElementById('woToGoals');
  if (toGoalsBtn) toGoalsBtn.addEventListener('click', goToGoals);
  function openNew(opts) {
    opts = opts || {};
    wantAgent = opts.agent || '';
    forGoal = opts.goal && opts.goalJob ? { goal: opts.goal, job: opts.goalJob, step: opts.goalStep || '' } : null;
    startNow = Boolean(opts.go);
    if (typeof opts.description === 'string') document.getElementById('woText').value = opts.description;
    foot.textContent = '';
    setStep(1);
    if (!dlg.open) dlg.showModal();
    document.getElementById('woText').focus();
    // Asked again each time it opens: an agent or a key added since (by
    // this dialog too) changes whether it can plan, and with what.
    keyTouched = false;
    savedProvider = '';
    fetch('/workflows', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
      built = d;
      var agents = (d.agents || []).map(function (a) { return typeof a === 'string' ? { name: a } : a; });
      agentSelect.innerHTML = (agents.length === 1 ? '' : '<option value="">Choose an agent</option>') + agents.map(function (a) {
        return '<option value="' + esc(a.name) + '">' + esc(a.displayName || a.name) + '</option>';
      }).join('');
      // No agent yet: one is made for the workflow (Step 2), never
      // "create an agent first".
      if (!agents.length) agentSelect.innerHTML = '<option value="' + NEW_AGENT + '">A new agent, made for it</option>';
      else agentSelect.insertAdjacentHTML('beforeend', '<option value="' + NEW_AGENT + '">A new agent, made for it</option>');
      if (wantAgent) agentSelect.value = wantAgent;
      return loadModels().then(function () {
        if (startNow && agents.length && d.ready) { startNow = false; form.requestSubmit(); }
      });
    }).catch(function (err) { foot.innerHTML = '<span class="error">' + esc(err.message) + '</span>'; });
  }
  document.getElementById('woCancel').addEventListener('click', function () { dlg.close(); });
  dlg.addEventListener('click', function (ev) { if (ev.target === dlg) dlg.close(); });
  // Build, here: plan it, stop only for what's missing (or if it isn't
  // this agent's kind of work), create it,
  // and show what's left to set up. The same steps as the build page,
  // without its review screen.
  var statusBox = document.getElementById('woStatus');
  var formBody = document.getElementById('woFormBody');
  var buildBtn = document.getElementById('woBuild');
  var cancelBtn = document.getElementById('woCancel');
  var KEPT = { allow: 'runs on its own', ask: 'asks you first', deny: 'never runs' };
  var WANTED = { allow: 'run on its own', ask: 'ask you first', deny: 'never run' };
  var building = null;
  function show(html) { formBody.hidden = true; statusBox.hidden = false; buildBtn.hidden = true; statusBox.innerHTML = html; statusBox.scrollTop = 0; foot.textContent = ''; }
  function backToForm(error) {
    building = null;
    connecting = null;
    setStep(1);
    statusBox.hidden = true; formBody.hidden = false; buildBtn.hidden = false; buildBtn.disabled = false; cancelBtn.textContent = 'Cancel';
    foot.innerHTML = error ? '<span class="error">' + esc(error) + '</span>' : '';
  }
  function progress(text) { show('<h3>Building it</h3><p class="wo-progress"><span class="wo-spinner" aria-hidden="true"></span><span>' + esc(text) + '</span></p><p class="wo-k">It looks at the agent and your apps and abilities first. Keep this open; closing it stops the build.</p>'); }
  function api(path, body) {
    return fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); });
  }
  function agentName(name) {
    var opt = agentSelect.querySelector('option[value="' + CSS.escape(name) + '"]');
    return opt ? opt.textContent : name;
  }
  function plan(job) {
    progress('Planning' + ELLIPSIS);
    api('/workflows/plan', { description: job.description, agent: job.agent }).then(function (r) {
      if (!r.ok) return backToForm(r.body.error || 'Could not build it.');
      wait(job, r.body.id);
    }).catch(function (err) { backToForm(err.message); });
  }
  function wait(job, id) {
    setTimeout(function () {
      if (building !== job) return;
      fetch('/workflows/plan/' + encodeURIComponent(id), { cache: 'no-store' }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); }).then(function (r) {
        if (building !== job) return;
        if (!r.ok || r.body.status === 'failed') return backToForm((r.body && r.body.error) || 'Could not build it.');
        if (r.body.status === 'planning') { progress('Planning' + ELLIPSIS + ' ' + Math.round((Date.now() - job.started) / 1000) + 's so far'); return wait(job, id); }
        job.planned = r.body.result;
        next(job);
      }).catch(function () { wait(job, id); });
    }, 3000);
  }
  // What's needed before it can be created, or on to create it.
  function next(job) {
    var p = job.planned.plan;
    if (p.fit && p.fit.matches === false && !job.fitOk) {
      show('<h3>This doesn' + String.fromCharCode(8217) + 't look like ' + esc(agentName(job.agent)) + String.fromCharCode(8217) + 's work</h3><p>' + esc(p.fit.reason) + ' A new agent keeps its instructions, apps and permissions separate.</p>' +
        '<div class="wo-row-actions"><button type="button" class="le-btn-dark" data-wo="fit-new">Make a dedicated agent for it (recommended)</button><button type="button" class="wo-plain" data-wo="fit-ok">Add it to ' + esc(agentName(job.agent)) + ' anyway</button></div><p class="wo-k" data-wo="fit-msg"></p>');
      statusBox.querySelector('[data-wo="fit-ok"]').addEventListener('click', function () { job.fitOk = true; next(job); });
      // Made here, on the same model as the one it was planned for, then
      // checked again for what it needs.
      statusBox.querySelector('[data-wo="fit-new"]').addEventListener('click', function (ev) {
        var fitBtn = ev.currentTarget;
        fitBtn.disabled = true;
        statusBox.querySelector('[data-wo="fit-msg"]').textContent = 'Making the agent' + ELLIPSIS;
        makeAgent(p.name, p.description || job.description, providerOf(job.agent) || keyedProvider()).then(function (name) {
          if (building !== job) return;
          job.agent = name;
          job.planned.agent = name;
          job.fitOk = true;
          recheck(job);
        }).catch(function (err) { fitBtn.disabled = false; statusBox.querySelector('[data-wo="fit-msg"]').innerHTML = '<span class="error">' + esc(err.message) + '</span>'; });
      });
      return;
    }
    var missing = (job.planned.requirements || []).filter(function (r) { return !r.ready; });
    if (missing.length) return connectStep(job, missing);
    connecting = null;
    create(job);
  }
  // Step 3, in place: each app the plan needs and isn't connected gets a
  // card to connect it right here (a key, a sign-in in a small window, or
  // nothing at all), and once every one is, it's created on its own. A
  // sign-in window tells this one when it's done (le-app-connected).
  var connecting = null;
  function cap(t) { return t ? t.charAt(0).toUpperCase() + t.slice(1) : t; }
  function safeHref(u) {
    return typeof u === 'string' && (u.indexOf('https://') === 0 || u.indexOf('http://') === 0 || (u.charAt(0) === '/' && u.charAt(1) !== '/')) ? u : '';
  }
  function connectStep(job, missing) {
    connecting = job;
    setStep(2);
    var p = job.planned.plan;
    var apps = missing.filter(function (r) { return r.kind === 'app' && r.id; });
    var other = missing.filter(function (r) { return !(r.kind === 'app' && r.id); });
    show('<h3>Connect what it needs</h3><p>' + esc(p.name) + ' uses ' + (missing.length === 1 ? 'this' : 'these') + '. Connect ' + (missing.length === 1 ? 'it' : 'them') + ' here, and it' + String.fromCharCode(8217) + 's created as soon as ' + (missing.length === 1 ? 'it' + String.fromCharCode(8217) + 's' : 'they' + String.fromCharCode(8217) + 're all') + ' ready. Keys go straight to your workspace' + String.fromCharCode(8217) + 's settings.</p>' +
      '<div class="wo-ccs">' + apps.map(function (r) {
        return '<div class="wo-cc" data-app="' + esc(r.id) + '"><div class="wo-cc-head"><strong>' + esc(r.title) + '</strong><span class="wo-tag bad">Not connected</span></div>' +
          (r.todo ? '<span class="wo-k">' + esc(cap(r.todo.replace(/^Connect [^;]*; /, ''))) + '</span>' : '') +
          '<div class="wo-cc-body"><p class="wo-k">Checking how it connects' + ELLIPSIS + '</p></div></div>';
      }).join('') + other.map(function (r) {
        var h = safeHref(r.href);
        return '<div class="wo-cc" data-req-other="' + esc(r.title || '') + '"><div class="wo-cc-head"><strong>' + esc(r.title) + '</strong><span class="wo-tag bad">Missing</span></div><span class="wo-k">' + esc(r.todo || '') + (h ? ' <a href="' + esc(h) + '" target="_blank" rel="noopener">Open settings</a>' : '') + '</span></div>';
      }).join('') + '</div>' +
      '<div class="wo-row-actions"><span class="wo-k" data-wo="recheck-status"></span><button type="button" class="wo-link" data-wo="recheck">Check again</button></div>');
    apps.forEach(function (r) { connectCard(job, statusBox.querySelector('[data-app="' + CSS.escape(r.id) + '"]'), r); });
    statusBox.querySelector('[data-wo="recheck"]').addEventListener('click', function () { recheck(job); });
  }
  // Whether it's all there now: on to create it, or update the cards in
  // place so keys already typed into another card aren't wiped out.
  function recheck(job) {
    var st = statusBox.querySelector('[data-wo="recheck-status"]');
    if (st) st.textContent = 'Checking' + ELLIPSIS;
    api('/workflows/check', { plan: job.planned.plan, agent: job.planned.agent || job.agent }).then(function (r) {
      if (building !== job) return;
      if (!r.ok) { if (st) st.textContent = r.body.error || 'Could not check.'; return; }
      job.planned.requirements = r.body.requirements;
      job.planned.check = r.body.check;
      var missing = (r.body.requirements || []).filter(function (x) { return !x.ready; });
      if (missing.length && connecting === job && statusBox.querySelector('.wo-ccs')) {
        var stillAppIds = missing.filter(function (x) { return x.kind === 'app' && x.id; }).map(function (x) { return x.id; });
        var stillOtherTitles = missing.filter(function (x) { return !(x.kind === 'app' && x.id); }).map(function (x) { return x.title || ''; });
        var allShown = missing.every(function (x) {
          return x.kind === 'app' && x.id
            ? Boolean(statusBox.querySelector('[data-app="' + CSS.escape(x.id) + '"]'))
            : Boolean(statusBox.querySelector('[data-req-other="' + CSS.escape(x.title || '') + '"]'));
        });
        if (allShown) {
          statusBox.querySelectorAll('[data-app]').forEach(function (card) {
            if (stillAppIds.indexOf(card.getAttribute('data-app')) !== -1 || card.classList.contains('is-done')) return;
            card.classList.add('is-done');
            var tag = card.querySelector('.wo-tag');
            if (tag) { tag.className = 'wo-tag good'; tag.textContent = 'Connected'; }
            var body = card.querySelector('.wo-cc-body');
            if (body) body.innerHTML = '<p class="wo-k" style="margin:0">Connected.</p>';
          });
          statusBox.querySelectorAll('[data-req-other]').forEach(function (card) {
            if (stillOtherTitles.indexOf(card.getAttribute('data-req-other')) !== -1 || card.classList.contains('is-done')) return;
            card.classList.add('is-done');
            var tag = card.querySelector('.wo-tag');
            if (tag) { tag.className = 'wo-tag good'; tag.textContent = 'Ready'; }
          });
          if (st) st.textContent = missing.length + ' still to connect.';
          return;
        }
      }
      next(job);
    }).catch(function (err) { if (st) st.textContent = err.message; });
  }
  function connectCard(job, card, req) {
    var body = card.querySelector('.wo-cc-body');
    fetch('/config/apps/connect-options?id=' + encodeURIComponent(req.id), { cache: 'no-store' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) { drawConnect(job, card, req, r.ok ? r.body : { title: req.title, signIn: false, open: false }); })
      .catch(function () { drawConnect(job, card, req, { title: req.title, signIn: false, open: false }); });
  }
  function drawConnect(job, card, req, o, mode) {
    var body = card.querySelector('.wo-cc-body');
    var title = esc(o.title || req.title);
    mode = mode || (o.signIn ? 'signin' : o.open ? 'open' : 'key');
    var others = [];
    if (mode !== 'signin' && o.signIn) others.push('<button type="button" class="wo-link" data-mode="signin">Sign in instead</button>');
    if (mode !== 'key') others.push('<button type="button" class="wo-link" data-mode="key">Use an API key instead</button>');
    if (mode !== 'open' && o.open) others.push('<button type="button" class="wo-link" data-mode="open">Connect without a key</button>');
    body.innerHTML = (mode === 'signin'
        ? '<div class="wo-cc-row"><button type="button" class="le-btn-dark" data-go="signin">Connect ' + title + '</button><span class="wo-k">You approve it on ' + title + String.fromCharCode(8217) + 's site, in a small window.</span></div>'
        : mode === 'open'
          ? '<div class="wo-cc-row"><button type="button" class="le-btn-dark" data-go="none">Connect ' + title + '</button><span class="wo-k">It needs no key or sign-in.</span></div>'
          : '<div class="wo-cc-row"><input type="password" autocomplete="off" placeholder="' + title + ' API key" aria-label="' + title + ' API key"><button type="button" class="le-btn-dark" data-go="key">Connect</button></div>') +
      (others.length ? '<div class="wo-cc-row">' + others.join('') + '</div>' : '') +
      '<p class="wo-k" data-msg></p>';
    body.querySelectorAll('[data-mode]').forEach(function (b) { b.addEventListener('click', function () { drawConnect(job, card, req, o, b.getAttribute('data-mode')); }); });
    var go = body.querySelector('[data-go]');
    var input = body.querySelector('input');
    if (input) input.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); go.click(); } });
    go.addEventListener('click', function () {
      var how = go.getAttribute('data-go');
      var msg = body.querySelector('[data-msg]');
      var payload = how === 'key' ? { id: req.id, key: input.value.trim() } : { id: req.id, method: how };
      if (how === 'key' && !payload.key) { msg.innerHTML = '<span class="error">Paste its API key first.</span>'; input.focus(); return; }
      // Opened now, while this is still the click, so it isn't blocked.
      var win = how === 'signin' ? window.open('about:blank', 'le-connect-' + req.id, 'width=560,height=720') : null;
      go.disabled = true;
      msg.textContent = how === 'signin' ? 'Opening ' + (o.title || req.title) + String.fromCharCode(8217) + 's sign-in' + ELLIPSIS : 'Connecting' + ELLIPSIS + ' it looks at its tools, which can take a minute.';
      api('/config/apps/connect', payload).then(function (r) {
        if (!r.ok) throw new Error(r.body.error || 'Could not connect it.');
        if (r.body.signIn) {
          if (win && !win.closed) { win.location.href = r.body.signIn; msg.textContent = 'Finish signing in, in the window that opened. This updates on its own.'; }
          else msg.innerHTML = 'Your browser blocked the window: <a href="' + esc(r.body.signIn) + '" target="_blank" rel="noopener">open the sign-in</a>, then come back here.';
          go.disabled = false;
          return;
        }
        if (win) win.close();
        card.classList.add('is-done');
        msg.textContent = 'Connected.';
        recheck(job);
      }).catch(function (err) {
        if (win) win.close();
        go.disabled = false;
        msg.innerHTML = '<span class="error">' + esc(err.message) + '</span>';
      });
    });
  }
  // From the sign-in window, once the app is connected (or it failed).
  window.addEventListener('message', function (ev) {
    if (ev.origin !== location.origin || !ev.data || !connecting || building !== connecting) return;
    if (ev.data.type === 'le-app-connected') recheck(connecting);
    else if (ev.data.type === 'le-app-signin-error') {
      // A failed sign-in doesn't say which app: shown under the cards.
      var card = ev.data.id ? statusBox.querySelector('[data-app="' + CSS.escape(String(ev.data.id)) + '"]') : null;
      var msg = (card && card.querySelector('[data-msg]')) || statusBox.querySelector('[data-wo="recheck-status"]');
      if (msg) msg.innerHTML = '<span class="error">Not connected: ' + esc(ev.data.error || 'the sign-in didn' + String.fromCharCode(8217) + 't finish') + '</span>';
    }
  });

  // The keys a new workflow's abilities still need, taken in place: each
  // saved on the agent (its Keys), never shown again once set.
  function keyCards(c) {
    var items = (c.checklist || []).filter(function (it) { return it.keys && it.keys.length; });
    if (!items.length) return '';
    return '<div class="wo-k">Its keys</div><div class="wo-ccs">' + items.map(function (it, i) {
      return '<div class="wo-cc" data-keys="' + i + '"><div class="wo-cc-head"><strong>' + (it.oneOf ? 'Any one of these' : 'Keys it needs') + '</strong><span class="wo-tag warn">Not set</span></div>' +
        '<div class="wo-cc-body">' + it.keys.map(function (k) {
          return '<div class="wo-cc-row"><span class="wo-key-k">' + esc(k) + '</span><input type="password" autocomplete="off" data-key="' + esc(k) + '" aria-label="' + esc(k) + '"></div>';
        }).join('') + '<div class="wo-cc-row"><button type="button" class="le-btn-dark" data-save-keys>Save</button><span class="wo-k" data-msg>Saved to ' + esc(agentName(c.agent)) + String.fromCharCode(8217) + 's keys; never shown again.</span></div></div></div>';
    }).join('') + '</div>';
  }
  function wireKeyCards(c, onChange) {
    var items = (c.checklist || []).filter(function (it) { return it.keys && it.keys.length; });
    if (!items.length) return;
    // Where each is kept (the agent's own, or the workspace's), as its Keys tab has it.
    var slots = fetch('/agents/' + encodeURIComponent(c.agent) + '/env', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (rows) {
      var by = {};
      (Array.isArray(rows) ? rows : []).forEach(function (v) { if (!by[v.name] || (v.slot === 'agent' && v.scope === 'agent')) by[v.name] = v.slot; });
      return by;
    }).catch(function () { return {}; });
    statusBox.querySelectorAll('[data-keys]').forEach(function (card) {
      var it = items[Number(card.getAttribute('data-keys'))];
      var btn = card.querySelector('[data-save-keys]');
      var msg = card.querySelector('[data-msg]');
      btn.addEventListener('click', function () {
        var values = [];
        card.querySelectorAll('input[data-key]').forEach(function (inp) { if (inp.value.trim()) values.push({ name: inp.getAttribute('data-key'), value: inp.value.trim() }); });
        if (!values.length) { msg.innerHTML = '<span class="error">' + (it.oneOf ? 'Fill in one of them.' : 'Fill them in first.') + '</span>'; return; }
        btn.disabled = true;
        msg.textContent = 'Saving' + ELLIPSIS;
        slots.then(function (by) {
          return values.reduce(function (prev, v) {
            return prev.then(function () {
              return fetch('/agents/' + encodeURIComponent(c.agent) + '/env/' + encodeURIComponent(v.name) + '?slot=' + encodeURIComponent(by[v.name] || 'shared'), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: v.value }) })
                .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not save ' + v.name); }); });
            });
          }, Promise.resolve());
        }).then(function () {
          var left = it.oneOf ? 0 : it.keys.length - values.length;
          card.querySelectorAll('input[data-key]').forEach(function (inp) { if (inp.value.trim()) { inp.value = ''; inp.placeholder = 'Saved'; inp.disabled = true; } });
          if (!left) { card.classList.add('is-done'); card.querySelector('.wo-tag').className = 'wo-tag good'; card.querySelector('.wo-tag').textContent = 'Saved'; msg.textContent = 'Saved.'; }
          else { btn.disabled = false; msg.textContent = 'Saved. ' + left + ' still to fill in.'; }
          if (onChange) onChange();
        }).catch(function (err) { btn.disabled = false; msg.innerHTML = '<span class="error">' + esc(err.message) + '</span>'; });
      });
    });
  }

  // Step 4: what it may do on its own. Each tool it uses, with Allow /
  // Ask me / Never, saved as clicked; those that change something first,
  // those that only read folded away.
  var DECIDE = [['allow', 'Allow'], ['ask', 'Ask me'], ['deny', 'Never']];
  function permCard(c) {
    if (!c.workflowId || c.loadError) return '';
    return '<div class="wo-k">What it may do</div><div class="wo-cc" data-perms><div class="wo-cc-body"><p class="wo-k" style="margin:0">Loading its tools' + ELLIPSIS + '</p></div></div>';
  }
  function wirePermCard(c, wfPromise, onEmpty) {
    var card = statusBox.querySelector('[data-perms]');
    if (!card) return;
    var body = card.querySelector('.wo-cc-body');
    var base = '/agents/' + encodeURIComponent(c.agent);
    wfPromise.then(function (w) {
      var tools = (w && w.tools) || [];
      if (!tools.length) { card.previousElementSibling.remove(); card.remove(); if (onEmpty) onEmpty(); return; }
      var row = function (t) {
        return '<div class="wo-perm" data-tool="' + esc(t.name) + '"><code>' + esc(t.name) + '</code><span class="wo-pills" role="group" aria-label="' + esc(t.name) + '">' +
          DECIDE.map(function (x) { return '<button type="button" data-d="' + x[0] + '" aria-pressed="' + (t.decision === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</span>' +
          (t.description ? '<span class="wo-k">' + esc(t.description.length > 140 ? t.description.slice(0, 140) + ELLIPSIS : t.description) + '</span>' : '') + '</div>';
      };
      var changes = tools.filter(function (t) { return !t.reads; });
      var reads = tools.filter(function (t) { return t.reads; });
      body.innerHTML = '<span class="wo-k" style="margin:0">Saved as you click. A test run asks before anything that changes something either way.</span>' +
        (changes.length ? '<div>' + changes.map(row).join('') + '</div>' : '') +
        (reads.length ? '<details' + (changes.length ? '' : ' open') + '><summary>' + reads.length + ' that only read</summary><div>' + reads.map(row).join('') + '</div></details>' : '') +
        '<p class="wo-k" style="margin:0" data-msg></p>';
      body.querySelectorAll('.wo-pills button').forEach(function (b) {
        b.addEventListener('click', function () {
          var rowEl = b.closest('[data-tool]');
          var tool = rowEl.getAttribute('data-tool');
          var before = rowEl.querySelector('[aria-pressed="true"]');
          var press = function (el) { rowEl.querySelectorAll('.wo-pills button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === el)); }); };
          press(b);
          fetch(base + '/actauth/tools/' + encodeURIComponent(tool), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision: b.getAttribute('data-d') }) })
            .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not save it.'); }); })
            .then(function () { body.querySelector('[data-msg]').textContent = 'Saved.'; })
            .catch(function (err) { press(before); body.querySelector('[data-msg]').innerHTML = '<span class="error">' + esc(err.message) + '</span>'; });
        });
      });
    }).catch(function () { body.innerHTML = '<p class="wo-k" style="margin:0">Set them on the agent' + String.fromCharCode(8217) + 's Settings.</p>'; });
  }
  // Step 4: your specifics. A skill it answers from (a policy with
  // [brackets] to replace), to fill in right here.
  function countBrackets(text) {
    var n = 0;
    var i = 0;
    var nl = String.fromCharCode(10);
    while ((i = text.indexOf('[', i)) !== -1) {
      var end = text.indexOf(']', i + 1);
      if (end === -1) break;
      var inner = text.slice(i + 1, end);
      var after = text.charAt(end + 1);
      if (after === '[') {
        var refEnd = text.indexOf(']', end + 2);
        i = refEnd === -1 ? end + 1 : refEnd + 1;
        continue;
      }
      // Skip markdown links [label](url), ref definitions [1]: url, checkboxes [ ]/[x], and multiline spans.
      if (inner.trim() && inner.indexOf(nl) === -1 && inner !== 'x' && inner !== 'X' && after !== '(' && after !== ':') n++;
      i = end + 1;
    }
    return n;
  }
  function specCards(c) {
    var items = (c.checklist || []).filter(function (it) { return it.skill; });
    if (!items.length) return '';
    return '<div class="wo-k">Your specifics</div><div class="wo-ccs">' + items.map(function (it) {
      return '<div class="wo-cc" data-spec-skill="' + esc(it.skill) + '"><div class="wo-cc-head"><strong>' + esc(it.skill.replace(/-/g, ' ').replace(/^./, function (x) { return x.toUpperCase(); })) + '</strong><span class="wo-tag warn">To fill in</span></div>' +
        '<span class="wo-k">Replace each [bracket] with your own. It answers from this and nothing else, so it never guesses.</span>' +
        '<div class="wo-cc-body"><textarea data-spec disabled>Loading' + ELLIPSIS + '</textarea><div class="wo-cc-row"><button type="button" class="le-btn-dark" data-spec-save disabled>Save</button><span class="wo-k" data-msg></span></div></div></div>';
    }).join('') + '</div>';
  }
  function wireSpecCards(c, onChange) {
    statusBox.querySelectorAll('[data-spec-skill]').forEach(function (card) {
      var id = card.getAttribute('data-spec-skill');
      var url = '/agents/' + encodeURIComponent(c.agent) + '/skills/' + encodeURIComponent(id);
      var area = card.querySelector('textarea');
      var btn = card.querySelector('[data-spec-save]');
      var msg = card.querySelector('[data-msg]');
      var description = '';
      var syncTag = function () {
        var left = countBrackets(area.value);
        var tag = card.querySelector('.wo-tag');
        if (!left) { card.classList.add('is-done'); tag.className = 'wo-tag good'; tag.textContent = 'Filled in'; }
        else { card.classList.remove('is-done'); tag.className = 'wo-tag warn'; tag.textContent = 'To fill in'; }
        if (onChange) onChange();
        return left;
      };
      fetch(url, { cache: 'no-store' }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not open it.'); return j; }); }).then(function (sk) {
        description = sk.description || '';
        area.value = sk.body || '';
        area.disabled = false;
        btn.disabled = false;
        syncTag();
      }).catch(function (err) { area.value = ''; msg.innerHTML = '<span class="error">' + esc(err.message) + '</span>'; });
      btn.addEventListener('click', function () {
        btn.disabled = true;
        msg.textContent = 'Saving' + ELLIPSIS;
        fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ description: description, body: area.value }) })
          .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not save it.'); }); })
          .then(function () {
            btn.disabled = false;
            var left = syncTag();
            msg.textContent = left ? 'Saved. ' + left + ' [bracket' + (left === 1 ? '' : 's') + '] still to fill in.' : 'Saved.';
          })
          .catch(function (err) { btn.disabled = false; msg.innerHTML = '<span class="error">' + esc(err.message) + '</span>'; });
      });
    });
  }

  // Step 5: run it once right here. Whatever it would change (send, pay,
  // post) asks first, whatever its permission says (a test run), and the
  // approval or question shows here to answer. Once it worked, its
  // schedule can be turned on from here.
  function tryCard(c) {
    if (!c.workflowId || c.loadError) return '';
    return '<div class="wo-k">Try it</div><div class="wo-cc" data-try><div class="wo-cc-head"><strong>Run it once to test</strong></div>' +
      '<span class="wo-k">Anything that would change something (send, pay, post) asks you first, right here, so trying it is safe.</span>' +
      '<div class="wo-cc-body"><div data-try-params></div><div class="wo-cc-row"><button type="button" class="le-btn-dark" data-try-go>Run once to test</button></div><div class="wo-try-out" data-try-out></div></div></div>';
  }
  function wireTryCard(c, wfPromise) {
    var card = statusBox.querySelector('[data-try]');
    if (!card) return;
    var base = '/agents/' + encodeURIComponent(c.agent);
    var go = card.querySelector('[data-try-go]');
    var out = card.querySelector('[data-try-out]');
    var paramsBox = card.querySelector('[data-try-params]');
    var params = {};
    var schedOn = false;
    // Its inputs, to fill in for this run.
    wfPromise.then(function (w) {
      params = (w && w.parameters) || {};
      paramsBox.innerHTML = Object.keys(params).map(function (k) {
        var p = params[k] || {};
        return '<div class="wo-cc-row"><span class="wo-key-k">' + esc(k) + (p.required ? ' *' : '') + '</span><input type="text" data-param="' + esc(k) + '" placeholder="' + esc(p.description || '') + '"></div>';
      }).join('');
    }).catch(function () {});
    var stop = false;
    var pollTimer = null;
    var activeRun = '';
    function clearPoll() { if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; } }
    function scheduleWatch(runId, ms) {
      clearPoll();
      if (stop || activeRun !== runId) return;
      pollTimer = setTimeout(function () { pollTimer = null; watch(runId); }, ms);
    }
    dlg.addEventListener('close', function () { stop = true; clearPoll(); }, { once: true });
    go.addEventListener('click', function () {
      var values = {};
      var missing = '';
      paramsBox.querySelectorAll('input[data-param]').forEach(function (inp) {
        var k = inp.getAttribute('data-param');
        if (inp.value.trim()) values[k] = inp.value.trim();
        else if (params[k] && params[k].required && !missing) missing = k;
      });
      if (missing) { out.innerHTML = '<p class="error" style="margin:0">Fill in ' + esc(missing) + ' first.</p>'; return; }
      clearPoll();
      shown = '';
      activeRun = '';
      go.disabled = true;
      go.textContent = 'Running' + ELLIPSIS;
      out.innerHTML = '<p class="wo-progress"><span class="wo-spinner" aria-hidden="true"></span><span>Starting' + ELLIPSIS + '</span></p>';
      api(base + '/workflows/' + encodeURIComponent(c.workflowId) + '/run', { test: true, source: 'console', params: values }).then(function (r) {
        if (!r.ok) throw new Error(r.body.error || 'Could not start it.');
        activeRun = r.body.runId;
        watch(r.body.runId);
      }).catch(function (err) { again('<p class="error" style="margin:0">' + esc(err.message) + '</p>'); });
    });
    function again(html) {
      clearPoll();
      out.innerHTML = html;
      go.disabled = false;
      go.textContent = 'Run again';
    }
    var shown = '';
    function watch(runId) {
      if (stop || activeRun !== runId) return;
      fetch(base + '/runs/' + encodeURIComponent(runId), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (run) {
        if (stop || activeRun !== runId) return;
        if (run.status === 'running') {
          if (shown !== 'running') { shown = 'running'; out.innerHTML = '<p class="wo-progress"><span class="wo-spinner" aria-hidden="true"></span><span>Running' + ELLIPSIS + ' it reads and works things out first.</span></p>'; }
          return scheduleWatch(runId, 2000);
        }
        if (run.status === 'awaiting_approval') return asks(runId, run.pending_ids || []);
        if (run.status === 'error') return again('<p class="error" style="margin:0">It failed: ' + esc(run.error || 'unknown error') + '</p>');
        clearPoll();
        shown = 'done';
        worked(run);
      }).catch(function () { scheduleWatch(runId, 3000); });
    }
    // What it waits on: each approval or question, to answer here.
    function asks(runId, ids) {
      if (stop || activeRun !== runId) return;
      var key = 'asks:' + ids.join(',');
      if (shown === key) return scheduleWatch(runId, 2500);
      fetch(base + '/pending', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
        if (stop || activeRun !== runId) return;
        var items = (d.pending || []).filter(function (p) { return ids.indexOf(p.pendingId) !== -1; });
        if (!items.length) return scheduleWatch(runId, 2000);
        shown = key;
        out.innerHTML = '<p class="wo-k" style="margin:0">It' + String.fromCharCode(8217) + 's waiting for you:</p>' + items.map(function (p) {
          if (p.kind === 'question') {
            var q = (p.args && p.args.question) || p.reason || 'It has a question.';
            var opts = (p.args && p.args.options) || [];
            return '<div class="wo-ask" data-pending="' + esc(p.pendingId) + '" data-kind="question"><strong>' + esc(q) + '</strong>' +
              (opts.length ? '<div class="wo-cc-row">' + opts.map(function (o) { return '<button type="button" class="wo-plain" data-answer="' + esc(o) + '">' + esc(o) + '</button>'; }).join('') + '</div>'
                : '<div class="wo-cc-row"><input type="text" data-answer-text placeholder="Your answer"><button type="button" class="le-btn-dark" data-answer-send>Answer</button></div>') + '</div>';
          }
          var args = p.args ? JSON.stringify(p.args, null, 2) : '';
          return '<div class="wo-ask" data-pending="' + esc(p.pendingId) + '" data-kind="approval"><span>It wants to run <code>' + esc(p.tool) + '</code>' + (p.reason ? '<span class="wo-k"> ' + String.fromCharCode(8212) + ' ' + esc(p.reason) + '</span>' : '') + '</span>' +
            (args && args !== '{}' ? '<pre>' + esc(args.length > 1500 ? args.slice(0, 1500) + ELLIPSIS : args) + '</pre>' : '') +
            '<div class="wo-cc-row"><button type="button" class="le-btn-dark" data-decide="approve">Approve</button><button type="button" class="wo-plain" data-decide="deny">Deny</button><span class="wo-k">A test: approving really runs it.</span></div></div>';
        }).join('');
        out.querySelectorAll('.wo-ask').forEach(function (box) {
          var id = box.getAttribute('data-pending');
          var send = function (path, body) {
            box.querySelectorAll('button, input').forEach(function (b) { b.disabled = true; });
            api(path, body).then(function (r) {
              if (!r.ok) throw new Error(r.body.error || 'That didn' + String.fromCharCode(8217) + 't go through.');
              box.innerHTML = '<span class="wo-k">Sent. Carrying on' + ELLIPSIS + '</span>';
              shown = '';
              scheduleWatch(runId, 1200);
            }).catch(function (err) { box.querySelectorAll('button, input').forEach(function (b) { b.disabled = false; }); box.insertAdjacentHTML('beforeend', '<p class="error" style="margin:0">' + esc(err.message) + '</p>'); });
          };
          box.querySelectorAll('[data-decide]').forEach(function (b) { b.addEventListener('click', function () { send('/pending-approvals/' + encodeURIComponent(id) + '/resolve', { decision: b.getAttribute('data-decide') }); }); });
          box.querySelectorAll('[data-answer]').forEach(function (b) { b.addEventListener('click', function () { send('/pending-questions/' + encodeURIComponent(id) + '/answer', { answer: b.getAttribute('data-answer') }); }); });
          var text = box.querySelector('[data-answer-text]');
          if (text) box.querySelector('[data-answer-send]').addEventListener('click', function () { if (text.value.trim()) send('/pending-questions/' + encodeURIComponent(id) + '/answer', { answer: text.value.trim() }); });
        });
        scheduleWatch(runId, 2500);
      }).catch(function () { scheduleWatch(runId, 3000); });
    }
    // It worked: its result, and turning it on.
    function worked(run) {
      var sched = c.schedule && c.schedule.taskId ? c.schedule : null;
      out.innerHTML = '<p style="margin:0"><span class="wo-tag good">Worked</span> Its result:</p><pre class="wo-try-res">' + esc(run.result || '(no reply)') + '</pre>' +
        // Open the workflow is below, with Try it in Chat.
        (sched ? '<div class="wo-cc-row"><button type="button" class="le-btn-dark" data-turn-on' + (schedOn ? ' disabled' : '') + '>' + (schedOn ? 'Schedule on' : 'Turn the schedule on (' + esc(sched.description) + ')') + '</button></div><p class="wo-k" style="margin:0" data-turn-msg>' + (schedOn ? 'It runs ' + esc(sched.description) + ' from now on. Pause it any time on the workflow' + String.fromCharCode(8217) + 's Overview.' : '') + '</p>' : '');
      go.disabled = false;
      go.textContent = 'Run again';
      if (!card.querySelector('[data-tested]')) card.querySelector('.wo-cc-head').insertAdjacentHTML('beforeend', '<span class="wo-tag good" data-tested>Tested</span>');
      var on = out.querySelector('[data-turn-on]');
      if (on && !schedOn) on.addEventListener('click', function () {
        on.disabled = true;
        api('/schedules/' + encodeURIComponent(sched.taskId) + '/resume', {}).then(function (r) {
          if (!r.ok) throw new Error((r.body && r.body.error) || 'Could not turn it on.');
          schedOn = true;
          on.textContent = 'Schedule on';
          out.querySelector('[data-turn-msg]').textContent = 'It runs ' + sched.description + ' from now on. Pause it any time on the workflow' + String.fromCharCode(8217) + 's Overview.';
          var li = statusBox.querySelector('[data-wo="sched-left"]');
          if (li) li.innerHTML = '<span class="wo-tag good">On</span>Its schedule, ' + esc(sched.description) + ', is on.';
          if (window.leShell && window.leShell.reloadWorkflows) window.leShell.reloadWorkflows();
        }).catch(function (err) { on.disabled = false; out.querySelector('[data-turn-msg]').innerHTML = '<span class="error">' + esc(err.message) + '</span>'; });
      });
    }
  }

  function create(job) {
    var p = job.planned.plan;
    var agent = job.planned.agent || job.agent;
    var go = function () {
      progress('Creating ' + p.name + ELLIPSIS + ' installing apps and abilities can take a minute');
      api('/workflows/create', { plan: p, agent: agent, description: job.description, workflowContext: typeof p.context === 'string' ? p.context : undefined }).then(function (r) {
        if (building !== job) return;
        if (!r.ok) return backToForm(r.body.error || 'Could not create it.');
        if (!job.goal) return done(r.body);
        // Built for a goal: it's linked to the suggestion it came from.
        api('/goals/' + encodeURIComponent(job.goal.goal) + '/jobs/' + encodeURIComponent(job.goal.job) + '/built', { agent: r.body.agent, workflowId: r.body.workflowId, title: r.body.workflow, description: job.description, step: job.goal.step || undefined })
          .then(function () { done(r.body, job.goal); }, function () { done(r.body, job.goal); });
      }).catch(function (err) { backToForm(err.message); });
    };
    go();
  }
  // Done: two focused beats — Configure (keys, permissions, specifics) then
  // Test & turn on — so everything isn't dumped into one tall modal at once.
  function done(c, goal) {
    building = null;
    forGoal = null;
    document.getElementById('woText').value = '';
    var href = '/agents/config?agent=' + encodeURIComponent(c.agent) + '&tab=workflows&workflow=' + encodeURIComponent(c.workflowId || '');
    var left = [];
    if (c.schedule) left.push('<li data-wo="sched-left"><span class="wo-tag warn">Paused</span>Its schedule, ' + esc(c.schedule.description) + ', is off until you turn it on above or in its Triggers tab.</li>');
    if (c.scheduleError) left.push('<li><span class="wo-tag bad">Not made</span>The schedule: ' + esc(c.scheduleError) + '</li>');
    if (c.webhook) left.push('<li style="display:grid"><span><span class="wo-tag warn">Off</span> Its webhook, ' + esc(c.webhook.trigger.name) + ': copy this URL into ' + esc(c.webhook.trigger.verify.sender === 'custom' ? 'your app' : c.webhook.trigger.verify.sender) + ' (it' + String.fromCharCode(8217) + 's shown only now), then add the signing secret on its Triggers tab to turn it on.</span>' +
      '<span class="wo-hook"><input readonly value="' + esc(c.webhook.url) + '" data-wo="hook-url"><button type="button" class="wo-plain" data-wo="hook-copy">Copy</button></span></li>');
    if (c.webhookError) left.push('<li><span class="wo-tag bad">Not made</span>The webhook: ' + esc(c.webhookError) + '</li>');
    if (c.loadError) left.push('<li><span class="wo-tag bad">Error</span>The agent didn' + String.fromCharCode(8217) + 't load: ' + esc(c.loadError) + '</li>');
    ((c.abilities && c.abilities.failed) || []).forEach(function (f) { left.push('<li><span class="wo-tag bad">Not installed</span><strong>' + esc(f.name) + '</strong><span class="wo-k">' + esc(f.error) + '</span></li>'); });
    (c.keptDecisions || []).forEach(function (k) { left.push('<li><span class="wo-tag warn">Kept</span><code>' + esc(k.tool) + '</code> still ' + esc(KEPT[k.has] || k.has) + '; the workflow wanted it to ' + esc(WANTED[k.wants] || k.wants) + '. Change it on the agent' + String.fromCharCode(8217) + 's Permissions tab.</li>'); });
    (c.checklist || []).forEach(function (it) {
      if ((it.keys && it.keys.length) || it.skill) return;
      var h = safeHref(it.href);
      left.push('<li><span class="wo-tag warn">To do</span>' + (h ? '<a href="' + esc(h) + '">' + esc(it.label) + '</a>' : esc(it.label)) + '</li>');
    });
    var keysHtml = keyCards(c);
    var permsHtml = permCard(c);
    var specsHtml = specCards(c);
    var hasConfig = Boolean(keysHtml || permsHtml || specsHtml);
    var arrow = String.fromCharCode(8594);
    var configPane = hasConfig
      ? '<div class="wo-beat" data-beat="config"><h3>Set up ' + esc(c.workflow) + '</h3><p>Added to ' + esc(agentName(c.agent)) + '. Fill in what it needs and check what it may do before running a test.</p>' +
          keysHtml + permsHtml + specsHtml +
          '<div class="wo-row-actions"><button type="button" class="le-btn-dark" data-go-test>Continue to test ' + arrow + '</button><span class="wo-k" data-config-hint></span></div></div>'
      : '';
    var testPane = '<div class="wo-beat" data-beat="test"' + (hasConfig ? ' hidden' : '') + '><h3>' + (tryCard(c) ? 'Test ' + esc(c.workflow) : esc(c.workflow) + ' is ready') + '</h3><p>Added to ' + esc(agentName(c.agent)) + '.' + (tryCard(c) ? ' Run it once safely, then turn it on when you' + String.fromCharCode(8217) + 're happy with it.' : '') + '</p>' +
      '<div class="wo-nudge" data-test-nudge hidden></div>' +
      tryCard(c) +
      (left.length ? '<div class="wo-k">Left to set up</div><ul class="wo-list">' + left.join('') + '</ul>' : '<p class="wo-k"><span class="wo-tag good">Ready</span> Nothing left to set up.</p>') +
      '<div class="wo-row-actions"><a class="le-btn-dark" href="' + href + '">Open the workflow</a>' +
        (hasConfig ? '<button type="button" class="wo-plain" data-go-config>Back to configure</button>' : '') +
        (goal ? '<a class="wo-plain" href="/goals?goal=' + encodeURIComponent(goal.goal) + '">Back to your goal</a>' : '<a class="wo-plain" href="/playground?agent=' + encodeURIComponent(c.agent) + '">Try it in Chat</a>') + '</div></div>';
    show(configPane + testPane);
    cancelBtn.textContent = 'Close';
    function setBeat(which) {
      var cfg = statusBox.querySelector('[data-beat="config"]');
      var tst = statusBox.querySelector('[data-beat="test"]');
      if (cfg) cfg.hidden = which !== 'config';
      if (tst) tst.hidden = which !== 'test';
      setStep(which === 'config' ? 3 : 4);
      statusBox.scrollTop = 0;
    }
    function syncReadiness() {
      var missingKeys = statusBox.querySelectorAll('[data-keys]:not(.is-done)').length;
      var missingSpecs = statusBox.querySelectorAll('[data-spec-skill]:not(.is-done)').length;
      var parts = [];
      if (missingKeys) parts.push(missingKeys === 1 ? 'ability keys' : missingKeys + ' key groups');
      if (missingSpecs) parts.push(missingSpecs === 1 ? 'your policy specifics' : missingSpecs + ' policy skills');
      var hint = statusBox.querySelector('[data-config-hint]');
      if (hint) hint.textContent = parts.length ? 'Still unfilled: ' + parts.join(' and ') + ' (you can fill them in now or skip ahead).' : 'All set ' + String.fromCharCode(8212) + ' ready to test.';
      var nudge = statusBox.querySelector('[data-test-nudge]');
      if (nudge) {
        if (parts.length) {
          nudge.hidden = false;
          nudge.innerHTML = '<span>Still unfilled: ' + esc(parts.join(' and ')) + '. The test run may fail without them.</span><button type="button" class="wo-link" data-nudge-back>Fill them in first</button>';
          nudge.querySelector('[data-nudge-back]').addEventListener('click', function () { setBeat('config'); });
        } else {
          nudge.hidden = true;
          nudge.innerHTML = '';
        }
      }
    }
    var goTest = statusBox.querySelector('[data-go-test]');
    if (goTest) goTest.addEventListener('click', function () { syncReadiness(); setBeat('test'); });
    var goConfig = statusBox.querySelector('[data-go-config]');
    if (goConfig) goConfig.addEventListener('click', function () { setBeat('config'); });
    setBeat(hasConfig ? 'config' : 'test');
    syncReadiness();
    var wfPromise = c.workflowId && !c.loadError
      ? fetch('/agents/' + encodeURIComponent(c.agent) + '/workflows', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
          return (d.workflows || []).filter(function (x) { return x.id === c.workflowId; })[0] || null;
        })
      : Promise.resolve(null);
    wireKeyCards(c, syncReadiness);
    wirePermCard(c, wfPromise, function () {
      if (!keysHtml && !specsHtml) {
        var cfg = statusBox.querySelector('[data-beat="config"]');
        if (cfg) cfg.remove();
        var back = statusBox.querySelector('[data-go-config]');
        if (back) back.remove();
        setBeat('test');
      }
    });
    wireSpecCards(c, syncReadiness);
    wireTryCard(c, wfPromise);
    var copy = statusBox.querySelector('[data-wo="hook-copy"]');
    if (copy) copy.addEventListener('click', function () { var input = statusBox.querySelector('[data-wo="hook-url"]'); input.select(); if (navigator.clipboard) navigator.clipboard.writeText(input.value); copy.textContent = 'Copied'; });
    // The page behind, and the sidebar, with it.
    document.dispatchEvent(new CustomEvent('le-workflow-built', { detail: c }));
    if (window.leShell && window.leShell.reloadWorkflows) window.leShell.reloadWorkflows();
  }
  dlg.addEventListener('close', function () { if (building) building = null; backToForm(''); });
  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (building) return;
    var agent = agentSelect.value;
    var text = document.getElementById('woText').value.trim();
    if (!agent) { foot.innerHTML = '<span class="error">Choose the agent it goes into.</span>'; return; }
    if (text.length < 15) {
      foot.innerHTML = '<span class="error">Describe the workflow in a sentence or two (what starts it and its steps)</span> ' + String.fromCharCode(8212) + ' <button type="button" class="wo-link" data-to-goals>or let Goals suggest workflows</button>';
      var toG = foot.querySelector('[data-to-goals]');
      if (toG) toG.addEventListener('click', goToGoals);
      return;
    }
    var fresh = agent === NEW_AGENT;
    if (fresh ? !keyedProvider() : built && !built.ready) { document.getElementById('woKey').hidden = false; foot.innerHTML = '<span class="error">Add a model key first, above.</span>'; return; }
    building = { agent: agent, description: text, started: Date.now(), goal: forGoal };
    cancelBtn.textContent = 'Cancel';
    if (!fresh) return plan(building);
    // No agent yet: one is made for it first, on the model with a key.
    var job = building;
    progress('Making an agent for it' + ELLIPSIS);
    makeAgent(text.split(/[.,;:!?]/)[0].split(' ').slice(0, 5).join(' '), text, keyedProvider()).then(function (name) {
      if (building !== job) return;
      job.agent = name;
      job.fitOk = true;
      plan(job);
    }).catch(function (err) { backToForm(err.message); });
  });
  window.leNewWorkflow = { open: openNew };
})();
</script>`
