// The console's Channels & API page (/channels): how the workspace talks to
// the outside, in one place. Each agent's messaging apps (where its
// approvals and questions go), every workflow's incoming webhooks, and the
// API (its address, the OpenAPI spec, signed run callbacks). Read only:
// each is set up where it lives. Its data is web/channels-overview.ts's,
// behind /channels/overview. Owners, admins and editors see it; approvers
// and viewers use the Inbox only. Like the other console pages, its inline
// script avoids backslashes and template placeholders, since it lives
// inside a template literal.
import { devUiCss, themeHeadHtml } from './dev-ui-styles.js'
import { consoleShellScript, consoleSidebarHtml } from './console-shell.js'

export const channelsPageHtml: string = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Channels &amp; API</title>
${themeHeadHtml}<style>${devUiCss}
  .ch { max-width: 1100px; display: grid; gap: 22px; }
  .ch-intro { margin: 0; color: var(--ink-muted); font-size: 13.5px; line-height: 1.55; max-width: 760px; }
  .ch-sec { display: grid; gap: 10px; }
  .ch-sec h2 { margin: 0; font-size: 16px; font-weight: 600; }
  .ch-sec > .hint { margin: 0; font-size: 13px; }
  .ch-box { border: 1px solid var(--line); border-radius: 14px; background: var(--bg); overflow: hidden; }
  .ch-row, .ch-th { display: grid; gap: 14px; align-items: center; padding: 11px 18px; border-top: 1px solid var(--line); font-size: 13px; }
  .ch-box > :first-child { border-top: 0; }
  .ch-th { padding-top: 8px; padding-bottom: 8px; background: var(--surface); font-size: 11.5px; font-weight: 500; color: var(--ink-faint); }
  .ch-msg { grid-template-columns: minmax(0, 200px) minmax(0, 1fr) auto; }
  .ch-hook { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 110px 84px 120px; }
  .ch-row a { color: var(--accent-ink); font-weight: 600; text-decoration: none; overflow-wrap: anywhere; }
  .ch-row a:hover { text-decoration: underline; }
  .ch-conns { display: flex; flex-wrap: wrap; gap: 6px; }
  .ch-conn { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 8px; background: var(--surface); font-size: 12.5px; }
  .ch-conn b { font-weight: 600; text-transform: capitalize; }
  .ch-conn .hint { font-size: 12px; overflow-wrap: anywhere; }
  .ch-conn.primary { background: var(--accent-soft); }
  .ch-none { color: var(--ink-faint); font-size: 12.5px; }
  .ch-pill { display: inline-flex; align-items: center; height: 22px; padding: 0 9px; border-radius: 999px; font-size: 12px; font-weight: 600; justify-self: start; }
  .ch-pill.on { background: var(--good-soft); color: var(--good); }
  .ch-pill.off { background: var(--surface); color: var(--ink-muted); }
  .ch-pill.draft { background: var(--warn-soft); color: var(--warn); }
  .ch-mono { font-family: var(--font-mono); font-size: 12px; color: var(--ink-muted); }
  .ch-api { display: grid; grid-template-columns: 180px minmax(0, 1fr); gap: 0; }
  .ch-api > div { padding: 11px 18px; border-top: 1px solid var(--line); font-size: 13px; }
  .ch-api > div:nth-child(-n+2) { border-top: 0; }
  .ch-api .k { color: var(--ink-muted); }
  .ch-api code { font-size: 12.5px; overflow-wrap: anywhere; }
  .ch-api ul { margin: 0; padding-left: 18px; display: grid; gap: 3px; }
  .ch-snip { display: grid; gap: 10px; padding: 14px 18px; }
  .ch-snip-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .ch-snip-bar select { height: 32px; padding: 0 10px; border-radius: 8px; font-size: 13px; max-width: 320px; }
  .ch-snip pre { margin: 0; padding: 12px 14px; border-radius: 10px; background: var(--surface); font-size: 12px; line-height: 1.55; overflow-x: auto; white-space: pre; }
  .ch-snip .le-seg button { font-size: 12.5px; }
  .ch-copy { height: 30px; padding: 0 12px; border-radius: 8px; font-size: 12.5px; font-weight: 600; margin-left: auto; }
  .ch-del { grid-template-columns: 130px minmax(0, 1.2fr) minmax(0, 0.9fr) minmax(0, 1fr) minmax(0, 1.2fr); }
  .ch-del .ok { color: var(--good); font-weight: 600; }
  .ch-del .bad { color: var(--bad); font-weight: 600; }
  .ch-empty { padding: 16px 18px; font-size: 13px; color: var(--ink-muted); }
  .error { font-size: 13px; color: var(--bad); margin: 0; }
  @media (max-width: 760px) {
    .ch-th { display: none; }
    .ch-msg, .ch-hook, .ch-api { grid-template-columns: minmax(0, 1fr); }
  }
</style>
</head>
<body data-le-page="channels">
<div class="le-app">
${consoleSidebarHtml}
<main class="le-main">
  <header class="le-topbar">
    <button type="button" class="le-menu-btn" data-le-menu aria-label="Open navigation">&#9776;</button>
    <h1 class="le-topbar-title">Channels &amp; API</h1>
  </header>
  <div class="le-scroll"><div class="le-page"><div class="ch">
    <p class="ch-intro">How your agents talk to the outside: the messaging apps their approvals and questions go to, the webhooks that start their workflows, and the API your own apps call. Each is set up where it lives: an agent's Messaging tab, a workflow's triggers.</p>
    <div id="chBody"><p class="hint">Loading&hellip;</p></div>
  </div></div></div>
</main>
</div>
${consoleShellScript}
<script>
(function () {
  var NL = String.fromCharCode(10);
  var Q = String.fromCharCode(39);
  var BSL = String.fromCharCode(92);
  var CALLBACK = 'https://your-app.example.com/loopengine/callback';
  var snip = { lang: 'curl', verify: 'js', workflow: '' };
  var overview = null;

  // How to start a workflow from your own app, in three languages. Signs
  // in with the server's admin credentials (LOOPENGINE_ADMIN_AUTH, kept in
  // your app's environment, never in its code).
  function startSnippet(url, lang) {
    var body = '{"params": {}, "callback_url": "' + CALLBACK + '"}';
    if (lang === 'ruby') return [
      'require "net/http"', 'require "json"', '',
      'uri = URI("' + url + '")',
      'req = Net::HTTP::Post.new(uri, "content-type" => "application/json")',
      'req.basic_auth(*ENV.fetch("LOOPENGINE_ADMIN_AUTH").split(":", 2))',
      'req.body = { params: {}, callback_url: "' + CALLBACK + '" }.to_json',
      'res = Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https") { |http| http.request(req) }',
      'puts res.body',
    ].join(NL);
    if (lang === 'js') return [
      'const res = await fetch("' + url + '", {',
      '  method: "POST",',
      '  headers: {',
      '    "content-type": "application/json",',
      '    authorization: "Basic " + Buffer.from(process.env.LOOPENGINE_ADMIN_AUTH).toString("base64"),',
      '  },',
      '  body: JSON.stringify({ params: {}, callback_url: "' + CALLBACK + '" }),',
      '})',
      'console.log(await res.json())',
    ].join(NL);
    return [
      'curl -X POST "' + url + '" ' + BSL,
      '  -u "$LOOPENGINE_ADMIN_AUTH" ' + BSL,
      '  -H ' + Q + 'content-type: application/json' + Q + ' ' + BSL,
      '  -d ' + Q + body + Q,
    ].join(NL);
  }
  // Checking that a callback is LoopEngine's: the X-LoopEngine-Signature
  // header is t=<seconds>,v1=<HMAC-SHA256 of "t.body">.
  function verifySnippet(lang) {
    if (lang === 'ruby') return [
      'require "openssl"', '',
      'header = request.headers["X-LoopEngine-Signature"] # "t=1733580000,v1=ab12..."',
      'parts = header.to_s.split(",").map { |p| p.split("=", 2) }.to_h',
      'signed = "#{parts["t"]}.#{request.raw_post}"',
      'expected = OpenSSL::HMAC.hexdigest("SHA256", ENV.fetch("LOOPENGINE_CALLBACK_SECRET"), signed)',
      'fresh = (Time.now.to_i - parts["t"].to_i).abs < 300',
      'head :unauthorized unless fresh && ActiveSupport::SecurityUtils.secure_compare(expected, parts["v1"].to_s)',
    ].join(NL);
    return [
      'import { verifyLoopEngineWebhook } from "loopengine"', '',
      '// In your callback route, with the request body exactly as it arrived:',
      'const ok = verifyLoopEngineWebhook(rawBody, req.headers["x-loopengine-signature"], process.env.LOOPENGINE_CALLBACK_SECRET)',
      'if (!ok) return res.status(401).end()',
    ].join(NL);
  }
  function snippetsHtml(d) {
    var base = d.api.publicUrl || location.origin;
    var wf = d.workflows.filter(function (w) { return w.agent + '/' + w.id === snip.workflow; })[0] || d.workflows[0];
    var url = base + '/agents/' + (wf ? encodeURIComponent(wf.agent) : '{agent}') + '/workflows/' + (wf ? encodeURIComponent(wf.id) : '{workflow}') + '/run';
    var tabs = function (name, current, list) {
      return '<span class="le-seg" role="tablist">' + list.map(function (l) { return '<button type="button" data-snip="' + name + '" data-lang="' + l[0] + '" aria-selected="' + (l[0] === current) + '">' + l[1] + '</button>'; }).join('') + '</span>';
    };
    return '<div class="ch-box"><div class="ch-snip">' +
      '<div class="ch-snip-bar"><b style="font-size:13px">Start a workflow</b>' +
        (d.workflows.length ? '<select data-snip-workflow aria-label="Workflow">' + d.workflows.map(function (w) { var k = w.agent + '/' + w.id; return '<option value="' + esc(k) + '"' + (wf && k === wf.agent + '/' + wf.id ? ' selected' : '') + '>' + esc(w.title) + '</option>'; }).join('') + '</select>' : '') +
        tabs('start', snip.lang, [['curl', 'curl'], ['ruby', 'Ruby'], ['js', 'JavaScript']]) +
        '<button type="button" class="ch-copy" data-copy="start">Copy</button></div>' +
      '<pre data-code="start">' + esc(startSnippet(url, snip.lang)) + '</pre>' +
      '<span class="hint">Its updates (started, waiting for approval, finished) are posted to <code>callback_url</code>, signed. Put the workflow' + String.fromCharCode(8217) + 's inputs in <code>params</code>.</span>' +
      '</div><div class="ch-snip" style="border-top:1px solid var(--line)">' +
      '<div class="ch-snip-bar"><b style="font-size:13px">Check a callback is from LoopEngine</b>' + tabs('verify', snip.verify, [['js', 'JavaScript'], ['ruby', 'Ruby']]) +
        '<button type="button" class="ch-copy" data-copy="verify">Copy</button></div>' +
      '<pre data-code="verify">' + esc(verifySnippet(snip.verify)) + '</pre>' +
      '<span class="hint"><code>LOOPENGINE_CALLBACK_SECRET</code> is the secret at <code>GET /runs/callback-secret</code> (admins); keep it in your app' + String.fromCharCode(8217) + 's environment.</span>' +
      '</div></div>';
  }

  function deliveriesHtml(list) {
    if (!list.length) return '<div class="ch-box"><div class="ch-empty">No deliveries in the last 7 days. Run callbacks show here once a run has a <code>callback_url</code>; messaging webhook deliveries, since the server started.</div></div>';
    return '<div class="ch-box"><div class="ch-th ch-del"><span>When</span><span>From</span><span>What</span><span>To</span><span>Result</span></div>' +
      list.map(function (x) {
        var result = x.ok
          ? '<span class="ok">Delivered</span>' + (x.status ? ' ' + x.status : '')
          : '<span class="bad">Failed</span>' + (x.status ? ' ' + x.status : '') + (x.error ? ' <span class="hint">' + esc(x.error) + '</span>' : '');
        var extra = [x.attempts > 1 ? x.attempts + ' attempts' : '', typeof x.durationMs === 'number' ? x.durationMs + ' ms' : ''].filter(Boolean).join(', ');
        return '<div class="ch-row ch-del"><span class="hint">' + esc(new Date(x.at).toLocaleString()) + '</span>' +
          '<span>' + esc(x.agentLabel) + (x.workflowTitle ? '<br><span class="hint">' + esc(x.workflowTitle) + '</span>' : '') + '</span>' +
          '<span>' + (x.kind === 'callback' ? 'Run callback' : 'Messaging webhook') + '<br><span class="hint">' + esc(x.event) + '</span></span>' +
          '<span class="ch-mono">' + esc(x.host || '') + '</span>' +
          '<span>' + result + (extra ? '<br><span class="hint">' + esc(extra) + '</span>' : '') + '</span></div>';
      }).join('') + '</div>';
  }

  var SENDERS = { stripe: 'Stripe', shopify: 'Shopify', github: 'GitHub', standard: 'Standard Webhooks', custom: 'Custom signature' };
  function esc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function agentUrl(agent, tab) { return '/agents/config?agent=' + encodeURIComponent(agent) + (tab ? '&tab=' + tab : ''); }

  function messagingHtml(agents) {
    if (!agents.length) return '<div class="ch-box"><div class="ch-empty">No agents yet.</div></div>';
    return '<div class="ch-box"><div class="ch-th ch-msg"><span>Agent</span><span>Where its approvals and questions go</span><span></span></div>' +
      agents.map(function (a) {
        var conns = a.connections.map(function (c) {
          return '<span class="ch-conn' + (c.primary ? ' primary' : '') + '" title="' + (c.primary ? 'In use for approvals and questions' : c.channel === 'webhook' ? 'Every event is sent here' : 'Saved, not in use') + '"><b>' + esc(c.channel) + '</b>' + (c.target ? '<span class="hint">' + esc(c.target) + '</span>' : '') + '</span>';
        }).join('');
        return '<div class="ch-row ch-msg"><a href="' + agentUrl(a.agent, 'messaging') + '">' + esc(a.label) + '</a>' +
          (a.error ? '<span class="error">' + esc(a.error) + '</span>' : conns ? '<span class="ch-conns">' + conns + '</span>' : '<span class="ch-none">Only the Inbox</span>') +
          '<a href="' + agentUrl(a.agent, 'messaging') + '">' + (conns ? 'Change' : 'Connect') + '</a></div>';
      }).join('') + '</div>';
  }

  function webhooksHtml(hooks) {
    if (!hooks.length) return '<div class="ch-box"><div class="ch-empty">No webhooks yet. Add one to a workflow to start it from Shopify, Stripe, GitHub or your own app.</div></div>';
    return '<div class="ch-box"><div class="ch-th ch-hook"><span>Workflow</span><span>Webhook</span><span>Signed by</span><span>Status</span><span>Key starts</span></div>' +
      hooks.map(function (h) {
        var url = agentUrl(h.agent, 'workflows') + '&workflow=' + encodeURIComponent(h.workflowId);
        return '<div class="ch-row ch-hook"><span><a href="' + url + '">' + esc(h.workflowTitle) + '</a><br><span class="hint">' + esc(h.agentLabel) + '</span></span>' +
          '<span>' + esc(h.name) + '</span>' +
          '<span>' + (h.sender ? esc(SENDERS[h.sender] || h.sender) : '<span class="ch-none">Not signed</span>') + '</span>' +
          '<span class="ch-pill ' + esc(h.status) + '">' + (h.status === 'on' ? 'On' : h.status === 'draft' ? 'In draft' : 'Off') + '</span>' +
          '<span class="ch-mono">' + esc(h.tokenHint) + '</span></div>';
      }).join('') + '</div>';
  }

  function apiHtml(api) {
    var base = api.publicUrl || location.origin;
    return '<div class="ch-box ch-api">' +
      '<div class="k">Address</div><div><code>' + esc(base) + '</code>' + (api.publicUrl ? '' : ' <span class="hint">(this browser' + String.fromCharCode(8217) + 's; set <code>LOOPENGINE_PUBLIC_URL</code> for links in messages)</span>') + '</div>' +
      '<div class="k">OpenAPI spec</div><div><a href="' + esc(api.openApiPath) + '" target="_blank" rel="noopener">' + esc(base + api.openApiPath) + '</a></div>' +
      '<div class="k">Common calls</div><div><ul>' +
        '<li><code>POST /agents/{agent}/workflows/{id}/run</code> starts a run</li>' +
        '<li><code>GET /agents/{agent}/runs/{run}</code> reads it</li>' +
        '<li><code>POST /pending-approvals/{id}/resolve</code> approves or denies</li>' +
      '</ul></div>' +
      '<div class="k">Run callbacks</div><div>Each run can post its updates to your app, signed in the <code>' + esc(api.callbackHeader) + '</code> header. Check them with <code>verifyLoopEngineWebhook</code>; the secret is at <code>GET /runs/callback-secret</code> (admins).</div>' +
      '<div class="k">Default webhook</div><div>' + (api.defaultWebhookHost ? 'Events for agents without a messaging app go to <code>' + esc(api.defaultWebhookHost) + '</code>' : '<span class="ch-none">None</span>') + '</div>' +
      '</div>';
  }

  fetch('/channels/overview', { cache: 'no-store' })
    .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
    .then(function (r) {
      if (!r.ok) throw new Error(r.body.error || 'request failed');
      overview = r.body;
      draw();
    })
    .catch(function (err) { document.getElementById('chBody').innerHTML = '<p class="error">Could not load channels: ' + esc(err.message) + '</p>'; });

  function draw() {
      var d = overview;
      document.getElementById('chBody').innerHTML =
        '<section class="ch-sec"><h2>Messaging apps</h2><p class="hint">Where each agent' + String.fromCharCode(8217) + 's approvals and questions go, besides the Inbox. The highlighted one is in use.</p>' + messagingHtml(d.agents) + '</section>' +
        '<section class="ch-sec" style="margin-top:22px"><h2>Incoming webhooks</h2><p class="hint">Calls that start a workflow. Their full addresses hold a key, so only its start shows here.</p>' + webhooksHtml(d.webhooks) + '</section>' +
        '<section class="ch-sec" style="margin-top:22px"><h2>API</h2>' + apiHtml(d.api) + '</section>' +
        '<section class="ch-sec" style="margin-top:22px"><h2>Connect your app</h2><p class="hint">Copy, paste, and fill in your own address.</p>' + snippetsHtml(d) + '</section>' +
        '<section class="ch-sec" style="margin-top:22px"><h2>Deliveries</h2><p class="hint">What LoopEngine sent out lately, newest first: each run' + String.fromCharCode(8217) + 's callbacks to your app, and messages to webhooks. Addresses by host only.</p>' + deliveriesHtml(d.deliveries) + '</section>';
  }
  var body = document.getElementById('chBody');
  body.addEventListener('click', function (ev) {
    var tab = ev.target.closest('[data-snip]');
    if (tab) {
      if (tab.getAttribute('data-snip') === 'start') snip.lang = tab.getAttribute('data-lang'); else snip.verify = tab.getAttribute('data-lang');
      draw();
      return;
    }
    var copy = ev.target.closest('[data-copy]');
    if (copy) {
      var code = body.querySelector('[data-code="' + copy.getAttribute('data-copy') + '"]');
      if (code && navigator.clipboard) navigator.clipboard.writeText(code.textContent).then(function () { copy.textContent = 'Copied'; setTimeout(function () { copy.textContent = 'Copy'; }, 1500); });
    }
  });
  body.addEventListener('change', function (ev) {
    var sel = ev.target.closest('[data-snip-workflow]');
    if (sel) { snip.workflow = sel.value; draw(); }
  });
})();
</script>
</body>
</html>`
