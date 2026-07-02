import { describe, it, expect } from "vitest";
import { buildSynthesisDirectionLock } from "../../server/lib/runtime/final-answer-synthesizer";
import type { AuthoritativeSynthesisState } from "../../server/lib/runtime/authoritative-synthesis-state";

function makeAss(
  governing: AuthoritativeSynthesisState["governing"]
): AuthoritativeSynthesisState {
  return {
    sessionId: 1,
    routeFamily: "decision_ethics_tradeoff",
    userQuestion: "Should I take the new job offer?",
    governing,
    evidence: {},
    synthesisAuthority: {
      governingSource: "decision_state",
      authorityLevel: "complete",
      advisoryCauses: [],
      cannotCertifyReasons: [],
    },
    domain: {
      voiceProfile: "general",
      forbiddenTone: [],
      requiredEmphasis: [],
    },
    support: {
      selectedPhaseExcerpts: [],
      excludedSignals: [],
    },
    symbolic: {
      symbols: [],
      emotionalFrame: null,
      toneCode: null,
      archetype: null,
      symbolicBasis: [],
    },
  } as unknown as AuthoritativeSynthesisState;
}

describe("Task #2245: buildSynthesisDirectionLock population gap", () => {
  it("returns empty string when no governing fields are populated at all", () => {
    const ass = makeAss({});
    expect(buildSynthesisDirectionLock(ass)).toBe("");
  });

  it("locks on finalDecision/recommendedAction when explicitly populated (unchanged behavior)", () => {
    const ass = makeAss({
      finalDecision: "Take the job",
      recommendedAction: "Negotiate start date",
    });
    const lock = buildSynthesisDirectionLock(ass);
    expect(lock).toContain("Established direction: Take the job");
    expect(lock).toContain("Recommended action: Negotiate start date");
    expect(lock).toContain("HARD REQUIREMENT: Maintain the above direction");
  });

  it("falls back to dominantConstraint when finalDecision/recommendedAction are absent (the fix)", () => {
    // This is the realistic case: extractStateDeltaFromPhaseOutput's regex header
    // extraction virtually never matches real phase output, so finalDecision and
    // recommendedAction are null, but dominantConstraint is reliably populated by
    // the Constraint Selection Engine for decision-route sessions.
    const ass = makeAss({
      dominantConstraint: "financial runway vs. career growth",
    });
    const lock = buildSynthesisDirectionLock(ass);
    expect(lock).not.toBe("");
    expect(lock).toContain("Dominant constraint: financial runway vs. career growth");
    expect(lock).toContain("HARD REQUIREMENT: The dominant constraint above is the governing force");
    // Must not fabricate an explicit decision/action that was never established.
    expect(lock).not.toContain("Established direction:");
    expect(lock).not.toContain("Recommended action:");
  });

  it("prefers the explicit-direction requirement wording when both signals are present", () => {
    const ass = makeAss({
      finalDecision: "Take the job",
      dominantConstraint: "financial runway vs. career growth",
    });
    const lock = buildSynthesisDirectionLock(ass);
    expect(lock).toContain("Established direction: Take the job");
    expect(lock).toContain("Dominant constraint: financial runway vs. career growth");
    expect(lock).toContain("HARD REQUIREMENT: Maintain the above direction");
    expect(lock).not.toContain("HARD REQUIREMENT: The dominant constraint above is the governing force");
  });
});
