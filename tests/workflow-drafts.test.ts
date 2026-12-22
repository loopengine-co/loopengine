import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readAgentJob, setAgentJobFields, setAgentJobName } from '#core/agent-jobs.js'
import { agentEditFields } from '#web/agent-admin.js'
import { changeAgentDraft, discardAgentDraft, agentDraftChanges, agentDraftEditInput, isEmptyAgentDraft, agentMessagesText, readAgentDraft, saveAgentDraft, withAgentDraft, type AgentDraftState } from '#web/agent-drafts.js'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'le-drafts-'))
  mkdirSync(join(dir, 'agents', 'cs', 'skills', 'refund'), { recursive: true })
  writeFileSync(join(dir, 'agents', 'cs', 'skills', 'refund', 'SKILL.md'), '---\nname: refund\ndescription: Refunds orders.\nworkflow: true\ntitle: Refund\nparameters:\n  order_id:\n    description: The order\n    required: true\n---\nCheck the order, then refund it.\n')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))
const agentDir = () => join(dir, 'agents', 'cs')

describe('a workflow draft', () => {
  it('is kept apart from the workflow, which stays as published', () => {
    const { title: _t, description: _d, ...fields } = agentEditFields(agentDir(), 'refund', { title: 'Refund', instructions: 'Check the order.\nAsk before refunding.', parameters: { order_id: { description: 'The order', required: true } } })
    saveAgentDraft(dir, 'cs', 'refund', { fields, savedAt: '', savedBy: 'ana@shop.com', basedOn: 3 })
    expect(readAgentJob(agentDir(), 'refund')!.instructions).toBe('Check the order, then refund it.')
    expect(readAgentDraft(dir, 'cs', 'refund')).toMatchObject({ savedBy: 'ana@shop.com', basedOn: 3, fields: { instructions: 'Check the order.\nAsk before refunding.' } })
  })

  it('keeps its inputs and instructions when an edit leaves them out, instead of dropping every input', () => {
    const workflow = readAgentJob(agentDir(), 'refund')!
    expect(agentEditFields(agentDir(), 'refund', agentDraftEditInput(workflow, undefined, { instructions: 'Refund order $order_id.' })).parameters).toEqual({ order_id: { description: 'The order', required: true } })
    const draft = { savedAt: '', fields: { instructions: 'Refund $order_id after a look.', parameters: { order_id: { description: 'The order', required: true }, reason: { description: 'Why', required: false } } } }
    expect(agentDraftEditInput(workflow, draft, { title: 'Refund' })).toMatchObject({ instructions: 'Refund $order_id after a look.', parameters: { reason: { description: 'Why' } } })
    // Sent, they're what the edit says: none is none.
    expect(agentDraftEditInput(workflow, draft, { instructions: 'x', parameters: {} })).toMatchObject({ instructions: 'x', parameters: {} })
  })

  it('keeps the version it began from as parts are added, and is removed once empty', () => {
    changeAgentDraft(dir, 'cs', 'refund', { by: 'ana@shop.com', basedOn: 3 }, (d) => ({ ...d, schedules: { add: [], remove: ['t-1'] } }))
    changeAgentDraft(dir, 'cs', 'refund', { by: 'ben@shop.com', basedOn: 5 }, (d) => ({ ...d, messages: { delivery: { result_to_chat: true } } }))
    expect(readAgentDraft(dir, 'cs', 'refund')).toMatchObject({ basedOn: 3, savedBy: 'ben@shop.com', schedules: { remove: ['t-1'] }, messages: { delivery: { result_to_chat: true } } })
    changeAgentDraft(dir, 'cs', 'refund', {}, ({ schedules: _s, messages: _m, ...d }) => d)
    expect(readAgentDraft(dir, 'cs', 'refund')).toBeUndefined()
    expect(isEmptyAgentDraft({ savedAt: '', schedules: { add: [], remove: [] }, webhooks: { added: [], update: {}, remove: [] } })).toBe(true)
    changeAgentDraft(dir, 'cs', 'refund', {}, (d) => ({ ...d, schedules: { add: [], remove: ['t-1'] } }))
    discardAgentDraft(dir, 'cs', 'refund')
    expect(readAgentDraft(dir, 'cs', 'refund')).toBeUndefined()
  })

  it('says what publishing changes: the editor’s fields, messages and triggers', () => {
    const workflow = readAgentJob(agentDir(), 'refund')!
    const { title: _t, description: _d, ...fields } = agentEditFields(agentDir(), 'refund', {
      title: 'Refund',
      instructions: 'Check the order, then refund it.\nAsk before refunding over $50.',
      parameters: { order_id: { description: 'The order', required: true }, amount: { description: 'How much', required: true, type: 'number', minimum: 0 } },
      outputSchema: '{"type":"object","properties":{"refunded":{"type":"boolean"}}}',
    })
    const published: AgentDraftState = { workflow, delivery: undefined, triggers: ['Schedule "Daily": every 1d, scheduled'] }
    const drafted: AgentDraftState = {
      workflow: withAgentDraft(workflow, fields),
      delivery: { result_to_chat: true },
      triggers: ['Webhook "Stripe": from stripe, on'],
    }
    const changes = agentDraftChanges(published, drafted)
    expect(changes.map((c) => c.field)).toEqual(['instructions', 'inputs', 'output schema', 'messaging', 'triggers'])
    expect(changes.find((c) => c.field === 'instructions')).toEqual({ field: 'instructions', added: ['Ask before refunding over $50.'], removed: [] })
    expect(changes.find((c) => c.field === 'messaging')).toEqual({ field: 'messaging', from: 'the messaging app', to: 'result to chat' })
    expect(changes.find((c) => c.field === 'triggers')).toEqual({ field: 'triggers', from: 'Schedule "Daily": every 1d, scheduled', to: 'Webhook "Stripe": from stripe, on' })
    expect(agentDraftChanges(published, published)).toEqual([])
  })

  it('says where messages go in words', () => {
    expect(agentMessagesText(null)).toBe('the messaging app')
    expect(agentMessagesText({ callback_url: 'https://app.example/hooks', decisions_to: 'callback', chat_notice: 'New {{id}}' })).toBe('updates to https://app.example/hooks; approvals and questions to your app; start notice “New {{id}}”')
  })

  it('when published, is the workflow; its name and description were saved already', () => {
    setAgentJobName(agentDir(), 'refund', { title: 'Refund check', description: 'Checks and refunds orders.' })
    const { title: _t, description: _d, ...fields } = agentEditFields(agentDir(), 'refund', { title: 'Refund check', instructions: 'New.', parameters: {}, model: { provider: 'openai', model: 'gpt-6' } })
    const before = readAgentJob(agentDir(), 'refund')!
    const expected = withAgentDraft(before, fields)
    setAgentJobFields(agentDir(), 'refund', { ...fields, title: before.title })
    const live = readAgentJob(agentDir(), 'refund')!
    expect([live.title, live.description, live.instructions, live.parameters, live.model]).toEqual(['Refund check', 'Checks and refunds orders.', expected.instructions, expected.parameters, expected.model])
  })
})
