// A second real ModelCall implementation, alongside anthropic-model-call.ts
// — same seam, different provider. Swap createOpenAIModelCall(...) in for
// the canned fake in any agent and nothing in run-agent.ts, the adapters,
// or any AgentConfig changes.
//
// createOpenAIModelCall calls OpenAI's Responses API (/v1/responses):
// OpenAI's reasoning models refuse function tools together with any
// reasoning effort on /v1/chat/completions (every gpt-5.4 to gpt-6.1 model
// checked live, Nov 2026), so an agent with tools could only run them with
// reasoning off there. The Chat Completions translation below
// (toMessageParams/toStopReason/toModelResponse) stays for the
// OpenAI-compatible providers that reuse it.
//
// Responses is called statelessly (store: false): loopengine keeps the
// conversation itself, so each reasoning item comes back encrypted, rides
// in the conversation as an 'openai_reasoning' block, and is sent back
// with the tool results it led to, which the API needs to carry the
// model's reasoning across tool calls.
//
// Structural mismatch worth knowing: loopengine's Message bundles every
// tool_result from one turn into a single user-role message's content
// array (mirroring Anthropic's own shape, which this framework's Message
// type was modeled on). OpenAI's Chat Completions API has no equivalent —
// each tool result is its own top-level message with role: 'tool'. So
// unlike Anthropic's 1:1 toMessageParam, toMessageParams here is plural: one
// loopengine Message can expand into several OpenAI messages, never fewer.
//
// stop_reason is normalized to the vocabulary anthropic-model-call.ts
// already established ('end_turn' / 'tool_use' / 'max_tokens') rather than
// passed through as OpenAI's own finish_reason strings — recovery.ts's
// defaultIsTruncated checks a translated ModelResponse for stop_reason ===
// 'max_tokens', so a provider-agnostic caller wiring up onTruncated later
// gets the same behavior regardless of which ModelCall is plugged in.
//
// toMessageParams/toStopReason/toModelResponse are exported for
// deepseek-model-call.ts to reuse verbatim — DeepSeek's Chat Completions
// API is wire-compatible with this same request/response shape (confirmed
// against DeepSeek's own docs), the one real difference being the token-
// limit field name, which is only decided at the request-building call
// site below, not in these shared translation functions.
import OpenAI from 'openai'
import type { ToolSchema } from '#core/agent-config.js'
import type { Message, ModelCall, ModelContentBlock, ModelResponse } from '#core/run-agent.js'

type ChatMessage = OpenAI.Chat.Completions.ChatCompletionMessageParam

// reasoning_content is a DeepSeek-specific extension of the otherwise
// wire-compatible request/response shape (confirmed against DeepSeek's
// own thinking-mode docs) — not part of the OpenAI SDK's own
// ChatCompletionMessage/ChatCompletionMessageParam types, hence these
// widened aliases rather than `as any` at each call site.
type ChatMessageWithReasoning = ChatMessage & { reasoning_content?: string }
type ChatCompletionMessageWithReasoning = OpenAI.Chat.Completions.ChatCompletionMessage & { reasoning_content?: string }

export interface OpenAIModelCallOptions {
  /** Defaults to the OPENAI_API_KEY env var, same as the SDK itself. */
  apiKey?: string
  /** No hardcoded default, unlike Anthropic's — OpenAI's current flagship
   * model name changes too often to bake into this file safely. Pass the
   * one you actually want. */
  model: string
  maxTokens?: number
  /** How much the model reasons before answering ('none' to 'max');
   * omitted, the model's own default. Works with tools, since this calls
   * /v1/responses. */
  reasoningEffort?: OpenAI.ReasoningEffort
  /** Inject a pre-configured client instead of building one from apiKey — e.g. to pass a custom `fetch` in tests. */
  client?: OpenAI
  /** Each request's time limit; default the SDK's own. */
  timeoutMs?: number
  /** Retries of a rate-limited, overloaded or dropped request, with backoff; default 3. */
  maxRetries?: number
}

export interface OpenAICompatibleModelCallOptions {
  /** Defaults to the provider's API key env var. */
  apiKey?: string
  /** No hardcoded default — pass the model you actually want. */
  model: string
  maxTokens?: number
  /** Override the provider's default OpenAI-compatible endpoint (e.g. a proxy/mirror). */
  baseURL?: string
  /** Inject a pre-configured client instead of building one from apiKey/baseURL — e.g. to pass a custom `fetch` in tests. */
  client?: OpenAI
  /** Each request's time limit; default the SDK's own. */
  timeoutMs?: number
  /** Retries of a rate-limited, overloaded or dropped request, with backoff; default 3. */
  maxRetries?: number
}

export interface OpenAICompatibleProviderPreset {
  /** Factory name used in the missing-key error message (e.g. 'createDeepSeekModelCall'). */
  name: string
  /** Env var read when `options.apiKey` is omitted (e.g. 'DEEPSEEK_API_KEY'). */
  envVar: string
  /** Default OpenAI-compatible base URL when `options.baseURL` is omitted. */
  defaultBaseURL: string
  /** Token-limit request field: DeepSeek still lists `max_tokens`; newer providers use `max_completion_tokens`. */
  tokenLimitField: 'max_tokens' | 'max_completion_tokens'
}

/** Shared factory for OpenAI-compatible Chat Completions providers
 * (DeepSeek, Kimi, GLM, Gemini, xAI, Meta). */
export function createOpenAICompatibleModelCall(
  preset: OpenAICompatibleProviderPreset,
  options: OpenAICompatibleModelCallOptions,
): ModelCall {
  if (!options.client && !options.apiKey && !process.env[preset.envVar]) {
    // Fail with a provider-specific message rather than letting the OpenAI SDK
    // throw "set OPENAI_API_KEY".
    throw new Error(`${preset.name}: no apiKey given and ${preset.envVar} is not set.`)
  }

  const client =
    options.client ??
    new OpenAI({
      // Explicitly null, not undefined, so the OpenAI SDK never silently falls
      // back to OPENAI_API_KEY against another provider's endpoint.
      apiKey: options.apiKey ?? process.env[preset.envVar] ?? null,
      baseURL: options.baseURL ?? preset.defaultBaseURL,
      maxRetries: options.maxRetries ?? 3,
      ...(options.timeoutMs ? { timeout: options.timeoutMs } : {}),
    })
  const maxTokens = options.maxTokens ?? 4096

  return async (messages: Message[], system: string, tools: ToolSchema[]): Promise<ModelResponse> => {
    const tokenLimit =
      preset.tokenLimitField === 'max_tokens'
        ? { max_tokens: maxTokens }
        : { max_completion_tokens: maxTokens }
    const response = await client.chat.completions.create({
      model: options.model,
      ...tokenLimit,
      messages: [{ role: 'system', content: system }, ...messages.flatMap(toMessageParams)],
      tools: tools.length
        ? tools.map((t) => ({
            type: 'function',
            function: { name: t.name, description: t.description, parameters: t.input_schema },
          }))
        : undefined,
    })

    const rawUsage = response.usage as (OpenAI.Completions.CompletionUsage & {
      prompt_cache_hit_tokens?: number
      cached_tokens?: number
    }) | undefined
    const cached = rawUsage
      ? cachedInputTokensOf(rawUsage.prompt_tokens_details?.cached_tokens ?? rawUsage.prompt_cache_hit_tokens ?? rawUsage.cached_tokens, rawUsage.prompt_tokens)
      : undefined
    const usage = rawUsage
      ? { input_tokens: rawUsage.prompt_tokens, output_tokens: rawUsage.completion_tokens, ...(cached ? { cached_input_tokens: cached } : {}) }
      : undefined
    return { ...toModelResponse(response.choices[0]), usage }
  }
}

/** A tool call's arguments. Some OpenAI-compatible models now and then
 * add something after the JSON object (a second copy, a stray character):
 * the first complete object is used then. Arguments cut off part-way still
 * throw, so the caller can ask again. */
export function parseToolArguments(raw: string): Record<string, unknown> {
  const text = (raw ?? '').trim()
  if (!text) return {}
  try {
    return JSON.parse(text) as Record<string, unknown>
  } catch (err) {
    const end = firstObjectEnd(text)
    if (end > 0 && end < text.length) return JSON.parse(text.slice(0, end)) as Record<string, unknown>
    throw err
  }
}

/** Where the first top-level JSON object in `text` ends (after its closing
 * brace), or -1 when it doesn't close. */
function firstObjectEnd(text: string): number {
  if (text[0] !== '{') return -1
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inString) {
      if (escaped) escaped = false
      else if (c === '\\') escaped = true
      else if (c === '"') inString = false
      continue
    }
    if (c === '"') inString = true
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) return i + 1
  }
  return -1
}

export function toMessageParams(message: Message): ChatMessage[] {
  if (typeof message.content === 'string') {
    return [{ role: message.role === 'assistant' ? 'assistant' : 'user', content: message.content }]
  }

  if (message.role === 'assistant') {
    const text = message.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('')
    const toolUseBlocks = message.content.filter((block) => block.type === 'tool_use')
    // DeepSeek's thinking mode requires the exact reasoning that produced
    // this message — tool_calls included — echoed back verbatim on every
    // later request that still includes this message, for as long as the
    // conversation keeps passing `tools` at all (confirmed live: dropping
    // it gets the whole request rejected with a 400, not just ignored).
    // Round-tripped opaquely here, never inspected — see
    // ModelContentBlock's own 'thinking' block doc comment (run-agent.ts).
    const thinkingBlock = message.content.find((block) => block.type === 'thinking')
    const result: ChatMessageWithReasoning = {
      role: 'assistant',
      // Required unless tool_calls is set — an empty string here (no
      // text, only tool calls) is rejected by the API, so this must be
      // null, not ''.
      content: text || null,
      tool_calls: toolUseBlocks.length
        ? toolUseBlocks.map((block) => ({
            id: block.id!,
            type: 'function',
            function: { name: block.name!, arguments: JSON.stringify(block.input ?? {}) },
          }))
        : undefined,
    }
    if (thinkingBlock?.text) result.reasoning_content = thinkingBlock.text
    return [result]
  }

  // Non-assistant block-structured messages contain tool_result blocks, and
  // may also carry trailing text blocks (e.g. run-agent.ts's soft context
  // budget reminder). Emit each tool_result as a `role: 'tool'` message and
  // any text blocks as a trailing `role: 'user'` message so OpenAI-compatible
  // providers never receive `{ role: 'tool', tool_call_id: undefined }`.
  const out: ChatMessageWithReasoning[] = []
  const trailingText: string[] = []
  for (const block of message.content) {
    if (block.type === 'tool_result') {
      out.push({
        role: 'tool',
        tool_call_id: block.tool_use_id!,
        content: block.content ?? '',
      })
    } else if (block.type === 'text' && block.text) {
      trailingText.push(block.text)
    }
  }
  if (trailingText.length) {
    out.push({ role: 'user', content: trailingText.join('\n') })
  }
  return out
}

export function toStopReason(finishReason: string): string {
  if (finishReason === 'tool_calls' || finishReason === 'function_call') return 'tool_use'
  if (finishReason === 'length') return 'max_tokens'
  if (finishReason === 'stop') return 'end_turn'
  return finishReason
}

export function toModelResponse(choice: OpenAI.Chat.Completions.ChatCompletion.Choice): ModelResponse {
  const content: ModelContentBlock[] = []
  // Ordered first — reasoning precedes the response it produced. Only
  // DeepSeek's thinking-mode responses carry this; a plain response
  // simply has no reasoning_content, so nothing gets pushed and
  // toMessageParams above has nothing to echo back for this message.
  const reasoningContent = (choice.message as ChatCompletionMessageWithReasoning).reasoning_content
  if (reasoningContent) content.push({ type: 'thinking', text: reasoningContent })
  if (choice.message.content) content.push({ type: 'text', text: choice.message.content })
  for (const call of choice.message.tool_calls ?? []) {
    // A 'custom' tool call is the freeform-text tool type OpenAI added
    // alongside 'function' — this framework's ToolDefinition only ever
    // declares 'function'-shaped tools, so a custom call can't have come
    // from anything this loop offered the model.
    if (call.type !== 'function') continue
    content.push({
      type: 'tool_use',
      id: call.id,
      name: call.function.name,
      input: parseToolArguments(call.function.arguments),
    })
  }
  return { stop_reason: toStopReason(choice.finish_reason), content }
}

type ResponseInputItem = OpenAI.Responses.ResponseInputItem

/** The reasoning item an 'openai_reasoning' block carries, or undefined if
 * its data isn't one (it is sent back only as OpenAI returned it). */
function reasoningItem(block: ModelContentBlock): OpenAI.Responses.ResponseReasoningItem | undefined {
  try {
    const item = JSON.parse(block.data ?? '')
    return item && item.type === 'reasoning' ? item : undefined
  } catch {
    return undefined
  }
}

/** One loopengine Message as Responses input items: an assistant turn's
 * reasoning, text and tool calls in the order the model produced them,
 * and a user turn's tool results (or text). Another provider's 'thinking'
 * blocks are dropped: OpenAI can't use them. */
export function toResponsesInput(message: Message): ResponseInputItem[] {
  const role = message.role === 'assistant' ? 'assistant' : 'user'
  if (typeof message.content === 'string') return [{ role, content: message.content }]

  const items: ResponseInputItem[] = []
  for (const block of message.content) {
    if (block.type === 'openai_reasoning') {
      const item = reasoningItem(block)
      if (item) items.push(item)
    } else if (block.type === 'tool_use') {
      items.push({ type: 'function_call', call_id: block.id!, name: block.name!, arguments: JSON.stringify(block.input ?? {}) })
    } else if (block.type === 'tool_result') {
      items.push({ type: 'function_call_output', call_id: block.tool_use_id!, output: block.content ?? '' })
    } else if (block.type === 'text' && block.text) {
      items.push({ role, content: block.text })
    }
  }
  return items
}

/** A Response as a ModelResponse: reasoning items as 'openai_reasoning'
 * blocks, message text, and function calls as tool_use blocks (their
 * call_id is the id a tool result answers). */
export function fromResponse(response: OpenAI.Responses.Response): ModelResponse {
  const content: ModelContentBlock[] = []
  let calledTools = false
  for (const item of response.output) {
    if (item.type === 'reasoning') {
      content.push({ type: 'openai_reasoning', data: JSON.stringify(item) })
    } else if (item.type === 'message') {
      const text = item.content.map((part) => (part.type === 'output_text' ? part.text : part.refusal)).join('')
      if (text) content.push({ type: 'text', text })
    } else if (item.type === 'function_call') {
      calledTools = true
      content.push({ type: 'tool_use', id: item.call_id, name: item.name, input: parseToolArguments(item.arguments) })
    }
  }

  const stop_reason = calledTools
    ? 'tool_use'
    : response.status === 'incomplete' && response.incomplete_details?.reason === 'max_output_tokens'
      ? 'max_tokens'
      : 'end_turn'
  const cached = response.usage ? cachedInputTokensOf(response.usage.input_tokens_details?.cached_tokens, response.usage.input_tokens) : undefined
  const usage = response.usage
    ? { input_tokens: response.usage.input_tokens, output_tokens: response.usage.output_tokens, ...(cached ? { cached_input_tokens: cached } : {}) }
    : undefined
  return { stop_reason, content, ...(usage ? { usage } : {}) }
}

function cachedInputTokensOf(value: unknown, totalInput: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined
  return Math.min(Math.floor(value), Math.max(0, totalInput))
}

/** OpenAI's reasoning models (GPT-5 on, the o-series), which reason by
 * default and take a reasoning effort; older ones (gpt-4o, gpt-4.1)
 * reject one. */
export function isOpenAIReasoningModel(model: string): boolean {
  return /^(gpt-(5|6|7|8|9)|o\d)/i.test(model)
}

export function createOpenAIModelCall(options: OpenAIModelCallOptions): ModelCall {
  const client = options.client ?? new OpenAI({ apiKey: options.apiKey, maxRetries: options.maxRetries ?? 3, ...(options.timeoutMs ? { timeout: options.timeoutMs } : {}) })
  // A reasoning model with no effort set reasons at OpenAI's default
  // anyway (medium), which used to spend the 4096-token cap before it
  // got to a tool call. Unset is low for those: quick, and room to act.
  const reasoningEffort = options.reasoningEffort ?? (isOpenAIReasoningModel(options.model) ? 'low' : undefined)
  // Reasoning counts toward max_output_tokens.
  const maxTokens = options.maxTokens ?? (reasoningEffort && reasoningEffort !== 'none' ? 16000 : 4096)

  return async (messages: Message[], system: string, tools: ToolSchema[]): Promise<ModelResponse> => {
    const response = await client.responses.create({
      model: options.model,
      instructions: system,
      input: messages.flatMap(toResponsesInput),
      max_output_tokens: maxTokens,
      tools: tools.length
        ? tools.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: t.input_schema, strict: false }))
        : undefined,
      ...(reasoningEffort ? { reasoning: { effort: reasoningEffort } } : {}),
      store: false,
      include: ['reasoning.encrypted_content'],
    })
    return fromResponse(response)
  }
}
