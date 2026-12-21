import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  createSpace,
  DEFAULT_SPACE_ID,
  deleteSpace,
  getAgentSpace,
  listAgentSpaces,
  readSpaces,
  renameSpace,
  setAgentSpace,
  SpaceError,
} from '../core/spaces.js'
import { addNote, searchNotes } from '../core/context/notes.js'
import { createDoc, readLibrary, searchLibrary } from '../core/context/library.js'
import { createPerson, readPeople } from '../core/context/people.js'
import { createPlan, planViews } from '../core/context/plans.js'
import { readProfile, writeSpaceProfile } from '../core/context/targets.js'
import { addLearnedRule } from '../core/context/run-notes.js'
import { createContextTools } from '../core/system-tools/context.js'
import { readRadarState, runAndSaveRadarScan } from '../web/radar-admin.js'
import { createSpacesRoutes } from '../web/http/spaces-routes.js'
import { createContextRoutes } from '../web/http/context-routes.js'
import { createRadarRoutes } from '../web/http/radar-routes.js'
import { consoleShellScript, consoleSidebarHtml } from '../web/console-shell.js'
import { contextPageHtml } from '../web/context-page.js'
import { radarPageHtml } from '../web/radar-page.js'
import { agentsListPageHtml } from '../web/agents-list-page.js'
import { inboxPageHtml } from '../web/inbox-page.js'
import { agentsConfigPageHtml } from '../web/agents-config-page.js'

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
  return {
    res,
    status: () => code,
    json: () => JSON.parse(raw || '{}') as Record<string, unknown>,
  }
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c))
  const text = Buffer.concat(chunks).toString('utf8').trim()
  return text ? (JSON.parse(text) as Record<string, unknown>) : {}
}

describe('Spaces: store, per-space Context & Radar isolation, routes, and console UI', () => {
  let dir: string
  let prevSched: string | undefined
  let prevCwd: string

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'le-spaces-'))
    prevSched = process.env.LOOPENGINE_SCHEDULER_DIR
    process.env.LOOPENGINE_SCHEDULER_DIR = path.join(dir, '.loopengine')
    prevCwd = process.cwd()
    process.chdir(dir)
  })

  afterEach(() => {
    process.chdir(prevCwd)
    if (prevSched === undefined) delete process.env.LOOPENGINE_SCHEDULER_DIR
    else process.env.LOOPENGINE_SCHEDULER_DIR = prevSched
    rmSync(dir, { recursive: true, force: true })
  })

  it('starts with a renameable default space, creates/renames/deletes spaces, and re-homes agents on delete', () => {
    expect(readSpaces()).toMatchObject([{ id: DEFAULT_SPACE_ID, name: 'Default' }])
    expect(getAgentSpace('legacy-agent')).toBe(DEFAULT_SPACE_ID)

    // Default space can be renamed while preserving id === "default"
    const renamedDefault = renameSpace('default', { name: 'Customer Service', description: 'Support inbox & refunds' })
    expect(renamedDefault.id).toBe('default')
    expect(renamedDefault.name).toBe('Customer Service')
    expect(readSpaces()[0]!.name).toBe('Customer Service')

    // Default space cannot be deleted
    expect(() => deleteSpace('default')).toThrow(SpaceError)

    // Create custom spaces and handle duplicate slugs gracefully
    const ads = createSpace({ name: 'Ads & Growth' })
    expect(ads.id).toBe('ads-growth')
    const ads2 = createSpace({ name: 'Ads & Growth' })
    expect(ads2.id).toBe('ads-growth-2')

    // Move agent into custom space, then delete space -> agent safely returns to default
    setAgentSpace('meta-buyer', ads.id)
    expect(getAgentSpace('meta-buyer')).toBe('ads-growth')
    expect(listAgentSpaces()).toEqual({ 'meta-buyer': 'ads-growth' })

    deleteSpace(ads.id)
    expect(getAgentSpace('meta-buyer')).toBe('default')
    expect(listAgentSpaces()).toEqual({})
  })

  it('isolates Context items and runtime agent context tools per space while legacy untagged items stay in default', async () => {
    const ads = createSpace({ name: 'Ads' })

    // Legacy untagged items -> default space
    addNote({ kind: 'fact', text: 'Support SLA is 4 hours for VIP orders' }, 'person')
    createDoc({ title: 'Refund Policy', type: 'policy', text: 'Full refund within 30 days for unopened items.' })
    createPerson({ name: 'Alice Support', role: 'Support Lead' })
    createPlan({ type: 'project', name: 'Reduce ticket backlog' })

    // Ads space items
    addNote({ kind: 'fact', text: 'Pause Meta campaigns when CPA exceeds $45', space: ads.id }, 'person')
    createDoc({ title: 'Q4 Media Plan', type: 'other', text: 'Allocate $12,000/month to Meta retargeting.', space: ads.id })
    createPerson({ name: 'Bob Growth', role: 'Performance Marketer', space: ads.id })
    createPlan({ type: 'project', name: 'Refresh creative hooks', space: ads.id })
    writeSpaceProfile(ads.id, { about: 'Paid acquisition across Meta and Google Ads.' })

    // Store queries isolate by space
    expect(searchNotes({ space: 'default' }).map((n) => n.text)).toEqual(['Support SLA is 4 hours for VIP orders'])
    expect(searchNotes({ space: ads.id }).map((n) => n.text)).toEqual(['Pause Meta campaigns when CPA exceeds $45'])
    expect(searchLibrary('Meta', undefined, 10, true, 'default')).toEqual([])
    expect(searchLibrary('Meta', undefined, 10, true, ads.id).map((d) => d.title)).toEqual(['Q4 Media Plan'])
    expect(readProfile(ads.id).about).toContain('Paid acquisition')
    expect(readProfile('default').about).toBe('')

    // Agent in Ads space gets runtime context tools scoped exclusively to Ads
    setAgentSpace('ads-agent', ads.id)
    const tools = createContextTools('ads-agent', {})
    const byName = (n: string) => tools.find((t) => t.name === n)!

    const searchRes = JSON.parse(await byName('system_context_search').execute({}, {} as never)) as { notes: { text: string }[] }
    expect(searchRes.notes.map((n) => n.text)).toEqual(['Pause Meta campaigns when CPA exceeds $45'])

    const docsRes = JSON.parse(await byName('system_context_documents').execute({}, {} as never)) as { documents: { title: string }[] }
    expect(docsRes.documents.map((d) => d.title)).toEqual(['Q4 Media Plan'])

    const pplRes = JSON.parse(await byName('system_context_people').execute({}, {} as never)) as { people: { name: string }[] }
    expect(pplRes.people.map((p) => p.name)).toEqual(['Bob Growth'])

    const targetsRes = JSON.parse(await byName('system_context_targets').execute({}, {} as never)) as { profile: { about: string } }
    expect(targetsRes.profile.about).toContain('Paid acquisition')

    // Writing a note & Learned Rule from ads-agent stays inside Ads space
    await byName('system_context_note').execute({ kind: 'report', text: 'Meta ROAS hit 3.4x today' }, {} as never)
    addLearnedRule({ agent: 'ads-agent', rule: 'Never raise daily ad budget more than 20% in one step' })

    expect(searchNotes({ space: ads.id }).length).toBe(3)
    expect(searchNotes({ space: 'default' }).length).toBe(1)
  })

  it('isolates Radar state and sample auto-saves per space while keeping default at radar/state.json', async () => {
    const ads = createSpace({ name: 'Ads' })
    const fakeModel = async () => ({
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify({
            summary: 'Found 1 recurring job.',
            candidates: [
              {
                title: 'CPA Guard',
                summary: 'Monitors daily ad CPA spikes and pauses wasteful ad sets.',
                evidence: ['Repeated CPA reviews in sample'],
                hoursPerWeek: 3,
                risk: 'low',
                trigger: { kind: 'schedule', every: '24h', description: 'Every morning' },
                asksFirst: ['Pausing live campaigns'],
                exampleInputs: ['Meta CPA jumped to $58 on Campaign A'],
                agentDraft: {
                  name: 'cpa-guard',
                  displayName: 'CPA Guard',
                  systemPrompt: 'Watch campaign CPA and draft pause recommendations.',
                  workflowInstructions: 'Check CPA vs $45 target.',
                },
              },
            ],
          }),
        },
      ],
    })

    await runAndSaveRadarScan(
      { projectDir: dir, modelCall: fakeModel as never, agents: [] },
      { mode: 'sample', space: 'default', sampleTitle: 'Support inbox', sampleText: 'Order #102 where is my package? Order #103 where is my package?' },
    )
    await runAndSaveRadarScan(
      { projectDir: dir, modelCall: fakeModel as never, agents: [] },
      { mode: 'sample', space: ads.id, sampleTitle: 'Meta CPA log', sampleText: 'Campaign A CPA $58 vs $45 cap; Campaign B CPA $31.' },
    )

    expect(existsSync(path.join(dir, '.loopengine', 'radar', 'state.json'))).toBe(true)
    expect(existsSync(path.join(dir, '.loopengine', 'radar', 'spaces', 'ads', 'state.json'))).toBe(true)

    expect(readRadarState('default').lastSource).toBe('Support inbox')
    expect(readRadarState(ads.id).lastSource).toBe('Meta CPA log')
    expect(searchNotes({ space: ads.id }).some((n) => n.text.includes('Meta CPA log'))).toBe(true)
    expect(searchNotes({ space: 'default' }).some((n) => n.text.includes('Meta CPA log'))).toBe(false)
  })

  it('serves Spaces, Context, and Radar HTTP routes with full space scoping', async () => {
    const spacesRoutes = createSpacesRoutes({
      readJsonBody: readJson,
      getEntry: (name) => (name === 'support-bot' ? { name } : undefined),
    })

    // Rename default space via HTTP PUT /spaces/default
    const rRen = mockRes()
    expect(await spacesRoutes.handle(mockReq('PUT', '/spaces/default', { name: 'Support' }), rRen.res, '/spaces/default')).toBe(true)
    expect(rRen.status()).toBe(200)
    expect((rRen.json().space as { name: string }).name).toBe('Support')

    // Create Ads space via HTTP POST /spaces
    const rNew = mockRes()
    expect(await spacesRoutes.handle(mockReq('POST', '/spaces', { name: 'Ads' }), rNew.res, '/spaces')).toBe(true)
    expect(rNew.status()).toBe(201)
    expect((rNew.json().space as { id: string }).id).toBe('ads')

    // Move agent via HTTP PUT /agents/:name/space
    const rMove = mockRes()
    expect(await spacesRoutes.handle(mockReq('PUT', '/agents/support-bot/space', { space: 'ads' }), rMove.res, '/agents/support-bot/space')).toBe(true)
    expect(rMove.status()).toBe(200)
    expect(getAgentSpace('support-bot')).toBe('ads')

    // Deleting default via HTTP returns 400
    const rDelDef = mockRes()
    expect(await spacesRoutes.handle(mockReq('DELETE', '/spaces/default'), rDelDef.res, '/spaces/default')).toBe(true)
    expect(rDelDef.status()).toBe(400)

    // Context HTTP routes filter by ?space= and write per-space profile
    let defaultProfileSaved = ''
    const contextRoutes = createContextRoutes({
      readJsonBody: readJson,
      secretsProtected: false,
      setSecret: async () => {},
      unsetSecret: async () => {},
      writeProfile: (inp) => {
        defaultProfileSaved = String(inp.about ?? '')
        return { about: defaultProfileSaved }
      },
    })
    const rProfAds = mockRes()
    await contextRoutes.handleContextRoute(mockReq('PUT', '/context/profile', { space: 'ads', about: 'Ads space overview' }), rProfAds.res, '/context/profile')
    expect(rProfAds.status()).toBe(200)
    expect(defaultProfileSaved).toBe('')
    expect(readProfile('ads').about).toBe('Ads space overview')

    const rNoteAds = mockRes()
    await contextRoutes.handleContextRoute(mockReq('POST', '/context/notes', { kind: 'fact', text: 'Ads-only note', space: 'ads' }), rNoteAds.res, '/context/notes')
    expect(rNoteAds.status()).toBe(201)

    const rGetDef = mockRes()
    await contextRoutes.handleContextRoute(mockReq('GET', '/context/notes?space=default'), rGetDef.res, '/context/notes')
    expect((rGetDef.json().notes as unknown[]).length).toBe(0)

    const rGetAds = mockRes()
    await contextRoutes.handleContextRoute(mockReq('GET', '/context/notes?space=ads'), rGetAds.res, '/context/notes')
    expect((rGetAds.json().notes as { text: string }[]).map((n) => n.text)).toEqual(['Ads-only note'])

    // Building an agent via POST /agents/build assigns it to the chosen space
    const radarRoutes = createRadarRoutes({
      projectDir: () => dir,
      radarPageHtml: () => radarPageHtml,
      readJsonBody: readJson,
      pickModelCall: () => undefined,
      pickDefaultModel: () => undefined,
      listAgentSummaries: () => [],
      getEntry: () => undefined,
      registerNewAgent: async () => true,
      reloadAgent: async () => {},
      attachToolLive: () => {},
    })
    const rBuild = mockRes()
    await radarRoutes.handle(
      mockReq('POST', '/agents/build', { name: 'ad-copy-tester', displayName: 'Ad Copy Tester', space: 'ads', instructions: 'Draft ad copy.' }),
      rBuild.res,
      '/agents/build',
    )
    expect(rBuild.status()).toBe(200)
    expect(rBuild.json().space).toBe('ads')
    expect(getAgentSpace('ad-copy-tester')).toBe('ads')
  })

  it('parses all Space-wired console page scripts cleanly and exposes Space UI hooks', () => {
    expect(consoleSidebarHtml).toContain('id="leSpaceBar"')
    expect(consoleSidebarHtml).toContain('id="leSpaceRenameForm"')
    expect(consoleSidebarHtml).toContain('id="leSpaceNewForm"')
    expect(inboxPageHtml).toContain('id="ibSpaceSeg"')
    expect(agentsConfigPageHtml).toContain('id="agentSpaceSelect"')
    expect(contextPageHtml).toContain('id="cxSpacePill"')
    expect(radarPageHtml).toContain('id="rdSpacePill"')
    expect(agentsListPageHtml).toContain('id="agSpacePill"')

    for (const html of [consoleShellScript, contextPageHtml, radarPageHtml, agentsListPageHtml, inboxPageHtml, agentsConfigPageHtml]) {
      const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)
      expect(scripts.length).toBeGreaterThan(0)
      for (const s of scripts) {
        expect(() => new Function(s)).not.toThrow()
      }
    }
    // Regression guard: initial renderSpaces() before GET /spaces returns must never overwrite activeSpace back to 'default'
    expect(consoleShellScript).toContain("var cached = recall('spaces')")
    expect(consoleShellScript).not.toContain('if (cur.id !== activeSpace) activeSpace = cur.id')
  })
})
