/**
 * Task #2512 — verified-phase rescue rung gate tests.
 *
 * The `_synthIsEmpty` gate in `final-answer-resolver.ts` determines whether
 * the verified-phase rescue rung is attempted. Before this task the gate used
 * `=== 0` (falsy check), which meant a degraded 5–199 char synthesis body
 * silently blocked rescue. The fix raises the floor to 200 chars — matching
 * the quality floor the rescue *candidate* is required to exceed.
 *
 * Tests are in two layers:
 *   1. Gate-logic unit tests — directly compute the gate condition using the
 *      same three-part predicate, exercising all four scenarios.
 *   2. E2E rescue-fires test — feeds `resolveFinalPublicAnswer` a short
 *      synthesis with a valid phase body and asserts rescue succeeded.
 */
import { describe, it, expect, vi } from "vitest";
import {
  isCannedNoUsableAnswerEnvelope,
  CANNED_NO_USABLE_ANSWER_LEAD,
} from "../../shared/source-precedence";

// ── Mock the admin validators so the resolver can be imported ───────────────
vi.mock("../../server/lib/admin-access-control/validators", () => ({
  validateNoAdminLeak: () => {},
  validatePublicSerializerBoundaryStrict: () => ({ valid: true, errors: [] }),
  validatePublicDecisionAllowlist: () => ({ valid: true, errors: [] }),
  AdminDataLeakDetected: class extends Error {},
  PublicSerializerBoundaryViolation: class extends Error {},
  SynthesisAdminLeakdetected: class extends Error {},
  validatePublicSerializerBoundaryDeep: () => ({ valid: true, errors: [] }),
  validateSynthesisInputGuard: () => ({ valid: true, errors: [] }),
}));

// ── Constants matching the production code ───────────────────────────────────
const RESCUE_ATTEMPT_FLOOR = 200;

/** Compute the same `_synthIsEmpty` predicate used in final-answer-resolver. */
function synthIsEmpty(s: string | null | undefined): boolean {
  return (
    !s ||
    s.trim().length < RESCUE_ATTEMPT_FLOOR ||
    isCannedNoUsableAnswerEnvelope(s)
  );
}

/**
 * A valid decision-shaped phase body that passes validateVerifiedPhaseRecoveryArtifact:
 * ≥ 200 chars, reasoning links, uncertainty boundary, actionable payoff, keyword overlap
 * with the `userInput` used in the E2E tests below ("How do I stop abandoning my projects?").
 */
const VALID_PHASE_BODY =
  "DECISION: Prioritize defining clear project alignment with personal values " +
  "and establish external accountability systems immediately.\n\n" +
  "This recurring pattern of abandoning projects stems from a mix of persistent " +
  "lack of discipline and unclear alignment between chosen projects and deeper " +
  "personal values. The critical solution is to ensure projects resonate strongly " +
  "with a defined purpose, paired with systems of accountability that reinforce " +
  "consistent action. Confidence in this conclusion is high, rooted in the direct " +
  "acknowledgment of cyclical behavior and the expressed desire for meaningful completion.\n\n" +
  "BOTTOM LINE: You must focus on how projects align with your intrinsic goals, " +
  "combined with establishing structured accountability systems to maintain " +
  "commitment. Without clarity on purpose or external mechanisms to prevent " +
  "disengagement, the pattern of early abandonment will persist.";

/** A canned-no-usable-answer envelope (exactly as produced by buildWithheldFinalAnswer). */
const CANNED_BODY =
  `${CANNED_NO_USABLE_ANSWER_LEAD} Unfortunately the run did not produce a usable answer body. ` +
  `To receive a complete answer, please attempt a successful re-run, or additional context.`;

// ── Layer 1: gate-logic unit tests ──────────────────────────────────────────

describe("_synthIsEmpty gate logic (Task #2512)", () => {
  it("null synthesis → synthIsEmpty=true (rescue attempted)", () => {
    expect(synthIsEmpty(null)).toBe(true);
  });

  it("empty string synthesis → synthIsEmpty=true (rescue attempted)", () => {
    expect(synthIsEmpty("")).toBe(true);
  });

  it("short degraded synthesis (< 200 chars, not canned) → synthIsEmpty=true (rescue attempted)", () => {
    expect(synthIsEmpty("Error.")).toBe(true);
    expect(synthIsEmpty("None.")).toBe(true);
    expect(synthIsEmpty("A".repeat(199))).toBe(true);
  });

  it("canned-no-usable-answer envelope → synthIsEmpty=true (rescue attempted)", () => {
    expect(synthIsEmpty(CANNED_BODY)).toBe(true);
  });

  it("valid synthesis exactly at floor (200 chars) → synthIsEmpty=false (rescue skipped)", () => {
    // 200 chars trimmed — at the floor, not below it.
    const atFloor = "A".repeat(RESCUE_ATTEMPT_FLOOR);
    expect(atFloor.trim().length).toBe(RESCUE_ATTEMPT_FLOOR);
    expect(synthIsEmpty(atFloor)).toBe(false);
  });

  it("valid synthesis above floor (> 200 chars) → synthIsEmpty=false (rescue skipped)", () => {
    expect(synthIsEmpty(VALID_PHASE_BODY)).toBe(false);
    expect(synthIsEmpty("X".repeat(500))).toBe(false);
  });
});

// ── Layer 2: E2E rescue-fires test ──────────────────────────────────────────

describe("verified-phase rescue rung fires for short synthesis (Task #2512)", () => {
  it("short degraded synthesis with a valid phase body → rescue fires → phase output used", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );

    // Use a decision-shaped prompt that matches the advisory body (same as in
    // rescue-copout-gate.test.ts which verifies this exact combination succeeds).
    // With the old gate (=== 0) a non-empty short synthesis skipped rescue.
    // With the fixed gate (< 200) it is treated as empty and rescue fires.
    const result = resolveFinalPublicAnswer({
      sessionId: 2512001,
      // Degraded synthesis: non-empty but < 200 chars → gate must treat as empty
      synthesizedOutput: "Error processing request.",
      publicDecisionOutput: null,
      standardOutput: null,
      lastVerifiedPhaseOutput: VALID_PHASE_BODY,
      userInput: "How do I stop abandoning my projects?",
      routeProfile: "decision_clear_action" as const,
      confidenceBand: "MODERATE",
      safetyBlocked: false,
      structurallyIncoherent: false,
      strictWithholdReasonCode: null,
    });

    // Rescue rung fired and used the verified phase body
    expect(result.finalPublicAnswerSource).toBe("verified_phase_output");
  });

  it("valid synthesis (≥ 200 chars) with a valid phase body → rescue skipped → synth processed", async () => {
    const { resolveFinalPublicAnswer } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );

    const result = resolveFinalPublicAnswer({
      sessionId: 2512002,
      // Substantive synthesis ≥ 200 chars → gate treats as non-empty → rescue skipped
      synthesizedOutput: VALID_PHASE_BODY,
      publicDecisionOutput: null,
      standardOutput: null,
      lastVerifiedPhaseOutput: VALID_PHASE_BODY,
      userInput: "How do I stop abandoning my projects?",
      routeProfile: "decision_clear_action" as const,
      confidenceBand: "MODERATE",
      safetyBlocked: false,
      structurallyIncoherent: false,
      strictWithholdReasonCode: null,
    });

    // Rescue was not used — source must not be verified_phase_output
    expect(result.finalPublicAnswerSource).not.toBe("verified_phase_output");
  });
});
