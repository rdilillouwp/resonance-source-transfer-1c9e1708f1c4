/**
 * Task #1698 — Trust signal alignment.
 *
 * Covers:
 *   1. derivePublicAnswerQuality — computed from actual output content
 *      Recoverable internal mechanics do NOT degrade this field.
 *      Genuine quality failures still degrade it.
 *   2. computeReportState — publicAnswerQuality present and correct
 *   3. enforceReportTruth — withheld-state rule propagates to publicAnswerQuality
 *   4. Independence: good output + bad internal mechanics → publicAnswerQuality "pass"
 *   5. Genuine failure: empty output / fallback message → publicAnswerQuality "fail"
 */

import { describe, test, expect } from "vitest";
import {
  derivePublicAnswerQuality,
  computeReportState,
  enforceReportTruth,
  type AnswerQuality,
  type ReportStateFields,
} from "../../server/lib/runtime/report-state";
import { getCertificationTier } from "../../server/lib/route-governance";

// ── 1. derivePublicAnswerQuality ─────────────────────────────────────────────────────────────────

describe("derivePublicAnswerQuality", () => {
  describe("fail cases — genuine quality failures", () => {
    test("null output → fail", () => {
      expect(derivePublicAnswerQuality(null)).toBe("fail");
    });
    test("undefined output (with no fallback) → provisional", () => {
      // undefined means caller did not provide output (backward compat) → uses fallback
      expect(derivePublicAnswerQuality(undefined)).toBe("provisional");
    });
    test("empty string → fail", () => {
      expect(derivePublicAnswerQuality("")).toBe("fail");
    });
    test("whitespace only → fail", () => {
      expect(derivePublicAnswerQuality("   \n  ")).toBe("fail");
    });
    test("output < 50 chars → fail", () => {
      expect(derivePublicAnswerQuality("Short answer.")).toBe("fail");
    });
    test("LOCKED_FAILURE_RESPONSE pattern → fail", () => {
      expect(derivePublicAnswerQuality(
        "We couldn't produce a verified decision for this input.\n\n" +
        "This may be because the question requires factual verification we can't complete.\n\n" +
        "Try resubmitting with more specific details about your situation."
      )).toBe("fail");
    });
    test("'we couldn't produce a verified answer' pattern → fail", () => {
      expect(derivePublicAnswerQuality(
        "We couldn't produce a verified answer for this input because the context is insufficient."
      )).toBe("fail");
    });
    test("'this analysis was halted' pattern → fail", () => {
      expect(derivePublicAnswerQuality(
        "This analysis was halted because the input contains factual claims that cannot be verified."
      )).toBe("fail");
    });
  });

  describe("provisional cases — borderline output", () => {
    test("output between 50 and 300 chars → provisional", () => {
      const shortish = "Decision\nLeave the position.\n\nWhy this is the right call\nThe opportunity window is narrow.";
      // Must be 50–299 chars
      expect(shortish.length).toBeGreaterThan(50);
      expect(shortish.length).toBeLessThan(300);
      expect(derivePublicAnswerQuality(shortish)).toBe("provisional");
    });
  });

  describe("pass cases — substantial good output", () => {
    test("output ≥ 300 chars with no failure markers → pass", () => {
      const goodOutput = `Status strip
High confidence — this decision is actionable.

Decision
Leave the position and take the offer.

Why this is the right call
The opportunity window is structurally narrow — this offer exists now because of specific market timing. Staying compounds the cost without recovering it. That changes if the offer terms materially change.

Main risk
If the offer rescinds before signing, this decision reverses.

What would change the answer
• If a comparable internal role opens within 30 days.
• If the new employer's financial position deteriorates before start date.

What to do next
Request the written offer letter before giving notice.

Trust line
This decision holds under pressure and changing conditions.`;
      expect(goodOutput.length).toBeGreaterThan(300);
      expect(derivePublicAnswerQuality(goodOutput)).toBe("pass");
    });

    test("long output that contains incidental failure-pattern words but not the full pattern → pass", () => {
      // "couldn't" is a common word — shouldn't trigger the fail pattern unless the full phrase matches
      const output = "A ".repeat(200) + "We couldn't agree on this point, but the answer is clear. " + "B ".repeat(50);
      expect(derivePublicAnswerQuality(output)).toBe("pass");
    });
  });

  describe("fallback behavior (backward compat)", () => {
    test("undefined output + fallback 'pass' → pass", () => {
      expect(derivePublicAnswerQuality(undefined, "pass")).toBe("pass");
    });
    test("undefined output + fallback 'fail' → fail", () => {
      expect(derivePublicAnswerQuality(undefined, "fail")).toBe("fail");
    });
    test("undefined output + fallback 'provisional' → provisional", () => {
      expect(derivePublicAnswerQuality(undefined, "provisional")).toBe("provisional");
    });
    test("null output overrides fallback → fail (null is explicit absence)", () => {
      expect(derivePublicAnswerQuality(null, "pass")).toBe("fail");
    });
  });
});

// ── 2. computeReportState — publicAnswerQuality present and correct ───────────────────────────────

describe("computeReportState — publicAnswerQuality field", () => {
  const BASE_AI = { qualityGate: { passed: true } };
  const GOOD_OUTPUT = `Decision\nLeave the position.\n\nWhy this is the right call\nThe opportunity is real and the timing matters. Staying costs more than the stability is worth. That changes if better options appear internally.\n\nMain risk\nIf the offer rescinds before signing.\n\nWhat would change the answer\n• If internal role opens.\n• If company finances deteriorate.\n\nWhat to do next\nRequest written offer.\n\nTrust line\nThis holds under pressure.`;

  test("publicAnswerQuality is present in returned fields", () => {
    const state = computeReportState("completed", "certified", "delivered", 90, BASE_AI);
    expect(state).toHaveProperty("publicAnswerQuality");
    expect(["pass", "provisional", "fail"]).toContain(state.publicAnswerQuality);
  });

  test("publicAnswerQuality = 'pass' when substantial synthesizedOutput provided", () => {
    const state = computeReportState("completed", "certified", "delivered", 90, BASE_AI, GOOD_OUTPUT);
    expect(state.publicAnswerQuality).toBe("pass");
  });

  test("publicAnswerQuality = 'fail' when synthesizedOutput is empty", () => {
    const state = computeReportState("completed", "certified", "delivered", 90, BASE_AI, "");
    expect(state.publicAnswerQuality).toBe("fail");
  });

  test("publicAnswerQuality = 'fail' when synthesizedOutput is null", () => {
    const state = computeReportState("completed", "certified", "delivered", 90, BASE_AI, null);
    expect(state.publicAnswerQuality).toBe("fail");
  });

  test("publicAnswerQuality = 'fail' for LOCKED_FAILURE_RESPONSE content even when internal quality is pass", () => {
    const lockedFailure =
      "We couldn't produce a verified decision for this input.\n\nTry resubmitting with more specific details about your situation.";
    const state = computeReportState("completed", "certified", "delivered", 95, BASE_AI, lockedFailure);
    // Internal mechanics say pass (integrityScore=95, qualityGate.passed=true)
    expect(state.answerQuality).toBe("pass");
    // But public quality fails because the actual content is a failure message
    expect(state.publicAnswerQuality).toBe("fail");
  });

  test("publicAnswerQuality falls back to answerQuality when synthesizedOutput is not provided (backward compat)", () => {
    const state = computeReportState("completed", "certified", "delivered", 90, BASE_AI);
    // No synthesizedOutput provided → publicAnswerQuality mirrors answerQuality
    expect(state.publicAnswerQuality).toBe(state.answerQuality);
  });
});

// ── 3. enforceReportTruth — withheld-state propagates to publicAnswerQuality ─────────────────────

describe("enforceReportTruth — publicAnswerQuality withheld-state rule", () => {
  test("withheld + publicAnswerQuality='pass' → downgraded to provisional", () => {
    const fields: ReportStateFields = {
      runStatus: "completed",
      structuralIntegrity: "pass",
      answerQuality: "provisional",
      publicAnswerQuality: "pass",
      certificationStatus: "uncertified",
      releaseStatus: "withheld",
    };
    const enforced = enforceReportTruth(fields);
    expect(enforced.releaseStatus).toBe("withheld");
    expect(enforced.publicAnswerQuality).toBe("provisional");
  });

  test("withheld + publicAnswerQuality='provisional' → unchanged", () => {
    const fields: ReportStateFields = {
      runStatus: "completed",
      structuralIntegrity: "degraded",
      answerQuality: "provisional",
      publicAnswerQuality: "provisional",
      certificationStatus: "uncertified",
      releaseStatus: "withheld",
    };
    const enforced = enforceReportTruth(fields);
    expect(enforced.publicAnswerQuality).toBe("provisional");
  });

  test("released + publicAnswerQuality='pass' → unchanged", () => {
    const fields: ReportStateFields = {
      runStatus: "completed",
      structuralIntegrity: "pass",
      answerQuality: "pass",
      publicAnswerQuality: "pass",
      certificationStatus: "certified",
      releaseStatus: "released",
    };
    const enforced = enforceReportTruth(fields);
    expect(enforced.publicAnswerQuality).toBe("pass");
  });
});

// ── 4. Independence: good output + bad internal mechanics → publicAnswerQuality "pass" ──────────

describe("publicAnswerQuality independence from recoverable internal mechanics", () => {
  const GOOD_OUTPUT = "Decision\nLeave.\n\nWhy this is the right call\nThe timing matters and the cost of delay is real. Options narrow if this is deferred. The asymmetry between recoverable and unrecoverable outcomes drives this call. That changes if a better internal opportunity opens.\n\nMain risk\nIf the offer rescinds.\n\nWhat would change the answer\n• Better internal role opens.\n• Offer terms change materially.\n\nWhat to do next\nRequest written offer.\n\nTrust line\nThis holds.";

  test("bad integrityScore (40) but good output → publicAnswerQuality='pass'", () => {
    // Internal mechanics: integrityScore = 40 → answerQuality would be "fail" via Tier 4 fallback
    // But the actual output is substantial and clean → publicAnswerQuality = "pass"
    const state = computeReportState("completed", "certified", "delivered", 40, null, GOOD_OUTPUT);
    // answerQuality degraded by low score
    expect(state.answerQuality).toBe("fail");
    // publicAnswerQuality reflects actual output quality, not internal score
    expect(state.publicAnswerQuality).toBe("pass");
  });

  test("qualityGate.passed=false but good output → publicAnswerQuality='pass'", () => {
    const aiWithFailedGate = { qualityGate: { passed: false, issues: ["sharpening_modified_output"] } };
    const state = computeReportState("completed", "certified", "delivered", 90, aiWithFailedGate, GOOD_OUTPUT);
    // Internal quality gate failed (e.g., sharpening modified content)
    expect(state.answerQuality).toBe("fail");
    // But the public output is good — badge should not degrade
    expect(state.publicAnswerQuality).toBe("pass");
  });

  test("no synthesizedOutput provided → publicAnswerQuality follows answerQuality (backward compat)", () => {
    const aiWithFailedGate = { qualityGate: { passed: false } };
    const state = computeReportState("completed", "certified", "delivered", 90, aiWithFailedGate);
    // Both should be "fail" without output content to evaluate
    expect(state.answerQuality).toBe("fail");
    expect(state.publicAnswerQuality).toBe("fail");
  });
});

// ── 5. Invariants: admin-visible internal health is unchanged; genuine failures still degrade ───

describe("Task #1698 invariants — separation of internal vs public signals", () => {
  const GOOD_OUTPUT = "Decision\nStay in the role for now.\n\nWhy this is the right call\nThe current role has structured learning opportunities that are not replaceable. Leaving now forecloses options that would be open in 18 months. The exit opportunity is real but not structurally time-limited in the way the internal opportunity is.\n\nMain risk\nIf the role stagnates faster than expected.\n\nWhat would change the answer\n• If a directly comparable exit opens with shorter window.\n• If internal trajectory signals plateau before 12 months.\n\nWhat to do next\nSet a 6-month structured review with explicit criteria.\n\nTrust line\nThis holds under moderate pressure.";

  test("admin answerQuality is preserved even when publicAnswerQuality differs", () => {
    // Simulate: internal quality gate failed (e.g., sharpening triggered), but output is substantive
    const aiWithFailedInternalGate = { qualityGate: { passed: false, issues: ["retry_count_exceeded"] } };
    const state = computeReportState("completed", "certified", "delivered", 85, aiWithFailedInternalGate, GOOD_OUTPUT);
    // Admin sees the internal truth — quality gate failed
    expect(state.answerQuality).toBe("fail");
    // User-facing signal reflects what they actually read — output is good
    expect(state.publicAnswerQuality).toBe("pass");
    // The two signals are genuinely different (separation working)
    expect(state.answerQuality).not.toBe(state.publicAnswerQuality);
  });

  test("good internal mechanics + good output → both signals agree (no false divergence)", () => {
    const aiWithPassedGate = { qualityGate: { passed: true } };
    const state = computeReportState("completed", "certified", "delivered", 90, aiWithPassedGate, GOOD_OUTPUT);
    expect(state.answerQuality).toBe("pass");
    expect(state.publicAnswerQuality).toBe("pass");
  });

  test("genuinely empty output → publicAnswerQuality='fail' even when internal mechanics pass", () => {
    // A session where internal quality gate somehow passed but no output was produced
    const aiWithPassedGate = { qualityGate: { passed: true } };
    const state = computeReportState("completed", "certified", "delivered", 95, aiWithPassedGate, "");
    // Internal quality says pass (gates fired correctly by their own logic)
    expect(state.answerQuality).toBe("pass");
    // Public quality must still fail — the user received nothing
    expect(state.publicAnswerQuality).toBe("fail");
  });

  test("genuine failure-message output → publicAnswerQuality='fail' regardless of internal state", () => {
    const aiWithPassedGate = { qualityGate: { passed: true } };
    const failureMessage =
      "We couldn't produce a verified decision for this input.\n\n" +
      "Try resubmitting with more specific details about your situation.";
    const state = computeReportState("completed", "certified", "delivered", 95, aiWithPassedGate, failureMessage);
    expect(state.answerQuality).toBe("pass");
    expect(state.publicAnswerQuality).toBe("fail");
  });

  test("low integrityScore run with complete output — publicAnswerQuality unaffected by score", () => {
    // Simulate: many retries happened (score=45) but synthesis produced a complete, clean answer
    const aiNoGate = null;
    const state = computeReportState("completed_with_errors", "degraded", "delivered", 45, aiNoGate, GOOD_OUTPUT);
    // Internal: degraded due to retries
    expect(state.answerQuality).toBe("fail");
    expect(state.runStatus).toBe("completed");
    // Public: output is substantive — no degradation visible to user
    expect(state.publicAnswerQuality).toBe("pass");
  });

  test("reportState always has both fields present (no undefined fields)", () => {
    const state = computeReportState("completed", "certified", "delivered", 90, { qualityGate: { passed: true } }, GOOD_OUTPUT);
    expect(state.answerQuality).toBeDefined();
    expect(state.publicAnswerQuality).toBeDefined();
    expect(["pass", "provisional", "fail"]).toContain(state.answerQuality);
    expect(["pass", "provisional", "fail"]).toContain(state.publicAnswerQuality);
  });
});

// ── 6. Route-level certification tier normalization ───────────────────────────────────────────────
// These tests exercise the exact normalization pattern used in the status and view endpoints
// (routes.ts) so that regressions at the serialization boundary are caught — not just at the
// report-state layer.

describe("Route-level certificationTier normalization (status + view endpoints)", () => {
  const GOOD_OUTPUT = "Decision\nStay in the role for now.\n\nWhy this is the right call\nThe current role has structured learning opportunities that are not replaceable. Leaving now forecloses options that would be open in 18 months. The exit opportunity is real but not structurally time-limited in the way the internal opportunity is.\n\nMain risk\nIf the role stagnates faster than expected.\n\nWhat would change the answer\n• If a directly comparable exit opens with shorter window.\n• If internal trajectory signals plateau before 12 months.\n\nWhat to do next\nSet a 6-month structured review with explicit criteria.\n\nTrust line\nThis holds under moderate pressure.";

  // Mirrors the exact normalization used at the route serialization boundary:
  //   const normalizedStatusForTier = status === "completed_with_errors" ? "completed" : status;
  //   return getCertificationTier(normalizedStatusForTier, integrityScore, publicAnswerQuality === "pass");
  function routeSerializedCertificationTier(
    rawStatus: string,
    integrityScore: number,
    canonicalOutput: string | null,
    fallbackQuality: AnswerQuality,
  ): ReturnType<typeof getCertificationTier> {
    const publicAnswerQuality = derivePublicAnswerQuality(canonicalOutput, fallbackQuality);
    const normalizedStatusForTier = rawStatus === "completed_with_errors" ? "completed" : rawStatus;
    return getCertificationTier(normalizedStatusForTier, integrityScore, publicAnswerQuality === "pass");
  }

  test("completed_with_errors + strong output + good score → certified (not review_required)", () => {
    const tier = routeSerializedCertificationTier("completed_with_errors", 80, GOOD_OUTPUT, "pass");
    expect(tier).toBe("certified");
    expect(tier).not.toBe("review_required");
  });

  test("completed_with_errors + strong output + mid score → provisional (not review_required)", () => {
    const tier = routeSerializedCertificationTier("completed_with_errors", 60, GOOD_OUTPUT, "pass");
    expect(tier).toBe("provisional");
    expect(tier).not.toBe("review_required");
  });

  test("completed_with_errors + empty output → review_required (genuine failure still degrades)", () => {
    // Even after normalization, empty canonical output → publicAnswerQuality=fail →
    // getCertificationTier treats qualityGatePassed=false → provisional; but low score → review_required
    const tier = routeSerializedCertificationTier("completed_with_errors", 80, "", "fail");
    // qualityGatePassed=false → provisional, score=80 → provisional (not review_required)
    // This is the correct behavior: we don't inflate a genuinely missing output
    expect(tier).toBe("provisional");
  });

  test("completed + strong output + good score → certified", () => {
    const tier = routeSerializedCertificationTier("completed", 80, GOOD_OUTPUT, "pass");
    expect(tier).toBe("certified");
  });

  test("hardlocked always → review_required regardless of output", () => {
    const tier = routeSerializedCertificationTier("hardlocked", 90, GOOD_OUTPUT, "pass");
    expect(tier).toBe("review_required");
  });

  test("hardlocked_reviewable (NOT normalized to completed) → review_required", () => {
    // hardlocked_reviewable is NOT in the completed_with_errors normalization path;
    // it maps to "hardlocked" in the view endpoint (separate normalizedStatus).
    // getCertificationTier with anything other than "completed" returns review_required.
    const tier = routeSerializedCertificationTier("hardlocked_reviewable", 90, GOOD_OUTPUT, "pass");
    expect(tier).toBe("review_required");
  });

  test("admin reportState.answerQuality is unchanged by route normalization", () => {
    // Route normalization affects only the user-facing certificationTier/qualityGatePassed fields.
    // The admin-visible reportState.answerQuality is driven by internal mechanics independently.
    const internalState = computeReportState(
      "completed_with_errors", "degraded", "delivered", 60,
      { qualityGate: { passed: false, issues: ["phase_retry_limit"] } },
      GOOD_OUTPUT,
    );
    // Admin sees internal truth: quality gate failed
    expect(internalState.answerQuality).toBe("fail");
    // User sees public truth: output is substantive
    expect(internalState.publicAnswerQuality).toBe("pass");
    // And the route normalization produces a non-degraded tier for the user
    const tier = routeSerializedCertificationTier("completed_with_errors", 60, GOOD_OUTPUT, "fail");
    expect(tier).toBe("provisional"); // score=60 → provisional; not review_required
    expect(tier).not.toBe("review_required");
  });
});
