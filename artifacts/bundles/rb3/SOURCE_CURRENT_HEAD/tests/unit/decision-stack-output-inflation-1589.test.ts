import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  DECISION_STACK_MAX_OUTPUT_CHARS,
  __INTERNAL_decisionStackHooks,
  applyIntegratedDecisionStack,
  type SynthesisResult,
} from "../../server/lib/runtime/final-answer-synthesizer";

/**
 * Regression tests for Task #1589 — Decision Stack output inflation bug.
 *
 * Root cause: applyIntegratedDecisionStack passed the growing `currentResult.synthesizedOutput`
 * (Phase 1 + Phase 2 + Phase 3 + …) as prompt context for Phases 3, 4, and 5.
 * Each LLM call received an ever-larger context and reproduced/summarised prior content,
 * which was then concatenated again. A normal ~5KB Phase 1 output ballooned to 213KB.
 *
 * Fix:
 *   1. Phases 3–5 now receive only the original Phase 1 `output` as context.
 *   2. A hard 60KB cap is enforced on the final accumulated output.
 *
 * These tests exercise the REAL applyIntegratedDecisionStack by mocking
 * __INTERNAL_decisionStackHooks.callSynthesis — the same seam the production
 * code uses. If the bug is reintroduced (i.e. Phase 3/4/5 prompts include
 * accumulated text), the captured-prompt assertions will fail.
 */

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const PHASE_1_UNIQUE_MARKER = "PHASE_ONE_UNIQUE_CONTENT_XYZ987";
const PHASE_2_UNIQUE_MARKER = "PHASE_TWO_UNIQUE_CONTENT_ABC123";
const PHASE_3_UNIQUE_MARKER = "PHASE_THREE_UNIQUE_CONTENT_DEF456";

/** Minimal Phase 1 output — must contain DECISION: line to activate the decision stack. */
const PHASE_1_OUTPUT = `DECISION: Recommend against the CEO's strategy until independent validation is completed.

${PHASE_1_UNIQUE_MARKER}

BOTTOM LINE: The emotional investment from the CEO creates a systematic bias risk that
outweighs the strategic merit. The dominant constraint is the absence of independent
validation of the core assumptions.

WHAT MATTERS MOST: Whether the CEO can accept external challenge to their position.
WHERE THIS GETS UNSTABLE: If key executives align with the CEO rather than the data.
WHEN THE ANSWER CHANGES: If an independent review validates the strategy assumptions.`;

/** Phase 2 output — must contain CONFIDENCE SCORE and STABILITY VERDICT for the gate to pass. */
const PHASE_2_OUTPUT = `${PHASE_2_UNIQUE_MARKER}

CONFIDENCE SCORE: 72

STABILITY VERDICT: CONDITIONAL

REVERSAL THRESHOLD: If independent review validates >80% of core assumptions within 45 days.

ASSUMPTION COVERAGE:
- Financial: Strategy requires 30% YoY growth — unvalidated.
- Market: Assumes competitor stasis — no evidence.
- Execution: Assumes team alignment — not tested.

VOLATILITY LEVEL: HIGH`;

/** Phase 3 output — must contain RESILIENCE SCORE and PRESSURE VERDICT. */
const PHASE_3_OUTPUT = `${PHASE_3_UNIQUE_MARKER}

RESILIENCE SCORE: 45

PRESSURE VERDICT: FRAGILE

BREAKPOINT: Strategy fails if revenue growth drops below 15% for 2 consecutive quarters.

FAILURE MODES:
- Competitor launches competing product within 6 months.
- Key team members resign citing CEO override of data.

TIMELINE SIMULATION:
- Month 3: SURVIVAL PATH — strategy holds if assumptions validated.
- Month 3: DEGRADATION PATH — strategy collapses if assumptions unvalidated.`;

/** Phase 4 output — must contain EXECUTION READINESS and COMMITMENT VERDICT. */
const PHASE_4_OUTPUT = `CRITICAL ACTIONS:
1. Commission independent strategy review by Friday — assign CFO, budget $20K, block 3 days.
2. Freeze all major capital commitments for 30 days pending review outcome.

COMMITMENT THRESHOLD: If review is not completed within 30 days, default to conservative path.
IRREVERSIBILITY: Point of no return is Q2 capital allocation decision — March 15.
FAILURE ACCOUNTABILITY: CEO owns decision; CFO owns validation timeline.

EXECUTION READINESS SCORE: 60

COMMITMENT VERDICT: CONDITIONAL`;

/** Phase 5 output — must contain DECISION STATUS and SYSTEM STATE. */
const PHASE_5_OUTPUT = `LIVE SIGNALS:
- Review completion: UNKNOWN / TO BE TRACKED (target: within 30 days)
- CEO override behaviour: UNKNOWN / TO BE TRACKED

ALERT CONDITIONS:
- ALERT if independent review is blocked or defunded before completion.
- ALERT if capital commitments are made before review completes.

DECISION STATUS: CONDITIONAL

SYSTEM STATE: MONITORING

REQUIRED ACTION: Commence independent review — all other actions blocked.

TIME SENSITIVITY: Next checkpoint — review completion or March 15, whichever comes first.`;

/**
 * Build a minimal LockedConstraintContext fixture.
 * Cast as `any` since the internal types are not exported.
 */
function makeLockedCtx(): any {
  return {
    constraints: [],
    activeConstraints: [],
    resolvedConstraints: [],
    absentConstraints: [],
    dominantConstraint: null,
    extractionEvidence: [],
    lockApplied: true as const,
  };
}

/**
 * Build a minimal SynthesisResult fixture.
 */
function makeSynthesisResult(output: string): SynthesisResult {
  return {
    synthesizedOutput: output,
    tokenUsage: { prompt: 1000, completion: 500 },
    qualityPass: true,
    resynthesized: false,
    synthesisModeUsed: "primary",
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
    breachTrace: { triggered: false, repairs: [] },
  };
}

/**
 * Build a mock ModelCallResult for a given output string.
 */
function makeModelCallResult(output: string): any {
  return {
    output,
    promptTokens: 100,
    completionTokens: 50,
    providerRequestId: "test-req-" + Math.random(),
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let originalCallSynthesis: typeof __INTERNAL_decisionStackHooks.callSynthesis;

beforeEach(() => {
  originalCallSynthesis = __INTERNAL_decisionStackHooks.callSynthesis;
});

afterEach(() => {
  __INTERNAL_decisionStackHooks.callSynthesis = originalCallSynthesis;
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Decision Stack output inflation guard (Task #1589)", () => {
  describe("DECISION_STACK_MAX_OUTPUT_CHARS constant", () => {
    it("is defined and exported", () => {
      expect(DECISION_STACK_MAX_OUTPUT_CHARS).toBeDefined();
    });

    it("is a positive number", () => {
      expect(typeof DECISION_STACK_MAX_OUTPUT_CHARS).toBe("number");
      expect(DECISION_STACK_MAX_OUTPUT_CHARS).toBeGreaterThan(0);
    });

    it("is set at a sane maximum (≤ 100KB)", () => {
      // 213KB was produced in production — the cap must be well below that
      expect(DECISION_STACK_MAX_OUTPUT_CHARS).toBeLessThanOrEqual(100_000);
    });

    it("is set at a sane minimum (≥ 20KB to allow real output)", () => {
      // Five phases of real analysis need at least 20KB of breathing room
      expect(DECISION_STACK_MAX_OUTPUT_CHARS).toBeGreaterThanOrEqual(20_000);
    });
  });

  describe("__INTERNAL_decisionStackHooks seam", () => {
    it("is exported and has a callSynthesis property", () => {
      expect(__INTERNAL_decisionStackHooks).toBeDefined();
      expect(typeof __INTERNAL_decisionStackHooks.callSynthesis).toBe("function");
    });

    it("can be replaced for testing without affecting module state", () => {
      const sentinel = vi.fn();
      __INTERNAL_decisionStackHooks.callSynthesis = sentinel as any;
      expect(__INTERNAL_decisionStackHooks.callSynthesis).toBe(sentinel);
      __INTERNAL_decisionStackHooks.callSynthesis = originalCallSynthesis;
      expect(__INTERNAL_decisionStackHooks.callSynthesis).toBe(originalCallSynthesis);
    });
  });

  describe("Phase 3–5 prompts use original Phase 1 output only (regression for #1589)", () => {
    it("Phase 3 prompt does NOT include Phase 2 output — only original Phase 1 content", async () => {
      const capturedPrompts: string[] = [];
      let callIndex = 0;
      const phaseOutputs = [PHASE_2_OUTPUT, PHASE_3_OUTPUT, PHASE_4_OUTPUT, PHASE_5_OUTPUT];

      __INTERNAL_decisionStackHooks.callSynthesis = vi.fn(async (prompt: string) => {
        capturedPrompts.push(prompt);
        return makeModelCallResult(phaseOutputs[callIndex++] ?? "");
      }) as any;

      await applyIntegratedDecisionStack(
        makeSynthesisResult(PHASE_1_OUTPUT),
        "I have been asked to evaluate whether a company's strategy is sound, but the CEO clearly has emotional investment in it",
        makeLockedCtx(),
        null
      );

      // Phase 1: call 0 = stabilityPrompt (Phase 2), call 1 = pressurePrompt (Phase 3)
      expect(capturedPrompts.length).toBeGreaterThanOrEqual(2);

      const phase3Prompt = capturedPrompts[1];
      // Phase 3 prompt MUST contain the original Phase 1 unique marker
      expect(phase3Prompt).toContain(PHASE_1_UNIQUE_MARKER);
      // Phase 3 prompt MUST NOT contain the Phase 2 unique marker
      // (if it does, the accumulated output is being passed — the bug is back)
      expect(phase3Prompt).not.toContain(PHASE_2_UNIQUE_MARKER);
    });

    it("Phase 4 prompt does NOT include Phase 2 or Phase 3 output", async () => {
      const capturedPrompts: string[] = [];
      let callIndex = 0;
      const phaseOutputs = [PHASE_2_OUTPUT, PHASE_3_OUTPUT, PHASE_4_OUTPUT, PHASE_5_OUTPUT];

      __INTERNAL_decisionStackHooks.callSynthesis = vi.fn(async (prompt: string) => {
        capturedPrompts.push(prompt);
        return makeModelCallResult(phaseOutputs[callIndex++] ?? "");
      }) as any;

      await applyIntegratedDecisionStack(
        makeSynthesisResult(PHASE_1_OUTPUT),
        "Evaluate the CEO strategy",
        makeLockedCtx(),
        null
      );

      expect(capturedPrompts.length).toBeGreaterThanOrEqual(3);
      const phase4Prompt = capturedPrompts[2];

      // Phase 4 prompt MUST contain the original Phase 1 unique marker
      expect(phase4Prompt).toContain(PHASE_1_UNIQUE_MARKER);
      // Phase 4 prompt MUST NOT contain Phase 2 or Phase 3 unique markers
      expect(phase4Prompt).not.toContain(PHASE_2_UNIQUE_MARKER);
      expect(phase4Prompt).not.toContain(PHASE_3_UNIQUE_MARKER);
    });

    it("Phase 5 prompt does NOT include Phase 2, 3, or 4 output", async () => {
      const capturedPrompts: string[] = [];
      let callIndex = 0;
      const phaseOutputs = [PHASE_2_OUTPUT, PHASE_3_OUTPUT, PHASE_4_OUTPUT, PHASE_5_OUTPUT];

      __INTERNAL_decisionStackHooks.callSynthesis = vi.fn(async (prompt: string) => {
        capturedPrompts.push(prompt);
        return makeModelCallResult(phaseOutputs[callIndex++] ?? "");
      }) as any;

      await applyIntegratedDecisionStack(
        makeSynthesisResult(PHASE_1_OUTPUT),
        "Evaluate the CEO strategy",
        makeLockedCtx(),
        null
      );

      expect(capturedPrompts.length).toBeGreaterThanOrEqual(4);
      const phase5Prompt = capturedPrompts[3];

      // Phase 5 prompt MUST contain the original Phase 1 unique marker
      expect(phase5Prompt).toContain(PHASE_1_UNIQUE_MARKER);
      // Phase 5 prompt MUST NOT contain Phase 2, 3 unique markers
      expect(phase5Prompt).not.toContain(PHASE_2_UNIQUE_MARKER);
      expect(phase5Prompt).not.toContain(PHASE_3_UNIQUE_MARKER);
    });

    it("Phase 2 prompt correctly uses Phase 1 output (baseline check)", async () => {
      const capturedPrompts: string[] = [];
      let callIndex = 0;
      const phaseOutputs = [PHASE_2_OUTPUT, PHASE_3_OUTPUT, PHASE_4_OUTPUT, PHASE_5_OUTPUT];

      __INTERNAL_decisionStackHooks.callSynthesis = vi.fn(async (prompt: string) => {
        capturedPrompts.push(prompt);
        return makeModelCallResult(phaseOutputs[callIndex++] ?? "");
      }) as any;

      await applyIntegratedDecisionStack(
        makeSynthesisResult(PHASE_1_OUTPUT),
        "Evaluate the CEO strategy",
        makeLockedCtx(),
        null
      );

      const phase2Prompt = capturedPrompts[0];
      // Phase 2 prompt must contain Phase 1 content (it's the stability test of Phase 1)
      expect(phase2Prompt).toContain(PHASE_1_UNIQUE_MARKER);
    });
  });

  describe("hard output cap — enforced in the real pipeline", () => {
    it("final output is capped at DECISION_STACK_MAX_OUTPUT_CHARS when phases each return ~20KB", async () => {
      // Simulate inflated phase outputs — each ~20KB
      const BLOATED_PHASE_OUTPUT_BASE = "CONFIDENCE SCORE: 80\nSTABILITY VERDICT: STABLE\nREVERSAL THRESHOLD: Revenue drops below $1M for 2 consecutive quarters.\nVOLATILITY LEVEL: MEDIUM\n" + "X".repeat(20_000);
      const BLOATED_PRESSURE_OUTPUT = "RESILIENCE SCORE: 60\nPRESSURE VERDICT: MODERATE\nBREAKPOINT: Competitor captures 3+ key accounts within 90 days.\n" + "Y".repeat(20_000);
      const BLOATED_COMMITMENT_OUTPUT = "EXECUTION READINESS SCORE: 70\nCOMMITMENT VERDICT: CONDITIONAL\nIRREVERSIBILITY: Q2 capital allocation.\nFAILURE ACCOUNTABILITY: CEO.\n" + "Z".repeat(20_000);
      const BLOATED_MONITORING_OUTPUT = "DECISION STATUS: CONDITIONAL\nSYSTEM STATE: MONITORING\nREQUIRED ACTION: Validate assumptions.\nTIME SENSITIVITY: 30 days.\n" + "W".repeat(20_000);

      let callIndex = 0;
      const phaseOutputs = [
        BLOATED_PHASE_OUTPUT_BASE,
        BLOATED_PRESSURE_OUTPUT,
        BLOATED_COMMITMENT_OUTPUT,
        BLOATED_MONITORING_OUTPUT,
      ];

      __INTERNAL_decisionStackHooks.callSynthesis = vi.fn(async () => {
        return makeModelCallResult(phaseOutputs[callIndex++] ?? "");
      }) as any;

      const result = await applyIntegratedDecisionStack(
        makeSynthesisResult(PHASE_1_OUTPUT),
        "Evaluate the CEO strategy",
        makeLockedCtx(),
        null
      );

      // Four phases each adding ~20KB on top of a ~500B Phase 1 = ~80KB total
      // The cap must have fired and the output must not exceed the hard limit.
      // Task #1597: the old "[OUTPUT CAP REACHED]" trailer was an internal protocol
      // string that could leak into public output. It has been replaced by a
      // structured JSON audit event emitted to console.error. The truncated output
      // is now a clean slice at DECISION_STACK_MAX_OUTPUT_CHARS with no embedded marker.
      expect(result.synthesizedOutput.length).toBeLessThanOrEqual(DECISION_STACK_MAX_OUTPUT_CHARS);
      // Confirm no internal cap marker leaks into the public-facing synthesized output.
      expect(result.synthesizedOutput).not.toContain("[OUTPUT CAP REACHED");
      expect(result.synthesizedOutput).not.toContain("OUTPUT CAP REACHED");
    });

    it("normal output (five phases, ~1–3KB each) is NOT truncated", async () => {
      let callIndex = 0;
      const phaseOutputs = [PHASE_2_OUTPUT, PHASE_3_OUTPUT, PHASE_4_OUTPUT, PHASE_5_OUTPUT];

      __INTERNAL_decisionStackHooks.callSynthesis = vi.fn(async () => {
        return makeModelCallResult(phaseOutputs[callIndex++] ?? "");
      }) as any;

      const result = await applyIntegratedDecisionStack(
        makeSynthesisResult(PHASE_1_OUTPUT),
        "Evaluate the CEO strategy",
        makeLockedCtx(),
        null
      );

      // Normal output should be well under the cap and must NOT contain any cap marker.
      expect(result.synthesizedOutput).not.toContain("[OUTPUT CAP REACHED");
      expect(result.synthesizedOutput.length).toBeLessThan(DECISION_STACK_MAX_OUTPUT_CHARS);
    });
  });

  describe("decision stack skips for non-decision input", () => {
    it("returns result unchanged when output has no DECISION: section", async () => {
      const mockFn = vi.fn();
      __INTERNAL_decisionStackHooks.callSynthesis = mockFn as any;

      const inputOutput = "This is a factual analysis with no decision section.";
      const result = await applyIntegratedDecisionStack(
        makeSynthesisResult(inputOutput),
        "What is the capital of France?",
        makeLockedCtx(),
        null
      );

      // callSynthesis must never be called — the stack is a no-op for non-decision inputs
      expect(mockFn).not.toHaveBeenCalled();
      expect(result.synthesizedOutput).toBe(inputOutput);
    });
  });
});
