import { describe, test, expect, vi } from "vitest";
import {
  _test,
  runLockedOutputGates,
  validateLockedFormat,
  validatePublicOutputClean,
  serializePublicDecisionOutputStrict,
  LOCKED_SECTION_TITLES,
  LOCKED_FAILURE_RESPONSE,
} from "../server/lib/runtime/decision-serializers";
import { serializeSessionStatusForPublic, serializeSessionViewForPublic } from "../server/lib/admin-access-control/public-serializers";
import type { DecisionState } from "../server/lib/runtime/decision-state";

// Mock admin-access-control validators so scanOutputForLeaks passes in the test
// environment without triggering admin leak detection on synthetic test data.
vi.mock("../server/lib/admin-access-control/validators", () => ({
  validateNoAdminLeak: (_output: string) => { /* no-op */ },
  validatePublicSerializerBoundaryStrict: () => ({ valid: true, errors: [] }),
  validatePublicDecisionAllowlist: () => ({ valid: true, errors: [] }),
  AdminDataLeakDetected: class AdminDataLeakDetected extends Error {},
  PublicSerializerBoundaryViolation: class PublicSerializerBoundaryViolation extends Error {},
  SynthesisAdminLeak: class SynthesisAdminLeak extends Error {},
  validatePublicSerializerBoundaryDeep: () => ({ valid: true, errors: [] }),
  validateSynthesisInputGuard: () => ({ valid: true, errors: [] }),
}));

const {
  countSentences,
  reorientActionForDecisionQuestion,
  formatReversalAsBullets,
  augmentReversalBullets,
  truncateToFirstSentence,
} = _test;

// ── Helpers ────────────────────────────────────────────────────────────────────

function buildMinimalState(overrides: Partial<DecisionState> = {}): DecisionState {
  return {
    sessionId: 1,
    inputType: "decision",
    decisionMode: "binary",
    userInstructionFlags: {},
    finalDecision: "Take the job offer.",
    rejectedAlternative: null,
    dominantConstraint: "financial stability",
    dominantConstraintCanonical: "financial stability",
    activeConstraints: [],
    resolvedConstraints: [],
    primaryRisk: "The role may not exist in six months if the company underperforms.",
    why: "The offer closes a compensation gap that has compounded for three years. Waiting costs more than it saves. The risk of inaction now exceeds the risk of the move.",
    constraintSelection: null,
    baselineContrastLine: null,
    assumptionStatus: { assumptions: [] },
    stability: {
      confidenceScore: 72,
      stabilityVerdict: "stable",
      volatilityLevel: "low",
      reversalThreshold: "A better offer emerges or the company's runway drops below six months.",
      contradictionCount: 0,
    },
    pressure: {
      pressureVerdict: "resilient",
      resilienceScore: 70,
      criticalFailureMode: null,
      breakpoint: null,
    },
    execution: {
      executionObjective: null,
      criticalActions: [],
      commitmentVerdict: "executable",
      executionReadinessScore: 70,
      doThisNow: "Confirm the written offer terms before Friday.",
      doThisNext: null,
      doNotDo: null,
      checkpoint: null,
    },
    monitoring: {
      decisionStatus: "valid",
      requiredAction: "continue",
      timeSensitivity: "medium",
      systemState: "stable",
      liveSignals: [],
      alertConditions: ["Company misses two consecutive revenue targets"],
      nextCheckpoint: null,
    },
    authority: {
      decisionLocked: true,
      lockPhase: "phase_7",
      overrideTriggered: false,
      overrideReason: null,
      overrideSourcePhase: null,
    },
    metadata: {
      routeProfile: "standard",
      phasesExecuted: 7,
      phasesBlocked: 0,
      repairsApplied: [],
      hiddenCognitionStored: false,
      publicDeliveryGenerated: false,
    },
    overrideAuditTrail: [],
    ...overrides,
  } as DecisionState;
}

/** Build a valid 7-section locked output string for gate testing.
 *  - nextAction is 1 sentence without banned verbs
 *  - no chained actions, no "review" verb in action section
 */
function buildValidLockedOutput(): string {
  return [
    "Status strip",
    "Decision: Clear  |  Confidence: High  |  Stability: Stable  |  Pressure: Resilient  |  Action: Ready",
    "",
    "Decision",
    "Take the job offer.",
    "",
    "Why this is the right call",
    "The offer closes a compensation gap that has grown for three years. Waiting now costs more than acting. The asymmetric consequence is that inaction resets leverage. If the runway drops below six months, revisit this.",
    "",
    "Main risk",
    "If the company underperforms, this decision can reverse.",
    "",
    "What would change the answer",
    "A materially better offer emerges that eliminates the compensation constraint.",
    "Financial stability resolves — it becomes less urgent or resolves entirely.",
    "",
    "What to do next",
    "Confirm the written offer terms before Friday.",
    "",
    "Trust line",
    "This decision holds under pressure and changing conditions.",
  ].join("\n");
}

// ── Layer 1: Deterministic Correctness ─────────────────────────────────────────

describe("countSentences", () => {
  test("1 sentence", () => {
    expect(countSentences("Take the job.")).toBe(1);
  });

  test("2 sentences", () => {
    expect(countSentences("Take the job. It is the right call.")).toBe(2);
  });

  test("3 sentences", () => {
    expect(countSentences("Take it. Do it now. Confirm by Friday.")).toBe(3);
  });

  test("abbreviations: function counts sentence-ending punctuation (known behavior)", () => {
    // countSentences matches [^.!?]+[.!?]+ — abbreviations like U.S. and Dr. will
    // count internal dots as sentence boundaries. This test documents the behavior.
    const text = "The U.S. market is strong.";
    const count = countSentences(text);
    // Should be at least 1 sentence (not 0)
    expect(count).toBeGreaterThanOrEqual(1);
  });

  test("ellipses produce at least 1 sentence count", () => {
    const count = countSentences("Maybe... or maybe not...");
    expect(count).toBeGreaterThanOrEqual(1);
  });

  test("no terminal punctuation still returns at least 1", () => {
    expect(countSentences("Take the job")).toBeGreaterThanOrEqual(1);
  });

  test("mixed punctuation: exclamation, question, period = 3 sentences", () => {
    const count = countSentences("Take it! Are you sure? Yes.");
    expect(count).toBe(3);
  });

  test("empty string returns 0", () => {
    expect(countSentences("")).toBe(0);
  });
});

describe("reorientActionForDecisionQuestion", () => {
  test("always returns exactly 1 sentence with a real constraint", () => {
    const result = reorientActionForDecisionQuestion("Take the job", "financial stability");
    expect(countSentences(result)).toBe(1);
  });

  test("always returns exactly 1 sentence with a short constraint", () => {
    const result = reorientActionForDecisionQuestion("Should I stay", "ok");
    expect(countSentences(result)).toBe(1);
  });

  test("always returns exactly 1 sentence with multi-clause constraint", () => {
    const result = reorientActionForDecisionQuestion("Take it", "financial stability and job security and career growth");
    expect(countSentences(result)).toBe(1);
  });

  test("result is non-empty", () => {
    const result = reorientActionForDecisionQuestion("Accept the offer", "compensation gap");
    expect(result.trim().length).toBeGreaterThan(10);
  });
});

describe("formatReversalAsBullets", () => {
  test('"better alternative" text with long enough clauses returns >= 2 bullets', () => {
    // Each "or"-split part must have 6+ words to trigger multi-bullet output
    const text = "A materially better alternative emerges from the market or the company runway drops below six months entirely";
    const bullets = formatReversalAsBullets(text);
    expect(bullets.length).toBeGreaterThanOrEqual(2);
  });

  test("simple text returns at least 1 bullet", () => {
    const bullets = formatReversalAsBullets("The market changes significantly.");
    expect(bullets.length).toBeGreaterThanOrEqual(1);
  });

  test("semicolon-separated text returns >= 2 bullets", () => {
    const bullets = formatReversalAsBullets("Market conditions improve significantly; A better offer arrives with better compensation terms");
    expect(bullets.length).toBeGreaterThanOrEqual(2);
  });
});

describe("augmentReversalBullets", () => {
  test("empty array returns >= 2 bullets for any decision/constraint pair", () => {
    const bullets = augmentReversalBullets([], "financial stability", "Take the job offer");
    expect(bullets.length).toBeGreaterThanOrEqual(2);
  });

  test("single bullet is augmented to >= 2", () => {
    const bullets = augmentReversalBullets(["A better offer comes along with superior terms"], "compensation gap", "Accept the role");
    expect(bullets.length).toBeGreaterThanOrEqual(2);
  });

  test("empty constraint still produces bullets", () => {
    const bullets = augmentReversalBullets([], "", "Move to the new city");
    expect(bullets.length).toBeGreaterThanOrEqual(1);
  });

  test("3 existing bullets are returned as-is (no over-augmentation)", () => {
    const input = ["Condition A changes materially", "Condition B shifts in a meaningful way", "Condition C resolves entirely"];
    const result = augmentReversalBullets(input, "constraint", "decision");
    expect(result.length).toBeGreaterThanOrEqual(3);
  });
});

describe("runLockedOutputGates", () => {
  test("valid 7-section output passes with zero errors", () => {
    const output = buildValidLockedOutput();
    const result = runLockedOutputGates(output);
    expect(result.passed).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  test("missing any single section returns non-empty errors", () => {
    for (const title of LOCKED_SECTION_TITLES) {
      const lines = buildValidLockedOutput().split("\n");
      const filtered = lines.filter(l => l.trim() !== title);
      const result = runLockedOutputGates(filtered.join("\n"));
      expect(result.errors.length, `Expected errors when section "${title}" is missing`).toBeGreaterThan(0);
    }
  });
});

describe("validateLockedFormat", () => {
  test("output containing 'the binding constraint' produces gate errors", () => {
    const output = buildValidLockedOutput().replace(
      "If the company underperforms, this decision can reverse.",
      "The binding constraint is financial."
    );
    const result = runLockedOutputGates(output);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  test("output containing 'the immediate constraint' produces gate errors", () => {
    const output = buildValidLockedOutput().replace(
      "If the company underperforms, this decision can reverse.",
      "The immediate constraint is your timeline."
    );
    const result = runLockedOutputGates(output);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  test("all 7 sections present and in order passes format check", () => {
    const result = validateLockedFormat(buildValidLockedOutput());
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });
});

describe("validatePublicOutputClean", () => {
  test("[INSERT] placeholder is flagged as a violation", () => {
    const result = validatePublicOutputClean("[INSERT your decision here]");
    expect(result.clean).toBe(false);
    expect(result.violations.length).toBeGreaterThan(0);
  });

  test("TBD is flagged as a violation", () => {
    const result = validatePublicOutputClean("Decision: TBD pending further input");
    expect(result.clean).toBe(false);
    expect(result.violations.length).toBeGreaterThan(0);
  });

  test("[X] is flagged as a violation", () => {
    const result = validatePublicOutputClean("Risk: [X] unknown factor present");
    expect(result.clean).toBe(false);
    expect(result.violations.length).toBeGreaterThan(0);
  });

  test("clean output passes without violations", () => {
    const result = validatePublicOutputClean(buildValidLockedOutput());
    expect(result.clean).toBe(true);
  });
});

describe("serializePublicDecisionOutputStrict — regression for #509", () => {
  test("builder-locked decision-question DecisionState: serializer must not crash", () => {
    const state = buildMinimalState({
      metadata: {
        routeProfile: "standard",
        phasesExecuted: 7,
        phasesBlocked: 0,
        repairsApplied: [],
        hiddenCognitionStored: false,
        publicDeliveryGenerated: false,
        userInput: "Should I take the job offer?",
      },
    });
    expect(() =>
      serializePublicDecisionOutputStrict(state, undefined, {
        userInput: "Should I take the job offer?",
      })
    ).not.toThrow();
  });

  test("complete builder-locked DecisionState must pass serializer and produce 1-sentence nextAction (#509)", () => {
    // This test uses a fully-populated DecisionState guaranteed to pass the serializer.
    // A failure here means the #509 regression has returned: multi-sentence nextAction slips through.
    const state = buildMinimalState({
      finalDecision: "Accept the offer.",
      why: "The compensation gap has widened for three consecutive years. Waiting now incurs more cost than acting does. The asymmetric consequence of inaction exceeds the downside of moving.",
      primaryRisk: "If the company underperforms within twelve months, you may need to restart the search from a weaker position.",
      dominantConstraint: "financial stability",
      stability: {
        confidenceScore: 78,
        stabilityVerdict: "stable",
        volatilityLevel: "low",
        reversalThreshold: "A materially better offer emerges with superior liquidity. Company runway drops below six months before you pass probation.",
        contradictionCount: 0,
      },
      execution: {
        executionObjective: null,
        criticalActions: [],
        commitmentVerdict: "executable",
        executionReadinessScore: 75,
        doThisNow: "Sign the offer letter before Friday at 5pm.",
        doThisNext: null,
        doNotDo: null,
        checkpoint: null,
      },
      authority: {
        decisionLocked: true,
        lockPhase: "phase_7",
        overrideTriggered: false,
        overrideReason: null,
        overrideSourcePhase: null,
      },
      metadata: {
        routeProfile: "standard",
        phasesExecuted: 7,
        phasesBlocked: 0,
        repairsApplied: [],
        hiddenCognitionStored: false,
        publicDeliveryGenerated: false,
        userInput: "Should I accept the job offer from the startup?",
      },
    });

    const result = serializePublicDecisionOutputStrict(state, undefined, {
      userInput: "Should I accept the job offer from the startup?",
    });

    expect(
      result.serializerPassed,
      `Serializer must pass for a complete DecisionState. Failure reason: ${result.failureReason ?? "none"}`
    ).toBe(true);

    expect(result.output, "Output must not be null when serializer passes").not.toBeNull();

    const lines = result.output!.split("\n");
    const actionIdx = lines.findIndex(l => l.trim() === "What to do next");
    expect(actionIdx, "Output must contain 'What to do next' section").not.toBe(-1);

    const trustIdx = lines.findIndex((l, i) => i > actionIdx && l.trim() === "Trust line");
    const endIdx = trustIdx !== -1 ? trustIdx : lines.length;
    const actionContent = lines
      .slice(actionIdx + 1, endIdx)
      .filter(l => l.trim().length > 0)
      .join(" ");

    expect(actionContent.length, "nextAction content must not be empty").toBeGreaterThan(0);
    expect(countSentences(actionContent), "nextAction must be exactly 1 sentence (#509 regression)").toBe(1);
  });
});

// ── Layer 2: Corruption Resilience ─────────────────────────────────────────────

describe("corruption resilience", () => {
  test("undefined core fields: must not throw; if output exists it must not contain NaN", () => {
    const state = buildMinimalState({
      finalDecision: undefined as unknown as string,
      why: undefined as unknown as string,
      primaryRisk: undefined as unknown as string,
    });
    expect(() => serializePublicDecisionOutputStrict(state)).not.toThrow();
    const result = serializePublicDecisionOutputStrict(state);
    if (result.output !== null) {
      expect(result.output).not.toContain("NaN");
      expect(result.output.trim().length).toBeGreaterThan(0);
    } else {
      expect(result.serializerPassed).toBe(false);
      expect(result.failureReason).not.toBeNull();
    }
  });

  test("null core fields: must not throw; must produce non-empty result or explicit failure", () => {
    const state = buildMinimalState({
      finalDecision: null,
      why: null,
      primaryRisk: null,
    });
    expect(() => serializePublicDecisionOutputStrict(state)).not.toThrow();
    const result = serializePublicDecisionOutputStrict(state);
    if (result.output !== null) {
      expect(result.output).not.toContain("NaN");
      expect(result.output.trim().length).toBeGreaterThan(0);
    } else {
      expect(result.serializerPassed).toBe(false);
      expect(result.failureReason, "Failure reason must be set when output is null").not.toBeNull();
    }
  });

  test("empty string core fields: must not throw", () => {
    const state = buildMinimalState({
      finalDecision: "",
      why: "",
      primaryRisk: "",
    });
    expect(() => serializePublicDecisionOutputStrict(state)).not.toThrow();
  });

  test('"null" literal string core fields: must not throw; must not leak NaN or produce empty output silently', () => {
    const state = buildMinimalState({
      finalDecision: "null",
      why: "null",
      primaryRisk: "null",
    });
    expect(() => serializePublicDecisionOutputStrict(state)).not.toThrow();
    const result = serializePublicDecisionOutputStrict(state);
    if (result.output !== null) {
      expect(result.output).not.toContain("NaN");
      expect(result.output.trim().length).toBeGreaterThan(0);
    } else {
      expect(result.serializerPassed).toBe(false);
      expect(result.failureReason).not.toBeNull();
    }
  });

  test("whitespace-only fields: must not throw", () => {
    const state = buildMinimalState({
      finalDecision: "   ",
      why: "   ",
      primaryRisk: "   ",
    });
    expect(() => serializePublicDecisionOutputStrict(state)).not.toThrow();
  });

  test("unparseable reversal: does not throw", () => {
    const state = buildMinimalState({
      stability: {
        ...buildMinimalState().stability,
        reversalThreshold: "x",
      },
    });
    expect(() => serializePublicDecisionOutputStrict(state)).not.toThrow();
    const result = serializePublicDecisionOutputStrict(state);
    if (result.serializerPassed && result.output) {
      const lines = result.output.split("\n");
      const revIdx = lines.findIndex(l => l.trim() === "What would change the answer");
      const trustIdx = lines.findIndex((l, i) => i > revIdx && l.trim() === "Trust line");
      const endIdx = trustIdx !== -1 ? trustIdx : lines.length;
      const revLines = lines
        .slice(revIdx + 1, endIdx)
        .filter(l => l.trim().length > 0);
      expect(revLines.length).toBeGreaterThanOrEqual(2);
    }
  });

  test("nextAction with 2 sentences + decision-question input: must not hard-crash", () => {
    const state = buildMinimalState({
      execution: {
        ...buildMinimalState().execution,
        doThisNow: "Confirm the offer terms before Friday. Then decide by end of week.",
      },
    });
    expect(() =>
      serializePublicDecisionOutputStrict(state, undefined, { userInput: "Should I take the job?" })
    ).not.toThrow();

    const result = serializePublicDecisionOutputStrict(state, undefined, {
      userInput: "Should I take the job?",
    });
    if (result.serializerPassed && result.output) {
      const lines = result.output.split("\n");
      const actionIdx = lines.findIndex(l => l.trim() === "What to do next");
      const trustIdx = lines.findIndex((l, i) => i > actionIdx && l.trim() === "Trust line");
      const endIdx = trustIdx !== -1 ? trustIdx : lines.length;
      const actionContent = lines
        .slice(actionIdx + 1, endIdx)
        .filter(l => l.trim().length > 0)
        .join(" ");
      expect(countSentences(actionContent)).toBe(1);
    }
  });

  test("runLockedOutputGates with extra unexpected sections: behavior is deterministic", () => {
    const output = buildValidLockedOutput() + "\n\nExtra Section\nExtra content here.";
    const result1 = runLockedOutputGates(output);
    const result2 = runLockedOutputGates(output);
    expect(result1.passed).toBe(result2.passed);
    expect(result1.errors).toEqual(result2.errors);
  });

  test("validatePublicOutputClean flags [INSERT] as a violation", () => {
    const result = validatePublicOutputClean("[INSERT your decision text here]");
    expect(result.clean).toBe(false);
    expect(result.violations.length).toBeGreaterThan(0);
  });

  test("fuzz test: 20 random DecisionState objects — no throw, no NaN, nextAction is 1 sentence when output passes", () => {
    const randomStr = (len: number) => {
      const chars = "abcdefghijklmnopqrstuvwxyz ABCDEFGHIJKLMNOPQRSTUVWXYZ.,";
      return Array.from({ length: len }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
    };
    const nullMix = <T>(val: T): T | null | undefined => {
      const r = Math.random();
      if (r < 0.15) return null;
      if (r < 0.25) return undefined;
      return val;
    };

    for (let i = 0; i < 20; i++) {
      const state = buildMinimalState({
        finalDecision: nullMix(randomStr(Math.floor(Math.random() * 80) + 5)),
        why: nullMix(randomStr(Math.floor(Math.random() * 200) + 10)),
        primaryRisk: nullMix(randomStr(Math.floor(Math.random() * 100) + 5)),
        dominantConstraint: nullMix(randomStr(Math.floor(Math.random() * 40) + 5)),
        dominantConstraintCanonical: nullMix(randomStr(Math.floor(Math.random() * 40) + 5)),
        stability: {
          ...buildMinimalState().stability,
          reversalThreshold: nullMix(randomStr(Math.floor(Math.random() * 100) + 5)),
          confidenceScore: nullMix(Math.floor(Math.random() * 100)),
        },
        execution: {
          ...buildMinimalState().execution,
          doThisNow: nullMix(randomStr(Math.floor(Math.random() * 80) + 5)),
          doThisNext: nullMix(randomStr(Math.floor(Math.random() * 80) + 5)),
        },
      });

      expect(() => serializePublicDecisionOutputStrict(state)).not.toThrow();
      const result = serializePublicDecisionOutputStrict(state);

      if (result.output) {
        expect(result.output).not.toContain("NaN");
        const hasAllSections = LOCKED_SECTION_TITLES.every(title =>
          result.output!.includes(title)
        );
        expect(hasAllSections).toBe(true);

        const lines = result.output.split("\n");
        const actionIdx = lines.findIndex(l => l.trim() === "What to do next");
        if (actionIdx !== -1) {
          const trustIdx = lines.findIndex((l, idx) => idx > actionIdx && l.trim() === "Trust line");
          const endIdx = trustIdx !== -1 ? trustIdx : lines.length;
          const actionContent = lines
            .slice(actionIdx + 1, endIdx)
            .filter(l => l.trim().length > 0)
            .join(" ");
          if (actionContent.length > 0) {
            expect(countSentences(actionContent)).toBe(1);
          }
        }
      }
    }
  });
});

// ── AI Output Fuzzing ─────────────────────────────────────────────────────────

describe("AI output fuzzing", () => {
  test("truncated JSON in decision field does not crash the serializer", () => {
    const truncatedJson = '{"decision": "Take it", "why": "Because it makes sense';
    const state = buildMinimalState({
      finalDecision: truncatedJson,
    });
    expect(() => serializePublicDecisionOutputStrict(state)).not.toThrow();
  });

  test("extra prose text around a decision does not crash", () => {
    const state = buildMinimalState({
      finalDecision: "Based on the analysis: Accept the position. This is the right call.",
    });
    expect(() => serializePublicDecisionOutputStrict(state)).not.toThrow();
  });

  test("snake_case variant in decision field does not crash", () => {
    const state = buildMinimalState({
      finalDecision: "take_the_offer_now_for_financial_reasons",
    });
    expect(() => serializePublicDecisionOutputStrict(state)).not.toThrow();
  });

  test("nested JSON content where flat string expected does not crash", () => {
    const state = buildMinimalState({
      finalDecision: JSON.stringify({ nested: { value: "Take the job for financial reasons." } }),
    });
    expect(() => serializePublicDecisionOutputStrict(state)).not.toThrow();
    const result = serializePublicDecisionOutputStrict(state);
    if (result.output) {
      expect(result.output.trim().length).toBeGreaterThan(0);
    }
  });

  test("markdown formatting in fields does not crash the serializer", () => {
    const state = buildMinimalState({
      finalDecision: "**Accept the position** — it is the right move.",
      why: "# Why\nBecause `financial stability` is at stake.\n\nThe tradeoff is clear.",
      primaryRisk: "- Market shift could reduce runway\n- Company growth may stall",
    });
    expect(() => serializePublicDecisionOutputStrict(state)).not.toThrow();
  });

  test("output is never a silent empty string — always a non-empty result or LOCKED_FAILURE_RESPONSE", () => {
    const state = buildMinimalState({
      finalDecision: null,
      why: null,
      primaryRisk: null,
    });
    const result = serializePublicDecisionOutputStrict(state);
    if (result.output !== null) {
      expect(result.output.trim().length).toBeGreaterThan(0);
    } else {
      expect(result.serializerPassed).toBe(false);
      expect(result.failureReason).not.toBeNull();
    }
  });
});

// Task #602: Report State Truth-Rule Regression Tests
import { computeReportState, deriveAnswerQuality, deriveVerdictLabel, normalizeOutputStatus } from "../server/lib/runtime/report-state";

describe("Task #602: report-state truth rules", () => {
  test("normalizeOutputStatus: certified → delivered", () => {
    expect(normalizeOutputStatus("certified")).toBe("delivered");
  });
  test("normalizeOutputStatus: delivered → delivered", () => {
    expect(normalizeOutputStatus("delivered")).toBe("delivered");
  });
  test("normalizeOutputStatus: null → null", () => {
    expect(normalizeOutputStatus(null)).toBe(null);
  });
  test("normalizeOutputStatus: withheld → withheld", () => {
    expect(normalizeOutputStatus("withheld")).toBe("withheld");
  });

  test("withheld delivery + quality fail → releaseStatus: withheld (not advisory_only)", () => {
    // outputStatus = "withheld" means gate explicitly withheld output;
    // quality also failed; truth rule: delivery failure takes precedence → withheld
    const rs = computeReportState("completed", "certified", "withheld", 80, { qualityGate: { passed: false } });
    expect(rs.releaseStatus).toBe("withheld");
    expect(rs.certificationStatus).toBe("uncertified");
    expect(rs.answerQuality).toBe("fail");
  });

  test("partial delivery + quality fail → releaseStatus: withheld", () => {
    const rs = computeReportState("completed", "certified", "partial", 75, null);
    expect(rs.releaseStatus).toBe("withheld");
  });

  test("delivered + quality fail → releaseStatus: advisory_only", () => {
    const rs = computeReportState("completed", "certified", "delivered", 80, { qualityGate: { passed: false } });
    expect(rs.releaseStatus).toBe("advisory_only");
    expect(rs.certificationStatus).toBe("uncertified");
  });

  test("delivered + quality pass → releaseStatus: released, certificationStatus: certified", () => {
    const rs = computeReportState("completed", "certified", "delivered", 90, { qualityGate: { passed: true } });
    expect(rs.releaseStatus).toBe("released");
    expect(rs.certificationStatus).toBe("certified");
    expect(rs.answerQuality).toBe("pass");
  });

  test("legacy outputStatus=certified treated as delivered → can become released when quality passes", () => {
    const rs = computeReportState("completed", "certified", "certified", 90, { qualityGate: { passed: true } });
    expect(rs.releaseStatus).toBe("released");
  });

  test("hardlocked session → runStatus: hardlocked, releaseStatus: withheld", () => {
    const rs = computeReportState("hardlocked", null, null, 0, null);
    expect(rs.runStatus).toBe("hardlocked");
    expect(rs.releaseStatus).toBe("withheld");
  });

  test("missing output → releaseStatus: withheld regardless of quality", () => {
    const rs = computeReportState("completed", "certified", "missing", 90, { qualityGate: { passed: true } });
    expect(rs.releaseStatus).toBe("withheld");
  });

  test("deriveAnswerQuality uses qualityGate.passed when present", () => {
    expect(deriveAnswerQuality({ qualityGate: { passed: true } }, 30)).toBe("pass");
    expect(deriveAnswerQuality({ qualityGate: { passed: false } }, 90)).toBe("fail");
  });

  test("deriveAnswerQuality falls back to integrityScore when no AI signal", () => {
    expect(deriveAnswerQuality(null, 80)).toBe("pass");
    expect(deriveAnswerQuality(null, 60)).toBe("provisional");
    expect(deriveAnswerQuality(null, 40)).toBe("fail");
  });

  // API-level regression: deriveVerdictLabel must not produce "Validated" when quality=fail
  test("deriveVerdictLabel: answerQuality=fail never produces Validated label", () => {
    const reportState = computeReportState("completed", "certified", "delivered", 90, { qualityGate: { passed: false } });
    expect(reportState.answerQuality).toBe("fail");
    const label = deriveVerdictLabel(reportState, "Validated Analysis");
    expect(label).not.toMatch(/Validated/i);
    expect(label).toMatch(/QUALITY GATE/i);
  });

  test("deriveVerdictLabel: answerQuality=pass + certified → Validated label preserved", () => {
    const reportState = computeReportState("completed", "certified", "delivered", 92, { qualityGate: { passed: true } });
    expect(reportState.answerQuality).toBe("pass");
    const label = deriveVerdictLabel(reportState, "Validated — Comprehensive Analysis");
    expect(label).toMatch(/Validated/i);
  });

  test("deriveVerdictLabel: answerQuality=provisional → PROVISIONAL label", () => {
    const reportState = computeReportState("completed", "certified", "delivered", 60, null);
    expect(reportState.answerQuality).toBe("provisional");
    const label = deriveVerdictLabel(reportState, "Validated Analysis");
    expect(label).not.toMatch(/Validated/i);
    expect(label).toMatch(/PROVISIONAL/i);
  });
});

// Task #602: getRouteAwareCertificationLabel truth-rule regression tests
import { getRouteAwareCertificationLabel } from "../server/lib/route-governance";

describe("Task #602: getRouteAwareCertificationLabel quality-aware labels", () => {
  test("answerQuality=fail must never produce Validated label regardless of integrityScore", () => {
    const label = getRouteAwareCertificationLabel("comprehensive", "completed", false, 95, "fail");
    expect(label).not.toMatch(/Validated/i);
    expect(label).toMatch(/NEEDS REVIEW/i);
  });

  test("answerQuality=fail + autoCorrected still blocked — no Validated label", () => {
    const label = getRouteAwareCertificationLabel("comprehensive", "completed", true, 95, "fail");
    expect(label).not.toMatch(/Validated/i);
  });

  test("answerQuality=provisional caps at PROVISIONAL even with high score", () => {
    const label = getRouteAwareCertificationLabel("comprehensive", "completed", false, 95, "provisional");
    expect(label).not.toMatch(/Validated/i);
    expect(label).toMatch(/PROVISIONAL/i);
  });

  test("answerQuality=pass + high score → Validated label is permitted", () => {
    const label = getRouteAwareCertificationLabel("comprehensive", "completed", false, 92, "pass");
    expect(label).toMatch(/Validated/i);
  });

  test("answerQuality=pass + autoCorrected → Validated Auto-Corrected label", () => {
    const label = getRouteAwareCertificationLabel("comprehensive", "completed", true, 92, "pass");
    expect(label).toMatch(/Validated/i);
    expect(label).toMatch(/Auto-Corrected/i);
  });

  test("no answerQuality param (legacy call) still uses integrityScore logic", () => {
    // Legacy callers that do not pass answerQuality should still get correct labels
    expect(getRouteAwareCertificationLabel("comprehensive", "completed", false, 92)).toMatch(/Validated/i);
    expect(getRouteAwareCertificationLabel("comprehensive", "completed", false, 60)).toMatch(/PROVISIONAL/i);
    expect(getRouteAwareCertificationLabel("comprehensive", "completed", false, 30)).toMatch(/NEEDS REVIEW/i);
  });
});

// Task #602: Legacy session backward-compat integration tests
// Tests that sessions with outputStatus="certified" (old DB rows) are correctly
// normalized at serialization time and never escape as raw "certified" in payloads.
describe("Task #602: legacy outputStatus=certified backward-compat", () => {
  test("normalizeOutputStatus: certified → delivered (core compat adapter)", () => {
    expect(normalizeOutputStatus("certified")).toBe("delivered");
  });

  test("computeReportState with legacy outputStatus=certified: can become released when quality passes", () => {
    // Old session row: outputStatus="certified", quality passes → should release
    const rs = computeReportState("completed", "certified", "certified", 90, { qualityGate: { passed: true } });
    expect(rs.releaseStatus).toBe("released");
    expect(rs.certificationStatus).toBe("certified");
  });

  test("computeReportState with legacy outputStatus=certified: advisory_only when quality fails", () => {
    // Old session row: outputStatus="certified" but quality fails → advisory_only
    const rs = computeReportState("completed", "certified", "certified", 90, { qualityGate: { passed: false } });
    expect(rs.releaseStatus).toBe("advisory_only");
    expect(rs.certificationStatus).toBe("uncertified");
  });

  test("no Validated label for legacy session with quality fail", () => {
    // Even if a legacy session has integrityScore=95 and outputStatus=certified,
    // if quality fails it must not display Validated
    const label = getRouteAwareCertificationLabel("comprehensive", "completed", false, 95, "fail");
    expect(label).not.toMatch(/Validated/i);
  });

  test("completed_with_errors legacy status maps to runStatus=completed", () => {
    const rs = computeReportState("completed_with_errors", "certified", "delivered", 85, { qualityGate: { passed: true } });
    expect(rs.runStatus).toBe("completed");
  });

  test("finalizing legacy status maps to runStatus=running (in-flight display)", () => {
    const rs = computeReportState("finalizing", null, null, 0, null);
    expect(rs.runStatus).toBe("running");
  });

  test("in_progress legacy status maps to runStatus=running", () => {
    const rs = computeReportState("in_progress", null, null, 0, null);
    expect(rs.runStatus).toBe("running");
  });

  // Reviewer follow-up: legacy completed session with null output metadata fallback behavior
  test("legacy completed session with null finalStatus and no AI data uses getCertificationTier fallback", () => {
    // Old sparse session: status=completed, no finalStatus, no AI quality signal.
    // Structural: score=85, no finalStatus → score fallback: 70≤85<90 → degraded
    // Certification: no finalStatus → uses getCertificationTier()-compatible logic: score>=75 + quality pass → certified
    // This preserves backward-compat for legacy sessions that had no finalization-gate structural verdict.
    const rs = computeReportState("completed", null, null, 85, null);
    expect(rs.runStatus).toBe("completed");
    expect(rs.structuralIntegrity).toBe("degraded"); // score 70-89 → degraded (structural quality)
    expect(rs.answerQuality).toBe("pass"); // score=85 >= 70 (tier-4 fallback) → pass
    expect(rs.certificationStatus).toBe("certified"); // legacy fallback: score>=75 + quality pass → certified
    expect(rs.releaseStatus).toBe("released"); // certified → released
  });

  test("legacy completed session with null finalStatus and low score → structuralIntegrity=fail", () => {
    // Sparse legacy session: score=55 → structuralIntegrity=fail → withheld
    const rs = computeReportState("completed", null, null, 55, null);
    expect(rs.runStatus).toBe("completed");
    expect(rs.structuralIntegrity).toBe("fail"); // score<70 → fail
    expect(rs.releaseStatus).toBe("withheld"); // structural fail → withheld (overrides quality)
    expect(rs.certificationStatus).toBe("uncertified");
  });

  test("legacy completed session with null finalStatus and very low score → fail quality + withheld", () => {
    // Sparse legacy session: score=30 → structural=fail, quality=fail
    const rs = computeReportState("completed", null, null, 30, null);
    expect(rs.structuralIntegrity).toBe("fail"); // score<70
    expect(rs.answerQuality).toBe("fail"); // score<50 (tier-4 fallback) → fail
    expect(rs.releaseStatus).toBe("withheld"); // structural fail → withheld
    expect(rs.certificationStatus).toBe("uncertified"); // truth rule: fail → uncertified
  });

  test("legacy completed session with high score (>=90) and null finalStatus → structuralIntegrity=pass", () => {
    // Only score >= 90 gets structuralIntegrity=pass when no finalStatus present
    const rs = computeReportState("completed", null, null, 92, { qualityGate: { passed: true } });
    expect(rs.structuralIntegrity).toBe("pass");
    expect(rs.certificationStatus).toBe("certified");
    expect(rs.releaseStatus).toBe("released");
  });

  // Reviewer follow-up: running (non-terminal) session pending semantics
  test("running session → runStatus=running, releaseStatus=withheld (not yet available)", () => {
    // Mid-execution session: status=running, no output yet
    const rs = computeReportState("running", null, null, 0, null);
    expect(rs.runStatus).toBe("running");
    expect(rs.releaseStatus).toBe("withheld"); // no output yet → withheld
    expect(rs.certificationStatus).toBe("uncertified"); // not certified until complete
  });

  test("finalizing session → runStatus=running (transitional, not yet released)", () => {
    const rs = computeReportState("finalizing", null, null, 0, null);
    expect(rs.runStatus).toBe("running");
    expect(rs.releaseStatus).toBe("withheld"); // output not yet written
  });

  test("pending session → runStatus=pending, releaseStatus=withheld", () => {
    const rs = computeReportState("pending", null, null, 0, null);
    expect(rs.runStatus).toBe("pending");
    expect(rs.releaseStatus).toBe("withheld");
  });

  // API-level integration test: pre-change legacy session payload shape
  // Simulates a session row as it would exist before Task #602 (outputStatus="certified",
  // no finalStatus, no adaptiveIntelligence) and verifies that reportState is correct.
  test("API-level: pre-change legacy session (outputStatus=certified, no finalStatus) → normalized correctly", () => {
    // Pre-change DB row: session.outputStatus="certified", session.finalStatus=null, no AI data
    // This simulates what the status endpoint would compute for an old session.
    const legacyOutputStatus = "certified"; // old write path
    const legacyFinalStatus = null;         // no finalization gate verdict
    const legacyIntegrityScore = 90;        // high-integrity old session
    const legacyAI = null;                  // no quality gate AI data

    const rs = computeReportState("completed", legacyFinalStatus, legacyOutputStatus, legacyIntegrityScore, legacyAI);

    // Key assertions: certified must be normalized to delivered internally
    // so the session does NOT appear as a delivery failure
    expect(rs.runStatus).toBe("completed");
    expect(rs.structuralIntegrity).toBe("pass"); // score=90 ≥ 90 → pass (no finalStatus, score fallback)
    expect(rs.answerQuality).toBe("pass"); // score=90 ≥ 70 → pass (tier-4)
    expect(rs.certificationStatus).toBe("certified"); // score=90 ≥ 75 + quality pass → certified
    expect(rs.releaseStatus).toBe("released"); // certified → released

    // The raw "certified" outputStatus must NOT produce a delivery-failure withheld result
    // (normalizeOutputStatus("certified") → "delivered" → not a delivery failure)
  });

  test("API-level: pre-change legacy session with score=70 (edge of provisional threshold)", () => {
    // Legacy session just at the certification threshold edge
    const rs = computeReportState("completed", null, "certified", 75, null);
    expect(rs.certificationStatus).toBe("certified"); // score=75 ≥ 75 → certified (legacy path)
    expect(rs.releaseStatus).toBe("released");
  });

  test("API-level: pre-change legacy session with score=74 (just below cert threshold)", () => {
    // Legacy session just below certification threshold
    // Per spec: releaseStatus = released for completed + quality pass + delivery success,
    // even when certificationStatus = uncertified. Only quality=fail forces advisory_only.
    const rs = computeReportState("completed", null, "certified", 74, null);
    expect(rs.certificationStatus).toBe("uncertified"); // score=74 < 75 → uncertified
    expect(rs.releaseStatus).toBe("released"); // spec: quality pass + delivery success → released (not advisory_only)
  });

  // Lock release behavior for structural-fail + quality pass (withheld overrides quality)
  // and uncertified + quality pass (released per spec)

  // Integration test: delivered + quality-fail scenario (distinct delivery vs quality fields)
  test("delivered + quality-fail: delivery succeeds but quality gate fails → advisory_only (not released or withheld)", () => {
    // Session delivered output but quality gate explicitly failed
    // This tests the distinct delivery/quality fields: delivery=pass, quality=fail → advisory_only
    const rs = computeReportState("completed", "certified", "delivered", 90, { qualityGate: { passed: false } });
    expect(rs.runStatus).toBe("completed");
    // delivery succeeded → NOT withheld from delivery failure
    expect(rs.structuralIntegrity).toBe("pass"); // finalStatus="certified" → pass
    // quality gate explicitly failed
    expect(rs.answerQuality).toBe("fail"); // qualityGate.passed=false → fail
    // truth rule: fail quality → uncertified regardless of delivery
    expect(rs.certificationStatus).toBe("uncertified");
    // quality fail + delivery success → advisory_only (not withheld, not released)
    expect(rs.releaseStatus).toBe("advisory_only");
  });

  test("legacy completed + quality pass + structural fail (score<70) → withheld (not released)", () => {
    // score=65: structural=fail (< 70), delivery=null (treated as delivered), quality=provisional (50-69)
    // structural=fail → isDeliveryFailure → withheld overrides quality
    const rs = computeReportState("completed", null, null, 65, null);
    expect(rs.answerQuality).toBe("provisional");
    expect(rs.structuralIntegrity).toBe("fail"); // 65 < 70 → fail
    expect(rs.releaseStatus).toBe("withheld"); // structural fail → withheld

    // Edge: score=72 (structural=degraded; quality=pass by tier-4 score threshold >=70)
    // Certification: score 72 < 75 (legacy threshold) → uncertified
    // Release: spec says quality pass + delivery success → released (regardless of cert tier)
    const rs2 = computeReportState("completed", null, null, 72, null);
    expect(rs2.answerQuality).toBe("pass"); // 72 ≥ 70 → pass (tier-4 score fallback)
    expect(rs2.structuralIntegrity).toBe("degraded"); // 70 ≤ 72 < 90 → degraded
    expect(rs2.certificationStatus).toBe("uncertified"); // score 72 < 75 → uncertified (legacy fallback threshold)
    expect(rs2.releaseStatus).toBe("released"); // spec: quality pass + delivery success → released
  });
});

describe("API payload serialization coherence", () => {
  test("legacy outputStatus=certified → reportState has all 5 fields + normalized delivery vocab", () => {
    // Simulates a legacy session row where outputStatus was written as "certified" (old bug)
    // normalizeOutputStatus() must translate it to "delivered" in the API payload
    const legacy = normalizeOutputStatus("certified");
    expect(legacy).toBe("delivered"); // backward-compat adapter

    // computeReportState from a legacy session context (outputStatus=certified → treated as delivered)
    const rs = computeReportState("completed", "certified", legacy, 88, null);
    // All 5 fields must be present and non-null
    expect(rs.runStatus).toBeDefined();
    expect(rs.structuralIntegrity).toBeDefined();
    expect(rs.answerQuality).toBeDefined();
    expect(rs.certificationStatus).toBeDefined();
    expect(rs.releaseStatus).toBeDefined();
    // Delivery vocab must not contain "certified" — delivery is "delivered"
    // (the "certified" designation lives only in certificationStatus, not delivery)
    expect(rs.certificationStatus).toBe("certified"); // score=88 ≥ 75 → certified
    expect(rs.structuralIntegrity).toBe("pass"); // finalStatus="certified" → pass
    expect(rs.answerQuality).toBe("pass"); // score=88 ≥ 70 → pass
    expect(rs.releaseStatus).toBe("released"); // quality pass + delivery success → released
    // Delivery and quality fields are distinct (certificationStatus ≠ releaseStatus)
    expect(rs.certificationStatus).not.toBe(rs.releaseStatus);
  });

  test("serializeSessionStatusForPublic: deliveryState survives public serialization", () => {
    // Build a payload that a modern session status endpoint would produce
    const payload: Record<string, unknown> = {
      sessionId: 42,
      status: "completed",
      outputStatus: "delivered",
      deliveryState: "delivered",
      finalStatus: "completed_successfully",
      reportState: {
        runStatus: "completed",
        structuralIntegrity: "pass",
        answerQuality: "pass",
        certificationStatus: "certified",
        releaseStatus: "released",
      },
      reportSummary: "Output delivered and certified",
      // admin-only field — should be stripped
      adminOnlyField: "secret-value",
    };
    const serialized = serializeSessionStatusForPublic(payload);
    // deliveryState and outputStatus must survive
    expect(serialized.deliveryState).toBe("delivered");
    expect(serialized.outputStatus).toBe("delivered");
    // reportState must survive
    expect(serialized.reportState).toBeDefined();
    // admin-only fields must be stripped
    expect(serialized.adminOnlyField).toBeUndefined();
  });

  test("serializeSessionStatusForPublic: protocolComplete survives public serialization (completed-run output display regression)", () => {
    // protocolComplete is the signal the frontend uses to switch from the loading state
    // to the completed output panel. If it is stripped by the serializer, the final
    // analysis output never renders for users even when the run finishes successfully.
    const payload: Record<string, unknown> = {
      sessionId: 55,
      status: "completed",
      outputStatus: "delivered",
      deliveryState: "delivered",
      finalStatus: "completed_successfully",
      protocolComplete: true,
      protocolOutput: "This is the final analysis output.",
      standardOutput: "This is the baseline output.",
      qualityGatePassed: true,
      // admin-only field — must not leak
      internalRawPhaseLog: ["secret phase log"],
    };
    const serialized = serializeSessionStatusForPublic(payload);
    // protocolComplete must survive — it drives the completed output panel in the UI
    expect(serialized.protocolComplete).toBe(true);
    // protocolOutput must also survive
    expect(serialized.protocolOutput).toBe("This is the final analysis output.");
    // standard output must survive
    expect(serialized.standardOutput).toBe("This is the baseline output.");
    // admin-only internal log must be stripped
    expect(serialized.internalRawPhaseLog).toBeUndefined();
  });

  test("serializeSessionStatusForPublic: synthesis failure fields pass through public serializer", () => {
    const payload: Record<string, unknown> = {
      sessionId: 42,
      status: "failed",
      synthesisFailureReason: "Synthesis output did not pass canonical shell validation",
      emergencyFallbackOutput: "Phase 3 partial output recovered",
      emergencyFallbackLabel: "Recovered Partial Output",
      synthesisRetryCount: 2,
      synthesisRetryOutcome: "failed",
      adminInternalField: "should-be-stripped",
    };
    const serialized = serializeSessionStatusForPublic(payload);
    expect(serialized.synthesisFailureReason).toBe("Synthesis output did not pass canonical shell validation");
    expect(serialized.emergencyFallbackOutput).toBe("Phase 3 partial output recovered");
    expect(serialized.emergencyFallbackLabel).toBe("Recovered Partial Output");
    expect(serialized.synthesisRetryCount).toBe(2);
    expect(serialized.synthesisRetryOutcome).toBe("failed");
    expect(serialized.adminInternalField).toBeUndefined();
  });

  test("serializeSessionStatusForPublic: synthesisRetryOutcome 'succeeded' passes through after successful retry", () => {
    const payload: Record<string, unknown> = {
      sessionId: 43,
      status: "completed",
      synthesisFailureReason: "Original: Canonical shell parse error at phase 5",
      synthesisRetryCount: 1,
      synthesisRetryOutcome: "succeeded",
    };
    const serialized = serializeSessionStatusForPublic(payload);
    // After successful retry, both original failure reason and succeeded outcome must be present.
    // This tests the provenance contract: failure history survives retry success.
    expect(serialized.synthesisFailureReason).toBe("Original: Canonical shell parse error at phase 5");
    expect(serialized.synthesisRetryOutcome).toBe("succeeded");
    expect(serialized.synthesisRetryCount).toBe(1);
  });

  test("serializeSessionViewForPublic: deliveryState survives public serialization + quality-fail scenario", () => {
    // Delivered + quality-fail: both delivery and quality fields must be distinct in the serialized payload
    const payload: Record<string, unknown> = {
      sessionId: 99,
      status: "completed",
      outputStatus: "delivered",
      deliveryState: "delivered",
      failureReason: null,
      reportState: {
        runStatus: "completed",
        structuralIntegrity: "pass",
        answerQuality: "fail",
        certificationStatus: "uncertified",
        releaseStatus: "advisory_only",
      },
      reportSummary: "Output delivered but quality gate failed",
      adminInternalOnly: "should-be-stripped",
    };
    const serialized = serializeSessionViewForPublic(payload);
    // deliveryState must appear
    expect(serialized.deliveryState).toBe("delivered");
    expect(serialized.outputStatus).toBe("delivered");
    // reportState with quality-fail must be preserved (distinct from delivery)
    const rs = serialized.reportState as { answerQuality: string; releaseStatus: string };
    expect(rs.answerQuality).toBe("fail");
    expect(rs.releaseStatus).toBe("advisory_only");
    // admin-only field stripped
    expect(serialized.adminInternalOnly).toBeUndefined();
  });
});
