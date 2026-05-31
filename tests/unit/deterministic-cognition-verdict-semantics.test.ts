import { describe, test, expect } from "vitest";
import {
  determineAdversarialVerdict,
  runDeterministicSelection,
  computeConfidenceLevel,
  computeOutputStatus,
  computeTrustState,
  computeFragilitySignals,
  isCriticalAssumption,
  computeCompositeScore,
  type AdversarialResult,
  type Hypothesis,
  type SelectionState,
  type UncertaintyMap,
} from "../../server/lib/runtime/deterministic-cognition";

function makeHypothesis(overrides: Partial<Hypothesis> = {}): Hypothesis {
  return {
    id: "h1",
    summary: "Test hypothesis summary for scenario analysis",
    assumptions: ["assumption A"],
    supporting_evidence: ["evidence A", "evidence B"],
    risk: "primary risk of failure under edge cases",
    disconfirmers: ["if X then false"],
    scores: { evidence_support: 7, assumption_fragility: 3, explanatory_power: 6, constraint_fit: 7 },
    adversarial_result: { contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: false, verdict: "pass", fragilitySignals: [] },
    composite_score: computeCompositeScore({ evidence_support: 7, assumption_fragility: 3, explanatory_power: 6, constraint_fit: 7 }),
    ...overrides,
  };
}

function makeResult(overrides: Partial<Omit<AdversarialResult, "verdict" | "fragilitySignals">> = {}) {
  return {
    contradiction: false,
    unsupported_assumption: false,
    inferior_explanation: false,
    scenario_failure: false,
    ...overrides,
  };
}

// ──────────────────────────────────────────────────────────────────
// isCriticalAssumption
// ──────────────────────────────────────────────────────────────────
describe("isCriticalAssumption", () => {
  test("returns true when hypothesis has zero supporting evidence", () => {
    expect(isCriticalAssumption({ supporting_evidence: [] })).toBe(true);
  });

  test("returns false when hypothesis has at least one supporting evidence item", () => {
    expect(isCriticalAssumption({ supporting_evidence: ["evidence A"] })).toBe(false);
    expect(isCriticalAssumption({ supporting_evidence: ["A", "B", "C"] })).toBe(false);
  });
});

// ──────────────────────────────────────────────────────────────────
// determineAdversarialVerdict — v2 PASS/CONDITIONAL/FAIL semantics
// ──────────────────────────────────────────────────────────────────
describe("determineAdversarialVerdict v2", () => {
  test("returns 'pass' when all flags are false", () => {
    expect(determineAdversarialVerdict(makeResult())).toBe("pass");
  });

  test("returns 'fail' for contradiction regardless of other flags", () => {
    expect(determineAdversarialVerdict(makeResult({ contradiction: true }))).toBe("fail");
    expect(determineAdversarialVerdict(makeResult({ contradiction: true, scenario_failure: true }))).toBe("fail");
  });

  test("returns 'fail' for inferior_explanation regardless of other flags", () => {
    expect(determineAdversarialVerdict(makeResult({ inferior_explanation: true }))).toBe("fail");
  });

  test("scenario_failure alone → 'conditional' (NOT 'fail') — core regression guard", () => {
    const verdict = determineAdversarialVerdict(makeResult({ scenario_failure: true }));
    expect(verdict).toBe("conditional");
    expect(verdict).not.toBe("fail");
  });

  test("scenario_failure + unsupported_assumption with evidence → 'conditional'", () => {
    const h = makeHypothesis({ supporting_evidence: ["evidence A"] });
    const verdict = determineAdversarialVerdict(makeResult({ scenario_failure: true, unsupported_assumption: true }), h);
    expect(verdict).toBe("conditional");
  });

  test("unsupported_assumption with zero supporting evidence → 'fail' (critical assumption)", () => {
    const h = makeHypothesis({ supporting_evidence: [] });
    const verdict = determineAdversarialVerdict(makeResult({ unsupported_assumption: true }), h);
    expect(verdict).toBe("fail");
  });

  test("unsupported_assumption with supporting evidence → 'conditional' (non-critical assumption)", () => {
    const h = makeHypothesis({ supporting_evidence: ["evidence A", "evidence B"] });
    const verdict = determineAdversarialVerdict(makeResult({ unsupported_assumption: true }), h);
    expect(verdict).toBe("conditional");
  });

  test("unsupported_assumption with no hypothesis provided → 'fail' (safe default)", () => {
    const verdict = determineAdversarialVerdict(makeResult({ unsupported_assumption: true }));
    expect(verdict).toBe("fail");
  });

  test("patent non-regression: 'partial' never appears in verdict", () => {
    const allCombinations = [
      makeResult(),
      makeResult({ scenario_failure: true }),
      makeResult({ unsupported_assumption: true }),
      makeResult({ contradiction: true }),
      makeResult({ inferior_explanation: true }),
      makeResult({ scenario_failure: true, unsupported_assumption: true }),
    ];
    for (const r of allCombinations) {
      const verdict = determineAdversarialVerdict(r);
      expect(verdict).not.toBe("partial");
      expect(["pass", "conditional", "fail"]).toContain(verdict);
    }
  });
});

// ──────────────────────────────────────────────────────────────────
// computeFragilitySignals
// ──────────────────────────────────────────────────────────────────
describe("computeFragilitySignals", () => {
  test("returns empty array for 'pass' verdict", () => {
    expect(computeFragilitySignals(makeResult(), "pass", makeHypothesis())).toEqual([]);
  });

  test("returns empty array for 'fail' verdict", () => {
    expect(computeFragilitySignals(makeResult({ contradiction: true }), "fail", makeHypothesis())).toEqual([]);
  });

  test("returns scenario fragility signal when scenario_failure is true and conditional", () => {
    const h = makeHypothesis({ risk: "system failure under load" });
    const signals = computeFragilitySignals(makeResult({ scenario_failure: true }), "conditional", h);
    expect(signals.length).toBeGreaterThan(0);
    expect(signals[0]).toContain("system failure under load");
  });

  test("returns assumption fragility signal when unsupported_assumption is true and conditional", () => {
    const h = makeHypothesis({ assumptions: ["market will recover"] });
    const signals = computeFragilitySignals(makeResult({ unsupported_assumption: true }), "conditional", h);
    expect(signals.some(s => s.includes("market will recover"))).toBe(true);
  });

  test("returns both signals when both scenario_failure and unsupported_assumption are true", () => {
    const h = makeHypothesis({ risk: "edge case failure", assumptions: ["users cooperate"] });
    const signals = computeFragilitySignals(makeResult({ scenario_failure: true, unsupported_assumption: true }), "conditional", h);
    expect(signals.length).toBe(2);
  });
});

// ──────────────────────────────────────────────────────────────────
// runDeterministicSelection — best_available_conditional
// ──────────────────────────────────────────────────────────────────
describe("runDeterministicSelection", () => {
  function makeConditionalHypothesis(id: string, score: number): Hypothesis {
    return makeHypothesis({
      id,
      composite_score: score,
      adversarial_result: { contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: true, verdict: "conditional", fragilitySignals: ["Scenario fragility: primary risk"] },
    });
  }

  function makePassHypothesis(id: string, score: number): Hypothesis {
    return makeHypothesis({
      id,
      composite_score: score,
      adversarial_result: { contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: false, verdict: "pass", fragilitySignals: [] },
    });
  }

  function makeFailHypothesis(id: string, score: number): Hypothesis {
    return makeHypothesis({
      id,
      composite_score: score,
      adversarial_result: { contradiction: true, unsupported_assumption: false, inferior_explanation: false, scenario_failure: false, verdict: "fail", fragilitySignals: [] },
    });
  }

  test("all conditional → best_available_conditional with hypothesis selected", () => {
    const h1 = makeConditionalHypothesis("h1", 7.5);
    const h2 = makeConditionalHypothesis("h2", 6.0);
    const result = runDeterministicSelection([h1, h2]);

    expect(result.selection_mode).toBe("best_available_conditional");
    expect(result.selected_hypothesis_id).toBe("h1");
    expect(result.forced_multi_outcome).toBe(false);
    expect(result.selected_object_type).toBe("hypothesis");
  });

  test("core regression: all conditional → NOT selection_failed, NOT null selected_hypothesis_id", () => {
    const h1 = makeConditionalHypothesis("h1", 8.0);
    const h2 = makeConditionalHypothesis("h2", 5.0);
    const result = runDeterministicSelection([h1, h2]);

    expect(result.selection_mode).not.toBe("selection_failed");
    expect(result.selected_hypothesis_id).not.toBeNull();
    expect(result.forced_multi_outcome).toBe(false);
  });

  test("all fail → selection_failed with no selected hypothesis", () => {
    const h1 = makeFailHypothesis("h1", 7.0);
    const h2 = makeFailHypothesis("h2", 6.0);
    const result = runDeterministicSelection([h1, h2]);

    expect(result.selection_mode).toBe("selection_failed");
    expect(result.selected_hypothesis_id).toBeNull();
    expect(result.forced_multi_outcome).toBe(false);
  });

  test("mix of pass and conditional → selects from pass hypotheses (prefers pass)", () => {
    const pass1 = makePassHypothesis("h1", 6.0);
    const cond1 = makeConditionalHypothesis("h2", 8.0);
    const result = runDeterministicSelection([pass1, cond1]);

    expect(result.selected_hypothesis_id).toBe("h1");
    expect(result.selection_mode).toBe("single_hypothesis_selected");
  });

  test("single clear winner pass → single_hypothesis_selected", () => {
    const h1 = makePassHypothesis("h1", 8.0);
    const h2 = makePassHypothesis("h2", 4.0);
    const result = runDeterministicSelection([h1, h2]);

    expect(result.selection_mode).toBe("single_hypothesis_selected");
    expect(result.selected_hypothesis_id).toBe("h1");
  });

  test("pass hypotheses with gap < 1.0 → meta_conclusion_selected", () => {
    const h1 = makePassHypothesis("h1", 7.5);
    const h2 = makePassHypothesis("h2", 7.0);
    const result = runDeterministicSelection([h1, h2]);

    expect(result.selection_mode).toBe("meta_conclusion_selected");
    expect(result.forced_multi_outcome).toBe(true);
    expect(result.selected_hypothesis_id).toBeNull();
  });

  test("all conditional with gap < 1.0 → best_available_conditional (no meta-conclusion)", () => {
    const h1 = makeConditionalHypothesis("h1", 7.5);
    const h2 = makeConditionalHypothesis("h2", 7.0);
    const result = runDeterministicSelection([h1, h2]);

    expect(result.selection_mode).toBe("best_available_conditional");
    expect(result.selected_hypothesis_id).toBe("h1");
    expect(result.forced_multi_outcome).toBe(false);
  });
});

// ──────────────────────────────────────────────────────────────────
// computeOutputStatus — advisory for best_available_conditional
// ──────────────────────────────────────────────────────────────────
describe("computeOutputStatus", () => {
  function makeSelectionState(overrides: Partial<SelectionState> = {}): SelectionState {
    return {
      selected_hypothesis_id: null,
      competing_hypothesis_ids: [],
      selection_reason: "",
      forced_multi_outcome: false,
      selection_mode: "selection_failed",
      selected_object_type: "none",
      selection_blockers: [],
      ...overrides,
    };
  }

  test("best_available_conditional → 'advisory' (core regression guard)", () => {
    const h1 = makeHypothesis({
      id: "h1",
      adversarial_result: { contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: true, verdict: "conditional", fragilitySignals: [] },
    });
    h1.composite_score = computeCompositeScore(h1.scores);
    const ss = makeSelectionState({ selection_mode: "best_available_conditional", selected_hypothesis_id: "h1", selected_object_type: "hypothesis" });
    expect(computeOutputStatus(ss, [h1])).toBe("advisory");
  });

  test("certified path: single_hypothesis_selected with pass verdict and low fragility", () => {
    const h1 = makeHypothesis({
      id: "h1",
      scores: { evidence_support: 8, assumption_fragility: 2, explanatory_power: 8, constraint_fit: 8 },
      adversarial_result: { contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: false, verdict: "pass", fragilitySignals: [] },
    });
    h1.composite_score = computeCompositeScore(h1.scores);
    const ss = makeSelectionState({ selection_mode: "single_hypothesis_selected", selected_hypothesis_id: "h1", selected_object_type: "hypothesis" });
    expect(computeOutputStatus(ss, [h1])).toBe("certified");
  });

  test("selection_failed → 'degraded'", () => {
    const ss = makeSelectionState({ selection_mode: "selection_failed", forced_multi_outcome: false });
    expect(computeOutputStatus(ss, [])).toBe("degraded");
  });

  test("forced_multi_outcome → 'degraded'", () => {
    const ss = makeSelectionState({ selection_mode: "meta_conclusion_selected", forced_multi_outcome: true });
    expect(computeOutputStatus(ss, [])).toBe("degraded");
  });
});

// ──────────────────────────────────────────────────────────────────
// computeConfidenceLevel — medium ceiling for best_available_conditional
// ──────────────────────────────────────────────────────────────────
describe("computeConfidenceLevel", () => {
  function makeSelectionState(overrides: Partial<SelectionState> = {}): SelectionState {
    return {
      selected_hypothesis_id: null,
      competing_hypothesis_ids: [],
      selection_reason: "",
      forced_multi_outcome: false,
      selection_mode: "selection_failed",
      selected_object_type: "none",
      selection_blockers: [],
      ...overrides,
    };
  }

  test("best_available_conditional with low fragility → 'medium' ceiling (not 'high')", () => {
    const h1 = makeHypothesis({ id: "h1", scores: { evidence_support: 8, assumption_fragility: 2, explanatory_power: 8, constraint_fit: 8 } });
    const ss = makeSelectionState({ selection_mode: "best_available_conditional", selected_hypothesis_id: "h1" });
    const level = computeConfidenceLevel(ss, [h1]);
    expect(level).toBe("medium");
    expect(level).not.toBe("high");
  });

  test("best_available_conditional with high fragility → 'low'", () => {
    const h1 = makeHypothesis({ id: "h1", scores: { evidence_support: 8, assumption_fragility: 8, explanatory_power: 8, constraint_fit: 8 } });
    const ss = makeSelectionState({ selection_mode: "best_available_conditional", selected_hypothesis_id: "h1" });
    expect(computeConfidenceLevel(ss, [h1])).toBe("low");
  });

  test("single_hypothesis_selected with low fragility → 'high'", () => {
    const h1 = makeHypothesis({ id: "h1", scores: { evidence_support: 8, assumption_fragility: 2, explanatory_power: 8, constraint_fit: 8 } });
    const ss = makeSelectionState({ selection_mode: "single_hypothesis_selected", selected_hypothesis_id: "h1" });
    expect(computeConfidenceLevel(ss, [h1])).toBe("high");
  });

  test("selection_failed → 'low'", () => {
    const ss = makeSelectionState({ selection_mode: "selection_failed" });
    expect(computeConfidenceLevel(ss, [])).toBe("low");
  });

  test("forced_multi_outcome → 'low'", () => {
    const ss = makeSelectionState({ selection_mode: "meta_conclusion_selected", forced_multi_outcome: true });
    expect(computeConfidenceLevel(ss, [])).toBe("low");
  });
});
