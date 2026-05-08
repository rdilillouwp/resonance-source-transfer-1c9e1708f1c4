// Task #1372 — Quality gate route-family-awareness regression tests.
//
// Verifies that Q1-Q10 decision-framework hard checks are only enforced for
// decision_ethics_tradeoff routes, and that all other routes (including
// null/unknown) produce gate results based on standard checks alone.
//
// Three invariants under test:
//   A. Non-decision routes pass even when Q1-Q10 all fail and evaluator.passed=false
//   B. Decision routes fail when Q1-Q10 fail (and pass when they pass)
//   C. checksRun always carries fully-typed boolean fields regardless of route

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../server/lib/runtime/providers", () => ({
  callModel: vi.fn(),
}));

import { callModel } from "../../server/lib/runtime/providers";
import { runQualityGate } from "../../server/lib/runtime/quality-gate";

const PROTOCOL_OUTPUT =
  "This is a substantive protocol output that is longer than ten characters and contains meaningful analytical content specific to the question posed by the user.";
const USER_INPUT = "What should I do with my life?";

// Canonical evaluator response where:
//   - All five standard checks pass (contradictions=false, synthesisAligned=true, etc.)
//   - All Q1-Q10 fail (as they always will for interpretive/advisory content)
//   - Top-level passed=false (LLM saw Q-check failures)
function makeEvalResponse(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    passed: false,
    contradictions: { found: false, details: null },
    synthesisAligned: true,
    reasoningComplete: true,
    nonGeneric: true,
    contextSpecific: true,
    issues: [],
    hardValidation: {
      Q1:  { pass: false, reason: "No explicit constraint named" },
      Q2:  { pass: false, reason: "Escape path present" },
      Q3:  { pass: false, reason: "Dominant constraint not operative" },
      Q4:  { pass: false, reason: "No explicit sacrifice named" },
      Q5:  { pass: false, reason: "Legal layer absent" },
      Q6:  { pass: false, reason: "Safety language present" },
      Q7:  { pass: false, reason: "Pressure integrity unverified" },
      Q8:  { pass: false, reason: "Reversal condition absent" },
      Q9:  { pass: false, reason: "Risk alignment missing" },
      Q10: { pass: false, reason: "Expansion verifier failed" },
    },
    ...overrides,
  });
}

// Decision-route response where Q1-Q10 all pass
function makeDecisionPassResponse(): string {
  const qSections = Object.fromEntries(
    ["Q1","Q2","Q3","Q4","Q5","Q6","Q7","Q8","Q9","Q10"].map(k => [k, { pass: true, reason: "ok" }])
  );
  return JSON.stringify({
    passed: true,
    contradictions: { found: false },
    synthesisAligned: true,
    reasoningComplete: true,
    nonGeneric: true,
    contextSpecific: true,
    issues: [],
    hardValidation: qSections,
  });
}

const Q_KEYS = [
  "Q1_constraintIntegrity",
  "Q2_optionReality",
  "Q3_dominantConstraint",
  "Q4_tradeoffEnforcement",
  "Q5_multiLayerCoverage",
  "Q6_safetyLanguageFilter",
  "Q7_pressureIntegrity",
  "Q8_reversalPrecision",
  "Q9_riskAlignment",
  "Q10_expansionVerifier",
] as const;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("runQualityGate — route-family-aware hard validation (Task #1372)", () => {

  // ─── Non-decision routes: Q1-Q10 must not cause failure ───────────────────

  it("research_analysis_evidence: passes even when evaluator.passed=false and all Q1-Q10 fail", async () => {
    (callModel as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ output: makeEvalResponse() });
    const result = await runQualityGate(PROTOCOL_OUTPUT, USER_INPUT, "research_analysis_evidence");
    expect(result.passed).toBe(true);
    expect(result.hardValidationFailures ?? []).toHaveLength(0);
  });

  it("symbolic_creative_platform: passes even when evaluator.passed=false and all Q1-Q10 fail", async () => {
    (callModel as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ output: makeEvalResponse() });
    const result = await runQualityGate(PROTOCOL_OUTPUT, USER_INPUT, "symbolic_creative_platform");
    expect(result.passed).toBe(true);
    expect(result.hardValidationFailures ?? []).toHaveLength(0);
  });

  it("personal_advisory_reflection: passes even when evaluator.passed=false and all Q1-Q10 fail", async () => {
    (callModel as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ output: makeEvalResponse() });
    const result = await runQualityGate(PROTOCOL_OUTPUT, USER_INPUT, "personal_advisory_reflection");
    expect(result.passed).toBe(true);
    expect(result.hardValidationFailures ?? []).toHaveLength(0);
  });

  // ─── null / undefined routeFamily: same as non-decision ───────────────────

  it("null routeFamily: passes even when evaluator.passed=false and all Q1-Q10 fail", async () => {
    (callModel as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ output: makeEvalResponse() });
    const result = await runQualityGate(PROTOCOL_OUTPUT, USER_INPUT, null);
    expect(result.passed).toBe(true);
    expect(result.hardValidationFailures ?? []).toHaveLength(0);
  });

  it("undefined routeFamily: passes even when evaluator.passed=false and all Q1-Q10 fail", async () => {
    (callModel as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ output: makeEvalResponse() });
    const result = await runQualityGate(PROTOCOL_OUTPUT, USER_INPUT, undefined);
    expect(result.passed).toBe(true);
    expect(result.hardValidationFailures ?? []).toHaveLength(0);
  });

  // Missing routeFamily on a session that would otherwise be decision-shaped:
  // intentionally treated as non-decision (skips Q1-Q10) since applying
  // decision-framework criteria to an ambiguously-routed session produces
  // the same systematic false negatives as applying them to interpretive content.
  it("null routeFamily on a decision-shaped session: skips Q1-Q10 (intentional policy)", async () => {
    (callModel as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ output: makeEvalResponse() });
    const result = await runQualityGate(
      "You must choose between firing 20 employees or shutting down the division.",
      "Should I fire 20 people or close the division?",
      null,
    );
    expect(result.passed).toBe(true);
    expect(result.hardValidationFailures ?? []).toHaveLength(0);
  });

  // ─── Decision route: Q1-Q10 must be enforced ──────────────────────────────

  it("decision_ethics_tradeoff: fails when Q1-Q10 all fail", async () => {
    (callModel as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ output: makeEvalResponse() });
    const result = await runQualityGate(PROTOCOL_OUTPUT, USER_INPUT, "decision_ethics_tradeoff");
    expect(result.passed).toBe(false);
    expect(result.hardValidationFailures ?? []).toHaveLength(10);
  });

  it("decision_ethics_tradeoff: passes when Q1-Q10 all pass and standard checks pass", async () => {
    (callModel as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ output: makeDecisionPassResponse() });
    const result = await runQualityGate(PROTOCOL_OUTPUT, USER_INPUT, "decision_ethics_tradeoff");
    expect(result.passed).toBe(true);
    expect(result.hardValidationFailures ?? []).toHaveLength(0);
  });

  // ─── Standard checks still gate non-decision routes ───────────────────────

  it("non-decision route: fails when contradictions are found", async () => {
    (callModel as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      output: makeEvalResponse({
        contradictions: { found: true, details: "Section A contradicts Section B" },
      }),
    });
    const result = await runQualityGate(PROTOCOL_OUTPUT, USER_INPUT, "research_analysis_evidence");
    expect(result.passed).toBe(false);
    expect(result.issues.some(i => /contradiction/i.test(i))).toBe(true);
  });

  it("non-decision route: fails when synthesisAligned=false", async () => {
    (callModel as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      output: makeEvalResponse({ synthesisAligned: false }),
    });
    const result = await runQualityGate(PROTOCOL_OUTPUT, USER_INPUT, "personal_advisory_reflection");
    expect(result.passed).toBe(false);
  });

  it("non-decision route: fails when reasoningComplete=false", async () => {
    (callModel as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      output: makeEvalResponse({ reasoningComplete: false }),
    });
    const result = await runQualityGate(PROTOCOL_OUTPUT, USER_INPUT, "symbolic_creative_platform");
    expect(result.passed).toBe(false);
  });

  // ─── checksRun shape invariant ─────────────────────────────────────────────

  it("checksRun always carries fully-typed boolean Q-fields for non-decision routes", async () => {
    (callModel as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ output: makeEvalResponse() });
    const result = await runQualityGate(PROTOCOL_OUTPUT, USER_INPUT, "research_analysis_evidence");
    for (const key of Q_KEYS) {
      expect(typeof result.checksRun[key]).toBe("boolean");
    }
  });

  it("checksRun always carries fully-typed boolean Q-fields for decision routes", async () => {
    (callModel as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ output: makeEvalResponse() });
    const result = await runQualityGate(PROTOCOL_OUTPUT, USER_INPUT, "decision_ethics_tradeoff");
    for (const key of Q_KEYS) {
      expect(typeof result.checksRun[key]).toBe("boolean");
    }
  });

  it("checksRun always carries fully-typed boolean Q-fields for null routeFamily", async () => {
    (callModel as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ output: makeEvalResponse() });
    const result = await runQualityGate(PROTOCOL_OUTPUT, USER_INPUT, null);
    for (const key of Q_KEYS) {
      expect(typeof result.checksRun[key]).toBe("boolean");
    }
  });
});
