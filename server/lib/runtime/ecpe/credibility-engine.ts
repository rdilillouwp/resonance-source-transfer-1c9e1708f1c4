import { storage } from "../../../storage";
import { logSessionEvent } from "../audit-logger";
import { resolvePhaseFamily, readActiveCompositionView, type ActiveCompositionView, type PhaseFamily } from "../decision-route-authority";
import { featureFlags } from "../feature-flags";
import type { EvidenceObject, ClaimObject, CredibilityScore, ReasoningWeight, EcpeSourceType, EcpeEvidenceType } from "@shared/schema";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

const CREDIBILITY_DIMENSION_WEIGHTS = {
  traceability: 0.10,
  verification: 0.12,
  methodologicalQuality: 0.10,
  sampleAdequacy: 0.08,
  domainRelevance: 0.09,
  temporalRelevance: 0.07,
  independence: 0.10,
  internalConsistency: 0.09,
  crossEvidenceConsistency: 0.08,
  falsifiability: 0.06,
  constructPrecision: 0.06,
  manipulationRisk: 0.05,
};

const STRENGTH_FACTOR_WEIGHTS = {
  directness: 0.25,
  effectMagnitude: 0.20,
  specificity: 0.20,
  claimTypeWeight: 0.15,
  replicationSupport: 0.20,
};

const SOURCE_TYPE_CREDIBILITY_CAPS: Partial<Record<EcpeSourceType, number>> = {
  PromptProvidedClaim: 0.35,
  AnecdotalReport: 0.55,
  CrowdsourcedData: 0.60,
};

const SOURCE_TYPE_BASE_SCORES: Record<EcpeSourceType, number> = {
  DirectTelemetry: 0.90,
  PeerReviewedResearch: 0.85,
  ExpertAssessment: 0.80,
  InstitutionalReport: 0.75,
  SystemGenerated: 0.70,
  CrossRunPattern: 0.65,
  AdminInput: 0.70,
  CrowdsourcedData: 0.50,
  AnecdotalReport: 0.40,
  PromptProvidedClaim: 0.25,
};

const CLAIM_TYPE_WEIGHTS: Record<string, number> = {
  causal: 0.9,
  correlational: 0.7,
  descriptive: 0.5,
  predictive: 0.8,
  evaluative: 0.6,
  definitional: 0.4,
  comparative: 0.65,
  existential: 0.5,
};

export interface EvidenceIntakeInput {
  sessionId?: number;
  runId: string;
  sourceType: EcpeSourceType;
  evidenceType: EcpeEvidenceType;
  rawContent: string;
  sourceMetadata?: Record<string, unknown>;
  claims?: Array<{
    claimText: string;
    claimType: string;
    sourceAttribution?: string;
  }>;
}

export interface CredibilityReport {
  evidenceId: number;
  sourceType: string;
  evidenceType: string;
  claims: Array<{
    claimId: number;
    claimText: string;
    claimType: string;
    credibilityDimensions: Record<string, number>;
    baseCredibilityScore: number;
    strengthFactors: Record<string, number>;
    strengthScore: number;
    reasoningWeight: number;
    eliminationEligible: boolean;
    eliminationCondition: string | null;
    memoryEligible: boolean;
    memoryIneligibleReason: string | null;
  }>;
  isQuarantined: boolean;
  isFlaggedAdversarial: boolean;
  provenanceChain: unknown;
}

export async function intakeEvidence(input: EvidenceIntakeInput): Promise<EvidenceObject> {
  const normalizedContent = input.rawContent.trim();
  const transformationHistory = [{
    step: "intake",
    timestamp: new Date().toISOString(),
    action: "raw_to_normalized",
    inputLength: input.rawContent.length,
    outputLength: normalizedContent.length,
  }];

  const evidenceObj = await storage.createEvidenceObject({
    sessionId: input.sessionId ?? null,
    runId: input.runId,
    sourceType: input.sourceType,
    evidenceType: input.evidenceType,
    rawContent: input.rawContent,
    normalizedContent,
    sourceMetadata: input.sourceMetadata ?? null,
    transformationHistory,
    isQuarantined: false,
    quarantineReason: null,
    isFlaggedAdversarial: false,
    adminOverride: null,
  });

  if (input.claims && input.claims.length > 0) {
    for (const claimInput of input.claims) {
      await storage.createClaimObject({
        evidenceId: evidenceObj.id,
        claimText: claimInput.claimText,
        claimType: claimInput.claimType,
        sourceAttribution: claimInput.sourceAttribution ?? null,
        provenanceChain: [{
          step: "decomposition",
          timestamp: new Date().toISOString(),
          evidenceId: evidenceObj.id,
          sourceType: input.sourceType,
        }],
        isMemoryEligible: false,
        memoryIneligibleReason: "Not yet scored",
      });
    }
  } else {
    await storage.createClaimObject({
      evidenceId: evidenceObj.id,
      claimText: normalizedContent,
      claimType: "descriptive",
      sourceAttribution: null,
      provenanceChain: [{
        step: "auto_decomposition",
        timestamp: new Date().toISOString(),
        evidenceId: evidenceObj.id,
        sourceType: input.sourceType,
      }],
      isMemoryEligible: false,
      memoryIneligibleReason: "Not yet scored",
    });
  }

  const intakeLog = {
    evidence_id: evidenceObj.id,
    source_type: input.sourceType,
    evidence_type: input.evidenceType,
    claim_count: input.claims?.length ?? 1,
    run_id: input.runId,
  };
  if (input.sessionId) {
    logSessionEvent(input.sessionId, "ecpe_evidence_intake", intakeLog)
      .catch(err => console.error("[audit-logger] write failed", { sessionId: input.sessionId, phase: "ecpe_evidence_intake", err }));
  } else {
    storage.createAuditLog({
      sessionId: null,
      action: "ecpe_evidence_intake",
      details: intakeLog,
    }).catch(err => console.error("[audit-logger] write failed", { sessionId: null, phase: "ecpe_evidence_intake", err }));
  }

  return evidenceObj;
}

function scoreCredibilityDimensions(
  sourceType: EcpeSourceType,
  evidenceType: EcpeEvidenceType,
  content: string,
  claimType: string
): Record<string, number> {
  const baseScore = SOURCE_TYPE_BASE_SCORES[sourceType] ?? 0.5;

  const contentLength = content.length;
  const hasReferences = /\b(doi|isbn|pmid|arxiv|http|www\.)\b/i.test(content);
  const hasNumbers = /\b\d+(\.\d+)?%?\b/.test(content);
  const hasMethodology = /\b(method|approach|design|protocol|procedure|sample|participants?)\b/i.test(content);

  let traceability = baseScore;
  if (hasReferences) traceability = Math.min(1, traceability + 0.15);

  let verification = baseScore * 0.9;
  if (sourceType === "PeerReviewedResearch") verification = Math.min(1, verification + 0.2);
  if (sourceType === "DirectTelemetry") verification = Math.min(1, verification + 0.25);

  let methodologicalQuality = baseScore * 0.8;
  if (hasMethodology) methodologicalQuality = Math.min(1, methodologicalQuality + 0.15);

  let sampleAdequacy = baseScore * 0.7;
  if (hasNumbers && evidenceType === "Statistical") sampleAdequacy = Math.min(1, sampleAdequacy + 0.2);

  let domainRelevance = baseScore * 0.85;

  let temporalRelevance = baseScore * 0.9;

  let independence = baseScore * 0.8;
  if (sourceType === "PromptProvidedClaim") independence = 0.2;

  let internalConsistency = baseScore * 0.85;
  if (contentLength > 200) internalConsistency = Math.min(1, internalConsistency + 0.05);

  let crossEvidenceConsistency = baseScore * 0.7;

  let falsifiability = baseScore * 0.75;
  if (claimType === "causal" || claimType === "predictive") falsifiability = Math.min(1, falsifiability + 0.1);

  let constructPrecision = baseScore * 0.8;
  if (hasNumbers) constructPrecision = Math.min(1, constructPrecision + 0.1);

  let manipulationRisk = 1 - (baseScore * 0.3);
  if (sourceType === "PromptProvidedClaim") manipulationRisk = 0.2;
  if (sourceType === "DirectTelemetry") manipulationRisk = Math.min(1, manipulationRisk + 0.1);

  return {
    traceability: clamp(traceability),
    verification: clamp(verification),
    methodologicalQuality: clamp(methodologicalQuality),
    sampleAdequacy: clamp(sampleAdequacy),
    domainRelevance: clamp(domainRelevance),
    temporalRelevance: clamp(temporalRelevance),
    independence: clamp(independence),
    internalConsistency: clamp(internalConsistency),
    crossEvidenceConsistency: clamp(crossEvidenceConsistency),
    falsifiability: clamp(falsifiability),
    constructPrecision: clamp(constructPrecision),
    manipulationRisk: clamp(manipulationRisk),
  };
}

function computeBaseCredibilityScore(dimensions: Record<string, number>, sourceType: EcpeSourceType): number {
  let weightedSum = 0;
  for (const [dim, weight] of Object.entries(CREDIBILITY_DIMENSION_WEIGHTS)) {
    weightedSum += (dimensions[dim] ?? 0) * weight;
  }

  const cap = SOURCE_TYPE_CREDIBILITY_CAPS[sourceType];
  if (cap !== undefined) {
    weightedSum = Math.min(weightedSum, cap);
  }

  return clamp(weightedSum);
}

function scoreStrengthFactors(
  claimType: string,
  content: string,
  sourceType: EcpeSourceType
): Record<string, number> {
  const hasDirectEvidence = /\b(directly|observed|measured|recorded|detected)\b/i.test(content);
  const hasMagnitude = /\b(\d+(\.\d+)?%|\bsignificant\b|\bstrong\b|\bmoderate\b)\b/i.test(content);
  const hasSpecific = /\b(specifically|particular|exact|precise|namely)\b/i.test(content);
  const hasReplication = /\b(replicate|reproduce|confirm|corroborate|validate)\b/i.test(content);

  let directness = 0.5;
  if (hasDirectEvidence) directness += 0.25;
  if (sourceType === "DirectTelemetry") directness = Math.min(1, directness + 0.3);

  let effectMagnitude = 0.5;
  if (hasMagnitude) effectMagnitude += 0.2;

  let specificity = 0.5;
  if (hasSpecific) specificity += 0.2;

  const claimTypeWeight = CLAIM_TYPE_WEIGHTS[claimType] ?? 0.5;

  let replicationSupport = 0.3;
  if (hasReplication) replicationSupport += 0.3;
  if (sourceType === "CrossRunPattern") replicationSupport = Math.min(1, replicationSupport + 0.2);

  return {
    directness: clamp(directness),
    effectMagnitude: clamp(effectMagnitude),
    specificity: clamp(specificity),
    claimTypeWeight: clamp(claimTypeWeight),
    replicationSupport: clamp(replicationSupport),
  };
}

function computeStrengthScore(factors: Record<string, number>): number {
  let weightedSum = 0;
  for (const [factor, weight] of Object.entries(STRENGTH_FACTOR_WEIGHTS)) {
    weightedSum += (factors[factor] ?? 0) * weight;
  }
  return clamp(weightedSum);
}

interface IndependentClaim {
  credibilityScore: number;
  reasoningWeight: number;
  evidenceId: number;
  sourceType: string;
  /**
   * Task #2214 Slice 2 (additive capability composition). The producing
   * capability phase family, resolved from the source evidence's
   * `sourceMetadata.phaseId`. Null when the evidence carries no phase linkage
   * (e.g. user-supplied evidence) or an unknown phase. Used ONLY by the
   * flag-gated cross-capability tension check; absent/undefined everywhere on
   * the flag-OFF path, so legacy contradiction behaviour is byte-identical.
   */
  phaseFamily?: PhaseFamily | null;
}

function countIndependentSources(claims: IndependentClaim[]): number {
  const uniqueSources = new Set<string>();
  for (const c of claims) {
    uniqueSources.add(`${c.evidenceId}:${c.sourceType}`);
  }
  return uniqueSources.size;
}

function detectContradictions(claims: IndependentClaim[]): boolean {
  if (claims.length < 2) return false;
  const uniqueEvidence = new Set(claims.map(c => c.evidenceId));
  if (uniqueEvidence.size < 2) return false;
  const scores = claims.map(c => c.credibilityScore);
  const maxScore = Math.max(...scores);
  const minScore = Math.min(...scores);
  return (maxScore - minScore) > 0.50;
}

/** The credibility-spread threshold mirrored from {@link detectContradictions},
 *  reused below to test whether a single capability is INTERNALLY consistent. */
const CONTRADICTION_SPREAD_THRESHOLD = 0.50;

/**
 * Task #2214 Slice 2 (additive capability composition). Resolve the producing
 * capability phase family from an evidence object's `sourceMetadata.phaseId`
 * (attached by the ECPE pipeline hook). Returns null when no phase linkage is
 * present or the phase maps to no known family. PURE — no I/O.
 */
export function familyFromEvidenceMetadata(sourceMetadata: unknown): PhaseFamily | null {
  const meta = (sourceMetadata ?? {}) as Record<string, unknown>;
  const phaseId = typeof meta.phaseId === "string" ? meta.phaseId : null;
  return phaseId ? resolvePhaseFamily(phaseId) : null;
}

/**
 * Task #2214 Slice 2 (additive capability composition). Decide whether a
 * credibility contradiction (already detected by {@link detectContradictions})
 * is purely a CROSS-CAPABILITY tension rather than a credibility-failing
 * contradiction. True ONLY when:
 *   1. every distinct contributing evidence item carries a KNOWN family that is
 *      in the session's active capability set (any unknown / non-active family
 *      → false, preserve the legacy contradiction);
 *   2. the spread is across >= 2 DISTINCT active families; and
 *   3. each family is INTERNALLY consistent (its own claim-score spread does not
 *      itself exceed the contradiction threshold) — so a genuine within-capability
 *      contradiction is never masked by co-present capabilities.
 * PURE — no I/O.
 */
export function isCrossActiveCapabilityTension(
  claims: IndependentClaim[],
  activePhaseFamilies: ReadonlySet<PhaseFamily>,
): boolean {
  const scoresByFamily = new Map<PhaseFamily, number[]>();
  for (const c of claims) {
    const fam = c.phaseFamily ?? null;
    if (!fam || !activePhaseFamilies.has(fam)) return false;
    const scores = scoresByFamily.get(fam) ?? [];
    scores.push(c.credibilityScore);
    scoresByFamily.set(fam, scores);
  }
  if (scoresByFamily.size < 2) return false;
  for (const scores of scoresByFamily.values()) {
    if (scores.length === 0) continue;
    if (Math.max(...scores) - Math.min(...scores) > CONTRADICTION_SPREAD_THRESHOLD) return false;
  }
  return true;
}

function checkEliminationEligibility(
  credibilityScore: number,
  reasoningWeight: number,
  currentEvidenceId: number,
  currentSourceType: string,
  allClaims: IndependentClaim[]
): { eligible: boolean; condition: string | null } {
  const EPSILON = 1e-9;
  if (credibilityScore >= 0.85 - EPSILON && reasoningWeight >= 0.70 - EPSILON) {
    return { eligible: true, condition: "A" };
  }

  if (credibilityScore < 0.70 - EPSILON || reasoningWeight < 0.50 - EPSILON) {
    return { eligible: false, condition: null };
  }

  const qualifyingClaims = allClaims.filter(
    c => c.credibilityScore >= 0.70 - EPSILON && c.reasoningWeight >= 0.50 - EPSILON
      && (c.evidenceId !== currentEvidenceId || c.sourceType !== currentSourceType)
  );
  const otherIndependentCount = countIndependentSources(qualifyingClaims);
  if (otherIndependentCount >= 1) {
    return { eligible: true, condition: "B" };
  }

  return { eligible: false, condition: null };
}

function checkMemoryEligibility(
  credibilityScore: number,
  reasoningWeight: number,
  independentSourceCount: number,
  hasUnresolvedContradictions: boolean,
  sourceType: EcpeSourceType
): { eligible: boolean; reason: string | null } {
  if (sourceType === "PromptProvidedClaim") {
    return { eligible: false, reason: "PromptProvidedClaim  -  automatically memory-INELIGIBLE (prompt-injection defense)" };
  }

  if (credibilityScore < 0.70) {
    return { eligible: false, reason: `Credibility score ${credibilityScore.toFixed(3)} below 0.70 threshold` };
  }

  if (reasoningWeight < 0.50) {
    return { eligible: false, reason: `Reasoning weight ${reasoningWeight.toFixed(3)} below 0.50 threshold` };
  }

  if (independentSourceCount < 2) {
    return { eligible: false, reason: `Only ${independentSourceCount} independent source(s); requires at least 2` };
  }

  if (hasUnresolvedContradictions) {
    return { eligible: false, reason: "Unresolved contradictions exist" };
  }

  return { eligible: true, reason: null };
}

export async function scoreEvidence(evidenceId: number): Promise<CredibilityReport | null> {
  const evidence = await storage.getEvidenceObject(evidenceId);
  if (!evidence) return null;

  const claims = await storage.getClaimsByEvidence(evidenceId);
  if (claims.length === 0) return null;

  const sourceType = evidence.sourceType as EcpeSourceType;
  const evidenceType = evidence.evidenceType as EcpeEvidenceType;

  const claimResults: CredibilityReport["claims"] = [];
  const localClaimScores: IndependentClaim[] = [];

  for (const claim of claims) {
    const dimensions = scoreCredibilityDimensions(sourceType, evidenceType, claim.claimText, claim.claimType);
    const baseCredibilityScore = computeBaseCredibilityScore(dimensions, sourceType);

    await storage.upsertCredibilityScore({
      claimId: claim.id,
      ...dimensions,
      baseCredibilityScore,
      scoringHistory: [{
        timestamp: new Date().toISOString(),
        dimensions,
        baseScore: baseCredibilityScore,
        sourceType,
      }],
    });

    const strengthFactors = scoreStrengthFactors(claim.claimType, claim.claimText, sourceType);
    const strengthScore = computeStrengthScore(strengthFactors);
    const reasoningWeight = baseCredibilityScore * strengthScore;

    localClaimScores.push({
      credibilityScore: baseCredibilityScore,
      reasoningWeight,
      evidenceId: evidence.id,
      sourceType: evidence.sourceType,
    });

    claimResults.push({
      claimId: claim.id,
      claimText: claim.claimText,
      claimType: claim.claimType,
      credibilityDimensions: dimensions,
      baseCredibilityScore,
      strengthFactors,
      strengthScore,
      reasoningWeight,
      eliminationEligible: false,
      eliminationCondition: null,
      memoryEligible: false,
      memoryIneligibleReason: null,
    });
  }

  // Task #2214 Slice 2 (additive capability composition). Resolve THIS evidence's
  // producing family once, and — only when the flag is ON and the evidence has a
  // session — read the session's active-capability view. Both are inert on the
  // flag-OFF path (no extra fetch; selfPhaseFamily is computed but unused).
  const selfPhaseFamily = familyFromEvidenceMetadata(evidence.sourceMetadata);
  let activeView: ActiveCompositionView | null = null;
  if (featureFlags.additiveCapabilityCompositionV1 && evidence.sessionId) {
    const scoringSession = await storage.getSession(evidence.sessionId);
    const activeResult = readActiveCompositionView(
      (scoringSession?.adaptiveIntelligence as unknown as Record<string, unknown> | undefined) ?? null,
      scoringSession?.routeExecutionGeneration ?? 0,
    );
    activeView = activeResult.kind === "valid" ? activeResult.view : null;
  }

  let crossEvidenceClaims: IndependentClaim[] = [...localClaimScores];
  if (evidence.sessionId) {
    const sessionEvidence = await storage.getEvidenceObjectsBySession(evidence.sessionId);
    for (const otherEvidence of sessionEvidence) {
      if (otherEvidence.id === evidence.id) continue;
      const otherClaims = await storage.getClaimsByEvidence(otherEvidence.id);
      for (const oc of otherClaims) {
        const cs = await storage.getCredibilityScore(oc.id);
        const rw = await storage.getReasoningWeight(oc.id);
        if (cs && rw) {
          crossEvidenceClaims.push({
            credibilityScore: cs.baseCredibilityScore,
            reasoningWeight: rw.reasoningWeight,
            evidenceId: otherEvidence.id,
            sourceType: otherEvidence.sourceType,
            // Task #2214 Slice 2: producing family for cross-capability tension.
            phaseFamily: familyFromEvidenceMetadata(otherEvidence.sourceMetadata),
          });
        }
      }
    }
  }

  for (const result of claimResults) {
    const claimSpecificEvidence = crossEvidenceClaims.filter(
      c => c.evidenceId !== evidence.id
    );
    const claimSpecificWithSelf: IndependentClaim[] = [
      { credibilityScore: result.baseCredibilityScore, reasoningWeight: result.reasoningWeight, evidenceId: evidence.id, sourceType: evidence.sourceType, phaseFamily: selfPhaseFamily },
      ...claimSpecificEvidence,
    ];

    const claimIndependentSourceCount = countIndependentSources(claimSpecificWithSelf);
    let claimHasContradictions = detectContradictions(claimSpecificWithSelf);
    // Task #2214 Slice 2 (additive capability composition). When the flag is ON
    // and the session is composite, a credibility "contradiction" arising SOLELY
    // from score differences ACROSS distinct active capabilities (each internally
    // consistent) is cross-capability TENSION — not a credibility-failing
    // contradiction. Downgrade it to non-failing and record a tension signal.
    // Unknown-family or within-capability contradictions are preserved (legacy).
    if (
      claimHasContradictions
      && activeView
      && activeView.isComposite
      && isCrossActiveCapabilityTension(claimSpecificWithSelf, activeView.activePhaseFamilies)
    ) {
      claimHasContradictions = false;
      const tensionLog = {
        run_id: evidence.runId,
        evidence_id: evidence.id,
        claim_id: result.claimId,
        tension_families: [...new Set(
          claimSpecificWithSelf.map(c => c.phaseFamily).filter((f): f is PhaseFamily => !!f),
        )],
        evidence_ids: [...new Set(claimSpecificWithSelf.map(c => c.evidenceId))],
        scores: claimSpecificWithSelf.map(c => Number(c.credibilityScore.toFixed(3))),
      };
      if (evidence.sessionId) {
        logSessionEvent(evidence.sessionId, "ecpe_cross_capability_tension", tensionLog)
          .catch(err => console.error("[audit-logger] write failed", { sessionId: evidence.sessionId, phase: "ecpe_cross_capability_tension", err }));
      } else {
        storage.createAuditLog({
          sessionId: null,
          action: "ecpe_cross_capability_tension",
          details: tensionLog,
        }).catch(err => console.error("[audit-logger] write failed", { sessionId: null, phase: "ecpe_cross_capability_tension", err }));
      }
    }

    const elimination = checkEliminationEligibility(
      result.baseCredibilityScore,
      result.reasoningWeight,
      evidence.id,
      evidence.sourceType,
      claimSpecificWithSelf
    );
    result.eliminationEligible = elimination.eligible;
    result.eliminationCondition = elimination.condition;

    const memoryCheck = checkMemoryEligibility(
      result.baseCredibilityScore,
      result.reasoningWeight,
      claimIndependentSourceCount,
      claimHasContradictions,
      sourceType
    );
    result.memoryEligible = memoryCheck.eligible;
    result.memoryIneligibleReason = memoryCheck.reason;

    await storage.upsertReasoningWeight({
      claimId: result.claimId,
      directness: result.strengthFactors.directness,
      effectMagnitude: result.strengthFactors.effectMagnitude,
      specificity: result.strengthFactors.specificity,
      claimTypeWeight: result.strengthFactors.claimTypeWeight,
      replicationSupport: result.strengthFactors.replicationSupport,
      strengthScore: result.strengthScore,
      reasoningWeight: result.reasoningWeight,
      eliminationEligible: result.eliminationEligible,
      eliminationCondition: result.eliminationCondition,
      memoryEligible: result.memoryEligible,
      memoryIneligibleReason: result.memoryIneligibleReason,
    });

    await storage.updateClaimObject(result.claimId, {
      isMemoryEligible: result.memoryEligible,
      memoryIneligibleReason: result.memoryIneligibleReason,
    });

    const decisionLog = {
      run_id: evidence.runId,
      evidence_id: evidence.id,
      claim_id: result.claimId,
      credibility_score: result.baseCredibilityScore,
      strength_score: result.strengthScore,
      reasoning_weight: result.reasoningWeight,
      elimination_flag: result.eliminationEligible,
      elimination_condition: result.eliminationCondition,
      memory_status: result.memoryEligible ? "ELIGIBLE" : "INELIGIBLE",
      memory_ineligible_reason: result.memoryIneligibleReason,
      independent_source_count: claimIndependentSourceCount,
      has_contradictions: claimHasContradictions,
    };

    if (evidence.sessionId) {
      logSessionEvent(evidence.sessionId, "ecpe_credibility_decision", decisionLog)
        .catch(err => console.error("[audit-logger] write failed", { sessionId: evidence.sessionId, phase: "ecpe_credibility_decision", err }));
    } else {
      storage.createAuditLog({
        sessionId: null,
        action: "ecpe_credibility_decision",
        details: decisionLog,
      }).catch(err => console.error("[audit-logger] write failed", { sessionId: null, phase: "ecpe_credibility_decision", err }));
    }
  }

  return {
    evidenceId: evidence.id,
    sourceType: evidence.sourceType,
    evidenceType: evidence.evidenceType,
    claims: claimResults,
    isQuarantined: evidence.isQuarantined,
    isFlaggedAdversarial: evidence.isFlaggedAdversarial,
    provenanceChain: evidence.transformationHistory,
  };
}

export interface TelemetryOverride {
  claimId: number;
  credibility: number;
  overriddenClaims: Array<{ claimId: number; evidenceId: number; previousWeight: number; newWeight: number }>;
  description: string;
}

export async function evaluateEvidence(evidenceId: number): Promise<{
  report: CredibilityReport | null;
  telemetryOverrides: TelemetryOverride[];
}> {
  const report = await scoreEvidence(evidenceId);
  if (!report) return { report: null, telemetryOverrides: [] };

  const evidence = await storage.getEvidenceObject(evidenceId);
  if (!evidence) return { report, telemetryOverrides: [] };

  const telemetryOverrides: TelemetryOverride[] = [];
  const sourceType = evidence.sourceType as EcpeSourceType;

  const metadata = (evidence.sourceMetadata ?? {}) as Record<string, unknown>;
  const hasVerifiedIntegrity = sourceType === "DirectTelemetry"
    && (metadata.instrumentationVerified === true
      || metadata.integrityChecked === true
      || metadata.calibrationStatus === "verified");

  if (hasVerifiedIntegrity && evidence.sessionId) {
    for (const claim of report.claims) {
      if (claim.baseCredibilityScore >= 0.70) {
        const override: TelemetryOverride = {
          claimId: claim.claimId,
          credibility: claim.baseCredibilityScore,
          overriddenClaims: [],
          description: `DirectTelemetry claim #${claim.claimId} (verified instrumentation) overrides survey interpretation conflicts (credibility: ${claim.baseCredibilityScore.toFixed(3)})`,
        };

        const sessionEvidence = await storage.getEvidenceObjectsBySession(evidence.sessionId);
        for (const otherEv of sessionEvidence) {
          if (otherEv.id === evidence.id) continue;
          const otherType = otherEv.sourceType as EcpeSourceType;
          const otherMeta = (otherEv.sourceMetadata ?? {}) as Record<string, unknown>;
          const isSurveyInterpretation = otherType === "AnecdotalReport"
            || otherType === "CrowdsourcedData"
            || otherType === "PromptProvidedClaim"
            || otherMeta.isSurveyInterpretation === true
            || otherMeta.evidenceCategory === "survey_interpretation";

          if (!isSurveyInterpretation) continue;

          const otherClaims = await storage.getClaimsByEvidence(otherEv.id);
          for (const oc of otherClaims) {
            const rw = await storage.getReasoningWeight(oc.id);
            if (rw && rw.reasoningWeight > 0) {
              const suppressedWeight = rw.reasoningWeight * 0.5;
              await storage.upsertReasoningWeight({
                claimId: oc.id,
                directness: rw.directness,
                effectMagnitude: rw.effectMagnitude,
                specificity: rw.specificity,
                claimTypeWeight: rw.claimTypeWeight,
                replicationSupport: rw.replicationSupport,
                strengthScore: rw.strengthScore,
                reasoningWeight: suppressedWeight,
                eliminationEligible: false,
                eliminationCondition: "overridden_by_telemetry",
                memoryEligible: false,
                memoryIneligibleReason: `Overridden by verified DirectTelemetry claim #${claim.claimId}`,
              });
              override.overriddenClaims.push({
                claimId: oc.id,
                evidenceId: otherEv.id,
                previousWeight: rw.reasoningWeight,
                newWeight: suppressedWeight,
              });
            }
          }
        }

        telemetryOverrides.push(override);

        logSessionEvent(evidence.sessionId, "ecpe_telemetry_override", {
          telemetryClaim: claim.claimId,
          credibility: claim.baseCredibilityScore,
          instrumentationVerified: true,
          overriddenCount: override.overriddenClaims.length,
          overriddenClaims: override.overriddenClaims,
        }).catch(err => console.error("[audit-logger] write failed", { sessionId: evidence.sessionId, phase: "ecpe_telemetry_override", err }));
      }
    }
  }

  return { report, telemetryOverrides };
}

export async function storePatternToMemory(
  claimId: number,
  patternSignature: string,
  storedBy?: string
): Promise<{ stored: boolean; reason: string; memoryId?: number }> {
  const claim = await storage.getClaimObject(claimId);
  if (!claim) return { stored: false, reason: "Claim not found" };

  const evidence = await storage.getEvidenceObject(claim.evidenceId);
  if (!evidence) return { stored: false, reason: "Evidence not found" };

  const sourceType = evidence.sourceType as EcpeSourceType;

  const credScore = await storage.getCredibilityScore(claimId);
  const rWeight = await storage.getReasoningWeight(claimId);

  if (!credScore || !rWeight) {
    return { stored: false, reason: "Claim has not been scored yet" };
  }

  let crossClaims: IndependentClaim[] = [{
    credibilityScore: credScore.baseCredibilityScore,
    reasoningWeight: rWeight.reasoningWeight,
    evidenceId: evidence.id,
    sourceType: evidence.sourceType,
  }];

  if (evidence.sessionId) {
    const sessionEvidence = await storage.getEvidenceObjectsBySession(evidence.sessionId);
    for (const otherEvidence of sessionEvidence) {
      if (otherEvidence.id === evidence.id) continue;
      const otherClaims = await storage.getClaimsByEvidence(otherEvidence.id);
      for (const oc of otherClaims) {
        const cs = await storage.getCredibilityScore(oc.id);
        const rw = await storage.getReasoningWeight(oc.id);
        if (cs && rw) {
          crossClaims.push({
            credibilityScore: cs.baseCredibilityScore,
            reasoningWeight: rw.reasoningWeight,
            evidenceId: otherEvidence.id,
            sourceType: otherEvidence.sourceType,
          });
        }
      }
    }
  }

  const independentSourceCount = countIndependentSources(crossClaims);
  const hasContradictions = detectContradictions(crossClaims);

  const memoryCheck = checkMemoryEligibility(
    credScore.baseCredibilityScore,
    rWeight.reasoningWeight,
    independentSourceCount,
    hasContradictions,
    sourceType
  );

  if (!memoryCheck.eligible) {
    await storage.createEcpePatternMemory({
      claimId,
      patternSignature,
      credibilityScore: credScore.baseCredibilityScore,
      strengthScore: rWeight.strengthScore,
      reasoningWeight: rWeight.reasoningWeight,
      independentSourceCount,
      hasUnresolvedContradictions: hasContradictions,
      memoryStatus: "INELIGIBLE",
      storedBy: storedBy ?? "system",
    });
    return { stored: false, reason: memoryCheck.reason ?? "INELIGIBLE" };
  }

  const memory = await storage.createEcpePatternMemory({
    claimId,
    patternSignature,
    credibilityScore: credScore.baseCredibilityScore,
    strengthScore: rWeight.strengthScore,
    reasoningWeight: rWeight.reasoningWeight,
    independentSourceCount,
    hasUnresolvedContradictions: hasContradictions,
    memoryStatus: "STORED",
    storedBy: storedBy ?? "system",
  });

  return { stored: true, reason: "Pattern stored successfully", memoryId: memory.id };
}

export async function generateCredibilityReportForSession(sessionId: number): Promise<CredibilityReport[]> {
  const evidenceObjects = await storage.getEvidenceObjectsBySession(sessionId);
  const reports: CredibilityReport[] = [];

  for (const evidence of evidenceObjects) {
    const report = await scoreEvidence(evidence.id);
    if (report) {
      reports.push(report);
    }
  }

  return reports;
}

function clamp(value: number, min = 0, max = 1): number {
  return Math.max(min, Math.min(max, value));
}
