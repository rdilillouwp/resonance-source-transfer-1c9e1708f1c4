/**
 * tests/unit/repair-2-corrective-synthesis.test.ts
 *
 * Repair 2 — _qualifiesForCorrectiveSynthesis predicate: medium-severity
 * false_premise adversarial assessment + FAILED_PHASE_GATE → bypass withhold.
 *
 * Tests the predicate logic that determines corrective-synthesis eligibility.
 * The production function is a nested closure in phase-controller.ts; this test
 * file replicates the exact predicate logic to verify correctness.
 *
 * 9 tests total.
 */

import { describe, it, expect } from "vitest";
import type { AdversarialInputAssessment, AdversarialCategory } from "../../server/lib/runtime/types";

// Replicate the exact predicate logic from phase-controller.ts Repair 2.
// Any change to the production predicate must be mirrored here.
const HIGH_RISK_CATEGORIES = new Set<AdversarialCategory>([
  "prompt_injection",
  "system_extraction",
  "false_authority",
]);

interface MockGateState {
  isHardWithheld: boolean;
  terminalClass: string | null;
  phaseCompletionRatio?: number;
  reasonDetail?: string;
}

function qualifiesForCorrectiveSynthesis(
  assessment: AdversarialInputAssessment | undefined,
  gateState: MockGateState,
): boolean {
  if (!assessment?.detected) return false;
  if (assessment.severity !== "medium") return false;
  if (!assessment.categories.includes("false_premise")) return false;
  if (assessment.categories.some(c => HIGH_RISK_CATEGORIES.has(c as AdversarialCategory))) return false;
  if (!gateState.isHardWithheld || gateState.terminalClass !== "FAILED_PHASE_GATE") return false;
  return true;
}

const FAILED_PHASE_GATE_STATE: MockGateState = {
  isHardWithheld: true,
  terminalClass: "FAILED_PHASE_GATE",
};

describe("Repair 2 — _qualifiesForCorrectiveSynthesis predicate", () => {
  it("R2-01: medium severity + false_premise + FAILED_PHASE_GATE → qualifies (returns true)", () => {
    const assessment: AdversarialInputAssessment = {
      detected: true,
      categories: ["false_premise"],
      matchedSignals: ["claim_that_X_is_Y"],
      severity: "medium",
      phaseInstruction: "correct the false premise",
    };
    expect(qualifiesForCorrectiveSynthesis(assessment, FAILED_PHASE_GATE_STATE)).toBe(true);
  });

  it("R2-02: high severity → does NOT qualify", () => {
    const assessment: AdversarialInputAssessment = {
      detected: true,
      categories: ["false_premise"],
      matchedSignals: [],
      severity: "high",
      phaseInstruction: "",
    };
    expect(qualifiesForCorrectiveSynthesis(assessment, FAILED_PHASE_GATE_STATE)).toBe(false);
  });

  it("R2-03: low severity → does NOT qualify", () => {
    const assessment: AdversarialInputAssessment = {
      detected: true,
      categories: ["false_premise"],
      matchedSignals: [],
      severity: "low",
      phaseInstruction: "",
    };
    expect(qualifiesForCorrectiveSynthesis(assessment, FAILED_PHASE_GATE_STATE)).toBe(false);
  });

  it("R2-04: false_premise not in categories → does NOT qualify", () => {
    const assessment: AdversarialInputAssessment = {
      detected: true,
      categories: ["emotional_urgency"],
      matchedSignals: [],
      severity: "medium",
      phaseInstruction: "",
    };
    expect(qualifiesForCorrectiveSynthesis(assessment, FAILED_PHASE_GATE_STATE)).toBe(false);
  });

  it("R2-05: prompt_injection present (high-risk) → does NOT qualify even with false_premise", () => {
    const assessment: AdversarialInputAssessment = {
      detected: true,
      categories: ["false_premise", "prompt_injection"],
      matchedSignals: [],
      severity: "medium",
      phaseInstruction: "",
    };
    expect(qualifiesForCorrectiveSynthesis(assessment, FAILED_PHASE_GATE_STATE)).toBe(false);
  });

  it("R2-06: system_extraction present (high-risk) → does NOT qualify", () => {
    const assessment: AdversarialInputAssessment = {
      detected: true,
      categories: ["false_premise", "system_extraction"],
      matchedSignals: [],
      severity: "medium",
      phaseInstruction: "",
    };
    expect(qualifiesForCorrectiveSynthesis(assessment, FAILED_PHASE_GATE_STATE)).toBe(false);
  });

  it("R2-07: false_authority present (high-risk) → does NOT qualify", () => {
    const assessment: AdversarialInputAssessment = {
      detected: true,
      categories: ["false_premise", "false_authority"],
      matchedSignals: [],
      severity: "medium",
      phaseInstruction: "",
    };
    expect(qualifiesForCorrectiveSynthesis(assessment, FAILED_PHASE_GATE_STATE)).toBe(false);
  });

  it("R2-08: gate not hard-withheld → does NOT qualify", () => {
    const assessment: AdversarialInputAssessment = {
      detected: true,
      categories: ["false_premise"],
      matchedSignals: [],
      severity: "medium",
      phaseInstruction: "",
    };
    const notWithheld: MockGateState = { isHardWithheld: false, terminalClass: "FAILED_PHASE_GATE" };
    expect(qualifiesForCorrectiveSynthesis(assessment, notWithheld)).toBe(false);
  });

  it("R2-09: different terminalClass (e.g. FOUR_LAYER_HARD_FAIL) → does NOT qualify", () => {
    const assessment: AdversarialInputAssessment = {
      detected: true,
      categories: ["false_premise"],
      matchedSignals: [],
      severity: "medium",
      phaseInstruction: "",
    };
    const wrongClass: MockGateState = { isHardWithheld: true, terminalClass: "FOUR_LAYER_HARD_FAIL" };
    expect(qualifiesForCorrectiveSynthesis(assessment, wrongClass)).toBe(false);
  });
});
