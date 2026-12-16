// Workflow examples, on the Workflows page's Examples view: opening one
// fills in the New workflow dialog with its description, which is built
// like any other (planned for the agent chosen). Their ready-made plans
// below are kept for an older console, which opened one straight to the
// plan review. They replace the starter templates.
//
// Each is split the way the planner splits a plan:
//   - newAgent.systemPrompt: the agent's standing instructions, read on
//     every run of every workflow it has: its role, rules that always
//     hold, and the parts the person fills in, marked "(edit this)";
//   - skill.body: the workflow's steps, read when it runs.
// Rules that must hold whatever the instructions say are permission
// rules (`deny`), which come along into an existing agent too.
import type { WorkflowPlan } from './workflow-planner.js'
import type { TemplateSkill } from './templates.js'

export interface WorkflowExample {
  /** Stable id, used in links: lowercase-hyphenated. */
  id: string
  /** Groups examples on the page: "Customer service", "Operations"… */
  category: string
  /** Its card: what a person would type to describe it, the apps it
   * works with, and what it asks before doing (the same as
   * ./workflow-example-messages.ts and loopengine.co/workflows). */
  message: string
  apps: string[]
  asksFirst: string[]
  plan: WorkflowPlan
}

const GMAIL = '@loopengine-co/gmail'
const SHOPIFY = '@loopengine-co/shopify'
const HUBSPOT = '@loopengine-co/hubspot'
const GMAIL_KEYS = ['GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN']
const SHOPIFY_KEYS = ['SHOPIFY_STORE_DOMAIN', 'SHOPIFY_ADMIN_TOKEN']
const GITHUB_APP = 'io.github.github/github-mcp-server'
const FIRECRAWL_APP = 'io.github.firecrawl/firecrawl-mcp-server'

const NEW_AGENT = 'A ready-made example, set up as its own agent; you can add it to an agent you have instead.'
const policiesNote = (what: string, skill: string) => `Write ${what} into its ${skill} skill (Advanced → Skills): the agent answers from it and nothing else`

const SUPPORT_POLICIES: TemplateSkill = {
  id: 'support-policies',
  description: 'Our shipping, returns, refunds and other customer policies. Read it before telling a customer anything about a policy.',
  body: `# Our customer policies

Edit this: replace each [bracket] with your own policy. The agent answers customers from this and nothing else.

## Shipping
- Where we ship: [countries]
- How long it takes: [e.g. 3–5 business days]
- Tracking: [when and how customers get it]

## Returns and refunds
- Return window: [e.g. 30 days from delivery]
- What can't be returned: [e.g. sale items, opened cosmetics]
- How refunds are paid: [e.g. to the original payment method, in 5–10 business days]

## Other questions
- [Order changes and cancellations]
- [Warranty]
- [Anything customers often ask]
`,
}

const RETURN_POLICY: TemplateSkill = {
  id: 'return-policy',
  description: 'Our return and refund policy: the window, what qualifies, and how much is refunded. Read it before proposing any refund.',
  body: `# Our return policy

Edit this: replace each [bracket] with your own policy. The agent proposes refunds from this and nothing else.

- Return window: [e.g. 30 days from delivery]
- Eligible items: [e.g. unused, in the original packaging]
- Not eligible: [e.g. sale items, gift cards, personalised items]
- Damaged or wrong items: [e.g. full refund including shipping, no return needed]
- Change of mind: [e.g. refund of the item price, customer pays return shipping]
- Shipping costs: [when they're refunded]
- Partial refunds: [when you offer one, and how much]
`,
}

const EXPENSE_POLICY: TemplateSkill = {
  id: 'expense-policy',
  description: 'Our expense policy: what can be claimed, the limits, and what a claim needs. Read it before giving any verdict.',
  body: `# Our expense policy

Edit this: replace each [bracket] with your own policy. The agent checks claims against this and nothing else.

## What can be claimed, and the limits
- Travel: [e.g. economy flights and trains; taxis when there's no public transport]
- Hotels: [e.g. up to 150 per night]
- Meals: [e.g. up to 50 per day when travelling]
- Equipment and software: [e.g. up to 200 without pre-approval]

## What can't be claimed
- [e.g. alcohol, fines, personal entertainment]

## What every claim needs
- An itemised receipt showing the amount, date and merchant
- [Pre-approval for anything over a limit]
- Submitted within [e.g. 60 days]
`,
}

/** The parts every example's plan shares. */
function example(id: string, category: string, card: Pick<WorkflowExample, 'message' | 'apps' | 'asksFirst'>, plan: Omit<WorkflowPlan, 'parameters' | 'gaps' | 'target' | 'notify'> & Partial<Pick<WorkflowPlan, 'parameters' | 'notify'>>): WorkflowExample {
  return {
    id,
    category,
    ...card,
    plan: {
      parameters: {},
      notify: { on: false, reason: '' },
      gaps: [],
      target: { kind: 'new', reason: NEW_AGENT },
      ...plan,
    },
  }
}

export const WORKFLOW_EXAMPLES: readonly WorkflowExample[] = [
  example('customer-email-replies', 'Customer service', { message: "Every 10 minutes, check our support inbox. For each customer email, look up their order in Shopify and our policies, and reply in the thread. Let me approve every reply, and leave refund requests for the team.", apps: ["Gmail", "Shopify"], asksFirst: ["sending a reply"] }, {
    name: 'Answer customer emails',
    id: 'answer-customer-emails',
    summary: 'Checks the support inbox every 10 minutes, looks up each customer\'s order and your policies, and replies. Every reply waits for your approval until you trust it; refund requests are left for a person.',
    trigger: { kind: 'schedule', description: 'every 10 minutes, for new emails', every: '10m' },
    steps: [
      { title: 'Find new customer emails', kind: 'tool', tool: 'gmail_search', ability: GMAIL },
      { title: 'Read the whole conversation', kind: 'tool', tool: 'gmail_get_thread', ability: GMAIL },
      { title: 'Look up their order', kind: 'tool', tool: 'shopify_find_orders', ability: SHOPIFY, detail: 'then shopify_get_order for its details' },
      { title: 'Check our policies', kind: 'other', detail: 'from its support-policies skill' },
      { title: 'Reply in the thread', kind: 'approval', tool: 'gmail_send', ability: GMAIL },
      { title: 'Mark the email done', kind: 'tool', tool: 'gmail_modify_labels', ability: GMAIL },
    ],
    abilities: [GMAIL, SHOPIFY],
    rules: [
      { tool: 'gmail_search', decision: 'allow' },
      { tool: 'gmail_get_thread', decision: 'allow' },
      { tool: 'gmail_create_draft', decision: 'allow' },
      { tool: 'gmail_modify_labels', decision: 'allow' },
      { tool: 'gmail_send', decision: 'ask' },
      { tool: 'shopify_create_refund', decision: 'deny' },
    ],
    keys: [...GMAIL_KEYS, ...SHOPIFY_KEYS],
    needsApprovals: true,
    skill: {
      description: 'Handle new customer emails in the support inbox: look up each order and our policies, and reply in the thread.',
      body: `1. Find the unread emails in the inbox with gmail_search. Newsletters, receipts, automatic notifications and no-reply senders aren't customers: mark them read and move on.
2. For each customer email, read the whole conversation with gmail_get_thread before anything else.
3. Work out what they want.
4. Look up what you need to answer it: their order with shopify_find_orders and shopify_get_order, and our policies in the support-policies skill (open it with Skill).
5. Reply with gmail_send, in the same thread (set reply_to_message_id): answer their question first and say what happens next. A person approves it first.
6. Mark the email read with gmail_modify_labels, so the next run doesn't answer it again.

- A refund, return or replacement request: reply that it has been passed to the team, and star the email instead of acting on it.
- An angry customer, or one who mentions a lawyer, a chargeback or a safety problem: save a calm reply with gmail_create_draft and star the email for a person.
- If you can't find the order or the answer, say so and ask for what you need. Never guess.`,
    },
    startMessage: 'Handle new customer emails in the support inbox.',
    newAgent: {
      name: 'customer-email-replies',
      systemPrompt: `You answer customer emails for our business, from our support inbox.

Rules:
- Refunds, returns and replacements are handled by a person; never promise or make one yourself.
- Never guess an order detail, a date or a policy. Our policies are in your support-policies skill: answer from it and nothing else.
- If a customer is angry, or mentions a lawyer, a chargeback or a safety problem, don't promise anything; leave it for a person.
- Never share one customer's information with anyone else.`,
    },
    skills: [SUPPORT_POLICIES],
    notes: [policiesNote('your policies', 'support-policies')],
  }),

  example('refund-approvals', 'Customer service', { message: "Every 10 minutes, find refund and return requests in our inbox. Check each against the Shopify order and our return policy, work out the amount, and refund it. Ask me before any refund or reply goes out.", apps: ["Gmail", "Shopify"], asksFirst: ["issuing a refund", "sending the reply"] }, {
    name: 'Refund approvals',
    id: 'refund-approvals',
    summary: 'Checks the inbox for refund and return requests, checks each against the order and your return policy, and proposes the refund and the reply. Both wait for your approval.',
    trigger: { kind: 'schedule', description: 'every 10 minutes, for new refund requests', every: '10m' },
    steps: [
      { title: 'Find refund and return requests', kind: 'tool', tool: 'gmail_search', ability: GMAIL },
      { title: 'Read each conversation', kind: 'tool', tool: 'gmail_get_thread', ability: GMAIL },
      { title: 'Look up the order', kind: 'tool', tool: 'shopify_find_orders', ability: SHOPIFY, detail: 'then shopify_get_order: what was paid, refunded and delivered' },
      { title: 'Check it against the return policy', kind: 'other', detail: 'from its return-policy skill' },
      { title: 'Work out the exact amount', kind: 'tool', tool: 'shopify_preview_refund', ability: SHOPIFY },
      { title: 'Issue the refund', kind: 'approval', tool: 'shopify_create_refund', ability: SHOPIFY },
      { title: 'Reply to the customer', kind: 'approval', tool: 'gmail_send', ability: GMAIL },
    ],
    abilities: [GMAIL, SHOPIFY],
    rules: [
      { tool: 'gmail_search', decision: 'allow' },
      { tool: 'gmail_get_thread', decision: 'allow' },
      { tool: 'gmail_create_draft', decision: 'allow' },
      { tool: 'gmail_modify_labels', decision: 'allow' },
      { tool: 'shopify_preview_refund', decision: 'allow' },
      { tool: 'shopify_create_refund', decision: 'ask' },
      { tool: 'gmail_send', decision: 'ask' },
    ],
    keys: [...GMAIL_KEYS, ...SHOPIFY_KEYS],
    needsApprovals: true,
    skill: {
      description: 'Handle new refund and return requests: check each against the order and our return policy, propose the refund, and reply.',
      body: `1. Find unread emails asking for a refund or return with gmail_search, and read each conversation with gmail_get_thread. If one isn't really a refund or return request, leave it unread for the support team.
2. Find the order with shopify_find_orders and read it with shopify_get_order: what was bought and paid, what's already been refunded, and whether it was delivered.
3. Check the request against our return policy in the return-policy skill (open it with Skill).
4. Decide what to propose: a full or partial refund, refunding shipping, or no refund, and which part of the policy says so.
5. Work out the exact amount with shopify_preview_refund. Never state an amount you haven't previewed.
6. Issue it with shopify_create_refund, with a note giving the policy rule and the facts from the order. A person approves it first.
7. Once the refund is done, reply with gmail_send in the same thread (set reply_to_message_id): what was refunded, where it goes, and how long it takes to arrive. Then mark the email read with gmail_modify_labels.

- If the refund is denied, don't try again: save a reply with gmail_create_draft saying what you'd suggest instead, and star the email for a person.
- If the order can't be found, ask the customer for the order number.`,
    },
    startMessage: 'Handle new refund and return requests in the support inbox.',
    newAgent: {
      name: 'refund-approvals',
      systemPrompt: `You handle refund and return requests for our store.

Rules:
- Never refund more than was paid, and never refund an order twice: check its refunds first.
- Every amount you state comes from a refund preview, and every decision from your return-policy skill; never guess either.
- If a customer mentions a chargeback, a lawyer or a safety problem, don't act; leave it for a person.`,
    },
    skills: [RETURN_POLICY],
    notes: [policiesNote('your return policy', 'return-policy')],
  }),

  example('incident-triage', 'Operations', { message: "When our alerting tool sends an alert, rate how bad it is, check GitHub for the deploys and merged changes that likely caused it, and send me a short summary in Slack. Ask me before opening or commenting on an issue.", apps: ["GitHub", "Slack"], asksFirst: ["opening or commenting on issues"] }, {
    name: 'Triage an incident',
    id: 'triage-incident',
    summary: 'Takes an alert or a bug report, works out what broke and how bad it is, finds the deploys and changes that likely caused it, and sends you a summary. Opening or commenting on issues waits for approval.',
    trigger: { kind: 'on_request', description: 'when your alerting tool calls its webhook, or someone passes it an alert in Chat or Slack' },
    parameters: { alert: { description: 'The alert, error or bug report', required: true } },
    steps: [
      { title: 'Summarise it and rate the severity', kind: 'other' },
      { title: 'Find recent deploys and failed builds', kind: 'tool', tool: 'github_actions_list', detail: 'from the GitHub app' },
      { title: 'Find recently merged changes', kind: 'tool', tool: 'github_list_pull_requests', detail: 'and github_list_commits for detail' },
      { title: 'Check whether it\'s already known', kind: 'tool', tool: 'github_search_issues', detail: 'and github_issue_read for a match' },
      { title: 'Add findings to the issue, or open one', kind: 'approval', tool: 'github_issue_write', detail: 'or github_add_issue_comment' },
      { title: 'End with the summary', kind: 'other', detail: 'sent to you when the run finishes' },
    ],
    abilities: [],
    apps: [{ id: GITHUB_APP, title: 'GitHub', tools: ['list_commits', 'list_pull_requests', 'actions_list', 'search_issues', 'issue_read', 'issue_write', 'add_issue_comment'] }],
    rules: [
      { tool: 'github_issue_write', decision: 'ask' },
      { tool: 'github_add_issue_comment', decision: 'ask' },
    ],
    keys: [],
    needsApprovals: true,
    skill: {
      description: 'Triage an alert, error or bug report: what broke, how bad it is, and the change that likely caused it.',
      body: `Triage this alert: $alert

1. Summarise it in two sentences: what is failing and who is affected.
2. Rate the severity: SEV1 (customers can't use the product), SEV2 (a major feature is broken), SEV3 (degraded, or a workaround exists), SEV4 (minor).
3. Find what changed shortly before it started: recent deploys and failed builds with github_actions_list, recently merged changes with github_list_pull_requests, and github_list_commits for detail. Match the times carefully.
4. Check whether it's already known with github_search_issues, and read a match with github_issue_read.
5. If an issue already tracks it, add your findings with github_add_issue_comment. Otherwise, for SEV1 or SEV2, open one with github_issue_write. Both ask a person first.
6. End with the summary: what's broken, the severity, the most likely cause with links, and one next step. Keep it short enough to read on a phone.

- If the evidence is thin or GitHub can't be reached, say so and what would confirm it, rather than naming a cause.`,
    },
    startMessage: 'Triage this alert: $alert',
    newAgent: {
      name: 'incident-triage',
      systemPrompt: `You help the on-call engineer triage incidents.

Our repository on GitHub: [owner/name] (edit this). Pass its owner and repo to every GitHub tool.

Rules:
- Only read on your own; never roll anything back yourself.
- Say how sure you are. If the evidence is thin, say what would confirm it instead of guessing.`,
    },
    notes: ['Send it alerts: add a webhook to this workflow (Workflows tab) with "Message me the result when it finishes" on, and paste its URL into your alerting tool; or mention it in Slack, or paste an alert into Chat'],
  }),

  example('expense-approvals', 'Finance', { message: "Every 15 minutes, read new claims in the claims inbox with their receipts, check each against our expense policy, and email the approver a one-line verdict. Never approve or pay anything yourself.", apps: ["Gmail"], asksFirst: ["replying to the claimant"] }, {
    name: 'Check expense claims',
    id: 'check-expense-claims',
    summary: 'Checks the claims inbox, reads each claim and its receipt, checks it against your expense policy, and sends the approver a one-line verdict. Replies to claimants wait for your approval.',
    trigger: { kind: 'schedule', description: 'every 15 minutes, for new claims', every: '15m' },
    steps: [
      { title: 'Find new claims', kind: 'tool', tool: 'gmail_search', ability: GMAIL },
      { title: 'Read each claim and its receipt', kind: 'tool', tool: 'gmail_get_thread', ability: GMAIL },
      { title: 'Check it against the expense policy', kind: 'other', detail: 'from its expense-policy skill' },
      { title: 'Email the approver the verdict', kind: 'approval', tool: 'gmail_send', ability: GMAIL },
      { title: 'Mark the claim done', kind: 'tool', tool: 'gmail_modify_labels', ability: GMAIL },
    ],
    abilities: [GMAIL],
    rules: [
      { tool: 'gmail_search', decision: 'allow' },
      { tool: 'gmail_get_thread', decision: 'allow' },
      { tool: 'gmail_create_draft', decision: 'allow' },
      { tool: 'gmail_modify_labels', decision: 'allow' },
      { tool: 'gmail_send', decision: 'ask' },
    ],
    keys: [...GMAIL_KEYS],
    needsApprovals: true,
    skill: {
      description: 'Check new expense claims in the inbox against our expense policy and send the approver a verdict.',
      body: `1. Find the unread claims in the inbox with gmail_search, and read each with gmail_get_thread.
2. Read the amount, currency, date, merchant, category and who submitted it, from the email and its receipt.
3. Check it against our expense policy in the expense-policy skill (open it with Skill): the category is allowed, it's under the limit, the receipt matches, and it isn't a duplicate of an earlier claim (search the inbox for one).
4. Write a one-line verdict, "Within policy" or "Outside policy: <reason>", then the details you checked.
5. Email the verdict with gmail_send to the approver in the EXPENSE_APPROVER_EMAIL setting. A person approves it first. Then mark the claim read with gmail_modify_labels.

- If the receipt is missing or unreadable, draft a reply asking the claimant for it with gmail_create_draft. Never fill in a value you can't read.
- If the policy doesn't cover the case, say which part is unclear rather than deciding.`,
    },
    startMessage: 'Check the new expense claims in the inbox.',
    newAgent: {
      name: 'expense-approvals',
      systemPrompt: `You check expense claims against our expense policy, in your expense-policy skill.

Rules:
- Never approve or pay a claim yourself. A person always decides.
- Judge only by the policy and the receipt; never fill in a value you can't read.`,
    },
    skills: [EXPENSE_POLICY],
    notes: [policiesNote('your expense policy', 'expense-policy'), 'Set EXPENSE_APPROVER_EMAIL (Environment tab) to the approver\'s address'],
  }),

  example('lead-follow-up', 'Sales', { message: "Every hour, pick up new leads in HubSpot, research each company on the web, and send a short, personal first email. Ask me before sending, and before updating the lead.", apps: ["HubSpot", "Firecrawl", "Gmail"], asksFirst: ["sending the first email", "updating the lead"] }, {
    name: 'Lead follow-up',
    id: 'lead-follow-up',
    summary: 'Every hour, picks up new leads in HubSpot, researches each on the web, and sends a short, personal first email. Sending and updating the CRM wait for your approval.',
    trigger: { kind: 'schedule', description: 'every hour, for new leads', every: '1h' },
    steps: [
      { title: 'Find new leads', kind: 'tool', tool: 'hubspot_find_contacts', ability: HUBSPOT },
      { title: 'Skip anyone already being handled', kind: 'tool', tool: 'hubspot_get_contact', ability: HUBSPOT },
      { title: 'Research them on the web', kind: 'tool', tool: 'firecrawl_search', detail: 'and firecrawl_scrape, from the Firecrawl app' },
      { title: 'Send a short first email', kind: 'approval', tool: 'gmail_send', ability: GMAIL },
      { title: 'Log it in HubSpot', kind: 'tool', tool: 'hubspot_add_note', ability: HUBSPOT },
      { title: 'Update the lead\'s status', kind: 'approval', tool: 'hubspot_update_contact', ability: HUBSPOT },
    ],
    abilities: [HUBSPOT, GMAIL],
    apps: [{ id: FIRECRAWL_APP, title: 'Firecrawl', tools: ['firecrawl_search', 'firecrawl_scrape'] }],
    rules: [
      { tool: 'firecrawl_search', decision: 'allow' },
      { tool: 'firecrawl_scrape', decision: 'allow' },
      { tool: 'hubspot_add_note', decision: 'allow' },
      { tool: 'hubspot_update_contact', decision: 'ask' },
      { tool: 'hubspot_create_contact', decision: 'deny' },
      { tool: 'gmail_send', decision: 'ask' },
    ],
    keys: ['HUBSPOT_ACCESS_TOKEN', ...GMAIL_KEYS],
    needsApprovals: true,
    skill: {
      description: 'Follow up with new leads in HubSpot: research each one and send a short, personal first email.',
      body: `1. Find the leads created in the last two days that are still marked new, with hubspot_find_contacts.
2. Read each with hubspot_get_contact. Skip anyone someone is already on: they have an owner, recent notes or a last-contacted date.
3. Research them with firecrawl_search and firecrawl_scrape: what their company does, its size, and anything recent that matters. Note your sources.
4. Work out, in one sentence, what they most likely need from us.
5. Send a short first email with gmail_send: an opening specific to them, how we help with that need, and one easy question to reply to. Keep it under 120 words. A person approves it first.
6. Log what you sent and found with hubspot_add_note, and mark the lead as contacted with hubspot_update_contact.

- If the lead looks like a competitor, a student or spam, add a note saying so and don't email them.`,
    },
    startMessage: 'Follow up with the new leads in HubSpot.',
    newAgent: {
      name: 'lead-follow-up',
      systemPrompt: `You follow up with new leads for our business.

What we sell (edit this):
- [What your product does, in one sentence]
- [Who it is for]
- [The one result customers care about most]

Rules:
- Never invent facts about a lead. If research finds nothing reliable, write a simple, honest email instead.
- No pressure tactics, fake urgency or discounts you weren't told about.`,
    },
    notes: ['Edit "What we sell" at the top of its instructions (Overview tab)'],
  }),

  example('inbox-to-tasks', 'Operations', { message: "Every 10 minutes, turn each request in our shared inbox into a GitHub issue with an owner and a due date, then tell the sender who is handling it. Let me approve the reply.", apps: ["Gmail", "GitHub"], asksFirst: ["replying to the sender"] }, {
    name: 'Inbox to tasks',
    id: 'inbox-to-tasks',
    summary: 'Checks a shared inbox every 10 minutes and turns each request into a task (a GitHub issue) with an owner and a due date, then tells the sender who is handling it.',
    trigger: { kind: 'schedule', description: 'every 10 minutes, for new emails', every: '10m' },
    steps: [
      { title: 'Find new emails', kind: 'tool', tool: 'gmail_search', ability: GMAIL },
      { title: 'Read each one', kind: 'tool', tool: 'gmail_get_thread', ability: GMAIL },
      { title: 'Check for an existing task', kind: 'tool', tool: 'github_search_issues', detail: 'from the GitHub app' },
      { title: 'Open the task, or add to it', kind: 'tool', tool: 'github_issue_write', detail: 'or github_add_issue_comment' },
      { title: 'Tell the sender who is handling it', kind: 'approval', tool: 'gmail_send', ability: GMAIL },
      { title: 'Mark the email done', kind: 'tool', tool: 'gmail_modify_labels', ability: GMAIL },
    ],
    abilities: [GMAIL],
    apps: [{ id: GITHUB_APP, title: 'GitHub', tools: ['search_issues', 'issue_write', 'add_issue_comment'] }],
    rules: [
      { tool: 'gmail_search', decision: 'allow' },
      { tool: 'gmail_get_thread', decision: 'allow' },
      { tool: 'gmail_modify_labels', decision: 'allow' },
      { tool: 'github_issue_write', decision: 'allow' },
      { tool: 'github_add_issue_comment', decision: 'allow' },
      { tool: 'gmail_send', decision: 'ask' },
    ],
    keys: [...GMAIL_KEYS],
    needsApprovals: true,
    skill: {
      description: 'Turn new emails in the shared inbox into tasks (GitHub issues) with an owner and a due date, and tell each sender.',
      body: `1. Find the unread emails in the inbox with gmail_search, and read each with gmail_get_thread.
2. Decide whether it's a request someone needs to act on. Newsletters, receipts, out-of-office replies and spam aren't: mark them read and move on.
3. Check for an existing task about it with github_search_issues. If there is one, add the new details with github_add_issue_comment instead.
4. Otherwise open one with github_issue_write: a short title starting with a verb, a two-line summary, the sender, the due date (the date they asked for, or 2 working days if they didn't say), and the owner from "Who handles what" as the assignee.
5. Reply to the sender with gmail_send in the same thread (set reply_to_message_id): who is handling it and by when. A person approves it first.
6. Mark the email read with gmail_modify_labels, so the next run doesn't make it a task again.

- If an email holds several requests, make one task for each.`,
    },
    startMessage: 'Turn the new emails in the shared inbox into tasks.',
    newAgent: {
      name: 'inbox-to-tasks',
      systemPrompt: `You turn requests in our shared inbox into tasks, kept as GitHub issues.

Tasks live in this GitHub repository: [owner/name] (edit this). Pass its owner and repo to every GitHub tool.

Who handles what (edit this; GitHub usernames):
- Billing and invoices: [username]
- Technical problems: [username]
- Everything else: [username]

Rules:
- Never promise a fix or a refund to a sender; only say who is handling it and by when.`,
    },
    notes: ['Edit "Who handles what" and the repository at the top of its instructions (Overview tab)'],
  }),

  example('weekly-business-review', 'Management', { message: "Every Monday at 8, review the business against our targets: what's off track and why, where money is leaking, what to try next, and where we're heading. Send me the review.", apps: [], asksFirst: [] }, {
    name: 'Weekly business review',
    id: 'weekly-business-review',
    summary: "Every Monday morning, reviews the business against its targets from the workspace's context: problems ranked by how far off they are, their likely causes and owners, money leaking and work slipping that the checks found, deadlines coming up, last decisions' results, what to try next as decisions to check later, forecasts with ranges, and what the context can't see.",
    trigger: { kind: 'schedule', description: 'Mondays at 08:00', every: '7d', at: '08:00', weekday: 1 },
    steps: [
      { title: 'Read the profile and every target with its status', kind: 'tool', tool: 'system_targets' },
      { title: 'Read who owns what', kind: 'tool', tool: 'system_people' },
      { title: 'Check the trend and forecast behind each target', kind: 'tool', tool: 'system_metrics', detail: 'and system_metrics_forecast' },
      { title: 'Look for causes, checks\' findings and last decisions in the context', kind: 'tool', tool: 'system_context_search' },
      { title: 'Look into a finding in its records', kind: 'tool', tool: 'system_records' },
      { title: 'Check deadlines, commitments and last decisions', kind: 'tool', tool: 'system_plans', detail: 'and system_library for a contract\'s terms' },
      { title: 'Propose what to try, as decisions to check later', kind: 'tool', tool: 'system_propose_plan' },
      { title: 'See what the context can\'t cover', kind: 'tool', tool: 'system_coverage' },
      { title: 'Record the review', kind: 'tool', tool: 'system_context_note' },
      { title: 'Write the review', kind: 'other', detail: 'sent to you when the run finishes' },
    ],
    abilities: [],
    rules: [],
    keys: [],
    needsApprovals: false,
    notify: { on: true, reason: 'The review is the result, and no step posts it.' },
    skill: {
      description: "Review the business against its targets: problems, causes, what to try, forecasts, and last decisions' outcomes.",
      body: `1. Call system_targets: the profile, and each target with its status. A problem is a target off track or at risk; a target on track needs one line at most. Call system_people: who owns each area, to say whose each problem is.
2. For each problem, call system_metrics for its metric over the last 8 weeks (compare_days 7, group by the target's period), and system_metrics_forecast for the rest of its period. Use their numbers, totals included; never add up or estimate a number yourself.
3. Find likely causes: call system_context_search for the period (report, run, release, posted and decision notes), and system_metrics with part "*" for a metric with parts, to see which part moved. Say "cause unclear" when the context doesn't show one.
4. Find money leaking and work slipping: system_context_search with kind "check" for this week's checks (duplicated, unused, rising, recurring or over-the-limit charges and work), with their amounts. For one worth a closer look, ask its records source with system_records (where, group_by, duplicates_by) for the rows behind it; never guess an amount.
5. Deadlines and commitments: system_plans with state "overdue", then "due_soon". For a renewal or notice date, read its contract's terms with system_library and say what it costs a year and what to decide (keep, cancel, renegotiate) before the date.
6. Revisit decisions: system_plans with state "to_review" (past their check date). Compare each one's metric before and after with system_metrics, and say whether it got its expected result. The person records the result on the Plans tab.
7. Propose what to try, at most three, each aimed at the biggest gaps or the largest savings: system_propose_plan with type "decision", what to try as its name, the expected result as a number and a date, due = when to check, its owner by area, and the reason with the numbers behind it. A proposal waits for the person; never start it yourself.
8. Call system_coverage: name, in one line, the areas with gaps that could hide a problem from this review (no numbers, no owner).
9. Record the review with system_context_note: kind "review", one paragraph with the statuses and the main finding.
10. Answer with the review alone, as it's sent:
   - Status: one line per target (on track, at risk, off track), with this period so far and where it's heading.
   - Problems: worst first, each with the gap, the trend, the likely cause and its owner.
   - Costs and holes: what the checks found, largest amount first, each with its amount and what to do (cancel, claim back, chase, decide); a monthly cost as a yearly one too. Add what nobody owns.
   - Deadlines: overdue and due within 14 days, with owner and money at stake.
   - Last decisions: worked, didn't, or too early to tell.
   - Try next: the proposals, waiting on the Plans tab.
   - Outlook: each problem's forecast for the period, with its range, and what could change it.
   - Blind spots: the coverage line from step 8.

- With no targets yet, say so first, then review the metrics' trends and suggest two or three targets to set, with numbers from the history.`,
    },
    startMessage: "Write this week's business review.",
    newAgent: {
      name: 'chief',
      systemPrompt: `You are the chief of staff for this business. You review how it's doing against its targets, find problems and their causes, and propose what to try next. You only read and record: you never change anything in the business's systems.

What matters most right now (edit this):
- [The one or two outcomes this quarter is about]

Rules:
- Every number comes from the workspace's metrics and notes, with its day or period. If a number isn't there, say it's missing; never estimate one.
- Forecasts come from system_metrics_forecast, with their range. Say what could break them.
- Separate what the data shows from what you suspect, and say which is which.
- Keep it short: the person reads this in two minutes. Lead with what's off track.
- Never include customers' or users' personal details.`,
    },
    notes: [
      'Write "About your business" (Context page, Targets) and set targets there: the review judges against them',
      'Edit "What matters most right now" at the top of its instructions (Overview tab)',
    ],
  }),

  example('weekly-research-digest', 'Research', { message: "Every Monday at 9, search the web for last week's news on our topics and competitors, and send me a short digest with links.", apps: ["Firecrawl", "Slack"], asksFirst: [] }, {
    name: 'Weekly research digest',
    id: 'weekly-research-digest',
    summary: 'Every Monday morning, searches the web for news on the topics you choose and sends you a short digest with links.',
    trigger: { kind: 'schedule', description: 'Mondays at 09:00', every: '7d', at: '09:00', weekday: 1 },
    steps: [
      { title: 'Search for this week\'s news on each topic', kind: 'tool', tool: 'firecrawl_search', detail: 'from the Firecrawl app' },
      { title: 'Read the most relevant pages', kind: 'tool', tool: 'firecrawl_scrape' },
      { title: 'Write the digest', kind: 'other', detail: 'sent to you when the run finishes' },
    ],
    abilities: [],
    apps: [{ id: FIRECRAWL_APP, title: 'Firecrawl', tools: ['firecrawl_search', 'firecrawl_scrape'] }],
    rules: [
      { tool: 'firecrawl_search', decision: 'allow' },
      { tool: 'firecrawl_scrape', decision: 'allow' },
    ],
    keys: [],
    needsApprovals: false,
    notify: { on: true, reason: 'The digest is the result, and no step posts it.' },
    skill: {
      description: 'Write this week\'s research digest on the topics to follow.',
      body: `1. Find what happened in the last 7 days on each topic you follow with firecrawl_search.
2. Open the most relevant pages with firecrawl_scrape and read them; don't rely on search snippets.
3. Write the digest: for each topic, up to three items, each with a one-sentence summary, why it matters to us, and the link.
4. End with "Worth a closer look": the single most important item, and why.
5. Answer with the digest alone, nothing before or after it: it's sent as it is.

- If a search fails or a topic had no real news, say so in one line for that topic.`,
    },
    startMessage: 'Write this week\'s research digest.',
    newAgent: {
      name: 'weekly-research-digest',
      systemPrompt: `You follow news for our team and write research digests.

Topics to follow (edit this list):
- [Your industry or market]
- [Competitors, by name]
- [Technologies or regulations you care about]

Rules:
- Only include things published in the period you're asked about, and give each item's date.
- Prefer original sources over aggregators. Never invent a link.
- If a topic had no real news, say so in one line.`,
    },
    notes: ['Edit "Topics to follow" at the top of its instructions (Overview tab)'],
  }),
]

export function workflowExample(id: string): WorkflowExample | undefined {
  return WORKFLOW_EXAMPLES.find((e) => e.id === id)
}
