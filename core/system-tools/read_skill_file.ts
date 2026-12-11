// A skill is a folder: its SKILL.md, and often more (references/, examples,
// templates, scripts) that its instructions point to as they're needed.
// This reads those, for the agent's own skills only, and only inside the
// skill's own folder: a text file, or the folder's list of files. It runs
// nothing: a skill's scripts aren't run here (they need a tool of their
// own, with its permission).
//
// Given to a run only when one of its skills has files besides SKILL.md
// (core/run-agent.ts).
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import type { ToolDefinition } from '../agent-config.js'

const MAX_CHARS = 60_000
const MAX_LISTED = 5000
/** A folder with more files than this is listed as one line. */
const FOLDER_IN_FULL = 25
const SKIP = new Set(['.git', 'node_modules', '.DS_Store'])
const TEXT = /\.(md|mdx|txt|json|ya?ml|toml|csv|tsv|xml|html?|css|svg|js|mjs|cjs|ts|py|sh|rb|go|java|sql|ini|cfg|env\.example)$/i

/** A skill's folder from its SKILL.md path. */
export function skillFolderOf(skillFile: string): string {
  return dirname(skillFile)
}

/** The files in a skill's folder besides SKILL.md, relative to it, sorted;
 * at most `max`. */
export function skillExtraFiles(skillFile: string, max = MAX_LISTED): string[] {
  const root = skillFolderOf(skillFile)
  const out: string[] = []
  const walk = (dir: string): void => {
    let names: string[]
    try {
      names = readdirSync(dir).sort()
    } catch {
      return
    }
    for (const name of names) {
      if (out.length >= max || SKIP.has(name)) continue
      const path = join(dir, name)
      let isDir = false
      try {
        isDir = statSync(path).isDirectory()
      } catch {
        continue
      }
      if (isDir) walk(path)
      else if (path !== skillFile) out.push(relative(root, path).split(sep).join('/'))
    }
  }
  walk(root)
  return out
}

/** The files as the agent sees them: each file of a small folder, and a
 * big one (a library of examples) as "assets/ (1,402 files)". */
export function summarizeSkillFiles(files: string[], under = ''): string[] {
  const prefix = under ? under.replace(/\/+$/, '') + '/' : ''
  const inside = files.filter((f) => f.startsWith(prefix)).map((f) => f.slice(prefix.length))
  const groups = new Map<string, string[]>()
  for (const f of inside) {
    const top = f.includes('/') ? f.slice(0, f.indexOf('/')) : ''
    groups.set(top, [...(groups.get(top) ?? []), f])
  }
  const out: string[] = []
  for (const [top, list] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    if (!top || list.length <= FOLDER_IN_FULL) out.push(...list.map((f) => prefix + f))
    else out.push(`${prefix}${top}/ (${list.length} files)`)
  }
  return out
}

export function createReadSkillFileTool(skillFileOf: (skill: string) => string | undefined): ToolDefinition {
  return {
    name: 'system_read_skill_file',
    description:
      "Reads a file in one of your skills' folders, when its instructions point to one (references/colour.md, a template, an example). Give the skill's name and the file's path inside its folder; leave the path out to list the folder (a big folder shows as one line: give its path to list it). Text files only; a skill's scripts can't be run here.",
    input_schema: {
      type: 'object',
      properties: {
        skill: { type: 'string', description: "The skill's name, as listed" },
        path: { type: 'string', description: 'The file inside the skill folder, e.g. references/color.md (leave out to list the folder)' },
      },
      required: ['skill'],
    },
    execute: async (input) => {
      const skill = String(input.skill ?? '').trim()
      const skillFile = skillFileOf(skill)
      if (!skillFile) throw new Error(`No skill named "${skill}"`)
      const root = realpathSync(skillFolderOf(skillFile))
      const asked = String(input.path ?? '').trim().replace(/^\.?\/+/, '')
      if (!asked || asked === '.') return { skill, files: summarizeSkillFiles(skillExtraFiles(skillFile)) }
      const target = resolve(root, asked)
      let real: string
      try {
        real = realpathSync(target)
      } catch {
        throw new Error(`"${asked}" isn't in the ${skill} skill's folder`)
      }
      if (real !== root && !real.startsWith(root + sep)) throw new Error(`"${asked}" is outside the ${skill} skill's folder`)
      if (statSync(real).isDirectory()) {
        return { skill, folder: asked, files: summarizeSkillFiles(skillExtraFiles(skillFile), asked) }
      }
      if (!TEXT.test(real)) throw new Error(`"${asked}" isn't a text file; only text files can be read`)
      const text = readFileSync(real, 'utf8')
      if (text.includes('\u0000')) throw new Error(`"${asked}" isn't a text file`)
      return text.length > MAX_CHARS
        ? `${text.slice(0, MAX_CHARS)}\n\n[cut at ${MAX_CHARS} characters of ${text.length}]`
        : text
    },
    safe: true,
  }
}
