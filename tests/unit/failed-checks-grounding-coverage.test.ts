/**
 * Task #2230 (WS4) — grounding-coverage must fail toward NOT grounded.
 *
 * Regression coverage for computeGroundingCoverage: a user-asserted CRITICAL
 * claim that was never verified (unchecked / errored / budget-skipped) must NOT
 * count as a "critical verified" claim, and must not inflate strong grounding.
 * Both signals feed certification, so an unverified user_stated critical claim
 * keeping the run certification-positive is the exact fail-open this task closes.
 * The failedChecksConsequencesV1 flag ships ON.
 */

import { describe, test, expect } from "vitest";
import {
  computeGroundingCoverage,
  type ClaimRegistry,
  type ClaimRegistryEntry,
} from "../../server/lib/runtime/evidence-grounding";

function claim(overrides: Partial<ClaimRegistryEntry> = {}): ClaimRegistryEntry {
  return {
    claim_id: "c1",
    claim_text: "the runway is 18 months",
    claim_type: "factual",
    grounding_class: "user_stated",
    grounding_type: "SPECULATIVE",
    grounding_source: "user",
    dependency_chain: [],
    source_refs: [],
    depends_on_claim_ids: [],
    decision_relevance: "critical",
    verification_status: "unverified",
    if_wrong_impact: "high",
    ...overrides,
  };
}

function registry(claims: ClaimRegistryEntry[]): ClaimRegistry {
  return {
    claims,
    generatedAt: Date.now(),
    sourceSessionInput: true,
    sourceProblemModel: false,
    sourceHypotheses: false,
    sourceAdversarial: false,
  };
}

describe("computeGroundingCoverage — critical grounding fails toward caution", () => {
  test("unverified user_stated critical claim does NOT count as critical_verified", () => {
    const cov = computeGroundingCoverage(
      registry([claim({ grounding_class: "user_stated", verification_status: "unverified" })]),
    );
    expect(cov.critical_verified_claims).toBe(0);
    expect(cov.critical_unverified_claims).toBe(1);
    // Same fail-toward-caution rule applies to strong grounding.
    expect(cov.strong_grounding_ratio).toBe(0);
  });

  test("verified user_stated critical claim counts as critical_verified", () => {
    const cov = computeGroundingCoverage(
      registry([claim({ grounding_class: "user_stated", verification_status: "verified" })]),
    );
    expect(cov.critical_verified_claims).toBe(1);
    expect(cov.critical_unverified_claims).toBe(0);
  });

  test("retrieval-verified claim counts as critical_verified", () => {
    const cov = computeGroundingCoverage(
      registry([claim({ grounding_class: "verified", grounding_type: "VERIFIED_FACT", verification_status: "verified" })]),
    );
    expect(cov.critical_verified_claims).toBe(1);
  });

  test("failed critical claim never counts as verified", () => {
    const cov = computeGroundingCoverage(
      registry([claim({ grounding_class: "verified", verification_status: "failed" })]),
    );
    expect(cov.critical_verified_claims).toBe(0);
    expect(cov.verification_failures).toBe(1);
  });
});
