// Workflows list, health/summary, overview contracts, runs/traces, and evals/candidates UI.
export const workflowsCoreScript: string = `  // ---- Overview: the agent's workflows (web/workflow-admin.ts), added
  // from "Describe a workflow": each with its instructions, what starts it
  // (its real schedules and webhooks), its recent runs and Run now. ----

  // A workflow's schedules, each with its state and Pause/Resume and
  // Remove, as lines of its contract's trigger row.
  // A schedule added in a draft, as it was asked for, in words.
  function draftScheduleText(d) {
    var s = d.schedule || {};
    if (s.run_at) return 'Once at ' + new Date(s.run_at).toLocaleString();
    var every = String(s.every || '');
    var when = s.at ? ' at ' + s.at + (s.weekday ? ' on ' + s.weekday : '') : s.start_at ? ', from ' + new Date(s.start_at).toLocaleString() : '';
    return 'Every ' + every + when;
  }
  function workflowScheduleItemsHtml(w, agentName) {
    var drafted = (w.draft && w.draft.schedules) || { add: [], remove: [] };
    var adds = (drafted.add || []).map(function (d) {
      var values = d.params ? Object.keys(d.params).map(function (k) { return escapeHtml(k) + ': ' + escapeHtml(d.params[k]); }).join(' ' + String.fromCharCode(183) + ' ') : '';
      return '<div class="wf-trigger-item"><span>' + escapeHtml((d.task_name ? d.task_name + ': ' : '') + draftScheduleText(d)) + '</span>' +
        '<span class="le-pill warn">Draft: starts when published</span>' + (values ? '<span class="hint">' + values + '</span>' : '') +
        '<span style="display:flex;gap:6px;margin-left:auto"><button type="button" class="delete-btn workflow-schedule-draft" data-id="' + escapeHtml(d.id) + '" data-action="remove">Remove</button></span></div>';
    }).join('');
    return adds + (w.schedules || []).map(function (x) {
      if ((drafted.remove || []).indexOf(x.taskId) !== -1) {
        return '<div class="wf-trigger-item"><span><s>' + escapeHtml(x.describe.charAt(0).toUpperCase() + x.describe.slice(1)) + '</s></span>' +
          '<span class="le-pill warn">Removed in the draft</span>' +
          '<span style="display:flex;gap:6px;margin-left:auto"><button type="button" class="workflow-schedule-draft" data-id="' + escapeHtml(x.taskId) + '" data-action="restore">Undo</button></span></div>';
      }
      var state = x.waiting ? '<span class="le-pill ask">Waiting for a decision</span>'
        : x.status === 'paused' ? '<span class="le-pill warn">Paused</span>'
        : x.status === 'running' ? '<span class="le-pill accent">Running</span>'
        : (x.nextRunAt ? '<span class="hint">next ' + escapeHtml(new Date(x.nextRunAt).toLocaleString()) + '</span>' : '');
      var values = x.params ? Object.keys(x.params).map(function (k) { return escapeHtml(k) + ': ' + escapeHtml(x.params[k]); }).join(' ' + String.fromCharCode(183) + ' ') : '';
      return '<div class="wf-trigger-item">' +
        '<span><button type="button" class="wf-link workflow-schedule-edit" data-task="' + escapeHtml(x.taskId) + '" title="Edit">' +
          escapeHtml(x.describe.charAt(0).toUpperCase() + x.describe.slice(1)) + '</button></span>' + state +
        (values ? '<span class="hint">' + values + '</span>' : '') +
        '<span style="display:flex;gap:6px;margin-left:auto">' +
          '<button type="button" class="workflow-schedule-edit" data-task="' + escapeHtml(x.taskId) + '">Edit</button>' +
          (x.status === 'paused' ? '<button type="button" class="workflow-schedule-action" data-id="' + escapeHtml(x.taskId) + '" data-action="resume">Resume</button>'
            : x.status === 'scheduled' ? '<button type="button" class="workflow-schedule-action" data-id="' + escapeHtml(x.taskId) + '" data-action="pause">Pause</button>' : '') +
          // Into the draft, as it says (Undo puts it back): the live
          // schedule keeps running until the draft is published.
          '<button type="button" class="delete-btn workflow-schedule-draft" data-id="' + escapeHtml(x.taskId) + '" data-action="remove">Remove in draft</button>' +
        '</span></div>';
    }).join('');
  }

  // Run now, above the tabs: the values a run is given, and whether its
  // result also goes to the messaging app.
  function workflowRunBarHtml(w, paramsHtml) {
    return '<div class="wf-run-bar">' +
      (paramsHtml ? '<div class="workflow-params">' + paramsHtml + '</div>' : '') +
      '<div class="wf-run-bar-controls">' +
        '<button type="button" class="workflow-run primary">Run now</button></div>' +
      '</div>';
  }

  // The call an app makes to start a run, folded under the trigger row.
  function workflowApiHtml(w, agentName) {
    var paramNames = Object.keys(w.parameters || {});
    // A body that shows what a call can carry: its values, and waiting
    // for the result.
    var example = '{ ' + (paramNames.length ? '"params": { ' + paramNames.map(function (p) { return '"' + p + '": "' + String.fromCharCode(8230) + '"'; }).join(', ') + ' }, ' : '') + '"wait": true }';
    var apiUrl = location.origin + '/agents/' + encodeURIComponent(agentName) + '/workflows/' + encodeURIComponent(w.id) + '/run';
    return '<div class="wf-api">' +
      '<pre>POST ' + escapeHtml(apiUrl) + String.fromCharCode(10) + escapeHtml(example) + '</pre>' +
      '<p class="hint" style="margin:0">' + (paramNames.length ? '<code>params</code>: ' + paramNames.map(function (p) { return '<code>' + escapeHtml(p) + '</code>' + (w.parameters[p].required ? ' (required)' : '') + (w.parameters[p].description ? ', ' + escapeHtml(w.parameters[p].description) : ''); }).join('; ') + '. ' : 'It takes no params. ') +
        'Optional: <code>"wait": true</code> answers with the result once the run finishes; without it you get the run' + String.fromCharCode(8217) + 's id back at once. Its updates, approvals and result go where the <button type="button" class="wf-link" data-goto-tab="delivery">Delivery</button> tab says.</p>' +
      '</div>';
  }



  // Which workflow is open in the list, and each one's chosen tab: kept
  // across redraws (a running run's refresh, a save), and in the URL.
  var openWorkflowId = null;
  var workflowTabs = {};
  // A workflow's own page: ?tab=tasks&workflow=<id> shows that one
  // workflow (its brief on top, its tabs below) in place of the agent's
  // header and list. Every link to a workflow lands here.
  // /tasks/<agent>/<task>, read as ?agent=…&tab=tasks&task=… (console-shell's
  // leQuery; an older ?tab=workflows&workflow=… link is shown at the new address).
  var pageParams = window.leQuery();
  var workflowPageId = (pageParams.get('tab') === 'workflows' || pageParams.get('tab') === 'tasks') && (pageParams.get('workflow') || pageParams.get('task')) || null;
  // Its tabs: Overview (is it OK, what it does), Tools (its model and
  // tools), Triggers (how it starts), Delivery (where its messages go),
  // Runs (its activity and what people said), Draft & Test (edit, check,
  // publish) and History (its versions). Older tab names, in links already
  // sent, open the tab that has that part now, scrolled to it.
  var OLD_TABS = { activity: 'runs', evidence: 'runs', changes: 'runs', audit: 'runs', feedback: 'draft', evaluation: 'draft', improve: 'draft', messages: 'delivery', brief: 'overview', contract: 'overview', versions: 'history' };
  var TAB_SECTION = { triggers: '.wf-sec-triggers', messages: '.wf-sec-messages', feedback: '.wf-fb-improve-host', improve: '.wf-fb-improve-host', evaluation: '.wf-eval-host' };
  function wfTab(key) { return OLD_TABS[key] || key || 'overview'; }
  // A link to an older tab's part: scrolled to once the page is drawn.
  var pendingWfSection = workflowPageId && TAB_SECTION[pageParams.get('wtab')] || null;
  if (workflowPageId && pageParams.get('wtab')) workflowTabs[workflowPageId] = wfTab(pageParams.get('wtab'));
  function scrollToWfSection(card, sel) {
    var el = sel && card.querySelector(sel);
    if (!el) return;
    var p = el;
    while (p && p !== card) {
      if (p.tagName === 'DETAILS') p.open = true;
      p = p.parentNode;
    }
    setTimeout(function () { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 30);
  }
  // A run's conversation in the Inbox.
  function inboxHref(runId) {
    return '/inbox?item=' + encodeURIComponent(runId);
  }

  function workflowPageHref(agent, id, tab) {
    return '/workflows/' + encodeURIComponent(agent) + '/' + encodeURIComponent(id) + (tab ? '?wtab=' + encodeURIComponent(tab) : '');
  }

  function workflowLastRun(w) {
    return (w.recentRuns || []).slice().sort(function (a, b) { return String(b.started_at).localeCompare(String(a.started_at)); })[0] || null;
  }

  function workflowNeedsDecision(w) {
    return (w.recentRuns || []).some(function (r) { return r.status === 'awaiting_approval'; }) || (w.schedules || []).some(function (x) { return x.waiting; });
  }

  // How it starts, for its row: each schedule (saying when it's paused)
  // and its webhooks on or off, so its state shows without opening it.
  function workflowStartsSummary(w) {
    var lines = [];
    var state = function (text, kind) { return ' <span class="wf-start-state ' + kind + '">' + text + '</span>'; };
    var schedules = (w.schedules || []).filter(function (x) { return x.status !== 'cancelled'; });
    schedules.slice(0, 2).forEach(function (x) {
      lines.push(escapeHtml(x.describe.charAt(0).toUpperCase() + x.describe.slice(1)) + (x.status === 'paused' ? state('paused', 'off') : ''));
    });
    if (schedules.length > 2) {
      var more = schedules.slice(2);
      var pausedMore = more.filter(function (x) { return x.status === 'paused'; }).length;
      lines.push('<span class="hint">+' + more.length + ' more ' + (more.length === 1 ? 'schedule' : 'schedules') + '</span>' + (pausedMore ? state(pausedMore + ' paused', 'off') : ''));
    }
    var on = w.webhooks || 0, waiting = w.webhooksWaiting || 0, off = w.webhooksOff || 0;
    if (on + waiting + off) {
      var name = on + waiting + off === 1 ? 'Webhook' : 'Webhooks';
      var states = [];
      if (on) states.push(state((on + waiting + off > 1 ? on + ' ' : '') + 'on', 'on'));
      if (off) states.push(state((on + waiting + off > 1 ? off + ' ' : '') + 'off', 'off'));
      if (waiting) states.push(state('needs its signing secret', 'warn'));
      lines.push(name + states.join(''));
    }
    // Nothing starts it on its own: the ways it does start.
    if (!lines.length) return '<span class="hint">Run now or API</span>';
    return lines.map(function (l) { return '<span class="wf-start-line">' + l + '</span>'; }).join('');
  }

  // The same, as chips on its card in the agent's Workflows list, as on the
  // Workflows page: each way it starts with its icon (by hand, a schedule, a
  // webhook), then how its last run went.
  var START_ICONS = {
    hand: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 5v14l11-7z"/></svg>',
    schedule: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    webhook: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>'
  };
  function workflowStartChipsHtml(w) {
    var chip = function (kind, text, tip, off) { return '<span class="wf-chip wf-start' + (off ? ' is-paused' : '') + '" title="' + escapeHtml(tip) + '">' + START_ICONS[kind] + text + '</span>'; };
    var chips = [];
    var schedules = (w.schedules || []).filter(function (x) { return x.status !== 'cancelled'; });
    schedules.slice(0, 2).forEach(function (x) {
      var paused = x.status === 'paused';
      chips.push(chip('schedule', escapeHtml(x.describe.charAt(0).toUpperCase() + x.describe.slice(1)) + (paused ? ' (paused)' : ''), paused ? 'A schedule, paused' : 'Starts on its own, on this schedule', paused));
    });
    if (schedules.length > 2) chips.push('<span class="wf-chip">+' + (schedules.length - 2) + ' more</span>');
    var on = w.webhooks || 0, waiting = w.webhooksWaiting || 0, off = w.webhooksOff || 0;
    if (on) chips.push(chip('webhook', on + (on === 1 ? ' webhook' : ' webhooks'), 'Starts when another app calls its webhook'));
    if (off) chips.push(chip('webhook', off + (off === 1 ? ' webhook off' : ' webhooks off'), 'A webhook, switched off', true));
    if (waiting) chips.push('<span class="wf-chip warn">' + (waiting === 1 ? 'Webhook' : waiting + ' webhooks') + ' needs its signing secret</span>');
    if (!chips.length) chips.push(chip('hand', 'Runs when you start it', 'Nothing starts it on its own: it runs when you or your app start it'));
    return chips.join('');
  }
  function workflowLastRunChipHtml(w, r) {
    var when = r ? new Date(r.started_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    var next = when ? '<span class="wf-chip-next">Last run ' + escapeHtml(when) + '</span>' : '';
    if (workflowNeedsDecision(w)) return '<span class="wf-chip warn">Waiting for you</span>' + next;
    if (!r) return '<span class="wf-chip">Not run yet</span>';
    if (r.status === 'running') return '<span class="wf-chip run">Running now</span>' + next;
    if (r.status === 'error') return '<span class="wf-chip bad">Last run failed</span>' + next;
    return '<span class="wf-chip good">Last run done</span>' + next;
  }

  function workflowLastRunHtml(r) {
    if (!r) return '<span class="hint">No runs yet</span>';
    var when = new Date(r.started_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    // A run that finished is just when it ran; the others say their state.
    if (r.status === 'done') return '<span class="hint">Last run ' + escapeHtml(when) + '</span>';
    var pill = r.status === 'error' ? '<span class="le-pill bad">Failed</span>'
      : r.status === 'awaiting_approval' ? '<span class="le-pill ask">Waiting for a decision</span>'
      : '<span class="le-pill accent">Running</span>';
    return pill + '<span class="hint">' + escapeHtml(when) + '</span>';
  }

  // Opens one workflow's row (closing the one open before), or closes it.
  function setWorkflowOpen(card, open) {
    if (card.classList.contains('wf-page')) return;
    var list = card.parentNode;
    if (open && list) {
      var others = list.querySelectorAll('.wf-row.is-open');
      for (var i = 0; i < others.length; i++) if (others[i] !== card) setWorkflowOpen(others[i], false);
    }
    card.classList.toggle('is-open', open);
    card.querySelector('.wf-row-head').setAttribute('aria-expanded', String(open));
    card.querySelector('.wf-row-body').hidden = !open;
    if (open) openWorkflowId = card.dataset.workflow;
    else if (openWorkflowId === card.dataset.workflow) openWorkflowId = null;
    try {
      var url = new URL(location.href);
      url.searchParams.delete('workflow');
      if (openWorkflowId) url.searchParams.set('workflow', openWorkflowId); else url.searchParams.delete('workflow');
      history.replaceState(history.state, '', url);
    } catch (e) { /* the list still works without it */ }
  }

  function showWorkflowTab(card, asked) {
    var key = wfTab(asked);
    workflowTabs[card.dataset.workflow] = key;
    // The start of its instructions under the title, unless they're
    // shown in full right below it.
    card.classList.toggle('on-overview', key === 'overview');
    // Run now's boxes grow with what's typed or pasted, up to their
    // max-height, then scroll.
    var growBoxes = card.querySelectorAll('.workflow-params textarea');
    for (var g = 0; g < growBoxes.length; g++) {
      growBoxes[g].addEventListener('input', function (ev) {
        var box = ev.currentTarget;
        box.style.height = 'auto';
        box.style.height = box.scrollHeight + 2 + 'px';
        box.style.overflowY = box.scrollHeight + 2 > box.clientHeight + 4 ? 'auto' : 'hidden';
      });
    }
    var tabs = card.querySelectorAll('.wf-tab');
    for (var i = 0; i < tabs.length; i++) tabs[i].setAttribute('aria-selected', String(tabs[i].dataset.tab === key));
    var panels = card.querySelectorAll('.wf-panel');
    for (var j = 0; j < panels.length; j++) panels[j].hidden = panels[j].dataset.panel !== key;
    // An older tab's name: its part, in the tab that has it now.
    scrollToWfSection(card, TAB_SECTION[asked]);
  }

  // The Summary: its runs over a time range (7 days to a year) and of
  // every version or one, as totals, day by day and per workflow version,
  // and any alert (a rate that just got worse). The Runs list below
  // follows the same range and version. Both stay for this page's visit.
  var HEALTH_RANGES = [[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, '1 year']];
  var healthDays = 30;
  var healthVersion = '';
  function activityQuery() {
    return 'days=' + healthDays + (healthVersion ? '&version=' + encodeURIComponent(healthVersion) : '');
  }
  function rangeWords() {
    return healthDays >= 365 ? 'the last year' : 'the last ' + healthDays + ' days';
  }
  function loadWorkflowHealth(card, base) {
    var box = card.querySelector('.wf-health');
    if (!box) return;
    if (!box.querySelector('.wf-range')) {
      box.innerHTML = '<div class="wf-runs-head"><h4 class="wf-sub">Summary</h4><div class="le-seg wf-range" role="group" aria-label="Time range">' +
          HEALTH_RANGES.map(function (r) { return '<button type="button" data-health-days="' + r[0] + '">' + r[1] + '</button>'; }).join('') + '</div>' +
          '<label class="wf-version-pick" hidden><span>Version</span><select aria-label="Workflow version"></select></label></div>' +
        '<div class="wf-health-body"><p class="hint" style="margin:0">Loading' + String.fromCharCode(8230) + '</p></div>';
      box.addEventListener('click', function (ev) {
        var b = ev.target.closest && ev.target.closest('[data-health-days]');
        if (!b || Number(b.dataset.healthDays) === healthDays) return;
        healthDays = Number(b.dataset.healthDays);
        reloadActivity(card);
      });
      box.querySelector('.wf-version-pick select').addEventListener('change', function (ev) {
        healthVersion = ev.target.value;
        reloadActivity(card);
      });
    }
    box.querySelectorAll('[data-health-days]').forEach(function (b) { b.setAttribute('aria-pressed', String(Number(b.dataset.healthDays) === healthDays)); });
    var body = box.querySelector('.wf-health-body');
    var want = activityQuery();
    body.style.opacity = '0.5';
    fetch(base + '/health?' + want, { headers: { accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : r.json().then(function (b) { throw new Error(b.error || 'HTTP ' + r.status); }); })
      .then(function (h) {
        if (want !== activityQuery()) return;
        body.style.opacity = '';
        body.innerHTML = improvementBannerHtml(h.improvement) + workflowHealthHtml(h);
        wireImprovementBanner(body, decodeURIComponent(base.split('/')[2]), card, base);
        // The versions that ran in this range, newest first; one picked
        // stays listed even when it didn't run in a shorter range.
        var versions = (h.versionsRun || []).map(function (v) { return v == null ? 'none' : String(v); });
        if (healthVersion && versions.indexOf(healthVersion) === -1) versions.push(healthVersion);
        var pick = box.querySelector('.wf-version-pick');
        pick.hidden = versions.length < 2 && !healthVersion;
        pick.querySelector('select').innerHTML = '<option value="">All versions</option>' + versions.map(function (v) {
          return '<option value="' + escapeHtml(v) + '"' + (v === healthVersion ? ' selected' : '') + '>' + (v === 'none' ? 'Before versions' : 'Version ' + escapeHtml(v)) + '</option>';
        }).join('');
      })
      .catch(function (err) { body.style.opacity = ''; body.innerHTML = '<p class="error">Could not load it: ' + escapeHtml(err.message) + '</p>'; });
  }
  // The range or version changed: the Summary and the Runs follow.
  function reloadActivity(card) {
    var name = currentName;
    var base = '/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(card.dataset.workflow);
    loadWorkflowHealth(card, base);
    loadWorkflowRuns(name, card, base);
  }

  function healthPct(part, whole) { return whole ? Math.round(100 * part / whole) + '%' : String.fromCharCode(8212); }
  function healthTime(ms) {
    if (ms == null) return String.fromCharCode(8212);
    if (ms < 60000) return (ms / 1000).toFixed(1) + ' s';
    var min = Math.round(ms / 60000);
    return min < 60 ? min + ' min' : Math.floor(min / 60) + ' h ' + (min % 60) + ' min';
  }
  function healthCost(usd) { return usd == null ? String.fromCharCode(8212) : '$' + (usd >= 0.1 ? usd.toFixed(2) : usd.toFixed(3)); }

  // Runs per day (a bar a week past two months) against a scale, the
  // failed part of each bar in red; hovering a bar says its day and numbers.
  function healthChartHtml(daily) {
    var unit = 'day';
    if (daily.length > 60) {
      unit = 'week';
      var weeks = [];
      for (var k = 0; k < daily.length; k += 7) {
        var part = daily.slice(k, k + 7);
        weeks.push({ date: part[0].date, to: part[part.length - 1].date, runs: part.reduce(function (n, d) { return n + d.runs; }, 0), failed: part.reduce(function (n, d) { return n + d.failed; }, 0) });
      }
      daily = weeks;
    }
    var most = 0;
    daily.forEach(function (d) { if (d.runs > most) most = d.runs; });
    // A round top for the scale: 1, 2, 5, 10, 20, 50...
    var top = 1;
    while (top < most) top = String(top).charAt(0) === '2' ? top * 2.5 : top * 2;
    var day = function (iso) { return new Date(iso + 'T00:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }); };
    var n = daily.length;
    var bars = daily.map(function (d, i) {
      var when = unit === 'week' ? day(d.date) + ' ' + String.fromCharCode(8211) + ' ' + day(d.to) : new Date(d.date + 'T00:00:00Z').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
      var tip = when + '&#10;' + (d.runs ? d.runs + (d.runs === 1 ? ' run' : ' runs') + '&#10;' + (d.runs - d.failed) + ' done' + DOT + d.failed + ' failed' : 'No runs');
      var side = i > n * 0.75 ? ' is-end' : i < n * 0.25 ? ' is-start' : '';
      return '<div class="hc-col' + side + (d.runs ? '' : ' is-empty') + '" data-tip="' + tip + '">' +
        '<div class="hc-bar" style="height:' + (d.runs / top * 100).toFixed(1) + '%">' +
          (d.failed ? '<span class="hc-bad" style="height:' + (d.failed / d.runs * 100).toFixed(1) + '%"></span>' : '') + '</div></div>';
    }).join('');
    // About six dates along the bottom, where their bars are.
    var ticks = [];
    var count = Math.min(6, n);
    for (var t = 0; t < count; t++) {
      var idx = count === 1 ? 0 : Math.round(t * (n - 1) / (count - 1));
      ticks.push('<span style="left:' + ((idx + 0.5) / n * 100).toFixed(2) + '%">' + escapeHtml(day(daily[idx].date)) + '</span>');
    }
    return '<figure class="hc">' +
      '<div class="hc-plot"><div class="hc-y"><span>' + top + '</span><span>' + (top % 2 ? (top / 2).toFixed(1) : top / 2) + '</span><span>0</span></div>' +
        '<div class="hc-area"><div class="hc-grid"><i></i><i></i><i></i></div><div class="hc-bars">' + bars + '</div></div></div>' +
      '<div class="hc-x">' + ticks.join('') + '</div>' +
      '<figcaption><span class="hc-key"><i class="hc-key-ok"></i>Done</span><span class="hc-key"><i class="hc-key-bad"></i>Failed</span><span>Runs per ' + unit + '</span></figcaption>' +
    '</figure>';
  }

  // The runs in range by the workflow version they ran: one line when
  // they all ran the same one; else each version side by side, with a
  // column for each number some version has.
  function healthVersionsHtml(h) {
    var vs = h.versions || [];
    var name = function (v) { return v.version == null ? 'Before versions' : 'Version ' + v.version; };
    // A version picked above already says which one.
    if (vs.length < 2 && healthVersion) return '';
    if (vs.length < 2) return vs.length ? '<p class="wf-health-one">All runs in this range used ' + (vs[0].version == null ? 'the workflow from before versions' : '<strong>version ' + vs[0].version + '</strong>') + '.</p>' : '';
    var day = function (iso) { return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
    var decided = function (v) { return v.approved + v.denied; };
    var cols = [
      ['Runs', function (v) { return String(v.runs); }, true],
      ['Failed', function (v) { return healthPct(v.failed, v.finished); }, true],
      ['Approved', function (v) { return healthPct(v.approved, decided(v)); }, vs.some(function (v) { return decided(v); })],
      ['Changed or denied', function (v) { return healthPct(v.changed + v.denied, decided(v)); }, vs.some(function (v) { return decided(v); })],
      ['Questions per run', function (v) { return v.runs ? (v.questions / v.runs).toFixed(1) : '0'; }, vs.some(function (v) { return v.questions; })],
      ['Used unedited', function (v) { return v.feedback ? healthPct(v.unedited, v.feedback) : String.fromCharCode(8212); }, vs.some(function (v) { return v.feedback; })],
      ['Time', function (v) { return healthTime(v.medianMs); }, true],
      ['Cost per run', function (v) { return healthCost(v.costPerRunUsd); }, vs.some(function (v) { return v.costPerRunUsd != null; })],
    ].filter(function (c) { return c[2]; });
    return '<details class="wf-health-more"><summary>Compare versions <span class="hint">' + vs.length + ' ran in this range</span></summary>' +
      '<div class="wf-health-table"><table><thead><tr><th>Version</th>' + cols.map(function (c) { return '<th>' + c[0] + '</th>'; }).join('') + '</tr></thead><tbody>' +
      vs.map(function (v) {
        return '<tr><td><strong>' + name(v) + '</strong><span class="hint wf-health-when">' + escapeHtml(day(v.from)) + (day(v.from) !== day(v.to) ? ' ' + String.fromCharCode(8211) + ' ' + escapeHtml(day(v.to)) : '') + '</span></td>' +
          cols.map(function (c) { return '<td>' + c[1](v) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table></div></details>';
  }

  function workflowHealthHtml(h) {
    var t = h.total;
    if (!t.runs) return '<div class="ab-empty">No runs in the last ' + (h.days >= 365 ? 'year' : h.days + ' days') + '.</div>';
    var decided = t.approved + t.denied;
    var alerts = (h.alerts || []).map(function (a) { return '<div class="wf-health-alert" role="alert">' + escapeHtml(a.text) + '</div>'; }).join('');
    var stat = function (label, value, detail) { return '<div class="wf-score"><span class="wf-score-k">' + label + '</span><strong class="wf-score-v">' + value + '</strong>' + (detail ? '<span class="hint">' + detail + '</span>' : '') + '</div>'; };
    var stats = '<div class="wf-scores">' +
      stat('Runs', String(t.runs), t.failed + ' failed (' + healthPct(t.failed, t.finished) + ')') +
      stat('Approved', healthPct(t.approved, decided), decided ? t.changed + ' changed first' + DOT + t.denied + ' denied' : 'none asked') +
      stat('Questions', t.runs ? (t.questions / t.runs).toFixed(1) : '0', 'per run') +
      stat('Time', healthTime(t.medianMs), 'middle run, start to finish') +
      stat('Cost', healthCost(t.costPerRunUsd), t.costPerRunUsd == null ? 'no price for its model' : 'per run' + (t.pricedRuns < t.runs ? ', from ' + t.pricedRuns + ' of ' + t.runs + ' runs' : '')) +
      '</div>';
    return alerts + stats + healthChartHtml(h.daily) + healthVersionsHtml(h);
  }

  // A change's details: each setting from and to, and for long texts the
  // lines added (+) and removed (−), a few shown and the rest folded.
  function changeDetailsHtml(d) {
    var list = d.changes || [];
    var version = d.version || d.brief;
    if (!list.length && !version) return '';
    var MINUS = String.fromCharCode(8722);
    var lineHtml = function (sign, cls, l) { return '<div class="' + cls + '">' + sign + ' ' + escapeHtml(l) + '</div>'; };
    var rows = list.map(function (c) {
      if (c.added || c.removed) {
        var lines = (c.removed || []).map(function (l) { return lineHtml(MINUS, 'chg-del', l); }).concat((c.added || []).map(function (l) { return lineHtml('+', 'chg-ins', l); }));
        var head = '<strong>' + escapeHtml(c.field) + '</strong>';
        var shown = lines.slice(0, 6).join('');
        var more = lines.length > 6 ? '<details><summary>' + (lines.length - 6) + ' more line' + (lines.length - 6 === 1 ? '' : 's') + '</summary>' + lines.slice(6).join('') + '</details>' : '';
        return '<div class="chg-field">' + head + '<div class="chg-lines">' + (shown || '<div class="chg-note">Only spacing changed.</div>') + more + '</div></div>';
      }
      return '<div class="chg-field"><strong>' + escapeHtml(c.field) + '</strong>: <del>' + escapeHtml(c.from) + '</del> ' + String.fromCharCode(8594) + ' <ins>' + escapeHtml(c.to) + '</ins></div>';
    }).join('');
    // The workflow's version before and after ("brief" on older changes).
    if (version) rows = '<div class="chg-note">Workflow v' + version.from + ' ' + String.fromCharCode(8594) + ' v' + version.to + '</div>' + rows;
    return '<div class="chg">' + rows + '</div>';
  }

  // ---- A workflow in three parts: its contract (what the system holds it
  // to: how it starts, its inputs, lookups, tools, model and result), its
  // brief (what the agent reads) and its evidence (how it's doing). ----
  var workflowsMeta = { policies: '', agentModel: '', messaging: null, agentTools: null, limits: null };
  var RSQ = String.fromCharCode(8217);
  var DOT = ' ' + String.fromCharCode(183) + ' ';

  // Where a workflow's approvals and questions go, as a phrase: its app
  // (the contract's address), or the agent's messaging app.
  function workflowDecisionsTo(w) {
    if (w.delivery && w.delivery.decisions_to === 'callback') return 'your app (' + escapeHtml(w.delivery.callback_url) + ')';
    return 'the agent' + String.fromCharCode(8217) + 's messaging app';
  }

  // Where the agent's approvals go by name ("Telegram", "Webhook"), or
  // null with none.
  function workflowChatName() {
    return workflowsMeta.messaging ? (APP_NAMES[workflowsMeta.messaging] || workflowsMeta.messaging) : null;
  }
  // Its chat app by name, for messages people read (Slack, Telegram or
  // Lark), or null.
  function workflowChatAppName() {
    return ['slack', 'telegram', 'lark'].indexOf(workflowsMeta.messaging) !== -1 ? workflowChatName() : null;
  }

  // Where it says it's worth improving (core/workflows.ts's
  // improveNudgeChannels): your app only by default when it has an address.
  function nudgeChannels(w) {
    var n = w.improveNudges || {};
    var autoImprove = n.autoImprove !== false;
    return { inbox: true, chat: n.chat !== false, app: typeof n.app === 'boolean' ? n.app : Boolean(w.delivery && w.delivery.callback_url), autoPublish: autoImprove && n.autoPublish === true, autoImprove: autoImprove, cadence: n.cadence || 'weekly' };
  }

  // The Messaging tab's improving section, in words for whether fixes are
  // auto-published (adapters/http.ts's checkImproveNudge: a fix that goes
  // live is told to chat and your app; one that needs a person, everywhere).
  var LOCK_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  function nudgeText(auto, off) {
    var RSQ = String.fromCharCode(8217);
    var code = '<code>workflow.ready_to_improve</code>';
    if (off) return {
      title: 'When a fix is ready to publish',
      short: 'Auto-improve is off, so no fixes are prepared for you. <a href="#" class="wf-link" data-goto-tab="draft" data-goto-el=".wf-ai">Turn it on in Draft &amp; Eval</a>',
      hint: 'Auto-improve is off in Draft &amp; Eval, so nothing is drafted on its own. Turn it on there, or press Suggest improvements yourself.',
      inbox: 'Nothing, until Auto-improve is on.',
      chat: 'Nothing, until Auto-improve is on.',
      app: 'Nothing, until Auto-improve is on.',
    };
    return auto ? {
      title: 'When a fix is published',
      short: 'After it went live by itself, having passed its evaluation. One that didn' + RSQ + 't pass isn' + RSQ + 't published: it waits for you',
      hint: 'Auto-publish is on: a fix that passes its checks goes live by itself. You' + RSQ + 're told when one does, and asked only when one needs you: it didn' + RSQ + 't pass its checks or has a question. A version that gets worse is put back by itself, and you' + RSQ + 're told.',
      inbox: 'A row when a fix needs you, until it' + RSQ + 's published or someone says not now. Fixes that went live are in Versions.',
      chat: 'A message when a fix goes live, saying what changed; and when one needs you, with a link to review it.',
      app: 'A signed ' + code + ' event when a fix goes live (with its version) or needs you, to its address and the agent' + RSQ + 's webhook. On by default once it has an address.',
    } : {
      title: 'When a fix is ready to publish',
      short: 'Before it goes live: drafted from feedback and evaluated, waiting for you to review and publish',
      hint: 'LoopEngine suggests changes from the feedback, puts them in the draft, adds the runs behind them as eval cases and evaluates the draft, then tells you how it did, so you only review and publish. A draft someone saved is never replaced.',
      inbox: 'A row that opens the evaluated draft, until it' + RSQ + 's published or someone says not now.',
      chat: 'A message saying how the draft did, with a link to review and publish it.',
      app: 'A signed ' + code + ' event to its address, and to the agent' + RSQ + 's webhook. On by default once it has an address.',
    };
  }

  // Its Messaging tab: where every run's messages go, however it starts,
  // moment by moment (a run starts, stops for an approval or question,
  // finishes or fails; and the workflow is worth improving), each with the
  // same three places: the Inbox, the agent's messaging app and your app.
  // What can't be turned off is shown on and locked: the Inbox keeps every
  // run (web/inbox-admin.ts). Your app's switches need its address, below;
  // what each sends is core/run-callbacks.ts's appGets.
  function workflowMessagesHtml(w, agentName) {
    var d = draftedDelivery(w) || w.delivery || {};
    var RSQ = String.fromCharCode(8217);
    var chatName = workflowChatName();
    var chat = workflowChatAppName();
    var chatTxt = escapeHtml(chatName || '');
    var hasUrl = Boolean(d.callback_url);
    var nudges = nudgeChannels(w);
    var appsHref = '?agent=' + encodeURIComponent(agentName) + '&amp;tab=messaging';
    // Without app_events: every decision, finish and failure, and the start
    // only when your app answers the decisions (appGets).
    var appOn = function (ev) {
      if (ev === 'decisions' && d.decisions_to === 'callback') return true;
      if (d.app_events) return d.app_events.indexOf(ev) !== -1;
      return ev === 'started' ? d.decisions_to === 'callback' : true;
    };
    var sw = function (name, on, label, disabled, title) {
      return '<input type="checkbox" class="wfm-switch" name="' + name + '"' + (on ? ' checked' : '') + (disabled ? ' disabled' : '') + (title ? ' title="' + escapeHtml(title) + '"' : '') + ' aria-label="' + label + '">';
    };
    // The Inbox keeps every run: said, not a switch that can't move.
    var locked = function (label) { return '<span class="wfm-always" title="The Inbox keeps every run, so this can' + RSQ + 't be turned off" aria-label="' + label + '">' + LOCK_ICON + 'Always</span>'; };
    var appSw = function (name, ev, label) { return sw(name, hasUrl && appOn(ev), label, !hasUrl, hasUrl ? '' : 'Give your app' + RSQ + 's address under For developers first'); };
    // Webhooks saved with settings of their own: their runs use those.
    var own = (w.triggers || []).filter(function (t) { return t.callback || t.decisions_to || t.chat_notice || t.result_to_chat; });
    // One table: each moment of a run (a row) by where it can go (a column).
    var tr = function (label, hint, inbox, chatCell, app, cls, labelCls) {
      return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><th scope="row"><span class="wfm-k' + (labelCls ? ' ' + labelCls : '') + '">' + label + '</span>' + (hint ? '<span class="hint">' + hint + '</span>' : '') + '</th>' +
        '<td>' + inbox + '</td><td>' + chatCell + '</td><td>' + app + '</td></tr>';
    };
    var tip = function (text) { return escapeHtml(text); };
    return '<form class="wf-msg-form wfm">' +
      (draftedDelivery(w) ? draftNoteHtml('Where messages go is changed in the draft: runs follow the published setting until then.') : '') +
      // A column that can't be used yet is left out: the messaging app's
      // until one is connected, your app's until it has an address.
      '<table class="wfm-grid' + (chatName ? '' : ' wfm-no-chat') + (hasUrl ? '' : ' wfm-no-app') + '"><thead><tr><th></th><th>Inbox</th><th>' + (chatName ? chatTxt : 'Messaging app') + '</th><th>Your app</th></tr></thead><tbody>' +
        tr('When a run starts', 'A heads-up that it has begun', locked('Inbox: always on'),
          sw('msgNoticeOn', Boolean(chat && d.chat_notice), 'Post a note when a run starts', !chat, chat ? 'A short note that it began' : ''),
          appSw('appStarted', 'started', 'Tell your app when a run starts (run.started)')) +
        tr('Approvals and questions', 'When it needs your OK, or an answer, to go on', locked('Inbox: always on'),
          sw('decideChat', Boolean(chatName) && !d.decisions_to, 'Send approvals and questions to the messaging app', !chatName, chatName ? 'Posted there, to answer there' : ''),
          appSw('appDecisions', 'decisions', 'Tell your app about approvals and questions (run.awaiting_approval); with the messaging app off, it answers them through the API')) +
        tr('When it finishes or fails', 'Its result, or what went wrong', locked('Inbox: always on'),
          sw('msgResult', Boolean(chatName && d.result_to_chat), 'Post each result', !chatName, chatName ? 'Its result, with Good and Needs work links' : ''),
          appSw('appFinished', 'finished', 'Tell your app when a run finishes or fails (run.done, run.failed)')) +
        // Worded for whether fixes are auto-published; saved as switched.
        // With Auto-improve off nothing is sent: greyed, its switches kept
        // as they are for when it's back on.
        tr(nudgeText(nudges.autoPublish, !nudges.autoImprove).title, '<span class="wf-msg-nudges-short">' + nudgeText(nudges.autoPublish, !nudges.autoImprove).short + '</span>',
          locked('Inbox: always on, a row to review the fix') + '<span class="wfm-off">Off</span>',
          sw('nudgeChat', Boolean(chatName) && nudges.chat, 'Tell the messaging app', !chatName || !nudges.autoImprove, chatName ? tip('A message saying how the fix did') : '').replace('<input ', '<input data-base-disabled="' + !chatName + '" '),
          sw('nudgeApp', nudges.app, 'Tell your app', !nudges.autoImprove, tip('A signed workflow.ready_to_improve event')).replace('<input ', '<input data-base-disabled="false" '), 'wf-msg-nudges' + (nudges.autoImprove ? '' : ' is-off'), 'wf-msg-nudges-h') +
      '</tbody></table>' +
      (chat ? '<label class="wf-msg-notice"' + (d.chat_notice ? '' : ' hidden') + '><span class="wfm-k">Note posted when a run starts</span><input name="msgNotice" maxlength="1000" placeholder="' + escapeHtml(w.title) + ' started" value="' + escapeHtml(d.chat_notice || '') + '"><span class="hint">{{name}} puts in an input' + RSQ + 's value, e.g. {{topic}}.</span></label>' : '') +
      // Runs started from a message are the conversation's, not these settings'.
      '<p class="hint wfm-note wfm-chat-runs">These are for runs this workflow starts: Run now, a schedule, a webhook or the API. A run that starts from a message (Telegram, Slack or Chat) answers in that conversation: its approvals, its result and a Good / Needs work link once it' + RSQ + 's done all go there, and it isn' + RSQ + 't sent to your app. It still shows in Runs and the Inbox.</p>' +
      (chatName ? '' : '<p class="hint wfm-note">No messaging app yet: <a href="' + appsHref + '">connect Slack, Telegram or Lark</a> to use that column.</p>') +
      '<p class="hint wfm-note wfm-needs-url"' + (hasUrl ? ' hidden' : '') + '>Your own app can get these too: give its address under <a href="#" class="wf-link wf-to-dev">For developers</a>, below.</p>' +
      (own.length
        ? '<div class="wf-msg-own">' + own.map(function (t) {
            return '<p class="hint" style="margin:0">The ' + escapeHtml(t.name) + ' webhook has settings of its own, so its runs use those instead. ' +
              '<button type="button" class="wf-msg-clear-hook" data-trigger="' + escapeHtml(t.trigger_id) + '">Use these instead</button></p>';
          }).join('') + '</div>'
        : '') +
      '<div class="wf-msg-foot"><span class="hint wf-msg-result" role="status"></span></div>' +
      '</form>';
  }

  // For developers, folded at the foot of Overview: starting a run from
  // code (the API), the address its updates go to in your own app, and
  // its id. Its address saves as it's changed, like the switches above.
  function workflowDevHtml(w, name) {
    var d = draftedDelivery(w) || w.delivery || {};
    var RSQ = String.fromCharCode(8217);
    // Starting a run from your app is on the Triggers tab.
    return '<details class="wf-section wf-dev"><summary class="wf-ov-head"><h4 class="wf-sub">For developers</h4><span class="hint">Send its updates to your own app</span></summary>' +
      '<div class="wf-dev-body">' +
        '<label class="wf-dev-part wfm-app"><span class="wfm-k">Send updates to your own app</span>' +
          '<span class="hint wfm-app-what">If your team has its own app or backend, LoopEngine can send it this workflow' + RSQ + 's updates: the ones switched on in the <b>Your app</b> column above. Give the web address (webhook URL) it should receive them at. No app of your own? Leave it empty.</span>' +
          '<span class="wf-dev-url-row"><input class="wf-dev-url" name="msgUrl" inputmode="url" placeholder="https://your-app.com/hooks/loopengine" value="' + escapeHtml(d.callback_url || '') + '">' +
          '<button type="button" class="wf-dev-url-save" disabled>Save</button></span>' +
          '<span class="hint wf-dev-url-status" role="status"></span></label>' +
        '<details class="wfm-app-how"><summary>How your app receives them</summary><p class="hint">Each update is a <code>POST</code> with a JSON body: the event (<code>run.started</code>, <code>run.awaiting_approval</code>, <code>run.done</code>, <code>run.failed</code> or <code>workflow.ready_to_improve</code>) and the run. ' +
          'It' + RSQ + 's signed: the <code>X-LoopEngine-Signature</code> header is <code>t=&lt;time&gt;,v1=&lt;HMAC-SHA256 of "&lt;time&gt;.&lt;body&gt;"&gt;</code> with your workspace' + RSQ + 's callback secret (<a href="/runs/callback-secret" target="_blank" rel="noopener">see it</a>), so your app can check it came from here. Only https addresses on the public internet are accepted.</p></details>' +
        '<div class="wf-dev-part"><span class="wfm-k">Workflow ID</span><span><code>' + escapeHtml(w.id) + '</code> <span class="hint">used by the API, schedules and webhooks</span></span></div>' +
      '</div></details>';
  }

  // Its Triggers tab: the four ways a run starts, each in its own box
  // with what it is: Run now, a schedule, a webhook, your own app's API call.
  function workflowTriggersHtml(w, name, params) {
    var schedules = workflowScheduleItemsHtml(w, name);
    var hasHooks = Boolean(w.webhooks || w.webhooksWaiting || w.webhooksOff);
    var way = function (key, title, what, body) {
      return '<section class="wf-way wf-way-' + key + '"' + '><h4>' + title + '</h4><p class="wf-way-what">' + what + '</p>' + body + '</section>';
    };
    return '<div class="wf-ways">' +
      way('run', 'Run now', 'Starts a run right away. Follow it in Runs.', workflowRunBarHtml(w, params)) +
      way('schedule', 'Schedule', 'Runs it on a timer, like every day at 9:00.',
        (schedules || '<p class="hint" style="margin:0">None yet.</p>') +
        '<div><button type="button" class="workflow-add-schedule">+ Schedule</button></div>') +
      way('webhook', 'When another app says so', 'Stripe, GitHub, Shopify or another service calls a private address (a webhook) when something happens, and each call starts a run.',
        '<div class="workflow-hooks"></div>' +
        (hasHooks ? '' : '<p class="hint wf-hooks-none" style="margin:0">None yet.</p>') +
        '<div class="workflow-hooks-add"' + (w.webhooksWaiting ? ' hidden' : '') + '><button type="button" class="workflow-hooks-btn">+ Webhook</button></div>') +
      // Your own app or backend: a call with an API key.
      way('api', 'From your own app (API)', 'Your app or backend starts a run by calling this address with an API key, and can wait for the result.',
        workflowApiHtml(w, name) +
        '<p class="hint" style="margin:0">It signs in with an API key on LoopEngine Cloud, or with this server' + String.fromCharCode(8217) + 's admin login when you run it yourself: <a href="/channels?view=api">examples in your language</a> under Channels &amp; API.</p>') +
      '</div>';
  }


  // Its instructions as text, each $input marked (no regular expression:
  // this script can't hold a backslash).
  function instructionsHtml(text) {
    var out = '';
    var s = String(text || '');
    var isStart = function (c) { return (c >= 'a' && c <= 'z') || c === '_'; };
    var isPart = function (c) { return isStart(c) || (c >= '0' && c <= '9'); };
    for (var i = 0; i < s.length; i++) {
      if (s.charAt(i) === '$' && isStart(s.charAt(i + 1))) {
        var j = i + 1;
        while (j < s.length && isPart(s.charAt(j))) j++;
        out += '<mark class="wf-var">' + escapeHtml(s.slice(i, j)) + '</mark>';
        i = j - 1;
      } else out += escapeHtml(s.charAt(i));
    }
    return out;
  }

  // Workflow instructions & I/O: what is specific to this workflow (its agent's
  // inherited model, tools, and delivery live in the Inherited section).
  function workflowOverviewHtml(w, name, params) {
    var inputs = Object.keys(w.parameters || {});
    // The draft's inputs, when it changes them (this tab shows what's published).
    var drafted = w.draft && w.draft.fields && w.draft.fields.parameters;
    var draftInputs = Boolean(drafted) && JSON.stringify(drafted) !== JSON.stringify(w.parameters || {});
    var head = function (title, extra) { return '<div class="wf-ov-head"><h4 class="wf-sub">' + title + '</h4>' + (extra || '') + '</div>'; };
    return '<section class="wf-section wf-ov-instr">' + head('Instructions', '<span class="hint">What the agent is told on every run</span><button type="button" class="wf-ov-edit">Edit</button>') +
        '<div class="wf-ov-text">' + instructionsHtml(w.instructions) + '</div></section>' +
      '<section class="wf-section wf-ov-io">' + head('Inputs and reply', '<span class="hint">What a run is given, and what it gives back</span>') +
      '<div class="le-grid wf-ov-facts">' +
        '<div class="wf-ov-fact"><span class="wf-ov-k">Inputs' + (draftInputs ? ' <span class="le-pill warn" title="The published inputs are shown; Edit draft shows the draft' + RSQ + 's">Changed in the draft</span>' : '') + '</span>' + (inputs.length
          ? '<ul class="wf-ov-inputs">' + inputs.map(function (k) {
              var p = w.parameters[k] || {};
              return '<li><code>' + escapeHtml(k) + '</code>' + (p.required ? '<span class="le-pill neutral">required</span>' : '') + (p.description ? '<span class="hint">' + escapeHtml(p.description) + '</span>' : '') + '</li>';
            }).join('') + '</ul>'
          : '<span class="wf-ov-v">None: it does the same thing every run.</span>') + '</div>' +
        '<div class="wf-ov-fact"><span class="wf-ov-k">What it replies with</span>' + (w.output
            ? '<span class="wf-ov-v wf-ov-quote">' + escapeHtml(w.output) + '</span>'
            : '<span class="wf-ov-v">Its own words: no set format.</span>') + '</div>' +
      '</div>' +
      workflowBriefHtml(w) + '</section>';
  }

  // The model its runs use: its own, or the agent's; changed in its editor.
  function workflowModelHtml(w) {
    // The draft's model, when it changes it: what Change saved, marked Draft.
    var draftFields = w.draft && w.draft.fields;
    var drafted = Boolean(draftFields && draftFields.model !== undefined && JSON.stringify(draftFields.model || null) !== JSON.stringify(w.model || null));
    if (drafted) w = Object.assign({}, w, { model: draftFields.model });
    var own = w.model && w.model.model;
    var agentModel = workflowsMeta.agentModel || '';
    var parts = own ? [w.model.provider, w.model.model] : agentModel.split(' ');
    var provider = parts[0] || '';
    var model = parts.slice(1).join(' ') || agentModel || 'Not set';
    return '<section class="wf-section wf-model"><div class="wf-ov-head"><h4 class="wf-sub">Model</h4><span class="hint">What each run thinks with</span><button type="button" class="wf-model-change">Change</button></div>' +
      '<div class="wf-model-row">' + (drafted ? '<span class="le-pill warn" title="Changed in the draft: runs use the published model until it' + String.fromCharCode(8217) + 's published">Draft</span>' : '') + '<span class="wf-model-name">' + escapeHtml(model) + '</span>' + (provider ? '<span class="le-pill neutral">' + escapeHtml(provider) + '</span>' : '') +
        '<span class="hint">' + (own ? 'This workflow' + String.fromCharCode(8217) + 's own, instead of the agent' + String.fromCharCode(8217) + 's (' + escapeHtml(agentModel) + ').' : 'The agent' + String.fromCharCode(8217) + 's model. Set one for this workflow alone with Change.') + '</span></div>' +
      '</section>';
  }

  // Whether text names tool n (core/workflows.ts's namesTool): a compound
  // name (issue_refund) as a whole word; a plain word (search) only in
  // backticks.
  function textNamesTool(text, n) {
    text = text || '';
    var tick = String.fromCharCode(96);
    if (!/[_.-]/.test(n)) return text.indexOf(tick + n + tick) !== -1;
    for (var at = text.indexOf(n); at !== -1; at = text.indexOf(n, at + 1)) {
      if (!/[A-Za-z0-9_]/.test(text.charAt(at - 1)) && !/[A-Za-z0-9_]/.test(text.charAt(at + n.length))) return true;
    }
    return false;
  }
  var TOOL_DECISION = { allow: 'Runs on its own', ask: 'Asks you first', deny: 'Never runs' };
  function tokensText(n) { return n >= 1000 ? (Math.round(n / 100) / 10).toLocaleString() + 'k' : String(n); }
  // The agent's tools by the app or ability each comes from, in order:
  // its own first, then apps and abilities by name, other agents last.
  function toolGroups(tools) {
    var order = [];
    var by = {};
    tools.forEach(function (t) {
      var g = t.group || 'Its own tools';
      if (!by[g]) { by[g] = { name: g, kind: t.kind || 'own', icon: t.icon, tools: [] }; order.push(g); }
      by[g].tools.push(t);
    });
    var rank = function (g) { return by[g].kind === 'own' ? 0 : by[g].kind === 'agent' ? 2 : 1; };
    order.sort(function (a, b) { return rank(a) - rank(b) || a.localeCompare(b); });
    return order.map(function (g) { return by[g]; });
  }
  var TOOL_KIND = { app: 'App', ability: 'App', composio: 'Via Composio', own: 'Built for this agent', agent: 'Another agent' };
  var TOOL_KIND_ICON = {
    app: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2v6"/><path d="M15 2v6"/><path d="M6 8h12v4a6 6 0 0 1-12 0z"/><path d="M12 18v4"/></svg>',
    ability: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 3 7v10l9 5 9-5V7z"/><path d="m3 7 9 5 9-5"/><path d="M12 12v10"/></svg>',
    own: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/></svg>',
    agent: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V4"/><circle cx="9" cy="14" r="1"/><circle cx="15" cy="14" r="1"/></svg>',
  };
  // A group's logo, or its kind's icon when it has none or it won't load.
  function toolGroupHeadHtml(g, extra) {
    var fallback = TOOL_KIND_ICON[g.kind] || TOOL_KIND_ICON.app;
    var img = g.icon ? '<img src="' + escapeHtml(g.icon) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' : '';
    return '<span class="wf-gi" aria-hidden="true">' + fallback + img + '</span><span class="wf-gname">' + escapeHtml(g.name) + '</span>' +
      '<span class="wf-gkind">' + (TOOL_KIND[g.kind] || '') + '</span>' + (extra || '');
  }
  // Which of the agent's tools its runs are offered (core/workflows.ts's
  // workflowToolNames): its list and those its instructions name; every
  // tool when it has no list. Reflects any tool changes saved in the draft.
  function sameToolList(a, b) {
    if (!a && !b) return true;
    if (!a || !b || a.length !== b.length) return false;
    var sa = a.slice().sort(), sb = b.slice().sort();
    for (var i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) return false;
    return true;
  }
  function effectiveAllowedTools(w) {
    if (w.draft && w.draft.fields && w.draft.fields.allowedTools !== undefined) {
      return w.draft.fields.allowedTools || null;
    }
    return w.allowedTools || null;
  }
  function hasDraftedTools(w) {
    return Boolean(w.draft && w.draft.fields && w.draft.fields.allowedTools !== undefined && !sameToolList(w.draft.fields.allowedTools || null, w.allowedTools || null));
  }
  function effectiveInstructions(w) {
    return (w.draft && w.draft.fields && w.draft.fields.instructions !== undefined) ? w.draft.fields.instructions : w.instructions;
  }
  function offeredTools(w) {
    var all = workflowsMeta.agentTools || [];
    var allowed = effectiveAllowedTools(w);
    if (!allowed) return all;
    var listed = {};
    allowed.forEach(function (n) { listed[n] = true; });
    var instr = effectiveInstructions(w);
    return all.filter(function (t) { return listed[t.name] || textNamesTool(instr, t.name); });
  }
  function sumTokens(tools) { return tools.reduce(function (n, t) { return n + (t.tokens || 0); }, 0); }

  // The Workflow tab's Tools: what each run is offered, by app, with what
  // their definitions add to every model call; Choose tools to change it.
  function workflowToolsHtml(w) {
    var all = workflowsMeta.agentTools || [];
    var head = '<div class="wf-ov-head"><h4 class="wf-sub">Tools</h4><span class="hint">What each run can use</span>' + (all.length ? '<button type="button" class="wf-tools-choose">Choose tools</button>' : '') + '</div>';
    if (!all.length) return '<section class="wf-section wf-tools">' + head + '<p class="hint" style="margin:0">The agent has no tools yet. Add apps or abilities on its <a href="?agent=' + encodeURIComponent(currentName) + '&amp;tab=abilities">Apps</a> tab.</p></section>';
    var allowed = effectiveAllowedTools(w);
    var offered = offeredTools(w);
    var draftNote = hasDraftedTools(w) ? draftNoteHtml('These tools are changed in the draft: live runs keep the published tools until then.') : '';
    var body;
    if (!allowed) {
      body = '<div class="wf-tools-all-note"><span>Each run is offered <b>all ' + all.length + '</b> of the agent' + RSQ + 's tools, about ' + tokensText(sumTokens(all)) + ' tokens on every model call.</span>' +
        '<button type="button" class="primary wf-tools-only">Use only the tools it needs</button></div>' +
        '<p class="hint" style="margin:0">Picks the tools its instructions name. Fewer tools make each run cheaper and the model less likely to pick the wrong one; you can add more any time.</p>';
    } else {
      // Each app a card: its header, then its tools, each a button that
      // says what it does (on hover, and in full when clicked).
      var chips = toolGroups(offered).map(function (g) {
        var of = (workflowsMeta.agentTools || []).filter(function (t) { return (t.group || 'Its own tools') === g.name; }).length;
        return '<div class="wf-tools-group"><div class="wf-tools-app">' + toolGroupHeadHtml(g, '<span class="hint">' + g.tools.length + ' of its ' + of + ' tool' + (of === 1 ? '' : 's') + '</span>') + '</div>' +
          '<div class="wf-tools-chips">' + g.tools.map(function (t) {
            var desc = t.description || 'No description.';
            var tip = desc.length > 200 ? desc.slice(0, 200).replace(/\\s+\\S*$/, '') + String.fromCharCode(8230) + ' (click for more)' : desc;
            return '<button type="button" class="wf-tool wf-tool-btn ' + escapeHtml(t.decision) + '" data-tool="' + escapeHtml(t.name) + '" data-tip="' + escapeHtml(tip) + '" aria-expanded="false"><span class="wf-tool-dot" aria-hidden="true"></span>' + escapeHtml(t.name) + '</button>';
          }).join('') + '</div><div class="wf-tool-info" hidden></div></div>';
      }).join('');
      var n = offered.length;
      body = (chips ? '<div class="wf-tools-groups">' + chips + '</div>' : '<p class="hint" style="margin:0">None of the agent' + RSQ + 's tools: it only writes, decides and asks you.</p>') +
        // The cost in tokens on pointing: it matters to few.
        '<div class="wf-tools-foot"><p class="hint wf-tools-sum" title="' + escapeHtml('About ' + tokensText(sumTokens(offered)) + ' tokens of tool definitions per model call' + (all.length > n ? ' (all ' + all.length + ' would be ' + tokensText(sumTokens(all)) + ')' : '') + '. Fewer tools: cheaper runs, and fewer wrong picks.') + '">Uses <b>' + n + '</b> of the agent' + RSQ + 's ' + all.length + ' tools.</p>' +
        '<p class="hint wf-tools-legend"><span class="wf-tool allow"><span class="wf-tool-dot"></span>runs on its own</span><span class="wf-tool ask"><span class="wf-tool-dot"></span>asks you first</span><span class="wf-tool deny"><span class="wf-tool-dot"></span>never runs</span><span>It can always ask you a question.</span></p></div>';
    }
    return '<section class="wf-section wf-tools">' + head + draftNote + body + '<div class="wf-tp" hidden></div></section>';
  }

  // Choose tools: every tool the agent has, by app, to tick; those its
  // instructions name stay on. Counts and tokens follow the ticks.
  // Each app folds: its header (tick it for all its tools, click it to
  // open) is always in view, so no app's list is a long scroll away.
  // Searching opens every app with a match.
  function toolPickerHtml(w, picked, filter, expanded) {
    var all = workflowsMeta.agentTools || [];
    var f = (filter || '').toLowerCase();
    var instr = effectiveInstructions(w);
    var allowed = effectiveAllowedTools(w);
    expanded = expanded || {};
    var groups = toolGroups(all).map(function (g) {
      var shown = g.tools.filter(function (t) { return !f || (t.name + ' ' + (t.description || '') + ' ' + g.name).toLowerCase().indexOf(f) !== -1; });
      if (!shown.length) return '';
      var on = g.tools.filter(function (t) { return picked[t.name] || textNamesTool(instr, t.name); }).length;
      var open = Boolean(f) || Boolean(expanded[g.name]);
      var head = '<div class="wf-tp-ghead"><input type="checkbox" class="wf-tp-gcheck" data-group="' + escapeHtml(g.name) + '"' + (on === g.tools.length ? ' checked' : on ? ' data-some="1"' : '') + ' aria-label="All of ' + escapeHtml(g.name) + '">' +
        '<button type="button" class="wf-tp-gtoggle" data-group="' + escapeHtml(g.name) + '" aria-expanded="' + open + '"><span class="wf-tp-chev" aria-hidden="true"></span>' +
          toolGroupHeadHtml(g, '<span class="hint">' + (f ? shown.length + ' match' + (shown.length === 1 ? '' : 'es') + DOT : '') + on + ' of ' + g.tools.length + ' on</span>') + '</button></div>';
      if (!open) return '<div class="wf-tp-group">' + head + '</div>';
      return '<div class="wf-tp-group is-open">' + head +
        shown.map(function (t) {
          var fixed = textNamesTool(instr, t.name);
          return '<label class="wf-tp-tool' + (fixed ? ' is-fixed' : '') + '"><input type="checkbox" class="wf-tp-check" data-tool="' + escapeHtml(t.name) + '"' + (picked[t.name] || fixed ? ' checked' : '') + (fixed ? ' disabled' : '') + '>' +
            '<span class="wf-tp-main"><span class="wf-tp-name"><code>' + escapeHtml(t.name) + '</code><span class="wf-tool ' + escapeHtml(t.decision) + '"><span class="wf-tool-dot"></span>' + (TOOL_DECISION[t.decision] || escapeHtml(t.decision)) + '</span>' + (fixed ? '<span class="hint">named in its instructions</span>' : '') + '</span>' +
            (t.description ? '<span class="hint wf-tp-desc">' + escapeHtml(t.description) + '</span>' : '') + '</span></label>';
        }).join('') + '</div>';
    }).join('');
    var chosen = all.filter(function (t) { return picked[t.name] || textNamesTool(instr, t.name); });
    return '<div class="wf-tp-bar">' + (all.length > 8 ? '<input type="search" class="wf-tp-filter" placeholder="Search tools" aria-label="Search tools" value="' + escapeHtml(filter || '') + '">' : '') +
        '<button type="button" class="wf-tp-named">Only what its instructions name</button><button type="button" class="wf-tp-every">Select all</button></div>' +
      '<div class="wf-tp-list">' + (groups || '<p class="hint" style="margin:6px">No tool matches.</p>') + '</div>' +
      '<div class="wf-tp-foot"><span class="hint wf-tp-count"><b>' + chosen.length + ' of ' + all.length + '</b> tools' + DOT + 'about ' + tokensText(sumTokens(chosen)) + ' tokens per model call</span>' +
        '<span class="wf-tp-actions"><button type="button" class="wf-tp-cancel">Cancel</button><button type="button" class="primary wf-tp-save">Save to draft</button></span></div>' +
      '<p class="hint" style="margin:0">Saved to the draft ' + String.fromCharCode(8212) + ' live runs keep using the published tools until you publish. Permissions are set on the agent' + RSQ + 's Permissions tab.' + (allowed ? ' <button type="button" class="wf-link wf-tp-all">Offer every tool instead</button>' : '') + '</p>';
  }

  // The shared policies every workflow reads, and the message it was
  // first asked for in.
  function workflowBriefHtml(w) {
    var policies = workflowsMeta.policies;
    return (policies
        ? '<details class="wf-original"><summary>Shared policies, read by every workflow</summary><div class="workflow-steps-text">' + escapeHtml(policies) + '</div><p class="hint" style="margin:6px 0 0">Change them in <a href="/config?section=settings">Settings</a>.</p></details>'
        : '<p class="hint" style="margin:0">No shared policies yet. Rules every workflow should follow, like your refund window or who signs messages, go in <a href="/config?section=settings">Settings</a>, so you write them once.</p>') +
      (w.originalRequest ? '<details class="wf-original"><summary>Original message</summary><div class="workflow-steps-text">' + escapeHtml(w.originalRequest) + '</div></details>' : '');
  }


  // The Activity tab: its execution history over the last 30 days (runs
  // per day, failures, approvals, time and cost), then its runs, each a
  // card with the workflow version it ran and View trace. A trace takes
  // the tab's place: the run's execution details, then its execution
  // trace, step by step (see workflowTraceHtml).
  function workflowActivityHtml(w, runsHtml, name) {
    if (!workflowPageId) {
      return '<section class="wf-section"><h4 class="wf-sub">Latest runs</h4>' +
        (runsHtml ? '<ul class="wf-run-lines">' + runsHtml + '</ul>' : '<p class="hint" style="margin:0">No runs yet.</p>') + '</section>';
    }
    var loading = '<p class="hint" style="margin:0">Loading' + String.fromCharCode(8230) + '</p>';
    var auditHref = '/audit?agent=' + encodeURIComponent(name) + '&workflow=' + encodeURIComponent(w.id);
    return '<div class="wf-act-main">' +
        '<section class="wf-section wf-health">' + loading + '</section>' +
        '<section class="wf-section"><div class="wf-runs-head"><h4 class="wf-sub">Runs <span class="hint wf-runs-count"></span></h4>' +
          '<div class="le-seg wf-run-filter" role="group" aria-label="Show runs" hidden></div>' +
          '<span class="wf-runs-links"><a href="/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(w.id) + '/audit/report" title="A report of its runs, versions and changes, to share or print">Report</a>' +
          '<a href="' + auditHref + '" title="Who changed this workflow, and when, in Audit">Change history</a></span></div>' +
          '<div class="wf-runs">' + loading + '</div></section>' +
      '</div>' +
      // A run opens over the list, which stays as it was underneath.
      '<dialog class="wf-trace-dialog" aria-label="Run"><div class="wf-trace"></div></dialog>';
  }

  var RUN_PILLS = { done: ['good', 'Done'], error: ['bad', 'Failed'], awaiting_approval: ['ask', 'Waiting'], running: ['accent', 'Running'] };
  var RUN_SOURCES = { console: 'Run now', api: 'API', schedule: 'Schedule', webhook: 'Webhook', assignment: 'Assigned', chain: 'Another workflow', message: 'A message' };
  var RUN_VIA = { telegram: 'Telegram', slack: 'Slack', lark: 'Lark', chat: 'Chat' };
  // A run's start: what started it, and for a conversation, where and who.
  function runSourceLabel(r) {
    if (r.source === 'message') return [RUN_VIA[r.via] || 'A message', r.asked_by || ''].filter(Boolean).join(' ' + String.fromCharCode(183) + ' ');
    return RUN_SOURCES[r.source] || r.source || '';
  }
  function runPillHtml(status) {
    var p = RUN_PILLS[status] || ['', status];
    return '<span class="le-pill ' + p[0] + '">' + p[1] + '</span>';
  }
  function runWhen(iso) {
    return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function runVersionOf(r) {
    return r.versions ? (r.versions.workflow || r.versions.brief || null) : null;
  }

  // Its runs in the Summary's range and version, newest first, 50 at a
  // time: a filter by how they ended (counts for the whole range), then a
  // row per run that opens it (its result and trace).
  var RUN_FILTERS = [['', 'All'], ['done', 'Done'], ['error', 'Failed'], ['awaiting_approval', 'Waiting'], ['running', 'Running']];
  function loadWorkflowRuns(name, card, base) {
    var box = card.querySelector('.wf-runs');
    if (!box) return;
    var w = workflowsById[card.dataset.workflow];
    var filter = card.querySelector('.wf-run-filter');
    var state = card._runs = { status: (card._runs && card._runs.status) || '', offset: 0 };
    var draw = function (append) {
      var want = activityQuery() + (state.status ? '&status=' + state.status : '') + '&offset=' + state.offset;
      if (!append) box.style.opacity = '0.5';
      fetch(base + '/runs?' + want, { headers: { accept: 'application/json' } })
        .then(function (r) { return r.ok ? r.json() : r.json().then(function (b) { throw new Error(b.error || 'HTTP ' + r.status); }); })
        .then(function (data) {
          if (card._runs !== state) return;
          box.style.opacity = '';
          var runs = data.runs || [];
          var counts = data.counts || {};
          var all = data.all != null ? data.all : runs.length;
          var count = card.querySelector('.wf-runs-count');
          if (count) count.textContent = all ? all + ' in ' + rangeWords() : '';
          if (filter) {
            filter.innerHTML = RUN_FILTERS.filter(function (f) { return !f[0] || counts[f[0]]; }).map(function (f) {
              return '<button type="button" data-run-filter="' + f[0] + '" aria-pressed="' + (f[0] === state.status) + '">' + f[1] + ' <span class="wf-run-filter-n">' + (f[0] ? counts[f[0]] : all) + '</span></button>';
            }).join('');
            filter.hidden = !all;
          }
          var rows = runs.map(function (r) { return runCardHtml(w, r); }).join('');
          var more = data.total != null && state.offset + runs.length < data.total
            ? '<button type="button" class="wf-runs-more">Show more (' + (data.total - state.offset - runs.length) + ' more)</button>' : '';
          var list = box.querySelector('.wf-run-rows');
          if (append && list) {
            list.insertAdjacentHTML('beforeend', rows);
            var oldMore = box.querySelector('.wf-runs-more');
            if (oldMore) oldMore.remove();
            if (more) box.insertAdjacentHTML('beforeend', more);
          } else {
            box.innerHTML = runs.length ? '<ol class="wf-run-rows">' + rows + '</ol>' + more
              : '<div class="ab-empty">' + (all ? 'None of these in ' + rangeWords() + '.' : 'No runs in ' + rangeWords() + (healthVersion ? ' of this version' : '') + '. Start one from Triggers (Run now), an app, a schedule or a webhook.') + '</div>';
          }
        })
        .catch(function (err) { box.style.opacity = ''; box.innerHTML = '<p class="error">Could not load its runs: ' + escapeHtml(err.message) + '</p>'; });
    };
    state.draw = draw;
    draw(false);
    if (box.dataset.wired) return;
    box.dataset.wired = '1';
    box.addEventListener('click', function (ev) {
      var more = ev.target.closest('.wf-runs-more');
      if (more) { more.disabled = true; card._runs.offset += 50; card._runs.draw(true); return; }
      var b = ev.target.closest('.wf-run-trace');
      if (!b) return;
      openRunTrace(name, card, b.getAttribute('data-run'));
    });
    if (filter) filter.addEventListener('click', function (ev) {
      var f = ev.target.closest('[data-run-filter]');
      if (!f) return;
      card._runs.status = f.dataset.runFilter;
      card._runs.offset = 0;
      card._runs.draw(false);
    });
  }

  var RUN_ICONS = {
    done: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5 9-10"/></svg>',
    error: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    awaiting_approval: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 7v5l3 2"/></svg>',
    running: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 3a9 9 0 1 0 9 9"/></svg>',
  };
  // A run as a row: how it ended, when and how it started, a line of its
  // result (or error), its inputs and version. The whole row opens it.
  function runCardHtml(w, r) {
    var version = runVersionOf(r);
    var values = r.params ? Object.keys(r.params).map(function (k) { return k + ': ' + r.params[k]; }).join(DOT) : '';
    // A conversation's run: open while the person is to reply; ended with
    // no reply when it went quiet open.
    var chatRun = r.source === 'message';
    var outcome = r.status === 'error' ? (r.error || 'Failed')
      : r.status === 'awaiting_approval' ? 'Waiting for your approval'
      : r.status === 'running' ? (chatRun ? 'Waiting for a reply' + (r.result ? ': ' + r.result : '') : 'Running' + String.fromCharCode(8230))
      : chatRun && r.no_reply ? 'Ended with no reply' + (r.result ? ': ' + r.result : '')
      : (r.result || '');
    var took = r.finished_at ? healthTime(Date.parse(r.finished_at) - Date.parse(r.started_at)) : '';
    var label = (RUN_PILLS[r.status] || ['', r.status])[1];
    return '<li><button type="button" class="wf-run-row wf-run-trace is-' + escapeHtml(r.status) + '" data-run="' + escapeHtml(r.run_id) + '" data-status="' + escapeHtml(r.status) + '">' +
      '<span class="wf-run-ico" title="' + escapeHtml(label) + '">' + (RUN_ICONS[r.status] || '') + '</span>' +
      '<span class="wf-run-main">' +
        '<span class="wf-run-top"><strong>' + escapeHtml(runWhen(r.started_at)) + '</strong>' +
          '<span class="wf-run-meta">' + escapeHtml(runSourceLabel(r)) + (took ? DOT + escapeHtml(took) : '') + (version ? DOT + 'v' + version : '') + '</span></span>' +
        (outcome ? '<span class="wf-run-out">' + escapeHtml(outcome.split(String.fromCharCode(10)).join(' ').slice(0, 240)) + '</span>' : '') +
        runEvidenceHtml(w || {}, r) +
      '</span>' +
      (values ? '<span class="wf-run-in" title="' + escapeHtml(values) + '">' + escapeHtml(values.length > 40 ? values.slice(0, 40) + String.fromCharCode(8230) : values) + '</span>' : '') +
      '<span class="wf-run-go" aria-hidden="true">' + String.fromCharCode(8250) + '</span>' +
    '</button></li>';
  }

  // The run whose trace is open on each workflow's page, and its step, so
  // a redraw (a running run refreshing) keeps it open.
  var openTraces = {};
  if (workflowPageId && pageParams.get('run')) openTraces[workflowPageId] = { run: pageParams.get('run'), step: null };

  function setRunParam(runId) {
    var q = new URLSearchParams(location.search);
    // The tab underneath stays as it is: a run opens over any of them.
    if (runId) q.set('run', runId); else q.delete('run');
    history.replaceState(null, '', location.pathname + '?' + q.toString());
  }

  function openRunTrace(name, card, runId) {
    var id = card.dataset.workflow;
    var prev = openTraces[id];
    openTraces[id] = { run: runId, step: prev && prev.run === runId ? prev.step : null };
    setRunParam(runId);
    var dlg = card.querySelector('.wf-trace-dialog');
    var box = card.querySelector('.wf-trace');
    if (!dlg || !box) return;
    // Out of the Activity tab's panel, so it opens over whichever tab is shown.
    if (dlg.parentNode !== card) card.appendChild(dlg);
    if (!dlg.dataset.wired) {
      dlg.dataset.wired = '1';
      // Esc, a click outside or Close: back to the list just as it was.
      dlg.addEventListener('close', function () { forgetRunTrace(card); });
      dlg.addEventListener('click', function (ev) { if (ev.target === dlg) dlg.close(); });
    }
    if (!prev || prev.run !== runId || !box.innerHTML) box.innerHTML = '<p class="hint">Loading the run' + String.fromCharCode(8230) + '</p>';
    if (!dlg.open) dlg.showModal();
    // The run last opened stays marked in the list.
    card.querySelectorAll('.wf-run-row.is-last').forEach(function (r) { r.classList.remove('is-last'); });
    var row = card.querySelector('.wf-run-row[data-run="' + runId + '"]');
    if (row) row.classList.add('is-last');
    fetch('/agents/' + encodeURIComponent(name) + '/runs/' + encodeURIComponent(runId) + '/trace', { headers: { accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : r.json().then(function (b) { throw new Error(b.error || 'HTTP ' + r.status); }); })
      .then(function (t) {
        if (!openTraces[id] || openTraces[id].run !== runId) return;
        box.innerHTML = workflowTraceHtml(name, t);
        wireTrace(name, card, box, t);
      })
      .catch(function (err) {
        box.innerHTML = traceBarHtml(name, runId) + '<p class="error">Could not load the trace: ' + escapeHtml(err.message) + '</p>';
        wireTrace(name, card, box, null);
      });
  }

  function closeRunTrace(card) {
    var dlg = card.querySelector('.wf-trace-dialog');
    if (dlg && dlg.open) dlg.close();
    else forgetRunTrace(card);
  }
  function forgetRunTrace(card) {
    delete openTraces[card.dataset.workflow];
    setRunParam(null);
    var box = card.querySelector('.wf-trace');
    if (box) box.innerHTML = '';
  }

  // Back to the runs; the run's conversation in the Inbox; its record (the
  // run, every event in it, its trace, and the workflow version and
  // policies it ran under) or just its trace, as a file; and, for a run
  // that finished, saving it as an eval case.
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

  // The steps from start to end: the run starting (its input), each step
  // the trace kept, and the run ending (its output or error).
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

  // A long text in a run: its first dozen lines, fading out, with Show
  // all; Copy; and, for a reply in markdown, Formatted and Raw. Wired once
  // on the run's popup (wireLongBlocks).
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

  function workflowTraceHtml(name, t) {
    var steps = traceSteps(t);
    var start = Date.parse(t.started_at);
    var end = t.finished_at ? Date.parse(t.finished_at) : start;
    steps.forEach(function (s) { var e = Date.parse(s.at) + (s.duration_ms || 0); if (e > end) end = e; });
    var total = Math.max(1, end - start);
    var cost = t.cost || {};
    // Its model calls as the trace kept them, where usage wasn't recorded.
    var calls = (t.step_events || []).filter(function (s) { return s.type === 'model_call'; });
    var sum = function (k) { return calls.reduce(function (n, s) { return n + (s[k] || 0); }, 0); };
    var tokensIn = cost.input_tokens || sum('input_tokens');
    var tokensOut = cost.output_tokens || sum('output_tokens');
    var item = function (k, v) { return '<div class="wf-xd-item"><dt>' + k + '</dt><dd>' + v + '</dd></div>'; };
    var params = Object.keys((t.input && t.input.params) || {});
    // When it ran, then which version, how it started and how long it
    // took; below, the rest of what's known about it (nothing shown as a
    // dash).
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
        (tokensIn || tokensOut ? item('Tokens', traceTokens(tokensIn) + ' in' + DOT + traceTokens(tokensOut) + ' out') : '') +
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
      var meta = s.type === 'model_call' ? traceTokens(s.input_tokens) + ' / ' + traceTokens(s.output_tokens) + ' tokens'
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

  // A value as text: a string as it is; model messages and replies as
  // what each said (its text, the tools it called, what they returned);
  // anything else as JSON.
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
    // A tool's JSON reply, laid out.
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

  // A step's details: what it was (tool, model, status, who), how long it
  // took and its tokens, any error, then its input and output in full.
  function stepDetailHtml(s, t) {
    var start = Date.parse(t.started_at);
    var kind = STEP_KINDS[s.type] || [s.type];
    var rows = [];
    var row = function (k, v) { rows.push('<div class="wf-xd-item"><dt>' + k + '</dt><dd>' + v + '</dd></div>'); };
    var block = function (k, v) { return v == null || v === '' ? '' : '<div class="wf-tv-block"><div class="wf-xd-k">' + k + '</div>' + longBlockHtml(traceValueText(v), false) + '</div>'; };
    if (s.type === 'tool_call') { row('Tool', '<code>' + escapeHtml(s.name) + '</code>'); if (s.status) row('Status', escapeHtml(s.status)); }
    if (s.type === 'model_call') {
      row('Model', escapeHtml(s.model || (t.model && t.model.model) || String.fromCharCode(8212)));
      row('Tokens', traceTokens(s.input_tokens) + ' in' + DOT + traceTokens(s.output_tokens) + ' out');
      if (s.stop_reason) row('Stop reason', escapeHtml(s.stop_reason));
      if (s.messages_sent != null) row('Messages sent', String(s.messages_sent));
    }
    if (s.type === 'prompt') { if (t.model) row('Model', escapeHtml((t.model.provider ? t.model.provider + ' ' : '') + t.model.model)); row('Tools offered', (s.tools || []).length ? s.tools.map(function (x) { return '<code>' + escapeHtml(x) + '</code>'; }).join(', ') : 'none'); if (s.prior_messages) row('Earlier messages', String(s.prior_messages)); }
    if (s.type === 'decision') { row('Tool', '<code>' + escapeHtml(s.tool) + '</code>'); row('Decision', s.approved ? (s.changed ? 'Approved as changed' : 'Approved') : 'Denied'); }
    if (s.by) row('By', escapeHtml(s.by));
    if (s.type === 'start') row('Started by', escapeHtml(runSourceLabel(t)));
    // When, as a line: the time, how far into the run, how long it took.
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

  // Save as eval case, from a trace: the run becomes one of the cases its
  // workflow's changes are evaluated on.
  function wireTraceEvalCase(name, card, box, t) {
    var btn = box.querySelector('.wf-trace-save-case');
    if (!btn) return;
    var id = card.dataset.workflow;
    var base = '/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(id);
    var panel = box.querySelector('.wf-trace-case');
    var w = workflowsById[id];
    var saved = function () { btn.disabled = true; btn.textContent = 'Saved as a eval case'; };
    if (w && w.evals && (w.evals.cases || []).some(function (k) { return k.fromRun === t.execution_id; })) saved();
    btn.addEventListener('click', function () {
      btn.disabled = true;
      panel.hidden = false;
      panel.innerHTML = '<p class="hint" style="margin:0">Saving' + String.fromCharCode(8230) + '</p>';
      fetchJsonRetryOnce(base + '/evals/cases', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ runId: t.execution_id }) }).then(function (r) {
        if (!r.ok) { btn.disabled = false; panel.innerHTML = '<p class="error">' + escapeHtml(r.body.error || 'Could not save it') + '</p>'; return; }
        saved();
        // The workflow's eval cases as the server now has them (the new
        // one with its id and inputs), and step 2 drawn from them.
        var now = workflowsById[id];
        if (now && r.body && r.body.cases) {
          var ev = Object.assign({}, now.evals || {}, { cases: r.body.cases, rounds: r.body.rounds || (now.evals && now.evals.rounds) || [] });
          ['running', 'judge'].forEach(function (k) { if (r.body[k] !== undefined) ev[k] = r.body[k]; });
          now.evals = ev;
          var evPanel = card.querySelector('.wf-eval-host');
          if (evPanel) { evPanel.innerHTML = workflowEvaluationHtml(now); loadCandidates(name, card, base); loadCaseDetails(card, base); loadJudge(card, base); loadModelTry(card, base); }
        }
        panel.innerHTML = '<p style="margin:0"><span class="le-pill good">Saved</span> It' + RSQ + 's one of this workflow' + RSQ + 's eval cases now. <a href="#" class="wf-link wf-trace-evals">See them in Draft &amp; Eval</a></p>';
        panel.querySelector('.wf-trace-evals').addEventListener('click', function (ev) { ev.preventDefault(); closeRunTrace(card); showWorkflowTab(card, 'evaluation'); });
      });
    });
  }

  function wireTrace(name, card, box, t) {
    var id = card.dataset.workflow;
    box.querySelector('.wf-trace-back').addEventListener('click', function () { closeRunTrace(card); });
    wireLongBlocks(box);
    if (!t) return;
    wireTraceEvalCase(name, card, box, t);
    var steps = traceSteps(t);
    var detailBox = box.querySelector('.wf-tl-detail');
    var buttons = box.querySelectorAll('.wf-tl-step');
    function select(i) {
      for (var k = 0; k < buttons.length; k++) buttons[k].setAttribute('aria-pressed', String(k === i));
      detailBox.innerHTML = stepDetailHtml(steps[i], t);
      if (openTraces[id]) openTraces[id].step = i;
    }
    box.querySelector('.wf-tl').addEventListener('click', function (ev) {
      var b = ev.target.closest('.wf-tl-step');
      if (b) select(Number(b.getAttribute('data-step')));
    });
    // The step open before a redraw, else the first that failed, else the start.
    var kept = openTraces[id] && openTraces[id].step;
    var failed = steps.map(stepFailed).indexOf(true);
    select(kept != null && kept < steps.length ? kept : failed >= 0 ? failed : 0);
    var v = box.querySelector('.wf-xd-version');
    if (v) v.addEventListener('click', function (ev) { ev.preventDefault(); showWorkflowTab(card, 'versions'); });
  }

  // A workflow's draft over its live settings, for the tabs that draft:
  // where messages go (see workflowDraftBannerHtml).
  function draftedDelivery(w) {
    return w.draft && w.draft.messages ? (w.draft.messages.delivery || {}) : null;
  }
  function draftNoteHtml(what) {
    return '<p class="wf-draft-note"><span class="le-pill warn">Draft</span> ' + what + ' Publish the draft to make ' + (what.indexOf('These') === 0 ? 'them' : 'it') + ' live.</p>';
  }

  // Each workflow's eval cases, what each is: the run it came from
  // (GET .../evals/cases/details), kept so a refresh shows them at once.
  var caseDetails = {};
  function casePickFrom(c, d, loaded) {
    if (!c.fromRun) return '<span class="hint">Made from inputs, not from a run</span>';
    if (!d) return '<span class="hint">' + (loaded ? 'Its run is no longer kept' : 'Looking up its run' + String.fromCharCode(8230)) + '</span>';
    var when = new Date(d.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    var replies = d.calls.length
      ? '<span class="ev-pick-calls">' + d.calls.length + (d.calls.length === 1 ? ' tool reply' : ' tool replies') + ' recorded</span>'
      : '<span class="ev-pick-calls is-none">No tool replies recorded</span>';
    return '<span class="hint">From the run of ' + escapeHtml(when) + DOT + escapeHtml(RUN_SOURCES[d.source] || d.source) + (d.version ? DOT + 'v' + d.version : '') + '</span>' + replies;
  }
  function casePickBody(w, c, d, loaded) {
    var inputs = Object.keys(c.params || {});
    var parts = ['<div class="ev-pick-part"><span class="ev-pick-k">Inputs</span>' + (inputs.length
      ? '<dl class="ev-pick-inputs">' + inputs.map(function (k) { return '<dt>' + escapeHtml(k) + '</dt><dd>' + escapeHtml(String(c.params[k])) + '</dd>'; }).join('') + '</dl>'
      : '<span class="hint">None</span>') + '</div>'];
    if (!c.fromRun) return parts.join('');
    if (!d) return parts.join('') + '<p class="hint" style="margin:0">' + (loaded ? 'The run it was saved from is no longer kept, so an eval has no recorded tool replies for it.' : 'Looking up its run' + String.fromCharCode(8230)) + '</p>';
    var href = workflowPageHref(currentName, w.id, 'activity') + '&run=' + encodeURIComponent(d.runId);
    parts.push('<div class="ev-pick-part"><span class="ev-pick-k">The run it came from</span><span>' +
      escapeHtml(new Date(d.at).toLocaleString()) + DOT + escapeHtml(RUN_SOURCES[d.source] || d.source) + (d.version ? DOT + 'v' + d.version : '') + DOT + escapeHtml(d.status === 'done' ? 'Finished' : d.status === 'error' ? 'Failed' : d.status) +
      ' <a class="wf-link ev-pick-trace" href="' + href + '" data-run="' + escapeHtml(d.runId) + '">Open trace</a></span></div>');
    parts.push('<div class="ev-pick-part"><span class="ev-pick-k">Tool replies an eval replays</span>' + (d.calls.length
      ? '<span class="hint">An eval doesn' + RSQ + 't call these tools: it gets the reply they gave in this run.</span><ul class="ev-pick-replies">' + d.calls.map(function (x) {
          var args = Object.keys(x.input || {}).map(function (k) { var v = typeof x.input[k] === 'string' ? x.input[k] : JSON.stringify(x.input[k]); return escapeHtml(k) + ': ' + escapeHtml(v.length > 80 ? v.slice(0, 80) + String.fromCharCode(8230) : v); }).join(DOT);
          return '<li><details><summary><code>' + escapeHtml(x.tool) + '</code>' + (x.failed ? ' <span class="le-pill bad">Failed</span>' : '') + (args ? ' <span class="hint">' + args + '</span>' : '') + '</summary><pre class="ev-pick-reply">' + escapeHtml(x.reply) + '</pre></details></li>';
        }).join('') + '</ul>'
      : '<span class="ev-pick-calls is-none">None recorded: an eval' + RSQ + 's tool calls get a stand-in reply, not real data, so its results can' + RSQ + 't be judged fairly. A run whose tool calls succeeded makes a better case.</span>') + '</div>');
    parts.push('<div class="ev-pick-part"><span class="ev-pick-k">What it ended with</span>' + (d.result
      ? '<details class="ev-pick-result"><summary>Its result (what it did then, not what it should)</summary><div class="workflow-steps-text">' + escapeHtml(d.result) + '</div></details>'
      : '<span class="hint">' + escapeHtml(d.error ? 'Failed: ' + d.error : 'No result') + '</span>') + '</div>');
    return parts.join('');
  }
  // Fills step 1's cases with what each is, once per page (and after a case
  // is added); a refresh draws them from what's kept.
  function loadCaseDetails(card, base) {
    var id = card.dataset.workflow;
    var w = workflowsById[id];
    var evals = (w && w.evals) || { cases: [] };
    var have = caseDetails[id];
    if (!card.querySelector('.ev-picks') || (have && evals.cases.every(function (c) { return !c.fromRun || c.id in have; }))) return;
    fetchJsonRetryOnce(base + '/evals/cases/details').then(function (r) {
      if (!r.ok) return;
      // A case whose run is gone: null, so it isn't looked up again.
      var got = Object.assign({ loaded: true }, r.body.details || {});
      evals.cases.forEach(function (c) { if (c.fromRun && !(c.id in got)) got[c.id] = null; });
      caseDetails[id] = got;
      var items = card.querySelectorAll('.ev-pick');
      for (var i = 0; i < items.length; i++) {
        var c = evals.cases.filter(function (x) { return x.id === items[i].dataset.case; })[0];
        if (!c) continue;
        items[i].querySelector('.ev-pick-from').innerHTML = casePickFrom(c, caseDetails[id][c.id], true);
        items[i].querySelector('.ev-pick-body').innerHTML = casePickBody(w, c, caseDetails[id][c.id], true);
      }
    });
  }

  // Each workflow's judge (GET .../evals/judge): the model judging its
  // evaluations, why, and the models it could be; kept so a refresh shows
  // it at once.
  var judgeInfo = {};
  function judgeHtml(info) {
    if (!info) return '<span class="hint">Looking up its judge' + String.fromCharCode(8230) + '</span>';
    var label = function (j) { return j.provider + ' ' + j.model; };
    var auto = info.chosen ? null : info.judge;
    // A model set for it that isn't in the Models list (typed in) is still offered.
    var groups = info.options.map(function (o) {
      var listed = info.chosen && info.chosen.provider === o.provider && o.models.indexOf(info.chosen.model) === -1;
      return { provider: o.provider, models: listed ? o.models.concat([info.chosen.model]) : o.models };
    });
    var opts = '<option value="">' + (auto ? 'Automatic: ' + escapeHtml(label(auto)) : info.chosen ? 'Automatic' : 'Automatic (none available)') + '</option>' +
      groups.filter(function (o) { return o.models.length; }).map(function (o) {
        return '<optgroup label="' + escapeHtml(o.provider) + '">' + o.models.map(function (m) {
          var v = o.provider + '|' + m;
          return '<option value="' + escapeHtml(v) + '"' + (info.chosen && info.chosen.provider === o.provider && info.chosen.model === m ? ' selected' : '') + '>' + escapeHtml(o.provider + ' ' + m) + '</option>';
        }).join('') + '</optgroup>';
      }).join('');
    var own = info.workflowModel ? escapeHtml(info.workflowModel) : 'the agent' + RSQ + 's model';
    var j = info.judge;
    var why = !j ? 'No model can judge it yet: add a key for a provider under <a href="/config?section=models">Models</a>.'
      : j.why === 'other_provider' ? 'A model from another provider than the one the workflow runs on (' + own + '), as models favour their own writing.'
      : j.why === 'same_provider' ? 'Another model from the workflow' + RSQ + 's own provider (' + own + '), as no other provider has a key. A model from another provider judges more fairly: add a key under <a href="/config?section=models">Models</a>.'
      : (info.workflowModel && label(j) === info.workflowModel ? 'Set for this workflow. It' + RSQ + 's the model the workflow runs on, which may favour its own writing.'
        : info.workflowModel && info.workflowModel.indexOf(j.provider + ' ') === 0 ? 'Set for this workflow. It' + RSQ + 's from the workflow' + RSQ + 's own provider: one from another provider judges more fairly.'
        : 'Set for this workflow.');
    return '<label class="ev-judge-row"><span class="ev-judge-k">Judge</span><select class="ev-judge-select">' + opts + '</select></label><p class="hint ev-judge-why">' + why + '</p>';
  }
  function loadJudge(card, base) {
    var box = card.querySelector('.ev-judge');
    if (!box) return;
    fetchJsonRetryOnce(base + '/evals/judge').then(function (r) {
      if (!r.ok) { box.innerHTML = '<span class="hint">' + escapeHtml(r.body.error || 'Couldn' + RSQ + 't look up its judge.') + '</span>'; return; }
      judgeInfo[card.dataset.workflow] = r.body;
      var now = card.querySelector('.ev-judge');
      if (now) now.innerHTML = judgeHtml(r.body);
    });
  }

  function workflowEvaluationHtml(w) {
    var evals = w.evals || { cases: [], rounds: [] };
    var running = evals.running;
    var nCases = evals.cases.length;
    var RS = String.fromCharCode(8217), ELL = String.fromCharCode(8230);
    var plural = function (n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); };
    // A draft's round: the one of this draft as it
    // is now, an edit since makes it out of date. The published version's:
    // its latest on its own.
    var judged = evals.rounds;
    var draftTests = w.draft ? judged.filter(function (r) { return r.mode === 'compare'; }) : [];
    var draftRound = w.draft ? draftTests.filter(function (r) { return r.draft && r.draft.savedAt === w.draft.savedAt; })[0] : null;
    var pubRound = judged.filter(function (r) { return r.mode === 'instructions'; })[0];
    var round = draftRound || pubRound;
    var comparing = Boolean(draftRound);
    var byCase = function (r) { var m = {}; (r ? r.cases : []).forEach(function (c) { m[c.caseId] = c; }); return m; };
    var when = function (r) { return '<span class="ev-when">' + escapeHtml(new Date(r.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })) + '</span>'; };
    var vLabel = function (r) { return r && r.workflowVersion ? 'v' + r.workflowVersion : 'the published version'; };
    // A case's verdict, as a chip.
    var VERDICT = { better: ['better', 'Better'], same: ['', 'Same'], worse: ['worse', 'Worse'], mixed: ['miss', 'Mixed'] };
    var verdictChip = function (c) {
      if (!c || !c.judgment) return '<span class="ev-chip">Not evaluated</span>';
      if (c.judgment.judgeError) return '<span class="ev-chip">Couldn' + RS + 't judge</span>';
      var v = VERDICT[c.judgment.verdict] || ['', c.judgment.verdict];
      return '<span class="ev-chip ' + v[0] + '">' + v[1] + '</span>';
    };
    var meetsChip = function (c) {
      if (!c || !c.judgment) return '<span class="ev-chip">Not evaluated</span>';
      if (c.judgment.judgeError) return '<span class="ev-chip">Couldn' + RS + 't judge</span>';
      var n = c.judgment.misses.length;
      return n ? '<span class="ev-chip worse">Misses ' + n + '</span>' : '<span class="ev-chip better">Does all it asks</span>';
    };
    // A round's cases, counted by verdict (a draft's) or by whether they do
    // all their instructions ask (the published version's).
    var countOf = function (r) {
      var k = { better: 0, same: 0, worse: 0, mixed: 0, unjudged: 0, meets: 0, misses: 0 };
      evals.cases.forEach(function (c) {
        var x = byCase(r)[c.id];
        if (!x || !x.judgment || x.judgment.judgeError) { k.unjudged++; return; }
        if (r.mode === 'compare') k[x.judgment.verdict]++;
        else k[x.judgment.misses.length ? 'misses' : 'meets']++;
      });
      return k;
    };
    var countsText = function (k) {
      return [k.better ? k.better + ' better' : '', k.same ? k.same + ' the same' : '', k.worse ? k.worse + ' worse' : '', k.mixed ? k.mixed + ' mixed' : '', k.unjudged ? k.unjudged + ' not judged' : ''].filter(Boolean).join(DOT);
    };
    var resultOf = function (r) {
      var k = countOf(r);
      if (r.mode === 'compare') return '<span class="le-pill ' + (k.worse || k.mixed ? 'bad' : k.better ? 'good' : 'neutral') + '">' + countsText(k) + '</span> ' + when(r);
      return '<span class="le-pill ' + (k.misses || k.unjudged ? 'bad' : 'good') + '" title="Cases whose result does all its instructions ask">' + k.meets + ' of ' + nCases + ' do all it asks</span> ' + when(r);
    };
    var details = function (r) {
      return r ? '<details class="wf-eval-details"><summary>Details</summary>Ran with ' + escapeHtml(r.model) + DOT + 'judged by ' + escapeHtml(r.judge) + DOT + escapeHtml(new Date(r.at).toLocaleString()) +
        (r.fromDraft ? DOT + 'from its eval as a draft, published as it was evaluated' : '') + '</details>' : '';
    };
    var runBtn = function (forDraft, label, primary) {
      var mine = running && Boolean(running.draft) === forDraft;
      var why = !nCases ? 'Add a eval case first' : '';
      return '<button type="button" class="' + (primary ? 'primary ' : 'plain ') + 'wf-evals-run"' + (forDraft ? ' data-draft="1"' : '') + (why || running ? ' disabled' : '') + (why ? ' title="' + why + '"' : '') + '>' +
        (mine ? 'Evaluating' + ELL : label) + '</button>';
    };
    // The buttons: the published version alone, or, with a draft, the
    // draft against it.
    var evaluate = !w.draft
      ? '<div class="ev-step ev-run"><div class="ev-run-row"><span class="ev-run-v">' + (pubRound ? resultOf(pubRound) : '<span class="ev-none">Not run yet</span>') + '</span>' + runBtn(false, 'Run evals', true) + '</div>' +
          '<p class="hint">Runs every eval case with the published version<span class="ev-pub-v"></span> and checks each result against its instructions. Nothing is sent, refunded or submitted.</p>' + details(pubRound) + '</div>'
      : '<div class="ev-step ev-run">' +
          '<div class="ev-vs">' +
            '<div class="ev-vs-row is-draft"><span class="ev-vs-k"><span class="le-pill warn">Draft</span></span><span class="ev-vs-v">' + (draftRound ? resultOf(draftRound) : '<span class="ev-none">' + (draftTests.length ? 'Changed since last eval' : 'Not evaluated yet') + '</span>') + '</span>' + runBtn(true, 'Evaluate draft', true) + '</div>' +
          '</div>' +
          '<p class="hint">Runs every eval case with the draft and compares each result with the published version' + RS + 's. Nothing is sent, refunded or submitted.</p>' + details(draftRound) + '</div>';
    // While it runs: its steps, each case run (and the published version
    // too, when it has no result to reuse), then judged. A step shows once
    // it starts: a turning circle, then a check and how it came out.
    var progress = '';
    if (running) {
      var progStep = function (state, title, text) {
        var dot = state === 'done' ? String.fromCharCode(10003) : state === 'failed' ? '!' : '';
        return '<li class="ev-prog is-' + state + '"><span class="ev-prog-dot">' + dot + '</span><span class="ev-prog-title">' + title + '</span>' + (text ? '<span class="ev-prog-text">' + text + '</span>' : '') + '</li>';
      };
      var steps = (running.finished || []).map(function (f, i) {
        if (f.error) return progStep('failed', 'Case ' + (i + 1), 'Its run failed: see it when this finishes.');
        var chip = f.judgeError ? '<span class="ev-chip">Couldn' + RS + 't judge</span>'
          : running.draft ? '<span class="ev-chip ' + (VERDICT[f.verdict] || [''])[0] + '">' + (VERDICT[f.verdict] || ['', f.verdict])[1] + '</span>'
          : f.misses ? '<span class="ev-chip worse">Misses ' + f.misses + '</span>' : '<span class="ev-chip better">Does all it asks</span>';
        return progStep('done', 'Case ' + (i + 1) + ' ' + chip, '');
      });
      if (running.done < running.total) {
        var cur = running.current != null ? running.current : running.done;
        var doing = running.stage === 'run-published' ? 'Running it with the published version, to compare'
          : running.stage === 'judge' ? (running.draft ? 'Comparing the draft' + RS + 's result with the published one' + RS + 's' : 'Checking the result against its instructions')
          : 'Running it with ' + (running.draft ? 'the draft' : 'the published version') + ', its tool calls answered from the recorded run';
        steps.push(progStep('now', 'Case ' + (cur + 1), doing + ELL));
      }
      progress = '<h5 class="ev-sub">Evaluating ' + (running.draft ? 'the draft' : 'the published version') + '</h5><ol class="ev-progress">' + steps.join('') + '</ol>';
    }
    // Each tool once, with how many of its calls the test answered instead.
    var standInsHtml = function (label, last) {
      var groups = [];
      ((last && last.standIns) || []).forEach(function (x) {
        var g = groups.filter(function (y) { return y.tool === x.tool; })[0];
        if (!g) groups.push(g = { tool: x.tool, n: 0, replayed: 0, inputs: [] });
        g.n++; if (x.replayed) g.replayed++; g.inputs.push(JSON.stringify(x.input));
      });
      return groups.length ? '<p class="hint ev-standins">' + label + 'tool calls answered by the eval, not really made: ' + groups.map(function (g) {
        return '<code title="' + escapeHtml(g.inputs.join(String.fromCharCode(10))) + '">' + escapeHtml(g.tool) + '</code>' + (g.n > 1 ? ' ' + String.fromCharCode(215) + g.n : '') +
          ' (' + (g.replayed === g.n ? 'with the recorded reply' : g.replayed ? g.replayed + ' with the recorded reply' : 'no recorded reply') + ')';
      }).join(', ') + '</p>' : '';
    };
    var resultBlock = function (label, last) {
      if (last && last.error) return '<div class="ev-result"><div class="workflow-run-entry-label">' + label + '</div><p class="error" style="margin:0">The run failed: ' + escapeHtml(last.error) + '</p></div>';
      return last && last.result ? '<div class="ev-result"><div class="workflow-run-entry-label">' + label + (last.tools && last.tools.length ? ' <span class="hint">(called ' + escapeHtml(last.tools.join(', ')) + ')</span>' : '') + '</div><div class="workflow-steps-text">' + escapeHtml(last.result) + '</div></div>' : '';
    };
    var listBlock = function (cls, title, items) {
      return items && items.length ? '<div class="ev-points ' + cls + '"><span class="ev-points-k">' + title + '</span><ul>' + items.map(function (x) { return '<li>' + escapeHtml(x) + '</li>'; }).join('') + '</ul></div>' : '';
    };
    var missesBlock = function (title, misses) {
      return misses && misses.length ? '<div class="ev-points is-miss"><span class="ev-points-k">' + title + '</span><ul>' + misses.map(function (m) { return '<li><strong>' + escapeHtml(m.rule) + '</strong>' + (m.why ? ': ' + escapeHtml(m.why) : '') + '</li>'; }).join('') + '</ul></div>' : '';
    };
    // Did the change work: the first thing a case says (CaseJudgment.change).
    var CHANGE = { worked: ['good', 'The change worked'], partly: ['warn', 'The change partly worked'], didnt: ['bad', 'The change didn' + String.fromCharCode(8217) + 't work'], untested: ['neutral', 'This case doesn' + String.fromCharCode(8217) + 't evaluate the change'] };
    var changeBlock = function (c) {
      if (!c || !CHANGE[c.result]) return '';
      return '<p class="ev-change"><span class="le-pill ' + CHANGE[c.result][0] + '">' + CHANGE[c.result][1] + '</span>' + (c.why ? ' ' + escapeHtml(c.why) : '') + '</p>';
    };
    // Folded: what varies run to run, and each side's misses.
    var foldBlock = function (label, html) { return html ? '<details class="ev-fold"><summary>' + label + '</summary>' + html + '</details>' : ''; };
    var pubName = escapeHtml('Published ' + vLabel(round).replace('the published version', '').trim()).trim() || 'Published';
    var latest = byCase(round);
    var cases = evals.cases.map(function (c, i) {
      var values = Object.keys(c.params || {}).map(function (k) { var v = String(c.params[k]); return escapeHtml(k) + ': ' + escapeHtml(v.length > 60 ? v.slice(0, 60) + ELL : v); }).join(DOT);
      var title = '<span class="ev-case-title"><strong>Case ' + (i + 1) + '</strong><span class="hint">' + (values || 'no inputs') + '</span></span>';
      var x = latest[c.id];
      if (!x) return '<li class="wf-case ev-case" data-case="' + escapeHtml(c.id) + '"><div class="ev-case-sum">' + title + '<span class="ev-none">Not evaluated yet</span></div></li>';
      var j = x.judgment || { summary: '', misses: [] };
      var bad = comparing ? j.verdict === 'worse' || j.verdict === 'mixed' : j.misses.length > 0;
      var body = (j.summary ? '<p class="ev-case-summary">' + escapeHtml(j.summary) + '</p>' : '') +
        (comparing
          ? changeBlock(j.change) +
            listBlock('is-worse', j.change ? 'Got worse on rules both versions share' : 'Worse', j.worse) + listBlock('is-better', j.change ? 'Got better on rules both versions share' : 'Better', j.better) +
            // A shared rule broken because of what this run chose: worth fixing, not the change's fault.
            listBlock('is-chance', 'Broke a shared rule this run (not counted against the draft: it came with the topic or example this run chose, and the published version could do the same)', j.chanceBreaks) +
            foldBlock('Other differences (' + (j.variation || []).length + ', vary from run to run: not counted)', listBlock('is-vary', '', j.variation)) +
            foldBlock('Rules each misses (draft: ' + (j.misses || []).length + DOT + pubName + ': ' + (j.publishedMisses || []).length + ')', missesBlock('The draft misses from its instructions', j.misses) + missesBlock(pubName + ' misses from its instructions', j.publishedMisses)) +
            standInsHtml(pubName + ': ', x.published) + standInsHtml('Draft: ', x)
          : missesBlock('Misses from its instructions', j.misses) + standInsHtml('', x)) +
        '<details class="ev-outputs"><summary>' + (comparing ? 'See what each one wrote' : 'See what it wrote') + '</summary><div class="ev-sides' + (comparing ? '' : ' is-one') + '">' +
          (comparing ? '<div class="ev-side">' + (resultBlock(pubName, x.published) || '<span class="ev-none">No result</span>') + '</div>' : '') +
          '<div class="ev-side' + (comparing ? ' is-draft' : '') + '">' + (resultBlock(comparing ? 'Draft' : 'Result', x) || '<span class="ev-none">No result</span>') + '</div></div></details>';
      return '<li class="wf-case ev-case' + (bad ? ' is-bad' : '') + '" id="ev-case-' + escapeHtml(c.id) + '" data-case="' + escapeHtml(c.id) + '"><details data-keep="case-' + escapeHtml(c.id) + '"' + (bad && i < 3 ? ' open' : '') + '>' +
        '<summary class="ev-case-sum">' + title + '<span class="ev-case-scores">' + (comparing ? verdictChip(x) : meetsChip(x)) + '</span></summary>' +
        '<div class="ev-case-body">' + body + '</div></details></li>';
    }).join('');
    // The answer first: is the draft better, and what next.
    var verdict = '';
    if (round && !running) {
      var k = countOf(round), head, tone, next, action = '';
      if (comparing) {
        var against = 'published ' + vLabel(round).replace('the published version', '').trim();
        var cs = function (n) { return plural(n, 'case'); };
        var stillMiss = evals.cases.filter(function (c) { var y = latest[c.id]; return y && y.judgment && y.judgment.misses.length; }).length;
        if (k.worse + k.mixed && k.better) { tone = 'mixed'; head = 'The draft does better on ' + cs(k.better) + ' and worse on ' + cs(k.worse + k.mixed); }
        else if (k.worse + k.mixed) { tone = 'worse'; head = 'The draft does worse than ' + against + ' on ' + cs(k.worse + k.mixed); }
        else if (k.better) { tone = 'better'; head = 'The draft does better than ' + against + ' on ' + cs(k.better); }
        else if (k.same) { tone = ''; head = 'No difference from ' + against; }
        else { tone = ''; head = 'The cases couldn' + RS + 't be judged'; }
        next = tone === 'worse' || tone === 'mixed' ? 'Open the cases marked Worse or Mixed below to see what got worse. Improve the draft from these results, or edit it yourself, then evaluate it again.'
          : tone === 'better' ? 'Ready to publish in step 3.' : tone === '' && k.same ? 'It makes no difference on these cases: add a eval case the change is meant for to see it.' : 'Evaluate the draft again.';
        if (stillMiss) next += ' The draft still misses part of its instructions on ' + cs(stillMiss) + '.';
        // What got worse, is missed, broke by chance, or only partly worked can be fixed from these results.
        var stillOther = evals.cases.filter(function (c) { var y = latest[c.id]; var j = y && y.judgment; return j && ((j.chanceBreaks && j.chanceBreaks.length) || (j.change && (j.change.result === 'didnt' || j.change.result === 'partly'))); }).length;
        var fixable = k.worse + k.mixed + stillMiss + stillOther > 0;
        action = '<div class="ev-verdict-actions">' + (fixable ? '<button type="button" class="primary ev-improve">Improve the draft from these results</button>' : '') +
          (tone === 'better' || (tone === '' && k.same) ? '<button type="button" class="' + (fixable ? 'plain' : 'primary') + ' ev-go-publish">Continue to publish &rarr;</button>' : tone ? '<button type="button" class="plain ev-go-edit">Edit draft</button>' : '') + '</div>';
      } else {
        var label = vLabel(round).replace('the published version', 'The published version');
        tone = k.misses || k.unjudged ? 'worse' : 'better';
        head = k.misses ? label + ' misses part of its instructions on ' + k.misses + ' of ' + plural(nCases, 'case') : k.unjudged ? 'Some cases couldn' + RS + 't be judged' : label + ' does all its instructions ask on every case';
        next = k.misses ? 'Open the cases below to see what it missed and why.' : k.unjudged ? 'Evaluate it again.' : 'Nothing to fix on these cases.';
      }
      var icon = tone === 'better' ? String.fromCharCode(10003) : tone === 'worse' ? String.fromCharCode(10007) : tone === 'mixed' ? String.fromCharCode(177) : '=';
      verdict = '<div class="ev-verdict ' + tone + '"><span class="ev-verdict-icon" aria-hidden="true">' + icon + '</span>' +
        '<div class="ev-verdict-main"><p class="ev-verdict-head">' + escapeHtml(head) + '</p><p class="ev-verdict-next">' + escapeHtml(next) + '</p></div>' +
        (comparing ? '<div class="ev-stats ev-counts">' + ['better', 'same', 'worse', 'mixed'].filter(function (v) { return k[v]; }).map(function (v) { return '<span class="ev-chip ' + VERDICT[v][0] + '">' + k[v] + ' ' + VERDICT[v][1].toLowerCase() + '</span>'; }).join('') + '</div>' : '') +
        // Its next steps, in a row under what it found.
        action + '</div>';
    }
    var shown = round ? '<span class="hint ev-shown">' + (comparing ? 'The draft against published ' + escapeHtml(vLabel(round).replace('the published version', '')) : 'Results from ' + escapeHtml(vLabel(round)) + (round.fromDraft ? ', evaluated as a draft' : '')) + DOT + escapeHtml(new Date(round.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })) + '</span>' : '';
    // A step of the page: its number, what to do, and where it stands.
    var stepSection = function (n, title, status, hint, body, cls) {
      return '<section class="wf-section ev-sec' + (cls ? ' ' + cls : '') + '" id="ev-step-' + n + '"><div class="ev-sec-head"><span class="ev-step-n">' + n + '</span><h4 class="wf-sub">' + title + '</h4><span class="ev-sec-status">' + status + '</span></div>' +
        (hint ? '<p class="hint ev-sec-hint">' + hint + '</p>' : '') + body + '</section>';
    };
    // Step 1 lists the cases: each its inputs and the run it came from,
    // opening to that run's result and the tool replies a test replays.
    var known = caseDetails[w.id] || {};
    var picked = evals.cases.map(function (c, i) {
      var values = Object.keys(c.params || {}).map(function (k) { var v = String(c.params[k]); return escapeHtml(k) + ': ' + escapeHtml(v.length > 60 ? v.slice(0, 60) + ELL : v); }).join(DOT);
      return '<li class="ev-pick" data-case="' + escapeHtml(c.id) + '"><details class="ev-pick-d" data-keep="pick-' + escapeHtml(c.id) + '"><summary><span class="ev-pick-head"><strong>Case ' + (i + 1) + '</strong>' + (c.auto ? '<span class="ev-chip" title="Self-Improve added it from the runs behind a suggestion. Once it keeps passing, it can make room for newer ones when the workflow has 30 cases; cases you save never do.">Added by Self-Improve</span>' : '') + '<span class="hint">' + (values || 'no inputs') + '</span></span>' +
        '<span class="ev-pick-from">' + casePickFrom(c, known[c.id], known.loaded) + '</span></summary>' +
        '<div class="ev-pick-body">' + casePickBody(w, c, known[c.id], known.loaded) + '</div></details>' +
        '<button type="button" class="wf-link wf-case-remove">Remove</button></li>';
    }).join('');
    // Eval cases on top, then Run evals + results, with advanced options folded.
    return '<div class="ev-layout"><div class="ev-col ev-col-cases">' + stepSection(1, 'Eval cases', nCases ? plural(nCases, 'eval case') : '<span class="ev-none">None yet</span>',
        'Real past runs every change is evaluated against, replaying the recorded tool replies safely.',
        (picked ? '<ul class="ev-picks">' + picked + '</ul>' : '<p class="hint" style="margin:0">None yet. Pick a past run below to start evaluating changes.</p>') +
        (workflowPageId ? '<details class="ev-fold" data-keep="sug-runs"' + (nCases ? '' : ' open') + '><summary>' + (nCases ? 'Add more eval cases from recent runs' : 'Suggested from recent runs') + '</summary><div class="wf-candidates" style="margin-top:8px"><p class="hint" style="margin:0">Looking through its runs' + ELL + '</p></div></details>' : '')) +
      '</div><div class="ev-col ev-col-run">' + stepSection(2, w.draft ? 'Run draft evals' : 'Run evals', !w.draft ? (pubRound ? resultOf(pubRound) : '<span class="ev-none">Not run yet</span>') : draftRound ? resultOf(draftRound) : '<span class="ev-none">Draft not evaluated yet</span>', '',
        evaluate + progress + (running ? '' : (verdict ? '<div class="ev-compare">' + verdict + (comparing ? '<div class="ev-improve-panel wf-fb-sugg" hidden></div>' : '') + '</div>' : '') +
        (round ? '<div class="wf-sub-row ev-results-head"><h5 class="ev-sub">Each case</h5>' + shown + '</div><ul class="wf-cases ev-cases">' + cases + '</ul>' : '') +
        '<details class="ev-fold" data-keep="ev-judge" style="margin-top:12px"><summary>Judge model</summary><div class="ev-judge" style="margin-top:8px">' + judgeHtml(judgeInfo[w.id]) + '</div></details>' +
        (running ? '' : '<details class="ev-fold" data-keep="ev-try"><summary>Compare with another model <span class="hint">does a different model do this better, or for less?</span></summary><div class="ev-try" style="margin-top:8px">' + modelTryHtml(modelTryInfo[w.id]) + '</div></details>')), 'ev-sec-run') + '</div></div>';
  }

  // Trying another model (GET .../evals/models): the models it could run
  // on, new ones first, each with how it did when tried; Try it puts the
  // chosen one in the draft and evaluates the draft. Kept so a refresh
  // shows it at once.
  var modelTryInfo = {};
  function modelTryHtml(info) {
    if (!info) return '<p class="hint" style="margin:0">Looking up its models' + String.fromCharCode(8230) + '</p>';
    if (!info.options.length) return '<p class="hint" style="margin:0">No other model has a key yet: add one under <a href="/config?section=models">Models</a> to compare it here.</p>';
    var day = function (at) { return new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
    var tried = function (t) {
      return 'tried ' + day(t.at) + ': ' + [t.better ? t.better + ' better' : '', t.same ? t.same + ' same' : '', t.worse ? t.worse + ' worse' : '', t.mixed ? t.mixed + ' mixed' : ''].filter(Boolean).join(', ');
    };
    var fresh = info.options.filter(function (o) { return o.new && !o.tried; });
    var opts = info.options.map(function (o, i) {
      var note = [o.new ? 'new' : '', o.tried ? tried(o.tried) : ''].filter(Boolean).join(DOT);
      return '<option value="' + i + '">' + escapeHtml(o.provider + ' ' + o.model) + (note ? escapeHtml(DOT + note) : '') + '</option>';
    }).join('');
    var why = !info.cases ? 'Add a eval case first: the models are compared on your eval cases.'
      : info.otherChanges.length ? 'The draft also changes its ' + escapeHtml(info.otherChanges.join(', ')) + ': publish or discard that first, so the eval shows what the model alone does.'
      : '';
    return (fresh.length ? '<p class="ev-try-new"><span class="le-pill good">New</span> ' + fresh.map(function (o) { return '<b>' + escapeHtml(o.provider + ' ' + o.model) + '</b>'; }).join(', ') + (fresh.length === 1 ? ' was' : ' were') + ' added: see how this workflow does on ' + (fresh.length === 1 ? 'it' : 'them') + '.</p>' : '') +
      '<div class="ev-try-row"><select class="ev-try-select" aria-label="Model to try">' + opts + '</select><button type="button" class="plain ev-try-go"' + (why ? ' disabled' : '') + '>Compare</button></div>' +
      '<p class="hint ev-try-why">' + (why || 'Runs your eval cases with the model you pick and with today' + RSQ + 's (' + escapeHtml(info.current || 'the agent' + RSQ + 's model') + '), and shows which did better, case by case. The model you pick goes into the draft; runs keep using today' + RSQ + 's until you publish it.') + '</p>';
  }
  function loadModelTry(card, base) {
    if (!card.querySelector('.ev-try')) return;
    fetchJsonRetryOnce(base + '/evals/models').then(function (r) {
      var box = card.querySelector('.ev-try');
      if (!box) return;
      if (!r.ok) { box.innerHTML = '<p class="hint" style="margin:0">' + escapeHtml(r.body.error || 'Couldn' + RSQ + 't look up its models.') + '</p>'; return; }
      modelTryInfo[card.dataset.workflow] = r.body;
      box.innerHTML = modelTryHtml(r.body);
    });
  }

  // Worth testing: runs from the last 30 days that would make good eval
  // cases, each with why (a person denied or changed what it did, a bad
  // result, a question it asked, a failure, or a typical good run).
  var WHY = { denied: ['bad', 'Denied'], changed: ['ask', 'Changed'], bad: ['bad', 'Bad result'], asked: ['ask', 'Asked'], failed: ['bad', 'Failed'], typical: ['good', 'Typical'] };
  function loadCandidates(name, card, base) {
    var box = card.querySelector('.wf-candidates');
    if (!box) return;
    fetch(base + '/evals/candidates', { headers: { accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : r.json().then(function (b) { throw new Error(b.error || 'HTTP ' + r.status); }); })
      .then(function (data) {
        var list = data.candidates || [];
        if (!list.length) { box.innerHTML = '<p class="hint" style="margin:0">Nothing new to suggest from the last 30 days.</p>'; return; }
        box.innerHTML = '<p class="hint" style="margin:0 0 8px">From the last 30 days, best first: runs a person denied or changed, bad results, questions it asked, and a typical good run.</p><ul class="wf-cand-list">' + list.map(function (c) {
          var why = WHY[c.why] || ['', c.why];
          // Which run: when, how it started, the version it ran, its inputs,
          // and its result's first line; the run's name opens its trace.
          var when = new Date(c.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
          var href = workflowPageHref(name, card.dataset.workflow, 'activity') + '&run=' + encodeURIComponent(c.runId);
          var meta = [c.source ? RUN_SOURCES[c.source] || c.source : '', c.version ? 'v' + c.version : '', c.inputs || ''].filter(Boolean).map(escapeHtml).join(DOT);
          return '<li><span class="le-pill ' + why[0] + '">' + why[1] + '</span>' +
            '<span class="wf-cand-text"><span class="wf-cand-head"><a class="wf-cand-trace wf-cand-run" href="' + href + '" data-run="' + escapeHtml(c.runId) + '">Run of ' + escapeHtml(when) + '</a>' + (meta ? '<span class="hint">' + meta + '</span>' : '') + '</span>' +
              '<span class="wf-cand-detail">' + escapeHtml(c.detail) + '</span>' +
              (c.preview ? '<span class="wf-cand-preview">' + String.fromCharCode(8220) + escapeHtml(c.preview) + String.fromCharCode(8221) + '</span>' : '') + '</span>' +
            '<a class="wf-link wf-cand-trace" href="' + workflowPageHref(name, card.dataset.workflow, 'activity') + '&run=' + encodeURIComponent(c.runId) + '" data-run="' + escapeHtml(c.runId) + '">Open trace</a>' +
            '<button type="button" class="wf-link wf-save-case" data-run="' + escapeHtml(c.runId) + '">Add as eval case</button></li>';
        }).join('') + '</ul>';
      })
      .catch(function (err) { box.innerHTML = '<p class="error">Could not look through its runs: ' + escapeHtml(err.message) + '</p>'; });
    // Open trace: the run, over this tab; closing it comes back here.
    box.addEventListener('click', function (ev) {
      var a = ev.target.closest('.wf-cand-trace');
      if (!a || !card.querySelector('.wf-trace') || ev.metaKey || ev.ctrlKey) return;
      ev.preventDefault();
      openRunTrace(name, card, a.getAttribute('data-run'));
    });
  }

  // A run's evidence line: its feedback, and saving it as an eval case.
  function runEvidenceHtml(w, r) {
    var parts = [];
    if (r.feedback) {
      var fb = r.feedback;
      parts.push('<span class="hint">Feedback: ' + [fb.verdict ? escapeHtml(fb.verdict) : '', fb.edit ? (fb.edit === 'none' ? 'used unedited' : escapeHtml(fb.edit) + ' edits') : '', fb.note ? escapeHtml(fb.note) : ''].filter(Boolean).join(DOT) + '</span>');
    }
    if ((r.decisions || []).length) parts.push('<span class="hint">' + r.decisions.map(function (d) { return escapeHtml(d.tool) + (d.approved ? ' approved' : ' refused'); }).join(DOT) + '</span>');
    var saved = ((w.evals && w.evals.cases) || []).some(function (c) { return c.fromRun === r.run_id; });
    if (saved) parts.push('<span class="hint">Saved as eval case</span>');
    return parts.length ? '<div class="wf-run-evidence">' + parts.join('') + '</div>' : '';
  }

  function renderWorkflowsHtml(name, workflows) {
    if (workflowPageId) {
      var page = workflows.filter(function (x) { return x.id === workflowPageId; });
      if (!page.length) return '<div class="wf-empty-state"><strong>No workflow ' + escapeHtml(workflowPageId) + ' on this agent</strong><p>It may have been removed.</p><a class="wf-new-btn" href="/agents/config?agent=' + encodeURIComponent(name) + '&tab=workflows">See its workflows</a></div>';
      workflows = page;
    }
    if (!workflows.length) {
      return '<div class="wf-empty-state"><strong>No workflows yet</strong><p>Say what this agent should do in a sentence or two, or start from an example, and it' + String.fromCharCode(8217) + 's planned and set up for you.</p><a class="wf-new-btn" data-new-workflow="' + escapeHtml(name) + '" href="/workflows?new=1&agent=' + encodeURIComponent(name) + '">Build a workflow</a></div>';
    }
    // Those that need someone first: waiting for a decision, then failed.
    var rank = function (w) { return workflowNeedsDecision(w) ? 0 : (workflowLastRun(w) || {}).status === 'error' ? 1 : 2; };
    var sorted = workflows.map(function (w, i) { return { w: w, i: i }; }).sort(function (a, b) { return rank(a.w) - rank(b.w) || a.i - b.i; }).map(function (x) { return x.w; });
    return '<div class="wf-list-box' + (workflowPageId ? ' wf-page-box' : ' le-tile-list') + '">' + sorted.map(function (w) {
      var paramNames = Object.keys(w.parameters || {});
      var params = paramNames.map(function (p) {
        var spec = w.parameters[p];
        // One line to start, growing as an email or a thread is pasted in
        // (wireWorkflowCard sizes it).
        return '<label class="workflow-param"><span class="workflow-param-k">' + escapeHtml(p) + (spec.required ? '' : ' <span class="hint">optional</span>') + '</span>' +
          inputControlHtml(p, spec, spec.required) + '</label>';
      }).join('');
      // Recent runs, one line each, opening the case (where everything
      // about it is).
      var runs = (w.recentRuns || []).map(function (r) {
        var pill = r.status === 'done' ? '<span class="le-pill good">Done</span>'
          : r.status === 'error' ? '<span class="le-pill bad">Failed</span>'
          : r.status === 'awaiting_approval' ? '<span class="le-pill ask">Waiting</span>'
          : '<span class="le-pill accent">Running</span>';
        var values = r.params ? Object.keys(r.params).map(function (k) { return k + ': ' + r.params[k]; }).join(DOT) : '';
        var outcome = r.status === 'error' ? (r.error || '') : (r.result || '');
        var line = (values ? values + DOT : '') + outcome;
        return '<li class="wf-run-line">' + pill +
          '<a class="wf-run-link" href="' + inboxHref(r.run_id) + '"><span class="wf-run-when">' + escapeHtml(new Date(r.started_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })) + '</span>' +
          '<span class="wf-run-text">' + escapeHtml(line.length > 160 ? line.slice(0, 160) + String.fromCharCode(8230) : line) + '</span></a>' +
          (r.versions && (r.versions.workflow || r.versions.brief) ? '<span class="hint">v' + (r.versions.workflow || r.versions.brief) + '</span>' : '') +
          runEvidenceHtml(w, r) + '</li>';
      }).join('');
      var last = workflowLastRun(w);
      // What it is first; a link to one of its runs opens on Activity.
      var tab = wfTab(workflowTabs[w.id] || (workflowPageId && pageParams.get('run') ? 'runs' : 'overview'));
      var open = openWorkflowId === w.id;
      var panel = function (key, html) { return '<div class="wf-panel" data-panel="' + key + '"' + (tab === key ? '' : ' hidden') + '>' + html + '</div>'; };
      var tabBtn = function (key, label) { return '<button type="button" role="tab" class="wf-tab" data-tab="' + key + '" aria-selected="' + (tab === key) + '">' + label + '</button>'; };
      if (workflowPageId) {
        var agentLabel = currentCfg && currentCfg.displayName ? currentCfg.displayName : name;
        document.title = w.title + ' ' + String.fromCharCode(183) + ' ' + agentLabel;
        var crumbWorkflow = document.querySelector('[data-le-head-workflow]');
        if (crumbWorkflow) crumbWorkflow.textContent = w.title;
        return '<article class="workflow-card wf-page is-open' + (tab === 'overview' ? ' on-overview' : '') + '" data-workflow="' + escapeHtml(w.id) + '">' +
          // Laid out like the agent's Overview: a card with its name (Edit
          // beside it), what it does, its id and instructions; then a bar
          // with how it starts, its last run and version, and Run now.
          '<header class="wf-page-head wf-page-ovstyle le-tiles">' +
            '<div class="ov-hero"><div class="ov-hero-text"><div class="ov-hero-title"><h2 class="le-display">' + escapeHtml(w.title) + '</h2>' +
              '<button type="button" class="edit-btn workflow-edit">Edit</button></div>' +
              (w.description && w.description !== w.title ? '<p class="ov-hero-sub">' + escapeHtml(w.description) + '</p>' : '') +
              '<p class="wf-page-id">Workflow ID <code>' + escapeHtml(w.id) + '</code></p>' +
              (w.instructions ? '<div class="wf-page-instr"><p>' + escapeHtml(w.instructions) + '</p><button type="button" class="wf-link" data-goto-tab="overview">Read its instructions</button></div>' : '') +
            '</div>' + ((document.getElementById('wfMascot') || {}).innerHTML || '') + '</div>' +
            '<div class="ov-bar"><div class="ov-bar-stats">' +
              '<span class="ov-pill"><span class="wf-page-meta-k">Starts</span>&nbsp;<span class="wf-page-starts">' + workflowStartsSummary(w) + '</span></span>' +
              '<span class="ov-pill"><span class="wf-page-last">' + workflowLastRunHtml(last) + '</span></span>' +
              // Filled by loadWorkflowVersions.
              '<span class="ov-pill wf-page-version-item" title="See past versions or go back to an earlier one" hidden><span class="wf-page-meta-k">Live</span>&nbsp;<span class="wf-page-version"></span></span>' +
              '<button type="button" class="ov-pill strong wf-page-auto" data-goto-tab="draft" title="Improvements that pass their checks are published on their own. Change it in Draft &amp; Eval."' + (nudgeChannels(w).autoPublish ? '' : ' hidden') + '>Auto-publish</button>' +
              (w.jobs && w.jobs.length ? '<span class="ov-pill"><span class="wf-page-meta-k">For goal</span>&nbsp;<span>' + w.jobs.map(function (j) { return '<a href="/goals?goal=' + encodeURIComponent(j.id) + '">' + escapeHtml(j.title) + '</a>'; }).join(', ') + '</span></span>' : '') +
            '</div><div class="ov-bar-actions"><button type="button" class="le-btn-dark wf-bar-run">Run now</button></div></div>' +
          '</header>' +
          workflowDraftBannerHtml(w) +
          workflowTodosHtml(w, name) +
          '<div class="wf-row-body wf-page-body">' +
            '<div class="wf-tabs" role="tablist">' + tabBtn('overview', 'Overview') + tabBtn('tools', 'Tools') + tabBtn('triggers', 'Triggers') + tabBtn('delivery', 'Delivery') + tabBtn('runs', 'Runs') + tabBtn('draft', 'Draft &amp; Eval' + (w.draft ? ' <span class="wf-tab-dot" title="A draft is open"></span>' : '')) + tabBtn('history', 'Versions') + '</div>' +
            // Deleting it is on Overview only, at its end, not under every tab.
            panel('overview', workflowOverviewTabHtml(w, name, params) +
              '<div class="wf-row-foot wf-delete-foot"><span></span><button type="button" class="wf-remove workflow-forget" title="Its schedules and webhooks go; its instructions stay as a skill for Chat">Delete workflow</button></div>') +
            panel('tools', workflowToolsTabHtml(w)) +
            panel('triggers', workflowTriggersTabHtml(w, name, params)) +
            panel('delivery', workflowDeliveryTabHtml(w, name)) +
            panel('runs', workflowActivityHtml(w, runs, name) + workflowFeedbackHtml()) +
            panel('draft', workflowDraftTestHtml(w)) +
            panel('history', workflowVersionsHtml()) +
            '<div class="hint workflow-result"></div>' +
          '</div>' +
        '</article>';
      }
      return '<article class="workflow-card wf-row' + (open ? ' is-open' : '') + '" data-workflow="' + escapeHtml(w.id) + '">' +
        '<div class="wf-row-head" role="button" tabindex="0" aria-expanded="' + open + '">' +
          // The workflow icon the Workflows page uses; green when a
          // schedule or webhook starts it.
          '<span class="wf-row-icon' + (w.webhooks || (w.schedules || []).some(function (x) { return x.status !== 'paused' && x.status !== 'cancelled' && x.status !== 'done'; }) ? ' live' : '') + '" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/><path d="M7 11v3a3 3 0 0 0 3 3h3"/></svg></span>' +
          // Its name is a real link: open in a new tab, copy, Cmd-click.
          '<div class="wf-row-main"><strong><a class="wf-row-link" href="' + workflowPageHref(name, w.id) + '">' + escapeHtml(w.title) + '</a></strong>' +
            // The job(s) it does, linking back to each job's page.
            (w.jobs && w.jobs.length ? '<span class="wf-row-job">For goal: ' + w.jobs.map(function (j) { return '<a href="/goals?goal=' + encodeURIComponent(j.id) + '">' + escapeHtml(j.title) + '</a>'; }).join(', ') + '</span>' : '') + '</div>' +
          '<span class="wf-row-chips">' + workflowStartChipsHtml(w) + workflowLastRunChipHtml(w, last) + '</span>' +
          '<span class="wf-row-actions"><button type="button" class="workflow-edit">Edit</button></span>' +
        '</div>' +
        // The rest is on the workflow's own page, which the row opens.
        '</article>';
    }).join('') + '</div>';
  }

  var workflowsRefreshTimer = null;
  // Set by a workflow's "Add a schedule", for the Schedules tab's form.
  var pendingScheduleWorkflow = null;
  // Set by a schedule's Edit on a workflow's Triggers: the schedule to open in Edit schedule.
  var pendingScheduleEdit = null;
  // Create schedule was opened from a workflow's Triggers: its card refreshes after.
  var scheduleFromWorkflow = false;
  // Set by a workflow's Edit on the Skills list: the workflow to open in
  // its editor once the Workflows tab has drawn it.
  var pendingWorkflowEdit = null;

  function openPendingWorkflowEdit() {
    if (!pendingWorkflowEdit) return;
    var card = detail.querySelector('.workflow-card[data-workflow="' + CSS.escape(pendingWorkflowEdit) + '"]');
    if (!card) return;
    pendingWorkflowEdit = null;
    openWorkflowEditor(currentName, card);
    card.scrollIntoView({ block: 'start' });
  }

  // Set by a schedule on a workflow card (or a #schedule-<id> link): the
  // Schedules tab's row to show.
  var pendingScheduleFocus = /^#schedule-/.test(location.hash) ? location.hash.slice('#schedule-'.length) : null;

  // Scrolls to that row and marks it for a moment, once the tab has drawn
  // it (it may still be loading).
  function focusScheduleRow(tries) {
    if (!pendingScheduleFocus) return;
    var row = detail.querySelector('#schedule-' + CSS.escape(pendingScheduleFocus));
    if (!row) {
      if ((tries || 0) < 40) setTimeout(function () { focusScheduleRow((tries || 0) + 1); }, 150);
      return;
    }
    pendingScheduleFocus = null;
    row.scrollIntoView({ block: 'center' });
    row.classList.add('schedule-focus');
    setTimeout(function () { row.classList.remove('schedule-focus'); }, 2500);
  }
  var workflowsById = {};
  // Set while a workflow's editor is open, so the running-run refresh
  // doesn't redraw the card under someone typing.
  var workflowEditing = false;
  // Whether redrawing the cards now would lose something: a dialog open,
  // a panel open (Choose tools, Improve from feedback's suggestions), or a
  // webhook secret or a run's values being typed. An input still holding
  // its default value hasn't been touched, so it doesn't count.
  function workflowInputInUse() {
    if (document.querySelector('dialog[open]')) return true;
    if (detail.querySelector('.wf-tp:not([hidden]), .wf-fb-sugg:not([hidden])')) return true;
    var inputs = detail.querySelectorAll('.workflow-hooks input, .workflow-params textarea, .workflow-params input, .workflow-params select');
    for (var i = 0; i < inputs.length; i++) {
      var el = inputs[i];
      if (el === document.activeElement) return true;
      var changed = el.tagName === 'SELECT' ? Array.prototype.some.call(el.options, function (o) { return o.selected !== o.defaultSelected; }) : el.value !== el.defaultValue;
      if (changed) return true;
    }
    return false;
  }
  // While something runs, the cards are redrawn every few seconds; while
  // redrawing would lose something, it waits and looks again, rather than
  // stopping for good.
  function scheduleWorkflowsRefresh(name) {
    if (workflowsRefreshTimer) clearTimeout(workflowsRefreshTimer);
    workflowsRefreshTimer = setTimeout(function () {
      workflowsRefreshTimer = null;
      if (currentName !== name || currentTab !== 'workflows') return;
      if (workflowEditing || workflowInputInUse()) { scheduleWorkflowsRefresh(name); return; }
      loadWorkflowsSection(name);
    }, 3000);
  }

  function loadWorkflowsSection(name) {
    var el = detail.querySelector('#workflowsContent');
    if (!el) return;
    // Keep the sidebar's workflow list in step (running or pending).
    if (window.leShell && window.leShell.reloadWorkflows) window.leShell.reloadWorkflows();
    if (workflowsRefreshTimer) { clearTimeout(workflowsRefreshTimer); workflowsRefreshTimer = null; }
    fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/workflows').then(function (r) {
      if (currentName !== name) return;
      if (!r.ok) { el.innerHTML = '<p class="error">Could not load workflows: ' + escapeHtml(r.body.error || 'unknown error') + '</p>'; return; }
      var workflows = r.body.workflows || [];
      workflowsMeta = { policies: r.body.policies || '', agentModel: r.body.agentModel || '', messaging: r.body.messaging || null, agentTools: r.body.agentTools || null, limits: r.body.limits || null };
      leShell.setCount('workflows', workflows.length);
      workflowsById = {};
      workflows.forEach(function (w) { workflowsById[w.id] = w; });
      // A refresh keeps the suggestions it already shows until they're
      // fetched again, so what's below them doesn't jump up and back down.
      var shownCandidates = {};
      // And the rows someone opened or closed stay that way.
      var keptOpen = {};
      var openRows = el.querySelectorAll('.workflow-card details[data-keep]');
      for (var kp = 0; kp < openRows.length; kp++) keptOpen[openRows[kp].closest('.workflow-card').dataset.workflow + ' ' + openRows[kp].dataset.keep] = openRows[kp].open;
      var oldBoxes = el.querySelectorAll('.workflow-card .wf-candidates');
      for (var ob = 0; ob < oldBoxes.length; ob++) shownCandidates[oldBoxes[ob].closest('.workflow-card').dataset.workflow] = oldBoxes[ob].innerHTML;
      el.innerHTML = renderWorkflowsHtml(name, workflows);
      var newBoxes = el.querySelectorAll('.workflow-card .wf-candidates');
      for (var nb = 0; nb < newBoxes.length; nb++) {
        var kept = shownCandidates[newBoxes[nb].closest('.workflow-card').dataset.workflow];
        if (kept) newBoxes[nb].innerHTML = kept;
      }
      var keep = el.querySelectorAll('.workflow-card details[data-keep]');
      for (var kq = 0; kq < keep.length; kq++) {
        var was = keptOpen[keep[kq].closest('.workflow-card').dataset.workflow + ' ' + keep[kq].dataset.keep];
        if (was !== undefined) keep[kq].open = was;
      }
      var cards = el.querySelectorAll('.workflow-card');
      // Each card lists its webhooks as it's wired, a waiting one's setup
      // steps included.
      for (var i = 0; i < cards.length; i++) wireWorkflowCard(name, cards[i]);
      openPendingWorkflowEdit();
      // Keep a running run's status current while the Overview is open.
      var running = workflows.some(function (w) { return (w.recentRuns || []).some(function (x) { return x.status === 'running'; }) || (w.evals && w.evals.running); });
      if (running && currentTab === 'workflows') scheduleWorkflowsRefresh(name);
    });
  }`
