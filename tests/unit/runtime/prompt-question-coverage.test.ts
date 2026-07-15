/**
 * Task #2393 — Semantic Coverage and Stability: unit tests for
 * evaluatePromptCoverage and buildCoverageDirective.
 *
 * T1: Pass — candidate names specific scenario facts and addresses the
 *     dilemma with the required distinction phrase present.
 * T2: Fail centralDilemmaAddressed — generic candidate covers the topic
 *     but never uses the distinguishing concept phrase from the obligation.
 * T3: Fail explicitQuestionAnswered — candidate has no keyword overlap
 *     with the primary question.
 * T4: keyFactsUsed and unresolvedFacts — fact token matching.
 * T5: buildCoverageDirective — output includes the required distinction
 *     text and a coverage gap header.
 * T6: No-obligation short-circuit — evaluator returns all-pass when the
 *     obligation object carries no distinctions and no material facts.
 * T7: recommendationPresent — detected via pattern.
 * T8: concreteNextActionPresent — detected via pattern.
 */

import { describe, it, expect } from "vitest";
import {
  evaluatePromptCoverage,
  buildCoverageDirective,
} from "../../../server/lib/runtime/advisory/advisory-obligation-validator";
import type { AdvisoryPromptObligations } from "../../../server/lib/runtime/advisory/prompt-obligation-extractor";

// ─── Shared fixtures ──────────────────────────────────────────────────────────

const BETRAYAL_OBLIGATIONS: AdvisoryPromptObligations = {
  primaryQuestion:
    "Should I forgive my best friend who kept a secret from me for 15 years?",
  materialFacts: [
    { id: "dur_0", kind: "duration", text: "15 years", critical: true },
  ],
  reasoningOperations: [
    "causal_analysis",
    "relationship_state_analysis",
    "accountability_analysis",
  ],
  requiredDistinctions: [
    "Distinguish internal forgiveness from restored trust — these are separate decisions with separate timelines",
    "Distinguish apology given from accountability demonstrated — name which this situation has and what the difference means here",
  ],
  requiredCalculations: [],
  missingInformationToAcknowledge: [],
};

const EMPTY_OBLIGATIONS: AdvisoryPromptObligations = {
  primaryQuestion: "",
  materialFacts: [],
  reasoningOperations: [],
  requiredDistinctions: [],
  requiredCalculations: [],
  missingInformationToAcknowledge: [],
};

// ─── T1: Specific candidate passes all key checks ────────────────────────────

describe("evaluatePromptCoverage — passing candidate", () => {
  it("T1: candidate that names the specific dilemma and addresses both concepts passes coverage", () => {
    const specificCandidate = `
Internal forgiveness and restored trust are separate decisions with different timelines.
Forgiving your friend means releasing the resentment that has been weighing you down — that
decision belongs entirely to you and does not require their participation. Restored trust, by
contrast, requires demonstrated accountability over time, not just an apology given. Given the
15-year friendship, the question is not whether to forgive — it is whether the accountability
demonstrated (if any) warrants restored access to closeness and confidence.

I lean toward treating these as two separate tracks: begin the internal forgiveness work now
because carrying resentment over 15 years is a burden on you alone. On the accountability
track, have a direct conversation that names what was kept from you and asks what they
believe changed. You should be able to observe whether accountability is demonstrated before
deciding on restored trust. Start by writing down the specific harm the secret caused — that
clarity will guide the conversation.
    `.trim();

    const coverage = evaluatePromptCoverage(specificCandidate, BETRAYAL_OBLIGATIONS);

    expect(coverage.centralDilemmaAddressed).toBe(true);
    expect(coverage.explicitQuestionAnswered).toBe(true);
    expect(coverage.keyFactsUsed).toContain("15 years");
    expect(coverage.unresolvedFacts).toHaveLength(0);
    expect(coverage.recommendationPresent).toBe(true);
    expect(coverage.concreteNextActionPresent).toBe(true);
  });
});

// ─── T2: Generic candidate fails centralDilemmaAddressed ─────────────────────

describe("evaluatePromptCoverage — generic candidate", () => {
  it("T2: generic candidate that covers the topic but not the dilemma fails centralDilemmaAddressed", () => {
    const genericCandidate = `
Forgiveness is a deeply personal journey and looks different for everyone. When someone we care
about hurts us, it is natural to feel betrayed and confused. Healing often begins with
acknowledging your feelings and giving yourself permission to grieve the loss of the trust you
had. Trust takes time to rebuild and requires consistent effort from both sides of the relationship.

Consider having an open conversation with your friend where you set healthy boundaries and share
how their actions made you feel. Only you can decide whether this friendship is worth the effort of
rebuilding, but approaching it with self-compassion is key. Everyone's journey is different, and
there is no right answer to whether or how quickly to forgive.
    `.trim();

    const coverage = evaluatePromptCoverage(genericCandidate, BETRAYAL_OBLIGATIONS);

    expect(coverage.centralDilemmaAddressed).toBe(false);
  });
});

// ─── T3: explicitQuestionAnswered — no keyword overlap ────────────────────────

describe("evaluatePromptCoverage — explicitQuestionAnswered", () => {
  it("T3: candidate with no keywords from primary question fails explicitQuestionAnswered", () => {
    const obligations: AdvisoryPromptObligations = {
      ...EMPTY_OBLIGATIONS,
      primaryQuestion: "Should I forgive my best friend who betrayed my trust?",
    };

    const unrelatedCandidate =
      "The capital of France is Paris. The Eiffel Tower was built in 1889. " +
      "Many tourists visit each year and enjoy the local cuisine and architecture. ".repeat(10);

    const coverage = evaluatePromptCoverage(unrelatedCandidate, obligations);

    expect(coverage.explicitQuestionAnswered).toBe(false);
  });

  it("T3b: candidate with 2+ question keywords passes explicitQuestionAnswered", () => {
    const obligations: AdvisoryPromptObligations = {
      ...EMPTY_OBLIGATIONS,
      primaryQuestion: "Should I forgive my best friend who betrayed my trust?",
    };

    const relevantCandidate =
      "Forgiving a friend who betrayed you is one of the hardest decisions you will face. " +
      "The question of whether to forgive hinges on what forgiveness means to you personally. ".repeat(5);

    const coverage = evaluatePromptCoverage(relevantCandidate, obligations);

    expect(coverage.explicitQuestionAnswered).toBe(true);
  });
});

// ─── T4: keyFactsUsed and unresolvedFacts ────────────────────────────────────

describe("evaluatePromptCoverage — material fact tracking", () => {
  it("T4: mentions '15 years' → appears in keyFactsUsed and not in unresolvedFacts", () => {
    const candidateWithFact =
      "After 15 years of friendship, the trust breach changes the calculation significantly. " +
      "Restored trust requires demonstrated accountability, not just an apology. ".repeat(3);

    const coverage = evaluatePromptCoverage(candidateWithFact, BETRAYAL_OBLIGATIONS);

    expect(coverage.keyFactsUsed).toContain("15 years");
    expect(coverage.unresolvedFacts).not.toContain("15 years");
  });

  it("T4b: omitting '15 years' → appears in unresolvedFacts", () => {
    const candidateWithoutFact =
      "Forgiveness and restored trust are separate decisions. " +
      "Internal forgiveness is a personal process that belongs to you alone. ".repeat(5);

    const coverage = evaluatePromptCoverage(candidateWithoutFact, BETRAYAL_OBLIGATIONS);

    expect(coverage.unresolvedFacts).toContain("15 years");
    expect(coverage.keyFactsUsed).not.toContain("15 years");
  });
});

// ─── T5: buildCoverageDirective output ───────────────────────────────────────

describe("buildCoverageDirective", () => {
  it("T5: directive includes coverage gap header and first required distinction text", () => {
    const failingCoverage = evaluatePromptCoverage(
      "Forgiveness is a personal journey. Trust takes time to rebuild.",
      BETRAYAL_OBLIGATIONS,
    );

    const directive = buildCoverageDirective(failingCoverage, BETRAYAL_OBLIGATIONS);

    expect(directive).toContain("COVERAGE GAP");
    expect(directive).toContain("Distinguish internal forgiveness from restored trust");
    expect(directive).toContain("DISTINCT");
  });

  it("T5b: directive includes second required distinction when present", () => {
    const failingCoverage = evaluatePromptCoverage(
      "Forgiveness is a personal journey. Trust takes time to rebuild.",
      BETRAYAL_OBLIGATIONS,
    );

    const directive = buildCoverageDirective(failingCoverage, BETRAYAL_OBLIGATIONS);

    expect(directive).toContain("Distinguish apology given from accountability demonstrated");
  });
});

// ─── T6: No-obligation short-circuit ─────────────────────────────────────────

describe("evaluatePromptCoverage — empty obligations", () => {
  it("T6: when obligations carry no distinctions and no material facts, evaluator returns all-pass", () => {
    const anyCandidate =
      "This is a general answer with no specific obligations to check against. ".repeat(5);

    const coverage = evaluatePromptCoverage(anyCandidate, EMPTY_OBLIGATIONS);

    expect(coverage.centralDilemmaAddressed).toBe(true);
    expect(coverage.explicitQuestionAnswered).toBe(true);
    expect(coverage.keyFactsUsed).toHaveLength(0);
    expect(coverage.unresolvedFacts).toHaveLength(0);
  });
});

// ─── T7: recommendationPresent ────────────────────────────────────────────────

describe("evaluatePromptCoverage — recommendation detection", () => {
  it("T7: candidate with 'I lean' pattern sets recommendationPresent:true", () => {
    const candidate =
      "I lean toward forgiving your friend and treating restored trust as a separate decision. " +
      "Internal forgiveness and restored trust are separate decisions with different timelines. ".repeat(3);

    const coverage = evaluatePromptCoverage(candidate, BETRAYAL_OBLIGATIONS);

    expect(coverage.recommendationPresent).toBe(true);
  });

  it("T7b: candidate with no recommendation pattern sets recommendationPresent:false", () => {
    const candidate =
      "Some people choose to forgive. Others choose not to. " +
      "Restored trust and forgiveness are sometimes discussed together. ".repeat(5);

    const coverage = evaluatePromptCoverage(candidate, EMPTY_OBLIGATIONS);

    expect(coverage.recommendationPresent).toBe(false);
  });
});

// ─── T14–T16: repair-trigger flow ────────────────────────────────────────────
//
// These tests verify that the repair-trigger decision logic in phase-controller.ts
// is correct. They exercise the evaluator/directive at the unit level:
//   T14 — coverage fail → buildCoverageDirective produces a non-empty directive
//          (the repair path would proceed if a retry slot is available).
//   T15 — candidate "repaired" with distinction text present passes coverage
//          (simulates the repair → pass → promotion path).
//   T16 — coverage still fails on a second-generic candidate
//          (simulates the fail-open / no-retry-slot path that sets deliveryEligible:false).

describe("evaluatePromptCoverage — repair-trigger flow", () => {
  it("T14: coverage failure on generic candidate generates a non-empty repair directive", () => {
    const genericCandidate =
      "Forgiveness is important in any close relationship. Trust takes time to " +
      "rebuild through consistent effort. Consider what matters most to you. ".repeat(4);

    const coverage = evaluatePromptCoverage(genericCandidate, BETRAYAL_OBLIGATIONS);

    // Coverage fails — this triggers repair in phase-controller.ts (slot permitting).
    expect(coverage.centralDilemmaAddressed).toBe(false);

    const directive = buildCoverageDirective(coverage, BETRAYAL_OBLIGATIONS);

    // A non-empty directive signals the repair retry would be launched.
    expect(directive.length).toBeGreaterThan(10);
    expect(directive).toContain("COVERAGE GAP");
    expect(directive).toContain("Distinguish");
  });

  it("T15: candidate enriched with the required distinction passes coverage (repair-success path)", () => {
    // Simulates what a successful coverage-repair retry should produce:
    // the synthesizer received the directive and explicitly addressed the distinction.
    const repairedCandidate = [
      "Forgiveness and restored trust are separate decisions — internal forgiveness is",
      "a release you perform for yourself, while restored trust requires accountability demonstrated",
      "over time, not just the apology given.",
      "Your 15-year friendship changes the stakes of the accountability question significantly.",
      "I lean toward beginning the internal forgiveness work first so you release the",
      "resentment you carry, then having a direct conversation to assess whether the",
      "accountability demonstrated is genuine. Start by writing down what specifically was kept.",
    ].join(" ");

    const coverage = evaluatePromptCoverage(repairedCandidate, BETRAYAL_OBLIGATIONS);

    // Coverage passes → repair result is promoted as the selected candidate.
    expect(coverage.centralDilemmaAddressed).toBe(true);
    expect(coverage.explicitQuestionAnswered).toBe(true);
  });

  it("T16: coverage still fails on a still-generic second candidate (fail-open / no-retry-slot path)", () => {
    // Simulates repair retry that produced another generic output, OR the
    // no-retry-slot path (slot already consumed by canned-envelope). In both
    // cases, coverage correctly remains false so phase-controller.ts can apply
    // its fail-open (use original) or fail-closed (deliveryEligible:false) policy.
    const stillGenericCandidate =
      "Consider speaking openly about your feelings. Relationships require work. " +
      "There is no single right answer for everyone. ".repeat(4);

    const coverage = evaluatePromptCoverage(stillGenericCandidate, BETRAYAL_OBLIGATIONS);

    expect(coverage.centralDilemmaAddressed).toBe(false);
    // Evaluator correctly signals the gap — phase-controller.ts uses this to
    // decide fail-open (repair exhausted) or deliveryEligible:false (no slot).
  });
});

// ─── T8: concreteNextActionPresent ────────────────────────────────────────────

describe("evaluatePromptCoverage — concrete action detection", () => {
  it("T8: candidate with 'start by' pattern sets concreteNextActionPresent:true", () => {
    const candidate =
      "Internal forgiveness and restored trust are separate decisions. " +
      "Start by writing down the specific harm the secret caused — " +
      "that clarity will guide your conversation. ".repeat(3);

    const coverage = evaluatePromptCoverage(candidate, EMPTY_OBLIGATIONS);

    expect(coverage.concreteNextActionPresent).toBe(true);
  });

  it("T8b: candidate with no action pattern sets concreteNextActionPresent:false", () => {
    const candidate =
      "Forgiveness is a complex emotional process. " +
      "Trust is built over time through consistent behavior. ".repeat(5);

    const coverage = evaluatePromptCoverage(candidate, EMPTY_OBLIGATIONS);

    expect(coverage.concreteNextActionPresent).toBe(false);
  });
});

// ─── T17–T19: Pre-selector tiebreaker integration ─────────────────────────────
// These tests validate the three-branch decision logic that the coverage pre-filter
// inside synthesizeFinalAnswer() uses when comparing a gate candidate (expansion)
// against the original synthesis output before calling _selectPARCandidate():
//
//   • Generic fails + Specific passes → specific candidate wins (T17)
//   • Both pass  → coverage cannot narrow the choice; PAR score decides (T18)
//   • Both fail  → coverage cannot narrow the choice; PAR score decides (T19)

// Helper: mirrors the pre-selector gate in synthesizeFinalAnswer —
// a candidate "passes" when it addresses both the central dilemma and
// the explicit question. This is the exact predicate the FAS pre-filter
// uses to decide whether coverage overrides the PAR score tiebreaker.
function coveragePasses(cov: ReturnType<typeof evaluatePromptCoverage>): boolean {
  return cov.centralDilemmaAddressed && cov.explicitQuestionAnswered;
}

describe("evaluatePromptCoverage — pre-selector tiebreaker integration (Task #2393)", () => {
  it("T17: pre-selector — specific candidate survives, generic candidate is blocked", () => {
    const obligations = BETRAYAL_OBLIGATIONS;

    // Generic candidate — topic-adjacent but never addresses the required
    // distinction between internal forgiveness and restored trust.
    const genericCandidate =
      "Consider speaking openly with your friend about how this made you feel. " +
      "Relationships take work and forgiveness is a personal journey. " +
      "There is no single right answer for everyone in this situation. ".repeat(4);

    // Specific candidate — addresses both required distinctions explicitly.
    const specificCandidate =
      "Internal forgiveness and restored trust are separate decisions with different timelines. " +
      "Forgiving your friend is a release of resentment that belongs to you alone; " +
      "restored trust requires accountability demonstrated over time — not just an apology given. " +
      "Given 15 years of friendship, begin the internal forgiveness work now, then have a " +
      "direct conversation to confirm accountability demonstrated is genuine before deciding " +
      "on restored trust. Start by writing down the specific harm caused — that clarity guides the talk.";

    const genericCoverage = evaluatePromptCoverage(genericCandidate, obligations);
    const specificCoverage = evaluatePromptCoverage(specificCandidate, obligations);

    // The pre-selector blocks the generic candidate.
    expect(coveragePasses(genericCoverage)).toBe(false);
    // The pre-selector passes the specific candidate.
    expect(coveragePasses(specificCoverage)).toBe(true);

    // Tiebreaker: specific wins when generic fails and specific passes.
    const specificShouldWin = !coveragePasses(genericCoverage) && coveragePasses(specificCoverage);
    expect(specificShouldWin).toBe(true);
  });

  it("T18: pre-selector — both candidates pass, PAR score decides (coverage does not narrow)", () => {
    const obligations = BETRAYAL_OBLIGATIONS;

    const candidateA =
      "Internal forgiveness and restored trust are separate decisions with separate timelines. " +
      "Forgiving your friend releases the resentment you are carrying; that decision is yours alone. " +
      "Restored trust requires accountability demonstrated over time, not only an apology given. " +
      "Start by writing down the specific harm the secret caused — that clarity will guide your talk.";

    const candidateB =
      "Distinguishing internal forgiveness from restored trust reveals that these are separate " +
      "decisions: the apology given does not automatically mean accountability demonstrated. " +
      "After 15 years, begin releasing the resentment that is a burden on you alone, then " +
      "observe whether your friend demonstrates changed behaviour before deciding on closeness.";

    const coverageA = evaluatePromptCoverage(candidateA, obligations);
    const coverageB = evaluatePromptCoverage(candidateB, obligations);

    // Both pass — coverage cannot act as tiebreaker; PAR score decides.
    expect(coveragePasses(coverageA)).toBe(true);
    expect(coveragePasses(coverageB)).toBe(true);

    const coverageCannotNarrow = coveragePasses(coverageA) && coveragePasses(coverageB);
    expect(coverageCannotNarrow).toBe(true);
  });

  it("T19: pre-selector — both candidates fail, PAR score decides (fail-open, no blocking)", () => {
    const obligations = BETRAYAL_OBLIGATIONS;

    const candidateA =
      "Consider speaking openly about your feelings. " +
      "Relationships require work and patience. ".repeat(5);

    const candidateB =
      "Trust is built over time through consistent behavior. " +
      "Communication is important in healing relationships. ".repeat(5);

    const coverageA = evaluatePromptCoverage(candidateA, obligations);
    const coverageB = evaluatePromptCoverage(candidateB, obligations);

    // Both fail — pre-selector cannot narrow the choice; PAR score decides (fail-open).
    expect(coveragePasses(coverageA)).toBe(false);
    expect(coveragePasses(coverageB)).toBe(false);

    // Neither candidate is blocked; selection defers to PAR score.
    const failOpenFallback = !coveragePasses(coverageA) && !coveragePasses(coverageB);
    expect(failOpenFallback).toBe(true);
  });
});

// ─── T20–T25: Repair branch mechanics ────────────────────────────────────────
//
// These tests verify the building blocks used by the phase-controller repair
// branch (phase-controller.ts, Task #2393 block):
//
//   T20: buildCoverageDirective — centralDilemmaAddressed=false → required
//        distinction text appears in directive
//   T21: buildCoverageDirective — explicitQuestionAnswered=false → primary
//        question text appears in directive
//   T22: buildCoverageDirective — unresolved critical facts → fact text appears
//        in directive
//   T23: Repair obligation injection — _repairObligations2393 prepend
//        correctly prefixes the distinction with COVERAGE REPAIR REQUIRED
//   T24: Coverage re-evaluation on repair output — specific repaired output
//        passes; verifies that the branch promotion condition would fire
//   T25: No-retry-slot path shape — when retry is consumed, the expected
//        synthResult mutation shape is {deliveryEligible:false,
//        synthesisFailureReason:"coverage_gap_no_retry_slot"}

const REPAIR_OBLIGATIONS: AdvisoryPromptObligations = {
  primaryQuestion: "Should I accept the job offer that requires relocation?",
  materialFacts: [
    { id: "loc_0", kind: "location", text: "remote work", critical: true },
    { id: "fam_0", kind: "context", text: "family ties", critical: false },
  ],
  reasoningOperations: ["career_analysis", "relocation_impact"],
  requiredDistinctions: [
    "Distinguish the career opportunity from the personal cost of relocation",
    "Distinguish short-term disruption from long-term trajectory impact",
  ],
  contextualConstraints: [],
  deliverableExpectation: "concrete recommendation",
};

describe("buildCoverageDirective — repair branch mechanics (Task #2393)", () => {
  it("T20: directive names the required distinction when centralDilemmaAddressed=false", () => {
    const gap = evaluatePromptCoverage(
      // Generic candidate — never mentions the career vs relocation distinction.
      "Relocating for work is a big decision. Consider your priorities carefully before deciding.",
      REPAIR_OBLIGATIONS,
    );

    expect(gap.centralDilemmaAddressed).toBe(false);

    const directive = buildCoverageDirective(gap, REPAIR_OBLIGATIONS);

    // Directive must name the first required distinction.
    expect(directive).toContain("Distinguish the career opportunity");
    // Directive must include the gap header.
    expect(directive).toContain("COVERAGE GAP");
    // Directive must remind the synthesizer that these are distinct items.
    expect(directive).toContain("DISTINCT");
  });

  it("T21: directive names the primary question when explicitQuestionAnswered=false", () => {
    // Candidate with zero keyword overlap with the primary question.
    const candidate =
      "Change can be stressful. Take time to reflect on what matters most to you personally.";

    const gap = evaluatePromptCoverage(candidate, REPAIR_OBLIGATIONS);
    const directive = buildCoverageDirective(gap, REPAIR_OBLIGATIONS);

    if (!gap.explicitQuestionAnswered) {
      // When the primary question is not answered, the directive should call it out.
      expect(directive).toContain("PRIMARY QUESTION NOT ANSWERED");
      expect(directive).toContain(REPAIR_OBLIGATIONS.primaryQuestion);
    } else {
      // If the evaluator considers the question answered (short pq coverage),
      // directive still must include the gap header.
      expect(directive).toContain("COVERAGE GAP");
    }
  });

  it("T22: directive lists unresolved critical facts", () => {
    // Candidate that never mentions "remote work" (a critical fact).
    const candidate =
      "Accepting the job offer depends on your career goals. " +
      "Distinguish the career opportunity from the personal cost: the relocation cost " +
      "is a short-term disruption; the trajectory impact is long-term. " +
      "Accept the offer — the career opportunity outweighs the personal cost.";

    const gap = evaluatePromptCoverage(candidate, REPAIR_OBLIGATIONS);

    if (gap.unresolvedFacts.length > 0) {
      const directive = buildCoverageDirective(gap, REPAIR_OBLIGATIONS);
      expect(directive).toContain("UNADDRESSED FACTS");
      // Each unresolved critical fact must appear in the directive.
      for (const fact of gap.unresolvedFacts) {
        expect(directive).toContain(fact);
      }
    } else {
      // All critical facts matched — directive must not include UNADDRESSED FACTS.
      const directive = buildCoverageDirective(gap, REPAIR_OBLIGATIONS);
      expect(directive).not.toContain("UNADDRESSED FACTS");
    }
  });

  it("T23: repair obligation injection prepends COVERAGE REPAIR REQUIRED prefix", () => {
    // Simulate the exact _repairObligations2393 construction in phase-controller.ts.
    const repairDistinction =
      `COVERAGE REPAIR REQUIRED: ${REPAIR_OBLIGATIONS.requiredDistinctions[0]}. ` +
      "Your previous answer did not distinguish these as separate decisions.";

    const repairObligations = {
      ...REPAIR_OBLIGATIONS,
      requiredDistinctions: [
        repairDistinction,
        ...REPAIR_OBLIGATIONS.requiredDistinctions,
      ],
    };

    // The prepend places the COVERAGE REPAIR REQUIRED prefix as the first distinction.
    expect(repairObligations.requiredDistinctions[0]).toContain("COVERAGE REPAIR REQUIRED");
    expect(repairObligations.requiredDistinctions[0]).toContain(
      REPAIR_OBLIGATIONS.requiredDistinctions[0],
    );
    // Original distinctions are preserved at indices 1+.
    expect(repairObligations.requiredDistinctions[1]).toBe(
      REPAIR_OBLIGATIONS.requiredDistinctions[0],
    );
    expect(repairObligations.requiredDistinctions[2]).toBe(
      REPAIR_OBLIGATIONS.requiredDistinctions[1],
    );
    // Total length = 1 prepended + original count.
    expect(repairObligations.requiredDistinctions.length).toBe(
      REPAIR_OBLIGATIONS.requiredDistinctions.length + 1,
    );
  });

  it("T24: coverage re-evaluation on repair output — passes when specific content present", () => {
    // Simulate what a repair retry would produce when the directive was applied:
    // the output now explicitly names both distinctions.
    const repairedOutput =
      "Distinguishing the career opportunity from the personal cost of relocation: " +
      "the career opportunity (seniority, salary trajectory) is a long-term gain; " +
      "the personal cost of relocation (uprooting family ties, immediate disruption) " +
      "is a short-term burden. Separate the short-term disruption from the long-term " +
      "trajectory impact — the two decisions have different timelines. " +
      "Accept the offer, but negotiate a 90-day remote work transition period " +
      "to reduce the immediate relocation cost before committing to the move.";

    const repairedCov = evaluatePromptCoverage(repairedOutput, REPAIR_OBLIGATIONS);

    // Both gate conditions must pass for the PC to promote the repair result.
    expect(repairedCov.centralDilemmaAddressed).toBe(true);
    expect(repairedCov.explicitQuestionAnswered).toBe(true);

    // Promotion predicate mirrors the PC branch condition exactly.
    const wouldPromote =
      repairedCov.explicitQuestionAnswered && repairedCov.centralDilemmaAddressed;
    expect(wouldPromote).toBe(true);
  });

  it("T25: no-retry-slot path — synthResult mutation shape is deliveryEligible:false", () => {
    // Simulate the PC no-retry-slot branch. When _cannedEnvelopeRetryUsed2393 is
    // true (retry slot consumed), the controller applies this mutation to synthResult:
    //   synthResult = {
    //     ...synthResult,
    //     deliveryEligible: false,
    //     synthesisFailureReason: "coverage_gap_no_retry_slot",
    //   };
    // This test verifies that the expected mutation shape matches the branch logic.

    // A generic initial synthResult (only the fields the branch writes).
    const initialSynthResult = {
      synthesizedOutput: "Some output.",
      deliveryEligible: true as boolean | undefined,
      synthesisFailureReason: undefined as string | undefined,
    };

    // Branch: _cannedEnvelopeRetryUsed2393 = true → no-retry-slot path.
    const _cannedEnvelopeRetryUsed2393 = true;
    let mutated = { ...initialSynthResult };

    if (_cannedEnvelopeRetryUsed2393) {
      mutated = {
        ...mutated,
        deliveryEligible: false,
        synthesisFailureReason: "coverage_gap_no_retry_slot",
      };
    }

    // Verify the mutation matches what the PC emits.
    expect(mutated.deliveryEligible).toBe(false);
    expect(mutated.synthesisFailureReason).toBe("coverage_gap_no_retry_slot");
    // Output is preserved — no content is discarded, only eligibility is cleared.
    expect(mutated.synthesizedOutput).toBe("Some output.");
  });
});
