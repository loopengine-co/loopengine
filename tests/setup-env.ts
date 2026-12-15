import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Tests that check a system prompt word for word don't want today's date
// in it (core/workspace-facts.ts); workspace-facts.test.ts turns it on.
process.env.LOOPENGINE_WORKSPACE_FACTS ??= 'off'
process.env.LOOPENGINE_SCHEDULER_DIR ??= mkdtempSync(join(tmpdir(), 'loopengine-test-scheduler-'))
