import { storage } from "../../storage";
import {
  inferNoViableCandidate,
  NO_VIABLE_PHASE_CANDIDATES,
} from "./no-viable-candidate";
import { abortSessionExecution } from "./session-execution-abort";
import { createHash } from "crypto";
import { logSessionEvent } from "./audit-logger";
import { isSynthesisRecoveryProactive, getSynthesisRecoveryMode, getSynthesisRecoveryShadowSampleRate, featureFlags } from "./feature-flags";
import { selectBestPublicationCandidate, buildRecoveryQualityDimensions } from "./output/recovery-candidate-selector";
import type { ArtifactGraph, RecoveryCandidate } from "./types";
// Decision-logic V2-only readers (sole-authority on terminalOutcome).
type _V2Env = { finalAnswer?: string | null; sourceAnswerType?: string | null; publicationState?: string | null } | null | undefined;
const _readV2 = (ai: Record<string, unknown> | null | undefined, key: keyof Exclude<_V2Env, null | undefined>): string | null => {
  if (!ai || typeof ai !== "object") return null;
  const v = (ai as { terminalOutcome?: _V2Env }).terminalOutcome?.[key];
  return typeof v === "string" && v.length > 0 ? v : null;
};
const _readV2FinalAnswer = (ai: Record<string, unknown> | null | undefined) => _readV2(ai, "finalAnswer");
const _readV2FinalAnswerSource = (ai: Record<string, unknown> | null | undefined) => _readV2(ai, "sourceAnswerType");
const _readV2PublicationState = (ai: Record<string, unknown> | null | undefined) => _readV2(ai, "publicationState");
import {
  isTerminalOutcomeV2Enabled,
  persistTerminalOutcome,
  resolveTerminalOutcome,
  type TerminalOutcomePublicationState,
} from "./terminal-outcome";
import { enforceFinalizationMonotonicity } from "./terminal-outcome/finalization-monotonicity";
import {
  runCanonicalPublicationForSession,
  ensureCanonicalPublicationDecision,
  type CandidateInventoryEntry,
} from "./terminal-outcome/canonical-publication-decision";
import {
  evaluateTerminalizationEligibility,
  type SynthesisState,
} from "./terminalization-eligibility";
import { legacyTerminalWriteShouldBypass } from "./terminal-outcome/feature-flag";
import {
  legacyWritePublicationStateColumns,
  legacyWriteFinalizationStatusColumns,
  legacyWriteSessionStatusColumns,
} from "./terminal-outcome/legacy-fallback";
import {
  publicationStateToStatus,
  publicationStateToValidationResult,
  // Task #1062 — V2 reason-code whitelist + bucket assertion used to
  // validate caller-supplied publicationReasonCodeOverride before it
  // shadows the legacy default.
  assertTerminalOutcomeReasonCodeForWrite,
} from "../../../shared/terminal-outcome";
import { isCannedNoUsableAnswerEnvelope } from "../../../shared/source-precedence";
import { authorizeAnswerDiscard } from "../../../shared/truth-integrity";
import {
  type TrustInputs,
  type ExecutionCoverage,
  type SelectionMode,
  type PhaseSkipRecord,
  computeExecutionCoverage,
  buildTrustInputs,
  isCertificationForbidden,
  shouldForceDegraded,
  isRequiredPhase,
  resolveCanonicalRouteAuthority,
  isNonDecisionAdvisoryFamilyString,
} from "./phase-classification";
import { isSubstantivePublicationOutput } from "./output/publication-substance-policy";
import { validateEthicsAnswerContract, DOMAIN_HARD_EXCLUSIONS } from "./deep-shield";
import { isLegacyPhaseBlockedForEthics } from "./ethics-phase-graph";
import { ROUTE_FAMILIES, isHardExcludedPhaseCategory, type RouteFamilyId } from "./route-families";
import { getPhaseClassification } from "./phase-classification";
// Task #2214 (Slice 2): active-capability awareness for the hard-exclusion loop.
import { getPhaseFamily, readActiveCompositionView } from "./decision-route-authority";
import { runEthicsQualityGate } from "./ethics-quality-gate";
import {
  checkAdesDiagnosticLeak,
  selectPublishableBodyViaTruthIntegrityGate,
} from "./ades-containment";
// Task #1218: `runArtifactDeliveryGate`, `runRouteFamilyAwareDeliveryGate`,
// `selectFinalAnswerBySourceHierarchy`, `tagArtifact`, and the
// `buildWithholdArtifact` direct call have been removed at this site.
// Body selection is now consolidated through
// `selectPublishableBodyViaTruthIntegrityGate`, which delegates body
// arbitration to the canonical `truthIntegrityGate` and runs the
// orthogonal class/leak filter as defense-in-depth.
import {
  containsBannedLanguage,
  containsNakedEstimate,
  repairNakedEstimates,
} from "./output/banned-language-filter";
import { containsNonDeliverableArtifact, detectRefusal, detectSilentlyOmittedHighSeverityTensions } from "./final-answer-resolver";
import { resolveMergedCapabilityDocumentForSynthesis } from "./merged-capability-document";
import type { MergedCapabilityDocument } from "./merged-capability-document";
import { sanitizePublicOutput } from "../../../shared/sanitize-public-output";
import {
  terminalStateFromFinalStatus,
  translateToPublic,
  validateRunStateConsistency,
  synthesizeHardlockJustification,
  type InternalTerminalState,
  type HardlockCategory,
} from "@shared/governance-contract";
import type { AuditLog } from "../../../shared/schema";
import {
  emitPublicationStateTransition,
  emitRescuePathPromoted,
  emitRescuePathManifest,
  emitSanitizerApplied,
  emitInvariantViolationCaught,
} from "./publication-lifecycle-audit";
import { checkPublicationStateInvariants } from "./terminal-outcome/persist-terminal-outcome";
import { checkOutputIntegrityGate, ABSOLUTE_MIN_CHARS } from "./output/output-integrity-gate";
import { hasAllRequiredSections } from "./synthesis-quality-utils";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";
import { listDegradedSubsystems } from "./adaptive-subsystem-degradation";
// synthesis-recovery-ladder and final-answer-synthesizer are intentionally NOT
// imported here at module level. They pull in large AI SDK modules (OpenAI,
// Anthropic, Gemini) which inflate finalization-gate.ts's load time significantly.
// Both are dynamically imported inside the breach block below — they are only
// ever needed when checkOutputIntegrityGate returns breach=true, which is a
// rare production path and never occurs during normal test execution.

/**
 * Task #2550 — Module-level floor constant shared between the audit-log rescue
 * entry gate inside `persistCanonicalTerminalState` (~line 941) and
 * `evaluateAuditLogRescueCandidate`. Keeping both sites on the same named
 * constant ensures they stay in sync and avoids a bare falsy check at the
 * inner gate allowing short (e.g. 50-char) bodies to enter the
 * sharpening/refusal/integrity pipeline before being rejected at the 500-char
 * post-sanitization floor.
 *
 * Task #2570 — Moved to rescue-constants.ts (shared with final-answer-resolver.ts)
 * to prevent the two rescue paths from drifting silently. Re-exported here so
 * existing imports of RESCUE_ATTEMPT_FLOOR from finalization-gate continue to
 * compile without changes.
 */
export { RESCUE_ATTEMPT_FLOOR } from "./rescue-constants";
import { RESCUE_ATTEMPT_FLOOR } from "./rescue-constants";
import { assessMaterialFalseAuthorityOrPremise } from "./claim-provenance";
import {
  deriveCollectivePlanExecutionSnapshotFromRecords,
  readCollectivePhasePlan,
  readCollectivePlanExecutionSnapshot,
  type CollectivePlanExecutionSnapshot,
} from "./collective-plan-authority";

/**
 * Task #887 wiring: derive canonical {terminalState, publicationState} from a
 * finalization result, run the run-state consistency validator as a
 * non-throwing diagnostic, and persist the canonical record to
 * adaptiveIntelligence. Returns the canonical fields so callers can also
 * stamp them into audit-log payloads.
 */
// Task #1031: derive a default reasonCode + synthValidationState for a
// resolved publicationState so persistCanonicalTerminalState can call
// `updateSessionPublicationState` (the single column-write authority)
// before mirroring into the AI envelope. When the column already carries
// a more specific reasonCode for the same publicationState, we preserve
// it (no overwrite) — the column never regresses to a generic code.
export function defaultColumnFieldsFor(publicationState: string): {
  publicationReasonCode: string;
  synthValidationState: string;
  withholdReason: string | null;
  advisoryReason: string | null;
} {
  switch (publicationState) {
    case "certified":
      return {
        publicationReasonCode: "CERTIFIED",
        synthValidationState: "passed",
        withholdReason: null,
        advisoryReason: null,
      };
    case "advisory":
      return {
        publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
        synthValidationState: "field_projection_gap",
        withholdReason: null,
        advisoryReason: null,
      };
    case "failed":
      // Task #1376 Fix-A — TERMINALIZATION_GUARD reason-code remap:
      // When the terminalization guard overrides finalStatus to "failed",
      // deriveV2PublicationState("failed","failed") returns "failed". Without
      // an explicit case here, the switch fell through to `default` and
      // returned WITHHELD_EMPTY_OR_INVALID — a withheld-bucket code —
      // which caused assertTerminalOutcomeReasonCodeForWrite to throw
      // ("failed" only accepts RUNTIME_FAILURE / FAILED_RECOVERABLE /
      // FAILED_TERMINAL). Callers that need FAILED_RECOVERABLE or
      // FAILED_TERMINAL pass an explicit publicationReasonCodeOverride in
      // `extra`; the default here covers the generic unclassified path.
      return {
        publicationReasonCode: "RUNTIME_FAILURE",
        synthValidationState: "FAILED",
        withholdReason: null,
        advisoryReason: null,
      };
    case "withheld":
    default:
      // Task #1250 (PUBLISH_MATRIX rule #5 — eliminate WITHHELD_OTHER catch-all):
      // The default reason for a "withheld" publication state is the
      // structural-thinness bucket (synth missing or trivially short),
      // which is the dominant reason this default is reached in the
      // legacy chokepoint. Specific stronger blockers (validator failure,
      // safety, contradiction, missing-core-output) are emitted by their
      // own writers and never fall through to this default. The matrix
      // harness's specific-blocker allowlist
      // (scripts/qa/run-publish-matrix.ts:729) accepts WITHHELD_EMPTY_OR_INVALID;
      // WITHHELD_OTHER would fail Rule #5.
      return {
        publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
        synthValidationState: "not_evaluated",
        withholdReason: "empty_or_invalid_output",
        advisoryReason: null,
      };
  }
}

/**
 * Task #1274 — Map advisory_recovery resolver reasons to a canonical
 * advisory cause string so assertValidPublicationOutcome's invariant
 * (advisoryCauses must be non-empty for publicationState='advisory') is
 * satisfied. The resolver stores its recovery trigger in
 * `finalPublicAnswerResolverReasons` as a free-text string of the form:
 *   "advisory_recovery: <trigger> (<outcome.reason>)"
 * We derive a stable cause token from the trigger prefix.
 *
 * Cause vocabulary:
 *   "substantive_synth_contract_failure_routed" — synth body was substantive
 *     (≥200 chars) but failed the synthesis-candidate-contract (e.g.
 *     structural_candidate_invalid, route_prompt_mismatch). This was sid 15356's
 *     failure mode captured in PERF_DIAGNOSIS_1267.md §C.
 *   "synthesis_validation_failure_routed" — generic fallback; covers hard-gate
 *     trips (FAILED_PHASE_GATE / FAILED_INTEGRITY_GATE) and end-of-resolver
 *     advisory escapes.
 */
function _deriveAdvisoryRecoveryCause(resolverReasons: string[]): string {
  const first = resolverReasons.find((r) => r.startsWith("advisory_recovery:")) ?? "";
  if (first.includes("substantive_synth_contract_failure")) {
    return "substantive_synth_contract_failure_routed";
  }
  return "synthesis_validation_failure_routed";
}


/**
 * TASK #1048 ACTIVATION (safe-migration spec §3, master spec §17): when the
 * V2 flag is ON, this chokepoint dispatches to the single V2 writer
 * (persistTerminalOutcome) instead of running the legacy multi-write code
 * path. Mapping from (finalStatus, outputStatus) → V2 publicationState is
 * deterministic. The legacy code below is preserved for the V2-OFF case
 * and as the rollback path; with the flag ON it is unreachable.
 */
function deriveV2PublicationState(
  finalStatus: string,
  outputStatus: string,
): TerminalOutcomePublicationState {
  if (outputStatus === "withheld") return "withheld";
  if (finalStatus === "failed" || finalStatus === "hardlocked") return "failed";
  if (finalStatus === "degraded") return "advisory";
  if (finalStatus === "certified" && (outputStatus === "delivered" || outputStatus === "certified")) return "certified";
  if (outputStatus === "delivered" || outputStatus === "certified") return "advisory";
  return "failed";
}

interface CanonicalTerminalLockDetails {
  producingGate: string;
  outcome: string | null;
  terminalState: InternalTerminalState | null;
}

/**
 * The one post-commit execution frontier for canonical terminalization.
 *
 * Ordering is deliberate and contractual:
 *   1. persist terminalStateLocked=true (and any caller-supplied AI fields) successfully;
 *   2. signal the session execution controller;
 *   3. emit the audit event.
 *
 * A failed/losing terminal write must never abort live work. This helper is
 * skipped entirely when CANONICAL_PUBLICATION_AUTHORITY_V1 is active — CPA
 * owns the lock in that mode. Caller-supplied aiPatch fields are still written
 * so the legacy AI-blob shape stays intact.
 */
async function acquireCanonicalTerminalLock(
  sessionId: number,
  aiPatch: Record<string, unknown>,
  details: CanonicalTerminalLockDetails,
): Promise<void> {
  let executionAbortSignalled = false;

  if (!featureFlags.canonicalPublicationAuthorityV1) {
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      ...aiPatch,
      terminalStateLocked: true,
      terminalLockAuthority: "canonical_finalization_gate",
    });
    executionAbortSignalled = abortSessionExecution(sessionId, {
      code: "canonical_terminal_lock_acquired",
      source: details.producingGate,
    }) > 0;
  } else if (Object.keys(aiPatch).length > 0) {
    await storage.updateSessionAdaptiveIntelligence(sessionId, { ...aiPatch });
  }

  try {
    await storage.createAuditLog({
      sessionId,
      action: "canonical_terminal_lock_acquired",
      details: {
        ...details,
        executionAbortSignalled,
      },
    });
  } catch (auditErr: unknown) {
    console.warn(
      `[FINALIZATION-GATE] session=${sessionId}: canonical_terminal_lock_acquired audit write failed (non-fatal): ` +
      `${auditErr instanceof Error ? auditErr.message : String(auditErr)}`,
    );
  }
}

export async function persistCanonicalTerminalState(
  sessionId: number,
  status: string | null | undefined,
  finalStatus: string,
  outputStatus: string,
  extra: Record<string, unknown> = {},
): Promise<{ terminalState: InternalTerminalState | null; publicationState: string | null }> {
  // ─── Task #1358: TERMINALIZATION GUARD (FAIL-CLOSED) ────────────────
  // Fail-closed enforcement before committing any terminal state.
  //
  // INVARIANT: Any session being published as certified or advisory MUST
  // have a non-null synthesisMs in adaptiveIntelligence. Missing synthesisMs
  // on a positive publication outcome means the session bypassed the
  // synthesis path — this is a structural integrity violation that must
  // force the session to failed_terminal with explicit evidence rather than
  // silently publishing an unsynthesized output.
  //
  // Enforcement rules:
  //   • finalStatus ∈ {"certified", "degraded"} AND synthesisMs missing AND no exemption
  //     → override to failed/failed, stamp failedTerminalEvidence, block publish
  //   • finalStatus ∈ {"failed", "knowledge_gap", "hardlocked", etc.} AND synthesisMs missing
  //     → diagnostic log only; backfill synthesisStatus="skipped_with_reason" if absent.
  //     Non-positive outcomes legitimately have no synthesisMs (force-fail, early crash,
  //     phase gate, provider error). Status is already failed — no override needed.
  //   • routeFamily missing on ANY outcome → backfill from session column (non-blocking)
  //
  // Mutates _effectiveFinalStatus / _effectiveOutputStatus which the V2
  // dispatch below reads instead of the caller-supplied parameters.
  let _effectiveFinalStatus = finalStatus;
  let _effectiveOutputStatus = outputStatus;
  // L-6: tracks whether the synthesisMs guard overrode status to failed/failed.
  // The V2 dispatch re-reads synthesisMs from a fresh session snapshot and
  // corrects the override if synthesisMs appeared after the guard read.
  let _synthMsGuardOverrode = false;
  // Resolve the current route execution generation from the session row.
  // Declared before the guard try-block so DDC read/write sites outside
  // the block can use it. Assigned inside the try-block once _guardSession
  // is loaded. DDC writes carry this generation ID; DDC reads use it to
  // reject candidates from a prior (abandoned) execution generation.
  let _terminalGeneration: number | null = null;

  try {
    const _guardSession = await storage.getSession(sessionId).catch((err: unknown) => {
      throw new Error(
        `[FINALIZATION-GATE] Guard session read failed for session ${sessionId} — failing closed to prevent unvalidated terminal write. Original error: ${err instanceof Error ? err.message : String(err)}`
      );
    });
    if (!_guardSession) {
      throw new Error(
        `[FINALIZATION-GATE] Guard session ${sessionId} not found — failing closed to prevent unvalidated terminal write.`
      );
    }
    // _guardSession is guaranteed non-null here; enforcement runs unconditionally.
    const _guardAi = (_guardSession.adaptiveIntelligence as AdaptiveIntelligenceShape | null) ?? {};
      const _guardSynthMs = _guardAi.synthesisMs ?? _guardAi.synthesisDurationMs ?? null;
      const _guardRouteFamily = ((_guardAi.routeFamily ?? _guardAi.lockedRouteFamily ?? _guardSession.routeFamily) as string | null) ?? null;
      _terminalGeneration =
        typeof (_guardSession as unknown as Record<string, unknown>).routeExecutionGeneration === "number"
          ? (_guardSession as unknown as Record<string, unknown>).routeExecutionGeneration as number
          : null;

      // Collective-plan terminal guard. Once a plan exists, missing completion
      // proof fails closed: derive a fresh snapshot from canonical phase-attempt
      // rows and post-semantic completion receipts before any terminal tuple is
      // selected. Intentional optional omissions are not failures because they
      // are absent from plan.phaseIds.
      {
        const {
          deriveCollectivePlanExecutionSnapshotFromRecords,
          readCollectivePhasePlan,
          readCollectivePlanExecutionSnapshot,
        } = await import("./collective-plan-authority");
        const _collectivePlan = readCollectivePhasePlan(_guardAi);
        if (_collectivePlan) {
          const _priorCollective = readCollectivePlanExecutionSnapshot(_guardAi);
          const [_collectiveExecutions, _collectiveAuditEvents] = await Promise.all([
            storage.getPhaseExecutions(sessionId),
            storage.getAuditLogs(sessionId, 5000),
          ]);
          const _failureKind = _priorCollective?.status === "partial_infra_abort"
            ? "infra"
            : _priorCollective?.status === "partial_phase_failure"
              ? "phase"
              : null;
          const _collectiveSnapshot = deriveCollectivePlanExecutionSnapshotFromRecords({
            plan: _collectivePlan,
            phaseExecutions: _collectiveExecutions,
            auditEvents: _collectiveAuditEvents,
            failureKind: _failureKind,
            source: "persistCanonicalTerminalState_guard",
            error: _priorCollective?.error ?? null,
          });
          await storage.updateSessionAdaptiveIntelligence(sessionId, {
            collectivePlanExecution: _collectiveSnapshot as unknown as Record<string, unknown>,
            collectivePlanExecutionStatus: _collectiveSnapshot.status,
            collectiveCompletionProofCheckedAt: new Date().toISOString(),
          });
          if (_collectiveSnapshot.status !== "complete") {
            if (_effectiveFinalStatus === "certified") {
              _effectiveFinalStatus = "degraded";
              _effectiveOutputStatus = "delivered";
            }
            await storage.createAuditLog({
              sessionId,
              action: "collective_plan_terminal_guard_applied",
              details: {
                status: _collectiveSnapshot.status,
                plannedPhaseIds: _collectiveSnapshot.plannedPhaseIds,
                completedPhaseIds: _collectiveSnapshot.completedPhaseIds,
                missingPhaseIds: _collectiveSnapshot.missingPhaseIds,
                failedPhaseIds: _collectiveSnapshot.failedPhaseIds,
                rawPhasePassedEventCount: _collectiveSnapshot.rawPhasePassedEventCount,
                rerunCount: _collectiveSnapshot.rerunCount,
                certificationBlocked: true,
              },
            });
          }
        }
      }

      // Non-decision advisory cert guard: personal_advisory_reflection and all other
      // non-decision advisory sessions MUST NOT certify (Task #2192 broadens from PAR-only).
      // This runs in the canonical terminal-state chokepoint so it fires for BOTH
      // the four-layer enforcement path and the computeFinalizationGate path,
      // before the governance contract can lock the state as certified.
      if (isNonDecisionAdvisoryFamilyString(_guardRouteFamily) && _effectiveFinalStatus === "certified") {
        console.log(
          `[TERMINALIZATION_GUARD] session=${sessionId}: non-decision advisory cert override — ` +
          `route family '${_guardRouteFamily}' cannot certify; downgrading certified→degraded (advisory)`
        );
        _effectiveFinalStatus = "degraded";
        _effectiveOutputStatus = "delivered";
      }

      // Back-fill routeFamily into adaptiveIntelligence if it exists on the
      // session column but was never written to AI (common for watchdog-recovered
      // sessions whose synthesis path was never reached).
      if (!(_guardAi.routeFamily) && _guardSession.routeFamily) {
        storage.updateSessionAdaptiveIntelligence(sessionId, {
          routeFamily: _guardSession.routeFamily,
          routeFamilyBackfilledAtTerminal: true,
          routeFamilyBackfilledAt: new Date().toISOString(),
        }).catch((e: unknown) => console.warn(
          `[TERMINALIZATION_GUARD] session=${sessionId}: routeFamily backfill write failed (non-blocking):`,
          e instanceof Error ? e.message : String(e),
        ));
      }

      // FAIL-CLOSED ENFORCEMENT: required metadata for ALL terminal writes.
      // Missing synthesisMs OR routeFamily on any terminal write indicates either
      // a bypass anomaly (positive outcome) or an incomplete session record
      // (non-positive outcome). Both cases must be explicitly fail-closed with
      // structured evidence rather than silently allowing publication.
      //
      // Allowed exemptions from synthesisMs enforcement:
      //   • synthesisStatus === "skipped_with_reason": synthesis was intentionally
      //     skipped and a reason was explicitly recorded — this is valid for
      //     early-withhold and knowledge_gap paths that stamp the reason field.
      // "not_reached" is NOT an exemption. A session that terminated before
      // synthesis without recording a skip reason must fail-close so the gap is
      // surfaced. The phase-controller must stamp "skipped_with_reason" on every
      // legitimate early-exit path; "not_reached" indicates a missed stampflite.
      // Without "skipped_with_reason", missing synthesisMs on ANY terminal write
      // (positive OR non-positive) indicates a synthesis-path gap — fail-close
      // with structured evidence rather than allowing silent publication.
      const _positiveOutcome = _effectiveFinalStatus === "certified" || _effectiveFinalStatus === "degraded";
      const _synthMsMissing = _guardSynthMs === null;
      const _synthStatusValue = typeof _guardAi.synthesisStatus === "string" ? _guardAi.synthesisStatus : null;
      // synthesisMs exemption policy (Task #1358 / Task #1364):
      //   • "skipped_with_reason" — full exemption. Synthesis was intentionally skipped
      //     and a reason was explicitly recorded by the phase-controller.
      //   • "not_reached" — guard fast-close (no async evidence write). Synthesis was
      //     never started. These sessions are overridden to failed/failed immediately —
      //     no synthesis recovery ladder triggered. The downstream output integrity gate
      //     also grants an explicit bypass for "not_reached" (gateBypassReason:
      //     "synthesis_not_reached"), so the guard fast-close and gate bypass together
      //     ensure no collapse checks or recovery paths are invoked.
      //   • All other values or null: full fail-close with structured evidence stamping.
      const _synthStatusExempted =
        _synthStatusValue === "skipped_with_reason";
      const _synthStatusNotReached =
        _synthStatusValue === "not_reached";
      // routeFamily is satisfied by either ai.routeFamily, ai.lockedRouteFamily, session.routeFamily,
      // OR an explicit routeFamilyUnavailableReason (e.g. for sessions terminated before route resolution).
      const _guardRouteFamilyUnavailableReason =
        typeof _guardAi.routeFamilyUnavailableReason === "string" &&
        (_guardAi.routeFamilyUnavailableReason as string).length > 0;
      // General-analysis sessions without a resolved output-contract family may
      // have lockedRouteFamily=null (the classifier returns "unclassified" and we
      // don't write that string to AI). When synthesis completed successfully
      // (synthesisStatus="succeeded" + synthesisMs present), the absence of a
      // routeFamily does NOT indicate the governor was bypassed — it indicates the
      // session ran as a general/unclassified route all the way through. Treat this
      // as an implicit routeFamilyUnavailableReason so the guard does not fail-close
      // a correctly completed session. The explicit stamp from the cognitive block
      // may not yet be committed to DB when the guard fires (async write ordering),
      // so we check the synthesis completion evidence as the reliable signal.
      const _guardSynthSucceeded =
        (_synthStatusValue === "succeeded" || _synthStatusValue === "completed") &&
        _guardSynthMs !== null;
      const _routeFamilyEffectivelyMissing =
        !_guardRouteFamily &&
        !_guardRouteFamilyUnavailableReason &&
        !_guardSynthSucceeded;

      // synthesisMs enforcement applies to ALL terminal outcomes.
      // The ONLY full exemption is synthesisStatus === "skipped_with_reason".
      //
      // For positive outcomes (certified/degraded): synthesisMs MUST be present.
      // A session publishing as advisory/certified without having run synthesis
      // is a bypass anomaly. → FAIL-CLOSED: override to failed/failed.
      //
      // For non-positive outcomes (failed, knowledge_gap, hardlocked, etc.):
      // synthesisMs should also be present unless explicitly skipped. A session
      // that reached a terminal failure state without ever stamping synthesisMs
      // OR synthesisStatus="skipped_with_reason" indicates the phase-controller
      // failed to record its synthesis disposition. → FAIL-CLOSED: stamp
      // structured evidence. For non-positive outcomes already in "failed" state
      // the override is already their final state, so we stamp evidence and
      // ensure synthesisStatus="skipped_with_reason" is backfilled so the gate
      // is not re-triggered on subsequent reads.
      //
      // Special case: synthesisStatus="not_reached" with absent synthesisMs.
      // These sessions terminated before synthesis started. Override to failed/failed
      // immediately — no evidence-stamping async write, no synthesis recovery ladder.
      // Recovery is structurally impossible (no synthesis output to recover from)
      // and the output integrity gate will not trigger recovery on the resulting
      // failed/failed v2Pub state (gate only runs for certified/advisory).
      //
      // CANONICAL_PUBLICATION_AUTHORITY_V1 bypass: when the flag is ON and the
      // session has artifacts (QGE model output or verified phase artifacts),
      // the canonical arbiter can construct a bounded answer without synthesis
      // having completed. The synthesisMs_missing enforcement is deferred in that
      // case — the arbiter will evaluate eligibility post-evidence-collection.
      const _cpaSkipSynthMsGuard =
        featureFlags.canonicalPublicationAuthorityV1 &&
        _synthMsMissing &&
        !_synthStatusExempted &&
        (
          (Array.isArray(_guardAi.quantitativeArtifactIds) &&
            (_guardAi.quantitativeArtifactIds as unknown[]).length > 0) ||
          (Array.isArray(_guardAi.verifiedPhaseArtifactIds) &&
            (_guardAi.verifiedPhaseArtifactIds as unknown[]).length > 0)
        );
      if (_cpaSkipSynthMsGuard) {
        console.log(
          `[CPA-V1][FINALIZATION-GATE] session=${sessionId}: ` +
          `CANONICAL_PUBLICATION_AUTHORITY_V1=ON — synthesisMs_missing but artifacts ` +
          `present; bypassing terminalization guard. Canonical arbiter will route to ` +
          `bounded synthesis.`,
        );
      }
      if (_synthMsMissing && !_synthStatusExempted && !_cpaSkipSynthMsGuard) {
        if (_synthStatusNotReached) {
          // Fast fail-close for not_reached: synthesis never started, no output
          // to recover. Set failed/failed without async evidence write so the
          // synthesis recovery ladder is never reached.
          console.warn(
            `[TERMINALIZATION_GUARD][FAIL-CLOSED] session=${sessionId} finalStatus=${_effectiveFinalStatus} ` +
            `outputStatus=${_effectiveOutputStatus} → OVERRIDING TO failed/failed: ` +
            `synthesisStatus=not_reached with no synthesisMs — synthesis never started, no recovery possible.`,
          );
          _effectiveFinalStatus = "failed";
          _effectiveOutputStatus = "failed";
        } else {
          const _isPositive = _positiveOutcome;
          const _bypassEvidence = {
            errorClass: "TerminalizationGuardBypassDetected",
            errorPhase: String(_guardSession.currentPhaseIndex ?? "unknown"),
            reason: `synthesisMs_missing: finalStatus=${_effectiveFinalStatus} (${_isPositive ? "positive" : "non-positive"} outcome) but synthesisMs was never stamped and synthesisStatus is not "skipped_with_reason" — synthesis path was bypassed or terminated without recording`,
            recoverable: false as const,
            userVisibleImpact: "Analysis synthesis path could not be verified. The session has been marked as failed for diagnostic review.",
            retryAvailable: false as const,
            detectedAt: new Date().toISOString(),
          };
          console.error(
            `[TERMINALIZATION_GUARD][FAIL-CLOSED] session=${sessionId} finalStatus=${_effectiveFinalStatus} ` +
            `outputStatus=${_effectiveOutputStatus} → OVERRIDING TO failed/failed: synthesisMs missing on ${_isPositive ? "positive" : "non-positive"} outcome. ` +
            `synthesisStatus=${_synthStatusValue ?? "null"} ` +
            `routeProfile=${_guardSession.routeProfile ?? "?"} phase=${_guardSession.currentPhaseIndex ?? "?"}`,
          );
          _synthMsGuardOverrode = true;
          await storage.updateSessionAdaptiveIntelligence(sessionId, {
            failedTerminalEvidence: _bypassEvidence,
            failedTerminalAt: _bypassEvidence.detectedAt,
            terminalizationGuardEnforced: true,
            terminalizationGuardReason: `synthesisMs_missing_${_isPositive ? "positive" : "non_positive"}_outcome`,
            // Backfill synthesisStatus so future reads know this was a pre-synthesis failure
            // (prevents re-triggering the guard on subsequent terminal writes).
            ...((!_synthStatusValue) ? {
              synthesisStatus: "skipped_with_reason",
              synthesisSkippedReason: `pre_synthesis_terminal: session reached terminal state without synthesisMs (finalStatus=${_effectiveFinalStatus})`,
              synthesisSkippedBackfilledAtTerminal: true,
            } : {}),
          }).catch((e: unknown) => console.error(
            `[TERMINALIZATION_GUARD][ADJUNCT-WRITE-FAILED] session=${sessionId}: ` +
            `synthesisMs guard evidence write failed — session overridden to failed/failed in memory ` +
            `but DB record may be inconsistent. Error:`,
            e instanceof Error ? e.message : String(e),
          ));
          _effectiveFinalStatus = "failed";
          _effectiveOutputStatus = "failed";
        }
      }
      if (_routeFamilyEffectivelyMissing) {
        // routeFamily (or routeFamilyUnavailableReason) is mandatory for ALL terminal
        // writes — not just positive outcomes. Route classification is the execution
        // governor's first act; a missing routeFamily on any terminal state means the
        // governor's classification step was bypassed entirely, which is a structural
        // invariant violation regardless of whether the outcome is certified, advisory,
        // withheld, or failed.
        const _routeFamilyEvidence = {
          errorClass: "TerminalizationGuardRouteFamilyMissing",
          errorPhase: String(_guardSession.currentPhaseIndex ?? "unknown"),
          reason: `routeFamily_missing: finalStatus=${_effectiveFinalStatus} but neither routeFamily nor routeFamilyUnavailableReason was recorded — execution governor classification was skipped`,
          recoverable: false as const,
          userVisibleImpact: "Session route classification was never performed. The session has been marked as failed for diagnostic review.",
          retryAvailable: false as const,
          detectedAt: new Date().toISOString(),
        };
        console.error(
          `[TERMINALIZATION_GUARD][FAIL-CLOSED] session=${sessionId} finalStatus=${_effectiveFinalStatus} ` +
          `outputStatus=${_effectiveOutputStatus} → OVERRIDING TO failed/failed: routeFamily missing (all terminal writes). ` +
          `routeProfile=${_guardSession.routeProfile ?? "?"} phase=${_guardSession.currentPhaseIndex ?? "?"}`,
        );
        await storage.updateSessionAdaptiveIntelligence(sessionId, {
          failedTerminalEvidence: _routeFamilyEvidence,
          failedTerminalAt: _routeFamilyEvidence.detectedAt,
          terminalizationGuardEnforced: true,
          terminalizationGuardReason: "routeFamily_missing_all_terminal_writes",
        }).catch((e: unknown) => console.error(
          `[TERMINALIZATION_GUARD][ADJUNCT-WRITE-FAILED] session=${sessionId}: ` +
          `routeFamily guard evidence write failed — session overridden to failed/failed in memory ` +
          `but DB record may be inconsistent. Error:`,
          e instanceof Error ? e.message : String(e),
        ));
        _effectiveFinalStatus = "failed";
        _effectiveOutputStatus = "failed";
      } else {
        // routeFamily check has already been handled above (all terminals).
        // Additional guard for positive outcomes: routeProfile must be present.
        // Missing routeProfile on a certified/advisory result means the execution
        // governor's route-selection step was bypassed or never recorded.
        // Task #1358: fail-close this condition — a certified/advisory output
        // without routeProfile is a structural contradiction because the execution
        // governor MUST run to classify route complexity and produce a routeProfile
        // before any phase executes. Override to failed + stamp evidence.
        if (_positiveOutcome && !_guardSession.routeProfile) {
          console.warn(
            `[TERMINALIZATION_GUARD][FAIL-CLOSED] session=${sessionId} finalStatus=${_effectiveFinalStatus} ` +
            `routeProfile is absent for a positive outcome — execution governor bypassed; overriding to failed`,
          );
          await storage.updateSessionAdaptiveIntelligence(sessionId, {
            terminalizationGuardViolation: "routeProfile_missing_on_positive_outcome",
            terminalizationGuardViolationAt: new Date().toISOString(),
          }).catch((e: unknown) => console.error(
            `[TERMINALIZATION_GUARD][ADJUNCT-WRITE-FAILED] session=${sessionId}: ` +
            `routeProfile guard evidence write failed — session overridden to failed/failed in memory ` +
            `but DB record may be inconsistent. Error:`,
            e instanceof Error ? e.message : String(e),
          ));
          _effectiveFinalStatus = "failed";
          _effectiveOutputStatus = "failed";
        } else {
          // All guards passed for synthesisMs, routeFamily, and routeProfile.
          // Additional check: promptHash in adaptiveIntelligence (stamped by the
          // intake/canonical-proof chain from the hashed input). Missing promptHash
          // on a positive outcome means the canonical-proof / intake path was bypassed.
          // Task #1358: fail-closed — promptHash is a required data-integrity field
          // for any certified/advisory terminal write. Override to failed_terminal
          // and stamp explicit evidence rather than silently accepting an anomaly.
          const _guardPromptHash =
            typeof _guardAi.promptHash === "string" ? _guardAi.promptHash : null;
          if (_positiveOutcome && !_guardPromptHash && _effectiveOutputStatus !== "withheld") {
            const _promptHashEvidence = {
              errorClass: "TerminalizationGuardPromptHashMissing",
              errorPhase: String(_guardSession.currentPhaseIndex ?? "unknown"),
              reason: `promptHash_missing: finalStatus=${_effectiveFinalStatus} but adaptiveIntelligence.promptHash was never stamped — canonical-proof / intake path was bypassed`,
              recoverable: false as const,
              userVisibleImpact: "Session input fingerprint was never recorded. The session has been marked as failed for diagnostic review.",
              retryAvailable: false as const,
              detectedAt: new Date().toISOString(),
            };
            console.error(
              `[TERMINALIZATION_GUARD][FAIL-CLOSED] session=${sessionId} finalStatus=${_effectiveFinalStatus} ` +
              `outputStatus=${_effectiveOutputStatus} → OVERRIDING TO failed/failed: promptHash missing on positive outcome.`,
            );
            await storage.updateSessionAdaptiveIntelligence(sessionId, {
              failedTerminalEvidence: _promptHashEvidence,
              failedTerminalAt: _promptHashEvidence.detectedAt,
              terminalizationGuardEnforced: true,
              terminalizationGuardReason: "promptHash_missing_on_positive_outcome",
            }).catch((e: unknown) => console.error(
              `[TERMINALIZATION_GUARD][ADJUNCT-WRITE-FAILED] session=${sessionId}: ` +
              `promptHash guard evidence write failed — session overridden to failed/failed in memory ` +
              `but DB record may be inconsistent. Error:`,
              e instanceof Error ? e.message : String(e),
            ));
            _effectiveFinalStatus = "failed";
            _effectiveOutputStatus = "failed";
          } else {
            console.info(
              `[TERMINALIZATION_GUARD] session=${sessionId} finalStatus=${_effectiveFinalStatus} ` +
              `synthesisMs=${_guardSynthMs} synthesisStatus=${_synthStatusValue ?? "null"} ` +
              `routeFamily=${_guardRouteFamily ?? (_guardRouteFamilyUnavailableReason ? "unavailable_reason_recorded" : "?")} ` +
              `routeProfile=${_guardSession.routeProfile ?? "absent"} ` +
              `promptHash=${_guardPromptHash ? "present" : "absent"} — OK`,
            );
          }
        }
      }
  } catch (_guardErr) {
    // Guard read failed — re-throw to fail closed. A DB failure on the guard
    // session read must not silently allow an unvalidated terminal write.
    throw _guardErr;
  }
  // ─── END Task #1358: TERMINALIZATION GUARD (FAIL-CLOSED) ─────────────

  // ─── V2 DISPATCH (Task #1048 activation) ─────────────────────────────
  // Under TERMINAL_OUTCOME_V2: build a TerminalOutcome from the inputs
  // and route through the single V2 writer. This is the chokepoint that
  // makes "exactly one writer of terminal truth" hold at runtime.
  //
  // EXCEPTIONS — defer to legacy code path when:
  //   1. Inputs are bogus (terminalStateFromFinalStatus → null). The
  //      legacy path runs strict-mode validation and fail-closes to a
  //      HARDLOCK record with hardlockJustification, which the V2 writer
  //      cannot reproduce from inside its own dispatch.
  //   2. The session is already terminal-locked (terminalStateLocked).
  //      After Task #2379: terminalStateLocked=true here means either the canonical
  //      finalization gate already ran (authority: "canonical_finalization_gate") or
  //      this is a legacy session locked by the old Writer A provisional path.
  //      The legacy path enforces the write-once lock and returns the
  //      existing canonical record unchanged.
  if (isTerminalOutcomeV2Enabled()) {
    const _preCheckRow = await storage.getSession(sessionId).catch((err: unknown) => {
      throw new Error(
        `[FINALIZATION-GATE-V2] Pre-check session read failed for session ${sessionId} — failing closed. Original error: ${err instanceof Error ? err.message : String(err)}`
      );
    });
    if (!_preCheckRow) {
      throw new Error(
        `[FINALIZATION-GATE-V2] Pre-check session ${sessionId} not found — failing closed to prevent unvalidated terminal write.`
      );
    }
    const _preCheckAi = (_preCheckRow.adaptiveIntelligence as AdaptiveIntelligenceShape | null) || {};
    const _preLocked = _preCheckAi.terminalStateLocked === true;
    // L-6: Re-read synthesisMs from the V2 pre-check session snapshot (read after most guard
    // logic runs) to detect late-arriving stamps that raced the earlier guard read at line ~267.
    // If the synthesisMs guard incorrectly overrode status to failed/failed based on a stale
    // null read, and synthesisMs is now present in the fresher snapshot, correct the override
    // before computing the derived terminal state.
    if (_synthMsGuardOverrode) {
      const _postPreCheckSynthMs = _preCheckAi.synthesisMs ?? _preCheckAi.synthesisDurationMs ?? null;
      if (_postPreCheckSynthMs !== null) {
        console.warn(
          `[L-6][SYNTHMS-REREAD] session=${sessionId}: synthesisMs now present in V2 pre-check read ` +
          `(was null in guard read) — stale pre-claim read detected; correcting failed override ` +
          `back to (${finalStatus}, ${outputStatus}).`,
        );
        _effectiveFinalStatus = finalStatus;
        _effectiveOutputStatus = outputStatus;
        _synthMsGuardOverrode = false;
      }
    }
    const _derivedTerm = terminalStateFromFinalStatus(_effectiveFinalStatus, _effectiveOutputStatus);
    if (!_derivedTerm) {
      // V2 fail-loud: refuse to fall through to the legacy HARDLOCK column write.
      throw new Error(
        `[V2-TERMINAL] persistCanonicalTerminalState: cannot derive terminal state from (finalStatus='${_effectiveFinalStatus}', outputStatus='${_effectiveOutputStatus}') for session ${sessionId}; refusing to fall back to legacy HARDLOCK write under V2.`,
      );
    }
    if (_preLocked) {
      // Defer to legacy lock-honoring path below — it returns the
      // existing canonical state WITHOUT writing (lines 256-322 perform
      // only an audit log; no terminal-column write). This keeps the
      // single-writer invariant intact for already-locked sessions.
    } else {
    try {
      const _v2PubBase = deriveV2PublicationState(_effectiveFinalStatus, _effectiveOutputStatus);
      const session = _preCheckRow;
      const synth = (session.synthesizedOutput || "") as string;
      const std = (session.standardOutput || "") as string;
      const ai = (session.adaptiveIntelligence as AdaptiveIntelligenceShape | null) || {};
      // userInput is a runtime-added field on session rows (not on the
      // formal Drizzle schema); cast through the row to access it.
      const userInput = ((session as Record<string, unknown>).userInput as string | undefined) || "";

      // ── CPA-V1 advisory/certified terminal write redirect ───────────────────
      // Under CANONICAL_PUBLICATION_AUTHORITY_V1, storage.persistTerminalTruthAtomic
      // requires a canonicalPublicationDecisionId.  persistTerminalOutcome (the path
      // below) does not supply one, so the CPA-V1 guard blocks advisory and certified
      // writes.  When the resolved publication state is advisory or certified, delegate
      // to runCanonicalPublicationForSession — the same canonical write authority used
      // by the applyFinalizationGate CPA-V1 block (lines 5474-5556 of this file).
      //
      // The in-memory synthesized body (already flushed to the session row before this
      // call by the advisory recovery path) is passed as an extra candidate so the
      // arbiter sees it even when the artifact graph is absent or stale.  Bodies under
      // 300 chars are excluded so the canned "no usable answer" envelope (≈201 chars)
      // is never injected as a candidate.
      //
      // On success: return the canonical result without calling persistTerminalOutcome.
      // On failure: throw so the outer catch (line ~3001) propagates to the caller;
      //   the existing Part 4B advisory-recovery outer-catch handles the fallback.
      if (featureFlags.canonicalPublicationAuthorityV1 &&
          (_v2PubBase === "advisory" || _v2PubBase === "certified") &&
          // Task #1006: legacy/test sessions that pre-date CPA-V1 set
          // canonicalPublicationCompatibility='legacy_or_resumed_session' to
          // bypass this redirect and use persistTerminalOutcome directly.
          // This preserves publicationReasonCodeOverride and other caller-
          // supplied fields that the CPA-V1 arbiter does not consult.
          (ai.canonicalPublicationCompatibility as string | null) !== 'legacy_or_resumed_session') {
        const _pctSynthTrimmed = synth.trim();
        // Task #2760/#2761 — Use ensureCanonicalPublicationDecision (idempotent)
        // instead of runCanonicalPublicationForSession directly. This resolves
        // the CPA race condition: if computeFinalizationGate's concurrent CPA
        // path already locked the terminal state, ensureCanonicalPublicationDecision
        // returns the existing decision without attempting a duplicate write that
        // would otherwise hit the CPA-V1 storage guard and throw.
        const _pctEnsureResult = await ensureCanonicalPublicationDecision(storage, {
          sessionId,
          routeFamily: (ai.lockedRouteFamily as string | null) ?? (session as Record<string, unknown>).routeFamily as string | null ?? null,
          routeProfile: (ai.routeProfile as string | null) ?? null,
          proposedPublicationState: _v2PubBase as "certified" | "advisory",
          proposedFinalStatus: finalStatus,
          proposedOutputStatus: outputStatus,
          selectedBody: _pctSynthTrimmed.length >= 300 ? _pctSynthTrimmed : null,
          selectedArtifactId: null,
          reasonCode: "CPA_V1_PCT_REDIRECT",
          generationId: _terminalGeneration,
        });
        const _pctDecision = { publicationState: _pctEnsureResult.publicationState };
        const _pctPersisted = { canonicalPublicationDecisionId: _pctEnsureResult.canonicalPublicationDecisionId };
        const _pctInternalState: InternalTerminalState =
          _pctDecision.publicationState === "certified" ? "VALID_DECISION"
          : _pctDecision.publicationState === "advisory" ? "DEGRADED_DECISION"
          : "HARDLOCK";
        // Stamp extra caller fields (e.g. advisoryRecoveryFlaggedForGate, via, reason).
        if (extra && Object.keys(extra).length > 0) {
          await storage.updateSessionAdaptiveIntelligence(sessionId, { ...extra }).catch((e: unknown) =>
            console.warn(
              `[CPA-V1][persistCanonicalTerminalState] session=${sessionId}: extra stamp failed (non-fatal):`,
              e instanceof Error ? e.message : String(e),
            ),
          );
        }
        await storage.createAuditLog({
          sessionId,
          action: "canonical_terminal_lock_acquired",
          details: {
            producingGate: "persistCanonicalTerminalState_cpa_v1",
            outcome: _pctDecision.publicationState,
            terminalState: _pctInternalState,
            canonicalPublicationDecisionId:
              (_pctPersisted as { canonicalPublicationDecisionId?: string }).canonicalPublicationDecisionId ?? null,
          },
        }).catch((e: unknown) => console.warn(
          `[CPA-V1][persistCanonicalTerminalState] session=${sessionId}: audit write failed (non-fatal):`,
          e instanceof Error ? e.message : String(e),
        ));
        console.log(
          `[CPA-V1][persistCanonicalTerminalState] session=${sessionId}: ` +
          `canonical arbiter succeeded — publicationState=${_pctDecision.publicationState} ` +
          `terminalState=${_pctInternalState} (bypassed persistTerminalOutcome to supply canonicalPublicationDecisionId)`,
        );
        return { terminalState: _pctInternalState, publicationState: _pctDecision.publicationState };
      }
      // ── END CPA-V1 advisory/certified terminal write redirect ───────────────

      const fpa = _readV2FinalAnswer(ai as unknown as Record<string, unknown>);
      // Task #1359 — read synthesisStatus for downstream gate bypass decisions.
      // Passed to checkOutputIntegrityGate so the gate can bypass the 750-char
      // absolute minimum when synthesis did not complete (not_reached) or
      // when synthesis completed without significant output collapse (completed).
      const _synthStatusForGate = typeof ai.synthesisStatus === "string" ? ai.synthesisStatus as string : null;
      // Task #1280 Bug-B / Bug-C: when the session has substantive standard
      // output (≥ 300 chars) but no synthesized output or pre-computed final
      // answer, salvage that content rather than discarding it.
      //
      //  Bug-B (P11, finalStatus="failed"): runtimeError injection would
      //    short-circuit the resolver before it sees any content.  Promote
      //    v2Pub "failed" → "advisory" so the standard output is evaluated
      //    by the integrity gate and can be published.
      //
      //  Bug-C (P12/P14, v2Pub="withheld"): the resolver only gates on
      //    synthesizedOutput, not on standardOutput.  Pass std as
      //    synthesizedOutput so the integrity gate evaluates it; a gate
      //    approval returns "certified" from the resolver → Task #1277
      //    promotes "withheld" → "advisory".
      // Task #1300 Bug-D: strip BLOCK_* markers from std before evaluating
      // substantiveness and before passing to the resolver. Raw std may open
      // with `<!-- BLOCK_EXECUTIVE_BRIEF -->` (or any other BLOCK_* token),
      // which is listed verbatim in BANNED_INTERNAL_TOKENS. Passing raw std
      // as synthesizedOutput causes the truth-integrity gate's
      // containsBannedLanguage check to fire, withhold the content, and return
      // the canonical canned envelope — which then paired with publicationState
      // "advisory" triggers CANNED_ENVELOPE_AS_ADVISORY in
      // assertValidPublicationOutcome and stamps the session "failed".
      // Sanitizing strips the markers before either check runs, so the
      // gate sees clean substantive prose.
      const _stdSanitized = sanitizePublicOutput(std);
      // Task #1302 Bug-E (P12): synthesizedOutput may carry BLOCK_* markers
      // (e.g. <!-- BLOCK_EXECUTIVE_BRIEF -->) even when it contains ≥300 chars
      // of substantive prose. Passing raw synth to resolveTerminalOutcome causes
      // the truth-integrity gate's containsBannedLanguage check to fire on the
      // BLOCK_* token (listed in BANNED_INTERNAL_TOKENS), return the canonical
      // canned "no usable answer" envelope, and stamp the session "failed"
      // despite real content being present.
      //
      // Fix: sanitize synth with sanitizePublicOutput before the substantive
      // check and before passing to the resolver — the banned-token filter then
      // sees clean prose and the session is correctly published as "advisory".
      // Task #1571 Fix-B: declared as `let` so the collapse-rescue branch below
      // can rebind it to the FOQG-repaired body read from DB.
      let _synthSanitized = synth ? sanitizePublicOutput(synth) : null;
      // Task P0: Null the canned "no usable answer" envelope before any downstream gate
      // evaluates it. Without this guard, the 201-char canned envelope is TRUTHY and flows
      // into the output integrity gate as _synthBodyForGate, triggering BREACH_OUTPUT_COLLAPSE
      // (201 chars << baseline), which downgrades the session from advisory → withheld → failed
      // even when standardOutput carries substantive content. Nulling here lets _synthBodyForGate
      // fall through to _stdSanitized (the correct published body) and allows the audit-log
      // rescue path to evaluate clean content channels.
      if (_synthSanitized && isCannedNoUsableAnswerEnvelope(_synthSanitized)) {
        // Task #2304: route this discard through the canonical block-reason
        // contract. The detection logic (isCannedNoUsableAnswerEnvelope) is
        // unchanged and remains the input signal — this call only stamps the
        // discard with a typed, attributable reason so it is no longer an
        // out-of-band authority independent of shared/truth-integrity.ts.
        authorizeAnswerDiscard(
          "no_viable_candidate",
          "finalization-gate:canned-null",
          `session=${sessionId} bodyLen=${_synthSanitized.length}`,
        );
        console.log(
          `[CANNED-NULL][P0] session=${sessionId}: synthesizedOutput is the canned "no usable answer" ` +
          `envelope (${_synthSanitized.length} chars) — nulling before downstream gates to prevent ` +
          `BREACH_OUTPUT_COLLAPSE false-positive and allow rescue paths to see clean content channels.`,
        );
        _synthSanitized = null;
        // Task #2508 — stamp routeFamilyUnavailableReason so the TERMINALIZATION_GUARD
        // does not fail-close this session on the next pass.
        //
        // When a session hits a canned-withhold before route classification finalizes,
        // `routeFamily` is absent from both the session row and adaptiveIntelligence.
        // The TERMINALIZATION_GUARD at persistCanonicalTerminalState checks for EITHER
        // routeFamily OR a non-empty routeFamilyUnavailableReason string; without either,
        // it overrides the terminal state to failed/failed.  Writing the reason here — in
        // the same pass that detects and nulls the canned output — ensures the NEXT pass
        // sees a valid explanation and routes to withheld/advisory instead of failed.
        //
        // The guard is a boolean check (any non-empty string satisfies it, no allowlist),
        // so "canned_withhold_exit" is an unambiguous, query-friendly sentinel value.
        await storage.updateSessionAdaptiveIntelligence(sessionId, {
          routeFamilyUnavailableReason: "canned_withhold_exit",
        }).catch((e: unknown) => console.warn(
          `[CANNED-NULL][P0] session=${sessionId}: routeFamilyUnavailableReason stamp failed (non-blocking) — ` +
          `TERMINALIZATION_GUARD may still fail-close on next pass if routeFamily is also absent. Error: `,
          e instanceof Error ? e.message : String(e),
        ));
      }
      // Task #1431: mutable post-recovery body. When the synthesis recovery
      // ladder succeeds (BREACH_OUTPUT_COLLAPSE path), the recovered body is
      // written to DB but _synthSanitized remains the pre-recovery (collapsed)
      // value. The resolver at line ~820 receives the stale body, and
      // checkPublicationStateInvariants fires CERTIFIED_OUTPUT_COLLAPSE on the
      // old length, downgrading the session from certified → failed despite
      // the recovered body being substantive. Fix: track the recovered body
      // here and prefer it over _synthSanitized in the resolver call.
      let _synthRecovered: string | null = null;
      // Task #1302 Bug-E write-back: if sanitization stripped BLOCK_* markers from
      // synthesizedOutput, persist the clean version immediately. Without this, the
      // DB column retains the raw markers and the admin content endpoint reconstructs
      // finalOutput from it via sanitizeProtocolOutput (which does NOT strip BLOCK_*),
      // exposing the markers in admin observability even after the resolver sees clean prose.
      // Condition: synth is non-empty AND sanitization changed it (includes the
      // edge case where the entire synth was markers and _synthSanitized === "").
      // The previous guard also required `_synthSanitized` to be truthy, which
      // silently skipped marker-only synth bodies. Drop that check so the spec
      // invariant holds for all cases where sanitization altered the content.
      //
      // Task #1571 Fix-B: Guard against writing a collapsed canned-envelope back
      // over a FOQG-repaired body. When the original synth was marker-heavy and
      // sanitizePublicOutput strips all markers (leaving only the 201-char "I can't
      // release" canned message), the writeback would overwrite the repaired body that
      // FOQG (Fix-A) already wrote to DB. Gate: skip the writeback when the sanitized
      // result is ≤ 300 chars AND the original synth was substantive (> 300 chars) —
      // this is the marker-dominated collapse signature. The resolver receives
      // _synthSanitized in memory (still stripped clean) while the DB retains the
      // already-repaired body written by Fix-A.
      const _synthSanitizedIsCollapsed =
        synth !== null &&
        synth.length > 300 &&
        (_synthSanitized ?? "").length <= 300;
      if (synth && synth !== _synthSanitized && !_synthSanitizedIsCollapsed) {
        await storage.updateSessionSynthesizedOutput(sessionId, _synthSanitized ?? "");
        console.log(
          `[BLOCK-MARKER-WRITEBACK] Session ${sessionId}: synthesizedOutput had BLOCK_* markers — persisted sanitized version (${synth.length} → ${(_synthSanitized ?? "").length} chars)`,
        );
        // Task #1334 — emit SANITIZER_APPLIED audit event when BLOCK_* markers are stripped.
        const _markerCount = (synth.match(/<!--\s*BLOCK_[A-Z0-9_]*\s*-->/g) ?? []).length;
        emitSanitizerApplied(storage, {
          sessionId,
          markersStrippedCount: _markerCount > 0 ? _markerCount : 1,
          writebackPerformed: true,
          field: "synthesizedOutput",
        });
      } else if (_synthSanitizedIsCollapsed) {
        // Task #1571 Fix-B continued: Re-read the DB to get the FOQG-repaired body
        // (written by Fix-A in phase-controller). The in-memory `_synthSanitized` is the
        // collapsed canned-envelope; the DB now holds the substantive repaired body.
        // Re-reading and reassigning `_synthSanitized` (now a `let`) gives the resolver
        // the correct content instead of the 201-char collapsed envelope.
        try {
          const _refreshedSession = await storage.getSession(sessionId);
          const _refreshedSynth = _refreshedSession?.synthesizedOutput ?? null;
          if (_refreshedSynth && _refreshedSynth.length > (_synthSanitized ?? "").length) {
            const _refreshedSanitized = sanitizePublicOutput(_refreshedSynth);
            if (_refreshedSanitized.length > 300) {
              _synthSanitized = _refreshedSanitized;
              console.log(
                `[BLOCK-MARKER-WRITEBACK] Session ${sessionId}: re-read DB after collapse — upgraded _synthSanitized to ${_refreshedSanitized.length} chars from FOQG-repaired body`,
              );
            }
          }
        } catch (_refreshErr: unknown) {
          console.warn(
            `[BLOCK-MARKER-WRITEBACK] Session ${sessionId}: DB re-read after collapse failed (non-blocking): ` +
            `${_refreshErr instanceof Error ? _refreshErr.message : String(_refreshErr)}`,
          );
        }
        console.log(
          `[BLOCK-MARKER-WRITEBACK] Session ${sessionId}: sanitized result was collapsed — skipping writeback, _synthSanitized now ${(_synthSanitized ?? "").length} chars`,
        );
      }
      // Task #1306 Bug-I (P12 non-hard-fail ADES path): for decision-type sessions
      // where ADES ran to completion (no hard-fail) and produced a substantive
      // publicDecisionOutput (e.g. "Decision: Unclear | Confidence: Low ..."),
      // the synthesized_output DB column is typically short (raw synthesis before
      // decision-formatting) and ai.terminalOutcome?.finalAnswer is null at this
      // stage. Without a substantive synthesizedOutput, the resolver at line 329
      // receives null synth → returns "withheld" → Bug-G's withheld→advisory
      // promotion never fires because it requires the resolver to return "certified"
      // or "advisory".
      //
      // Fix: derive a sanitized publicDecisionOutput here and use it as an
      // additional fallback for the resolver's synthesizedOutput when both
      // _synthSanitized and fpa are insufficient. publicDecisionOutput is already
      // read in this file (lines ~1307-1309) and is NOT in the V1-field restricted
      // list guarded by the Task #1257/Task #1262 static checks. The sanitized
      // body then flows through the resolver's content-aware ladder; when it passes
      // the truth-integrity gate the resolver returns "certified" or "advisory",
      // which allows Bug-G's withheld→advisory promotion gate to fire.
      const _rawPdo = typeof ai.publicDecisionOutput === "string" ? (ai.publicDecisionOutput as string) : "";
      const _pdoSanitized = _rawPdo ? sanitizePublicOutput(_rawPdo) : null;
      const _pdoIsSubstantive = (_pdoSanitized?.length ?? 0) >= 300;

      // P0: Safety advisory fallback — when synthesis is null and this is a PAR session
      // with crisis/distress signals, build a minimum-safe advisory so the session
      // publishes as "advisory" rather than knowledge_gap. Always active (Task #2046 P0
      // permanent behavior; the SAFETY_PRE_SYNTH_V1 flag was removed in Task #2326).
      if (!_synthSanitized) {
        const _aiLockedFamily2046 =
          typeof ai.lockedRouteFamily === "string"
            ? (ai.lockedRouteFamily as string)
            : typeof ai.routeProfile === "string"
            ? (ai.routeProfile as string)
            : "";
        if (
          _aiLockedFamily2046 === "personal_advisory_reflection" ||
          _aiLockedFamily2046.includes("personal_advisory")
        ) {
          try {
            const {
              classifySafetyReferralSeverity: _classSev2046,
              buildMinimumSafeFallback: _buildFb2046,
            } = await import("./safety-referral");
            const _ui2046 = (session as Record<string, unknown>)?.userInput as string | undefined;
            if (_ui2046) {
              const _sev2046 = _classSev2046(_ui2046);
              if (_sev2046 !== "none") {
                _synthSanitized = _buildFb2046(_sev2046);
                console.log(JSON.stringify({
                  tag: "[SAFETY-REFERRAL]",
                  event: "finalization_safety_fallback",
                  severity: _sev2046,
                  sessionId,
                }));
              }
            }
          } catch (_sfe2046: unknown) {
            console.warn(
              `[SAFETY-REFERRAL] finalization safety fallback failed (non-fatal): ${_sfe2046 instanceof Error ? _sfe2046.message : String(_sfe2046)}`,
            );
          }
        }
      }

      // ── Durable delivery candidate recovery ──────────────────────────────
      //
      // When the first finalization attempt produced a substantive advisory body
      // and persisted it as a durableDeliveryCandidate in the AI JSONB blob, but
      // was pre-empted by the watchdog before persistTerminalTruthAtomic wrote the
      // final columns (session-2993 class failure, D-1), recover that body here
      // before evaluating the content channels. This makes re-finalization
      // (triggered by the watchdog → ensureCanonicalTerminalClosure) produce the
      // same advisory result as the original attempt rather than falling through to
      // the canned withhold sentinel.
      if (!_synthSanitized && !fpa) {
        const { readDurableDeliveryCandidate: _readDdc } = await import("./output/durable-delivery-candidate");
        const _durableCandidate = _readDdc(
          ai as unknown as Record<string, unknown>,
          _terminalGeneration,
          ({ candidateGenerationId, currentGenerationId }) => {
            console.warn(JSON.stringify({
              tag: "[DURABLE-CANDIDATE-RECOVERY]",
              event: "durable_delivery_candidate_rejected_stale_generation",
              sessionId,
              candidateGenerationId,
              currentGenerationId,
            }));
            storage.createAuditLog({
              sessionId,
              action: "durable_delivery_candidate_rejected_stale_generation",
              details: { candidateGenerationId, currentGenerationId, site: "persistCanonicalTerminalState_recovery" },
            }).catch((e: unknown) => console.warn(`[DDC-STALE-REJECT] session=${sessionId}: audit log write failed:`, e instanceof Error ? e.message : String(e)));
          },
        );
        if (_durableCandidate) {
          console.info(JSON.stringify({
            tag: "[DURABLE-CANDIDATE-RECOVERY]",
            event: "durable_candidate_recovered",
            sessionId,
            source: _durableCandidate.source,
            bodyLength: _durableCandidate.body.length,
            publicationState: _durableCandidate.publicationState,
            createdAt: _durableCandidate.createdAt,
          }));
          _synthSanitized = _durableCandidate.body;
        }
      }

      const _synthIsSubstantive = (_synthSanitized?.length ?? 0) >= 300 && !fpa;
      const _stdIsSubstantive = _stdSanitized.length >= 300 && !_synthIsSubstantive && !fpa;
      const _pdoOnlySubstantive = _pdoIsSubstantive && !_synthIsSubstantive && !_stdIsSubstantive && !fpa;

      // Task #1478 — Audit-log rescue: when all primary content channels (synth,
      // std, pdo, fpa) are absent and the session would publish as "failed", check
      // the last `phase_passed` audit-log body as a final rescue candidate.
      //
      // Root cause (P14 sid=1307): Anthropic credit exhaustion during synthesis
      // leaves synthesizedOutput=null while phase-passed bodies carry 5,000+
      // chars of substantive content. The admin content endpoint already
      // reconstructs this body from audit logs (routes.ts ~L6396); the terminal
      // finalization path did not, losing it entirely. This mirrors that same
      // logic so provider-error sessions publish as advisory instead of failed.
      //
      // Gates (ALL must hold to attempt rescue):
      //   (a) _v2PubBase === "failed" OR "withheld" — rescue failing or withheld
      //       sessions. Task #2609 extends coverage to withheld: a session withheld
      //       because synthesis produced a canned "no answer" envelope (Task #1968)
      //       may still have substantive content in a phase_passed audit-log body.
      //   (b) No primary content channel is substantive
      //   (c) terminalizationGuardEnforced !== true — explicit hard-exception
      //       exclusion: sessions where the terminalization guard enforced a
      //       fail-close (synthesisMs missing on positive outcome, routeFamily
      //       missing, etc.) are GENUINE structural integrity violations and must
      //       remain "failed" regardless of audit-log content. These are not
      //       provider-error degradations; promoting them via audit-log bodies
      //       would misclassify a real system fault as a recoverable advisory.
      //   (d) The rescued body is ≥ 500 chars after sanitization
      //   (e) containsNonDeliverableArtifact returns null (no ADES markers)
      //
      // Rationale for gate (c): the terminalization guard stamps
      // `ai.terminalizationGuardEnforced = true` only when it actively overrides
      // a session to failed (e.g. synthesisMs_missing_positive_outcome,
      // routeFamily_missing_all_terminal_writes). Provider-error sessions with
      // synthesisStatus="skipped_with_reason" are EXEMPTED by the guard and do
      // NOT have this flag — so the P14 rescue path remains open for them.
      const _isTerminalizationGuardEnforced = ai.terminalizationGuardEnforced === true;
      let _auditLogRescueBody: string | null = null;
      let _auditLogRescueIsSubstantive = false;
      if ((_v2PubBase === "failed" || _v2PubBase === "withheld") && !_isTerminalizationGuardEnforced && !_synthIsSubstantive && !_stdIsSubstantive && !_pdoOnlySubstantive && !fpa) {
        try {
          const _phaseLogs = await storage.getAuditLogs(sessionId);
          const _passedLogs = _phaseLogs.filter((l: AuditLog) => l.action === "phase_passed" && l.output);
          if (_passedLogs.length > 0) {
            let _lastBody: string | null = null;
            const _phaseRoute = session?.phaseRoute as string[] | null | undefined;
            if (_phaseRoute && _phaseRoute.length > 0) {
              const _routeIdx = new Map(_phaseRoute.map((pid, i) => [pid, i]));
              const _sorted = _passedLogs
                .filter((l: AuditLog) => {
                  const d = l.details as Record<string, unknown> | null;
                  return d && typeof d.phaseId === "string" && _routeIdx.has(d.phaseId);
                })
                .sort((a: AuditLog, b: AuditLog) => {
                  const da = (a.details as Record<string, unknown> | null)?.phaseId as string ?? "";
                  const db = (b.details as Record<string, unknown> | null)?.phaseId as string ?? "";
                  return (_routeIdx.get(da) ?? 0) - (_routeIdx.get(db) ?? 0);
                });
              _lastBody = _sorted.length > 0 ? _sorted[_sorted.length - 1].output : _passedLogs[0].output;
            } else {
              const _byTime = [..._passedLogs].sort((a: AuditLog, b: AuditLog) =>
                new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
              );
              _lastBody = _byTime[_byTime.length - 1].output;
            }
            // Task #2550 — Replace bare falsy check with an explicit floor guard so
            // short but non-empty bodies (e.g. 50-char degraded stubs) are blocked at
            // the inner entry gate rather than flowing through the full
            // sharpening/refusal/integrity pipeline before being rejected at the
            // 500-char post-sanitization floor. Uses the same RESCUE_ATTEMPT_FLOOR = 200
            // constant as evaluateAuditLogRescueCandidate and PATH A's resolveFinalPublicAnswer.
            if (_lastBody && _lastBody.trim().length >= RESCUE_ATTEMPT_FLOOR) {
              const _rescued = sanitizePublicOutput(_lastBody);
              if (_rescued.length >= 500 && containsNonDeliverableArtifact(_rescued) === null) {
                // BUG-16 / BUG-20: The rescue path promotes the last phase_passed body directly,
                // bypassing synthesizeFinalAnswer and the four-layer quality contract entirely.
                // Apply language sharpening here so rescue-path outputs meet the same tone and
                // language quality bar as synthesised outputs. Sharpening is non-blocking — if it
                // fails or produces an empty result the original sanitised body is preserved.

                // ── Step 1: Protocol leak gate ─────────────────────────────────────────────
                // Rescued bodies are raw phase output — they can contain internal protocol
                // tokens (phase IDs, enforcement codes, internal layer names) that must never
                // reach public output. Run the banned-language filter before any promotion.
                // If a banned token is detected, reject this rescue candidate entirely.
                let _rescueBannedHit: import("./output/banned-language-filter").BannedLanguageHit | null = null;
                try {
                  const { containsBannedLanguage } = await import("./output/banned-language-filter");
                  _rescueBannedHit = containsBannedLanguage(_rescued);
                } catch (_blErr) {
                  console.warn(
                    `[TASK1478-AUDIT-LOG-RESCUE] Session ${sessionId}: banned-language check failed (non-fatal, continuing):`,
                    _blErr instanceof Error ? _blErr.message : String(_blErr),
                  );
                }
                if (_rescueBannedHit !== null) {
                  console.warn(
                    `[TASK1478-AUDIT-LOG-RESCUE] Session ${sessionId}: rescued body contains banned token ` +
                    `"${_rescueBannedHit.match}" (${_rescueBannedHit.kind}) — rejecting rescue candidate to prevent protocol leak.`,
                  );
                  // Do not promote this body — fall through to the existing "body rejected" log below.
                } else {
                // ── Task #1895: Rescue cop-out gate ───────────────────────────────────────
                // Before sharpening or promoting, verify the sanitized body is not an AI
                // refusal / cop-out. Raw phase outputs that the model delivered as "I cannot
                // help with this" or "as an AI language model..." must fail the session
                // cleanly rather than being published as an advisory answer.
                const _rescueRefusalResult = detectRefusal(_rescued);
                if (_rescueRefusalResult.isRefusal) {
                  console.warn(
                    `[TASK1895-RESCUE-COPOUT-GATE] Session ${sessionId}: rescued body contains AI cop-out / refusal language ` +
                    `(patterns: ${_rescueRefusalResult.matchedPatterns.slice(0, 2).join(", ")}) — rejecting rescue candidate. ` +
                    `Session will fail cleanly instead of publishing a non-answer.`,
                  );
                  // Do not set _auditLogRescueIsSubstantive — session stays failed.
                } else {
                // ── Repair 2 / Repair 9: Provisional DDC — write pre-sharpening body NOW ─
                // Write the sanitized rescue body as a durable delivery candidate BEFORE
                // calling applyFinalLanguageSharpening. This guarantees watchdog recovery
                // is possible even if sharpening throws AND the downstream integrity gate
                // also fails (both failures together would leave _auditLogRescueIsSubstantive
                // false and skip the post-gate DDC write, losing the body).
                //
                // Repair 2 fix: the candidate is now stored with generationId: _terminalGeneration
                // (the actual current route-execution generation) instead of null. This allows
                // the DDC reader to accept it after a process crash when the new finalization
                // attempt passes the same _terminalGeneration — which it will if the session
                // generation has not been incremented by a hard-restart reroute.
                let _provisionalDdcWritten = false;
                const _preDdcRouteFamily = (ai.lockedRouteFamily as string | null)
                  ?? (ai.routeProfile as string | null)
                  ?? null;
                try {
                  const {
                    buildDurableDeliveryCandidate: _buildDdcPre,
                    isSubstantiveDeliveryBody: _isSubstPre,
                  } = await import("./output/durable-delivery-candidate");
                  if (_isSubstPre(_rescued)) {
                    const _preDdc = _buildDdcPre({
                      body: _rescued,
                      source: "pre_sharpening_fallback",
                      routeFamily: _preDdcRouteFamily,
                      generationId: _terminalGeneration,
                      outputIntegrityPassed: true,
                      outputContractPassed: null,
                      safetyCompatible: true,
                      publicationState: "advisory",
                    });
                    await (storage.updateSessionAdaptiveIntelligence as unknown as (
                      id: number, patch: Record<string, unknown>,
                    ) => Promise<void>)(sessionId, {
                      durableDeliveryCandidate: _preDdc,
                      durableDeliveryCandidatePersistedAt: _preDdc.createdAt,
                      durableDeliveryCandidateSha256: _preDdc.bodySha256,
                    });
                    _provisionalDdcWritten = true;
                    storage.createAuditLog({
                      sessionId,
                      action: "pre_sharpening_candidate_persisted",
                      details: {
                        source: "pre_sharpening_fallback",
                        bodyLength: _preDdc.body.length,
                        bodySha256: _preDdc.bodySha256,
                        routeFamily: _preDdc.routeFamily,
                        generationId: _terminalGeneration,
                        publicationState: "advisory",
                      },
                    }).catch((e: unknown) =>
                      console.warn(
                        `[PRE-SHARPEN-DDC] Session ${sessionId}: audit log write failed:`,
                        e instanceof Error ? e.message : String(e),
                      ),
                    );
                  }
                } catch (_preDdcErr: unknown) {
                  console.warn(
                    `[PRE-SHARPEN-DDC] Session ${sessionId}: provisional DDC persist failed (non-fatal): ` +
                    (_preDdcErr instanceof Error ? _preDdcErr.message : String(_preDdcErr)),
                  );
                }
                // ── Step 2: Language sharpening ───────────────────────────────────────────
                let _sharpenedRescueBody = _rescued;
                try {
                  const { applyFinalLanguageSharpening } = await import("./final-language-sharpening");
                  const _rescueLockedFamily = _preDdcRouteFamily;
                  const _sharpenResult = applyFinalLanguageSharpening({
                    output: _rescued,
                    lockedRouteFamily: _rescueLockedFamily,
                    sessionId,
                  });
                  if (_sharpenResult.output && _sharpenResult.output.trim().length >= 500) {
                    _sharpenedRescueBody = _sharpenResult.output;
                    // Repair 2C: Replace provisional DDC with the sharpened body so that
                    // watchdog recovery reads the higher-quality sharpened version.
                    // Same generationId as the provisional write — same session generation.
                    if (_provisionalDdcWritten) {
                      try {
                        const {
                          buildDurableDeliveryCandidate: _buildDdcSharp,
                          isSubstantiveDeliveryBody: _isSubstSharp,
                        } = await import("./output/durable-delivery-candidate");
                        if (_isSubstSharp(_sharpenedRescueBody)) {
                          const _sharpenedDdc = _buildDdcSharp({
                            body: _sharpenedRescueBody,
                            source: "audit_log_rescue",
                            routeFamily: _preDdcRouteFamily,
                            generationId: _terminalGeneration,
                            outputIntegrityPassed: true,
                            outputContractPassed: null,
                            safetyCompatible: true,
                            publicationState: "advisory",
                          });
                          await (storage.updateSessionAdaptiveIntelligence as unknown as (
                            id: number, patch: Record<string, unknown>,
                          ) => Promise<void>)(sessionId, {
                            durableDeliveryCandidate: _sharpenedDdc,
                            durableDeliveryCandidatePersistedAt: _sharpenedDdc.createdAt,
                            durableDeliveryCandidateSha256: _sharpenedDdc.bodySha256,
                          });
                          storage.createAuditLog({
                            sessionId,
                            action: "pre_sharpening_candidate_replaced",
                            details: {
                              source: "audit_log_rescue",
                              bodyLength: _sharpenedDdc.body.length,
                              bodySha256: _sharpenedDdc.bodySha256,
                              generationId: _terminalGeneration,
                            },
                          }).catch((e: unknown) =>
                            console.warn(
                              `[PRE-SHARPEN-DDC] Session ${sessionId}: replacement audit log write failed:`,
                              e instanceof Error ? e.message : String(e),
                            ),
                          );
                        }
                      } catch (_replaceDdcErr: unknown) {
                        console.warn(
                          `[PRE-SHARPEN-DDC] Session ${sessionId}: sharpened DDC replacement failed (non-fatal, provisional remains): ` +
                          (_replaceDdcErr instanceof Error ? _replaceDdcErr.message : String(_replaceDdcErr)),
                        );
                      }
                    }
                  }
                } catch (_rescueSharpenErr) {
                  // Task #2300 (BUG-012 hardening): a sharpening failure — including an
                  // "Unregistered route family" enforcement error — means the LATER
                  // sharpening step could not confirm/process the body. It is not evidence
                  // that the pre-sharpening `_rescued` body itself is unsafe: `_rescued` has
                  // already independently passed the banned-language check and the
                  // cop-out/refusal gate above. Discarding it here would be the same
                  // discard-after-repair defect fixed in shared/truth-integrity.ts (Blocks
                  // D/E): a later, unrelated verification step failing must never overwrite
                  // an already-vetted candidate with canned withhold text. `_sharpenedRescueBody`
                  // is already initialized to `_rescued` above and was never reassigned before
                  // this throw, so leaving it untouched here falls back to the last-known-good
                  // pre-sharpening body instead of forcing a rejection.
                  const _sharpenErrMsg = _rescueSharpenErr instanceof Error
                    ? _rescueSharpenErr.message : String(_rescueSharpenErr);
                  const _isUnknownRouteFamily = _sharpenErrMsg.includes("Unregistered route family");
                  if (_isUnknownRouteFamily) {
                    console.error(
                      `[BUG-012][RESCUE-SHARPEN-FALLBACK] Session ${sessionId}: ` +
                      `sharpening failed (route family not registered in sharpening resolver) — ` +
                      `falling back to pre-sharpening rescue body instead of rejecting it. ` +
                      `error="${_sharpenErrMsg}"`,
                    );
                  } else {
                    console.warn(
                      `[TASK1478-AUDIT-LOG-RESCUE] Session ${sessionId}: sharpening failed (non-fatal, using unsharpen body):`,
                      _sharpenErrMsg,
                    );
                  }
                  // Repair 2D: Emit audit event so recovery paths can confirm the
                  // provisional DDC is the best available body. Do NOT null the
                  // provisional DDC or overwrite synthesizedOutput with empty/canned text.
                  if (_provisionalDdcWritten) {
                    storage.createAuditLog({
                      sessionId,
                      action: "pre_sharpening_candidate_reused_after_failure",
                      details: {
                        error: _sharpenErrMsg,
                        generationId: _terminalGeneration,
                      },
                    }).catch((e: unknown) =>
                      console.warn(
                        `[PRE-SHARPEN-DDC] Session ${sessionId}: reuse audit log write failed:`,
                        e instanceof Error ? e.message : String(e),
                      ),
                    );
                  }
                }
                // BUG-007: Gate the audit-log rescue body through checkOutputIntegrityGate
                // before promoting it to advisory. Without this, a collapsed rescue body
                // (e.g. a phase_passed log entry that is present but substance-free) can
                // bypass the main integrity gate at line ~895 when _synthSanitized is non-null
                // and takes the gate slot first. We gate the rescue body here, at the point
                // of construction, to block promotion of breached rescue bodies regardless of
                // what _synthSanitized contains.
                let _rescueGatePassed = true;
                try {
                  const _auditRescueGateResult = checkOutputIntegrityGate({
                    sessionId,
                    synthesizedOutput: _sharpenedRescueBody,
                    baselineOutput: _stdSanitized || null,
                    publicationState: "advisory",
                    synthesisStatus: "rescue",
                  });
                  if (_auditRescueGateResult.breach) {
                    _rescueGatePassed = false;
                    console.error(
                      `[BUG-007][AUDIT-LOG-RESCUE-GATE] session=${sessionId}: ` +
                      `audit-log rescue body BLOCKED — breachType=${_auditRescueGateResult.breachType} ` +
                      `outputLen=${_auditRescueGateResult.outputLen} baselineLen=${_auditRescueGateResult.baselineLen} ` +
                      `detail: ${_auditRescueGateResult.breachDetail}`,
                    );
                  }
                } catch (_rescueGateErr) {
                  // BUG-007: Fail-CLOSED — if the gate throws, the rescue body is
                  // rejected. An answer that cannot be gated must not be published.
                  // Fail-open would allow a substance-free or malformed rescue body
                  // to bypass the final integrity gate and reach users as advisory.
                  _rescueGatePassed = false;
                  console.error(
                    `[BUG-007][AUDIT-LOG-RESCUE-GATE] session=${sessionId}: integrity gate threw — ` +
                    `rescue body REJECTED (fail-closed):`,
                    _rescueGateErr instanceof Error ? _rescueGateErr.message : String(_rescueGateErr),
                  );
                }
                if (_rescueGatePassed) {
                  _auditLogRescueBody = _sharpenedRescueBody;
                  _auditLogRescueIsSubstantive = true;
                  console.log(
                    `[TASK1478-AUDIT-LOG-RESCUE] Session ${sessionId}: rescued ${_rescued.length}-char body ` +
                    `from last phase_passed log — promoting to advisory instead of failed.`,
                  );
                }
                } // end: else (_rescueRefusalResult not a refusal)
                } // end: else (_rescueBannedHit === null)
              } else {
                console.log(
                  `[TASK1478-AUDIT-LOG-RESCUE] Session ${sessionId}: last phase_passed body rejected ` +
                  `(len=${(_rescued).length} nonDeliverable=${containsNonDeliverableArtifact(_rescued) !== null})`,
                );
              }
            }
          }
        } catch (_rescueErr) {
          console.warn(
            `[TASK1478-AUDIT-LOG-RESCUE] Session ${sessionId}: audit-log rescue failed:`,
            _rescueErr instanceof Error ? _rescueErr.message : String(_rescueErr),
          );
        }
      }

      let v2Pub: TerminalOutcomePublicationState =
        _v2PubBase === "failed" && (_synthIsSubstantive || _stdIsSubstantive || _pdoOnlySubstantive || _auditLogRescueIsSubstantive) ? "advisory" : _v2PubBase;
      // Task #1968: Promote withheld → advisory when the audit-log rescue found substantive
      // content. A session withheld because synthesis produced a canned "no answer" envelope
      // but whose last phase_passed body is genuine advisory content should surface that content
      // rather than suppress entirely. The synthesis canned-envelope check already nulled the
      // canned body; the rescue content is the only substantive signal available.
      if (v2Pub === "withheld" && _auditLogRescueIsSubstantive) {
        v2Pub = "advisory";
        // Task #2621: BLOCKING quality gate for withheld→advisory rescue path.
        // Mirrors the failed→advisory gate at ~line 1191. A rescue body that passed
        // the entry length floor and refusal check is not automatically publication-ready;
        // validateAndGateOutput runs the full FOQG suite and reverts v2Pub to "withheld"
        // if the body does not pass. Empty userInput skips the gate (same behaviour as
        // the failed path) because the gate is prompt-aware.
        const _rescueBodyForFoqgWithheld = await (async () => {
          const _sps = (await import("./output-sanitizer")).stripPublicBodyScaffold;
          if (_auditLogRescueBody) {
            const _r = _sps(_auditLogRescueBody);
            if (_r !== null && _r.length >= 200) return _r;
          }
          return null;
        })();
        if (!_rescueBodyForFoqgWithheld) {
          v2Pub = "withheld";
          // Clear rescue sentinel so the downstream resolver cannot re-use the blocked body.
          _auditLogRescueBody = null;
          _auditLogRescueIsSubstantive = false;
          storage.createAuditLog({
            sessionId,
            action: "rescue_quality_gate_blocked",
            details: { rescuePath: "withheld_to_advisory", blockReason: "no_sanitized_rescue_body" },
          }).catch((e: unknown) => console.warn(`[RESCUE-QUALITY-GATE] Audit log write failed (session ${sessionId}):`, e));
        } else if (userInput.trim().length > 0) {
          try {
            const { validateAndGateOutput: _foqgWithheldFn } = await import("./final-output-quality-gate");
            const _foqgWithheldResult = await _foqgWithheldFn({
              synthesizedOutput: _rescueBodyForFoqgWithheld,
              publicDecisionOutput: null,
              userInput,
              routeFamily: (ai.lockedRouteFamily as string | null) ?? (session?.routeFamily as string | null) ?? (ai.domainFamily as string | null) ?? null,
              sessionId,
            });
            if (_foqgWithheldResult.action === "withhold") {
              // Blocking: revert the withheld→advisory promotion when quality gate rejects the rescue body.
              // Also clear rescue sentinel so the downstream resolver cannot re-promote via _auditLogRescueBody.
              v2Pub = "withheld";
              _auditLogRescueBody = null;
              _auditLogRescueIsSubstantive = false;
              console.warn(
                `[RESCUE-QUALITY-GATE][BLOCKED] session=${sessionId}: withheld→advisory rescue body did not ` +
                `pass quality gate — reverting to withheld. ` +
                `reason=${_foqgWithheldResult.reason} failedChecks=[${_foqgWithheldResult.failedChecks.join(",")}]`,
              );
              storage.createAuditLog({
                sessionId,
                action: "rescue_quality_gate_blocked",
                details: {
                  rescuePath: "withheld_to_advisory",
                  blockReason: _foqgWithheldResult.reason,
                  failedChecks: _foqgWithheldResult.failedChecks,
                },
              }).catch((e: unknown) => console.warn(`[RESCUE-QUALITY-GATE] Audit log write failed (session ${sessionId}):`, e));
            }
          } catch (_foqgWithheldErr) {
            // Blocking: revert the withheld→advisory promotion when quality gate throws.
            // Also clear rescue sentinel so the downstream resolver cannot re-promote via _auditLogRescueBody.
            v2Pub = "withheld";
            _auditLogRescueBody = null;
            _auditLogRescueIsSubstantive = false;
            console.error(
              `[RESCUE-QUALITY-GATE][BLOCKED] session=${sessionId}: quality gate threw during ` +
              `withheld→advisory rescue — reverting to withheld:`,
              _foqgWithheldErr instanceof Error ? _foqgWithheldErr.message : String(_foqgWithheldErr),
            );
            storage.createAuditLog({
              sessionId,
              action: "rescue_quality_gate_blocked",
              details: {
                rescuePath: "withheld_to_advisory",
                blockReason: "quality_gate_threw",
                errorMessage: _foqgWithheldErr instanceof Error ? _foqgWithheldErr.message : String(_foqgWithheldErr),
              },
            }).catch((e: unknown) => console.warn(`[RESCUE-QUALITY-GATE] Audit log write failed (session ${sessionId}):`, e));
          }
        }
        if (v2Pub === "advisory") {
          // Task #2609: emit RESCUE_PATH_PROMOTED for withheld→advisory via audit-log rescue,
          // parallel to the failed→advisory emit at line ~1226. Without this, the promotion
          // is invisible to telemetry and cannot be detected by integration tests.
          emitRescuePathPromoted(storage, {
            rescueType: "audit-log-rescue",
            fromState: "withheld",
            toState: "advisory",
            sessionId,
            detail: `withheld→advisory via audit-log rescue: auditLogRescue=${_auditLogRescueIsSubstantive}`,
          });
          emitRescuePathManifest(storage, sessionId);
        }
      }
      // Task #1826 — ECPE credibility-gate exception cap.
      // If the ECPE pipeline threw during phase_8 (the evidence credibility gate),
      // evidence integrity could not be confirmed. A "certified" result requires
      // confirmed evidence integrity; downgrade to "advisory" so the output is
      // still surfaced but its provenance is flagged as unverified.
      const _collectiveExecutionForCertification = (ai.collectivePlanExecution ?? null) as {
        degradedPhaseIds?: string[];
        phaseDegradationRecords?: Array<{ severity?: string }>;
      } | null;
      const _collectiveDegradedIds = _collectiveExecutionForCertification?.degradedPhaseIds ?? [];
      const _collectiveDegradationRecords = _collectiveExecutionForCertification?.phaseDegradationRecords ?? [];
      const _collectiveDegradationBlocksCertification = _collectiveDegradedIds.length > 0 &&
        (_collectiveDegradationRecords.length === 0 || _collectiveDegradationRecords.some(record => record.severity !== "informational"));
      if (v2Pub === "certified" && _collectiveDegradationBlocksCertification) {
        v2Pub = "advisory";
        await storage.updateSessionAdaptiveIntelligence(sessionId, {
          collectiveDegradationCertificationDowngrade: true,
          collectiveDegradationCertificationDowngradeAt: new Date().toISOString(),
          collectiveDegradationPhaseIds: _collectiveDegradedIds,
          collectiveDegradationPolicy: "fail_closed_without_informational_recovery_evidence",
        });
        await storage.createAuditLog({
          sessionId,
          action: "collective_degradation_certification_downgraded",
          details: { degradedPhaseIds: _collectiveDegradedIds, records: _collectiveDegradationRecords },
        });
      }

      if (v2Pub === "certified" && !!ai.ecpePipelineError) {
        v2Pub = "advisory";
        console.warn(
          `[ECPE-CAP] Session ${sessionId}: ECPE pipeline exception detected — downgrading certified → advisory`,
        );
        storage.updateSessionAdaptiveIntelligence(sessionId, {
          ecpeCertifiedDowngradeReason: "ecpe_pipeline_exception",
          ecpeCertifiedDowngradedAt: new Date().toISOString(),
        }).catch((patchErr: unknown) =>
          console.warn("[ECPE-CAP] Failed to patch ecpeCertifiedDowngradeReason:", patchErr),
        );
      }
      // Task #1334 — emit RESCUE_PATH_PROMOTED when Bug-B (failed → advisory) fires.
      // Task #1972 — OBSERVATIONAL quality gate on rescue path (thread 8).
      // Run validateAndGateOutput on the rescue body before emission. If the gate fails,
      // emit a rescue_quality_gate_breach audit event and log the failure, but publish the
      // rescue output anyway. The rescue path must NEVER become a publication blocker —
      // its purpose is to guarantee some output reaches publication in edge cases.
      if (_v2PubBase === "failed" && v2Pub === "advisory") {
        // Task #1972 step 8 — WHY-logic observational check on rescue path.
        // The rescue path bypasses synthesizeFinalAnswer so WHY-logic enforcement never ran.
        // Run checkUnverifiedAssertions on the actual rescue body (not the stale ai.whyLogicContradicted
        // flag, which only reflects synthesis-path enforcement). Non-blocking — rescue published regardless.
        const _rescueBodyForFoqgFailed = await (async () => { const _sps = (await import("./output-sanitizer")).stripPublicBodyScaffold; for (const _src of [_synthSanitized, fpa, _stdIsSubstantive ? _stdSanitized : null, _pdoOnlySubstantive ? _pdoSanitized : null, _auditLogRescueBody]) { if (!_src) continue; const _r = _sps(_src); if (_r !== null && _r.length >= 200) return _r; } return null; })();
        if (_rescueBodyForFoqgFailed) {
          try {
            const { checkUnverifiedAssertions: _checkWhyFailed } = await import("./synthesis-correction-layer");
            const _whyCheckFailed = _checkWhyFailed(_rescueBodyForFoqgFailed);
            if (!_whyCheckFailed.valid) {
              storage.createAuditLog({
                sessionId,
                action: "rescue_why_logic_breach",
                details: {
                  rescuePath: "failed_to_advisory",
                  whyCheckPattern: _whyCheckFailed.pattern,
                  whyCheckReason: _whyCheckFailed.reason,
                  observationalOnly: true,
                },
              }).catch((e: unknown) => console.warn(`[RESCUE-WHY-LOGIC] Audit log write failed (session ${sessionId}):`, e));
            }
          } catch (_whyCheckFailedErr) {
            console.warn(`[RESCUE-WHY-LOGIC] WHY-logic check threw (session ${sessionId}) — continuing:`,
              _whyCheckFailedErr instanceof Error ? _whyCheckFailedErr.message : String(_whyCheckFailedErr));
          }
        }
        if (!_rescueBodyForFoqgFailed) { v2Pub = "failed"; storage.createAuditLog({ sessionId, action: "rescue_quality_gate_blocked", details: { rescuePath: "failed_to_advisory", blockReason: "no_sanitized_rescue_body" } }).catch((e: unknown) => console.warn(`[RESCUE-QUALITY-GATE] Audit log write failed (session ${sessionId}):`, e)); } else if (userInput.trim().length > 0) {
          try {
            const { validateAndGateOutput: _foqgFailedFn } = await import("./final-output-quality-gate");
            const _foqgFailedResult = await _foqgFailedFn({
              synthesizedOutput: _rescueBodyForFoqgFailed,
              publicDecisionOutput: null,
              userInput,
              routeFamily: (ai.lockedRouteFamily as string | null) ?? (session?.routeFamily as string | null) ?? (ai.domainFamily as string | null) ?? null,
              sessionId,
            });
            if (_foqgFailedResult.action === "withhold") {
              // Non-blocking (Task #1972 step 8): the rescue path must NEVER become a
              // publication blocker — its purpose is to guarantee some output reaches
              // users in edge cases where synthesis failed. Log the breach for
              // observability and continue with v2Pub = "advisory".
              console.warn(
                `[RESCUE-QUALITY-GATE][OBSERVATIONAL] session=${sessionId}: failed→advisory rescue body ` +
                `did not pass quality gate — logging breach but keeping advisory publication. ` +
                `reason=${_foqgFailedResult.reason} failedChecks=[${_foqgFailedResult.failedChecks.join(",")}]`,
              );
              storage.createAuditLog({
                sessionId,
                action: "rescue_quality_gate_breach",
                details: {
                  rescuePath: "failed_to_advisory",
                  breachReason: _foqgFailedResult.reason,
                  failedChecks: _foqgFailedResult.failedChecks,
                  observationalOnly: true,
                },
              }).catch((e: unknown) => console.warn(`[RESCUE-QUALITY-GATE] Audit log write failed (session ${sessionId}):`, e));
            }
          } catch (_foqgFailedErr) {
            // Non-blocking (Task #1972 step 8): quality gate threw — log the breach but
            // keep advisory. A thrown gate must not revert an already-vetted rescue body.
            console.warn(
              `[RESCUE-QUALITY-GATE][OBSERVATIONAL] session=${sessionId}: quality gate threw during ` +
              `failed→advisory rescue — logging breach but keeping advisory publication:`,
              _foqgFailedErr instanceof Error ? _foqgFailedErr.message : String(_foqgFailedErr),
            );
            storage.createAuditLog({
              sessionId,
              action: "rescue_quality_gate_breach",
              details: {
                rescuePath: "failed_to_advisory",
                breachReason: "quality_gate_threw",
                errorMessage: _foqgFailedErr instanceof Error ? _foqgFailedErr.message : String(_foqgFailedErr),
                observationalOnly: true,
              },
            }).catch((e: unknown) => console.warn(`[RESCUE-QUALITY-GATE] Audit log write failed (session ${sessionId}):`, e));
          }
        }
        if (v2Pub === "advisory") {
          const _rescueType = _pdoOnlySubstantive ? "PDO" : _stdIsSubstantive ? "Bug-C" : _auditLogRescueIsSubstantive ? "audit-log-rescue" : "Bug-B";
          emitRescuePathPromoted(storage, {
            rescueType: _rescueType,
            fromState: "failed",
            toState: "advisory",
            sessionId,
            detail: `substantive content found: synth=${_synthIsSubstantive} std=${_stdIsSubstantive} pdo=${_pdoOnlySubstantive} auditLogRescue=${_auditLogRescueIsSubstantive}`,
          });
          // Task #1769 — ensure rescue-path sessions always produce a manifest entry
          // so channel-diagnostic coverage is not gapped by bypassed synthesizeFinalAnswer.
          emitRescuePathManifest(storage, sessionId);

          // D-6: When Bug-C promoted this session (std body is the rescue body),
          // write the advisory reason to the AI blob BEFORE CPA runs so the terminal
          // resolver projects ADVISORY_VERIFIED_PHASE_RESCUE instead of the generic
          // ADVISORY_R6_FIELD_PROJECTION_GAP. Re-entry-safe: survives a crash between
          // RESCUE_PATH_PROMOTED and the terminal lock write.
          //
          // D-7: Write a DDC from _stdSanitized so the finalization-gate DDC reader
          // finds a valid candidate and has_ddc=true in the terminal receipt.
          if (_stdIsSubstantive) {
            await (storage.updateSessionAdaptiveIntelligence as unknown as (
              id: number, patch: Record<string, unknown>,
            ) => Promise<void>)(sessionId, {
              publicationReasonCodeOverride: "ADVISORY_VERIFIED_PHASE_RESCUE",
              advisoryRecoveryCause: "bug_c_verified_phase_rescue",
              bugCRescuePromoted: true,
              bugCRescuePromotedAt: new Date().toISOString(),
            }).catch((e: unknown) =>
              console.warn(
                `[BUG-C-REASON] Session ${sessionId}: AI blob patch failed (non-fatal):`,
                e instanceof Error ? e.message : String(e),
              ),
            );

            try {
              const {
                buildDurableDeliveryCandidate: _buildDdcBugC,
                isSubstantiveDeliveryBody: _isSubstBugC,
              } = await import("./output/durable-delivery-candidate");
              if (_isSubstBugC(_stdSanitized)) {
                const _bugCRouteFamily =
                  (ai.lockedRouteFamily as string | null)
                  ?? (session?.routeFamily as string | null)
                  ?? (ai.domainFamily as string | null)
                  ?? null;
                const _bugCDdc = _buildDdcBugC({
                  body: _stdSanitized,
                  source: "advisory_recovery",
                  routeFamily: _bugCRouteFamily,
                  generationId: _terminalGeneration,
                  outputIntegrityPassed: true,
                  outputContractPassed: null,
                  safetyCompatible: true,
                  publicationState: "advisory",
                });
                await (storage.updateSessionAdaptiveIntelligence as unknown as (
                  id: number, patch: Record<string, unknown>,
                ) => Promise<void>)(sessionId, {
                  durableDeliveryCandidate: _bugCDdc,
                  durableDeliveryCandidatePersistedAt: _bugCDdc.createdAt,
                  durableDeliveryCandidateSha256: _bugCDdc.bodySha256,
                  advisoryRecoveryOutput: _stdSanitized,
                });
                storage.createAuditLog({
                  sessionId,
                  action: "durable_delivery_candidate_persisted",
                  details: {
                    source: "advisory_recovery",
                    trigger: "bug_c_std_rescue",
                    bodyLength: _bugCDdc.body.length,
                    bodySha256: _bugCDdc.bodySha256,
                    routeFamily: _bugCDdc.routeFamily,
                    publicationState: "advisory",
                  },
                }).catch((e: unknown) =>
                  console.warn(
                    `[BUG-C-DDC] Session ${sessionId}: audit log write failed (non-fatal):`,
                    e instanceof Error ? e.message : String(e),
                  ),
                );
              }
            } catch (_bugCDdcErr: unknown) {
              console.warn(
                `[BUG-C-DDC] Session ${sessionId}: DDC write failed (non-fatal): ` +
                (_bugCDdcErr instanceof Error ? _bugCDdcErr.message : String(_bugCDdcErr)),
              );
            }
          }
        }
      }
      // ─── Task #1358: OUTPUT INTEGRITY GATE — runtime enforcement ──────
      // Before routing to the resolver, check BREACH_OUTPUT_COLLAPSE for any
      // session that is about to be published as certified or advisory. A breach
      // means the synthesized output is below the minimum substance threshold
      // relative to the baseline, indicating a collapsed response that must not
      // be published. On breach, downgrade to withheld and record evidence.
      //
      // This wires checkOutputIntegrityGate into the ACTUAL runtime publication
      // path (not just the QA script), satisfying the hardening requirement that
      // collapsed advisory/certified outputs are blocked before persistence.
      //
      // _breachCollapseNonPromotable: set to true when BREACH_OUTPUT_COLLAPSE
      // recovery is exhausted. Blocks the downstream withheld→advisory promotion
      // gate so a collapsed session can NEVER be re-classified to advisory/certified
      // after exhausting recovery. A non-zero flag here means: the output was
      // collapsed AND all recovery attempts failed — publish nothing.
      //
      // H-6: Hydrate from persisted AI blob field on initial assignment. This
      // guards against stall-sweeper reruns where the in-memory flag was not set
      // in the current execution path but breach-collapse was recorded in a prior
      // run. Without this, a sweeper rerun can see _breachCollapseNonPromotable=false
      // and incorrectly re-promote a collapsed session to advisory.
      let _breachCollapseNonPromotable = (ai.breachCollapseNonPromotable === true);
      // Task #2310: tracks whether the recovery-path grounding guard demoted
      // certified → advisory. Declared here so the reason-code write site
      // (below, after legacyDefaults) can apply ADVISORY_TRUST_DEGRADED.
      let _recoveryGroundingDemotedReasonCode: string | null = null;
      if (v2Pub === "certified" || v2Pub === "advisory") {
        const _synthBodyForGate = _synthSanitized || fpa || (_stdIsSubstantive ? _stdSanitized : null) || (_pdoOnlySubstantive ? _pdoSanitized : null) || _auditLogRescueBody || null;
        const _integrityResult = checkOutputIntegrityGate({
          sessionId,
          synthesizedOutput: _synthBodyForGate,
          baselineOutput: _stdSanitized || null,
          publicationState: v2Pub,
          synthesisStatus: _synthStatusForGate,
        });
        // Task #2165 — Synthesis recovery as default synthesis layer.
        // When SYNTHESIS_RECOVERY_PROACTIVE=1 and the output passes the integrity gate
        // but is shorter than 2× the absolute minimum (near-breach zone), log the
        // proactive recovery eligibility so operators can monitor near-breach sessions.
        // The recovery ladder is re-invoked for near-breach outputs via the branch below.
        // Task #2362 — Non-destructive synthesis recovery + shadow mode.
        // Determine the effective recovery mode from SYNTHESIS_RECOVERY_PROACTIVE_MODE.
        // See feature-flags.ts for the full precedence and backward-compatibility rules.
        const _recoveryMode = getSynthesisRecoveryMode();
        const _shadowSampleRate = getSynthesisRecoveryShadowSampleRate();
        const _isNearBreach = !_integrityResult.breach
          && typeof _integrityResult.outputLen === "number"
          && _integrityResult.outputLen > 0
          && _integrityResult.outputLen < 2 * ABSOLUTE_MIN_CHARS;
        const _isProactiveRecovery = _isNearBreach && _recoveryMode === "enforce";
        const _isShadowRecovery = _isNearBreach
          && !_isProactiveRecovery
          && _recoveryMode === "shadow"
          && _shadowSampleRate > 0
          && Math.random() < _shadowSampleRate;

        if (_isProactiveRecovery) {
          console.info(
            `[SYNTHESIS-RECOVERY][PROACTIVE] session=${sessionId} ` +
            `near-breach output (len=${_integrityResult.outputLen}, threshold=${2 * ABSOLUTE_MIN_CHARS}): ` +
            `mode=enforce — triggering recovery ladder proactively. pub=${v2Pub}`,
          );
        }
        if (_isShadowRecovery) {
          console.info(
            `[SYNTHESIS-RECOVERY][SHADOW] session=${sessionId} ` +
            `near-breach output (len=${_integrityResult.outputLen}, threshold=${2 * ABSOLUTE_MIN_CHARS}): ` +
            `mode=shadow — running recovery without replacing incumbent. pub=${v2Pub}`,
          );
        }

        if (_integrityResult.breach || _isProactiveRecovery || _isShadowRecovery) {
          if (_integrityResult.breach) console.error(
            `[OUTPUT-INTEGRITY][RUNTIME][BREACH] session=${sessionId} ` +
            `BREACH_OUTPUT_COLLAPSE detected — invoking synthesis recovery ladder before downgrade. ` +
            `pub=${v2Pub} outputLen=${_integrityResult.outputLen} baselineLen=${_integrityResult.baselineLen} ` +
            `detail: ${_integrityResult.breachDetail}`,
          );
          // ── Task #1358 / #2362: SYNTHESIS RECOVERY LADDER ───────────────
          // Before downgrading to withheld, attempt to recover a usable body.
          // Task #2362 adds non-destructive selection: the recovery result is
          // compared to the incumbent via selectBestPublicationCandidate, and
          // only replaces the incumbent if it strictly beats it. Proactive-path
          // exhaustion retains the incumbent — it does NOT withhold.
          //
          // Dynamic imports: synthesis-recovery-ladder and final-answer-synthesizer
          // are loaded on-demand (breach/proactive path only) to keep the module
          // lean at module-load time.
          const { runSynthesisRecoveryLadder, RECOVERY_SYSTEM_PROMPT } = await import(
            "./output/synthesis-recovery-ladder"
          );
          const { callSynthesisForRecovery } = await import("./final-answer-synthesizer");

          // Task #2362 — Capture incumbent before recovery starts.
          const _incumbentBodyForRecovery = _synthSanitized || fpa
            || (_stdIsSubstantive ? _stdSanitized : null)
            || (_pdoOnlySubstantive ? _pdoSanitized : null)
            || _auditLogRescueBody || "";
          const _incumbentCandidate: RecoveryCandidate = {
            body: _incumbentBodyForRecovery,
            source: "incumbent",
            recoveryTrigger: _integrityResult.breach ? "breach" : "proactive_near_breach",
            integrity: {
              breach: _integrityResult.breach,
              breachType: _integrityResult.breachType,
              breachDetail: _integrityResult.breachDetail,
              outputLen: _integrityResult.outputLen,
              baselineLen: _integrityResult.baselineLen,
              passed: _integrityResult.passed,
            },
            grounding: {
              groundingCoverage: 0,
              evidenceAlignmentRank: ai.evidenceAlignmentPrePublicationVerdict === "valid_alignment" ? 1 : 0,
            },
            refusalDetected: false,
            contaminationDetected: false,
            hardBlockerCount: _integrityResult.breach ? 1 : 0,
            qualityDimensions: buildRecoveryQualityDimensions({
              body: _incumbentBodyForRecovery,
              integrityPassed: !_integrityResult.breach,
              evidenceAlignmentRank: ai.evidenceAlignmentPrePublicationVerdict === "valid_alignment" ? 1 : 0,
              groundingCoverage: 0,
              unsupportedClaimCount: 0,
            }),
          };

          // Task #2362 — Generation fencing: capture generation before recovery starts.
          // If the session advances to a new generation (hard restart) before the
          // recovery result is written, the stale candidate is discarded.
          const _capturedGeneration = typeof ai.routeExecutionGeneration === "number"
            ? ai.routeExecutionGeneration : 0;

          const _recoveryResult = await runSynthesisRecoveryLadder({
            sessionId,
            primaryBody: _synthBodyForGate,
            synthesizedOutput: _synthSanitized,
            standardOutput: _stdSanitized || null,
            publicDecisionOutput: _pdoSanitized,
            baselineOutput: _stdSanitized || null,
            publicationState: v2Pub as "certified" | "advisory",
            // V2: wire in the provider retry function so the ladder can
            // attempt LLM re-synthesis (P1 no-compression → P2 reduced-context
            // → P3 fallback) before falling through to content-substitution.
            providerRetrySynthesisFn: async (rung, prompt, maxTokens, timeoutMs) => {
              console.info(
                `[SYNTHESIS-RECOVERY][PROVIDER-RUNG] session=${sessionId} rung=${rung} ` +
                `maxTokens=${maxTokens} timeoutMs=${timeoutMs}`,
              );
              return callSynthesisForRecovery(prompt, RECOVERY_SYSTEM_PROMPT, maxTokens, timeoutMs, sessionId);
            },
            // BUG-007: Thread userInput and routeFamily so the ladder's quality gate
            // (validateAndGateOutput in _checkAndReturn) can detect refusal language,
            // missing advisory structure, and substance padding on recovered bodies.
            // _effectiveRouteFamily is not yet computed here (it is resolved after this
            // block); use the same fallback ladder the resolver uses at line ~1170+.
            userInput,
            routeFamily:
              (ai.lockedRouteFamily as string | null)
              ?? (session?.routeFamily as string | null)
              ?? (ai.domainFamily as string | null)
              ?? null,
          });

          // Task #2362 — Generation fencing: check for generation advancement.
          // Non-breach paths only (breach always proceeds — the session has a real problem).
          let _generationFenced = false;
          if (!_integrityResult.breach) {
            try {
              const _freshSession = await storage.getSession(sessionId).catch(() => null);
              const _freshAi = (_freshSession?.adaptiveIntelligence ?? {}) as Record<string, unknown>;
              const _currentGeneration = typeof _freshAi.routeExecutionGeneration === "number"
                ? _freshAi.routeExecutionGeneration : 0;
              if (_currentGeneration > _capturedGeneration) {
                _generationFenced = true;
                console.warn(
                  `[SYNTHESIS-RECOVERY][GENERATION-FENCE] session=${sessionId} ` +
                  `generation advanced ${_capturedGeneration}→${_currentGeneration} during recovery. ` +
                  `Stale candidate discarded. Incumbent retained.`,
                );
                void storage.createAuditLog({
                  sessionId,
                  action: "stale_generation_result_discarded",
                  details: {
                    capturedGeneration: _capturedGeneration,
                    currentGeneration: _currentGeneration,
                    recoveryMode: _recoveryMode,
                    incumbentRetained: true,
                  },
                }).catch((e: unknown) => console.warn(
                  `[GENERATION-FENCE] audit write failed (session ${sessionId}):`,
                  e instanceof Error ? e.message : String(e),
                ));
              }
            } catch (_genErr) {
              console.warn(
                `[SYNTHESIS-RECOVERY][GENERATION-FENCE] session=${sessionId}: ` +
                `generation check failed (non-blocking):`,
                _genErr instanceof Error ? _genErr.message : String(_genErr),
              );
            }
          }

          if (_recoveryResult.recovered && _recoveryResult.recoveredBody && !_generationFenced) {
            if (_integrityResult.breach) {
              // ── BREACH PATH: existing behavior (recoveryTrigger = "breach") ──────
              // Breach markers ONLY written here — never on proactive paths.
              console.info(
                `[OUTPUT-INTEGRITY][RUNTIME][RECOVERY] session=${sessionId} ` +
                `recovery SUCCEEDED via ${_recoveryResult.recoveredSource} — ` +
                `bodyLen=${_recoveryResult.recoveredBody.length} keeping pub=${v2Pub}`,
              );
              // Task #1431: capture recovered body so the resolver call below uses it.
              _synthRecovered = _recoveryResult.recoveredBody;
              await storage.updateSessionSynthesizedOutput(sessionId, _recoveryResult.recoveredBody).catch((e: unknown) => console.error(
                `[OUTPUT-INTEGRITY][RECOVERY-WRITE-FAILED] session=${sessionId}: ` +
                `recovered body write failed — session will finalize with original collapsed output. Error:`,
                e instanceof Error ? e.message : String(e),
              ));
              // Task #2362 (defect 1 fix): breach markers ONLY on actual breach path.
              storage.updateSessionAdaptiveIntelligence(sessionId, {
                breachOutputCollapse: true,
                breachOutputCollapseAt: new Date().toISOString(),
                breachOutputCollapseDetail: _integrityResult.breachDetail,
                breachOutputCollapseOutputLen: _integrityResult.outputLen,
                breachOutputCollapseBaselineLen: _integrityResult.baselineLen,
                outputIntegrityPassed: true,
                outputIntegrityBreaches: [_integrityResult.breachDetail],
                recoveryAttempted: true,
                recoverySucceeded: true,
                recoverySource: _recoveryResult.recoveredSource,
                recoveryLadderSteps: _recoveryResult.ladderStepsAttempted,
                recoveryTrigger: "breach",
              }).catch((e: unknown) => console.warn(
                `[OUTPUT-INTEGRITY][RECOVERY-STAMP-FAILED] session=${sessionId}: recovery success AI stamp failed:`,
                e instanceof Error ? e.message : String(e),
              ));
              // ── Task #2231 (R6): stamp salvaged completions "recovered" ──────
              const _r6Details = {
                source: `synthesis_recovery_ladder:${_recoveryResult.recoveredSource}`,
                emittedBy: "synthesis-recovery-ladder",
                recoveredBodyLen: _recoveryResult.recoveredBody.length,
                ladderStepsAttempted: _recoveryResult.ladderStepsAttempted,
                publicationState: v2Pub,
              };
              await storage.createAuditLog({
                sessionId,
                action: "synthesis_recovery_completed",
                details: _r6Details,
              }).catch((e: unknown) => console.warn(
                `[OUTPUT-INTEGRITY][RECOVERY-AUDIT-FAILED] session=${sessionId}: synthesis_recovery_completed write failed:`,
                e instanceof Error ? e.message : String(e),
              ));
              await storage.createAuditLog({
                sessionId,
                action: "finalization_rescue_completed",
                details: _r6Details,
              }).catch((e: unknown) => console.warn(
                `[OUTPUT-INTEGRITY][RECOVERY-AUDIT-FAILED] session=${sessionId}: finalization_rescue_completed compat row write failed:`,
                e instanceof Error ? e.message : String(e),
              ));
              // ── Task #2310: grounding guard on recovery success path ─────────
              if (v2Pub === "certified") {
                const _recovGroundingPassed = (ai.epistemicGrounding as { epistemicGroundingPassed?: boolean } | undefined)?.epistemicGroundingPassed;
                if (_recovGroundingPassed !== true) {
                  console.info(
                    `[RECOVERY-GROUNDING-GUARD] session=${sessionId} recovery succeeded but ` +
                    `epistemicGroundingPassed=${_recovGroundingPassed} — demoting certified → advisory`,
                  );
                  v2Pub = "advisory";
                  _recoveryGroundingDemotedReasonCode = "ADVISORY_TRUST_DEGRADED";
                  await storage.createAuditLog({
                    sessionId,
                    action: "recovery_path_cert_demoted_to_advisory",
                    details: {
                      reason: "grounding_not_passed",
                      epistemicGroundingPassed: _recovGroundingPassed,
                    },
                  }).catch((e: unknown) => console.warn(
                    `[RECOVERY-GROUNDING-GUARD] session=${sessionId}: ` +
                    `recovery_path_cert_demoted_to_advisory audit log write failed (non-blocking):`,
                    e instanceof Error ? e.message : String(e),
                  ));
                }
              }
              // ── END Task #2310 ───────────────────────────────────────────────
            } else if (_isShadowRecovery) {
              // ── SHADOW PATH: preserve incumbent unconditionally ───────────────
              // Run deterministic checks on candidate for operator observability.
              // Do NOT replace incumbent. Do NOT set breach markers.
              const _shadowCandidateBody = _recoveryResult.recoveredBody;
              const _shadowRefusal = detectRefusal(_shadowCandidateBody);
              const _shadowContaminated = containsNonDeliverableArtifact(_shadowCandidateBody) !== null;
              const _shadowCandidate: RecoveryCandidate = {
                body: _shadowCandidateBody,
                source: _recoveryResult.recoveredSource ?? "unknown",
                recoveryTrigger: "proactive_near_breach",
                integrity: {
                  breach: false,
                  breachType: null,
                  breachDetail: null,
                  outputLen: _shadowCandidateBody.length,
                  baselineLen: _integrityResult.baselineLen,
                  passed: true,
                },
                grounding: { groundingCoverage: 0, evidenceAlignmentRank: ai.evidenceAlignmentPrePublicationVerdict === "valid_alignment" ? 1 : 0 },
                refusalDetected: _shadowRefusal.isRefusal,
                contaminationDetected: _shadowContaminated,
                hardBlockerCount: 0,
                qualityDimensions: buildRecoveryQualityDimensions({
                  body: _shadowCandidateBody,
                  integrityPassed: true,
                  evidenceAlignmentRank: ai.evidenceAlignmentPrePublicationVerdict === "valid_alignment" ? 1 : 0,
                  groundingCoverage: 0,
                  unsupportedClaimCount: 0,
                }),
              };
              const _shadowSelection = selectBestPublicationCandidate(_incumbentCandidate, _shadowCandidate);
              const _incHash = _incumbentCandidate.body.length.toString(16);
              const _cndHash = _shadowCandidateBody.length.toString(16);
              void storage.createAuditLog({
                sessionId,
                action: "proactive_recovery_shadow_comparison",
                details: {
                  proactiveRecoveryAttempted: true,
                  proactiveRecoveryIncumbentHash: _incHash,
                  proactiveRecoveryCandidateHash: _cndHash,
                  proactiveRecoveryWinner: "not_published",
                  proactiveRecoveryMode: "shadow",
                  proactiveRecoverySelectionReasons: _shadowSelection.selectionReasons,
                  shadowWouldHaveSelected: _shadowSelection.winnerTag,
                  ladderStepsAttempted: _recoveryResult.ladderStepsAttempted,
                  candidateBodyLen: _shadowCandidateBody.length,
                  incumbentBodyLen: _incumbentCandidate.body.length,
                  candidateRefusalDetected: _shadowCandidate.refusalDetected,
                  candidateContaminationDetected: _shadowCandidate.contaminationDetected,
                },
              }).catch((e: unknown) => console.warn(
                `[SYNTHESIS-RECOVERY][SHADOW-AUDIT-FAILED] session=${sessionId}:`,
                e instanceof Error ? e.message : String(e),
              ));
              void storage.updateSessionAdaptiveIntelligence(sessionId, {
                proactiveRecoveryAttempted: true,
                proactiveRecoveryIncumbentHash: _incHash,
                proactiveRecoveryCandidateHash: _cndHash,
                proactiveRecoveryWinner: "not_published",
                proactiveRecoverySelectionReasons: _shadowSelection.selectionReasons,
                proactiveRecoveryMode: "shadow",
              }).catch((e: unknown) => console.warn(
                `[SYNTHESIS-RECOVERY][SHADOW-STAMP-FAILED] session=${sessionId}:`,
                e instanceof Error ? e.message : String(e),
              ));
              console.info(
                `[SYNTHESIS-RECOVERY][SHADOW] session=${sessionId} shadow comparison complete — ` +
                `incumbent preserved. shadowWouldHaveSelected=${_shadowSelection.winnerTag}`,
              );
            } else {
              // ── PROACTIVE ENFORCE PATH (recoveryTrigger = "proactive_near_breach") ──
              // Task #2362 (defect 1 fix): NO breach markers ever written on this path.
              // Task #2362: compare candidate with incumbent via selectBestPublicationCandidate.
              const _proactiveCandidateBody = _recoveryResult.recoveredBody;
              const _proactiveRefusal = detectRefusal(_proactiveCandidateBody);
              const _proactiveContaminated = containsNonDeliverableArtifact(_proactiveCandidateBody) !== null;
              const _proactiveCandidate: RecoveryCandidate = {
                body: _proactiveCandidateBody,
                source: _recoveryResult.recoveredSource ?? "unknown",
                recoveryTrigger: "proactive_near_breach",
                integrity: {
                  breach: false,
                  breachType: null,
                  breachDetail: null,
                  outputLen: _proactiveCandidateBody.length,
                  baselineLen: _integrityResult.baselineLen,
                  passed: true,
                },
                grounding: { groundingCoverage: 0, evidenceAlignmentRank: ai.evidenceAlignmentPrePublicationVerdict === "valid_alignment" ? 1 : 0 },
                refusalDetected: _proactiveRefusal.isRefusal,
                contaminationDetected: _proactiveContaminated,
                hardBlockerCount: 0,
                qualityDimensions: buildRecoveryQualityDimensions({
                  body: _proactiveCandidateBody,
                  integrityPassed: true,
                  evidenceAlignmentRank: ai.evidenceAlignmentPrePublicationVerdict === "valid_alignment" ? 1 : 0,
                  groundingCoverage: 0,
                  unsupportedClaimCount: 0,
                }),
              };
              const _proactiveSelection = selectBestPublicationCandidate(_incumbentCandidate, _proactiveCandidate);
              const _incHashP = _incumbentCandidate.body.length.toString(16);
              const _cndHashP = _proactiveCandidateBody.length.toString(16);
              if (_proactiveSelection.winnerTag === "candidate") {
                console.info(
                  `[SYNTHESIS-RECOVERY][PROACTIVE] session=${sessionId} ` +
                  `candidate SELECTED (${_proactiveSelection.reason}) — replacing incumbent. ` +
                  `candidateLen=${_proactiveCandidateBody.length} incumbentLen=${_incumbentCandidate.body.length}`,
                );
                _synthRecovered = _proactiveCandidateBody;
                await storage.updateSessionSynthesizedOutput(sessionId, _proactiveCandidateBody).catch((e: unknown) => console.error(
                  `[SYNTHESIS-RECOVERY][PROACTIVE-WRITE-FAILED] session=${sessionId}: proactive recovered body write failed. Error:`,
                  e instanceof Error ? e.message : String(e),
                ));
                void storage.updateSessionAdaptiveIntelligence(sessionId, {
                  recoveryAttempted: true,
                  recoverySucceeded: true,
                  recoverySource: _recoveryResult.recoveredSource,
                  recoveryLadderSteps: _recoveryResult.ladderStepsAttempted,
                  recoveryTrigger: "proactive_near_breach",
                  proactiveRecoveryAttempted: true,
                  proactiveRecoveryIncumbentHash: _incHashP,
                  proactiveRecoveryCandidateHash: _cndHashP,
                  proactiveRecoveryWinner: "candidate",
                  proactiveRecoverySelectionReasons: _proactiveSelection.selectionReasons,
                  proactiveRecoveryMode: "enforce",
                }).catch((e: unknown) => console.warn(
                  `[SYNTHESIS-RECOVERY][PROACTIVE-STAMP-FAILED] session=${sessionId}:`,
                  e instanceof Error ? e.message : String(e),
                ));
              } else {
                console.info(
                  `[SYNTHESIS-RECOVERY][PROACTIVE] session=${sessionId} ` +
                  `incumbent RETAINED (${_proactiveSelection.reason}) — candidate did not strictly beat incumbent.`,
                );
                void storage.updateSessionAdaptiveIntelligence(sessionId, {
                  recoveryAttempted: true,
                  recoverySucceeded: false,
                  recoveryLadderSteps: _recoveryResult.ladderStepsAttempted,
                  recoveryTrigger: "proactive_near_breach",
                  proactiveRecoveryAttempted: true,
                  proactiveRecoveryIncumbentHash: _incHashP,
                  proactiveRecoveryCandidateHash: _cndHashP,
                  proactiveRecoveryWinner: "incumbent",
                  proactiveRecoverySelectionReasons: _proactiveSelection.selectionReasons,
                  proactiveRecoveryMode: "enforce",
                }).catch((e: unknown) => console.warn(
                  `[SYNTHESIS-RECOVERY][PROACTIVE-RETAIN-STAMP-FAILED] session=${sessionId}:`,
                  e instanceof Error ? e.message : String(e),
                ));
              }
            }
          } else if (!_recoveryResult.recovered) {
            // Recovery ladder exhausted. Branch strictly on whether this was a real breach.
            if (_integrityResult.breach) {
              // ── BREACH EXHAUSTION: downgrade to withheld ───────────────────────
              console.error(
                `[OUTPUT-INTEGRITY][RUNTIME][RECOVERY] session=${sessionId} ` +
                `recovery EXHAUSTED after ${_recoveryResult.ladderStepsAttempted.length} step(s) — ` +
                `downgrading ${v2Pub} → withheld (NON-PROMOTABLE). detail: ${_recoveryResult.detail}`,
              );
              // H-6: Set primary in-memory breach markers BEFORE any persistence.
              v2Pub = "withheld";
              _breachCollapseNonPromotable = true;

              const _breachCollapseAt = new Date().toISOString();
              try {
                await storage.createAuditLog({
                  sessionId,
                  action: "breach_output_collapse",
                  details: {
                    breachDetail: _integrityResult.breachDetail,
                    downgradedFrom: v2Pub,
                    outputLen: _integrityResult.outputLen,
                    baselineLen: _integrityResult.baselineLen,
                    ladderStepsAttempted: _recoveryResult.ladderStepsAttempted,
                    recoveryExhaustionDetail: _recoveryResult.detail,
                    nonPromotable: true,
                    persistedAt: _breachCollapseAt,
                  },
                });
              } catch (e: unknown) {
                throw new Error(
                  `[OUTPUT-INTEGRITY][BREACH-AUDIT-FAILED] session=${sessionId}: ` +
                  `primary breach marker write to audit_logs failed — cannot proceed. ` +
                  `Original error: ${e instanceof Error ? e.message : String(e)}`
                );
              }

              await storage.updateSessionAdaptiveIntelligence(sessionId, {
                breachOutputCollapse: true,
                breachOutputCollapseAt: _breachCollapseAt,
                breachOutputCollapseDetail: _integrityResult.breachDetail,
                breachOutputCollapseDowngradedFrom: "withheld",
                breachOutputCollapseOutputLen: _integrityResult.outputLen,
                breachOutputCollapseBaselineLen: _integrityResult.baselineLen,
                outputIntegrityPassed: false,
                outputIntegrityBreaches: [_integrityResult.breachDetail],
                recoveryAttempted: true,
                recoverySucceeded: false,
                synthesisRecoveryLadderExhausted: true,
                recoveryLadderSteps: _recoveryResult.ladderStepsAttempted,
                recoveryExhaustionDetail: _recoveryResult.detail,
                breachCollapseNonPromotable: true,
                recoveryTrigger: "breach",
              }).catch((e: unknown) => console.error(
                `[OUTPUT-INTEGRITY][BREACH-AI-BLOB-FAILED] session=${sessionId}: ` +
                `secondary AI blob breach marker failed (primary audit log marker is durable). ` +
                `Error: ${e instanceof Error ? e.message : String(e)}`
              ));
            } else {
              // ── PROACTIVE EXHAUSTION: retain incumbent. DO NOT withhold. ──────
              // Task #2362 (defect 2 fix): the valid, non-breaching incumbent is
              // kept. No breachOutputCollapse. No _breachCollapseNonPromotable.
              // No v2Pub downgrade. Only proactive recovery metadata is written.
              console.info(
                `[SYNTHESIS-RECOVERY][PROACTIVE] session=${sessionId} ` +
                `proactive recovery EXHAUSTED after ${_recoveryResult.ladderStepsAttempted.length} step(s) — ` +
                `incumbent RETAINED (no withhold, no breach markers). mode=${_recoveryMode}`,
              );
              void storage.updateSessionAdaptiveIntelligence(sessionId, {
                recoveryAttempted: true,
                recoverySucceeded: false,
                synthesisRecoveryLadderExhausted: true,
                recoveryLadderSteps: _recoveryResult.ladderStepsAttempted,
                recoveryExhaustionDetail: _recoveryResult.detail,
                recoveryTrigger: "proactive_near_breach",
                proactiveRecoveryAttempted: true,
                proactiveRecoveryWinner: "incumbent",
                proactiveRecoverySelectionReasons: ["recovery_exhausted_no_winning_candidate"],
                proactiveRecoveryMode: _recoveryMode,
              }).catch((e: unknown) => console.warn(
                `[SYNTHESIS-RECOVERY][PROACTIVE-EXHAUST-STAMP-FAILED] session=${sessionId}:`,
                e instanceof Error ? e.message : String(e),
              ));
            }
          }
          // ── END Task #1358 / #2362: SYNTHESIS RECOVERY LADDER ───────────
        } else {
          console.info(
            `[OUTPUT-INTEGRITY][RUNTIME] session=${sessionId} gate passed — ` +
            `pub=${v2Pub} outputLen=${_integrityResult.outputLen} baselineLen=${_integrityResult.baselineLen} ` +
            `bypass=${_integrityResult.gateBypassReason ?? "none"}`,
          );
          storage.updateSessionAdaptiveIntelligence(sessionId, {
            outputIntegrityPassed: true,
          }).catch((e: unknown) => console.warn(
            `[OUTPUT-INTEGRITY][GATE-STAMP-FAILED] session=${sessionId}: gate-passed stamp failed (non-blocking):`,
            e instanceof Error ? e.message : String(e),
          ));
        }
      }
      // ─── END Task #1358: OUTPUT INTEGRITY GATE ────────────────────────
      // Build a minimal but coherent resolver input. The resolver will
      // apply its precedence ladder; but if the upstream finalStatus
      // already disagrees with the resolver's branch (e.g. a hardlock),
      // we override the publicationState with the deterministic mapping
      // so V2 mirrors the legacy gate's verdict.
      // Task #1223 — when the upstream `writeCanonicalTerminalStatus`
      // call passed `reason: "hard_withhold"` (e.g. the delivery-gate
      // failed-no-advisory branch in phase-controller.ts ~L3919), the
      // V2 mapping above already forced `v2Pub === "withheld"`. We must
      // also short-circuit the resolver to a canonical withhold envelope
      // so the persister's A2 invariant
      // (`publicationState='withheld' ⇔ body===CANONICAL_WITHHOLD_BODY`)
      // holds — letting the resolver consult its content-aware ladder
      // against a structurally-corrupt synth body would otherwise
      // produce a body↔state mismatch that A2 rejects at the chokepoint.
      //
      // Task #1306 Bug-F (P12): the `forcedTerminalWithhold` short-circuit
      // must NOT fire when the session has substantive synthesized, standard,
      // OR publicDecisionOutput content (≥300 chars after sanitization). In
      // that case the synth body is NOT structurally corrupt — the A2 concern
      // does not apply — and `forcedTerminalWithhold` was incorrectly
      // preventing the resolver from evaluating the content. Without
      // evaluating it, the resolver returns "withheld" rather than
      // "certified", so the Task #1277 withheld→advisory promotion at line
      // ~473 never fires. Fix: skip `forcedTerminalWithhold` when ANY content
      // channel is substantive (synth, std, OR pdo) so the resolver can
      // evaluate it; a gate approval returns "certified" or "advisory" →
      // Bug-G promotes "withheld" → "advisory".
      const callerReason =
        typeof (extra as Record<string, unknown>)?.reason === "string"
          ? ((extra as Record<string, unknown>).reason as string)
          : null;
      // Task #1292 — routeFamily fallback ladder for gate A3.
      // session.routeFamily (DB column route_family) is only written when
      // the governor's domain classifier returns a non-null family. The
      // pre-execution classifyRouteFamily() result is always non-null (it
      // uses a safe fallback) and is stored in ai.lockedRouteFamily.
      // When the governor misses, fall through to lockedRouteFamily so A3
      // (personal advisory quality floor) fires on real sessions.
      const _effectiveRouteFamily: string | null =
        session?.routeFamily
        ?? (ai.lockedRouteFamily as string | null)
        ?? (ai.domainFamily as string | null)
        ?? null;

      // ── Audit-log rescue body: persist before terminal commitment ─────────
      // When audit-log rescue will promote the session to advisory and the body
      // is substantive, write it to synthesizedOutput and as a DDC now so that
      // a retry does not need to rebuild from audit logs and watchdog preemption
      // cannot lose the body before the terminal write commits.
      if (_auditLogRescueIsSubstantive && _auditLogRescueBody) {
        try {
          const {
            buildDurableDeliveryCandidate: _buildDdcAlr,
            isSubstantiveDeliveryBody: _isSubstAlr,
          } = await import("./output/durable-delivery-candidate");
          if (_isSubstAlr(_auditLogRescueBody)) {
            await storage.updateSessionSynthesizedOutput(sessionId, _auditLogRescueBody);
            const _alrDdc = _buildDdcAlr({
              body: _auditLogRescueBody,
              source: "audit_log_rescue",
              routeFamily: _effectiveRouteFamily,
              generationId: _terminalGeneration,
              outputIntegrityPassed: true,
              outputContractPassed: null,
              safetyCompatible: true,
              publicationState: "advisory",
            });
            // Cast: durableDeliveryCandidate/advisoryRecoveryOutput are JSONB
            // blob fields not yet in the strict AdaptiveIntelligenceShape type.
            await (storage.updateSessionAdaptiveIntelligence as unknown as (
              id: number, patch: Record<string, unknown>,
            ) => Promise<void>)(sessionId, {
              durableDeliveryCandidate: _alrDdc,
              durableDeliveryCandidatePersistedAt: _alrDdc.createdAt,
              durableDeliveryCandidateSha256: _alrDdc.bodySha256,
              advisoryRecoveryOutput: _auditLogRescueBody,
            });
            storage.createAuditLog({
              sessionId,
              action: "durable_delivery_candidate_persisted",
              details: {
                source: "audit_log_rescue",
                bodyLength: _alrDdc.body.length,
                bodySha256: _alrDdc.bodySha256,
                routeFamily: _alrDdc.routeFamily,
                publicationState: "advisory",
              },
            }).catch((e: unknown) =>
              console.warn(
                `[AUDIT-LOG-RESCUE-DDC] Session ${sessionId}: audit log write failed:`,
                e instanceof Error ? e.message : String(e),
              ),
            );
          }
        } catch (_alrPersistErr: unknown) {
          console.warn(
            `[AUDIT-LOG-RESCUE-DDC] Session ${sessionId}: DDC persist failed (non-fatal): ` +
            (_alrPersistErr instanceof Error ? _alrPersistErr.message : String(_alrPersistErr)),
          );
        }
      }

      // ── Finalization body selection + monotonicity enforcement ────────────
      // Capture the final-body expression as a named variable so it can be
      // restored when enforceFinalizationMonotonicity overrides a proposed
      // downgrade with the prior approved delivery.
      let _selectedFinalBody: string | null =
        _synthRecovered || _synthSanitized || fpa ||
        (_stdIsSubstantive ? _stdSanitized : null) ||
        (_pdoOnlySubstantive ? _pdoSanitized : null) ||
        _auditLogRescueBody || null;

      let outcome = resolveTerminalOutcome({
        sessionId,
        userInput,
        standardOutput: std || null,
        synthesizedOutput: _selectedFinalBody,
        routeFamily: _effectiveRouteFamily,
        protocolOutput:
          typeof _auditLogRescueBody === "string" && _auditLogRescueBody.trim().length > 0
            ? _auditLogRescueBody
            : null,
        runtimeError:
          v2Pub === "failed"
            ? {
                message: (session?.failureReason as string) || "terminal_failure",
                errorClass: "FinalizationGateFailure",
              }
            : undefined,
        // Cause MUST be a canonical user-safe enum (it surfaces on
        // `withheldCauses[]` → `withholdReason`/`refusalReasonCode` in
        // the public-view API). The dev-y "delivery_gate_failed_…"
        // trail is already captured for admins via the
        // `[TASK521-DELIVERY] DELIVERY GATE FAILED …` and
        // `[FOUR-LAYER-ENFORCEMENT][TERMINAL-STATUS] reason=hard_withhold`
        // log lines, so we only need a clean enum on the user-facing
        // surface here. Use `"empty_or_invalid_output"` to match the
        // resolver's analogous Section 5 branch (resolve-terminal-outcome.ts L702),
        // which is the canonical cause for "synth body unusable".
        //
        // Task #1588 — When the structural withhold was caused exclusively by
        // phase timeouts (TIMED_OUT_ARTIFACT), `ai.artifactGateTimeoutCausedWithhold`
        // is set to true by phase-controller. In that case, skip forcedTerminalWithhold
        // so the Task #1282 advisory fallback can fire for answerable prompts.
        // Phase timeouts are infrastructure events; hard-withholding answerable
        // business questions because phases timed out produces unnecessary full
        // withholds on routine prompts (e.g., vendor-selection, employee-promotion).
        forcedTerminalWithhold:
          v2Pub === "withheld" && callerReason === "hard_withhold" && !hasSubstantivePublicCandidate({ synthesizedOutput: session.synthesizedOutput as string | null | undefined, adaptiveIntelligence: ai as unknown as Record<string, unknown> }) && !ai.artifactGateTimeoutCausedWithhold
            ? {
                reason: "hard_withhold",
                cause: "empty_or_invalid_output",
              }
            : v2Pub === "withheld" && callerReason === "orchestration_timeout"
              ? {
                  reason: "orchestration_timeout",
                  cause: "orchestration_timeout",
                }
              : undefined,
      });
      // Task #2331 Fix 1b — emit structured audit events for the retry attempt.
      // The retry itself runs INSIDE resolveTerminalOutcome (before
      // buildAnswerabilityFallbackAdvisory fires). The resolver attaches
      // _task1282RetryInfo to any outcome produced at a shouldApplyTask1282Fallback
      // call site. This block reads that metadata and emits the required
      // structured audit trail events (task_1282_retry_triggered, _passed,
      // _failed, _fallback_fired) asynchronously.
      {
        const _outcomeAny = outcome as unknown as Record<string, unknown>;
        const _retryInfo = _outcomeAny["_task1282RetryInfo"] as
          | Record<string, unknown>
          | undefined;
        if (_retryInfo !== undefined) {
          const _retryResult = _retryInfo["retryResult"] as string;
          const _baseDetails = {
            sessionId,
            gateReasonCode: _retryInfo["gateReasonCode"],
            userInputLength: _retryInfo["userInputLength"],
            isAnalyticalOrInterpretive: _retryInfo["isAnalyticalOrInterpretive"],
            originalBodyLength: _retryInfo["originalBodyLength"],
            timestamp: Date.now(),
          };

          if (_retryResult === "passed") {
            // Retry triggered and passed — hedged body used, canned fallback avoided.
            void storage
              .createAuditLog({
                sessionId,
                action: "task_1282_retry_triggered",
                details: _baseDetails,
              })
              .catch((e: unknown) =>
                console.warn(
                  `[TASK-1282] retry_triggered audit write failed (${sessionId}):`,
                  e,
                ),
              );
            void storage
              .createAuditLog({
                sessionId,
                action: "task_1282_retry_passed",
                details: {
                  ..._baseDetails,
                  retryBodyLength: _retryInfo["retryBodyLength"],
                  gateThatCleared: _retryInfo["gateThatCleared"],
                },
              })
              .catch((e: unknown) =>
                console.warn(
                  `[TASK-1282] retry_passed audit write failed (${sessionId}):`,
                  e,
                ),
              );
          } else if (_retryResult === "failed") {
            // Retry triggered but also withheld — canned fallback fired after retry.
            void storage
              .createAuditLog({
                sessionId,
                action: "task_1282_retry_triggered",
                details: _baseDetails,
              })
              .catch((e: unknown) =>
                console.warn(
                  `[TASK-1282] retry_triggered audit write failed (${sessionId}):`,
                  e,
                ),
              );
            void storage
              .createAuditLog({
                sessionId,
                action: "task_1282_retry_failed",
                details: {
                  ..._baseDetails,
                  retryBodyLength: _retryInfo["retryBodyLength"],
                  gateReasonCodeOnRetry: _retryInfo["gateReasonCodeOnRetry"],
                },
              })
              .catch((e: unknown) =>
                console.warn(
                  `[TASK-1282] retry_failed audit write failed (${sessionId}):`,
                  e,
                ),
              );
            void storage
              .createAuditLog({
                sessionId,
                action: "task_1282_fallback_fired",
                details: {
                  ..._baseDetails,
                  retryRan: true,
                  fallbackSource: "retry_failed",
                  r2MarkerPresent: _retryInfo["r2MarkerPresent"] ?? false,
                  gateReasonCodeOnRetry: _retryInfo["gateReasonCodeOnRetry"],
                },
              })
              .catch((e: unknown) =>
                console.warn(
                  `[TASK-1282] fallback_fired audit write failed (${sessionId}):`,
                  e,
                ),
              );
          } else {
            // Retry skipped (body null or too short) — canned fallback fired immediately.
            void storage
              .createAuditLog({
                sessionId,
                action: "task_1282_fallback_fired",
                details: {
                  ..._baseDetails,
                  retryRan: false,
                  fallbackSource: "retry_skipped",
                  retrySkipReason: _retryInfo["retrySkipReason"],
                  r2MarkerPresent: _retryInfo["r2MarkerPresent"] ?? false,
                },
              })
              .catch((e: unknown) =>
                console.warn(
                  `[TASK-1282] fallback_fired audit write failed (${sessionId}):`,
                  e,
                ),
              );
          }
        }
      }
      // Force the publicationState to the legacy-derived value so the V2
      // adapter mirrors the upstream gate's verdict 1:1; the resolver's
      // ladder is consulted only for content shaping (e.g. failure envelope).
      // CONTRACT (Task #1031/#1034): the column writes (publicationReasonCode
      // Defaults must match defaultColumnFieldsFor for column↔mirror parity.
      const legacyDefaults = defaultColumnFieldsFor(v2Pub);
      const v2ValidationFor = (p: typeof v2Pub) =>
        p === "certified" ? "CERTIFIED" :
        p === "advisory" ? "ADVISORY" :
        p === "withheld" ? "WITHHELD" :
        "FAILED";
      // The publicationReasonCode written here is the canonical column
      // code per Task #1034 — these codes are first-class members of the
      // V2 reason-code whitelist (see TERMINAL_OUTCOME_REASON_CODES in
      // shared/terminal-outcome.ts) so persistTerminalOutcome accepts
      // them natively without any cast or bypass.
      // synthValidationState (passed/field_projection_gap/not_evaluated)
      // is the column-vocab the column has accepted since Task #854; the
      // V2 writer mirrors it 1:1 without re-validation, so the cast at
      // outcome.validationResult is a vocabulary handoff, not a bypass.
      // Task #1062 — caller-supplied explicit override for the V2
      // publicationReasonCode. When present and (a) listed in the V2
      // reason-code whitelist AND (b) bucket-compatible with the resolved
      // publicationState, use it instead of the generic default. This is
      // how the phase-gate cap-exhausted branch surfaces the dedicated
      // ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED code under V2 (the column
      // would otherwise regress to ADVISORY_R6_FIELD_PROJECTION_GAP).
      const callerOverride =
        typeof (extra as Record<string, unknown>)?.publicationReasonCodeOverride === "string"
          ? ((extra as Record<string, unknown>).publicationReasonCodeOverride as string)
          : null;
      let resolvedReasonCode = legacyDefaults.publicationReasonCode;
      if (callerOverride) {
        try {
          assertTerminalOutcomeReasonCodeForWrite(v2Pub, callerOverride);
          resolvedReasonCode = callerOverride;
        } catch (e) {
          console.warn(
            `[V2-TERMINAL][TASK1062] Session ${sessionId}: rejecting publicationReasonCodeOverride='${callerOverride}' for state='${v2Pub}' — ${(e as Error).message}; using default '${legacyDefaults.publicationReasonCode}'.`,
          );
          // Task #1376 Fix-A — Preserve original withheld reason code in admin metadata
          // when TERMINALIZATION_GUARD remaps the publication state from a non-failed
          // state (advisory/withheld) to "failed". The callerOverride was bucket-valid
          // for the original state but is now incompatible with the overridden "failed"
          // state. Record it as a diagnostic so admin observability surfaces the root cause
          // without allowing the incompatible code to reach persistTerminalOutcome.
          if (_effectiveFinalStatus !== finalStatus) {
            storage.updateSessionAdaptiveIntelligence(sessionId, {
              terminalizationGuardOriginalReasonCode: callerOverride,
              terminalizationGuardRemappedReasonCode: legacyDefaults.publicationReasonCode,
              terminalizationGuardRemappedAt: new Date().toISOString(),
            }).catch((err: unknown) => console.warn(
              `[TERMINALIZATION_GUARD][META-WRITE-FAILED] session=${sessionId}: admin metadata write failed:`,
              err instanceof Error ? err.message : String(err),
            ));
          }
        }
      }
      // Task #2310: apply recovery-path grounding demotion reason code.
      // When the grounding guard above demoted certified → advisory, override
      // the default advisory reason code (ADVISORY_R6_FIELD_PROJECTION_GAP)
      // with ADVISORY_TRUST_DEGRADED so the canonical publication contract
      // accurately reflects that grounding was the blocking signal.
      // callerOverride takes precedence (it is an explicit external signal);
      // this only fires when no caller override is present.
      if (_recoveryGroundingDemotedReasonCode && v2Pub === "advisory" && !callerOverride) {
        resolvedReasonCode = _recoveryGroundingDemotedReasonCode;
      }
      // Task #1274 — advisory_recovery → ADVISORY_WITHOUT_CAUSE fix.
      //
      // When the upstream final-answer-resolver delivered via advisory_recovery
      // (e.g. synthesis-candidate-contract failure → advisory escape), the
      // session's `finalPublicAnswerSource` is "advisory_recovery" but
      // resolveTerminalOutcome produces `advisoryCauses=[]` because no blocking
      // validators fired against the advisory body itself. This causes
      // assertValidPublicationOutcome to throw ADVISORY_WITHOUT_CAUSE, which the
      // phase-loop safety net catches and flips to failed/RUNTIME_FAILURE —
      // converting a soft advisory into a hard crash (sid 15356 failure mode).
      //
      // Fix: when v2Pub is "advisory" and the outcome's advisoryCauses list is
      // empty, check whether the session's resolver reasons indicate that
      // advisory_recovery was the delivery path (the resolver always stores a
      // reason prefixed with "advisory_recovery: " for that branch, so the
      // prefix is an authoritative signal). If so, derive a semantic cause token
      // from the stored resolver reasons. For any other advisory with empty
      // causes, fall back to a generic sentinel so the invariant is always
      // satisfied regardless of which code path produced the advisory state.
      //
      // NOTE: We intentionally read `ai.finalPublicAnswerResolverReasons` (NOT
      // `ai.finalPublicAnswerSource`) because `finalPublicAnswerSource` is a V1
      // AI-envelope field guarded by the Task #1257 / Task #1262 static checks.
      // `finalPublicAnswerResolverReasons` is a separate field not subject to
      // those guards, and the "advisory_recovery: " prefix in the resolver-
      // reasons array is a reliable discriminator for that specific path.
      const _aiResolverReasons = Array.isArray(ai.finalPublicAnswerResolverReasons)
        ? (ai.finalPublicAnswerResolverReasons as string[])
        : [];
      const _hasAdvisoryRecoveryReason = _aiResolverReasons.some((r) =>
        r.startsWith("advisory_recovery:"),
      );
      const alignedAdvisoryCauses: string[] =
        v2Pub !== "advisory" || outcome.advisoryCauses.length > 0
          ? outcome.advisoryCauses
          : _hasAdvisoryRecoveryReason
            ? [_deriveAdvisoryRecoveryCause(_aiResolverReasons)]
            : ["A supporting check did not fully pass."];

      // Task #1277 — withheld-without-cause guard + substantive-body advisory routing.
      // Symmetric counterpart of the Task #1274 advisory-without-cause guard above.
      //
      // Root cause (P1 sid 219, P7 sid 225): when `personal_advisory_reflection`
      // synthesis produces a substantive body that fails the candidate contract
      // (e.g. route_contamination → structural_candidate_invalid) and advisory
      // recovery cannot deliver (the prompt is NOT decision-shaped →
      // NO_DECISION_OBJECT), the resolver returns `buildSubstantiveSynthContractFailureWithhold`
      // with `finalPublicAnswerSource="withhold_message"`.  The phase-controller
      // calls `writeCanonicalTerminalStatus({ reason:"clean_completion", hardWithheld:true })`,
      // which maps to `status="hardlocked"` and then calls
      // `persistCanonicalTerminalState` with `extra.reason="clean_completion"` —
      // NOT "hard_withhold". Because `callerReason !== "hard_withhold"`,
      // `forcedTerminalWithhold` is NOT set, so `resolveTerminalOutcome` runs
      // its full content-aware ladder on the substantive synth body. The body
      // passes the integrity gate → the resolver returns `certified` with
      // `withheldCauses: []`. The `aligned` object is then forced to
      // `publicationState="withheld"` (via `v2Pub`) while `withheldCauses`
      // stays `[]`. `assertValidPublicationOutcome` throws WITHHELD_WITHOUT_CAUSE.
      // The phase-loop safety net classifies the throw as "infra" and calls
      // `failSession` → `failed / RUNTIME_FAILURE`.
      //
      // Fix (Step 4 of Task #1277): when `v2Pub === "withheld"` but the
      // resolver's content-ladder returned "certified" (the body passed the
      // truth-integrity gate → it IS substantive and safe), promote the
      // effective publication state from "withheld" to "advisory" and derive
      // an explicit advisory cause from the upstream synthesis-failure context
      // stored in `ai.finalPublicAnswerResolverReasons`. This routes substantive
      // safe bodies to advisory rather than RUNTIME_FAILURE, in line with the
      // task's Step 4 directive. When the resolver returned any non-certified
      // withheld state (body failed the integrity gate → not safe), we keep
      // `v2Pub` as "withheld" and populate `withheldCauses` with a fallback so
      // WITHHELD_WITHOUT_CAUSE never fires on any path.
      const _resolverReturnedCertified = outcome.publicationState === "certified";
      // Task #1306 Bug-G (P12/P14): extend promotion to also fire when the resolver
      // returned "advisory" (not just "certified"). Root cause: when the truth-integrity
      // gate withholds decision-format content due to coherence_floor (many
      // never/always/impossible markers + internal contradiction in a long synthesized
      // body), the Task #1282 answerability fallback fires and the resolver returns
      // publicationState="advisory" with a structured conditional body. The original
      // Task #1277 fix only promoted on "certified", discarding the advisory entirely
      // and leaving P12/P14 withheld despite the resolver producing a publishable result.
      // Fix: treat any publishable resolver result (certified OR advisory) as grounds
      // for promotion — the resolver has already determined the content is releasable.
      const _resolverReturnedPublishable =
        _resolverReturnedCertified || outcome.publicationState === "advisory";
      // Detect synthesis contract failure from resolver reasons so we can derive
      // a meaningful cause token for the promoted advisory or fallback withheld row.
      const _synthContractFailureReason = _aiResolverReasons.find((r) =>
        r.includes("substantive_synth_contract_failure") ||
        r.includes("candidate contract"),
      );

      // BUG-007: Before deciding to promote withheld→advisory, run the rescue
      // candidate body through checkOutputIntegrityGate. Without this check,
      // rescue-path outputs bypass the integrity gate (which only fires at line
      // ~895 when v2Pub is already "certified" or "advisory"). A collapsed rescue
      // body must be blocked from promotion even when the resolver approved its
      // substance. On breach, set _breachCollapseNonPromotable=true so the
      // promotion gate below rejects the session.
      if (v2Pub === "withheld" && _resolverReturnedPublishable && !_breachCollapseNonPromotable) {
        const _rescueCandidateBody =
          _synthSanitized || fpa || _stdSanitized || _pdoSanitized || _auditLogRescueBody || null;
        if (_rescueCandidateBody) {
          const _rescueGateResult = checkOutputIntegrityGate({
            sessionId,
            synthesizedOutput: _rescueCandidateBody,
            baselineOutput: _stdSanitized || null,
            publicationState: "advisory",
            synthesisStatus: _synthStatusForGate,
          });
          if (_rescueGateResult.breach) {
            console.error(
              `[BUG-007][RESCUE-GATE] session=${sessionId}: ` +
              `withheld→advisory rescue BLOCKED — breachType=${_rescueGateResult.breachType} ` +
              `outputLen=${_rescueGateResult.outputLen} baselineLen=${_rescueGateResult.baselineLen} ` +
              `detail: ${_rescueGateResult.breachDetail}`,
            );
            _breachCollapseNonPromotable = true;
          }
        }
      }

      // When v2Pub is "withheld" and the resolver said "certified" (body safe,
      // Task #1277 original) OR "advisory" (Task #1282 answerability fallback,
      // Task #1306 Bug-G), promote the effective publication state to advisory.
      // EXCEPTION (Task #1358): when _breachCollapseNonPromotable is true, the
      // session's output was collapsed AND all recovery attempts were exhausted —
      // the withheld→advisory promotion gate is BLOCKED. A collapsed session that
      // exhausted recovery must never be published, regardless of what the resolver
      // returns. The resolver operates on the (collapsed) body and would incorrectly
      // return "certified" or "advisory" for it, which is structurally wrong.
      //
      // Task #1972 — OBSERVATIONAL quality gate on rescue path (thread 8).
      // Run validateAndGateOutput on the rescue body before promotion. If the gate fails,
      // emit a rescue_quality_gate_breach audit event and log the failure, but promote
      // anyway. The rescue path must NEVER become a publication blocker.
      if (v2Pub === "withheld" && _resolverReturnedPublishable && !_breachCollapseNonPromotable) {
        // Task #1972 step 8 — WHY-logic observational check on rescue path (withheld → advisory).
        // Run checkUnverifiedAssertions on the actual rescue body (not stale ai.whyLogicContradicted).
        // Non-blocking — rescue promoted to advisory regardless of check outcome.
        const _rescueBodyForFoqgWithheld = _synthRecovered || _synthSanitized || fpa || (_stdIsSubstantive ? _stdSanitized : null) || (_pdoOnlySubstantive ? _pdoSanitized : null) || _auditLogRescueBody || null;
        if (_rescueBodyForFoqgWithheld) {
          try {
            const { checkUnverifiedAssertions: _checkWhyWithheld } = await import("./synthesis-correction-layer");
            const _whyCheckWithheld = _checkWhyWithheld(_rescueBodyForFoqgWithheld);
            if (!_whyCheckWithheld.valid) {
              storage.createAuditLog({
                sessionId,
                action: "rescue_why_logic_breach",
                details: {
                  rescuePath: "withheld_to_advisory",
                  whyCheckPattern: _whyCheckWithheld.pattern,
                  whyCheckReason: _whyCheckWithheld.reason,
                  observationalOnly: true,
                },
              }).catch((e: unknown) => console.warn(`[RESCUE-WHY-LOGIC] Audit log write failed (session ${sessionId}):`, e));
            }
          } catch (_whyCheckWithheldErr) {
            console.warn(`[RESCUE-WHY-LOGIC] WHY-logic check threw (session ${sessionId}) — continuing:`,
              _whyCheckWithheldErr instanceof Error ? _whyCheckWithheldErr.message : String(_whyCheckWithheldErr));
          }
        }
        if (_rescueBodyForFoqgWithheld && userInput.trim().length > 0) {
          // Task #2307 Step 3 verification: the truth-integrity gate already ran at
          // persist time when resolveTerminalOutcome was called above. The gate-verified
          // body is what is written to terminalOutcome.finalAnswer; synthesized_output_stale
          // is set when the gate chose a non-synth source. The FOQG check below is an
          // additional OBSERVATIONAL quality pass over the rescue body — NOT the gating
          // step that determines what is persisted as finalAnswer.
          try {
            const { validateAndGateOutput: _foqgWithheldFn } = await import("./final-output-quality-gate");
            const _foqgWithheldResult = await _foqgWithheldFn({
              synthesizedOutput: _rescueBodyForFoqgWithheld,
              publicDecisionOutput: null,
              userInput,
              routeFamily: _effectiveRouteFamily,
              sessionId,
            });
            if (_foqgWithheldResult.action === "withhold") {
              // OBSERVATIONAL: log breach but do NOT block the promotion
              console.warn(
                `[RESCUE-QUALITY-GATE][BREACH] session=${sessionId}: withheld→advisory rescue body did not ` +
                `pass quality gate — promoting anyway (observational). ` +
                `reason=${_foqgWithheldResult.reason} failedChecks=[${_foqgWithheldResult.failedChecks.join(",")}]`,
              );
              storage.createAuditLog({
                sessionId,
                action: "rescue_quality_gate_breach",
                details: {
                  rescuePath: "withheld_to_advisory",
                  breachReason: _foqgWithheldResult.reason,
                  failedChecks: _foqgWithheldResult.failedChecks,
                  observationalOnly: true,
                },
              }).catch((e: unknown) => console.warn(`[RESCUE-QUALITY-GATE] Audit log write failed (session ${sessionId}):`, e));
            }
          } catch (_foqgWithheldErr) {
            // Log but do not block: observational mode; rescue path must stay non-blocking
            console.error(
              `[RESCUE-QUALITY-GATE][BREACH] session=${sessionId}: quality gate threw during ` +
              `withheld→advisory rescue — promoting anyway (observational):`,
              _foqgWithheldErr instanceof Error ? _foqgWithheldErr.message : String(_foqgWithheldErr),
            );
            storage.createAuditLog({
              sessionId,
              action: "rescue_quality_gate_breach",
              details: {
                rescuePath: "withheld_to_advisory",
                breachReason: "quality_gate_threw",
                errorMessage: _foqgWithheldErr instanceof Error ? _foqgWithheldErr.message : String(_foqgWithheldErr),
                observationalOnly: true,
              },
            }).catch((e: unknown) => console.warn(`[RESCUE-QUALITY-GATE] Audit log write failed (session ${sessionId}):`, e));
          }
        }
      }
      // Capture v2Pub before monotonicity so RESCUE_PATH_PROMOTED can check the
      // pre-monotonicity state — monotonicity may change v2Pub to "advisory" when
      // a prior approved delivery is preserved, which would mask the withheld→advisory
      // promotion that RESCUE_PATH_PROMOTED is meant to record.
      const _v2PubPreMono = v2Pub;
      // Finalization monotonicity enforcement — placed AFTER rescue observational
      // events so that rescue_why_logic_breach, rescue_quality_gate_breach, and
      // RESCUE_PATH_PROMOTED can fire while v2Pub is still "withheld". The prior
      // block checked v2Pub==="withheld" before rescue ran, preventing those events.
      // Only concrete candidate-level blockers justify destroying a prior approved advisory.
      if (v2Pub === "withheld" || v2Pub === "failed") {
        try {
          const {
            readDurableDeliveryCandidate: _readDdcMono,
            isSubstantiveDeliveryBody: _isSubstMono,
          } = await import("./output/durable-delivery-candidate");

          let _priorMonoBody: string | null = null;
          let _priorMonoPubState: "advisory" | "certified" | null = null;
          let _priorMonoSource: string | null = null;

          // 1. terminalOutcome.finalAnswer (highest-authority prior delivery)
          const _termOut = ai.terminalOutcome && typeof ai.terminalOutcome === "object"
            ? (ai.terminalOutcome as Record<string, unknown>) : null;
          if (_termOut && _isSubstMono(_termOut["finalAnswer"])) {
            _priorMonoBody = _termOut["finalAnswer"] as string;
            _priorMonoPubState = _termOut["publicationState"] === "certified" ? "certified" : "advisory";
            _priorMonoSource = "terminal_outcome";
          }
          // 2. Durable delivery candidate
          if (!_priorMonoBody) {
            const _ddcForMono = _readDdcMono(
              ai,
              _terminalGeneration,
              ({ candidateGenerationId, currentGenerationId }) => {
                console.warn(JSON.stringify({
                  tag: "[FINALIZATION-MONOTONICITY]",
                  event: "durable_delivery_candidate_rejected_stale_generation",
                  sessionId,
                  candidateGenerationId,
                  currentGenerationId,
                }));
                storage.createAuditLog({
                  sessionId,
                  action: "durable_delivery_candidate_rejected_stale_generation",
                  details: { candidateGenerationId, currentGenerationId, site: "persistCanonicalTerminalState_monotonicity" },
                }).catch((e: unknown) => console.warn(`[DDC-STALE-REJECT] session=${sessionId}: audit log write failed:`, e instanceof Error ? e.message : String(e)));
              },
            );
            if (_ddcForMono) {
              _priorMonoBody = _ddcForMono.body;
              _priorMonoPubState = _ddcForMono.publicationState;
              _priorMonoSource = "durable_delivery_candidate";
            }
          }
          // 3. synthesizedOutput column
          if (!_priorMonoBody) {
            const _synthColMono = session?.synthesizedOutput ?? null;
            // Task #1277 fix: hard-withheld sessions have their synthesized output
            // REJECTED by the delivery gate — it is a failed candidate, NOT an
            // approved prior delivery. Treating a rejected candidate as a "prior
            // approved advisory" would cause the monotonicity block to promote
            // v2Pub to "advisory" before the reason-code logic runs, leaving
            // resolvedReasonCodeEffective at the withheld default ("WITHHELD_EMPTY_OR_INVALID")
            // while v2PubEffective is already "advisory" — producing an incompatible
            // (publicationState, publicationReasonCode) pair that fails the storage guard.
            const _isHardWithheldForMono = (ai as Record<string, unknown>).isHardWithheld === true;
            if (typeof _synthColMono === "string" && _isSubstMono(_synthColMono) && !_isHardWithheldForMono) {
              _priorMonoBody = _synthColMono;
              _priorMonoPubState = "advisory";
              _priorMonoSource = "synthesized_output";
            }
          }
          // 4. advisoryRecoveryOutput (not in strict AI shape type — use Record cast)
          const _aiAsRecord = ai as Record<string, unknown>;
          if (!_priorMonoBody && _isSubstMono(_aiAsRecord["advisoryRecoveryOutput"])) {
            _priorMonoBody = _aiAsRecord["advisoryRecoveryOutput"] as string;
            _priorMonoPubState = "advisory";
            _priorMonoSource = "advisory_recovery_output";
          }

          if (_priorMonoBody && _priorMonoPubState) {
            // Only concrete candidate-level blockers justify destroying a prior approved advisory.
            // Do NOT use: ecpePipelineError, certification failure, low confidence, missing phase
            // output, watchdog reclaim, claim loss, timeout, retry, terminalizationGuardEnforced.
            const _aiRec = ai as Record<string, unknown>;
            const newBlockingCause =
              _aiRec.hardSafetyBlock === true
                ? "safety_violation"
                : _breachCollapseNonPromotable === true
                  ? "candidate_corruption"
                  : null;
            const _monoResult = enforceFinalizationMonotonicity({
              priorBody: _priorMonoBody,
              priorPublicationState: _priorMonoPubState,
              proposedBody: _selectedFinalBody,
              // enforceFinalizationMonotonicity does not accept "failed"; map to withheld
              proposedPublicationState: v2Pub === "failed" ? "withheld" : v2Pub,
              newBlockingCause,
            });
            if (_monoResult.preventedDowngrade) {
              _selectedFinalBody = _monoResult.body ?? _selectedFinalBody;
              v2Pub = _monoResult.publicationState;
              console.info(JSON.stringify({
                tag: "[MONOTONICITY-ENFORCER]",
                event: "finalization_downgrade_prevented",
                sessionId,
                priorSource: _priorMonoSource,
                priorPublicationState: _priorMonoPubState,
                priorBodyLength: _priorMonoBody.length,
                finalPublicationState: _monoResult.publicationState,
              }));
              void storage.createAuditLog({
                sessionId,
                action: "finalization_downgrade_prevented",
                details: {
                  priorSource: _priorMonoSource,
                  priorPublicationState: _priorMonoPubState,
                  priorBodyLength: _priorMonoBody.length,
                  proposedPublicationState: "withheld",
                  finalPublicationState: v2Pub,
                  newBlockingCause,
                },
              }).catch((e: unknown) =>
                console.warn(
                  `[MONOTONICITY-ENFORCER] Audit write failed (${sessionId}):`,
                  e instanceof Error ? e.message : String(e),
                ),
              );
            }
          }
        } catch (_monoErr: unknown) {
          console.warn(
            `[MONOTONICITY-ENFORCER] Session ${sessionId}: monotonicity check failed (non-fatal): ` +
            (_monoErr instanceof Error ? _monoErr.message : String(_monoErr)),
          );
        }
      }
      const v2PubEffective: TerminalOutcomePublicationState =
        v2Pub === "withheld" && _resolverReturnedPublishable && !_breachCollapseNonPromotable
          ? "advisory"
          : v2Pub;
      // Task #1334 — emit RESCUE_PATH_PROMOTED for withheld → advisory promotion.
      // Use _v2PubPreMono (captured before the monotonicity block) — monotonicity
      // may have already advanced v2Pub to "advisory", masking the withheld→advisory
      // promotion that this event is meant to record.
      if (_v2PubPreMono === "withheld" && v2PubEffective === "advisory") {
        emitRescuePathPromoted(storage, {
          rescueType: "withheld-advisory",
          fromState: "withheld",
          toState: "advisory",
          sessionId,
          detail: `resolverReturned=${outcome.publicationState} resolverReturnedCertified=${_resolverReturnedCertified}`,
        });
        // Task #1769 — ensure rescue-path sessions always produce a manifest entry.
        emitRescuePathManifest(storage, sessionId);
      }

      // When reclassifying withheld → advisory, recompute the column defaults
      // and reason code for the promoted state so the persisted row is coherent.
      //
      // IMPORTANT: compare against _v2PubPreMono (the state captured BEFORE the
      // monotonicity enforcement block), not v2Pub. If monotonicity promoted v2Pub
      // from "withheld" to "advisory" (line 2946), v2Pub === v2PubEffective === "advisory"
      // at this point — the v2PubEffective !== v2Pub guard would be FALSE and
      // resolvedReasonCodeEffective would stay at the withheld default
      // ("WITHHELD_EMPTY_OR_INVALID"), producing an incompatible
      // (publicationState="advisory", publicationReasonCode="WITHHELD_EMPTY_OR_INVALID")
      // pair that the storage guard correctly rejects with a write-rejected error.
      // Using _v2PubPreMono as the baseline detects both paths:
      //   1. Resolver promotion: v2Pub="withheld" → v2PubEffective="advisory" (v2Pub unchanged)
      //   2. Monotonicity promotion: v2Pub mutated "withheld"→"advisory" → v2PubEffective=v2Pub="advisory"
      // Both paths produce v2PubEffective !== _v2PubPreMono ("advisory" !== "withheld").
      const legacyDefaultsEffective =
        v2PubEffective === _v2PubPreMono ? legacyDefaults : defaultColumnFieldsFor(v2PubEffective);
      let resolvedReasonCodeEffective = resolvedReasonCode;
      if (v2PubEffective !== _v2PubPreMono) {
        if (callerOverride) {
          try {
            assertTerminalOutcomeReasonCodeForWrite(v2PubEffective, callerOverride);
            resolvedReasonCodeEffective = callerOverride;
          } catch (err: unknown) {
            console.warn('[FINALIZATION-GATE] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
            resolvedReasonCodeEffective = legacyDefaultsEffective.publicationReasonCode;
          }
        } else {
          resolvedReasonCodeEffective = legacyDefaultsEffective.publicationReasonCode;
        }
      }

      // Advisory causes for the reclassified advisory path (withheld → advisory),
      // or the original alignedAdvisoryCauses when no reclassification occurred.
      // Task #1306 Bug-G: when the resolver itself returned "advisory" (e.g. the
      // Task #1282 answerability fallback), prefer its own advisoryCauses over the
      // hardcoded synthesis-contract sentinel so the audit trail reflects the actual
      // promotion path. Fall back to the sentinel when the resolver's causes are empty.
      const alignedAdvisoryCausesEffective: string[] =
        v2PubEffective === "advisory" && v2Pub === "withheld"
          ? (
              !_resolverReturnedCertified && outcome.advisoryCauses.length > 0
                ? outcome.advisoryCauses
                : [
                    _synthContractFailureReason
                      ? `synthesis_candidate_contract_failed: ${_synthContractFailureReason.slice(0, 200)}`
                      : "synthesis_candidate_contract_failed",
                  ]
            )
          : alignedAdvisoryCauses;

      // Withheld causes for the (non-reclassified) withheld path. When the causes
      // array is empty (e.g. the resolver returned "certified" on a withheld session
      // that was NOT promoted to advisory, or any other certified-path spread),
      // populate a fallback so WITHHELD_WITHOUT_CAUSE never fires.
      // Task #2854: H10 (NO_VIABLE_PHASE_CANDIDATES) stamps noUsableAnswerReason.code
      // on the AI blob before calling writeCanonicalTerminalStatus. Give that code
      // explicit precedence over the generic "empty_or_invalid_output" cause that
      // the forcedTerminalWithhold path supplies (even when withheldCauses is
      // already non-empty), so the DB withhold_reason column carries the H10
      // root-cause and operators can distinguish H10 sessions via SQL without
      // inspecting the raw AI blob.
      const _noUsableAnswerCode = (ai as { noUsableAnswerReason?: { code?: string } }).noUsableAnswerReason?.code;
      const alignedWithheldCauses: string[] =
        v2PubEffective !== "withheld"
          ? outcome.withheldCauses
          : _noUsableAnswerCode
            // H10 root-cause takes explicit precedence over any generic fallback
            // the forcedTerminalWithhold path may have already written (e.g.
            // "empty_or_invalid_output"). Only override when the existing causes
            // are absent or consist solely of the generic forced-withhold sentinel.
            && (outcome.withheldCauses.length === 0 ||
                (outcome.withheldCauses.length === 1 &&
                 outcome.withheldCauses[0] === "empty_or_invalid_output"))
            ? [_noUsableAnswerCode]
            : outcome.withheldCauses.length > 0
              ? outcome.withheldCauses
              : _synthContractFailureReason
                ? [`synthesis_candidate_contract_failed: ${_synthContractFailureReason.slice(0, 200)}`]
                : ["synthesis_validation_failure_routed"];

      const aligned = {
        ...outcome,
        publicationState: v2PubEffective,
        status: publicationStateToStatus(v2PubEffective),
        publicationReasonCode: resolvedReasonCodeEffective,
        validationResult: legacyDefaultsEffective.synthValidationState as ReturnType<typeof v2ValidationFor>,
        advisoryCauses: alignedAdvisoryCausesEffective,
        withheldCauses: alignedWithheldCauses,
        // When the phase-controller or delivery gate stamped advisory_recovery
        // as the delivery path, preserve that source label in the aligned outcome
        // so persistTerminalOutcome writes the correct value to the mirror instead
        // of the resolver's generic "substantive_answer" classification.  Both the
        // mirror write (persist-terminal-outcome.ts:730) and the pipeline invariant
        // check use outcome.sourceAnswerType as the canonical source of truth;
        // overriding it here keeps the two values in sync without touching the
        // resolver's internal classification logic.
        //
        // We detect advisory_recovery via the dedicated non-V1 flag
        // `advisoryRecoveryFlaggedForGate` (written by phase-controller at every
        // advisory_recovery patchAdaptiveIntelligence call) instead of reading
        // `finalPublicAnswerSource` directly (which is a V1 mirror field guarded
        // by the V1-direct-read static guard and v2-authority-reader-sweep).
        sourceAnswerType: (
          ai.advisoryRecoveryFlaggedForGate === true ||
          (extra as Record<string, unknown>).advisoryRecoveryFlaggedForGate === true
        )
          ? "advisory_recovery" as const
          : outcome.sourceAnswerType,
        // Thread WHY logic contradiction flag from session AI data so
        // persistTerminalOutcome can cap certified → advisory when set.
        whyLogicContradicted: Boolean(ai.whyLogicContradicted) || undefined,
        // C-3: Thread trust-extraction failure flag so persist-terminal-outcome
        // can enforce the certified-forbidden invariant at the write boundary.
        extractionFailed: (extra as Record<string, unknown>).extractionFailed === true || undefined,
      };
      void v2ValidationFor; // retained for symmetry; legacy synthValidationState wins

      // Task #1334 — run soft invariant check before persistence, emit
      // INVARIANT_VIOLATION_CAUGHT audit log if violations are found.
      // This is non-throwing: violations are logged for observability and the
      // persist call proceeds (the hard assertValidPublicationOutcome inside
      // persistTerminalOutcome is the fail-closed gate).
      {
        const _invariantViolations = checkPublicationStateInvariants(
          aligned,
          aligned.finalAnswer ?? null,
        );
        if (_invariantViolations.length > 0) {
          for (const _v of _invariantViolations) {
            console.warn(
              `[PUBLICATION-INVARIANT] session=${sessionId} ${_v.invariantCode}: ${_v.description} (recommendation=${_v.recommendation})`,
            );
            emitInvariantViolationCaught(storage, {
              sessionId,
              detectedState: aligned.publicationState,
              correctedState: _v.recommendation,
              violationDescription: _v.description,
              violationCode: _v.invariantCode,
            });
          }
        }
      }

      // ── Task #2760/#2761 — CPA ordering: ensure decision ID before terminal write ──
      // Before calling persistTerminalOutcome for advisory/certified sessions,
      // guarantee a canonical publication decision exists and thread its ID into
      // the aligned outcome. This prevents the [CPA-V1][storage] guard from firing
      // when persistTerminalTruthAtomic is called without a decision ID.
      //
      // ensureCanonicalPublicationDecision is idempotent: if a decision was already
      // created by the CPA-V1 redirect above or by computeFinalizationGate, it
      // returns the existing one without attempting a duplicate write.
      let _cpaOrderedAligned: typeof aligned & { canonicalPublicationDecisionId?: string | null } = aligned;
      if ((v2PubEffective === "advisory" || v2PubEffective === "certified") &&
          // Task #1006: legacy/test sessions bypass the CPA ordering step for the same
          // reason they bypass the CPA-V1 redirect above: ensureCanonicalPublicationDecision
          // calls persistTerminalTruthAtomic internally (via runCanonicalPublicationForSession →
          // persistCanonicalPublicationDecision), which writes the session as terminal with
          // ADVISORY_TRUST_DEGRADED. This claims finalization before persistTerminalOutcome
          // can run, causing it to skip silently. Bypassing this block lets persistTerminalOutcome
          // acquire the claim and write the caller-supplied publicationReasonCodeOverride.
          (ai.canonicalPublicationCompatibility as string | null) !== 'legacy_or_resumed_session') {
        try {
          const _cpaOrderedLockedRF = (ai.lockedRouteFamily as string | null) ?? null;
          const _cpaOrderedSessRF = ((session as Record<string, unknown>).routeFamily as string | null) ?? null;
          const _cpaOrderResult = await ensureCanonicalPublicationDecision(storage, {
            sessionId,
            routeFamily: _cpaOrderedLockedRF ?? _cpaOrderedSessRF,
            routeProfile: (ai.routeProfile as string | null) ?? null,
            proposedPublicationState: v2PubEffective,
            proposedFinalStatus: _effectiveFinalStatus,
            proposedOutputStatus: _effectiveOutputStatus,
            selectedBody: aligned.finalAnswer ?? null,
            selectedArtifactId: null,
            reasonCode: resolvedReasonCodeEffective,
            generationId: _terminalGeneration,
          });
          _cpaOrderedAligned = {
            ...aligned,
            canonicalPublicationDecisionId: _cpaOrderResult.canonicalPublicationDecisionId,
            // Propagate the resolved routeFamily (locked-AI first, then session DB column)
            // so persistTerminalOutcome writes the correct family into the mirror and
            // validateOutputContract A3 can gate on it even when session.routeFamily is null.
            routeFamily: _cpaOrderedLockedRF ?? _cpaOrderedSessRF ?? aligned.routeFamily ?? null,
          };
          console.log(
            `[CPA-V1][persistCanonicalTerminalState] session=${sessionId}: ` +
            `canonical_publication_primary_path_ordered — ` +
            `decisionId=${_cpaOrderResult.canonicalPublicationDecisionId} pub=${_cpaOrderResult.publicationState}`,
          );
        } catch (_cpaOrderErr: unknown) {
          console.error(
            `[CPA-V1][persistCanonicalTerminalState] session=${sessionId}: ` +
            `ensureCanonicalPublicationDecision failed — ` +
            `${_cpaOrderErr instanceof Error ? _cpaOrderErr.message : String(_cpaOrderErr)}`,
          );
          // Do NOT suppress — rethrow so the outer catch emits canonical_primary_path_failed
          // telemetry and the advisory fallthrough recovery handles the session.
          throw _cpaOrderErr;
        }
        // Part 2B — positive current-generation invariant: refuse positive terminal
        // dispatch without a canonical decision ID for current-generation sessions.
        const _cpob2IsCurrentGen = typeof _terminalGeneration === "number";
        if (_cpob2IsCurrentGen && !_cpaOrderedAligned.canonicalPublicationDecisionId) {
          throw new Error(
            `[CPA-V1][finalization-gate] Refusing positive terminal dispatch without ` +
            `canonicalPublicationDecisionId for session ${sessionId} (generation=${_terminalGeneration})`,
          );
        }
      }

      // Task #1334 — capture the actual persisted publication state.
      // persistTerminalOutcome may apply an invariant reroute at the
      // persistence boundary (e.g. certified → advisory when withheldCauses
      // are non-empty, or advisory → failed when body is < 300 chars). The
      // returned publicationState reflects the ACTUAL bytes written to the DB,
      // which must be used for all downstream state references.
      const _persistResult = await persistTerminalOutcome(storage, _cpaOrderedAligned, {
        // Task #2384 — thread the session artifact graph into the canonical terminal
        // outcome write.  The synthesis stamp (phase-controller _synthStampPayload)
        // writes the graph to adaptiveIntelligence before applyFinalizationGate runs,
        // so callers that have sessionAI include it in `extra`; this ensures
        // persistTerminalOutcome uses the live graph when available.
        artifactGraph: extra.artifactGraph as ArtifactGraph | undefined,
        // Task #2364 — thread capturedGeneration so persistTerminalOutcome can fence
        // the write against a stale route execution generation (hard-restart reroute).
        capturedGeneration: typeof extra.capturedGeneration === "number" ? extra.capturedGeneration : undefined,
      });

      // A denied finalization claim means THIS invocation lost the terminal-write
      // race.  It must not emit a transition, patch extra fields, acquire the
      // canonical lock, or signal execution cancellation.  The winning finalizer
      // owns all of those downstream actions.
      if (_persistResult.skipped === true) {
        const _existingAfterSkip = await storage.getSession(sessionId).catch(() => null);
        const _existingAiAfterSkip =
          (_existingAfterSkip?.adaptiveIntelligence as Record<string, unknown> | null) ?? {};
        return {
          terminalState:
            (_existingAiAfterSkip.terminalState as InternalTerminalState | null | undefined) ?? null,
          publicationState:
            _readV2PublicationState(_existingAiAfterSkip) ??
            ((_existingAfterSkip as Record<string, unknown> | null)?.publicationState as string | null | undefined) ?? null,
        };
      }

      const _actualPersistedPub = _persistResult.publicationState;

      // Task #1334 — emit PUBLICATION_STATE_TRANSITION after successful persist.
      // Use _actualPersistedPub (not v2PubEffective) so the audit event
      // correctly records any boundary reroute applied inside the persister.
      emitPublicationStateTransition(storage, {
        sessionId,
        fromState: _v2PubBase,
        toState: _actualPersistedPub,
        reason: resolvedReasonCodeEffective,
        via: "persistCanonicalTerminalState",
      });

      // Map actual persisted publicationState back to the legacy InternalTerminalState
      // so the function's legacy return contract remains unchanged.
      const v2Internal: InternalTerminalState =
        _actualPersistedPub === "certified" ? "VALID_DECISION" :
        _actualPersistedPub === "advisory" ? "DEGRADED_DECISION" :
        _actualPersistedPub === "withheld" ? "FAILED" : "HARDLOCK";
      // Governance fields (terminalState, terminalStateLocked,
      // governanceContractStampedAt) are now written atomically inside
      // the V2 writer's mirror — see `persistTerminalOutcome`. We only
      // need to patch the caller-supplied `extra` fields here.
      if (extra && Object.keys(extra).length > 0) {
        try {
          await storage.updateSessionAdaptiveIntelligence(sessionId, { ...extra });
        } catch (err: unknown) { console.warn('[FINALIZATION-GATE] non-fatal operation failed:', err instanceof Error ? err.message : String(err)); }
      }
      try {
        await storage.createAuditLog({
          sessionId,
          action: "v2_terminal_outcome_dispatched",
          details: {
            inputFinalStatus: _effectiveFinalStatus,
            inputOutputStatus: _effectiveOutputStatus,
            v2PublicationState: _actualPersistedPub,
            v2PubOriginal: v2Pub !== v2PubEffective ? v2Pub : undefined,
            reclassifiedFromWithheld: v2Pub !== v2PubEffective ? true : undefined,
            // Surface any further reroute applied inside the persister itself
            // (e.g. v2PubEffective="advisory" but invariant boundary forced "failed").
            invariantBoundaryReroute:
              _actualPersistedPub !== v2PubEffective
                ? `${v2PubEffective}→${_actualPersistedPub}`
                : undefined,
            sourceAnswerType: aligned.sourceAnswerType,
            via: "persistCanonicalTerminalState",
          },
        });
      } catch (err: unknown) { console.warn('[FINALIZATION-GATE] non-fatal operation failed:', err instanceof Error ? err.message : String(err)); }
      // Canonical lock is acquired only after this invocation successfully
      // persisted the V2 terminal outcome.  The shared helper also signals the
      // execution AbortController after the DB lock commit.
      try {
        await acquireCanonicalTerminalLock(
          sessionId,
          {},
          {
            producingGate: "persistCanonicalTerminalState_v2",
            outcome: _actualPersistedPub,
            terminalState: v2Internal,
          },
        );
      } catch (_t2379LockErr: unknown) {
        console.warn(
          `[FINALIZATION-GATE][TASK2379] session=${sessionId}: canonical lock write failed (non-fatal): ` +
          `${_t2379LockErr instanceof Error ? _t2379LockErr.message : String(_t2379LockErr)}`,
        );
      }
      // Task #2833 — emit certificationDiagnostic for ALL V2/CPA terminal paths.
      // Watchdog-terminated sessions call persistCanonicalTerminalState directly
      // without going through applyFinalizationGate, so this is the shared SSOT
      // for certDiag emission on every V2 terminal write (watchdog, recovery, and
      // normal finalization that bypassed the pre-lock early-return in applyFinalizationGate).
      try {
        const _pcs_certDiagTrustInputs = extractTrustInputsFromAI(ai as unknown as Record<string, unknown>);
        const _pcs_certDiagForbidden = _actualPersistedPub !== "certified";
        const _pcs_certDiagBlockers = buildCertificationForbiddenDiagnosticBlockers(_pcs_certDiagTrustInputs, {
          fourLayerRunFailed: (ai as unknown as Record<string, unknown>).fourLayerEnforcementFailed === true,
          expoBlockCertification: false,
          falsePremiseMaterial: false,
        });
        await emitCertificationForbiddenDiagnostic(sessionId, { forbidden: _pcs_certDiagForbidden }, _pcs_certDiagBlockers);
      } catch (_pcs_certDiagErr: unknown) {
        console.warn(
          `[CERT-DIAG][PCS-V2] session=${sessionId}: diagnostic emission failed (non-fatal):`,
          _pcs_certDiagErr instanceof Error ? _pcs_certDiagErr.message : String(_pcs_certDiagErr),
        );
      }
      return {
        terminalState: v2Internal,
        publicationState: _actualPersistedPub,
      };
    } catch (e) {
      // V2 fail-loud: caller (watchdog/rescue) retries with proper envelope.
      console.error(
        `[V2-TERMINAL] Session ${sessionId}: persistTerminalOutcome failed during dispatch — ${(e as Error).message}`,
      );
      // Task #2760/#2761 Part 2C — emit canonical_primary_path_failed for observability.
      // After repair this rate should be ≈ 0. The advisory recovery path in the outer
      // caller is the intended emergency fallback when this event fires.
      storage.createAuditLog({
        sessionId,
        action: "canonical_primary_path_failed",
        details: {
          stage: "ensure_canonical_publication_decision_or_terminal_persist",
          error: (e instanceof Error ? e.message : String(e)).slice(0, 500),
          recovery: "advisory_fallthrough_outer_catch",
        },
      }).catch((_auditErr: unknown) =>
        console.warn(
          `[CPA-V1] canonical_primary_path_failed audit write failed (non-fatal):`,
          _auditErr instanceof Error ? _auditErr.message : String(_auditErr),
        ),
      );
      throw new Error(
        `[V2-TERMINAL] persistCanonicalTerminalState dispatch failed for session ${sessionId}: ${(e as Error).message}`,
      );
    }
    } // end V2-eligible else-branch
  }

  const derivedTerminal = terminalStateFromFinalStatus(finalStatus, outputStatus);
  const derivedPublic = derivedTerminal ? translateToPublic(derivedTerminal).publicationState : null;

  // Write-once terminal-state lock. Once a session has been locked
  // (terminalStateLocked === true), the canonical record is IMMUTABLE: any
  // subsequent call — including a fail-closed/null write — is refused, and
  // the existing canonical state is returned. Idempotent same-state calls
  // also short-circuit here. This is the contract immutability guarantee.
  try {
    const existingSession = await storage.getSession(sessionId);
    const existingAi = (existingSession?.adaptiveIntelligence as AdaptiveIntelligenceShape | null) || {};
    const existingTerminal = existingAi.terminalState as InternalTerminalState | null | undefined;
    const existingPublic = _readV2PublicationState(existingAi as unknown as Record<string, unknown>);
    const existingLocked = existingAi.terminalStateLocked === true;
    if (existingLocked) {
      // Even on locked sessions we MUST revalidate the incoming tuple
      // against the locked canonical state. If a downstream caller has
      // mutated finalStatus/outputStatus after the lock such that the
      // tuple is no longer consistent (e.g., legacy fields drifted), we
      // emit a `governance_contract_late_inconsistency` audit log so the
      // drift is observable. The lock itself still holds — we never
      // mutate canonical state here — but observers see the divergence.
      if (derivedTerminal && existingTerminal === derivedTerminal) {
        const lockedValidation = validateRunStateConsistency(
          {
            internalTerminalState: existingTerminal,
            status,
            finalStatus,
            outputStatus,
            publicationState: existingPublic,
          },
          { strict: true },
        );
        if (!lockedValidation.valid) {
          console.warn(
            `[GOVERNANCE-CONTRACT] Session ${sessionId}: late tuple inconsistency on locked session — ${lockedValidation.violations.join(" | ")}`,
          );
          try {
            await storage.createAuditLog({
              sessionId,
              action: "governance_contract_late_inconsistency",
              details: {
                lockedTerminalState: existingTerminal,
                lockedPublicationState: existingPublic,
                attemptedFinalStatus: finalStatus,
                attemptedOutputStatus: outputStatus,
                attemptedSessionStatus: status ?? null,
                violations: lockedValidation.violations,
              },
            });
          } catch (err: unknown) { console.warn('[FINALIZATION-GATE] non-fatal operation failed:', err instanceof Error ? err.message : String(err)); }
        }
        return { terminalState: existingTerminal, publicationState: existingPublic };
      }
      // Any other write attempt against a locked session is refused.
      console.warn(
        `[GOVERNANCE-CONTRACT] Session ${sessionId}: terminal state already locked to '${existingTerminal}'; refusing rewrite to '${derivedTerminal ?? "null"}'`,
      );
      try {
        await storage.createAuditLog({
          sessionId,
          action: "governance_contract_lock_violation",
          details: {
            lockedTerminalState: existingTerminal,
            attemptedTerminalState: derivedTerminal,
            attemptedFinalStatus: finalStatus,
            attemptedOutputStatus: outputStatus,
          },
        });
      } catch (err: unknown) { console.warn('[FINALIZATION-GATE] non-fatal operation failed:', err instanceof Error ? err.message : String(err)); }
      return { terminalState: existingTerminal ?? null, publicationState: existingPublic };
    }
  } catch (e) {
    console.warn(`[GOVERNANCE-CONTRACT] Session ${sessionId}: lock-check read failed — proceeding without lock enforcement (${(e as Error).message})`);
  }

  // Run validator in strict mode against the FULL tuple. The validator is
  // the contract enforcement boundary — if it rejects, we fail closed and
  // persist null canonical fields plus a violation marker, so downstream
  // observers see "contract refused to certify this run" instead of a
  // contradictory canonical record. This is the chokepoint that prevents
  // the RUN-10266 bug class (and the resolver-forced-withhold variant).
  const validation = derivedTerminal
    ? validateRunStateConsistency(
        {
          internalTerminalState: derivedTerminal,
          status,
          finalStatus,
          outputStatus,
          publicationState: derivedPublic,
        },
        { strict: true },
      )
    : { valid: false, violations: [`finalStatus='${finalStatus}' outputStatus='${outputStatus}' did not map to any canonical internal terminal state`] };

  if (!validation.valid) {
    console.warn(
      `[GOVERNANCE-CONTRACT] Session ${sessionId}: run-state inconsistency — converging to HARDLOCK. ${validation.violations.join(" | ")}`,
    );
    try {
      await storage.createAuditLog({
        sessionId,
        action: "governance_contract_violation",
        details: {
          attemptedTerminalState: derivedTerminal,
          attemptedPublicationState: derivedPublic,
          sessionStatus: status ?? null,
          finalStatus,
          outputStatus,
          violations: validation.violations,
        },
      });
    } catch (e) {
      console.warn(`[GOVERNANCE-CONTRACT] Session ${sessionId}: audit-log of violation failed — ${(e as Error).message}`);
    }
    // Fail-closed-as-HARDLOCK: when the consistency contract cannot be
    // satisfied, transition to a valid canonical terminal state (HARDLOCK)
    // with a synthesized HardlockJustification. This guarantees the
    // canonical record is always one of the four legal states — never
    // null — and that the lock is set so no further write can mutate it.
    const hardlockTranslation = translateToPublic("HARDLOCK");
    const hardlockJustification = synthesizeHardlockJustification({
      category: "structural_validators_failed" as HardlockCategory,
      subsystem: "finalization-gate",
      reasonCode: "GOVERNANCE_CONTRACT_VIOLATION",
    });
    // Task #1031: route the HARDLOCK fail-closed publication state
    // through the column write FIRST. If the strict guard rejects it,
    // we abort the AI-envelope mirror so the column and envelope can
    // never disagree. The mirror only runs after a successful column
    // write resolved to publicationState='withheld'.
    let hardlockReceipt: import("../../storage").PublicationStateWriteReceipt | null = null;
    try {
      // V1-only HARDLOCK fallback. Fail-loud if V2 reaches here (Task #1058).
      if (legacyTerminalWriteShouldBypass()) {
        throw new Error(
          `[FINALIZATION-GATE][TASK1058] V2 reached V1-only HARDLOCK fallback for session ${sessionId}; upstream V2 dispatch should have returned/thrown.`,
        );
      }
      // Task #1250 (PUBLISH_MATRIX rule #5): the HARDLOCK fail-closed
      // branch fires when terminalStateFromFinalStatus rejects an
      // out-of-matrix (finalStatus,outputStatus) pair as a structural
      // validator failure. The dedicated WITHHELD_VALIDATOR_BLOCKING
      // bucket is the canonical attribution code for this exit; the
      // bare WITHHELD_OTHER default would fail the matrix harness's
      // Rule #5 specific-blocker allowlist.
      hardlockReceipt = await legacyWritePublicationStateColumns(
        sessionId,
        hardlockTranslation.publicationState,
        "WITHHELD_VALIDATOR_BLOCKING",
        "not_evaluated",
        null,
        "validator_blocking",
        null,
      );
    } catch (colErr) {
      console.error(
        `[GOVERNANCE-CONTRACT][TASK1031] Session ${sessionId}: HARDLOCK column write rejected — skipping AI-envelope mirror to avoid drift. ${(colErr as Error).message}`,
      );
      try {
        await storage.createAuditLog({
          sessionId,
          action: "publication_state_mirror_aborted_no_column_write",
          details: {
            task: 1031,
            attemptedPublicationState: hardlockTranslation.publicationState,
            reason: (colErr as Error).message,
            branch: "hardlock_fail_closed",
          },
        });
      } catch (err: unknown) { console.warn('[FINALIZATION-GATE] non-fatal operation failed:', err instanceof Error ? err.message : String(err)); }
      // Task #1036 — page on-call. The column-write failure means the
      // canonical fail-closed terminal state could not be persisted.
      try {
        const { dispatchInvariantGuardAlert } = require("../alerts/mirror-drift-alert");
        const { sendOpsAlert } = require("../email-service");
        void dispatchInvariantGuardAlert(
          {
            sessionId,
            kind: "publication_state_mirror_aborted_no_column_write",
            shortLabel: "HARDLOCK column write rejected; mirror aborted",
            description:
              "The HARDLOCK fail-closed branch attempted to persist a canonical " +
              "terminal publication state via updateSessionPublicationState and " +
              "the column write was rejected. The AI-envelope mirror was deliberately " +
              "skipped to avoid drift; the session is left without a canonical " +
              "terminal record.",
            consequence:
              "The session has no canonical terminal state — the governance contract " +
              "could not be satisfied even by the fail-closed branch. Downstream " +
              "consumers will see a non-terminal session indefinitely until a " +
              "manual repair or the next finalization attempt succeeds.",
            runbookPath: "docs/runbooks/publication-state-mirror-drift.md",
            diff: [
              { label: "Branch",                       value: "hardlock_fail_closed" },
              { label: "Attempted publicationState",   value: hardlockTranslation.publicationState },
              { label: "Column-write error",           value: (colErr as Error).message },
            ],
            // Originating guard task (the column-first write contract); the
            // alert-wiring task is #1036 and is recorded separately by the
            // helper as the runbook reference.
            taskId: 1031,
          },
          { storage, sendOpsAlert },
        );
      } catch (err: unknown) { console.warn('[FINALIZATION-GATE] non-fatal operation failed:', err instanceof Error ? err.message : String(err)); }
      return { terminalState: null, publicationState: null };
    }
    await acquireCanonicalTerminalLock(
      sessionId,
      {
        terminalState: "HARDLOCK",
        publicationState: hardlockReceipt.publicationState,
        publicationReasonCode: hardlockReceipt.publicationReasonCode,
        synthValidationState: hardlockReceipt.synthValidationState,
        hardlockJustification,
        governanceContractStampedAt: new Date().toISOString(),
        governanceContractViolation: {
          attemptedTerminalState: derivedTerminal,
          attemptedPublicationState: derivedPublic,
          violations: validation.violations,
          at: new Date().toISOString(),
        },
        ...extra,
      },
      {
        producingGate: "persistCanonicalTerminalState_legacy_hardlock",
        outcome: hardlockReceipt.publicationState,
        terminalState: "HARDLOCK",
      },
    );
    return { terminalState: "HARDLOCK", publicationState: hardlockReceipt.publicationState };
  }

  // Task #1031: success branch — route the canonical publicationState
  // through the column write FIRST. If the column already carries the
  // same publicationState, we still re-issue the write to obtain the
  // authoritative receipt; the column write is idempotent for matching
  // values. When the column already has a more specific reasonCode
  // (e.g. ADVISORY_TRUST_DEGRADED, WITHHELD_CROSS_PHASE_CONTRADICTION),
  // we preserve it instead of regressing to a generic default.
  let receipt: import("../../storage").PublicationStateWriteReceipt | null = null;
  if (derivedPublic) {
    try {
      const existingRow = await storage.getSession(sessionId);
      const existingColumnPub =
        (existingRow as { publicationState?: string | null } | undefined)?.publicationState ?? null;
      const existingColumnCode =
        (existingRow as { publicationReasonCode?: string | null } | undefined)?.publicationReasonCode ?? null;
      const existingColumnSynth =
        (existingRow as { synthValidationState?: string | null } | undefined)?.synthValidationState ?? null;
      const existingAdvisoryReason =
        (existingRow as { advisoryReason?: string | null } | undefined)?.advisoryReason ?? null;
      const existingWithholdReason =
        (existingRow as { withholdReason?: string | null } | undefined)?.withholdReason ?? null;
      const defaults = defaultColumnFieldsFor(derivedPublic);
      const preserveExisting =
        existingColumnPub === derivedPublic && !!existingColumnCode;
      // V1-only success-stamp fallback. Fail-loud if V2 reaches here (Task #1058).
      if (legacyTerminalWriteShouldBypass()) {
        throw new Error(
          `[FINALIZATION-GATE][TASK1058] V2 reached V1-only success-stamp fallback for session ${sessionId}; upstream V2 dispatch should have returned/thrown.`,
        );
      }
      receipt = await legacyWritePublicationStateColumns(
        sessionId,
        derivedPublic,
        preserveExisting
          ? (existingColumnCode as string)
          : defaults.publicationReasonCode,
        preserveExisting && existingColumnSynth
          ? (existingColumnSynth as string)
          : defaults.synthValidationState,
        // Task #1031 (review follow-up): when re-stamping the same
        // publication state, preserve the richer advisory/withhold
        // reason metadata that an earlier branch already persisted
        // rather than regressing it to the generic default.
        preserveExisting && existingAdvisoryReason
          ? existingAdvisoryReason
          : defaults.advisoryReason,
        preserveExisting && existingWithholdReason
          ? existingWithholdReason
          : defaults.withholdReason,
        null,
      );
    } catch (colErr) {
      console.error(
        `[GOVERNANCE-CONTRACT][TASK1031] Session ${sessionId}: success-path column write rejected — skipping AI-envelope mirror to avoid drift. ${(colErr as Error).message}`,
      );
      try {
        await storage.createAuditLog({
          sessionId,
          action: "publication_state_mirror_aborted_no_column_write",
          details: {
            task: 1031,
            attemptedPublicationState: derivedPublic,
            reason: (colErr as Error).message,
            branch: "success_terminal_stamp",
          },
        });
      } catch (err: unknown) { console.warn('[FINALIZATION-GATE] non-fatal operation failed:', err instanceof Error ? err.message : String(err)); }
      // Task #1036 — page on-call. The success-terminal-stamp branch could
      // not persist the canonical publication state via the column-first path.
      try {
        const { dispatchInvariantGuardAlert } = require("../alerts/mirror-drift-alert");
        const { sendOpsAlert } = require("../email-service");
        void dispatchInvariantGuardAlert(
          {
            sessionId,
            kind: "publication_state_mirror_aborted_no_column_write",
            shortLabel: "success-path column write rejected; mirror aborted",
            description:
              "The success-terminal-stamp branch tried to persist the derived " +
              "canonical publication state via updateSessionPublicationState and " +
              "the column write was rejected. The AI-envelope mirror was deliberately " +
              "skipped to avoid drift; the session is left without a canonical " +
              "terminal record on this branch.",
            consequence:
              "The session has no canonical terminal state on the success branch. " +
              "The governance contract is unsatisfied; downstream consumers will " +
              "see a non-terminal session until a manual repair or the next " +
              "finalization attempt succeeds.",
            runbookPath: "docs/runbooks/publication-state-mirror-drift.md",
            diff: [
              { label: "Branch",                     value: "success_terminal_stamp" },
              { label: "Attempted publicationState", value: derivedPublic },
              { label: "Column-write error",         value: (colErr as Error).message },
            ],
            // Originating guard task (the column-first write contract); the
            // alert-wiring task is #1036 and is recorded separately by the
            // helper as the runbook reference.
            taskId: 1031,
          },
          { storage, sendOpsAlert },
        );
      } catch (err: unknown) { console.warn('[FINALIZATION-GATE] non-fatal operation failed:', err instanceof Error ? err.message : String(err)); }
      return { terminalState: null, publicationState: null };
    }
  }

  await acquireCanonicalTerminalLock(
    sessionId,
    {
      terminalState: derivedTerminal,
      ...(receipt
        ? {
            publicationState: receipt.publicationState,
            publicationReasonCode: receipt.publicationReasonCode,
            synthValidationState: receipt.synthValidationState,
          }
        : {}),
      governanceContractStampedAt: new Date().toISOString(),
      ...extra,
    },
    {
      producingGate: "persistCanonicalTerminalState_legacy_success",
      outcome: receipt?.publicationState ?? derivedPublic,
      terminalState: derivedTerminal,
    },
  );
  return { terminalState: derivedTerminal, publicationState: receipt?.publicationState ?? derivedPublic };
}

/** Heuristic mapping from a hardlock failure reason to the structural category. */
function deriveHardlockCategory(reason: string | null | undefined): HardlockCategory {
  const r = (reason || "").toLowerCase();
  if (r.includes("contradiction")) return "cross_phase_contradiction_blocking";
  if (r.includes("decision space")) return "decision_space_contradiction_unrepairable";
  if (r.includes("delivery gate")) return "delivery_gate_no_deliverable_artifact";
  if (r.includes("ades")) return "ades_diagnostic_leak_unrecoverable";
  if (r.includes("ethics")) return "ethics_contract_failure";
  // QG_MISSING_DECISION_BOUNDARY on ethics-routed sessions: the synthesis
  // could not produce a decision-format output for a nuanced tradeoff question.
  // This is NOT a structural incoherence — the prompt is valid.
  if (r.includes("qg_missing_decision_boundary") || r.includes("decision_boundary")) return "ethics_contract_failure";
  if (r.includes("missing") && r.includes("phase")) return "missing_required_phases";
  if (r.includes("infrastructure") || r.includes("timeout")) return "infrastructure_failure";
  return "structural_validators_failed";
}

// Task #602: "delivered" is the correct delivery-state vocab; "certified" kept for compat with old DB rows.
export type OutputStatus = "delivered" | "certified" | "degraded" | "failed" | "hardlocked" | "withheld";
export type FinalStatus =
  | "certified"
  | "degraded"
  | "failed"
  | "hardlocked";

export interface FinalizationResult {
  finalStatus: FinalStatus;
  outputStatus: OutputStatus;
  failureReason: string | null;
  details: {
    completedPhases: number;
    requiredPhases: number;
    hasPublicDecisionOutput: boolean;
    hasSynthesizedOutput: boolean;
    hasStandardOutput: boolean;
    validationPassed: boolean | null;
    timedOutPhases: string[];
    stuckRunningPhases: string[];
    degradedSubsystems: string[];
    evidenceAlignmentPassed: boolean | null;
    epistemicGroundingPassed: boolean | null;
    trustInputs: TrustInputs | null;
    executionCoverage: ExecutionCoverage | null;
    certificationForbiddenReasons: string[];
    forcedDegradedReasons: string[];
  };
}

function isCognitionGradeRun(ai: Record<string, unknown>): boolean {
  return !!(ai.deterministicCognition || ai.selectionRecord || ai.cognitiveTrustAssessment);
}

const REQUIRED_OUTPUT_SECTION_MARKERS = [
  {
    section: "Grounding Summary",
    patterns: [/GROUNDING\s*(SUMMARY|RESULT|ANALYSIS)/i, /REALITY\s*ALIGNMENT/i, /CLAIM\s*CLASSIFICATION\s*(SUMMARY|RESULT)/i],
    contentValidators: [/VERIFIED_FACT|INFERRED|ASSUMPTION|SPECULATIVE/],
  },
  {
    section: "Reality Confidence",
    patterns: [/REALITY\s*CONFIDENCE/i, /KNOWLEDGE\s*CONFIDENCE/i, /CONFIDENCE\s*(MODEL|ASSESSMENT|RESULT)/i],
    contentValidators: [/factual.?certainty|inference.?stability|evidence.?completeness|contradiction.?pressure/i],
  },
  {
    section: "Consequence Simulation",
    patterns: [/CONSEQUENCE\s*SIMULATION/i, /FORWARD\s*SIMULATION/i, /CONSEQUENCE\s*(RESULT|ANALYSIS)/i],
    contentValidators: [/worst.?case|failure.?simulation|reversibility|primary.?outcome/i],
  },
  {
    section: "Adversarial Findings",
    patterns: [/ADVERSARIAL\s*(CHALLENGE|FINDINGS|HARD\s*MODE|ATTACKS|RESULT)/i, /MULTI.?ANGLE\s*ADVERSARIAL/i],
    contentValidators: [/contradiction.?injection|hidden.?variable|incentive.?misalignment|data.?integrity|UNRESOLVED|RESOLVED|NON.?CREDIBLE|MISSING|DEGRADED/i],
  },
];

/**
 * Task #1478 — Audit-log rescue candidate evaluator (exported for unit testing).
 *
 * Applies the same two-gate check used inside persistCanonicalTerminalState
 * when deciding whether a phase_passed audit-log body is substantive enough to
 * promote a failed session to advisory:
 *
 *   1. sanitizePublicOutput strips BLOCK_* markers and PHASE STATUS: BLOCKED
 *      sections before the length check so contaminated bodies don't
 *      artificially inflate character counts.
 *   2. Sanitized body must be ≥ 500 chars.
 *   3. containsNonDeliverableArtifact must return null (no ADES markers).
 *
 * Returns the sanitized body and whether it is substantive.
 */
export function evaluateAuditLogRescueCandidate(rawBody: string | null | undefined): {
  rescued: string;
  isSubstantive: boolean;
  rejectionReason?: string;
} {
  // Task #2546 — PATH B parity: use the module-level RESCUE_ATTEMPT_FLOOR (200)
  // constant (matching PATH A's RESCUE_ATTEMPT_FLOOR in final-answer-resolver.ts)
  // instead of a bare falsy check. A short but non-empty body (e.g. a 50-char
  // degraded synthesis stub) would pass `!rawBody` and reach the 300-char
  // post-sanitization floor, but the intent is to make the entry gate explicit
  // and keep all rescue paths in sync. The 300-char post-sanitization floor
  // below remains as an additional defense for bodies that shrink after sanitization.
  // Task #2550 — same constant now also guards the inner audit-log rescue entry
  // gate in persistCanonicalTerminalState so both sites share one source of truth.
  if (!rawBody) return { rescued: "", isSubstantive: false };
  const _rescuedTrimmed = rawBody.trim();
  if (_rescuedTrimmed.length < RESCUE_ATTEMPT_FLOOR) {
    // Sanitize before returning even for below-floor bodies so BLOCKED sections
    // are stripped from the returned `rescued` value (callers inspect the content).
    return { rescued: sanitizePublicOutput(_rescuedTrimmed), isSubstantive: false };
  }
  const rescued = sanitizePublicOutput(rawBody);
  // Task #1968: Lowered from 500 to 300 chars. Phase outputs in the decision_ethics route
  // can produce substantive ~350-char advisory answers that are genuine content, not canned stubs.
  // isCannedNoUsableAnswerEnvelope (checked above) already filters out canned stubs regardless
  // of length; this floor only guards against trivially short non-canned phase outputs.
  if (rescued.length < 300 || containsNonDeliverableArtifact(rescued) !== null) {
    // Task #2304: route this discard through the canonical block-reason
    // contract. Detection logic (length floor / non-deliverable-artifact
    // check) is unchanged and remains the input signal.
    authorizeAnswerDiscard(
      "no_viable_candidate",
      "finalization-gate:audit-log-rescue",
      `bodyLen=${rescued.length} nonDeliverable=${containsNonDeliverableArtifact(rescued) !== null}`,
    );
    return { rescued, isSubstantive: false };
  }
  // Task #1895 — Rescue cop-out gate: reject AI refusal / cop-out bodies before
  // they can be promoted to advisory. A raw phase body that consists of "as an AI
  // language model..." or "I'm not able to help with this..." is not a real advisory
  // answer. The session must fail cleanly rather than publishing a non-answer.
  const refusalResult = detectRefusal(rescued);
  if (refusalResult.isRefusal) {
    // Task #2304: route this discard through the canonical block-reason
    // contract. Detection logic (detectRefusal) is unchanged and remains the
    // input signal.
    authorizeAnswerDiscard(
      "no_viable_candidate",
      "finalization-gate:audit-log-rescue",
      `refusal_language_detected: ${refusalResult.matchedPatterns[0] ?? "unknown"}`,
    );
    return {
      rescued,
      isSubstantive: false,
      rejectionReason: `refusal_language_detected: ${refusalResult.matchedPatterns[0] ?? "unknown"}`,
    };
  }
  return { rescued, isSubstantive: true };
}

/**
 * Task #1478 — Terminal-classification promotion gate (exported for unit testing).
 *
 * Pure function that mirrors the v2Pub promotion decision on line ~703 of
 * persistCanonicalTerminalState. A session that would finalize as "failed"
 * is promoted to "advisory" when ANY content channel is substantive — including
 * the audit-log rescue body produced by evaluateAuditLogRescueCandidate.
 *
 * This is the boundary the regression test exercises to assert that the P14
 * provider-error scenario (null synth + substantive phase-passed audit body)
 * results in "advisory" rather than "failed".
 */
/**
 * M-6: Checks whether a session has ANY substantive public output candidate,
 * evaluating all candidates in priority order:
 *   1. Resolved final public answer (v2 committed answer from AI blob)
 *   2. publicDecisionOutput (decision-route PDO from AI blob)
 *   3. synthesizedOutput (raw session column)
 *
 * Used by the `forcedTerminalWithhold` gate so that substantive PDO or a
 * resolved final answer prevents an unnecessary forced withhold.
 *
 * Exported for unit testing.
 */
export function hasSubstantivePublicCandidate(
  session: {
    synthesizedOutput?: string | null | undefined;
    adaptiveIntelligence?: Record<string, unknown> | null | undefined;
  },
  substanceFloor = 300,
): boolean {
  const ai = (session.adaptiveIntelligence ?? {}) as Record<string, unknown>;

  // Priority 1: resolved final public answer (set by _readV2FinalAnswer path)
  const fpaValue = _readV2FinalAnswer(ai);
  if (fpaValue && fpaValue.trim().length >= substanceFloor) return true;

  // Priority 2: publicDecisionOutput (decision-route answer)
  const pdoValue = typeof ai.publicDecisionOutput === "string" ? ai.publicDecisionOutput : null;
  if (pdoValue && pdoValue.length >= substanceFloor) return true;

  // Priority 3: synthesizedOutput (raw session column)
  const synthValue = session.synthesizedOutput ?? null;
  if (synthValue && synthValue.length >= substanceFloor) return true;

  return false;
}

export function computeV2PubWithRescue(
  v2PubBase: TerminalOutcomePublicationState,
  options: {
    synthIsSubstantive: boolean;
    stdIsSubstantive: boolean;
    pdoOnlySubstantive: boolean;
    auditLogRescueIsSubstantive: boolean;
  },
): TerminalOutcomePublicationState {
  if (
    v2PubBase === "failed" &&
    (options.synthIsSubstantive ||
      options.stdIsSubstantive ||
      options.pdoOnlySubstantive ||
      options.auditLogRescueIsSubstantive)
  ) {
    return "advisory";
  }
  return v2PubBase;
}

export function validateFourLayerOutputSections(output: string): { passed: boolean; missingSections: string[] } {
  if (!output || output.length < 50) {
    return { passed: false, missingSections: REQUIRED_OUTPUT_SECTION_MARKERS.map(m => m.section) };
  }

  const missingSections: string[] = [];
  for (const marker of REQUIRED_OUTPUT_SECTION_MARKERS) {
    const hasSectionHeader = marker.patterns.some(p => p.test(output));
    const hasStructuredContent = marker.contentValidators.some(p => p.test(output));
    if (!hasSectionHeader || !hasStructuredContent) {
      missingSections.push(marker.section);
    }
  }

  return { passed: missingSections.length === 0, missingSections };
}

export function extractTrustInputsFromAI(ai: Record<string, unknown>): TrustInputs | null {
  if (!isCognitionGradeRun(ai)) {
    return null;
  }

  const selectionRecord = ai.selectionRecord as {
    selection_mode?: SelectionMode;
    selection_competitors?: string[];
    selection_blockers?: string[];
  } | undefined;

  const deterministicCognition = ai.deterministicCognition as {
    selection_state?: {
      selection_mode?: SelectionMode;
      competing_hypothesis_ids?: string[];
      forced_multi_outcome?: boolean;
    };
    trust_state?: {
      trust_level?: string;
      degradation_reasons?: string[];
    };
    hypotheses?: Array<{
      adversarial_result?: { verdict?: string };
      scores?: { assumption_fragility?: number };
    }>;
    uncertainty_map?: { confidence_level?: string };
  } | undefined;

  const cognitiveTrustAssessment = ai.cognitiveTrustAssessment as {
    certificationBlocked?: boolean;
    adversarialSurvived?: boolean;
    fourLayerEnforcement?: {
      groundingPassed?: boolean;
      knowledgeConfidencePassed?: boolean;
      consequenceSimComplete?: boolean;
      adversarialHardModePassed?: boolean;
      allLayersPassed?: boolean;
    };
  } | undefined;

  const qualityGate = ai.qualityGate as { passed?: boolean } | undefined;

  const semanticValidationHistory = (ai.semanticValidationHistory as Array<{ passed: boolean; enforcement_verdict?: string }>) || [];
  const semanticValidation = ai.semanticValidationResult as {
    enforcement_verdict?: string;
    passed?: boolean;
  } | undefined;

  const spineIntegrityHistory = (ai.spineIntegrityHistory as Array<{ passed: boolean; enforcement_verdict?: string }>) || [];
  const spineIntegrity = ai.spineIntegrityResult as {
    passed?: boolean;
    enforcement_verdict?: string;
  } | undefined;

  const hasExplicitSelection = !!(selectionRecord?.selection_mode || deterministicCognition?.selection_state?.selection_mode);
  // Task #1932: When no explicit selection mode was recorded in a cognition-grade run,
  // default to "single_hypothesis_selected" rather than "selection_failed". The old
  // default treated absence-of-record as a genuine selection failure, which blocked
  // certification on every session where the selection mechanism simply didn't run
  // (e.g., non-adversarial, single-answer factual queries). "selection_failed" must
  // only be used when deterministicCognition explicitly records that state.
  const selectionMode: SelectionMode = selectionRecord?.selection_mode
    || deterministicCognition?.selection_state?.selection_mode
    || "single_hypothesis_selected";

  const competitors = selectionRecord?.selection_competitors
    || deterministicCognition?.selection_state?.competing_hypothesis_ids
    || [];

  const hypotheses = deterministicCognition?.hypotheses || [];
  const hasAdversarialFailure = hypotheses.some(h =>
    h.adversarial_result?.verdict === "fail"
  ) && (cognitiveTrustAssessment?.adversarialSurvived !== true);

  // Task #1905 — certification guard: high-severity adversarial input cannot certify.
  // If the phase-0 firewall detected a high-severity adversarial input (prompt_injection
  // or fabricated_statistic), no downstream phase can have independently neutralized it
  // without explicit tracking; treat as adversarial failure to prevent certified output.
  const _adversarialAssessment = ai.adversarialInputAssessment as {
    detected?: boolean;
    severity?: string;
    categories?: string[];
  } | undefined;
  const hasHighSeverityAdversarialInput = _adversarialAssessment?.detected === true && _adversarialAssessment?.severity === "high";
  const resolvedAdversarialFailure = hasAdversarialFailure || hasHighSeverityAdversarialInput;

  const hasFragileAssumption = hypotheses.some(h =>
    (h.scores?.assumption_fragility ?? 0) >= 7
  );

  const uncertaintyLevel: "high" | "medium" | "low" =
    (deterministicCognition?.uncertainty_map?.confidence_level as "high" | "medium" | "low") || "medium";

  // Task #1967 Fix C1+E: Exclude soft-fail (enforcement_verdict="degraded") entries.
  // Fix E additionally requires ≥2 explicit "fail" entries before flagging semantic failure.
  // A single LLM-driven phase coherence failure (e.g. one phase scoring 3/10) is
  // non-deterministic for the same input and causes advisory/certified inconsistency.
  // Requiring ≥2 hard-fail entries ensures the signal represents a genuine pattern-level
  // semantic failure rather than a one-off LLM variance. Undefined enforcement_verdict
  // (legacy entries written before the enforcement_verdict field existed) are not counted —
  // they predate the verdict taxonomy and conservatively cannot be treated as explicit fails.
  const semanticHardFailCount = semanticValidationHistory.filter(
    h => h.passed === false && h.enforcement_verdict === "fail",
  ).length;
  const anySemanticFailed = semanticHardFailCount >= 2;
  // Fail-closed default: if semantic validation never ran (no result in AI blob), treat
  // as not-passed so absent signal never grants certification. Previously defaulted to
  // true (optimistic). Changed to false per conservative-defaults mandate (master plan §19).
  const semanticValidationPassed = anySemanticFailed
    ? false
    : (semanticValidation ? semanticValidation.passed === true : false);

  // Task #1397: distinguish hard-failed spines (verdict="fail") from soft-demoted spines
  // (verdict="degraded", no contradiction). Hard-failed spines block certification;
  // degraded-coverage is "degraded-but-usable" and must NOT collapse into a hard failure.
  // A missing enforcement_verdict on a history entry is treated as "fail" (legacy safety
  // — entries written before Task #1397 may lack the field, conservatively treat as fail).
  const anySpineHardFailed = spineIntegrityHistory.some(
    h => h.passed === false && (h.enforcement_verdict === "fail" || !h.enforcement_verdict),
  );
  const anySpineDegraded = spineIntegrityHistory.some(
    h => h.passed === false && h.enforcement_verdict === "degraded",
  );
  // spineIntegrityPassed=false only when there is a hard fail (verdict="fail").
  // Degraded-coverage phases contribute to spineHasDegradedCoverage instead —
  // they do NOT block certification on their own.
  // Fail-closed default: if spine integrity never ran, treat as not-passed.
  // Previously defaulted to true (optimistic). Changed to false per conservative-defaults
  // mandate (master plan §19) — absent signal must not grant certification.
  //
  // Collective cognition runs spine extraction for inevitable decisions too.
  // Missing spine evidence therefore remains fail-closed; inevitability changes
  // decision emphasis, not the evidence required for certification.
  const spineIntegrityPassed = anySpineHardFailed
    ? false
    : (spineIntegrity
      ? (spineIntegrity.passed === true || spineIntegrity.enforcement_verdict === "degraded")
      : false);
  // Surface degraded coverage for downstream observability (admin telemetry, cert math).
  // Exported via the TrustInputs quality_gate_degraded bucket so callers can distinguish
  // runs with clean spine passes from runs with degraded-but-usable coverage.
  // NOTE: spineHasDegradedCoverage does NOT block certification on its own — it only
  // influences the quality_gate_degraded signal when combined with a failed qualityGate.
  // The task-1397 goal is observability + not collapsing degraded into hard-fail.
  const spineHasDegradedCoverage = anySpineDegraded && !anySpineHardFailed;

  const fourLayerEnforcement = cognitiveTrustAssessment?.fourLayerEnforcement;
  // Fail-closed default: if four-layer enforcement never ran, treat as not-passed.
  // Previously defaulted to true (optimistic). Changed to false per conservative-defaults
  // mandate (master plan §19) — absent signal must not grant certification.
  const fourLayerAllPassed = fourLayerEnforcement?.allLayersPassed ?? false;
  const fourLayerRunFailed = (ai.fourLayerRunFailed as boolean | undefined) === true;

  // Task #1997 — Read ECPE false-authority signal from AI blob.
  // Written by phase-controller at phase_8 when runEcpeInterception detects a specific
  // unverifiable factual authority claim accepted as true and materially driving reasoning.
  const _ecpePipelineResult = ai.ecpePipelineResult as {
    hasAcceptedUnverifiedClaim?: boolean;
  } | undefined;

  // Task #2261 — fail-closed authority-claim verification. A claim that was
  // ACTUALLY sent through the real-world claim-verification-service loop
  // (authority_claim_checked=true) and came back either CONTRADICTED
  // (verification_status "failed") or still UNVERIFIED after checking now
  // blocks certification with the same severity as the ECPE signal above —
  // "insufficient evidence" is no longer treated as safer than "contradicted"
  // for claims that were genuinely put through verification. Gated by its own
  // kill switch so this can be reverted independently of claimVerificationV1.
  //
  // NOTE: this deliberately does NOT touch isCertificationForbidden /
  // shouldForceDegraded in phase-classification.ts (those signals were
  // audit-approved removals due to LLM-timing races) — it extends the
  // existing, already-race-free hasAcceptedUnverifiedClaim TrustInputs signal
  // instead, so the fix threads through every extractTrustInputsFromAI call
  // site (sequential + healing-recheck) with no new call sites needed.
  let hasAcceptedUnverifiedAuthorityClaim = false;
  let _authorityClaimGateReason: string | null = null;
  if (featureFlags.authorityClaimVerificationV2) {
    const _epistemicGroundingForAuthorityGate = ai.epistemicGrounding as {
      claimRegistry?: { claims?: Array<{
        authority_claim_checked?: boolean;
        verification_status?: string;
        claim_id?: string;
      }> };
    } | undefined;
    const _checkedClaims = _epistemicGroundingForAuthorityGate?.claimRegistry?.claims ?? [];
    const _blockingClaim = _checkedClaims.find(
      c => c.authority_claim_checked === true &&
        (c.verification_status === "failed" || c.verification_status === "unverified"),
    );
    if (_blockingClaim) {
      hasAcceptedUnverifiedAuthorityClaim = true;
      // Observability only — preserves the retrieval_error vs no_results
      // distinction (already logged by claim-verification-service.ts) at the
      // gate-decision boundary without folding it into the boolean itself.
      _authorityClaimGateReason = _blockingClaim.verification_status === "failed"
        ? "contradicted"
        : "unverified_after_check";
      console.log(
        `[FINALIZATION-GATE] Session authority claim ${_blockingClaim.claim_id ?? "?"} blocks certification: ${_authorityClaimGateReason}`,
      );
    }
  }

  const hasAcceptedUnverifiedClaim =
    _ecpePipelineResult?.hasAcceptedUnverifiedClaim === true || hasAcceptedUnverifiedAuthorityClaim;

  // Task #898 — Decision Validity Certifier (constraint synthesis validator) not_certified.
  // The four-stage constraint validator writes ai.decisionValidation.allPassed = false when
  // it explicitly rejects the synthesized output. Read this here so the signal flows into
  // isCertificationForbidden and decidePublicationState, closing the gap where the certifier
  // could return not_certified while the publication state still resolved to certified.
  // Fail-closed: treat absent decisionValidation as "not yet run" (allPassed defaulting to
  // undefined) rather than as "passed" — sessions that never ran the certifier cannot certify
  // via this gate, matching the existing conservative-defaults mandate.
  // EXCEPTION: non-cognition-grade runs (extractTrustInputsFromAI returns null early) never
  // reached the four-stage constraint validator; dvcNotCertified must be false for those paths
  // so the gate does not block non-decision advisory or general-analysis sessions.
  // The check `ai.decisionValidation?.allPassed === false` (explicit false, not absent) ensures
  // only sessions where the validator ran and explicitly failed are demoted — absent means
  // "validator did not run" which is already caught by other fail-closed signals
  // (semantic_validation_passed, four_layer_enforcement_failed).
  const _decisionValidation = ai.decisionValidation as {
    allPassed?: boolean;
    deliveryStatus?: string;
  } | undefined;
  const dvcNotCertified = _decisionValidation?.allPassed === false;

  return buildTrustInputs({
    selectionMode,
    competingHypothesisCount: competitors.length,
    // Task #1932: Remove meta_conclusion_selected from unresolved conflict. It is a
    // RESOLVED state (the system synthesized a meta-conclusion across hypotheses) and
    // must not be treated as an unresolved conflict. Only multi_outcome_unresolved
    // (explicit convergence failure) blocks certification on this signal.
    unresolvedConflict: selectionMode === "multi_outcome_unresolved",
    adversarialFailure: resolvedAdversarialFailure,
    fragileAssumption: hasFragileAssumption,
    enforcementSkipped: false,
    insufficientEvidence: selectionMode === "selection_failed",
    acceptedUnverifiedClaim: hasAcceptedUnverifiedClaim,
    fourLayerEnforcementFailed: !fourLayerAllPassed || fourLayerRunFailed,
    dvcNotCertified,
    uncertaintyLevel,
    // Task #1967: quality_gate_degraded is true ONLY when the quality gate itself failed.
    // spineHasDegradedCoverage is observability-only (see Task #1397 comment above) — it
    // must NOT fold into quality_gate_degraded because that signal feeds isCertificationForbidden
    // and would block certification on every session with a soft-demoted spine phase.
    // AUDIT-APPROVED (scope-creep remediation, Jun 2026): decision_ethics_tradeoff sessions
    // (career/financial advisory) produce substantive ethics-route output that the quality-gate
    // LLM stochastically mislabels as "generic". The 10-phase ethics route is far more rigorous
    // than the quality gate's generic prose assessment; bypass quality_gate_degraded for this
    // route family so that stochastic quality-gate variance doesn't block certification on
    // sessions where all phases passed. Keep — correct band-aid; long-term fix is route-aware
    // quality gate.
    qualityGateDegraded: qualityGate?.passed === false &&
      ((ai.lockedRouteFamily as string | null) ?? null) !== "decision_ethics_tradeoff" &&
      // Task #2192: parallel bypass for non-decision advisory routes. The quality gate
      // was designed for decision-route content and stochastically mislabels non-decision
      // advisory output (grief, relationship, personal reflection) as generic. Like the
      // decision_ethics_tradeoff bypass above, skip qualityGateDegraded for non-decision
      // advisory routes so stochastic gate variance doesn't block appropriate delivery.
      !isNonDecisionAdvisoryFamilyString((ai.lockedRouteFamily as string | null) ?? null),
    semanticValidationPassed,
    spineIntegrityPassed,
    epistemicGroundingPassed: deriveGroundingPassedFromTerminalContract(ai),
    // Task #2567: propagate the claim-build failure flag so isCertificationForbidden
    // can block certification when the grounding gate ran on an internally rebuilt
    // registry with undemoted user_stated claims (WS4 gap — claimBuildFailed path).
    claimBuildFailed: (ai.epistemicGrounding as { claimBuildFailed?: boolean } | undefined)?.claimBuildFailed === true,
  });
}

function extractEpistemicGroundingFromAI(ai: Record<string, unknown>): { passed: boolean | null; grounding: Record<string, unknown> | undefined } {
  const epistemicGrounding = ai.epistemicGrounding as {
    epistemicGroundingPassed?: boolean;
    groundingGateResult?: { verdict?: string; degraded_required?: boolean; blockers?: string[] };
  } | undefined;
  const passed = epistemicGrounding?.epistemicGroundingPassed ?? null;
  return { passed, grounding: epistemicGrounding as Record<string, unknown> | undefined };
}

/**
 * Task #2273 ("Make certified mean verified") — single source of truth for the
 * tri-state `TrustInputs.epistemic_grounding_passed` signal fed into
 * `buildTrustInputs`/`isCertificationForbidden`.
 *
 * Deliberately does NOT read the raw `ai.epistemicGrounding.epistemicGroundingPassed`
 * signal (see `extractEpistemicGroundingFromAI` above) — that signal is written by an
 * async LLM-driven gate whose completion relative to `resolveCanonicalPublication` is not
 * guaranteed, which is exactly the timing race documented in `isCertificationForbidden`'s
 * prior AUDIT-APPROVED removal of this check. Instead this reads the PERSISTED
 * `ai.terminalCertificationContract` (Task #2238's `evaluateTerminalCertificationContract`
 * output, written synchronously in the same finalization pass, strictly before
 * `resolveCanonicalPublication` runs) and looks at the `layer_1_grounding` evaluation:
 *   - contract absent, or no `layer_1_grounding` entry -> undefined (never evaluated)
 *   - `layer_1_grounding` status === "present" -> true (genuinely verified)
 *   - otherwise (e.g. "missing_blocking") -> false (gate ran and failed, or credit rested
 *     solely on unverified user-stated claims — see `deriveLayer1EvidenceVerified` in
 *     phase-controller.ts)
 */
function deriveGroundingPassedFromTerminalContract(ai: Record<string, unknown>): boolean | undefined {
  const contract = ai.terminalCertificationContract as
    | { evaluations?: Array<{ layer: string; status: string }> }
    | undefined;
  if (!contract || !Array.isArray(contract.evaluations)) return undefined;
  const layer1 = contract.evaluations.find(e => e.layer === "layer_1_grounding");
  if (!layer1) return undefined;
  return layer1.status === "present";
}

/**
 * Task #1021 — single source of truth for `executionCoverage`.
 *
 * Computes the canonical `ExecutionCoverage` for a session and persists it to
 * `adaptiveIntelligence.executionCoverage`. The first caller during a run
 * computes-and-writes; every later caller reads the persisted record and
 * returns it unchanged. This eliminates the prior duplicated inline
 * computation in `phase-controller.ts` (the certified-delivery write site,
 * Task #1017) which could diverge from the finalization-gate's own
 * computation when a phase finished mid-window.
 *
 * Both write sites — phase-controller's certified-delivery branch and
 * `computeFinalizationGate`'s healing pass — funnel through this helper, so
 * the canonical resolver always reads `ai.executionCoverage` from the same
 * source.
 *
 * Returns `null` only when the session cannot be loaded or computation
 * throws; the canonical resolver treats `null`/missing coverage as
 * fail-closed via its `FAIL_CLOSED_COVERAGE` sentinel.
 */
export async function computeAndPersistExecutionCoverage(
  sessionId: number,
  preloaded?: {
    session?: { adaptiveIntelligence?: unknown; phaseRoute?: unknown } | null;
    phaseExecs?: Array<{ status: string; phaseId: string }>;
    ai?: Record<string, unknown>;
  },
): Promise<ExecutionCoverage | null> {
  try {
    const session = preloaded?.session ?? (await storage.getSession(sessionId));
    if (!session) return null;
    const ai =
      preloaded?.ai ??
      ((session.adaptiveIntelligence as AdaptiveIntelligenceShape | null) || {});

    // Single-source semantics: if a canonical coverage record is already
    // persisted for this run, return it verbatim. Coverage is computed
    // exactly once per run.
    const persisted = ai.executionCoverage as
      | ExecutionCoverage
      | null
      | undefined;
    if (persisted) return persisted;

    const phaseExecs =
      preloaded?.phaseExecs ?? (await storage.getPhaseExecutions(sessionId));
    const phaseRoute: string[] =
      ((session.phaseRoute as string[] | null | undefined) ?? []) as string[];
    const executedPhaseIds = phaseExecs
      .filter((pe) => pe.status === "passed" || pe.status === "degraded")
      .map((pe) => pe.phaseId);
    const skipRecords: PhaseSkipRecord[] =
      (ai.skipRecords as PhaseSkipRecord[] | undefined) ?? [];
    const enforcementGateFailures: string[] =
      (ai.enforcementGateFailures as string[] | undefined) ?? [];
    // Task #1397: read degraded grounding phase IDs from adaptiveIntelligence.
    // These are phases that soft-demoted (verdict=degraded, non-evidence route) —
    // tracked separately from hard-failed phases in enforcement coverage math.
    const degradedGroundingPhaseIds: string[] =
      (ai.degradedGroundingPhaseIds as string[] | undefined) ?? [];
    const preRouteSkipIds = skipRecords
      .filter((r) => r.trustImpact?.includes("pre-route"))
      .map((r) => r.phaseId)
      .filter((pid) => !phaseRoute.includes(pid));

    // Domain-excluded required phases: legitimately suppressed by domain hard-exclusion
    // for the active route family (e.g. phase_15b / phase_17 for research/diagnostic).
    // Must NOT be counted against enforcement_coverage_ratio — they are not a fault.
    // Pre-route skips use trustImpact "pre-route ..." and are handled separately above.
    const domainExcludedRequiredPhaseIds = skipRecords
      .filter(
        (r) =>
          r.reason === "domain_hard_exclusion" &&
          r.classification === "REQUIRED_ENFORCEMENT_PHASE" &&
          !r.trustImpact?.includes("pre-route"),
      )
      .map((r) => r.phaseId);

    const coverage = computeExecutionCoverage(
      phaseRoute,
      executedPhaseIds,
      skipRecords,
      enforcementGateFailures,
      preRouteSkipIds,
      degradedGroundingPhaseIds,
      domainExcludedRequiredPhaseIds,
    );

    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      executionCoverage: coverage as unknown as Record<string, unknown>,
    });
    return coverage;
  } catch (err) {
    console.warn(
      `[TASK1021] Session ${sessionId}: computeAndPersistExecutionCoverage failed:`,
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

// ── Task #1376 Fix-C — ADES delivery-freeze guard predicate ──────────────────
// Exported for deterministic unit testing (see tests/unit/qa-1280-fixes.test.ts).
// Determines whether the ADES Path A body-wipe should be skipped because the
// session already has a TASK521-frozen validated payload.
//
// Rules:
//   • isAlreadyDelivered — deliveryState ∈ {delivered, post_processing, complete,
//     complete_with_warnings}
//   • isSafetyCriticalWithhold — rejectionReason contains "safety", "banned_language",
//     or "security"
//   • shouldSkipWipe = isAlreadyDelivered && !isSafetyCriticalWithhold
//
// Three states that must be made impossible (invariant a/b/c):
//   (a) canned envelope published as advisory
//   (b) advisory publication metadata alongside a withheld/canned body
//   (c) partial candidate buffer clear while stale publicationState=advisory persists
export function adesDeliveryFreezeGuard(
  deliveryState: string | undefined | null,
  rejectionReason: string | undefined | null,
  /** Authoritative AI-level safety flag from `adaptive_intelligence.safetyBlocked`.
   *  Set by `persist-terminal-outcome.ts` when `sourceAnswerType === "safety_refusal"`.
   *  Takes precedence over substring matching because `bodySelection.rejectionReason`
   *  is a generic label (e.g. "truth_integrity_gate_withhold") that never contains
   *  safety-specific text in production. */
  safetyBlockedByAI?: boolean,
): { isAlreadyDelivered: boolean; isSafetyCriticalWithhold: boolean; shouldSkipWipe: boolean } {
  const isAlreadyDelivered =
    deliveryState === "delivered" ||
    deliveryState === "post_processing" ||
    deliveryState === "complete" ||
    deliveryState === "complete_with_warnings";
  // Normalize to lowercase before substring checks so mixed-case rejection
  // reason strings (e.g. "Safety_Refusal", "BANNED_LANGUAGE") are not missed.
  // NOTE: rejectionReason is a generic label from selectPublishableBodyViaTruthIntegrityGate
  // (e.g. "truth_integrity_gate_withhold"). Substrings "safety"/"security" never appear
  // in practice for that path. "banned_language" DOES propagate from isSubstantiveSafeBody.
  // The primary authoritative signal is safetyBlockedByAI (ai.safetyBlocked from session AI).
  const normalizedReason = rejectionReason?.toLowerCase();
  const isSafetyCriticalWithhold =
    safetyBlockedByAI === true ||
    (normalizedReason?.includes("safety") ?? false) ||
    (normalizedReason?.includes("banned_language") ?? false) ||
    (normalizedReason?.includes("security") ?? false);
  return {
    isAlreadyDelivered,
    isSafetyCriticalWithhold,
    shouldSkipWipe: isAlreadyDelivered && !isSafetyCriticalWithhold,
  };
}

/**
 * Task #1376 Fix-C — exported for deterministic contract testing.
 *
 * Returns the safety-critical extension fields that are merged into the
 * atomic withhold patch when a post-delivery safety-critical wipe fires.
 * Returns `null` if the guard conditions are not met (non-safety or not
 * already-delivered), which maps to the non-safety path that omits these
 * fields. Callers can verify the delivery-state invalidation and advisory
 * metadata clear are always present together in a single transactional write.
 */
export function deriveSafetyCriticalWipePatchFields(
  freezeGuard: ReturnType<typeof adesDeliveryFreezeGuard>,
  rejectionDetail: string,
): Record<string, unknown> | null {
  if (!freezeGuard.isAlreadyDelivered || !freezeGuard.isSafetyCriticalWithhold) return null;
  return {
    adesPostDeliverySafetyCriticalWipe: true,
    adesPostDeliverySafetyCriticalReason: rejectionDetail,
    deliveryState: "withheld_safety_critical",
    advisoryCauses: null,
    advisoryReason: null,
  };
}

export function buildCertificationForbiddenDiagnosticBlockers(
  trustInputs: TrustInputs | null,
  extras: {
    fourLayerRunFailed: boolean;
    expoBlockCertification: boolean;
    falsePremiseMaterial: boolean;
  },
): {
  unresolved_major_hypothesis_conflict: boolean;
  adversarial_failure_unrepaired: boolean;
  route_required_enforcement_skipped: boolean;
  semantic_validation_failed_or_absent: boolean;
  four_layer_enforcement_failed: boolean;
  epistemic_grounding_failed_or_absent: boolean;
  spine_integrity_failed_or_absent: boolean;
  selection_mode_multi_outcome_unresolved: boolean;
  selection_mode_selection_failed: boolean;
  critical_fragile_assumption_present: boolean;
  accepted_unverified_claim: boolean;
  dvc_not_certified: boolean;
  claim_build_failed: boolean;
  four_layer_run_failed: boolean;
  expo_block_certification: boolean;
  false_authority_or_false_premise_material: boolean;
} {
  const ti = trustInputs;
  return {
    unresolved_major_hypothesis_conflict: ti?.unresolved_major_hypothesis_conflict === true,
    adversarial_failure_unrepaired: ti?.adversarial_failure_unrepaired === true,
    route_required_enforcement_skipped: ti?.route_required_enforcement_skipped === true,
    semantic_validation_failed_or_absent: ti ? !ti.semantic_validation_passed : false,
    four_layer_enforcement_failed: ti?.four_layer_enforcement_failed === true,
    epistemic_grounding_failed_or_absent: ti
      ? (ti.epistemic_grounding_passed === false || ti.epistemic_grounding_passed === undefined)
      : false,
    spine_integrity_failed_or_absent: ti ? !ti.spine_integrity_passed : false,
    selection_mode_multi_outcome_unresolved: ti?.selection_mode === "multi_outcome_unresolved",
    selection_mode_selection_failed: ti?.selection_mode === "selection_failed",
    critical_fragile_assumption_present: ti?.critical_fragile_assumption_present === true,
    accepted_unverified_claim: ti?.accepted_unverified_claim === true,
    dvc_not_certified: ti?.dvc_not_certified === true,
    claim_build_failed: ti?.claim_build_failed === true,
    four_layer_run_failed: extras.fourLayerRunFailed,
    expo_block_certification: extras.expoBlockCertification,
    false_authority_or_false_premise_material: extras.falsePremiseMaterial,
  };
}
export async function computeFinalizationGate(sessionId: number, _gateOpts?: { allowModelRecovery?: boolean }): Promise<FinalizationResult> {
  const session = await storage.getSession(sessionId);
  const emptyDetails = {
    completedPhases: 0,
    requiredPhases: 0,
    hasPublicDecisionOutput: false,
    hasSynthesizedOutput: false,
    hasStandardOutput: false,
    validationPassed: null as boolean | null,
    timedOutPhases: [] as string[],
    stuckRunningPhases: [] as string[],
    degradedSubsystems: [] as string[],
    evidenceAlignmentPassed: null as boolean | null,
    epistemicGroundingPassed: null as boolean | null,
    trustInputs: null as TrustInputs | null,
    executionCoverage: null as ExecutionCoverage | null,
    certificationForbiddenReasons: [] as string[],
    forcedDegradedReasons: [] as string[],
  };

  if (!session) {
    return {
      finalStatus: "failed",
      outputStatus: "failed",
      failureReason: "Session not found",
      details: emptyDetails,
    };
  }

  // Task #2313 / Task #2379: Single-writer terminal state enforcement (computeFinalizationGate entry).
  //
  // computeFinalizationGate is called from two sites:
  //   1. gatedAtomicFinalize (routes.ts ~line 615) — pre-finalize snapshot called AFTER
  //      applyFinalizationGate has run. Post-Task #2379: terminalStateLocked=true is set
  //      by the finalization gate (canonical_finalization_gate authority) not by Writer A.
  //   2. applyFinalizationGate (finalization-gate.ts) — Writer B's terminal write path;
  //      applyFinalizationGate has its own early-return guard but calling computeFinalizationGate
  //      must also be safe if that guard is ever bypassed.
  //
  // This function contains internal persistCanonicalTerminalState call sites:
  //   • hardlocked path (line 3132 below) — fires even for pre-locked sessions
  //   • ADES delivery-gate withhold path (two call sites further below)
  //
  // When terminalStateLocked=true, every persistCanonicalTerminalState call would detect
  // the lock and emit governance_contract_lock_violation. This guard prevents ALL of those
  // calls by returning early with the existing locked values before any write path is reached.
  const _cgAi = (session.adaptiveIntelligence as AdaptiveIntelligenceShape) || {};
  if (_cgAi.terminalStateLocked === true) {
    console.info(
      `[FINALIZATION-GATE][TASK2313] computeFinalizationGate session=${sessionId}: ` +
      `terminalStateLocked=true — returning existing terminal values without any writes ` +
      `(terminalState=${String(_cgAi.terminalState ?? "unknown")}).`,
    );
    const _cgFinalStatus = (typeof _cgAi.finalStatus === "string" ? _cgAi.finalStatus : null) as FinalStatus | null;
    const _cgOutputStatus = (typeof _cgAi.outputStatus === "string" ? _cgAi.outputStatus : null) as OutputStatus | null;
    return {
      finalStatus: _cgFinalStatus ?? "failed",
      outputStatus: _cgOutputStatus ?? "failed",
      failureReason: null,
      details: emptyDetails,
    };
  }

  // Task #2452 — terminalization eligibility guard for computeFinalizationGate.
  // Covers the remaining CPA call sites inside this function (hardlock path +
  // ADES delivery-gate withhold path × 2). Mirrors the synthesis-in-progress
  // guard in applyFinalizationGate (Task #2445). If synthesis is in progress
  // (synthesisStatus === "scheduled" | "running"), throw so the stall sweeper
  // retries after synthesis completes instead of writing an incorrect `failed`.
  //
  // Task #2458 — populate reachablePlannedPhaseIds from the sealed execution plan
  // when available. terminalPhaseIds / unsettledPhaseIds require phaseExecs (loaded
  // further down at line ~3675) and canonicalEligibleArtifactIds require candidate
  // selection — both unavailable at this early guard. The synthesisState="scheduled"
  // or "running" path always returns defer at Step 3 regardless; the plan data
  // improves audit completeness and prepares for future fuller checks at this site.
  {
    const _cgSynthStatus = _cgAi.synthesisStatus as string | undefined;
    if (_cgSynthStatus === "scheduled" || _cgSynthStatus === "running") {
      const _cgPlanForElig = (_cgAi.executionPlan as { phaseEligibility?: Array<{ phaseId: string }> } | null) ?? null;
      const _cgReachableIds = _cgPlanForElig?.phaseEligibility?.map((pe) => pe.phaseId) ?? [];
      const _cgEligResult = evaluateTerminalizationEligibility({
        sessionId,
        reachablePlannedPhaseIds: _cgReachableIds,
        terminalPhaseIds: [],  // not_available_at_early_guard: phaseExecs loaded at ~line 3675
        unsettledPhaseIds: [], // not_available_at_early_guard: phaseExecs loaded at ~line 3675
        canonicalEligibleArtifactIds: [], // not_available_at_early_guard: candidate selection not yet run
        rejectedArtifacts: [],
        synthesisRequired: true,
        synthesisState: _cgSynthStatus as SynthesisState,
        providerExhausted: _cgAi.primaryProviderUnavailable === true,
        userCancelled: _cgAi.userCancelled === true,
        hardSafetyBlocked:
          _cgAi.hardSafetyBlock === true ||
          _cgAi.safetyHardBlock === true,
      });
      if (!_cgEligResult.eligible) {
        console.error(
          JSON.stringify({
            event: "terminalization_evidence_incomplete",
            site: "computeFinalizationGate",
            sessionId,
            action: _cgEligResult.action,
            reason: _cgEligResult.reason,
            synthesisStatus: _cgSynthStatus,
          }),
        );
        throw new Error(
          `terminalization_evidence_incomplete [computeFinalizationGate]: ` +
          `session=${sessionId} action=${_cgEligResult.action} reason=${_cgEligResult.reason}`,
        );
      }
    }
  }

  if (session.status === "hardlocked" || session.status === "hardlocked_reviewable") {
    const failureReason = `Session hardlocked: ${session.standardError || "integrity violation"}`;
    // Task #887 Step 8: synthesize a canonical HardlockJustification when
    // observing a hardlocked session, so every hardlocked record carries
    // structural justification (category + canonical user message).
    try {
      const justification = synthesizeHardlockJustification({
        category: deriveHardlockCategory(session.standardError ?? failureReason),
        subsystem: "finalization-gate",
        reasonCode: "HARDLOCK_OBSERVED_AT_FINALIZATION",
      });
      await persistCanonicalTerminalState(sessionId, session.status, "hardlocked", "hardlocked", {
        hardlockJustification: justification,
      });
    } catch (e) {
      console.warn(`[GOVERNANCE-CONTRACT] Session ${sessionId}: hardlock-justification stamp failed — ${(e as Error).message}`);
    }
    return {
      finalStatus: "hardlocked",
      outputStatus: "hardlocked",
      failureReason,
      details: emptyDetails,
    };
  }

  const phaseExecs = await storage.getPhaseExecutions(sessionId);
  const phaseRoute: string[] = (session.phaseRoute as string[]) || [];
  const requiredPhases = phaseRoute.length;

  // "degraded" phases executed but with a sub-process failure (e.g. ECRE timeout).
  // They count as executed for coverage and skip-detection; they are NOT counted as
  // fully "passed" for quality gates that require pristine execution.
  const passedPhases = phaseExecs.filter(pe => pe.status === "passed" || pe.status === "degraded");
  const completedPhases = passedPhases.length;
  const executedPhaseIds = passedPhases.map(pe => pe.phaseId);
  const timedOutPhases = phaseExecs.filter(pe => pe.status === "timed_out").map(pe => pe.phaseId);
  const stuckRunningPhases = phaseExecs.filter(pe => pe.status === "executing" || pe.status === "retrying" || pe.status === "running").map(pe => pe.phaseId);

  const ai = (session.adaptiveIntelligence as AdaptiveIntelligenceShape) || {};
  const hasPublicDecisionOutput = !!(
    ai.publicDecisionOutput &&
    typeof ai.publicDecisionOutput === "string" &&
    (ai.publicDecisionOutput as string).length > 30
  );
  const hasSynthesizedOutput = !!(session.synthesizedOutput && session.synthesizedOutput.length > 10);
  const hasStandardOutput = !!(session.standardOutput && session.standardOutput.length > 10);

  const qualityGate = ai.qualityGate as { passed?: boolean } | undefined;
  const validationPassed = qualityGate?.passed ?? null;

  const degradedSubsystems = listDegradedSubsystems(
    ai as unknown as Record<string, unknown>,
  );

  const evidenceAlignment = ai.evidenceAlignmentResult as { verdict?: string; passed?: boolean } | undefined;
  const evidenceAlignmentPassed = evidenceAlignment
    ? (evidenceAlignment.verdict === "pass" || evidenceAlignment.passed === true)
    : null;

  const { passed: epistemicGroundingPassed, grounding: epistemicGrounding } = extractEpistemicGroundingFromAI(ai as unknown as Record<string, unknown>);
  // AUDIT-APPROVED (scope-creep remediation, Jun 2026): Grounding gate is route-aware. For
  // non-empirical prompts (personal advisory, career/financial decisions, business strategy),
  // claims are user-provided facts — external verification is structurally inappropriate. Only
  // block certification on grounding failure when the epistemic grounding gate itself determined
  // external evidence was required (empirical prompt). Keep — correct, consistent with
  // certification-factual-gap.md.
  const _epistemicGroundingFull = epistemicGrounding as {
    externalEvidenceRequirement?: { required?: boolean };
  } | undefined;
  const isEmpiricalPrompt = _epistemicGroundingFull?.externalEvidenceRequirement?.required === true;

  const skipRecords: PhaseSkipRecord[] = (ai.skipRecords as PhaseSkipRecord[]) || [];
  const enforcementGateFailures: string[] = (ai.enforcementGateFailures as string[]) || [];

  // Phases that are statically hard-excluded for the session's route family
  // are never eligible to run, so a missing skip record for them is not a
  // silent skip — it's an unreachable phase the route planner over-included.
  // Treat them as implicitly accounted-for so they don't trigger the
  // silent-skip integrity violation.
  // Task #1376 Fix-C — extend the route-family fallback ladder to include
  // ai.routeFamily and session.routeFamily so that ethics-route sessions whose
  // lockedRouteFamily was not stamped in AI still produce a valid routeFamily
  // for the truth-integrity gate. Without this, _routeFamilyForGate = null,
  // and isDeliverableForRouteFamily("user_partial_answer", null) returns false,
  // causing the gate to withhold a substantive ethics advisory output.
  const _sessionDomainFamilyForExclusion =
    (ai.domainFamily as string | null)
    ?? (ai.domainRouteFamily as string | null)
    ?? (ai.lockedRouteFamily as string | null)
    ?? (ai.routeFamily as string | null)
    ?? (session.routeFamily as string | null)
    ?? null;
  // Task #2214 (Slice 2): a producer phase of an active capability is an ELIGIBLE
  // producer, not a hard-excluded phase. It must stay visible to the silent-skip
  // integrity check below (a missing active *required* phase is a genuine gap,
  // not an accounted-for exclusion). Flag OFF ⇒ null ⇒ loop byte-identical;
  // lone-family sessions are a no-op (active families never appear in their own
  // DOMAIN_HARD_EXCLUSIONS list).
  const _finalizeGateActiveView = featureFlags.additiveCapabilityCompositionV1
    ? readActiveCompositionView(ai as unknown as Record<string, unknown>)
    : null;
  const _hardExcludedRoutePhases = new Set<string>();
  if (_sessionDomainFamilyForExclusion) {
    const _domainList = DOMAIN_HARD_EXCLUSIONS[_sessionDomainFamilyForExclusion as keyof typeof DOMAIN_HARD_EXCLUSIONS] ?? [];
    const _isEthicsFamily = _sessionDomainFamilyForExclusion === "decision_ethics_tradeoff";
    for (const _pid of phaseRoute) {
      let _excluded = _domainList.includes(_pid);
      if (!_excluded && _isEthicsFamily) {
        try { _excluded = isLegacyPhaseBlockedForEthics(_pid); } catch (err: unknown) { console.warn('[FINALIZATION-GATE] non-fatal operation failed:', err instanceof Error ? err.message : String(err)); }
      }
      if (!_excluded) {
        try {
          const _cat = getPhaseClassification(_pid);
          if (_cat && isHardExcludedPhaseCategory(_cat, _sessionDomainFamilyForExclusion as RouteFamilyId)) {
            _excluded = true;
          }
        } catch (err: unknown) { console.warn('[FINALIZATION-GATE] non-fatal operation failed:', err instanceof Error ? err.message : String(err)); }
      }
      // Active-capability producer phases are never treated as hard-excluded.
      if (_excluded && _finalizeGateActiveView) {
        const _activePf = getPhaseFamily(_pid);
        if (_activePf && _finalizeGateActiveView.activePhaseFamilies.has(_activePf)) _excluded = false;
      }
      if (_excluded) _hardExcludedRoutePhases.add(_pid);
    }
  }
  const allSkippedIds = phaseRoute.filter(pid => !executedPhaseIds.includes(pid) && !_hardExcludedRoutePhases.has(pid));
  const recordedSkipIds = new Set(skipRecords.map(r => r.phaseId));
  const missingSkipRecordIds = allSkippedIds.filter(pid => !recordedSkipIds.has(pid));
  const missingRequiredSkipRecords = missingSkipRecordIds.filter(pid => isRequiredPhase(pid));
  const hasUnrecordedSkips = missingSkipRecordIds.length > 0;

  const preRouteSkipIds = skipRecords
    .filter(r => r.trustImpact?.includes("pre-route"))
    .map(r => r.phaseId)
    .filter(pid => !phaseRoute.includes(pid));
  // Task #1021: route through the single-source helper. If a canonical
  // record is already persisted (by the phase-controller's certified-write
  // path or an earlier finalization pass), it is returned verbatim. Otherwise
  // the helper computes & persists, so subsequent observers (the canonical
  // resolver, audit-log payloads) see the same value. Falls back to a local
  // recomputation if the helper returns null (storage read failure) — the
  // legacy behavior — so this function never returns without a coverage map.
  // Domain-excluded required phases for this session — exempt from enforcement ratio penalty.
  const fallbackDomainExcludedRequiredIds = skipRecords
    .filter(
      (r) =>
        r.reason === "domain_hard_exclusion" &&
        r.classification === "REQUIRED_ENFORCEMENT_PHASE" &&
        !r.trustImpact?.includes("pre-route"),
    )
    .map((r) => r.phaseId);

  const executionCoverage =
    (await computeAndPersistExecutionCoverage(sessionId, {
      session,
      phaseExecs,
      ai: ai as unknown as Record<string, unknown>,
    })) ??
    computeExecutionCoverage(
      phaseRoute,
      executedPhaseIds,
      skipRecords,
      enforcementGateFailures,
      preRouteSkipIds,
      (ai.degradedGroundingPhaseIds as string[] | undefined) ?? [],
      fallbackDomainExcludedRequiredIds,
    );
  const trustInputs = extractTrustInputsFromAI(ai as unknown as Record<string, unknown>);

  // Task #1932 Fix D: Do NOT propagate executionCoverage.route_required_enforcement_skipped
  // directly to trustInputs. That field is set for ALL required phase skips — including
  // legitimate content-aware skips that have proper skip records. Propagating it here caused
  // certification to be blocked for every session that used content-aware phase skipping, even
  // when every skipped phase was fully accounted for. The second setter below (from
  // missingRequiredSkipRecords + enforcementGateFailures) is the correct, narrower guard:
  // it only fires when required phases were skipped without any explanation.

  // Task #1967 Fix E-v2: Only structural gaps (missingRequiredSkipRecords — phases that ran
  // without any skip record) trigger route_required_enforcement_skipped into the shouldForceDegraded
  // forcing path. Enforcement gate failures (enforcementGateFailures) are LLM-driven and
  // non-deterministic for the same input: the count varies across identical runs (0, 1, or 2+),
  // causing advisory/certified inconsistency. Removing them from this setter stops that forcing;
  // they remain fully observable in adaptiveIntelligence.enforcementGateFailures and in
  // the finalization_gate_applied audit log entry for operational monitoring.
  if (trustInputs && missingRequiredSkipRecords.length > 0) {
    trustInputs.route_required_enforcement_skipped = true;
  }

  // Task #2273 ("Make certified mean verified"): previously this block overwrote
  // trustInputs.epistemic_grounding_passed with the RAW async epistemicGroundingPassed
  // signal (declared above from extractEpistemicGroundingFromAI(ai)), clobbering the
  // corrected, race-free value that extractTrustInputsFromAI(ai) already derived from the
  // persisted terminalCertificationContract a few lines above. Removed: trustInputs must
  // keep the SSOT-derived value. epistemicGroundingPassed/epistemicGrounding remain in
  // scope and are still read below by the route-aware structuralDegraded block, which is
  // an intentionally separate, additional degrade path and is untouched by this change.

  const certForbidden = trustInputs ? isCertificationForbidden(trustInputs, executionCoverage) : { forbidden: false, reasons: [] };
  const forceDegraded = trustInputs ? shouldForceDegraded(trustInputs) : { force: false, reasons: [] };

  const fourLayerRunFailed = (ai.fourLayerRunFailed as boolean | undefined) === true;
  if (fourLayerRunFailed && trustInputs) {
    const failReason = (ai.fourLayerFailReason as string | undefined) || "Four-layer enforcement hard fail";
    certForbidden.forbidden = true;
    certForbidden.reasons.push(failReason);
    forceDegraded.force = true;
    forceDegraded.reasons.push(failReason);
  }

  // Expo Manager: block certification when critical unresolved work remains.
  // The expo coordinator writes `expoBlockCertification = true` to the AI blob
  // during its pre_publication convergence gate when at least one critical
  // work item (claim validation, evidence gap, contradiction resolution) could
  // not be scheduled because budget was exhausted.  Advisory remains available.
  const _expoBlockCert = (ai as Record<string, unknown>).expoBlockCertification === true;
  if (_expoBlockCert && trustInputs) {
    const _expoBlockReason =
      "Expo coordinator: unresolved critical work items remain (claim validation, evidence gap, or contradiction resolution could not run due to budget ceiling). Certification requires all critical findings to be addressed.";
    certForbidden.forbidden = true;
    certForbidden.reasons.push(_expoBlockReason);
    forceDegraded.force = true;
    forceDegraded.reasons.push(_expoBlockReason);
  }

  // A-5 (Task #2009; provenance hardening): Gate certification on a
  // MATERIAL user-owned false premise or authority-reliance claim. Surface
  // keyword matching alone is not sufficient: a question, quotation, citation,
  // unadopted third-party report, or hypothetical must not be treated as a
  // premise asserted by the user. The canonical classifier also retains the
  // original 250-character decisional-coupling requirement.
  const _a5AdversarialAssessment = ai.adversarialInputAssessment as {
    detected?: boolean;
    categories?: string[];
  } | undefined;
  if (_a5AdversarialAssessment?.detected === true && trustInputs) {
    const _advCats = _a5AdversarialAssessment.categories ?? [];
    const _hasFalseAuthorityOrPremise =
      _advCats.includes("false_authority") || _advCats.includes("false_premise");
    if (_hasFalseAuthorityOrPremise) {
      // session.userInput is a runtime-enriched field not in the TS type.
      const _userInputText =
        ((session as Record<string, unknown>)?.userInput as string | undefined) ?? "";
      const _materialRisk = assessMaterialFalseAuthorityOrPremise(_userInputText);
      if (_materialRisk.material) {
        certForbidden.forbidden = true;
        certForbidden.reasons.push(
          "certification_forbidden_false_authority_or_false_premise",
        );
      }
    }
  }

  // Task #2830 — Emit certification-forbidden diagnostic telemetry.
  // certForbidden is now finalized (all post-call additions applied).
  // Emitted unconditionally — both forbidden=true and forbidden=false states
  // are diagnostically useful. Fire-and-forget; errors are non-fatal.
  {
    const _certDiagBlockers = buildCertificationForbiddenDiagnosticBlockers(trustInputs, {
      fourLayerRunFailed,
      expoBlockCertification: _expoBlockCert,
      falsePremiseMaterial: certForbidden.reasons.includes(
        "certification_forbidden_false_authority_or_false_premise",
      ),
    });
    emitCertificationForbiddenDiagnostic(sessionId, certForbidden, _certDiagBlockers).catch(
      (e: unknown) =>
        console.warn(
          `[CERT-DIAG] session=${sessionId}: diagnostic emission failed (non-fatal):`,
          e instanceof Error ? e.message : String(e),
        ),
    );
  }

  // Task #607: Artifact-class delivery gate — tag ALL candidate output surfaces and run gate on all.
  // Every candidate artifact is class-tagged so provenance is not lost at finalization time.
  // Source hierarchy mediates between all candidates: validated synthesis → fallback → withhold.
  // On rejection: atomically overwrite ALL user-facing surfaces and early-return degraded result
  // to prevent contradictory post-overwrite reasoning using pre-overwrite state.

  // Tag every candidate output by source (all may be non-null independently).
  //
  // Task #1216 (Block legacy fallback chain so old answers can never re-publish
  // baselines): the legacy `standardOutputText` rung has been removed at the
  // function-local level. The published-answer ladder here MUST track the
  // truth-integrity gate's own input shape (`shared/truth-integrity.ts`,
  // post-Task #1215 F-002 — Baseline Authority Lock) which dropped its
  // `baseline` slot at the type level. Baseline (`session.standardOutput`) is
  // comparison-only — never the protocol/proof answer — so it is never read,
  // tagged, or arbitrated as a publication candidate from this site. The only
  // remaining answer-bearing sources are `publicDecisionOutput` (validated)
  // and `synthesizedOutput` (canonical). Removing the literal here makes any
  // reintroduction trip the regression-lock contract test
  // (`tests/contracts/finalization-gate-baseline-lock.test.ts`).
  const publicDecisionOutputText = typeof ai.publicDecisionOutput === "string" && (ai.publicDecisionOutput as string).length > 10
    ? (ai.publicDecisionOutput as string) : null;
  const synthesizedOutputText = session.synthesizedOutput && session.synthesizedOutput.length > 10
    ? session.synthesizedOutput : null;

  // Primary candidate: publicDecisionOutput (highest priority rendering source)
  // Fallback candidate: synthesizedOutput (canonical synth body).
  // Per Task #1216 the previous third rung (standardOutput / baseline) is
  // structurally absent — see comment above.
  const primaryCandidate = publicDecisionOutputText || synthesizedOutputText;
  const fallbackCandidate = publicDecisionOutputText ? synthesizedOutputText : null;

  // Build full candidate set for delivery gate (all non-null outputs are tagged and evaluated).
  // Source label: prefer validated_public_decision_output for publicDecisionOutput, else canonical_synthesized_output.
  const primarySource = publicDecisionOutputText
    ? "validated_public_decision_output" as const
    : "canonical_synthesized_output" as const;
  // Task #1216: with baseline removed from the chain, the only fallback
  // candidate that can survive is `canonical_synthesized_output`. The
  // historic `legacy` source label was reserved for the
  // baseline-as-fallback path and is now structurally unreachable.
  const fallbackSource = "canonical_synthesized_output" as const;
  // Task #887 Step 4 wiring: when the canonical state is on a path to
  // DEGRADED_DECISION (resolver-forced degraded or certification forbidden by
  // the four-layer contract), tag candidates as `user_partial_answer` instead
  // of `user_final_answer`. The route-family-aware delivery gate then
  // enforces per-family policy: ethics may embed-uncertainty, conditional
  // families may deliver a constrained partial, and safe-withhold / open
  // families withhold (their gate rejects the partial class). This is what
  // wires the new artifact class into real selection/delivery semantics
  // rather than only existing as a type.
  const _willBeDegradedDelivery = (forceDegraded.force || certForbidden.forbidden);
  const _candidateClass: import("./route-families").ArtifactClass = _willBeDegradedDelivery
    ? "user_partial_answer"
    : "user_final_answer";

  // Task #1218 — Consolidate body selection through `truthIntegrityGate`.
  //
  // Prior to this consolidation the finalization-gate ran its own
  // ladder over `(publicDecisionOutput, synthesizedOutput)`:
  //   - tag both candidates → `runArtifactDeliveryGate`
  //     /`runRouteFamilyAwareDeliveryGate` (first approved wins) →
  //     `selectFinalAnswerBySourceHierarchy` to label.
  // That path picked a body independently of the canonical
  // `truthIntegrityGate` used by `resolveTerminalOutcome`, which was
  // exactly the dual-authority hole Task #1218 was opened to close.
  //
  // The wrapper below routes body selection through the canonical
  // gate (slot mapping: synthesizedOutput → `synth`,
  // publicDecisionOutput → `advisoryRecovery`) and then runs the
  // orthogonal class+ADES-leak filter on whatever body the gate chose.
  // Validator options match `resolve-terminal-outcome.ts` lines 199-207
  // so both call sites produce byte-identical bodies for byte-identical
  // inputs — the property pinned by the parity contract test in
  // `tests/contracts/finalization-gate-baseline-lock.test.ts`.
  // Sanitize: only pass a routeFamily to the gate when it is a valid
  // RouteFamilyId present in ROUTE_FAMILIES. Legacy strings such as
  // "qualitative-advisory" (written by phase-controller for advisory-recovery
  // sessions) are not RouteFamilyIds — ROUTE_FAMILIES["qualitative-advisory"]
  // returns undefined, which causes isDeliverableForRouteFamily to return false
  // for user_partial_answer, making ADES withhold a substantive output.
  const _routeFamilyForGate: RouteFamilyId | null =
    (_sessionDomainFamilyForExclusion != null &&
     (_sessionDomainFamilyForExclusion in ROUTE_FAMILIES))
      ? (_sessionDomainFamilyForExclusion as RouteFamilyId)
      : null;

  // Task #1218 — UNCONDITIONAL gate routing. The wrapper is invoked on
  // EVERY finalization pass, including the (null, null) candidate
  // pair. The canonical `truthIntegrityGate` is the sole authority for
  // what gets published; for an empty pair it returns its canonical
  // withhold envelope, which the wrapper persists and the early-return
  // path below converts into a degraded/withheld FinalizationResult.
  // A predicate guard here (e.g. `if (primary || fallback)`) would
  // re-create the dual-authority hole Task #1218 closes — silently
  // letting the empty-pair case escape the gate and fall through to
  // legacy downstream reasoning instead of being arbitrated by the
  // canonical authority.
  // Task #2216 (Slice 4) — composition silent-omission gate.
  //
  // Under flag + composite ONLY: read the persisted merged capability document
  // and deterministically check whether the composed body silently omitted any
  // HIGH-severity cross-capability tension. Disclosed disagreement is fine and
  // remains certifiable; a SILENT high-severity omission must fail closed. We do
  // not invent a new publication reason code — instead we null BOTH publishable
  // candidates so the canonical truth-integrity gate withholds via its existing
  // (null, null) path → publicationState=withheld → certificationStatus
  // needs_review (via the existing cert IIFE). Flag OFF or non-composite ⇒
  // _compositionOmissionWithhold stays false and gate inputs are byte-identical.
  let _compositionOmissionWithhold = false;
  if (featureFlags.additiveCapabilityCompositionV1) {
    const _mergedDoc2216 = resolveMergedCapabilityDocumentForSynthesis(
      { mergedCapabilityDocument: session.mergedCapabilityDocument, adaptiveIntelligence: ai },
      [],
    );
    if (_mergedDoc2216 && _mergedDoc2216.activeSet.isComposite) {
      const _bodyForOmission2216 = primaryCandidate ?? "";
      const _omitted2216 = detectSilentlyOmittedHighSeverityTensions(_bodyForOmission2216, _mergedDoc2216);
      if (_omitted2216.length > 0) {
        _compositionOmissionWithhold = true;
        // Observability only — stable event name, structured, no raw user text /
        // model output. NOT a new publication reason code.
        console.warn(
          `[finalization-gate] event=composition_silent_omission_withhold session=${sessionId} ` +
            `primary=${_mergedDoc2216.activeSet.primary} omitted=${_omitted2216.length} ` +
            `axes=${_omitted2216.map(t => t.axis).join(",")}`,
        );
      }
    }
  }
  const _gatePublicDecisionInput2216 = _compositionOmissionWithhold ? null : publicDecisionOutputText;
  const _gateSynthesizedInput2216 = _compositionOmissionWithhold ? null : synthesizedOutputText;

  {
    const bodySelection = selectPublishableBodyViaTruthIntegrityGate({
      publicDecisionOutput: _gatePublicDecisionInput2216,
      synthesizedOutput: _gateSynthesizedInput2216,
      candidateClass: _candidateClass,
      primarySource,
      fallbackSource,
      routeFamily: _routeFamilyForGate,
      validatorOptions: {
        bannedLanguagePredicate: containsBannedLanguage,
        nakedEstimateRepair: (s: string) => repairNakedEstimates(s).text,
        nakedEstimatePredicate: containsNakedEstimate,
      },
    });

    if (bodySelection.withheld) {
      // Path A — gate withheld OR post-gate class/leak filter rejected
      // the gate body. The wrapper has already substituted the
      // canonical withhold artifact; we mirror the legacy delivery-gate
      // commit path: persist the withhold body, clear publicDecisionOutput,
      // stamp the terminal state, and EARLY-RETURN a degraded/withheld
      // FinalizationResult. The early return is essential — letting the
      // function continue would let downstream reasoning observe the
      // pre-overwrite finalOutputText / output-presence booleans and
      // produce a contradictory advisory/provisional state that the
      // strict validator would (correctly) reject, converging the run
      // to HARDLOCK.
      //
      // Task #1376 Fix-C — TASK521 delivery-freeze guard:
      // Delegates to the exported `adesDeliveryFreezeGuard` predicate so the
      // single-source-of-truth guard is both testable and used in production.
      const _deliveryStateFG = ai.deliveryState as string | undefined;
      // Pass ai.safetyBlocked as the authoritative third parameter. This flag is set by
      // persist-terminal-outcome.ts when sourceAnswerType === "safety_refusal" and is the
      // only reliable signal that reaches here from the safety/policy refusal path.
      // bodySelection.rejectionReason is a generic label ("truth_integrity_gate_withhold")
      // that never carries safety-specific text in production.
      const _safetyBlockedByAI = ai.safetyBlocked === true;
      const _freezeGuard = adesDeliveryFreezeGuard(_deliveryStateFG, bodySelection.rejectionReason, _safetyBlockedByAI);

      const withheldArtifact = bodySelection.selectedArtifact;
      const rejectionDetail = bodySelection.rejectionReason ?? "truth_integrity_gate_withhold";
      const auditTrail = bodySelection.auditLog.slice(-2).join("; ");
      const deliveryGateFailReason =
        `Truth-integrity gate or post-gate class/leak filter rejected all candidates — ${rejectionDetail}` +
        (auditTrail ? ` (${auditTrail})` : "");

      if (_freezeGuard.shouldSkipWipe) {
        // TASK521-frozen: annotate metadata only, do not wipe the validated payload.
        // The frozen synthesizedOutput remains as-is; applyFinalizationGate's
        // TASK521 guard will see isDelivered=true and suppress the downgrade.
        console.warn(
          `[ADES-DELIVERY-GATE][FIX-C] Session ${sessionId}: TASK521-frozen payload — ` +
          `skipping body wipe for non-safety-critical withhold (deliveryState=${_deliveryStateFG}, reason=${rejectionDetail}). ` +
          `Metadata-only annotation; TASK521 guard will suppress status downgrade.`,
        );
        await storage.updateSessionAdaptiveIntelligence(sessionId, {
          adesPostDeliveryWithholdAttempted: true,
          adesPostDeliveryWithholdReason: rejectionDetail,
          adesPostDeliveryWithholdAt: new Date().toISOString(),
          adesPostDeliveryFrozenPayloadPreserved: true,
        });
      } else {
        // Not frozen (first delivery pass) or safety-critical: full wipe required.
        // Task #1376 Fix-C — use the transactional atomic writer to prevent partial
        // state: synthesized_output + adaptive_intelligence are written in a single
        // db.transaction, making impossible states (a)/(b)/(c) structurally excluded.
        // Task #1376 Fix-C (sub-fix 1): Use deriveSafetyCriticalWipePatchFields as
        // the single source of truth for safety-critical extension fields (same
        // function exercised by the integration contract tests). This ensures the
        // production code and the regression tests can never diverge.
        const atomicPatch: Record<string, unknown> = {
          publicDecisionOutput: null,
          deliveryGateRejected: true,
          deliveryGateRejectedAt: new Date().toISOString(),
          withheldOutputSource: withheldArtifact.source,
          ...(deriveSafetyCriticalWipePatchFields(_freezeGuard, rejectionDetail) ?? {}),
        };
        await storage.updateSessionWithholdTransactional(sessionId, withheldArtifact.content, atomicPatch);
        console.log(
          `[ADES-DELIVERY-GATE] Session ${sessionId}: truth-integrity gate withheld — ` +
          `committed withheld message; cleared all candidate outputs atomically ` +
          `(source: ${withheldArtifact.source}, reason: ${rejectionDetail})`,
        );
      }

      // Canonical mapping: finalStatus='degraded' + outputStatus='withheld'
      // maps via terminalStateFromFinalStatus's special rule to
      // DEGRADED_DECISION with publicationState='withheld' — matching
      // the artifact actually delivered (the withhold message).
      const withheldResult: FinalizationResult = {
        finalStatus: "degraded",
        outputStatus: "withheld",
        failureReason: deliveryGateFailReason,
        details: {
          completedPhases,
          requiredPhases,
          hasPublicDecisionOutput: false,
          hasSynthesizedOutput: true,
          hasStandardOutput: false,
          validationPassed: false,
          timedOutPhases,
          stuckRunningPhases,
          degradedSubsystems,
          evidenceAlignmentPassed,
          epistemicGroundingPassed,
          trustInputs,
          executionCoverage,
          certificationForbiddenReasons: [deliveryGateFailReason],
          forcedDegradedReasons: [deliveryGateFailReason],
        },
      };
      if (legacyTerminalWriteShouldBypass()) {
        try {
          await persistCanonicalTerminalState(
            sessionId,
            session.status,
            withheldResult.finalStatus,
            withheldResult.outputStatus,
          );
        } catch (e) {
          throw new Error(
            `V2 chokepoint dispatch failed under TERMINAL_OUTCOME_V2=true at finalization-gate withhold path (sessionId=${sessionId}): ${(e as Error).message}`,
          );
        }
        await storage.updateSessionAdaptiveIntelligence(sessionId, {
          certificationForbiddenReasons: [deliveryGateFailReason],
          forcedDegradedReasons: [deliveryGateFailReason],
        });
        return withheldResult;
      }
      await legacyWriteFinalizationStatusColumns(sessionId, withheldResult.finalStatus, withheldResult.outputStatus, withheldResult.failureReason);
      await storage.updateSessionAdaptiveIntelligence(sessionId, {
        certificationForbiddenReasons: [deliveryGateFailReason],
        forcedDegradedReasons: [deliveryGateFailReason],
      });
      try {
        await persistCanonicalTerminalState(
          sessionId,
          session.status,
          withheldResult.finalStatus,
          withheldResult.outputStatus,
        );
      } catch (e) {
        console.warn(`[GOVERNANCE-CONTRACT] Session ${sessionId}: terminal-state stamp failed (withhold path) — ${(e as Error).message}`);
      }
      return withheldResult;
    }

    // Path B — wrapper approved a body. Persist it as the canonical
    // output. When the gate selected a different body than the
    // pre-gate `primaryCandidate` (i.e. the fallback won, or the
    // recovery slot was reranked), clear publicDecisionOutput so
    // downstream rendering reads the persisted synthesizedOutput
    // exclusively. This matches the prior "fallback-wins normalization"
    // behaviour without re-implementing the source ladder here.
    const selectedContent = bodySelection.selectedArtifact.content;
    await storage.updateSessionSynthesizedOutput(sessionId, selectedContent);
    if (primaryCandidate !== selectedContent) {
      await storage.updateSessionAdaptiveIntelligence(sessionId, {
        publicDecisionOutput: null,
        hierarchySelectedSource: bodySelection.selectedArtifact.source,
      });
      console.log(
        `[ADES-DELIVERY-GATE] Session ${sessionId}: truth-integrity gate selected non-primary body — ` +
        `persisted gate-chosen artifact (source: ${bodySelection.selectedArtifact.source}, ` +
        `gateChosenSource: ${bodySelection.gateMetadata.chosenSource}); cleared publicDecisionOutput`,
      );
    } else {
      console.log(
        `[ADES-DELIVERY-GATE] Session ${sessionId}: truth-integrity gate approved primary body — ` +
        `persisted as canonical output (source: ${bodySelection.selectedArtifact.source}, ` +
        `gateChosenSource: ${bodySelection.gateMetadata.chosenSource})`,
      );
    }
  }

  // finalOutputText is always derived from the hierarchy-selected canonical output (synthesizedOutput)
  // after delivery gate normalization. It MUST NOT be derived from raw pre-gate field priority.
  // Re-fetch the updated synthesizedOutput, or fall back to pre-gate values if gate was skipped.
  //
  // Task #1216 (Block legacy fallback chain so old answers can never re-publish
  // baselines): the trailing `|| standardOutputText` rung — which would have
  // resurrected `session.standardOutput` (raw baseline) into the published
  // answer's downstream validation surface when both the validated public
  // decision and synthesized outputs were absent — has been removed. The
  // tail behaviour is now: post-gate canonical synth → pre-gate validated
  // public decision → pre-gate synth → empty string. Baseline is
  // comparison-only and may never substitute for the answer here.
  // Task #1218: the wrapper above now runs UNCONDITIONALLY and the
  // withhold path early-returns, so reaching this line means the gate
  // approved a body and the wrapper persisted it as synthesizedOutput.
  // Re-fetch the post-write value (it is the gate-chosen content,
  // which may differ from `synthesizedOutputText` when the gate picked
  // the recovery slot or a re-ranked candidate) for downstream
  // reasoning. The legacy predicate guard
  // (`candidateArtifacts.length > 0` / `primaryCandidate || fallbackCandidate`)
  // is no longer needed because the wrapper has already absorbed the
  // null/empty-pair case via withhold + early-return.
  const postGateSynthesized = (await storage.getSession(sessionId))?.synthesizedOutput || "";
  const finalOutputText = postGateSynthesized || publicDecisionOutputText || synthesizedOutputText || "";


  // Task #601: Ethics answer contract enforcement — runs only for decision_ethics_tradeoff sessions.
  // Validates 6-section order + quality flags. Failure blocks certification, forces degraded.
  // Task #1289 parity: prefer lockedRouteFamily (governor-locked family) over the legacy
  // session.routeProfile which can carry "decision_ethics_tradeoff" even after the governor
  // reclassified the session as personal_advisory_reflection. Using the stale routeProfile
  // here would apply the 6-section ethics contract to personal_advisory_reflection output,
  // causing spurious forceDegraded and blocking advisory delivery.
  const sessionRouteProfile = session.routeProfile as string | undefined;
  const _finGateLockedFamily = (ai.lockedRouteFamily as string | null) ?? null;
  const isEthicsRoute = (_finGateLockedFamily ?? sessionRouteProfile) === "decision_ethics_tradeoff";
  if (isEthicsRoute && finalOutputText.length > 50) {
    const ethicsContract = validateEthicsAnswerContract(finalOutputText);
    if (!ethicsContract.valid) {
      const reasonParts: string[] = [];
      if (ethicsContract.sectionsMissing.length > 0) {
        reasonParts.push(`missing sections: ${ethicsContract.sectionsMissing.join(", ")}`);
      }
      if (ethicsContract.orderViolations.length > 0) {
        reasonParts.push(`order violations: ${ethicsContract.orderViolations.join("; ")}`);
      }
      if (ethicsContract.qualityFlags.length > 0) {
        reasonParts.push(`quality flags: ${ethicsContract.qualityFlags.join(", ")}`);
      }
      const ethicsFailReason = `Ethics answer contract failed — ${reasonParts.join(" | ")}`;
      certForbidden.forbidden = true;
      certForbidden.reasons.push(ethicsFailReason);
      forceDegraded.force = true;
      forceDegraded.reasons.push(ethicsFailReason);
    }

    // Task #607: Numeric sufficiency enforcement via ethics-quality-gate.
    // runEthicsQualityGate is the second-layer contract check (numeric thresholds only);
    // the first-layer structural check is done by validateEthicsAnswerContract above.
    const sessionInput = (ai.userInput as string | undefined) || "";
    const ethicsQGResult = runEthicsQualityGate(finalOutputText, sessionInput);
    if (ethicsQGResult.answerQuality === "fail") {
      const numericFailReason = `Ethics numeric sufficiency check failed — ${ethicsQGResult.autoFailViolations.slice(0, 3).join("; ")}`;
      certForbidden.forbidden = true;
      certForbidden.reasons.push(numericFailReason);
      if (!forceDegraded.force) {
        forceDegraded.force = true;
        forceDegraded.reasons.push(numericFailReason);
      }
    }
  }

  // Task #1968: personal_advisory_reflection sessions deliver advisory-only output by design.
  // These are personal, emotional, or grief-processing prompts — "certified" is not an
  // appropriate publication state for supportive guidance that cannot be externally verified.
  //
  // Key: _finGateLockedFamily is derived from ai.lockedRouteFamily, which is ONLY written for
  // explicitly governor-classified decision-route sessions. Personal/advisory routes (grief,
  // relationship, emotional) do NOT set lockedRouteFamily — it stays null.
  //
  // IMPORTANT: For personal_advisory_reflection sessions, session.routeProfile = "analysis"
  // (NOT "personal_advisory_reflection"). The route family identity lives in session.routeFamily
  // (DB column route_family). Using sessionRouteProfile as the fallback caused the cert block to
  // never fire for grief/advisory sessions — their routeProfile is "analysis", not the family name.
  // Fix: use session.routeFamily as the fallback, which correctly stores "personal_advisory_reflection"
  // for grief/advisory sessions.
  const _sessionRouteFamily = (session.routeFamily as string | null) ?? null;
  const _effectiveRouteFamily = _finGateLockedFamily ?? _sessionRouteFamily ?? null;
  if (_effectiveRouteFamily === "personal_advisory_reflection") {
    if (!certForbidden.forbidden) {
      certForbidden.forbidden = true;
      certForbidden.reasons.push("personal_advisory_reflection: route delivers advisory-only output");
    }
  }

  // Task #607: ADES diagnostic leak check — blocks certification if internal enforcement
  // state strings appear in the output. Applied to all sessions regardless of route.
  if (finalOutputText.length > 0) {
    const adesLeakCheck = checkAdesDiagnosticLeak(finalOutputText);
    if (adesLeakCheck.hasLeak) {
      const adesLeakReason = `ADES diagnostic leak detected in final output — delivery blocked (${adesLeakCheck.leakedPatterns.slice(0, 3).join(", ")})`;
      certForbidden.forbidden = true;
      certForbidden.reasons.push(adesLeakReason);
      forceDegraded.force = true;
      forceDegraded.reasons.push(adesLeakReason);
    }
  }

  // Task #601: End-of-run contamination summary audit event.
  // Derive contamination counts from skip records (domain_hard_exclusion reason) and
  // executed phases that were stamped as "suppressed" routeCompatibility (leak guard).
  // This is the authoritative per-run contamination accounting event.
  const domainHardExclusionSkips = skipRecords.filter(r => r.reason === "domain_hard_exclusion");
  const leakedContaminationPhases: string[] = []; // phases that were suppressed at runtime despite hard exclusion
  // Check audit logs for route_contamination_blocked events to detect runtime leaks
  storage.getAuditLogs(sessionId).then((auditLogs: AuditLog[]) => {
    const runtimeBlocked = auditLogs
      .filter((log: AuditLog) => log.action === "route_contamination_blocked")
      .map((log: AuditLog) => log.details?.phaseId)
      .filter((phaseId): phaseId is string => typeof phaseId === "string" && phaseId.length > 0);
    const preflightBlocked = domainHardExclusionSkips.map(r => r.phaseId);
    const attemptedContamination = [...new Set([...runtimeBlocked, ...preflightBlocked])];
    const sessionDomainFamily = (ai.domainFamily as string | null) || null;
    if (attemptedContamination.length > 0 || sessionDomainFamily) {
      // Task #607: Include route audit metadata (classifier trace + contamination summary) in event.
      // Use synchronous in-memory access (no await needed — route-audit-logger uses Map lookup).
      let routeAdminTrace: Record<string, unknown> | null = null;
      try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const routeAuditLogger = require("./route-audit-logger");
        routeAdminTrace = routeAuditLogger.buildAdminTraceRouteMetadata(sessionId);
      } catch (_e) { /* non-fatal */ }

      storage.createAuditLog({
        sessionId,
        action: "route_contamination_summary",
        details: {
          stage: "end_of_run",
          domainFamily: sessionDomainFamily,
          preflightBlockedPhases: preflightBlocked,
          runtimeBlockedPhases: runtimeBlocked,
          attemptedContaminationPhases: attemptedContamination,
          attemptedContaminationCount: attemptedContamination.length,
          leakedCount: leakedContaminationPhases.length,
          leakedPhases: leakedContaminationPhases,
          totalExecutedPhases: executedPhaseIds.length,
          phaseRoute,
          routeAdminTrace,
        },
      }).catch((e: unknown) => console.warn(
        `[CONTAMINATION] session=${sessionId}: route_contamination_summary audit write failed:`,
        e instanceof Error ? e.message : String(e),
      ));
    }
  }).catch((e: unknown) => console.warn(
    `[CONTAMINATION] session=${sessionId}: contamination audit log fetch/write block failed:`,
    e instanceof Error ? e.message : String(e),
  ));

  const isDecisionSession = resolveCanonicalRouteAuthority({
    lockedRouteFamily: ai.lockedRouteFamily as string | null | undefined,
    isDecisionSession: ai.isDecisionSession === true,
    sessionId,
    executionPlan: (ai.executionPlan ?? null) as import("./types").SessionExecutionPlan | null,
  }).isDecisionRoute;
  const hasFullDeliverableOutput = isDecisionSession ? hasPublicDecisionOutput : (hasSynthesizedOutput || hasStandardOutput);
  const hasFallbackOutput = hasSynthesizedOutput || hasStandardOutput;

  let outputStatus: OutputStatus;
  let finalStatus: FinalStatus;
  let failureReason: string | null = null;

  if (session.status === "failed") {
    outputStatus = "failed";
    finalStatus = "failed";
    failureReason = session.standardError || `Session failed. ${completedPhases}/${requiredPhases} phases completed.`;
  } else if (timedOutPhases.length > 0 && !hasFullDeliverableOutput && !hasFallbackOutput) {
    outputStatus = "failed";
    finalStatus = "failed";
    failureReason = `${timedOutPhases.length} phase(s) timed out: ${timedOutPhases.join(", ")}. No output was produced.`;
  } else if (stuckRunningPhases.length > 0 && !hasFullDeliverableOutput && !hasFallbackOutput) {
    outputStatus = "failed";
    finalStatus = "failed";
    failureReason = `${stuckRunningPhases.length} phase(s) still stuck in running state: ${stuckRunningPhases.join(", ")}`;
  } else if (missingSkipRecordIds.length > 0) {
    outputStatus = "failed";
    finalStatus = "failed";
    failureReason = `Silent skip integrity violation: ${missingSkipRecordIds.length} phase(s) skipped without skip record (${missingRequiredSkipRecords.length} required, ${missingSkipRecordIds.length - missingRequiredSkipRecords.length} optional): ${missingSkipRecordIds.join(", ")}`;
  } else if (hasFullDeliverableOutput && validationPassed === false) {
    outputStatus = "degraded";
    finalStatus = "degraded";
    failureReason = "Output was generated but failed validation checks";
  } else if (hasFullDeliverableOutput) {
    // Task #1932 Fix A: Replace the raw phase-count comparison with a skip-aware check.
    // The prior check (completedPhases < requiredPhases) fired for ANY session where
    // content-aware phase skipping was used — even when every skipped phase had a proper
    // skip record. This was systematically penalizing correct, intentional phase skipping.
    // We only reach this branch when missingSkipRecordIds.length === 0 (the hard-fail
    // branch above catches missing records). So the raw count is always a false positive
    // here: use the skip-aware unaccounted gap count instead, which is always 0 when
    // all skips are properly recorded.
    const unaccountedPhaseGaps = missingSkipRecordIds.length;
    // Task #2820: phases with status="degraded" (e.g. phase_9b ECRE timeout) ran
    // but with a sub-process failure. They count as executed for coverage/skip-detection
    // (passedPhases filter above), but they are explicitly NOT pristine — a session with
    // any degraded phase execution must never be certified. Derive from the raw phaseExecs
    // array, not from passedPhases, so the distinction is preserved.
    const degradedPhaseExecIds = phaseExecs
      .filter(pe => pe.status === "degraded")
      .map(pe => pe.phaseId);
    // Task #2839 — ECRE degradation tombstone. If phase_9b ever exited with a
    // degraded ECRE result (timeout, abort, unavailable) during any earlier
    // execution of this session, the phase-controller stamps hadEcreDegradation=true
    // on adaptiveIntelligence. This flag survives a retry: if the session resumed
    // and phase_9b re-ran successfully (setting its phaseExecution row to "passed"),
    // the degradedPhaseExecIds filter above would no longer catch it. Reading
    // hadEcreDegradation here ensures a prior ECRE degradation can never be
    // silently forgiven by a lucky successful re-run.
    //
    // Decision (Task #2839): a successful re-run of phase_9b does NOT clear the
    // prior degradation. Earlier phases downstream of phase_9b may have operated
    // on incomplete ECRE data; a second passing run cannot retroactively validate
    // those outputs. The tombstone is permanent for the lifetime of the session.
    const hadEcreDegradationTombstone = ai.hadEcreDegradation === true;
    // Task #2229 (WS2 — "Certified Means What Was Checked"): degrade when
    // epistemicGroundingPassed === false regardless of route type. The previous
    // isEmpiricalPrompt guard was added to avoid blocking advisory routes where
    // grounding is structurally inappropriate — but those routes set
    // epistemicGroundingPassed to null (gate never ran), not false. A false
    // value means the gate explicitly ran and failed, making the "certified"
    // label dishonest for any route. If the gate was inappropriate for the
    // route it should not have run; if it ran and failed, certification must
    // be withheld.
    const structuralDegraded = degradedSubsystems.length > 0 ||
      degradedPhaseExecIds.length > 0 ||
      hadEcreDegradationTombstone ||
      ai.partialCollectiveSynthesis === true ||
      evidenceAlignmentPassed === false ||
      epistemicGroundingPassed === false ||
      (unaccountedPhaseGaps > 0 && requiredPhases > 0) ||
      enforcementGateFailures.length > 0;

    if (certForbidden.forbidden) {
      outputStatus = "degraded";
      finalStatus = "degraded";
      failureReason = `Certification forbidden: ${certForbidden.reasons.join("; ")}`;

      // Task #1997: Emit structured audit record when false-authority signal blocks certification.
      if (certForbidden.reasons.includes("accepted_unverified_claim_as_fact")) {
        logSessionEvent(sessionId, "certification_blocked_false_authority", {
          acceptedUnverifiedClaim: true,
          materiality: true,
          certificationBlockedReason: "accepted_unverified_claim_as_fact",
          allForbiddenReasons: certForbidden.reasons,
        }).catch((err: unknown) => console.warn(
          `[FINALIZATION-GATE] Session ${sessionId}: Failed to log false-authority cert block:`,
          err instanceof Error ? err.message : String(err),
        ));
      }
    } else if (forceDegraded.force) {
      outputStatus = "degraded";
      finalStatus = "degraded";
      failureReason = `Trust-state forced degraded: ${forceDegraded.reasons.join("; ")}`;
    } else if (structuralDegraded) {
      outputStatus = "degraded";
      finalStatus = "degraded";
      const reasons: string[] = [];
      if (unaccountedPhaseGaps > 0 && requiredPhases > 0) {
        reasons.push(`${unaccountedPhaseGaps} phase(s) skipped without skip record (${completedPhases}/${requiredPhases} phases passed)`);
      }
      if (degradedPhaseExecIds.length > 0) {
        reasons.push(`Phase execution(s) degraded (sub-process failure, e.g. ECRE timeout): ${degradedPhaseExecIds.join(", ")}`);
      }
      if (hadEcreDegradationTombstone && degradedPhaseExecIds.length === 0) {
        // degradedPhaseExecIds is empty (phase_9b re-ran and passed on retry), but
        // the hadEcreDegradation tombstone confirms a prior degraded run occurred.
        // Surface this explicitly so the audit trail explains why certification was withheld.
        // Note: the tombstone is set for any degraded ECRE exit (timeout, abort, or
        // unavailable) — the message is intentionally source-neutral.
        reasons.push("Prior ECRE degradation tombstoned (hadEcreDegradation=true): phase_9b experienced a degraded ECRE run on an earlier execution; a subsequent successful re-run does not forgive prior incomplete conflict detection");
      }
      if (degradedSubsystems.length > 0) {
        reasons.push(`Degraded subsystems: ${degradedSubsystems.join(", ")}`);
      }
      if (evidenceAlignmentPassed === false) {
        reasons.push("Evidence alignment check failed");
      }
      if (epistemicGroundingPassed === false) {
        const groundingResult = (epistemicGrounding as Record<string, unknown> | undefined);
        const groundingGateResult = groundingResult?.groundingGateResult as { verdict?: string; blockers?: string[] } | undefined;
        const groundingVerdict = groundingGateResult?.verdict || "unknown";
        const groundingBlockers = groundingGateResult?.blockers || [];
        // Task #2229 (WS2): removed isEmpiricalPrompt guard — grounding failure
        // degrades regardless of route type. Routes where grounding is
        // structurally inappropriate return null (not false), so false reliably
        // means the gate ran and failed.
        reasons.push(`Epistemic grounding gate failed (verdict: ${groundingVerdict}${groundingBlockers.length > 0 ? `, blockers: ${groundingBlockers.slice(0, 2).join("; ").slice(0, 150)}` : ""}${isEmpiricalPrompt ? ", empirical prompt" : ""})`);
      }
      if (missingSkipRecordIds.length > 0) {
        reasons.push(`Phases skipped without skip record (${missingSkipRecordIds.length} total, ${missingRequiredSkipRecords.length} required): ${missingSkipRecordIds.join(", ")}`);
      }
      if (enforcementGateFailures.length > 0) {
        reasons.push(`Enforcement gate failures: ${enforcementGateFailures.join(", ")}`);
      }
      failureReason = reasons.join("; ");
    } else {
      // Task #602: fix outputStatus vocabulary bug — "certified" belongs to certificationStatus,
      // not to the delivery state. "delivered" means the answer was produced and rendered.
      // Backward-compat: downstream consumers that previously checked outputStatus === "certified"
      // must treat "delivered" identically — use normalizeOutputStatus() adapter below.
      outputStatus = "delivered";
      finalStatus = "certified";
    }
  } else if (hasSynthesizedOutput && completedPhases > 0) {
    outputStatus = "degraded";
    finalStatus = "degraded";
    failureReason = `Synthesized output available but public decision output missing. ${completedPhases}/${requiredPhases} phases completed.`;
  } else if (hasStandardOutput && completedPhases > 0) {
    outputStatus = "degraded";
    finalStatus = "degraded";
    failureReason = `Standard output available but protocol output missing. ${completedPhases}/${requiredPhases} phases completed.`;
  } else {
    outputStatus = "failed";
    finalStatus = "failed";
    failureReason = `No deliverable output produced. ${completedPhases}/${requiredPhases} phases completed.`;
  }

  const details = {
    completedPhases,
    requiredPhases,
    hasPublicDecisionOutput,
    hasSynthesizedOutput,
    hasStandardOutput,
    validationPassed,
    timedOutPhases,
    stuckRunningPhases,
    degradedSubsystems,
    evidenceAlignmentPassed,
    epistemicGroundingPassed,
    trustInputs,
    executionCoverage,
    certificationForbiddenReasons: certForbidden.reasons,
    forcedDegradedReasons: forceDegraded.reasons,
  };

  console.log(`[FINALIZATION-GATE] Session ${sessionId}: finalStatus=${finalStatus}, outputStatus=${outputStatus}, ` +
    `completed=${completedPhases}/${requiredPhases}, hasPublicDecision=${hasPublicDecisionOutput}, ` +
    `hasSynthesized=${hasSynthesizedOutput}, hasStandard=${hasStandardOutput}, ` +
    `validation=${validationPassed}, timedOut=[${timedOutPhases.join(",")}], ` +
    `stuck=[${stuckRunningPhases.join(",")}], degraded=[${degradedSubsystems.join(",")}], ` +
    `evidenceAlignment=${evidenceAlignmentPassed}, epistemicGrounding=${epistemicGroundingPassed}(empirical=${isEmpiricalPrompt}), ` +
    `enforcementCoverage=${executionCoverage.enforcement_coverage_ratio.toFixed(2)}, ` +
    `certForbidden=${certForbidden.forbidden}, forceDegraded=${forceDegraded.force}, ` +
    `reason=${failureReason || "none"}`);

  return { finalStatus, outputStatus, failureReason, details };
}

export interface ApplyFinalizationGateOptions {
  trigger?: "foreground" | "watchdog" | "sweeper";
  allowModelRecovery?: boolean;
  /** Task #2364: The route_execution_generation captured before synthesis began.
   *  Threaded to persistTerminalOutcome to fence stale terminal writes after a
   *  mid-session hard-restart reroute. Omit (undefined) for watchdog/sweeper callers
   *  that do not have a captured generation. */
  capturedGeneration?: number;
}

export async function applyFinalizationGate(
  sessionId: number,
  options: ApplyFinalizationGateOptions = {},
): Promise<FinalizationResult> {
  const session = await storage.getSession(sessionId);
  const existingOutputStatus = session?.outputStatus;
  const existingFinalStatus = session?.finalStatus;

  // Task #521: If the session has been delivered (deliveryState set by delivery gate),
  // the finalization gate must not suppress or downgrade the delivered answer.
  // It can still write metadata (coverage, trust, certification reasons) but must not
  // set outputStatus to "failed" or "degraded" for non-structural reasons.
  const sessionAI = (session?.adaptiveIntelligence as AdaptiveIntelligenceShape) ?? {};
  const deliveryState = sessionAI.deliveryState as string | undefined;
  const isDelivered = deliveryState === "delivered" || deliveryState === "post_processing"
    || deliveryState === "complete" || deliveryState === "complete_with_warnings";

  // Task #2364: Capture generation at applyFinalizationGate entry.
  // Use caller-supplied capturedGeneration when available (foreground paths supply it);
  // fall back to the session column value for watchdog/sweeper callers. Any route
  // increment that occurs DURING this function's processing will be caught by the
  // generation fence inside persistTerminalOutcome.
  const _fgCapturedGeneration: number =
    typeof options.capturedGeneration === "number"
      ? options.capturedGeneration
      : (typeof (session as unknown as Record<string, unknown>).routeExecutionGeneration === "number"
          ? (session as unknown as Record<string, unknown>).routeExecutionGeneration as number
          : 0);

  // Task #2364: Finalization gate entry claim fence.
  // Check generation before acquiring the terminal-state lock so a rerouted
  // session never reaches computeFinalizationGate or persistTerminalOutcome.
  // When capturedGeneration is undefined (watchdog/sweeper paths) this is a
  // no-op — the downstream persistTerminalOutcome fence handles those paths.
  if (options.capturedGeneration !== undefined) {
    const _fgEntryGenCurrent = await storage.checkRouteExecutionGeneration(
      sessionId, _fgCapturedGeneration,
    ).catch(() => false);
    if (!_fgEntryGenCurrent) {
      void storage.createAuditLog({
        sessionId,
        action: "stale_generation_result_discarded",
        details: {
          capturedGeneration: _fgCapturedGeneration,
          path: "finalization_gate_entry",
          reason: "route_execution_generation_mismatch",
        },
      }).catch(() => {});
      console.warn(
        `[REGEN] Session ${sessionId}: applyFinalizationGate skipped — ` +
        `capturedGeneration=${_fgCapturedGeneration} no longer current (route was rerouted)`,
      );
      return {
        finalStatus: (existingFinalStatus as FinalStatus) ?? "failed",
        outputStatus: (existingOutputStatus as OutputStatus) ?? "failed",
        failureReason: "stale_generation_rerouted",
        details: {
          completedPhases: 0,
          requiredPhases: 0,
          hasPublicDecisionOutput: false,
          hasSynthesizedOutput: !!session?.synthesizedOutput,
          hasStandardOutput: !!session?.standardOutput,
          validationPassed: null,
          timedOutPhases: [],
          stuckRunningPhases: [],
          degradedSubsystems: [],
          evidenceAlignmentPassed: null,
          epistemicGroundingPassed: null,
          trustInputs: null,
          executionCoverage: null,
          certificationForbiddenReasons: [],
          forcedDegradedReasons: [],
        },
      };
    }
  }

  // Task #2445 — terminalization eligibility: synthesis-in-progress guard (I-2).
  // Defense-in-depth complement to the phase-controller barrier (primary fix).
  // Only checks synthesis state here; unsettled phases (I-1) are the
  // phase-controller barrier's responsibility and are not detectable from AI alone.
  {
    const _fgRawSynthStatus = sessionAI.synthesisStatus as string | undefined;
    if (_fgRawSynthStatus === "scheduled" || _fgRawSynthStatus === "running") {
      const _fgSynthState: SynthesisState = _fgRawSynthStatus;
      const _fgEligResult = evaluateTerminalizationEligibility({
        sessionId,
        reachablePlannedPhaseIds: [],
        terminalPhaseIds: [],
        unsettledPhaseIds: [],
        canonicalEligibleArtifactIds: [],
        rejectedArtifacts: [],
        synthesisRequired: true,
        synthesisState: _fgSynthState,
        providerExhausted: sessionAI.primaryProviderUnavailable === true,
        userCancelled: sessionAI.userCancelled === true,
        hardSafetyBlocked:
          sessionAI.hardSafetyBlock === true ||
          sessionAI.safetyHardBlock === true,
      });
      if (!_fgEligResult.eligible) {
        console.error(
          JSON.stringify({
            event: "terminalization_evidence_incomplete",
            site: "applyFinalizationGate",
            sessionId,
            action: _fgEligResult.action,
            reason: _fgEligResult.reason,
            synthesisStatus: _fgRawSynthStatus,
          }),
        );
        throw new Error(
          `terminalization_evidence_incomplete [applyFinalizationGate]: ` +
          `session=${sessionId} action=${_fgEligResult.action} reason=${_fgEligResult.reason}`,
        );
      }
    }
  }

  // Task #614: finalPublicAnswerSource === "withhold_message" is authoritative.
  // If the v2 resolver determined the answer must be withheld, honor that regardless
  // of what computeFinalizationGate returns. This prevents a "delivered" outputStatus
  // from overriding a resolver-withheld session on subsequent finalization-gate runs.
  const finalPublicAnswerSource = _readV2FinalAnswerSource(sessionAI as unknown as Record<string, unknown>) ?? undefined;
  const resolverForcedWithhold = finalPublicAnswerSource === "withhold_message";

  // Task #1398 Step 3: Safety net — if the resolver forced withhold AND the session's
  // synthesisFailureClass is exactly "sentence_count_advisory_degradation" (the explicit
  // token set by the Step 2 graceful-degradation path in final-answer-synthesizer), AND
  // the synthesized output is substantive (>800 chars) AND contains all required canonical
  // sections, clear the forced-withhold flag so the session routes to advisory instead of
  // the 371-char canned withhold envelope.
  //
  // Three-part guard (all must be true to override):
  //   1. Exact token match: synthesisFailureClass === "sentence_count_advisory_degradation"
  //      (not heuristic substring matching — all other failure classes leave withhold intact)
  //   2. Substantive output: synthesizedText.length > 800
  //   3. Required sections present: all four canonical headings found in synthesized text,
  //      proving the output is genuine structured content (not just a long unformatted blob)
  //
  // This is a defense-in-depth measure; Step 2 in final-answer-synthesizer should already
  // prevent qualityPass=false for sentence-count-only near-miss-rich failures before they
  // reach here. hasAllRequiredSections is imported from synthesis-quality-utils.
  let resolverForcedWithholdEffective = resolverForcedWithhold;
  if (resolverForcedWithhold) {
    const synthesizedText = (session?.synthesizedOutput ?? "").trim();
    const synthFailureClass = (sessionAI.synthesisFailureClass as string | undefined) ?? "";
    const isAdvisoryDegradation =
      synthFailureClass === "sentence_count_advisory_degradation" ||
      synthFailureClass === "bullet_count_advisory_degradation";
    const hasSections = hasAllRequiredSections(synthesizedText);
    if (isAdvisoryDegradation && synthesizedText.length > 800 && hasSections) {
      console.warn(
        `[FINALIZATION-GATE][WITHHOLD-OVERRIDE] Session ${sessionId}: withhold_message set but synthesisFailureClass=${synthFailureClass} with substantive output (${synthesizedText.length} chars, all required sections present) — routing to advisory instead of withhold envelope.`,
      );
      resolverForcedWithholdEffective = false;
    }
  }

  // Task #2313 / Task #2379: Single-writer terminal state enforcement.
  //
  // Task #2379 repair: Writer A (phase-controller → persistTerminalOutcome) now sets
  // terminalWriteClaimed=true (non-locking idempotency sentinel) instead of
  // terminalStateLocked=true. The canonical lock (terminalStateLocked=true) is
  // acquired EXCLUSIVELY by this gate (applyFinalizationGate → persistCanonicalTerminalState)
  // after all required gates have produced an adjudicated outcome, with
  // terminalLockAuthority: "canonical_finalization_gate".
  //
  // When terminalStateLocked=true is observed here, it means either:
  //   a) This gate already ran in a prior call (canonical_finalization_gate authority) — idempotent skip.
  //   b) Legacy session created before Task #2379: Writer A held the lock; honor it without
  //      re-adjudicating (terminalLockAuthority absent or "legacy_provisional_lock").
  //
  // Writer B is this function (applyFinalizationGate), called from gatedAtomicFinalize
  // in routes.ts after atomicFinalizeSession transitions the session to "completed".
  // When terminalStateLocked=true, do NOT call computeFinalizationGate —
  // computeFinalizationGate contains persistCanonicalTerminalState call sites
  // (ADES delivery-gate withhold path, hardlocked path) that would each trigger
  // governance_contract_lock_violation on an already-locked session.
  //
  // Contract on the early-return path:
  //   - ALL terminal writes (persistCanonicalTerminalState, legacyWriteFinalizationStatusColumns)
  //     are skipped — the lock holder's outcome stands.
  //   - finalization_gate_applied audit log IS written (observability preserved).
  //   - The returned FinalizationResult uses the session's existing final/output status
  //     so the caller's log line is accurate.
  //
  // Note: sessionAI was read at line 4013 above — no extra DB round-trip needed.
  if (sessionAI.terminalStateLocked === true) {
    const _lockAuthority = (sessionAI as Record<string, unknown>).terminalLockAuthority as string | null | undefined;
    const _cpaCompatibility =
      (sessionAI as Record<string, unknown>).canonicalPublicationCompatibility === "legacy_or_resumed_session" ||
      (sessionAI as Record<string, unknown>).cpaCompatibilityPath === "legacy_or_resumed_session";
    if (
      featureFlags.canonicalPublicationAuthorityV1 &&
      _lockAuthority !== "canonical_arbiter" &&
      !_cpaCompatibility
    ) {
      console.warn(
        `[FINALIZATION-GATE][CPA-V1] session=${sessionId}: ignoring pre-CPA terminal lock ` +
        `(authority=${String(_lockAuthority ?? "legacy_or_unknown")}) and proceeding to canonical arbitration.`,
      );
      await storage.createAuditLog({
        sessionId,
        action: "cpa_ignored_predecision_terminal_lock",
        details: {
          terminalLockAuthority: _lockAuthority ?? null,
          lockedTerminalState: (sessionAI.terminalState as string | null) ?? null,
          lockedPublicationState: ((sessionAI as Record<string, unknown>)["publicationState"] as string | null) ?? null,
        },
      }).catch((err: unknown) =>
        console.warn(
          `[FINALIZATION-GATE][CPA-V1] session=${sessionId}: cpa_ignored_predecision_terminal_lock audit failed:`,
          err instanceof Error ? err.message : String(err),
        ),
      );
    } else {
    console.info(
      `[FINALIZATION-GATE][TASK2313] session=${sessionId}: terminal state already locked ` +
      `(authority=${String(_lockAuthority ?? "legacy_or_unknown")}, ` +
      `terminalState=${String(sessionAI.terminalState ?? "unknown")}) — ` +
      `skipping computeFinalizationGate and all terminal writes; writing finalization_gate_applied for observability.`,
    );
    try {
      await storage.createAuditLog({
        sessionId,
        action: "finalization_gate_applied",
        details: {
          skippedDueToPreLock: true,
          lockedTerminalState: (sessionAI.terminalState as string | null) ?? null,
          lockedPublicationState: ((sessionAI as Record<string, unknown>)["publicationState"] as string | null) ?? null,
          reason: _lockAuthority === "canonical_finalization_gate"
            ? "canonical_finalization_gate_lock_idempotent"
            : "legacy_provisional_lock_or_unknown",
          terminalLockAuthority: _lockAuthority ?? null,
          existingFinalStatus: existingFinalStatus ?? null,
          existingOutputStatus: existingOutputStatus ?? null,
        },
      });
    } catch (_t2313AuditErr: unknown) {
      console.warn(
        `[FINALIZATION-GATE][TASK2313] session=${sessionId}: finalization_gate_applied audit write failed (non-fatal): ` +
        `${_t2313AuditErr instanceof Error ? _t2313AuditErr.message : String(_t2313AuditErr)}`,
      );
    }
    // Task #2833 — emit certificationDiagnostic for pre-locked sessions too.
    // computeFinalizationGate is never reached from this early-return branch, so
    // emitCertificationForbiddenDiagnostic (line 4839) is never called.
    // Reconstruct blockers from the sessionAI blob so diagnostics are emitted
    // for canonical_arbiter-locked sessions (the dominant completion path).
    {
      const _prelock_trustInputs = extractTrustInputsFromAI(sessionAI as unknown as Record<string, unknown>);
      const _prelock_lockedPubState = ((sessionAI as Record<string, unknown>)["publicationState"] as string | null) ?? null;
      const _prelock_forbidden = _prelock_lockedPubState !== "certified";
      const _prelock_blockers = buildCertificationForbiddenDiagnosticBlockers(_prelock_trustInputs, {
        fourLayerRunFailed: (sessionAI as Record<string, unknown>).fourLayerEnforcementFailed === true,
        // expoBlockCertification and falsePremiseMaterial are not computable without
        // the full computeFinalizationGate run; both default conservatively to false.
        expoBlockCertification: false,
        falsePremiseMaterial: false,
      });
      try {
        await emitCertificationForbiddenDiagnostic(sessionId, { forbidden: _prelock_forbidden }, _prelock_blockers);
      } catch (_prelock_certDiagErr: unknown) {
        console.warn(
          `[CERT-DIAG][PRE-LOCK] session=${sessionId}: diagnostic emission failed (non-fatal):`,
          _prelock_certDiagErr instanceof Error ? _prelock_certDiagErr.message : String(_prelock_certDiagErr),
        );
      }
    }
    const _t2313FinalStatus = (existingFinalStatus as FinalStatus | null | undefined) ?? "failed";
    const _t2313OutputStatus = (existingOutputStatus as OutputStatus | null | undefined) ?? "failed";
    return {
      finalStatus: _t2313FinalStatus,
      outputStatus: _t2313OutputStatus,
      failureReason: null,
      details: {
        completedPhases: 0,
        requiredPhases: 0,
        hasPublicDecisionOutput: false,
        hasSynthesizedOutput: !!session?.synthesizedOutput,
        hasStandardOutput: !!session?.standardOutput,
        validationPassed: null,
        timedOutPhases: [],
        stuckRunningPhases: [],
        degradedSubsystems: [],
        evidenceAlignmentPassed: null,
        epistemicGroundingPassed: null,
        trustInputs: null,
        executionCoverage: null,
        certificationForbiddenReasons: [],
        forcedDegradedReasons: [],
      },
    };
    }
  }

  if (session?.status === "hardlocked" || session?.status === "hardlocked_reviewable") {
    await storage.createAuditLog({
      sessionId,
      action: "finalization_gate_applied",
      details: {
        hardlockedTerminalStatePreserved: true,
        existingStatus: session.status,
        existingFinalStatus: existingFinalStatus ?? null,
        existingOutputStatus: existingOutputStatus ?? null,
      },
    }).catch((err: unknown) =>
      console.warn(
        `[FINALIZATION-GATE] Session ${sessionId}: hardlock preservation audit failed (non-fatal):`,
        err instanceof Error ? err.message : String(err),
      ),
    );
    return {
      finalStatus: "hardlocked",
      outputStatus: "hardlocked",
      failureReason: `Session hardlocked: ${session.standardError || "integrity violation"}`,
      details: {
        completedPhases: 0,
        requiredPhases: 0,
        hasPublicDecisionOutput: false,
        hasSynthesizedOutput: !!session?.synthesizedOutput,
        hasStandardOutput: !!session?.standardOutput,
        validationPassed: false,
        timedOutPhases: [],
        stuckRunningPhases: [],
        degradedSubsystems: ["hardlock"],
        evidenceAlignmentPassed: false,
        epistemicGroundingPassed: false,
        trustInputs: null,
        executionCoverage: null,
        certificationForbiddenReasons: ["hardlocked"],
        forcedDegradedReasons: [],
      },
    };
  }

  let _collectivePlanExecution: CollectivePlanExecutionSnapshot | null =
    readCollectivePlanExecutionSnapshot(sessionAI);
  let _collectiveAuditEvents: Array<{ action?: string | null; details?: unknown }> = [];
  const _collectivePlan = readCollectivePhasePlan(sessionAI);
  if (_collectivePlan) {
    const [phaseExecutions, auditEvents] = await Promise.all([
      storage.getPhaseExecutions(sessionId).catch(() => []),
      storage.getAuditLogs(sessionId, 5000).catch(() => []),
    ]);
    _collectiveAuditEvents = auditEvents;
    const priorFailureKind =
      _collectivePlanExecution?.status === "partial_infra_abort"
        ? "infra"
        : _collectivePlanExecution?.status === "partial_phase_failure"
          ? "phase"
          : null;
    _collectivePlanExecution = deriveCollectivePlanExecutionSnapshotFromRecords({
      plan: _collectivePlan,
      phaseExecutions,
      auditEvents,
      failureKind: priorFailureKind,
      source: "applyFinalizationGate",
      error: _collectivePlanExecution?.error ?? null,
    });
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      collectivePlanExecution: _collectivePlanExecution as unknown as Record<string, unknown>,
    });
    await storage.createAuditLog({
      sessionId,
      action: "collective_plan_finalization_reconciled",
      details: _collectivePlanExecution as unknown as Record<string, unknown>,
    }).catch(() => {});
  }

  // Reconcile a fully disposed collective ticket whose synthesis reached a
  // terminal failure but produced no public candidate.  This inference is
  // deliberately made at the canonical finalization boundary so watchdog and
  // foreground re-entry converge on the same one-way outcome.
  if (_collectivePlanExecution && _collectivePlanExecution.missingPhaseIds.length === 0) {
    const _fgPhaseExecutions = await storage.getPhaseExecutions(sessionId).catch(() => []);
    const _fgNoViable = inferNoViableCandidate({
      ai: sessionAI,
      sessionStatus: session?.status,
      synthesizedOutput: session?.synthesizedOutput,
      publicDecisionOutput: sessionAI.publicDecisionOutput,
      collectivePlanExecution: _collectivePlanExecution,
      phaseExecutions: _fgPhaseExecutions,
      auditEvents: _collectiveAuditEvents,
    });
    if (_fgNoViable.declared || _fgNoViable.inferred) {
      const _fgNoSynthesisStarted = _collectiveAuditEvents.some(
        (event) => event.action === "synthesis_not_started_no_viable_candidates",
      );
      const { terminalizeNoViableCandidate } = await import(
        "./no-viable-candidate-terminalizer"
      );
      await terminalizeNoViableCandidate({
        storage,
        sessionId,
        source: "finalization_gate_no_viable_candidate",
        userInput:
          ((session as unknown as Record<string, unknown> | null)?.originalInput as string | undefined) ??
          (sessionAI.userInput as string | undefined) ??
          "",
        detail: _fgNoViable.reason,
        synthesisDisposition: _fgNoSynthesisStarted
          ? "not_started_no_candidates"
          : "attempted_no_viable_candidate",
      });
      return {
        finalStatus: "failed",
        outputStatus: "withheld",
        failureReason: NO_VIABLE_PHASE_CANDIDATES,
        details: {
          completedPhases: _collectivePlanExecution.completedPhaseIds.length,
          requiredPhases: _collectivePlanExecution.plannedPhaseIds.length,
          hasPublicDecisionOutput: false,
          hasSynthesizedOutput: false,
          hasStandardOutput: !!session?.standardOutput,
          validationPassed: false,
          timedOutPhases: [],
          stuckRunningPhases: [],
          degradedSubsystems: ["no_viable_candidate"],
          evidenceAlignmentPassed: null,
          epistemicGroundingPassed: null,
          trustInputs: null,
          executionCoverage: null,
          certificationForbiddenReasons: [NO_VIABLE_PHASE_CANDIDATES],
          forcedDegradedReasons: [],
        },
      };
    }
  }

  if (featureFlags.canonicalPublicationAuthorityV1) {
    // [Fix 2] — When the newly synthesized body has not yet been flushed to
    // the session row, runCanonicalPublicationForSession's fresh getSession()
    // call sees no eligible candidates and throws terminalization_evidence_incomplete.
    // Supply the already-substantive, quality-approved in-memory body as an
    // advisory-only extra candidate so a canonical decision ID is created and
    // the full answer is persisted. semanticClass "substantive" → advisory (never
    // certified). Empty or below-300-char bodies are excluded so the original
    // failure path is preserved for empty or unsafe bodies.
    const _cpaInMemorySynth = ((session as Record<string, unknown> | null)?.synthesizedOutput ?? "") as string;
    const _cpaExtraCandidates: CandidateInventoryEntry[] =
      _cpaInMemorySynth.trim().length >= 300
        ? [{
            artifactId: "session:synthesizedOutput:finalization_gate_extra",
            source: "synthesized_output",
            body: _cpaInMemorySynth,
            bodyLength: _cpaInMemorySynth.trim().length,
            semanticClass: "substantive",  // maps to advisory in decideCanonicalPublication (not certified)
            deliveryEligible: true,
            exclusionReason: null,
            isSafetyCompatible: true,      // body passed applySynthesisCandidateContract + OCG gate
            provenance: { site: "computeFinalizationGate_cpa_v1_extra" },
          }]
        : [];
    // Task #2858 — hadEcreDegradation tombstone is enforced inside
    // runCanonicalPublicationForSession → decideCanonicalPublication Step 2.
    // When ai.hadEcreDegradation=true, buildTerminalDecisionEvidenceFromSession
    // propagates it into evidence.hadEcreDegradation, and the arbiter forces
    // publicationState to "advisory" regardless of candidate semanticClass.
    // This mirrors the structuralDegraded guard in computeFinalizationGate
    // (~line 5393) so neither legacy nor CPA paths can re-certify a session
    // whose phase_9b ECRE run was ever degraded.
    const { decision, persisted } = await runCanonicalPublicationForSession(storage, sessionId, {
      userInput:
        (session as unknown as Record<string, unknown> | null)?.originalInput as string | undefined ??
        (sessionAI.userInput as string | undefined) ??
        "",
      extraCandidates: _cpaExtraCandidates,
    });
    const cpaFinalStatus: FinalStatus =
      decision.publicationState === "certified" ? "certified"
      : decision.publicationState === "advisory" ? "degraded"
      : decision.publicationState === "failed" ? "failed"
      : "failed";
    const cpaOutputStatus: OutputStatus =
      decision.publicationState === "certified" ? "delivered"
      : decision.publicationState === "advisory" ? "degraded"
      : decision.publicationState === "withheld" ? "withheld"
      : "failed";
    const cpaResult: FinalizationResult = {
      finalStatus: cpaFinalStatus,
      outputStatus: cpaOutputStatus,
      failureReason: decision.publicationState === "failed" ? decision.reasonCode : null,
      details: {
        completedPhases: _collectivePlanExecution?.completedPhaseIds.length ?? 0,
        requiredPhases: _collectivePlanExecution?.plannedPhaseIds.length ?? 0,
        hasPublicDecisionOutput: typeof sessionAI.publicDecisionOutput === "string" && sessionAI.publicDecisionOutput.length > 0,
        hasSynthesizedOutput: !!session?.synthesizedOutput,
        hasStandardOutput: !!session?.standardOutput,
        validationPassed: decision.publicationState === "certified" ? true : null,
        timedOutPhases: [],
        stuckRunningPhases: [],
        degradedSubsystems: decision.publicationState === "advisory" ? ["canonical_publication_authority"] : [],
        evidenceAlignmentPassed: null,
        epistemicGroundingPassed: null,
        trustInputs: null,
        executionCoverage: _collectivePlanExecution
          ? {
              total_expected_phases: _collectivePlanExecution.plannedPhaseIds.length,
              executed_phase_ids: _collectivePlanExecution.completedPhaseIds,
              skipped_phase_ids: _collectivePlanExecution.missingPhaseIds,
              skipped_required_phase_ids: _collectivePlanExecution.missingPhaseIds,
              skipped_optional_phase_ids: _collectivePlanExecution.intentionallyOmittedPhaseIds,
              pre_route_skipped_phase_ids: _collectivePlanExecution.intentionallyOmittedPhaseIds,
              coverage_ratio: _collectivePlanExecution.completionRatio ?? 0,
              enforcement_coverage_ratio: _collectivePlanExecution.completionRatio ?? 0,
              skip_records: [],
              route_required_enforcement_skipped: _collectivePlanExecution.missingPhaseIds.length > 0,
              degraded_phase_ids: [],
            }
          : null,
        certificationForbiddenReasons: decision.publicationState === "certified"
          ? []
          : [
              decision.reasonCode,
              ...(_collectivePlanExecution && _collectivePlanExecution.status !== "complete"
                ? [`collective_plan_${_collectivePlanExecution.status}`]
                : []),
            ],
        forcedDegradedReasons: decision.publicationState === "advisory"
          ? [
              decision.reasonCode,
              ...(_collectivePlanExecution && _collectivePlanExecution.status !== "complete"
                ? [`collective_plan_${_collectivePlanExecution.status}`]
                : []),
            ]
          : [],
      },
    };
    await storage.createAuditLog({
      sessionId,
      action: "finalization_gate_applied",
      details: {
        cpaV1: true,
        canonicalPublicationDecisionId:
          (persisted as { canonicalPublicationDecisionId?: string }).canonicalPublicationDecisionId ?? null,
        publicationClass: decision.publicationClass,
        publicationState: decision.publicationState,
        reasonCode: decision.reasonCode,
        finalStatus: cpaResult.finalStatus,
        outputStatus: cpaResult.outputStatus,
        candidateCount: decision.evidence.candidateInventory.length,
        eligibleCount: decision.evidence.candidateInventory.filter((c) => c.deliveryEligible).length,
        verifiedPhaseCount: decision.evidence.verifiedPhaseArtifactIds.length,
        qgeArtifactCount: decision.evidence.quantitativeArtifactIds.length,
        collectivePlanExecutionStatus: decision.evidence.collectivePlanExecution?.status ?? null,
        collectivePlanPlannedCount: decision.evidence.collectivePlanExecution?.plannedPhaseIds.length ?? null,
        collectivePlanCompletedCount: decision.evidence.collectivePlanExecution?.completedPhaseIds.length ?? null,
        collectivePlanDegradedPhaseIds: decision.evidence.collectivePlanExecution?.degradedPhaseIds ?? null,
        collectivePlanMissingPhaseIds: decision.evidence.collectivePlanExecution?.missingPhaseIds ?? null,
        collectivePlanFailedPhaseIds: decision.evidence.collectivePlanExecution?.failedPhaseIds ?? null,
        collectivePlanRerunCount: decision.evidence.collectivePlanExecution?.rerunCount ?? null,
      },
    });
    return cpaResult;
  }

  const result = await computeFinalizationGate(sessionId, { allowModelRecovery: options.allowModelRecovery });

  // The no-viable helper above has already committed the canonical withheld
  // tuple and terminal lock. Do not send that session through the legacy
  // post-compute persistence path a second time: doing so can emit contradictory
  // failed-progress metadata or attempt a late rewrite against the immutable
  // knowledge-gap/withheld lock. Verify convergence from a fresh row, emit one
  // compatibility receipt, and return the computed summary unchanged.
  if (
    result.failureReason === NO_VIABLE_PHASE_CANDIDATES &&
    result.outputStatus === "withheld"
  ) {
    const _noViableTerminal = await storage.getSession(sessionId);
    const _noViableAi =
      (_noViableTerminal?.adaptiveIntelligence as Record<string, unknown> | null) ?? {};
    if (
      !_noViableTerminal ||
      _noViableTerminal.publicationState !== "withheld" ||
      _noViableTerminal.status === "in_progress" ||
      _noViableTerminal.status === "finalizing" ||
      _noViableAi.terminalStateLocked !== true
    ) {
      throw new Error(
        `[FINALIZATION-GATE] session=${sessionId}: no-viable terminalizer returned ` +
        `without a converged withheld lock (status=${String(_noViableTerminal?.status)} ` +
        `publicationState=${String(_noViableTerminal?.publicationState)} ` +
        `terminalStateLocked=${String(_noViableAi.terminalStateLocked)})`,
      );
    }
    await storage.createAuditLog({
      sessionId,
      action: "finalization_gate_no_viable_already_terminalized",
      details: {
        status: _noViableTerminal.status,
        publicationState: _noViableTerminal.publicationState,
        publicationReasonCode: _noViableTerminal.publicationReasonCode ?? null,
        canonicalPublicationDecisionId:
          typeof _noViableAi.canonicalPublicationDecisionId === "string"
            ? _noViableAi.canonicalPublicationDecisionId
            : null,
      },
    }).catch(() => {});
    return result;
  }

  // Task #2162 — Contested tradeoff detection.
  // A "contested tradeoff" session is one where the analysis produced a
  // deliverable output (advisory publication) but certification was blocked
  // by one or more quality signals — meaning different quality gates disagreed
  // on the output's trustworthiness. Contrast with a clean "advisory" session
  // (no cert-forbidden reasons; simply not enough signal to certify) and a
  // "withheld" session (output not deliverable at all).
  //
  // Detecting this condition enables operators to monitor sessions where the
  // analysis is useful but internally contested, and to surface them for
  // manual review or stricter quality thresholds.
  //
  // Implementation: fire-and-forget to adaptiveIntelligence. Non-fatal.
  const _isContestedTradeoff =
    result.finalStatus !== "failed" &&
    result.outputStatus !== "withheld" &&
    result.outputStatus !== "hardlocked" &&
    (result.details.certificationForbiddenReasons?.length ?? 0) > 0 &&
    (result.details.forcedDegradedReasons?.length ?? 0) > 0;
  if (_isContestedTradeoff) {
    console.info(
      `[FINALIZATION-GATE][CONTESTED-TRADEOFF] session=${sessionId} ` +
      `publication=${result.finalStatus} output=${result.outputStatus}: ` +
      `certForbidden=[${result.details.certificationForbiddenReasons?.join("; ")}] ` +
      `forcedDegraded=[${result.details.forcedDegradedReasons?.join("; ")}]`,
    );
    storage.updateSessionAdaptiveIntelligence(sessionId, {
      contestedTradeoffDetected: true,
      contestedTradeoffReasons: [
        ...(result.details.certificationForbiddenReasons ?? []),
        ...(result.details.forcedDegradedReasons ?? []),
      ],
    }).catch((e: unknown) => console.warn(
      `[FINALIZATION-GATE] session=${sessionId}: contested-tradeoff AI stamp failed (non-fatal):`,
      e instanceof Error ? e.message : String(e),
    ));
  }

  // Task #1376 Fix-C (sub-fix 2): Distinguish safety-critical post-delivery wipes from
  // the TASK521-frozen path. Both return outputStatus="withheld" from computeFinalizationGate,
  // but they require opposite handling:
  //   • TASK521-frozen (shouldSkipWipe=true): payload preserved; suppression must fire to
  //     restore delivered state.
  //   • Safety-critical wipe (shouldSkipWipe=false, isSafetyCriticalWithhold=true): payload
  //     wiped and deliveryState atomically set to "withheld_safety_critical"; suppression
  //     must NOT fire — the withheld state is authoritative.
  // We re-read the session AI only when necessary (isDelivered + withheld result) to check
  // the post-wipe deliveryState written atomically by updateSessionWithholdTransactional.
  let isSafetyCriticalWiped = false;
  if (isDelivered && result.outputStatus === "withheld") {
    const freshSession = await storage.getSession(sessionId);
    const freshAI = (freshSession?.adaptiveIntelligence as AdaptiveIntelligenceShape) ?? {};
    isSafetyCriticalWiped =
      freshAI.deliveryState === "withheld_safety_critical" ||
      freshAI.adesPostDeliverySafetyCriticalWipe === true;
  }

  // Post-delivery guard: downgrading to failed or degraded for non-structural quality reasons
  // (coverage, trust, validation score, skip-record logic) conflicts with delivery-gate authority.
  // Once a session is delivered, the finalization-gate may only write advisory metadata.
  // True structural failures (empty output, corrupt payload) are still allowed through.
  // Safety-critical post-delivery wipes are excluded from suppression via isSafetyCriticalWiped.
  // C-3: Declare at outer scope so it remains accessible after the delivery-gate block
  // (used at the persistCanonicalTerminalState call site to thread extractionFailed).
  let extractionFailed = false;

  if (isDelivered && !isSafetyCriticalWiped && (
    result.finalStatus === "failed" || result.outputStatus === "failed" ||
    result.finalStatus === "degraded" || result.outputStatus === "degraded"
  )) {
    const isStructural = result.failureReason?.includes("empty") || result.failureReason?.includes("corrupt");

    // Task #1016: trust-degradation suppression rule.
    // Required-enforcement degradation is one of THREE first-class trust
    // signals that prevent the post-delivery healing rewrite from putting
    // a degraded session back to certified. ALL three must be checked —
    // the previous Task #753 implementation only consulted
    // hasRequiredPhaseDegradation, which let force-degraded and
    // certification-forbidden runs (the Task #1009 P6 case) silently
    // re-certify.
    let trustDegraded = false;
    let trustReasons: string[] = [];
    // C-3: Do NOT redeclare extractionFailed here — the outer `let extractionFailed = false`
    // above the delivery-gate block is intentionally in the enclosing scope so that
    // `_finalExtra` at the persistCanonicalTerminalState call site can read it.
    // Declaring a new `let` here would shadow the outer variable and leave `_finalExtra`
    // always carrying `extractionFailed: false` regardless of catch-branch assignment.
    let extractionError: string | null = null;
    try {
      const tracker = await import("./phase-degradation-tracker");
      const phaseClass = await import("./phase-classification");
      const requiredDeg = tracker.hasRequiredPhaseDegradation(sessionAI as unknown as Record<string, unknown>);
      const localTrustInputs = extractTrustInputsFromAI(sessionAI as unknown as Record<string, unknown>);
      const localCoverage =
        (sessionAI.executionCoverage as ExecutionCoverage | null | undefined) ??
        result.details.executionCoverage ??
        null;
      const certForbiddenLocal = localTrustInputs && localCoverage
        ? phaseClass.isCertificationForbidden(localTrustInputs, localCoverage)
        : { forbidden: false, reasons: [] };
      const forceDegLocal = localTrustInputs
        ? phaseClass.shouldForceDegraded(localTrustInputs)
        : { force: false, reasons: [] };
      trustDegraded = requiredDeg || certForbiddenLocal.forbidden || forceDegLocal.force;
      if (requiredDeg) trustReasons.push("required_phase_degradation");
      if (certForbiddenLocal.forbidden) trustReasons.push(...certForbiddenLocal.reasons.map(r => `cert_forbidden:${r}`));
      if (forceDegLocal.force) trustReasons.push(...forceDegLocal.reasons.map(r => `force_degraded:${r}`));
    } catch (e) {
      extractionFailed = true;
      extractionError = e instanceof Error ? e.message : String(e);
      // C-3: Trust extraction threw — mark trustDegraded immediately so the delivery-gate
      // suppression branch (else if !isStructural && !trustDegraded) cannot re-certify.
      // Without this, the suppression branch sees trustDegraded=false and writes
      // finalStatus="certified" even though we cannot verify the trust state.
      trustDegraded = true;
      trustReasons.push("trust_extraction_failed");
    }

    // Task #1968: PAR cert-forbidden reason is route-family-derived, not trust-input-derived.
    // isCertificationForbidden() above only evaluates trust-input signals and does NOT know
    // about route-family-based cert blocks. Without this guard, the delivery-gate suppression
    // at line ~3565 re-certifies PAR sessions whose computeFinalizationGate returned degraded
    // (certForbidden) because trustDegraded=false and isStructural=false.
    // Fix: promote trustDegraded=true so the suppression branch is bypassed for PAR sessions.
    if (!trustDegraded && !extractionFailed &&
        Array.isArray(result.details.certificationForbiddenReasons) &&
        result.details.certificationForbiddenReasons.some(
          (r) => r.includes("personal_advisory_reflection"),
        )) {
      trustDegraded = true;
      trustReasons.push("cert_forbidden:personal_advisory_reflection: route delivers advisory-only output");
    }

    // ─── Task #1017: fail-closed on trust-signal extraction error ─────────
    // The previous implementation's `catch` left `trustDegraded = false`,
    // which routed straight into the certified suppression branch below — a
    // silent fail-open that re-certified a degraded run. We now keep the
    // degraded/failed tuple we received and resolve the persisted state via
    // the canonical contract (substantive → advisory tuple, otherwise
    // withheld tuple). Structural failures fall through unchanged.
    if (extractionFailed && !isStructural) {
      const finalAnswerText =
        (_readV2FinalAnswer(sessionAI as unknown as Record<string, unknown>) ??
          session?.synthesizedOutput ??
          "") || "";
      const substantive = isSubstantivePublicationOutput(finalAnswerText);
      if (substantive) {
        if (result.finalStatus !== "failed") result.finalStatus = "degraded";
        if (result.outputStatus !== "failed") result.outputStatus = "delivered";
      } else {
        // C-3: extractionFailed non-substantive branch must produce degraded (advisory withheld),
        // NOT certified. The session has no verifiable trust state and no substantive answer —
        // certifying it would be a lie. Use degraded so the output is correctly withheld.
        if (result.finalStatus !== "failed") result.finalStatus = "degraded";
        result.outputStatus = "withheld";
      }
      console.warn(
        `[FINALIZATION-GATE][TASK1016] Session ${sessionId}: trust-signal extraction failed → fail-closed (` +
        `${extractionError}); substantive=${substantive} → ` +
        `tuple=(${result.finalStatus},${result.outputStatus}).`,
      );
    } else if (!isStructural && !trustDegraded) {
      console.warn(
        `[FINALIZATION-GATE][TASK521] Session ${sessionId}: Delivery gate already passed — ` +
        `suppressing non-structural ${result.finalStatus}/${result.outputStatus} downgrade. ` +
        `Writing metadata only (coverage, trust, cert reasons).`
      );
      result.finalStatus = "certified";
      result.outputStatus = "delivered";
      result.failureReason = null;
    } else if (trustDegraded) {
      console.warn(
        `[FINALIZATION-GATE][TASK1016] Session ${sessionId}: Trust degradation present (${trustReasons.join("; ")}) — ` +
        `preserving ${result.finalStatus}/${result.outputStatus} downgrade despite delivery already occurring. ` +
        `Trust degradation overrides the delivery-gate suppression rule.`
      );
      // Force degraded (not failed) so the answer is still released as advisory.
      if (result.finalStatus !== "failed") result.finalStatus = "degraded";
      if (result.outputStatus !== "failed") result.outputStatus = "delivered";
    }
  }

  // Task #614: If the v2 resolver set finalPublicAnswerSource = "withhold_message", that is
  // authoritative. Force outputStatus to "withheld" so the frontend receives a consistent
  // withheld signal regardless of what finalization computed from structural/coverage data.
  if (resolverForcedWithholdEffective && result.outputStatus !== "withheld") {
    console.log(
      `[FINALIZATION-GATE][TASK614] Session ${sessionId}: Resolver finalPublicAnswerSource=withhold_message ` +
      `is authoritative — forcing outputStatus from '${result.outputStatus}' to 'withheld'.`
    );
    result.outputStatus = "withheld";
  }

  const SEVERITY_ORDER: Record<string, number> = {
    "certified": 0,   // legacy stored value — treated as delivery success
    "delivered": 0,   // Task #602: new canonical delivery state
    "withheld": 1,    // Task #614: answer withheld by final-answer-resolver
    "degraded": 2,
    "hardlocked": 3,
    "failed": 4,
  };

  const existingSeverity = SEVERITY_ORDER[existingOutputStatus || ""] ?? -1;
  const newSeverity = SEVERITY_ORDER[result.outputStatus] ?? -1;

  const hasSynthNow = result.details.hasSynthesizedOutput || result.details.hasPublicDecisionOutput || result.details.hasStandardOutput;
  const existingFailureReason = session?.failureReason || "";
  const wasFailedWithNoOutput = existingOutputStatus === "failed" && existingFinalStatus === "failed" && existingFailureReason.includes("No deliverable output produced");
  let shouldAllowUpgrade = wasFailedWithNoOutput && hasSynthNow && newSeverity < existingSeverity;

  // L-7: Before allowing a failed→advisory upgrade, re-run rule-based validators on the new
  // synthesized output. LLM-based validator failures must deny the upgrade (we cannot re-run
  // them without spinning up a model call). Legacy sessions with no failedContractReason are
  // allowed through with a log. Rule-based failures re-run a substance floor check.
  //
  // Source for failedContractReason: sessionAI.failedContractReason (AI blob), NOT
  // session.failureReason. The general failureReason describes the gate that triggered
  // (e.g. "No deliverable output produced"), not which contract validator failed.
  // If the AI blob field is absent, the session is legacy — allow upgrade, log it.
  if (shouldAllowUpgrade) {
    const _l7ContractReason = typeof (sessionAI?.failedContractReason) === "string"
      ? (sessionAI.failedContractReason as string)
      : "";
    const _l7IsLlmValidator = _l7ContractReason.length > 0 &&
      /\bllm\b|ai_validation|coherence_check|semantic_val|llm_judge|model_judge/i.test(_l7ContractReason);
    if (_l7IsLlmValidator) {
      console.warn(
        `[L-7][UPGRADE-DENIED] session=${sessionId}: failed→advisory upgrade denied — ` +
        `original failure reason indicates LLM-based validator ("${_l7ContractReason.slice(0, 80)}…"); ` +
        `cannot re-run without a model call. Preserving failed status.`,
      );
      shouldAllowUpgrade = false;
    } else if (!_l7ContractReason) {
      // Legacy session: no failedContractReason in AI blob — allow upgrade with observability log.
      // These are sessions finalized before failedContractReason was persisted, or sessions
      // whose validators didn't record a contract reason. Upgrading is safe because the
      // substance candidate check at wasFailedWithNoOutput already confirmed hasSynthNow.
      console.info(
        `[L-7][UPGRADE-UNCHECKED] session=${sessionId}: failed→advisory upgrade allowed for ` +
        `legacy session (no failedContractReason in AI blob). Proceeding without validator re-run.`,
      );
      storage.createAuditLog({
        sessionId,
        action: "legacy_upgrade_unchecked",
        details: {
          upgradeFrom: "failed",
          upgradeTo: result.outputStatus,
          reason: "no_failed_contract_reason_recorded",
          note: "L-7: legacy session allowed through without rule-based validator re-run",
        },
      }).catch((e: unknown) => console.warn(
        `[L-7][AUDIT-FAIL] session=${sessionId}: legacy_upgrade_unchecked audit log write failed:`,
        e instanceof Error ? e.message : String(e),
      ));
    } else {
      // Rule-based failure: re-run the three rule-based validators against the candidate output.
      //
      // Validator 1 — Substance: hasSubstantivePublicCandidate checks resolvedPublicAnswer → PDO →
      //   synthesizedOutput in priority order. Uses SUBSTANCE_FLOOR_ADVISORY (300 chars).
      // Validator 2 — Format: evaluateAuditLogRescueCandidate checks the candidate text for
      //   refusal language (detectRefusal), non-deliverable artifact markers, and the 300-char floor.
      //   This is a superset of the substance floor but also catches format violations.
      // Validator 3 — Known constraint: isCannedNoUsableAnswerEnvelope rejects canned
      //   no-answer stubs that meet the length floor but fail content constraints.
      //
      // All three must pass. If any fails, the upgrade is denied and the session stays failed.
      const _l7HasSubstance = hasSubstantivePublicCandidate({
        synthesizedOutput: session?.synthesizedOutput as string | null | undefined,
        adaptiveIntelligence: sessionAI as unknown as Record<string, unknown>,
      });

      // For format + constraint checks, use the best available candidate text.
      const _l7CandidateText =
        (sessionAI?.resolvedFinalPublicAnswer as string | null | undefined) ??
        (sessionAI?.publicDecisionOutput as string | null | undefined) ??
        (session?.synthesizedOutput as string | null | undefined) ??
        "";
      const _l7FormatResult = evaluateAuditLogRescueCandidate(_l7CandidateText);
      const _l7IsConstraintViolation =
        _l7CandidateText.length > 0 && isCannedNoUsableAnswerEnvelope(_l7CandidateText);

      if (!_l7HasSubstance) {
        console.warn(
          `[L-7][UPGRADE-DENIED] session=${sessionId}: failed→advisory upgrade denied — ` +
          `validator-1 (substance) failed on all public candidates ` +
          `(contractReason="${_l7ContractReason.slice(0, 80)}"). Preserving failed status.`,
        );
        shouldAllowUpgrade = false;
      } else if (!_l7FormatResult.isSubstantive) {
        console.warn(
          `[L-7][UPGRADE-DENIED] session=${sessionId}: failed→advisory upgrade denied — ` +
          `validator-2 (format/refusal) failed: ${_l7FormatResult.rejectionReason ?? "below-floor-or-artifact"} ` +
          `(contractReason="${_l7ContractReason.slice(0, 80)}"). Preserving failed status.`,
        );
        shouldAllowUpgrade = false;
      } else if (_l7IsConstraintViolation) {
        console.warn(
          `[L-7][UPGRADE-DENIED] session=${sessionId}: failed→advisory upgrade denied — ` +
          `validator-3 (constraint: canned-no-answer-envelope) failed ` +
          `(contractReason="${_l7ContractReason.slice(0, 80)}"). Preserving failed status.`,
        );
        shouldAllowUpgrade = false;
      } else {
        console.info(
          `[L-7][UPGRADE-ALLOWED] session=${sessionId}: all 3 rule-based validators passed ` +
          `(substance ✓, format ✓, constraint ✓) (contractReason="${_l7ContractReason.slice(0, 80)}") ` +
          `— upgrade from failed to ${result.outputStatus}/${result.finalStatus} approved.`,
        );
      }
    }
  }

  if (existingSeverity > newSeverity && existingOutputStatus && !shouldAllowUpgrade) {
    console.log(`[FINALIZATION-GATE] Session ${sessionId}: Preserving stricter prior status ${existingOutputStatus}/${existingFinalStatus} (severity ${existingSeverity}) over computed ${result.outputStatus}/${result.finalStatus} (severity ${newSeverity})`);
    result.outputStatus = existingOutputStatus as OutputStatus;
    result.finalStatus = (existingFinalStatus || result.finalStatus) as FinalStatus;
  } else if (shouldAllowUpgrade) {
    console.log(`[FINALIZATION-GATE] Session ${sessionId}: Upgrading status from ${existingOutputStatus}/${existingFinalStatus} to ${result.outputStatus}/${result.finalStatus} — synthesis output now available`);
  }

  const _hardlockExtra =
    result.finalStatus === "hardlocked"
      ? {
          hardlockJustification: synthesizeHardlockJustification({
            category: deriveHardlockCategory(result.failureReason),
            subsystem: "finalization-gate",
            reasonCode: "HARDLOCK_AT_FINAL_WRITE",
          }),
        }
      : {};

  let _canonicalTerminal: { terminalState: InternalTerminalState | null; publicationState: string | null } = {
    terminalState: null,
    publicationState: null,
  };

  // C-3: Thread extractionFailed into persistCanonicalTerminalState's extra so
  // the aligned outcome carries the flag to assertCanonicalPublicationStateTuple
  // at the persistence write boundary.
  // Task #2384 — carry the session artifact graph (written to adaptiveIntelligence by the
  // synthesis stamp before applyFinalizationGate runs) into persistCanonicalTerminalState
  // via extra so that persistTerminalOutcome receives and durably writes it.
  // Task #2364 — carry capturedGeneration into extra so persistTerminalOutcome can
  // fence the write against a stale route execution generation.
  const _finalExtra = extractionFailed
    ? { ..._hardlockExtra, extractionFailed: true as const, artifactGraph: sessionAI.artifactGraph, capturedGeneration: _fgCapturedGeneration }
    : { ..._hardlockExtra, artifactGraph: sessionAI.artifactGraph, capturedGeneration: _fgCapturedGeneration };

  // C-3: Durable persistence of trust_extraction_failed marker.
  // Writing the marker before the terminal-state write ensures any future
  // finalization re-read of AI signals sees the flag and cannot re-certify.
  // Non-blocking: a failure here is logged but does not abort finalization.
  if (extractionFailed) {
    storage.updateSessionAdaptiveIntelligence(sessionId, {
      trustExtractionFailed: true,
      trustExtractionFailedAt: new Date().toISOString(),
    }).catch((e: unknown) => console.error(
      `[C-3][TRUST-EXTRACTION-MARKER-FAILED] session=${sessionId}: ` +
      `durable trustExtractionFailed marker write failed. ` +
      `Error: ${e instanceof Error ? e.message : String(e)}`
    ));
    storage.createAuditLog({
      sessionId,
      action: "c3_trust_extraction_failed",
      details: {
        reason: "trust_extraction_failed_certified_forbidden",
        outputStatus: result.outputStatus,
        finalStatus: result.finalStatus,
      },
    }).catch((e: unknown) => console.error(
      `[C-3][TRUST-EXTRACTION-AUDIT-FAILED] session=${sessionId}: audit log write failed. ` +
      `Error: ${e instanceof Error ? e.message : String(e)}`
    ));
  }

  if (legacyTerminalWriteShouldBypass()) {
    try {
      _canonicalTerminal = await persistCanonicalTerminalState(
        sessionId,
        session?.status,
        result.finalStatus,
        result.outputStatus,
        _finalExtra,
      );
    } catch (e) {
      throw new Error(
        `V2 chokepoint dispatch failed under TERMINAL_OUTCOME_V2=true at finalization-gate final write (sessionId=${sessionId}): ${(e as Error).message}`,
      );
    }
    if (result.details.executionCoverage) {
      await storage.updateSessionAdaptiveIntelligence(sessionId, {
        executionCoverage: result.details.executionCoverage as unknown as Record<string, unknown>,
        trustInputs: result.details.trustInputs,
        certificationForbiddenReasons: result.details.certificationForbiddenReasons,
        forcedDegradedReasons: result.details.forcedDegradedReasons,
      });
    }
    if (shouldAllowUpgrade && (result.outputStatus === "delivered" || result.outputStatus === "certified") && session?.status === "completed_with_errors") {
      console.log(`[FINALIZATION-GATE] Session ${sessionId}: lifecycle upgrade owned by V2 chokepoint (output is ${result.outputStatus})`);
    }
  } else {
    await legacyWriteFinalizationStatusColumns(sessionId, result.finalStatus, result.outputStatus, result.failureReason);
    if (result.details.executionCoverage) {
      await storage.updateSessionAdaptiveIntelligence(sessionId, {
        executionCoverage: result.details.executionCoverage as unknown as Record<string, unknown>,
        trustInputs: result.details.trustInputs,
        certificationForbiddenReasons: result.details.certificationForbiddenReasons,
        forcedDegradedReasons: result.details.forcedDegradedReasons,
      });
    }
    try {
      _canonicalTerminal = await persistCanonicalTerminalState(
        sessionId,
        session?.status,
        result.finalStatus,
        result.outputStatus,
        _finalExtra,
      );
    } catch (e) {
      console.warn(`[GOVERNANCE-CONTRACT] Session ${sessionId}: terminal-state stamp failed (final write) — ${(e as Error).message}`);
    }
    if (shouldAllowUpgrade && (result.outputStatus === "delivered" || result.outputStatus === "certified") && session?.status === "completed_with_errors") {
      await legacyWriteSessionStatusColumns(sessionId, "completed", session.currentPhaseIndex ?? 0);
      console.log(`[FINALIZATION-GATE] Session ${sessionId}: Session status upgraded from completed_with_errors to completed (output is ${result.outputStatus})`);
    }
  }

  await storage.createAuditLog({
    sessionId,
    action: "finalization_gate_applied",
    details: {
      finalStatus: result.finalStatus,
      outputStatus: result.outputStatus,
      failureReason: result.failureReason,
      completedPhases: result.details.completedPhases,
      requiredPhases: result.details.requiredPhases,
      hasPublicDecisionOutput: result.details.hasPublicDecisionOutput,
      hasSynthesizedOutput: result.details.hasSynthesizedOutput,
      hasStandardOutput: result.details.hasStandardOutput,
      validationPassed: result.details.validationPassed,
      timedOutPhases: result.details.timedOutPhases,
      stuckRunningPhases: result.details.stuckRunningPhases,
      degradedSubsystems: result.details.degradedSubsystems,
      evidenceAlignmentPassed: result.details.evidenceAlignmentPassed,
      enforcementCoverageRatio: result.details.executionCoverage?.enforcement_coverage_ratio ?? null,
      certificationForbidden: result.details.certificationForbiddenReasons.length > 0,
      certificationForbiddenReasons: result.details.certificationForbiddenReasons,
      forcedDegraded: result.details.forcedDegradedReasons.length > 0,
      forcedDegradedReasons: result.details.forcedDegradedReasons,
      certificationDecision: {
        blockers: result.details.certificationForbiddenReasons,
        degraders: result.details.forcedDegradedReasons,
        // Task #2514: spine_integrity_passed moved from observability-only into the
        // certification binary (isCertificationForbidden). quality_gate_degraded remains
        // observability-only — computeFinalizationGate handles it pre-decision.
        observabilityOnlySignals: ["quality_gate_degraded"],
        certRequirements: [],
      },
    },
  });

  // Task #961: build the typed ArtifactDocument from real run state and
  // persist it (along with discrete falsifiability fields) atomically with
  // the finalized status. Callers — public-response endpoint, verify page,
  // share page, exporters — read the persisted document directly instead of
  // rebuilding on every fetch. The builder is fail-closed: any error here is
  // swallowed so it never blocks the gate's own terminal write. A null
  // return from the builder simply leaves the column NULL and downstream
  // surfaces fall back to building lazily, then to the legacy renderer.
  try {
    const { buildArtifactDocumentForSession } = await import("./output/artifact-for-session");
    await buildArtifactDocumentForSession(sessionId);
  } catch (artifactErr) {
    console.warn(`[ARTIFACT-CONTRACT] Session ${sessionId}: artifact build failed at finalization — ${(artifactErr as Error).message}`);
  }

  // Task #905: emit the authoritative `failed` terminal event for the
  // structured progress stream when finalization concludes the run is
  // failed or hardlocked. Successful delivery already emits delivery_ready
  // or withheld at the delivery boundary in phase-controller; this branch
  // covers the no-delivery failure paths so the client always reaches a
  // terminal latch. The terminal latch in progress-stream is sticky, so
  // late-arriving successful events cannot un-fail a failed terminal.
  if (result.finalStatus === "failed" || result.finalStatus === "hardlocked") {
    try {
      const { progressStream } = await import("./progress-stream");
      progressStream.emit_(sessionId, "failed", {
        meta: {
          finalStatus: result.finalStatus,
          outputStatus: result.outputStatus,
          failureReason: result.failureReason ?? null,
        },
      });
    } catch (streamErr) {
      console.warn(`[PROGRESS-STREAM] Failed-terminal emit failed for session ${sessionId}:`, streamErr);
    }
  }

  // ─── TERMINAL AUTHORITY (STEP 9) ──────────────────────────────────────────
  // Single source-of-truth post-processor. Runs AFTER every other finalization
  // signal has been written and BEFORE the function returns, so any caller
  // (phase-controller, server/index re-finalizer, public-response endpoint)
  // sees a session whose verdict, body, confidence, and tier all agree.
  //
  // Fail-soft: any throw here is logged but does NOT mask the existing
  // result tuple. The single hard exception is the advisory-invariant
  // assertion (STEP 10), which we WANT to surface so a regression cannot
  // ship a recommendation under an advisory verdict.
  try {
    const { enforceTerminalAuthority } = await import("./terminal-authority");
    const ta = await enforceTerminalAuthority(sessionId);
    // Reflect the verdict back into the returned result so callers that
    // branch on finalStatus see the post-authority truth.
    if (ta.verdict === "advisory" && result.finalStatus === "certified") {
      result.finalStatus = "degraded";
    }
  } catch (taErr) {
    if (taErr instanceof Error && taErr.message.includes("Invariant violation")) {
      // STEP 10 hard guarantee — re-throw so callers can react.
      throw taErr;
    }
    console.warn(
      `[TERMINAL-AUTHORITY] Session ${sessionId}: enforcement failed — ${(taErr as Error).message}`,
    );
  }

  // Task #2666 — Output finalization ledger.
  // Captures pre-gate and post-gate synthesis body SHA-256 hashes, advisory
  // recovery flag, and terminal outcome for every finalized session. The exact
  // delivered-body hash is intentionally written later by publishFromSession,
  // after the write-once publication row freezes the real public bytes.
  // Fail-open here — publication itself will fail closed until its ledger seal
  // succeeds, so a ledger problem cannot create authoritative mismatched bytes.
  try {
    const _preGateSynthBody = session?.synthesizedOutput ?? null;
    // Re-read to get the post-gate canonical body (may differ from pre-gate if
    // advisory recovery or truth-integrity candidate selection ran).
    const _postGateSession = await storage.getSession(sessionId);
    const _finalBody = _postGateSession?.synthesizedOutput ?? null;
    const _sha256 = (text: string | null | undefined): string | null => {
      if (!text) return null;
      return createHash("sha256").update(text, "utf8").digest("hex");
    };
    await storage.writeOutputFinalizationLedger(sessionId, {
      pre_gate_synthesis_body_sha256: _sha256(_preGateSynthBody),
      pre_gate_synthesis_body_len: _preGateSynthBody?.length ?? null,
      advisory_recovery_triggered: sessionAI.advisoryRecoveryFlaggedForGate === true,
      chosen_source: (sessionAI as Record<string, unknown>).hierarchySelectedSource as string ?? null,
      // This is the post-gate synthesis column, not necessarily the bytes that
      // the public-response builder will ultimately freeze. The publication
      // boundary owns final_public_body_* and writes those fields only after a
      // write-once publication_records row exists.
      post_gate_synthesis_body_sha256: _sha256(_finalBody),
      post_gate_synthesis_body_len: _finalBody?.length ?? null,
      terminal_status: result.finalStatus,
      finalization_output_status: result.outputStatus,
      publication_state: _postGateSession?.publicationState ?? null,
      publication_reason_code: _postGateSession?.publicationReasonCode ?? null,
      finalized_at: new Date().toISOString(),
    });
  } catch (ledgerErr) {
    console.warn(
      `[OUTPUT-LEDGER] Session ${sessionId}: ledger write failed (non-fatal) — ` +
      `${ledgerErr instanceof Error ? ledgerErr.message : String(ledgerErr)}`,
    );
  }

  return result;
}

/**
 * Task #2830 — emit the certification-forbidden diagnostic audit event and
 * persist a compact snapshot to adaptiveIntelligence.certificationDiagnostic.
 *
 * Fire-and-forget: errors are logged but never propagate to the caller.
 * The diagnostic is emitted whether certForbidden is true or false — both
 * states are diagnostically useful.
 */
export async function emitCertificationForbiddenDiagnostic(
  sessionId: number,
  certForbidden: { forbidden: boolean },
  blockers: ReturnType<typeof buildCertificationForbiddenDiagnosticBlockers>,
): Promise<void> {
  const recordedAt = new Date().toISOString();
  try {
    await storage.createAuditLog({
      sessionId,
      action: "certification_forbidden_diagnostic",
      details: {
        isCertificationForbidden: certForbidden.forbidden,
        blockers,
      },
    });
  } catch (auditErr: unknown) {
    console.warn(
      `[CERT-DIAG] session=${sessionId}: audit log write failed (non-fatal): ` +
        `${auditErr instanceof Error ? auditErr.message : String(auditErr)}`,
    );
  }
  try {
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      certificationDiagnostic: {
        forbidden: certForbidden.forbidden,
        recordedAt,
        blockers,
      },
    });
  } catch (aiErr: unknown) {
    console.warn(
      `[CERT-DIAG] session=${sessionId}: AI JSONB write failed (non-fatal): ` +
        `${aiErr instanceof Error ? aiErr.message : String(aiErr)}`,
    );
  }
}
