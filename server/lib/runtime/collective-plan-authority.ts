import { createHash } from "node:crypto";
import {
  buildCollectivePhasePlan,
  COLLECTIVE_STANDARD_PHASE_ORDER,
  type CollectivePhasePlan,
  type PhaseMaterialDecision,
} from "./collective-phase-plan";
import { resolvePhaseFamily, type PhaseFamily } from "./decision-route-authority";

/**
 * Runtime authority helpers for the persisted collective phase plan.
 *
 * The planner owns phase membership. Route-family authorities may annotate,
 * emphasize, or add a newly material perspective through the explicit runtime
 * extension function below, but they may not independently rebuild the route.
 */

export type CollectivePlanExecutionStatus =
  | "not_applicable"
  | "pending"
  | "complete"
  | "partial_infra_abort"
  | "partial_phase_failure";

export interface CollectivePlanErrorEvidence {
  errorClass: string;
  errorCode: string | null;
  errorMessage: string;
  stackPreview: string | null;
  source: string;
}

export interface CollectivePlanExecutionSnapshot {
  status: CollectivePlanExecutionStatus;
  planVersion: string | null;
  plannedPhaseIds: string[];
  completedPhaseIds: string[];
  /** Completed phases whose terminal disposition was intentionally degraded/PARTIAL. Optional for legacy persisted snapshots. */
  degradedPhaseIds?: string[];
  missingPhaseIds: string[];
  failedPhaseIds: string[];
  /** Planned phases terminally blocked by an explicitly failed prerequisite. */
  blockedPhaseIds?: string[];
  intentionallyOmittedPhaseIds: string[];
  /** Raw count of phase_passed audit receipts; reruns are counted separately. */
  rawPhasePassedEventCount: number;
  rerunCount: number;
  completionRatio: number | null;
  source: string;
  capturedAt: string;
  error: CollectivePlanErrorEvidence | null;
}

export interface PhaseRouteReconciliation {
  phaseIds: string[];
  addedByAuthority: string[];
  removedByAuthority: string[];
  duplicateCandidatePhaseIds: string[];
  orderMismatch: boolean;
  exactMatch: boolean;
  drifted: boolean;
}

export interface CollectivePlanExtensionRequest {
  requestId: string;
  authority: "runtime_materiality";
  sourceComponent: string;
  phaseIds: string[];
  candidatePhaseIds: string[];
  triggeringEvidence: string[];
  reason: string;
  requestedAt: string;
}

export const COLLECTIVE_PLAN_SEAL_VERSION = "collective-plan-seal-v1" as const;

export type CollectivePlanSealSource =
  | "session_creation"
  | "existing_plan_recovery"
  | "legacy_phase_route_recovery"
  | "runtime_materiality_extension";

export interface CollectivePlanSeal {
  sealVersion: typeof COLLECTIVE_PLAN_SEAL_VERSION;
  /** Stable identifier for this exact ordered phase membership. */
  planId: string;
  planVersion: string;
  source: CollectivePlanSealSource;
  phaseCount: number;
  phaseIdsSha256: string;
  sealedAt: string;
}

export interface CollectivePlanSealVerification {
  valid: boolean;
  errors: string[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function uniqueStrings(values: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    const normalized = value.trim();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}

function exactOrderedPhaseIds(values: readonly unknown[], source: string): string[] {
  if (values.length === 0) {
    throw new Error(`[COLLECTIVE_PLAN_INVALID] ${source} contains no phase IDs`);
  }
  const normalized = values.map((value, index) => {
    if (typeof value !== "string") {
      throw new Error(`[COLLECTIVE_PLAN_INVALID] ${source}[${index}] is not a string phase ID`);
    }
    const phaseId = value.trim();
    if (!phaseId) {
      throw new Error(`[COLLECTIVE_PLAN_INVALID] ${source}[${index}] is empty`);
    }
    return phaseId;
  });
  const unique = uniqueStrings(normalized);
  if (unique.length !== normalized.length) {
    const duplicates = uniqueStrings(
      normalized.filter((phaseId, index) => normalized.indexOf(phaseId) !== index),
    );
    throw new Error(
      `[COLLECTIVE_PLAN_INVALID] ${source} contains duplicate phase ID(s): ${duplicates.join(", ")}`,
    );
  }
  return normalized;
}

export function hashCollectivePhaseIds(phaseIds: readonly string[]): string {
  const exact = exactOrderedPhaseIds(phaseIds, "phaseIds");
  return createHash("sha256").update(JSON.stringify(exact)).digest("hex");
}

export function createCollectivePlanSeal(
  plan: CollectivePhasePlan,
  source: CollectivePlanSealSource,
  sealedAt: string = new Date().toISOString(),
): CollectivePlanSeal {
  if (!Number.isFinite(Date.parse(sealedAt))) {
    throw new Error("[COLLECTIVE_PLAN_SEAL_INVALID] sealedAt must be an ISO timestamp");
  }
  const phaseIds = exactOrderedPhaseIds(plan.phaseIds, "collectivePhasePlan.phaseIds");
  const phaseIdsSha256 = hashCollectivePhaseIds(phaseIds);
  return {
    sealVersion: COLLECTIVE_PLAN_SEAL_VERSION,
    planId: `cplan:${phaseIdsSha256}`,
    planVersion: String(plan.version),
    source,
    phaseCount: phaseIds.length,
    phaseIdsSha256,
    sealedAt,
  };
}

export function readCollectivePlanSeal(
  adaptiveIntelligence: unknown,
): CollectivePlanSeal | null {
  const ai = asRecord(adaptiveIntelligence);
  const raw = asRecord(ai?.collectivePlanSeal);
  if (!raw) return null;
  if (
    raw.sealVersion !== COLLECTIVE_PLAN_SEAL_VERSION ||
    typeof raw.planId !== "string" ||
    typeof raw.planVersion !== "string" ||
    typeof raw.source !== "string" ||
    typeof raw.phaseCount !== "number" ||
    typeof raw.phaseIdsSha256 !== "string" ||
    typeof raw.sealedAt !== "string"
  ) {
    return null;
  }
  if (!["session_creation", "existing_plan_recovery", "legacy_phase_route_recovery", "runtime_materiality_extension"].includes(raw.source)) {
    return null;
  }
  return raw as unknown as CollectivePlanSeal;
}

export function verifyCollectivePlanSeal(
  plan: CollectivePhasePlan | null | undefined,
  seal: CollectivePlanSeal | null | undefined,
): CollectivePlanSealVerification {
  const errors: string[] = [];
  if (!plan) return { valid: false, errors: ["collective phase plan is missing"] };
  if (!seal) return { valid: false, errors: ["collective plan seal is missing"] };

  let phaseIds: string[] = [];
  try {
    phaseIds = exactOrderedPhaseIds(plan.phaseIds, "collectivePhasePlan.phaseIds");
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
    return { valid: false, errors };
  }
  if (seal.sealVersion !== COLLECTIVE_PLAN_SEAL_VERSION) {
    errors.push(`unsupported sealVersion=${String(seal.sealVersion)}`);
  }
  const expectedHash = hashCollectivePhaseIds(phaseIds);
  const expectedPlanId = `cplan:${expectedHash}`;
  if (seal.planId !== expectedPlanId) {
    errors.push(`planId mismatch: seal=${seal.planId} plan=${expectedPlanId}`);
  }
  if (seal.planVersion !== String(plan.version)) {
    errors.push(`planVersion mismatch: seal=${seal.planVersion} plan=${String(plan.version)}`);
  }
  if (seal.phaseCount !== phaseIds.length) {
    errors.push(`phaseCount mismatch: seal=${seal.phaseCount} plan=${phaseIds.length}`);
  }
  if (seal.phaseIdsSha256 !== expectedHash) {
    errors.push(`phaseIdsSha256 mismatch: seal=${seal.phaseIdsSha256} plan=${expectedHash}`);
  }
  if (!Number.isFinite(Date.parse(seal.sealedAt))) {
    errors.push("sealedAt is not a valid ISO timestamp");
  }
  return { valid: errors.length === 0, errors };
}

function derivePhaseFamilies(phaseIds: readonly string[]): PhaseFamily[] {
  const present = new Set<PhaseFamily>();
  for (const phaseId of phaseIds) {
    const family = resolvePhaseFamily(phaseId);
    if (family) present.add(family);
  }
  const canonical: PhaseFamily[] = [
    "decision",
    "literal_observation",
    "symbolic_interpretation",
    "media_analysis",
    "content_object",
    "packaging",
    "psychological",
  ];
  return canonical.filter((family) => present.has(family));
}

/**
 * Recover a legacy session's exact persisted phase route as a sealed collective
 * plan. This is never used for a new session marked collectivePlanRequired; it
 * exists only so older sessions can resume without inventing or reordering work.
 */
export function recoverCollectivePhasePlanFromRoute(input: {
  phaseIds: readonly string[];
  userInput: string;
  analysisType?: { categoryId?: string; typeId?: string } | null;
}): CollectivePhasePlan {
  const phaseIds = exactOrderedPhaseIds(input.phaseIds, "legacy session.phaseRoute");
  const routeSet = new Set(phaseIds);
  const base = buildCollectivePhasePlan({
    input: input.userInput,
    analysisType: input.analysisType ?? null,
    expressApproved: false,
  });
  const baseDecisionById = new Map(base.decisions.map((decision) => [decision.phaseId, decision]));
  const decisions: PhaseMaterialDecision[] = [];

  for (const phaseId of COLLECTIVE_STANDARD_PHASE_ORDER) {
    const prior = baseDecisionById.get(phaseId);
    const included = routeSet.has(phaseId);
    decisions.push({
      phaseId,
      included,
      source: included && prior?.included === true
        ? prior.source
        : "legacy_phase_route_recovery",
      reason: included
        ? prior?.included === true
          ? prior.reason
          : "legacy phase_route recovery preserved this exact persisted phase"
        : "legacy phase_route recovery preserved this exact persisted omission",
    });
  }

  for (const phaseId of phaseIds) {
    if (decisions.some((decision) => decision.phaseId === phaseId)) continue;
    decisions.push({
      phaseId,
      included: true,
      source: "legacy_phase_route_recovery",
      reason: "legacy phase_route recovery preserved this exact persisted specialist phase",
    });
  }

  const isExpress = phaseIds.length === 2 && phaseIds[0] === "phase_1" && phaseIds[1] === "phase_24";
  const decisionOverlayApplied = phaseIds.some((phaseId) => phaseId.startsWith("ethics_phase_"));
  const psychologicalOverlayApplied = phaseIds.some((phaseId) => phaseId.startsWith("psych_"));

  return {
    ...base,
    phaseIds,
    profile: isExpress ? "express" : psychologicalOverlayApplied ? "psych" : base.profile,
    activePhaseFamilies: derivePhaseFamilies(phaseIds),
    materialPhaseIds: phaseIds.filter((phaseId) =>
      ["phase_7", "phase_8", "phase_12"].includes(phaseId),
    ),
    isExpress,
    decisionOverlayApplied,
    psychologicalOverlayApplied,
    decisions,
    rationale: [
      ...(base.rationale ?? []),
      "Legacy recovery: exact persisted session.phase_route sealed without additions, removals, deduplication, or reordering",
    ],
  };
}

export function readCollectivePhasePlan(
  adaptiveIntelligence: unknown,
): CollectivePhasePlan | null {
  const ai = asRecord(adaptiveIntelligence);
  const raw = asRecord(ai?.collectivePhasePlan);
  if (!raw || !Array.isArray(raw.phaseIds)) return null;
  let phaseIds: string[];
  try {
    phaseIds = exactOrderedPhaseIds(raw.phaseIds, "adaptiveIntelligence.collectivePhasePlan.phaseIds");
  } catch {
    return null;
  }
  return {
    ...(raw as unknown as CollectivePhasePlan),
    phaseIds,
    decisions: Array.isArray(raw.decisions)
      ? raw.decisions as unknown as PhaseMaterialDecision[]
      : [],
  };
}

export function getIntentionalOmissionIds(
  plan: CollectivePhasePlan | null | undefined,
): Set<string> {
  const omitted = new Set<string>();
  // Decisions are chronological. A later runtime-materiality inclusion must
  // supersede the planner's earlier not-material omission for the same phase.
  for (const decision of plan?.decisions ?? []) {
    if (!decision || typeof decision.phaseId !== "string") continue;
    if (decision.included === true) {
      omitted.delete(decision.phaseId);
    } else if (decision.source === "not_material") {
      omitted.add(decision.phaseId);
    }
  }
  return omitted;
}

/**
 * Reconcile any independently-produced route to the persisted planner result.
 * The returned route is always the exact planner route. The diff is retained
 * for audit so a stale secondary authority cannot mutate phase membership
 * silently.
 */
export function reconcilePhaseRouteToCollectivePlan(
  candidatePhaseIds: readonly string[],
  plan: CollectivePhasePlan,
): PhaseRouteReconciliation {
  const rawCandidate = candidatePhaseIds
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter(Boolean);
  const candidate = uniqueStrings(rawCandidate);
  const authoritative = uniqueStrings(plan.phaseIds);
  const candidateSet = new Set(candidate);
  const authoritativeSet = new Set(authoritative);
  const duplicateCandidatePhaseIds = uniqueStrings(
    rawCandidate.filter((phaseId, index) => rawCandidate.indexOf(phaseId) !== index),
  );
  const addedByAuthority = authoritative.filter((id) => !candidateSet.has(id));
  const removedByAuthority = candidate.filter((id) => !authoritativeSet.has(id));
  const orderMismatch =
    addedByAuthority.length === 0 &&
    removedByAuthority.length === 0 &&
    (candidate.length !== authoritative.length ||
      candidate.some((phaseId, index) => phaseId !== authoritative[index]));
  const exactMatch =
    duplicateCandidatePhaseIds.length === 0 &&
    candidate.length === authoritative.length &&
    candidate.every((phaseId, index) => phaseId === authoritative[index]);
  return {
    phaseIds: authoritative,
    addedByAuthority,
    removedByAuthority,
    duplicateCandidatePhaseIds,
    orderMismatch,
    exactMatch,
    drifted: !exactMatch,
  };
}

function assertValidExtensionRequest(
  plan: CollectivePhasePlan,
  request: CollectivePlanExtensionRequest,
): void {
  if (request.authority !== "runtime_materiality") {
    throw new Error(`[COLLECTIVE_PLAN_EXTENSION_INVALID] unsupported authority ${String(request.authority)}`);
  }
  if (!request.requestId.trim() || !request.sourceComponent.trim() || !request.reason.trim()) {
    throw new Error("[COLLECTIVE_PLAN_EXTENSION_INVALID] requestId, sourceComponent, and reason are required");
  }
  if (!Number.isFinite(Date.parse(request.requestedAt))) {
    throw new Error("[COLLECTIVE_PLAN_EXTENSION_INVALID] requestedAt must be an ISO timestamp");
  }
  if (uniqueStrings(request.triggeringEvidence).length === 0) {
    throw new Error("[COLLECTIVE_PLAN_EXTENSION_INVALID] triggeringEvidence is required");
  }
  const requested = uniqueStrings(request.phaseIds);
  if (requested.length === 0) {
    throw new Error("[COLLECTIVE_PLAN_EXTENSION_INVALID] at least one phaseId is required");
  }
  const rawCandidate = request.candidatePhaseIds
    .filter((phaseId): phaseId is string => typeof phaseId === "string")
    .map((phaseId) => phaseId.trim())
    .filter(Boolean);
  const duplicateCandidates = uniqueStrings(
    rawCandidate.filter((phaseId, index) => rawCandidate.indexOf(phaseId) !== index),
  );
  if (duplicateCandidates.length > 0) {
    throw new Error(
      `[COLLECTIVE_PLAN_EXTENSION_INVALID] candidatePhaseIds contains duplicate phase(s): ${duplicateCandidates.join(", ")}`,
    );
  }
  const candidate = uniqueStrings(rawCandidate);
  const existing = uniqueStrings(plan.phaseIds);
  const candidateExisting = candidate.filter((phaseId) => existing.includes(phaseId));
  if (
    candidateExisting.length !== existing.length ||
    candidateExisting.some((phaseId, index) => phaseId !== existing[index])
  ) {
    throw new Error("[COLLECTIVE_PLAN_EXTENSION_INVALID] candidatePhaseIds reordered or removed sealed phases");
  }
  for (const phaseId of requested) {
    if (!candidate.includes(phaseId)) {
      throw new Error(`[COLLECTIVE_PLAN_EXTENSION_INVALID] candidate route omits requested phase ${phaseId}`);
    }
  }
}

/**
 * Add newly-material runtime phases through an explicit evidence-bearing
 * extension request. Ordinary route reconciliation can never authorize an
 * extra phase merely because another route builder happened to include it.
 */
export function extendCollectivePhasePlan(
  plan: CollectivePhasePlan,
  request: CollectivePlanExtensionRequest,
): CollectivePhasePlan {
  assertValidExtensionRequest(plan, request);
  const existing = uniqueStrings(plan.phaseIds);
  const existingSet = new Set(existing);
  const additions = uniqueStrings(request.phaseIds).filter((id) => !existingSet.has(id));
  if (additions.length === 0) return plan;

  const candidate = uniqueStrings(request.candidatePhaseIds);
  const additionsSet = new Set(additions);
  const beforeFirst: string[] = [];
  const afterAnchor = new Map<string, string[]>();
  let lastExistingAnchor: string | null = null;
  for (const phaseId of candidate) {
    if (existingSet.has(phaseId)) {
      lastExistingAnchor = phaseId;
      continue;
    }
    if (!additionsSet.has(phaseId)) continue;
    if (lastExistingAnchor === null) {
      beforeFirst.push(phaseId);
    } else {
      const bucket = afterAnchor.get(lastExistingAnchor) ?? [];
      bucket.push(phaseId);
      afterAnchor.set(lastExistingAnchor, bucket);
    }
  }
  const phaseIds = [
    ...beforeFirst,
    ...existing.flatMap((phaseId) => [phaseId, ...(afterAnchor.get(phaseId) ?? [])]),
  ];
  const decisionOverlayApplied = phaseIds.some((phaseId) => phaseId.startsWith("ethics_phase_"));
  const psychologicalOverlayApplied = phaseIds.some((phaseId) => phaseId.startsWith("psych_"));
  const isExpress = phaseIds.length === 2 && phaseIds[0] === "phase_1" && phaseIds[1] === "phase_24";

  const decisions: PhaseMaterialDecision[] = (plan.decisions ?? [])
    .filter((decision) => !additionsSet.has(decision.phaseId));
  for (const phaseId of additions) {
    decisions.push({
      phaseId,
      included: true,
      source: "runtime_materiality",
      reason: request.reason,
      extensionEvidence: {
        requestId: request.requestId,
        sourceComponent: request.sourceComponent,
        triggeringEvidence: uniqueStrings(request.triggeringEvidence),
        requestedAt: request.requestedAt,
      },
    });
  }

  return {
    ...plan,
    phaseIds,
    profile: isExpress
      ? "express"
      : psychologicalOverlayApplied
        ? "psych"
        : plan.profile === "express"
          ? "analysis"
          : plan.profile,
    activePhaseFamilies: derivePhaseFamilies(phaseIds),
    materialPhaseIds: [...new Set([...(plan.materialPhaseIds ?? []), ...additions])],
    isExpress,
    decisionOverlayApplied,
    psychologicalOverlayApplied,
    decisions,
    rationale: [
      ...(plan.rationale ?? []),
      `Runtime materiality extension ${request.requestId} (${request.sourceComponent}) added: ${additions.join(", ")}`,
    ],
  };
}


export interface CollectivePhaseExecutionRecordLike {
  phaseId?: unknown;
  status?: unknown;
  terminalAttemptStatus?: unknown;
  attemptOrdinal?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CollectiveAuditEventLike {
  action?: unknown;
  details?: unknown;
  createdAt?: unknown;
  timestamp?: unknown;
}

function readAuditPhaseId(detailsValue: unknown): string | null {
  const details = asRecord(detailsValue);
  if (!details) return null;
  if (typeof details.phaseId === "string" && details.phaseId.trim()) {
    return details.phaseId.trim();
  }
  if (typeof details.phase === "string" && details.phase.trim()) {
    const value = details.phase.trim();
    return /^\d+$/.test(value) ? `phase_${value}` : value;
  }
  if (typeof details.phase === "number" && Number.isFinite(details.phase)) {
    return `phase_${Math.trunc(details.phase)}`;
  }
  return null;
}

function parseTimestampMs(value: unknown): number | null {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return value > 0 && value < 10_000_000_000 ? value * 1000 : value;
  }
  if (typeof value === "string" && value.trim()) {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) {
      return numeric > 0 && numeric < 10_000_000_000 ? numeric * 1000 : numeric;
    }
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function normalizePhaseOutcome(value: unknown): "completed" | "failed" | "blocked" | null {
  if (typeof value !== "string") return null;
  switch (value.trim().toLowerCase()) {
    case "pass":
    case "passed":
    case "ok":
    case "degraded":
    case "completed":
      return "completed";
    case "fail":
    case "failed":
    case "timed_out":
    case "error":
    case "cancelled":
    case "knowledge_gap":
    case "hardlocked":
    case "skipped":
      return "failed";
    case "blocked":
      return "blocked";
    // PARTIAL is a terminal degraded completion, not a missing/failed phase.
    // The dedicated phase_9b ECRE timeout path intentionally emits PARTIAL
    // while allowing downstream execution to continue. Certification posture
    // is handled separately by degradation evidence (e.g. hadEcreDegradation).
    case "partial":
      return "completed";
    default:
      return null;
  }
}

function isDegradedPhaseOutcome(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "degraded" || normalized === "partial" || normalized === "timed_out";
}

function auditOutcome(event: CollectiveAuditEventLike): "completed" | "failed" | "blocked" | null {
  const action = typeof event.action === "string" ? event.action : "";
  // phase_passed is a raw validation receipt and can occur before a semantic
  // rerun. Only the post-rerun phase_completion_signal proves that the logical
  // phase finished. Legacy rows with a terminal DB status remain authoritative.
  if (action === "phase_completion_signal") {
    const details = asRecord(event.details);
    return normalizePhaseOutcome(details?.status ?? "passed");
  }
  if (
    action === "phase_failed" ||
    action === "phase_timed_out" ||
    action === "phase_execution_failed"
  ) {
    return "failed";
  }
  return null;
}

function auditTimestampMs(event: CollectiveAuditEventLike, fallbackIndex: number): number {
  const details = asRecord(event.details);
  return (
    parseTimestampMs(event.createdAt) ??
    parseTimestampMs(event.timestamp) ??
    parseTimestampMs(details?.timestamp) ??
    parseTimestampMs(details?.at) ??
    fallbackIndex
  );
}

/**
 * Derive distinct completed/failed phases and rerun counts from durable rows.
 *
 * A terminal phase_executions row is authoritative for that phase. Audit logs
 * are a legacy fallback only when the row has no terminal disposition. Within
 * audit-only evidence, the newest terminal event wins regardless of input order.
 */
export function deriveCollectiveExecutionFacts(
  phaseExecutions: readonly CollectivePhaseExecutionRecordLike[],
  auditEvents: readonly CollectiveAuditEventLike[],
): {
  completedPhaseIds: string[];
  degradedPhaseIds: string[];
  failedPhaseIds: string[];
  blockedPhaseIds: string[];
  rawPhasePassedEventCount: number;
  rerunCount: number;
} {
  type OutcomeReceipt = {
    outcome: "completed" | "failed" | "blocked";
    degraded: boolean;
    timestampMs: number;
    order: number;
    source: "canonical_phase_execution" | "phase_completion_signal" | "phase_failure_audit";
  };

  const canonicalDbOutcomeByPhase = new Map<string, OutcomeReceipt>();
  for (let index = 0; index < phaseExecutions.length; index++) {
    const execution = phaseExecutions[index];
    const phaseId = typeof execution.phaseId === "string" ? execution.phaseId.trim() : "";
    if (!phaseId || execution.terminalAttemptStatus !== "canonical") continue;
    const outcome = normalizePhaseOutcome(execution.status);
    if (!outcome) continue;
    const timestampMs =
      parseTimestampMs(execution.updatedAt) ??
      parseTimestampMs(execution.createdAt) ??
      0;
    const ordinal = typeof execution.attemptOrdinal === "number" && Number.isFinite(execution.attemptOrdinal)
      ? execution.attemptOrdinal
      : 0;
    const receipt: OutcomeReceipt = {
      outcome,
      degraded: isDegradedPhaseOutcome(execution.status),
      timestampMs,
      order: ordinal * 1_000_000 + index,
      source: "canonical_phase_execution",
    };
    const prior = canonicalDbOutcomeByPhase.get(phaseId);
    if (!prior || receipt.timestampMs > prior.timestampMs ||
        (receipt.timestampMs === prior.timestampMs && receipt.order >= prior.order)) {
      canonicalDbOutcomeByPhase.set(phaseId, receipt);
    }
  }

  const auditOutcomeByPhase = new Map<string, OutcomeReceipt>();
  const passCounts = new Map<string, number>();
  const auditDegradationPhaseIds = new Set<string>();
  let semanticRerunTriggeredCount = 0;

  for (let index = 0; index < auditEvents.length; index++) {
    const event = auditEvents[index];
    const phaseId = readAuditPhaseId(event.details);
    if (event.action === "semantic_phase_rerun_triggered") {
      semanticRerunTriggeredCount += 1;
    }
    if (!phaseId) continue;
    if (event.action === "phase_passed") {
      passCounts.set(phaseId, (passCounts.get(phaseId) ?? 0) + 1);
      const passDetails = asRecord(event.details);
      const degradedReason = typeof passDetails?.degradedReason === "string"
        ? passDetails.degradedReason.trim()
        : "";
      if (
        isDegradedPhaseOutcome(passDetails?.phaseStatus ?? passDetails?.status) ||
        passDetails?.degraded === true ||
        degradedReason.length > 0
      ) {
        auditDegradationPhaseIds.add(phaseId);
      }
    }
    if (event.action === "phase_degraded") {
      auditDegradationPhaseIds.add(phaseId);
    }
    const outcome = auditOutcome(event);
    if (!outcome) continue;
    const details = asRecord(event.details);
    const receipt: OutcomeReceipt = {
      outcome,
      degraded: event.action === "phase_completion_signal" && isDegradedPhaseOutcome(details?.status),
      timestampMs: auditTimestampMs(event, index),
      order: index,
      source: event.action === "phase_completion_signal"
        ? "phase_completion_signal"
        : "phase_failure_audit",
    };
    const prior = auditOutcomeByPhase.get(phaseId);
    if (!prior || receipt.timestampMs > prior.timestampMs ||
        (receipt.timestampMs === prior.timestampMs && receipt.order >= prior.order)) {
      auditOutcomeByPhase.set(phaseId, receipt);
    }
  }

  const orderedPhaseIds = uniqueStrings([
    ...phaseExecutions.map((row) => row.phaseId),
    ...auditEvents.map((event) => readAuditPhaseId(event.details)),
  ]);
  const completedPhaseIds: string[] = [];
  const degradedPhaseIds: string[] = [];
  const failedPhaseIds: string[] = [];
  const blockedPhaseIds: string[] = [];
  for (const phaseId of orderedPhaseIds) {
    const dbReceipt = canonicalDbOutcomeByPhase.get(phaseId) ?? null;
    const auditReceipt = auditOutcomeByPhase.get(phaseId) ?? null;
    let receipt = dbReceipt ?? auditReceipt;
    if (dbReceipt && auditReceipt) {
      // The newest durable terminal receipt wins.  This allows a later semantic
      // completion signal to supersede the executor's earlier provisional row,
      // while a later canonical DB disposition can supersede a stale audit row.
      receipt = auditReceipt.timestampMs > dbReceipt.timestampMs
        ? auditReceipt
        : dbReceipt.timestampMs > auditReceipt.timestampMs
          ? dbReceipt
          : auditReceipt.order >= dbReceipt.order
            ? auditReceipt
            : dbReceipt;
    }
    if (receipt?.outcome === "completed") {
      completedPhaseIds.push(phaseId);
      // phase_passed is never completion authority, but its phaseStatus and
      // degradedReason fields are durable degradation evidence once a canonical
      // completion receipt exists for the same logical phase.
      if (receipt.degraded || auditDegradationPhaseIds.has(phaseId)) {
        degradedPhaseIds.push(phaseId);
      }
    }
    if (receipt?.outcome === "failed") failedPhaseIds.push(phaseId);
    if (receipt?.outcome === "blocked") blockedPhaseIds.push(phaseId);
  }

  const rawPhasePassedEventCount = [...passCounts.values()]
    .reduce((total, count) => total + count, 0);
  const passEventRerunFallback = [...passCounts.values()]
    .reduce((total, count) => total + Math.max(0, count - 1), 0);
  const rerunCount = Math.max(semanticRerunTriggeredCount, passEventRerunFallback);

  return { completedPhaseIds, degradedPhaseIds, failedPhaseIds, blockedPhaseIds, rawPhasePassedEventCount, rerunCount };
}

export function deriveCollectivePlanExecutionSnapshotFromRecords(input: {
  plan: CollectivePhasePlan | null | undefined;
  phaseExecutions: readonly CollectivePhaseExecutionRecordLike[];
  auditEvents: readonly CollectiveAuditEventLike[];
  failureKind?: "infra" | "phase" | null;
  source: string;
  error?: CollectivePlanErrorEvidence | null;
  capturedAt?: string;
}): CollectivePlanExecutionSnapshot {
  const facts = deriveCollectiveExecutionFacts(input.phaseExecutions, input.auditEvents);
  return deriveCollectivePlanExecutionSnapshot({
    plan: input.plan,
    completedPhaseIds: facts.completedPhaseIds,
    degradedPhaseIds: facts.degradedPhaseIds,
    failedPhaseIds: facts.failedPhaseIds,
    blockedPhaseIds: facts.blockedPhaseIds,
    rawPhasePassedEventCount: facts.rawPhasePassedEventCount,
    rerunCount: facts.rerunCount,
    failureKind: input.failureKind ?? null,
    source: input.source,
    error: input.error ?? null,
    capturedAt: input.capturedAt,
  });
}

export interface DeriveCollectivePlanExecutionInput {
  plan: CollectivePhasePlan | null | undefined;
  completedPhaseIds: readonly string[];
  degradedPhaseIds?: readonly string[];
  failedPhaseIds?: readonly string[];
  blockedPhaseIds?: readonly string[];
  rawPhasePassedEventCount?: number;
  rerunCount?: number;
  failureKind?: "infra" | "phase" | null;
  source: string;
  error?: CollectivePlanErrorEvidence | null;
  capturedAt?: string;
}

export function deriveCollectivePlanExecutionSnapshot(
  input: DeriveCollectivePlanExecutionInput,
): CollectivePlanExecutionSnapshot {
  const capturedAt = input.capturedAt ?? new Date().toISOString();
  if (!input.plan) {
    return {
      status: "not_applicable",
      planVersion: null,
      plannedPhaseIds: [],
      completedPhaseIds: [],
      degradedPhaseIds: [],
      missingPhaseIds: [],
      failedPhaseIds: [],
      blockedPhaseIds: [],
      intentionallyOmittedPhaseIds: [],
      rawPhasePassedEventCount: Math.max(0, input.rawPhasePassedEventCount ?? 0),
      rerunCount: Math.max(0, input.rerunCount ?? 0),
      completionRatio: null,
      source: input.source,
      capturedAt,
      error: input.error ?? null,
    };
  }

  const plannedPhaseIds = uniqueStrings(input.plan.phaseIds);
  const plannedSet = new Set(plannedPhaseIds);
  const observedCompletedSet = new Set(
    uniqueStrings(input.completedPhaseIds).filter((id) => plannedSet.has(id)),
  );
  const completedPhaseIds = plannedPhaseIds.filter((id) => observedCompletedSet.has(id));
  const completedSet = new Set(completedPhaseIds);
  const observedDegradedSet = new Set(
    uniqueStrings(input.degradedPhaseIds ?? []).filter((id) => completedSet.has(id)),
  );
  const degradedPhaseIds = plannedPhaseIds.filter((id) => observedDegradedSet.has(id));
  const observedFailedSet = new Set(
    uniqueStrings(input.failedPhaseIds ?? []).filter((id) => plannedSet.has(id)),
  );
  const failedPhaseIds = plannedPhaseIds.filter((id) => observedFailedSet.has(id));
  const failedSet = new Set(failedPhaseIds);
  const observedBlockedSet = new Set(
    uniqueStrings(input.blockedPhaseIds ?? []).filter((id) => plannedSet.has(id)),
  );
  const blockedPhaseIds = plannedPhaseIds.filter((id) => observedBlockedSet.has(id));
  const blockedSet = new Set(blockedPhaseIds);
  const missingPhaseIds = plannedPhaseIds.filter(
    (id) => !completedSet.has(id) && !failedSet.has(id) && !blockedSet.has(id),
  );
  const completionRatio = plannedPhaseIds.length > 0
    ? completedPhaseIds.length / plannedPhaseIds.length
    : 1;

  let status: CollectivePlanExecutionStatus;
  if (missingPhaseIds.length === 0 && failedPhaseIds.length === 0 && blockedPhaseIds.length === 0) {
    status = "complete";
  } else if (input.failureKind === "infra") {
    status = "partial_infra_abort";
  } else if (input.failureKind === "phase" || failedPhaseIds.length > 0 || blockedPhaseIds.length > 0) {
    status = "partial_phase_failure";
  } else {
    status = "pending";
  }

  return {
    status,
    planVersion: typeof input.plan.version === "string" ? input.plan.version : null,
    plannedPhaseIds,
    completedPhaseIds,
    degradedPhaseIds,
    missingPhaseIds,
    failedPhaseIds,
    blockedPhaseIds,
    intentionallyOmittedPhaseIds: [...getIntentionalOmissionIds(input.plan)],
    rawPhasePassedEventCount: Math.max(0, input.rawPhasePassedEventCount ?? 0),
    rerunCount: Math.max(0, input.rerunCount ?? 0),
    completionRatio,
    source: input.source,
    capturedAt,
    error: input.error ?? null,
  };
}

export function readCollectivePlanExecutionSnapshot(
  adaptiveIntelligence: unknown,
): CollectivePlanExecutionSnapshot | null {
  const ai = asRecord(adaptiveIntelligence);
  const raw = asRecord(ai?.collectivePlanExecution);
  if (!raw || typeof raw.status !== "string") return null;
  return raw as unknown as CollectivePlanExecutionSnapshot;
}

/**
 * Return the first index in the authoritative plan that has not durably
 * completed. This is the only safe resume point after a process/stream fault:
 * it never trusts a coordinator index that may have failed to persist after a
 * completed parallel group.
 */
export function computeCollectiveResumeIndex(
  plannedPhaseIds: readonly string[],
  completedPhaseIds: readonly string[],
): number {
  const completed = new Set(uniqueStrings(completedPhaseIds));
  const planned = uniqueStrings(plannedPhaseIds);
  let index = 0;
  while (index < planned.length && completed.has(planned[index])) index += 1;
  return index;
}

export function isCollectivePlanExecutionComplete(
  snapshot: CollectivePlanExecutionSnapshot | null | undefined,
): boolean {
  return snapshot?.status === "complete" && snapshot.missingPhaseIds.length === 0;
}
