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
  .wo-dialog form { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; max-height: calc(100vh - 50px); margin: 0; }
  .wo-dlg-head { display: flex; align-items: center; gap: 8px; padding: 16px 22px; border-bottom: 1px solid var(--line); }
  .wo-dlg-head h2 { margin: 0 auto 0 0; font-size: 18px; font-weight: 500; }
  .wo-dlg-head button { height: 34px; padding: 0 14px; border-radius: 9px; font-size: 13px; }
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
  .wo-dlg-foot { padding: 12px 22px; border-top: 1px solid var(--line); font-size: 13px; color: var(--ink-muted); min-height: 46px; display: flex; align-items: center; }
  .wo-dlg-foot:has(#woFoot:empty) { display: none; }
  @media (max-width: 860px) { .wo-dlg-body { grid-template-columns: minmax(0, 1fr); } .wo-dlg-col + .wo-dlg-col { border-left: 0; border-top: 1px solid var(--line); } }
`

export const newWorkflowDialogHtml: string = `<dialog class="wo-dialog" id="woDialog" aria-labelledby="woDlgTitle">
  <form id="woForm">
    <div class="wo-dlg-head"><h2 id="woDlgTitle">New workflow</h2><button type="button" id="woCancel">Cancel</button><button type="submit" class="primary" id="woBuild">Build</button></div>
    <div class="wo-dlg-status" id="woStatus" hidden></div>
    <div class="wo-dlg-body" id="woFormBody">
      <div class="wo-dlg-col">
        <div class="wo-field"><label for="woAgent">Agent</label><select id="woAgent"><option value="">Loading&hellip;</option></select><p class="hint">The agent that runs it, with its tools and permissions.</p></div>
        <div class="wo-field"><label for="woText">Your workflow</label><textarea id="woText" placeholder="Every Monday, find blog ideas on the web, ask me on Slack to pick one, draft it, and let me review it before it goes up."></textarea><p class="hint">What starts it, the steps in order, and where you want to choose or approve.</p></div>
      </div>
      <div class="wo-dlg-col">
        <div class="wo-field"><span class="wo-field-k">What happens next</span><p class="hint">LoopEngine builds it on the agent: each step matched to a tool, where it asks you, and its permissions. It stops to tell you if something it needs is missing, and when it's done, what's left to set up. This can take a few minutes.</p></div>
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
  function openNew(opts) {
    opts = opts || {};
    wantAgent = opts.agent || '';
    forGoal = opts.goal && opts.goalJob ? { goal: opts.goal, job: opts.goalJob, step: opts.goalStep || '' } : null;
    startNow = Boolean(opts.go);
    if (typeof opts.description === 'string') document.getElementById('woText').value = opts.description;
    if (built && wantAgent) agentSelect.value = wantAgent;
    foot.textContent = '';
    if (!dlg.open) dlg.showModal();
    document.getElementById('woText').focus();
    if (built) { if (startNow) { startNow = false; form.requestSubmit(); } return; }
    fetch('/workflows', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
      built = d;
      var agents = (d.agents || []).map(function (a) { return typeof a === 'string' ? { name: a } : a; });
      agentSelect.innerHTML = (agents.length === 1 ? '' : '<option value="">Choose an agent</option>') + agents.map(function (a) {
        return '<option value="' + esc(a.name) + '">' + esc(a.displayName || a.name) + '</option>';
      }).join('');
      if (wantAgent) agentSelect.value = wantAgent;
      if (startNow && agents.length && d.ready) { startNow = false; form.requestSubmit(); return; }
      if (!agents.length) foot.innerHTML = '<span class="error">There are no agents yet. <a href="/agents?new=1">Create one</a> first.</span>';
      else if (!d.ready) foot.innerHTML = '<span class="error">Building needs a model: set one on an agent and add its key under <a href="/config?section=models">Models</a>.</span>';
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
  function show(html) { formBody.hidden = true; statusBox.hidden = false; buildBtn.hidden = true; statusBox.innerHTML = html; foot.textContent = ''; }
  function backToForm(error) {
    building = null;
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
        '<div class="wo-row-actions"><a class="le-btn-dark" href="/agents?new=1&workflow=' + encodeURIComponent(job.description) + '">Create a new agent for it</a><button type="button" class="wo-plain" data-wo="fit-ok">Add it to ' + esc(agentName(job.agent)) + ' anyway</button></div>');
      statusBox.querySelector('[data-wo="fit-ok"]').addEventListener('click', function () { job.fitOk = true; next(job); });
      return;
    }
    var missing = (job.planned.requirements || []).filter(function (r) { return !r.ready; });
    if (missing.length) {
      var safeHref = function (u) {
        if (!u || typeof u !== 'string') return '';
        var s = u.trim(), lo = s.toLowerCase();
        return (lo.indexOf('https://') === 0 || lo.indexOf('http://') === 0 || (s.charAt(0) === '/' && s.charAt(1) !== '/')) ? s : '';
      };
      show('<h3>Before it can be created</h3><p>' + esc(p.name) + ' needs ' + (missing.length === 1 ? 'this' : 'these') + ' first. Add ' + (missing.length === 1 ? 'it' : 'them') + ' (it opens in a new tab), then check again.</p>' +
        '<ul class="wo-list">' + missing.map(function (r) { var h = safeHref(r.href); return '<li><span class="wo-tag bad">Missing</span><strong>' + esc(r.title) + '</strong><span class="wo-k">' + esc(r.todo || '') + '</span>' + (h ? '<a href="' + esc(h) + '" target="_blank" rel="noopener">Open</a>' : '') + '</li>'; }).join('') + '</ul>' +
        '<div class="wo-row-actions"><button type="button" class="le-btn-dark" data-wo="recheck">Check again</button><span class="wo-k" data-wo="recheck-status"></span></div>');
      statusBox.querySelector('[data-wo="recheck"]').addEventListener('click', function (ev) {
        ev.currentTarget.disabled = true;
        statusBox.querySelector('[data-wo="recheck-status"]').textContent = 'Checking' + ELLIPSIS;
        api('/workflows/check', { plan: p, agent: job.planned.agent || job.agent }).then(function (r) {
          if (!r.ok) return backToForm(r.body.error || 'Could not check.');
          job.planned.requirements = r.body.requirements;
          job.planned.check = r.body.check;
          next(job);
        }).catch(function (err) { backToForm(err.message); });
      });
      return;
    }
    create(job);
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
  // Done: what was made, and what's left to set up.
  function done(c, goal) {
    building = null;
    forGoal = null;
    document.getElementById('woText').value = '';
    var href = '/agents/config?agent=' + encodeURIComponent(c.agent) + '&tab=workflows&workflow=' + encodeURIComponent(c.workflowId || '');
    var left = [];
    if (c.schedule) left.push('<li><span class="wo-tag warn">Paused</span>Its schedule, ' + esc(c.schedule.description) + ', is off until you turn it on in its Triggers tab.</li>');
    if (c.scheduleError) left.push('<li><span class="wo-tag bad">Not made</span>The schedule: ' + esc(c.scheduleError) + '</li>');
    if (c.webhook) left.push('<li style="display:grid"><span><span class="wo-tag warn">Off</span> Its webhook, ' + esc(c.webhook.trigger.name) + ': copy this URL into ' + esc(c.webhook.trigger.verify.sender === 'custom' ? 'your app' : c.webhook.trigger.verify.sender) + ' (it' + String.fromCharCode(8217) + 's shown only now), then add the signing secret on its Triggers tab to turn it on.</span>' +
      '<span class="wo-hook"><input readonly value="' + esc(c.webhook.url) + '" data-wo="hook-url"><button type="button" class="wo-plain" data-wo="hook-copy">Copy</button></span></li>');
    if (c.webhookError) left.push('<li><span class="wo-tag bad">Not made</span>The webhook: ' + esc(c.webhookError) + '</li>');
    if (c.loadError) left.push('<li><span class="wo-tag bad">Error</span>The agent didn' + String.fromCharCode(8217) + 't load: ' + esc(c.loadError) + '</li>');
    ((c.abilities && c.abilities.failed) || []).forEach(function (f) { left.push('<li><span class="wo-tag bad">Not installed</span><strong>' + esc(f.name) + '</strong><span class="wo-k">' + esc(f.error) + '</span></li>'); });
    (c.keptDecisions || []).forEach(function (k) { left.push('<li><span class="wo-tag warn">Kept</span><code>' + esc(k.tool) + '</code> still ' + esc(KEPT[k.has] || k.has) + '; the workflow wanted it to ' + esc(WANTED[k.wants] || k.wants) + '. Change it on the agent' + String.fromCharCode(8217) + 's Permissions tab.</li>'); });
    (c.checklist || []).forEach(function (it) {
      var h = typeof it.href === 'string' && (it.href.indexOf('https://') === 0 || it.href.indexOf('http://') === 0 || (it.href.charAt(0) === '/' && it.href.charAt(1) !== '/')) ? it.href : '';
      left.push('<li><span class="wo-tag warn">To do</span>' + (h ? '<a href="' + esc(h) + '">' + esc(it.label) + '</a>' : esc(it.label)) + '</li>');
    });
    show('<h3>' + esc(c.workflow) + ' is ready</h3><p>Added to ' + esc(agentName(c.agent)) + '.</p>' +
      (left.length ? '<div class="wo-k">Left to set up</div><ul class="wo-list">' + left.join('') + '</ul>' : '<p class="wo-k"><span class="wo-tag good">Ready</span> Nothing left to set up.</p>') +
      '<div class="wo-row-actions"><a class="le-btn-dark" href="' + href + '">Open the workflow</a>' +
        (goal ? '<a class="wo-plain" href="/goals?goal=' + encodeURIComponent(goal.goal) + '">Back to your goal</a>' : '<a class="wo-plain" href="/playground?agent=' + encodeURIComponent(c.agent) + '">Try it in Chat</a>') + '</div>');
    cancelBtn.textContent = 'Close';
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
    if (text.length < 10) { foot.innerHTML = '<span class="error">Say what the workflow should do: what starts it and its steps.</span>'; return; }
    if (built && !built.ready) { foot.innerHTML = '<span class="error">Building needs a model: set one on an agent and add its key under <a href="/config?section=models">Models</a>.</span>'; return; }
    building = { agent: agent, description: text, started: Date.now(), goal: forGoal };
    cancelBtn.textContent = 'Cancel';
    plan(building);
  });
  window.leNewWorkflow = { open: openNew };
})();
</script>`
