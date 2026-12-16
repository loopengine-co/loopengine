// The console's Keys page (/keys): the workspace's API keys and tokens,
// each tied to the sites it may be sent to. Lists the keys saved here and
// any the workspace's sources and HTTP tools already use, with what uses
// each and whether it's set; + Add key, Replace (a new value, or its
// sites) and Remove. A value is typed once and never shown again.
//
// Its data is /config/keys (web/http/keys-routes.ts). Like the other
// console pages, its inline script avoids backslashes and template
// placeholders, since it lives inside a template literal.
import { devUiCss, themeHeadHtml } from './dev-ui-styles.js'
import { consoleShellScript, consoleSidebarHtml } from './console-shell.js'

export const keysPageHtml: string = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Keys</title>
${themeHeadHtml}<style>${devUiCss}
  .ky { max-width: 980px; display: grid; gap: 16px; }
  .ky-lead { margin: 0; color: var(--ink-muted); font-size: 14px; max-width: 720px; }
  .ky-warn { padding: 12px 14px; border-radius: 10px; background: color-mix(in srgb, var(--bad) 8%, var(--bg)); font-size: 13.5px; }
  .ky-list { display: grid; gap: 10px; }
  .ky-key { display: grid; gap: 8px; padding: 14px 16px; border-radius: 12px; border: 1px solid var(--line); background: var(--bg); }
  .ky-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .ky-name { font-family: var(--mono, ui-monospace, monospace); font-size: 14px; font-weight: 600; }
  .ky-chip { display: inline-flex; align-items: center; height: 22px; padding: 0 8px; border-radius: 6px; font-size: 11.5px; font-weight: 600; background: var(--surface); color: var(--ink-muted); }
  .ky-chip.ok { color: var(--good, #2f855a); }
  .ky-chip.bad { color: var(--bad); }
  .ky-chip.site { font-family: var(--mono, ui-monospace, monospace); font-weight: 500; color: var(--ink); }
  .ky-meta { margin-left: auto; font-size: 12px; color: var(--ink-faint); }
  .ky-line { margin: 0; font-size: 13px; color: var(--ink-muted); overflow-wrap: anywhere; }
  .ky-line b { color: var(--ink); font-weight: 600; }
  .ky-line .bad { color: var(--bad); }
  .ky-actions { display: flex; gap: 10px; align-items: center; font-size: 13px; }
  .ky-link { background: none; border: 0; padding: 0; color: var(--ink-muted); font-size: 12.5px; cursor: pointer; }
  .ky-link:hover { color: var(--ink); text-decoration: underline; text-underline-offset: 3px; }
  .ky-link.danger { color: var(--bad); }
  .ky-empty { padding: 26px 22px; border: 1px dashed var(--line); border-radius: 14px; color: var(--ink-muted); font-size: 14px; }
  .ky-dialog { width: min(560px, calc(100vw - 32px)); padding: 0; border: 1px solid var(--line); border-radius: 18px; background: var(--bg); color: var(--ink); box-shadow: 0 24px 60px rgba(0, 0, 0, .22); }
  .ky-dialog::backdrop { background: rgba(20, 24, 25, .35); backdrop-filter: blur(3px); }
  .ky-dlg-head { display: flex; align-items: center; gap: 8px; padding: 16px 22px; border-bottom: 1px solid var(--line); }
  .ky-dlg-head h2 { margin: 0 auto 0 0; font-size: 18px; font-weight: 500; }
  .ky-dlg-head button { height: 34px; padding: 0 14px; border-radius: 9px; font-size: 13px; }
  .ky-field { display: grid; gap: 6px; padding: 14px 22px; border-bottom: 1px solid var(--line); }
  .ky-field label { font-size: 14px; font-weight: 500; }
  .ky-field .hint { margin: 0; }
  .ky-foot { padding: 12px 22px; font-size: 13px; color: var(--bad); min-height: 20px; }
</style>
</head>
<body data-le-page="keys">
<div class="le-app">
${consoleSidebarHtml}
<main class="le-main">
  <header class="le-topbar">
    <button type="button" class="le-menu-btn" data-le-menu aria-label="Open navigation">&#9776;</button>
    <h1 class="le-topbar-title">Keys</h1>
    <span class="le-topbar-gap"></span>
    <button type="button" class="le-btn-dark" id="kyAdd">+ Add key</button>
  </header>
  <div class="le-scroll"><div class="le-page">
    <div class="ky" id="kyPage"><p class="hint">Loading&hellip;</p></div>
  </div></div>
</main>
</div>

<dialog class="ky-dialog" id="kyDlg" aria-labelledby="kyTitle">
  <form method="dialog" id="kyForm" novalidate>
    <div class="ky-dlg-head"><h2 id="kyTitle">Add a key</h2><button type="button" data-close>Cancel</button><button type="submit" class="primary">Save</button></div>
    <div class="ky-field"><label for="kyName">Name</label><input id="kyName" maxlength="64" placeholder="e.g. GITHUB_TOKEN, STRIPE_KEY" autocomplete="off"><p class="hint">How sources and tools refer to it. Capital letters, digits and _.</p></div>
    <div class="ky-field"><label for="kyValue">Value</label><input id="kyValue" type="password" autocomplete="off" placeholder="Paste the key or token"><p class="hint" id="kyValueHint">Saved as a workspace setting and never shown again.</p></div>
    <div class="ky-field"><label for="kySites">May be sent to</label><input id="kySites" placeholder="e.g. api.github.com, *.stripe.com" autocomplete="off"><p class="hint">The sites this key is for. Sources never send it anywhere else.</p></div>
    <div class="ky-field"><label for="kyNote">Note <span class="hint">(optional)</span></label><input id="kyNote" maxlength="300" placeholder="e.g. Read-only token, made by Evan, renews in June"></div>
    <div class="ky-foot" id="kyFoot"></div>
  </form>
</dialog>
${consoleShellScript}
<script>
(function () {
  var esc = window.leShell.esc;
  var ago = window.leShell.ago;
  var page = document.getElementById('kyPage');
  var dlg = document.getElementById('kyDlg');
  var keys = [];
  var canSave = false;
  var editing = null;
  var confirming = '';
  var params = new URLSearchParams(location.search);

  function api(method, url, body) {
    var opts = { method: method, headers: { 'content-type': 'application/json' } };
    if (body !== undefined) opts.body = JSON.stringify(body);
    return fetch(url, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) throw new Error(data.error || ('HTTP ' + r.status));
        return data;
      });
    });
  }
  function useHtml(u) {
    return (u.kind === 'source' ? 'source ' : 'tool ') + '<b>' + esc(u.name) + '</b> &rarr; ' + esc(u.host || '?') + (u.allowed ? '' : ' <span class="bad">(not one of its sites: ' + (u.kind === 'source' ? 'it will fail' : 'add the site') + ')</span>');
  }
  function keyHtml(k) {
    var status = k.set ? '<span class="ky-chip ok">Set</span>' : '<span class="ky-chip bad">Missing</span>';
    var sites = k.saved
      ? k.sites.map(function (s) { return '<span class="ky-chip site">' + esc(s) + '</span>'; }).join('')
      : '<span class="ky-chip bad">Sites not set</span>';
    var used = k.usedBy.length ? '<p class="ky-line">Used by ' + k.usedBy.map(useHtml).join('; ') + '.</p>' : '<p class="ky-line">Not used by any source or tool yet.</p>';
    var unsaved = k.saved ? '' : '<p class="ky-line">Found in use, without sites: it goes wherever it&rsquo;s used. Set its sites to tie it to them' + (k.sites.length ? ' (in use on ' + esc(k.sites.join(', ')) + ')' : '') + '.</p>';
    var actions = confirming === k.name
      ? '<div class="ky-actions">Remove ' + esc(k.name) + '?' + (k.usedBy.length ? ' ' + k.usedBy.length + (k.usedBy.length === 1 ? ' thing uses' : ' things use') + ' it and will stop working.' : '') + ' <button type="button" class="ky-link danger" data-del-yes="' + esc(k.name) + '">Remove</button><button type="button" class="ky-link" data-del-no>Keep</button></div>'
      : '<div class="ky-actions"><button type="button" class="ky-link" data-edit="' + esc(k.name) + '">' + (k.saved ? 'Replace or change sites' : 'Set its sites') + '</button>' + (k.set || k.saved ? '<button type="button" class="ky-link danger" data-del="' + esc(k.name) + '">Remove</button>' : '') + '</div>';
    return '<article class="ky-key"><div class="ky-head"><span class="ky-name">' + esc(k.name) + '</span>' + status + sites + (k.updatedAt ? '<span class="ky-meta">changed ' + esc(ago(k.updatedAt)) + '</span>' : '') + '</div>' +
      (k.note ? '<p class="ky-line">' + esc(k.note) + '</p>' : '') + used + unsaved + actions + '</article>';
  }
  function render() {
    var lead = '<p class="ky-lead">API keys and tokens your sources and tools use, each tied to the sites it may be sent to. A value is typed once and never shown again. Model keys are on <a href="/config?section=models">Models</a>.</p>';
    var warn = canSave ? '' : '<p class="ky-warn">Saving a key needs the console protected by a sign-in (LOOPENGINE_ADMIN_AUTH). Until then you can see keys, but not add or replace them.</p>';
    var list = keys.length ? '<div class="ky-list">' + keys.map(keyHtml).join('') + '</div>' : '<div class="ky-empty">No keys yet. Add one with + Add key, or when a source or Context Builder asks for one.</div>';
    page.innerHTML = lead + warn + list;
    document.getElementById('kyAdd').disabled = !canSave;
  }
  function load() {
    return api('GET', '/config/keys').then(function (data) { keys = data.keys || []; canSave = !!data.canSave; render(); })
      .catch(function (err) { page.innerHTML = '<p class="ky-warn">Could not load the keys: ' + esc(err.message) + '</p>'; });
  }
  function open(k, preset) {
    editing = k || null;
    document.getElementById('kyTitle').textContent = k ? (k.saved ? 'Change ' + k.name : 'Set its sites') : 'Add a key';
    var name = document.getElementById('kyName');
    name.value = k ? k.name : ((preset && preset.name) || '');
    name.disabled = !!k;
    document.getElementById('kyValue').value = '';
    document.getElementById('kyValue').placeholder = k && k.set ? 'Saved; paste a new value to replace it' : 'Paste the key or token';
    document.getElementById('kySites').value = k ? k.sites.join(', ') : ((preset && preset.sites) || '');
    document.getElementById('kyNote').value = k && k.note ? k.note : '';
    document.getElementById('kyFoot').textContent = '';
    dlg.showModal();
    (k ? document.getElementById(k.set ? 'kySites' : 'kyValue') : name).focus();
  }
  document.getElementById('kyAdd').addEventListener('click', function () { open(null); });
  document.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', function () { dlg.close(); }); });
  document.getElementById('kyForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = document.getElementById('kyName').value.trim();
    var body = { sites: document.getElementById('kySites').value, note: document.getElementById('kyNote').value };
    var value = document.getElementById('kyValue').value;
    if (value) body.value = value;
    api('PUT', '/config/keys/' + encodeURIComponent(name), body).then(function () { dlg.close(); return load(); })
      .catch(function (err) { document.getElementById('kyFoot').textContent = err.message; });
  });
  page.addEventListener('click', function (e) {
    var t = e.target.closest('button');
    if (!t) return;
    var name;
    if ((name = t.getAttribute('data-edit'))) { open(keys.filter(function (k) { return k.name === name; })[0]); return; }
    if ((name = t.getAttribute('data-del'))) { confirming = name; render(); return; }
    if (t.hasAttribute('data-del-no')) { confirming = ''; render(); return; }
    if ((name = t.getAttribute('data-del-yes'))) { api('DELETE', '/config/keys/' + encodeURIComponent(name)).then(function () { confirming = ''; return load(); }); }
  });
  // /keys?add=NAME&site=api.github.com opens Add with them filled in (from a source or Context Builder).
  load().then(function () {
    if (params.get('add') && canSave) open(null, { name: params.get('add'), sites: params.get('site') || '' });
  });
})();
</script>
</body>
</html>
`
