/**
 * Unit tests for Task #967 — Adaptive Decision Calibration contract.
 *
 * Coverage:
 *   - deriveContextKey: deterministic, stable buckets, sanitized decision type
 *   - bucketEvidenceComposition: thresholds enforced
 *   - deriveCalibrationApplication:
 *       * sparse-data skip
 *       * no-movement skip
 *       * never raises confidence
 *       * cap downgrades posture deterministically
 *       * tightens downgrade for irreversible contexts at moderate caution
 *       * weakens decision strength on apply
 *   - applyResolvedRunToProfile: incremental aggregation math holds, and the
 *     dominant reversibility class is the most-cautious observed.
 */

import { describe, test, expect } from "vitest";
import {
  bucketEvidenceComposition,
  deriveContextKey,
  deriveCalibrationApplication,
  applyResolvedRunToProfile,
  CALIBRATION_MIN_SAMPLES,
  type CalibrationProfileSnapshot,
} from "../../shared/calibration-contract";

const baseProfile = (over: Partial<CalibrationProfileSnapshot> = {}): CalibrationProfileSnapshot => ({
  contextKey: "v1|generic|mixed|reversible",
  totalRuns: 20,
  resolvedRuns: 20,
  heldRate: 0.7,
  falsifiedRate: 0.1,
  disagreementRate: 0.2,
  avgVerifiedRatio: 0.5,
  avgAssumptionsRatio: 0.3,
  avgInferredRatio: 0.2,
  avgReversibilityClass: "reversible",
  ...over,
});

describe("calibration: context key derivation", () => {
  test("same inputs produce the same key", () => {
    const k1 = deriveContextKey({
      decisionType: "research_planning",
      evidence: { verified: 0.7, assumptions: 0.2, inferred: 0.1 },
      reversibility: "costly_to_reverse",
    });
    const k2 = deriveContextKey({
      decisionType: "research_planning",
      evidence: { verified: 0.7, assumptions: 0.2, inferred: 0.1 },
      reversibility: "costly_to_reverse",
    });
    expect(k1).toBe(k2);
  });

  test("decision type is sanitized and lowercased", () => {
    const key = deriveContextKey({
      decisionType: "  Research/Plan  ",
      evidence: { verified: 0.7, assumptions: 0.2, inferred: 0.1 },
      reversibility: "reversible",
    });
    expect(key).toMatch(/^v1\|research_plan\|verified_heavy\|reversible$/);
  });

  test("missing decision type collapses to 'unknown'", () => {
    const key = deriveContextKey({
      decisionType: null,
      evidence: null,
      reversibility: null,
    });
    expect(key).toContain("|unknown|");
  });
});

describe("calibration: evidence-composition buckets", () => {
  test("verified-heavy at v ≥ 0.6", () => {
    expect(bucketEvidenceComposition({ verified: 0.6, assumptions: 0.2, inferred: 0.2 }))
      .toBe("verified_heavy");
  });
  test("inferred-heavy at i ≥ 0.5 with low verified", () => {
    expect(bucketEvidenceComposition({ verified: 0.1, assumptions: 0.2, inferred: 0.7 }))
      .toBe("inferred_heavy");
  });
  test("assumption-heavy at a ≥ 0.5", () => {
    expect(bucketEvidenceComposition({ verified: 0.2, assumptions: 0.6, inferred: 0.2 }))
      .toBe("assumption_heavy");
  });
  test("mixed otherwise", () => {
    expect(bucketEvidenceComposition({ verified: 0.4, assumptions: 0.3, inferred: 0.3 }))
      .toBe("mixed");
  });
});

describe("calibration: deriveCalibrationApplication", () => {
  test("sparse data → no-op, reason=sparse_data", () => {
    const profile = baseProfile({ resolvedRuns: CALIBRATION_MIN_SAMPLES - 1 });
    const out = deriveCalibrationApplication(
      profile,
      { evidence: null, reversibility: "reversible", hasMaterialDisagreement: false },
      "strongly_supported",
    );
    expect(out.applied).toBe(false);
    expect(out.reason).toBe("sparse_data");
  });

  test("null profile → no-op", () => {
    const out = deriveCalibrationApplication(
      null,
      { evidence: null, reversibility: "reversible", hasMaterialDisagreement: false },
      "strongly_supported",
    );
    expect(out.applied).toBe(false);
    expect(out.reason).toBe("sparse_data");
  });

  test("stable profile + reversible context → no movement", () => {
    const profile = baseProfile({
      heldRate: 0.8, falsifiedRate: 0.05, disagreementRate: 0.1,
      avgVerifiedRatio: 0.7, avgReversibilityClass: "reversible",
    });
    const out = deriveCalibrationApplication(
      profile,
      { evidence: { verified: 0.7, assumptions: 0.2, inferred: 0.1 },
        reversibility: "reversible", hasMaterialDisagreement: false },
      "strongly_supported",
    );
    expect(out.applied).toBe(false);
    expect(out.reason).toBe("no_movement");
  });

  test("low accuracy + irreversible → caps to not_enough_signal and tightens", () => {
    const profile = baseProfile({
      heldRate: 0.3, falsifiedRate: 0.4, disagreementRate: 0.6,
      avgVerifiedRatio: 0.2, avgReversibilityClass: "irreversible",
    });
    const out = deriveCalibrationApplication(
      profile,
      { evidence: { verified: 0.2, assumptions: 0.4, inferred: 0.4 },
        reversibility: "irreversible", hasMaterialDisagreement: true },
      "strongly_supported",
    );
    expect(out.applied).toBe(true);
    expect(out.postureCap).toBe("not_enough_signal");
    expect(out.weakenDecisionStrength).toBe(true);
    expect(out.tightenDowngrade).toBe(true);
  });

  test("moderate caution caps to useful_but_conditional", () => {
    const profile = baseProfile({
      heldRate: 0.35, falsifiedRate: 0.1, disagreementRate: 0.2,
      avgVerifiedRatio: 0.4, avgReversibilityClass: "reversible",
    });
    const out = deriveCalibrationApplication(
      profile,
      { evidence: { verified: 0.5, assumptions: 0.3, inferred: 0.2 },
        reversibility: "reversible", hasMaterialDisagreement: false },
      "strongly_supported",
    );
    expect(out.applied).toBe(true);
    expect(out.postureCap).toBe("useful_but_conditional");
    // No reversibility cautious vote → tighten not forced.
    expect(out.tightenDowngrade).toBe(false);
  });

  test("noisy signals: cautious vote alongside ≥2 bullish votes → noisy_signals skip", () => {
    // Profile: high held + low falsified (accuracy bullish), low disagreement
    // (disagreement bullish), reversible context (reversibility bullish), but
    // very low verified evidence (evidence cautious). The four-signal disagreement
    // means the profile is internally inconsistent — must skip cleanly.
    const profile = baseProfile({
      heldRate: 0.9, falsifiedRate: 0.02, disagreementRate: 0.05,
      avgVerifiedRatio: 0.1, avgReversibilityClass: "reversible",
    });
    const out = deriveCalibrationApplication(
      profile,
      { evidence: { verified: 0.1, assumptions: 0.5, inferred: 0.4 },
        reversibility: "reversible", hasMaterialDisagreement: false },
      "strongly_supported",
    );
    expect(out.applied).toBe(false);
    expect(out.reason).toBe("noisy_signals");
    expect(out.postureCap).toBeNull();
    expect(out.signals.filter(s => s.direction === "bullish").length).toBeGreaterThanOrEqual(2);
    expect(out.signals.some(s => s.direction === "cautious")).toBe(true);
  });

  test("never raises confidence: cap == draft posture → no-op", () => {
    const profile = baseProfile({
      heldRate: 0.2, falsifiedRate: 0.4, avgReversibilityClass: "irreversible",
    });
    const out = deriveCalibrationApplication(
      profile,
      { evidence: null, reversibility: "irreversible", hasMaterialDisagreement: false },
      "not_enough_signal",
    );
    expect(out.applied).toBe(false);
    expect(out.reason).toBe("would_increase_confidence");
  });
});

describe("calibration: applyResolvedRunToProfile", () => {
  test("first HELD run produces held_rate=1, single-sample averages", () => {
    const empty = baseProfile({
      totalRuns: 0, resolvedRuns: 0, heldRate: 0, falsifiedRate: 0,
      disagreementRate: 0, avgVerifiedRatio: 0, avgAssumptionsRatio: 0,
      avgInferredRatio: 0, avgReversibilityClass: null,
    });
    const next = applyResolvedRunToProfile(empty, {
      resolvedStatus: "HELD",
      hadMaterialDisagreement: false,
      evidence: { verified: 0.6, assumptions: 0.2, inferred: 0.2 },
      reversibility: "reversible",
    });
    expect(next.resolvedRuns).toBe(1);
    expect(next.heldRate).toBeCloseTo(1, 5);
    expect(next.avgVerifiedRatio).toBeCloseTo(0.6, 5);
    expect(next.avgReversibilityClass).toBe("reversible");
  });

  test("FALSIFIED run lowers held_rate, raises falsified_rate", () => {
    const prior = baseProfile({
      resolvedRuns: 1, heldRate: 1, falsifiedRate: 0,
    });
    const next = applyResolvedRunToProfile(prior, {
      resolvedStatus: "FALSIFIED",
      hadMaterialDisagreement: true,
      evidence: { verified: 0.1, assumptions: 0.5, inferred: 0.4 },
      reversibility: "irreversible",
    });
    expect(next.resolvedRuns).toBe(2);
    expect(next.heldRate).toBeCloseTo(0.5, 5);
    expect(next.falsifiedRate).toBeCloseTo(0.5, 5);
    expect(next.disagreementRate).toBeCloseTo(0.5, 5);
    // Most-cautious reversibility wins.
    expect(next.avgReversibilityClass).toBe("irreversible");
  });

  test("once an irreversible run is observed it persists across reversible follow-ups", () => {
    const prior = baseProfile({
      resolvedRuns: 1, heldRate: 0, falsifiedRate: 1,
      avgReversibilityClass: "irreversible",
    });
    const next = applyResolvedRunToProfile(prior, {
      resolvedStatus: "HELD",
      hadMaterialDisagreement: false,
      evidence: { verified: 0.9, assumptions: 0.05, inferred: 0.05 },
      reversibility: "reversible",
    });
    expect(next.avgReversibilityClass).toBe("irreversible");
  });
});
