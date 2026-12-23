import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { appManifestPath, appRecordsPath, hasAppManifest, writeAppManifest, writeAppRecords } from '../core/mcp/app-files.js'
import { listAgentMcpApps, removeAgentMcpApp } from '../core/mcp/mcp-agent-apps.js'
import { checkMcp } from '../core/context/mcp-bridge.js'

const AGENT_NAME = 'app-files-fixture-agent'
const AGENT_DIR = join(process.cwd(), 'agents', AGENT_NAME)
let dir = ''

afterEach(() => {
  rmSync(AGENT_DIR, { recursive: true, force: true })
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
})

const record = { version: '1.0.0', tools: [], skills: [], actauthRules: [], env: [], contentHashes: {}, mcp: { server: { url: 'https://x.example/mcp' }, tools: [{ name: 'x_get', remote: 'get' }] } }

describe('an app file made before the rename', () => {
  it('is read under its old name when the new one is missing, and moved by a write', () => {
    dir = mkdtempSync(join(tmpdir(), 'loopengine-app-files-'))
    writeFileSync(join(dir, '.loopengine-abilities.json'), '{}')
    expect(appRecordsPath(dir)).toBe(join(dir, '.loopengine-abilities.json'))
    writeAppRecords(dir, { a: 1 })
    expect(existsSync(join(dir, '.loopengine-abilities.json'))).toBe(false)
    expect(appRecordsPath(dir)).toBe(join(dir, '.loopengine-apps.json'))

    writeFileSync(join(dir, 'loopengine.ability.json'), '{}')
    expect(hasAppManifest(dir)).toBe(true)
    expect(appManifestPath(dir)).toBe(join(dir, 'loopengine.ability.json'))
    writeAppManifest(dir, { mcp: {} })
    expect(existsSync(join(dir, 'loopengine.ability.json'))).toBe(false)
    expect(appManifestPath(dir)).toBe(join(dir, 'loopengine.app.json'))
  })

  it("keeps an agent's apps, and the next change saves them under the new name", () => {
    mkdirSync(AGENT_DIR, { recursive: true })
    writeFileSync(join(AGENT_DIR, '.loopengine-abilities.json'), JSON.stringify({ 'mcp-x': record, 'mcp-y': record }))
    expect(listAgentMcpApps(AGENT_NAME).map((a) => a.name)).toEqual(['mcp-x', 'mcp-y'])
    removeAgentMcpApp(AGENT_NAME, 'mcp-y')
    expect(existsSync(join(AGENT_DIR, '.loopengine-abilities.json'))).toBe(false)
    expect(Object.keys(JSON.parse(readFileSync(join(AGENT_DIR, '.loopengine-apps.json'), 'utf8')))).toEqual(['mcp-x'])
  })

  it("reads a Context source's app under its old field name", () => {
    expect(checkMcp({ ability: 'mcp-x', tool: 'x_get' })).toEqual({ appName: 'mcp-x', tool: 'x_get' })
  })
})
