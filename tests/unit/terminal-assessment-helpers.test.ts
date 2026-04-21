// Task #924 — unit tests for the persisted-row → TerminalAssessment helper.
import { describe, test, expect } from "vitest";
import {
  deriveTerminalAssessmentFromSession,
  isCompletedForAssessment,
  COMPLETED_SESSION_STATUSES,
} from "../../server/lib/runtime/terminal-assessment-helpers";

const longBody = "x".repeat(500);

describe("deriveTerminalAssessmentFromSession", () => {
  test("delivered + canonical synth + no uncertified signals → CERTIFIED", () => {
    const a = deriveTerminalAssessmentFromSession({
      outputStatus: "delivered",
      finalStatus: "completed",
      synthesizedOutput: longBody,
      standardOutput: longBody,
      adaptiveIntelligence: { terminalClass: null },
      terminalTruthSnapshot: {
        finalPublicAnswerSource: "synthesized_output",
        finalPublicAnswer: longBody,
      },
    });
    expect(a.delivery_tier).toBe("CERTIFIED");
    expect(a.usable_answer_exists).toBe(true);
  });

  test("provisional baseline fallback → PROVISIONAL", () => {
    const a = deriveTerminalAssessmentFromSession({
      outputStatus: "delivered_provisional",
      finalStatus: "completed_with_errors",
      synthesizedOutput: longBody,
      standardOutput: longBody,
      adaptiveIntelligence: {},
      terminalTruthSnapshot: {
        finalPublicAnswerSource: "provisional_baseline_fallback",
        finalPublicAnswer: longBody,
      },
    });
    expect(a.delivery_tier).toBe("PROVISIONAL");
  });

  test("hard-withhold via terminalClass FAILED_PHASE_GATE → FAILED", () => {
    const a = deriveTerminalAssessmentFromSession({
      outputStatus: "withheld",
      finalStatus: "hardlocked",
      synthesizedOutput: null,
      standardOutput: null,
      adaptiveIntelligence: { terminalClass: "FAILED_PHASE_GATE" },
      terminalTruthSnapshot: { finalPublicAnswerSource: "withhold_message" },
    });
    expect(a.delivery_tier).toBe("FAILED");
    expect(a.usable_answer_exists).toBe(false);
  });

  test("returns deterministic shape (no undefined fields)", () => {
    const a = deriveTerminalAssessmentFromSession({
      outputStatus: null,
      finalStatus: null,
      synthesizedOutput: null,
      standardOutput: null,
      adaptiveIntelligence: null,
      terminalTruthSnapshot: null,
    });
    expect(typeof a.delivery_tier).toBe("string");
    expect(Array.isArray(a.blocking_failures)).toBe(true);
  });
});

describe("isCompletedForAssessment", () => {
  test("matches the documented terminal status set", () => {
    for (const s of ["completed", "completed_with_errors", "hardlocked", "knowledge_gap", "failed"]) {
      expect(isCompletedForAssessment(s)).toBe(true);
    }
    expect(isCompletedForAssessment("running")).toBe(false);
    expect(isCompletedForAssessment(null)).toBe(false);
    expect(isCompletedForAssessment(undefined)).toBe(false);
  });

  test("set is non-empty and stable", () => {
    expect(COMPLETED_SESSION_STATUSES.size).toBeGreaterThan(0);
  });
});
