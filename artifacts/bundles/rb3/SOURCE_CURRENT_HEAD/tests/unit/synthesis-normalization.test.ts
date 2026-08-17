/**
 * Synthesis normalization + canonical schema tests (Task #910).
 *
 * Covers the eight required tests from the task spec:
 *   1. Confidence fix (25 → 0.25)
 *   2. Label drift normalization
 *   3. Full valid output never withheld
 *   4. Missing required field correctly fails
 *   5. Partial recovery vs ambiguous refusal
 *   6. Frozen output (downstream mutation blocked)
 *   7. Truth-fail cases still fail and are logged with exact reasons
 *   8. Fixture parity for genuine failures
 */

import { describe, test, expect, beforeEach, vi } from "vitest";
import {
  normalizeSynthesisOutput,
  isSubstantivelyValid,
  normalizeConfidence,
  freezeCanonicalSynthesis,
  emitSynthesisTrace,
  CANONICAL_SYNTHESIS_FIELDS,
  type CanonicalSynthesisOutput,
} from "../../server/lib/runtime/synthesis-normalization";

const RAW_VALID_LABEL_DRIFT = `
Decision: Proceed with vendor A.
Main Risk: integration timeline slips by two weeks.
Why this is correct: vendor A clears every must-have constraint and the cost delta is bounded.
What would change the answer: if vendor A's reference customer fails their on-site test next week.
What to do next: sign the LOI on Friday and book the integration kickoff.
Confidence: 25
`;

const RAW_FULL_VALID_CANONICAL = `
decision: Ship the v2 redesign on Tuesday.
primary_risk: A regression in checkout could appear during peak hours.
reasoning: Every release-blocking test has passed and the rollback path is verified.
reversal_condition: A P0 bug surfaces in pre-prod canary by Monday EOD.
next_action: Lock the release branch and run the final canary at 14:00.
confidence: 0.82
`;

const RAW_MISSING_REASONING = `
Decision: Buy.
Main Risk: market volatility may erode entry price.
Reversal Condition: a hostile bid appears within two weeks.
Next Action: file the offer letter Monday morning.
Confidence: 70
`;

describe("normalizeConfidence", () => {
  test("coerces 25 to 0.25 (the canonical failure point)", () => {
    expect(normalizeConfidence(25)?.value).toBeCloseTo(0.25, 5);
    expect(normalizeConfidence("25")?.value).toBeCloseTo(0.25, 5);
    expect(normalizeConfidence("25%")?.value).toBeCloseTo(0.25, 5);
  });
  test("preserves already-fractional values", () => {
    expect(normalizeConfidence(0.25)?.value).toBeCloseTo(0.25, 5);
  });
  test("clamps out-of-range values to [0,1]", () => {
    expect(normalizeConfidence(-1)?.value).toBe(0);
    expect(normalizeConfidence(150)?.value).toBe(1);
  });
  test("rejects qualitative labels (semantics unchanged — not coerced)", () => {
    // The boundary-hardening task explicitly forbids changing confidence
    // semantics. Qualitative labels MUST NOT be coerced into numeric scores.
    expect(normalizeConfidence("high")).toBeNull();
    expect(normalizeConfidence("medium")).toBeNull();
    expect(normalizeConfidence("moderately high")).toBeNull();
  });
  test("returns null for unparseable input", () => {
    expect(normalizeConfidence("abc")).toBeNull();
    expect(normalizeConfidence(null)).toBeNull();
    expect(normalizeConfidence(undefined)).toBeNull();
  });
});

describe("normalizeSynthesisOutput — confidence fix", () => {
  test("converts confidence: 25 to 0.25 and delivers", () => {
    const result = normalizeSynthesisOutput({ raw: RAW_VALID_LABEL_DRIFT });
    expect(result.ok).toBe(true);
    expect(result.output).not.toBeNull();
    expect(result.output!.confidence).toBeCloseTo(0.25, 5);
    expect(result.appliedSteps).toContain("confidence_fix");
  });
});

describe("normalizeSynthesisOutput — label drift", () => {
  test("'Main Risk' / 'Why this is correct' / 'What to do next' map to canonical fields", () => {
    const result = normalizeSynthesisOutput({ raw: RAW_VALID_LABEL_DRIFT });
    expect(result.ok).toBe(true);
    expect(result.output!.decision).toMatch(/vendor A/);
    expect(result.output!.primary_risk).toMatch(/integration timeline/);
    expect(result.output!.reasoning).toMatch(/must-have constraint/);
    expect(result.output!.reversal_condition).toMatch(/reference customer/);
    expect(result.output!.next_action).toMatch(/LOI on Friday/);
    expect(result.appliedSteps.some(s => s === "field_recovered_from_label" || s === "field_mapping")).toBe(true);
  });
});

describe("normalizeSynthesisOutput — full valid output never withheld", () => {
  test("structurally complete output passes substantive validation", () => {
    const result = normalizeSynthesisOutput({ raw: RAW_FULL_VALID_CANONICAL });
    expect(result.ok).toBe(true);
    expect(isSubstantivelyValid(result.output).valid).toBe(true);
  });
});

describe("normalizeSynthesisOutput — missing required field", () => {
  test("missing reasoning fails legitimately with exact reason", () => {
    const result = normalizeSynthesisOutput({ raw: RAW_MISSING_REASONING });
    expect(result.ok).toBe(false);
    expect(result.failures.find(f => f.field === "reasoning")).toBeTruthy();
    expect(result.failures.find(f => f.field === "reasoning")?.reasonCode).toBe("missing_field");
  });
});

describe("normalizeSynthesisOutput — partial recovery", () => {
  test("recovers when mapping is unambiguous (label drift)", () => {
    const result = normalizeSynthesisOutput({
      structured: {
        decision: "Buy",
        ["main risk" as never]: "Market volatility",
        ["why this is correct" as never]: "Every constraint is satisfied.",
        ["what would change the answer" as never]: "Hostile bid in two weeks.",
        ["what to do next" as never]: "File the offer Monday.",
        confidence: 70,
      },
    });
    expect(result.ok).toBe(true);
    expect(result.output!.primary_risk).toBe("Market volatility");
    expect(result.output!.confidence).toBeCloseTo(0.7, 5);
  });
  test("refuses to guess when duplicate alias labels conflict on a value", () => {
    // Both "main risk" and "primary risk" provided with DIFFERENT values —
    // the mapping is ambiguous and the system MUST fail rather than pick
    // one. Canonical "primary_risk" is not provided to break the tie.
    const result = normalizeSynthesisOutput({
      structured: {
        decision: "Buy",
        ["main risk" as never]: "Market volatility",
        ["primary risk" as never]: "Vendor bankruptcy",
        reasoning: "All gates pass.",
        ["what would change the answer" as never]: "Hostile bid in two weeks.",
        ["what to do next" as never]: "File the offer Monday.",
        confidence: 70,
      },
    });
    expect(result.ok).toBe(false);
    const f = result.failures.find(x => x.field === "primary_risk");
    expect(f).toBeTruthy();
    expect(f!.detail).toMatch(/conflicting label/);
  });

  test("canonical key wins over conflicting aliases (no false ambiguity)", () => {
    // When the canonical "primary_risk" key is provided, secondary aliases
    // are treated as redundant — not as conflicts.
    const result = normalizeSynthesisOutput({
      structured: {
        decision: "Buy",
        primary_risk: "Authoritative risk wins",
        ["main risk" as never]: "Different alias value (ignored)",
        reasoning: "All gates pass.",
        ["what would change the answer" as never]: "Hostile bid in two weeks.",
        ["what to do next" as never]: "File the offer Monday.",
        confidence: 70,
      },
    });
    expect(result.ok).toBe(true);
    expect(result.output!.primary_risk).toBe("Authoritative risk wins");
  });

  test("refuses to guess when mapping is ambiguous (truly missing field)", () => {
    const ambiguous = `
This is a free-form essay with no labeled fields, no headings, and no structure.
There is no way to tell which sentence is the decision, which is the reasoning,
or which is the next action. The system MUST NOT guess.
`;
    const result = normalizeSynthesisOutput({ raw: ambiguous });
    expect(result.ok).toBe(false);
    expect(result.failures.length).toBeGreaterThan(0);
    // Every required field should be reported as missing — no fabrication.
    for (const f of CANONICAL_SYNTHESIS_FIELDS) {
      expect(result.failures.find(x => x.field === f)).toBeTruthy();
    }
  });
});

describe("frozen output", () => {
  test("downstream mutation attempts are blocked", () => {
    const o = freezeCanonicalSynthesis({
      decision: "Ship",
      primary_risk: "Regression",
      reasoning: "All tests pass",
      reversal_condition: "P0 bug appears",
      next_action: "Lock the branch",
      confidence: 0.8,
    });
    expect(Object.isFrozen(o)).toBe(true);
    expect(() => {
      // Strict-mode TypeScript will throw on a frozen mutation.
      (o as unknown as Record<string, unknown>).decision = "Hold";
    }).toThrow();
    // Adding new properties is also blocked.
    expect(() => {
      (o as unknown as Record<string, unknown>).injected_field = "evil";
    }).toThrow();
  });
});

describe("truth-fail cases still fail legitimately", () => {
  test("missing decision is reported with exact field + reason", () => {
    const result = normalizeSynthesisOutput({
      raw: `
Main Risk: foo
Why this is correct: bar
What would change the answer: baz
What to do next: qux
Confidence: 50
`,
    });
    expect(result.ok).toBe(false);
    const f = result.failures.find(x => x.field === "decision");
    expect(f).toBeTruthy();
    expect(f!.reasonCode).toBe("missing_field");
    expect(f!.detail).toMatch(/decision/);
  });

  test("invalid confidence (unparseable) fails legitimately", () => {
    const result = normalizeSynthesisOutput({
      raw: RAW_VALID_LABEL_DRIFT.replace("Confidence: 25", "Confidence: not-a-number"),
    });
    expect(result.ok).toBe(false);
    expect(result.failures.find(f => f.field === "confidence")?.reasonCode).toBe("invalid_confidence");
  });

  test("placeholder values are rejected as not substantively meaningful", () => {
    const result = normalizeSynthesisOutput({
      structured: {
        decision: "TBD",
        primary_risk: "n/a",
        reasoning: "[insert reasoning here]",
        reversal_condition: "unknown",
        next_action: "TODO",
        confidence: 0.5,
      },
    });
    expect(result.ok).toBe(false);
    const codes = new Set(result.failures.map(f => f.reasonCode));
    expect(codes.has("placeholder_field")).toBe(true);
  });
});

describe("isSubstantivelyValid — structural truth checks (contradiction, vacuous risk)", () => {
  test("internal contradiction in decision is a truth fail", () => {
    const r = isSubstantivelyValid({
      decision: "Proceed with the deal. Do not proceed with the deal.",
      primary_risk: "Regulatory rejection within 60 days.",
      reasoning: "All gating conditions are inconclusive but lean negative.",
      reversal_condition: "A regulator approves the structure.",
      next_action: "Pause and seek counsel.",
      confidence: 0.4,
    });
    expect(r.valid).toBe(false);
    expect(r.failures.find(f => f.field === "decision")?.detail).toMatch(/contradiction/);
  });

  test("primary_risk that mirrors the decision verbatim is rejected as vacuous", () => {
    const r = isSubstantivelyValid({
      decision: "Buy",
      primary_risk: "Buy",
      reasoning: "Vendor clears every constraint and the deal is sound.",
      reversal_condition: "A hostile bid appears.",
      next_action: "Sign Friday.",
      confidence: 0.7,
    });
    expect(r.valid).toBe(false);
    expect(r.failures.find(f => f.field === "primary_risk")?.detail).toMatch(/vacuous/);
  });

  test("reasoning that duplicates the decision verbatim is rejected", () => {
    const r = isSubstantivelyValid({
      decision: "Ship Tuesday at 09:00.",
      primary_risk: "Checkout regression at peak hours.",
      reasoning: "Ship Tuesday at 09:00.",
      reversal_condition: "P0 in canary.",
      next_action: "Lock the branch.",
      confidence: 0.8,
    });
    expect(r.valid).toBe(false);
    expect(r.failures.find(f => f.field === "reasoning")?.detail).toMatch(/duplicates/);
  });

  test("internally contradictory reversal_condition is a truth fail", () => {
    const r = isSubstantivelyValid({
      decision: "Hire candidate A.",
      primary_risk: "Onboarding ramp slips by a quarter.",
      reasoning: "Candidate A clears every must-have on the rubric.",
      reversal_condition: "Yes, the references confirm — and no, the references contradict.",
      next_action: "Send offer Monday.",
      confidence: 0.75,
    });
    expect(r.valid).toBe(false);
    expect(r.failures.find(f => f.field === "reversal_condition")).toBeTruthy();
  });

  test("a coherent, non-vacuous canonical output passes", () => {
    const r = isSubstantivelyValid({
      decision: "Proceed with vendor A on the 18-month plan.",
      primary_risk: "Integration timeline slips by two weeks during migration.",
      reasoning: "Vendor A clears every must-have constraint and references stabilized.",
      reversal_condition: "Reference customer fails the on-site test next week.",
      next_action: "Sign the LOI on Friday and book kickoff Monday.",
      confidence: 0.7,
    });
    expect(r.valid).toBe(true);
  });
});

describe("isSubstantivelyValid", () => {
  test("returns valid for a complete canonical output", () => {
    const out: CanonicalSynthesisOutput = {
      decision: "Ship Tuesday.",
      primary_risk: "Checkout regression.",
      reasoning: "All blockers cleared.",
      reversal_condition: "A P0 surfaces in canary.",
      next_action: "Lock the branch at 14:00.",
      confidence: 0.82,
    };
    expect(isSubstantivelyValid(out).valid).toBe(true);
  });
  test("returns invalid with exact failure list when fields are missing", () => {
    const r = isSubstantivelyValid({ decision: "Ship", confidence: 0.5 } as CanonicalSynthesisOutput);
    expect(r.valid).toBe(false);
    expect(r.failures.find(f => f.field === "primary_risk")).toBeTruthy();
    expect(r.failures.find(f => f.field === "reasoning")).toBeTruthy();
  });
  test("rejects out-of-range confidence", () => {
    const r = isSubstantivelyValid({
      decision: "x", primary_risk: "x", reasoning: "x",
      reversal_condition: "x", next_action: "x", confidence: 25,
    });
    expect(r.valid).toBe(false);
    expect(r.failures.find(f => f.field === "confidence")?.reasonCode).toBe("invalid_confidence");
  });
});

describe("emitSynthesisTrace logging", () => {
  test("emits a structured JSON event with required shape", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      emitSynthesisTrace({
        sessionId: 42,
        raw_output: "raw",
        normalized_output: {
          decision: "x", primary_risk: "x", reasoning: "x",
          reversal_condition: "x", next_action: "x", confidence: 0.5,
        },
        normalization_applied: ["confidence_fix"],
        validation_passed: true,
        withheld: false,
      });
      expect(spy).toHaveBeenCalledOnce();
      const payload = JSON.parse((spy.mock.calls[0][0] as string));
      expect(payload.event).toBe("synthesis_normalization_trace");
      expect(payload.normalization_applied).toContain("confidence_fix");
      expect(payload.validation_passed).toBe(true);
      expect(payload.withheld).toBe(false);
      expect(payload.sessionId).toBe(42);
    } finally {
      spy.mockRestore();
    }
  });

  test("withhold trace records exact failure list and blocking validator", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      emitSynthesisTrace({
        sessionId: 99,
        raw_output: "broken",
        normalized_output: null,
        normalization_applied: [],
        validation_passed: false,
        withheld: true,
        failures: [{ field: "reasoning", reasonCode: "missing_field", detail: "field \"reasoning\" missing" }],
        withhold_blocking_validator: "synthesis_normalization_v1.isSubstantivelyValid",
        withhold_recovery_attempted: true,
      });
      const payload = JSON.parse((spy.mock.calls[0][0] as string));
      expect(payload.withheld).toBe(true);
      expect(payload.withhold_blocking_validator).toBe("synthesis_normalization_v1.isSubstantivelyValid");
      expect(payload.failures[0].field).toBe("reasoning");
      expect(payload.withhold_recovery_attempted).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("fixture parity — historical bad outputs remain withheld", () => {
  test("genuinely contradictory output (missing decision) stays a truth fail", () => {
    const r = normalizeSynthesisOutput({
      raw: `
Main Risk: vendor goes bankrupt.
Why this is correct: vendor's references all check out.
What would change the answer: bankruptcy filing surfaces.
What to do next: sign Friday.
Confidence: 60
`,
    });
    expect(r.ok).toBe(false);
    expect(r.failures.find(f => f.field === "decision")?.reasonCode).toBe("missing_field");
  });

  test("historical false-withhold case (label drift + 'confidence: 25') now delivers", () => {
    const r = normalizeSynthesisOutput({ raw: RAW_VALID_LABEL_DRIFT });
    expect(r.ok).toBe(true);
    expect(isSubstantivelyValid(r.output).valid).toBe(true);
    expect(r.output!.confidence).toBeCloseTo(0.25, 5);
  });
});
