/**
 * Task #2376 — Session Execution Plan: build, seal, validate, and adapt helpers.
 *
 * Kept in a separate module to avoid circular imports:
 *   - execution-governor.ts imports resolveCanonicalRouteAuthority from phase-classification.ts
 *   - phase-classification.ts imports validateExecutionPlanHash from here
 *   - execution-governor.ts imports buildAndSealExecutionPlan from here
 *
 * No file in this module imports from execution-governor.ts or phase-classification.ts.
 *
 * Task #2396 — Budget-feasibility invariant.
 * Extended buildAndSealExecutionPlan to accept a preferredBudget and featureEnabled
 * flag; when the flag is ON the function computes an ExecutionCostEstimate from the
 * phase route, raises the budget above preferredBudget if mandatory calls exceed it,
 * and persists the raised budget in budgetAllocation.  No existing callers are broken:
 * both new parameters are optional and default to no-op.
 */

import { createHash, randomUUID } from "crypto";
import type {
  SessionExecutionPlan,
  PlannedPhase,
  RoutePolicy,
  QuantitativeGroundingPlan,
  ExecutionCostEstimate,
  ExecutionBudgetAllocation,
  PhaseBudgetDispatchDecision,
  DispatchWorkClass,
  MandatoryWorkDegradation,
} from "./types";
import { getPhaseExecutionCost, isPhaseMandatoryPreSynthesis, isKnownPhase } from "./phase-cost-registry";
import { PSYCH_PHASE_SEQUENCE } from "./psych-phase-graph";

// ── Task #2396 — Budget constants ────────────────────────────────────────────

/**
 * Absolute maximum model calls permitted in any single session.
 * No raised budget may exceed this value regardless of route length.
 */
export const ABSOLUTE_MODEL_CALL_CEILING = 100;

/**
 * Absolute maximum wall-clock time permitted in any single session (ms).
 * No raised time budget may exceed this value regardless of route length.
 */
export const ABSOLUTE_EXECUTION_TIME_CEILING_MS = 3_600_000; // 1 hour

/**
 * Number of model calls reserved exclusively for synthesis.
 * Subtracted from the remaining budget before optional phases may consume it.
 */
export const SYNTHESIS_CALL_RESERVE = 2;

/**
 * Number of model calls reserved for protected post-synthesis repair.
 * These calls are held back from the phase budget and may only be consumed
 * by repair paths authorized by RepairCapacityPolicy="protected".
 */
export const PROTECTED_REPAIR_CALL_RESERVE = 1;

// ── Internal helpers ────────────────────────────────────────────────────────

function _isDecisionFamily(family: string): boolean {
  return family.includes("decision") || family === "decision";
}

/**
 * Compute the SHA-256 hash over the canonical plan content fields.
 * The hash covers only stable identity fields — not timestamps — so that
 * tamper detection catches mutations to route/phase/policy data.
 *
 * Task #2396: costEstimate, budgetAllocation, and budgetPolicy are intentionally
 * excluded from the hash.  They are derived from phaseRoute (which IS hashed) and
 * the feature flag (which is a deployment-time concern, not a route-identity concern).
 * Changing the budget raises does not affect the plan's identity — only its enforcement.
 */
export function computeExecutionPlanHash(plan: Omit<SessionExecutionPlan, "planHash">): string {
  // Task #2399: v2 hash includes phaseEligibility so any post-seal mutation to
  // the eligibility array is detectable. v1 (legacy / planHashVersion absent)
  // hashes phaseRoute only for backward compatibility.
  const isV2 = plan.planHashVersion === 2;
  const canonical = JSON.stringify({
    planId: plan.planId,
    planRevision: plan.planRevision,
    supersedesPlanId: plan.supersedesPlanId,
    extensionReason: plan.extensionReason,
    schemaVersion: plan.schemaVersion,
    sessionId: plan.sessionId,
    lockedRouteFamily: plan.lockedRouteFamily,
    effectiveFamily: plan.effectiveFamily,
    isDecisionRoute: plan.isDecisionRoute,
    isPersonalAdvisory: plan.isPersonalAdvisory,
    routeAuthoritySource: plan.routeAuthoritySource,
    domainSubtype: plan.domainSubtype,
    phaseRoute: plan.phaseRoute,
    routePolicy: plan.routePolicy,
    createdAt: plan.createdAt,
    quantitativeGroundingLevel: plan.quantitativeGrounding?.level ?? "none",
    quantitativeGroundingDomain: plan.quantitativeGrounding?.domain ?? "general",
    quantitativeGroundingEvidenceMode: plan.quantitativeGrounding?.evidenceMode ?? "best_effort",
    quantitativeGroundingDetectedFactNames: JSON.stringify(plan.quantitativeGrounding?.detectedFactNames ?? []),
    quantitativeGroundingMissingInputs: JSON.stringify(plan.quantitativeGrounding?.missingInputs ?? []),
    // v2 only — eligibility coverage per phase
    ...(isV2 && {
      phaseEligibilityV2: JSON.stringify(
        (plan.phaseEligibility ?? []).map(pe => ({
          phaseId: pe.phaseId,
          eligibility: pe.eligibility,
          prerequisiteMetadataStatus: pe.prerequisiteMetadataStatus,
        }))
      ),
    }),
  });
  return createHash("sha256").update(canonical).digest("hex");
}

const _DEFAULT_QG_PLAN: QuantitativeGroundingPlan = Object.freeze({
  level: "none" as const,
  domain: "general" as const,
  evidenceMode: "best_effort" as const,
  detectedFactNames: Object.freeze([]) as readonly string[] as string[],
  missingInputs: Object.freeze([]) as readonly string[] as string[],
});

/**
 * Task #2399 — Derive PlannedPhase eligibility records from the phase route
 * using the phase-cost-registry as the authority.
 *
 * Rules:
 *   - Phase known in registry + criticality="mandatory_pre_synthesis" →
 *     eligibility="required", prerequisiteMetadataStatus="authoritative"
 *     (the registry asserts the phase has no enforced ordering prerequisites
 *     within budget enforcement — it can run when scheduled).
 *   - Phase known in registry + criticality="optional_enrichment" →
 *     eligibility="optional", prerequisiteMetadataStatus="authoritative".
 *   - Phase NOT in registry → throws (invariant violation; must be registered
 *     before a plan can be sealed — fail loudly, never silently degrade).
 *
 * Called by buildAndSealExecutionPlan when phaseEligibility is not supplied
 * by the caller, so legacy call sites still work without change.
 */
function _derivePhaseEligibilityFromRoute(
  route: readonly string[],
  collectivePlanApplied = false,
): readonly PlannedPhase[] {
  return Object.freeze(route.map((phaseId): PlannedPhase => {
    if (!isKnownPhase(phaseId)) {
      throw new Error(
        `buildAndSealExecutionPlan: unknown phase '${phaseId}' is not in ` +
        `phase-cost-registry. Register it before sealing a plan that includes it.`
      );
    }
    const cost = getPhaseExecutionCost(phaseId);
    // Once the collective planner selects a phase, it has already made the
    // material-value decision. The budget layer must not silently turn that
    // selected perspective back into an optional phase. Legacy/non-collective
    // plans retain the registry's historical criticality classification.
    const eligibility: PlannedPhase["eligibility"] = collectivePlanApplied ? "required"
      : cost.criticality === "optional_enrichment"
        ? "optional"
        : "required";
    const psychIndex = PSYCH_PHASE_SEQUENCE.indexOf(phaseId as (typeof PSYCH_PHASE_SEQUENCE)[number]);
    const prerequisitePhaseIds = psychIndex > 0
      ? Object.freeze([PSYCH_PHASE_SEQUENCE[psychIndex - 1]])
      : Object.freeze([]) as readonly string[];
    return {
      phaseId,
      eligibility,
      prerequisitePhaseIds,
      prerequisiteMetadataStatus: "authoritative",
      exclusionReason: null,
      criticality: cost.criticality,
      cost,
    };
  }));
}

/**
 * Task #2396 — Compute aggregated cost estimate from a phase route.
 *
 * Uses the phase-cost-registry to classify each phase as mandatory_pre_synthesis
 * or optional_enrichment, then sums expected model calls and derives the minimum
 * required budget (mandatory + synthesis reserve + repair reserve).
 *
 * retryReserve adds 20% of mandatory calls to account for provider retries.
 */
export function computeRouteCostEstimate(
  route: readonly string[],
  collectivePlanApplied = false,
): ExecutionCostEstimate {
  let mandatoryModelCalls = 0;
  let optionalModelCalls = 0;
  const unknownPhaseIds: string[] = [];

  for (const phaseId of route) {
    // Check registry membership separately so we can record unknown phase IDs
    // without re-triggering the console.error from getPhaseExecutionCost.
    if (!isKnownPhase(phaseId)) {
      unknownPhaseIds.push(phaseId);
    }
    const cost = getPhaseExecutionCost(phaseId);
    if (collectivePlanApplied || cost.criticality === "mandatory_pre_synthesis") {
      // Collective phase planning is the sole materiality authority. Every
      // phase it selected is required for this session's collective answer.
      mandatoryModelCalls += cost.expectedFreshModelCalls;
    } else {
      optionalModelCalls += cost.expectedFreshModelCalls;
    }
  }

  const synthesisReserveModelCalls = SYNTHESIS_CALL_RESERVE;
  const protectedRepairModelCalls = PROTECTED_REPAIR_CALL_RESERVE;
  const opportunisticRepairModelCalls = 0;
  const deterministicTerminalSteps = 0;

  const retryReserve = Math.ceil(mandatoryModelCalls * 0.2);
  const minimumRequiredModelCalls =
    mandatoryModelCalls + synthesisReserveModelCalls + protectedRepairModelCalls;
  const projectedTotalModelCalls =
    mandatoryModelCalls +
    optionalModelCalls +
    synthesisReserveModelCalls +
    protectedRepairModelCalls +
    retryReserve;

  const EXPECTED_CALL_TIME_MS = 8_000;
  const minimumRequiredTimeMs = minimumRequiredModelCalls * EXPECTED_CALL_TIME_MS;
  const projectedTotalTimeMs = projectedTotalModelCalls * EXPECTED_CALL_TIME_MS;

  return {
    mandatoryModelCalls,
    optionalModelCalls,
    synthesisReserveModelCalls,
    protectedRepairModelCalls,
    opportunisticRepairModelCalls,
    deterministicTerminalSteps,
    minimumRequiredModelCalls,
    minimumRequiredTimeMs,
    projectedTotalModelCalls,
    projectedTotalTimeMs,
    unknownPhaseIds: unknownPhaseIds.length > 0 ? Object.freeze([...unknownPhaseIds]) as readonly string[] : undefined,
  };
}

/**
 * Task #2396 — Derive the resolved budget allocation from a cost estimate and a
 * preferred (tier/route-override) budget.
 *
 * When the mandatory route cost exceeds the preferred budget, raises to the
 * minimum required (capped at ABSOLUTE_MODEL_CALL_CEILING).
 *
 * The same logic applies to time: when minimum required time exceeds the
 * preferred time budget, raises accordingly.
 */
export function deriveAllocatedBudget(
  estimate: ExecutionCostEstimate,
  preferred: { maxCalls: number; maxTimeMs: number },
  source: "tier_budget" | "route_override",
): ExecutionBudgetAllocation {
  const raisedForFeasibility =
    estimate.minimumRequiredModelCalls > preferred.maxCalls;

  const rawCalls = raisedForFeasibility
    ? Math.max(preferred.maxCalls, estimate.minimumRequiredModelCalls)
    : preferred.maxCalls;
  const maxCalls = Math.min(rawCalls, ABSOLUTE_MODEL_CALL_CEILING);

  const raisedTimeForFeasibility =
    estimate.minimumRequiredTimeMs > preferred.maxTimeMs;
  const rawTimeMs = raisedTimeForFeasibility
    ? Math.max(preferred.maxTimeMs, estimate.minimumRequiredTimeMs)
    : preferred.maxTimeMs;
  const maxTimeMs = Math.min(rawTimeMs, ABSOLUTE_EXECUTION_TIME_CEILING_MS);

  return {
    maxCalls,
    maxTimeMs,
    synthesisCallsReserved: estimate.synthesisReserveModelCalls,
    protectedRepairCallsReserved: estimate.protectedRepairModelCalls,
    source: raisedForFeasibility ? "plan_feasibility_floor" : source,
    raisedForFeasibility,
  };
}

// ── Task #2396 / Task #2399 — Runtime enforcement helpers ────────────────────

/**
 * Task #2399 Bug 1 — rewritten with three key fixes:
 *
 * Req 1: Reserve enforcement applies to every sealed plan, unconditionally.
 *   The old code only used planAllocation.maxCalls when raisedForFeasibility===true.
 *   Now we always use planAllocation.maxCalls when a plan is present, removing the
 *   raisedForFeasibility gate from the resolved-budget computation entirely.
 *
 * Req 2: At reserve boundary for a mandatory phase, return enter_synthesis rather than
 *   halt_mandatory_budget_exhausted. This signals the DG loop to jump to synthesis
 *   rather than stopping outright — preserving the synthesis opportunity.
 *
 * Req 5: Optional-phase skip checks include remainingMandatoryModelCalls so the
 *   budget correctly protects capacity for all upcoming mandatory phases + synthesis.
 *
 * Req 6: Synthesis ceiling check: callsConsumed + phaseMinimumCalls must not exceed
 *   resolvedMaxCalls - synthesisCallsReserved for a mandatory phase to proceed.
 */
export function evaluatePhaseBudgetDispatch(params: {
  callsConsumed: number;
  elapsedMs: number;
  planAllocation: ExecutionBudgetAllocation | null | undefined;
  preferredBudget: { maxCalls: number; maxTimeMs: number };
  isDecisionSession: boolean;
  /**
   * True when the canonical collective planner selected the route. In this
   * mode every selected phase has already passed a material-value test, so
   * aggregate call/time budgets are observability forecasts rather than
   * authority to shed cognition. Per-call timeouts, retry ceilings, abort
   * signals, and durable liveness remain the runaway protections.
   */
  collectivePlanApplied?: boolean;
  /** @deprecated Use workClass instead. Kept for backward compatibility with existing callers. */
  currentPhaseIsOptional?: boolean;
  /** Task #2399: Registry-backed work class for the phase at the current dispatch point. */
  workClass?: DispatchWorkClass;
  /**
   * Task #2399 Req 4: Minimum fresh model calls for the current phase from the sealed plan.
   * Used in the synthesis ceiling check (Req 6).
   * Absent → 0 (conservative; no ceiling violation detected).
   */
  phaseMinimumCalls?: number;
  /**
   * Task #2399 Req 5: Sum of minimumFreshModelCalls for ALL mandatory phases that have
   * not yet completed in this DG loop. Computed by the caller from phaseEligibility.
   * Absent → 0 (conservative; mandatory protection not applied without plan data).
   */
  remainingMandatoryModelCalls?: number;
  /**
   * Task #2399 Fix 2: True when this session predates plan sealing (legacy) or was resumed
   * from a crash without a sealed plan. When true and planAllocation is absent, the dispatch
   * function returns compatibility_mode rather than enter_synthesis.
   *
   * Operationalised by legacy callers as: !lockedRouteFamily. New collective
   * sessions instead prove plan authority with executionPlan + collectivePlanSeal.
   *
   * Decision classification (isDecisionSession) is NOT authority for this flag — a decision
   * route on a new session must still produce enter_synthesis when the plan is absent.
   */
  isLegacyOrResumedSession?: boolean;
}): PhaseBudgetDispatchDecision {
  const {
    callsConsumed,
    elapsedMs,
    planAllocation,
    preferredBudget,
    isDecisionSession,
    collectivePlanApplied,
    currentPhaseIsOptional,
    workClass,
    phaseMinimumCalls,
    remainingMandatoryModelCalls,
    isLegacyOrResumedSession,
  } = params;

  // Req 1: Always use plan allocation when present — no raisedForFeasibility gate.
  // When a sealed plan exists, its maxCalls is the single authority for the budget.
  // When absent (legacy / flag-off sessions), fall back to the preferred DG budget.
  const resolvedMaxCalls = planAllocation
    ? planAllocation.maxCalls
    : preferredBudget.maxCalls;
  const resolvedMaxTimeMs = planAllocation
    ? Math.max(planAllocation.maxTimeMs, preferredBudget.maxTimeMs)
    : preferredBudget.maxTimeMs;
  const synthesisCallsReserved = planAllocation?.synthesisCallsReserved ?? SYNTHESIS_CALL_RESERVE;
  const repairCallsReserved = planAllocation?.protectedRepairCallsReserved ?? PROTECTED_REPAIR_CALL_RESERVE;

  const callsRemaining = resolvedMaxCalls - callsConsumed;
  const timeExceeded = elapsedMs > resolvedMaxTimeMs;
  const callsExceeded = callsRemaining <= 0;

  // Determine effective work class. workClass (typed, registry-backed) takes
  // precedence over the legacy currentPhaseIsOptional boolean.
  const effectiveIsOptional =
    workClass === "optional_enrichment" ||
    workClass === "packaging" ||
    (workClass === undefined && currentPhaseIsOptional === true);
  const effectiveIsMandatory =
    workClass === "mandatory_pre_synthesis" ||
    (workClass === undefined && currentPhaseIsOptional === false);

  // Collective plans are heartbeat-governed, not killed by total session age
  // or a historical nominal call cap. The planner has already proven that the
  // current phase can materially affect the answer. Individual provider calls
  // still have their own timeouts and retry limits; this only removes the old
  // aggregate-budget authority to skip or terminate selected cognition.
  if (collectivePlanApplied) {
    return {
      action: "proceed",
      reason: `Collective phase plan: selected phase remains required ` +
        `(consumed=${callsConsumed}, elapsed=${elapsedMs}ms, nominalCalls=${resolvedMaxCalls}, nominalTime=${resolvedMaxTimeMs}ms)`,
    };
  }

  // Time budget exceeded — legacy/non-collective plan behavior.
  if (timeExceeded) {
    return {
      action: "halt_mandatory_budget_exhausted",
      reason: `Time budget of ${resolvedMaxTimeMs}ms exceeded (elapsed=${elapsedMs}ms); terminating`,
    };
  }

  // Synthesis reserve fully exhausted — budget consumed beyond the full ceiling
  // including the synthesis reserve. Nothing more can run safely.
  if (callsConsumed >= resolvedMaxCalls + synthesisCallsReserved) {
    return {
      action: "halt_synthesis_reserve_exhausted",
      reason: `Budget of ${resolvedMaxCalls} calls fully exhausted including synthesis reserve; consumed=${callsConsumed}`,
    };
  }

  // Budget not yet exhausted — apply per-work-class protection.
  if (!callsExceeded) {
    const _mandatoryRemaining = remainingMandatoryModelCalls ?? 0;
    const _phaseMin = phaseMinimumCalls ?? 0;

    if (effectiveIsOptional) {
      // Req 5: Skip optional when remaining calls can't cover synthesis reserve alone.
      if (callsRemaining <= synthesisCallsReserved) {
        return {
          action: "skip_optional",
          reason: `Only ${callsRemaining} calls remain; protecting ${synthesisCallsReserved} for synthesis`,
          callReason: `callsRemaining=${callsRemaining} <= synthesisReserved=${synthesisCallsReserved}`,
        };
      }
      // Req 5: Also skip optional when remaining calls can't cover all mandatory
      // phases + synthesis + repair reserves. This ensures upcoming mandatory phases
      // are never crowded out by optional enrichment.
      const _totalProtected = synthesisCallsReserved + repairCallsReserved + _mandatoryRemaining;
      if (_mandatoryRemaining > 0 && callsRemaining <= _totalProtected) {
        return {
          action: "skip_optional",
          reason: `Only ${callsRemaining} calls remain; ${_mandatoryRemaining} mandatory + ${synthesisCallsReserved} synthesis + ${repairCallsReserved} repair reserved`,
          callReason: `callsRemaining=${callsRemaining} <= mandatory=${_mandatoryRemaining}+synthesis=${synthesisCallsReserved}+repair=${repairCallsReserved}`,
        };
      }
    }

    if (effectiveIsMandatory) {
      // Req 2 + Req 6: Return enter_synthesis (not halt) when the mandatory phase's
      // minimum calls would consume into the synthesis reserve.
      // Ceiling check: callsConsumed + phaseMinimumCalls > resolvedMaxCalls - synthesisCallsReserved
      const nonSynthesisCapacity = resolvedMaxCalls - synthesisCallsReserved;
      if (callsConsumed + _phaseMin > nonSynthesisCapacity) {
        return {
          action: "enter_synthesis",
          reason: `Mandatory phase minimum (${_phaseMin}) would breach synthesis reserve; signaling enter_synthesis ` +
            `(consumed=${callsConsumed}/${resolvedMaxCalls}, synthesisReserved=${synthesisCallsReserved}, ` +
            `nonSynthesisCapacity=${nonSynthesisCapacity})`,
          degradation: {
            kind: "bounded_safe_response",
            reason: `Reserve protection: mandatory phase minimum (${_phaseMin}) exceeds remaining non-synthesis capacity ` +
              `(${Math.max(0, nonSynthesisCapacity - callsConsumed)}); skipping to synthesis`,
          },
        };
      }
    }

    return {
      action: "proceed",
      reason: `${callsRemaining} of ${resolvedMaxCalls} calls remaining (elapsed=${elapsedMs}ms / ${resolvedMaxTimeMs}ms)`,
    };
  }

  // Calls exhausted. Dispatch action depends on session generation.
  //
  // Task #2399 Fix 2: Decision classification (isDecisionSession) is NOT authority to bypass
  // plan enforcement. The only authority for compatibility_mode is isLegacyOrResumedSession —
  // sessions that predate execution-plan sealing and therefore never had a sealed guarantee.
  //
  // New post-2399 sessions with a missing plan must enter synthesis with explicit uncertainty
  // rather than silently continuing unplanned analysis dispatch.
  if (!planAllocation) {
    if (isLegacyOrResumedSession) {
      return {
        action: "compatibility_mode",
        reason: `No sealed plan; legacy or resumed session (no lockedRouteFamily) — bounded compatibility path`,
      };
    }
    // New session (has lockedRouteFamily but sealing failed): force synthesis with typed
    // degradation. Do not allow continued analysis dispatch on an unplanned route.
    return {
      action: "enter_synthesis",
      reason: `No sealed plan for new session (consumed=${callsConsumed}/${resolvedMaxCalls}); transitioning directly to synthesis with explicit uncertainty`,
      degradation: {
        kind: "bounded_safe_response",
        reason: "Execution plan unavailable for new post-2399 session; synthesis dispatch is the safe boundary",
      },
    };
  }

  return {
    action: "halt_mandatory_budget_exhausted",
    reason: `Budget of ${resolvedMaxCalls} calls exceeded (consumed=${callsConsumed}); terminating`,
  };
}

/**
 * Evaluate whether a proposed route adaptation is feasible given the current
 * budget ledger state.
 *
 * When the feasibility invariant is active (`raisedForFeasibility=true`), route
 * adaptations that add mandatory phases may push the route past the synthesis
 * reserve boundary.  This function guards those mutations.
 *
 * Optional-only additions are always allowed (they can be shed if budget runs out).
 *
 * @pure — no side effects; callers emit audit events using the returned reason.
 */
export function evaluateRouteAdaptationFeasibility(params: {
  callsConsumed: number;
  resolvedMaxCalls: number;
  synthesisCallsReserved: number;
  addedPhaseIds: readonly string[];
}): { feasible: boolean; reason: string; callsRequiredByAddedPhases: number } {
  const { callsConsumed, resolvedMaxCalls, synthesisCallsReserved, addedPhaseIds } = params;
  const nonSynthesisCallsRemaining = Math.max(0, resolvedMaxCalls - callsConsumed - synthesisCallsReserved);

  let callsRequiredByAddedPhases = 0;
  for (const phaseId of addedPhaseIds) {
    if (isPhaseMandatoryPreSynthesis(phaseId)) {
      const cost = getPhaseExecutionCost(phaseId);
      callsRequiredByAddedPhases += cost.expectedFreshModelCalls;
    }
    // Optional phases are not counted: they can be shed when budget tightens.
  }

  if (callsRequiredByAddedPhases > nonSynthesisCallsRemaining) {
    return {
      feasible: false,
      reason: `Adaptation adds ${callsRequiredByAddedPhases} mandatory calls but only ${nonSynthesisCallsRemaining} non-synthesis calls remain (consumed=${callsConsumed}/${resolvedMaxCalls}, synthesisReserved=${synthesisCallsReserved})`,
      callsRequiredByAddedPhases,
    };
  }

  return {
    feasible: true,
    reason: `Adaptation adds ${callsRequiredByAddedPhases} mandatory calls; ${nonSynthesisCallsRemaining} non-synthesis calls remain`,
    callsRequiredByAddedPhases,
  };
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Build, hash, and deep-freeze a SessionExecutionPlan.
 *
 * Called by the governor immediately after initial planning and by the
 * additive revision helper after runtime materiality changes phase membership.
 * The returned plan is frozen (Object.freeze) and carries a hash; any
 * downstream mutation will cause validateExecutionPlanHash to return false.
 *
 * Task #2396 extension: accepts optional preferredBudget and featureEnabled.
 * When featureEnabled is true and preferredBudget is provided:
 *   1. Computes ExecutionCostEstimate from the phase route.
 *   2. Raises the budget if mandatory phase calls exceed the preferred cap.
 *   3. Stores costEstimate, budgetAllocation, budgetPolicy in the sealed plan.
 * When featureEnabled is false or preferredBudget is absent, existing behavior
 * is preserved byte-for-byte.
 */
export function buildAndSealExecutionPlan(args: {
  sessionId: number;
  lockedRouteFamily: string;
  effectiveFamily: string | null;
  isDecisionRoute: boolean;
  isPersonalAdvisory: boolean;
  routeAuthoritySource: string;
  domainSubtype?: string | null;
  phaseRoute?: readonly string[];
  phaseEligibility?: readonly PlannedPhase[];
  /** Task #2377: Optional planning-time QG classification. Defaults to level:none when absent. */
  quantitativeGrounding?: QuantitativeGroundingPlan | null;
  /**
   * Task #2396: Preferred budget from the tier/route-override system.
   * Passed by routes.ts at plan-seal time so the feasibility invariant can
   * raise it when mandatory phase calls exceed it.
   * When absent, no budget computation is performed (backward compatible).
   */
  preferredBudget?: { maxCalls: number; maxTimeMs: number; source: "tier_budget" | "route_override" } | null;
  /**
   * Task #2396: Feature flag snapshot from featureFlags.executionPlanBudgetFeasibilityV1.
   * When false or absent, all budget fields in the plan are null.
   */
  featureEnabled?: boolean;
  /**
   * Snapshot that this route came from the canonical collective materiality
   * planner. Selected phases become required and cannot be shed by budget.
   */
  collectivePlanApplied?: boolean;
  /** Internal lineage fields used when reissuing the plan for an additive route revision. */
  planRevision?: number;
  supersedesPlanId?: string | null;
  extensionReason?: string | null;
  createdAt?: string;
  sealedAt?: string;
}): SessionExecutionPlan {
  const sealedAt = args.sealedAt ?? new Date().toISOString();
  const createdAt = args.createdAt ?? sealedAt;
  const isDecision = args.isDecisionRoute;
  const isPAR = args.isPersonalAdvisory;

  const routePolicy: RoutePolicy = {
    synthesisPolicy: isDecision ? "full_ladder" : (isPAR ? "bounded_retry" : "single_shot"),
    certificationEligible: isDecision,
    advisoryRecoveryEnabled: !isDecision,
  };

  // Task #2396 — Compute cost estimate and budget allocation when flag is ON.
  let costEstimate: ExecutionCostEstimate | null = null;
  let budgetAllocation: ExecutionBudgetAllocation | null = null;
  const budgetPolicy = {
    featureEnabled: args.featureEnabled ?? false,
    collectivePlanApplied: args.collectivePlanApplied === true,
  };

  if (args.featureEnabled && args.preferredBudget) {
    const route = args.phaseRoute ? [...args.phaseRoute] : [];
    costEstimate = computeRouteCostEstimate(route, args.collectivePlanApplied === true);

    // Task #2729 — Align the plan's feasibility minimum with the preflight check formula.
    //
    // runDGBudgetPreflightCheck uses estimateMinimumRequiredCalls(route, enabledFeatures):
    //   minimum = route.length + synthesis(1) + ecpe(0|1) + retryReserve(ceil(route.length * 0.2))
    //
    // computeRouteCostEstimate uses a different formula:
    //   minimumRequiredModelCalls = mandatoryModelCalls + SYNTHESIS_CALL_RESERVE(2) + PROTECTED_REPAIR_CALL_RESERVE(1)
    //
    // When optional phases exist or retryReserve matters, the plan's minimum underestimates
    // the preflight minimum, so sealedPlanMaxCalls < preflight minimum and the safety-net
    // bypass in runDGBudgetPreflightCheck fails. Fix: take the max of both formulas before
    // calling deriveAllocatedBudget so sealedPlanMaxCalls >= preflight minimum always.
    //
    // Conservative ECPE assumption (+1) at plan-seal time: evidenceAlignmentEnabled is not
    // yet known at this point; conservatively assuming it's ON ensures the plan budget covers
    // both the ECPE-on and ECPE-off cases (the +1 is harmless when ECPE is actually off).
    const _preflightAlignedMin =
      route.length + 2 + Math.ceil(route.length * 0.2); // +2 = synthesis(1) + ecpe-conservative(1)
    const _alignedEstimate: ExecutionCostEstimate =
      _preflightAlignedMin > costEstimate.minimumRequiredModelCalls
        ? { ...costEstimate, minimumRequiredModelCalls: _preflightAlignedMin }
        : costEstimate;

    budgetAllocation = deriveAllocatedBudget(
      _alignedEstimate,
      args.preferredBudget,
      args.preferredBudget.source,
    );
  }

  // Track phase IDs that were not found in the cost registry (fail-closed defaults applied).
  // Non-empty triggers a phase_cost_missing audit event at the plan-seal site.
  const phasesCostUnresolved: readonly string[] | undefined =
    (costEstimate?.unknownPhaseIds && costEstimate.unknownPhaseIds.length > 0)
      ? costEstimate.unknownPhaseIds
      : undefined;

  // Task #2399: Auto-derive phaseEligibility when the caller does not supply it explicitly.
  //
  //   Caller supplies args.phaseEligibility → use it as-is (explicit > derived).
  //   featureEnabled + phaseRoute present    → derive from phase-cost-registry (v2 plan).
  //   Otherwise                              → empty array (backward-compatible legacy path).
  //
  // The derived set is the authoritative source for reserve-protection in
  // evaluatePhaseBudgetDispatch. Any plan sealed with a non-empty phaseEligibility
  // uses planHashVersion:2 so the hash covers eligibility data.
  const _sealedPhaseRoute = Object.freeze(args.phaseRoute ? [...args.phaseRoute] : []);
  const resolvedPhaseEligibility: readonly PlannedPhase[] = args.phaseEligibility
    ? Object.freeze([...args.phaseEligibility])
    : (args.featureEnabled && _sealedPhaseRoute.length > 0)
      ? _derivePhaseEligibilityFromRoute(_sealedPhaseRoute, args.collectivePlanApplied === true)
      : Object.freeze([]);
  const planHashVersion: 2 | undefined = resolvedPhaseEligibility.length > 0 ? 2 : undefined;

  const partial: Omit<SessionExecutionPlan, "planHash"> = {
    planId: randomUUID(),
    planRevision: args.planRevision,
    supersedesPlanId: args.supersedesPlanId,
    extensionReason: args.extensionReason,
    schemaVersion: 1,
    sessionId: args.sessionId,
    lockedRouteFamily: args.lockedRouteFamily,
    effectiveFamily: args.effectiveFamily,
    isDecisionRoute: args.isDecisionRoute,
    isPersonalAdvisory: args.isPersonalAdvisory,
    routeAuthoritySource: args.routeAuthoritySource,
    domainSubtype: args.domainSubtype ?? null,
    phaseRoute: _sealedPhaseRoute,
    phaseEligibility: resolvedPhaseEligibility,
    planHashVersion,
    routePolicy: Object.freeze(routePolicy),
    createdAt,
    sealedAt,
    quantitativeGrounding: args.quantitativeGrounding ?? _DEFAULT_QG_PLAN,
    costEstimate: costEstimate,
    budgetAllocation: budgetAllocation,
    budgetPolicy: budgetPolicy,
    phasesCostUnresolved,
  };

  const plan: SessionExecutionPlan = Object.freeze({
    ...partial,
    planHash: computeExecutionPlanHash(partial),
  }) as SessionExecutionPlan;

  return plan;
}

/**
 * Verify that a stored plan has not been mutated since sealing.
 *
 * Returns true when the plan's planHash matches the recomputed hash of its
 * canonical content fields. Returns false on any mismatch or if plan is null/undefined.
 */
export function validateExecutionPlanHash(plan: SessionExecutionPlan | null | undefined): boolean {
  if (!plan || typeof plan !== "object") return false;
  if (typeof plan.planHash !== "string" || plan.planHash.length === 0) return false;
  try {
    const { planHash, ...rest } = plan;
    const expected = computeExecutionPlanHash(rest as Omit<SessionExecutionPlan, "planHash">);
    return expected === planHash;
  } catch {
    return false;
  }
}

/**
 * Reissue a valid execution plan for an additive collective-plan revision.
 * Existing phase membership must remain an ordered subsequence of the new
 * route, and every extra candidate phase must be named by the extension.
 * Output-contract policy is copied unchanged; only phase membership,
 * eligibility, feasibility accounting, seal time, and lineage advance.
 */
export function resealExecutionPlanForRouteExtension(
  plan: SessionExecutionPlan,
  args: {
    candidatePhaseIds: readonly string[];
    addedPhaseIds: readonly string[];
    reason: string;
    sealedAt?: string;
    /** Current collective-plan materiality state after the revision. */
    collectivePlanApplied?: boolean;
  },
): SessionExecutionPlan {
  if (!validateExecutionPlanHash(plan)) {
    throw new Error("[EXECUTION_PLAN_EXTENSION_INVALID] existing execution plan hash is invalid");
  }
  if (!args.reason.trim()) {
    throw new Error("[EXECUTION_PLAN_EXTENSION_INVALID] extension reason is required");
  }

  const candidate = args.candidatePhaseIds.map((phaseId) => phaseId.trim());
  if (candidate.length === 0 || candidate.some((phaseId) => !phaseId)) {
    throw new Error("[EXECUTION_PLAN_EXTENSION_INVALID] candidate route contains an empty phase ID");
  }
  if (new Set(candidate).size !== candidate.length) {
    throw new Error("[EXECUTION_PLAN_EXTENSION_INVALID] candidate route contains duplicate phase IDs");
  }

  const existing = [...plan.phaseRoute];
  let existingCursor = 0;
  for (const phaseId of candidate) {
    if (phaseId === existing[existingCursor]) existingCursor++;
  }
  if (existingCursor !== existing.length) {
    throw new Error("[EXECUTION_PLAN_EXTENSION_INVALID] candidate route removed or reordered sealed phases");
  }

  const existingSet = new Set(existing);
  const candidateAdditions = candidate.filter((phaseId) => !existingSet.has(phaseId));
  const requestedAdditions = [...new Set(args.addedPhaseIds.map((phaseId) => phaseId.trim()).filter(Boolean))]
    .filter((phaseId) => !existingSet.has(phaseId));
  if (
    candidateAdditions.length !== requestedAdditions.length ||
    candidateAdditions.some((phaseId) => !requestedAdditions.includes(phaseId))
  ) {
    throw new Error("[EXECUTION_PLAN_EXTENSION_INVALID] candidate route contains an unauthorized phase addition");
  }
  if (candidateAdditions.length === 0) return plan;

  const collectivePlanApplied = args.collectivePlanApplied
    ?? (plan.budgetPolicy?.collectivePlanApplied === true);
  const featureEnabled = plan.budgetPolicy?.featureEnabled === true;
  const priorAllocation = plan.budgetAllocation ?? null;
  const preferredBudget = featureEnabled && priorAllocation
    ? {
        maxCalls: priorAllocation.maxCalls,
        maxTimeMs: priorAllocation.maxTimeMs,
        source: priorAllocation.source === "route_override" ? "route_override" as const : "tier_budget" as const,
      }
    : null;

  return buildAndSealExecutionPlan({
    sessionId: plan.sessionId,
    lockedRouteFamily: plan.lockedRouteFamily,
    effectiveFamily: plan.effectiveFamily,
    isDecisionRoute: plan.isDecisionRoute,
    isPersonalAdvisory: plan.isPersonalAdvisory,
    routeAuthoritySource: plan.routeAuthoritySource,
    domainSubtype: plan.domainSubtype,
    phaseRoute: candidate,
    phaseEligibility: _derivePhaseEligibilityFromRoute(candidate, collectivePlanApplied),
    quantitativeGrounding: plan.quantitativeGrounding,
    preferredBudget,
    featureEnabled,
    collectivePlanApplied,
    planRevision: (plan.planRevision ?? 1) + 1,
    supersedesPlanId: plan.planId,
    extensionReason: args.reason,
    createdAt: plan.createdAt,
    sealedAt: args.sealedAt,
  });
}

/**
 * Construct a plan for a legacy session that predates the execution-plan
 * infrastructure. Uses the best available route signal in priority order:
 * lockedRouteFamily > domainFamily > routeProfile > "general".
 *
 * The resulting plan is sealed the same way as a governor-built plan, so all
 * downstream consumers can handle it identically.
 */
export function createLegacyExecutionPlanAdapter(args: {
  sessionId: number;
  lockedRouteFamily: string | null | undefined;
  domainFamily: string | null | undefined;
  routeProfile: string | null | undefined;
  isDecisionSession: boolean;
}): SessionExecutionPlan {
  const family: string =
    (typeof args.lockedRouteFamily === "string" && args.lockedRouteFamily.length > 0)
      ? args.lockedRouteFamily
      : (typeof args.domainFamily === "string" && args.domainFamily.length > 0)
        ? args.domainFamily
        : (typeof args.routeProfile === "string" && args.routeProfile.length > 0)
          ? args.routeProfile
          : "general";

  const isDecision = _isDecisionFamily(family) || args.isDecisionSession;
  const isPAR = family === "personal_advisory_reflection";

  const source: string =
    (typeof args.lockedRouteFamily === "string" && args.lockedRouteFamily.length > 0)
      ? "lockedRouteFamily"
      : (typeof args.domainFamily === "string" && args.domainFamily.length > 0)
        ? "domainFamily_classifier"
        : (typeof args.routeProfile === "string" && args.routeProfile.length > 0)
          ? "routeProfile_derived"
          : "unclassified";

  return buildAndSealExecutionPlan({
    sessionId: args.sessionId,
    lockedRouteFamily: family,
    effectiveFamily: family,
    isDecisionRoute: isDecision,
    isPersonalAdvisory: isPAR,
    routeAuthoritySource: source,
    domainSubtype: (typeof args.domainFamily === "string" && args.domainFamily.length > 0) ? args.domainFamily : null,
    // Legacy adapter: no preferred budget — feature flag OFF path
    featureEnabled: false,
  });
}

/**
 * Task #2399 — Compute phase completion coverage from the sealed plan.
 *
 * Returns a structured coverage object that the finalization gate and
 * completion reports can use to determine whether the session ran enough
 * mandatory phases to produce a substantive answer.
 *
 * When the plan has no phaseEligibility (legacy plans or feature-off sessions),
 * falls back to counting the completed set against the full route array so the
 * result is still usable by callers.
 *
 * @param plan - Sealed execution plan (may be null/undefined for backward compat).
 * @param completedPhaseIds - Set of phase IDs that completed successfully.
 * @returns Coverage object with ratios and counts.
 */
export function calculatePhaseCompletionCoverage(
  plan: SessionExecutionPlan | null | undefined,
  completedPhaseIds: ReadonlySet<string>,
): {
  requiredCompleted: number;
  requiredTotal: number;
  ratio: number;
  optionalCompleted: number;
  hasEligibilityData: boolean;
} {
  if (!plan) {
    return {
      requiredCompleted: 0,
      requiredTotal: 0,
      ratio: 0,
      optionalCompleted: 0,
      hasEligibilityData: false,
    };
  }

  // Path 1: Plan has phaseEligibility (v2 plans, Task #2399).
  if (plan.phaseEligibility && plan.phaseEligibility.length > 0) {
    const required = plan.phaseEligibility.filter(pe => pe.eligibility === "required");
    const optional = plan.phaseEligibility.filter(pe => pe.eligibility === "optional");
    const requiredCompleted = required.filter(pe => completedPhaseIds.has(pe.phaseId)).length;
    const optionalCompleted = optional.filter(pe => completedPhaseIds.has(pe.phaseId)).length;
    const requiredTotal = required.length;
    return {
      requiredCompleted,
      requiredTotal,
      ratio: requiredTotal > 0 ? requiredCompleted / requiredTotal : 1,
      optionalCompleted,
      hasEligibilityData: true,
    };
  }

  // Path 2: Fallback to phaseRoute (legacy / feature-off plans).
  if (plan.phaseRoute && plan.phaseRoute.length > 0) {
    const total = plan.phaseRoute.length;
    const completed = plan.phaseRoute.filter(phaseId => completedPhaseIds.has(phaseId)).length;
    return {
      requiredCompleted: completed,
      requiredTotal: total,
      ratio: total > 0 ? completed / total : 1,
      optionalCompleted: 0,
      hasEligibilityData: false,
    };
  }

  return {
    requiredCompleted: 0,
    requiredTotal: 0,
    ratio: 0,
    optionalCompleted: 0,
    hasEligibilityData: false,
  };
}
