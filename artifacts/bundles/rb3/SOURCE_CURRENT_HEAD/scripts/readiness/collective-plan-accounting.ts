import { deriveCanonicalDeliveryState } from "../../server/lib/runtime/release-stabilization";
export interface CollectiveCanaryAccounting {
  phaseRoute: string[];
  lockedRouteFamily: string | null;
  plannedPhaseIds: string[];
  intentionallyOmittedPhaseIds: string[];
  completedPhaseIds: string[];
  degradedPhaseIds: string[];
  failedPhaseIds: string[];
  missingPhaseIds: string[];
  rawPhasePassedEventCount: number;
  semanticRerunCount: number;
  executionStatus: string | null;
  completionProofPresent: boolean;
  routeMatchesPlan: boolean;
  complete: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function strings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const normalized = item.trim();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}

function numberOrZero(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function parseCollectiveCanaryAccounting(payload: unknown): CollectiveCanaryAccounting {
  const root = asRecord(payload) ?? {};
  const plan = asRecord(root.collectivePhasePlan);
  const execution = asRecord(root.collectivePlanExecution);
  const accounting = asRecord(root.phaseAccounting);
  const plannedPhaseIds = strings(plan?.phaseIds);
  const phaseRoute = strings(root.phaseRoute).filter((phaseId) => !phaseId.startsWith("_"));
  const completedPhaseIds = strings(execution?.completedPhaseIds ?? accounting?.distinctCompletedPhaseIds);
  const degradedPhaseIds = strings(execution?.degradedPhaseIds ?? accounting?.degradedPhaseIds);
  const failedPhaseIds = strings(execution?.failedPhaseIds ?? accounting?.failedPhaseIds);
  const missingPhaseIds = strings(execution?.missingPhaseIds);
  const decisions = Array.isArray(plan?.decisions) ? plan.decisions : [];
  const intentionallyOmittedPhaseIds = decisions
    .map(asRecord)
    .filter((decision): decision is Record<string, unknown> =>
      decision !== null &&
      decision.included === false &&
      decision.source === "not_material" &&
      typeof decision.phaseId === "string",
    )
    .map((decision) => String(decision.phaseId));
  const executionStatus = typeof execution?.status === "string" ? execution.status : null;
  const completionProofPresent = execution !== null;
  const routeMatchesPlan =
    phaseRoute.length === plannedPhaseIds.length &&
    phaseRoute.every((phaseId, index) => phaseId === plannedPhaseIds[index]);
  const completedSet = new Set(completedPhaseIds);
  const computedMissing = plannedPhaseIds.filter((phaseId) => !completedSet.has(phaseId));
  const effectiveMissing = missingPhaseIds.length > 0 ? missingPhaseIds : computedMissing;
  const complete =
    plannedPhaseIds.length > 0 &&
    completionProofPresent &&
    executionStatus === "complete" &&
    effectiveMissing.length === 0 &&
    failedPhaseIds.length === 0 &&
    routeMatchesPlan;

  return {
    phaseRoute,
    lockedRouteFamily: typeof root.lockedRouteFamily === "string" ? root.lockedRouteFamily : null,
    plannedPhaseIds,
    intentionallyOmittedPhaseIds,
    completedPhaseIds,
    degradedPhaseIds,
    failedPhaseIds,
    missingPhaseIds: effectiveMissing,
    rawPhasePassedEventCount: numberOrZero(execution?.rawPhasePassedEventCount ?? accounting?.rawPhasePassedEventCount),
    semanticRerunCount: numberOrZero(execution?.rerunCount ?? accounting?.semanticRerunCount),
    executionStatus,
    completionProofPresent,
    routeMatchesPlan,
    complete,
  };
}

export function assertCollectiveCanaryComplete(accounting: CollectiveCanaryAccounting): void {
  if (accounting.plannedPhaseIds.length === 0) {
    throw new Error("Canary has no persisted collective phase plan");
  }
  if (!accounting.routeMatchesPlan) {
    throw new Error(
      `Persisted phase route differs from collective plan: ` +
      `route=[${accounting.phaseRoute.join(",")}] plan=[${accounting.plannedPhaseIds.join(",")}]`,
    );
  }
  if (!accounting.completionProofPresent) {
    throw new Error("Canary has a collective phase plan but no trustworthy completion proof");
  }
  if (accounting.executionStatus !== "complete") {
    throw new Error(
      `Collective plan did not complete: status=${accounting.executionStatus ?? "null"} ` +
      `completed=${accounting.completedPhaseIds.length}/${accounting.plannedPhaseIds.length} ` +
      `missing=[${accounting.missingPhaseIds.join(",")}] failed=[${accounting.failedPhaseIds.join(",")}]`,
    );
  }
  if (!accounting.complete) {
    throw new Error(
      `Collective plan accounting is inconsistent: completed=${accounting.completedPhaseIds.length}/` +
      `${accounting.plannedPhaseIds.length} missing=[${accounting.missingPhaseIds.join(",")}] ` +
      `failed=[${accounting.failedPhaseIds.join(",")}] routeMatches=${accounting.routeMatchesPlan}`,
    );
  }
}


export function normalizeCanaryDeliveryProjection(session: { publicationState?: string | null; outputStatus?: string | null; deliveryState?: string | null }) {
  return session.deliveryState ?? deriveCanonicalDeliveryState(session.publicationState, session.outputStatus);
}
