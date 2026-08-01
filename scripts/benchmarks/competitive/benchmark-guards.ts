/**
 * Pure, side-effect-free guard functions for the benchmark collector.
 *
 * Extracted from collect-control-pairs.ts so they can be unit-tested without
 * importing the full collector (which calls process.exit and makes HTTP calls).
 *
 * Three independent concerns:
 *
 *   1. withRawCallBackpressure — adaptive backpressure for raw model calls.
 *      Three consecutive 429s within a 60-second window trigger a 30-second
 *      back-off delay before the next raw call.  Prevents the three concurrent
 *      fixture slots from bursting the local provider key when they all start
 *      a raw call simultaneously.
 *
 *   2. recordFixtureCompletion — runtime projection guard.
 *      After at least 6 fixture completions (two full batches), projects the
 *      total wall-clock runtime and warns or halts if it exceeds the target.
 *      "Halted" means the caller sets providerAborted=true so no more fixtures
 *      are started, and the report is printed to stderr.
 *
 *   3. runConcurrentArms — concurrent arm executor.
 *      Runs raw and controlled fixture arms concurrently via Promise.all.
 *      The raw call (~15-30 s) and the controlled RESONANCE session (~5 min)
 *      are independent; pipelining them removes raw from the critical path
 *      entirely, saving ~30 s × 15 slot-cycles ≈ 7.5 min on a 45-fixture run.
 */

// ─── Raw-call adaptive backpressure ──────────────────────────────────────────

export interface RawRateState {
  consecutive429s: number;
  windowStartMs: number;
  backoffUntilMs: number;
}

export function createRawRateState(now = Date.now()): RawRateState {
  return { consecutive429s: 0, windowStartMs: now, backoffUntilMs: 0 };
}

/** Seconds in the counting window before the 429 counter resets. */
export const RAW_BACKPRESSURE_WINDOW_MS = 60_000;
/** Number of consecutive 429s within the window that triggers a back-off. */
export const RAW_BACKPRESSURE_THRESHOLD = 3;
/** How long to wait after hitting the threshold before the next raw call. */
export const RAW_BACKPRESSURE_DELAY_MS = 30_000;

function _is429Error(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes("429")
    || /too many requests/i.test(msg)
    || /rate.?limit/i.test(msg)
    || msg.includes("rate_limited");
}

/**
 * Wraps a raw model call with adaptive backpressure.
 *
 * - Before calling fn(): if we are currently in a back-off window, waits out
 *   the remaining delay (calls `onBackoff` with the wait duration for logging).
 * - After fn() succeeds: resets the consecutive-429 counter.
 * - After fn() throws a 429: increments the counter; if it reaches the threshold
 *   sets backoffUntilMs = now + RAW_BACKPRESSURE_DELAY_MS.
 *
 * The state object is mutated in-place so the caller retains a live reference.
 * Pass `nowFn` in tests to control the clock without actual sleeps.
 */
export async function withRawCallBackpressure<T>(
  state: RawRateState,
  fn: () => Promise<T>,
  options?: {
    onBackoff?: (waitMs: number) => void;
    nowFn?: () => number;
    sleepFn?: (ms: number) => Promise<void>;
  },
): Promise<T> {
  const now = options?.nowFn ?? Date.now;
  const sleep = options?.sleepFn ?? ((ms: number) => new Promise<void>(res => setTimeout(res, ms)));

  const remaining = state.backoffUntilMs - now();
  if (remaining > 0) {
    options?.onBackoff?.(remaining);
    await sleep(remaining);
  }

  try {
    const result = await fn();
    state.consecutive429s = 0;  // success resets the counter
    return result;
  } catch (err: unknown) {
    if (_is429Error(err)) {
      const t = now();
      if (t - state.windowStartMs > RAW_BACKPRESSURE_WINDOW_MS) {
        // New window — reset and start counting from 1
        state.consecutive429s = 1;
        state.windowStartMs = t;
      } else {
        state.consecutive429s++;
      }
      if (state.consecutive429s >= RAW_BACKPRESSURE_THRESHOLD) {
        state.backoffUntilMs = now() + RAW_BACKPRESSURE_DELAY_MS;
      }
    }
    throw err;
  }
}

// ─── Runtime projection guard ─────────────────────────────────────────────────

export interface RunTimeState {
  runStartMs: number;
  completedFixtures: number;
  totalFixtures: number;
  /** Non-zero once we have warned; stores the projected-minutes value at warn time. */
  projectionWarnedMin: number;
  capacityExceeded: boolean;
  fixtureDurationsMs: number[];
}

export function createRunTimeState(totalFixtures: number, now = Date.now()): RunTimeState {
  return {
    runStartMs: now,
    completedFixtures: 0,
    totalFixtures,
    projectionWarnedMin: 0,
    capacityExceeded: false,
    fixtureDurationsMs: [],
  };
}

/** Projection only meaningful after this many completions (needs ≥2 full concurrency batches). */
export const PROJECTION_MIN_SAMPLES = 6;
/** Warn (but continue) if projected total exceeds this many minutes. */
export const PROJECTION_WARN_MINUTES = 90;
/** Halt (set providerAborted) if projected total exceeds this many minutes. */
export const PROJECTION_HALT_MINUTES = 120;

export interface ProjectionResult {
  projectedMinutes: number;
  avgFixtureSec: number;
  warned: boolean;   // true on the first time warned
  halted: boolean;   // true on the first time halted
}

/**
 * Record a completed fixture and update the runtime projection.
 *
 * @param state       Mutable RunTimeState — updated in-place.
 * @param fixtureMs   Wall-clock duration of the completed fixture (ms).
 * @param concurrency Number of concurrent fixture slots in this run.
 * @param health      Mutable health state — sets providerAborted=true when halting.
 * @param nowFn       Injectable clock for tests (defaults to Date.now).
 */
export function recordFixtureCompletion(
  state: RunTimeState,
  fixtureMs: number,
  concurrency: number,
  health: { providerAborted: boolean },
  nowFn = Date.now,
): ProjectionResult {
  state.fixtureDurationsMs.push(fixtureMs);
  state.completedFixtures++;

  if (state.completedFixtures < PROJECTION_MIN_SAMPLES) {
    return { projectedMinutes: 0, avgFixtureSec: 0, warned: false, halted: false };
  }

  const elapsed = nowFn() - state.runStartMs;
  // Correct projection formula:
  //   projectedTotal = elapsed × (totalFixtures / completedFixtures)
  //
  // Derivation: elapsed is wall-clock time with C concurrent workers.
  // Each worker processed completedFixtures/C fixtures.
  // Per-worker rate = elapsed / (completedFixtures/C).
  // Remaining wall time = (total - completed) × elapsed / (completedFixtures/C) / C
  //                     = (total - completed) × elapsed / completedFixtures.
  // Total projected    = elapsed + remaining = elapsed × total / completed.
  //
  // Concurrency is already baked into elapsed — do NOT divide by it again.
  const projectedWallMs = (elapsed * state.totalFixtures) / state.completedFixtures;
  const projectedMin = Math.round(projectedWallMs / 60_000);
  // Per-slot average (what the user sees as "session duration"):
  // each slot handled completedFixtures/C fixtures in elapsed ms.
  const avgSec = Math.round((elapsed * concurrency) / state.completedFixtures / 1000);

  let warned = false;
  let halted = false;

  if (!state.projectionWarnedMin && projectedWallMs > PROJECTION_WARN_MINUTES * 60_000) {
    state.projectionWarnedMin = projectedMin;
    warned = true;
  }

  if (!state.capacityExceeded && projectedWallMs > PROJECTION_HALT_MINUTES * 60_000) {
    state.capacityExceeded = true;
    health.providerAborted = true;
    halted = true;
  }

  return { projectedMinutes: projectedMin, avgFixtureSec: avgSec, warned, halted };
}

// ─── Concurrent arm executor ──────────────────────────────────────────────────

/**
 * Run raw and controlled fixture arms concurrently.
 *
 * Both arms are independent:
 *   - Raw arm: direct provider API call (~15-30 s).
 *   - Controlled arm: full RESONANCE session via HTTP (~4-8 min).
 *
 * Running them with Promise.all removes raw from the critical path.
 * Total slot time ≈ max(raw, controlled) instead of raw + controlled.
 *
 * The raw arm uses BACKGROUND workload class internally (set in callRawBenchmarkModel),
 * so it yields priority to the production server's controlled session phases under
 * the local provider concurrency caps — it cannot starve the real session work.
 */
export async function runConcurrentArms<R, C>(
  rawFn: () => Promise<R>,
  controlledFn: () => Promise<C>,
): Promise<[R, C]> {
  return Promise.all([rawFn(), controlledFn()]);
}
