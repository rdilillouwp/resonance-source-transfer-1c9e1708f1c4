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
} from "./types";
import { getPhaseExecutionCost, isPhaseMandatoryPreSynthesis, isKnownPhase } from "./phase-cost-registry";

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
function _computePlanHash(plan: Omit<SessionExecutionPlan, "planHash">): string {
  const canonical = JSON.stringify({
    planId: plan.planId,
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
 * Task #2396 — Compute aggregated cost estimate from a phase route.
 *
 * Uses the phase-cost-registry to classify each phase as mandatory_pre_synthesis
 * or optional_enrichment, then sums expected model calls and derives the minimum
 * required budget (mandatory + synthesis reserve + repair reserve).
 *
 * retryReserve adds 20% of mandatory calls to account for provider retries.
 */
export function computeRouteCostEstimate(route: readonly string[]): ExecutionCostEstimate {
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
    if (cost.criticality === "mandatory_pre_synthesis") {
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

// ── Task #2396 — Runtime enforcement helpers ─────────────────────────────────

/**
 * Evaluate whether the DG loop should dispatch the next phase, skip it, or
 * halt — based on the current budget ledger state and the resolved plan budget.
 *
 * Replaces the legacy `_isDecisionSessionForBudget` / `governor_budget_exempt_decision`
 * exemption pattern with a typed, auditable decision.  The compatibility_mode
 * action preserves the legacy decision-session behaviour for sessions where the
 * feasibility invariant was NOT active (flag OFF or route already feasible).
 *
 * @pure — no side effects; callers emit audit events using the returned reason.
 */
export function evaluatePhaseBudgetDispatch(params: {
  callsConsumed: number;
  elapsedMs: number;
  planAllocation: ExecutionBudgetAllocation | null | undefined;
  preferredBudget: { maxCalls: number; maxTimeMs: number };
  isDecisionSession: boolean;
  currentPhaseIsOptional?: boolean;
}): PhaseBudgetDispatchDecision {
  const {
    callsConsumed,
    elapsedMs,
    planAllocation,
    preferredBudget,
    isDecisionSession,
    currentPhaseIsOptional,
  } = params;

  const raisedForFeasibility = planAllocation?.raisedForFeasibility === true;
  const resolvedMaxCalls = (raisedForFeasibility && planAllocation)
    ? planAllocation.maxCalls
    : preferredBudget.maxCalls;
  const resolvedMaxTimeMs = (raisedForFeasibility && planAllocation)
    ? Math.max(planAllocation.maxTimeMs, preferredBudget.maxTimeMs)
    : preferredBudget.maxTimeMs;
  const synthesisCallsReserved = planAllocation?.synthesisCallsReserved ?? SYNTHESIS_CALL_RESERVE;

  const callsRemaining = resolvedMaxCalls - callsConsumed;
  const timeExceeded = elapsedMs > resolvedMaxTimeMs;
  const callsExceeded = callsRemaining <= 0;

  // Budget not yet exhausted — check whether to skip an optional phase.
  if (!callsExceeded && !timeExceeded) {
    if (currentPhaseIsOptional && callsRemaining <= synthesisCallsReserved) {
      return {
        action: "skip_optional",
        reason: `Only ${callsRemaining} calls remain; protecting ${synthesisCallsReserved} for synthesis`,
        callReason: `callsRemaining=${callsRemaining} <= synthesisReserved=${synthesisCallsReserved}`,
      };
    }
    return {
      action: "proceed",
      reason: `${callsRemaining} of ${resolvedMaxCalls} calls remaining (elapsed=${elapsedMs}ms / ${resolvedMaxTimeMs}ms)`,
    };
  }

  // Synthesis reserve exhausted (consumed more than the full ceiling + reserve).
  if (callsConsumed >= resolvedMaxCalls + synthesisCallsReserved) {
    return {
      action: "halt_synthesis_reserve_exhausted",
      reason: `Budget of ${resolvedMaxCalls} calls fully exhausted including synthesis reserve; consumed=${callsConsumed}`,
    };
  }

  // Plan feasibility raise was active: terminate unconditionally — all mandatory
  // work was accommodated in the raised budget; exceeding it means we are done.
  if (raisedForFeasibility) {
    return {
      action: "halt_mandatory_budget_exhausted",
      reason: callsExceeded
        ? `Plan-raised budget of ${resolvedMaxCalls} calls exhausted (consumed=${callsConsumed}); mandatory phase work complete`
        : `Time budget of ${resolvedMaxTimeMs}ms exceeded (elapsed=${elapsedMs}ms); terminating`,
    };
  }

  // Non-decision session with preferred budget exceeded: terminate.
  if (!isDecisionSession) {
    return {
      action: "halt_mandatory_budget_exhausted",
      reason: `Preferred budget of ${resolvedMaxCalls} calls exceeded (consumed=${callsConsumed}); non-decision session`,
    };
  }

  // Decision session with no feasibility raise: compatibility mode — preserve
  // the legacy decision-delivery guarantee when the flag was OFF or unnecessary.
  return {
    action: "compatibility_mode",
    reason: `Decision session budget exceeded (consumed=${callsConsumed}/${resolvedMaxCalls}) but feasibility invariant not active; preserving legacy decision-delivery guarantee`,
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
 * Called by the governor immediately after route locking. The returned plan
 * is frozen (Object.freeze) and carries a hash; any downstream mutation will
 * cause validateExecutionPlanHash to return false.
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
}): SessionExecutionPlan {
  const now = new Date().toISOString();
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
  const budgetPolicy = { featureEnabled: args.featureEnabled ?? false };

  if (args.featureEnabled && args.preferredBudget) {
    const route = args.phaseRoute ? [...args.phaseRoute] : [];
    costEstimate = computeRouteCostEstimate(route);
    budgetAllocation = deriveAllocatedBudget(
      costEstimate,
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

  const partial: Omit<SessionExecutionPlan, "planHash"> = {
    planId: randomUUID(),
    schemaVersion: 1,
    sessionId: args.sessionId,
    lockedRouteFamily: args.lockedRouteFamily,
    effectiveFamily: args.effectiveFamily,
    isDecisionRoute: args.isDecisionRoute,
    isPersonalAdvisory: args.isPersonalAdvisory,
    routeAuthoritySource: args.routeAuthoritySource,
    domainSubtype: args.domainSubtype ?? null,
    phaseRoute: Object.freeze(args.phaseRoute ? [...args.phaseRoute] : []),
    phaseEligibility: Object.freeze(args.phaseEligibility ? [...args.phaseEligibility] : []),
    routePolicy: Object.freeze(routePolicy),
    createdAt: now,
    sealedAt: now,
    quantitativeGrounding: args.quantitativeGrounding ?? _DEFAULT_QG_PLAN,
    costEstimate: costEstimate,
    budgetAllocation: budgetAllocation,
    budgetPolicy: budgetPolicy,
    phasesCostUnresolved,
  };

  const plan: SessionExecutionPlan = Object.freeze({
    ...partial,
    planHash: _computePlanHash(partial),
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
    const expected = _computePlanHash(rest as Omit<SessionExecutionPlan, "planHash">);
    return expected === planHash;
  } catch {
    return false;
  }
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
