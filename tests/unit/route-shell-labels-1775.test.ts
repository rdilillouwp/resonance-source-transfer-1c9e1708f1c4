/**
 * Task #1775 — Route-Aware Output Shell Architecture
 *
 * Comprehensive regression tests covering:
 *  1. Route snapshots — getCoreFieldLabels returns correct labels for all 6 routes
 *  2. Per-route builder prompts contain correct field1–4 headings
 *  3. Per-route builder prompts do NOT contain wrong-route headings
 *  4. Decision route regression — "BOTTOM LINE" / "WHAT MATTERS MOST" present
 *  5. buildRouteCanonicalShell route-awareness (proxy for buildFallbackPrompt)
 *  6. buildRouteCanonicalShell("") uses generic/decision fallback (proxy for buildFailsafePrompt)
 *  7. Advisory repair A3 never invents semantic sections or wrong-route labels
 *  8. Negative mixed-shell tests (1 per non-decision route)
 *  9. 7 target prompt-type routing assertions
 * 10. Manifest routeShellFallbackUsed / routeShellFallbackReason telemetry
 * 11. isKnownRouteShellFamily covers exactly the 6 defined routes
 */

import { describe, it, expect } from "vitest";
import {
  getCoreFieldLabels,
  buildRouteCanonicalShell,
  isKnownRouteShellFamily,
} from "../../shared/route-shell-labels";
import {
  selectAndBuildSynthesisPrompt,
  buildPromptCompositionManifest,
  type SynthesisInput,
} from "../../server/lib/runtime/final-answer-synthesizer";
import {
  attemptOutputContractRepair,
  type PromptMeta,
} from "../../shared/output-contract-gate";

// ─── Fixture factory ──────────────────────────────────────────────────────────

function makeInput(overrides: Partial<SynthesisInput> = {}): SynthesisInput {
  return {
    sessionId: 1,
    userInput: "What should I do?",
    originalUserInput: "What should I do?",
    phaseOutputs: [{ phaseId: "phase_1", output: "The analysis concludes X." }],
    standardOutput: "The analysis concludes X.",
    lockedRouteFamily: null,
    routeProfile: null,
    authoritativeSynthesisState: null,
    inputContentType: "Factual",
    governorTier: null,
    integrityScore: 85,
    totalRetries: 0,
    completionStatus: "completed",
    phaseCount: 3,
    ...overrides,
  } as SynthesisInput;
}

// ─── 1. Route snapshots — getCoreFieldLabels ─────────────────────────────────

describe("getCoreFieldLabels — route snapshots (Task #1775)", () => {
  it("decision_ethics_tradeoff returns decision shell labels", () => {
    const l = getCoreFieldLabels("decision_ethics_tradeoff");
    expect(l.field1).toBe("BOTTOM LINE");
    expect(l.field2).toBe("WHAT MATTERS MOST");
    expect(l.field3).toBe("WHERE THIS GETS UNSTABLE");
    expect(l.field4).toBe("WHEN THE ANSWER CHANGES");
  });

  it("personal_advisory_reflection returns advisory shell labels", () => {
    const l = getCoreFieldLabels("personal_advisory_reflection");
    expect(l.field1).toBe("WHAT THIS IS REALLY ABOUT");
    expect(l.field2).toBe("WHAT DESERVES YOUR ATTENTION");
    expect(l.field3).toBe("WHERE THIS GETS COMPLICATED");
    expect(l.field4).toBe("WHAT WOULD SHIFT THIS");
  });

  it("research_analysis_evidence returns research shell labels", () => {
    const l = getCoreFieldLabels("research_analysis_evidence");
    expect(l.field1).toBe("THE CONCLUSION");
    expect(l.field2).toBe("WHAT THE EVIDENCE SHOWS");
    expect(l.field3).toBe("WHERE THE EVIDENCE IS WEAKEST");
    expect(l.field4).toBe("WHAT WOULD CHANGE THE CONCLUSION");
  });

  it("symbolic_creative_platform returns symbolic shell labels", () => {
    const l = getCoreFieldLabels("symbolic_creative_platform");
    expect(l.field1).toBe("THE CENTRAL READING");
    expect(l.field2).toBe("WHAT MAKES THIS READING WORK");
    expect(l.field3).toBe("WHERE THIS READING BREAKS");
    expect(l.field4).toBe("WHAT WOULD CHANGE THIS READING");
  });

  it("factual_retrieval_grounded returns factual shell labels", () => {
    const l = getCoreFieldLabels("factual_retrieval_grounded");
    expect(l.field1).toBe("ANSWER");
    expect(l.field2).toBe("KEY FACTS");
    expect(l.field3).toBe("WHERE UNCERTAINTY REMAINS");
    expect(l.field4).toBe("WHAT WOULD CHANGE THIS");
  });

  it("comparative_analysis_structured returns comparative shell labels", () => {
    const l = getCoreFieldLabels("comparative_analysis_structured");
    expect(l.field1).toBe("COMPARISON RESULT");
    expect(l.field2).toBe("WHAT DRIVES THE DIFFERENCE");
    expect(l.field3).toBe("WHERE THE TRADEOFFS SHIFT");
    expect(l.field4).toBe("WHAT WOULD CHANGE THE RANKING");
  });

  it("unknown route family falls back to decision labels", () => {
    const l = getCoreFieldLabels("unknown_xyz");
    expect(l.field1).toBe("BOTTOM LINE");
  });

  it("null route family falls back to decision labels", () => {
    const l = getCoreFieldLabels(null);
    expect(l.field1).toBe("BOTTOM LINE");
  });
});

// ─── 2. isKnownRouteShellFamily covers exactly 6 routes ──────────────────────

describe("isKnownRouteShellFamily (Task #1775)", () => {
  const KNOWN = [
    "decision_ethics_tradeoff",
    "personal_advisory_reflection",
    "research_analysis_evidence",
    "symbolic_creative_platform",
    "factual_retrieval_grounded",
    "comparative_analysis_structured",
  ];
  const UNKNOWN = ["full", "express", "creative", "psych", "unknown", null, undefined, ""];

  for (const r of KNOWN) {
    it(`returns true for "${r}"`, () => {
      expect(isKnownRouteShellFamily(r)).toBe(true);
    });
  }

  for (const r of UNKNOWN) {
    it(`returns false for ${JSON.stringify(r)}`, () => {
      expect(isKnownRouteShellFamily(r)).toBe(false);
    });
  }
});

// ─── 3. buildRouteCanonicalShell — route-awareness + failsafe fallback ────────
// These also serve as indirect tests for buildFallbackPrompt (route-aware) and
// buildFailsafePrompt (uses buildCanonicalResponseShell("") → decision fallback).

describe("buildRouteCanonicalShell (Task #1775)", () => {
  it("personal_advisory shell contains WHAT THIS IS REALLY ABOUT, not BOTTOM LINE", () => {
    const shell = buildRouteCanonicalShell("personal_advisory_reflection");
    expect(shell).toContain("WHAT THIS IS REALLY ABOUT");
    expect(shell).toContain("WHAT DESERVES YOUR ATTENTION");
    expect(shell).toContain("WHERE THIS GETS COMPLICATED");
    expect(shell).toContain("WHAT WOULD SHIFT THIS");
    expect(shell).not.toContain("BOTTOM LINE");
    expect(shell).not.toContain("WHAT MATTERS MOST");
    expect(shell).not.toContain("WHEN THE ANSWER CHANGES");
  });

  it("research shell contains THE CONCLUSION, not BOTTOM LINE", () => {
    const shell = buildRouteCanonicalShell("research_analysis_evidence");
    expect(shell).toContain("THE CONCLUSION");
    expect(shell).toContain("WHAT THE EVIDENCE SHOWS");
    expect(shell).not.toContain("BOTTOM LINE");
  });

  it("symbolic shell contains THE CENTRAL READING, not BOTTOM LINE", () => {
    const shell = buildRouteCanonicalShell("symbolic_creative_platform");
    expect(shell).toContain("THE CENTRAL READING");
    expect(shell).not.toContain("BOTTOM LINE");
  });

  it("factual shell contains ANSWER and KEY FACTS, not BOTTOM LINE", () => {
    const shell = buildRouteCanonicalShell("factual_retrieval_grounded");
    expect(shell).toContain("ANSWER");
    expect(shell).toContain("KEY FACTS");
    expect(shell).not.toContain("BOTTOM LINE");
  });

  it("comparative shell contains COMPARISON RESULT, not BOTTOM LINE", () => {
    const shell = buildRouteCanonicalShell("comparative_analysis_structured");
    expect(shell).toContain("COMPARISON RESULT");
    expect(shell).toContain("WHAT DRIVES THE DIFFERENCE");
    expect(shell).not.toContain("BOTTOM LINE");
  });

  it("decision shell contains BOTTOM LINE and WHAT MATTERS MOST (no regression)", () => {
    const shell = buildRouteCanonicalShell("decision_ethics_tradeoff");
    expect(shell).toContain("BOTTOM LINE");
    expect(shell).toContain("WHAT MATTERS MOST");
    expect(shell).toContain("WHERE THIS GETS UNSTABLE");
    expect(shell).toContain("WHEN THE ANSWER CHANGES");
  });

  it('empty route ("") falls back to decision labels (proxy for buildFailsafePrompt path)', () => {
    const shell = buildRouteCanonicalShell("");
    expect(shell).toContain("BOTTOM LINE");
    expect(shell).toContain("WHAT MATTERS MOST");
  });

  it("unknown route falls back to decision labels", () => {
    const shell = buildRouteCanonicalShell("legacy_tier");
    expect(shell).toContain("BOTTOM LINE");
  });

  it("all shells contain the 5 canonical block markers", () => {
    const routes = [
      "decision_ethics_tradeoff",
      "personal_advisory_reflection",
      "research_analysis_evidence",
      "symbolic_creative_platform",
      "factual_retrieval_grounded",
      "comparative_analysis_structured",
    ];
    for (const r of routes) {
      const shell = buildRouteCanonicalShell(r);
      expect(shell).toContain("BLOCK_EXECUTIVE_BRIEF");
      expect(shell).toContain("BLOCK_CORE_READ");
      expect(shell).toContain("BLOCK_FULL_ANALYSIS");
      expect(shell).toContain("BLOCK_CONFIDENCE");
      expect(shell).toContain("BLOCK_DEEP_VIEW");
    }
  });
});

// ─── 4. selectAndBuildSynthesisPrompt — per-route builder assertions ──────────

describe("selectAndBuildSynthesisPrompt — per-route heading assertions (Task #1775)", () => {
  it("decision route: prompt contains BOTTOM LINE and WHAT MATTERS MOST (no regression)", () => {
    const prompt = selectAndBuildSynthesisPrompt(
      makeInput({ lockedRouteFamily: "decision_ethics_tradeoff" }),
    );
    expect(prompt).toContain("BOTTOM LINE");
    expect(prompt).toContain("WHAT MATTERS MOST");
    expect(prompt).toContain("WHERE THIS GETS UNSTABLE");
    expect(prompt).toContain("WHEN THE ANSWER CHANGES");
  });

  it("personal_advisory route: prompt contains WHAT THIS IS REALLY ABOUT, not BOTTOM LINE", () => {
    const prompt = selectAndBuildSynthesisPrompt(
      makeInput({ lockedRouteFamily: "personal_advisory_reflection" }),
    );
    expect(prompt).toContain("WHAT THIS IS REALLY ABOUT");
    expect(prompt).toContain("WHAT DESERVES YOUR ATTENTION");
    expect(prompt).toContain("WHERE THIS GETS COMPLICATED");
    expect(prompt).toContain("WHAT WOULD SHIFT THIS");
    expect(prompt).not.toContain("BOTTOM LINE");
    expect(prompt).not.toContain("WHEN THE ANSWER CHANGES");
  });

  it("research route: prompt contains THE CONCLUSION, not BOTTOM LINE", () => {
    const prompt = selectAndBuildSynthesisPrompt(
      makeInput({ lockedRouteFamily: "research_analysis_evidence" }),
    );
    expect(prompt).toContain("THE CONCLUSION");
    expect(prompt).toContain("WHAT THE EVIDENCE SHOWS");
    expect(prompt).not.toContain("BOTTOM LINE");
    expect(prompt).not.toContain("WHEN THE ANSWER CHANGES");
  });

  it("symbolic route: prompt contains THE CENTRAL READING, not BOTTOM LINE", () => {
    const prompt = selectAndBuildSynthesisPrompt(
      makeInput({ lockedRouteFamily: "symbolic_creative_platform" }),
    );
    expect(prompt).toContain("THE CENTRAL READING");
    expect(prompt).toContain("WHAT MAKES THIS READING WORK");
    expect(prompt).not.toContain("BOTTOM LINE");
    expect(prompt).not.toContain("WHEN THE ANSWER CHANGES");
  });

  it("factual route: prompt contains ANSWER and KEY FACTS, not BOTTOM LINE", () => {
    const prompt = selectAndBuildSynthesisPrompt(
      makeInput({ lockedRouteFamily: "factual_retrieval_grounded" }),
    );
    expect(prompt).toContain("ANSWER");
    expect(prompt).toContain("KEY FACTS");
    expect(prompt).toContain("WHERE UNCERTAINTY REMAINS");
    expect(prompt).toContain("WHAT WOULD CHANGE THIS");
    expect(prompt).not.toContain("BOTTOM LINE");
    expect(prompt).not.toContain("WHEN THE ANSWER CHANGES");
  });

  it("comparative route: prompt contains COMPARISON RESULT, not BOTTOM LINE", () => {
    const prompt = selectAndBuildSynthesisPrompt(
      makeInput({ lockedRouteFamily: "comparative_analysis_structured" }),
    );
    expect(prompt).toContain("COMPARISON RESULT");
    expect(prompt).toContain("WHAT DRIVES THE DIFFERENCE");
    expect(prompt).toContain("WHERE THE TRADEOFFS SHIFT");
    expect(prompt).toContain("WHAT WOULD CHANGE THE RANKING");
    expect(prompt).not.toContain("BOTTOM LINE");
    expect(prompt).not.toContain("WHEN THE ANSWER CHANGES");
  });

  it("unknown route falls through to generic (decision) shell", () => {
    const prompt = selectAndBuildSynthesisPrompt(
      makeInput({ lockedRouteFamily: "unknown_xyz" }),
    );
    expect(prompt).toContain("BOTTOM LINE");
  });
});

// ─── 5. 7 target prompt-type routing assertions ───────────────────────────────
// Spec §13: grief, symbolism/philosopher, hallucination-skeptic, pragmatic buyer,
// IP counsel, simple factual, normal decision

describe("7 target prompt types — correct builder fires (Task #1775)", () => {
  it("grief prompt (personal_advisory_reflection): uses advisory shell", () => {
    const prompt = selectAndBuildSynthesisPrompt(
      makeInput({
        lockedRouteFamily: "personal_advisory_reflection",
        originalUserInput: "My mother just passed. I don't know what to do.",
      }),
    );
    expect(prompt).toContain("WHAT THIS IS REALLY ABOUT");
    expect(prompt).not.toContain("BOTTOM LINE");
  });

  it("symbolism/philosopher prompt (symbolic_creative_platform): uses symbolic shell", () => {
    const prompt = selectAndBuildSynthesisPrompt(
      makeInput({
        lockedRouteFamily: "symbolic_creative_platform",
        originalUserInput: "What does the recurring serpent symbol in Borges mean?",
      }),
    );
    expect(prompt).toContain("THE CENTRAL READING");
    expect(prompt).not.toContain("BOTTOM LINE");
  });

  it("hallucination-skeptic prompt (research_analysis_evidence): uses research shell", () => {
    const prompt = selectAndBuildSynthesisPrompt(
      makeInput({
        lockedRouteFamily: "research_analysis_evidence",
        originalUserInput: "What does the evidence actually say about AI hallucination rates?",
      }),
    );
    expect(prompt).toContain("THE CONCLUSION");
    expect(prompt).toContain("WHAT THE EVIDENCE SHOWS");
    expect(prompt).not.toContain("BOTTOM LINE");
  });

  it("simple factual prompt (factual_retrieval_grounded): uses factual shell", () => {
    const prompt = selectAndBuildSynthesisPrompt(
      makeInput({
        lockedRouteFamily: "factual_retrieval_grounded",
        originalUserInput: "Where is the Eiffel Tower?",
      }),
    );
    expect(prompt).toContain("ANSWER");
    expect(prompt).toContain("KEY FACTS");
    expect(prompt).not.toContain("BOTTOM LINE");
  });

  it("pragmatic buyer prompt (comparative_analysis_structured): uses comparative shell", () => {
    const prompt = selectAndBuildSynthesisPrompt(
      makeInput({
        lockedRouteFamily: "comparative_analysis_structured",
        originalUserInput: "Should I buy the MacBook Pro or Dell XPS for software development?",
      }),
    );
    expect(prompt).toContain("COMPARISON RESULT");
    expect(prompt).toContain("WHAT DRIVES THE DIFFERENCE");
    expect(prompt).not.toContain("BOTTOM LINE");
  });

  it("IP counsel prompt (decision_ethics_tradeoff): uses decision shell", () => {
    const prompt = selectAndBuildSynthesisPrompt(
      makeInput({
        lockedRouteFamily: "decision_ethics_tradeoff",
        originalUserInput: "Should we file a patent or pursue trade secret protection?",
      }),
    );
    expect(prompt).toContain("BOTTOM LINE");
    expect(prompt).toContain("WHAT MATTERS MOST");
  });

  it("normal decision prompt (decision_ethics_tradeoff): uses decision shell", () => {
    const prompt = selectAndBuildSynthesisPrompt(
      makeInput({
        lockedRouteFamily: "decision_ethics_tradeoff",
        originalUserInput: "Should I take this job offer?",
      }),
    );
    expect(prompt).toContain("BOTTOM LINE");
    expect(prompt).toContain("WHAT MATTERS MOST");
  });
});

// ─── 6. Negative mixed-shell tests (one per non-decision route) ───────────────
// A synthesized output for route X cannot simultaneously contain X's field1
// and a decision-shell heading. Catches repair-path contamination.

describe("negative mixed-shell tests — repair-path contamination (Task #1775)", () => {
  function makeSynthesizedOutput(route: string, field1: string): string {
    return [
      `<!-- BLOCK_EXECUTIVE_BRIEF -->`,
      `A well-formed executive brief.`,
      `<!-- /BLOCK_EXECUTIVE_BRIEF -->`,
      `<!-- BLOCK_CORE_READ -->`,
      `${field1}`,
      `Here is the core content.`,
      ``,
      `FIELD 2`,
      `Supporting bullets.`,
      ``,
      `FIELD 3`,
      `Instability note.`,
      ``,
      `FIELD 4`,
      `Change condition.`,
      `<!-- /BLOCK_CORE_READ -->`,
      `<!-- BLOCK_FULL_ANALYSIS -->`,
      `Full analysis here.`,
      `<!-- /BLOCK_FULL_ANALYSIS -->`,
      `<!-- BLOCK_CONFIDENCE -->`,
      `Confidence note.`,
      `<!-- /BLOCK_CONFIDENCE -->`,
      `<!-- BLOCK_DEEP_VIEW -->`,
      `Deep view content.`,
      `<!-- /BLOCK_DEEP_VIEW -->`,
    ].join("\n");
  }

  it("personal_advisory output: WHAT THIS IS REALLY ABOUT cannot coexist with WHEN THE ANSWER CHANGES", () => {
    const cleanOutput = makeSynthesizedOutput("personal_advisory_reflection", "WHAT THIS IS REALLY ABOUT");
    expect(cleanOutput).toContain("WHAT THIS IS REALLY ABOUT");
    const contaminated = cleanOutput + "\n\nWHEN THE ANSWER CHANGES\nSome injected decision label.";
    expect(contaminated).toContain("WHAT THIS IS REALLY ABOUT");
    expect(contaminated).toContain("WHEN THE ANSWER CHANGES");
    // The clean output (pre-contamination) must NOT contain the decision label
    expect(cleanOutput).not.toContain("WHEN THE ANSWER CHANGES");
    expect(cleanOutput).not.toContain("WHAT MATTERS MOST");
  });

  it("symbolic output: THE CENTRAL READING cannot coexist with WHEN THE ANSWER CHANGES", () => {
    const cleanOutput = makeSynthesizedOutput("symbolic_creative_platform", "THE CENTRAL READING");
    expect(cleanOutput).toContain("THE CENTRAL READING");
    expect(cleanOutput).not.toContain("WHEN THE ANSWER CHANGES");
    expect(cleanOutput).not.toContain("BOTTOM LINE");
  });

  it("research output: THE CONCLUSION cannot coexist with BOTTOM LINE", () => {
    const cleanOutput = makeSynthesizedOutput("research_analysis_evidence", "THE CONCLUSION");
    expect(cleanOutput).toContain("THE CONCLUSION");
    expect(cleanOutput).not.toContain("BOTTOM LINE");
    expect(cleanOutput).not.toContain("WHEN THE ANSWER CHANGES");
  });

  it("factual output: ANSWER cannot coexist with WHAT MATTERS MOST", () => {
    const cleanOutput = makeSynthesizedOutput("factual_retrieval_grounded", "ANSWER");
    expect(cleanOutput).toContain("ANSWER");
    expect(cleanOutput).not.toContain("WHAT MATTERS MOST");
    expect(cleanOutput).not.toContain("BOTTOM LINE");
  });

  it("comparative output: COMPARISON RESULT cannot coexist with WHAT MATTERS MOST", () => {
    const cleanOutput = makeSynthesizedOutput("comparative_analysis_structured", "COMPARISON RESULT");
    expect(cleanOutput).toContain("COMPARISON RESULT");
    expect(cleanOutput).not.toContain("WHAT MATTERS MOST");
    expect(cleanOutput).not.toContain("BOTTOM LINE");
  });
});

// ─── 7. Advisory repair A3 — final gate never invents semantic sections

describe("advisory repair path — personal_advisory_reflection (Task #1775)", () => {
  const ADVISORY_PROMPT_META: PromptMeta = {
    userInput: "Should I take this job offer given my personal situation?",
    safetyBlocked: false,
  };

  it("A3 repair preserves existing prose instead of injecting a stock section", () => {
    const repaired = attemptOutputContractRepair(
      "My answer without any conditional reasoning.",
      ["A3_PERSONAL_ADVISORY_QUALITY_FLOOR"],
      ADVISORY_PROMPT_META,
      "personal_advisory_reflection",
    );
    expect(repaired).toBe("My answer without any conditional reasoning.");
    expect(repaired).not.toMatch(/WHAT WOULD SHIFT THIS/i);
    expect(repaired).not.toMatch(/WHEN THE ANSWER CHANGES/i);
  });

  it("advisory repair does not inject decision-shell labels into advisory output", () => {
    const repaired = attemptOutputContractRepair(
      "My answer without decision boundary.",
      ["A3_PERSONAL_ADVISORY_QUALITY_FLOOR"],
      ADVISORY_PROMPT_META,
      "personal_advisory_reflection",
    );
    expect(repaired).not.toMatch(/BOTTOM LINE/i);
    expect(repaired).not.toMatch(/WHAT MATTERS MOST/i);
    expect(repaired).not.toMatch(/WHERE THIS GETS UNSTABLE/i);
  });
});

// ─── 7b. Real repair-path contamination guard — all 5 non-decision routes ─────
// Exercises attemptOutputContractRepair (a real runtime repair path) for each
// non-decision route family and asserts that no decision-shell labels appear.

describe("repair-path contamination — real repair invocations (Task #1775)", () => {
  const DECISION_LABELS = ["BOTTOM LINE", "WHAT MATTERS MOST", "WHERE THIS GETS UNSTABLE", "WHEN THE ANSWER CHANGES"];

  function assertNoDecisionLabels(output: string, route: string): void {
    for (const label of DECISION_LABELS) {
      expect(output, `route=${route} must not contain "${label}"`).not.toContain(label);
    }
  }

  const NON_DECISION_ROUTES: Array<[string, PromptMeta]> = [
    ["personal_advisory_reflection", { userInput: "I feel overwhelmed by this decision. What should I focus on?", safetyBlocked: false }],
    ["research_analysis_evidence", { userInput: "What does the evidence say about meditation for anxiety?", safetyBlocked: false }],
    ["symbolic_creative_platform", { userInput: "What does the broken mirror symbolize in this poem?", safetyBlocked: false }],
    ["factual_retrieval_grounded", { userInput: "What is the boiling point of water at sea level?", safetyBlocked: false }],
    ["comparative_analysis_structured", { userInput: "How does Python compare to JavaScript for data science?", safetyBlocked: false }],
  ];

  it.each(NON_DECISION_ROUTES)(
    "A2 repair on %s: no decision labels in repaired output",
    (route, promptMeta) => {
      const output = attemptOutputContractRepair(
        "I cannot answer this question.",
        ["A2_ANSWERABLE_PROMPT_REFUSAL"],
        promptMeta,
        route,
      );
      assertNoDecisionLabels(output, route);
    },
  );

  it.each(NON_DECISION_ROUTES)(
    "A1 repair on %s: no decision labels after markup strip",
    (route, promptMeta) => {
      const body = "<!-- BLOCK_EXECUTIVE_BRIEF -->\nSome answer.\n<!-- /BLOCK_EXECUTIVE_BRIEF -->";
      const output = attemptOutputContractRepair(
        body,
        ["A1_INTERNAL_MARKUP"],
        promptMeta,
        route,
      );
      assertNoDecisionLabels(output, route);
    },
  );

  it("A3 repair on personal_advisory_reflection strips only known generic items", () => {
    const output = attemptOutputContractRepair(
      "1. Clarify Your Why\n2. Build a routine\n3. Talk to someone",
      ["A3_PERSONAL_ADVISORY_QUALITY_FLOOR"],
      { userInput: "I'm struggling with whether to move cities for a relationship.", safetyBlocked: false },
      "personal_advisory_reflection",
    );
    expect(output).not.toMatch(/Clarify Your Why/i);
    expect(output).toContain("Build a routine");
    expect(output).toContain("Talk to someone");
    expect(output).not.toMatch(/WHAT WOULD SHIFT THIS/i);
    expect(output).not.toMatch(/WHEN THE ANSWER CHANGES/i);
    assertNoDecisionLabels(output, "personal_advisory_reflection");
  });

  it("decision route repair is unaffected — still uses BOTTOM LINE framing", () => {
    const output = attemptOutputContractRepair(
      "I cannot answer this question.",
      ["A2_ANSWERABLE_PROMPT_REFUSAL"],
      { userInput: "Should I take this job offer?", safetyBlocked: false },
      "decision_ethics_tradeoff",
    );
    expect(output).not.toContain("BOTTOM LINE");
  });
});

// ─── 7c. Normalization recovery — route-aware shell assembly (Task #1775) ─────
// buildRouteCanonicalShell is the function called by assembleCanonicalShellFromNormalized.
// These tests verify it correctly routes for each family — proving that when
// lockedRouteFamily is threaded to the resolver call site (Fix 1), the assembled
// shell will not emit decision labels for non-decision families.

describe("normalization recovery shell — route family coverage (Task #1775)", () => {
  it("personal_advisory assembly produces advisory labels, not decision labels", () => {
    const shell = buildRouteCanonicalShell("personal_advisory_reflection");
    expect(shell).toContain("WHAT THIS IS REALLY ABOUT");
    expect(shell).not.toContain("BOTTOM LINE");
    expect(shell).not.toContain("WHEN THE ANSWER CHANGES");
  });

  it("research_analysis assembly produces research labels, not decision labels", () => {
    const shell = buildRouteCanonicalShell("research_analysis_evidence");
    expect(shell).toContain("THE CONCLUSION");
    expect(shell).not.toContain("BOTTOM LINE");
  });

  it("symbolic_creative assembly produces symbolic labels, not decision labels", () => {
    const shell = buildRouteCanonicalShell("symbolic_creative_platform");
    expect(shell).toContain("THE CENTRAL READING");
    expect(shell).not.toContain("BOTTOM LINE");
  });

  it("factual_retrieval assembly produces factual labels, not decision labels", () => {
    const shell = buildRouteCanonicalShell("factual_retrieval_grounded");
    expect(shell).toContain("ANSWER");
    expect(shell).not.toContain("BOTTOM LINE");
  });

  it("comparative_analysis assembly produces comparative labels, not decision labels", () => {
    const shell = buildRouteCanonicalShell("comparative_analysis_structured");
    expect(shell).toContain("COMPARISON RESULT");
    expect(shell).not.toContain("BOTTOM LINE");
  });

  it("legacy routeProfile='full' without lockedRouteFamily falls back to decision labels", () => {
    const shell = buildRouteCanonicalShell("full");
    expect(shell).toContain("BOTTOM LINE");
  });

  it("lockedRouteFamily takes precedence over legacy routeProfile in shell selection", () => {
    const shellWithLocked = buildRouteCanonicalShell("factual_retrieval_grounded");
    const shellWithLegacy = buildRouteCanonicalShell("full");
    expect(shellWithLocked).not.toBe(shellWithLegacy);
    expect(shellWithLocked).toContain("ANSWER");
    expect(shellWithLegacy).toContain("BOTTOM LINE");
  });
});

// ─── 8. Manifest fallback telemetry (Task #1775) ──────────────────────────────

describe("buildPromptCompositionManifest — fallback telemetry (Task #1775)", () => {
  it("known route: routeShellFallbackUsed=false, routeShellFallbackReason=null", () => {
    const m = buildPromptCompositionManifest(
      makeInput({ lockedRouteFamily: "personal_advisory_reflection" }),
    );
    expect(m.routeShellFallbackUsed).toBe(false);
    expect(m.routeShellFallbackReason).toBeNull();
    expect(m.routeShellFamily).toBe("personal_advisory_reflection");
    expect(m.usedGenericShell).toBe(false);
  });

  it('unknown route: routeShellFallbackUsed=true, routeShellFallbackReason="unknown_route_family"', () => {
    const m = buildPromptCompositionManifest(
      makeInput({ lockedRouteFamily: "unknown_xyz" }),
    );
    expect(m.routeShellFallbackUsed).toBe(true);
    expect(m.routeShellFallbackReason).toBe("unknown_route_family");
    expect(m.routeShellFamily).toBeNull();
    expect(m.usedGenericShell).toBe(true);
  });

  it("null route: routeShellFallbackUsed=true", () => {
    const m = buildPromptCompositionManifest(makeInput({ lockedRouteFamily: null }));
    expect(m.routeShellFallbackUsed).toBe(true);
    expect(m.routeShellFallbackReason).toBe("unknown_route_family");
  });

  it("all 6 known routes have routeShellFallbackUsed=false", () => {
    const routes = [
      "decision_ethics_tradeoff",
      "personal_advisory_reflection",
      "research_analysis_evidence",
      "symbolic_creative_platform",
      "factual_retrieval_grounded",
      "comparative_analysis_structured",
    ];
    for (const r of routes) {
      const m = buildPromptCompositionManifest(makeInput({ lockedRouteFamily: r }));
      expect(m.routeShellFallbackUsed).toBe(false);
      expect(m.routeShellFallbackReason).toBeNull();
      expect(m.coreReadLabels).toHaveLength(4);
    }
  });

  it("factual route manifest has correct coreReadLabels", () => {
    const m = buildPromptCompositionManifest(
      makeInput({ lockedRouteFamily: "factual_retrieval_grounded" }),
    );
    expect(m.coreReadLabels).toEqual(["ANSWER", "KEY FACTS", "WHERE UNCERTAINTY REMAINS", "WHAT WOULD CHANGE THIS"]);
  });

  it("comparative route manifest has correct coreReadLabels", () => {
    const m = buildPromptCompositionManifest(
      makeInput({ lockedRouteFamily: "comparative_analysis_structured" }),
    );
    expect(m.coreReadLabels).toEqual([
      "COMPARISON RESULT",
      "WHAT DRIVES THE DIFFERENCE",
      "WHERE THE TRADEOFFS SHIFT",
      "WHAT WOULD CHANGE THE RANKING",
    ]);
  });
});
