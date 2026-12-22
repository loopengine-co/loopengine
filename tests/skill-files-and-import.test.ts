import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { withoutSkills } from '#core/abilities/ability-skills.js'
import { createReadSkillFileTool, skillExtraFiles, summarizeSkillFiles } from '#core/system-tools/read_skill_file.js'
import { parseSkillSource } from '#web/skill-import.js'

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'le-skillfiles-')) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function skill(): string {
  const root = join(dir, 'skills', 'logo-design')
  mkdirSync(join(root, 'references'), { recursive: true })
  mkdirSync(join(root, 'scripts'), { recursive: true })
  mkdirSync(join(root, 'node_modules', 'x'), { recursive: true })
  writeFileSync(join(root, 'SKILL.md'), '---\nname: logo-design\ndescription: Logos\n---\nRead references/color.md.')
  writeFileSync(join(root, 'references', 'color.md'), '# Colour\nUse one or two colours.')
  writeFileSync(join(root, 'scripts', 'audit.py'), 'print(1)')
  writeFileSync(join(root, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0]))
  writeFileSync(join(root, 'node_modules', 'x', 'i.js'), '')
  writeFileSync(join(dir, 'secret.txt'), 'nope')
  symlinkSync(join(dir, 'secret.txt'), join(root, 'references', 'leak.md'))
  return join(root, 'SKILL.md')
}

describe("reading a skill's files", () => {
  it('lists the folder and reads a text file, inside the skill only', async () => {
    const file = skill()
    expect(skillExtraFiles(file)).toEqual(['logo.png', 'references/color.md', 'references/leak.md', 'scripts/audit.py'])
    const tool = createReadSkillFileTool((name) => (name === 'logo-design' ? file : undefined))
    expect(await tool.execute({ skill: 'logo-design' }, {} as never)).toMatchObject({ files: expect.arrayContaining(['references/color.md']) })
    expect(await tool.execute({ skill: 'logo-design', path: 'references/color.md' }, {} as never)).toContain('one or two colours')
    expect(await tool.execute({ skill: 'logo-design', path: 'references' }, {} as never)).toMatchObject({ files: ['references/color.md', 'references/leak.md'] })
    await expect(tool.execute({ skill: 'logo-design', path: '../../secret.txt' }, {} as never)).rejects.toThrow(/outside|isn't in/)
    await expect(tool.execute({ skill: 'logo-design', path: 'references/leak.md' }, {} as never)).rejects.toThrow(/outside/)
    await expect(tool.execute({ skill: 'logo-design', path: 'logo.png' }, {} as never)).rejects.toThrow(/text file/)
    await expect(tool.execute({ skill: 'other' }, {} as never)).rejects.toThrow(/No skill/)
    expect(tool.safe).toBe(true)
  })

  it('shows a big folder as one line, and lists it when asked', () => {
    const files = ['SKILL-notes.md', 'references/a.md', 'references/b.md', ...Array.from({ length: 30 }, (_, i) => `assets/logos/${i}.svg`)]
    expect(summarizeSkillFiles(files)).toEqual(['SKILL-notes.md', 'assets/ (30 files)', 'references/a.md', 'references/b.md'])
    expect(summarizeSkillFiles(files, 'assets')).toEqual(['assets/logos/ (30 files)'])
    expect(summarizeSkillFiles(files, 'references')).toEqual(['references/a.md', 'references/b.md'])
  })
})

describe("a task run's skills on tool results", () => {
  it('keeps guides and drops tasks', () => {
    const toolSkills = { attach: new Map([['search_products', ['ads-guide', 'campaign-brief']], ['read_ad_source', ['ad-images']]]), point: new Map([['save_ad_draft', ['ad-copy']]]) }
    const kept = withoutSkills(toolSkills, (s) => s !== 'ads-guide')
    expect([...kept.attach]).toEqual([['search_products', ['ads-guide']]])
    expect([...kept.point]).toEqual([])
  })
})

describe('where a skill comes from on GitHub', () => {
  it('reads owner/repo, a folder in it, and github.com links', () => {
    expect(parseSkillSource('anthropics/skills')).toEqual({ owner: 'anthropics', repo: 'skills' })
    expect(parseSkillSource('github:anthropics/skills/skills/pdf')).toEqual({ owner: 'anthropics', repo: 'skills', path: 'skills/pdf' })
    expect(parseSkillSource('https://github.com/kaankiziltug/logo-design-skill')).toEqual({ owner: 'kaankiziltug', repo: 'logo-design-skill' })
    expect(parseSkillSource('https://github.com/anthropics/skills/tree/main/skills/pdf/SKILL.md')).toEqual({ owner: 'anthropics', repo: 'skills', ref: 'main', path: 'skills/pdf' })
    expect(parseSkillSource('https://github.com/a/b.git/')).toEqual({ owner: 'a', repo: 'b' })
  })

  it('refuses what is not a repo, or reaches out of it', () => {
    expect(() => parseSkillSource('just words')).toThrow(/GitHub repo/)
    expect(() => parseSkillSource('a/b/../../etc')).toThrow(/not valid/)
    expect(() => parseSkillSource('https://example.com/a/b')).toThrow(/GitHub repo/)
  })
})

describe("a pack's sandbox", () => {
  it('marks an agent by its own setting, and a hiring card by the default', async () => {
    const { inSandbox, sandboxAtHire } = await import('#core/abilities/ability-details.js')
    const cs = { sandbox: true, sandboxSetting: { key: 'connection', value: 'practice' }, configFields: [{ key: 'connection', default: 'everymarket' }] }
    expect(inSandbox(cs, { connection: 'practice' })).toBe(true)
    expect(inSandbox(cs, { connection: 'everymarket' })).toBe(false)
    expect(inSandbox(cs, {})).toBe(false)
    expect(sandboxAtHire(cs)).toBe('can')
    expect(sandboxAtHire({ ...cs, configFields: [{ key: 'connection', default: 'practice' }] })).toBe('starts')
    // An older pack that only says sandbox: always, and starts in it.
    expect(inSandbox({ sandbox: true }, { anything: 'x' })).toBe(true)
    expect(sandboxAtHire({ sandbox: true })).toBe('starts')
    expect(sandboxAtHire({})).toBeUndefined()
  })
})

describe("a pack's sandbox in its manifest", () => {
  it('reads sandbox: true, or the setting that switches it on', async () => {
    const { readAbilityDetails } = await import('#core/abilities/ability-details.js')
    const shopify = readAbilityDetails('packages/agent-shopify-support').pack!
    expect(shopify).toMatchObject({ sandbox: true, sandboxSetting: { key: 'store', value: 'sandbox' } })
  })
})
