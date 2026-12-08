import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Pack files (examples/pack-*) import loopengine itself, as an installed
  // project would; here that's this repo's own source (tsconfig's paths
  // say the same for tsc and tsx).
  resolve: { alias: [{ find: /^loopengine$/, replacement: fileURLToPath(new URL('./index.ts', import.meta.url)) }] },
  test: {
    // Each test file gets its own scheduler folder (runs, the workspace
    // database), not the project's .scheduler.
    setupFiles: ['./tests/setup-env.ts'],
  },
})
