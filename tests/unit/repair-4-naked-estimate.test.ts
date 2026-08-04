/**
 * tests/unit/repair-4-naked-estimate.test.ts
 *
 * Repair 4 — containsNakedEstimate: NAKED_PROBABILITY_VERB removed from solo loop.
 * "highly likely" / "very likely" alone must NOT block; only flags when BOTH a
 * probability verb AND an absolute-certainty phrase appear without a nearby label.
 *
 * 6 tests total.
 */

import { describe, it, expect } from "vitest";
import { containsNakedEstimate } from "../../server/lib/runtime/output/banned-language-filter";

describe("Repair 4 — containsNakedEstimate probability verb changes", () => {
  it("R4-01: 'highly likely' alone does NOT trigger a naked-estimate hit", () => {
    const result = containsNakedEstimate(
      "The proposal is highly likely to succeed given the team's track record.",
    );
    expect(result).toBeNull();
  });

  it("R4-02: 'very likely' alone does NOT trigger a naked-estimate hit", () => {
    const result = containsNakedEstimate(
      "Revenue growth is very likely to continue through next quarter.",
    );
    expect(result).toBeNull();
  });

  it("R4-03: 'near certain' without a co-occurring absolute-certainty phrase does NOT trigger", () => {
    // "near certain given the evidence" — probability verb only; no "certain to [verb]",
    // "guaranteed to", "definitely will", etc. in the same string.
    const result = containsNakedEstimate(
      "The outcome is near certain given the evidence presented in the report.",
    );
    expect(result).toBeNull();
  });

  it("R4-04: 'highly likely' combined with 'guaranteed to' and no nearby labels DOES trigger", () => {
    const result = containsNakedEstimate(
      "The strategy is highly likely to work and is guaranteed to deliver results.",
    );
    expect(result).not.toBeNull();
    expect(result?.match).toMatch(/highly likely/i);
  });

  it("R4-05: 'very likely' + 'definitely will' with no labels triggers; adding 'evidenced' nearby suppresses it", () => {
    const withLabel = containsNakedEstimate(
      "Revenue is very likely to grow and will definitely will increase — as evidenced by last quarter's results.",
    );
    expect(withLabel).toBeNull();

    const withoutLabel = containsNakedEstimate(
      "Revenue is very likely to grow and will definitely will increase next quarter.",
    );
    expect(withoutLabel).not.toBeNull();
  });

  it("R4-06: plain percentage without label still triggers (regression guard — non-probability patterns unchanged)", () => {
    const result = containsNakedEstimate(
      "There is a 73% chance of approval.",
    );
    expect(result).not.toBeNull();
    expect(result?.match).toMatch(/73\s?%/);
  });
});
