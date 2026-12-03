import { EventEmitter } from 'node:events'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { writeJsonAtomic } from '#web/atomic-json.js'
import {
  RequestBodyTooLargeError,
  checkCrossOriginMutation,
  readJsonBody,
  readRawBody,
  sanitizeContentDispositionFilename,
} from '../adapters/http-helpers.js'

function fakeReq(chunks: string[]): IncomingMessage {
  const ee = new EventEmitter() as IncomingMessage & { destroyed?: boolean }
  ee.destroy = (() => { ee.destroyed = true; return ee }) as IncomingMessage['destroy']
  queueMicrotask(() => {
    for (const c of chunks) {
      if (ee.destroyed) return
      ee.emit('data', Buffer.from(c))
    }
    if (!ee.destroyed) ee.emit('end')
  })
  return ee
}

describe('Batch 4 architecture & concurrency helpers', () => {
  it('writeJsonAtomic writes valid JSON, creates parent dirs, and leaves no .tmp files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'loopengine-atomic-'))
    try {
      const target = join(dir, 'nested', 'state.json')
      for (let i = 0; i < 10; i++) {
        writeJsonAtomic(target, { count: i })
      }
      expect(JSON.parse(readFileSync(target, 'utf8'))).toEqual({ count: 9 })
      expect(readdirSync(join(dir, 'nested'))).toEqual(['state.json'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('checkCrossOriginMutation allows same-origin and non-browser requests, blocks cross-site/origin', () => {
    expect(checkCrossOriginMutation({ method: 'GET', headers: { 'sec-fetch-site': 'cross-site' } })).toBeUndefined()
    expect(checkCrossOriginMutation({ method: 'POST', headers: { host: 'localhost:8787' } })).toBeUndefined()
    expect(checkCrossOriginMutation({ method: 'POST', headers: { host: 'localhost:8787', origin: 'http://localhost:8787', 'sec-fetch-site': 'same-origin' } })).toBeUndefined()
    expect(checkCrossOriginMutation({ method: 'POST', headers: { host: 'localhost:8787', 'sec-fetch-site': 'cross-site' } })).toMatch(/cross-site/)
    expect(checkCrossOriginMutation({ method: 'DELETE', headers: { host: 'localhost:8787', origin: 'https://evil.example' } })).toMatch(/cross-origin/)
    expect(checkCrossOriginMutation({ method: 'POST', headers: { host: '127.0.0.1:8787', origin: 'https://app.example.com' } }, 'https://app.example.com')).toBeUndefined()
  })

  it('sanitizeContentDispositionFilename strips traversal, quotes, semicolons, and newlines', () => {
    expect(sanitizeContentDispositionFilename('../../secret.pdf')).toBe('secret.pdf')
    expect(sanitizeContentDispositionFilename('a"b;c\r\nd.png')).toBe('a_b_c__d.png')
  })

  it('readRawBody and readJsonBody enforce maxBytes with RequestBodyTooLargeError', async () => {
    expect(await readJsonBody(fakeReq(['{"ok":true}']), 100)).toEqual({ ok: true })
    await expect(readRawBody(fakeReq(['x'.repeat(200)]), 64)).rejects.toThrow(RequestBodyTooLargeError)
  })
})
