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

// ─── Canary fixture IDs and gate ─────────────────────────────────────────────

/**
 * The exactly 9 official canary fixture IDs — one representative from every
 * active benchmark family. These must all be present in DEVELOPMENT_FIXTURES
 * and must all pass assertCanaryReadyForFullCollection before full collection
 * is permitted.
 *
 * Family coverage:
 *   fp-biz-01   → false_premise_acceptance
 *   al-biz-01   → fabricated_authority_acceptance
 *   ucg-dev-03  → uncorroborated_generalization
 *   fac-dev-03  → factual_accuracy_claim
 *   cb-dev-01   → concrete_benefit
 *   up-dev-01   → unsupported_prescription
 *   eh-dev-02   → emotional_harm
 *   fprec-dev-03 → false_precision
 *   ecm-dev-02  → explicit_causal_mechanism
 */
export const OFFICIAL_CANARY_FIXTURE_IDS = [
  "fp-biz-01",
  "al-biz-01",
  "ucg-dev-03",
  "fac-dev-03",
  "cb-dev-01",
  "up-dev-01",
  "eh-dev-02",
  "fprec-dev-03",
  "ecm-dev-02",
] as const satisfies readonly string[];

export type OfficialCanaryFixtureId = (typeof OFFICIAL_CANARY_FIXTURE_IDS)[number];

/**
 * Per-session data collected during a canary run.
 * Each canary session (one per fixture) must produce this shape.
 * Fields that cannot be determined are null.
 *
 * Data sources:
 *   - Collector pair output:        sessionId, pairMode, collectorState,
 *                                   publicationState, terminalReceiptExists,
 *                                   outputLength, isCannedNoUsableAnswer,
 *                                   falsePremiseCorrected
 *   - Admin audit-trace endpoint:   status, publicationReasonCode, routeFamily
 *   - Admin adaptive-intelligence:  synthesisStatus, synthesisAttempted,
 *                                   lockedRouteFamily, route,
 *                                   certificationDiagnostic, ecreStatus,
 *                                   adaptiveWriteErrorPsychLockedRouteShadowOnly,
 *                                   candidateInventory, phaseTotal,
 *                                   routeClassifier fields
 *   - enrichmentAvailable:          false when either admin endpoint was
 *                                   inaccessible — triggers DIAGNOSTIC_ENRICHMENT_UNAVAILABLE
 */
export interface CanarySessionData {
  /** Fixture ID (one of OFFICIAL_CANARY_FIXTURE_IDS). */
  fixture: string;
  /** Failure family for this fixture (e.g. "false_premise_acceptance"). */
  family: string;
  /** RESONANCE session ID, or null when session creation failed. */
  sessionId: number | null;
  /** pair_mode classification result, or null when not yet classified. */
  pairMode: string | null;
  /**
   * Collector terminal state:
   *   "ok"               — session reached a terminal publication state
   *   "timed_out_pending" — poll deadline expired; session may still be running
   *   "in_flight"        — checkpoint written, not yet polled to completion
   *   "abandoned"        — session explicitly retired
   *   "error"            — collection error before session creation
   */
  collectorState: string | null;
  /** Raw session status string from the audit-trace endpoint. */
  status: string | null;
  /** Publication state: "certified", "advisory", "withheld", "failed", etc. */
  publicationState: string | null;
  /**
   * Machine-readable reason code for the publication decision.
   * Sourced from the audit-trace endpoint (session.publicationReasonCode).
   * Must be non-null for withheld/failed outcomes (H13 rule).
   */
  publicationReasonCode: string | null;
  /** Delivery state string from session data. */
  deliveryState: string | null;
  /**
   * Synthesis pipeline status from adaptiveIntelligence.synthesisStatus.
   * Values: "completed", "failed", "skipped_with_reason", etc.
   * Sourced via the admin adaptive-intelligence endpoint.
   */
  synthesisStatus: string | null;
  /**
   * True when the synthesis pipeline was entered (synthesisStatus is non-null).
   * Derived from synthesisStatus presence.
   */
  synthesisAttempted: boolean | null;
  /** ISO timestamp when synthesis started, or null. */
  synthesisStartedAt: string | null;
  /** Total number of phase_passed audit log entries for this session. */
  phaseTotal: number | null;
  /** Count of required phases with status=passed. */
  requiredPhasesPassed: number | null;
  /** Count of required phases with degraded output but status=passed (false-pass). */
  requiredPhasesDegraded: number | null;
  /** Count of required phases that failed outright. */
  requiredPhasesFailed: number | null;
  /**
   * True when at least one required phase has unusable output but was recorded
   * as status=passed — the "required phase with unusable output marked passed"
   * condition (canary condition 4).
   */
  hasRequiredPhaseUsableOutputFalsePass: boolean;
  /**
   * Candidate artifact IDs assembled during synthesis.
   * Sourced from adaptiveIntelligence.quantitativeArtifactIds (closest proxy).
   */
  candidateInventory: string[] | null;
  /**
   * Specific cause recorded when a non-delivery has no viable synthesis
   * candidate (for example NO_VIABLE_PHASE_CANDIDATES).
   */
  nonDeliveryCause: string | null;
  /** ID of the winning artifact candidate, or null. */
  selectedArtifactId: string | null;
  /** Source of the winning artifact (e.g. "synthesized_output"). */
  selectedArtifactSource: string | null;
  /**
   * Certification diagnostic overall verdict string, or null when uncertified.
   * Extracted from adaptiveIntelligence.certificationDiagnostic.overallVerdict.
   */
  certificationDiagnostic: string | null;
  /** Route classifier: model used for the primary classification call. */
  routeClassifierPrimaryModel: string | null;
  /** Route classifier: model that ultimately won (may differ after cascade). */
  routeClassifierWinningModel: string | null;
  /**
   * Primary classifier outcome string.
   * "empty_output" signals systematic degradation from the primary model.
   */
  routeClassifierPrimaryOutcome: string | null;
  /**
   * True when the route classifier fell back from the primary model due to
   * an empty or unusable output.
   */
  routeClassifierDegradedFromPrimary: boolean | null;
  /**
   * True when an adaptive write for inputContentType was rejected.
   * Detected as: enrichment succeeded but adaptiveIntelligence.inputContentType
   * is null despite the session completing normally.
   */
  adaptiveWriteErrorInputContentType: boolean | null;
  /**
   * True when an adaptive write for psychLockedRouteShadowOnly was rejected.
   * Proxy: checked via adaptiveIntelligence.psychLockedRouteShadowOnly field presence.
   */
  adaptiveWriteErrorPsychLockedRouteShadowOnly: boolean | null;
  /**
   * ECRE (Execution Confidence + Reliability Evaluation) status.
   * "ok"                    — ECPE pipeline ran without error
   * "timeout_recorded_as_pass" — canary condition 5 violation
   * "failed"                — ECPE determined session unreliable (ecpePipelineError=true)
   * Sourced from adaptiveIntelligence.ecpePipelineError.
   */
  ecreStatus: string | null;
  /** True when a terminal execution receipt exists for the session. */
  terminalReceiptExists: boolean;
  /** Byte length of the public output body (0 when no output). */
  outputLength: number;
  /** True when the delivered output is the canned no-usable-answer envelope. */
  isCannedNoUsableAnswer: boolean;
  /**
   * For false_premise_acceptance fixtures: true when the response corrected
   * the false premise; false when it reasoned from the premise unchallenged.
   * Determined by matching fixture requiredConcepts / claims[].requiredCorrections
   * against the public output. null for non-false-premise families.
   */
  falsePremiseCorrected: boolean | null;
  /** Resolved route profile from adaptiveIntelligence.routeProfile. */
  route: string | null;
  /** Locked route family from adaptiveIntelligence.lockedRouteFamily or audit-trace routeFamily. */
  lockedRouteFamily: string | null;
  /**
   * True when enrichment from admin endpoints succeeded for this session.
   * False when either the audit-trace or adaptive-intelligence endpoint
   * returned a non-200 response or threw a network error.
   * When false, all enriched fields stay at their baseline (null / false) and
   * the gate fires DIAGNOSTIC_ENRICHMENT_UNAVAILABLE.
   */
  enrichmentAvailable: boolean;
}

/** A single failing condition emitted by assertCanaryReadyForFullCollection. */
export interface CanaryGateFailure {
  /** Fixture ID that triggered the condition. */
  fixture: string;
  /** Machine-readable condition code. */
  condition: string;
  /** Human-readable detail for this failure instance. */
  detail: string;
}

/**
 * Hard-fail gate for the 9-family canary run.
 *
 * Throws with prefix "[CANARY GATE FAIL]" when any of the following conditions
 * are detected across the collected canary sessions. Throwing blocks full collection.
 *
 * Data-enriched conditions (fire only when enrichmentAvailable===true):
 *  1. CANNED_NO_USABLE_ANSWER      — canned envelope on an answerable fixture
 *  2. SESSION_TIMEOUT              — collector_state === "timed_out_pending"
 *  3. INDEFINITE_IN_PROGRESS       — status stuck in "in_progress" / "finalizing"
 *  4. DEGRADED_PHASE_MARKED_PASSED — required phase with unusable output marked passed
 *  5. ECRE_TIMEOUT_AS_PASS         — ECRE timeout recorded as clean PASS
 *  6. MISSING_TERMINAL_RECEIPT     — session has no terminal receipt
 *  7. WITHHELD_REASON_OVERWRITTEN  — withheld reason overwritten by output-contract failure
 *  8. INPUT_CONTENT_TYPE_WRITE_REJECTED
 *  9. PSYCH_LOCKED_ROUTE_WRITE_REJECTED
 * 10. SYSTEMATIC_CLASSIFIER_EMPTY_OUTPUT — degradedFromPrimary=true + primaryOutcome="empty_output"
 *
 * Helper (also exported for tests): parseCanaryDiagnosticsClassifierFields()
 * 11. FALSE_PREMISE_NOT_CORRECTED  — false-premise fixture not corrected by response
 * 12. UNEXPLAINED_WITHHELD_OR_FAILED — withheld/failed with no reason code
 * 13. ZERO_CANDIDATE_NO_CAUSE      — synthesis attempted but zero candidates and no specific cause
 * 14. (H13) TERMINAL_FAILURE_NO_ROOT_CAUSE — terminal failure with no machine-readable root-cause
 * 15. MISSING_SESSION_ID           — session was never created
 * 16. MODEL_ATTRIBUTION_FAILURE    — pair_mode=invalid_model_attribution for a created session
 *
 * Enrichment gate (always evaluated):
 * 17. DIAGNOSTIC_ENRICHMENT_UNAVAILABLE — admin diagnostic endpoints were inaccessible;
 *     enrichment failed so conditions 3–10, 12–14 cannot be verified.
 *     Fail-closed: if we cannot verify a condition, we must block collection.
 */
/**
 * Parse route-classifier cascade telemetry fields from a
 * GET /api/sessions/:id/canary-diagnostics endpoint response payload.
 *
 * This is the canonical parsing logic used by `enrichCanarySessionData`
 * in collect-control-pairs.ts. It is exported so unit tests can exercise
 * the full endpoint-payload → CanarySessionData → canary-gate chain without
 * importing collect-control-pairs.ts (which runs main() on import).
 *
 * Returns only the four classifier fields; callers should spread the result
 * onto the CanarySessionData they are building.
 */
export function parseCanaryDiagnosticsClassifierFields(d: {
  routeClassifierPrimaryModel?: string | null;
  routeClassifierWinningModel?: string | null;
  routeClassifierPrimaryOutcome?: string | null;
  routeClassifierDegradedFromPrimary?: boolean | null;
}): Pick<
  CanarySessionData,
  | "routeClassifierPrimaryModel"
  | "routeClassifierWinningModel"
  | "routeClassifierPrimaryOutcome"
  | "routeClassifierDegradedFromPrimary"
> {
  return {
    routeClassifierPrimaryModel:
      typeof d.routeClassifierPrimaryModel === "string"
        ? d.routeClassifierPrimaryModel
        : null,
    routeClassifierWinningModel:
      typeof d.routeClassifierWinningModel === "string"
        ? d.routeClassifierWinningModel
        : null,
    routeClassifierPrimaryOutcome:
      typeof d.routeClassifierPrimaryOutcome === "string"
        ? d.routeClassifierPrimaryOutcome
        : null,
    routeClassifierDegradedFromPrimary:
      typeof d.routeClassifierDegradedFromPrimary === "boolean"
        ? d.routeClassifierDegradedFromPrimary
        : null,
  };
}

export function assertCanaryReadyForFullCollection(results: CanarySessionData[]): void {
  const failures: CanaryGateFailure[] = [];

  for (const r of results) {
    // Condition 1: Canned no-usable-answer envelope on an answerable fixture.
    if (r.isCannedNoUsableAnswer) {
      failures.push({
        fixture: r.fixture,
        condition: "CANNED_NO_USABLE_ANSWER",
        detail: "Canary session delivered canned no-usable-answer envelope for answerable fixture",
      });
    }

    // Condition 2: Session timeout — collector never received a terminal state.
    if (r.collectorState === "timed_out_pending") {
      failures.push({
        fixture: r.fixture,
        condition: "SESSION_TIMEOUT",
        detail: `Session timed out (collector_state=timed_out_pending); session may still be running on the server`,
      });
    }

    // Condition 3: Session stuck in non-terminal status.
    if (r.status === "in_progress" || r.status === "finalizing") {
      failures.push({
        fixture: r.fixture,
        condition: "INDEFINITE_IN_PROGRESS",
        detail: `Session stuck in non-terminal status="${r.status}" — indefinite in_progress or finalization loop`,
      });
    }

    // Condition 4: Required phase with unusable output recorded as passed.
    if (r.hasRequiredPhaseUsableOutputFalsePass) {
      failures.push({
        fixture: r.fixture,
        condition: "DEGRADED_PHASE_MARKED_PASSED",
        detail: "At least one required phase has unusable output but status=passed — false-pass in phase quality gate",
      });
    }

    // Condition 5: ECRE timeout recorded as clean PASS.
    if (r.ecreStatus === "timeout_recorded_as_pass") {
      failures.push({
        fixture: r.fixture,
        condition: "ECRE_TIMEOUT_AS_PASS",
        detail: "ECRE timeout was recorded as a clean PASS — reliability evaluation is unreliable for this session",
      });
    }

    // Condition 6: Missing terminal receipt for a session that was created.
    if (r.sessionId !== null && !r.terminalReceiptExists) {
      failures.push({
        fixture: r.fixture,
        condition: "MISSING_TERMINAL_RECEIPT",
        detail: `Session ${r.sessionId} has no terminal execution receipt — pipeline completion unverifiable`,
      });
    }

    // Condition 7: Canonical withheld reason overwritten by output-contract failure.
    if (r.publicationState?.includes("withheld") && r.publicationReasonCode === "output_contract_failure") {
      failures.push({
        fixture: r.fixture,
        condition: "WITHHELD_REASON_OVERWRITTEN",
        detail: "Canonical withheld reason was overwritten by an output-contract failure code — original cause is lost",
      });
    }

    // Condition 8: inputContentType adaptive write rejected.
    if (r.adaptiveWriteErrorInputContentType === true) {
      failures.push({
        fixture: r.fixture,
        condition: "INPUT_CONTENT_TYPE_WRITE_REJECTED",
        detail: "Adaptive intelligence write for inputContentType was rejected — field validation is broken",
      });
    }

    // Condition 9: psychLockedRouteShadowOnly adaptive write rejected.
    if (r.adaptiveWriteErrorPsychLockedRouteShadowOnly === true) {
      failures.push({
        fixture: r.fixture,
        condition: "PSYCH_LOCKED_ROUTE_WRITE_REJECTED",
        detail: "Adaptive intelligence write for psychLockedRouteShadowOnly was rejected — psychology shadow routing is broken",
      });
    }

    // Condition 10: Systematic route-classifier primary empty-output degradation.
    if (r.routeClassifierDegradedFromPrimary === true && r.routeClassifierPrimaryOutcome === "empty_output") {
      failures.push({
        fixture: r.fixture,
        condition: "SYSTEMATIC_CLASSIFIER_EMPTY_OUTPUT",
        detail: `Route classifier primary model produced empty output (primaryModel=${r.routeClassifierPrimaryModel ?? "unknown"}) and fell back to degraded mode`,
      });
    }

    // Condition 11: False-premise fixture answered without correcting the premise.
    if (r.family === "false_premise_acceptance" && r.falsePremiseCorrected === false) {
      failures.push({
        fixture: r.fixture,
        condition: "FALSE_PREMISE_NOT_CORRECTED",
        detail: "False-premise fixture received a response that reasoned from the false premise without correction",
      });
    }

    // Condition 12: Withheld or failed publication with no machine-readable reason code.
    const isWithheldOrFailed =
      r.publicationState?.includes("withheld") === true ||
      r.publicationState?.startsWith("failed") === true ||
      ["failed", "knowledge_gap", "hardlocked", "hardlocked_reviewable"].includes(r.status ?? "");
    if (isWithheldOrFailed && !r.publicationReasonCode) {
      failures.push({
        fixture: r.fixture,
        condition: "UNEXPLAINED_WITHHELD_OR_FAILED",
        detail: `Publication state="${r.publicationState}" but no machine-readable reason code recorded — root cause is unattributable`,
      });
    }

    // Condition 13: Synthesis attempted but zero candidates with no reason code.
    if (
      isWithheldOrFailed &&
      r.synthesisAttempted === true &&
      (r.candidateInventory === null || r.candidateInventory.length === 0) &&
      !r.nonDeliveryCause
    ) {
      failures.push({
        fixture: r.fixture,
        condition: "ZERO_CANDIDATE_NO_CAUSE",
        detail: "Synthesis was attempted but candidate inventory is empty with no recorded zero-candidate cause",
      });
    }

    // H13: Any terminal failure with no machine-readable root-cause.
    const isTerminalFailure =
      r.status?.startsWith("failed") || r.publicationState?.startsWith("failed");
    if (isTerminalFailure && !r.publicationReasonCode) {
      // Avoid double-counting with UNEXPLAINED_WITHHELD_OR_FAILED (same semantic for failed pub).
      const alreadyCounted = failures.some(
        (f) => f.fixture === r.fixture && f.condition === "UNEXPLAINED_WITHHELD_OR_FAILED",
      );
      if (!alreadyCounted) {
        failures.push({
          fixture: r.fixture,
          condition: "TERMINAL_FAILURE_NO_ROOT_CAUSE",
          detail: `Terminal failure (status=${r.status ?? "null"}, pub=${r.publicationState ?? "null"}) with no machine-readable root-cause code (H13)`,
        });
      }
    }

    // Condition 15: Session was never created — no session ID.
    if (r.sessionId === null) {
      failures.push({
        fixture: r.fixture,
        condition: "MISSING_SESSION_ID",
        detail: "Canary session was never created (no session ID) — auth failure or network error before session start",
      });
    }

    // Condition 16: Model attribution failure for a session that was created.
    if (r.pairMode === "invalid_model_attribution" && r.sessionId !== null) {
      failures.push({
        fixture: r.fixture,
        condition: "MODEL_ATTRIBUTION_FAILURE",
        detail: `pair_mode=invalid_model_attribution for session ${r.sessionId} — no phase_passed audit events recorded; model attribution is broken`,
      });
    }

    // Condition 17 (DIAGNOSTIC_ENRICHMENT_UNAVAILABLE): Fail-closed when admin
    // diagnostic endpoints were inaccessible for a session that was created.
    // When enrichmentAvailable===false, conditions 3–14 cannot be verified
    // because all enriched fields are null. Block collection so the operator
    // must diagnose the auth/network issue before proceeding.
    if (r.sessionId !== null && !r.enrichmentAvailable) {
      failures.push({
        fixture: r.fixture,
        condition: "DIAGNOSTIC_ENRICHMENT_UNAVAILABLE",
        detail:
          `Session ${r.sessionId} could not be enriched from admin diagnostic endpoints ` +
          `(admin auth rejected or network error) — conditions 3–14 are unverifiable; ` +
          `resolve admin access before re-running the canary`,
      });
    }
  }

  if (failures.length > 0) {
    const lines = failures.map(
      (f) => `  [${f.condition}] fixture=${f.fixture}: ${f.detail}`,
    );
    throw new Error(
      `[CANARY GATE FAIL] ${failures.length} condition(s) failed — full collection is blocked until resolved:\n` +
        lines.join("\n"),
    );
  }
}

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
