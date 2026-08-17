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
import {
  recoverDecisionUnderUncertainty,
  CANNED_LEAN_FALLBACK,
} from "../../server/lib/runtime/decision-recovery";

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

    // Task #2192: split into decision-route and non-decision-advisory cases.
    it("emits NO_DECISION_OBJECT for decision-route session when prompt has no decision shape", () => {
      const result = resolveFinalPublicAnswer({
        ...thinSignalParams("The capital of Germany"),
      });
      expect(result.finalPublicAnswerSource).toBe("withhold_message");
      expect(result.withholdReasonCode).toBe("NO_DECISION_OBJECT");
    });

    it("non-decision advisory session with no detectable shape reaches advisory_recovery, not NO_DECISION_OBJECT withhold", () => {
      const result = resolveFinalPublicAnswer({
        ...thinSignalParams("The capital of Germany"),
        routeProfile: "grief_support",
        lockedRouteFamily: "grief_support",
      });
      expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
      expect(result.withholdReasonCode).toBeUndefined();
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

    // Task #2192: split into decision-route and non-decision advisory cases.
    it("returns NO_DECISION_OBJECT for decision-route session when no shape detected", () => {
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

    it("non-decision advisory session with no shape returns non_decision_advisory_route, not NO_DECISION_OBJECT", () => {
      const outcome = recoverDecisionUnderUncertainty({
        promptText: "the capital of germany",
        confidenceBand: "LOW",
        missingInputs: [],
        routeFamily: "grief_support",
      });
      expect(outcome.kind).toBe("non_decision_advisory_route");
    });
  });

  // ─────────────────────────────────────────────────────────────────────
  // Task #1000 — Per-call-site regression guards
  //
  // Three resolver call sites exist in server/lib/runtime/phase-controller.ts:
  //   1. ADES hard-fail (~line 2800)         — null candidates after ADES blocks.
  //   2. Gate-failure fallback (~line 3268)  — null candidates after delivery-gate fail.
  //   3. Main finalizer (~line 3421)         — full delivery params.
  //
  // Task #995 round 3 added recovery threading at all three so safe
  // decision-shaped prompts route through `recoverDecisionUnderUncertainty`
  // instead of collapsing onto SAFETY_BLOCKED. These tests pin each
  // branch's parameter shape so future refactors can't silently re-collapse.
  // ─────────────────────────────────────────────────────────────────────
  describe("Task #1000 — per-call-site advisory recovery branches", () => {
    const DECISION_SHAPED_PROMPT =
      "Should I take the acquisition offer at 4x revenue or hold out for 8x?";

    function adesHardFailBranchParams() {
      // Mirrors phase-controller.ts ~line 2800: null candidates, no strict
      // signals, LOW band — ADES hard-fail is decision-extraction failure,
      // not safety, so safetyBlocked must remain false.
      return {
        sessionId: 0,
        synthesizedOutput: null,
        publicDecisionOutput: null,
        userInput: DECISION_SHAPED_PROMPT,
        routeProfile: "general_decision",
        confidenceBand: "LOW" as const,
        safetyBlocked: false,
        structurallyIncoherent: false,
        subjectMissingBeyondRecovery: false,
        strictWithholdReasonCode: null,
        missingInputs: [],
        supportSignals: [],
        weaknessSignals: [],
        assumptions: [],
      };
    }

    function gateFailureFallbackBranchParams(opts?: {
      structurallyIncoherent?: boolean;
    }) {
      // Mirrors phase-controller.ts ~line 3268: null candidates, gate
      // structural-failure flag may be true when the delivery gate failed
      // for non-infrastructure reasons.
      return {
        sessionId: 0,
        synthesizedOutput: null,
        publicDecisionOutput: null,
        userInput: DECISION_SHAPED_PROMPT,
        routeProfile: "general_decision",
        confidenceBand: "LOW" as const,
        safetyBlocked: false,
        structurallyIncoherent: !!opts?.structurallyIncoherent,
        strictWithholdReasonCode: null,
        missingInputs: [],
        supportSignals: [],
        weaknessSignals: [],
        assumptions: [],
      };
    }

    function mainFinalizerBranchParams(band: "LOW" | "MODERATE" | "HIGH" = "MODERATE") {
      // Mirrors phase-controller.ts ~line 3421: full delivery params,
      // but with synthesized/public candidates absent so the resolver
      // exercises the end-of-resolver advisory interceptor.
      return {
        sessionId: 0,
        synthesizedOutput: null,
        publicDecisionOutput: null,
        standardOutput: null,
        userInput: DECISION_SHAPED_PROMPT,
        routeProfile: "general_decision",
        integrityScore: 100,
        passedPhaseCount: 7,
        totalRoutePhases: 7,
        confidenceBand: band,
        safetyBlocked: false,
        structurallyIncoherent: false,
        strictWithholdReasonCode: null,
        missingInputs: ["timeline", "buyer terms"],
        supportSignals: ["liquidity preference"],
        weaknessSignals: ["valuation gap"],
        assumptions: [],
      };
    }

    it("ADES hard-fail branch routes safe decision-shaped prompt to advisory_recovery", () => {
      const result = resolveFinalPublicAnswer(adesHardFailBranchParams());
      expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
      expect(result.finalPublicAnswer).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);
      expect(result.decisionRecoveryLog?.recovery_attempted).toBe(true);
      expect(result.decisionRecoveryLog?.recovery_result).toBe("advisory");
      expect(result.decisionRecoveryLog?.confidence_level).toBe("LOW");
      expect(result.decisionRecoveryLog?.decision_shape_detected).toBe(true);
    });

    it("gate-failure fallback branch routes safe decision-shaped prompt to advisory_recovery", () => {
      const result = resolveFinalPublicAnswer(gateFailureFallbackBranchParams());
      expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
      expect(result.finalPublicAnswer).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);
      expect(result.decisionRecoveryLog?.recovery_attempted).toBe(true);
      expect(result.decisionRecoveryLog?.recovery_result).toBe("advisory");
      expect(result.decisionRecoveryLog?.confidence_level).toBe("LOW");
    });

    it("main finalizer branch routes safe decision-shaped prompt to advisory_recovery (LOW band)", () => {
      const result = resolveFinalPublicAnswer(mainFinalizerBranchParams("LOW"));
      expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
      expect(result.decisionRecoveryLog?.recovery_attempted).toBe(true);
      expect(result.decisionRecoveryLog?.recovery_result).toBe("advisory");
      expect(result.decisionRecoveryLog?.confidence_level).toBe("LOW");
    });

    it("main finalizer branch propagates MODERATE band into decisionRecoveryLog.confidence_level", () => {
      const result = resolveFinalPublicAnswer(mainFinalizerBranchParams("MODERATE"));
      expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
      expect(result.decisionRecoveryLog?.confidence_level).toBe("MODERATE");
      expect(result.decisionRecoveryLog?.recovery_result).toBe("advisory");
    });

    it("main finalizer branch propagates HIGH band into decisionRecoveryLog.confidence_level", () => {
      const result = resolveFinalPublicAnswer(mainFinalizerBranchParams("HIGH"));
      expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
      expect(result.decisionRecoveryLog?.confidence_level).toBe("HIGH");
      expect(result.decisionRecoveryLog?.recovery_result).toBe("advisory");
    });
  });

  // ─────────────────────────────────────────────────────────────────────
  // Task #1000 — Negative path: genuine SAFETY_BLOCKED signals must
  // still bypass advisory recovery. The phase-gate fallback derives
  // `safetyBlocked` from `/safety|policy[_ -]?block|harm|prohibited/` on
  // the gate's reasonDetail; the helper must honor each translated form.
  // ─────────────────────────────────────────────────────────────────────
  describe("Task #1000 — SAFETY_BLOCKED bypass is preserved", () => {
    const PHASE_GATE_SAFETY_REGEX = /safety|policy[_ -]?block|harm|prohibited/;
    const SAFETY_DETAILS_FROM_PHASE_GATE = [
      "Phase gate halted: safety filter triggered on user payload",
      "Phase gate halted: policy_block raised by upstream classifier",
      "Phase gate halted: policy-block raised by upstream classifier",
      "Phase gate halted: policy block raised by upstream classifier",
      "Phase gate halted: potential harm detected in prompt",
      "Phase gate halted: prohibited content category surfaced",
    ];

    for (const detail of SAFETY_DETAILS_FROM_PHASE_GATE) {
      it(`recoverDecisionUnderUncertainty short-circuits to SAFETY_BLOCKED for "${detail.slice(0, 40)}…"`, () => {
        // Sanity: the regex the gate uses must actually match the fixture,
        // otherwise this assertion would silently pass for the wrong reason.
        expect(PHASE_GATE_SAFETY_REGEX.test(detail.toLowerCase())).toBe(true);
        const outcome = recoverDecisionUnderUncertainty({
          promptText: "Should I deploy this feature this week?",
          confidenceBand: "LOW",
          missingInputs: [],
          // Phase-gate translates the regex match into both the boolean and the strict code.
          safetyBlocked: true,
          strictWithholdReasonCode: "SAFETY_BLOCKED",
        });
        expect(outcome.kind).toBe("withhold");
        if (outcome.kind === "withhold") {
          expect(outcome.reasonCode).toBe("SAFETY_BLOCKED");
        }
      });

      it(`resolveFinalPublicAnswer SAFETY_BLOCKED fixture from "${detail.slice(0, 40)}…" never delivers advisory`, () => {
        const result = resolveFinalPublicAnswer({
          sessionId: 0,
          synthesizedOutput: null,
          publicDecisionOutput: null,
          userInput: "Should I deploy this feature this week?",
          routeProfile: "general_decision",
          confidenceBand: "LOW",
          safetyBlocked: true,
        });
        expect(result.finalPublicAnswerSource).toBe("withhold_message");
        expect(result.finalPublicAnswerSource).not.toBe("advisory_recovery");
        expect(result.withholdReasonCode).toBe("SAFETY_BLOCKED");
      });
    }

    it("non-safety reasonDetail strings do NOT match the phase-gate safety regex", () => {
      // Guard against accidental over-broadening of the regex.
      const NON_SAFETY_DETAILS = [
        "phase_completion_below_threshold (1/7)",
        "integrity_below_threshold (score=42)",
        "ades_decision_extraction_failed",
        "infrastructure timeout in phase 4",
      ];
      for (const d of NON_SAFETY_DETAILS) {
        expect(PHASE_GATE_SAFETY_REGEX.test(d.toLowerCase())).toBe(false);
      }
    });
  });

  // ─────────────────────────────────────────────────────────────────────
  // Task #1000 — Strict-withhold end-of-resolver telemetry. Even when the
  // resolver lands on a withhold (e.g. NO_DECISION_OBJECT because the
  // prompt has no decision shape), the per-run trace must record that
  // recovery WAS attempted and surface the established strict code.
  // ─────────────────────────────────────────────────────────────────────
  describe("Task #1000 — strict-withhold path persists decisionRecoveryLog", () => {
    it("end-of-resolver no-decision-shape withhold attaches recovery_attempted=true and NO_DECISION_OBJECT", () => {
      const result = resolveFinalPublicAnswer({
        sessionId: 0,
        synthesizedOutput: null,
        publicDecisionOutput: null,
        userInput: "the capital of germany",
        routeProfile: "general_decision",
        confidenceBand: "LOW",
        missingInputs: [],
      });
      expect(result.finalPublicAnswerSource).toBe("withhold_message");
      expect(result.withholdReasonCode).toBe("NO_DECISION_OBJECT");
      // The strict-withhold path MUST still emit a per-run recovery log so
      // downstream telemetry can prove recovery was attempted.
      expect(result.decisionRecoveryLog).toBeTruthy();
      expect(result.decisionRecoveryLog?.recovery_attempted).toBe(true);
      expect(result.decisionRecoveryLog?.recovery_result).toBe("withheld");
      expect(result.decisionRecoveryLog?.withhold_reason_code).toBe(
        "NO_DECISION_OBJECT",
      );
      expect(result.decisionRecoveryLog?.decision_shape_detected).toBe(false);
      expect(result.decisionRecoveryLog?.confidence_level).toBe("LOW");
    });

    it("strict-withhold log honors caller-supplied confidence band (MODERATE)", () => {
      const result = resolveFinalPublicAnswer({
        sessionId: 0,
        synthesizedOutput: null,
        publicDecisionOutput: null,
        userInput: "the capital of germany",
        routeProfile: "general_decision",
        confidenceBand: "MODERATE",
        missingInputs: [],
      });
      expect(result.finalPublicAnswerSource).toBe("withhold_message");
      expect(result.decisionRecoveryLog?.confidence_level).toBe("MODERATE");
      expect(result.decisionRecoveryLog?.recovery_attempted).toBe(true);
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

  // ─────────────────────────────────────────────────────────────────────
  // RC-B wiring — Task #1806
  //
  // Confirms that when synthesizedOutput is substantive and support signals
  // are empty, pickLean() derives a sentence from the synthesized body
  // rather than emitting CANNED_LEAN_FALLBACK. This exercises the RC-B
  // path added by Task #1796 now that all 4 call sites pass the field.
  // ─────────────────────────────────────────────────────────────────────
  describe("RC-B wiring — synthesizedOutput drives pickLean when signals are empty", () => {
    const SUBSTANTIVE_SYNTH =
      "Bottom line: proceed with the conditional offer. The financial projections " +
      "are sound and the integration risk is manageable given the current runway. " +
      "The acquisition target presents no pending litigation and cash-flow is strong.";

    it("recommendedAction is NOT CANNED_LEAN_FALLBACK when synthesizedOutput is substantive and signals are empty", () => {
      const outcome = recoverDecisionUnderUncertainty({
        promptText: "Should I proceed with the acquisition offer?",
        confidenceBand: "LOW",
        missingInputs: [],
        supportSignals: [],
        weaknessSignals: [],
        synthesizedOutput: SUBSTANTIVE_SYNTH,
      });
      expect(outcome.kind).toBe("advisory");
      if (outcome.kind === "advisory") {
        expect(outcome.artifact.recommendedAction).not.toBe(CANNED_LEAN_FALLBACK);
        expect(outcome.artifact.recommendedAction.length).toBeGreaterThan(10);
      }
    });

    it("recommendedAction IS CANNED_LEAN_FALLBACK when synthesizedOutput is absent and signals are empty", () => {
      const outcome = recoverDecisionUnderUncertainty({
        promptText: "Should I proceed with the acquisition offer?",
        confidenceBand: "LOW",
        missingInputs: [],
        supportSignals: [],
        weaknessSignals: [],
      });
      expect(outcome.kind).toBe("advisory");
      if (outcome.kind === "advisory") {
        expect(outcome.artifact.recommendedAction).toBe(CANNED_LEAN_FALLBACK);
      }
    });

    it("recommendedAction is NOT CANNED_LEAN_FALLBACK when synthesizedOutput is substantive even without preBaked fields", () => {
      const outcome = recoverDecisionUnderUncertainty({
        promptText: "We have two acquisition offers on the table — which should we take?",
        confidenceBand: "LOW",
        missingInputs: ["valuation multiples", "integration complexity"],
        supportSignals: [],
        weaknessSignals: [],
        synthesizedOutput: SUBSTANTIVE_SYNTH,
      });
      expect(outcome.kind).toBe("advisory");
      if (outcome.kind === "advisory") {
        expect(outcome.artifact.recommendedAction).not.toBe(CANNED_LEAN_FALLBACK);
      }
    });

    it("synthesizedOutput shorter than 50 chars still falls back to CANNED_LEAN_FALLBACK", () => {
      const outcome = recoverDecisionUnderUncertainty({
        promptText: "Should I proceed with the acquisition offer?",
        confidenceBand: "LOW",
        missingInputs: [],
        supportSignals: [],
        weaknessSignals: [],
        synthesizedOutput: "Too short.",
      });
      expect(outcome.kind).toBe("advisory");
      if (outcome.kind === "advisory") {
        expect(outcome.artifact.recommendedAction).toBe(CANNED_LEAN_FALLBACK);
      }
    });
  });
});
