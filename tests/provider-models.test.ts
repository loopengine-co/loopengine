import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { MODELS_FILE_ENV, ModelKeyError, listProviderModels, modelChoices, readModelsFile, setDefaultModelsFile } from '#web/global-config.js'

const ENV_VARS = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'DEEPSEEK_API_KEY', 'XAI_API_KEY', 'META_API_KEY']
let keyCount = 0

// A fresh key per test, so the ten-minute cache never answers for another test.
function setKey(envVar: string): string {
  const key = `sk-test-${++keyCount}-0123456789`
  process.env[envVar] = key
  return key
}

function fakeFetch(body: unknown, seen: Request[] = [], status = 200): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push(new Request(input, init))
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch
}

let dir: string

const SHIPPED = fileURLToPath(new URL('../models.yaml', import.meta.url))

// Every test reads its own models file (none, unless it writes one), and
// no shipped list unless it asks for one.
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'le-models-'))
  process.env[MODELS_FILE_ENV] = join(dir, 'models.yaml')
  setDefaultModelsFile(null)
})

afterEach(() => {
  setDefaultModelsFile(SHIPPED)
  for (const envVar of ENV_VARS) delete process.env[envVar]
  delete process.env[MODELS_FILE_ENV]
  rmSync(dir, { recursive: true, force: true })
})

function writeModelsFile(yaml: string) {
  writeFileSync(join(dir, 'models.yaml'), yaml)
}

describe('models.yaml', () => {
  it("offers exactly the file's list for a provider in it, without a key or an API call", async () => {
    writeModelsFile('openai:\n  - gpt-5.5\n  - gpt-5.6-luna\n')
    const seen: Request[] = []

    const view = await listProviderModels('openai', { fetch: fakeFetch({}, seen) })

    expect(view).toEqual({ provider: 'openai', models: ['gpt-5.5', 'gpt-5.6-luna'] })
    expect(seen).toHaveLength(0)
  })

  it('uses the file over a live list, even with a key saved', async () => {
    setKey('DEEPSEEK_API_KEY')
    writeModelsFile('deepseek: [deepseek-v4-pro]\n')
    const seen: Request[] = []

    const view = await listProviderModels('deepseek', { fetch: fakeFetch({ object: 'list', data: [{ id: 'deepseek-flash', object: 'model', owned_by: 'deepseek' }] }, seen) })

    expect(view.models).toEqual(['deepseek-v4-pro'])
    expect(seen).toHaveLength(0)
  })

  it('lists a provider left out of the file the usual way', async () => {
    setKey('XAI_API_KEY')
    writeModelsFile('openai:\n  - gpt-5.5\n# xai:\n#   - grok-5\n')

    const view = await listProviderModels('xai', { fetch: fakeFetch({ object: 'list', data: [{ id: 'grok-5', object: 'model', created: 1, owned_by: 'xai' }] }) })

    expect(view).toEqual({ provider: 'xai', models: ['grok-5'] })
  })

  it('treats an empty entry as left out, and drops duplicates and padding', () => {
    writeModelsFile('openai:\nmeta:\n  - " muse-spark-1.3 "\n  - muse-spark-1.3\n')

    expect(readModelsFile()).toEqual({ models: { meta: ['muse-spark-1.3'] }, prices: {} })
  })

  it('reports a malformed file, ignores all of it, and still lists models', async () => {
    for (const [yaml, message] of [
      ['openai: [gpt-5.5\n', /isn't valid YAML/],
      ['- gpt-5.5\n', /map each provider/],
      ['acme:\n  - x\n', /unknown provider 'acme'/],
      ['openai: gpt-5.5\n', /'openai' should be a list/],
    ] as const) {
      writeModelsFile(yaml)
      expect(readModelsFile().models).toEqual({})
      expect(readModelsFile().error).toMatch(message)
    }

    writeModelsFile('acme:\n  - x\n')
    setDefaultModelsFile(SHIPPED)
    const view = await listProviderModels('anthropic')
    expect(view.models).toContain('claude-sonnet-5-5')
    expect(view.error).toMatch(/unknown provider 'acme'/)
  })
})

describe('model prices', () => {
  it("reads the file's prices, the workspace's overriding the shipped ones model by model", async () => {
    const { callCost, modelPrice, usageRowCost } = await import('#web/global-config.js')
    const shipped = join(dir, 'shipped.yaml')
    writeFileSync(shipped, 'openai:\n  - gpt-a\nprices:\n  openai:\n    gpt-a: { input: 2, output: 10 }\n    gpt-b: { input: 1, output: 5 }\n')
    setDefaultModelsFile(shipped)
    writeModelsFile('prices:\n  openai:\n    gpt-a: { input: 4, output: 20, cached_input: 0.4 }\n')
    expect(readModelsFile().error).toBeUndefined()
    expect(modelPrice('openai', 'gpt-a')).toEqual({ input: 4, output: 20, cachedInput: 0.4 })
    expect(callCost('openai', 'gpt-b', 1_000_000, 100_000)).toBeCloseTo(1.5)
    // Cached input tokens use cached_input (0.4/1M) while uncached use input (4/1M).
    expect(callCost('openai', 'gpt-a', 1_000_000, 100_000, 800_000)).toBeCloseTo(0.2 * 4 + 0.8 * 0.4 + 0.1 * 20)
    // A model without cached_input falls back to its standard input price.
    expect(callCost('openai', 'gpt-b', 1_000_000, 0, 800_000)).toBeCloseTo(1.0)
    // Cached input tokens beyond total input tokens are clamped.
    expect(callCost('openai', 'gpt-a', 1_000_000, 0, 2_000_000)).toBeCloseTo(0.4)
    // usageRowCost fixes a row whose pre-computed costUsd ignored cachedInputTokens.
    expect(usageRowCost({ provider: 'openai', model: 'gpt-a', inputTokens: 1_000_000, outputTokens: 0, cachedInputTokens: 800_000, costUsd: 4.0 })).toBeCloseTo(0.2 * 4 + 0.8 * 0.4)
    expect(callCost('openai', 'unknown', 10, 10)).toBeUndefined()
  })

  it('reports a malformed price', () => {
    writeModelsFile('prices:\n  openai:\n    gpt-a: { input: cheap }\n')
    expect(readModelsFile().error).toMatch(/prices/)
  })

  it('ships a price for every listed model but one', () => {
    setDefaultModelsFile(SHIPPED)
    const { models, prices } = readModelsFile()
    const missing = Object.entries(models).flatMap(([provider, list]) => list!.filter((m) => !prices[provider]?.[m]).map((m) => `${provider}/${m}`))
    expect(missing).toEqual(['gemini/gemini-3.7-flash'])
  })
})

describe('the shipped models.yaml', () => {
  beforeEach(() => setDefaultModelsFile(SHIPPED))

  it('offers the models for agents for every provider, with no key or API call', async () => {
    const seen: Request[] = []
    for (const provider of ['openai', 'anthropic', 'gemini', 'meta', 'xai', 'deepseek', 'kimi', 'glm']) {
      const view = await listProviderModels(provider, { fetch: fakeFetch({}, seen) })
      expect(view.models.length, provider).toBeGreaterThan(0)
      expect(view.error, provider).toBeUndefined()
    }
    expect(seen).toHaveLength(0)
    // Agents' models, not every model the provider has.
    expect((await listProviderModels('openai')).models).not.toContain('gpt-5.4-mini')
  })

  it("gives way to the workspace's own list for each provider it names", async () => {
    writeModelsFile('openai:\n  - gpt-5.5\n')
    expect((await listProviderModels('openai')).models).toEqual(['gpt-5.5'])
    expect((await listProviderModels('anthropic')).models).toContain('claude-opus-5-5')
  })
})

describe('listProviderModels', () => {
  it('lists Anthropic models in the order Anthropic returns them, with the saved key', async () => {
    const key = setKey('ANTHROPIC_API_KEY')
    const seen: Request[] = []
    const body = {
      data: [
        { type: 'model', id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5', created_at: '2026-09-01T00:00:00Z' },
        { type: 'model', id: 'claude-sonnet-5', display_name: 'Claude Sonnet 5', created_at: '2026-03-01T00:00:00Z' },
      ],
      has_more: false,
      first_id: 'claude-opus-5-5',
      last_id: 'claude-sonnet-5',
    }

    const view = await listProviderModels('anthropic', { fetch: fakeFetch(body, seen) })

    expect(view).toEqual({ provider: 'anthropic', models: ['claude-opus-5-5', 'claude-sonnet-5'] })
    expect(new URL(seen[0].url).pathname).toBe('/v1/models')
    expect(seen[0].headers.get('x-api-key')).toBe(key)
  })

  it('lists OpenAI chat models newest first and leaves out embeddings, audio and images', async () => {
    setKey('OPENAI_API_KEY')
    const body = {
      object: 'list',
      data: [
        { id: 'gpt-5.5', object: 'model', created: 200, owned_by: 'openai' },
        { id: 'text-embedding-3-large', object: 'model', created: 300, owned_by: 'openai' },
        { id: 'gpt-5.6-luna', object: 'model', created: 400, owned_by: 'openai' },
        { id: 'whisper-1', object: 'model', created: 100, owned_by: 'openai' },
        { id: 'gpt-image-2', object: 'model', created: 500, owned_by: 'openai' },
      ],
    }

    const view = await listProviderModels('openai', { fetch: fakeFetch(body) })

    expect(view.models).toEqual(['gpt-5.6-luna', 'gpt-5.5'])
  })

  it("strips Gemini's models/ prefix and asks Google's OpenAI-compatible endpoint", async () => {
    setKey('GEMINI_API_KEY')
    const seen: Request[] = []
    const body = {
      object: 'list',
      data: [
        { id: 'models/gemini-3-pro', object: 'model', owned_by: 'google' },
        { id: 'models/text-embedding-004', object: 'model', owned_by: 'google' },
      ],
    }

    const view = await listProviderModels('gemini', { fetch: fakeFetch(body, seen) })

    expect(view.models).toEqual(['gemini-3-pro'])
    expect(seen[0].url).toBe('https://generativelanguage.googleapis.com/v1beta/openai/models')
  })

  it("asks xAI's OpenAI-compatible endpoint", async () => {
    setKey('XAI_API_KEY')
    const seen: Request[] = []

    const view = await listProviderModels('xai', { fetch: fakeFetch({ object: 'list', data: [{ id: 'grok-5', object: 'model', created: 1, owned_by: 'xai' }] }, seen) })

    expect(view.models).toEqual(['grok-5'])
    expect(seen[0].url).toBe('https://api.x.ai/v1/models')
  })

  it("says why when Meta's Model API refuses to list its models", async () => {
    setKey('META_API_KEY')
    const seen: Request[] = []

    const view = await listProviderModels('meta', { fetch: fakeFetch({ error: { message: 'Not found' } }, seen, 404) })

    expect(seen[0].url).toBe('https://api.meta.ai/v1/models')
    expect(view.models).toEqual([])
    expect(view.error).toMatch(/Couldn't list meta's models/)
  })

  it('caches the list per key', async () => {
    setKey('DEEPSEEK_API_KEY')
    const seen: Request[] = []
    const fetchModels = fakeFetch({ object: 'list', data: [{ id: 'deepseek-v4-pro', object: 'model', owned_by: 'deepseek' }] }, seen)

    await listProviderModels('deepseek', { fetch: fetchModels })
    const again = await listProviderModels('deepseek', { fetch: fetchModels })
    expect(again.models).toEqual(['deepseek-v4-pro'])
    expect(seen).toHaveLength(1)

    setKey('DEEPSEEK_API_KEY')
    await listProviderModels('deepseek', { fetch: fetchModels })
    expect(seen).toHaveLength(2)
  })

  it('explains a missing key instead of calling the provider', async () => {
    const seen: Request[] = []

    const view = await listProviderModels('openai', { fetch: fakeFetch({}, seen) })

    expect(view.models).toEqual([])
    expect(view.error).toContain('OPENAI_API_KEY')
    expect(seen).toHaveLength(0)
  })

  it('reports a provider error without throwing or showing the key', async () => {
    const key = setKey('OPENAI_API_KEY')

    const view = await listProviderModels('openai', { fetch: fakeFetch({ error: { message: 'Incorrect API key provided' } }, [], 401) })

    expect(view.models).toEqual([])
    expect(view.error).toMatch(/Couldn't list openai's models/)
    expect(JSON.stringify(view)).not.toContain(key)
  })

  it('refuses an unknown provider', async () => {
    await expect(listProviderModels('acme')).rejects.toThrow(ModelKeyError)
  })
})

describe('what each model suits', () => {
  it('reads the notes, the workspace\u2019s overriding the shipped ones model by model', () => {
    const shipped = join(dir, 'shipped.yaml')
    writeFileSync(shipped, 'deepseek: [big, small]\nprices:\n  deepseek:\n    big: { input: 10, output: 50 }\n    small: { input: 0.1, output: 0.5 }\nabout:\n  deepseek:\n    big: Hard work\n    small: Quick work\n')
    setDefaultModelsFile(shipped)
    writeModelsFile('about:\n  deepseek:\n    big: false\n')
    expect(modelChoices()).toEqual([])
    setKey('DEEPSEEK_API_KEY')
    expect(modelChoices()).toMatchObject([
      { provider: 'deepseek', model: 'big', about: false, cost: 'high' },
      { provider: 'deepseek', model: 'small', about: 'Quick work', cost: 'low' },
    ])
    for (const bad of ['about: cheap\n', 'about:\n  deepseek: cheap\n', 'about:\n  deepseek:\n    big: 3\n']) {
      writeModelsFile(bad)
      expect(readModelsFile().error, bad).toMatch(/'about' should map/)
    }
  })

  it('ships a note for every listed model, and none for others', () => {
    setDefaultModelsFile(SHIPPED)
    const { models, about, error } = readModelsFile()
    expect(error).toBeUndefined()
    const names = (o: Record<string, unknown>) => Object.keys(o).sort()
    for (const [provider, list] of Object.entries(models)) expect(names(about![provider]!), provider).toEqual([...list!].sort())
  })
})
