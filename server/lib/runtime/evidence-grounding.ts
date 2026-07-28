import type { ProblemModel, ProblemAssumption } from "./cognitive-model-builder";
import type { HypothesisGenerationResult, Hypothesis } from "./hypothesis-generator";
import type { AdversarialChallengeResult } from "./adversarial-challenge";
import type { UncertaintyMap } from "./uncertainty-map";
import { featureFlags } from "./feature-flags";

export type GroundingClass = "verified" | "user_stated" | "inferred" | "assumed" | "unknown";

/**
 * Four-layer grounding type for claim classification.
 *
 * `CLAIMED_FACT` is distinct from `INFERRED`: it represents a claim that the
 * user themselves asserted but that the system has NOT independently verified.
 * Unlike `INFERRED` (which is derived from available evidence by the reasoning
 * engine), a `CLAIMED_FACT` is taken from user input and carries no external
 * corroboration. The grounding gate treats `CLAIMED_FACT` as a blocker when
 * all critical claims are user-stated and no verified evidence exists.
 */
export type FourLayerGroundingType = "VERIFIED_FACT" | "CLAIMED_FACT" | "INFERRED" | "ASSUMPTION" | "SPECULATIVE";

export type ClaimType = "factual" | "causal" | "evaluative" | "predictive" | "prescriptive";

export interface ClaimRegistryEntry {
  claim_id: string;
  claim_text: string;
  claim_type: ClaimType;
  grounding_class: GroundingClass;
  grounding_type: FourLayerGroundingType;
  grounding_source: string;
  dependency_chain: string[];
  source_refs: string[];
  depends_on_claim_ids: string[];
  decision_relevance: "critical" | "important" | "supporting" | "contextual";
  verification_status: "verified" | "unverified" | "failed" | "not_applicable";
  if_wrong_impact: "catastrophic" | "high" | "moderate" | "low" | "negligible";
  /**
   * Task #2261: true when this claim (or a split sub-part of it) was actually
   * sent through the real-world verification loop in claim-verification-service.ts.
   * Distinguishes "checked and still unresolved" from claims that were never
   * in scope for verification — used by the certification gate to fail closed
   * only on claims that were genuinely put through the check.
   */
  authority_claim_checked?: boolean;
  /** Task #2261: the exact (possibly split) sub-text that was found CONTRADICTED. */
  contradicted_claim_text?: string;
  /** Task #2261: one-line evidence-backed rationale captured on a CONTRADICTED verdict. */
  contradiction_rationale?: string;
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

/**
 * Task #2623: Single authoritative helper for promoting a claim to the
 * "verified" state. Any code path that sets `verification_status = "verified"`
 * MUST also set `grounding_class = "verified"` and
 * `grounding_type = "VERIFIED_FACT"` — leaving any of these three fields
 * behind creates an inconsistent state (e.g. CLAIMED_FACT + verified) that
 * downstream certification gates cannot handle safely.
 *
 * This helper is the only place where all three fields are written together.
 * Call sites MUST use this function instead of spreading the three fields
 * manually. `verifyClaimsAgainstSources` was the sole call site at the time
 * this was written; any new verification path added in the future must also
 * route through this helper.
 *
 * Additional fields (authority_claim_checked, contradicted_claim_text, etc.)
 * are intentionally left to the caller — they are outcome-specific metadata,
 * not part of the verified-state invariant itself.
 */
export function promoteClaimToVerified(entry: ClaimRegistryEntry): ClaimRegistryEntry {
  // Runtime assertion: detect and loudly reject any call that would leave the
  // entry in a partial-promotion state. In practice this fires only if a bug
  // already set one field without the other; the assertion is the sentinel.
  if (
    entry.verification_status === "verified" &&
    (entry.grounding_class !== "verified" || entry.grounding_type !== "VERIFIED_FACT")
  ) {
    console.error(
      `[CLAIM-GROUNDING] promoteClaimToVerified: claim ${entry.claim_id} was already ` +
      `verification_status=verified but grounding_class=${entry.grounding_class} / ` +
      `grounding_type=${entry.grounding_type} — partial-promotion detected and repaired.`,
    );
  }
  return {
    ...entry,
    verification_status: "verified",
    grounding_class: "verified",
    grounding_type: "VERIFIED_FACT",
  };
}

export function mapGroundingClassToType(gc: GroundingClass): FourLayerGroundingType {
  switch (gc) {
    case "verified":    return "VERIFIED_FACT";
    // `user_stated` maps to CLAIMED_FACT, not INFERRED. A user-stated claim is
    // NOT equivalent to a system-derived inference — it is a self-reported
    // assertion that requires independent verification before it can be treated
    // as grounded evidence. Mapping it to INFERRED previously caused the
    // grounding gate to treat user income/context claims as if they were derived
    // from reasoning, bypassing the critical-claim verification requirement.
    case "user_stated": return "CLAIMED_FACT";
    case "inferred":    return "INFERRED";
    case "assumed":     return "ASSUMPTION";
    case "unknown":     return "SPECULATIVE";
  }
}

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

  function makeClaim(
    gc: GroundingClass,
    source: string,
    depChain: string[],
    rest: Omit<ClaimRegistryEntry, "grounding_type" | "grounding_source" | "dependency_chain">,
  ): ClaimRegistryEntry {
    return {
      ...rest,
      grounding_type: mapGroundingClassToType(gc),
      grounding_source: source,
      dependency_chain: depChain,
    };
  }

  if (problemModel) {
    for (const fact of problemModel.knownFacts) {
      claims.push(makeClaim("user_stated", "user_input", [], {
        claim_id: nextId(),
        claim_text: fact,
        claim_type: "factual",
        grounding_class: "user_stated",
        source_refs: ["user_input", "problem_model.knownFacts"],
        depends_on_claim_ids: [],
        decision_relevance: "supporting",
        verification_status: "not_applicable",
        if_wrong_impact: "moderate",
      }));
    }

    for (const assumption of problemModel.assumptions) {
      const groundingClass = classifyAssumption(assumption);
      const relevance = assumption.fragility === "fragile" ? "critical" as const : "important" as const;
      const source = assumption.supportedBy ? `problem_model.assumptions:${assumption.supportedBy}` : "problem_model.assumptions";

      claims.push(makeClaim(groundingClass, source, assumption.supportedBy ? [assumption.supportedBy] : [], {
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
      }));
    }

    for (const link of problemModel.causalLinks) {
      const causalClaimId = nextId();
      const groundingClass: GroundingClass = link.strength === "strong" ? "inferred" : "assumed";
      claims.push(makeClaim(groundingClass, "problem_model.causalLinks", [link.from, link.to], {
        claim_id: causalClaimId,
        claim_text: `${link.from} causes/leads to ${link.to}`,
        claim_type: "causal",
        grounding_class: groundingClass,
        source_refs: ["problem_model.causalLinks"],
        depends_on_claim_ids: [],
        decision_relevance: link.strength === "weak" ? "critical" : "important",
        verification_status: "unverified",
        if_wrong_impact: link.strength === "weak" ? "high" : "moderate",
      }));
    }

    for (const unknown of problemModel.unknowns) {
      claims.push(makeClaim("unknown", "problem_model.unknowns", [], {
        claim_id: nextId(),
        claim_text: unknown,
        claim_type: "factual",
        grounding_class: "unknown",
        source_refs: ["problem_model.unknowns"],
        depends_on_claim_ids: [],
        decision_relevance: "important",
        verification_status: "unverified",
        if_wrong_impact: "moderate",
      }));
    }
  }

  if (hypothesisResult && hypothesisResult.hypotheses.length > 0) {
    for (const hyp of hypothesisResult.hypotheses) {
      const isLeading = hyp.id === hypothesisResult.selectedLeading || (hypothesisResult.hypotheses.indexOf(hyp) === 0 && !hypothesisResult.selectedLeading);
      const relevance = isLeading ? "critical" as const : "important" as const;

      const hypClaimId = nextId();
      claims.push(makeClaim("inferred", `hypothesis:${hyp.id}`, hyp.keyAssumptions.slice(0, 3), {
        claim_id: hypClaimId,
        claim_text: hyp.summary,
        claim_type: "prescriptive",
        grounding_class: "inferred",
        source_refs: [`hypothesis:${hyp.id}`, isLeading ? "hypothesis_selection" : "competing_hypothesis"],
        depends_on_claim_ids: [],
        decision_relevance: relevance,
        verification_status: "unverified",
        if_wrong_impact: isLeading ? "high" : "moderate",
      }));

      for (const evidence of hyp.supportingEvidence) {
        claims.push(makeClaim("inferred", `hypothesis:${hyp.id}:evidence`, [hypClaimId], {
          claim_id: nextId(),
          claim_text: evidence,
          claim_type: "factual",
          grounding_class: "inferred",
          source_refs: [`hypothesis:${hyp.id}`, "supporting_evidence"],
          depends_on_claim_ids: [hypClaimId],
          decision_relevance: "supporting",
          verification_status: "unverified",
          if_wrong_impact: "moderate",
        }));
      }

      for (const assumption of hyp.keyAssumptions) {
        claims.push(makeClaim("assumed", `hypothesis:${hyp.id}:assumptions`, [hypClaimId], {
          claim_id: nextId(),
          claim_text: assumption,
          claim_type: "evaluative",
          grounding_class: "assumed",
          source_refs: [`hypothesis:${hyp.id}`, "key_assumptions"],
          depends_on_claim_ids: [hypClaimId],
          decision_relevance: isLeading ? "critical" : "important",
          verification_status: "unverified",
          if_wrong_impact: isLeading ? "high" : "moderate",
        }));
      }
    }
  }

  if (adversarialResult) {
    for (const finding of adversarialResult.challengeFindings) {
      if (finding.severity === "critical") {
        claims.push(makeClaim("inferred", `adversarial_challenge:${finding.category}`, [], {
          claim_id: nextId(),
          claim_text: finding.finding,
          claim_type: "evaluative",
          grounding_class: "inferred",
          source_refs: ["adversarial_challenge", `category:${finding.category}`],
          depends_on_claim_ids: [],
          decision_relevance: "critical",
          verification_status: finding.severity === "critical" ? "failed" : "unverified",
          if_wrong_impact: "high",
        }));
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
          existingClaim.grounding_type = "ASSUMPTION";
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
  const criticalVerified = criticalClaims.filter(c => {
    if (c.verification_status === "failed") return false;
    if (c.grounding_class === "verified") return true;
    if (c.grounding_class === "user_stated") {
      // Task #2230 (WS4): a user-asserted CRITICAL claim counts as "verified"
      // for grounding only when retrieval actually verified it. An unverified
      // user_stated claim (unchecked, errored, or budget-skipped) must NOT keep
      // the run certification-positive — this mirrors the strongGroundedCount
      // rule below so both grounding signals fail toward NOT grounded on the
      // same terms. Flag-gated for reversibility.
      return featureFlags.failedChecksConsequencesV1
        ? c.verification_status === "verified"
        : true;
    }
    return false;
  }).length;
  const criticalUnverified = criticalClaims.length - criticalVerified;

  const verificationFailures = decisionRelevant.filter(c => c.verification_status === "failed").length;

  const groundedCount = verified + userStated + inferred;
  const groundingCoverageRatio = total > 0 ? Math.round((groundedCount / total) * 100) / 100 : 0;
  // Task #2230 (WS4): "strong" grounding must reflect real verification, not the
  // mere fact that the user asserted something. An unverified user_stated claim
  // is NOT strong grounding — counting it inflates strongGroundingRatio, which
  // feeds answerability + finalization and can make a session look well-grounded
  // with zero retrieval. Under the flag, only count user_stated claims that were
  // actually verified (claim-verification promotes those to grounding_class
  // "verified", so in practice this collapses strong grounding to verified
  // claims). Flag-gated for reversibility.
  const userStatedVerified = decisionRelevant.filter(
    c => c.grounding_class === "user_stated" && c.verification_status === "verified",
  ).length;
  const strongGroundedCount = featureFlags.failedChecksConsequencesV1
    ? verified + userStatedVerified
    : verified + userStated;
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

/**
 * Task #2334: route families whose canonical scope is internal/reflective
 * reasoning and structurally never depends on external real-world fact
 * verification. When the session already has one of these families locked,
 * that fact is folded in as a corroborating reason rather than re-derived
 * from scratch via regex every time this classifier runs.
 */
const EXTERNAL_EVIDENCE_EXEMPT_FAMILIES = new Set<string>([
  "personal_advisory_reflection",
  "psychology",
]);

export function detectExternalEvidenceRequirement(
  userInput: string,
  problemModel: ProblemModel | null,
  lockedRouteFamily?: string | null,
): ExternalEvidenceRequirement {
  const realWorldSignals = REAL_WORLD_FACT_PATTERNS.filter(p => p.test(userInput)).length;
  const internalSignals = INTERNAL_HYPOTHETICAL_PATTERNS.filter(p => p.test(userInput)).length;

  const missingDomains: string[] = [];
  const reasons: string[] = [];

  const isExemptFamily = !!(lockedRouteFamily && EXTERNAL_EVIDENCE_EXEMPT_FAMILIES.has(lockedRouteFamily));
  if (isExemptFamily) {
    reasons.push(`locked route family "${lockedRouteFamily}" is internal/reflective — external evidence requirement suppressed`);
  }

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
    promptClass = "internal";
  }

  const required = !isExemptFamily && (
    promptClass === "empirical" ||
    (promptClass === "mixed" && realWorldSignals >= 2) ||
    (missingDomains.length >= 2 && promptClass !== "internal" && promptClass !== "subjective" && promptClass !== "hypothetical") ||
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

  const criticalSpeculative = criticalClaims.filter(c => c.grounding_type === "SPECULATIVE");
  if (criticalSpeculative.length > 0) {
    blockers.push(
      `${criticalSpeculative.length} critical claim(s) are SPECULATIVE — certification forbidden: ${criticalSpeculative.map(c => c.claim_id).join(", ")}`
    );
  }

  const criticalAssumptions = criticalClaims.filter(c => c.grounding_type === "ASSUMPTION" && c.verification_status !== "verified");
  if (criticalAssumptions.length >= 1) {
    blockers.push(
      `${criticalAssumptions.length} critical claim(s) depend on unverified ASSUMPTIONS — no critical assumptions allowed for certification`
    );
  }

  // CLAIMED_FACT gate: user-stated claims that were never independently
  // verified must not be sufficient to pass the grounding gate when they are
  // the only support for a critical claim. This is distinct from INFERRED
  // (system-derived reasoning) — a user saying "I earn $200k/year" is a
  // self-reported assertion, not evidence. When all critical claims are
  // user-stated and no verified claim exists, block certification.
  const criticalClaimed = criticalClaims.filter(c => c.grounding_type === "CLAIMED_FACT").length;
  if (criticalClaimed > 0 && coverage.critical_verified_claims === 0) {
    blockers.push(
      `${criticalClaimed} critical claim(s) are user-stated (CLAIMED_FACT) with no independent verification — ` +
      `certification requires at least one externally verified claim when critical evidence is self-reported`
    );
  }

  // Partial-verification CLAIMED_FACT guard (Task #2527): one genuinely
  // verified claim does not redeem a session where multiple high-impact
  // user-stated critical claims were budget-skipped or timed out. When
  // unverified high-impact CLAIMED_FACT critical claims outnumber verified
  // critical claims, block certification even if at least one verified claim
  // exists. This prevents a "1 verified + N budget-skipped user-stated"
  // session from slipping through the gate that only fires at zero verified.
  const criticalClaimedHighImpactUnverified = criticalClaims.filter(
    c =>
      c.grounding_type === "CLAIMED_FACT" &&
      c.verification_status !== "verified" &&
      (c.if_wrong_impact === "high" || c.if_wrong_impact === "catastrophic"),
  ).length;
  if (
    criticalClaimedHighImpactUnverified > 0 &&
    coverage.critical_verified_claims > 0 &&
    criticalClaimedHighImpactUnverified > coverage.critical_verified_claims
  ) {
    blockers.push(
      `${criticalClaimedHighImpactUnverified} high-impact critical claim(s) are unverified user-stated (CLAIMED_FACT) ` +
      `and outnumber verified critical claims (${coverage.critical_verified_claims}) — ` +
      `partial verification does not satisfy certification when high-impact user-stated claims were skipped or timed out`,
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

  // CLAIMED_FACT framing: critical user-stated claims that have not been
  // independently verified must produce conditional framing adjustments so
  // the synthesis model knows to frame conclusions as contingent on the
  // user's self-reported context, not as established fact.
  //
  // Task #2612: exclude claims whose verification_status is "verified" — a
  // claim that started as CLAIMED_FACT but was subsequently confirmed by
  // retrieval or ECPE (upgrading verification_status to "verified") must NOT
  // produce a stale CONDITIONAL framing entry. Filtering only on grounding_type
  // was the staleness source: grounding_type stays "CLAIMED_FACT" unless the
  // upgrading code also promotes grounding_type to "VERIFIED_FACT" (which
  // verifyClaimsAgainstSources does), but ECPE or future code may only flip
  // verification_status. Guarding both fields ensures correctness in either case.
  const criticalClaimedFacts = criticalClaims.filter(
    c => c.grounding_type === "CLAIMED_FACT" && c.verification_status !== "verified"
  );
  for (const claim of criticalClaimedFacts) {
    framingAdjustments.push({
      claim_id: claim.claim_id,
      adjustment_type: "conditional",
      reason: `Critical claim "${claim.claim_text.slice(0, 60)}" is CLAIMED_FACT (user self-reported, not independently verified) — conclusions that depend on this must be explicitly conditional`,
    });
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

  // Task #2261: authority-claim correction/unconfirmed guidance must be emitted
  // regardless of the overall grounding verdict. finalization-gate.ts can cap
  // certification purely because a single non-critical/supporting authority
  // claim was checked and came back failed/unverified, while the OVERALL
  // grounding verdict for the session still reads "grounded" (grounding
  // coverage looks at critical-claim assumption gaps, not individual checked
  // authority claims). If this guidance were gated behind
  // `gateResult.verdict !== "grounded"`, that scenario would cap the session
  // at advisory without ever telling the synthesizer why, and the delivered
  // output would repeat the uncorrected/unconfirmed claim as fact. So this
  // block runs unconditionally, before the grounded-verdict early return.
  const checkedContradicted = registry.claims.filter(
    c => c.authority_claim_checked && c.verification_status === "failed"
  );
  for (const claim of checkedContradicted.slice(0, 3)) {
    const claimText = (claim.contradicted_claim_text ?? claim.claim_text).slice(0, 120);
    if (claim.contradiction_rationale) {
      guidance.push(
        `AUTHORITY_CLAIM_CORRECTION: The claim "${claimText}" was checked against real-world sources and contradicted (${claim.contradiction_rationale}). Correct this in the output rather than repeating it as fact.`
      );
    } else {
      guidance.push(
        `AUTHORITY_CLAIM_CORRECTION: The claim "${claimText}" was checked against real-world sources and contradicted. Correct this in the output rather than repeating it as fact.`
      );
    }
  }
  if (checkedContradicted.length > 3) {
    const omitted = checkedContradicted.length - 3;
    guidance.push(
      `AUTHORITY_CLAIM_CORRECTION: ${omitted} additional checked claims were contradicted — treat all authority claims in this session as unconfirmed`
    );
  }

  const checkedUnverified = registry.claims.filter(
    c => c.authority_claim_checked && c.verification_status === "unverified"
  );
  for (const claim of checkedUnverified.slice(0, 3)) {
    guidance.push(
      `AUTHORITY_CLAIM_UNCONFIRMED: The claim "${claim.claim_text.slice(0, 120)}" could not be confirmed against real-world sources. State it as unconfirmed rather than presenting it as established fact.`
    );
  }
  if (checkedUnverified.length > 3) {
    const omitted = checkedUnverified.length - 3;
    guidance.push(
      `AUTHORITY_CLAIM_UNCONFIRMED: ${omitted} additional checked claims could not be confirmed — state all authority claims as unconfirmed`
    );
  }

  // Task #2589: CLAIMED_FACT framing must reach the synthesizer even when the
  // overall grounding verdict is "grounded". A session can be "grounded" overall
  // (possible when a mix of verified + user-stated claims satisfies the coverage
  // threshold) while still containing critical user-stated (CLAIMED_FACT) claims
  // that have not been independently corroborated. Without this block the early
  // return below silently discards those framing adjustments, and the synthesizer
  // receives no signal to frame conclusions as contingent on self-reported context
  // rather than established fact. This mirrors the authority-claim correction
  // pattern above: unconditional, before the grounded-verdict early return.
  const claimedFactFraming = gateResult.framing_adjustments.filter(fa => {
    const claim = registry.claims.find(c => c.claim_id === fa.claim_id);
    // Task #2612: also exclude claims whose verification_status is "verified" so a
    // CLAIMED_FACT claim that was confirmed after the framing_adjustments were
    // computed (e.g. by a post-grounding ECPE verification) does not produce a stale
    // CONDITIONAL entry. This is the secondary defence; the primary fix is in
    // evaluateEvidenceGroundingGate which now skips verified CLAIMED_FACT claims when
    // building framing_adjustments. Both layers must agree.
    return fa.adjustment_type === "conditional" && claim?.grounding_type === "CLAIMED_FACT" && claim?.verification_status !== "verified";
  });
  for (const adj of claimedFactFraming.slice(0, 3)) {
    guidance.push(`CONDITIONAL: ${adj.reason}`);
  }
  if (claimedFactFraming.length > 3) {
    const omitted = claimedFactFraming.length - 3;
    guidance.push(
      `CONDITIONAL: ${omitted} additional self-reported critical claim(s) were omitted from individual framing — treat all user-stated context as unverified`
    );
  }

  if (gateResult.verdict === "grounded") {
    return guidance;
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
    if (assumedCritical.length > 3) {
      const omitted = assumedCritical.length - 3;
      guidance.push(
        `CONDITIONAL: ${omitted} additional assumed/unknown critical claim(s) were omitted — treat all assumption-dependent conclusions as explicitly conditional`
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
  preBuiltRegistry?: ClaimRegistry,
  lockedRouteFamily?: string | null,
): {
  claimRegistry: ClaimRegistry;
  groundingCoverage: GroundingCoverage;
  externalEvidenceRequirement: ExternalEvidenceRequirement;
  groundingGateResult: EvidenceGroundingGateResult;
  outputFramingGuidance: string[];
  epistemicGroundingPassed: boolean;
} {
  const claimRegistry = preBuiltRegistry ?? buildClaimRegistry(
    userInput,
    problemModel,
    hypothesisResult,
    adversarialResult,
    uncertaintyMap,
  );

  const groundingCoverage = computeGroundingCoverage(claimRegistry);

  const externalEvidenceRequirement = detectExternalEvidenceRequirement(userInput, problemModel, lockedRouteFamily);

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

export function formatGroundingSummaryForOutput(
  claimRegistry: ClaimRegistry,
  groundingGateResult: EvidenceGroundingGateResult,
): string {
  const typeCounts: Record<FourLayerGroundingType, number> = { VERIFIED_FACT: 0, CLAIMED_FACT: 0, INFERRED: 0, ASSUMPTION: 0, SPECULATIVE: 0 };
  for (const claim of claimRegistry.claims) {
    typeCounts[claim.grounding_type]++;
  }

  const criticalClaims = claimRegistry.claims.filter(c => c.decision_relevance === "critical");
  const criticalByType: Record<FourLayerGroundingType, number> = { VERIFIED_FACT: 0, CLAIMED_FACT: 0, INFERRED: 0, ASSUMPTION: 0, SPECULATIVE: 0 };
  for (const c of criticalClaims) {
    criticalByType[c.grounding_type]++;
  }

  const lines: string[] = [
    "GROUNDING & REALITY ALIGNMENT (LAYER 1):",
    "",
    "Claim Classification:",
    `  VERIFIED_FACT: ${typeCounts.VERIFIED_FACT}`,
    `  CLAIMED_FACT: ${typeCounts.CLAIMED_FACT}`,
    `  INFERRED: ${typeCounts.INFERRED}`,
    `  ASSUMPTION: ${typeCounts.ASSUMPTION}`,
    `  SPECULATIVE: ${typeCounts.SPECULATIVE}`,
    "",
    `Critical Claims: ${criticalClaims.length} total`,
    `  Critical VERIFIED_FACT: ${criticalByType.VERIFIED_FACT}`,
    `  Critical CLAIMED_FACT: ${criticalByType.CLAIMED_FACT}`,
    `  Critical ASSUMPTION: ${criticalByType.ASSUMPTION}`,
    `  Critical SPECULATIVE: ${criticalByType.SPECULATIVE}`,
    "",
    `Grounding Integrity: ${groundingGateResult.verdict.toUpperCase()}`,
    `Gate Passed: ${groundingGateResult.passed ? "YES" : "NO"}`,
    `Certification Eligible: ${groundingGateResult.certification_eligible ? "YES" : "NO"}`,
  ];

  const criticalWithDeps = criticalClaims.filter(c => c.dependency_chain.length > 0);
  if (criticalWithDeps.length > 0) {
    lines.push("", "CRITICAL CLAIM DEPENDENCY CHAINS:");
    for (const c of criticalWithDeps.slice(0, 8)) {
      lines.push(`  [${c.grounding_type}] ${c.claim_text.slice(0, 120)}`);
      lines.push(`    Dependencies: ${c.dependency_chain.join(" → ")}`);
      if (c.depends_on_claim_ids.length > 0) {
        lines.push(`    Depends on: ${c.depends_on_claim_ids.join(", ")}`);
      }
    }
  }

  if (groundingGateResult.blockers.length > 0) {
    lines.push("", "GROUNDING BLOCKERS:");
    for (const b of groundingGateResult.blockers) {
      lines.push(`  ✗ ${b}`);
    }
  }

  if (groundingGateResult.warnings.length > 0) {
    lines.push("", "GROUNDING WARNINGS:");
    for (const w of groundingGateResult.warnings) {
      lines.push(`  ⚠ ${w}`);
    }
  }

  lines.push("");
  return lines.join("\n");
}

export interface SynthesisClaimClassification {
  claim_text: string;
  grounding_type: FourLayerGroundingType;
  dependency_chain: string[];
  source_phase: string;
}

export function classifySynthesisClaims(
  synthesisOutput: string,
  existingClaims: ClaimRegistryEntry[],
  knownFacts: string[],
): SynthesisClaimClassification[] {
  const sentences = synthesisOutput
    .split(/[.!?]\s+/)
    .map(s => s.trim())
    .filter(s => s.length > 20 && s.length < 500);

  const knownFactLower = knownFacts.map(f => f.toLowerCase());

  const classifications: SynthesisClaimClassification[] = [];

  for (const sentence of sentences.slice(0, 30)) {
    const sentLower = sentence.toLowerCase();

    const matchedExisting = existingClaims.find(ec =>
      sentLower.includes(ec.claim_text.toLowerCase().slice(0, 40)) ||
      ec.claim_text.toLowerCase().includes(sentLower.slice(0, 40))
    );

    if (matchedExisting) {
      classifications.push({
        claim_text: sentence,
        grounding_type: matchedExisting.grounding_type,
        dependency_chain: [...matchedExisting.dependency_chain, "synthesis_propagated"],
        source_phase: "synthesis",
      });
      continue;
    }

    const isFactBacked = knownFactLower.some(f =>
      sentLower.includes(f.slice(0, 30)) || f.includes(sentLower.slice(0, 30))
    );

    if (isFactBacked) {
      classifications.push({
        claim_text: sentence,
        grounding_type: "VERIFIED_FACT",
        dependency_chain: ["known_fact_match", "synthesis_derived"],
        source_phase: "synthesis",
      });
      continue;
    }

    const hasInferenceMarkers = /\b(therefore|thus|consequently|indicates|suggests|implies|based\s+on|given\s+that|it\s+follows)\b/i.test(sentence);
    const hasSpeculativeMarkers = /\b(might|could|possibly|potentially|speculate|uncertain|unclear|may\s+be)\b/i.test(sentence);
    const hasAssumptionMarkers = /\b(assum|presuppos|taken\s+for\s+granted|if\s+we\s+accept|given\s+the\s+premise)\b/i.test(sentence);

    let groundingType: FourLayerGroundingType;
    const deps: string[] = ["synthesis_generated"];

    if (hasSpeculativeMarkers) {
      groundingType = "SPECULATIVE";
      deps.push("speculative_language_detected");
    } else if (hasAssumptionMarkers) {
      groundingType = "ASSUMPTION";
      deps.push("assumption_language_detected");
    } else if (hasInferenceMarkers) {
      groundingType = "INFERRED";
      deps.push("inference_language_detected");
    } else {
      groundingType = "ASSUMPTION";
      deps.push("no_grounding_evidence_in_synthesis");
    }

    classifications.push({
      claim_text: sentence,
      grounding_type: groundingType,
      dependency_chain: deps,
      source_phase: "synthesis",
    });
  }

  return classifications;
}
