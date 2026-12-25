// Unified Evaluate & Self-Improve tab on /agents/config?agent=<name>&tab=evaluate:
// 1) Unified Eval Cases list (manual cases + historical runs with tool-call replay):
//    every case supports both interactive Safe Dry-Run & Teach (saving rules to
//    the matching Skill or systemPrompt) AND automated LLM Judge scoring.
// 2) Self-Improve Engine: Auto-Improve, Auto-Publish + Auto-Rollback,
//    LLM Judge model picker, candidate prompt & Skill drafts, and versions.
// Inline script convention: plain string concatenation, ZERO backslashes.
export const evaluateScript: string = `  // ---- Unified Evaluate & Self-Improve tab ----
  var evalLoadedFor = null;
  var evalPollTimer = null;
  var evalState = {
    seedInputs: [],
    results: {},
    passed: {},
    schedules: [],
    graduation: null,
    primaryWorkflow: 'main',
    jobs: [],
    skills: [],
    auto: null,
    autoBusy: false,
    autoStatus: '',
    autoErr: '',
    showCandidates: null,
    addingManual: false,
    newCaseDraft: '',
    anywayDraft: '',
    caseDrafts: {},
    openTeach: {},
    loading: false,
    runningAll: false,
  };

  function renderEvaluatePlaceholder() {
    return '<div class="ev-bench" id="evBench"><p class="hint">Loading Evaluate &amp; Self-Improve' + String.fromCharCode(8230) + '</p></div>';
  }

  function clearEvalPoll() {
    if (evalPollTimer) { clearTimeout(evalPollTimer); evalPollTimer = null; }
  }

  function agentJobBase(name, jobId) {
    if (!jobId || jobId === 'main') return '/agents/' + encodeURIComponent(name);
    return '/agents/' + encodeURIComponent(name) + '/workflows/' + encodeURIComponent(jobId);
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
    var DOT = ' ' + String.fromCharCode(183) + ' ';
    if (!keys.length) return '(default scheduled/triggered run — no extra inputs)';
    if (keys.length === 1 && keys[0] === 'input') return String(params.input || '');
    return keys.map(function (k) { return k + ': ' + String(params[k] || ''); }).join(DOT);
  }

  function fetchAgentAutoImproveData(name, jobId) {
    var base = agentJobBase(name, jobId);
    var jobUrl = (!jobId || jobId === 'main')
      ? ('/agents/' + encodeURIComponent(name) + '/job')
      : ('/agents/' + encodeURIComponent(name) + '/workflows');
    return Promise.all([
      fetch(jobUrl, { headers: { accept: 'application/json' } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      fetch(base + '/feedback', { headers: { accept: 'application/json' } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      fetch(base + '/draft', { headers: { accept: 'application/json' } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      fetch(base + '/evals', { headers: { accept: 'application/json' } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      fetch(base + '/versions', { headers: { accept: 'application/json' } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      fetch(base + '/evals/candidates', { headers: { accept: 'application/json' } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      fetch(base + '/evals/judge', { headers: { accept: 'application/json' } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
    ]).then(function (all) {
      var job = null;
      if (all[0] && all[0].job) {
        job = all[0].job;
      } else {
        var wfList = (all[0] && all[0].workflows) || [];
        job = wfList.filter(function (w) { return w.id === jobId; })[0] || null;
      }
      var rawN = (all[0] && all[0].autoImprove) || (job && job.improveNudges);
      var nudges = {
        autoImprove: rawN && rawN.autoImprove !== undefined ? Boolean(rawN.autoImprove) : true,
        cadence: rawN && rawN.cadence === 'continuous' ? 'continuous' : 'weekly',
        autoPublish: Boolean(rawN && rawN.autoPublish),
      };
      return {
        wfId: jobId,
        workflow: job,
        nudges: nudges,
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
      if (currentName !== name) return;
      evalState.auto = autoData;
      paintEvaluateBench(name);
      clearEvalPoll();
      if (autoData.evals && autoData.evals.running) {
        evalPollTimer = setTimeout(function () {
          if (currentName === name && currentTab === 'evaluate') refreshAutoImprove(name);
        }, 2500);
      }
    });
  }

  function loadEvaluateTab(name, jobOverride) {
    var root = detail.querySelector('#evBench');
    if (!root) return;
    clearEvalPoll();
    evalLoadedFor = name;
    evalState = {
      seedInputs: [],
      results: {},
      passed: {},
      schedules: [],
        graduation: null,
      primaryWorkflow: jobOverride || 'main',
      jobs: [],
      skills: [],
      auto: null,
      autoBusy: false,
      autoStatus: '',
      autoErr: '',
      showCandidates: null,
      addingManual: false,
      newCaseDraft: '',
      anywayDraft: '',
      caseDrafts: {},
      openTeach: {},
      loading: true,
      runningAll: false,
    };
    root.innerHTML = '<p class="hint">Loading Evaluate &amp; Self-Improve' + String.fromCharCode(8230) + '</p>';
    fetch('/agents/' + encodeURIComponent(name) + '/eval-seed', { headers: { accept: 'application/json' } })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (currentName !== name) return;
        if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not load Evaluate tab');
        var d = res.body || {};
        evalState.seedInputs = (d.seed && Array.isArray(d.seed.inputs)) ? d.seed.inputs.filter(function (s) { return String(s || '').trim(); }) : [];
        evalState.schedules = d.schedules || [];
        evalState.graduation = d.graduation || null;
        evalState.primaryWorkflow = jobOverride || d.primaryWorkflow || 'main';
        evalState.jobs = d.jobs || [];
        evalState.skills = d.skills || [];
        evalState.loading = false;
        return refreshAutoImprove(name);
      })
      .catch(function (err) {
        if (currentName !== name) return;
        root.innerHTML = '<p class="error">' + escapeHtml(err.message || 'Could not load Evaluate tab') + '</p>';
      });
  }

  function runOneDryRunCase(name, evalCase, overrideInput) {
    if (!evalCase) return Promise.resolve();
    var cid = evalCase.id;
    var input = overrideInput !== undefined ? String(overrideInput || '').trim() : caseInputText(evalCase).trim();
    if (!input && !evalCase.fromRun) return Promise.resolve();
    evalState.results[cid] = { loading: true };
    paintEvaluateBench(name);
    var payload = {
      input: input,
      params: evalCase.params || {},
      workflowId: evalState.primaryWorkflow,
    };
    if (evalCase.fromRun) payload.fromRun = evalCase.fromRun;
    return fetch('/agents/' + encodeURIComponent(name) + '/evaluate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (currentName !== name) return;
        if (!res.ok) throw new Error((res.body && res.body.error) || 'Dry-run failed');
        evalState.results[cid] = {
          loading: false,
          output: res.body.output || '',
          toolsCalled: res.body.toolsCalled || [],
          skillsLoaded: res.body.skillsLoaded || [],
          testedDraft: Boolean(res.body.testedDraft),
          simulatedWrites: res.body.simulatedWrites || [],
        };
        paintEvaluateBench(name);
      })
      .catch(function (err) {
        if (currentName !== name) return;
        evalState.results[cid] = { loading: false, error: err.message || 'Dry-run failed' };
        paintEvaluateBench(name);
      });
  }

  function renderAutoImproveSection(name) {
    var a = evalState.auto;
    if (!a) return '<section class="ev-auto"><p class="hint" style="margin:0">Loading Self-Improve status' + String.fromCharCode(8230) + '</p></section>';
    var n = a.nudges || { autoImprove: true, cadence: 'weekly', autoPublish: false };
    var fb = a.feedback || {};
    var items = fb.items || [];
    var goodN = items.filter(function (x) { return x.verdict === 'good'; }).length;
    var badN = items.filter(function (x) { return x.verdict === 'bad'; }).length;
    var editN = items.filter(function (x) { return x.edit && x.edit !== 'none'; }).length;
    var readiness = fb.readiness || {};
    var ver = (a.versions && a.versions.current) || fb.version || null;
    var versions = (a.versions && a.versions.versions) || [];
    var draft = a.draftView && a.draftView.draft;
    var draftChanges = (a.draftView && a.draftView.changes) || [];
    var draftStale = Boolean(a.draftView && a.draftView.stale);
    var draftEval = (a.draftView && a.draftView.evaluation) || null;
    var evals = a.evals || { cases: [], rounds: [] };
    var runningEval = Boolean(evals.running);
    var jv = a.judgeView || { judge: null, chosen: null, options: [] };
    var DOT = ' ' + String.fromCharCode(183) + ' ';
    var statePill = n.autoImprove
      ? '<span class="le-pill accent">On' + DOT + (n.cadence === 'continuous' ? 'Continuous' : 'Weekly') + '</span>'
      : '<span class="le-pill neutral">Off</span>';
    var verPill = ver ? '<span class="le-pill neutral">v' + ver + '</span>' : '';
    var jobPicker = evalState.jobs.length > 1
      ? '<select id="evJobSelect" aria-label="Job to evaluate" style="height:30px;font-size:12.5px">' +
          evalState.jobs.map(function (j) {
            return '<option value="' + escapeHtml(j.id) + '"' + (j.id === evalState.primaryWorkflow ? ' selected' : '') + '>' + escapeHtml(j.title) + '</option>';
          }).join('') +
        '</select>'
      : '';

    // LLM Judge Model selector
    var chosenVal = (jv.chosen && jv.chosen.provider && jv.chosen.model)
      ? (jv.chosen.provider + '::' + jv.chosen.model)
      : '';
    var autoLabel = (!jv.chosen && jv.judge)
      ? ('Auto (' + jv.judge.provider + ' / ' + jv.judge.model + ')')
      : 'Auto (different provider)';
    var judgeOptsHtml = '<option value=""' + (!chosenVal ? ' selected' : '') + '>' + escapeHtml(autoLabel) + '</option>';
    (jv.options || []).forEach(function (grp) {
      var list = (grp && Array.isArray(grp.models)) ? grp.models : [];
      if (!list.length) return;
      judgeOptsHtml += '<optgroup label="' + escapeHtml(grp.provider) + '">' +
        list.map(function (m) {
          var v = grp.provider + '::' + m;
          return '<option value="' + escapeHtml(v) + '"' + (chosenVal === v ? ' selected' : '') + '>' + escapeHtml(grp.provider + ' / ' + m) + '</option>';
        }).join('') +
      '</optgroup>';
    });
    var judgeHintHtml = jv.judge
      ? '<span class="hint">' +
          (jv.judge.why === 'other_provider'
            ? 'Auto-picked a different provider from the agent so models don' + String.fromCharCode(8217) + 't grade themselves.'
            : (jv.judge.why === 'same_provider'
                ? 'Using another model on the same provider (add a second provider under Models for cross-provider judging).'
                : 'Pinned judge model for this agent.')) +
        '</span>'
      : '<span class="hint">No judge model ready. <a href="/config?section=models">Add a model key under Models</a> to enable LLM Judge.</span>';

    var watchHtml = '';
    if (fb.improvement) {
      var imp = fb.improvement;
      var wCls = imp.status === 'regressed' ? ' is-regressed' : (imp.status === 'improved' ? ' is-improved' : '');
      watchHtml = '<div class="ev-watch' + wCls + '">' +
        '<div><strong>Self-Improve Watch (' + escapeHtml(imp.status || 'watching') + ')</strong>' +
          '<p class="hint" style="margin:2px 0 0">' + escapeHtml(imp.text || '') + '</p></div>' +
        '<button type="button" id="evRollbackBtn">Restore previous version</button>' +
      '</div>';
    }

    var draftHtml = '';
    var hasDraftInstr = Boolean(draft && draft.fields && draft.fields.instructions !== undefined);
    var draftSkillIds = (draft && draft.skills) ? Object.keys(draft.skills).sort() : [];
    if (draft && (hasDraftInstr || draftSkillIds.length > 0 || draftChanges.length > 0)) {
      var latestCompare = (evals.rounds || []).filter(function (r) {
        return r.mode === 'compare' && r.draft && r.draft.savedAt === draft.savedAt;
      })[0];
      var evalStateName = draftEval && draftEval.state ? draftEval.state : '';
      var evalNeedsRerun = evalStateName === 'stale' || evalStateName === 'untested';
      var judgeHtml = '';
      var hasBad = evalStateName === 'broken' || evalStateName === 'unjudged';
      var canRefine = false;
      var judgePending = runningEval;
      if (judgePending) {
        judgeHtml = '<p class="hint" style="margin:0">Running LLM Judge against ' + (evals.cases || []).length + ' eval case' + ((evals.cases || []).length === 1 ? '' : 's') + String.fromCharCode(8230) + '</p>';
      } else if (evalStateName === 'stale' && (evals.cases || []).length) {
        judgeHtml = '<p class="hint" style="margin:0">Evaluation is out of date (cases or the live agent changed). Click <strong>Run LLM Judge</strong> to evaluate this draft again before publishing.</p>';
      } else if (latestCompare && latestCompare.cases && latestCompare.cases.length) {
        var counts = { better: 0, same: 0, worse: 0, mixed: 0, err: 0 };
        var rowsHtml = latestCompare.cases.map(function (c) {
          var v = c.judgment && !c.judgment.judgeError ? c.judgment.verdict : 'err';
          counts[v] = (counts[v] || 0) + 1;
          if (v === 'worse' || v === 'mixed' || v === 'err') hasBad = true;
          if (c.judgment && (v === 'worse' || v === 'mixed' || (c.judgment.misses && c.judgment.misses.length) || (c.judgment.change && (c.judgment.change.result === 'didnt' || c.judgment.change.result === 'partly')))) {
            canRefine = true;
          }
          var cls = v === 'better' ? 'allow' : (v === 'same' ? 'neutral' : 'deny');
          var reason = (c.judgment && (c.judgment.summary || c.judgment.reason || (c.judgment.judgeError ? 'Judge error' : ''))) || '';
          return '<div class="ev-judge-item"><span class="le-pill ' + cls + '">' + escapeHtml(v) + '</span><span>' + escapeHtml(reason || 'Judged case ' + c.caseId) + '</span></div>';
        }).join('');
        judgeHtml = '<div class="ev-auto-stats">' +
          '<span class="le-pill allow">' + counts.better + ' better</span>' +
          '<span class="le-pill neutral">' + counts.same + ' same</span>' +
          (counts.worse ? '<span class="le-pill deny">' + counts.worse + ' worse</span>' : '') +
          (counts.mixed ? '<span class="le-pill ask">' + counts.mixed + ' mixed</span>' : '') +
          (counts.err ? '<span class="le-pill deny">' + counts.err + ' unjudged</span>' : '') +
        '</div><div class="ev-judge-list">' + rowsHtml + '</div>';
      } else if ((evals.cases || []).length) {
        judgeHtml = '<p class="hint" style="margin:0">Not judged yet. Click <strong>Run LLM Judge</strong> to score this candidate against your ' + evals.cases.length + ' eval case' + (evals.cases.length === 1 ? '' : 's') + ' before publishing.</p>';
      } else {
        judgeHtml = '<p class="hint" style="margin:0">No eval cases saved yet ' + String.fromCharCode(8212) + ' review the rewrite below and publish, or add an eval case above first.</p>';
      }

      var staleBannerHtml = draftStale
        ? '<p class="error" style="margin:0">Live agent changed since this draft was created' +
            (draft.basedOn && ver ? ' (v' + draft.basedOn + ' ' + String.fromCharCode(8594) + ' v' + ver + ')' : '') +
            '. Publishing is disabled so newer live edits aren' + String.fromCharCode(8217) + 't overwritten ' + String.fromCharCode(8212) + ' discard and re-suggest from the current live version.</p>'
        : '';

      var changesSummary = draftChanges.length
        ? '<p class="hint" style="margin:0">Changed: ' + escapeHtml(draftChanges.map(function (c) {
            var f = c.field || c.summary || 'instructions';
            return f.indexOf('skill:') === 0 ? ('Skill ' + f.slice(6)) : f;
          }).join(', ')) + '</p>'
        : '';

      var draftBlocksHtml = '';
      if (hasDraftInstr) {
        draftBlocksHtml += '<div class="ev-draft-block">' +
          '<div class="ev-draft-label">System prompt</div>' +
          '<pre class="ev-draft-pre">' + escapeHtml(draft.fields.instructions || '') + '</pre>' +
        '</div>';
      }
      draftSkillIds.forEach(function (sid) {
        var sk = draft.skills[sid] || {};
        draftBlocksHtml += '<div class="ev-draft-block">' +
          '<div class="ev-draft-label">Skill: <code>' + escapeHtml(sid) + '</code>' +
            (sk.description ? ' <span class="hint">' + String.fromCharCode(8212) + ' ' + escapeHtml(sk.description) + '</span>' : '') +
          '</div>' +
          '<pre class="ev-draft-pre">' + escapeHtml(sk.body || '') + '</pre>' +
        '</div>';
      });

      var pubDisabled = judgePending || draftStale || evalNeedsRerun;
      draftHtml = '<div class="ev-draft">' +
        '<div class="ev-draft-head">' +
          '<div><strong>Candidate improvement draft</strong> <span class="hint">by ' + escapeHtml(draft.savedBy || 'Self-Improve') + '</span></div>' +
          '<div class="ev-bar-actions">' +
            (canRefine && !draftStale ? '<button type="button" id="evRefineBtn"' + (judgePending || evalState.autoBusy ? ' disabled' : '') + '>Refine from Judge</button>' : '') +
            '<button type="button" id="evRejudgeBtn"' + (judgePending || draftStale || !jv.judge ? ' disabled' : '') + '>' + (judgePending ? 'Judging' + String.fromCharCode(8230) : 'Run LLM Judge') + '</button>' +
            '<button type="button" class="primary" id="evPublishBtn"' + (pubDisabled ? ' disabled' : '') + '>' + (hasBad ? 'Publish anyway' : 'Publish' + (ver ? ' v' + (ver + 1) : '')) + '</button>' +
            '<button type="button" class="delete-btn" id="evDiscardBtn">Discard</button>' +
          '</div>' +
        '</div>' +
        staleBannerHtml +
        changesSummary +
        draftBlocksHtml +
        judgeHtml +
        (hasBad && !draftStale ? '<input type="text" id="evAnywayReason" value="' + escapeHtml(evalState.anywayDraft || '') + '" placeholder="Required reason to publish despite worse/mixed/unjudged cases">' : '') +
      '</div>';
    }

    var versHtml = versions.length
      ? '<div class="ev-ver-list">' + versions.slice(0, 5).map(function (v) {
          return '<span class="ev-ver-chip"><strong>v' + v.number + '</strong>' + (v.reason ? DOT + escapeHtml(String(v.reason).slice(0, 48)) : '') + '</span>';
        }).join('') + '</div>'
      : '';

    return '<section class="ev-auto' + (n.autoImprove ? ' is-on' : '') + '" id="evAutoSec">' +
      '<div class="ev-auto-head">' +
        '<div>' +
          '<div class="ev-auto-title">Self-Improve Engine ' + verPill + ' ' + statePill + '</div>' +
          '<p class="hint" style="margin:3px 0 0">Learns from real run feedback in Inbox, drafts targeted updates to this agent' + String.fromCharCode(8217) + 's system prompt and related Skills, judges them against your Eval Cases above, and publishes safely.</p>' +
        '</div>' +
        jobPicker +
      '</div>' +
      '<div class="ev-auto-grid">' +
        '<div class="ev-auto-box">' +
          '<div class="ev-auto-box-text"><strong>Auto-improve</strong><span class="hint">Draft &amp; judge improvements automatically from real feedback.</span></div>' +
          '<div style="display:flex;align-items:center;gap:8px">' +
            '<select id="evAiCadence" aria-label="Auto-improve cadence"' + (n.autoImprove ? '' : ' disabled') + ' style="height:28px;font-size:12px">' +
              '<option value="weekly"' + (n.cadence === 'weekly' ? ' selected' : '') + '>Weekly</option>' +
              '<option value="continuous"' + (n.cadence === 'continuous' ? ' selected' : '') + '>Continuous</option>' +
            '</select>' +
            '<input type="checkbox" class="wfm-switch" id="evAiToggle"' + (n.autoImprove ? ' checked' : '') + ' aria-label="Auto-improve">' +
          '</div>' +
        '</div>' +
        '<div class="ev-auto-box">' +
          '<div class="ev-auto-box-text"><strong>Auto-publish + Auto-rollback</strong><span class="hint">' + (n.autoImprove ? 'Go live automatically if Judge scores better with zero regressions; auto-rollback if live runs regress.' : 'Turn on Auto-improve first.') + '</span></div>' +
          '<input type="checkbox" class="wfm-switch" id="evApToggle"' + (n.autoPublish ? ' checked' : '') + (n.autoImprove ? '' : ' disabled') + ' aria-label="Auto-publish">' +
        '</div>' +
        '<div class="ev-auto-box ev-auto-judge-box">' +
          '<div class="ev-auto-box-text"><strong>LLM Judge model</strong>' + judgeHintHtml + '</div>' +
          '<select id="evJudgeSelect" aria-label="LLM Judge model" class="ev-judge-select"' + ((jv.options && jv.options.length) ? '' : ' disabled') + '>' +
            judgeOptsHtml +
          '</select>' +
        '</div>' +
      '</div>' +
      watchHtml +
      draftHtml +
      '<div class="ev-auto-row">' +
        '<div class="ev-auto-stats">' +
          '<span class="le-pill allow">' + goodN + ' good</span>' +
          '<span class="le-pill ' + (badN ? 'deny' : 'neutral') + '">' + badN + ' bad</span>' +
          '<span class="le-pill ' + (editN ? 'ask' : 'neutral') + '">' + editN + ' edited</span>' +
          '<span class="hint">' + (readiness.ready ? 'Enough feedback to improve now.' : 'Rate real runs in Inbox (Good / Bad / Edit) to feed Auto-improve.') + '</span>' +
        '</div>' +
        '<button type="button" class="primary" id="evSuggestBtn"' + (evalState.autoBusy ? ' disabled' : '') + '>' + (evalState.autoBusy ? 'Drafting &amp; judging' + String.fromCharCode(8230) : 'Suggest &amp; test fix now') + '</button>' +
      '</div>' +
      (evalState.autoStatus ? '<p class="hint" style="margin:0">' + escapeHtml(evalState.autoStatus) + '</p>' : '') +
      (evalState.autoErr ? '<p class="error" style="margin:0">' + escapeHtml(evalState.autoErr) + '</p>' : '') +
      versHtml +
    '</section>';
  }

  function captureEvaluateFormState(root, cases) {
    var savedMap = {};
    (cases || []).forEach(function (c) { savedMap[c.id] = caseInputText(c); });
    var newIn = root.querySelector('#evNewCaseInput');
    if (newIn) evalState.newCaseDraft = newIn.value;
    var anywayIn = root.querySelector('#evAnywayReason');
    if (anywayIn) evalState.anywayDraft = anywayIn.value;
    var caseIns = root.querySelectorAll('[data-ev-case-in]');
    for (var i = 0; i < caseIns.length; i++) {
      var cid = caseIns[i].getAttribute('data-ev-case-in');
      if (!cid) continue;
      if (caseIns[i].value !== savedMap[cid]) evalState.caseDrafts[cid] = caseIns[i].value;
      else delete evalState.caseDrafts[cid];
    }
    var teachBoxes = root.querySelectorAll('[data-ev-teach-case]');
    for (var j = 0; j < teachBoxes.length; j++) {
      var tcid = teachBoxes[j].getAttribute('data-ev-teach-case');
      if (!tcid) continue;
      if (!teachBoxes[j].hidden) {
        var rEl = teachBoxes[j].querySelector('[data-ev-rule-case="' + tcid + '"]');
        var pEl = teachBoxes[j].querySelector('[data-ev-pref-case="' + tcid + '"]');
        var tgEl = teachBoxes[j].querySelector('[data-ev-target-case="' + tcid + '"]');
        evalState.openTeach[tcid] = {
          rule: rEl ? rEl.value : '',
          pref: pEl ? pEl.value : '',
          target: tgEl ? tgEl.value : '',
        };
      } else {
        delete evalState.openTeach[tcid];
      }
    }
    var active = document.activeElement;
    if (!active || !root.contains(active)) return null;
    var sel = null;
    if (active.id) sel = '#' + active.id;
    else if (active.getAttribute('data-ev-case-in')) sel = '[data-ev-case-in="' + active.getAttribute('data-ev-case-in') + '"]';
    else if (active.getAttribute('data-ev-rule-case')) sel = '[data-ev-rule-case="' + active.getAttribute('data-ev-rule-case') + '"]';
    else if (active.getAttribute('data-ev-pref-case')) sel = '[data-ev-pref-case="' + active.getAttribute('data-ev-pref-case') + '"]';
    else if (active.getAttribute('data-ev-target-case')) sel = '[data-ev-target-case="' + active.getAttribute('data-ev-target-case') + '"]';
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
    el.focus();
    if (snap.start !== null && typeof el.setSelectionRange === 'function') {
      try { el.setSelectionRange(snap.start, snap.end !== null ? snap.end : snap.start); } catch (e) {}
    }
  }

  function paintEvaluateBench(name) {
    var root = detail.querySelector('#evBench');
    if (!root) return;
    var a = evalState.auto || {};
    var evals = a.evals || { cases: [], rounds: [] };
    var cases = evals.cases || [];
    var focusSnap = captureEvaluateFormState(root, cases);
    var candidates = a.candidates || [];
    var jv = a.judgeView || { judge: null };
    var runningEval = Boolean(evals.running);
    var latestRound = (evals.rounds || [])[0] || null;
    var latestByCase = {};
    if (latestRound && Array.isArray(latestRound.cases)) {
      latestRound.cases.forEach(function (rc) { latestByCase[rc.caseId] = rc; });
    }
    var total = cases.length;
    var pausedSchedules = evalState.schedules.filter(function (s) { return s.status === 'paused'; });
    var activeSchedules = evalState.schedules.filter(function (s) { return s.status === 'scheduled'; });
    var DOT = ' ' + String.fromCharCode(183) + ' ';
    var showCand = evalState.showCandidates === null
      ? (cases.length === 0 && candidates.length > 0)
      : Boolean(evalState.showCandidates);

    var barHtml = '<div class="ev-bar">' +
      '<div class="ev-bar-text">' +
        '<strong>Eval Cases (' + total + ')</strong>' +
        '<span class="hint">One suite for interactive dry-runs, teaching rules to Skills/prompt, and automated LLM Judge scoring. Read tools run for real; writes are simulated or replayed.</span>' +
      '</div>' +
      '<div class="ev-bar-actions">' +
        '<button type="button" class="primary" id="evRunAllBtn"' + (evalState.runningAll || !total ? ' disabled' : '') + '>' + (evalState.runningAll ? 'Running dry-runs' + String.fromCharCode(8230) : 'Run all dry-runs') + '</button>' +
        '<button type="button" id="evRunLiveEvalBtn"' + (runningEval || !total || !jv.judge ? ' disabled' : '') + (jv.judge ? '' : ' title="Configure a Judge model below first"') + '>' + (runningEval ? 'Judging' + String.fromCharCode(8230) : 'Judge live agent') + '</button>' +
        (pausedSchedules.length
          ? '<button type="button" id="evTurnOnBtn">Turn on schedule (' + pausedSchedules.length + ' paused)</button>'
          : (activeSchedules.length
              ? '<span class="le-pill allow">Live (' + activeSchedules.length + ' active schedule' + (activeSchedules.length === 1 ? '' : 's') + ')</span>'
              : '<span class="le-pill ask">Ask-me mode active</span>')) +
      '</div>' +
    '</div>';

    var editableIds = evalState.skills.map(function (s) { return s.id; });
    var casesHtml = cases.length
      ? cases.map(function (c, i) {
          var cid = c.id;
          var res = evalState.results[cid];
          var isPass = Boolean(evalState.passed[cid]);
          var rc = latestByCase[cid];
          var caseEditedAfterRound = Boolean(rc && latestRound && c.updatedAt && latestRound.at && latestRound.at < c.updatedAt);
          var judgePillHtml = '';
          var judgeNoteHtml = '';
          if (caseEditedAfterRound) {
            judgePillHtml = '<span class="le-pill neutral">Edited ' + String.fromCharCode(183) + ' re-judge</span>';
          } else if (rc && rc.judgment) {
            if (rc.judgment.judgeError) {
              judgePillHtml = '<span class="le-pill deny">Judge error</span>';
            } else if (rc.judgment.verdict) {
              var v = rc.judgment.verdict;
              var vc = v === 'better' ? 'allow' : (v === 'same' ? 'neutral' : (v === 'mixed' ? 'ask' : 'deny'));
              judgePillHtml = '<span class="le-pill ' + vc + '">Judge: ' + escapeHtml(v) + '</span>';
            } else {
              var missN = (rc.judgment.misses || []).length;
              judgePillHtml = missN
                ? '<span class="le-pill ask">Judge: ' + missN + ' miss' + (missN === 1 ? '' : 'es') + '</span>'
                : '<span class="le-pill allow">Judge: pass</span>';
            }
            var jSummary = rc.judgment.summary || '';
            var jMisses = (rc.judgment.misses || []).map(function (m) { return '<li><strong>' + escapeHtml(m.rule || '') + '</strong>: ' + escapeHtml(m.why || '') + '</li>'; }).join('');
            if (jSummary || jMisses) {
              judgeNoteHtml = '<div class="ev-case-judge">' +
                (jSummary ? '<div><strong>Latest LLM Judge:</strong> ' + escapeHtml(jSummary) + '</div>' : '') +
                (jMisses ? '<ul>' + jMisses + '</ul>' : '') +
              '</div>';
            }
          }

          var originHtml = c.fromRun
            ? '<button type="button" class="ag-trace-btn" data-ev-case-trace="' + escapeHtml(c.fromRun) + '">From run ' + String.fromCharCode(8599) + '</button>'
            : '<span class="le-pill neutral">' + (c.auto ? 'Auto' : 'Manual') + '</span>';

          var inputVal = evalState.caseDrafts[cid] !== undefined ? evalState.caseDrafts[cid] : caseInputText(c);
          var inputAreaHtml = c.fromRun
            ? '<div class="ev-run-case-in">' +
                '<div>' + escapeHtml(formatCaseSummary(c.params)) + '</div>' +
                '<div class="hint" style="font-size:12px">Recorded tool calls from this historical run are replayed safely during dry-runs and LLM Judge.</div>' +
              '</div>'
            : '<textarea class="ev-in" data-ev-case-in="' + escapeHtml(cid) + '" rows="2" placeholder="Paste a realistic message, email, or task input' + String.fromCharCode(8230) + '">' + escapeHtml(inputVal) + '</textarea>';

          var resultHtml = '';
          if (res && res.loading) {
            resultHtml = '<div class="ev-out"><p class="hint" style="margin:0">Running dry-run' + String.fromCharCode(8230) + ' (no external writes will execute)</p></div>';
          } else if (res && res.error) {
            resultHtml = '<div class="ev-out"><p class="error" style="margin:0">' + escapeHtml(res.error) + '</p></div>';
          } else if (res) {
            var toolsHtml = res.toolsCalled && res.toolsCalled.length
              ? '<div class="ev-tools"><span class="hint">Tools called:</span> ' + res.toolsCalled.map(function (t) { return '<code>' + escapeHtml(t) + '</code>'; }).join(' ') + '</div>'
              : '';
            var skillsLoadedHtml = res.skillsLoaded && res.skillsLoaded.length
              ? '<div class="ev-tools"><span class="hint">Skills loaded:</span> ' + res.skillsLoaded.map(function (s) { return '<code>' + escapeHtml(s) + '</code>'; }).join(' ') + '</div>'
              : '';
            var defaultSkillTarget = '';
            if (res.skillsLoaded && res.skillsLoaded.length) {
              for (var sl = 0; sl < res.skillsLoaded.length; sl++) {
                if (editableIds.indexOf(res.skillsLoaded[sl]) >= 0) {
                  defaultSkillTarget = res.skillsLoaded[sl];
                  break;
                }
              }
            }
            var teachDraft = evalState.openTeach[cid] || null;
            var chosenTarget = teachDraft ? teachDraft.target : defaultSkillTarget;
            var targetPickerHtml = evalState.skills.length
              ? '<label><span>Where to save this rule <span class="hint">(keep system prompt general; put job-specific SOP rules in the matching Skill)</span></span>' +
                  '<select data-ev-target-case="' + escapeHtml(cid) + '">' +
                    '<option value=""' + (!chosenTarget ? ' selected' : '') + '>Agent system prompt (general role &amp; global rules)</option>' +
                    evalState.skills.map(function (sk) {
                      var desc = sk.description ? (' ' + String.fromCharCode(8212) + ' ' + sk.description.slice(0, 72)) : '';
                      return '<option value="' + escapeHtml(sk.id) + '"' + (chosenTarget === sk.id ? ' selected' : '') + '>Skill: ' + escapeHtml(sk.id + desc) + '</option>';
                    }).join('') +
                  '</select></label>'
              : '';
            var simHtml = res.simulatedWrites && res.simulatedWrites.length
              ? '<div class="ev-sim"><strong>Write actions (not executed):</strong><ul>' +
                  res.simulatedWrites.map(function (s) {
                    var modeTag = s.replayed ? ' (replayed from past run)' : ' (simulated)';
                    return '<li><code>' + escapeHtml(s.tool) + '</code><span class="hint">' + modeTag + ' ' + escapeHtml(JSON.stringify(s.input || {})) + '</span></li>';
                  }).join('') + '</ul></div>'
              : '';
            var prefVal = teachDraft ? teachDraft.pref : (res.output || '');
            var ruleVal = teachDraft ? teachDraft.rule : '';
            resultHtml = '<div class="ev-out">' +
              '<div class="ev-out-head"><span>Dry-run output' + (res.testedDraft ? ' <span class="le-pill accent">Candidate draft</span>' : '') + '</span>' + (isPass ? '<span class="le-pill allow">Verified</span>' : '') + '</div>' +
              '<div class="ev-md markdown-body">' + renderMarkdownPreview(res.output || '(Empty output)') + '</div>' +
              skillsLoadedHtml + toolsHtml + simHtml +
              '<div class="ev-judge-row">' +
                '<button type="button" class="ev-good-btn" data-ev-good-case="' + escapeHtml(cid) + '">' + (isPass ? 'Passed ' + String.fromCharCode(10003) : 'Looks good') + '</button>' +
                '<button type="button" class="ev-edit-btn" data-ev-edit-case="' + escapeHtml(cid) + '">Edit &amp; teach</button>' +
                '<span class="hint" data-ev-msg-case="' + escapeHtml(cid) + '"></span>' +
              '</div>' +
              '<div class="ev-teach" data-ev-teach-case="' + escapeHtml(cid) + '"' + (teachDraft ? '' : ' hidden') + '>' +
                targetPickerHtml +
                '<label><span>1-line rule to always remember <span class="hint">(remembered on its next runs, and added to the chosen Skill or system prompt)</span></span>' +
                  '<input type="text" data-ev-rule-case="' + escapeHtml(cid) + '" value="' + escapeHtml(ruleVal) + '" placeholder="e.g. Keep replies under 3 sentences and always include the tracking URL"></label>' +
                '<label><span>Preferred output <span class="hint">(optional: edit the draft to show what good looks like)</span></span>' +
                  '<textarea data-ev-pref-case="' + escapeHtml(cid) + '">' + escapeHtml(prefVal) + '</textarea></label>' +
                '<div class="ev-judge-row">' +
                  '<button type="button" class="primary" data-ev-save-teach-case="' + escapeHtml(cid) + '">Save rule &amp; re-test</button>' +
                  '<button type="button" data-ev-cancel-teach-case="' + escapeHtml(cid) + '">Cancel</button>' +
                '</div>' +
              '</div>' +
            '</div>';
          }

          return '<article class="ev-case' + (isPass ? ' is-pass' : '') + '">' +
            '<div class="ev-case-head">' +
              '<div class="ev-case-title"><strong>Case #' + (i + 1) + '</strong> ' + originHtml + ' ' + judgePillHtml + '</div>' +
              '<div class="ev-case-actions">' +
                '<button type="button" class="primary" data-ev-run-case="' + escapeHtml(cid) + '"' + (res && res.loading ? ' disabled' : '') + '>Run dry-run</button>' +
                '<button type="button" class="delete-btn" data-ev-rm-case="' + escapeHtml(cid) + '" title="Remove eval case">' + String.fromCharCode(215) + '</button>' +
              '</div>' +
            '</div>' +
            inputAreaHtml +
            judgeNoteHtml +
            resultHtml +
          '</article>';
        }).join('')
      : '<div class="ev-empty">' +
          '<p style="margin:0"><strong>No eval cases yet.</strong> Add a manual test prompt below or pick real historical runs (which replay recorded tool calls safely).</p>' +
          (evalState.seedInputs.length && !(evals.rounds && evals.rounds.length)
            ? '<div><button type="button" id="evImportSeedBtn">Import ' + evalState.seedInputs.length + ' starter case' + (evalState.seedInputs.length === 1 ? '' : 's') + '</button></div>'
            : '') +
        '</div>';

    var manualAddBoxHtml = evalState.addingManual
      ? '<div class="ev-new-case" id="evNewCaseBox">' +
          '<textarea class="ev-in" id="evNewCaseInput" rows="2" placeholder="Paste a realistic customer message, email, or task prompt to save as an eval case' + String.fromCharCode(8230) + '">' + escapeHtml(evalState.newCaseDraft || '') + '</textarea>' +
          '<div class="ev-judge-row">' +
            '<button type="button" class="primary" id="evSaveNewCaseBtn">Save eval case</button>' +
            '<button type="button" id="evCancelNewCaseBtn">Cancel</button>' +
          '</div>' +
        '</div>'
      : '';

    var whyPill = { denied: ['deny', 'Denied'], changed: ['ask', 'Edited'], bad: ['deny', 'Bad'], asked: ['ask', 'Asked'], failed: ['deny', 'Failed'], typical: ['allow', 'Typical'] };
    var candHtml = showCand
      ? '<div class="ev-cand-box ev-cand-card">' +
          '<div class="ev-cand-head"><strong>Add from past runs (last 30 days)</strong><span class="hint">Past runs replay recorded tool replies safely during dry-runs and LLM Judge.</span></div>' +
          (candidates.length
            ? '<div class="ev-cand-list">' + candidates.map(function (c) {
                var wp = whyPill[c.why] || ['neutral', c.why || 'Run'];
                var meta = [c.version ? ('v' + c.version) : '', c.at ? leShell.ago(c.at) : '', c.inputs ? c.inputs : ''].filter(Boolean).join(DOT);
                return '<div class="ev-cand-row">' +
                  '<div class="ev-cand-main">' +
                    '<div class="ev-cand-top"><span class="le-pill ' + wp[0] + '">' + escapeHtml(wp[1]) + '</span><strong>' + escapeHtml(c.detail || 'Past run') + '</strong></div>' +
                    (c.preview ? '<div class="hint">' + escapeHtml(c.preview) + '</div>' : '') +
                    (meta ? '<div class="hint" style="font-size:11.5px">' + escapeHtml(meta) + '</div>' : '') +
                  '</div>' +
                  '<div class="ev-golden-side">' +
                    '<button type="button" class="ag-trace-btn" data-ev-case-trace="' + escapeHtml(c.runId) + '">Trace</button>' +
                    '<button type="button" class="primary" data-ev-add-run="' + escapeHtml(c.runId) + '">+ Add case</button>' +
                  '</div>' +
                '</div>';
              }).join('') + '</div>'
            : '<p class="hint" style="margin:0">No unsaved past runs in the last 30 days. Run this agent via Setup (Run now), a Schedule, or a Webhook, or save any run directly from the <strong>Runs</strong> tab.</p>') +
        '</div>'
      : '';

    var closureHtml = '<section class="ev-next">' +
      '<div class="ev-next-head">' +
        '<div><strong>Keep the loop going</strong><p class="hint" style="margin:2px 0 0">Every rule you teach is remembered on its next runs. Want a sibling agent with the same tools?</p></div>' +
        '<div class="ev-bar-actions"><a class="ev-link-btn" href="/agents/config?agent=' + encodeURIComponent(name) + '&duplicate=1">Duplicate this agent</a><a class="ev-link-btn" href="/context">Its work in Context</a><a class="ev-link-btn primary" href="/agents?build=1">Build another agent ' + String.fromCharCode(8594) + '</a></div>' +
      '</div>' +
    '</section>';

    var gradHtml = evalState.graduation
      ? '<div class="ev-grad">' +
          '<div><strong>' + escapeHtml(evalState.graduation.title) + '</strong><p class="hint" style="margin:2px 0 0">' + escapeHtml(evalState.graduation.detail) + '</p></div>' +
          '<button type="button" class="primary" id="evGraduateBtn">Graduate to Auto (Allow)</button>' +
        '</div>'
      : '';

    root.innerHTML = barHtml + gradHtml +
      '<div class="ev-cases">' + casesHtml + '</div>' +
      manualAddBoxHtml +
      '<div class="ev-add-row">' +
        '<button type="button" id="evAddCaseBtn">+ Add manual case</button>' +
        '<button type="button" id="evToggleCandBtn">' + (showCand ? 'Hide past runs' : '+ Add from past runs' + (candidates.length ? ' (' + candidates.length + ')' : '')) + '</button>' +
      '</div>' +
      candHtml +
      renderAutoImproveSection(name) +
      closureHtml;

    // Wire Self-Improve & Judge controls
    var wfId = evalState.primaryWorkflow || 'main';
    var wfBase = agentJobBase(name, wfId);
    var caseMap = {};
    cases.forEach(function (c) { caseMap[c.id] = c; });

    var jobSel = root.querySelector('#evJobSelect');
    if (jobSel) jobSel.addEventListener('change', function () {
      evalState.primaryWorkflow = jobSel.value;
      evalState.auto = null;
      evalState.results = {};
      evalState.passed = {};
      evalState.autoErr = '';
      evalState.autoStatus = '';
      refreshAutoImprove(name);
    });

    var aiToggle = root.querySelector('#evAiToggle');
    var aiCad = root.querySelector('#evAiCadence');
    var apToggle = root.querySelector('#evApToggle');
    function saveNudgeSettings() {
      var payload = {
        autoImprove: Boolean(aiToggle && aiToggle.checked),
        cadence: (aiCad && aiCad.value === 'continuous') ? 'continuous' : 'weekly',
        autoPublish: Boolean(aiToggle && aiToggle.checked && apToggle && apToggle.checked),
      };
      evalState.autoErr = '';
      evalState.autoStatus = 'Saving' + String.fromCharCode(8230);
      fetch(wfBase + ((!wfId || wfId === 'main') ? '/auto-improve' : '/nudges'), {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not save Auto-improve settings');
          evalState.autoStatus = payload.autoImprove
            ? 'Saved: Auto-improve is On (' + payload.cadence + ')' + (payload.autoPublish ? ' with Auto-publish + Auto-rollback.' : '.')
            : 'Saved: Auto-improve is Off (you can still click Suggest & test fix now anytime).';
          return refreshAutoImprove(name);
        })
        .catch(function (err) {
          evalState.autoErr = err.message || 'Could not save settings';
          evalState.autoStatus = '';
          paintEvaluateBench(name);
        });
    }
    if (aiToggle) aiToggle.addEventListener('change', saveNudgeSettings);
    if (aiCad) aiCad.addEventListener('change', saveNudgeSettings);
    if (apToggle) apToggle.addEventListener('change', saveNudgeSettings);

    var judgeSel = root.querySelector('#evJudgeSelect');
    if (judgeSel) judgeSel.addEventListener('change', function () {
      var val = String(judgeSel.value || '').trim();
      var judgePayload = null;
      if (val) {
        var sep = val.indexOf('::');
        if (sep > 0) judgePayload = { provider: val.slice(0, sep), model: val.slice(sep + 2) };
      }
      evalState.autoErr = '';
      evalState.autoStatus = 'Saving LLM Judge model' + String.fromCharCode(8230);
      fetch(wfBase + '/evals/settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ judge: judgePayload }),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not save Judge model');
          evalState.autoStatus = judgePayload
            ? ('LLM Judge set to ' + judgePayload.provider + ' / ' + judgePayload.model + '.')
            : 'LLM Judge set to Auto (picks a different provider automatically).';
          return refreshAutoImprove(name);
        })
        .catch(function (err) {
          evalState.autoErr = err.message || 'Could not save Judge model';
          evalState.autoStatus = '';
          paintEvaluateBench(name);
        });
    });

    var suggestBtn = root.querySelector('#evSuggestBtn');
    if (suggestBtn) suggestBtn.addEventListener('click', function () {
      evalState.autoBusy = true;
      evalState.autoErr = '';
      evalState.autoStatus = 'Analyzing real run feedback and drafting system prompt & Skill updates' + String.fromCharCode(8230);
      paintEvaluateBench(name);
      var suggestedRunIds = [];
      var addedCasesCount = 0;
      var prepareStart = (a.draftView && a.draftView.stale)
        ? fetch(wfBase + '/draft', { method: 'DELETE' }).catch(function () {})
        : Promise.resolve();
      prepareStart.then(function () {
        return fetch(wfBase + '/improve', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({}),
        });
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not suggest improvements');
          var nextInstr = res.body && res.body.instructions;
          var fromInstr = (res.body && res.body.from && res.body.from.instructions) || '';
          var nextSkills = (res.body && Array.isArray(res.body.skillEdits)) ? res.body.skillEdits : [];
          var nextTools = res.body && res.body.toolList;
          var ec = res.body && res.body.evalCases;
          suggestedRunIds = Array.isArray(ec)
            ? ec
            : (ec && typeof ec === 'object'
                ? [].concat(Array.isArray(ec.flagged) ? ec.flagged : [], Array.isArray(ec.good) ? ec.good : [])
                : []);
          var instrChanged = Boolean(nextInstr && String(nextInstr).trim() !== String(fromInstr).trim());
          if (!instrChanged && !nextSkills.length && !nextTools) {
            evalState.autoBusy = false;
            evalState.autoStatus = (res.body && res.body.summary) || 'No prompt or Skill changes were needed from current feedback.';
            paintEvaluateBench(name);
            return null;
          }
          evalState.autoStatus = 'Saving candidate draft and adding flagged runs as eval cases' + String.fromCharCode(8230);
          var draftBody = {};
          if (instrChanged) draftBody.instructions = nextInstr;
          if (nextSkills.length) draftBody.skillEdits = nextSkills;
          if (nextTools) draftBody.allowedTools = nextTools;
          return fetch(wfBase + '/draft', {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(draftBody),
          }).then(function (r2) { return r2.json().then(function (j2) { if (!r2.ok) throw new Error((j2 && j2.error) || 'Could not save draft'); return j2; }); });
        })
        .then(function (saved) {
          if (!saved) return null;
          var existingRuns = {};
          cases.forEach(function (c) { if (c.fromRun) existingRuns[c.fromRun] = true; });
          var toAdd = suggestedRunIds.filter(function (rid) { return rid && !existingRuns[rid]; });
          var chain = Promise.resolve();
          toAdd.forEach(function (rid) {
            chain = chain.then(function () {
              return fetch(wfBase + '/evals/cases', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ runId: rid, auto: true }),
              }).then(function (rc) { if (rc.ok) addedCasesCount++; }).catch(function () {});
            });
          });
          return chain.then(function () { return saved; });
        })
        .then(function (saved) {
          if (!saved) return null;
          if (!(cases.length + addedCasesCount)) return { ok: true };
          return fetch(wfBase + '/evals/run', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ draft: true }),
          })
            .then(function (r3) { return r3.json().then(function (j3) { return r3.ok ? { ok: true } : { judgeErr: (j3 && j3.error) || 'Could not start LLM Judge' }; }); })
            .catch(function (err) { return { judgeErr: (err && err.message) || 'Could not start LLM Judge' }; });
        })
        .then(function (outcome) {
          if (!outcome) return;
          evalState.autoBusy = false;
          if (outcome.judgeErr) {
            evalState.autoStatus = '';
            evalState.autoErr = 'Candidate draft saved, but LLM Judge could not start: ' + outcome.judgeErr;
          } else {
            evalState.autoStatus = 'Candidate draft ready' + (addedCasesCount ? (' (added ' + addedCasesCount + ' flagged ' + (addedCasesCount === 1 ? 'run' : 'runs') + ' as eval cases)') : '') + '. Review the prompt/Skill updates and Judge scorecard below.';
          }
          return refreshAutoImprove(name);
        })
        .catch(function (err) {
          evalState.autoBusy = false;
          evalState.autoStatus = '';
          evalState.autoErr = err.message || 'Could not suggest improvements';
          paintEvaluateBench(name);
        });
    });

    var refineBtn = root.querySelector('#evRefineBtn');
    if (refineBtn) refineBtn.addEventListener('click', function () {
      evalState.autoBusy = true;
      evalState.autoErr = '';
      evalState.autoStatus = 'Refining candidate draft from LLM Judge findings' + String.fromCharCode(8230);
      paintEvaluateBench(name);
      fetch(wfBase + '/evals/improve', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not refine draft from evaluation');
          var nextInstr = res.body && res.body.instructions;
          var fromInstr = (res.body && res.body.from && res.body.from.instructions) || '';
          var nextSkills = (res.body && Array.isArray(res.body.skillEdits)) ? res.body.skillEdits : [];
          var instrChanged = Boolean(nextInstr && String(nextInstr).trim() !== String(fromInstr).trim());
          if (!instrChanged && !nextSkills.length) {
            evalState.autoBusy = false;
            evalState.autoStatus = (res.body && res.body.summary) || 'Judge found no further prompt or Skill edits to make.';
            paintEvaluateBench(name);
            return null;
          }
          var draftBody = {};
          if (instrChanged) draftBody.instructions = nextInstr;
          if (nextSkills.length) draftBody.skillEdits = nextSkills;
          return fetch(wfBase + '/draft', {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(draftBody),
          }).then(function (r2) { return r2.json().then(function (j2) { if (!r2.ok) throw new Error((j2 && j2.error) || 'Could not update draft'); return j2; }); });
        })
        .then(function (saved) {
          if (!saved) return null;
          return fetch(wfBase + '/evals/run', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ draft: true }),
          })
            .then(function (r3) { return r3.json().then(function (j3) { return r3.ok ? { ok: true } : { judgeErr: (j3 && j3.error) || 'Could not start LLM Judge' }; }); })
            .catch(function (err) { return { judgeErr: (err && err.message) || 'Could not start LLM Judge' }; });
        })
        .then(function (outcome) {
          if (!outcome) return;
          evalState.autoBusy = false;
          if (outcome.judgeErr) {
            evalState.autoStatus = '';
            evalState.autoErr = 'Refined draft saved, but LLM Judge could not start: ' + outcome.judgeErr;
          } else {
            evalState.autoStatus = 'Refined draft saved and re-judging' + String.fromCharCode(8230);
          }
          return refreshAutoImprove(name);
        })
        .catch(function (err) {
          evalState.autoBusy = false;
          evalState.autoStatus = '';
          evalState.autoErr = err.message || 'Could not refine draft';
          paintEvaluateBench(name);
        });
    });

    var rejudgeBtn = root.querySelector('#evRejudgeBtn');
    if (rejudgeBtn) rejudgeBtn.addEventListener('click', function () {
      rejudgeBtn.disabled = true;
      evalState.autoErr = '';
      evalState.autoStatus = 'Starting LLM Judge evaluation' + String.fromCharCode(8230);
      fetch(wfBase + '/evals/run', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ draft: true }),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not run LLM Judge');
          return refreshAutoImprove(name);
        })
        .catch(function (err) {
          evalState.autoErr = err.message || 'Could not run judge';
          evalState.autoStatus = '';
          paintEvaluateBench(name);
        });
    });

    var pubBtn = root.querySelector('#evPublishBtn');
    if (pubBtn) pubBtn.addEventListener('click', function () {
      var anywayEl = root.querySelector('#evAnywayReason');
      if (anywayEl && !anywayEl.value.trim()) {
        evalState.autoErr = 'Enter a short reason before publishing despite a worse, mixed, or unjudged case.';
        paintEvaluateBench(name);
        var focusAnyway = root.querySelector('#evAnywayReason');
        if (focusAnyway) focusAnyway.focus();
        return;
      }
      pubBtn.disabled = true;
      pubBtn.textContent = 'Publishing' + String.fromCharCode(8230);
      evalState.autoErr = '';
      var body = { note: 'Self-Improve published from Evaluate' };
      if (anywayEl && anywayEl.value.trim()) body.anyway = anywayEl.value.trim();
      fetch(wfBase + '/publish', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not publish draft');
          evalState.anywayDraft = '';
          evalState.autoStatus = 'Published' + (res.body && res.body.version ? ' v' + res.body.version : '') + ' and synced to this agent' + String.fromCharCode(8217) + 's live prompt & Skills.';
          refreshOverviewPanel(name);
          return refreshAutoImprove(name);
        })
        .catch(function (err) {
          evalState.autoErr = err.message || 'Could not publish';
          paintEvaluateBench(name);
        });
    });

    var discardBtn = root.querySelector('#evDiscardBtn');
    if (discardBtn) discardBtn.addEventListener('click', function () {
      discardBtn.disabled = true;
      fetch(wfBase + '/draft', { method: 'DELETE' })
        .then(function () {
          evalState.anywayDraft = '';
          evalState.autoStatus = 'Draft discarded.';
          evalState.autoErr = '';
          return refreshAutoImprove(name);
        })
        .catch(function (err) {
          evalState.autoErr = err.message || 'Could not discard draft';
          paintEvaluateBench(name);
        });
    });

    var rbBtn = root.querySelector('#evRollbackBtn');
    if (rbBtn) rbBtn.addEventListener('click', function () {
      rbBtn.disabled = true;
      rbBtn.textContent = 'Restoring' + String.fromCharCode(8230);
      fetch(wfBase + '/rollback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not restore previous version');
          evalState.autoStatus = 'Restored v' + res.body.to + ' and synced to this agent' + String.fromCharCode(8217) + 's live prompt & Skills.';
          evalState.autoErr = '';
          refreshOverviewPanel(name);
          return refreshAutoImprove(name);
        })
        .catch(function (err) {
          evalState.autoErr = err.message || 'Could not restore';
          paintEvaluateBench(name);
        });
    });

    // Wire Unified Eval Cases controls
    var toggleCandBtn = root.querySelector('#evToggleCandBtn');
    if (toggleCandBtn) toggleCandBtn.addEventListener('click', function () {
      var currentlyOpen = evalState.showCandidates === null ? (cases.length === 0 && candidates.length > 0) : Boolean(evalState.showCandidates);
      evalState.showCandidates = !currentlyOpen;
      paintEvaluateBench(name);
    });

    var addBtn = root.querySelector('#evAddCaseBtn');
    if (addBtn) addBtn.addEventListener('click', function () {
      evalState.addingManual = true;
      paintEvaluateBench(name);
      var ta = root.querySelector('#evNewCaseInput');
      if (ta) ta.focus();
    });

    var cancelNewBtn = root.querySelector('#evCancelNewCaseBtn');
    if (cancelNewBtn) cancelNewBtn.addEventListener('click', function () {
      evalState.addingManual = false;
      evalState.newCaseDraft = '';
      paintEvaluateBench(name);
    });

    var saveNewBtn = root.querySelector('#evSaveNewCaseBtn');
    if (saveNewBtn) saveNewBtn.addEventListener('click', function () {
      var ta = root.querySelector('#evNewCaseInput');
      var txt = ta ? ta.value.trim() : '';
      if (!txt) { alert('Enter a test input first.'); return; }
      saveNewBtn.disabled = true;
      saveNewBtn.textContent = 'Saving' + String.fromCharCode(8230);
      evalState.autoErr = '';
      fetch(wfBase + '/evals/cases', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ params: { input: txt } }),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not add eval case');
          evalState.addingManual = false;
          evalState.newCaseDraft = '';
          evalState.autoStatus = 'Added manual eval case.';
          return refreshAutoImprove(name);
        })
        .catch(function (err) {
          evalState.autoErr = err.message || 'Could not add eval case';
          paintEvaluateBench(name);
        });
    });

    var importSeedBtn = root.querySelector('#evImportSeedBtn');
    if (importSeedBtn) importSeedBtn.addEventListener('click', function () {
      importSeedBtn.disabled = true;
      importSeedBtn.textContent = 'Importing' + String.fromCharCode(8230);
      var chain = Promise.resolve();
      evalState.seedInputs.forEach(function (inp) {
        chain = chain.then(function () {
          return fetch(wfBase + '/evals/cases', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ params: { input: inp } }),
          }).catch(function () {});
        });
      });
      chain.then(function () { return refreshAutoImprove(name); });
    });

    var runLiveEvalBtn = root.querySelector('#evRunLiveEvalBtn');
    if (runLiveEvalBtn) runLiveEvalBtn.addEventListener('click', function () {
      runLiveEvalBtn.disabled = true;
      evalState.autoErr = '';
      evalState.autoStatus = 'Running LLM Judge on live agent' + String.fromCharCode(8230);
      fetch(wfBase + '/evals/run', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ draft: false }),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not start evaluation');
          return refreshAutoImprove(name);
        })
        .catch(function (err) {
          evalState.autoErr = err.message || 'Could not start evaluation';
          evalState.autoStatus = '';
          paintEvaluateBench(name);
        });
    });

    var addRunBtns = root.querySelectorAll('[data-ev-add-run]');
    for (var ari = 0; ari < addRunBtns.length; ari++) {
      addRunBtns[ari].addEventListener('click', function () {
        var runId = this.getAttribute('data-ev-add-run');
        var btn = this;
        btn.disabled = true;
        btn.textContent = 'Adding' + String.fromCharCode(8230);
        evalState.autoErr = '';
        fetch(wfBase + '/evals/cases', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ runId: runId }),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not add eval case');
            evalState.showCandidates = true;
            evalState.autoStatus = 'Added past run as an eval case (with tool-call replay).';
            return refreshAutoImprove(name);
          })
          .catch(function (err) {
            evalState.autoErr = err.message || 'Could not add eval case';
            paintEvaluateBench(name);
          });
      });
    }

    var rmCaseBtns = root.querySelectorAll('[data-ev-rm-case]');
    for (var rci = 0; rci < rmCaseBtns.length; rci++) {
      rmCaseBtns[rci].addEventListener('click', function () {
        var cid = this.getAttribute('data-ev-rm-case');
        this.disabled = true;
        evalState.autoErr = '';
        delete evalState.results[cid];
        delete evalState.passed[cid];
        fetch(wfBase + '/evals/cases/' + encodeURIComponent(cid), { method: 'DELETE' })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not remove eval case');
            evalState.autoStatus = 'Removed eval case.';
            return refreshAutoImprove(name);
          })
          .catch(function (err) {
            evalState.autoErr = err.message || 'Could not remove eval case';
            paintEvaluateBench(name);
          });
      });
    }

    var caseTraceBtns = root.querySelectorAll('[data-ev-case-trace]');
    for (var cti = 0; cti < caseTraceBtns.length; cti++) {
      caseTraceBtns[cti].addEventListener('click', function () {
        var rid = this.getAttribute('data-ev-case-trace');
        if (rid && typeof openAgentRunTrace === 'function') openAgentRunTrace(name, rid, wfId);
      });
    }

    // Wire in-place manual case editing
    var caseInputs = root.querySelectorAll('[data-ev-case-in]');
    for (var ti = 0; ti < caseInputs.length; ti++) {
      caseInputs[ti].addEventListener('change', function () {
        var cid = this.getAttribute('data-ev-case-in');
        var val = String(this.value || '').trim();
        if (!cid || !val) return;
        fetch(wfBase + '/evals/cases/' + encodeURIComponent(cid), {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ params: { input: val } }),
        })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (next) {
            if (next) {
              delete evalState.caseDrafts[cid];
              delete evalState.results[cid];
              delete evalState.passed[cid];
              return refreshAutoImprove(name);
            }
          })
          .catch(function () {});
      });
    }

    // Wire Run dry-run on one case
    var runBtns = root.querySelectorAll('[data-ev-run-case]');
    for (var ri = 0; ri < runBtns.length; ri++) {
      runBtns[ri].addEventListener('click', function () {
        var cid = this.getAttribute('data-ev-run-case');
        var c = caseMap[cid];
        if (!c) return;
        var ta = root.querySelector('[data-ev-case-in="' + cid + '"]');
        var overrideText = ta ? ta.value : undefined;
        runOneDryRunCase(name, c, overrideText);
      });
    }

    // Wire Run all dry-runs
    var runAllBtn = root.querySelector('#evRunAllBtn');
    if (runAllBtn) runAllBtn.addEventListener('click', function () {
      if (evalState.runningAll || !cases.length) return;
      evalState.runningAll = true;
      paintEvaluateBench(name);
      var chain = Promise.resolve();
      cases.forEach(function (c) {
        var ta = root.querySelector('[data-ev-case-in="' + c.id + '"]');
        var overrideText = ta ? ta.value : undefined;
        chain = chain.then(function () { return runOneDryRunCase(name, c, overrideText); });
      });
      chain.then(function () {
        evalState.runningAll = false;
        paintEvaluateBench(name);
      });
    });

    // Wire Graduation
    var gradBtn = root.querySelector('#evGraduateBtn');
    if (gradBtn && evalState.graduation) gradBtn.addEventListener('click', function () {
      gradBtn.disabled = true;
      gradBtn.textContent = 'Graduating' + String.fromCharCode(8230);
      fetch('/agents/graduate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ agent: name, tool: evalState.graduation.tool || undefined }),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not graduate');
          evalState.graduation = null;
          refreshActauthDependentPanels(name);
          loadEvaluateTab(name, evalState.primaryWorkflow);
        })
        .catch(function (err) {
          alert(err.message || 'Could not graduate');
          gradBtn.disabled = false;
          gradBtn.textContent = 'Graduate to Auto (Allow)';
        });
    });

    // Wire Turn On schedules
    var turnOnBtn = root.querySelector('#evTurnOnBtn');
    if (turnOnBtn) turnOnBtn.addEventListener('click', function () {
      turnOnBtn.disabled = true;
      turnOnBtn.textContent = 'Turning on' + String.fromCharCode(8230);
      fetch('/agents/' + encodeURIComponent(name) + '/evaluate/teach', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ verdict: 'good', turnOn: true, workflowId: evalState.primaryWorkflow }),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not turn on schedule');
          loadEvaluateTab(name, evalState.primaryWorkflow);
        })
        .catch(function (err) {
          alert(err.message || 'Could not turn on schedule');
          turnOnBtn.disabled = false;
        });
    });

    // Wire Looks Good
    var goodBtns = root.querySelectorAll('[data-ev-good-case]');
    for (var gi = 0; gi < goodBtns.length; gi++) {
      goodBtns[gi].addEventListener('click', function () {
        var cid = this.getAttribute('data-ev-good-case');
        var c = caseMap[cid];
        var btn = this;
        var msg = root.querySelector('[data-ev-msg-case="' + cid + '"]');
        btn.disabled = true;
        fetch('/agents/' + encodeURIComponent(name) + '/evaluate/teach', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ caseId: cid, input: c ? caseInputText(c) : '', verdict: 'good', workflowId: evalState.primaryWorkflow }),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not save verdict');
            evalState.passed[cid] = true;
            paintEvaluateBench(name);
            refreshAutoImprove(name);
          })
          .catch(function (err) {
            btn.disabled = false;
            if (msg) msg.textContent = err.message || 'Failed';
          });
      });
    }

    // Wire Edit & Teach
    var editBtns = root.querySelectorAll('[data-ev-edit-case]');
    for (var ei = 0; ei < editBtns.length; ei++) {
      editBtns[ei].addEventListener('click', function () {
        var cid = this.getAttribute('data-ev-edit-case');
        var box = root.querySelector('[data-ev-teach-case="' + cid + '"]');
        if (box) {
          box.hidden = !box.hidden;
          if (!box.hidden) {
            var ruleInput = box.querySelector('[data-ev-rule-case="' + cid + '"]');
            if (ruleInput) ruleInput.focus();
          }
        }
      });
    }
    var cancelBtns = root.querySelectorAll('[data-ev-cancel-teach-case]');
    for (var ci = 0; ci < cancelBtns.length; ci++) {
      cancelBtns[ci].addEventListener('click', function () {
        var cid = this.getAttribute('data-ev-cancel-teach-case');
        delete evalState.openTeach[cid];
        var box = root.querySelector('[data-ev-teach-case="' + cid + '"]');
        if (box) box.hidden = true;
      });
    }
    var saveBtns = root.querySelectorAll('[data-ev-save-teach-case]');
    for (var si = 0; si < saveBtns.length; si++) {
      saveBtns[si].addEventListener('click', function () {
        var cid = this.getAttribute('data-ev-save-teach-case');
        var c = caseMap[cid];
        var btn = this;
        var ruleEl = root.querySelector('[data-ev-rule-case="' + cid + '"]');
        var prefEl = root.querySelector('[data-ev-pref-case="' + cid + '"]');
        var targetEl = root.querySelector('[data-ev-target-case="' + cid + '"]');
        var rule = ruleEl ? ruleEl.value.trim() : '';
        var editedOutput = prefEl ? prefEl.value.trim() : '';
        var targetSkill = targetEl ? String(targetEl.value || '').trim() : '';
        if (!rule && !editedOutput) { alert('Enter a rule or edit the output first.'); return; }
        btn.disabled = true;
        btn.textContent = 'Saving & re-testing' + String.fromCharCode(8230);
        var teachPayload = { caseId: cid, input: c ? caseInputText(c) : '', verdict: 'edit', rule: rule, editedOutput: editedOutput, workflowId: evalState.primaryWorkflow };
        if (targetSkill) teachPayload.skillId = targetSkill;
        fetch('/agents/' + encodeURIComponent(name) + '/evaluate/teach', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(teachPayload),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not save rule');
            delete evalState.openTeach[cid];
            refreshOverviewPanel(name);
            refreshAutoImprove(name);
            return runOneDryRunCase(name, c);
          })
          .catch(function (err) {
            alert(err.message || 'Could not save rule');
            btn.disabled = false;
            btn.textContent = 'Save rule & re-test';
          });
      });
    }
    restoreEvaluateFocus(root, focusSnap);
  }
`
