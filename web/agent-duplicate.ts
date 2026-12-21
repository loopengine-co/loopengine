// Duplicates an existing agent into a new focused agent with its own name and
// system prompt while reusing all connected apps/abilities, custom tools,
// reference skills, hooks, and actauth.yml guardrails (never copying secrets
// or past run history).
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import type TS from 'typescript'
import { AgentExistsError, AgentNameError } from '../bin/cli.js'
import { DEFAULT_SPACE_ID, getAgentSpace, normalizeSpaceId, setAgentSpace } from '../core/spaces.js'
import { writeSkillFile } from '../core/workflows.js'
import { DEFAULT_JOB_PARAMETERS, PRIMARY_JOB_ID } from './agent-self-improve.js'

const AGENT_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const SKIP_ENTRIES = new Set(['.env', 'sessions', 'runs', 'evals', 'drafts', 'files', 'node_modules', '.DS_Store'])

export class AgentDuplicateError extends Error {}

let ts: typeof TS
function loadTs(): typeof TS {
  return (ts ??= createRequire(import.meta.url)('typescript') as typeof TS)
}

function tsStringLiteral(value: string): string {
  return "'" + value.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, '\\n') + "'"
}

function propertyName(t: typeof TS, prop: TS.ObjectLiteralElementLike): string | undefined {
  if (!t.isPropertyAssignment(prop)) return undefined
  if (t.isIdentifier(prop.name) || t.isStringLiteral(prop.name)) return prop.name.text
  return undefined
}

function findConfigObject(t: typeof TS, sf: TS.SourceFile): TS.ObjectLiteralExpression | undefined {
  for (const stmt of sf.statements) {
    if (!t.isVariableStatement(stmt)) continue
    const exported = stmt.modifiers?.some((m) => m.kind === t.SyntaxKind.ExportKeyword)
    if (!exported) continue
    for (const decl of stmt.declarationList.declarations) {
      if (t.isIdentifier(decl.name) && decl.name.text === 'config' && decl.initializer) {
        let init: TS.Expression = decl.initializer
        while (t.isAsExpression(init) || t.isSatisfiesExpression(init) || t.isParenthesizedExpression(init)) {
          init = init.expression
        }
        if (t.isObjectLiteralExpression(init)) return init
      }
    }
  }
  return undefined
}

function rewriteClonedIndex(
  indexPath: string,
  opts: { name: string; displayName?: string; systemPrompt?: string },
): { systemPrompt: string } {
  const t = loadTs()
  const source = readFileSync(indexPath, 'utf8')
  const sf = t.createSourceFile(indexPath, source, t.ScriptTarget.Latest, true)
  const obj = findConfigObject(t, sf)
  if (!obj) {
    throw new AgentDuplicateError('Could not locate exported `config` object in source agent index.ts.')
  }

  const edits: { start: number; end: number; text: string }[] = []
  let foundName = false
  let foundDisplay = false
  let foundPrompt = false
  let existingPrompt = ''

  for (const prop of obj.properties) {
    const key = propertyName(t, prop)
    if (!key || !t.isPropertyAssignment(prop)) continue
    if (key === 'name') {
      foundName = true
      edits.push({ start: prop.initializer.getStart(sf), end: prop.initializer.getEnd(), text: tsStringLiteral(opts.name) })
    } else if (key === 'displayName' && opts.displayName !== undefined) {
      foundDisplay = true
      edits.push({ start: prop.initializer.getStart(sf), end: prop.initializer.getEnd(), text: tsStringLiteral(opts.displayName) })
    } else if (key === 'systemPrompt') {
      foundPrompt = true
      if (t.isStringLiteral(prop.initializer) || t.isNoSubstitutionTemplateLiteral(prop.initializer)) {
        existingPrompt = prop.initializer.text
      }
      if (opts.systemPrompt !== undefined) {
        edits.push({ start: prop.initializer.getStart(sf), end: prop.initializer.getEnd(), text: tsStringLiteral(opts.systemPrompt) })
      }
    }
  }

  if (!foundName) {
    throw new AgentDuplicateError('Source agent config does not declare a static `name` property.')
  }

  // Insert displayName or systemPrompt right after `name` property when absent in source
  const insertions: string[] = []
  if (opts.displayName && !foundDisplay) {
    insertions.push(`  displayName: ${tsStringLiteral(opts.displayName)},`)
  }
  if (opts.systemPrompt !== undefined && !foundPrompt) {
    insertions.push(`  systemPrompt: ${tsStringLiteral(opts.systemPrompt)},`)
  }
  if (insertions.length) {
    const nameProp = obj.properties.find((p) => propertyName(t, p) === 'name')
    if (nameProp) {
      let insertAt = nameProp.getEnd()
      if (source[insertAt] === ',') insertAt++
      edits.push({ start: insertAt, end: insertAt, text: `\n${insertions.join('\n')}` })
    }
  }

  edits.sort((a, b) => b.start - a.start)
  let next = source
  for (const e of edits) {
    next = next.slice(0, e.start) + e.text + next.slice(e.end)
  }
  writeFileSync(indexPath, next)

  const finalPrompt = (opts.systemPrompt !== undefined ? opts.systemPrompt : existingPrompt).trim()
  return { systemPrompt: finalPrompt }
}

function copyAgentFiles(srcDir: string, dstDir: string): void {
  mkdirSync(dstDir, { recursive: true })
  for (const entry of readdirSync(srcDir)) {
    if (SKIP_ENTRIES.has(entry) || entry.startsWith('.env.')) continue
    const srcPath = join(srcDir, entry)
    const dstPath = join(dstDir, entry)
    const st = statSync(srcPath)
    if (entry === 'skills' && st.isDirectory()) {
      mkdirSync(dstPath, { recursive: true })
      for (const skill of readdirSync(srcPath)) {
        if (skill === PRIMARY_JOB_ID || skill === '.DS_Store') continue
        cpSync(join(srcPath, skill), join(dstPath, skill), { recursive: true })
      }
      continue
    }
    cpSync(srcPath, dstPath, { recursive: true })
  }
}

export interface DuplicateAgentOptions {
  name: string
  displayName?: string
  systemPrompt?: string
  space?: string
}

export interface DuplicateAgentResult {
  name: string
  displayName: string
  space: string
  path: string
  systemPrompt: string
}

export function duplicateAgent(
  projectDir: string,
  sourceName: string,
  opts: DuplicateAgentOptions,
): DuplicateAgentResult {
  const newName = String(opts.name ?? '').trim().toLowerCase()
  if (!newName || newName.length > 40 || !AGENT_NAME_RE.test(newName)) {
    throw new AgentNameError(`Agent name must be lowercase, alphanumeric, hyphen-separated (e.g. "refund-drafter") — got "${opts.name}"`)
  }
  const srcDir = join(projectDir, 'agents', sourceName)
  const srcIndex = join(srcDir, 'index.ts')
  if (!existsSync(srcIndex)) {
    throw new AgentDuplicateError(`Source agent "${sourceName}" was not found at ${srcIndex}.`)
  }
  const dstDir = join(projectDir, 'agents', newName)
  const dstIndex = join(dstDir, 'index.ts')
  if (existsSync(dstDir) || existsSync(dstIndex)) {
    throw new AgentExistsError(`agents/${newName}/index.ts already exists — pick a different name.`)
  }

  const displayName = opts.displayName?.trim() || undefined
  const systemPrompt = opts.systemPrompt !== undefined ? opts.systemPrompt.trim() : undefined

  try {
    copyAgentFiles(srcDir, dstDir)
    const { systemPrompt: finalPrompt } = rewriteClonedIndex(dstIndex, {
      name: newName,
      displayName,
      ...(systemPrompt !== undefined ? { systemPrompt } : {}),
    })

    const title = displayName || newName
    const jobInstructions =
      finalPrompt ||
      `You are ${title}. Complete the requested job carefully and ask a human before making external changes.`

    writeSkillFile(
      join(dstDir, 'skills', PRIMARY_JOB_ID, 'SKILL.md'),
      {
        name: PRIMARY_JOB_ID,
        description: `Primary job for ${title}`,
        workflow: true,
        title,
        parameters: DEFAULT_JOB_PARAMETERS,
      },
      jobInstructions,
    )

    const targetSpace = normalizeSpaceId(opts.space ?? getAgentSpace(sourceName))
    if (targetSpace !== DEFAULT_SPACE_ID) {
      setAgentSpace(newName, targetSpace)
    }

    return {
      name: newName,
      displayName: title,
      space: targetSpace,
      path: dstIndex,
      systemPrompt: jobInstructions,
    }
  } catch (err) {
    // Roll back partial directory on failure so no broken half-copied agent stays on disk
    try {
      rmSync(dstDir, { recursive: true, force: true })
    } catch {}
    throw err
  }
}
