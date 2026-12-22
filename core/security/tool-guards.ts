// The checks every tool call goes through on its way to running, shared by
// runAgent's own loop and the resolve of a durable approval (an approver's
// edited arguments get the same checks the model's did):
//
//   - its arguments against the tool's own input schema;
//   - the permission rules, resolved so a condition that can't be judged
//     never quietly lets a call through (SafeRuleSet);
//   - the agent's beforeToolCall / afterToolCall hooks, each bounded by a
//     timeout, a before hook failing closed, an after hook never turning a
//     call that ran into one that failed.
import { createHash } from 'node:crypto'
import { Ajv, type ValidateFunction } from 'ajv'
import { RuleSet, scopeKey, type Condition, type Decision, type Rule, type Scope } from 'actauth'
import type { AfterToolCallHookContext, AgentHooks, BeforeReplyHookContext, BeforeToolCallHookContext } from '../agent-config.js'

// ---------- Rules ----------

const OPS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'contains'] as const

/** Why a rule's `when` isn't a condition actauth can evaluate, or
 * undefined when it is. Checked when a rule is written, so a typo is
 * refused there, not found by the next run. */
export function conditionError(condition: unknown, path = 'when'): string | undefined {
  if (typeof condition !== 'object' || condition === null || Array.isArray(condition)) return `${path} must be an object`
  const c = condition as Record<string, unknown>
  for (const key of ['all', 'any'] as const) {
    if (key in c) {
      const parts = c[key]
      if (!Array.isArray(parts) || parts.length === 0) return `${path}.${key} must be a non-empty list of conditions`
      for (let i = 0; i < parts.length; i++) {
        const err = conditionError(parts[i], `${path}.${key}[${i}]`)
        if (err) return err
      }
      return undefined
    }
  }
  if (typeof c.field !== 'string' || !c.field.trim()) return `${path}.field must name an argument`
  if (!OPS.includes(c.op as (typeof OPS)[number])) return `${path}.op must be one of ${OPS.join(', ')}`
  if (!('value' in c)) return `${path}.value is missing`
  if (c.op === 'in' && !Array.isArray(c.value)) return `${path}.value must be a list for 'in'`
  if (['gt', 'gte', 'lt', 'lte'].includes(c.op as string) && typeof c.value !== 'number' && typeof c.value !== 'string') {
    return `${path}.value must be a number or text for '${c.op}'`
  }
  return undefined
}

type Verdict = 'true' | 'false' | 'unknown'

function fieldOf(args: Record<string, unknown>, field: string): unknown {
  let value: unknown = args
  for (const part of field.split('.')) {
    if (typeof value !== 'object' || value === null || !Object.prototype.hasOwnProperty.call(value, part)) return undefined
    value = (value as Record<string, unknown>)[part]
  }
  return value
}

/** Like actauth's evaluateCondition, with a third answer: 'unknown', when
 * the condition is malformed or the argument can't be compared with its
 * value (a "$1,000" against 500, an object against a number). A missing
 * argument is still 'false': nothing can be proven about data that isn't
 * there, and an optional field left out shouldn't trip every rule on it. */
function judge(condition: Condition | undefined, args: Record<string, unknown>): Verdict {
  if (condition === undefined) return 'true'
  if (conditionError(condition)) return 'unknown'
  if ('all' in condition) {
    const parts = condition.all.map((c) => judge(c, args))
    return parts.includes('false') ? 'false' : parts.includes('unknown') ? 'unknown' : 'true'
  }
  if ('any' in condition) {
    const parts = condition.any.map((c) => judge(c, args))
    return parts.includes('true') ? 'true' : parts.includes('unknown') ? 'unknown' : 'false'
  }
  const { field, op, value } = condition
  const actual = fieldOf(args, field)
  if (actual === undefined) return 'false'
  switch (op) {
    case 'eq':
      return actual === value ? 'true' : 'false'
    case 'ne':
      return actual !== value ? 'true' : 'false'
    case 'in':
      return (value as unknown[]).includes(actual) ? 'true' : 'false'
    case 'contains':
      if (typeof actual === 'string') return actual.includes(String(value)) ? 'true' : 'false'
      if (Array.isArray(actual)) return actual.includes(value) ? 'true' : 'false'
      return 'unknown'
    default: {
      const comparable =
        (typeof actual === 'number' && typeof value === 'number' && !Number.isNaN(actual)) ||
        (typeof actual === 'string' && typeof value === 'string')
      if (!comparable) return 'unknown'
      const a = actual as number | string
      const b = value as number | string
      const holds = op === 'gt' ? a > b : op === 'gte' ? a >= b : op === 'lt' ? a < b : a <= b
      return holds ? 'true' : 'false'
    }
  }
}

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`^${escaped.replace(/\*/g, '.*').replace(/\?/g, '.')}$`)
}

/** actauth's RuleSet, resolved so a condition that can't be judged fails
 * closed instead of open: a Never or Ask me rule whose condition is
 * unknown applies (better asked or refused than let through), an Allow
 * rule's doesn't. actauth itself treats unknown as false, which skips a
 * Never rule and lets a broader Allow win. Never throws, so a malformed
 * rule written by hand can't crash every run that calls its tool. */
export class SafeRuleSet extends RuleSet {
  static from(rules: RuleSet): SafeRuleSet {
    return rules instanceof SafeRuleSet ? rules : new SafeRuleSet(rules.rules, rules.defaultDecision)
  }

  override resolve(tool: string, args: Record<string, unknown>, scope: Scope): [Decision, Rule | null] {
    const key = scopeKey(scope)
    for (const rule of this.rules) {
      if (rule.tool !== tool) continue
      if (!globToRegExp(rule.scopePattern).test(key)) continue
      const verdict = judge(rule.when, args ?? {})
      if (verdict === 'true') return [rule.decision, rule]
      if (verdict === 'unknown' && (rule.decision === 'deny' || rule.decision === 'ask')) return [rule.decision, rule]
    }
    return [this.defaultDecision, null]
  }
}

// ---------- Input schema ----------

const ajv = new Ajv({ allErrors: false, strict: false })
const validators = new WeakMap<object, ValidateFunction | null>()

/** Why `args` don't fit the tool's input schema, or undefined when they
 * do. A schema Ajv can't compile (some MCP servers send odd ones) checks
 * only that the arguments are an object and the required ones are there. */
export function inputError(args: unknown, schema: Record<string, unknown> | undefined): string | undefined {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return 'the arguments must be an object'
  if (!schema || typeof schema !== 'object') return undefined
  let validate = validators.get(schema)
  if (validate === undefined) {
    try {
      validate = ajv.compile(schema)
    } catch {
      validate = null
    }
    validators.set(schema, validate)
  }
  if (!validate) {
    const required = Array.isArray(schema.required) ? schema.required : []
    for (const field of required) {
      if (typeof field === 'string' && !(field in args)) return `missing required field '${field}'`
    }
    return undefined
  }
  if (validate(args)) return undefined
  const err = validate.errors?.[0]
  if (!err) return 'the arguments don\'t match the tool\'s input schema'
  if (err.keyword === 'required') return `missing required field '${String((err.params as { missingProperty?: string }).missingProperty)}'`
  const where = err.instancePath ? err.instancePath.slice(1).replace(/\//g, '.') : 'the arguments'
  return `${where} ${err.message ?? 'is invalid'}`
}

// ---------- Hooks ----------

/** How long a hook gets before it's given up on, unless the agent's
 * hooks.timeoutMs says otherwise. */
export const DEFAULT_HOOK_TIMEOUT_MS = 10_000

class HookTimeout extends Error {}

function withTimeout<T>(work: () => Promise<T> | T, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new HookTimeout(`${what} took longer than ${ms}ms`)), ms)
    Promise.resolve()
      .then(work)
      .then(
        (value) => {
          clearTimeout(timer)
          resolve(value)
        },
        (err) => {
          clearTimeout(timer)
          reject(err)
        },
      )
  })
}

/** What a person reads instead of a reply that was blocked without a
 * replacement of its own, or whose check failed. */
export const REPLY_HELD = 'Sorry, I can\'t send that reply. A person from our team will follow up with you.'

export interface ReplyOutcome {
  action: 'allow' | 'rewrite' | 'block'
  text: string
  reason?: string
}

/** Runs hooks.beforeReply, if there is one, and gives the text to send.
 * Fails closed: a hook that throws, times out, or rewrites to something
 * that isn't text blocks the reply. */
export async function runBeforeReply(hooks: AgentHooks | undefined, ctx: BeforeReplyHookContext): Promise<ReplyOutcome> {
  if (!hooks?.beforeReply) return { action: 'allow', text: ctx.text }
  const check = hooks.beforeReply
  try {
    const out = await withTimeout(() => check(ctx), hooks.timeoutMs ?? DEFAULT_HOOK_TIMEOUT_MS, 'beforeReply')
    if (!out || !out.action || out.action === 'allow') return { action: 'allow', text: ctx.text }
    if (out.text !== undefined && typeof out.text !== 'string') return { action: 'block', text: REPLY_HELD, reason: 'beforeReply hook gave text that isn\'t a string' }
    if (out.action === 'rewrite') {
      if (out.text === undefined) return { action: 'block', text: REPLY_HELD, reason: 'beforeReply hook rewrote the reply without new text' }
      return out.text === ctx.text ? { action: 'allow', text: ctx.text } : { action: 'rewrite', text: out.text, ...(out.reason ? { reason: out.reason } : {}) }
    }
    return { action: 'block', text: out.text || REPLY_HELD, reason: out.reason || 'blocked by beforeReply hook' }
  } catch (err) {
    console.error(`[loopengine] hooks.beforeReply failed for '${ctx.agent}':`, err)
    return { action: 'block', text: REPLY_HELD, reason: `beforeReply hook error: ${err instanceof Error ? err.message : String(err)}` }
  }
}

export type BeforeHookOutcome =
  | { action: 'deny'; reason: string }
  | { action: 'continue' | 'ask'; args: Record<string, unknown>; reason?: string }

/** Composes multiple `AgentHooks` objects cleanly:
 * - `beforeToolCall` chains sequentially, forwarding mutated `args`; any `deny`
 *   short-circuits immediately, invalid non-object `args` fail closed (`deny`),
 *   and any `ask` escalates even when a later hook returns `continue`.
 * - `afterToolCall` chains sequentially, forwarding mutated `result`.
 * - Notification hooks (`onApprovalRequested`, `onApprovalResolved`,
 *   `onRunComplete`) run every registered handler in order, each on its
 *   own: one that throws or hangs never keeps the others from running.
 * - Each hook keeps its own `timeoutMs` (default DEFAULT_HOOK_TIMEOUT_MS):
 *   a short limit on one never cuts another's time. The composed
 *   `timeoutMs` is the chain's total, so only a hook's own limit fires. */
export function composeHooks(...list: Array<AgentHooks | undefined>): AgentHooks | undefined {
  const active = list.filter((h): h is AgentHooks => Boolean(h))
  if (active.length === 0) return undefined
  if (active.length === 1) return active[0]

  const limitOf = (h: AgentHooks) => (typeof h.timeoutMs === 'number' && Number.isFinite(h.timeoutMs) && h.timeoutMs > 0 ? h.timeoutMs : DEFAULT_HOOK_TIMEOUT_MS)
  // Each hook bounded by its own limit.
  const bounded = <C, R>(h: AgentHooks, fn: ((ctx: C) => R) | undefined, what: string) =>
    fn ? { ms: limitOf(h), fn: (ctx: C) => withTimeout(() => fn(ctx), limitOf(h), what) } : undefined
  const beforeFns = active.map((h) => bounded(h, h.beforeToolCall, 'beforeToolCall')).filter((f) => f !== undefined)
  const afterFns = active.map((h) => bounded(h, h.afterToolCall, 'afterToolCall')).filter((f) => f !== undefined)
  const replyFns = active.map((h) => bounded(h, h.beforeReply, 'beforeReply')).filter((f) => f !== undefined)
  const reqFns = active.map((h) => h.onApprovalRequested).filter((f): f is NonNullable<AgentHooks['onApprovalRequested']> => Boolean(f))
  const resFns = active.map((h) => h.onApprovalResolved).filter((f): f is NonNullable<AgentHooks['onApprovalResolved']> => Boolean(f))
  const doneFns = active.map((h) => h.onRunComplete).filter((f): f is NonNullable<AgentHooks['onRunComplete']> => Boolean(f))
  const total = (fns: Array<{ ms: number }>) => fns.reduce((sum, f) => sum + f.ms, 0)
  // Notification handlers: each on its own, its failure logged, not passed on.
  const each = async <C>(fns: Array<(ctx: C) => unknown>, ctx: C, what: string) => {
    await Promise.all(
      fns.map(async (fn) => {
        try {
          await withTimeout(() => fn(ctx), DEFAULT_HOOK_TIMEOUT_MS, what)
        } catch (err) {
          console.error(`[loopengine] hooks.${what} failed:`, err)
        }
      }),
    )
  }

  return {
    timeoutMs: Math.max(total(beforeFns), total(afterFns), total(replyFns)) + 1_000,
    ...(beforeFns.length
      ? {
          async beforeToolCall(ctx) {
            let currentArgs = ctx.args
            let asked = false
            let askReason: string | undefined
            for (const { fn } of beforeFns) {
              const out = await fn({ ...ctx, args: currentArgs })
              if (out?.args !== undefined) {
                if (typeof out.args !== 'object' || out.args === null || Array.isArray(out.args)) {
                  return { action: 'deny', reason: "beforeToolCall hook returned arguments that aren't an object" }
                }
                currentArgs = out.args
              }
              if (out?.action === 'deny') {
                return { action: 'deny', args: currentArgs, ...(out.reason ? { reason: out.reason } : {}) }
              }
              if (out?.action === 'ask') {
                asked = true
                if (out.reason) askReason = out.reason
              }
            }
            if (asked) {
              return { action: 'ask', args: currentArgs, ...(askReason ? { reason: askReason } : {}) }
            }
            return currentArgs !== ctx.args ? { action: 'continue', args: currentArgs } : undefined
          },
        }
      : {}),
    ...(afterFns.length
      ? {
          async afterToolCall(ctx) {
            let currentResult = ctx.result
            let changed = false
            for (const { fn } of afterFns) {
              const out = await fn({ ...ctx, result: currentResult })
              if (out && 'result' in out && out.result !== undefined) {
                currentResult = out.result
                changed = true
              }
            }
            return changed ? { result: currentResult } : undefined
          },
        }
      : {}),
    // beforeReply chains too, each check reading the text the one before
    // it left; a block stops the chain.
    ...(replyFns.length
      ? {
          async beforeReply(ctx) {
            let text = ctx.text
            const reasons: string[] = []
            for (const { fn } of replyFns) {
              const out = await fn({ ...ctx, text })
              if (!out || !out.action || out.action === 'allow') continue
              if (out.action === 'block') return { action: 'block' as const, ...(out.text !== undefined ? { text: out.text } : {}), ...(out.reason ? { reason: out.reason } : {}) }
              if (typeof out.text !== 'string') return { action: 'block' as const, reason: 'beforeReply hook rewrote the reply without new text' }
              text = out.text
              if (out.reason) reasons.push(out.reason)
            }
            return text !== ctx.text ? { action: 'rewrite' as const, text, ...(reasons.length ? { reason: reasons.join('; ') } : {}) } : undefined
          },
        }
      : {}),
    ...(reqFns.length
      ? {
          async onApprovalRequested(ctx) {
            await each(reqFns, ctx, 'onApprovalRequested')
          },
        }
      : {}),
    ...(resFns.length
      ? {
          async onApprovalResolved(ctx) {
            await each(resFns, ctx, 'onApprovalResolved')
          },
        }
      : {}),
    ...(doneFns.length
      ? {
          async onRunComplete(ctx) {
            await each(doneFns, ctx, 'onRunComplete')
          },
        }
      : {}),
  }
}

/** Runs hooks.beforeToolCall, if there is one. Fails closed: a hook that
 * throws, times out or answers with something that isn't arguments
 * denies the call. */
export async function runBeforeToolCall(hooks: AgentHooks | undefined, ctx: BeforeToolCallHookContext): Promise<BeforeHookOutcome> {
  if (!hooks?.beforeToolCall) return { action: 'continue', args: ctx.args }
  const before = hooks.beforeToolCall
  try {
    const result = await withTimeout(() => before(ctx), hooks.timeoutMs ?? DEFAULT_HOOK_TIMEOUT_MS, 'beforeToolCall')
    if (result?.args !== undefined && (typeof result.args !== 'object' || result.args === null || Array.isArray(result.args))) {
      return { action: 'deny', reason: 'beforeToolCall hook returned arguments that aren\'t an object' }
    }
    const args = result?.args ?? ctx.args
    if (result?.action === 'deny') return { action: 'deny', reason: result.reason || 'denied by beforeToolCall hook' }
    if (result?.action === 'ask') return { action: 'ask', args, reason: result.reason || 'escalated to approval by beforeToolCall hook' }
    return { action: 'continue', args }
  } catch (err) {
    console.error(`[loopengine] hooks.beforeToolCall failed for '${ctx.tool}':`, err)
    return { action: 'deny', reason: `beforeToolCall hook error: ${err instanceof Error ? err.message : String(err)}` }
  }
}

/** What the model is told when an afterToolCall hook fails: the call
 * itself ran (it isn't an error, so the model won't run it again), but
 * its result isn't shown, since the hook may have been there to redact it. */
export const RESULT_WITHHELD = 'The call ran, but its result is withheld: the afterToolCall hook that checks results failed. Don\'t run it again; say that the result couldn\'t be shown.'

/** Runs hooks.afterToolCall, if there is one, and gives the value the
 * model should see. A hook that throws or times out withholds the result
 * (see RESULT_WITHHELD) rather than passing it through unredacted. */
export async function runAfterToolCall(hooks: AgentHooks | undefined, ctx: AfterToolCallHookContext): Promise<{ value: unknown; withheld?: boolean }> {
  if (!hooks?.afterToolCall) return { value: ctx.result }
  const after = hooks.afterToolCall
  try {
    const result = await withTimeout(() => after(ctx), hooks.timeoutMs ?? DEFAULT_HOOK_TIMEOUT_MS, 'afterToolCall')
    return { value: result && 'result' in result && result.result !== undefined ? result.result : ctx.result }
  } catch (err) {
    console.error(`[loopengine] hooks.afterToolCall failed for '${ctx.tool}':`, err)
    return { value: RESULT_WITHHELD, withheld: true }
  }
}

/** JSON.stringify that never throws: a BigInt becomes its digits, a
 * object that contains itself "[Circular]". A tool (or a hook) returning one of those
 * must not turn a call that already ran into one that "failed". */
export function safeJson(value: unknown): string {
  try {
    const text = JSON.stringify(value)
    if (text !== undefined) return text
  } catch {
    // A BigInt or a cycle: try again, replacing them.
  }
  try {
    const text = JSON.stringify(plain(value, []))
    return text === undefined ? String(value) : text
  } catch {
    return String(value)
  }
}

/** A copy JSON.stringify can take: a BigInt as its digits, and an object
 * that contains itself (one of its own ancestors, not merely one seen
 * before elsewhere) as "[Circular]". */
function plain(value: unknown, ancestors: object[]): unknown {
  if (typeof value === 'bigint') return value.toString()
  if (typeof value !== 'object' || value === null) return value
  if (ancestors.includes(value)) return '[Circular]'
  const withJson = value as { toJSON?: () => unknown }
  if (typeof withJson.toJSON === 'function') return plain(withJson.toJSON(), ancestors)
  const inside = [...ancestors, value]
  if (Array.isArray(value)) return value.map((v) => plain(v, inside))
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value)) out[k] = plain(v, inside)
  return out
}

// ---------- Idempotency ----------

/** ToolContext.idempotencyKey for one call: from the agent, its session
 * and the model's own id for the call, which a durable approval keeps, so
 * it's the same when the call runs after an approval or a restart. */
export function idempotencyKeyFor(agent: string, sessionId: string | undefined, toolUseId: string): string {
  return `le_${createHash('sha256').update(`${agent}\u0000${sessionId ?? ''}\u0000${toolUseId}`).digest('hex').slice(0, 40)}`
}
