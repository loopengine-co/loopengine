import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { acceptJob, addJobCorrectionRule, answerJobQuestion, automateNext, clearAgentFromJobs, createJob, getJob, jobInstructions, jobReadiness, perWeek, readJobs, setJobAgent, settleProposedSteps, updateJob } from '../core/context/jobs.js'
import { createDoc } from '../core/context/library.js'
import { ContextError, parseModelJson } from '../core/context/lists.js'
import { buildAgentDialogBody, buildAgentDialogHtml } from '../web/build-agent-dialog.js'
import { agentsConfigPageHtml } from '../web/agents-config-page.js'
import { interviewPageHtml } from '../web/interview-page.js'
import { draftJobFromExamples } from '../core/context/job-draft.js'
import { suggestJobsFromRuns } from '../core/context/job-runs.js'
import { FileAgentRunStore, setAgentRunStore, getAgentRunStore, type AgentRun } from '../core/agent-runs.js'
import { readScope, writeScopeApps, writeScopeRules } from '../core/context/space-scope.js'
import { suggestJobsFromText } from '../core/context/job-suggest.js'
import type { ModelCall } from '../core/run-agent.js'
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

  it('turns a job into the instructions its agent starts with', () => {
    const j = createJob({ name: 'Process refunds', summary: 'A customer wants money back.', steps: ['Find the order', 'Refund it'], rules: ['Never refund twice'], handoffs: [{ when: 'Over $200', to: 'Lisa' }] })
    const text = jobInstructions(j, ['Warm and plain'])
    expect(text).toContain('A customer wants money back.')
    expect(text).toContain('1. Find the order')
    expect(text).toContain('- Warm and plain')
    expect(text).toContain('- Never refund twice')
    expect(text).toContain('Over $200 → Lisa')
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
    for (const snippet of ['data-le-page="context"', 'id="cxSpacePill"', 'Apps in this space', 'Work in this space', 'Documents in this space', 'id="cx-sec-docs"', 'Suggested jobs', 'Automate next', '/context/scope', '/context/jobs/suggest', 'How you do it', 'Hand it to a person when', 'jobId: j.id', 'j.skill', 'data-unlink', 'Preview', 'Draft steps with AI', 'cxJobSummary']) {
      expect(contextPageHtml).toContain(snippet)
    }
    for (const gone of ['data-view="memory"', 'data-view="data"', 'data-view="plans"', 'id="cxBuilder"', '/radar', 'data-doc-sens', 'cxDocSens', 'cxFCount', 'cxFDoneBy', 'cxFStarts', 'Write the steps first']) expect(contextPageHtml).not.toContain(gone)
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

    // Works with 0 examples using job name, summary, Space context, and attached docs
    const summaryOnly = createJob({ name: 'Triage support refunds', summary: 'Check order eligibility against return policy and refund under $50.' })
    expect(jobReadiness(summaryOnly, new Set()).described).toBe(true)
    expect(jobReadiness(summaryOnly, new Set()).ready).toBe(true)
    const draftedNoEx = await draftJobFromExamples(textModel(reply), summaryOnly.id)
    expect(draftedNoEx.proposal?.steps).toHaveLength(4)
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
