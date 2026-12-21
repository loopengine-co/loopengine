// Agent Radar (/radar): the zero-friction starting screen of the
// Radar -> Build Agent -> Evaluate & Improve loop.
//
// Three fast ways to light up Radar (only ONE needed):
//   1. Scan 1 connected app (read-only MCP sample — changes nothing)
//   2. Drop a CSV / Doc or paste 3 recent emails/messages (auto-saved into Context)
//   3. Quick 3-question check (takes ~60 seconds, replaces the 15-question wall)
//
// Returns 1–3 evidence-backed Agent Cards with 1-click "Build in Shadow Mode"
// (opens the pre-filled Build Agent modal -> Evaluate dry-run bench), plus
// Ongoing Blips (Earned Graduations & Blind Spots) and saved Up Next backlog.
import { devUiCss, themeHeadHtml } from './dev-ui-styles.js'
import { consoleShellScript, consoleSidebarHtml } from './console-shell.js'
import { MASCOT_CSS, mascotSvg } from './mascot.js'

export const radarPageHtml: string = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Agent Radar</title>
${themeHeadHtml}<style>${devUiCss}${MASCOT_CSS}
  .rd { max-width: 1080px; display: grid; gap: 22px; }
  .rd-hero { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; padding: 28px 24px 24px; border: 1px solid var(--line); border-radius: 14px; background: var(--bg); }
  .rd-hero h2 { margin: 0 0 6px; font-size: 28px; font-weight: 500; letter-spacing: -0.025em; }
  .rd-hero p { margin: 0; font-size: 14px; line-height: 1.5; color: var(--ink-muted); max-width: 640px; }
  .rd-keycard { display: grid; gap: 8px; padding: 14px 18px; border-radius: 12px; background: var(--warn-soft); }
  .rd-keycard[hidden] { display: none; }
  .rd-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .rd-row input[type="password"], .rd-row input[type="text"], .rd-row select { height: 36px; border-radius: 9px; font-size: 13.5px; }
  .rd-row input[type="password"] { flex: 1 1 220px; }
  .rd-panel { display: grid; gap: 16px; padding: 20px 22px; border: 1px solid var(--line); border-radius: 14px; background: var(--bg); }
  .rd-tabs { display: inline-flex; flex-wrap: wrap; gap: 6px; }
  .rd-tab { height: 34px; padding: 0 14px; border-radius: 9px; border: 1px solid var(--line); background: var(--bg); color: var(--ink-muted); font-size: 13px; font-weight: 600; cursor: pointer; }
  .rd-tab[aria-selected="true"] { background: var(--primary); border-color: var(--primary); color: var(--on-primary); }
  .rd-pane { display: grid; gap: 12px; }
  .rd-pane[hidden] { display: none; }
  .rd-pane textarea { width: 100%; min-height: 120px; border-radius: 10px; font-size: 13.5px; line-height: 1.5; box-sizing: border-box; }
  .rd-pane input[type="text"] { width: 100%; height: 38px; border-radius: 9px; font-size: 13.5px; box-sizing: border-box; }
  .rd-apps { display: flex; flex-wrap: wrap; gap: 8px; }
  .rd-app-btn { display: inline-flex; align-items: center; gap: 8px; height: 36px; padding: 0 14px; border-radius: 10px; border: 1px solid var(--line); background: var(--surface); color: var(--ink); font-size: 13px; font-weight: 500; cursor: pointer; text-decoration: none; }
  .rd-app-btn:hover { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 8%, var(--bg)); }
  .rd-app-btn.is-picked { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, var(--bg)); font-weight: 600; }
  .rd-drop { border: 1.5px dashed var(--line); border-radius: 10px; padding: 12px 14px; font-size: 13px; color: var(--ink-muted); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; background: var(--surface); }
  .rd-drop.is-over { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 8%, var(--bg)); }
  .rd-sec-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
  .rd-sec-head h3 { margin: 0; font-size: 16px; font-weight: 600; }
  .rd-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; }
  .rd-card { display: grid; gap: 12px; align-content: start; padding: 18px 20px; border: 1px solid color-mix(in srgb, var(--accent) 20%, var(--line)); border-radius: 14px; background: color-mix(in srgb, var(--accent) 4%, var(--bg)); }
  .rd-card.is-built { opacity: .78; border-color: var(--line); background: var(--surface); }
  .rd-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
  .rd-card-title { margin: 0; font-size: 16px; font-weight: 600; color: var(--ink); }
  .rd-chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .rd-chip { display: inline-flex; align-items: center; height: 23px; padding: 0 8px; border-radius: 6px; font-size: 11.5px; font-weight: 600; background: var(--bg); border: 1px solid var(--line); color: var(--ink-muted); }
  .rd-chip.good { background: var(--good-soft); border-color: transparent; color: var(--good); }
  .rd-chip.warn { background: var(--warn-soft); border-color: transparent; color: var(--warn); }
  .rd-chip.bad { background: var(--bad-soft); border-color: transparent; color: var(--bad); }
  .rd-evidence { margin: 0; padding: 0 0 0 18px; display: grid; gap: 4px; font-size: 13px; color: var(--ink); line-height: 1.45; }
  .rd-meta { font-size: 12.5px; color: var(--ink-muted); display: grid; gap: 4px; }
  .rd-card-foot { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 2px; }
  .rd-card-foot .primary, .rd-card-foot a.primary { height: 34px; padding: 0 14px; border-radius: 9px; font-size: 13px; font-weight: 600; display: inline-flex; align-items: center; text-decoration: none; }
  .rd-card-foot .plain { height: 34px; padding: 0 12px; border-radius: 9px; border: 1px solid var(--line); background: var(--bg); color: var(--ink-muted); font-size: 12.5px; cursor: pointer; }
  .rd-blips { display: grid; gap: 10px; }
  .rd-blip { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; padding: 14px 18px; border-radius: 12px; border: 1px solid var(--line); background: var(--bg); }
  .rd-blip.graduation { border-color: color-mix(in srgb, var(--good) 40%, var(--line)); background: color-mix(in srgb, var(--good-soft) 50%, var(--bg)); }
  .rd-blip.blind_spot { border-color: color-mix(in srgb, var(--warn) 40%, var(--line)); background: color-mix(in srgb, var(--warn-soft) 50%, var(--bg)); }
  .rd-blip-text { display: grid; gap: 3px; flex: 1 1 280px; }
  .rd-blip-text b { font-size: 14px; }
  .rd-blip-text span { font-size: 13px; color: var(--ink-muted); }
  .rd-status { font-size: 13px; color: var(--ink-muted); margin: 0; }
  .rd-status.error { color: var(--bad); }
  @media (max-width: 760px) { .rd-hero .le-mascot { display: none; } }
</style>
</head>
<body data-le-page="radar">
<div class="le-app">
${consoleSidebarHtml}
<main class="le-main">
  <header class="le-topbar">
    <button type="button" class="le-menu-btn" data-le-menu aria-label="Open navigation">&#9776;</button>
    <h1 class="le-topbar-title">Agent Radar</h1>
    <span class="le-pill accent" id="rdSpacePill" hidden></span>
    <span class="le-topbar-gap"></span>
    <a class="le-btn-dark" href="/agents?build=1" data-le-build-agent>+ Build custom agent</a>
  </header>
  <div class="le-scroll"><div class="le-page">
    <div class="rd">
      <section class="rd-hero">
        <div>
          <h2>Find the next task an agent can take off your plate</h2>
          <p>Give Radar <strong>one</strong> signal from your real work &mdash; a read-only app scan, a dropped CSV/email sample, or 3 quick answers. Radar shows proof-backed agents you can launch in safe Shadow mode and evaluate in 60 seconds.</p>
        </div>
        ${mascotSvg(84)}
      </section>

      <section class="rd-keycard" id="rdKeyCard" hidden>
        <strong>First, add an AI model API key</strong>
        <p class="hint" style="margin:0">Radar needs one model key to scan signals and draft agents. Saved securely in workspace settings.</p>
        <div class="rd-row">
          <select id="rdKeyProvider"><option value="openai">OpenAI</option><option value="anthropic">Anthropic</option><option value="gemini">Google Gemini</option><option value="deepseek">DeepSeek</option><option value="kimi">Kimi</option><option value="glm">GLM</option><option value="xai">xAI</option></select>
          <input type="password" id="rdKeyValue" autocomplete="off" placeholder="Paste API key">
          <button type="button" class="le-btn-dark" id="rdKeySave">Save key</button>
        </div>
        <p class="rd-status" id="rdKeyMsg"></p>
      </section>

      <section class="rd-panel">
        <div class="rd-tabs" role="tablist" aria-label="Radar input mode">
          <button type="button" class="rd-tab" role="tab" data-rd-mode="sample" aria-selected="true">Drop file or paste examples</button>
          <button type="button" class="rd-tab" role="tab" data-rd-mode="app" aria-selected="false">Scan 1 connected app (read-only)</button>
          <button type="button" class="rd-tab" role="tab" data-rd-mode="qa" aria-selected="false">Quick 3-question check</button>
          <button type="button" class="rd-tab" role="tab" data-rd-mode="context" aria-selected="false">Scan Workspace Context</button>
        </div>

        <div class="rd-pane" data-rd-pane="sample">
          <div class="rd-drop" id="rdDrop">
            <span>Drop a <code>.pdf</code>, <code>.csv</code>, <code>.txt</code>, <code>.md</code>, or <code>.eml</code> export (tickets, invoices, emails) &mdash; or paste 3 annoying messages from this week below.</span>
            <label class="plain" style="padding:5px 10px;border:1px solid var(--line);border-radius:8px;cursor:pointer;background:var(--bg)">Choose file<input type="file" id="rdFile" accept=".pdf,.csv,.txt,.md,.eml,.json,application/pdf,text/plain,text/csv,text/markdown,message/rfc822" hidden></label>
          </div>
          <input type="text" id="rdSampleTitle" placeholder="Label (optional, e.g. Last week's customer support emails)">
          <textarea id="rdSampleText" placeholder="Paste 3-5 recent emails, support tickets, Slack requests, or CSV rows you handled by hand this week..."></textarea>
          <div class="rd-row">
            <button type="button" class="primary" id="rdScanSample">Scan with Radar</button>
            <span class="hint">Zero OAuth required. Saved to Context automatically so your new agent can use it.</span>
          </div>
        </div>

        <div class="rd-pane" data-rd-pane="app" hidden>
          <p class="hint" style="margin:0">Pick a connected app &mdash; Radar calls strictly read-only tools and changes nothing.</p>
          <div class="rd-apps" id="rdConnectedApps"><span class="hint">Loading apps&hellip;</span></div>
          <div class="rd-row">
            <button type="button" class="primary" id="rdScanApp" disabled>Scan selected app</button>
            <a href="/config?section=apps" class="hint" style="color:var(--accent-ink);font-weight:600;text-decoration:none">+ Connect an app (Stripe, GitHub, Intercom, Linear, Notion&hellip;) &rarr;</a>
          </div>
        </div>

        <div class="rd-pane" data-rd-pane="qa" hidden>
          <input type="text" id="rdQaRole" placeholder="1. What is your main work or project right now? (e.g. Shopify store ops, SaaS founder)">
          <textarea id="rdQaRepeat" style="min-height:84px" placeholder="2. What 2-3 tasks did you repeat by hand this week? (e.g. answering shipping emails, checking failed Stripe invoices, triaging GitHub issues)"></textarea>
          <input type="text" id="rdQaTools" placeholder="3. Where does that work live? (e.g. Gmail, Shopify, Stripe, GitHub, internal API)">
          <div class="rd-row">
            <button type="button" class="primary" id="rdScanQa">Find my best agents</button>
            <a href="/interview" class="hint" style="color:var(--accent-ink);text-decoration:none">Prefer a deeper back-and-forth interview? &rarr;</a>
          </div>
        </div>

        <div class="rd-pane" data-rd-pane="context" hidden>
          <p class="hint" style="margin:0">Scans everything already in your Workspace Context: connected apps, uploaded docs, learned rules, and recent agent run results.</p>
          <div class="rd-row">
            <button type="button" class="primary" id="rdScanContext">Scan Workspace Context</button>
            <a href="/context" class="hint" style="color:var(--accent-ink);text-decoration:none">Open Context &rarr;</a>
          </div>
        </div>

        <p class="rd-status" id="rdStatus"></p>
      </section>

      <section id="rdBlipsSec" hidden>
        <div class="rd-sec-head"><h3>Live Signals from Your Running Agents</h3></div>
        <div class="rd-blips" id="rdBlips"></div>
      </section>

      <section id="rdCandsSec">
        <div class="rd-sec-head"><h3 id="rdCandsTitle">Agents Worth Building</h3><span class="hint" id="rdLastScan"></span></div>
        <div class="rd-cards" id="rdCards"><p class="hint">Run a Radar scan above to discover proof-backed agents tailored to your work.</p></div>
      </section>
    </div>
  </div></div>
</main>
</div>
${consoleShellScript}
<script>
(function () {
  var esc = window.leShell.esc;
  var keyCard = document.getElementById('rdKeyCard');
  var statusEl = document.getElementById('rdStatus');
  var connectedBox = document.getElementById('rdConnectedApps');
  var scanAppBtn = document.getElementById('rdScanApp');
  var cardsBox = document.getElementById('rdCards');
  var blipsSec = document.getElementById('rdBlipsSec');
  var blipsBox = document.getElementById('rdBlips');
  var lastScanEl = document.getElementById('rdLastScan');
  var sampleTitle = document.getElementById('rdSampleTitle');
  var sampleText = document.getElementById('rdSampleText');

  var pickedAbility = '';
  var currentCandidates = [];

  function activeSpace() {
    return (window.leShell && window.leShell.space) ? window.leShell.space() : 'default';
  }
  function updateSpacePill() {
    var pill = document.getElementById('rdSpacePill');
    if (!pill || !window.leShell || !window.leShell.spaceName) return;
    var nm = window.leShell.spaceName();
    var multi = (window.leShell.spaces && window.leShell.spaces().length > 1) || activeSpace() !== 'default' || nm !== 'Default';
    pill.textContent = nm;
    pill.hidden = !multi;
  }

  function setStatus(msg, isErr) {
    statusEl.textContent = msg || '';
    statusEl.className = 'rd-status' + (isErr ? ' error' : '');
  }

  // Switch input tabs
  var tabs = document.querySelectorAll('[data-rd-mode]');
  var panes = document.querySelectorAll('[data-rd-pane]');
  function setMode(m) {
    for (var i = 0; i < tabs.length; i++) tabs[i].setAttribute('aria-selected', String(tabs[i].getAttribute('data-rd-mode') === m));
    for (var j = 0; j < panes.length; j++) panes[j].hidden = panes[j].getAttribute('data-rd-pane') !== m;
    setStatus('');
  }
  for (var ti = 0; ti < tabs.length; ti++) {
    tabs[ti].addEventListener('click', function () { setMode(this.getAttribute('data-rd-mode')); });
  }

  function rdArrayBufferToBase64(buf) {
    var bytes = new Uint8Array(buf);
    var chunks = [];
    for (var i = 0; i < bytes.length; i += 8192) {
      chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)));
    }
    return btoa(chunks.join(''));
  }

  // File picker & drag-drop for zero-OAuth sample scan (supports .pdf, .csv, .txt, .md, .eml)
  function readDroppedFile(file) {
    if (!file) return;
    var lower = String(file.name || '').toLowerCase();
    if (lower.slice(-4) === '.pdf' || file.type === 'application/pdf') {
      setStatus('Extracting text from ' + file.name + String.fromCharCode(8230));
      file.arrayBuffer().then(function (buf) {
        return fetch('/radar/extract-pdf', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ filename: file.name, dataBase64: rdArrayBufferToBase64(buf) }),
        }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); });
      }).then(function (res) {
        if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not read PDF');
        sampleTitle.value = sampleTitle.value.trim() || file.name;
        sampleText.value = String(res.body.text || '').slice(0, 24000);
        setStatus('Extracted ' + sampleText.value.length + ' chars from ' + file.name + '. Click Scan with Radar.');
      }).catch(function (err) {
        setStatus(err.message || 'Could not extract PDF text', true);
      });
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      sampleTitle.value = sampleTitle.value.trim() || file.name;
      sampleText.value = String(reader.result || '').slice(0, 24000);
      setStatus('Loaded ' + file.name + ' (' + sampleText.value.length + ' chars). Click Scan with Radar.');
    };
    reader.readAsText(file);
  }
  document.getElementById('rdFile').addEventListener('change', function (ev) {
    if (ev.target.files && ev.target.files[0]) readDroppedFile(ev.target.files[0]);
  });
  var dropZone = document.getElementById('rdDrop');
  dropZone.addEventListener('dragover', function (ev) { ev.preventDefault(); dropZone.classList.add('is-over'); });
  dropZone.addEventListener('dragleave', function () { dropZone.classList.remove('is-over'); });
  dropZone.addEventListener('drop', function (ev) {
    ev.preventDefault();
    dropZone.classList.remove('is-over');
    if (ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0]) readDroppedFile(ev.dataTransfer.files[0]);
  });

  // Inline API key setup
  document.getElementById('rdKeySave').addEventListener('click', function () {
    var provider = document.getElementById('rdKeyProvider').value;
    var value = document.getElementById('rdKeyValue').value.trim();
    var msg = document.getElementById('rdKeyMsg');
    if (!value) { msg.textContent = 'Paste an API key first.'; return; }
    msg.textContent = 'Saving' + String.fromCharCode(8230);
    fetch('/config/models/' + encodeURIComponent(provider), {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ apiKey: value }),
    })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not save key');
        document.getElementById('rdKeyValue').value = '';
        keyCard.hidden = true;
        setStatus('Model key saved. Ready to scan!');
      })
      .catch(function (err) { msg.textContent = err.message; });
  });

  function renderCards(state) {
    var cands = ((state && state.candidates) || []).filter(function (c) { return c.status !== 'dismissed'; });
    currentCandidates = cands;
    lastScanEl.textContent = state && state.lastScanAt ? 'Last scan: ' + (state.lastSource || '') + ' (' + window.leShell.ago(state.lastScanAt) + ')' : '';
    if (!cands.length) {
      cardsBox.innerHTML = '<p class="hint">No agent candidates yet. Drop a file, paste 3 real work examples, or scan a connected app above to light up Radar.</p>';
      return;
    }
    cardsBox.innerHTML = cands.map(function (c) {
      var riskCls = c.risk === 'low' ? 'good' : (c.risk === 'high' ? 'bad' : 'warn');
      var evHtml = (c.evidence || []).map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('');
      var built = c.status === 'built' && c.builtAgent;
      var actions = built
        ? '<a class="primary" href="/agents/config?agent=' + encodeURIComponent(c.builtAgent) + '&tab=evaluate">Open ' + esc(c.builtAgent) + ' &rarr;</a>'
        : '<button type="button" class="primary" data-rd-build="' + esc(c.id) + '">Build in Shadow Mode</button>' +
          '<button type="button" class="plain" data-rd-dismiss="' + esc(c.id) + '">Dismiss</button>';
      return '<article class="rd-card' + (built ? ' is-built' : '') + '">' +
        '<div class="rd-card-head"><h4 class="rd-card-title">' + esc(c.title) + '</h4>' +
          '<div class="rd-chips"><span class="rd-chip good">~' + esc(c.hoursPerWeek) + 'h/wk</span><span class="rd-chip ' + riskCls + '">' + esc(c.risk) + ' risk</span>' + (built ? '<span class="rd-chip">Built</span>' : '') + '</div></div>' +
        '<p style="margin:0;font-size:13.5px;line-height:1.5;color:var(--ink-muted)">' + esc(c.summary) + '</p>' +
        (evHtml ? '<ul class="rd-evidence">' + evHtml + '</ul>' : '') +
        '<div class="rd-meta">' +
          '<div><strong>Trigger:</strong> ' + esc(c.trigger && c.trigger.description || 'On demand') + '</div>' +
          (c.asksFirst && c.asksFirst.length ? '<div><strong>Asks you first:</strong> ' + esc(c.asksFirst.join(', ')) + '</div>' : '') +
        '</div>' +
        '<div class="rd-card-foot">' + actions + '</div>' +
      '</article>';
    }).join('');
  }

  function renderBlips(blips) {
    if (!blips || !blips.length) { blipsSec.hidden = true; return; }
    blipsSec.hidden = false;
    blipsBox.innerHTML = blips.map(function (b) {
      var act = b.kind === 'graduation'
        ? '<span style="display:flex;gap:8px;align-items:center">' +
            '<button type="button" class="primary" data-rd-grad-agent="' + esc(b.agent) + '" data-rd-grad-tool="' + esc(b.tool || '') + '">Graduate to Auto</button>' +
            '<a class="plain" style="padding:6px 10px;border:1px solid var(--line);border-radius:8px;text-decoration:none;color:var(--ink)" href="' + esc(b.href) + '">Review &rarr;</a>' +
          '</span>'
        : '<a class="le-btn-dark" href="' + esc(b.href) + '">Fix in Evaluate &rarr;</a>';
      return '<div class="rd-blip ' + esc(b.kind) + '"><div class="rd-blip-text"><b>' + esc(b.title) + '</b><span>' + esc(b.detail) + '</span></div>' + act + '</div>';
    }).join('');
  }

  blipsBox.addEventListener('click', function (ev) {
    var btn = ev.target.closest && ev.target.closest('[data-rd-grad-agent]');
    if (!btn) return;
    var agent = btn.getAttribute('data-rd-grad-agent');
    var tool = btn.getAttribute('data-rd-grad-tool');
    btn.disabled = true;
    btn.textContent = 'Graduating' + String.fromCharCode(8230);
    fetch('/radar/blips/graduate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ agent: agent, tool: tool || undefined }),
    })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (!res.ok) throw new Error((res.body && res.body.error) || 'Could not graduate rule');
        setStatus('Graduated ' + agent + (tool ? ' (' + tool + ')' : '') + ' to Auto (Allow).');
        loadState();
      })
      .catch(function (err) {
        setStatus(err.message || 'Could not graduate', true);
        btn.disabled = false;
        btn.textContent = 'Graduate to Auto';
      });
  });

  function renderApps(apps) {
    if (!apps || !apps.length) {
      connectedBox.innerHTML = '<span class="hint">No apps connected yet. Connect 1 read-only app (Stripe, GitHub, Intercom, Linear, Notion) or use the Sample tab.</span>';
      scanAppBtn.disabled = true;
      return;
    }
    if (!pickedAbility) pickedAbility = apps[0].ability;
    scanAppBtn.disabled = false;
    connectedBox.innerHTML = apps.map(function (a) {
      var on = a.ability === pickedAbility;
      return '<button type="button" class="rd-app-btn' + (on ? ' is-picked' : '') + '" data-rd-app="' + esc(a.ability) + '">' + esc(a.title) + (a.category ? ' <span class="hint">(' + esc(a.category) + ')</span>' : '') + '</button>';
    }).join('');
  }

  connectedBox.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-rd-app]');
    if (!b) return;
    pickedAbility = b.getAttribute('data-rd-app');
    var all = connectedBox.querySelectorAll('[data-rd-app]');
    for (var i = 0; i < all.length; i++) all[i].classList.toggle('is-picked', all[i] === b);
    scanAppBtn.disabled = false;
  });

  function loadState() {
    var q = new URLSearchParams(location.search);
    var autoScan = q.get('autoscan') || '';
    updateSpacePill();
    fetch('/radar/state?space=' + encodeURIComponent(activeSpace()), { headers: { accept: 'application/json' } })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        keyCard.hidden = Boolean(data.ready);
        renderApps(data.connectedApps || []);
        renderBlips(data.blips || []);
        renderCards(data.state || { candidates: [] });
        // Instant handoff from Context (/radar?autoscan=context or /radar?autoscan=app:<ability>)
        if (autoScan) {
          q.delete('autoscan');
          try { history.replaceState(null, '', '/radar' + (q.toString() ? '?' + q.toString() : '')); } catch (e) {}
          if (autoScan === 'context') {
            setMode('context');
            if (data.ready) runScan({ mode: 'context' }, document.getElementById('rdScanContext'));
            return;
          }
          if (autoScan.indexOf('app:') === 0) {
            var targetAb = autoScan.slice(4);
            pickedAbility = targetAb;
            renderApps(data.connectedApps || []);
            setMode('app');
            if (data.ready) runScan({ mode: 'app', ability: targetAb }, scanAppBtn);
            return;
          }
        }
        // If user already has connected apps and no candidates yet, default tab to app scan!
        if ((data.connectedApps || []).length && (!data.state || !(data.state.candidates || []).length)) {
          setMode('app');
        }
      })
      .catch(function (err) { setStatus('Could not load Radar: ' + err.message, true); });
  }

  function runScan(payload, btn) {
    if (btn) btn.disabled = true;
    var body = Object.assign({}, payload, { space: activeSpace() });
    setStatus('Scanning signal and spotting recurring jobs' + String.fromCharCode(8230));
    fetch('/radar/scan', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (!res.ok) throw new Error((res.body && res.body.error) || 'Scan failed');
        setStatus((res.body.state && res.body.state.lastSummary) || 'Scan complete.');
        renderCards(res.body.state);
      })
      .catch(function (err) { setStatus(err.message || 'Scan failed', true); })
      .finally(function () { if (btn) btn.disabled = false; });
  }

  document.getElementById('rdScanSample').addEventListener('click', function () {
    runScan({ mode: 'sample', sampleTitle: sampleTitle.value, sampleText: sampleText.value }, this);
  });
  scanAppBtn.addEventListener('click', function () {
    runScan({ mode: 'app', ability: pickedAbility }, this);
  });
  document.getElementById('rdScanQa').addEventListener('click', function () {
    runScan({
      mode: 'qa',
      role: document.getElementById('rdQaRole').value,
      repeatTasks: document.getElementById('rdQaRepeat').value,
      tools: document.getElementById('rdQaTools').value,
    }, this);
  });
  document.getElementById('rdScanContext').addEventListener('click', function () {
    runScan({ mode: 'context' }, this);
  });

  cardsBox.addEventListener('click', function (ev) {
    var buildBtn = ev.target.closest && ev.target.closest('[data-rd-build]');
    if (buildBtn) {
      var id = buildBtn.getAttribute('data-rd-build');
      var cand = currentCandidates.filter(function (c) { return c.id === id; })[0];
      if (cand && window.leBuildAgent) {
        window.leBuildAgent.open({
          candidateId: cand.id,
          title: cand.title,
          summary: cand.summary,
          name: cand.agentDraft && cand.agentDraft.name,
          displayName: cand.agentDraft && cand.agentDraft.displayName,
          systemPrompt: cand.agentDraft && cand.agentDraft.systemPrompt,
          instructions: cand.agentDraft && cand.agentDraft.workflowInstructions,
          trigger: cand.trigger,
          exampleInputs: cand.exampleInputs,
        });
      }
      return;
    }
    var disBtn = ev.target.closest && ev.target.closest('[data-rd-dismiss]');
    if (disBtn) {
      var did = disBtn.getAttribute('data-rd-dismiss');
      fetch('/radar/candidates/' + encodeURIComponent(did) + '/dismiss', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ space: activeSpace() }),
      })
        .then(function (r) { return r.json(); })
        .then(function (d) { if (d && d.state) renderCards(d.state); });
    }
  });

  if (window.leShell && window.leShell.spacesReady) window.leShell.spacesReady.then(updateSpacePill);
  document.addEventListener('le-space-change', function () {
    setStatus('');
    loadState();
  });

  loadState();
})();
</script>
</body>
</html>`
