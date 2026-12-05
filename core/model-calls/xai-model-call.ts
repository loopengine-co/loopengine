// xAI's API (Grok models) is OpenAI-compatible and uses `max_completion_tokens`.
import type { ModelCall } from '#core/run-agent.js'
import { createOpenAICompatibleModelCall, type OpenAICompatibleModelCallOptions } from './openai-model-call.js'

export interface XaiModelCallOptions extends OpenAICompatibleModelCallOptions {}

export function createXaiModelCall(options: XaiModelCallOptions): ModelCall {
  return createOpenAICompatibleModelCall(
    {
      name: 'createXaiModelCall',
      envVar: 'XAI_API_KEY',
      defaultBaseURL: 'https://api.x.ai/v1',
      tokenLimitField: 'max_completion_tokens',
    },
    options,
  )
}
