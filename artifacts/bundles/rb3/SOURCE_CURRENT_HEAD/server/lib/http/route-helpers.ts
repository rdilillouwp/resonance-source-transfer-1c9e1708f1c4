import type { Explanation as ExplanationRow } from "@shared/schema";
import { readFileSync } from "fs";
import { join } from "path";
import { ALL_PHASE_IDS } from "@shared/constants";
import { computeRouteAwareIntegrityScore, type ComplexityTier } from "../route-governance";

export interface AdminExplanationMetaDTO {
  id: number;
  targetType: string;
  targetId: string;
  status: string;
  visibility: string;
  sourceHash: string;
  generatedAt: string | null;
  generatedBy: string | null;
  modelFingerprint: string | null;
  reused: boolean;
  regenerated: boolean;
  errorMessage: string | null;
}

export interface AdminExplanationDTO {
  explanation: string | null;
  meta: AdminExplanationMetaDTO;
}

export function serializeExplanationForAdmin(resolution: { explanation: ExplanationRow; reused: boolean; regenerated: boolean }): AdminExplanationDTO {
  const r = resolution.explanation;
  return {
    explanation: r.body ?? null,
    meta: {
      id: r.id,
      targetType: r.targetType,
      targetId: r.targetId,
      status: r.status,
      visibility: r.visibility,
      sourceHash: r.sourceHash,
      generatedAt: r.generatedAt ? new Date(r.generatedAt).toISOString() : null,
      generatedBy: r.generatedBy ?? null,
      modelFingerprint: r.modelFingerprint ?? null,
      reused: resolution.reused,
      regenerated: resolution.regenerated,
      errorMessage: r.errorMessage ?? null,
    },
  };
}

export function computeIntegrityScore(
  status: "running" | "completed" | "hardlocked",
  totalRetries: number,
  completedCount: number,
  routePhaseCount: number,
  externalConstraintRetries: number = 0,
  tier?: ComplexityTier,
  infrastructureRetries: number = 0
): number {
  if (tier) {
    return computeRouteAwareIntegrityScore(status, totalRetries, completedCount, routePhaseCount, externalConstraintRetries, tier, infrastructureRetries);
  }
  const totalPhases = routePhaseCount > 0 ? routePhaseCount : ALL_PHASE_IDS.length;
  if (status === "hardlocked") return 0;
  if (status === "running") return Math.floor((completedCount / totalPhases) * 70);
  const completionRatio = totalPhases > 0 ? completedCount / totalPhases : 0;
  const baseScore = Math.round(completionRatio * 100);
  const penalizedRetries = Math.max(0, totalRetries - externalConstraintRetries - infrastructureRetries);
  let retryPenalty = 0;
  if (penalizedRetries <= 0) retryPenalty = 0;
  else if (penalizedRetries === 1) retryPenalty = 6;
  else if (penalizedRetries === 2) retryPenalty = 12;
  else if (penalizedRetries <= 4) retryPenalty = 20;
  else retryPenalty = Math.min(30, penalizedRetries * 4);
  return Math.max(0, baseScore - retryPenalty);
}

export function loadProtocolDefinition() {
  const phasesPath = join(process.cwd(), "protocol/generated/protocol.phases.json");
  const metadataPath = join(process.cwd(), "protocol/generated/protocol.metadata.json");
  const phasesData = JSON.parse(readFileSync(phasesPath, "utf-8"));
  const metadata = JSON.parse(readFileSync(metadataPath, "utf-8"));
  return {
    metadata,
    phases: phasesData.phases,
  };
}
