import { randomBytes } from 'node:crypto'
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/** Writes JSON atomically using a per-call unique temporary filename in the
 * same directory (avoiding collisions across concurrent async handlers in
 * the same process) and renames it into place. */
export function writeJsonAtomic(filePath: string, data: unknown): void {
  mkdirSync(dirname(filePath), { recursive: true })
  const temp = `${filePath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  try {
    writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`)
    renameSync(temp, filePath)
  } catch (err) {
    rmSync(temp, { force: true })
    throw err
  }
}
