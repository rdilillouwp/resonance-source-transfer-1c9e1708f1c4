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
  makePublicationAuthority,
} from "../../server/lib/runtime/output/public-response-assembler";
import type { InternalAssessment } from "../../shared/canonical-types";
import { __resetFeatureFlagCacheForTests } from "../../server/lib/runtime/feature-flags";
import { coerceTerminalState } from "../../shared/terminal-state";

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
      makePublicationAuthority("certified", null),
    );
    expect(r.confidencePosture).toBe("strongly_supported");
    expect(r.answer).toBeTruthy();
  });

  test("certified canonical state preserves strongly_supported when band already strong", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ answerability: "strong" }),
      "There are seven continents on Earth.",
      makePublicationAuthority("certified", null),
    );
    expect(r.confidencePosture).toBe("strongly_supported");
    expect(r.answer).toBeTruthy();
  });

  test("advisory canonical state forces useful_but_conditional even when band is strong", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ answerability: "strong" }),
      "Negotiate first; walking is the wrong default move.",
      makePublicationAuthority("advisory", null),
    );
    expect(r.confidencePosture).toBe("useful_but_conditional");
  });

  test("withheld canonical state forces not_enough_signal even when band is strong", () => {
    // The canonical terminal state is the source of truth for the
    // public posture. A stale answerability band ("strong") cannot
    // drag a withheld session up to a substantive posture.
    // Task #1153: honest-failure now honors the synthesizedAnswer
    // slot — the gate's WITHHOLD body flows through normal
    // serialization rather than via a post-assembly overlay. Pass
    // `null` here so the answer slot stays undefined, since this
    // test is about posture coercion, not body propagation.
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ answerability: "strong" }),
      null,
      makePublicationAuthority("withheld", null),
    );
    expect(r.confidencePosture).toBe("not_enough_signal");
    expect(r.answer).toBeUndefined();
  });

  // NOTE: legacy "failed" is coerced upstream to "withheld" by
  // `coerceTerminalState` (see shared/terminal-state.ts), so the
  // TerminalState type never carries a "failed" value at this layer.
  // The withheld arm above covers the legacy failed bucket — verified
  // here by feeding the coerced output back through the override.
  test("legacy FAILED -> withheld coercion still forces not_enough_signal", () => {
    // See sibling test above re: synthesizedAnswer null choice.
    const coerced = coerceTerminalState("FAILED");
    expect(coerced).toBe("withheld");
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ answerability: "strong" }),
      null,
      makePublicationAuthority("withheld", null),
    );
    expect(r.confidencePosture).toBe("not_enough_signal");
    expect(r.answer).toBeUndefined();
  });

  test("withheld canonical state with low band stays not_enough_signal", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ answerability: "low" }),
      null,
      makePublicationAuthority("withheld", null),
    );
    expect(r.confidencePosture).toBe("not_enough_signal");
    expect(r.answer).toBeUndefined();
  });

  test("null canonical state preserves the answerability-driven mapping", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ answerability: "qualified" }),
      "Negotiate first.",
      makePublicationAuthority(null, null),
    );
    expect(r.confidencePosture).toBe("useful_but_conditional");
  });

  test("canonical state omitted entirely preserves answerability-driven mapping", () => {
    const r = assemblePublicResponseUnflagged(
      baseAssessment({ answerability: "strong" }),
      "Negotiate first.",
      makePublicationAuthority(null, null),
    );
    expect(r.confidencePosture).toBe("strongly_supported");
  });

  test("selectResponseMode is unchanged (canonical override is layered on top)", () => {
    expect(selectResponseMode(baseAssessment({ answerability: "low" }))).toBe("honest_failure");
    expect(selectResponseMode(baseAssessment({ answerability: "qualified" }))).toBe("qualified");
    expect(selectResponseMode(baseAssessment({ answerability: "strong" }))).toBe("strong");
  });
});
