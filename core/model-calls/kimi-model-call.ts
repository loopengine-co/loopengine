// Kimi (Moonshot AI)'s Chat Completions API is OpenAI-compatible and uses
// `max_completion_tokens`. Env var is MOONSHOT_API_KEY to match Moonshot's docs.
import type { ModelCall } from '#core/run-agent.js'
import { createOpenAICompatibleModelCall, type OpenAICompatibleModelCallOptions } from './openai-model-call.js'

export interface KimiModelCallOptions extends OpenAICompatibleModelCallOptions {}

export function createKimiModelCall(options: KimiModelCallOptions): ModelCall {
  return createOpenAICompatibleModelCall(
    {
      name: 'createKimiModelCall',
      envVar: 'MOONSHOT_API_KEY',
      defaultBaseURL: 'https://api.moonshot.ai/v1',
      tokenLimitField: 'max_completion_tokens',
    },
    options,
  )
}
