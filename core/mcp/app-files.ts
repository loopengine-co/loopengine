// The two files a connected MCP app lives in, and their older names:
// an agent's record of the apps added to it (.loopengine-apps.json,
// once .loopengine-abilities.json), and each connected app's manifest
// (loopengine.app.json, once loopengine.ability.json). A workspace made
// before the rename still has the old names on disk: they're read when
// the new one isn't there, and a write moves the file to its new name.
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const APP_RECORDS_FILE = '.loopengine-apps.json'
export const LEGACY_APP_RECORDS_FILE = '.loopengine-abilities.json'
export const APP_MANIFEST_FILE = 'loopengine.app.json'
export const LEGACY_APP_MANIFEST_FILE = 'loopengine.ability.json'

function readPath(dir: string, name: string, legacy: string): string {
  const current = join(dir, name)
  if (existsSync(current)) return current
  const old = join(dir, legacy)
  return existsSync(old) ? old : current
}

function write(dir: string, name: string, legacy: string, data: unknown): void {
  writeFileSync(join(dir, name), JSON.stringify(data, null, 2) + '\n')
  rmSync(join(dir, legacy), { force: true })
}

/** The agent folder's app records to read: the new name, or the old one
 * when only that is there. */
export function appRecordsPath(agentDir: string): string {
  return readPath(agentDir, APP_RECORDS_FILE, LEGACY_APP_RECORDS_FILE)
}

/** Writes the agent folder's app records under the new name. */
export function writeAppRecords(agentDir: string, data: unknown): void {
  write(agentDir, APP_RECORDS_FILE, LEGACY_APP_RECORDS_FILE, data)
}

/** A connected app folder's manifest to read: the new name, or the old one. */
export function appManifestPath(appDir: string): string {
  return readPath(appDir, APP_MANIFEST_FILE, LEGACY_APP_MANIFEST_FILE)
}

/** Whether `appDir` holds an app manifest, under either name. */
export function hasAppManifest(appDir: string): boolean {
  return existsSync(join(appDir, APP_MANIFEST_FILE)) || existsSync(join(appDir, LEGACY_APP_MANIFEST_FILE))
}

/** Writes a connected app folder's manifest under the new name. */
export function writeAppManifest(appDir: string, data: unknown): void {
  write(appDir, APP_MANIFEST_FILE, LEGACY_APP_MANIFEST_FILE, data)
}
