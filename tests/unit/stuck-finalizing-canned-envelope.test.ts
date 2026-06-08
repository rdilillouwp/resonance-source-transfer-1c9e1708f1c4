// Tests for Task #1882: Stuck Finalizing After CANNED_ENVELOPE_AS_ADVISORY Guard
//
// Root-cause bug chain:
//   (1) synthesizedOutput = canned "no usable answer" envelope
//   (2) resolveTerminalOutcome passed canned body to gate/classifier
//       → gate may pick canned body as non-withheld candidate
//       → classifier may route as clarification_request
//       → resolver emits advisory + canned body
//   (3) assertValidPublicationOutcome throws CANNED_ENVELOPE_AS_ADVISORY
//       AFTER finalization claim is acquired → claim held forever → session
//       permanently stuck in `finalizing`
//
// Fix 1 (root cause): resolveTerminalOutcome normalizes canned synthesizedOutput
//   to null before passing to classifier/gate/picker.
// Fix 2: persistTerminalOutcome releases the claim on throw.
// Fix 3: finalization-rescue does not emit finalization_rescue_completed on skip.
// Fix 4: watchdog retry counter + forced terminalization after max retries.

import { describe, it, expect } from "vitest";
import {
  resolveTerminalOutcome,
} from "../../server/lib/runtime/terminal-outcome/resolve-terminal-outcome";
import {
  isCannedNoUsableAnswerEnvelope,
  CANNED_NO_USABLE_ANSWER_LEAD,
} from "../../shared/source-precedence";

// ── Helpers ──────────────────────────────────────────────────────────────────

const CANNED_BODY =
  `${CANNED_NO_USABLE_ANSWER_LEAD} The run did not produce a usable answer body — ` +
  `a successful re-run, or additional context, may resolve this.`;

// A substantive body long enough to survive the gate's length floor.
const REAL_BODY =
  "The optimal market entry strategy for this business unit depends on three factors: " +
  "competitive landscape, customer acquisition cost relative to lifetime value, and " +
  "regulatory exposure in the target geography. Given the evidence available, the " +
  "recommended path is a phased expansion prioritising the lowest-regulatory market " +
  "segment first, then scaling into adjacent segments after validating unit economics. " +
  "This approach reduces irreversible commitment risk while preserving optionality.";

// An answerable prompt (passes isAnswerable — specific decision framing).
const ANSWERABLE_PROMPT =
  "Should we enter the Brazilian market now or wait six months given current FX volatility?";

// A non-answerable prompt (vague; isAnswerable returns false).
const NON_ANSWERABLE_PROMPT = "tell me something";

// ── Test 1: isCannedNoUsableAnswerEnvelope correctly identifies the sentinel ─
describe("isCannedNoUsableAnswerEnvelope detection", () => {
  it("returns true for the canonical canned envelope", () => {
    expect(isCannedNoUsableAnswerEnvelope(CANNED_BODY)).toBe(true);
  });

  it("returns true for whitespace-variant of the canned envelope", () => {
    const variant =
      `${CANNED_NO_USABLE_ANSWER_LEAD}  The run did not produce a usable answer body — ` +
      `a successful re-run, or additional context, may resolve this.`;
    expect(isCannedNoUsableAnswerEnvelope(variant)).toBe(true);
  });

  it("returns false for real substantive prose", () => {
    expect(isCannedNoUsableAnswerEnvelope(REAL_BODY)).toBe(false);
  });

  it("returns false for null", () => {
    expect(isCannedNoUsableAnswerEnvelope(null)).toBe(false);
  });

  it("returns false for empty string", () => {
    expect(isCannedNoUsableAnswerEnvelope("")).toBe(false);
  });

  it("returns false for a body that merely mentions inability without the lead sentence", () => {
    const notCanned = "I can help with this but need more context.";
    expect(isCannedNoUsableAnswerEnvelope(notCanned)).toBe(false);
  });
});

// ── Test 2: Resolver normalizes canned synthesizedOutput — never produces
//    advisory/certified with a canned body ───────────────────────────────────
describe("resolveTerminalOutcome: canned synthesizedOutput normalization (Fix 1)", () => {

  it("never emits advisory finalAnswer that is the canned envelope", () => {
    const outcome = resolveTerminalOutcome({
      sessionId: 30990,
      userInput: ANSWERABLE_PROMPT,
      synthesizedOutput: CANNED_BODY,
      standardOutput: null,
      protocolOutput: null,
    });
    expect(isCannedNoUsableAnswerEnvelope(outcome.finalAnswer)).toBe(false);
  });

  it("never emits certified finalAnswer that is the canned envelope", () => {
    const outcome = resolveTerminalOutcome({
      sessionId: 30990,
      userInput: ANSWERABLE_PROMPT,
      synthesizedOutput: CANNED_BODY,
      standardOutput: null,
      protocolOutput: null,
    });
    if (outcome.publicationState === "certified") {
      expect(isCannedNoUsableAnswerEnvelope(outcome.finalAnswer)).toBe(false);
    }
    // Either advisory or withheld is acceptable; certified + canned is not.
    expect(outcome.publicationState).not.toBe("certified");
  });

  it("routes to task-1282 template advisory (not canned) when prompt is answerable and no recovery body", () => {
    const outcome = resolveTerminalOutcome({
      sessionId: 30990,
      userInput: ANSWERABLE_PROMPT,
      synthesizedOutput: CANNED_BODY,
      standardOutput: null,
      protocolOutput: null,
    });
    // Task #1282: answerable prompt + no usable candidate → structured advisory
    expect(outcome.publicationState).toBe("advisory");
    // The advisory body must be the template (not the canned envelope)
    expect(isCannedNoUsableAnswerEnvelope(outcome.finalAnswer)).toBe(false);
    expect(outcome.finalAnswer.length).toBeGreaterThan(100);
  });

  it("routes to withheld when prompt is non-answerable and no recovery body", () => {
    const outcome = resolveTerminalOutcome({
      sessionId: 30990,
      userInput: NON_ANSWERABLE_PROMPT,
      synthesizedOutput: CANNED_BODY,
      standardOutput: null,
      protocolOutput: null,
    });
    expect(outcome.publicationState).toBe("withheld");
    // For withheld outcomes the canonical envelope body is expected and allowed —
    // assertValidPublicationOutcome only forbids advisory/certified with a canned body.
    // We only need to verify the state is withheld, not that the body is non-canned.
  });

  it("uses protocolOutput as recovery body when synthesizedOutput is canned and protocolOutput is real", () => {
    const outcome = resolveTerminalOutcome({
      sessionId: 30990,
      userInput: ANSWERABLE_PROMPT,
      synthesizedOutput: CANNED_BODY,
      standardOutput: null,
      protocolOutput: REAL_BODY,
    });
    // With a real protocolOutput, the resolver should produce a non-withheld outcome.
    expect(["advisory", "certified"]).toContain(outcome.publicationState);
    expect(isCannedNoUsableAnswerEnvelope(outcome.finalAnswer)).toBe(false);
  });

  it("produces identical outcome whether synthesizedOutput is null or the canned sentinel", () => {
    const withCanned = resolveTerminalOutcome({
      sessionId: 1,
      userInput: ANSWERABLE_PROMPT,
      synthesizedOutput: CANNED_BODY,
      standardOutput: null,
      protocolOutput: null,
    });
    const withNull = resolveTerminalOutcome({
      sessionId: 1,
      userInput: ANSWERABLE_PROMPT,
      synthesizedOutput: null,
      standardOutput: null,
      protocolOutput: null,
    });
    // Both paths should produce the same publicationState (canned ≡ null).
    expect(withCanned.publicationState).toBe(withNull.publicationState);
    // Neither should produce the canned envelope as the final answer.
    expect(isCannedNoUsableAnswerEnvelope(withCanned.finalAnswer)).toBe(false);
    expect(isCannedNoUsableAnswerEnvelope(withNull.finalAnswer)).toBe(false);
  });
});

// ── Test 3: Regression — legitimate advisory bodies are not blocked ───────
describe("resolveTerminalOutcome: legitimate advisory bodies still work (regression)", () => {

  it("publishes real advisory body when synthesizedOutput is genuine prose", () => {
    const outcome = resolveTerminalOutcome({
      sessionId: 999,
      userInput: ANSWERABLE_PROMPT,
      synthesizedOutput: REAL_BODY,
      standardOutput: null,
      protocolOutput: null,
    });
    // Real body should produce a non-withheld outcome.
    expect(["advisory", "certified"]).toContain(outcome.publicationState);
    expect(isCannedNoUsableAnswerEnvelope(outcome.finalAnswer)).toBe(false);
    expect(outcome.finalAnswer.length).toBeGreaterThan(50);
  });

  it("certified outcome uses real synthesizedOutput body (not suppressed by normalization)", () => {
    // Normalization must not affect non-canned synth bodies.
    const outcome = resolveTerminalOutcome({
      sessionId: 999,
      userInput: ANSWERABLE_PROMPT,
      synthesizedOutput: REAL_BODY,
      standardOutput: null,
      protocolOutput: null,
    });
    expect(isCannedNoUsableAnswerEnvelope(outcome.finalAnswer)).toBe(false);
  });
});

// ── Test 4: Canonical tuple validity — no invalid state/source pairings ────
describe("resolveTerminalOutcome: outcome tuples are always valid", () => {
  const VALID_TUPLES: Record<string, string[]> = {
    certified:    ["substantive_answer"],
    advisory:     ["substantive_answer", "clarification_request"],
    withheld:     ["substantive_answer", "clarification_request", "empty_or_invalid", "safety_refusal", "runtime_error"],
    failed:       ["runtime_error"],
  };

  function assertValidTuple(sessionId: number, synth: string | null, proto: string | null, userInput: string) {
    const outcome = resolveTerminalOutcome({
      sessionId,
      userInput,
      synthesizedOutput: synth,
      standardOutput: null,
      protocolOutput: proto,
    });
    const allowed = VALID_TUPLES[outcome.publicationState];
    expect(allowed).toBeDefined();
    expect(allowed).toContain(outcome.sourceAnswerType);
    return outcome;
  }

  it("canned synth + answerable → valid tuple", () => {
    assertValidTuple(1, CANNED_BODY, null, ANSWERABLE_PROMPT);
  });

  it("canned synth + non-answerable → valid tuple", () => {
    assertValidTuple(2, CANNED_BODY, null, NON_ANSWERABLE_PROMPT);
  });

  it("null synth + answerable → valid tuple", () => {
    assertValidTuple(3, null, null, ANSWERABLE_PROMPT);
  });

  it("real synth → valid tuple", () => {
    assertValidTuple(4, REAL_BODY, null, ANSWERABLE_PROMPT);
  });

  it("canned synth + real protocol → valid tuple", () => {
    assertValidTuple(5, CANNED_BODY, REAL_BODY, ANSWERABLE_PROMPT);
  });
});
