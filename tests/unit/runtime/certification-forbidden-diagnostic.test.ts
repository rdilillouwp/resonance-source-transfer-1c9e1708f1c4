/**
 * Task #2830 — Certification-forbidden diagnostic telemetry tests.
 *
 * Verifies that `buildCertificationForbiddenDiagnosticBlockers` and
 * `emitCertificationForbiddenDiagnostic` produce the correct blocker
 * snapshot and emit both the audit event and the AI JSONB write.
 *
 * Test must compare diagnostic flags to the SAME values consumed by the real
 * `isCertificationForbidden` calculation — no formula duplication in helpers.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  buildCertificationForbiddenDiagnosticBlockers,
  emitCertificationForbiddenDiagnostic,
} from "../../../server/lib/runtime/finalization-gate";
import {
  isCertificationForbidden,
} from "../../../server/lib/runtime/phase-classification";
import type { TrustInputs, ExecutionCoverage } from "../../../server/lib/runtime/phase-classification";

// ── Storage mock ─────────────────────────────────────────────────────────────
vi.mock("../../../server/storage", () => ({
  storage: {
    createAuditLog: vi.fn().mockResolvedValue(undefined),
    updateSessionAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
  },
}));

// Import storage after the mock is registered
import { storage } from "../../../server/storage";

// ── Helpers ───────────────────────────────────────────────────────────────────

/** A TrustInputs value that passes every gate in isCertificationForbidden. */
function buildPassingTrustInputs(): TrustInputs {
  return {
    selection_mode: "single_clear",
    competing_hypothesis_count: 0,
    unresolved_major_hypothesis_conflict: false,
    adversarial_failure_unrepaired: false,
    critical_fragile_assumption_present: false,
    route_required_enforcement_skipped: false,
    final_conclusion_is_insufficient_evidence: false,
    uncertainty_level: "low",
    quality_gate_degraded: false,
    semantic_validation_passed: true,
    spine_integrity_passed: true,
    epistemic_grounding_passed: true,
    four_layer_enforcement_failed: false,
    accepted_unverified_claim: false,
    dvc_not_certified: false,
    claim_build_failed: false,
  };
}

/** A minimal ExecutionCoverage that does not add additional blockers. */
function buildPassingCoverage(): ExecutionCoverage {
  return {
    route_required_enforcement_skipped: false,
    enforcement_coverage_ratio: 1.0,
    required_phases_passed: 10,
    required_phases_total: 10,
    optional_phases_passed: 0,
    optional_phases_total: 0,
    degraded_grounding_phases: [],
  } as unknown as ExecutionCoverage;
}

const DEFAULT_SESSION_ID = 9999;
const NO_EXTRA_BLOCKERS = {
  fourLayerRunFailed: false,
  expoBlockCertification: false,
  falsePremiseMaterial: false,
};

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("buildCertificationForbiddenDiagnosticBlockers", () => {
  it("Case 1 — no blockers: all flags false, forbidden=false consistent with isCertificationForbidden", () => {
    const ti = buildPassingTrustInputs();
    const coverage = buildPassingCoverage();

    const certResult = isCertificationForbidden(ti, coverage);
    const blockers = buildCertificationForbiddenDiagnosticBlockers(ti, NO_EXTRA_BLOCKERS);

    // isCertificationForbidden must agree
    expect(certResult.forbidden).toBe(false);

    // All blocker flags must be false
    expect(blockers.unresolved_major_hypothesis_conflict).toBe(false);
    expect(blockers.adversarial_failure_unrepaired).toBe(false);
    expect(blockers.route_required_enforcement_skipped).toBe(false);
    expect(blockers.semantic_validation_failed_or_absent).toBe(false);
    expect(blockers.four_layer_enforcement_failed).toBe(false);
    expect(blockers.epistemic_grounding_failed_or_absent).toBe(false);
    expect(blockers.spine_integrity_failed_or_absent).toBe(false);
    expect(blockers.selection_mode_multi_outcome_unresolved).toBe(false);
    expect(blockers.selection_mode_selection_failed).toBe(false);
    expect(blockers.critical_fragile_assumption_present).toBe(false);
    expect(blockers.accepted_unverified_claim).toBe(false);
    expect(blockers.dvc_not_certified).toBe(false);
    expect(blockers.claim_build_failed).toBe(false);
    expect(blockers.four_layer_run_failed).toBe(false);
    expect(blockers.expo_block_certification).toBe(false);
    expect(blockers.false_authority_or_false_premise_material).toBe(false);
  });

  it("Case 2 — spine_integrity_passed=false: only spine_integrity_failed_or_absent=true, forbidden=true", () => {
    const ti = { ...buildPassingTrustInputs(), spine_integrity_passed: false };
    const coverage = buildPassingCoverage();

    const certResult = isCertificationForbidden(ti, coverage);
    const blockers = buildCertificationForbiddenDiagnosticBlockers(ti, NO_EXTRA_BLOCKERS);

    // isCertificationForbidden must agree that this blocks
    expect(certResult.forbidden).toBe(true);
    expect(certResult.reasons.some(r => r.includes("spine_integrity"))).toBe(true);

    // Only the spine flag should be true
    expect(blockers.spine_integrity_failed_or_absent).toBe(true);

    // All other core flags must be false
    expect(blockers.unresolved_major_hypothesis_conflict).toBe(false);
    expect(blockers.adversarial_failure_unrepaired).toBe(false);
    expect(blockers.route_required_enforcement_skipped).toBe(false);
    expect(blockers.semantic_validation_failed_or_absent).toBe(false);
    expect(blockers.four_layer_enforcement_failed).toBe(false);
    expect(blockers.epistemic_grounding_failed_or_absent).toBe(false);
    expect(blockers.selection_mode_multi_outcome_unresolved).toBe(false);
    expect(blockers.selection_mode_selection_failed).toBe(false);
    expect(blockers.critical_fragile_assumption_present).toBe(false);
    expect(blockers.accepted_unverified_claim).toBe(false);
    expect(blockers.dvc_not_certified).toBe(false);
    expect(blockers.claim_build_failed).toBe(false);
    expect(blockers.four_layer_run_failed).toBe(false);
    expect(blockers.expo_block_certification).toBe(false);
    expect(blockers.false_authority_or_false_premise_material).toBe(false);
  });

  it("Case 3 — four_layer_enforcement_failed=true: only four_layer_enforcement_failed=true, forbidden=true", () => {
    const ti = { ...buildPassingTrustInputs(), four_layer_enforcement_failed: true };
    const coverage = buildPassingCoverage();

    const certResult = isCertificationForbidden(ti, coverage);
    const blockers = buildCertificationForbiddenDiagnosticBlockers(ti, NO_EXTRA_BLOCKERS);

    expect(certResult.forbidden).toBe(true);
    expect(certResult.reasons.some(r => r.includes("four_layer"))).toBe(true);

    expect(blockers.four_layer_enforcement_failed).toBe(true);

    // All other core flags must be false
    expect(blockers.unresolved_major_hypothesis_conflict).toBe(false);
    expect(blockers.adversarial_failure_unrepaired).toBe(false);
    expect(blockers.route_required_enforcement_skipped).toBe(false);
    expect(blockers.semantic_validation_failed_or_absent).toBe(false);
    expect(blockers.epistemic_grounding_failed_or_absent).toBe(false);
    expect(blockers.spine_integrity_failed_or_absent).toBe(false);
    expect(blockers.selection_mode_multi_outcome_unresolved).toBe(false);
    expect(blockers.selection_mode_selection_failed).toBe(false);
    expect(blockers.critical_fragile_assumption_present).toBe(false);
    expect(blockers.accepted_unverified_claim).toBe(false);
    expect(blockers.dvc_not_certified).toBe(false);
    expect(blockers.claim_build_failed).toBe(false);
    expect(blockers.four_layer_run_failed).toBe(false);
    expect(blockers.expo_block_certification).toBe(false);
    expect(blockers.false_authority_or_false_premise_material).toBe(false);
  });

  it("Case 4 — multiple blockers: all true flags retained independently in both audit and AI JSONB", () => {
    const ti: TrustInputs = {
      ...buildPassingTrustInputs(),
      spine_integrity_passed: false,
      four_layer_enforcement_failed: true,
      unresolved_major_hypothesis_conflict: true,
      claim_build_failed: true,
    };
    const coverage = buildPassingCoverage();

    const certResult = isCertificationForbidden(ti, coverage);
    const blockers = buildCertificationForbiddenDiagnosticBlockers(ti, {
      fourLayerRunFailed: true,
      expoBlockCertification: false,
      falsePremiseMaterial: false,
    });

    expect(certResult.forbidden).toBe(true);

    // All active blockers must be true
    expect(blockers.spine_integrity_failed_or_absent).toBe(true);
    expect(blockers.four_layer_enforcement_failed).toBe(true);
    expect(blockers.unresolved_major_hypothesis_conflict).toBe(true);
    expect(blockers.claim_build_failed).toBe(true);
    expect(blockers.four_layer_run_failed).toBe(true);

    // Inactive flags must remain false
    expect(blockers.adversarial_failure_unrepaired).toBe(false);
    expect(blockers.route_required_enforcement_skipped).toBe(false);
    expect(blockers.semantic_validation_failed_or_absent).toBe(false);
    expect(blockers.epistemic_grounding_failed_or_absent).toBe(false);
    expect(blockers.selection_mode_multi_outcome_unresolved).toBe(false);
    expect(blockers.selection_mode_selection_failed).toBe(false);
    expect(blockers.critical_fragile_assumption_present).toBe(false);
    expect(blockers.accepted_unverified_claim).toBe(false);
    expect(blockers.dvc_not_certified).toBe(false);
    expect(blockers.expo_block_certification).toBe(false);
    expect(blockers.false_authority_or_false_premise_material).toBe(false);
  });
});

describe("emitCertificationForbiddenDiagnostic — storage writes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("Case 1 — forbidden=false: writes both audit event and AI JSONB with all-false blockers", async () => {
    const ti = buildPassingTrustInputs();
    const blockers = buildCertificationForbiddenDiagnosticBlockers(ti, NO_EXTRA_BLOCKERS);

    await emitCertificationForbiddenDiagnostic(
      DEFAULT_SESSION_ID,
      { forbidden: false },
      blockers,
    );

    const auditMock = vi.mocked(storage.createAuditLog);
    const aiMock = vi.mocked(storage.updateSessionAdaptiveIntelligence);

    expect(auditMock).toHaveBeenCalledOnce();
    const auditCall = auditMock.mock.calls[0][0];
    expect(auditCall.sessionId).toBe(DEFAULT_SESSION_ID);
    expect(auditCall.action).toBe("certification_forbidden_diagnostic");
    expect((auditCall.details as Record<string, unknown>).isCertificationForbidden).toBe(false);
    const auditBlockers = (auditCall.details as Record<string, unknown>).blockers as Record<string, boolean>;
    expect(Object.values(auditBlockers).every(v => v === false)).toBe(true);

    expect(aiMock).toHaveBeenCalledOnce();
    const aiCall = aiMock.mock.calls[0];
    expect(aiCall[0]).toBe(DEFAULT_SESSION_ID);
    const patch = aiCall[1] as Record<string, unknown>;
    expect(patch.certificationDiagnostic).toBeDefined();
    const diag = patch.certificationDiagnostic as {
      forbidden: boolean;
      recordedAt: string;
      blockers: Record<string, boolean>;
    };
    expect(diag.forbidden).toBe(false);
    expect(typeof diag.recordedAt).toBe("string");
    expect(diag.recordedAt.length).toBeGreaterThan(0);
    expect(Object.values(diag.blockers).every(v => v === false)).toBe(true);
  });

  it("Case 4 — multiple blockers: both audit event and AI JSONB retain independent true flags", async () => {
    const ti: TrustInputs = {
      ...buildPassingTrustInputs(),
      spine_integrity_passed: false,
      four_layer_enforcement_failed: true,
    };
    const blockers = buildCertificationForbiddenDiagnosticBlockers(ti, {
      fourLayerRunFailed: true,
      expoBlockCertification: true,
      falsePremiseMaterial: false,
    });

    await emitCertificationForbiddenDiagnostic(
      DEFAULT_SESSION_ID,
      { forbidden: true },
      blockers,
    );

    const auditMock = vi.mocked(storage.createAuditLog);
    const auditCall = auditMock.mock.calls[0][0];
    const auditBlockers = (auditCall.details as Record<string, unknown>).blockers as Record<string, boolean>;
    expect(auditBlockers.spine_integrity_failed_or_absent).toBe(true);
    expect(auditBlockers.four_layer_enforcement_failed).toBe(true);
    expect(auditBlockers.four_layer_run_failed).toBe(true);
    expect(auditBlockers.expo_block_certification).toBe(true);
    expect(auditBlockers.unresolved_major_hypothesis_conflict).toBe(false);

    const aiMock = vi.mocked(storage.updateSessionAdaptiveIntelligence);
    const patch = aiMock.mock.calls[0][1] as Record<string, unknown>;
    const diag = patch.certificationDiagnostic as {
      forbidden: boolean;
      blockers: Record<string, boolean>;
    };
    expect(diag.forbidden).toBe(true);
    expect(diag.blockers.spine_integrity_failed_or_absent).toBe(true);
    expect(diag.blockers.four_layer_enforcement_failed).toBe(true);
    expect(diag.blockers.four_layer_run_failed).toBe(true);
    expect(diag.blockers.expo_block_certification).toBe(true);
    expect(diag.blockers.unresolved_major_hypothesis_conflict).toBe(false);
  });
});
