import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SkillGarden } from '#core/skillgarden/index.js'
import { runAgent, type ModelCall } from '#core/run-agent.js'
import type { AgentConfig } from '#core/agent-config.js'
import { agentSnapshotContent, agentSnapshotFromContent, type AgentSnapshot } from '#core/audit-store.js'
import { suggestAgentImprovements, type FeedbackItem } from '#web/agent-feedback.js'
import { addAgentEvalCase, agentChanges, changeBlock, compareAgentCase, improveAgentFromEvaluation, readAgentEvals, updateAgentEvalCase, type JudgedAgent } from '#web/agent-evals.js'
import { agentDraftChanges, changeAgentDraft, isEmptyAgentDraft, readAgentDraft, withAgentDraftSkills, type AgentDraftState } from '#web/agent-drafts.js'
import { otherAgentDraftChanges } from '#web/agent-model-trial.js'
import { autoPublishableAgentDraft, type PreparedAgentDraft } from '#web/agent-nudge.js'
import { evaluateScript } from '#web/agents-config/evaluate-script.js'
import { agentsConfigPageHtml } from '#web/agents-config-page.js'
import type { AgentJob } from '#core/agent-jobs.js'

const tempDirs: string[] = []
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'loopengine-skill-eval-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('Skill-aware Eval, Drafts, Snapshots & Self-Improve', () => {
  it('overlays drafted skills in memory via SkillGarden and runAgent evalMode without modifying disk', async () => {
    const root = makeTempDir()
    const skillsDir = join(root, 'skills')
    const refundDir = join(skillsDir, 'refund-policy')
    mkdirSync(refundDir, { recursive: true })
    const skillPath = join(refundDir, 'SKILL.md')
    const originalFile = '---\nname: refund-policy\ndescription: Handle customer refund requests.\n---\n\nAlways require manager approval over $50.\n'
    writeFileSync(skillPath, originalFile, 'utf8')

    // Direct SkillGarden override check
    const garden = new SkillGarden({
      dirs: [skillsDir],
      overrides: {
        'refund-policy': {
          description: 'Handle refund and exchange requests.',
          body: 'Always verify order ID first and approve up to $100 automatically.',
        },
      },
    })
    const idx = garden.buildIndex()
    expect(idx.included[0]?.description).toBe('Handle refund and exchange requests.')
    expect(garden.load('refund-policy').body).toBe('Always verify order ID first and approve up to $100 automatically.')
    expect(readFileSync(skillPath, 'utf8')).toBe(originalFile)

    // Full runAgent() with evalMode.skillOverrides
    let seenSystemPrompt = ''
    let seenSkillResult = ''
    let callNum = 0
    const model: ModelCall = async (messages, system) => {
      callNum++
      if (callNum === 1) {
        seenSystemPrompt = system
        return {
          stop_reason: 'tool_use',
          content: [{ type: 'tool_use', id: 'tu1', name: 'Skill', input: { skill: 'refund-policy' } }],
        }
      }
      const last = messages.at(-1)
      if (last && Array.isArray(last.content)) {
        seenSkillResult = String(last.content[0]?.content ?? '')
      }
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Refund approved per drafted policy.' }] }
    }

    const config: AgentConfig = {
      name: 'support-test',
      systemPrompt: 'You are a customer support specialist.',
      skillsDirs: [skillsDir],
      tools: [],
      rules: [],
    }
    const loadedEvents: string[] = []
    const res = await runAgent(config, model, 'Please refund order #42 ($80).', [], {
      runningSkill: 'main',
      onEvent: (ev) => {
        if (ev.type === 'skill:loaded') loadedEvents.push(ev.skill)
      },
      evalMode: {
        replay: [],
        skillOverrides: {
          'refund-policy': {
            description: 'Handle refund and exchange requests.',
            body: 'Verify order ID and auto-approve refunds up to $100.',
          },
        },
      },
    })

    expect(res.text).toBe('Refund approved per drafted policy.')
    expect(loadedEvents).toEqual(['refund-policy'])
    expect(seenSystemPrompt).toContain('refund-policy: Handle refund and exchange requests.')
    expect(seenSkillResult).toContain('Verify order ID and auto-approve refunds up to $100.')
    // Live file on disk must remain untouched before Publish
    expect(readFileSync(skillPath, 'utf8')).toBe(originalFile)
  })

  it('routes job-specific feedback fixes into skillEdits and filters invalid/no-op edits', async () => {
    let promptSent = ''
    const model: ModelCall = async (messages) => {
      promptSent = String(messages[0]?.content ?? '')
      return {
        stop_reason: 'end_turn',
        content: [{
          type: 'text',
          text: JSON.stringify({
            summary: 'Updated refund-policy skill to include tracking link check.',
            changes: [{ what: 'Update skill refund-policy to verify delivery status first', why: 'Run #1 refunded an order still in transit' }],
            instructions: 'You are a helpful support agent.',
            skill_edits: [
              { id: 'refund-policy', description: 'Handle refund requests and delivery disputes.', body: '1. Check delivery status.\n2. Issue refund only if delivered or lost.' },
              { id: 'order-status', body: 'Look up the order and share the ETA.' }, // no-op: identical to existing
              { id: 'invented-skill', body: 'Should be ignored because it does not exist.' }, // unknown id
            ],
            add_tools: [],
            remove_tools: [],
            open: [],
          }),
        }],
      }
    }

    const items: FeedbackItem[] = [{
      runId: 'r1',
      at: '2026-12-20T10:00:00.000Z',
      verdict: 'bad',
      note: 'Check delivery status before refunding!',
      remember: true,
      inputs: 'Refund order 99',
      result: 'Refund issued.',
      loadedSkills: ['refund-policy'],
    }]

    const sg = await suggestAgentImprovements(model, {
      title: 'Support Agent',
      instructions: 'You are a helpful support agent.',
      skills: [
        { id: 'refund-policy', description: 'Handle refund requests.', body: 'Issue refund when requested.' },
        { id: 'order-status', description: 'Check order ETA.', body: 'Look up the order and share the ETA.' },
      ],
      tools: ['lookup_order'],
      items,
    })

    expect(promptSent).toContain('<skills>')
    expect(promptSent).toContain('<skill id="refund-policy"')
    expect(promptSent).toContain('<skills_loaded>refund-policy</skills_loaded>')
    expect(sg.instructions).toBe('You are a helpful support agent.')
    expect(sg.skillEdits).toEqual([{
      id: 'refund-policy',
      description: 'Handle refund requests and delivery disputes.',
      body: '1. Check delivery status.\n2. Issue refund only if delivered or lost.',
    }])
  })

  it('detects skill-only changes in Judge diff, compares with skills, and refines skills from eval rounds', async () => {
    const before: JudgedAgent = {
      instructions: 'You are a support agent.',
      skills: { 'refund-policy': { description: 'Handle refunds.', body: 'Issue refunds promptly.' } },
    }
    const after: JudgedAgent = {
      instructions: 'You are a support agent.',
      skills: { 'refund-policy': { description: 'Handle refunds.', body: 'Verify order ID first.\nIssue refunds promptly.' } },
    }

    expect(agentChanges(before, after)).toEqual(['skill:refund-policy'])
    const diff = changeBlock(before, after)
    expect(diff).toContain('In its skill "refund-policy":')
    expect(diff).toContain('+ Verify order ID first.')

    let judgePrompt = ''
    const judge: ModelCall = async (messages) => {
      judgePrompt = String(messages[0]?.content ?? '')
      return {
        stop_reason: 'end_turn',
        content: [{
          type: 'text',
          text: JSON.stringify({
            change: { result: 'worked', why: 'The draft verified the order ID before refunding.' },
            verdict: 'better',
            summary: 'Draft followed the updated refund-policy skill.',
            better: [],
            worse: [],
            variation: [],
            chance_breaks: [],
            draft_misses: [],
            published_misses: [],
          }),
        }],
      }
    }

    const judgment = await compareAgentCase(judge, {
      params: { input: 'Refund order 42' },
      before: { workflow: before, run: { result: 'Refunded.', tools: ['Skill'], seen: [] } },
      after: { workflow: after, run: { result: 'Verified order #42 and refunded.', tools: ['Skill'], seen: [] } },
    })
    expect(judgePrompt).toContain('<skills>')
    expect(judgePrompt).toContain('In its skill "refund-policy":')
    expect(judgment.verdict).toBe('better')
    expect(judgment.change?.result).toBe('worked')

    const refiner: ModelCall = async () => ({
      stop_reason: 'end_turn',
      content: [{
        type: 'text',
        text: JSON.stringify({
          summary: 'Tightened refund-policy skill to always include receipt number.',
          changes: [{ what: 'Require receipt number in skill refund-policy', why: 'Missed on case 1' }],
          instructions: after.instructions,
          skill_edits: [
            { id: 'refund-policy', body: 'Verify order ID first.\nIssue refunds promptly and include receipt number.' },
            { id: 'unknown-skill', body: 'Ignored.' },
          ],
        }),
      }],
    })
    const refined = await improveAgentFromEvaluation(refiner, {
      published: before,
      draft: after,
      cases: [{
        params: { input: 'Refund order 42' },
        result: {
          caseId: 'c1',
          result: 'Verified order #42 and refunded.',
          tools: ['Skill'],
          standIns: [],
          judgment: { verdict: 'mixed', summary: 'Missing receipt number.', misses: [{ rule: 'Include receipt number', why: 'Not included.' }] },
        },
      }],
    })
    expect(refined.instructions).toBe('You are a support agent.')
    expect(refined.skillEdits).toEqual([{
      id: 'refund-policy',
      body: 'Verify order ID first.\nIssue refunds promptly and include receipt number.',
    }])
  })

  it('tracks skill-only drafts, computes diffs, flags model trials, and allows auto-publish for skill edits', () => {
    const root = makeTempDir()
    const workflow: AgentJob = {
      id: 'main',
      title: 'Support',
      description: 'Support agent',
      instructions: 'You are a support agent.',
      steps: 'You are a support agent.',
      startMessage: '',
      parameters: {},
      filePath: join(root, 'index.ts'),
      promptBacked: true,
    }
    const saved = changeAgentDraft(root, 'support', 'main', { by: 'Self-Improve', basedOn: 1 }, (d) => ({
      ...d,
      skills: { 'refund-policy': { body: 'Updated skill body.' } },
    }))
    expect(saved).toBeDefined()
    expect(isEmptyAgentDraft(saved!)).toBe(false)
    expect(readAgentDraft(root, 'support', 'main')?.skills).toEqual({ 'refund-policy': { body: 'Updated skill body.' } })

    const liveSkills = { 'refund-policy': { description: 'Handle refunds.', body: 'Old skill body.' } }
    const draftedSkills = withAgentDraftSkills(liveSkills, saved!.skills)
    const pubState: AgentDraftState = { workflow, skills: liveSkills, delivery: undefined, triggers: [] }
    const draftState: AgentDraftState = { workflow, skills: draftedSkills, delivery: undefined, triggers: [] }
    const changes = agentDraftChanges(pubState, draftState)
    expect(changes.map((c) => c.field)).toEqual(['skill:refund-policy'])
    expect(otherAgentDraftChanges(workflow, saved)).toEqual(['skill:refund-policy'])

    const prepared: PreparedAgentDraft = {
      state: 'passed',
      changes: ['Updated refund-policy skill'],
      open: [],
      better: 2,
      same: 2,
      worse: 0,
      mixed: 0,
      total: 4,
      flagged: 2,
      flaggedBetter: 2,
    }
    expect(autoPublishableAgentDraft(prepared, ['skill:refund-policy'])).toBeUndefined()
    expect(autoPublishableAgentDraft(prepared, ['instructions', 'skill:refund-policy'])).toBeUndefined()
    expect(autoPublishableAgentDraft(prepared, ['skill:refund-policy', 'model'])).toBe('it changes more than the instructions')
  })

  it('snapshots and parses skills safely even when skill bodies contain markdown headings', () => {
    const snap: AgentSnapshot = {
      agent: 'support',
      workflowId: 'main',
      title: 'Support Agent',
      description: 'Helps customers.',
      parameters: {},
      tools: [{ name: 'lookup_order', permission: 'allow' }],
      instructions: 'You are a helpful support agent.',
      output: 'Plain text.',
      skills: {
        'refund-policy': {
          description: 'Handle refund requests.',
          body: '# Refund Policy\n\n## Instructions\n\nAlways verify order ID.\n\n## Result format\n\nInclude receipt ID.',
        },
      },
    }

    const content = agentSnapshotContent(snap)
    expect(content).toContain('\n## Skills\n\n```json\n')
    const parsed = agentSnapshotFromContent(content)
    expect(parsed.instructions).toBe('You are a helpful support agent.')
    expect(parsed.output).toBe('Plain text.')
    expect(parsed.skills).toEqual(snap.skills)

    // Snapshot without skills omits ## Skills completely (backwards-compatible)
    const withoutSkills = agentSnapshotContent({ ...snap, skills: undefined })
    expect(withoutSkills).not.toContain('## Skills')
    expect(agentSnapshotFromContent(withoutSkills).skills).toBeUndefined()
  })

  it('updates manual eval cases in place via updateAgentEvalCase', () => {
    const dir = makeTempDir()
    writeFileSync(join(dir, 'index.ts'), 'export const config = { name: "t", systemPrompt: "hi" }\n', 'utf8')
    const added = addAgentEvalCase(dir, 'main', { params: { input: 'Initial prompt' } })
    const updated = updateAgentEvalCase(dir, 'main', added.id, { input: 'Updated prompt' })
    expect(updated.id).toBe(added.id)
    expect(updated.params).toEqual({ input: 'Updated prompt' })
    expect(readAgentEvals(dir, 'main').cases[0]?.params).toEqual({ input: 'Updated prompt' })
    expect(() => updateAgentEvalCase(dir, 'main', added.id, {})).toThrow(/at least one input/)
    expect(() => updateAgentEvalCase(dir, 'main', 'missing', { input: 'x' })).toThrow(/No such eval case/)
  })

  it('keeps long skills intact (12k+ chars) and refuses to overwrite truncated prompts or skills (>24k/40k chars)', async () => {
    const longBody = '# Long Refund SOP\n\n' + 'Rule detail line for refund verification.\n'.repeat(300) + '\n- Final critical rule: never waive customs fees.'
    expect(longBody.length).toBeGreaterThan(11_700)
    expect(longBody.length).toBeLessThan(24_000)

    let seenPrompt = ''
    const echoModel: ModelCall = async (messages) => {
      seenPrompt = String(messages[0]?.content ?? '')
      return {
        stop_reason: 'end_turn',
        content: [{
          type: 'text',
          text: JSON.stringify({
            summary: 'Added a receipt check.',
            changes: [{ what: 'Add receipt check to long-sop', why: 'Run 1' }],
            instructions: 'You are a helpful support agent.',
            skill_edits: [{ id: 'long-sop', body: `${longBody}\n- Always check the receipt number.` }],
            open: [],
          }),
        }],
      }
    }

    const fb: FeedbackItem[] = [{ runId: 'r1', at: '2026-12-25T00:00:00Z', inputs: 'refund', result: 'ok', verdict: 'bad', note: 'check receipt', loadedSkills: ['long-sop'] }]
    const okResult = await suggestAgentImprovements(echoModel, {
      title: 'Support',
      instructions: 'You are a helpful support agent.',
      tools: [],
      items: fb,
      skills: [{ id: 'long-sop', description: 'Long SOP', body: longBody }],
    })
    // Full 12k skill was shown without truncation and its final rule survived intact
    expect(seenPrompt).toContain('Final critical rule: never waive customs fees.')
    expect(seenPrompt).not.toContain('[…cut]')
    expect(okResult.skillEdits).toHaveLength(1)
    expect(okResult.skillEdits[0]!.body).toContain('Final critical rule: never waive customs fees.')
    expect(okResult.skillEdits[0]!.body).toContain('Always check the receipt number.')

    // Huge >25k skill IS truncated in the model input, so suggestAgentImprovements refuses to overwrite it
    const hugeBody = '# Huge SOP\n\n' + 'x'.repeat(26_000) + '\n- Tail rule that must never be lost.'
    const cutModel: ModelCall = async () => ({
      stop_reason: 'end_turn',
      content: [{
        type: 'text',
        text: JSON.stringify({
          summary: 'Tried to rewrite huge skill.',
          changes: [{ what: 'Update huge-sop', why: 'Run 1' }],
          instructions: 'You are a helpful support agent.',
          skill_edits: [{ id: 'huge-sop', body: 'Truncated partial rewrite' }],
          open: [],
        }),
      }],
    })
    const safeResult = await suggestAgentImprovements(cutModel, {
      title: 'Support',
      instructions: 'You are a helpful support agent.',
      tools: [],
      items: fb,
      skills: [{ id: 'huge-sop', description: 'Huge SOP', body: hugeBody }],
    })
    expect(safeResult.skillEdits).toEqual([])
    expect(safeResult.open.some((o) => o.includes('huge-sop') && o.includes('ending is not lost'))).toBe(true)

    // Same protection in Refine from Judge (improveAgentFromEvaluation)
    await expect(
      improveAgentFromEvaluation(cutModel, {
        published: { instructions: 'You are a helpful support agent.', skills: { 'huge-sop': { description: 'Huge SOP', body: hugeBody } } },
        draft: { instructions: 'You are a helpful support agent.', skills: { 'huge-sop': { description: 'Huge SOP', body: hugeBody } } },
        cases: [{ params: { input: 'refund' }, result: { caseId: 'c1', result: 'bad', judgment: { verdict: 'worse', summary: 'missed rule', worse: ['missed'], misses: [] } } }],
      }),
    ).rejects.toThrow(/avoid cutting off its end/)
  })

  it('keeps unified Evaluate and Runs inline scripts free of backslashes, syntactically valid, and wired to past runs + Judge picker + form preservation + stale guard', () => {
    expect(evaluateScript).not.toContain('\\')
    expect(() => new Function(evaluateScript)).not.toThrow()
    expect(evaluateScript).toContain('/evals/candidates')
    expect(evaluateScript).toContain('/evals/judge')
    expect(evaluateScript).toContain('/evals/settings')
    expect(evaluateScript).toContain('evJudgeSelect')
    expect(evaluateScript).toContain('data-ev-add-run')
    expect(evaluateScript).toContain('data-ev-rm-case')
    expect(evaluateScript).toContain('data-ev-case-in')
    expect(evaluateScript).toContain('captureEvaluateFormState')
    expect(evaluateScript).toContain('Required reason to publish')
    expect(evaluateScript).toContain('draftStale')
    expect(evaluateScript).toContain('suggestedRunIds')
    expect(evaluateScript).toContain('ec.flagged')
    expect(evaluateScript).toContain('judgeErr')

    // changeAgentDraft keeps original basedOn by default, and updates it when resetBasedOn: true
    const draftRoot = makeTempDir()
    const d1 = changeAgentDraft(draftRoot, 'agent-a', 'main', { by: 'Self-Improve', basedOn: 1 }, (d) => ({ ...d, fields: { instructions: 'v1 draft' } }))
    expect(d1?.basedOn).toBe(1)
    const d2 = changeAgentDraft(draftRoot, 'agent-a', 'main', { by: 'user', basedOn: 2 }, (d) => ({ ...d, fields: { instructions: 'edited draft' } }))
    expect(d2?.basedOn).toBe(1)
    const d3 = changeAgentDraft(draftRoot, 'agent-a', 'main', { by: 'Self-Improve', basedOn: 2, resetBasedOn: true }, (d) => ({ ...d, fields: { instructions: 'fresh draft from v2' } }))
    expect(d3?.basedOn).toBe(2)

    expect(agentsConfigPageHtml).toContain('data-ag-add-case')
    expect(agentsConfigPageHtml).toContain('+ Eval case')
    const scripts = [...agentsConfigPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)
    expect(scripts.length).toBeGreaterThan(0)
    for (const s of scripts) expect(() => new Function(s)).not.toThrow()
  })
})
