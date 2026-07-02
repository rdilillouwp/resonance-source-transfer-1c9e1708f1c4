// Task #2233 step 4 — publication-truth gate for comparative verdicts.
// A withheld/failed publication outcome must never render a positive
// comparative verdict (PROTOCOL_WIN / TIE_OUTCOME_PROTOCOL_WIN_PROCESS)
// on any non-admin surface.
import { describe, it, expect } from "vitest";
import {
  gateObjectiveScoresForPublication,
  isPositiveComparativeVerdict,
} from "../../server/objective-scoring";

const baseScores = {
  verdict: "PROTOCOL_WIN",
  baseline: { outcome: 6.1 },
  protocol: { outcome: 8.4 },
  decisiveFactors: ["depth"],
};

describe("isPositiveComparativeVerdict", () => {
  it("flags PROTOCOL_WIN and the tie-with-process-win variant", () => {
    expect(isPositiveComparativeVerdict("PROTOCOL_WIN")).toBe(true);
    expect(isPositiveComparativeVerdict("TIE_OUTCOME_PROTOCOL_WIN_PROCESS")).toBe(true);
  });

  it("does not flag neutral/negative verdicts or non-strings", () => {
    expect(isPositiveComparativeVerdict("INCONCLUSIVE")).toBe(false);
    expect(isPositiveComparativeVerdict("BASELINE_WIN")).toBe(false);
    expect(isPositiveComparativeVerdict("TIE")).toBe(false);
    expect(isPositiveComparativeVerdict(null)).toBe(false);
    expect(isPositiveComparativeVerdict(undefined)).toBe(false);
  });
});

describe("gateObjectiveScoresForPublication", () => {
  it("replaces a positive verdict with INCONCLUSIVE for withheld outcomes", () => {
    const gated = gateObjectiveScoresForPublication(baseScores, "withheld");
    expect(gated.verdict).toBe("INCONCLUSIVE");
    // Non-verdict fields are preserved unchanged.
    expect(gated.baseline).toEqual(baseScores.baseline);
    expect(gated.protocol).toEqual(baseScores.protocol);
    expect(gated.decisiveFactors).toEqual(baseScores.decisiveFactors);
  });

  it("replaces a positive verdict with INCONCLUSIVE for failed outcomes", () => {
    const gated = gateObjectiveScoresForPublication(
      { ...baseScores, verdict: "TIE_OUTCOME_PROTOCOL_WIN_PROCESS" },
      "failed",
    );
    expect(gated.verdict).toBe("INCONCLUSIVE");
  });

  it("does not mutate the input object", () => {
    const input = { ...baseScores };
    gateObjectiveScoresForPublication(input, "withheld");
    expect(input.verdict).toBe("PROTOCOL_WIN");
  });

  it("passes published outcomes through untouched (same reference)", () => {
    expect(gateObjectiveScoresForPublication(baseScores, "certified")).toBe(baseScores);
    expect(gateObjectiveScoresForPublication(baseScores, "grounded_certified")).toBe(baseScores);
    expect(gateObjectiveScoresForPublication(baseScores, "advisory")).toBe(baseScores);
  });

  it("passes null/undefined publication states through (legacy sessions)", () => {
    expect(gateObjectiveScoresForPublication(baseScores, null)).toBe(baseScores);
    expect(gateObjectiveScoresForPublication(baseScores, undefined)).toBe(baseScores);
  });

  it("leaves non-positive verdicts untouched even for withheld/failed", () => {
    const inconclusive = { ...baseScores, verdict: "INCONCLUSIVE" };
    const baselineWin = { ...baseScores, verdict: "BASELINE_WIN" };
    expect(gateObjectiveScoresForPublication(inconclusive, "withheld")).toBe(inconclusive);
    expect(gateObjectiveScoresForPublication(baselineWin, "failed")).toBe(baselineWin);
  });
});
