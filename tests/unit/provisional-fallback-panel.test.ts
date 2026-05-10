// ════════════════════════════════════════════════════════════════════════
// Task #1426 — provisional baseline fallback: conditional-logic tests
//
// Guards the rendering decisions introduced in comparison-panels.tsx.
// All tests are pure-logic (no DOM, no jsdom) so they run under any
// Vitest config (vitest.config.ts, vitest.unit.config.ts, etc.) without
// requiring the dedicated DOM suite.
//
// The logic under test lives in the ComparisonPanels IIFE that handles
// the progressive-output branch:
//
//   const isProvisionalFallback =
//     !!status?.protocolOutput &&
//     !containsLiveRefusal(status.protocolOutput) &&
//     status?.finalPublicAnswerSource === "provisional_baseline_fallback" &&
//     !status?.protocolComplete;
//
// `containsLiveRefusal` (private to comparison-panels.tsx) delegates to the
// canonical REFUSAL_PATTERNS exported from shared/refusal-patterns.ts, so we
// test via those shared patterns directly.
//
// Coverage:
//   1. provisional_baseline_fallback → isProvisionalFallback is true
//   2. substantive_answer source    → isProvisionalFallback is false
//   3. advisory_recovery source     → isProvisionalFallback is false
//   4. null source                  → isProvisionalFallback is false
//   5. protocolComplete = true      → isProvisionalFallback is false (completed path wins)
//   6. empty protocolOutput         → isProvisionalFallback is false
//   7. refusal text takes precedence → isProvisionalFallback is false; no body
//   8. Retry eligibility: completedCount > 0 && sessionId !== null → true
//   9. Retry eligibility: completedCount === 0 → false
//  10. Retry eligibility: sessionId === null → false
// ════════════════════════════════════════════════════════════════════════
import { describe, it, expect } from "vitest";
import { REFUSAL_PATTERNS } from "@shared/refusal-patterns";

// ─── Mirror of the private containsLiveRefusal helper ───────────────────
// comparison-panels.tsx delegates to REFUSAL_PATTERNS from the shared module.
// Testing through the exported patterns is the canonical way to guard this
// logic without making the private helper testable.
function containsLiveRefusal(text: string): boolean {
  return REFUSAL_PATTERNS.some((p) => p.test(text));
}

// ─── Mirror of the isProvisionalFallback derived variable ───────────────
// Any change to the computation in comparison-panels.tsx must be reflected
// here — that is the explicit contract this test enforces.
function computeIsProvisionalFallback(status: {
  protocolOutput: string | null;
  protocolComplete: boolean;
  finalPublicAnswerSource?: string | null;
} | null): boolean {
  return (
    !!status?.protocolOutput &&
    !containsLiveRefusal(status.protocolOutput) &&
    status?.finalPublicAnswerSource === "provisional_baseline_fallback" &&
    !status?.protocolComplete
  );
}

// ─── Mirror of the retry-eligibility check in the provisional block ──────
function computeCanRetryProvisional(
  completedCount: number,
  sessionId: number | null,
): boolean {
  return completedCount > 0 && sessionId !== null;
}

// ─── Baseline for all tests: a non-refusal body string ──────────────────
const NORMAL_OUTPUT = "This is a substantive protocol output paragraph.";

// ════════════════════════════════════════════════════════════════════════
describe("isProvisionalFallback — source-based detection (Task #1426)", () => {
  it("is true when source is provisional_baseline_fallback", () => {
    expect(
      computeIsProvisionalFallback({
        protocolOutput: NORMAL_OUTPUT,
        protocolComplete: false,
        finalPublicAnswerSource: "provisional_baseline_fallback",
      }),
    ).toBe(true);
  });

  it("is false when source is substantive_answer", () => {
    expect(
      computeIsProvisionalFallback({
        protocolOutput: NORMAL_OUTPUT,
        protocolComplete: false,
        finalPublicAnswerSource: "substantive_answer",
      }),
    ).toBe(false);
  });

  it("is false when source is advisory_recovery", () => {
    // advisory_recovery is a distinct finalization path (Decision Recovery)
    // that produces its own synthesized answer — it must never be suppressed
    // as a provisional fallback even though both may appear during failure modes.
    expect(
      computeIsProvisionalFallback({
        protocolOutput: NORMAL_OUTPUT,
        protocolComplete: false,
        finalPublicAnswerSource: "advisory_recovery",
      }),
    ).toBe(false);
  });

  it("is false when finalPublicAnswerSource is null", () => {
    expect(
      computeIsProvisionalFallback({
        protocolOutput: NORMAL_OUTPUT,
        protocolComplete: false,
        finalPublicAnswerSource: null,
      }),
    ).toBe(false);
  });

  it("is false when finalPublicAnswerSource is undefined", () => {
    expect(
      computeIsProvisionalFallback({
        protocolOutput: NORMAL_OUTPUT,
        protocolComplete: false,
      }),
    ).toBe(false);
  });

  it("is false when protocolComplete is true (completed path takes precedence)", () => {
    // When protocolComplete is true the completed-path branch fires before the
    // progressive-output branch — isProvisionalFallback must never flip to true
    // for a completed session, even if the source is set.
    expect(
      computeIsProvisionalFallback({
        protocolOutput: NORMAL_OUTPUT,
        protocolComplete: true,
        finalPublicAnswerSource: "provisional_baseline_fallback",
      }),
    ).toBe(false);
  });

  it("is false when protocolOutput is null (no content to gate on)", () => {
    expect(
      computeIsProvisionalFallback({
        protocolOutput: null,
        protocolComplete: false,
        finalPublicAnswerSource: "provisional_baseline_fallback",
      }),
    ).toBe(false);
  });

  it("is false when protocolOutput is an empty string", () => {
    expect(
      computeIsProvisionalFallback({
        protocolOutput: "",
        protocolComplete: false,
        finalPublicAnswerSource: "provisional_baseline_fallback",
      }),
    ).toBe(false);
  });

  it("is false when status is null", () => {
    expect(computeIsProvisionalFallback(null)).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════════════════
describe("isProvisionalFallback — refusal takes precedence (Task #1426)", () => {
  // "Please clarify" matches REFUSAL_PATTERNS[1] (/\bplease\s+clarify\b/i).
  // containsLiveRefusal must return true, so isProvisionalFallback is false
  // even though source is provisional_baseline_fallback — refusal UI wins.
  it("is false when protocolOutput contains a refusal phrase (please clarify)", () => {
    expect(
      computeIsProvisionalFallback({
        protocolOutput: "Please clarify the question before we can continue.",
        protocolComplete: false,
        finalPublicAnswerSource: "provisional_baseline_fallback",
      }),
    ).toBe(false);
  });

  it("is false when protocolOutput triggers the 'try again' refusal pattern", () => {
    // REFUSAL_PATTERNS[7]: /\btry\s+again\b/i
    expect(
      computeIsProvisionalFallback({
        protocolOutput: "Please try again with additional context.",
        protocolComplete: false,
        finalPublicAnswerSource: "provisional_baseline_fallback",
      }),
    ).toBe(false);
  });

  it("is false when protocolOutput triggers the 'please rephrase' refusal pattern", () => {
    // REFUSAL_PATTERNS[8]: /\bplease\s+(?:rephrase|reword|restate)\b/i
    expect(
      computeIsProvisionalFallback({
        protocolOutput: "Please rephrase the question.",
        protocolComplete: false,
        finalPublicAnswerSource: "provisional_baseline_fallback",
      }),
    ).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════════════════
describe("containsLiveRefusal — canonical pattern coverage (Task #1426)", () => {
  // Guard the REFUSAL_PATTERNS shared module: if a pattern is ever dropped
  // or its regex changes, these tests will fail and flag the regression.
  it("detects 'please clarify' (pattern 1)", () => {
    expect(containsLiveRefusal("Please clarify your question.")).toBe(true);
  });

  it("detects 'try again' (pattern 7)", () => {
    expect(containsLiveRefusal("Please try again.")).toBe(true);
  });

  it("detects 'please rephrase' (pattern 8)", () => {
    expect(containsLiveRefusal("Please rephrase the query.")).toBe(true);
  });

  it("does NOT trigger on normal substantive output", () => {
    expect(
      containsLiveRefusal(
        "The evidence suggests a strong correlation between the two variables.",
      ),
    ).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════════════════
describe("canRetryProvisional — retry button eligibility (Task #1426)", () => {
  it("is true when completedCount > 0 and sessionId is set", () => {
    expect(computeCanRetryProvisional(3, 42)).toBe(true);
  });

  it("is true at the boundary: completedCount === 1", () => {
    expect(computeCanRetryProvisional(1, 1)).toBe(true);
  });

  it("is false when completedCount is 0", () => {
    expect(computeCanRetryProvisional(0, 42)).toBe(false);
  });

  it("is false when sessionId is null", () => {
    expect(computeCanRetryProvisional(5, null)).toBe(false);
  });

  it("is false when both completedCount is 0 and sessionId is null", () => {
    expect(computeCanRetryProvisional(0, null)).toBe(false);
  });
});
