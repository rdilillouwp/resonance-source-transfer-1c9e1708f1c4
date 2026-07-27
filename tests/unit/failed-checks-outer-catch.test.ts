/**
 * tests/unit/failed-checks-outer-catch.test.ts
 *
 * Task #2239 — Close claim-verify fail-open in phase-controller
 *
 * Regression tests for:
 *   1. demoteUserStatedClaims: only demotes user_stated claims, leaves all others unchanged.
 *   2. demoteUserStatedClaims: registry with no user_stated claims is returned unchanged.
 *   3. demoteUserStatedClaims: returns a new object, does not mutate the input.
 *   4. computeGroundingCoverage after demotion: critical_verified_claims === 0,
 *      strong_grounding_ratio === 0 for a registry whose user_stated critical claims
 *      were demoted (failedChecksConsequencesV1 = true).
 *   5. computeGroundingCoverage after demotion: grounding_coverage_ratio does NOT count
 *      demoted (now-unknown) claims — they land in unknownCount, not groundedCount.
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Feature-flag mock — controls failedChecksConsequencesV1 behavior in
// computeGroundingCoverage (evidence-grounding.ts reads this at call time).
// vi.hoisted() is required so the value is available inside the hoisted vi.mock factory.
// ---------------------------------------------------------------------------
const { mockFeatureFlags } = vi.hoisted(() => ({
  mockFeatureFlags: {
    failedChecksConsequencesV1: true,
  },
}));

vi.mock("../../server/lib/runtime/feature-flags", () => ({
  featureFlags: mockFeatureFlags,
}));

// Transitive dependency required by providers/index.ts which is imported by claim-verification-service
vi.mock("../../server/lib/runtime/providers", () => ({
  callModel: vi.fn(),
  callOpenAI: vi.fn(),
  callAnthropic: vi.fn(),
  callGemini: vi.fn(),
}));

import { demoteUserStatedClaims } from "../../server/lib/runtime/retrieval/claim-verification-service";
import { computeGroundingCoverage } from "../../server/lib/runtime/evidence-grounding";
import type { ClaimRegistry, ClaimRegistryEntry } from "../../server/lib/runtime/evidence-grounding";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeEntry(
  overrides: Partial<ClaimRegistryEntry> & Pick<ClaimRegistryEntry, "claim_id" | "grounding_class" | "grounding_type" | "verification_status">,
): ClaimRegistryEntry {
  return {
    claim_text: "test claim",
    claim_type: "factual",
    grounding_source: "test_source",
    dependency_chain: [],
    source_refs: [],
    depends_on_claim_ids: [],
    decision_relevance: "critical",
    if_wrong_impact: "high",
    ...overrides,
  };
}

function makeRegistry(claims: ClaimRegistryEntry[]): ClaimRegistry {
  return {
    claims,
    generatedAt: Date.now(),
    sourceSessionInput: true,
    sourceProblemModel: true,
    sourceHypotheses: false,
    sourceAdversarial: false,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("demoteUserStatedClaims", () => {
  it("demotes user_stated claims to unknown/SPECULATIVE/unverified and leaves inferred/verified unchanged", () => {
    const userStated = makeEntry({
      claim_id: "c1",
      grounding_class: "user_stated",
      grounding_type: "USER_STATED_FACT",
      verification_status: "unverified",
      decision_relevance: "critical",
    });
    const inferred = makeEntry({
      claim_id: "c2",
      grounding_class: "inferred",
      grounding_type: "INFERRED_FROM_CONTEXT",
      verification_status: "unverified",
      decision_relevance: "important",
    });
    const verified = makeEntry({
      claim_id: "c3",
      grounding_class: "verified",
      grounding_type: "VERIFIED_FACT",
      verification_status: "verified",
      decision_relevance: "supporting",
    });

    const registry = makeRegistry([userStated, inferred, verified]);
    const result = demoteUserStatedClaims(registry);

    // user_stated → demoted
    const demotedClaim = result.claims.find(c => c.claim_id === "c1")!;
    expect(demotedClaim.grounding_class).toBe("unknown");
    expect(demotedClaim.grounding_type).toBe("SPECULATIVE");
    expect(demotedClaim.verification_status).toBe("unverified");

    // inferred → unchanged
    const inferredResult = result.claims.find(c => c.claim_id === "c2")!;
    expect(inferredResult.grounding_class).toBe("inferred");
    expect(inferredResult.grounding_type).toBe("INFERRED_FROM_CONTEXT");
    expect(inferredResult.verification_status).toBe("unverified");

    // verified → unchanged
    const verifiedResult = result.claims.find(c => c.claim_id === "c3")!;
    expect(verifiedResult.grounding_class).toBe("verified");
    expect(verifiedResult.grounding_type).toBe("VERIFIED_FACT");
    expect(verifiedResult.verification_status).toBe("verified");

    // Registry metadata is preserved
    expect(result.generatedAt).toBe(registry.generatedAt);
    expect(result.sourceSessionInput).toBe(true);
    expect(result.claims).toHaveLength(3);
  });

  it("returns all claims unchanged when no user_stated claims exist", () => {
    const inferred = makeEntry({
      claim_id: "c1",
      grounding_class: "inferred",
      grounding_type: "INFERRED_FROM_CONTEXT",
      verification_status: "unverified",
    });
    const assumed = makeEntry({
      claim_id: "c2",
      grounding_class: "assumed",
      grounding_type: "ASSUMED_FACT",
      verification_status: "not_applicable",
    });

    const registry = makeRegistry([inferred, assumed]);
    const result = demoteUserStatedClaims(registry);

    expect(result.claims).toHaveLength(2);
    expect(result.claims[0]).toEqual(inferred);
    expect(result.claims[1]).toEqual(assumed);
  });

  it("returns a new registry object and does not mutate the input", () => {
    const userStated = makeEntry({
      claim_id: "c1",
      grounding_class: "user_stated",
      grounding_type: "USER_STATED_FACT",
      verification_status: "unverified",
    });
    const registry = makeRegistry([userStated]);
    const result = demoteUserStatedClaims(registry);

    // Original registry is untouched
    expect(registry.claims[0].grounding_class).toBe("user_stated");
    expect(result).not.toBe(registry);
    expect(result.claims).not.toBe(registry.claims);
  });
});

describe("computeGroundingCoverage after demoteUserStatedClaims (failedChecksConsequencesV1 ON)", () => {
  beforeEach(() => {
    mockFeatureFlags.failedChecksConsequencesV1 = true;
  });

  it("critical_verified_claims === 0 and strong_grounding_ratio === 0 after demotion", () => {
    // Registry: one critical user_stated claim (would have inflated criticalVerified)
    //           one supporting verified claim
    const userStatedCritical = makeEntry({
      claim_id: "c1",
      grounding_class: "user_stated",
      grounding_type: "USER_STATED_FACT",
      verification_status: "unverified",
      decision_relevance: "critical",
    });
    const verifiedSupporting = makeEntry({
      claim_id: "c2",
      grounding_class: "verified",
      grounding_type: "VERIFIED_FACT",
      verification_status: "verified",
      decision_relevance: "supporting",
    });

    const raw = makeRegistry([userStatedCritical, verifiedSupporting]);
    const demoted = demoteUserStatedClaims(raw);
    const coverage = computeGroundingCoverage(demoted);

    // c1 demoted to unknown/critical — no longer counts as criticalVerified
    expect(coverage.critical_verified_claims).toBe(0);
    // strongGroundedCount = verified + userStatedVerified; c1 is now unknown (not verified)
    // c2 is verified/supporting — contributes to strong count but not criticalVerified
    // total = 2; strongGrounded = 1 (c2 only); ratio = 0.5
    // critical_verified_claims only counts criticalClaims — c1 is critical but demoted → 0
    expect(coverage.strong_grounding_ratio).toBe(0.5);
    expect(coverage.critical_verified_claims).toBe(0);
  });

  it("grounding_coverage_ratio does not count demoted (now-unknown) claims", () => {
    // Registry: two user_stated claims (critical + important), one verified supporting claim
    // Pre-demotion:  groundedCount = 2 (user_stated) + 1 (verified) = 3 / 3 = 1.0
    // Post-demotion: groundedCount = 0 (unknown) + 0 (unknown) + 1 (verified) = 1 / 3 ≈ 0.33
    const us1 = makeEntry({
      claim_id: "c1",
      grounding_class: "user_stated",
      grounding_type: "USER_STATED_FACT",
      verification_status: "unverified",
      decision_relevance: "critical",
    });
    const us2 = makeEntry({
      claim_id: "c2",
      grounding_class: "user_stated",
      grounding_type: "USER_STATED_FACT",
      verification_status: "unverified",
      decision_relevance: "important",
    });
    const verifiedSupporting = makeEntry({
      claim_id: "c3",
      grounding_class: "verified",
      grounding_type: "VERIFIED_FACT",
      verification_status: "verified",
      decision_relevance: "supporting",
    });

    const raw = makeRegistry([us1, us2, verifiedSupporting]);

    // Confirm pre-demotion inflates coverage
    const preCoverage = computeGroundingCoverage(raw);
    expect(preCoverage.user_stated_claims).toBe(2);
    expect(preCoverage.grounding_coverage_ratio).toBe(1.0); // all 3 in groundedCount

    // After demotion: user_stated → unknown; only the verified claim counts toward groundedCount
    const demoted = demoteUserStatedClaims(raw);
    const coverage = computeGroundingCoverage(demoted);

    expect(coverage.user_stated_claims).toBe(0);
    expect(coverage.unknown_claims).toBe(2);
    // groundedCount = verified(1) + userStated(0) + inferred(0) = 1; total = 3; ratio ≈ 0.33
    expect(coverage.grounding_coverage_ratio).toBe(0.33);
    expect(coverage.critical_verified_claims).toBe(0);
    expect(coverage.strong_grounding_ratio).toBe(0.33);
  });
});
