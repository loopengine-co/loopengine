// Google's OpenAI-compatible endpoint for Gemini (ai.google.dev/gemini-api/docs/openai).
// Trailing slash on defaultBaseURL is required — Google's endpoint 404s without it.
import type { ModelCall } from '#core/run-agent.js'
import { createOpenAICompatibleModelCall, type OpenAICompatibleModelCallOptions } from './openai-model-call.js'

export interface GeminiModelCallOptions extends OpenAICompatibleModelCallOptions {}

export function createGeminiModelCall(options: GeminiModelCallOptions): ModelCall {
  return createOpenAICompatibleModelCall(
    {
      name: 'createGeminiModelCall',
      envVar: 'GEMINI_API_KEY',
      defaultBaseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
      tokenLimitField: 'max_completion_tokens',
    },
    options,
  )
}
