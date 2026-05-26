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
