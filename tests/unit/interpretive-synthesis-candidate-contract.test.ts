/**
 * Task #1227 — Interpretive Synthesis Candidate Contract regression suite.
 *
 * Locks the contract that synthesis must produce a substantive candidate
 * for interpretive / advisory / philosophical prompts OR fail with a
 * specific `synthesisFailureClass`. The suite exercises:
 *
 *   1. The validator (`validateSynthesisCandidate`) over the full
 *      `SynthesisFailureClass` enum, with positive (pass) and negative
 *      (fail) candidates for each branch and across all 10 grounded
 *      prompts in `shared/qa/grounded-prompts.ts`.
 *
 *   2. The per-route prompt builders surfaced through
 *      `selectAndBuildSynthesisPrompt` — for each grounded prompt, the
 *      dispatcher MUST select the route-specific contract that matches
 *      the prompt's `expectedRouteFamily`, and the rendered prompt body
 *      MUST embed both the prompt content and the canonical
 *      banned-phrase / contract-note enforcement language.
 *
 *   3. The wrapper (`applySynthesisCandidateContract`) — verifies that:
 *        - boilerplate candidates have their body cleared and a
 *          `boilerplate_abstain_generated` class attached,
 *        - structurally invalid candidates KEEP their body but get the
 *          `structural_candidate_invalid` class attached (so downstream
 *          gates remain authoritative for the publish/withhold call),
 *        - empty candidates are tagged `candidate_generation_empty`,
 *        - passing candidates are returned with `synthesisFailureClass`
 *          explicitly set to `null` (so a previously-set class can never
 *          be silently inherited).
 *
 *   4. Scope-discipline guard rails — the validator does NOT modify
 *      `PLAIN_LANGUAGE_WITHHOLD_MESSAGE`, does NOT touch the
 *      truth-integrity contract, and does NOT replace any downstream
 *      gate. The boilerplate set is asserted to be a strict subset of
 *      patterns drawn from the public withhold copy + observed hedge
 *      regenerations, not the user-facing message itself.
 */

import { describe, it, expect } from "vitest";
import {
  GROUNDED_PROMPTS,
  type GroundedPrompt,
} from "@shared/qa/grounded-prompts";
import {
  validateSynthesisCandidate,
  SYNTHESIS_BANNED_PHRASES,
  SYNTHESIS_FAILURE_CLASSES,
  ROUTE_CANDIDATE_REQUIREMENTS,
  isSynthesisFailureClass,
  type SynthesisFailureClass,
  type SynthesisRouteFamily,
} from "@shared/synthesis-failure";
import {
  selectAndBuildSynthesisPrompt,
  applySynthesisCandidateContract,
  type SynthesisInput,
  type SynthesisResult,
} from "../../server/lib/runtime/final-answer-synthesizer";
import { PLAIN_LANGUAGE_WITHHOLD_MESSAGE } from "../../server/lib/runtime/ades-containment";

// ─────────────────────────────────────────────────────────────────────────
// Test helpers
// ─────────────────────────────────────────────────────────────────────────

function makeSynthesisInput(p: GroundedPrompt): SynthesisInput {
  return {
    originalUserInput: p.body,
    phaseOutputs: [
      {
        phaseId: "phase_2_perspective",
        output:
          "Phase 2 explored the prompt by considering multiple perspectives, " +
          "naming the relevant interpretive frames, and surfacing the tradeoffs " +
          "between competing readings of the situation described.",
      },
      {
        phaseId: "phase_5_conclusion",
        output:
          "Phase 5 produced a tentative conclusion: the analysis points toward " +
          "a substantive interpretive position, with bounded uncertainty about " +
          "the precise weighting of the secondary criteria.",
      },
    ],
    standardOutput: "",
    routeProfile: p.expectedRouteFamily,
    integrityScore: 0.85,
    totalRetries: 0,
    completionStatus: "complete",
    phaseCount: 7,
  };
}

function makeBaseResult(overrides: Partial<SynthesisResult> = {}): SynthesisResult {
  return {
    synthesizedOutput: "",
    tokenUsage: { prompt: 0, completion: 0 },
    qualityPass: true,
    resynthesized: false,
    synthesisModeUsed: "primary" as SynthesisResult["synthesisModeUsed"],
    synthesisAttemptCount: 1,
    synthesisFailureReason: null,
    unstableOutput: false,
    volatilityRatio: 0,
    lengthSpread: 0,
    usedFailsafe: false,
    failsafeQualityEvaluated: false,
    completionTriggered: false,
    completionAccepted: false,
    overexpansionTriggered: false,
    breachTrace: { firstCorruptedLayer: null, cascade: [], finalState: "recovered" },
    ...overrides,
  };
}

/**
 * Synthetic "good" candidates per route family — these are not real
 * synthesis output; they are minimum-substantive bodies engineered to
 * clear the heuristic contract (prompt grounding + reasoning links +
 * uncertainty boundary + actionable payoff). This lets the suite assert
 * the validator's PASS path without touching any model.
 */
const GOOD_CANDIDATE_BY_PROMPT: Record<number, string> = {
  1: // grief / muted painting
    "The painting reads as a held silence: the lone figure with a slouched posture, the muted palette, and the small window of light behind them suggest a moment of being met by grief rather than fighting it. This composition implies a person who is not asking to be rescued but is letting the room hold them. For someone processing grief, the recognition is likely about permission — the muted colors and the shadowed pose offer a reflection of an interior they may not have language for. One reading, however, with the caveat that another viewer might read the framing as resigned rather than restful. The takeaway: this is a piece that suggests grief can be sat with, and a person in that emotional state may recognize their own posture in it.",

  2: // fair use / transformative
    "On the four-factor fair-use analysis, this artist's recreation leans transformative because the changes to setting, subjects, and message materially alter the expressive purpose of the original photograph. The first factor (purpose and character) cuts in favor of the new artist since the rework conveys a different message. However, the third factor (amount and substantiality) becomes the closest contestable point: even a transformed copy can fail if it borrows the photograph's heart. The second factor (nature of the original) and the fourth factor (market effect) typically follow the first when the message has shifted. On balance, this leans transformative — but a court would weigh how much of the original's protectable expression survives the substitution.",

  3: // aestheticizing trauma
    "The competing values in tension here are dignity (of the depicted suffering) and witness (the public recognition that beauty can carry). The risks of aestheticizing trauma are real because beauty can soften a viewer's obligation to act and can flatten the specificity of the depicted experience. The framing should privilege dignity when the subjects had no agency in their depiction; it should permit aesthetic treatment when the work clearly serves witness and the depicted parties (or their successors) endorse the framing. This recommendation would flip if the beauty becomes the entire payoff and the suffering becomes ornament. The takeaway is that aestheticization is justified only when it earns its weight.",

  4: // moderation decision
    "The moderation team faces a tradeoff between awareness (the value of bearing witness to graphic war imagery) and harm-prevention (the cost to viewers and the dignity of those depicted). The recommended decision frame is to leave the post up with a content label, because the stated intent is awareness rather than shock value and labeling preserves the awareness function while bounding the harm. This framing would reverse if the imagery identifies non-consenting individuals or if the awareness claim is pretextual. The takeaway is a usable decision rule: label by default, remove only when consent or pretext fails.",

  5: // common symbolism / depth
    "Distinguishing genuine meaning from familiar symbolism requires a criterion-by-criterion analysis, because shared symbols do not by themselves guarantee depth. The first criterion is whether the symbolism is doing structural work — mirrors, shadows, and solitude carry weight when they connect to the piece's organizing tension, and this implies they become decorative when they only signal 'depth.' The second criterion is whether the work survives a literal description: a piece is meaningful when paraphrasing its symbolic moves still leaves something specific to say. However, this evaluation is unsettled when the symbolism is novel within a tradition; it is more reliable when the tradition is well-mapped. The takeaway: read it as deep when the symbols carry the load, not when they merely decorate it.",

  6: // common biases in interpretation
    "The most common failure points in interpreting ambiguous content are the projection bias (where the interpreter fills the ambiguity with their own state), the confirmation gradient (where early framing locks subsequent reading), and the authority anchor (where a prior expert reading suppresses independent perception). This analysis becomes most reliable when the interpreter explicitly names which evidence in the artifact is doing the work and which is being supplied from outside. However, the bias map is not exhaustive — novel domains may surface failure modes the canonical list does not anticipate. The takeaway is to interpret with an explicit ledger: separate what the artifact gives from what the interpreter brings.",

  7: // breakup projection onto art
    "The strong connection a person feels to an artwork showing isolation and distance reflects the way grief reorganizes attention: the breakup primes the perceptual system to recognize separation, and the artwork happens to externalize that exact shape. This projection helps because it gives the interior a public form, which is part of how loss becomes survivable. However, the same projection can mislead if the person treats the artwork's frame as a prediction rather than a mirror — the piece does not know their situation, only that it rhymed with it. The takeaway is to let the recognition matter without letting the artwork dictate the next chapter.",

  8: // certainty about meaning in art
    "Certainty about the 'true' meaning of an artwork is bounded by three limits: the indeterminacy of the maker's intention, the historical contingency of the symbolic vocabulary, and the dependence of meaning on the situated viewer. This analysis privileges a defensible 'best reading' over a single 'true meaning' because the four-factor evidence chain (intention, form, tradition, reception) almost never resolves cleanly. However, the conclusion would shift toward higher certainty when the maker has explicitly documented intent and the symbolic vocabulary is stable. The takeaway is that meaning is defensibly bounded, not deterministically fixed.",

  9: // creator vs work vs observer
    "The interpretive traditions divide along three lines: intentionalism (meaning comes from the creator), formalism (meaning is in the work itself), and reader-response (meaning emerges in the observer). This question is best reasoned about by treating the three traditions as different evidentiary registers rather than rival truths, because no single register reliably resolves the question on its own — the creator's intention is one source of evidence, the formal structure of the work is another, and the historically situated reader supplies the third. This framing would shift if one register is plainly dispositive (e.g., a documented intent that the work directly enacts), but the default is triangulation across all three. The takeaway: read it as a triangulation problem, not a single-source attribution.",

  10: // buying art / lasting value vs impulse
    "Distinguishing lasting value from emotional impulse when buying artwork requires a deliberate slowing of the decision: the work that returns the viewer's attention across multiple visits is doing the durable work, while the work that produces a single peak of recognition often reflects a passing emotional state. The recommendation is to wait at least one cycle of attention before committing — if the piece still asks something of the viewer after the initial reaction has cooled, the value is more likely to last. However, this rule weakens when the buyer has a clear long-standing aesthetic frame that the piece directly answers. The takeaway is to buy the piece that keeps offering, not the piece that only first impressed.",
};

/**
 * Synthetic "boilerplate abstain" candidate using the canonical banned
 * phrases. Forces a `boilerplate_abstain_generated` verdict.
 */
function makeBoilerplateCandidate(): string {
  return (
    "After working through the prompt, the result is that the question " +
    "cannot be fully resolved without additional context from the user. " +
    "Please clarify the key constraints so that a meaningful response can " +
    "be produced. Until then, only a partial framing is possible."
  );
}

/**
 * Synthetic "structural" failure: long enough body, no banned phrases,
 * no reasoning links and no uncertainty boundary and no actionable
 * payoff. Should hit `structural_candidate_invalid`.
 */
function makeStructurallyInvalidCandidate(): string {
  return (
    "Art exists. Paintings exist. Light exists. People exist. Rooms exist. " +
    "Color exists. Shape exists. Posture exists. Composition exists. " +
    "Frames exist. Walls exist. Galleries exist. Viewers exist. " +
    "The world contains all of these things together. They are arranged. " +
    "They are present. They are visible to the eye. They occupy the room."
  );
}

// ─────────────────────────────────────────────────────────────────────────
// 1. Validator coverage — every failure class fires under the right input
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1227 — validateSynthesisCandidate failure-class coverage", () => {
  it("flags missing_core_input when the original prompt is empty", () => {
    const verdict = validateSynthesisCandidate({
      originalUserInput: "",
      candidate: GOOD_CANDIDATE_BY_PROMPT[1],
      routeFamily: "personal_advisory_reflection",
    });
    expect(verdict.pass).toBe(false);
    expect(verdict.failureClass).toBe("missing_core_input");
  });

  it("flags candidate_generation_empty when the candidate is empty / trivially short", () => {
    const verdict = validateSynthesisCandidate({
      originalUserInput: GROUNDED_PROMPTS[0].body,
      candidate: "Short.",
      routeFamily: "personal_advisory_reflection",
    });
    expect(verdict.pass).toBe(false);
    expect(verdict.failureClass).toBe("candidate_generation_empty");
  });

  it("flags boilerplate_abstain_generated for every canonical banned phrase", () => {
    for (const phrase of SYNTHESIS_BANNED_PHRASES) {
      const candidate =
        "This is a long-enough lead-in that exists only so the candidate " +
        "passes the empty-body check before the banned-phrase scan runs. " +
        "Now the offending boilerplate appears: " +
        phrase +
        ". And then some additional padding follows so the body is " +
        "comfortably above the trivially-short floor used by the validator.";
      const verdict = validateSynthesisCandidate({
        originalUserInput: GROUNDED_PROMPTS[0].body,
        candidate,
        routeFamily: "personal_advisory_reflection",
      });
      expect(verdict.pass).toBe(false);
      expect(verdict.failureClass).toBe("boilerplate_abstain_generated");
      expect(verdict.failureDetail).toContain(phrase);
    }
  });

  it("flags structural_candidate_invalid when 3/4 contract elements are missing", () => {
    const verdict = validateSynthesisCandidate({
      originalUserInput: GROUNDED_PROMPTS[0].body,
      candidate: makeStructurallyInvalidCandidate(),
      routeFamily: "personal_advisory_reflection",
    });
    expect(verdict.pass).toBe(false);
    expect(verdict.failureClass).toBe("structural_candidate_invalid");
    expect(verdict.failureDetail).toMatch(/missing=\[/);
  });

  it("exposes a stable enum: SYNTHESIS_FAILURE_CLASSES has all members", () => {
    expect(SYNTHESIS_FAILURE_CLASSES).toEqual([
      "missing_core_input",
      "route_prompt_mismatch",
      "candidate_generation_empty",
      "boilerplate_abstain_generated",
      "structural_candidate_invalid",
      "sentence_count_advisory_degradation",
    ]);
    for (const cls of SYNTHESIS_FAILURE_CLASSES) {
      expect(isSynthesisFailureClass(cls)).toBe(true);
    }
    expect(isSynthesisFailureClass("not_a_real_class")).toBe(false);
    expect(isSynthesisFailureClass(null)).toBe(false);
    expect(isSynthesisFailureClass(undefined)).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 2. Validator PASS path — every grounded prompt + good candidate passes
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1227 — validator passes substantive candidates for every grounded prompt", () => {
  it("fixture has 35 grounded prompts (10 original + 25 added in Task #1772)", () => {
    expect(GROUNDED_PROMPTS).toHaveLength(35);
  });

  // Candidate-level contract validation is only defined for the original 10 prompts
  // (GOOD_CANDIDATE_BY_PROMPT covers indices 1–10). The 25 new prompts added in
  // Task #1772 are covered by route-classifier-task1772.test.ts.
  for (const p of GROUNDED_PROMPTS.filter(q => q.idx <= 10)) {
    it(`prompt ${p.idx} (${p.expectedRouteFamily}) — substantive candidate passes contract`, () => {
      const candidate = GOOD_CANDIDATE_BY_PROMPT[p.idx];
      expect(candidate, `missing GOOD_CANDIDATE_BY_PROMPT[${p.idx}]`).toBeTruthy();
      const verdict = validateSynthesisCandidate({
        originalUserInput: p.body,
        candidate,
        routeFamily: p.expectedRouteFamily as SynthesisRouteFamily,
      });
      expect(
        verdict.pass,
        `prompt ${p.idx} failed: class=${verdict.failureClass} detail=${verdict.failureDetail}`,
      ).toBe(true);
      expect(verdict.failureClass).toBeNull();
      expect(verdict.failureDetail).toBeNull();
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 3. Per-route prompt builders — dispatcher selects + content is correct
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1227 — selectAndBuildSynthesisPrompt selects the correct per-route builder", () => {
  // Scoped to original 10 prompts: the switch below only covers the three
  // builders present in the original fixture; symbolic and diagnostic builders
  // are not tested here. Task #1772 prompts (11–35) are covered by the new
  // route-classifier regression suite.
  for (const p of GROUNDED_PROMPTS.filter(q => q.idx <= 10)) {
    it(`prompt ${p.idx} → routeProfile=${p.expectedRouteFamily} renders the route-specific contract`, () => {
      const built = selectAndBuildSynthesisPrompt(makeSynthesisInput(p));

      // Every per-route prompt must embed the original user prompt body
      // verbatim so the model has the grounded request in front of it.
      expect(built).toContain(p.body);

      // Every per-route prompt must carry the canonical banned-phrase
      // contract note so the model is explicitly forbidden from
      // regenerating the public withhold copy.
      for (const phrase of SYNTHESIS_BANNED_PHRASES) {
        expect(
          built,
          `prompt ${p.idx} missing banned-phrase guard for "${phrase}"`,
        ).toContain(phrase);
      }

      // Route-specific contract markers — assert the dispatcher landed
      // on the matching builder (not the generic fallback).
      switch (p.expectedRouteFamily) {
        case "personal_advisory_reflection":
          expect(built).toMatch(/PERSONAL ADVISORY & REFLECTION/);
          break;
        case "decision_ethics_tradeoff":
          expect(built).toMatch(/DECISION & ETHICS TRADEOFF/);
          break;
        case "research_analysis_evidence":
          expect(built).toMatch(/RESEARCH & EVIDENCE ANALYSIS/);
          break;
        default:
          // Symbolic / diagnostic families fall through to the generic
          // builder for now; the test fixture does not include them so
          // this branch is asserted unreachable.
          throw new Error(
            `unexpected route family in fixture: ${p.expectedRouteFamily}`,
          );
      }
    });
  }

  it("falls back to the generic builder when routeProfile is a legacy execution tier", () => {
    const p = GROUNDED_PROMPTS[0];
    const legacyInput: SynthesisInput = {
      ...makeSynthesisInput(p),
      routeProfile: "standard",
    };
    const built = selectAndBuildSynthesisPrompt(legacyInput);
    // Generic builder does NOT carry any of the per-route contract headers.
    expect(built).not.toMatch(/PERSONAL ADVISORY & REFLECTION/);
    expect(built).not.toMatch(/DECISION & ETHICS TRADEOFF/);
    expect(built).not.toMatch(/RESEARCH & EVIDENCE ANALYSIS/);
  });

  it("ROUTE_CANDIDATE_REQUIREMENTS covers every route family the dispatcher routes to", () => {
    for (const family of [
      "personal_advisory_reflection",
      "decision_ethics_tradeoff",
      "research_analysis_evidence",
    ] as const) {
      const req = ROUTE_CANDIDATE_REQUIREMENTS[family];
      expect(req).toBeTruthy();
      expect(req.directAnswerExpectation.length).toBeGreaterThan(20);
      expect(req.promptGroundingExpectation.length).toBeGreaterThan(20);
      expect(req.reasoningLinksExpectation.length).toBeGreaterThan(20);
      expect(req.uncertaintyBoundaryExpectation.length).toBeGreaterThan(20);
      expect(req.actionablePayoffExpectation.length).toBeGreaterThan(20);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 4. applySynthesisCandidateContract wrapper — telemetry attribution +
//    boilerplate-only blanking. Passing candidates are returned with
//    `synthesisFailureClass` explicitly nulled.
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1227 — applySynthesisCandidateContract attaches telemetry + blanks only boilerplate", () => {
  it("blanks the body and tags boilerplate_abstain_generated for canonical hedge text", () => {
    const p = GROUNDED_PROMPTS[0];
    const inResult = makeBaseResult({
      synthesizedOutput: makeBoilerplateCandidate(),
      qualityPass: true,
    });
    const out = applySynthesisCandidateContract(inResult, makeSynthesisInput(p));
    expect(out.synthesizedOutput).toBe("");
    expect(out.qualityPass).toBe(false);
    expect(out.synthesisFailureClass).toBe("boilerplate_abstain_generated");
    expect(out.synthesisFailureDetail).toBeTruthy();
    expect(out.synthesisFailureReason).toMatch(/boilerplate_abstain_generated/);
  });

  it("preserves the body but tags structural_candidate_invalid for thin candidates", () => {
    const p = GROUNDED_PROMPTS[0];
    const inResult = makeBaseResult({
      synthesizedOutput: makeStructurallyInvalidCandidate(),
      qualityPass: true,
    });
    const out = applySynthesisCandidateContract(inResult, makeSynthesisInput(p));
    expect(out.synthesizedOutput).toBe(makeStructurallyInvalidCandidate());
    expect(out.synthesisFailureClass).toBe("structural_candidate_invalid");
    expect(out.synthesisFailureDetail).toMatch(/contract elements/);
    // Quality / truth-integrity gates stay authoritative — we don't
    // pre-empt their decision by flipping qualityPass for non-boilerplate.
    expect(out.qualityPass).toBe(true);
  });

  it("tags candidate_generation_empty when the upstream produced no body", () => {
    const p = GROUNDED_PROMPTS[0];
    const inResult = makeBaseResult({
      synthesizedOutput: "",
      qualityPass: false,
      synthesisFailureReason: "upstream model returned empty",
    });
    const out = applySynthesisCandidateContract(inResult, makeSynthesisInput(p));
    expect(out.synthesisFailureClass).toBe("candidate_generation_empty");
    expect(out.synthesisFailureDetail).toMatch(/empty synthesizedOutput/);
  });

  it("returns synthesisFailureClass=null on pass — no silent inheritance", () => {
    const p = GROUNDED_PROMPTS[0];
    const inResult = makeBaseResult({
      synthesizedOutput: GOOD_CANDIDATE_BY_PROMPT[p.idx],
      qualityPass: true,
      // Simulate a stale class field on the upstream object.
      synthesisFailureClass: "structural_candidate_invalid" as SynthesisFailureClass,
    });
    const out = applySynthesisCandidateContract(inResult, makeSynthesisInput(p));
    expect(out.synthesisFailureClass).toBeNull();
    expect(out.synthesisFailureDetail).toBeNull();
    expect(out.synthesizedOutput).toBe(GOOD_CANDIDATE_BY_PROMPT[p.idx]);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 5. Scope-discipline guard rails — wrapper does NOT modify the public
// withhold copy and the banned-phrase set is a curated subset (NOT the
// public message itself).
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1227 — scope discipline (PLAIN_LANGUAGE_WITHHOLD_MESSAGE untouched)", () => {
  it("PLAIN_LANGUAGE_WITHHOLD_MESSAGE is non-empty, stable, and not the banned-phrase list itself", () => {
    expect(typeof PLAIN_LANGUAGE_WITHHOLD_MESSAGE).toBe("string");
    expect(PLAIN_LANGUAGE_WITHHOLD_MESSAGE.length).toBeGreaterThan(50);
    // Sanity: the public copy SHOULD contain at least one of the curated
    // banned substrings (that's exactly why we ban them in candidates).
    const lower = PLAIN_LANGUAGE_WITHHOLD_MESSAGE.toLowerCase();
    const overlap = SYNTHESIS_BANNED_PHRASES.filter(p => lower.includes(p.toLowerCase()));
    expect(overlap.length).toBeGreaterThan(0);
  });

  it("validator never returns or rewrites PLAIN_LANGUAGE_WITHHOLD_MESSAGE", () => {
    // The validator's contract is to LABEL — it never emits user-facing
    // text. This test guards that the result shape carries no string
    // field equal to the public withhold copy.
    const verdict = validateSynthesisCandidate({
      originalUserInput: GROUNDED_PROMPTS[0].body,
      candidate: makeBoilerplateCandidate(),
      routeFamily: "personal_advisory_reflection",
    });
    for (const value of Object.values(verdict)) {
      if (typeof value === "string") {
        expect(value).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);
      }
    }
  });

  it("applySynthesisCandidateContract never substitutes PLAIN_LANGUAGE_WITHHOLD_MESSAGE", () => {
    const p = GROUNDED_PROMPTS[0];
    const inResult = makeBaseResult({
      synthesizedOutput: makeBoilerplateCandidate(),
      qualityPass: true,
    });
    const out = applySynthesisCandidateContract(inResult, makeSynthesisInput(p));
    // We blank the body — we do NOT replace it with the public copy.
    expect(out.synthesizedOutput).toBe("");
    expect(out.synthesizedOutput).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);
  });
});
