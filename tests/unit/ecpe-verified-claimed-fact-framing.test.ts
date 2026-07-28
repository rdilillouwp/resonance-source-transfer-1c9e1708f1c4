/**
 * Task #2612 — Prevent CLAIMED_FACT framing from going stale after ECPE verifies a claim.
 *
 * A claim that starts as CLAIMED_FACT (user-stated, not independently confirmed) can have
 * its verification_status upgraded to "verified" after the initial evidence-grounding call
 * runs — for example by ECPE or by any future post-grounding verification path.  Before
 * this fix, evaluateEvidenceGroundingGate and computeOutputFramingGuidance both filtered
 * solely on grounding_type === "CLAIMED_FACT", ignoring verification_status.  That meant
 * a claim that was subsequently confirmed still produced a CONDITIONAL framing entry,
 * telling the synthesizer to treat confirmed evidence as unconfirmed.
 *
 * The inverse direction (a CLAIMED_FACT claim that was NOT verified) must still produce
 * a CONDITIONAL entry — the fix must not suppress legitimate framing.
 */

import { describe, it, expect } from "vitest";
import {
  computeOutputFramingGuidance,
  evaluateEvidenceGroundingGate,
  computeGroundingCoverage,
  type ClaimRegistry,
  type ClaimRegistryEntry,
  type ExternalEvidenceRequirement,
} from "../../server/lib/runtime/evidence-grounding";

// ─── helpers ─────────────────────────────────────────────────────────────────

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

// ─── evaluateEvidenceGroundingGate — verified CLAIMED_FACT exclusion ─────────

describe("evaluateEvidenceGroundingGate — verified CLAIMED_FACT excluded from framing_adjustments", () => {
  it("does not add a conditional framing_adjustment for a CLAIMED_FACT claim whose verification_status is verified", () => {
    const claim = makeClaimedFactClaim({ verification_status: "verified" });
    const registry = makeRegistry([claim]);
    const coverage = computeGroundingCoverage(registry);

    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const claimedFactAdj = gateResult.framing_adjustments.find(
      fa => fa.claim_id === claim.claim_id && fa.adjustment_type === "conditional",
    );
    expect(claimedFactAdj).toBeUndefined();
  });

  it("still adds a conditional framing_adjustment for a CLAIMED_FACT claim whose verification_status is unverified", () => {
    const claim = makeClaimedFactClaim({ verification_status: "unverified" });
    const registry = makeRegistry([claim]);
    const coverage = computeGroundingCoverage(registry);

    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const claimedFactAdj = gateResult.framing_adjustments.find(
      fa => fa.claim_id === claim.claim_id && fa.adjustment_type === "conditional",
    );
    expect(claimedFactAdj).toBeDefined();
  });

  it("still adds a conditional framing_adjustment for a CLAIMED_FACT claim whose verification_status is not_applicable", () => {
    const claim = makeClaimedFactClaim({ verification_status: "not_applicable" });
    const registry = makeRegistry([claim]);
    const coverage = computeGroundingCoverage(registry);

    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const claimedFactAdj = gateResult.framing_adjustments.find(
      fa => fa.claim_id === claim.claim_id && fa.adjustment_type === "conditional",
    );
    expect(claimedFactAdj).toBeDefined();
  });

  it("still adds a conditional framing_adjustment for a CLAIMED_FACT claim whose verification_status is failed", () => {
    const claim = makeClaimedFactClaim({ verification_status: "failed" });
    const registry = makeRegistry([claim]);
    const coverage = computeGroundingCoverage(registry);

    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const claimedFactAdj = gateResult.framing_adjustments.find(
      fa => fa.claim_id === claim.claim_id && fa.adjustment_type === "conditional",
    );
    expect(claimedFactAdj).toBeDefined();
  });
});

// ─── computeOutputFramingGuidance — verified CLAIMED_FACT excluded ────────────

describe("computeOutputFramingGuidance — CLAIMED_FACT + verified does not produce CONDITIONAL entry", () => {
  it("does not emit a CONDITIONAL entry for a critical CLAIMED_FACT claim with verification_status verified", () => {
    // This is the core Task #2612 regression: a claim that started as CLAIMED_FACT
    // but was subsequently verified (e.g. by ECPE) must not produce stale framing.
    const verifiedClaimedFact = makeClaimedFactClaim({ verification_status: "verified" });
    const registry = makeRegistry([verifiedClaimedFact]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    // No CONDITIONAL framing should be emitted for the verified claim
    const conditionals = guidance.filter(g => g.startsWith("CONDITIONAL:") && g.includes("CLAIMED_FACT"));
    expect(conditionals.length).toBe(0);
  });

  it("emits a CONDITIONAL entry for a critical CLAIMED_FACT claim with verification_status unverified", () => {
    const unverifiedClaimedFact = makeClaimedFactClaim({ verification_status: "unverified" });
    const registry = makeRegistry([unverifiedClaimedFact]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    const conditionals = guidance.filter(g => g.startsWith("CONDITIONAL:") && g.includes("CLAIMED_FACT"));
    expect(conditionals.length).toBeGreaterThanOrEqual(1);
  });

  it("verified CLAIMED_FACT claim does not appear in guidance even when grounding verdict is not-grounded", () => {
    // Ensure the exclusion applies regardless of the overall verdict.
    const verifiedClaimedFact = makeClaimedFactClaim({ verification_status: "verified" });
    const registry = makeRegistry([verifiedClaimedFact]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    expect(guidance.some(g => g.includes("CLAIMED_FACT") && g.includes("I earn $200k per year"))).toBe(false);
  });

  it("mixed registry: unverified CLAIMED_FACT emits CONDITIONAL, verified CLAIMED_FACT does not", () => {
    const unverified = makeClaimedFactClaim({
      claim_id: "c_unverified",
      claim_text: "I earn $200k per year",
      verification_status: "unverified",
    });
    const verified = makeClaimedFactClaim({
      claim_id: "c_verified",
      claim_text: "My employer matches 100% of 401k contributions",
      verification_status: "verified",
    });
    const registry = makeRegistry([unverified, verified]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    // Unverified claim must produce a CONDITIONAL entry
    expect(guidance.some(g => g.startsWith("CONDITIONAL:") && g.includes("$200k"))).toBe(true);
    // Verified claim must NOT produce a CONDITIONAL entry
    expect(guidance.some(g => g.startsWith("CONDITIONAL:") && g.includes("401k"))).toBe(false);
  });

  it("guidance is empty when the only critical CLAIMED_FACT claim has been verified", () => {
    // Full-path check: when the only claim that would have produced conditional
    // framing has been verified, outputFramingGuidance must be empty (no other
    // framing sources present).
    const verifiedClaimedFact = makeClaimedFactClaim({ verification_status: "verified" });
    const registry = makeRegistry([verifiedClaimedFact]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    expect(guidance.length).toBe(0);
  });
});

// ─── rollup count excludes already-verified claims ────────────────────────────

describe("computeOutputFramingGuidance — rollup count excludes already-verified CLAIMED_FACT claims", () => {
  it("no rollup when exactly 3 unverified + 1 verified critical CLAIMED_FACT claims are present", () => {
    // Task #2622: the rollup threshold is based on the post-exclusion count of
    // UNVERIFIED CLAIMED_FACT claims. With 3 unverified + 1 verified the filtered
    // array has length 3, which is exactly the cap — no rollup must appear.
    const registry = makeRegistry([
      makeClaimedFactClaim({ claim_id: "c1", claim_text: "I earn $200k per year", verification_status: "unverified" }),
      makeClaimedFactClaim({ claim_id: "c2", claim_text: "My monthly expenses are $5k", verification_status: "unverified" }),
      makeClaimedFactClaim({ claim_id: "c3", claim_text: "I have no debt", verification_status: "unverified" }),
      makeClaimedFactClaim({ claim_id: "c4", claim_text: "My employer matches contributions", verification_status: "verified" }),
    ]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    // Exactly 3 individual CONDITIONAL entries for the unverified claims
    const individualConditionals = guidance.filter(
      g => g.startsWith("CONDITIONAL:") && g.includes("CLAIMED_FACT"),
    );
    expect(individualConditionals.length).toBe(3);

    // No rollup entry must be present
    const rollupEntry = guidance.find(
      g => g.startsWith("CONDITIONAL:") && g.includes("additional self-reported critical claim"),
    );
    expect(rollupEntry).toBeUndefined();
  });

  it("rollup says '1 additional' when 4 unverified + 1 verified critical CLAIMED_FACT claims are present", () => {
    // Task #2622: with 4 unverified claims the filtered array has length 4.
    // The rollup count must be 4 - 3 = 1, not 5 - 3 = 2 (i.e. the verified
    // claim must not inflate the count).
    const registry = makeRegistry([
      makeClaimedFactClaim({ claim_id: "c1", claim_text: "I earn $200k per year", verification_status: "unverified" }),
      makeClaimedFactClaim({ claim_id: "c2", claim_text: "My monthly expenses are $5k", verification_status: "unverified" }),
      makeClaimedFactClaim({ claim_id: "c3", claim_text: "I have no debt", verification_status: "unverified" }),
      makeClaimedFactClaim({ claim_id: "c4", claim_text: "My employer offers full matching", verification_status: "unverified" }),
      makeClaimedFactClaim({ claim_id: "c5", claim_text: "My pension is fully vested", verification_status: "verified" }),
    ]);
    const coverage = computeGroundingCoverage(registry);
    const gateResult = evaluateEvidenceGroundingGate(registry, coverage, noExternalEvidence, null);

    const guidance = computeOutputFramingGuidance(gateResult, registry);

    // Exactly 3 individual CONDITIONAL entries (first 3 unverified claims)
    const individualConditionals = guidance.filter(
      g => g.startsWith("CONDITIONAL:") && g.includes("CLAIMED_FACT"),
    );
    expect(individualConditionals.length).toBe(3);

    // Rollup must say "1 additional", not "2 additional"
    const rollupEntry = guidance.find(
      g => g.startsWith("CONDITIONAL:") && g.includes("additional self-reported critical claim"),
    );
    expect(rollupEntry).toBeDefined();
    expect(rollupEntry).toContain("1 additional");
    expect(rollupEntry).not.toContain("2 additional");
  });
});
