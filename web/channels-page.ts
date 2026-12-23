// The console's Channels & API page (/channels): how the workspace talks to
// the outside, in four views (?view=): Approvals (where each agent's
// approvals and questions reach people, besides the Inbox), Webhooks (other
// apps starting agent runs), Your app (a step-by-step guide to running agents
// over the API, then its reference) and Activity (what LoopEngine sent out).
// Read only: each is set up where it lives. Its data is web/channels-overview.ts's,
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
  .ch-sec h2 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 17px; font-weight: 650; }
  #chBody { display: grid; gap: 0; }
  #chNav [aria-current="true"] { background: var(--bg); color: var(--ink); box-shadow: 0 1px 2px rgba(0, 0, 0, .08); }
  #chNav .ch-count:empty { display: none; }
  .ch-sec { padding: 28px 0; scroll-margin-top: 0; }
  .ch-sec:first-child { padding-top: 0; }
  .ch-sec:last-child { padding-bottom: 0; }
  .ch-sec + .ch-sec { border-top: 1px solid var(--line); }
  .ch-count.bad { background: var(--bad-soft, #fde8e8); color: var(--bad, #b42318); }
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
  .ch-view[hidden], .ch-count[hidden], .ch-count:empty { display: none; }
  .ch-lead { margin: 0; font-size: 14px; line-height: 1.55; color: var(--ink); max-width: 760px; }
  .ch-lead + .hint { margin: -4px 0 0; }
  .ch-count { display: inline-grid; place-items: center; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; background: var(--surface-2); font-size: 11px; font-weight: 600; color: var(--ink-muted); }
  .ch-inbox { display: grid; gap: 10px; padding: 14px 18px; }
  .ch-inbox .ch-conns a { display: inline-flex; align-items: center; height: 28px; padding: 0 11px; border-radius: 8px; border: 1px solid var(--line); font-size: 12.5px; font-weight: 500; color: var(--ink); text-decoration: none; }
  .ch-inbox .ch-conns a:hover { background: var(--surface); }
  .ch-steps { display: grid; gap: 0; }
  .ch-step { display: grid; grid-template-columns: 28px minmax(0, 1fr); gap: 14px; padding: 16px 18px; border-top: 1px solid var(--line); }
  .ch-step:first-child { border-top: 0; }
  .ch-step-n { width: 26px; height: 26px; border-radius: 999px; display: grid; place-items: center; background: var(--accent-soft); color: var(--accent-ink); font-size: 12.5px; font-weight: 700; }
  .ch-step-body { display: grid; gap: 8px; min-width: 0; }
  .ch-step-body b { font-size: 14px; font-weight: 600; }
  .ch-step-body > .hint { margin: 0; line-height: 1.5; }
  .ch-step .ch-snip { padding: 0; }
  .ch-cta { justify-self: start; display: inline-flex; align-items: center; height: 32px; padding: 0 14px; border-radius: 9px; background: var(--primary); color: var(--on-primary); font-size: 13px; font-weight: 600; text-decoration: none; }
  .ch-cta:hover { opacity: .88; }
  details.ch-ref > summary { cursor: pointer; font-size: 13px; font-weight: 600; padding: 4px 0; }
  details.ch-ref[open] > summary { margin-bottom: 10px; }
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
    <nav class="le-seg" aria-label="Sections" id="chNav"><button type="button" data-go="approvals" aria-current="true">Approvals</button><button type="button" data-go="webhooks" aria-current="false">Webhooks <span class="ch-count" data-count="webhooks"></span></button><button type="button" data-go="api" aria-current="false">Your app</button><button type="button" data-go="activity" aria-current="false">Activity <span class="ch-count bad" data-count="activity"></span></button></nav>
  </header>
  <div class="le-scroll"><div class="le-page"><div class="ch">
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
  var snip = { lang: 'curl', verify: 'js', agent: '' };
  // How an app signs in: on LoopEngine Cloud (a hosting router signs the
  // console's requests) with an API key from the workspace dashboard, sent
  // as a bearer token; on your own server with its admin login
  // (LOOPENGINE_ADMIN_AUTH, user:password, as Basic auth).
  var auth = { hosted: false, dashboardUrl: '' };
  var overview = null;

  // How to run an agent from your own app, in the languages and frameworks
  // apps are written in. Each signs in with the server's admin login
  // (LOOPENGINE_ADMIN_AUTH, kept in the app's environment, never in its
  // code), so it runs on a server: a Vue or React page calls its own server
  // route (Next.js, Nuxt), which makes the call.
  var START_LANGS = [['curl', 'curl'], ['js', 'Node.js'], ['next', 'Next.js'], ['vue', 'Vue (Nuxt)'], ['python', 'Python'], ['laravel', 'Laravel'], ['ruby', 'Ruby'], ['go', 'Go'], ['java', 'Java']];
  var VERIFY_LANGS = [['js', 'Node.js'], ['next', 'Next.js'], ['vue', 'Vue (Nuxt)'], ['python', 'Python'], ['laravel', 'Laravel'], ['ruby', 'Ruby'], ['go', 'Go'], ['java', 'Java']];
  var SAMPLE_PROMPT = 'Check order #1001 and flag any delays';
  function authJs(bang) {
    return auth.hosted ? 'authorization: "Bearer " + process.env.LOOPENGINE_API_KEY' + (bang ? '!' : '') + ','
      : 'authorization: "Basic " + Buffer.from(process.env.LOOPENGINE_ADMIN_AUTH' + (bang ? '!' : '') + ').toString("base64"),';
  }
  function startSnippet(url, lang) {
    var body = '{"prompt": "' + SAMPLE_PROMPT + '"}';
    if (lang === 'ruby') return [
      'require "net/http"', 'require "json"', '',
      'uri = URI("' + url + '")',
      'req = Net::HTTP::Post.new(uri, "content-type" => "application/json")',
      auth.hosted ? 'req["authorization"] = "Bearer " + ENV.fetch("LOOPENGINE_API_KEY")' : 'req.basic_auth(*ENV.fetch("LOOPENGINE_ADMIN_AUTH").split(":", 2))',
      'req.body = { prompt: "' + SAMPLE_PROMPT + '" }.to_json',
      'res = Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https") { |http| http.request(req) }',
      'puts res.body',
    ].join(NL);
    if (lang === 'js') return [
      'const res = await fetch("' + url + '", {',
      '  method: "POST",',
      '  headers: {',
      '    "content-type": "application/json",',
      '    ' + authJs(false),
      '  },',
      '  body: JSON.stringify({ prompt: "' + SAMPLE_PROMPT + '" }),',
      '})',
      'console.log(await res.json()) // { runId } — add wait: true to wait for the reply',
    ].join(NL);
    if (lang === 'next') return [
      '// app/api/run-agent/route.ts: runs on your server, so the login stays out of the browser.',
      '// Your pages call it: await fetch("/api/run-agent", { method: "POST", body: JSON.stringify({ prompt: "..." }) })',
      'export async function POST(req: Request) {',
      '  const { prompt } = await req.json()',
      '  const res = await fetch("' + url + '", {',
      '    method: "POST",',
      '    headers: {',
      '      "content-type": "application/json",',
      '      ' + authJs(true),
      '    },',
      '    body: JSON.stringify({ prompt }),',
      '  })',
      '  return Response.json(await res.json(), { status: res.status })',
      '}',
    ].join(NL);
    if (lang === 'vue') return [
      '// server/api/run-agent.post.ts (Nuxt): runs on your server, so the login stays out of the browser.',
      'export default defineEventHandler(async (event) => {',
      '  const { prompt } = await readBody(event)',
      '  return await $fetch("' + url + '", {',
      '    method: "POST",',
      '    headers: { ' + authJs(true).replace(/,$/, '') + ' },',
      '    body: { prompt },',
      '  })',
      '})', '',
      '// In a Vue component:',
      '// const run = await $fetch("/api/run-agent", { method: "POST", body: { prompt: "' + SAMPLE_PROMPT + '" } })',
    ].join(NL);
    if (lang === 'python') return [
      'import os', 'import requests', '',
    ].concat(auth.hosted ? [
      'res = requests.post(',
      '    "' + url + '",',
      '    headers={"authorization": "Bearer " + os.environ["LOOPENGINE_API_KEY"]},',
    ] : [
      'user, password = os.environ["LOOPENGINE_ADMIN_AUTH"].split(":", 1)',
      'res = requests.post(',
      '    "' + url + '",',
      '    auth=(user, password),',
    ]).concat([
      '    json={"prompt": "' + SAMPLE_PROMPT + '"},',
      ')',
      'print(res.json())',
    ]).join(NL);
    if (lang === 'laravel') return [
      'use Illuminate' + BSL + 'Support' + BSL + 'Facades' + BSL + 'Http;', '',
    ].concat(auth.hosted ? [
      '// config/services.php: "loopengine" => ["key" => env("LOOPENGINE_API_KEY"), "callback_secret" => env("LOOPENGINE_CALLBACK_SECRET")],', '',
      '$res = Http::withToken(config("services.loopengine.key"))->post("' + url + '", [',
    ] : [
      '// config/services.php: "loopengine" => ["auth" => env("LOOPENGINE_ADMIN_AUTH"), "callback_secret" => env("LOOPENGINE_CALLBACK_SECRET")],',
      '[$user, $password] = explode(":", config("services.loopengine.auth"), 2);', '',
      '$res = Http::withBasicAuth($user, $password)->post("' + url + '", [',
    ]).concat([
      '    "prompt" => "' + SAMPLE_PROMPT + '",',
      ']);', '',
      'return $res->json();',
    ]).join(NL);
    if (lang === 'go') return [
      'body, _ := json.Marshal(map[string]any{',
      '    "prompt": "' + SAMPLE_PROMPT + '",',
      '})',
      'req, _ := http.NewRequest("POST", "' + url + '", bytes.NewReader(body))',
      'req.Header.Set("content-type", "application/json")',
    ].concat(auth.hosted ? [
      'req.Header.Set("authorization", "Bearer "+os.Getenv("LOOPENGINE_API_KEY"))', '',
    ] : [
      'user, password, _ := strings.Cut(os.Getenv("LOOPENGINE_ADMIN_AUTH"), ":")',
      'req.SetBasicAuth(user, password)', '',
    ]).concat([
      'res, err := http.DefaultClient.Do(req)',
      'if err != nil {', '    log.Fatal(err)', '}',
      'defer res.Body.Close()',
      'var run map[string]any',
      'json.NewDecoder(res.Body).Decode(&run)',
      'fmt.Println(run)',
    ]).join(NL);
    if (lang === 'java') return [
      '// Java 15+, with its own HTTP client',
      'import java.net.URI;',
      'import java.net.http.HttpClient;',
      'import java.net.http.HttpRequest;',
      'import java.net.http.HttpResponse;',
      'import java.util.Base64;', '',
      auth.hosted ? 'var auth = "Bearer " + System.getenv("LOOPENGINE_API_KEY");' : 'var auth = "Basic " + Base64.getEncoder().encodeToString(System.getenv("LOOPENGINE_ADMIN_AUTH").getBytes());',
      'var body = """',
      '    {"prompt": "' + SAMPLE_PROMPT + '"}',
      '    """;',
      'var req = HttpRequest.newBuilder(URI.create("' + url + '"))',
      '    .header("content-type", "application/json")',
      '    .header("authorization", auth)',
      '    .POST(HttpRequest.BodyPublishers.ofString(body))',
      '    .build();',
      'var res = HttpClient.newHttpClient().send(req, HttpResponse.BodyHandlers.ofString());',
      'System.out.println(res.body());',
    ].join(NL);
    return [
      'curl -X POST "' + url + '" ' + BSL,
      (auth.hosted ? '  -H "authorization: Bearer $LOOPENGINE_API_KEY" ' : '  -u "$LOOPENGINE_ADMIN_AUTH" ') + BSL,
      '  -H ' + Q + 'content-type: application/json' + Q + ' ' + BSL,
      '  -d ' + Q + body + Q,
    ].join(NL);
  }
  // Checking that a callback is LoopEngine's: the X-LoopEngine-Signature
  // header is t=<seconds>,v1=<hex HMAC-SHA256 of "t.body">, at most five
  // minutes old.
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
    if (lang === 'next') return [
      'import { verifyLoopEngineWebhook } from "loopengine"', '',
      '// app/api/loopengine/callback/route.ts',
      'export async function POST(req: Request) {',
      '  const raw = await req.text() // the body exactly as it arrived',
      '  const signature = req.headers.get("x-loopengine-signature") ?? undefined',
      '  if (!verifyLoopEngineWebhook(raw, signature, process.env.LOOPENGINE_CALLBACK_SECRET!)) {',
      '    return new Response(null, { status: 401 })',
      '  }',
      '  const update = JSON.parse(raw) // update.event: run.started, run.awaiting_approval, run.done, run.failed',
      '  return new Response(null, { status: 204 })',
      '}',
    ].join(NL);
    if (lang === 'vue') return [
      'import { verifyLoopEngineWebhook } from "loopengine"', '',
      '// server/api/loopengine/callback.post.ts (Nuxt): checked on your server, never in the browser',
      'export default defineEventHandler(async (event) => {',
      '  const raw = (await readRawBody(event)) ?? "" // the body exactly as it arrived',
      '  const signature = getHeader(event, "x-loopengine-signature")',
      '  if (!verifyLoopEngineWebhook(raw, signature, process.env.LOOPENGINE_CALLBACK_SECRET!)) {',
      '    throw createError({ statusCode: 401 })',
      '  }',
      '  const update = JSON.parse(raw) // update.event: run.started, run.awaiting_approval, run.done, run.failed',
      '  setResponseStatus(event, 204)',
      '  return null',
      '})', '',
      '// Your Vue pages then show what your server stored, e.g. a run waiting for approval.',
    ].join(NL);
    if (lang === 'python') return [
      'import hashlib, hmac, os, time', '',
      '# In your callback view, with the body exactly as it arrived (Flask shown):',
      'header = request.headers.get("X-LoopEngine-Signature", "")',
      'parts = dict(p.split("=", 1) for p in header.split(",") if "=" in p)',
      'signed = parts.get("t", "") + "." + request.get_data(as_text=True)',
      'expected = hmac.new(os.environ["LOOPENGINE_CALLBACK_SECRET"].encode(), signed.encode(), hashlib.sha256).hexdigest()',
      'fresh = abs(time.time() - int(parts.get("t", "0"))) < 300',
      'if not (fresh and hmac.compare_digest(expected, parts.get("v1", ""))):',
      '    abort(401)',
    ].join(NL);
    if (lang === 'laravel') return [
      '// In your callback controller, with the body exactly as it arrived:',
      '$parts = [];',
      'foreach (explode(",", $request->header("X-LoopEngine-Signature", "")) as $piece) {',
      '    [$k, $v] = array_pad(explode("=", $piece, 2), 2, "");',
      '    $parts[$k] = $v;',
      '}',
      '$signed = ($parts["t"] ?? "") . "." . $request->getContent();',
      '$expected = hash_hmac("sha256", $signed, config("services.loopengine.callback_secret"));',
      '$fresh = abs(time() - (int) ($parts["t"] ?? 0)) < 300;',
      'abort_unless($fresh && hash_equals($expected, $parts["v1"] ?? ""), 401);',
    ].join(NL);
    if (lang === 'go') return [
      '// In your callback handler, with the body exactly as it arrived:',
      'func fromLoopEngine(r *http.Request, body []byte) bool {',
      '    parts := map[string]string{}',
      '    for _, p := range strings.Split(r.Header.Get("X-LoopEngine-Signature"), ",") {',
      '        if k, v, ok := strings.Cut(p, "="); ok {',
      '            parts[k] = v',
      '        }',
      '    }',
      '    t, err := strconv.ParseInt(parts["t"], 10, 64)',
      '    if err != nil || time.Since(time.Unix(t, 0)).Abs() > 5*time.Minute {',
      '        return false',
      '    }',
      '    mac := hmac.New(sha256.New, []byte(os.Getenv("LOOPENGINE_CALLBACK_SECRET")))',
      '    mac.Write([]byte(parts["t"] + "." + string(body)))',
      '    return hmac.Equal([]byte(hex.EncodeToString(mac.Sum(nil))), []byte(parts["v1"]))',
      '}',
    ].join(NL);
    if (lang === 'java') return [
      '// Java 17+; in your callback controller (Spring shown), with the body exactly as it arrived',
      'import java.nio.charset.StandardCharsets;',
      'import java.security.MessageDigest;',
      'import java.util.HashMap;',
      'import java.util.HexFormat;',
      'import javax.crypto.Mac;',
      'import javax.crypto.spec.SecretKeySpec;', '',
      '@PostMapping("/loopengine/callback")',
      'ResponseEntity<Void> callback(@RequestHeader("X-LoopEngine-Signature") String header, @RequestBody String raw) throws Exception {',
      '    var parts = new HashMap<String, String>();',
      '    for (var p : header.split(",")) {',
      '        var kv = p.split("=", 2);',
      '        if (kv.length == 2) parts.put(kv[0], kv[1]);',
      '    }',
      '    var mac = Mac.getInstance("HmacSHA256");',
      '    mac.init(new SecretKeySpec(System.getenv("LOOPENGINE_CALLBACK_SECRET").getBytes(StandardCharsets.UTF_8), "HmacSHA256"));',
      '    var expected = HexFormat.of().formatHex(mac.doFinal((parts.get("t") + "." + raw).getBytes(StandardCharsets.UTF_8)));',
      '    var fresh = Math.abs(System.currentTimeMillis() / 1000 - Long.parseLong(parts.getOrDefault("t", "0"))) < 300;',
      '    var same = MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), parts.getOrDefault("v1", "").getBytes(StandardCharsets.UTF_8));',
      '    if (!fresh || !same) return ResponseEntity.status(401).build();',
      '    // The update: run.started, run.awaiting_approval, run.done or run.failed',
      '    return ResponseEntity.noContent().build();',
      '}',
    ].join(NL);
    return [
      'import { verifyLoopEngineWebhook } from "loopengine"', '',
      '// In your callback route, with the request body exactly as it arrived:',
      'const ok = verifyLoopEngineWebhook(rawBody, req.headers["x-loopengine-signature"], process.env.LOOPENGINE_CALLBACK_SECRET)',
      'if (!ok) return res.status(401).end()',
    ].join(NL);
  }
  // How an app signs in, said under Start an agent run.
  function signInHint() {
    var RSQ = String.fromCharCode(8217);
    if (auth.hosted) return 'It signs in with an API key, kept in your app' + RSQ + 's environment as <code>LOOPENGINE_API_KEY</code>: create one under API keys in your ' +
      (auth.dashboardUrl ? '<a href="' + esc(auth.dashboardUrl) + '">workspace dashboard</a>' : 'workspace dashboard') + '. A key can be limited to running agents or deciding approvals, and to specific agents.';
    return 'It signs in with this server' + RSQ + 's admin login: <code>LOOPENGINE_ADMIN_AUTH</code> in the server' + RSQ + 's <code>.env</code>, as <code>user:password</code>, kept in your app' + RSQ + 's environment too. ' +
      '<strong>It has full access to the workspace</strong>, so use it only from your server, never in a browser or mobile app.';
  }
  // Your app: calling agents from your own code, as three steps, then the
  // reference (address, OpenAPI spec, default webhook) folded underneath.
  function apiViewHtml(d) {
    var api = d.api;
    var base = api.publicUrl || location.origin;
    var ag = d.agents.filter(function (a) { return a.agent === snip.agent; })[0] || d.agents[0];
    var url = base + '/agents/' + (ag ? encodeURIComponent(ag.agent) : '{agent}') + '/run';
    var tabs = function (name, current, list) {
      return '<span class="le-seg" role="tablist">' + list.map(function (l) { return '<button type="button" data-snip="' + name + '" data-lang="' + l[0] + '" aria-selected="' + (l[0] === current) + '">' + l[1] + '</button>'; }).join('') + '</span>';
    };
    var step = function (n, title, body) {
      return '<div class="ch-step"><span class="ch-step-n">' + n + '</span><div class="ch-step-body"><b>' + title + '</b>' + body + '</div></div>';
    };
    var RSQ = String.fromCharCode(8217);
    return '<p class="ch-lead">Run your agents from your own app (Laravel, Next.js, Vue, Python, Rails, Go, Java, anything that speaks HTTP), and hear back when they need a person or finish.</p>' +
      '<div class="ch-box ch-steps">' +
        step(1, 'Start an agent run',
          '<p class="hint">Your app sends one request with a <code>prompt</code> describing the job. Returns <code>202 { "runId" }</code> right away, or pass <code>"wait": true</code> to wait for the reply. ' + signInHint() + '</p>' +
          '<div class="ch-snip"><div class="ch-snip-bar">' +
            (d.agents.length ? '<select data-snip-agent aria-label="Agent">' + d.agents.map(function (a) { return '<option value="' + esc(a.agent) + '"' + (ag && a.agent === ag.agent ? ' selected' : '') + '>' + esc(a.label) + (a.label !== a.agent ? ' (' + esc(a.agent) + ')' : '') + '</option>'; }).join('') + '</select>' : '<span class="hint">No agents yet: the address shows {agent}.</span>') +
            tabs('start', snip.lang, START_LANGS) +
            '<button type="button" class="ch-copy" data-copy="start">Copy</button></div>' +
          '<pre data-code="start">' + esc(startSnippet(url, snip.lang)) + '</pre></div>') +
        step(2, 'Get its updates, and check they' + RSQ + 're from LoopEngine',
          '<p class="hint">Pass <code>"callback_url": "https://your-app.example.com/loopengine/callback"</code> in your run request (and optionally <code>"decisions": "callback"</code> to handle approvals inside your app), or configure <strong>Your app</strong> on the agent' + RSQ + 's ' + (ag ? '<a href="' + agentUrl(ag.agent, 'channels') + '">Channels tab</a>' : 'Channels tab') + '. Each update (<code>run.started</code>, <code>run.awaiting_approval</code>, <code>run.done</code>, <code>run.failed</code>) is signed in the <code>' + esc(api.callbackHeader) + '</code> header; check it before trusting the body. The signing secret is at <code>GET /runs/callback-secret</code> (admins); keep it in your app as <code>LOOPENGINE_CALLBACK_SECRET</code>.</p>' +
          '<div class="ch-snip"><div class="ch-snip-bar">' + tabs('verify', snip.verify, VERIFY_LANGS) +
            '<button type="button" class="ch-copy" data-copy="verify">Copy</button></div>' +
          '<pre data-code="verify">' + esc(verifySnippet(snip.verify)) + '</pre></div>') +
        step(3, 'Approve from your app (optional)',
          '<p class="hint">When an update says a run is waiting, your app can show it to the right person and resolve it with <code>POST /pending-approvals/{id}/resolve</code> or answer questions with <code>POST /pending-questions/{id}/answer</code>' + (auth.hosted ? ' (its API key needs to be allowed to decide approvals)' : '') + '. Or leave it to the Inbox and the agent' + RSQ + 's messaging app.</p>') +
      '</div>' +
      '<details class="ch-ref"><summary>Reference</summary><div class="ch-box ch-api">' +
        '<div class="k">Address</div><div><code>' + esc(base) + '</code>' + (api.publicUrl ? '' : ' <span class="hint">(this browser' + RSQ + 's; set <code>LOOPENGINE_PUBLIC_URL</code> for links in messages)</span>') + '</div>' +
        '<div class="k">OpenAPI spec</div><div><a href="' + esc(api.openApiPath) + '" target="_blank" rel="noopener">' + esc(base + api.openApiPath) + '</a> <span class="hint">every endpoint, for your API client</span></div>' +
        '<div class="k">Start an agent run</div><div><code>POST /agents/{agent}/run</code> <span class="hint">body: <code>{ prompt, wait?, callback_url?, decisions?, customer_id? }</code></span></div>' +
        '<div class="k">Chat &amp; streaming</div><div><code>POST /agents/{agent}/messages</code> and <code>POST /agents/{agent}/messages/stream</code> <span class="hint">multi-turn chat / SSE with <code>{ message, sessionId? }</code></span></div>' +
        '<div class="k">Read runs &amp; trace</div><div><code>GET /agents/{agent}/runs</code>, <code>GET /agents/{agent}/runs/{runId}</code>, <code>GET /agents/{agent}/runs/{runId}/trace</code></div>' +
        '<div class="k">Run feedback</div><div><code>POST /agents/{agent}/runs/{runId}/feedback</code> <span class="hint">verdict or edited output &mdash; feeds Evals &amp; Self-Improve</span></div>' +
        '<div class="k">Default webhook</div><div>' + (api.defaultWebhookHost ? 'Events for agents without a messaging app go to <code>' + esc(api.defaultWebhookHost) + '</code>' : '<span class="ch-none">None</span>') + '</div>' +
      '</div></details>';
  }

  function deliveriesHtml(list) {
    if (!list.length) return '<div class="ch-box"><div class="ch-empty">Nothing sent out in the last 7 days. Run updates show here once runs pass <code>callback_url</code>, and messages to webhooks once an agent has a webhook channel configured.</div></div>';
    return '<div class="ch-box"><div class="ch-th ch-del"><span>When</span><span>From</span><span>What</span><span>To</span><span>Result</span></div>' +
      list.map(function (x) {
        var result = x.ok
          ? '<span class="ok">Delivered</span>' + (x.status ? ' ' + x.status : '')
          : '<span class="bad">Failed</span>' + (x.status ? ' ' + x.status : '') + (x.error ? ' <span class="hint">' + esc(x.error) + '</span>' : '');
        var extra = [x.attempts > 1 ? x.attempts + ' attempts' : '', typeof x.durationMs === 'number' ? x.durationMs + ' ms' : ''].filter(Boolean).join(', ');
        var sub = x.workflowTitle && x.workflowTitle !== 'main' && x.workflowTitle !== x.agentLabel ? '<br><span class="hint">' + esc(x.workflowTitle) + '</span>' : '';
        return '<div class="ch-row ch-del"><span class="hint">' + esc(new Date(x.at).toLocaleString()) + '</span>' +
          '<span>' + esc(x.agentLabel) + sub + '</span>' +
          '<span>' + (x.kind === 'callback' ? 'Update to your app' : 'Message to a webhook') + '<br><span class="hint">' + esc(x.event) + '</span></span>' +
          '<span class="ch-mono">' + esc(x.host || '') + '</span>' +
          '<span>' + result + (extra ? '<br><span class="hint">' + esc(extra) + '</span>' : '') + '</span></div>';
      }).join('') + '</div>';
  }

  var SENDERS = { stripe: 'Stripe', shopify: 'Shopify', github: 'GitHub', standard: 'Standard Webhooks', custom: 'Custom signature' };
  function esc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function agentUrl(agent, tab) { return '/agents/config?agent=' + encodeURIComponent(agent) + (tab ? '&tab=' + tab : ''); }

  // Approvals: agents that also use a messaging app, a row each; the rest,
  // Inbox only, as one line of links to set one up.
  function messagingHtml(agents) {
    if (!agents.length) return '<div class="ch-box"><div class="ch-empty">No agents yet. <a href="/agents?build=1">Build one</a>.</div></div>';
    var withApps = agents.filter(function (a) { return a.error || a.connections.length; });
    var inboxOnly = agents.filter(function (a) { return !a.error && !a.connections.length; });
    var rows = withApps.map(function (a) {
      var conns = a.connections.map(function (c) {
        return '<span class="ch-conn' + (c.primary ? ' primary' : '') + '" title="' + (c.primary ? 'Approvals and questions go here' : c.channel === 'webhook' ? 'Every approval and question is sent to your app' : 'Saved, not in use') + '"><b>' + esc(c.channel === 'webhook' ? 'your app' : c.channel) + '</b>' + (c.target ? '<span class="hint">' + esc(c.target) + '</span>' : '') + (c.primary ? '<span class="hint">in use</span>' : '') + '</span>';
      }).join('');
      return '<div class="ch-row ch-msg"><a href="' + agentUrl(a.agent, 'channels') + '">' + esc(a.label) + '</a>' +
        (a.error ? '<span class="error">' + esc(a.error) + '</span>' : '<span class="ch-conns">' + conns + '</span>') +
        '<a href="' + agentUrl(a.agent, 'channels') + '">Change</a></div>';
    }).join('');
    return (rows ? '<div class="ch-box"><div class="ch-th ch-msg"><span>Agent</span><span>Also sends approvals to</span><span></span></div>' + rows + '</div>' : '') +
      (inboxOnly.length ? '<div class="ch-box"><div class="ch-inbox"><span class="hint">' + (withApps.length ? 'Only in the Inbox' : 'Every agent uses only the Inbox for now') + ' (' + inboxOnly.length + '). Choose one to add Slack, Telegram, Lark or email:</span>' +
        '<span class="ch-conns">' + inboxOnly.map(function (a) { return '<a href="' + agentUrl(a.agent, 'channels') + '">' + esc(a.label) + ' ' + String.fromCharCode(8594) + '</a>'; }).join('') + '</span></div></div>' : '');
  }

  function webhooksHtml(hooks) {
    if (!hooks.length) return '<div class="ch-box ch-steps">' +
      '<div class="ch-step"><span class="ch-step-n">1</span><div class="ch-step-body"><b>Open an agent</b><p class="hint">Pick the agent another app should trigger, like a support or billing agent when Stripe reports a dispute.</p></div></div>' +
      '<div class="ch-step"><span class="ch-step-n">2</span><div class="ch-step-body"><b>Add a webhook under Setup ' + String.fromCharCode(8594) + ' How this agent runs</b><p class="hint">Give it a task prompt and optional signature check (Stripe, Shopify, GitHub, Standard Webhooks) so LoopEngine verifies each call.</p></div></div>' +
      '<div class="ch-step"><span class="ch-step-n">3</span><div class="ch-step-body"><b>Paste its address into that app</b><p class="hint">Each call then starts a run on your agent.</p><a class="ch-cta" href="/agents">Choose an agent ' + String.fromCharCode(8594) + '</a></div></div>' +
      '</div>';
    return '<div class="ch-box"><div class="ch-th ch-hook"><span>Agent it starts</span><span>Webhook</span><span>Sent by</span><span>Status</span><span>Key starts</span></div>' +
      hooks.map(function (h) {
        var url = '/agents/config?agent=' + encodeURIComponent(h.agent);
        return '<div class="ch-row ch-hook"><span><a href="' + url + '">' + esc(h.agentLabel) + '</a></span>' +
          '<span>' + esc(h.name) + '</span>' +
          '<span>' + (h.sender ? esc(SENDERS[h.sender] || h.sender) : '<span class="ch-none">Not signed</span>') + '</span>' +
          '<span class="ch-pill ' + esc(h.status) + '">' + (h.status === 'on' ? 'On' : h.status === 'draft' ? 'In draft' : 'Off') + '</span>' +
          '<span class="ch-mono">' + esc(h.tokenHint) + '</span></div>';
      }).join('') + '</div>';
  }

  Promise.resolve(window.leShell && leShell.settings ? leShell.settings() : null).then(function (st) {
    var si = st && st.signIn;
    if (!si || si.mode !== 'hosted') return;
    auth.hosted = true;
    auth.dashboardUrl = typeof si.dashboardUrl === 'string' && /^https?:[/][/]/.test(si.dashboardUrl) ? si.dashboardUrl : '';
    if (overview) draw();
  }).catch(function () {});
  fetch('/channels/overview', { cache: 'no-store' })
    .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
    .then(function (r) {
      if (!r.ok) throw new Error(r.body.error || 'request failed');
      overview = r.body;
      draw();
    })
    .catch(function (err) { document.getElementById('chBody').innerHTML = '<p class="error">Could not load channels: ' + esc(err.message) + '</p>'; });

  // One page, its four parts in turn: approvals, webhooks, your app and
  // what was sent. An older ?view= link scrolls to its part.
  var VIEWS = ['approvals', 'webhooks', 'api', 'activity'];
  var asked = new URLSearchParams(location.search).get('view');
  var scrollTo = VIEWS.indexOf(asked) > 0 ? asked : null;
  function sec(id, title, lead, hint, html) {
    return '<section class="ch-sec" id="ch-' + id + '"><h2>' + title + '</h2>' + (lead ? '<p class="ch-lead">' + lead + '</p>' : '') + (hint ? '<p class="hint">' + hint + '</p>' : '') + html + '</section>';
  }
  function draw() {
    var d = overview;
    var RSQ = String.fromCharCode(8217);
    var failed = d.deliveries.filter(function (x) { return !x.ok; }).length;
    var navCount = function (k, n) { var el = document.querySelector('[data-count="' + k + '"]'); if (el) el.textContent = n ? String(n) : ''; };
    navCount('webhooks', d.webhooks.length);
    navCount('activity', failed);
    var count = function (n, cls) { return n ? ' <span class="ch-count' + (cls ? ' ' + cls : '') + '">' + n + '</span>' : ''; };
    document.getElementById('chBody').innerHTML =
      sec('approvals', 'Approvals and questions', 'Approvals and questions always land in the <a href="/inbox">Inbox</a>. An agent can also send them where your team already is: Slack, Telegram, Lark or email.', 'Set it up on the agent' + RSQ + 's Channels tab.', messagingHtml(d.agents)) +
      sec('webhooks', 'Webhooks' + count(d.webhooks.length), 'Other apps can start an agent run: Shopify when an order comes in, Stripe on a dispute, GitHub on a new issue, or your own app.', d.webhooks.length ? 'Their full addresses hold a token, so only its start shows here. Manage them under each agent' + RSQ + 's Setup tab (' + 'How this agent runs).' : '', webhooksHtml(d.webhooks)) +
      '<section class="ch-sec" id="ch-api"><h2>Your app (API)</h2>' + apiViewHtml(d) + '</section>' +
      sec('activity', 'Activity' + (failed ? count(failed + ' failed', 'bad') : ''), 'What LoopEngine sent out lately, newest first.', 'Updates to your app and messages to webhooks, with addresses by host only.', deliveriesHtml(d.deliveries));
    if (scrollTo) {
      var el = document.getElementById('ch-' + scrollTo);
      scrollTo = null;
      if (el) setTimeout(function () { el.scrollIntoView({ block: 'start' }); mark(el.id.slice(3)); }, 0);
    }
  }
  // The tabs on top: each goes to its section, and the one in view is
  // marked as you scroll.
  var nav = document.getElementById('chNav');
  var scroller = document.querySelector('.le-scroll');
  function mark(key) {
    var bs = nav.querySelectorAll('[data-go]');
    for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-current', String(bs[i].getAttribute('data-go') === key));
  }
  var jumping = false;
  nav.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-go]');
    if (!b) return;
    var el = document.getElementById('ch-' + b.getAttribute('data-go'));
    if (!el) return;
    mark(b.getAttribute('data-go'));
    jumping = true;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(function () { jumping = false; }, 700);
    history.replaceState(null, '', b.getAttribute('data-go') === 'approvals' ? '/channels' : '/channels?view=' + b.getAttribute('data-go'));
  });
  if (scroller) scroller.addEventListener('scroll', function () {
    if (jumping) return;
    var top = scroller.getBoundingClientRect().top + 40;
    var current = VIEWS[0];
    VIEWS.forEach(function (k) { var el = document.getElementById('ch-' + k); if (el && el.getBoundingClientRect().top <= top) current = k; });
    // At the very bottom, the last one.
    if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4) current = VIEWS[VIEWS.length - 1];
    mark(current);
  }, { passive: true });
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
    var sel = ev.target.closest('[data-snip-agent]');
    if (sel) { snip.agent = sel.value; draw(); }
  });
})();
</script>
</body>
</html>`
