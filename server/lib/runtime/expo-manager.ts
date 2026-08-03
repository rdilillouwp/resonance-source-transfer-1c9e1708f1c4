/**
 * Session Expo Manager
 *
 * The live coordination layer between phase execution and synthesis.
 * After every successful phase group it:
 *
 *   1. Reads structured signals from the AI blob (ECPE errors, adversarial
 *      flags, domain-family/route mismatches, pipeline error flags).
 *   2. Updates the persistent case file stored in adaptiveIntelligence._expoCase.
 *   3. Authorizes additional work through the execution governor — never
 *      routing around the governor's authority or budget ceilings.
 *   4. Enforces two convergence gates:
 *      - pre_synthesis: schedule pending work or carry uncertainty into synthesis.
 *      - pre_publication: write blockCertification flag if critical work unresolved.
 *
 * Invariants:
 *   - Synthesis owns final prose (this module never modifies synthesized text).
 *   - Finalization gate owns the publication decision (this module writes flags
 *     into the AI blob; the gate may consume them, but this module cannot force
 *     any publication outcome).
 *   - Governor is the sole authority for phase additions and budget enforcement.
 *   - All writes go through patchAdaptiveIntelligence (BUG-005 safe path).
 *   - Every session is covered by the same coordinator regardless of entry path
 *     (public run, comparison run, resume, benchmark).
 *
 * Kill switch: SESSION_EXPO_MANAGER_V1=0 disables the coordinator entirely.
 * Default: ON.
 */

import { patchAdaptiveIntelligence } from "./execution-context";
import {
  authorizeRouteAdaptation,
  governorAdaptRoute,
  type GovernorTier,
} from "./execution-governor";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";
import type {
  ExpoCaseFile,
  ExpoDiscovery,
  ExpoWorkItem,
  ExpoAuditEntry,
  ExpoGroupResult,
  ExpoConvergenceResult,
  ExpoConvergencePoint,
  ExpoConvergenceDecision,
  ExpoCaseSummary,
} from "./expo-manager-types";

// ── Constants ─────────────────────────────────────────────────────────────────

/** Hard ceiling: total additional phases the expo manager may add per session */
export const EXPO_MAX_ADDITIONAL_PHASES = 8;

/** Hard ceiling: additions triggered from a single source phase */
const MAX_ADDITIONS_PER_PHASE = 3;

/** Hard ceiling: convergence gate invocations (anti-loop) */
const MAX_CONVERGENCE_GATE_INVOCATIONS = 2;

/** Max audit trail entries (bounded growth) */
const MAX_AUDIT_TRAIL = 200;

/** Key used in adaptiveIntelligence JSONB */
const EXPO_CASE_KEY = "_expoCase";

// ── ID generation ─────────────────────────────────────────────────────────────

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

// ── Audit trail helpers ───────────────────────────────────────────────────────

function appendAudit(caseFile: ExpoCaseFile, entry: ExpoAuditEntry): void {
  caseFile.auditTrail.push(entry);
  if (caseFile.auditTrail.length > MAX_AUDIT_TRAIL) {
    // Retain the most recent entries
    caseFile.auditTrail = caseFile.auditTrail.slice(-MAX_AUDIT_TRAIL);
  }
}

// ── Deduplication helpers ─────────────────────────────────────────────────────

function isDuplicate(caseFile: ExpoCaseFile, key: string): boolean {
  return caseFile.dedupKeys.includes(key);
}

function registerDedup(caseFile: ExpoCaseFile, key: string): void {
  if (!caseFile.dedupKeys.includes(key)) {
    caseFile.dedupKeys.push(key);
  }
}

// ── Case file persistence ─────────────────────────────────────────────────────

/**
 * Read the case file from an already-loaded AI blob.
 * Returns null if the key is absent or the schema version is unknown.
 */
export function readExpoCaseFile(ai: AdaptiveIntelligenceShape | null | undefined): ExpoCaseFile | null {
  if (!ai) return null;
  const raw = (ai as Record<string, unknown>)[EXPO_CASE_KEY];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const cf = raw as Partial<ExpoCaseFile>;
  if (cf.v !== 1 || typeof cf.sessionId !== "number") return null;
  // Ensure all arrays are present (defensive against partial writes)
  return {
    v: 1,
    sessionId: cf.sessionId,
    initialRouteLength: cf.initialRouteLength ?? 0,
    discoveries: Array.isArray(cf.discoveries) ? cf.discoveries : [],
    workItems: Array.isArray(cf.workItems) ? cf.workItems : [],
    convergenceRecords: Array.isArray(cf.convergenceRecords) ? cf.convergenceRecords : [],
    disclosedUncertainties: Array.isArray(cf.disclosedUncertainties) ? cf.disclosedUncertainties : [],
    additionalPhasesAdded: cf.additionalPhasesAdded ?? 0,
    dedupKeys: Array.isArray(cf.dedupKeys) ? cf.dedupKeys : [],
    additionsPerPhase: (cf.additionsPerPhase && typeof cf.additionsPerPhase === "object") ? cf.additionsPerPhase as Record<string, number> : {},
    convergenceGateCount: cf.convergenceGateCount ?? 0,
    auditTrail: Array.isArray(cf.auditTrail) ? cf.auditTrail : [],
  };
}

/**
 * Persist the case file to the AI blob via the safe patch path.
 * Writes only the _expoCase key; other AI blob fields are unaffected.
 */
async function persistCaseFile(sessionId: number, caseFile: ExpoCaseFile): Promise<void> {
  await patchAdaptiveIntelligence(sessionId, {
    [EXPO_CASE_KEY]: caseFile as unknown as Record<string, unknown>,
  });
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Initialize a fresh case file at the start of session execution.
 * Idempotent — if a case file already exists (crash-safe resume), it is
 * preserved without modification.
 */
export async function initExpoCaseFile(
  sessionId: number,
  initialRoute: string[],
  ai: AdaptiveIntelligenceShape | null | undefined,
): Promise<void> {
  const existing = readExpoCaseFile(ai);
  if (existing) {
    // Resume: preserve the existing case file
    return;
  }

  const caseFile: ExpoCaseFile = {
    v: 1,
    sessionId,
    initialRouteLength: initialRoute.length,
    discoveries: [],
    workItems: [],
    convergenceRecords: [],
    disclosedUncertainties: [],
    additionalPhasesAdded: 0,
    dedupKeys: [],
    additionsPerPhase: {},
    convergenceGateCount: 0,
    auditTrail: [],
  };

  appendAudit(caseFile, {
    ts: Date.now(),
    event: "case_file_init",
    data: { initialRouteLength: initialRoute.length, sessionId },
  });

  await persistCaseFile(sessionId, caseFile);
}

/**
 * Called after a phase group completes successfully.
 *
 * Reads structured AI blob signals to detect discoveries, maps them to
 * work items, and uses the execution governor to authorize any capability-
 * phase additions. Returns the updated route and list of new phase IDs
 * to inject into the execution loop.
 *
 * This function is fail-safe: if it throws, the caller catches and logs
 * the error; execution continues without the expo manager's contribution.
 */
export async function onGroupComplete(
  sessionId: number,
  passedPhaseIds: string[],
  currentRoute: string[],
  completedPhaseIds: Set<string>,
  groupIdx: number,
  ai: AdaptiveIntelligenceShape,
  tier: GovernorTier,
  userInput: string,
): Promise<ExpoGroupResult> {
  const caseFile = readExpoCaseFile(ai);
  if (!caseFile) {
    return { additionalPhaseIds: [], newRoute: currentRoute, routeExtended: false, newDiscoveries: [] };
  }

  const newDiscoveries: ExpoDiscovery[] = [];
  let updatedRoute = [...currentRoute];
  const additionalPhaseIds: string[] = [];
  const aiRaw = ai as Record<string, unknown>;

  // ── Signal 1: ECPE pipeline error → evidence uncertainty ─────────────────
  if (aiRaw.ecpePipelineError === true) {
    const dedupKey = `ecpe_error:${sessionId}`;
    if (!isDuplicate(caseFile, dedupKey)) {
      registerDedup(caseFile, dedupKey);
      const disc = _makeDiscovery("pipeline_error", passedPhaseIds[0] ?? "unknown", groupIdx,
        "ECPE pipeline error — credibility evaluation incomplete");
      const item = _makeWorkItem("verification", disc.id, groupIdx, "normal", `verify:ecpe:${sessionId}`);
      item.status = "completed"; // existing ECPE recovery handles this
      item.completedAtGroupIdx = groupIdx;
      disc.triggeredItemIds.push(item.id);
      caseFile.discoveries.push(disc);
      caseFile.workItems.push(item);
      newDiscoveries.push(disc);

      const unc = "Evidence credibility evaluation encountered a pipeline error; some claim credibility signals may be absent";
      if (!caseFile.disclosedUncertainties.includes(unc)) {
        caseFile.disclosedUncertainties.push(unc);
        appendAudit(caseFile, { ts: Date.now(), event: "uncertainty_disclosed", data: { reason: "ecpe_error", sessionId } });
      }
      appendAudit(caseFile, { ts: Date.now(), event: "discovery_added", data: { type: "pipeline_error", discId: disc.id } });
    }
  }

  // ── Signal 2: adversarial content detected → referee flag ────────────────
  const adversarialResult = aiRaw.adversarialResult as Record<string, unknown> | null | undefined;
  if (adversarialResult?.detected === true) {
    const dedupKey = `adversarial:${sessionId}`;
    if (!isDuplicate(caseFile, dedupKey)) {
      registerDedup(caseFile, dedupKey);
      const disc = _makeDiscovery("contradiction", passedPhaseIds[0] ?? "unknown", groupIdx,
        "Adversarial input detected — referee review warranted");
      const item = _makeWorkItem("referee", disc.id, groupIdx, "high", `referee:adversarial:${sessionId}`);
      item.status = "completed"; // existing adversarial firewall already handled this
      item.completedAtGroupIdx = groupIdx;
      disc.triggeredItemIds.push(item.id);
      caseFile.discoveries.push(disc);
      caseFile.workItems.push(item);
      newDiscoveries.push(disc);
      appendAudit(caseFile, { ts: Date.now(), event: "discovery_added", data: { type: "adversarial", discId: disc.id } });
    }
  }

  // ── Signal 3: governor-mediated capability detection ─────────────────────
  // Call governorAdaptRoute after each phase group. The governor inspects
  // the current route, the completed phase set, and the user input to decide
  // whether any new capability phases are warranted. Only add phases if budget
  // allows and anti-loop limits are not exceeded.
  for (const phaseId of passedPhaseIds) {
    const currentAdditions = caseFile.additionsPerPhase[phaseId] ?? 0;
    if (currentAdditions >= MAX_ADDITIONS_PER_PHASE) continue;

    const totalProjected = caseFile.additionalPhasesAdded + additionalPhaseIds.length;
    if (totalProjected >= EXPO_MAX_ADDITIONAL_PHASES) break;

    // Use user input as the spine proxy for mid-run route evaluation.
    // Phase-level text extraction is deferred to a follow-on iteration.
    const spineProxy = typeof userInput === "string" && userInput.length > 0
      ? userInput.slice(0, 600)
      : "";

    const domainFamily = typeof aiRaw.classifiedDomainFamily === "string"
      ? aiRaw.classifiedDomainFamily
      : (typeof aiRaw.lockedRouteFamily === "string" ? aiRaw.lockedRouteFamily : null);

    const lockedRouteFamily = typeof aiRaw.lockedRouteFamily === "string"
      ? aiRaw.lockedRouteFamily
      : null;

    let govResult: ReturnType<typeof governorAdaptRoute>;
    try {
      govResult = governorAdaptRoute(
        tier,
        phaseId,
        spineProxy,
        updatedRoute,
        completedPhaseIds,
        undefined,
        {
          domainFamily: domainFamily ?? null,
          originalInput: userInput,
          isDecisionSession: aiRaw.isDecisionSession === true,
        },
      );
    } catch (_govErr) {
      // Governor errors are non-fatal for the expo manager
      console.warn(`[EXPO-MANAGER] Session ${sessionId}: governorAdaptRoute failed (non-fatal):`,
        _govErr instanceof Error ? _govErr.message : String(_govErr));
      continue;
    }

    if (!govResult.adaptation || !govResult.midRunEscalation?.fired) continue;

    const candidatePhases = govResult.adaptation.added.filter(
      pid => !completedPhaseIds.has(pid) && !updatedRoute.includes(pid),
    );

    if (candidatePhases.length === 0) continue;

    // Governor already approved — additionally verify budget via authorizeRouteAdaptation
    const budgetCheck = authorizeRouteAdaptation(
      tier,
      candidatePhases,
      [],
      updatedRoute.length,
    );

    if (!budgetCheck.approved) {
      // Budget rejected — disclose as uncertainty
      for (const pid of candidatePhases) {
        const dedupKey = `capability_budget_rejected:${pid}`;
        if (isDuplicate(caseFile, dedupKey)) continue;
        registerDedup(caseFile, dedupKey);

        const disc = _makeDiscovery("new_capability", phaseId, groupIdx,
          `Capability ${pid} relevant but budget ceiling reached`);
        const item = _makeWorkItem("capability_phase", disc.id, groupIdx, "normal", `phase:${pid}`);
        item.phaseId = pid;
        item.status = "skipped_budget";
        item.skipReason = budgetCheck.reason;
        disc.triggeredItemIds.push(item.id);
        caseFile.discoveries.push(disc);
        caseFile.workItems.push(item);
        newDiscoveries.push(disc);

        const unc = `Capability phase ${pid} was relevant but could not run due to budget ceiling`;
        if (!caseFile.disclosedUncertainties.includes(unc)) {
          caseFile.disclosedUncertainties.push(unc);
          appendAudit(caseFile, { ts: Date.now(), event: "uncertainty_disclosed", data: { phaseId: pid, reason: "budget_ceiling" } });
        }
        appendAudit(caseFile, { ts: Date.now(), event: "work_item_skipped", data: { item: item.id, reason: "budget_ceiling" } });
      }
      continue;
    }

    // Approved — register as work items and add to route
    let acceptedCount = 0;
    for (const pid of candidatePhases) {
      const totalNow = caseFile.additionalPhasesAdded + additionalPhaseIds.length + acceptedCount;
      if (totalNow >= EXPO_MAX_ADDITIONAL_PHASES) break;

      const dedupKey = `phase:${pid}`;
      if (isDuplicate(caseFile, dedupKey)) continue;
      registerDedup(caseFile, dedupKey);

      const disc = _makeDiscovery("new_capability", phaseId, groupIdx,
        govResult.midRunEscalation.reason || `Capability phase ${pid} activated`);
      const item = _makeWorkItem("capability_phase", disc.id, groupIdx, "normal", dedupKey);
      item.phaseId = pid;
      item.status = "pending";
      disc.triggeredItemIds.push(item.id);
      caseFile.discoveries.push(disc);
      caseFile.workItems.push(item);
      newDiscoveries.push(disc);
      additionalPhaseIds.push(pid);
      acceptedCount++;

      appendAudit(caseFile, { ts: Date.now(), event: "discovery_added", data: { type: "new_capability", phaseId, newPhase: pid, discId: disc.id } });
      appendAudit(caseFile, { ts: Date.now(), event: "work_item_added", data: { item: item.id, phaseId: pid, triggeredBy: phaseId } });
    }

    if (acceptedCount > 0) {
      // Use the governor's returned new route, then append any additional accepted phases
      if (govResult.newRoute) {
        updatedRoute = govResult.newRoute;
      }
      // Ensure all accepted IDs are in the route
      for (const pid of additionalPhaseIds) {
        if (!updatedRoute.includes(pid)) updatedRoute.push(pid);
      }

      caseFile.additionalPhasesAdded += acceptedCount;
      caseFile.additionsPerPhase[phaseId] = (caseFile.additionsPerPhase[phaseId] ?? 0) + acceptedCount;

      appendAudit(caseFile, {
        ts: Date.now(),
        event: "route_extended",
        data: {
          previousLength: currentRoute.length,
          newLength: updatedRoute.length,
          addedPhases: additionalPhaseIds,
          triggerPhase: phaseId,
          reason: govResult.midRunEscalation.reason,
        },
      });
      appendAudit(caseFile, {
        ts: Date.now(),
        event: "governor_adaptation",
        data: {
          triggerPhase: phaseId,
          addedPhases: additionalPhaseIds,
          escalatedRouteLabel: govResult.midRunEscalation.escalatedRouteLabel,
        },
      });

      // Only one governor call per phase that produces additions (anti-loop)
      break;
    }
  }

  // ── Mark work items completed for phases that just ran ───────────────────
  for (const item of caseFile.workItems) {
    if (item.status === "pending" && item.phaseId && passedPhaseIds.includes(item.phaseId)) {
      item.status = "completed";
      item.completedAtGroupIdx = groupIdx;
      appendAudit(caseFile, {
        ts: Date.now(),
        event: "work_item_completed",
        data: { item: item.id, phaseId: item.phaseId, groupIdx },
      });
    }
  }

  await persistCaseFile(sessionId, caseFile);

  return {
    additionalPhaseIds,
    newRoute: updatedRoute,
    routeExtended: additionalPhaseIds.length > 0,
    newDiscoveries,
  };
}

/**
 * Convergence gate — called when the execution loop is about to exhaust its
 * current work queue (pre_synthesis) or after synthesis (pre_publication).
 *
 * pre_synthesis:
 *   - If unresolved pending work exists AND budget is available:
 *     schedule additional phases (returned as additionalPhaseIds).
 *   - Otherwise: mark pending items as skipped, disclose uncertainties,
 *     return "proceed_with_synthesis".
 *
 * pre_publication:
 *   - Check for unresolved critical work.
 *   - If found: set blockCertification = true.
 *   - No new phases are ever scheduled at this point.
 */
export async function runConvergenceGate(
  sessionId: number,
  point: ExpoConvergencePoint,
  currentRoute: string[],
  completedPhaseIds: Set<string>,
  groupIdx: number,
  ai: AdaptiveIntelligenceShape,
  tier: GovernorTier,
  remainingBudget: number,
): Promise<ExpoConvergenceResult> {
  const caseFile = readExpoCaseFile(ai);
  if (!caseFile) {
    return {
      decision: "proceed_with_synthesis",
      additionalPhaseIds: [],
      newRoute: currentRoute,
      disclosedUncertainties: [],
      reason: "no_case_file",
      blockCertification: false,
    };
  }

  // Anti-loop: max convergence gate invocations
  if (caseFile.convergenceGateCount >= MAX_CONVERGENCE_GATE_INVOCATIONS) {
    const decision: ExpoConvergenceDecision = point === "pre_synthesis"
      ? "proceed_with_synthesis"
      : "proceed_with_uncertainty";
    _recordConvergence(caseFile, { point, groupIdx, unresolvedCritical: 0, unresolvedHigh: 0, budgetRemaining: remainingBudget, decision, scheduledItemIds: [], disclosedUncertaintyIds: [], reason: "anti_loop_limit_reached" });
    await persistCaseFile(sessionId, caseFile);
    return {
      decision,
      additionalPhaseIds: [],
      newRoute: currentRoute,
      disclosedUncertainties: caseFile.disclosedUncertainties,
      reason: "anti_loop_limit_reached",
      blockCertification: false,
    };
  }
  caseFile.convergenceGateCount++;

  // Count pending work
  const pendingCapabilityItems = caseFile.workItems.filter(
    item =>
      item.status === "pending" &&
      item.type === "capability_phase" &&
      item.phaseId != null &&
      !completedPhaseIds.has(item.phaseId),
  );
  const unresolvedCritical = pendingCapabilityItems.filter(i => i.priority === "critical").length;
  const unresolvedHigh = pendingCapabilityItems.filter(i => i.priority === "high").length;

  if (point === "pre_synthesis") {
    const canSchedule = remainingBudget > 0 &&
      caseFile.additionalPhasesAdded < EXPO_MAX_ADDITIONAL_PHASES &&
      pendingCapabilityItems.length > 0;

    if (canSchedule) {
      const scheduledPhaseIds: string[] = [];
      let updatedRoute = [...currentRoute];

      for (const item of pendingCapabilityItems) {
        if (!item.phaseId) continue;
        const totalProjected = caseFile.additionalPhasesAdded + scheduledPhaseIds.length;
        if (totalProjected >= EXPO_MAX_ADDITIONAL_PHASES) break;
        if (updatedRoute.includes(item.phaseId)) continue;

        const budgetCheck = authorizeRouteAdaptation(tier, [item.phaseId], [], updatedRoute.length);
        if (!budgetCheck.approved) {
          item.status = "skipped_infeasible";
          item.skipReason = budgetCheck.reason;
          appendAudit(caseFile, { ts: Date.now(), event: "work_item_skipped", data: { item: item.id, reason: "budget_check_failed", at: "convergence" } });
          continue;
        }

        scheduledPhaseIds.push(item.phaseId);
        updatedRoute.push(item.phaseId);
        item.status = "in_progress";
        appendAudit(caseFile, { ts: Date.now(), event: "work_item_added", data: { item: item.id, phaseId: item.phaseId, reason: "convergence_schedule" } });
      }

      const decision: ExpoConvergenceDecision = scheduledPhaseIds.length > 0
        ? "schedule_additional_work"
        : "proceed_with_synthesis";

      _recordConvergence(caseFile, { point, groupIdx, unresolvedCritical, unresolvedHigh, budgetRemaining: remainingBudget, decision, scheduledItemIds: scheduledPhaseIds, disclosedUncertaintyIds: [], reason: scheduledPhaseIds.length > 0 ? "pending_work_scheduled" : "no_approvable_work" });
      await persistCaseFile(sessionId, caseFile);
      return {
        decision,
        additionalPhaseIds: scheduledPhaseIds,
        newRoute: updatedRoute,
        disclosedUncertainties: caseFile.disclosedUncertainties,
        reason: decision === "schedule_additional_work" ? "pending_work_scheduled" : "no_approvable_work",
        blockCertification: false,
      };
    }

    // Budget exhausted or no work — disclose pending items as uncertainties
    const newUncIds: string[] = [];
    for (const item of pendingCapabilityItems) {
      const disc = caseFile.discoveries.find(d => d.triggeredItemIds.includes(item.id));
      const unc = disc
        ? `${disc.type} (${disc.summary})`
        : `Pending work item ${item.id} could not execute due to budget constraints`;
      if (!caseFile.disclosedUncertainties.includes(unc)) {
        caseFile.disclosedUncertainties.push(unc);
        newUncIds.push(item.id);
        item.status = "skipped_budget";
        item.skipReason = remainingBudget <= 0 ? "budget_exhausted" : "anti_loop_limit";
        appendAudit(caseFile, { ts: Date.now(), event: "budget_exhausted", data: { item: item.id, reason: item.skipReason } });
        appendAudit(caseFile, { ts: Date.now(), event: "uncertainty_disclosed", data: { uncertainty: unc } });
      }
    }

    const decision: ExpoConvergenceDecision = "proceed_with_synthesis";
    _recordConvergence(caseFile, { point, groupIdx, unresolvedCritical, unresolvedHigh, budgetRemaining: remainingBudget, decision, scheduledItemIds: [], disclosedUncertaintyIds: newUncIds, reason: remainingBudget <= 0 ? "budget_exhausted" : "no_work_to_schedule" });
    await persistCaseFile(sessionId, caseFile);
    return {
      decision,
      additionalPhaseIds: [],
      newRoute: currentRoute,
      disclosedUncertainties: caseFile.disclosedUncertainties,
      reason: remainingBudget <= 0 ? "budget_exhausted" : "no_work_to_schedule",
      blockCertification: false,
    };
  }

  // ── pre_publication gate ──────────────────────────────────────────────────
  // No new phases at this point. Only certify status determination.
  const blockCertification = unresolvedCritical > 0;
  const decision: ExpoConvergenceDecision = blockCertification
    ? "block_certification"
    : "proceed_with_uncertainty";

  _recordConvergence(caseFile, {
    point,
    groupIdx,
    unresolvedCritical,
    unresolvedHigh,
    budgetRemaining: 0,
    decision,
    scheduledItemIds: [],
    disclosedUncertaintyIds: caseFile.disclosedUncertainties,
    reason: blockCertification ? "unresolved_critical_work_at_publication" : "no_critical_blockers",
  });
  await persistCaseFile(sessionId, caseFile);

  return {
    decision,
    additionalPhaseIds: [],
    newRoute: currentRoute,
    disclosedUncertainties: caseFile.disclosedUncertainties,
    reason: blockCertification ? "unresolved_critical_work_at_publication" : "no_critical_blockers",
    blockCertification,
  };
}

/**
 * Returns a lightweight summary of the current case file.
 * Used by downstream consumers (synthesis context injection, finalization gate)
 * without needing to load the full case file.
 */
export function getExpoCaseSummary(
  ai: AdaptiveIntelligenceShape | null | undefined,
): ExpoCaseSummary | null {
  const caseFile = readExpoCaseFile(ai);
  if (!caseFile) return null;

  const blockCertification = caseFile.convergenceRecords.some(
    r => r.decision === "block_certification",
  );

  return {
    disclosedUncertainties: [...caseFile.disclosedUncertainties],
    additionalPhasesAdded: caseFile.additionalPhasesAdded,
    discoveryCount: caseFile.discoveries.length,
    workItemCount: caseFile.workItems.length,
    blockCertification,
  };
}

// ── Internal helpers ──────────────────────────────────────────────────────────

function _makeDiscovery(
  type: ExpoDiscovery["type"],
  sourcePhaseId: string,
  sourceGroupIdx: number,
  summary: string,
): ExpoDiscovery {
  return {
    id: makeId("disc"),
    type,
    sourcePhaseId,
    sourceGroupIdx,
    summary,
    triggeredItemIds: [],
    timestamp: Date.now(),
  };
}

function _makeWorkItem(
  type: ExpoWorkItem["type"],
  triggeredByDiscoveryId: string,
  dependsOnGroupIdx: number,
  priority: ExpoWorkItem["priority"],
  deduplicationKey: string,
): ExpoWorkItem {
  return {
    id: makeId("wi"),
    type,
    status: "pending",
    dependsOnGroupIdx,
    triggeredByDiscoveryId,
    deduplicationKey,
    priority,
    addedAtGroupIdx: dependsOnGroupIdx,
  };
}

function _recordConvergence(
  caseFile: ExpoCaseFile,
  record: {
    point: ExpoConvergencePoint;
    groupIdx: number;
    unresolvedCritical: number;
    unresolvedHigh: number;
    budgetRemaining: number;
    decision: ExpoConvergenceDecision;
    scheduledItemIds: string[];
    disclosedUncertaintyIds: string[];
    reason: string;
  },
): void {
  caseFile.convergenceRecords.push({
    ...record,
    timestamp: Date.now(),
  });
  appendAudit(caseFile, {
    ts: Date.now(),
    event: "convergence_gate",
    data: {
      point: record.point,
      decision: record.decision,
      unresolvedCritical: record.unresolvedCritical,
      unresolvedHigh: record.unresolvedHigh,
      budgetRemaining: record.budgetRemaining,
      reason: record.reason,
      scheduledCount: record.scheduledItemIds.length,
      disclosedCount: record.disclosedUncertaintyIds.length,
    },
  });
}
