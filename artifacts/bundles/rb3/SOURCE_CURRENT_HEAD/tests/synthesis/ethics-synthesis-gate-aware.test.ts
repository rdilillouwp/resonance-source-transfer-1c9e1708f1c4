import { describe, it, expect } from "vitest";
import {
  selectAndBuildSynthesisPrompt,
  type SynthesisInput,
} from "../../server/lib/runtime/final-answer-synthesizer";

/**
 * Task #2108 — Regression guard for gate-aware ethics retry (Issue 1).
 *
 * Tests that buildDecisionEthicsTradeoffPrompt (called via selectAndBuildSynthesisPrompt)
 * injects the gateFailureHint into the LLM prompt on retry attempts, so subsequent
 * synthesis calls receive targeted corrective guidance about what the previous attempt
 * did wrong rather than repeating the same generic instructions.
 *
 * These tests are intentionally narrow: they only verify prompt content, not LLM behaviour.
 */

function buildMinimalEthicsInput(overrides: Partial<SynthesisInput> = {}): SynthesisInput {
  return {
    originalUserInput:
      "Is it ethical to use aesthetically disturbing imagery in anti-tobacco campaigns targeting adolescents?",
    phaseOutputs: [
      { phaseId: "phase_1", output: "Initial analysis of the ethical tension between harm-reduction efficacy and psychological distress risk." },
      { phaseId: "phase_2", output: "Utilitarian case: disturbing imagery reduces smoking initiation rates in meta-analyses. Deontological concern: exploiting adolescent fear responses may violate autonomy." },
    ],
    standardOutput: "Ethical tension between public-health efficacy and adolescent autonomy.",
    routeProfile: "decision_ethics_tradeoff",
    lockedRouteFamily: "decision_ethics_tradeoff",
    integrityScore: 0.82,
    totalRetries: 0,
    completionStatus: "ok",
    phaseCount: 10,
    ...overrides,
  };
}

describe("ethics synthesis gate-aware retry — prompt injection", () => {
  it("includes gateFailureHint in prompt when set on a decision_ethics_tradeoff input", () => {
    const hint =
      "Your previous response committed position abdication — the BOTTOM LINE hedged " +
      "instead of committing to a clear ethical stance.";
    const input = buildMinimalEthicsInput({ gateFailureHint: hint });
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).toContain(hint);
  });

  it("does not include CORRECTION block when gateFailureHint is absent", () => {
    const input = buildMinimalEthicsInput();
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).not.toContain("CORRECTION FROM PREVIOUS ATTEMPT");
  });

  it("does not include CORRECTION block when gateFailureHint is null", () => {
    const input = buildMinimalEthicsInput({ gateFailureHint: null });
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).not.toContain("CORRECTION FROM PREVIOUS ATTEMPT");
  });

  it("prompt for ethics route always contains MANDATORY POSITION REQUIREMENT", () => {
    const input = buildMinimalEthicsInput();
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).toContain("MANDATORY POSITION REQUIREMENT");
  });

  it("CORRECTION block appears before YOUR TASK section so the LLM reads it first", () => {
    const hint = "Your previous response was missing required structural blocks.";
    const input = buildMinimalEthicsInput({ gateFailureHint: hint });
    const prompt = selectAndBuildSynthesisPrompt(input);
    const correctionIdx = prompt.indexOf("CORRECTION FROM PREVIOUS ATTEMPT");
    const taskIdx = prompt.indexOf("YOUR TASK:");
    expect(correctionIdx).toBeGreaterThan(-1);
    expect(taskIdx).toBeGreaterThan(-1);
    expect(correctionIdx).toBeLessThan(taskIdx);
  });

  it("hint injection is idempotent — same hint, same prompt shape", () => {
    const hint = "Your previous response was too generic.";
    const promptA = selectAndBuildSynthesisPrompt(buildMinimalEthicsInput({ gateFailureHint: hint }));
    const promptB = selectAndBuildSynthesisPrompt(buildMinimalEthicsInput({ gateFailureHint: hint }));
    expect(promptA).toBe(promptB);
  });

  it("different hints produce different prompts", () => {
    const hintA = "Hint A — position abdication.";
    const hintB = "Hint B — canonical shell missing.";
    const promptA = selectAndBuildSynthesisPrompt(buildMinimalEthicsInput({ gateFailureHint: hintA }));
    const promptB = selectAndBuildSynthesisPrompt(buildMinimalEthicsInput({ gateFailureHint: hintB }));
    expect(promptA).not.toBe(promptB);
  });
});
