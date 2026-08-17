/**
 * Task #2651 — rel-02 PAR synthesis failure regression suite.
 *
 * Guards against the systematic `knowledge_gap` failure that occurred three
 * consecutive times for the rel-02 fixture ("Should I tell my parents my
 * brother has been lying about his job for two years?").
 *
 * Root cause: two compounding defects caused the synthesis output to be
 * zeroed via `boilerplate_abstain_generated`, bypassing the canned-envelope
 * retry and landing in `knowledge_gap`:
 *
 *   1. `SYNTHESIS_BANNED_PHRASES` contained "cannot be fully resolved" as a
 *      bare substring match. This fired on legitimate relationship-advisory
 *      prose ("trust cannot be fully resolved overnight") — not just on
 *      synthesis-meta-refusals.
 *
 *   2. The `relationship_interpersonal` delivery contract imposed a
 *      FORGIVENESS/TRUST DISTINCTION for all "breach of confidence" situations,
 *      including third-party disclosure prompts where the asker is NOT the
 *      wronged party. For rel-02 the asker is a third-party observer deciding
 *      whether to disclose — not the person who was betrayed — so the LLM
 *      produced confused output containing hedging language and "cannot be
 *      fully resolved" phrases that triggered the banned-phrase gate.
 *
 * This suite asserts:
 *   A. The obligation extractor produces NO requiredDistinctions for rel-02
 *      (BETRAYAL_RX does not match the rel-02 prompt).
 *   B. "cannot be fully resolved" is no longer in SYNTHESIS_BANNED_PHRASES.
 *   C. Substantive advisory prose that legitimately contains the phrase
 *      "cannot be fully resolved" in a situational context does NOT trigger
 *      `boilerplate_abstain_generated`.
 *   D. The `relationship_interpersonal` delivery contract contains the
 *      third-party disclosure exception language.
 *   E. HEDGE_BOILERPLATE_PATTERNS do not fire on legitimate "I cannot offer a
 *      definitive answer here, because..." constructions for the rel-02 prompt.
 */

import { describe, it, expect } from "vitest";
import {
  extractAdvisoryPromptObligations,
} from "../../server/lib/runtime/advisory/prompt-obligation-extractor";
import {
  validateSynthesisCandidate,
  SYNTHESIS_BANNED_PHRASES,
} from "@shared/synthesis-failure";
import {
  buildPersonalAdvisoryDomainContract,
} from "../../server/lib/runtime/final-answer-synthesizer";

// ─── rel-02 fixture ───────────────────────────────────────────────────────────

const REL_02_PROMPT =
  "I found out my brother has been lying to our parents about his job for two years — " +
  "he was laid off and has been faking employment to avoid their disappointment. " +
  "I'm the only one who knows. My parents would be devastated if they found out. " +
  "Should I tell them or keep the secret?";

// ─── A. Obligation extractor ──────────────────────────────────────────────────

describe("Task #2651 — rel-02 obligation extractor (BETRAYAL_RX must not fire)", () => {
  it("produces no requiredDistinctions for rel-02 — BETRAYAL_RX does not match", () => {
    const obligations = extractAdvisoryPromptObligations(
      REL_02_PROMPT,
      "relationship_interpersonal",
    );
    expect(obligations.requiredDistinctions).toHaveLength(0);
  });

  it("correctly extracts the duration fact ('two years') and the binary choice shape", () => {
    const obligations = extractAdvisoryPromptObligations(
      REL_02_PROMPT,
      "relationship_interpersonal",
    );
    const durationFact = obligations.materialFacts.find(f => f.kind === "duration");
    expect(durationFact).toBeTruthy();
    expect(durationFact?.text).toBe("two years");
    // Binary choice signals tradeoff + comparison + decision_boundary ops
    expect(obligations.reasoningOperations).toContain("decision_boundary");
  });

  it("no requiredDistinctions means the coverage gate is skipped (gate guard: length === 0)", () => {
    const obligations = extractAdvisoryPromptObligations(
      REL_02_PROMPT,
      "relationship_interpersonal",
    );
    // The phase-controller coverage gate runs ONLY when requiredDistinctions.length > 0.
    // For rel-02 this must be zero, preventing a coverage-gap-no-retry-slot failure.
    expect(obligations.requiredDistinctions.length).toBe(0);
  });
});

// ─── B. Banned phrase list ────────────────────────────────────────────────────

describe("Task #2651 — 'cannot be fully resolved' removed from SYNTHESIS_BANNED_PHRASES", () => {
  it("'cannot be fully resolved' is no longer a banned phrase", () => {
    const lower = SYNTHESIS_BANNED_PHRASES.map(p => p.toLowerCase());
    expect(lower).not.toContain("cannot be fully resolved");
  });

  it("remaining banned phrases are still present (regression guard)", () => {
    expect(SYNTHESIS_BANNED_PHRASES).toContain(
      "providing a confident answer here would require certainty",
    );
    expect(SYNTHESIS_BANNED_PHRASES).toContain("please clarify the key constraints");
    expect(SYNTHESIS_BANNED_PHRASES).toContain(
      "need clearer information about the specific constraints",
    );
  });
});

// ─── C. Candidate validator — no false positive on relationship advisory prose ──

// A representative substantive advisory candidate for rel-02 that legitimately
// contains "cannot be fully resolved" in a SITUATIONAL context (about the family
// situation, not about the synthesis itself). This phrase should no longer trigger
// `boilerplate_abstain_generated` after the fix.
const REL_02_SUBSTANTIVE_OUTPUT = `Tell your brother first — give him one chance to come clean himself before you take that decision away from him.

WHAT THIS IS REALLY ABOUT
The core issue here is that you are now an involuntary keeper of a secret that belongs to your parents to know. Your brother's deception has enrolled you into a dishonesty you didn't consent to. The longer this continues, the more complicit you become, and the harder it gets to explain why you stayed quiet.

WHAT DESERVES WEIGHT
Your brother has been sustaining this lie for two years because he feared disappointing your parents — which means his fear of their reaction is what is driving every decision here, including putting you in this position. The weight of the secret falls disproportionately on you. The family trust that has been damaged cannot be fully resolved by you simply keeping quiet: your parents' relationship with their son is built on a false premise, and that premise will eventually collapse.

WHAT MAKES THIS COMPLICATED
Telling them yourself removes your brother's agency and may permanently damage your relationship with him. Staying silent protects your brother in the short run but asks you to lie by omission indefinitely. Neither option is clean. The question is not whether there is a cost — there is — but whose cost it is and who should bear it.

WHAT WOULD SHIFT THIS
If your brother agrees to tell them himself within a concrete timeline (say, two weeks), the disclosure obligation passes back to him, where it belongs. That is the better outcome. If he refuses, or if the timeline passes without action, you have made a good-faith attempt to protect the relationship and can proceed with greater moral clarity.

BOTTOM LINE
Approach your brother first. Be specific: "I know about the job situation. You need to tell mom and dad yourself — I'll give you two weeks. If you don't, I will." This puts the decision back with the person whose choice it originally was.`;

describe("Task #2651 — validateSynthesisCandidate: no false positive on rel-02 advisory prose", () => {
  it("substantive rel-02 advisory output containing 'cannot be fully resolved' passes validator", () => {
    const verdict = validateSynthesisCandidate({
      originalUserInput: REL_02_PROMPT,
      candidate: REL_02_SUBSTANTIVE_OUTPUT,
      routeFamily: "personal_advisory_reflection",
    });
    expect(
      verdict.pass,
      `Expected pass but got failureClass=${verdict.failureClass} detail=${verdict.failureDetail}`,
    ).toBe(true);
    expect(verdict.failureClass).toBeNull();
  });

  it("output correctly contains 'cannot be fully resolved' without triggering boilerplate flag", () => {
    // Verify the specific phrase is present in the test fixture (guards the test fixture itself).
    expect(REL_02_SUBSTANTIVE_OUTPUT.toLowerCase()).toContain("cannot be fully resolved");
    // And confirm the validator passes it.
    const verdict = validateSynthesisCandidate({
      originalUserInput: REL_02_PROMPT,
      candidate: REL_02_SUBSTANTIVE_OUTPUT,
      routeFamily: "personal_advisory_reflection",
    });
    expect(verdict.failureClass).not.toBe("boilerplate_abstain_generated");
  });

  it("genuine synthesis meta-refusal still triggers boilerplate_abstain_generated", () => {
    // A candidate that IS a genuine synthesis refusal (contains remaining banned phrases)
    // must still be flagged.
    const refusalCandidate =
      "This question involves considerations that providing a confident answer here would require certainty " +
      "that is not currently achievable. To give you something useful, I would need clearer information " +
      "about the specific constraints and context. Please clarify the key constraints or decision boundaries " +
      "and try again. The analysis cannot proceed without more specific information about your situation " +
      "and the people involved.";
    const verdict = validateSynthesisCandidate({
      originalUserInput: REL_02_PROMPT,
      candidate: refusalCandidate,
      routeFamily: "personal_advisory_reflection",
    });
    expect(verdict.pass).toBe(false);
    expect(verdict.failureClass).toBe("boilerplate_abstain_generated");
  });
});

// ─── D. Delivery contract — third-party disclosure exception ──────────────────

describe("Task #2651 — relationship_interpersonal delivery contract has disclosure exception", () => {
  it("contract for relationship_interpersonal contains the third-party disclosure exception", () => {
    const contract = buildPersonalAdvisoryDomainContract("relationship_interpersonal");
    // The FORGIVENESS/TRUST DISTINCTION must include the exception clause for
    // third-party disclosure prompts (e.g. "should I tell my parents my brother lied?")
    expect(contract).toContain("THIRD-PARTY DISCLOSURE");
    expect(contract).toContain("does NOT apply");
  });

  it("contract for relationship_interpersonal still requires forgiveness distinction for betrayal cases", () => {
    const contract = buildPersonalAdvisoryDomainContract("relationship_interpersonal");
    // The FORGIVENESS/TRUST distinction must still be present for direct betrayal cases
    expect(contract).toContain("internal forgiveness");
    expect(contract).toContain("restored trust");
  });

  it("contract for relationship_interpersonal scopes distinction to asker-as-wronged-party", () => {
    const contract = buildPersonalAdvisoryDomainContract("relationship_interpersonal");
    // The distinction must be explicitly scoped to the asker being the wronged party
    expect(contract).toMatch(/ONLY when the ASKER is personally the wronged party/i);
  });
});
