// Meta Model API (Muse models) is OpenAI-compatible and uses `max_completion_tokens`.
import type { ModelCall } from '#core/run-agent.js'
import { createOpenAICompatibleModelCall, type OpenAICompatibleModelCallOptions } from './openai-model-call.js'

export interface MetaModelCallOptions extends OpenAICompatibleModelCallOptions {}

export function createMetaModelCall(options: MetaModelCallOptions): ModelCall {
  return createOpenAICompatibleModelCall(
    {
      name: 'createMetaModelCall',
      envVar: 'META_API_KEY',
      defaultBaseURL: 'https://api.meta.ai/v1',
      tokenLimitField: 'max_completion_tokens',
    },
    options,
  )
}
