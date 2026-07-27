import { describe, it, expect } from "vitest";
import {
  deriveCertificationDepth,
  type ReportStateFields,
} from "../../server/lib/runtime/report-state";
import {
  serializeSessionStatusForPublic,
  serializeSessionViewForPublic,
} from "../../server/lib/admin-access-control/public-serializers";
import { extractTrustInputsFromAI } from "../../server/lib/runtime/finalization-gate";

const certifiedReleased: ReportStateFields = {
  runStatus: "completed",
  structuralIntegrity: "pass",
  answerQuality: "pass",
  publicAnswerQuality: "pass",
  certificationStatus: "certified",
  releaseStatus: "released",
};

const uncertifiedReleased: ReportStateFields = {
  ...certifiedReleased,
  certificationStatus: "uncertified",
  answerQuality: "fail",
  publicAnswerQuality: "fail",
};

const withheld: ReportStateFields = {
  ...certifiedReleased,
  certificationStatus: "uncertified",
  releaseStatus: "withheld",
};

describe("deriveCertificationDepth — Task #746", () => {
  it("returns 'full' when all four-layer enforcement checks completed", () => {
    const r = deriveCertificationDepth(certifiedReleased, {
      cognitiveTrustAssessment: {
        fourLayerEnforcement: {
          groundingPassed: true,
          knowledgeConfidencePassed: true,
          consequenceSimComplete: true,
          adversarialHardModePassed: true,
          allLayersPassed: true,
        },
      },
    });
    expect(r.depth).toBe("full");
    expect(r.label).toBe("Fully certified");
    expect(r.pendingChecks).toEqual([]);
  });

  it("returns 'preliminary' with adversarial-only pending when L4 deferred", () => {
    const r = deriveCertificationDepth(certifiedReleased, {
      cognitiveTrustAssessment: {
        fourLayerEnforcement: {
          groundingPassed: true,
          knowledgeConfidencePassed: true,
          consequenceSimComplete: true,
          adversarialHardModePassed: false,
          allLayersPassed: false,
        },
      },
    });
    expect(r.depth).toBe("preliminary");
    expect(r.label).toBe("Preliminary — adversarial review pending");
    expect(r.pendingChecks).toEqual(["Adversarial review"]);
    // No protocol jargon
    expect(r.label.toLowerCase()).not.toContain("layer");
    expect(r.detail.toLowerCase()).not.toContain("layer");
  });

  it("returns 'preliminary' with consequence-only pending when L3 deferred", () => {
    const r = deriveCertificationDepth(certifiedReleased, {
      cognitiveTrustAssessment: {
        fourLayerEnforcement: {
          groundingPassed: true,
          knowledgeConfidencePassed: true,
          consequenceSimComplete: false,
          adversarialHardModePassed: true,
          allLayersPassed: false,
        },
      },
    });
    expect(r.depth).toBe("preliminary");
    expect(r.label).toBe("Preliminary — consequence review pending");
    expect(r.pendingChecks).toEqual(["Consequence review"]);
  });

  it("returns 'preliminary' with deeper-review label when both L3 and L4 deferred (lightweight tier)", () => {
    const r = deriveCertificationDepth(certifiedReleased, {
      cognitiveTrustAssessment: {
        fourLayerEnforcement: {
          groundingPassed: true,
          knowledgeConfidencePassed: true,
          consequenceSimComplete: false,
          adversarialHardModePassed: false,
          allLayersPassed: false,
        },
      },
    });
    expect(r.depth).toBe("preliminary");
    expect(r.label).toBe("Preliminary — deeper review pending");
    expect(r.pendingChecks).toEqual(["Consequence review", "Adversarial review"]);
  });

  it("returns 'full' for legacy sessions with no cognitive trust signal", () => {
    const r = deriveCertificationDepth(certifiedReleased, {});
    expect(r.depth).toBe("full");
    expect(r.label).toBe("Fully certified");
  });

  // ── Backfill (Task #748): legacy sessions without fourLayerEnforcement ──
  it("backfill: bypass-tier legacy session reports 'Fully certified'", () => {
    const r = deriveCertificationDepth(certifiedReleased, {
      cognitiveModelingResult: { cognitiveTier: "bypass" },
    });
    expect(r.depth).toBe("full");
    expect(r.label).toBe("Fully certified");
  });

  it("backfill: lightweight-tier legacy session reports 'Fully certified'", () => {
    const r = deriveCertificationDepth(certifiedReleased, {
      cognitiveModelingResult: { cognitiveTier: "lightweight" },
    });
    expect(r.depth).toBe("full");
  });

  it("backfill: full-tier legacy with both deeper artifacts complete reports 'Fully certified'", () => {
    const r = deriveCertificationDepth(certifiedReleased, {
      cognitiveModelingResult: {
        cognitiveTier: "full",
        consequenceSimulation: { status: "complete" },
        adversarialChallenge: {
          survivesChallenge: true,
          multiAngleResult: {
            forbids_single_selection: false,
            all_attack_types_present: true,
            attacks: [
              { attack_type: "a", credible: true },
              { attack_type: "b", credible: true },
              { attack_type: "c", resolved: true },
              { attack_type: "d", credible: true },
            ],
          },
        },
      },
    });
    expect(r.depth).toBe("full");
    expect(r.pendingChecks).toEqual([]);
  });

  it("backfill: full-tier legacy with missing adversarial artifact reports 'Preliminary'", () => {
    const r = deriveCertificationDepth(certifiedReleased, {
      cognitiveModelingResult: {
        cognitiveTier: "full",
        consequenceSimulation: { status: "complete" },
        adversarialChallenge: null,
      },
    });
    expect(r.depth).toBe("preliminary");
    expect(r.pendingChecks).toEqual(["Adversarial review"]);
  });

  it("backfill: standard-tier legacy missing both artifacts reports 'Preliminary — deeper review pending'", () => {
    const r = deriveCertificationDepth(certifiedReleased, {
      cognitiveModelingResult: { cognitiveTier: "standard" },
    });
    expect(r.depth).toBe("preliminary");
    expect(r.label).toBe("Preliminary — deeper review pending");
    expect(r.pendingChecks).toEqual(["Consequence review", "Adversarial review"]);
  });

  it("backfill: full-tier legacy with failed consequence sim reports consequence pending", () => {
    const r = deriveCertificationDepth(certifiedReleased, {
      cognitiveModelingResult: {
        cognitiveTier: "full",
        consequenceSimulation: { status: "failed" },
        adversarialChallenge: {
          survivesChallenge: true,
          multiAngleResult: {
            forbids_single_selection: false,
            all_attack_types_present: true,
            attacks: [
              { attack_type: "a", credible: true },
              { attack_type: "b", credible: true },
              { attack_type: "c", credible: true },
              { attack_type: "d", credible: true },
            ],
          },
        },
      },
    });
    expect(r.depth).toBe("preliminary");
    expect(r.pendingChecks).toEqual(["Consequence review"]);
  });

  it("backfill: live fourLayerEnforcement still wins over legacy artifacts when both present", () => {
    const r = deriveCertificationDepth(certifiedReleased, {
      cognitiveTrustAssessment: {
        fourLayerEnforcement: {
          consequenceSimComplete: true,
          adversarialHardModePassed: true,
          allLayersPassed: true,
        },
      },
      cognitiveModelingResult: {
        cognitiveTier: "full",
        consequenceSimulation: null,
        adversarialChallenge: null,
      },
    });
    expect(r.depth).toBe("full");
  });

  it("returns 'none' with 'Not certified' for uncertified deliveries", () => {
    const r = deriveCertificationDepth(uncertifiedReleased, {
      cognitiveTrustAssessment: {
        fourLayerEnforcement: {
          consequenceSimComplete: true,
          adversarialHardModePassed: true,
        },
      },
    });
    expect(r.depth).toBe("none");
    expect(r.label).toBe("Not certified");
  });

  it("returns 'none' with 'Not released' for withheld deliveries", () => {
    const r = deriveCertificationDepth(withheld, null);
    expect(r.depth).toBe("none");
    expect(r.label).toBe("Not released");
  });

  it("never surfaces protocol jargon in labels/details", () => {
    const cases = [
      deriveCertificationDepth(certifiedReleased, {
        cognitiveTrustAssessment: {
          fourLayerEnforcement: { consequenceSimComplete: false, adversarialHardModePassed: false },
        },
      }),
      deriveCertificationDepth(certifiedReleased, {
        cognitiveTrustAssessment: {
          fourLayerEnforcement: { consequenceSimComplete: true, adversarialHardModePassed: false },
        },
      }),
      deriveCertificationDepth(uncertifiedReleased, null),
      deriveCertificationDepth(withheld, null),
    ];
    for (const c of cases) {
      const blob = `${c.label} ${c.detail} ${c.pendingChecks.join(" ")}`.toLowerCase();
      expect(blob).not.toContain("layer 3");
      expect(blob).not.toContain("layer 4");
      expect(blob).not.toContain("l3");
      expect(blob).not.toContain("l4");
      expect(blob).not.toContain("hard mode");
    }
  });
});

describe("Public serializer exposes Task #746 certification fields to non-admin clients", () => {
  const fullPayload = {
    sessionId: 1,
    status: "completed",
    reportState: {
      runStatus: "completed",
      structuralIntegrity: "pass",
      answerQuality: "pass",
      certificationStatus: "certified",
      releaseStatus: "released",
    },
    reportSummary: "Certified — safe to act.",
    certificationDepth: "preliminary",
    certificationStatusLabel: "Preliminary — adversarial review pending",
    certificationStatusDetail: "Answer delivered, but adversarial review did not run on this session.",
    certificationPendingChecks: ["Adversarial review"],
    // Sensitive admin-only field that must NOT survive serialization
    adaptiveIntelligence: { secret: "should be stripped" },
  };

  it("survives status serialization for non-admin clients", () => {
    const out = serializeSessionStatusForPublic(fullPayload);
    expect(out.certificationDepth).toBe("preliminary");
    expect(out.certificationStatusLabel).toBe("Preliminary — adversarial review pending");
    expect(out.certificationStatusDetail).toContain("adversarial review");
    expect(out.certificationPendingChecks).toEqual(["Adversarial review"]);
    // Sanity: admin-only fields are still stripped
    expect(out.adaptiveIntelligence).toBeUndefined();
  });

  it("survives session-view serialization for non-admin clients", () => {
    const out = serializeSessionViewForPublic(fullPayload, false);
    expect(out.certificationDepth).toBe("preliminary");
    expect(out.certificationStatusLabel).toBe("Preliminary — adversarial review pending");
    expect(out.certificationStatusDetail).toContain("adversarial review");
    expect(out.certificationPendingChecks).toEqual(["Adversarial review"]);
    expect(out.isAdmin).toBe(false);
    expect(out.adaptiveIntelligence).toBeUndefined();
  });
});

// ── extractTrustInputsFromAI — fail-closed extraction defaults (Task #2514) ──
// These tests exercise the extraction layer directly. The existing gate tests
// (isCertificationForbidden) use buildTrustInputs with explicitly constructed
// inputs, so they would still pass even if the fail-closed defaults in
// extractTrustInputsFromAI were reverted to true. These tests pin the defaults
// at the extraction layer itself.
describe("extractTrustInputsFromAI — fail-closed defaults", () => {
  // A completely empty blob is not cognition-grade (no deterministicCognition /
  // selectionRecord / cognitiveTrustAssessment), so the function must return null
  // rather than silently producing trust inputs with optimistic defaults.
  it("returns null for a completely empty AI blob (not cognition-grade)", () => {
    expect(extractTrustInputsFromAI({})).toBeNull();
  });

  // A minimal cognition-grade blob (cognitiveTrustAssessment present but all
  // signal sub-fields absent) must produce fail-closed defaults for all three
  // certification signals. Before the conservative-defaults change these
  // defaulted to true, which would grant certification on absent evidence.
  it("minimal cognition-grade blob with all signals absent → all three signals fail-closed", () => {
    const result = extractTrustInputsFromAI({ cognitiveTrustAssessment: {} });
    expect(result).not.toBeNull();
    // semanticValidationPassed absent → false
    expect(result!.semantic_validation_passed).toBe(false);
    // spineIntegrityPassed absent → false
    expect(result!.spine_integrity_passed).toBe(false);
    // fourLayerAllPassed absent → false → four_layer_enforcement_failed=true
    expect(result!.four_layer_enforcement_failed).toBe(true);
  });

  // cognitiveTrustAssessment is present (signals the session ran the trust
  // pipeline) but semanticValidationResult was never written to the blob.
  // Absent signal must not grant certification — semantic_validation_passed
  // must be false so isCertificationForbidden can enforce the gate.
  it("cognitiveTrustAssessment present but semanticValidationResult absent → semantic_validation_passed=false", () => {
    const result = extractTrustInputsFromAI({
      cognitiveTrustAssessment: {
        fourLayerEnforcement: {
          groundingPassed: true,
          knowledgeConfidencePassed: true,
          consequenceSimComplete: true,
          adversarialHardModePassed: true,
          allLayersPassed: true,
        },
      },
      // semanticValidationResult deliberately absent
    });
    expect(result).not.toBeNull();
    expect(result!.semantic_validation_passed).toBe(false);
  });

  // Positive path: fourLayerEnforcement.allLayersPassed=true must flow through
  // as four_layer_enforcement_failed=false so fully-enforced sessions can certify.
  it("fourLayerEnforcement.allLayersPassed=true → four_layer_enforcement_failed=false (positive path)", () => {
    const result = extractTrustInputsFromAI({
      cognitiveTrustAssessment: {
        fourLayerEnforcement: {
          groundingPassed: true,
          knowledgeConfidencePassed: true,
          consequenceSimComplete: true,
          adversarialHardModePassed: true,
          allLayersPassed: true,
        },
      },
    });
    expect(result).not.toBeNull();
    expect(result!.four_layer_enforcement_failed).toBe(false);
  });

  // Regression guard: allLayersPassed=true does NOT override a run-level failure
  // flag. When ai.fourLayerRunFailed=true the enforcement is considered failed
  // regardless of allLayersPassed — dropping the fourLayerRunFailed OR-arm in
  // extractTrustInputsFromAI would cause this test to fail.
  it("fourLayerRunFailed=true overrides allLayersPassed=true → four_layer_enforcement_failed=true", () => {
    const result = extractTrustInputsFromAI({
      cognitiveTrustAssessment: {
        fourLayerEnforcement: {
          groundingPassed: true,
          knowledgeConfidencePassed: true,
          consequenceSimComplete: true,
          adversarialHardModePassed: true,
          allLayersPassed: true,
        },
      },
      // Run-level failure flag set independently of the per-layer results.
      fourLayerRunFailed: true,
    });
    expect(result).not.toBeNull();
    expect(result!.four_layer_enforcement_failed).toBe(true);
  });

  // A hard-fail entry in spineIntegrityHistory (enforcement_verdict="fail") must
  // produce spine_integrity_passed=false regardless of any top-level
  // spineIntegrityResult field — the history is the authoritative record.
  it("spineIntegrityHistory with a hard-fail entry → spine_integrity_passed=false", () => {
    const result = extractTrustInputsFromAI({
      cognitiveTrustAssessment: {},
      spineIntegrityHistory: [
        { passed: false, enforcement_verdict: "fail" },
      ],
    });
    expect(result).not.toBeNull();
    expect(result!.spine_integrity_passed).toBe(false);
  });

  // Regression guard: a degraded (soft-fail) spine entry must NOT collapse into
  // spine_integrity_passed=false — degraded-coverage is usable and must not
  // block certification on its own (Task #1397).
  it("spineIntegrityHistory with only a degraded entry → spine_integrity_passed is not hard-blocked", () => {
    // A degraded-only history means anySpineHardFailed=false and anySpineDegraded=true.
    // With no spineIntegrityResult present, spineIntegrityPassed falls back to false
    // (fail-closed for absent spineIntegrityResult). But the important invariant is
    // that the degraded entry does NOT trigger the anySpineHardFailed path.
    const result = extractTrustInputsFromAI({
      cognitiveTrustAssessment: {},
      spineIntegrityHistory: [
        { passed: false, enforcement_verdict: "degraded" },
      ],
      // Provide a spineIntegrityResult that explicitly says degraded-but-usable
      spineIntegrityResult: { passed: false, enforcement_verdict: "degraded" },
    });
    expect(result).not.toBeNull();
    // enforcement_verdict="degraded" on spineIntegrityResult is treated as passed
    // (degraded-but-usable, not a hard fail) per the Task #1397 logic.
    expect(result!.spine_integrity_passed).toBe(true);
  });

  // ── semanticValidationHistory ≥2-fail threshold boundary tests (Task #1967 Fix E) ──

  // A single hard-fail entry is treated as LLM variance and must NOT force
  // semantic_validation_passed=false. The threshold is ≥2 explicit "fail" entries.
  // A passing semanticValidationResult alongside one history hard-fail must prevail.
  it("semanticValidationHistory with 1 hard-fail entry → semantic_validation_passed=true (single variance tolerated)", () => {
    const result = extractTrustInputsFromAI({
      cognitiveTrustAssessment: {},
      semanticValidationHistory: [
        { passed: false, enforcement_verdict: "fail" },
      ],
      semanticValidationResult: { passed: true },
    });
    expect(result).not.toBeNull();
    expect(result!.semantic_validation_passed).toBe(true);
  });

  // Two hard-fail entries meet the ≥2 threshold: anySemanticFailed=true must
  // override semanticValidationPassed to false regardless of semanticValidationResult.
  it("semanticValidationHistory with 2 hard-fail entries → semantic_validation_passed=false", () => {
    const result = extractTrustInputsFromAI({
      cognitiveTrustAssessment: {},
      semanticValidationHistory: [
        { passed: false, enforcement_verdict: "fail" },
        { passed: false, enforcement_verdict: "fail" },
      ],
      // Even a passing top-level result must not override the ≥2 hard-fail count.
      semanticValidationResult: { passed: true },
    });
    expect(result).not.toBeNull();
    expect(result!.semantic_validation_passed).toBe(false);
  });

  // Soft-fail (enforcement_verdict="degraded") entries must NOT be counted toward
  // the ≥2 threshold. Multiple degraded entries must not trigger anySemanticFailed.
  it("semanticValidationHistory with only degraded entries → not counted toward ≥2 threshold", () => {
    const result = extractTrustInputsFromAI({
      cognitiveTrustAssessment: {},
      semanticValidationHistory: [
        { passed: false, enforcement_verdict: "degraded" },
        { passed: false, enforcement_verdict: "degraded" },
        { passed: false, enforcement_verdict: "degraded" },
      ],
      semanticValidationResult: { passed: true },
    });
    expect(result).not.toBeNull();
    // Degraded entries are soft-fails; the ≥2 hard-fail count is still 0 so
    // semanticValidationResult drives the outcome.
    expect(result!.semantic_validation_passed).toBe(true);
  });
});
