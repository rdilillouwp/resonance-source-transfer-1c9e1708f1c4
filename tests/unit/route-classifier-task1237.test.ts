// tests/unit/route-classifier-task1237.test.ts
//
// Task #1237 — Route classifier + synthesis builder dispatch regression suite.
//
// Locks the post-fix behaviour for:
//   1. The grief-painting grounded prompt (#1) routing to
//      `personal_advisory_reflection` (it previously locked to
//      `symbolic_creative_platform` low-confidence and produced an essay
//      that failed the candidate-contract validator).
//   2. The other 9 grounded prompts retaining their existing classifier
//      output (no regression introduced by the precedence rule or the
//      new personal-advisory signal patterns).
//   3. The synthesis-builder dispatcher preferring `lockedRouteFamily`
//      over the legacy execution-tier `routeProfile` so the route-aware
//      builders fire even when `routeProfile` is "psych" / "creative" /
//      "full" / "express".
//   4. The validator's tightened reasoning / uncertainty / payoff
//      patterns recognizing the canonical-shell section headers
//      (`WHAT MATTERS MOST`, `WHERE THIS GETS UNSTABLE`,
//      `WHEN THE ANSWER CHANGES`, `BOTTOM LINE`) as valid markers.
//   5. The `personal_advisory_reflection` route-contamination guard
//      flagging candidates that contain banned section headers from
//      the symbolic_creative / commerce / compliance routes.

import { describe, expect, it } from "vitest";
import {
  classifyRouteFamily,
  ROUTE_FAMILY_CONFIDENCE_THRESHOLD,
} from "../../server/lib/runtime/route-families";
import {
  GROUNDED_PROMPTS,
  type GroundedPrompt,
} from "@shared/qa/grounded-prompts";
import {
  selectAndBuildSynthesisPrompt,
  applySynthesisCandidateContract,
  type SynthesisInput,
  type SynthesisResult,
} from "../../server/lib/runtime/final-answer-synthesizer";
import {
  validateSynthesisCandidate,
} from "@shared/synthesis-failure";

// ─────────────────────────────────────────────────────────────────────────
// 1. Grief-painting prompt (#1) routes to personal_advisory_reflection
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1237 — grounded prompt #1 routes to personal_advisory_reflection", () => {
  const griefPrompt = GROUNDED_PROMPTS.find(p => p.idx === 1)!;

  it("classifyRouteFamily returns personal_advisory_reflection for the grief-painting prompt", () => {
    const result = classifyRouteFamily(griefPrompt.body);
    expect(result.routeFamily).toBe("personal_advisory_reflection");
    expect(result.confidenceScore).toBeGreaterThanOrEqual(ROUTE_FAMILY_CONFIDENCE_THRESHOLD);
    expect(result.fallbackUsed).toBe(false);
  });

  it("matchedSignals contain at least one personal-processing pattern", () => {
    const result = classifyRouteFamily(griefPrompt.body);
    expect(result.matchedSignals.length).toBeGreaterThan(0);
    // The personal_advisory family wins directly via signal score on
    // this prompt — the precedence marker is only emitted when the
    // rule has to flip a symbolic_creative win, which is not needed
    // here. We just assert the family carries personal-advisory signal
    // evidence (i.e. at least one matched pattern).
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 2. Other 9 grounded prompts retain prior classification (no regression)
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1237 — other grounded prompts keep their prior classification", () => {
  // Snapshot of the post-Task-#1239 classifier output. Task #1237
  // documented the post-grief-fix surface; Task #1239 then closed the
  // remaining research / ethics / moderation routing gaps so the entire
  // grounded suite now lands on its declared `expectedRouteFamily` (with
  // the single exception of #10, which still falls back to the safe
  // advisory route — that IS its expectedRouteFamily, so the fallback is
  // a correct outcome rather than a routing miss). This snapshot exists
  // to lock in the precedence rule, the personal-advisory signals from
  // #1237, and the research / ethics signals added in #1239 so none of
  // them can silently regress one another.
  const OBSERVED: Record<number, string> = {
    1: "personal_advisory_reflection", // FIXED by Task #1237
    2: "research_analysis_evidence",   // FIXED by Task #1239 (was symbolic_creative_platform)
    3: "decision_ethics_tradeoff",     // FIXED by Task #1239 (was advisory fallback)
    4: "decision_ethics_tradeoff",     // FIXED by Task #1239 (was advisory fallback @ 0.24)
    5: "research_analysis_evidence",   // FIXED by Task #1239 (was symbolic_creative_platform)
    6: "research_analysis_evidence",   // FIXED by Task #1239 (was advisory fallback)
    7: "personal_advisory_reflection", // FIXED bonus by Task #1237 (was symbolic)
    8: "research_analysis_evidence",   // FIXED by Task #1239 (was symbolic_creative_platform)
    9: "research_analysis_evidence",   // FIXED by Task #1239 (was advisory fallback)
    10: "personal_advisory_reflection", // safe fallback — fixture intent already advisory
    // Task #1772 expansion — prompts 11–35 added to the fixture
    11: "personal_advisory_reflection", // career promotion — personal signals dominate
    12: "personal_advisory_reflection", // estate/bereavement — bereavement override
    13: "personal_advisory_reflection", // consumer phone — consumer product override
    14: "personal_advisory_reflection", // relationship/partner decision
    15: "personal_advisory_reflection", // personal health decision
    16: "personal_advisory_reflection", // relocation — my life/family signals
    17: "personal_advisory_reflection", // consumer appliance — consumer product override
    18: "decision_ethics_tradeoff",     // business build-vs-buy
    19: "decision_ethics_tradeoff",     // layoff ethics
    20: "decision_ethics_tradeoff",     // environmental vs economic obligations
    21: "decision_ethics_tradeoff",     // data privacy ethics decision
    22: "decision_ethics_tradeoff",     // algorithmic hiring bias ethics
    23: "research_analysis_evidence",   // gut microbiome research
    24: "research_analysis_evidence",   // climate science evidence
    25: "research_analysis_evidence",   // melatonin/sleep research
    26: "research_analysis_evidence",   // exercise and mental health research
    27: "research_analysis_evidence",   // economic inequality empirical evidence
    28: "research_analysis_evidence",   // vaccine efficacy epidemiology
    29: "symbolic_creative_platform",   // Pink Floyd album symbolism
    30: "symbolic_creative_platform",   // The Road novel literary themes
    31: "symbolic_creative_platform",   // 2001: A Space Odyssey film symbolism
    32: "symbolic_creative_platform",   // T.S. Eliot poetry symbolism
    33: "diagnostic_software_architecture", // PostgreSQL performance regression
    34: "diagnostic_software_architecture", // API gateway latency spikes
    35: "diagnostic_software_architecture", // Node.js memory leak
  };

  for (const p of GROUNDED_PROMPTS) {
    it(`prompt ${p.idx} → ${OBSERVED[p.idx]}`, () => {
      const result = classifyRouteFamily(p.body);
      expect(result.routeFamily).toBe(OBSERVED[p.idx]);
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// Task #1239 — every grounded prompt lands on its declared
// expectedRouteFamily (with #10 as a documented safe-fallback exception)
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1239 — grounded suite reaches its expectedRouteFamily", () => {
  // The 10-prompt sweep is the canonical acceptance criterion for the
  // task. Every prompt's classifier output must match the fixture's
  // `expectedRouteFamily`. Prompt #10 is intentionally a safe-fallback
  // case — it still resolves to its expected `personal_advisory_reflection`
  // family via the fallback path even though no signal clears the 0.25
  // confidence threshold, so the soft assertion still passes.
  for (const p of GROUNDED_PROMPTS) {
    it(`prompt ${p.idx} routes to expectedRouteFamily=${p.expectedRouteFamily}`, () => {
      const result = classifyRouteFamily(p.body);
      expect(result.routeFamily).toBe(p.expectedRouteFamily);
    });
  }

  it("all non-fallback prompts (excluding #10) clear the confidence threshold", () => {
    for (const p of GROUNDED_PROMPTS) {
      if (p.idx === 10) continue; // documented safe-fallback exception
      const result = classifyRouteFamily(p.body);
      expect(result.fallbackUsed, `prompt #${p.idx} should not fall back`).toBe(false);
      expect(
        result.confidenceScore,
        `prompt #${p.idx} should clear confidence threshold ${ROUTE_FAMILY_CONFIDENCE_THRESHOLD}`,
      ).toBeGreaterThanOrEqual(ROUTE_FAMILY_CONFIDENCE_THRESHOLD);
    }
  });

  it("regression guard — prompt #1 (personal-advisory) is unaffected by Task #1239 research/ethics signals", () => {
    const p1 = GROUNDED_PROMPTS.find(p => p.idx === 1)!;
    const result = classifyRouteFamily(p1.body);
    expect(result.routeFamily).toBe("personal_advisory_reflection");
    expect(result.fallbackUsed).toBe(false);
    expect(result.confidenceScore).toBeGreaterThanOrEqual(ROUTE_FAMILY_CONFIDENCE_THRESHOLD);
  });

  it("regression guard — prompt #7 (personal-advisory) is unaffected by Task #1239 research/ethics signals", () => {
    const p7 = GROUNDED_PROMPTS.find(p => p.idx === 7)!;
    const result = classifyRouteFamily(p7.body);
    expect(result.routeFamily).toBe("personal_advisory_reflection");
    expect(result.fallbackUsed).toBe(false);
    expect(result.confidenceScore).toBeGreaterThanOrEqual(ROUTE_FAMILY_CONFIDENCE_THRESHOLD);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 3. selectAndBuildSynthesisPrompt prefers lockedRouteFamily over routeProfile
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1237 — synthesis dispatcher prefers lockedRouteFamily", () => {
  function makeInput(p: GroundedPrompt, overrides: Partial<SynthesisInput> = {}): SynthesisInput {
    return {
      originalUserInput: p.body,
      phaseOutputs: [
        { phaseId: "phase_2_perspective", output: "exploring perspectives substantively for the prompt with multiple frames considered." },
        { phaseId: "phase_5_conclusion",  output: "tentative conclusion supported by the analytical chain above." },
      ],
      standardOutput: "",
      routeProfile: "psych", // legacy execution-tier id (NOT a route family)
      integrityScore: 0.85,
      totalRetries: 0,
      completionStatus: "complete",
      phaseCount: 7,
      ...overrides,
    };
  }

  it("dispatches to personal_advisory_reflection builder when lockedRouteFamily is set, even though routeProfile is 'psych'", () => {
    const built = selectAndBuildSynthesisPrompt(
      makeInput(GROUNDED_PROMPTS[0], {
        routeProfile: "psych",
        lockedRouteFamily: "personal_advisory_reflection",
      }),
    );
    expect(built).toMatch(/PERSONAL ADVISORY & REFLECTION/);
  });

  it("dispatches to research_analysis_evidence builder when lockedRouteFamily is set, even though routeProfile is 'full'", () => {
    const built = selectAndBuildSynthesisPrompt(
      makeInput(GROUNDED_PROMPTS[1], {
        routeProfile: "full",
        lockedRouteFamily: "research_analysis_evidence",
      }),
    );
    expect(built).toMatch(/RESEARCH & EVIDENCE ANALYSIS/);
  });

  it("dispatches to decision_ethics_tradeoff builder when lockedRouteFamily is set, even though routeProfile is 'creative'", () => {
    const built = selectAndBuildSynthesisPrompt(
      makeInput(GROUNDED_PROMPTS[2], {
        routeProfile: "creative",
        lockedRouteFamily: "decision_ethics_tradeoff",
      }),
    );
    expect(built).toMatch(/DECISION & ETHICS TRADEOFF/);
  });

  it("falls back to routeProfile when lockedRouteFamily is null / unmapped", () => {
    const built = selectAndBuildSynthesisPrompt(
      makeInput(GROUNDED_PROMPTS[0], {
        routeProfile: "personal_advisory_reflection",
        lockedRouteFamily: null,
      }),
    );
    expect(built).toMatch(/PERSONAL ADVISORY & REFLECTION/);
  });

  it("falls back to generic builder when neither lockedRouteFamily nor routeProfile match a registered builder", () => {
    const built = selectAndBuildSynthesisPrompt(
      makeInput(GROUNDED_PROMPTS[0], {
        routeProfile: "psych",
        lockedRouteFamily: "symbolic_creative_platform", // not in the dispatch set
      }),
    );
    expect(built).not.toMatch(/PERSONAL ADVISORY & REFLECTION/);
    expect(built).not.toMatch(/DECISION & ETHICS TRADEOFF/);
    expect(built).not.toMatch(/RESEARCH & EVIDENCE ANALYSIS/);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 4. Validator recognizes the canonical-shell section headers as markers
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1237 — validator recognizes canonical-shell section markers", () => {
  const griefPrompt = GROUNDED_PROMPTS.find(p => p.idx === 1)!;

  it("a candidate using only canonical-shell headers (no natural-prose markers) still passes the structural check", () => {
    // Candidate uses ONLY the canonical-shell section headers as the
    // reasoning / uncertainty / payoff signals — no `because`, no
    // `however`, no `recommend`. This is exactly the shape produced
    // by the route-aware builders and must not be flagged. The headers
    // are emitted on their own lines (as the canonical shell template
    // requires) so the start-of-line `^` anchors fire.
    const candidate = [
      "The painting reads as a held silence: the lone figure with a slouched",
      "posture, the muted palette, and the small window of light behind them",
      "produce a moment of being met by grief rather than fighting it.",
      "",
      "WHAT MATTERS MOST",
      "The composition implies a person letting the room hold them.",
      "",
      "WHERE THIS GETS UNSTABLE",
      "Another viewer might read the framing as resigned.",
      "",
      "WHEN THE ANSWER CHANGES",
      "This would shift if the figure were posed defiantly.",
      "",
      "BOTTOM LINE",
      "The piece offers permission for someone processing grief.",
    ].join("\n");
    const verdict = validateSynthesisCandidate({
      originalUserInput: griefPrompt.body,
      candidate,
      routeFamily: "personal_advisory_reflection",
    });
    expect(verdict.pass).toBe(true);
    expect(verdict.failureClass).toBeNull();
  });
});

describe("Task #1237 — validator marker scoping (no double-counting)", () => {
  const griefPrompt = GROUNDED_PROMPTS.find(p => p.idx === 1)!;

  it("a candidate with WHAT MATTERS MOST (reasoning) but NO payoff signal still fails the structural check", () => {
    // Defensive lock: WHAT MATTERS MOST must NOT count for both
    // reasoning_links AND actionable_payoff. If it did, this candidate
    // (reasoning header + uncertainty + grounding, but no BOTTOM LINE
    // and no natural-prose payoff verb) would incorrectly pass.
    const candidate =
      "The painting shows a lone figure with a slouched posture in a dim room. " +
      "WHAT MATTERS MOST: the composition implies a person letting the room hold them. " +
      "WHERE THIS GETS UNSTABLE: another viewer might read the framing as resigned " +
      "rather than restful. Both readings are supported by the muted palette and the " +
      "small window of light at the figure's back.";
    const verdict = validateSynthesisCandidate({
      originalUserInput: griefPrompt.body,
      candidate,
      routeFamily: "personal_advisory_reflection",
    });
    expect(verdict.pass).toBe(false);
    expect(verdict.failureClass).toBe("structural_candidate_invalid");
    // Ensure failure is for missing payoff, not contamination.
    expect(verdict.failureDetail ?? "").not.toMatch(/route_contamination/);
  });

  it("recognizes markdown-style ## Reasoning links / ## Uncertainty boundary / ## Usable takeaway headings", () => {
    const candidate =
      "The painting reads as a held silence. The slouched figure and muted palette " +
      "point toward someone being met by grief rather than fighting it.\n\n" +
      "## Reasoning links\nThe composition implies a person letting the room hold them.\n\n" +
      "## Uncertainty boundary\nAnother viewer may read the framing as resigned.\n\n" +
      "## Usable takeaway\nSomeone in early grief may recognize their own posture in the figure.";
    const verdict = validateSynthesisCandidate({
      originalUserInput: griefPrompt.body,
      candidate,
      routeFamily: "personal_advisory_reflection",
    });
    expect(verdict.pass).toBe(true);
    expect(verdict.failureClass).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 5. personal_advisory_reflection route-contamination guard
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1237 — personal_advisory_reflection route-contamination guard", () => {
  const griefPrompt = GROUNDED_PROMPTS.find(p => p.idx === 1)!;

  function contaminatedAdvisoryCandidate(): string {
    return (
      "The painting reads as a held silence: the lone figure with a slouched " +
      "posture, the muted palette, and the small window of light behind them " +
      "suggest a moment of being met by grief rather than fighting it. This " +
      "implies a person not asking to be rescued. The takeaway is one reading. " +
      // Contaminating headers from symbolic_creative / commerce route:
      "Compliance Review: the artwork is compliant with platform standards. " +
      "Tag Reporting: tags include grief, painting, solitude. " +
      "Bundle Construction: pair with similar pieces for thematic discovery."
    );
  }

  function cleanAdvisoryCandidate(): string {
    return (
      "The painting reads as a held silence: the lone figure with a slouched " +
      "posture, the muted palette, and the small window of light behind them " +
      "suggest a moment of being met by grief rather than fighting it. This " +
      "implies a person who is not asking to be rescued. However, another " +
      "viewer might read it as resigned rather than restful. The takeaway: " +
      "grief can be sat with, and someone in that state may recognize their " +
      "own posture in it."
    );
  }

  it("flags structural_candidate_invalid + route_contamination detail when banned section headers appear", () => {
    const verdict = validateSynthesisCandidate({
      originalUserInput: griefPrompt.body,
      candidate: contaminatedAdvisoryCandidate(),
      routeFamily: "personal_advisory_reflection",
    });
    expect(verdict.pass).toBe(false);
    expect(verdict.failureClass).toBe("structural_candidate_invalid");
    expect(verdict.failureDetail ?? "").toMatch(/route_contamination/);
    expect(verdict.failureDetail ?? "").toMatch(/Compliance Review|Tag Reporting|Bundle Construction/);
  });

  it("a clean personal-advisory candidate passes the contamination guard", () => {
    const verdict = validateSynthesisCandidate({
      originalUserInput: griefPrompt.body,
      candidate: cleanAdvisoryCandidate(),
      routeFamily: "personal_advisory_reflection",
    });
    expect(verdict.pass).toBe(true);
    expect(verdict.failureClass).toBeNull();
  });

  it("flags Stakeholder Feedback / Deliverables Verified / Acceptance Criteria as contamination", () => {
    const candidate =
      "The painting reads as a held silence with a slouched figure in a dim room. " +
      "This implies a person letting the room hold them.\n\n" +
      "Stakeholder Feedback: reviewers approved the framing.\n" +
      "Deliverables Verified: all sections present.\n" +
      "Acceptance Criteria: ship.";
    const verdict = validateSynthesisCandidate({
      originalUserInput: griefPrompt.body,
      candidate,
      routeFamily: "personal_advisory_reflection",
    });
    expect(verdict.pass).toBe(false);
    expect(verdict.failureClass).toBe("structural_candidate_invalid");
    expect(verdict.failureDetail ?? "").toMatch(/route_contamination/);
    expect(verdict.failureDetail ?? "").toMatch(/Stakeholder|Deliverables|Acceptance/i);
  });

  it("flags Recommended Songs / Suggested Tracks as contamination when used as section headers", () => {
    const candidate =
      "The painting reads as a held silence with a slouched figure in a dim room. " +
      "This implies a person letting the room hold them.\n\n" +
      "## Recommended Songs\n- Track A\n- Track B\n\n" +
      "## Suggested Tracks\n- More music";
    const verdict = validateSynthesisCandidate({
      originalUserInput: griefPrompt.body,
      candidate,
      routeFamily: "personal_advisory_reflection",
    });
    expect(verdict.pass).toBe(false);
    expect(verdict.failureClass).toBe("structural_candidate_invalid");
    expect(verdict.failureDetail ?? "").toMatch(/route_contamination/);
  });

  it("does NOT flag the words 'song' / 'playlist' / 'album' when they appear inline (not as section headers)", () => {
    const candidate =
      "The painting reads as a held silence — the kind of stillness one might find " +
      "in a quiet song or a slow playlist played alone. The slouched figure and the " +
      "muted palette suggest a person who is not asking to be rescued. Because the " +
      "small window of light is behind them, this implies they are letting the room " +
      "hold them rather than reaching for the light. However, another viewer might " +
      "read it as resignation. The takeaway: someone in early grief may recognize " +
      "their own posture here.";
    const verdict = validateSynthesisCandidate({
      originalUserInput: griefPrompt.body,
      candidate,
      routeFamily: "personal_advisory_reflection",
    });
    expect(verdict.pass).toBe(true);
    expect(verdict.failureClass).toBeNull();
  });

  it("contamination guard does NOT fire for other route families (e.g. symbolic_creative)", () => {
    // The same banned headers in a symbolic_creative_platform route are
    // legitimate — the guard is scoped to personal_advisory_reflection.
    const verdict = validateSynthesisCandidate({
      originalUserInput: griefPrompt.body,
      candidate: contaminatedAdvisoryCandidate(),
      routeFamily: "symbolic_creative_platform",
    });
    // It may still fail the structural check on other grounds, but if it
    // fails, the detail must NOT mention route_contamination.
    if (!verdict.pass && verdict.failureClass === "structural_candidate_invalid") {
      expect(verdict.failureDetail ?? "").not.toMatch(/route_contamination/);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 6. End-to-end: applySynthesisCandidateContract honours lockedRouteFamily
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1237 — applySynthesisCandidateContract uses lockedRouteFamily for validator routing", () => {
  function makeBaseResult(candidate: string): SynthesisResult {
    return {
      synthesizedOutput: candidate,
      tokenUsage: { prompt: 1000, completion: 500 },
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
    };
  }

  const griefPrompt = GROUNDED_PROMPTS.find(p => p.idx === 1)!;

  it("contaminated body is flagged when lockedRouteFamily=personal_advisory_reflection and routeProfile='psych'", () => {
    const candidate =
      "The painting reads as a held silence with a slouched figure in a dim " +
      "room. This implies a person letting the room hold them. " +
      "Compliance Review: tag reporting indicates the artwork is compliant. " +
      "Bundle Construction: pair with similar pieces. " +
      "However, another viewer might read it differently. The takeaway is one reading.";
    const out = applySynthesisCandidateContract(makeBaseResult(candidate), {
      originalUserInput: griefPrompt.body,
      phaseOutputs: [],
      standardOutput: "",
      routeProfile: "psych",
      lockedRouteFamily: "personal_advisory_reflection",
      integrityScore: 0.85,
      totalRetries: 0,
      completionStatus: "complete",
      phaseCount: 7,
    });
    expect(out.synthesisFailureClass).toBe("structural_candidate_invalid");
    expect(out.synthesisFailureDetail ?? "").toMatch(/route_contamination/);
  });

  it("realistic canonical-shell personal_advisory candidate passes the full applySynthesisCandidateContract pipeline (publishable)", () => {
    // This is the in-process equivalent of the live-probe acceptance:
    // a realistic personal-advisory candidate body shaped like what the
    // route-aware builder will guide the model to produce, fed through
    // the actual production `applySynthesisCandidateContract` pipeline
    // with `lockedRouteFamily=personal_advisory_reflection` and the
    // legacy-tier `routeProfile="psych"` (the case that previously
    // bypassed the route-aware validator routing). Asserts:
    //   - synthesisFailureClass === null  (no failure to resolve)
    //   - synthesisFailureReason === null
    //   - qualityPass / synthesizedOutput unchanged from input
    // This proves the full validator/route pipeline accepts the
    // route-aware builder's canonical-shell output even when no
    // natural-prose markers happen to be present.
    const candidate = [
      "The painting reads as a held silence rather than a dramatic statement of grief.",
      "The lone figure with the slouched posture, the muted palette, and the small",
      "window of light at their back combine to suggest someone who is not asking",
      "to be rescued or comforted — they are letting the room hold them while a",
      "loss settles in.",
      "",
      "WHAT MATTERS MOST: for someone processing grief, the picture is doing two",
      "things at once. It refuses to perform tragedy (no tears, no upturned face),",
      "and it refuses to perform recovery (no reaching toward the light). That",
      "double refusal is the emotional content — the figure is being met where they",
      "are, by an environment that does not require them to feel a particular way.",
      "",
      "WHERE THIS GETS UNSTABLE: another viewer could read the same composition as",
      "resignation rather than rest. The slouched posture and the muted palette",
      "support both readings. Whether the small window functions as quiet hope or",
      "as an unreachable distance depends on what the viewer brings to it.",
      "",
      "WHEN THE ANSWER CHANGES: this would shift if the figure were posed",
      "defiantly toward the window, or if the palette warmed sharply at the edges.",
      "Either change would push the image from being-with-grief into either",
      "fighting-it or already-past-it.",
      "",
      "BOTTOM LINE: someone in early grief may recognize their own posture in the",
      "figure — not because the painting tells them what to feel, but because it",
      "shows the room making space for them while they feel it.",
    ].join("\n");

    const out = applySynthesisCandidateContract(makeBaseResult(candidate), {
      originalUserInput: griefPrompt.body,
      phaseOutputs: [
        { phaseId: "phase_2_perspective", output: "Multiple framings of the painting considered: held silence, resignation, refusal-to-perform, etc." },
        { phaseId: "phase_5_conclusion", output: "Tentative reading converges on a figure being met by the room rather than fighting grief." },
      ],
      standardOutput: "",
      routeProfile: "psych",
      lockedRouteFamily: "personal_advisory_reflection",
      integrityScore: 0.88,
      totalRetries: 0,
      completionStatus: "complete",
      phaseCount: 7,
    });
    expect(out.synthesisFailureClass).toBeNull();
    expect(out.synthesisFailureReason).toBeNull();
    expect(out.synthesizedOutput).toBe(candidate);
    expect(out.qualityPass).toBe(true);
  });

  it("counter-evidence: a 5,419-char essay-shaped body without canonical-shell markers still fails the validator (no weakening)", () => {
    // Reconstructs the failure mode of the original Task #1237 incident:
    // a long, prose-only essay that lacks every reasoning-link /
    // uncertainty-boundary / actionable-payoff marker. The fix MUST
    // continue to fail this candidate; if it passes, the validator
    // has been silently weakened.
    const flatProse = ("The painting evokes a quiet sadness in the muted light " +
      "and the curve of the figure. Many people who view it stand there for a long " +
      "while, uncertain whether to look at the figure or the window. The room is " +
      "small and the colors are dimmed, lending the scene a hush. ").repeat(50);
    expect(flatProse.length).toBeGreaterThan(5000);
    const out = applySynthesisCandidateContract(makeBaseResult(flatProse), {
      originalUserInput: griefPrompt.body,
      phaseOutputs: [],
      standardOutput: "",
      routeProfile: "psych",
      lockedRouteFamily: "personal_advisory_reflection",
      integrityScore: 0.85,
      totalRetries: 0,
      completionStatus: "complete",
      phaseCount: 7,
    });
    expect(out.synthesisFailureClass).toBe("structural_candidate_invalid");
    // Must NOT be route_contamination — it is genuine marker absence.
    expect(out.synthesisFailureDetail ?? "").not.toMatch(/route_contamination/);
  });
});
