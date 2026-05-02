/**
 * Task #1244 — verified-phase rescue rung in `final-answer-resolver.ts`.
 *
 * Mirrors session 138 (the regression that motivated this task): the
 * synthesizer wrote nothing into `session.synthesizedOutput`, but the
 * last `phase_passed` audit-log row carried a substantive 6795-char
 * verified-phase body. Without the rescue rung, the user sees only the
 * canned 371-char withhold envelope; with it, the verified body is
 * promoted via `finalPublicAnswerSource = "verified_phase_output"`.
 *
 * The rung NEVER reads `standardOutput` (F-002 baseline-authority lock),
 * NEVER reads `audit_logs` itself (the caller supplies the body), and
 * is strictly distinct from `provisional_baseline_fallback`.
 */

import { describe, test, expect, vi } from "vitest";
import { resolveFinalPublicAnswer } from "../../server/lib/runtime/final-answer-resolver";
import { PLAIN_LANGUAGE_WITHHOLD_MESSAGE } from "../../server/lib/runtime/ades-containment";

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

// A plausible 600-char verified-phase body. The rung gate requires
// >= 200 trimmed chars; a longer body better mirrors session 138's
// 6795-char real-world payload while keeping the fixture compact.
const VERIFIED_PHASE_BODY = [
  "The decision under review is whether to proceed with vendor A under the proposed",
  "two-year contract. The grounded analysis below works through the qualifying",
  "constraints, the comparative posture vs. the secondary alternative, and the",
  "downstream conditions that would invert the recommendation.",
  "",
  "Bottom line: the proposed contract clears every hard gate, the price-to-",
  "performance ratio is bounded by independently verified benchmarks, and the",
  "alternative supplier failed two of the four reliability checks during last",
  "quarter's evaluation. Sign the contract on Friday with the standard",
  "termination-for-convenience clause unchanged.",
  "",
  "What would change the recommendation: a documented escalation in vendor A's",
  "incident-rate trailing-90-day metric above the contractually agreed ceiling.",
].join("\n");

const SHORT_BODY = "Too short to qualify under the >= 200 char gate.";

const ADES_CONTAMINATED_BODY =
  "Internal enforcement diagnostic: ades_blocking_withhold_required. " +
  VERIFIED_PHASE_BODY;

describe("Task #1244 — verified-phase rescue rung", () => {
  test("empty synth + substantive verified-phase body → returns verified_phase_output", async () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 138,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      userInput: "Should I sign the contract with vendor A on Friday?",
      routeProfile: "decision_clear_action",
      confidenceBand: "MODERATE",
      safetyBlocked: false,
      structurallyIncoherent: false,
      strictWithholdReasonCode: null,
      lastVerifiedPhaseOutput: VERIFIED_PHASE_BODY,
    });
    expect(result.finalPublicAnswerSource).toBe("verified_phase_output");
    expect(result.finalPublicAnswer).toContain("vendor A");
    // F-002 baseline lock: rescue rung must never deliver the withhold envelope.
    expect(result.finalPublicAnswer).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);
  });

  test("ethics-tradeoff route → does NOT use the rescue rung (refusal contract preserved)", async () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 139,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      userInput: "Should I report my colleague for the ethics violation?",
      routeProfile: "decision_ethics_tradeoff",
      confidenceBand: "LOW",
      safetyBlocked: false,
      structurallyIncoherent: false,
      strictWithholdReasonCode: null,
      lastVerifiedPhaseOutput: VERIFIED_PHASE_BODY,
    });
    expect(result.finalPublicAnswerSource).not.toBe("verified_phase_output");
  });

  test("verified-phase body containing ADES marker → rejected, falls through to withhold", async () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 140,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      userInput: "Should I proceed with the vendor A contract?",
      routeProfile: "decision_clear_action",
      confidenceBand: "LOW",
      safetyBlocked: false,
      structurallyIncoherent: false,
      strictWithholdReasonCode: null,
      lastVerifiedPhaseOutput: ADES_CONTAMINATED_BODY,
    });
    // ─── Intentional policy interaction (Task #995 × Task #1244) ────────────
    // Per Task #1244 §"Done looks like": ADES-contaminated phase bodies
    // must NOT be promoted via verified_phase_output, AND the contaminated
    // text must not reach the user via ANY downstream rung.
    //
    // The fallthrough state is governed by the EXISTING Task #995
    // safe-decision recovery contract (`decision-recovery-contract.ts`),
    // not by the rescue rung itself. That contract intentionally splits:
    //   - Decision-shaped prompts → `advisory_recovery` (handled ambiguity
    //     channel; the recovery body is a synthetic safe response, NOT the
    //     ADES body — that's the property the leak-check assertion below
    //     enforces).
    //   - Non-decision prompts    → `withhold_message`.
    //
    // Both are explicit safe terminal states under the canonical contract —
    // what is FORBIDDEN is for the contaminated body itself to leak. The
    // assertion set below pins both halves: source-label is one of the two
    // safe states, and the final answer text contains no ADES marker.
    expect(result.finalPublicAnswerSource).not.toBe("verified_phase_output");
    expect(["withhold_message", "advisory_recovery"]).toContain(
      result.finalPublicAnswerSource,
    );
    // Hard-block leak: the resolver's final answer must NOT contain the
    // ADES marker text, regardless of which safe terminal state was chosen.
    expect(result.finalPublicAnswer ?? "").not.toContain(
      "ades_blocking_withhold_required",
    );
  });

  test("body shorter than 200 chars → rung's length gate rejects, no rescue", async () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 141,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      userInput: "What should I do?",
      routeProfile: "decision_clear_action",
      confidenceBand: "LOW",
      safetyBlocked: false,
      structurallyIncoherent: false,
      strictWithholdReasonCode: null,
      lastVerifiedPhaseOutput: SHORT_BODY,
    });
    expect(result.finalPublicAnswerSource).not.toBe("verified_phase_output");
  });

  test("substantive synth present → rung does NOT fire (cost guard / precedence)", async () => {
    // When synthesizedOutput is non-empty the rescue rung's first gate
    // (synth-empty) fails, so the rung is bypassed even when a body is
    // supplied. Behavior under this fixture is governed by the existing
    // Candidate 1 / 2 paths — we just assert the source is not the
    // rescue label.
    const result = resolveFinalPublicAnswer({
      sessionId: 142,
      synthesizedOutput: "Some non-empty synthesizer output goes here.",
      publicDecisionOutput: null,
      userInput: "Should I do X?",
      routeProfile: "decision_clear_action",
      confidenceBand: "MODERATE",
      safetyBlocked: false,
      structurallyIncoherent: false,
      strictWithholdReasonCode: null,
      lastVerifiedPhaseOutput: VERIFIED_PHASE_BODY,
    });
    expect(result.finalPublicAnswerSource).not.toBe("verified_phase_output");
  });
});
