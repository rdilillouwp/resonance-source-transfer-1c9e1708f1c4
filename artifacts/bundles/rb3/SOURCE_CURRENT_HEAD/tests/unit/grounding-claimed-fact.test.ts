/**
 * Task #2507 — Regression tests for the CLAIMED_FACT grounding type.
 *
 * Before this fix, `mapGroundingClassToType("user_stated")` returned `"INFERRED"`,
 * and `evaluateEvidenceGroundingGate` counted `criticalInferred` by
 * `grounding_class === "inferred"` — NOT by grounding_type. So a session where
 * every critical claim had grounding_class === "user_stated" (type "INFERRED"):
 *   - criticalAssumedOrUnknown = 0  (user_stated is not assumed/unknown)
 *   - criticalInferred         = 0  (class is user_stated, not inferred)
 *   - no SPECULATIVE / ASSUMPTION blockers fired
 * → gate passed, epistemicGroundingPassed = true
 *
 * After this fix:
 *   - "user_stated" maps to "CLAIMED_FACT" (distinct from "INFERRED")
 *   - The gate adds a blocker when criticalClaimed > 0 && critical_verified_claims === 0
 *   - epistemicGroundingPassed = false for sessions where all critical evidence is self-reported
 */

import { describe, it, expect } from "vitest";
import {
  mapGroundingClassToType,
  evaluateEvidenceGroundingGate,
  computeOutputFramingGuidance,
  type ClaimRegistry,
  type ClaimRegistryEntry,
  type GroundingCoverage,
  type ExternalEvidenceRequirement,
  type EvidenceGroundingGateResult,
} from "../../server/lib/runtime/evidence-grounding";

// ─── helpers ────────────────────────────────────────────────────────────────

function makeClaim(overrides: Partial<ClaimRegistryEntry> = {}): ClaimRegistryEntry {
  return {
    claim_id: "c1",
    claim_text: "I earn $200k/year",
    claim_type: "factual",
    grounding_class: "user_stated",
    grounding_type: "CLAIMED_FACT",
    grounding_source: "user_input",
    dependency_chain: [],
    source_refs: [],
    depends_on_claim_ids: [],
    decision_relevance: "critical",
    verification_status: "unverified",
    if_wrong_impact: "high",
    ...overrides,
  };
}

function makeRegistry(claims: ClaimRegistryEntry[]): ClaimRegistry {
  return {
    claims,
    generatedAt: Date.now(),
    sourceSessionInput: true,
    sourceProblemModel: false,
    sourceHypotheses: false,
    sourceAdversarial: false,
  };
}

function makeCoverage(overrides: Partial<GroundingCoverage> = {}): GroundingCoverage {
  return {
    total_decision_relevant_claims: 1,
    verified_claims: 0,
    user_stated_claims: 1,
    inferred_claims: 0,
    assumed_claims: 0,
    unknown_claims: 0,
    critical_verified_claims: 0,
    critical_unverified_claims: 1,
    verification_failures: 0,
    grounding_coverage_ratio: 1.0,  // user_stated counts toward coverage ratio
    strong_grounding_ratio: 0,
    ...overrides,
  };
}

const noExternalEvidence: ExternalEvidenceRequirement = {
  required: false,
  reasons: [],
  missing_evidence_domains: [],
  prompt_class: "internal",
};

// ─── mapGroundingClassToType ─────────────────────────────────────────────────

describe("mapGroundingClassToType — CLAIMED_FACT mapping", () => {
  it("maps user_stated to CLAIMED_FACT (not INFERRED)", () => {
    expect(mapGroundingClassToType("user_stated")).toBe("CLAIMED_FACT");
  });

  it("maps verified to VERIFIED_FACT", () => {
    expect(mapGroundingClassToType("verified")).toBe("VERIFIED_FACT");
  });

  it("maps inferred to INFERRED", () => {
    expect(mapGroundingClassToType("inferred")).toBe("INFERRED");
  });

  it("maps assumed to ASSUMPTION", () => {
    expect(mapGroundingClassToType("assumed")).toBe("ASSUMPTION");
  });

  it("maps unknown to SPECULATIVE", () => {
    expect(mapGroundingClassToType("unknown")).toBe("SPECULATIVE");
  });
});

// ─── evaluateEvidenceGroundingGate — CLAIMED_FACT blocker ───────────────────

describe("evaluateEvidenceGroundingGate — CLAIMED_FACT critical claims", () => {
  it("blocks (passed=false) when all critical claims are CLAIMED_FACT and no verified claim exists", () => {
    const registry = makeRegistry([makeClaim()]);
    const coverage = makeCoverage();
    const result = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    expect(result.passed).toBe(false);
    expect(result.certification_eligible).toBe(false);
    expect(result.degraded_required).toBe(true);
    // The blocker text must mention CLAIMED_FACT
    const claimedBlocker = result.blockers.find(b => b.includes("CLAIMED_FACT"));
    expect(claimedBlocker).toBeDefined();
    expect(claimedBlocker).toContain("user-stated");
  });

  it("does not add the CLAIMED_FACT blocker when at least one critical claim is externally verified", () => {
    const verifiedClaim = makeClaim({
      claim_id: "c_verified",
      claim_text: "Market rate confirmed by data",
      grounding_class: "verified",
      grounding_type: "VERIFIED_FACT",
      verification_status: "verified",
    });
    const userStatedClaim = makeClaim({ claim_id: "c_user" });

    const registry = makeRegistry([verifiedClaim, userStatedClaim]);
    const coverage = makeCoverage({
      total_decision_relevant_claims: 2,
      verified_claims: 1,
      user_stated_claims: 1,
      critical_verified_claims: 1,
      critical_unverified_claims: 1,
      grounding_coverage_ratio: 1.0,
    });
    const result = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    // The CLAIMED_FACT blocker should NOT fire (there is a verified claim)
    const claimedBlocker = result.blockers.find(b => b.includes("CLAIMED_FACT"));
    expect(claimedBlocker).toBeUndefined();
  });

  it("does not add the CLAIMED_FACT blocker for non-critical user-stated claims (only critical matters)", () => {
    const supportingClaim = makeClaim({
      decision_relevance: "supporting",
      grounding_type: "CLAIMED_FACT",
    });
    const registry = makeRegistry([supportingClaim]);
    const coverage = makeCoverage({
      total_decision_relevant_claims: 1,
      user_stated_claims: 1,
      critical_verified_claims: 0,
      critical_unverified_claims: 0,  // no critical claims at all
    });
    const result = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const claimedBlocker = result.blockers.find(b => b.includes("CLAIMED_FACT"));
    expect(claimedBlocker).toBeUndefined();
  });

  it("INFERRED claims (system-derived) do not trigger the CLAIMED_FACT blocker", () => {
    // An inferred claim has grounding_class "inferred" → grounding_type "INFERRED" (not CLAIMED_FACT)
    const inferredClaim = makeClaim({
      grounding_class: "inferred",
      grounding_type: "INFERRED",
      claim_text: "Based on market dynamics, demand will grow",
    });
    const registry = makeRegistry([inferredClaim]);
    const coverage = makeCoverage({
      inferred_claims: 1,
      user_stated_claims: 0,
      critical_verified_claims: 0,
    });
    const result = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const claimedBlocker = result.blockers.find(b => b.includes("CLAIMED_FACT"));
    expect(claimedBlocker).toBeUndefined();
  });

  it("session with zero decision-relevant claims still passes (no claims = nothing to verify)", () => {
    const registry = makeRegistry([]);
    const coverage = makeCoverage({
      total_decision_relevant_claims: 0,
      user_stated_claims: 0,
      critical_verified_claims: 0,
      critical_unverified_claims: 0,
      grounding_coverage_ratio: 0,
    });
    const result = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    expect(result.passed).toBe(true);
    expect(result.verdict).toBe("grounded");
  });

  it("epistemicGroundingPassed is false when all critical claims are user-stated", () => {
    // End-to-end confirmation: the gate's `passed` field drives epistemicGroundingPassed
    const registry = makeRegistry([
      makeClaim({ claim_id: "c1", claim_text: "I earn $200k" }),
      makeClaim({ claim_id: "c2", claim_text: "My expenses are $80k/yr", decision_relevance: "important" }),
    ]);
    const coverage = makeCoverage({
      total_decision_relevant_claims: 2,
      user_stated_claims: 2,
      critical_verified_claims: 0,
      critical_unverified_claims: 1,
    });
    const result = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    // The gate must NOT pass — certification on self-reported claims only is forbidden
    expect(result.passed).toBe(false);
  });
});

// ─── computeOutputFramingGuidance — CLAIMED_FACT framing survives grounded verdict ─

describe("computeOutputFramingGuidance — CLAIMED_FACT framing survives grounded verdict", () => {
  /**
   * Task #2589: A "grounded" session can still have critical CLAIMED_FACT claims
   * that need conditional framing (e.g. most evidence is externally verified but
   * one critical self-reported claim slipped through). The function must emit
   * CONDITIONAL_CLAIMED_FACT guidance before the early return so the synthesizer
   * receives it.
   */

  function makeGroundedGateResult(
    claimedFactAdjustments: Array<{ claim_id: string; reason: string }>,
  ): EvidenceGroundingGateResult {
    return {
      verdict: "grounded",
      passed: true,
      certification_eligible: true,
      degraded_required: false,
      blockers: [],
      warnings: [],
      grounding_coverage: {
        total_decision_relevant_claims: 2,
        verified_claims: 1,
        user_stated_claims: 1,
        inferred_claims: 0,
        assumed_claims: 0,
        unknown_claims: 0,
        critical_verified_claims: 1,
        critical_unverified_claims: 1,
        verification_failures: 0,
        grounding_coverage_ratio: 1.0,
        strong_grounding_ratio: 0.5,
      },
      external_evidence: {
        required: false,
        reasons: [],
        missing_evidence_domains: [],
        prompt_class: "internal",
      },
      framing_adjustments: claimedFactAdjustments.map(a => ({
        claim_id: a.claim_id,
        adjustment_type: "conditional" as const,
        reason: a.reason,
      })),
      evaluatedAt: Date.now(),
    };
  }

  it("emits CONDITIONAL guidance for CLAIMED_FACT even when verdict is 'grounded'", () => {
    const claimId = "c_income";
    const claimText = "I earn $200k/year";
    const registry = makeRegistry([
      makeClaim({
        claim_id: claimId,
        claim_text: claimText,
        grounding_class: "user_stated",
        grounding_type: "CLAIMED_FACT",
        decision_relevance: "critical",
      }),
    ]);
    const gateResult = makeGroundedGateResult([
      {
        claim_id: claimId,
        reason: `Critical claim "${claimText.slice(0, 60)}" is CLAIMED_FACT (user self-reported, not independently verified) — conclusions that depend on this must be explicitly conditional`,
      },
    ]);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    // Must emit at least one CONDITIONAL entry for the CLAIMED_FACT claim
    const claimedFactEntries = guidance.filter(g => g.startsWith("CONDITIONAL:") && g.includes("CLAIMED_FACT"));
    expect(claimedFactEntries.length).toBeGreaterThan(0);
    expect(claimedFactEntries[0]).toContain("CLAIMED_FACT");
    expect(claimedFactEntries[0]).toContain(claimText.slice(0, 30));
  });

  it("does not emit CONDITIONAL with CLAIMED_FACT content for non-CLAIMED_FACT conditional adjustments", () => {
    // An adjustment whose claim is ASSUMPTION (not CLAIMED_FACT) should not appear
    // before the early return — it must remain filtered out for grounded sessions.
    const claimId = "c_assumption";
    const registry = makeRegistry([
      makeClaim({
        claim_id: claimId,
        claim_text: "Market will remain stable",
        grounding_class: "assumed",
        grounding_type: "ASSUMPTION",
        decision_relevance: "critical",
      }),
    ]);
    const gateResult = makeGroundedGateResult([
      {
        claim_id: claimId,
        reason: `Critical claim "Market will remain stable" is assumed — answer should be conditional on this`,
      },
    ]);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    const claimedFactEntries = guidance.filter(g => g.startsWith("CONDITIONAL:") && g.includes("CLAIMED_FACT"));
    expect(claimedFactEntries.length).toBe(0);
  });

  it("emits no CONDITIONAL with CLAIMED_FACT content when framing_adjustments is empty", () => {
    const registry = makeRegistry([
      makeClaim({
        claim_id: "c1",
        grounding_class: "verified",
        grounding_type: "VERIFIED_FACT",
        verification_status: "verified",
      }),
    ]);
    const gateResult = makeGroundedGateResult([]);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    const claimedFactEntries = guidance.filter(g => g.startsWith("CONDITIONAL:") && g.includes("CLAIMED_FACT"));
    expect(claimedFactEntries.length).toBe(0);
  });
});
