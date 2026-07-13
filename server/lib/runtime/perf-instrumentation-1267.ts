// ═══════════════════════════════════════════════════════════════════════════
// PERF INSTRUMENTATION — Task #1267 Phase 1 (observability-only)
//
// Single-purpose, single-flag instrumentation module that emits structured
// JSON log lines so a downstream extractor can disambiguate the three
// root-cause hypotheses for #1264's 12-minute wall-clock failures
// (synthesizer retry storm, single slow model call, orchestration deadlock).
//
// CONTRACT:
//   - OFF by default. Every public helper MUST early-return on
//     `isPerfInstrumentation1267Enabled() === false` BEFORE any work.
//   - When OFF: zero log lines, zero allocations beyond the env-var read.
//   - When ON: every line is single-line JSON, prefixed with [PERF-1267]
//     so an extractor can `rg "^\[PERF-1267\] "` cleanly.
//   - This module ships no behavior change. It only observes.
//
// SCOPE — DO NOT EXPAND:
//   - Adding new event types is out of scope for #1267 Phase 1.
//   - Reading from this module to drive control flow is out of scope.
//     Behavior changes belong in the Phase 2 fix task.
//
// DEPLOYMENT DECISION (Task #2374):
//   Current state: OFF (PERF_INSTRUMENTATION_1267 unset) — intentional.
//   Rationale: emits structured JSON at high frequency (one line per
//   synthesis attempt, one per phase, one per session aggregate). Under
//   production load this can produce 50–200 log lines per session. The
//   investigation question this data was designed to answer (#1264 —
//   "why do some sessions take >12 min wall-clock?") has since been
//   resolved by the retry-storm and lock-contention fixes.
//   Conditions for re-activation:
//     1. A new concrete investigation question is open that this data
//        would directly answer (instrumentation must have a stated
//        consumer, not run indefinitely).
//     2. Production log-aggregation pipeline has confirmed capacity to
//        ingest the additional volume without storage or cost spike
//        (verify via load test with ≥50 concurrent sessions).
//     3. [PERF-1267] log querying infrastructure (grep/structured search)
//        is in place so data is reachable to the operations team.
//   Activation: set PERF_INSTRUMENTATION_1267=1.
//   Removal condition: once the named investigation is resolved, remove
//   this module and its call sites rather than leaving it off indefinitely.
// ═══════════════════════════════════════════════════════════════════════════

const TRUTHY = new Set(["1", "true", "on", "yes"]);

let cachedFlag: boolean | null = null;

/**
 * One-shot env-var read, cached for the process lifetime to keep the
 * hot-path check predictable (no surprise mid-run flips). Mirrors the
 * shape of `isRuntimeAttributionEnabled()` in `feature-flags.ts`.
 */
export function isPerfInstrumentation1267Enabled(): boolean {
  if (cachedFlag !== null) return cachedFlag;
  const raw = process.env.PERF_INSTRUMENTATION_1267;
  cachedFlag = typeof raw === "string" && TRUTHY.has(raw.trim().toLowerCase());
  return cachedFlag;
}

/** Test-only: reset the cache so flag flips during a test are observable. */
export function __resetPerfInstrumentation1267CacheForTests(): void {
  cachedFlag = null;
}

// ─── Per-session counter store ─────────────────────────────────────────────
// Keyed by sessionId. Cleared on session aggregate emit so the map cannot
// grow unboundedly. We intentionally do not store anything when the flag
// is off — every mutation goes through helpers that gate first.
type Counters = {
  sessionStartedAt: number;
  synthesisCallCount: number;
  totalSynthesisDurationMs: number;
  phaseCount: number;
};

const counters = new Map<number, Counters>();

function getOrCreateCounters(sessionId: number): Counters {
  let c = counters.get(sessionId);
  if (!c) {
    c = {
      sessionStartedAt: Date.now(),
      synthesisCallCount: 0,
      totalSynthesisDurationMs: 0,
      phaseCount: 0,
    };
    counters.set(sessionId, c);
  }
  return c;
}

// ─── Internal emit ─────────────────────────────────────────────────────────
function emit(event: string, fields: Record<string, unknown>): void {
  const line = JSON.stringify({ event, ts: Date.now(), ...fields });
  // eslint-disable-next-line no-console
  console.log(`[PERF-1267] ${line}`);
}

// ─── Public helpers ────────────────────────────────────────────────────────

export type SynthAttemptOutcome =
  | "success"
  | "validator_rejected"
  | "gate_rejected"
  | "model_error"
  | "timeout";

/**
 * Record one synthesizer attempt (one ladder rung). Call inside the
 * existing per-rung try/catch so we get start/end + outcome.
 */
export function recordSynthAttempt(args: {
  sessionId: number | null | undefined;
  attemptIndex: number;
  synthesisRoute: string; // "primary" | "primary_retry" | "reduced" | "fallback" | "failsafe"
  inputCharCount: number;
  attemptDurationMs: number;
  attemptOutcome: SynthAttemptOutcome;
  rejectReason?: string | null;
}): void {
  if (!isPerfInstrumentation1267Enabled()) return;
  if (typeof args.sessionId !== "number") return;
  const c = getOrCreateCounters(args.sessionId);
  c.synthesisCallCount += 1;
  c.totalSynthesisDurationMs += args.attemptDurationMs;
  emit("synth_attempt", {
    sessionId: args.sessionId,
    attemptIndex: args.attemptIndex,
    synthesisRoute: args.synthesisRoute,
    inputCharCount: args.inputCharCount,
    attemptDurationMs: args.attemptDurationMs,
    attemptOutcome: args.attemptOutcome,
    rejectReason: args.rejectReason ?? null,
  });
}

/**
 * Record the synth-loop summary at every exit path of the synthesizer
 * (success early-return, exhaustion fallback, throw).
 */
export function recordSynthSummary(args: {
  sessionId: number | null | undefined;
  totalAttempts: number;
  totalSynthesisDurationMs: number;
  terminalAttemptOutcome: "success" | "exhausted_fallback" | "thrown";
  chosenSource: string | null;
  fallbackUsed: boolean;
}): void {
  if (!isPerfInstrumentation1267Enabled()) return;
  if (typeof args.sessionId !== "number") return;
  emit("synth_summary", {
    sessionId: args.sessionId,
    totalAttempts: args.totalAttempts,
    totalSynthesisDurationMs: args.totalSynthesisDurationMs,
    terminalAttemptOutcome: args.terminalAttemptOutcome,
    chosenSource: args.chosenSource,
    fallbackUsed: args.fallbackUsed,
  });
}

/**
 * Record one phase's wall time. Called from `__runPhaseWithAttribution`
 * inside the existing finally block (so the timing path is shared).
 */
export function recordPhase(args: {
  sessionId: number;
  phaseName: string;
  phaseDurationMs: number;
  phaseOutcome: "success" | "error";
}): void {
  if (!isPerfInstrumentation1267Enabled()) return;
  const c = getOrCreateCounters(args.sessionId);
  c.phaseCount += 1;
  emit("phase", {
    sessionId: args.sessionId,
    phaseName: args.phaseName,
    phaseDurationMs: args.phaseDurationMs,
    phaseOutcome: args.phaseOutcome,
  });
}

/**
 * Record the top-of-session aggregate at the end of `persistTerminalOutcome`,
 * after the atomic write succeeds. Clears the per-session counters so the
 * map cannot grow unboundedly across many sessions in a long-running process.
 */
export function recordSessionAggregate(args: {
  sessionId: number;
  terminalState: string;
  publicationState: string;
}): void {
  if (!isPerfInstrumentation1267Enabled()) {
    counters.delete(args.sessionId);
    return;
  }
  const c = counters.get(args.sessionId);
  const totalSessionDurationMs = c ? Date.now() - c.sessionStartedAt : null;
  emit("session_aggregate", {
    sessionId: args.sessionId,
    totalSessionDurationMs,
    phaseCount: c?.phaseCount ?? 0,
    synthesisCallCount: c?.synthesisCallCount ?? 0,
    totalSynthesisDurationMs: c?.totalSynthesisDurationMs ?? 0,
    terminalState: args.terminalState,
    publicationState: args.publicationState,
  });
  counters.delete(args.sessionId);
}
