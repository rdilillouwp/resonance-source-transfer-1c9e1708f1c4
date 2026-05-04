/**
 * Task #1283 — Personal Advisory Quality Gate regression suite.
 *
 * Tests:
 *   1. Structural element detector (pure function — no LLM)
 *   2. Listicle detector (pure function — no LLM)
 *   3. Deterministic fallback builder (pure function — no LLM)
 *   4. Expansion pass with injected callModel (deterministic)
 *   5. Full gate with injected callModel — expansion fires and produces
 *      structurally correct output (contracts the requirement)
 *   6. Fail-closed contract — no listicle is ever returned unchanged
 *   7. P14 regression — listicle body flagged and expansion produces compliant output
 *   8. P12 non-regression — high-scoring burnout output passes gate without expansion
 *   9. P11 non-regression — feeling-stuck output passes gate without expansion
 *  10. Route guard — gate is a no-op on non-advisory routes
 */

import { describe, it, expect, vi } from "vitest";
import {
  checkPersonalAdvisoryStructure,
  detectPersonalAdvisoryListicle,
  buildDeterministicAdvisoryFallback,
  runPersonalAdvisoryExpansionPass,
  runPersonalAdvisoryQualityGate,
} from "../../server/lib/runtime/personal-advisory-quality-gate";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const P14_PROMPT =
  "I keep starting projects and abandoning them halfway through. How do I actually follow through on something meaningful?";

const P14_LISTICLE_BODY = `Following through on meaningful projects requires commitment and strategy.

1. Clarify Your Why
Understanding your motivation is the foundation. Ask yourself why this project matters.

2. Break it into smaller steps
Large projects feel overwhelming. Divide into milestones and celebrate wins.

3. Establish a Routine
Set aside dedicated time each day. Consistency is key.

4. Fight Perfectionism
Accept that progress is more important than perfection.

5. Stay Consistent
Track your progress and remind yourself of your goals.

6. Set SMART Goals
Make goals Specific, Measurable, Achievable, Relevant, and Time-bound.`;

const P12_PROMPT =
  "I'm considering leaving my job, but I can't tell if it's burnout or a real need for change. How do I make that decision responsibly?";

const P12_HIGH_SCORING_BODY = `The distinction between burnout and genuine need for change is the most important diagnostic question here.

BOTTOM LINE: Start by testing whether rest and recovery alleviate your dissatisfaction. If the desire for departure remains strong after recovery, it likely signals deeper misalignment.

Burnout arises from overextension and is frequently resolved by rest, boundary-setting, or external support. Misalignment reflects a fundamental incompatibility between your current role and long-term goals, persisting regardless of attempts to recharge.

Prioritize recovery first — through time off, reduced workload, or self-care. If exhaustion eases but dissatisfaction persists, the need for change dominates.

If burnout → rest and observe. If the desire to leave persists after genuine recovery, the case for departure strengthens substantially. If not → the dissatisfaction was situational, not structural.

WHEN THE ANSWER CHANGES: If recovery efforts fail entirely or if the work environment is actively harmful, the decision to leave gains urgency.`;

const P11_PROMPT =
  "I feel completely stuck in my life and don't know what direction to take next. How can I realistically figure out what to do without overthinking it?";

const P11_HIGH_SCORING_BODY = `Being stuck is often a symptom of trying to choose direction before testing it. The fastest path out is experimental action.

BOTTOM LINE: Take intentional, small actions that align with curiosity or need, treating life as an experiment rather than seeking immediate perfection.

Action unlocks clarity — stagnation perpetuates uncertainty, but movement generates insights even in small experimental steps.

Start today: pick one small action you can take in the next hour that feels directionally right, even if you are not sure it is correct. Not a plan — a single step.

If external circumstances introduce significant constraints (financial urgency, time pressure) → prioritize the option that solves the immediate constraint first. If not → treat the next few weeks as an experiment: test one direction with low-stakes action and observe what you learn.

WHEN THE ANSWER CHANGES: The strategy shifts if external circumstances introduce mandatory decisions that cannot be explored iteratively, or if deeper emotional struggles hinder engagement. In those cases, address the blocking constraint first.`;

/** A well-structured P14-style rewrite that passes all three structural elements. */
const P14_GOOD_EXPANSION = `The core problem with abandoning projects halfway through is usually a mismatch between scope and available energy — not motivation failure.

BOTTOM LINE: Test whether the problem is scope (project is too large for your current capacity) or signal (the project is not the right one right now).

If the problem is scope → break the project into a version completable in two weeks. Build the minimum version that proves the idea to yourself. Complete it, then extend. If you cannot complete even the minimum → the motivation was not there.

If the signal is weak → spend 20 minutes today writing one paragraph about what you would lose if you never completed this project. If you feel nothing, the project is not the right one. If you feel something, it is.

The one concrete thing to do today: write a single sentence describing the smallest version of this project that would feel meaningful if completed. That is your actual starting point.

WHEN THIS CHANGES: This approach does not apply if the reason you are abandoning projects is depression, chronic overwhelm, or executive-function difficulty. In those cases, the barrier is not project design — it is the underlying condition, and that needs to be addressed first.`;

// ─── Mock callModel factory ───────────────────────────────────────────────────

function makeMockCallModel(returnOutput: string) {
  return vi.fn().mockResolvedValue({
    output: returnOutput,
    promptTokens: 10,
    completionTokens: 100,
    providerRequestId: "mock-request-id",
  });
}

// ─── 1. Structural element detector ──────────────────────────────────────────

describe("checkPersonalAdvisoryStructure", () => {
  it("passes P12 high-scoring burnout output", () => {
    const r = checkPersonalAdvisoryStructure(P12_HIGH_SCORING_BODY);
    expect(r.passesStructureCheck).toBe(true);
    expect(r.missingElements).toHaveLength(0);
  });

  it("passes P11 high-scoring feeling-stuck output", () => {
    const r = checkPersonalAdvisoryStructure(P11_HIGH_SCORING_BODY);
    expect(r.passesStructureCheck).toBe(true);
    expect(r.missingElements).toHaveLength(0);
  });

  it("passes a correctly-rewritten P14-style output", () => {
    const r = checkPersonalAdvisoryStructure(P14_GOOD_EXPANSION);
    expect(r.hasConditionalReasoning).toBe(true);
    expect(r.hasDecisionBoundary).toBe(true);
    expect(r.hasConcreteAction).toBe(true);
    expect(r.passesStructureCheck).toBe(true);
  });

  it("flags P14 listicle as missing conditional reasoning and decision boundary", () => {
    const r = checkPersonalAdvisoryStructure(P14_LISTICLE_BODY);
    expect(r.hasConditionalReasoning).toBe(false);
    expect(r.hasDecisionBoundary).toBe(false);
    expect(r.passesStructureCheck).toBe(false);
    expect(r.missingElements).toContain("conditional_reasoning");
    expect(r.missingElements).toContain("decision_boundary");
  });

  it("detects WHEN THIS CHANGES header", () => {
    const r = checkPersonalAdvisoryStructure(
      "WHEN THIS CHANGES: the approach shifts if you have direct access to the decision-maker.",
    );
    expect(r.hasConditionalReasoning).toBe(true);
  });

  it("detects WHEN THE ANSWER CHANGES", () => {
    const r = checkPersonalAdvisoryStructure(
      "WHEN THE ANSWER CHANGES: if recovery restores your energy, burnout was the cause.",
    );
    expect(r.hasConditionalReasoning).toBe(true);
  });

  it("detects this breaks down when", () => {
    const r = checkPersonalAdvisoryStructure(
      "This breaks down when external constraints leave no room for experimentation.",
    );
    expect(r.hasConditionalReasoning).toBe(true);
  });

  it("detects explicit if → then branch", () => {
    const r = checkPersonalAdvisoryStructure(
      "If burnout → rest and observe. If not → the dissatisfaction was situational.",
    );
    expect(r.hasDecisionBoundary).toBe(true);
  });

  it("detects test-whether branch", () => {
    const r = checkPersonalAdvisoryStructure(
      "Test whether rest alleviates the feeling. If it does, burnout was the driver. If it doesn't, misalignment is the root.",
    );
    expect(r.hasDecisionBoundary).toBe(true);
  });

  it("detects today action", () => {
    const r = checkPersonalAdvisoryStructure(
      "Start today: open a document and write one sentence about what you actually want.",
    );
    expect(r.hasConcreteAction).toBe(true);
  });

  it("detects next step phrasing", () => {
    const r = checkPersonalAdvisoryStructure(
      "The next step is to block 20 minutes and list the three things that matter most.",
    );
    expect(r.hasConcreteAction).toBe(true);
  });

  it("fails when no conditional reasoning present", () => {
    const r = checkPersonalAdvisoryStructure(
      "Follow through requires consistency. Start with the most important task.",
    );
    expect(r.hasConditionalReasoning).toBe(false);
  });

  it("fails when no decision boundary present", () => {
    const r = checkPersonalAdvisoryStructure(
      "The key is to build momentum. Start small and clarify your motivations.",
    );
    expect(r.hasDecisionBoundary).toBe(false);
  });

  it("fails when no concrete action present", () => {
    const r = checkPersonalAdvisoryStructure(
      "Reflect on your motivations. Consider what matters most. Think about long-term goals.",
    );
    expect(r.hasConcreteAction).toBe(false);
  });
});

// ─── 2. Listicle detector ─────────────────────────────────────────────────────

describe("detectPersonalAdvisoryListicle", () => {
  it("flags P14 listicle body", () => {
    const r = detectPersonalAdvisoryListicle(P14_LISTICLE_BODY, P14_PROMPT);
    expect(r.isListicle).toBe(true);
    expect(r.hasNumberedList).toBe(true);
    expect(r.hasForbiddenPhrase).toBe(true);
  });

  it("flags forbidden phrase as numbered list header", () => {
    const body = `Some intro.\n\n1. Clarify Your Why\nExplanation.\n\n2. Other step\nMore.`;
    const r = detectPersonalAdvisoryListicle(body, P14_PROMPT);
    expect(r.hasForbiddenPhrase).toBe(true);
    expect(r.isListicle).toBe(true);
  });

  it("does NOT flag forbidden phrase embedded inside a paragraph", () => {
    const body = `You need to clarify your why before starting, because research shows projects abandoned at the halfway point usually lacked a clear personal stake in the outcome. WHEN THIS CHANGES: this matters less when the project is externally mandated. If the personal stake exists → proceed. If not → that absence is the signal. Start today by writing one sentence about what the project gives you.`;
    const r = detectPersonalAdvisoryListicle(body, P14_PROMPT);
    expect(r.hasForbiddenPhrase).toBe(false);
    expect(r.isListicle).toBe(false);
  });

  it("flags a numbered list with multiple items (1. style)", () => {
    const body = `Steps:\n\n1. Set a clear intention\n2. Block time on your calendar\n3. Check in weekly`;
    const r = detectPersonalAdvisoryListicle(body, P14_PROMPT);
    expect(r.hasNumberedList).toBe(true);
    expect(r.isListicle).toBe(true);
  });

  it("flags a numbered list with 1) style (parenthesis numbering)", () => {
    const body = `To follow through:\n\n1) Clarify your motivation\n2) Set a weekly check-in\n3) Break goals into small steps`;
    const r = detectPersonalAdvisoryListicle(body, P14_PROMPT);
    expect(r.hasNumberedList).toBe(true);
    expect(r.isListicle).toBe(true);
  });

  it("flags forbidden phrase as 1) style header", () => {
    const body = `Advice:\n\n1) Clarify Your Why\nExplanation.\n\n2) Other step\nMore.`;
    const r = detectPersonalAdvisoryListicle(body, P14_PROMPT);
    expect(r.hasForbiddenPhrase).toBe(true);
    expect(r.isListicle).toBe(true);
  });

  it("does NOT flag a single numbered item (1. style)", () => {
    const body = `The one thing to do today:\n\n1. Open your document and write the first sentence.`;
    const r = detectPersonalAdvisoryListicle(body, P14_PROMPT);
    expect(r.hasNumberedList).toBe(false);
  });

  it("does NOT flag a single numbered item (1) style)", () => {
    const body = `The one thing to do today:\n\n1) Open your document and write the first sentence.`;
    const r = detectPersonalAdvisoryListicle(body, P14_PROMPT);
    expect(r.hasNumberedList).toBe(false);
  });

  it("does NOT flag when user explicitly asked for a list", () => {
    const listPrompt = "Give me a list of steps to follow through on a project.";
    const r = detectPersonalAdvisoryListicle(P14_LISTICLE_BODY, listPrompt);
    expect(r.isListicle).toBe(false);
  });

  it("does NOT flag P12 output", () => {
    const r = detectPersonalAdvisoryListicle(P12_HIGH_SCORING_BODY, P12_PROMPT);
    expect(r.isListicle).toBe(false);
  });

  it("does NOT flag P11 output", () => {
    const r = detectPersonalAdvisoryListicle(P11_HIGH_SCORING_BODY, P11_PROMPT);
    expect(r.isListicle).toBe(false);
  });
});

// ─── 3. Deterministic fallback builder ───────────────────────────────────────

describe("buildDeterministicAdvisoryFallback", () => {
  it("always passes all three structural checks", () => {
    const fallback = buildDeterministicAdvisoryFallback(P14_LISTICLE_BODY, P14_PROMPT);
    const r = checkPersonalAdvisoryStructure(fallback);
    expect(r.hasConditionalReasoning).toBe(true);
    expect(r.hasDecisionBoundary).toBe(true);
    expect(r.hasConcreteAction).toBe(true);
    expect(r.passesStructureCheck).toBe(true);
  });

  it("is never itself a listicle", () => {
    const fallback = buildDeterministicAdvisoryFallback(P14_LISTICLE_BODY, P14_PROMPT);
    const r = detectPersonalAdvisoryListicle(fallback, P14_PROMPT);
    expect(r.isListicle).toBe(false);
  });

  it("strips numbered list headers from the source content", () => {
    const fallback = buildDeterministicAdvisoryFallback(P14_LISTICLE_BODY, P14_PROMPT);
    // Numbered headers like "1. Clarify Your Why" should be stripped
    expect(fallback).not.toMatch(/^\s*\d+\.\s+[A-Z]/m);
  });

  it("preserves substantive content from the source body", () => {
    const fallback = buildDeterministicAdvisoryFallback(P14_LISTICLE_BODY, P14_PROMPT);
    // Body text under list items should be kept
    expect(fallback).toMatch(/motivation|milestones|consistency|perfectionism/i);
  });
});

// ─── 4. Expansion pass with injected callModel ────────────────────────────────

describe("runPersonalAdvisoryExpansionPass", () => {
  it("returns expanded=true and structurally correct output when LLM returns good rewrite", async () => {
    const mock = makeMockCallModel(P14_GOOD_EXPANSION);
    const result = await runPersonalAdvisoryExpansionPass(
      P14_LISTICLE_BODY, P14_PROMPT,
      ["conditional_reasoning", "decision_boundary"], true, ["1. Clarify Your Why"],
      null, mock,
    );
    expect(result.expanded).toBe(true);
    expect(result.usedFallback).toBe(false);
    expect(result.output).toBe(P14_GOOD_EXPANSION);
    expect(result.postExpansionStructurePassed).toBe(true);
    expect(result.postExpansionListiclePassed).toBe(true);
    expect(mock).toHaveBeenCalledOnce();
  });

  it("uses deterministic fallback (not original) when LLM returns another listicle", async () => {
    const mock = makeMockCallModel(P14_LISTICLE_BODY);
    const result = await runPersonalAdvisoryExpansionPass(
      P14_LISTICLE_BODY, P14_PROMPT,
      ["conditional_reasoning", "decision_boundary"], true, [],
      null, mock,
    );
    // Fail-closed: must NOT return the original listicle
    expect(result.output).not.toBe(P14_LISTICLE_BODY);
    expect(result.expanded).toBe(false);
    expect(result.usedFallback).toBe(true);
    // Fallback must itself pass structural checks
    const postStructure = checkPersonalAdvisoryStructure(result.output);
    expect(postStructure.passesStructureCheck).toBe(true);
    const postListicle = detectPersonalAdvisoryListicle(result.output, P14_PROMPT);
    expect(postListicle.isListicle).toBe(false);
  });

  it("uses deterministic fallback (not original) when LLM returns empty output", async () => {
    const mock = makeMockCallModel("");
    const result = await runPersonalAdvisoryExpansionPass(
      P14_LISTICLE_BODY, P14_PROMPT,
      ["conditional_reasoning"], false, [],
      null, mock,
    );
    expect(result.output).not.toBe(P14_LISTICLE_BODY);
    expect(result.usedFallback).toBe(true);
    expect(checkPersonalAdvisoryStructure(result.output).passesStructureCheck).toBe(true);
  });

  it("uses deterministic fallback (not original) when LLM call throws", async () => {
    const mock = vi.fn().mockRejectedValue(new Error("API unavailable"));
    const result = await runPersonalAdvisoryExpansionPass(
      P14_LISTICLE_BODY, P14_PROMPT,
      ["conditional_reasoning"], false, [],
      null, mock,
    );
    expect(result.output).not.toBe(P14_LISTICLE_BODY);
    expect(result.usedFallback).toBe(true);
    expect(checkPersonalAdvisoryStructure(result.output).passesStructureCheck).toBe(true);
  });

  it("1) style listicle input + LLM throws → fallback strips 1) headers and is non-listicle", async () => {
    const parenListicle = `Here is what to do:\n\n1) Clarify your motivation\nKnow why this matters.\n\n2) Set a routine\nConsistency beats motivation.\n\n3) Fight perfectionism\nDone beats perfect.`;
    const mock = vi.fn().mockRejectedValue(new Error("API unavailable"));
    const result = await runPersonalAdvisoryExpansionPass(
      parenListicle, P14_PROMPT,
      ["conditional_reasoning", "decision_boundary"], true, [],
      null, mock,
    );
    expect(result.usedFallback).toBe(true);
    expect(result.output).not.toBe(parenListicle);
    // Fallback must pass structural checks (validated with real checks, not hardcoded)
    expect(result.postExpansionStructurePassed).toBe(true);
    expect(result.postExpansionListiclePassed).toBe(true);
    expect(checkPersonalAdvisoryStructure(result.output).passesStructureCheck).toBe(true);
    expect(detectPersonalAdvisoryListicle(result.output, P14_PROMPT).isListicle).toBe(false);
  });

  it("fallback postExpansion flags reflect actual validation, not hardcoded true", async () => {
    const mock = vi.fn().mockRejectedValue(new Error("API down"));
    const result = await runPersonalAdvisoryExpansionPass(
      P14_LISTICLE_BODY, P14_PROMPT,
      ["conditional_reasoning", "decision_boundary"], true, [],
      null, mock,
    );
    expect(result.usedFallback).toBe(true);
    // Verify returned flags match what actual validators return on the fallback output
    const actualStructure = checkPersonalAdvisoryStructure(result.output);
    const actualListicle = detectPersonalAdvisoryListicle(result.output, P14_PROMPT);
    expect(result.postExpansionStructurePassed).toBe(actualStructure.passesStructureCheck);
    expect(result.postExpansionListiclePassed).toBe(!actualListicle.isListicle);
  });

  it("sets expansionReason to include listicle_detected and missing_structural", async () => {
    const mock = makeMockCallModel(P14_GOOD_EXPANSION);
    const result = await runPersonalAdvisoryExpansionPass(
      P14_LISTICLE_BODY, P14_PROMPT,
      ["conditional_reasoning", "decision_boundary"], true, [],
      null, mock,
    );
    expect(result.expansionReason).toContain("listicle_detected");
    expect(result.expansionReason).toContain("missing_structural");
  });
});

// ─── 5. Full gate — expansion fires and produces structural output ─────────────

describe("runPersonalAdvisoryQualityGate with injected callModel", () => {
  it("gate fires expansion on P14 listicle and returns structurally correct output", async () => {
    const mock = makeMockCallModel(P14_GOOD_EXPANSION);
    const result = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, P14_PROMPT, "personal_advisory_reflection", null, mock,
    );
    expect(result.gateRan).toBe(true);
    expect(result.expansionAttempted).toBe(true);
    expect(result.expansionFired).toBe(true);
    expect(result.output).toBe(P14_GOOD_EXPANSION);
    // Final output must pass all structural elements
    const postStructure = checkPersonalAdvisoryStructure(result.output);
    expect(postStructure.passesStructureCheck).toBe(true);
    expect(postStructure.hasConditionalReasoning).toBe(true);
    expect(postStructure.hasDecisionBoundary).toBe(true);
    expect(postStructure.hasConcreteAction).toBe(true);
    // Final output must not be a listicle
    expect(detectPersonalAdvisoryListicle(result.output, P14_PROMPT).isListicle).toBe(false);
  });

  it("does NOT fire expansion for P12 output (non-regression)", async () => {
    const mock = makeMockCallModel("should not be called");
    const result = await runPersonalAdvisoryQualityGate(
      P12_HIGH_SCORING_BODY, P12_PROMPT, "personal_advisory_reflection", null, mock,
    );
    expect(result.gateRan).toBe(true);
    expect(result.expansionAttempted).toBe(false);
    expect(result.expansionFired).toBe(false);
    expect(result.output).toBe(P12_HIGH_SCORING_BODY);
    expect(mock).not.toHaveBeenCalled();
  });

  it("does NOT fire expansion for P11 output (non-regression)", async () => {
    const mock = makeMockCallModel("should not be called");
    const result = await runPersonalAdvisoryQualityGate(
      P11_HIGH_SCORING_BODY, P11_PROMPT, "personal_advisory_reflection", null, mock,
    );
    expect(result.gateRan).toBe(true);
    expect(result.expansionAttempted).toBe(false);
    expect(result.output).toBe(P11_HIGH_SCORING_BODY);
    expect(mock).not.toHaveBeenCalled();
  });

  it("is a no-op on research_analysis_evidence route", async () => {
    const mock = makeMockCallModel("should not be called");
    const result = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, P14_PROMPT, "research_analysis_evidence", null, mock,
    );
    expect(result.gateRan).toBe(false);
    expect(result.expansionAttempted).toBe(false);
    expect(mock).not.toHaveBeenCalled();
  });

  it("is a no-op when routeFamily is null", async () => {
    const mock = makeMockCallModel("should not be called");
    const result = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, P14_PROMPT, null, null, mock,
    );
    expect(result.gateRan).toBe(false);
    expect(mock).not.toHaveBeenCalled();
  });
});

// ─── 6. Fail-closed contract ─────────────────────────────────────────────────

describe("fail-closed contract — no listicle is ever returned unchanged", () => {
  it("gate uses fallback when LLM returns another listicle — output is not the original", async () => {
    const mock = makeMockCallModel(P14_LISTICLE_BODY);
    const result = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, P14_PROMPT, "personal_advisory_reflection", null, mock,
    );
    expect(result.gateRan).toBe(true);
    expect(result.expansionAttempted).toBe(true);
    expect(result.expansionFired).toBe(false);
    expect(result.usedFallback).toBe(true);
    // Must NOT return the original listicle
    expect(result.output).not.toBe(P14_LISTICLE_BODY);
    // Fallback output must pass structural checks
    expect(checkPersonalAdvisoryStructure(result.output).passesStructureCheck).toBe(true);
    expect(detectPersonalAdvisoryListicle(result.output, P14_PROMPT).isListicle).toBe(false);
  });

  it("gate uses fallback when LLM throws — output is not the original listicle", async () => {
    const mock = vi.fn().mockRejectedValue(new Error("LLM unavailable"));
    const result = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, P14_PROMPT, "personal_advisory_reflection", null, mock,
    );
    expect(result.usedFallback).toBe(true);
    expect(result.output).not.toBe(P14_LISTICLE_BODY);
    expect(checkPersonalAdvisoryStructure(result.output).passesStructureCheck).toBe(true);
  });
});

// ─── 7. P14 regression ────────────────────────────────────────────────────────

describe("P14 regression — listicle body flagged and expansion produces compliant output", () => {
  it("P14 listicle body fails structural check", () => {
    const r = checkPersonalAdvisoryStructure(P14_LISTICLE_BODY);
    expect(r.passesStructureCheck).toBe(false);
    expect(r.missingElements).toContain("conditional_reasoning");
    expect(r.missingElements).toContain("decision_boundary");
  });

  it("P14 listicle body is detected as a listicle", () => {
    const r = detectPersonalAdvisoryListicle(P14_LISTICLE_BODY, P14_PROMPT);
    expect(r.isListicle).toBe(true);
    expect(r.hasNumberedList).toBe(true);
    expect(r.hasForbiddenPhrase).toBe(true);
  });

  it("P14 gate: when expansion succeeds, output has all structural elements and is not a listicle", async () => {
    const mock = makeMockCallModel(P14_GOOD_EXPANSION);
    const result = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, P14_PROMPT, "personal_advisory_reflection", null, mock,
    );
    expect(result.expansionFired).toBe(true);
    const finalStructure = checkPersonalAdvisoryStructure(result.output);
    expect(finalStructure.passesStructureCheck).toBe(true);
    expect(finalStructure.hasConditionalReasoning).toBe(true);
    expect(finalStructure.hasDecisionBoundary).toBe(true);
    expect(finalStructure.hasConcreteAction).toBe(true);
    expect(detectPersonalAdvisoryListicle(result.output, P14_PROMPT).isListicle).toBe(false);
  });

  it("P14 gate: when expansion fails, fallback output passes structural checks (fail-closed)", async () => {
    const mock = vi.fn().mockRejectedValue(new Error("API down"));
    const result = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, P14_PROMPT, "personal_advisory_reflection", null, mock,
    );
    expect(result.usedFallback).toBe(true);
    expect(result.output).not.toBe(P14_LISTICLE_BODY);
    expect(checkPersonalAdvisoryStructure(result.output).passesStructureCheck).toBe(true);
    expect(detectPersonalAdvisoryListicle(result.output, P14_PROMPT).isListicle).toBe(false);
  });
});

// ─── 8. P12 non-regression ────────────────────────────────────────────────────

describe("P12 non-regression — burnout/misalignment output not degraded", () => {
  it("P12 passes structural check", () => {
    expect(checkPersonalAdvisoryStructure(P12_HIGH_SCORING_BODY).passesStructureCheck).toBe(true);
  });

  it("P12 is not flagged as a listicle", () => {
    expect(detectPersonalAdvisoryListicle(P12_HIGH_SCORING_BODY, P12_PROMPT).isListicle).toBe(false);
  });

  it("P12 gate does not fire expansion and output is unchanged", async () => {
    const mock = makeMockCallModel("unreachable");
    const r = await runPersonalAdvisoryQualityGate(
      P12_HIGH_SCORING_BODY, P12_PROMPT, "personal_advisory_reflection", null, mock,
    );
    expect(r.expansionAttempted).toBe(false);
    expect(r.expansionFired).toBe(false);
    expect(r.output).toBe(P12_HIGH_SCORING_BODY);
    expect(mock).not.toHaveBeenCalled();
  });
});

// ─── 9. P11 non-regression ────────────────────────────────────────────────────

describe("P11 non-regression — feeling-stuck output not degraded", () => {
  it("P11 passes structural check", () => {
    expect(checkPersonalAdvisoryStructure(P11_HIGH_SCORING_BODY).passesStructureCheck).toBe(true);
  });

  it("P11 is not flagged as a listicle", () => {
    expect(detectPersonalAdvisoryListicle(P11_HIGH_SCORING_BODY, P11_PROMPT).isListicle).toBe(false);
  });

  it("P11 gate does not fire expansion and output is unchanged", async () => {
    const mock = makeMockCallModel("unreachable");
    const r = await runPersonalAdvisoryQualityGate(
      P11_HIGH_SCORING_BODY, P11_PROMPT, "personal_advisory_reflection", null, mock,
    );
    expect(r.expansionAttempted).toBe(false);
    expect(r.output).toBe(P11_HIGH_SCORING_BODY);
    expect(mock).not.toHaveBeenCalled();
  });
});

// ─── 10. Integration simulation — synthesizer path ───────────────────────────
//
// Simulates the code path in synthesizeFinalAnswer that applies the gate result.
// The synthesizer: (1) calls runPersonalAdvisoryQualityGate, (2) replaces
// synthesizedOutput when expansionAttempted=true. These tests verify that
// contract holds for P14 using the same inputs the synthesizer would use.

describe("integration simulation — synthesizer gate application contract", () => {
  it("P14 listicle: gate result produces compliant output replacing the original (mirrors synthesizer behavior)", async () => {
    const mock = makeMockCallModel(P14_GOOD_EXPANSION);

    // Simulate synthesizer step: call gate and replace output when expansionAttempted
    const gateOutcome = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, P14_PROMPT, "personal_advisory_reflection", null, mock,
    );
    // Synthesizer logic: if expansionAttempted → replace synthesizedOutput
    const finalSynthesizedOutput = gateOutcome.expansionAttempted
      ? gateOutcome.output
      : P14_LISTICLE_BODY;

    // The final output delivered to the user must NOT be the original listicle
    expect(finalSynthesizedOutput).not.toBe(P14_LISTICLE_BODY);
    // It must pass all three structural element checks
    const finalStructure = checkPersonalAdvisoryStructure(finalSynthesizedOutput);
    expect(finalStructure.passesStructureCheck).toBe(true);
    expect(finalStructure.hasConditionalReasoning).toBe(true);
    expect(finalStructure.hasDecisionBoundary).toBe(true);
    expect(finalStructure.hasConcreteAction).toBe(true);
    // It must not be a listicle
    expect(detectPersonalAdvisoryListicle(finalSynthesizedOutput, P14_PROMPT).isListicle).toBe(false);
  });

  it("P14 listicle: even when LLM fails, synthesizer receives fallback (never the original listicle)", async () => {
    const mock = vi.fn().mockRejectedValue(new Error("LLM unavailable"));

    const gateOutcome = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, P14_PROMPT, "personal_advisory_reflection", null, mock,
    );
    const finalSynthesizedOutput = gateOutcome.expansionAttempted
      ? gateOutcome.output
      : P14_LISTICLE_BODY;

    expect(finalSynthesizedOutput).not.toBe(P14_LISTICLE_BODY);
    expect(checkPersonalAdvisoryStructure(finalSynthesizedOutput).passesStructureCheck).toBe(true);
    expect(detectPersonalAdvisoryListicle(finalSynthesizedOutput, P14_PROMPT).isListicle).toBe(false);
  });

  it("P12: gate does not replace output — synthesizer keeps original unchanged", async () => {
    const mock = makeMockCallModel("unreachable");

    const gateOutcome = await runPersonalAdvisoryQualityGate(
      P12_HIGH_SCORING_BODY, P12_PROMPT, "personal_advisory_reflection", null, mock,
    );
    const finalSynthesizedOutput = gateOutcome.expansionAttempted
      ? gateOutcome.output
      : P12_HIGH_SCORING_BODY;

    expect(finalSynthesizedOutput).toBe(P12_HIGH_SCORING_BODY);
    expect(mock).not.toHaveBeenCalled();
  });
});
