/**
 * Pure, side-effect-free guard functions for the benchmark collector.
 *
 * Extracted from collect-control-pairs.ts so they can be unit-tested without
 * importing the full collector (which calls process.exit and makes HTTP calls).
 *
 * Four independent concerns:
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
 *
 *   4. evaluatePilotGate — 3-fixture pilot wave quality gate.
 *      Runs before the full 45-fixture batch.  Aborts if pilot fixtures show
 *      provider degradation, model attribution failure, or sustained 429 storms.
 *      Prevents wasting quota on a fundamentally broken collection session.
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

// ─── Pilot wave quality gate ──────────────────────────────────────────────────

/**
 * A summary of one fixture's outcome from the pilot wave.
 * Built by the collector from the written output file after the pilot tasks run.
 */
export interface PilotWaveRun {
  /** Fixture id (e.g. "car-01", "eth-03"). */
  fixture_id: string;
  /** Whether the first controlled RESONANCE run was valid (valid=true in output). */
  controlled_valid: boolean;
  /** publication_state of the first controlled run (e.g. "certified", "withheld", "failed"). */
  controlled_publication_state: string | null;
  /**
   * pair_mode field of the output file.
   * "invalid_model_attribution" signals that session data could not be attributed
   * to a concrete model — indicates model attribution tracking is broken.
   */
  pair_mode: string;
  /**
   * Whether the raw arm hit a 429 / rate-limit error for this fixture.
   * Detected by inspecting raw_runs[*].collection_error for HTTP 429 or
   * rate-limit error patterns.
   */
  had_429_in_raw: boolean;
}

/** Result returned by evaluatePilotGate. */
export interface PilotGateResult {
  /** true = proceed to main batch; false = abort. */
  pass: boolean;
  /** Human-readable reason for failure (undefined when pass=true). */
  reason?: string;
  /** Per-fixture issues detected during evaluation (empty when pass=true). */
  issues: string[];
  /** The runs that were evaluated. */
  runs: PilotWaveRun[];
}

/**
 * Evaluate the 3-fixture pilot wave before the main benchmark batch.
 *
 * PASS conditions (all must hold):
 *   - No controlled run produced publication_state === "failed".
 *   - Not ALL runs show pair_mode === "invalid_model_attribution".
 *   - Fewer than 2 raw arms hit 429 (i.e., local provider key is usable).
 *   - runTimeState.capacityExceeded is false (projection hasn't already halted).
 *
 * "withheld" and "certified" controlled runs are both acceptable — withheld is
 * legitimate RESONANCE behaviour, not a failure.
 *
 * @param runs          Results from the pilot fixtures (typically 3).
 * @param runTimeState  Live RunTimeState — checked for capacityExceeded.
 */
export function evaluatePilotGate(
  runs: PilotWaveRun[],
  runTimeState: RunTimeState,
): PilotGateResult {
  const issues: string[] = [];

  let pubFailedCount = 0;
  let invalidAttrCount = 0;
  let rawRateLimitedCount = 0;

  for (const run of runs) {
    const pub = run.controlled_publication_state ?? "";

    if (pub === "failed" || pub.startsWith("failed")) {
      pubFailedCount++;
      issues.push(`${run.fixture_id}: controlled run pub=failed — provider or session failure`);
    }

    if (!run.controlled_valid && !pub.includes("withheld") && pub !== "failed" && pub !== "") {
      issues.push(`${run.fixture_id}: controlled run invalid with unexpected pub="${pub}"`);
    }

    if (run.pair_mode === "invalid_model_attribution") {
      invalidAttrCount++;
    }

    if (run.had_429_in_raw) {
      rawRateLimitedCount++;
      issues.push(`${run.fixture_id}: raw arm hit 429 — local provider key rate-limited`);
    }
  }

  // Gate #1 — Any pub=failed → provider is degraded, abort.
  if (pubFailedCount > 0) {
    return {
      pass: false,
      reason: `${pubFailedCount}/${runs.length} pilot controlled run(s) produced pub=failed — provider appears degraded`,
      issues,
      runs,
    };
  }

  // Gate #2 — All runs show invalid_model_attribution → attribution tracking broken.
  if (runs.length > 0 && invalidAttrCount === runs.length) {
    return {
      pass: false,
      reason: `All ${runs.length} pilot run(s) show invalid_model_attribution — model attribution tracking is broken`,
      issues,
      runs,
    };
  }

  // Gate #3 — 2+ raw arms hit 429 → local provider key can't sustain 45-fixture raw calls.
  if (rawRateLimitedCount >= 2) {
    return {
      pass: false,
      reason: `${rawRateLimitedCount}/${runs.length} pilot raw arm(s) hit 429 — local provider key is rate-limited; run --smoke to verify`,
      issues,
      runs,
    };
  }

  // Gate #4 — Runtime projection already exceeded the halt threshold during pilot.
  if (runTimeState.capacityExceeded) {
    return {
      pass: false,
      reason: `Runtime projection exceeded ${PROJECTION_HALT_MINUTES} min during the pilot wave — insufficient provider capacity`,
      issues,
      runs,
    };
  }

  return { pass: true, issues: [], runs };
}
