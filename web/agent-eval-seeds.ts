// The test inputs an agent starts with on its Evaluate tab: written by Build
// an agent and Duplicate, read by the Evaluate tab. Kept in
// <schedulerDir>/eval-seeds/<agent>.json; one saved before Radar was
// retired (in radar/eval-seeds) is still read until the next save.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { schedulerDir } from '../core/audit-store.js'
import { slugifyAgentName } from '../core/agent-names.js'

export interface AgentEvalSeed {
  inputs: string[]
  updatedAt: string
}

function seedFile(agentName: string): string {
  return path.join(schedulerDir(), 'eval-seeds', `${slugifyAgentName(agentName)}.json`)
}

function legacySeedFile(agentName: string): string {
  return path.join(schedulerDir(), 'radar', 'eval-seeds', `${slugifyAgentName(agentName)}.json`)
}

export function readAgentEvalSeed(agentName: string): AgentEvalSeed {
  const file = [seedFile(agentName), legacySeedFile(agentName)].find((f) => existsSync(f))
  if (!file) return { inputs: [], updatedAt: '' }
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
  const file = seedFile(agentName)
  mkdirSync(path.dirname(file), { recursive: true })
  const data: AgentEvalSeed = { inputs: cleaned, updatedAt: new Date().toISOString() }
  writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2))
  renameSync(`${file}.tmp`, file)
  return data
}
