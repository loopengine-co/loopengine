// DeepSeek's Chat Completions API is wire-compatible with OpenAI's; unlike
// newer providers, DeepSeek's docs still list `max_tokens` rather than
// `max_completion_tokens`.
import type { ModelCall } from '#core/run-agent.js'
import { createOpenAICompatibleModelCall, type OpenAICompatibleModelCallOptions } from './openai-model-call.js'

export interface DeepSeekModelCallOptions extends OpenAICompatibleModelCallOptions {}

export function createDeepSeekModelCall(options: DeepSeekModelCallOptions): ModelCall {
  return createOpenAICompatibleModelCall(
    {
      name: 'createDeepSeekModelCall',
      envVar: 'DEEPSEEK_API_KEY',
      defaultBaseURL: 'https://api.deepseek.com',
      tokenLimitField: 'max_tokens',
    },
    options,
  )
}
