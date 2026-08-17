/**
 * Task #1226 Fix #1 — narrow decision-ethics crash guard.
 *
 * The `capSentence` and `capitalize` helpers in
 * `server/lib/runtime/decision-recovery.ts` previously assumed their
 * input was either falsy (handled by `if (!s) return s`) or contained
 * at least one non-whitespace character. A whitespace-only string slips
 * past the truthiness check, gets `.trim()`-ed to "", and then the
 * subsequent `out[0].toUpperCase()` threw `TypeError: Cannot read
 * properties of undefined (reading 'toUpperCase')`. Because the helpers
 * sit on the decision-ethics route hot path (recovery bottom line,
 * conditional commit, next-step), one degenerate string from upstream
 * candidate shaping crashed the entire phase loop.
 *
 * These tests exercise the public `buildAdvisoryRecoveryArtifact` entry
 * point with the worst-case degenerate inputs that previously triggered
 * the crash, asserting it now returns a valid AdvisoryArtifact instead
 * of throwing.
 */
import { describe, it, expect } from "vitest";
import { buildAdvisoryRecoveryArtifact } from "../../server/lib/runtime/decision-recovery";

describe("decision-recovery — narrow guard against degenerate-input crash (Task #1226 Fix #1)", () => {
  it("does not throw when assumptions[0] is a whitespace-only string", () => {
    const ctx = {
      promptText: "Should I switch jobs given my current situation?",
      decisionShape: { kind: "binary_choice" } as never,
      missingInputs: ["family_constraints"],
      assumptions: ["   "], // ← previously crashed capSentence after stripLeadingClause
      confidenceBand: "MODERATE" as const,
    };
    expect(() => buildAdvisoryRecoveryArtifact(ctx)).not.toThrow();
    const artifact = buildAdvisoryRecoveryArtifact(ctx);
    expect(artifact).toBeDefined();
    expect(typeof artifact.bottomLine).toBe("string");
    expect(artifact.bottomLine.length).toBeGreaterThan(0);
  });

  it("does not throw when missingInputs[0] is a whitespace-only string (next-step path)", () => {
    const ctx = {
      promptText: "Should I take this job offer or stay where I am?",
      decisionShape: { kind: "binary_choice" } as never,
      missingInputs: [" "], // ← previously crashed capSentence in pickNextAction
      assumptions: ["the offer is competitive"],
      confidenceBand: "LOW" as const,
    };
    expect(() => buildAdvisoryRecoveryArtifact(ctx)).not.toThrow();
    const artifact = buildAdvisoryRecoveryArtifact(ctx);
    expect(artifact).toBeDefined();
  });

  it("does not throw when preBakedDecisionDrivers contains a whitespace-only entry (lean path)", () => {
    const ctx = {
      promptText: "Should I take the new role or stay in my current one?",
      decisionShape: { kind: "binary_choice" } as never,
      missingInputs: ["compensation_details"],
      assumptions: ["both options are viable"],
      preBakedDecisionDrivers: ["   "], // ← previously crashed capSentence in pickLean
      confidenceBand: "MODERATE" as const,
    };
    expect(() => buildAdvisoryRecoveryArtifact(ctx)).not.toThrow();
    const artifact = buildAdvisoryRecoveryArtifact(ctx);
    expect(artifact).toBeDefined();
  });

  it("does not throw when supportSignals[0] is whitespace (capitalize null-deref path)", () => {
    const ctx = {
      promptText: "Should I delegate this task or do it myself given the timeline?",
      decisionShape: { kind: "binary_choice" } as never,
      missingInputs: ["team_capacity"],
      supportSignals: ["   "], // ← capitalize() called on signal text
      assumptions: ["the deadline is fixed"],
      confidenceBand: "MODERATE" as const,
    };
    expect(() => buildAdvisoryRecoveryArtifact(ctx)).not.toThrow();
    const artifact = buildAdvisoryRecoveryArtifact(ctx);
    expect(artifact).toBeDefined();
  });

  it("does not throw on the WORST-CASE: every nullable string field is whitespace", () => {
    const ctx = {
      promptText: "Decide between option A and option B in the current context.",
      decisionShape: { kind: "binary_choice" } as never,
      missingInputs: ["   "],
      assumptions: ["   "],
      supportSignals: ["   "],
      weaknessSignals: ["   "],
      preBakedDecisionDrivers: ["   "],
      confidenceBand: "LOW" as const,
    };
    expect(() => buildAdvisoryRecoveryArtifact(ctx)).not.toThrow();
    const artifact = buildAdvisoryRecoveryArtifact(ctx);
    expect(artifact).toBeDefined();
    // Even with worst-case input, the artifact must have the
    // schema-required fields populated so the route's downstream
    // gate validation passes.
    expect(typeof artifact.bottomLine).toBe("string");
    expect(Array.isArray(artifact.decisionDrivers)).toBe(true);
    expect(artifact.decisionDrivers.length).toBeGreaterThanOrEqual(2);
  });
});
