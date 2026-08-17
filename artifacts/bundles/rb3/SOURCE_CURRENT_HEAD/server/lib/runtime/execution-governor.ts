// ═══════════════════════════════════════════════════════════════════════════
// EXECUTION GOVERNOR — SOLE ROUTING AND EXECUTION AUTHORITY
//
// Task #759: This module is the single Governor. All routing, tier
// classification, phase-skip, route adaptation, and budget decisions are
// made here. No other module may claim routing authority.
//
// Helpers used by the Governor (each documented as "GOVERNOR HELPER" in
// its header):
//   - decision-route-authority.ts  → decision-input classification + decision
//                                    phase-route enforcement (helper rules)
//   - route-families.ts            → 5-family route classification +
//                                    contamination rules
//   - cognitive-router.ts          → maps GovernorTier → cognitive intensity
//   - route-audit-logger.ts        → records per-phase routing trace
//   - server/lib/route-governance.ts → static route constants, scoring,
//                                      protected-category tables (pure data)
//
// phase-controller.ts is the runtime execution loop; it consumes Governor
// decisions but does not make them.
//
// Task #1052 step 4 (#779): the runtime delegate-registration pattern
// (registerLegacyRouteDelegates + _legacyDetect/_legacyAdapt/_legacyApply
// slots that threw on first call until routes.ts wired them) was removed.
// detectPhaseRoute / evaluateRouteAdaptation / applyRouteAdaptation now
// live in `./route-detection` and are imported directly at module load,
// so the Governor can be exercised end-to-end without a one-time
// registration step. Behavior is identical — the helpers were moved, not
// rewritten.
// ═══════════════════════════════════════════════════════════════════════════

import type { DecisionState } from "./decision-state";
import { evaluateSufficiency, evaluateTerminalExit, isPsychEligibleInput, isEnhancingPhase } from "./sufficiency-gate";
import { logSessionEvent, logTelemetryEvent } from "./audit-logger";
import { classifyDecisionInput, enforceDecisionRoute, applyDecisionRouteAuthority, validateDecisionRouteAuthority, isAllowedForDecision, getPhaseFamily, type PhaseFamily, type DecisionClassification, type RouteAuthoritySource, DECISION_CORE_PHASES } from "./decision-route-authority";
import { isRequiredPhase, getPhaseClassification, resolveCanonicalRouteAuthority } from "./phase-classification";
import { classifyDomainRoute, DOMAIN_HARD_EXCLUSIONS } from "./deep-shield";
import { detectPhaseRoute, evaluateRouteAdaptation, applyRouteAdaptation } from "./route-detection";
import { classifyRouteFamily } from "./route-families";
import { type RoutingDecisionTrace, inferTierFromPhaseCount } from "../route-governance";

// Local copy for sync access in governorAdaptRoute
const _domainHardExclusions: Record<string, string[]> = DOMAIN_HARD_EXCLUSIONS;

export interface RouteAdaptation {
  added: string[];
  removed: string[];
  reasons: string[];
}

export type ComplexityTier = "express" | "low-depth" | "standard" | "deep";

export interface RouteDetectionResult {
  profile: "full" | "creative" | "analysis" | "psych" | "express";
  phaseIds: string[];
  rationale: string[];
  complexityTier: ComplexityTier;
  routeMutationLog: Record<string, unknown> | null | undefined;
  /** Typed collective plan; populated by governorDetectRoute when collective routing is active. */
  collectivePhasePlan?: import("./collective-phase-plan").CollectivePhasePlan | null;
  [key: string]: unknown;
  routeDepthLabel: string;
}

// Task #1052 step 4 (#779): the LegacyDetect/Adapt/Apply slot types and the
// `registerLegacyRouteDelegates` runtime registration entry point were
// removed. The same helpers are imported directly from `./route-detection`
// (see import block above) and the Governor calls them inline.
// Task #1459 (#779): verified cleanup complete — no remaining legacy
// delegate registration call sites anywhere in the codebase.

export type GovernorTier = "LOW" | "MEDIUM" | "HIGH";

export const GOVERNOR_CONFIG_VERSION = 1;

export interface ClassifierWeights {
  w1_input_length: number;
  w2_constraint_count: number;
  w3_entity_count: number;
  w4_ambiguity_score: number;
  w5_domain_flag: number;
}

function parseEnvFloat(key: string, fallback: number): number {
  const val = process.env[key];
  if (val == null || val === "") return fallback;
  const parsed = parseFloat(val);
  return isNaN(parsed) ? fallback : parsed;
}

export const DEFAULT_CLASSIFIER_WEIGHTS: ClassifierWeights = {
  w1_input_length: parseEnvFloat("GOVERNOR_W1_INPUT_LENGTH", 0.15),
  w2_constraint_count: parseEnvFloat("GOVERNOR_W2_CONSTRAINT_COUNT", 0.20),
  w3_entity_count: parseEnvFloat("GOVERNOR_W3_ENTITY_COUNT", 0.15),
  w4_ambiguity_score: parseEnvFloat("GOVERNOR_W4_AMBIGUITY_SCORE", 0.25),
  w5_domain_flag: parseEnvFloat("GOVERNOR_W5_DOMAIN_FLAG", 0.25),
};

export interface TierThresholds {
  lowCeiling: number;
  highFloor: number;
  version: number;
}

export const DEFAULT_TIER_THRESHOLDS: TierThresholds = {
  lowCeiling: parseEnvFloat("GOVERNOR_LOW_CEILING", 0.08),
  highFloor: parseEnvFloat("GOVERNOR_HIGH_FLOOR", 0.55),
  version: GOVERNOR_CONFIG_VERSION,
};

export interface ExecutionBudget {
  maxCalls: number;
  maxTimeMs: number;
}

export const TIER_BUDGETS: Record<GovernorTier, ExecutionBudget> = {
  LOW: { maxCalls: 8, maxTimeMs: 120_000 },
  // Collective plans routinely contain the shared spine plus one or more
  // specialist overlays. Budget may not silently become a phase-selection
  // mechanism, so MEDIUM/HIGH are sized for the largest legitimate plans.
  MEDIUM: { maxCalls: 48, maxTimeMs: 1_800_000 },
  HIGH: { maxCalls: 80, maxTimeMs: 3_600_000 },
};

export const EXPRESS_BUDGET_OVERRIDE: ExecutionBudget = { maxCalls: 8, maxTimeMs: 120_000 };

// Task #2002 — PAR DG budget cap (policy-gated).
// Task #2358 — Renamed to EFFECTIVE_ROUTE_DG_BUDGET_OVERRIDES; lookup key changed
//   from raw `lockedRouteFamily` to `authority.effectiveFamily` (which now incorporates
//   the `domainFamily` signal introduced by Task #2356). The override is applied ONLY
//   when `routeAuthoritySource` is `lockedRouteFamily` or `domainFamily_classifier` —
//   `routeProfile_derived` must never trigger the PAR cap (policy from Task #2002).
//
// Maps effectiveFamily → a DG execution budget override that takes precedence
// over the tier budget inside getDGExecutionBudget. Applies only to the DG phase.
// Non-DG phase budget functions (getExecutionBudget, getSynthesisBudget) are
// completely unaffected by this map.
//
// Policy values (project-owner confirmed, canonical source):
//   personal_advisory_reflection: maxCalls=8, maxTimeMs=120_000
//   Applies regardless of tier (LOW/MEDIUM/HIGH all receive the same cap).
//   Rationale: reuses TIER_BUDGETS.LOW — prevents MEDIUM/HIGH PAR sessions from
//   inheriting ethics-sized DG budgets. LOW sessions already receive this budget
//   so the cap has no effect on them.
//
// IMPORTANT: routeProfile must never be used as a lookup key here. Only the
// canonical effectiveFamily (when derived from lockedRouteFamily or domainFamily)
// is a valid lookup key.
export const EFFECTIVE_ROUTE_DG_BUDGET_OVERRIDES: Partial<Record<string, ExecutionBudget>> = {
  personal_advisory_reflection: { maxCalls: 8, maxTimeMs: 120_000 },
};

// Backward-compatible alias. External consumers that import LOCKED_ROUTE_FAMILY_DG_BUDGET_OVERRIDES
// continue to compile and read the same map without changes (e.g. legacy-execution-mode-value.test.ts).
export const LOCKED_ROUTE_FAMILY_DG_BUDGET_OVERRIDES = EFFECTIVE_ROUTE_DG_BUDGET_OVERRIDES;

// ─── Task #2358 — Budget sufficiency helpers ──────────────────────────────────

/**
 * Runtime feature flags that affect the minimum number of LLM calls required
 * to complete a session. Used by `estimateMinimumRequiredCalls`.
 */
export interface EnabledFeatures {
  /** Whether the Evidence-Claim-Point Evaluation (ECPE) pipeline is active.
   *  When true, at least one additional LLM call is required for evidence alignment. */
  evidenceAlignmentEnabled: boolean;
}

/** Per-component breakdown returned by `estimateMinimumRequiredCalls`. */
export interface EstimateMinimumRequiredCallsBreakdown {
  /** Number of phase calls in the route (one LLM call each). */
  phases: number;
  /** Synthesis call (always 1). */
  synthesis: number;
  /** Evidence alignment call when ECPE is active; 0 otherwise. */
  evidenceAlignment: number;
  /** Reserve for per-phase retry attempts (ceil(phases * 0.2)). */
  retryReserve: number;
  /** Continuation overhead for multi-turn phases (currently 0). */
  continuations: number;
}

export interface EstimateMinimumRequiredCallsResult {
  /** Total minimum calls needed to run this route successfully once. */
  minimum: number;
  breakdown: EstimateMinimumRequiredCallsBreakdown;
}

/**
 * Task #2358 — Pure function that estimates the minimum number of LLM calls
 * required to execute `route` to completion.
 *
 * Counts: phase calls + synthesis (1) + evidence alignment (if enabled) +
 * retry reserve (20% of phases, rounded up) + continuation overhead (0).
 *
 * Never throws. Does not emit audit events. Safe to call from any context.
 */
export function estimateMinimumRequiredCalls(
  route: string[],
  enabledFeatures: EnabledFeatures,
): EstimateMinimumRequiredCallsResult {
  const phases = route.length;
  const synthesis = 1;
  const evidenceAlignment = enabledFeatures.evidenceAlignmentEnabled ? 1 : 0;
  const retryReserve = Math.ceil(phases * 0.2);
  const continuations = 0;
  const minimum = phases + synthesis + evidenceAlignment + retryReserve + continuations;
  return {
    minimum,
    breakdown: { phases, synthesis, evidenceAlignment, retryReserve, continuations },
  };
}

/**
 * Task #2358 — Non-throwing helper that asserts the dispatch family, budget policy
 * family, and effective family are mutually consistent.
 *
 * Returns `{ compatible: true }` when all three match. On mismatch, emits a
 * `route_budget_authority_mismatch` audit event (fire-and-forget) and returns
 * `{ compatible: false }`. Never throws.
 */
export function assertRouteBudgetCompatibility(args: {
  effectiveFamily: string | null;
  dispatchedPhaseFamily: string | null;
  budgetPolicyFamily: string | null;
  sessionId: number;
}): { compatible: boolean } {
  const { effectiveFamily, dispatchedPhaseFamily, budgetPolicyFamily, sessionId } = args;
  const compatible =
    effectiveFamily === dispatchedPhaseFamily && effectiveFamily === budgetPolicyFamily;
  if (!compatible) {
    logSessionEvent(sessionId, "route_budget_authority_mismatch", {
      effectiveFamily,
      dispatchedPhaseFamily,
      budgetPolicyFamily,
      reason: "route family mismatch between dispatch, budget policy, and effective authority",
    }).catch((err: unknown) => {
      console.warn(
        "[execution-governor] route_budget_authority_mismatch audit failed:",
        err instanceof Error ? err.message : String(err),
      );
    });
  }
  return { compatible };
}

/** Discriminated result of `evaluateDGBudgetSufficiency`. */
export type DGBudgetPreflightResult =
  | { ok: true; budget: ExecutionBudget }
  | { ok: false; reconstructed: true; budget: ExecutionBudget; estimate: EstimateMinimumRequiredCallsResult }
  | {
      ok: false;
      reconstructed: false;
      estimate: EstimateMinimumRequiredCallsResult;
      budget: ExecutionBudget;
      reconstructedBudget: ExecutionBudget;
      errorClass: "BudgetInfrastructureFailure";
      failureReason: "budget_insufficient_for_route";
    };

/**
 * Task #2358 — Evaluate whether `budget` is sufficient to run `route` once.
 *
 * 1. Estimate the minimum required calls via `estimateMinimumRequiredCalls`.
 * 2. If `budget.maxCalls >= estimate.minimum` → `{ ok: true }`.
 * 3. Otherwise: reconstruct a budget using `reconstructedBudget` (caller supplies
 *    a re-resolved budget after consulting all canonical signals).
 *    - If the reconstructed budget IS sufficient → `{ ok: false, reconstructed: true }`.
 *    - If still insufficient → `{ ok: false, reconstructed: false, errorClass: "BudgetInfrastructureFailure" }`.
 *
 * Never throws. Does not emit audit events (caller is responsible for that).
 */
export function evaluateDGBudgetSufficiency(
  budget: ExecutionBudget,
  reconstructedBudget: ExecutionBudget,
  route: string[],
  enabledFeatures: EnabledFeatures,
): DGBudgetPreflightResult {
  const estimate = estimateMinimumRequiredCalls(route, enabledFeatures);
  if (budget.maxCalls >= estimate.minimum) {
    return { ok: true, budget };
  }
  if (reconstructedBudget.maxCalls >= estimate.minimum) {
    return { ok: false, reconstructed: true, budget: reconstructedBudget, estimate };
  }
  return {
    ok: false,
    reconstructed: false,
    estimate,
    budget,
    reconstructedBudget,
    errorClass: "BudgetInfrastructureFailure",
    failureReason: "budget_insufficient_for_route",
  };
}

// ─── Task #2358 — DG budget preflight orchestrator ────────────────────────────

/**
 * Injectable dependencies for `runDGBudgetPreflightCheck`.
 * Decoupled from concrete storage types to remain unit-testable without a real
 * database or storage instance.
 */
export interface DGBudgetPreflightDeps {
  /**
   * Called fire-and-forget to record audit events.
   * Implementations must never throw; the orchestrator catches and warns.
   */
  createAuditLog: (args: {
    sessionId: number;
    action: string;
    details?: Record<string, unknown>;
  }) => Promise<unknown>;
  /**
   * Called when the DG budget is permanently insufficient for the route.
   * The implementation is responsible for building and persisting the withheld
   * terminal outcome. On failure the orchestrator falls back to canonical terminal closure.
   */
  terminateSession: (details: {
    errorClass: string;
    failureReason: string;
    required: number;
    available: number;
    reconstructed: number;
    traceId: string;
  }) => Promise<void>;
  /**
   * Called fire-and-forget when reconstruction succeeds, to persist the
   * reconstruction decision onto the session's adaptive-intelligence state.
   * Safe to ignore failures.
   */
  patchAdaptiveIntelligence: (
    sessionId: number,
    patch: Record<string, unknown>,
  ) => Promise<void>;
  /**
   * Optional override for the budget computation function.
   * When absent, the real `getDGExecutionBudget` is used.
   * Provide a mock only in unit tests — do not supply in production callers.
   */
  computeBudget?: (
    tier: GovernorTier,
    lockedRouteFamily: string | null | undefined,
    opts?: {
      sessionId?: number;
      isDecisionSession?: boolean;
      domainFamily?: string | null;
      routeProfile?: string | null;
    },
  ) => ExecutionBudget;
}

export interface DGBudgetPreflightParams {
  sessionId: number;
  tier: GovernorTier;
  lockedRouteFamily: string | null;
  domainFamily: string | null;
  /**
   * Secondary fallback signal. Lower precedence than `lockedRouteFamily` and
   * `domainFamily` in `resolveCanonicalRouteAuthority`. Consulted for both audit
   * attribution and the reconstruction budget pass.
   */
  routeProfile: string | null;
  isDecisionSession: boolean;
  enabledFeatures: EnabledFeatures;
  phaseRoute: string[];
  /**
   * When true, lockedRouteFamily=personal_advisory_reflection was written by a
   * read-only psychology shadow-capability assessment that never added psych phases
   * to the execution plan — the lock is observational, not canonical.
   * Defense in depth: also set by the caller when the session's DB routeFamily
   * column disagrees with the AI blob's lockedRouteFamily.
   *
   * Effect: the PAR DG budget cap (maxCalls=8) is bypassed; the tier budget is
   * used instead.  Genuine PAR sessions (psychShadowOnlyLock=false or absent) are
   * unaffected.
   */
  psychShadowOnlyLock?: boolean;
  /**
   * maxCalls from the sealed execution plan's budgetAllocation.  When present and
   * positive, the plan's deriveAllocatedBudget feasibility verification at dispatch
   * time is treated as authoritative.  The preflight uses the larger of this value
   * and the tier-cap budget, eliminating false budget-insufficient-for-route exits
   * on sessions where the plan already raised the budget above the route cap.
   */
  sealedPlanMaxCalls?: number | null;
  deps: DGBudgetPreflightDeps;
}

export type DGPreflightVerdict =
  | { verdict: "pass" }
  | { verdict: "reconstructed"; reconstructedMaxCalls: number }
  | { verdict: "withheld"; traceId: string };

/**
 * Task #2358 — DG budget preflight orchestrator.
 *
 * Verifies that the budget assigned to this session can cover the full phase
 * route before any phase executes. A mismatch is a configuration defect, not
 * a transient runtime error.
 *
 * Audit ordering guarantee: `budget_insufficient_for_route` is always emitted
 * BEFORE the reconstruction attempt, so the event fires on every insufficiency
 * path regardless of whether reconstruction succeeds.
 *
 * Authority resolution uses all three canonical signals (lockedRouteFamily,
 * domainFamily, routeProfile) for accurate audit attribution.
 *
 * Never throws. Uses injectable deps for testability.
 */
export async function runDGBudgetPreflightCheck(
  params: DGBudgetPreflightParams,
): Promise<DGPreflightVerdict> {
  const {
    sessionId,
    tier,
    lockedRouteFamily,
    domainFamily,
    routeProfile,
    isDecisionSession,
    enabledFeatures,
    phaseRoute,
    deps,
  } = params;

  const _computeBudget = deps.computeBudget ?? getDGExecutionBudget;

  // ── Shadow-only psych lock bypass ────────────────────────────────────────
  // When lockedRouteFamily=PAR was set by a read-only shadow assessment (no
  // psych phases were added to the execution plan), the PAR budget cap must not
  // apply.  Null out the family for budget computation only; the real value is
  // preserved for audit attribution throughout the rest of this function.
  const _isShadowPsychLock =
    params.psychShadowOnlyLock === true &&
    lockedRouteFamily === "personal_advisory_reflection";
  const _budgetLockedFamily = _isShadowPsychLock ? null : lockedRouteFamily;

  // ── Sealed plan budget authority ─────────────────────────────────────────
  // The sealed execution plan ran deriveAllocatedBudget at dispatch time with
  // access to the full phase cost registry.  Its budgetAllocation.maxCalls is
  // the feasibility-verified floor.  When present, use the larger of the sealed
  // plan value and the tier-cap budget so the preflight never blocks a session
  // that the plan already approved.
  const _sealedMaxCalls =
    typeof params.sealedPlanMaxCalls === "number" && params.sealedPlanMaxCalls > 0
      ? params.sealedPlanMaxCalls
      : null;

  // Primary budget — without routeProfile secondary signal.
  const _primaryBudget = _computeBudget(tier, _budgetLockedFamily, {
    sessionId,
    isDecisionSession,
    domainFamily,
  });
  // Effective cap: prefer the sealed plan allocation when it covers more calls.
  const _effectivePrimaryMaxCalls =
    _sealedMaxCalls !== null && _sealedMaxCalls > _primaryBudget.maxCalls
      ? _sealedMaxCalls
      : _primaryBudget.maxCalls;

  const _estimate = estimateMinimumRequiredCalls(phaseRoute, enabledFeatures);

  if (_effectivePrimaryMaxCalls >= _estimate.minimum) {
    if (_isShadowPsychLock || _sealedMaxCalls !== null) {
      // Emit observability event when a bypass drove the pass verdict so that
      // any future regression is immediately visible in the audit trail.
      deps.createAuditLog({
        sessionId,
        action: "dg_budget_preflight_bypass",
        details: {
          verdict: "pass",
          bypassReason: _isShadowPsychLock
            ? "psych_shadow_only_lock"
            : "sealed_plan_authoritative",
          psychShadowOnlyLock: params.psychShadowOnlyLock ?? false,
          sealedPlanMaxCalls: _sealedMaxCalls,
          effectivePrimaryMaxCalls: _effectivePrimaryMaxCalls,
          primaryBudgetMaxCalls: _primaryBudget.maxCalls,
          requiredMinimum: _estimate.minimum,
          lockedRouteFamily,
          tier,
        },
      }).catch(() => { /* diagnostic — must not throw */ });
    }
    return { verdict: "pass" };
  }

  // Primary budget is insufficient (both _primaryBudget and _effectivePrimaryMaxCalls
  // checked above). Resolve canonical authority with all three signals for audit.
  const _authority = resolveCanonicalRouteAuthority({
    lockedRouteFamily,
    domainFamily,
    isDecisionSession,
    routeProfile,
  });
  const _effectiveFamily = _authority.effectiveFamily ?? null;
  const _traceId = `budget-preflight-${sessionId}-${Date.now()}`;

  // Reconstruction budget — adds routeProfile as secondary fallback.
  // Uses _budgetLockedFamily so shadow-only psych lock is still excluded here.
  const _reconstructedBudget = _computeBudget(tier, _budgetLockedFamily, {
    sessionId,
    isDecisionSession,
    domainFamily,
    routeProfile,
  });

  // Step 1: Emit budget_insufficient_for_route FIRST — always, before reconstruction.
  // The audit event must fire on every insufficiency path regardless of outcome.
  deps.createAuditLog({
    sessionId,
    action: "budget_insufficient_for_route",
    details: {
      requiredMinimum: _estimate.minimum,
      availableBudget: _primaryBudget.maxCalls,
      effectivePrimaryMaxCalls: _effectivePrimaryMaxCalls,
      sealedPlanMaxCalls: _sealedMaxCalls,
      psychShadowOnlyLock: params.psychShadowOnlyLock ?? false,
      effectiveFamily: _effectiveFamily,
      routePhases: phaseRoute,
      enabledFeatures,
      reconstructedMaxCalls: _reconstructedBudget.maxCalls,
      tier,
      debugTraceId: _traceId,
    },
  }).catch((e: unknown) => {
    console.warn(
      `[PREFLIGHT] Session ${sessionId}: budget_insufficient_for_route audit failed:`,
      e instanceof Error ? e.message : String(e),
    );
  });

  // Step 2: Check if reconstruction resolves the insufficiency.
  if (_reconstructedBudget.maxCalls >= _estimate.minimum) {
    deps.patchAdaptiveIntelligence(sessionId, {
      dgBudgetPreflightReconstructed: true,
      dgBudgetPreflightReconstructedMaxCalls: _reconstructedBudget.maxCalls,
    }).catch((e: unknown) => {
      console.warn(
        `[PREFLIGHT] Session ${sessionId}: patchAdaptiveIntelligence (reconstruction) failed:`,
        e instanceof Error ? e.message : String(e),
      );
    });
    deps.createAuditLog({
      sessionId,
      action: "budget_preflight_reconstructed",
      details: {
        requiredMinimum: _estimate.minimum,
        availableBudget: _primaryBudget.maxCalls,
        reconstructedMaxCalls: _reconstructedBudget.maxCalls,
        effectiveFamily: _effectiveFamily,
        routePhases: phaseRoute,
        enabledFeatures,
        tier,
      },
    }).catch((e: unknown) => {
      console.warn(
        `[PREFLIGHT] Session ${sessionId}: budget_preflight_reconstructed audit failed:`,
        e instanceof Error ? e.message : String(e),
      );
    });
    return { verdict: "reconstructed", reconstructedMaxCalls: _reconstructedBudget.maxCalls };
  }

  // Step 3: Both budgets insufficient — terminate the session cleanly.
  try {
    await deps.terminateSession({
      errorClass: "BudgetInfrastructureFailure",
      failureReason: "budget_insufficient_for_route",
      required: _estimate.minimum,
      available: _primaryBudget.maxCalls,
      reconstructed: _reconstructedBudget.maxCalls,
      traceId: _traceId,
    });
  } catch (persistErr: unknown) {
    console.warn(
      `[PREFLIGHT] Session ${sessionId}: terminateSession failed, falling back to canonical terminal closure:`,
      persistErr instanceof Error ? persistErr.message : String(persistErr),
    );
    const { ensureCanonicalTerminalClosure } = await import("./terminal-closure");
    await ensureCanonicalTerminalClosure({
      sessionId,
      reason: "fast_fail_gate",
      source: "execution_governor_budget_preflight",
      originalError: persistErr,
    });
  }

  return { verdict: "withheld", traceId: _traceId };
}

export type SynthesisPolicy = "single_shot" | "bounded_retry" | "full_ladder";

export interface SynthesisBudget {
  policy: SynthesisPolicy;
  maxAttempts: number;
  uncertaintyFallback: boolean;
}

export const TIER_SYNTHESIS_BUDGETS: Record<GovernorTier, SynthesisBudget> = {
  LOW: { policy: "single_shot", maxAttempts: 1, uncertaintyFallback: true },
  MEDIUM: { policy: "bounded_retry", maxAttempts: 3, uncertaintyFallback: true },
  HIGH: { policy: "full_ladder", maxAttempts: 5, uncertaintyFallback: false },
};

// Task #1075 — defense-in-depth for `getSynthesisBudget`. The downstream
// consumers in `final-answer-synthesizer.ts` (the four `attemptCount >=
// governorMaxAttempts` guards around lines 7074/7180/7242/7304) compare
// against `TIER_SYNTHESIS_BUDGETS[tier].maxAttempts`. Today this is
// type-safe because `GovernorTier` is the literal union "LOW" | "MEDIUM"
// | "HIGH", but if any future refactor allowed a non-union string to
// reach the lookup, `maxAttempts` would silently become `undefined` and
// `number >= undefined` is always `false` — so every budget guard would
// pass through and the synthesis loop would have no upper bound. That is
// the same shape as the #1072 silent-skip bug, just defended today only
// by TypeScript at compile time.
//
// `SAFE_DEFAULT_SYNTHESIS_TIER` is the documented fallback used by
// `getSynthesisBudget` when the lookup key is not a known tier. LOW is
// chosen because it is the most conservative budget (single_shot, 1
// attempt) — failing safe means failing toward fewer attempts, not more.
export const SAFE_DEFAULT_SYNTHESIS_TIER: GovernorTier = "LOW";

// Task #1076 — defense-in-depth fallback used by `getExecutionBudget`
// and `checkBudgetExceeded` when the lookup key is not a known tier.
// LOW is chosen for the same reason as `SAFE_DEFAULT_SYNTHESIS_TIER`:
// it is the most conservative execution budget (8 calls / 120 s), so
// failing safe means failing toward fewer model calls and a tighter
// time ceiling, never more.
//
// See `docs/audit/governor-tier-keyed-lookups-1076.md` for the full
// audit of every `Record<GovernorTier, T>` lookup in the runtime.
export const SAFE_DEFAULT_EXECUTION_TIER: GovernorTier = "LOW";

export type DecisionType = "deterministic" | "conditional" | "underdetermined";

export interface ClassificationResult {
  tier: GovernorTier;
  scores: {
    inputLength: number;
    constraintCount: number;
    entityCount: number;
    ambiguityScore: number;
    domainFlag: number;
    composite: number;
  };
  hardOverride: string | null;
  configVersion: number;
}

export interface GovernorDecision {
  classification: ClassificationResult;
  budget: ExecutionBudget;
  synthesisBudget: SynthesisBudget;
  phaseSkipDecisions: Map<string, PhaseSkipDecision>;
  preflightSufficiency: PreflightResult;
  lockedRouteFamily?: string | null;
}

export interface PhaseSkipDecision {
  phaseId: string;
  skip: boolean;
  reason: string;
  authority: "governor";
  skipReason?: "content_type_mismatch" | "psych_not_eligible" | "redundant_for_prompt_class" | "low_cognitive_load_route";
}

export interface PreflightResult {
  pass: boolean;
  estimatedComplexity: GovernorTier;
  signals: string[];
}

export interface RuntimeSufficiencyResult {
  sufficient: boolean;
  shouldEscalate: boolean;
  escalationTarget: GovernorTier | null;
  reason: string;
  sufficiencyScore: number;
}

export interface EscalationEvent {
  sessionId: number;
  fromTier: GovernorTier;
  toTier: GovernorTier;
  reason: string;
  timestamp: number;
  phaseIndex: number;
}

export interface ClassificationTelemetry {
  sessionId: number;
  assignedTier: GovernorTier;
  retriesTriggered: number;
  validationFailures: number;
  escalationEvents: EscalationEvent[];
  latencyMs: number;
  finalOutcome: string;
  configVersion: number;
  scores: ClassificationResult["scores"];
  hardOverride: string | null;
  decisionType: DecisionType | null;
}

const HIGH_RISK_DOMAIN_PATTERNS: RegExp[] = [
  /\b(trauma|ptsd|abuse|assault|neglect|grief|death\s+of)\b/i,
  /\b(suicid|self[- ]?harm|eating\s+disorder|addiction)\b/i,
  /\b(legal\s+risk|lawsuit|litigation|regulatory\s+compliance)\b/i,
  /\b(medical\s+diagnosis|clinical\s+evaluation|health\s+assessment)\b/i,
  /\b(identity\s+(crisis|conflict|fragmentation)|self[- ]?concept\s+fracture)\b/i,
  /\b(financial\s+crisis|bankruptcy|insolvency|debt\s+crisis)\b/i,
];

const SIMPLE_FACTUAL_PATTERNS: RegExp[] = [
  /^(what|who|when|where|how much|how many|how old|how far|how long|how tall)\s+(is|are|was|were|did|does|do)\s+(the\s+)?(capital|population|currency|president|ceo|founder|author|inventor|creator|height|weight|age|birthday|color|size|length|width|area|volume|speed|temperature|distance|cost|price)\s+(of|in)\b/i,
  /^(capital|population|currency|president|ceo|founder|author|inventor|creator)\s+of\s+/i,
  /^(what('s| is) the (capital|population|currency|president|ceo) of)\b/i,
  /^(how\s+do\s+you\s+spell|spell)\s+/i,
  /^(what\s+year\s+(was|did|is))\b/i,
  /^(convert|translate)\s+\d/i,
  /^(calculate|compute|solve)\s+\d/i,
  /^\d[\d\s+\-*/().^%]*[=?]?\s*$/,
  /^(yes|no|true|false|maybe)\s*[.!?]?\s*$/i,
];

const CONTENT_TYPE_SKIP_MAP: Record<string, { requiresAny: RegExp[] }> = {
  phase_7: { requiresAny: [/\blyric/i, /\bsong\b/i, /\bmusic\b/i, /\bartist/i, /\balbum\b/i, /\bstory\b/i, /\bpoem\b/i, /\bcreative\s+writ/i] },
  phase_12: { requiresAny: [/\blyric/i, /\bsong\b/i, /\bmusic\b/i, /\bartist/i, /\bmelod/i, /\bgenre\b/i, /\bband\b/i] },
  phase_8: { requiresAny: [/\bplatform\b/i, /\bsocial\s+media\b/i, /\byoutube\b/i, /\btiktok\b/i, /\binstagram\b/i, /\btwitter\b/i, /\breddit\b/i, /\bpost\b/i, /\bpublish/i] },
};

/**
 * Task #1078 — safe defaults for the bidirectional legacy ↔ governor
 * tier maps. Centralised so the regression test and the audit row
 * payloads agree on the same canonical fallback value rather than
 * inlining the literal in two places.
 */
export const SAFE_DEFAULT_LEGACY_GOVERNOR_TIER: GovernorTier = "MEDIUM";
export const SAFE_DEFAULT_LEGACY_TIER: "express" | "standard" | "deep" =
  "standard";

/**
 * Maps a legacy route-profile tier ("express" | "standard" | "deep") to
 * a `GovernorTier`. Mirrors the Task #1076 `normalizeExecutionTier`
 * pattern: known tiers pass through unchanged; unknown tiers (only
 * reachable via an `as` cast at the call site, e.g.
 * `final-answer-synthesizer.ts:6964`) clamp to
 * `SAFE_DEFAULT_LEGACY_GOVERNOR_TIER` (MEDIUM) and emit a
 * `legacy_tier_normalized` audit row when a finite session id is
 * provided. Best-effort: the audit emission never throws out of the
 * lookup.
 *
 * Why this matters: the old `default: return "MEDIUM"` arm produced a
 * real, working tier — so callers passing a typo'd or stringly-typed
 * value silently got MEDIUM with no warning, no audit row, and no
 * telemetry. A future refactor of the call site could start emitting
 * non-union strings and the silent coercion would mask the root cause.
 *
 * @param tier - The legacy tier label to map.
 * @param options.sessionId - Optional session id; when provided, the
 *   `legacy_tier_normalized` audit row is written against it on the
 *   clamp path. When absent, the clamp still happens but no audit row
 *   is emitted (caller contexts without a session aren't penalized).
 */
export function mapLegacyTier(
  tier: "express" | "standard" | "deep",
  options?: { sessionId?: number | null },
): GovernorTier {
  switch (tier) {
    case "express":
      return "LOW";
    case "standard":
      return "MEDIUM";
    case "deep":
      return "HIGH";
    default: {
      const rawTier: unknown = tier;
      const normalizedTier = SAFE_DEFAULT_LEGACY_GOVERNOR_TIER;

      console.warn(
        `[GOVERNOR] legacy tier normalized: original=${
          typeof rawTier === "string" ? `"${rawTier}"` : String(rawTier)
        } (type=${typeof rawTier}) → ${normalizedTier} (clamp to safe default; ` +
          `see Task #1078). direction=legacy_to_governor.`,
      );

      const sessionId = options?.sessionId;
      if (typeof sessionId === "number" && Number.isFinite(sessionId)) {
        // Emit a structured audit row analogous to
        // `execution_tier_normalized` (#1076) and
        // `synthesis_tier_normalized` (#1075). Best-effort — must
        // never throw out of the lookup. `logSessionEvent` is already
        // imported statically at the top of this module so no new
        // module-graph edge is introduced.
        logSessionEvent(sessionId, "legacy_tier_normalized", {
          originalTier:
            typeof rawTier === "string" ? rawTier : (rawTier ?? null),
          originalTierType: typeof rawTier,
          direction: "legacy_to_governor",
          normalizedTier,
          reason:
            "legacy tier not in {express, standard, deep}; clamped to safe default (Task #1078)",
        }).catch((err: unknown) => {
          console.warn("[execution-governor] advisory path failed:", err instanceof Error ? err.message : String(err));
        });
      }

      return normalizedTier;
    }
  }
}

/**
 * Maps a `GovernorTier` back to a legacy route-profile tier
 * ("express" | "standard" | "deep"). Mirrors `mapLegacyTier` and the
 * Task #1076 `normalizeExecutionTier` pattern: known tiers pass
 * through unchanged; unknown tiers (only reachable via an `as` cast
 * at the call site) clamp to `SAFE_DEFAULT_LEGACY_TIER` ("standard")
 * and emit a `legacy_tier_normalized` audit row when a finite session
 * id is provided. Best-effort: the audit emission never throws out of
 * the lookup.
 *
 * @param tier - The governor tier to convert back to a legacy label.
 * @param options.sessionId - Optional session id; when provided, the
 *   `legacy_tier_normalized` audit row is written against it on the
 *   clamp path. When absent, the clamp still happens but no audit row
 *   is emitted.
 */
export function mapToLegacyTier(
  tier: GovernorTier,
  options?: { sessionId?: number | null },
): "express" | "standard" | "deep" {
  switch (tier) {
    case "LOW":
      return "express";
    case "MEDIUM":
      return "standard";
    case "HIGH":
      return "deep";
    default: {
      const rawTier: unknown = tier;
      const normalizedLegacyTier = SAFE_DEFAULT_LEGACY_TIER;

      console.warn(
        `[GOVERNOR] legacy tier normalized: original=${
          typeof rawTier === "string" ? `"${rawTier}"` : String(rawTier)
        } (type=${typeof rawTier}) → "${normalizedLegacyTier}" (clamp to safe default; ` +
          `see Task #1078). direction=governor_to_legacy.`,
      );

      const sessionId = options?.sessionId;
      if (typeof sessionId === "number" && Number.isFinite(sessionId)) {
        logSessionEvent(sessionId, "legacy_tier_normalized", {
          originalTier:
            typeof rawTier === "string" ? rawTier : (rawTier ?? null),
          originalTierType: typeof rawTier,
          direction: "governor_to_legacy",
          normalizedTier: normalizedLegacyTier,
          reason:
            "governor tier not in {LOW, MEDIUM, HIGH}; clamped to safe default (Task #1078)",
        }).catch((err: unknown) => {
          console.warn("[execution-governor] advisory path failed:", err instanceof Error ? err.message : String(err));
        });
      }

      return normalizedLegacyTier;
    }
  }
}

function scoreInputLength(input: string): number {
  const wordCount = input.trim().split(/\s+/).filter(Boolean).length;
  if (wordCount <= 5) return 0.0;
  if (wordCount <= 15) return 0.2;
  if (wordCount <= 40) return 0.4;
  if (wordCount <= 80) return 0.7;
  return 1.0;
}

function scoreConstraintCount(input: string): number {
  const constraintPatterns = [
    /\b(must|should|require|need to|has to|have to|cannot|must not|should not)\b/gi,
    /\b(at least|at most|no more than|no less than|exactly|precisely|within)\b/gi,
    /\b(ensure|guarantee|verify|confirm|validate)\b/gi,
  ];
  let count = 0;
  for (const rx of constraintPatterns) {
    const matches = input.match(rx);
    if (matches) count += matches.length;
  }
  if (count === 0) return 0.0;
  if (count <= 2) return 0.3;
  if (count <= 5) return 0.6;
  return 1.0;
}

function scoreEntityCount(input: string): number {
  const entityPatterns = [
    /\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+\b/g,
    /\b(company|organization|person|brand|product|service|platform|institution)\b/gi,
    /\b(compare|contrast|differentiate|between)\b/gi,
  ];
  let count = 0;
  for (const rx of entityPatterns) {
    const matches = input.match(rx);
    if (matches) count += matches.length;
  }
  if (count === 0) return 0.0;
  if (count <= 2) return 0.2;
  if (count <= 5) return 0.5;
  return 1.0;
}

function scoreAmbiguity(input: string): number {
  const ambiguityPatterns = [
    /\b(might|could|perhaps|possibly|maybe|unclear|uncertain|ambiguous)\b/i,
    /\b(it depends|on one hand|on the other|some say|others argue)\b/i,
    /\b(interpret|interpretation|reading|perspective)\b/i,
    /\b(contradiction|paradox|tension|conflict|dilemma)\b/i,
    /\b(multiple|several|various|different|conflicting)\s+(perspectives?|viewpoints?|angles?|dimensions?|layers?|interpretations?)\b/i,
  ];
  let signalCount = 0;
  for (const rx of ambiguityPatterns) {
    if (rx.test(input)) signalCount++;
  }
  if (signalCount === 0) return 0.0;
  if (signalCount === 1) return 0.3;
  if (signalCount === 2) return 0.6;
  return 1.0;
}

function scoreDomainFlag(input: string): number {
  const highRiskMatch = HIGH_RISK_DOMAIN_PATTERNS.some(rx => rx.test(input));
  if (highRiskMatch) return 1.0;

  const moderateDomainPatterns = [
    /\b(psychology|emotional|identity|symbolic|archetype)\b/i,
    /\b(financial\s+(analysis|risk|decision)|investment|portfolio)\b/i,
    /\b(legal|compliance|regulatory|contract)\b/i,
    /\b(medical|clinical|health|diagnosis)\b/i,
    /\b(strategic|competitive|market\s+analysis)\b/i,
  ];
  const moderateMatch = moderateDomainPatterns.some(rx => rx.test(input));
  if (moderateMatch) return 0.6;

  return 0.0;
}

export function classifyInput(
  input: string,
  weights: ClassifierWeights = DEFAULT_CLASSIFIER_WEIGHTS,
  thresholds: TierThresholds = DEFAULT_TIER_THRESHOLDS,
): ClassificationResult {
  const hardOverride = checkHardOverrides(input);
  if (hardOverride) {
    const tier = hardOverride.tier;
    return {
      tier,
      scores: {
        inputLength: scoreInputLength(input),
        constraintCount: scoreConstraintCount(input),
        entityCount: scoreEntityCount(input),
        ambiguityScore: scoreAmbiguity(input),
        domainFlag: scoreDomainFlag(input),
        composite: tier === "HIGH" ? 1.0 : 0.0,
      },
      hardOverride: hardOverride.reason,
      configVersion: thresholds.version,
    };
  }

  const s1 = scoreInputLength(input);
  const s2 = scoreConstraintCount(input);
  const s3 = scoreEntityCount(input);
  const s4 = scoreAmbiguity(input);
  const s5 = scoreDomainFlag(input);

  const composite =
    weights.w1_input_length * s1 +
    weights.w2_constraint_count * s2 +
    weights.w3_entity_count * s3 +
    weights.w4_ambiguity_score * s4 +
    weights.w5_domain_flag * s5;

  let tier: GovernorTier;
  if (composite <= thresholds.lowCeiling) {
    tier = "LOW";
  } else if (composite >= thresholds.highFloor) {
    tier = "HIGH";
  } else {
    tier = "MEDIUM";
  }

  tier = applyDeploymentBias(tier, composite, thresholds);

  return {
    tier,
    scores: {
      inputLength: s1,
      constraintCount: s2,
      entityCount: s3,
      ambiguityScore: s4,
      domainFlag: s5,
      composite,
    },
    hardOverride: null,
    configVersion: thresholds.version,
  };
}

// Context signals that indicate fictional/creative framing. When present,
// HIGH_RISK keyword matches are almost certainly false-positives and should
// not force HIGH tier classification.
const FICTIONAL_CONTEXT_PATTERNS: RegExp[] = [
  /\b(novel|story|fiction|screenplay|movie|film|game|roleplay|character|narrative|writing\s+about|pretend|imagine|hypothetical|in\s+a\s+story|protagonist|antagonist|plot|scene|chapter)\b/i,
];

// Questions that look short/simple by word count but require ethical reasoning
// and multi-perspective analysis. These must never be forced to LOW tier — they
// need at least MEDIUM (bounded_retry, 3 attempts) so quality-gate failures
// trigger retries instead of publishing the first degraded output.
// Pattern: moral judgment framing ("is X wrong", "should I", "is it okay to",
// "is it ethical", "is X justified", "is X acceptable", "is X immoral", etc.)
const MORAL_JUDGMENT_PATTERNS: RegExp[] = [
  /\b(is|are|was|were)\s+\w[\w\s]{0,40}\s+(wrong|right|moral|immoral|ethical|unethical|justified|unjustified|acceptable|unacceptable|okay|ok|permissible|impermissible|sinful|evil|good|bad|fair|unfair)\b/i,
  /\bshould\s+(i|we|one|a\s+person|someone|people|humans?)\b/i,
  /\bis\s+it\s+(okay|ok|right|wrong|ethical|moral|acceptable|justified|fair|permissible|sinful)\s+(to|for)\b/i,
  /\b(ought|ought\s+to)\b/i,
  /\b(right|wrong|moral|immoral|ethical|unethical)\s+to\b/i,
];

function checkHardOverrides(input: string): { tier: GovernorTier; reason: string } | null {
  if (HIGH_RISK_DOMAIN_PATTERNS.some(rx => rx.test(input))) {
    // BUG-24 fix: do not force HIGH when the input is clearly fictional or
    // creative writing context — keyword matching alone is too broad and
    // would misclassify legitimate creative-writing queries as crisis content.
    const isFictionalContext = FICTIONAL_CONTEXT_PATTERNS.some(rx => rx.test(input));
    if (!isFictionalContext) {
      return { tier: "HIGH", reason: "FORCE_HIGH: high-risk domain content detected" };
    }
  }

  if (SIMPLE_FACTUAL_PATTERNS.some(rx => rx.test(input))) {
    const wordCount = input.trim().split(/\s+/).filter(Boolean).length;
    // BUG-23 fix: also verify no high-risk signals appear anywhere in the
    // input, even when word count is ≤12. A short query like "calculate my
    // clinical evaluation score" matches SIMPLE_FACTUAL but contains a HIGH
    // risk signal and must not be downgraded to LOW.
    const hasHighRiskSignal = HIGH_RISK_DOMAIN_PATTERNS.some(rx => rx.test(input));
    // Ethical/moral judgment questions require multi-perspective reasoning and
    // synthesis retries. A short phrasing like "Is X wrong?" gets word count ≤
    // 12 but is not a factual lookup — it must not be capped at single-shot
    // synthesis. Forcing LOW here means quality-gate failures produce no retry
    // and the first degraded output is published for every such session.
    const isMoralJudgment = MORAL_JUDGMENT_PATTERNS.some(rx => rx.test(input));
    if (wordCount <= 12 && !hasHighRiskSignal && !isMoralJudgment) {
      return { tier: "LOW", reason: "FORCE_LOW: simple factual query detected" };
    }
  }

  // BUG-3 full fix: moral judgment questions that are short (≤ 20 words) score LOW
  // via composite because they have minimal length/constraint/entity signals — but they
  // require position-taking synthesis with bounded retries (3 attempts). The
  // SIMPLE_FACTUAL guard above only prevents FORCE_LOW; it does not prevent the
  // composite-score path from naturally landing at LOW. Force MEDIUM explicitly so the
  // quality gate has retry capacity. Only applied when the question has not already been
  // forced HIGH (HIGH_RISK check runs first), so this cannot downgrade a HIGH session.
  // The 20-word ceiling ensures longer moral-judgment questions (which naturally score
  // MEDIUM/HIGH via composite) are unaffected.
  {
    const wordCount = input.trim().split(/\s+/).filter(Boolean).length;
    if (wordCount <= 20 && MORAL_JUDGMENT_PATTERNS.some(rx => rx.test(input))) {
      return { tier: "MEDIUM", reason: "FORCE_MEDIUM: short ethical/moral judgment question requires bounded-retry synthesis" };
    }
  }

  return null;
}

function applyDeploymentBias(tier: GovernorTier, composite: number, thresholds: TierThresholds): GovernorTier {
  if (tier === "LOW") {
    const margin = thresholds.lowCeiling - composite;
    if (margin < 0.05) {
      return "MEDIUM";
    }
  }
  return tier;
}

// R07 — route-aware preflight: PAR sessions must never be blocked by high-risk
// domain patterns because grief/trauma language is intrinsic to the route and
// withholding those sessions serves no safety purpose (they are already routed
// to the personal_advisory_reflection path which has its own safety referral layer).
export function preflightSufficiency(input: string, routeFamily?: string | null): PreflightResult {
  const signals: string[] = [];
  const wordCount = input.trim().split(/\s+/).filter(Boolean).length;

  if (wordCount <= 5) signals.push("very_short_input");
  if (wordCount > 100) signals.push("very_long_input");

  const hasMultipleSentences = input.split(/[.!?]+/).filter(s => s.trim().length > 5).length >= 3;
  if (hasMultipleSentences) signals.push("multi_sentence_complexity");

  const hasMultiPart = /\b(first|second|third|next|then|also|additionally|furthermore|moreover)\b.*\b(first|second|third|next|then|also|additionally|furthermore|moreover)\b/i.test(input);
  if (hasMultiPart) signals.push("multi_part_structure");

  const highRisk = HIGH_RISK_DOMAIN_PATTERNS.some(rx => rx.test(input));
  if (highRisk) signals.push("high_risk_domain");

  let estimatedComplexity: GovernorTier = "MEDIUM";
  if (signals.length === 0 || (signals.length === 1 && signals[0] === "very_short_input")) {
    estimatedComplexity = "LOW";
  } else if (signals.includes("high_risk_domain") || signals.includes("multi_sentence_complexity")) {
    estimatedComplexity = "HIGH";
  }

  const isParRoute = routeFamily === "personal_advisory_reflection";

  return {
    pass: isParRoute ? true : !highRisk,
    estimatedComplexity,
    signals,
  };
}

export function checkRuntimeSufficiency(
  sessionId: number,
  decisionState: DecisionState | null | undefined,
  currentTier: GovernorTier,
  phaseIndex: number,
): RuntimeSufficiencyResult {
  if (phaseIndex > 3) {
    return { sufficient: true, shouldEscalate: false, escalationTarget: null, reason: "Past early phases — runtime sufficiency check skipped", sufficiencyScore: -1 };
  }

  const sufficiency = evaluateSufficiency(decisionState);

  if (sufficiency.score <= 2 && currentTier === "LOW") {
    return {
      sufficient: false,
      shouldEscalate: true,
      escalationTarget: "MEDIUM",
      reason: `Runtime sufficiency low (score=${sufficiency.score}/9) contradicts LOW tier — escalating to MEDIUM`,
      sufficiencyScore: sufficiency.score,
    };
  }

  if (sufficiency.score <= 3 && currentTier === "MEDIUM") {
    return {
      sufficient: false,
      shouldEscalate: true,
      escalationTarget: "HIGH",
      reason: `Runtime sufficiency low (score=${sufficiency.score}/9) contradicts MEDIUM tier — escalating to HIGH`,
      sufficiencyScore: sufficiency.score,
    };
  }

  return {
    sufficient: sufficiency.sufficient || sufficiency.score >= 5,
    shouldEscalate: false,
    escalationTarget: null,
    reason: `Runtime sufficiency score=${sufficiency.score}/9 — ${sufficiency.sufficient ? "sufficient" : "below threshold but not triggering escalation"}`,
    sufficiencyScore: sufficiency.score,
  };
}

// ── Task #2214 (Slice 2): additive capability composition — governor options ──
// Carrier for active-capability context threaded from the OWNED routes.ts call
// sites. Present ONLY when the caller has additiveCapabilityCompositionV1 ON
// (caller-side flag gating is the contract); absent ⇒ byte-identical legacy
// behavior at every governor pruning/budget point below.
export interface GovernorCompositionOptions {
  /**
   * Phase families belonging to the session's capped ActiveCapabilitySet. A phase
   * whose getPhaseFamily(phaseId) is in this set is a legitimate member of the
   * composite route and is exempt from: content/psych skip (shouldSkipPhase),
   * strict_preflight domain hard-exclusion, and the adaptive-routing decision
   * filter. Absent/empty ⇒ no exemption (legacy behavior).
   */
  activePhaseFamilies?: Set<PhaseFamily>;
  /**
   * True for a composite (multi-capability) session. Raises the effective tier
   * floor to MED for BUDGET checks only (the returned/authority tier is
   * unchanged) so the additive phases are not starved. Absent/false ⇒ no floor.
   */
  isComposite?: boolean;
  /**
   * True when phase membership came from the deterministic collective material-
   * value planner. In that case the governor must not perform a second,
   * route-local content skip over the already-reviewed plan.
   */
  collectivePlanApplied?: boolean;
}

/**
 * Task #2214 (Slice 2): true iff phaseId belongs to one of the session's active
 * capability families. Returns false whenever no composition context is present,
 * so every legacy (no-option) governor call path stays byte-identical.
 */
function isActiveCapabilityPhase(
  phaseId: string,
  activePhaseFamilies: Set<PhaseFamily> | undefined,
): boolean {
  if (!activePhaseFamilies || activePhaseFamilies.size === 0) return false;
  const fam = getPhaseFamily(phaseId);
  return fam !== null && activePhaseFamilies.has(fam);
}

/**
 * Task #2214 (Slice 2): composite budget floor. Raises a LOW tier to MEDIUM for
 * budget purposes when the session is composite; all other tiers and the
 * non-composite path are unchanged (byte-identical when composition is absent).
 */
function applyCompositeBudgetFloor(
  tier: GovernorTier,
  composition: { isComposite?: boolean } | undefined,
): GovernorTier {
  if (composition?.isComposite && tier === "LOW") return "MEDIUM";
  return tier;
}

export function shouldSkipPhase(
  tier: GovernorTier,
  phaseId: string,
  userInput: string,
  decisionState: DecisionState | null | undefined,
  phaseIndex: number,
  phaseRoute: string[],
  composition?: GovernorCompositionOptions,
): PhaseSkipDecision {
  const phaseIsRequired: boolean = isRequiredPhase(phaseId);

  // BUG A - H7 Fix: Mandatory enforcement phases must never be skipped, even in LOW tier
  // If the phase is required by phase-classification.ts, we block the skip.
  if (phaseIsRequired) {
    return {
      phaseId,
      skip: false,
      reason: "Phase is mandatory for all execution tiers",
      authority: "governor",
    };
  }

  if (composition?.collectivePlanApplied || (phaseRoute.length > 2 && phaseRoute.includes(phaseId))) {
    return {
      phaseId,
      skip: false,
      reason: "Phase is present in the sealed substantive collective plan — second-pass route skip suppressed",
      authority: "governor",
    };
  }

  // Task #2214 (Slice 2): active-capability-family phases are legitimate members
  // of a composite route — exempt from content-type / psych-eligibility skip.
  // No composition context (flag OFF or no active families) ⇒ legacy behavior.
  if (isActiveCapabilityPhase(phaseId, composition?.activePhaseFamilies)) {
    return {
      phaseId,
      skip: false,
      reason: "Phase belongs to an active capability family (composite route) — skip suppressed",
      authority: "governor",
    };
  }

  const skipRule = CONTENT_TYPE_SKIP_MAP[phaseId];
  if (skipRule && !skipRule.requiresAny.some(rx => rx.test(userInput))) {
    return {
      phaseId,
      skip: true,
      reason: "Content type mismatch — no relevant signals in input",
      authority: "governor",
      skipReason: "content_type_mismatch",
    };
  }

  if (phaseIndex > 0 && phaseId.startsWith("psych_") && !isPsychEligibleInput(userInput)) {
    return {
      phaseId,
      skip: true,
      reason: "Psych phase gated — input not psych-eligible",
      authority: "governor",
      skipReason: "psych_not_eligible",
    };
  }

  return {
    phaseId,
    skip: false,
    reason: "Phase execution required",
    authority: "governor",
  };
}

export function evaluateTerminalExitDecision(
  decisionState: DecisionState | null | undefined,
): { shouldTerminate: boolean; reason: string; authority: "governor" } {
  const result = evaluateTerminalExit(decisionState);
  return { ...result, authority: "governor" };
}

export interface RouteAdaptationDecision {
  approved: boolean;
  reason: string;
  authority: "governor";
  tier: GovernorTier;
}

export function authorizeRouteAdaptation(
  tier: GovernorTier,
  added: string[],
  removed: string[],
  currentPhaseCount: number,
): RouteAdaptationDecision {
  const budget = TIER_BUDGETS[tier];
  const projectedPhaseCount = currentPhaseCount + added.length;

  return {
    approved: true,
    reason: projectedPhaseCount > budget.maxCalls
      ? `Route adaptation approved: material phase count ${projectedPhaseCount} exceeds nominal ${tier} budget ${budget.maxCalls}; no phase removed by budget policy`
      : `Route adaptation approved by governor (tier=${tier}, projected=${projectedPhaseCount}/${budget.maxCalls})`,
    authority: "governor",
    tier,
  };
}

export function applyPreflightToTier(
  preflight: PreflightResult,
  classifiedTier: GovernorTier,
): GovernorTier {
  if (preflight.signals.includes("high_risk_domain") && classifiedTier !== "HIGH") {
    return "HIGH";
  }
  if (preflight.signals.includes("multi_sentence_complexity") && classifiedTier === "LOW") {
    return "MEDIUM";
  }
  if (preflight.signals.includes("multi_part_structure") && classifiedTier === "LOW") {
    return "MEDIUM";
  }
  return classifiedTier;
}

export interface PendingAuditEvent {
  action: string;
  details: Record<string, unknown>;
}

export interface GovernorRouteSelection {
  phaseIds: string[];
  tier: GovernorTier;
  adjustments: string[];
  authority: "governor";
  detectionResult: RouteDetectionResult;
  decisionClassification: DecisionClassification;
  isDecisionSession: boolean;
  routeProfile: string | null;
  domainFamily: string | null;
  /** Task #601: domain family classifier fields for schema-backed session record persistence */
  domainFamilyConfidence: "high" | "medium" | "low" | null;
  domainFamilyConfidenceNumeric: number | null;
  domainFamilySignalsMatched: string[] | null;
  domainFamilyClassifierVersion: string | null;
  preSkipRecords: Array<{ phaseId: string; classification: string; reason: string; trustImpact: string }>;
  /** Deferred audit events — caller must emit these once a session ID is available */
  pendingAuditEvents?: PendingAuditEvent[];
  /** Task #1915 — routing decision audit trace; undefined for low-depth/manual routes */
  routingDecisionTrace?: RoutingDecisionTrace;
  lockedRouteFamily?: string | null;
}

export function governorDetectRoute(
  input: string,
  inputContentType: "interpretive" | "factual",
  analysisType?: { categoryId: string; typeId: string } | null,
  goalClassification?: string | null,
  overrideTier?: GovernorTier,
  lockedRouteFamily?: string | null,
  composition?: GovernorCompositionOptions,
): GovernorRouteSelection {
  const decisionClassification = classifyDecisionInput(input);
  let isDecisionSession = decisionClassification.isDecision;
  const adjustments: string[] = [];

  if (isDecisionSession) {
    console.log(`[DECISION-ROUTE-AUTHORITY] Pre-route classifier: decision input detected (confidence=${decisionClassification.confidence}, signals=${decisionClassification.signals.join(",")})`);
  }

  const detected = detectPhaseRoute(input, inputContentType, analysisType, goalClassification);

  // The deterministic collective plan is the final phase-membership authority.
  // Merge its exact phase-family projection into any caller-provided composition
  // carrier so every entry point (public, admin, comparison, recovery) suppresses
  // the legacy second-pass pruning behavior consistently.
  const _plan = detected.collectivePhasePlan;
  const _planFamilies = new Set<PhaseFamily>(_plan.activePhaseFamilies);
  const effectiveComposition: GovernorCompositionOptions = {
    activePhaseFamilies: new Set<PhaseFamily>([
      ...(composition?.activePhaseFamilies ?? []),
      ..._planFamilies,
    ]),
    isComposite: composition?.isComposite === true || _plan.activePhaseFamilies.length > 1,
    collectivePlanApplied: composition?.collectivePlanApplied === true || !_plan.isExpress,
  };

  const classification = classifyInput(input);
  // R07: when lockedRouteFamily is not yet known (most routes.ts call sites), classify
  // the route family on the fly to ensure PAR sessions get the preflight bypass even
  // before the route is locked. classifyRouteFamily is regex-only (fast, no I/O).
  const _preflightFamily = lockedRouteFamily ?? classifyRouteFamily(input).routeFamily;
  const preflight = preflightSufficiency(input, _preflightFamily);
  let tier = overrideTier ?? applyPreflightToTier(preflight, classification.tier);

  // BUG B - H8 Fix: If route is explicitly express, don't apply FORCE_HIGH
  const isExpressRoute = lockedRouteFamily === "express" || detected.profile === "express";

  if (tier === "HIGH" && isExpressRoute) {
    console.log(`[GOVERNOR] FORCE_HIGH overridden by explicit express route`);
    tier = "LOW";
    adjustments.push("Express-Lock: HIGH tier overridden by explicit express route");
  }

  // --- TASK T002: Auto-Express Mode Trigger ---
  // If simple factual pattern detected and short input, force LOW (express) tier
  if (SIMPLE_FACTUAL_PATTERNS.some(rx => rx.test(input))) {
    const wordCount = input.trim().split(/\s+/).filter(Boolean).length;
    if (wordCount <= 15 && tier !== "LOW" && !isExpressRoute) {
      console.log(`[GOVERNOR] Simple factual query detected — forcing auto-express mode (tier=LOW)`);
      tier = "LOW";
      adjustments.push("Auto-Express: forced LOW tier for simple factual query");
    }
  }
  // -------------------------------------------

  // Task #2214 (Slice 2): composite sessions budget against at least MED so the
  // additive active-capability phases are not starved. getExecutionBudget still
  // resolves the route profile, so EXPRESS_BUDGET_OVERRIDE keeps winning for
  // express routes. Non-composite / no-composition ⇒ unchanged.
  const budget = getExecutionBudget(applyCompositeBudgetFloor(tier, effectiveComposition), lockedRouteFamily || detected.profile);
  let finalPhaseIds = [...detected.phaseIds];

  if (isDecisionSession) {
    const enforcement = enforceDecisionRoute(finalPhaseIds);
    finalPhaseIds = enforcement.enforcedPhaseIds;

    if (enforcement.enforced) {
      adjustments.push(`Decision-Route Authority (pre-route): ${enforcement.removedPhases.length} forbidden phases removed [${enforcement.removedPhases.join(", ")}], ${enforcement.addedPhases.length} decision phases ensured [${enforcement.addedPhases.join(", ")}], routeProfile=decision`);
    } else {
      adjustments.push(`Decision-Route Authority: decision detected (confidence=${decisionClassification.confidence}), route already compliant, routeProfile=decision`);
    }

    const validation = validateDecisionRouteAuthority(finalPhaseIds, true);
    if (!validation.valid) {
      console.error(`[DECISION-ROUTE-AUTHORITY] Post-enforcement validation failed: ${validation.errors.join("; ")} — re-enforcing`);
      const reEnforcement = enforceDecisionRoute(finalPhaseIds);
      finalPhaseIds = reEnforcement.enforcedPhaseIds;
      adjustments.push(`Decision-Route Authority (re-enforcement): ${validation.errors.join("; ")}`);
      const reValidation = validateDecisionRouteAuthority(finalPhaseIds, true);
      if (!reValidation.valid) {
        throw new Error(`[DECISION-ROUTE-AUTHORITY] HARD BLOCK: Decision route validation failed after re-enforcement: ${reValidation.errors.join("; ")}`);
      }
    }
  }

  if (finalPhaseIds.length > budget.maxCalls) {
    adjustments.push(`Phase count ${finalPhaseIds.length} exceeds budget ${budget.maxCalls} — all phases retained (no budget trimming)`);
  }

  const preSkipRecords: Array<{ phaseId: string; classification: string; reason: string; trustImpact: string }> = [];
  if (!isDecisionSession) {
    const skipDecisions: Array<{ idx: number; phaseId: string; reason: string; skipReason?: string }> = [];
    for (let i = 0; i < finalPhaseIds.length; i++) {
      const skip = shouldSkipPhase(tier, finalPhaseIds[i], input, null, i, finalPhaseIds, effectiveComposition);
      if (skip.skip) {
        skipDecisions.push({ idx: i, phaseId: finalPhaseIds[i], reason: skip.reason, skipReason: skip.skipReason });
      }
    }

    if (skipDecisions.length > 0) {
      const skipIds = new Set(skipDecisions.map(s => s.phaseId));
      finalPhaseIds = finalPhaseIds.filter(id => !skipIds.has(id));
      adjustments.push(`${skipDecisions.length} phases pre-skipped by governor: ${skipDecisions.map(s => s.phaseId).join(", ")}`);
      for (const sd of skipDecisions) {
        preSkipRecords.push({
          phaseId: sd.phaseId,
          classification: getPhaseClassification(sd.phaseId),
          reason: sd.skipReason || "content_type_mismatch",
          trustImpact: "none — pre-route skip on non-required phase",
        });
      }
    }
  }

  // Task #601: Classify domain for routing, contamination prevention, and ethics pipeline activation.
  const domainClassification = classifyDomainRoute(input, analysisType?.categoryId, analysisType?.typeId);
  const domainFamily = domainClassification.family; // may be null (low confidence)

  // Task #2401 Part 3 — Governor-level route-authority reconciliation.
  // When the domain classifier returns null AND classifyRouteFamily returned PAR
  // (_preflightFamily), the pre-route decision classifier must not commit the governor
  // to decision-route budget and enforcement. Clear isDecisionSession and restore
  // finalPhaseIds to the pre-enforcement state so routes.ts receives non-decision phases.
  if (isDecisionSession && domainFamily === null && _preflightFamily === "personal_advisory_reflection") {
    // Reconcile the output contract only. The collective phase plan remains
    // intact; a PAR label may not erase decision or shared-spine contributors.
    isDecisionSession = false;
    adjustments.push(
      "Route-authority reconciliation: PAR controls the output contract while the collective phase plan remains unchanged",
    );
    console.log(
      `[ROUTE-AUTHORITY-RECONCILE] governor: PAR output contract retained; collective phases preserved`,
    );
  }

  // Deferred audit events (emitted by caller once session ID is known)
  const pendingAuditEvents: PendingAuditEvent[] = [];

  // Log low-confidence domain classification and queue a deferred audit event for route_family_low_confidence
  if (domainFamily === null) {
    const lowConfMsg = `route_family_low_confidence: no family assigned (confidence=${domainClassification.confidence}, numeric=${domainClassification.confidenceNumeric.toFixed(3)}, signals=${domainClassification.signalsMatched.join(",") || "none"}, version=${domainClassification.classifierVersion})`;
    console.log(`[DOMAIN-CLASSIFIER] ${lowConfMsg}`);
    // Deferred: caller must emit once sessionId is available (see pendingAuditEvents)
    pendingAuditEvents.push({
      action: "route_family_low_confidence",
      details: {
        confidence: domainClassification.confidence,
        confidenceNumeric: domainClassification.confidenceNumeric,
        signalsMatched: domainClassification.signalsMatched,
        classifierVersion: domainClassification.classifierVersion,
        phase: "pre_session",
      },
    });
    adjustments.push(`Domain classifier: low_confidence — no family assigned (signals: ${domainClassification.signalsMatched.join(", ") || "none"})`);
  } else {
    adjustments.push(`Domain classifier: family=${domainFamily}, confidence=${domainClassification.confidence} (${domainClassification.confidenceNumeric.toFixed(3)}), signals=${domainClassification.signalsMatched.join(",") || "none"}, version=${domainClassification.classifierVersion}`);
  }

  // Task #601: Strict preflight scan — compare planned phase IDs against active family hard-exclusions.
  // This is a comprehensive check (unlike heuristic tier-based preflight) that logs each blocked phase.
  // Emits deferred per-phase route_contamination_preflight audit events for each blocked phase.
  if (domainFamily && _domainHardExclusions[domainFamily]) {
    const hardExcludeSet = new Set(_domainHardExclusions[domainFamily]);
    const strictPreflightBlocked: string[] = [];
    for (const phaseId of finalPhaseIds) {
      if (hardExcludeSet.has(phaseId)) {
        // Task #2214 (Slice 2): a hard-excluded phase belonging to an active
        // capability family is legitimate co-presence, not contamination —
        // exempt it from the preflight block. No composition context ⇒ legacy.
        if (isActiveCapabilityPhase(phaseId, effectiveComposition.activePhaseFamilies)) {
          adjustments.push(`[STRICT-PREFLIGHT] active-capability exemption: phase ${phaseId} retained for composite route despite domain=${domainFamily} hard-exclusion`);
          continue;
        }
        strictPreflightBlocked.push(phaseId);
        adjustments.push(`[STRICT-PREFLIGHT] route_contamination_preflight: phase ${phaseId} blocked for domain=${domainFamily}`);
        // Queue per-phase preflight audit event (emitted once sessionId is known by caller)
        pendingAuditEvents.push({
          action: "route_contamination_preflight",
          details: {
            phaseId,
            domainFamily,
            reason: `Phase ${phaseId} is in hard-exclusion list for domain family '${domainFamily}'`,
            stage: "strict_preflight",
            routeCompatibility: "suppressed",
          },
        });
      }
    }
    if (strictPreflightBlocked.length > 0) {
      // Remove ONLY the phases actually blocked above (active-capability-exempt
      // phases are intentionally retained). With no composition context this set
      // equals every hard-excluded phase present, so behavior is byte-identical.
      const _blockedSet = new Set(strictPreflightBlocked);
      finalPhaseIds = finalPhaseIds.filter(id => !_blockedSet.has(id));
      adjustments.push(`[DOMAIN-LOCK] Strict preflight removed ${strictPreflightBlocked.length} hard-excluded phases: ${strictPreflightBlocked.join(", ")}`);
      // Queue end-of-preflight summary event (per-run contamination counts)
      pendingAuditEvents.push({
        action: "route_contamination_summary",
        details: {
          stage: "preflight",
          domainFamily,
          blockedPhases: strictPreflightBlocked,
          blockedCount: strictPreflightBlocked.length,
          leakedCount: 0, // preflight: no phases leaked — all removed from route
          attemptedContaminationCount: strictPreflightBlocked.length,
          routeCompatibility: "suppressed",
        },
      });
    }
  }

  // Task #2356: Use canonical resolver to ensure any existing lockedRouteFamily (passed
  // as parameter to governorDetectRoute) takes absolute precedence over raw domainFamily.
  // PRE-LOCK CLASSIFICATION ONLY — if lockedRouteFamily is absent, domainFamily is the
  // next authoritative signal; if both absent, isDecisionSession infers "decision".
  const _govRouteAuth = resolveCanonicalRouteAuthority({
    lockedRouteFamily,
    isDecisionSession,
    domainFamily,
    consumerName: "governor_finalRouteProfile",
  });
  const finalRouteProfile: string | null = _govRouteAuth.effectiveFamily;
  if (domainFamily === "decision_ethics_tradeoff") {
    adjustments.push(`Ethics domain confirmed (confidence=${domainClassification.confidence}) — routeProfile=${_govRouteAuth.effectiveFamily}`);
  }

  return {
    phaseIds: finalPhaseIds,
    tier,
    adjustments,
    authority: "governor",
    detectionResult: { ...detected, phaseIds: finalPhaseIds },
    decisionClassification,
    isDecisionSession,
    routeProfile: finalRouteProfile,
    domainFamily,
    domainFamilyConfidence: domainClassification.confidence,
    domainFamilyConfidenceNumeric: domainClassification.confidenceNumeric,
    domainFamilySignalsMatched: domainClassification.signalsMatched,
    domainFamilyClassifierVersion: domainClassification.classifierVersion,
    preSkipRecords,
    pendingAuditEvents: pendingAuditEvents.length > 0 ? pendingAuditEvents : undefined,
    routingDecisionTrace: detected.routingDecisionTrace,
    lockedRouteFamily,
  };
}

export function governorAdaptRoute(
  tier: GovernorTier,
  completedPhaseId: string,
  spineOutput: string,
  currentRoute: string[],
  completedPhaseIds: Set<string>,
  initialTier?: ComplexityTier,
  options?: { lowDepthEntry?: boolean; originalInput?: string; isDecisionSession?: boolean; domainFamily?: string | null; activePhaseFamilies?: Set<PhaseFamily>; isComposite?: boolean; collectivePlanApplied?: boolean },
): { adaptation: RouteAdaptation; approved: boolean; newRoute: string[] | null; reason: string; authority: "governor"; preSkipRecords: Array<{ phaseId: string; classification: string; reason: string; trustImpact: string }>; midRunEscalation: { fired: true; triggerPhase: string; reason: string; escalatedRouteLabel: string } | null } {
  // Task #2334: thread the already-resolved domain/route family into the
  // PHASE_RELEVANCE reactivation loop so it consults the canonical lock
  // instead of re-deriving contamination risk from raw spine output alone.
  const adaptation = evaluateRouteAdaptation(completedPhaseId, spineOutput, currentRoute, completedPhaseIds, initialTier, {
    ...options,
    lockedRouteFamily: options?.domainFamily ?? null,
    collectivePlanApplied: options?.collectivePlanApplied,
  });

  // --- TASK T002: Adaptive Routing Enhancement ---
  // Extend route dynamically based on signals in spineOutput
  // Task #601: Route lock — domain-family hard exclusions prevent contamination phases from being added
  // by adaptive routing for non-matching domains.
  const domainFamily = options?.domainFamily ?? null;
  const lowerSpine = spineOutput.toLowerCase();
  const adaptiveSignals = [
    { pattern: /\b(contradiction|conflict|discrepancy|inconsistent)\b/i, phase: "phase_9b", reason: "Contradiction or evidence conflict detected" },
    { pattern: /\b(low confidence|uncertain|unclear|ambiguous|missing context)\b/i, phase: "phase_13", reason: "Ambiguity or missing-context signal detected" },
    { pattern: /\b(weak grounding|unsupported|insufficient evidence)\b/i, phase: "phase_9b", reason: "Weak grounding or evidence gap detected" }
  ];

  // Collective phase membership is route-independent. The legacy hard-exclusion
  // registry remains readable for diagnostics, but it is intentionally empty and
  // cannot veto a phase selected by the material-value planner.
  const hardExcluded = new Set<string>();

  for (const signal of adaptiveSignals) {
    if (signal.pattern.test(lowerSpine)) {
      const isHardExcluded = hardExcluded.has(signal.phase);
      if (!completedPhaseIds.has(signal.phase) && !currentRoute.includes(signal.phase) && !adaptation.added.includes(signal.phase)) {
        if (isHardExcluded) {
          // Task #601: route_contamination_blocked — adaptive routing is suppressed for hard-excluded phases
          console.warn(`[DOMAIN-CONTAMINATION] route_contamination_blocked: phase ${signal.phase} excluded for domain=${domainFamily} (signal: ${signal.reason})`);
          adaptation.reasons.push(`[CONTAMINATION-BLOCKED] ${signal.phase} suppressed: domain=${domainFamily} hard-exclusion`);
        } else {
          adaptation.added.push(signal.phase);
          adaptation.reasons.push(`Adaptive: ${signal.reason}`);
          console.log(`[GOVERNOR] Adaptive route extension: adding ${signal.phase} due to signal "${signal.reason}"`);
        }
      }
    }
  }
  // ----------------------------------------------

  if (options?.isDecisionSession && adaptation.added.length > 0) {
    adaptation.reasons.push(
      `Decision output contract retained while ${adaptation.added.length} newly-material collective phase(s) were added`,
    );
  }

  // Task #601: Post-run contamination summary (route_contamination_summary) —
  // emit a summary log of all blocked contamination phases after adaptation run.
  const blockedByDomain = adaptation.reasons.filter(r => r.includes("[CONTAMINATION-BLOCKED]"));
  if (blockedByDomain.length > 0) {
    console.log(`[GOVERNOR] route_contamination_summary: domain=${domainFamily} blocked ${blockedByDomain.length} phase(s) from adaptive routing — ${blockedByDomain.join(" | ")}`);
  }

  if (adaptation.added.length === 0 && adaptation.removed.length === 0) {
    return { adaptation, approved: true, newRoute: null, reason: "No route changes proposed", authority: "governor", preSkipRecords: [], midRunEscalation: null };
  }

  // Task #2214 (Slice 2): composite sessions adapt against at least MED budget so
  // the additive active-capability phases are not trimmed. Non-composite ⇒ unchanged.
  const budget = TIER_BUDGETS[applyCompositeBudgetFloor(tier, options)];
  const projectedPhaseCount = currentRoute.length + adaptation.added.length;

  const effectiveAdaptation = adaptation;
  if (projectedPhaseCount > budget.maxCalls) {
    console.warn(`[GOVERNOR] Collective routing: projected ${projectedPhaseCount} exceeds nominal ${tier} budget ${budget.maxCalls}; retaining every material adaptation phase`);
  }
  const trimmedRoute = applyRouteAdaptation(currentRoute, effectiveAdaptation, completedPhaseIds);

  // Derive escalatedRouteLabel from the ACTUAL adapted route, not the governor tier.
  // Governor tier (LOW/MEDIUM/HIGH) is the authority level, not the route depth.
  // A LOW-tier session that gains phases via adaptation should report the actual
  // route depth (e.g. "standard" if newRoute.length > 3), not "express".
  const _escalatedTier = inferTierFromPhaseCount(trimmedRoute.length);
  const _tierLabelMap = { express: "express", "low-depth": "express", standard: "standard", deep: "deep" } as const;
  const _escalatedRouteLabel = _tierLabelMap[_escalatedTier];

  const _midRunEscalation = effectiveAdaptation.added.length > 0
    ? {
        fired: true as const,
        triggerPhase: completedPhaseId,
        reason: effectiveAdaptation.reasons
          .filter(r => !r.includes("[CONTAMINATION-BLOCKED]"))
          .join("; ") || "Route adapted mid-run",
        escalatedRouteLabel: _escalatedRouteLabel,
      }
    : null;

  return {
    adaptation: effectiveAdaptation,
    approved: true,
    newRoute: trimmedRoute,
    reason: `Route adaptation approved by governor (tier=${tier}, projected=${projectedPhaseCount}/${budget.maxCalls})`,
    authority: "governor",
    preSkipRecords: [],
    midRunEscalation: _midRunEscalation,
  };
}

export function governorApplyRouteAdaptation(
  currentRoute: string[],
  adaptation: RouteAdaptation,
  completedPhaseIds: Set<string>,
): string[] {
  return applyRouteAdaptation(currentRoute, adaptation, completedPhaseIds);
}

export function governorValidateRoute(
  tier: GovernorTier,
  proposedPhaseIds: string[],
  input: string,
  decisionState: DecisionState | null | undefined,
  composition?: GovernorCompositionOptions,
): Omit<GovernorRouteSelection, "detectionResult"> {
  // Task #2214 (Slice 2): composite sessions validate against at least MED budget
  // (logging only here — validate never trims). Non-composite ⇒ unchanged.
  const budget = TIER_BUDGETS[applyCompositeBudgetFloor(tier, composition)];
  const adjustments: string[] = [];
  let finalPhaseIds = [...proposedPhaseIds];

  if (finalPhaseIds.length > budget.maxCalls) {
    adjustments.push(`Phase count ${finalPhaseIds.length} exceeds budget ${budget.maxCalls} — all phases retained (no budget trimming)`);
  }

  const adaptPreSkipRecords: Array<{ phaseId: string; classification: string; reason: string; trustImpact: string }> = [];
  const skipDecisions: Array<{ idx: number; phaseId: string; reason: string; skipReason?: string }> = [];
  for (let i = 0; i < finalPhaseIds.length; i++) {
    const skip = shouldSkipPhase(tier, finalPhaseIds[i], input, decisionState, i, finalPhaseIds, composition);
    if (skip.skip) {
      skipDecisions.push({ idx: i, phaseId: finalPhaseIds[i], reason: skip.reason, skipReason: skip.skipReason });
    }
  }

  if (skipDecisions.length > 0) {
    const skipIds = new Set(skipDecisions.map(s => s.phaseId));
    finalPhaseIds = finalPhaseIds.filter(id => !skipIds.has(id));
    adjustments.push(`${skipDecisions.length} phases pre-skipped by governor: ${skipDecisions.map(s => s.phaseId).join(", ")}`);
    for (const sd of skipDecisions) {
      adaptPreSkipRecords.push({
        phaseId: sd.phaseId,
        classification: getPhaseClassification(sd.phaseId),
        reason: sd.skipReason || "content_type_mismatch",
        trustImpact: "none — pre-route skip on non-required phase",
      });
    }
  }

  const decisionClass = classifyDecisionInput(input);
  return {
    phaseIds: finalPhaseIds,
    tier,
    adjustments,
    authority: "governor",
    decisionClassification: decisionClass,
    isDecisionSession: decisionClass.isDecision,
    routeProfile: decisionClass.isDecision ? "decision" : null,
    domainFamily: null,
    domainFamilyConfidence: null,
    domainFamilyConfidenceNumeric: null,
    domainFamilySignalsMatched: null,
    domainFamilyClassifierVersion: null,
    preSkipRecords: adaptPreSkipRecords,
  };
}

export function classifyPreSynthesisDecisionType(
  phaseOutputs: Array<{ phaseId: string; output: string }>,
  standardOutput: string,
): DecisionType {
  const combinedEvidence = [
    ...phaseOutputs.map(p => p.output),
    standardOutput,
  ].join("\n");

  return classifyDecisionType(combinedEvidence);
}

export function classifyDecisionType(output: string): DecisionType {
  if (!output || output.trim().length === 0) {
    return "underdetermined";
  }

  const lower = output.toLowerCase();

  const deterministicPatterns = [
    /\b(the answer is|the result is|the correct answer|definitively|conclusively|without question)\b/i,
    /\b(do not|don't|should not|must not|never)\s+\w+/i,
    /\b(you should|you must|the decision is|the recommendation is)\b/i,
  ];
  const deterministicScore = deterministicPatterns.filter(rx => rx.test(output)).length;

  const conditionalPatterns = [
    /\b(if\s+.+then|depending\s+on|contingent\s+on|provided\s+that|assuming\s+that|in\s+the\s+case\s+of)\b/i,
    /\b(under\s+these\s+conditions|when\s+.+changes|should\s+.+change)\b/i,
    /\b(this\s+would\s+be\s+wrong\s+if|the\s+decision\s+flips\s+if|reversal\s+threshold)\b/i,
  ];
  const conditionalScore = conditionalPatterns.filter(rx => rx.test(output)).length;

  const underdeterminedPatterns = [
    /\b(insufficient\s+(data|information|context|evidence)|cannot\s+determine|not\s+enough\s+information)\b/i,
    /\b(unclear|ambiguous|indeterminate|unknown|unresolvable)\b/i,
    /\b(missing\s+(inputs?|data|information|context)|need\s+more\s+(data|information|context))\b/i,
    /\b(multiple\s+equally\s+valid|no\s+clear\s+winner|too\s+close\s+to\s+call)\b/i,
  ];
  const underdeterminedScore = underdeterminedPatterns.filter(rx => rx.test(output)).length;

  if (underdeterminedScore >= 2) return "underdetermined";
  if (deterministicScore >= 2 && conditionalScore === 0) return "deterministic";
  if (conditionalScore >= 1) return "conditional";
  if (deterministicScore >= 1) return "deterministic";

  return "conditional";
}

/**
 * Task #1076 — defense-in-depth normalizer shared by `getExecutionBudget`
 * and `checkBudgetExceeded`. Mirrors the `getSynthesisBudget` (Task
 * #1075) clamp-and-emit pattern.
 *
 * If `tier` is a known `GovernorTier` (key present in `TIER_BUDGETS`),
 * returns it unchanged with `normalized: false`. Otherwise clamps to
 * `SAFE_DEFAULT_EXECUTION_TIER` (LOW), logs a warning, and emits an
 * `execution_tier_normalized` audit row when a finite session id is
 * provided. Best-effort: the audit emission never throws out of the
 * lookup.
 *
 * See `docs/audit/governor-tier-keyed-lookups-1076.md` §3.2 for why
 * this matters: `{ ...TIER_BUDGETS[unknown] }` evaluates to `{}`, not
 * a thrown error, so a non-union `tier` would silently produce a
 * budget object whose `maxCalls` / `maxTimeMs` are `undefined` —
 * causing every downstream `count > budget.maxCalls` guard to evaluate
 * to `false` (the same shape as the #1072 silent-skip bug).
 */
function normalizeExecutionTier(
  tier: GovernorTier,
  options?: { sessionId?: number | null },
): { tier: GovernorTier; normalized: boolean } {
  const rawTier: unknown = tier;
  const isKnownTier =
    typeof rawTier === "string" &&
    Object.prototype.hasOwnProperty.call(TIER_BUDGETS, rawTier);

  if (isKnownTier) {
    return { tier: rawTier as GovernorTier, normalized: false };
  }

  const normalizedTier = SAFE_DEFAULT_EXECUTION_TIER;
  const fallback = TIER_BUDGETS[normalizedTier];

  console.warn(
    `[GOVERNOR] execution tier normalized: original=${
      typeof rawTier === "string" ? `"${rawTier}"` : String(rawTier)
    } (type=${typeof rawTier}) → ${normalizedTier} (clamp to safe default; ` +
    `see Task #1076). maxCalls=${fallback.maxCalls}, maxTimeMs=${fallback.maxTimeMs}.`,
  );

  const sessionId = options?.sessionId;
  if (typeof sessionId === "number" && Number.isFinite(sessionId)) {
    // Emit a structured audit row analogous to `synthesis_tier_normalized`
    // (#1075) and `phase_retry_limit_normalized` (#1072). Best-effort —
    // must never throw out of the lookup. `logSessionEvent` is already
    // imported statically at the top of this module so no new
    // module-graph edge is introduced.
    logSessionEvent(sessionId, "execution_tier_normalized", {
      originalTier:
        typeof rawTier === "string" ? rawTier : (rawTier ?? null),
      originalTierType: typeof rawTier,
      normalizedTier,
      normalizedMaxCalls: fallback.maxCalls,
      normalizedMaxTimeMs: fallback.maxTimeMs,
      reason:
        "tier not in TIER_BUDGETS; clamped to safe default (Task #1076)",
    }).catch((err: unknown) => {
      console.warn("[execution-governor] advisory path failed:", err instanceof Error ? err.message : String(err));
    });
  }

  return { tier: normalizedTier, normalized: true };
}

/**
 * Returns the execution budget for `tier`. The `routeProfile === "express"`
 * shortcut bypasses the tier lookup entirely (uses
 * `EXPRESS_BUDGET_OVERRIDE`); otherwise the tier is run through
 * `normalizeExecutionTier` (Task #1076) so an unknown tier value can no
 * longer silently spread `undefined` into a typed-as-`ExecutionBudget`
 * empty object.
 *
 * @param tier - The governor tier whose execution budget to look up.
 * @param routeProfile - When `"express"`, returns `EXPRESS_BUDGET_OVERRIDE`
 *   regardless of `tier`.
 * @param options.sessionId - Optional session id; when provided, the
 *   `execution_tier_normalized` audit row is written against it on the
 *   clamp path. When absent, the clamp still happens but no audit row
 *   is emitted (caller contexts without a session, e.g., tests or one-off
 *   classifications, are not penalized for not having one to plumb).
 */
export function getExecutionBudget(
  tier: GovernorTier,
  routeProfile?: string | null,
  options?: { sessionId?: number | null },
): ExecutionBudget {
  if (routeProfile === "express") return { ...EXPRESS_BUDGET_OVERRIDE };
  const { tier: normalizedTier } = normalizeExecutionTier(tier, options);
  return { ...TIER_BUDGETS[normalizedTier] };
}

/**
 * Task #1995 (H15 fix) — DG budget route authority resolver.
 * Task #2358 — Extended to consume the `domainFamily` signal from Task #2356.
 *
 * Returns the execution budget for the Decision-Guidance (DG) phase.
 * Authority for the override-table lookup now comes from
 * `resolveCanonicalRouteAuthority` — specifically `authority.effectiveFamily` —
 * rather than from the raw `lockedRouteFamily` parameter directly.
 *
 * The PAR cap (`personal_advisory_reflection → { maxCalls: 8, maxTimeMs: 120_000 }`)
 * is applied when the canonical authority source is `lockedRouteFamily` or
 * `domainFamily_classifier`. The `routeProfile_derived` source must never trigger
 * the cap (policy from Task #2002) — the authority-source guard enforces this.
 *
 * Authority resolution order (mirrors resolveCanonicalRouteAuthority):
 *   1. `lockedRouteFamily` — highest authority (governor-locked value)
 *   2. `domainFamily` — Task #2356 domain-classifier output, overrides only when lock absent
 *   3. Canonical route authority resolver fallbacks — consulted last; routeProfile
 *      is a valid fallback for effectiveFamily but must NOT trigger the budget cap.
 *
 * Task #2002 — PAR DG budget cap applied here. `EFFECTIVE_ROUTE_DG_BUDGET_OVERRIDES`
 * is consulted after the express check and before the tier budget lookup. For
 * `personal_advisory_reflection` sessions this enforces `{ maxCalls: 8,
 * maxTimeMs: 120_000 }` regardless of tier. Non-DG budget functions are unaffected.
 *
 * Emits a `dg_budget_resolved` audit event for every DG budget decision so
 * the authority source and override path are observable from the audit trail alone.
 *
 * @param tier - Governor tier for the session.
 * @param lockedRouteFamily - The governor-locked route family (authoritative).
 * @param options.sessionId - Required for audit emission; fire-and-forget.
 * @param options.isDecisionSession - Stale pre-governor flag; consulted only
 *   by resolveCanonicalRouteAuthority as a last resort.
 * @param options.routeProfile - Passed through to resolveCanonicalRouteAuthority
 *   only as a secondary signal when lockedRouteFamily is absent — never used
 *   directly as the budget discriminant.
 * @param options.domainFamily - Task #2358: domain-classifier output. When supplied,
 *   passed to resolveCanonicalRouteAuthority so it participates in effectiveFamily
 *   resolution and can trigger the PAR cap when no lockedRouteFamily is present.
 */
export function getDGExecutionBudget(
  tier: GovernorTier,
  lockedRouteFamily: string | null | undefined,
  options?: {
    sessionId?: number | null;
    isDecisionSession?: boolean;
    routeProfile?: string | null;
    domainFamily?: string | null;
  },
): ExecutionBudget {
  const sessionId = options?.sessionId ?? null;

  const canonicalAuth = resolveCanonicalRouteAuthority({
    lockedRouteFamily: lockedRouteFamily ?? null,
    isDecisionSession: options?.isDecisionSession ?? false,
    routeProfile: options?.routeProfile ?? null,
    domainFamily: options?.domainFamily ?? null,
    consumerName: "dg_budget",
    sessionId: sessionId ?? undefined,
  });

  const effectiveRouteFamily = canonicalAuth.effectiveFamily;
  const isExpressRoute = effectiveRouteFamily === "express";

  let budget: ExecutionBudget;
  let routeOverrideApplied = false;

  if (isExpressRoute) {
    budget = { ...EXPRESS_BUDGET_OVERRIDE };
    routeOverrideApplied = true;
  } else {
    // Task #2358: use `effectiveFamily` (canonical resolver output) as the override
    // lookup key. The authority-source guard enforces that `routeProfile_derived`
    // can never trigger the PAR cap — only `lockedRouteFamily` and
    // `domainFamily_classifier` are valid override-trigger sources.
    //
    // Before Task #2358 the raw `lockedRouteFamily` parameter was used here directly,
    // which prevented domainFamily from triggering the cap. Now that dispatch and
    // budget both use the same canonical resolver (Task #2356 + Task #2358), the
    // authority-source guard is the enforcement boundary.
    const _authorityAllowsOverride =
      canonicalAuth.routeAuthoritySource === "lockedRouteFamily" ||
      canonicalAuth.routeAuthoritySource === "domainFamily_classifier";
    const routeOverride =
      _authorityAllowsOverride && effectiveRouteFamily
        ? EFFECTIVE_ROUTE_DG_BUDGET_OVERRIDES[effectiveRouteFamily]
        : undefined;
    if (routeOverride) {
      budget = { ...routeOverride };
      routeOverrideApplied = true;
    } else {
      const { tier: normalizedTier } = normalizeExecutionTier(tier, { sessionId });
      budget = { ...TIER_BUDGETS[normalizedTier] };
    }
  }

  const tierBudget = isExpressRoute
    ? EXPRESS_BUDGET_OVERRIDE
    : TIER_BUDGETS[normalizeExecutionTier(tier, { sessionId }).tier];

  if (typeof sessionId === "number" && Number.isFinite(sessionId)) {
    logSessionEvent(sessionId, "dg_budget_resolved", {
      phase: "DG",
      tier,
      tierBudget: { maxCalls: tierBudget.maxCalls, maxTimeMs: tierBudget.maxTimeMs },
      lockedRouteFamily: effectiveRouteFamily,
      routeAuthoritySource: canonicalAuth.source,
      routeOverrideApplied,
      finalBudget: { maxCalls: budget.maxCalls, maxTimeMs: budget.maxTimeMs },
      conflictDetected: canonicalAuth.conflictDetected,
    }).catch((err: unknown) => {
      console.warn("[execution-governor] dg_budget_resolved audit failed:", err instanceof Error ? err.message : String(err));
    });
  }

  return budget;
}

/**
 * Task #1075 — defense-in-depth lookup.
 *
 * Returns the synthesis budget for `tier`. If `tier` is not a known
 * `GovernorTier` (i.e., the key is missing from `TIER_SYNTHESIS_BUDGETS`
 * — possible only if a future refactor lets a non-union string leak in),
 * clamps to `SAFE_DEFAULT_SYNTHESIS_TIER` (LOW) and emits a
 * `synthesis_tier_normalized` audit row analogous to
 * `phase_retry_limit_normalized` (Task #1072) so the coercion is
 * observable from the audit trail alone.
 *
 * The clamp is silent at the type level (still returns `SynthesisBudget`)
 * but loud at the audit level. LOW is chosen as the safe default because
 * it is the most conservative budget (single_shot, maxAttempts=1) —
 * failing safe means failing toward fewer attempts, not more.
 *
 * @param tier - The governor tier whose synthesis budget to look up.
 * @param options.sessionId - Optional session id; when provided, the
 *   `synthesis_tier_normalized` audit row is written against it. When
 *   absent, the clamp still happens but no audit row is emitted (caller
 *   contexts without a session, e.g., tests or one-off classifications,
 *   are not penalized for not having one to plumb).
 */
export function getSynthesisBudget(
  tier: GovernorTier,
  options?: { sessionId?: number | null },
): SynthesisBudget {
  const rawTier: unknown = tier;
  const isKnownTier =
    typeof rawTier === "string" &&
    Object.prototype.hasOwnProperty.call(TIER_SYNTHESIS_BUDGETS, rawTier);

  if (isKnownTier) {
    return { ...TIER_SYNTHESIS_BUDGETS[rawTier as GovernorTier] };
  }

  const normalizedTier = SAFE_DEFAULT_SYNTHESIS_TIER;
  const fallback = TIER_SYNTHESIS_BUDGETS[normalizedTier];

  console.warn(
    `[GOVERNOR] synthesis tier normalized: original=${
      typeof rawTier === "string" ? `"${rawTier}"` : String(rawTier)
    } (type=${typeof rawTier}) → ${normalizedTier} (clamp to safe default; ` +
    `see Task #1075). maxAttempts=${fallback.maxAttempts}, policy=${fallback.policy}.`,
  );

  const sessionId = options?.sessionId;
  if (typeof sessionId === "number" && Number.isFinite(sessionId)) {
    // Emit a structured audit row analogous to `phase_retry_limit_normalized`.
    // Best-effort — must never throw out of the lookup. `logSessionEvent`
    // is already imported statically at the top of this module so no new
    // module-graph edge is introduced.
    logSessionEvent(sessionId, "synthesis_tier_normalized", {
      originalTier:
        typeof rawTier === "string" ? rawTier : (rawTier ?? null),
      originalTierType: typeof rawTier,
      normalizedTier,
      normalizedMaxAttempts: fallback.maxAttempts,
      normalizedPolicy: fallback.policy,
      reason:
        "tier not in TIER_SYNTHESIS_BUDGETS; clamped to safe default (Task #1075)",
    }).catch((err: unknown) => {
      console.warn("[execution-governor] advisory path failed:", err instanceof Error ? err.message : String(err));
    });
  }

  return { ...fallback };
}

export function createGovernorDecision(
  input: string,
  phaseRoute: string[],
  decisionState: DecisionState | null | undefined,
  weights?: ClassifierWeights,
  thresholds?: TierThresholds,
  lockedRouteFamily?: string | null,
): GovernorDecision {
  const classification = classifyInput(input, weights, thresholds);
  const budget = getExecutionBudget(classification.tier, lockedRouteFamily);
  const synthesisBudget = getSynthesisBudget(classification.tier);
  const preflight = preflightSufficiency(input, lockedRouteFamily);

  const skipDecisions = new Map<string, PhaseSkipDecision>();
  for (let i = 0; i < phaseRoute.length; i++) {
    const phaseId = phaseRoute[i];
    const decision = shouldSkipPhase(classification.tier, phaseId, input, decisionState, i, phaseRoute);
    skipDecisions.set(phaseId, decision);
  }

  return {
    classification,
    budget,
    synthesisBudget,
    phaseSkipDecisions: skipDecisions,
    preflightSufficiency: preflight,
    lockedRouteFamily,
  };
}

/**
 * Returns whether the current `callCount` / `elapsedMs` has exceeded
 * the execution budget for `tier`. The `routeProfile === "express"`
 * shortcut bypasses the tier lookup entirely (uses
 * `EXPRESS_BUDGET_OVERRIDE`); otherwise the tier is run through
 * `normalizeExecutionTier` (Task #1076) so an unknown tier value can no
 * longer reach the inline `TIER_BUDGETS[tier]` index expression and
 * trigger a `TypeError` (or — once the spread variant in
 * `getExecutionBudget` is hardened — silently degrade through an
 * empty-object budget). The reason strings carry the *normalized* tier
 * label so downstream audit / log consumers see the value actually used
 * to compute the budget.
 *
 * @param tier - The governor tier whose execution budget to compare against.
 * @param callCount - Number of model calls made so far in this session.
 * @param elapsedMs - Wall-clock milliseconds elapsed in this session.
 * @param routeProfile - When `"express"`, uses `EXPRESS_BUDGET_OVERRIDE`
 *   regardless of `tier`.
 * @param progress - Optional `{ completedPhases, totalPhases }` for ETA-based
 *   time-ceiling extension once at least 3 phases have completed.
 * @param options.sessionId - Optional session id; when provided, the
 *   `execution_tier_normalized` audit row is written against it on the
 *   clamp path. When absent, the clamp still happens but no audit row
 *   is emitted.
 */
export function checkBudgetExceeded(
  tier: GovernorTier,
  callCount: number,
  elapsedMs: number,
  routeProfile?: string | null,
  progress?: { completedPhases: number; totalPhases: number },
  options?: { sessionId?: number | null },
): { exceeded: boolean; reason: string | null } {
  let resolvedTier: GovernorTier;
  let budget: ExecutionBudget;
  if (routeProfile === "express") {
    // `EXPRESS_BUDGET_OVERRIDE` is independent of `tier`; resolvedTier
    // is preserved only for the user-facing reason string.
    resolvedTier = tier;
    budget = EXPRESS_BUDGET_OVERRIDE;
  } else {
    const norm = normalizeExecutionTier(tier, options);
    resolvedTier = norm.tier;
    budget = TIER_BUDGETS[resolvedTier];
  }
  if (callCount > budget.maxCalls) {
    return { exceeded: true, reason: `Call budget exceeded: ${callCount}/${budget.maxCalls} calls for ${resolvedTier} tier` };
  }
  let timeCeilingMs = budget.maxTimeMs;
  if (progress && progress.completedPhases >= 3 && routeProfile !== "express") {
    const avgMsPerPhase = elapsedMs / progress.completedPhases;
    const remainingPhases = Math.max(0, progress.totalPhases - progress.completedPhases);
    const estimatedTotalMs = elapsedMs + avgMsPerPhase * remainingPhases;
    timeCeilingMs = Math.max(estimatedTotalMs + 300_000, budget.maxTimeMs);
  }
  if (elapsedMs > timeCeilingMs) {
    const label = progress && progress.completedPhases >= 3 && routeProfile !== "express" ? "ETA-based" : "fixed";
    return { exceeded: true, reason: `Time budget exceeded: ${elapsedMs}ms/${timeCeilingMs}ms for ${resolvedTier} tier (${label})` };
  }
  return { exceeded: false, reason: null };
}

/**
 * Task #1995 — checks whether the execution budget (expressed as a pre-resolved
 * `ExecutionBudget` object) has been exceeded.
 *
 * This variant is used by the DG execution loop so that the budget resolved by
 * `getDGExecutionBudget` (which uses `lockedRouteFamily` as the authoritative
 * route source) actually drives enforcement — rather than having the call site
 * re-resolve the budget via `checkBudgetExceeded` (which would re-read stale
 * `routeProfile`).
 *
 * The ETA-based time-ceiling extension logic from `checkBudgetExceeded` is
 * replicated here so enforcement behaviour is identical once the budget is
 * determined.
 *
 * @param resolvedBudget - Pre-resolved `ExecutionBudget` from `getDGExecutionBudget`.
 * @param tier - The effective `GovernorTier`; used only in the reason string.
 * @param callCount - Number of model calls made so far.
 * @param elapsedMs - Wall-clock milliseconds elapsed.
 * @param isExpressRoute - True when the resolved budget came from the express override.
 * @param progress - Optional phase-progress for ETA-based ceiling extension.
 */
export function checkBudgetExceededWithResolvedBudget(
  resolvedBudget: ExecutionBudget,
  tier: GovernorTier,
  callCount: number,
  elapsedMs: number,
  isExpressRoute: boolean,
  progress?: { completedPhases: number; totalPhases: number },
): { exceeded: boolean; reason: string | null } {
  if (callCount > resolvedBudget.maxCalls) {
    return { exceeded: true, reason: `Call budget exceeded: ${callCount}/${resolvedBudget.maxCalls} calls for ${tier} tier (DG-resolved)` };
  }
  let timeCeilingMs = resolvedBudget.maxTimeMs;
  if (progress && progress.completedPhases >= 3 && !isExpressRoute) {
    const avgMsPerPhase = elapsedMs / progress.completedPhases;
    const remainingPhases = Math.max(0, progress.totalPhases - progress.completedPhases);
    const estimatedTotalMs = elapsedMs + avgMsPerPhase * remainingPhases;
    timeCeilingMs = Math.max(estimatedTotalMs + 300_000, resolvedBudget.maxTimeMs);
  }
  if (elapsedMs > timeCeilingMs) {
    const label = progress && progress.completedPhases >= 3 && !isExpressRoute ? "ETA-based" : "fixed";
    return { exceeded: true, reason: `Time budget exceeded: ${elapsedMs}ms/${timeCeilingMs}ms for ${tier} tier (DG-resolved, ${label})` };
  }
  return { exceeded: false, reason: null };
}

export function buildEscalationEvent(
  sessionId: number,
  fromTier: GovernorTier,
  toTier: GovernorTier,
  reason: string,
  phaseIndex: number,
): EscalationEvent {
  return {
    sessionId,
    fromTier,
    toTier,
    reason,
    timestamp: Date.now(),
    phaseIndex,
  };
}

export async function logClassificationTelemetry(
  sessionId: number,
  telemetry: ClassificationTelemetry,
): Promise<void> {
  try {
    await logTelemetryEvent(sessionId, {
      event: "governor_classification",
      timestamp_ms: Date.now(),
      run_id: String(sessionId),
      module_id: "GOVERNOR",
      module_type: "routing",
      attempt: 0,
      tier: telemetry.assignedTier,
      composite_score: telemetry.scores.composite,
      hard_override: !!telemetry.hardOverride,
      config_version: telemetry.configVersion,
      retries_triggered: telemetry.retriesTriggered,
      validation_failures: telemetry.validationFailures,
      escalation_count: telemetry.escalationEvents.length,
      latency_ms: telemetry.latencyMs,
      final_outcome: telemetry.finalOutcome,
      decision_type: telemetry.decisionType,
    });

    await logSessionEvent(sessionId, "governor_classification", {
      assignedTier: telemetry.assignedTier,
      scores: telemetry.scores,
      hardOverride: telemetry.hardOverride,
      configVersion: telemetry.configVersion,
      retriesTriggered: telemetry.retriesTriggered,
      validationFailures: telemetry.validationFailures,
      escalationEvents: telemetry.escalationEvents.map(e => ({
        fromTier: e.fromTier,
        toTier: e.toTier,
        reason: e.reason,
        phaseIndex: e.phaseIndex,
      })),
      latencyMs: telemetry.latencyMs,
      finalOutcome: telemetry.finalOutcome,
      decisionType: telemetry.decisionType,
    });
  } catch (err) {
    console.error(`[GOVERNOR] Failed to log classification telemetry for session ${sessionId}:`, err);
  }
}

export async function logEscalation(
  sessionId: number,
  event: EscalationEvent,
): Promise<void> {
  try {
    await logSessionEvent(sessionId, "governor_escalation", {
      fromTier: event.fromTier,
      toTier: event.toTier,
      reason: event.reason,
      phaseIndex: event.phaseIndex,
      timestamp: event.timestamp,
    });
    console.log(`[GOVERNOR] Session ${sessionId}: ESCALATION ${event.fromTier} → ${event.toTier} at phase ${event.phaseIndex} — ${event.reason}`);
  } catch (err) {
    console.error(`[GOVERNOR] Failed to log escalation for session ${sessionId}:`, err);
  }
}

export function extractMissingInputs(output: string): string[] {
  const missingInputs: string[] = [];

  const patterns = [
    /(?:missing|need|require|lack)\s+(?:more\s+)?(?:information|data|context|details)\s+(?:about|on|regarding|for)\s+([^.!?\n]+)/gi,
    /(?:without|lacking)\s+(?:knowing|understanding|seeing)\s+([^.!?\n]+)/gi,
    /(?:unclear|unknown|unspecified):\s*([^.!?\n]+)/gi,
    /(?:need to know|would need to know|must know|should specify)\s+([^.!?\n]+)/gi,
    /(?:insufficient|incomplete)\s+(?:data|information|context)\s+(?:about|on|regarding|for)\s+([^.!?\n]+)/gi,
  ];

  for (const rx of patterns) {
    let match: RegExpExecArray | null;
    while ((match = rx.exec(output)) !== null) {
      const extracted = match[1]?.trim();
      if (extracted && extracted.length > 3 && extracted.length < 200 && !missingInputs.includes(extracted)) {
        missingInputs.push(extracted);
      }
    }
  }

  if (missingInputs.length === 0) {
    const lower = output.toLowerCase();
    if (lower.includes("insufficient data") || lower.includes("not enough information")) {
      missingInputs.push("Additional context or data to support a definitive conclusion");
    }
    if (lower.includes("ambiguous") || lower.includes("unclear")) {
      missingInputs.push("Clarification of the specific scenario or parameters in question");
    }
  }

  return missingInputs;
}

export function formatUnderdeterminedOutput(
  currentOutput: string,
  missingInputs?: string[],
): string {
  const conditionalGuidance = currentOutput.trim();
  const resolvedMissing = missingInputs && missingInputs.length > 0 ? missingInputs : extractMissingInputs(currentOutput);
  const missingSection = resolvedMissing.length > 0
    ? `\n\nMISSING INPUTS:\nThe following information would be needed to provide a definitive answer:\n${resolvedMissing.map(m => `- ${m}`).join("\n")}`
    : "";
  const disclaimer = "\n\nNOTE: This response is conditional. The guidance above is based on available information but cannot be treated as a definitive recommendation without the missing inputs identified above.";

  return `${conditionalGuidance}${missingSection}${disclaimer}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Adaptive routing v2 (task #773)
//
// Re-exports the prompt-complexity-driven routing helpers and exposes a
// flag-gated variant the routes/phase-controller can use without altering
// the existing tier flow when the flag is OFF.
// ─────────────────────────────────────────────────────────────────────────────

import { featureFlags as _featureFlags } from "./feature-flags";
import {
  selectAdaptiveRoutingProfile as _selectAdaptiveRoutingProfile,
  evaluateEscalation as _evaluateEscalation,
  evaluateDeescalation as _evaluateDeescalation,
  mapComplexityToTier as _mapComplexityToTier,
  type RoutingMode,
  type AdaptiveRoutingProfile,
  type EscalationDecision,
  type DeescalationDecision,
} from "./output/adaptive-routing";
import { classifyPromptComplexity as _classifyPromptComplexity } from "./output/prompt-complexity-classifier";

export {
  _selectAdaptiveRoutingProfile as selectAdaptiveRoutingProfile,
  _evaluateEscalation as evaluateRouteEscalation,
  _evaluateDeescalation as evaluateRouteDeescalation,
  _mapComplexityToTier as mapPromptComplexityToTier,
};
export type { RoutingMode, AdaptiveRoutingProfile, EscalationDecision, DeescalationDecision };

/**
 * Flag-gated entry point. When ADAPTIVE_ROUTING_V2 is on, classifies the
 * prompt and returns the routing profile. When off, returns null and
 * callers fall back to the existing tier-based flow.
 */
export function maybeAdaptiveRoutingProfile(
  input: string,
): AdaptiveRoutingProfile | null {
  if (!_featureFlags.adaptiveRoutingV2) return null;
  const c = _classifyPromptComplexity(input);
  return _selectAdaptiveRoutingProfile(c.complexity);
}


// ── Task #2376 — Session Execution Plan re-exports ──────────────────────────
// Consumers import plan helpers from here so they don't need to know about
// session-execution-plan.ts directly.
export { buildAndSealExecutionPlan, validateExecutionPlanHash, createLegacyExecutionPlanAdapter } from "./session-execution-plan";
// Task #2377 — planning-time classifier re-exported so phase-controller and
// routes.ts both import from a single known location (execution-governor.ts).
export { classifyQuantitativeGrounding } from "./quantitative-grounding-engine";
