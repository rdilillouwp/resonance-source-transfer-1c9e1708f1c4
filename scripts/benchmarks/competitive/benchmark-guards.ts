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
/**
 * Warn (but continue) if projected total exceeds this many minutes.
 * With 45 dev fixtures, concurrency=3, and ~700 s/fixture (production deep-route sessions),
 * the expected wall time is ~175 min.  Set the warn threshold above that so normal runs
 * do not trigger a false alarm.  Only genuinely slow runs (avg > 12 min/fixture) warn.
 */
export const PROJECTION_WARN_MINUTES = 180;
/**
 * Reference constant for the projection ceiling that was historically used as a hard abort.
 * INFORMATIONAL ONLY — projection never aborts a valid official run.
 * Only genuine provider failures (consecutive pub=failed) may abort collection.
 * Exported so downstream callers and tests can reference the value without hard-coding it.
 */
export const PROJECTION_HALT_MINUTES = 360;

export interface ProjectionResult {
  projectedMinutes: number;
  avgFixtureSec: number;
  warned: boolean;   // true on the first time warned
  halted: boolean;   // true on the first time halted
}

/**
 * Record a completed fixture and update the runtime projection.
 *
 * Projection is INFORMATIONAL ONLY — it never aborts a valid official run.
 * The `halted` field is always false; only genuine provider failures
 * (consecutive pub=failed) may abort collection via the health state.
 *
 * @param state       Mutable RunTimeState — updated in-place.
 * @param fixtureMs   Wall-clock duration of the completed fixture (ms).
 * @param concurrency Number of concurrent fixture slots in this run.
 * @param health      Mutable health state — projection no longer writes this.
 *                    Retained for API compatibility; callers may still inspect it.
 * @param nowFn       Injectable clock for tests (defaults to Date.now).
 */
export function recordFixtureCompletion(
  state: RunTimeState,
  fixtureMs: number,
  concurrency: number,
  health: { providerAborted: boolean },  // projection no longer sets this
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

  if (!state.projectionWarnedMin && projectedWallMs > PROJECTION_WARN_MINUTES * 60_000) {
    state.projectionWarnedMin = projectedMin;
    warned = true;
  }

  // PROJECTION ABORT REMOVED: projection is informational only.
  // Even if projectedWallMs exceeds PROJECTION_HALT_MINUTES × 60_000, the run
  // continues. `health.providerAborted` and `state.capacityExceeded` are never
  // set here — only genuine provider failures (consecutive pub=failed) abort.
  // `halted` is always false; callers must not branch on it for abort decisions.

  return { projectedMinutes: projectedMin, avgFixtureSec: avgSec, warned, halted: false };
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
  /**
   * D1 fix: collector state at end of collection.
   * "timeout" indicates the session timed out without producing any output.
   * "error" indicates a non-timeout collection error.
   * "ok" or absent means normal completion.
   */
  collector_state?: "ok" | "timeout" | "error";
  /**
   * Byte length of the delivered answer body.
   * 0 or absent when no delivery body was produced (withheld / failed / sentinel).
   */
  output_length?: number | null;
  /**
   * True when the delivered body is the canned withhold sentinel.
   * Set by the collector when the answer starts with the canonical canned lead.
   */
  is_canned_withhold?: boolean | null;
  /**
   * True when the session reached a terminal state before collection ended.
   * False or absent when the session was still in_progress at collection timeout.
   */
  terminal_resolved?: boolean | null;
}

/** Result returned by evaluatePilotGate. */
export interface PilotGateResult {
  /** true = proceed to main batch; false = abort. */
  pass: boolean;
  /** Human-readable reason for failure (undefined when pass=true). */
  reason?: string;
  /** Structured blocker code for the primary failure reason (undefined when pass=true). */
  blockedBy?: string;
  /** Per-fixture issues detected during evaluation (empty when pass=true). */
  issues: string[];
  /** The runs that were evaluated. */
  runs: PilotWaveRun[];
}

/**
 * Evaluate the 3-fixture pilot wave before the main benchmark batch.
 *
 * PASS conditions (all must hold):
 *   - No controlled run produced a null/empty publication_state (session timeout or crash).
 *   - No controlled run produced publication_state === "failed".
 *   - Not ALL runs show pair_mode === "invalid_model_attribution".
 *   - Fewer than 2 raw arms hit 429 (i.e., local provider key is usable).
 *
 * "withheld" and "certified" controlled runs are both acceptable — withheld is
 * legitimate RESONANCE behaviour, not a failure.
 *
 * Runtime projection is NEVER a gate condition — it is informational only.
 * Only genuine provider failures (pub=failed, attribution broken, or raw 429 storm)
 * abort the pilot.
 *
 * @param runs  Results from the pilot fixtures (typically 3).
 */
export function evaluatePilotGate(
  runs: PilotWaveRun[],
): PilotGateResult {
  const issues: string[] = [];

  // ── Strict product-readiness gate ──────────────────────────────────────────
  //
  // ALL pilot controlled runs must produce a valid, non-withheld deliverable.
  // "withheld" is not an acceptable product outcome in a readiness pilot — it
  // indicates the runtime failed to construct a delivery-grade answer, which is
  // exactly the failure class this pilot is designed to detect. Only the four
  // existing infrastructure gates (null pub, pub=failed, attribution broken, raw
  // 429 storm) run AFTER this gate.
  //
  // This gate fires when ANY run shows:
  //   • controlled_valid !== true
  //   • publication_state null, empty, "withheld", or "failed"
  //   • collector timed out or errored
  //   • output body is empty or zero-length
  //   • output body is the canned withhold sentinel
  //   • session never reached a terminal state before collection ended
  const _invalidRun = runs.find(run => {
    const pub = run.controlled_publication_state ?? null;
    const collector = run.collector_state ?? null;
    return (
      run.controlled_valid !== true ||
      pub === null ||
      pub === "" ||
      pub === "withheld" ||
      pub.startsWith("withheld") ||
      pub === "failed" ||
      pub.startsWith("failed") ||
      collector === "timeout" ||
      collector === "error" ||
      (typeof run.output_length === "number" && run.output_length === 0) ||
      run.is_canned_withhold === true ||
      run.terminal_resolved === false
    );
  });
  if (_invalidRun) {
    const _pub = _invalidRun.controlled_publication_state ?? "null";
    const _collector = _invalidRun.collector_state ?? "ok";
    const _reason =
      _invalidRun.is_canned_withhold === true
        ? "delivered body is canned withhold sentinel"
        : _invalidRun.terminal_resolved === false
        ? "session did not reach terminal state before collection ended"
        : (_pub === "withheld" || (_pub !== null && _pub.startsWith("withheld")))
        ? "controlled run was withheld — runtime failed to produce a delivery-grade answer"
        : _invalidRun.controlled_valid !== true
        ? `controlled run invalid (pub=${_pub}, collector=${_collector})`
        : `controlled run not delivery-valid (pub=${_pub})`;
    return {
      pass: false,
      reason: `Pilot readiness gate failed for fixture "${_invalidRun.fixture_id}": ${_reason}`,
      blockedBy: "controlled_run_not_delivery_valid",
      issues: [`${_invalidRun.fixture_id}: ${_reason}`],
      runs,
    };
  }

  let nullPubStateCount = 0;
  let pubFailedCount = 0;
  let invalidAttrCount = 0;
  let rawRateLimitedCount = 0;

  for (const run of runs) {
    const pub = run.controlled_publication_state ?? "";

    // D1 fix — Gate 0: null or empty publication_state when the run is not valid means
    // the session produced no terminal outcome (timeout, watchdog termination, or crash).
    // collector_state==="timeout"|"error" is an explicit signal from the collector.
    const isCollectorFailure =
      run.collector_state === "timeout" || run.collector_state === "error";
    const isNullPubState = run.controlled_publication_state === null || pub === "";
    if (!run.controlled_valid && (isNullPubState || isCollectorFailure)) {
      nullPubStateCount++;
      const reason = isCollectorFailure
        ? `collector_state=${run.collector_state}`
        : `pub=null/empty`;
      issues.push(
        `${run.fixture_id}: controlled run produced no terminal outcome (${reason}) — session timed out or crashed`,
      );
    }

    if (pub === "failed" || pub.startsWith("failed")) {
      pubFailedCount++;
      issues.push(`${run.fixture_id}: controlled run pub=failed — provider or session failure`);
    }

    if (!run.controlled_valid && !pub.includes("withheld") && pub !== "failed" && pub !== "" && run.controlled_publication_state !== null && !isCollectorFailure) {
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

  // Gate #0 — Any run produced no terminal outcome (null pub state or collector timeout/error).
  // This catches the session-2986 class of failure: a timed-out session with publication_state=null
  // that slipped through the previous 3 gates because null is neither "failed" nor "withheld".
  if (nullPubStateCount > 0) {
    return {
      pass: false,
      reason: `${nullPubStateCount}/${runs.length} pilot controlled run(s) produced no terminal outcome (publication_state=null or collector timeout/error) — session stall or executor crash`,
      issues,
      runs,
    };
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

  // Gate #2 — All runs show invalid_model_attribution → no phase_passed events.
  // Sub-classify: when all runs are also publication_state=withheld the cause
  // is almost certainly budget-preflight early termination (zero phases ran),
  // not an attribution parser or endpoint bug. The message distinguishes these
  // two very different root causes so operators debug the right thing.
  if (runs.length > 0 && invalidAttrCount === runs.length) {
    const allWithheld = runs.every(r =>
      (r.controlled_publication_state ?? "").includes("withheld"),
    );
    const reason = allWithheld
      ? `All ${runs.length} pilot run(s) were withheld with zero phases executed — ` +
        `budget preflight likely terminated sessions before phase 1 ` +
        `(check for shadow-route PAR-cap contamination or DG budget mismatch)`
      : `All ${runs.length} pilot run(s) show invalid_model_attribution — ` +
        `no phase_passed audit events recorded; check attribution endpoint and session routing`;
    return { pass: false, reason, issues, runs };
  }

  // Gate #3 — 2+ raw arms hit 429 → local provider key can't sustain the full run.
  if (rawRateLimitedCount >= 2) {
    return {
      pass: false,
      reason: `${rawRateLimitedCount}/${runs.length} pilot raw arm(s) hit 429 — local provider key is rate-limited; run --smoke to verify`,
      issues,
      runs,
    };
  }

  // Gate #4 REMOVED: runtime projection is informational only and never aborts a run.

  return { pass: true, issues: [], runs };
}
