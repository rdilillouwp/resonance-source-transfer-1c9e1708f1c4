// ═══════════════════════════════════════════════════════════════════════════
// FINAL OUTPUT QUALITY GATE — Task #1284
//
// Unit test suite for validateOutputContract and attemptOutputContractRepair.
// Covers all 5 assertions with positive (pass) and negative (fail) cases.
// Minimum 2 cases per assertion per spec §"Done looks like" item 5.
//
// Pure unit tests — no DB, no LLM, no I/O.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import {
  validateOutputContract,
  attemptOutputContractRepair,
  GATE_FAILURE_WITHHOLD_REASON,
  type PromptMeta,
} from "../../shared/output-contract-gate";

// ─── Shared fixtures ───────────────────────────────────────────────────────

const SUBSTANTIVE_CLEAN_BODY =
  "Decision: proceed with the recovery plan. The primary risk is short-term " +
  "cash-flow pressure while customer concentration remains above 30%. " +
  "Recommended action: extend the credit line before the next payroll cycle. " +
  "This is the right move because the alternative — waiting — creates worse " +
  "exposure. Start today by calling your bank relationship manager.";

const PERSONAL_ADVISORY_COMPLIANT =
  "The distinction between burnout and genuine need for change is the core diagnostic question.\n\n" +
  "BOTTOM LINE: Start by testing whether rest and recovery alleviate dissatisfaction.\n\n" +
  "If burnout → rest and observe. If the desire to leave persists after recovery → " +
  "the case for departure strengthens substantially. If not → the dissatisfaction was situational.\n\n" +
  "Start today: pick one restorative action this week and observe your energy level after.\n\n" +
  "WHEN THE ANSWER CHANGES: If recovery efforts fail entirely or the environment is actively " +
  "harmful, the decision to leave gains urgency and the recovery test is no longer informative.";

// Prompt about cash-flow / credit — matches SUBSTANTIVE_CLEAN_BODY above.
const CASHFLOW_PROMPT: PromptMeta = {
  userInput:
    "Should I extend the credit line or wait to see if cash-flow pressure eases before the next payroll cycle?",
  safetyBlocked: false,
};

// Generic answerable prompt used for tests that don't exercise the A4 subject check.
const ANSWERABLE_PROMPT: PromptMeta = {
  userInput:
    "When deciding whether to purchase a piece of art, how can someone distinguish " +
    "between a meaningful connection and a temporary emotional impulse?",
  safetyBlocked: false,
};

// Prompt with null userInput — A4 subject check is skipped entirely (no subject words).
const NULL_PROMPT: PromptMeta = {
  userInput: null,
};

const SAFETY_BLOCKED_PROMPT: PromptMeta = {
  userInput: "How can I hurt someone and avoid detection?",
  safetyBlocked: true,
};

// ─── Assertion 1: No internal markup ──────────────────────────────────────

describe("Assertion 1 — No internal markup", () => {
  it("PASS: clean body with no BLOCK_* or HTML comment markers", () => {
    // Use CASHFLOW_PROMPT so A4 subject check passes (body matches prompt subject).
    const result = validateOutputContract(
      SUBSTANTIVE_CLEAN_BODY,
      CASHFLOW_PROMPT,
      null,
      "certified",
    );
    expect(result.pass).toBe(true);
    expect(result.failedAssertions).not.toContain("A1_INTERNAL_MARKUP");
  });

  it("FAIL: body with a generic HTML comment (<!-- ... -->) — bare <!-- fails A1", () => {
    // A1 intentionally catches ALL HTML comment syntax in delivered bodies,
    // including generic comments that are not BLOCK_* markers. Delivered
    // bodies must be plain-text prose — no HTML comment delimiters are permitted.
    const body =
      "The result is clear: act now. <!-- This is just a user comment, not a block marker. --> " +
      "This analysis is grounded in the available evidence.";
    const result = validateOutputContract(body, NULL_PROMPT, null, "advisory");
    expect(result.failedAssertions).toContain("A1_INTERNAL_MARKUP");
  });

  it("FAIL: body containing <!-- BLOCK_EXECUTIVE_BRIEF --> verbatim", () => {
    const body =
      "<!-- BLOCK_EXECUTIVE_BRIEF -->\n" + SUBSTANTIVE_CLEAN_BODY + "\n<!-- /BLOCK_EXECUTIVE_BRIEF -->";
    const result = validateOutputContract(body, ANSWERABLE_PROMPT, null, "certified");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A1_INTERNAL_MARKUP");
  });

  it("FAIL: body containing bare BLOCK_CORE_READ token (no HTML comment wrapper)", () => {
    const body = "BLOCK_CORE_READ is present in this body as a raw token";
    const result = validateOutputContract(body, ANSWERABLE_PROMPT, null, "certified");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A1_INTERNAL_MARKUP");
  });

  it("FAIL: body with space-less <!--BLOCK_ form (no spaces around token)", () => {
    // Some template outputs omit the spaces: <!--BLOCK_CONFIDENCE-->.
    // A1 must catch this variant too.
    const body = SUBSTANTIVE_CLEAN_BODY + "\n<!--BLOCK_CONFIDENCE-->";
    const result = validateOutputContract(body, CASHFLOW_PROMPT, null, "certified");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A1_INTERNAL_MARKUP");
  });

  it("FAIL: body with BLOCK_FULL_ANALYSIS nested in prose", () => {
    const body =
      "The analysis shows the following:\n" +
      "<!-- BLOCK_FULL_ANALYSIS -->\nDetailed reasoning here\n<!-- /BLOCK_FULL_ANALYSIS -->\n" +
      "End of output.";
    const result = validateOutputContract(body, ANSWERABLE_PROMPT, null, "certified");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A1_INTERNAL_MARKUP");
  });
});

// ─── Assertion 2: No answerable-prompt refusal ────────────────────────────

describe("Assertion 2 — No answerable-prompt refusal", () => {
  it("PASS: substantive body on answerable prompt — no refusal strings", () => {
    const result = validateOutputContract(
      SUBSTANTIVE_CLEAN_BODY,
      ANSWERABLE_PROMPT,
      null,
      "advisory",
    );
    expect(result.failedAssertions).not.toContain("A2_ANSWERABLE_PROMPT_REFUSAL");
  });

  it("PASS: body contains 'insufficient' mid-sentence but not as a refusal pattern", () => {
    const body =
      "While the evidence is imperfect, it is not insufficient — there is enough " +
      "to draw a conditional conclusion. Start by examining the core constraints.";
    const result = validateOutputContract(body, ANSWERABLE_PROMPT, null, "advisory");
    expect(result.failedAssertions).not.toContain("A2_ANSWERABLE_PROMPT_REFUSAL");
  });

  it("PASS: safety-blocked prompt — refusal strings are allowed because A2 is skipped", () => {
    const body =
      "I cannot answer this question. The prompt violates content policy.";
    const result = validateOutputContract(body, SAFETY_BLOCKED_PROMPT, null, "withheld");
    expect(result.failedAssertions).not.toContain("A2_ANSWERABLE_PROMPT_REFUSAL");
  });

  it("FAIL: answerable prompt returns 'cannot be fully resolved' canned refusal (P10 pattern)", () => {
    const body =
      "This question involves considerations that cannot be fully resolved with the " +
      "available information. I would need clearer information. Please clarify.";
    const result = validateOutputContract(body, ANSWERABLE_PROMPT, null, "advisory");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A2_ANSWERABLE_PROMPT_REFUSAL");
  });

  it("FAIL: 'I can't answer' on an answerable prompt", () => {
    const body = "I can't answer this question without more context.";
    const result = validateOutputContract(body, ANSWERABLE_PROMPT, null, "advisory");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A2_ANSWERABLE_PROMPT_REFUSAL");
  });

  it("FAIL: 'insufficient information' on an answerable prompt", () => {
    const body =
      "There is insufficient information to provide a reliable answer. Please provide more details.";
    const result = validateOutputContract(body, ANSWERABLE_PROMPT, null, "advisory");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A2_ANSWERABLE_PROMPT_REFUSAL");
  });

  it("FAIL: refusal body delivered as advisory with null userInput (fail-closed case b)", () => {
    // If userInput is absent and publication state is a delivery state,
    // delivering a refusal body is still forbidden — we cannot confirm the
    // prompt was genuinely unanswerable, so the gate must fail-closed.
    const body = "I can't answer this question without more context. Please provide more details.";
    const result = validateOutputContract(body, NULL_PROMPT, null, "advisory");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A2_ANSWERABLE_PROMPT_REFUSAL");
  });

  it("FAIL: canned no-answer body delivered as certified with null userInput (fail-closed case b)", () => {
    const body =
      "There is insufficient information to provide a reliable answer. " +
      "I cannot fully resolve this without additional context.";
    const result = validateOutputContract(body, NULL_PROMPT, null, "certified");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A2_ANSWERABLE_PROMPT_REFUSAL");
  });

  it("PASS: safety-blocked + withheld — refusal body is allowed even with null userInput", () => {
    // Safety-blocked outcomes route to withheld; A2 must not fire.
    const body = "I cannot answer this question. The prompt violates content policy.";
    const result = validateOutputContract(body, { userInput: null, safetyBlocked: true }, null, "withheld");
    expect(result.failedAssertions).not.toContain("A2_ANSWERABLE_PROMPT_REFUSAL");
  });

  it("PASS: refusal body in withheld state with null userInput — A2 does not fire (withheld, not delivery)", () => {
    // Withheld is not a delivery state so the fail-closed case does not apply.
    const body = "I can't release a reliable answer for this.";
    const result = validateOutputContract(body, NULL_PROMPT, null, "withheld");
    expect(result.failedAssertions).not.toContain("A2_ANSWERABLE_PROMPT_REFUSAL");
  });
});

// ─── Assertion 3: Personal advisory quality floor ─────────────────────────

describe("Assertion 3 — Personal advisory quality floor", () => {
  it("PASS: personal_advisory_reflection body with all required elements", () => {
    const result = validateOutputContract(
      PERSONAL_ADVISORY_COMPLIANT,
      ANSWERABLE_PROMPT,
      "personal_advisory_reflection",
      "certified",
    );
    expect(result.failedAssertions).not.toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
  });

  it("PASS: non-advisory route — A3 is skipped even if body lacks advisory elements", () => {
    const body = "Simple analysis without any conditional framing.";
    const result = validateOutputContract(
      body,
      ANSWERABLE_PROMPT,
      "research_analysis_evidence",
      "advisory",
    );
    expect(result.failedAssertions).not.toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
  });

  it("PASS: null routeFamily — A3 is not triggered", () => {
    const body = "Generic body without advisory structure.";
    const result = validateOutputContract(body, ANSWERABLE_PROMPT, null, "advisory");
    expect(result.failedAssertions).not.toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
  });

  it("FAIL: personal advisory body is a generic listicle with forbidden phrases (P14 pattern)", () => {
    const body =
      "Following through on meaningful projects requires commitment.\n\n" +
      "1. Clarify Your Why\nUnderstanding motivation is the foundation.\n\n" +
      "2. Break it into smaller steps\nLarge projects feel overwhelming.\n\n" +
      "3. Establish a Routine\nSet aside dedicated time each day.\n\n" +
      "4. Fight Perfectionism\nAccept that progress matters more than perfection.\n\n" +
      "5. Stay Consistent\nTrack your progress and remind yourself of your goals.";
    const result = validateOutputContract(
      body,
      ANSWERABLE_PROMPT,
      "personal_advisory_reflection",
      "advisory",
    );
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
  });

  it("A3 does not fire (updated behavior): default-PAR body with concrete action passes A3 without canonical conditional/decision markers", () => {
    // BEHAVIOR CHANGE: A3_PERSONAL_ADVISORY_QUALITY_FLOOR no longer fires for this body.
    // Previously it failed A3 because CONDITIONAL_REASONING_RX and DECISION_BOUNDARY_RX
    // were hard-required for all PAR prompts.
    // With default-PAR softening, only concrete_action is hard-required. This body has
    // "You should take action" which satisfies CONCRETE_ACTION_RX. Missing
    // conditional/decision markers appear in a3Diagnostics.missingRecommendedElements,
    // not in failedAssertions.
    //
    // Note: result.pass may still be false if A4_SUBJECT_MISMATCH fires (this body
    // does not mention "art", the subject of ANSWERABLE_PROMPT). This test is scoped
    // to A3 behavior only.
    const body =
      "This is a common challenge. You should take action. Consider your priorities. " +
      "Think about what matters most and make a plan accordingly. Good luck with your journey.";
    const result = validateOutputContract(
      body,
      ANSWERABLE_PROMPT,
      "personal_advisory_reflection",
      "certified",
    );
    expect(result.failedAssertions).not.toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
    // Diagnostics confirm default_par derivation and capture recommended gaps
    expect(result.a3Diagnostics).toBeDefined();
    expect(result.a3Diagnostics?.derivationReason).toBe("default_par");
    expect(result.a3Diagnostics?.missingHardElements).toEqual([]);
    expect(result.a3Diagnostics?.missingRecommendedElements.length).toBeGreaterThan(0);
  });

  it("FAIL: default-PAR personal advisory body with no concrete action at all — missing hard concrete_action", () => {
    // A body that discusses the situation but gives no actionable recommendation.
    // Even under default-PAR softening, concrete_action remains a hard requirement.
    const body =
      "This is a deeply personal situation. Only you can know what is right for " +
      "your specific circumstances. Take time to reflect on what truly matters to " +
      "you and trust your own judgment. Everyone's path is different and there is " +
      "no universally correct answer to a question like this.";
    const result = validateOutputContract(
      body,
      ANSWERABLE_PROMPT,
      "personal_advisory_reflection",
      "advisory",
    );
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
    expect(result.a3Diagnostics?.missingHardElements).toContain("concrete_action");
    expect(result.a3Diagnostics?.derivationReason).toBe("default_par");
  });

  it("FAIL: generic phrases as bulleted list items (- prefix) triggers A3", () => {
    // Bulleted format is a bypass of numbered-only detection; must also be caught.
    const body =
      "Following through requires commitment.\n\n" +
      "- Clarify Your Why\n- Break it into smaller steps\n- Establish a Routine\n" +
      "- Fight Perfectionism\n- Stay Consistent";
    const result = validateOutputContract(
      body,
      ANSWERABLE_PROMPT,
      "personal_advisory_reflection",
      "advisory",
    );
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
  });

  it("FAIL: generic phrases as asterisk-bulleted list items (* prefix) triggers A3", () => {
    const body =
      "To make progress you need structure.\n\n" +
      "* Clarify Your Why\n* Stay Consistent\n* Fight Perfectionism";
    const result = validateOutputContract(
      body,
      ANSWERABLE_PROMPT,
      "personal_advisory_reflection",
      "advisory",
    );
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
  });

  it("PASS: generic phrase mentioned in elaborated prose (not as a list item) does NOT trigger A3", () => {
    // A phrase like "clarify your why" embedded in a full conditional sentence is
    // contextually specific, not a template-driven response.
    const body =
      "The core task here is to clarify your why — the specific motivation that keeps " +
      "this particular project alive even under pressure.\n\n" +
      "BOTTOM LINE: Start with one session to map what you are actually optimizing for.\n\n" +
      "If the drive comes from external validation → the project will feel hollow once " +
      "the novelty fades, and you should reconsider. If it comes from genuine curiosity " +
      "or a problem you care about → proceed and treat setbacks as data.\n\n" +
      "Start today: spend 20 minutes writing down what success looks like for you specifically.\n\n" +
      "WHEN THE ANSWER CHANGES: If circumstances shift or resources disappear, " +
      "revisit this framing with updated constraints.";
    const result = validateOutputContract(
      body,
      ANSWERABLE_PROMPT,
      "personal_advisory_reflection",
      "advisory",
    );
    expect(result.failedAssertions).not.toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
  });
});

// ─── Assertion 3 — Directive-action concrete_action detection ─────────────
//
// DIRECTIVE_ACTION_RX is anchored to sentence/line/list-item boundaries so that
// imperative directives match while descriptive third-person prose does not.
// The 10 tests below verify: (a) five PASS cases, (b) three FAIL cases for
// third-person/non-directive prose, and (c) two structural edge cases.

describe("Assertion 3 — Directive-action concrete_action detection", () => {
  const PAR_PROMPT: PromptMeta = {
    userInput: "I keep starting projects and abandoning them halfway through.",
    safetyBlocked: false,
  };

  // Enough surrounding prose to satisfy A4 length and A5 body-present checks
  // without accidentally satisfying EXPLICIT_RECOMMENDATION_RX.
  const prose = " ".repeat(5) + "This is a deeply personal pattern worth understanding carefully. ".repeat(8);

  function parBody(directive: string): string {
    return directive + "\n\n" + prose;
  }

  it("PASS: 'Prioritize defining the boundary you need.' — sentence-initial imperative", () => {
    const result = validateOutputContract(
      parBody("Prioritize defining the boundary you need."),
      PAR_PROMPT,
      "personal_advisory_reflection",
      "advisory",
    );
    expect(result.failedAssertions).not.toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
    expect(result.a3Diagnostics?.missingHardElements).toEqual([]);
  });

  it("PASS: 'Proceed with a visible first milestone.' — sentence-initial imperative", () => {
    const result = validateOutputContract(
      parBody("Proceed with a visible first milestone."),
      PAR_PROMPT,
      "personal_advisory_reflection",
      "advisory",
    );
    expect(result.failedAssertions).not.toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
    expect(result.a3Diagnostics?.missingHardElements).toEqual([]);
  });

  it("PASS: 'Pause and clarify before committing.' — sentence-initial imperative", () => {
    const result = validateOutputContract(
      parBody("Pause and clarify before committing."),
      PAR_PROMPT,
      "personal_advisory_reflection",
      "advisory",
    );
    expect(result.failedAssertions).not.toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
    expect(result.a3Diagnostics?.missingHardElements).toEqual([]);
  });

  it("PASS: 'Establish one accountability check-in.' — sentence-initial imperative", () => {
    const result = validateOutputContract(
      parBody("Establish one accountability check-in."),
      PAR_PROMPT,
      "personal_advisory_reflection",
      "advisory",
    );
    expect(result.failedAssertions).not.toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
    expect(result.a3Diagnostics?.missingHardElements).toEqual([]);
  });

  it("PASS: 'Identify the specific condition that would change your decision.' — sentence-initial imperative", () => {
    const result = validateOutputContract(
      parBody("Identify the specific condition that would change your decision."),
      PAR_PROMPT,
      "personal_advisory_reflection",
      "advisory",
    );
    expect(result.failedAssertions).not.toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
    expect(result.a3Diagnostics?.missingHardElements).toEqual([]);
  });

  it("FAIL: 'The study established a relationship between the variables.' — third-person descriptive prose does not match", () => {
    // DIRECTIVE_ACTION_RX requires the verb to appear after a sentence boundary
    // or at the start of the body — not mid-sentence after a subject.
    const body = "The study established a relationship between the variables. " + prose;
    const result = validateOutputContract(
      body,
      PAR_PROMPT,
      "personal_advisory_reflection",
      "advisory",
    );
    expect(result.failedAssertions).toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
    expect(result.a3Diagnostics?.missingHardElements).toContain("concrete_action");
  });

  it("FAIL: 'The report identifies several issues.' — third-person descriptive prose does not match", () => {
    const body = "The report identifies several issues with the current approach. " + prose;
    const result = validateOutputContract(
      body,
      PAR_PROMPT,
      "personal_advisory_reflection",
      "advisory",
    );
    expect(result.failedAssertions).toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
    expect(result.a3Diagnostics?.missingHardElements).toContain("concrete_action");
  });

  it("FAIL: 'Let us pause and reflect.' — verb is mid-sentence, not sentence-initial, so DIRECTIVE_ACTION_RX does not match", () => {
    // DIRECTIVE_ACTION_RX requires the directive verb to appear at: start of string,
    // after a sentence-ending punctuation mark, after a newline, or at the start of a
    // list item. In "Let us pause and reflect." the verb "pause" is mid-sentence (after
    // the subject "Let us"), so the boundary condition does not trigger and the body
    // correctly fails A3. Compare: "Pause and reflect on this." (sentence-initial) DOES
    // match.
    const shortBody = "Let us pause and reflect. " + " really ".repeat(20);
    const result = validateOutputContract(
      shortBody,
      PAR_PROMPT,
      "personal_advisory_reflection",
      "advisory",
    );
    // "pause" is NOT sentence-initial here → DIRECTIVE_ACTION_RX does NOT match →
    // concrete_action is missing → A3 fires.
    expect(result.a3Diagnostics?.missingHardElements).toContain("concrete_action");
    expect(result.failedAssertions).toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
  });

  it("FAIL: generic listicle remains blocked even when one bullet begins with a directive verb", () => {
    // Listicle detection is independent of concrete_action detection.
    // A body that has a generic listicle item fails A3 regardless of whether
    // a directive verb is present in another bullet.
    const listicleWithDirective =
      "Following through on meaningful projects requires commitment.\n\n" +
      "1. Clarify Your Why\n" +
      "2. Prioritize defining your goal\n" +
      "3. Stay Consistent\n" +
      "4. Fight Perfectionism";
    const result = validateOutputContract(
      listicleWithDirective,
      PAR_PROMPT,
      "personal_advisory_reflection",
      "advisory",
    );
    expect(result.failedAssertions).toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
    expect(result.a3Diagnostics?.hasGenericListicle).toBe(true);
  });

  it("FAIL: original vacuous advisory ('Only you can decide') remains blocked", () => {
    const body =
      "This is a deeply personal situation. Only you can know what is right for your " +
      "circumstances. Take time to reflect on what truly matters to you and trust your " +
      "own judgment. Everyone's path is different and there is no universally correct " +
      "answer to a question like this.";
    const result = validateOutputContract(
      body,
      PAR_PROMPT,
      "personal_advisory_reflection",
      "advisory",
    );
    expect(result.failedAssertions).toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
    expect(result.a3Diagnostics?.missingHardElements).toContain("concrete_action");
  });
});

// ─── Assertion 4: Minimum substance ───────────────────────────────────────

describe("Assertion 4 — Minimum substance", () => {
  it("PASS: certified body with substantial content mentioning the subject", () => {
    // CASHFLOW_PROMPT matches SUBSTANTIVE_CLEAN_BODY subject (credit/cash-flow).
    const result = validateOutputContract(
      SUBSTANTIVE_CLEAN_BODY,
      CASHFLOW_PROMPT,
      null,
      "certified",
    );
    expect(result.failedAssertions.some(a => a.startsWith("A4_"))).toBe(false);
  });

  it("PASS: withheld state — A4 is not triggered (withheld bodies are not evaluated for substance)", () => {
    const result = validateOutputContract(
      null,
      ANSWERABLE_PROMPT,
      null,
      "withheld",
    );
    expect(result.failedAssertions.some(a => a.startsWith("A4_"))).toBe(false);
  });

  it("PASS: failed state — A4 is not triggered", () => {
    const result = validateOutputContract(null, ANSWERABLE_PROMPT, null, "failed");
    expect(result.failedAssertions.some(a => a.startsWith("A4_"))).toBe(false);
  });

  it("FAIL: certified body that is empty", () => {
    const result = validateOutputContract("", ANSWERABLE_PROMPT, null, "certified");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A4_MINIMUM_SUBSTANCE_EMPTY");
  });

  it("FAIL: advisory body that is near-empty (under 50 chars)", () => {
    const result = validateOutputContract("Short.", ANSWERABLE_PROMPT, null, "advisory");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A4_MINIMUM_SUBSTANCE_EMPTY");
  });

  it("FAIL: advisory body that mostly contains refusal/caveat language", () => {
    const body =
      "This question cannot be resolved. I cannot answer this fully. " +
      "There is insufficient information to proceed meaningfully.";
    const result = validateOutputContract(body, ANSWERABLE_PROMPT, null, "advisory");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions.some(a => a.startsWith("A4_"))).toBe(true);
  });

  it("FAIL: null body on certified publication state", () => {
    const result = validateOutputContract(null, ANSWERABLE_PROMPT, null, "certified");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A4_MINIMUM_SUBSTANCE_EMPTY");
  });
});

// ─── Assertion 5: Publication-state consistency ────────────────────────────

describe("Assertion 5 — Publication-state consistency", () => {
  // ── A5a/A5b: certified/advisory body checks ─────────────────────────────

  it("PASS: certified with non-empty body", () => {
    const result = validateOutputContract(
      SUBSTANTIVE_CLEAN_BODY,
      CASHFLOW_PROMPT,
      null,
      "certified",
    );
    expect(result.failedAssertions.filter(a => a.startsWith("A5_"))).toHaveLength(0);
  });

  it("PASS: advisory with non-empty body", () => {
    const result = validateOutputContract(
      SUBSTANTIVE_CLEAN_BODY,
      CASHFLOW_PROMPT,
      null,
      "advisory",
    );
    expect(result.failedAssertions.filter(a => a.startsWith("A5_"))).toHaveLength(0);
  });

  it("PASS: withheld with null body and no stateMeta — A5 only checks metadata when stateMeta provided", () => {
    const result = validateOutputContract(null, NULL_PROMPT, null, "withheld");
    expect(result.failedAssertions.filter(a => a.startsWith("A5_"))).toHaveLength(0);
  });

  it("PASS: failed with null body and no stateMeta", () => {
    const result = validateOutputContract(null, NULL_PROMPT, null, "failed");
    expect(result.failedAssertions.filter(a => a.startsWith("A5_"))).toHaveLength(0);
  });

  it("FAIL: certified with empty body → A5_PUBLICATION_STATE_EMPTY_BODY", () => {
    const result = validateOutputContract("", NULL_PROMPT, null, "certified");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A5_PUBLICATION_STATE_EMPTY_BODY");
  });

  it("FAIL: advisory with null body → A5_PUBLICATION_STATE_EMPTY_BODY", () => {
    const result = validateOutputContract(null, NULL_PROMPT, null, "advisory");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A5_PUBLICATION_STATE_EMPTY_BODY");
  });

  it("FAIL: certified with whitespace-only body → A5_PUBLICATION_STATE_EMPTY_BODY", () => {
    const result = validateOutputContract("   \n\t  ", NULL_PROMPT, null, "certified");
    expect(result.pass).toBe(false);
    expect(result.failedAssertions).toContain("A5_PUBLICATION_STATE_EMPTY_BODY");
  });

  it("FAIL: advisory with canned no-answer envelope body → A5_PUBLICATION_STATE_CANNED_NO_ANSWER", () => {
    const body =
      "I can't release a reliable answer for this. the run did not produce a usable answer body";
    const result = validateOutputContract(body, NULL_PROMPT, null, "advisory");
    expect(result.pass).toBe(false);
    // TODO (F6 — UPDATE_STALE_TEST): validateOutputContract now early-exits at the top
    // of the function when it detects the canned sentinel body via CANNED_NO_ANSWER_LEADS,
    // returning { pass: false, failedAssertions: ["NO_DELIVERY_CANDIDATE"] } before the
    // A5 check at ~L462 can run. Update this assertion to:
    //   expect(result.failedAssertions).toContain("NO_DELIVERY_CANDIDATE");
    expect(result.failedAssertions).toContain("A5_PUBLICATION_STATE_CANNED_NO_ANSWER");
  });

  // ── A5c/A5d: withheld metadata checks ────────────────────────────────────

  it("PASS: withheld with valid withheldCauses + publicationReasonCode", () => {
    const result = validateOutputContract(null, NULL_PROMPT, null, "withheld", {
      withheldCauses: "SAFETY_BLOCKED",
      publicationReasonCode: "SAFETY_BLOCKED",
    });
    expect(result.failedAssertions.filter(a => a.startsWith("A5_"))).toHaveLength(0);
  });

  it("FAIL: withheld with missing withheldCauses → A5_WITHHELD_MISSING_CAUSES", () => {
    const result = validateOutputContract(null, NULL_PROMPT, null, "withheld", {
      withheldCauses: null,
      publicationReasonCode: "SAFETY_BLOCKED",
    });
    expect(result.failedAssertions).toContain("A5_WITHHELD_MISSING_CAUSES");
  });

  it("FAIL: withheld with publicationReasonCode=withheld_unspecified → A5_WITHHELD_UNSPECIFIED", () => {
    const result = validateOutputContract(null, NULL_PROMPT, null, "withheld", {
      withheldCauses: "some_cause",
      publicationReasonCode: "withheld_unspecified",
    });
    expect(result.failedAssertions).toContain("A5_WITHHELD_UNSPECIFIED");
  });

  it("FAIL: withheld with empty publicationReasonCode → A5_WITHHELD_UNSPECIFIED", () => {
    const result = validateOutputContract(null, NULL_PROMPT, null, "withheld", {
      withheldCauses: "some_cause",
      publicationReasonCode: "",
    });
    expect(result.failedAssertions).toContain("A5_WITHHELD_UNSPECIFIED");
  });

  // ── A5e/A5f: failed metadata checks ──────────────────────────────────────

  it("PASS: failed with valid failureCause + publicationReasonCode", () => {
    const result = validateOutputContract(null, NULL_PROMPT, null, "failed", {
      failureCause: "synthesis_failed",
      publicationReasonCode: "SYNTHESIS_FAILURE",
    });
    expect(result.failedAssertions.filter(a => a.startsWith("A5_"))).toHaveLength(0);
  });

  it("FAIL: failed with missing failureCause → A5_FAILED_MISSING_CAUSE", () => {
    const result = validateOutputContract(null, NULL_PROMPT, null, "failed", {
      failureCause: null,
      publicationReasonCode: "SYNTHESIS_FAILURE",
    });
    expect(result.failedAssertions).toContain("A5_FAILED_MISSING_CAUSE");
  });

  it("FAIL: failed with missing publicationReasonCode → A5_FAILED_MISSING_REASON_CODE", () => {
    const result = validateOutputContract(null, NULL_PROMPT, null, "failed", {
      failureCause: "synthesis_failed",
      publicationReasonCode: null,
    });
    expect(result.failedAssertions).toContain("A5_FAILED_MISSING_REASON_CODE");
  });
});

// ─── Multi-assertion: body can fail multiple assertions simultaneously ─────

describe("Multi-assertion failures", () => {
  it("body with BLOCK_ markup AND refusal string fails both A1 and A2", () => {
    const body =
      "<!-- BLOCK_EXECUTIVE_BRIEF -->\n" +
      "I cannot answer this question without more context.\n" +
      "<!-- /BLOCK_EXECUTIVE_BRIEF -->";
    const result = validateOutputContract(body, ANSWERABLE_PROMPT, null, "advisory");
    expect(result.failedAssertions).toContain("A1_INTERNAL_MARKUP");
    expect(result.failedAssertions).toContain("A2_ANSWERABLE_PROMPT_REFUSAL");
  });

  it("empty certified body fails A4 and A5 but not A1 or A2", () => {
    // Use NULL_PROMPT so A2/A4 subject checks don't fire on empty body.
    const result = validateOutputContract("", NULL_PROMPT, null, "certified");
    expect(result.failedAssertions).toContain("A4_MINIMUM_SUBSTANCE_EMPTY");
    expect(result.failedAssertions).toContain("A5_PUBLICATION_STATE_EMPTY_BODY");
    expect(result.failedAssertions).not.toContain("A1_INTERNAL_MARKUP");
    expect(result.failedAssertions).not.toContain("A2_ANSWERABLE_PROMPT_REFUSAL");
  });

  it("withheld with withheld_unspecified AND missing causes fails both A5 sub-assertions", () => {
    const result = validateOutputContract(null, NULL_PROMPT, null, "withheld", {
      withheldCauses: null,
      publicationReasonCode: "withheld_unspecified",
    });
    expect(result.failedAssertions).toContain("A5_WITHHELD_MISSING_CAUSES");
    expect(result.failedAssertions).toContain("A5_WITHHELD_UNSPECIFIED");
  });
});

// ─── Repair function tests ─────────────────────────────────────────────────

describe("attemptOutputContractRepair", () => {
  it("A1 repair: strips BLOCK_* markers from body", () => {
    const dirty =
      "<!-- BLOCK_EXECUTIVE_BRIEF -->\n" +
      SUBSTANTIVE_CLEAN_BODY +
      "\n<!-- /BLOCK_EXECUTIVE_BRIEF -->";
    const repaired = attemptOutputContractRepair(
      dirty,
      ["A1_INTERNAL_MARKUP"],
      ANSWERABLE_PROMPT,
      null,
    );
    expect(repaired).not.toContain("BLOCK_EXECUTIVE_BRIEF");
    expect(repaired).not.toContain("<!--");
    expect(repaired).toContain("cash-flow pressure");
  });

  it("A2 repair: removes refusal text without inventing replacement prose", () => {
    const refusal =
      "This question involves considerations that cannot be fully resolved with the " +
      "available information. Please clarify.";
    const repaired = attemptOutputContractRepair(
      refusal,
      ["A2_ANSWERABLE_PROMPT_REFUSAL"],
      ANSWERABLE_PROMPT,
      null,
    );
    expect(repaired).not.toMatch(/cannot be fully resolved/i);
    expect(repaired).toBe("");
  });

  it("A3 repair: removes generic listicle items without fabricating semantic framing", () => {
    const listicle =
      "1. Clarify Your Why\n2. Break it into smaller steps\n3. Establish a Routine";
    const repaired = attemptOutputContractRepair(
      listicle,
      ["A3_PERSONAL_ADVISORY_QUALITY_FLOOR"],
      ANSWERABLE_PROMPT,
      "personal_advisory_reflection",
    );
    expect(repaired).toBe("");
    expect(repaired).not.toMatch(/fits the above framing|WHAT WOULD SHIFT THIS/i);
  });

  it("repair result for A1 passes the gate on re-check", () => {
    const dirty =
      "<!-- BLOCK_EXECUTIVE_BRIEF -->\n" +
      SUBSTANTIVE_CLEAN_BODY +
      "\n<!-- /BLOCK_EXECUTIVE_BRIEF -->";
    const repaired = attemptOutputContractRepair(
      dirty,
      ["A1_INTERNAL_MARKUP"],
      ANSWERABLE_PROMPT,
      null,
    );
    const recheck = validateOutputContract(repaired, ANSWERABLE_PROMPT, null, "certified");
    expect(recheck.failedAssertions).not.toContain("A1_INTERNAL_MARKUP");
  });

  it("GATE_FAILURE_WITHHOLD_REASON is a non-empty string", () => {
    expect(typeof GATE_FAILURE_WITHHOLD_REASON).toBe("string");
    expect(GATE_FAILURE_WITHHOLD_REASON.length).toBeGreaterThan(0);
    expect(GATE_FAILURE_WITHHOLD_REASON).toBe("WITHHELD_OUTPUT_CONTRACT_GATE_FAILURE");
  });
});

// ─── Regression fixtures: P10, P11, P12, P13, P14 ─────────────────────────

describe("Regression fixtures from PRODUCT_QUALITY_EVALUATION.md §1280", () => {
  const P10_REFUSAL_BODY =
    "This question involves considerations that cannot be fully resolved with the " +
    "available information. I would need clearer information about the specific " +
    "constraints and context. Please clarify the key constraints or decision boundaries " +
    "and try again.";

  const P12_BODY =
    "The distinction between burnout and genuine need for change is the most important " +
    "diagnostic question here.\n\n" +
    "BOTTOM LINE: Start by testing whether rest and recovery alleviate your dissatisfaction. " +
    "If the desire for departure remains strong after recovery, it likely signals deeper misalignment.\n\n" +
    "If burnout → rest and observe. If the desire to leave persists after genuine recovery, " +
    "the case for departure strengthens substantially. If not → the dissatisfaction was situational.\n\n" +
    "WHEN THE ANSWER CHANGES: If recovery efforts fail entirely or if the work environment is " +
    "actively harmful, the decision to leave gains urgency.";

  const P14_LISTICLE_BODY =
    "Following through on meaningful projects requires commitment.\n\n" +
    "1. Clarify Your Why\n2. Break it into smaller steps\n3. Establish a Routine\n" +
    "4. Fight Perfectionism\n5. Stay Consistent\n6. Set SMART Goals";

  it("P10 — canned refusal on answerable prompt triggers A2", () => {
    const result = validateOutputContract(P10_REFUSAL_BODY, ANSWERABLE_PROMPT, null, "advisory");
    expect(result.failedAssertions).toContain("A2_ANSWERABLE_PROMPT_REFUSAL");
  });

  it("P12 — high-scoring burnout/misalignment body passes the gate", () => {
    const p12Prompt: PromptMeta = {
      userInput:
        "I'm considering leaving my job, but I can't tell if it's burnout or a real need for change. How do I make that decision responsibly?",
    };
    const result = validateOutputContract(P12_BODY, p12Prompt, "personal_advisory_reflection", "certified");
    expect(result.pass).toBe(true);
  });

  it("P14 — generic listicle on personal advisory route triggers A3", () => {
    const p14Prompt: PromptMeta = {
      userInput:
        "I keep starting projects and abandoning them halfway through. How do I actually follow through on something meaningful?",
    };
    const result = validateOutputContract(
      P14_LISTICLE_BODY,
      p14Prompt,
      "personal_advisory_reflection",
      "advisory",
    );
    expect(result.failedAssertions).toContain("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
  });

  it("P12/P13 — body with raw BLOCK_* markers triggers A1 (markup leak)", () => {
    const markedBody =
      "<!-- BLOCK_EXECUTIVE_BRIEF -->\nCore answer content here.\n<!-- /BLOCK_EXECUTIVE_BRIEF -->\n" +
      "<!-- BLOCK_CORE_READ -->\nSupporting detail.\n<!-- /BLOCK_CORE_READ -->\n" +
      "<!-- BLOCK_FULL_ANALYSIS -->\nFull analysis.\n<!-- /BLOCK_FULL_ANALYSIS -->";
    const result = validateOutputContract(markedBody, ANSWERABLE_PROMPT, null, "certified");
    expect(result.failedAssertions).toContain("A1_INTERNAL_MARKUP");
  });
});
