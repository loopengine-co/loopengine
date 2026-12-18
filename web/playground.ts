// A local dev playground: a single self-contained HTML page (no build
// step, no framework, no CDN) served by adapters/http.ts at GET
// /playground. It's a browser client on top of the *existing*
// /agents/:name/messages/stream route — nothing here talks to runAgent,
// SessionStore, or ActAuth directly; it only renders the same SSE events
// that route already emits, live, instead of leaving `curl -N` as the
// only way to see the loop actually think.
//
// Embedded as a TS string (not a separate .html file) so tsc's ordinary
// compile emits it straight into dist/adapters/ alongside http.js — no
// asset-copy step needed in the build or the Dockerfile.
//
// The inline <script> below is deliberately written without backticks or
// ${} — it lives inside this outer TS template literal, so a nested
// template literal would need every backtick/${ escaped relative to the
// outer one. Plain string concatenation sidesteps that class of bug
// entirely rather than relying on getting every escape right.
import { devUiCss, themeHeadHtml } from './dev-ui-styles.js'
import { consoleShellScript, consoleSidebarHtml } from './console-shell.js'
import { MASCOT_CSS, mascotSvg } from './mascot.js'

export const playgroundHtml: string = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>LoopEngine Chat</title>
${themeHeadHtml}<style>${devUiCss}
  /* The Chat tab of the agent console (see web/console-shell.ts): a
     toolbar, then History | conversation | Run trace. History and Run
     trace can each be hidden (.no-history / .no-trace on .chat-body). */
  .chat-toolbar {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    padding: 10px 20px;
    border-bottom: 1px solid var(--line);
  }
  .chat-toolbar button { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px; border-radius: 9px; font-size: 13px; }
  .chat-toolbar button svg { width: 15px; height: 15px; }
  .chat-toggles { display: inline-flex; gap: 2px; padding: 3px; margin-left: auto; border-radius: 10px; background: var(--surface); }
  .chat-toggles button { height: 28px; border: 0; background: none; color: var(--ink-muted); border-radius: 8px; padding: 0 10px; }
  .chat-toggles button:hover:not(:disabled) { background: var(--surface-2); color: var(--ink); }
  .chat-toggles button[aria-pressed="true"], .chat-toggles button[aria-pressed="true"]:hover:not(:disabled) { background: var(--bg); color: var(--ink); box-shadow: 0 1px 2px rgba(0, 0, 0, .08); }
  /* The conversation's title (its first message); its id on hover, copied on click. */
  #sessionLabel {
    min-width: 0;
    max-width: 52ch;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink);
  }
  #sessionLabel.is-new { font-weight: 400; color: var(--ink-faint); }
  #sessionLabel.copyable { cursor: pointer; }
  .chat-body {
    flex: 1;
    display: grid;
    grid-template-columns: 260px minmax(0, 1fr) 340px;
    min-height: 0;
  }
  .chat-body.no-history { grid-template-columns: minmax(0, 1fr) 340px; }
  .chat-body.no-trace { grid-template-columns: 260px minmax(0, 1fr); }
  .chat-body.no-history.no-trace { grid-template-columns: minmax(0, 1fr); }
  .chat-body.no-history .sessions-pane, .chat-body.no-trace .trace-pane { display: none; }
  .pane {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    border-right: 1px solid var(--line);
  }
  .pane:last-child { border-right: none; }
  .sessions-pane { background: var(--bg); }
  .trace-pane { background: var(--surface); }
  .sessions-pane .pane-body { padding: 4px 8px 8px; gap: 2px; }
  /* Finding a past conversation: a search box, then conversations by day. */
  .sessions-search { padding: 0 8px 6px; }
  .sessions-search input { width: 100%; height: 32px; padding: 0 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); font-size: 12.5px; box-sizing: border-box; }
  .sessions-search input:focus { background: var(--bg); }
  .session-group { margin: 10px 10px 2px; font-size: 11px; font-weight: 600; color: var(--ink-faint); }
  .session-group:first-child { margin-top: 4px; }
  .session-item {
    display: flex;
    align-items: center;
    gap: 6px;
    border-radius: 8px;
    padding: 8px 10px;
    cursor: pointer;
  }
  .session-item:hover { background: var(--surface); }
  .session-item.active { background: var(--surface-2); font-weight: 500; }
  .session-item .preview {
    flex: 1;
    min-width: 0;
    font-size: 13px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .session-item .session-time { font-size: 11px; color: var(--ink-faint); flex-shrink: 0; font-weight: 400; }
  .session-item .session-remove {
    flex-shrink: 0;
    border: none;
    background: none;
    padding: 0 2px;
    font-size: 13px;
    line-height: 1;
    color: var(--ink-faint);
    display: none;
  }
  .session-item:hover .session-remove { display: block; }
  .session-item .session-remove:hover { color: var(--bad); }
  .pane h2 {
    font-size: 11.5px;
    font-weight: 600;
    letter-spacing: .04em;
    text-transform: uppercase;
    color: var(--ink-faint);
    margin: 0;
    padding: 14px 16px 8px;
  }
  .pane-body {
    flex: 1;
    overflow-y: auto;
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .chat-pane .pane-body { padding: 24px max(24px, calc((100% - 760px) / 2)); gap: 16px; }
  .msg { max-width: min(72ch, 88%); }
  .msg-label {
    font-size: 12px;
    color: var(--ink-faint);
    margin: 0 4px 4px;
  }
  .msg-body {
    padding: 10px 14px;
    border-radius: 16px;
    white-space: pre-wrap;
    word-break: break-word;
    font-size: 14px;
    line-height: 1.55;
  }
  .msg-user { align-self: flex-end; }
  .msg-user .msg-label { text-align: right; }
  .msg-user .msg-body { background: var(--primary); color: var(--on-primary); border-bottom-right-radius: 5px; }
  .msg-assistant .msg-body { background: var(--surface); border-bottom-left-radius: 5px; }
  .msg-user .msg-body code { background: rgba(255, 255, 255, .16); color: inherit; }
  .msg-user .msg-body a { color: inherit; text-decoration: underline; }
  .msg-error .msg-body { background: var(--bad-soft); color: var(--bad); }
  .msg-stopped .msg-body { font-style: italic; color: var(--ink-muted); background: var(--surface); }
  .msg-thinking .msg-body { display: inline-flex; gap: 4px; padding: 11px 10px; }
  .msg-approval .msg-body {
    background: var(--bg);
    border: 1px solid var(--warn);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .approval-tool { font-family: ui-monospace, monospace; font-weight: 600; }
  .approval-scope { font-size: 11px; color: var(--ink-muted); }
  .approval-reason { font-size: 12px; }
  .approval-args {
    font-size: 11px;
    margin: 0;
    background: var(--bg);
    border-radius: 6px;
    padding: 6px 8px;
    overflow-x: auto;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .approval-actions { display: flex; gap: 8px; }
  .approval-actions button { font-size: 12px; padding: 5px 12px; }
  .approval-actions .approve { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
  .approval-actions .deny { color: var(--bad); }
  .approval-status { font-size: 12px; font-style: italic; color: var(--ink-muted); }
  .msg-question .msg-body {
    background: var(--accent-soft);
    border: 1px solid var(--accent);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .question-text { font-size: 13px; }
  .question-options { display: flex; flex-wrap: wrap; gap: 6px; }
  .question-options button { font-size: 12px; padding: 5px 12px; }
  .question-answer-row { display: flex; gap: 6px; }
  .question-answer-row input { flex: 1; font-size: 12px; }
  .question-answer-row button { font-size: 12px; padding: 5px 12px; }
  .question-status { font-size: 12px; font-style: italic; color: var(--ink-muted); }
  /* An assistant message's rendered markdown (renderMessageMarkdown) —
     tight margins since .msg-body already pads the bubble; a nested
     paragraph/heading with normal margins would double up on that. */
  .msg-body p { margin: 6px 0; }
  .msg-body p:first-child { margin-top: 0; }
  .msg-body p:last-child { margin-bottom: 0; }
  .msg-body h1, .msg-body h2, .msg-body h3, .msg-body h4 { margin: 10px 0 4px; font-size: 14px; }
  .msg-body code { font-family: ui-monospace, monospace; font-size: 12px; background: var(--line); padding: 1px 4px; border-radius: 4px; }
  .msg-body pre { background: var(--surface); border-radius: 6px; padding: 8px; overflow-x: auto; }
  .msg-body pre code { background: none; padding: 0; }
  .msg-body a { color: var(--accent); }
  /* An image immediately followed by a download link (see
     renderMessageMarkdown's own doc comment) merges into this — full
     bubble width, a corner download icon that's a plain <a href> (a real
     Content-Disposition: attachment response, so a plain click already
     downloads correctly with no JS or same-origin requirement), and the
     image itself opens openImageLightbox on click rather than
     navigating anywhere. */
  /* inline-block, not block — the wrap's own box needs to shrink to the
     image's actual rendered width (capped by max-height below, so a
     landscape shot is much narrower than the full chat bubble) so the
     corner download icon, positioned relative to this wrap, lands on the
     image's real visible edge instead of floating in empty space beside
     a narrower image inside a full-width box. */
  .msg-preview-wrap { position: relative; display: inline-block; max-width: 100%; margin: 6px 0; }
  /* .msg-plain-img (no download link — see renderMessageMarkdown's own
     doc comment) gets the same capped size and click-to-zoom as the
     merged .msg-preview-img, just without the corner download icon and
     without a wrap element of its own (nothing needs to be positioned
     relative to it) — see the chatPane click handler below and
     openImageLightbox's own handling of a missing downloadHref. */
  .msg-preview-img, .msg-plain-img { display: block; max-width: 100%; max-height: 260px; width: auto; height: auto; border-radius: 8px; cursor: zoom-in; }
  .msg-plain-img { margin: 6px 0; }
  .msg-download-icon {
    position: absolute;
    top: 8px;
    right: 8px;
    width: 30px;
    height: 30px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(0, 0, 0, 0.6);
    color: #fff;
    border-radius: 50%;
    text-decoration: none;
    font-size: 15px;
    line-height: 1;
  }
  .msg-download-icon:hover { background: rgba(0, 0, 0, 0.8); }
  .lightbox-overlay {
    display: none;
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.85);
    z-index: 1000;
    align-items: center;
    justify-content: center;
    padding: 48px;
  }
  .lightbox-overlay.open { display: flex; }
  .lightbox-inner { position: relative; max-width: 100%; max-height: 100%; }
  .lightbox-inner img { display: block; max-width: 100%; max-height: 85vh; border-radius: 8px; }
  .lightbox-download {
    position: absolute;
    top: 10px;
    right: 10px;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 14px;
    background: rgba(0, 0, 0, 0.7);
    color: #fff;
    border-radius: 8px;
    text-decoration: none;
    font-size: 13px;
  }
  .lightbox-download:hover { background: rgba(0, 0, 0, 0.9); }
  .lightbox-close {
    position: absolute;
    top: -40px;
    right: 0;
    background: none;
    border: none;
    color: #fff;
    font-size: 28px;
    line-height: 1;
    cursor: pointer;
    padding: 4px 8px;
  }
  .dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--ink-faint);
    animation: dot-blink 1.4s infinite both;
  }
  .dot:nth-child(2) { animation-delay: 0.2s; }
  .dot:nth-child(3) { animation-delay: 0.4s; }
  @keyframes dot-blink { 0%, 80%, 100% { opacity: 0.2; } 40% { opacity: 1; } }
  .empty-hint { padding: 10px 2px; }
  /* A new conversation: who you're talking to, and how. */
  .chat-welcome { margin: auto; display: grid; justify-items: center; gap: 8px; text-align: center; max-width: 460px; padding: 24px 0; }
  .chat-welcome h3 { margin: 6px 0 0; font-size: 22px; font-weight: 400; letter-spacing: -0.01em; }
  .chat-welcome p { margin: 0; font-size: 13.5px; line-height: 1.55; color: var(--ink-muted); }
  .chat-welcome .chat-welcome-about { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .chat-welcome .chat-welcome-hint { font-size: 12.5px; color: var(--ink-faint); }
  /* Starters: one click puts a first message in the box, ready to send. */
  .chat-starters { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 10px; }
  .chat-starters:empty { display: none; }
  .chat-starters button { height: auto; min-height: 34px; padding: 7px 14px; border: 1px solid var(--line); border-radius: 999px; background: var(--bg); color: var(--ink); font-size: 13px; font-weight: 500; text-align: left; line-height: 1.35; }
  .chat-starters button:hover { border-color: var(--accent); background: var(--accent-soft); }
  /* Who said it: the agent's replies carry its robot. */
  .msg-avatar { display: inline-grid; place-items: center; width: 20px; height: 20px; margin-right: 6px; border-radius: 6px; border: 1px solid var(--line); background: var(--bg); color: var(--accent); vertical-align: middle; }
  .msg-avatar svg { width: 12px; height: 12px; }
  ${MASCOT_CSS}
  .event {
    border-left: 3px solid var(--line);
    padding: 4px 8px;
    font-size: 12px;
  }
  .event-label { font-weight: 600; font-family: ui-monospace, monospace; }
  .event-data {
    margin: 2px 0 0;
    font-family: ui-monospace, monospace;
    font-size: 11px;
    white-space: pre-wrap;
    word-break: break-word;
    color: var(--ink-muted);
  }
  .event-actauth { border-left-color: #f59e0b; }
  .event-toollane { border-left-color: #3b82f6; }
  .event-budget { border-left-color: #8b5cf6; }
  .event-prompt { border-left-color: #ef4444; }
  .event-skill { border-left-color: #10b981; }
  .event-loop { border-left-color: #6b7280; }
  .event-approval { border-left-color: #eab308; }
  .event-question { border-left-color: #3b82f6; }
  .composer {
    padding: 8px max(24px, calc((100% - 760px) / 2)) 16px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .send-row { display: grid; border: 1px solid var(--line); border-radius: 16px; background: var(--bg); box-shadow: 0 2px 10px rgba(0, 0, 0, .05); padding: 6px 8px 8px 14px; }
  #messageInput:focus, #messageInput:focus-visible { outline: none; box-shadow: none; border: 0; }
  #messageInput { width: 100%; min-width: 0; resize: none; min-height: 44px; max-height: 220px; border: 0; padding: 8px 0 4px; background: none; font-size: 14px; line-height: 1.5; box-shadow: none; outline: none; }
  .send-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .send-hint { font-size: 11.5px; color: var(--ink-faint); }
  .send-foot-left { display: inline-flex; align-items: center; gap: 10px; min-width: 0; }
  .send-opts { height: 26px; padding: 0 9px; border: 1px solid var(--line); border-radius: 7px; background: var(--bg); color: var(--ink-muted); font-size: 12px; }
  .send-opts[aria-expanded="true"] { background: var(--surface); color: var(--ink); }
  #sendButton { background: var(--primary); border-color: var(--primary); color: var(--on-primary); height: 32px; padding: 0 16px; border-radius: 9px; }
  #messageInput:disabled, #sendButton:disabled { cursor: not-allowed; }
  details summary { cursor: pointer; font-size: 12px; color: var(--ink-muted); }
  /* Request options open from the Options button in the box, as a panel above it. */
  #requestOptions > summary { display: none; }
  #requestOptions[open] { padding: 10px 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }
  #requestOptions .advanced-hint { margin-top: 0; }
  .advanced-hint { margin: 6px 0 0; font-size: 11px; }
  .advanced-fields { display: flex; gap: 8px; margin-top: 6px; }
  .advanced-fields > div { flex: 1; display: flex; flex-direction: column; gap: 4px; }
  .advanced-fields label { font-size: 11px; color: var(--ink-muted); }
  .advanced-fields textarea { height: 50px; font-family: ui-monospace, monospace; font-size: 11px; resize: vertical; }
  @media (max-width: 860px) {
    .chat-toolbar { padding: 8px 16px; }
    .chat-body, .chat-body.no-history, .chat-body.no-trace { grid-template-columns: minmax(0, 1fr); grid-auto-rows: minmax(0, auto); overflow-y: auto; }
    .chat-body .pane { border-right: none; border-bottom: 1px solid var(--line); }
    .chat-pane { min-height: 60vh; }
    .sessions-pane, .trace-pane { max-height: 40vh; }
    .chat-pane .pane-body, .composer { padding-left: 16px; padding-right: 16px; }
  }
</style>
</head>
<body data-le-page="chat">
<div class="le-app">
${consoleSidebarHtml}
<main class="le-main">
  <div id="leHead"></div>
  <div class="chat-toolbar">
    <select id="agentSelect" hidden aria-label="Agent"></select>
    <span id="agentCaption" hidden></span>
    <a id="configLink" href="/agents/config" hidden>Agent config</a>
    <button id="newConversationButton" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>New chat</button>
    <span id="sessionLabel">New conversation</span>
    <span class="chat-toggles">
      <button id="historyToggle" type="button" aria-pressed="true" title="Past conversations"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>History</button>
      <button id="traceToggle" type="button" aria-pressed="true" title="Each step of a turn"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h10M4 12h16M4 18h7"/></svg>Run trace</button>
    </span>
  </div>
  <div class="chat-body" id="chatBody">
  <section class="pane sessions-pane">
    <h2>Conversations</h2>
    <div class="sessions-search"><input id="sessionsSearch" type="search" placeholder="Search conversations" aria-label="Search conversations"></div>
    <div class="pane-body" id="sessionsPane"></div>
  </section>
  <section class="pane chat-pane" aria-label="Conversation">
    <div class="pane-body" id="chatPane"></div>
    <div class="composer">
      <details id="requestOptions">
        <summary>Request options</summary>
        <p class="advanced-hint muted">For agents whose sessionIdFor/tenantFor need something beyond a plain sessionId — e.g. customer-service reads customerEmail from the body.</p>
        <div class="advanced-fields">
          <div>
            <label for="extraHeadersInput">Extra headers (one "key: value" per line)</label>
            <textarea id="extraHeadersInput" placeholder="x-api-key: acme-trusted-key"></textarea>
          </div>
          <div>
            <label for="extraBodyInput">Extra body fields (JSON)</label>
            <textarea id="extraBodyInput" placeholder='{"customerEmail": "a@example.com"}'></textarea>
          </div>
        </div>
      </details>
      <div class="send-row">
        <textarea id="messageInput" rows="2" placeholder="Message&hellip;"></textarea>
        <div class="send-foot"><span class="send-foot-left"><button id="optionsToggle" class="send-opts" type="button" aria-expanded="false" aria-controls="requestOptions" title="Extra headers and body fields for this agent's requests">Options</button><span class="send-hint">Enter to send &middot; Shift+Enter for a new line</span></span><button id="sendButton" type="button">Send</button></div>
      </div>
    </div>
  </section>
  <section class="pane trace-pane">
    <h2>Run trace</h2>
    <div class="pane-body" id="timelinePane"></div>
  </section>
  </div>
</main>
</div>
${consoleShellScript}
<div class="lightbox-overlay" id="lightboxOverlay">
  <div class="lightbox-inner">
    <button type="button" class="lightbox-close" id="lightboxClose" aria-label="Close">&times;</button>
    <img id="lightboxImage" src="" alt="">
    <a id="lightboxDownload" class="lightbox-download" href="" target="_blank" rel="noopener noreferrer">&#8681; Download</a>
  </div>
</div>
<script>
(function () {
  var agentSelect = document.getElementById('agentSelect');
  var agentCaption = document.getElementById('agentCaption');
  var configLink = document.getElementById('configLink');
  var sessionLabel = document.getElementById('sessionLabel');
  var sessionsSearch = document.getElementById('sessionsSearch');
  // Its first characters are enough to tell one apart; the whole id is
  // in the tooltip and copied on click.
  function sessionText(id) { return 'Session ' + String(id).slice(0, 8); }
  var chatPane = document.getElementById('chatPane');
  var timelinePane = document.getElementById('timelinePane');
  var sessionsPane = document.getElementById('sessionsPane');
  var messageInput = document.getElementById('messageInput');
  var sendButton = document.getElementById('sendButton');
  var newConversationButton = document.getElementById('newConversationButton');
  var extraHeadersInput = document.getElementById('extraHeadersInput');
  var extraBodyInput = document.getElementById('extraBodyInput');

  var currentAgents = [];
  var sessionId = null;
  var isSending = false;
  var thinkingEl = null;
  // Set right before a message is sent, consumed by handleFrame's own
  // 'session' branch once the server echoes back which sessionId this
  // turn actually used (brand new or resumed) — that's the only point
  // this code knows for certain "this session id is real and this is
  // what the user just said to it," the two things rememberSession needs.
  var lastSentMessage = null;

  // Keyed by tool_use id — a 'tool:started' card (see appendToolCallCard
  // below) parks its status <div> here so the later 'tool:result' event
  // for the exact same call (run-agent.ts emits both with the same id)
  // can update it in place instead of appending a second, redundant card.
  // Cleared on every conversation switch (resetConversation/resumeSession)
  // since a card from a previous session/turn is never a valid update
  // target for one that happens to reuse an id namespace.
  var toolCallCardsById = {};

  // Keyed by a signed URL's own base (everything before its "?") —
  // populated from every 'toollane:result' event's own 'summary' (see
  // core/loop-events.ts's own ToolLaneResultEvent doc comment: the raw,
  // unparsed tool return value, straight from execute() with nothing
  // reshaped in between). A long signed-URL query string (a GCS
  // Signature param can run ~300 opaque base64 characters) is exactly
  // the kind of thing an LLM can flip one character of while generating
  // its own reply text from the same value earlier in its context — see
  // correctKnownUrls below, which snaps a written URL back to this
  // known-good one whenever the base (the object path — descriptive,
  // not random, so far less likely to get mistyped) matches but the
  // full string doesn't. Cleared on every conversation switch, same as
  // toolCallCardsById above — a base from an unrelated earlier session
  // is never a valid correction target (and its signed URL has likely
  // expired anyway).
  var knownUrlsByBase = {};

  // Recursively walks an arbitrary JSON value (a tool's own summary,
  // parsed) collecting every string that looks like a signed URL — has
  // a "?" (nothing to correct in a bare URL with no query to corrupt).
  // Last one seen for a given base wins, which is fine: a re-signed URL
  // for the same object is just as valid a correction target as the
  // first one seen.
  function recordKnownUrls(value) {
    if (typeof value === 'string') {
      if (value.indexOf('https://') === 0 || value.indexOf('http://') === 0) {
        var qIndex = value.indexOf('?');
        if (qIndex !== -1) knownUrlsByBase[value.slice(0, qIndex)] = value;
      }
    } else if (Array.isArray(value)) {
      for (var i = 0; i < value.length; i++) recordKnownUrls(value[i]);
    } else if (value && typeof value === 'object') {
      for (var key in value) recordKnownUrls(value[key]);
    }
  }

  // A page refresh only ever loses *this tab's* JS state — the actual
  // conversation is durably stored server-side (see session-store.ts).
  // What's missing after a refresh is just "which session ids did I
  // start," so a browser-local list of {agent, sessionId, preview,
  // updatedAt} is enough to rebuild a resumable list; GET
  // /agents/:name/sessions/:id (resumeSession below) rehydrates the full
  // conversation from the real store once one's picked.
  var SESSIONS_STORAGE_KEY = 'loopengine-playground-sessions';
  var MAX_SAVED_SESSIONS = 50;

  // A new conversation: the agent's name and what it's for, and how to
  // talk to it. Removed like any empty hint once a message is sent.
  var MASCOT = ${JSON.stringify(mascotSvg(72))};
  // The agent's config (its workflows and tools), for the starters; set once
  // the header has fetched it.
  var currentConfig = null;
  function showWelcome(name) {
    var agent = currentAgents.filter(function (a) { return a.name === name; })[0] || {};
    chatPane.innerHTML = '<div class="empty-hint chat-welcome">' + MASCOT +
      '<h3>Chat with ' + escapeHtml(agent.displayName || name) + '</h3>' +
      (agent.systemPrompt ? '<p class="chat-welcome-about">' + escapeHtml(agent.systemPrompt) + '</p>' : '') +
      '<div class="chat-starters" id="chatStarters"></div>' +
      '<p class="chat-welcome-hint">Pick one to start, or type your own. A tool call that needs your OK shows up here to approve.</p></div>';
    fillStarters();
  }
  // Starters: what it can do, then up to three of its workflows.
  function fillStarters() {
    var box = document.getElementById('chatStarters');
    if (!box) return;
    var cfg = currentConfig && currentConfig.name === agentSelect.value ? currentConfig : null;
    var list = ['What can you do?'];
    if (cfg) {
      (cfg.skills || []).filter(function (sk) { return sk.workflow; }).slice(0, 3).forEach(function (sk) {
        list.push('Run the ' + String(sk.name).replace(/-/g, ' ') + ' workflow');
      });
      if ((cfg.tools || []).length) list.push('Which tools can you use?');
    }
    box.innerHTML = list.map(function (t) { return '<button type="button" data-starter="' + escapeHtml(t) + '">' + escapeHtml(t) + '</button>'; }).join('');
  }

  function clearEmptyHint(pane) {
    var hint = pane.querySelector('.empty-hint');
    if (hint) hint.remove();
  }

  function setEmptyHint(pane, text) {
    pane.innerHTML = '';
    var p = document.createElement('p');
    p.className = 'empty-hint muted';
    p.textContent = text;
    pane.appendChild(p);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // A small, deliberately non-CommonMark markdown-to-HTML renderer for
  // an assistant message's own reply text (see appendChatMessage below —
  // only ever applied to role: 'assistant', never to a user's own typed
  // message or a raw error string). Same design and same escape-safety
  // reasoning as web/agents-config-page.ts's own renderMarkdownPreview —
  // duplicated here rather than shared since these are two separate
  // self-contained pages with no shared module between them. Covers
  // headings, bold/italic, inline code, fenced code blocks, links,
  // images, and lists — good enough for what an agent's own final reply
  // realistically contains, not a spec-complete parser. Escapes first,
  // so no markdown source can inject raw HTML.
  //
  // The one thing beyond plain CommonMark: an image immediately followed
  // on its own line by a link (see lp-product-ad-images' own SKILL.md,
  // "After generating") merges into one widget — a full-bubble-width
  // preview with its own corner download icon, the image itself opening
  // openImageLightbox on click instead of navigating anywhere. The
  // download icon (inline or in the lightbox) is a plain <a href> to a
  // separately-signed URL carrying its own Content-Disposition:
  // attachment — a real HTTP response header, so a plain click already
  // downloads correctly regardless of origin, no JS fetch/blob trick or
  // same-origin requirement needed.
  //
  // Before any of that: correctKnownUrls (see knownUrlsByBase's own doc
  // comment) snaps any signed URL the model wrote back to the exact
  // known-good one whenever they share a base but differ — recovers a
  // broken image/download link from a transcription slip without
  // needing the model to get a ~300-character signature exactly right.
  //
  // Built from a runtime backslash character, never a literal
  // backslash-letter sequence in this file's own source — same gotcha
  // renderMessageMarkdown's own patterns below document in full (this
  // page is one big outer template literal whose own output is itself
  // parsed as JS a second time).
  var urlBs = String.fromCharCode(92);
  var urlPattern = new RegExp('https?:' + urlBs + '/' + urlBs + '/[^' + urlBs + 's)' + urlBs + ']]+', 'g');
  function correctKnownUrls(md) {
    return md.replace(urlPattern, function (url) {
      var qIndex = url.indexOf('?');
      if (qIndex === -1) return url;
      var known = knownUrlsByBase[url.slice(0, qIndex)];
      return known || url;
    });
  }
  function renderMessageMarkdown(md) {
    var lines = escapeHtml(correctKnownUrls(md)).split('\\n');
    var html = '';
    var inCode = false;
    var codeBuffer = '';
    var listType = null;
    var paragraph = [];

    // Same "build patterns from a runtime backslash character, never a
    // literal backslash-letter sequence in this file's own source" gotcha
    // web/agents-config-page.ts's own renderMarkdownPreview already
    // documents in full — this page is just as much an outer template
    // literal whose own output is itself parsed as JS a second time.
    var bs = String.fromCharCode(92);
    var inlineCodePattern = new RegExp('\\u0060([^\\u0060]+)\\u0060', 'g');
    var fencePattern = new RegExp('^\\u0060\\u0060\\u0060');
    var boldPattern = new RegExp(bs + '*' + bs + '*([^*]+)' + bs + '*' + bs + '*', 'g');
    var italicPattern = new RegExp(bs + '*([^*]+)' + bs + '*', 'g');
    var imagePattern = new RegExp('!' + bs + '[([^' + bs + ']]*)' + bs + ']' + bs + '(([^)]+)' + bs + ')', 'g');
    var linkPattern = new RegExp(bs + '[([^' + bs + ']]+)' + bs + ']' + bs + '(([^)]+)' + bs + ')', 'g');
    var headingPattern = new RegExp('^(#{1,6})' + bs + 's+(.*)$');
    var hrPattern = new RegExp('^(---|' + bs + '*' + bs + '*' + bs + '*)' + bs + 's*$');
    var ulPattern = new RegExp('^[-*]' + bs + 's+(.*)$');
    var olPattern = new RegExp('^' + bs + 'd+' + bs + '.' + bs + 's+(.*)$');
    function safeUrl(raw, allowMailto) {
      if (!raw || typeof raw !== 'string') return '';
      var s = raw.trim();
      var lo = s.toLowerCase();
      if (lo.indexOf('https://') === 0 || lo.indexOf('http://') === 0) return s;
      if (allowMailto && lo.indexOf('mailto:') === 0) return s;
      if (s.charAt(0) === '/' && s.charAt(1) !== '/') return s;
      return '';
    }
    // Runs before linkPattern — an already-replaced image's own <img> tag
    // has no literal "[...](...)" text left in it for linkPattern to
    // also (mis)match.
    function inlineFormat(text) {
      var codeSpans = [];
      var withPlaceholders = text.replace(inlineCodePattern, function (_, code) {
        var idx = codeSpans.length;
        codeSpans.push('<code>' + code + '</code>');
        return '\\u0000CODE' + idx + '\\u0000';
      });
      var formatted = withPlaceholders
        .replace(boldPattern, '<strong>$1</strong>')
        .replace(italicPattern, '<em>$1</em>')
        .replace(imagePattern, function (_, alt, src) {
          var safe = safeUrl(src, false);
          return safe ? '<img src="' + safe + '" alt="' + alt + '" class="msg-plain-img" data-full-src="' + safe + '">' : alt;
        })
        .replace(linkPattern, function (_, label, href) {
          var safe = safeUrl(href, true);
          return safe ? '<a href="' + safe + '" target="_blank" rel="noopener noreferrer">' + label + '</a>' : label;
        });
      return formatted.replace(new RegExp('\\u0000CODE(' + bs + 'd+)\\u0000', 'g'), function (_, i) { return codeSpans[Number(i)]; });
    }
    function flushParagraph() {
      if (paragraph.length) {
        html += '<p>' + inlineFormat(paragraph.join(' ')) + '</p>';
        paragraph = [];
      }
    }
    function closeList() {
      if (listType) {
        html += '</' + listType + '>';
        listType = null;
      }
    }

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (fencePattern.test(line)) {
        if (!inCode) {
          flushParagraph();
          closeList();
          inCode = true;
          codeBuffer = '';
        } else {
          html += '<pre><code>' + codeBuffer + '</code></pre>';
          inCode = false;
        }
        continue;
      }
      if (inCode) {
        codeBuffer += line + '\\n';
        continue;
      }

      var heading = line.match(headingPattern);
      if (heading) {
        flushParagraph();
        closeList();
        var level = heading[1].length;
        html += '<h' + level + '>' + inlineFormat(heading[2]) + '</h' + level + '>';
        continue;
      }
      if (hrPattern.test(line)) {
        flushParagraph();
        closeList();
        html += '<hr>';
        continue;
      }
      var ul = line.match(ulPattern);
      var ol = line.match(olPattern);
      if (ul || ol) {
        flushParagraph();
        var wantType = ul ? 'ul' : 'ol';
        if (listType !== wantType) {
          closeList();
          html += '<' + wantType + '>';
          listType = wantType;
        }
        html += '<li>' + inlineFormat((ul || ol)[1]) + '</li>';
        continue;
      }
      closeList();

      if (line.trim() === '') {
        flushParagraph();
        continue;
      }
      paragraph.push(line.trim());
    }
    if (inCode) html += '<pre><code>' + codeBuffer + '</code></pre>';
    flushParagraph();
    closeList();

    // The merge step: an <img class="msg-plain-img"> directly followed
    // by (only whitespace between) an <a href>...</a> becomes one
    // preview widget instead of two unrelated-looking elements. Built
    // with new RegExp(string) rather than a /pattern/ literal — a
    // literal's own closing "/" inside "</a>" would need escaping, and
    // "\/" hits the exact same silently-dropped-backslash problem as
    // "\d"/"\s" do (see this function's own header comment) since "/"
    // isn't a recognized string escape character either. A plain string
    // needs no such escaping for "/" at all.
    var previewMergePattern = new RegExp(
      '<img src="([^"]*)" alt="([^"]*)" class="msg-plain-img" data-full-src="[^"]*">' + bs + 's*<a href="([^"]*)"[^>]*>[^<]*</a>',
      'g',
    );
    html = html.replace(previewMergePattern, function (match, src, alt, href) {
      var safeSrc = safeUrl(src, false);
      var safeHref = safeUrl(href, false);
      if (!safeSrc || !safeHref) return match;
      return '<span class="msg-preview-wrap">' +
        '<img src="' + safeSrc + '" alt="' + alt + '" class="msg-preview-img" data-full-src="' + safeSrc + '" data-download-href="' + safeHref + '">' +
        '<a href="' + safeHref + '" class="msg-download-icon" target="_blank" rel="noopener noreferrer" title="Download" aria-label="Download">&#8681;</a>' +
        '</span>';
    });

    return html;
  }

  var lightboxOverlay = document.getElementById('lightboxOverlay');
  var lightboxImage = document.getElementById('lightboxImage');
  var lightboxDownload = document.getElementById('lightboxDownload');
  var lightboxClose = document.getElementById('lightboxClose');

  function isSafeLightboxUrl(raw) {
    if (!raw || typeof raw !== 'string') return false;
    var s = raw.trim(), lo = s.toLowerCase();
    return lo.indexOf('https://') === 0 || lo.indexOf('http://') === 0 || (s.charAt(0) === '/' && s.charAt(1) !== '/');
  }

  function openImageLightbox(src, downloadHref) {
    if (!isSafeLightboxUrl(src)) return;
    lightboxImage.src = src;
    // A plain image (no download link — see renderMessageMarkdown's own
    // doc comment on .msg-plain-img) has no downloadHref at all; hiding
    // the button beats pointing it at '' (a dead link that would just
    // reload the page) or at src (opens inline, not an actual download).
    if (isSafeLightboxUrl(downloadHref)) {
      lightboxDownload.href = downloadHref;
      lightboxDownload.style.display = '';
    } else {
      lightboxDownload.style.display = 'none';
    }
    lightboxOverlay.classList.add('open');
  }
  function closeImageLightbox() {
    lightboxOverlay.classList.remove('open');
    lightboxImage.src = '';
  }
  lightboxClose.addEventListener('click', closeImageLightbox);
  // Clicking the darkened backdrop closes it; clicking the image/download
  // icon/close button (all inside .lightbox-inner) must not, since a
  // click anywhere inside that inner box would otherwise bubble up to
  // this same listener on the overlay and immediately close what was
  // just opened.
  lightboxOverlay.addEventListener('click', function (ev) {
    if (ev.target === lightboxOverlay) closeImageLightbox();
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && lightboxOverlay.classList.contains('open')) closeImageLightbox();
  });
  // Delegated on chatPane, not per-image — messages (and their preview
  // widgets) get created continuously as the conversation goes on, and a
  // single listener here covers every one of them without needing to be
  // rewired after each new message.
  chatPane.addEventListener('click', function (ev) {
    var target = ev.target;
    if (target && target.classList && (target.classList.contains('msg-preview-img') || target.classList.contains('msg-plain-img'))) {
      openImageLightbox(target.getAttribute('data-full-src'), target.getAttribute('data-download-href'));
    }
  });

  var AGENT_AVATAR = '<span class="msg-avatar" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="7" width="16" height="12" rx="4"/><path d="M12 3v4"/><circle cx="9" cy="13" r="1"/><circle cx="15" cy="13" r="1"/></svg></span>';
  // "You" for the person typing, the agent's own name for its replies.
  function messageLabel(role) {
    if (role === 'user') return 'You';
    if (role === 'assistant') return agentSelect.value || 'Agent';
    if (role === 'error') return 'Error';
    if (role === 'stopped') return 'Stopped';
    return role;
  }

  function appendChatMessage(role, text) {
    clearEmptyHint(chatPane);
    var div = document.createElement('div');
    div.className = 'msg msg-' + role;
    var label = document.createElement('div');
    label.className = 'msg-label';
    if (role === 'assistant') label.innerHTML = AGENT_AVATAR + escapeHtml(messageLabel(role));
    else label.textContent = messageLabel(role);
    var body = document.createElement('div');
    body.className = 'msg-body';
    // Only an assistant's own reply gets rendered as markdown — a user's
    // typed message is shown exactly as typed (no reinterpreting
    // whatever they literally typed as formatting), and an error string
    // is plain diagnostic text, not content worth rendering.
    if (role === 'assistant') {
      body.innerHTML = renderMessageMarkdown(text);
    } else {
      body.textContent = text;
    }
    div.appendChild(label);
    div.appendChild(body);
    chatPane.appendChild(div);
    chatPane.scrollTop = chatPane.scrollHeight;
    return div;
  }

  // Only ever called for a resumeContext'd card (see decide()/answer()
  // below, both gated on it the same way) — a live SSE-pushed card has no
  // resumeContext and never calls this, since its own connection already
  // independently shows whatever comes next via handleFrame. Renders
  // exactly what that same live connection would have shown for this
  // response: another pending card, or the final text — the decide/
  // answer response itself already says which (see adapters/http.ts's own
  // raceAndRespond), so there's nothing left to poll or replay history
  // for. Replaced pollForCompletion, which used to re-fetch and replay
  // session history to find out the same thing.
  function applyDecisionResult(respBody, resumeContext) {
    if (respBody.pending) {
      if (respBody.type === 'question') appendQuestionCard(respBody, resumeContext);
      else appendApprovalCard(respBody, resumeContext);
      return;
    }
    var doneEl = appendChatMessage('assistant', respBody.text);
    if (respBody.stopReason) doneEl.classList.add('msg-stopped');
  }

  // A 'ask' decision arrived mid-turn (see run-agent.ts's gate.evaluate)
  // and the server's default approver is now a tracked WebchatApprover (see
  // web/web-approver.ts's createTrackedApprover) instead of a blocking
  // terminal prompt — it parked this one and pushed it straight onto this
  // exact SSE connection via onPending, so it can be decided right here
  // instead of on a page
  // nobody's watching. The rest of the turn (toollane:result, done, ...)
  // keeps streaming into this same response once decide() resolves it.
  function appendApprovalCard(data, resumeContext) {
    clearEmptyHint(chatPane);
    var div = document.createElement('div');
    div.className = 'msg msg-assistant msg-approval';
    var label = document.createElement('div');
    label.className = 'msg-label';
    label.textContent = 'approval needed';
    var body = document.createElement('div');
    body.className = 'msg-body';

    var tool = document.createElement('div');
    tool.className = 'approval-tool';
    tool.textContent = data.tool;

    var scope = document.createElement('div');
    scope.className = 'approval-scope';
    scope.textContent = data.scope.tenant + '/' + data.scope.environment + '/' + data.scope.agent;

    var reason = document.createElement('div');
    reason.className = 'approval-reason';
    reason.textContent = data.reason;

    var pre = document.createElement('pre');
    pre.className = 'approval-args';
    pre.textContent = JSON.stringify(data.args, null, 2);

    var pvBox = null;
    if (data.preview && typeof data.preview.summary === 'string' && data.preview.summary) {
      var pv = data.preview;
      pvBox = document.createElement('div');
      pvBox.className = 'approval-preview';
      pvBox.style.cssText = 'border:1px solid var(--line);border-radius:8px;padding:10px 12px;margin:8px 0;background:var(--surface);display:grid;gap:6px;font-size:13px;';
      var pvHead = document.createElement('div');
      pvHead.style.cssText = 'font-weight:600;display:flex;flex-wrap:wrap;gap:6px;align-items:center;';
      if (pv.impact === 'high' || pv.impact === 'medium' || pv.impact === 'low') {
        var imp = document.createElement('span');
        imp.textContent = pv.impact.toUpperCase() + ' IMPACT';
        imp.style.cssText = 'font-size:10.5px;padding:1px 7px;border-radius:999px;font-weight:700;' +
          (pv.impact === 'high' ? 'background:var(--bad-soft);color:var(--bad);'
            : pv.impact === 'medium' ? 'background:var(--warn-soft);color:var(--warn);'
            : 'background:var(--good-soft);color:var(--good);');
        pvHead.appendChild(imp);
      }
      var sumSpan = document.createElement('span');
      sumSpan.textContent = pv.summary;
      pvHead.appendChild(sumSpan);
      pvBox.appendChild(pvHead);
      if (Array.isArray(pv.fields) && pv.fields.length) {
        var list = document.createElement('div');
        list.style.cssText = 'display:grid;gap:3px;font-size:12.5px;';
        for (var fi = 0; fi < pv.fields.length; fi++) {
          var row = document.createElement('div');
          var lbl = document.createElement('strong');
          lbl.textContent = String(pv.fields[fi].label) + ': ';
          row.appendChild(lbl);
          row.appendChild(document.createTextNode(String(pv.fields[fi].value)));
          list.appendChild(row);
        }
        pvBox.appendChild(list);
      }
      if (pv.diff && typeof pv.diff.before === 'string' && typeof pv.diff.after === 'string') {
        var diffWrap = document.createElement('div');
        diffWrap.style.cssText = 'display:grid;gap:4px;font-size:12px;';
        var bPre = document.createElement('pre');
        bPre.className = 'approval-args';
        bPre.textContent = 'Before:' + String.fromCharCode(10) + pv.diff.before;
        var aPre = document.createElement('pre');
        aPre.className = 'approval-args';
        aPre.textContent = 'After:' + String.fromCharCode(10) + pv.diff.after;
        diffWrap.appendChild(bPre);
        diffWrap.appendChild(aPre);
        pvBox.appendChild(diffWrap);
      }
      if (Array.isArray(pv.links) && pv.links.length) {
        var linkBar = document.createElement('div');
        linkBar.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px;font-size:12.5px;';
        for (var li = 0; li < pv.links.length; li++) {
          var lu = typeof pv.links[li].url === 'string' ? pv.links[li].url.trim() : '';
          if (lu.indexOf('https://') === 0 || lu.indexOf('http://') === 0) {
            var a = document.createElement('a');
            a.href = lu;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.textContent = pv.links[li].label || lu;
            linkBar.appendChild(a);
          }
        }
        if (linkBar.childNodes.length) pvBox.appendChild(linkBar);
      }
    }

    var actions = document.createElement('div');
    actions.className = 'approval-actions';
    var approveBtn = document.createElement('button');
    approveBtn.type = 'button';
    approveBtn.className = 'approve';
    approveBtn.textContent = 'Approve';
    var denyBtn = document.createElement('button');
    denyBtn.type = 'button';
    denyBtn.className = 'deny';
    denyBtn.textContent = 'Deny';
    actions.appendChild(approveBtn);
    actions.appendChild(denyBtn);

    body.appendChild(tool);
    body.appendChild(scope);
    if (pvBox) body.appendChild(pvBox);
    body.appendChild(reason);
    body.appendChild(pre);
    body.appendChild(actions);
    div.appendChild(label);
    div.appendChild(body);
    chatPane.appendChild(div);
    chatPane.scrollTop = chatPane.scrollHeight;

    function decide(approved) {
      approveBtn.disabled = true;
      denyBtn.disabled = true;
      // Live connection only: shown *synchronously*, before fetch() even
      // starts — not inside its .then(). adapters/http.ts's own decide
      // route now races the rest of the turn the same way POST /messages
      // does (see raceAndRespond), so this response and the SSE 'done'/
      // 'approval:pending' event for the very same outcome can land in
      // either order — confirmed live. Calling showThinking() here is
      // guaranteed to happen before either one, since nothing async can
      // run before this synchronous click handler finishes; putting it in
      // the .then() instead meant that whenever the SSE frame won the
      // race and called removeThinking() *first*, this call landed after
      // and left an orphaned thinking indicator nothing would ever clear
      // — the "stuck on pending" bug.
      if (!resumeContext) showThinking();
      fetch('/approvals/' + encodeURIComponent(data.id) + '/' + (approved ? 'approve' : 'deny'), { method: 'POST' })
        .then(function (r) {
          return r.json().then(function (respBody) {
            if (!r.ok) throw new Error(respBody.error || ('HTTP ' + r.status));
            return respBody;
          });
        })
        .then(function (respBody) {
          actions.remove();
          var status = document.createElement('div');
          status.className = 'approval-status';
          status.textContent = approved ? 'Approved.' : 'Denied.';
          body.appendChild(status);
          // Resumed: no live connection to show what's next on its own,
          // so use the response directly (see applyDecisionResult).
          // Live: nothing further to do here — the SSE stream (which may
          // well have already fired by now) is what shows whatever comes
          // next; this response was only ever needed to confirm the
          // decision was recorded.
          if (resumeContext) applyDecisionResult(respBody, resumeContext);
        })
        .catch(function (err) {
          approveBtn.disabled = false;
          denyBtn.disabled = false;
          if (!resumeContext) removeThinking();
          alert('Could not record decision: ' + err.message);
        });
    }

    approveBtn.addEventListener('click', function () { decide(true); });
    denyBtn.addEventListener('click', function () { decide(false); });
  }

  // The model called the system ask_user tool (see
  // system-tools/ask_user.ts) — same "parked and pushed onto this exact
  // SSE connection" mechanism appendApprovalCard uses, just answered with
  // an arbitrary string instead of a fixed allow/deny. Suggested options
  // (if the model gave any) render as one-click buttons; free text is
  // always available too, since the tool never restricts the answer to
  // just those.
  function appendQuestionCard(data, resumeContext) {
    clearEmptyHint(chatPane);
    var div = document.createElement('div');
    div.className = 'msg msg-assistant msg-question';
    var label = document.createElement('div');
    label.className = 'msg-label';
    label.textContent = 'answer needed';
    var body = document.createElement('div');
    body.className = 'msg-body';

    var text = document.createElement('div');
    text.className = 'question-text';
    text.textContent = data.question;
    body.appendChild(text);

    var optionsRow = null;
    if (data.options && data.options.length) {
      optionsRow = document.createElement('div');
      optionsRow.className = 'question-options';
      for (var i = 0; i < data.options.length; i++) {
        (function (option) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = option;
          btn.addEventListener('click', function () { answer(option); });
          optionsRow.appendChild(btn);
        })(data.options[i]);
      }
      body.appendChild(optionsRow);
    }

    var answerRow = document.createElement('div');
    answerRow.className = 'question-answer-row';
    var input = document.createElement('input');
    input.type = 'text';
    input.placeholder = 'Type an answer\\u2026';
    var sendBtn = document.createElement('button');
    sendBtn.type = 'button';
    sendBtn.textContent = 'Send';
    answerRow.appendChild(input);
    answerRow.appendChild(sendBtn);
    body.appendChild(answerRow);

    div.appendChild(label);
    div.appendChild(body);
    chatPane.appendChild(div);
    chatPane.scrollTop = chatPane.scrollHeight;
    input.focus();

    function answer(value) {
      if (!value) return;
      input.disabled = true;
      sendBtn.disabled = true;
      if (optionsRow) optionsRow.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
      // See appendApprovalCard's own decide() for why this fires
      // synchronously, before fetch(), instead of inside its .then() —
      // same race against the SSE stream, same fix.
      if (!resumeContext) showThinking();
      fetch('/questions/' + encodeURIComponent(data.id) + '/answer', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ answer: value }),
      })
        .then(function (r) {
          return r.json().then(function (respBody) {
            if (!r.ok) throw new Error(respBody.error || ('HTTP ' + r.status));
            return respBody;
          });
        })
        .then(function (respBody) {
          answerRow.remove();
          if (optionsRow) optionsRow.remove();
          var status = document.createElement('div');
          status.className = 'question-status';
          status.textContent = 'Answered: ' + value;
          body.appendChild(status);
          if (resumeContext) applyDecisionResult(respBody, resumeContext);
        })
        .catch(function (err) {
          input.disabled = false;
          sendBtn.disabled = false;
          if (optionsRow) optionsRow.querySelectorAll('button').forEach(function (b) { b.disabled = false; });
          if (!resumeContext) removeThinking();
          alert('Could not send answer: ' + err.message);
        });
    }

    sendBtn.addEventListener('click', function () { answer(input.value.trim()); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') answer(input.value.trim());
    });
  }

  // Every tool call reconstructed from stored history (see
  // renderHistoryMessage below) — success, denied, or skipped alike — same
  // look as a live/resumed appendApprovalCard, minus Approve/Deny (already
  // resolved either way) and minus scope (not something a tool_result's
  // plain string content carries, and not worth threading
  // agent/tenant/environment all the way through just to show three words
  // nobody's questioning by this point). Without this, a refresh
  // collapsed a denied call down to one bare "Denied: <tool> (<reason>)"
  // line and a successful one down to nothing at all — confirmed live
  // that refreshing after approving firecrawl_FIRECRAWL_SCRAPE left no
  // way to see what URL had even been requested, or what it returned.
  //
  // Same yellow .msg-approval styling regardless of outcome (approved,
  // denied, skipped, or error) — statusText is the only thing that
  // changes; deliberately not recolored per outcome afterward.
  //
  // Labeled the same as the live card this same event would have shown
  // ("approval needed"/appendApprovalCard, "answer needed"/
  // appendQuestionCard) — not a distinct "tool call" label — so live and
  // refreshed views of the exact same event read the same way instead of
  // looking like two different kinds of thing.
  function appendToolCallCard(toolName, args, detailText, statusText, id) {
    clearEmptyHint(chatPane);
    var div = document.createElement('div');
    div.className = 'msg msg-assistant msg-approval';
    var label = document.createElement('div');
    label.className = 'msg-label';
    label.textContent = toolName === 'system_ask_user' ? 'answer needed' : 'approval needed';
    var body = document.createElement('div');
    body.className = 'msg-body';

    var tool = document.createElement('div');
    tool.className = 'approval-tool';
    tool.textContent = toolName;
    body.appendChild(tool);

    if (detailText) {
      var reason = document.createElement('div');
      reason.className = 'approval-reason';
      reason.textContent = detailText;
      body.appendChild(reason);
    }

    if (args !== undefined) {
      var pre = document.createElement('pre');
      pre.className = 'approval-args';
      pre.textContent = JSON.stringify(args, null, 2);
      body.appendChild(pre);
    }

    var status = document.createElement('div');
    status.className = 'approval-status';
    status.textContent = statusText;
    body.appendChild(status);

    div.appendChild(label);
    div.appendChild(body);
    chatPane.appendChild(div);
    chatPane.scrollTop = chatPane.scrollHeight;
    // Only a 'tool:started' card (the one phase with a real "later update"
    // coming) registers itself here — see updateToolCallCard below.
    if (id) toolCallCardsById[id] = status;
    return div;
  }

  // Turns a 'tool:started' card's "Running…" placeholder into its real
  // outcome in place, rather than appending a second card right under it
  // — same call, same id, just the second half of the same event pushed
  // by run-agent.ts once execution actually finishes. Returns whether an
  // in-place update happened; the caller falls back to a fresh
  // appendToolCallCard when it didn't (a denied/skipped call, which never
  // gets a 'tool:started' card in the first place, or an interactively-
  // asked call this handleFrame chose not to render one for at all —
  // see wasAskedInteractively below).
  function updateToolCallCard(id, statusText) {
    var status = id && toolCallCardsById[id];
    if (!status) return false;
    delete toolCallCardsById[id];
    status.textContent = statusText;
    return true;
  }

  // run-agent.ts is a pure engine now: 'tool:started'/'tool:result' fire
  // unconditionally for every call, whether or not a human was actually
  // asked live via an approval card (see appendApprovalCard). Deciding
  // whether that duplicates something already on screen is a rendering
  // call, made here instead. actauth's own Gate only ever appends this
  // exact suffix to a decision's reason when the rule it matched said
  // 'ask' in the first place (see actauth's own gate.ts) - the one
  // reliable way to tell "a human was actually asked, live" apart from a
  // straight allow/deny rule that never asked anyone anything. Without
  // this check, every interactively-approved or -denied call shows up
  // twice: once as the approval card itself, once more as a redundant
  // second "approval needed" card right under it.
  function wasAskedInteractively(detailText) {
    return !!detailText && (detailText.indexOf(' \\u2014 human approved') !== -1 || detailText.indexOf(' \\u2014 human denied') !== -1);
  }

  function showThinking() {
    var div = appendChatMessage('assistant', '');
    div.classList.add('msg-thinking');
    div.querySelector('.msg-body').innerHTML = '<span class="dot"></span><span class="dot"></span><span class="dot"></span>';
    thinkingEl = div;
  }

  function removeThinking() {
    if (thinkingEl) {
      thinkingEl.remove();
      thinkingEl = null;
    }
  }

  function eventCategory(eventName) {
    var idx = eventName.indexOf(':');
    return idx === -1 ? '' : 'event-' + eventName.slice(0, idx);
  }

  function loadSavedSessions() {
    try {
      var raw = localStorage.getItem(SESSIONS_STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      return [];
    }
  }

  function saveSavedSessions(list) {
    try {
      localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(list));
    } catch (err) {
      // best-effort — private browsing / a full quota just means this
      // session won't be in the list after a refresh, not a hard failure.
    }
  }

  // Most-recently-used first, one entry per {agent, sessionId} (a resumed
  // session that gets a new message moves back to the top instead of
  // duplicating), capped so this can't grow without bound over a long
  // browser lifetime.
  function rememberSession(agent, id, preview) {
    var list = loadSavedSessions().filter(function (s) { return !(s.agent === agent && s.sessionId === id); });
    list.unshift({ agent: agent, sessionId: id, preview: preview, updatedAt: Date.now() });
    if (list.length > MAX_SAVED_SESSIONS) list = list.slice(0, MAX_SAVED_SESSIONS);
    saveSavedSessions(list);
    renderSessionsPane();
  }

  function forgetSession(agent, id) {
    saveSavedSessions(loadSavedSessions().filter(function (s) { return !(s.agent === agent && s.sessionId === id); }));
    renderSessionsPane();
  }

  // Same "browser-local, best-effort" fallback rememberSession's own
  // preview field already is (see its doc comment) — just for the
  // in-flight turn's *assistant* text instead of the user's own message.
  // Written every time a live 'assistant:text' event arrives (see
  // handleFrame below) and cleared the moment the turn actually finishes
  // ('done'/'error'), so a resume finds it set only while genuinely
  // waiting on a still-pending approval/question — exactly the window
  // resumeSession's own history fetch can't see into yet (see its own
  // doc comment on why the *user's* message needs the same treatment).
  function updateSessionField(agent, id, field, value) {
    var list = loadSavedSessions();
    for (var i = 0; i < list.length; i++) {
      if (list[i].agent === agent && list[i].sessionId === id) {
        list[i][field] = value;
        saveSavedSessions(list);
        return;
      }
    }
  }

  // The toolbar names the conversation by its first message; its id is on
  // hover and copied on click.
  function setSessionLabel(id, title) {
    var t = String(title || '').trim();
    sessionLabel.textContent = t ? (t.length > 80 ? t.slice(0, 79) + String.fromCharCode(8230) : t) : sessionText(id);
    sessionLabel.title = 'Session ' + id + ' (click to copy its id)';
    sessionLabel.classList.add('copyable');
    sessionLabel.classList.remove('is-new');
  }

  // When a conversation was last active: its time today, else its date.
  function sessionWhen(ms) {
    var d = new Date(ms);
    var today = new Date(); today.setHours(0, 0, 0, 0);
    if (d >= today) return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    return d.toLocaleDateString(undefined, d.getFullYear() === today.getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
  }
  // Which day group a conversation falls in.
  function sessionGroup(ms) {
    var day = 86400000;
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var t = today.getTime();
    if (ms >= t) return 'Today';
    if (ms >= t - day) return 'Yesterday';
    if (ms >= t - 7 * day) return 'Previous 7 days';
    if (ms >= t - 30 * day) return 'Previous 30 days';
    return 'Older';
  }

  function renderSessionsPane() {
    var agent = agentSelect.value;
    var all = loadSavedSessions().filter(function (s) { return s.agent === agent; });
    var q = sessionsSearch ? sessionsSearch.value.trim().toLowerCase() : '';
    var list = q ? all.filter(function (s) { return String(s.preview || '').toLowerCase().indexOf(q) !== -1; }) : all;
    sessionsPane.textContent = '';
    if (!list.length) {
      setEmptyHint(sessionsPane, q ? 'No conversation matches.' : 'Past conversations with this agent appear here.');
      return;
    }
    var lastGroup = '';
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var group = sessionGroup(item.updatedAt);
      if (group !== lastGroup) {
        var gh = document.createElement('div');
        gh.className = 'session-group';
        gh.textContent = group;
        sessionsPane.appendChild(gh);
        lastGroup = group;
      }
      var div = document.createElement('div');
      div.className = 'session-item' + (item.sessionId === sessionId ? ' active' : '');
      var preview = document.createElement('span');
      preview.className = 'preview';
      preview.textContent = item.preview || '(empty)';
      var time = document.createElement('span');
      time.className = 'session-time';
      time.textContent = sessionWhen(item.updatedAt);
      time.title = new Date(item.updatedAt).toLocaleString();
      var removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'session-remove';
      removeBtn.textContent = '\\u00d7';
      removeBtn.title = 'Remove from this list';
      div.appendChild(preview);
      div.appendChild(time);
      div.appendChild(removeBtn);
      (function (item) {
        div.addEventListener('click', function () { resumeSession(item); });
        removeBtn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          forgetSession(item.agent, item.sessionId);
        });
      })(item);
      sessionsPane.appendChild(div);
    }
  }

  // Every tool_use/tool_result pair reconstructs as a tool call card (see
  // appendToolCallCard above) — approved and successful, denied, or
  // skipped alike, not just the denied/skipped subset this used to be
  // limited to. A refresh used to leave a successful call with zero trace
  // it ever happened (that used to be "what the Loop events pane is
  // for," but that pane only ever covers the *live* run that produced it,
  // never a resumed one) — confirmed live that resuming a session after
  // approving a tool call left no way to see what it was even called
  // with, or what it returned. toolCallsById correlates a tool_result
  // back to which tool it's for (by tool_use_id) across the two separate
  // messages that always bundle them — threaded in from resumeSession's
  // own render loop below, one map per session render.
  function renderHistoryMessage(msg, toolCallsById) {
    if (Array.isArray(msg.content)) {
      for (var i = 0; i < msg.content.length; i++) {
        var block = msg.content[i];
        if (block.type === 'tool_use') {
          toolCallsById[block.id] = { name: block.name, input: block.input };
        } else if (block.type === 'tool_result' && typeof block.content === 'string') {
          var call = toolCallsById[block.tool_use_id];
          var toolName = call ? call.name : 'a tool call';
          var toolArgs = call ? call.input : undefined;
          // Plain prefix checks, not a regex — this whole file is one
          // outer TS template literal (see its own top-of-file doc
          // comment), so an unrecognized backslash escape gets silently
          // dropped when TS compiles it, and a two-character regex class
          // meant to match any character including newlines quietly
          // turned into a class that only matches two literal letters in
          // the actually served script — confirmed by extracting and
          // inspecting the real served script, not just re-typing the
          // intended pattern in a standalone test file (which doesn't go
          // through this file's own compile step, so never would have
          // caught this). That silently broke every denied/skipped
          // reconstruction earlier this session, the whole time.
          var deniedPrefix = 'denied: ';
          var skippedPrefix = 'skipped: ';
          if (!block.is_error) {
            // block.reason (see run-agent.ts's own ModelContentBlock.reason)
            // is the actauth decision's own "matched rule '...'" text —
            // the tool's actual return value is deliberately not shown
            // here (that's the Loop events pane's job for the live run
            // that produced it); this card is about *why it was allowed*,
            // not what it returned.
            appendToolCallCard(toolName, toolArgs, block.reason, 'Approved.');
          } else if (block.content.indexOf(deniedPrefix) === 0) {
            appendToolCallCard(toolName, toolArgs, block.content.slice(deniedPrefix.length), 'Denied.');
          } else if (block.content.indexOf(skippedPrefix) === 0) {
            appendToolCallCard(toolName, toolArgs, block.content.slice(skippedPrefix.length), 'Skipped.');
          } else {
            appendToolCallCard(toolName, toolArgs, block.content, 'Error.');
          }
        }
      }
    }

    if (typeof msg.content === 'string') {
      // The note the server gives the agent when work a tool left running
      // finishes (core/background-work.ts): only the agent's answer shows.
      if (msg.role === 'user' && msg.content.indexOf('[Background work you started ') === 0) return;
      appendChatMessage(msg.role, msg.content);
      return;
    }
    if (!Array.isArray(msg.content)) return;
    var text = msg.content
      .filter(function (b) { return b.type === 'text'; })
      .map(function (b) { return b.text; })
      .join('\\n');
    if (text) appendChatMessage(msg.role, text);
  }

  function resumeSession(item) {
    if (isSending || item.sessionId === sessionId) return;
    agentSelect.value = item.agent;
    updateCaption();
    sessionId = item.sessionId;
    setSessionLabel(sessionId, item.preview);
    chatPane.textContent = '';
    toolCallCardsById = {};
    knownUrlsByBase = {};
    setEmptyHint(timelinePane, 'Each step of a turn (model calls, tool calls, permission checks) appears here as the agent runs.');
    renderSessionsPane();

    fetch('/agents/' + encodeURIComponent(item.agent) + '/sessions/' + encodeURIComponent(item.sessionId))
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (sessionId !== item.sessionId) return;
        var history = data.history || [];
        var lastRenderedUserText = null;
        var toolCallsById = {};
        for (var i = 0; i < history.length; i++) {
          renderHistoryMessage(history[i], toolCallsById);
          if (history[i].role === 'user' && typeof history[i].content === 'string') lastRenderedUserText = history[i].content;
        }
        if (!history.length) setEmptyHint(chatPane, 'This session has no messages yet.');
        watchBackground(item.agent, item.sessionId);
        // The turn that's currently pending (see checkForPendingItems
        // below), if there is one, hasn't been persisted at all yet —
        // withSession only appends a whole turn once it fully completes,
        // human-wait included (see session-store.ts's own withSession) —
        // so the very message that triggered it wouldn't show up above,
        // making the pending card look like it came out of nowhere. The
        // sidebar already has it locally regardless (rememberSession
        // saves it the moment it's sent), so fall back to that instead.
        if (item.preview && item.preview !== lastRenderedUserText) {
          clearEmptyHint(chatPane);
          appendChatMessage('user', item.preview);

          // Same reasoning, one message later: the turn's own assistant
          // text (its "I'll do X" alongside the tool_use an approval/
          // question card is about) hasn't persisted yet either, for the
          // exact same reason the user's own message above hasn't — only
          // reachable inside this branch since it can only be genuinely
          // pending when the user message itself is too (withSession
          // persists a whole turn atomically, never half of one).
          // pendingAssistantText is written live by handleFrame's own
          // 'assistant:text' branch and cleared the moment the turn
          // actually finishes, so a stale leftover here can't happen —
          // it's only ever set while this exact window is still open.
          // Without this, resuming while an approval/question is pending
          // showed only the bare card, with the reasoning it was
          // responding to nowhere on the page until the card was decided.
          if (item.pendingAssistantText) appendChatMessage('assistant', item.pendingAssistantText);
        }
        checkForPendingItems(item.agent, item.sessionId);
      })
      .catch(function (err) {
        setEmptyHint(chatPane, 'Could not load this session: ' + err.message);
      });
  }

  function checkForPendingItems(agent, targetSessionId) {
    var resumeContext = { agent: agent, sessionId: targetSessionId };
    fetch('/agents/' + encodeURIComponent(agent) + '/sessions/' + encodeURIComponent(targetSessionId) + '/questions')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (sessionId !== targetSessionId) return;
        var questions = data.questions || [];
        for (var i = 0; i < questions.length; i++) appendQuestionCard(questions[i], resumeContext);
      })
      .catch(function () {});
    fetch('/agents/' + encodeURIComponent(agent) + '/sessions/' + encodeURIComponent(targetSessionId) + '/approvals')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (sessionId !== targetSessionId) return;
        var approvals = data.approvals || [];
        for (var i = 0; i < approvals.length; i++) appendApprovalCard(approvals[i], resumeContext);
      })
      .catch(function () {});
  }

  function appendTimelineEntry(eventName, data) {
    clearEmptyHint(timelinePane);
    var div = document.createElement('div');
    div.className = 'event ' + eventCategory(eventName);
    var label = document.createElement('div');
    label.className = 'event-label';
    label.textContent = eventName;
    var pre = document.createElement('pre');
    pre.className = 'event-data';
    // Every LoopEvent's own 'type' field already duplicates eventName
    // (the SSE event name above it) - stripped here so the JSON blob
    // shows only what's specific to this event, not the label twice.
    var displayData = data;
    if (data && typeof data === 'object' && 'type' in data) {
      displayData = Object.assign({}, data);
      delete displayData.type;
    }
    pre.textContent = JSON.stringify(displayData, null, 2);
    div.appendChild(label);
    div.appendChild(pre);
    timelinePane.appendChild(div);
    timelinePane.scrollTop = timelinePane.scrollHeight;
  }

  function parseExtraHeaders(text) {
    var result = {};
    var lines = text.split('\\n');
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      var idx = line.indexOf(':');
      if (idx === -1) continue;
      var key = line.slice(0, idx).trim();
      var value = line.slice(idx + 1).trim();
      if (key) result[key] = value;
    }
    return result;
  }

  function parseExtraBody(text) {
    var trimmed = text.trim();
    if (!trimmed) return {};
    try {
      return JSON.parse(trimmed);
    } catch (err) {
      appendChatMessage('error', 'Extra body fields must be valid JSON: ' + err.message);
      return null;
    }
  }

  function updateCaption() {
    var name = agentSelect.value;
    if (!currentAgents.length) {
      agentCaption.textContent = 'No agents registered — add one under agents/.';
      configLink.style.display = 'none';
      return;
    }
    configLink.style.display = '';
    var agent = null;
    for (var i = 0; i < currentAgents.length; i++) {
      if (currentAgents[i].name === name) { agent = currentAgents[i]; break; }
    }
    agentCaption.textContent = agent ? agent.systemPrompt : '';
    configLink.href = '/agents/config' + (name ? '?agent=' + encodeURIComponent(name) : '');
  }

  function updateSendButtonState() {
    sendButton.disabled = isSending || !messageInput.value.trim() || !agentSelect.value;
  }

  // Work a tool left running in this conversation (a long export, a
  // batch of images): the session says how many are still going. Once
  // they're done, the agent's follow-up is shown as it lands.
  var backgroundTimer = null;
  function watchBackground(agent, sid) {
    if (backgroundTimer) clearTimeout(backgroundTimer);
    backgroundTimer = null;
    if (!agent || !sid) return;
    var url = '/agents/' + encodeURIComponent(agent) + '/sessions/' + encodeURIComponent(sid);
    var seen = -1;
    function poll() {
      if (sessionId !== sid || isSending) return;
      fetch(url, { cache: 'no-store' })
        .then(function (r) { return r.json(); })
        .then(function (data) {
          if (sessionId !== sid || isSending) return;
          var history = data.history || [];
          if (data.background) {
            if (seen < 0) seen = history.length;
            backgroundTimer = setTimeout(poll, 4000);
            return;
          }
          if (seen < 0) return;
          var calls = {};
          for (var i = seen; i < history.length; i++) renderHistoryMessage(history[i], calls);
        })
        .catch(function () { backgroundTimer = setTimeout(poll, 15000); });
    }
    poll();
  }

  function setSending(sending) {
    isSending = sending;
    var hasAgents = currentAgents.length > 0;
    messageInput.disabled = sending || !hasAgents;
    agentSelect.disabled = sending || !hasAgents;
    newConversationButton.disabled = sending;
    sendButton.textContent = sending ? 'Sending\\u2026' : 'Send';
    updateSendButtonState();
  }

  function resetConversation() {
    sessionId = null;
    toolCallCardsById = {};
    knownUrlsByBase = {};
    removeThinking();
    sessionLabel.textContent = 'New conversation';
    sessionLabel.classList.remove('copyable');
    sessionLabel.classList.add('is-new');
    sessionLabel.title = '';
    var name = agentSelect.value;
    if (name) showWelcome(name);
    else setEmptyHint(chatPane, 'No agents yet. Create one to start chatting.');
    setEmptyHint(timelinePane, 'Each step of a turn (model calls, tool calls, permission checks) appears here as the agent runs.');
    renderSessionsPane();
  }

  var PROVIDER_NAMES = { openai: 'OpenAI', anthropic: 'Anthropic', gemini: 'Gemini', meta: 'Meta', xai: 'xAI', deepseek: 'DeepSeek', kimi: 'Kimi', glm: 'GLM' };
  var OTHER_CALLS = { allow: 'run on their own', ask: 'ask you first', deny: 'never run' };

  // The console's agent header + tabs (web/console-shell.ts), with this
  // page as the Chat tab. Rendered from the /agents list right away, then
  // again once this agent's config arrives with its model and counts.
  function renderAgentHead() {
    var head = document.getElementById('leHead');
    var name = agentSelect.value;
    if (!name) {
      head.innerHTML = '<div class="le-head plain"><div class="le-title"><button type="button" class="le-menu-btn" data-le-menu aria-label="Open navigation">&#9776;</button>' +
        '<div><h1>Chat</h1><p>No agents yet. <a href="/agents?view=hire">Hire one</a> or add a folder under agents/.</p></div></div></div>';
      return;
    }
    leShell.setActive(name);
    var agent = currentAgents.filter(function (a) { return a.name === name; })[0] || {};
    function draw(cfg) {
      var chips = [];
      var counts = {};
      if (cfg) {
        currentConfig = Object.assign({ name: name }, cfg);
        fillStarters();
        chips.push(typeof cfg.model === 'string' ? { text: cfg.model, mono: true } : { text: (PROVIDER_NAMES[cfg.model.provider] || cfg.model.provider) + ' \u00b7 ' + (cfg.model.model || 'default model') });
        if (cfg.permissions) chips.push({ text: 'Other tool calls ' + (OTHER_CALLS[cfg.permissions.defaultDecision] || cfg.permissions.defaultDecision) });
        counts = { tools: cfg.tools.length, skills: cfg.skills.length, abilities: cfg.abilityCount, workflows: cfg.skills.filter(function (s) { return s.workflow; }).length };
      }
      head.innerHTML = leShell.renderHead({ name: name, displayName: agent.displayName, prompt: agent.systemPrompt, chips: chips, tab: 'chat', counts: counts });
    }
    draw(null);
    fetch('/agents/' + encodeURIComponent(name) + '/config')
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (cfg) {
        if (!cfg || agentSelect.value !== name) return;
        draw(cfg);
        // Messaging Apps and Schedules, counted as their tabs count them.
        fetch('/agents/' + encodeURIComponent(name) + '/notifier').then(function (r) { return r.ok ? r.json() : null; }).then(function (n) {
          if (n && agentSelect.value === name) leShell.setCount('messaging', (n.connections || []).length || (n.source === 'code' || n.source === 'default' ? 1 : 0));
        }).catch(function () {});
        fetch('/agents/' + encodeURIComponent(name) + '/schedules').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
          if (d && agentSelect.value === name) leShell.setCount('schedules', (d.tasks || []).filter(function (t) { return t.status !== 'cancelled' && t.status !== 'done'; }).length);
        }).catch(function () {});
      })
      .catch(function () {});
  }

  // History and Run trace can each be hidden; remembered per browser.
  // Run trace starts hidden; History too on a narrow screen, where it'd
  // stack above the conversation. (v2: the trace's old default was shown.)
  var chatBody = document.getElementById('chatBody');
  var historyToggle = document.getElementById('historyToggle');
  var traceToggle = document.getElementById('traceToggle');
  var panes = { history: window.innerWidth > 860, trace: false };
  try {
    var savedPanes = JSON.parse(localStorage.getItem('loopengine.chatPanes.v2') || 'null');
    if (savedPanes && window.innerWidth > 860) panes = savedPanes;
  } catch (e) {}
  function applyPanes() {
    chatBody.classList.toggle('no-history', !panes.history);
    chatBody.classList.toggle('no-trace', !panes.trace);
    historyToggle.setAttribute('aria-pressed', String(panes.history));
    traceToggle.setAttribute('aria-pressed', String(panes.trace));
    try { localStorage.setItem('loopengine.chatPanes.v2', JSON.stringify(panes)); } catch (e) {}
  }
  historyToggle.addEventListener('click', function () { panes.history = !panes.history; applyPanes(); });
  traceToggle.addEventListener('click', function () { panes.trace = !panes.trace; applyPanes(); });
  applyPanes();

  function loadAgents() {
    fetch('/agents')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        currentAgents = data.agents || [];
        agentSelect.textContent = '';
        for (var i = 0; i < currentAgents.length; i++) {
          var opt = document.createElement('option');
          opt.value = currentAgents[i].name;
          opt.textContent = currentAgents[i].name;
          agentSelect.appendChild(opt);
        }
        // Deep-linked from the agents list or config page (?agent=name) —
        // preselect it if it's a real, currently-registered agent.
        var requested = new URLSearchParams(location.search).get('agent');
        if (requested && currentAgents.some(function (a) { return a.name === requested; })) {
          agentSelect.value = requested;
        }
        var hasAgents = currentAgents.length > 0;
        agentSelect.disabled = !hasAgents;
        messageInput.disabled = !hasAgents;
        messageInput.placeholder = hasAgents
          ? 'Message ' + (agentSelect.value || '') + '\\u2026'
          : 'No agents registered';
        updateCaption();
        renderAgentHead();
        resetConversation();
        // A past conversation to open (?session=, from an agent's Runs tab).
        var wantedSession = new URLSearchParams(location.search).get('session');
        if (hasAgents && wantedSession && agentSelect.value) resumeSession({ agent: agentSelect.value, sessionId: wantedSession });
        // A one-off job from a goal (?message=...) arrives ready to send.
        var prefill = new URLSearchParams(location.search).get('message');
        if (hasAgents && prefill && !messageInput.value) messageInput.value = prefill;
        updateSendButtonState();
        if (hasAgents) messageInput.focus();
      })
      .catch(function (err) {
        agentCaption.textContent = 'Could not load agents: ' + err.message;
        renderAgentHead();
        resetConversation();
      });
  }

  function handleFrame(frame) {
    var lines = frame.split('\\n');
    var eventName = 'message';
    var dataLine = '';
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].indexOf('event: ') === 0) eventName = lines[i].slice(7);
      else if (lines[i].indexOf('data: ') === 0) dataLine = lines[i].slice(6);
    }
    var data;
    try {
      data = JSON.parse(dataLine);
    } catch (err) {
      data = dataLine;
    }
    if (eventName === 'session') {
      sessionId = data.sessionId;
      var saved = loadSavedSessions().filter(function (x) { return x.sessionId === sessionId; })[0];
      setSessionLabel(sessionId, (saved && saved.preview) || lastSentMessage);
      if (lastSentMessage) {
        rememberSession(agentSelect.value, sessionId, lastSentMessage);
        lastSentMessage = null;
      }
    } else if (eventName === 'done') {
      removeThinking();
      var doneEl = appendChatMessage('assistant', data.text);
      // stopReason (see run-agent.ts's own RunAgentResult) marks this as
      // a synthetic notice, not something the model actually said — a
      // denied tool call stopping the loop right there, same as
      // max_turns already could. Visually distinct so it doesn't read
      // like a normal finished answer.
      if (data.stopReason) doneEl.classList.add('msg-stopped');
      if (sessionId) updateSessionField(agentSelect.value, sessionId, 'pendingAssistantText', null);
    } else if (eventName === 'error') {
      removeThinking();
      appendChatMessage('error', data.error);
      if (sessionId) updateSessionField(agentSelect.value, sessionId, 'pendingAssistantText', null);
    } else if (eventName === 'assistant:text') {
      removeThinking();
      appendChatMessage('assistant', data.text);
      showThinking();
      if (sessionId) updateSessionField(agentSelect.value, sessionId, 'pendingAssistantText', data.text);
    } else if (eventName === 'tool:started') {
      // Fired the instant any call is decided, auto-allowed or
      // interactively asked alike (see run-agent.ts's own 'tool:started'
      // log call - it emits this unconditionally now, no notion of
      // "already shown elsewhere"). An interactively-asked call already
      // has its own approval card showing this decision (see
      // appendApprovalCard/wasAskedInteractively above) - no redundant
      // 'Running…' card needed for it, unlike an auto-allowed call which
      // had nothing shown until now.
      removeThinking();
      if (!wasAskedInteractively(data.detailText)) {
        appendToolCallCard(data.tool, data.args, data.detailText, 'Running\\u2026', data.id);
      }
      showThinking();
      appendTimelineEntry(eventName, data);
    } else if (eventName === 'tool:result') {
      // A tool call's own resolution (see run-agent.ts's own 'tool:result'
      // log call, also unconditional now) - auto-allowed, approved,
      // denied, or skipped alike. An interactively-approved call that
      // then executed successfully already has its own approval card
      // saying "Approved." - redundant to show again. A rejected
      // execution is new information that card never had (it only ever
      // showed the *decision*, not what running the call actually did),
      // so it still gets shown regardless.
      removeThinking();
      if (!wasAskedInteractively(data.detailText) || data.statusText === 'Error.') {
        // A call that got its own 'tool:started' card above updates it in
        // place (updateToolCallCard); one that didn't (denied/skipped, or
        // the rejected-after-interactive-approval case just above) gets a
        // fresh card instead - same fallback renderHistoryMessage's replay
        // of stored history already relies on for a resumed session, which
        // never sees 'tool:started' at all.
        if (!updateToolCallCard(data.id, data.statusText)) {
          appendToolCallCard(data.tool, data.args, data.detailText, data.statusText, data.id);
        }
      }
      showThinking();
      appendTimelineEntry(eventName, data);
    } else if (eventName === 'approval:pending') {
      removeThinking();
      appendApprovalCard(data);
      appendTimelineEntry(eventName, data);
    } else if (eventName === 'question:pending') {
      removeThinking();
      appendQuestionCard(data);
      appendTimelineEntry(eventName, data);
    } else if (eventName === 'toollane:result') {
      // data.summary is a tool's raw, unreshaped return value (see
      // knownUrlsByBase's own doc comment above) — a JSON string for
      // this ability, but tools generally can return plain text too, so
      // a parse failure here just means nothing to record, not an error.
      if (typeof data.summary === 'string') {
        try {
          recordKnownUrls(JSON.parse(data.summary));
        } catch (err) {
          // Not JSON — nothing to correct against.
        }
      }
      appendTimelineEntry(eventName, data);
    } else {
      appendTimelineEntry(eventName, data);
    }
  }

  function sendMessage() {
    if (isSending) return;
    var agent = agentSelect.value;
    var message = messageInput.value.trim();
    if (!agent || !message) return;

    var extraHeaders = parseExtraHeaders(extraHeadersInput.value);
    var extraBody = parseExtraBody(extraBodyInput.value);
    if (extraBody === null) return;

    var body = { message: message };
    if (sessionId) body.sessionId = sessionId;
    for (var key in extraBody) body[key] = extraBody[key];

    var headers = { 'content-type': 'application/json' };
    for (var hk in extraHeaders) headers[hk] = extraHeaders[hk];

    appendChatMessage('user', message);
    lastSentMessage = message;
    messageInput.value = '';
    setSending(true);
    showThinking();

    function finish() {
      removeThinking();
      setSending(false);
      messageInput.focus();
      watchBackground(agent, sessionId);
    }

    fetch('/agents/' + encodeURIComponent(agent) + '/messages/stream', {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(body),
    })
      .then(function (response) {
        var contentType = response.headers.get('content-type') || '';
        if (contentType.indexOf('text/event-stream') === -1) {
          return response.json()
            .catch(function () { return { error: 'HTTP ' + response.status }; })
            .then(function (data) {
              appendChatMessage('error', data.error || ('HTTP ' + response.status));
              finish();
            });
        }

        var reader = response.body.getReader();
        var decoder = new TextDecoder();
        var buffer = '';

        function pump() {
          return reader.read().then(function (chunk) {
            if (chunk.done) {
              buffer += decoder.decode();
              if (buffer.trim()) handleFrame(buffer);
              finish();
              return;
            }
            buffer += decoder.decode(chunk.value, { stream: true });
            var idx;
            while ((idx = buffer.indexOf('\\n\\n')) !== -1) {
              var frame = buffer.slice(0, idx);
              buffer = buffer.slice(idx + 2);
              handleFrame(frame);
            }
            return pump();
          });
        }

        return pump();
      })
      .catch(function (err) {
        appendChatMessage('error', 'Network error: ' + err.message);
        finish();
      });
  }

  agentSelect.addEventListener('change', function () {
    updateCaption();
    renderAgentHead();
    resetConversation();
    updateSendButtonState();
  });
  messageInput.addEventListener('input', updateSendButtonState);
  newConversationButton.addEventListener('click', resetConversation);
  sendButton.addEventListener('click', sendMessage);
  messageInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  // A starter puts its words in the box, ready to send or edit.
  chatPane.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-starter]');
    if (!b || isSending) return;
    messageInput.value = b.getAttribute('data-starter');
    updateSendButtonState();
    messageInput.focus();
  });
  if (sessionsSearch) sessionsSearch.addEventListener('input', renderSessionsPane);
  var optionsToggle = document.getElementById('optionsToggle');
  var requestOptions = document.getElementById('requestOptions');
  if (optionsToggle && requestOptions) optionsToggle.addEventListener('click', function () {
    requestOptions.open = !requestOptions.open;
    optionsToggle.setAttribute('aria-expanded', String(requestOptions.open));
  });
  sessionLabel.addEventListener('click', function () {
    if (!sessionId || !navigator.clipboard) return;
    navigator.clipboard.writeText(sessionId).then(function () {
      var original = sessionLabel.textContent;
      sessionLabel.textContent = 'Session id copied';
      setTimeout(function () { sessionLabel.textContent = original; }, 1000);
    });
  });

  loadAgents();
})();
</script>
</body>
</html>
`
