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
  type SessionStatus,
} from "../../../shared/session-state-machine";
import type { TerminalOutcomePublicationState } from "./terminal-outcome";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";
import {
  isSuccessfulTerminalTruthWriteReceipt,
} from "@shared/terminal-write-receipt";
import { createHash } from "node:crypto";

/** Structured reason code explaining whether this invocation owned the terminal write. */
export type TerminalTransitionDisposition =
  | "committed"         // This invocation wrote the terminal state.
  | "legacy_committed"  // This invocation wrote via the V1 legacy path.
  | "already_locked"    // Session was already terminal-locked before this call.
  | "claim_denied"      // Finalization claim was denied (another writer won the race).
  | "authority_rejected" // The canonical authority could not honor the requested cap.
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
  publicationState?: TerminalOutcomePublicationState;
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
  if (status === "hardlocked_reviewable" || status === "hardlocked") return "withheld";
  if (
    status === "failed"
  ) return "failed";
  return null;
}

function _sessionStatusForPublicationState(
  publicationState: TerminalOutcomePublicationState,
): SessionStatus {
  switch (publicationState) {
    case "certified":
      return SESSION_STATUS.COMPLETED;
    case "advisory":
      return SESSION_STATUS.COMPLETED_WITH_ERRORS;
    case "withheld":
      return SESSION_STATUS.KNOWLEDGE_GAP;
    case "failed":
      return SESSION_STATUS.FAILED;
  }
}

async function v2RouteTerminal(
  sessionId: number,
  pubState: TerminalOutcomePublicationState,
  reason: string | null,
  reasonCodeOverride?: string | null,
  terminalClass?: "failed" | "knowledge_gap" | "hardlocked" | "hardlocked_reviewable",
  phaseIndex?: number,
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
  // userInput is a runtime-added field on session rows (not on the formal
  // Drizzle schema); cast through the row to access it safely.
  const userInput = ((session as Record<string, unknown> | null)?.userInput as string | undefined) || "";

  // Positive output selection belongs exclusively to the canonical
  // publication authority. This helper must never choose synthesizedOutput,
  // standardOutput, or finalPublicAnswer bytes itself.
  if (pubState === "certified" || pubState === "advisory") {
    const { runCanonicalPublicationForSession } = await import(
      "./terminal-outcome/canonical-publication-decision"
    );
    const { decision, persisted } = await runCanonicalPublicationForSession(storage, sessionId, {
      userInput,
      ...(pubState === "advisory"
        ? {
            maximumPublicationState: "advisory" as const,
            maximumPublicationReason:
              reason?.trim() || "CALLER_ADVISORY_PUBLICATION_CEILING",
          }
        : {}),
    });
    if (pubState === "advisory" && decision.publicationState === "certified") {
      throw new Error(
        `[session-state-transitions] session ${sessionId}: canonical publication authority ` +
        `exceeded the advisory ceiling`,
      );
    }
    const selectedBodySha256 = createHash("sha256")
      .update(decision.selectedBody ?? "", "utf8")
      .digest("hex");
    const durable = await storage.getSession(sessionId);
    if (
      !durable ||
      durable.publicationState !== decision.publicationState ||
      durable.status !== _sessionStatusForPublicationState(decision.publicationState) ||
      durable.terminalDecisionId !== persisted.canonicalPublicationDecisionId ||
      durable.terminalDecisionBodySha256 !== selectedBodySha256
    ) {
      console.warn(
        `[session-state-transitions] session ${sessionId}: canonical publication receipt ` +
        `did not match the durable terminal tuple`,
      );
      return { applied: false, disposition: "claim_denied", skipped: true };
    }
    return {
      applied: true,
      disposition: "committed",
      publicationState: decision.publicationState,
    };
  }

  // Non-delivery closures carry no selected answer bytes. The storage API is
  // intentionally restricted to the four non-delivery terminal classes and
  // commits their empty-body receipt in persistTerminalTruthAtomic.
  const receipt = await storage.persistNonDeliveryTerminalDecision({
    sessionId,
    publicationState: pubState,
    terminalClass:
      terminalClass ?? (pubState === "withheld" ? "knowledge_gap" : "failed"),
    failureReason:
      reason || (pubState === "withheld" ? "session_withheld" : "session_failed"),
    ...(reasonCodeOverride ? { publicationReasonCode: reasonCodeOverride } : {}),
    source: `session-state-transitions.${terminalClass ?? pubState}`,
    ...(phaseIndex !== undefined && phaseIndex >= 0
      ? { currentPhaseIndex: phaseIndex }
      : {}),
    standardError:
      reason || (pubState === "withheld" ? "session_withheld" : "session_failed"),
  });
  const emptyBodySha256 = createHash("sha256").update("", "utf8").digest("hex");
  if (
    !isSuccessfulTerminalTruthWriteReceipt(receipt) ||
    receipt.sessionId !== sessionId ||
    receipt.selectedBodySha256 !== emptyBodySha256
  ) {
    console.warn(
      `[session-state-transitions] v2RouteTerminal: session ${sessionId} ` +
      `non-delivery terminal write was rejected (` +
      `${receipt.disposition === "conflict" ? receipt.conflictReason : "invalid_receipt_identity"})`,
    );
    return { applied: false, disposition: "claim_denied", skipped: true };
  }
  const expectedTerminalClass =
    terminalClass ?? (pubState === "withheld" ? "knowledge_gap" : "failed");
  const expectedStatus = expectedTerminalClass === "hardlocked_reviewable"
    ? SESSION_STATUS.HARDLOCKED_REVIEWABLE
    : expectedTerminalClass === "hardlocked"
      ? SESSION_STATUS.HARDLOCKED
      : expectedTerminalClass === "knowledge_gap"
        ? SESSION_STATUS.KNOWLEDGE_GAP
        : SESSION_STATUS.FAILED;
  const durable = await storage.getSession(sessionId);
  if (
    !durable ||
    durable.status !== expectedStatus ||
    durable.publicationState !== pubState ||
    durable.terminalDecisionId !== receipt.canonicalPublicationDecisionId ||
    durable.terminalDecisionBodySha256 !== receipt.selectedBodySha256
  ) {
    console.warn(
      `[session-state-transitions] v2RouteTerminal: session ${sessionId} ` +
      `receipt did not match the durable terminal tuple`,
    );
    return { applied: false, disposition: "claim_denied", skipped: true };
  }
  return {
    applied: true,
    disposition: "committed",
    publicationState: pubState,
  };
}

/** The clean-completion path: synthesized output present, certification clean. */
export async function markSessionCompleted(sessionId: number, phaseIndex: number): Promise<TerminalTransitionResult> {
  const _r = await v2RouteTerminal(sessionId, "certified", null, null, undefined, phaseIndex);
  if (_r.skipped) return { status: SESSION_STATUS.FAILED, applied: false, disposition: _r.disposition, skipped: true };
  if (_r.lockedIdempotent) return { status: SESSION_STATUS.COMPLETED, applied: false, disposition: "already_locked", lockedIdempotent: true };
  return {
    status: _sessionStatusForPublicationState(_r.publicationState ?? "failed"),
    applied: true,
    disposition: "committed",
  };
}

/** Output is present and usable but certification was blocked or downgraded. */
export async function degradeSession(sessionId: number, phaseIndex: number, reason: string): Promise<TerminalTransitionResult> {
  const _r = await v2RouteTerminal(sessionId, "advisory", reason, null, undefined, phaseIndex);
  if (_r.skipped) return { status: SESSION_STATUS.FAILED, applied: false, disposition: _r.disposition, skipped: true };
  if (_r.lockedIdempotent) return { status: SESSION_STATUS.COMPLETED_WITH_ERRORS, applied: false, disposition: "already_locked", lockedIdempotent: true };
  return {
    status: _sessionStatusForPublicationState(_r.publicationState ?? "failed"),
    applied: true,
    disposition: "committed",
  };
}

/** Hard integrity violation — no deliverable will be produced. */
export async function hardlockSession(
  sessionId: number,
  phaseIndex: number,
  reason: string,
  reviewable: boolean = false,
): Promise<TerminalTransitionResult> {
  // A hardlock is a governance refusal, not an infrastructure failure. Both
  // reviewability variants therefore seal an empty-body withheld receipt; the
  // terminal class preserves whether the refusal is reviewable.
  const publicationState = "withheld";
  const terminalClass = reviewable ? "hardlocked_reviewable" : "hardlocked";
  const _r = await v2RouteTerminal(
    sessionId,
    publicationState,
    reason,
    null,
    terminalClass,
    phaseIndex,
  );
  if (_r.skipped) return { status: SESSION_STATUS.FAILED, applied: false, disposition: _r.disposition, skipped: true };
  const target = reviewable ? SESSION_STATUS.HARDLOCKED_REVIEWABLE : SESSION_STATUS.HARDLOCKED;
  if (_r.lockedIdempotent) return { status: target, applied: false, disposition: "already_locked", lockedIdempotent: true };
  return { status: target, applied: true, disposition: "committed" };
}

/** Deliberate ADES enforcement withhold — distinct from a failure. */
export async function withholdSession(sessionId: number, phaseIndex: number, reason: string): Promise<TerminalTransitionResult> {
  const _r = await v2RouteTerminal(
    sessionId,
    "withheld",
    reason,
    null,
    "knowledge_gap",
    phaseIndex,
  );
  if (_r.skipped) return { status: SESSION_STATUS.FAILED, applied: false, disposition: _r.disposition, skipped: true };
  if (_r.lockedIdempotent) return { status: SESSION_STATUS.KNOWLEDGE_GAP, applied: false, disposition: "already_locked", lockedIdempotent: true };
  return { status: SESSION_STATUS.KNOWLEDGE_GAP, applied: true, disposition: "committed" };
}

/** Infrastructure-level / unexpected error path. */
export async function failSession(sessionId: number, phaseIndex: number, reason: string): Promise<TerminalTransitionResult> {
  const _r = await v2RouteTerminal(
    sessionId,
    "failed",
    reason,
    null,
    "failed",
    phaseIndex,
  );
  if (_r.skipped) return { status: SESSION_STATUS.FAILED, applied: false, disposition: _r.disposition, skipped: true };
  if (_r.lockedIdempotent) return { status: SESSION_STATUS.FAILED, applied: false, disposition: "already_locked", lockedIdempotent: true };
  return { status: SESSION_STATUS.FAILED, applied: true, disposition: "committed" };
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
  const _r = await v2RouteTerminal(
    sessionId,
    "failed",
    `[RECOVERABLE] ${reason}`,
    "FAILED_RECOVERABLE",
    "failed",
    phaseIndex,
  );
  if (_r.skipped) return { status: SESSION_STATUS.FAILED, applied: false, disposition: _r.disposition, skipped: true };
  if (_r.lockedIdempotent) return { status: SESSION_STATUS.FAILED, applied: false, disposition: "already_locked", lockedIdempotent: true };
  return { status: SESSION_STATUS.FAILED, applied: true, disposition: "committed" };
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
  const _r = await v2RouteTerminal(
    sessionId,
    "failed",
    `[TERMINAL] ${reason}`,
    "FAILED_TERMINAL",
    "failed",
    phaseIndex,
  );
  if (_r.skipped) return { status: SESSION_STATUS.FAILED, applied: false, disposition: _r.disposition, skipped: true };
  if (_r.lockedIdempotent) return { status: SESSION_STATUS.FAILED, applied: false, disposition: "already_locked", lockedIdempotent: true };
  return { status: SESSION_STATUS.FAILED, applied: true, disposition: "committed" };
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
