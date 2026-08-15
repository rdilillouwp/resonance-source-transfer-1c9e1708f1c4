// ═══════════════════════════════════════════════════════════════════════════
// G2 — Spine integrity remains mandatory in inevitable decision mode
//
// Collective cognition treats inevitability as an additive decision-emphasis
// overlay. It no longer skips spine extraction, goal validation, ECPE, route
// adaptation, or invariant extraction. Missing spine evidence therefore remains
// fail-closed even when decisionInevitable/executionOverrideApplied is active.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi } from "vitest";

// Mock storage before importing finalization-gate to prevent DB connections at
// module load time. extractTrustInputsFromAI is a pure synchronous function and
// never calls storage itself, but the module-level import must resolve cleanly.
vi.mock("../../../server/storage", () => ({
  storage: {
    getSession: vi.fn(async () => null),
    updateSessionAdaptiveIntelligence: vi.fn(async () => {}),
    createAuditLog: vi.fn(async () => {}),
    getAuditLogs: vi.fn(async () => []),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
    updateSessionRuntimeLayers: vi.fn().mockResolvedValue(undefined),
    updateSessionDisplayMode: vi.fn().mockResolvedValue(undefined),
    writeOutputFinalizationLedger: vi.fn().mockResolvedValue(undefined),
  },
}));

import { extractTrustInputsFromAI } from "../../../server/lib/runtime/finalization-gate";
import { isCertificationForbidden } from "../../../server/lib/runtime/phase-classification";
import { cleanTrustAi, FULL_COVERAGE } from "./fixtures";

describe("G2 — spine integrity in inevitable decision mode", () => {
  it("decisionInevitable=true + absent spine records → fail closed", () => {
    // Inevitable mode no longer skips spine extraction. Missing evidence is a
    // genuine integrity gap and must block certification.
    const ai: Record<string, unknown> = { ...cleanTrustAi(), decisionInevitable: true };
    delete ai["spineIntegrityResult"];

    const trust = extractTrustInputsFromAI(ai);
    expect(trust, "extractTrustInputsFromAI must return non-null for cognition-grade AI blob").not.toBeNull();
    const cert = isCertificationForbidden(trust!, FULL_COVERAGE);
    expect(cert.forbidden).toBe(true);
    expect(cert.reasons).toContain("spine_integrity_failed_or_absent");
  });

  it("executionOverrideApplied=true + absent spine records → fail closed", () => {
    // The decision overlay changes emphasis only; it does not waive cognition evidence.
    const ai: Record<string, unknown> = { ...cleanTrustAi(), executionOverrideApplied: true };
    delete ai["spineIntegrityResult"];

    const trust = extractTrustInputsFromAI(ai);
    expect(trust).not.toBeNull();
    const cert = isCertificationForbidden(trust!, FULL_COVERAGE);
    expect(cert.forbidden).toBe(true);
    expect(cert.reasons).toContain("spine_integrity_failed_or_absent");
  });

  it("regression pin: absent spine WITHOUT inevitable mode → fail-closed default still fires", () => {
    // Baseline fail-closed behavior remains unchanged for ordinary sessions.
    const ai: Record<string, unknown> = { ...cleanTrustAi() };
    delete ai["spineIntegrityResult"];

    const trust = extractTrustInputsFromAI(ai);
    expect(trust).not.toBeNull();
    const cert = isCertificationForbidden(trust!, FULL_COVERAGE);
    expect(cert.forbidden).toBe(true);
    expect(cert.reasons).toContain("spine_integrity_failed_or_absent");
  });

  it("regression pin: inevitable mode + actual hard-failed spine → still blocked (exemption does not excuse real failures)", () => {
    // A written hard failure remains blocking regardless of decision emphasis.
    const ai: Record<string, unknown> = {
      ...cleanTrustAi(),
      decisionInevitable: true,
      spineIntegrityResult: { passed: false, enforcement_verdict: "fail" },
      spineIntegrityHistory: [{ passed: false, enforcement_verdict: "fail" }],
    };

    const trust = extractTrustInputsFromAI(ai);
    expect(trust).not.toBeNull();
    const cert = isCertificationForbidden(trust!, FULL_COVERAGE);
    expect(cert.forbidden).toBe(true);
    expect(cert.reasons).toContain("spine_integrity_failed_or_absent");
  });

  it("inevitable mode + degraded spine (soft-demote) → still eligible for certification", () => {
    // A degraded spine (enforcement_verdict="degraded") is "usable with caveats" —
    // not a hard fail. Task #1397 confirmed degraded does not block cert. Inevitable
    // mode doesn't change this; the degraded path should remain cert-eligible.
    const ai: Record<string, unknown> = {
      ...cleanTrustAi(),
      decisionInevitable: true,
      spineIntegrityResult: { passed: false, enforcement_verdict: "degraded" },
      spineIntegrityHistory: [{ passed: false, enforcement_verdict: "degraded" }],
    };

    const trust = extractTrustInputsFromAI(ai);
    expect(trust).not.toBeNull();
    const cert = isCertificationForbidden(trust!, FULL_COVERAGE);
    expect(cert.forbidden).toBe(false);
    expect(cert.reasons).not.toContain("spine_integrity_failed_or_absent");
  });

  it("domain-hard-exclusion skip record for phase_8 with passing semantic + spine signals → cert allowed", () => {
    // When phase_8 is domain-hard-excluded (PhaseSkipRecord written, phase never ran),
    // phases 1-7 still ran and wrote passing semanticValidationResult + spineIntegrityResult
    // entries. The skip record in ai.skipRecords must NOT interfere with those passing signals.
    const ai: Record<string, unknown> = {
      ...cleanTrustAi(),
      skipRecords: [
        {
          phaseId: "phase_8",
          classification: "REQUIRED_ENFORCEMENT_PHASE",
          reason: "domain_hard_exclusion",
          trustImpact: "domain_contamination_suppressed",
        },
      ],
      // semanticValidationResult.passed=true and spineIntegrityResult.passed=true
      // are present in cleanTrustAi() — they represent the passing signals from
      // the phases (1-7) that ran normally before phase_8's exclusion.
    };

    const trust = extractTrustInputsFromAI(ai);
    expect(trust).not.toBeNull();
    const cert = isCertificationForbidden(trust!, FULL_COVERAGE);
    expect(cert.forbidden).toBe(false);
    expect(cert.reasons).not.toContain("semantic_validation_failed_or_absent");
    expect(cert.reasons).not.toContain("spine_integrity_failed_or_absent");
  });
});
