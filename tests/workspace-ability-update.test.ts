import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installAbility, listInstalledAbilities } from '../bin/ability-manager.js'
import { WORKSPACE_ABILITIES_DIR_ENV, addWorkspaceAbility, listWorkspaceAbilities } from '#core/abilities/workspace-abilities.js'
import { createAbilitiesRoutes } from '#web/http/abilities-routes.js'

// An agent's copy of a workspace ability (copied from a GitHub repo): its
// Update fetches the workspace's copy again from the repo first, so it
// brings what the repo has now, not the copy the workspace already had.

let dir: string
let cwd: string
const saved = process.env[WORKSPACE_ABILITIES_DIR_ENV]

function ability(version: string, greeting: string): string {
  const at = join(mkdtempSync(join(tmpdir(), 'le-src-')), 'package')
  mkdirSync(join(at, 'tools'), { recursive: true })
  writeFileSync(join(at, 'package.json'), JSON.stringify({ name: '@acme/tool-a', version }))
  writeFileSync(join(at, 'loopengine.ability.json'), JSON.stringify({ loopengineVersion: '>=0.5.0', tools: ['tools/hello.ts'] }))
  writeFileSync(join(at, 'tools/hello.ts'), `export const hello = { name: 'hello', description: '${greeting}', input_schema: { type: 'object', properties: {} }, execute: async () => '${greeting}' }\n`)
  return at
}

beforeEach(() => {
  cwd = process.cwd()
  dir = mkdtempSync(join(tmpdir(), 'le-ws-update-'))
  process.chdir(dir)
  dir = process.cwd()
  process.env[WORKSPACE_ABILITIES_DIR_ENV] = join(dir, 'abilities')
  mkdirSync(join(dir, 'agents', 'a1'), { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'p', dependencies: { loopengine: '^0.5.75' } }))
})

afterEach(() => {
  process.chdir(cwd)
  rmSync(dir, { recursive: true, force: true })
  if (saved === undefined) delete process.env[WORKSPACE_ABILITIES_DIR_ENV]
  else process.env[WORKSPACE_ABILITIES_DIR_ENV] = saved
})

describe("updating an agent's copy of a workspace ability", () => {
  it('fetches the workspace copy again from its source, then updates the agent from it', async () => {
    const copy = addWorkspaceAbility(ability('1.0.0', 'hi'), 'github:acme/tool-a')
    await installAbility('a1', copy.spec)
    expect(listInstalledAbilities('a1')[0]).toMatchObject({ name: '@acme/tool-a', version: '1.0.0' })

    const fetched: string[] = []
    const routes = createAbilitiesRoutes({
      getEntry: (() => ({ config: { name: 'a1' } })) as never,
      secretsProtected: true,
      exitIfCodeChanged: () => {},
      readJsonBody: async () => ({}),
      readLimitedJsonBody: async () => ({}),
      fetchAddDir: async (spec: string) => {
        fetched.push(spec)
        return ability('1.0.1', 'hello')
      },
    })
    let status = 0
    let body = ''
    const res = { writeHead: (s: number) => { status = s; return res }, setHeader: () => res, end: (c?: string) => { body = String(c ?? '') } } as unknown as ServerResponse
    const path = '/agents/a1/abilities/%40acme%2Ftool-a/upgrade'
    await routes.handleAbilitiesRoute({ method: 'POST', url: path, headers: {} } as unknown as IncomingMessage, res, path)

    expect(status, body).toBe(200)
    expect(fetched).toEqual(['github:acme/tool-a'])
    expect(listWorkspaceAbilities().find((a) => a.name === '@acme/tool-a')?.version).toBe('1.0.1')
    expect(listInstalledAbilities('a1')[0].version).toBe('1.0.1')
    expect(readFileSync(join(dir, 'agents/a1/tools/hello.ts'), 'utf8')).toContain("'hello'")
  }, 60_000)
})
