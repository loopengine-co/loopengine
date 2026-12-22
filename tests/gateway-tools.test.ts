import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parse as parseYaml } from 'yaml'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ARCADE_API_KEY_ENV,
  NANGO_SECRET_KEY_ENV,
  SCALEKIT_CLIENT_ID_ENV,
  SCALEKIT_CLIENT_SECRET_ENV,
  SCALEKIT_ENV_URL_ENV,
  addGatewayTool,
  clearScalekitTokenCache,
  describeGatewayTools,
  gatewayToolName,
  inferAgentNameFromToolUrl,
  isReadOnlyToolName,
  listComposioConnections,
  listComposioTools,
  loadGatewayToolsFromDir,
  readGatewayTools,
  removeGatewayTool,
  removeGatewayToolSlug,
  GatewayToolExistsError,
  GatewayToolNotFoundError,
  type ComposioGatewayToolEntry,
} from '../core/gateways/index.js'

const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-composio-cli.mjs')

// gateway-tools.ts resolves agents/<name>/... against its own file
// location, same as run-agent.ts's agentsRootDir — so these fixtures live
// under a real, dedicated agent name inside the repo's actual agents/
// dir, cleaned up after each test, same approach tests/subagent-tools.test.ts
// already uses for the same reason.
const AGENT_NAME = 'gateway-tools-fixture-agent'
const AGENT_DIR = join(process.cwd(), 'agents', AGENT_NAME)

afterEach(() => {
  rmSync(AGENT_DIR, { recursive: true, force: true })
})

function entry(overrides: Partial<ComposioGatewayToolEntry> = {}): ComposioGatewayToolEntry {
  return { provider: 'composio', name: 'gh', slugs: ['GITHUB_LIST_REPOS'], cliCommand: FAKE_CLI, ...overrides }
}

describe('readGatewayTools / addGatewayTool / removeGatewayTool', () => {
  it('returns [] when gateway-tools.yml does not exist', () => {
    expect(readGatewayTools(AGENT_NAME)).toEqual([])
  })

  it('addGatewayTool writes an entry that readGatewayTools then returns', () => {
    addGatewayTool(AGENT_NAME, entry())
    expect(readGatewayTools(AGENT_NAME)).toEqual([entry()])
  })

  it('merges slugs into an existing same-name source instead of rejecting', () => {
    addGatewayTool(AGENT_NAME, entry({ name: 'gh', slugs: ['A'] }))
    addGatewayTool(AGENT_NAME, entry({ name: 'gh', slugs: ['B'] }))

    expect(readGatewayTools(AGENT_NAME)).toEqual([entry({ name: 'gh', slugs: ['A', 'B'] })])
  })

  it('re-adding an already-present slug does not duplicate it', () => {
    addGatewayTool(AGENT_NAME, entry({ name: 'gh', slugs: ['A', 'B'] }))
    addGatewayTool(AGENT_NAME, entry({ name: 'gh', slugs: ['B', 'C'] }))

    expect(readGatewayTools(AGENT_NAME)).toEqual([entry({ name: 'gh', slugs: ['A', 'B', 'C'] })])
  })

  it('still rejects reusing a name already registered under a different provider', () => {
    addGatewayTool(AGENT_NAME, entry({ name: 'gh' }))
    const conflicting = { ...entry({ name: 'gh' }), provider: 'nango' } as unknown as ComposioGatewayToolEntry

    expect(() => addGatewayTool(AGENT_NAME, conflicting)).toThrow(GatewayToolExistsError)
  })

  it('seeds actauth rules only for the newly submitted slugs, not the whole merged list', () => {
    addGatewayTool(AGENT_NAME, entry({ name: 'gh', slugs: ['A'] }), 'allow')
    addGatewayTool(AGENT_NAME, entry({ name: 'gh', slugs: ['B'] }), 'ask')

    const raw = parseYaml(readFileSync(join(AGENT_DIR, 'actauth.yml'), 'utf8'))
    const rules = raw.rules.map((r: { tool: string; decision: string }) => [r.tool, r.decision])
    expect(rules).toEqual([
      ['composio_A', 'allow'],
      ['composio_B', 'ask'],
    ])
  })

  it('removeGatewayTool removes exactly the named entry', () => {
    addGatewayTool(AGENT_NAME, entry({ name: 'gh' }))
    addGatewayTool(AGENT_NAME, entry({ name: 'slack' }))

    removeGatewayTool(AGENT_NAME, 'gh')

    expect(readGatewayTools(AGENT_NAME).map((s) => s.name)).toEqual(['slack'])
  })

  it('throws removing a source that was never registered', () => {
    expect(() => removeGatewayTool(AGENT_NAME, 'nope')).toThrow(GatewayToolNotFoundError)
  })

  it('removeGatewayToolSlug drops just that slug, keeping the rest of the source', () => {
    addGatewayTool(AGENT_NAME, entry({ name: 'gh', slugs: ['A', 'B', 'C'] }))

    removeGatewayToolSlug(AGENT_NAME, 'gh', 'B')

    expect(readGatewayTools(AGENT_NAME)).toEqual([entry({ name: 'gh', slugs: ['A', 'C'] })])
  })

  it('removeGatewayToolSlug deletes the whole source once its last slug is gone', () => {
    addGatewayTool(AGENT_NAME, entry({ name: 'gh', slugs: ['A'] }))

    removeGatewayToolSlug(AGENT_NAME, 'gh', 'A')

    expect(readGatewayTools(AGENT_NAME)).toEqual([])
  })

  it('removeGatewayToolSlug throws for an unknown source or an unregistered slug', () => {
    addGatewayTool(AGENT_NAME, entry({ name: 'gh', slugs: ['A'] }))

    expect(() => removeGatewayToolSlug(AGENT_NAME, 'nope', 'A')).toThrow(GatewayToolNotFoundError)
    expect(() => removeGatewayToolSlug(AGENT_NAME, 'gh', 'NOT_REGISTERED')).toThrow(GatewayToolNotFoundError)
  })

  it('removeGatewayToolSlug also removes the auto-seeded rule for just that slug', () => {
    addGatewayTool(AGENT_NAME, entry({ name: 'gh', slugs: ['A', 'B'] }), 'allow')

    removeGatewayToolSlug(AGENT_NAME, 'gh', 'A')

    const raw = parseYaml(readFileSync(join(AGENT_DIR, 'actauth.yml'), 'utf8'))
    expect(raw.rules.map((r: { tool: string }) => r.tool)).toEqual(['composio_B'])
  })

  it('removeGatewayTool removes every auto-seeded rule for that source', () => {
    addGatewayTool(AGENT_NAME, entry({ name: 'gh', slugs: ['A', 'B'] }), 'allow')
    addGatewayTool(AGENT_NAME, entry({ name: 'slack', slugs: ['C'] }), 'allow')

    removeGatewayTool(AGENT_NAME, 'gh')

    const raw = parseYaml(readFileSync(join(AGENT_DIR, 'actauth.yml'), 'utf8'))
    expect(raw.rules.map((r: { tool: string }) => r.tool)).toEqual(['composio_C'])
  })

  it('never removes a hand-authored rule for the same tool, only the auto-seeded one', () => {
    mkdirSync(AGENT_DIR, { recursive: true })
    writeFileSync(
      join(AGENT_DIR, 'actauth.yml'),
      'default_decision: deny\nrules:\n  - name: hand-written-rule\n    scope: "*/*"\n    tool: composio_A\n    decision: allow\n',
    )
    addGatewayTool(AGENT_NAME, entry({ name: 'gh', slugs: ['A'] }))

    removeGatewayToolSlug(AGENT_NAME, 'gh', 'A')

    const raw = parseYaml(readFileSync(join(AGENT_DIR, 'actauth.yml'), 'utf8'))
    expect(raw.rules.map((r: { name: string }) => r.name)).toEqual(['hand-written-rule'])
  })

  it('removing a tool that was added without a decision (no rule ever seeded) does not error', () => {
    addGatewayTool(AGENT_NAME, entry({ name: 'gh', slugs: ['A'] }))

    expect(() => removeGatewayToolSlug(AGENT_NAME, 'gh', 'A')).not.toThrow()
  })

  it('addGatewayTool with a decision seeds one exact-match actauth rule per tool the source will produce', () => {
    addGatewayTool(AGENT_NAME, entry({ name: 'gh', slugs: ['A', 'B'] }), 'allow')

    const raw = parseYaml(readFileSync(join(AGENT_DIR, 'actauth.yml'), 'utf8'))
    expect(raw.default_decision).toBe('deny')
    const tools = raw.rules.map((r: { tool: string }) => r.tool).sort()
    expect(tools).toEqual(['composio_A', 'composio_B'])
    expect(raw.rules.every((r: { decision: string }) => r.decision === 'allow')).toBe(true)
  })

  it('addGatewayTool without a decision does not touch actauth.yml at all', () => {
    addGatewayTool(AGENT_NAME, entry())
    expect(() => readFileSync(join(AGENT_DIR, 'actauth.yml'), 'utf8')).toThrow()
  })

  it('appends to an existing actauth.yml rather than clobbering it', () => {
    mkdirSync(AGENT_DIR, { recursive: true })
    writeFileSync(join(AGENT_DIR, 'actauth.yml'), 'default_decision: deny\nrules:\n  - name: existing\n    scope: "*/*"\n    tool: some_tool\n    decision: allow\n')

    addGatewayTool(AGENT_NAME, entry({ name: 'gh', slugs: ['A'] }), 'ask')

    const raw = parseYaml(readFileSync(join(AGENT_DIR, 'actauth.yml'), 'utf8'))
    expect(raw.rules.map((r: { tool: string }) => r.tool).sort()).toEqual(['composio_A', 'some_tool'])
  })

  it("addGatewayTool with decision 'auto' allows read-only slugs and explicitly asks for mutating ones", () => {
    addGatewayTool(
      AGENT_NAME,
      entry({ name: 'gh', slugs: ['GITHUB_LIST_REPOS', 'GITHUB_CREATE_ISSUE', 'GITHUB_DELETE_REPO'] }),
      'auto',
    )

    const raw = parseYaml(readFileSync(join(AGENT_DIR, 'actauth.yml'), 'utf8'))
    const rulesByTool = Object.fromEntries(raw.rules.map((r: { tool: string; decision: string }) => [r.tool, r.decision]))
    expect(rulesByTool).toEqual({
      composio_GITHUB_LIST_REPOS: 'allow',
      composio_GITHUB_CREATE_ISSUE: 'ask',
      composio_GITHUB_DELETE_REPO: 'ask',
    })
  })

  it("addGatewayTool with decision 'auto' against an all-mutating batch still seeds explicit 'ask' rules", () => {
    addGatewayTool(AGENT_NAME, entry({ name: 'gh', slugs: ['GITHUB_CREATE_ISSUE', 'GITHUB_DELETE_REPO'] }), 'auto')

    const raw = parseYaml(readFileSync(join(AGENT_DIR, 'actauth.yml'), 'utf8'))
    const rulesByTool = Object.fromEntries(raw.rules.map((r: { tool: string; decision: string }) => [r.tool, r.decision]))
    expect(rulesByTool).toEqual({ composio_GITHUB_CREATE_ISSUE: 'ask', composio_GITHUB_DELETE_REPO: 'ask' })
  })
})

describe('isReadOnlyToolName', () => {
  it('recognizes common read-only verbs regardless of position or casing in the tool name', () => {
    expect(isReadOnlyToolName('github_GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER')).toBe(true)
    expect(isReadOnlyToolName('GITHUB_GET_ISSUE')).toBe(true)
    expect(isReadOnlyToolName('slack_SLACK_SEARCH_MESSAGES')).toBe(true)
    expect(isReadOnlyToolName('GoogleCalendar.ListEvents')).toBe(true)
    expect(isReadOnlyToolName('get-contact')).toBe(true)
  })

  it('recognizes common mutating verbs', () => {
    expect(isReadOnlyToolName('github_GITHUB_CREATE_ISSUE')).toBe(false)
    expect(isReadOnlyToolName('GITHUB_ADD_LABELS_TO_AN_ISSUE')).toBe(false)
    expect(isReadOnlyToolName('sentry_SENTRY_ADD_REMOVE_USER_EMAIL_BY_ID')).toBe(false)
    expect(isReadOnlyToolName('GoogleCalendar.CreateEvent')).toBe(false)
    expect(isReadOnlyToolName('create-contact')).toBe(false)
  })

  it('defaults to not-read-only (the safer failure mode) for an unrecognized verb', () => {
    expect(isReadOnlyToolName('some_toolkit_TOTALLY_UNKNOWN_ACTION_NAME')).toBe(false)
  })
})

describe('inferAgentNameFromToolUrl', () => {
  function toolUrl(...segments: string[]): string {
    return pathToFileURL(join('/project', 'agents', ...segments)).toString()
  }

  it('returns the agent name for a file at the expected agents/<name>/tools/<file> depth', () => {
    expect(inferAgentNameFromToolUrl(toolUrl('customer-service', 'tools', 'post_to_slack.ts'))).toBe('customer-service')
  })

  it('returns undefined when the file is not actually under an agents/ directory', () => {
    expect(inferAgentNameFromToolUrl(pathToFileURL(join('/project', 'scripts', 'tools', 'post_to_slack.ts')).toString())).toBeUndefined()
  })

  it('returns undefined when the file is one level shallower than expected', () => {
    expect(inferAgentNameFromToolUrl(toolUrl('customer-service', 'post_to_slack.ts'))).toBeUndefined()
  })

  it('returns undefined for an unparsable URL', () => {
    expect(inferAgentNameFromToolUrl('not a url')).toBeUndefined()
  })
})

describe('loadGatewayToolsFromDir', () => {
  it('returns [] when there is no gateway-tools.yml', async () => {
    expect(await loadGatewayToolsFromDir(AGENT_DIR)).toEqual([])
  })

  it('resolves a composio source into real ToolDefinitions with composio_<SLUG> naming and a working execute', async () => {
    addGatewayTool(AGENT_NAME, entry({ name: 'firecrawl', slugs: ['GITHUB_LIST_REPOS'] }))

    const tools = await loadGatewayToolsFromDir(AGENT_DIR)

    expect(tools).toHaveLength(1)
    expect(tools[0]?.name).toBe('composio_GITHUB_LIST_REPOS')
    expect(tools[0]?.input_schema).toEqual({ type: 'object', properties: { x: { type: 'string' } } })
    await expect(tools[0]?.execute({ owner: 'evanyan22' })).resolves.toEqual({ echoed: { owner: 'evanyan22' } })
  })

  it('normalizes legacy cached resolved names like firecrawl_FIRECRAWL_AGENT_CANCEL to composio_FIRECRAWL_AGENT_CANCEL', async () => {
    mkdirSync(AGENT_DIR, { recursive: true })
    writeFileSync(
      join(AGENT_DIR, 'gateway-tools.yml'),
      [
        'sources:',
        '  - provider: composio',
        '    name: firecrawl',
        '    slugs:',
        '      - FIRECRAWL_AGENT_CANCEL',
        '    resolved:',
        '      FIRECRAWL_AGENT_CANCEL:',
        '        name: firecrawl_FIRECRAWL_AGENT_CANCEL',
        '        description: Cancel an agent job',
        '        input_schema:',
        '          type: object',
        '          properties: {}',
      ].join('\n') + '\n',
    )

    const tools = await loadGatewayToolsFromDir(AGENT_DIR)
    expect(tools).toHaveLength(1)
    expect(tools[0]?.name).toBe('composio_FIRECRAWL_AGENT_CANCEL')

    const [status] = await describeGatewayTools(AGENT_NAME)
    expect(status?.tools).toEqual([{ name: 'composio_FIRECRAWL_AGENT_CANCEL', description: 'Cancel an agent job' }])
  })

  it('loads and executes Scalekit, Nango, and Arcade tools with <provider>_<sanitized_slug> naming', async () => {
    const saved = {
      [SCALEKIT_ENV_URL_ENV]: process.env[SCALEKIT_ENV_URL_ENV],
      [SCALEKIT_CLIENT_ID_ENV]: process.env[SCALEKIT_CLIENT_ID_ENV],
      [SCALEKIT_CLIENT_SECRET_ENV]: process.env[SCALEKIT_CLIENT_SECRET_ENV],
      [NANGO_SECRET_KEY_ENV]: process.env[NANGO_SECRET_KEY_ENV],
      [ARCADE_API_KEY_ENV]: process.env[ARCADE_API_KEY_ENV],
    }
    process.env[SCALEKIT_ENV_URL_ENV] = 'https://env.scalekit.dev'
    process.env[SCALEKIT_CLIENT_ID_ENV] = 'skc_1234'
    process.env[SCALEKIT_CLIENT_SECRET_ENV] = 'sks_secret_1234'
    process.env[NANGO_SECRET_KEY_ENV] = 'nango_sec_123456'
    process.env[ARCADE_API_KEY_ENV] = 'arc_key_123456'

    expect(gatewayToolName({ provider: 'composio', name: 'firecrawl' }, 'FIRECRAWL_AGENT_CANCEL')).toBe('composio_FIRECRAWL_AGENT_CANCEL')
    expect(gatewayToolName({ provider: 'scalekit', name: 'slack' }, 'slack_send_message')).toBe('scalekit_slack_send_message')
    expect(gatewayToolName({ provider: 'nango', name: 'hubspot' }, 'create-contact')).toBe('nango_create-contact')
    expect(gatewayToolName({ provider: 'arcade', name: 'gcal' }, 'GoogleCalendar.CreateEvent')).toBe('arcade_GoogleCalendar_CreateEvent')

    const seenCalls: Array<{ url: string; headers?: Record<string, string>; body?: string }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const u = String(url)
      seenCalls.push({
        url: u,
        headers: init?.headers as Record<string, string> | undefined,
        body: typeof init?.body === 'string' ? init.body : undefined,
      })
      if (u === 'https://env.scalekit.dev/oauth/token') {
        return new Response(JSON.stringify({ access_token: 'tok_sk', expires_in: 600 }), { status: 200 })
      }
      if (u.startsWith('https://env.scalekit.dev/api/v1/tools/scoped')) {
        return new Response(JSON.stringify({
          tools: [{ tool_name: 'slack_send_message', description: 'Send Slack msg', input_schema: { type: 'object', properties: { text: { type: 'string' } } } }],
        }), { status: 200 })
      }
      if (u === 'https://env.scalekit.dev/api/v1/tools/execute') {
        return new Response(JSON.stringify({ data: { sent: true } }), { status: 200 })
      }
      if (u.startsWith('https://api.nango.dev/scripts/config')) {
        return new Response(JSON.stringify([
          { type: 'function', provider_config_key: 'hubspot', function: { name: 'create-contact', description: 'Create contact', parameters: { type: 'object', properties: { email: { type: 'string' } } } } },
        ]), { status: 200 })
      }
      if (u === 'https://api.nango.dev/action/trigger') {
        return new Response(JSON.stringify({ id: 'contact_99' }), { status: 200 })
      }
      if (u === 'https://api.arcade.dev/v1/tools/GoogleCalendar.CreateEvent') {
        return new Response(JSON.stringify({
          fully_qualified_name: 'GoogleCalendar.CreateEvent',
          name: 'CreateEvent',
          toolkit: { name: 'GoogleCalendar' },
          description: 'Create a calendar event',
          input: { parameters: [{ name: 'summary', required: true, value_schema: { val_type: 'string' } }] },
        }), { status: 200 })
      }
      if (u === 'https://api.arcade.dev/v1/tools/execute') {
        return new Response(JSON.stringify({ success: true, output: { value: { eventId: 'ev_1' } } }), { status: 200 })
      }
      return new Response('Not Found', { status: 404 })
    })

    try {
      addGatewayTool(AGENT_NAME, { provider: 'scalekit', name: 'slack', toolkit: 'slack', slugs: ['slack_send_message'] }, 'auto')
      addGatewayTool(AGENT_NAME, { provider: 'nango', name: 'hubspot', toolkit: 'hubspot', connectionId: 'conn-hb-1', slugs: ['create-contact'] }, 'auto')
      addGatewayTool(AGENT_NAME, { provider: 'arcade', name: 'gcal', toolkit: 'GoogleCalendar', slugs: ['GoogleCalendar.CreateEvent'] }, 'auto')

      const tools = await loadGatewayToolsFromDir(AGENT_DIR)
      expect(tools.map((t) => t.name)).toEqual([
        'scalekit_slack_send_message',
        'nango_create-contact',
        'arcade_GoogleCalendar_CreateEvent',
      ])

      const skRes = await tools[0]!.execute({ text: 'hi' })
      expect(skRes).toEqual({ sent: true })

      const nangoRes = await tools[1]!.execute({ email: 'a@b.com' })
      expect(nangoRes).toEqual({ id: 'contact_99' })
      const nangoExecCall = seenCalls.find((c) => c.url === 'https://api.nango.dev/action/trigger')
      expect(nangoExecCall?.headers?.['Connection-Id']).toBe('conn-hb-1')
      expect(nangoExecCall?.headers?.['Provider-Config-Key']).toBe('hubspot')

      const arcadeRes = await tools[2]!.execute({ summary: 'Demo' })
      expect(arcadeRes).toEqual({ eventId: 'ev_1' })
      const arcadeExecCall = seenCalls.find((c) => c.url === 'https://api.arcade.dev/v1/tools/execute')
      expect(JSON.parse(arcadeExecCall?.body || '{}')).toMatchObject({
        tool_name: 'GoogleCalendar.CreateEvent',
        input: { summary: 'Demo' },
      })
    } finally {
      vi.restoreAllMocks()
      clearScalekitTokenCache()
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    }
  })

  it('caches by the registry file\'s own mtime — does not re-shell out when the file is unchanged', async () => {
    const logDir = mkdtempSync(join(tmpdir(), 'gateway-tools-log-'))
    const logPath = join(logDir, 'calls.log')
    const originalEnv = process.env.COMPOSIO_FAKE_LOG
    process.env.COMPOSIO_FAKE_LOG = logPath
    try {
      addGatewayTool(AGENT_NAME, entry({ name: 'gh', slugs: ['GITHUB_LIST_REPOS'] }))

      await loadGatewayToolsFromDir(AGENT_DIR)
      const callsAfterFirst = readFileSync(logPath, 'utf8').trim().split('\n').length

      await loadGatewayToolsFromDir(AGENT_DIR)
      const callsAfterSecond = readFileSync(logPath, 'utf8').trim().split('\n').length

      expect(callsAfterSecond).toBe(callsAfterFirst)

      // Touching the file (even to the same content) bumps mtime and
      // must invalidate the cache — an operator's edit should never need
      // a restart to take effect, same convention actauth.yml already has.
      addGatewayTool(AGENT_NAME, entry({ name: 'slack', slugs: ['SEND_MESSAGE'] }))
      await loadGatewayToolsFromDir(AGENT_DIR)
      const callsAfterEdit = readFileSync(logPath, 'utf8').trim().split('\n').length
      expect(callsAfterEdit).toBeGreaterThan(callsAfterSecond)
    } finally {
      if (originalEnv === undefined) delete process.env.COMPOSIO_FAKE_LOG
      else process.env.COMPOSIO_FAKE_LOG = originalEnv
      rmSync(logDir, { recursive: true, force: true })
    }
  })
})

describe('describeGatewayTools', () => {
  it('reports status ok with resolved tools for a working source, description from the toolkit catalog', async () => {
    addGatewayTool(AGENT_NAME, entry({ name: 'gh', slugs: ['GITHUB_LIST_REPOS'] }))

    const [status] = await describeGatewayTools(AGENT_NAME)

    expect(status?.status).toBe('ok')
    // Not mcpplug's own humanize(slug) fallback ('github list repos') —
    // the real catalog description from the fake CLI's own 'tools list
    // github' response (see connectEntry's withRealComposioDescriptions).
    expect(status?.tools).toEqual([{ name: 'composio_GITHUB_LIST_REPOS', description: 'List the authenticated user’s repositories.' }])
  })

  it('falls back to the humanize()-based description when the toolkit catalog lookup fails', async () => {
    // 'nope' has no 'tools list nope' branch in the fake CLI fixture —
    // it just returns [] (see fake-composio-cli.mjs) — so the catalog
    // map ends up with nothing for this slug and the original,
    // humanize()-based description survives untouched.
    addGatewayTool(AGENT_NAME, entry({ name: 'x', slugs: ['NOPE_SOME_ACTION'] }))

    const [status] = await describeGatewayTools(AGENT_NAME)

    expect(status?.tools).toEqual([{ name: 'composio_NOPE_SOME_ACTION', description: 'nope some action' }])
  })

  it('reports status error for a broken source without failing the whole call', async () => {
    addGatewayTool(AGENT_NAME, entry({ name: 'broken', slugs: ['BROKEN_SLUG'] }))
    addGatewayTool(AGENT_NAME, entry({ name: 'gh', slugs: ['GITHUB_LIST_REPOS'] }))

    const statuses = await describeGatewayTools(AGENT_NAME)

    const broken = statuses.find((s) => s.entry.name === 'broken')
    const gh = statuses.find((s) => s.entry.name === 'gh')
    expect(broken?.status).toBe('error')
    expect(broken?.error).toContain('composio CLI call failed')
    expect(gh?.status).toBe('ok')
  })
})

describe('listComposioConnections / listComposioTools', () => {
  it('flattens the toolkit -> accounts map into one array, with status', async () => {
    const connections = await listComposioConnections(FAKE_CLI)

    expect(connections).toEqual([
      { toolkit: 'github', status: 'ACTIVE', alias: null, wordId: 'github_test' },
      { toolkit: 'slack', status: 'EXPIRED', alias: null, wordId: 'slack_test' },
    ])
  })

  it('lists a connected toolkit\'s available tools', async () => {
    const tools = await listComposioTools('github', FAKE_CLI)

    expect(tools).toEqual([
      { slug: 'GITHUB_LIST_REPOS', name: 'List repos', description: 'List the authenticated user’s repositories.' },
      { slug: 'GITHUB_CREATE_ISSUE', name: 'Create issue', description: 'Create an issue in a repository.' },
    ])
  })

  it('returns [] for a toolkit with no tools, rather than throwing', async () => {
    expect(await listComposioTools('nope', FAKE_CLI)).toEqual([])
  })
})
