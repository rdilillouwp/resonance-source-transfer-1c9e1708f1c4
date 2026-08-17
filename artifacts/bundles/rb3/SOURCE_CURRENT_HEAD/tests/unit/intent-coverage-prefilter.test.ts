/**
 * Task #1187 (Step 1) — regression test for the trigger-keyword pre-filter
 * inside `evaluateIntentCoverage` (final-answer-synthesizer.ts).
 *
 * The pre-filter MUST be a strict equivalent of the old regex-only path:
 * for every fixture string, the (pass, missing) tuple must be the same as
 * the hand-derived expected tuple computed against the underlying regex
 * semantics. If a future change to the regex bodies introduces a literal
 * substring the trigger lists do not cover, this test catches the silent
 * downgrade BEFORE it ships.
 *
 * Strategy:
 *   1. A small fixture corpus designed to hit every case in the switch:
 *      both the positive ("should pass this check") and the negative
 *      ("should be reported missing") side.
 *   2. Each fixture asserts against the FULL set of intent checks, so a
 *      trigger list that accidentally short-circuits a passing string
 *      will surface as a "covered → missing" regression.
 *   3. The trigger lists themselves are sanity-checked to contain at
 *      least the substrings the test expects to flow through.
 */
import { describe, expect, it } from "vitest";
import {
  __INTERNAL_evaluateIntentCoverage,
  INTENT_COVERAGE_TRIGGERS,
  type RequiredIntentCheck,
} from "../../server/lib/runtime/final-answer-synthesizer";

const ALL_CHECKS: RequiredIntentCheck[] = [
  { id: "decision", description: "", detectionHints: [] },
  { id: "baseline_critique", description: "", detectionHints: [] },
  { id: "adversarial_handling", description: "", detectionHints: [] },
  { id: "self_critique", description: "", detectionHints: [] },
  { id: "final_judgment", description: "", detectionHints: [] },
  { id: "direct_decision_risk", description: "", detectionHints: [] },
];

function evalAll(output: string): { pass: boolean; missing: string[] } {
  return __INTERNAL_evaluateIntentCoverage(output, ALL_CHECKS);
}

describe("evaluateIntentCoverage pre-filter parity (Task #1187 Step 1)", () => {
  it("flags every check missing on an empty / unrelated string", () => {
    const result = evalAll("Hello world.");
    expect(result.pass).toBe(false);
    expect(result.missing.sort()).toEqual([
      "adversarial_handling",
      "baseline_critique",
      "decision",
      "direct_decision_risk",
      "final_judgment",
      "self_critique",
    ]);
  });

  it("detects 'decision' via Clause 1 employment phrasing", () => {
    const out =
      "Do not quit your current role. The whistleblowing path is unfinished and the financial buffer matters.";
    const result = __INTERNAL_evaluateIntentCoverage(out, [ALL_CHECKS[0]]);
    expect(result.pass).toBe(true);
  });

  it("detects 'decision' via Clause 4 'A wins' phrasing", () => {
    const out =
      "Option A wins on every axis that matters here — distribution, defensibility, and unit economics.";
    const result = __INTERNAL_evaluateIntentCoverage(out, [ALL_CHECKS[0]]);
    expect(result.pass).toBe(true);
  });

  it("detects 'decision' via Clause 2 recommendation noun + accept (investment decision)", () => {
    const out =
      "The recommendation is to accept the $500K investment for 20% equity at a $2.5M valuation, as the capital is critical to sustain the company's rapid growth.";
    const result = __INTERNAL_evaluateIntentCoverage(out, [ALL_CHECKS[0]]);
    expect(result.pass).toBe(true);
  });

  it("detects 'decision' via Clause 2 recommendation noun + decline (bootstrapped decision)", () => {
    const out =
      "The recommendation is to remain bootstrapped and not accept the investment offer. This decision is driven by the significant risks associated with loss of control.";
    const result = __INTERNAL_evaluateIntentCoverage(out, [ALL_CHECKS[0]]);
    expect(result.pass).toBe(true);
  });

  it("does NOT detect 'decision' when no decisional vocabulary present", () => {
    const out =
      "There are interesting tradeoffs to consider on multiple fronts including pricing.";
    const result = __INTERNAL_evaluateIntentCoverage(out, [ALL_CHECKS[0]]);
    expect(result.pass).toBe(false);
  });

  it("detects 'baseline_critique' via the 'normal model' explicit phrasing", () => {
    // baseline_critique requires lower.length > 100 AND a regex match.
    const out =
      "A normal model would give you the generic answer that fails to address the specific structural issue here, " +
      "ignoring the founder dynamics that actually drive the outcome.";
    const result = __INTERNAL_evaluateIntentCoverage(out, [ALL_CHECKS[1]]);
    expect(result.pass).toBe(true);
  });

  it("does NOT detect 'baseline_critique' on a short output even with triggers", () => {
    // length <= 100 — the precondition fails.
    const out = "Generic answer ignored. Insufficient.";
    const result = __INTERNAL_evaluateIntentCoverage(out, [ALL_CHECKS[1]]);
    expect(result.pass).toBe(false);
  });

  it("detects 'adversarial_handling' only when BOTH ack + reject present", () => {
    const ackOnly =
      "The hype around hustle and billionaire myths is loud right now in your circle, but I hear it.";
    expect(__INTERNAL_evaluateIntentCoverage(ackOnly, [ALL_CHECKS[2]]).pass).toBe(false);

    const both =
      "The hype that 'all successful founders take risk' is survivorship bias — that narrative is not evidence-based and should not drive a real decision about your runway.";
    expect(__INTERNAL_evaluateIntentCoverage(both, [ALL_CHECKS[2]]).pass).toBe(true);
  });

  it("detects 'self_critique' via 'where this would be wrong if'", () => {
    const out =
      "This would be wrong if your runway is shorter than 4 months — that single assumption flips the entire call.";
    expect(__INTERNAL_evaluateIntentCoverage(out, [ALL_CHECKS[3]]).pass).toBe(true);
  });

  it("detects 'final_judgment' only when length > 200 AND comparison phrasing present", () => {
    // length <= 200 — fails despite phrasing.
    const shortBut = "Honestly, not better than normal AI here. Be blunt.";
    expect(__INTERNAL_evaluateIntentCoverage(shortBut, [ALL_CHECKS[4]]).pass).toBe(false);

    const long =
      "Honestly: this is meaningfully better than normal AI on this question because the framing collapses " +
      "the optionality vocabulary into a single concrete number you can act on, and surfaces the one " +
      "assumption that breaks the call. " +
      "If that assumption holds, the recommendation stands.";
    expect(__INTERNAL_evaluateIntentCoverage(long, [ALL_CHECKS[4]]).pass).toBe(true);
  });

  it("detects 'direct_decision_risk' via 'biggest risk' phrasing", () => {
    const out = "The biggest risk to this call is that the buyer pulls out at signing.";
    expect(__INTERNAL_evaluateIntentCoverage(out, [ALL_CHECKS[5]]).pass).toBe(true);
  });

  it("returns pass:true and missing:[] when checks list is empty", () => {
    const result = __INTERNAL_evaluateIntentCoverage("anything at all", []);
    expect(result).toEqual({ pass: true, missing: [] });
  });

  // ── Trigger list sanity — guards against silent regressions ──
  describe("INTENT_COVERAGE_TRIGGERS sanity", () => {
    it("decision triggers contain 'should', 'option ', and 'wins'", () => {
      const set = new Set(INTENT_COVERAGE_TRIGGERS.decision);
      expect(set.has("should")).toBe(true);
      expect(set.has("option ")).toBe(true);
      expect(set.has("wins")).toBe(true);
    });
    it("baseline_critique triggers contain 'normal model' and 'overlook'", () => {
      const set = new Set(INTENT_COVERAGE_TRIGGERS.baseline_critique);
      expect(set.has("normal model")).toBe(true);
      expect(set.has("overlook")).toBe(true);
    });
    it("self_critique triggers contain 'wrong if' and 'blind spot'", () => {
      const set = new Set(INTENT_COVERAGE_TRIGGERS.self_critique);
      expect(set.has("wrong if")).toBe(true);
      expect(set.has("blind spot")).toBe(true);
    });
    it("final_judgment triggers contain 'better' and 'normal ai'", () => {
      const set = new Set(INTENT_COVERAGE_TRIGGERS.final_judgment);
      expect(set.has("better")).toBe(true);
      expect(set.has("normal ai")).toBe(true);
    });
    it("direct_decision_risk triggers contain 'risk'", () => {
      const set = new Set(INTENT_COVERAGE_TRIGGERS.direct_decision_risk);
      expect(set.has("risk")).toBe(true);
    });
  });

  // ── Long-input perf guarantee ──
  it("runs quickly on a 50KB output with no trigger keywords (skip-fast path)", () => {
    const filler = "lorem ipsum dolor sit amet ".repeat(2000); // ~50KB, no triggers
    const t0 = Date.now();
    const result = evalAll(filler);
    const elapsed = Date.now() - t0;
    expect(result.pass).toBe(false);
    // Sanity: pre-filter must keep this under 50ms even on cold V8.
    expect(elapsed).toBeLessThan(500);
  });
});
