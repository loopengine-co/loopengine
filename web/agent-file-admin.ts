// Lets an operator edit an already-registered agent's systemPrompt/model
// directly from /agents/config's Overview tab, persisting the change to
// agents/<name>/index.ts itself — unlike gateway-tools.yml/actauth.yml/
// SKILL.md (plain data, safe to fully regenerate or edit via a
// dedicated Document API), an agent's index.ts is real TypeScript source
// that can also carry custom imports, a hand-written createModelCall,
// other AgentConfig fields, and comments an operator cares about. This
// edits via the TypeScript compiler API's AST plus exact source
// character offsets — the closest equivalent this repo has to `yaml`'s
// own Document API (parse -> locate the exact node -> splice its source
// text -> nothing else in the file changes) for TS source, since there's
// no ready-made "TS Document API" the way there is for YAML.
//
// Deliberately conservative: refuses, with a clear error, to touch a
// field whose *current* value isn't a plain, recognizable shape
// (systemPrompt: a string literal; model: an inline object literal with
// string-literal provider/model) rather than guess at rewriting anything
// more complex — a hand-customized agent (a template literal
// systemPrompt, a custom createModelCall instead of config.model, ...)
// is exactly the case this must never touch blindly.
//
// Deliberately lives outside bin/cli.ts, even though it reuses bin/cli.ts's own
// AgentModelError/Provider shape: bin/cli.ts is published as loopengine's
// own CLI binary (dist/bin/cli.js — see package.json's own "files" list),
// and this module's use of the `typescript` package (a devDependency,
// not a real dependency, of this package) would risk breaking
// `npx loopengine <command>` for any consumer whose own project doesn't
// happen to also have typescript installed. This module (like
// skills-admin.ts/actauth-admin.ts/global-config.ts before it) is only
// ever imported by adapters/http.ts, which itself is never published as
// part of the loopengine package — it's project-owned source a
// scaffolded project gets its own copy of, where `typescript` is already
// a guaranteed devDependency (see create-loopengine's own template
// package.json).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import type TS from 'typescript'
import type { AgentCodeExecutionConfig, AgentMemoryConfig } from '../core/agent-config.js'
import { agentDir } from '../core/agent-env.js'
import { AgentModelError } from '../bin/cli.js'

// Loaded on the first edit, not at import: typescript is ~9 MB of JS and
// index.ts re-exports this module, so importing it eagerly added more
// than a second to every server's startup on a small machine.
let ts: typeof TS
function loadTypeScript(): typeof TS {
  return (ts ??= createRequire(import.meta.url)('typescript') as typeof TS)
}

export class AgentEditNotSupportedError extends Error {}
export class AgentFileNotFoundError extends Error {}

type Provider = 'anthropic' | 'openai' | 'deepseek' | 'kimi' | 'glm' | 'gemini' | 'xai' | 'meta'

/** The providers whose model calls take a reasoning effort. */
export const REASONING_PROVIDERS: Provider[] = ['openai', 'anthropic']

const MODEL_ENV_VAR: Record<Provider, string> = {
  anthropic: 'ANTHROPIC_API_KEY',
  openai: 'OPENAI_API_KEY',
  deepseek: 'DEEPSEEK_API_KEY',
  // Moonshot AI's own env var name, not KIMI_API_KEY — see
  // core/model-calls/kimi-model-call.ts's own header comment for why.
  kimi: 'MOONSHOT_API_KEY',
  glm: 'GLM_API_KEY',
  gemini: 'GEMINI_API_KEY',
  xai: 'XAI_API_KEY',
  // LiteLLM's name; see core/model-calls/meta-model-call.ts.
  meta: 'META_API_KEY',
}

// The exact shape agentIndexTemplate (bin/cli.ts) always generates for the
// model field's trailing comment — used to recognize a comment this
// tooling itself wrote (safe to correct) versus anything else an
// operator might have hand-written there (left alone — see
// updateModelComment's own doc comment).
const MODEL_COMMENT_PATTERN = /^\/\/\s*reads\s+[A-Z_]+$/

export interface AgentEditableFields {
  /** Empty removes it, so the agent shows by its name again. */
  displayName?: string
  systemPrompt?: string
  /** fallbacks: the models that answer when this one fails for a reason
   * that passes (AgentModelConfig.fallbacks); null or [] removes them,
   * leaving it out keeps the file's own. */
  model?: { provider: Provider; model?: string; maxTokens?: number; reasoningEffort?: string; fallbacks?: Array<{ provider: Provider; model?: string }> | null }
  maxTurns?: number
  contextBudgetTokens?: number
  skillIndexBudgetTokens?: number
  memory?: AgentMemoryConfig
  codeExecution?: AgentCodeExecutionConfig
}

export interface AgentEditResult {
  displayName?: string
  systemPrompt?: string
  /** fallbacks: set only when the edit changed them. */
  model?: { provider: Provider; model: string; maxTokens?: number; reasoningEffort?: string; fallbacks?: Array<{ provider: Provider; model: string }> }
  maxTurns?: number
  contextBudgetTokens?: number
  skillIndexBudgetTokens?: number
  memory?: AgentMemoryConfig
  codeExecution?: AgentCodeExecutionConfig
}

// Escapes a value for safe interpolation into a single-quoted TS string
// literal in generated code — same reasoning (and same escaping) as
// bin/cli.ts's own tsStringLiteral, duplicated rather than imported since
// bin/cli.ts's copy is a private, unexported helper and this is the only
// other place that needs it.
function tsStringLiteral(value: string): string {
  return "'" + value.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n') + "'"
}

// ts.getTrailingCommentRanges only looks for a comment starting exactly
// at `pos`, skipping whitespace but not other tokens — a trailing comma
// right after the model property's own end (the common case: model
// usually isn't the last property) sits in the way, so this retries one
// character further in if the first attempt found nothing and that
// character is a comma. Confirmed both cases live against a real parse
// before landing this — `getTrailingCommentRanges` genuinely returns
// undefined at the property's own end when a comma follows.
function trailingCommentAfter(source: string, pos: number): TS.CommentRange | undefined {
  const ranges = ts.getTrailingCommentRanges(source, pos) ?? (source[pos] === ',' ? ts.getTrailingCommentRanges(source, pos + 1) : undefined)
  return ranges?.[0]
}

function findConfigObjectLiteral(sourceFile: TS.SourceFile): TS.ObjectLiteralExpression | undefined {
  for (const stmt of sourceFile.statements) {
    if (!ts.isVariableStatement(stmt)) continue
    if (!stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue
    for (const decl of stmt.declarationList.declarations) {
      if (ts.isIdentifier(decl.name) && decl.name.text === 'config' && decl.initializer && ts.isObjectLiteralExpression(decl.initializer)) {
        return decl.initializer
      }
    }
  }
  return undefined
}

function findProperty(obj: TS.ObjectLiteralExpression, name: string): TS.ObjectLiteralElementLike | undefined {
  return obj.properties.find((p) => p.name !== undefined && ts.isIdentifier(p.name) && p.name.text === name)
}

interface TextEdit {
  start: number
  end: number
  text: string
}

// maxTurns/contextBudgetTokens/skillIndexBudgetTokens are the only three
// AgentConfig fields this file edits that are *usually absent* — every
// agent in this repo, and create-loopengine's own scaffold template,
// leaves all three unset and rides run-agent.ts's own defaults (25 /
// 100000 / 2000), unlike systemPrompt/model which agentIndexTemplate always
// writes out explicitly. So "the property isn't in this file" can't mean
// refuse here the way it does for a genuinely unusual systemPrompt/model
// shape — that would make every freshly scaffolded agent's limits
// permanently uneditable through this API. Missing properties are
// collected into `toInsert` instead and spliced in as new lines just
// before the object literal's closing brace (see editAgentFile's own use
// of this); an *existing* property whose value isn't a plain number
// literal is still refused, same "don't guess" rule as everything else
// in this file.
function upsertNumericProperty(
  configObj: TS.ObjectLiteralExpression,
  sourceFile: TS.SourceFile,
  edits: TextEdit[],
  toInsert: string[],
  name: string,
  value: number,
): void {
  const prop = findProperty(configObj, name)
  if (!prop) {
    toInsert.push(`${name}: ${value}`)
    return
  }
  if (!ts.isPropertyAssignment(prop) || !ts.isNumericLiteral(prop.initializer)) {
    throw new AgentEditNotSupportedError(`${name} in this file is not a plain number literal — edit it directly.`)
  }
  edits.push({ start: prop.initializer.getStart(sourceFile), end: prop.initializer.getEnd(), text: String(value) })
}

/** Surgically rewrites just the fields given in `fields` — see this
 * file's own header comment for why, and for the "refuse rather than
 * guess" rule this follows for anything that isn't a plain, recognizable
 * shape. Returns the values actually written (model's own default
 * resolution included), so the caller (adapters/http.ts's
 * handleEditAgent) can apply the exact same values to the *live*
 * registry entry — see core/agent-registry.ts's own updateAgent — without
 * needing to re-derive them. A field omitted from `fields` entirely is
 * left completely untouched, both on disk and in the return value. */
export function editAgentFile(agentName: string, fields: AgentEditableFields): AgentEditResult {
  loadTypeScript()
  const indexPath = join(agentDir(agentName), 'index.ts')
  let source: string
  try {
    source = readFileSync(indexPath, 'utf8')
  } catch {
    throw new AgentFileNotFoundError(`agents/${agentName}/index.ts not found.`)
  }

  const sourceFile = ts.createSourceFile(indexPath, source, ts.ScriptTarget.Latest, true)
  const configObj = findConfigObjectLiteral(sourceFile)
  if (!configObj) {
    throw new AgentEditNotSupportedError('Could not find "export const config: AgentConfig = { ... }" in this file — edit it directly.')
  }

  const edits: TextEdit[] = []
  const result: AgentEditResult = {}

  const toInsert: string[] = []

  if (fields.displayName !== undefined) {
    const displayName = fields.displayName.trim()
    const prop = findProperty(configObj, 'displayName')
    if (prop && (!ts.isPropertyAssignment(prop) || !ts.isStringLiteral(prop.initializer))) {
      throw new AgentEditNotSupportedError('displayName in this file is not a plain string literal — edit it directly.')
    }
    if (prop && displayName) {
      edits.push({ start: (prop as TS.PropertyAssignment).initializer.getStart(sourceFile), end: (prop as TS.PropertyAssignment).initializer.getEnd(), text: tsStringLiteral(displayName) })
    } else if (prop) {
      // Its whole line, comma and line break included.
      const lineStart = source.lastIndexOf('\n', prop.getStart(sourceFile)) + 1
      let end = prop.getEnd()
      if (source[end] === ',') end++
      const lineEnd = source.indexOf('\n', end)
      edits.push({ start: lineStart, end: lineEnd === -1 ? end : lineEnd + 1, text: '' })
    } else if (displayName) {
      // Right after name, where the scaffold writes it.
      const nameProp = findProperty(configObj, 'name')
      if (nameProp) {
        let at = nameProp.getEnd()
        if (source[at] === ',') at++
        edits.push({ start: at, end: at, text: `\n  displayName: ${tsStringLiteral(displayName)},` })
      } else {
        toInsert.push(`displayName: ${tsStringLiteral(displayName)}`)
      }
    }
    result.displayName = displayName
  }

  if (fields.systemPrompt !== undefined) {
    const prop = findProperty(configObj, 'systemPrompt')
    if (!prop || !ts.isPropertyAssignment(prop) || !ts.isStringLiteral(prop.initializer)) {
      throw new AgentEditNotSupportedError('systemPrompt in this file is not a plain string literal — edit it directly.')
    }
    edits.push({ start: prop.initializer.getStart(sourceFile), end: prop.initializer.getEnd(), text: tsStringLiteral(fields.systemPrompt) })
    result.systemPrompt = fields.systemPrompt
  }

  if (fields.model !== undefined) {
    const prop = findProperty(configObj, 'model')
    if (!prop || !ts.isPropertyAssignment(prop) || !ts.isObjectLiteralExpression(prop.initializer)) {
      throw new AgentEditNotSupportedError('model in this file is not a plain inline object — it may use a custom createModelCall; edit it directly.')
    }
    const provider = fields.model.provider
    const modelName = fields.model.model?.trim() || (provider === 'anthropic' ? 'claude-sonnet-5-5' : '')
    if (provider !== 'anthropic' && !modelName) {
      throw new AgentModelError(`A model name is required for provider '${provider}' — only anthropic has a default (claude-sonnet-5-5).`)
    }
    const maxTokens = fields.model.maxTokens
    if (maxTokens !== undefined && (!Number.isInteger(maxTokens) || maxTokens < 1)) {
      throw new AgentEditNotSupportedError('model.maxTokens must be a positive integer.')
    }
    const reasoningEffort = fields.model.reasoningEffort
    // Only AgentModelConfig's 'openai' and 'anthropic' variants carry this
    // (see their doc comments) — refusing rather than silently dropping it
    // for another provider, same "don't guess" posture the model-name
    // check right above already follows.
    if (reasoningEffort !== undefined && !REASONING_PROVIDERS.includes(provider)) {
      throw new AgentModelError(`model.reasoningEffort only applies to providers ${REASONING_PROVIDERS.join(' and ')} — '${provider}' doesn't support it.`)
    }
    // Every field the form actually round-trips (not just provider/model)
    // — omitting maxTokens/reasoningEffort here, the way this used to
    // unconditionally build `{ provider, model }` alone, would silently
    // wipe out a value that was already set the moment an operator
    // changed anything else about the model through this same form.
    const objectFields = [`provider: '${provider}'`, `model: ${tsStringLiteral(modelName)}`]
    if (maxTokens !== undefined) objectFields.push(`maxTokens: ${maxTokens}`)
    if (reasoningEffort !== undefined) objectFields.push(`reasoningEffort: ${tsStringLiteral(reasoningEffort)}`)
    // Fallback models, when the edit sets them; each needs a model name
    // (anthropic's has a default).
    let fallbacks: Array<{ provider: Provider; model: string }> | undefined
    if (fields.model.fallbacks !== undefined) {
      fallbacks = (fields.model.fallbacks ?? []).map((f) => {
        if (!MODEL_ENV_VAR[f.provider]) throw new AgentModelError(`Unknown fallback provider '${String(f.provider)}'.`)
        const name = f.model?.trim() || (f.provider === 'anthropic' ? 'claude-sonnet-5-5' : '')
        if (!name) throw new AgentModelError(`A fallback model name is required for provider '${f.provider}'.`)
        return { provider: f.provider, model: name }
      })
      if (fallbacks.length) objectFields.push(`fallbacks: [${fallbacks.map((f) => `{ provider: '${f.provider}', model: ${tsStringLiteral(f.model)} }`).join(', ')}]`)
    }
    // Anything else written in the file's model object (timeoutMs,
    // maxRetries, fallbacks the edit didn't touch, baseURL…) stays as written.
    const managed = new Set(['provider', 'model', 'maxTokens', 'reasoningEffort', ...(fields.model.fallbacks !== undefined ? ['fallbacks'] : [])])
    for (const p of prop.initializer.properties) {
      const key = p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : undefined
      if (key && managed.has(key)) continue
      objectFields.push(p.getText(sourceFile))
    }
    edits.push({
      start: prop.initializer.getStart(sourceFile),
      end: prop.initializer.getEnd(),
      text: `{ ${objectFields.join(', ')} }`,
    })
    result.model = { provider, model: modelName, maxTokens, reasoningEffort, ...(fallbacks ? { fallbacks } : {}) }

    // The property's own value is now correct, but a stale
    // "// reads ANTHROPIC_API_KEY" sitting right after it (from before a
    // provider change) would be actively misleading, not just cosmetic —
    // it'd point an operator at the wrong env var. Only touched if it
    // still matches the exact shape agentIndexTemplate itself generates
    // (see MODEL_COMMENT_PATTERN) — a hand-written comment in that spot
    // is left alone, same "don't guess" rule the value itself follows.
    const comment = trailingCommentAfter(source, prop.getEnd())
    if (comment && MODEL_COMMENT_PATTERN.test(source.slice(comment.pos, comment.end))) {
      edits.push({ start: comment.pos, end: comment.end, text: `// reads ${MODEL_ENV_VAR[provider]}` })
    }
  }

  for (const name of ['maxTurns', 'contextBudgetTokens', 'skillIndexBudgetTokens'] as const) {
    const value = fields[name]
    if (value === undefined) continue
    if (!Number.isInteger(value) || value < 1) {
      throw new AgentEditNotSupportedError(`${name} must be a positive integer.`)
    }
    upsertNumericProperty(configObj, sourceFile, edits, toInsert, name, value)
    result[name] = value
  }

  if (fields.memory !== undefined) {
    const mem = fields.memory
    let serialized: string
    if (typeof mem === 'boolean') {
      serialized = mem ? 'true' : 'false'
    } else if (mem && typeof mem === 'object') {
      const parts: string[] = []
      if (mem.enabled !== undefined) parts.push(`enabled: ${mem.enabled ? 'true' : 'false'}`)
      if (mem.maxPinnedChars !== undefined) {
        if (!Number.isInteger(mem.maxPinnedChars) || mem.maxPinnedChars < 200 || mem.maxPinnedChars > 20_000) {
          throw new AgentEditNotSupportedError('memory.maxPinnedChars must be an integer between 200 and 20000.')
        }
        parts.push(`maxPinnedChars: ${mem.maxPinnedChars}`)
      }
      if (mem.spaceRead !== undefined) parts.push(`spaceRead: ${mem.spaceRead ? 'true' : 'false'}`)
      if (mem.spaceWrite !== undefined) parts.push(`spaceWrite: ${mem.spaceWrite ? 'true' : 'false'}`)
      if (mem.allowUntrustedWrites !== undefined) parts.push(`allowUntrustedWrites: ${mem.allowUntrustedWrites ? 'true' : 'false'}`)
      serialized = parts.length ? `{ ${parts.join(', ')} }` : 'true'
    } else {
      throw new AgentEditNotSupportedError('memory must be a boolean or plain config object.')
    }
    const prop = findProperty(configObj, 'memory')
    if (!prop) {
      toInsert.push(`memory: ${serialized}`)
    } else {
      const okShape =
        ts.isPropertyAssignment(prop) &&
        (prop.initializer.kind === ts.SyntaxKind.TrueKeyword ||
          prop.initializer.kind === ts.SyntaxKind.FalseKeyword ||
          ts.isObjectLiteralExpression(prop.initializer))
      if (!okShape) {
        throw new AgentEditNotSupportedError('memory in this file is not a plain boolean or object literal — edit it directly.')
      }
      edits.push({ start: prop.initializer.getStart(sourceFile), end: prop.initializer.getEnd(), text: serialized })
    }
    result.memory = mem
  }

  if (fields.codeExecution !== undefined) {
    const ce = fields.codeExecution
    let serialized: string
    if (typeof ce === 'boolean') {
      serialized = ce ? 'true' : 'false'
    } else if (ce && typeof ce === 'object') {
      const parts: string[] = []
      if (ce.enabled !== undefined) parts.push(`enabled: ${ce.enabled ? 'true' : 'false'}`)
      if (ce.languages !== undefined) {
        const clean = ce.languages.filter((l) => l === 'python' || l === 'javascript')
        if (!clean.length) throw new AgentEditNotSupportedError('codeExecution.languages must include python and/or javascript.')
        parts.push(`languages: [${clean.map((l) => `'${l}'`).join(', ')}]`)
      }
      if (ce.timeoutMs !== undefined) {
        if (!Number.isInteger(ce.timeoutMs) || ce.timeoutMs < 1_000 || ce.timeoutMs > 120_000) {
          throw new AgentEditNotSupportedError('codeExecution.timeoutMs must be an integer between 1000 and 120000.')
        }
        parts.push(`timeoutMs: ${ce.timeoutMs}`)
      }
      if (ce.allowTools !== undefined) {
        if (typeof ce.allowTools === 'boolean') {
          parts.push(`allowTools: ${ce.allowTools ? 'true' : 'false'}`)
        } else if (Array.isArray(ce.allowTools)) {
          parts.push(`allowTools: [${ce.allowTools.map((t) => tsStringLiteral(String(t))).join(', ')}]`)
        } else {
          throw new AgentEditNotSupportedError('codeExecution.allowTools must be a boolean or string array.')
        }
      }
      if (ce.maxToolCalls !== undefined) {
        if (!Number.isInteger(ce.maxToolCalls) || ce.maxToolCalls < 1 || ce.maxToolCalls > 100) {
          throw new AgentEditNotSupportedError('codeExecution.maxToolCalls must be an integer between 1 and 100.')
        }
        parts.push(`maxToolCalls: ${ce.maxToolCalls}`)
      }
      if (ce.dockerImage !== undefined && ce.dockerImage.trim()) {
        parts.push(`dockerImage: ${tsStringLiteral(ce.dockerImage.trim())}`)
      }
      serialized = parts.length ? `{ ${parts.join(', ')} }` : 'false'
    } else {
      throw new AgentEditNotSupportedError('codeExecution must be a boolean or plain config object.')
    }
    const prop = findProperty(configObj, 'codeExecution')
    if (!prop) {
      toInsert.push(`codeExecution: ${serialized}`)
    } else {
      const okShape =
        ts.isPropertyAssignment(prop) &&
        (prop.initializer.kind === ts.SyntaxKind.TrueKeyword ||
          prop.initializer.kind === ts.SyntaxKind.FalseKeyword ||
          ts.isObjectLiteralExpression(prop.initializer))
      if (!okShape) {
        throw new AgentEditNotSupportedError('codeExecution in this file is not a plain boolean or object literal — edit it directly.')
      }
      edits.push({ start: prop.initializer.getStart(sourceFile), end: prop.initializer.getEnd(), text: serialized })
    }
    result.codeExecution = ce
  }

  if (toInsert.length) {
    // Insert right before the closing "}", not right after the last
    // property node — a hand-written trailing line comment there (like
    // model's own "// reads ANTHROPIC_API_KEY" above) would otherwise end
    // up with new properties spliced into the middle of it. The object's
    // own pre-existing newline-before-"}" becomes the separator before
    // the first inserted line for free; only an object with *no*
    // properties at all needs its own leading newline.
    const closeBracePos = configObj.getEnd() - 1
    const hasProps = configObj.properties.length > 0
    const needsLeadingComma = hasProps && !configObj.properties.hasTrailingComma
    const text = (hasProps ? '' : '\n') + (needsLeadingComma ? ',' : '') + toInsert.map((p) => `  ${p},\n`).join('')
    edits.push({ start: closeBracePos, end: closeBracePos, text })
  }

  if (!edits.length) return result

  // Apply from the end of the file backward — each edit's start/end was
  // computed against the *original* source, so splicing front-to-back
  // would shift every later offset out from under the next edit.
  edits.sort((a, b) => b.start - a.start)
  let updated = source
  for (const edit of edits) {
    updated = updated.slice(0, edit.start) + edit.text + updated.slice(edit.end)
  }
  writeFileSync(indexPath, updated)

  return result
}
