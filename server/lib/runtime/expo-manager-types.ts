/**
 * Session Expo Manager — Type Definitions
 *
 * The expo manager is the live coordination layer that maintains a persistent
 * case file per session, detects structured findings after each phase group,
 * dynamically extends the work plan through the execution governor, and
 * enforces convergence gates before synthesis and before publication.
 *
 * Synthesis owns final prose. The finalization gate owns the publication
 * decision. The expo manager owns work planning only.
 */

/**
 * A structured signal written into the AI blob by any phase or subsystem to
 * communicate a finding that needs follow-up work.  The expo coordinator reads
 * these in `onGroupComplete` and converts each one into a typed discovery +
 * work item.  Writers call `patchAdaptiveIntelligence(sessionId, { expoSignals:
 * [...existing, newSignal] })`.  The coordinator deduplicates by type+phaseId.
 */
export interface ExpoSignal {
  /** What kind of finding this is */
  type: "claim_pending_validation" | "evidence_gap" | "contradiction" | "unresolved_question" | "dependency_unresolved" | "research_needed";
  /** The phase ID that produced this finding */
  sourcePhaseId: string;
  /** One-line human-readable description */
  summary: string;
  /** How urgently this needs follow-up */
  priority: "critical" | "high" | "normal";
  /** Unix timestamp (ms) when the signal was emitted */
  timestamp: number;
  /**
   * Optional concrete phase to add for follow-up.
   * When absent the governor chooses via `governorAdaptRoute`.
   */
  targetPhaseId?: string;
}

export type ExpoDiscoveryType =
  | "new_claim"             // factual/causal claim needing verification
  | "evidence_gap"          // referenced evidence not yet grounded
  | "contradiction"         // conflict between this phase and prior output
  | "new_capability"        // newly relevant capability not in initial route
  | "research_need"         // explicit research gap mentioned
  | "unresolved_constraint" // constraint selection issue detected
  | "pipeline_error"        // internal pipeline error (ECPE, claim build)
  | "uncertainty";          // explicit stated uncertainty

export type ExpoWorkItemType =
  | "capability_phase"   // new LLM phase added via governor
  | "verification"       // claim re-verification (handled by existing pipeline)
  | "retrieval"          // targeted evidence retrieval
  | "referee"            // contradiction referee (handled by existing referee)
  | "stress_test"        // adversarial stress-test
  | "convergence_check"; // forced convergence check

export type ExpoWorkItemStatus =
  | "pending"
  | "in_progress"
  | "completed"
  | "failed"             // phase executed and failed; work item definitively unresolved
  | "skipped_budget"     // budget exhausted → became disclosed uncertainty
  | "skipped_duplicate"  // dedup'd against existing work item
  | "skipped_limit"      // anti-loop limit reached
  | "skipped_infeasible"; // governor rejected the addition

export type ExpoConvergencePoint = "pre_synthesis" | "pre_publication";

export type ExpoConvergenceDecision =
  | "schedule_additional_work" // add phases, delay synthesis
  | "proceed_with_synthesis"   // all work done, or no approvable budget
  | "proceed_with_uncertainty" // budget exhausted, synthesis allowed + uncertainty disclosed
  | "block_certification";     // material unresolved critical work at publication

export interface ExpoDiscovery {
  id: string;
  type: ExpoDiscoveryType;
  sourcePhaseId: string;
  sourceGroupIdx: number;
  /** One-line summary */
  summary: string;
  /** Work item IDs triggered by this discovery */
  triggeredItemIds: string[];
  timestamp: number;
}

export interface ExpoWorkItem {
  id: string;
  type: ExpoWorkItemType;
  status: ExpoWorkItemStatus;
  /** Concrete phase ID — present for capability_phase type */
  phaseId?: string;
  /** This item becomes actionable only after this group index completes */
  dependsOnGroupIdx: number;
  triggeredByDiscoveryId: string;
  /** Deterministic key for deduplication */
  deduplicationKey: string;
  priority: "critical" | "high" | "normal";
  addedAtGroupIdx: number;
  completedAtGroupIdx?: number;
  skipReason?: string;
}

export interface ExpoConvergenceRecord {
  point: ExpoConvergencePoint;
  groupIdx: number;
  timestamp: number;
  unresolvedCritical: number;
  unresolvedHigh: number;
  budgetRemaining: number;
  decision: ExpoConvergenceDecision;
  scheduledItemIds: string[];
  disclosedUncertaintyIds: string[];
  reason: string;
}

export interface ExpoAuditEntry {
  ts: number;
  event:
    | "case_file_init"
    | "discovery_added"
    | "work_item_added"
    | "work_item_completed"
    | "work_item_failed"
    | "work_item_skipped"
    | "governor_adaptation"
    | "convergence_gate"
    | "route_extended"
    | "budget_exhausted"
    | "uncertainty_disclosed";
  data: Record<string, unknown>;
}

/**
 * The persistent case file stored in adaptiveIntelligence._expoCase.
 * Updated after every group completion and at each convergence gate.
 */
export interface ExpoCaseFile {
  /** Schema version — bump when shape changes incompatibly */
  v: 1;
  sessionId: number;
  initialRouteLength: number;
  discoveries: ExpoDiscovery[];
  workItems: ExpoWorkItem[];
  convergenceRecords: ExpoConvergenceRecord[];
  /** Uncertainty strings written to AI blob for synthesis awareness */
  disclosedUncertainties: string[];
  /** Running total of phases added by the expo manager */
  additionalPhasesAdded: number;
  /** Deduplication key registry (flat string array for JSONB compactness) */
  dedupKeys: string[];
  /** Per-source-phase additions — anti-loop enforcement */
  additionsPerPhase: Record<string, number>;
  /** Convergence gate invocations — anti-loop enforcement */
  convergenceGateCount: number;
  /** Bounded audit trail (capped at MAX_AUDIT_TRAIL entries) */
  auditTrail: ExpoAuditEntry[];
}

/** Return value from onGroupComplete */
export interface ExpoGroupResult {
  /** New phase IDs the governor approved for injection */
  additionalPhaseIds: string[];
  /** Updated full route including new phases */
  newRoute: string[];
  /** Whether the route was extended this call */
  routeExtended: boolean;
  /** Discoveries made during this call */
  newDiscoveries: ExpoDiscovery[];
}

/** Return value from runConvergenceGate */
export interface ExpoConvergenceResult {
  decision: ExpoConvergenceDecision;
  /** Phase IDs scheduled for immediate execution (pre_synthesis only) */
  additionalPhaseIds: string[];
  /** Updated route (if phases were scheduled) */
  newRoute: string[];
  /** All currently disclosed uncertainties */
  disclosedUncertainties: string[];
  reason: string;
  /** Whether certification should be blocked (written to AI blob) */
  blockCertification: boolean;
}

/** Summary returned to callers that don't need the full case file */
export interface ExpoCaseSummary {
  disclosedUncertainties: string[];
  additionalPhasesAdded: number;
  discoveryCount: number;
  workItemCount: number;
  blockCertification: boolean;
}
