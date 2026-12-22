import { describe, expect, it } from 'vitest'
import { agentsConfigPageHtml } from '#web/agents-config-page.js'
import { consoleShellScript } from '#web/console-shell.js'
import { homePageHtml } from '#web/home-page.js'

describe('Agent-first UI shell, tabs, and focused agents', () => {
  it('exposes the 5 flat tabs Setup, Runs, Channels, Guardrails and Evaluate with no Workflows tab', () => {
    expect(consoleShellScript).toContain("['setup', 'Setup']")
    expect(consoleShellScript).toContain("['runs', 'Runs']")
    expect(consoleShellScript).toContain("['channels', 'Channels']")
    expect(consoleShellScript).toContain("['guardrails', 'Guardrails']")
    expect(consoleShellScript).toContain("['evaluate', 'Evaluate']")
    expect(consoleShellScript).not.toContain("['workflows', 'Workflows']")
    for (const s of [...consoleShellScript.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])) {
      expect(() => new Function(s)).not.toThrow()
    }
  })

  it('removes legacy workflow panels and New Workflow dialog from Agent Config while keeping inline run trace & Evaluate', () => {
    expect(agentsConfigPageHtml).not.toContain('data-tab-panel="workflows"')
    expect(agentsConfigPageHtml).not.toContain('id="woDialog"')
    expect(agentsConfigPageHtml).not.toContain('Build a workflow')
    expect(agentsConfigPageHtml).not.toContain('<div class="le-crumb"><a href="/workflows">Workflows</a>')
    expect(agentsConfigPageHtml).toContain('function agentRunTraceHtml(')
    expect(agentsConfigPageHtml).toContain('id="agRunTraceDlg"')
    expect(agentsConfigPageHtml).toContain('id="evAutoSec"')
    expect(agentsConfigPageHtml).not.toMatch(/var\(--le-[a-z-]+/)
    for (const s of [...agentsConfigPageHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])) {
      expect(() => new Function(s)).not.toThrow()
    }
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
    expect(agentsConfigPageHtml).toContain('.le-tab[data-tab="channels"]')
    expect(agentsConfigPageHtml).toContain('id="ovRecent"')
    expect(agentsConfigPageHtml).toContain('function loadRecentActivity(')
    expect(agentsConfigPageHtml).toContain('/inbox/items?view=all&agent=')
    expect(agentsConfigPageHtml).toContain("'/audit?agent='")
    expect(agentsConfigPageHtml).toContain('class="ov-bar"')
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
