/**
 * terminal-closure.ts — Task #1610: Terminal Publication Closure Guarantee
 *
 * Every runtime failure path that might leave a session in a terminal status
 * with publication_state=null must route through ensureCanonicalTerminalClosure().
 *
 * Design constraints:
 *  - No infinite recursion: primary + one failure-envelope attempt maximum.
 *    A `closureAttempt` context flag prevents recursion.
 *  - No racing terminal writes: re-read before writing; skip if already closed.
 *  - Background catches must not throw: log and swallow on total failure.
 *  - Does not overwrite successful terminal outcomes.
 *  - Emits structured audit events for every outcome.
 */

import { writeCanonicalTerminalStatus } from "./four-layer-contract";
import {
  isTerminalOutcomeV2Enabled,
  persistTerminalOutcome,
  buildFailureEnvelopeOutcome,
} from "./terminal-outcome";
import { evaluateTerminalizationEligibility } from "./terminalization-eligibility";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

export type TerminalClosureReason =
  | "phase_loop_safety_net"
  | "watchdog_timeout"
  | "early_phase_stall"
  | "uncaught_iife_error"
  | "finalize_session_catch"
  | "fast_fail_gate"
  | "provider_abandon"
  | "synthesis_crash"
  // Task #1610: fallback when writeCanonicalTerminalStatus itself throws inside a catch block
  // (phase-controller.ts phase-gate advisory/reentry/cap-exhausted paths).
  | "canonical_write_failed"
  // Task #1626: startup orphan paths — session had progress but no recoverable input,
  // or auto-resume setup/execution failed with no further processing scheduled.
  | "startup_orphan_no_input"
  | "startup_resume_failed";

export type ClosureAttempt = "primary" | "failure_envelope";

export interface MinimalTerminalClosureStorage {
  getSession(id: number): Promise<{ status?: string | null; publicationState?: string | null; adaptiveIntelligence?: unknown } | null | undefined>;
  createAuditLog(entry: { sessionId: number; action: string; details?: Record<string, unknown> | null }): Promise<unknown>;
  updateSessionStatus(id: number, status: string, phaseIndex?: number): Promise<unknown>;
  // Task #1661: Optional — when present, used instead of updateSessionStatus in V1 failure
  // paths to ensure publication_state = COALESCE(publication_state, 'failed') is written.
  // The real storage always provides this. Injected test storages must provide it too.
  markSessionFailedWithRetry?(sessionId: number, phaseIndex: number, errorMessage?: string): Promise<unknown>;
}

export interface EnsureCanonicalTerminalClosureInput {
  sessionId: number;
  reason: TerminalClosureReason;
  source?: string;
  originalError?: unknown;
  phaseIndex?: number;
  _closureAttempt?: ClosureAttempt;
  _storage?: MinimalTerminalClosureStorage;
}

export interface EnsureCanonicalTerminalClosureResult {
  skipped: boolean;
  skipReason?: string;
  persisted: boolean;
  attempted: boolean;
  publicationState?: string;
  /**
   * True when `skipped: true` is caused by an infrastructure failure (storage
   * unavailable, DB read error) rather than an expected idempotency skip
   * (session already closed, non-intervening status). Callers that suppress
   * expected skips must still alert on infrastructure failures.
   */
  infrastructureFailure?: boolean;
}

const TERMINAL_STATUSES_WITH_EXPECTED_PUBLICATION = new Set([
  "failed",
  "completed",
  "completed_with_errors",
  "knowledge_gap",
  "hardlocked",
  "hardlocked_reviewable",
]);

function isAlreadyTerminalCoherent(sess: {
  status?: string | null;
  publicationState?: string | null;
  adaptiveIntelligence?: unknown;
}): { closed: boolean; reason: string } {
  if (typeof sess.publicationState === "string" && sess.publicationState.length > 0) {
    return { closed: true, reason: "publication_state_non_null" };
  }
  const ai = (sess.adaptiveIntelligence as AdaptiveIntelligenceShape | null | undefined) ?? {};
  if (ai.terminalStateLocked === true) {
    return { closed: true, reason: "terminal_state_locked" };
  }
  const terminalOutcome = ai.terminalOutcome as Record<string, unknown> | undefined;
  if (
    terminalOutcome &&
    typeof terminalOutcome.publicationState === "string" &&
    terminalOutcome.publicationState.length > 0
  ) {
    return { closed: true, reason: "v2_terminal_outcome_in_ai" };
  }
  return { closed: false, reason: "" };
}

async function _getStorageSingleton(): Promise<MinimalTerminalClosureStorage> {
  const mod = await import("../../storage");
  return mod.storage as unknown as MinimalTerminalClosureStorage;
}

/**
 * Ensures canonical terminal closure for a session that may have reached
 * a terminal status without going through the V2 publication persistence path.
 *
 * Never throws. If all closure attempts fail, logs TERMINAL_CLOSURE_FAILED_UNRECOVERABLE
 * and returns { persisted: false, attempted: true }.
 */
export async function ensureCanonicalTerminalClosure(
  input: EnsureCanonicalTerminalClosureInput,
): Promise<EnsureCanonicalTerminalClosureResult> {
  const {
    sessionId,
    reason,
    source = reason,
    originalError,
    phaseIndex = -1,
  } = input;
  const closureAttempt = input._closureAttempt ?? "primary";

  let storageImpl: MinimalTerminalClosureStorage;
  try {
    storageImpl = input._storage ?? (await _getStorageSingleton());
  } catch (importErr) {
    console.error(
      `[TERMINAL-CLOSURE] session=${sessionId}: failed to resolve storage singleton:`,
      importErr instanceof Error ? importErr.message : String(importErr),
    );
    return { skipped: true, skipReason: "storage_unavailable", persisted: false, attempted: false, infrastructureFailure: true };
  }

  const auditLog = async (action: string, details: Record<string, unknown>): Promise<void> => {
    try {
      await storageImpl.createAuditLog({ sessionId, action, details });
    } catch (auditErr) {
      console.error(
        `[TERMINAL-CLOSURE] session=${sessionId}: audit log write failed for action=${action}:`,
        auditErr instanceof Error ? auditErr.message : String(auditErr),
      );
    }
  };

  // ─── Step A: Re-read session ────────────────────────────────────────────
  let sess: Awaited<ReturnType<typeof storageImpl.getSession>>;
  try {
    sess = await storageImpl.getSession(sessionId);
  } catch (readErr) {
    await auditLog("TERMINAL_CLOSURE_GUARANTEE_SKIPPED", {
      sessionId,
      source,
      reason,
      skipReason: "session_read_error",
      errorMessage: readErr instanceof Error ? readErr.message : String(readErr),
    });
    return { skipped: true, skipReason: "session_read_error", persisted: false, attempted: false, infrastructureFailure: true };
  }

  if (!sess) {
    await auditLog("TERMINAL_CLOSURE_GUARANTEE_SKIPPED", {
      sessionId,
      source,
      reason,
      skipReason: "session_not_found",
    });
    return { skipped: true, skipReason: "session_not_found", persisted: false, attempted: false };
  }

  // ─── Step B: Check already closed ──────────────────────────────────────
  const coherenceCheck = isAlreadyTerminalCoherent(sess);
  if (coherenceCheck.closed) {
    await auditLog("TERMINAL_CLOSURE_GUARANTEE_SKIPPED", {
      sessionId,
      source,
      reason,
      skipReason: coherenceCheck.reason,
      sessionStatus: sess.status,
    });
    return {
      skipped: true,
      skipReason: coherenceCheck.reason,
      persisted: false,
      attempted: false,
    };
  }

  const statusStr = String(sess.status ?? "");
  if (statusStr !== "in_progress" && !TERMINAL_STATUSES_WITH_EXPECTED_PUBLICATION.has(statusStr)) {
    await auditLog("TERMINAL_CLOSURE_GUARANTEE_SKIPPED", {
      sessionId,
      source,
      reason,
      skipReason: "non_intervening_status",
      sessionStatus: statusStr,
    });
    return {
      skipped: true,
      skipReason: "non_intervening_status",
      persisted: false,
      attempted: false,
    };
  }

  const priorStatus = sess.status;
  const priorPublicationState = sess.publicationState ?? null;

  const errorMessage =
    originalError instanceof Error
      ? originalError.message
      : typeof originalError === "string"
        ? originalError
        : `terminal_closure_triggered: ${reason}`;

  // ─── Step C: Primary canonical closure ─────────────────────────────────
  try {
    // Task #2452 — terminalization eligibility guard on the primary closure path.
    // Applies to both V2 and V1 paths. Reads synthesis state from the session's
    // adaptiveIntelligence. Only defers when synthesis IS actively in progress
    // (scheduled | running) AND there is no I-4 legitimate terminal blocker.
    // All other synthesis states (completed, failed, cancelled, not_scheduled)
    // are always eligible to terminate — no check is needed.
    {
      const _tcAi = (sess?.adaptiveIntelligence as AdaptiveIntelligenceShape | null | undefined) ?? {};
      const _tcSynthStatus = typeof _tcAi.synthesisStatus === "string" ? _tcAi.synthesisStatus : null;
      if (_tcSynthStatus === "scheduled" || _tcSynthStatus === "running") {
        const _tcSynthState: import("./terminalization-eligibility").SynthesisState = _tcSynthStatus;
        const _tcEligResult = evaluateTerminalizationEligibility({
          sessionId,
          reachablePlannedPhaseIds: [],
          terminalPhaseIds: [],
          unsettledPhaseIds: [],
          canonicalEligibleArtifactIds: [],
          rejectedArtifacts: [],
          synthesisRequired: true,
          synthesisState: _tcSynthState,
          providerExhausted:
            _tcAi.primaryProviderUnavailable === true ||
            reason === "provider_abandon",
          userCancelled: false,
          hardSafetyBlocked:
            _tcAi.hardSafetyBlock === true ||
            _tcAi.safetyHardBlock === true,
        });
        if (!_tcEligResult.eligible) {
          await auditLog("TERMINAL_CLOSURE_GUARANTEE_SKIPPED", {
            sessionId,
            source,
            reason,
            skipReason: "terminalization_eligibility_deferred",
            eligibilityAction: _tcEligResult.action,
            eligibilityReason: _tcEligResult.reason,
            synthesisStatus: _tcSynthStatus,
          });
          return {
            skipped: true,
            skipReason: "terminalization_eligibility_deferred",
            persisted: false,
            attempted: false,
          };
        }
      }
    }

    if (isTerminalOutcomeV2Enabled()) {
      await writeCanonicalTerminalStatus({
        sessionId,
        reason: "infrastructure_failure",
        inputs: {
          hasDeliverable: false,
          hardWithheld: false,
          certificationBlocked: false,
          infrastructureFailed: true,
        },
        storage: storageImpl as {
          updateSessionStatus: (id: number, status: string, phaseIndex: number) => Promise<unknown>;
        },
        phaseIndex,
      });
    } else {
      // Task #1661: Use markSessionFailedWithRetry (COALESCE guard) when available
      // so publication_state = COALESCE(publication_state, 'failed') is always written.
      // Falls back to updateSessionStatus only for legacy injected-storage test fixtures
      // that have not yet been updated to expose markSessionFailedWithRetry.
      if (typeof storageImpl.markSessionFailedWithRetry === "function") {
        const didPersist = await storageImpl.markSessionFailedWithRetry(sessionId, phaseIndex);
        if (didPersist === false) {
          // All retries exhausted without a committed write — throw so the
          // failure envelope path fires instead of falsely reporting success.
          throw new Error("markSessionFailedWithRetry returned false: all retries exhausted without persisting canonical closure");
        }
      } else {
        await storageImpl.updateSessionStatus(sessionId, "failed", phaseIndex);
      }
    }

    await auditLog("TERMINAL_CLOSURE_GUARANTEE_APPLIED", {
      sessionId,
      source,
      reason,
      publicationState: "failed",
      finalStatus: "failed",
      outputStatus: "failed",
      priorStatus,
      priorPublicationState,
      attempt: closureAttempt,
      closureSource: reason,
      errorMessage: errorMessage.slice(0, 500),
    });

    return { skipped: false, persisted: true, attempted: true, publicationState: "failed" };
  } catch (primaryErr) {
    // ─── Step D: Primary closure failed — audit and try failure envelope ──
    const primaryErrMessage =
      primaryErr instanceof Error ? primaryErr.message : String(primaryErr);

    await auditLog("TERMINAL_CLOSURE_PRIMARY_FAILED", {
      sessionId,
      source,
      reason,
      errorClass:
        primaryErr instanceof Error ? primaryErr.constructor.name : "UnknownError",
      errorMessage: primaryErrMessage.slice(0, 500),
      attempt: closureAttempt,
    });

    console.error(
      `[TERMINAL-CLOSURE] session=${sessionId} source=${source} reason=${reason}: ` +
        `primary closure failed (attempt=${closureAttempt}): ${primaryErrMessage}`,
    );

    if (closureAttempt === "failure_envelope") {
      await auditLog("TERMINAL_CLOSURE_FAILED_UNRECOVERABLE", {
        sessionId,
        source,
        reason,
        primaryError: primaryErrMessage.slice(0, 500),
        fallbackError: "failure_envelope_was_already_in_progress",
      });
      return { skipped: false, persisted: false, attempted: true };
    }

    // ─── Attempt failure envelope ───────────────────────────────────────
    // Re-read session before fallback attempt — a concurrent writer may have
    // already closed the session between the primary failure and now.
    // Skip the failure envelope if the session is now terminal-coherent to
    // avoid overwriting a successfully concurrent terminal outcome (spec: "do
    // not overwrite successful terminal outcomes").
    try {
      let preEnvelopeSess: Awaited<ReturnType<typeof storageImpl.getSession>>;
      try {
        preEnvelopeSess = await storageImpl.getSession(sessionId);
      } catch (err: unknown) {
        console.warn('[TERMINAL-CLOSURE] getSession failed (non-fatal):', err instanceof Error ? err.message : String(err));
        preEnvelopeSess = null;
      }
      if (preEnvelopeSess) {
        const preEnvelopeCheck = isAlreadyTerminalCoherent(preEnvelopeSess);
        if (preEnvelopeCheck.closed) {
          await auditLog("TERMINAL_CLOSURE_GUARANTEE_SKIPPED", {
            sessionId,
            source,
            reason,
            skipReason: `pre_envelope_reread_already_closed:${preEnvelopeCheck.reason}`,
            attempt: "failure_envelope",
          });
          return { skipped: true, skipReason: `pre_envelope_reread_already_closed:${preEnvelopeCheck.reason}`, persisted: false, attempted: true };
        }
      }

      if (isTerminalOutcomeV2Enabled()) {
        // Task #2445 — terminalization eligibility check (terminal-closure wiring).
        // The stall path is a legitimate I-4 terminal blocker: providerExhausted=true
        // makes step 1 fire (eligible:true) so this never blocks closure. The call
        // provides the accountability trail required by the single-authority contract.
        {
          const _tcEligResult = evaluateTerminalizationEligibility({
            sessionId,
            reachablePlannedPhaseIds: [],
            terminalPhaseIds: [],
            unsettledPhaseIds: [],
            canonicalEligibleArtifactIds: [],
            rejectedArtifacts: [],
            synthesisRequired: false,
            synthesisState: "not_scheduled",
            providerExhausted: true,
            userCancelled: false,
            hardSafetyBlocked: false,
          });
          if (!_tcEligResult.eligible) {
            // Should never occur (providerExhausted=true → step 1 → proceed).
            // Log and continue to preserve the terminal-closure guarantee.
            console.error(
              JSON.stringify({
                event: "terminalization_evidence_incomplete",
                site: "terminal-closure",
                sessionId,
                action: _tcEligResult.action,
                reason: _tcEligResult.reason,
              }),
            );
          }
        }
        const fullStorage = await import("../../storage");
        const envelope = buildFailureEnvelopeOutcome({
          sessionId,
          errorMessage: errorMessage.slice(0, 500),
          errorClass: "TerminalClosureGuaranteeEnvelope",
        });
        await persistTerminalOutcome(fullStorage.storage as never, envelope);
      } else {
        // Task #1661: Use markSessionFailedWithRetry (COALESCE guard) when available.
        if (typeof storageImpl.markSessionFailedWithRetry === "function") {
          const envelopePersisted = await storageImpl.markSessionFailedWithRetry(sessionId, phaseIndex);
          if (envelopePersisted === false) {
            // Failure envelope write also exhausted all retries — throw so the
            // outer catch emits TERMINAL_CLOSURE_FAILED_UNRECOVERABLE instead of
            // falsely logging GUARANTEE_APPLIED with persisted=true.
            throw new Error("failure_envelope markSessionFailedWithRetry returned false: all retries exhausted");
          }
        } else {
          await storageImpl.updateSessionStatus(sessionId, "failed", phaseIndex);
        }
      }

      await auditLog("TERMINAL_CLOSURE_GUARANTEE_APPLIED", {
        sessionId,
        source,
        reason,
        publicationState: "failed",
        finalStatus: "failed",
        outputStatus: "failed",
        priorStatus,
        priorPublicationState,
        attempt: "failure_envelope",
        closureSource: reason,
        errorMessage: errorMessage.slice(0, 500),
        viaFailureEnvelope: true,
      });

      return {
        skipped: false,
        persisted: true,
        attempted: true,
        publicationState: "failed",
      };
    } catch (fallbackErr) {
      // ─── Step E: Both attempts failed — log and swallow ───────────────
      const fallbackErrMessage =
        fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);

      console.error(
        `[TERMINAL-CLOSURE][UNRECOVERABLE] session=${sessionId} source=${source} reason=${reason}: ` +
          `both primary and failure_envelope attempts failed. ` +
          `primaryErr=${primaryErrMessage} fallbackErr=${fallbackErrMessage}`,
      );

      await auditLog("TERMINAL_CLOSURE_FAILED_UNRECOVERABLE", {
        sessionId,
        source,
        reason,
        primaryError: primaryErrMessage.slice(0, 500),
        fallbackError: fallbackErrMessage.slice(0, 500),
      }).catch((err: unknown) => console.warn('[TERMINAL-CLOSURE] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));

      return { skipped: false, persisted: false, attempted: true };
    }
  }
}
