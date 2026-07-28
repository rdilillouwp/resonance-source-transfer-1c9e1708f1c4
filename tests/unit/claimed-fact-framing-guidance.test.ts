/**
 * Task #2588 — Confirm computeOutputFramingGuidance emits CONDITIONAL framing
 * for critical CLAIMED_FACT claims.
 *
 * Task #2528 added CLAIMED_FACT framing adjustments to evaluateEvidenceGroundingGate
 * and computeOutputFramingGuidance. This suite confirms the contract end-to-end:
 * when a ClaimRegistry contains a critical CLAIMED_FACT claim, the guidance array
 * returned by computeOutputFramingGuidance must contain at least one CONDITIONAL
 * entry whose reason string mentions both "CLAIMED_FACT" and "self-reported".
 *
 * Critical regression case: the CONDITIONAL block must fire even when the
 * overall grounding verdict is "grounded" (e.g. a mix of verified + user-stated
 * claims satisfies the coverage threshold). Before the fix, an early-return on
 * verdict === "grounded" silently dropped all CLAIMED_FACT guidance.
 */

import { describe, it, expect } from "vitest";
import {
  computeOutputFramingGuidance,
  evaluateEvidenceGroundingGate,
  computeGroundingCoverage,
  type ClaimRegistry,
  type ClaimRegistryEntry,
  type GroundingCoverage,
  type ExternalEvidenceRequirement,
} from "../../server/lib/runtime/evidence-grounding";

// ─── helpers ────────────────────────────────────────────────────────────────

function makeClaimedFactClaim(overrides: Partial<ClaimRegistryEntry> = {}): ClaimRegistryEntry {
  return {
    claim_id: "c1",
    claim_text: "I earn $200k per year",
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

function makeVerifiedClaim(overrides: Partial<ClaimRegistryEntry> = {}): ClaimRegistryEntry {
  return {
    claim_id: "cv1",
    claim_text: "Market rate confirmed by retrieval",
    claim_type: "factual",
    grounding_class: "verified",
    grounding_type: "VERIFIED_FACT",
    grounding_source: "retrieval",
    dependency_chain: [],
    source_refs: [],
    depends_on_claim_ids: [],
    decision_relevance: "critical",
    verification_status: "verified",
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

const noExternalEvidence: ExternalEvidenceRequirement = {
  required: false,
  reasons: [],
  missing_evidence_domains: [],
  prompt_class: "internal",
};

// ─── tests ───────────────────────────────────────────────────────────────────

describe("computeOutputFramingGuidance — CLAIMED_FACT conditional framing", () => {
  it("emits a CONDITIONAL_CLAIMED_FACT entry when registry has a critical CLAIMED_FACT claim", () => {
    const registry = makeRegistry([makeClaimedFactClaim()]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    const conditionals = guidance.filter(g => g.startsWith("CONDITIONAL_CLAIMED_FACT:"));
    expect(conditionals.length).toBeGreaterThanOrEqual(1);
  });

  it("CONDITIONAL_CLAIMED_FACT entry reason mentions CLAIMED_FACT", () => {
    const registry = makeRegistry([makeClaimedFactClaim()]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    const claimedFactConditional = guidance.find(
      g => g.startsWith("CONDITIONAL_CLAIMED_FACT:") && g.includes("CLAIMED_FACT")
    );
    expect(claimedFactConditional).toBeDefined();
  });

  it("CONDITIONAL_CLAIMED_FACT entry reason mentions self-reported", () => {
    const registry = makeRegistry([makeClaimedFactClaim()]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    const selfReportedConditional = guidance.find(
      g => g.startsWith("CONDITIONAL_CLAIMED_FACT:") && g.includes("self-reported")
    );
    expect(selfReportedConditional).toBeDefined();
  });

  it("CONDITIONAL_CLAIMED_FACT entry includes the claim text as a substring", () => {
    const claimText = "I earn $200k per year";
    const registry = makeRegistry([makeClaimedFactClaim({ claim_text: claimText })]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    const matchingEntry = guidance.find(
      g => g.startsWith("CONDITIONAL_CLAIMED_FACT:") && g.includes(claimText.slice(0, 40))
    );
    expect(matchingEntry).toBeDefined();
  });

  it("emits CONDITIONAL_CLAIMED_FACT even when grounding verdict is 'grounded' (mixed verified + user-stated)", () => {
    // With one verified critical claim, the CLAIMED_FACT blocker does not fire,
    // coverage is high, and the gate may return verdict "grounded". The
    // CONDITIONAL_CLAIMED_FACT framing for the user-stated claim must still be emitted.
    const registry = makeRegistry([
      makeVerifiedClaim({ claim_id: "cv1" }),
      makeClaimedFactClaim({ claim_id: "c1" }),
    ]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    // Confirm the gate is grounded (prerequisite for this regression test)
    expect(gateResult.verdict).toBe("grounded");

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    const claimedFactConditional = guidance.find(
      g => g.startsWith("CONDITIONAL_CLAIMED_FACT:") && g.includes("CLAIMED_FACT") && g.includes("self-reported")
    );
    expect(claimedFactConditional).toBeDefined();
  });

  it("does not emit CONDITIONAL_CLAIMED_FACT for non-critical user-stated claims", () => {
    const supportingClaim = makeClaimedFactClaim({
      claim_id: "c_supporting",
      decision_relevance: "supporting",
      claim_text: "I have been working for 5 years",
    });
    const registry = makeRegistry([supportingClaim]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    // No CONDITIONAL_CLAIMED_FACT entries should be emitted for non-critical claims
    const claimedFactConditional = guidance.find(
      g => g.startsWith("CONDITIONAL_CLAIMED_FACT:") && g.includes("CLAIMED_FACT")
    );
    expect(claimedFactConditional).toBeUndefined();
  });

  it("emits one CONDITIONAL per critical CLAIMED_FACT claim (multiple claims)", () => {
    const registry = makeRegistry([
      makeClaimedFactClaim({ claim_id: "c1", claim_text: "I earn $200k per year" }),
      makeClaimedFactClaim({ claim_id: "c2", claim_text: "My monthly expenses are $5k" }),
    ]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    const claimedFactConditionals = guidance.filter(
      g => g.startsWith("CONDITIONAL_CLAIMED_FACT:") && g.includes("CLAIMED_FACT")
    );
    expect(claimedFactConditionals.length).toBe(2);
  });

  it("appends a rollup entry when more than 3 critical CLAIMED_FACT claims are present", () => {
    const registry = makeRegistry([
      makeClaimedFactClaim({ claim_id: "c1", claim_text: "I earn $200k per year" }),
      makeClaimedFactClaim({ claim_id: "c2", claim_text: "My monthly expenses are $5k" }),
      makeClaimedFactClaim({ claim_id: "c3", claim_text: "I have no debt" }),
      makeClaimedFactClaim({ claim_id: "c4", claim_text: "My employer offers full matching" }),
    ]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    // Exactly 3 individual CONDITIONAL entries (the first 3 claims)
    const individualConditionals = guidance.filter(
      g => g.startsWith("CONDITIONAL:") && g.includes("CLAIMED_FACT")
    );
    expect(individualConditionals.length).toBe(3);

    // Plus one rollup entry for the 4th omitted claim
    const rollupEntry = guidance.find(
      g => g.startsWith("CONDITIONAL:") && g.includes("additional self-reported critical claim") && g.includes("treat all user-stated context as unverified")
    );
    expect(rollupEntry).toBeDefined();
    expect(rollupEntry).toContain("1 additional");
  });

  it("rollup count reflects all claims beyond the cap of 3", () => {
    const registry = makeRegistry([
      makeClaimedFactClaim({ claim_id: "c1", claim_text: "Claim one" }),
      makeClaimedFactClaim({ claim_id: "c2", claim_text: "Claim two" }),
      makeClaimedFactClaim({ claim_id: "c3", claim_text: "Claim three" }),
      makeClaimedFactClaim({ claim_id: "c4", claim_text: "Claim four" }),
      makeClaimedFactClaim({ claim_id: "c5", claim_text: "Claim five" }),
    ]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    const rollupEntry = guidance.find(
      g => g.startsWith("CONDITIONAL:") && g.includes("additional self-reported critical claim")
    );
    expect(rollupEntry).toBeDefined();
    expect(rollupEntry).toContain("2 additional");
  });

  it("does not emit a rollup entry when exactly 3 critical CLAIMED_FACT claims are present", () => {
    const registry = makeRegistry([
      makeClaimedFactClaim({ claim_id: "c1", claim_text: "Claim one" }),
      makeClaimedFactClaim({ claim_id: "c2", claim_text: "Claim two" }),
      makeClaimedFactClaim({ claim_id: "c3", claim_text: "Claim three" }),
    ]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    const rollupEntry = guidance.find(
      g => g.startsWith("CONDITIONAL:") && g.includes("additional self-reported critical claim")
    );
    expect(rollupEntry).toBeUndefined();
  });

  it("does not emit CLAIMED_FACT CONDITIONAL for INFERRED claims (system-derived reasoning)", () => {
    const inferredClaim: ClaimRegistryEntry = {
      claim_id: "ci1",
      claim_text: "Based on market dynamics, demand will grow",
      claim_type: "evaluative",
      grounding_class: "inferred",
      grounding_type: "INFERRED",
      grounding_source: "hypothesis",
      dependency_chain: [],
      source_refs: [],
      depends_on_claim_ids: [],
      decision_relevance: "critical",
      verification_status: "unverified",
      if_wrong_impact: "moderate",
    };
    const registry = makeRegistry([inferredClaim]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    const claimedFactConditional = guidance.find(
      g => g.startsWith("CONDITIONAL_CLAIMED_FACT:") && g.includes("CLAIMED_FACT")
    );
    expect(claimedFactConditional).toBeUndefined();
  });
});

// ─── helpers for assumed/unknown critical claim tests ─────────────────────────

function makeAssumedCriticalClaim(overrides: Partial<ClaimRegistryEntry> = {}): ClaimRegistryEntry {
  return {
    claim_id: "a1",
    claim_text: "The market will remain stable",
    claim_type: "evaluative",
    grounding_class: "assumed",
    grounding_type: "ASSUMPTION",
    grounding_source: "problem_model.assumptions",
    dependency_chain: [],
    source_refs: [],
    depends_on_claim_ids: [],
    decision_relevance: "critical",
    verification_status: "unverified",
    if_wrong_impact: "high",
    ...overrides,
  };
}

describe("computeOutputFramingGuidance — assumed/unknown critical claim rollup", () => {
  it("appends a rollup entry when more than 3 assumed critical claims are present", () => {
    const registry = makeRegistry([
      makeAssumedCriticalClaim({ claim_id: "a1", claim_text: "Market will remain stable" }),
      makeAssumedCriticalClaim({ claim_id: "a2", claim_text: "Competitor will not respond" }),
      makeAssumedCriticalClaim({ claim_id: "a3", claim_text: "Demand holds at current levels" }),
      makeAssumedCriticalClaim({ claim_id: "a4", claim_text: "Regulatory environment unchanged" }),
    ]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    // Exactly 3 individual CONDITIONAL entries for assumed claims
    const individualConditionals = guidance.filter(
      g => g.startsWith("CONDITIONAL:") && g.includes("Make conclusion conditional on assumption:")
    );
    expect(individualConditionals.length).toBe(3);

    // Plus one rollup entry for the omitted claim
    const rollupEntry = guidance.find(
      g => g.startsWith("CONDITIONAL:") && g.includes("additional assumed/unknown critical claim") && g.includes("treat all assumption-dependent conclusions as explicitly conditional")
    );
    expect(rollupEntry).toBeDefined();
    expect(rollupEntry).toContain("1 additional");
  });

  it("rollup count reflects all claims beyond the cap of 3", () => {
    const registry = makeRegistry([
      makeAssumedCriticalClaim({ claim_id: "a1", claim_text: "Assumption one" }),
      makeAssumedCriticalClaim({ claim_id: "a2", claim_text: "Assumption two" }),
      makeAssumedCriticalClaim({ claim_id: "a3", claim_text: "Assumption three" }),
      makeAssumedCriticalClaim({ claim_id: "a4", claim_text: "Assumption four" }),
      makeAssumedCriticalClaim({ claim_id: "a5", claim_text: "Assumption five" }),
    ]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    const rollupEntry = guidance.find(
      g => g.startsWith("CONDITIONAL:") && g.includes("additional assumed/unknown critical claim")
    );
    expect(rollupEntry).toBeDefined();
    expect(rollupEntry).toContain("2 additional");
  });

  it("does not emit a rollup entry when exactly 3 assumed critical claims are present", () => {
    const registry = makeRegistry([
      makeAssumedCriticalClaim({ claim_id: "a1", claim_text: "Assumption one" }),
      makeAssumedCriticalClaim({ claim_id: "a2", claim_text: "Assumption two" }),
      makeAssumedCriticalClaim({ claim_id: "a3", claim_text: "Assumption three" }),
    ]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    const rollupEntry = guidance.find(
      g => g.startsWith("CONDITIONAL:") && g.includes("additional assumed/unknown critical claim")
    );
    expect(rollupEntry).toBeUndefined();
  });

  it("unknown grounding_class claims also trigger the rollup when count exceeds 3", () => {
    const registry = makeRegistry([
      makeAssumedCriticalClaim({ claim_id: "a1", grounding_class: "unknown", grounding_type: "SPECULATIVE", claim_text: "Unknown factor one" }),
      makeAssumedCriticalClaim({ claim_id: "a2", grounding_class: "unknown", grounding_type: "SPECULATIVE", claim_text: "Unknown factor two" }),
      makeAssumedCriticalClaim({ claim_id: "a3", grounding_class: "unknown", grounding_type: "SPECULATIVE", claim_text: "Unknown factor three" }),
      makeAssumedCriticalClaim({ claim_id: "a4", grounding_class: "unknown", grounding_type: "SPECULATIVE", claim_text: "Unknown factor four" }),
    ]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    const rollupEntry = guidance.find(
      g => g.startsWith("CONDITIONAL:") && g.includes("additional assumed/unknown critical claim")
    );
    expect(rollupEntry).toBeDefined();
    expect(rollupEntry).toContain("1 additional");
  });

  it("does not emit assumed rollup for non-critical assumed claims", () => {
    const registry = makeRegistry([
      makeAssumedCriticalClaim({ claim_id: "a1", decision_relevance: "important", claim_text: "Assumption one" }),
      makeAssumedCriticalClaim({ claim_id: "a2", decision_relevance: "important", claim_text: "Assumption two" }),
      makeAssumedCriticalClaim({ claim_id: "a3", decision_relevance: "important", claim_text: "Assumption three" }),
      makeAssumedCriticalClaim({ claim_id: "a4", decision_relevance: "important", claim_text: "Assumption four" }),
    ]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    const rollupEntry = guidance.find(
      g => g.startsWith("CONDITIONAL:") && g.includes("additional assumed/unknown critical claim")
    );
    expect(rollupEntry).toBeUndefined();
  });
});
