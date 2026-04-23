// ═══════════════════════════════════════════════════════════════════════════
// CANONICAL PUBLICATION DECISION — Task #1016
//
// Single chokepoint that resolves the canonical publication state for a
// session by combining:
//   1. The publication-state engine (`decidePublicationState`) which already
//      handles infrastructure failure, withhold-message, ADES, cross-phase
//      contradictions, R6 field-projection gap, and the Task #995 advisory
//      escape;
//   2. The trust-degradation signals (`isCertificationForbidden`,
//      `shouldForceDegraded`, `hasRequiredPhaseDegradation`) that the
//      finalization gate already computes — but which the certified-write
//      shortcut in phase-controller bypassed (the Task #1009 / #1016 bug).
//
// Every certified-delivery write site MUST route through this helper rather
// than stamp `publication_state='certified'` directly. The helper also
// returns the canonical (finalStatus, outputStatus) tuple that should be
// written alongside the publication state so the run-state validator and
// the persisted column always agree.
// ═══════════════════════════════════════════════════════════════════════════

import { decidePublicationState, type PublicationDecision } from "../publication-state";
import { extractTrustInputsFromAI } from "../finalization-gate";
import {
  isCertificationForbidden,
  shouldForceDegraded,
  type ExecutionCoverage,
} from "../phase-classification";
import { hasRequiredPhaseDegradation } from "../phase-degradation-tracker";
import type { CertificateRequiredFieldKey } from "../../../../shared/publication-contract";

export interface CanonicalPublicationInputs {
  /** The session's adaptiveIntelligence blob. */
  ai: Record<string, unknown> | null | undefined;
  /** Synthesized output text (the would-be public artifact body). */
  synthesizedOutput: string | null | undefined;
  /** finalPublicAnswerSource label from the resolved-answer record. */
  finalPublicAnswerSource: string | null | undefined;
  /** True when the integrity gate fired — a hard withhold path. */
  resolverFiredIntegrityGate: boolean;
  /** Cross-phase referee blocking rule ids (may be empty). */
  refereeBlockingRules?: string[] | null;
  /** Certificate field projection (R6 advisory check). */
  certificateFields?:
    | Partial<Record<CertificateRequiredFieldKey, unknown>>
    | null;
  /** True when the Absolute Decision Enforcer issued a hard withhold. */
  adesBlocked?: boolean;
  /** True when the delivery gate detected a structural failure unrelated to R6. */
  structuralFailure?: boolean;
  /** True when the run experienced an infrastructure-level failure. */
  infrastructureFailed?: boolean;
  /** Original prompt text (Task #995 advisory-escape detection). */
  promptText?: string | null;
  /** Safety / decision-enforcement flag on the prompt. */
  safetyBlocked?: boolean;
}

export interface TrustSignalSummary {
  certificationForbidden: boolean;
  certificationForbiddenReasons: string[];
  forceDegraded: boolean;
  forceDegradedReasons: string[];
  requiredPhaseDegradationPresent: boolean;
}

export interface CanonicalPublicationOutcome {
  decision: PublicationDecision;
  finalStatus: "certified" | "degraded";
  outputStatus: "delivered" | "advisory" | "withheld";
  /**
   * Canonical advisoryReason / withholdReason vocabulary expected by
   * `storage.updateSessionPublicationState`. Mirrors the mapping in
   * `coherence-resolver.ts` so write sites do not have to re-derive it.
   */
  advisoryReason: "structural_validation_only" | "publication_boundary_only" | null;
  withholdReason:
    | "structural_validation_failed"
    | "publication_boundary_blocked"
    | "infrastructure_failure"
    | null;
  trustSignals: TrustSignalSummary;
}

/**
 * Synthetic 100% execution coverage. The certified-delivery write happens
 * BEFORE the finalization gate runs `computeExecutionCoverage`, so we cannot
 * read the real coverage at this point. The trust-input booleans
 * (`route_required_enforcement_skipped`, `quality_gate_degraded`, etc.)
 * carry the same signal independently — and a synthetic full-coverage stub
 * means the only way `isCertificationForbidden` returns `true` here is if a
 * trust-input boolean fired. That is exactly the contract the demotion
 * gate needs.
 */
const SYNTHETIC_FULL_COVERAGE: ExecutionCoverage = {
  total_expected_phases: 0,
  executed_phase_ids: [],
  skipped_phase_ids: [],
  skipped_required_phase_ids: [],
  skipped_optional_phase_ids: [],
  pre_route_skipped_phase_ids: [],
  coverage_ratio: 1,
  enforcement_coverage_ratio: 1,
  skip_records: [],
  route_required_enforcement_skipped: false,
};

/** Map publication reason code → canonical advisoryReason vocabulary. */
function advisoryReasonFromReasonCode(
  code: string,
): CanonicalPublicationOutcome["advisoryReason"] {
  if (code === "ADVISORY_R6_FIELD_PROJECTION_GAP") return "structural_validation_only";
  if (code === "ADVISORY_AMBIGUITY_ROUTED") return "publication_boundary_only";
  if (code === "ADVISORY_TRUST_DEGRADED") return "publication_boundary_only";
  return null;
}

/** Map publication reason code → canonical withholdReason vocabulary. */
function withholdReasonFromReasonCode(
  code: string,
): CanonicalPublicationOutcome["withholdReason"] {
  if (code === "WITHHELD_INFRASTRUCTURE") return "infrastructure_failure";
  if (
    code === "WITHHELD_CROSS_PHASE_CONTRADICTION" ||
    code === "WITHHELD_DECISION_ENFORCEMENT"
  ) {
    return "publication_boundary_blocked";
  }
  if (
    code === "WITHHELD_MISSING_CORE_OUTPUT" ||
    code === "WITHHELD_OTHER"
  ) {
    return "structural_validation_failed";
  }
  return null;
}

/**
 * Map the canonical publication decision to the (finalStatus, outputStatus)
 * tuple that survives `validateRunStateConsistency` AND drives
 * `terminalStateFromFinalStatus` to the matching internal state.
 *
 * - certified                    → (certified, delivered)  [VALID_DECISION]
 * - advisory + advisory_recovery → (certified, advisory)   [Task #995 contract]
 * - advisory + trust-degraded    → (degraded,  advisory)   [Task #1016 — DEGRADED_DECISION]
 * - advisory + R6 field gap      → (certified, advisory)   [analytical core intact]
 * - withheld                     → (certified, withheld)   [legacy withhold tuple]
 */
function tupleFromDecision(
  decision: PublicationDecision,
  inputs: CanonicalPublicationInputs,
): { finalStatus: "certified" | "degraded"; outputStatus: "delivered" | "advisory" | "withheld" } {
  if (decision.state === "certified") {
    return { finalStatus: "certified", outputStatus: "delivered" };
  }
  if (decision.state === "withheld") {
    return { finalStatus: "certified", outputStatus: "withheld" };
  }
  // advisory branch — distinguish the trust-degraded path (DEGRADED_DECISION)
  // from the handled-ambiguity / structural-validator-only paths
  // (VALID_DECISION + advisory output).
  if (decision.reasonCode === "ADVISORY_TRUST_DEGRADED") {
    return { finalStatus: "degraded", outputStatus: "advisory" };
  }
  return { finalStatus: "certified", outputStatus: "advisory" };
}

export function resolveCanonicalPublication(
  inputs: CanonicalPublicationInputs,
): CanonicalPublicationOutcome {
  const ai = inputs.ai ?? {};
  const trustInputs = extractTrustInputsFromAI(ai);
  const certForbidden = trustInputs
    ? isCertificationForbidden(trustInputs, SYNTHETIC_FULL_COVERAGE)
    : { forbidden: false, reasons: [] };
  const forceDeg = trustInputs
    ? shouldForceDegraded(trustInputs)
    : { force: false, reasons: [] };
  const requiredDeg = hasRequiredPhaseDegradation(ai);

  const advisoryRecoveryDelivered =
    inputs.finalPublicAnswerSource === "advisory_recovery";

  const decision = decidePublicationState({
    refereeBlockingRules: inputs.refereeBlockingRules ?? [],
    adesBlocked: inputs.adesBlocked === true,
    structuralFailure: inputs.structuralFailure === true || inputs.resolverFiredIntegrityGate,
    infrastructureFailed: inputs.infrastructureFailed === true,
    synthesizedOutput: inputs.synthesizedOutput ?? null,
    certificateFields: inputs.certificateFields ?? null,
    promptText: inputs.promptText ?? null,
    safetyBlocked: inputs.safetyBlocked === true,
    certificationForbidden: certForbidden.forbidden,
    forceDegraded: forceDeg.force,
    requiredPhaseDegradationPresent: requiredDeg,
    advisoryRecoveryDelivered,
  });

  const tuple = tupleFromDecision(decision, inputs);
  return {
    decision,
    finalStatus: tuple.finalStatus,
    outputStatus: tuple.outputStatus,
    advisoryReason: advisoryReasonFromReasonCode(decision.reasonCode),
    withholdReason: withholdReasonFromReasonCode(decision.reasonCode),
    trustSignals: {
      certificationForbidden: certForbidden.forbidden,
      certificationForbiddenReasons: certForbidden.reasons,
      forceDegraded: forceDeg.force,
      forceDegradedReasons: forceDeg.reasons,
      requiredPhaseDegradationPresent: requiredDeg,
    },
  };
}
