// Installs skills into an agent from GitHub, where skills are shared: a
// repo of skill folders (each a SKILL.md and whatever it points to:
// references, templates, examples, scripts), in the Agent Skills format
// LoopEngine's own skills use.
//
// Two steps: find what a repo holds (findRepoSkills), then install the
// ones picked (installRepoSkills). The repo is cloned shallowly, with the
// token of the private source for its owner when there is one
// (core/ability-sources.ts), so a private repo works too. Each skill's
// whole folder is copied, but no .git, node_modules or symlinks, and up
// to a size; where it came from is kept in .loopengine-skill.json beside
// it. Nothing in it is run: a skill's scripts need a tool of their own.
import { execFile } from 'node:child_process'
import { cpSync, existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import { promisify } from 'node:util'
import { abilityFetchAuth } from '../core/ability-sources.js'
import { agentDir } from '../core/agent-env.js'
import { parseSkillFile } from '../core/skillgarden/index.js'

export class SkillImportError extends Error {}

export interface SkillSource {
  owner: string
  repo: string
  ref?: string
  /** A folder inside the repo to look in. */
  path?: string
}

export interface FoundSkill {
  /** The folder name it's installed under: its name, made safe. */
  id: string
  name: string
  description: string
  /** Its folder in the repo. */
  path: string
  files: number
  bytes: number
  /** It has scripts, which won't run here. */
  scripts: boolean
}

const MAX_SKILL_BYTES = 25 * 1024 * 1024
const SKIP = new Set(['.git', 'node_modules', '.DS_Store'])
const SKILL_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** owner/repo, owner/repo/folder, github:owner/repo, or a github.com
 * link (…/tree/<branch>/<folder> for one folder). */
export function parseSkillSource(input: string): SkillSource {
  const raw = input.trim().replace(/\/+$/, '').replace(/\.git$/, '')
  const link = raw.match(/^https?:\/\/(?:www\.)?github\.com\/([^/]+)\/([^/]+)(?:\/(?:tree|blob)\/([^/]+)(?:\/(.+))?)?$/i)
  const short = raw.replace(/^github:/i, '').match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:\/(.+))?$/)
  const [owner, repo, ref, path] = link ? [link[1], link[2], link[3], link[4]] : short ? [short[1], short[2], undefined, short[3]] : []
  if (!owner || !repo || !/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new SkillImportError('Give a GitHub repo: owner/repo, or a github.com link to the repo or a folder in it')
  }
  const folder = path?.replace(/\/SKILL\.md$/i, '')
  if (folder && folder.split('/').some((p) => p === '..' || p === '')) throw new SkillImportError('That folder path is not valid')
  if (ref && !/^[A-Za-z0-9_./-]+$/.test(ref)) throw new SkillImportError('That branch name is not valid')
  return { owner, repo, ...(ref ? { ref } : {}), ...(folder ? { path: folder } : {}) }
}

export function describeSkillSource(s: SkillSource): string {
  return `github:${s.owner}/${s.repo}${s.path ? `/${s.path}` : ''}${s.ref ? `#${s.ref}` : ''}`
}

/** A shallow clone in a temporary folder; the caller removes it. */
async function cloneRepo(s: SkillSource): Promise<{ dir: string; commit?: string }> {
  const dir = mkdtempSync(join(tmpdir(), 'le-skills-'))
  const auth = abilityFetchAuth()
  try {
    await promisify(execFile)('git', ['clone', '--depth', '1', ...(s.ref ? ['--branch', s.ref] : []), `https://github.com/${s.owner}/${s.repo}.git`, join(dir, 'repo')], {
      env: { ...auth.env, GIT_TERMINAL_PROMPT: '0' },
      timeout: 120_000,
    })
  } catch (err) {
    rmSync(dir, { recursive: true, force: true })
    const why = err instanceof Error && /not found|could not read|Authentication|403|404/i.test(err.message)
      ? "it wasn't found, or it's private and no source in Settings → Private sources can read it"
      : err instanceof Error ? err.message.split('\n').find((l) => l.startsWith('fatal:')) ?? 'git failed' : String(err)
    throw new SkillImportError(`Couldn't get github.com/${s.owner}/${s.repo}: ${why}`)
  } finally {
    auth.cleanup()
  }
  let commit: string | undefined
  try {
    commit = (await promisify(execFile)('git', ['-C', join(dir, 'repo'), 'rev-parse', 'HEAD'])).stdout.trim()
  } catch {}
  return { dir, ...(commit ? { commit } : {}) }
}

function walkFiles(root: string, visit: (path: string, size: number) => void): void {
  for (const name of readdirSync(root)) {
    if (SKIP.has(name)) continue
    const path = join(root, name)
    const st = lstatSync(path)
    if (st.isSymbolicLink()) continue
    if (st.isDirectory()) walkFiles(path, visit)
    else if (st.isFile()) visit(path, st.size)
  }
}

function skillId(name: string, folder: string): string {
  const from = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64)
  return from(name) || from(folder) || 'skill'
}

function findIn(repoDir: string, s: SkillSource): FoundSkill[] {
  const base = s.path ? join(repoDir, s.path) : repoDir
  if (!existsSync(base) || !statSync(base).isDirectory()) throw new SkillImportError(`There's no folder ${s.path} in ${s.owner}/${s.repo}`)
  const found: FoundSkill[] = []
  const look = (dir: string, depth: number): void => {
    if (depth > 6) return
    const skillFile = join(dir, 'SKILL.md')
    if (existsSync(skillFile)) {
      let name = dir === repoDir ? s.repo : dir.split(sep).pop()!
      let description = ''
      try {
        const { frontmatter } = parseSkillFile(readFileSync(skillFile, 'utf8'), name)
        if (typeof frontmatter.name === 'string' && frontmatter.name.trim()) name = frontmatter.name.trim()
        description = String(frontmatter.description ?? '')
      } catch {
        return // Not a readable skill: skipped.
      }
      let files = 0
      let bytes = 0
      let scripts = false
      walkFiles(dir, (path, size) => {
        files++
        bytes += size
        if (/\.(py|sh|js|mjs|ts|rb|go)$/i.test(path)) scripts = true
      })
      found.push({ id: skillId(name, dir.split(sep).pop()!), name, description, path: relative(repoDir, dir).split(sep).join('/') || '.', files, bytes, scripts })
      return // A skill's own subfolders are its files, not more skills.
    }
    for (const entry of readdirSync(dir)) {
      if (SKIP.has(entry) || entry.startsWith('.') && entry !== '.claude') continue
      const sub = join(dir, entry)
      const st = lstatSync(sub)
      if (st.isDirectory() && !st.isSymbolicLink()) look(sub, depth + 1)
    }
  }
  look(base, 0)
  return found.sort((a, b) => a.path.localeCompare(b.path))
}

/** The skills a GitHub repo (or a folder in it) holds, for picking. */
export async function findRepoSkills(input: string): Promise<{ source: string; skills: FoundSkill[] }> {
  const source = parseSkillSource(input)
  const { dir } = await cloneRepo(source)
  try {
    const skills = findIn(join(dir, 'repo'), source)
    if (!skills.length) throw new SkillImportError(`No skills (folders with a SKILL.md) in ${describeSkillSource(source)}`)
    return { source: describeSkillSource(source), skills }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Installs the picked skills (by id) into the agent's skills folder.
 * One already there is refused unless `replace`. */
export async function installRepoSkills(agentName: string, input: string, ids: string[], options: { replace?: boolean } = {}): Promise<{ installed: FoundSkill[] }> {
  if (!ids.length) throw new SkillImportError('Pick at least one skill')
  const source = parseSkillSource(input)
  const { dir, commit } = await cloneRepo(source)
  try {
    const repoDir = join(dir, 'repo')
    const all = findIn(repoDir, source)
    const picked = ids.map((id) => {
      const skill = all.find((s) => s.id === id)
      if (!skill) throw new SkillImportError(`No skill "${id}" in ${describeSkillSource(source)}`)
      return skill
    })
    const skillsDir = join(agentDir(agentName), 'skills')
    for (const skill of picked) {
      if (!SKILL_ID.test(skill.id)) throw new SkillImportError(`"${skill.name}" can't be used as a folder name`)
      if (skill.bytes > MAX_SKILL_BYTES) throw new SkillImportError(`"${skill.name}" is ${Math.round(skill.bytes / 1048576)} MB; a skill can be at most ${MAX_SKILL_BYTES / 1048576} MB`)
      if (existsSync(join(skillsDir, skill.id)) && !options.replace) throw new SkillImportError(`This agent already has a skill "${skill.id}"; replace it, or remove it first`)
    }
    for (const skill of picked) {
      const to = join(skillsDir, skill.id)
      const staging = `${to}.installing`
      rmSync(staging, { recursive: true, force: true })
      cpSync(join(repoDir, skill.path), staging, {
        recursive: true,
        filter: (src) => {
          const st = lstatSync(src)
          return !st.isSymbolicLink() && !SKIP.has(src.split(sep).pop()!)
        },
      })
      writeFileSync(join(staging, '.loopengine-skill.json'), JSON.stringify({ source: describeSkillSource(source), path: skill.path, ...(commit ? { commit } : {}), installedAt: new Date().toISOString() }, null, 2) + '\n')
      rmSync(to, { recursive: true, force: true })
      cpSync(staging, to, { recursive: true })
      rmSync(staging, { recursive: true, force: true })
    }
    return { installed: picked }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Where an installed skill came from, if it was imported. */
export function importedFrom(skillFile: string): { source: string; commit?: string; installedAt?: string } | undefined {
  try {
    return JSON.parse(readFileSync(join(dirname(skillFile), '.loopengine-skill.json'), 'utf8'))
  } catch {
    return undefined
  }
}
