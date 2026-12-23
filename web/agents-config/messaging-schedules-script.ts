// Permissions/Actauth rendering, Messaging tab (pending, channels, approvers), and Schedules tab.
import { MESSAGING_ICONS } from '../messaging-icons.js'
import { MESSAGE_GLYPH, WORKFLOW_GLYPH } from '../console-shell.js'

export const messagingSchedulesScript: string = `  // ---- Overview's own Actauth section: read-only, from cfg.permissions
  // (already resolved by run-agent.ts's own loadRules — 3-segment
  // scopePattern, "when" conditions included). The dedicated Actauth tab
  // below is a *different* view: editable, and reading/writing the raw
  // 2-segment scope actauth.yml itself has, via a separately-fetched
  // GET /agents/:name/actauth — see renderActauthTabPlaceholder. Keeping
  // these two independent avoids a scope-format mismatch: round-tripping
  // cfg.permissions' own expanded 3-segment scopePattern back through an
  // edit would permanently "expand" a hand-authored 2-segment rule the
  // moment anyone touched it. ----

  // ---- Actauth tab: editable — add/edit/delete rules and set
  // default_decision via actauth-admin.ts, working directly against the
  // file's own raw scope strings (see the comment above). Lazily loaded
  // the same way Gateway Tools is (see loadActauthTab/actauthLoadedFor):
  // not because reading it is expensive here (it's a plain file read,
  // unlike describeGatewayTools' live reconnects), just to avoid a
  // redundant fetch on every agent switch for a tab that isn't always
  // opened. ----

  function renderActauthTabPlaceholder() {
    return '<div id="pendingNote"></div>' +
      '<section id="actauthSection"><div id="actauthContent"><p class="hint">Loading&hellip;</p></div></section>';
  }

  // The Channels tab: pending decisions, optional outbound/two-way channels
  // (Slack, Telegram, Lark, Email, Webhook), and recent deliveries.
  function renderMessagingTabPlaceholder() {
    return '<p class="muted pm-intro">Approvals, questions, and run updates always land in the <a href="/inbox">Inbox</a> automatically. Connect Slack, Telegram, Lark, Email, or your own app below only if you also want push notifications or two-way chat there.</p>' +
      '<div id="pendingContent"></div>' +
      '<div id="approvalsContent"><p class="hint">Loading&hellip;</p></div>';
  }

  // The Channels tab's count: connected channels, from the agent's
  // notifier (omitted when 0 so optional setup doesn't look like a
  // missing counter).
  function showMessagingCount(notifier) {
    var link = detail.querySelector('.le-tab[data-tab="channels"]');
    if (!link) return;
    var n = notifier ? ((notifier.connections || []).length || (notifier.source === 'code' || notifier.source === 'default' ? 1 : 0)) : 0;
    if (n > 0) {
      leShell.setCount('channels', n);
    } else {
      var badge = link.querySelector('.le-count');
      if (badge) badge.remove();
    }
  }

  // How many decisions are waiting: an amber badge beside Channels,
  // seen from every tab, and a banner at the top of Guardrails.
  function showPendingCount(n) {
    var link = detail.querySelector('.le-tab[data-tab="channels"]');
    var badge = link && link.querySelector('.le-pending');
    if (link && n && !badge) { badge = document.createElement('span'); badge.className = 'le-pending'; link.appendChild(badge); }
    if (badge) {
      if (n) { badge.textContent = String(n); badge.title = (n === 1 ? '1 request is' : n + ' requests are') + ' waiting for a decision'; }
      else badge.remove();
    }
    var note = detail.querySelector('#pendingNote');
    if (note) {
      note.innerHTML = n
        ? '<div class="approvals-nudge">' + (n === 1 ? '1 request is' : n + ' requests are') + ' waiting for a decision. <a href="?agent=' + encodeURIComponent(currentName || '') + '&tab=channels" data-tab="channels">Review in Channels</a></div>'
        : '';
    }
  }

  function refreshPendingCount(name) {
    fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/pending').then(function (r) {
      if (currentName === name && r.ok) showPendingCount((r.body.pending || []).length);
    });
  }

  // A decision in words, as on the homepage: Allow, Ask me (wait for a
  // person) or Never.
  var DECISION_LABELS = { allow: 'Allow', ask: 'Ask me', deny: 'Never' };

  // Three buttons for a decision; the pressed one is current. attrs
  // says what the switch sets (a rule, or the default decision).
  function decisionSwitch(current, label, attrs) {
    return '<div class="decision-switch" role="group" aria-label="' + escapeHtml(label) + '" ' + attrs + '>' +
      ['allow', 'ask', 'deny'].map(function (d) {
        return '<button type="button" data-decision="' + d + '" aria-pressed="' + (current === d ? 'true' : 'false') + '">' + DECISION_LABELS[d] + '</button>';
      }).join('') + '</div>';
  }

  // The App column: an app by its title (Stripe), else by its name
  // (mcp-stripe); none for the agent's own tools.
  function abilityCellHtml(x) {
    if (x.app) return '<span title="' + escapeHtml(x.appName || '') + '">' + escapeHtml(x.app) + '</span>';
    return x.appName ? '<code>' + escapeHtml(x.appName) + '</code>' : '<span class="hint">The agent' + String.fromCharCode(8217) + 's own</span>';
  }

  // The Permissions tab: how many tool calls run on their own, ask first
  // or never run, and what anything else does; then every tool the agent
  // has, grouped by where it comes from, each with Allow / Ask me / Never
  // (saved at once: its rule for everyone is updated, or added). Rules in
  // full (scopes, names, adding and removing) are under it, in Permission rules.
  function renderPermissionsHtml(cfg) {
    var tools = cfg.tools || [];
    var groups = [];
    var byFrom = {};
    tools.forEach(function (t) {
      var key = t.app || t.appName || '';
      if (!byFrom[key]) { byFrom[key] = { label: abilityCellHtml(t), tools: [] }; groups.push(key); }
      byFrom[key].tools.push(t);
    });
    var row = function (t) {
      var decision = t.editable
        ? decisionSwitch(t.decision, 'Decision for ' + t.tool, 'data-tool="' + escapeHtml(t.tool) + '"')
        : '<span class="le-pill ' + escapeHtml(t.decision) + '">' + escapeHtml(DECISION_LABELS[t.decision] || t.decision) + '</span>';
      var note = t.isDefault ? 'No rule: uses Anything else' : t.scopeNote;
      var others = t.others || [];
      // The tool's other rules, opened from the note: each one's scope,
      // decision and condition, with Remove (two clicks).
      var noteHtml = !note ? ''
        : others.length
          ? '<details class="pm-more"><summary class="pm-note">' + escapeHtml(note) + '</summary><ul class="pm-others">' + others.map(function (o) {
              var when = o.when ? ' when ' + escapeHtml(JSON.stringify(o.when)) : '';
              return '<li><span class="le-pill ' + escapeHtml(o.decision) + '">' + escapeHtml(DECISION_LABELS[o.decision] || o.decision) + '</span>' +
                '<span>' + (o.scope === '*/*' ? 'Everyone' : '<code>' + escapeHtml(o.scope) + '</code> only') + when +
                (o.overridden ? ' <span class="hint">(never applies: the rule above comes first)</span>' : '') +
                (o.name ? ' <span class="hint">' + escapeHtml(o.name) + '</span>' : '') + '</span>' +
                (o.name ? '<button type="button" class="pm-rule-remove delete-btn" data-rule="' + escapeHtml(o.name) + '">Remove</button>' : '<span class="hint">in actauth.yml</span>') +
                '</li>';
            }).join('') + '</ul></details>'
          : '<span class="pm-note">' + escapeHtml(note) + '</span>';
      return '<div class="pm-row" data-tool-name="' + escapeHtml(String(t.tool).toLowerCase()) + '">' +
        '<div class="pm-name"><code>' + escapeHtml(t.tool) + '</code>' + noteHtml + '</div>' +
        decision + '</div>';
    };
    var stat = function (d, label) {
      return '<div class="pm-stat pm-' + d + '"><span class="pm-stat-k">' + label + '</span><span class="pm-stat-v" data-pm-count="' + d + '">0</span></div>';
    };
    return '<p class="muted pm-intro">Decide which tool calls run on their own, which wait for you to approve, and which never run. A change is saved at once.</p>' +
      '<div class="le-grid le-tile-grid pm-stats">' + stat('allow', 'Run on their own') + stat('ask', 'Ask you first') + stat('deny', 'Never run') +
        '<div class="pm-stat pm-default"><span class="pm-stat-k">Anything else</span>' +
          decisionSwitch(cfg.defaultDecision, 'Decision when no rule matches', 'id="defaultDecisionSwitch"') +
          '<span class="pm-note">A tool with no rule, and any call no rule covers.</span>' +
          '<p class="error" id="defaultDecisionError" style="margin:0"></p></div></div>' +
      '<div class="pm-head"><h3>Tools (' + tools.length + ')</h3>' +
        (tools.length > 8 ? '<label class="le-search pm-search"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input type="search" id="pmFilter" placeholder="Find a tool" aria-label="Find a tool"></label>' : '') + '</div>' +
      (tools.length
        ? groups.map(function (k) {
            var g = byFrom[k];
            return '<section class="pm-group"><div class="pm-group-k">' + g.label + '<span class="pm-group-n">' + g.tools.length + '</span></div>' +
              '<div class="pm-list le-tile-list">' + g.tools.map(row).join('') + '</div></section>';
          }).join('') + '<p class="pm-none" id="pmNone" hidden>No tool matches.</p>'
        : '<div class="ab-empty">This agent has no tools yet. Add an app or tool on its <a href="?tab=tools" data-tab="tools">Setup &rarr; Tools</a>.</div>') +
      '<p class="error" id="toolsDecisionError" style="margin:6px 0 0"></p>';
  }

  // The counts at the top of Permissions, from the switches as they are.
  function countPermissions(perm) {
    var counts = { allow: 0, ask: 0, deny: 0 };
    perm.querySelectorAll('.decision-switch[data-tool] [aria-pressed="true"], .pm-row > .le-pill').forEach(function (el) {
      var d = el.dataset.decision || (el.classList.contains('allow') ? 'allow' : el.classList.contains('ask') ? 'ask' : el.classList.contains('deny') ? 'deny' : '');
      if (counts[d] != null) counts[d]++;
    });
    Object.keys(counts).forEach(function (d) {
      var el = perm.querySelector('[data-pm-count="' + d + '"]');
      if (el) el.textContent = String(counts[d]);
    });
  }
  function wirePermissionsView(perm) {
    countPermissions(perm);
    perm.addEventListener('click', function (ev) {
      if (ev.target.closest && ev.target.closest('.decision-switch')) setTimeout(function () { countPermissions(perm); }, 0);
    });
    var filter = perm.querySelector('#pmFilter');
    if (!filter) return;
    filter.addEventListener('input', function () {
      var q = filter.value.trim().toLowerCase();
      var shown = 0;
      perm.querySelectorAll('.pm-group').forEach(function (g) {
        var any = 0;
        g.querySelectorAll('.pm-row').forEach(function (r) { var hit = !q || r.dataset.toolName.indexOf(q) !== -1; r.hidden = !hit; if (hit) any++; });
        g.hidden = !any;
        shown += any;
      });
      perm.querySelector('#pmNone').hidden = shown > 0;
    });
  }

  // Under Permission rules' switches: Add a rule, for one tenant or
  // environment or a group of tools (the switches set the rest).
  function renderRulesEditorHtml(cfg) {
    return '<p class="error" id="rulesError" style="margin:6px 0 0"></p>' +
      '<div style="margin-top:16px"><button type="button" class="open-rule-form">Add a rule</button></div>' +
      editDialogHtml('<h3 id="ruleFormHeading">Add a rule</h3>', '<p>The first rule that matches a call decides it.</p>',
        '<form class="add-source" id="ruleForm">' +
          '<label>Name' +
            '<input name="name" id="ruleNameInput" required placeholder="my-rule-name">' +
          '</label>' +
          '<label>Who <span class="hint">(tenant/environment, e.g. "default/production" or "*/*" for everyone)</span>' +
            '<input name="scope" id="ruleScopeInput" required placeholder="default/production">' +
          '</label>' +
          '<label>Tool' +
            '<input name="tool" id="ruleToolInput" required placeholder="write_file">' +
          '</label>' +
          '<label>Decision' +
            '<select name="decision" id="ruleDecisionInput">' +
              '<option value="allow">Allow</option>' +
              '<option value="ask" selected>Ask me</option>' +
              '<option value="deny">Never</option>' +
            '</select>' +
          '</label>' +
          // Only when: conditions on the call's arguments (amount > 500),
          // all of them or any of them. None: the rule applies to every call.
          '<div class="rule-when"><div class="rule-when-head"><span>Only when <span class="hint">(optional: a condition on the call' + String.fromCharCode(8217) + 's arguments)</span></span>' +
            '<select id="ruleWhenJoin" aria-label="How conditions combine" hidden><option value="all">all of these hold</option><option value="any">any of these holds</option></select></div>' +
            '<div id="ruleWhenRows"></div>' +
            '<button type="button" class="rule-when-add" id="ruleWhenAdd">+ Add a condition</button></div>' +
          '<div id="ruleFormError" class="error"></div>' +
          '<div class="ed-actions"><button type="button" id="ruleCancelBtn" data-dialog-cancel style="display:none">Cancel</button><button type="submit" id="ruleSubmitBtn" class="primary">Add</button></div>' +
        '</form>') + '</section>';
  }

  // ---- Messaging tab: the decisions still waiting (GET .../pending),
  // where "ask" decisions go when nobody is in Chat, and whether the
  // agent answers replies there (web/notifier-admin.ts behind
  // GET/PUT/DELETE .../notifier), plus recent deliveries. Reloaded every
  // time the tab opens, so the waiting list is current. ----

  var lastNotifier = null;
  var NOTIFIER_EVENTS = [
    ['approval', 'Approvals'], ['question', 'Questions'], ['run_finish', 'Run finished'], ['run_start', 'Run started']
  ];

  function approvalsContentEl() {
    return detail.querySelector('#approvalsContent');
  }

  function renderPendingTable(pending) {
    if (!pending.length) return '<p class="hint">Nothing is waiting for a decision.</p>';
    return '<div class="le-table-wrap"><table><thead><tr><th>Waiting</th><th>Details</th><th>Session</th><th></th></tr></thead><tbody>' +
      pending.map(function (p) {
        var details = p.kind === 'question'
          ? escapeHtml((p.args && p.args.question) || p.reason)
          : '<code>' + escapeHtml(p.tool) + '</code> <span class="hint">' + escapeHtml(JSON.stringify(p.args)) + '</span>';
        var actions = p.kind === 'question'
          ? '<form class="pending-answer" data-id="' + escapeHtml(p.pendingId) + '" style="display:flex;gap:6px"><input name="answer" placeholder="Answer" required style="min-width:0"><button type="submit">Answer</button></form>'
          : '<div style="display:flex;gap:6px"><button type="button" class="primary pending-decide" data-id="' + escapeHtml(p.pendingId) + '" data-decision="approve">Approve</button>' +
            '<button type="button" class="pending-decide" data-id="' + escapeHtml(p.pendingId) + '" data-decision="deny">Deny</button></div>';
        if (p.decidePath) {
          actions += '<button type="button" class="pending-copy" data-path="' + escapeHtml(p.decidePath) + '" title="A link anyone can open to decide, no login needed" style="margin-top:6px">Copy link</button>';
        }
        return '<tr><td><span class="le-pill ' + (p.kind === 'question' ? 'accent' : 'ask') + '">' + (p.kind === 'question' ? 'question' : 'approval') + '</span>' +
          (p.createdAt ? '<div class="hint">' + escapeHtml(new Date(p.createdAt).toLocaleString()) + '</div>' : '') + '</td>' +
          '<td>' + details + '</td><td><code>' + escapeHtml(p.sessionId) + '</code></td><td>' + actions + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  // The Messaging tab lists one section per app; each is set up and
  // saved on its own. Your app (the webhook channel: out, to your own
  // app, not a workflow's Triggers webhook, in) always gets them once set up;
  // of the messaging apps, only the primary one does.
  var CHANNEL_TITLES = { webhook: 'Your app', telegram: 'Telegram', slack: 'Slack', lark: 'Lark / Feishu', email: 'Email' };
  // Each app's icon (web/messaging-icons.ts).
  var CHANNEL_ICONS = ${JSON.stringify(MESSAGING_ICONS)};
  var CHANNEL_BLURBS = {
    webhook: 'Sends this agent' + String.fromCharCode(8217) + 's approvals and questions, from chat and every workflow, to your own app.',
    telegram: 'A Telegram bot posts requests to a group, channel or person.',
    slack: 'A Slack app posts requests to a channel, with buttons and replies in threads.',
    lark: 'A Lark or Feishu app posts requests to a chat.',
    email: 'Requests are emailed through Resend, SendGrid or Postmark.'
  };

  function connectionFor(n, channel) {
    var list = n.connections || [];
    for (var i = 0; i < list.length; i++) if (list[i].channel === channel) return list[i];
    return null;
  }

  function renderNotifierStatus(n) {
    if (n.source === 'code') return 'Set in this agent&#39;s <code>index.ts</code> (<code>httpNotifier</code>, ' + escapeHtml(n.channel) + '). Edit it there; code always wins over the connections below.';
    var rule = ' Your app always gets them once set up; of Telegram, Slack, Lark and email, only the primary one does.';
    var active = n.active || [];
    var sending = active.filter(function (a) { return !a.missingSecret; }).map(function (a) {
      return a.channel === 'webhook' ? '<strong>your app</strong>' : '<strong>' + escapeHtml(CHANNEL_TITLES[a.channel] || a.channel) + '</strong> (primary)';
    });
    var waiting = active.filter(function (a) { return a.missingSecret; }).map(function (a) {
      return escapeHtml(CHANNEL_TITLES[a.channel] || a.channel) + ' is waiting for its secret (<code>' + escapeHtml(a.missingSecret) + '</code>)';
    });
    var appsSaved = (n.connections || []).some(function (c) { return c.channel !== 'webhook'; });
    var noPrimary = appsSaved && !n.primary ? ' No messaging app is primary: make one primary below.' : '';
    var html = sending.length ? 'Sending to ' + sending.join(' and ') + '.' : '';
    if (waiting.length) html += (html ? ' ' : '') + waiting.join('; ') + '.';
    if (html) return html + noPrimary + rule;
    var fallback = n.source === 'default' ? ' Until then the project-wide default webhook (<code>LOOPENGINE_DEFAULT_WEBHOOK_URL</code>, ' + escapeHtml(n.defaultWebhookUrl) + ') is used.' : ' Until then nobody is notified.';
    if (appsSaved) return '<strong>Nothing is sending.</strong>' + noPrimary + fallback + rule;
    return '<strong>Nowhere yet.</strong> Set up an app below; the first messaging app you save becomes primary.' + fallback + rule;
  }

  // The setup dialog's pieces. A field: its name, the control and at most
  // one short line of help.
  function msgField(label, control, hint) {
    return '<label class="msg-field"><span class="msg-field-k">' + label + '</span>' + control + (hint ? '<span class="msg-field-hint">' + hint + '</span>' : '') + '</label>';
  }
  // A switch-like checkbox row: what it does, and one line on it.
  function msgCheck(attrs, title, hint) {
    return '<label class="msg-check"><input type="checkbox"' + attrs + '><span><span class="msg-check-k">' + title + '</span>' + (hint ? '<span class="msg-field-hint">' + hint + '</span>' : '') + '</span></label>';
  }

  // Slack and Telegram: whether replies to a request are answered. On
  // unless turned off; locked on LoopEngine Cloud's free plan.
  function renderConversationsField(n, f, app) {
    var free = n.plan === 'free';
    var on = !free && f.conversations !== false;
    return msgCheck(' name="conversations" id="' + app + 'Conversations"' + (on ? ' checked' : '') + (free ? ' disabled' : ''),
      'Answer replies' + (free ? ' <span class="le-pill accent">Pro</span>' : ''),
      free ? 'Needs LoopEngine Pro. Approve and Deny buttons work on every plan.'
        : app === 'telegram' ? 'People reply to a request to ask about it; approvers can decide that way.' : 'People ask about a request in its thread; approvers can decide there.');
  }

  // Slack and Telegram: whether a DM to the bot, or a mention of it,
  // runs the agent. Off unless turned on; locked on the free plan.
  function renderJobsField(n, f, app) {
    var free = n.plan === 'free';
    var on = !free && f.jobs === true;
    return msgCheck(' name="jobs" id="' + app + 'Jobs"' + (on ? ' checked' : '') + (free ? ' disabled' : ''),
      'Start runs from messages' + (free ? ' <span class="le-pill accent">Pro</span>' : ''),
      free ? 'Needs LoopEngine Pro.' : 'A direct message or @mention runs the agent on it. Once approvers are listed, only they can.');
  }

  // A secret's state at a glance: a pill by the field's name, and a
  // placeholder saying whether typing replaces a saved one. Its value is
  // never shown.
  function secretPill(isSet) {
    return isSet ? '<span class="le-pill good">Saved</span>' : '';
  }
  function secretPlaceholder(isSet, missing) {
    return isSet ? 'Saved ' + String.fromCharCode(8212) + ' type a new one only to replace it' : missing;
  }
  var SECRET_HINTS = {
    slack: 'xoxb-' + String.fromCharCode(8230),
    webhook: 'A long random string, or Generate',
    telegram: '123456:ABC' + String.fromCharCode(8230),
    lark: 'App Secret',
    email: 'API key'
  };
  function secretField(n, channel, label, hint) {
    var isSet = n.secretsSet && n.secretsSet[channel];
    return msgField(label + secretPill(isSet),
      '<span class="msg-inline"><input type="password" name="secret" autocomplete="off" placeholder="' + escapeHtml(secretPlaceholder(isSet, SECRET_HINTS[channel] || '')) + '">' +
      (channel === 'webhook' ? '<button type="button" class="notifier-generate">Generate</button>' : '') + '</span>', hint);
  }
  // First-time steps, folded away once the app is set up.
  function msgSteps(open, title, items, extra) {
    return '<details class="msg-steps"' + (open ? ' open' : '') + '><summary>' + title + '</summary><ol>' +
      items.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ol>' + (extra || '') + '</details>';
  }

  // The settings only this app has: what to fill in to connect it
  // (connect), what it can do (options) and the fine print (advanced).
  function renderChannelFields(n, channel, f) {
    var input = function (name, placeholder, value, type) {
      return '<input' + (type ? ' type="' + type + '"' : '') + ' name="' + name + '" placeholder="' + placeholder + '" value="' + escapeHtml(value || '') + '">';
    };
    if (channel === 'webhook') {
      return {
        connect: msgField('Your app' + String.fromCharCode(8217) + 's address', input('url', 'https://your-app.example.com/hooks/loopengine', f.url, 'url'), 'Each approval and question is POSTed here, signed. To start an agent run from another app instead, add a webhook under Setup ' + String.fromCharCode(8594) + ' How this agent runs.') +
          secretField(n, 'webhook', 'Signing secret', 'Your app checks it to know a request is real.'),
        options: '',
        advanced: '<p>Your app checks the <code>X-Actauth-Signature</code> header (HMAC-SHA256 of the body with the signing secret). Each payload carries a <code>decideUrl</code> it can forward to a person, or it can decide itself by sending <code>{"decision":"approve"}</code> or <code>{"decision":"deny"}</code> to <code>resolveUrl</code>.</p>'
      };
    }
    if (channel === 'telegram') {
      var hooked = n.telegram && n.telegram.webhookSet;
      var tokenSet = n.secretsSet && n.secretsSet.telegram;
      return {
        connect: msgSteps(!tokenSet, 'First time? Create the bot', [
            'Message <a href="https://t.me/BotFather" target="_blank" rel="noopener">@BotFather</a>, send /newbot and copy the token it gives you.',
            'Add the bot to the group or channel for requests, or start a chat with it.',
            'Send a message there, open api.telegram.org/bot&lt;token&gt;/getUpdates and copy <code>chat.id</code>.'
          ]) +
          secretField(n, 'telegram', 'Bot token', 'From @BotFather.') +
          msgField('Chat ID', input('chatId', '-1001234567890 or @channelname', f.chatId), 'In a group, the bot only sees @mentions once its privacy mode is off: in @BotFather send /setprivacy, choose the bot, Disable, then remove the bot from the group and add it back (or make it an admin). Replies to its own messages always reach it.') +
          '<div class="msg-field"><span class="msg-field-k">Buttons and replies' + (hooked ? '<span class="le-pill good">On</span>' : '') + '</span>' +
            '<span class="msg-field-hint">' + (hooked ? 'Requests have Approve and Deny buttons, and replies reach the agent.' : 'Connect the bot (after saving its token) to add Approve and Deny buttons.') + '</span>' +
            '<span class="msg-inline msg-inline-start"><button type="button" id="telegramWebhookSet"' + (tokenSet ? '' : ' disabled') + '>' + (hooked ? 'Connect again' : 'Connect the bot') + '</button>' +
            (hooked ? '<button type="button" id="telegramWebhookCheck">Check</button>' : '') + '</span>' +
            '<span class="msg-field-hint" id="telegramWebhookResult"></span></div>',
        options: renderConversationsField(n, f, 'telegram') + renderJobsField(n, f, 'telegram'),
        advanced: ''
      };
    }
    if (channel === 'slack') {
      var tokenSaved = n.secretsSet && n.secretsSet.slack;
      var signing = n.slack && n.slack.signingSecretSet;
      return {
        connect: msgSteps(!tokenSaved, 'First time? Create the Slack app', [
            'Open <a href="https://api.slack.com/apps?new_app=1" target="_blank" rel="noopener">Slack apps</a>, choose Create New App, then From a manifest.',
            'Paste the manifest (Copy manifest below), create the app and Install to Workspace.',
            'Copy the Bot User OAuth Token (xoxb-) into Bot token below.'
          ], '<textarea id="slackManifest" readonly rows="6" hidden></textarea><button type="button" id="slackManifestCopy">Copy manifest</button>') +
          secretField(n, 'slack', 'Bot token', 'From OAuth &amp; Permissions.') +
          '<div class="msg-field"><span class="msg-field-k">Channel</span>' +
            '<span class="msg-inline"><select id="slackChannelSelect"><option value="">' + (f.channelId ? 'Saved: ' + escapeHtml(f.channelId) : 'Load channels to pick one') + '</option></select>' +
            '<button type="button" id="slackLoadChannels">Load channels</button></span>' +
            '<span class="msg-inline msg-or"><span class="msg-field-hint">or its ID</span>' + input('channelId', 'C0123ABC456', f.channelId) + '</span>' +
            '<span class="msg-field-hint">For a private channel, /invite the bot there first.</span></div>' +
          msgField('Signing secret' + secretPill(signing),
            '<input type="password" name="signingSecret" autocomplete="off" placeholder="' + escapeHtml(secretPlaceholder(signing, 'From Basic Information')) + '">',
            'Turns on buttons and replies in Slack. Without it, messages carry a link to decide.'),
        options: renderConversationsField(n, f, 'slack') + renderJobsField(n, f, 'slack'),
        advanced: '<p>Buttons send their clicks to <code id="slackInteractivityUrl"></code> (the manifest already points there).</p><p id="slackEventsNote"></p>'
      };
    }
    if (channel === 'lark') {
      return {
        connect: msgField('App ID', input('appId', 'cli_' + String.fromCharCode(8230), f.appId), '') +
          msgField('Chat ID', input('chatId', 'oc_' + String.fromCharCode(8230), f.chatId), '') +
          secretField(n, 'lark', 'App secret', 'From the Lark developer console.'),
        options: '',
        advanced: ''
      };
    }
    return {
      connect: msgField('Send to', input('emailTo', 'ops@example.com, lead@example.com', f.to), 'Separate several addresses with commas.') +
        msgField('Sent from', input('emailFrom', 'LoopEngine &lt;approvals@example.com&gt;', f.from), 'Your email provider must allow this address.') +
        msgField('Email provider', '<select name="emailProvider">' +
          [['resend', 'Resend'], ['sendgrid', 'SendGrid'], ['postmark', 'Postmark']].map(function (p) { return '<option value="' + p[0] + '"' + (f.provider === p[0] ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') +
          '</select>', '') +
        secretField(n, 'email', 'API key', ''),
      options: '',
      advanced: ''
    };
  }

  // A messaging app's dialog says whether it's the primary one, or offers
  // to make it primary on Save (ticked already when none is). The webhook
  // has neither: it always sends.
  function renderPrimaryField(n, channel, saved, isPrimary) {
    if (channel === 'webhook') return '<p class="msg-field-hint" style="margin:0">Your app always gets them once saved, alongside the primary messaging app.</p>';
    if (isPrimary) return '<p class="msg-field-hint" style="margin:0"><span class="le-pill accent">Primary</span> Requests are sent here. To switch, make another app primary.</p>';
    return msgCheck(' name="makePrimary"' + (n.primary ? '' : ' checked'), 'Make this the primary app',
      n.primary ? 'Only the primary app sends; now that&#39;s ' + escapeHtml(CHANNEL_TITLES[n.primary] || n.primary) + '.' : 'No app is primary yet, so this one will be.');
  }

  // Which bot each saved app connects as (@username on Telegram, the bot
  // and its workspace on Slack), next to the app's name once the apps
  // answer, so a slow one doesn't hold up the tab.
  function showMessagingIdentities(name, content) {
    fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/notifier/identities').then(function (r) {
      if (currentName !== name || !r.ok) return;
      var label = {
        telegram: r.body.telegram && '@' + r.body.telegram.username,
        slack: r.body.slack && r.body.slack.bot + (r.body.slack.team ? ' in ' + r.body.slack.team : ''),
      };
      Object.keys(label).forEach(function (channel) {
        var title = label[channel] && content.querySelector('.msg-card[data-channel="' + channel + '"] .msg-conn-title');
        if (!title || title.querySelector('.msg-conn-bot')) return;
        title.insertAdjacentHTML('beforeend', '<span class="msg-conn-bot">' + escapeHtml(label[channel]) + '</span>');
      });
    }).catch(function () { /* the tab works without the names */ });
  }

  // One app: its card in the grid (part 'card'), or its settings dialog.
  function renderConnectionSection(n, channel, part) {
    var saved = connectionFor(n, channel);
    var f = saved || { channel: channel, events: ['approval', 'question'] };
    var isPrimary = n.primary === channel;
    var isWebhook = channel === 'webhook';
    var secretSet = n.secretsSet && n.secretsSet[channel];
    var pills = isPrimary ? '<span class="sched-chip strong">Primary</span>' : isWebhook && saved ? '<span class="sched-chip strong">Always on</span>' : '';
    pills += saved ? (secretSet ? '<span class="sched-chip good">Connected</span>' : '<span class="sched-chip warn">Secret not set</span>') : '<span class="sched-chip">Not set up</span>';
    var events = f.events || [];
    function eventBox(e) {
      return '<label><input type="checkbox" name="events" value="' + e[0] + '"' + (events.indexOf(e[0]) !== -1 ? ' checked' : '') + '> ' + e[1] + '</label>';
    }
    var locked = n.canSave === false;
    // Every dialog starts closed; loadApprovalsSection reopens the one
    // that was open before a save redrew the tab.
    var inUse = isPrimary || (isWebhook && saved);
    if (part === 'card') {
      // One that's set up stands out from the ones that aren't.
      return '<div class="msg-card' + (saved ? ' is-set' : '') + (inUse ? ' is-primary' : '') + '" data-channel="' + channel + '">' +
        '<div class="sched-card-head"><span class="sched-icon">' + (CHANNEL_ICONS[channel] || '') + '</span>' +
          '<span class="sched-card-text"><span class="sched-card-title msg-conn-title">' + escapeHtml(CHANNEL_TITLES[channel] || channel) + '</span>' +
          '<span class="sched-card-desc">' + escapeHtml(CHANNEL_BLURBS[channel] || '') + '</span></span></div>' +
        '<div class="msg-card-foot"><span class="sched-chips">' + pills + '</span>' +
          '<button type="button" class="msg-open" data-channel="' + channel + '">' + (saved ? 'Settings' : 'Set up') + '</button></div>' +
      '</div>';
    }
    var fields = renderChannelFields(n, channel, f);
    var title = escapeHtml(CHANNEL_TITLES[channel] || channel);
    var moreEvents = events.indexOf('run_finish') !== -1 || events.indexOf('run_start') !== -1;
    var approvers = channel === 'slack' || channel === 'telegram' ? renderApproversHtml(n, channel) : '';
    return '<dialog class="msg-dialog" data-channel="' + channel + '" aria-label="' + title + '">' +
      '<div class="sched-dlg-head"><h2>' + (CHANNEL_ICONS[channel] || '') + title + '</h2>' +
        '<button type="button" class="msg-close">' + (saved ? 'Close' : 'Cancel') + '</button>' +
        '<button type="submit" class="primary" form="msgForm-' + channel + '"' + (locked ? ' disabled' : '') + '>Save</button></div>' +
      '<div class="msg-dlg-body">' +
      '<form class="notifier-form msg-form" id="msgForm-' + channel + '" data-channel="' + channel + '">' +
        '<div class="msg-col">' +
          '<div class="msg-sec"><span class="msg-sec-k">Connect</span>' + fields.connect + '</div>' +
        '</div>' +
        '<div class="msg-col">' +
          '<div class="msg-sec"><span class="msg-sec-k">Send</span>' +
            '<div class="msg-events">' + NOTIFIER_EVENTS.slice(0, moreEvents ? 4 : 2).map(eventBox).join('') + '</div>' +
            (moreEvents ? '' : '<details class="msg-more"><summary>More events</summary><div class="msg-events">' + NOTIFIER_EVENTS.slice(2).map(eventBox).join('') + '</div>' +
              '<span class="msg-field-hint">Run finished tells your app the agent&#39;s final reply.</span></details>') +
            renderPrimaryField(n, channel, saved, isPrimary) + '</div>' +
          (fields.options ? '<div class="msg-sec">' + fields.options + '</div>' : '') +
          '<details class="msg-sec msg-adv"><summary>Advanced</summary>' +
            msgField('Link address', '<input type="url" name="publicUrl" class="notifier-public-url" value="' + escapeHtml(n.publicUrl || f.publicUrl || location.origin) + '"' + (n.publicUrl ? ' disabled title="Set by LOOPENGINE_PUBLIC_URL"' : '') + '>',
              'Messages link here so people can decide without logging in; use an address they can reach.') +
            '<div class="msg-fine">' + fields.advanced + '<p>The secret is stored in this agent&#39;s env as <code>' + escapeHtml(n.secretVars[channel]) + '</code>.</p></div>' +
          '</details>' +
        '</div>' +
        '<div class="msg-dlg-foot"><span class="notifier-result"></span>' +
          (saved ? '<span class="msg-inline msg-inline-start"><button type="button" class="notifier-test">Send test</button>' +
            '<button type="button" class="delete-btn notifier-remove"' + (locked ? ' disabled' : '') + '>Remove</button></span>' : '') + '</div>' +
      '</form>' +
      approvers +
      '</div></dialog>';
  }

  function renderConnectionsHtml(n) {
    var channels = n.channels || ['slack', 'telegram', 'lark', 'email', 'webhook'];
    return (n.canSave === false ? leShell.adminNote('Saving needs <code>LOOPENGINE_ADMIN_AUTH</code> set on the server, because this stores a secret. Add <code>LOOPENGINE_ADMIN_AUTH=user:pass</code> to <code>.env</code> and restart.') : '') +
      '<div class="le-grid le-tile-grid msg-cards">' + channels.map(function (c) { return renderConnectionSection(n, c, 'card'); }).join('') + (channels.length % 2 ? '<div class="msg-card" aria-hidden="true"></div>' : '') + '</div>' +
      channels.map(function (c) { return renderConnectionSection(n, c, 'dialog'); }).join('');
  }

  function renderDeliveries(list) {
    if (!list.length) return '<p class="hint">No deliveries since the server started.</p>';
    return '<div class="le-table-wrap"><table><thead><tr><th>When</th><th>What</th><th>Attempt</th><th>Result</th></tr></thead><tbody>' +
      list.slice(0, 15).map(function (d) {
        return '<tr><td>' + escapeHtml(new Date(d.at).toLocaleTimeString()) + '</td><td>' + escapeHtml(d.kind) + '</td><td>' + d.attempt + '</td>' +
          '<td>' + (d.ok ? '<span class="le-pill good">' + (d.status || 'ok') + '</span>' : '<span class="le-pill bad">' + escapeHtml(d.error || 'failed') + '</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  // Tools that can stop for approval: a rule that asks, or "ask" as the
  // decision when no rule matches.
  function askingTools() {
    var perms = currentCfg && currentCfg.permissions;
    if (!perms) return [];
    var tools = [];
    perms.rules.forEach(function (r) { if (r.decision === 'ask' && tools.indexOf(r.tool) === -1) tools.push(r.tool); });
    if (perms.defaultDecision === 'ask') tools.push('any tool without a rule');
    return tools;
  }

  // The top of the tab: a nudge when approvals over HTTP would reach
  // nobody, and whatever is waiting right now.
  function renderPendingHtml(pending, n) {
    var html = '';
    var tools = askingTools();
    if (tools.length && n && n.source === 'none') {
      html += '<div class="approvals-nudge"><strong>Approval requests aren&#39;t sent anywhere yet.</strong> ' +
        escapeHtml(tools.slice(0, 3).join(', ')) + (tools.length > 3 ? ' and more' : '') + ' can stop for approval, but when an app calls this agent over HTTP nobody is notified. ' +
        'Choose where they go below.</div>';
    }
    if (pending.length) html += '<section><h3>Waiting for a decision (' + pending.length + ')</h3>' + renderPendingTable(pending) + '</section>';
    return html;
  }

  // Slack and Telegram: the people who can decide by replying to a
  // request, whose button clicks count once any are listed, and who can
  // give the agent jobs. Shown once that app's connection is saved.
  function renderApproversHtml(n, app) {
    var conn = connectionFor(n, app);
    if (n.source === 'code' || !conn) return '';
    var title = CHANNEL_TITLES[app];
    var approvers = conn.approvers || [];
    var rows = approvers.map(function (a) {
      return '<tr><td>' + escapeHtml(a.name || a.user) + '</td><td><code>' + escapeHtml(a.user) + '</code></td>' +
        '<td><button type="button" class="delete-btn approver-remove" data-user="' + escapeHtml(a.user) + '"' + (n.canSave === false ? ' disabled' : '') + '>Remove</button></td></tr>';
    }).join('');
    var where = app === 'telegram' ? 'by replying to it' : 'by replying in its thread';
    return '<details class="approvers-section msg-approvers" data-app="' + app + '"><summary><span class="msg-sec-k">Approvers' + (approvers.length ? ' (' + approvers.length + ')' : '') + '</span>' +
        '<span class="msg-field-hint">People who can decide a request ' + where + ', like &ldquo;yes, go ahead&rdquo; or &ldquo;make it $40&rdquo;. Once anyone is listed, only they can use the buttons and start runs.</span></summary>' +
      (n.primary !== app ? '<p class="msg-field-hint">' + title + ' isn&#39;t primary, so requests aren&#39;t sent there until it is.</p>' : '') +
      (approvers.length
        ? '<div class="le-table-wrap"><table><thead><tr><th>Name</th><th>' + title + ' ID</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<p class="msg-field-hint">No approvers yet: anyone can use the buttons, and deciding by reply is off.</p>') +
      (n.canSave === false
        ? leShell.adminNote('Changing approvers needs <code>LOOPENGINE_ADMIN_AUTH</code> set on the server.')
        : '<p style="margin:10px 0 0"><button type="button" class="approvers-load">' + (app === 'telegram' ? 'Add people who messaged the bot' : 'Add people from the channel') + '</button></p>' +
          (app === 'telegram' ? '<p class="msg-field-hint" style="margin:8px 0 6px">People show up once they&#39;ve written to the bot. Or add someone by their user id:</p>' +
            '<span class="msg-inline"><input class="approver-manual-id" placeholder="User id, like 123456789"><input class="approver-manual-name" placeholder="Name"><button type="button" class="approver-manual-add">Add</button></span>' : '') +
          '<div class="approvers-picker"></div>') +
      '<div class="msg-field-hint approvers-result"></div></details>';
  }

  function wireApproversHandlers(name, n) {
    var sections = detail.querySelectorAll('.approvers-section');
    for (var s = 0; s < sections.length; s++) wireApproversSection(name, n, sections[s]);
  }

  function wireApproversSection(name, n, section) {
    var app = section.dataset.app;
    var result = section.querySelector('.approvers-result');
    var conn = connectionFor(n, app);
    var current = (conn && conn.approvers) || [];
    function save(list, message) {
      result.textContent = 'Saving' + String.fromCharCode(8230);
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/notifier/approvers', {
        method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app: app, approvers: list }),
      }).then(function (r) {
        if (!r.ok) { result.textContent = r.body.error || 'Could not save'; return; }
        loadApprovalsSection(name, message);
      });
    }
    var removes = section.querySelectorAll('.approver-remove');
    for (var i = 0; i < removes.length; i++) {
      removes[i].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        if (btn.dataset.confirming !== '1') { btn.dataset.confirming = '1'; btn.textContent = 'Click again to remove'; return; }
        save(current.filter(function (a) { return a.user !== btn.dataset.user; }), CHANNEL_TITLES[app] + ' approver removed.');
      });
    }
    var manualAdd = section.querySelector('.approver-manual-add');
    if (manualAdd) {
      manualAdd.addEventListener('click', function () {
        var id = section.querySelector('.approver-manual-id').value.trim();
        var who = section.querySelector('.approver-manual-name').value.trim();
        if (!/^[0-9]{1,20}$/.test(id)) { result.textContent = 'A Telegram user id is a number, like 123456789.'; return; }
        if (current.some(function (a) { return a.user === id; })) { result.textContent = 'They are already an approver.'; return; }
        save(current.concat([who ? { user: id, name: who } : { user: id }]), 'Added 1 ' + CHANNEL_TITLES[app] + ' approver.');
      });
    }
    var load = section.querySelector('.approvers-load');
    if (!load) return;
    load.addEventListener('click', function () {
      load.disabled = true;
      result.textContent = 'Loading people' + String.fromCharCode(8230);
      var path = app === 'telegram' ? '/notifier/telegram-people' : '/notifier/slack-members';
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + path).then(function (r) {
        load.disabled = false;
        if (!r.ok) { result.textContent = r.body.error || 'Could not load people'; return; }
        var taken = current.map(function (a) { return a.user; });
        var people = (r.body.members || r.body.people || []).filter(function (m) { return taken.indexOf(m.id) === -1; });
        result.textContent = '';
        var picker = section.querySelector('.approvers-picker');
        if (!people.length) {
          picker.innerHTML = '<p class="hint">' + (app === 'telegram' ? (taken.length ? 'Everyone who has written to the bot is already an approver.' : 'Nobody has written to the bot yet. Send it a message, then try again.') : 'Everyone in the channel is already an approver.') + '</p>';
          return;
        }
        picker.innerHTML = '<div class="tool-picker" style="max-width:560px;margin-top:8px">' + people.map(function (m) {
          var label = m.name + (m.username && m.name !== '@' + m.username ? ' (@' + m.username + ')' : '');
          return '<label class="tool-picker-item" style="justify-content:flex-start"><input type="checkbox" value="' + escapeHtml(m.id) + '" data-name="' + escapeHtml(m.name) + '"> ' + escapeHtml(label) + ' <span class="hint">' + escapeHtml(m.id) + '</span></label>';
        }).join('') + '</div><p style="margin:8px 0 0"><button type="button" class="primary approvers-add">Add selected</button></p>';
        picker.querySelector('.approvers-add').addEventListener('click', function () {
          var picked = picker.querySelectorAll('input:checked');
          if (!picked.length) { result.textContent = 'Pick at least one person.'; return; }
          var list = current.slice();
          for (var k = 0; k < picked.length; k++) list.push({ user: picked[k].value, name: picked[k].dataset.name });
          save(list, picked.length === 1 ? 'Added 1 ' + CHANNEL_TITLES[app] + ' approver.' : 'Added ' + picked.length + ' ' + CHANNEL_TITLES[app] + ' approvers.');
        });
      });
    });
  }

  function renderApprovalsHtml(n) {
    return '<p class="muted" style="margin:0 0 20px">Connect a messaging app, so this agent can reach people when nobody is in Chat. When an app calls it over HTTP or a scheduled task runs, and a tool call needs approval or the agent asks a question, the request is sent here. In Chat it shows up in the conversation instead.</p>' +
      '<section id="approvalsSetup"><h3>Connections</h3>' +
      '<p class="muted" style="margin:0 0 20px">' + renderNotifierStatus(n) + '</p>' +
        (n.error ? '<p class="error">' + escapeHtml(n.error) + '</p>' : '') +
        (n.source === 'code' ? '' : renderConnectionsHtml(n)) + '</section>' +

      '<section><h3>Recent deliveries</h3>' + renderDeliveries(n.deliveries || []) + '</section>';
  }

  function wirePendingHandlers(name) {
    var content = detail.querySelector('#pendingContent');
    if (!content) return;
    var copyBtns = content.querySelectorAll('.pending-copy');
    for (var c = 0; c < copyBtns.length; c++) {
      copyBtns[c].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        var link = location.origin + btn.dataset.path;
        var done = function () { btn.textContent = 'Copied'; setTimeout(function () { btn.textContent = 'Copy link'; }, 1500); };
        if (navigator.clipboard) navigator.clipboard.writeText(link).then(done, function () { window.prompt('Copy this link', link); });
        else window.prompt('Copy this link', link);
      });
    }
    var decideBtns = content.querySelectorAll('.pending-decide');
    for (var i = 0; i < decideBtns.length; i++) {
      decideBtns[i].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        btn.disabled = true;
        fetchJsonRetryOnce('/pending-approvals/' + encodeURIComponent(btn.dataset.id) + '/resolve', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision: btn.dataset.decision }),
        }).then(function () { loadApprovalsSection(name); });
      });
    }
    var answerForms = content.querySelectorAll('.pending-answer');
    for (var j = 0; j < answerForms.length; j++) {
      answerForms[j].addEventListener('submit', function (ev) {
        ev.preventDefault();
        var form = ev.currentTarget;
        fetchJsonRetryOnce('/pending-questions/' + encodeURIComponent(form.dataset.id) + '/answer', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ answer: new FormData(form).get('answer') }),
        }).then(function () { loadApprovalsSection(name); });
      });
    }
  }

  function wireApprovalsHandlers(name) {
    var content = approvalsContentEl();
    if (!content) return;
    var forms = content.querySelectorAll('.notifier-form');
    for (var i = 0; i < forms.length; i++) wireConnectionForm(name, forms[i]);
  }

  // One app's section: Save (with its "make primary" box), Send test and Remove act on
  // that app's connection only.
  function wireConnectionForm(name, form) {
    var channel = form.dataset.channel;
    var result = form.querySelector('.notifier-result');
    var base = '/agents/' + encodeURIComponent(name) + '/notifier';
    var generate = form.querySelector('.notifier-generate');
    if (generate) {
      generate.addEventListener('click', function () {
        var bytes = new Uint8Array(24);
        crypto.getRandomValues(bytes);
        var input = form.querySelector('input[name="secret"]');
        input.type = 'text';
        input.value = Array.prototype.map.call(bytes, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
        result.textContent = 'Copy this secret into your app before saving; it is not shown again.';
      });
    }
    if (channel === 'slack') wireSlackFields(name, form, result);
    if (channel === 'telegram') wireTelegramFields(name, form);

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var data = new FormData(form);
      var body = { channel: channel, events: data.getAll('events'), publicUrl: data.get('publicUrl') };
      if (channel === 'webhook') body.url = data.get('url');
      if (channel === 'telegram') body.chatId = data.get('chatId');
      if (channel === 'slack') body.channelId = data.get('channelId');
      if (channel === 'lark') { body.appId = data.get('appId'); body.chatId = data.get('chatId'); }
      if (channel === 'email') { body.to = data.get('emailTo'); body.from = data.get('emailFrom'); body.provider = data.get('emailProvider'); }
      if (data.get('secret')) body.secret = data.get('secret');
      if (channel === 'slack' && data.get('signingSecret')) body.signingSecret = data.get('signingSecret');
      if (channel === 'slack' || channel === 'telegram') {
        var conversationsBox = form.querySelector('#' + channel + 'Conversations');
        var jobsBox = form.querySelector('#' + channel + 'Jobs');
        var savedConn = lastNotifier && connectionFor(lastNotifier, channel);
        // A locked switch (free plan) keeps whatever was saved before.
        if (conversationsBox && !conversationsBox.disabled) body.conversations = conversationsBox.checked;
        else if (savedConn && savedConn.conversations !== undefined) body.conversations = savedConn.conversations;
        if (jobsBox && !jobsBox.disabled) body.jobs = jobsBox.checked;
        else if (savedConn && savedConn.jobs !== undefined) body.jobs = savedConn.jobs;
      }
      // Ticked "Make this the primary messaging app" (or none is primary yet,
      // which the server treats the same) makes this one primary.
      var makePrimaryBox = form.querySelector('input[name="makePrimary"]');
      if (makePrimaryBox && makePrimaryBox.checked) body.primary = true;
      var first = Boolean(makePrimaryBox && makePrimaryBox.checked) || (channel !== 'webhook' && lastNotifier && !lastNotifier.primary);
      result.textContent = 'Saving' + String.fromCharCode(8230);
      fetchJsonRetryOnce(base, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) {
        if (!r.ok) { result.textContent = r.body.error || 'Could not save'; return; }
        loadApprovalsSection(name, first ? CHANNEL_TITLES[channel] + ' saved and made primary.' : CHANNEL_TITLES[channel] + ' saved.');
      });
    });

    var testBtn = form.querySelector('.notifier-test');
    if (testBtn) {
      testBtn.addEventListener('click', function () {
        result.textContent = 'Sending' + String.fromCharCode(8230);
        fetchJsonRetryOnce(base + '/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel: channel }) }).then(function (r) {
          var t = r.body;
          result.textContent = t.ok ? 'Test delivered (' + (t.status || 'ok') + ').' : 'Test failed: ' + (t.error || 'unknown error');
        });
      });
    }

    var removeBtn = form.querySelector('.notifier-remove');
    if (removeBtn) {
      removeBtn.addEventListener('click', function () {
        if (removeBtn.dataset.confirming !== '1') {
          removeBtn.dataset.confirming = '1';
          removeBtn.textContent = lastNotifier && lastNotifier.primary === channel ? 'Click again: no messaging app will be primary' : 'Click again to remove';
          return;
        }
        fetchJsonRetryOnce(base + '?channel=' + encodeURIComponent(channel), { method: 'DELETE' }).then(function () {
          loadApprovalsSection(name, CHANNEL_TITLES[channel] + ' removed.');
        });
      });
    }
  }

  // Telegram's section: Connect the bot points its updates at this
  // server; Check connection says where they go now.
  function wireTelegramFields(name, form) {
    var out = form.querySelector('#telegramWebhookResult');
    var url = '/agents/' + encodeURIComponent(name) + '/notifier/telegram-webhook';
    var setBtn = form.querySelector('#telegramWebhookSet');
    if (setBtn) {
      setBtn.addEventListener('click', function () {
        setBtn.disabled = true;
        out.textContent = 'Connecting' + String.fromCharCode(8230);
        fetchJsonRetryOnce(url, { method: 'POST' }).then(function (r) {
          setBtn.disabled = false;
          if (!r.ok) { out.textContent = r.body.error || 'Could not connect the bot'; return; }
          loadApprovalsSection(name, 'Telegram connected' + (r.body.botUsername ? ': people can now reply to @' + r.body.botUsername + String.fromCharCode(8217) + 's requests.' : '.'));
        });
      });
    }
    var checkBtn = form.querySelector('#telegramWebhookCheck');
    if (checkBtn) {
      checkBtn.addEventListener('click', function () {
        out.textContent = 'Checking' + String.fromCharCode(8230);
        fetchJsonRetryOnce(url).then(function (r) {
          if (!r.ok) { out.textContent = r.body.error || 'Could not check'; return; }
          var b = r.body;
          // Telegram keeps its last error until a newer one, so it says when.
          var when = '';
          if (b.lastErrorAt) {
            var mins = Math.max(0, Math.round((Date.now() - Date.parse(b.lastErrorAt)) / 60000));
            when = mins < 2 ? 'just now' : mins < 120 ? mins + ' minutes ago' : mins < 2880 ? Math.round(mins / 60) + ' hours ago' : Math.round(mins / 1440) + ' days ago';
            when = ' (' + when + ', ' + new Date(b.lastErrorAt).toLocaleString() + ')';
          }
          out.textContent = (b.pointsHere ? 'Connected' + (b.botUsername ? ' (@' + b.botUsername + ')' : '') + '.' : b.url ? 'The bot sends its updates somewhere else: ' + b.url + '. Connect again to point it here.' : 'The bot isn' + String.fromCharCode(8217) + 't sending its updates anywhere. Connect again.') +
            (b.pending ? ' ' + b.pending + ' update' + (b.pending === 1 ? '' : 's') + ' waiting to be delivered.' : '') +
            (b.lastError ? ' Telegram' + String.fromCharCode(8217) + 's last delivery error' + when + ': ' + b.lastError + (b.pointsHere && !b.pending ? ' Nothing is waiting, so it' + String.fromCharCode(8217) + 's likely from before and since fixed.' : '') : '');
        });
      });
    }
  }

  // Slack's section: the manifest follows the link address; Load channels
  // fills the picker.
  function wireSlackFields(name, form, result) {
    var n0 = lastNotifier;
    var manifestEl = form.querySelector('#slackManifest');
    var linkInput = form.querySelector('.notifier-public-url');
    function refreshSlackManifest() {
      if (!manifestEl || !n0 || !n0.slack) return;
      var url = (linkInput.value || location.origin).replace(/[/]+$/, '') + n0.slack.interactivityPath;
      // Slack checks an events URL when the app is created, which a
      // local address can't answer, so thread replies are left out there.
      var manifest = JSON.parse(JSON.stringify(n0.slack.manifestTemplate));
      var host = url.split('//')[1] || '';
      var local = host.indexOf('localhost') === 0 || host.indexOf('127.0.0.1') === 0 || host.indexOf('.localhost') !== -1;
      if (local && manifest.settings) delete manifest.settings.event_subscriptions;
      manifestEl.value = JSON.stringify(manifest, null, 2).split('__INTERACTIVITY_URL__').join(url);
      var eventsNote = form.querySelector('#slackEventsNote');
      if (eventsNote) eventsNote.textContent = local ? 'Replies in a request thread need a public link address; the agent answers them once the manifest has one.' : 'Replies in a request thread go to ' + url + '/events, and the agent answers questions about the request there.';
      var urlEl = form.querySelector('#slackInteractivityUrl');
      if (urlEl) urlEl.textContent = url;
    }
    if (linkInput) linkInput.addEventListener('input', refreshSlackManifest);
    refreshSlackManifest();
    var copyManifest = form.querySelector('#slackManifestCopy');
    if (copyManifest) {
      copyManifest.addEventListener('click', function () {
        manifestEl.select();
        var done = function () { copyManifest.textContent = 'Copied'; setTimeout(function () { copyManifest.textContent = 'Copy manifest'; }, 1500); };
        if (navigator.clipboard) navigator.clipboard.writeText(manifestEl.value).then(done, done); else done();
      });
    }
    var loadChannels = form.querySelector('#slackLoadChannels');
    var channelSelect = form.querySelector('#slackChannelSelect');
    if (!loadChannels) return;
    loadChannels.addEventListener('click', function () {
      loadChannels.disabled = true;
      result.textContent = 'Loading channels' + String.fromCharCode(8230);
      var token = form.querySelector('input[name="secret"]').value;
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/notifier/slack-channels', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ botToken: token }),
      }).then(function (r) {
        loadChannels.disabled = false;
        if (!r.ok) { result.textContent = r.body.error || 'Could not load channels'; return; }
        var current = form.querySelector('input[name="channelId"]').value;
        channelSelect.innerHTML = '<option value="">Pick a channel</option>' + r.body.channels.map(function (c) {
          return '<option value="' + escapeHtml(c.id) + '"' + (c.id === current ? ' selected' : '') + '>' + (c.isPrivate ? '&#128274; ' : '#') + escapeHtml(c.name) + (c.isMember ? '' : ' (bot not in channel yet)') + '</option>';
        }).join('');
        result.textContent = r.body.channels.length + ' channels found.';
      });
    });
    channelSelect.addEventListener('change', function () {
      if (channelSelect.value) form.querySelector('input[name="channelId"]').value = channelSelect.value;
    });
  }

  // Set up / Settings on an app's card opens its dialog.
  function wireMessagingDialogs(content) {
    content.querySelectorAll('.msg-open').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var dlg = content.querySelector('dialog.msg-dialog[data-channel="' + btn.dataset.channel + '"]');
        if (dlg) dlg.showModal();
      });
    });
    content.querySelectorAll('dialog.msg-dialog').forEach(function (dlg) {
      dlg.querySelector('.msg-close').addEventListener('click', function () { dlg.close(); });
      dlg.addEventListener('click', function (ev) { if (ev.target === dlg) dlg.close(); });
    });
  }

  function loadApprovalsSection(name, message) {
    var content = approvalsContentEl();
    if (!content) return;
    Promise.all([
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/notifier'),
      fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/pending'),
    ]).then(function (results) {
      if (currentName !== name) return;
      if (!results[0].ok) throw new Error(results[0].body.error || 'request failed');
      lastNotifier = results[0].body;
      showMessagingCount(results[0].body);
      // Keep open the app's dialog that was open (a save redraws the tab).
      var wasOpen = Array.prototype.map.call(content.querySelectorAll('dialog.msg-dialog[open]'), function (d) { return d.dataset.channel; });
      content.innerHTML = renderApprovalsHtml(results[0].body);
      wireMessagingDialogs(content);
      wasOpen.forEach(function (channel) {
        var dlg = content.querySelector('dialog.msg-dialog[data-channel="' + channel + '"]');
        if (dlg) dlg.showModal();
      });
      wireApprovalsHandlers(name);
      wireApproversHandlers(name, results[0].body);
      showMessagingIdentities(name, content);
      var pendingEl = detail.querySelector('#pendingContent');
      var pending = (results[1].ok && results[1].body.pending) || [];
      if (pendingEl) {
        pendingEl.innerHTML = renderPendingHtml(pending, results[0].body);
        wirePendingHandlers(name);
      }
      showPendingCount(pending.length);
      if (message) {
        var approverApp = message.indexOf('Telegram') !== -1 ? 'telegram' : 'slack';
        // Otherwise the section that was open, which is the one just saved.
        var r = message.indexOf('pprover') !== -1
          ? content.querySelector('.approvers-section[data-app="' + approverApp + '"] .approvers-result')
          : content.querySelector('dialog.msg-dialog[open] .notifier-result') || content.querySelector('#notifierResult');
        if (r) r.textContent = message;
        var folded = r && r.closest('details.msg-approvers');
        if (folded) folded.open = true;
      }
    }).catch(function (err) {
      if (currentName !== name) return;
      content.innerHTML = '<p class="error">Could not load approvals: ' + escapeHtml(err.message) + '</p>';
    });
  }

  // ---- Schedules tab: messages this agent receives on a timer (core/
  // scheduler.ts behind GET/POST .../schedules and POST /schedules/:id/
  // run|pause|resume|cancel). Reloaded every time the tab opens, and
  // every few seconds while a run is in progress. ----

  var schedulesRefreshTimer = null;

  function schedulesContentEl() {
    return detail.querySelector('#schedulesContent');
  }

  function renderSchedulesTabPlaceholder() {
    return '<div id="schedulesContent"><p class="hint">Loading&hellip;</p></div>';
  }

  var SCHEDULE_PILLS = {
    scheduled: 'good', running: 'accent', awaiting_approval: 'ask', paused: 'neutral', done: 'neutral', cancelled: 'neutral'
  };
  var SCHEDULE_LABELS = {
    scheduled: 'scheduled', running: 'running', awaiting_approval: 'waiting for approval', paused: 'paused', done: 'done', cancelled: 'cancelled'
  };

  // The workspace's time zone, from GET /agents/:name/schedules (an
  // older project adapter doesn't send it: then the browser's own).
  var schedulesTimeZone = null;
  // The agent's workflows, from the same response: a new schedule can run
  // one of them instead of a message.
  var schedulesWorkflows = [];
  // The agent's schedules as last loaded, for Edit schedule.
  var schedulesTasks = [];

  function fmtScheduleTime(iso) {
    var d = new Date(iso);
    if (schedulesTimeZone) {
      try { return d.toLocaleString(undefined, { timeZone: schedulesTimeZone, timeZoneName: 'short' }); } catch (e) {}
    }
    return d.toLocaleString();
  }

  // How often, in words, as the Schedules page says it: Daily at 09:00,
  // Weekly on Friday at 10:30, Every 6 hours, Once, Nov 27, 09:00.
  function scheduleClock(ms) {
    try { return new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', timeZone: schedulesTimeZone || undefined }); }
    catch (e) { return new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); }
  }
  function describeSchedule(t) {
    var s = t.schedule || {};
    if (s.run_at) return 'Once, ' + fmtScheduleTime(s.run_at);
    var m = String(s.every || '').match(/^([0-9]+)([smhd])$/);
    if (!m) return String(s.every || '');
    var n = Number(m[1]);
    var at = t.next_run_at ? Date.parse(t.next_run_at) : (s.anchor ? Date.parse(s.anchor) : 0);
    var weekday = function (ms) { try { return new Date(ms).toLocaleDateString('en-US', { weekday: 'long', timeZone: schedulesTimeZone || undefined }); } catch (e) { return ''; } };
    if (m[2] === 'd' && n === 1 && at) return 'Daily at ' + scheduleClock(at);
    if (m[2] === 'd' && n === 7 && at) return 'Weekly on ' + weekday(at) + ' at ' + scheduleClock(at);
    if (m[2] === 'd') return 'Every ' + n + ' days' + (at ? ' at ' + scheduleClock(at) : '');
    var unit = { s: 'second', m: 'minute', h: 'hour' }[m[2]];
    return n === 1 ? 'Every ' + unit : 'Every ' + n + ' ' + unit + 's';
  }
  function scheduleUntil(iso) {
    var ms = Date.parse(iso) - Date.now();
    if (!(ms > 0)) return 'any moment';
    var min = Math.round(ms / 60000);
    if (min < 60) return 'in ' + min + 'm';
    var h = Math.floor(min / 60);
    if (h < 48) return 'in ' + h + 'h ' + (min % 60) + 'm';
    return 'in ' + Math.round(h / 24) + ' days';
  }
  // What a schedule runs, as its card's icon: a workflow or a message.
  var SCHED_ICON_WORKFLOW = '${WORKFLOW_GLYPH}';
  var SCHED_ICON_MESSAGE = '${MESSAGE_GLYPH}';
  var SCHED_ICON_DOTS = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="12" cy="19" r="1.7"/></svg>';

  // A schedule as a card, as on the Schedules page: what it runs, a switch
  // to pause or resume it, Run now and the rest in its menu; how often, its
  // state and next run as chips; then its last run and history.
  function renderScheduleRow(t) {
    var ended = t.status === 'cancelled' || t.status === 'done';
    var on = t.status !== 'paused';
    var title = t.task_name || (t.workflow && t.workflow.title) || String(t.message || '').split(String.fromCharCode(10))[0] || 'Untitled';
    var desc = t.workflow ? (t.workflow.description || t.workflow.start_message || '') : t.workflow_missing ? '' : (t.task_name ? t.message : '');
    var params = t.params ? Object.keys(t.params).map(function (k) { return escapeHtml(k) + ': ' + escapeHtml(t.params[k]); }).join(' ' + String.fromCharCode(183) + ' ') : '';
    var menu = [];
    if (!ended) menu.push('<button type="button" class="schedule-edit" data-id="' + escapeHtml(t.task_id) + '">Edit</button>');
    if (t.status !== 'running' && t.status !== 'awaiting_approval' && !ended) menu.push('<button type="button" class="schedule-action" data-id="' + escapeHtml(t.task_id) + '" data-action="run">Run now</button>');
    if (t.workflow) menu.push('<a href="/agents/config?agent=' + encodeURIComponent(currentName) + '">Open agent</a>');
    menu.push(ended
      ? '<button type="button" class="schedule-action delete-btn" data-id="' + escapeHtml(t.task_id) + '" data-action="delete">Delete</button>'
      : '<button type="button" class="schedule-action delete-btn" data-id="' + escapeHtml(t.task_id) + '" data-action="cancel">Remove</button>');
    var state = t.status === 'awaiting_approval' ? '<a href="#" class="sched-chip warn schedule-to-approvals">Waiting for approval</a>'
      : t.status === 'running' ? '<span class="sched-chip strong">Running now</span>'
      : t.status === 'done' ? '<span class="sched-chip">Done</span>'
      : t.status === 'cancelled' ? '<span class="sched-chip">Removed</span>'
      : t.last_status === 'error' ? '<span class="sched-chip bad">Last run failed</span>' : '';
    var next = ended ? '' : !on ? 'Paused' : t.next_run_at ? 'Next run ' + scheduleUntil(t.next_run_at) : '';
    return '<div class="sched-card' + (on && !ended ? '' : ' is-off') + '" id="schedule-' + escapeHtml(t.task_id) + '">' +
      '<div class="sched-card-head"><span class="sched-icon" title="' + (t.workflow_id ? 'Runs a workflow' : 'Sends the agent a message') + '">' + (t.workflow_id ? SCHED_ICON_WORKFLOW : SCHED_ICON_MESSAGE) + '</span>' +
        '<span class="sched-card-text">' + (ended ? '<span class="sched-card-title">' + escapeHtml(title) + '</span>' : '<button type="button" class="sched-card-title schedule-edit" data-id="' + escapeHtml(t.task_id) + '" title="Edit">' + escapeHtml(title) + '</button>') +
          (t.workflow_missing ? '<span class="le-pill bad" style="justify-self:start">Its workflow was removed</span>' : desc ? '<span class="sched-card-desc">' + escapeHtml(desc) + '</span>' : '') +
          (params ? '<span class="hint">' + params + '</span>' : '') + '</span>' +
        (ended ? '<span></span>' : '<button type="button" class="le-switch schedule-action" role="switch" aria-checked="' + on + '" aria-label="' + (on ? 'Pause ' : 'Resume ') + escapeHtml(title) + '" data-id="' + escapeHtml(t.task_id) + '" data-action="' + (on ? 'pause' : 'resume') + '"' + (t.status === 'running' || t.status === 'awaiting_approval' ? ' disabled' : '') + '></button>') +
        '<details class="sched-menu"><summary aria-label="More">' + SCHED_ICON_DOTS + '</summary><div class="sched-menu-list">' + menu.join('') + '</div></details></div>' +
      '<div class="sched-chips"><span class="sched-chip strong">' + escapeHtml(describeSchedule(t)) + '</span>' +
        (t.workflow ? '<a class="sched-chip" href="/agents/config?agent=' + encodeURIComponent(currentName) + '">' + escapeHtml(t.workflow.title) + '</a>' : '') +
        // A message's result to chat, switched here; a workflow's follows its Messaging tab.
        (!ended && !t.workflow_id ? '<label class="sched-chip"><input type="checkbox" class="schedule-notify-toggle" data-id="' + escapeHtml(t.task_id) + '"' + (t.notify ? ' checked' : '') + '> Result to chat</label>' : '') +
        state + (next ? '<span class="sched-next">' + escapeHtml(next) + '</span>' : '') + '</div>' +
    '</div>';
  }

  function renderSchedulesHtml(tasks) {
    var active = tasks.filter(function (t) { return t.status !== 'cancelled' && t.status !== 'done'; });
    var ended = tasks.filter(function (t) { return t.status === 'cancelled' || t.status === 'done'; });
    var grid = function (list) { return '<div class="le-grid le-tile-grid sched-cards">' + list.map(renderScheduleRow).join('') + (list.length % 2 ? '<div class="sched-card" aria-hidden="true"></div>' : '') + '</div>'; };
    var list = (active.length ? grid(active) : '<p class="hint">Nothing scheduled yet. Add one with + Add schedule.</p>') +
      (ended.length ? '<details class="sched-ended"><summary class="hint">Ended (' + ended.length + ')</summary>' + grid(ended) + '</details>' : '');
    return '<div class="sched-top"><p class="muted" style="margin:0">Workflows and messages this agent runs on a timer, like a cron job. A workflow schedule runs the workflow&#39;s instructions as they are at each run. Each run works like an app calling it over HTTP: an approval goes wherever the Messaging Apps & Tools tab sends it, and with nowhere set, a call that needs approval is denied. The agent can also schedule its own reminders when asked in Chat (&ldquo;remind me tomorrow at 9&rdquo;); they appear here too.</p><button type="button" class="le-btn-dark" id="scheduleAddBtn">+ Add schedule</button></div>' +
      '<section><h3>Scheduled (' + active.length + ' active)</h3>' + list + '</section>' +
      // + Add schedule opens this, like Create schedule on the Schedules page.
      '<dialog class="sched-dialog" id="scheduleDialog" aria-labelledby="scheduleDlgTitle">' +
        '<form id="scheduleForm">' +
          '<div class="sched-dlg-head"><h2 id="scheduleDlgTitle">Create schedule</h2><button type="button" id="scheduleCancel">Cancel</button><button type="submit" class="primary">Save</button></div>' +
          // The same settings as Create schedule on the Schedules page, and
          // here a message can run instead of a workflow.
          '<div class="sched-dlg-body"><div class="sched-dlg-col">' +
          '<div class="sched-field"><span class="sched-field-k">Runs</span>' +
            '<input type="hidden" name="runs" value="' + (schedulesWorkflows.length ? 'workflow' : 'message') + '">' +
            (schedulesWorkflows.length ? '<span class="le-seg" id="scheduleRuns"><button type="button" data-runs="workflow" aria-pressed="true">A workflow</button><button type="button" data-runs="message" aria-pressed="false">A message</button></span>' : '') +
            (schedulesWorkflows.length ? '<select name="workflow_id" aria-label="Workflow" id="scheduleWorkflowField">' + schedulesWorkflows.map(function (w) {
              return '<option value="' + escapeHtml(w.id) + '">' + escapeHtml(w.title) + '</option>';
            }).join('') + '</select>' : '') +
            '<div id="scheduleMessageField" class="sched-message"' + (schedulesWorkflows.length ? ' hidden' : '') + '><textarea name="message" placeholder="Summarize yesterday&#39;s support tickets and post the summary."></textarea><span class="hint">What the agent receives each time, as if someone typed it.</span></div>' +
          '</div>' +
          '<label class="sched-field"><span class="sched-field-k">Name <span class="hint">(optional)</span></span><input name="task_name" maxlength="80" placeholder="e.g. Monday sales summary"></label>' +
          '<div class="sched-field"><span class="sched-field-k">Schedule</span>' +
            '<span class="le-seg" id="scheduleKind"><button type="button" data-skind="repeat" aria-pressed="true">Recurring</button><button type="button" data-skind="once" aria-pressed="false">One time</button></span>' +
            '<span class="le-seg" id="scheduleFreq"><button type="button" data-sfreq="interval" aria-pressed="false">Interval</button><button type="button" data-sfreq="daily" aria-pressed="true">Daily</button><button type="button" data-sfreq="weekly" aria-pressed="false">Weekly</button></span>' +
            '<div class="sched-row" data-swhen="interval" hidden><input type="number" name="everyN" min="1" step="1" value="1" aria-label="Every"><select name="everyUnit" aria-label="Unit"><option value="m">minutes</option><option value="h" selected>hours</option><option value="d">days</option></select></div>' +
            '<div class="sched-row" data-swhen="daily"><input type="time" name="dailyAt" value="09:00" aria-label="At"></div>' +
            '<div class="sched-row" data-swhen="weekly" hidden><select name="weekday" aria-label="On">' + ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(function (d) { return '<option value="' + d + '">' + d.charAt(0).toUpperCase() + d.slice(1) + '</option>'; }).join('') + '</select><input type="time" name="weeklyAt" value="09:00" aria-label="At"></div>' +
            '<div class="sched-row" data-swhen="once" hidden><input type="date" name="onceDate" aria-label="Date"><input type="time" name="onceAt" value="09:00" aria-label="At"></div>' +
            (schedulesTimeZone ? '<p class="hint" style="margin:0">Times are in ' + escapeHtml(schedulesTimeZone.replace(/_/g, ' ')) + ', the workspace' + String.fromCharCode(8217) + 's time zone (<a href="/config?section=settings">change</a>).</p>' : '') +
          '</div>' +
          '</div><div class="sched-dlg-col">' +
          (schedulesWorkflows.length ? '<div class="sched-field" id="scheduleInputsField"><span class="sched-field-k">Inputs for every run</span><div class="workflow-params" id="scheduleParams"></div><p class="hint" style="margin:0">Each run follows the workflow&#39;s instructions as they are then, so changing the workflow changes what runs.</p></div>' : '') +
          '<div class="sched-field" id="scheduleNotifyField"' + (schedulesWorkflows.length ? ' hidden' : '') + '><div class="sched-switch-row"><span class="sched-field-k">Send each result to chat</span><input type="checkbox" name="notify" aria-label="Send each result to chat"></div><p class="hint" style="margin:0">After every run, its result goes to the agent&#39;s messaging app (Slack, Telegram, Lark or email), if it has one. A workflow&#39;s results go where its Channels tab says.</p></div>' +
          '<div class="sched-field" id="scheduleStartsField"><span class="sched-field-k">When it starts</span><p class="hint" style="margin:0">Right away: the first run is at the next time you chose. Pause or remove it from the list.</p></div>' +
          '</div></div>' +
          '<div class="sched-dlg-foot"><span id="scheduleResult"></span></div>' +
        '</form></dialog>';
  }

  // The New schedule form's parameter fields ("param:<name>"), filled ones only.
  function scheduleParams(data) {
    var params = {};
    data.forEach(function (value, key) {
      if (key.indexOf('param:') === 0 && String(value).trim()) params[key.slice(6)] = String(value).trim();
    });
    return params;
  }

  // A date field's value ("2026-11-02T09:00") goes as it is, for the
  // server to read in the workspace's time zone; with no workspace time
  // zone known, it's the browser's.
  function scheduleFormTime(value) {
    return schedulesTimeZone ? value : new Date(value).toISOString();
  }

  function wireSchedulesHandlers(name) {
    var content = schedulesContentEl();
    if (!content) return;
    var actionBtns = content.querySelectorAll('.schedule-action');
    for (var i = 0; i < actionBtns.length; i++) {
      actionBtns[i].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        var action = btn.dataset.action;
        if ((action === 'cancel' || action === 'delete') && btn.dataset.confirming !== '1') {
          btn.dataset.confirming = '1';
          btn.textContent = action === 'cancel' ? 'Click again to remove' : 'Click again to delete';
          return;
        }
        btn.disabled = true;
        var request = action === 'delete'
          ? fetchJsonRetryOnce('/schedules/' + encodeURIComponent(btn.dataset.id), { method: 'DELETE' })
          : fetchJsonRetryOnce('/schedules/' + encodeURIComponent(btn.dataset.id) + '/' + action, { method: 'POST' });
        request.then(function () { setTimeout(function () { loadSchedulesTab(name); }, action === 'run' ? 800 : 0); });
      });
    }
    var notifyToggles = content.querySelectorAll('.schedule-notify-toggle');
    for (var n = 0; n < notifyToggles.length; n++) {
      notifyToggles[n].addEventListener('change', function (ev) {
        var box = ev.currentTarget;
        box.disabled = true;
        fetchJsonRetryOnce('/schedules/' + encodeURIComponent(box.dataset.id) + '/result-to-chat', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ result_to_chat: box.checked }),
        }).then(function (r) {
          box.disabled = false;
          if (!r.ok) { box.checked = !box.checked; alert('Could not change it: ' + (r.body.error || 'unknown error')); }
        });
      });
    }
    var toApprovals = content.querySelectorAll('.schedule-to-approvals');
    for (var j = 0; j < toApprovals.length; j++) {
      toApprovals[j].addEventListener('click', function (ev) { ev.preventDefault(); switchTab('messaging'); });
    }
    var form = content.querySelector('#scheduleForm');
    var result = content.querySelector('#scheduleResult');
    var messageField = content.querySelector('#scheduleMessageField');
    var paramsBox = content.querySelector('#scheduleParams');
    var workflowSelect = form.querySelector('select[name="workflow_id"]');
    // One field per parameter of the chosen workflow.
    function renderScheduleParams() {
      if (!paramsBox || !workflowSelect) return;
      var w = schedulesWorkflows.filter(function (x) { return x.id === workflowSelect.value; })[0];
      var parameters = (w && w.parameters) || {};
      paramsBox.innerHTML = Object.keys(parameters).map(function (p) {
        return '<label class="workflow-param"><span class="workflow-param-k">' + escapeHtml(p) + (parameters[p].required ? '' : ' <span class="hint">optional</span>') + '</span>' +
          inputControlHtml('param:' + p, parameters[p], false) + '</label>';
      }).join('');
    }
    // + Add schedule opens the form in a dialog.
    var dialog = content.querySelector('#scheduleDialog');
    var openDialog = function () {
      result.textContent = '';
      // From a workflow's Triggers the Schedules tab is hidden: the dialog
      // opens over the page, and the tab is drawn afresh once it closes.
      var panel = dialog.closest('.tab-panel');
      if (panel && getComputedStyle(panel).display === 'none') {
        document.body.appendChild(dialog);
        dialog.addEventListener('close', function () {
          dialog.remove();
          loadSchedulesTab(name);
          if (scheduleFromWorkflow) { scheduleFromWorkflow = false; }
        });
      }
      if (!dialog.open) dialog.showModal();
    };
    content.querySelector('#scheduleAddBtn').addEventListener('click', openDialog);
    content.querySelector('#scheduleCancel').addEventListener('click', function () { dialog.close(); });
    dialog.addEventListener('click', function (ev) { if (ev.target === dialog) dialog.close(); });
    // Opened from a workflow's "Add a schedule": that workflow, chosen.
    // Only that workflow: no message, no other workflow.
    if (pendingScheduleWorkflow && workflowSelect) {
      workflowSelect.value = pendingScheduleWorkflow;
      workflowSelect.disabled = true;
      var runsChoice = content.querySelector('#scheduleRuns');
      if (runsChoice) runsChoice.hidden = true;
      openDialog();
    }
    pendingScheduleWorkflow = null;
    focusScheduleRow();
    renderScheduleParams();
    if (workflowSelect) workflowSelect.addEventListener('change', renderScheduleParams);
    // A workflow or a message; Recurring (an interval, daily or weekly) or
    // one time: segmented controls, as on the Schedules page.
    var press = function (box, attr, value) {
      var bs = box ? box.querySelectorAll('[' + attr + ']') : [];
      for (var q = 0; q < bs.length; q++) bs[q].setAttribute('aria-pressed', String(bs[q].getAttribute(attr) === value));
    };
    var runsBox = form.querySelector('#scheduleRuns');
    if (runsBox) runsBox.addEventListener('click', function (ev) {
      var bt = ev.target.closest('[data-runs]');
      if (!bt) return;
      var byMessage = bt.getAttribute('data-runs') === 'message';
      form.runs.value = byMessage ? 'message' : 'workflow';
      press(runsBox, 'data-runs', form.runs.value);
      messageField.hidden = byMessage ? false : true;
      if (workflowSelect) workflowSelect.hidden = byMessage;
      var inputs = form.querySelector('#scheduleInputsField');
      if (inputs) inputs.hidden = byMessage;
      // A workflow's result goes where its Messaging tab says.
      form.querySelector('#scheduleNotifyField').hidden = !byMessage;
    });
    var skind = 'repeat', sfreq = 'daily';
    var showWhen = function () {
      form.querySelector('#scheduleFreq').hidden = skind !== 'repeat';
      var rows = form.querySelectorAll('[data-swhen]');
      for (var q = 0; q < rows.length; q++) rows[q].hidden = rows[q].getAttribute('data-swhen') !== (skind === 'once' ? 'once' : sfreq);
    };
    form.querySelector('#scheduleKind').addEventListener('click', function (ev) {
      var bt = ev.target.closest('[data-skind]');
      if (!bt) return;
      skind = bt.getAttribute('data-skind'); press(form.querySelector('#scheduleKind'), 'data-skind', skind); showWhen();
    });
    form.querySelector('#scheduleFreq').addEventListener('click', function (ev) {
      var bt = ev.target.closest('[data-sfreq]');
      if (!bt) return;
      sfreq = bt.getAttribute('data-sfreq'); press(form.querySelector('#scheduleFreq'), 'data-sfreq', sfreq); showWhen();
    });
    var tomorrow = new Date(Date.now() + 86400000);
    form.onceDate.value = tomorrow.getFullYear() + '-' + String(tomorrow.getMonth() + 1).padStart(2, '0') + '-' + String(tomorrow.getDate()).padStart(2, '0');
    // Edit schedule: the same form, filled in from a schedule, saved in
    // place. What it runs (a workflow or a message) stays as it is.
    var editingId = null;
    var inZone = function (o) { if (schedulesTimeZone) o.timeZone = schedulesTimeZone; return o; };
    var hhmm = function (iso) { return new Date(iso).toLocaleTimeString('en-GB', inZone({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })); };
    var openEdit = function (t) {
      editingId = t.task_id;
      content.querySelector('#scheduleDlgTitle').textContent = 'Edit schedule';
      var byMessage = !t.workflow_id;
      form.runs.value = byMessage ? 'message' : 'workflow';
      if (runsBox) runsBox.hidden = true;
      messageField.hidden = !byMessage;
      if (byMessage) form.message.value = t.message || '';
      if (workflowSelect) {
        workflowSelect.hidden = byMessage;
        if (!byMessage) { workflowSelect.value = t.workflow_id; workflowSelect.disabled = true; }
      }
      var inputs = form.querySelector('#scheduleInputsField');
      if (inputs) inputs.hidden = byMessage;
      form.querySelector('#scheduleNotifyField').hidden = true;
      form.querySelector('#scheduleStartsField').hidden = true;
      form.task_name.value = t.task_name || '';
      var sc = t.schedule || {};
      if (sc.run_at) {
        skind = 'once';
        form.onceDate.value = new Date(sc.run_at).toLocaleDateString('en-CA', inZone({ year: 'numeric', month: '2-digit', day: '2-digit' }));
        form.onceAt.value = hhmm(sc.run_at);
      } else {
        skind = 'repeat';
        var every = String(sc.every || '1h').trim();
        var unit = every.charAt(every.length - 1);
        var n = parseInt(every, 10) || 1;
        if (every === '1d' && sc.anchor) { sfreq = 'daily'; form.dailyAt.value = hhmm(sc.anchor); }
        else if (every === '7d' && sc.anchor) {
          sfreq = 'weekly';
          form.weeklyAt.value = hhmm(sc.anchor);
          form.weekday.value = new Date(sc.anchor).toLocaleDateString('en-US', inZone({ weekday: 'long' })).toLowerCase();
        } else {
          sfreq = 'interval';
          if (unit === 's') { n = Math.max(1, Math.round(n / 60)); unit = 'm'; }
          form.everyN.value = String(n);
          form.everyUnit.value = unit;
        }
      }
      press(form.querySelector('#scheduleKind'), 'data-skind', skind);
      press(form.querySelector('#scheduleFreq'), 'data-sfreq', sfreq);
      showWhen();
      renderScheduleParams();
      Object.keys(t.params || {}).forEach(function (k) {
        var el = form.elements['param:' + k];
        if (!el) return;
        if (el.type === 'checkbox') el.checked = t.params[k] === 'true'; else el.value = t.params[k];
      });
      openDialog();
    };
    var editBtns = content.querySelectorAll('.schedule-edit');
    for (var eb = 0; eb < editBtns.length; eb++) {
      editBtns[eb].addEventListener('click', function (ev) {
        var id = ev.currentTarget.dataset.id;
        var menu = ev.currentTarget.closest('details');
        if (menu) menu.open = false;
        var t = schedulesTasks.filter(function (x) { return x.task_id === id; })[0];
        if (t) openEdit(t);
      });
    }
    // Closed without saving: drawn afresh, so + Add schedule starts blank.
    dialog.addEventListener('close', function () { if (editingId && dialog.isConnected && content.contains(dialog)) loadSchedulesTab(name); });
    if (pendingScheduleEdit) {
      var pendingTask = schedulesTasks.filter(function (x) { return x.task_id === pendingScheduleEdit; })[0];
      pendingScheduleEdit = null;
      if (pendingTask) openEdit(pendingTask);
    }
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var data = new FormData(form);
      var runsWorkflow = data.get('runs') === 'workflow';
      if (!runsWorkflow && !String(data.get('message') || '').trim()) { result.textContent = 'Write the message the agent receives.'; return; }
      var schedule;
      if (skind === 'once') {
        if (!data.get('onceDate') || !data.get('onceAt')) { result.textContent = 'Pick a date and time.'; return; }
        schedule = { run_at: scheduleFormTime(data.get('onceDate') + 'T' + data.get('onceAt')) };
      } else if (sfreq === 'interval') {
        schedule = { every: String(Math.max(1, Number(data.get('everyN')) || 1)) + data.get('everyUnit') };
      } else if (sfreq === 'weekly') {
        schedule = { every: '7d', at: data.get('weeklyAt') || '09:00', weekday: data.get('weekday') };
      } else {
        schedule = { every: '1d', at: data.get('dailyAt') || '09:00' };
      }
      if (editingId) {
        result.textContent = 'Saving' + String.fromCharCode(8230);
        fetchJsonRetryOnce('/schedules/' + encodeURIComponent(editingId), {
          method: 'PUT', headers: { 'content-type': 'application/json' },
          body: JSON.stringify(Object.assign(
            runsWorkflow ? { params: scheduleParams(data) } : { message: data.get('message') },
            { schedule: schedule, task_name: data.get('task_name') || '' }
          )),
        }).then(function (r) {
          if (!r.ok) { result.innerHTML = '<span class="error">' + escapeHtml(r.body.error || 'Could not save') + '</span>'; return; }
          dialog.close();
        });
        return;
      }
      result.textContent = 'Scheduling' + String.fromCharCode(8230);
      // Live at once, a workflow's schedule too (it's how the workflow
      // starts, not what it does), and in Audit.
      var target = '/agents/' + encodeURIComponent(name) + '/schedules';
      fetchJsonRetryOnce(target, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(Object.assign(
          runsWorkflow ? { workflow_id: workflowSelect.value, params: scheduleParams(data) } : { message: data.get('message') },
          { schedule: schedule, task_name: data.get('task_name'), result_to_chat: !runsWorkflow && data.get('notify') === 'on' }
        )),
      }).then(function (r) {
        if (!r.ok) { result.innerHTML = '<span class="error">' + escapeHtml(r.body.error || 'Could not schedule') + '</span>'; return; }
        dialog.close();
        loadSchedulesTab(name);
      });
    });
  }

  function loadSchedulesTab(name) {
    var content = schedulesContentEl();
    if (!content) return;
    if (schedulesRefreshTimer) { clearTimeout(schedulesRefreshTimer); schedulesRefreshTimer = null; }
    // Not while someone is filling in Create schedule: try again shortly.
    var openDlg = content.querySelector('#scheduleDialog');
    if (openDlg && openDlg.open) { schedulesRefreshTimer = setTimeout(function () { loadSchedulesTab(name); }, 3000); return; }
    fetchJsonRetryOnce('/agents/' + encodeURIComponent(name) + '/schedules').then(function (r) {
      if (currentName !== name) return;
      if (!r.ok) throw new Error(r.body.error || 'request failed');
      var tasks = r.body.tasks || [];
      schedulesTimeZone = r.body.time_zone || null;
      schedulesWorkflows = r.body.workflows || [];
      schedulesTasks = tasks;
      content.innerHTML = renderSchedulesHtml(tasks);
      wireSchedulesHandlers(name);
      if (tasks.some(function (t) { return t.status === 'running'; }) && currentTab === 'schedules') {
        schedulesRefreshTimer = setTimeout(function () { loadSchedulesTab(name); }, 3000);
      }
    }).catch(function (err) {
      if (currentName !== name) return;
      content.innerHTML = '<p class="error">Could not load schedules: ' + escapeHtml(err.message) + '</p>';
    });
  }`
