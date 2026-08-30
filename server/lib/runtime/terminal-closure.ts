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

import { evaluateTerminalizationEligibility } from "./terminalization-eligibility";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";
import {
  isSuccessfulTerminalTruthWriteReceipt,
  parseTerminalTruthWriteReceipt,
} from "@shared/terminal-write-receipt";
import { createHash } from "node:crypto";
import {
  appendFailureAuthoritySecondaryCause,
  classifyFailureAuthoritySecondaryStage,
  type FailureAuthorityEnvelope,
} from "@shared/failure-authority";

export type TerminalClosureReason =
  | "phase_loop_safety_net"
  | "watchdog_timeout"
  | "early_phase_stall"
  | "uncaught_iife_error"
  | "finalize_session_catch"
  | "fast_fail_gate"
  | "provider_abandon"
  | "user_requested_stop"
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
  getSession(id: number): Promise<{
    status?: string | null;
    publicationState?: string | null;
    terminalDecisionId?: string | null;
    terminalDecisionBodySha256?: string | null;
    adaptiveIntelligence?: unknown;
  } | null | undefined>;
  createAuditLog(entry: { sessionId: number; action: string; details?: Record<string, unknown> | null }): Promise<unknown>;
  updateSessionStatus(id: number, status: string, phaseIndex?: number): Promise<unknown>;
  // Task #1661: Optional — when present, used instead of updateSessionStatus in V1 failure
  // paths to ensure publication_state = COALESCE(publication_state, 'failed') is written.
  // The real storage always provides this. Injected test storages must provide it too.
  markSessionFailedWithRetry?(sessionId: number, phaseIndex: number, errorMessage?: string): Promise<unknown>;
  persistNonDeliveryTerminalDecision?(args: {
    sessionId: number;
    publicationState: "failed" | "withheld";
    terminalClass?: "failed" | "knowledge_gap" | "hardlocked" | "hardlocked_reviewable";
    failureReason: string | null;
    publicationReasonCode?: string;
    source: string;
    currentPhaseIndex?: number;
    standardError?: string;
    failureAuthority?: FailureAuthorityEnvelope;
  }): Promise<unknown>;
}

export interface EnsureCanonicalTerminalClosureInput {
  sessionId: number;
  reason: TerminalClosureReason;
  source?: string;
  originalError?: unknown;
  phaseIndex?: number;
  _closureAttempt?: ClosureAttempt;
  _storage?: MinimalTerminalClosureStorage;
  /** Preserved terminal tuple and immutable semantic primary from the first handler. */
  failureAuthority?: FailureAuthorityEnvelope;
  /**
   * Task #2753 repair — watchdog claim retention.
   *
   * When provided the watchdog has already atomically reclaimed the
   * finalization claim (`finalization_claimed_by = watchdogClaimId`) and
   * is retaining it through recovery. `persistTerminalOutcome` uses this
   * ID as an inherited claim instead of calling `tryClaimFinalization`.
   *
   * The caller (routes.ts BUG-006 block) is responsible for releasing the
   * claim via `storage.clearFinalizationClaim(sessionId, watchdogClaimId)`
   * in a `finally` block after this function returns.
   */
  watchdogClaimId?: string;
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
  failureAuthority?: FailureAuthorityEnvelope;
}

export interface TerminalWriteReceiptLike {
  disposition?: unknown;
  committed?: unknown;
  skipped?: unknown;
  conflict?: unknown;
}

const EMPTY_BODY_SHA256 = createHash("sha256").update("", "utf8").digest("hex");

/**
 * Normalize the narrow receipt shape used by terminal writers. Legacy writers
 * returned a status string, so an unknown receipt must be verified by a
 * durable re-read; it must never be interpreted as success by itself.
 */
export function interpretTerminalWriteReceipt(value: unknown): "committed" | "skipped" | "conflict" | "unknown" {
  if (!value || typeof value !== "object") return "unknown";
  const receipt = value as TerminalWriteReceiptLike;
  if (receipt.conflict === true || receipt.disposition === "conflict") return "conflict";
  if (receipt.skipped === true || receipt.disposition === "skipped") return "skipped";
  if (
    receipt.committed === true ||
    receipt.disposition === "committed" ||
    receipt.disposition === "already_committed_same_decision"
  ) return "committed";
  return "unknown";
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
  let failureAuthority = input.failureAuthority;
  const appendSecondary = (
    fallbackStage: "heartbeat" | "lease" | "persistence" | "audit" | "diagnostic" | "terminal_closure",
    error: unknown,
  ): void => {
    if (!failureAuthority) return;
    failureAuthority = appendFailureAuthoritySecondaryCause(failureAuthority, {
      stage: classifyFailureAuthoritySecondaryStage(error, fallbackStage),
      errorClassName: error instanceof Error
        ? (error.name || error.constructor.name)
        : "UnknownError",
      errorMessage: error instanceof Error ? error.message : String(error),
    });
  };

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
      appendSecondary("audit", auditErr);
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
    appendSecondary("persistence", readErr);
    return { skipped: true, skipReason: "session_read_error", persisted: false, attempted: false, infrastructureFailure: true, failureAuthority };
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

  const errorMessage = failureAuthority?.primary.errorMessage ??
    (originalError instanceof Error
      ? originalError.message
      : typeof originalError === "string"
        ? originalError
        : `terminal_closure_triggered: ${reason}`);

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
          userCancelled: input.reason === "user_requested_stop",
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

    if (!storageImpl.persistNonDeliveryTerminalDecision) {
      throw new Error(
        "canonical non-delivery terminal writer is unavailable on injected storage",
      );
    }
    const terminal = failureAuthority?.terminal ?? {
      publicationState: "failed" as const,
      terminalClass: "failed" as const,
      publicationReasonCode: "RUNTIME_FAILURE",
    };
    const writeReceipt = await storageImpl.persistNonDeliveryTerminalDecision({
      sessionId,
      publicationState: terminal.publicationState,
      terminalClass: terminal.terminalClass,
      publicationReasonCode: terminal.publicationReasonCode,
      failureReason: errorMessage,
      source: `terminal-closure.${source}`,
      ...(phaseIndex >= 0 ? { currentPhaseIndex: phaseIndex } : {}),
      standardError: errorMessage,
      failureAuthority,
    });

    const parsedReceipt = parseTerminalTruthWriteReceipt(writeReceipt);
    if (
      !parsedReceipt ||
      !isSuccessfulTerminalTruthWriteReceipt(parsedReceipt) ||
      parsedReceipt.sessionId !== sessionId ||
      parsedReceipt.selectedBodySha256 !== EMPTY_BODY_SHA256
    ) {
      const receiptDisposition = interpretTerminalWriteReceipt(writeReceipt);
      await auditLog("TERMINAL_CLOSURE_GUARANTEE_SKIPPED", {
        sessionId, source, reason, skipReason: `terminal_write_${receiptDisposition}`,
      });
      return { skipped: true, skipReason: `terminal_write_${receiptDisposition}`, persisted: false, attempted: true };
    }
    const committedSession = await storageImpl.getSession(sessionId);
    if (
      committedSession?.status !== terminal.terminalClass ||
      committedSession.publicationState !== terminal.publicationState ||
      committedSession.terminalDecisionId !== parsedReceipt.canonicalPublicationDecisionId ||
      committedSession.terminalDecisionBodySha256 !== parsedReceipt.selectedBodySha256
    ) {
      await auditLog("TERMINAL_CLOSURE_GUARANTEE_SKIPPED", {
        sessionId,
        source,
        reason,
        skipReason: "terminal_write_not_durably_observed",
        receiptDisposition: parsedReceipt.disposition,
        receiptDecisionId: parsedReceipt.canonicalPublicationDecisionId,
        receiptBodySha256: parsedReceipt.selectedBodySha256,
        observedDecisionId: committedSession?.terminalDecisionId ?? null,
        observedBodySha256: committedSession?.terminalDecisionBodySha256 ?? null,
        observedStatus: committedSession?.status ?? null,
        observedPublicationState: committedSession?.publicationState ?? null,
      });
      return { skipped: true, skipReason: "terminal_write_not_durably_observed", persisted: false, attempted: true };
    }

    await auditLog("TERMINAL_CLOSURE_GUARANTEE_APPLIED", {
      sessionId,
      source,
      reason,
      publicationState: terminal.publicationState,
      finalStatus: terminal.terminalClass,
      outputStatus: terminal.publicationState,
      priorStatus,
      priorPublicationState,
      attempt: closureAttempt,
      closureSource: reason,
      errorMessage: errorMessage.slice(0, 500),
    });

    return { skipped: false, persisted: true, attempted: true, publicationState: terminal.publicationState, failureAuthority };
  } catch (primaryErr) {
    appendSecondary("persistence", primaryErr);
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
      return { skipped: false, persisted: false, attempted: true, failureAuthority };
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

      // Retry the same deterministic non-delivery decision. The storage helper
      // seals the same empty body and tuple, so a prior successful commit is an
      // idempotent same-decision receipt and a competing decision is a conflict.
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
          userCancelled: input.reason === "user_requested_stop",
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
      if (!storageImpl.persistNonDeliveryTerminalDecision) {
        throw new Error(
          "canonical non-delivery terminal writer is unavailable on injected storage",
        );
      }
      const terminal = failureAuthority?.terminal ?? {
        publicationState: "failed" as const,
        terminalClass: "failed" as const,
        publicationReasonCode: "RUNTIME_FAILURE",
      };
      const envelopeReceipt = await storageImpl.persistNonDeliveryTerminalDecision({
        sessionId,
        publicationState: terminal.publicationState,
        terminalClass: terminal.terminalClass,
        publicationReasonCode: terminal.publicationReasonCode,
        failureReason: errorMessage,
        source: `terminal-closure.${source}`,
        ...(phaseIndex >= 0 ? { currentPhaseIndex: phaseIndex } : {}),
        standardError: errorMessage,
        failureAuthority,
      });

      const parsedEnvelopeReceipt = parseTerminalTruthWriteReceipt(envelopeReceipt);
      if (
        !parsedEnvelopeReceipt ||
        !isSuccessfulTerminalTruthWriteReceipt(parsedEnvelopeReceipt) ||
        parsedEnvelopeReceipt.sessionId !== sessionId ||
        parsedEnvelopeReceipt.selectedBodySha256 !== EMPTY_BODY_SHA256
      ) {
        const envelopeDisposition = interpretTerminalWriteReceipt(envelopeReceipt);
        await auditLog("TERMINAL_CLOSURE_GUARANTEE_SKIPPED", {
          sessionId, source, reason, skipReason: `failure_envelope_${envelopeDisposition}`,
        });
        return { skipped: true, skipReason: `failure_envelope_${envelopeDisposition}`, persisted: false, attempted: true };
      }
      const envelopeSession = await storageImpl.getSession(sessionId);
      if (
        envelopeSession?.status !== terminal.terminalClass ||
        envelopeSession.publicationState !== terminal.publicationState ||
        envelopeSession.terminalDecisionId !== parsedEnvelopeReceipt.canonicalPublicationDecisionId ||
        envelopeSession.terminalDecisionBodySha256 !== parsedEnvelopeReceipt.selectedBodySha256
      ) {
        await auditLog("TERMINAL_CLOSURE_GUARANTEE_SKIPPED", {
          sessionId,
          source,
          reason,
          skipReason: "failure_envelope_not_durably_observed",
          receiptDisposition: parsedEnvelopeReceipt.disposition,
          receiptDecisionId: parsedEnvelopeReceipt.canonicalPublicationDecisionId,
          receiptBodySha256: parsedEnvelopeReceipt.selectedBodySha256,
          observedDecisionId: envelopeSession?.terminalDecisionId ?? null,
          observedBodySha256: envelopeSession?.terminalDecisionBodySha256 ?? null,
          observedStatus: envelopeSession?.status ?? null,
          observedPublicationState: envelopeSession?.publicationState ?? null,
        });
        return { skipped: true, skipReason: "failure_envelope_not_durably_observed", persisted: false, attempted: true };
      }

      await auditLog("TERMINAL_CLOSURE_GUARANTEE_APPLIED", {
        sessionId,
        source,
        reason,
        publicationState: terminal.publicationState,
        finalStatus: terminal.terminalClass,
        outputStatus: terminal.publicationState,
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
        publicationState: terminal.publicationState,
        failureAuthority,
      };
    } catch (fallbackErr) {
      appendSecondary("persistence", fallbackErr);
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

      return { skipped: false, persisted: false, attempted: true, failureAuthority };
    }
  }
}
