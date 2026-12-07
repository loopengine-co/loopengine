// Vue 3 Composition API composable wrapping `createLoopEngineClient` for
// chat streaming, durable approvals with ToolPreview, and run feedback.
import { ref } from 'vue'
import { createLoopEngineClient, type LoopEvent, type PendingDurableItemView } from 'loopengine'

export function useLoopEngine(baseUrl: string, apiKey?: string) {
  const client = createLoopEngineClient({ baseUrl, apiKey })
  const events = ref<LoopEvent[]>([])
  const pending = ref<PendingDurableItemView[]>([])
  const streaming = ref(false)
  const error = ref<string | null>(null)

  async function refreshPending(agent: string) {
    const res = await client.agents.listPending(agent)
    pending.value = res.pending
  }

  async function sendStream(agent: string, message: string, sessionId?: string) {
    streaming.value = true
    error.value = null
    events.value = []
    try {
      for await (const ev of client.agents.streamMessage(agent, message, { sessionId })) {
        events.value.push(ev)
        if (ev.type === 'error') error.value = ev.error
      }
      await refreshPending(agent)
    } finally {
      streaming.value = false
    }
  }

  async function decide(agent: string, pendingId: string, decision: 'approve' | 'deny', by?: string) {
    await client.approvals.resolve(pendingId, { decision, by })
    await refreshPending(agent)
  }

  return { client, events, pending, streaming, error, refreshPending, sendStream, decide }
}
