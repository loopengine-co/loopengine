// Workflow Overview, Draft & Test, Feedback/Auto-improve, Versions tabs, and card wiring.
export const workflowsTabsScript: string = `  // The Versions tab: each version of the workflow (its name, inputs,
  // model, tools, triggers, instructions and result format) as a card, newest first, with who saved it, when and why.
  // View shows it in full, Compare what changed from the version before
  // it, and Restore makes it the workflow's draft, to review and publish
  // as the next version. Filled by loadWorkflowVersions.
  // The Feedback tab: what people said about this workflow's results,
  // from the Inbox, a messaging app's links, an email or another platform
  // (each piece says where), and Self-Improve: changes to its prompt
  // suggested from that feedback, to review and add to its draft. Filled by loadWorkflowFeedback.
  // Overview: what it does, then how it starts (its triggers, in full) and
  // where its messages go (folded: a long form, set once).
  // Overview: is it OK, what it does and what it takes and gives. How it
  // starts, its model and tools, and where its messages go are tabs of
  // their own (Tools, Triggers, Delivery).
  function workflowSectionHead(title, hint) { return '<div class="wf-ov-head"><h4 class="wf-sub">' + title + '</h4><span class="hint">' + hint + '</span></div>'; }
  function workflowOverviewTabHtml(w, name, params) {
    return '<div class="wf-ov">' + workflowStatusHtml(w, name) + workflowOverviewHtml(w, name, params) + '</div>';
  }
  // Tools: its own model and tools (the agent's unless it says otherwise).
  function workflowToolsTabHtml(w) {
    return '<div class="wf-ov">' + workflowModelHtml(w) + workflowToolsHtml(w) + '</div>';
  }
  // Triggers: the ways a run starts.
  function workflowTriggersTabHtml(w, name, params) {
    return '<div class="wf-ov"><section class="wf-section wf-sec-triggers">' + workflowSectionHead('How it starts', 'Run it yourself, on a schedule, when another app says so, or from your own app') + workflowTriggersHtml(w, name, params) + '</section></div>';
  }
  // Delivery: where its messages go, and starting it from code.
  function workflowDeliveryTabHtml(w, name) {
    return '<div class="wf-ov"><section class="wf-section wf-sec-messages">' + workflowSectionHead('Delivery &amp; notifications', 'Where this workflow sends approvals, results, and updates (saved live)') + workflowMessagesHtml(w, name) + '</section>' +
      workflowDevHtml(w, name) + '</div>';
  }

  // The top of Overview: is it OK? Its last run, its next, what waits for
  // you, inherited guardrails; then Run now and Edit.
  function workflowStatusHtml(w, name) {
    var last = workflowLastRun(w);
    var when = function (t) { return new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); };
    var lastHtml = !last ? '<span class="wf-st-v muted">No runs yet</span>'
      : '<span class="wf-st-v">' + (last.status === 'done' ? '<span class="le-pill good">Done</span>'
          : last.status === 'error' ? '<span class="le-pill bad">Failed</span>'
          : last.status === 'awaiting_approval' ? '<span class="le-pill ask">Waiting</span>'
          : '<span class="le-pill accent">Running</span>') + ' ' + escapeHtml(when(last.started_at)) + '</span>';
    var next = (w.schedules || []).filter(function (x) { return x.status === 'scheduled' && x.nextRunAt; })
      .map(function (x) { return x.nextRunAt; }).sort()[0];
    var hooks = w.webhooks || 0;
    var nextHtml = next ? '<span class="wf-st-v">' + escapeHtml(when(next)) + '</span>'
      : '<span class="wf-st-v muted">' + (hooks ? 'When another app calls it' : 'When someone runs it') + '</span>';
    var waiting = (w.recentRuns || []).filter(function (r) { return r.status === 'awaiting_approval'; }).length;
    var waitHtml = waiting
      ? '<a class="wf-st-v wf-st-wait" href="/inbox">' + waiting + ' waiting for you</a>'
      : '<span class="wf-st-v muted">Nothing</span>';
    var gCount = currentCfg && currentCfg.guards && currentCfg.guards.state === 'active' ? currentCfg.guards.count : 0;
    var rCount = currentCfg && currentCfg.permissions && currentCfg.permissions.rules ? currentCfg.permissions.rules.length : 0;
    var guardText = (gCount ? gCount + (gCount === 1 ? ' guard' : ' guards') + ' ' + String.fromCharCode(183) + ' ' : '') +
      (rCount ? rCount + (rCount === 1 ? ' rule' : ' rules') : (currentCfg && currentCfg.permissions ? defaultDecisionText(currentCfg.permissions.defaultDecision) : 'Agent policies'));
    var guardHtml = '<a class="wf-st-v" href="/agents/config?agent=' + encodeURIComponent(name || currentName || '') + '&tab=policies">' + escapeHtml(guardText) + '</a>';
    var item = function (k, v, cls) { return '<div class="wf-st-item' + (cls ? ' ' + cls : '') + '"><span class="wf-st-k">' + k + '</span>' + v + '</div>'; };
    return '<div class="wf-status">' +
      item('Last run', '<span class="wf-st-row">' + lastHtml + (last ? '<button type="button" class="wf-link wf-st-runs" data-goto-tab="runs">See runs</button>' : '') + '</span>') +
      item('Next run', nextHtml) +
      item('Needs you', waitHtml, waiting ? 'is-warn' : '') +
      item('Guardrails', guardHtml) +
    '</div>';
  }


  // Draft & Test: changing it, in order. 1. Edit (the draft, and what
  // Self-Improve suggests from feedback); 2. Check the change on its test
  // cases; 3. Publish. The live version runs until then.
  function workflowDraftTestHtml(w) {
    var d = w.draft;
    var RSQ = String.fromCharCode(8217);
    var nudges = nudgeChannels(w);
    var evals = w.evals || { cases: [], rounds: [] };
    var step = function (n, title, hint, body, state) {
      return '<section class="wf-step' + (state ? ' is-' + state : '') + '"><div class="wf-step-head"><span class="wf-step-n">' + n + '</span><h3>' + title + '</h3>' + (hint ? '<span class="hint">' + hint + '</span>' : '') + '</div><div class="wf-step-body">' + body + '</div></section>';
    };
    var nCases = (evals.cases || []).length;
    var draftRound = d ? (evals.rounds || []).filter(function (r) { return r.mode === 'compare' && r.draft && r.draft.savedAt === d.savedAt; })[0] : null;
    var draftPassed = Boolean(draftRound && nCases && (evals.cases || []).every(function (c) {
      var x = (draftRound.cases || []).filter(function (y) { return y.caseId === c.id; })[0];
      return x && x.judgment && !x.judgment.judgeError && x.judgment.verdict !== 'worse' && x.judgment.verdict !== 'mixed';
    }));
    var needsTest = Boolean(d && nCases > 0 && !draftPassed);
    var step1State = d ? 'done' : 'now';
    var step2State = !d ? '' : (nCases > 0 && draftPassed) ? 'done' : (nCases > 0 ? 'now' : '');
    var step3State = !d ? '' : needsTest ? '' : 'now';
    var at = d ? new Date(d.savedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    var edit = (d
        ? '<div class="wf-step-bar"><span><span class="le-pill warn">Draft</span> Saved' + (d.savedBy ? ' by ' + escapeHtml(d.savedBy) : '') + ', ' + escapeHtml(at) + '. Live runs keep using the published version until you publish.</span><span class="wf-draft-actions"><button type="button" class="wf-step-edit">Edit draft</button><button type="button" class="delete-btn wf-step-discard">Discard</button></span></div>'
        : '<div class="wf-step-bar"><span>No draft yet. Editing creates a draft ' + String.fromCharCode(8212) + ' live runs stay unchanged until you publish.</span><button type="button" class="le-btn-dark wf-step-edit">Edit workflow</button></div>') +
      '<div class="wf-fb-improve-host"><p class="hint" style="margin:0">Loading' + String.fromCharCode(8230) + '</p></div>';
    var publish = !d
      ? '<p class="hint" style="margin:0">Nothing to publish yet ' + String.fromCharCode(8212) + ' draft your changes in step 1 first.</p>'
      : needsTest
        ? '<div class="wf-step-bar"><span>Evaluate it in step 2 before publishing.</span><button type="button" class="plain wf-step-publish">Review draft</button></div>'
        : '<div class="wf-step-bar"><span>' + (draftPassed ? 'All eval cases passed ' + String.fromCharCode(8212) + ' ready to make this version live.' : 'Review what changed, then make this version live.') + '</span><button type="button" class="le-btn-dark wf-step-publish">Review and publish</button></div>';
    return '<div class="wf-steps">' +
      step(1, 'Draft your changes', 'edit manually, or apply suggestions from feedback', edit, step1State) +
      step(2, 'Evaluate your draft', 'replay real past runs against the published version', '<div class="wf-eval-host">' + workflowEvaluationHtml(w) + '</div>', step2State) +
      step(3, 'Publish', 'make the draft the live version', publish, step3State) +
      '</div>';
  }

  function workflowFeedbackHtml() {
    return '<div class="wf-fb"><p class="hint" style="margin:0">Loading' + String.fromCharCode(8230) + '</p></div>';
  }

  var FB_SOURCES = { inbox: 'Inbox', console: 'Console', slack: 'Slack', telegram: 'Telegram', lark: 'Lark', email: 'Email', webhook: 'Your app (callback)', link: 'Link', api: 'API', unknown: 'Earlier' };

  function feedbackItemHtml(i, name) {
    var verdict = i.verdict === 'good' ? '<span class="le-pill good">Good</span>' : i.verdict === 'bad' ? '<span class="le-pill bad">Needs work</span>' : '';
    var remember = i.remember ? '<span class="le-pill good" title="Asked to follow this from now on">Always follow this</span>' : '';
    var edit = i.edit === 'heavy' ? '<span class="le-pill warn">Changed a lot</span>' : i.edit === 'light' ? '<span class="le-pill neutral">Changed a little</span>' : i.edit === 'none' ? '<span class="le-pill neutral">Used as is</span>' : '';
    var when = new Date(i.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    var overruled = (i.decisions || []).length ? '<span class="le-pill warn">' + ((i.decisions || []).some(function (d) { return d.edited; }) ? 'Action changed' : 'Action denied') + '</span>' : '';
    var asked = (i.answers || []).length ? '<span class="le-pill neutral">Asked again</span>' : '';
    var given = i.verdict || i.edit || i.note;
    return '<li class="wf-fb-item"><div class="wf-fb-item-head">' + verdict + edit + remember + overruled + asked +
        (given ? '<span class="wf-fb-src">' + escapeHtml(FB_SOURCES[i.source || 'unknown'] || i.source) + '</span>' : '') +
        (i.by ? '<span class="hint" style="margin-left:0">' + escapeHtml(i.by) + '</span>' : '') +
        '<span class="hint">' + escapeHtml(when) + (i.workflowVersion ? DOT + 'v' + i.workflowVersion : '') + DOT + '<a href="#" class="wf-link wf-fb-trace" data-run="' + escapeHtml(i.runId) + '">trace</a></span></div>' +
      (i.note ? '<p class="wf-fb-note">' + String.fromCharCode(8220) + escapeHtml(i.note) + String.fromCharCode(8221) + '</p>' : '') +
      (i.decisions || []).map(function (d) {
        var who = d.by ? ' <span class="hint" style="margin-left:0">' + escapeHtml(d.by) + '</span>' : '';
        return d.edited
          ? '<div class="wf-fb-act"><span><b>' + escapeHtml(d.tool) + '</b> changed before it ran' + who + '</span><div class="wf-fb-pair"><pre>' + escapeHtml(d.before || '') + '</pre><pre>' + escapeHtml(d.after || '') + '</pre></div></div>'
          : '<div class="wf-fb-act"><span><b>' + escapeHtml(d.tool) + '</b> denied' + who + '</span>' + (d.reason ? '<p class="wf-fb-note">' + String.fromCharCode(8220) + escapeHtml(d.reason) + String.fromCharCode(8221) + '</p>' : '') + '</div>';
      }).join('') +
      (i.answers || []).map(function (a) {
        return '<div class="wf-fb-act"><span>Asked in ' + a.asked + ' runs: <b>' + escapeHtml(a.question) + '</b></span><span class="hint" style="margin-left:0">Answered ' + String.fromCharCode(8220) + escapeHtml(a.answer) + String.fromCharCode(8221) + '</span></div>';
      }).join('') +
      (i.inputs ? '<span class="hint">' + escapeHtml(i.inputs) + '</span>' : '') +
      '<details><summary>' + (i.final ? 'Its result, and what was used instead' : 'Its result') + '</summary><div class="wf-fb-pair"' + (i.final ? '' : ' style="grid-template-columns:minmax(0,1fr)"') + '>' +
        '<pre>' + escapeHtml(i.result || '(none)') + '</pre>' + (i.final ? '<pre>' + escapeHtml(i.final) + '</pre>' : '') + '</div></details></li>';
  }

  // The nudge's label: how the draft prepared for it did.
  function nudgeLabel(prep) {
    if (!prep) return 'Ready to improve.';
    if (prep.open && prep.open.length) return 'Needs your input.';
    return prep.state === 'passed' ? 'Draft ready to review.' : prep.state === 'failed' ? 'Draft not ready.' : prep.state === 'untested' ? 'Draft ready, not evaluated.' : 'Ready to improve.';
  }

  // Whether it's worth improving from what people said since its current
  // version, and why not yet (FeedbackReadiness in web/workflow-feedback.ts).
  function readinessText(f) {
    var r = f.readiness || {};
    var since = f.version ? ' since v' + f.version : '';
    if (r.ready) return 'ready to improve' + since + (r.pattern ? ': ' + r.pattern : '');
    return 'not enough feedback yet' + since + (r.why ? ': ' + r.why : '');
  }

  // How a published Self-Improve version is doing (web/workflow-health.ts's
  // ImprovementOutcome), in a line on the Activity and Feedback tabs: still
  // watching, fixed, not fixed yet (suggest again, or restore the version
  // before), or got worse (restore it).
  function improvementBannerHtml(o) {
    if (!o) return '';
    var tone = { watching: 'neutral', improved: 'good', unchanged: 'warn', regressed: 'bad' }[o.status] || 'neutral';
    var restore = '<button type="button" class="' + (o.status === 'regressed' ? 'primary' : 'plain') + ' wf-imp-restore" data-version="' + o.previousVersion + '">Restore v' + o.previousVersion + '</button>';
    var actions = o.status === 'improved' ? '<button type="button" class="plain wf-imp-dismiss">Done</button>'
      : o.status === 'unchanged' ? '<button type="button" class="plain wf-imp-suggest">Suggest again</button>' + restore
      : o.status === 'regressed' ? restore : '';
    return '<div class="wf-imp is-' + tone + '"><span>' + escapeHtml(o.text) + '</span>' + (actions ? '<span class="wf-imp-actions">' + actions + '</span>' : '') + '<span class="hint wf-imp-status" role="status"></span></div>';
  }
  function wireImprovementBanner(box, name, card, base) {
    var bar = box.querySelector('.wf-imp');
    if (!bar) return;
    var status = bar.querySelector('.wf-imp-status');
    var dismiss = bar.querySelector('.wf-imp-dismiss');
    if (dismiss) dismiss.addEventListener('click', function () {
      dismiss.disabled = true;
      fetchJsonRetryOnce(base + '/improvement', { method: 'DELETE' }).then(function (r) { if (r.ok) bar.remove(); else dismiss.disabled = false; });
    });
    var again = bar.querySelector('.wf-imp-suggest');
    if (again) again.addEventListener('click', function () {
      showWorkflowTab(card, 'feedback');
      var go = card.querySelector('.wf-fb-go');
      if (go && !go.disabled) go.click();
    });
    var restore = bar.querySelector('.wf-imp-restore');
    // One click: the version before is live again, as the next version. A
    // draft someone is working on stays as it is.
    if (restore) restore.addEventListener('click', function () {
      restore.disabled = true;
      status.textContent = 'Restoring' + String.fromCharCode(8230);
      fetchJsonRetryOnce(base + '/rollback', { method: 'POST' }).then(function (r) {
        if (!r.ok) { restore.disabled = false; status.textContent = r.body.error || 'Could not restore it'; return; }
        bar.className = 'wf-imp is-good';
        bar.innerHTML = '<span>v' + r.body.to + ' is live again' + (r.body.version ? ' (saved as v' + r.body.version + ')' : '') + '.</span>';
        loadWorkflowsSection(name);
      });
    });
  }

  // Auto-improve: gathering feedback, drafting a fix and evaluating it on
  // its own, weekly or continuously; and Auto-publish, which needs it on.
  var AI_ICON_SPARK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>';
  var AI_ICON_LIVE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="M5 12l7-7 7 7"/></svg>';
  function autoImproveHtml(n) {
    var RSQ = String.fromCharCode(8217);
    var DOT = ' ' + String.fromCharCode(183) + ' ';
    var cad = n.cadence === 'continuous' ? 'continuous' : 'weekly';
    var seg = function (value, label) {
      return '<button type="button" role="radio" class="wf-ai-cad" data-cadence="' + value + '" aria-checked="' + (cad === value) + '"' + (n.autoImprove ? '' : ' disabled') + '>' + label + '</button>';
    };
    var state = n.autoImprove ? 'On' + DOT + (cad === 'weekly' ? 'Weekly' : 'Continuously') : 'Off';
    return '<div class="wf-ai' + (n.autoImprove ? ' is-on' : '') + '">' +
      '<div class="wf-ai-head">' +
        '<span class="wf-ai-icon">' + AI_ICON_SPARK + '</span>' +
        '<span class="wf-ai-text"><span class="wf-ai-title">Auto-improve <span class="le-pill ' + (n.autoImprove ? 'accent' : 'neutral') + '">' + state + '</span></span>' +
          '<span class="hint">Gathers feedback, drafts a fix and evaluates it on its own, then tells you how it did.' + (n.autoImprove ? '' : ' Off: only when you press Suggest improvements.') + '</span></span>' +
        '<input type="checkbox" class="wfm-switch wf-ai-on"' + (n.autoImprove ? ' checked' : '') + ' aria-label="Auto-improve">' +
      '</div>' +
      '<div class="wf-ai-body">' +
        '<div class="wf-ai-line"><span class="wf-ai-k">How often</span>' +
          '<span class="le-seg wf-ai-seg" role="radiogroup" aria-label="How often">' + seg('weekly', 'Weekly') + seg('continuous', 'Continuously') + '</span>' +
          '<span class="hint">' + (cad === 'weekly' ? 'At most once a week, from the week' + RSQ + 's feedback.' : 'As soon as there' + RSQ + 's enough feedback, at most once a day.') + '</span></div>' +
        '<div class="wf-ai-line wf-ai-pub' + (n.autoPublish ? ' is-on' : '') + '">' +
          '<span class="wf-ai-icon is-sm">' + AI_ICON_LIVE + '</span>' +
          '<span class="wf-ai-text"><span class="wf-ai-title">Auto-publish</span><span class="hint">' + (n.autoImprove ? 'A fix that passes its evaluation goes live by itself; off, it waits for you to publish.' : 'Needs Auto-improve on.') + '</span></span>' +
          '<input type="checkbox" class="wfm-switch wf-ap-on"' + (n.autoPublish ? ' checked' : '') + (n.autoImprove ? '' : ' disabled') + ' aria-label="Auto-publish">' +
        '</div>' +
        '<details class="wf-fb-auto-more"><summary>How it decides</summary><p class="hint">A prepared fix goes live without anyone pressing Publish only when it' + RSQ + 's better on the flagged runs, worse on none of its eval cases, changes only the instructions and leaves no question for you. A version that gets worse is put back by itself. Where you' + RSQ + 're told: <a href="#" class="wf-link wf-fb-to-messages">Delivery</a>.</p></details>' +
      '</div>' +
      '<span class="hint wf-ai-status" role="status"></span></div>';
  }
  function wireAutoImprove(name, card, base, root) {
    var box = root.querySelector('.wf-ai');
    if (!box) return;
    var id = card.dataset.workflow;
    var on = box.querySelector('.wf-ai-on');
    var pub = box.querySelector('.wf-ap-on');
    var st = box.querySelector('.wf-ai-status');
    var to = box.querySelector('.wf-fb-to-messages');
    if (to) to.addEventListener('click', function (ev) { ev.preventDefault(); showWorkflowTab(card, 'delivery'); });
    var save = function (changed) {
      var cad = box.querySelector('.wf-ai-cad[aria-checked="true"]');
      var reqBody = { autoImprove: on.checked, cadence: cad ? cad.dataset.cadence : 'weekly', autoPublish: on.checked && pub.checked };
      st.textContent = 'Saving' + String.fromCharCode(8230);
      fetchJsonRetryOnce(base + '/nudges', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(reqBody) }).then(function (r) {
        if (!r.ok) { if (changed && changed.type === 'checkbox') changed.checked = !changed.checked; st.textContent = r.body.error || 'Could not save'; return; }
        if (workflowsById[id]) workflowsById[id].improveNudges = r.body.improveNudges;
        var n = nudgeChannels(workflowsById[id] || r.body);
        // Redrawn as saved: Auto-publish and how often follow Auto-improve.
        var fresh = document.createElement('div');
        fresh.innerHTML = autoImproveHtml(n);
        box.replaceWith(fresh.firstChild);
        wireAutoImprove(name, card, base, root);
        var s2 = root.querySelector('.wf-ai-status');
        if (s2) s2.textContent = !n.autoImprove ? 'Off: nothing is drafted on its own.' : 'Saved: ' + (n.cadence === 'weekly' ? 'weekly' : 'continuously') + (n.autoPublish ? ', and a fix that passes goes live by itself.' : ', and each fix waits for you to publish.');
        syncAutoImprove(card, n);
      }).catch(function (err) {
        if (changed && changed.type === 'checkbox') changed.checked = !changed.checked;
        st.textContent = (err && err.message) || 'Could not save';
      });
    };
    on.addEventListener('change', function () { save(on); });
    pub.addEventListener('change', function () { save(pub); });
    box.querySelectorAll('.wf-ai-cad').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.getAttribute('aria-checked') === 'true') return;
        box.querySelectorAll('.wf-ai-cad').forEach(function (x) { x.setAttribute('aria-checked', String(x === b)); });
        save();
      });
    });
  }
  // What else on the page follows it: the tag under the title, Versions'
  // note, and Delivery's row for improvements.
  function syncAutoImprove(card, n) {
    var tag = card.querySelector('.wf-page-auto');
    if (tag) tag.hidden = !n.autoPublish;
    var vnote = card.querySelector('.wf-versions-auto');
    if (vnote) vnote.hidden = !n.autoPublish;
    var t = nudgeText(n.autoPublish, !n.autoImprove);
    var fill = function (sel, html) { var el = card.querySelector(sel); if (el) el.innerHTML = html; };
    fill('.wf-msg-nudges-h', t.title);
    fill('.wf-msg-nudges-short', t.short);
    fill('.wf-msg-nudges-sub', t.hint);
    fill('.wf-msg-nudge-inbox', t.inbox);
    fill('.wf-msg-nudge-chat', t.chat);
    fill('.wf-msg-nudge-app', t.app);
    // Delivery's row: greyed, its switches still, while Auto-improve is off.
    var row = card.querySelector('tr.wf-msg-nudges');
    if (row) {
      row.classList.toggle('is-off', !n.autoImprove);
      row.querySelectorAll('input[data-base-disabled]').forEach(function (x) { x.disabled = x.dataset.baseDisabled === 'true' || !n.autoImprove; });
    }
  }

  function loadWorkflowFeedback(name, card, base) {
    // What people said, under Runs; improving it from that, Draft & Test's step 1.
    var box = card.querySelector('.wf-fb');
    var imp = card.querySelector('.wf-fb-improve-host');
    if (!box) return;
    var id = card.dataset.workflow;
    fetchJsonRetryOnce(base + '/feedback').then(function (r) {
      if (!r.ok) { box.innerHTML = '<p class="error">Could not load its feedback: ' + escapeHtml(r.body.error || 'unknown error') + '</p>'; if (imp) imp.innerHTML = ''; return; }
      var f = r.body;
      var w = workflowsById[id] || {};
      var nudges = nudgeChannels(w);
      var nudge = f.nudge && f.nudge.kind !== 'regressed' ? f.nudge : null;
      var prep = nudge && nudge.prepared;
      var prepared = prep && w.draft && (prep.state === 'passed' || prep.state === 'failed' || prep.state === 'untested');
      var toChat = (w.delivery && w.delivery.result_to_chat) || (w.schedules || []).some(function (x) { return x.notify && x.status !== 'cancelled'; });
      var srcs = Object.keys(f.sources || {}).map(function (k) { return '<span class="wf-fb-src">' + escapeHtml(FB_SOURCES[k] || k) + ' ' + f.sources[k] + '</span>'; }).join('');
      var stat = function (cls, n, label) { return '<div class="wf-fb-stat ' + cls + '"><b>' + n + '</b><span>' + label + '</span></div>'; };
      box.innerHTML =
        '<section class="wf-section"><div class="wf-sub-row"><h4 class="wf-sub">What people said</h4><span class="hint">Last ' + f.days + ' days</span></div>' +
          '<div class="wf-fb-stats">' + stat('', f.total + '<span class="hint" style="font-size:13px;font-weight:400"> of ' + f.runs + '</span>', 'runs got feedback') + stat('good', f.good, 'Good') + stat('bad', f.bad, 'Needs work') + stat('', f.edited, 'Changed before use') + stat('', f.overruled, 'Actions denied or changed') + '</div>' +
          (srcs ? '<div class="wf-fb-sources">From ' + srcs + '</div>' : '') + '</section>' +
        '<section class="wf-section"><h4 class="wf-sub">Feedback</h4>' +
          (f.items.length ? '<ul class="wf-fb-list">' + f.items.map(function (i) { return feedbackItemHtml(i, name); }).join('') + '</ul>' : '<p class="hint" style="margin:0">None yet.</p>') + '</section>' +
        // How people give feedback: folded, like Overview's For developers.
        '<details class="wf-section wf-fb-from"><summary><h4 class="wf-sub">Where feedback comes from</h4><span class="hint">The Inbox, your messaging app, or your own app</span></summary><div class="wf-fb-ways">' +
          '<div class="wf-fb-way"><b>Inbox</b><span>Under each finished run' + RSQ + 's conversation: Good or Needs work, a note, and the result as it should have been.</span></div>' +
          '<div class="wf-fb-way"><b>Messaging apps</b><span>' + (toChat ? 'Each result posted to chat ends with Good and Needs work links.' : 'Turn on ' + String.fromCharCode(8220) + 'result to chat' + String.fromCharCode(8221) + ' in Messaging, and each result posted ends with Good and Needs work links.') + '</span></div>' +
          '<div class="wf-fb-way"><b>Other platforms</b><span>Each finished run' + RSQ + 's callback has a <code>feedback_url</code> to post to.</span>' +
            '<span>Or with an API key:</span><pre>POST /agents/' + escapeHtml(name) + '/runs/&lt;runId&gt;/feedback' + String.fromCharCode(10) + '{ "verdict": "bad", "note": "...", "final": "...", "remember": true, "source": "api", "by": "jane@acme.com" }</pre></div>' +
        '</div></details>';
      if (imp) imp.innerHTML =
        // A regression has the line above, with Restore: not this too.
        (nudge ? '<div class="wf-fb-nudge-box"><div class="wf-fb-nudge"><span><b>' + nudgeLabel(prep) + '</b> ' + escapeHtml(nudge.summary) + '</span><button type="button" class="wf-link wf-fb-notnow">Not now</button></div>' +
          // Questions the prepared draft left for a person: answered here, no new suggestion first.
          (prep && prep.open && prep.open.length ? openQuestionsHtml(prep.open) : '') + '</div>' : '') +
        '<section class="wf-fb-improve"><div class="wf-fb-improve-head"><h3>Improve from feedback</h3></div>' +
          '<p>Learns from your feedback on past runs and suggests improvements for your draft.</p>' +
          autoImproveHtml(nudges) +
          '<div class="wf-fb-improve-bar">' +
            // A draft prepared and tested already: reviewing it comes first.
            (prepared ? '<button type="button" class="le-btn-dark wf-fb-review">Review prepared draft</button><button type="button" class="plain wf-fb-go"' + (f.actionable ? '' : ' disabled') + '>Suggest again</button>'
              : '<button type="button" class="' + (f.actionable ? 'le-btn-dark' : 'plain') + ' wf-fb-go"' + (f.actionable ? '' : ' disabled') + '>Suggest improvements</button>') +
            '<span class="hint">' + (f.actionable ? f.actionable + ' run' + (f.actionable === 1 ? '' : 's') + ' to learn from' + DOT + readinessText(f) : 'No feedback to learn from yet ' + String.fromCharCode(8212) + ' mark a run as needs work or add a note in Inbox or Runs.') + '</span></div>' +
          '<div class="wf-fb-sugg" hidden></div>' +
          '</section>';
      var trace = function (ev) {
        var a = ev.target.closest('.wf-fb-trace');
        if (!a) return;
        ev.preventDefault();
        openRunTrace(name, card, a.getAttribute('data-run'));
      };
      box.addEventListener('click', trace);
      var ib = imp || box;
      wireAutoImprove(name, card, base, ib);
      var go = ib.querySelector('.wf-fb-go');
      if (go) go.addEventListener('click', function () {
        var banner = ib.querySelector('.wf-fb-nudge-box');
        if (banner) banner.remove();
        suggestImprovements(name, card, base, ib);
      });
      var nudgeBox = ib.querySelector('.wf-fb-nudge-box');
      if (nudgeBox) wireOpenQuestions(nudgeBox, name, card, base, ib, []);
      var review = ib.querySelector('.wf-fb-review');
      if (review) review.addEventListener('click', function () { scrollToWfSection(card, '.wf-eval-host'); });
      var notNow = ib.querySelector('.wf-fb-notnow');
      if (notNow) notNow.addEventListener('click', function () {
        notNow.disabled = true;
        fetchJsonRetryOnce(base + '/nudge', { method: 'DELETE' }).then(function (r) {
          if (!r.ok) { notNow.disabled = false; return; }
          ib.querySelector('.wf-fb-nudge-box').remove();
        });
      });
    });
  }

  // Self-Improve: ask for suggestions, show them (each change and why, the
  // prompt's diff, questions only a person can
  // answer), and add what's chosen to the draft.
  // answers: what a person said to the questions it asked last time,
  // written into the prompt this time.
  function suggestImprovements(name, card, base, box, answers) {
    answers = answers || [];
    var go = box.querySelector('.wf-fb-go');
    var panel = box.querySelector('.wf-fb-sugg');
    go.disabled = true;
    go.textContent = 'Reading the feedback' + String.fromCharCode(8230);
    panel.hidden = false;
    panel.innerHTML = '<p class="hint" style="margin:0">' + (answers.length ? 'Writing your answers into the prompt' : 'This takes a minute: the model reads each result and what people said about it') + String.fromCharCode(8230) + '</p>';
    fetchJsonRetryOnce(base + '/improve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(answers.length ? { answers: answers } : {}) }).then(function (r) {
      go.disabled = false;
      go.textContent = 'Suggest again';
      if (!r.ok) { panel.innerHTML = '<p class="error">' + escapeHtml(r.body.error || 'Could not suggest improvements') + '</p>'; return; }
      var sg = r.body;
      var promptChanged = sg.instructions !== sg.from.instructions;
      var toolsChanged = Boolean(sg.toolList);
      var changed = promptChanged || toolsChanged;
      if (!changed) {
        // It may need a fact first: its questions, to answer here.
        panel.innerHTML = (sg.open.length
          ? '<p style="margin:0">' + escapeHtml(sg.summary || 'It needs an answer before it can change the prompt.') + '</p>'
          : '<p style="margin:0"><span class="le-pill good">No changes needed</span> ' + escapeHtml(sg.summary || 'The feedback doesn' + RSQ + 't call for changes to the prompt.') + '</p>') +
          openQuestionsHtml(sg.open);
        wireOpenQuestions(panel, name, card, base, box, answers);
        return;
      }
      panel.innerHTML =
        (sg.summary ? '<p style="margin:0;color:var(--ink)">' + escapeHtml(sg.summary) + '</p>' : '') +
        (sg.changes.length ? '<h4>// Suggested changes</h4><ul class="wf-fb-changes">' + sg.changes.map(function (c) { return '<li><strong>' + escapeHtml(c.what) + '</strong>' + (c.why ? '<span>' + escapeHtml(c.why) + '</span>' : '') + '</li>'; }).join('') + '</ul>' : '') +
        (promptChanged ? '<h4>// The prompt, changed' + (sg.from.drafted ? ' (from its draft)' : '') + '</h4>' + versionDiffHtml(sg.from.instructions, sg.instructions) +
          '<label style="display:flex;gap:8px;align-items:center;font-size:13.5px"><input type="checkbox" class="wf-fb-take-prompt" checked> Add these prompt changes</label>' : '') +
        // Tools its runs would be offered, or no longer: each with the feedback behind it.
        (toolsChanged ? '<h4>// Its tools, changed</h4><ul class="wf-fb-changes wf-fb-tools">' +
            sg.addTools.map(function (t) { return '<li><strong><span class="le-pill good">Offer</span> <code>' + escapeHtml(t.name) + '</code></strong>' + (t.why ? '<span>' + escapeHtml(t.why) + '</span>' : '') + '</li>'; }).join('') +
            sg.removeTools.map(function (t) { return '<li><strong><span class="le-pill bad">Stop offering</span> <code>' + escapeHtml(t.name) + '</code></strong>' + (t.why ? '<span>' + escapeHtml(t.why) + '</span>' : '') + '</li>'; }).join('') +
          '</ul><label style="display:flex;gap:8px;align-items:center;font-size:13.5px"><input type="checkbox" class="wf-fb-take-tools" checked> Add these tool changes</label>' +
          '<p class="wf-fb-tools-note" hidden></p>' : '') +
        (changed ? evalCasesOfferHtml(sg.evalCases) : '') +
        openQuestionsHtml(sg.open) +
        '<div class="wf-fb-improve-bar"><button type="button" class="wf-fb-add">Add to draft</button><button type="button" class="le-btn-dark wf-fb-add wf-fb-add-publish" data-publish-offer hidden>Add and review</button><span class="hint wf-fb-add-status">Then evaluate the draft in step 2, before you publish it.</span></div>' +
        '<p class="hint" style="margin:0">Suggested by ' + escapeHtml(sg.model) + ' from ' + sg.basedOn + ' piece' + (sg.basedOn === 1 ? '' : 's') + ' of feedback.</p>';
      offerPublish(panel);
      wireOpenQuestions(panel, name, card, base, box, answers);
      // A tool to offer that the changed prompt names is offered with the
      // prompt anyway (named tools always are): say so when only the prompt
      // changes are ticked.
      var namedNew = (sg.addTools || []).filter(function (t) { return textNamesTool(sg.instructions, t.name) && !textNamesTool(sg.from.instructions, t.name); }).map(function (t) { return t.name; });
      var toolsNote = panel.querySelector('.wf-fb-tools-note');
      var mismatch = function () {
        var p = panel.querySelector('.wf-fb-take-prompt');
        var t = panel.querySelector('.wf-fb-take-tools');
        return Boolean(namedNew.length && p && p.checked && t && !t.checked);
      };
      var syncToolsNote = function () {
        if (!toolsNote) return;
        toolsNote.hidden = !mismatch();
        toolsNote.innerHTML = namedNew.map(function (n) { return '<code>' + escapeHtml(n) + '</code>'; }).join(', ') + (namedNew.length === 1 ? ' is' : ' are') +
          ' named in the changed prompt, so its runs are offered ' + (namedNew.length === 1 ? 'it' : 'them') + ' with the prompt changes anyway. To leave ' + (namedNew.length === 1 ? 'it' : 'them') + ' out, untick the prompt changes too, or add them and edit the prompt in the draft.';
      };
      panel.querySelectorAll('.wf-fb-take-prompt, .wf-fb-take-tools').forEach(function (c) { c.addEventListener('change', syncToolsNote); });
      syncToolsNote();
      var addButtons = panel.querySelectorAll('.wf-fb-add');
      for (var ab = 0; ab < addButtons.length; ab++) addButtons[ab].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        var andPublish = btn.classList.contains('wf-fb-add-publish');
        var status = panel.querySelector('.wf-fb-add-status');
        var takePrompt = promptChanged && panel.querySelector('.wf-fb-take-prompt') && panel.querySelector('.wf-fb-take-prompt').checked;
        var takeTools = toolsChanged && panel.querySelector('.wf-fb-take-tools') && panel.querySelector('.wf-fb-take-tools').checked;
        var caseBox = panel.querySelector('.wf-fb-take-cases');
        var caseRuns = caseBox && caseBox.checked ? sg.evalCases.flagged.concat(sg.evalCases.good) : [];
        if (!takePrompt && !takeTools && !caseRuns.length) { status.textContent = 'Tick the changes to add them.'; return; }
        for (var d = 0; d < addButtons.length; d++) addButtons[d].disabled = true;
        status.textContent = (andPublish ? 'Publishing' : 'Adding') + String.fromCharCode(8230);
        var id = card.dataset.workflow;
        var w = withDraftFields(workflowsById[id]);
        // The whole editor form, as the workflow stands in its draft, with
        // the prompt changed: the draft keeps everything else as it is.
        var steps = [];
        if (takePrompt || takeTools) steps.push(function () {
          var fields = {
            title: w.title, description: w.description, instructions: takePrompt ? sg.instructions : w.instructions, parameters: w.parameters || {},
            output: w.output || '', outputSchema: w.outputSchema ? JSON.stringify(w.outputSchema, null, 2) : '', model: w.model || null,
          };
          if (takeTools) fields.allowedTools = sg.toolList;
          return fetchJsonRetryOnce(base + '/draft', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(fields) });
        });
        // The flagged runs (and, with no cases yet, good ones) as eval cases:
        // Evaluate checks the fix on them, and every later version too. One
        // that can't be added (already a case, or the case limit) is skipped.
        var casesAdded = 0, evalsNow = null;
        caseRuns.forEach(function (runId) {
          steps.push(function (prev) {
            return fetchJsonRetryOnce(base + '/evals/cases', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ runId: runId, auto: true }) })
              .then(function (r) { if (r.ok) { casesAdded++; evalsNow = r.body; } return prev; });
          });
        });
        steps.reduce(function (p, step) {
          return p.then(function (prev) { if (prev && !prev.ok) return prev; return step(prev); });
        }, Promise.resolve(null)).then(function (last) {
          return last && last.ok && andPublish ? publishSavedDraft(base, ('Self-Improve: ' + (sg.summary || 'changes from feedback')).slice(0, 480)) : last;
        }).then(function (last) {
          if (last && !last.ok) { for (var e = 0; e < addButtons.length; e++) addButtons[e].disabled = false; status.textContent = last.body.error || 'Could not add them'; return; }
          for (var h = 0; h < addButtons.length; h++) addButtons[h].hidden = addButtons[h] !== btn;
          // The Evaluation tab shows the new cases at once.
          if (evalsNow && workflowsById[id]) {
            var ev = { cases: evalsNow.cases, rounds: evalsNow.rounds };
            ['running', 'judge'].forEach(function (k) { if (evalsNow[k] !== undefined) ev[k] = evalsNow[k]; });
            workflowsById[id].evals = ev;
            var evPanel = card.querySelector('.wf-eval-host');
            if (evPanel) { evPanel.innerHTML = workflowEvaluationHtml(workflowsById[id]); loadCandidates(name, card, base); loadCaseDetails(card, base); loadJudge(card, base); loadModelTry(card, base); }
          }
          var cases = casesAdded + ' run' + (casesAdded === 1 ? '' : 's') + ' as eval cases';
          if (!takePrompt && !takeTools) { btn.textContent = casesAdded ? 'Added ' + cases : 'No runs added'; status.textContent = casesAdded ? 'See them in step 2, Evaluate your draft.' : 'They' + RSQ + 're already eval cases, or the workflow has its 30.'; return; }
          var withCases = casesAdded ? ', and ' + cases : '';
          if (takePrompt && !takeTools && namedNew.length) withCases += ' (' + namedNew.join(', ') + ' offered too: the prompt names ' + (namedNew.length === 1 ? 'it' : 'them') + ')';
          if (andPublish) {
            btn.textContent = 'Added to the draft' + withCases;
            status.textContent = 'Review and publish is open: evaluate the draft there before it goes live.';
            return;
          }
          btn.textContent = 'Added to the draft' + withCases;
          status.innerHTML = 'Next: evaluate the draft in step 2, then publish it in step 3.';
          // Draft & Test shows the draft now (step 1 done, step 2 to test it,
          // step 3 to publish), and step 2 is where to go next.
          workflowTabs[id] = 'draft';
          pendingWfSection = TAB_SECTION.evaluation;
          setTimeout(function () { loadWorkflowsSection(name); }, 1200);
          refreshDraft(name, card);
        });
      });
    });
  }

  // The questions only a person can answer, each with a box for the
  // answer; Apply answers & re-suggest writes them into the prompt.
  function openQuestionsHtml(open) {
    if (!open || !open.length) return '';
    return '<h4>// Only you can answer</h4><div class="wf-fb-open">' + open.map(function (q, i) {
      return '<label class="wf-fb-q"><span>' + escapeHtml(q) + '</span><input type="text" class="wf-fb-answer" data-question="' + escapeHtml(q) + '" maxlength="1000" placeholder="Your answer"></label>';
    }).join('') + '<div class="wf-fb-improve-bar"><button type="button" class="wf-fb-apply">Apply answers &amp; re-suggest</button><span class="hint wf-fb-apply-status">Leave one empty to skip it.</span></div></div>';
  }
  function wireOpenQuestions(panel, name, card, base, box, before) {
    var apply = panel.querySelector('.wf-fb-apply');
    if (!apply) return;
    apply.addEventListener('click', function () {
      var given = [].slice.call(panel.querySelectorAll('.wf-fb-answer')).filter(function (i) { return i.value.trim(); })
        .map(function (i) { return { question: i.dataset.question, answer: i.value.trim() }; });
      if (!given.length) { panel.querySelector('.wf-fb-apply-status').textContent = 'Answer at least one question first.'; return; }
      // Earlier answers stay, unless answered again.
      var asked = given.map(function (a) { return a.question; });
      suggestImprovements(name, card, base, box, before.filter(function (a) { return asked.indexOf(a.question) === -1; }).concat(given));
    });
  }

  // With a suggestion: its flagged runs (and, for a workflow with no eval
  // cases yet, good ones) to save as eval cases, ticked unless unticked.
  function evalCasesOfferHtml(offer) {
    if (!offer || !(offer.flagged.length + offer.good.length)) return '';
    var runs = function (n, kind) { return n + ' ' + kind + ' run' + (n === 1 ? '' : 's'); };
    var what = [offer.flagged.length ? runs(offer.flagged.length, 'flagged') : '', offer.good.length ? runs(offer.good.length, 'good') : ''].filter(Boolean).join(' and ');
    var why = offer.good.length
      ? 'Evaluate then checks the fix on the flagged ones, and that what worked still works; every later version is evaluated on them too.'
      : 'Evaluate then checks the fix on them, and every later version is evaluated on them too.';
    return '<label class="wf-fb-cases"><input type="checkbox" class="wf-fb-take-cases" checked><span>Add ' + what + ' as eval cases<span class="hint">' + why + '</span></span></label>';
  }

  // A version Self-Improve published without a person (adapters/http.ts's
  // autoPublish), by its note: "auto-published", or the wording before.
  function autoPublished(v) {
    return v.by === 'Self-Improve' && /^Self-Improve, (auto-published|published on its own)/.test(v.reason || '');
  }

  function workflowVersionsHtml() {
    return '<div class="wf-versions"><p class="hint" style="margin:0">Loading' + String.fromCharCode(8230) + '</p></div>';
  }

  function loadWorkflowVersions(name, card, base) {
    var box = card.querySelector('.wf-versions');
    var meta = card.querySelector('.wf-page-version');
    fetch(base + '/versions', { headers: { accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data) {
          if (box) box.innerHTML = '<p class="hint" style="margin:0">This workspace keeps no versions.</p>';
          var unkept = card.querySelector('.wf-contract-version');
          if (unkept) unkept.textContent = 'not numbered: this workspace keeps no versions';
          return;
        }
        var versions = data.versions || [];
        var current = versions.filter(function (v) { return v.number === data.current; })[0] || versions[0];
        var contractVersion = card.querySelector('.wf-contract-version');
        if (contractVersion) contractVersion.innerHTML = current ? '<strong>v' + current.number + '</strong>' : 'not numbered yet';
        // The version Evaluate tests, named on the Evaluation tab.
        card.querySelectorAll('.ev-pub-v').forEach(function (el) { if (current) el.textContent = ' v' + current.number; });
        if (meta && current) {
          var draft = workflowsById[card.dataset.workflow] && workflowsById[card.dataset.workflow].draft;
          meta.innerHTML = '<a href="' + workflowPageHref(name, card.dataset.workflow, 'versions') + '">v' + current.number + '</a>' + (draft ? ' <span class="hint">+ draft</span>' : '');
          meta.querySelector('a').addEventListener('click', function (ev) { ev.preventDefault(); showWorkflowTab(card, 'versions'); });
          meta.parentNode.hidden = false;
        }
        if (box) renderWorkflowVersions(name, card, box, base, data);
      })
      .catch(function () {});
  }

  function versionWhen(v) {
    return new Date(v.at).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  // Two texts line by line (longest common subsequence): each line kept,
  // added or removed, in order. A very long pair is told by which lines
  // each has that the other hasn't.
  function versionLineDiff(before, after) {
    var NL = String.fromCharCode(10);
    var a = before.split(NL);
    var b = after.split(NL);
    var out = [];
    if (a.length * b.length > 4000000) {
      var inA = {}, inB = {};
      a.forEach(function (l) { inA[l] = true; });
      b.forEach(function (l) { inB[l] = true; });
      a.forEach(function (l) { if (!inB[l]) out.push({ t: '-', l: l }); });
      b.forEach(function (l) { out.push({ t: inA[l] ? ' ' : '+', l: l }); });
      return out;
    }
    var t = [];
    for (var i = a.length; i >= 0; i--) {
      t[i] = [];
      for (var j = b.length; j >= 0; j--) t[i][j] = i === a.length || j === b.length ? 0 : a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
    }
    i = 0; j = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { out.push({ t: ' ', l: a[i] }); i++; j++; }
      else if (t[i + 1][j] >= t[i][j + 1]) out.push({ t: '-', l: a[i++] });
      else out.push({ t: '+', l: b[j++] });
    }
    while (i < a.length) out.push({ t: '-', l: a[i++] });
    while (j < b.length) out.push({ t: '+', l: b[j++] });
    return out;
  }

  // The diff with three lines of context around each change; the
  // unchanged stretches between are folded into a line saying how many.
  function versionDiffHtml(before, after) {
    var lines = versionLineDiff(before, after);
    if (!lines.some(function (x) { return x.t !== ' '; })) return '<p class="hint" style="margin:0">Nothing changed from the version before.</p>';
    var near = lines.map(function () { return false; });
    lines.forEach(function (x, k) {
      if (x.t === ' ') return;
      for (var d = Math.max(0, k - 3); d <= Math.min(lines.length - 1, k + 3); d++) near[d] = true;
    });
    var html = '';
    var skipped = 0;
    var MINUS = String.fromCharCode(8722);
    lines.forEach(function (x, k) {
      if (!near[k]) { skipped++; return; }
      if (skipped) { html += '<div class="chg-gap">' + skipped + ' unchanged line' + (skipped === 1 ? '' : 's') + '</div>'; skipped = 0; }
      var cls = x.t === '+' ? 'chg-ins' : x.t === '-' ? 'chg-del' : 'chg-same';
      html += '<div class="' + cls + '">' + (x.t === '+' ? '+' : x.t === '-' ? MINUS : ' ') + ' ' + escapeHtml(x.l) + '</div>';
    });
    if (skipped) html += '<div class="chg-gap">' + skipped + ' unchanged line' + (skipped === 1 ? '' : 's') + '</div>';
    return '<div class="chg-lines">' + html + '</div>';
  }

  // A version laid out like the workflow itself: its name, prompt,
  // inputs, result, model, tools and triggers. A
  // version from when only the brief was numbered has just its prompt
  // and result format; one with nothing read back shows its text.
  var PERMISSIONS = { allow: 'runs on its own', ask: 'asks you first', deny: 'never runs' };
  function versionFull(v) { return Boolean(v.fields && v.fields.title !== undefined); }
  function versionInputsHtml(params) {
    var names = Object.keys(params || {});
    if (!names.length) return '<span class="hint">None: every run is the same</span>';
    return names.map(function (n) {
      var spec = params[n] || {};
      var typed = inputTypeText(spec);
      return '<div><code>' + escapeHtml(n) + '</code>' + (spec.required ? ' (required)' : '') + (typed ? ' ' + escapeHtml(typed) : '') + (spec.description ? ' <span class="hint">' + escapeHtml(spec.description) + '</span>' : '') + '</div>';
    }).join('');
  }
  function versionModelText(m) { return m ? m.provider + ' ' + m.model : 'The agent' + RSQ + 's model'; }
  function versionToolHtml(t) {
    return '<div><code>' + escapeHtml(t.name) + '</code> <span class="wf-cb-decision ' + escapeHtml(t.permission) + '">' + escapeHtml(PERMISSIONS[t.permission] || t.permission) + '</span></div>';
  }
  function versionDetailHtml(v) {
    var f = v.fields;
    if (!f) return '<div class="workflow-steps-text">' + escapeHtml(v.content) + '</div>';
    var row = function (k, html) { return '<div class="wf-vd-k">' + k + '</div><div class="wf-vd-v">' + html + '</div>'; };
    var list = function (items, empty, fn) { return items && items.length ? items.map(fn).join('') : '<span class="hint">' + empty + '</span>'; };
    var rows = '';
    if (versionFull(v)) rows += row('Name', '<strong>' + escapeHtml(f.title) + '</strong>' + (f.description ? '<div class="hint">' + escapeHtml(f.description) + '</div>' : ''));
    rows += row('Prompt', '<div class="workflow-steps-text">' + escapeHtml(f.instructions || '') + '</div>');
    if (versionFull(v)) rows += row('Inputs', versionInputsHtml(f.parameters));
    rows += row('Result', (f.output ? '<div class="workflow-steps-text">' + escapeHtml(f.output) + '</div>' : '<span class="hint">No result format set</span>') +
      (f.outputSchema ? '<details class="wf-schema"><summary>Output schema</summary><pre>' + escapeHtml(JSON.stringify(f.outputSchema, null, 2)) + '</pre></details>' : ''));
    if (versionFull(v)) rows += row('Model', escapeHtml(versionModelText(f.model)));
    if (f.tools) rows += row('Tools', list(f.tools, 'None named in its prompt', versionToolHtml));
    // Its own tool list (versions since it was kept): runs were offered only these.
    if (f.tools) rows += row('Offered', f.allowedTools ? (f.allowedTools.length ? f.allowedTools.map(function (t) { return '<code>' + escapeHtml(t) + '</code>'; }).join(', ') + ' <span class="hint">and any its instructions name</span>' : '<span class="hint">Only the tools its instructions name</span>') : '<span class="hint">Every tool the agent has</span>');
    return '<div class="wf-vd">' + rows + '</div>' + (versionFull(v) ? '' : '<p class="hint" style="margin:6px 0 0">An early version: only its prompt and result format were kept.</p>');
  }

  // What changed from one version to the next, part by part: a name or
  // model from and to; the prompt, result format and output schema line
  // by line; inputs, tools and triggers added, removed
  // or changed. A part the older version didn't record isn't compared.
  function versionCompareHtml(prev, v) {
    var a = prev.fields, b = v.fields;
    var intro = '<p class="hint" style="margin:0">What changed from version ' + prev.number + ' to version ' + v.number + '.</p>';
    if (!a || !b) return intro + versionDiffHtml(prev.content, v.content);
    var MINUS = String.fromCharCode(8722), ARROW = ' ' + String.fromCharCode(8594) + ' ';
    var parts = [];
    var add = function (label, html, summary) { parts.push({ label: label, html: html, summary: summary }); };
    var fromTo = function (x, y) { return '<del>' + escapeHtml(x || '(none)') + '</del>' + ARROW + '<ins>' + escapeHtml(y || '(none)') + '</ins>'; };
    var lines = function (x, y) {
      var d = versionLineDiff(x || '', y || '');
      var plus = d.filter(function (l) { return l.t === '+' && l.l.trim(); }).length, minus = d.filter(function (l) { return l.t === '-' && l.l.trim(); }).length;
      return plus + ' line' + (plus === 1 ? '' : 's') + ' added, ' + minus + ' removed';
    };
    var setDiff = function (xs, ys, key, show) {
      var ka = xs.map(key), kb = ys.map(key);
      var out = [];
      ys.forEach(function (y, i) { if (ka.indexOf(kb[i]) === -1) out.push('<div class="chg-ins">+ ' + show(y) + '</div>'); });
      xs.forEach(function (x, i) { if (kb.indexOf(ka[i]) === -1) out.push('<div class="chg-del">' + MINUS + ' ' + show(x) + '</div>'); });
      return out;
    };
    var full = versionFull(prev) && versionFull(v);
    if (full && (a.title !== b.title || (a.description || '') !== (b.description || ''))) {
      add('Name', (a.title !== b.title ? '<div>' + fromTo(a.title, b.title) + '</div>' : '') + ((a.description || '') !== (b.description || '') ? '<div>' + fromTo(a.description, b.description) + '</div>' : ''), a.title !== b.title ? 'renamed' : 'description changed');
    }
    if ((a.instructions || '') !== (b.instructions || '')) add('Prompt', versionDiffHtml(a.instructions || '', b.instructions || ''), lines(a.instructions, b.instructions));
    if (full) {
      var pa = a.parameters || {}, pb = b.parameters || {};
      var inputs = [];
      Object.keys(pb).forEach(function (n) { if (!(n in pa)) inputs.push('<div class="chg-ins">+ <code>' + escapeHtml(n) + '</code>' + (pb[n].required ? ' (required)' : '') + '</div>'); });
      Object.keys(pa).forEach(function (n) { if (!(n in pb)) inputs.push('<div class="chg-del">' + MINUS + ' <code>' + escapeHtml(n) + '</code></div>'); });
      Object.keys(pb).forEach(function (n) {
        if (!(n in pa) || JSON.stringify(pa[n]) === JSON.stringify(pb[n])) return;
        var said = function (spec) { return [spec.required ? 'required' : 'optional', inputTypeText(spec), spec.description || ''].filter(Boolean).join(', '); };
        inputs.push('<div><code>' + escapeHtml(n) + '</code>: ' + fromTo(said(pa[n]), said(pb[n])) + '</div>');
      });
      if (inputs.length) add('Inputs', inputs.join(''), inputs.length + ' changed');
    }
    if ((a.output || '') !== (b.output || '')) add('Result format', versionDiffHtml(a.output || '', b.output || ''), lines(a.output, b.output));
    if (prev.recordsOutputSchema && v.recordsOutputSchema && JSON.stringify(a.outputSchema || null) !== JSON.stringify(b.outputSchema || null)) {
      var sa = a.outputSchema ? JSON.stringify(a.outputSchema, null, 2) : '', sb = b.outputSchema ? JSON.stringify(b.outputSchema, null, 2) : '';
      add('Output schema', versionDiffHtml(sa, sb), !sa ? 'added' : !sb ? 'removed' : lines(sa, sb));
    }
    if (full && versionModelText(a.model) !== versionModelText(b.model)) add('Model', fromTo(versionModelText(a.model), versionModelText(b.model)), versionModelText(b.model));
    if (a.tools && b.tools) {
      var tools = setDiff(a.tools, b.tools, function (t) { return t.name; }, function (t) { return '<code>' + escapeHtml(t.name) + '</code> ' + escapeHtml(PERMISSIONS[t.permission] || t.permission); });
      b.tools.forEach(function (t) {
        var was = a.tools.filter(function (x) { return x.name === t.name; })[0];
        if (was && was.permission !== t.permission) tools.push('<div><code>' + escapeHtml(t.name) + '</code>: ' + fromTo(PERMISSIONS[was.permission] || was.permission, PERMISSIONS[t.permission] || t.permission) + '</div>');
      });
      if (tools.length) add('Tools', tools.join(''), tools.length + ' changed');
      // Its tool list: tools offered, or no longer; or every tool, or a list.
      var la = a.allowedTools, lb = b.allowedTools;
      var offered = [];
      if (la && lb) offered = setDiff(la, lb, function (t) { return t; }, function (t) { return '<code>' + escapeHtml(t) + '</code>'; });
      else if (la || lb) offered.push('<div>' + fromTo(la ? 'only ' + (la.join(', ') || 'those its instructions name') : 'every tool', lb ? 'only ' + (lb.join(', ') || 'those its instructions name') : 'every tool') + '</div>');
      if (offered.length) add('Tools offered', offered.join(''), offered.length + ' changed');
    }
    var unrecorded = !full ? '<p class="hint" style="margin:0">Version ' + (versionFull(prev) ? v.number : prev.number) + ' kept only its prompt and result format, so only those are compared.</p>' : '';
    if (!parts.length) return intro + unrecorded + '<p class="hint" style="margin:0">Nothing it holds changed' + (v.reason ? ': ' + escapeHtml(v.reason) : '') + '.</p>';
    return intro + unrecorded +
      '<ul class="wf-vc-summary">' + parts.map(function (p) { return '<li><strong>' + p.label + '</strong> <span class="hint">' + escapeHtml(p.summary) + '</span></li>'; }).join('') + '</ul>' +
      parts.map(function (p) { return '<section class="wf-vc-part"><h5>' + p.label + '</h5><div class="chg-lines wf-vc-body">' + p.html + '</div></section>'; }).join('');
  }

  function renderWorkflowVersions(name, card, box, base, data) {
    var versions = data.versions || [];
    if (!versions.length) { box.innerHTML = '<p class="hint" style="margin:0">No saved versions yet ' + String.fromCharCode(8212) + ' your first snapshot is saved automatically when this workflow runs or when you publish an edit.</p>'; return; }
    var current = versions.filter(function (v) { return v.number === data.current; })[0] || versions[0];
    var byNumber = {};
    versions.forEach(function (v) { byNumber[v.number] = v; });
    // The version before each: the next older one kept.
    var previous = function (v) {
      var older = versions.filter(function (x) { return x.number < v.number; });
      return older.length ? older[0] : null;
    };
    var hasDraft = Boolean(workflowsById[card.dataset.workflow] && workflowsById[card.dataset.workflow].draft);
    var autoOn = nudgeChannels(workflowsById[card.dataset.workflow] || {}).autoPublish;
    box.innerHTML = '<p class="wf-versions-auto hint"' + (autoOn ? '' : ' hidden') + '><span class="le-pill accent">Auto-publish is on</span> Improvements that pass their checks are published as new versions on their own. <a href="#" class="wf-link wf-versions-to-feedback">Change it in Draft &amp; Eval</a></p>' +
      '<p class="hint" style="margin:0">Every time you publish, LoopEngine saves a copy. Check what changed anytime, or restore an earlier version if results drop ' + (hasDraft ? '(restoring loads it into your current draft so you can review before publishing).' : '(restoring loads it as a draft so you can review before publishing).') + '</p>' +
      '<ol class="wf-version-cards">' + versions.map(function (v) {
        var isCurrent = v.number === current.number;
        var prev = previous(v);
        var about = [v.by ? 'by ' + escapeHtml(v.by) : '', escapeHtml(versionWhen(v))].filter(Boolean).join(DOT);
        return '<li class="wf-version-card' + (isCurrent ? ' is-current' : '') + '" data-version="' + v.number + '">' +
          '<div class="wf-version-head"><strong>Version ' + v.number + '</strong>' +
            (isCurrent ? '<span class="le-pill good">Live now</span>' : '') +
            (autoPublished(v) ? '<span class="le-pill accent wf-version-auto" title="Published by Auto-publish, without anyone pressing Publish">Auto-published</span>' : '') +
            '<span class="hint">' + about + '</span>' +
            '<span class="wf-version-actions">' +
              '<button type="button" class="wf-version-view" aria-pressed="false">View</button>' +
              (prev ? '<button type="button" class="wf-version-compare" aria-pressed="false" title="See what changed from version ' + prev.number + '">What changed</button>' : '') +
              (isCurrent ? '' : '<button type="button" class="wf-version-restore" title="Load this version into your draft so you can review and publish it">Restore</button>') +
            '</span></div>' +
          (v.reason ? '<p class="wf-version-reason">' + escapeHtml(v.reason) + '</p>' : '') +
          '<div class="wf-version-text" hidden></div>' +
          '<div class="wf-version-diff" hidden></div>' +
          '<span class="hint wf-version-status" role="status"></span>' +
        '</li>';
      }).join('') + '</ol>' +
      (versions.length === 1 ? '<p class="hint" style="margin:8px 0 0">This is your starting version. Future edits you publish in Draft &amp; Eval will appear here so you can compare changes or roll back anytime.</p>' : '');
    var toFeedback = box.querySelector('.wf-versions-to-feedback');
    if (toFeedback) toFeedback.addEventListener('click', function (ev) { ev.preventDefault(); showWorkflowTab(card, 'feedback'); });
    box.querySelector('.wf-version-cards').addEventListener('click', function (ev) {
      var item = ev.target.closest('li[data-version]');
      var btn = ev.target.closest('button');
      if (!item || !btn) return;
      var v = byNumber[item.getAttribute('data-version')];
      var text = item.querySelector('.wf-version-text');
      var diff = item.querySelector('.wf-version-diff');
      var viewBtn = item.querySelector('.wf-version-view');
      var compareBtn = item.querySelector('.wf-version-compare');
      // View and Compare show one at a time.
      var show = function (which) {
        text.hidden = which !== 'view';
        diff.hidden = which !== 'compare';
        viewBtn.setAttribute('aria-pressed', String(which === 'view'));
        viewBtn.textContent = which === 'view' ? 'Hide' : 'View';
        if (compareBtn) {
          compareBtn.setAttribute('aria-pressed', String(which === 'compare'));
          compareBtn.textContent = which === 'compare' ? 'Hide changes' : 'Compare';
        }
      };
      if (btn.classList.contains('wf-version-view')) {
        if (!text.innerHTML) text.innerHTML = versionDetailHtml(v);
        show(text.hidden ? 'view' : null);
        return;
      }
      if (btn.classList.contains('wf-version-compare')) {
        if (!diff.hidden) { show(null); return; }
        var prev = previous(v);
        if (!diff.innerHTML) diff.innerHTML = versionCompareHtml(prev, v);
        show('compare');
        return;
      }
      if (btn.classList.contains('wf-version-restore')) {
        // A draft open with changes is replaced by the version: said first.
        var open = workflowsById[card.dataset.workflow] && workflowsById[card.dataset.workflow].draft;
        var hasEdits = Boolean(open && open.fields && Object.keys(open.fields).length);
        if (btn.getAttribute('data-confirming') !== '1') {
          btn.setAttribute('data-confirming', '1');
          btn.textContent = hasEdits ? 'Click again: replaces your draft' + String.fromCharCode(8217) + 's changes' : 'Click again to restore as a draft';
          if (hasEdits) item.querySelector('.wf-version-status').textContent = 'Your draft has unpublished changes to its instructions, model, tools or inputs. Restoring puts version ' + v.number + String.fromCharCode(8217) + 's in their place; its schedules, webhooks and messages stay.';
          return;
        }
        btn.disabled = true;
        var status = item.querySelector('.wf-version-status');
        status.textContent = 'Making a draft from version ' + v.number + String.fromCharCode(8230);
        fetchJsonRetryOnce(base + '/versions/' + v.number + '/restore', { method: 'POST' }).then(function (r) {
          if (!r.ok) { status.textContent = r.body.error || 'That did not work'; btn.disabled = false; return; }
          if (!r.body.draft || !r.body.changes.length) {
            status.textContent = 'Version ' + v.number + ' is the same as the published workflow: there' + RSQ + 's nothing to restore.';
            btn.disabled = false;
            btn.removeAttribute('data-confirming');
            btn.textContent = 'Restore';
            return;
          }
          var id = card.dataset.workflow;
          if (workflowsById[id]) workflowsById[id].draft = r.body.draft;
          workflowTabs[id] = 'versions';
          loadWorkflowsSection(name);
          // Straight to the review: what it changes, then Publish.
          openPublishDialog(name, workflowsById[id] || { id: id, title: '' });
        });
      }
    });
  }

  function wireWorkflowCard(name, card) {
    var id = card.dataset.workflow;
    var result = card.querySelector('.workflow-result');
    var base = '/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(id);
    // A row in the list opens the workflow's own page.
    var head = card.querySelector('.wf-row-head');
    if (head) {
      head.addEventListener('click', function (ev) {
        if (ev.target.closest('button, a')) return;
        location.href = workflowPageHref(name, id);
      });
      head.addEventListener('keydown', function (ev) {
        if (ev.target !== head || (ev.key !== 'Enter' && ev.key !== ' ')) return;
        ev.preventDefault();
        location.href = workflowPageHref(name, id);
      });
    }
    // A row in the agent's Workflows list opens the workflow's own page: only its
    // Edit button works here (Triggers, when a row has it). The rest is
    // the workflow's page.
    if (!card.querySelector('.wf-page-body')) {
      var rowTriggers = card.querySelector('.workflow-triggers-open');
      if (rowTriggers) rowTriggers.addEventListener('click', function () { location.href = workflowPageHref(name, id, 'triggers'); });
      var rowEdit = card.querySelector('.workflow-edit');
      if (rowEdit) rowEdit.addEventListener('click', function () { openWorkflowEditor(name, card); });
      return;
    }
    var tabs = card.querySelectorAll('.wf-tab');
    for (var t = 0; t < tabs.length; t++) tabs[t].addEventListener('click', function (ev) { showWorkflowTab(card, ev.currentTarget.dataset.tab); });
    loadWorkflowVersions(name, card, base);
    wireDraftBanner(name, card);
    wireTodos(name, card);
    wireToolList(name, card);
    // Draft & Test's own buttons: edit (the editor, as Edit workflow), and
    // review and publish (as the draft banner's).
    card.addEventListener('click', function (ev) {
      if (ev.target.closest('.wf-model-change')) openWorkflowModelDialog(name, card);
      else if (ev.target.closest('.wf-step-edit')) { var e = card.querySelector('.workflow-edit'); if (e) e.click(); }
      else if (ev.target.closest('.wf-step-publish')) openPublishDialog(name, workflowsById[card.dataset.workflow]);
      else if (ev.target.closest('.wf-step-discard')) {
        var btn = ev.target.closest('.wf-step-discard');
        if (btn.getAttribute('data-confirming') !== '1') { btn.setAttribute('data-confirming', '1'); btn.textContent = 'Click again to discard'; return; }
        btn.disabled = true;
        fetchJsonRetryOnce(base + '/draft', { method: 'DELETE' }).then(function () { loadWorkflowsSection(name); });
      }
    });
    // Opened by a link to an older tab: its part, scrolled to.
    if (pendingWfSection && card.dataset.workflow === workflowPageId) { scrollToWfSection(card, pendingWfSection); pendingWfSection = null; }
    loadWorkflowHealth(card, base);
    loadCandidates(name, card, base);
    loadCaseDetails(card, base);
    loadJudge(card, base);
    loadModelTry(card, base);
    // Compare with another model: into the draft, and evaluate it.
    card.addEventListener('click', function (ev) {
      var go = ev.target.closest && ev.target.closest('.ev-try-go');
      if (!go) return;
      var info = modelTryInfo[card.dataset.workflow];
      var pick = info && info.options[Number(card.querySelector('.ev-try-select').value)];
      if (!pick) return;
      go.disabled = true;
      go.textContent = 'Starting' + String.fromCharCode(8230);
      fetchJsonRetryOnce(base + '/evals/try', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: pick.provider, model: pick.model }) }).then(function (r) {
        if (!r.ok) { go.disabled = false; go.textContent = 'Compare'; var why = card.querySelector('.ev-try-why'); if (why) why.textContent = r.body.error || 'Couldn' + RSQ + 't start it.'; return; }
        workflowTabs[card.dataset.workflow] = 'evaluation';
        loadWorkflowsSection(name);
      });
    });
    // The judge: the workflow's own choice, or automatic.
    card.addEventListener('change', function (ev) {
      var sel = ev.target.closest && ev.target.closest('.ev-judge-select');
      if (!sel) return;
      var v = sel.value.split('|');
      sel.disabled = true;
      fetchJsonRetryOnce(base + '/evals/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ judge: sel.value ? { provider: v[0], model: v.slice(1).join('|') } : null }) }).then(function (r) {
        sel.disabled = false;
        if (!r.ok) { var why = card.querySelector('.ev-judge-why'); if (why) why.textContent = r.body.error || 'Couldn' + RSQ + 't change it.'; return; }
        loadJudge(card, base);
      });
    });
    // A case's run: its trace, over this tab.
    card.addEventListener('click', function (ev) {
      var a = ev.target.closest('.ev-pick-trace');
      if (!a || !card.querySelector('.wf-trace') || ev.metaKey || ev.ctrlKey) return;
      ev.preventDefault();
      openRunTrace(name, card, a.getAttribute('data-run'));
    });
    loadWorkflowRuns(name, card, base);
    loadWorkflowFeedback(name, card, base);
    if (openTraces[id] && card.querySelector('.wf-trace')) openRunTrace(name, card, openTraces[id].run);
    card.querySelectorAll('.workflow-edit, .wf-ov-edit').forEach(function (b) { b.addEventListener('click', function () { openWorkflowEditor(name, card); }); });
    // Links between its tabs (Read its instructions, Triggers, Messaging).
    card.addEventListener('click', function (ev) {
      var go = ev.target.closest && ev.target.closest('[data-goto-tab]');
      if (!go) return;
      if (go.tagName === 'A') ev.preventDefault();
      showWorkflowTab(card, go.dataset.gotoTab);
      // And to a part of that tab, once drawn.
      var part = go.dataset.gotoEl && card.querySelector(go.dataset.gotoEl);
      if (part) part.scrollIntoView({ behavior: 'smooth', block: 'center' });
      var tabs = card.querySelector('.wf-tabs');
      if (go.dataset.gotoTab === 'overview' && tabs) tabs.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    // The status strip's Run now: at once when it takes no inputs; else
    // to the Run now box, where its inputs are filled in.
    // Run now, in the header's bar (the status strip below has none): at
    // once when it takes no inputs; else to the Run now box on Triggers,
    // where its inputs are filled in.
    var barRun = card.querySelector('.wf-bar-run');
    if (barRun) barRun.addEventListener('click', function () {
      var box = card.querySelector('.wf-way-run');
      var input = box && box.querySelector('.workflow-params input, .workflow-params textarea, .workflow-params select');
      if (input) {
        showWorkflowTab(card, 'triggers');
        box.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(function () { input.focus(); }, 400);
        return;
      }
      var run = box && box.querySelector('.workflow-run');
      if (run) run.click();
    });
    // Opens the workflow's page on its Triggers tab.
    var triggersBtn = card.querySelector('.workflow-triggers-open');
    if (triggersBtn) triggersBtn.addEventListener('click', function () { location.href = workflowPageHref(name, id, 'triggers'); });
    // Messages: where every run's updates and decisions go.
    var msgForm = card.querySelector('.wf-msg-form');
    if (msgForm) {
      var msgResult = msgForm.querySelector('.wf-msg-result');
      var msgTable = msgForm.querySelector('.wfm-grid');
      var appSwitches = [msgForm.appStarted, msgForm.appDecisions, msgForm.appFinished];
      // Your app's address is under For developers; its column shows once
      // there is one, its switches on at what it gets by default.
      var urlInput = card.querySelector('.wf-dev-url');
      var urlStatus = card.querySelector('.wf-dev-url-status');
      var urlNow = function () { return urlInput ? urlInput.value.trim() : ''; };
      var hadUrl = Boolean(urlNow());
      var syncMsgForm = function () {
        var url = Boolean(urlNow());
        appSwitches.forEach(function (box) {
          box.disabled = !url;
          box.title = url ? '' : 'Give your app' + String.fromCharCode(8217) + 's address under For developers first';
          if (!url) box.checked = false;
          else if (!hadUrl) box.checked = box !== msgForm.appStarted;
        });
        if (msgTable) msgTable.classList.toggle('wfm-no-app', !url);
        msgForm.querySelectorAll('.wfm-needs-url').forEach(function (n) { n.hidden = url; });
        hadUrl = url;
      };
      // Every switch saves as it's switched: there's no Save button.
      // A switch whose save is refused goes back to how it was.
      var saveMessages = function (statusEl, changed) {
        var url = urlNow();
        var body = {};
        if (url) {
          body.callback_url = url;
          body.app_events = ['started', 'decisions', 'finished'].filter(function (e, i) { return appSwitches[i].checked; });
        }
        // Approvals and questions: the messaging app too (left out), your
        // app answering them ("callback"), or only the Inbox. Without a
        // messaging app they wait in the Inbox anyway: nothing is pinned.
        if (!msgForm.decideChat.disabled && !msgForm.decideChat.checked) body.decisions = url && msgForm.appDecisions.checked ? 'callback' : 'inbox';
        if (msgForm.msgNoticeOn && msgForm.msgNoticeOn.checked && msgForm.msgNotice) body.chat_notice = msgForm.msgNotice.value.trim() || msgForm.msgNotice.placeholder;
        if (msgForm.msgResult && msgForm.msgResult.checked) body.result_to_chat = true;
        var st = statusEl || msgResult;
        st.textContent = 'Saving' + String.fromCharCode(8230);
        fetchJsonRetryOnce(base + '/messages', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) {
          st.textContent = r.ok ? 'Saved. Every run from now on follows it.' : (r.body.error || 'Could not save');
          if (!r.ok && changed && changed.type === 'checkbox') changed.checked = !changed.checked;
          if (r.ok && workflowsById[id] && r.body && r.body.delivery !== undefined) workflowsById[id].delivery = r.body.delivery;
        }).catch(function (err) {
          st.textContent = (err && err.message) || 'Could not save';
          if (changed && changed.type === 'checkbox') changed.checked = !changed.checked;
        });
      };
      // The address saves with its Save button (or Enter), once changed.
      var urlSave = card.querySelector('.wf-dev-url-save');
      var urlSaved = urlNow();
      var saveUrl = function () {
        if (urlNow() === urlSaved) return;
        syncMsgForm();
        urlSaved = urlNow();
        if (urlSave) urlSave.disabled = true;
        saveMessages(urlStatus);
      };
      if (urlInput) {
        urlInput.addEventListener('input', function () {
          syncMsgForm();
          if (urlSave) urlSave.disabled = urlNow() === urlSaved;
          if (urlStatus) urlStatus.textContent = urlNow() === urlSaved ? '' : 'Not saved yet.';
        });
        urlInput.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); saveUrl(); } });
      }
      if (urlSave) urlSave.addEventListener('click', function (ev) { ev.preventDefault(); saveUrl(); });
      ['msgNoticeOn', 'decideChat', 'msgResult', 'appStarted', 'appDecisions', 'appFinished'].forEach(function (n) {
        if (msgForm[n]) msgForm[n].addEventListener('change', function () { saveMessages(null, msgForm[n]); });
      });
      if (msgForm.msgNotice) msgForm.msgNotice.addEventListener('change', function () { saveMessages(); });
      if (msgForm.msgNoticeOn && msgForm.msgNotice) msgForm.msgNoticeOn.addEventListener('change', function () {
        var notice = msgForm.querySelector('.wf-msg-notice');
        notice.hidden = !msgForm.msgNoticeOn.checked;
        if (msgForm.msgNoticeOn.checked) msgForm.msgNotice.focus();
      });
      msgForm.addEventListener('submit', function (ev) { ev.preventDefault(); saveMessages(); });
      syncMsgForm();
      var reloadOnMessages = function () { workflowTabs[id] = 'messages'; loadWorkflowsSection(name); };
      var toDev = msgForm.querySelector('.wf-to-dev');
      if (toDev) toDev.addEventListener('click', function (ev) {
        ev.preventDefault();
        var dev = card.querySelector('.wf-dev');
        if (!dev) return;
        dev.open = true;
        dev.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (urlInput) setTimeout(function () { urlInput.focus(); }, 400);
      });
      // The nudges save as they change, apart from the form.
      var nudgeBoxes = msgForm.querySelectorAll('.wf-msg-nudges input');
      for (var nb = 0; nb < nudgeBoxes.length; nb++) {
        nudgeBoxes[nb].addEventListener('change', function () {
          var was = nudgeChannels(workflowsById[id] || {});
          // A locked switch (no messaging app yet) keeps what's saved.
          var body = { inbox: true, chat: msgForm.nudgeChat.disabled ? was.chat : msgForm.nudgeChat.checked, app: msgForm.nudgeApp.checked, autoPublish: was.autoPublish };
          msgResult.textContent = 'Saving' + String.fromCharCode(8230);
          fetchJsonRetryOnce(base + '/nudges', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) {
            msgResult.textContent = r.ok ? 'Saved.' : (r.body.error || 'Could not save');
            if (r.ok && workflowsById[id]) workflowsById[id].improveNudges = r.body.improveNudges;
          });
        });
      }
      var clearButtons = msgForm.querySelectorAll('.wf-msg-clear-hook');
      for (var cb = 0; cb < clearButtons.length; cb++) {
        clearButtons[cb].addEventListener('click', function (ev) {
          var tid = ev.currentTarget.dataset.trigger;
          fetchJsonRetryOnce(base + '/triggers/' + encodeURIComponent(tid), {
            method: 'PUT', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ callback_url: null, decisions: null, chat_notice: null, result_to_chat: false }),
          }).then(function (r) {
            if (!r.ok) { msgResult.textContent = r.body.error || 'Could not change the webhook'; return; }
            reloadOnMessages();
          });
        });
      }
    }
    var body = card.querySelector('.wf-row-body');
    // Improve the draft from its evaluation: the suggested changes to its
    // instructions, each with why, and the diff, to add to the draft or not.
    body.addEventListener('click', function (ev) {
      var go = ev.target.closest('.ev-improve, .ev-improve-add, .ev-improve-cancel');
      if (!go) return;
      var panel = card.querySelector('.ev-improve-panel');
      if (!panel) return;
      if (go.classList.contains('ev-improve-cancel')) { panel.hidden = true; panel.innerHTML = ''; return; }
      if (go.classList.contains('ev-improve-add')) {
        var status = panel.querySelector('.ev-improve-status');
        go.disabled = true;
        status.textContent = 'Adding' + String.fromCharCode(8230);
        // Only the instructions: the draft keeps the rest as it is.
        fetchJsonRetryOnce(base + '/draft', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ instructions: panel.dataset.instructions }) }).then(function (r) {
          if (!r.ok) { go.disabled = false; status.textContent = r.body.error || 'Couldn' + RSQ + 't add them.'; return; }
          workflowTabs[id] = 'evaluation';
          loadWorkflowsSection(name);
        });
        return;
      }
      go.disabled = true;
      panel.hidden = false;
      panel.innerHTML = '<p class="hint" style="margin:0">Reading the cases' + String.fromCharCode(8230) + ' this takes a minute.</p>';
      panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      fetchJsonRetryOnce(base + '/evals/improve', { method: 'POST' }).then(function (r) {
        go.disabled = false;
        if (!r.ok) { panel.innerHTML = '<p class="error" style="margin:0">' + escapeHtml(r.body.error || 'Couldn' + RSQ + 't suggest changes.') + '</p>'; return; }
        var sg = r.body;
        if (sg.instructions === sg.from.instructions) {
          panel.innerHTML = '<p style="margin:0">' + escapeHtml(sg.summary || 'Nothing in the instructions would fix what got worse.') + '</p><p class="hint" style="margin:0">No change to the instructions is suggested: what got worse may come from the cases or their recorded tool replies, not the instructions.</p>';
          return;
        }
        panel.dataset.instructions = sg.instructions;
        panel.innerHTML = '<h4>// From ' + sg.basedOn + (sg.basedOn === 1 ? ' case' : ' cases') + ' that got worse or miss something</h4>' +
          (sg.summary ? '<p style="margin:0;color:var(--ink)">' + escapeHtml(sg.summary) + '</p>' : '') +
          (sg.changes.length ? '<h4>// Suggested changes</h4><ul class="wf-fb-changes">' + sg.changes.map(function (c) { return '<li><strong>' + escapeHtml(c.what) + '</strong>' + (c.why ? '<span>' + escapeHtml(c.why) + '</span>' : '') + '</li>'; }).join('') + '</ul>' : '') +
          '<h4>// The draft' + RSQ + 's instructions, changed</h4>' + versionDiffHtml(sg.from.instructions, sg.instructions) +
          '<div class="wf-fb-improve-bar"><button type="button" class="primary ev-improve-add">Add to draft</button><button type="button" class="plain ev-improve-cancel">Not now</button><span class="hint ev-improve-status">Then evaluate the draft again to check it.</span></div>' +
          '<p class="hint" style="margin:0">Suggested by ' + escapeHtml(sg.model) + '.</p>';
      });
    });
    // The verdict's next step: the draft bar's own buttons.
    body.addEventListener('click', function (ev) {
      var go = ev.target.closest('.ev-go-publish, .ev-go-edit');
      var target = go && card.querySelector(go.classList.contains('ev-go-publish') ? '.wf-draft-publish' : '.wf-draft-edit');
      if (target) target.click();
    });
    body.addEventListener('click', function (ev) {
      var btn = ev.target.closest('.wf-save-case, .wf-case-remove, .wf-evals-run');
      if (!btn) return;
      var caseEl = btn.closest('[data-case]');
      var request;
      if (btn.classList.contains('wf-save-case')) request = [base + '/evals/cases', { method: 'POST', body: { runId: btn.dataset.run } }];
      else if (btn.classList.contains('wf-case-remove')) {
        if (btn.dataset.confirming !== '1') { btn.dataset.confirming = '1'; btn.textContent = 'Click again to remove'; return; }
        request = [base + '/evals/cases/' + encodeURIComponent(caseEl.dataset.case), { method: 'DELETE' }];
      } else request = [base + '/evals/run', { method: 'POST', body: btn.dataset.draft ? { draft: true } : {} }];
      btn.disabled = true;
      var opts = { method: request[1].method, headers: { 'content-type': 'application/json' } };
      if (request[1].body) opts.body = JSON.stringify(request[1].body);
      fetchJsonRetryOnce(request[0], opts).then(function (r) {
        if (!r.ok) { btn.disabled = false; result.textContent = r.body.error || 'That didn' + String.fromCharCode(8217) + 't work.'; return; }
        workflowTabs[id] = 'evaluation';
        loadWorkflowsSection(name);
      });
    });
    // A schedule's Edit: Edit schedule, over this page.
    var scheduleEdits = card.querySelectorAll('.workflow-schedule-edit');
    for (var sl = 0; sl < scheduleEdits.length; sl++) {
      scheduleEdits[sl].addEventListener('click', function (ev) {
        pendingScheduleEdit = ev.currentTarget.dataset.task;
        scheduleFromWorkflow = true;
        loadSchedulesTab(name);
      });
    }
    // + Webhook, beside + Schedule: straight to the form; once made, it's
    // listed in the trigger row with its setup steps.
    card.querySelector('.workflow-hooks-btn').addEventListener('click', function () {
      var w = workflowsById[id];
      if (!w) return;
      // Live at once: its URL now, to set up in the sending app.
      openHookFormDialog(w, base + '/triggers', function (url, triggerId) {
        loadWorkflowHooks(name, card, { url: url, id: triggerId });
      });
    });
    var wf = workflowsById[id];
    if (wf && (wf.webhooks || wf.webhooksWaiting || wf.webhooksOff)) loadWorkflowHooks(name, card);
    // Add a schedule: the Schedules tab's form, with this workflow chosen.
    // Create schedule, over this page, with this workflow chosen; the
    // Schedules tab's dialog, drawn without switching to it.
    card.querySelector('.workflow-add-schedule').addEventListener('click', function () {
      pendingScheduleWorkflow = id;
      scheduleFromWorkflow = true;
      loadSchedulesTab(name);
    });
    // Undoing a removal drafted before schedules went live at once.
    var draftScheduleBtns = card.querySelectorAll('.workflow-schedule-draft');
    for (var dsb = 0; dsb < draftScheduleBtns.length; dsb++) {
      draftScheduleBtns[dsb].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        btn.disabled = true;
        var path = base + '/draft/schedules/' + encodeURIComponent(btn.dataset.id);
        (btn.dataset.action === 'restore' ? fetchJsonRetryOnce(path + '/restore', { method: 'POST' }) : fetchJsonRetryOnce(path, { method: 'DELETE' })).then(function () { loadWorkflowsSection(name); });
      });
    }
    var scheduleBtns = card.querySelectorAll('.workflow-schedule-action');
    for (var sb = 0; sb < scheduleBtns.length; sb++) {
      scheduleBtns[sb].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        var action = btn.dataset.action;
        btn.disabled = true;
        // Pause and Resume act on the live schedule at once (and in Audit).
        var request = fetchJsonRetryOnce('/schedules/' + encodeURIComponent(btn.dataset.id) + '/' + action, { method: 'POST' });
        request.then(function () {
          loadWorkflowsSection(name);
          // The Schedules tab's count, and the Overview's tile.
          fillOverviewCards(name);
        });
      });
    }
    card.querySelector('.workflow-run').addEventListener('click', function (ev) {
      var btn = ev.currentTarget;
      var params = {};
      var inputs = card.querySelectorAll('.workflow-params textarea, .workflow-params input, .workflow-params select');
      for (var i = 0; i < inputs.length; i++) {
        var value = inputs[i].value.trim();
        if (!value && inputs[i].required) { result.textContent = 'Fill in ' + inputs[i].name + ' first.'; inputs[i].focus(); return; }
        if (value) params[inputs[i].name] = value;
      }
      btn.disabled = true;
      result.textContent = 'Starting' + String.fromCharCode(8230);
      fetchJsonRetryOnce(base + '/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ params: params, source: 'console' }) }).then(function (r) {
        btn.disabled = false;
        if (!r.ok) { result.textContent = r.body.error || 'Could not start it.'; return; }
        var started = workflowsById[id];
        result.innerHTML = 'Started. Questions and approvals go to ' + workflowDecisionsTo(started || {}) + '; follow it in Runs.' + (started && started.delivery && started.delivery.result_to_chat ? ' The result will also be posted to the messaging app when it finishes.' : '') +
          (r.body.warnings ? ' ' + escapeHtml(r.body.warnings.join(' ')) : '');
        setTimeout(function () { loadWorkflowsSection(name); }, 800);
      });
    });
    card.querySelector('.workflow-forget').addEventListener('click', function (ev) {
      var btn = ev.currentTarget;
      if (btn.dataset.confirming !== '1') { btn.dataset.confirming = '1'; btn.textContent = btn.textContent === 'Delete workflow' ? 'Click again to delete' : 'Click again to remove'; return; }
      fetchJsonRetryOnce(base, { method: 'DELETE' }).then(function () {
        // On its own page, back to the agent's workflows; in the list, the list again.
        if (workflowPageId) { location.href = '/agents/config?agent=' + encodeURIComponent(name) + '&tab=workflows'; return; }
        loadWorkflowsSection(name);
      });
    });
  }

  // Overview's week (GET /agents/:name/activity): its tool calls that ran
  // on their own, waited for a person, or were stopped.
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
    // Its role, from its config at once; whether an update is out comes
    // with its packages, read once in the background.
    if (currentCfg && currentCfg.name === name) {
      setRolePacks(name, currentCfg.packs || []);
      if ((currentCfg.packs || []).length && abilitiesLoadedFor !== name) loadAbilitiesTab(name);
    }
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
