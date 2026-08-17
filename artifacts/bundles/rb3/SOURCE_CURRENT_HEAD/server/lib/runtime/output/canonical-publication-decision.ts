// ═══════════════════════════════════════════════════════════════════════════
// CANONICAL PUBLICATION DECISION — Task #1016 / Task #1017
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
//      shortcut in phase-controller bypassed (the Task #1009 / #1016 bug);
//   3. The real `ExecutionCoverage` map computed by the finalization gate /
//      phase-degradation tracker. Task #1017 removed the prior synthetic
//      full-coverage stub: callers must pass the real coverage, the resolver
//      may read it from `ai.executionCoverage`, and absent a real map the
//      coverage axis fails CLOSED.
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
  resolvePsychShadowSafeLockedRouteFamily,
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
  /**
   * Task #2192 — route family for the session. When a non-decision advisory
   * family (grief_support, relationship_guidance, personal_advisory_reflection)
   * is provided, the CROSS_PHASE_CONTRADICTION advisory escape fires without
   * requiring detectDecisionShape to return non-null.
   */
  routeFamily?: string | null;
  /**
   * Task #1017: real execution coverage from finalization-gate /
   * phase-degradation tracker. When `null`/`undefined`, the resolver tries
   * `ai.executionCoverage`; when still unavailable, the coverage axis fails
   * CLOSED — `isCertificationForbidden` is invoked with a sentinel that
   * treats coverage as insufficient. This is intentionally the safe default:
   * unknown coverage MUST NOT increase certification eligibility.
   */
  executionCoverage?: ExecutionCoverage | null;
}

export interface TrustSignalSummary {
  certificationForbidden: boolean;
  certificationForbiddenReasons: string[];
  forceDegraded: boolean;
  forceDegradedReasons: string[];
  requiredPhaseDegradationPresent: boolean;
  /**
   * Task #1017: true when the resolver could not extract trust signals from
   * the AI blob (any throw in `extractTrustInputsFromAI` or the
   * required-phase-degradation read). On extraction failure the resolver
   * fails CLOSED — all three trust booleans are forced true so the
   * publication-state engine demotes a would-be certified path to advisory
   * (or to withheld when no substantive output exists).
   */
  trustExtractionFailed: boolean;
  /** When trustExtractionFailed=true, the underlying error message. */
  trustExtractionError: string | null;
  /**
   * Task #1017: true when no real execution coverage was supplied to the
   * resolver (neither via `executionCoverage` input nor via persisted
   * `ai.executionCoverage`). The coverage axis fell back to the fail-closed
   * sentinel.
   */
  coverageUnknown: boolean;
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
 * Task #1017: fail-closed coverage sentinel.
 *
 * Used ONLY when a call site fails to provide real coverage AND no coverage
 * is persisted on the session AI blob. Triggers `isCertificationForbidden`
 * purely on the coverage axis — `enforcement_coverage_ratio = 0` and
 * `route_required_enforcement_skipped = true` — so an unknown-coverage run
 * cannot silently certify. The coverage axis matches the trust-input
 * `route_required_enforcement_skipped` boolean today, so this only fires
 * when both signals are absent.
 *
 * NOT exported. The previous `SYNTHETIC_FULL_COVERAGE` stub (which assumed
 * full coverage and made the coverage axis a no-op) was removed because it
 * created a silent fail-open path for any future coverage-only forbidden
 * condition.
 */
const FAIL_CLOSED_COVERAGE: ExecutionCoverage = {
  total_expected_phases: 0,
  executed_phase_ids: [],
  skipped_phase_ids: [],
  skipped_required_phase_ids: ["__coverage_unknown__"],
  skipped_optional_phase_ids: [],
  pre_route_skipped_phase_ids: [],
  coverage_ratio: 0,
  enforcement_coverage_ratio: 0,
  skip_records: [],
  route_required_enforcement_skipped: true,
  degraded_phase_ids: [],
};

/** Map publication reason code → canonical advisoryReason vocabulary. */
function advisoryReasonFromReasonCode(
  code: string,
): CanonicalPublicationOutcome["advisoryReason"] {
  if (code === "ADVISORY_R6_FIELD_PROJECTION_GAP") return "structural_validation_only";
  if (code === "ADVISORY_AMBIGUITY_ROUTED") return "publication_boundary_only";
  if (code === "ADVISORY_TRUST_DEGRADED") return "publication_boundary_only";
  // Task #1244 — verified-phase rescue is an advisory release whose
  // body comes from outside the canonical synth path, so it shares the
  // same coherence vocabulary as the other publication-boundary advisories.
  // Without this mapping the canonical advisoryReason would be NULL on the
  // rescue path even though publicationState=advisory, breaking the
  // master coherence contract (advisory_reason iff "advisory").
  if (code === "ADVISORY_VERIFIED_PHASE_RESCUE") return "publication_boundary_only";
  // Task #898 — DVC not_certified is a publication-boundary advisory: the output
  // was structurally produced but the certifier explicitly rejected it.
  if (code === "ADVISORY_DVC_NOT_CERTIFIED") return "publication_boundary_only";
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
 * - advisory + trust-degraded    → (degraded,  delivered)  [Task #1016/1017 — DEGRADED_DECISION]
 * - advisory + R6 field gap      → (certified, advisory)   [analytical core intact]
 * - withheld                     → (certified, withheld)   [legacy withhold tuple]
 */
function tupleFromDecision(
  decision: PublicationDecision,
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
    return { finalStatus: "degraded", outputStatus: "delivered" };
  }
  // Task #898 — DVC not_certified is a DEGRADED_DECISION: the certifier
  // explicitly rejected the output, so the run is degraded (not merely
  // an ambiguity-routed or field-gap advisory on an otherwise valid output).
  if (decision.reasonCode === "ADVISORY_DVC_NOT_CERTIFIED") {
    return { finalStatus: "degraded", outputStatus: "delivered" };
  }
  return { finalStatus: "certified", outputStatus: "advisory" };
}

export function resolveCanonicalPublication(
  inputs: CanonicalPublicationInputs,
): CanonicalPublicationOutcome {
  const ai = inputs.ai ?? {};

  // ─── Task #1017: resolve real execution coverage ───────────────────────
  // Wrapped in try/catch because `ai` may be a hostile / partially-broken
  // record (e.g. a Proxy that throws on property access). On read failure
  // we treat persisted coverage as absent — the FAIL_CLOSED sentinel
  // applies. The trust-extraction layer below will catch the same proxy
  // throws and route to the fail-closed branch.
  let persistedCoverage: ExecutionCoverage | null | undefined = undefined;
  try {
    persistedCoverage = (ai as Record<string, unknown>).executionCoverage as
      | ExecutionCoverage
      | null
      | undefined;
  } catch (err: unknown) {
    console.warn('[CANONICAL-PUBLICATION-DECISION] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    persistedCoverage = undefined;
  }
  const suppliedCoverage = inputs.executionCoverage ?? null;
  const realCoverage: ExecutionCoverage | null =
    suppliedCoverage ?? persistedCoverage ?? null;
  const coverageUnknown = realCoverage === null;
  const coverageForGate: ExecutionCoverage = realCoverage ?? FAIL_CLOSED_COVERAGE;

  // ─── Task #1017: fail-closed trust-signal extraction ───────────────────
  // Any throw at the trust-extraction layer (or at the required-phase
  // degradation read) MUST NOT silently default trust signals to false. We
  // catch, surface the error, and force all three trust booleans to true so
  // `decidePublicationState` demotes the certified path to advisory or
  // withheld per the canonical contract.
  let trustExtractionFailed = false;
  let trustExtractionError: string | null = null;

  let trustInputs: ReturnType<typeof extractTrustInputsFromAI> | null = null;
  try {
    trustInputs = extractTrustInputsFromAI(ai as Record<string, unknown>);
  } catch (err) {
    trustExtractionFailed = true;
    trustExtractionError = err instanceof Error ? err.message : String(err);
    console.warn(
      `[TASK1016][canonical-publication] trust-signal extraction failed → fail-closed: ${trustExtractionError}`,
    );
  }

  let certForbidden: { forbidden: boolean; reasons: string[] } = {
    forbidden: false,
    reasons: [],
  };
  let forceDeg: { force: boolean; reasons: string[] } = {
    force: false,
    reasons: [],
  };
  if (trustInputs && !trustExtractionFailed) {
    try {
      certForbidden = isCertificationForbidden(trustInputs, coverageForGate);
    } catch (err) {
      trustExtractionFailed = true;
      trustExtractionError =
        trustExtractionError ?? (err instanceof Error ? err.message : String(err));
      console.warn(
        `[TASK1016][canonical-publication] isCertificationForbidden failed → fail-closed: ${trustExtractionError}`,
      );
    }
    try {
      forceDeg = shouldForceDegraded(trustInputs);
    } catch (err) {
      trustExtractionFailed = true;
      trustExtractionError =
        trustExtractionError ?? (err instanceof Error ? err.message : String(err));
      console.warn(
        `[TASK1016][canonical-publication] shouldForceDegraded failed → fail-closed: ${trustExtractionError}`,
      );
    }
  }

  let requiredDeg = false;
  try {
    requiredDeg = hasRequiredPhaseDegradation(ai as Record<string, unknown>);
  } catch (err) {
    trustExtractionFailed = true;
    trustExtractionError =
      trustExtractionError ?? (err instanceof Error ? err.message : String(err));
    console.warn(
      `[TASK1016][canonical-publication] hasRequiredPhaseDegradation failed → fail-closed: ${trustExtractionError}`,
    );
  }

  if (trustExtractionFailed) {
    certForbidden = {
      forbidden: true,
      reasons: [
        `trust_extraction_failed:${trustExtractionError ?? "unknown"}`,
      ],
    };
    forceDeg = { force: true, reasons: ["trust_extraction_failed"] };
    requiredDeg = true;
  }

  if (coverageUnknown && !trustExtractionFailed) {
    console.warn(
      "[TASK1017][canonical-publication] no real executionCoverage supplied — falling back to FAIL_CLOSED_COVERAGE on the coverage axis.",
    );
  }

  // Task #1967 Fix G: Removed the coverage-based route_required_enforcement_skipped
  // forceDeg shortcut. The coverage field fires for ANY required-phase route gap,
  // including non-deterministic gaps caused by race conditions in skip-record writing
  // (e.g. computeAndPersistExecutionCoverage persisting before skip records are written).
  // This caused advisory/certified splits for identical inputs — e.g. grief-03 and eth-02
  // fixtures where some runs had phases in the route without skip records. The trust-input
  // path (shouldForceDegraded reading trustInputs.route_required_enforcement_skipped set by
  // runFinalizationGate) already handles genuine missing-coverage sessions, but since the
  // phase-controller locks the terminal state first (_preLocked=true), finalization-gate
  // cannot override it anyway. Output quality gates (isCertificationForbidden via
  // enforcement_coverage_ratio, validateAndGateOutput, resolveTerminalOutcome) still guard
  // against substantively degraded sessions. The coverage route_required_enforcement_skipped
  // field is preserved for observability but no longer drives forceDegraded.

  // Fail-closed read of lockedRouteFamily from the AI object. The three reads
  // at the decidePublicationState call site (routeFamily fallback,
  // lockedRouteFamily, isNonDecisionAdvisory) sit inside an argument object
  // that is outside every other try/catch in this function. A Proxy or
  // malformed session record with a throwing lockedRouteFamily getter would
  // crash there with no recovery. Read once here and fall back to null on any
  // throw, consistent with the fail-closed contract established above.
  //
  // Task #2730: Psych-shadow-safe resolution. When lockedRouteFamily=PAR came
  // from the shadow observation (psychLockedRouteShadowOnly=true), isNonDecision-
  // Advisory must not be set true for decision_ethics sessions — that would route
  // them into the advisory certification path, losing the decision-route contract.
  // Use inputs.routeFamily (the DB session.routeFamily column passed by the caller)
  // as the real-route source when a shadow lock is detected.
  let lockedRouteFamilyFromAI: string | null = null;
  try {
    const _dbRouteFamily =
      inputs.routeFamily != null &&
      typeof inputs.routeFamily === "string" &&
      inputs.routeFamily.length > 0
        ? inputs.routeFamily
        : null;
    lockedRouteFamilyFromAI = resolvePsychShadowSafeLockedRouteFamily(
      ai as { lockedRouteFamily?: unknown; psychLockedRouteShadowOnly?: unknown },
      _dbRouteFamily,
      null, // routeProfile not available here; inputs.routeFamily is the DB column equivalent
    );
  } catch (err) {
    console.warn(
      "[CANONICAL-PUBLICATION-DECISION] lockedRouteFamily read failed (non-fatal):",
      err instanceof Error ? err.message : String(err),
    );
  }

  const advisoryRecoveryDelivered =
    inputs.finalPublicAnswerSource === "advisory_recovery";

  // Task #1244 — propagate the verified-phase rescue source through the
  // canonical chokepoint, mirroring `advisoryRecoveryDelivered` above.
  // Without this derivation a MAIN-path delivery whose resolver picked
  // `verified_phase_output` would reach `decidePublicationState` with
  // an empty `synthesizedOutput` (the rescue trigger) and short-circuit
  // to `WITHHELD_MISSING_CORE_OUTPUT` — exactly the misclassification
  // this rescue rung exists to prevent. The flag forces the advisory
  // branch with `ADVISORY_VERIFIED_PHASE_RESCUE`, contract-aligned with
  // the resolver's actual delivery.
  const verifiedPhaseRescueDelivered =
    inputs.finalPublicAnswerSource === "verified_phase_output";

  const decision = decidePublicationState({
    refereeBlockingRules: inputs.refereeBlockingRules ?? [],
    adesBlocked: inputs.adesBlocked === true,
    structuralFailure: inputs.structuralFailure === true || inputs.resolverFiredIntegrityGate,
    infrastructureFailed: inputs.infrastructureFailed === true,
    synthesizedOutput: inputs.synthesizedOutput ?? null,
    certificateFields: inputs.certificateFields ?? null,
    promptText: inputs.promptText ?? null,
    safetyBlocked: inputs.safetyBlocked === true,
    // Task #2192: pass routeFamily so non-decision advisory sessions get the
    // advisory escape from CROSS_PHASE_CONTRADICTION without needing a detected
    // decision shape. Fall back to lockedRouteFamilyFromAI (safely pre-read
    // above under try/catch) when not explicitly provided.
    routeFamily: inputs.routeFamily ?? lockedRouteFamilyFromAI,
    certificationForbidden: certForbidden.forbidden,
    forceDegraded: forceDeg.force,
    requiredPhaseDegradationPresent: requiredDeg,
    advisoryRecoveryDelivered,
    verifiedPhaseRescueDelivered,
    lockedRouteFamily: lockedRouteFamilyFromAI,
    // Task #2203: explicit boolean for PAR sessions. Checks both the authoritative
    // lockedRouteFamily (post-governor) and the routeFamily fallback (routeProfile)
    // so call sites that supply either signal get the bypass.
    isNonDecisionAdvisory:
      lockedRouteFamilyFromAI === "personal_advisory_reflection" ||
      inputs.routeFamily === "personal_advisory_reflection",
    // Task #898: propagate DVC not_certified from TrustInputs through to
    // decidePublicationState so ADVISORY_DVC_NOT_CERTIFIED fires specifically
    // when the constraint validator rejected the output (vs. ADVISORY_TRUST_DEGRADED
    // which is the catch-all for other trust-signal demotions).
    dvcNotCertified: trustInputs?.dvc_not_certified === true,
  });

  const tuple = tupleFromDecision(decision);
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
      trustExtractionFailed,
      trustExtractionError,
      coverageUnknown,
    },
  };
}
