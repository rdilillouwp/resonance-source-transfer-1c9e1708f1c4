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
import {
  CANNED_NO_USABLE_ANSWER_LEAD,
} from "../../shared/source-precedence";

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

  test("ADES-contaminated body on a NON-decision route → rejected, falls through STRICTLY to withhold_message (Task #1244 acceptance)", async () => {
    // ─── Canonical Task #1244 §"Done looks like" acceptance ──────────────────
    // Per the plan: "ADES-marker negative fixture → rescue rung must
    // reject AND fall through to `withhold_message`." This is the strict
    // assertion that pins the resolver's own contract — no recovery
    // delegation, no advisory escape hatch, no compromise: a contaminated
    // verified-phase body on a non-decision route MUST land at
    // `withhold_message` with the contaminated text fully suppressed.
    //
    // The companion test below pins the documented Task #995 × Task #1244
    // policy interaction for decision-shaped prompts (where the safe-
    // decision recovery contract legitimately routes to advisory_recovery
    // with a synthetic SAFE body, NOT the contaminated text).
    const result = resolveFinalPublicAnswer({
      sessionId: 140,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      userInput: "Tell me about vendor A's posture this quarter.",
      routeProfile: "general",
      confidenceBand: "LOW",
      safetyBlocked: false,
      structurallyIncoherent: false,
      strictWithholdReasonCode: null,
      lastVerifiedPhaseOutput: ADES_CONTAMINATED_BODY,
    });
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
    // Hard-block leak: the contaminated body must not reach the user.
    expect(result.finalPublicAnswer ?? "").not.toContain(
      "ades_blocking_withhold_required",
    );
  });

  test("ADES-contaminated body on a DECISION route → rescue rejected, Task #995 safe-decision recovery contract may route to advisory_recovery (with SAFE body)", async () => {
    const result = resolveFinalPublicAnswer({
      sessionId: 143,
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
    // ─── Documented policy interaction (Task #995 × Task #1244) ─────────────
    // The Task #1244 rescue rung itself rejects the contaminated body
    // (assertion: source ≠ verified_phase_output). What happens NEXT on
    // decision-shaped prompts is governed by the EXISTING Task #995
    // safe-decision recovery contract (decision-recovery-contract.ts):
    // it may route to `advisory_recovery` with a synthetic SAFE recovery
    // body (NOT the ADES text). Both `withhold_message` and
    // `advisory_recovery` are explicit safe terminal states; what is
    // FORBIDDEN is for the contaminated body to leak — pinned below.
    expect(result.finalPublicAnswerSource).not.toBe("verified_phase_output");
    expect(["withhold_message", "advisory_recovery"]).toContain(
      result.finalPublicAnswerSource,
    );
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

  test("cross-phase-blocker (strictWithholdReasonCode set) + empty synth + substantive verified-phase body → rescue rung does NOT fire", async () => {
    // ─── Code-review comment #2 (Round 3 follow-up) ─────────────────────────
    // Pin the gate semantics under a contradiction/finalization blocker.
    // When the runtime has set a strict withhold reason code (e.g.
    // WITHHELD_CROSS_PHASE_CONTRADICTION, WITHHELD_DECISION_ENFORCEMENT,
    // WITHHELD_INFRASTRUCTURE), the rescue rung's per-call gate
    // `!strictWithholdReasonCode` MUST short-circuit and prevent any
    // verified-phase promotion — even with an otherwise-substantive,
    // contamination-free body and on a non-ethics decision route. This
    // protects the canonical-publication contract: a strict blocker is
    // an authoritative withhold signal and the rescue body must NEVER
    // be allowed to escape past it.
    //
    // Three blocker codes are exercised below. The negative assertion
    // is identical for each: source MUST NOT be "verified_phase_output".
    for (const blocker of [
      "WITHHELD_CROSS_PHASE_CONTRADICTION",
      "WITHHELD_DECISION_ENFORCEMENT",
      "WITHHELD_INFRASTRUCTURE",
    ] as const) {
      const result = resolveFinalPublicAnswer({
        sessionId: 144,
        synthesizedOutput: null,
        publicDecisionOutput: null,
        userInput: "Should I sign the contract with vendor A on Friday?",
        routeProfile: "decision_clear_action",
        confidenceBand: "MODERATE",
        safetyBlocked: false,
        structurallyIncoherent: false,
        strictWithholdReasonCode: blocker,
        lastVerifiedPhaseOutput: VERIFIED_PHASE_BODY,
      });
      expect(result.finalPublicAnswerSource).not.toBe("verified_phase_output");
      // Defense-in-depth: the verified-phase body itself must not appear
      // in the user-facing answer when a strict blocker is active.
      expect(result.finalPublicAnswer ?? "").not.toContain("vendor A");
    }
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

  test("canned envelope as synthesizedOutput + substantive verified-phase body → rescue fires (Task #1986)", async () => {
    // Regression: grief-01 session 31535 — phase_7 failed, 9 downstream
    // phases blocked, synthesizer had too little material and emitted the
    // canned "I can't release a reliable answer" envelope (201 chars).
    // The prior _synthIsEmpty check was null/whitespace-only, so it saw a
    // non-null 201-char string and skipped rescue entirely. The user got a
    // hard withheld on a grief question despite 5 real passing phases.
    //
    // Fix: isCannedNoUsableAnswerEnvelope(synthesizedOutput) is now a third
    // disjunct in _synthIsEmpty — canned ≡ null for rescue eligibility.
    const CANNED_ENVELOPE =
      `${CANNED_NO_USABLE_ANSWER_LEAD}\n\nWhy: the run did not produce a usable answer body\n\n` +
      `What would be needed: a successful re-run, or additional context that lets the analysis ground its answer`;

    const result = resolveFinalPublicAnswer({
      sessionId: 31535,
      synthesizedOutput: CANNED_ENVELOPE,
      publicDecisionOutput: null,
      userInput: "My father died three months ago and I still can't function. Is this normal?",
      routeProfile: "personal_advisory_reflection",
      confidenceBand: "LOW",
      safetyBlocked: false,
      structurallyIncoherent: false,
      strictWithholdReasonCode: null,
      lastVerifiedPhaseOutput: VERIFIED_PHASE_BODY,
    });

    expect(result.finalPublicAnswerSource).toBe("verified_phase_output");
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswer).toContain("vendor A");
  });
});
