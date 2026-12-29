// Run -> feedback -> suggested change -> publish, through the real server
// (adapters/http.ts). It writes agents next to its own code, so it runs from
// a copy in a temp folder, with a stand-in for the model and no real keys.
import { spawn, type ChildProcess } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const repo = process.cwd()
const TRACK = '- Always include the tracking number.'
// Every request that isn't to this machine is answered here.
const fakeModel = `
const real = globalThis.fetch
globalThis.fetch = async (url, init) => {
  const u = String(url?.url ?? url)
  if (/^http:[/][/](localhost|127[.]0[.]0[.]1)/.test(u)) return real(url, init)
  let body = {}
  try { body = JSON.parse(init?.body ?? '{}') } catch {}
  const text = (m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))
  const sys = String(body.messages?.[0]?.content ?? '')
  const user = (body.messages ?? []).slice(1).map(text).join(' ')
  const prompt = (/<prompt>\\n([^]*?)\\n<[/]prompt>/.exec(user) ?? [])[1] ?? ''
  const content = sys.startsWith('You improve') ? JSON.stringify({ summary: 'People ask for tracking.', changes: [{ what: 'Always give tracking', why: 'Asked twice' }], instructions: prompt + '\\n${TRACK}', skill_edits: [], open: ['Which carrier?'] })
    : sys.startsWith('You compare') ? JSON.stringify({ change: { result: 'worked', why: 'ok' }, verdict: /WORSE/.test(user) ? 'worse' : 'better', summary: 'Judged.', better: ['x'], worse: [], draft_misses: [], published_misses: [] })
    : sys.startsWith('You check') ? JSON.stringify({ summary: 'Fine.', misses: [] })
    : 'It is on its way.' + (/tracking number/.test(sys) ? ' Tracking: 1Z.' : '') + (/Maya/.test(sys) ? ' Maya' : '')
  return new Response(JSON.stringify({ id: 'x', object: 'chat.completion', model: body.model, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200, headers: { 'content-type': 'application/json' } })
}
`

type Json = Record<string, any>
let dir = ''
let base = ''
let server: ChildProcess
let log = ''

const send = async (method: string, url: string, body?: unknown): Promise<{ status: number; body: Json }> => {
  const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', accept: 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  return { status: r.status, body: (await r.json()) as Json }
}
const ok = async (method: string, url: string, body?: unknown): Promise<Json> => {
  const r = await send(method, url, body)
  if (r.status >= 300) throw new Error(`${method} ${url}: ${r.status} ${JSON.stringify(r.body)}\n${log.slice(-800)}`)
  return r.body
}
const until = async (what: string, check: () => Promise<boolean>): Promise<void> => {
  for (let i = 0; i < 80; i++) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error(`timed out waiting for ${what}\n${log.slice(-800)}`)
}
const prompt = async (n: string): Promise<string> => String((await ok('GET', `/agents/${n}/job`)).job.instructions)
const build = (n: string) => ok('POST', '/agents/build', { name: n, displayName: n, systemPrompt: 'You help a small shop.\n- Be polite.', model: { provider: 'deepseek', model: 'deepseek-v4-pro' }, exampleInputs: ['Where is order 1?'] })
const rateRun = async (n: string, body: Json = { verdict: 'bad', note: 'Give the tracking number' }): Promise<string> => {
  const { runId } = await ok('POST', `/agents/${n}/run`, { input: 'Where is order 2?', wait: true })
  await ok('POST', `/inbox/cases/${runId}/feedback`, body)
  return String(runId)
}
/** What Suggest a fix does: asks for a change, and saves it as the draft. */
const suggest = async (n: string): Promise<Json> => {
  const s = await ok('POST', `/agents/${n}/improve`, {})
  await ok('PUT', `/agents/${n}/draft`, { instructions: s.instructions, suggestion: { summary: s.summary, changes: s.changes, open: s.open }, ...(s.replacesDraft ? { replace: true } : {}) })
  return s
}
const publish = async (n: string, note: string): Promise<void> => {
  await ok('POST', `/agents/${n}/evals/run`, { draft: true }).catch(() => undefined)
  await until('the check', async () => !(await ok('GET', `/agents/${n}/evals`)).running)
  await ok('POST', `/agents/${n}/publish`, { note })
}

describe('improving an agent from its runs', () => {
  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'le-improve-'))
    for (const f of ['bin', 'core', 'web', 'adapters', 'protocol', 'index.ts', 'package.json', 'tsconfig.json', 'models.yaml']) {
      if (existsSync(path.join(repo, f))) cpSync(path.join(repo, f), path.join(dir, f), { recursive: true, filter: (s) => !path.basename(s).startsWith('.env') })
    }
    symlinkSync(path.join(repo, 'node_modules'), path.join(dir, 'node_modules'))
    mkdirSync(path.join(dir, 'agents'))
    mkdirSync(path.join(dir, 'home'))
    writeFileSync(path.join(dir, 'fake-model.mjs'), fakeModel)
    const port = await new Promise<number>((resolve) => {
      const s = createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as AddressInfo).port; s.close(() => resolve(p)) })
    })
    base = `http://127.0.0.1:${port}`
    server = spawn(process.execPath, ['--import', 'tsx', '--import', './fake-model.mjs', 'adapters/http.ts'], {
      cwd: dir,
      env: { PATH: process.env.PATH, HOME: path.join(dir, 'home'), PORT: String(port), LOOPENGINE_SCHEDULER: 'off', DEEPSEEK_API_KEY: 'fake', MOONSHOT_API_KEY: 'fake' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    for (const out of [server.stdout, server.stderr]) out?.on('data', (d) => { log += String(d) })
    for (let i = 0; i < 200 && !log.includes('listening on') && server.exitCode === null; i++) await new Promise((r) => setTimeout(r, 100))
    if (!log.includes('listening on')) throw new Error(`the server did not start\n${log}`)
  }, 40_000)

  afterAll(async () => {
    if (server && server.exitCode === null) {
      const gone = new Promise((r) => server.once('exit', r))
      server.kill('SIGKILL')
      await gone
    }
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  it('keeps why a change was suggested, and its questions, with the draft', async () => {
    await build('why')
    await rateRun('why')
    await suggest('why')
    const view = await ok('GET', '/agents/why/draft')
    expect(view.draft.suggestion).toEqual({ summary: 'People ask for tracking.', changes: [{ what: 'Always give tracking', why: 'Asked twice' }], open: ['Which carrier?'] })
    expect(view.changes).toMatchObject([{ field: 'instructions', added: [TRACK] }])
    const row = (await ok('GET', '/inbox/items?view=all&agent=why')).items.find((i: Json) => i.feedback)
    expect(row.feedback).toEqual({ verdict: 'bad', note: 'Give the tracking number' })
  }, 30_000)

  it('teaches the live agent and the open change, which can still be published', async () => {
    await build('teach')
    await rateRun('teach')
    await suggest('teach')
    await ok('POST', '/agents/teach/evaluate/teach', { input: 'Where is order 1?', verdict: 'edit', rule: 'Sign off as Maya', output: 'It is on its way.' })
    expect(await prompt('teach')).toContain('Sign off as Maya')
    const view = await ok('GET', '/agents/teach/draft')
    expect(view.stale).toBe(false)
    expect(view.draft.fields.instructions).toContain(TRACK)
    expect(view.draft.fields.instructions).toContain('Sign off as Maya')
    const tried = await ok('POST', '/agents/teach/evaluate', { input: 'Where is order 1?' })
    expect(tried).toMatchObject({ testedDraft: true })
    expect(tried.output).toContain('Maya')
  }, 30_000)

  it('keeps an out-of-date change when there is nothing to suggest, tests the live agent, and replaces it once there is', async () => {
    await build('stale')
    await rateRun('stale')
    await suggest('stale')
    // The live agent changes on Setup.
    await ok('PUT', '/agents/stale', { systemPrompt: 'You help a small shop.\n- Be brief.' })
    expect((await ok('GET', '/agents/stale/draft')).stale).toBe(true)
    const none = await send('POST', '/agents/stale/improve', {})
    expect(none.status).toBe(400)
    expect((await ok('GET', '/agents/stale/draft')).draft.fields.instructions).toContain(TRACK)
    expect(await ok('POST', '/agents/stale/evaluate', { input: 'Where is order 1?' })).toMatchObject({ testedDraft: false })

    await rateRun('stale')
    expect((await suggest('stale')).replacesDraft).toBe(true)
    const view = await ok('GET', '/agents/stale/draft')
    expect(view.stale).toBe(false)
    expect(view.draft.fields.instructions).toBe(`You help a small shop.\n- Be brief.\n${TRACK}`)
  }, 30_000)

  it('does not teach the agent its own answer when nothing was typed', async () => {
    await build('empty')
    const before = await prompt('empty')
    for (const editedOutput of ['', 'It is on its way.']) {
      const r = await send('POST', '/agents/empty/evaluate/teach', { input: 'Where is order 1?', verdict: 'edit', rule: ' ', output: 'It is on its way.', editedOutput })
      expect(r.status).toBe(400)
      expect(r.body.error).toContain('Say what it should do differently')
    }
    expect(await prompt('empty')).toBe(before)
  }, 30_000)

  it('keeps an answer marked good on its test until the request changes', async () => {
    await build('good')
    const c = (await ok('POST', '/agents/good/evals/cases', { params: { input: 'Where is order 9?' } })).cases.at(-1)
    const saved = async () => (await ok('GET', '/agents/good/evals')).cases.find((x: Json) => x.id === c.id).approved
    await ok('POST', '/agents/good/evaluate/teach', { caseId: c.id, verdict: 'good', output: 'It is on its way.' })
    expect(await saved()).toMatchObject({ output: 'It is on its way.' })
    await ok('PUT', `/agents/good/evals/cases/${c.id}`, { params: { input: 'Where is order 10?' } })
    expect(await saved()).toBeUndefined()
  }, 30_000)

  it('brings a version back without pinning the agent’s own model to its job', async () => {
    await build('back')
    await rateRun('back')
    await suggest('back')
    await publish('back', 'Self-Improve: Always give tracking')
    expect(await prompt('back')).toContain(TRACK)
    // As a change to review: only what differs.
    const view = await ok('POST', '/agents/back/versions/1/restore', {})
    expect(view.changes.map((x: Json) => x.field)).toEqual(['instructions'])
    await ok('DELETE', '/agents/back/draft')
    // At once, from the note about the new version.
    await ok('POST', '/agents/back/rollback', {})
    expect(await prompt('back')).not.toContain(TRACK)
    expect((await ok('GET', '/agents/back/job')).job.model).toBeUndefined()
  }, 30_000)

  it('watches a suggested change that was published though it did worse', async () => {
    await build('anyway')
    await rateRun('anyway')
    await suggest('anyway')
    await ok('POST', '/agents/anyway/evals/cases', { params: { input: 'WORSE' } })
    await ok('POST', '/agents/anyway/evals/run', { draft: true })
    await until('the check', async () => !(await ok('GET', '/agents/anyway/evals')).running)
    expect((await send('POST', '/agents/anyway/publish', { note: 'Self-Improve: Always give tracking' })).status).toBe(409)
    const { version } = await ok('POST', '/agents/anyway/publish', { note: 'Self-Improve: Always give tracking', anyway: 'New policy' })
    expect((await ok('GET', '/agents/anyway/feedback')).improvement).toMatchObject({ version, previousVersion: 1, status: 'watching' })
  }, 30_000)

  it('takes the change out of the Inbox once it is discarded', async () => {
    await build('nudge')
    for (let i = 0; i < 3; i++) await rateRun('nudge', { verdict: 'bad', note: 'Always give the tracking number', remember: true })
    const ready = async () => (await ok('GET', '/inbox/items?view=all&agent=nudge')).items.filter((i: Json) => String(i.id).startsWith('i-')).length
    await until('the suggested change', async () => Boolean((await ok('GET', '/agents/nudge/draft')).draft) && (await ready()) > 0)
    await until('its check', async () => !(await ok('GET', '/agents/nudge/evals')).running)
    await ok('DELETE', '/agents/nudge/draft')
    expect(await ready()).toBe(0)
  }, 30_000)

  it('rebases a stale draft onto a newer live version with 3-way merge, resolves conflicts, re-checks, and publishes', async () => {
    await build('rebaser')
    // Start a draft on v1 that appends TRACK at the end
    const v1Prompt = await prompt('rebaser')
    await ok('PUT', '/agents/rebaser/draft', { instructions: `${v1Prompt}\n${TRACK}` })
    await ok('POST', '/agents/rebaser/evals/cases', { params: { input: 'Where is order 1?' } })

    // Move live agent to v2 with a non-overlapping edit at the top (making the draft stale)
    await ok('PUT', '/agents/rebaser', { systemPrompt: `Always reply in Chinese.\n${v1Prompt}` })
    const staleView = await ok('GET', '/agents/rebaser/draft')
    expect(staleView.stale).toBe(true)
    expect(staleView.current).toBe(2)

    // Clean 3-way rebase puts TRACK on top of v2 while keeping v2's new line, and triggers tests
    const rebased = await ok('POST', '/agents/rebaser/draft/rebase', {})
    expect(rebased.status).toBe('rebased')
    expect(rebased.current).toBe(2)
    expect(rebased.stale).toBe(false)
    expect(rebased.checked).toBe(true)
    expect(rebased.draft.fields.instructions).toContain('Always reply in Chinese.')
    expect(rebased.draft.fields.instructions).toContain(TRACK)
    await until('rebased eval', async () => !(await ok('GET', '/agents/rebaser/evals')).running)

    // Now move live to v3 by editing the exact same line (conflict!)
    await ok('PUT', '/agents/rebaser', { systemPrompt: `Always reply in Chinese.\n${v1Prompt}\nInclude carrier name.` })
    const conflictRes = await ok('POST', '/agents/rebaser/draft/rebase', {})
    expect(conflictRes.status).toBe('conflicts')
    expect(conflictRes.conflicts).toHaveLength(1)
    const cid = conflictRes.conflicts[0].id as string

    // Resolve choosing "both", wait for eval, and publish live as v4
    const resolved = await ok('POST', '/agents/rebaser/draft/rebase', { resolutions: { [cid]: 'both' } })
    expect(resolved.status).toBe('rebased')
    expect(resolved.stale).toBe(false)
    await until('resolved eval', async () => !(await ok('GET', '/agents/rebaser/evals')).running)
    await ok('POST', '/agents/rebaser/publish', { note: 'Merged change' })
    const finalPrompt = await prompt('rebaser')
    expect(finalPrompt).toContain('Always reply in Chinese.')
    expect(finalPrompt).toContain('Include carrier name.')
    expect(finalPrompt).toContain(TRACK)
  }, 30_000)
})
