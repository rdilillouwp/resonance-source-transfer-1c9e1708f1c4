// ═══════════════════════════════════════════════════════════════════════════
// Terminal Assessment helpers — Task #924
//
// Centralizes the mapping from a persisted `sessions` row to the canonical
// TerminalAssessment object so that:
//
//   1. The hot /status and /view endpoints can read sessions.terminalAssessment
//      directly when present and only re-derive on the fly as a fallback.
//   2. The one-time backfill migration script and any future re-derivation
//      job produce identical assessments by construction (single source of
//      truth for the input mapping).
//
// The actual classification logic is unchanged — this module only adapts
// a DB row to the TerminalAssessmentInput shape. All scoring is delegated
// to assessDeliveryTier in shared/delivery-tier.ts.
// ═══════════════════════════════════════════════════════════════════════════

import type { Session } from "@shared/schema";
import {
  assessDeliveryTier,
  type TerminalAssessment,
  type TerminalAssessmentInput,
} from "@shared/delivery-tier";
import {
  getCanonicalFinalAnswer,
  getCanonicalFinalAnswerSource,
} from "@shared/v2-output-authority";

const HARD_WITHHOLD_TERMINAL_CLASSES = new Set<string>([
  "FAILED_PHASE_GATE",
  "FAILED_INTEGRITY_GATE",
]);

function pickString(...vals: Array<unknown>): string | null {
  for (const v of vals) {
    if (typeof v === "string" && v.length > 0) return v;
  }
  return null;
}

/**
 * Derive a TerminalAssessment from a persisted session row alone.
 *
 * Used for:
 *   - the one-time backfill migration (no request context available),
 *   - /status and /view fallback when sessions.terminalAssessment is NULL.
 *
 * Reads from the most authoritative persisted fields available:
 *   - terminalTruthSnapshot for the resolver's final source/answer class,
 *   - adaptiveIntelligence for hard-withhold + terminalClass + reason,
 *   - synthesizedOutput / standardOutput for the rescue path.
 *
 * This intentionally does NOT consume any in-flight request state so it is
 * deterministic from the row alone.
 */
/** Minimal session-row shape required to derive an assessment. Kept as
 *  an explicit DTO (rather than Pick<Session, ...>) so backfill scripts
 *  and tests can construct safe inputs without depending on the full
 *  Session select type. All fields are accepted as nullable since legacy
 *  rows may be missing several of them. */
export interface TerminalAssessmentSourceRow {
  outputStatus: string | null;
  finalStatus: string | null;
  synthesizedOutput: string | null;
  standardOutput: string | null;
  adaptiveIntelligence: unknown;
  terminalTruthSnapshot: unknown;
}

// Compile-time guarantee: a real Session row is always assignable to the
// DTO above. If the schema drifts (column rename / type change), this
// fails the typecheck instead of silently wrapping in `as any`.
type _SessionRowAssignable = Pick<
  Session,
  "outputStatus" | "finalStatus" | "synthesizedOutput" | "standardOutput" | "adaptiveIntelligence" | "terminalTruthSnapshot"
> extends TerminalAssessmentSourceRow ? true : never;
const _sessionRowAssignable: _SessionRowAssignable = true;
void _sessionRowAssignable;

export function deriveTerminalAssessmentFromSession(
  session: TerminalAssessmentSourceRow,
): TerminalAssessment {
  const ai = (session.adaptiveIntelligence ?? {}) as Record<string, unknown>;
  const snap = (session.terminalTruthSnapshot ?? {}) as Record<string, unknown>;

  // Task #1257 §7 — read every V1/V2 final-answer surface through the
  // single authority accessor. The accessor returns the V2 envelope when
  // present and uses the V1 mirror only on the explicit
  // legacy_session_fallback branch. Snapshot fields remain as a tertiary
  // fallback for legacy rows that pre-date the AI-mirror snapshot.
  const finalPublicAnswerSource = pickString(
    getCanonicalFinalAnswerSource(ai),
    snap.finalPublicAnswerSource,
    snap.final_public_answer_source,
  );
  const finalPublicAnswer = pickString(
    getCanonicalFinalAnswer(ai),
    snap.finalPublicAnswer,
    snap.public_output,
    snap.publicOutput,
    session.synthesizedOutput,
    session.standardOutput,
  );
  const finalPublicAnswerClass =
    finalPublicAnswerSource === "withhold_message"
      ? "withhold_message"
      : "user_final_answer";

  const terminalClass = pickString(ai.terminalClass, snap.terminalClass);
  const isHardWithheld =
    !!(ai.isHardWithheld as boolean | null | undefined) ||
    (terminalClass !== null && HARD_WITHHOLD_TERMINAL_CLASSES.has(terminalClass));

  const certificationStatusRaw = pickString(
    snap.certificationStatus,
    snap.certification_status,
  );
  const certificationStatus =
    certificationStatusRaw === "certified" || certificationStatusRaw === "uncertified"
      ? (certificationStatusRaw as "certified" | "uncertified")
      : null;

  const resolvedOutputStatus =
    finalPublicAnswerSource === "withhold_message"
      ? "withheld"
      : pickString(snap.outputStatus, session.outputStatus, session.finalStatus);

  const input: TerminalAssessmentInput = {
    resolvedOutputStatus,
    finalPublicAnswerSource,
    finalPublicAnswer,
    finalPublicAnswerClass,
    certificationStatus,
    terminalClass,
    isHardWithheld,
    withholdReasonCode: pickString(ai.withholdReasonCode),
    withholdReasonDetail: pickString(ai.withholdReasonDetail),
    synthesizedOutput: session.synthesizedOutput ?? null,
    standardOutput: session.standardOutput ?? null,
  };

  return assessDeliveryTier(input);
}

/**
 * Status-set considered "completed" for the purposes of persisting a
 * TerminalAssessment. Mirrors the set the /status and /view payloads
 * surface tier on.
 */
export const COMPLETED_SESSION_STATUSES = new Set<string>([
  "completed",
  "completed_with_errors",
  "hardlocked",
  "hardlocked_reviewable",
  "knowledge_gap",
  "degraded",
  "failed",
]);

export function isCompletedForAssessment(status: string | null | undefined): boolean {
  return !!status && COMPLETED_SESSION_STATUSES.has(status);
}
