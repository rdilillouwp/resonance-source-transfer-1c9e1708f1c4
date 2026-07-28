import { describe, it, expect } from "vitest";
import { buildTrustInputs, isCertificationForbidden, computeExecutionCoverage } from "../../server/lib/runtime/phase-classification";
import { extractTrustInputsFromAI } from "../../server/lib/runtime/finalization-gate";

/**
 * Task #2567 — Prevent certified output when grounding ran on a rebuild-failed
 * registry with undemoted user claims.
 *
 * When buildClaimRegistry throws before constructing the registry,
 * runFullEvidenceGrounding rebuilds internally with all user_stated claims
 * undemoted. The claimBuildFailed flag is recorded in epistemicGroundingAuditDetails
 * and propagated into TrustInputs so isCertificationForbidden can block certification.
 */

function makeTrustInputs(overrides: Partial<Parameters<typeof buildTrustInputs>[0]> = {}) {
  return buildTrustInputs({
    selectionMode: "single_hypothesis_selected",
    competingHypothesisCount: 1,
    unresolvedConflict: false,
    adversarialFailure: false,
    fragileAssumption: false,
    enforcementSkipped: false,
    insufficientEvidence: false,
    uncertaintyLevel: "low",
    qualityGateDegraded: false,
    semanticValidationPassed: true,
    spineIntegrityPassed: true,
    epistemicGroundingPassed: true,
    fourLayerEnforcementFailed: false,
    acceptedUnverifiedClaim: false,
    dvcNotCertified: false,
    ...overrides,
  });
}

function makePassingCoverage() {
  return computeExecutionCoverage(
    ["phase_1"],
    ["phase_1"],
    [],
    [],
    [],
    [],
  );
}

/**
 * Minimal cognition-grade AI blob for extractTrustInputsFromAI.
 * isCognitionGradeRun requires at least one of deterministicCognition,
 * selectionRecord, or cognitiveTrustAssessment to be truthy.
 */
function makeMinimalCognitionAI(epistemicGrounding?: Record<string, unknown>): Record<string, unknown> {
  return {
    selectionRecord: { selection_mode: "single_hypothesis_selected" },
    ...(epistemicGrounding !== undefined ? { epistemicGrounding } : {}),
  };
}

describe("extractTrustInputsFromAI propagation — Task #2567", () => {
  it("produces claim_build_failed=false when epistemicGrounding is absent", () => {
    const ai = makeMinimalCognitionAI();
    const trustInputs = extractTrustInputsFromAI(ai);
    expect(trustInputs).not.toBeNull();
    expect(trustInputs!.claim_build_failed).toBe(false);
  });

  it("produces claim_build_failed=false when epistemicGrounding has no claimBuildFailed field", () => {
    const ai = makeMinimalCognitionAI({ epistemicGroundingPassed: true });
    const trustInputs = extractTrustInputsFromAI(ai);
    expect(trustInputs).not.toBeNull();
    expect(trustInputs!.claim_build_failed).toBe(false);
  });

  it("produces claim_build_failed=false when epistemicGrounding.claimBuildFailed is false", () => {
    const ai = makeMinimalCognitionAI({ epistemicGroundingPassed: true, claimBuildFailed: false });
    const trustInputs = extractTrustInputsFromAI(ai);
    expect(trustInputs).not.toBeNull();
    expect(trustInputs!.claim_build_failed).toBe(false);
  });

  it("produces claim_build_failed=true when epistemicGrounding.claimBuildFailed is true", () => {
    const ai = makeMinimalCognitionAI({ epistemicGroundingPassed: true, claimBuildFailed: true });
    const trustInputs = extractTrustInputsFromAI(ai);
    expect(trustInputs).not.toBeNull();
    expect(trustInputs!.claim_build_failed).toBe(true);
  });

  it("full propagation: claimBuildFailed=true in AI blob → isCertificationForbidden blocks certification", () => {
    const ai = makeMinimalCognitionAI({ epistemicGroundingPassed: true, claimBuildFailed: true });
    const trustInputs = extractTrustInputsFromAI(ai);
    expect(trustInputs).not.toBeNull();

    const coverage = computeExecutionCoverage(["phase_1"], ["phase_1"], [], [], [], []);
    const result = isCertificationForbidden(trustInputs!, coverage);
    expect(result.forbidden).toBe(true);
    expect(result.reasons).toContain("grounding_registry_build_failed");
  });

  it("full propagation: claimBuildFailed absent in AI blob → certification not blocked by this signal", () => {
    const ai = makeMinimalCognitionAI({ epistemicGroundingPassed: true });
    const trustInputs = extractTrustInputsFromAI(ai);
    expect(trustInputs).not.toBeNull();

    const coverage = computeExecutionCoverage(["phase_1"], ["phase_1"], [], [], [], []);
    const result = isCertificationForbidden(trustInputs!, coverage);
    expect(result.reasons).not.toContain("grounding_registry_build_failed");
  });
});

describe("claim_build_failed — Task #2567", () => {
  it("does NOT block certification when claimBuildFailed is absent (false default)", () => {
    const trustInputs = makeTrustInputs();
    expect(trustInputs.claim_build_failed).toBe(false);

    const result = isCertificationForbidden(trustInputs, makePassingCoverage());
    expect(result.forbidden).toBe(false);
    expect(result.reasons).not.toContain("grounding_registry_build_failed");
  });

  it("does NOT block certification when claimBuildFailed is explicitly false", () => {
    const trustInputs = makeTrustInputs({ claimBuildFailed: false });
    expect(trustInputs.claim_build_failed).toBe(false);

    const result = isCertificationForbidden(trustInputs, makePassingCoverage());
    expect(result.forbidden).toBe(false);
    expect(result.reasons).not.toContain("grounding_registry_build_failed");
  });

  it("blocks certification and records grounding_registry_build_failed reason when claimBuildFailed is true", () => {
    const trustInputs = makeTrustInputs({ claimBuildFailed: true });
    expect(trustInputs.claim_build_failed).toBe(true);

    const result = isCertificationForbidden(trustInputs, makePassingCoverage());
    expect(result.forbidden).toBe(true);
    expect(result.reasons).toContain("grounding_registry_build_failed");
  });

  it("blocks certification even when all other trust signals are passing", () => {
    // All signals green — only claimBuildFailed is set.
    const trustInputs = makeTrustInputs({
      claimBuildFailed: true,
      unresolvedConflict: false,
      adversarialFailure: false,
      fragileAssumption: false,
      enforcementSkipped: false,
      insufficientEvidence: false,
      qualityGateDegraded: false,
      fourLayerEnforcementFailed: false,
      acceptedUnverifiedClaim: false,
      dvcNotCertified: false,
      epistemicGroundingPassed: true,
    });

    const result = isCertificationForbidden(trustInputs, makePassingCoverage());
    expect(result.forbidden).toBe(true);
    expect(result.reasons).toEqual(["grounding_registry_build_failed"]);
  });

  it("accumulates grounding_registry_build_failed alongside other failure reasons", () => {
    const trustInputs = makeTrustInputs({
      claimBuildFailed: true,
      adversarialFailure: true,
    });

    const result = isCertificationForbidden(trustInputs, makePassingCoverage());
    expect(result.forbidden).toBe(true);
    expect(result.reasons).toContain("grounding_registry_build_failed");
    expect(result.reasons).toContain("adversarial_failure_unrepaired");
  });
});
