// ═══════════════════════════════════════════════════════════════════════════
// Regression tests for Task #1140 — canonical publication state must
// override the answerability-driven mode + posture mapping. Without
// this override, prompts 1 + 11 from the 2026-04-27 live battery
// returned `useful_but_conditional` for canonical certified sessions
// (the answerability band drifted to "qualified" on stale signals).
// ═══════════════════════════════════════════════════════════════════════════

import { describe, test, expect, beforeEach, afterEach } from "vitest";
import {
  assemblePublicResponseUnflagged,
  selectResponseMode,
  __resetGeneratorsForTests,
} from "../../server/lib/runtime/output/public-response-assembler";
import type { InternalAssessment } from "../../shared/canonical-types";
import { __resetFeatureFlagCacheForTests } from "../../server/lib/runtime/feature-flags";

function baseAssessment(overrides: Partial<InternalAssessment> = {}): InternalAssessment {
  return {
    complexity: "moderate",
    answerability: "qualified",
    supportSignals: ["Evidence base is partially grounded"],
    weaknessSignals: ["Minor tension in supporting signals"],
    missingInputs: [],
    challengeFindings: [],
    ...overrides,
  };
}

describe("canonical publication state override (Task #1140)", () => {
  beforeEach(() => {
    __resetFeatureFlagCacheForTests();
    __resetGeneratorsForTests();
  });
  afterEach(() => {
    __resetFeatureFlagCacheForTests();
  });

  test("certified canonical state forces strongly_supported even when band is qualified", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ answerability: "qualified" }),
      "Paris is the capital of France.",
      { canonicalPublicationState: "certified" },
    );
    expect(r.confidencePosture).toBe("strongly_supported");
    expect(r.answer).toBeTruthy();
  });

  test("certified canonical state preserves strongly_supported when band already strong", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ answerability: "strong" }),
      "There are seven continents on Earth.",
      { canonicalPublicationState: "certified" },
    );
    expect(r.confidencePosture).toBe("strongly_supported");
    expect(r.answer).toBeTruthy();
  });

  test("advisory canonical state forces useful_but_conditional even when band is strong", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ answerability: "strong" }),
      "Negotiate first; walking is the wrong default move.",
      { canonicalPublicationState: "advisory" },
    );
    expect(r.confidencePosture).toBe("useful_but_conditional");
  });

  test("withheld canonical state does NOT override the answerability band", () => {
    // Architect-fix (2026-04-28): the PublicResponse contract has no
    // dedicated "withheld" posture — the public withheld signal lives
    // at the PublicOutcome layer (delivery_tier="withheld" via
    // deriveWithheldOutcomeForSession). When the assembler is reached
    // for a withheld session we must NOT pretend honest_failure is the
    // same thing as withheld. Let the answerability band drive.
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ answerability: "strong" }),
      "Some answer text",
      { canonicalPublicationState: "withheld" },
    );
    expect(r.confidencePosture).toBe("strongly_supported");
  });

  test("withheld canonical state with low band still produces honest_failure (band-driven)", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ answerability: "low" }),
      null,
      { canonicalPublicationState: "withheld" },
    );
    expect(r.confidencePosture).toBe("not_enough_signal");
    expect(r.answer).toBeUndefined();
  });

  test("failed canonical state does NOT override the answerability band", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ answerability: "strong" }),
      "Some answer text",
      { canonicalPublicationState: "failed" },
    );
    expect(r.confidencePosture).toBe("strongly_supported");
  });

  test("null canonical state preserves the answerability-driven mapping", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ answerability: "qualified" }),
      "Negotiate first.",
      { canonicalPublicationState: null },
    );
    expect(r.confidencePosture).toBe("useful_but_conditional");
  });

  test("canonical state omitted entirely preserves answerability-driven mapping", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ answerability: "strong" }),
      "Negotiate first.",
    );
    expect(r.confidencePosture).toBe("strongly_supported");
  });

  test("selectResponseMode is unchanged (canonical override is layered on top)", () => {
    expect(selectResponseMode(baseAssessment({ answerability: "low" }))).toBe("honest_failure");
    expect(selectResponseMode(baseAssessment({ answerability: "qualified" }))).toBe("qualified");
    expect(selectResponseMode(baseAssessment({ answerability: "strong" }))).toBe("strong");
  });
});
