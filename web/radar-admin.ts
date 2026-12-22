// Backs Agent Radar (/radar) and the Build -> Evaluate seed bridge:
// - Persists Radar scans & candidate backlog in <schedulerDir>/radar/state.json
// - Runs read-only MCP app sampling via core/context/mcp-bridge.ts (never
//   invoking mutating tools)
// - Auto-saves dropped/pasted samples into shared Context so Radar populates
//   Context with zero double-entry
// - Computes live ongoing blips (Earned Graduation & Blind Spots) from real
//   workflow runs + human approval history
// - Persists seeded dry-run test cases (<schedulerDir>/radar/eval-seeds/<agent>.json)
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { schedulerDir } from '../core/audit-store.js'
import { DEFAULT_SPACE_ID, matchesSpace, normalizeSpaceId } from '../core/spaces.js'
import type { ModelCall } from '../core/run-agent.js'
import { addNote, readNotes } from '../core/context/notes.js'
import { createDoc, readLibrary } from '../core/context/library.js'
import { agentDir } from '../core/agent-env.js'
import type { AgentEnv } from '../core/agent-config.js'
import { callMcpServerTool } from '../core/mcp/mcp-abilities.js'
import { listConnectedContextApps, listReadOnlyMcpTools, resolveConnectedMcpApp } from '../core/context/mcp-bridge.js'
import { listAgentRuns } from '../core/agent-runs.js'
import { readAgentJobs } from '../core/agent-jobs.js'
import { agentFeedbackSummary } from './agent-feedback.js'
import {
  runRadarScan,
  slugifyAgentName,
  type RadarBlip,
  type RadarCandidate,
  type RadarSourceKind,
} from '../core/system-agents/radar.js'

export class RadarError extends Error {}

export interface RadarState {
  lastScanAt?: string
  lastSummary?: string
  lastSource?: string
  candidates: RadarCandidate[]
}

export interface RadarAgentSummary {
  name: string
  displayName?: string
  systemPrompt?: string
  rules?: { tool: string; decision: string }[]
  defaultDecision?: string
}

function radarDir(): string {
  return path.join(schedulerDir(), 'radar')
}

function stateFile(spaceId?: string): string {
  const sid = normalizeSpaceId(spaceId)
  return sid === DEFAULT_SPACE_ID ? path.join(radarDir(), 'state.json') : path.join(radarDir(), 'spaces', sid, 'state.json')
}

function evalSeedFile(agentName: string): string {
  const safe = slugifyAgentName(agentName)
  return path.join(radarDir(), 'eval-seeds', `${safe}.json`)
}

export function readRadarState(spaceId?: string): RadarState {
  const file = stateFile(spaceId)
  if (!existsSync(file)) return { candidates: [] }
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<RadarState>
    return {
      lastScanAt: typeof raw.lastScanAt === 'string' ? raw.lastScanAt : undefined,
      lastSummary: typeof raw.lastSummary === 'string' ? raw.lastSummary : undefined,
      lastSource: typeof raw.lastSource === 'string' ? raw.lastSource : undefined,
      candidates: Array.isArray(raw.candidates) ? raw.candidates : [],
    }
  } catch {
    return { candidates: [] }
  }
}

function writeRadarState(state: RadarState, spaceId?: string): RadarState {
  const file = stateFile(spaceId)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, JSON.stringify(state, null, 2))
  renameSync(`${file}.tmp`, file)
  return state
}

export function getRadarCandidate(id: string, spaceId?: string): RadarCandidate | undefined {
  return readRadarState(spaceId).candidates.find((c) => c.id === id)
}

export function dismissRadarCandidate(id: string, spaceId?: string): RadarState {
  const state = readRadarState(spaceId)
  const found = state.candidates.find((c) => c.id === id)
  if (!found) throw new RadarError('No such Radar candidate')
  found.status = 'dismissed'
  return writeRadarState(state, spaceId)
}

export function markRadarCandidateBuilt(id: string, agentName: string, spaceId?: string): RadarState {
  const state = readRadarState(spaceId)
  const found = state.candidates.find((c) => c.id === id)
  if (found) {
    found.status = 'built'
    found.builtAgent = agentName
    return writeRadarState(state, spaceId)
  }
  return state
}

export interface AgentEvalSeed {
  inputs: string[]
  updatedAt: string
}

export function readAgentEvalSeed(agentName: string): AgentEvalSeed {
  const file = evalSeedFile(agentName)
  if (!existsSync(file)) return { inputs: [], updatedAt: '' }
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<AgentEvalSeed>
    const inputs = Array.isArray(raw.inputs) ? raw.inputs.map((x) => String(x).trim()).filter(Boolean).slice(0, 10) : []
    return { inputs, updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '' }
  } catch {
    return { inputs: [], updatedAt: '' }
  }
}

export function saveAgentEvalSeed(agentName: string, inputs: string[]): AgentEvalSeed {
  const cleaned = inputs.map((x) => String(x ?? '').trim()).filter(Boolean).slice(0, 10)
  const file = evalSeedFile(agentName)
  mkdirSync(path.dirname(file), { recursive: true })
  const data: AgentEvalSeed = { inputs: cleaned, updatedAt: new Date().toISOString() }
  writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2))
  renameSync(`${file}.tmp`, file)
  return data
}

function envOf(raw: Record<string, string | undefined>): AgentEnv {
  return {
    get: (k) => raw[k],
    require(k) {
      const v = raw[k]
      if (v === undefined || v === '') throw new Error(`${k} is not set`)
      return v
    },
  }
}

/** Pick up to 2 safe list/recent read-only MCP tools from an app to sample
 * recent activity without requiring parameters. */
async function sampleConnectedAppReadOnly(
  abilityName: string,
  env: Record<string, string | undefined> = process.env,
): Promise<{ title: string; text: string }> {
  const connected = listConnectedContextApps()
  const app = connected.find((a) => a.ability === abilityName || a.id === abilityName)
  if (!app) throw new RadarError(`Connected app "${abilityName}" was not found. Connect it first.`)

  const tools = await listReadOnlyMcpTools(app.ability)
  if (!tools.length) {
    throw new RadarError(`${app.title} exposed no read-only tools that Radar can safely inspect.`)
  }

  // Prefer zero-required-arg list/recent/search tools so sampling works automatically.
  const noReq = tools.filter((t) => {
    const req = Array.isArray(t.inputSchema?.required) ? t.inputSchema.required : []
    return req.length === 0
  })
  const preferred = (noReq.length ? noReq : tools)
    .slice()
    .sort((a, b) => {
      const score = (n: string) => (/list|recent|issues|tickets|conversations|invoices|orders|emails|messages|events|prs|pull/i.test(n) ? 0 : 1)
      return score(a.name) - score(b.name)
    })
    .slice(0, 2)

  const resolved = resolveConnectedMcpApp(app.ability)
  if (!resolved?.server) {
    return {
      title: app.title,
      text: `App ${app.title} (${app.category || 'connected'}) is connected with read-only tools: ${tools.map((t) => `${t.name}: ${t.description}`).join('\n')}`,
    }
  }

  const sections: string[] = [
    `Connected App: ${app.title} (${app.category || 'App'})`,
    `Available read-only tools: ${tools.map((t) => t.name).join(', ')}`,
  ]
  const agentEnv = envOf(env)
  for (const tool of preferred) {
    const req = Array.isArray(tool.inputSchema?.required) ? tool.inputSchema.required : []
    if (req.length > 0) continue
    try {
      const res = await callMcpServerTool(resolved.server, agentEnv, tool.name, {})
      const rawText = typeof res === 'string' ? res : typeof (res as { text?: unknown }).text === 'string' ? (res as { text: string }).text : JSON.stringify(res)
      const snippet = rawText.trim().slice(0, 8000)
      if (snippet) sections.push(`\n### Sample from ${tool.name}\n${snippet}`)
    } catch {
      // Skip any single tool call that requires tenant-specific args; keep going.
    }
  }
  return { title: app.title, text: sections.join('\n') }
}

/** Build a compact text snapshot of existing Space Context (docs, learned
 * rules, recent notes & agent run results) for Context-mode Radar scans. */
function collectWorkspaceContextSignal(spaceId?: string): string {
  const parts: string[] = []
  const connected = listConnectedContextApps()
  if (connected.length) {
    parts.push(`Connected apps: ${connected.map((a) => `${a.title} (${a.category || 'App'})`).join(', ')}`)
  }
  const docs = readLibrary()
    .filter((d) => matchesSpace(d.space, spaceId))
    .slice(0, 10)
  if (docs.length) {
    parts.push('Documents:\n' + docs.map((d) => `- ${d.title} (${d.type})`).join('\n'))
  }
  const notes = readNotes()
    .filter((n) => matchesSpace(n.space, spaceId))
    .slice(0, 40)
  if (notes.length) {
    parts.push('Recent notes, rules & agent runs:\n' + notes.map((n) => `- [${n.kind}${n.trust === 'human_approved' ? '/verified' : ''}] (${n.date}) ${n.text}`).join('\n'))
  }
  return parts.join('\n\n')
}

export interface ScanRequest {
  mode: RadarSourceKind
  /** Target space id (defaults to "default"). */
  space?: string
  /** For mode="app": connected workspace ability name (e.g. "mcp-stripe"). */
  ability?: string
  /** For mode="sample": dropped CSV/txt/md or pasted real emails/messages. */
  sampleText?: string
  sampleTitle?: string
  /** For mode="qa": 3 concise answers. */
  role?: string
  repeatTasks?: string
  tools?: string
  guardrails?: string
}

export async function runAndSaveRadarScan(
  deps: {
    projectDir: string
    modelCall: ModelCall
    agents: RadarAgentSummary[]
    env?: Record<string, string | undefined>
  },
  req: ScanRequest,
): Promise<{ state: RadarState; added: RadarCandidate[] }> {
  const spaceId = normalizeSpaceId(req.space)
  const connected = listConnectedContextApps()
  let sourceLabel = 'Space Context'
  let signalText = ''

  if (req.mode === 'app') {
    const ability = String(req.ability ?? '').trim()
    if (!ability) throw new RadarError('Pick a connected app to scan.')
    const sampled = await sampleConnectedAppReadOnly(ability, deps.env)
    sourceLabel = sampled.title
    signalText = sampled.text
  } else if (req.mode === 'sample') {
    const raw = String(req.sampleText ?? '').trim()
    if (raw.length < 20) throw new RadarError('Paste or drop a bit more sample text (at least 20 characters) so Radar can spot patterns.')
    const title = String(req.sampleTitle ?? '').trim() || 'Pasted work sample'
    sourceLabel = title
    signalText = raw
    // Auto-populate Context with zero double-entry!
    try {
      if (raw.length > 900) {
        createDoc({ title: `Radar sample: ${title}`.slice(0, 120), type: 'other', text: raw.slice(0, 100_000), tag: 'documents', space: spaceId })
      } else {
        addNote({ kind: 'sample', text: `${title}: ${raw}`.slice(0, 980), about: ['radar:sample'], space: spaceId }, 'human')
      }
    } catch {
      // Saving into Context is best-effort; never block the Radar scan.
    }
  } else if (req.mode === 'qa') {
    const repeat = String(req.repeatTasks ?? '').trim()
    const role = String(req.role ?? '').trim()
    const tools = String(req.tools ?? '').trim()
    const guardrails = String(req.guardrails ?? '').trim()
    if (!repeat && !role) throw new RadarError('Tell Radar at least one thing you repeat every week.')
    sourceLabel = 'Quick 3-question check'
    signalText = [
      role ? `Role / focus: ${role}` : '',
      repeat ? `Tasks repeated every week: ${repeat}` : '',
      tools ? `Apps & tools where work lives: ${tools}` : '',
      guardrails ? `What must always ask a human first: ${guardrails}` : '',
    ].filter(Boolean).join('\n')
  } else {
    sourceLabel = 'Space Context'
    signalText = collectWorkspaceContextSignal(spaceId)
    if (!signalText.trim()) {
      throw new RadarError('Context is empty right now — connect 1 app, drop a sample, or answer the 3 quick questions above.')
    }
  }

  const scan = await runRadarScan(deps.modelCall, {
    mode: req.mode,
    sourceLabel,
    signalText,
    connectedApps: connected.map((a) => ({ id: a.id, ability: a.ability, title: a.title, category: a.category })),
    existingAgents: deps.agents.map((a) => ({ name: a.name, displayName: a.displayName, summary: a.systemPrompt?.slice(0, 160) })),
  })

  const now = new Date().toISOString()
  const added: RadarCandidate[] = scan.candidates.map((c) => ({
    ...c,
    id: `rad_${randomBytes(5).toString('hex')}`,
    sourceKind: req.mode,
    sourceLabel,
    status: 'suggested',
    createdAt: now,
  }))

  const prev = readRadarState(spaceId)
  // Keep previously built/suggested backlog (up to 15), newest scan at the top
  const merged = [...added, ...prev.candidates.filter((c) => c.status !== 'dismissed')].slice(0, 15)
  const state = writeRadarState(
    {
      lastScanAt: now,
      lastSummary: scan.summary,
      lastSource: sourceLabel,
      candidates: merged,
    },
    spaceId,
  )
  return { state, added }
}

/** Computes live ongoing Radar blips from real agent run & approval history:
 * 1) Earned Graduation: >= 5 clean zero-edit runs on an agent with ask rules
 * 2) Blind Spots: repeated human questions indicating a missing tool/context */
export async function computeOngoingBlips(_projectDir: string, agents: RadarAgentSummary[]): Promise<RadarBlip[]> {
  const blips: RadarBlip[] = []
  for (const agent of agents) {
    const runs = await listAgentRuns(agent.name, { limit: 50 })
    if (!runs.length) continue
    const wfs = readAgentJobs(agentDir(agent.name))
    const wfIds = [...new Set([...wfs.map((w) => w.id), ...runs.map((r) => r.workflow_id).filter(Boolean)])]
    const label = agent.displayName || agent.name

    for (const wfId of wfIds) {
      const wfRuns = runs.filter((r) => r.workflow_id === wfId && r.status === 'done')
      const summary = agentFeedbackSummary(wfRuns, 30)
      const askTools = (agent.rules ?? []).filter((r) => r.decision === 'ask').map((r) => r.tool)

      // 1) Earned Graduation: >= 5 approved / good zero-edit runs in a row
      const cleanGood = summary.items.filter((it) => it.verdict === 'good' && (!it.edit || it.edit === 'none')).length
      const badOrHeavy = summary.items.filter((it) => it.verdict === 'bad' || it.edit === 'heavy').length
      if (cleanGood >= 5 && badOrHeavy === 0 && (askTools.length > 0 || agent.defaultDecision === 'ask')) {
        const candidateTool = askTools[0]
        blips.push({
          id: `grad_${agent.name}_${wfId}`,
          kind: 'graduation',
          agent: agent.name,
          displayName: label,
          title: `Ready to graduate ${label} to Auto`,
          detail: `${cleanGood} straight clean approvals with zero heavy edits${candidateTool ? ` on ${candidateTool}` : ''}. Consider switching routine runs from Ask-me to Allow.`,
          ...(candidateTool ? { tool: candidateTool } : {}),
          streak: cleanGood,
          href: `/agents/config?agent=${encodeURIComponent(agent.name)}&tab=guardrails`,
        })
      }

      // 2) Blind Spot: repeated unanswered/recurring questions across runs
      const repeatedAnswers = summary.items.flatMap((it) => it.answers ?? []).filter((a) => a.asked >= 2)
      if (repeatedAnswers.length > 0) {
        const top = repeatedAnswers[0]!
        blips.push({
          id: `blind_${agent.name}_${wfId}`,
          kind: 'blind_spot',
          agent: agent.name,
          displayName: label,
          title: `${label} keeps asking the same question`,
          detail: `Asked "${top.question.slice(0, 90)}" ${top.asked} times recently. Add a Learned Rule in Context or connect a lookup tool so it stops blocking.`,
          href: `/agents/config?agent=${encodeURIComponent(agent.name)}&tab=evaluate`,
        })
      }
    }
  }
  return blips.slice(0, 6)
}
