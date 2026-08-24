import { createHash } from "crypto";
import { SessionExecutionFenceLostError } from "./execution-generation-fence";

/**
 * Final release stabilization contract.
 *
 * This module is deliberately dependency-light so every runtime entry point can
 * use the same plan-authority, progress-accounting, degradation, and delivery
 * semantics without creating another routing or finalization authority.
 */

export type CanonicalDeliveryState =
  | "delivered"
  | "delivered_advisory"
  | "withheld"
  | "failed"
  | "pending";

export type CollectiveLogicalDisposition =
  | "completed_clean"
  | "completed_degraded"
  | "failed"
  | "blocked_by_failed_prerequisite"
  | "missing";

export interface PhaseDegradationRecord {
  phaseId: string;
  reason: string;
  layer: "transport" | "provider" | "latency" | "semantic" | "evidence" | "quality" | "structural" | "unknown";
  severity: "informational" | "certification_blocking";
  source: string;
  recordedAt: string;
}

export interface ProgressivePhaseDisposition {
  phaseId: string;
  status: "passed" | "failed" | "hardlocked" | "blocked";
  phaseStatus?: string | null;
  degradationReason?: string | null;
  blockReason?: string | null;
}

export interface ProgressiveCollectiveSnapshot {
  status: "pending" | "in_progress" | "complete" | "partial_phase_failure";
  plannedPhaseIds: string[];
  completedPhaseIds: string[];
  degradedPhaseIds: string[];
  failedPhaseIds: string[];
  blockedPhaseIds: string[];
  missingPhaseIds: string[];
  phaseDegradationRecords: PhaseDegradationRecord[];
  rawPhasePassedEvents?: number;
  semanticReruns?: number;
  source: string;
  updatedAt: string;
}

function stableUnique(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function isExpressPhaseRoute(phaseIds: readonly string[], routeProfile?: string | null): boolean {
  if (routeProfile === "express") return true;
  return phaseIds.length === 2 && phaseIds[0] === "phase_1" && phaseIds[1] === "phase_24";
}

export function exactOrderedPhaseRouteMatch(expected: readonly string[], actual: readonly string[]): boolean {
  if (expected.length !== actual.length) return false;
  if (new Set(expected).size !== expected.length) return false;
  if (new Set(actual).size !== actual.length) return false;
  return expected.every((id, index) => id === actual[index]);
}

export function buildRequiredCollectiveAuthorityFromRoute(args: {
  sessionId: number;
  phaseIds: readonly string[];
  routeProfile?: string | null;
  source: string;
  now?: Date;
}) {
  const phaseIds = stableUnique(args.phaseIds);
  if (phaseIds.length === 0) throw new Error("collective plan cannot be sealed from an empty route");
  if (isExpressPhaseRoute(phaseIds, args.routeProfile)) {
    return { required: false as const, phaseIds };
  }
  if (phaseIds.length !== args.phaseIds.length) {
    throw new Error("collective plan route contains duplicate or empty phase IDs");
  }
  const now = args.now ?? new Date();
  const sealedAt = now.toISOString();
  const canonicalPayload = JSON.stringify({ version: 1, phaseIds });
  const hash = createHash("sha256").update(canonicalPayload).digest("hex");
  const planId = `cp-${args.sessionId}-${hash.slice(0, 20)}`;
  const plan = {
    version: 1,
    planId,
    phaseIds,
    profile: args.routeProfile ?? "full",
    isExpress: false,
    decisions: phaseIds.map((phaseId, index) => ({
      phaseId,
      included: true,
      source: "pre_execution_required_route",
      reason: "phase was present in the exact ordered route sealed before phase execution",
      index,
    })),
    rationale: ["required collective plan sealed before phase execution"],
  };
  const seal = {
    version: 1,
    algorithm: "sha256",
    hash,
    source: args.source,
    sealedAt,
    phaseCount: phaseIds.length,
  };
  const execution: ProgressiveCollectiveSnapshot = {
    status: "pending",
    plannedPhaseIds: [...phaseIds],
    completedPhaseIds: [],
    degradedPhaseIds: [],
    failedPhaseIds: [],
    blockedPhaseIds: [],
    missingPhaseIds: [...phaseIds],
    phaseDegradationRecords: [],
    source: "pre_execution_plan_seal",
    updatedAt: sealedAt,
  };
  return { required: true as const, phaseIds, planId, plan, seal, execution };
}

export function classifyDegradation(args: {
  phaseId: string;
  phaseStatus?: string | null;
  reason?: string | null;
  source?: string | null;
  now?: Date;
}): PhaseDegradationRecord | null {
  const status = (args.phaseStatus ?? "").toLowerCase();
  const reason = (args.reason ?? "").trim();
  if (status !== "degraded" && status !== "partial" && !reason) return null;
  const haystack = `${status} ${reason}`.toLowerCase();
  let layer: PhaseDegradationRecord["layer"] = "unknown";
  if (/semantic|contradict|coheren|verification/.test(haystack)) layer = "semantic";
  else if (/evidence|citation|source|ground/.test(haystack)) layer = "evidence";
  else if (/quality|obligation|validator/.test(haystack)) layer = "quality";
  else if (/timeout|latency|slow/.test(haystack)) layer = "latency";
  else if (/provider|model|fallback|quota|rate/.test(haystack)) layer = "provider";
  else if (/socket|stream|eio|econn|epipe|transport/.test(haystack)) layer = "transport";
  else if (/schema|parse|structure|format/.test(haystack)) layer = "structural";
  // Until a persisted reason proves the degradation is transport-only and fully
  // recovered, fail closed for certification. This prevents another certified
  // result with nine unexplained degraded phases.
  const severity: PhaseDegradationRecord["severity"] = "certification_blocking";
  return {
    phaseId: args.phaseId,
    reason: reason || "degraded_without_persisted_reason",
    layer,
    severity,
    source: args.source ?? "phase_execution",
    recordedAt: (args.now ?? new Date()).toISOString(),
  };
}

export function mergeProgressiveCollectiveSnapshot(args: {
  plannedPhaseIds: readonly string[];
  previous?: Partial<ProgressiveCollectiveSnapshot> | null;
  dispositions: readonly ProgressivePhaseDisposition[];
  source: string;
  now?: Date;
}): ProgressiveCollectiveSnapshot {
  const planned = stableUnique(args.plannedPhaseIds);
  const plannedSet = new Set(planned);
  const completed = new Set((args.previous?.completedPhaseIds ?? []).filter(id => plannedSet.has(id)));
  const degraded = new Set((args.previous?.degradedPhaseIds ?? []).filter(id => plannedSet.has(id)));
  const failed = new Set((args.previous?.failedPhaseIds ?? []).filter(id => plannedSet.has(id)));
  const blocked = new Set((args.previous?.blockedPhaseIds ?? []).filter(id => plannedSet.has(id)));
  const records = new Map<string, PhaseDegradationRecord>();
  for (const record of args.previous?.phaseDegradationRecords ?? []) records.set(record.phaseId, record);

  for (const disposition of args.dispositions) {
    if (!plannedSet.has(disposition.phaseId)) continue;
    if (disposition.status === "passed") {
      completed.add(disposition.phaseId);
      failed.delete(disposition.phaseId);
      blocked.delete(disposition.phaseId);
      const record = classifyDegradation({
        phaseId: disposition.phaseId,
        phaseStatus: disposition.phaseStatus,
        reason: disposition.degradationReason,
        source: args.source,
        now: args.now,
      });
      if (record) {
        degraded.add(disposition.phaseId);
        records.set(disposition.phaseId, record);
      }
    } else if (disposition.status === "blocked") {
      blocked.add(disposition.phaseId);
      failed.delete(disposition.phaseId);
      completed.delete(disposition.phaseId);
      degraded.delete(disposition.phaseId);
      records.delete(disposition.phaseId);
    } else {
      failed.add(disposition.phaseId);
      blocked.delete(disposition.phaseId);
      completed.delete(disposition.phaseId);
      degraded.delete(disposition.phaseId);
      records.delete(disposition.phaseId);
    }
  }

  const missing = planned.filter(id => !completed.has(id) && !failed.has(id) && !blocked.has(id));
  const status: ProgressiveCollectiveSnapshot["status"] =
    failed.size > 0 || blocked.size > 0 ? "partial_phase_failure" :
    missing.length === 0 ? "complete" :
    completed.size > 0 ? "in_progress" : "pending";
  return {
    status,
    plannedPhaseIds: planned,
    completedPhaseIds: planned.filter(id => completed.has(id)),
    degradedPhaseIds: planned.filter(id => degraded.has(id)),
    failedPhaseIds: planned.filter(id => failed.has(id)),
    blockedPhaseIds: planned.filter(id => blocked.has(id)),
    missingPhaseIds: missing,
    phaseDegradationRecords: planned.flatMap(id => records.has(id) ? [records.get(id)!] : []),
    rawPhasePassedEvents: args.previous?.rawPhasePassedEvents,
    semanticReruns: args.previous?.semanticReruns,
    source: args.source,
    updatedAt: (args.now ?? new Date()).toISOString(),
  };
}

export function degradationBlocksCertification(snapshot: Partial<ProgressiveCollectiveSnapshot> | null | undefined): boolean {
  if (!snapshot) return false;
  if ((snapshot.degradedPhaseIds ?? []).length === 0) return false;
  const records = snapshot.phaseDegradationRecords ?? [];
  if (records.length === 0) return true;
  return records.some(record => record.severity === "certification_blocking");
}

export function deriveCanonicalDeliveryState(publicationState?: string | null, outputStatus?: string | null): CanonicalDeliveryState {
  if (outputStatus === "delivered") return publicationState === "advisory" ? "delivered_advisory" : "delivered";
  if (outputStatus === "degraded") return "delivered_advisory";
  if (outputStatus === "withheld" || publicationState === "withheld") return "withheld";
  if (outputStatus === "failed" || publicationState === "failed") return "failed";
  return "pending";
}

/**
 * Fail-closed pre-execution gate. New non-express sessions must have a required,
 * sealed collective plan before the first heartbeat/model call. This function
 * also upgrades the api_focused legacy-recovery path in place before execution.
 */
export async function ensureRequiredCollectivePlanBeforeExecution(args: {
  storage: any;
  sessionId: number;
  phaseRoute: readonly string[];
  routeProfile?: string | null;
  source?: string;
  /**
   * Recovery workers supply their claim generation.  This gate runs before
   * dispatch, so its plan/seal upgrade must be part of that same ownership
   * fence rather than a read-then-unqualified-write window.
   */
  expectedExecutionGeneration?: number;
}): Promise<{ phaseIds: string[]; required: boolean; planId?: string }> {
  const session = await args.storage.getSession(args.sessionId);
  if (!session) throw new Error(`session ${args.sessionId} not found before collective-plan seal`);
  if (
    args.expectedExecutionGeneration !== undefined &&
    (session.routeExecutionGeneration ?? 0) !== args.expectedExecutionGeneration
  ) {
    throw new SessionExecutionFenceLostError(
      args.sessionId,
      args.expectedExecutionGeneration,
      "ensureRequiredCollectivePlanBeforeExecution.read",
    );
  }
  const route = [...args.phaseRoute];
  if (isExpressPhaseRoute(route, args.routeProfile ?? session.routeProfile ?? null)) {
    return { phaseIds: route, required: false };
  }
  const ai = (session.adaptiveIntelligence ?? {}) as Record<string, any>;
  const existingPlan = ai.collectivePhasePlan as Record<string, any> | null | undefined;
  const existingIds = Array.isArray(existingPlan?.phaseIds) ? existingPlan!.phaseIds as string[] : [];
  const existingRequired = ai.collectivePlanRequired === true;
  const existingSeal = ai.collectivePlanSeal as Record<string, unknown> | null | undefined;
  if (existingRequired && existingSeal && exactOrderedPhaseRouteMatch(existingIds, route)) {
    return { phaseIds: route, required: true, planId: String(ai.collectivePlanId ?? existingPlan?.planId ?? "") };
  }

  const authority = buildRequiredCollectiveAuthorityFromRoute({
    sessionId: args.sessionId,
    phaseIds: route,
    routeProfile: args.routeProfile ?? session.routeProfile ?? null,
    source: args.source ?? "pre_execution_required_plan_gate",
  });
  if (!authority.required) return { phaseIds: route, required: false };

  await args.storage.updateSessionAdaptiveIntelligence(args.sessionId, {
    collectivePlanRequired: true,
    collectivePlanId: authority.planId,
    collectivePlanSeal: authority.seal,
    collectivePhasePlan: authority.plan,
    collectivePlanExecution: authority.execution,
    collectivePlanLegacyRecoveryUpgradedAt: new Date().toISOString(),
  }, args.expectedExecutionGeneration);
  const routeWritten = args.expectedExecutionGeneration === undefined
    ? (await args.storage.updateSessionPhaseRoute(args.sessionId, authority.phaseIds), true)
    : await args.storage.updateSessionPhaseRouteIfGenerationMatches(
      args.sessionId,
      args.expectedExecutionGeneration,
      authority.phaseIds,
    );
  if (!routeWritten) {
    throw new SessionExecutionFenceLostError(
      args.sessionId,
      args.expectedExecutionGeneration!,
      "ensureRequiredCollectivePlanBeforeExecution.phase_route",
    );
  }
  const auditWrite = args.expectedExecutionGeneration === undefined
    ? (await args.storage.createAuditLog({
      sessionId: args.sessionId,
      action: "collective_plan_required_before_execution",
      details: {
        source: args.source ?? "pre_execution_required_plan_gate",
        collectivePlanId: authority.planId,
        seal: authority.seal,
        phaseIds: authority.phaseIds,
      },
    }), { written: true })
    : await args.storage.createAuditLogIfGenerationMatches(
      args.sessionId,
      args.expectedExecutionGeneration,
      {
        action: "collective_plan_required_before_execution",
        details: {
          source: args.source ?? "pre_execution_required_plan_gate",
          collectivePlanId: authority.planId,
          seal: authority.seal,
          phaseIds: authority.phaseIds,
        },
      },
    );
  if (!auditWrite.written) {
    throw new SessionExecutionFenceLostError(
      args.sessionId,
      args.expectedExecutionGeneration!,
      "ensureRequiredCollectivePlanBeforeExecution.audit",
    );
  }

  const verified = await args.storage.getSession(args.sessionId);
  if (
    args.expectedExecutionGeneration !== undefined &&
    (verified?.routeExecutionGeneration ?? 0) !== args.expectedExecutionGeneration
  ) {
    throw new SessionExecutionFenceLostError(
      args.sessionId,
      args.expectedExecutionGeneration,
      "ensureRequiredCollectivePlanBeforeExecution.verify",
    );
  }
  const verifiedAi = (verified?.adaptiveIntelligence ?? {}) as Record<string, any>;
  const verifiedIds = verifiedAi.collectivePhasePlan?.phaseIds;
  if (verifiedAi.collectivePlanRequired !== true || !verifiedAi.collectivePlanSeal ||
      !Array.isArray(verifiedIds) || !exactOrderedPhaseRouteMatch(verifiedIds, authority.phaseIds)) {
    throw new Error(`collective plan authority verification failed before session ${args.sessionId} execution`);
  }
  return { phaseIds: authority.phaseIds, required: true, planId: authority.planId };
}

export async function persistProgressiveCollectiveSnapshot(args: {
  storage: any;
  sessionId: number;
  dispositions: readonly ProgressivePhaseDisposition[];
  source: string;
  capturedGeneration?: number;
}): Promise<ProgressiveCollectiveSnapshot | null> {
  const session = await args.storage.getSession(args.sessionId);
  if (!session) return null;
  const ai = (session.adaptiveIntelligence ?? {}) as Record<string, any>;
  const planIds = ai.collectivePhasePlan?.phaseIds;
  if (ai.collectivePlanRequired !== true || !Array.isArray(planIds) || planIds.length === 0) return null;
  const snapshot = mergeProgressiveCollectiveSnapshot({
    plannedPhaseIds: planIds,
    previous: ai.collectivePlanExecution ?? null,
    dispositions: args.dispositions,
    source: args.source,
  });
  await args.storage.updateSessionAdaptiveIntelligence(
    args.sessionId,
    {
      collectivePlanExecution: snapshot,
      phaseDegradationRecords: snapshot.phaseDegradationRecords,
    },
    args.capturedGeneration,
  );
  if (args.capturedGeneration === undefined) {
    await args.storage.createAuditLog({
      sessionId: args.sessionId,
      action: "collective_plan_execution_progress",
      details: snapshot,
    });
  } else {
    const result = await args.storage.createAuditLogIfGenerationMatches(
      args.sessionId,
      args.capturedGeneration,
      {
        action: "collective_plan_execution_progress",
        details: snapshot,
      },
    );
    if (!result?.written) {
      throw new Error(
        `[COLLECTIVE_PROGRESS_FENCE_LOST] session=${args.sessionId} generation=${args.capturedGeneration}`,
      );
    }
  }
  return snapshot;
}
