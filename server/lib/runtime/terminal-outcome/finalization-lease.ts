// ═══════════════════════════════════════════════════════════════════════════
// FINALIZATION LEASE — Task #2753 (long-run lease hardening)
//
// Provides owner-qualified, deadline-bounded, continuously-renewed lease
// tracking for the finalization pipeline. The lease controller replaces the
// one-shot refreshFinalizationLease helper, giving the watchdog two
// independent signals before reclaiming a live session:
//   1. heartbeat is stale (owner stopped writing)
//   2. stage deadline has expired (operation took longer than its budget)
//
// Both conditions must be true before the watchdog may atomically reclaim.
// A healthy long-running call keeps renewing its heartbeat (condition 1
// stays false) and always has an active stage deadline (condition 2 stays
// false until the owner crashes and the deadline window closes).
// ═══════════════════════════════════════════════════════════════════════════

// ─── Stage type and constants ─────────────────────────────────────────────

/**
 * The 11 recognized lifecycle stages of a finalization lease.
 * Every stage transition must be recorded via leaseController.setStage().
 */
export type FinalizationLeaseStage =
  | "claim_acquired"
  | "candidate_recovery"
  | "output_contract_gate_start"
  | "output_contract_repair"
  | "output_contract_gate_complete"
  | "language_sharpening"
  | "advisory_recovery"
  | "canonical_publication_decision_start"
  | "canonical_publication_decision_complete"
  | "terminal_persist_start"
  | "terminal_persist_complete";

/**
 * All 11 finalization stages in canonical order.
 * The static stage inventory guard test asserts this list is complete.
 */
export const ALL_FINALIZATION_STAGES: ReadonlyArray<FinalizationLeaseStage> = [
  "claim_acquired",
  "candidate_recovery",
  "output_contract_gate_start",
  "output_contract_repair",
  "output_contract_gate_complete",
  "language_sharpening",
  "advisory_recovery",
  "canonical_publication_decision_start",
  "canonical_publication_decision_complete",
  "terminal_persist_start",
  "terminal_persist_complete",
] as const;

/**
 * Maximum wall-clock budget for each stage.
 * The stageDeadlineAt timestamp is computed as:
 *   stageStartedAt + STAGE_MAX_DURATION_MS[stage]
 *
 * LLM-bound stages (language_sharpening, advisory_recovery,
 * canonical_publication_decision_start) carry 15-minute budgets to
 * accommodate slow providers under load. Non-LLM stages carry shorter
 * budgets so a frozen process is reclaimed faster.
 */
export const STAGE_MAX_DURATION_MS: Record<FinalizationLeaseStage, number> = {
  claim_acquired:                       120_000,   //  2 min
  candidate_recovery:                    60_000,   //  1 min
  output_contract_gate_start:           120_000,   //  2 min
  output_contract_repair:               120_000,   //  2 min
  output_contract_gate_complete:        120_000,   //  2 min
  language_sharpening:                  900_000,   // 15 min (LLM call)
  advisory_recovery:                    900_000,   // 15 min (LLM call)
  canonical_publication_decision_start: 900_000,   // 15 min (LLM call)
  canonical_publication_decision_complete: 120_000,//  2 min
  terminal_persist_start:               120_000,   //  2 min
  terminal_persist_complete:             60_000,   //  1 min
};

/**
 * Resolve the maximum duration for a named stage.
 * Returns a safe default of 5 min for unrecognized stage strings
 * (legacy sessions or future stages not yet in the map).
 */
export function resolveFinalizationStageDeadlineMs(stage: string): number {
  const known = STAGE_MAX_DURATION_MS[stage as FinalizationLeaseStage];
  return typeof known === "number" ? known : 300_000;
}

// ─── Renewal interval ─────────────────────────────────────────────────────

/**
 * Canonical resolver for the finalization lease renewal interval.
 * Controls how often the controller writes a heartbeat during a long-running
 * stage. Defaults to 30 s, bounded by [5 s, 60 s] and capped at one-third
 * of the stale-claim timeout so at least two renewals fit within the window.
 *
 * ENV: FINALIZATION_LEASE_RENEW_INTERVAL_MS
 */
export function resolveFinalizationLeaseRenewIntervalMs(): number {
  const parsed = Number.parseInt(
    process.env.FINALIZATION_LEASE_RENEW_INTERVAL_MS ?? "30000",
    10,
  );
  const base = Number.isFinite(parsed) && parsed > 0 ? parsed : 30_000;
  const cap = Math.floor(resolveFinalizationLeaseTimeoutMs() / 3);
  return Math.min(Math.max(base, 5_000), Math.min(cap, 60_000));
}

// ─── State and snapshot interfaces ───────────────────────────────────────

/**
 * In-memory finalization lease state written to the AI JSONB blob.
 * All fields are always present in a modern lease; legacy sessions
 * carry only the original 5 fields.
 */
export interface FinalizationLeaseState {
  claimId: string;
  heartbeatAt: string;
  heartbeatSequence: number;
  stage: string;
  stageStartedAt: string | null;
  stageDeadlineAt: string | null;
  candidateSha256: string | null;
  generationId: number | null;
}

/**
 * Null-safe snapshot of the finalizationLease field stored in the session's
 * adaptive_intelligence JSONB blob. Every field is nullable so callers never
 * crash on malformed or legacy JSON.
 */
export interface FinalizationLeaseSnapshot {
  claimId: string | null;
  heartbeatAt: string | null;
  heartbeatSequence: number | null;
  stage: string | null;
  stageStartedAt: string | null;
  stageDeadlineAt: string | null;
  candidateSha256: string | null;
  generationId: number | null;
}

/**
 * Safely reads the finalizationLease sub-object from the adaptive_intelligence
 * blob. Returns all-null when the blob is absent, malformed, or the field is
 * missing (legacy sessions written before lease tracking was added).
 *
 * Never throws — malformed JSON is treated as no-lease-present.
 */
export function readFinalizationLeaseSnapshot(
  adaptiveIntelligence: unknown,
): FinalizationLeaseSnapshot {
  const empty: FinalizationLeaseSnapshot = {
    claimId: null,
    heartbeatAt: null,
    heartbeatSequence: null,
    stage: null,
    stageStartedAt: null,
    stageDeadlineAt: null,
    candidateSha256: null,
    generationId: null,
  };
  if (
    !adaptiveIntelligence ||
    typeof adaptiveIntelligence !== "object"
  ) {
    return empty;
  }
  const lease = (
    adaptiveIntelligence as Record<string, unknown>
  ).finalizationLease;
  if (!lease || typeof lease !== "object") {
    return empty;
  }
  const record = lease as Record<string, unknown>;
  return {
    claimId:
      typeof record.claimId === "string"
        ? record.claimId
        : null,
    heartbeatAt:
      typeof record.heartbeatAt === "string"
        ? record.heartbeatAt
        : null,
    heartbeatSequence:
      typeof record.heartbeatSequence === "number" &&
      Number.isFinite(record.heartbeatSequence)
        ? record.heartbeatSequence
        : null,
    stage:
      typeof record.stage === "string"
        ? record.stage
        : null,
    stageStartedAt:
      typeof record.stageStartedAt === "string"
        ? record.stageStartedAt
        : null,
    stageDeadlineAt:
      typeof record.stageDeadlineAt === "string"
        ? record.stageDeadlineAt
        : null,
    candidateSha256:
      typeof record.candidateSha256 === "string"
        ? record.candidateSha256
        : null,
    generationId:
      typeof record.generationId === "number" &&
      Number.isFinite(record.generationId)
        ? record.generationId
        : null,
  };
}

// ─── Stale-claim timeout ──────────────────────────────────────────────────

/**
 * Canonical resolver for the finalization stale-claim timeout.
 * Used by both finalization-watchdog.ts and routes.ts so the value
 * is derived from a single code path and both callers stay in sync.
 *
 * ENV: FINALIZATION_STALE_CLAIM_TIMEOUT_MS (default 300000 = 5 min)
 */
export function resolveFinalizationLeaseTimeoutMs(): number {
  const parsed = Number.parseInt(
    process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS ??
      "300000",
    10,
  );
  return Number.isFinite(parsed) && parsed > 0
    ? parsed
    : 300_000;
}

// ─── Error classes ────────────────────────────────────────────────────────

/**
 * Thrown when the lease controller loses ownership of the finalization claim.
 * An owner-qualified heartbeat write returned refreshed=false, meaning another
 * process (watchdog or restart) has taken the claim. On this error:
 *   - do NOT write any DDC, publication state, or terminal outcome
 *   - release the claim via clearFinalizationClaim if still held
 *   - return { skipped: true } to the caller
 */
export class FinalizationLeaseLostError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FinalizationLeaseLostError";
    Object.setPrototypeOf(this, FinalizationLeaseLostError.prototype);
  }
}

/**
 * Thrown when a finalization stage exceeds its maximum duration budget.
 * The operation taking too long should be abandoned; on this error:
 *   - route to advisory recovery using the same-generation DDC, not canned withhold
 *   - do NOT re-throw as a generic failure
 */
export class FinalizationStageTimeoutError extends Error {
  constructor(message: string, public readonly stage: string) {
    super(message);
    this.name = "FinalizationStageTimeoutError";
    Object.setPrototypeOf(this, FinalizationStageTimeoutError.prototype);
  }
}

// ─── Storage method interface ─────────────────────────────────────────────

/**
 * Parameters for the owner-qualified atomic lease heartbeat write.
 * The UPDATE WHERE clause matches finalization_claimed_by = claimId
 * so a concurrent reclaim by the watchdog defeats this write atomically.
 */
export interface RefreshFinalizationLeaseParams {
  sessionId: number;
  /** Must match finalization_claimed_by for the UPDATE to succeed. */
  claimId: string;
  stage: string;
  stageStartedAt: string;
  stageDeadlineAt: string;
  candidateSha256: string | null;
  generationId: number | null;
}

/** Result returned by refreshFinalizationLeaseOwned. */
export interface RefreshFinalizationLeaseResult {
  /** false when the session no longer matches (ownership lost or terminal). */
  refreshed: boolean;
  /** ISO timestamp of the heartbeat just written (only present when refreshed=true). */
  heartbeatAt?: string | null;
  /** Monotonically increasing sequence number after this write. */
  heartbeatSequence?: number | null;
}

// ─── Lease controller ─────────────────────────────────────────────────────

/**
 * A continuously-renewed, owner-qualified, deadline-bounded finalization
 * lease controller.
 *
 * Usage:
 *   const controller = await createFinalizationLeaseController({ ... });
 *   try {
 *     await controller.setStage("candidate_recovery");
 *     // ... do work ...
 *     await controller.setStage("output_contract_gate_start");
 *     // ... etc ...
 *   } catch (err) {
 *     if (err instanceof FinalizationLeaseLostError) { ... }
 *   } finally {
 *     await controller.stop();
 *   }
 */
export interface FinalizationLeaseController {
  /** The current lease stage. */
  readonly stage: FinalizationLeaseStage;
  /** AbortSignal aborted when ownership is lost. Thread through long-running operations. */
  readonly signal: AbortSignal;
  /** Whether ownership has been lost (signal.aborted is equivalent). */
  readonly isLost: boolean;
  /** The most recently confirmed heartbeat sequence number. */
  readonly heartbeatSequence: number;

  /**
   * Transitions to a new stage. Immediately writes an owner-qualified atomic
   * heartbeat with the new stage + deadline. Resets stageStartedAt and
   * stageDeadlineAt. Periodic renewals after this call preserve the new
   * stage's original start and deadline — only the heartbeat timestamp and
   * sequence are updated during renewal.
   *
   * Throws FinalizationLeaseLostError if ownership was already lost or if
   * the atomic write returns refreshed=false.
   */
  setStage(stage: FinalizationLeaseStage, candidateSha256?: string | null): Promise<void>;

  /**
   * Stops the controller. Idempotent. Always clears the renewal interval,
   * awaits any in-flight refresh, and does not clear another owner's claim.
   * Call in a finally block to ensure the timer is always cleaned up.
   */
  stop(): Promise<void>;
}

/**
 * Storage dependency for the lease controller — only the methods it needs.
 */
export interface FinalizationLeaseStorage {
  refreshFinalizationLeaseOwned(
    params: RefreshFinalizationLeaseParams,
  ): Promise<RefreshFinalizationLeaseResult>;
}

/**
 * Parameters for createFinalizationLeaseController.
 */
export interface CreateFinalizationLeaseControllerParams {
  storage: FinalizationLeaseStorage;
  sessionId: number;
  /** Must match finalization_claimed_by for all writes to succeed. */
  claimId: string;
  /** Initial stage — written in the first atomic heartbeat. */
  initialStage: FinalizationLeaseStage;
  generationId: number | null;
  candidateSha256?: string | null;
}

/**
 * Creates and starts a finalization lease controller.
 *
 * The factory performs an initial owner-qualified refresh synchronously
 * before returning. If the initial refresh returns refreshed=false, the
 * factory throws FinalizationLeaseLostError immediately so the caller
 * knows the lease was already stolen before any work begins.
 *
 * The controller starts a periodic renewal interval (default 30 s, unref()ed
 * so it does not prevent process exit). Collapses concurrent refresh calls
 * via an in-flight promise guard — if the interval fires while a refresh
 * is already in progress, the new tick is skipped.
 *
 * Always call stop() in a finally block to clean up the interval timer.
 */
export async function createFinalizationLeaseController(
  params: CreateFinalizationLeaseControllerParams,
): Promise<FinalizationLeaseController> {
  const {
    storage,
    sessionId,
    claimId,
    initialStage,
    generationId,
    candidateSha256: initialCandidateSha256 = null,
  } = params;

  const abortCtrl = new AbortController();
  let _isLost = false;
  let _currentStage: FinalizationLeaseStage = initialStage;
  let _candidateSha256 = initialCandidateSha256;
  let _stageStartedAt = new Date().toISOString();
  let _stageDeadlineAt = new Date(
    Date.now() + STAGE_MAX_DURATION_MS[initialStage],
  ).toISOString();
  let _heartbeatSequence = 0;
  let _intervalHandle: ReturnType<typeof setInterval> | null = null;
  let _inFlightRefresh: Promise<void> | null = null;
  let _stopped = false;

  const renewIntervalMs = resolveFinalizationLeaseRenewIntervalMs();

  // ── Core refresh function ───────────────────────────────────────────────
  // Returns true on success or transient error (keep ownership assumed).
  // Returns false only on confirmed ownership loss (refreshed=false).
  const _doRefresh = async (): Promise<boolean> => {
    if (_isLost || _stopped) return false;
    try {
      const result = await storage.refreshFinalizationLeaseOwned({
        sessionId,
        claimId,
        stage: _currentStage,
        stageStartedAt: _stageStartedAt,
        stageDeadlineAt: _stageDeadlineAt,
        candidateSha256: _candidateSha256,
        generationId,
      });
      if (!result.refreshed) {
        // Confirmed ownership loss — abort all waiting callers.
        _isLost = true;
        abortCtrl.abort();
        return false;
      }
      if (typeof result.heartbeatSequence === "number") {
        _heartbeatSequence = result.heartbeatSequence;
      }
      return true;
    } catch (err: unknown) {
      // Transient errors (network, DB) are non-fatal — the stale-TTL
      // backstop handles the case where renewals stop intermittently.
      // Do NOT mark as lost on transient errors.
      console.warn(
        `[FINALIZATION-LEASE] session=${sessionId}: heartbeat refresh failed (non-fatal):`,
        err instanceof Error ? err.message : String(err),
      );
      return true;
    }
  };

  // ── Initial owner-qualified refresh ────────────────────────────────────
  const initialOk = await _doRefresh();
  if (!initialOk) {
    throw new FinalizationLeaseLostError(
      `[FinalizationLeaseController] session=${sessionId}: initial lease refresh failed — ` +
      `finalization_claimed_by does not match claimId=${claimId} or session is terminal. ` +
      `Another owner has claimed this session; skipping finalization.`,
    );
  }

  // ── Periodic renewal interval ───────────────────────────────────────────
  _intervalHandle = setInterval(() => {
    if (_isLost || _stopped) {
      if (_intervalHandle !== null) {
        clearInterval(_intervalHandle);
        _intervalHandle = null;
      }
      return;
    }
    // Collapse: skip if a refresh is already in flight.
    if (_inFlightRefresh !== null) return;
    _inFlightRefresh = _doRefresh()
      .then(() => {
        _inFlightRefresh = null;
      })
      .catch(() => {
        _inFlightRefresh = null;
      });
  }, renewIntervalMs);

  // Unref so the timer does not prevent process shutdown.
  if (
    _intervalHandle !== null &&
    typeof (_intervalHandle as unknown as { unref?: () => void }).unref === "function"
  ) {
    (_intervalHandle as unknown as { unref: () => void }).unref();
  }

  // ── Controller object ──────────────────────────────────────────────────
  const controller: FinalizationLeaseController = {
    get stage(): FinalizationLeaseStage {
      return _currentStage;
    },
    get signal(): AbortSignal {
      return abortCtrl.signal;
    },
    get isLost(): boolean {
      return _isLost;
    },
    get heartbeatSequence(): number {
      return _heartbeatSequence;
    },

    async setStage(
      stage: FinalizationLeaseStage,
      candidateSha256?: string | null,
    ): Promise<void> {
      if (_isLost) {
        throw new FinalizationLeaseLostError(
          `[FinalizationLeaseController] session=${sessionId}: ` +
          `setStage(${stage}) called after lease loss — cannot transition.`,
        );
      }
      // Transition to the new stage.
      _currentStage = stage;
      if (candidateSha256 !== undefined) {
        _candidateSha256 = candidateSha256;
      }
      _stageStartedAt = new Date().toISOString();
      _stageDeadlineAt = new Date(
        Date.now() + STAGE_MAX_DURATION_MS[stage],
      ).toISOString();

      // Immediately write the new stage to the DB.
      const ok = await _doRefresh();
      if (!ok) {
        throw new FinalizationLeaseLostError(
          `[FinalizationLeaseController] session=${sessionId}: ` +
          `lease lost while transitioning to stage=${stage}.`,
        );
      }
    },

    async stop(): Promise<void> {
      _stopped = true;
      if (_intervalHandle !== null) {
        clearInterval(_intervalHandle);
        _intervalHandle = null;
      }
      // Await any in-flight refresh to completion before returning.
      if (_inFlightRefresh !== null) {
        await _inFlightRefresh.catch(() => {});
        _inFlightRefresh = null;
      }
    },
  };

  return controller;
}

// ─── Backward-compat one-shot helper ─────────────────────────────────────
// Retained for legacy call sites that were written before the controller
// pattern existed. New code should use createFinalizationLeaseController.
// This helper does NOT perform an owner-qualified write — it uses the
// legacy patchAdaptiveIntelligence merge path.
export async function refreshFinalizationLease(params: {
  storage: {
    patchAdaptiveIntelligence(
      sessionId: number,
      patch: Record<string, unknown>,
    ): Promise<unknown>;
  };
  sessionId: number;
  claimId: string;
  stage: string;
  candidateSha256?: string | null;
  generationId?: number | null;
}): Promise<void> {
  const lease: FinalizationLeaseState = {
    claimId: params.claimId,
    heartbeatAt: new Date().toISOString(),
    heartbeatSequence: 0,
    stage: params.stage,
    stageStartedAt: new Date().toISOString(),
    stageDeadlineAt: new Date(
      Date.now() + resolveFinalizationStageDeadlineMs(params.stage),
    ).toISOString(),
    candidateSha256:
      params.candidateSha256 ?? null,
    generationId:
      params.generationId ?? null,
  };
  await params.storage.patchAdaptiveIntelligence(
    params.sessionId,
    {
      finalizationLease: lease,
    },
  );
}
