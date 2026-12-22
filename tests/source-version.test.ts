import { describe, expect, it } from 'vitest'
import { forgetSourceVersion, sourceVersionOf } from '#core/abilities/ability-sources.js'

function github(version: string | null) {
  const calls: string[] = []
  const doFetch = (async (url: string) => {
    calls.push(String(url))
    if (version === null) return new Response('{}', { status: 404 })
    const content = Buffer.from(JSON.stringify({ name: '@acme/agent-ads', version })).toString('base64')
    return new Response(JSON.stringify({ content }), { status: 200 })
  }) as unknown as typeof fetch
  return { doFetch, calls }
}

describe("a workspace ability's source version", () => {
  it("reads a GitHub repo's package.json, and keeps it ten minutes", async () => {
    const spec = 'github:acme/agent-ads-a'
    const gh = github('2.0.1')
    expect(await sourceVersionOf(spec, { fetch: gh.doFetch, now: 0 })).toBe('2.0.1')
    expect(gh.calls).toEqual(['https://api.github.com/repos/acme/agent-ads-a/contents/package.json'])
    expect(await sourceVersionOf(spec, { fetch: gh.doFetch, now: 5 * 60_000 })).toBe('2.0.1')
    expect(gh.calls).toHaveLength(1)
    const newer = github('2.0.2')
    expect(await sourceVersionOf(spec, { fetch: newer.doFetch, now: 11 * 60_000 })).toBe('2.0.2')
    forgetSourceVersion(spec)
    const again = github('2.1.0')
    expect(await sourceVersionOf(spec, { fetch: again.doFetch, now: 11 * 60_000 + 1 })).toBe('2.1.0')
  })

  it("is unknown for a repo it can't read, and for other kinds of spec", async () => {
    expect(await sourceVersionOf('github:acme/missing', { fetch: github(null).doFetch, now: 0 })).toBeNull()
    expect(await sourceVersionOf('upload:agent-ads.tgz', { fetch: github('9.9.9').doFetch })).toBeNull()
    expect(await sourceVersionOf('@acme/agent-ads', { fetch: github('9.9.9').doFetch })).toBeNull()
  })
})
