import type { ProblemModel } from "./cognitive-model-builder";
import type { HypothesisGenerationResult } from "./hypothesis-generator";
import type { AdversarialChallengeResult } from "./adversarial-challenge";
import type { UncertaintyMap } from "./uncertainty-map";

export type FactualCertaintyLevel = "high" | "medium" | "low" | "unknown";
export type InferenceStability = "stable" | "sensitive_to_assumptions" | "highly_fragile";
export type EvidenceCompleteness = "complete" | "partial" | "insufficient";
export type ContradictionPressure = "none" | "moderate" | "high";

export interface KnowledgeConfidence {
  factual_certainty_level: FactualCertaintyLevel;
  inference_stability: InferenceStability;
  evidence_completeness: EvidenceCompleteness;
  contradiction_pressure: ContradictionPressure;
  composite_confidence_score: number;
  certification_eligible: boolean;
  trust_influence: TrustInfluence;
  detail: KnowledgeConfidenceDetail;
  computedAt: number;
}

export interface TrustInfluence {
  should_degrade: boolean;
  degradation_reasons: string[];
  forbids_certification: boolean;
  certification_blockers: string[];
}

export interface KnowledgeConfidenceDetail {
  verified_fact_count: number;
  inferred_claim_count: number;
  assumed_claim_count: number;
  speculative_claim_count: number;
  total_claims: number;
  collapsed_assumptions: number;
  weakened_assumptions: number;
  critical_findings_count: number;
  competing_strong_hypotheses: number;
  adversarial_survival: boolean | null;
}

export function computeKnowledgeConfidence(
  problemModel: ProblemModel | null,
  hypothesisResult: HypothesisGenerationResult | null,
  adversarialResult: AdversarialChallengeResult | null,
  uncertaintyMap: UncertaintyMap | null,
): KnowledgeConfidence {
  const detail = buildConfidenceDetail(problemModel, hypothesisResult, adversarialResult, uncertaintyMap);

  const factual_certainty_level = computeFactualCertainty(detail);
  const inference_stability = computeInferenceStability(detail, adversarialResult);
  const evidence_completeness = computeEvidenceCompleteness(detail, problemModel);
  const contradiction_pressure = computeContradictionPressure(detail, adversarialResult, uncertaintyMap);

  const composite_confidence_score = computeCompositeConfidenceScore(
    factual_certainty_level,
    inference_stability,
    evidence_completeness,
    contradiction_pressure,
  );

  const trust_influence = computeTrustInfluence(
    factual_certainty_level,
    inference_stability,
    evidence_completeness,
    contradiction_pressure,
    detail,
  );

  const certification_eligible = !trust_influence.forbids_certification && composite_confidence_score >= 40;

  return {
    factual_certainty_level,
    inference_stability,
    evidence_completeness,
    contradiction_pressure,
    composite_confidence_score,
    certification_eligible,
    trust_influence,
    detail,
    computedAt: Date.now(),
  };
}

function buildConfidenceDetail(
  problemModel: ProblemModel | null,
  hypothesisResult: HypothesisGenerationResult | null,
  adversarialResult: AdversarialChallengeResult | null,
  uncertaintyMap: UncertaintyMap | null,
): KnowledgeConfidenceDetail {
  let verified_fact_count = 0;
  let inferred_claim_count = 0;
  let assumed_claim_count = 0;
  let speculative_claim_count = 0;
  let collapsed_assumptions = 0;
  let weakened_assumptions = 0;

  if (problemModel) {
    verified_fact_count = problemModel.knownFacts.length;
    for (const a of problemModel.assumptions) {
      if (a.type === "explicit" && a.supportedBy) inferred_claim_count++;
      else if (a.type === "inferred") inferred_claim_count++;
      else if (a.type === "implicit" && a.fragility === "fragile") speculative_claim_count++;
      else assumed_claim_count++;
    }
  }

  if (adversarialResult) {
    collapsed_assumptions = adversarialResult.assumptionFragility.filter(a => a.fragility === "collapsed").length;
    weakened_assumptions = adversarialResult.assumptionFragility.filter(a => a.fragility === "weakened").length;
  }

  if (uncertaintyMap) {
    collapsed_assumptions = Math.max(collapsed_assumptions, uncertaintyMap.assumptionsInPlay.filter(a => a.status === "collapsed").length);
    weakened_assumptions = Math.max(weakened_assumptions, uncertaintyMap.assumptionsInPlay.filter(a => a.status === "weakened").length);
  }

  const critical_findings_count = adversarialResult
    ? adversarialResult.challengeFindings.filter(f => f.severity === "critical").length
    : 0;

  const competing_strong_hypotheses = hypothesisResult
    ? hypothesisResult.hypotheses.filter(h => h.relativeStrengthInitial === "strong").length
    : 0;

  const adversarial_survival = adversarialResult?.survivesChallenge ?? null;

  const total_claims = verified_fact_count + inferred_claim_count + assumed_claim_count + speculative_claim_count;

  return {
    verified_fact_count,
    inferred_claim_count,
    assumed_claim_count,
    speculative_claim_count,
    total_claims,
    collapsed_assumptions,
    weakened_assumptions,
    critical_findings_count,
    competing_strong_hypotheses,
    adversarial_survival,
  };
}

function computeFactualCertainty(detail: KnowledgeConfidenceDetail): FactualCertaintyLevel {
  if (detail.total_claims === 0) return "unknown";
  const verifiedRatio = detail.verified_fact_count / detail.total_claims;
  const EPSILON = 1e-9;
  if (verifiedRatio >= 0.6 - EPSILON && detail.speculative_claim_count === 0) return "high";
  if (verifiedRatio >= 0.3 - EPSILON && detail.speculative_claim_count <= 1) return "medium";
  if (detail.speculative_claim_count > detail.verified_fact_count) return "unknown";
  return "low";
}

function computeInferenceStability(
  detail: KnowledgeConfidenceDetail,
  adversarialResult: AdversarialChallengeResult | null,
): InferenceStability {
  if (detail.collapsed_assumptions > 0) return "highly_fragile";
  if (detail.critical_findings_count >= 2) return "highly_fragile";
  if (detail.weakened_assumptions >= 2 || detail.critical_findings_count >= 1) return "highly_fragile";
  if (adversarialResult && !adversarialResult.survivesChallenge) return "sensitive_to_assumptions";
  if (detail.weakened_assumptions >= 1 || detail.competing_strong_hypotheses > 1) return "sensitive_to_assumptions";
  return "stable";
}

function computeEvidenceCompleteness(
  detail: KnowledgeConfidenceDetail,
  problemModel: ProblemModel | null,
): EvidenceCompleteness {
  const unknownCount = problemModel?.unknowns.length ?? 0;
  const factCount = detail.verified_fact_count + detail.inferred_claim_count;

  if (unknownCount === 0 && factCount > 0 && detail.speculative_claim_count === 0) return "complete";
  if (unknownCount <= 2 && factCount >= detail.assumed_claim_count) return "partial";
  return "insufficient";
}

function computeContradictionPressure(
  detail: KnowledgeConfidenceDetail,
  adversarialResult: AdversarialChallengeResult | null,
  uncertaintyMap: UncertaintyMap | null,
): ContradictionPressure {
  let pressure = 0;

  pressure += detail.collapsed_assumptions * 3;
  pressure += detail.critical_findings_count * 2;
  pressure += detail.weakened_assumptions;

  if (adversarialResult) {
    const contradictions = adversarialResult.challengeFindings.filter(
      f => f.category === "contradictory_evidence"
    );
    pressure += contradictions.length * 2;
    if (adversarialResult.requiresReselection) pressure += 2;
  }

  if (uncertaintyMap) {
    const highFragile = uncertaintyMap.fragileInferences.filter(f => f.fragility === "high");
    pressure += highFragile.length;
  }

  if (pressure >= 5) return "high";
  if (pressure >= 2) return "moderate";
  return "none";
}

function computeCompositeConfidenceScore(
  certainty: FactualCertaintyLevel,
  stability: InferenceStability,
  completeness: EvidenceCompleteness,
  pressure: ContradictionPressure,
): number {
  const certaintyScores: Record<FactualCertaintyLevel, number> = { high: 90, medium: 65, low: 40, unknown: 15 };
  const stabilityScores: Record<InferenceStability, number> = { stable: 90, sensitive_to_assumptions: 50, highly_fragile: 15 };
  const completenessScores: Record<EvidenceCompleteness, number> = { complete: 90, partial: 50, insufficient: 15 };
  const pressurePenalty: Record<ContradictionPressure, number> = { none: 0, moderate: 20, high: 45 };

  const raw = (
    certaintyScores[certainty] * 0.30 +
    stabilityScores[stability] * 0.30 +
    completenessScores[completeness] * 0.25 +
    (100 - pressurePenalty[pressure]) * 0.15
  );

  return Math.max(0, Math.min(100, Math.round(raw)));
}

function computeTrustInfluence(
  certainty: FactualCertaintyLevel,
  stability: InferenceStability,
  completeness: EvidenceCompleteness,
  pressure: ContradictionPressure,
  detail: KnowledgeConfidenceDetail,
): TrustInfluence {
  const degradation_reasons: string[] = [];
  const certification_blockers: string[] = [];

  if (completeness !== "complete") {
    degradation_reasons.push(completeness === "insufficient" ? "insufficient_evidence" : "partial_evidence");
    certification_blockers.push(`Evidence completeness is ${completeness} — certification requires complete evidence`);
  }

  if (pressure === "high") {
    degradation_reasons.push("high_contradiction_pressure");
    certification_blockers.push("High contradiction pressure — certification forbidden");
  } else if (pressure === "moderate") {
    degradation_reasons.push("moderate_contradiction_pressure");
  }

  if (stability === "highly_fragile") {
    degradation_reasons.push("highly_fragile_inference");
    certification_blockers.push("Inference stability is highly fragile — certification forbidden");
  }

  if (stability === "sensitive_to_assumptions") {
    degradation_reasons.push("sensitive_to_assumptions");
  }

  if (certainty === "unknown") {
    degradation_reasons.push("unknown_factual_certainty");
    certification_blockers.push("Unknown factual certainty — certification forbidden");
  }

  if (detail.collapsed_assumptions > 0) {
    degradation_reasons.push("collapsed_assumptions");
  }

  const should_degrade = degradation_reasons.length > 0;
  const forbids_certification = certification_blockers.length > 0;

  return { should_degrade, degradation_reasons, forbids_certification, certification_blockers };
}

export function formatKnowledgeConfidenceForOutput(kc: KnowledgeConfidence): string {
  const lines: string[] = [
    "KNOWLEDGE CONFIDENCE:",
    "",
    `Factual Certainty: ${kc.factual_certainty_level.toUpperCase()}`,
    `Inference Stability: ${kc.inference_stability.toUpperCase().replace(/_/g, " ")}`,
    `Evidence Completeness: ${kc.evidence_completeness.toUpperCase().replace(/_/g, " ")}`,
    `Contradiction Pressure: ${kc.contradiction_pressure.toUpperCase()}`,
    `Composite Score: ${kc.composite_confidence_score}%`,
    `Certification Eligible: ${kc.certification_eligible ? "YES" : "NO"}`,
  ];

  if (kc.trust_influence.degradation_reasons.length > 0) {
    lines.push("", "TRUST DEGRADATION FACTORS:");
    for (const reason of kc.trust_influence.degradation_reasons) {
      lines.push(`  - ${reason.replace(/_/g, " ")}`);
    }
  }

  if (kc.trust_influence.certification_blockers.length > 0) {
    lines.push("", "CERTIFICATION BLOCKERS:");
    for (const blocker of kc.trust_influence.certification_blockers) {
      lines.push(`  ✗ ${blocker}`);
    }
  }

  lines.push("");
  return lines.join("\n");
}
