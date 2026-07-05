import { describe, it, expect } from "vitest";
import { deriveLayer1EvidenceVerified } from "../../server/lib/runtime/phase-controller";

/**
 * Task #2238 — deriveLayer1EvidenceVerified feeds LayerPresence.layer1EvidenceVerified,
 * consumed by evaluateTerminalCertificationContract's Layer 1 fail-on-false guard
 * (added by Task #2229). The whole point of this helper is to look past the
 * collapsed `epistemicGroundingPassed` boolean (which cannot tell a genuinely
 * externally-verified claim from a merely auto-stamped user-stated claim — see
 * evidence-grounding.ts's mapGroundingClassToType) and catch the specific case
 * where a session's grounding gate passed solely because of unverified
 * user-stated claims while real external verification was required.
 */
describe("deriveLayer1EvidenceVerified — Task #2238", () => {
  it("returns undefined when no grounding artifact exists (gate never ran)", () => {
    expect(deriveLayer1EvidenceVerified(undefined)).toBeUndefined();
  });

  it("returns false when epistemicGroundingPassed is explicitly false", () => {
    expect(
      deriveLayer1EvidenceVerified({ epistemicGroundingPassed: false }),
    ).toBe(false);
  });

  it("returns true when grounding passed and external evidence was not required", () => {
    expect(
      deriveLayer1EvidenceVerified({
        epistemicGroundingPassed: true,
        externalEvidenceRequirement: { required: false },
        groundingCoverage: { total_decision_relevant_claims: 3, verified_claims: 0, user_stated_claims: 3 },
      }),
    ).toBe(true);
  });

  it("returns true when grounding passed and coverage data is absent (backward-compat)", () => {
    expect(
      deriveLayer1EvidenceVerified({
        epistemicGroundingPassed: true,
        externalEvidenceRequirement: { required: true },
      }),
    ).toBe(true);
  });

  it("returns true when there are zero decision-relevant claims (nothing to verify)", () => {
    expect(
      deriveLayer1EvidenceVerified({
        epistemicGroundingPassed: true,
        externalEvidenceRequirement: { required: true },
        groundingCoverage: { total_decision_relevant_claims: 0, verified_claims: 0, user_stated_claims: 0 },
      }),
    ).toBe(true);
  });

  it("returns false when external verification was required but the pass rested solely on unverified user-stated claims", () => {
    expect(
      deriveLayer1EvidenceVerified({
        epistemicGroundingPassed: true,
        externalEvidenceRequirement: { required: true },
        groundingCoverage: { total_decision_relevant_claims: 4, verified_claims: 0, user_stated_claims: 4 },
      }),
    ).toBe(false);
  });

  it("returns true when at least one claim was genuinely externally verified", () => {
    expect(
      deriveLayer1EvidenceVerified({
        epistemicGroundingPassed: true,
        externalEvidenceRequirement: { required: true },
        groundingCoverage: { total_decision_relevant_claims: 4, verified_claims: 1, user_stated_claims: 3 },
      }),
    ).toBe(true);
  });

  it("returns true when the pass rested on inferred claims rather than user-stated claims", () => {
    expect(
      deriveLayer1EvidenceVerified({
        epistemicGroundingPassed: true,
        externalEvidenceRequirement: { required: true },
        groundingCoverage: { total_decision_relevant_claims: 2, verified_claims: 0, user_stated_claims: 0, inferred_claims: 2 },
      }),
    ).toBe(true);
  });
});
