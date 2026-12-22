import { describe, expect, it } from 'vitest'
import type { AgentJob } from '#core/agent-jobs.js'
import type { EvalRound } from '#web/agent-evals.js'
import { agentModelOptions, otherAgentDraftChanges, withTriedAgentModel } from '#web/agent-model-trial.js'

const available = [{ provider: 'openai', models: ['gpt-5', 'gpt-5-mini'] }, { provider: 'anthropic', models: ['claude-sonnet-5-5'] }]
const NOW = Date.parse('2026-12-02T00:00:00Z')

const round = (model: string, at: string, verdicts: ('better' | 'same' | 'worse' | 'mixed')[]): EvalRound => ({
  at, mode: 'compare', model, judge: 'x', workflowVersion: 3,
  cases: verdicts.map((verdict, i) => ({ caseId: `c${i}`, judgment: { verdict, summary: '', misses: [] } })) as EvalRound['cases'],
})

describe('trying another model on a workflow', () => {
  it('offers every model but the one it runs on; the first time, none is new', () => {
    const { options, seen } = agentModelOptions({ available, current: 'openai gpt-5', rounds: [], now: NOW })
    expect(options.map((o) => `${o.provider} ${o.model}`)).toEqual(['openai gpt-5-mini', 'anthropic claude-sonnet-5-5'])
    expect(options.every((o) => !o.new)).toBe(true)
    expect(Object.keys(seen)).toHaveLength(3)
  })

  it('marks a model added since as new, first, for 30 days', () => {
    const { seen } = agentModelOptions({ available, current: 'openai gpt-5', rounds: [], now: NOW })
    const later = [...available, { provider: 'gemini', models: ['gemini-3-pro'] }]
    const { options, seen: after } = agentModelOptions({ available: later, current: 'openai gpt-5', rounds: [], seen, now: NOW })
    expect(options[0]).toMatchObject({ provider: 'gemini', model: 'gemini-3-pro', new: true })
    expect(agentModelOptions({ available: later, current: 'openai gpt-5', rounds: [], seen: after, now: NOW + 31 * 86_400_000 }).options[0]!.new).toBe(false)
  })

  it('says how each model did the last time it was tried', () => {
    const rounds = [round('anthropic claude-sonnet-5-5', '2026-11-20T00:00:00Z', ['worse']), round('anthropic claude-sonnet-5-5', '2026-11-28T00:00:00Z', ['better', 'better', 'same', 'worse'])]
    const { options } = agentModelOptions({ available, current: 'openai gpt-5', rounds, now: NOW })
    expect(options.find((o) => o.provider === 'anthropic')!.tried).toEqual({ at: '2026-11-28T00:00:00Z', better: 2, same: 1, worse: 1, mixed: 0, workflowVersion: 3 })
    expect(options.find((o) => o.model === 'gpt-5-mini')!.tried).toBeUndefined()
  })

  it('tries a model only on a draft that changes nothing else', () => {
    const workflow = { id: 'w', title: 'W', description: '', startMessage: '', trigger: '', parameters: {}, steps: 'Do it.', instructions: 'Do it.' } as AgentJob
    expect(otherAgentDraftChanges(workflow, undefined)).toEqual([])
    expect(otherAgentDraftChanges(workflow, { savedAt: 'x', fields: { model: { provider: 'openai', model: 'gpt-5-mini' } } })).toEqual([])
    expect(otherAgentDraftChanges(workflow, { savedAt: 'x', fields: { instructions: 'Do it well.', model: { provider: 'openai', model: 'gpt-5-mini' } } })).toEqual(['instructions'])
    // With its instructions and inputs, which publishing writes.
    expect(withTriedAgentModel(workflow, undefined, { provider: 'openai', model: 'gpt-5-mini' }, { provider: 'openai', model: 'gpt-5' })).toEqual({ instructions: 'Do it.', parameters: {}, model: { provider: 'openai', model: 'gpt-5-mini' } })
    // The agent's own model: the workflow follows the agent's.
    expect(withTriedAgentModel(workflow, undefined, { provider: 'openai', model: 'gpt-5' }, { provider: 'openai', model: 'gpt-5' })).toMatchObject({ model: null })
    // A model-only draft stays model-only.
    expect(otherAgentDraftChanges(workflow, { savedAt: 'x', fields: withTriedAgentModel(workflow, undefined, { provider: 'openai', model: 'gpt-5-mini' }, undefined) })).toEqual([])
  })
})
