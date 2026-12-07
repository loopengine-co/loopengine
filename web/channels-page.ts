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
      var d = r.body;
      document.getElementById('chBody').innerHTML =
        '<section class="ch-sec"><h2>Messaging apps</h2><p class="hint">Where each agent' + String.fromCharCode(8217) + 's approvals and questions go, besides the Inbox. The highlighted one is in use.</p>' + messagingHtml(d.agents) + '</section>' +
        '<section class="ch-sec" style="margin-top:22px"><h2>Incoming webhooks</h2><p class="hint">Calls that start a workflow. Their full addresses hold a key, so only its start shows here.</p>' + webhooksHtml(d.webhooks) + '</section>' +
        '<section class="ch-sec" style="margin-top:22px"><h2>API</h2>' + apiHtml(d.api) + '</section>';
    })
    .catch(function (err) { document.getElementById('chBody').innerHTML = '<p class="error">Could not load channels: ' + esc(err.message) + '</p>'; });
})();
</script>
</body>
</html>`
