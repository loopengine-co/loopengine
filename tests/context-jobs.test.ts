import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { acceptJob, automateNext, createJob, getJob, jobInstructions, jobReadiness, perWeek, readJobs, updateJob } from '../core/context/jobs.js'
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
    await call('PUT', '/context/scope/rules', { space: 'shop', rules: ['Warm and plain'] })

    const scope = (await call('GET', '/context/scope?space=shop')).json()
    expect(scope.rules).toEqual(['Warm and plain'])
    expect((scope.jobs as { id: string; readiness: { ready: boolean } }[]).map((j) => [j.id, j.readiness.ready])).toEqual([[id, true]])
    expect(scope.automateNext).toBe(id)
    expect(scope.canSuggest).toBe(false)
    expect((await call('GET', '/context/scope?space=default')).json().jobs).toEqual([])

    const edited = await call('PUT', `/context/jobs/${id}`, { doneBy: 'Lisa', agent: 'sneaky', space: 'default' })
    expect(edited.json().job).toMatchObject({ doneBy: 'Lisa', space: 'shop' })
    expect((edited.json().job as { agent?: string }).agent).toBeUndefined()

    const suggest = await call('POST', '/context/jobs/suggest', { space: 'shop', text: 'x'.repeat(50) })
    expect(suggest.status()).toBe(400)

    expect((await call('DELETE', `/context/jobs/${id}`)).json()).toEqual({ deleted: true })
    expect((await call('PUT', `/context/jobs/${id}`, { name: 'x' })).status()).toBe(404)
  })
})

describe('the Context page', () => {
  it('parses, and shows a space’s apps, work and suggested jobs', () => {
    for (const s of [...contextPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)) expect(() => new Function(s)).not.toThrow()
    for (const snippet of ['data-le-page="context"', 'id="cxSpacePill"', 'Apps in this space', 'Work in this space', 'Suggested jobs', 'Automate next', '/context/scope', '/context/jobs/suggest', 'How you do it', 'Hand it to a person when', 'jobId: j.id']) {
      expect(contextPageHtml).toContain(snippet)
    }
    for (const gone of ['data-view="memory"', 'data-view="data"', 'data-view="plans"', 'id="cxBuilder"', '/radar']) expect(contextPageHtml).not.toContain(gone)
  })
})
