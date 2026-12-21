import { deflateSync } from 'node:zlib'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ModelCall, ModelResponse } from '#core/run-agent.js'
import { extractPdfText, PdfExtractError } from '#core/context/pdf-text.js'
import { contextPageHtml } from '#web/context-page.js'
import { radarPageHtml } from '#web/radar-page.js'
import { readNotes } from '#core/context/notes.js'
import { readLibrary } from '#core/context/library.js'
import { addLearnedRule, isNoOpRunResult, noteRunFinished } from '#core/context/run-notes.js'
import { getRunStore, type WorkflowRun } from '#core/workflow-runs.js'
import { runRadarScan, slugifyAgentName } from '#core/system-agents/radar.js'
import {
  computeOngoingBlips,
  dismissRadarCandidate,
  markRadarCandidateBuilt,
  readRadarState,
  runAndSaveRadarScan,
} from '#web/radar-admin.js'

const schedDir = () => process.env.LOOPENGINE_SCHEDULER_DIR!

function mockRadarModel(candidates: unknown[], summary = 'Found 2 repetitive workflows.'): ModelCall {
  return async (): Promise<ModelResponse> => ({
    stopReason: 'tool_use',
    content: [
      {
        type: 'tool_use',
        id: 'tu_radar_1',
        name: 'save_radar_candidates',
        input: { summary, candidates },
      },
    ],
  })
}

const sampleCandidate = (over: Record<string, unknown> = {}) => ({
  title: 'Shipping Inquiry Drafter',
  summary: 'Drafts tracking replies for incoming "Where is my order?" emails.',
  evidence: ['14 of 20 pasted emails ask for carrier tracking status'],
  hoursPerWeek: 3.5,
  risk: 'low',
  trigger: { kind: 'event', description: 'When a shipping email arrives' },
  asksFirst: ['Sending the customer email'],
  needsApps: ['Gmail'],
  exampleInputs: [
    'Hi, order #1042 still has not arrived, can you check?',
    'Where is my package for #1088?',
  ],
  agentDraft: {
    name: 'Shipping Inquiry Drafter!',
    displayName: 'Shipping Inquiry Drafter',
    systemPrompt: 'Look up order tracking and draft a concise reply. Always ask before sending.',
    workflowInstructions: '1. Extract order ID. 2. Check status. 3. Draft concise reply.',
  },
  ...over,
})

beforeEach(() => {
  rmSync(join(schedDir(), 'radar'), { recursive: true, force: true })
  rmSync(join(schedDir(), 'context'), { recursive: true, force: true })
  rmSync(join(schedDir(), 'workflow-runs'), { recursive: true, force: true })
})

describe('Agent Radar core & admin', () => {
  it('slugifies agent names and normalizes + ranks Radar candidates', async () => {
    expect(slugifyAgentName('Shipping Inquiry Drafter!!')).toBe('shipping-inquiry-drafter')

    const model = mockRadarModel([
      sampleCandidate({ title: 'Low Value', hoursPerWeek: 0.5, risk: 'high', agentDraft: { name: 'low-val', displayName: 'Low Value', systemPrompt: 'p', workflowInstructions: 'w' } }),
      sampleCandidate({ title: 'High Value', hoursPerWeek: 5, risk: 'low', agentDraft: { name: 'high-val', displayName: 'High Value', systemPrompt: 'p', workflowInstructions: 'w' } }),
    ])

    const res = await runRadarScan(model, {
      mode: 'sample',
      sourceLabel: 'emails.txt',
      signalText: '20 customer emails asking about order tracking.',
      connectedApps: [],
      existingAgents: [],
    })

    expect(res.candidates.length).toBe(2)
    expect(res.candidates[0]!.title).toBe('High Value')
    expect(res.candidates[0]!.agentDraft.name).toBe('high-val')
    expect(res.candidates[0]!.exampleInputs).toHaveLength(2)
    expect(res.candidates[0]!.evidence[0]).toContain('14 of 20')
  })

  it('auto-saves pasted samples into shared Context and manages candidate backlog states', async () => {
    const model = mockRadarModel([sampleCandidate()])
    const shortSample = 'From: alice@ex.com - Where is order #1042? From: bob@ex.com - Where is order #1088?'

    const { state, added } = await runAndSaveRadarScan(
      { projectDir: process.cwd(), modelCall: model, agents: [] },
      { mode: 'sample', sampleTitle: 'support-inbox.txt', sampleText: shortSample },
    )

    expect(added).toHaveLength(1)
    expect(state.candidates[0]!.status).toBe('suggested')
    // Auto-populated Context note (short sample)
    const notes = readNotes()
    expect(notes.some((n) => n.kind === 'sample' && n.text.includes('support-inbox.txt'))).toBe(true)

    // Large sample auto-populates Context Library doc
    const longSample = 'Email log entry asking about shipping status and tracking details.\n'.repeat(30)
    await runAndSaveRadarScan(
      { projectDir: process.cwd(), modelCall: model, agents: [] },
      { mode: 'sample', sampleTitle: 'big-export.csv', sampleText: longSample },
    )
    expect(readLibrary().some((d) => d.title.includes('big-export.csv'))).toBe(true)

    // Built & dismiss transitions
    const id1 = added[0]!.id
    markRadarCandidateBuilt(id1, 'shipping-inquiry-drafter')
    expect(readRadarState().candidates.find((c) => c.id === id1)?.status).toBe('built')
    expect(readRadarState().candidates.find((c) => c.id === id1)?.builtAgent).toBe('shipping-inquiry-drafter')

    const id2 = readRadarState().candidates.find((c) => c.status === 'suggested')!.id
    dismissRadarCandidate(id2)
    expect(readRadarState().candidates.find((c) => c.id === id2)?.status).toBe('dismissed')
  })

  it('computes ongoing Earned Graduation and Blind-Spot blips from live workflow runs', async () => {
    const store = getRunStore()
    const now = new Date().toISOString()

    // 5 straight clean good runs on agent-a -> triggers Earned Graduation blip
    for (let i = 0; i < 5; i++) {
      const run: WorkflowRun = {
        run_id: `run_grad_${i}`,
        agent: 'agent-a',
        workflow_id: 'main',
        source: 'manual',
        status: 'done',
        started_at: now,
        finished_at: now,
        result: 'Drafted tracking reply cleanly.',
        feedback: { verdict: 'good', edit: 'none', at: now },
      }
      await store.put(run)
    }

    // 2 runs asking the exact same human question on agent-b -> triggers Blind-Spot blip
    for (let i = 0; i < 2; i++) {
      const run: WorkflowRun = {
        run_id: `run_blind_${i}`,
        agent: 'agent-b',
        workflow_id: 'main',
        source: 'manual',
        status: 'done',
        started_at: now,
        finished_at: now,
        result: 'Replied after asking.',
        answers: [{ question: 'What is our return window for electronics?', answer: '30 days', at: now }],
      }
      await store.put(run)
    }

    const blips = await computeOngoingBlips(process.cwd(), [
      { name: 'agent-a', displayName: 'Shipping Bot', defaultDecision: 'ask', rules: [{ tool: 'send_email', decision: 'ask' }] },
      { name: 'agent-b', displayName: 'Returns Bot', defaultDecision: 'ask', rules: [] },
    ])

    const grad = blips.find((b) => b.kind === 'graduation')
    expect(grad).toBeTruthy()
    expect(grad!.agent).toBe('agent-a')
    expect(grad!.streak).toBe(5)

    const blind = blips.find((b) => b.kind === 'blind_spot')
    expect(blind).toBeTruthy()
    expect(blind!.agent).toBe('agent-b')
    expect(blind!.detail).toContain('return window')
  })

  it('filters routine no-op run results from Context and saves human_approved Learned Rules', () => {
    expect(isNoOpRunResult('Nothing new to report.')).toBe(true)
    expect(isNoOpRunResult('No new emails found today.')).toBe(true)
    expect(isNoOpRunResult('Drafted 3 shipping replies for orders #1042, #1043, #1044.')).toBe(false)

    // No-op run is skipped from Context notes
    noteRunFinished({
      agent: 'shipping-bot',
      name: 'Shipping check',
      ok: true,
      result: 'Nothing new.',
    })
    expect(readNotes()).toHaveLength(0)

    // Substantive run is saved with unreviewed trust by default
    noteRunFinished({
      agent: 'shipping-bot',
      name: 'Shipping check',
      ok: true,
      result: 'Found 4 delayed shipments on carrier UPS and drafted follow-ups.',
    })
    const notesAfterRun = readNotes()
    expect(notesAfterRun).toHaveLength(1)
    expect(notesAfterRun[0]!.trust).toBe('unreviewed')

    // Human-taught Learned Rule is saved with kind='rule' and trust='human_approved'
    const rule = addLearnedRule({
      agent: 'shipping-bot',
      workflow: 'main',
      rule: 'Always include the UPS tracking link and keep replies under 3 sentences.',
    })
    expect(rule).toBeTruthy()
    expect(rule!.kind).toBe('rule')
    expect(rule!.trust).toBe('human_approved')
    expect(readNotes().some((n) => n.id === rule!.id && n.trust === 'human_approved')).toBe(true)
  })

  it('extracts readable text from FlateDecode PDF streams and rejects invalid or image-only PDFs', () => {
    const content = Buffer.from('BT /F1 12 Tf 72 720 Td (Customer Support Refund Policy: 30 days) Tj [(Orders over ) -20 ($200 require approval)] TJ ET', 'latin1')
    const compressed = deflateSync(content)
    const pdf = Buffer.concat([
      Buffer.from('%PDF-1.4\n1 0 obj\n<< /Length ' + compressed.length + ' /Filter /FlateDecode >>\nstream\n', 'latin1'),
      compressed,
      Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
    ])

    const text = extractPdfText(pdf)
    expect(text).toContain('Customer Support Refund Policy: 30 days')
    expect(text).toContain('Orders over $200 require approval')

    expect(() => extractPdfText(Buffer.from('not a pdf file'))).toThrow(PdfExtractError)
    expect(() => extractPdfText(Buffer.from('%PDF-1.4\n1 0 obj\n<< /Subtype /Image >>\nstream\nXXXX\nendstream\n%%EOF'))).toThrow(PdfExtractError)
  })

  it('renders Pillar 1 Context plug-in hub, folded Structured data, and Radar autoscan handoff cleanly', () => {
    for (const html of [contextPageHtml, radarPageHtml]) {
      const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)
      expect(scripts.length).toBeGreaterThan(0)
      for (const s of scripts) expect(() => new Function(s)).not.toThrow()
    }
    expect(contextPageHtml).toContain('id="cxIntakeHub"')
    expect(contextPageHtml).toContain('id="cxMoreViews"')
    expect(contextPageHtml).toContain('/context/library/upload-pdf')
    expect(contextPageHtml).toContain('/radar?autoscan=context')
    expect(radarPageHtml).toContain('/radar/extract-pdf')
    expect(radarPageHtml).toContain('/radar/blips/graduate')
    expect(radarPageHtml).toContain("q.get('autoscan')")
  })
})
