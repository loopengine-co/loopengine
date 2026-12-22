// Zero-dependency reader & surgical editor for an agent's own
// `agents/<name>/index.ts` (`name`, `displayName`, `systemPrompt`).
//
// Keeps `core/workflows.ts` publishable in npm without pulling in the 9 MB
// `typescript` devDependency, while letting `agents/<name>/index.ts` act as
// the single source of truth for focused 1-job agents (no mirrored
// `skills/main/SKILL.md` file on disk).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

export interface AgentIndexMeta {
  hasIndex: boolean
  name?: string
  displayName?: string
  systemPrompt?: string
}

export interface AgentPromptResolution {
  name?: string
  displayName?: string
  systemPrompt?: string
}

type PromptResolver = (agentDir: string) => AgentPromptResolution | undefined

let runtimePromptResolver: PromptResolver | undefined

/** Optional runtime fallback registered by adapters (e.g. adapters/http.ts)
 * so agents whose `index.ts` computes `systemPrompt` dynamically instead of
 * using a plain string literal still expose their live prompt to `readWorkflow`. */
export function setAgentPromptResolver(resolver: PromptResolver | undefined): void {
  runtimePromptResolver = resolver
}

export function resolveRuntimeAgentPrompt(agentDir: string): AgentPromptResolution | undefined {
  try {
    return runtimePromptResolver?.(resolve(agentDir))
  } catch {
    return undefined
  }
}

interface StringSpan {
  start: number
  end: number
  value: string
  propStart: number
  propEnd: number
}

interface ConfigScan {
  openBrace: number
  closeBrace: number
  props: Map<string, StringSpan>
  /** Property names present at top level of `config` whose value wasn't a plain string literal. */
  nonLiteralProps: Set<string>
}

function skipWsAndComments(src: string, pos: number): number {
  let i = pos
  const n = src.length
  while (i < n) {
    const ch = src[i]!
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++
      continue
    }
    if (ch === '/' && src[i + 1] === '/') {
      i += 2
      while (i < n && src[i] !== '\n') i++
      continue
    }
    if (ch === '/' && src[i + 1] === '*') {
      i += 2
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++
      i = Math.min(n, i + 2)
      continue
    }
    break
  }
  return i
}

function decodeEscape(src: string, i: number): { char: string; next: number } {
  const esc = src[i]
  if (esc === undefined) return { char: '', next: i }
  switch (esc) {
    case 'n': return { char: '\n', next: i + 1 }
    case 'r': return { char: '\r', next: i + 1 }
    case 't': return { char: '\t', next: i + 1 }
    case 'b': return { char: '\b', next: i + 1 }
    case 'f': return { char: '\f', next: i + 1 }
    case 'v': return { char: '\v', next: i + 1 }
    case '0': return { char: '\0', next: i + 1 }
    case '\\': return { char: '\\', next: i + 1 }
    case "'": return { char: "'", next: i + 1 }
    case '"': return { char: '"', next: i + 1 }
    case '`': return { char: '`', next: i + 1 }
    case '\n': return { char: '', next: i + 1 }
    case '\r': return { char: '', next: src[i + 1] === '\n' ? i + 2 : i + 1 }
    case 'x': {
      const hex = src.slice(i + 1, i + 3)
      if (/^[0-9a-fA-F]{2}$/.test(hex)) return { char: String.fromCharCode(parseInt(hex, 16)), next: i + 3 }
      return { char: 'x', next: i + 1 }
    }
    case 'u': {
      if (src[i + 1] === '{') {
        const close = src.indexOf('}', i + 2)
        const hex = close > i + 2 ? src.slice(i + 2, close) : ''
        if (hex && /^[0-9a-fA-F]+$/.test(hex)) {
          const cp = parseInt(hex, 16)
          if (cp <= 0x10ffff) return { char: String.fromCodePoint(cp), next: close + 1 }
        }
      } else {
        const hex = src.slice(i + 1, i + 5)
        if (/^[0-9a-fA-F]{4}$/.test(hex)) return { char: String.fromCharCode(parseInt(hex, 16)), next: i + 5 }
      }
      return { char: 'u', next: i + 1 }
    }
    default: return { char: esc, next: i + 1 }
  }
}

/** Reads a plain string literal ('...', "...", or no-substitution `...`) starting at `pos`. */
function readStringLiteral(src: string, pos: number): { end: number; value: string } | undefined {
  const quote = src[pos]
  if (quote !== "'" && quote !== '"' && quote !== '`') return undefined
  let i = pos + 1
  const n = src.length
  let out = ''
  while (i < n) {
    const ch = src[i]!
    if (ch === '\\') {
      const dec = decodeEscape(src, i + 1)
      out += dec.char
      i = dec.next
      continue
    }
    if (quote === '`' && ch === '$' && src[i + 1] === '{') {
      // Dynamic template interpolation — not a plain string literal.
      return undefined
    }
    if (ch === quote) {
      return { end: i + 1, value: out }
    }
    if ((quote === "'" || quote === '"') && (ch === '\n' || ch === '\r')) {
      return undefined
    }
    out += ch
    i++
  }
  return undefined
}

/** Skips a string or template literal (including nested `${...}`) starting at `pos`. */
function skipLiteral(src: string, pos: number): number {
  const quote = src[pos]
  let i = pos + 1
  const n = src.length
  while (i < n) {
    const ch = src[i]!
    if (ch === '\\') {
      i += 2
      continue
    }
    if (quote === '`' && ch === '$' && src[i + 1] === '{') {
      i += 2
      let depth = 1
      while (i < n && depth > 0) {
        i = skipWsAndComments(src, i)
        if (i >= n) break
        const c = src[i]!
        if (c === "'" || c === '"' || c === '`') {
          i = skipLiteral(src, i)
        } else if (c === '{') {
          depth++
          i++
        } else if (c === '}') {
          depth--
          i++
        } else {
          i++
        }
      }
      continue
    }
    if (ch === quote) return i + 1
    i++
  }
  return n
}

function findConfigObjectOpenBrace(src: string): number {
  // Match `export const config` (optionally with type annotation) followed by `=` and `{`
  const re = /\bexport\s+const\s+config\b/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src)) !== null) {
    let i = m.index + m[0].length
    const n = src.length
    // Walk to the `=` sign (skipping optional `: AgentConfig` / comments / nested angle brackets)
    let angle = 0
    let paren = 0
    let brace = 0
    while (i < n) {
      i = skipWsAndComments(src, i)
      if (i >= n) break
      const ch = src[i]!
      if (ch === "'" || ch === '"' || ch === '`') {
        i = skipLiteral(src, i)
        continue
      }
      if (ch === '<') { angle++; i++; continue }
      if (ch === '>' && angle > 0) { angle--; i++; continue }
      if (ch === '(') { paren++; i++; continue }
      if (ch === ')' && paren > 0) { paren--; i++; continue }
      if (ch === '{') { brace++; i++; continue }
      if (ch === '}' && brace > 0) { brace--; i++; continue }
      if (ch === '=' && src[i + 1] !== '>' && angle === 0 && paren === 0 && brace === 0) {
        i = skipWsAndComments(src, i + 1)
        // Unwrap optional parenthesized expressions `({ ... })`
        while (src[i] === '(') i = skipWsAndComments(src, i + 1)
        if (src[i] === '{') return i
        break
      }
      if (ch === ';') break
      i++
    }
  }
  return -1
}

function scanConfigObject(src: string): ConfigScan | undefined {
  const openBrace = findConfigObjectOpenBrace(src)
  if (openBrace < 0) return undefined
  const props = new Map<string, StringSpan>()
  const nonLiteralProps = new Set<string>()
  const n = src.length
  let i = openBrace + 1

  while (i < n) {
    i = skipWsAndComments(src, i)
    if (i >= n) return undefined
    if (src[i] === '}') return { openBrace, closeBrace: i, props, nonLiteralProps }
    if (src[i] === ',') { i++; continue }

    const propStart = i
    // Read property key (identifier or quoted string) or skip spread/computed/method
    let key: string | undefined
    if (src[i] === "'" || src[i] === '"') {
      const lit = readStringLiteral(src, i)
      if (!lit) return undefined
      key = lit.value
      i = lit.end
    } else if (/[A-Za-z_$]/.test(src[i]!)) {
      const start = i
      while (i < n && /[A-Za-z0-9_$]/.test(src[i]!)) i++
      key = src.slice(start, i)
    }

    i = skipWsAndComments(src, i)
    if (key && src[i] === ':') {
      i = skipWsAndComments(src, i + 1)
      const valStart = i
      const lit = readStringLiteral(src, valStart)
      if (lit) {
        // Ensure literal isn't followed by `+` or `.` or binary op (e.g. 'a' + 'b' or 'a'.trim())
        const after = skipWsAndComments(src, lit.end)
        const nextCh = src[after]
        if (nextCh === ',' || nextCh === '}' || nextCh === undefined) {
          props.set(key, { start: valStart, end: lit.end, value: lit.value, propStart, propEnd: lit.end })
          i = after
          if (src[i] === ',') i++
          continue
        }
      }
      nonLiteralProps.add(key)
    }

    // Skip rest of this property/element until comma or closing brace at depth 0
    let depthBrace = 0
    let depthBracket = 0
    let depthParen = 0
    while (i < n) {
      i = skipWsAndComments(src, i)
      if (i >= n) break
      const ch = src[i]!
      if (ch === "'" || ch === '"' || ch === '`') {
        i = skipLiteral(src, i)
        continue
      }
      if (ch === '{') { depthBrace++; i++; continue }
      if (ch === '}') {
        if (depthBrace === 0 && depthBracket === 0 && depthParen === 0) break
        if (depthBrace > 0) depthBrace--
        i++
        continue
      }
      if (ch === '[') { depthBracket++; i++; continue }
      if (ch === ']') { if (depthBracket > 0) depthBracket--; i++; continue }
      if (ch === '(') { depthParen++; i++; continue }
      if (ch === ')') { if (depthParen > 0) depthParen--; i++; continue }
      if (ch === ',' && depthBrace === 0 && depthBracket === 0 && depthParen === 0) {
        i++
        break
      }
      i++
    }
  }
  return undefined
}

export function tsSingleQuotedLiteral(value: string): string {
  return "'" + value.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r/g, '\\r').replace(/\n/g, '\\n') + "'"
}

/** Reads `name`, `displayName`, and `systemPrompt` from `agents/<name>/index.ts`
 * (falling back to any registered runtime resolver for dynamic `index.ts` files). */
export function readAgentIndexMeta(agentDir: string): AgentIndexMeta {
  const indexPath = join(agentDir, 'index.ts')
  if (!existsSync(indexPath)) return { hasIndex: false }
  let source = ''
  try {
    source = readFileSync(indexPath, 'utf8')
  } catch {
    return { hasIndex: false }
  }
  const scan = scanConfigObject(source)
  const fallback = resolveRuntimeAgentPrompt(agentDir)
  const name = scan?.props.get('name')?.value ?? fallback?.name ?? basename(agentDir)
  const displayName = scan?.props.get('displayName')?.value ?? fallback?.displayName
  const systemPrompt = scan?.props.get('systemPrompt')?.value ?? fallback?.systemPrompt
  return {
    hasIndex: true,
    ...(name ? { name } : {}),
    ...(displayName !== undefined ? { displayName } : {}),
    ...(systemPrompt !== undefined ? { systemPrompt } : {}),
  }
}

/** Surgically updates `systemPrompt` and/or `displayName` inside
 * `agents/<name>/index.ts`. Preserves all imports, comments, and other fields.
 * Throws if `index.ts` is missing or the targeted property is a non-literal expression. */
export function writeAgentIndexPrompt(
  agentDir: string,
  fields: { systemPrompt?: string; displayName?: string },
): boolean {
  const indexPath = join(agentDir, 'index.ts')
  if (!existsSync(indexPath)) return false
  const source = readFileSync(indexPath, 'utf8')
  const scan = scanConfigObject(source)
  if (!scan) {
    throw new Error(`Could not find "export const config = { ... }" in ${indexPath} — edit it directly.`)
  }

  const edits: { start: number; end: number; text: string }[] = []

  if (fields.systemPrompt !== undefined) {
    const existing = scan.props.get('systemPrompt')
    if (existing) {
      if (existing.value !== fields.systemPrompt) {
        edits.push({ start: existing.start, end: existing.end, text: tsSingleQuotedLiteral(fields.systemPrompt) })
      }
    } else if (scan.nonLiteralProps.has('systemPrompt')) {
      throw new Error('systemPrompt in index.ts is not a plain string literal — edit it directly.')
    } else {
      // Insert before closing brace
      const beforeClose = source.slice(scan.openBrace + 1, scan.closeBrace).trimEnd()
      const needsComma = beforeClose.length > 0 && !beforeClose.endsWith(',')
      edits.push({
        start: scan.closeBrace,
        end: scan.closeBrace,
        text: `${needsComma ? ',' : ''}${beforeClose.length ? '' : '\n'}  systemPrompt: ${tsSingleQuotedLiteral(fields.systemPrompt)},\n`,
      })
    }
  }

  if (fields.displayName !== undefined) {
    const trimmed = fields.displayName.trim()
    const existing = scan.props.get('displayName')
    if (existing) {
      if (trimmed && existing.value !== trimmed) {
        edits.push({ start: existing.start, end: existing.end, text: tsSingleQuotedLiteral(trimmed) })
      }
    } else if (trimmed && !scan.nonLiteralProps.has('displayName')) {
      const nameProp = scan.props.get('name')
      if (nameProp) {
        let at = nameProp.propEnd
        if (source[at] === ',') at++
        edits.push({ start: at, end: at, text: `\n  displayName: ${tsSingleQuotedLiteral(trimmed)},` })
      } else {
        const beforeClose = source.slice(scan.openBrace + 1, scan.closeBrace).trimEnd()
        const needsComma = beforeClose.length > 0 && !beforeClose.endsWith(',')
        edits.push({
          start: scan.closeBrace,
          end: scan.closeBrace,
          text: `${needsComma ? ',' : ''}${beforeClose.length ? '' : '\n'}  displayName: ${tsSingleQuotedLiteral(trimmed)},\n`,
        })
      }
    }
  }

  if (!edits.length) return false
  edits.sort((a, b) => b.start - a.start)
  let updated = source
  for (const e of edits) {
    updated = updated.slice(0, e.start) + e.text + updated.slice(e.end)
  }
  writeFileSync(indexPath, updated)
  return true
}
