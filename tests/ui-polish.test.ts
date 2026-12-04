import { describe, expect, it } from 'vitest'
import { renderMarkdownScript } from '#web/markdown-script.js'
import { agentsConfigPageHtml } from '#web/agents-config-page.js'
import { devUiCss } from '#web/dev-ui-styles.js'
import { playgroundHtml } from '#web/playground.js'
import { consoleSidebarHtml, consoleShellScript } from '#web/console-shell.js'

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

  it('groups the console rail into Work (Inbox, Goals, Workflows, Schedules) and Setup (Models, Apps, Agents, Audit, Settings)', () => {
    expect(consoleSidebarHtml).toContain('<span class="le-rail-group">Work</span>')
    expect(consoleSidebarHtml).toContain('<span class="le-rail-group">Setup</span>')
    const setup = consoleSidebarHtml.slice(consoleSidebarHtml.indexOf('<span class="le-rail-group">Setup</span>'))
    const order = ['models', 'apps', 'agents', 'audit', 'settings'].map((s) => setup.indexOf(`data-le-section="${s}"`))
    expect(order.every((at) => at > 0)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    const work = consoleSidebarHtml.slice(0, consoleSidebarHtml.indexOf('<span class="le-rail-group">Setup</span>'))
    const workOrder = ['inbox', 'goals', 'workflows', 'schedules'].map((s) => work.indexOf(`data-le-section="${s}"`))
    expect(workOrder.every((at) => at > 0)).toBe(true)
    expect(workOrder).toEqual([...workOrder].sort((a, b) => a - b))
    const scripts = [...consoleShellScript.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
    expect(scripts.length).toBe(1)
    expect(() => new Function(scripts[0])).not.toThrow()
  })

  it('parses agents-config-page inline script cleanly and features Auto-improve with Test before publishing', () => {
    const scripts = [...agentsConfigPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
    expect(scripts.length).toBeGreaterThan(0)
    for (const s of scripts) {
      expect(() => new Function(s)).not.toThrow()
    }
    expect(agentsConfigPageHtml).toContain('wf-dt-controls')
    expect(agentsConfigPageHtml).toContain('Auto-improve')
    expect(agentsConfigPageHtml).toContain('Test before publishing')
  })
})
