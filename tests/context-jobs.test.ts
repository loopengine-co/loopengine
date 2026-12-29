import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { acceptJob, addJobCorrectionRule, answerJobQuestion, automateNext, clearAgentFromJobs, clearSkillFromJobs, createJob, getJob, jobInstructions, jobReadiness, normalizeSkillId, perWeek, readJobs, setJobAgent, setJobProposal, settleProposedSteps, skillIdForJob, updateJob } from '../core/context/jobs.js'
import { createDoc } from '../core/context/library.js'
import { ContextError, parseModelJson } from '../core/context/lists.js'
import { buildAgentDialogBody, buildAgentDialogHtml } from '../web/build-agent-dialog.js'
import { agentsConfigPageHtml } from '../web/agents-config-page.js'
import { interviewPageHtml } from '../web/interview-page.js'
import { draftJobFromExamples, JOB_DRAFT_PROMPT, JOB_TOOLS_PROMPT } from '../core/context/job-draft.js'
import { OTHER_BUILT_IN_TOOLS, PLANNABLE_BUILT_IN_TOOLS } from '../core/system-tools/built-in-list.js'
import { suggestJobsFromRuns } from '../core/context/job-runs.js'
import { FileAgentRunStore, setAgentRunStore, getAgentRunStore, type AgentRun } from '../core/agent-runs.js'
import { readScope, writeScopeApps, writeScopeRules } from '../core/context/space-scope.js'
import { suggestJobsFromText } from '../core/context/job-suggest.js'
import type { ModelCall } from '../core/run-agent.js'
import { FileMemoryStore, rememberMemory, setMemoryStore } from '../core/memory.js'
import { createContextRoutes } from '../web/http/context-routes.js'
import { contextPageHtml } from '../web/context-page.js'

function mockReq(method: string, url: string, body?: unknown): IncomingMessage {
  const raw = body === undefined ? '' : JSON.stringify(body)
  const req = Readable.from(raw ? [Buffer.from(raw)] : []) as unknown as IncomingMessage
  req.method = method
  req.url = url
  req.headers = { 'content-type': 'application/json', accept: 'application/json' }
  return req
}

function mockRes(): { res: ServerResponse; status: () => number; json: () => Record<string, unknown> } {
  let code = 200
  let raw = ''
  const res = {
    writeHead(s: number) {
      code = s
      return this
    },
    end(chunk?: string | Buffer) {
      if (chunk) raw += chunk.toString()
      return this
    },
  } as unknown as ServerResponse
  return { res, status: () => code, json: () => JSON.parse(raw || '{}') as Record<string, unknown> }
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c)))
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
}

const textModel = (text: string): ModelCall => async () => ({ stopReason: 'end_turn', content: [{ type: 'text', text }] })

let dir = ''
let prevSched: string | undefined
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'le-jobs-'))
  prevSched = process.env.LOOPENGINE_SCHEDULER_DIR
  process.env.LOOPENGINE_SCHEDULER_DIR = dir
})
afterEach(() => {
  if (prevSched === undefined) delete process.env.LOOPENGINE_SCHEDULER_DIR
  else process.env.LOOPENGINE_SCHEDULER_DIR = prevSched
  rmSync(dir, { recursive: true, force: true })
})

describe('a space’s jobs', () => {
  it('keeps each job in its space, cleaned, and edits only what it is given', () => {
    const refunds = createJob({ space: 'shop', name: '  Process refund requests ', volume: { count: 8, per: 'day' }, steps: ['Find the order', '', 'Refund it'], rules: ['Never refund twice', { text: 'Ask Lisa over $200', from: 'correction' }], handoffs: [{ when: 'Over $200' }], apps: ['shopify', 'shopify', 'gmail'] })
    expect(refunds.name).toBe('Process refund requests')
    expect(refunds.space).toBe('shop')
    expect(refunds.steps).toEqual(['Find the order', 'Refund it'])
    expect(refunds.rules).toEqual([{ text: 'Never refund twice' }, { text: 'Ask Lisa over $200', from: 'correction' }])
    expect(refunds.handoffs).toEqual([{ when: 'Over $200', to: 'a person' }])
    expect(refunds.apps).toEqual(['shopify', 'gmail'])
    createJob({ name: 'Weekly sales summary' })
    expect(readJobs('shop').map((j) => j.name)).toEqual(['Process refund requests'])
    expect(readJobs('default').map((j) => j.name)).toEqual(['Weekly sales summary'])

    const edited = updateJob(refunds.id, { doneBy: 'Lisa' })
    expect(edited.doneBy).toBe('Lisa')
    expect(edited.steps).toEqual(['Find the order', 'Refund it'])
    expect(edited.space).toBe('shop')
    expect(() => createJob({ name: '  ' })).toThrow(/needs a name/)
  })

  it('picks the job to automate next: described, with an example, its apps ready, and most frequent', () => {
    const ready = new Set(['gmail', 'shopify'])
    const often = createJob({ name: 'Answer order-status emails', volume: { count: 40, per: 'day' }, steps: ['Look it up'], examples: [{ input: 'Where is #1?' }], apps: ['gmail'] })
    const rare = createJob({ name: 'Process refunds', volume: { count: 8, per: 'week' }, steps: ['Refund'], examples: [{ input: 'Refund #2' }], apps: ['shopify'] })
    createJob({ name: 'Chase stuck orders', volume: { count: 100, per: 'day' } })
    createJob({ name: 'Post in Slack', volume: { count: 50, per: 'day' }, steps: ['Post'], examples: [{ input: 'x' }], apps: ['slack'] })
    expect(perWeek({ count: 40, per: 'day' })).toBe(200)
    expect(jobReadiness(getJob(often.id)!, ready).ready).toBe(true)
    expect(jobReadiness(readJobs().find((j) => j.name === 'Post in Slack')!, ready).appsMissing).toEqual(['slack'])
    expect(automateNext(readJobs(), ready)?.id).toBe(often.id)
    // One with an agent already is done; a suggestion isn't on the list yet.
    updateJob(often.id, {})
    const withAgent = readJobs().map((j) => (j.id === often.id ? { ...j, agent: 'order-status' } : j))
    expect(automateNext(withAgent, ready)?.id).toBe(rare.id)
  })

  it('turns a job into the Skill body instructions its agent starts with, including result, usual steps, and attached documents', () => {
    const doc = createDoc({ title: 'Refund Policy', text: 'Never refund twice.' })
    const j = createJob({
      name: 'Process refunds',
      result: 'The customer gets a correct refund, or a clear reason why not.',
      steps: ['Find the order', 'Refund it'],
      rules: ['Never refund twice'],
      handoffs: [{ when: 'Over $200', to: 'Lisa' }],
      docs: [doc.id, 'doc_missing'],
    })
    const text = jobInstructions(j, ['Warm and plain'])
    expect(text).toContain('Result (what should be true when this job is done):\nThe customer gets a correct refund, or a clear reason why not.')
    expect(text).toContain('How it is normally done:\nThese steps are a guide. If one doesn\'t fit, find another way to reach the result within the rules. If you still can\'t, ask a person — or if running unattended, report clearly what blocked you.\n1. Find the order\n2. Refund it')
    expect(text.indexOf('Result (')).toBeLessThan(text.indexOf('How it is normally done:'))
    expect(text).toContain(`Reference documents (read with system_context_documents using the document id):\n- Refund Policy (${doc.id})`)
    expect(text).not.toContain('doc_missing')
    expect(text).toContain('- Warm and plain')
    expect(text).toContain('- Never refund twice')
    expect(text).toContain('Over $200 → Lisa')

    // Result alone (steps optional) is ready and instructs the agent to work out the steps
    const resultOnly = createJob({
      name: 'Answer shipping inquiries',
      result: 'The customer knows where their package is, or a person takes over if tracking is missing.',
    })
    expect(jobReadiness(resultOnly, new Set())).toEqual({ described: true, examples: 0, appsMissing: [], ready: true })
    const resultOnlyText = jobInstructions(resultOnly)
    expect(resultOnlyText).toContain('Result (what should be true when this job is done):')
    expect(resultOnlyText).toContain('Work out the steps needed to reach this result within the rules.')
    expect(resultOnlyText).not.toContain('How it is normally done:')
  })

  it('tracks skill on setJobAgent and records deduplicated correction rules on the matching job', () => {
    const main = createJob({ name: 'Answer order-status emails', steps: ['Look up order'] })
    const addr = createJob({ name: 'Change a shipping address', steps: ['Check dispatch'] })
    setJobAgent(main.id, 'support')
    setJobAgent(addr.id, 'support', 'change-a-shipping-address')
    expect(getJob(addr.id)?.skill).toBe('change-a-shipping-address')
    expect(updateJob(addr.id, { doneBy: 'Marco' }).skill).toBe('change-a-shipping-address')

    // Teaching with a matching skill targets that exact job (not the main job), and deduplicates
    addJobCorrectionRule('support', 'Verify ZIP code first', 'change-a-shipping-address')
    addJobCorrectionRule('support', 'verify zip code first', 'change-a-shipping-address')
    expect(getJob(addr.id)?.rules).toEqual([{ text: 'Verify ZIP code first', from: 'correction' }])
    expect(getJob(main.id)?.rules).toEqual([])

    // Teaching without a skill targets the agent's primary (skill-less) job
    addJobCorrectionRule('support', 'Include carrier tracking link')
    expect(getJob(main.id)?.rules).toEqual([{ text: 'Include carrier tracking link', from: 'correction' }])

    // Clearing the agent clears skill too
    expect(setJobAgent(addr.id, undefined).skill).toBeUndefined()

    // clearSkillFromJobs unlinks only the job matching (agent, skill)
    setJobAgent(addr.id, 'support', 'change-a-shipping-address')
    expect(clearSkillFromJobs('support', 'change-a-shipping-address')).toBe(1)
    expect(getJob(addr.id)?.agent).toBeUndefined()
    expect(getJob(addr.id)?.skill).toBeUndefined()
    expect(getJob(main.id)?.agent).toBe('support')

    // clearAgentFromJobs unlinks every job owned by a deleted agent
    setJobAgent(addr.id, 'support', 'change-a-shipping-address')
    expect(clearAgentFromJobs('support')).toBe(2)
    expect(getJob(main.id)?.agent).toBeUndefined()
    expect(getJob(addr.id)?.agent).toBeUndefined()
    expect(getJob(addr.id)?.skill).toBeUndefined()
  })

  it('parses fenced or prose-wrapped model JSON and rejects malformed output with ContextError', () => {
    expect(parseModelJson('Here {not json} you go:\n```json\n{"jobs":[{"name":"Refunds"}]}\n```', 'bad')).toEqual({ jobs: [{ name: 'Refunds' }] })
    expect(parseModelJson('Note {x}: {"steps":["Step 1"],"questions":[]} done {y}', 'bad')).toEqual({ steps: ['Step 1'], questions: [] })
    expect(() => parseModelJson('Sorry, I cannot help with that.', 'bad draft')).toThrow(ContextError)
    expect(() => parseModelJson('{broken json', 'bad draft')).toThrow('bad draft')
  })
})

describe('a space’s scope', () => {
  it('keeps rules and picked apps per space', () => {
    writeScopeRules('shop', ['Never promise EU dates', '', 'Warm and plain'])
    writeScopeApps('shop', [{ appName: 'shopify', reads: 'orders', changes: 'refunds' }, 'gmail', 'gmail'])
    expect(readScope('shop')).toEqual({ rules: ['Never promise EU dates', 'Warm and plain'], apps: [{ appName: 'shopify', reads: 'orders', changes: 'refunds' }, { appName: 'gmail' }] })
    expect(readScope('default')).toEqual({ rules: [], apps: [] })
  })
})

describe('suggested jobs from pasted emails', () => {
  it('saves each job the model names as a suggestion in the space, skipping ones already listed', async () => {
    createJob({ space: 'shop', name: 'Process refund requests' })
    const reply = JSON.stringify({ jobs: [
      { name: 'Process refund requests', reason: 'already there' },
      { name: 'Answer product-care questions', count: 4, per: 'week', reason: '4 of 12 ask about care', examples: [{ input: 'Is it oven-safe?' }] },
    ] })
    const made = await suggestJobsFromText(textModel(`Here you go: ${reply}`), 'Customer: is the bowl oven-safe? Customer: dishwasher? Customer: refund please for #12.', 'shop')
    expect(made.map((j) => j.name)).toEqual(['Answer product-care questions'])
    expect(made[0]!.draft).toEqual({ by: 'Context Builder', reason: '4 of 12 ask about care' })
    expect(made[0]!.volume).toEqual({ count: 4, per: 'week' })
    expect(made[0]!.examples).toEqual([{ input: 'Is it oven-safe?' }])
    expect(readJobs('shop').filter((j) => j.draft)).toHaveLength(1)
    expect(acceptJob(made[0]!.id).draft).toBeUndefined()
    await expect(suggestJobsFromText(textModel('{}'), 'too short', 'shop')).rejects.toThrow(/paste a few/)
  })
})

describe('the scope and job routes', () => {
  it('serve a space’s scope, and add, edit, accept and remove its jobs', async () => {
    const routes = createContextRoutes({
      readJsonBody: readJson,
      secretsProtected: false,
      setSecret: async () => {},
      unsetSecret: async () => {},
      agents: () => [{ name: 'order-status', context: undefined }],
    })
    const call = async (method: string, url: string, body?: unknown) => {
      const r = mockRes()
      const handled = await routes.handleContextRoute(mockReq(method, url, body), r.res, url.split('?')[0]!)
      expect(handled).toBe(true)
      return r
    }
    const created = await call('POST', '/context/jobs', { space: 'shop', name: 'Process refunds', steps: ['Refund'], examples: [{ input: 'Refund #2' }] })
    expect(created.status()).toBe(201)
    const id = (created.json().job as { id: string }).id
    const doc = createDoc({ space: 'shop', title: 'Refund Policy', type: 'policy', text: '30-day refunds.' })
    updateJob(id, { docs: [doc.id] })
    await call('PUT', '/context/scope/rules', { space: 'shop', rules: ['Warm and plain'] })

    const scope = (await call('GET', '/context/scope?space=shop')).json()
    expect(scope.rules).toEqual(['Warm and plain'])
    expect((scope.jobs as { id: string; readiness: { ready: boolean } }[]).map((j) => [j.id, j.readiness.ready])).toEqual([[id, true]])
    expect(scope.documents).toEqual([expect.objectContaining({ id: doc.id, title: 'Refund Policy', chars: 15 })])
    expect(scope.automateNext).toBe(id)
    expect(scope.canSuggest).toBe(false)
    expect((await call('GET', '/context/scope?space=default')).json().jobs).toEqual([])

    // Deleting a Space document detaches it from jobs cleanly
    expect((await call('DELETE', `/context/library/${doc.id}`)).status()).toBe(200)
    expect(getJob(id)?.docs).toEqual([])

    // Flags deleted/missing agents on scope and supports POST /context/jobs/:id/unlink
    setJobAgent(id, 'deleted-bot', 'refunds')
    const flagged = (await call('GET', '/context/scope?space=shop')).json().jobs as { id: string; agentMissing?: boolean }[]
    expect(flagged[0]?.agentMissing).toBe(true)
    const unlinked = await call('POST', `/context/jobs/${id}/unlink`)
    expect(unlinked.status()).toBe(200)
    expect((unlinked.json().job as { agent?: string; skill?: string }).agent).toBeUndefined()
    expect((unlinked.json().job as { agent?: string; skill?: string }).skill).toBeUndefined()

    const edited = await call('PUT', `/context/jobs/${id}`, { doneBy: 'Lisa', agent: 'sneaky', space: 'default' })
    expect(edited.json().job).toMatchObject({ doneBy: 'Lisa', space: 'shop' })
    expect((edited.json().job as { agent?: string }).agent).toBeUndefined()

    const suggest = await call('POST', '/context/jobs/suggest', { space: 'shop', text: 'x'.repeat(50) })
    expect(suggest.status()).toBe(400)

    // Malformed LLM JSON returns 400 (ContextError) instead of crashing with HTTP 500
    const badModelRoutes = createContextRoutes({
      readJsonBody: readJson,
      contextModel: () => textModel('not valid { json at all'),
    })
    const badSug = mockRes()
    await badModelRoutes.handleContextRoute(mockReq('POST', '/context/jobs/suggest', { space: 'shop', text: 'x'.repeat(60) }), badSug.res, '/context/jobs/suggest')
    expect(badSug.status()).toBe(400)
    const badDraft = mockRes()
    await badModelRoutes.handleContextRoute(mockReq('POST', `/context/jobs/${id}/draft`), badDraft.res, `/context/jobs/${id}/draft`)
    expect(badDraft.status()).toBe(400)

    expect((await call('DELETE', `/context/jobs/${id}`)).json()).toEqual({ deleted: true })
    expect((await call('PUT', `/context/jobs/${id}`, { name: 'x' })).status()).toBe(404)
    expect(await routes.handleContextRoute(mockReq('GET', '/context/access'), mockRes().res, '/context/access')).toBe(false)
  })
})

describe('the Context page', () => {
  it('parses, and shows a space’s apps, work and suggested jobs', () => {
    for (const s of [...contextPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)) expect(() => new Function(s)).not.toThrow()
    for (const snippet of ['data-le-page="context"', 'id="cxSpacePill"', 'What this space covers', 'Apps in this space', 'Work in this space', 'Documents in this space', 'id="cx-sec-memory"', 'Automate next', 'Suggested jobs', 'Ready to automate', '/context/scope', '/context/jobs/suggest', 'id="cx-result-card"', 'What should be true when it', '<h2>How you normally do it</h2>', 'Ask a person', 'jobId: j.id', 'j.skill', 'data-unlink', 'Preview', 'Draft steps with AI', 'Suggest tools with AI', 'Needs result or steps', 'cxJobSummary', 'cxFSummary', 'cxResult']) {
      expect(contextPageHtml).toContain(snippet)
    }
    expect(contextPageHtml).not.toContain('<h2>More detail</h2>')
    // One flat page, not split into context and jobs.
    expect(contextPageHtml).toContain('bannerHtml() + aboutHtml() + nextHtml() + appsHtml() + workHtml() + spaceDocsHtml() + spaceMemoryHtml() + suggestionsHtml()')
    expect(contextPageHtml).not.toContain('id="cx-part-')
    for (const gone of ['data-view="memory"', 'data-view="data"', 'data-view="plans"', 'id="cxBuilder"', '/radar', 'data-doc-sens', 'cxDocSens', 'cxFCount', 'cxFDoneBy', 'cxFStarts', 'Write the steps first', 'Needs description']) expect(contextPageHtml).not.toContain(gone)
    expect(agentsConfigPageHtml).not.toContain('agentContextAccessCard')
    expect(agentsConfigPageHtml).not.toContain('/context/access')

    // Build dialog refreshes Space apps on every open, uses 2 steps (no Step 3 dry-run tests prompt), keeps short whole-word slugs, and Interview page script compiles cleanly
    expect(() => new Function(buildAgentDialogBody)).not.toThrow()
    expect(buildAgentDialogBody).not.toContain('appsLoadedFor === sp')
    expect(buildAgentDialogHtml).toContain('Step 1 of 2')
    expect(buildAgentDialogHtml).not.toContain('data-ba-pane="3"')
    expect(buildAgentDialogHtml).not.toContain('id="baTests"')
    expect(buildAgentDialogBody).toContain('SLUG_STOP')
    expect(contextPageHtml).toContain('var isShortTitle = rawName.length > 0 && rawName.length <= 30 && wordCount <= 4;')
    expect(contextPageHtml).toContain('You are a focused operations agent.')
    expect(contextPageHtml).toContain('<button type="button" class="cx-link" data-edit="facts">Edit</button>')
    for (const s of [...interviewPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)) expect(() => new Function(s)).not.toThrow()
    expect(interviewPageHtml).toContain('/config?section=models')
  })
})

describe('a job drafted from its examples', () => {
  it('saves drafted steps and questions; using the steps and answering a question change the job', async () => {
    const j = createJob({ name: 'Change a shipping address', examples: [{ input: 'Typo in my street on #4512' }, { input: 'Send #4498 to my new flat' }] })
    const reply = JSON.stringify({
      steps: ['Find the order in Shopify', 'Check it has not shipped', 'Update the address', 'Confirm to the customer'],
      questions: [
        { question: 'What if it has already shipped?', options: [{ label: 'Hand it to Marco', handoff: { when: 'It has already shipped', to: 'Marco' } }, { label: 'Say it is too late', rule: 'If it has shipped, say it is too late.' }] },
        { question: 'Only one option, so dropped', options: [{ label: 'x', rule: 'x' }] },
      ],
    })
    const drafted = await draftJobFromExamples(textModel(reply), j.id)
    expect(drafted.proposal?.steps).toHaveLength(4)
    expect(drafted.proposal?.questions.map((q) => q.question)).toEqual(['What if it has already shipped?'])
    expect(drafted.steps).toEqual([])

    expect(settleProposedSteps(j.id, true).steps).toEqual(['Find the order in Shopify', 'Check it has not shipped', 'Update the address', 'Confirm to the customer'])
    const answered = answerJobQuestion(j.id, 0, { option: 0 })
    expect(answered.handoffs).toEqual([{ when: 'It has already shipped', to: 'Marco' }])
    expect(answered.proposal).toBeUndefined()

    const k = createJob({ name: 'Other', examples: [{ input: 'x' }] })
    await draftJobFromExamples(textModel(reply), k.id)
    expect(answerJobQuestion(k.id, 0, { text: 'Ask me first, always' }).rules).toEqual([{ text: 'Ask me first, always' }])

    // Works with 0 examples using job title & optional description; result or steps make it ready
    const titleAndDesc = createJob({ name: 'Triage support refunds', summary: 'Check order eligibility against return policy and refund under $50.' })
    expect(jobReadiness(titleAndDesc, new Set()).described).toBe(false)
    expect(jobReadiness(titleAndDesc, new Set()).ready).toBe(false)
    const replyWithResult = JSON.stringify({
      result: 'Eligible refunds under $50 are issued, and ineligible requests get a clear reason why not.',
      steps: ['Find the order in Shopify', 'Check it has not shipped', 'Update the address', 'Confirm to the customer'],
      questions: [],
    })
    const draftedNoEx = await draftJobFromExamples(textModel(replyWithResult), titleAndDesc.id)
    expect(draftedNoEx.proposal?.result).toBe('Eligible refunds under $50 are issued, and ineligible requests get a clear reason why not.')
    expect(draftedNoEx.proposal?.steps).toHaveLength(4)
    const settled = settleProposedSteps(titleAndDesc.id, true)
    expect(settled.result).toBe('Eligible refunds under $50 are issued, and ineligible requests get a clear reason why not.')
    expect(settled.proposal).toBeUndefined()
    expect(jobReadiness(settled, new Set()).ready).toBe(true)

    // When the person already wrote a result, drafting missing steps keeps their result and feeds it to the model
    const withOwnResult = createJob({ name: 'Refunds', result: 'Customer gets a refund or clear explanation.' })
    let seenPrompt = ''
    const spy: ModelCall = async (msgs) => {
      seenPrompt = String(msgs[0]?.content ?? '')
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ result: 'AI replacement', steps: ['Find order', 'Issue refund'], questions: [] }) }] }
    }
    const draftedStepsOnly = await draftJobFromExamples(spy, withOwnResult.id)
    expect(seenPrompt).toContain("Result (what should be true when it's done): Customer gets a refund or clear explanation.")
    expect(draftedStepsOnly.proposal?.result).toBeUndefined()
    expect(draftedStepsOnly.proposal?.steps).toEqual(['Find order', 'Issue refund'])
  })

  it('recommends only validated minimal tools from connected apps and adopts them when accepting drafted steps', async () => {
    const job = createJob({
      name: 'Daily GitHub summary to ClickUp',
      summary: 'Review today commits and PRs in GitHub and message Evan Yan in ClickUp chat.',
    })
    const catalog = [
      {
        appName: 'mcp-github',
        title: 'GitHub',
        tools: [
          { remote: 'list_commits', name: 'github_list_commits', decision: 'allow' as const },
          { remote: 'list_pull_requests', name: 'github_list_pull_requests', decision: 'allow' as const },
          { remote: 'delete_repo', name: 'github_delete_repo', decision: 'ask' as const },
        ],
      },
      {
        appName: 'mcp-clickup',
        title: 'ClickUp',
        tools: [
          { remote: 'find_member_by_name', name: 'clickup_find_member_by_name', decision: 'allow' as const },
          { remote: 'send_chat_message', name: 'clickup_send_chat_message', decision: 'ask' as const },
          { remote: 'delete_task', name: 'clickup_delete_task', decision: 'ask' as const },
        ],
      },
    ]
    let promptSeen = ''
    const model: ModelCall = async (messages) => {
      promptSeen = String(messages[0]?.content ?? '')
      return {
        stop_reason: 'end_turn',
        content: [{
          type: 'text',
          text: JSON.stringify({
            skillId: 'daily-github-summary',
            steps: ['List today commits and merged PRs in GitHub.', 'Find Evan Yan and send summary in ClickUp chat.'],
            tools: {
              'mcp-github': ['list_commits', 'github_list_pull_requests', 'hallucinated_tool'],
              ClickUp: ['find_member_by_name', 'clickup_send_chat_message'],
              'fake-app': ['do_magic'],
            },
            questions: [],
          }),
        }],
      }
    }

    const drafted = await draftJobFromExamples(model, job.id, catalog)
    expect(promptSeen).toContain('mcp-github (GitHub): list_commits [read], list_pull_requests [read], delete_repo [ask]')
    expect(promptSeen).toContain('mcp-clickup (ClickUp): find_member_by_name [read], send_chat_message [ask], delete_task [ask]')
    // Validated & normalized to remote names; hallucinated tools & fake apps dropped
    expect(drafted.proposal?.tools).toEqual({
      'mcp-github': ['list_commits', 'list_pull_requests'],
      'mcp-clickup': ['find_member_by_name', 'send_chat_message'],
    })

    expect(drafted.proposal?.skillId).toBe('daily-github-summary')

    const used = settleProposedSteps(job.id, true)
    expect(used.skillId).toBe('daily-github-summary')
    expect(used.steps).toHaveLength(2)
    expect(used.apps).toEqual(['mcp-github', 'mcp-clickup'])
    expect(used.tools).toEqual({
      'mcp-github': ['list_commits', 'list_pull_requests'],
      'mcp-clickup': ['find_member_by_name', 'send_chat_message'],
    })
    expect(used.proposal).toBeUndefined()

    // Removing an app from `apps` prunes its entry from `tools`
    const pruned = updateJob(job.id, { apps: ['mcp-github'] })
    expect(pruned.tools).toEqual({ 'mcp-github': ['list_commits', 'list_pull_requests'] })

    // Re-drafting tools on a job that already has steps proposes tools without overwriting steps
    const cleared = updateJob(job.id, { apps: ['mcp-github', 'mcp-clickup'], tools: undefined })
    expect(cleared.tools).toBeUndefined()
    const toolOnlyDraft = await draftJobFromExamples(model, job.id, catalog)
    expect(toolOnlyDraft.proposal?.steps).toEqual([])
    expect(toolOnlyDraft.proposal?.tools).toEqual({
      'mcp-github': ['list_commits', 'list_pull_requests'],
      'mcp-clickup': ['find_member_by_name', 'send_chat_message'],
    })
    const acceptedToolsOnly = settleProposedSteps(job.id, true)
    expect(acceptedToolsOnly.steps).toHaveLength(2)
    expect(acceptedToolsOnly.tools).toEqual({
      'mcp-github': ['list_commits', 'list_pull_requests'],
      'mcp-clickup': ['find_member_by_name', 'send_chat_message'],
    })

    // Works with mode: 'tools' (recommends minimal tools & clarifying questions without forcing filler steps)
    const goalOnly = createJob({ name: 'Summarize today GitHub commits and message Evan Yan in ClickUp' })
    expect(jobReadiness(goalOnly, new Set()).described).toBe(false)
    expect(jobReadiness(goalOnly, new Set()).ready).toBe(false)
    const toolsOnly = await draftJobFromExamples(model, goalOnly.id, catalog, { mode: 'tools' })
    expect(toolsOnly.proposal?.steps).toEqual([])
    expect(toolsOnly.proposal?.tools).toEqual({
      'mcp-github': ['list_commits', 'list_pull_requests'],
      'mcp-clickup': ['find_member_by_name', 'send_chat_message'],
    })
    expect(JOB_DRAFT_PROMPT).toContain('identity or container discovery tool')
    expect(JOB_DRAFT_PROMPT).toContain('Prefer direct scoped listing tools over broad unscoped global search tools')
    expect(JOB_DRAFT_PROMPT).not.toContain('github')
  })

  // Told only about the connected apps, the model wrote ClickUp steps for a
  // job about the space's own agent runs.
  it.each(['all', 'tools'] as const)('is drafted knowing what agents can do without an app, and to pick sources by what the job is about (%s)', async (mode) => {
    const job = createJob({ name: "Report what this space's agent run yesterday, what's failed" })
    const catalog = [{ appName: 'mcp-clickup', title: 'ClickUp', tools: [{ remote: 'filter_tasks', decision: 'allow' as const }] }]
    let message = ''
    let prompt = ''
    const model: ModelCall = async (messages, system) => {
      message = String(messages[0]?.content ?? '')
      prompt = String(system)
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ steps: ['Use system_agent_runs for yesterday'], tools: { system_agent_runs: ['system_agent_runs'] }, questions: [] }) }] }
    }
    const drafted = await draftJobFromExamples(model, job.id, catalog, { mode })
    for (const a of PLANNABLE_BUILT_IN_TOOLS) expect(message).toContain(`- ${a.tool}: ${a.what}`)
    expect(message.indexOf('Built-in abilities every agent has')).toBeLessThan(message.indexOf('Available tools by app'))
    expect(prompt).toBe(mode === 'tools' ? JOB_TOOLS_PROMPT : JOB_DRAFT_PROMPT)
    expect(prompt).toContain('An app being connected is no reason to use it')
    // A built-in tool isn't an app's: naming it under tools adds nothing to the job.
    expect(drafted.proposal?.tools).toBeUndefined()
  })

  it('knows every built-in tool: a new one is listed for planning or left out on purpose', () => {
    const dir = path.join(process.cwd(), 'core/system-tools')
    const names = readdirSync(dir).flatMap((f) => [...readFileSync(path.join(dir, f), 'utf8').matchAll(/^\s*name: '(system_\w+)'/gm)].map((m) => m[1]!))
    const listed = PLANNABLE_BUILT_IN_TOOLS.map((a) => a.tool)
    expect(names.length).toBeGreaterThan(5)
    expect(names.filter((n) => !listed.includes(n) && !OTHER_BUILT_IN_TOOLS.includes(n))).toEqual([])
    expect(listed.filter((n) => !names.includes(n))).toEqual([])
  })

  it('regenerates fresh replacement steps with replaceSteps: true, replacing old tools/apps and adopting the new skillId', async () => {
    const job = createJob({
      name: 'Old vague title',
      skillId: 'old-vague-skill',
      apps: ['mcp-legacy', 'mcp-github'],
      tools: {
        'mcp-legacy': ['legacy_export'],
        'mcp-github': ['search_issues'],
      },
      steps: ['Old step 1', 'Old step 2'],
    })
    updateJob(job.id, {
      name: 'Summarize daily merged pull requests and DM team lead',
      summary: 'Check loopengine-co/loopengine only, skip draft PRs, and message Evan Yan in ClickUp.',
    })
    const catalog = [
      {
        appName: 'mcp-github',
        title: 'GitHub',
        tools: [
          { remote: 'list_pull_requests', decision: 'allow' as const },
          { remote: 'search_issues', decision: 'allow' as const },
        ],
      },
      {
        appName: 'mcp-legacy',
        title: 'Legacy',
        tools: [{ remote: 'legacy_export', decision: 'allow' as const }],
      },
    ]
    let seenPrompt = ''
    const model: ModelCall = async (messages) => {
      seenPrompt = String(messages[0]?.content ?? '')
      return {
        stop_reason: 'end_turn',
        content: [{
          type: 'text',
          text: JSON.stringify({
            skillId: 'daily-pr-summary',
            steps: ['List pull requests merged today.', 'Summarize highlights with links.', 'DM the team lead.'],
            tools: { 'mcp-github': ['list_pull_requests'] },
            questions: [],
          }),
        }],
      }
    }

    const redrafted = await draftJobFromExamples(model, job.id, catalog, { replaceSteps: true })
    // Does not feed old unwanted steps back as instructions to preserve; feeds BOTH title and description
    expect(seenPrompt).not.toContain('Old step 1')
    expect(seenPrompt).toContain('Job title: Summarize daily merged pull requests and DM team lead')
    expect(seenPrompt).toContain('Job description: Check loopengine-co/loopengine only, skip draft PRs, and message Evan Yan in ClickUp.')
    // Preserves current steps, tools & skillId until accepted
    expect(redrafted.steps).toEqual(['Old step 1', 'Old step 2'])
    expect(redrafted.skillId).toBe('old-vague-skill')
    expect(redrafted.apps).toEqual(['mcp-legacy', 'mcp-github'])
    expect(redrafted.proposal?.steps).toEqual(['List pull requests merged today.', 'Summarize highlights with links.', 'DM the team lead.'])
    expect(redrafted.proposal?.tools).toEqual({ 'mcp-github': ['list_pull_requests'] })
    expect(redrafted.proposal?.skillId).toBe('daily-pr-summary')

    const replaced = settleProposedSteps(job.id, true)
    expect(replaced.steps).toEqual(['List pull requests merged today.', 'Summarize highlights with links.', 'DM the team lead.'])
    expect(replaced.apps).toEqual(['mcp-github'])
    expect(replaced.tools).toEqual({ 'mcp-github': ['list_pull_requests'] })
    expect(replaced.skillId).toBe('daily-pr-summary')
    expect(replaced.proposal).toBeUndefined()

    // Bare apps (no tools picked) that were NOT offered to Context Builder stay intact
    // when accepting drafted tools, while offered apps omitted by the draft are dropped.
    const mixedJob = createJob({
      name: 'Mixed bare and catalogued apps',
      apps: ['mcp-github', 'mcp-legacy', 'mcp-two'],
      steps: ['Old step'],
    })
    const mixedDraft = await draftJobFromExamples(model, mixedJob.id, catalog, { replaceSteps: true })
    expect(mixedDraft.proposal?.offeredApps).toEqual(['mcp-github', 'mcp-legacy'])
    const settledMixed = settleProposedSteps(mixedJob.id, true)
    expect(settledMixed.apps).toEqual(['mcp-github', 'mcp-two'])
    expect(settledMixed.tools).toEqual({ 'mcp-github': ['list_pull_requests'] })

    // Without offeredApps on a proposal, a bare app with no tools picked is also kept.
    const bareJob = createJob({
      name: 'Manual proposal with bare app',
      apps: ['mcp-one', 'mcp-two'],
      steps: ['Step 1'],
    })
    setJobProposal(bareJob.id, {
      steps: [],
      tools: { 'mcp-one': ['read_item'] },
      questions: [],
      by: 'Context Builder',
      at: new Date().toISOString(),
    })
    const settledBare = settleProposedSteps(bareJob.id, true)
    expect(settledBare.apps).toEqual(['mcp-one', 'mcp-two'])
    expect(settledBare.tools).toEqual({ 'mcp-one': ['read_item'] })
  })

  it('derives semantic skill IDs from what a job does rather than chopping the first few words', () => {
    expect(skillIdForJob('Change a shipping address')).toBe('change-a-shipping-address')
    expect(skillIdForJob("Summarize what's done in github today and send result to Evan Yan in clickup")).toBe('summarize-github-today')
    expect(skillIdForJob('Search techcrunch and product hunt to find ai related news and start up ideas')).toBe('ai-news-startup-ideas')
    expect(skillIdForJob('Monitor competitor pricing pages to track price drops and email the sales team')).toBe('track-price-drops')
    expect(skillIdForJob('Read support inbox to draft refund replies')).toBe('draft-refund-replies')
    expect(skillIdForJob('Check Jira issues every Friday to summarize sprint progress')).toBe('summarize-sprint-progress')
    expect(skillIdForJob('Long noisy job title', new Set(['daily-github-summary']), 'Daily GitHub Summary')).toBe('daily-github-summary-2')
    expect(normalizeSkillId("  Today's AI Startup Digest!!  ")).toBe('today-ai-startup-digest')
  })

  it('includes Space Memory and Space Documents as reference when drafting job steps', async () => {
    setMemoryStore(new FileMemoryStore(path.join(dir, 'mem')))
    try {
      rememberMemory({ scope: 'space', owner: 'personal', key: 'dates.birthdays', content: 'Mom birthday: May 14 (remind 7d before)', pinned: true, source: 'human' })
      for (const n of [1, 2, 3]) rememberMemory({ scope: 'space', owner: 'personal', content: `Long fact ${n}: ${'x'.repeat(700)}`, pinned: true, source: 'human' })
      rememberMemory({ scope: 'space', owner: 'personal', key: 'old.address', content: 'Unticked old address', pinned: false, source: 'human' })
      rememberMemory({ scope: 'space', owner: 'other-space', key: 'other.secret', content: 'Other space fact', pinned: true, source: 'human' })
      createDoc({ title: 'Family Calendar Guide', space: 'personal', text: 'Send reminders at 8:30 AM.' })
      createDoc({ title: 'Unrelated Finance Policy', space: 'other-space', text: 'Finance only.' })
      const j = createJob({ name: 'Daily important dates reminder', space: 'personal' })

      let seenPrompt = ''
      const spyModel: ModelCall = async (msgs) => {
        seenPrompt = String(msgs[0]?.content ?? '')
        return {
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: JSON.stringify({ skillId: 'important-dates-reminder', steps: ['Check today against saved birthdays in Space memory', 'Send reminder if within 7 days'] }) }],
        }
      }
      await draftJobFromExamples(spyModel, j.id)
      expect(seenPrompt).toContain('Shared Space memory')
      expect(seenPrompt).toContain('[dates.birthdays] Mom birthday: May 14')
      expect(seenPrompt).not.toContain('Other space fact')
      expect(seenPrompt).not.toContain('Unticked old address')
      for (const n of [1, 2, 3]) expect(seenPrompt).toContain(`Long fact ${n}`)
      expect(seenPrompt).toContain('Family Calendar Guide')
      expect(seenPrompt).not.toContain('Unrelated Finance Policy')
    } finally {
      setMemoryStore(undefined)
    }
  })
})

describe('documents read for a job\u2019s steps', () => {
  const reply = JSON.stringify({ steps: ['Find the order', 'Ask a manager above $200'], questions: [] })
  const filler = 'Parking, lunch menus and the office garden.\n'.repeat(300)
  const seeing = (seen: { prompt?: string }): ModelCall => async (msgs) => {
    seen.prompt = String(msgs[0]?.content ?? '')
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: reply }] }
  }

  it('sends the parts that fit and remembers which documents they came from', async () => {
    const policy = createDoc({ title: 'Staff handbook', space: 'shop', text: `${filler}Refunds over $200 need a manager.\n${filler}` })
    createDoc({ title: 'Garden plan', space: 'shop', text: filler })
    createDoc({ title: 'Other refunds', space: 'other', text: 'Refund everything.' })
    const j = createJob({ name: 'Answer refund requests', space: 'shop' })
    const seen: { prompt?: string } = {}
    const drafted = await draftJobFromExamples(seeing(seen), j.id)
    expect(seen.prompt).toContain('Refunds over $200 need a manager.')
    expect(seen.prompt).toContain("Other documents available in this space's Context (searchable via system_context_documents): Garden plan")
    expect(seen.prompt).not.toMatch(/Refund everything|Other refunds/)
    expect(drafted.proposal!.readDocs).toEqual([policy.id])
    expect(drafted.readDocs).toBeUndefined()

    const used = settleProposedSteps(j.id, true)
    expect(used.readDocs).toEqual([policy.id])
    expect(used.proposal?.readDocs).toBeUndefined()
    // An edit keeps them; steps written anew have nothing to do with them.
    expect(updateJob(j.id, { steps: ['Find the order', 'Reply'] }).readDocs).toEqual([policy.id])
    expect(updateJob(j.id, { summary: 'x' }).readDocs).toEqual([policy.id])
    expect(updateJob(j.id, { steps: ['Something else'] }).readDocs).toBeUndefined()
  })

  it('keeps them for a draft edited before it is saved, and drops them with a dismissed draft', async () => {
    const policy = createDoc({ title: 'Refund policy', text: 'Refunds over $200 need a manager.' })
    const edited = createJob({ name: 'Answer refund requests' })
    await draftJobFromExamples(seeing({}), edited.id)
    updateJob(edited.id, { steps: ['Find the order', 'My own step'] })
    expect(settleProposedSteps(edited.id, false).readDocs).toEqual([policy.id])

    const dismissed = createJob({ name: 'Answer refund questions' })
    await draftJobFromExamples(seeing({}), dismissed.id)
    expect(settleProposedSteps(dismissed.id, false).readDocs).toBeUndefined()
  })

  it('cannot be set from outside, and choosing only tools or a model reads just the attached documents', async () => {
    createDoc({ title: 'Refund policy', text: 'Refunds over $200 need a manager.' })
    const j = createJob({ name: 'Answer refund requests' })
    expect(updateJob(j.id, { readDocs: ['doc_1'] } as never).readDocs).toBeUndefined()
    const seen: { prompt?: string } = {}
    await draftJobFromExamples(seeing(seen), j.id, {}, { mode: 'tools' })
    expect(seen.prompt).not.toContain('over $200')
    expect(seen.prompt).toContain('Refund policy')
  })
})

describe('suggested jobs from agents\u2019 runs', () => {
  it('names work several runs handed to a person, from that agent, and remembers the agent once added', async () => {
    const prev = getAgentRunStore()
    setAgentRunStore(new FileAgentRunStore(path.join(dir, 'runs')))
    try {
      const now = Date.now()
      const run = (i: number, input: string): AgentRun => ({
        run_id: `run_${i}`, agent: 'order-status', workflow_id: 'main', session_id: `s${i}`, status: 'done', message: input, params: { input },
        started_at: new Date(now - i * 3600_000).toISOString(), answers: [{ question: 'Can I change the address?', answer: 'Yes', at: new Date(now).toISOString() }],
      }) as AgentRun
      const model = textModel(JSON.stringify({ jobs: [{ agent: 'order-status', name: 'Change a shipping address before dispatch', count: 3, per: 'week', reason: 'order-status handed 3 of these to a person.', requests: [1, 2, 3] }] }))
      await getAgentRunStore().put(run(1, 'Typo in my street name on #4512'))
      await getAgentRunStore().put(run(2, 'Send #4498 to my new flat'))
      expect(await suggestJobsFromRuns(model, [{ name: 'order-status' }], 'shop', now)).toEqual([])
      await getAgentRunStore().put(run(3, 'Ship #4480 to my office'))
      const made = await suggestJobsFromRuns(model, [{ name: 'order-status' }], 'shop', now)
      expect(made.map((j) => j.name)).toEqual(['Change a shipping address before dispatch'])
      expect(made[0]!.draft).toMatchObject({ by: 'order-status', agent: 'order-status' })
      expect(made[0]!.examples).toHaveLength(3)
      expect(made[0]!.examples[0]!.outcome).toContain('asked a person')
      expect(acceptJob(made[0]!.id).fromAgent).toBe('order-status')
    } finally {
      setAgentRunStore(prev)
    }
  })
})

describe('the model Context Builder suggests', () => {
  const models = [
    { provider: 'deepseek', model: 'big', about: 'Careful work', price: { input: 2, output: 8 } },
    { provider: 'deepseek', model: 'small', about: 'Quick work', price: { input: 0.1, output: 0.4 } },
    { provider: 'gemini', model: 'old', about: false as const },
  ]
  const replying = (model: unknown, seen: { message?: string; prompt?: string } = {}): ModelCall => async (messages, system) => {
    seen.message = String(messages[0]!.content)
    seen.prompt = system
    return textModel(JSON.stringify({ steps: ['Read the tickets', 'Post a summary'], tools: {}, questions: [], model }))(messages, system, [])
  }

  it('is drafted with the steps, from the models offered, and survives using them', async () => {
    const seen: { message?: string; prompt?: string } = {}
    const j = createJob({ name: 'Summarize tickets' })
    await draftJobFromExamples(replying({ id: 'deepseek/small', why: 'Only reads and summarizes.' }, seen), j.id, [], { models })
    expect(seen.message).toContain('- deepseek/small: Quick work ($0.1 in, $0.4 out per million tokens)')
    expect(seen.message).not.toContain('gemini/old')
    expect(seen.prompt).toContain('Choose the cheapest one that can do this job well')
    const suggested = { provider: 'deepseek', model: 'small', why: 'Only reads and summarizes.' }
    expect(getJob(j.id)!.suggestedModel).toEqual(suggested)
    expect(settleProposedSteps(j.id, true).suggestedModel).toEqual(suggested)
    // Renaming the job doesn't age it; other steps or tools do.
    expect(updateJob(j.id, { name: 'Summarize open tickets' }).suggestedModel).toEqual(suggested)
    expect(updateJob(j.id, { tools: { shop: ['refund'] } }).suggestedModel).toEqual({ ...suggested, stale: true })
  })

  it('ignores a model that wasn\u2019t offered, and never touches the person\u2019s choice', async () => {
    const j = createJob({ name: 'Summarize tickets', model: { provider: 'deepseek', model: 'big' } })
    for (const id of ['openai/made-up', 'gemini/old', '', 7]) {
      await draftJobFromExamples(replying({ id, why: 'x' }), j.id, [], { models })
      expect(getJob(j.id)!.suggestedModel, String(id)).toBeUndefined()
    }
    await draftJobFromExamples(replying({ id: 'small', why: 'x' }), j.id, [], { models })
    expect(getJob(j.id)).toMatchObject({ model: { provider: 'deepseek', model: 'big' }, suggestedModel: { model: 'small' } })
    expect(updateJob(j.id, { model: null as never }).model).toBeUndefined()
  })

  it('can be asked for alone, leaving hand-written steps as they are', async () => {
    const seen: { message?: string; prompt?: string } = {}
    const j = createJob({ name: 'Refunds', steps: ['Check the order', 'Refund it'], tools: { shop: ['refund_order'] } })
    const done = await draftJobFromExamples(replying({ id: 'deepseek/big', why: 'It issues refunds.' }, seen), j.id, [], { mode: 'model', models })
    expect(done).toMatchObject({ steps: ['Check the order', 'Refund it'], suggestedModel: { model: 'big', why: 'It issues refunds.' } })
    expect(done.proposal).toBeUndefined()
    expect(seen.message).toContain('- shop: refund_order')
    await expect(draftJobFromExamples(replying(undefined), j.id, [], { mode: 'model', models })).rejects.toThrow('choose one yourself')
    await expect(draftJobFromExamples(replying(undefined), j.id, [], { mode: 'model', models: [] })).rejects.toThrow('Add a key')
  })
})
