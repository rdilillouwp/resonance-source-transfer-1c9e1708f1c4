/**
 * Unit tests for Task #967 — assembler integration of calibration profiles.
 *
 * Coverage:
 *   - Sparse profile passes through (default behavior preserved).
 *   - High-caution profile lowers posture from strong → conditional and
 *     drops decisive factor + falsifiability.
 *   - Tighten-downgrade collapses qualified to honest_failure.
 *   - Calibration NEVER raises confidence (no upgrade path).
 */

import { describe, test, expect, beforeEach } from "vitest";
import {
  assemblePublicResponseUnflagged,
  applyCalibrationToDraft,
  __resetGeneratorsForTests,
  makePublicationAuthority,
} from "../../server/lib/runtime/output/public-response-assembler";
import type { InternalAssessment, PublicResponse } from "@shared/canonical-types";
import type { CalibrationProfileSnapshot } from "../../shared/calibration-contract";

beforeEach(() => {
  __resetGeneratorsForTests();
});

function strongAssessment(): InternalAssessment {
  return {
    complexity: "moderate",
    answerability: "strong",
    supportSignals: ["Verified ledger reconciles with three independent feeds"],
    weaknessSignals: [],
    missingInputs: [],
    challengeFindings: [],
    decisiveFactorCandidate: "Verified ledger entry resolves the question.",
    scopeBoundaryCandidate: "Applies to the current quarter only.",
    evidenceCategories: ["verified_data", "verified_data", "assumptions"],
    recommendedActionReversibility: "costly_to_reverse",
    falsifiabilityCandidate: {
      condition: "Reconciliation diverges by more than 0.5%",
      timeframe: "30 days",
      expectedImpact: "Quarter close needs restated.",
    },
  };
}

function qualifiedAssessment(): InternalAssessment {
  return {
    complexity: "moderate",
    answerability: "qualified",
    supportSignals: ["Reasonable historical pattern"],
    weaknessSignals: ["Limited verified data"],
    missingInputs: ["recent invoices"],
    challengeFindings: [],
    evidenceCategories: ["assumptions", "inferred_patterns"],
    recommendedActionReversibility: "irreversible",
  };
}

const sparseProfile: CalibrationProfileSnapshot = {
  contextKey: "k",
  totalRuns: 2,
  resolvedRuns: 2,
  heldRate: 0.5,
  falsifiedRate: 0.5,
  disagreementRate: 0,
  avgVerifiedRatio: 0.4,
  avgAssumptionsRatio: 0.4,
  avgInferredRatio: 0.2,
  avgReversibilityClass: "reversible",
};

const highCautionProfile: CalibrationProfileSnapshot = {
  contextKey: "k",
  totalRuns: 30,
  resolvedRuns: 30,
  heldRate: 0.25,
  falsifiedRate: 0.45,
  disagreementRate: 0.6,
  avgVerifiedRatio: 0.2,
  avgAssumptionsRatio: 0.5,
  avgInferredRatio: 0.3,
  avgReversibilityClass: "irreversible",
};

const stableProfile: CalibrationProfileSnapshot = {
  contextKey: "k",
  totalRuns: 30,
  resolvedRuns: 30,
  heldRate: 0.85,
  falsifiedRate: 0.05,
  disagreementRate: 0.1,
  avgVerifiedRatio: 0.7,
  avgAssumptionsRatio: 0.2,
  avgInferredRatio: 0.1,
  avgReversibilityClass: "reversible",
};

describe("calibration: assembler integration", () => {
  test("sparse profile is identical to no profile (default behavior preserved)", () => {
    const answer = "Reconcile the ledger today and lock the close on Friday.";
    const baseline = assemblePublicResponseUnflagged(strongAssessment(), answer, makePublicationAuthority("certified", null));
    const withSparse = assemblePublicResponseUnflagged(
      strongAssessment(),
      answer,
      makePublicationAuthority("certified", null),
      { calibrationProfile: sparseProfile },
    );
    expect(withSparse).toEqual(baseline);
  });

  test("high-caution profile collapses strong to honest_failure (tighten downgrade)", () => {
    const r: PublicResponse = assemblePublicResponseUnflagged(
      strongAssessment(),
      "Reconciliation holds for the quarter under audit.",
      makePublicationAuthority("certified", null),
      { calibrationProfile: highCautionProfile },
    );
    expect(r.confidencePosture).toBe("not_enough_signal");
    // Verdict-bearing signals must be dropped.
    expect(r.decisiveFactor).toBeUndefined();
    expect(r.falsifiability).toBeUndefined();
  });

  test("high-caution profile collapses qualified to honest_failure", () => {
    const r: PublicResponse = assemblePublicResponseUnflagged(
      qualifiedAssessment(),
      "Likely on track but verify the latest invoices.",
      makePublicationAuthority("certified", null),
      { calibrationProfile: highCautionProfile },
    );
    expect(r.confidencePosture).toBe("not_enough_signal");
  });

  test("stable profile is identical to no profile (no movement)", () => {
    const answer = "Reconcile the ledger today and lock the close on Friday.";
    const baseline = assemblePublicResponseUnflagged(strongAssessment(), answer, makePublicationAuthority("certified", null));
    const withStable = assemblePublicResponseUnflagged(
      strongAssessment(),
      answer,
      makePublicationAuthority("certified", null),
      { calibrationProfile: stableProfile },
    );
    expect(withStable).toEqual(baseline);
  });

  test("emits internal telemetry with context_key, signals, reason, and resulting posture", () => {
    const logs: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]) => {
      logs.push(args.map(String).join(" "));
    };
    try {
      const draft: PublicResponse = {
        confidencePosture: "strongly_supported",
        confidenceReason: "ok",
      };
      applyCalibrationToDraft(draft, strongAssessment(), highCautionProfile);
    } finally {
      console.log = original;
    }
    const line = logs.find(l => l.startsWith("[CALIBRATION]"));
    expect(line).toBeDefined();
    expect(line).toContain(`context_key=${highCautionProfile.contextKey}`);
    expect(line).toContain("applied=true");
    expect(line).toContain("reason=applied");
    expect(line).toContain("prior_posture=strongly_supported");
    expect(line).toContain("final_posture=not_enough_signal");
    expect(line).toContain("signals=[");
    expect(line).toMatch(/accuracy:|evidence_composition:|disagreement:|reversibility:/);
  });

  test("emits telemetry with skip reason when profile is sparse", () => {
    const logs: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]) => {
      logs.push(args.map(String).join(" "));
    };
    try {
      const draft: PublicResponse = {
        confidencePosture: "strongly_supported",
        confidenceReason: "ok",
      };
      applyCalibrationToDraft(draft, strongAssessment(), sparseProfile);
    } finally {
      console.log = original;
    }
    const line = logs.find(l => l.startsWith("[CALIBRATION]"));
    expect(line).toBeDefined();
    expect(line).toContain("applied=false");
    expect(line).toContain("reason=sparse_data");
    expect(line).toContain("final_posture=strongly_supported");
  });

  test("calibration does not mutate reasoning-bearing fields beyond gating/strength", () => {
    // Snapshot the assessment after the call to prove the input was not
    // mutated, and snapshot the answer text to prove reasoning content
    // is untouched. Calibration is allowed to drop the verdict-bearing
    // fields (`decisiveFactor`, `falsifiability`) and to lower
    // `confidencePosture` — nothing else.
    const assessment = strongAssessment();
    const assessmentBefore = JSON.parse(JSON.stringify(assessment));
    const answer = "Reconciliation holds for the quarter under audit.";
    const r = assemblePublicResponseUnflagged(
      assessment,
      answer,
      makePublicationAuthority("certified", null),
      { calibrationProfile: highCautionProfile },
    );
    expect(JSON.parse(JSON.stringify(assessment))).toEqual(assessmentBefore);
    expect(r.answer).toBe(answer);
    // Calibration may only touch posture (+ its derived reason text)
    // and the verdict-bearing decisiveFactor / falsifiability fields.
    // Reasoning content fields must be byte-identical to the baseline.
    const allowedToChange = new Set([
      "confidencePosture",
      "confidenceReason",
      "decisiveFactor",
      "falsifiability",
    ]);
    const baseline = assemblePublicResponseUnflagged(assessment, answer, makePublicationAuthority("certified", null));
    for (const k of Object.keys(baseline) as Array<keyof typeof baseline>) {
      if (allowedToChange.has(k as string)) continue;
      expect(r[k]).toEqual(baseline[k]);
    }
  });

  test("equivalent runs produce identical calibration decisions (determinism)", () => {
    const draftA: PublicResponse = {
      confidencePosture: "strongly_supported",
      confidenceReason: "ok",
    };
    const draftB: PublicResponse = {
      confidencePosture: "strongly_supported",
      confidenceReason: "ok",
    };
    const a = applyCalibrationToDraft(draftA, strongAssessment(), highCautionProfile);
    const b = applyCalibrationToDraft(draftB, strongAssessment(), highCautionProfile);
    expect(a).toEqual(b);
    expect(draftA).toEqual(draftB);
  });

  test("calibration never raises confidence on an honest_failure draft", () => {
    const draft: PublicResponse = {
      confidencePosture: "not_enough_signal",
      confidenceReason: "blocked",
    };
    const decision = applyCalibrationToDraft(
      draft,
      qualifiedAssessment(),
      stableProfile,
    );
    expect(decision.applied).toBe(false);
    expect(draft.confidencePosture).toBe("not_enough_signal");
  });
});
