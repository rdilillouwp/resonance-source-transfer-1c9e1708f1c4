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
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

/** Structured reason code explaining whether this invocation owned the terminal write. */
export type TerminalTransitionDisposition =
  | "committed"         // This invocation wrote the terminal state.
  | "legacy_committed"  // This invocation wrote via the V1 legacy path.
  | "already_locked"    // Session was already terminal-locked before this call.
  | "claim_denied"      // Finalization claim was denied (another writer won the race).
  | "session_missing";  // Session was not found in the DB.

export interface TerminalTransitionResult {
  status: SessionStatus;
  /** True when this invocation successfully wrote the terminal state.
   *  False on any skip, race-lost, or idempotent no-op.  Credit restoration
   *  MUST gate on this field — unconditional restoration double-refunds. */
  applied: boolean;
  /** Structured reason code for applied=true/false. */
  disposition: TerminalTransitionDisposition;
  /** Set when the terminal write was skipped — either the finalization claim was
   *  denied (another writer won the race), the session was not found, or the
   *  session was already locked with an incompatible publication state.
   *  No database write occurred.  Callers MUST NOT emit recovery or success audit
   *  events when this flag is set. */
  skipped?: true;
  /** Set when terminalStateLocked=true and the already-locked publication state
   *  is compatible with the requested transition (idempotent repeat call).
   *  The session is already in the correct terminal state; no write was needed. */
  lockedIdempotent?: true;
}

// ─── V2 BYPASS HELPERS (Task #1048 activation) ──────────────────────────
// Each transition under TERMINAL_OUTCOME_V2 routes through the single
// V2 writer instead of issuing two separate storage writes. The V2
// writer's atomic transaction performs the status + finalization +
// publication-state updates together, eliminating the partial-state
// window the legacy two-write pattern can produce.

// Internal result shape returned by v2RouteTerminal to its callers.
// These flags are propagated into TerminalTransitionResult so watchdog
// and finalization callers can distinguish a confirmed write from a
// claim-denied skip or an idempotent no-op.
type _V2RouteResult = {
  applied: boolean;
  disposition: TerminalTransitionDisposition;
  skipped?: true;
  lockedIdempotent?: true;
};

// Maps a live session status to the publication state it represents.
// Used by the locked-state compatibility check so a re-entrant
// termination call on an already-locked session is only treated as
// idempotent when the requested pubState matches the locked state —
// not unconditionally.
function _lockedPublicationState(status: string): TerminalOutcomePublicationState | null {
  if (status === "completed") return "certified";
  if (status === "completed_with_errors") return "advisory";
  if (status === "knowledge_gap") return "withheld";
  if (
    status === "failed" ||
    status === "hardlocked" ||
    status === "hardlocked_reviewable"
  ) return "failed";
  return null;
}

async function v2RouteTerminal(
  sessionId: number,
  pubState: TerminalOutcomePublicationState,
  reason: string | null,
  reasonCodeOverride?: string | null,
): Promise<_V2RouteResult> {
  const session = await storage.getSession(sessionId).catch(() => null);
  if (!session) {
    console.warn(
      `[session-state-transitions] v2RouteTerminal: session ${sessionId} not found — skipping terminal write`,
    );
    return { applied: false, disposition: "session_missing", skipped: true };
  }
  // ─── LOCK CHECK (parity with persistCanonicalTerminalState) ──────────
  // If the session is already terminal-locked, inspect the locked state
  // for compatibility instead of silently returning void.
  //
  // ‣ Compatible (locked pub-state === requested pub-state) → idempotent
  //   success; caller may treat this as a no-op confirmation.
  // ‣ Incompatible → skip with skipped:true so the caller never emits
  //   recovery events or success logs for a write that did not happen.
  const _ai0 = (session?.adaptiveIntelligence as AdaptiveIntelligenceShape | null) || {};
  if (_ai0.terminalStateLocked === true) {
    const lockedPubState = _lockedPublicationState(session.status);
    if (lockedPubState === pubState) {
      return { applied: false, disposition: "already_locked", lockedIdempotent: true };
    }
    console.warn(
      `[session-state-transitions] v2RouteTerminal: session ${sessionId} locked ` +
      `as "${lockedPubState ?? session.status}" but caller requested "${pubState}" — skipping incompatible write`,
    );
    return { applied: false, disposition: "already_locked", skipped: true };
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
  // Task #1358: callers supplying a reasonCodeOverride (e.g. FAILED_RECOVERABLE,
  // FAILED_TERMINAL) get a structured failure taxonomy instead of the generic
  // RUNTIME_FAILURE bucket. The override must be in TERMINAL_OUTCOME_REASON_CODES
  // (enforced by assertTerminalOutcomeReasonCodeForWrite at the chokepoint).
  const effectiveReasonCode = reasonCodeOverride ?? defaultReasonCodeFor(pubState);
  // Task #1743 — ADVISORY_WITHOUT_CAUSE upstream fix.
  // When pubState="advisory" but the resolver returned a non-advisory outcome
  // (e.g. "withheld" / "certified"), the spread below copies
  // `outcome.advisoryCauses` which is `[]` on those paths. This produces an
  // advisory row with no cause, triggering ADVISORY_WITHOUT_CAUSE at
  // assertValidPublicationOutcome. Ensure at least one non-empty cause string
  // is present when overriding to advisory so the persist-layer invariant is
  // always satisfied at the source, complementing the chokepoint fallback in
  // persistTerminalOutcome (Task #1274-ext).
  const _resolvedAdvisoryCauses: string[] =
    Array.isArray(outcome.advisoryCauses) &&
    outcome.advisoryCauses.some((c) => typeof c === "string" && c.trim().length > 0)
      ? outcome.advisoryCauses
      : [reason || "Output produced with advisory confidence level."];
  const aligned =
    outcome.publicationState === pubState && !reasonCodeOverride
      ? outcome
      : {
          ...outcome,
          publicationState: pubState,
          status: publicationStateToStatus(pubState),
          publicationReasonCode: effectiveReasonCode,
          validationResult: publicationStateToValidationResult(pubState),
          // Always carry a non-empty cause when overriding to advisory.
          advisoryCauses: pubState === "advisory" ? _resolvedAdvisoryCauses : outcome.advisoryCauses,
        };
  const _persistResult = await persistTerminalOutcome(storage, aligned);
  if (_persistResult.skipped) {
    console.warn(
      `[session-state-transitions] v2RouteTerminal: session ${sessionId} ` +
      `persistTerminalOutcome returned skipped=true (finalization claim denied) — no write occurred`,
    );
    return { applied: false, disposition: "claim_denied", skipped: true };
  }
  return { applied: true, disposition: "committed" };
}

/** The clean-completion path: synthesized output present, certification clean. */
export async function markSessionCompleted(sessionId: number, phaseIndex: number): Promise<TerminalTransitionResult> {
  if (isTerminalOutcomeV2Enabled()) {
    const _r = await v2RouteTerminal(sessionId, "certified", null);
    if (_r.skipped) return { status: SESSION_STATUS.FAILED, applied: false, disposition: _r.disposition, skipped: true };
    if (_r.lockedIdempotent) return { status: SESSION_STATUS.COMPLETED, applied: false, disposition: "already_locked", lockedIdempotent: true };
    return { status: SESSION_STATUS.COMPLETED, applied: true, disposition: "committed" };
  }
  await storage.updateSessionFinalizationStatus(sessionId, FINAL_STATUS.CERTIFIED, OUTPUT_STATUS.DELIVERED, null);
  await storage.updateSessionStatus(sessionId, SESSION_STATUS.COMPLETED, phaseIndex);
  return { status: SESSION_STATUS.COMPLETED, applied: true, disposition: "legacy_committed" };
}

/** Output is present and usable but certification was blocked or downgraded. */
export async function degradeSession(sessionId: number, phaseIndex: number, reason: string): Promise<TerminalTransitionResult> {
  if (isTerminalOutcomeV2Enabled()) {
    const _r = await v2RouteTerminal(sessionId, "advisory", reason);
    if (_r.skipped) return { status: SESSION_STATUS.FAILED, applied: false, disposition: _r.disposition, skipped: true };
    if (_r.lockedIdempotent) return { status: SESSION_STATUS.COMPLETED_WITH_ERRORS, applied: false, disposition: "already_locked", lockedIdempotent: true };
    return { status: SESSION_STATUS.COMPLETED_WITH_ERRORS, applied: true, disposition: "committed" };
  }
  await storage.updateSessionFinalizationStatus(sessionId, FINAL_STATUS.DEGRADED, OUTPUT_STATUS.DEGRADED, reason);
  await storage.updateSessionStatus(sessionId, SESSION_STATUS.COMPLETED_WITH_ERRORS, phaseIndex);
  return { status: SESSION_STATUS.COMPLETED_WITH_ERRORS, applied: true, disposition: "legacy_committed" };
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
    const _r = await v2RouteTerminal(sessionId, "failed", reason);
    if (_r.skipped) return { status: SESSION_STATUS.FAILED, applied: false, disposition: _r.disposition, skipped: true };
    const _target = reviewable ? SESSION_STATUS.HARDLOCKED_REVIEWABLE : SESSION_STATUS.HARDLOCKED;
    if (_r.lockedIdempotent) return { status: _target, applied: false, disposition: "already_locked", lockedIdempotent: true };
    return { status: _target, applied: true, disposition: "committed" };
  }
  await storage.updateSessionFinalizationStatus(sessionId, FINAL_STATUS.HARDLOCKED, OUTPUT_STATUS.HARDLOCKED, reason);
  const target = reviewable ? SESSION_STATUS.HARDLOCKED_REVIEWABLE : SESSION_STATUS.HARDLOCKED;
  await storage.updateSessionStatus(sessionId, target, phaseIndex);
  return { status: target, applied: true, disposition: "legacy_committed" };
}

/** Deliberate ADES enforcement withhold — distinct from a failure. */
export async function withholdSession(sessionId: number, phaseIndex: number, reason: string): Promise<TerminalTransitionResult> {
  if (isTerminalOutcomeV2Enabled()) {
    const _r = await v2RouteTerminal(sessionId, "withheld", reason);
    if (_r.skipped) return { status: SESSION_STATUS.FAILED, applied: false, disposition: _r.disposition, skipped: true };
    if (_r.lockedIdempotent) return { status: SESSION_STATUS.KNOWLEDGE_GAP, applied: false, disposition: "already_locked", lockedIdempotent: true };
    return { status: SESSION_STATUS.KNOWLEDGE_GAP, applied: true, disposition: "committed" };
  }
  await storage.updateSessionFinalizationStatus(sessionId, FINAL_STATUS.KNOWLEDGE_GAP, OUTPUT_STATUS.WITHHELD, reason);
  await storage.updateSessionStatus(sessionId, SESSION_STATUS.KNOWLEDGE_GAP, phaseIndex);
  return { status: SESSION_STATUS.KNOWLEDGE_GAP, applied: true, disposition: "legacy_committed" };
}

/** Infrastructure-level / unexpected error path. */
export async function failSession(sessionId: number, phaseIndex: number, reason: string): Promise<TerminalTransitionResult> {
  if (isTerminalOutcomeV2Enabled()) {
    const _r = await v2RouteTerminal(sessionId, "failed", reason);
    if (_r.skipped) return { status: SESSION_STATUS.FAILED, applied: false, disposition: _r.disposition, skipped: true };
    if (_r.lockedIdempotent) return { status: SESSION_STATUS.FAILED, applied: false, disposition: "already_locked", lockedIdempotent: true };
    return { status: SESSION_STATUS.FAILED, applied: true, disposition: "committed" };
  }
  await storage.updateSessionFinalizationStatus(sessionId, FINAL_STATUS.FAILED, OUTPUT_STATUS.FAILED, reason);
  await storage.updateSessionStatus(sessionId, SESSION_STATUS.FAILED, phaseIndex);
  return { status: SESSION_STATUS.FAILED, applied: true, disposition: "legacy_committed" };
}

// ─── Task #1358 — Explicit failed-state transition helpers ────────────────────
//
// `markSessionFailedRecoverable` is used when a transient infrastructure fault
// (AI provider error, concurrency-queue timeout, transient DB error) prevents
// completion but a retry may succeed. It stamps the session `failed` through
// the V2 chokepoint and records structured `failedRecoverableEvidence` in
// `adaptiveIntelligence` so the retry surface and admin dashboard can render
// a human-readable reason and retry button.
//
// `markSessionFailedTerminal` is used when a permanent failure condition is
// detected (corrupt input that cannot be repaired, budget exhausted with no
// output, synthesis recovery exhausted). It stamps the session `failed` and
// records `failedTerminalEvidence` so audit consumers can distinguish permanent
// from transient failures without scanning raw failure reasons.

export interface FailedRecoverableEvidence {
  errorClass: string;
  errorPhase?: string | null;
  reason: string;
  recoverable: true;
  userVisibleImpact: string;
  retryAvailable: boolean;
  detectedAt: string;
}

export interface FailedTerminalEvidence {
  errorClass: string;
  errorPhase?: string | null;
  reason: string;
  recoverable: false;
  userVisibleImpact: string;
  retryAvailable: false;
  detectedAt: string;
}

export async function markSessionFailedRecoverable(
  sessionId: number,
  phaseIndex: number,
  reason: string,
  evidence: Omit<FailedRecoverableEvidence, "detectedAt" | "recoverable" | "retryAvailable">,
): Promise<TerminalTransitionResult> {
  const ev: FailedRecoverableEvidence = {
    ...evidence,
    recoverable: true,
    retryAvailable: true,
    detectedAt: new Date().toISOString(),
  };
  // Stamp evidence into adaptiveIntelligence before failing so admin can see it.
  await storage.updateSessionAdaptiveIntelligence(sessionId, {
    failedRecoverableEvidence: ev,
    failedRecoverableAt: ev.detectedAt,
    // Task #1358: terminalClass discriminator so downstream metrics/audit can
    // distinguish this from FAILED_TERMINAL and the generic RUNTIME_FAILURE bucket
    // without scanning raw reason strings.
    terminalClass: "failed_recoverable",
  }).catch(err =>
    console.warn(`[STATE-TRANSITION] Session ${sessionId}: failed to write failedRecoverableEvidence:`, err),
  );
  console.warn(
    `[STATE-TRANSITION] Session ${sessionId}: marking failed_recoverable — class=${ev.errorClass} phase=${ev.errorPhase ?? "?"} reason=${ev.reason}`,
  );
  // Route through V2 with FAILED_RECOVERABLE reason code (distinct from RUNTIME_FAILURE).
  if (isTerminalOutcomeV2Enabled()) {
    const _r = await v2RouteTerminal(sessionId, "failed", `[RECOVERABLE] ${reason}`, "FAILED_RECOVERABLE");
    if (_r.skipped) return { status: SESSION_STATUS.FAILED, applied: false, disposition: _r.disposition, skipped: true };
    if (_r.lockedIdempotent) return { status: SESSION_STATUS.FAILED, applied: false, disposition: "already_locked", lockedIdempotent: true };
    return { status: SESSION_STATUS.FAILED, applied: true, disposition: "committed" };
  }
  return failSession(sessionId, phaseIndex, `[RECOVERABLE] ${reason}`);
}

export async function markSessionFailedTerminal(
  sessionId: number,
  phaseIndex: number,
  reason: string,
  evidence: Omit<FailedTerminalEvidence, "detectedAt" | "recoverable" | "retryAvailable">,
): Promise<TerminalTransitionResult> {
  const ev: FailedTerminalEvidence = {
    ...evidence,
    recoverable: false,
    retryAvailable: false,
    detectedAt: new Date().toISOString(),
  };
  await storage.updateSessionAdaptiveIntelligence(sessionId, {
    failedTerminalEvidence: ev as unknown as Record<string, unknown>,
    failedTerminalAt: ev.detectedAt,
    // Task #1358: terminalClass discriminator so downstream metrics/audit can
    // distinguish this from FAILED_RECOVERABLE and the generic RUNTIME_FAILURE bucket.
    terminalClass: "failed_terminal",
  }).catch(err =>
    console.warn(`[STATE-TRANSITION] Session ${sessionId}: failed to write failedTerminalEvidence:`, err),
  );
  console.warn(
    `[STATE-TRANSITION] Session ${sessionId}: marking failed_terminal — class=${ev.errorClass} phase=${ev.errorPhase ?? "?"} reason=${ev.reason}`,
  );
  // Route through V2 with FAILED_TERMINAL reason code (distinct from RUNTIME_FAILURE).
  if (isTerminalOutcomeV2Enabled()) {
    const _r = await v2RouteTerminal(sessionId, "failed", `[TERMINAL] ${reason}`, "FAILED_TERMINAL");
    if (_r.skipped) return { status: SESSION_STATUS.FAILED, applied: false, disposition: _r.disposition, skipped: true };
    if (_r.lockedIdempotent) return { status: SESSION_STATUS.FAILED, applied: false, disposition: "already_locked", lockedIdempotent: true };
    return { status: SESSION_STATUS.FAILED, applied: true, disposition: "committed" };
  }
  return failSession(sessionId, phaseIndex, `[TERMINAL] ${reason}`);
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
