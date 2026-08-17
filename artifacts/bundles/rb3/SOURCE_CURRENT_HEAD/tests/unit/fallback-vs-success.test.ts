/**
 * Fallback-vs-success distinction (Task #764 critical path).
 *
 * A run where any phase throws / degrades must NOT produce a "certified"
 * certificate. The terminal report must be classified as "degraded".
 *
 * Exercises pure helpers in `report-state.ts` to prove the certificate
 * class follows finalStatus deterministically.
 */

import { describe, it, expect } from "vitest";
import {
  computeReportState,
  deriveAnswerQuality,
  deriveRunState,
  type ReportStateFields,
} from "../../server/lib/runtime/report-state";
import { buildTrustInputs, shouldForceDegraded } from "../../server/lib/runtime/phase-classification";
import { normalizeTerminalSessionStatus } from "../../server/lib/runtime/four-layer-contract";
import { validateRunStateConsistency } from "../../shared/governance-contract";

describe("Fallback-vs-success — degraded never reads as certified", () => {
  it("a clean success path produces certificationStatus=certified", () => {
    const r = computeReportState(
      "completed",
      "certified",
      "delivered",
      95,
      { qualityGate: { passed: true } },
    );
    expect(r.certificationStatus).toBe("certified");
    expect(r.runStatus).toBe("completed");
    expect(r.structuralIntegrity).toBe("pass");
    expect(r.answerQuality).toBe("pass");
  });

  it("a phase that throws (finalStatus=degraded) produces uncertified", () => {
    const r = computeReportState(
      "completed",
      "degraded",
      "degraded",
      60,
      { qualityGate: { passed: false } },
    );
    expect(r.certificationStatus).toBe("uncertified");
    expect(r.structuralIntegrity).toBe("degraded");
  });

  it("structuralIntegrity=fail when finalStatus=failed regardless of integrity score", () => {
    const r = computeReportState("failed", "failed", "failed", 95, null);
    expect(r.structuralIntegrity).toBe("fail");
    expect(r.certificationStatus).toBe("uncertified");
  });

  it("deriveRunState distinguishes CERTIFIED from PROVISIONAL on a degraded path", () => {
    const certifiedFields: ReportStateFields = {
      runStatus: "completed",
      structuralIntegrity: "pass",
      answerQuality: "pass",
      publicAnswerQuality: "pass",
      certificationStatus: "certified",
      releaseStatus: "released",
    };
    const degradedFields: ReportStateFields = {
      runStatus: "completed",
      structuralIntegrity: "degraded",
      answerQuality: "provisional",
      publicAnswerQuality: "provisional",
      certificationStatus: "uncertified",
      releaseStatus: "advisory_only",
    };
    expect(
      deriveRunState({
        reportState: certifiedFields,
        integrityScore: 90,
        answerPathComplete: true,
        certificationPathComplete: true,
      }),
    ).toBe("certified");
    expect(
      deriveRunState({
        reportState: degradedFields,
        integrityScore: 60,
        answerPathComplete: true,
        certificationPathComplete: true,
      }),
    ).toBe("advisory");
  });

  it("deriveAnswerQuality returns 'fail' when an explicit qualityGate failure is recorded", () => {
    expect(deriveAnswerQuality({ qualityGate: { passed: false } }, 90)).toBe("fail");
    expect(deriveAnswerQuality({ qualityGate: { passed: true } }, 50)).toBe("pass");
  });

  it("a fallback path (synthesised text but degraded final status) is NOT certified", () => {
    const r = computeReportState(
      "completed",
      "degraded",
      "degraded",
      40,
      { qualityGatePassed: false },
    );
    expect(r.certificationStatus).not.toBe("certified");
    // Run completed (display-wise) but it must read as PROVISIONAL or worse.
    expect(
      deriveRunState({
        reportState: r,
        integrityScore: 40,
        answerPathComplete: true,
        certificationPathComplete: true,
      }),
    ).not.toBe("certified");
  });
});

describe("Task #998 — successful synth/validation must NOT downgrade to completed_with_errors", () => {
  // Locked predicate (Task #995): the only authoritative degraded triggers
  // are unresolved hypothesis conflict + critical fragile assumption (plus
  // structural-validator failures: semantic / spine / required-phase skip).
  const cleanTrustInputs = buildTrustInputs({
    selectionMode: "single_hypothesis_selected",
    competingHypothesisCount: 0,
    unresolvedConflict: false,
    adversarialFailure: false,
    fragileAssumption: false,
    enforcementSkipped: false,
    insufficientEvidence: false,
    uncertaintyLevel: "medium",
    qualityGateDegraded: false,
    semanticValidationPassed: true,
    spineIntegrityPassed: true,
    epistemicGroundingPassed: true,
    fourLayerEnforcementFailed: false,
  });

  it("shouldForceDegraded returns force=false on a clean trust profile", () => {
    const r = shouldForceDegraded(cleanTrustInputs);
    expect(r.force).toBe(false);
    expect(r.reasons).toEqual([]);
  });

  it("normalizeTerminalSessionStatus returns 'completed' when the locked degraded predicate is unset", () => {
    // This is the canonical contract that the phase-controller now wires:
    // certificationBlocked is sourced from shouldForceDegraded(trustInputs).
    const status = normalizeTerminalSessionStatus({
      hasDeliverable: true,
      hardWithheld: false,
      certificationBlocked: shouldForceDegraded(cleanTrustInputs).force,
      infrastructureFailed: false,
    });
    expect(status).toBe("completed");
  });

  it("validateRunStateConsistency rejects (VALID_DECISION internal, completed_with_errors public) tuples", () => {
    // The auto-fill in storage.updateSessionStatus pairs status='completed_with_errors'
    // with finalStatus='degraded'. A successfully-validated synthesis whose
    // internal verdict is VALID_DECISION must therefore never be persisted
    // with the degraded triple — the canonical-combination matrix and the
    // INTERNAL_TO_FINAL_STATUS table both reject it.
    const r = validateRunStateConsistency({
      internalTerminalState: "VALID_DECISION",
      status: "completed_with_errors",
      finalStatus: "degraded",
      outputStatus: "degraded",
      publicationState: "advisory",
    });
    expect(r.valid).toBe(false);
    expect(r.violations.join(" ")).toMatch(/VALID_DECISION/);
  });

  it("legacy broad signal alone (e.g. uncertainty / single L1-L4 layer miss) does NOT force degraded", () => {
    // High uncertainty by itself is no longer a degraded trigger (Task #995).
    // The certification-blocked legacy signal in cognitiveTrustAssessment
    // could fire on this profile pre-Task-#998 — it must not anymore.
    const highUncertaintyButCleanStructural = buildTrustInputs({
      selectionMode: "single_hypothesis_selected",
      competingHypothesisCount: 0,
      unresolvedConflict: false,
      adversarialFailure: false,
      fragileAssumption: false,
      enforcementSkipped: false,
      insufficientEvidence: false,
      uncertaintyLevel: "high",
      qualityGateDegraded: false,
      semanticValidationPassed: true,
      spineIntegrityPassed: true,
      epistemicGroundingPassed: true,
      fourLayerEnforcementFailed: false,
    });
    expect(shouldForceDegraded(highUncertaintyButCleanStructural).force).toBe(false);
  });
});
