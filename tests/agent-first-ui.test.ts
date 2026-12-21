import { describe, expect, it } from 'vitest'
import { agentsConfigPageHtml } from '#web/agents-config-page.js'
import { consoleShellScript } from '#web/console-shell.js'
import { homePageHtml } from '#web/home-page.js'

describe('Agent-first UI shell, tabs, and focused agents', () => {
  it('exposes the 4 flat tabs Setup, Runs, Guardrails and Evaluate with no Workflows tab', () => {
    expect(consoleShellScript).toContain("['setup', 'Setup']")
    expect(consoleShellScript).toContain("['runs', 'Runs']")
    expect(consoleShellScript).toContain("['guardrails', 'Guardrails']")
    expect(consoleShellScript).toContain("['evaluate', 'Evaluate']")
    expect(consoleShellScript).not.toContain("['workflows', 'Workflows']")
    for (const s of [...consoleShellScript.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])) {
      expect(() => new Function(s)).not.toThrow()
    }
  })

  it('keeps the Agent header visible around Workflow pages, with its breadcrumb the only one', () => {
    expect(agentsConfigPageHtml).not.toContain('.wf-page-mode > .le-head')
    // The breadcrumb is the way back: no "All workflows" row; Edit workflow on the title's line.
    expect(agentsConfigPageHtml).not.toContain('wf-page-back')
    expect(agentsConfigPageHtml).toContain('<header class="wf-page-head wf-page-ovstyle le-tiles">')
    expect(agentsConfigPageHtml).not.toContain('<div class="le-crumb"><a href="/agents">Agents</a>')
    expect(agentsConfigPageHtml).not.toContain('<div class="le-crumb"><a href="/workflows">Workflows</a>')
  })

  it('renders Guardrails, Runs, Setup with readable legacy skills, and Evaluate cleanly', () => {
    expect(agentsConfigPageHtml).toContain('data-tab-panel="policies"')
    expect(agentsConfigPageHtml).toContain('pol-guards-card')
    expect(agentsConfigPageHtml).toContain('Test in Policy Simulator')
    expect(agentsConfigPageHtml).toContain("actauth: 'guardrails'")
    expect(agentsConfigPageHtml).toContain("permissions: 'guardrails'")
    expect(agentsConfigPageHtml).toContain('data-tab-panel="runs"')
    expect(agentsConfigPageHtml).toContain('read-skill-btn')
    expect(agentsConfigPageHtml).toContain('id="ovRunNowToggle"')
    expect(agentsConfigPageHtml).toContain('id="ovAddSchedToggle"')
    expect(agentsConfigPageHtml).toContain('id="ovAddWebhookToggle"')
    expect(agentsConfigPageHtml).toContain('id="evGraduateBtn"')
    expect(agentsConfigPageHtml).toContain('id="ovChannelsSummary"')
    expect(agentsConfigPageHtml).toContain('.le-tab[data-tab="guardrails"]')
    expect(agentsConfigPageHtml).toContain('id="ovRecent"')
    expect(agentsConfigPageHtml).toContain('function loadRecentActivity(')
    expect(agentsConfigPageHtml).toContain('/inbox/items?view=all&agent=')
    expect(agentsConfigPageHtml).toContain("'/audit?agent='")
    expect(agentsConfigPageHtml).toContain('class="ov-bar"')
  })

  it("opens a workflow on its own page, /workflows/<agent>/<workflow>, with older links shown there", () => {
    expect(agentsConfigPageHtml).toContain('window.leQuery = leQuery')
    expect(agentsConfigPageHtml).toContain("return '/workflows/' + encodeURIComponent(agent) + '/' + encodeURIComponent(id) + (tab ? '?wtab=' + encodeURIComponent(tab) : '');")
    // The breadcrumb names the workflow, and its page has no agent tabs.
    expect(agentsConfigPageHtml).toContain('data-le-head-workflow')
    expect(agentsConfigPageHtml).toContain("(opts.workflow ? '' : '<nav class=\"le-tabs\"")
    expect(agentsConfigPageHtml).not.toContain("'&tab=tasks&task='")
  })

  it('renders Task Overview with its settings as plain sections (no "Inherited from" box), Guardrails status item, and steps-first Draft & Test', () => {
    expect(agentsConfigPageHtml).toContain("item('Guardrails', guardHtml)")
    expect(agentsConfigPageHtml).not.toContain('<details class="wf-inherit">')
    expect(agentsConfigPageHtml).not.toContain('Inherited from ')
    expect(agentsConfigPageHtml).toContain('Delivery &amp; notifications')
    // Draft & Eval is the 3-step Draft -> Evaluate -> Publish flow.
    expect(agentsConfigPageHtml).toContain("return '<div class=\"wf-steps\">'")
    expect(agentsConfigPageHtml).not.toContain("'</div>' + controls;")
    // Auto-improve, how often and Auto-publish sit in Improve from feedback.
    expect(agentsConfigPageHtml).toContain('function autoImproveHtml(n)')
    expect(agentsConfigPageHtml).toContain('autoImproveHtml(nudges) +')
    expect(agentsConfigPageHtml).not.toMatch(/var\(--le-[a-z-]+/)
    for (const s of [...agentsConfigPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])) {
      expect(() => new Function(s)).not.toThrow()
    }
  })

  it('places Your agents ahead of Your tasks on active Home and parses cleanly', () => {
    expect(homePageHtml).toContain('id="hmAgents"')
    expect(homePageHtml).toContain("fetch('/agents'")
    expect(homePageHtml).toContain('// Your agents ')
    expect(homePageHtml.indexOf('.hm.hm-active #hmAgents')).toBeLessThan(homePageHtml.indexOf('.hm.hm-active #hmFlows'))
    expect(homePageHtml).toContain('Connect workspace apps to give your agents tools')
    for (const s of [...homePageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])) {
      expect(() => new Function(s)).not.toThrow()
    }
  })
})
