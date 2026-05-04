// ═══════════════════════════════════════════════════════════════════════════
// SESSION STATE TRANSITIONS — Task #760
//
// Explicit named functions for every interlayer transition. These are the
// recommended write path: callers should not assemble (status, finalStatus,
// outputStatus, failureReason) tuples by hand. The persistence layer also
// validates the resulting tuple via isCanonicalCombination so any caller
// that bypasses these helpers and writes a forbidden combination is
// rejected at the storage boundary.
// ═══════════════════════════════════════════════════════════════════════════

import type { Session } from "@shared/schema";
import { storage } from "../../storage";
import { mirrorSessionStatusToSnapshot } from "./execution-context";
import {
  SESSION_STATUS,
  FINAL_STATUS,
  OUTPUT_STATUS,
  type SessionStatus,
} from "../../../shared/session-state-machine";
import {
  isTerminalOutcomeV2Enabled,
  persistTerminalOutcome,
  buildFailureEnvelopeOutcome,
  resolveTerminalOutcome,
  type TerminalOutcomePublicationState,
} from "./terminal-outcome";
import {
  publicationStateToStatus,
  publicationStateToValidationResult,
} from "../../../shared/terminal-outcome";

export interface TerminalTransitionResult {
  status: SessionStatus;
}

// ─── V2 BYPASS HELPERS (Task #1048 activation) ──────────────────────────
// Each transition under TERMINAL_OUTCOME_V2 routes through the single
// V2 writer instead of issuing two separate storage writes. The V2
// writer's atomic transaction performs the status + finalization +
// publication-state updates together, eliminating the partial-state
// window the legacy two-write pattern can produce.

async function v2RouteTerminal(
  sessionId: number,
  pubState: TerminalOutcomePublicationState,
  reason: string | null,
): Promise<void> {
  const session = await storage.getSession(sessionId).catch(() => null);
  // ─── LOCK CHECK (parity with persistCanonicalTerminalState) ──────────
  // If the session is already terminal-locked, the V2 writer must not
  // overwrite the existing verdict. This mirrors the lock-honoring guard
  // in persistCanonicalTerminalState so v2RouteTerminal cannot regress
  // the immutability invariant the legacy path enforced.
  const _ai0 = (session?.adaptiveIntelligence as Record<string, unknown> | null) || {};
  if (_ai0.terminalStateLocked === true) {
    return;
  }
  const synth = (session?.synthesizedOutput || "") as string;
  const std = (session?.standardOutput || "") as string;
  const ai = _ai0;
  // userInput is a runtime-added field on session rows (not on the formal
  // Drizzle schema); cast through the row to access it safely.
  const userInput = ((session as Record<string, unknown> | null)?.userInput as string | undefined) || "";
  // v1-read-allow: Task #1260 — this is a *producer* read used to
  // synthesize the V1-shaped resolver input *before* the V2 envelope
  // exists (it feeds resolveTerminalOutcome below). It is NOT a
  // consumer read of a persisted V2 envelope's mirror — the resolver
  // owns merging this signal into the V2 outcome. Required because
  // `session-state-transitions.ts` is no longer on the file-level
  // allowlist of `tests/unit/v1-direct-read-static-guard.test.ts`.
  const fpa = (ai.finalPublicAnswer as string | null | undefined) || null;
  const outcome =
    pubState === "failed"
      ? buildFailureEnvelopeOutcome({
          sessionId,
          errorMessage: reason || "session_failed",
          errorClass: "SessionStateTransition",
        })
      : resolveTerminalOutcome({
          sessionId,
          userInput,
          standardOutput: std || null,
          synthesizedOutput: synth || fpa || null,
          routeFamily: session?.routeFamily ?? null,
        });
  // When forcing publicationState we MUST also override the dependent
  // fields (reasonCode, validationResult, status) to keep the per-state
  // compatibility invariants in shared/terminal-outcome satisfied —
  // otherwise persistTerminalOutcome will reject the write.
  //
  // VOCAB: this is the V2-CLEAN dispatch path — it writes V2-spec
  // reason codes (drawn from TERMINAL_OUTCOME_REASON_CODES) and the
  // V2-spec ValidationResult enum. The legacy column-vocab values
  // (e.g. ADVISORY_R6_FIELD_PROJECTION_GAP / "passed") are written
  // ONLY by persistCanonicalTerminalState (the legacy chokepoint that
  // preserves Task #1034's column↔mirror parity contract). The two
  // vocabularies coexist by design: V2-clean callers use V2 codes,
  // legacy-preservation callers use legacy codes.
  // Task #1250 (PUBLISH_MATRIX rule #5): the V2-clean dispatch path's
  // default withheld reason is the structural-thinness bucket, mirroring
  // the legacy chokepoint's `defaultColumnFieldsFor` default. Stronger
  // blockers (validator, safety, contradiction, missing-core) come from
  // their own writers and override this default; the bare WITHHELD_OTHER
  // catch-all would fail the matrix harness's Rule #5 specific-blocker
  // allowlist.
  const defaultReasonCodeFor = (p: TerminalOutcomePublicationState) =>
    p === "certified" ? "CERTIFIED" :
    p === "advisory" ? "ADVISORY_TRUST_DEGRADED" :
    p === "withheld" ? "WITHHELD_EMPTY_OR_INVALID" :
    "RUNTIME_FAILURE";
  const aligned =
    outcome.publicationState === pubState
      ? outcome
      : {
          ...outcome,
          publicationState: pubState,
          status: publicationStateToStatus(pubState),
          publicationReasonCode: defaultReasonCodeFor(pubState),
          validationResult: publicationStateToValidationResult(pubState),
        };
  await persistTerminalOutcome(storage, aligned);
}

/** The clean-completion path: synthesized output present, certification clean. */
export async function markSessionCompleted(sessionId: number, phaseIndex: number): Promise<TerminalTransitionResult> {
  if (isTerminalOutcomeV2Enabled()) {
    await v2RouteTerminal(sessionId, "certified", null);
    return { status: SESSION_STATUS.COMPLETED };
  }
  await storage.updateSessionFinalizationStatus(sessionId, FINAL_STATUS.CERTIFIED, OUTPUT_STATUS.DELIVERED, null);
  await storage.updateSessionStatus(sessionId, SESSION_STATUS.COMPLETED, phaseIndex);
  return { status: SESSION_STATUS.COMPLETED };
}

/** Output is present and usable but certification was blocked or downgraded. */
export async function degradeSession(sessionId: number, phaseIndex: number, reason: string): Promise<TerminalTransitionResult> {
  if (isTerminalOutcomeV2Enabled()) {
    await v2RouteTerminal(sessionId, "advisory", reason);
    return { status: SESSION_STATUS.COMPLETED_WITH_ERRORS };
  }
  await storage.updateSessionFinalizationStatus(sessionId, FINAL_STATUS.DEGRADED, OUTPUT_STATUS.DEGRADED, reason);
  await storage.updateSessionStatus(sessionId, SESSION_STATUS.COMPLETED_WITH_ERRORS, phaseIndex);
  return { status: SESSION_STATUS.COMPLETED_WITH_ERRORS };
}

/** Hard integrity violation — no deliverable will be produced. */
export async function hardlockSession(
  sessionId: number,
  phaseIndex: number,
  reason: string,
  reviewable: boolean = false,
): Promise<TerminalTransitionResult> {
  if (isTerminalOutcomeV2Enabled()) {
    // Hardlock collapses to V2 "failed" — terminal, public-safe envelope.
    await v2RouteTerminal(sessionId, "failed", reason);
    return { status: reviewable ? SESSION_STATUS.HARDLOCKED_REVIEWABLE : SESSION_STATUS.HARDLOCKED };
  }
  await storage.updateSessionFinalizationStatus(sessionId, FINAL_STATUS.HARDLOCKED, OUTPUT_STATUS.HARDLOCKED, reason);
  const target = reviewable ? SESSION_STATUS.HARDLOCKED_REVIEWABLE : SESSION_STATUS.HARDLOCKED;
  await storage.updateSessionStatus(sessionId, target, phaseIndex);
  return { status: target };
}

/** Deliberate ADES enforcement withhold — distinct from a failure. */
export async function withholdSession(sessionId: number, phaseIndex: number, reason: string): Promise<TerminalTransitionResult> {
  if (isTerminalOutcomeV2Enabled()) {
    await v2RouteTerminal(sessionId, "withheld", reason);
    return { status: SESSION_STATUS.KNOWLEDGE_GAP };
  }
  await storage.updateSessionFinalizationStatus(sessionId, FINAL_STATUS.KNOWLEDGE_GAP, OUTPUT_STATUS.WITHHELD, reason);
  await storage.updateSessionStatus(sessionId, SESSION_STATUS.KNOWLEDGE_GAP, phaseIndex);
  return { status: SESSION_STATUS.KNOWLEDGE_GAP };
}

/** Infrastructure-level / unexpected error path. */
export async function failSession(sessionId: number, phaseIndex: number, reason: string): Promise<TerminalTransitionResult> {
  if (isTerminalOutcomeV2Enabled()) {
    await v2RouteTerminal(sessionId, "failed", reason);
    return { status: SESSION_STATUS.FAILED };
  }
  await storage.updateSessionFinalizationStatus(sessionId, FINAL_STATUS.FAILED, OUTPUT_STATUS.FAILED, reason);
  await storage.updateSessionStatus(sessionId, SESSION_STATUS.FAILED, phaseIndex);
  return { status: SESSION_STATUS.FAILED };
}

/**
 * Task #1186 (T001): Snapshot-aware wrapper for `storage.updateSessionStatus`.
 *
 * Lives in this file (rather than `execution-context.ts`) because the
 * terminal-writer-uniqueness check requires every site that invokes the
 * canonical session-status writer to live in the explicit allow-list of
 * writer files. This wrapper performs the canonical write through
 * `storage.updateSessionStatus(...)` and then mirrors the resulting
 * `(status, currentPhaseIndex)` onto the active phase snapshot via
 * `mirrorSessionStatusToSnapshot`, so subsequent snapshot-authoritative
 * reads in the same async chain see the post-write state without a
 * re-fetch. No new write semantics are introduced — the canonical writer
 * (server/storage.ts → updateSessionStatus) remains the single source
 * of truth, and the V2 chokepoint continues to police every terminal
 * transition.
 */
export async function setSessionStatusTracked(
  sessionId: number,
  status: string,
  phaseIndex?: number,
  adminOverride: boolean = false,
  expectedStatus?: string,
): Promise<Session> {
  const result = await storage.updateSessionStatus(
    sessionId,
    status,
    phaseIndex,
    adminOverride,
    expectedStatus,
  );
  mirrorSessionStatusToSnapshot(sessionId, result.status, result.currentPhaseIndex);
  return result;
}
