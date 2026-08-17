// Task #923 — Lightweight delivery-tier derivation for admin list views.
//
// The canonical TerminalAssessment is computed at full /status and
// /view serialization time, where many derived signals are available.
// For admin LIST surfaces (sessions table, benchmark dashboards) we need
// a tier per session WITHOUT re-running the full status assembler.
//
// This helper feeds assessDeliveryTier with the minimum subset of
// signals available directly on a Session row — terminalClass,
// outputStatus, isHardWithheld, withhold reason metadata, and the raw
// candidate strings. The same canonical assessor governs the result, so
// list-view tiers stay in lockstep with detail-view tiers.
import type { Session } from "@shared/schema";
import { assessDeliveryTier, type TerminalAssessment } from "@shared/delivery-tier";
import {
  getCanonicalFinalAnswer,
  getCanonicalFinalAnswerSource,
} from "@shared/v2-output-authority";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

export function deriveSessionDeliveryTier(session: Session): TerminalAssessment | null {
  // Only completed/terminal runs have a meaningful tier.
  const status = session.status;
  if (
    status !== "completed" &&
    status !== "hardlocked" &&
    status !== "hardlocked_reviewable" &&
    status !== "knowledge_gap" &&
    status !== "failed"
  ) {
    return null;
  }

  const ai = (session.adaptiveIntelligence as AdaptiveIntelligenceShape | null) ?? {};
  const terminalClass = (ai.terminalClass as string | null) ?? null;
  const outputStatus = (session.outputStatus as string | null)
    ?? (ai.outputStatus as string | null)
    ?? (status === "completed" ? "delivered" : "failed_structural");
  const isHardWithheld = !!(ai.isHardWithheld as boolean | null)
    || terminalClass === "FAILED_PHASE_GATE"
    || terminalClass === "FAILED_INTEGRITY_GATE";

  // Pull certificationStatus from the persisted reportState mirror if present.
  const reportState = (ai.reportState as Record<string, unknown> | null) ?? null;
  const certificationStatus = reportState?.certificationStatus === "certified"
    ? "certified"
    : reportState?.certificationStatus === "uncertified"
      ? "uncertified"
      : null;

  return assessDeliveryTier({
    resolvedOutputStatus: outputStatus,
    finalPublicAnswerSource: getCanonicalFinalAnswerSource(ai as unknown as Record<string, unknown>),
    finalPublicAnswer:
      getCanonicalFinalAnswer(ai as unknown as Record<string, unknown>) ??
      session.synthesizedOutput ??
      session.standardOutput ??
      null,
    finalPublicAnswerClass: outputStatus === "withheld" ? "withhold_message" : "user_final_answer",
    certificationStatus,
    terminalClass,
    isHardWithheld,
    withholdReasonCode: (ai.withholdReasonCode as string | null) ?? null,
    withholdReasonDetail: (ai.withholdReasonDetail as string | null) ?? null,
    synthesizedOutput: session.synthesizedOutput || null,
    standardOutput: session.standardOutput || null,
  });
}
