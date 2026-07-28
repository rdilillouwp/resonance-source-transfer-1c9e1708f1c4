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

  // ── Task #2527: partial-verification gap ─────────────────────────────────────
  // A session with one verified claim + N budget-skipped / timed-out user-stated
  // critical claims should NOT receive certification when unverified critical
  // claims outnumber verified critical claims.

  it("returns false when unverified critical claims outnumber verified critical claims and external evidence was required", () => {
    // Scenario: 1 verified critical claim, 3 unverified critical claims (e.g.
    // budget-skipped user-stated). The CLAIMED_FACT gate in
    // evaluateEvidenceGroundingGate does not fire (critical_verified_claims > 0),
    // but deriveLayer1EvidenceVerified must still block certification here.
    expect(
      deriveLayer1EvidenceVerified({
        epistemicGroundingPassed: true,
        externalEvidenceRequirement: { required: true },
        groundingCoverage: {
          total_decision_relevant_claims: 4,
          verified_claims: 1,
          user_stated_claims: 3,
          critical_verified_claims: 1,
          critical_unverified_claims: 3,
        },
      }),
    ).toBe(false);
  });

  it("returns true when verified critical claims equal unverified critical claims (not outnumbered)", () => {
    expect(
      deriveLayer1EvidenceVerified({
        epistemicGroundingPassed: true,
        externalEvidenceRequirement: { required: true },
        groundingCoverage: {
          total_decision_relevant_claims: 4,
          verified_claims: 2,
          user_stated_claims: 2,
          critical_verified_claims: 2,
          critical_unverified_claims: 2,
        },
      }),
    ).toBe(true);
  });

  it("returns true when verified critical claims outnumber unverified critical claims", () => {
    expect(
      deriveLayer1EvidenceVerified({
        epistemicGroundingPassed: true,
        externalEvidenceRequirement: { required: true },
        groundingCoverage: {
          total_decision_relevant_claims: 4,
          verified_claims: 3,
          user_stated_claims: 1,
          critical_verified_claims: 3,
          critical_unverified_claims: 1,
        },
      }),
    ).toBe(true);
  });

  it("returns true when external evidence was NOT required, even if unverified critical claims outnumber verified", () => {
    // The partial-verification gap check only fires when external verification
    // was required; internal/reflective sessions are exempt.
    expect(
      deriveLayer1EvidenceVerified({
        epistemicGroundingPassed: true,
        externalEvidenceRequirement: { required: false },
        groundingCoverage: {
          total_decision_relevant_claims: 4,
          verified_claims: 1,
          user_stated_claims: 3,
          critical_verified_claims: 1,
          critical_unverified_claims: 3,
        },
      }),
    ).toBe(true);
  });

  it("returns true for old-format coverage without critical counts (backward-compat — legacy data not penalised)", () => {
    // Artifacts written before Task #2527 will not have critical_verified_claims
    // or critical_unverified_claims. Missing fields default to 0 so the
    // partial-verification check is safely skipped.
    expect(
      deriveLayer1EvidenceVerified({
        epistemicGroundingPassed: true,
        externalEvidenceRequirement: { required: true },
        groundingCoverage: {
          total_decision_relevant_claims: 4,
          verified_claims: 1,
          user_stated_claims: 3,
          // critical_verified_claims and critical_unverified_claims intentionally absent
        },
      }),
    ).toBe(true);
  });

  it("returns false when unverified critical claims outnumber verified with zero total verified_claims (consolidates both checks)", () => {
    // When verified_claims is 0, the solelyUserStatedPass check fires first,
    // so partialVerificationGap (which requires critical_verified_claims > 0)
    // is never reached. Both paths must independently produce false.
    expect(
      deriveLayer1EvidenceVerified({
        epistemicGroundingPassed: true,
        externalEvidenceRequirement: { required: true },
        groundingCoverage: {
          total_decision_relevant_claims: 4,
          verified_claims: 0,
          user_stated_claims: 4,
          critical_verified_claims: 0,
          critical_unverified_claims: 4,
        },
      }),
    ).toBe(false);
  });

  // ── Task #2600: claimBuildFailed fast-path ────────────────────────────────
  // When the claim registry itself never built successfully (claimBuildFailed=true),
  // coverage counts cannot be trusted. deriveLayer1EvidenceVerified must return false
  // regardless of what those counts say, independently of the solelyUserStatedPass and
  // partialVerificationGap checks that could otherwise let a session through.

  it("returns false when claimBuildFailed=true regardless of coverage counts that would otherwise pass", () => {
    // Coverage looks fine (verified_claims > 0, no user_stated_claims) but the
    // registry never built — coverage numbers are unreliable.
    expect(
      deriveLayer1EvidenceVerified({
        epistemicGroundingPassed: true,
        claimBuildFailed: true,
        externalEvidenceRequirement: { required: true },
        groundingCoverage: {
          total_decision_relevant_claims: 4,
          verified_claims: 4,
          user_stated_claims: 0,
          critical_verified_claims: 4,
          critical_unverified_claims: 0,
        },
      }),
    ).toBe(false);
  });

  it("returns false when claimBuildFailed=true even when external evidence was not required", () => {
    // The registry build failure is a hard gate-fail independent of whether
    // external verification was required for this session.
    expect(
      deriveLayer1EvidenceVerified({
        epistemicGroundingPassed: true,
        claimBuildFailed: true,
        externalEvidenceRequirement: { required: false },
        groundingCoverage: {
          total_decision_relevant_claims: 3,
          verified_claims: 3,
          user_stated_claims: 0,
        },
      }),
    ).toBe(false);
  });

  it("returns false when claimBuildFailed=true and coverage data is absent", () => {
    // Edge case: registry failed and no coverage data was recorded.
    expect(
      deriveLayer1EvidenceVerified({
        epistemicGroundingPassed: true,
        claimBuildFailed: true,
      }),
    ).toBe(false);
  });

  it("does not trigger the claimBuildFailed path when claimBuildFailed is false", () => {
    // Explicit false must not be treated as a build failure — session can
    // still pass through the normal coverage checks.
    expect(
      deriveLayer1EvidenceVerified({
        epistemicGroundingPassed: true,
        claimBuildFailed: false,
        externalEvidenceRequirement: { required: true },
        groundingCoverage: {
          total_decision_relevant_claims: 4,
          verified_claims: 4,
          user_stated_claims: 0,
        },
      }),
    ).toBe(true);
  });

  it("does not trigger the claimBuildFailed path when claimBuildFailed is absent", () => {
    // Legacy artifacts without the field must not be penalised.
    expect(
      deriveLayer1EvidenceVerified({
        epistemicGroundingPassed: true,
        externalEvidenceRequirement: { required: true },
        groundingCoverage: {
          total_decision_relevant_claims: 4,
          verified_claims: 4,
          user_stated_claims: 0,
        },
      }),
    ).toBe(true);
  });
});
