import { describe, expect, it } from 'vitest'
import { renderMarkdownScript } from '#web/markdown-script.js'
import { agentsConfigPageHtml } from '#web/agents-config-page.js'
import { devUiCss } from '#web/dev-ui-styles.js'
import { playgroundHtml } from '#web/playground.js'
import { consoleSidebarHtml, consoleShellScript } from '#web/console-shell.js'
import { homePageHtml } from '#web/home-page.js'
import { goalsPageHtml } from '#web/goals-page.js'
import { radarPageHtml } from '#web/radar-page.js'

describe('Batch 3 workspace UI polish', () => {
  it('renders inline code without corrupting markdown markers inside backticks and flushes unclosed code fences', () => {
    const renderMarkdown = new Function(`${renderMarkdownScript}; return renderMarkdownPreview`)() as (s: string) => string
    const inline = renderMarkdown('Use `**foo**` and **bar** and `*baz*`')
    expect(inline).toContain('<code>**foo**</code>')
    expect(inline).toContain('<strong>bar</strong>')
    expect(inline).toContain('<code>*baz*</code>')

    const unclosed = renderMarkdown('```js\nconst x = 1')
    expect(unclosed).toContain('<pre><code>const x = 1')
  })

  it('has no undefined --le-* CSS variables in agents-config-page.ts', () => {
    expect(agentsConfigPageHtml).not.toMatch(/var\(--le-[a-z-]+/)
  })

  it('preserves keyboard :focus-visible outlines on form inputs in dev-ui-styles.ts', () => {
    expect(devUiCss).toContain('input:focus:not(:focus-visible)')
    expect(devUiCss).toContain('.le-search input:focus:not(:focus-visible)')
  })

  it('parses Playground inline script cleanly and blocks javascript: URLs in markdown', () => {
    const scripts = [...playgroundHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
    expect(scripts.length).toBeGreaterThan(0)
    for (const s of scripts) {
      expect(() => new Function(s)).not.toThrow()
    }
    expect(playgroundHtml).toContain('function safeUrl(')
  })

  it('pages first (Home, Inbox, Radar, Context, Goals), then the agents (scrolling), Build/Hire first, with Govern and Configure folded below and Workflows/Schedules removed', () => {
    const at = (needle: string) => consoleSidebarHtml.indexOf(needle)
    const scroll = at('<div class="le-rail-scroll">')
    const bottom = at('<div class="le-rail-bottom"')
    expect(consoleSidebarHtml).not.toContain('>Operate<')
    expect(consoleSidebarHtml).not.toContain('data-le-section="workflows"')
    expect(consoleSidebarHtml).not.toContain('data-le-section="schedules"')
    expect(at('data-le-section="home"')).toBeLessThan(at('data-le-section="inbox"'))
    expect(at('data-le-section="inbox"')).toBeLessThan(scroll)
    expect(scroll).toBeGreaterThan(0)
    expect(bottom).toBeGreaterThan(scroll)
    const inPart = (from: number, to: number, sections: string[]) => {
      const part = consoleSidebarHtml.slice(from, to)
      const order = sections.map((s) => part.indexOf(`data-le-section="${s}"`))
      expect(order.every((x) => x > 0)).toBe(true)
      expect(order).toEqual([...order].sort((a, b) => a - b))
    }
    // The core spine pages above; then flat agents (scrolling).
    inPart(0, scroll, ['home', 'inbox', 'context', 'radar', 'goals'])
    inPart(scroll, bottom, ['agents', 'build', 'hire'])
    expect(at('data-le-section="hire"')).toBeLessThan(at('id="leAgentList"'))
    expect(at('id="leAgentList"')).toBeGreaterThan(scroll)
    expect(at('id="leAgentList"')).toBeLessThan(bottom)
    // Govern then Configure at the bottom, folded into one row.
    expect(consoleSidebarHtml).toContain('Govern &amp; configure')
    expect(at('<span class="le-rail-group">Govern</span>')).toBeGreaterThan(bottom)
    expect(at('<span class="le-rail-group">Configure</span>')).toBeGreaterThan(at('<span class="le-rail-group">Govern</span>'))
    inPart(bottom, consoleSidebarHtml.length, ['policies', 'audit', 'models', 'apps', 'channels', 'settings'])
    expect(consoleSidebarHtml).toContain('<span class="le-label">Agents</span>')
    expect(consoleSidebarHtml).not.toContain('<span class="le-label">Workflows</span>')
    expect(consoleShellScript).not.toContain('+ New workflow')
    const scripts = [...consoleShellScript.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
    expect(scripts.length).toBe(1)
    expect(() => new Function(scripts[0])).not.toThrow()
  })

  it('parses agents-config-page inline script cleanly and features Auto-publish, and Publish anyway with a reason in place of a switch', () => {
    const scripts = [...agentsConfigPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
    expect(scripts.length).toBeGreaterThan(0)
    for (const s of scripts) {
      expect(() => new Function(s)).not.toThrow()
    }
    expect(agentsConfigPageHtml).toContain('id="evAiToggle"')
    expect(agentsConfigPageHtml).toContain('id="evApToggle"')
    expect(agentsConfigPageHtml).toContain('Auto-publish')
    expect(agentsConfigPageHtml).toContain('id="evAnywayReason"')
    expect(agentsConfigPageHtml).not.toContain('ev-require')
    expect(agentsConfigPageHtml).toContain('Self-Improve Engine')
    expect(agentsConfigPageHtml).toContain('id="evBench"')
    expect(agentsConfigPageHtml).toContain('open-code-tool-form')
  })

  it('parses radarPageHtml inline scripts cleanly with all 4 input modes and Build Agent modal', () => {
    const scripts = [...radarPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
    expect(scripts.length).toBeGreaterThan(0)
    for (const s of scripts) {
      expect(() => new Function(s)).not.toThrow()
    }
    expect(radarPageHtml).toContain('id="rdDrop"')
    expect(radarPageHtml).toContain('id="rdCards"')
    expect(radarPageHtml).toContain('id="rdBlips"')
    expect(radarPageHtml).toContain('id="baDialog"')
  })

  it('parses homePageHtml and goalsPageHtml inline scripts cleanly with inline model-key onboarding', () => {
    for (const html of [homePageHtml, goalsPageHtml]) {
      const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
      expect(scripts.length).toBeGreaterThan(0)
      for (const s of scripts) {
        expect(() => new Function(s)).not.toThrow()
      }
    }
    expect(homePageHtml).toContain('id="hmKeyCard"')
    expect(homePageHtml).toContain('hm-guide-step')
    expect(goalsPageHtml).toContain('function keyCardHtml(')
    expect(goalsPageHtml).toContain('function wireKeyCard(')
    expect(goalsPageHtml).toContain('pendingAuto')
  })
})
