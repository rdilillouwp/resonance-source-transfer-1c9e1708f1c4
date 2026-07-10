import { describe, test, expect } from "vitest";
import { resolveFinalPublicAnswer } from "../../server/lib/runtime/final-answer-resolver";
import { PLAIN_LANGUAGE_WITHHOLD_MESSAGE } from "../../server/lib/runtime/ades-containment";

const SUBSTANTIVE_BASELINE = "MEMORANDUM\n\n" + "X".repeat(1500);

describe("resolveFinalPublicAnswer — Task #825 provisional baseline fallback", () => {
  // ── Hard-withhold precedence ─────────────────────────────────────────────
  // The provisional fallback MUST NOT fire when the hard-withhold gate trips.
  // Historically (pre-Task #995) the hard-withhold gate always emitted the
  // canonical 371-char Plain Language Withhold with no recovery attempt.
  // Task #995 / #1929 (BUG-S3) / #2192 intentionally superseded that: on a
  // FAILED_PHASE_GATE / FAILED_INTEGRITY_GATE trip, the resolver now always
  // attempts advisory recovery before emitting any canned withhold. For a
  // non-decision-family route (e.g. "research_analysis_evidence") with no
  // decision-shaped prompt, that recovery resolves through the deterministic
  // non-decision-advisory body builder (`tryNonDecisionPersonalAdvisoryRecovery`)
  // and delivers "advisory_recovery" instead of withholding. The canned
  // withhold is now only reachable when recovery is genuinely exhausted
  // (e.g. safetyBlocked / structurallyIncoherent / subjectMissingBeyondRecovery,
  // or a decision-family route whose recovery attempt itself fails).
  // What remains invariant — and is still asserted below — is that the raw
  // SUBSTANTIVE_BASELINE standardOutput must never leak through as
  // "provisional_baseline_fallback" at this gate; advisory recovery wins first.
  test("hard-withhold gate routes through advisory recovery, not the canned withhold or provisional fallback", () => {
    const result = resolveFinalPublicAnswer({
      synthesizedOutput: null,
      publicDecisionOutput: null,
      standardOutput: SUBSTANTIVE_BASELINE,
      routeProfile: "research_analysis_evidence",
      integrityScore: 0,
      passedPhaseCount: 0,
      totalRoutePhases: 6,
    });
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswer).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);
    expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");
  });

  test("hard-withhold gate routes through advisory recovery on integrity-only failure too (some phases passed but integrity below floor)", () => {
    const result = resolveFinalPublicAnswer({
      synthesizedOutput: null,
      publicDecisionOutput: null,
      standardOutput: SUBSTANTIVE_BASELINE,
      routeProfile: "research_analysis_evidence",
      integrityScore: 10,
      passedPhaseCount: 3,
      totalRoutePhases: 6,
    });
    expect(result.finalPublicAnswerSource).toBe("advisory_recovery");
    expect(result.resolvedOutputStatus).toBe("delivered");
    expect(result.finalPublicAnswer).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);
    expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");
  });

  test("does NOT fall back on decision_ethics_tradeoff route (refusal contract preserved)", () => {
    const result = resolveFinalPublicAnswer({
      synthesizedOutput: "too short",
      publicDecisionOutput: "too short",
      standardOutput: SUBSTANTIVE_BASELINE,
      routeProfile: "decision_ethics_tradeoff",
      integrityScore: 100,
      passedPhaseCount: 6,
      totalRoutePhases: 6,
    });
    expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");
  });

  test("does NOT fall back when standardOutput is itself the canned withhold", () => {
    const result = resolveFinalPublicAnswer({
      synthesizedOutput: "too short",
      publicDecisionOutput: "too short",
      standardOutput: PLAIN_LANGUAGE_WITHHOLD_MESSAGE,
      routeProfile: "research_analysis_evidence",
      integrityScore: 100,
      passedPhaseCount: 6,
      totalRoutePhases: 6,
    });
    expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");
  });

  test("does NOT fall back when standardOutput contains a non-deliverable sentinel", () => {
    const contaminated = SUBSTANTIVE_BASELINE + "\n\nades_blocking_withhold_required";
    const result = resolveFinalPublicAnswer({
      synthesizedOutput: "too short",
      publicDecisionOutput: "too short",
      standardOutput: contaminated,
      routeProfile: "research_analysis_evidence",
      integrityScore: 100,
      passedPhaseCount: 6,
      totalRoutePhases: 6,
    });
    expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");
  });

  test("does NOT fall back when standardOutput is too short (under 1000 chars)", () => {
    const result = resolveFinalPublicAnswer({
      synthesizedOutput: "too short",
      publicDecisionOutput: "too short",
      standardOutput: "Brief baseline answer.",
      routeProfile: "research_analysis_evidence",
      integrityScore: 100,
      passedPhaseCount: 6,
      totalRoutePhases: 6,
    });
    expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");
  });

  test("default behavior unchanged when standardOutput is omitted", () => {
    const result = resolveFinalPublicAnswer({
      synthesizedOutput: "too short",
      publicDecisionOutput: "too short",
      routeProfile: "research_analysis_evidence",
      integrityScore: 100,
      passedPhaseCount: 6,
      totalRoutePhases: 6,
    });
    expect(result.finalPublicAnswerSource).not.toBe("provisional_baseline_fallback");
  });

  test("end-of-resolver fallback fires when hard-gate is clear but both certified candidates fail validation", () => {
    // No hard-withhold gate trip (passed phases + high integrity), but
    // candidates structurally fail (e.g., canonical shell parse failure).
    const result = resolveFinalPublicAnswer({
      synthesizedOutput: "too short",
      publicDecisionOutput: "too short",
      standardOutput: SUBSTANTIVE_BASELINE,
      routeProfile: "research_analysis_evidence",
      integrityScore: 100,
      passedPhaseCount: 6,
      totalRoutePhases: 6,
    });
    expect(result.finalPublicAnswerSource).toBe("provisional_baseline_fallback");
    expect(result.resolvedOutputStatus).toBe("delivered_provisional");
    expect(result.finalPublicAnswer).toContain("Provisional — Not Certified");
    expect(result.finalPublicAnswer).toContain("MEMORANDUM");
  });
});
