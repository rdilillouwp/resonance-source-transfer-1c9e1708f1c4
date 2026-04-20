import { describe, test, expect } from "vitest";
import { resolveFinalPublicAnswer } from "../../server/lib/runtime/final-answer-resolver";
import { PLAIN_LANGUAGE_WITHHOLD_MESSAGE } from "../../server/lib/runtime/ades-containment";

const SUBSTANTIVE_BASELINE = "MEMORANDUM\n\n" + "X".repeat(1500);

describe("resolveFinalPublicAnswer — Task #825 provisional baseline fallback", () => {
  // ── Hard-withhold precedence ─────────────────────────────────────────────
  // The provisional fallback MUST NOT fire when the hard-withhold gate trips.
  // When the system has decided to withhold (FAILED_PHASE_GATE /
  // FAILED_INTEGRITY_GATE) the canonical 371-char Plain Language Withhold is
  // returned regardless of whether a substantive baseline exists.
  test("hard-withhold ALWAYS wins over provisional fallback (even with substantive baseline)", () => {
    const result = resolveFinalPublicAnswer({
      synthesizedOutput: null,
      publicDecisionOutput: null,
      standardOutput: SUBSTANTIVE_BASELINE,
      routeProfile: "research_analysis_evidence",
      integrityScore: 0,
      passedPhaseCount: 0,
      totalRoutePhases: 6,
    });
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
    expect(result.finalPublicAnswer).toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);
  });

  test("hard-withhold wins on integrity-only failure (some phases passed but integrity below floor)", () => {
    const result = resolveFinalPublicAnswer({
      synthesizedOutput: null,
      publicDecisionOutput: null,
      standardOutput: SUBSTANTIVE_BASELINE,
      routeProfile: "research_analysis_evidence",
      integrityScore: 10,
      passedPhaseCount: 3,
      totalRoutePhases: 6,
    });
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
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
