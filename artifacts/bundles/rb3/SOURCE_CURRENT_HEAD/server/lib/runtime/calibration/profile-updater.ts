// Task #967 — Adaptive Decision Calibration: profile updater.
//
// Called by the falsifiability evaluator after a record resolves to one
// of HELD / FALSIFIED / INCONCLUSIVE. Loads the originating session,
// derives the context_key, recomputes the aggregated profile, and
// upserts it. Internal-only — no user-facing artifacts produced here.

import { storage } from "../../../storage";
import type {
  FalsifiabilityRecord,
  FalsifiabilityRecordStatus,
} from "@shared/schema";
import {
  applyResolvedRunToProfile,
  bucketEvidenceComposition,
  deriveContextKey,
  type CalibrationProfileSnapshot,
  type CalibrationUpdateInput,
  type EvidenceCompositionRatios,
} from "@shared/calibration-contract";
import type { EvidenceCategory, ReversibilityClass } from "@shared/canonical-types";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

interface SessionLike {
  routeFamily?: string | null;
  adaptiveIntelligence?: unknown;
}

const VALID_REVERSIBILITY: ReversibilityClass[] = [
  "reversible",
  "costly_to_reverse",
  "irreversible",
];

/** Pure: derive the context-key inputs from a session row. Exported so
 *  the synthesis-time path and the falsifiability-resolution path stay
 *  in lockstep. */
export function deriveContextInputsFromSession(session: SessionLike): {
  decisionType: string | null;
  evidence: EvidenceCompositionRatios | null;
  reversibility: ReversibilityClass | null;
  hadMaterialDisagreement: boolean;
} {
  const ai = (session.adaptiveIntelligence as AdaptiveIntelligenceShape | null) || {};
  const evidence = readEvidenceComposition(ai as unknown as Record<string, unknown>);
  const reversibility = readReversibility(ai as unknown as Record<string, unknown>);
  const hadMaterialDisagreement = readHadMaterialDisagreement(ai as unknown as Record<string, unknown>);
  const decisionType = typeof session.routeFamily === "string" ? session.routeFamily : null;
  return { decisionType, evidence, reversibility, hadMaterialDisagreement };
}

function readEvidenceComposition(
  ai: Record<string, unknown>,
): EvidenceCompositionRatios | null {
  const cats = ai.evidenceCategories;
  if (!Array.isArray(cats)) return null;
  let v = 0, a = 0, i = 0, total = 0;
  for (const c of cats) {
    if (c === "verified_data") { v += 1; total += 1; }
    else if (c === "assumptions") { a += 1; total += 1; }
    else if (c === "inferred_patterns") { i += 1; total += 1; }
  }
  if (total === 0) return null;
  return { verified: v / total, assumptions: a / total, inferred: i / total };
}

function readReversibility(ai: Record<string, unknown>): ReversibilityClass | null {
  const r = ai.recommendedActionReversibility;
  if (typeof r === "string" && (VALID_REVERSIBILITY as string[]).includes(r)) {
    return r as ReversibilityClass;
  }
  return null;
}

function readHadMaterialDisagreement(ai: Record<string, unknown>): boolean {
  const t = ai.topTwoCandidates;
  return Array.isArray(t) && t.length >= 2;
}

function snapshotFromRow(
  row: import("@shared/schema").DecisionCalibrationProfile | undefined,
  contextKey: string,
): CalibrationProfileSnapshot {
  if (!row) {
    return {
      contextKey,
      totalRuns: 0,
      resolvedRuns: 0,
      heldRate: 0,
      falsifiedRate: 0,
      disagreementRate: 0,
      avgVerifiedRatio: 0,
      avgAssumptionsRatio: 0,
      avgInferredRatio: 0,
      avgReversibilityClass: null,
    };
  }
  return {
    contextKey: row.contextKey,
    totalRuns: row.totalRuns,
    resolvedRuns: row.resolvedRuns,
    heldRate: row.heldRate,
    falsifiedRate: row.falsifiedRate,
    disagreementRate: row.disagreementRate,
    avgVerifiedRatio: row.avgVerifiedRatio,
    avgAssumptionsRatio: row.avgAssumptionsRatio,
    avgInferredRatio: row.avgInferredRatio,
    avgReversibilityClass: (row.avgReversibilityClass as ReversibilityClass | null) ?? null,
  };
}

/** Apply a resolved falsifiability record to the calibration profile for
 *  its session's context_key. Idempotent + overlap-safe via the
 *  storage-layer ledger (UNIQUE(falsifiability_record_id) +
 *  ON CONFLICT DO NOTHING inside a transaction). Best-effort: errors are
 *  logged and swallowed so they cannot block the falsifiability evaluator. */
export async function recordResolvedRunForCalibration(
  record: Pick<FalsifiabilityRecord, "id" | "runId">,
  status: FalsifiabilityRecordStatus,
): Promise<{ applied: boolean; reason: string }> {
  if (status !== "HELD" && status !== "FALSIFIED" && status !== "INCONCLUSIVE") {
    return { applied: false, reason: "non_terminal_status" };
  }
  try {
    const session = await storage.getSession(record.runId);
    if (!session) return { applied: false, reason: "session_missing" };
    const inputs = deriveContextInputsFromSession(session);
    const contextKey = deriveContextKey({
      decisionType: inputs.decisionType,
      evidence: inputs.evidence,
      reversibility: inputs.reversibility,
    });

    const result = await storage.applyResolvedFalsifiabilityToCalibration(
      record.id,
      contextKey,
      status,
      (priorRow) => {
        const prior = snapshotFromRow(priorRow, contextKey);
        const update: CalibrationUpdateInput = {
          resolvedStatus: status,
          hadMaterialDisagreement: inputs.hadMaterialDisagreement,
          evidence: inputs.evidence,
          reversibility: inputs.reversibility,
        };
        const next = applyResolvedRunToProfile(prior, update);
        const heldCount = priorTotal(next.heldRate, next.resolvedRuns);
        const falsifiedCount = priorTotal(next.falsifiedRate, next.resolvedRuns);
        const inconclusiveCount = Math.max(
          0,
          next.resolvedRuns - heldCount - falsifiedCount,
        );
        const disagreementCount = priorTotal(next.disagreementRate, next.resolvedRuns);
        return {
          contextKey,
          totalRuns: next.totalRuns,
          resolvedRuns: next.resolvedRuns,
          heldCount,
          falsifiedCount,
          inconclusiveCount,
          disagreementCount,
          heldRate: next.heldRate,
          falsifiedRate: next.falsifiedRate,
          disagreementRate: next.disagreementRate,
          avgVerifiedRatio: next.avgVerifiedRatio,
          avgAssumptionsRatio: next.avgAssumptionsRatio,
          avgInferredRatio: next.avgInferredRatio,
          avgReversibilityClass: next.avgReversibilityClass,
        };
      },
    );

    if (!result.applied) {
      console.log(
        `[CALIBRATION] skip record=${record.id} reason=already_processed context_key=${contextKey}`,
      );
      return { applied: false, reason: "already_processed" };
    }
    console.log(
      `[CALIBRATION] update record=${record.id} status=${status} context_key=${contextKey} resolved_runs=${result.profile?.resolvedRuns}`,
    );
    return { applied: true, reason: "updated" };
  } catch (err) {
    console.error(
      `[CALIBRATION] failed to update profile for record ${record.id}:`,
      err instanceof Error ? err.message : String(err),
    );
    return { applied: false, reason: "error" };
  }
}

function priorTotal(rate: number, n: number): number {
  return Math.round(Math.max(0, Math.min(1, rate)) * Math.max(0, n));
}

export type { EvidenceCategory };
