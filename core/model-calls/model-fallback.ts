// When a model call fails for a reason that passes (rate-limited,
// overloaded, the provider down, a timeout), the next model in the
// agent's list answers instead: AgentModelConfig.fallbacks. Each SDK
// already retries such a call a few times (AgentModelConfig.maxRetries)
// before it gets here. A mistake in the request itself (bad arguments,
// a prompt too long, a rejected key) isn't retried on another model:
// the next one would fail the same way, or it's recovery.ts's to handle.
import type { ModelCall, ModelResponse } from '../run-agent.js'

export interface ModelLabel {
  provider?: string
  model?: string
}

/** True for a failure another model, or the same one later, could get
 * past: HTTP 408, 409, 429 and 5xx (529 overloaded among them), a
 * connection that failed or timed out. */
export function isTemporaryModelError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { status?: unknown; code?: unknown; name?: unknown; message?: unknown; cause?: unknown }
  if (e.name === 'AbortError') return false
  const status = typeof e.status === 'number' ? e.status : undefined
  if (status !== undefined) return status === 408 || status === 409 || status === 429 || status >= 500
  const name = typeof e.name === 'string' ? e.name : ''
  if (/ConnectionError|Timeout|InternalServerError|RateLimit|Overloaded/i.test(name)) return true
  const code = typeof e.code === 'string' ? e.code : ''
  if (/^(ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|UND_ERR_)/.test(code)) return true
  return e.cause !== undefined && e.cause !== err ? isTemporaryModelError(e.cause) : false
}

function describe(err: unknown): string {
  const e = err as { status?: unknown; message?: unknown } | undefined
  const status = typeof e?.status === 'number' ? `HTTP ${e.status}` : ''
  const message = typeof e?.message === 'string' ? e.message.split('\n')[0]!.slice(0, 200) : String(err)
  return [status, message].filter(Boolean).join(': ')
}

/** One ModelCall over a list of models: the first, then each next one
 * while the one before failed for a reason that passes. A response from
 * a fallback says which model gave it (ModelResponse.model) and why it
 * was used (ModelResponse.fallback), for pricing and the run's log. */
export function withModelFallbacks(models: Array<{ label: ModelLabel; call: () => ModelCall }>): ModelCall {
  if (models.length === 0) throw new Error('withModelFallbacks needs at least one model')
  return async (messages, system, tools): Promise<ModelResponse> => {
    let lastError: unknown
    const reasons: string[] = []
    for (let i = 0; i < models.length; i++) {
      const { label, call } = models[i]!
      try {
        const response = await call()(messages, system, tools)
        return i === 0 ? response : { ...response, model: label, fallback: { from: models[0]!.label, reason: reasons.join('; ') } }
      } catch (err) {
        lastError = err
        if (!isTemporaryModelError(err) || i === models.length - 1) throw err
        reasons.push(`${label.provider ?? '?'}/${label.model ?? 'default'}: ${describe(err)}`)
        console.warn(`[loopengine] model ${label.provider}/${label.model ?? 'default'} failed (${describe(err)}); trying ${models[i + 1]!.label.provider}/${models[i + 1]!.label.model ?? 'default'}`)
      }
    }
    throw lastError
  }
}
