import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { toMessageParams } from '#core/model-calls/openai-model-call.js'
import { agentAsTool } from '#core/agent-as-tool.js'
import { reconstructChain, type SessionEntry } from '#core/sessions/sessionknit.js'
import { FileSecretStore } from '#core/security/secret-store.js'
import { runAgent, type ModelCall } from '#core/run-agent.js'

describe('Batch 2 core reliability fixes', () => {
  describe('OpenAI-compatible toMessageParams with trailing text reminder', () => {
    it('emits tool_result blocks as tool messages and trailing text as a user message', () => {
      const params = toMessageParams({
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'call_1', content: '{"ok":true}' },
          { type: 'text', text: '[Budget reminder: wrap up soon]' },
        ],
      })
      expect(params).toEqual([
        { role: 'tool', tool_call_id: 'call_1', content: '{"ok":true}' },
        { role: 'user', content: '[Budget reminder: wrap up soon]' },
      ])
    })
  })

  describe('agentAsTool context forwarding', () => {
    it('forwards tenant, sessionId, and abort signal from parent ToolContext', async () => {
      let seenTenant: string | undefined
      let seenSession: string | undefined
      let seenAborted: boolean | undefined

      const childTool = agentAsTool(
        {
          name: 'child',
          toolDescription: 'Child helper',
          systemPrompt: 'You are a child agent.',
          rules: [],
          defaultDecision: 'allow',
          tools: [
            {
              name: 'inspect_ctx',
              description: 'Inspect ctx',
              input_schema: { type: 'object', properties: {} },
              safe: true,
              execute: async (_input, ctx) => {
                seenTenant = ctx?.tenant
                seenSession = ctx?.sessionId
                seenAborted = ctx?.signal?.aborted
                return { ok: true }
              },
            },
          ],
        },
        () => {
          let calls = 0
          return async () => {
            calls++
            if (calls === 1) {
              return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'c1', name: 'inspect_ctx', input: {} }] }
            }
            return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'done' }] }
          }
        },
      )

      const ac = new AbortController()
      const res = await childTool.execute(
        { request: 'run inspect' },
        { agentName: 'parent', tenant: 'tenant-42', sessionId: 'sess-99', signal: ac.signal },
      )
      expect(res).toBe('done')
      expect(seenTenant).toBe('tenant-42')
      expect(seenSession).toBe('sess-99')
      expect(seenAborted).toBe(false)
    })
  })

  describe('SessionKnit cycle guard', () => {
    it('terminates cleanly on cyclic parentId references', () => {
      const entries: SessionEntry<string>[] = [
        { id: 'a', parentId: 'b', timestamp: '2026-01-01T00:00:00Z', message: 'first' },
        { id: 'b', parentId: 'a', timestamp: '2026-01-01T00:00:01Z', message: 'second' },
      ]
      const res = reconstructChain(entries, 'b')
      expect(res.messages).toEqual(['first', 'second'])
    })
  })

  describe('FileSecretStore multi-line secret upsert & removal', () => {
    it('replaces and removes multi-line single-quoted secrets without leaving orphan lines', () => {
      const dir = mkdtempSync(join(tmpdir(), 'loopengine-env-ml-'))
      try {
        const store = new FileSecretStore()
        const pem1 = '-----BEGIN KEY-----\nLINE1\nLINE2\n-----END KEY-----'
        const pem2 = '-----BEGIN KEY-----\nNEWLINE\n-----END KEY-----'
        store.setAgent('a', dir, 'MY_PEM', pem1)
        store.setAgent('a', dir, 'OTHER_KEY', 'keepme')
        store.setAgent('a', dir, 'MY_PEM', pem2)

        const afterUpdate = readFileSync(join(dir, '.env'), 'utf8')
        expect(afterUpdate).not.toContain('LINE1')
        expect(afterUpdate).not.toContain('LINE2')
        expect(afterUpdate).toContain('NEWLINE')
        expect(afterUpdate).toContain('OTHER_KEY=keepme')

        store.unsetAgent('a', dir, 'MY_PEM')
        const afterRemove = readFileSync(join(dir, '.env'), 'utf8')
        expect(afterRemove).not.toContain('MY_PEM')
        expect(afterRemove).not.toContain('NEWLINE')
        expect(afterRemove).toContain('OTHER_KEY=keepme')
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    })
  })

  describe('runAgent Skill tool error handling', () => {
    it('returns an is_error tool_result instead of crashing when the model invokes an unknown skill', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'loopengine-skill-err-'))
      try {
        mkdirSync(join(dir, 'demo'), { recursive: true })
        writeFileSync(join(dir, 'demo', 'SKILL.md'), '---\nname: demo\ndescription: Demo skill\n---\nHello\n')
        let calls = 0
        let secondCallMessages: unknown[] = []
        const model: ModelCall = async (messages) => {
          calls++
          if (calls === 1) {
            return {
              stop_reason: 'tool_use',
              content: [{ type: 'tool_use', id: 'sk1', name: 'Skill', input: { skill: 'nonexistent-skill' } }],
            }
          }
          secondCallMessages = [...messages]
          return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'recovered' }] }
        }
        const res = await runAgent(
          { name: 'test-agent', systemPrompt: 'hi', tools: [], skillsDirs: [dir] },
          model,
          'load a skill',
        )
        expect(res.text).toBe('recovered')
        const lastUser = secondCallMessages[secondCallMessages.length - 1] as { content: Array<{ is_error?: boolean }> }
        expect(lastUser.content[0]?.is_error).toBe(true)
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    })
  })
})
