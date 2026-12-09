import { describe, expect, it } from 'vitest'
import { renderMarkdownScript } from '#web/markdown-script.js'
import { agentsConfigPageHtml } from '#web/agents-config-page.js'
import { devUiCss } from '#web/dev-ui-styles.js'
import { playgroundHtml } from '#web/playground.js'
import { consoleSidebarHtml, consoleShellScript } from '#web/console-shell.js'
import { newWorkflowDialogHtml, newWorkflowDialogScript } from '#web/new-workflow-dialog.js'
import { homePageHtml } from '#web/home-page.js'
import { goalsPageHtml } from '#web/goals-page.js'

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

  it('puts agents first: Home and Inbox, then the agents (scrolling), with Govern and Configure pinned below', () => {
    const at = (needle: string) => consoleSidebarHtml.indexOf(needle)
    const scroll = at('<div class="le-rail-scroll">')
    const bottom = at('<div class="le-rail-bottom">')
    expect(consoleSidebarHtml).not.toContain('>Operate<')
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
    // The agents, their tree, then all tasks, schedules and goals: the part that scrolls.
    inPart(scroll, bottom, ['agents', 'workflows', 'schedules', 'goals'])
    expect(at('id="leAgentList"')).toBeGreaterThan(scroll)
    expect(at('id="leAgentList"')).toBeLessThan(at('data-le-section="workflows"'))
    // Govern then Configure, always in view at the bottom.
    expect(at('<span class="le-rail-group">Govern</span>')).toBeGreaterThan(bottom)
    expect(at('<span class="le-rail-group">Configure</span>')).toBeGreaterThan(at('<span class="le-rail-group">Govern</span>'))
    inPart(bottom, consoleSidebarHtml.length, ['policies', 'audit', 'models', 'apps', 'channels', 'settings'])
    expect(consoleSidebarHtml).toContain('<span class="le-label">Agents</span>')
    expect(consoleSidebarHtml).toContain('<span class="le-label">All tasks</span>')
    expect(consoleShellScript).toContain('+ New task')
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
    expect(agentsConfigPageHtml).toContain('wf-ai-on')
    expect(agentsConfigPageHtml).toContain('wf-ap-on')
    expect(agentsConfigPageHtml).toContain('Auto-publish')
    expect(agentsConfigPageHtml).toContain('wf-pub-anyway-why')
    expect(agentsConfigPageHtml).not.toContain('ev-require')
    expect(agentsConfigPageHtml).toContain('class="wf-ai-title">Auto-improve ')
  })

  it('parses newWorkflowDialogScript cleanly and counts placeholder brackets without false positives on markdown links or checkboxes', () => {
    const scripts = [...newWorkflowDialogScript.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
    expect(scripts.length).toBe(1)
    expect(() => new Function(scripts[0])).not.toThrow()

    const match = scripts[0].match(/function countBrackets\(text\) \{[\s\S]*?\n  \}/)
    expect(match).toBeTruthy()
    const countBrackets = new Function(`${match![0]}; return countBrackets`)() as (s: string) => number
    expect(countBrackets('Return window: [30 days]. See [our docs](https://example.com) and [ref][1].\n- [ ] pending\n- [x] done\nSupport email: [help@example.com]')).toBe(2)
    expect(countBrackets('Return window: 30 days. See [our docs](https://example.com).\n- [X] done')).toBe(0)

    expect(newWorkflowDialogHtml).toContain('id="woSteps"')
    expect(newWorkflowDialogHtml).toContain('id="woToGoals"')
    expect(scripts[0]).toContain('if (text.length < 15)')
    expect(scripts[0]).toContain('function scheduleWatch(')
    expect(scripts[0]).toContain('data-wo="sched-left"')
    expect(scripts[0]).toContain('data-tested')
    expect(scripts[0]).toContain('data-beat="config"')
    expect(scripts[0]).toContain('data-beat="test"')
    expect(scripts[0]).toContain('data-test-nudge')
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
