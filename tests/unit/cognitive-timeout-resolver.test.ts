// Task #1353 — Unit tests for the COGNITIVE_TIMEOUT_MS resolution helpers.
//
// Guards against two accidental regressions:
//   (1) someone replacing the step-table with a constant;
//   (2) someone replacing the linear-interpolation formula with a constant.
//
// Tests cover: boundary values, interior values, and the 120s cap for very
// large documents. The formulas are defined in:
//   server/lib/runtime/cognitive-timeout-resolver.ts

import { describe, expect, it } from "vitest";
import {
  resolveCognitiveTimeoutFromInputLength,
  resolveCognitiveTimeoutFromDocumentCharCount,
} from "../../server/lib/runtime/cognitive-timeout-resolver";

// ---------------------------------------------------------------------------
// No-attachment path: step table keyed on userInput char count
// ---------------------------------------------------------------------------

describe("resolveCognitiveTimeoutFromInputLength — step table", () => {
  it("returns 45 000 ms for an empty input", () => {
    expect(resolveCognitiveTimeoutFromInputLength(0)).toBe(45_000);
  });

  it("returns 45 000 ms just below the 5k threshold", () => {
    expect(resolveCognitiveTimeoutFromInputLength(4_999)).toBe(45_000);
  });

  it("returns 60 000 ms at exactly 5 000 chars", () => {
    expect(resolveCognitiveTimeoutFromInputLength(5_000)).toBe(60_000);
  });

  it("returns 60 000 ms between 5k and 10k chars", () => {
    expect(resolveCognitiveTimeoutFromInputLength(7_500)).toBe(60_000);
  });

  it("returns 60 000 ms just below the 10k threshold", () => {
    expect(resolveCognitiveTimeoutFromInputLength(9_999)).toBe(60_000);
  });

  it("returns 90 000 ms at exactly 10 000 chars", () => {
    expect(resolveCognitiveTimeoutFromInputLength(10_000)).toBe(90_000);
  });

  it("returns 90 000 ms between 10k and 20k chars", () => {
    expect(resolveCognitiveTimeoutFromInputLength(15_000)).toBe(90_000);
  });

  it("returns 90 000 ms just below the 20k threshold", () => {
    expect(resolveCognitiveTimeoutFromInputLength(19_999)).toBe(90_000);
  });

  it("returns 120 000 ms at exactly 20 000 chars", () => {
    expect(resolveCognitiveTimeoutFromInputLength(20_000)).toBe(120_000);
  });

  it("returns 120 000 ms well above 20k chars", () => {
    expect(resolveCognitiveTimeoutFromInputLength(100_000)).toBe(120_000);
  });
});

// ---------------------------------------------------------------------------
// Attachment path: anchored linear interpolation on document char count
// ---------------------------------------------------------------------------

describe("resolveCognitiveTimeoutFromDocumentCharCount — linear interpolation", () => {
  it("returns 25 000 ms at the floor (0 chars)", () => {
    expect(resolveCognitiveTimeoutFromDocumentCharCount(0)).toBe(25_000);
  });

  it("returns 25 000 ms at exactly 5 000 chars (floor boundary)", () => {
    expect(resolveCognitiveTimeoutFromDocumentCharCount(5_000)).toBe(25_000);
  });

  it("returns a value > 25 000 ms just above the floor", () => {
    const result = resolveCognitiveTimeoutFromDocumentCharCount(5_001);
    expect(result).toBeGreaterThan(25_000);
  });

  it("returns ~57 500 ms at the midpoint (17 500 chars)", () => {
    // 25 000 + ((17500-5000)/25000) * 65000 = 25000 + 0.5 * 65000 = 57500
    expect(resolveCognitiveTimeoutFromDocumentCharCount(17_500)).toBe(57_500);
  });

  it("returns 90 000 ms at the anchor ceiling (30 000 chars)", () => {
    // 25000 + ((30000-5000)/25000) * 65000 = 25000 + 1.0 * 65000 = 90000
    expect(resolveCognitiveTimeoutFromDocumentCharCount(30_000)).toBe(90_000);
  });

  it("caps at 120 000 ms for very large documents (≥ ~50 385 chars)", () => {
    // Cap fires when scaled > 120 000:
    // 120000 = 25000 + ((x-5000)/25000) * 65000 → x ≈ 50384
    expect(resolveCognitiveTimeoutFromDocumentCharCount(60_000)).toBe(120_000);
    expect(resolveCognitiveTimeoutFromDocumentCharCount(200_000)).toBe(120_000);
  });

  it("returns a value strictly between 25k and 90k for an intermediate doc (15k chars)", () => {
    const result = resolveCognitiveTimeoutFromDocumentCharCount(15_000);
    expect(result).toBeGreaterThan(25_000);
    expect(result).toBeLessThan(90_000);
  });

  it("is monotonically non-decreasing across the interpolation range", () => {
    const checkpoints = [0, 5_000, 10_000, 17_500, 25_000, 30_000, 45_000, 100_000];
    for (let i = 1; i < checkpoints.length; i++) {
      const prev = resolveCognitiveTimeoutFromDocumentCharCount(checkpoints[i - 1]);
      const curr = resolveCognitiveTimeoutFromDocumentCharCount(checkpoints[i]);
      expect(curr).toBeGreaterThanOrEqual(prev);
    }
  });
});
