/**
 * Task #651: Benchmark Auto-Harvester
 *
 * Immediately after [TERMINAL-SNAPSHOT-CREATED], checks all four eligibility
 * conditions and inserts a row into auto_benchmark_cases for eligible sessions.
 * Stores the snapshot verbatim — no transformation.
 *
 * Eligibility conditions (all four must pass):
 *   1. benchmarkEligible === true
 *   2. Clean terminalClass: HEALTHY_COMPLETED, COMPLETED_WITH_DEGRADED_PHASES,
 *      COMPLETED_WITH_QUALITY_DEFICIENCY, or DELIVERED_BUT_INCONSISTENT
 *      (FAILED_FINALIZATION and WITHHELD_OR_REJECTED remain excluded)
 *   3. Fewer than 2 structural-inconsistency advisoryWarnings
 *      (a single advisory note on an otherwise clean session is acceptable)
 *   4. isFallbackDelivered === false
 */

import { storage } from "../../storage";
import type { TerminalTruthSnapshot } from "./terminal-truth-snapshot";
import { TerminalClass } from "./terminal-truth-snapshot";
import type { BenchmarkDiagnosticPayload } from "@shared/schema";
import { resolveRouteProfilePrecedence } from "./phase-classification";

const CLEAN_TERMINAL_CLASSES = new Set<string>([
  TerminalClass.HEALTHY_COMPLETED,
  TerminalClass.COMPLETED_WITH_DEGRADED_PHASES,
  TerminalClass.COMPLETED_WITH_QUALITY_DEFICIENCY,
  // DELIVERED_BUT_INCONSISTENT sessions still produced a usable answer and
  // are valuable benchmark cases — minor structural notes should not exclude
  // clean solo-testing runs from the harvest pool.
  TerminalClass.DELIVERED_BUT_INCONSISTENT,
]);

function hasStructuralInconsistencyWarning(advisoryWarnings: string[]): boolean {
  // Only block when there are multiple structural inconsistency warnings —
  // a single advisory note on an otherwise clean session is acceptable.
  const matches = advisoryWarnings.filter(w =>
    /structural[\s_-]inconsistency/i.test(w) || /inconsistent[\s_-]structure/i.test(w)
  );
  return matches.length >= 2;
}

/**
 * Task #1823A Part 3 — Extract structured diagnostic fields from the
 * adaptiveIntelligence blob. All 20 fields are nullable; missing keys are
 * silently coerced to null so the harvester is never blocked by a missing
 * field on an older session format.
 */
export function extractDiagnosticPayload(
  ai: Record<string, unknown>,
): BenchmarkDiagnosticPayload {
  function str(v: unknown): string | null {
    return typeof v === "string" && v.length > 0 ? v : null;
  }
  function num(v: unknown): number | null {
    return typeof v === "number" && isFinite(v) ? v : null;
  }
  function bool(v: unknown): boolean | null {
    return typeof v === "boolean" ? v : null;
  }
  function strArr(v: unknown): string[] | null {
    if (!Array.isArray(v)) return null;
    const filtered = v.filter((x): x is string => typeof x === "string");
    return filtered.length > 0 ? filtered : null;
  }
  function obj(v: unknown): Record<string, unknown> | null {
    return v !== null && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  }

  const constraintSel = obj(ai.constraintSelection);

  return {
    // Route classification
    routeClassifierScore: num(ai.routeClassifierScore) ?? num(ai.classifierConfidence),
    routeSignals: strArr(ai.routeSignals) ?? strArr(ai.classifierSignals),
    routeFallbackUsed: bool(ai.routeFallbackUsed) ?? bool(ai.usedFallbackClassification),

    // Language sharpening
    // Task #2318: the lockedRouteFamily/routeProfile fallback is routed through
    // the canonical, scanner-visible precedence resolver instead of a raw `??`
    // chain (which the static scanner cannot regex-match through the `str()`
    // wrapper calls) so the precedence is structurally verifiable.
    sharpeningFamily: str(ai.sharpeningFamily) ?? str(resolveRouteProfilePrecedence(ai.lockedRouteFamily, ai.routeProfile)),

    // Constraint selection
    dominantConstraint: str(ai.dominantConstraint),
    constraintCategory: str(ai.constraintCategory) ?? str(constraintSel?.category),
    constraintId: str(ai.constraintId) ?? str(constraintSel?.id),
    selectionMode: str(ai.selectionMode) ?? str(constraintSel?.mode),

    // Coherence and contradiction
    coherenceResult: str(ai.coherenceValidationResult) ?? str(ai.coherenceResult) ?? str(ai.interPhaseCoherenceResult),
    contradictionScore: num(ai.contradictionScore) ?? num(ai.crossPhaseContradictionScore),

    // Publication decision
    publicationReasonCode: str(ai.publicationReasonCode) ?? str(ai.reasonCode),

    // Trust inputs
    trustInputs: obj(ai.trustInputs) ?? obj(ai.trustSignals),

    // Quality gate outcomes
    adversarialOutcome: str(ai.adversarialOutcome) ?? str(ai.adversarialValidationResult),
    fourLayerOutcome: bool(ai.fourLayerPipelinePass) ?? bool(ai.fourLayerOutcome),
    qualityGateOutcome: bool(ai.qualityGatePass) ?? bool(ai.outputIntegrityGatePass) ?? bool(ai.qualityGateOutcome),
    semanticValidationOutcome: bool(ai.semanticValidationPass) ?? bool(ai.semanticVerificationPass) ?? bool(ai.semanticValidationOutcome),
    spineIntegrityOutcome: bool(ai.spineIntegrityPass) ?? bool(ai.spineGroundingPass) ?? bool(ai.spineIntegrityOutcome),
    epistemicGroundingOutcome: bool(ai.epistemicGroundingPass) ?? bool(ai.epistemicGroundingOutcome),

    // Rescue path usage
    rescuePromotionUsed: bool(ai.rescuePathPromoted) ?? bool(ai.auditLogRescueUsed) ?? (str(ai.rescueType) !== null ? true : null),

    // v1-read-allow: benchmark-harvester is the canonical capture point for
    // persisting V1 mirror fields into benchmark artifacts — this is an
    // approved one-way read for archival/analysis, not a runtime consumer.
    // Final answer source
    // v1-read-allow: benchmark harvester extracts raw diagnostic fields for audit artifact
    // production — must read the V1 mirror value directly to capture what was persisted,
    // not the authority-accessor projection (which may differ for legacy sessions).
    finalPublicAnswerSource: str(ai.finalPublicAnswerSource) ?? str(ai.answerSource),
  };
}

export async function runBenchmarkHarvest(
  sessionId: number,
  snapshot: TerminalTruthSnapshot,
  routeType: string | null,
  input: string,
  finalOutput: string,
  adaptiveIntelligence?: Record<string, unknown>,
): Promise<void> {
  try {
    if (!snapshot.benchmarkEligible) {
      return;
    }
    if (!CLEAN_TERMINAL_CLASSES.has(snapshot.terminalClass)) {
      return;
    }
    if (hasStructuralInconsistencyWarning(snapshot.advisoryWarnings)) {
      return;
    }
    if (snapshot.isFallbackDelivered) {
      return;
    }

    const existing = await storage.getAutoBenchmarkCaseBySession(sessionId).catch(() => undefined);
    if (existing) {
      return;
    }

    const diagnosticPayload = adaptiveIntelligence
      ? extractDiagnosticPayload(adaptiveIntelligence)
      : null;

    const nonNullFieldCount = diagnosticPayload
      ? Object.values(diagnosticPayload).filter(v => v !== null).length
      : 0;

    await storage.createAutoBenchmarkCase({
      sessionId,
      input: input.slice(0, 10000),
      finalOutput: finalOutput.slice(0, 50000),
      terminalClass: snapshot.terminalClass,
      benchmarkEligible: true,
      snapshot: snapshot as unknown as Record<string, unknown>,
      routeType: routeType || null,
      diagnosticPayload: diagnosticPayload ?? undefined,
    });

    console.log(
      `[BENCHMARK-CASE-CREATED] sessionId=${sessionId} terminalClass=${snapshot.terminalClass}` +
      ` routeType=${routeType ?? "unknown"} snapshotId=${snapshot.snapshotId}` +
      ` diagnosticFields=${nonNullFieldCount}/20`,
    );
  } catch (err) {
    console.error(`[BENCHMARK-HARVESTER] Session ${sessionId}: harvest error —`, err instanceof Error ? err.message : String(err));
  }
}
