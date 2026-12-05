// GLM (Zhipu AI / Z.ai)'s Chat Completions API is OpenAI-compatible and uses
// `max_completion_tokens`.
import type { ModelCall } from '#core/run-agent.js'
import { createOpenAICompatibleModelCall, type OpenAICompatibleModelCallOptions } from './openai-model-call.js'

export interface GlmModelCallOptions extends OpenAICompatibleModelCallOptions {}

export function createGlmModelCall(options: GlmModelCallOptions): ModelCall {
  return createOpenAICompatibleModelCall(
    {
      name: 'createGlmModelCall',
      envVar: 'GLM_API_KEY',
      defaultBaseURL: 'https://open.bigmodel.cn/api/paas/v4/',
      tokenLimitField: 'max_completion_tokens',
    },
    options,
  )
}
