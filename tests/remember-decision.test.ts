// End-to-end HTTP tests for remembering Inbox question decisions:
//   - case_summary pre-fill + Inbox case remember metadata
//   - saving to unpinned searchable memory (tag: decision, source: human, decided_by, updated_at)
//   - injecting the search hint into future runs & retrieving via system_memory search
//   - replacing an existing similar decision in place (no Yes + No pileup)
//   - strict customer_id isolation (customer decisions stay private to that customer)
//   - memory-off agents hiding & refusing memory save while still accepting the answer
//   - save errors (e.g. secret blocked) still accepting the answer and returning rememberError
//   - unauthenticated /decide/:token links unable to save memory even with remember: true
import { spawn, type ChildProcess } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { signProxyIdentity, TRUSTED_PROXY_IDENTITY_HEADER } from '#core/security/trusted-proxy.js'

const repo = process.cwd()

const fakeModel = `
const real = globalThis.fetch
globalThis.fetch = async (url, init) => {
  const u = String(url?.url ?? url)
  if (/^http:[/][/](localhost|127[.]0[.]0[.]1)/.test(u)) return real(url, init)
  let body = {}
  try { body = JSON.parse(init?.body ?? '{}') } catch {}
  const msgs = body.messages ?? []
  const sys = String(msgs[0]?.content ?? '')
  const last = msgs[msgs.length - 1]
  const userText = msgs.filter((m) => m.role === 'user').map((m) => typeof m.content === 'string' ? m.content : JSON.stringify(m.content)).join(' ')
  const hasToolResult = last && last.role === 'tool'

  // If the user explicitly asks to search past decisions, call system_memory search first
  if (!hasToolResult && /CHECK_PAST_DECISIONS/.test(userText)) {
    const sawHint = /Before asking a person, check past decisions/.test(sys)
    return new Response(JSON.stringify({
      id: 'm1', object: 'chat.completion', model: body.model,
      choices: [{
        index: 0, finish_reason: 'tool_calls',
        message: {
          role: 'assistant',
          content: sawHint ? 'HINT_SEEN' : 'NO_HINT',
          tool_calls: [{ id: 'tc_search', type: 'function', function: { name: 'system_memory', arguments: JSON.stringify({ action: 'search', query: 'power bank lithium Germany DHL', tag: 'decision' }) } }],
        },
      }],
      usage: { prompt_tokens: 1, completion_tokens: 1 },
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }

  // Otherwise if we haven't asked yet and the prompt asks us to check a product, call system_ask_user
  if (!hasToolResult && /ASK_SHIPPING/.test(userText)) {
    const summary = /CASE_VASE/.test(userText)
      ? 'Fragile ceramic vase, Anna VIP order, express air'
      : 'Power bank, 20,000 mAh lithium, China -> Germany, DHL'
    return new Response(JSON.stringify({
      id: 'm2', object: 'chat.completion', model: body.model,
      choices: [{
        index: 0, finish_reason: 'tool_calls',
        message: {
          role: 'assistant',
          content: null,
          tool_calls: [{
            id: 'tc_ask',
            type: 'function',
            function: {
              name: 'system_ask_user',
              arguments: JSON.stringify({
                question: 'Can this ship internationally?',
                options: ['Yes', 'No'],
                case_summary: summary,
                reasons: ['No battery test report', 'Exceeds 100Wh limit'],
              }),
            },
          }],
        },
      }],
      usage: { prompt_tokens: 1, completion_tokens: 1 },
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }

  // After tool_result, echo the tool output + whether the prompt had the search hint
  const sawHint = /Before asking a person, check past decisions/.test(sys)
  const toolOut = hasToolResult ? String(last.content ?? '') : ''
  return new Response(JSON.stringify({
    id: 'm3', object: 'chat.completion', model: body.model,
    choices: [{
      index: 0, finish_reason: 'stop',
      message: { role: 'assistant', content: (sawHint ? '[HINT] ' : '[NO_HINT] ') + 'Result: ' + toolOut },
    }],
    usage: { prompt_tokens: 1, completion_tokens: 1 },
  }), { status: 200, headers: { 'content-type': 'application/json' } })
}
`

type Json = Record<string, any>
let dir = ''
let base = ''
let server: ChildProcess
let log = ''

const send = async (method: string, url: string, body?: unknown): Promise<{ status: number; body: Json }> => {
  const r = await fetch(base + url, {
    method,
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  return { status: r.status, body: (await r.json()) as Json }
}
const ok = async (method: string, url: string, body?: unknown): Promise<Json> => {
  const r = await send(method, url, body)
  if (r.status >= 300) throw new Error(`${method} ${url}: ${r.status} ${JSON.stringify(r.body)}\n${log.slice(-800)}`)
  return r.body
}

describe('remembering Inbox question decisions over HTTP', () => {
  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'le-remember-dec-'))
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
      cwd: dir,
      env: {
        PATH: process.env.PATH,
        HOME: path.join(dir, 'home'),
        PORT: String(port),
        LOOPENGINE_SCHEDULER: 'off',
        DEEPSEEK_API_KEY: 'fake',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    server.stdout!.on('data', (d) => { log += String(d) })
    server.stderr!.on('data', (d) => { log += String(d) })
    for (let i = 0; i < 120; i++) {
      try {
        if ((await fetch(base + '/healthz')).ok) break
      } catch {}
      await new Promise((r) => setTimeout(r, 150))
    }
    await ok('POST', '/agents/build', {
      name: 'ship-checker',
      displayName: 'Ship Checker',
      systemPrompt: 'Check if products can ship internationally.',
      model: { provider: 'deepseek', model: 'deepseek-v4-pro' },
    })
  }, 30_000)

  afterAll(async () => {
    if (server && !server.killed) {
      server.kill('SIGTERM')
      await new Promise((r) => setTimeout(r, 200))
    }
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  it('saves, searches, replaces, isolates by customer, guards memory-off & errors, and blocks unauthenticated links', async () => {
    // 1. Run 1 pauses on system_ask_user with case_summary
    const run1 = await ok('POST', '/agents/ship-checker/run', { input: 'ASK_SHIPPING', wait: true })
    expect(run1.pending).toBe(true)
    const case1 = await ok('GET', `/inbox/cases/${run1.runId}`)
    const q1 = case1.pending[0]
    expect(q1.caseSummary).toBe('Power bank, 20,000 mAh lithium, China -> Germany, DHL')
    expect(q1.reasons).toEqual(['No battery test report', 'Exceeds 100Wh limit'])
    expect(q1.remember).toMatchObject({
      enabled: true,
      scope: 'agent',
      anonymousWarning: true,
      caseSummary: 'Power bank, 20,000 mAh lithium, China -> Germany, DHL',
      reasons: ['No battery test report', 'Exceeds 100Wh limit'],
      similar: [],
    })

    // Answer in Inbox and remember the factual line
    const ans1 = await ok('POST', `/pending-questions/${q1.pendingId}/answer`, {
      answer: 'No. No battery test report.',
      remember: true,
      rememberText: 'Power bank, 20,000 mAh lithium, China -> Germany, DHL: No. No battery test report.',
    })
    expect(ans1.remembered).toBe(true)
    expect(ans1.rememberedEntry).toMatchObject({
      scope: 'agent',
      replaced: false,
      decidedBy: 'admin',
    })
    const savedId = String(ans1.rememberedEntry.id)

    // 2. Subsequent run receives the search hint and finds the saved decision via system_memory search
    const searchRun = await ok('POST', '/agents/ship-checker/run', { input: 'CHECK_PAST_DECISIONS', wait: true })
    expect(searchRun.text).toContain('[HINT]')
    expect(searchRun.text).toContain('No battery test report')
    expect(searchRun.text).toContain('admin')

    // 3. Another run asks the same case -> Inbox shows the similar past decision, and replacing updates it in place
    const run2 = await ok('POST', '/agents/ship-checker/run', { input: 'ASK_SHIPPING', wait: true })
    const case2 = await ok('GET', `/inbox/cases/${run2.runId}`)
    const q2 = case2.pending[0]
    expect(q2.remember.similar).toHaveLength(1)
    expect(q2.remember.similar[0].id).toBe(savedId)

    const ans2 = await ok('POST', `/pending-questions/${q2.pendingId}/answer`, {
      answer: 'Yes with UN38.3 report.',
      remember: true,
      rememberText: 'Power bank, 20,000 mAh lithium, China -> Germany, DHL: Yes, if UN38.3 report is attached.',
      rememberReplaceId: savedId,
    })
    expect(ans2.remembered).toBe(true)
    expect(ans2.rememberedEntry).toMatchObject({ id: savedId, replaced: true })

    // Verify no duplicate piled up in agent memory
    const memView = await ok('GET', '/agents/ship-checker/memory')
    const decisionEntries = (memView.entries as Json[]).filter((e) => Array.isArray(e.tags) && e.tags.includes('decision'))
    expect(decisionEntries).toHaveLength(1)
    expect(decisionEntries[0].content).toContain('UN38.3 report')

    // 4. Customer run saves privately to customer memory by default, and can opt into agent-wide scope ("For all customers")
    const annaRun = await ok('POST', '/agents/ship-checker/run', { input: 'ASK_SHIPPING CASE_VASE', customer_id: 'anna', wait: true })
    const annaCase = await ok('GET', `/inbox/cases/${annaRun.runId}`)
    expect(annaCase.pending[0].remember).toMatchObject({ enabled: true, scope: 'customer', customerId: 'anna' })
    const annaAns = await ok('POST', `/pending-questions/${annaCase.pending[0].pendingId}/answer`, {
      answer: 'Yes, use wooden crate.',
      remember: true,
      rememberText: 'Fragile ceramic vase, Anna VIP order: Yes, ship in wooden crate.',
    })
    expect(annaAns.remembered).toBe(true)
    expect(annaAns.rememberedEntry.scope).toBe('customer')

    // Explicitly opting into rememberScope: "agent" from a customer run saves a general rule visible to all customers
    const annaGeneralRun = await ok('POST', '/agents/ship-checker/run', { input: 'ASK_SHIPPING', customer_id: 'anna', wait: true })
    const annaGeneralCase = await ok('GET', `/inbox/cases/${annaGeneralRun.runId}`)
    expect(annaGeneralCase.pending[0].remember.similarAgent).toHaveLength(1)
    const annaGeneralAns = await ok('POST', `/pending-questions/${annaGeneralCase.pending[0].pendingId}/answer`, {
      answer: 'No. No battery test report.',
      remember: true,
      rememberScope: 'agent',
      rememberText: 'General rule: lithium batteries without UN38.3 cannot fly via DHL.',
    })
    expect(annaGeneralAns.remembered).toBe(true)
    expect(annaGeneralAns.rememberedEntry.scope).toBe('agent')

    // Ben's run asking the exact same vase question STILL does NOT see Anna's private customer decision in Inbox similar matches
    const benRun = await ok('POST', '/agents/ship-checker/run', { input: 'ASK_SHIPPING CASE_VASE', customer_id: 'ben', wait: true })
    const benCase = await ok('GET', `/inbox/cases/${benRun.runId}`)
    expect(benCase.pending[0].remember.similar).toEqual([])

    // 5. Unauthenticated /decide/:token link STILL answers Ben's question, but refuses to save memory!
    const pendingList = await ok('GET', '/agents/ship-checker/pending')
    const benPending = (pendingList.pending as Json[]).find((p) => p.pendingId === benCase.pending[0].pendingId)
    expect(benPending?.decidePath).toMatch(/^\/decide\//)
    const linkAns = await ok('POST', benPending.decidePath, {
      answer: 'No, too fragile.',
      remember: true,
      rememberText: 'Should never save from unauthenticated link',
    })
    expect(linkAns.text).toContain('No, too fragile.')
    expect(linkAns.remembered).toBe(false)
    expect(linkAns.rememberError).toMatch(/Sign in/i)

    // 6. If saving memory fails (e.g. secret detected), the answer STILL succeeds and reports rememberError
    const errRun = await ok('POST', '/agents/ship-checker/run', { input: 'ASK_SHIPPING', wait: true })
    const errCase = await ok('GET', `/inbox/cases/${errRun.runId}`)
    const errAns = await ok('POST', `/pending-questions/${errCase.pending[0].pendingId}/answer`, {
      answer: 'Yes',
      remember: true,
      rememberText: 'Use api key sk-proj-abcdefghijklmnopqrstuvwxyz123456 for DHL',
    })
    expect(errAns.text).toContain('Yes')
    expect(errAns.remembered).toBe(false)
    expect(errAns.rememberError).toMatch(/sensitive secret/i)

    // 7. When agent memory is turned off, Inbox hides checkbox and server refuses saving while accepting answer
    await ok('PUT', '/agents/ship-checker/memory/settings', { enabled: false })
    const offRun = await ok('POST', '/agents/ship-checker/run', { input: 'ASK_SHIPPING', wait: true })
    const offCase = await ok('GET', `/inbox/cases/${offRun.runId}`)
    expect(offCase.pending[0].remember).toMatchObject({ enabled: false })
    const offAns = await ok('POST', `/pending-questions/${offCase.pending[0].pendingId}/answer`, {
      answer: 'No',
      remember: true,
      rememberText: 'Should not save when memory is off',
    })
    expect(offAns.text).toContain('No')
    expect(offAns.remembered).toBe(false)
    expect(offAns.rememberError).toMatch(/turned off/i)
  }, 30_000)

  it('enforces API key "remember" permission in hosted trusted-proxy mode (allowing full-access & decide+remember keys, blocking decide-only keys & callbacks)', async () => {
    const secret = 'test-trusted-proxy-secret-32-bytes'
    const proxyDir = mkdtempSync(path.join(tmpdir(), 'le-remember-hosted-'))
    let proxyServer: ChildProcess | undefined
    try {
      for (const f of ['bin', 'core', 'web', 'adapters', 'protocol', 'index.ts', 'package.json', 'tsconfig.json', 'models.yaml']) {
        if (existsSync(path.join(repo, f))) cpSync(path.join(repo, f), path.join(proxyDir, f), { recursive: true, filter: (s) => !path.basename(s).startsWith('.env') })
      }
      symlinkSync(path.join(repo, 'node_modules'), path.join(proxyDir, 'node_modules'))
      mkdirSync(path.join(proxyDir, 'agents'))
      mkdirSync(path.join(proxyDir, 'home'))
      writeFileSync(path.join(proxyDir, 'fake-model.mjs'), fakeModel)
      const port = await new Promise<number>((resolve) => {
        const s = createServer().listen(0, '127.0.0.1', () => {
          const p = (s.address() as AddressInfo).port
          s.close(() => resolve(p))
        })
      })
      const pBase = `http://127.0.0.1:${port}`
      proxyServer = spawn(process.execPath, ['--import', 'tsx', '--import', './fake-model.mjs', 'adapters/http.ts'], {
        cwd: proxyDir,
        env: {
          PATH: process.env.PATH,
          HOME: path.join(proxyDir, 'home'),
          PORT: String(port),
          LOOPENGINE_SCHEDULER: 'off',
          LOOPENGINE_TRUSTED_PROXY_SECRET: secret,
          DEEPSEEK_API_KEY: 'fake',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      for (let i = 0; i < 120; i++) {
        try {
          if ((await fetch(pBase + '/healthz')).ok) break
        } catch {}
        await new Promise((r) => setTimeout(r, 150))
      }

      const exp = Math.floor(Date.now() / 1000) + 3600
      const asCaller = async (identity: Record<string, unknown>, method: string, url: string, body?: unknown) => {
        const token = signProxyIdentity({ ...identity, exp } as never, secret)
        const r = await fetch(pBase + url, {
          method,
          headers: { 'content-type': 'application/json', accept: 'application/json', [TRUSTED_PROXY_IDENTITY_HEADER]: token },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        })
        return { status: r.status, body: (await r.json()) as Json }
      }

      const owner = { sub: 'u_owner', role: 'owner', email: 'owner@shop.com' }
      const decideOnlyKey = { sub: 'apikey:k1', role: 'api-scoped', scopes: ['decide'] }
      const decideAndRememberKey = { sub: 'apikey:k2', role: 'api-scoped', scopes: ['decide', 'remember'] }
      const fullApiKey = { sub: 'apikey:k3', role: 'api' }
      const callbackCaller = { sub: 'cb:1', role: 'callback' }

      expect((await asCaller(owner, 'POST', '/agents/build', {
        name: 'hosted-ship',
        displayName: 'Hosted Ship',
        systemPrompt: 'Check shipping.',
        model: { provider: 'deepseek', model: 'deepseek-v4-pro' },
      })).status).toBe(200)

      const startPending = async () => {
        const run = await asCaller(owner, 'POST', '/agents/hosted-ship/run', { input: 'ASK_SHIPPING', wait: true })
        const c = await asCaller(owner, 'GET', `/inbox/cases/${run.body.runId}`)
        return String(c.body.pending[0].pendingId)
      }

      // 1. Scoped API key with only "decide" can answer, CANNOT remember
      const p1 = await startPending()
      const r1 = await asCaller(decideOnlyKey, 'POST', `/pending-questions/${p1}/answer`, {
        answer: 'No',
        remember: true,
        rememberText: 'Should be refused for decide-only key',
      })
      expect(r1.status).toBe(200)
      expect(r1.body.remembered).toBe(false)
      expect(r1.body.rememberError).toMatch(/remember/i)

      // 2. Scoped API key with "decide" + "remember" CAN answer and remember
      const p2 = await startPending()
      const r2 = await asCaller(decideAndRememberKey, 'POST', `/pending-questions/${p2}/answer`, {
        answer: 'No, no test report',
        remember: true,
        rememberText: 'Lithium battery, no test report -> No',
      })
      expect(r2.status).toBe(200)
      expect(r2.body.remembered).toBe(true)

      // 3. Full-access API key CAN answer and remember (saving as separate decision keeps both!)
      const p3 = await startPending()
      const r3 = await asCaller(fullApiKey, 'POST', `/pending-questions/${p3}/answer`, {
        answer: 'Yes, test report provided',
        remember: true,
        rememberText: 'Lithium battery, test report provided -> Yes',
      })
      expect(r3.status).toBe(200)
      expect(r3.body.remembered).toBe(true)
      expect(r3.body.rememberedEntry.replaced).toBe(false)

      // Verify both opposite decisions exist side by side (no silent overwrite)
      const mem = await asCaller(owner, 'GET', '/agents/hosted-ship/memory')
      const contents = (mem.body.entries as Json[]).map((e) => e.content)
      expect(contents).toContain('Lithium battery, no test report -> No')
      expect(contents).toContain('Lithium battery, test report provided -> Yes')

      // 4. Callback identity CANNOT save memory
      const p4 = await startPending()
      const r4 = await asCaller(callbackCaller, 'POST', `/pending-questions/${p4}/answer`, {
        answer: 'Yes',
        remember: true,
        rememberText: 'Callback should never write memory',
      })
      expect(r4.status).toBe(200)
      expect(r4.body.remembered).toBe(false)
      expect(r4.body.rememberError).toMatch(/Sign in/i)
    } finally {
      if (proxyServer && !proxyServer.killed) {
        proxyServer.kill('SIGTERM')
        await new Promise((r) => setTimeout(r, 200))
      }
      rmSync(proxyDir, { recursive: true, force: true })
    }
  }, 45_000)
})
