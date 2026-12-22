import { readFileSync } from 'node:fs'
import { matchesActivationPaths } from './activation.js'
import { buildBudgetedIndex, estimateTokens, type BudgetedIndex } from './budget.js'
import { discoverSkillFiles } from './discovery.js'
import { parseSkillFile } from './frontmatter.js'
import { substituteArguments, substituteParameters } from './substitute.js'
import type { LoadedSkill, SkillFrontmatter, SkillIndexEntry } from './types.js'

export interface SkillOverride {
  description?: string
  body: string
}

export interface SkillGardenOptions {
  /** Roots to scan for nested `SKILL.md` files. */
  dirs: string[]
  /** Token budget for the always-loaded name+description index. Real
   * agent context windows are large (~100k-200k tokens); Claude Code
   * itself caps this index around 1% of the window, so ~2000 is a
   * reasonable default rather than an arbitrary round number. */
  indexBudgetTokens?: number
  /** In-memory skill overrides (used when evaluating drafted skill edits
   * before publishing, without mutating live SKILL.md files on disk). */
  overrides?: Record<string, SkillOverride>
}

interface IndexedSkill {
  filePath: string
  frontmatter: SkillFrontmatter
}

/** Phase 1: scan + parse frontmatter only, budget-capped — this is what
 * stays loaded in context at all times. Phase 2 (`load`/`invoke`) reads
 * the full body lazily, only for a skill actually being invoked. */
export class SkillGarden {
  private readonly dirs: string[]
  private readonly indexBudgetTokens: number
  private readonly overrides: Record<string, SkillOverride>
  private indexed: Map<string, IndexedSkill> = new Map()

  constructor(options: SkillGardenOptions) {
    this.dirs = options.dirs
    this.indexBudgetTokens = options.indexBudgetTokens ?? 2000
    this.overrides = options.overrides ?? {}
  }

  buildIndex(): BudgetedIndex {
    this.indexed.clear()
    const entries: SkillIndexEntry[] = []

    for (const dir of this.dirs) {
      for (const { namespacedName, filePath } of discoverSkillFiles(dir)) {
        const raw = readFileSync(filePath, 'utf8')
        const parsed = parseSkillFile(raw, namespacedName)
        const override = this.overrides[namespacedName]
        const frontmatter = override?.description !== undefined
          ? { ...parsed.frontmatter, description: override.description }
          : parsed.frontmatter
        this.indexed.set(namespacedName, { filePath, frontmatter })
        entries.push({
          name: namespacedName,
          description: String(frontmatter.description),
          filePath,
          estimatedTokens: estimateTokens(`${namespacedName}: ${frontmatter.description}`),
        })
      }
    }

    return buildBudgetedIndex(entries, { maxTokens: this.indexBudgetTokens })
  }

  /** A discovered skill's front matter, without reading its body again;
   * undefined for one buildIndex() didn't find. */
  frontmatterOf(name: string): SkillFrontmatter | undefined {
    return this.indexed.get(name)?.frontmatter
  }

  /** Full body, read only now — call after buildIndex() has discovered
   * the skill. */
  load(name: string): LoadedSkill {
    const indexed = this.indexed.get(name)
    if (!indexed) {
      throw new Error(`Unknown skill '${name}' — call buildIndex() first, or it wasn't discovered`)
    }
    const raw = readFileSync(indexed.filePath, 'utf8')
    const parsed = parseSkillFile(raw, name)
    const override = this.overrides[name]
    const frontmatter = override?.description !== undefined
      ? { ...parsed.frontmatter, description: override.description }
      : parsed.frontmatter
    return {
      name,
      description: String(frontmatter.description),
      body: override ? override.body : parsed.body,
      frontmatter,
      filePath: indexed.filePath,
    }
  }

  /** Load + substitute placeholders, ready to inject into a running
   * conversation. */
  /** A skill's body for the model, with `params` filled into its
   * `$name` placeholders (those its front matter declares under
   * `parameters` become empty when not given) and `args` into
   * `$ARGUMENTS`/`$1`… */
  invoke(name: string, args?: string, params?: Record<string, string>): string {
    const skill = this.load(name)
    const declaredSpec = skill.frontmatter.parameters
    const declared = declaredSpec && typeof declaredSpec === 'object' && !Array.isArray(declaredSpec) ? Object.keys(declaredSpec) : []
    const named = params || declared.length ? substituteParameters(skill.body, params ?? {}, { declared }) : skill.body
    return substituteArguments(named, args)
  }

  /** Filters index entries down to skills eligible given files touched
   * so far in the session. Skills with no `paths` restriction are always
   * eligible. */
  eligibleFor(entries: SkillIndexEntry[], touchedPaths: string[]): SkillIndexEntry[] {
    return entries.filter((entry) => {
      const paths = this.indexed.get(entry.name)?.frontmatter.paths
      if (!paths || paths.length === 0) return true
      return touchedPaths.some((touched) => matchesActivationPaths(paths, touched))
    })
  }
}
