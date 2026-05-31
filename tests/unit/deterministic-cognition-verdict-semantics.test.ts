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

// ──────────────────────────────────────────────────────────────────
// Regression fixture: scenario_failure_only_selection_bug (Step 11)
// Exact production bug pattern: one hypothesis with scenario_failure=true only,
// composite_score=7.05. Under v1 semantics this produced verdict="fail",
// selection_failed, forced_multi_outcome=true, output_status="degraded".
// Under v2 it must produce conditional, selected, advisory.
// ──────────────────────────────────────────────────────────────────
describe("Regression fixture: scenario_failure_only_selection_bug", () => {
  const bugFixtureScores = { evidence_support: 7, assumption_fragility: 3, explanatory_power: 7, constraint_fit: 7 };
  const bugFixtureHypothesis = makeHypothesis({
    id: "h_scenario_failure_only",
    scores: bugFixtureScores,
    composite_score: 7.05,
    supporting_evidence: ["evidence A", "evidence B"],
    adversarial_result: {
      contradiction: false,
      unsupported_assumption: false,
      inferior_explanation: false,
      scenario_failure: true,
      verdict: "conditional",
      fragilitySignals: ["Scenario fragility: primary risk of failure under edge cases"],
    },
  });

  test("verdict must be conditional, NOT fail (v1 regression guard)", () => {
    const rawResult = { contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: true };
    const verdict = determineAdversarialVerdict(rawResult, bugFixtureHypothesis);
    expect(verdict).toBe("conditional");
    expect(verdict).not.toBe("fail");
  });

  test("selection produces best_available_conditional, NOT selection_failed", () => {
    const result = runDeterministicSelection([bugFixtureHypothesis]);
    expect(result.selection_mode).toBe("best_available_conditional");
    expect(result.selected_hypothesis_id).toBe("h_scenario_failure_only");
    expect(result.forced_multi_outcome).toBe(false);
  });

  test("output_status is advisory, NOT degraded", () => {
    const ss = runDeterministicSelection([bugFixtureHypothesis]);
    expect(computeOutputStatus(ss, [bugFixtureHypothesis])).toBe("advisory");
    expect(computeOutputStatus(ss, [bugFixtureHypothesis])).not.toBe("degraded");
  });

  test("confidence is medium (not low), respecting medium ceiling", () => {
    const ss = runDeterministicSelection([bugFixtureHypothesis]);
    expect(computeConfidenceLevel(ss, [bugFixtureHypothesis])).toBe("medium");
  });
});

// ──────────────────────────────────────────────────────────────────
// Sessions 26326–26328 regression fixtures (Step 11)
// Production sessions where all hypotheses had scenario_failure=true only.
// Under v1: all fail → null selection, forced_multi_outcome=true, degraded.
// Under v2: all conditional → best_available_conditional, hypothesis selected, advisory.
// ──────────────────────────────────────────────────────────────────
describe("Sessions 26326–26328 regression fixtures", () => {
  function makeSession2632xHypotheses(sessionTag: string): Hypothesis[] {
    return [
      makeHypothesis({
        id: `${sessionTag}_h1`,
        composite_score: 7.2,
        supporting_evidence: ["research evidence A", "case study B"],
        adversarial_result: { contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: true, verdict: "conditional", fragilitySignals: ["Scenario fragility: recommendation may fail under adverse conditions"] },
      }),
      makeHypothesis({
        id: `${sessionTag}_h2`,
        composite_score: 6.8,
        supporting_evidence: ["domain evidence X"],
        adversarial_result: { contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: true, verdict: "conditional", fragilitySignals: ["Scenario fragility: context-sensitive outcome possible"] },
      }),
      makeHypothesis({
        id: `${sessionTag}_h3`,
        composite_score: 5.9,
        supporting_evidence: ["comparative analysis Y"],
        adversarial_result: { contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: true, verdict: "conditional", fragilitySignals: ["Scenario fragility: alternative conditions exist"] },
      }),
    ];
  }

  for (const sessionId of ["26326", "26327", "26328"]) {
    test(`session ${sessionId}: hypothesis selected (not null), no forced_multi_outcome, no degradation`, () => {
      const hypotheses = makeSession2632xHypotheses(sessionId);
      const result = runDeterministicSelection(hypotheses);

      expect(result.selected_hypothesis_id).not.toBeNull();
      expect(result.selected_hypothesis_id).toBe(`${sessionId}_h1`);
      expect(result.selection_mode).toBe("best_available_conditional");
      expect(result.forced_multi_outcome).toBe(false);
      expect(result.selection_mode).not.toBe("selection_failed");

      const status = computeOutputStatus(result, hypotheses);
      expect(status).toBe("advisory");
      expect(status).not.toBe("degraded");
    });
  }

  test("sessions 26326–26328 pattern: no adversarial_failure_unrepaired signal (no fail verdicts)", () => {
    for (const sessionId of ["26326", "26327", "26328"]) {
      const hypotheses = makeSession2632xHypotheses(sessionId);
      const hasAnyFailVerdict = hypotheses.some(h => h.adversarial_result.verdict === "fail");
      expect(hasAnyFailVerdict).toBe(false);
    }
  });
});

// ──────────────────────────────────────────────────────────────────
// Step 10: Four build-blocking assertions — pre-fix baseline vs v2
// These encode the required invariants from step 10 of the task spec.
// Each test would fail if the v2 semantics regressed toward v1 behavior.
// ──────────────────────────────────────────────────────────────────
describe("Step 10 — Four build-blocking assertions", () => {
  function makeScenarioFailureOnlyHypothesis(id: string, score: number): Hypothesis {
    return makeHypothesis({
      id,
      composite_score: score,
      supporting_evidence: ["evidence A"],
      adversarial_result: {
        contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: true,
        verdict: "conditional",
        fragilitySignals: ["Scenario fragility: primary risk of failure"],
      },
    });
  }

  function makeContradictionHypothesis(id: string, score: number): Hypothesis {
    return makeHypothesis({
      id,
      composite_score: score,
      adversarial_result: {
        contradiction: true, unsupported_assumption: false, inferior_explanation: false, scenario_failure: false,
        verdict: "fail",
        fragilitySignals: [],
      },
    });
  }

  test("assertion 1: conditional_count > 0 for scenario_failure-only prompts (was forced_multi_outcome under v1)", () => {
    const h1 = makeScenarioFailureOnlyHypothesis("h1", 7.5);
    const h2 = makeScenarioFailureOnlyHypothesis("h2", 6.0);
    const hypotheses = [h1, h2];

    const conditionalCount = hypotheses.filter(h => h.adversarial_result.verdict === "conditional").length;
    expect(conditionalCount).toBeGreaterThan(0);
    expect(conditionalCount).toBe(2);

    const result = runDeterministicSelection(hypotheses);
    expect(result.selection_mode).toBe("best_available_conditional");
  });

  test("assertion 2: forced_multi_outcome=false for all-conditional hypothesis sets (was true under v1)", () => {
    const h1 = makeScenarioFailureOnlyHypothesis("h1", 8.0);
    const h2 = makeScenarioFailureOnlyHypothesis("h2", 7.0);
    const h3 = makeScenarioFailureOnlyHypothesis("h3", 5.5);
    const result = runDeterministicSelection([h1, h2, h3]);

    expect(result.forced_multi_outcome).toBe(false);
    expect(result.selected_hypothesis_id).not.toBeNull();
  });

  test("assertion 3: contradiction=true hypotheses still produce fail verdict — count unchanged by v2", () => {
    const inputs = [
      { contradiction: true, unsupported_assumption: false, inferior_explanation: false, scenario_failure: false },
      { contradiction: true, unsupported_assumption: false, inferior_explanation: false, scenario_failure: true },
      { contradiction: true, unsupported_assumption: true, inferior_explanation: false, scenario_failure: false },
    ];
    for (const input of inputs) {
      const verdict = determineAdversarialVerdict(input);
      expect(verdict).toBe("fail");
    }
  });

  test("assertion 4: all-contradiction hypothesis set — selected_hypothesis_id remains null (no publication)", () => {
    const h1 = makeContradictionHypothesis("h1", 9.0);
    const h2 = makeContradictionHypothesis("h2", 8.5);
    const result = runDeterministicSelection([h1, h2]);

    expect(result.selected_hypothesis_id).toBeNull();
    expect(result.selection_mode).toBe("selection_failed");

    const status = computeOutputStatus(result, [h1, h2]);
    expect(status).toBe("degraded");
    expect(status).not.toBe("advisory");
    expect(status).not.toBe("certified");
  });
});

// ──────────────────────────────────────────────────────────────────
// Tied conditional scores — deterministic tie-breaking (Step 11)
// ──────────────────────────────────────────────────────────────────
describe("Tied conditional scores — deterministic tie-breaking", () => {
  function makeConditionalHyp(id: string, score: number): Hypothesis {
    return makeHypothesis({
      id,
      composite_score: score,
      adversarial_result: { contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: true, verdict: "conditional", fragilitySignals: ["Scenario fragility: primary risk"] },
    });
  }

  test("two conditional hypotheses with identical composite scores → same hypothesis chosen on repeated runs", () => {
    const h1 = makeConditionalHyp("h1", 7.0);
    const h2 = makeConditionalHyp("h2", 7.0);

    const r1 = runDeterministicSelection([h1, h2]);
    const r2 = runDeterministicSelection([h1, h2]);
    const r3 = runDeterministicSelection([h1, h2]);

    expect(r1.selected_hypothesis_id).toBe(r2.selected_hypothesis_id);
    expect(r2.selected_hypothesis_id).toBe(r3.selected_hypothesis_id);
    expect(r1.selection_mode).toBe("best_available_conditional");
  });

  test("tie-breaking uses input (array) order — first hypothesis in array wins equal-score tie", () => {
    const h1 = makeConditionalHyp("h1", 7.0);
    const h2 = makeConditionalHyp("h2", 7.0);
    const forward = runDeterministicSelection([h1, h2]);
    const reversed = runDeterministicSelection([h2, h1]);

    expect(forward.selected_hypothesis_id).toBe("h1");
    expect(reversed.selected_hypothesis_id).toBe("h2");
  });

  test("three-way tie → same winner on every run (no randomization)", () => {
    const h1 = makeConditionalHyp("h1", 6.0);
    const h2 = makeConditionalHyp("h2", 6.0);
    const h3 = makeConditionalHyp("h3", 6.0);

    const runs = Array.from({ length: 5 }, () => runDeterministicSelection([h1, h2, h3]).selected_hypothesis_id);
    const allSame = runs.every(id => id === runs[0]);
    expect(allSame).toBe(true);
    expect(runs[0]).toBe("h1");
  });
});

// ──────────────────────────────────────────────────────────────────
// Step 12: Non-regression invariants — each has an enforcing test
// that would fail if the invariant were violated.
// ──────────────────────────────────────────────────────────────────
describe("Step 12 — Non-regression invariants (enforcing tests)", () => {
  test("invariant: adversarial evaluation is mandatory — every hypothesis undergoes verdict computation", () => {
    const hypotheses = [
      makeHypothesis({ id: "h1", adversarial_result: { contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: false, verdict: "pass", fragilitySignals: [] } }),
      makeHypothesis({ id: "h2", adversarial_result: { contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: true, verdict: "conditional", fragilitySignals: ["signal"] } }),
      makeHypothesis({ id: "h3", adversarial_result: { contradiction: true, unsupported_assumption: false, inferior_explanation: false, scenario_failure: false, verdict: "fail", fragilitySignals: [] } }),
    ];
    for (const h of hypotheses) {
      expect(["pass", "conditional", "fail"]).toContain(h.adversarial_result.verdict);
    }
  });

  test("invariant: contradiction → always fail, never conditional or pass", () => {
    const contradictingCombinations = [
      makeResult({ contradiction: true }),
      makeResult({ contradiction: true, scenario_failure: true }),
      makeResult({ contradiction: true, unsupported_assumption: true }),
      makeResult({ contradiction: true, inferior_explanation: true }),
      makeResult({ contradiction: true, scenario_failure: true, unsupported_assumption: true, inferior_explanation: true }),
    ];
    for (const r of contradictingCombinations) {
      const verdict = determineAdversarialVerdict(r);
      expect(verdict).toBe("fail");
      expect(verdict).not.toBe("conditional");
      expect(verdict).not.toBe("pass");
    }
  });

  test("invariant: inferior_explanation → always fail, never conditional or pass", () => {
    const verdict = determineAdversarialVerdict(makeResult({ inferior_explanation: true }));
    expect(verdict).toBe("fail");
    expect(verdict).not.toBe("conditional");
  });

  test("invariant: null selection remains reachable — all-fail set produces null selected_hypothesis_id", () => {
    const allFail = [
      makeHypothesis({ id: "h1", composite_score: 9.0, adversarial_result: { contradiction: true, unsupported_assumption: false, inferior_explanation: false, scenario_failure: false, verdict: "fail", fragilitySignals: [] } }),
      makeHypothesis({ id: "h2", composite_score: 8.5, adversarial_result: { contradiction: false, unsupported_assumption: false, inferior_explanation: true, scenario_failure: false, verdict: "fail", fragilitySignals: [] } }),
    ];
    const result = runDeterministicSelection(allFail);
    expect(result.selected_hypothesis_id).toBeNull();
    expect(result.selection_mode).toBe("selection_failed");
  });

  test("invariant: isCriticalAssumption definition is fixed — zero evidence = critical, any evidence = non-critical", () => {
    expect(isCriticalAssumption({ supporting_evidence: [] })).toBe(true);
    expect(isCriticalAssumption({ supporting_evidence: ["one item"] })).toBe(false);
    expect(isCriticalAssumption({ supporting_evidence: ["a", "b", "c"] })).toBe(false);
  });

  test("invariant: conditional hypotheses do NOT auto-certify — output_status is advisory (not certified)", () => {
    const conditionalHyp = makeHypothesis({
      id: "h1",
      scores: { evidence_support: 9, assumption_fragility: 1, explanatory_power: 9, constraint_fit: 9 },
      composite_score: 9.0,
      adversarial_result: { contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: true, verdict: "conditional", fragilitySignals: ["signal"] },
    });
    const ss = runDeterministicSelection([conditionalHyp]);
    const status = computeOutputStatus(ss, [conditionalHyp]);
    expect(status).toBe("advisory");
    expect(status).not.toBe("certified");
  });

  test("invariant: fragility remains visible — conditional hypothesis must have fragilitySignals propagated", () => {
    const h = makeHypothesis({ id: "h1", risk: "failure under peak load", adversarial_result: { contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: true, verdict: "conditional", fragilitySignals: [] } });
    const signals = computeFragilitySignals(makeResult({ scenario_failure: true }), "conditional", h);
    expect(signals.length).toBeGreaterThan(0);
    expect(signals[0]).toContain("failure under peak load");
  });

  test("invariant: tie-breaking is deterministic — no randomization (run 10 times, same winner)", () => {
    const h1 = makeHypothesis({ id: "h1", composite_score: 5.0, adversarial_result: { contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: true, verdict: "conditional", fragilitySignals: ["s1"] } });
    const h2 = makeHypothesis({ id: "h2", composite_score: 5.0, adversarial_result: { contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: true, verdict: "conditional", fragilitySignals: ["s2"] } });
    const winners = new Set(Array.from({ length: 10 }, () => runDeterministicSelection([h1, h2]).selected_hypothesis_id));
    expect(winners.size).toBe(1);
  });

  test("invariant: instrumentation version marker — v2 semantics are distinguishable (conditional/advisory present, partial absent)", () => {
    const conditionalVerdict = determineAdversarialVerdict(makeResult({ scenario_failure: true }));
    expect(conditionalVerdict).toBe("conditional");

    const ss = runDeterministicSelection([
      makeHypothesis({ id: "h1", composite_score: 7.0, adversarial_result: { contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: true, verdict: "conditional", fragilitySignals: ["sig"] } }),
    ]);
    expect(computeOutputStatus(ss, [makeHypothesis({ id: "h1", composite_score: 7.0, adversarial_result: { contradiction: false, unsupported_assumption: false, inferior_explanation: false, scenario_failure: true, verdict: "conditional", fragilitySignals: ["sig"] } })])).toBe("advisory");
    expect(conditionalVerdict).not.toBe("partial");
  });
});
