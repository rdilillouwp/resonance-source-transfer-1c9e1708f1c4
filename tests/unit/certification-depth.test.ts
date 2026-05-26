import { describe, it, expect } from "vitest";
import {
  deriveCertificationDepth,
  type ReportStateFields,
} from "../../server/lib/runtime/report-state";
import {
  serializeSessionStatusForPublic,
  serializeSessionViewForPublic,
} from "../../server/lib/admin-access-control/public-serializers";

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
