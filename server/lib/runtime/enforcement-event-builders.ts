import type { SpineIntegrityResult } from "./spine-generator";

export interface SpineEnforcementFailPayload {
  phaseId: string;
  enforcement_verdict: string;
  entityGroundingPassed: boolean;
  contradictionDetected: boolean;
  entityOverlapRatio: number;
  classification: "REQUIRED_ENFORCEMENT_PHASE";
  mergeSkipped: true;
  detailed_status: "MERGE_SKIPPED";
}

export interface SpineEnforcementSoftDemotePayload {
  phaseId: string;
  enforcement_verdict: string;
  entityGroundingPassed: boolean;
  contradictionDetected: boolean;
  entityOverlapRatio: number;
  classification: "REQUIRED_ENFORCEMENT_PHASE";
  executionBlocked: false;
  detailed_status: "DEGRADED";
}

export interface SemanticEnforcementFailPayload {
  phaseId: string;
  verdict: string;
  coherenceScore: number;
  classification: "REQUIRED_ENFORCEMENT_PHASE";
  mergeSkipped: true;
  detailed_status: "MERGE_SKIPPED";
}

export interface FinalEnforcementBlockPayload {
  phaseId: string;
  detailed_status: "MERGE_SKIPPED";
}

export interface CognitiveHeartbeatPayload {
  phaseId: string;
  substep: "hypothesis_generation";
  governorTier: string;
}

export interface DeterministicCognitionHeartbeatPayload {
  sessionId: string;
  governorTier: string;
}

export function buildSpineEnforcementFailPayload(
  phaseId: string,
  spineResult: SpineIntegrityResult,
): SpineEnforcementFailPayload {
  return {
    phaseId,
    enforcement_verdict: spineResult.enforcement_verdict,
    entityGroundingPassed: spineResult.entityGroundingPassed,
    contradictionDetected: spineResult.contradictionDetected,
    entityOverlapRatio: spineResult.entityOverlapRatio,
    classification: "REQUIRED_ENFORCEMENT_PHASE",
    mergeSkipped: true,
    detailed_status: "MERGE_SKIPPED",
  };
}

export function buildSpineEnforcementSoftDemotePayload(
  phaseId: string,
  spineResult: SpineIntegrityResult,
): SpineEnforcementSoftDemotePayload {
  return {
    phaseId,
    enforcement_verdict: spineResult.enforcement_verdict,
    entityGroundingPassed: spineResult.entityGroundingPassed,
    contradictionDetected: spineResult.contradictionDetected,
    entityOverlapRatio: spineResult.entityOverlapRatio,
    classification: "REQUIRED_ENFORCEMENT_PHASE",
    executionBlocked: false,
    detailed_status: "DEGRADED",
  };
}

export function buildSemanticEnforcementFailPayload(
  phaseId: string,
  verdict: string,
  coherenceScore: number,
): SemanticEnforcementFailPayload {
  return {
    phaseId,
    verdict,
    coherenceScore,
    classification: "REQUIRED_ENFORCEMENT_PHASE",
    mergeSkipped: true,
    detailed_status: "MERGE_SKIPPED",
  };
}

export function buildFinalEnforcementBlockPayload(
  phaseId: string,
): FinalEnforcementBlockPayload {
  return { phaseId, detailed_status: "MERGE_SKIPPED" };
}

export function buildCognitiveHeartbeatPayload(
  phaseId: string,
  governorTier: string,
): CognitiveHeartbeatPayload {
  return { phaseId, substep: "hypothesis_generation", governorTier };
}

export function buildDeterministicCognitionHeartbeatPayload(
  sessionId: string,
  governorTier: string,
): DeterministicCognitionHeartbeatPayload {
  return { sessionId, governorTier };
}
