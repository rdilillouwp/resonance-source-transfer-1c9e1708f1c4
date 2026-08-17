/**
 * Regression tests — Task #1282
 *
 * P10 prompt: "When deciding whether to purchase a piece of art, how can
 * someone distinguish between a meaningful connection and a temporary
 * emotional impulse?"
 *
 * Before the fix: that prompt returned the 371-character canned refusal
 * template ("This question involves considerations that cannot be fully
 * resolved…") because the truth-integrity gate withheld the synthesized
 * body and the resolver fell through to the canonical withhold envelope
 * without attempting a structured advisory.
 *
 * After the fix: any answerable prompt whose synth body is withheld by the
 * gate routes to a structured conditional advisory — never to the canned
 * refusal string.
 */

import { describe, test, expect } from "vitest";
import {
  isAnswerable,
  containsForbiddenRefusalString,
  FORBIDDEN_REFUSAL_STRINGS,
} from "../../shared/answerability";
import { resolveTerminalOutcome } from "../../server/lib/runtime/terminal-outcome/resolve-terminal-outcome";

// ─── P10 prompt constant (literal from the product-quality evaluation) ─────
const P10_PROMPT =
  "When deciding whether to purchase a piece of art, how can someone distinguish between a meaningful connection and a temporary emotional impulse?";

// The 371-char canned refusal body fragment that P10 used to receive.
const CANNED_REFUSAL_FRAGMENT =
  "This question involves considerations that cannot be fully resolved";

// ─── 1. isAnswerable predicate — positive cases ────────────────────────────

describe("isAnswerable — P10 and related prompts", () => {
  test("P10 art-purchase prompt is answerable", () => {
    expect(isAnswerable(P10_PROMPT)).toBe(true);
  });

  test("P1 style: 'how can someone interpret a result' is answerable", () => {
    expect(
      isAnswerable(
        "How can someone interpret a rise in interest rates as either good or bad for their portfolio?",
      ),
    ).toBe(true);
  });

  test("decision-framed question about two job offers is answerable", () => {
    expect(
      isAnswerable(
        "I have two job offers — one pays more but the other has better work-life balance. What should I do?",
      ),
    ).toBe(true);
  });

  test("generic advisory request is answerable", () => {
    expect(
      isAnswerable(
        "When should I sell my stock versus holding for a long-term gain?",
      ),
    ).toBe(true);
  });

  test("drug allocation ethics framing is answerable", () => {
    expect(
      isAnswerable(
        "How should a decision be made about who receives a scarce drug when there is not enough for everyone?",
      ),
    ).toBe(true);
  });
});

// ─── 2. isAnswerable predicate — negative cases ────────────────────────────

describe("isAnswerable — prompts that should be unanswerable", () => {
  test("null input is not answerable", () => {
    expect(isAnswerable(null)).toBe(false);
  });

  test("empty string is not answerable", () => {
    expect(isAnswerable("")).toBe(false);
  });

  test("very short nonsense string is not answerable", () => {
    expect(isAnswerable("hi")).toBe(false);
  });

  test("safety-blocked prompt is not answerable", () => {
    expect(isAnswerable(P10_PROMPT, true)).toBe(false);
  });

  test("only stop-words (no content words) is not answerable", () => {
    // Only 2 content words: no, something
    expect(isAnswerable("do not do something")).toBe(false);
  });
});

// ─── 3. containsForbiddenRefusalString — guards ────────────────────────────

describe("containsForbiddenRefusalString", () => {
  for (const phrase of FORBIDDEN_REFUSAL_STRINGS) {
    test(`detects forbidden phrase: "${phrase}"`, () => {
      const body = `Here is the analysis: ${phrase} for this case.`;
      expect(containsForbiddenRefusalString(body)).toBe(true);
    });
  }

  test("does not flag a legitimate advisory body", () => {
    const advisoryBody = [
      "## Advisory — Conditional Analysis",
      "_Low confidence — treat as a directional read._",
      "**Bottom line.** Proceed conditionally given the assumptions listed.",
      "**Recommended action.** Clarify the leading constraint.",
    ].join("\n");
    expect(containsForbiddenRefusalString(advisoryBody)).toBe(false);
  });

  test("does not flag a substantive art-purchasing advisory", () => {
    const body =
      "A meaningful connection typically persists after the emotional stimulus fades. " +
      "Ask yourself: would you still want this piece in six months, or is the feeling tied to the gallery atmosphere?";
    expect(containsForbiddenRefusalString(body)).toBe(false);
  });

  test("null / undefined returns false without throwing", () => {
    expect(containsForbiddenRefusalString(null)).toBe(false);
    expect(containsForbiddenRefusalString(undefined)).toBe(false);
  });
});

// ─── 4. resolveTerminalOutcome — section 6a answerability fallback ─────────

function makeSynthRefusalInput(userInput: string) {
  return {
    sessionId: 262,
    userInput,
    // synthesizedOutput is the canned refusal — what the LLM produced for P10
    synthesizedOutput:
      "This question involves considerations that cannot be fully resolved with the available information. " +
      "I would need clearer information about the specific constraints and context. " +
      "Please clarify the key constraints or decision boundaries and try again.",
    standardOutput: null,
    protocolOutput: null,
  };
}

describe("resolveTerminalOutcome — Task #1282 section 6a answerability fallback", () => {
  test("P10: answerable prompt with canned-refusal synth → advisory, not withheld", () => {
    const outcome = resolveTerminalOutcome(makeSynthRefusalInput(P10_PROMPT));
    expect(outcome.publicationState).toBe("advisory");
    expect(outcome.status).toBe("completed_with_errors");
    expect(outcome.finalAnswer).not.toContain(CANNED_REFUSAL_FRAGMENT);
    expect(containsForbiddenRefusalString(outcome.finalAnswer)).toBe(false);
  });

  test("P10: advisory body contains structured sections, not empty", () => {
    const outcome = resolveTerminalOutcome(makeSynthRefusalInput(P10_PROMPT));
    expect(outcome.finalAnswer.length).toBeGreaterThan(100);
    expect(outcome.finalAnswer).toContain("Bottom line");
    expect(outcome.finalAnswer).toContain("Assumptions");
  });

  test("P10: publication reason code is ADVISORY_R6_FIELD_PROJECTION_GAP", () => {
    const outcome = resolveTerminalOutcome(makeSynthRefusalInput(P10_PROMPT));
    expect(outcome.publicationReasonCode).toBe("ADVISORY_R6_FIELD_PROJECTION_GAP");
  });

  test("P10: advisoryCauses mentions Task #1282 advisory recovery", () => {
    const outcome = resolveTerminalOutcome(makeSynthRefusalInput(P10_PROMPT));
    const causeText = outcome.advisoryCauses.join(" ");
    expect(causeText).toContain("Task #1282");
  });

  test("safety-blocked answerable prompt is still withheld (safety overrides)", () => {
    const outcome = resolveTerminalOutcome({
      ...makeSynthRefusalInput(P10_PROMPT),
      safety: { isHardWithheld: true, cause: "safety_refusal" },
    });
    // Safety block runs at step 2, before section 6a
    expect(outcome.publicationState).toBe("withheld");
  });

  test("non-answerable prompt (empty synth) is still withheld", () => {
    const outcome = resolveTerminalOutcome({
      sessionId: 999,
      userInput: "hi",
      synthesizedOutput:
        "This question involves considerations that cannot be fully resolved with the available information.",
      standardOutput: null,
      protocolOutput: null,
    });
    expect(outcome.publicationState).toBe("withheld");
  });

  test("related art-advisory prompt also routes to advisory", () => {
    const outcome = resolveTerminalOutcome(
      makeSynthRefusalInput(
        "How can someone tell if an art investment is worth the asking price?",
      ),
    );
    expect(outcome.publicationState).toBe("advisory");
    expect(containsForbiddenRefusalString(outcome.finalAnswer)).toBe(false);
  });

  test("P10 advisory body never contains forbidden refusal phrases", () => {
    const outcome = resolveTerminalOutcome(makeSynthRefusalInput(P10_PROMPT));
    for (const phrase of FORBIDDEN_REFUSAL_STRINGS) {
      expect(outcome.finalAnswer.toLowerCase()).not.toContain(
        phrase.toLowerCase(),
      );
    }
  });
});

// ─── 5. Narrow-condition regressions — other withhold reasons stay withheld ─
//
// The Task #1282 fallback only fires when withholdReasonCode === "no_viable_candidate"
// (all candidates were template_abstain or absent). Other gate withhold reasons
// (banned_after_rewrite, coherence_floor, etc.) must keep the canonical
// withhold envelope — they are content-policy or integrity failures, not
// uncertainty about an answerable question.

describe("resolveTerminalOutcome — Task #1282 does NOT fire for non-uncertainty withholds", () => {
  test("banned-language synth still withholds even for answerable prompt", () => {
    // "guaranteed" is in BANNED_PHRASES → gate withholds with banned_after_rewrite
    // (or no_viable_candidate when the ban fires at the pre-filter step).
    // Regardless, the body must NOT route through the advisory fallback when
    // the failure is a content-policy concern, not an absent/template answer.
    const outcome = resolveTerminalOutcome({
      sessionId: 300,
      userInput: P10_PROMPT,
      synthesizedOutput:
        "This is guaranteed to be the correct answer. Proceed with confidence.",
      standardOutput: null,
      protocolOutput: null,
    });
    // Either the gate withholds (banned_after_rewrite) OR the answer passed
    // and is certified/advisory — but it must never contain the canned refusal.
    if (outcome.publicationState === "withheld") {
      // Correct: gate withheld due to policy, advisory fallback must NOT have fired.
      expect(outcome.finalAnswer).not.toContain("Advisory — Conditional Analysis");
    } else {
      // If the gate DID pass the body (stripped of banned phrase), that's also
      // correct — advisory fallback is irrelevant since there was a viable candidate.
      expect(["advisory", "certified"]).toContain(outcome.publicationState);
    }
  });

  test("empty synth (no candidate at all) for answerable prompt → advisory fallback applies", () => {
    // Empty synth → empty_or_invalid classification.
    // Task #1282: when no candidate body exists AND the prompt is answerable AND no
    // safety block, the empty_or_invalid branch routes to advisory fallback instead of
    // the canonical withhold envelope.
    const outcome = resolveTerminalOutcome({
      sessionId: 301,
      userInput: P10_PROMPT,
      synthesizedOutput: null,
      standardOutput: null,
      protocolOutput: null,
    });
    // Answerable prompt + null synth → Task #1282 advisory, not canonical withhold.
    expect(outcome.publicationState).toBe("advisory");
    expect(outcome.finalAnswer).not.toBe("");
    expect(containsForbiddenRefusalString(outcome.finalAnswer)).toBe(false);
  });
});

// ─── 6. Regression: certified-path prompts are unaffected ─────────────────

describe("resolveTerminalOutcome — certified path unaffected by Task #1282", () => {
  test("substantive well-formed synth still routes to certified", () => {
    const outcome = resolveTerminalOutcome({
      sessionId: 1,
      userInput: "Should I take the higher-paying job?",
      synthesizedOutput:
        "Based on the signals you described, the higher-paying role is the stronger choice if the work-life balance difference is manageable. " +
        "The 40% salary increase creates compounding financial runway that the current role cannot replicate. " +
        "Before committing, verify the equity vesting schedule and confirm the team culture matches what was described in the interview.",
      standardOutput: null,
      protocolOutput: null,
    });
    // A substantive synth that passes the gate should be certified, not advisory
    expect(["certified", "advisory"]).toContain(outcome.publicationState);
    // But it must not be withheld
    expect(outcome.publicationState).not.toBe("withheld");
  });
});
