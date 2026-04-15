/**
 * Task #672: Hard Withhold Enforcement — Unit Tests
 *
 * Verifies:
 * 1. getHardWithholdState fires FAILED_PHASE_GATE when passedPhaseCount < 70% of route
 * 2. getHardWithholdState fires FAILED_INTEGRITY_GATE when integrityScore < 50
 * 3. getHardWithholdState does NOT fire when both thresholds are met
 * 4. resolveFinalPublicAnswer returns withheld state for FAILED_PHASE_GATE input
 * 5. resolveFinalPublicAnswer returns withheld state for FAILED_INTEGRITY_GATE input
 * 6. resolveFinalPublicAnswer does NOT withhold when thresholds are met
 * 7. Phase gate takes precedence over integrity gate (FAILED_PHASE_GATE returned first)
 */

import { describe, test, expect } from "vitest";
import { getHardWithholdState, PHASE_COMPLETION_THRESHOLD, INTEGRITY_THRESHOLD } from "../server/lib/runtime/hard-withhold-utils";
import { resolveFinalPublicAnswer } from "../server/lib/runtime/final-answer-resolver";
import { PLAIN_LANGUAGE_WITHHOLD_MESSAGE } from "../server/lib/runtime/ades-containment";

const VALID_OUTPUT = [
  "<!-- BLOCK_CORE_READ -->",
  "BOTTOM LINE",
  "Accept the offer.",
  "",
  "WHAT MATTERS MOST",
  "- Strong market fit.",
  "",
  "WHERE THIS GETS UNSTABLE",
  "If the role scope changes, this breaks.",
  "",
  "WHEN THE ANSWER CHANGES",
  "A competing offer above 20% reverses the conclusion.",
  "<!-- /BLOCK_CORE_READ -->",
  "<!-- BLOCK_FULL_ANALYSIS -->",
  "Extended analysis content here.",
  "<!-- /BLOCK_FULL_ANALYSIS -->",
  "<!-- BLOCK_CONFIDENCE -->",
  "High confidence on the core decision.",
  "<!-- /BLOCK_CONFIDENCE -->",
  "<!-- BLOCK_DEEP_VIEW -->",
  "Deep view content here.",
  "<!-- /BLOCK_DEEP_VIEW -->",
].join("\n");

describe("getHardWithholdState — phase gate", () => {
  test("fires FAILED_PHASE_GATE when passed phases < 70% of route", () => {
    const state = getHardWithholdState({ passedPhaseCount: 3, totalRoutePhases: 10, integrityScore: 90 });
    expect(state.isHardWithheld).toBe(true);
    expect(state.terminalClass).toBe("FAILED_PHASE_GATE");
    expect(state.reasonCode).toBe("phase_completion_below_threshold");
    expect(state.phaseCompletionRatio).toBeCloseTo(0.3);
  });

  test("fires FAILED_PHASE_GATE exactly at 69% (below threshold)", () => {
    const state = getHardWithholdState({ passedPhaseCount: 6, totalRoutePhases: 9, integrityScore: 90 });
    // 6/9 = 0.666... < 0.70
    expect(state.isHardWithheld).toBe(true);
    expect(state.terminalClass).toBe("FAILED_PHASE_GATE");
  });

  test("does NOT fire at exactly 70%", () => {
    const state = getHardWithholdState({ passedPhaseCount: 7, totalRoutePhases: 10, integrityScore: 90 });
    expect(state.isHardWithheld).toBe(false);
  });

  test("does NOT fire when totalRoutePhases is 0 (no route defined)", () => {
    const state = getHardWithholdState({ passedPhaseCount: 0, totalRoutePhases: 0, integrityScore: 90 });
    expect(state.isHardWithheld).toBe(false);
  });
});

describe("getHardWithholdState — integrity gate", () => {
  test("fires FAILED_INTEGRITY_GATE when integrityScore < 50", () => {
    const state = getHardWithholdState({ passedPhaseCount: 8, totalRoutePhases: 10, integrityScore: 45 });
    expect(state.isHardWithheld).toBe(true);
    expect(state.terminalClass).toBe("FAILED_INTEGRITY_GATE");
    expect(state.reasonCode).toBe("integrity_below_threshold");
  });

  test("fires FAILED_INTEGRITY_GATE at 0 integrity", () => {
    const state = getHardWithholdState({ passedPhaseCount: 10, totalRoutePhases: 10, integrityScore: 0 });
    expect(state.isHardWithheld).toBe(true);
    expect(state.terminalClass).toBe("FAILED_INTEGRITY_GATE");
  });

  test("does NOT fire at exactly 50 (threshold boundary)", () => {
    const state = getHardWithholdState({ passedPhaseCount: 8, totalRoutePhases: 10, integrityScore: 50 });
    expect(state.isHardWithheld).toBe(false);
  });

  test("does NOT fire at integrityScore 100 with full phase completion", () => {
    const state = getHardWithholdState({ passedPhaseCount: 10, totalRoutePhases: 10, integrityScore: 100 });
    expect(state.isHardWithheld).toBe(false);
    expect(state.terminalClass).toBeNull();
  });
});

describe("getHardWithholdState — gate precedence", () => {
  test("FAILED_PHASE_GATE takes precedence over FAILED_INTEGRITY_GATE", () => {
    // Both gates would fire — phase gate should win (declared first in spec)
    const state = getHardWithholdState({ passedPhaseCount: 2, totalRoutePhases: 10, integrityScore: 30 });
    expect(state.isHardWithheld).toBe(true);
    expect(state.terminalClass).toBe("FAILED_PHASE_GATE");
  });
});

describe("resolveFinalPublicAnswer — phase gate enforcement", () => {
  test("returns WITHHELD when passedPhaseCount < threshold", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 9999,
      synthesizedOutput: VALID_OUTPUT,
      publicDecisionOutput: "Decision: Accept | Confidence: High | Constraint: Offer\n\nDecision\nAccept the offer.",
      userInput: "Should I take the job?",
      integrityScore: 90,
      passedPhaseCount: 2,
      totalRoutePhases: 10,
    });
    expect(result.resolvedOutputStatus).toBe("withheld");
    expect(result.terminalClass).toBe("FAILED_PHASE_GATE");
    expect(result.finalPublicAnswer).toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);
    expect(result.candidatesEvaluated).toBe(0);
  });

  test("does NOT withhold when phase gate passes", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 9998,
      synthesizedOutput: VALID_OUTPUT,
      publicDecisionOutput: null,
      userInput: "Should I take the job?",
      integrityScore: 90,
      passedPhaseCount: 8,
      totalRoutePhases: 10,
    });
    expect(result.resolvedOutputStatus).not.toBe("withheld");
  });
});

describe("resolveFinalPublicAnswer — integrity gate enforcement", () => {
  test("returns WITHHELD when integrityScore < 50", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 9997,
      synthesizedOutput: VALID_OUTPUT,
      publicDecisionOutput: null,
      userInput: "Should I take the job?",
      integrityScore: 35,
      passedPhaseCount: 8,
      totalRoutePhases: 10,
    });
    expect(result.resolvedOutputStatus).toBe("withheld");
    expect(result.terminalClass).toBe("FAILED_INTEGRITY_GATE");
    expect(result.finalPublicAnswer).toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);
    expect(result.candidatesEvaluated).toBe(0);
  });

  test("does NOT withhold when integrity gate passes (score=50, phase=complete)", () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 9996,
      synthesizedOutput: VALID_OUTPUT,
      publicDecisionOutput: null,
      userInput: "Should I take the job?",
      integrityScore: 50,
      passedPhaseCount: 8,
      totalRoutePhases: 10,
    });
    expect(result.resolvedOutputStatus).not.toBe("withheld");
  });
});

describe("resolveFinalPublicAnswer — gate threshold constants", () => {
  test("PHASE_COMPLETION_THRESHOLD is 0.70", () => {
    expect(PHASE_COMPLETION_THRESHOLD).toBe(0.70);
  });

  test("INTEGRITY_THRESHOLD is 50", () => {
    expect(INTEGRITY_THRESHOLD).toBe(50);
  });
});

describe("getHardWithholdState — persisted gate class and outputStatus overrides", () => {
  test("terminalClass=FAILED_PHASE_GATE overrides numeric pass", () => {
    const state = getHardWithholdState({
      passedPhaseCount: 10, totalRoutePhases: 10, integrityScore: 100,
      terminalClass: "FAILED_PHASE_GATE",
    });
    expect(state.isHardWithheld).toBe(true);
    expect(state.terminalClass).toBe("FAILED_PHASE_GATE");
  });

  test("terminalClass=FAILED_INTEGRITY_GATE overrides numeric pass", () => {
    const state = getHardWithholdState({
      passedPhaseCount: 10, totalRoutePhases: 10, integrityScore: 100,
      terminalClass: "FAILED_INTEGRITY_GATE",
    });
    expect(state.isHardWithheld).toBe(true);
    expect(state.terminalClass).toBe("FAILED_INTEGRITY_GATE");
  });

  test("outputStatus=withheld triggers isHardWithheld when thresholds pass", () => {
    const state = getHardWithholdState({
      passedPhaseCount: 10, totalRoutePhases: 10, integrityScore: 100,
      outputStatus: "withheld",
    });
    expect(state.isHardWithheld).toBe(true);
    expect(state.terminalClass).toBeNull();
    expect(state.reasonCode).toBeNull();
  });

  test("outputStatus=delivered does NOT trigger isHardWithheld", () => {
    const state = getHardWithholdState({
      passedPhaseCount: 10, totalRoutePhases: 10, integrityScore: 100,
      outputStatus: "delivered",
    });
    expect(state.isHardWithheld).toBe(false);
  });
});
