import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AgentConfig, ToolContext } from '#core/agent-config.js'
import { setAgentDir } from '#core/agent-env.js'
import { runAgent, type ModelCall, type ModelResponse } from '#core/run-agent.js'
import { backgroundFor, backgroundReported, backgroundResultMessage, backgroundRunning, setBackgroundFinisher, type BackgroundJob } from '#core/background-work.js'
import { playgroundHtml } from '#web/playground.js'
import { agentFiles, createSharedToken, setSharedLinkBase, verifySharedToken } from '#core/shared-files.js'
import { handleSharedLink } from '#web/http/shared-files-route.js'

let dir: string
let cwd: string

beforeEach(() => {
  cwd = process.cwd()
  dir = mkdtempSync(join(tmpdir(), 'le-shared-'))
  process.chdir(dir)
  // The real path (macOS's /var is /private/var).
  dir = process.cwd()
  process.env.LOOPENGINE_LINK_SECRET = 'test-secret'
  setSharedLinkBase(() => 'https://shop.example.com/')
})

afterEach(() => {
  process.chdir(cwd)
  rmSync(dir, { recursive: true, force: true })
  delete process.env.LOOPENGINE_LINK_SECRET
  setBackgroundFinisher(undefined)
})

function call(token: string, name?: string, url = '/shared/x'): Promise<{ status: number; headers: Record<string, string>; body: string }> {
  return new Promise((resolve) => {
    const out = new PassThrough()
    const chunks: Buffer[] = []
    let status = 0
    let headers: Record<string, string> = {}
    const res = Object.assign(out, {
      writeHead(s: number, h: Record<string, string>) {
        status = s
        headers = h
        return res
      },
    }) as unknown as ServerResponse
    out.on('data', (c: Buffer) => chunks.push(Buffer.from(c)))
    out.on('finish', () => resolve({ status, headers, body: Buffer.concat(chunks).toString('utf8') }))
    void handleSharedLink({ method: 'GET', url } as IncomingMessage, res, token, name)
  })
}

describe('shared file links', () => {
  it('links a file or folder under the agent files folder, with the server address', () => {
    const files = agentFiles('ads-agent')
    expect(files.dir).toBe(join(process.cwd(), 'files', 'ads-agent'))
    const link = files.link('job-1')
    expect(link).toMatch(/^https:\/\/shop\.example\.com\/shared\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)
    const verified = verifySharedToken(link.split('/shared/')[1])
    expect(verified?.path).toBe(join(process.cwd(), 'files', 'ads-agent', 'job-1'))
  })

  it('refuses paths outside files/, tampered and expired tokens', () => {
    expect(() => agentFiles('ads-agent').link('../../.env')).toThrow(/Only files under/)
    expect(() => createSharedToken(join(process.cwd(), 'files'))).toThrow()
    const token = createSharedToken(join(process.cwd(), 'files', 'a'))
    const [body, sig] = token.split('.')
    const forged = Buffer.from(JSON.stringify({ f: '../.env', exp: Date.now() + 1e9 })).toString('base64url')
    expect(verifySharedToken(`${forged}.${sig}`)).toBeNull()
    expect(verifySharedToken(`${body}.x${sig.slice(1)}`)).toBeNull()
    expect(verifySharedToken(token, Date.now() + 365 * 86_400_000)).toBeNull()
  })

  it('opens a folder as a page of its images and files, and serves one of them', async () => {
    const job = join(dir, 'files', 'ads-agent', 'job-1')
    mkdirSync(job, { recursive: true })
    writeFileSync(join(job, 'img-2.png'), 'png2')
    writeFileSync(join(job, 'img-10.png'), 'png10')
    writeFileSync(join(job, 'all.zip'), 'zip')
    writeFileSync(join(job, '.job.json'), '{}')
    writeFileSync(join(dir, 'secret.txt'), 'nope')
    const token = createSharedToken(job)

    const pageRes = await call(token)
    expect(pageRes.status).toBe(200)
    expect(pageRes.body).toContain('2 images and 1 other file')
    expect(pageRes.body.indexOf('img-2.png')).toBeLessThan(pageRes.body.indexOf('img-10.png'))
    expect(pageRes.body).not.toContain('.job.json')

    const one = await call(token, 'img-2.png')
    expect(one.status).toBe(200)
    expect(one.headers['content-type']).toBe('image/png')
    expect(one.body).toBe('png2')

    const zip = await call(token, 'all.zip', '/shared/x/all.zip?download')
    expect(zip.headers['content-disposition']).toMatch(/^attachment/)

    for (const bad of ['.job.json', '..%2Fsecret.txt', '%E0%A4%A']) expect((await call(token, bad)).status).toBe(404)
    expect((await call('nope.nope')).status).toBe(404)
  })

  it('never follows a link out of files/', async () => {
    mkdirSync(join(dir, 'files'), { recursive: true })
    writeFileSync(join(dir, 'secret.txt'), 'nope')
    symlinkSync(join(dir, 'secret.txt'), join(dir, 'files', 'leak.txt'))
    expect(verifySharedToken(createSharedToken(join(dir, 'files', 'leak.txt')))).toBeNull()
  })
})

describe('background work', () => {
  it('is offered only with a finisher and a session, and hands the work over', async () => {
    expect(backgroundFor('ads-agent', 'default', 'chat-1')).toBeUndefined()
    const jobs: BackgroundJob[] = []
    setBackgroundFinisher((job) => jobs.push(job))
    expect(backgroundFor('ads-agent', 'default', undefined)).toBeUndefined()
    backgroundFor('ads-agent', 'default', 'chat-1')!('4 ad images', Promise.resolve('done: link'))
    expect(jobs).toHaveLength(1)
    expect(jobs[0]).toMatchObject({ agentName: 'ads-agent', sessionId: 'chat-1', label: '4 ad images' })
    await expect(jobs[0].work).resolves.toBe('done: link')
    // An early failure isn't an unhandled rejection.
    backgroundFor('ads-agent', 'default', 'chat-1')!('broken', Promise.reject(new Error('quota')))
    await new Promise((r) => setTimeout(r, 5))
  })

  it('counts work still running in a conversation until the server has reported it', () => {
    setBackgroundFinisher(() => {})
    const start = backgroundFor('ops', 'default', 'chat-9')!
    start('export', Promise.resolve('ok'))
    start('report', Promise.resolve('ok'))
    expect(backgroundRunning('ops', 'default', 'chat-9')).toBe(2)
    expect(backgroundRunning('ops', 'default', 'chat-8')).toBe(0)
    backgroundReported({ agentName: 'ops', tenant: 'default', sessionId: 'chat-9' })
    backgroundReported({ agentName: 'ops', tenant: 'default', sessionId: 'chat-9' })
    backgroundReported({ agentName: 'ops', tenant: 'default', sessionId: 'chat-9' })
    expect(backgroundRunning('ops', 'default', 'chat-9')).toBe(0)
  })

  it("lets the console's chat wait for the follow-up, without showing the agent's note", () => {
    expect(playgroundHtml).toContain('function watchBackground(agent, sid)')
    expect(playgroundHtml).toContain("msg.content.indexOf('[Background work you started ') === 0")
    for (const script of [...playgroundHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])) {
      expect(() => new Function(script)).not.toThrow()
    }
  })

  it('gives a tool in a run its files and, with a session, background work', async () => {
    const jobs: BackgroundJob[] = []
    setBackgroundFinisher((job) => jobs.push(job))
    let seen: ToolContext | undefined
    const config: AgentConfig = {
      name: 'ops',
      systemPrompt: 'Test agent.',
      tools: [{
        name: 'export_sales',
        description: 'Exports sales',
        input_schema: { type: 'object', properties: {} },
        execute: async (_input, ctx) => {
          seen = ctx
          ctx.background?.('the March sales export', Promise.resolve('Ready: ' + ctx.files!.link('march.csv')))
          return { status: 'started' }
        },
      }],
      rules: [{ scopePattern: '*/*/*', tool: 'export_sales', decision: 'allow' }],
      defaultDecision: 'deny',
    }
    setAgentDir(config, dir)
    let call = 0
    const model: ModelCall = async (): Promise<ModelResponse> =>
      ++call === 1
        ? { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'export_sales', input: {} }] }
        : { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Started.' }] }
    await runAgent(config, model, 'export March sales', [], { sessionId: 'chat-5' })
    expect(seen?.files?.dir).toBe(join(dir, 'files', 'ops'))
    expect(jobs).toHaveLength(1)
    expect(jobs[0]).toMatchObject({ agentName: 'ops', tenant: 'default', sessionId: 'chat-5', label: 'the March sales export' })
    expect(await jobs[0].work).toMatch(/^Ready: https:\/\/shop\.example\.com\/shared\//)
    expect(backgroundRunning('ops', 'default', 'chat-5')).toBe(1)

    // No session to come back to: no background, the tool works before it returns.
    call = 0
    await runAgent(config, model, 'export March sales', [])
    expect(seen?.background).toBeUndefined()
    expect(jobs).toHaveLength(1)
  })

  it('tells the agent what finished or failed', () => {
    expect(backgroundResultMessage('4 ad images', { ok: true, text: 'Preview: https://x' })).toContain('has finished: 4 ad images]\nPreview: https://x')
    expect(backgroundResultMessage('4 ad images', { ok: false, error: 'quota' })).toContain('failed: 4 ad images]\nquota')
  })
})
