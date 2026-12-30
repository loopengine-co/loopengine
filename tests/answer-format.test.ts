// The answer format of an agent's runs: set on Setup or with
// PUT /agents/:name, as rows or as a JSON Schema, and kept to by its runs.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { spawn, type ChildProcess } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { answerFormatScript } from '#web/agents-config/answer-format-script.js'
import { agentsConfigPageHtml } from '#web/agents-config-page.js'
import { homePageHtml } from '#web/home-page.js'
import { schedulesPageHtml } from '#web/schedules-page.js'

type Row = { name: string; type: string; choices: string; about: string; required: boolean }
type Json = Record<string, any>
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
const af = new Function('escapeHtml', 'editDialogHtml', `${answerFormatScript}; return { afRead, afRowsOf, afSchemaOf, afSummaryHtml, answerFormatHtml }`)(
  esc, (t: string, l: string, f: string) => t + l + f,
) as { afRead: (s: unknown) => { rows: Row[]; keep: Json; lost: string[] }; afRowsOf: (s: unknown) => Row[] | null; afSchemaOf: (r: Row[], keep?: Json) => Json; afSummaryHtml: (s: unknown) => string; answerFormatHtml: (s: unknown) => string }
const row = (over: Partial<Row>): Row => ({ name: 'x', type: 'text', choices: '', about: '', required: true, ...over })

describe('the answer format as simple fields', () => {
  const rows = [
    row({ name: 'decision', type: 'choice', choices: 'yes, no, needs a person', about: 'Can it go out?' }),
    row({ name: 'reason' }),
    row({ name: 'weight', type: 'number', required: false }),
    row({ name: 'boxes', type: 'whole', required: false }),
    row({ name: 'urgent', type: 'yesno' }),
    row({ name: 'missing', type: 'list' }),
  ]

  it('goes to a schema and back without changing', () => {
    const schema = af.afSchemaOf(rows)
    expect(schema).toEqual({
      type: 'object',
      required: ['decision', 'reason', 'urgent', 'missing'],
      properties: {
        decision: { type: 'string', enum: ['yes', 'no', 'needs a person'], description: 'Can it go out?' },
        reason: { type: 'string' },
        weight: { type: 'number' },
        boxes: { type: 'integer' },
        urgent: { type: 'boolean' },
        missing: { type: 'array', items: { type: 'string' } },
      },
    })
    expect(af.afRowsOf(schema)).toEqual(rows)
  })

  it('says what to fix', () => {
    expect(() => af.afSchemaOf([])).toThrow('Add at least one field.')
    expect(() => af.afSchemaOf([row({ name: ' ' })])).toThrow('Give every field a name.')
    expect(() => af.afSchemaOf([row({ name: 'made in' })])).toThrow('use only letters')
    expect(() => af.afSchemaOf([row({}), row({})])).toThrow('Two fields are called "x"')
    expect(() => af.afSchemaOf([row({ type: 'choice', choices: 'yes, yes' })])).toThrow('at least two choices')
  })

  it('leaves a schema that says more than rows can show to its JSON', () => {
    const of = (p: unknown, extra: Json = {}) => ({ type: 'object', properties: { a: p }, ...extra })
    for (const s of [
      of({ type: 'object', properties: {} }), of({ type: 'integer', minimum: 0 }), of({ type: 'number', minimum: 1 }), of({ type: ['string', 'null'] }), of({ $ref: '#/$defs/x' }),
      of({ type: 'string', enum: ['a, b', 'c'] }), of({ type: 'array', items: { type: 'number' } }), of({ type: 'string' }, { additionalProperties: { type: 'string' } }),
      of({ type: 'string' }, { required: ['b'] }), { type: 'array', items: { type: 'string' } }, { type: 'object' },
    ]) expect(af.afRowsOf(s), JSON.stringify(s)).toBeNull()
    const html = af.answerFormatHtml(of({ type: 'integer', minimum: 0 }))
    expect(html).toContain('A custom JSON format: a')
    expect(html).toContain('&quot;integer&quot;')
    expect(html).toMatch(/id="afSimple" hidden/)
  })

  it('names what rows cannot show, and keeps settings that do no harm', () => {
    const field = { a: { type: 'string' } }
    const strict = { type: 'object', required: ['a'], properties: field, additionalProperties: false, title: 'Check' }
    const read = af.afRead(strict)
    expect(read.lost).toEqual([])
    expect(af.afSchemaOf(read.rows, read.keep)).toEqual(strict)
    expect(af.afRead({ type: 'object', required: [], properties: {} })).toEqual({ rows: [], keep: {}, lost: [] })
    const mixed = af.afRead({ type: 'object', $defs: {}, properties: { ...field, facts: { type: 'object' }, n: { type: 'number', minimum: 1 } } })
    expect(mixed.rows.map((r) => r.name)).toEqual(['a'])
    expect(mixed.lost).toEqual(['the setting $defs', 'facts (a group of fields)', 'n (extra limits)'])
  })

  it('shows what is saved, safely', () => {
    expect(af.afSummaryHtml(null)).toContain('Normal text')
    expect(af.afSummaryHtml(af.afSchemaOf(rows))).toContain('yes, no, needs a person')
    expect(af.answerFormatHtml(af.afSchemaOf([row({ about: '"><img src=x onerror=1>' })]))).not.toContain('<img')
  })

  it("is on Setup, and the pages use the agent's own addresses", () => {
    expect(agentsConfigPageHtml).toContain('answerFormatHtml(cfg.outputSchema)')
    expect(agentsConfigPageHtml).toContain('wireAnswerFormat(name);')
    for (const html of [agentsConfigPageHtml, homePageHtml]) expect(html).not.toContain("+ '/workflows/'")
    expect(schedulesPageHtml).not.toContain('wfHref')
  })
})

const repo = process.cwd()
const fakeModel = `
const real = globalThis.fetch
globalThis.fetch = async (url, init) => {
  if (/^http:[/][/](localhost|127[.]0[.]0[.]1)/.test(String(url?.url ?? url))) return real(url, init)
  const sent = String(init?.body ?? '')
  const content = /JSON Schema/.test(sent) ? 'Here it is. {"decision":"yes","reason":"Nothing restricted"}' : 'It can go out.'
  return new Response(JSON.stringify({ id: 'm', object: 'chat.completion', model: 'm', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200, headers: { 'content-type': 'application/json' } })
}
`
const schema = { type: 'object', required: ['decision'], properties: { decision: { type: 'string', enum: ['yes', 'no'] }, reason: { type: 'string' } } }

describe('PUT /agents/:name with an answer format', () => {
  let dir = ''
  let base = ''
  let server: ChildProcess
  const send = async (method: string, url: string, body?: unknown): Promise<{ status: number; body: Json }> => {
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', accept: 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    return { status: r.status, body: (await r.json()) as Json }
  }
  const saved = () => JSON.parse(readFileSync(path.join(dir, 'agents/ship/job.json'), 'utf8')) as Json

  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'le-format-'))
    for (const f of ['bin', 'core', 'web', 'adapters', 'protocol', 'index.ts', 'package.json', 'tsconfig.json', 'models.yaml']) {
      if (existsSync(path.join(repo, f))) cpSync(path.join(repo, f), path.join(dir, f), { recursive: true, filter: (s) => !path.basename(s).startsWith('.env') })
    }
    symlinkSync(path.join(repo, 'node_modules'), path.join(dir, 'node_modules'))
    mkdirSync(path.join(dir, 'agents'))
    mkdirSync(path.join(dir, 'home'))
    writeFileSync(path.join(dir, 'fake-model.mjs'), fakeModel)
    const port = await new Promise<number>((resolve) => {
      const s = createServer().listen(0, '127.0.0.1', () => {
        const p = (s.address() as AddressInfo).port
        s.close(() => resolve(p))
      })
    })
    base = `http://127.0.0.1:${port}`
    server = spawn(process.execPath, ['--import', 'tsx', '--import', './fake-model.mjs', 'adapters/http.ts'], {
      cwd: dir, env: { PATH: process.env.PATH, HOME: path.join(dir, 'home'), PORT: String(port), LOOPENGINE_SCHEDULER: 'off', DEEPSEEK_API_KEY: 'fake' }, stdio: 'ignore',
    })
    for (let i = 0; i < 120; i++) {
      try {
        if ((await fetch(base + '/healthz')).ok) break
      } catch {}
      await new Promise((r) => setTimeout(r, 150))
    }
    const made = await send('POST', '/agents/build', { name: 'ship', displayName: 'Ship', systemPrompt: 'Check shipping.', model: { provider: 'deepseek', model: 'deepseek-v4-pro' } })
    expect(made.status).toBe(200)
  }, 30_000)

  afterAll(async () => {
    server?.kill('SIGTERM')
    await new Promise((r) => setTimeout(r, 200))
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  it('saves it, its runs keep to it, and clearing it goes back to normal text', async () => {
    const put = await send('PUT', '/agents/ship', { outputSchema: schema })
    expect(put.status).toBe(200)
    expect(put.body.outputSchema).toEqual(schema)
    expect(put.body.systemPrompt).toBe('Check shipping.')
    expect(saved().output_schema).toEqual(schema)
    const versions = await send('GET', '/agents/ship/versions')
    expect(versions.body.versions[0].reason).toBe('Changed the answer format')

    const run = await send('POST', '/agents/ship/run', { prompt: 'T-shirt to Germany', wait: true })
    const done = await send('GET', `/agents/ship/runs/${run.body.runId}`)
    expect(done.body).toMatchObject({ status: 'done', output: { decision: 'yes', reason: 'Nothing restricted' } })

    // An edit of something else keeps it.
    expect((await send('PUT', '/agents/ship', { maxTurns: 12 })).body.outputSchema).toEqual(schema)
    expect((await send('PUT', '/agents/ship', { systemPrompt: 'Check shipping carefully.' })).body.outputSchema).toEqual(schema)

    expect((await send('PUT', '/agents/ship', { outputSchema: null })).body.outputSchema).toBeNull()
    const plain = await send('POST', '/agents/ship/run', { prompt: 'Vase to Germany', wait: true })
    expect(plain.body.text).toBe('It can go out.')
  }, 30_000)

  it('refuses a bad one before changing anything, and an edit with nothing it knows', async () => {
    const before = (await send('GET', '/agents/ship/config')).body.systemPrompt
    for (const outputSchema of [{ type: 'string' }, { type: 'object', properties: { a: { type: 'nope' } } }, '{ not json', 5]) {
      const r = await send('PUT', '/agents/ship', { systemPrompt: 'Should not be saved.', outputSchema })
      expect(r.status, JSON.stringify(outputSchema)).toBe(400)
      expect(r.body.error).toMatch(/output schema/i)
    }
    expect((await send('GET', '/agents/ship/config')).body.systemPrompt).toBe(before)
    // It used to answer 200 and save nothing.
    expect((await send('PUT', '/agents/ship', { outputSchemas: schema })).status).toBe(400)
  }, 30_000)
})
