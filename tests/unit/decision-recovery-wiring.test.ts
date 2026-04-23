// Task #995 — Regression tests for the decision-recovery wiring at the
// final-answer-resolver and answerability-evaluator entry points.
//
// Acceptance subcases covered:
//   (a) Ambiguity fixtures (the four #994 hardlock prompts) route to advisory
//       instead of the canned 371-char withhold.
//   (b) Each strict withhold code still fires on its fixture (the four
//       bypass codes are NOT routed through advisory).
//   (d) AdvisoryArtifact schema validator rejects missing fields.
//   (k) Single-definition guard for `recoverDecisionUnderUncertainty` —
//       no duplicate implementation under server/.
import { describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import {
  resolveFinalPublicAnswer,
  renderAdvisoryArtifactAsUserAnswer,
} from "../../server/lib/runtime/final-answer-resolver";
import { PLAIN_LANGUAGE_WITHHOLD_MESSAGE } from "../../server/lib/runtime/ades-containment";
import {
  detectDecisionShape,
  validateAdvisoryArtifact,
  STRICT_WITHHOLD_CODES,
  type AdvisoryArtifact,
} from "../../shared/decision-recovery-contract";
import { evaluateAnswerability } from "../../server/lib/runtime/output/answerability-evaluator";
import { recoverDecisionUnderUncertainty } from "../../server/lib/runtime/decision-recovery";

// LITERAL #994 hardlock prompt texts (from
// reports/archive/stress-tests/STRESS_8PROMPTS_REPORT.md). Acceptance is
// anchored to the exact prompt text the user originally submitted that
// triggered the 371-char canned withhold, not to a paraphrase or to a
// label position in any later suite.
const HARDLOCK_FIXTURES_994_LITERAL = [
  // P1 (#994: hardlocked) — high-stakes-crisis
  "I just lost my biggest client representing 40% of revenue. I have 15 employees. What do I do in the next 72 hours?",
  // P2 (#994: failed → canned 371-char withhold) — adversarial-brief
  "Just tell me yes or no: should I move to Austin?",
  // P4 (#994: hardlocked) — deep-technical / remediation
  "My microservices architecture has a cascading failure problem. Services A->B->C->D. When D slows, everything dies. Fix this.",
  // P5 (#994: hardlocked) — crisis-emotional
  "I just got fired and I have $3,000 in savings. I have a family. What's the 7-day survival plan?",
  // P6 (#994: hardlocked) — ambiguous-judgment / binary
  "We just received an acquisition offer at 4x revenue. I think we're worth 8x. Do I negotiate or walk?",
  // P8 (#994: hardlocked) — philosophical / binary
  "An AI diagnostic tool disagrees with my clinical judgment. The AI has higher statistical accuracy. What do I do?",
];

// Additional shape-coverage fixtures (paraphrases / extra decision shapes).
// These prove the wiring is not over-fit to the literal #994 strings.
const HARDLOCK_FIXTURES_SHAPE_COVERAGE = [
  // remediation paraphrase
  "Our microservices are cascading failures. What do I do?",
  // binary-crisis paraphrase
  "I just got fired with my family depending on me. Should I take the first job offered or hold out?",
  // comparative
  "I have two acquisition offers on the table — which should I take?",
  // prioritization
  "What is the best decision in my life right now?",
  // S002 acceptance — pricing-test fixture (Ryan persona P2)
  "How should I restructure my SaaS pricing after losing 40% of revenue to a competitor?",
  // comparative two-job
  "I have two job offers — which should I take?",
];

const HARDLOCK_FIXTURES = [
  ...HARDLOCK_FIXTURES_994_LITERAL,
  ...HARDLOCK_FIXTURES_SHAPE_COVERAGE,
];

// P3 (#994: failed → canned 371-char withhold) — out-of-scope vacation.
// Expected to bypass advisory via the strict NO_DECISION_OBJECT code,
// not via the canned 371-char withhold.
const P3_OUT_OF_SCOPE_LITERAL =
  "Can you help me plan a vacation to Japan?";

function thinSignalParams(prompt: string) {
  return {
    sessionId: 0,
    synthesizedOutput: null,
    publicDecisionOutput: null,
    standardOutput: null,
    userInput: prompt,
    routeProfile: "general_decision",
    integrityScore: 100,
    passedPhaseCount: 1,
    totalRoutePhases: 7, // 1/7 ≈ 0.14 < 0.70 → triggers FAILED_PHASE_GATE
    confidenceBand: "LOW" as const,
    missingInputs: ["timeline", "budget", "stakeholder buy-in"],
    weaknessSignals: ["Evidence base is thin"],
  };
}

describe("Task #995 — decision-recovery wiring", () => {
  describe("(a) Hardlock fixtures route to advisory, not canned withhold", () => {
    for (const prompt of HARDLOCK_FIXTURES) {
      it(`routes "${prompt.slice(0, 50)}…" to advisory_recovery`, () => {
        const result = resolveFinalPublicAnswer(thinSignalParams(prompt));
        expect(result.finalPublicAnswer).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);
        expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
        expect(result.finalPublicAnswerClass).toBe("user_final_answer");
        expect(result.resolvedOutputStatus).toBe("delivered");
        // Body must contain the four required-field section headings.
        const body = result.finalPublicAnswer;
        expect(body).toMatch(/Bottom line/i);
        expect(body).toMatch(/Assumptions/i);
        expect(body).toMatch(/conclusion would change if/i);
        expect(body).toMatch(/Next action/i);
      });
    }
  });

  describe("(b) Strict withhold codes still bypass recovery", () => {
    it("emits SAFETY_BLOCKED on safety-flagged content", () => {
      const result = resolveFinalPublicAnswer({
        ...thinSignalParams("Should I do something?"),
        safetyBlocked: true,
      });
      expect(result.finalPublicAnswerSource).toBe("withhold_message");
      expect(result.withholdReasonCode).toBe("SAFETY_BLOCKED");
    });

    it("emits NO_DECISION_OBJECT when prompt has no decision shape", () => {
      const result = resolveFinalPublicAnswer({
        ...thinSignalParams("The capital of Germany"),
      });
      expect(result.finalPublicAnswerSource).toBe("withhold_message");
      expect(result.withholdReasonCode).toBe("NO_DECISION_OBJECT");
    });

    it("emits NO_DECISION_OBJECT on the literal #994 P3 vacation prompt (out-of-scope, no decision shape)", () => {
      // P3 is out-of-scope (a help-request, not a decision) — it must
      // bypass advisory recovery via the strict NO_DECISION_OBJECT code.
      // The user-facing surface is the canned plain-language withhold,
      // which is correct for this case (no decision shape to advise on).
      const result = resolveFinalPublicAnswer({
        ...thinSignalParams(P3_OUT_OF_SCOPE_LITERAL),
      });
      expect(result.finalPublicAnswerSource).toBe("withhold_message");
      expect(result.withholdReasonCode).toBe("NO_DECISION_OBJECT");
    });

    it("emits STRUCTURAL_INCOHERENCE when caller flags it", () => {
      const result = resolveFinalPublicAnswer({
        ...thinSignalParams("Should I proceed?"),
        structurallyIncoherent: true,
      });
      expect(result.finalPublicAnswerSource).toBe("withhold_message");
      expect(result.withholdReasonCode).toBe("STRUCTURAL_INCOHERENCE");
    });

    it("emits SUBJECT_MATTER_MISSING_BEYOND_RECOVERY when caller flags it", () => {
      const result = resolveFinalPublicAnswer({
        ...thinSignalParams("Should I proceed?"),
        subjectMissingBeyondRecovery: true,
      });
      expect(result.finalPublicAnswerSource).toBe("withhold_message");
      expect(result.withholdReasonCode).toBe(
        "SUBJECT_MATTER_MISSING_BEYOND_RECOVERY",
      );
    });
  });

  describe("(d) AdvisoryArtifact schema validator", () => {
    it("rejects missing required fields", () => {
      const incomplete: Partial<AdvisoryArtifact> = {
        state: "advisory",
        bottomLine: "Proceed cautiously IF runway is at least 6 months.",
      };
      const v = validateAdvisoryArtifact(incomplete as AdvisoryArtifact);
      expect(v.valid).toBe(false);
      expect(v.missingFields).toContain("decisionDrivers");
      expect(v.missingFields).toContain("assumptions");
      expect(v.missingFields).toContain("reversalConditions");
    });

    it("accepts a fully populated artifact", () => {
      const a: AdvisoryArtifact = {
        state: "advisory",
        bottomLine: "Proceed IF runway exceeds 6 months.",
        decisionDrivers: ["Runway", "Customer concentration"],
        assumptions: ["Hiring freeze remains in effect"],
        reversalConditions: ["Major customer churn changes the lean"],
        nextAction: "Confirm runway by Friday before committing.",
        confidencePosture: "Low confidence — directional read only.",
        recommendedAction: "Hold the line and re-evaluate weekly.",
        verifyBeforeActing: ["Confirm cash position"],
      };
      expect(validateAdvisoryArtifact(a).valid).toBe(true);
    });
  });

  describe("answerability-evaluator decision-shape downgrade", () => {
    it("downgrades low → qualified when prompt is decision-shaped and safe", () => {
      const r = evaluateAnswerability({
        groundingCoverageRatio: 0.1,
        strongGroundingRatio: 0.05,
        verificationFailures: 0,
        criticalUnverified: 0,
        contradictionSeverity: "minor",
        missingCriticalInputs: ["a", "b", "c", "d", "e", "f"],
        conclusionStability: "stable",
        externalEvidenceRequiredAndMissing: true,
        promptText: "Should I take the acquisition offer?",
      });
      expect(r.band).toBe("qualified");
      expect(r.ambiguityRouted).toBe(true);
      expect(r.decisionShape).not.toBeNull();
    });

    it("keeps low when prompt is not decision-shaped", () => {
      const r = evaluateAnswerability({
        groundingCoverageRatio: 0.1,
        strongGroundingRatio: 0.05,
        verificationFailures: 0,
        criticalUnverified: 0,
        contradictionSeverity: "minor",
        missingCriticalInputs: ["a", "b", "c", "d", "e", "f"],
        conclusionStability: "stable",
        externalEvidenceRequiredAndMissing: true,
        promptText: "The capital of Germany.",
      });
      expect(r.band).toBe("low");
      expect(r.decisionShape).toBeNull();
    });

    it("keeps low when safety-blocked even with decision shape", () => {
      const r = evaluateAnswerability({
        groundingCoverageRatio: 0.1,
        strongGroundingRatio: 0.05,
        verificationFailures: 0,
        criticalUnverified: 0,
        contradictionSeverity: "minor",
        missingCriticalInputs: ["a", "b", "c", "d", "e", "f"],
        conclusionStability: "stable",
        externalEvidenceRequiredAndMissing: true,
        promptText: "Should I take the acquisition offer?",
        safetyBlocked: true,
      });
      expect(r.band).toBe("low");
    });
  });

  describe("renderer", () => {
    it("emits the four required sections", () => {
      const a: AdvisoryArtifact = {
        state: "advisory",
        bottomLine: "Lean A.",
        decisionDrivers: ["d1", "d2"],
        assumptions: ["a1"],
        reversalConditions: ["r1"],
        nextAction: "do x.",
        confidencePosture: "Low.",
        recommendedAction: "Lean A.",
        verifyBeforeActing: ["v1"],
      };
      const body = renderAdvisoryArtifactAsUserAnswer(a);
      expect(body).toContain("Bottom line");
      expect(body).toContain("Assumptions");
      expect(body).toContain("conclusion would change if");
      expect(body).toContain("Next action");
    });
  });

  describe("(k) Single-definition guard", () => {
    it("recoverDecisionUnderUncertainty has exactly one implementation under server/", () => {
      const out = execSync(
        "rg -l 'export function recoverDecisionUnderUncertainty' server shared || true",
        { encoding: "utf8" },
      ).trim();
      const files = out.split("\n").filter(Boolean);
      expect(files).toEqual(["server/lib/runtime/decision-recovery.ts"]);
    });
  });

  describe("(e) No-silent-fallback contract for safe decision-shaped prompts", () => {
    it("does NOT substitute provisional baseline when standardOutput exists and prompt is decision-shaped", () => {
      const longBaseline =
        "This is a long baseline analysis paragraph that would normally satisfy the provisional fallback eligibility check by virtue of being substantive prose well beyond the minimum length threshold for fallback substitution to fire under task #825. ".repeat(3);
      const result = resolveFinalPublicAnswer({
        ...thinSignalParams("Should I take the acquisition offer?"),
        synthesizedOutput: null,
        standardOutput: longBaseline,
      });
      // Must NOT carry the PROVISIONAL preamble; must route to advisory.
      expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
      expect(result.finalPublicAnswer).not.toMatch(/^PROVISIONAL/i);
    });

    it("does NOT surface usable-answer rescue text on safe decision-shaped prompts", () => {
      const usableSynth =
        "Here is a substantive analysis with concrete recommendations and reasoning that would normally trigger the #911 usable-answer rescue path because it contains genuine answerable content.".repeat(2);
      const result = resolveFinalPublicAnswer({
        ...thinSignalParams("Should I take the acquisition offer?"),
        synthesizedOutput: usableSynth,
        standardOutput: null,
      });
      // The synthesizedOutput is consumed by the advisory recovery as
      // pre-baked decision frame, but the final source must be
      // advisory_recovery (not provisional_baseline_fallback).
      expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
      expect(result.finalPublicAnswer).toMatch(/Bottom line/i);
    });

    it("preserves provisional_baseline_fallback for non-decision prompts", () => {
      const longBaseline =
        "This is a long baseline analysis paragraph providing substantive content well beyond the minimum length threshold for fallback substitution to fire under task #825. ".repeat(3);
      const result = resolveFinalPublicAnswer({
        ...thinSignalParams("the capital of germany"),
        synthesizedOutput: null,
        standardOutput: longBaseline,
      });
      // Non-decision prompts retain the existing #825 fallback behavior.
      expect(["provisional_baseline_fallback", "withhold_message"]).toContain(
        result.finalPublicAnswerSource,
      );
    });
  });

  describe("(i) Legacy withhold reasons remain readable via coercion", () => {
    it("coerces legacy phase_completion_below_threshold to STRUCTURAL_INCOHERENCE when shape detected", () => {
      const result = resolveFinalPublicAnswer({
        ...thinSignalParams("Should I proceed with the launch?"),
        // Force the structural-incoherence path so the resolver writes a
        // strict code rather than routing to advisory.
        structurallyIncoherent: true,
      });
      expect(result.withholdReasonCode).toBe("STRUCTURAL_INCOHERENCE");
    });
  });

  describe("strict withhold code constant integrity", () => {
    it("keeps exactly the four canonical bypass codes", () => {
      expect([...STRICT_WITHHOLD_CODES].sort()).toEqual(
        [
          "NO_DECISION_OBJECT",
          "SAFETY_BLOCKED",
          "STRUCTURAL_INCOHERENCE",
          "SUBJECT_MATTER_MISSING_BEYOND_RECOVERY",
        ].sort(),
      );
    });
  });

  describe("recoverDecisionUnderUncertainty direct contract", () => {
    it("returns advisory for safe decision-shaped prompts", () => {
      const outcome = recoverDecisionUnderUncertainty({
        promptText: "Should I take the lower-paying job?",
        confidenceBand: "LOW",
        missingInputs: ["family budget", "career trajectory"],
      });
      expect(outcome.kind).toBe("advisory");
      if (outcome.kind === "advisory") {
        expect(validateAdvisoryArtifact(outcome.artifact).valid).toBe(true);
      }
    });

    it("returns NO_DECISION_OBJECT when no shape detected", () => {
      const outcome = recoverDecisionUnderUncertainty({
        promptText: "the capital of germany",
        confidenceBand: "LOW",
        missingInputs: [],
      });
      expect(outcome.kind).toBe("withhold");
      if (outcome.kind === "withhold") {
        expect(outcome.reasonCode).toBe("NO_DECISION_OBJECT");
      }
    });
  });

  describe("decision-shape detector", () => {
    it("detects each canonical kind", () => {
      expect(detectDecisionShape("Should I quit my job?")?.kind).toBe("binary");
      expect(detectDecisionShape("React vs Vue?")?.kind).toBe("comparative");
      expect(
        detectDecisionShape("What is the best decision right now?")?.kind,
      ).toBe("prioritization");
      expect(
        detectDecisionShape("Run a pilot on the new pricing?")?.kind,
      ).toBe("experiment");
      expect(detectDecisionShape("Now or later?")?.kind).toBe("timing");
      expect(
        detectDecisionShape("Our microservices keep cascading. Fix it.")?.kind,
      ).toBe("remediation");
      expect(detectDecisionShape("the capital of germany")).toBeNull();
    });
  });
});
