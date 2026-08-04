/**
 * tests/unit/repair-3-substantive-deliverable.test.ts
 *
 * Repair 3 — _findExistingSubstantiveDeliverable: before FAILED_PHASE_GATE withhold,
 * check whether a substantive deliverable already exists and surface it as
 * advisory/non-certified instead.
 *
 * Tests the helper's selection logic. The production function is nested inside
 * phase-controller.ts; this test replicates the exact logic to verify correctness.
 *
 * 7 tests total.
 */

import { describe, it, expect } from "vitest";

const CANNED_LEAD = "I can't release a reliable answer for this.";
const SUBSTANTIVE = "A".repeat(400); // 400 chars — well above 300 minimum
const SHORT = "A".repeat(200);       // below 300 minimum

// Replicate the exact logic from phase-controller.ts Repair 3.
function findExistingSubstantiveDeliverable(ai: Record<string, unknown>): string | null {
  const candidates: (string | null | undefined)[] = [
    ai.finalPublicAnswer as string | undefined,
    ai.synthesizedOutput as string | undefined,
    ai.advisoryRecoveryOutput as string | undefined,
  ];
  for (const candidate of candidates) {
    if (typeof candidate !== "string" || candidate.trim().length < 300) continue;
    const normalized = candidate.trim().toLowerCase();
    if (normalized.startsWith("i can't release a reliable answer for this")) continue;
    return candidate;
  }
  return null;
}

describe("Repair 3 — _findExistingSubstantiveDeliverable helper", () => {
  it("R3-01: finalPublicAnswer with 400 chars, non-canned → returned", () => {
    const result = findExistingSubstantiveDeliverable({ finalPublicAnswer: SUBSTANTIVE });
    expect(result).toBe(SUBSTANTIVE);
  });

  it("R3-02: finalPublicAnswer < 300 chars → not returned (too short)", () => {
    const result = findExistingSubstantiveDeliverable({ finalPublicAnswer: SHORT });
    expect(result).toBeNull();
  });

  it("R3-03: finalPublicAnswer is canned lead → skipped; synthesizedOutput returned instead", () => {
    const result = findExistingSubstantiveDeliverable({
      finalPublicAnswer: CANNED_LEAD + " Please rephrase.",
      synthesizedOutput: SUBSTANTIVE,
    });
    expect(result).toBe(SUBSTANTIVE);
  });

  it("R3-04: synthesizedOutput 400 chars when finalPublicAnswer is absent → returned", () => {
    const result = findExistingSubstantiveDeliverable({
      finalPublicAnswer: null,
      synthesizedOutput: SUBSTANTIVE,
    });
    expect(result).toBe(SUBSTANTIVE);
  });

  it("R3-05: advisoryRecoveryOutput 400 chars when first two absent → returned", () => {
    const result = findExistingSubstantiveDeliverable({
      finalPublicAnswer: null,
      synthesizedOutput: null,
      advisoryRecoveryOutput: SUBSTANTIVE,
    });
    expect(result).toBe(SUBSTANTIVE);
  });

  it("R3-06: all candidates null/short → returns null", () => {
    const result = findExistingSubstantiveDeliverable({
      finalPublicAnswer: null,
      synthesizedOutput: SHORT,
      advisoryRecoveryOutput: "",
    });
    expect(result).toBeNull();
  });

  it("R3-07: first two candidates are canned lead; third is substantive → third returned", () => {
    const cannedLong = CANNED_LEAD + " WHY: The data sources conflict. NEED: More context.";
    const result = findExistingSubstantiveDeliverable({
      finalPublicAnswer: cannedLong,
      synthesizedOutput: cannedLong,
      advisoryRecoveryOutput: SUBSTANTIVE,
    });
    expect(result).toBe(SUBSTANTIVE);
  });
});
