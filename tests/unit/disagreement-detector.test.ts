/**
 * Unit tests for the disagreement detector (task #964).
 *
 * Covers:
 *  - rare-signal rule (suppress on every non-material case)
 *  - dominance threshold (confidence gap)
 *  - decisive-factor dominance
 *  - decision-distinctness check
 *  - resolution-clarity guard (vague phrasings rejected)
 *  - banned-language sanitization (strip → suppress, not partial render)
 *  - decision-clarity guard against the published final answer
 *  - surfacing-rate telemetry counter
 */

import { describe, test, expect, beforeEach } from "vitest";
import {
  detectMaterialDisagreement,
  validateResolutionClarity,
  sanitizeDisagreementRecord,
  decisionsAreDistinct,
  getDisagreementSurfacingRate,
  __resetDisagreementTelemetryForTests,
  DISAGREEMENT_CONFIG,
} from "../../server/lib/runtime/output/disagreement-detector";
import type { DisagreementCandidate, DisagreementRecord } from "@shared/canonical-types";

const A_DEC = "Renegotiate scope within three days.";
const A_RES = "Preserves optionality; cheap to attempt; failure mode is bounded.";
const B_DEC = "Walk away from the engagement now.";
const B_RES = "Frees the team to pursue replacement revenue immediately.";

const RESOLUTION_OK =
  "Choose Path A because it is the more reversible move — Path B cannot be undone once the client is told. Reversibility is the decisive factor here.";

function cand(overrides: Partial<DisagreementCandidate> = {}): DisagreementCandidate {
  return {
    decision: A_DEC,
    reasoning: A_RES,
    confidence: 0.6,
    passesValidation: true,
    decisiveFactor: null,
    ...overrides,
  };
}

beforeEach(() => __resetDisagreementTelemetryForTests());

describe("decisionsAreDistinct", () => {
  test("paraphrases are NOT distinct", () => {
    expect(decisionsAreDistinct("Renegotiate scope within three days.", "Renegotiate scope within three days.")).toBe(false);
  });
  test("different actions ARE distinct", () => {
    expect(decisionsAreDistinct(A_DEC, B_DEC)).toBe(true);
  });
});

describe("validateResolutionClarity", () => {
  test("rejects empty resolution", () => {
    const r = validateResolutionClarity("", "risk");
    expect(r.ok).toBe(false);
  });
  test("rejects vague 'stronger' phrasing", () => {
    const r = validateResolutionClarity(
      "Path A is stronger and feels right for this risk profile.",
      "risk",
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("vague_resolution");
  });
  test("rejects 'more compelling'", () => {
    const r = validateResolutionClarity(
      "Path A is more compelling than Path B given the timing window.",
      "timing",
    );
    expect(r.ok).toBe(false);
  });
  test("rejects 'better overall'", () => {
    const r = validateResolutionClarity(
      "Path A is better overall when you weigh the cost.",
      "cost",
    );
    expect(r.ok).toBe(false);
  });
  test("rejects when decisive factor is not named in resolution", () => {
    const r = validateResolutionClarity(
      "Choose Path A because the team is more comfortable with that direction in general.",
      "reversibility",
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("unnamed_decisive_factor");
  });
  test("accepts a clear resolution naming the factor", () => {
    expect(validateResolutionClarity(RESOLUTION_OK, "reversibility").ok).toBe(true);
  });
  test("rejects when no decisive factor is supplied", () => {
    expect(validateResolutionClarity(RESOLUTION_OK, null).ok).toBe(false);
  });
});

describe("sanitizeDisagreementRecord", () => {
  const base: DisagreementRecord = {
    pathA: { decision: A_DEC, reasoning: A_RES },
    pathB: { decision: B_DEC, reasoning: B_RES },
    resolution: RESOLUTION_OK,
    decisiveFactor: "reversibility",
  };
  test("passes a clean record through", () => {
    expect(sanitizeDisagreementRecord(base)).not.toBeNull();
  });
  test("strips entire record on banned phrase", () => {
    expect(
      sanitizeDisagreementRecord({
        ...base,
        resolution: "Choose Path A — performance is guaranteed under reversibility constraints.",
      }),
    ).toBeNull();
  });
  test("strips entire record on internal token leak", () => {
    expect(
      sanitizeDisagreementRecord({
        ...base,
        pathA: { ...base.pathA, reasoning: "ECPE flagged this as the safer path on reversibility." },
      }),
    ).toBeNull();
  });
  test("strips entire record on naked percentage", () => {
    expect(
      sanitizeDisagreementRecord({
        ...base,
        pathB: { ...base.pathB, reasoning: "Walking has a 70% chance of working out for the team." },
      }),
    ).toBeNull();
  });
});

describe("detectMaterialDisagreement — rare-signal suppression", () => {
  test("suppresses when no candidates supplied", () => {
    const r = detectMaterialDisagreement({ candidates: null });
    expect(r.record).toBeNull();
    expect(r.suppressed).toBe("no_candidates");
  });
  test("suppresses on wrong candidate count", () => {
    const r = detectMaterialDisagreement({ candidates: [cand()], resolution: RESOLUTION_OK, decisiveFactor: "reversibility" });
    expect(r.suppressed).toBe("wrong_candidate_count");
  });
  test("suppresses when either candidate fails validation", () => {
    const r = detectMaterialDisagreement({
      candidates: [cand(), cand({ decision: B_DEC, reasoning: B_RES, passesValidation: false })],
      resolution: RESOLUTION_OK,
      decisiveFactor: "reversibility",
    });
    expect(r.suppressed).toBe("validation_failed");
  });
  test("suppresses when decisions are paraphrases", () => {
    const r = detectMaterialDisagreement({
      candidates: [cand(), cand({ decision: A_DEC, reasoning: "Other reasoning text." })],
      resolution: RESOLUTION_OK,
      decisiveFactor: "reversibility",
    });
    expect(r.suppressed).toBe("decisions_not_distinct");
  });
  test("suppresses when either candidate is below MIN_CONFIDENCE", () => {
    const r = detectMaterialDisagreement({
      candidates: [
        cand({ confidence: DISAGREEMENT_CONFIG.MIN_CONFIDENCE - 0.05 }),
        cand({ decision: B_DEC, reasoning: B_RES, confidence: 0.7 }),
      ],
      resolution: RESOLUTION_OK,
      decisiveFactor: "reversibility",
    });
    expect(r.suppressed).toBe("below_min_confidence");
  });
  test("suppresses when one candidate dominates by confidence gap", () => {
    const r = detectMaterialDisagreement({
      candidates: [
        cand({ confidence: 0.85 }),
        cand({ decision: B_DEC, reasoning: B_RES, confidence: 0.5 }),
      ],
      resolution: RESOLUTION_OK,
      decisiveFactor: "reversibility",
    });
    expect(r.suppressed).toBe("dominant_by_confidence");
  });
  test("suppresses when only one candidate names a decisive factor", () => {
    const r = detectMaterialDisagreement({
      candidates: [
        cand({ decisiveFactor: "reversibility" }),
        cand({ decision: B_DEC, reasoning: B_RES, decisiveFactor: null }),
      ],
      resolution: RESOLUTION_OK,
      decisiveFactor: "reversibility",
    });
    expect(r.suppressed).toBe("dominant_by_factor");
  });
  test("suppresses when both candidates agree on the same decisive factor", () => {
    const r = detectMaterialDisagreement({
      candidates: [
        cand({ decisiveFactor: "risk" }),
        cand({ decision: B_DEC, reasoning: B_RES, decisiveFactor: "risk" }),
      ],
      resolution: RESOLUTION_OK,
      decisiveFactor: "reversibility",
    });
    expect(r.suppressed).toBe("dominant_by_factor");
  });
  test("suppresses on vague resolution (downgrades via clarity guard)", () => {
    const r = detectMaterialDisagreement({
      candidates: [cand(), cand({ decision: B_DEC, reasoning: B_RES })],
      resolution: "Path A is stronger and seems like the right call here.",
      decisiveFactor: "reversibility",
    });
    expect(r.suppressed).toBe("vague_resolution");
  });
  test("suppresses on missing resolution", () => {
    const r = detectMaterialDisagreement({
      candidates: [cand(), cand({ decision: B_DEC, reasoning: B_RES })],
      resolution: null,
      decisiveFactor: "reversibility",
    });
    expect(r.suppressed).toBe("missing_resolution");
  });
  test("suppresses on unnamed decisive factor", () => {
    const r = detectMaterialDisagreement({
      candidates: [cand(), cand({ decision: B_DEC, reasoning: B_RES })],
      resolution:
        "Choose Path A because it preserves the team's operational rhythm. The other path is fine but this one fits better right now.",
      decisiveFactor: "reversibility",
    });
    expect(r.suppressed).toBe("unnamed_decisive_factor");
  });
  test("suppresses when sanitization would strip required content", () => {
    const r = detectMaterialDisagreement({
      candidates: [
        cand({ reasoning: "Performance is guaranteed for reversibility on this path." }),
        cand({ decision: B_DEC, reasoning: B_RES }),
      ],
      resolution: RESOLUTION_OK,
      decisiveFactor: "reversibility",
    });
    expect(r.suppressed).toBe("sanitization_stripped_content");
  });
  test("suppresses on decision-clarity guard when answer matches neither path", () => {
    const r = detectMaterialDisagreement({
      candidates: [cand(), cand({ decision: B_DEC, reasoning: B_RES })],
      resolution: RESOLUTION_OK,
      decisiveFactor: "reversibility",
      finalAnswer: "Restructure the entire engagement model from scratch over the next quarter.",
    });
    expect(r.suppressed).toBe("decision_clarity_guard");
  });
});

describe("detectMaterialDisagreement — material disagreement surfaces", () => {
  test("returns a sanitized record when all rules are satisfied", () => {
    const r = detectMaterialDisagreement({
      candidates: [
        cand({ confidence: 0.62 }),
        cand({ decision: B_DEC, reasoning: B_RES, confidence: 0.55 }),
      ],
      resolution: RESOLUTION_OK,
      decisiveFactor: "reversibility",
      finalAnswer: "Renegotiate scope within three days, then revisit.",
    });
    expect(r.suppressed).toBeNull();
    expect(r.record).not.toBeNull();
    expect(r.record!.decisiveFactor).toBe("reversibility");
    expect(r.record!.pathA.decision).toBe(A_DEC);
    expect(r.record!.pathB.decision).toBe(B_DEC);
  });
});

describe("surfacing-rate telemetry", () => {
  test("counts both surfacings and suppressions", () => {
    detectMaterialDisagreement({ candidates: null });
    detectMaterialDisagreement({
      candidates: [
        cand({ confidence: 0.62 }),
        cand({ decision: B_DEC, reasoning: B_RES, confidence: 0.55 }),
      ],
      resolution: RESOLUTION_OK,
      decisiveFactor: "reversibility",
      finalAnswer: "Renegotiate scope within three days.",
    });
    const m = getDisagreementSurfacingRate();
    expect(m.evaluations).toBe(2);
    expect(m.surfaced).toBe(1);
    expect(m.rate).toBe(0.5);
  });
});
