/**
 * Task #2376 — Session Execution Plan: build, seal, validate, and adapt helpers.
 *
 * Kept in a separate module to avoid circular imports:
 *   - execution-governor.ts imports resolveCanonicalRouteAuthority from phase-classification.ts
 *   - phase-classification.ts imports validateExecutionPlanHash from here
 *   - execution-governor.ts imports buildAndSealExecutionPlan from here
 *
 * No file in this module imports from execution-governor.ts or phase-classification.ts.
 */

import { createHash, randomUUID } from "crypto";
import type { SessionExecutionPlan, PlannedPhase, RoutePolicy, QuantitativeGroundingPlan } from "./types";

// ── Internal helpers ────────────────────────────────────────────────────────

function _isDecisionFamily(family: string): boolean {
  return family.includes("decision") || family === "decision";
}

/**
 * Compute the SHA-256 hash over the canonical plan content fields.
 * The hash covers only stable identity fields — not timestamps — so that
 * tamper detection catches mutations to route/phase/policy data.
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

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Build, hash, and deep-freeze a SessionExecutionPlan.
 *
 * Called by the governor immediately after route locking. The returned plan
 * is frozen (Object.freeze) and carries a hash; any downstream mutation will
 * cause validateExecutionPlanHash to return false.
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
}): SessionExecutionPlan {
  const now = new Date().toISOString();
  const isDecision = args.isDecisionRoute;
  const isPAR = args.isPersonalAdvisory;

  const routePolicy: RoutePolicy = {
    synthesisPolicy: isDecision ? "full_ladder" : (isPAR ? "bounded_retry" : "single_shot"),
    certificationEligible: isDecision,
    advisoryRecoveryEnabled: !isDecision,
  };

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
  });
}
