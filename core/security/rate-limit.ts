// A limit on incoming calls, per client: each may make so many requests
// that change something (any method but GET/HEAD/OPTIONS), and webhook
// calls (/hooks/…), per minute; past it, 429 with Retry-After. Reading
// pages and data isn't limited, so the console stays quick.
// LOOPENGINE_RATE_LIMIT_PER_MINUTE sets the limit (default 300; 0 turns
// it off). A client is its address; behind a trusted proxy (the hosted
// platform's router, LOOPENGINE_TRUSTED_PROXY_SECRET, or
// LOOPENGINE_TRUST_FORWARDED_FOR=1), the first X-Forwarded-For address.
import type { IncomingMessage } from 'node:http'

export const RATE_LIMIT_ENV = 'LOOPENGINE_RATE_LIMIT_PER_MINUTE'
export const DEFAULT_RATE_LIMIT_PER_MINUTE = 300

/** A token bucket per key: `perMinute` at once, refilled at that rate. */
export class RateLimiter {
  private readonly buckets = new Map<string, { tokens: number; at: number }>()
  private calls = 0

  constructor(
    readonly perMinute: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Takes one request for `key`: ok, or how many seconds until one fits. */
  take(key: string): { ok: true } | { ok: false; retryAfterS: number } {
    const now = this.now()
    const rate = this.perMinute / 60_000
    const bucket = this.buckets.get(key) ?? { tokens: this.perMinute, at: now }
    bucket.tokens = Math.min(this.perMinute, bucket.tokens + (now - bucket.at) * rate)
    bucket.at = now
    this.buckets.set(key, bucket)
    if (++this.calls % 1000 === 0) this.prune(now, rate)
    if (bucket.tokens >= 1) {
      bucket.tokens -= 1
      return { ok: true }
    }
    return { ok: false, retryAfterS: Math.max(1, Math.ceil((1 - bucket.tokens) / rate / 1000)) }
  }

  /** Forgets clients whose bucket has filled back up. */
  private prune(now: number, rate: number): void {
    for (const [key, b] of this.buckets) if (b.tokens + (now - b.at) * rate >= this.perMinute) this.buckets.delete(key)
  }
}

/** The limiter the environment asks for; undefined when it's off. */
export function rateLimiterFromEnv(env: NodeJS.ProcessEnv = process.env): RateLimiter | undefined {
  const raw = env[RATE_LIMIT_ENV]
  const n = raw === undefined || raw === '' ? DEFAULT_RATE_LIMIT_PER_MINUTE : Number(raw)
  return Number.isFinite(n) && n > 0 ? new RateLimiter(n) : undefined
}

/** Whether a request counts toward the limit. */
export function isLimitedRequest(method: string | undefined, path: string): boolean {
  if (path.startsWith('/hooks/')) return true
  return !['GET', 'HEAD', 'OPTIONS'].includes((method ?? 'GET').toUpperCase())
}

/** Who a request is from, for the limit. */
export function clientKey(req: IncomingMessage, env: NodeJS.ProcessEnv = process.env): string {
  const trusted = Boolean(env.LOOPENGINE_TRUSTED_PROXY_SECRET) || env.LOOPENGINE_TRUST_FORWARDED_FOR === '1'
  const forwarded = trusted ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0]!.trim() : ''
  return forwarded || req.socket?.remoteAddress || 'unknown'
}
