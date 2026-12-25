// Opt-in sandboxed code execution tool (`system_execute_code`).
//
// Unlike always-on read-only built-ins, `system_execute_code` is opt-in per
// agent (`AgentConfig.codeExecution`), NOT in `systemToolInstances` bypass,
// and therefore governed by `actauth.yml`, Code Guards (`beforeToolCall`),
// Global Safe Mode, and `inputScreen: 'ask'`.
//
// Outputs are marked `untrusted: true` so stdout/stderr from scripts processing
// external data is screened by `inputScreen`. When paused for approval (`Ask me`),
// `preview()` renders a structured decision card with the sandbox mode, language,
// timeout, and exact source code.
import type { CodeExecutionLanguage, ToolDefinition, ToolPreview } from '../agent-config.js'
import { recordEvent } from '../audit-store.js'
import { startCodeRpcBridge, type BridgedToolSummary } from '../security/code-rpc.js'
import {
  CodeSandboxError,
  clampCodeTimeoutMs,
  detectSandboxCapabilities,
  executeSandboxedCode,
  sandboxLabel,
  type ResolvedCodeExecutionConfig,
} from '../security/code-sandbox.js'

export interface ExecuteCodeBridgeProvider {
  listTools: () => BridgedToolSummary[]
  invoke: (
    tool: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ) => Promise<{ ok: true; result: unknown } | { ok: false; error: string }>
}

export interface ExecuteCodeToolOptions {
  config: ResolvedCodeExecutionConfig
  evalMode?: boolean
  bridge?: ExecuteCodeBridgeProvider
}

export function createExecuteCodeTool(agentName: string, options: ExecuteCodeToolOptions): ToolDefinition | undefined {
  const cfg = options.config
  if (!cfg.enabled) return undefined

  const languages = cfg.languages.length ? cfg.languages : (['python', 'javascript'] as CodeExecutionLanguage[])
  const hasBridge = Boolean(options.bridge && cfg.allowTools)
  const ptcNote = hasBridge
    ? ' Programmatic tool calling is enabled: import `loopengine_tools` (`import loopengine_tools as tools; tools.list_tools(); tools.call("tool_name", {...})` in Python, or `import * as tools from "./loopengine_tools.mjs"; await tools.call("tool_name", {...})` in JavaScript) to call allowed read-only tools in loops without bloating context.'
    : ''

  return {
    name: 'system_execute_code',
    safe: false,
    untrusted: true,
    timeoutMs: Math.min(cfg.timeoutMs + 10_000, 130_000),
    description:
      `Run a short ${languages.join(' or ')} script (standard library only) inside an isolated, no-network sandbox for exact math, CSV/JSON/text processing, data aggregation, or generating files (CSV, JSON, HTML/SVG reports, and data files). ` +
      'Pass structured data via input_json (readable at `input/data.json`) or allowlisted files via input_files (readable under `input/`). ' +
      'Write any shareable output files to `output/<filename>` — LoopEngine returns signed download links automatically. ' +
      `Environment secrets and outbound network are disabled; default timeout is ${Math.round(cfg.timeoutMs / 1000)}s.` +
      ptcNote,
    input_schema: {
      type: 'object',
      properties: {
        language: {
          type: 'string',
          enum: languages,
          description: `Script language (${languages.join(' or ')}).`,
        },
        code: {
          type: 'string',
          description: 'Script source code to execute (max 50,000 chars).',
        },
        input_json: {
          description: 'Optional JSON data written read-only to input/data.json for the script to process.',
        },
        input_files: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional file paths from the agent files folder or temp dir staged read-only into input/.',
        },
        timeout_sec: {
          type: 'number',
          description: `Optional execution timeout in seconds (default ${Math.round(cfg.timeoutMs / 1000)}, max 120).`,
        },
      },
      required: ['language', 'code'],
    },
    preview: (input): ToolPreview => {
      const lang = (typeof input.language === 'string' ? input.language : languages[0]) as CodeExecutionLanguage
      const code = typeof input.code === 'string' ? input.code : ''
      const timeoutMs =
        typeof input.timeout_sec === 'number' && Number.isFinite(input.timeout_sec)
          ? clampCodeTimeoutMs(input.timeout_sec * 1000)
          : cfg.timeoutMs
      const caps = detectSandboxCapabilities()
      const backend = caps.backendFor[lang]
      const bridgedCount = hasBridge ? options.bridge!.listTools().length : 0
      const files = Array.isArray(input.input_files) ? input.input_files.filter((f): f is string => typeof f === 'string') : []
      const weakNetwork = backend === 'unsafe-local' || backend === 'node-permission'
      return {
        summary: `Run ${lang} script in sandbox (${backend ? sandboxLabel(backend) : 'unavailable'}, ${Math.round(timeoutMs / 1000)}s limit)`,
        impact: weakNetwork ? 'high' : 'medium',
        fields: [
          { label: 'Language', value: lang },
          { label: 'Sandbox', value: backend ? sandboxLabel(backend) : 'Not available' },
          { label: 'Network', value: weakNetwork ? 'Not isolated' : 'Disabled' },
          { label: 'Timeout', value: `${Math.round(timeoutMs / 1000)}s` },
          ...(files.length ? [{ label: 'Input files', value: files.join(', ') }] : []),
          ...(input.input_json !== undefined ? [{ label: 'Input JSON', value: 'input/data.json attached' }] : []),
          ...(bridgedCount > 0 ? [{ label: 'Bridged read-only tools', value: `${bridgedCount} available (max ${cfg.maxToolCalls} calls)` }] : []),
        ],
        diff: { before: '', after: code, format: 'code' },
      }
    },
    execute: async (input, ctx) => {
      const args = (input ?? {}) as {
        language?: unknown
        code?: unknown
        input_json?: unknown
        input_files?: unknown
        timeout_sec?: unknown
      }
      const language = typeof args.language === 'string' ? (args.language.trim().toLowerCase() as CodeExecutionLanguage) : ('' as CodeExecutionLanguage)
      if (!languages.includes(language)) {
        return JSON.stringify({ error: `Language "${String(args.language)}" is not enabled for this agent. Enabled: ${languages.join(', ')}.` })
      }
      const code = typeof args.code === 'string' ? args.code : ''
      if (!code.trim()) {
        return JSON.stringify({ error: 'code must be a non-empty string.' })
      }
      const timeoutMs =
        typeof args.timeout_sec === 'number' && Number.isFinite(args.timeout_sec)
          ? Math.min(clampCodeTimeoutMs(args.timeout_sec * 1000), cfg.timeoutMs)
          : cfg.timeoutMs
      const inputFiles = Array.isArray(args.input_files)
        ? args.input_files.filter((f): f is string => typeof f === 'string' && Boolean(f.trim()))
        : undefined

      const caps = detectSandboxCapabilities()
      const backend = caps.backendFor[language]
      const bridgedTools = hasBridge ? options.bridge!.listTools() : []
      const rpcBridge =
        hasBridge && bridgedTools.length > 0
          ? await startCodeRpcBridge({
              tools: bridgedTools,
              invoke: (tool, toolArgs) => options.bridge!.invoke(tool, toolArgs, ctx.signal),
              maxCalls: cfg.maxToolCalls,
              worldConnectable: backend === 'docker',
              signal: ctx.signal,
            })
          : undefined

      try {
        const res = await executeSandboxedCode({
          language,
          code,
          ...(args.input_json !== undefined ? { inputJson: args.input_json } : {}),
          ...(inputFiles?.length ? { inputFiles } : {}),
          timeoutMs,
          dockerImage: cfg.dockerImage,
          agentFiles: ctx.files,
          persistOutputs: !options.evalMode,
          rpcBridge,
          signal: ctx.signal,
        })

        if (!options.evalMode) {
          recordEvent({
            agent: agentName,
            kind: 'tool',
            data: {
              tool: 'system_execute_code',
              language: res.language,
              sandbox: res.sandbox,
              ok: res.ok,
              exit_code: res.exitCode,
              timed_out: res.timedOut,
              ...(res.memoryLimitExceeded ? { memory_limit_exceeded: true } : {}),
              duration_ms: res.durationMs,
              output_files: res.outputFiles.length,
              ...(res.outputWarnings.length ? { output_warnings: res.outputWarnings.length } : {}),
              ...(rpcBridge ? { bridged_tool_calls: rpcBridge.calls.length } : {}),
              ...(ctx.sessionId ? { session_id: ctx.sessionId } : {}),
            },
          })
        }

        return JSON.stringify({
          ok: res.ok,
          language: res.language,
          sandbox: res.sandbox,
          exit_code: res.exitCode,
          timed_out: res.timedOut,
          ...(res.memoryLimitExceeded ? { memory_limit_exceeded: true } : {}),
          ...(res.aborted ? { aborted: true } : {}),
          duration_ms: res.durationMs,
          stdout: res.stdout,
          stderr: res.stderr,
          ...(res.outputFiles.length ? { output_files: res.outputFiles } : {}),
          ...(res.outputWarnings.length ? { output_warnings: res.outputWarnings } : {}),
          ...(rpcBridge ? { tool_calls_made: rpcBridge.calls } : {}),
        })
      } catch (err) {
        if (err instanceof CodeSandboxError) {
          return JSON.stringify({ ok: false, error: err.message })
        }
        throw err
      } finally {
        await rpcBridge?.close()
      }
    },
  }
}
