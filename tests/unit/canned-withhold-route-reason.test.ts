/**
 * Task #2508 — Regression tests for the canned-withhold routeFamilyUnavailableReason stamp.
 *
 * Bug summary: when a session's synthesizedOutput is the canned "no usable answer"
 * envelope, computeFinalizationGate nulls it (preventing BREACH_OUTPUT_COLLAPSE).
 * But if the session also has no routeFamily (common for sessions terminated before
 * route classification finalizes), the TERMINALIZATION_GUARD in
 * persistCanonicalTerminalState sees both routeFamily=null and
 * routeFamilyUnavailableReason=null on the NEXT pass and overrides the session to
 * failed/failed instead of withheld/advisory.
 *
 * Fix: stamp routeFamilyUnavailableReason: "canned_withhold_exit" at the canned-null
 * site so the TERMINALIZATION_GUARD is satisfied on the next pass.
 *
 * These tests verify:
 *   T1. isCannedNoUsableAnswerEnvelope correctly detects the canned envelope.
 *   T2. The TERMINALIZATION_GUARD logic is satisfied by a non-empty
 *       routeFamilyUnavailableReason (any value, including "canned_withhold_exit").
 *   T3. The guard fires (routeFamily effectively missing) when BOTH routeFamily and
 *       routeFamilyUnavailableReason are absent — confirming the pre-fix failure mode.
 *   T4. The guard does NOT fire when routeFamilyUnavailableReason is "canned_withhold_exit"
 *       even when routeFamily and lockedRouteFamily are absent.
 */

import { describe, it, expect } from "vitest";
import {
  isCannedNoUsableAnswerEnvelope,
  CANNED_NO_USABLE_ANSWER_LEAD,
} from "../../shared/source-precedence";

// ─── T1: canned envelope detection ──────────────────────────────────────────

describe("isCannedNoUsableAnswerEnvelope — canned-withhold detection (Task #2508)", () => {
  const WHY_FRAGMENT   = "the run did not produce a usable answer body";
  const NEED_FRAGMENT  = "successful re-run, or additional context";

  function cannedBody(extra = WHY_FRAGMENT): string {
    return `${CANNED_NO_USABLE_ANSWER_LEAD} This is because ${extra}.`;
  }

  it("detects the canonical canned envelope (why fragment)", () => {
    expect(isCannedNoUsableAnswerEnvelope(cannedBody(WHY_FRAGMENT))).toBe(true);
  });

  it("detects the canonical canned envelope (need fragment)", () => {
    expect(isCannedNoUsableAnswerEnvelope(cannedBody(NEED_FRAGMENT))).toBe(true);
  });

  it("rejects a normal answer body that starts with different text", () => {
    expect(isCannedNoUsableAnswerEnvelope("Here is a substantive answer about your topic.")).toBe(false);
  });

  it("rejects null / empty input", () => {
    expect(isCannedNoUsableAnswerEnvelope(null)).toBe(false);
    expect(isCannedNoUsableAnswerEnvelope("")).toBe(false);
    expect(isCannedNoUsableAnswerEnvelope(undefined)).toBe(false);
  });

  it("rejects a body with the correct lead but missing both structural fragments", () => {
    // Only the lead — not a full canned envelope without at least one structural fragment.
    expect(isCannedNoUsableAnswerEnvelope(CANNED_NO_USABLE_ANSWER_LEAD)).toBe(false);
  });
});

// ─── T2 / T3 / T4: TERMINALIZATION_GUARD boolean logic ───────────────────────
//
// The guard computes:
//
//   _guardRouteFamilyUnavailableReason =
//     typeof ai.routeFamilyUnavailableReason === "string" &&
//     ai.routeFamilyUnavailableReason.length > 0;
//
//   _routeFamilyEffectivelyMissing =
//     !_guardRouteFamily &&
//     !_guardRouteFamilyUnavailableReason &&
//     !_guardSynthSucceeded;
//
// We replicate this logic as a pure function so we can test it without a DB.

function guardState(ai: Record<string, unknown>, session: { routeFamily?: string | null } = {}): {
  routeFamilyEffectivelyMissing: boolean;
  routeFamilyUnavailableReasonSatisfied: boolean;
} {
  const routeFamily =
    (ai.routeFamily ?? ai.lockedRouteFamily ?? session.routeFamily ?? null) as string | null;

  const routeFamilyUnavailableReasonSatisfied =
    typeof ai.routeFamilyUnavailableReason === "string" &&
    (ai.routeFamilyUnavailableReason as string).length > 0;

  // synthesisStatus="succeeded" + synthesisMs present is the implicit exemption
  const guardSynthSucceeded =
    ai.synthesisStatus === "succeeded" && ai.synthesisMs != null;

  const routeFamilyEffectivelyMissing =
    !routeFamily &&
    !routeFamilyUnavailableReasonSatisfied &&
    !guardSynthSucceeded;

  return { routeFamilyEffectivelyMissing, routeFamilyUnavailableReasonSatisfied };
}

describe("TERMINALIZATION_GUARD logic — routeFamilyUnavailableReason (Task #2508)", () => {
  it("T3: guard fires when routeFamily and routeFamilyUnavailableReason are both absent (pre-fix failure mode)", () => {
    const { routeFamilyEffectivelyMissing } = guardState({});
    expect(routeFamilyEffectivelyMissing).toBe(true);
  });

  it("T4: guard does NOT fire after stamping 'canned_withhold_exit' on routeFamilyUnavailableReason", () => {
    const { routeFamilyEffectivelyMissing, routeFamilyUnavailableReasonSatisfied } = guardState({
      routeFamilyUnavailableReason: "canned_withhold_exit",
    });
    expect(routeFamilyUnavailableReasonSatisfied).toBe(true);
    expect(routeFamilyEffectivelyMissing).toBe(false);
  });

  it("guard is satisfied by any non-empty routeFamilyUnavailableReason string (no allowlist)", () => {
    for (const value of ["canned_withhold_exit", "provider_exhausted", "force_terminated", "x"]) {
      const { routeFamilyEffectivelyMissing } = guardState({ routeFamilyUnavailableReason: value });
      expect(routeFamilyEffectivelyMissing).toBe(false);
    }
  });

  it("guard fires for empty string routeFamilyUnavailableReason (does not satisfy the guard)", () => {
    const { routeFamilyEffectivelyMissing } = guardState({ routeFamilyUnavailableReason: "" });
    expect(routeFamilyEffectivelyMissing).toBe(true);
  });

  it("guard does NOT fire when routeFamily is present (normal session)", () => {
    const { routeFamilyEffectivelyMissing } = guardState({ routeFamily: "strategic_decision" });
    expect(routeFamilyEffectivelyMissing).toBe(false);
  });

  it("guard does NOT fire when lockedRouteFamily is present (decision-route session)", () => {
    const { routeFamilyEffectivelyMissing } = guardState({ lockedRouteFamily: "personal_decision" });
    expect(routeFamilyEffectivelyMissing).toBe(false);
  });

  it("guard does NOT fire when session.routeFamily is present (column backfill path)", () => {
    const { routeFamilyEffectivelyMissing } = guardState({}, { routeFamily: "strategic_decision" });
    expect(routeFamilyEffectivelyMissing).toBe(false);
  });

  it("guard does NOT fire when synthesis succeeded (implicit exemption for general-analysis sessions)", () => {
    const { routeFamilyEffectivelyMissing } = guardState({
      synthesisStatus: "succeeded",
      synthesisMs: 4200,
    });
    expect(routeFamilyEffectivelyMissing).toBe(false);
  });

  it("T2: a canned-withhold session with no routeFamily is fixed after stamping 'canned_withhold_exit'", () => {
    // Before stamp: both absent — guard fires
    const before = guardState({});
    expect(before.routeFamilyEffectivelyMissing).toBe(true);

    // After stamp: routeFamilyUnavailableReason present — guard does NOT fire
    const after = guardState({ routeFamilyUnavailableReason: "canned_withhold_exit" });
    expect(after.routeFamilyEffectivelyMissing).toBe(false);
  });
});
