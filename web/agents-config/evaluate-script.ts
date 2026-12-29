// The Evaluate tab on /agents/config?agent=<name>&tab=evaluate, top to bottom:
// 1) Review this change: the open draft, only when there is one. What it
//    changes and why, the questions only a person can answer, how it did on
//    the tests, then Publish or Discard.
// 2) Tests: example requests and past runs, each with its latest answer. Try
//    one safely, then say Good, or what it should do differently.
// 3) Improve from feedback: how many real runs need work, and Suggest a fix.
// 4) Settings (closed): automatic improving and publishing, the model that
//    checks answers, and earlier versions to restore.
// Inline script convention: plain string concatenation, ZERO backslashes.
export const evaluateScript: string = `  // ---- Evaluate tab ----
  var evalLoadedFor = null;
  var evalPollTimer = null;
  // Redrawing between a press and its release loses the click, so a redraw
  // asked for while a button is held waits for the release.
  var evalPressed = false;
  var evalPaintDue = null;
  var evalPressWired = false;
  var EV_DOTS = String.fromCharCode(8230);
  var EV_DASH = ' ' + String.fromCharCode(8212) + ' ';
  var EV_ARROW = ' ' + String.fromCharCode(8594) + ' ';
  var EV_SEP = ' ' + String.fromCharCode(183) + ' ';
  var EV_RSQ = String.fromCharCode(8217);
  var evalState = newEvalState('main');

  function newEvalState(job) {
    return {
      seedInputs: [],
      results: {},
      schedules: [],
      graduation: null,
      primaryWorkflow: job,
      jobs: [],
      skills: [],
      auto: null,
      // What is being worked on: 'suggest', 'refine', 'answers', 'publish', or ''.
      busy: '',
      // The latest message: { at: which part of the page, text, error }.
      status: null,
      showCandidates: null,
      addingManual: false,
      newCaseDraft: '',
      anywayDraft: '',
      answerDrafts: {},
      caseDrafts: {},
      openTeach: {},
      openDetails: {},
      runningAll: false,
      rebaseConflicts: null,
      rebaseChoices: {},
    };
  }

  function renderEvaluatePlaceholder() {
    return '<div class="ev-bench" id="evBench"><p class="hint">Loading' + String.fromCharCode(8230) + '</p></div>';
  }

  function clearEvalPoll() {
    if (evalPollTimer) { clearTimeout(evalPollTimer); evalPollTimer = null; }
  }

  function agentJobBase(name, jobId) {
    if (!jobId || jobId === 'main') return '/agents/' + encodeURIComponent(name);
    return '/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(jobId);
  }

  function evCount(n, one, many) {
    return n + ' ' + (n === 1 ? one : (many || one + 's'));
  }

  // A JSON request that fails with the server's own words.
  function evSend(method, url, body, fallback) {
    var opts = { method: method, headers: { 'content-type': 'application/json' } };
    if (body !== undefined) opts.body = JSON.stringify(body);
    return fetch(url, opts)
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (!res.ok) throw new Error((res.body && res.body.error) || fallback);
        return res.body;
      });
  }

  function evSay(at, text, isError) {
    evalState.status = text ? { at: at, text: text, error: Boolean(isError) } : null;
  }
  function evStatusHtml(at) {
    var s = evalState.status;
    if (!s || s.at !== at) return '';
    return '<p class="ev-status ' + (s.error ? 'error' : 'hint') + '" role="status">' + escapeHtml(s.text) + '</p>';
  }

  function caseInputText(c) {
    var params = (c && c.params) || {};
    var keys = Object.keys(params);
    if (!keys.length) return '';
    if (keys.length === 1 && keys[0] === 'input') return String(params.input || '');
    return keys.map(function (k) { return k + ': ' + String(params[k] || ''); }).join(String.fromCharCode(10));
  }

  function formatCaseSummary(params) {
    var keys = Object.keys(params || {});
    if (!keys.length) return '(its usual run, with no inputs)';
    if (keys.length === 1 && keys[0] === 'input') return String(params.input || '');
    return keys.map(function (k) { return k + ': ' + String(params[k] || ''); }).join(EV_SEP);
  }

  function fetchAgentAutoImproveData(name, jobId) {
    var base = agentJobBase(name, jobId);
    var jobUrl = (!jobId || jobId === 'main')
      ? ('/agents/' + encodeURIComponent(name) + '/job')
      : ('/agents/' + encodeURIComponent(name) + '/workflows');
    var get = function (url) {
      return fetch(url, { headers: { accept: 'application/json' } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    };
    return Promise.all([
      get(jobUrl),
      // The same 90 days Suggest a fix reads.
      get(base + '/feedback?days=90'),
      get(base + '/draft'),
      get(base + '/evals'),
      get(base + '/versions'),
      get(base + '/evals/candidates'),
      get(base + '/evals/judge'),
    ]).then(function (all) {
      var job = null;
      if (all[0] && all[0].job) {
        job = all[0].job;
      } else {
        var wfList = (all[0] && all[0].workflows) || [];
        job = wfList.filter(function (w) { return w.id === jobId; })[0] || null;
      }
      var rawN = (all[0] && all[0].autoImprove) || (job && job.improveNudges);
      return {
        wfId: jobId,
        nudges: {
          autoImprove: rawN && rawN.autoImprove !== undefined ? Boolean(rawN.autoImprove) : true,
          cadence: rawN && rawN.cadence === 'continuous' ? 'continuous' : 'weekly',
          autoPublish: Boolean(rawN && rawN.autoPublish),
        },
        feedback: all[1] || null,
        draftView: all[2] || null,
        evals: all[3] || { cases: [], rounds: [] },
        versions: all[4] || null,
        candidates: (all[5] && Array.isArray(all[5].candidates)) ? all[5].candidates : [],
        judgeView: all[6] || null,
      };
    });
  }

  function refreshAutoImprove(name) {
    var wfId = evalState.primaryWorkflow || 'main';
    return fetchAgentAutoImproveData(name, wfId).then(function (autoData) {
      if (currentName !== name || (evalState.primaryWorkflow || 'main') !== wfId) return;
      evalState.auto = autoData;
      paintEvaluateBench(name);
      clearEvalPoll();
      if (autoData.evals && autoData.evals.running) {
        evalPollTimer = setTimeout(function () {
          if (currentName === name && currentTab === 'evaluate') refreshAutoImprove(name);
          else evalLoadedFor = null;
        }, 2500);
      }
    });
  }

  function wireEvalPress() {
    if (evalPressWired) return;
    evalPressWired = true;
    var held = null;
    document.addEventListener('pointerdown', function (ev) {
      // A menu's own list can take the release, so it isn't waited for.
      if (ev.target && ev.target.closest && ev.target.closest('select')) return;
      evalPressed = true;
      clearTimeout(held);
      held = setTimeout(release, 3000);
    }, true);
    var release = function () {
      clearTimeout(held);
      evalPressed = false;
      // After the click this release makes.
      setTimeout(function () {
        var due = evalPaintDue;
        evalPaintDue = null;
        if (due !== null && due === currentName) paintEvaluateBench(due);
      }, 0);
    };
    document.addEventListener('pointerup', release, true);
    document.addEventListener('pointercancel', release, true);
  }

  function loadEvaluateTab(name, jobOverride, say) {
    var root = detail.querySelector('#evBench');
    if (!root) return;
    wireEvalPress();
    clearEvalPoll();
    evalLoadedFor = name;
    evalState = newEvalState(jobOverride || 'main');
    if (say) evSay('tests', say);
    root.innerHTML = '<p class="hint">Loading' + EV_DOTS + '</p>';
    fetch('/agents/' + encodeURIComponent(name) + '/eval-seed', { headers: { accept: 'application/json' } })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (currentName !== name) return;
        if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not load this page');
        var d = res.body || {};
        evalState.seedInputs = (d.seed && Array.isArray(d.seed.inputs)) ? d.seed.inputs.filter(function (s) { return String(s || '').trim(); }) : [];
        evalState.schedules = d.schedules || [];
        evalState.graduation = d.graduation || null;
        evalState.primaryWorkflow = jobOverride || d.primaryWorkflow || 'main';
        evalState.jobs = d.jobs || [];
        evalState.skills = d.skills || [];
        return refreshAutoImprove(name);
      })
      .catch(function (err) {
        if (currentName !== name) return;
        root.innerHTML = '<p class="error">' + escapeHtml(err.message || 'Could not load this page') + '</p>';
      });
  }

  // Tries one test: nothing is sent or changed outside.
  function runOneDryRunCase(name, evalCase, overrideInput) {
    if (!evalCase) return Promise.resolve();
    var cid = evalCase.id;
    var saved = caseInputText(evalCase).trim();
    var input = overrideInput !== undefined ? String(overrideInput || '').trim() : saved;
    if (!input && !evalCase.fromRun) {
      evalState.results[cid] = { error: 'Write a request to try first.' };
      paintEvaluateBench(name);
      return Promise.resolve();
    }
    evalState.results[cid] = { loading: true };
    paintEvaluateBench(name);
    var payload = {
      input: input,
      params: input === saved ? (evalCase.params || {}) : { input: input },
      workflowId: evalState.primaryWorkflow,
    };
    if (evalCase.fromRun) payload.fromRun = evalCase.fromRun;
    return evSend('POST', '/agents/' + encodeURIComponent(name) + '/evaluate', payload, 'It could not be tried')
      .then(function (body) {
        if (currentName !== name) return;
        evalState.results[cid] = {
          output: body.output || '',
          toolsCalled: body.toolsCalled || [],
          skillsLoaded: body.skillsLoaded || [],
          testedDraft: Boolean(body.testedDraft),
          simulatedWrites: body.simulatedWrites || [],
        };
        paintEvaluateBench(name);
      })
      .catch(function (err) {
        if (currentName !== name) return;
        evalState.results[cid] = { error: err.message || 'It could not be tried' };
        paintEvaluateBench(name);
      });
  }

  // The open draft, how it did on the tests, and what can be done with it.
  function evReviewState() {
    var a = evalState.auto || {};
    var view = a.draftView || {};
    var draft = view.draft || null;
    var changes = view.changes || [];
    var evals = a.evals || { cases: [], rounds: [] };
    if (!draft || !changes.length) return null;
    var check = (view.evaluation && view.evaluation.state) || '';
    var round = (evals.rounds || []).filter(function (r) { return r.mode === 'compare' && r.draft && r.draft.savedAt === draft.savedAt; })[0] || null;
    var draftStale = Boolean(view.stale);
    var checking = Boolean(evals.running);
    var canRefine = Boolean(round) && round.cases.some(function (c) {
      var j = c.judgment;
      if (!j || j.judgeError) return false;
      return j.verdict === 'worse' || j.verdict === 'mixed' || (j.misses && j.misses.length) || (j.change && (j.change.result === 'didnt' || j.change.result === 'partly'));
    });
    return {
      draft: draft, changes: changes, view: view, round: round, check: check, draftStale: draftStale, checking: checking,
      needsCheck: check === 'stale' || check === 'untested',
      hasBad: check === 'broken' || check === 'unjudged',
      canRefine: canRefine && !draftStale && !checking && check !== 'stale',
    };
  }

  var EV_FIELDS = { instructions: 'Instructions', inputs: 'Inputs', 'result format': 'Result format', 'output schema': 'Output schema', model: 'Model', tools: 'Tools', messaging: 'Messages', triggers: 'Schedules and webhooks' };
  function evDiffHtml(c) {
    var label = c.field.indexOf('skill:') === 0 ? 'Skill: ' + c.field.slice(6) : (EV_FIELDS[c.field] || c.field);
    var line = function (kind, mark, text) { return '<div class="ev-diff-line ' + kind + '"><span aria-label="' + (kind === 'is-add' ? 'Added' : 'Removed') + '">' + mark + '</span><span>' + escapeHtml(text) + '</span></div>'; };
    var lines = (c.removed || []).filter(function (t) { return String(t).trim(); }).map(function (t) { return line('is-del', String.fromCharCode(8722), t); })
      .concat((c.added || []).filter(function (t) { return String(t).trim(); }).map(function (t) { return line('is-add', '+', t); }));
    if (!c.added && !c.removed) lines = [line('is-del', String.fromCharCode(8722), c.from || ''), line('is-add', '+', c.to || '')];
    return '<div class="ev-diff"><div class="ev-label">' + escapeHtml(label) + '</div>' +
      '<div class="ev-diff-lines">' + (lines.length ? lines.join('') : '<div class="ev-diff-line"><span></span><span>The same lines, in another order or spacing.</span></div>') + '</div></div>';
  }

  var EV_VERDICTS = { better: ['allow', 'Better'], same: ['neutral', 'Same'], worse: ['deny', 'Worse'], mixed: ['ask', 'Better and worse'] };

  function evCheckHtml(rv, judgeReady, total) {
    if (rv.checking) return '<p class="hint" style="margin:0">' + evProgress() + '</p>';
    if (rv.draftStale) return '';
    if (!total) return '<p class="hint" style="margin:0">There are no tests to check it on. Add one below first, or publish it as it is.</p>';
    if (!judgeReady) return '<p class="hint" style="margin:0">It has to be checked on your tests before it can go live, and no model is ready to do that. <a href="/config?section=models">Add a key under Models</a>.</p>';
    if (rv.needsCheck || !rv.round) return '<p class="hint" style="margin:0">' + (rv.check === 'stale' ? 'Something changed since it was last checked.' : 'Not checked yet.') + ' Check it on your ' + evCount(total, 'test') + ' before publishing.</p>';
    var counts = { better: 0, same: 0, worse: 0, mixed: 0, err: 0 };
    var number = {};
    (((evalState.auto || {}).evals || {}).cases || []).forEach(function (c, i) { number[c.id] = i + 1; });
    var rows = rv.round.cases.map(function (c) {
      var j = c.judgment || {};
      var v = j.verdict && !j.judgeError ? j.verdict : 'err';
      counts[v]++;
      var p = EV_VERDICTS[v] || ['deny', 'Not checked'];
      var why = v === 'err' ? (c.error || j.summary || 'The model that checks answers did not give a verdict.') : (j.summary || '');
      return '<div class="ev-judge-item"><span class="le-pill ' + p[0] + '">' + p[1] + '</span><span>' + (number[c.caseId] ? '<strong>Test ' + number[c.caseId] + '</strong> ' : '') + escapeHtml(String(why)) + '</span></div>';
    }).join('');
    var n = rv.round.cases.length;
    var bad = counts.worse + counts.mixed;
    var parts = [];
    if (counts.better || !bad) parts.push('better on ' + counts.better + ' of ' + evCount(n, 'test'));
    if (counts.same) parts.push('the same on ' + counts.same);
    if (bad) parts.push('worse on ' + (counts.better ? bad : bad + ' of ' + evCount(n, 'test')));
    if (counts.err) parts.push(counts.err + ' could not be checked');
    var line = parts.join(', ');
    line = line.charAt(0).toUpperCase() + line.slice(1) + '.';
    var checkedChanges = rv.round.cases
      .map(function (c) { return c.judgment && !c.judgment.judgeError && c.judgment.change ? c.judgment.change.result : ''; })
      .filter(Boolean);
    var untestedChange = Boolean((rv.view && rv.view.evaluation && rv.view.evaluation.changeUntested) ||
      (!bad && !counts.err && checkedChanges.length > 0 && checkedChanges.every(function (r) { return r === 'untested'; })));
    var tone = bad || counts.err ? ' is-bad' : (counts.better ? ' is-good' : (untestedChange ? ' is-warn' : ''));
    var warnPill = untestedChange ? ' <span class="le-pill ask">No test tried this change</span>' : '';
    var warnNote = untestedChange
      ? '<p class="ev-warn" role="status">No test exercised the new or edited lines. You can still publish, or add a test that triggers it.</p>'
      : '';
    var ctxChanged = Boolean(rv.view && rv.view.evaluation && rv.view.evaluation.contextChanged);
    var ctxNote = ctxChanged
      ? '<p class="ev-warn" role="status">Space rules or memory changed since this check. You can still publish, or check again.</p>'
      : '';
    return '<details class="ev-check' + tone + '" data-ev-open="check"' + (evIsOpen('check', Boolean(bad || counts.err)) ? ' open' : '') + '><summary><strong>' + escapeHtml(line) + '</strong>' + warnPill + ' <span class="hint">See each test</span></summary>' + warnNote + '<div class="ev-judge-list">' + rows + '</div></details>' + ctxNote;
  }

  function evIsOpen(key, dflt) {
    return evalState.openDetails[key] === undefined ? Boolean(dflt) : evalState.openDetails[key];
  }

  function evProgress() {
    var r = ((evalState.auto || {}).evals || {}).running || {};
    return 'Checking answers' + EV_DOTS + (r.total ? ' ' + Math.min(r.done || 0, r.total) + ' of ' + r.total + ' done' : '');
  }

  // What went wrong, or is under way, is said by the buttons that were
  // pressed: the card can be taller than the screen. News goes above it.
  function evReviewSaysInside() {
    return Boolean(evalState.busy || (evalState.status && evalState.status.error));
  }

  function renderReviewSection(rv, ver, judgeReady, total) {
    var draft = rv.draft;
    var why = draft.suggestion || {};
    var busy = Boolean(evalState.busy);
    var next = ver ? ver + 1 : 0;
    var from = draft.savedBy ? 'Suggested by ' + draft.savedBy : '';
    if (draft.suggestion && draft.savedBy !== 'Self-Improve') from = 'Asked for by ' + (draft.savedBy || 'someone');
    if (!draft.suggestion && draft.savedBy && draft.savedBy !== 'Self-Improve') from = 'Edited by ' + draft.savedBy;
    if (draft.restoredFrom && !draft.suggestion) from = 'Brings back version ' + draft.restoredFrom;

    var whyHtml = (why.summary ? '<p style="margin:0">' + escapeHtml(why.summary) + '</p>' : '') +
      ((why.changes || []).length
        ? '<ul class="ev-why">' + why.changes.map(function (c) { return '<li><strong>' + escapeHtml(c.what) + '</strong>' + (c.why ? '<span class="hint">Why: ' + escapeHtml(c.why) + '</span>' : '') + '</li>'; }).join('') + '</ul>'
        : '');

    var full = '';
    if (draft.fields && draft.fields.instructions !== undefined) full += '<div class="ev-label">Instructions</div><pre class="ev-draft-pre">' + escapeHtml(draft.fields.instructions || '') + '</pre>';
    Object.keys(draft.skills || {}).sort().forEach(function (sid) {
      full += '<div class="ev-label">Skill: ' + escapeHtml(sid) + '</div><pre class="ev-draft-pre">' + escapeHtml((draft.skills[sid] || {}).body || '') + '</pre>';
    });

    var open = rv.draftStale ? [] : (why.open || []);
    var openHtml = open.length
      ? '<div class="ev-ask"><div class="ev-label">' + (open.length === 1 ? 'A question only you can answer' : 'Questions only you can answer') + ' <span class="hint">(optional)</span></div>' +
          open.map(function (q, i) {
            return '<label><span>' + escapeHtml(q) + '</span><input type="text" data-ev-answer="' + i + '" data-ev-q="' + escapeHtml(q) + '" value="' + escapeHtml(evalState.answerDrafts[q] || '') + '" placeholder="Your answer"></label>';
          }).join('') +
          '<div class="ev-judge-row"><button type="button" id="evAnswerBtn"' + (busy || rv.checking ? ' disabled' : '') + '>' + (evalState.busy === 'answers' ? 'Updating' + EV_DOTS : 'Update the change with ' + (open.length === 1 ? 'this answer' : 'these answers')) + '</button></div>' +
        '</div>'
      : '';

    var staleHtml = rv.draftStale
      ? '<p class="error" style="margin:0">The live agent changed after this was made' + (draft.basedOn && ver ? ' (version ' + draft.basedOn + EV_ARROW + ver + ')' : '') + ', so publishing it as-is would undo that. Update it to ' + (ver ? 'v' + ver : 'the live version') + ' to keep both, or discard it.</p>'
      : '';

    var actionable = Number((((evalState.auto || {}).feedback || {}).actionable) || 0);
    var vLabel = ver ? 'v' + ver : 'the live version';
    var conflicts = rv.draftStale && Array.isArray(evalState.rebaseConflicts) && evalState.rebaseConflicts.length ? evalState.rebaseConflicts : null;
    var conflictsHtml = conflicts
      ? '<div class="ev-conflicts" id="evConflicts">' +
          '<div class="ev-label">Both ' + escapeHtml(vLabel) + ' and this suggestion changed the same ' + (conflicts.length === 1 ? 'part' : 'parts') + '. Choose what to keep:</div>' +
          conflicts.map(function (cf) {
            var picked = evalState.rebaseChoices[cf.id] || '';
            var radio = function (val, lbl) {
              return '<label class="ev-choice' + (picked === val ? ' is-on' : '') + '"><input type="radio" name="ev_cf_' + escapeHtml(cf.id) + '" data-ev-conflict="' + escapeHtml(cf.id) + '" value="' + val + '"' + (picked === val ? ' checked' : '') + '> ' + escapeHtml(lbl) + '</label>';
            };
            return '<div class="ev-conflict">' +
              '<div class="ev-conflict-head"><strong>' + escapeHtml(cf.label) + '</strong>' + (cf.context ? '<span class="hint">' + escapeHtml(cf.context) + '</span>' : '') + '</div>' +
              '<div class="ev-conflict-cols">' +
                '<div class="ev-conflict-side"><div class="ev-label">' + escapeHtml(vLabel) + ' (live)</div><pre class="ev-conflict-pre">' + escapeHtml(cf.live) + '</pre></div>' +
                '<div class="ev-conflict-side"><div class="ev-label">Suggested change</div><pre class="ev-conflict-pre">' + escapeHtml(cf.draft) + '</pre></div>' +
              '</div>' +
              '<div class="ev-conflict-picks">' +
                radio('live', 'Keep ' + vLabel) +
                radio('draft', 'Use suggested') +
                (cf.kind === 'text' ? radio('both', 'Keep both') : '') +
              '</div>' +
            '</div>';
          }).join('') +
        '</div>'
      : '';

    var askReason = rv.hasBad && !rv.draftStale && !rv.checking;
    var mustCheck = rv.needsCheck && total > 0;
    var pubDisabled = busy || rv.checking || rv.draftStale || mustCheck;
    var checkBtn = total && !rv.draftStale
      ? '<button type="button"' + (mustCheck ? ' class="primary"' : '') + ' id="evRejudgeBtn"' + (busy || rv.checking || !judgeReady ? ' disabled' : '') + '>' + (rv.checking ? 'Checking' + EV_DOTS : (mustCheck ? 'Check answers' : 'Check again')) + '</button>'
      : '';
    var staleActions = conflicts
      ? '<button type="button" class="primary" id="evApplyRebaseBtn"' + (busy ? ' disabled' : '') + '>' + (evalState.busy === 'rebase' ? 'Updating' + EV_DOTS : 'Apply & update to ' + vLabel) + '</button>' +
        '<button type="button" id="evCancelRebaseBtn"' + (busy ? ' disabled' : '') + '>Cancel</button>'
      : '<button type="button" class="primary" id="evRebaseBtn"' + (busy ? ' disabled' : '') + '>' + (evalState.busy === 'rebase' ? 'Updating' + EV_DOTS : 'Update to ' + vLabel) + '</button>' +
        (actionable > 0
          ? '<button type="button" id="evAgainBtn"' + (busy ? ' disabled' : '') + '>' + (evalState.busy === 'suggest' ? 'Working on it' + EV_DOTS : 'Suggest again') + '</button>'
          : '');
    var rateHint = rv.draftStale && !conflicts && actionable === 0
      ? '<p class="hint" style="margin:0">Want a fresh suggestion instead? <button type="button" class="ev-link" id="evRateStaleRuns">Rate a ' + escapeHtml(vLabel) + ' run first</button>.</p>'
      : '';
    return '<section class="ev-sec ev-review" id="evReview">' +
      '<div class="ev-sec-head"><div><h2>Review this change</h2>' + (from ? '<p class="hint" style="margin:2px 0 0">' + escapeHtml(from) + '. Nothing is live until you publish it.</p>' : '') + '</div>' +
        (next && !rv.draftStale ? '<span class="le-pill neutral">Version ' + ver + EV_ARROW + next + '</span>' : '') + '</div>' +
      staleHtml + whyHtml +
      '<div class="ev-diffs">' + rv.changes.map(evDiffHtml).join('') + '</div>' +
      (full ? '<details data-ev-open="full"' + (evIsOpen('full') ? ' open' : '') + '><summary class="hint">See the full text</summary><div class="ev-full">' + full + '</div></details>' : '') +
      openHtml +
      conflictsHtml +
      evCheckHtml(rv, judgeReady, total) +
      (askReason ? '<input type="text" id="evAnywayReason" value="' + escapeHtml(evalState.anywayDraft || '') + '" aria-label="Reason to publish anyway" placeholder="Required reason to publish, as ' + (rv.check === 'broken' ? 'it does worse on a test' : 'a test could not be checked') + '">' : '') +
      (evReviewSaysInside() ? evStatusHtml('review') : '') +
      '<div class="ev-judge-row">' +
        (rv.draftStale
          ? staleActions
          : (mustCheck ? checkBtn : '') +
            '<button type="button"' + (mustCheck ? '' : ' class="primary"') + ' id="evPublishBtn"' + (pubDisabled ? ' disabled' : '') + '>' + (evalState.busy === 'publish' ? 'Publishing' + EV_DOTS : (askReason ? 'Publish anyway' : 'Publish')) + '</button>' +
            (rv.canRefine ? '<button type="button" id="evRefineBtn"' + (busy ? ' disabled' : '') + '>' + (evalState.busy === 'refine' ? 'Fixing' + EV_DOTS : 'Fix what the tests found') + '</button>' : '') +
            (mustCheck ? '' : checkBtn)) +
        '<button type="button" id="evDiscardBtn"' + (busy ? ' disabled' : '') + '>Discard</button>' +
      '</div>' +
      rateHint +
    '</section>';
  }

  // How the version published last from a suggestion is doing.
  function renderWatch(imp) {
    if (!imp) return '';
    var v = imp.version ? 'Version ' + imp.version : 'The new version';
    var titles = { watching: 'Watching ' + v.charAt(0).toLowerCase() + v.slice(1), improved: v + ' is working', regressed: v + ' got worse', unchanged: v + ' has not helped yet' };
    var cls = imp.status === 'regressed' ? ' is-regressed' : (imp.status === 'improved' ? ' is-improved' : '');
    return '<div class="ev-watch' + cls + '">' +
      '<div><strong>' + escapeHtml(titles[imp.status] || titles.watching) + '</strong><p class="hint" style="margin:2px 0 0">' + escapeHtml(imp.text || '') + '</p></div>' +
      '<div class="ev-bar-actions">' + (imp.status && imp.status !== 'watching' ? '<button type="button" id="evKeepBtn">Keep it</button>' : '') +
        '<button type="button" id="evRollbackBtn">Go back to ' + (imp.previousVersion ? 'version ' + imp.previousVersion : 'the version before') + '</button></div>' +
    '</div>';
  }

  // Something to learn from (web/agent-feedback.ts's isActionableAgentFeedback).
  function evNeedsWork(x) {
    return Boolean(x.remember || x.verdict === 'bad' || x.edit === 'light' || x.edit === 'heavy' || (x.note && x.verdict !== 'good') || (x.decisions && x.decisions.length) || (x.answers && x.answers.length));
  }

  function renderImproveSection(ver, rv) {
    var a = evalState.auto || {};
    var n = a.nudges || { autoImprove: true, cadence: 'weekly', autoPublish: false };
    var fb = a.feedback || {};
    var items = fb.items || [];
    var learn = fb.actionable || 0;
    var good = items.filter(function (x) { return x.verdict === 'good' && !evNeedsWork(x) && (!ver || !x.workflowVersion || x.workflowVersion === ver); }).length;
    var older = Math.max(0, items.filter(evNeedsWork).length - learn);
    var head = learn ? evCount(learn, 'run needs work', 'runs need work') + (good ? ', ' + good + ' good' : '')
      : (older ? 'No feedback on ' + (ver ? 'version ' + ver : 'this version') + ' yet' : (good ? evCount(good, 'run') + ' marked good, none that need work' : 'No feedback yet'));
    var hint = learn ? 'Get a suggested fix, checked on your tests. You review it before it goes live.'
      : (older ? evCount(older, 'earlier rating') + ' from an older version ' + (older === 1 ? 'is' : 'are') + ' not used, as this version may already fix ' + (older === 1 ? 'it' : 'them') + '. Rate a few new runs first.'
        : 'Rate runs Good or Needs work on the Runs tab or in the Inbox. What people say becomes suggested fixes.');
    var notes = learn ? items.filter(function (x) { return x.note && evNeedsWork(x) && (!ver || !x.workflowVersion || x.workflowVersion === ver); }).slice(0, 3) : [];
    var again = Boolean(rv && !rv.draftStale);
    var busy = Boolean(evalState.busy) || Boolean(a.evals && a.evals.running);
    return '<section class="ev-sec" id="evAutoSec">' +
      '<div class="ev-sec-head"><div><h2>Improve from feedback</h2><p style="margin:4px 0 0"><strong>' + escapeHtml(head) + '.</strong> <span class="hint">' + escapeHtml(hint) + '</span></p></div>' +
        (learn
          ? '<button type="button"' + (again ? '' : ' class="primary"') + ' id="evSuggestBtn"' + (busy ? ' disabled' : '') + '>' + (evalState.busy === 'suggest' ? 'Working on it' + EV_DOTS : (again ? 'Suggest more' : 'Suggest a fix')) + '</button>'
          : '<a class="ev-link-btn" id="evRateRuns" href="/agents/config?agent=' + encodeURIComponent(currentName) + '&tab=runs">Rate runs</a>') +
      '</div>' +
      (notes.length ? '<ul class="ev-notes">' + notes.map(function (x) { return '<li>' + String.fromCharCode(8220) + escapeHtml(x.note) + String.fromCharCode(8221) + (x.by ? ' <span class="hint">' + escapeHtml(x.by) + '</span>' : '') + '</li>'; }).join('') + '</ul>' : '') +
      evStatusHtml('improve') +
      (n.autoImprove ? '<p class="hint" style="margin:0">It also suggests fixes on its own' + (n.cadence === 'weekly' ? ', at most once a week' : '') + ', once there' + EV_RSQ + 's enough feedback' + (n.autoPublish ? ', and publishes the ones that pass every test' : '') + '. Change this in Settings.</p>' : '') +
    '</section>';
  }

  function renderSettingsSection(ver, rv) {
    var a = evalState.auto || {};
    var n = a.nudges || { autoImprove: true, cadence: 'weekly', autoPublish: false };
    var jv = a.judgeView || { judge: null, chosen: null, options: [] };
    var versions = (a.versions && a.versions.versions) || [];
    var chosenVal = (jv.chosen && jv.chosen.provider && jv.chosen.model) ? (jv.chosen.provider + '::' + jv.chosen.model) : '';
    var autoLabel = (!jv.chosen && jv.judge) ? ('Automatic (' + jv.judge.provider + ' / ' + jv.judge.model + ')') : 'Automatic';
    var judgeOptsHtml = '<option value=""' + (!chosenVal ? ' selected' : '') + '>' + escapeHtml(autoLabel) + '</option>';
    (jv.options || []).forEach(function (grp) {
      var list = (grp && Array.isArray(grp.models)) ? grp.models : [];
      if (!list.length) return;
      judgeOptsHtml += '<optgroup label="' + escapeHtml(grp.provider) + '">' + list.map(function (m) {
        var v = grp.provider + '::' + m;
        return '<option value="' + escapeHtml(v) + '"' + (chosenVal === v ? ' selected' : '') + '>' + escapeHtml(grp.provider + ' / ' + m) + '</option>';
      }).join('') + '</optgroup>';
    });
    var judgeHint = !jv.judge ? 'No model is ready. <a href="/config?section=models">Add a key under Models</a> to check answers.'
      : (jv.judge.why === 'other_provider' ? 'Another provider than the agent' + EV_RSQ + 's, so a model never grades itself.'
        : (jv.judge.why === 'same_provider' ? 'Another model from the same provider. Add a second provider under Models for a more independent check.' : 'You chose this model for this agent.'));
    var row = function (title, hint, control) {
      return '<div class="ev-set-row"><div class="ev-auto-box-text"><strong>' + title + '</strong><span class="hint">' + hint + '</span></div><div class="ev-set-ctl">' + control + '</div></div>';
    };
    var versHtml = versions.slice(0, 10).map(function (v) {
      var live = v.number === ver;
      return '<li><div><strong>Version ' + v.number + '</strong> ' + (live ? '<span class="le-pill allow">Live</span> ' : '') + '<span class="hint">' + escapeHtml([v.reason ? String(v.reason).slice(0, 160) : '', v.at ? leShell.ago(v.at) : ''].filter(Boolean).join(EV_SEP)) + '</span></div>' +
        (live ? '' : '<button type="button" data-ev-restore="' + v.number + '"' + (rv || evalState.busy ? ' disabled title="Publish or discard the change above first"' : '') + '>Restore</button>') + '</li>';
    }).join('');
    return '<details class="ev-sec ev-settings" id="evSettings" data-ev-open="settings"' + (evIsOpen('settings') ? ' open' : '') + '>' +
      '<summary><h2>Settings</h2> <span class="hint">Automatic improving ' + (n.autoImprove ? 'on' : 'off') + (ver ? EV_SEP + 'version ' + ver : '') + '</span></summary>' +
      row('Suggest fixes automatically', 'Once there is enough feedback, prepares a fix, checks it on your tests, and tells you in the Inbox.',
        '<select id="evAiCadence" aria-label="How often it suggests fixes"' + (n.autoImprove ? '' : ' disabled') + '><option value="weekly"' + (n.cadence === 'weekly' ? ' selected' : '') + '>Weekly</option><option value="continuous"' + (n.cadence === 'continuous' ? ' selected' : '') + '>As feedback arrives</option></select>' +
        '<input type="checkbox" class="wfm-switch" id="evAiToggle"' + (n.autoImprove ? ' checked' : '') + ' aria-label="Suggest fixes automatically">') +
      row('Publish them automatically', n.autoImprove ? 'Auto-publish: goes live without you when it is better and worse on no test. If live runs get worse, the version before comes back.' : 'Turn on automatic suggestions first.',
        '<input type="checkbox" class="wfm-switch" id="evApToggle"' + (n.autoPublish ? ' checked' : '') + (n.autoImprove ? '' : ' disabled') + ' aria-label="Publish fixes automatically">') +
      row('Model that checks answers', judgeHint, '<select id="evJudgeSelect" class="ev-judge-select" aria-label="Model that checks answers"' + ((jv.options && jv.options.length) ? '' : ' disabled') + '>' + judgeOptsHtml + '</select>') +
      evStatusHtml('settings') +
      (versHtml ? '<div class="ev-label">Versions</div><ul class="ev-versions">' + versHtml + '</ul>' : '') +
    '</details>';
  }

  // One test: its request, its latest answer, and what a person says of it.
  function renderCase(c, i, ctx) {
    var cid = c.id;
    var res = evalState.results[cid];
    var rc = ctx.byCase[cid];
    var edited = evalState.caseDrafts[cid] !== undefined;
    var stale = Boolean(rc && c.updatedAt && ctx.round.at < c.updatedAt);
    var pills = '';
    var noteHtml = '';
    if (rc && rc.judgment && !stale && !edited) {
      var j = rc.judgment;
      var old = !ctx.review && ctx.ver && ctx.round.workflowVersion && ctx.round.workflowVersion !== ctx.ver ? ' on version ' + ctx.round.workflowVersion : '';
      var misses = j.misses || [];
      if (j.judgeError) pills = '<span class="le-pill deny">Could not be checked</span>';
      else if (ctx.review && EV_VERDICTS[j.verdict]) pills = '<span class="le-pill ' + EV_VERDICTS[j.verdict][0] + '">' + EV_VERDICTS[j.verdict][1] + ' with the change</span>';
      else pills = misses.length ? '<span class="le-pill ask">Missed ' + evCount(misses.length, 'thing') + old + '</span>' : '<span class="le-pill allow">Follows its instructions' + old + '</span>';
      if (misses.length || (ctx.review && j.summary && !j.judgeError)) {
        noteHtml = '<div class="ev-case-judge">' + (j.summary ? '<div>' + escapeHtml(j.summary) + '</div>' : '') +
          (misses.length ? '<ul>' + misses.map(function (m) { return '<li><strong>' + escapeHtml(m.rule || '') + '</strong>: ' + escapeHtml(m.why || '') + '</li>'; }).join('') + '</ul>' : '') + '</div>';
      }
    } else if (rc && (stale || edited)) {
      pills = '<span class="le-pill neutral">Changed since it was checked</span>';
    }

    var inputVal = edited ? evalState.caseDrafts[cid] : caseInputText(c);
    var inputHtml = c.fromRun
      ? '<div class="ev-run-case-in"><div>' + escapeHtml(formatCaseSummary(c.params)) + '</div></div>'
      : '<textarea class="ev-in" data-ev-case-in="' + escapeHtml(cid) + '" rows="2" aria-label="Request for test ' + (i + 1) + '" placeholder="A realistic message or request' + EV_DOTS + '">' + escapeHtml(inputVal) + '</textarea>';

    // The answer to show: the one just tried, else the last checked or kept.
    var shown = null;
    if (res && res.loading) return caseHtml('<div class="ev-out"><p class="hint" style="margin:0">Trying it' + EV_DOTS + ' Nothing is sent or changed.</p></div>');
    if (res && res.error) return caseHtml('<div class="ev-out"><p class="error" style="margin:0">' + escapeHtml(res.error) + '</p></div>');
    if (res) shown = { output: res.output, draft: res.testedDraft, live: true };
    else if (rc && !stale && !edited && rc.result) shown = { output: rc.result, draft: Boolean(ctx.review), live: Boolean(ctx.review) || !ctx.ver || ctx.round.workflowVersion === ctx.ver };
    else if (rc && !stale && !edited && rc.error) return caseHtml('<div class="ev-out"><p class="error" style="margin:0">' + escapeHtml(rc.error) + '</p></div>');
    else if (c.approved && !edited) shown = { output: c.approved.output, draft: Boolean(c.approved.draft), live: true };
    if (!shown) return caseHtml('');
    ctx.shown[cid] = shown;

    var chips = function (label, list) { return list && list.length ? '<div class="ev-tools"><span class="hint">' + label + '</span> ' + list.map(function (t) { return '<code>' + escapeHtml(t) + '</code>'; }).join(' ') + '</div>' : ''; };
    var writes = (res && res.simulatedWrites) || [];
    var simHtml = writes.length
      ? '<div class="ev-sim"><strong>It would have done this (nothing was sent or changed):</strong><ul>' + writes.map(function (s) {
          return '<li><code>' + escapeHtml(s.tool) + '</code> <span class="hint">' + escapeHtml(JSON.stringify(s.input || {})) + '</span></li>';
        }).join('') + '</ul></div>'
      : '';
    var isGood = Boolean(c.approved && c.approved.output === String(shown.output || '').trim());
    var teach = evalState.openTeach[cid];
    return caseHtml('<div class="ev-out">' +
      '<div class="ev-label">Answer' + (shown.draft && ctx.review ? ' <span class="le-pill accent">With the suggested change</span>' : '') + '</div>' +
      '<div class="ev-md markdown-body">' + renderMarkdownPreview(shown.output || '(No answer)') + '</div>' +
      chips('Skills used:', res && res.skillsLoaded) + chips('Tools used:', res && res.toolsCalled) + simHtml +
      (shown.live
        ? '<div class="ev-judge-row"><button type="button" class="ev-good-btn' + (isGood ? ' is-on' : '') + '" aria-pressed="' + isGood + '" data-ev-good-case="' + escapeHtml(cid) + '">' + (isGood ? 'Good ' + String.fromCharCode(10003) : 'Good') + '</button>' +
          '<button type="button" class="ev-edit-btn" aria-expanded="' + Boolean(teach) + '" data-ev-edit-case="' + escapeHtml(cid) + '">Needs work</button></div>' + (teach ? teachHtml(teach) : '')
        : '') +
    '</div>');

    function teachHtml(t) {
      var target = evalState.skills.length
        ? '<label><span>When should it follow this?</span><select data-ev-target-case="' + escapeHtml(cid) + '"><option value=""' + (!t.target ? ' selected' : '') + '>Always</option>' +
            evalState.skills.map(function (sk) { return '<option value="' + escapeHtml(sk.id) + '"' + (t.target === sk.id ? ' selected' : '') + '>Only when using the skill ' + escapeHtml(sk.id) + '</option>'; }).join('') + '</select></label>'
        : '';
      return '<div class="ev-teach" data-ev-teach-case="' + escapeHtml(cid) + '">' +
        '<label><span>What should it do differently?</span><input type="text" data-ev-rule-case="' + escapeHtml(cid) + '" value="' + escapeHtml(t.rule) + '" placeholder="e.g. Always give the tracking number"></label>' +
        target +
        '<details data-ev-open="pref-' + escapeHtml(cid) + '"' + (evIsOpen('pref-' + cid) ? ' open' : '') + '><summary class="hint">Show it a better answer (optional)</summary><textarea aria-label="A better answer" data-ev-pref-case="' + escapeHtml(cid) + '">' + escapeHtml(t.pref) + '</textarea></details>' +
        (t.error ? '<p class="error" style="margin:0">' + escapeHtml(t.error) + '</p>' : '') +
        '<div class="ev-judge-row"><button type="button" class="primary" data-ev-save-teach-case="' + escapeHtml(cid) + '"' + (t.saving ? ' disabled' : '') + '>' + (t.saving ? 'Saving' + EV_DOTS : 'Save and try again') + '</button>' +
          '<button type="button" data-ev-cancel-teach-case="' + escapeHtml(cid) + '">Cancel</button>' +
          '<span class="hint">The live agent follows it right away' + (ctx.review ? ', and so does the suggested change' : '') + '.</span></div>' +
      '</div>';
    }

    function caseHtml(answer) {
      return '<article class="ev-case">' +
        '<div class="ev-case-head"><div class="ev-case-title"><strong>Test ' + (i + 1) + '</strong> ' +
          (c.fromRun ? '<button type="button" class="ag-trace-btn" data-ev-case-trace="' + escapeHtml(c.fromRun) + '" title="Its tools give the same replies as in that run">From a run ' + String.fromCharCode(8599) + '</button> ' : '') + pills + '</div>' +
          '<div class="ev-case-actions"><button type="button" data-ev-run-case="' + escapeHtml(cid) + '"' + (res && res.loading ? ' disabled' : '') + '>Try it</button>' +
            '<button type="button" class="ev-x" data-ev-rm-case="' + escapeHtml(cid) + '" title="Remove this test" aria-label="Remove test ' + (i + 1) + '">' + String.fromCharCode(215) + '</button></div></div>' +
        inputHtml + noteHtml + answer +
      '</article>';
    }
  }

  // What someone is typing or has opened, kept across a redraw.
  function captureEvaluateFormState(root, cases) {
    var savedMap = {};
    (cases || []).forEach(function (c) { savedMap[c.id] = caseInputText(c); });
    var newIn = root.querySelector('#evNewCaseInput');
    if (newIn && evalState.addingManual) evalState.newCaseDraft = newIn.value;
    var anywayIn = root.querySelector('#evAnywayReason');
    if (anywayIn && evReviewState()) evalState.anywayDraft = anywayIn.value;
    var answers = root.querySelectorAll('[data-ev-answer]');
    for (var n = 0; n < answers.length; n++) {
      var q = answers[n].getAttribute('data-ev-q');
      if (q) evalState.answerDrafts[q] = answers[n].value;
    }
    var caseIns = root.querySelectorAll('[data-ev-case-in]');
    for (var i = 0; i < caseIns.length; i++) {
      var cid = caseIns[i].getAttribute('data-ev-case-in');
      if (!cid || savedMap[cid] === undefined) continue;
      if (caseIns[i].value !== savedMap[cid]) evalState.caseDrafts[cid] = caseIns[i].value;
      else delete evalState.caseDrafts[cid];
    }
    // Only forms still open: one just saved or cancelled stays closed.
    Object.keys(evalState.openTeach).forEach(function (tcid) {
      var t = evalState.openTeach[tcid];
      var rEl = root.querySelector('[data-ev-rule-case="' + tcid + '"]');
      var pEl = root.querySelector('[data-ev-pref-case="' + tcid + '"]');
      var tgEl = root.querySelector('[data-ev-target-case="' + tcid + '"]');
      if (rEl) t.rule = rEl.value;
      if (pEl) t.pref = pEl.value;
      if (tgEl) t.target = tgEl.value;
    });
    var opened = root.querySelectorAll('[data-ev-open]');
    for (var d = 0; d < opened.length; d++) evalState.openDetails[opened[d].getAttribute('data-ev-open')] = Boolean(opened[d].open);
    var active = document.activeElement;
    if (!active || !root.contains(active)) return null;
    var sel = null;
    if (active.id) sel = '#' + active.id;
    else ['data-ev-case-in', 'data-ev-rule-case', 'data-ev-pref-case', 'data-ev-target-case', 'data-ev-answer'].forEach(function (attr) {
      if (!sel && active.getAttribute(attr)) sel = '[' + attr + '="' + active.getAttribute(attr) + '"]';
    });
    if (!sel) return null;
    return {
      selector: sel,
      start: typeof active.selectionStart === 'number' ? active.selectionStart : null,
      end: typeof active.selectionEnd === 'number' ? active.selectionEnd : null,
    };
  }

  function restoreEvaluateFocus(root, snap) {
    if (!snap || !snap.selector) return;
    var el = root.querySelector(snap.selector);
    if (!el || el.disabled) return;
    el.focus({ preventScroll: true });
    if (snap.start !== null && typeof el.setSelectionRange === 'function') {
      try { el.setSelectionRange(snap.start, snap.end !== null ? snap.end : snap.start); } catch (e) {}
    }
  }

  // What was pressed is gone after publishing or discarding, so its message,
  // at the top, is brought into view.
  function showTop() {
    var top = detail.querySelector('#evBench .ev-status');
    if (top && top.scrollIntoView) top.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function showReview() {
    var card = detail.querySelector('#evReview');
    if (card && card.scrollIntoView) card.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function paintEvaluateBench(name) {
    var root = detail.querySelector('#evBench');
    if (!root) return;
    if (evalPressed) { evalPaintDue = name; return; }
    var a = evalState.auto || {};
    var evals = a.evals || { cases: [], rounds: [] };
    var cases = evals.cases || [];
    var focusSnap = captureEvaluateFormState(root, cases);
    var candidates = a.candidates || [];
    var judgeReady = Boolean(a.judgeView && a.judgeView.judge);
    var runningEval = Boolean(evals.running);
    var ver = (a.versions && a.versions.current) || (a.feedback && a.feedback.version) || null;
    var total = cases.length;
    var rv = evReviewState();
    // With a change to review, how it did; else how the live agent did.
    var review = Boolean(rv && !rv.draftStale);
    var round = (review ? rv.round : (evals.rounds || []).filter(function (r) { return r.mode === 'instructions'; })[0]) || null;
    var ctx = { review: review, round: round || { at: '' }, byCase: {}, ver: ver, shown: {} };
    if (round) round.cases.forEach(function (rc) { ctx.byCase[rc.caseId] = rc; });

    var pausedSchedules = evalState.schedules.filter(function (s) { return s.status === 'paused'; });
    var activeSchedules = evalState.schedules.filter(function (s) { return s.status === 'scheduled'; });
    var showCand = evalState.showCandidates === null ? (total === 0 && candidates.length > 0) : Boolean(evalState.showCandidates);

    var gradHtml = evalState.graduation
      ? '<div class="ev-grad"><div><strong>' + escapeHtml(evalState.graduation.title) + '</strong><p class="hint" style="margin:2px 0 0">' + escapeHtml(evalState.graduation.detail) + '</p></div>' +
          '<button type="button" class="primary" id="evGraduateBtn">Stop asking (allow)</button></div>'
      : '';
    var jobPicker = evalState.jobs.length > 1
      ? '<label class="ev-job"><span class="hint">Job</span> <select id="evJobSelect">' + evalState.jobs.map(function (j) {
          return '<option value="' + escapeHtml(j.id) + '"' + (j.id === evalState.primaryWorkflow ? ' selected' : '') + '>' + escapeHtml(j.title) + '</option>';
        }).join('') + '</select></label>'
      : '';

    var casesHtml = total
      ? cases.map(function (c, i) { return renderCase(c, i, ctx); }).join('')
      : '<div class="ev-empty"><p style="margin:0"><strong>No tests yet.</strong> Add a request this agent should handle well, or pick a past run.</p>' +
          (evalState.seedInputs.length && !(evals.rounds && evals.rounds.length)
            ? '<div><button type="button" id="evImportSeedBtn">Add ' + evCount(evalState.seedInputs.length, 'starter test') + '</button></div>'
            : '') +
        '</div>';

    var manualAddBoxHtml = evalState.addingManual
      ? '<div class="ev-new-case" id="evNewCaseBox"><textarea class="ev-in" id="evNewCaseInput" rows="2" aria-label="New test" placeholder="A realistic message or request' + EV_DOTS + '">' + escapeHtml(evalState.newCaseDraft || '') + '</textarea>' +
          '<div class="ev-judge-row"><button type="button" class="primary" id="evSaveNewCaseBtn">Add test</button><button type="button" id="evCancelNewCaseBtn">Cancel</button></div></div>'
      : '';

    var whyPill = { denied: ['deny', 'Denied'], changed: ['ask', 'Edited'], bad: ['deny', 'Needs work'], asked: ['ask', 'Asked'], failed: ['deny', 'Failed'], typical: ['neutral', 'Typical'] };
    var candHtml = showCand
      ? '<div class="ev-cand-box ev-cand-card">' +
          '<div class="ev-cand-head"><strong>Past runs, last 30 days</strong><span class="hint">Tools give the same replies as in the run.</span></div>' +
          (candidates.length
            ? '<div class="ev-cand-list">' + candidates.map(function (c) {
                var wp = whyPill[c.why] || ['neutral', c.why || 'Run'];
                var meta = [c.version ? ('Version ' + c.version) : '', c.at ? leShell.ago(c.at) : '', c.inputs ? c.inputs : ''].filter(Boolean).join(EV_SEP);
                return '<div class="ev-cand-row"><div class="ev-cand-main">' +
                    '<div class="ev-cand-top"><span class="le-pill ' + wp[0] + '">' + escapeHtml(wp[1]) + '</span><strong>' + escapeHtml(c.detail || 'Past run') + '</strong></div>' +
                    (c.preview ? '<div class="hint">' + escapeHtml(c.preview) + '</div>' : '') + (meta ? '<div class="hint" style="font-size:11.5px">' + escapeHtml(meta) + '</div>' : '') +
                  '</div><div class="ev-cand-side"><button type="button" class="ag-trace-btn" data-ev-case-trace="' + escapeHtml(c.runId) + '">View</button>' +
                    '<button type="button" class="primary" data-ev-add-run="' + escapeHtml(c.runId) + '">Add</button></div></div>';
              }).join('') + '</div>'
            : '<p class="hint" style="margin:0">No other runs in the last 30 days. Use Run now on Setup, a schedule or a webhook, then come back.</p>') +
        '</div>'
      : '';

    // What the last check of the live agent found, in a line.
    var checked = '';
    if (!review && round) {
      var fine = round.cases.filter(function (c) { return !c.error && c.judgment && !c.judgment.judgeError && !(c.judgment.misses || []).length; }).length;
      checked = 'Last check: ' + fine + ' of ' + evCount(round.cases.length, 'answer') + ' followed its instructions.';
    }
    var testsHtml = '<section class="ev-sec" id="evTests">' +
      '<div class="ev-sec-head"><div><h2>Tests <span class="ev-n">' + total + '</span></h2>' +
          '<p class="hint" style="margin:2px 0 0">Requests this agent should handle well. Trying one is safe: it can look things up, but nothing is sent or changed.' + (review ? ' Tests use the suggested change above.' : '') + '</p></div>' +
        '<div class="ev-bar-actions">' + jobPicker +
          (pausedSchedules.length ? '<button type="button" id="evTurnOnBtn">Turn on ' + (pausedSchedules.length === 1 ? 'its schedule' : evCount(pausedSchedules.length, 'schedule')) + '</button>' : (activeSchedules.length ? '<span class="le-pill allow">On a schedule</span>' : '')) +
          '<button type="button" id="evRunLiveEvalBtn"' + (runningEval || !total || !judgeReady || evalState.busy ? ' disabled' : '') + ' title="' + (judgeReady ? 'Another model reads every answer against its instructions' : 'Add a second model under Models first') + '">' + (runningEval ? 'Checking' + EV_DOTS : 'Check answers') + '</button>' +
          '<button type="button"' + (rv ? '' : ' class="primary"') + ' id="evRunAllBtn"' + (evalState.runningAll || !total ? ' disabled' : '') + '>' + (evalState.runningAll ? 'Trying all' + EV_DOTS : 'Try all') + '</button>' +
        '</div></div>' +
      (runningEval ? '<p class="ev-status hint" role="status">' + evProgress() + '</p>' : (evStatusHtml('tests') || (checked ? '<p class="ev-status hint">' + checked + '</p>' : ''))) +
      '<div class="ev-cases">' + casesHtml + '</div>' +
      manualAddBoxHtml +
      '<div class="ev-add-row"><button type="button" id="evAddCaseBtn">+ Add a test</button>' +
        '<button type="button" id="evToggleCandBtn">' + (showCand ? 'Hide past runs' : '+ Add from past runs' + (candidates.length ? ' (' + candidates.length + ')' : '')) + '</button></div>' +
      candHtml +
    '</section>';

    var linksHtml = '<p class="ev-more hint"><a href="/agents/config?agent=' + encodeURIComponent(name) + '&duplicate=1">Duplicate this agent</a><a href="/context">Its work in Context</a><a href="/agents?build=1">Build another agent</a></p>';

    root.innerHTML = (rv && evReviewSaysInside() ? '' : evStatusHtml('review')) + renderWatch(a.feedback && a.feedback.improvement) + gradHtml +
      (rv ? renderReviewSection(rv, ver, judgeReady, total) : '') +
      testsHtml + renderImproveSection(ver, rv) + renderSettingsSection(ver, rv) + linksHtml;

    wireEvaluateBench(name, root, cases, ctx, rv);
    restoreEvaluateFocus(root, focusSnap);
  }

  function wireEvaluateBench(name, root, cases, ctx, rv) {
    var a = evalState.auto || {};
    var wfId = evalState.primaryWorkflow || 'main';
    var wfBase = agentJobBase(name, wfId);
    var agentBase = '/agents/' + encodeURIComponent(name);
    var caseMap = {};
    cases.forEach(function (c) { caseMap[c.id] = c; });
    var on = function (sel, type, fn) {
      var els = root.querySelectorAll(sel);
      for (var i = 0; i < els.length; i++) els[i].addEventListener(type, fn);
    };
    // Does something, then shows how it went in that part of the page.
    var act = function (at, working, promise, done, busy) {
      if (busy) evalState.busy = busy;
      evSay(at, working);
      paintEvaluateBench(name);
      return promise().then(function (body) {
        if (currentName !== name) return null;
        if (busy) evalState.busy = '';
        evSay(at, typeof done === 'function' ? done(body) : done);
        return refreshAutoImprove(name).then(function () { return body; });
      }).catch(function (err) {
        if (currentName !== name) return null;
        if (busy) evalState.busy = '';
        evSay(at, (err && err.message) || 'That did not work. Try again.', true);
        paintEvaluateBench(name);
        return null;
      });
    };

    on('#evJobSelect', 'change', function () {
      loadEvaluateTab(name, this.value);
    });

    // ---- Review this change ----
    var checkDraft = function () {
      return evSend('POST', wfBase + '/evals/run', { draft: true }, 'The check could not start')
        .then(function () { return { ok: true }; })
        .catch(function (err) { return { judgeErr: (err && err.message) || 'the check could not start' }; });
    };
    // Saves a suggestion as the draft, with why, then checks it on the tests.
    var saveSuggestion = function (s, extraOpen) {
      var nextSkills = Array.isArray(s.skillEdits) ? s.skillEdits : [];
      var fromInstr = (s.from && s.from.instructions) || '';
      var instrChanged = Boolean(s.instructions && String(s.instructions).trim() !== String(fromInstr).trim());
      if (!instrChanged && !nextSkills.length && !s.toolList) return Promise.resolve(null);
      var tools = (s.addTools || []).map(function (t) { return { what: 'Offer it the tool ' + t.name, why: t.why }; })
        .concat((s.removeTools || []).map(function (t) { return { what: 'Stop offering it the tool ' + t.name, why: t.why }; }));
      var body = { suggestion: { summary: s.summary, changes: (s.changes || []).concat(tools), open: s.open || extraOpen || [] } };
      if (s.replacesDraft) body.replace = true;
      if (instrChanged) body.instructions = s.instructions;
      if (nextSkills.length) body.skillEdits = nextSkills;
      if (s.toolList) body.allowedTools = s.toolList;
      return evSend('PUT', wfBase + '/draft', body, 'The suggestion could not be saved');
    };

    // Suggests a fix from feedback. The open draft stays until there's a new
    // one: nothing is thrown away when there turns out to be no suggestion.
    var suggest = function (at, busy, answers) {
      var added = 0;
      evalState.busy = busy;
      evSay(at, answers ? 'Updating the change with your answers' + EV_DOTS : 'Reading the feedback and writing a fix. This can take a minute' + EV_DOTS);
      paintEvaluateBench(name);
      return evSend('POST', wfBase + '/improve', answers ? { answers: answers } : {}, 'No fix could be suggested')
        .then(function (s) {
          var ec = s.evalCases;
          var suggestedRunIds = Array.isArray(ec) ? ec : (ec ? [].concat(ec.flagged || [], ec.good || []) : []);
          return saveSuggestion(s).then(function (saved) {
            if (!saved) return { none: s.summary || 'No change was needed from the feedback so far.' };
            var have = {};
            cases.forEach(function (c) { if (c.fromRun) have[c.fromRun] = true; });
            // The runs it learned from become tests, so the fix is checked on them.
            var chain = Promise.resolve();
            suggestedRunIds.filter(function (rid) { return rid && !have[rid]; }).forEach(function (rid) {
              chain = chain.then(function () {
                return evSend('POST', wfBase + '/evals/cases', { runId: rid, auto: true }, '').then(function () { added++; }).catch(function () {});
              });
            });
            return chain.then(function () { return cases.length + added ? checkDraft() : { ok: true }; });
          });
        })
        .then(function (out) {
          if (currentName !== name) return;
          evalState.busy = '';
          if (out.none) evSay(at, out.none);
          else if (out.judgeErr) evSay('review', 'The change is saved, but it could not be checked: ' + out.judgeErr, true);
          else evSay('review', 'A change is ready to review.' + (added ? ' ' + evCount(added, 'run') + ' it learned from ' + (added === 1 ? 'is' : 'are') + ' now in your tests.' : ''));
          return refreshAutoImprove(name).then(function () { if (!out.none) showReview(); });
        })
        .catch(function (err) {
          if (currentName !== name) return;
          evalState.busy = '';
          evSay(at, (err && err.message) || 'No fix could be suggested', true);
          paintEvaluateBench(name);
        });
    };
    on('#evSuggestBtn', 'click', function () { suggest('improve', 'suggest'); });
    on('#evAgainBtn', 'click', function () { suggest('review', 'suggest'); });
    on('#evRateStaleRuns', 'click', function () { if (typeof switchTab === 'function') switchTab('runs'); });
    var runRebase = function (resolutions) {
      if (evalState.busy) return;
      evalState.busy = 'rebase';
      evSay('review', 'Updating change' + EV_DOTS);
      paintEvaluateBench(name);
      evSend('POST', wfBase + '/draft/rebase', resolutions ? { resolutions: resolutions } : {}, 'Could not update the change')
        .then(function (out) {
          if (currentName !== name) return;
          evalState.busy = '';
          if (out && out.status === 'conflicts') {
            evalState.rebaseConflicts = out.conflicts || [];
            evalState.rebaseChoices = {};
            evSay('review', '');
            paintEvaluateBench(name);
            return;
          }
          evalState.rebaseConflicts = null;
          evalState.rebaseChoices = {};
          if (out && out.status === 'already_included') {
            evSay('review', 'Version ' + (out.current || '') + ' already includes this change. The outdated draft was cleared.');
            return refreshAutoImprove(name);
          }
          var vText = out && out.current ? 'v' + out.current : 'the live version';
          if (out && out.judgeErr) evSay('review', 'Updated to ' + vText + ', but tests could not start: ' + out.judgeErr, true);
          else evSay('review', 'Updated to ' + vText + (out && out.checked ? ' and checking answers' + EV_DOTS : '.'));
          return refreshAutoImprove(name).then(showReview);
        })
        .catch(function (err) {
          if (currentName !== name) return;
          evalState.busy = '';
          evSay('review', (err && err.message) || 'Could not update the change', true);
          paintEvaluateBench(name);
        });
    };
    on('#evRebaseBtn', 'click', function () { runRebase(); });
    on('[data-ev-conflict]', 'change', function () {
      var cid = this.getAttribute('data-ev-conflict');
      if (cid) evalState.rebaseChoices[cid] = this.value;
      paintEvaluateBench(name);
    });
    on('#evApplyRebaseBtn', 'click', function () {
      var list = evalState.rebaseConflicts || [];
      var missing = list.some(function (cf) { return !evalState.rebaseChoices[cf.id]; });
      if (missing) {
        evSay('review', 'Choose what to keep for each conflicting part first.', true);
        paintEvaluateBench(name);
        return;
      }
      runRebase(evalState.rebaseChoices);
    });
    on('#evCancelRebaseBtn', 'click', function () {
      evalState.rebaseConflicts = null;
      evalState.rebaseChoices = {};
      evSay('review', '');
      paintEvaluateBench(name);
    });
    on('#evAnswerBtn', 'click', function () {
      captureEvaluateFormState(root, cases);
      var open = (rv && rv.draft.suggestion && rv.draft.suggestion.open) || [];
      var answers = open.map(function (q) { return { question: q, answer: String(evalState.answerDrafts[q] || '').trim() }; }).filter(function (x) { return x.answer; });
      if (!answers.length) { evSay('review', 'Write an answer first.', true); paintEvaluateBench(name); return; }
      suggest('review', 'answers', answers);
    });

    on('#evRefineBtn', 'click', function () {
      act('review', 'Fixing what the tests found' + EV_DOTS, function () {
        return evSend('POST', wfBase + '/evals/improve', {}, 'It could not be fixed from the tests').then(function (s) {
          return saveSuggestion(s, (rv.draft.suggestion && rv.draft.suggestion.open) || []).then(function (saved) {
            return saved ? checkDraft() : { none: s.summary || 'There was nothing more to fix.' };
          });
        });
      }, function (out) { return out.none || (out.judgeErr ? 'The change is updated, but it could not be checked: ' + out.judgeErr : 'The change is updated.'); }, 'refine');
    });

    var check = function (draft, at) {
      return function () {
        act(at, 'Starting' + EV_DOTS, function () { return evSend('POST', wfBase + '/evals/run', { draft: draft }, 'The check could not start'); }, '');
      };
    };
    on('#evRejudgeBtn', 'click', check(true, 'review'));

    on('#evPublishBtn', 'click', function () {
      var anywayEl = root.querySelector('#evAnywayReason');
      var reason = anywayEl ? anywayEl.value.trim() : '';
      if (anywayEl && !reason) {
        evSay('review', 'Say why you want to publish it anyway.', true);
        paintEvaluateBench(name);
        var focusAnyway = root.querySelector('#evAnywayReason');
        if (focusAnyway) focusAnyway.focus();
        return;
      }
      var s = rv.draft.suggestion;
      var body = {};
      if (s || rv.draft.savedBy === 'Self-Improve') body.note = 'Self-Improve' + (s && s.changes.length ? ': ' + s.changes.map(function (c) { return c.what; }).join('; ') : '');
      if (reason) body.anyway = reason;
      act('review', '', function () { return evSend('POST', wfBase + '/publish', body, 'It could not be published'); }, function (out) {
        evalState.anywayDraft = '';
        evalState.answerDrafts = {};
        evalState.results = {};
        refreshOverviewPanel(name);
        return 'Published' + (out.version ? '. Version ' + out.version + ' is live now.' : ' and live now.');
      }, 'publish').then(showTop);
    });

    on('#evDiscardBtn', 'click', function () {
      act('review', '', function () { return evSend('DELETE', wfBase + '/draft', undefined, 'It could not be discarded'); }, function () {
        evalState.anywayDraft = '';
        evalState.answerDrafts = {};
        evalState.results = {};
        evalState.rebaseConflicts = null;
        evalState.rebaseChoices = {};
        return 'Discarded. The live agent stays as it is.';
      }, 'discard').then(showTop);
    });

    on('#evRollbackBtn', 'click', function () {
      act('review', 'Going back' + EV_DOTS, function () { return evSend('POST', wfBase + '/rollback', {}, 'It could not go back'); }, function (out) {
        refreshOverviewPanel(name);
        return 'Version ' + out.to + ' is live again.';
      }, 'rollback');
    });
    on('#evKeepBtn', 'click', function () {
      act('review', '', function () { return evSend('DELETE', wfBase + '/improvement', undefined, 'That did not work'); }, 'Kept.');
    });

    // ---- Tests ----
    on('#evRunLiveEvalBtn', 'click', check(ctx.review, 'tests'));
    on('#evToggleCandBtn', 'click', function () {
      evalState.showCandidates = !(evalState.showCandidates === null ? (cases.length === 0 && (a.candidates || []).length > 0) : evalState.showCandidates);
      paintEvaluateBench(name);
    });
    on('#evAddCaseBtn', 'click', function () {
      evalState.addingManual = true;
      paintEvaluateBench(name);
      var ta = root.querySelector('#evNewCaseInput');
      if (ta) ta.focus();
    });
    on('#evCancelNewCaseBtn', 'click', function () {
      evalState.addingManual = false;
      evalState.newCaseDraft = '';
      paintEvaluateBench(name);
    });
    on('#evSaveNewCaseBtn', 'click', function () {
      var ta = root.querySelector('#evNewCaseInput');
      var txt = ta.value.trim();
      if (!txt) { ta.focus(); return; }
      act('tests', 'Adding' + EV_DOTS, function () { return evSend('POST', wfBase + '/evals/cases', { params: { input: txt } }, 'The test could not be added'); }, function () {
        evalState.addingManual = false;
        evalState.newCaseDraft = '';
        return 'Test added.';
      });
    });
    on('#evImportSeedBtn', 'click', function () {
      act('tests', 'Adding' + EV_DOTS, function () {
        return evalState.seedInputs.reduce(function (chain, inp) {
          return chain.then(function () { return evSend('POST', wfBase + '/evals/cases', { params: { input: inp } }, 'A test could not be added'); });
        }, Promise.resolve());
      }, '');
    });
    on('[data-ev-add-run]', 'click', function () {
      var runId = this.getAttribute('data-ev-add-run');
      evalState.showCandidates = true;
      act('tests', 'Adding' + EV_DOTS, function () { return evSend('POST', wfBase + '/evals/cases', { runId: runId }, 'The run could not be added'); }, 'Run added to your tests.');
    });
    on('[data-ev-rm-case]', 'click', function () {
      var cid = this.getAttribute('data-ev-rm-case');
      act('tests', '', function () { return evSend('DELETE', wfBase + '/evals/cases/' + encodeURIComponent(cid), undefined, 'The test could not be removed'); }, function () {
        delete evalState.results[cid];
        delete evalState.openTeach[cid];
        return 'Test removed.';
      });
    });
    on('[data-ev-case-trace]', 'click', function () {
      var rid = this.getAttribute('data-ev-case-trace');
      if (rid && typeof openAgentRunTrace === 'function') openAgentRunTrace(name, rid, wfId);
    });

    // A request is saved once it's changed. Only its own test redraws state.
    on('[data-ev-case-in]', 'change', function () {
      var cid = this.getAttribute('data-ev-case-in');
      var val = String(this.value || '').trim();
      if (!cid || !val) return;
      evSend('PUT', wfBase + '/evals/cases/' + encodeURIComponent(cid), { params: { input: val } }, 'The test could not be saved')
        .then(function () {
          if (currentName !== name) return;
          // Being tried with the new text already: its answer still counts.
          if (evalState.results[cid] && !evalState.results[cid].loading) delete evalState.results[cid];
          return refreshAutoImprove(name);
        })
        .catch(function (err) {
          evSay('tests', err.message, true);
          paintEvaluateBench(name);
        });
    });

    var typed = function (cid) {
      var ta = root.querySelector('[data-ev-case-in="' + cid + '"]');
      return ta ? ta.value : undefined;
    };
    on('[data-ev-run-case]', 'click', function () {
      var cid = this.getAttribute('data-ev-run-case');
      delete evalState.openTeach[cid];
      runOneDryRunCase(name, caseMap[cid], typed(cid));
    });
    on('#evRunAllBtn', 'click', function () {
      if (evalState.runningAll || !cases.length) return;
      evalState.runningAll = true;
      evSay('tests', '');
      var todo = cases.map(function (c) { return { c: c, text: typed(c.id) }; });
      paintEvaluateBench(name);
      todo.reduce(function (chain, t) {
        return chain.then(function () { return currentName === name ? runOneDryRunCase(name, t.c, t.text) : null; });
      }, Promise.resolve()).then(function () {
        if (currentName !== name) return;
        evalState.runningAll = false;
        paintEvaluateBench(name);
      });
    });

    on('#evGraduateBtn', 'click', function () {
      act('review', '', function () { return evSend('POST', '/agents/graduate', { agent: name, tool: evalState.graduation.tool || undefined }, 'That did not work'); }, function () {
        evalState.graduation = null;
        refreshActauthDependentPanels(name);
        return 'It no longer asks first for that.';
      });
    });
    on('#evTurnOnBtn', 'click', function () {
      act('tests', 'Turning on' + EV_DOTS, function () {
        return evSend('POST', agentBase + '/evaluate/teach', { verdict: 'good', turnOn: true, workflowId: evalState.primaryWorkflow }, 'The schedule could not be turned on');
      }, '').then(function (ok) { if (ok) loadEvaluateTab(name, evalState.primaryWorkflow, 'Its schedule is on.'); });
    });

    on('[data-ev-good-case]', 'click', function () {
      var cid = this.getAttribute('data-ev-good-case');
      var shown = ctx.shown[cid] || {};
      act('tests', '', function () {
        return evSend('POST', agentBase + '/evaluate/teach', { caseId: cid, verdict: 'good', output: shown.output, testedDraft: Boolean(shown.draft), workflowId: evalState.primaryWorkflow }, 'It could not be saved');
      }, function () { delete evalState.openTeach[cid]; return ''; });
    });
    on('[data-ev-edit-case]', 'click', function () {
      var cid = this.getAttribute('data-ev-edit-case');
      if (evalState.openTeach[cid]) { delete evalState.openTeach[cid]; paintEvaluateBench(name); return; }
      var res = evalState.results[cid] || {};
      var known = evalState.skills.map(function (s) { return s.id; });
      var used = (res.skillsLoaded || []).filter(function (s) { return known.indexOf(s) >= 0; })[0] || '';
      var output = (ctx.shown[cid] || {}).output || '';
      evalState.openTeach[cid] = { rule: '', pref: output, output: output, target: used };
      paintEvaluateBench(name);
      var rule = root.querySelector('[data-ev-rule-case="' + cid + '"]');
      if (rule) rule.focus();
    });
    on('[data-ev-cancel-teach-case]', 'click', function () {
      delete evalState.openTeach[this.getAttribute('data-ev-cancel-teach-case')];
      paintEvaluateBench(name);
    });
    on('[data-ev-save-teach-case]', 'click', function () {
      var cid = this.getAttribute('data-ev-save-teach-case');
      var c = caseMap[cid];
      var t = evalState.openTeach[cid];
      if (!t || t.saving) return;
      captureEvaluateFormState(root, cases);
      var rule = t.rule.trim();
      // Left as it was, the answer isn't an example of a better one.
      var better = t.pref.trim() === t.output.trim() ? '' : t.pref.trim();
      if (!rule && !better) { t.error = 'Say what it should do differently first.'; paintEvaluateBench(name); return; }
      t.error = '';
      t.saving = true;
      paintEvaluateBench(name);
      var payload = { caseId: cid, input: caseInputText(c), verdict: 'edit', rule: rule, editedOutput: better, output: t.output, workflowId: evalState.primaryWorkflow };
      if (t.target) payload.skillId = t.target;
      var text = typed(cid);
      evSend('POST', agentBase + '/evaluate/teach', payload, 'It could not be saved')
        .then(function () {
          if (currentName !== name) return;
          delete evalState.openTeach[cid];
          refreshOverviewPanel(name);
          evSay('tests', 'Saved. The live agent follows it from now on.');
          var again = runOneDryRunCase(name, c, text);
          refreshAutoImprove(name);
          return again;
        })
        .catch(function (err) {
          if (evalState.openTeach[cid]) { t.saving = false; t.error = err.message || 'It could not be saved'; }
          paintEvaluateBench(name);
        });
    });

    // ---- Improve from feedback ----
    on('#evRateRuns', 'click', function (ev) { ev.preventDefault(); switchTab('runs'); });

    // ---- Settings ----
    var aiToggle = root.querySelector('#evAiToggle');
    var aiCad = root.querySelector('#evAiCadence');
    var apToggle = root.querySelector('#evApToggle');
    var saveAuto = function () {
      var payload = { autoImprove: Boolean(aiToggle.checked), cadence: aiCad.value === 'continuous' ? 'continuous' : 'weekly', autoPublish: Boolean(aiToggle.checked && apToggle.checked) };
      evSend('PUT', wfBase + (wfId === 'main' ? '/auto-improve' : '/nudges'), payload, 'The setting could not be saved')
        .then(function () { evSay('settings', 'Saved.'); return refreshAutoImprove(name); })
        .catch(function (err) { evSay('settings', err.message, true); return refreshAutoImprove(name); });
    };
    on('#evAiToggle', 'change', saveAuto);
    on('#evAiCadence', 'change', saveAuto);
    on('#evApToggle', 'change', saveAuto);
    on('#evJudgeSelect', 'change', function () {
      var val = String(this.value || '').trim();
      var sep = val.indexOf('::');
      evSend('PUT', wfBase + '/evals/settings', { judge: sep > 0 ? { provider: val.slice(0, sep), model: val.slice(sep + 2) } : null }, 'The model could not be saved')
        .then(function () { evSay('settings', 'Saved.'); return refreshAutoImprove(name); })
        .catch(function (err) { evSay('settings', err.message, true); return refreshAutoImprove(name); });
    });
    // An earlier version comes back as a change to review, not straight away.
    on('[data-ev-restore]', 'click', function () {
      var number = this.getAttribute('data-ev-restore');
      act('settings', '', function () { return evSend('POST', wfBase + '/versions/' + number + '/restore', {}, 'It could not be restored'); }, function (view) {
        return (view.changes || []).length ? '' : 'Version ' + number + ' is the same as what is live.';
      }).then(function (view) {
        if (view && (view.changes || []).length) { evSay('review', 'Version ' + number + ' is ready to review below.'); paintEvaluateBench(name); showReview(); }
      });
    });
  }
`
