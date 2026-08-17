/**
 * Task #2308 — Auto-refund on no-answer delivery
 *
 * Unit tests for the refund-eligibility logic added to tryRefundStandardRun.
 *
 * tryRefundStandardRun is a closure inside a route handler IIFE and cannot be
 * unit-tested directly. These tests verify the three independently-testable
 * invariants that the change relies on:
 *
 *   I1 — isCannedNoUsableAnswerEnvelope correctly identifies the canned envelope.
 *   I2 — isCannedNoUsableAnswerEnvelope does NOT match real advisory answers.
 *   I3 — test/benchmark route_profile exclusion: canned body + excluded profile
 *         must NOT trigger the refund (mirrors startup orphan-sweep exclusion).
 *   I4 — Eligibility formula: passedCount===0 OR deliveredCannedEnvelope.
 *   I5 — refundTrigger label distinguishes "no_real_answer_delivered" from
 *         "no_phases_delivered" so audit logs remain distinguishable.
 *   I6 — null / empty synthesizedOutput is not a false-positive match.
 */

import { describe, it, expect } from "vitest";
import {
  isCannedNoUsableAnswerEnvelope,
  CANNED_NO_USABLE_ANSWER_LEAD,
} from "@shared/source-precedence";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

/** Minimal valid canned envelope — lead + WHY fragment. */
const CANNED_BODY_WHY =
  `${CANNED_NO_USABLE_ANSWER_LEAD}\n\nThe run did not produce a usable answer body. ` +
  `A successful re-run with a clearer framing may resolve this.`;

/** Minimal valid canned envelope — lead + NEED fragment. */
const CANNED_BODY_NEED =
  `${CANNED_NO_USABLE_ANSWER_LEAD}\n\nSuccessful re-run, or additional context ` +
  `from the user, would be required to generate a reliable output.`;

/** Real advisory output — long, substantive, NOT canned. */
const REAL_ADVISORY_BODY =
  "## Advisory\n\nBased on the evidence gathered across all phases, the " +
  "situation presents a mixed risk profile. The primary concern is the " +
  "concentration of credit exposure in three counterparties, two of which " +
  "carry sub-investment-grade ratings. Mitigants include the short duration " +
  "of the positions and the presence of netting agreements.\n\n" +
  "**Recommendation:** Reduce single-name exposure to each counterparty to " +
  "below 15 % of the portfolio notional within 60 days.";

// ---------------------------------------------------------------------------
// I1 — Canned-envelope detection: positive cases
// ---------------------------------------------------------------------------
describe("isCannedNoUsableAnswerEnvelope — positive detection (I1)", () => {
  it("detects the WHY-fragment variant of the canned envelope", () => {
    expect(isCannedNoUsableAnswerEnvelope(CANNED_BODY_WHY)).toBe(true);
  });

  it("detects the NEED-fragment variant of the canned envelope", () => {
    expect(isCannedNoUsableAnswerEnvelope(CANNED_BODY_NEED)).toBe(true);
  });

  it("detects the canned envelope with extra leading/trailing whitespace", () => {
    expect(isCannedNoUsableAnswerEnvelope(`  \n${CANNED_BODY_WHY}\n  `)).toBe(true);
  });

  it("detects the canned envelope with mixed casing in surrounding prose", () => {
    // The detector normalises to lowercase before comparing, so casing in
    // the surrounding prose must not block detection.
    const mixed =
      `${CANNED_NO_USABLE_ANSWER_LEAD}\n\nTHE RUN DID NOT PRODUCE A USABLE ANSWER BODY. ` +
      `A SUCCESSFUL RE-RUN MAY RESOLVE THIS.`;
    expect(isCannedNoUsableAnswerEnvelope(mixed)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// I2 — Canned-envelope detection: negative cases
// ---------------------------------------------------------------------------
describe("isCannedNoUsableAnswerEnvelope — no false positives (I2)", () => {
  it("does NOT match a real advisory answer", () => {
    expect(isCannedNoUsableAnswerEnvelope(REAL_ADVISORY_BODY)).toBe(false);
  });

  it("does NOT match a body that only contains the lead sentence (no fragment)", () => {
    expect(isCannedNoUsableAnswerEnvelope(CANNED_NO_USABLE_ANSWER_LEAD)).toBe(false);
  });

  it("does NOT match a body that mentions the topic without being the envelope", () => {
    const prose =
      "The run did not produce a usable answer body in the traditional sense, " +
      "but this advisory is still substantive and should be delivered.";
    expect(isCannedNoUsableAnswerEnvelope(prose)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// I3 — Test/benchmark profile exclusion
// ---------------------------------------------------------------------------
describe("test/benchmark route_profile exclusion (I3)", () => {
  /**
   * Mirror of the exclusion logic in tryRefundStandardRun:
   *
   *   const isTestBenchmarkRun = ["sequential_test", "test_mode"].includes(
   *     (currentSessSnap?.routeProfile as string) ?? "",
   *   );
   *   const deliveredCannedEnvelope =
   *     !isTestBenchmarkRun && isCannedNoUsableAnswerEnvelope(synthesizedOutput);
   */
  function computeDeliveredCannedEnvelope(
    synthesizedOutput: string | null | undefined,
    routeProfile: string | null | undefined,
  ): boolean {
    const isTestBenchmarkRun = ["sequential_test", "test_mode"].includes(
      (routeProfile as string) ?? "",
    );
    return !isTestBenchmarkRun && isCannedNoUsableAnswerEnvelope(synthesizedOutput ?? null);
  }

  it("returns true for a normal session with canned output", () => {
    expect(computeDeliveredCannedEnvelope(CANNED_BODY_WHY, "general")).toBe(true);
  });

  it("returns false for sequential_test route_profile even with canned output", () => {
    expect(computeDeliveredCannedEnvelope(CANNED_BODY_WHY, "sequential_test")).toBe(false);
  });

  it("returns false for test_mode route_profile even with canned output", () => {
    expect(computeDeliveredCannedEnvelope(CANNED_BODY_WHY, "test_mode")).toBe(false);
  });

  it("returns false for a decision_route with real advisory output", () => {
    expect(computeDeliveredCannedEnvelope(REAL_ADVISORY_BODY, "decision_generic")).toBe(false);
  });

  it("returns false for null synthesizedOutput", () => {
    expect(computeDeliveredCannedEnvelope(null, "general")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// I4 — Eligibility formula
// ---------------------------------------------------------------------------
describe("refundEligible = passedCount===0 || deliveredCannedEnvelope (I4)", () => {
  function refundEligible(passedCount: number, deliveredCannedEnvelope: boolean): boolean {
    return passedCount === 0 || deliveredCannedEnvelope;
  }

  it("eligible when passedCount=0 and no canned delivery", () => {
    expect(refundEligible(0, false)).toBe(true);
  });

  it("eligible when passedCount=0 and canned delivery (redundant, still true)", () => {
    expect(refundEligible(0, true)).toBe(true);
  });

  it("eligible when passedCount>0 but canned delivery (the new case)", () => {
    expect(refundEligible(5, true)).toBe(true);
  });

  it("NOT eligible when passedCount>0 and no canned delivery", () => {
    expect(refundEligible(5, false)).toBe(false);
  });

  it("NOT eligible when passedCount=1 and no canned delivery", () => {
    expect(refundEligible(1, false)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// I5 — refundTrigger label
// ---------------------------------------------------------------------------
describe("refundTrigger label distinguishes canned-delivery from zero-phases (I5)", () => {
  function computeRefundTrigger(deliveredCannedEnvelope: boolean): string {
    return deliveredCannedEnvelope ? "no_real_answer_delivered" : "no_phases_delivered";
  }

  it('returns "no_real_answer_delivered" when the canned envelope was delivered', () => {
    expect(computeRefundTrigger(true)).toBe("no_real_answer_delivered");
  });

  it('returns "no_phases_delivered" when refund is due to zero passed phases', () => {
    expect(computeRefundTrigger(false)).toBe("no_phases_delivered");
  });

  it("trigger labels are distinct strings", () => {
    expect(computeRefundTrigger(true)).not.toBe(computeRefundTrigger(false));
  });
});

// ---------------------------------------------------------------------------
// I6 — Null / empty synthesizedOutput is not a false positive
// ---------------------------------------------------------------------------
describe("null / empty synthesizedOutput never false-positives (I6)", () => {
  it("returns false for null", () => {
    expect(isCannedNoUsableAnswerEnvelope(null)).toBe(false);
  });

  it("returns false for undefined", () => {
    expect(isCannedNoUsableAnswerEnvelope(undefined)).toBe(false);
  });

  it("returns false for empty string", () => {
    expect(isCannedNoUsableAnswerEnvelope("")).toBe(false);
  });

  it("returns false for whitespace-only string", () => {
    expect(isCannedNoUsableAnswerEnvelope("   \n\t  ")).toBe(false);
  });
});
