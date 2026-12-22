// Evaluate & Self-Improve tab on /agents/config?agent=<name>&tab=evaluate:
// 1) Safe Dry-Run & Teach Bench: runs real read tools while simulating writes,
//    lets you click "Looks good" or "Edit & teach" (saving a Verified Learned
//    Rule in Context, updating both systemPrompt and the versioned main job,
//    and recording a golden eval case).
// 2) Self-Improve Engine: wires the agent directly into LoopEngine's
//    Auto-Improve, LLM-as-Judge, Auto-Publish, and Auto-Rollback engine
//    via Agent-native /agents/:name/* routes (with legacy multi-job fallback).
// Inline script convention: plain string concatenation, ZERO backslashes.
export const evaluateScript: string = `  // ---- Evaluate & Self-Improve tab ----
  var evalLoadedFor = null;
  var evalPollTimer = null;
  var evalState = {
    inputs: [],
    results: {},
    passed: {},
    schedules: [],
    nextCandidates: [],
    graduation: null,
    evalCases: 0,
    primaryWorkflow: 'main',
    jobs: [],
    skills: [],
    auto: null,
    autoBusy: false,
    autoStatus: '',
    autoErr: '',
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
        evals: all[3] || null,
        versions: all[4] || null,
      };
    });
  }

  function refreshAutoImprove(name) {
    var wfId = evalState.primaryWorkflow || 'main';
    return fetchAgentAutoImproveData(name, wfId).then(function (autoData) {
      if (currentName !== name) return;
      evalState.auto = autoData;
      if (autoData.evals && Array.isArray(autoData.evals.cases)) {
        evalState.evalCases = autoData.evals.cases.length;
      }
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
      inputs: [],
      results: {},
      passed: {},
      schedules: [],
      nextCandidates: [],
      graduation: null,
      evalCases: 0,
      primaryWorkflow: jobOverride || 'main',
      jobs: [],
      skills: [],
      auto: null,
      autoBusy: false,
      autoStatus: '',
      autoErr: '',
      loading: true,
      runningAll: false,
    };
    root.innerHTML = '<p class="hint">Loading Evaluate &amp; Self-Improve' + String.fromCharCode(8230) + '</p>';
    fetch('/agents/' + encodeURIComponent(name) + '/eval-seed', { headers: { accept: 'application/json' } })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (currentName !== name) return;
        if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not load eval cases');
        var d = res.body || {};
        var seed = d.seed && Array.isArray(d.seed.inputs) && d.seed.inputs.length
          ? d.seed.inputs.slice()
          : ['Show me how you would handle one typical request for your main job.'];
        evalState.inputs = seed;
        evalState.schedules = d.schedules || [];
        evalState.nextCandidates = d.nextCandidates || [];
        evalState.graduation = d.graduation || null;
        evalState.evalCases = d.evalCases || 0;
        evalState.primaryWorkflow = jobOverride || d.primaryWorkflow || 'main';
        evalState.jobs = d.jobs || [];
        evalState.skills = d.skills || [];
        evalState.loading = false;
        paintEvaluateBench(name);
        return refreshAutoImprove(name);
      })
      .catch(function (err) {
        if (currentName !== name) return;
        root.innerHTML = '<p class="error">' + escapeHtml(err.message || 'Could not load Evaluate tab') + '</p>';
      });
  }

  function saveEvalSeedInputs(name) {
    var clean = evalState.inputs.map(function (s) { return String(s || '').trim(); }).filter(Boolean);
    return fetch('/agents/' + encodeURIComponent(name) + '/eval-seed', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ inputs: clean }),
    }).catch(function () {});
  }

  function runOneDryRun(name, idx) {
    var input = String(evalState.inputs[idx] || '').trim();
    if (!input) return Promise.resolve();
    evalState.results[idx] = { loading: true };
    paintEvaluateBench(name);
    return fetch('/agents/' + encodeURIComponent(name) + '/evaluate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: input, workflowId: evalState.primaryWorkflow }),
    })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (currentName !== name) return;
        if (!res.ok) throw new Error((res.body && res.body.error) || 'Dry-run failed');
        evalState.results[idx] = {
          loading: false,
          output: res.body.output || '',
          toolsCalled: res.body.toolsCalled || [],
          skillsLoaded: res.body.skillsLoaded || [],
          simulatedWrites: res.body.simulatedWrites || [],
        };
        paintEvaluateBench(name);
      })
      .catch(function (err) {
        if (currentName !== name) return;
        evalState.results[idx] = { loading: false, error: err.message || 'Dry-run failed' };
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
    var evals = a.evals || { cases: [], rounds: [] };
    var runningEval = Boolean(evals.running);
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
      var judgeHtml = '';
      var hasBad = false;
      var canRefine = false;
      var judgePending = runningEval;
      if (judgePending) {
        judgeHtml = '<p class="hint" style="margin:0">Running LLM Judge against ' + (evals.cases || []).length + ' golden eval case' + ((evals.cases || []).length === 1 ? '' : 's') + String.fromCharCode(8230) + '</p>';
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
        '</div><div class="ev-judge-list">' + rowsHtml + '</div>';
      } else if ((evals.cases || []).length) {
        judgeHtml = '<p class="hint" style="margin:0">Not judged yet. Click <strong>Run LLM Judge</strong> to score this candidate against your ' + evals.cases.length + ' golden eval case' + (evals.cases.length === 1 ? '' : 's') + ' before publishing.</p>';
      } else {
        judgeHtml = '<p class="hint" style="margin:0">No golden eval cases saved yet ' + String.fromCharCode(8212) + ' review the rewrite below and publish, or run a dry-run case above first.</p>';
      }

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

      draftHtml = '<div class="ev-draft">' +
        '<div class="ev-draft-head">' +
          '<div><strong>Candidate improvement draft</strong> <span class="hint">by ' + escapeHtml(draft.savedBy || 'Self-Improve') + '</span></div>' +
          '<div class="ev-bar-actions">' +
            (canRefine ? '<button type="button" id="evRefineBtn"' + (judgePending || evalState.autoBusy ? ' disabled' : '') + '>Refine from Judge</button>' : '') +
            '<button type="button" id="evRejudgeBtn"' + (judgePending ? ' disabled' : '') + '>' + (judgePending ? 'Judging' + String.fromCharCode(8230) : 'Run LLM Judge') + '</button>' +
            '<button type="button" class="primary" id="evPublishBtn"' + (judgePending ? ' disabled' : '') + '>' + (hasBad ? 'Publish anyway' : 'Publish' + (ver ? ' v' + (ver + 1) : '')) + '</button>' +
            '<button type="button" class="delete-btn" id="evDiscardBtn">Discard</button>' +
          '</div>' +
        '</div>' +
        changesSummary +
        draftBlocksHtml +
        judgeHtml +
        (hasBad ? '<input type="text" id="evAnywayReason" placeholder="Optional reason if publishing despite a worse/mixed case">' : '') +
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
          '<p class="hint" style="margin:3px 0 0">Learns from real run feedback in Inbox, drafts targeted updates to this agent' + String.fromCharCode(8217) + 's system prompt and related Skills, judges them against your golden eval cases, and publishes safely.</p>' +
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

  function paintEvaluateBench(name) {
    var root = detail.querySelector('#evBench');
    if (!root) return;
    var total = evalState.inputs.length;
    var passedCount = Object.keys(evalState.passed).filter(function (k) { return evalState.passed[k]; }).length;
    var pausedSchedules = evalState.schedules.filter(function (s) { return s.status === 'paused'; });
    var activeSchedules = evalState.schedules.filter(function (s) { return s.status === 'scheduled'; });

    var barHtml = '<div class="ev-bar">' +
      '<div class="ev-bar-text">' +
        '<strong>Safe Dry-Run &amp; Teach Bench</strong>' +
        '<span class="hint">Read tools run for real; external writes are simulated and never executed. Check ' + passedCount + ' / ' + total + ' cases' +
        (evalState.evalCases ? ' ' + String.fromCharCode(183) + ' ' + evalState.evalCases + ' saved golden evals' : '') + '.</span>' +
      '</div>' +
      '<div class="ev-bar-actions">' +
        '<button type="button" class="primary" id="evRunAllBtn"' + (evalState.runningAll ? ' disabled' : '') + '>' + (evalState.runningAll ? 'Running tests' + String.fromCharCode(8230) : 'Run all dry-run tests') + '</button>' +
        (pausedSchedules.length
          ? '<button type="button" id="evTurnOnBtn">Turn on schedule (' + pausedSchedules.length + ' paused)</button>'
          : (activeSchedules.length
              ? '<span class="le-pill allow">Live (' + activeSchedules.length + ' active schedule' + (activeSchedules.length === 1 ? '' : 's') + ')</span>'
              : '<span class="le-pill ask">Ask-me mode active</span>')) +
      '</div>' +
    '</div>';

    var casesHtml = evalState.inputs.map(function (inp, i) {
      var res = evalState.results[i];
      var isPass = Boolean(evalState.passed[i]);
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
        var editableIds = evalState.skills.map(function (s) { return s.id; });
        var defaultSkillTarget = '';
        if (res.skillsLoaded && res.skillsLoaded.length) {
          for (var sl = 0; sl < res.skillsLoaded.length; sl++) {
            if (editableIds.indexOf(res.skillsLoaded[sl]) >= 0) {
              defaultSkillTarget = res.skillsLoaded[sl];
              break;
            }
          }
        }
        var targetPickerHtml = evalState.skills.length
          ? '<label><span>Where to save this rule <span class="hint">(keep system prompt general; put job-specific SOP rules in the matching Skill)</span></span>' +
              '<select data-ev-target="' + i + '">' +
                '<option value=""' + (!defaultSkillTarget ? ' selected' : '') + '>Agent system prompt (general role &amp; global rules)</option>' +
                evalState.skills.map(function (sk) {
                  var desc = sk.description ? (' ' + String.fromCharCode(8212) + ' ' + sk.description.slice(0, 72)) : '';
                  return '<option value="' + escapeHtml(sk.id) + '"' + (defaultSkillTarget === sk.id ? ' selected' : '') + '>Skill: ' + escapeHtml(sk.id + desc) + '</option>';
                }).join('') +
              '</select></label>'
          : '';
        var simHtml = res.simulatedWrites && res.simulatedWrites.length
          ? '<div class="ev-sim"><strong>Simulated write actions (not executed):</strong><ul>' +
              res.simulatedWrites.map(function (s) {
                return '<li><code>' + escapeHtml(s.tool) + '</code> <span class="hint">' + escapeHtml(JSON.stringify(s.input || {})) + '</span></li>';
              }).join('') + '</ul></div>'
          : '';
        resultHtml = '<div class="ev-out">' +
          '<div class="ev-out-head"><span>Agent draft output</span>' + (isPass ? '<span class="le-pill allow">Verified</span>' : '') + '</div>' +
          '<div class="ev-md markdown-body">' + renderMarkdownPreview(res.output || '(Empty output)') + '</div>' +
          skillsLoadedHtml + toolsHtml + simHtml +
          '<div class="ev-judge-row">' +
            '<button type="button" class="ev-good-btn" data-ev-good="' + i + '">' + (isPass ? 'Passed ' + String.fromCharCode(10003) : 'Looks good') + '</button>' +
            '<button type="button" class="ev-edit-btn" data-ev-edit="' + i + '">Edit &amp; teach</button>' +
            '<span class="hint" data-ev-msg="' + i + '"></span>' +
          '</div>' +
          '<div class="ev-teach" data-ev-teach="' + i + '" hidden>' +
            targetPickerHtml +
            '<label><span>1-line rule to always remember <span class="hint">(saved as a Verified Learned Rule in Context &amp; added to the chosen Skill or system prompt)</span></span>' +
              '<input type="text" data-ev-rule="' + i + '" placeholder="e.g. Keep replies under 3 sentences and always include the tracking URL"></label>' +
            '<label><span>Preferred output <span class="hint">(optional: edit the draft to show what good looks like)</span></span>' +
              '<textarea data-ev-pref="' + i + '">' + escapeHtml(res.output || '') + '</textarea></label>' +
            '<div class="ev-judge-row">' +
              '<button type="button" class="primary" data-ev-save-teach="' + i + '">Save rule &amp; re-test</button>' +
              '<button type="button" data-ev-cancel-teach="' + i + '">Cancel</button>' +
            '</div>' +
          '</div>' +
        '</div>';
      }

      return '<article class="ev-case' + (isPass ? ' is-pass' : '') + '">' +
        '<div class="ev-case-head">' +
          '<strong>Test case #' + (i + 1) + '</strong>' +
          '<div class="ev-case-actions">' +
            '<button type="button" class="primary" data-ev-run="' + i + '"' + (res && res.loading ? ' disabled' : '') + '>Run dry-run</button>' +
            (evalState.inputs.length > 1 ? '<button type="button" class="delete-btn" data-ev-del="' + i + '" title="Remove test case">' + String.fromCharCode(215) + '</button>' : '') +
          '</div>' +
        '</div>' +
        '<textarea class="ev-in" data-ev-in="' + i + '" rows="2" placeholder="Paste a realistic message, email, or task input' + String.fromCharCode(8230) + '">' + escapeHtml(inp) + '</textarea>' +
        resultHtml +
      '</article>';
    }).join('');

    var nextCards = evalState.nextCandidates.length
      ? '<div class="ev-next-list">' + evalState.nextCandidates.map(function (c) {
          return '<div class="ev-next-item"><div><strong>' + escapeHtml(c.title) + '</strong><p class="hint" style="margin:2px 0 0">' + escapeHtml(c.summary) + '</p></div><a class="ev-link-btn" href="/radar">Open in Radar ' + String.fromCharCode(8594) + '</a></div>';
        }).join('') + '</div>'
      : '';

    var closureHtml = '<section class="ev-next">' +
      '<div class="ev-next-head">' +
        '<div><strong>Keep the loop going</strong><p class="hint" style="margin:2px 0 0">Every rule you teach is saved as a Verified Learned Rule in Context. Want a sibling agent with the same tools?</p></div>' +
        '<div class="ev-bar-actions"><a class="ev-link-btn" href="/agents/config?agent=' + encodeURIComponent(name) + '&duplicate=1">Duplicate this agent</a><a class="ev-link-btn" href="/context">Learned Rules in Context</a><a class="ev-link-btn primary" href="/radar">Find another agent on Radar ' + String.fromCharCode(8594) + '</a></div>' +
      '</div>' + nextCards +
    '</section>';

    var gradHtml = evalState.graduation
      ? '<div class="ev-grad">' +
          '<div><strong>' + escapeHtml(evalState.graduation.title) + '</strong><p class="hint" style="margin:2px 0 0">' + escapeHtml(evalState.graduation.detail) + '</p></div>' +
          '<button type="button" class="primary" id="evGraduateBtn">Graduate to Auto (Allow)</button>' +
        '</div>'
      : '';

    root.innerHTML = barHtml + gradHtml +
      '<div class="ev-cases">' + casesHtml + '</div>' +
      '<div class="ev-add-row"><button type="button" id="evAddCaseBtn">+ Add test case</button></div>' +
      renderAutoImproveSection(name) +
      closureHtml;

    // Wire Self-Improve controls
    var wfId = evalState.primaryWorkflow || 'main';
    var wfBase = agentJobBase(name, wfId);
    var jobSel = root.querySelector('#evJobSelect');
    if (jobSel) jobSel.addEventListener('change', function () {
      evalState.primaryWorkflow = jobSel.value;
      evalState.auto = null;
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

    var suggestBtn = root.querySelector('#evSuggestBtn');
    if (suggestBtn) suggestBtn.addEventListener('click', function () {
      evalState.autoBusy = true;
      evalState.autoErr = '';
      evalState.autoStatus = 'Analyzing real run feedback and drafting system prompt & Skill updates' + String.fromCharCode(8230);
      paintEvaluateBench(name);
      fetch(wfBase + '/improve', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not suggest improvements');
          var nextInstr = res.body && res.body.instructions;
          var fromInstr = (res.body && res.body.from && res.body.from.instructions) || '';
          var nextSkills = (res.body && Array.isArray(res.body.skillEdits)) ? res.body.skillEdits : [];
          var nextTools = res.body && res.body.toolList;
          var instrChanged = Boolean(nextInstr && String(nextInstr).trim() !== String(fromInstr).trim());
          if (!instrChanged && !nextSkills.length && !nextTools) {
            evalState.autoBusy = false;
            evalState.autoStatus = (res.body && res.body.summary) || 'No prompt or Skill changes were needed from current feedback.';
            paintEvaluateBench(name);
            return null;
          }
          evalState.autoStatus = 'Saving candidate draft and running LLM Judge' + String.fromCharCode(8230);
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
          var hasCases = evalState.auto && evalState.auto.evals && evalState.auto.evals.cases && evalState.auto.evals.cases.length > 0;
          if (!hasCases) return 'done';
          return fetch(wfBase + '/evals/run', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ draft: true }),
          }).then(function () { return 'done'; }).catch(function () { return 'done'; });
        })
        .then(function (flag) {
          if (!flag) return;
          evalState.autoBusy = false;
          evalState.autoStatus = 'Candidate draft ready. Review the prompt/Skill updates and Judge scorecard below.';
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
          }).then(function () { return 'done'; }).catch(function () { return 'done'; });
        })
        .then(function (flag) {
          if (!flag) return;
          evalState.autoBusy = false;
          evalState.autoStatus = 'Refined draft saved and re-judging' + String.fromCharCode(8230);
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
      pubBtn.disabled = true;
      pubBtn.textContent = 'Publishing' + String.fromCharCode(8230);
      evalState.autoErr = '';
      var anywayEl = root.querySelector('#evAnywayReason');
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

    var gradBtn = root.querySelector('#evGraduateBtn');
    if (gradBtn && evalState.graduation) gradBtn.addEventListener('click', function () {
      gradBtn.disabled = true;
      gradBtn.textContent = 'Graduating' + String.fromCharCode(8230);
      fetch('/radar/blips/graduate', {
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

    // Wire inputs
    var textareas = root.querySelectorAll('[data-ev-in]');
    for (var ti = 0; ti < textareas.length; ti++) {
      textareas[ti].addEventListener('change', function () {
        var idx = Number(this.getAttribute('data-ev-in'));
        evalState.inputs[idx] = this.value;
        saveEvalSeedInputs(name);
      });
    }

    // Wire run one
    var runBtns = root.querySelectorAll('[data-ev-run]');
    for (var ri = 0; ri < runBtns.length; ri++) {
      runBtns[ri].addEventListener('click', function () {
        var idx = Number(this.getAttribute('data-ev-run'));
        var ta = root.querySelector('[data-ev-in="' + idx + '"]');
        if (ta) evalState.inputs[idx] = ta.value;
        saveEvalSeedInputs(name);
        runOneDryRun(name, idx);
      });
    }

    // Wire remove case
    var delBtns = root.querySelectorAll('[data-ev-del]');
    for (var di = 0; di < delBtns.length; di++) {
      delBtns[di].addEventListener('click', function () {
        var idx = Number(this.getAttribute('data-ev-del'));
        evalState.inputs.splice(idx, 1);
        evalState.results = {};
        evalState.passed = {};
        saveEvalSeedInputs(name);
        paintEvaluateBench(name);
      });
    }

    // Wire add case
    var addBtn = root.querySelector('#evAddCaseBtn');
    if (addBtn) addBtn.addEventListener('click', function () {
      evalState.inputs.push('');
      paintEvaluateBench(name);
      var last = root.querySelector('[data-ev-in="' + (evalState.inputs.length - 1) + '"]');
      if (last) last.focus();
    });

    // Wire Run All
    var runAllBtn = root.querySelector('#evRunAllBtn');
    if (runAllBtn) runAllBtn.addEventListener('click', function () {
      if (evalState.runningAll) return;
      for (var k = 0; k < evalState.inputs.length; k++) {
        var ta = root.querySelector('[data-ev-in="' + k + '"]');
        if (ta) evalState.inputs[k] = ta.value;
      }
      saveEvalSeedInputs(name);
      evalState.runningAll = true;
      paintEvaluateBench(name);
      var chain = Promise.resolve();
      evalState.inputs.forEach(function (_, idx) {
        chain = chain.then(function () { return runOneDryRun(name, idx); });
      });
      chain.then(function () {
        evalState.runningAll = false;
        paintEvaluateBench(name);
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
    var goodBtns = root.querySelectorAll('[data-ev-good]');
    for (var gi = 0; gi < goodBtns.length; gi++) {
      goodBtns[gi].addEventListener('click', function () {
        var idx = Number(this.getAttribute('data-ev-good'));
        var btn = this;
        var msg = root.querySelector('[data-ev-msg="' + idx + '"]');
        btn.disabled = true;
        fetch('/agents/' + encodeURIComponent(name) + '/evaluate/teach', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ input: evalState.inputs[idx], verdict: 'good', workflowId: evalState.primaryWorkflow }),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not save verdict');
            evalState.passed[idx] = true;
            evalState.evalCases = (evalState.evalCases || 0) + 1;
            paintEvaluateBench(name);
            refreshAutoImprove(name);
          })
          .catch(function (err) {
            btn.disabled = false;
            if (msg) msg.textContent = err.message || 'Failed';
          });
      });
    }

    // Wire Edit & Teach toggle
    var editBtns = root.querySelectorAll('[data-ev-edit]');
    for (var ei = 0; ei < editBtns.length; ei++) {
      editBtns[ei].addEventListener('click', function () {
        var idx = Number(this.getAttribute('data-ev-edit'));
        var box = root.querySelector('[data-ev-teach="' + idx + '"]');
        if (box) {
          box.hidden = !box.hidden;
          if (!box.hidden) {
            var ruleInput = box.querySelector('[data-ev-rule="' + idx + '"]');
            if (ruleInput) ruleInput.focus();
          }
        }
      });
    }
    var cancelBtns = root.querySelectorAll('[data-ev-cancel-teach]');
    for (var ci = 0; ci < cancelBtns.length; ci++) {
      cancelBtns[ci].addEventListener('click', function () {
        var idx = Number(this.getAttribute('data-ev-cancel-teach'));
        var box = root.querySelector('[data-ev-teach="' + idx + '"]');
        if (box) box.hidden = true;
      });
    }
    var saveBtns = root.querySelectorAll('[data-ev-save-teach]');
    for (var si = 0; si < saveBtns.length; si++) {
      saveBtns[si].addEventListener('click', function () {
        var idx = Number(this.getAttribute('data-ev-save-teach'));
        var btn = this;
        var ruleEl = root.querySelector('[data-ev-rule="' + idx + '"]');
        var prefEl = root.querySelector('[data-ev-pref="' + idx + '"]');
        var targetEl = root.querySelector('[data-ev-target="' + idx + '"]');
        var rule = ruleEl ? ruleEl.value.trim() : '';
        var editedOutput = prefEl ? prefEl.value.trim() : '';
        var targetSkill = targetEl ? String(targetEl.value || '').trim() : '';
        if (!rule && !editedOutput) { alert('Enter a rule or edit the output first.'); return; }
        btn.disabled = true;
        btn.textContent = 'Saving & re-testing' + String.fromCharCode(8230);
        var teachPayload = { input: evalState.inputs[idx], verdict: 'edit', rule: rule, editedOutput: editedOutput, workflowId: evalState.primaryWorkflow };
        if (targetSkill) teachPayload.skillId = targetSkill;
        fetch('/agents/' + encodeURIComponent(name) + '/evaluate/teach', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(teachPayload),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not save rule');
            evalState.evalCases = (evalState.evalCases || 0) + 1;
            refreshOverviewPanel(name);
            refreshAutoImprove(name);
            return runOneDryRun(name, idx);
          })
          .catch(function (err) {
            alert(err.message || 'Could not save rule');
            btn.disabled = false;
            btn.textContent = 'Save rule & re-test';
          });
      });
    }
  }
`
