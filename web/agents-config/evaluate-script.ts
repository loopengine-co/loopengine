// Evaluate & Improve tab on /agents/config?agent=<name>&tab=evaluate:
// Guided dry-run bench seeded from Agent Radar (or Build Agent modal).
// Runs real read tools while safely simulating external writes, lets the user
// click "Looks good" or "Edit & teach" (saving a human_approved Learned Rule
// in Context + updating agent instructions + adding a golden eval case),
// unpauses scheduled triggers via "Turn on", and closes the loop back to
// Agent Radar for the next candidate.
// Inline script convention: plain string concatenation, ZERO backslashes.
export const evaluateScript: string = `  // ---- Evaluate & Improve tab ----
  var evalLoadedFor = null;
  var evalState = { inputs: [], results: {}, passed: {}, schedules: [], nextCandidates: [], graduation: null, evalCases: 0, loading: false, runningAll: false };

  function renderEvaluatePlaceholder() {
    return '<div class="ev-bench" id="evBench"><p class="hint">Loading Evaluate bench' + String.fromCharCode(8230) + '</p></div>';
  }

  function loadEvaluateTab(name) {
    var root = detail.querySelector('#evBench');
    if (!root) return;
    evalLoadedFor = name;
    evalState = { inputs: [], results: {}, passed: {}, schedules: [], nextCandidates: [], graduation: null, evalCases: 0, loading: true, runningAll: false };
    root.innerHTML = '<p class="hint">Loading test cases' + String.fromCharCode(8230) + '</p>';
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
        evalState.loading = false;
        paintEvaluateBench(name);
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
      body: JSON.stringify({ input: input }),
    })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (currentName !== name) return;
        if (!res.ok) throw new Error((res.body && res.body.error) || 'Dry-run failed');
        evalState.results[idx] = {
          loading: false,
          output: res.body.output || '',
          toolsCalled: res.body.toolsCalled || [],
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
        var simHtml = res.simulatedWrites && res.simulatedWrites.length
          ? '<div class="ev-sim"><strong>Simulated write actions (not executed):</strong><ul>' +
              res.simulatedWrites.map(function (s) {
                return '<li><code>' + escapeHtml(s.tool) + '</code> <span class="hint">' + escapeHtml(JSON.stringify(s.input || {})) + '</span></li>';
              }).join('') + '</ul></div>'
          : '';
        resultHtml = '<div class="ev-out">' +
          '<div class="ev-out-head"><span>Agent draft output</span>' + (isPass ? '<span class="le-pill allow">Verified</span>' : '') + '</div>' +
          '<div class="ev-md markdown-body">' + renderMarkdownPreview(res.output || '(Empty output)') + '</div>' +
          toolsHtml + simHtml +
          '<div class="ev-judge-row">' +
            '<button type="button" class="ev-good-btn" data-ev-good="' + i + '">' + (isPass ? 'Passed ' + String.fromCharCode(10003) : 'Looks good') + '</button>' +
            '<button type="button" class="ev-edit-btn" data-ev-edit="' + i + '">Edit &amp; teach</button>' +
            '<span class="hint" data-ev-msg="' + i + '"></span>' +
          '</div>' +
          '<div class="ev-teach" data-ev-teach="' + i + '" hidden>' +
            '<label><span>1-line rule to always remember <span class="hint">(saved as a Verified Learned Rule in Context &amp; added to instructions)</span></span>' +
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
        '<div><strong>Keep the loop going</strong><p class="hint" style="margin:2px 0 0">Every rule you teach is saved as a Verified Learned Rule in Context. Ready for your next high-leverage agent?</p></div>' +
        '<div class="ev-bar-actions"><a class="ev-link-btn" href="/context">View Learned Rules in Context</a><a class="ev-link-btn primary" href="/radar">Find another agent on Radar ' + String.fromCharCode(8594) + '</a></div>' +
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
      closureHtml;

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
          loadEvaluateTab(name);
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
        body: JSON.stringify({ verdict: 'good', turnOn: true }),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not turn on schedule');
          loadEvaluateTab(name);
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
          body: JSON.stringify({ input: evalState.inputs[idx], verdict: 'good' }),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not save verdict');
            evalState.passed[idx] = true;
            evalState.evalCases = (evalState.evalCases || 0) + 1;
            paintEvaluateBench(name);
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
        var rule = ruleEl ? ruleEl.value.trim() : '';
        var editedOutput = prefEl ? prefEl.value.trim() : '';
        if (!rule && !editedOutput) { alert('Enter a rule or edit the output first.'); return; }
        btn.disabled = true;
        btn.textContent = 'Saving & re-testing' + String.fromCharCode(8230);
        fetch('/agents/' + encodeURIComponent(name) + '/evaluate/teach', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ input: evalState.inputs[idx], verdict: 'edit', rule: rule, editedOutput: editedOutput }),
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
          .then(function (res) {
            if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not save rule');
            evalState.evalCases = (evalState.evalCases || 0) + 1;
            refreshOverviewPanel(name);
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
