/**
 * Task #1283 — Personal Advisory Quality Gate regression suite.
 *
 * Tests:
 *   1. Structural element detector (pure function — no LLM)
 *   2. Listicle detector (pure function — no LLM)
 *   3. Deterministic fallback builder — M-8 targeted stripping, C-2 no hardcoded appends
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
  stripListicleFormatting,
  runPersonalAdvisoryExpansionPass,
  runPersonalAdvisoryQualityGate,
  isBinaryCareerPrompt,
  isExpansionOutputAcceptable,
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

  it("flags P14 listicle as missing required elements", () => {
    // Called without a userInput prompt → falls to default_par obligations.
    // Under default-PAR softening only concrete_action is hard-required;
    // conditional_reasoning and decision_boundary are recommended (not required).
    // The P14 listicle has none of the three, but only concrete_action is
    // required so that is the sole entry in missingElements.
    const r = checkPersonalAdvisoryStructure(P14_LISTICLE_BODY);
    expect(r.hasConditionalReasoning).toBe(false);
    expect(r.hasDecisionBoundary).toBe(false);
    expect(r.passesStructureCheck).toBe(false);
    // Only concrete_action is hard-required for default_par; conditional/decision
    // elements are detected-but-not-required, so they are not in missingElements.
    expect(r.missingElements).toContain("concrete_action");
    expect(r.missingElements).not.toContain("conditional_reasoning");
    expect(r.missingElements).not.toContain("decision_boundary");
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

  // M-9: canonical-shell listicle detection (canonical markers push content past position 400)
  it("M-9: flags a listicle whose opener appears after canonical shell markers", () => {
    const canonicalHeader = `<!-- BLOCK_EXECUTIVE_BRIEF -->\nSome executive brief content that takes up space.\n<!-- /BLOCK_EXECUTIVE_BRIEF -->\n\n<!-- BLOCK_CORE_READ -->\n`.padEnd(420, ' ');
    const listicleBody = `Here are some helpful points to consider:\n\n1. Clarify Your Why\nExplanation.\n\n2. Stay Consistent\nMore.`;
    const output = canonicalHeader + listicleBody;
    const r = detectPersonalAdvisoryListicle(output, P14_PROMPT);
    // M-9 fix: post-canonical opener check detects "Here are some helpful points"
    expect(r.hasForbiddenPhrase).toBe(true);
    expect(r.isListicle).toBe(true);
  });
});

// ─── 3. Deterministic fallback builder (M-8, C-2) ────────────────────────────

describe("buildDeterministicAdvisoryFallback", () => {
  // C-2: fallback is degraded — hardcoded structural boilerplate is NOT appended.
  // The output is a targeted-stripped version of the original (M-8: preserves
  // substantive numbered items, strips only forbidden generic headers).
  it("C-2: is degraded — does NOT guarantee passing all structural checks", () => {
    const fallback = buildDeterministicAdvisoryFallback(P14_LISTICLE_BODY);
    const r = checkPersonalAdvisoryStructure(fallback);
    // Fallback strips listicle format but does NOT inject synthetic structural elements
    // (no "WHEN THIS CHANGES:", "Start today:", or equivalent hardcoded phrases).
    // So the fallback itself may be structurally incomplete — that is expected.
    expect(fallback).not.toBe(P14_LISTICLE_BODY);
    // The fallback must not be a listicle after stripping
    const l = detectPersonalAdvisoryListicle(fallback, P14_PROMPT);
    expect(l.isListicle).toBe(false);
    // Structural pass is NOT guaranteed (C-2: no hardcoded elements appended)
    // This is the breaking contract from the previous implementation.
    // A caller receiving degraded=true should treat the output as advisory quality.
    expect(r.passesStructureCheck).toBe(false);
  });

  it("M-8: is never itself a listicle after targeted stripping", () => {
    const fallback = buildDeterministicAdvisoryFallback(P14_LISTICLE_BODY);
    const r = detectPersonalAdvisoryListicle(fallback, P14_PROMPT);
    expect(r.isListicle).toBe(false);
  });

  it("M-8: strips forbidden numbered list headers from the source content", () => {
    const fallback = buildDeterministicAdvisoryFallback(P14_LISTICLE_BODY);
    // Forbidden headers like "1. Clarify Your Why" should be stripped
    expect(fallback).not.toMatch(/^\s*\d+[.)]\s+Clarify\s+Your\s+Why/im);
    expect(fallback).not.toMatch(/^\s*\d+[.)]\s+Fight\s+Perfectionism/im);
    expect(fallback).not.toMatch(/^\s*\d+[.)]\s+Stay\s+Consistent/im);
  });

  it("M-8: preserves substantive body text from under stripped list headers", () => {
    const fallback = buildDeterministicAdvisoryFallback(P14_LISTICLE_BODY);
    // Body text under the list headers should be kept (e.g., motivation, milestones)
    expect(fallback).toMatch(/motivation|milestones|consistency|perfectionism/i);
  });

  it("M-8: preserves substantive numbered items (not generic headers)", () => {
    // Substantive numbered items (not matching FORBIDDEN_LISTICLE_HEADER_PATTERNS) should
    // have their content preserved (numeric prefix stripped, content kept as prose)
    const body = `Advice:\n\n1. The core issue is execution bandwidth, not willpower.\nHere is why.\n\n2. Fight Perfectionism\nThe standard is irrelevant to progress.`;
    const fallback = buildDeterministicAdvisoryFallback(body);
    // "The core issue is execution bandwidth" is substantive — should be preserved
    expect(fallback).toMatch(/execution bandwidth/i);
    // "Fight Perfectionism" is a forbidden header — should be stripped
    expect(fallback).not.toMatch(/^\s*\d+[.)]\s+Fight\s+Perfectionism/im);
  });
});

// ─── 3a. stripListicleFormatting unit tests ────────────────────────────────────

describe("stripListicleFormatting (M-8)", () => {
  it("removes forbidden generic header lines entirely", () => {
    const body = `1. Clarify Your Why\nContent here.\n\n2. Fight Perfectionism\nMore content.`;
    const result = stripListicleFormatting(body);
    expect(result).not.toMatch(/Clarify\s+Your\s+Why/);
    expect(result).not.toMatch(/Fight\s+Perfectionism/);
  });

  it("converts substantive numbered items to prose paragraphs", () => {
    const body = `1. The most important thing is to start with a clear goal.\nMore context here.`;
    const result = stripListicleFormatting(body);
    // Numeric prefix stripped, content preserved
    expect(result).toMatch(/The most important thing is to start with a clear goal/);
    expect(result).not.toMatch(/^\s*1[.)]/m);
  });

  it("preserves non-numbered lines unchanged", () => {
    const body = `Some prose paragraph.\n\nAnother paragraph.`;
    const result = stripListicleFormatting(body);
    expect(result).toBe(body);
  });

  it("collapses multiple blank lines into one", () => {
    const body = `1. Clarify Your Why\n\n\n\n2. Fight Perfectionism\nContent.`;
    const result = stripListicleFormatting(body);
    expect(result).not.toMatch(/\n{3,}/);
  });
});

// ─── 4. Expansion pass with injected callModel ────────────────────────────────

describe("runPersonalAdvisoryExpansionPass", () => {
  it("returns expanded=true and structurally correct output when LLM returns good rewrite", async () => {
    const mock = makeMockCallModel(P14_GOOD_EXPANSION);
    const result = await runPersonalAdvisoryExpansionPass(
      P14_LISTICLE_BODY, P14_PROMPT,
      ["conditional_reasoning", "decision_boundary"], true, ["1. Clarify Your Why"],
      null, undefined, mock,
    );
    expect(result.expanded).toBe(true);
    expect(result.usedFallback).toBe(false);
    expect(result.degraded).toBe(false);
    expect(result.output).toBe(P14_GOOD_EXPANSION);
    expect(result.postExpansionStructurePassed).toBe(true);
    expect(result.postExpansionListiclePassed).toBe(true);
    expect(mock).toHaveBeenCalledOnce();
  });

  it("C-2: uses degraded fallback (not original) when LLM returns another listicle", async () => {
    const mock = makeMockCallModel(P14_LISTICLE_BODY);
    const result = await runPersonalAdvisoryExpansionPass(
      P14_LISTICLE_BODY, P14_PROMPT,
      ["conditional_reasoning", "decision_boundary"], true, [],
      null, undefined, mock,
    );
    // Fail-closed: must NOT return the original listicle
    expect(result.output).not.toBe(P14_LISTICLE_BODY);
    expect(result.expanded).toBe(false);
    expect(result.usedFallback).toBe(true);
    // C-2: fallback is degraded — hardcoded structural boilerplate is NOT appended
    expect(result.degraded).toBe(true);
    // M-8: fallback must not itself be a listicle
    const postListicle = detectPersonalAdvisoryListicle(result.output, P14_PROMPT);
    expect(postListicle.isListicle).toBe(false);
  });

  it("C-2: uses degraded fallback (not original) when LLM returns empty output", async () => {
    const mock = makeMockCallModel("");
    const result = await runPersonalAdvisoryExpansionPass(
      P14_LISTICLE_BODY, P14_PROMPT,
      ["conditional_reasoning"], false, [],
      null, undefined, mock,
    );
    expect(result.output).not.toBe(P14_LISTICLE_BODY);
    expect(result.usedFallback).toBe(true);
    expect(result.degraded).toBe(true);
    // C-2: fallback is structurally incomplete (no hardcoded elements appended)
    // — do NOT assert passesStructureCheck: true
    const postListicle = detectPersonalAdvisoryListicle(result.output, P14_PROMPT);
    expect(postListicle.isListicle).toBe(false);
  });

  it("C-2: uses degraded fallback (not original) when LLM call throws", async () => {
    const mock = vi.fn().mockRejectedValue(new Error("API unavailable"));
    const result = await runPersonalAdvisoryExpansionPass(
      P14_LISTICLE_BODY, P14_PROMPT,
      ["conditional_reasoning"], false, [],
      null, undefined, mock,
    );
    expect(result.output).not.toBe(P14_LISTICLE_BODY);
    expect(result.usedFallback).toBe(true);
    expect(result.degraded).toBe(true);
    const postListicle = detectPersonalAdvisoryListicle(result.output, P14_PROMPT);
    expect(postListicle.isListicle).toBe(false);
  });

  it("M-8: 1) style listicle input + LLM throws → fallback strips 1) forbidden headers, preserves body text", async () => {
    const parenListicle = `Here is what to do:\n\n1) Clarify your motivation\nKnow why this matters.\n\n2) Set a routine\nConsistency beats motivation.\n\n3) Fight perfectionism\nDone beats perfect.`;
    const mock = vi.fn().mockRejectedValue(new Error("API unavailable"));
    const result = await runPersonalAdvisoryExpansionPass(
      parenListicle, P14_PROMPT,
      ["conditional_reasoning", "decision_boundary"], true, [],
      null, undefined, mock,
    );
    expect(result.usedFallback).toBe(true);
    expect(result.degraded).toBe(true);
    expect(result.output).not.toBe(parenListicle);
    // M-8: fallback must not itself be a listicle
    expect(result.postExpansionListiclePassed).toBe(true);
    expect(detectPersonalAdvisoryListicle(result.output, P14_PROMPT).isListicle).toBe(false);
    // C-2: structural pass is not guaranteed on the degraded path
    // The postExpansionStructurePassed flag must reflect actual validation (may be false)
  });

  it("C-2: fallback postExpansion flags reflect actual validation, not hardcoded true", async () => {
    const mock = vi.fn().mockRejectedValue(new Error("API down"));
    const result = await runPersonalAdvisoryExpansionPass(
      P14_LISTICLE_BODY, P14_PROMPT,
      ["conditional_reasoning", "decision_boundary"], true, [],
      null, undefined, mock,
    );
    expect(result.usedFallback).toBe(true);
    // Verify returned flags match what actual validators return on the fallback output
    const actualStructure = checkPersonalAdvisoryStructure(result.output);
    const actualListicle = detectPersonalAdvisoryListicle(result.output, P14_PROMPT);
    expect(result.postExpansionStructurePassed).toBe(actualStructure.passesStructureCheck);
    expect(result.postExpansionListiclePassed).toBe(!actualListicle.isListicle);
  });

  it("expansionReason contains listicle marker and missing element marker", async () => {
    const mock = makeMockCallModel(P14_GOOD_EXPANSION);
    const result = await runPersonalAdvisoryExpansionPass(
      P14_LISTICLE_BODY, P14_PROMPT,
      ["conditional_reasoning", "decision_boundary"], true, [],
      null, undefined, mock,
    );
    // Format: "listicle+missing:conditional_reasoning,decision_boundary"
    expect(result.expansionReason).toContain("listicle");
    expect(result.expansionReason).toContain("missing:");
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
    expect(result.degraded).toBe(false);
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
  it("C-2: gate uses degraded fallback when LLM returns another listicle — output differs from original", async () => {
    const mock = makeMockCallModel(P14_LISTICLE_BODY);
    const result = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, P14_PROMPT, "personal_advisory_reflection", null, mock,
    );
    expect(result.gateRan).toBe(true);
    expect(result.expansionAttempted).toBe(true);
    expect(result.expansionFired).toBe(false);
    expect(result.usedFallback).toBe(true);
    // C-2: fallback is degraded — no hardcoded structural elements appended
    expect(result.degraded).toBe(true);
    // Must NOT return the original listicle
    expect(result.output).not.toBe(P14_LISTICLE_BODY);
    // M-8: fallback must not itself be a listicle
    expect(detectPersonalAdvisoryListicle(result.output, P14_PROMPT).isListicle).toBe(false);
    // gateLog must record the fallback_degraded path
    expect(result.gateLog.path).toBe("fallback_degraded");
  });

  it("C-2: gate uses degraded fallback when LLM throws — output differs from original listicle", async () => {
    const mock = vi.fn().mockRejectedValue(new Error("LLM unavailable"));
    const result = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, P14_PROMPT, "personal_advisory_reflection", null, mock,
    );
    expect(result.usedFallback).toBe(true);
    expect(result.degraded).toBe(true);
    expect(result.output).not.toBe(P14_LISTICLE_BODY);
    expect(detectPersonalAdvisoryListicle(result.output, P14_PROMPT).isListicle).toBe(false);
  });
});

// ─── 7. P14 regression ────────────────────────────────────────────────────────

describe("P14 regression — listicle body flagged and expansion produces compliant output", () => {
  it("P14 listicle body fails structural check", () => {
    // Called without a userInput prompt → default_par obligations (concrete_action
    // is the only hard-required element). The listicle lacks concrete action, so
    // the check fails. Conditional/decision elements are recommended but not
    // hard-required for default_par, so they do not appear in missingElements.
    const r = checkPersonalAdvisoryStructure(P14_LISTICLE_BODY);
    expect(r.passesStructureCheck).toBe(false);
    expect(r.missingElements).toContain("concrete_action");
    expect(r.missingElements).not.toContain("conditional_reasoning");
    expect(r.missingElements).not.toContain("decision_boundary");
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
    expect(result.degraded).toBe(false);
    const finalStructure = checkPersonalAdvisoryStructure(result.output);
    expect(finalStructure.passesStructureCheck).toBe(true);
    expect(finalStructure.hasConditionalReasoning).toBe(true);
    expect(finalStructure.hasDecisionBoundary).toBe(true);
    expect(finalStructure.hasConcreteAction).toBe(true);
    expect(detectPersonalAdvisoryListicle(result.output, P14_PROMPT).isListicle).toBe(false);
  });

  it("C-2: P14 gate when expansion fails — returns degraded fallback (not original listicle)", async () => {
    const mock = vi.fn().mockRejectedValue(new Error("API down"));
    const result = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, P14_PROMPT, "personal_advisory_reflection", null, mock,
    );
    expect(result.usedFallback).toBe(true);
    expect(result.degraded).toBe(true);
    expect(result.output).not.toBe(P14_LISTICLE_BODY);
    // M-8: fallback must not itself be a listicle
    expect(detectPersonalAdvisoryListicle(result.output, P14_PROMPT).isListicle).toBe(false);
    // C-2: structural pass NOT guaranteed (no hardcoded elements injected)
    // do NOT assert checkPersonalAdvisoryStructure(result.output).passesStructureCheck === true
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
    // It must pass all three structural element checks (LLM expansion succeeded)
    const finalStructure = checkPersonalAdvisoryStructure(finalSynthesizedOutput);
    expect(finalStructure.passesStructureCheck).toBe(true);
    expect(finalStructure.hasConditionalReasoning).toBe(true);
    expect(finalStructure.hasDecisionBoundary).toBe(true);
    expect(finalStructure.hasConcreteAction).toBe(true);
    // It must not be a listicle
    expect(detectPersonalAdvisoryListicle(finalSynthesizedOutput, P14_PROMPT).isListicle).toBe(false);
  });

  it("C-2: P14 listicle: synthesizer receives degraded fallback when LLM fails (never the original listicle)", async () => {
    const mock = vi.fn().mockRejectedValue(new Error("LLM unavailable"));

    const gateOutcome = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, P14_PROMPT, "personal_advisory_reflection", null, mock,
    );
    const finalSynthesizedOutput = gateOutcome.expansionAttempted
      ? gateOutcome.output
      : P14_LISTICLE_BODY;

    // Must NOT be the original listicle (M-8 targeted stripping)
    expect(finalSynthesizedOutput).not.toBe(P14_LISTICLE_BODY);
    // M-8: fallback must not be a listicle
    expect(detectPersonalAdvisoryListicle(finalSynthesizedOutput, P14_PROMPT).isListicle).toBe(false);
    // C-2: fallback is degraded — structural pass NOT guaranteed
    expect(gateOutcome.degraded).toBe(true);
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

// ─── 11. M-10: Binary career fast-pass ────────────────────────────────────────

describe("M-10: binary career fast-pass", () => {
  describe("isBinaryCareerPrompt", () => {
    it("detects 'should I stay or leave' pattern", () => {
      expect(isBinaryCareerPrompt("Should I stay in my current job or leave for this new offer?")).toBe(true);
    });
    it("detects 'should I accept the job offer' pattern", () => {
      expect(isBinaryCareerPrompt("Should I accept this job offer from Google?")).toBe(true);
    });
    it("detects 'should I quit my job' pattern", () => {
      expect(isBinaryCareerPrompt("I'm wondering if I should quit my job. What do you think?")).toBe(true);
    });
    it("detects 'should I take this role' pattern", () => {
      expect(isBinaryCareerPrompt("Should I take this senior role or stay where I am?")).toBe(true);
    });
    it("detects 'accept or decline the promotion' pattern", () => {
      expect(isBinaryCareerPrompt("Should I accept or decline the promotion I was offered?")).toBe(true);
    });
    it("does NOT detect non-binary career prompt", () => {
      expect(isBinaryCareerPrompt("I feel stuck in my career and don't know what direction to take.")).toBe(false);
    });
    it("does NOT detect unrelated decision prompt", () => {
      expect(isBinaryCareerPrompt("Should I move to a new city for personal reasons?")).toBe(false);
    });
    it("does NOT detect empty input", () => {
      expect(isBinaryCareerPrompt("")).toBe(false);
    });
  });

  it("M-10: binary career prompt with directional content skips conditional_reasoning requirement", async () => {
    // Binary career output with decision boundary + concrete action, but NO "WHEN THIS CHANGES"
    const binaryOutput = `The question of whether to accept this offer comes down to one diagnostic: is this role taking you toward what you want to build over the next five years, or away from it?

BOTTOM LINE: Accept the offer if the role is directionally right; decline if you are accepting it primarily because it is available and pays more.

If the role builds toward the trajectory you have named → accept. If you are primarily motivated by the money or the fact that the offer arrived → decline; you are accepting for the wrong reasons and you will be back in the same position in two years.

The concrete step today: write one sentence about what you want your career to look like in five years. Then re-read the offer description. If the two align, you have your answer.`;

    const binaryPrompt = "Should I accept this job offer from Google or stay at my current company?";

    // Should NOT fire expansion — binary career fast-pass applies
    const mock = makeMockCallModel("should not be called");
    const result = await runPersonalAdvisoryQualityGate(
      binaryOutput, binaryPrompt, "personal_advisory_reflection", null, mock,
    );
    expect(result.binaryCareerFastPass).toBe(true);
    expect(result.expansionAttempted).toBe(false);
    expect(result.degraded).toBe(false);
    expect(result.output).toBe(binaryOutput);
    expect(mock).not.toHaveBeenCalled();
    expect(result.gateLog.path).toBe("binary_fast_pass");
  });

  it("M-10: binary career prompt still fires expansion when output is a listicle", async () => {
    // Even with a binary career prompt, a listicle is a hard disqualifier (M-9 ordering)
    const mock = makeMockCallModel(P14_GOOD_EXPANSION);
    const binaryPrompt = "Should I quit my job and take this offer?";
    const result = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, binaryPrompt, "personal_advisory_reflection", null, mock,
    );
    // Listicle is a hard disqualifier — binary career fast-pass does NOT apply
    expect(result.expansionAttempted).toBe(true);
    expect(result.binaryCareerFastPass).toBe(false);
  });
});

// ─── 12. gateLog audit record ─────────────────────────────────────────────────

describe("gateLog structured audit record", () => {
  it("records 'skipped' path for non-advisory routes", async () => {
    const mock = makeMockCallModel("unreachable");
    const result = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, P14_PROMPT, "research_analysis_evidence", null, mock,
    );
    expect(result.gateLog.path).toBe("skipped");
    expect(result.gateLog.gateRan ?? result.gateRan).toBe(false);
  });

  it("records 'natural_pass' for compliant non-canonical output", async () => {
    const mock = makeMockCallModel("unreachable");
    const result = await runPersonalAdvisoryQualityGate(
      P12_HIGH_SCORING_BODY, P12_PROMPT, "personal_advisory_reflection", null, mock,
    );
    // P12 passes naturally (has all structural elements, no canonical markers)
    expect(["natural_pass", "canonical_pass"]).toContain(result.gateLog.path);
    expect(result.gateLog.expansionFired).toBe(false);
  });

  it("records 'expansion_used' for successful LLM expansion", async () => {
    const mock = makeMockCallModel(P14_GOOD_EXPANSION);
    const result = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, P14_PROMPT, "personal_advisory_reflection", null, mock,
    );
    expect(result.gateLog.path).toBe("expansion_used");
    expect(result.gateLog.expansionFired).toBe(true);
    expect(result.gateLog.degraded).toBe(false);
  });

  it("records 'fallback_degraded' when LLM fails", async () => {
    const mock = vi.fn().mockRejectedValue(new Error("API down"));
    const result = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, P14_PROMPT, "personal_advisory_reflection", null, mock,
    );
    expect(result.gateLog.path).toBe("fallback_degraded");
    expect(result.gateLog.usedFallback).toBe(true);
    expect(result.gateLog.degraded).toBe(true);
  });

  it("gateLog includes sessionId and routeFamily", async () => {
    const mock = makeMockCallModel(P14_GOOD_EXPANSION);
    const result = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, P14_PROMPT, "personal_advisory_reflection", 42, mock,
    );
    expect(result.gateLog.sessionId).toBe(42);
    expect(result.gateLog.routeFamily).toBe("personal_advisory_reflection");
  });
});

// ─── 13. isExpansionOutputAcceptable ─────────────────────────────────────────

describe("isExpansionOutputAcceptable", () => {
  it("accepts P14_GOOD_EXPANSION", () => {
    expect(isExpansionOutputAcceptable(P14_GOOD_EXPANSION)).toBe(true);
  });

  it("rejects empty string", () => {
    expect(isExpansionOutputAcceptable("")).toBe(false);
  });

  it("rejects output under 150 chars", () => {
    expect(isExpansionOutputAcceptable("Short output.")).toBe(false);
  });

  it("rejects output that is 150+ chars but has zero structural signals", () => {
    // Pure generic filler — no conditional reasoning, no decision boundary, no action
    const filler = "This is a very generic response that does not contain any specific advice. ".repeat(3);
    expect(isExpansionOutputAcceptable(filler)).toBe(false);
  });
});
