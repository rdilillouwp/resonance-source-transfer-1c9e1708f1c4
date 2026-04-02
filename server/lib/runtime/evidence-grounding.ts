import type { ProblemModel, ProblemAssumption } from "./cognitive-model-builder";
import type { HypothesisGenerationResult, Hypothesis } from "./hypothesis-generator";
import type { AdversarialChallengeResult } from "./adversarial-challenge";
import type { UncertaintyMap } from "./uncertainty-map";

export type GroundingClass = "verified" | "user_stated" | "inferred" | "assumed" | "unknown";

export type ClaimType = "factual" | "causal" | "evaluative" | "predictive" | "prescriptive";

export interface ClaimRegistryEntry {
  claim_id: string;
  claim_text: string;
  claim_type: ClaimType;
  grounding_class: GroundingClass;
  source_refs: string[];
  depends_on_claim_ids: string[];
  decision_relevance: "critical" | "important" | "supporting" | "contextual";
  verification_status: "verified" | "unverified" | "failed" | "not_applicable";
  if_wrong_impact: "catastrophic" | "high" | "moderate" | "low" | "negligible";
}

export interface ClaimRegistry {
  claims: ClaimRegistryEntry[];
  generatedAt: number;
  sourceSessionInput: boolean;
  sourceProblemModel: boolean;
  sourceHypotheses: boolean;
  sourceAdversarial: boolean;
}

export interface GroundingCoverage {
  total_decision_relevant_claims: number;
  verified_claims: number;
  user_stated_claims: number;
  inferred_claims: number;
  assumed_claims: number;
  unknown_claims: number;
  critical_verified_claims: number;
  critical_unverified_claims: number;
  verification_failures: number;
  grounding_coverage_ratio: number;
  strong_grounding_ratio: number;
}

export interface ExternalEvidenceRequirement {
  required: boolean;
  reasons: string[];
  missing_evidence_domains: string[];
  prompt_class: "internal" | "hypothetical" | "subjective" | "empirical" | "mixed";
}

export type EpistemicGroundingVerdict = "grounded" | "partially_grounded" | "weakly_grounded" | "ungrounded";

export interface EvidenceGroundingGateResult {
  verdict: EpistemicGroundingVerdict;
  passed: boolean;
  certification_eligible: boolean;
  degraded_required: boolean;
  blockers: string[];
  warnings: string[];
  grounding_coverage: GroundingCoverage;
  external_evidence: ExternalEvidenceRequirement;
  framing_adjustments: FramingAdjustment[];
  evaluatedAt: number;
}

export interface FramingAdjustment {
  claim_id: string;
  adjustment_type: "conditional" | "separate_verified" | "explicit_assumption" | "hedge_specific";
  reason: string;
}

const REAL_WORLD_FACT_PATTERNS: RegExp[] = [
  /\b(current|latest|recent|today|now|2024|2025|2026)\s+(price|rate|value|data|statistic|number|figure|regulation|law|policy)\b/i,
  /\b(market|stock|index|GDP|inflation|interest\s+rate|exchange\s+rate)\b/i,
  /\b(according\s+to|based\s+on|research\s+shows|studies?\s+(show|indicate|suggest))\b/i,
  /\b(how\s+much\s+does|what\s+is\s+the\s+(cost|price|rate|value)\s+of)\b/i,
  /\b(tax\s+(rate|bracket|law)|regulation|compliance|legal\s+requirement)\b/i,
  /\b(population|demographic|census|statistic|metric)\b/i,
  /\b(scientific|medical|clinical|pharmaceutical|diagnostic)\b/i,
  /\b(current\s+state\s+of|status\s+of|where\s+does.*stand)\b/i,
];

const INTERNAL_HYPOTHETICAL_PATTERNS: RegExp[] = [
  /\b(hypothetically|imagine|suppose|what\s+if|in\s+theory)\b/i,
  /\b(how\s+do\s+i\s+feel|what\s+do\s+you\s+think|in\s+your\s+opinion)\b/i,
  /\b(creative|brainstorm|imagine|fiction|story|narrative)\b/i,
  /\b(personally|subjectively|emotionally)\b/i,
  /\b(help\s+me\s+(think|decide|reflect|process))\b/i,
  /\b(my\s+(values|priorities|goals|feelings|beliefs))\b/i,
];

export function buildClaimRegistry(
  userInput: string,
  problemModel: ProblemModel | null,
  hypothesisResult: HypothesisGenerationResult | null,
  adversarialResult: AdversarialChallengeResult | null,
  uncertaintyMap: UncertaintyMap | null,
): ClaimRegistry {
  const claims: ClaimRegistryEntry[] = [];
  let claimCounter = 0;

  function nextId(): string {
    claimCounter++;
    return `claim_${claimCounter}`;
  }

  if (problemModel) {
    for (const fact of problemModel.knownFacts) {
      claims.push({
        claim_id: nextId(),
        claim_text: fact,
        claim_type: "factual",
        grounding_class: "user_stated",
        source_refs: ["user_input", "problem_model.knownFacts"],
        depends_on_claim_ids: [],
        decision_relevance: "supporting",
        verification_status: "not_applicable",
        if_wrong_impact: "moderate",
      });
    }

    for (const assumption of problemModel.assumptions) {
      const groundingClass = classifyAssumption(assumption);
      const relevance = assumption.fragility === "fragile" ? "critical" as const : "important" as const;

      claims.push({
        claim_id: nextId(),
        claim_text: assumption.text,
        claim_type: "evaluative",
        grounding_class: groundingClass,
        source_refs: assumption.supportedBy
          ? ["problem_model.assumptions", `supported_by:${assumption.supportedBy}`]
          : ["problem_model.assumptions"],
        depends_on_claim_ids: [],
        decision_relevance: relevance,
        verification_status: groundingClass === "verified" ? "verified" : "unverified",
        if_wrong_impact: assumption.fragility === "fragile" ? "high" : "moderate",
      });
    }

    for (const link of problemModel.causalLinks) {
      const causalClaimId = nextId();
      const groundingClass: GroundingClass = link.strength === "strong" ? "inferred" : "assumed";
      claims.push({
        claim_id: causalClaimId,
        claim_text: `${link.from} causes/leads to ${link.to}`,
        claim_type: "causal",
        grounding_class: groundingClass,
        source_refs: ["problem_model.causalLinks"],
        depends_on_claim_ids: [],
        decision_relevance: link.strength === "weak" ? "critical" : "important",
        verification_status: "unverified",
        if_wrong_impact: link.strength === "weak" ? "high" : "moderate",
      });
    }

    for (const unknown of problemModel.unknowns) {
      claims.push({
        claim_id: nextId(),
        claim_text: unknown,
        claim_type: "factual",
        grounding_class: "unknown",
        source_refs: ["problem_model.unknowns"],
        depends_on_claim_ids: [],
        decision_relevance: "important",
        verification_status: "unverified",
        if_wrong_impact: "moderate",
      });
    }
  }

  if (hypothesisResult && hypothesisResult.hypotheses.length > 0) {
    const leadingHyp = hypothesisResult.hypotheses.find(h => h.id === hypothesisResult.selectedLeading)
      || hypothesisResult.hypotheses[0];

    if (leadingHyp) {
      const hypClaimId = nextId();
      claims.push({
        claim_id: hypClaimId,
        claim_text: leadingHyp.summary,
        claim_type: "prescriptive",
        grounding_class: "inferred",
        source_refs: [`hypothesis:${leadingHyp.id}`, "hypothesis_selection"],
        depends_on_claim_ids: [],
        decision_relevance: "critical",
        verification_status: "unverified",
        if_wrong_impact: "high",
      });

      for (const evidence of leadingHyp.supportingEvidence) {
        claims.push({
          claim_id: nextId(),
          claim_text: evidence,
          claim_type: "factual",
          grounding_class: "inferred",
          source_refs: [`hypothesis:${leadingHyp.id}`, "supporting_evidence"],
          depends_on_claim_ids: [hypClaimId],
          decision_relevance: "supporting",
          verification_status: "unverified",
          if_wrong_impact: "moderate",
        });
      }

      for (const assumption of leadingHyp.keyAssumptions) {
        claims.push({
          claim_id: nextId(),
          claim_text: assumption,
          claim_type: "evaluative",
          grounding_class: "assumed",
          source_refs: [`hypothesis:${leadingHyp.id}`, "key_assumptions"],
          depends_on_claim_ids: [hypClaimId],
          decision_relevance: "critical",
          verification_status: "unverified",
          if_wrong_impact: "high",
        });
      }
    }
  }

  if (adversarialResult) {
    for (const finding of adversarialResult.challengeFindings) {
      if (finding.severity === "critical") {
        claims.push({
          claim_id: nextId(),
          claim_text: finding.finding,
          claim_type: "evaluative",
          grounding_class: "inferred",
          source_refs: ["adversarial_challenge", `category:${finding.category}`],
          depends_on_claim_ids: [],
          decision_relevance: "critical",
          verification_status: finding.severity === "critical" ? "failed" : "unverified",
          if_wrong_impact: "high",
        });
      }
    }

    for (const af of adversarialResult.assumptionFragility) {
      if (af.fragility === "collapsed") {
        const existingClaim = claims.find(
          c => c.claim_text.toLowerCase().includes(af.assumption.toLowerCase().slice(0, 30))
        );
        if (existingClaim) {
          existingClaim.verification_status = "failed";
          existingClaim.grounding_class = "assumed";
          existingClaim.if_wrong_impact = "high";
        }
      }
    }
  }

  upgradeRelevanceForDependencies(claims);

  return {
    claims,
    generatedAt: Date.now(),
    sourceSessionInput: true,
    sourceProblemModel: !!problemModel,
    sourceHypotheses: !!hypothesisResult,
    sourceAdversarial: !!adversarialResult,
  };
}

function classifyAssumption(assumption: ProblemAssumption): GroundingClass {
  if (assumption.type === "explicit" && assumption.supportedBy && assumption.fragility === "solid") {
    return "verified";
  }
  if (assumption.type === "explicit" && assumption.supportedBy) {
    return "user_stated";
  }
  if (assumption.type === "inferred" && assumption.supportedBy) {
    return "inferred";
  }
  if (assumption.type === "implicit" || !assumption.supportedBy) {
    return "assumed";
  }
  return "inferred";
}

function upgradeRelevanceForDependencies(claims: ClaimRegistryEntry[]): void {
  const criticalIds = new Set(claims.filter(c => c.decision_relevance === "critical").map(c => c.claim_id));
  for (const claim of claims) {
    if (claim.depends_on_claim_ids.some(id => criticalIds.has(id)) && claim.decision_relevance === "contextual") {
      claim.decision_relevance = "supporting";
    }
  }
}

export function computeGroundingCoverage(registry: ClaimRegistry): GroundingCoverage {
  const decisionRelevant = registry.claims.filter(
    c => c.decision_relevance === "critical" || c.decision_relevance === "important" || c.decision_relevance === "supporting"
  );

  const total = decisionRelevant.length;
  const verified = decisionRelevant.filter(c => c.grounding_class === "verified").length;
  const userStated = decisionRelevant.filter(c => c.grounding_class === "user_stated").length;
  const inferred = decisionRelevant.filter(c => c.grounding_class === "inferred").length;
  const assumed = decisionRelevant.filter(c => c.grounding_class === "assumed").length;
  const unknown = decisionRelevant.filter(c => c.grounding_class === "unknown").length;

  const criticalClaims = decisionRelevant.filter(c => c.decision_relevance === "critical");
  const criticalVerified = criticalClaims.filter(
    c => c.grounding_class === "verified" || c.grounding_class === "user_stated"
  ).length;
  const criticalUnverified = criticalClaims.length - criticalVerified;

  const verificationFailures = decisionRelevant.filter(c => c.verification_status === "failed").length;

  const groundedCount = verified + userStated + inferred;
  const groundingCoverageRatio = total > 0 ? Math.round((groundedCount / total) * 100) / 100 : 0;
  const strongGroundedCount = verified + userStated;
  const strongGroundingRatio = total > 0 ? Math.round((strongGroundedCount / total) * 100) / 100 : 0;

  return {
    total_decision_relevant_claims: total,
    verified_claims: verified,
    user_stated_claims: userStated,
    inferred_claims: inferred,
    assumed_claims: assumed,
    unknown_claims: unknown,
    critical_verified_claims: criticalVerified,
    critical_unverified_claims: criticalUnverified,
    verification_failures: verificationFailures,
    grounding_coverage_ratio: groundingCoverageRatio,
    strong_grounding_ratio: strongGroundingRatio,
  };
}

export function detectExternalEvidenceRequirement(
  userInput: string,
  problemModel: ProblemModel | null,
): ExternalEvidenceRequirement {
  const realWorldSignals = REAL_WORLD_FACT_PATTERNS.filter(p => p.test(userInput)).length;
  const internalSignals = INTERNAL_HYPOTHETICAL_PATTERNS.filter(p => p.test(userInput)).length;

  const missingDomains: string[] = [];
  const reasons: string[] = [];

  if (problemModel) {
    for (const unknown of problemModel.unknowns) {
      const lowerUnknown = unknown.toLowerCase();
      if (
        lowerUnknown.includes("current") ||
        lowerUnknown.includes("actual") ||
        lowerUnknown.includes("real") ||
        lowerUnknown.includes("market") ||
        lowerUnknown.includes("price") ||
        lowerUnknown.includes("rate") ||
        lowerUnknown.includes("data") ||
        lowerUnknown.includes("statistic")
      ) {
        missingDomains.push(unknown);
      }
    }

    for (const assumption of problemModel.assumptions) {
      if (
        assumption.fragility === "fragile" &&
        assumption.type === "implicit" &&
        !assumption.supportedBy
      ) {
        reasons.push(`Fragile implicit assumption without support: "${assumption.text.slice(0, 80)}"`);
      }
    }
  }

  if (missingDomains.length > 0) {
    reasons.push(`${missingDomains.length} unknown(s) reference real-world data not available in session`);
  }

  if (realWorldSignals >= 2) {
    reasons.push(`${realWorldSignals} real-world fact pattern(s) detected in prompt`);
  }

  let promptClass: ExternalEvidenceRequirement["prompt_class"];
  if (internalSignals >= 2 && realWorldSignals === 0) {
    promptClass = "subjective";
  } else if (internalSignals >= 1 && realWorldSignals === 0) {
    promptClass = "internal";
  } else if (realWorldSignals >= 2 && internalSignals === 0) {
    promptClass = "empirical";
  } else if (realWorldSignals >= 1 && internalSignals >= 1) {
    promptClass = "mixed";
  } else if (INTERNAL_HYPOTHETICAL_PATTERNS.some(p => p.test(userInput))) {
    promptClass = "hypothetical";
  } else {
    promptClass = "mixed";
  }

  const required = (
    promptClass === "empirical" ||
    (promptClass === "mixed" && realWorldSignals >= 2) ||
    missingDomains.length >= 2 ||
    (reasons.length >= 2 && promptClass !== "subjective" && promptClass !== "internal" && promptClass !== "hypothetical")
  );

  return {
    required,
    reasons,
    missing_evidence_domains: missingDomains,
    prompt_class: promptClass,
  };
}

export function evaluateEvidenceGroundingGate(
  registry: ClaimRegistry,
  coverage: GroundingCoverage,
  externalEvidence: ExternalEvidenceRequirement,
  uncertaintyMap: UncertaintyMap | null,
): EvidenceGroundingGateResult {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const framingAdjustments: FramingAdjustment[] = [];

  const criticalClaims = registry.claims.filter(c => c.decision_relevance === "critical");
  const criticalAssumedButSettled = criticalClaims.filter(
    c => (c.grounding_class === "assumed" || c.grounding_class === "unknown") &&
         c.verification_status !== "failed"
  );

  if (criticalAssumedButSettled.length > 0) {
    const treatedAsSettled = criticalAssumedButSettled.filter(
      c => c.verification_status === "not_applicable" || c.verification_status === "verified"
    );
    if (treatedAsSettled.length > 0) {
      blockers.push(
        `${treatedAsSettled.length} critical claim(s) are assumed/unknown but treated as settled: ${treatedAsSettled.map(c => c.claim_id).join(", ")}`
      );
    }
  }

  const verificationFailures = criticalClaims.filter(c => c.verification_status === "failed");
  if (verificationFailures.length > 0) {
    blockers.push(
      `${verificationFailures.length} critical claim(s) failed verification: ${verificationFailures.map(c => c.claim_id).join(", ")}`
    );
  }

  if (externalEvidence.required && externalEvidence.missing_evidence_domains.length > 0) {
    blockers.push(
      `External evidence required but missing for: ${externalEvidence.missing_evidence_domains.slice(0, 3).join("; ")}`
    );
  }

  const criticalInferred = criticalClaims.filter(
    c => c.grounding_class === "inferred"
  ).length;
  const criticalAssumedOrUnknown = criticalClaims.filter(
    c => c.grounding_class === "assumed" || c.grounding_class === "unknown"
  ).length;
  if (criticalAssumedOrUnknown > 0 && coverage.critical_verified_claims === 0 && criticalInferred === 0) {
    blockers.push(
      `All ${coverage.critical_unverified_claims} critical claim(s) are assumed/unknown with no verified or inferred support — final action depends entirely on unverified assumptions`
    );
  }

  if (coverage.assumed_claims > coverage.total_decision_relevant_claims * 0.5 && coverage.total_decision_relevant_claims > 2) {
    warnings.push(
      `Over half of decision-relevant claims (${coverage.assumed_claims}/${coverage.total_decision_relevant_claims}) are assumed`
    );
  }

  if (coverage.unknown_claims > 0) {
    warnings.push(`${coverage.unknown_claims} claim(s) have unknown grounding status`);
  }

  if (coverage.grounding_coverage_ratio < 0.4) {
    warnings.push(`Low grounding coverage ratio: ${coverage.grounding_coverage_ratio}`);
  }

  if (uncertaintyMap && !uncertaintyMap.certificationEligible) {
    warnings.push("Uncertainty map blocks certification independently");
  }

  const criticalUnverifiedClaims = criticalClaims.filter(
    c => c.grounding_class === "assumed" || c.grounding_class === "unknown"
  );
  for (const claim of criticalUnverifiedClaims) {
    framingAdjustments.push({
      claim_id: claim.claim_id,
      adjustment_type: "conditional",
      reason: `Critical claim "${claim.claim_text.slice(0, 60)}" is ${claim.grounding_class} — answer should be conditional on this`,
    });
  }

  const importantAssumed = registry.claims.filter(
    c => c.decision_relevance === "important" && c.grounding_class === "assumed"
  );
  for (const claim of importantAssumed) {
    framingAdjustments.push({
      claim_id: claim.claim_id,
      adjustment_type: "explicit_assumption",
      reason: `Important claim "${claim.claim_text.slice(0, 60)}" is assumed — should be explicitly flagged`,
    });
  }

  let verdict: EpistemicGroundingVerdict;
  let certificationEligible: boolean;
  let degradedRequired: boolean;

  if (coverage.total_decision_relevant_claims === 0) {
    verdict = "grounded";
    certificationEligible = true;
    degradedRequired = false;
  } else if (blockers.length > 0) {
    verdict = coverage.grounding_coverage_ratio < 0.3 ? "ungrounded" : "weakly_grounded";
    certificationEligible = false;
    degradedRequired = true;
  } else if (warnings.length > 2 || coverage.grounding_coverage_ratio < 0.5) {
    verdict = "partially_grounded";
    certificationEligible = false;
    degradedRequired = true;
  } else if (warnings.length > 0 || coverage.grounding_coverage_ratio < 0.8) {
    verdict = "partially_grounded";
    certificationEligible = true;
    degradedRequired = false;
  } else {
    verdict = "grounded";
    certificationEligible = true;
    degradedRequired = false;
  }

  return {
    verdict,
    passed: certificationEligible,
    certification_eligible: certificationEligible,
    degraded_required: degradedRequired,
    blockers,
    warnings,
    grounding_coverage: coverage,
    external_evidence: externalEvidence,
    framing_adjustments: framingAdjustments,
    evaluatedAt: Date.now(),
  };
}

export function computeOutputFramingGuidance(
  gateResult: EvidenceGroundingGateResult,
  registry: ClaimRegistry,
): string[] {
  const guidance: string[] = [];

  if (gateResult.verdict === "grounded") {
    return [];
  }

  const verifiedClaims = registry.claims.filter(
    c => c.grounding_class === "verified" || c.grounding_class === "user_stated"
  );
  const assumedCritical = registry.claims.filter(
    c => c.decision_relevance === "critical" && (c.grounding_class === "assumed" || c.grounding_class === "unknown")
  );

  if (verifiedClaims.length > 0 && assumedCritical.length > 0) {
    guidance.push("VERIFIED_SEPARATION: Explicitly separate verified findings from assumption-dependent conclusions");
  }

  if (assumedCritical.length > 0) {
    for (const claim of assumedCritical.slice(0, 3)) {
      guidance.push(
        `CONDITIONAL: Make conclusion conditional on assumption: "${claim.claim_text.slice(0, 80)}"`
      );
    }
  }

  if (gateResult.external_evidence.required && gateResult.external_evidence.missing_evidence_domains.length > 0) {
    guidance.push(
      `EVIDENCE_GAP: Note that external verification is needed for: ${gateResult.external_evidence.missing_evidence_domains.slice(0, 2).join("; ")}`
    );
  }

  if (gateResult.grounding_coverage.verification_failures > 0) {
    guidance.push("FAILED_CLAIMS: Explicitly note which critical assumptions failed verification and how this affects reliability");
  }

  return guidance;
}

export function runFullEvidenceGrounding(
  userInput: string,
  problemModel: ProblemModel | null,
  hypothesisResult: HypothesisGenerationResult | null,
  adversarialResult: AdversarialChallengeResult | null,
  uncertaintyMap: UncertaintyMap | null,
): {
  claimRegistry: ClaimRegistry;
  groundingCoverage: GroundingCoverage;
  externalEvidenceRequirement: ExternalEvidenceRequirement;
  groundingGateResult: EvidenceGroundingGateResult;
  outputFramingGuidance: string[];
  epistemicGroundingPassed: boolean;
} {
  const claimRegistry = buildClaimRegistry(
    userInput,
    problemModel,
    hypothesisResult,
    adversarialResult,
    uncertaintyMap,
  );

  const groundingCoverage = computeGroundingCoverage(claimRegistry);

  const externalEvidenceRequirement = detectExternalEvidenceRequirement(userInput, problemModel);

  const groundingGateResult = evaluateEvidenceGroundingGate(
    claimRegistry,
    groundingCoverage,
    externalEvidenceRequirement,
    uncertaintyMap,
  );

  const outputFramingGuidance = computeOutputFramingGuidance(groundingGateResult, claimRegistry);

  const epistemicGroundingPassed = groundingGateResult.passed;

  return {
    claimRegistry,
    groundingCoverage,
    externalEvidenceRequirement,
    groundingGateResult,
    outputFramingGuidance,
    epistemicGroundingPassed,
  };
}
