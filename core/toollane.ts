// Formerly the standalone `toollane` package — folded in here for the
// same reason mcpplug.ts was: no consumer besides loopengine itself ever
// actually materialized, so the separate-package/portable-to-any-host
// framing was aspirational rather than realized. A concurrency-safety-
// aware scheduler for a batch of already-approved tool calls: consecutive
// safety-declared calls run together in a parallel lane, anything else
// gets its own solo lane, order preserved, one failure isolated to its
// own slot rather than rejecting the whole batch.

/** A tool call is just a callable with identity — this module doesn't
 * know or care what a "tool" is beyond that. `execute` gets a signal that
 * fires when the call times out or the run is stopped, for a tool that
 * can stop early (a fetch it can cancel); one that can't is abandoned,
 * not awaited. */
export interface ToolCall {
  id: string
  name: string
  execute: (signal: AbortSignal) => Promise<unknown>
  /** Give up on it after this long: it fails with a ToolTimeoutError. */
  timeoutMs?: number
}

/** A call that ran longer than its timeoutMs. */
export class ToolTimeoutError extends Error {
  constructor(name: string, ms: number) {
    super(`${name} timed out after ${Math.round(ms / 1000)}s`)
    this.name = 'ToolTimeoutError'
  }
}

/** The run was stopped while the call was running. */
export class ToolStoppedError extends Error {
  constructor() {
    super('the run was stopped')
    this.name = 'ToolStoppedError'
  }
}

/** Host-provided: does this specific call belong in a parallel lane?
 * Mirrors Claude Code's own isReadOnly()/isConcurrencySafe() per-tool
 * declarations. */
export type SafetyClassifier = (call: ToolCall) => boolean

export interface Lane {
  mode: 'parallel' | 'solo'
  calls: ToolCall[]
}

export interface LaneResult {
  id: string
  name: string
  status: 'fulfilled' | 'rejected'
  value?: unknown
  error?: unknown
}

/** Groups a batch of tool calls into lanes: consecutive safety-declared
 * calls merge into one parallel lane; anything else gets its own solo
 * lane. Batch order is preserved across lanes — this never reorders
 * calls, only decides what runs together. */
export function buildLanes(calls: ToolCall[], isSafe: SafetyClassifier): Lane[] {
  const lanes: Lane[] = []

  for (const call of calls) {
    const safe = isSafe(call)
    const lastLane = lanes.at(-1)

    if (safe && lastLane?.mode === 'parallel') {
      lastLane.calls.push(call)
      continue
    }

    lanes.push({ mode: safe ? 'parallel' : 'solo', calls: [call] })
  }

  return lanes
}

async function runCall(call: ToolCall, stop?: AbortSignal): Promise<LaneResult> {
  const own = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const onStop = () => own.abort(new ToolStoppedError())
  try {
    if (stop?.aborted) throw new ToolStoppedError()
    stop?.addEventListener('abort', onStop, { once: true })
    const value = await new Promise<unknown>((resolve, reject) => {
      own.signal.addEventListener('abort', () => reject(own.signal.reason), { once: true })
      if (call.timeoutMs) timer = setTimeout(() => own.abort(new ToolTimeoutError(call.name, call.timeoutMs!)), call.timeoutMs)
      call.execute(own.signal).then(resolve, reject)
    })
    return { id: call.id, name: call.name, status: 'fulfilled', value }
  } catch (error) {
    return { id: call.id, name: call.name, status: 'rejected', error }
  } finally {
    clearTimeout(timer)
    stop?.removeEventListener('abort', onStop)
  }
}

/** Runs lanes in order; calls within a parallel lane run concurrently,
 * and each lane's results are yielded as its calls finish (the fastest
 * first, not held back by the slowest), so a caller can report each one
 * at once. Every call resolves to a LaneResult regardless of success or
 * failure — one call throwing never rejects the batch, it just carries
 * the error in its own slot. A caller that needs the calls' own order
 * puts them back in it by id. */
export async function* runLanes(lanes: Lane[], stop?: AbortSignal): AsyncGenerator<LaneResult> {
  for (const lane of lanes) {
    if (lane.mode === 'solo') {
      const call = lane.calls[0]
      if (call) yield await runCall(call, stop)
      continue
    }

    const running = new Map(lane.calls.map((call, i) => [i, runCall(call, stop).then((result) => ({ i, result }))]))
    while (running.size) {
      const { i, result } = await Promise.race(running.values())
      running.delete(i)
      yield result
    }
  }
}

export interface ToolLaneOptions {
  isSafe: SafetyClassifier
}

/** Ties classification, scheduling, and execution together: given a
 * batch of approved tool calls, decide a safe execution plan and run
 * it, streaming each call's result as it completes. */
export class ToolLane {
  private readonly isSafe: SafetyClassifier

  constructor(options: ToolLaneOptions) {
    this.isSafe = options.isSafe
  }

  /** Read-only — returns the lane plan without executing anything. */
  plan(calls: ToolCall[]): Lane[] {
    return buildLanes(calls, this.isSafe)
  }

  /** Builds the plan and executes it. `stop`: the run's signal; when it
   * fires, calls still running fail with ToolStoppedError. */
  async *run(calls: ToolCall[], stop?: AbortSignal): AsyncGenerator<LaneResult> {
    yield* runLanes(this.plan(calls), stop)
  }
}
