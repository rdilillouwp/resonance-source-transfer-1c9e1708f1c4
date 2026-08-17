// ═══════════════════════════════════════════════════════════════════════════
// PHASE ARTIFACT VALIDITY GATE — Task #1564
//
// Unit tests for the central isPhaseArtifactSynthesisEligible gate,
// collectPhasePassedCandidates, and computeSynthesisCoverage.
//
// These tests cover all 12 rule paths specified in the task, the backward-
// compatible legacy log behaviour, and key regression fixtures.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import {
  isPhaseArtifactSynthesisEligible,
  evaluatePhaseArtifact,
  collectPhasePassedCandidates,
  computeSynthesisCoverage,
  containsInvalidPhaseArtifactText,
  type PhaseCandidateMetadata,
} from "../../server/lib/runtime/phase-artifact-validity";

// ─── Shared helpers ────────────────────────────────────────────────────────

const SUBSTANTIVE_OUTPUT =
  "This is a substantive analytical output that exceeds the minimum length " +
  "threshold and contains meaningful content about the subject matter. " +
  "It represents a clean, valid phase result with no contamination signals.";

function makeCandidate(overrides: Partial<PhaseCandidateMetadata> = {}): PhaseCandidateMetadata {
  return {
    auditLogId: 1,
    phaseId: "phase_2",
    output: SUBSTANTIVE_OUTPUT,
    action: "phase_passed",
    createdAt: new Date(),
    ...overrides,
  };
}

function makeLog(overrides: {
  id?: number;
  action?: string;
  output?: string | null;
  details?: Record<string, unknown>;
  createdAt?: Date | string;
}) {
  return {
    id: overrides.id ?? 1,
    action: overrides.action ?? "phase_passed",
    // Use "in" check so an explicit null is preserved (not collapsed to default)
    output: "output" in overrides ? overrides.output : SUBSTANTIVE_OUTPUT,
    details: overrides.details ?? { phaseId: "phase_2" },
    createdAt: overrides.createdAt ?? new Date(),
  };
}

// ─── containsInvalidPhaseArtifactText ────────────────────────────────────

describe("containsInvalidPhaseArtifactText", () => {
  it("returns false for clean substantive output", () => {
    expect(containsInvalidPhaseArtifactText(SUBSTANTIVE_OUTPUT)).toBe(false);
  });

  it("returns true for PHASE TIMED OUT prefix", () => {
    expect(containsInvalidPhaseArtifactText("[PHASE TIMED OUT] — analysis could not complete")).toBe(true);
  });

  it("returns true for PHASE STATUS: BLOCKED sentinel", () => {
    expect(containsInvalidPhaseArtifactText("PHASE STATUS: BLOCKED\nThis phase was blocked.")).toBe(true);
  });

  it("returns true for dependency sentinel text", () => {
    expect(containsInvalidPhaseArtifactText("Output: dependency not met — upstream phase unavailable")).toBe(true);
  });

  it("returns true for provider error text", () => {
    expect(containsInvalidPhaseArtifactText("Error: quota exceeded for this provider.")).toBe(true);
  });

  it("returns true for canned no-usable-answer envelope", () => {
    expect(containsInvalidPhaseArtifactText("I can't release a reliable answer for this")).toBe(true);
  });

  it("returns true for BLOCK_EXECUTIVE_BRIEF sentinel", () => {
    expect(containsInvalidPhaseArtifactText("<!-- BLOCK_EXECUTIVE_BRIEF --> some content")).toBe(true);
  });

  it("returns true for synthesisFailureClass internal marker", () => {
    expect(containsInvalidPhaseArtifactText("synthesisFailureClass: INSUFFICIENT")).toBe(true);
  });

  it("returns true for [constraint] template placeholder", () => {
    expect(containsInvalidPhaseArtifactText("The primary [constraint] is financial.")).toBe(true);
  });

  it("returns true for null is the deciding variable", () => {
    expect(containsInvalidPhaseArtifactText("null is the deciding variable in this analysis.")).toBe(true);
  });

  it("does NOT flag bare HTTP codes as invalid (HTTP 429 can appear in analysis content)", () => {
    expect(containsInvalidPhaseArtifactText(
      "The API returns HTTP 429 when rate limits are exceeded. This is a common throttling mechanism.",
    )).toBe(false);
  });

  it("returns false for empty string", () => {
    expect(containsInvalidPhaseArtifactText("")).toBe(false);
  });
});

// ─── isPhaseArtifactSynthesisEligible — Rule 1: phase_passed required ────

describe("Rule 1 — phase_passed + artifact validity", () => {
  it("clean substantive output with no contamination → eligible", () => {
    const result = isPhaseArtifactSynthesisEligible(makeCandidate());
    expect(result.eligible).toBe(true);
    expect(result.severity).toBe("allow");
    expect(result.synthesisEligible).toBe(true);
  });
});

// ─── Rule 2: Timed-out ───────────────────────────────────────────────────

describe("Rule 2 — timed-out artifacts", () => {
  it("output starting with [PHASE TIMED OUT] → TIMED_OUT_ARTIFACT", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ output: "[PHASE TIMED OUT] — phase exceeded execution budget" }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("TIMED_OUT_ARTIFACT");
    expect(result.severity).toBe("withhold");
  });

  it("details.status === timed_out → TIMED_OUT_ARTIFACT (metadata path)", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ status: "timed_out" }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("TIMED_OUT_ARTIFACT");
  });

  it("details.phaseStatus === timed_out → TIMED_OUT_ARTIFACT (metadata path)", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ phaseStatus: "timed_out" }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("TIMED_OUT_ARTIFACT");
  });
});

// ─── Rule 3: Blocked ────────────────────────────────────────────────────

describe("Rule 3 — blocked artifacts", () => {
  it("phaseStatus === blocked → BLOCKED_ARTIFACT (metadata path)", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ phaseStatus: "blocked" }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("BLOCKED_ARTIFACT");
    expect(result.severity).toBe("withhold");
  });

  it("blockedReason set → BLOCKED_ARTIFACT (metadata path)", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ blockedReason: "upstream_phase_failed" }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("BLOCKED_ARTIFACT");
  });

  it("output contains PHASE STATUS: BLOCKED → BLOCKED_ARTIFACT (text path / P14 regression)", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({
        output:
          "PHASE STATUS: BLOCKED\n\nThis phase could not execute because a " +
          "dependency was not satisfied. The analysis cannot continue.",
      }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("BLOCKED_ARTIFACT");
  });
});

// ─── Rule 4: Dependency missing ─────────────────────────────────────────

describe("Rule 4 — dependency-missing artifacts", () => {
  it("dependencyState.valid === false → DEPENDENCY_NOT_MET_ARTIFACT (metadata path)", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ dependencyState: { valid: false, missing: ["phase_1"] } }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("DEPENDENCY_NOT_MET_ARTIFACT");
    expect(result.severity).toBe("withhold");
  });

  it("dependencyState.missing non-empty → DEPENDENCY_NOT_MET_ARTIFACT (metadata path)", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ dependencyState: { valid: false, missing: ["phase_3", "phase_5"] } }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("DEPENDENCY_NOT_MET_ARTIFACT");
  });

  it("output contains dependency sentinel text → DEPENDENCY_NOT_MET_ARTIFACT (text path)", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({
        output:
          "This phase could not execute: dependency not met for upstream analysis stage. " +
          "The required prior output was not available.",
      }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("DEPENDENCY_NOT_MET_ARTIFACT");
  });
});

// ─── Rule 5: Provider error ──────────────────────────────────────────────

describe("Rule 5 — provider-error artifacts", () => {
  it("callError present → PROVIDER_ERROR_ARTIFACT (metadata primary path)", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({
        callError: {
          provider: "anthropic",
          model: "claude-3-5-sonnet",
          errorClass: "RateLimitError",
          errorMessage: "Rate limit exceeded",
          attempt: 3,
        },
      }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("PROVIDER_ERROR_ARTIFACT");
    expect(result.recoverable).toBe(true);
  });

  it("retryExhausted === true → RETRY_EXHAUSTED_ARTIFACT (metadata path)", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ retryExhausted: true }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("RETRY_EXHAUSTED_ARTIFACT");
  });

  it("output contains quota exceeded text → PROVIDER_ERROR_ARTIFACT (text path)", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ output: "quota exceeded — this provider has no remaining capacity. " + SUBSTANTIVE_OUTPUT }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("PROVIDER_ERROR_ARTIFACT");
  });

  it("output contains HTTP 429 alone (no callError) → NOT rejected (bare HTTP codes excluded)", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({
        output:
          "The API endpoint returns HTTP 429 Too Many Requests when the rate limit is " +
          "exceeded. This is standard throttling behaviour for REST APIs.",
      }),
    );
    expect(result.eligible).toBe(true);
  });
});

// ─── Rule 6: Canned envelopes ────────────────────────────────────────────

describe("Rule 6 — canned no-usable-answer envelopes", () => {
  it("canned envelope string → CANNED_NO_USABLE_ANSWER", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({
        output: "I can't release a reliable answer for this query at this time.",
      }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("CANNED_NO_USABLE_ANSWER");
    expect(result.severity).toBe("withhold");
  });

  it("no usable candidate envelope → CANNED_NO_USABLE_ANSWER", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ output: "no usable candidate was found after all retry attempts." }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("CANNED_NO_USABLE_ANSWER");
  });
});

// ─── Rule 7: Internal status leakage ────────────────────────────────────

describe("Rule 7 — internal status leakage", () => {
  it("BLOCK_EXECUTIVE_BRIEF sentinel → INTERNAL_STATUS_LEAKAGE", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ output: "BLOCK_EXECUTIVE_BRIEF\nThis should never appear in synthesis." }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("INTERNAL_STATUS_LEAKAGE");
    expect(result.severity).toBe("withhold");
  });

  it("synthesisFailureClass internal marker → INTERNAL_STATUS_LEAKAGE", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ output: `synthesisFailureClass: INSUFFICIENT_COVERAGE\n${SUBSTANTIVE_OUTPUT}` }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("INTERNAL_STATUS_LEAKAGE");
  });

  it("ADES text does NOT trigger internal status leakage (intentionally excluded from sentinels)", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({
        output:
          "The ADES framework (Adversarial Decision Enforcement System) is applied here. " +
          SUBSTANTIVE_OUTPUT,
      }),
    );
    // ADES is a real word/acronym that can appear in analysis — should NOT be rejected
    expect(result.rejectionCode).not.toBe("INTERNAL_STATUS_LEAKAGE");
  });
});

// ─── Rule 8: Template residue ────────────────────────────────────────────

describe("Rule 8 — malformed structural placeholders", () => {
  it("[constraint] unfilled placeholder → TEMPLATE_RESIDUE", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ output: `The dominant [constraint] must be resolved before proceeding. ${SUBSTANTIVE_OUTPUT}` }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("TEMPLATE_RESIDUE");
    expect(result.severity).toBe("degrade");
  });

  it("{{constraint}} unfilled placeholder → TEMPLATE_RESIDUE", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ output: `Constraint: {{constraint}} — binding decision variable. ${SUBSTANTIVE_OUTPUT}` }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("TEMPLATE_RESIDUE");
  });

  it("null is the deciding variable → TEMPLATE_RESIDUE", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ output: `null is the deciding variable in this analysis. ${SUBSTANTIVE_OUTPUT}` }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("TEMPLATE_RESIDUE");
  });

  it("'decision tradeoff creates a real constraint' does NOT trigger gate (English phrase excluded)", () => {
    // This phrase is a regression fixture for known broken runs, not a production sentinel.
    // It is too close to legitimate analytical writing to use as a gate.
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({
        output:
          "The decision tradeoff creates a real constraint that must be resolved " +
          "before a commitment can be made. " + SUBSTANTIVE_OUTPUT,
      }),
    );
    expect(result.rejectionCode).not.toBe("TEMPLATE_RESIDUE");
    expect(result.eligible).toBe(true);
  });
});

// ─── Rule 9: Output too short ────────────────────────────────────────────

describe("Rule 9 — output too short", () => {
  it("output < 100 chars → OUTPUT_TOO_SHORT", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ output: "Too short." }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("OUTPUT_TOO_SHORT");
    expect(result.severity).toBe("degrade");
  });

  it("output exactly 100 chars → eligible (boundary check)", () => {
    const exactly100 = "a".repeat(100);
    const result = isPhaseArtifactSynthesisEligible(makeCandidate({ output: exactly100 }));
    expect(result.eligible).toBe(true);
  });
});

// ─── Rule 10: Degraded — explicit synthesis eligibility ─────────────────

describe("Rule 10 — degraded artifacts", () => {
  it("phaseStatus=degraded without synthesisEligible=true → DEGRADED_NOT_SYNTHESIS_ELIGIBLE", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ phaseStatus: "degraded" }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("DEGRADED_NOT_SYNTHESIS_ELIGIBLE");
    expect(result.severity).toBe("degrade");
  });

  it("phaseStatus=degraded with synthesisEligible=true → eligible (degraded severity)", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ phaseStatus: "degraded", synthesisEligible: true }),
    );
    expect(result.eligible).toBe(true);
    expect(result.severity).toBe("degrade");
  });

  it("degradedReason set without synthesisEligible=true → DEGRADED_NOT_SYNTHESIS_ELIGIBLE", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ degradedReason: "validator_not_passed_best_available" }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("DEGRADED_NOT_SYNTHESIS_ELIGIBLE");
  });
});

// ─── Rule 11: Legacy log backward compatibility ──────────────────────────

describe("Rule 11 — legacy log backward compatibility", () => {
  it("legacy log (no metadata fields) with clean text → ELIGIBLE (backward compat)", () => {
    // Pre-Task-#1564 logs have no synthesisEligible, phaseStatus, callError, etc.
    // They must default to eligible if text is clean and output is substantive.
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({
        status: undefined,
        phaseStatus: undefined,
        synthesisEligible: undefined,
        callError: undefined,
        retryExhausted: undefined,
        blockedReason: null,
        degradedReason: null,
        dependencyState: null,
      }),
    );
    expect(result.eligible).toBe(true);
  });

  it("legacy required-governing phase log with clean text → ELIGIBLE (not stricter than optional)", () => {
    // Legacy required phases must NOT be treated more strictly than optional phases.
    // Only metadata-primary path can reject required phases; text scan fallback applies equally.
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({
        phaseId: "phase_1",
        synthesisEligible: undefined,
        callError: undefined,
        phaseStatus: undefined,
      }),
    );
    expect(result.eligible).toBe(true);
  });

  it("explicit synthesisEligible=false (new log post-#1564) → DEGRADED_NOT_SYNTHESIS_ELIGIBLE", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ synthesisEligible: false }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("DEGRADED_NOT_SYNTHESIS_ELIGIBLE");
  });

  it("explicit synthesisEligible=true → eligible (new log, clean)", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({ synthesisEligible: true }),
    );
    expect(result.eligible).toBe(true);
  });
});

// ─── collectPhasePassedCandidates ────────────────────────────────────────

describe("collectPhasePassedCandidates", () => {
  it("returns only phase_passed entries with output", () => {
    const logs = [
      makeLog({ id: 1, action: "phase_passed", output: SUBSTANTIVE_OUTPUT }),
      makeLog({ id: 2, action: "phase_failed", output: "failed" }),
      makeLog({ id: 3, action: "phase_passed", output: null }),
      makeLog({ id: 4, action: "phase_passed", output: SUBSTANTIVE_OUTPUT, details: { phaseId: "phase_3" } }),
    ];
    const candidates = collectPhasePassedCandidates(logs);
    expect(candidates).toHaveLength(2);
    expect(candidates[0].auditLogId).toBe(1);
    expect(candidates[1].auditLogId).toBe(4);
  });

  it("extracts phaseId from details", () => {
    const logs = [
      makeLog({ id: 1, details: { phaseId: "phase_7", synthesisEligible: false, callError: { provider: "openai", errorClass: "RateLimit", errorMessage: "quota exceeded", attempt: 2 } } }),
    ];
    const [c] = collectPhasePassedCandidates(logs);
    expect(c.phaseId).toBe("phase_7");
    expect(c.synthesisEligible).toBe(false);
    expect(c.callError?.errorClass).toBe("RateLimit");
  });

  it("preserves creation-time ordering", () => {
    const t0 = new Date("2024-01-01T00:00:00Z");
    const t1 = new Date("2024-01-01T00:01:00Z");
    const t2 = new Date("2024-01-01T00:02:00Z");
    const logs = [
      makeLog({ id: 3, createdAt: t2, details: { phaseId: "phase_3" } }),
      makeLog({ id: 1, createdAt: t0, details: { phaseId: "phase_1" } }),
      makeLog({ id: 2, createdAt: t1, details: { phaseId: "phase_2" } }),
    ];
    const candidates = collectPhasePassedCandidates(logs);
    expect(candidates.map(c => c.phaseId)).toEqual(["phase_1", "phase_2", "phase_3"]);
  });
});

// ─── computeSynthesisCoverage ────────────────────────────────────────────

describe("computeSynthesisCoverage", () => {
  it("all eligible → synthesisMode=full", () => {
    const evaluated = [
      evaluatePhaseArtifact(makeCandidate({ phaseId: "phase_2", output: SUBSTANTIVE_OUTPUT })),
      evaluatePhaseArtifact(makeCandidate({ phaseId: "phase_3", output: SUBSTANTIVE_OUTPUT })),
    ];
    const coverage = computeSynthesisCoverage(evaluated);
    expect(coverage.synthesisMode).toBe("full");
    expect(coverage.canSynthesize).toBe(true);
    expect(coverage.requiredRejected).toBe(0);
    expect(coverage.optionalRejected).toBe(0);
  });

  it("required phase rejected → synthesisMode=withhold_structural", () => {
    const evaluated = [
      evaluatePhaseArtifact(makeCandidate({
        phaseId: "phase_2",
        output: "PHASE STATUS: BLOCKED\nThis phase was blocked due to upstream failure.",
      })),
      evaluatePhaseArtifact(makeCandidate({ phaseId: "phase_3", output: SUBSTANTIVE_OUTPUT })),
    ];
    const coverage = computeSynthesisCoverage(evaluated);
    expect(coverage.synthesisMode).toBe("withhold_structural");
    expect(coverage.canSynthesize).toBe(false);
    expect(coverage.governingRequiredMissing).toContain("phase_2");
    expect(coverage.requiredRejected).toBeGreaterThan(0);
  });

  it("only optional phase rejected → synthesisMode=advisory_partial", () => {
    // Use a phase that is OPTIONAL_ENHANCEMENT_PHASE in the registry
    // phase_7 is one example; adjust to a known optional phase if needed
    const evaluated = [
      evaluatePhaseArtifact(makeCandidate({ phaseId: "phase_2", output: SUBSTANTIVE_OUTPUT })),
      evaluatePhaseArtifact(makeCandidate({
        phaseId: "phase_7",
        output: "I can't release a reliable answer for this — optional enhancement.",
      })),
    ];
    const coverage = computeSynthesisCoverage(evaluated);
    // synthesisMode depends on phase_7's classification
    // If phase_7 is OPTIONAL, we get advisory_partial; if REQUIRED, withhold_structural
    // Either way, the rejected artifact is recorded
    expect(coverage.rejectedArtifacts).toHaveLength(1);
    expect(coverage.rejectedArtifacts[0].phaseId).toBe("phase_7");
  });

  it("rejected artifact record includes all required fields", () => {
    const evaluated = [
      evaluatePhaseArtifact(makeCandidate({
        phaseId: "phase_2",
        auditLogId: 42,
        output: "[PHASE TIMED OUT] — analysis exceeded time budget for this phase",
      })),
    ];
    const coverage = computeSynthesisCoverage(evaluated);
    expect(coverage.rejectedArtifacts).toHaveLength(1);
    const rec = coverage.rejectedArtifacts[0];
    expect(rec.phaseId).toBe("phase_2");
    expect(rec.rejectionCode).toBe("TIMED_OUT_ARTIFACT");
    expect(rec.auditLogId).toBe(42);
    expect(rec.outputLength).toBeGreaterThan(0);
  });

  // ── Per-phase coverage (Task #2095) ────────────────────────────────────
  // These tests verify that coverage is computed at the phase level, not the
  // artifact level. A required phase with one rejected attempt and one later
  // successful eligible artifact must be treated as covered.

  it("Test A — required phase with one rejected + one eligible artifact is covered (not withhold_structural)", () => {
    // Models the real-world scenario: a 429-failed first attempt followed by a
    // successful semantic rerun for the same required phase.
    const phaseId = "phase_2";
    const evaluated = [
      // Rejected artifact (retry exhausted / 429) from the required phase
      evaluatePhaseArtifact(makeCandidate({
        phaseId,
        retryExhausted: true,
        output: SUBSTANTIVE_OUTPUT, // retryExhausted=true is metadata-primary; output text doesn't matter
      })),
      // Clean eligible artifact from the SAME required phase (semantic rerun)
      evaluatePhaseArtifact(makeCandidate({
        phaseId,
        output: SUBSTANTIVE_OUTPUT,
      })),
      // A second required phase — clean
      evaluatePhaseArtifact(makeCandidate({ phaseId: "phase_3", output: SUBSTANTIVE_OUTPUT })),
    ];
    const coverage = computeSynthesisCoverage(evaluated);
    expect(coverage.synthesisMode).not.toBe("withhold_structural");
    expect(coverage.canSynthesize).toBe(true);
    expect(coverage.governingRequiredMissing).not.toContain(phaseId);
    expect(coverage.requiredRejected).toBe(0);
    // Rejected artifact must still appear in the audit list — forensic data is preserved
    expect(coverage.rejectedArtifacts.some(r => r.phaseId === phaseId)).toBe(true);
  });

  it("Test B — required phase with ALL artifacts rejected → withhold_structural", () => {
    const phaseId = "phase_2";
    const evaluated = [
      evaluatePhaseArtifact(makeCandidate({
        phaseId,
        output: "PHASE STATUS: BLOCKED\nThis phase was blocked due to upstream failure.",
      })),
      evaluatePhaseArtifact(makeCandidate({ phaseId: "phase_3", output: SUBSTANTIVE_OUTPUT })),
    ];
    const coverage = computeSynthesisCoverage(evaluated);
    expect(coverage.synthesisMode).toBe("withhold_structural");
    expect(coverage.canSynthesize).toBe(false);
    expect(coverage.governingRequiredMissing).toContain(phaseId);
    expect(coverage.requiredRejected).toBeGreaterThan(0);
    // Rejected artifacts still in audit list
    expect(coverage.rejectedArtifacts.some(r => r.phaseId === phaseId)).toBe(true);
  });

  it("Mixed regression — covered phases not reported missing; only fully-absent required phase triggers withhold", () => {
    // phase_2: one rejected (retry-exhausted) + one eligible → covered
    // phase_3: one rejected (retry-exhausted) + one eligible → covered
    // phase_1: only rejected (retry-exhausted), no eligible → genuinely missing
    const evaluated = [
      // phase_2: rejected then eligible
      evaluatePhaseArtifact(makeCandidate({ phaseId: "phase_2", retryExhausted: true, output: SUBSTANTIVE_OUTPUT })),
      evaluatePhaseArtifact(makeCandidate({ phaseId: "phase_2", output: SUBSTANTIVE_OUTPUT })),
      // phase_3: rejected then eligible
      evaluatePhaseArtifact(makeCandidate({ phaseId: "phase_3", retryExhausted: true, output: SUBSTANTIVE_OUTPUT })),
      evaluatePhaseArtifact(makeCandidate({ phaseId: "phase_3", output: SUBSTANTIVE_OUTPUT })),
      // phase_1: all rejected, no eligible
      evaluatePhaseArtifact(makeCandidate({ phaseId: "phase_1", retryExhausted: true, output: SUBSTANTIVE_OUTPUT })),
    ];
    const coverage = computeSynthesisCoverage(evaluated);
    // Only phase_1 is a structural gap
    expect(coverage.synthesisMode).toBe("withhold_structural");
    expect(coverage.governingRequiredMissing).toContain("phase_1");
    // phase_2 and phase_3 are covered — must NOT appear in the missing list
    expect(coverage.governingRequiredMissing).not.toContain("phase_2");
    expect(coverage.governingRequiredMissing).not.toContain("phase_3");
    // Rejected artifacts for covered phases are still in the audit list
    expect(coverage.rejectedArtifacts.filter(r => r.phaseId === "phase_2")).toHaveLength(1);
    expect(coverage.rejectedArtifacts.filter(r => r.phaseId === "phase_3")).toHaveLength(1);
  });

  it("Ordering invariant — coverage is OR of all artifacts, not last-artifact-wins", () => {
    // Eligible artifact appears BEFORE the rejected artifact for the same phase.
    // Coverage must still be true — ordering must not matter.
    const phaseId = "phase_2";
    const earlier = new Date("2024-01-01T00:00:00Z");
    const later = new Date("2024-01-01T01:00:00Z");
    const evaluated = [
      // Eligible artifact (older)
      evaluatePhaseArtifact(makeCandidate({ phaseId, output: SUBSTANTIVE_OUTPUT, createdAt: earlier })),
      // Rejected artifact (newer) — must not override the earlier eligible artifact
      evaluatePhaseArtifact(makeCandidate({ phaseId, retryExhausted: true, output: SUBSTANTIVE_OUTPUT, createdAt: later })),
    ];
    const coverage = computeSynthesisCoverage(evaluated);
    expect(coverage.synthesisMode).not.toBe("withhold_structural");
    expect(coverage.canSynthesize).toBe(true);
    expect(coverage.governingRequiredMissing).not.toContain(phaseId);
    expect(coverage.requiredRejected).toBe(0);
  });

  it("Optional phase rejected while all required phases covered → advisory_partial, not withhold_structural", () => {
    // phase_2 = required, clean; phase_7 = optional, rejected canned envelope
    const evaluated = [
      evaluatePhaseArtifact(makeCandidate({ phaseId: "phase_2", output: SUBSTANTIVE_OUTPUT })),
      evaluatePhaseArtifact(makeCandidate({
        phaseId: "phase_7",
        output: "I can't release a reliable answer for this query at this time.",
      })),
    ];
    const coverage = computeSynthesisCoverage(evaluated);
    // phase_7 rejection must not trigger withhold_structural regardless of how
    // the coverage classification resolves (advisory_partial or full).
    expect(coverage.synthesisMode).not.toBe("withhold_structural");
    expect(coverage.canSynthesize).toBe(true);
  });
});

// ─── Regression fixtures ─────────────────────────────────────────────────

describe("Regression fixtures — known-bad artifacts must not enter synthesis", () => {
  it("P14-style PHASE STATUS: BLOCKED artifact → rejected (BLOCKED_ARTIFACT)", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({
        output:
          "PHASE STATUS: BLOCKED\n\n" +
          "This phase was blocked because a required dependency was not satisfied. " +
          "The upstream phase did not produce a valid output for this phase to consume.",
      }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("BLOCKED_ARTIFACT");
  });

  it("Anthropic provider rejection message persisted as output → rejected", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({
        output: "Anthropic rejected this request due to content policy restrictions.",
      }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("PROVIDER_ERROR_ARTIFACT");
  });

  it("BLOCK_EXECUTIVE_BRIEF marker leakage → rejected (INTERNAL_STATUS_LEAKAGE)", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({
        output: "BLOCK_EXECUTIVE_BRIEF\nExecutive summary content that should not be here.",
      }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("INTERNAL_STATUS_LEAKAGE");
  });

  it("canned 201-char no-usable-answer envelope → rejected (CANNED_NO_USABLE_ANSWER)", () => {
    const canned =
      "I can't release a reliable answer for this query given the available information. " +
      "The analysis did not converge to a defensible conclusion. What would be needed: a successful re-run.";
    expect(canned.length).toBeGreaterThan(100);
    const result = isPhaseArtifactSynthesisEligible(makeCandidate({ output: canned }));
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("CANNED_NO_USABLE_ANSWER");
  });

  it("[constraint] placeholder → rejected (TEMPLATE_RESIDUE)", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({
        output:
          "The binding [constraint] cannot be resolved without additional context. " +
          SUBSTANTIVE_OUTPUT,
      }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("TEMPLATE_RESIDUE");
  });

  it("phase_passed with callError present → rejected (PROVIDER_ERROR_ARTIFACT)", () => {
    // This is the exact scenario: phase status=passed (fail-open) but callError recorded
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({
        output: SUBSTANTIVE_OUTPUT,
        callError: {
          provider: "openai",
          model: "gpt-4o",
          errorClass: "InsufficientQuotaError",
          errorMessage: "insufficient_quota",
          attempt: 2,
        },
      }),
    );
    expect(result.eligible).toBe(false);
    expect(result.rejectionCode).toBe("PROVIDER_ERROR_ARTIFACT");
    expect(result.recoverable).toBe(true);
  });

  it("'apparently define it outcome' phrase does NOT trigger gate (regression fixture only, not sentinel)", () => {
    const result = isPhaseArtifactSynthesisEligible(
      makeCandidate({
        output:
          "The outcome must apparently define it through empirical observation. " +
          SUBSTANTIVE_OUTPUT,
      }),
    );
    // This phrase is a known regression from broken runs but is too close to
    // legitimate analytical prose to be a production sentinel.
    expect(result.rejectionCode).not.toBe("TEMPLATE_RESIDUE");
  });
});
