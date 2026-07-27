/**
 * Task #650: Terminal Truth Contract Repair
 *
 * Single immutable persisted truth snapshot created exactly once at the end of
 * the finalization pipeline. Every downstream consumer reads from this snapshot.
 * No system may recompute terminal truth after it exists.
 *
 * Non-negotiable rules:
 *   1. Snapshot timing lock  — created after DB write, frozen immediately, persisted last
 *   2. Global read rule      — all consumers read from snapshot once it exists
 *   3. Runtime immutability  — Object.freeze + throws TERMINAL_TRUTH_IMMUTATION_VIOLATION
 *   4. Idempotency guard     — existing snapshot → short-circuit, no overwrite
 *   5. snapshotStatus marker — written "pending" before delivery, "created" after persistence
 */

import { storage } from "../../storage";
import { db } from "../../db";
import { sessionReceipts, type SessionReceiptDetail } from "@shared/schema";
import { snapshotEvents } from "./snapshot-events";
import { getHardWithholdState } from "./hard-withhold-utils";
import { getCanonicalFinalAnswer, getCanonicalFinalAnswerSource } from "@shared/v2-output-authority";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

// ── Terminal class enum ──────────────────────────────────────────────────────

export const TerminalClass = {
  HEALTHY_COMPLETED: "HEALTHY_COMPLETED",
  COMPLETED_WITH_DEGRADED_PHASES: "COMPLETED_WITH_DEGRADED_PHASES",
  COMPLETED_WITH_QUALITY_DEFICIENCY: "COMPLETED_WITH_QUALITY_DEFICIENCY",
  DELIVERED_BUT_INCONSISTENT: "DELIVERED_BUT_INCONSISTENT",
  FAILED_FINALIZATION: "FAILED_FINALIZATION",
  WITHHELD_OR_REJECTED: "WITHHELD_OR_REJECTED",
  /** Task #672: Hard-withheld due to insufficient phase completion (< 70%) */
  FAILED_PHASE_GATE: "FAILED_PHASE_GATE",
  /** Task #672: Hard-withheld due to integrity score below threshold (< 50) */
  FAILED_INTEGRITY_GATE: "FAILED_INTEGRITY_GATE",
} as const;

export type TerminalClass = (typeof TerminalClass)[keyof typeof TerminalClass];

// ── Snapshot schema version ──────────────────────────────────────────────────

export const SNAPSHOT_SCHEMA_VERSION = 1 as const;

// ── TerminalTruthSnapshot interface ─────────────────────────────────────────

export interface TerminalTruthSnapshot {
  schemaVersion: typeof SNAPSHOT_SCHEMA_VERSION;
  snapshotId: string;
  sessionId: number;
  timestamp: number;

  // ── Core truth fields (computation order per spec) ──
  /** 1. Was an answer produced and rendered? (from finalization gate result — NOT recomputed) */
  deliveryState: "delivered" | "withheld" | "missing" | "partial" | "failed_structural" | "complete" | "complete_with_warnings" | null;
  /** 2. Does a finalPublicAnswer exist in DB? (DB write result — NOT in-memory presence) */
  finalPublicAnswerExists: boolean;
  /** 3. Does a synthesizedOutput exist in DB? */
  synthesizedOutputExists: boolean;
  /** 4. Did the finalization gate pass? (from finalStatus column) */
  checkpointPassed: boolean;
  /** 5. Did the certificate completion truth check pass? null = not applicable (non-decision session) */
  completionTruthPassed: boolean | null;
  /** 6. Blocking warnings (pre-delivery failures) */
  terminalWarnings: string[];
  /** 6b. Advisory warnings (post-delivery, non-blocking — captured for observability only) */
  advisoryWarnings: string[];
  /** 7. Structural integrity state derived from finalStatus + integrityScore */
  integrityState: "pass" | "degraded" | "fail";
  /** 7b. Quality gate state */
  qualityGateState: "pass" | "provisional" | "fail";
  /** 7c. Raw integrity score 0–100 */
  integrityScore: number;
  /** 8. Was the final answer a fallback/withhold response? */
  isFallbackDelivered: boolean;
  /** 9. Terminal class (computed from all above) */
  terminalClass: TerminalClass;
  /** 10. Is this session eligible for benchmark datasets? */
  benchmarkEligible: boolean;
  /** 11. Pre-computed report state fields — stored so consumers never need to re-derive */
  certificationStatus: "certified" | "uncertified";
  releaseStatus: "released" | "advisory_only" | "withheld";

  /** Source of the final public answer */
  finalPublicAnswerSource: string | null;

  /** Whether audit log contains required_phase_skipped_trust_degraded entries */
  hasDegradedPhases: boolean;

  // ── Delivery observability (informational only — do NOT affect terminalClass) ──
  initialDeliveryAttemptAt: number | null;
  initialDeliveryStatus: "sent" | "websocket_dropped" | "api_timeout" | "unknown" | null;

  // ── Forbidden state violation (if detected) ──
  forbiddenStateViolation: string | null;

  // ── Admin correction chain (only present on corrected snapshots) ──
  replacesSnapshotId?: string;
  correctionReason?: string;
  correctedBy?: string;
  correctedAt?: number;
  originalSnapshotId?: string;
  correctionChainDepth?: number;
  superseded?: boolean;

  // ── Task #672: Hard withhold enforcement fields ──
  /** Whether this session was hard-withheld by FAILED_PHASE_GATE or FAILED_INTEGRITY_GATE */
  isHardWithheld?: boolean;
  /** Machine-readable reason code for hard withhold (null when not hard-withheld) */
  withholdReasonCode?: string | null;
  /** Human-readable explanation of the withhold reason */
  withholdReasonDetail?: string | null;
  /** Ratio of passed phases to total route phases (0–1) */
  phaseCompletionRatio?: number | null;
  /** Number of phases that reached explicit phase_passed status */
  passedPhaseCount?: number | null;
  /** Total phases in the route (excluding synthesis pseudo-phase) */
  totalRoutePhases?: number | null;
  /** Output delivery status — carried in snapshot for canonical withhold state reconstruction */
  outputStatus?: string | null;
}

// ── TERMINAL_TRUTH_IMMUTATION_VIOLATION ──────────────────────────────────────

export class TerminalTruthImmutationViolation extends Error {
  constructor(field: string, sessionId: number) {
    super(`TERMINAL_TRUTH_IMMUTATION_VIOLATION: Attempted mutation of field "${field}" on frozen terminalTruthSnapshot for session ${sessionId}`);
    this.name = "TerminalTruthImmutationViolation";
  }
}

/**
 * Recursively deep-freezes an object and all nested objects/arrays.
 * `structuredClone` produces a deep copy but `Object.freeze` is shallow by default;
 * this function ensures every nested level is frozen before the Proxy wraps the root.
 */
function deepFreeze<T extends object>(obj: T): T {
  Object.freeze(obj);
  for (const key of Object.getOwnPropertyNames(obj)) {
    const val = (obj as Record<string, unknown>)[key];
    if (val !== null && typeof val === "object" && !Object.isFrozen(val)) {
      deepFreeze(val as object);
    }
  }
  return obj;
}

// Array methods that mutate state. Accessed via prototype, so they are NOT own
// properties of frozen arrays and therefore do NOT trigger the non-configurable/
// non-writable Proxy invariant — the get trap can intercept and replace them.
const MUTATING_ARRAY_METHODS = new Set([
  "push", "pop", "shift", "unshift", "splice",
  "sort", "reverse", "fill", "copyWithin",
]);

/**
 * Recursively wraps a cloned (non-frozen) object in Proxies at EVERY nesting level.
 * The `get` trap:
 *   - Intercepts mutating Array.prototype methods, replacing them with functions that
 *     throw TerminalTruthImmutationViolation (so nested-array mutations throw the
 *     contract error, not a generic TypeError from Object.freeze).
 *   - Wraps all object/array values in another deepProxySnapshot so mutations at any
 *     depth are caught by the `set`/`deleteProperty` traps.
 *
 * Symbol keys are deliberately NOT wrapped (they are used by JS internals such as
 * Symbol.iterator, Symbol.toPrimitive, and JSON.stringify; wrapping them causes breakage).
 *
 * Note: createImmutableSnapshot uses structuredClone (not deepFreeze) so that properties
 * remain configurable, allowing this proxy to wrap nested object references without
 * violating the JS engine's non-configurable-property invariant.
 */
function deepProxySnapshot(obj: unknown, sessionId: number): unknown {
  if (obj === null || typeof obj !== "object") return obj;
  return new Proxy(obj as object, {
    get(target, field: string | symbol) {
      // Intercept mutating Array.prototype methods before they reach the underlying object.
      // These are prototype properties (not own), so they are always configurable and the
      // Proxy invariant does not restrict returning a replacement function.
      if (typeof field === "string" && Array.isArray(target) && MUTATING_ARRAY_METHODS.has(field)) {
        return (..._args: unknown[]): never => {
          throw new TerminalTruthImmutationViolation(field, sessionId);
        };
      }
      const val = (target as Record<string | symbol, unknown>)[field];
      if (typeof field === "string" && val !== null && typeof val === "object") {
        return deepProxySnapshot(val, sessionId);
      }
      return val;
    },
    set(_target, field: string | symbol): boolean {
      throw new TerminalTruthImmutationViolation(String(field), sessionId);
    },
    deleteProperty(_target, field: string | symbol): boolean {
      throw new TerminalTruthImmutationViolation(String(field), sessionId);
    },
  });
}

/**
 * Wraps a frozen TerminalTruthSnapshot with deepProxySnapshot so that any mutation
 * at any nesting depth throws TerminalTruthImmutationViolation.
 * Used for both new snapshots and read-path returns from DB.
 */
function proxySnapshot(frozen: TerminalTruthSnapshot, sessionId: number): TerminalTruthSnapshot {
  return deepProxySnapshot(frozen, sessionId) as TerminalTruthSnapshot;
}

// ── Forbidden state hard error ────────────────────────────────────────────────

/**
 * Thrown when detectForbiddenStateCombinations finds a forbidden state combination.
 * The outer catch in createTerminalTruthSnapshot handles this explicitly,
 * creating a DELIVERED_BUT_INCONSISTENT snapshot from the full candidate.
 * Surfacing this as a thrown error (rather than inline reclassification) ensures
 * the forbidden state path is auditable and NOT silent.
 */
export class ForbiddenStateError extends Error {
  public readonly violationCode: string;
  public readonly candidate: TerminalTruthSnapshot;
  constructor(violationCode: string, description: string, candidate: TerminalTruthSnapshot) {
    super(`FORBIDDEN_STATE: ${violationCode}: ${description}`);
    this.name = "ForbiddenStateError";
    this.violationCode = violationCode;
    this.candidate = candidate;
  }
}

/**
 * Creates an immutable Proxy around a deep-cloned TerminalTruthSnapshot.
 * Any attempt to set or delete any property (including nested), or to call a mutating
 * Array method on any nested array, throws TerminalTruthImmutationViolation.
 *
 * Design note: structuredClone produces a deep copy with configurable properties.
 * deepFreeze is intentionally NOT used here — frozen (non-configurable/non-writable)
 * own properties would force the Proxy.get trap to return the same object reference,
 * preventing the Proxy from wrapping nested values and causing nested-array mutation
 * attempts to throw a generic TypeError (Object.freeze) instead of the required
 * TerminalTruthImmutationViolation. The Proxy traps (set, deleteProperty) and the
 * mutating-method interception in deepProxySnapshot provide complete mutation protection
 * without relying on Object.freeze.
 *
 * This is the only function that may produce a TerminalTruthSnapshot at runtime.
 */
export function createImmutableSnapshot(candidate: TerminalTruthSnapshot, sessionId: number): TerminalTruthSnapshot {
  const cloned = structuredClone(candidate);
  return proxySnapshot(cloned, sessionId);
}

// ── Pre-freeze field validator ───────────────────────────────────────────────

const REQUIRED_SNAPSHOT_FIELDS: Array<keyof TerminalTruthSnapshot> = [
  "schemaVersion",
  "snapshotId",
  "sessionId",
  "timestamp",
  "terminalClass",
  "deliveryState",
  "finalPublicAnswerExists",
  "synthesizedOutputExists",
  "checkpointPassed",
  "terminalWarnings",
  "advisoryWarnings",
  "integrityState",
  "qualityGateState",
  "integrityScore",
  "isFallbackDelivered",
  "benchmarkEligible",
  "hasDegradedPhases",
  // Pre-computed report state fields — stored so consumers never re-derive them
  "certificationStatus",
  "releaseStatus",
];

export interface SnapshotValidationResult {
  valid: boolean;
  missingFields: string[];
  typeErrors: string[];
}

export function validateSnapshotFields(candidate: Partial<TerminalTruthSnapshot>): SnapshotValidationResult {
  const missingFields: string[] = [];
  const typeErrors: string[] = [];

  for (const field of REQUIRED_SNAPSHOT_FIELDS) {
    if (candidate[field] === undefined || candidate[field] === null) {
      // Allow null for fields explicitly typed as nullable
      if (
        field === "deliveryState" ||
        field === "initialDeliveryAttemptAt" ||
        field === "initialDeliveryStatus" ||
        field === "forbiddenStateViolation" ||
        field === "finalPublicAnswerSource" ||
        field === "completionTruthPassed"
      ) {
        continue;
      }
      missingFields.push(field);
    }
  }

  if (typeof candidate.sessionId !== "number" || candidate.sessionId <= 0) {
    typeErrors.push("sessionId must be a positive number");
  }
  if (typeof candidate.timestamp !== "number" || candidate.timestamp <= 0) {
    typeErrors.push("timestamp must be a positive number");
  }
  if (!Object.values(TerminalClass).includes(candidate.terminalClass as TerminalClass)) {
    typeErrors.push(`terminalClass "${candidate.terminalClass}" is not a valid TerminalClass`);
  }
  if (!Array.isArray(candidate.terminalWarnings)) {
    typeErrors.push("terminalWarnings must be an array");
  }
  if (!Array.isArray(candidate.advisoryWarnings)) {
    typeErrors.push("advisoryWarnings must be an array");
  }
  if (typeof candidate.benchmarkEligible !== "boolean") {
    typeErrors.push("benchmarkEligible must be a boolean");
  }
  if (typeof candidate.integrityScore !== "number") {
    typeErrors.push("integrityScore must be a number");
  }
  if (candidate.certificationStatus !== "certified" && candidate.certificationStatus !== "uncertified") {
    typeErrors.push(`certificationStatus "${candidate.certificationStatus}" must be "certified" or "uncertified"`);
  }
  if (candidate.releaseStatus !== "released" && candidate.releaseStatus !== "advisory_only" && candidate.releaseStatus !== "withheld") {
    typeErrors.push(`releaseStatus "${candidate.releaseStatus}" must be "released", "advisory_only", or "withheld"`);
  }

  return {
    valid: missingFields.length === 0 && typeErrors.length === 0,
    missingFields,
    typeErrors,
  };
}

// ── Forbidden state combination detector ────────────────────────────────────

export interface ForbiddenStateResult {
  hasForbiddenCombination: boolean;
  violationCode: string | null;
  description: string | null;
}

export function detectForbiddenStateCombinations(candidate: Partial<TerminalTruthSnapshot>): ForbiddenStateResult {
  const {
    deliveryState,
    checkpointPassed,
    finalPublicAnswerExists,
    completionTruthPassed,
    integrityScore,
    terminalClass,
  } = candidate;

  // Combo 1: finalPublicAnswer exists in DB but deliveryState says structural failure
  // (answer can't exist if delivery genuinely failed — DB-persisted existence only)
  if (finalPublicAnswerExists === true && deliveryState === "failed_structural") {
    return {
      hasForbiddenCombination: true,
      violationCode: "COMBO_1",
      description: "finalPublicAnswerExists=true AND deliveryState=failed_structural — answer cannot exist if delivery structurally failed",
    };
  }

  // Combo 2: delivered but finalization checkpoint explicitly failed
  if (
    (deliveryState === "delivered" || deliveryState === "complete" || deliveryState === "complete_with_warnings") &&
    checkpointPassed === false
  ) {
    return {
      hasForbiddenCombination: true,
      violationCode: "COMBO_2",
      description: "deliveryState=delivered AND checkpointPassed=false — delivery occurred despite finalization checkpoint failure",
    };
  }

  // Combo 3: perfect integrity score with any delivery failure
  // Spec rule 4: "integrityScore = 100 AND deliveryState = FAILED has no 'unless explicitly allowed' exception"
  // FAILED delivery states: failed_structural (structural pipeline failure) or missing (no output produced)
  const isFailedDelivery = deliveryState === "failed_structural" || deliveryState === "missing";
  if (typeof integrityScore === "number" && integrityScore >= 100 && isFailedDelivery) {
    return {
      hasForbiddenCombination: true,
      violationCode: "COMBO_3",
      description: `integrityScore=100 AND deliveryState=${deliveryState} — perfect integrity is impossible when delivery failed (no exceptions)`,
    };
  }

  // Combo 4: answer exists in DB but terminal class says finalization failed
  if (finalPublicAnswerExists === true && terminalClass === TerminalClass.FAILED_FINALIZATION) {
    return {
      hasForbiddenCombination: true,
      violationCode: "COMBO_4",
      description: "finalPublicAnswerExists=true AND terminalClass=FAILED_FINALIZATION — DB-persisted answer contradicts failed finalization class",
    };
  }

  // Combo 5: blocking completion truth failure on a delivered session
  // (advisory failures are completionTruthPassed=false but verdict="ADVISORY_FAILED" — handled separately)
  if (
    completionTruthPassed === false &&
    (deliveryState === "delivered") &&
    terminalClass === TerminalClass.HEALTHY_COMPLETED
  ) {
    return {
      hasForbiddenCombination: true,
      violationCode: "COMBO_5",
      description: "completionTruthPassed=false AND deliveryState=delivered AND terminalClass=HEALTHY_COMPLETED — healthy class with failed truth check",
    };
  }

  return { hasForbiddenCombination: false, violationCode: null, description: null };
}

// ── Integrity score computation (mirrors certificate-generator.ts logic) ─────

export function computeSnapshotIntegrityScore(
  sessionStatus: string,
  totalRetries: number,
  completedCount: number,
  routePhaseCount: number,
  externalConstraintRetries: number,
  infrastructureRetries: number,
): number {
  const totalPhases = routePhaseCount > 0 ? routePhaseCount : 1;
  if (sessionStatus === "hardlocked") return 0;
  const completionRatio = totalPhases > 0 ? completedCount / totalPhases : 0;
  const baseScore = Math.round(completionRatio * 100);
  const penalizedRetries = Math.max(0, totalRetries - externalConstraintRetries - infrastructureRetries);
  let retryPenalty = 0;
  if (penalizedRetries <= 0) retryPenalty = 0;
  else if (penalizedRetries === 1) retryPenalty = 6;
  else if (penalizedRetries === 2) retryPenalty = 12;
  else if (penalizedRetries <= 4) retryPenalty = 20;
  else retryPenalty = Math.min(30, penalizedRetries * 4);
  return Math.max(0, baseScore - retryPenalty);
}

// ── Terminal class computation ───────────────────────────────────────────────

interface TerminalClassInput {
  deliveryState: string | null | undefined;
  checkpointPassed: boolean;
  finalPublicAnswerExists: boolean;
  completionTruthPassed: boolean | null;
  completionTruthVerdict: string | null | undefined;
  integrityScore: number;
  isFallbackDelivered: boolean;
  hasDegradedPhases: boolean;
  qualityGatePassed: boolean;
  advisoryWarnings: string[];
  finalPublicAnswerSource: string | null;
}

function computeTerminalClass(input: TerminalClassInput): { terminalClass: TerminalClass; forbiddenViolation: string | null } {
  const {
    deliveryState,
    checkpointPassed,
    finalPublicAnswerExists,
    completionTruthPassed,
    completionTruthVerdict,
    integrityScore,
    isFallbackDelivered,
    hasDegradedPhases,
    qualityGatePassed,
    finalPublicAnswerSource,
  } = input;

  const isDelivered = deliveryState === "delivered" || deliveryState === "complete" || deliveryState === "complete_with_warnings";
  const isAdvisoryFailure = completionTruthVerdict === "ADVISORY_FAILED";

  // ── Forbidden combinations → DELIVERED_BUT_INCONSISTENT ──

  // Combo 1: answer in DB but delivery structurally failed
  if (finalPublicAnswerExists && deliveryState === "failed_structural") {
    return { terminalClass: TerminalClass.DELIVERED_BUT_INCONSISTENT, forbiddenViolation: "COMBO_1: finalPublicAnswerExists=true AND deliveryState=failed_structural" };
  }

  // Combo 2: delivered but finalization checkpoint failed
  if (isDelivered && checkpointPassed === false) {
    return { terminalClass: TerminalClass.DELIVERED_BUT_INCONSISTENT, forbiddenViolation: "COMBO_2: isDelivered=true AND checkpointPassed=false" };
  }

  // Combo 3: perfect score with any delivery failure (spec rule 4: no exceptions)
  // Matches detectForbiddenStateCombinations: failed_structural OR missing = forbidden with integrityScore=100
  const isCombo3FailedDelivery = deliveryState === "failed_structural" || deliveryState === "missing";
  if (integrityScore >= 100 && isCombo3FailedDelivery) {
    return { terminalClass: TerminalClass.DELIVERED_BUT_INCONSISTENT, forbiddenViolation: `COMBO_3: integrityScore>=100 AND deliveryState=${deliveryState}` };
  }

  // Combo 4: blocking (non-advisory) completion truth failure on delivered session
  if (completionTruthPassed === false && !isAdvisoryFailure && isDelivered) {
    return { terminalClass: TerminalClass.DELIVERED_BUT_INCONSISTENT, forbiddenViolation: "COMBO_4: completionTruthPassed=false (blocking) AND isDelivered=true" };
  }

  // ── Withheld or rejected ──
  if (deliveryState === "withheld" || finalPublicAnswerSource === "withhold_message") {
    return { terminalClass: TerminalClass.WITHHELD_OR_REJECTED, forbiddenViolation: null };
  }

  // ── Failed finalization (no answer produced, structural failure) ──
  if (deliveryState === "failed_structural" && !finalPublicAnswerExists) {
    return { terminalClass: TerminalClass.FAILED_FINALIZATION, forbiddenViolation: null };
  }
  if (!isDelivered && !finalPublicAnswerExists && deliveryState !== "withheld") {
    return { terminalClass: TerminalClass.FAILED_FINALIZATION, forbiddenViolation: null };
  }

  // ── Quality deficiency (advisory truth failure OR quality gate fail) ──
  if (completionTruthPassed === false || !qualityGatePassed) {
    return { terminalClass: TerminalClass.COMPLETED_WITH_QUALITY_DEFICIENCY, forbiddenViolation: null };
  }

  // ── Degraded phases ──
  if (hasDegradedPhases) {
    return { terminalClass: TerminalClass.COMPLETED_WITH_DEGRADED_PHASES, forbiddenViolation: null };
  }

  // ── Healthy completed ──
  return { terminalClass: TerminalClass.HEALTHY_COMPLETED, forbiddenViolation: null };
}

// ── benchmarkEligible computation ────────────────────────────────────────────

function computeBenchmarkEligible(
  terminalClass: TerminalClass,
  isFallbackDelivered: boolean,
  advisoryWarnings: string[],
  completionTruthPassed: boolean | null,
): boolean {
  // Fallback-delivered sessions are never benchmark eligible regardless of class
  if (isFallbackDelivered) return false;

  switch (terminalClass) {
    case TerminalClass.HEALTHY_COMPLETED:
      // Advisory structural warnings degrade benchmark eligibility
      return advisoryWarnings.length === 0;

    case TerminalClass.COMPLETED_WITH_DEGRADED_PHASES:
      // Eligible only if completion truth passed and no advisory structural warnings
      return completionTruthPassed !== false && advisoryWarnings.length === 0;

    case TerminalClass.COMPLETED_WITH_QUALITY_DEFICIENCY:
    case TerminalClass.DELIVERED_BUT_INCONSISTENT:
    case TerminalClass.FAILED_FINALIZATION:
    case TerminalClass.WITHHELD_OR_REJECTED:
    default:
      return false;
  }
}

// ── Snapshot ID generator ────────────────────────────────────────────────────

function generateSnapshotId(sessionId: number, timestamp: number): string {
  return `snap_${sessionId}_${timestamp}_${Math.random().toString(36).slice(2, 8)}`;
}

// ── Main snapshot builder ────────────────────────────────────────────────────

interface SnapshotBuildError {
  error: true;
  reason: string;
  fallbackSnapshot: TerminalTruthSnapshot;
}

// ── TerminalTruthFinalState: the canonical in-memory finalization object ──────
// This is the single authoritative data structure assembled at finalization time.
// It captures the exact truth state BEFORE any post-finalization DB reads.
// The snapshot is derived from this object alone — no DB re-reads are permitted.

export interface TerminalTruthFinalState {
  sessionId: number;
  /** Delivery state at the time the delivery gate passed (e.g., "delivered"). */
  deliveryState: string;
  /** Whether the finalPublicAnswer was successfully persisted. */
  finalPublicAnswerExists: boolean;
  /** The resolved source of the final public answer. */
  finalPublicAnswerSource: string | null;
  /** Whether synthesized output was present at delivery time. */
  synthesizedOutputExists: boolean;
  /** Whether the finalization checkpoint passed. */
  checkpointPassed: boolean;
  /** Completion truth result from ADES (null for non-decision sessions). */
  completionTruthPassed: boolean | null;
  /** Raw completion truth verdict string (for advisory failure detection). */
  completionTruthVerdict: string | null;
  /** Blocking warnings from delivery gate. */
  terminalWarnings: string[];
  /** Advisory-only warnings (delivery gate + post-processing). */
  advisoryWarnings: string[];
  /** Pre-computed integrity score from phase execution stats. */
  integrityScore: number;
  /** Whether the quality gate passed. */
  qualityGatePassed: boolean;
  /** Whether any phase execution was degraded. */
  hasDegradedPhases: boolean;
  /** Unix timestamp of the delivery attempt. */
  deliveredAt: number;
  /** How the initial delivery was attempted. */
  initialDeliveryStatus: "sent" | "websocket_dropped" | "api_timeout" | "unknown";
}

/**
 * Build a TerminalTruthSnapshot from the canonical in-memory finalization object.
 *
 * ARCHITECTURAL REQUIREMENT (Task #650):
 *   The snapshot MUST be derived from the exact in-memory object assembled at
 *   finalization time. This function enforces that contract — it accepts a
 *   TerminalTruthFinalState, computes the derived fields, and builds the snapshot
 *   without any DB reads. This eliminates all timing data-source lock risks.
 *
 *   Forbidden state combination detection runs inside this function. If a forbidden
 *   combination is detected, ForbiddenStateError is thrown — the caller must handle
 *   it by aborting delivery and persisting DELIVERED_BUT_INCONSISTENT.
 *
 * @throws ForbiddenStateError if a forbidden state combination is detected
 */
export function buildTerminalTruthSnapshotFromFinalState(
  finalState: TerminalTruthFinalState,
): TerminalTruthSnapshot {
  const {
    sessionId,
    deliveryState,
    finalPublicAnswerExists,
    finalPublicAnswerSource,
    synthesizedOutputExists,
    checkpointPassed,
    completionTruthPassed,
    completionTruthVerdict,
    terminalWarnings,
    advisoryWarnings,
    integrityScore,
    qualityGatePassed,
    hasDegradedPhases,
    deliveredAt,
    initialDeliveryStatus,
  } = finalState;

  // Compute derived state fields
  const isFallbackDelivered = finalPublicAnswerSource === "withhold_message";

  const integrityState: "pass" | "degraded" | "fail" =
    integrityScore >= 90 ? "pass" : integrityScore >= 70 ? "degraded" : "fail";

  const qualityGateState: "pass" | "provisional" | "fail" =
    qualityGatePassed ? "pass" :
    integrityScore >= 50 ? "provisional" : "fail";

  // Compute terminal class — includes forbidden combination detection (COMBO_1/COMBO_2)
  const { terminalClass, forbiddenViolation } = computeTerminalClass({
    deliveryState,
    checkpointPassed,
    finalPublicAnswerExists,
    completionTruthPassed,
    completionTruthVerdict,
    integrityScore,
    isFallbackDelivered,
    hasDegradedPhases,
    qualityGatePassed,
    advisoryWarnings,
    finalPublicAnswerSource,
  });

  // Compute certificationStatus and releaseStatus
  const certificationStatus: "certified" | "uncertified" =
    (terminalClass === TerminalClass.HEALTHY_COMPLETED ||
      terminalClass === TerminalClass.COMPLETED_WITH_DEGRADED_PHASES)
      ? "certified"
      : "uncertified";

  const isDeliveryFailure =
    deliveryState === "failed_structural" ||
    deliveryState === "missing" ||
    deliveryState === "withheld" ||
    deliveryState === "partial" ||
    integrityState === "fail";
  const releaseStatus: "released" | "advisory_only" | "withheld" =
    isDeliveryFailure ? "withheld" :
    qualityGateState === "fail" ? "advisory_only" :
    "released";

  const benchmarkEligible = computeBenchmarkEligible(
    terminalClass,
    isFallbackDelivered,
    advisoryWarnings,
    completionTruthPassed,
  );

  const timestamp = Date.now();
  const snapshotId = generateSnapshotId(sessionId, timestamp);

  const candidate: TerminalTruthSnapshot = {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    snapshotId,
    sessionId,
    timestamp,
    deliveryState: deliveryState as TerminalTruthSnapshot["deliveryState"],
    finalPublicAnswerExists,
    synthesizedOutputExists,
    checkpointPassed,
    completionTruthPassed,
    terminalWarnings,
    advisoryWarnings,
    integrityState,
    qualityGateState,
    integrityScore,
    isFallbackDelivered,
    terminalClass,
    benchmarkEligible,
    certificationStatus,
    releaseStatus,
    finalPublicAnswerSource,
    hasDegradedPhases,
    initialDeliveryAttemptAt: deliveredAt,
    initialDeliveryStatus,
    forbiddenStateViolation: forbiddenViolation,
  };

  // Single authoritative forbidden state evaluation — detectForbiddenStateCombinations is the
  // SOLE evaluator. computeTerminalClass.forbiddenViolation is NOT used for throwing; it is
  // only recorded in forbiddenStateViolation for documentation. This ensures one consistent
  // set of COMBO codes regardless of which path calls buildTerminalTruthSnapshotFromFinalState.
  const forbidden = detectForbiddenStateCombinations(candidate);
  if (forbidden.hasForbiddenCombination) {
    // Build a corrected candidate with the DELIVERED_BUT_INCONSISTENT class and violation metadata.
    // This is passed to ForbiddenStateError so the caller can persist it atomically.
    const inconsistentCandidate: TerminalTruthSnapshot = {
      ...candidate,
      terminalClass: TerminalClass.DELIVERED_BUT_INCONSISTENT,
      benchmarkEligible: false,
      certificationStatus: "uncertified",
      forbiddenStateViolation: forbidden.description,
    };
    throw new ForbiddenStateError(forbidden.violationCode!, forbidden.description!, inconsistentCandidate);
  }

  return candidate;
}

/**
 * Serialize a TerminalTruthSnapshot to a plain JSON-safe record for DB storage.
 * Reads through Proxy wrappers and strips non-serializable properties.
 */
export function serializeSnapshot(snapshot: TerminalTruthSnapshot): Record<string, unknown> {
  return JSON.parse(JSON.stringify(snapshot)) as Record<string, unknown>;
}

/**
 * Deserialize a storage record back to a TerminalTruthSnapshot.
 * The storage layer returns Record<string, unknown> because it has no type dependency on
 * TerminalTruthSnapshot. This function is the typed bridge between storage and the snapshot type.
 * The record must have been written via serializeSnapshot — callers must not pass arbitrary objects.
 */
export function deserializeStoredSnapshot(record: Record<string, unknown>): TerminalTruthSnapshot {
  return record as unknown as TerminalTruthSnapshot;
}

/**
 * Seed values from the finalization context.
 * When provided, these values are used directly instead of re-reading from DB, eliminating
 * the timing data-source lock risk (finalization writes exactly one object; snapshot inherits it).
 */
export interface TerminalTruthSnapshotSeedValues {
  /** The delivery state at the moment the delivery gate passed (e.g., "delivered", "withheld"). */
  deliveryState?: string;
  /** Whether the finalPublicAnswer was successfully persisted to DB. */
  finalPublicAnswerExists?: boolean;
  /** The resolved source of the final public answer (e.g., "canonical_synthesized_output"). */
  finalPublicAnswerSource?: string | null;
  /** Whether the finalization checkpoint passed (finalStatus !== failed/hardlocked). */
  checkpointPassed?: boolean;
  /** Unix timestamp of the initial delivery attempt. */
  deliveredAt?: number;
  /** Whether synthesizedOutput was present at delivery time. */
  synthesizedOutputExists?: boolean;
  /** Completion truth result from ADES validation (null for non-decision sessions). */
  completionTruthPassed?: boolean | null;
  /** Whether the quality gate passed at delivery time. */
  qualityGatePassed?: boolean;
  /** Pre-computed integrity score from phase execution stats at delivery time. */
  integrityScore?: number;
  /** Total retries across all phase executions (captured before post-processing). */
  totalRetries?: number;
  /** Count of passed phase executions (captured before post-processing). */
  completedCount?: number;
  /** Route phase count (total phases in the route). */
  routePhaseCount?: number;
  /** External constraint retries count. */
  totalExternalConstraintRetries?: number;
  /** Infrastructure retries count. */
  totalInfrastructureRetries?: number;
  /** Whether any phase execution was degraded at delivery time. */
  hasDegradedPhases?: boolean;
}

export async function buildTerminalTruthSnapshot(
  sessionId: number,
  options: {
    initialDeliveryStatus?: "sent" | "websocket_dropped" | "api_timeout" | "unknown";
    /** Seed values from finalization context — pinned to avoid DB re-read drift */
    seedValues?: TerminalTruthSnapshotSeedValues;
  } = {},
): Promise<TerminalTruthSnapshot | SnapshotBuildError> {
  const session = await storage.getSession(sessionId);
  if (!session) {
    return {
      error: true,
      reason: `Session ${sessionId} not found`,
      fallbackSnapshot: createFallbackSnapshot(sessionId, "session_not_found"),
    };
  }

  const ai = (session.adaptiveIntelligence as AdaptiveIntelligenceShape) || {};
  const seed = options.seedValues ?? {};

  // ── Gather all truth inputs ──────────────────────────────────────────────

  // 1. deliveryState — prefer seed value from finalization context to avoid DB drift
  //    (at snapshot creation time, ai.deliveryState may be "complete" or "post_processing")
  const deliveryState = seed.deliveryState ?? (ai.deliveryState as string) ?? null;

  // 2. finalPublicAnswerExists — prefer seed value (DB write result from finalization)
  //    Task #1257 §7 — V2-first read funnels through the single
  //    authority accessor `getCanonicalFinalAnswer` so this surface
  //    cannot reintroduce a divergent V1-direct read path.
  const finalPublicAnswer = getCanonicalFinalAnswer(ai as unknown as Record<string, unknown>);
  const finalPublicAnswerExistsFromDB = typeof finalPublicAnswer === "string" && finalPublicAnswer.length > 0;
  const finalPublicAnswerExists = seed.finalPublicAnswerExists ?? finalPublicAnswerExistsFromDB;

  // 3. synthesizedOutputExists — prefer seed value (in-memory at delivery time)
  const synthesizedOutputExistsFromDB = typeof session.synthesizedOutput === "string" && session.synthesizedOutput.length > 0;
  const synthesizedOutputExists = seed.synthesizedOutputExists ?? synthesizedOutputExistsFromDB;

  // 4. checkpointPassed — prefer seed value (from finalStatus at delivery time)
  const finalStatus = session.finalStatus || null;
  const checkpointPassedFromDB = finalStatus !== "failed" && finalStatus !== "hardlocked";
  const checkpointPassed = seed.checkpointPassed ?? checkpointPassedFromDB;

  // 5. completionTruthPassed — prefer seed value; fall back to DB
  const completionTruthRecord = ai.completionTruth as Record<string, unknown> | undefined;
  const completionTruthVerdict = completionTruthRecord?.verdict as string | null | undefined;
  const decisionCompletionTruthPassed = ai.decisionCompletionTruthPassed;
  const completionTruthPassedFromDB: boolean | null =
    typeof decisionCompletionTruthPassed === "boolean" ? decisionCompletionTruthPassed : null;
  const completionTruthPassed: boolean | null =
    "completionTruthPassed" in seed ? (seed.completionTruthPassed ?? null) : completionTruthPassedFromDB;

  // 6. terminalWarnings / advisoryWarnings (read post-processing state from DB — advisory only)
  const postDeliveryWarnings = (ai.postDeliveryWarnings as string[]) || [];
  const completionTruthAdvisoryFailures = (ai.completionTruthAdvisoryFailures as string[]) || [];
  const terminalWarnings: string[] = []; // blocking warnings collected during pre-delivery
  const advisoryWarnings: string[] = [
    ...postDeliveryWarnings,
    ...completionTruthAdvisoryFailures,
  ];

  // Add advisory warning if terminal convergence was blocked post-delivery
  if (ai.postDeliveryTerminalConvergenceBlocked) {
    const reason = (ai.postDeliveryTerminalConvergenceReason as string) || "Terminal convergence blocked post-delivery";
    advisoryWarnings.push(reason);
  }

  // Add advisory warning if corruption was detected post-delivery
  if (ai.postDeliveryCorruptionDetected) {
    const reason = (ai.postDeliveryCorruptionReason as string) || "Corruption detected post-delivery";
    advisoryWarnings.push(reason);
  }

  // 7. integrityScore, integrityState, qualityGatePassed
  // Prefer seed values captured from finalization closure (locked to delivery-time phase state).
  // Fall back to DB re-read ONLY for legacy sessions where no seeds were provided.
  let integrityScore: number;
  if (typeof seed.integrityScore === "number") {
    // Seeded from finalization context — no DB re-read
    integrityScore = seed.integrityScore;
    console.log(`[TERMINAL-TRUTH] Session ${sessionId}: Using seeded integrityScore=${integrityScore} (delivery-time lock)`);
  } else {
    // Legacy path: compute from phase executions (no finalization context available)
    integrityScore = 0;
    try {
      const phaseExecutions = await storage.getPhaseExecutions(sessionId);
      const totalRetries = seed.totalRetries ?? phaseExecutions.reduce((s, pe) => s + pe.retries, 0);
      const totalExternalConstraintRetries = seed.totalExternalConstraintRetries ?? phaseExecutions.reduce((s, pe) => s + (pe.externalConstraintRetries ?? 0), 0);
      const totalInfrastructureRetries = seed.totalInfrastructureRetries ?? phaseExecutions.reduce((s, pe) => s + (pe.infrastructureRetries ?? 0), 0);
      const completedCount = seed.completedCount ?? phaseExecutions.filter(pe => pe.status === "passed").length;
      const routePhaseCount = seed.routePhaseCount ?? ((session.phaseRoute as string[] | null)?.length ?? 0);
      integrityScore = computeSnapshotIntegrityScore(
        session.status,
        totalRetries,
        completedCount,
        routePhaseCount,
        totalExternalConstraintRetries,
        totalInfrastructureRetries,
      );
    } catch (scoreErr) {
      console.warn(`[TERMINAL-TRUTH] Session ${sessionId}: integrityScore computation failed, using 0:`, scoreErr);
      integrityScore = 0;
    }
  }

  const integrityState: "pass" | "degraded" | "fail" =
    finalStatus === "certified" || finalStatus === "completed_successfully" ? "pass" :
    finalStatus === "degraded" ? "degraded" :
    finalStatus === "failed" || finalStatus === "hardlocked" ? "fail" :
    integrityScore >= 90 ? "pass" : integrityScore >= 70 ? "degraded" : "fail";

  // Quality gate state — prefer seed value (locked to delivery-time state)
  const qualityGateRecord = ai.qualityGate as Record<string, unknown> | undefined;
  const qualityGatePassedFromDB =
    typeof qualityGateRecord?.passed === "boolean" ? qualityGateRecord.passed :
    typeof ai.qualityGatePassed === "boolean" ? ai.qualityGatePassed as boolean :
    integrityScore >= 70;
  const qualityGatePassed = typeof seed.qualityGatePassed === "boolean" ? seed.qualityGatePassed : qualityGatePassedFromDB;
  const qualityGateState: "pass" | "provisional" | "fail" =
    qualityGatePassed ? "pass" :
    integrityScore >= 50 ? "provisional" : "fail";

  // 8. isFallbackDelivered — prefer seed value from finalization context (direct source)
  //    Task #1257 §7 — read through the canonical accessor.
  const finalPublicAnswerSource =
    "finalPublicAnswerSource" in seed
      ? (seed.finalPublicAnswerSource ?? null)
      : getCanonicalFinalAnswerSource(ai as unknown as Record<string, unknown>);
  const isFallbackDelivered = finalPublicAnswerSource === "withhold_message";

  // hasDegradedPhases — prefer seed value (locked to delivery-time phase state)
  // Fall back to audit log read ONLY for legacy sessions where no seeds were provided.
  let hasDegradedPhases = false;
  if (typeof seed.hasDegradedPhases === "boolean") {
    hasDegradedPhases = seed.hasDegradedPhases;
    console.log(`[TERMINAL-TRUTH] Session ${sessionId}: Using seeded hasDegradedPhases=${hasDegradedPhases} (delivery-time lock)`);
  } else {
    try {
      const auditLogs = await storage.getAuditLogs(sessionId);
      hasDegradedPhases = auditLogs.some(l => l.action === "phase_skipped" && (l.details as Record<string, unknown>)?.outcome === "required_phase_skipped_trust_degraded");
      // Also check the phase-controller's direct audit log entry format
      if (!hasDegradedPhases) {
        hasDegradedPhases = auditLogs.some(l => {
          const d = l.details as Record<string, unknown> | null;
          return d?.outcome === "required_phase_skipped_trust_degraded" || d?.skipOutcome === "required_phase_skipped_trust_degraded";
        });
      }
      // Task #753: required-enforcement phase degradations also count as
      // "degraded phases" for terminal-class purposes. A run that took a
      // fail-open at any required layer cannot be HEALTHY_COMPLETED.
      if (!hasDegradedPhases) {
        try {
          const tracker = await import("./phase-degradation-tracker");
          if (tracker.hasRequiredPhaseDegradation(ai as unknown as Record<string, unknown>)) {
            hasDegradedPhases = true;
            console.log(`[TERMINAL-TRUTH] Session ${sessionId}: hasDegradedPhases=true (from phaseDegradations[])`);
          }
        } catch (e) {
          console.warn(`[TERMINAL-TRUTH] phase-degradation-tracker import failed:`, e instanceof Error ? e.message : String(e));
        }
      }
    } catch (auditErr) {
      console.warn(`[TERMINAL-TRUTH] Session ${sessionId}: audit log read failed for degraded phase check:`, auditErr);
    }
  }

  // initialDeliveryAttemptAt — prefer seed value (in-memory delivery timestamp)
  const deliveredAtFromDB = (ai.deliveredAt as number) || null;
  const deliveredAt = seed.deliveredAt ?? deliveredAtFromDB;
  const initialDeliveryAttemptAt = deliveredAt || null;
  const initialDeliveryStatus = options.initialDeliveryStatus || (deliveredAt ? "sent" : "unknown");

  // 9. Compute terminalClass
  const { terminalClass: _computedTerminalClass, forbiddenViolation } = computeTerminalClass({
    deliveryState,
    checkpointPassed,
    finalPublicAnswerExists,
    completionTruthPassed,
    completionTruthVerdict: completionTruthVerdict || null,
    integrityScore,
    isFallbackDelivered,
    hasDegradedPhases,
    qualityGatePassed,
    advisoryWarnings,
    finalPublicAnswerSource,
  });
  // Task #672: If adaptiveIntelligence already carries a hard-withhold terminal class
  // (persisted by the phase gate or integrity gate at runtime), honor it directly.
  // computeTerminalClass returns WITHHELD_OR_REJECTED for these sessions, which is
  // technically correct but loses the specific FAILED_PHASE_GATE/FAILED_INTEGRITY_GATE
  // diagnostic class needed by the canonical snapshot contract.
  const persistedAiTerminalClass = ai.terminalClass as string | null | undefined;
  const terminalClass: TerminalClass = (
    persistedAiTerminalClass === TerminalClass.FAILED_PHASE_GATE ||
    persistedAiTerminalClass === TerminalClass.FAILED_INTEGRITY_GATE
  )
    ? persistedAiTerminalClass as TerminalClass
    : _computedTerminalClass;

  // 10. benchmarkEligible
  const benchmarkEligible = computeBenchmarkEligible(terminalClass, isFallbackDelivered, advisoryWarnings, completionTruthPassed);

  // 11. Pre-compute certificationStatus and releaseStatus so consumers never re-derive them
  const certificationStatus: "certified" | "uncertified" =
    terminalClass === TerminalClass.HEALTHY_COMPLETED ? "certified" : "uncertified";

  const isDeliveryFailure =
    deliveryState === "failed_structural" ||
    deliveryState === "missing" ||
    deliveryState === "withheld" ||
    deliveryState === "partial" ||
    integrityState === "fail";
  const releaseStatus: "released" | "advisory_only" | "withheld" =
    isDeliveryFailure ? "withheld" :
    qualityGateState === "fail" ? "advisory_only" :
    "released";

  const timestamp = Date.now();
  const snapshotId = generateSnapshotId(sessionId, timestamp);

  // ── Task #672: Populate hard-withhold fields via shared getHardWithholdState ──
  // Single-source-of-truth: call the shared utility so snapshot derivation never
  // diverges from the resolver/route derivation. The persisted terminalClass is kept
  // as a secondary authoritative override so legacy/persisted gate results are honored.
  const snapshotOutputStatus = (ai.outputStatus as string | null | undefined) ?? null;
  const snapshotPassedPhaseCount = (ai.passedPhaseCount as number | null | undefined) ?? null;
  const snapshotTotalRoutePhases = (ai.totalRoutePhases as number | null | undefined) ?? null;
  const hardWithholdGateState = getHardWithholdState({
    passedPhaseCount: snapshotPassedPhaseCount ?? 0,
    totalRoutePhases: snapshotTotalRoutePhases ?? 0,
    integrityScore,
  });
  const snapshotIsHardWithheld = !!(
    hardWithholdGateState.isHardWithheld
    || terminalClass === TerminalClass.FAILED_PHASE_GATE
    || terminalClass === TerminalClass.FAILED_INTEGRITY_GATE
    || ai.isHardWithheld
    || snapshotOutputStatus === "withheld"
  );
  const derivedReasonCode = hardWithholdGateState.isHardWithheld
    ? hardWithholdGateState.reasonCode
    : (terminalClass === TerminalClass.FAILED_PHASE_GATE ? "phase_completion_below_threshold"
      : terminalClass === TerminalClass.FAILED_INTEGRITY_GATE ? "integrity_below_threshold"
      : null);
  const snapshotWithholdReasonCode = snapshotIsHardWithheld
    ? ((ai.withholdReasonCode as string | null | undefined) ?? derivedReasonCode)
    : null;
  const snapshotWithholdReasonDetail = snapshotIsHardWithheld
    ? ((ai.withholdReasonDetail as string | null | undefined) ?? null)
    : null;
  const snapshotPhaseCompletionRatio = (ai.phaseCompletionRatio as number | null | undefined) ?? null;

  const candidate: TerminalTruthSnapshot = {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    snapshotId,
    sessionId,
    timestamp,
    deliveryState: deliveryState as TerminalTruthSnapshot["deliveryState"],
    finalPublicAnswerExists,
    synthesizedOutputExists,
    checkpointPassed,
    completionTruthPassed,
    terminalWarnings,
    advisoryWarnings,
    integrityState,
    qualityGateState,
    integrityScore,
    isFallbackDelivered,
    terminalClass,
    benchmarkEligible,
    certificationStatus,
    releaseStatus,
    finalPublicAnswerSource,
    hasDegradedPhases,
    initialDeliveryAttemptAt,
    initialDeliveryStatus,
    forbiddenStateViolation: forbiddenViolation,
    isHardWithheld: snapshotIsHardWithheld,
    withholdReasonCode: snapshotWithholdReasonCode,
    withholdReasonDetail: snapshotWithholdReasonDetail,
    phaseCompletionRatio: snapshotPhaseCompletionRatio,
    passedPhaseCount: snapshotPassedPhaseCount,
    totalRoutePhases: snapshotTotalRoutePhases,
    outputStatus: snapshotOutputStatus,
  };

  return candidate;
}

// ── Fallback snapshot for error paths ───────────────────────────────────────

function createFallbackSnapshot(sessionId: number, reason: string): TerminalTruthSnapshot {
  const timestamp = Date.now();
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    snapshotId: generateSnapshotId(sessionId, timestamp),
    sessionId,
    timestamp,
    deliveryState: null,
    finalPublicAnswerExists: false,
    synthesizedOutputExists: false,
    checkpointPassed: false,
    completionTruthPassed: null,
    terminalWarnings: [reason],
    advisoryWarnings: [],
    integrityState: "fail",
    qualityGateState: "fail",
    integrityScore: 0,
    isFallbackDelivered: false,
    terminalClass: TerminalClass.DELIVERED_BUT_INCONSISTENT,
    benchmarkEligible: false,
    certificationStatus: "uncertified",
    releaseStatus: "withheld",
    finalPublicAnswerSource: null,
    hasDegradedPhases: false,
    initialDeliveryAttemptAt: null,
    initialDeliveryStatus: "unknown",
    forbiddenStateViolation: `Snapshot creation error: ${reason}`,
  };
}

// ── Task #2226: locked session receipt ──────────────────────────────────────
// One immutable row per session written alongside the terminal truth snapshot.
// Records the observable guarantees that were actually produced by runtime work
// (label, confidence, actual model/provider, phase reuse, document reachability,
// truncation, recovery provenance, proof anchor) so a downstream reader can prove
// them WITHOUT recomputing or synthesizing. Never throws — a receipt failure must
// not break finalization. Write-once is enforced by UNIQUE(session_id) +
// onConflictDoNothing, so every branch below can safely attempt the write.

function _rcRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}
function _rcStr(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}
function _rcNum(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function _rcBool(v: unknown): boolean | null {
  return typeof v === "boolean" ? v : null;
}

export async function writeSessionReceipt(
  sessionId: number,
  snapshot: TerminalTruthSnapshot | null,
): Promise<void> {
  try {
    const session = await storage.getSession(sessionId);
    if (session === undefined) {
      console.warn(`[SESSION-RECEIPT] Session ${sessionId}: session row not found — skipping receipt`);
      return;
    }
    const allRows = await storage.getPhaseExecutions(sessionId);
    const auditLogs = await storage.getAuditLogs(sessionId);
    // Deterministic order for "most recent" scans regardless of storage ordering.
    const orderedLogs = [...auditLogs].sort((a, b) => a.id - b.id);

    // ── Confidence / posture (from truthIntegrityMetadata) ──
    const ai = _rcRecord(session.adaptiveIntelligence);
    const tim = ai ? _rcRecord(ai.truthIntegrityMetadata) : null;
    const confidenceTier = tim ? _rcStr(tim.confidence) : null;
    const coherenceScore = tim ? _rcNum(tim.coherenceScore) : null;
    const confidencePosture = tim ? _rcStr(tim.posture) : null;
    const confidenceChangedOutcome = tim ? _rcBool(tim.confidenceAdjusted) : null;
    const withholdReasonCode =
      (tim ? _rcStr(tim.withholdReasonCode) : null) ?? _rcStr(snapshot?.withholdReasonCode) ?? null;

    // Null-safe snapshot field extraction (snapshot may be null for advisory-recovery sessions).
    const _integrityState = snapshot?.integrityState ?? "unknown";
    const _qualityGateState = snapshot?.qualityGateState ?? "unknown";
    const _checkpointPassed = snapshot?.checkpointPassed ?? false;
    const _deliveryState = snapshot?.deliveryState ?? null;
    const _terminalClass = snapshot?.terminalClass ?? null;
    const _benchmarkEligible = snapshot?.benchmarkEligible ?? null;
    const _releaseStatus = snapshot?.releaseStatus ?? null;
    const _certificationStatus = snapshot?.certificationStatus ?? null;
    const _completionTruthPassed = snapshot?.completionTruthPassed ?? null;
    const _forbiddenStateViolation = snapshot?.forbiddenStateViolation ?? null;
    const _terminalWarnings = snapshot?.terminalWarnings ?? [];
    const _advisoryWarnings = snapshot?.advisoryWarnings ?? [];

    // ── Truncation (from synthesis telemetry) ──
    const synthTelemetry = ai ? _rcRecord(ai.synthesisTelemetry) : null;
    const wasTruncated = synthTelemetry ? _rcBool(synthTelemetry.overexpansionTriggered) : null;

    // ── Per-phase model/provider map from successful phase audit rows ──
    // Only "phase_passed" rows attest the model/provider that actually produced
    // a passing phase output. Other audit actions (baseline probes, validator
    // rows, recovery/quality events) can also carry details.model/provider, and
    // locking one of those as the answer producer would misattribute the runtime
    // cause — a North Star P1/P2 violation. Filter strictly to phase_passed.
    const phaseModelMap = new Map<string, { model: string | null; provider: string | null }>();
    for (const log of orderedLogs) {
      if (log.action !== "phase_passed") continue;
      const d = log.details;
      if (d && _rcStr(d.phaseId) && _rcStr(d.model)) {
        phaseModelMap.set(d.phaseId as string, { model: _rcStr(d.model), provider: _rcStr(d.provider) });
      }
    }

    // ── Actual model/provider that produced the answer (after any failover) ──
    // The last phase to pass is the answer-producing (synthesis) phase, and its
    // phase_passed details.model is the post-failover model actually used. Scan
    // backward but only over phase_passed rows so a later non-phase audit row
    // carrying a model can never be locked as the answer producer.
    let actualModel: string | null = null;
    let actualProvider: string | null = null;
    let modelProviderSource: SessionReceiptDetail["modelProvider"]["source"] = "unknown";
    for (let i = orderedLogs.length - 1; i >= 0; i--) {
      if (orderedLogs[i].action !== "phase_passed") continue;
      const d = orderedLogs[i].details;
      const m = d ? _rcStr(d.model) : null;
      if (m) {
        actualModel = m;
        actualProvider = d ? _rcStr(d.provider) : null;
        modelProviderSource = "audit_success";
        break;
      }
    }
    if (actualModel === null) {
      const withProvider = [...allRows].sort((a, b) => b.id - a.id).find(r => _rcStr(r.providerUsed));
      if (withProvider) {
        actualProvider = _rcStr(withProvider.providerUsed);
        modelProviderSource = "phase_execution_fallback";
      } else if (_rcStr(session.provider)) {
        actualProvider = _rcStr(session.provider);
        modelProviderSource = "session_provider_fallback";
      }
    }

    // ── Document ingestion reachability ──
    const documentIngestion: SessionReceiptDetail["documentIngestion"] = [];
    let sumChunks = 0;
    let sumTotal = 0;
    let anyDocFailed = false;
    let anyDoc = false;
    for (const log of orderedLogs) {
      if (log.eventCategory !== "ATTACHMENT_INGESTION") continue;
      anyDoc = true;
      const d = log.details;
      const chunkCount = d ? _rcNum(d.chunkCount) : null;
      const totalIfUnlimited = d ? _rcNum(d.totalChunksIfUnlimited) : null;
      const wasTrunc = d ? _rcBool(d.wasTruncated) : null;
      const failed =
        (typeof log.action === "string" && log.action.toLowerCase().includes("fail")) ||
        (d ? _rcStr(d.error) !== null : false) ||
        chunkCount === 0;
      if (failed) anyDocFailed = true;
      if (chunkCount !== null) sumChunks += chunkCount;
      if (totalIfUnlimited !== null) sumTotal += totalIfUnlimited;
      documentIngestion.push({ chunkCount, totalChunksIfUnlimited: totalIfUnlimited, wasTruncated: wasTrunc, failed });
    }
    const documentReachableRatio = anyDoc
      ? (sumTotal > 0 ? Math.min(1, sumChunks / sumTotal) : (sumChunks > 0 ? 1 : null))
      : null;
    const chunkingFailed = anyDoc ? anyDocFailed : null;

    // ── Recovery provenance ──
    let recovered = false;
    let recoveredBy: string | null = null;
    for (const log of orderedLogs) {
      if (typeof log.action === "string" && log.action.includes("finalization_rescue_completed")) {
        recovered = true;
        recoveredBy = (log.details ? _rcStr(log.details.source) : null) ?? "finalization_rescue";
        break;
      }
    }

    // ── Proof anchor (from stored step hashes — never synthesized) ──
    const proofBearing = allRows
      .filter(r => typeof r.stepHash === "string" && r.stepHash.length > 0)
      .sort((a, b) => a.id - b.id);
    const proofRootHash = proofBearing.length > 0 ? proofBearing[proofBearing.length - 1].stepHash : null;
    const proofVersion = proofBearing.length > 0 ? (proofBearing[proofBearing.length - 1].proofVersion ?? null) : null;

    // ── Quality/safety checks with the action taken on each ──
    const qualityChecks: SessionReceiptDetail["qualityChecks"] = [
      {
        name: "integrity_gate",
        status: _integrityState === "pass" ? "pass" : _integrityState === "degraded" ? "degraded" : "fail",
        action: _integrityState === "pass" ? null : `terminalClass=${_terminalClass}; benchmarkEligible=${_benchmarkEligible}`,
      },
      {
        name: "quality_gate",
        status: _qualityGateState === "pass" ? "pass" : _qualityGateState === "provisional" ? "provisional" : "fail",
        action: _qualityGateState === "pass" ? null : `releaseStatus=${_releaseStatus}`,
      },
      {
        name: "finalization_checkpoint",
        status: _checkpointPassed ? "pass" : "fail",
        action: _checkpointPassed ? null : `deliveryState=${_deliveryState ?? "null"}`,
      },
    ];
    if (_completionTruthPassed !== null) {
      qualityChecks.push({
        name: "certificate_completion_truth",
        status: _completionTruthPassed ? "pass" : "fail",
        action: _completionTruthPassed ? null : `certificationStatus=${_certificationStatus}`,
      });
    }
    if (_forbiddenStateViolation) {
      qualityChecks.push({ name: "forbidden_state_check", status: "fail", action: `violation=${_forbiddenStateViolation}` });
    }

    // ── Per-phase reuse/provenance ──
    const perPhase: SessionReceiptDetail["perPhase"] = allRows.map(r => {
      const mode = r.executionMode ?? null;
      const reused = mode === null
        ? null
        : (mode.toLowerCase().includes("reuse") || mode.toLowerCase().includes("cache"));
      const mp = phaseModelMap.get(r.phaseId) ?? null;
      return {
        phaseId: r.phaseId,
        status: r.status,
        executionMode: mode,
        reused,
        providerUsed: r.providerUsed ?? null,
        model: mp ? mp.model : null,
        provider: mp ? mp.provider : (r.providerUsed ?? null),
        proofVersion: r.proofVersion ?? null,
        hasStepHash: typeof r.stepHash === "string" && r.stepHash.length > 0,
        hasInputHash: typeof r.phaseInputHash === "string" && r.phaseInputHash.length > 0,
        hasOutputHash: typeof r.phaseOutputHash === "string" && r.phaseOutputHash.length > 0,
      };
    });

    const notes: string[] = [];
    // FIX-005: Explicit not-applicable reason when confidenceTier is null.
    // A null confidence_tier is valid for advisory, withheld, and failed sessions
    // where truthIntegrityMetadata was never written (no TIM = no measurement).
    // The explicit reason distinguishes "not measured" from "measured as null"
    // so downstream readers do not have to re-derive the cause from first principles.
    const confidenceNotApplicableReason: string | null =
      confidenceTier === null ? "no_truth_integrity_metadata" : null;
    if (confidenceTier === null && coherenceScore === null) notes.push("no truthIntegrityMetadata persisted for this session");
    if (confidenceNotApplicableReason !== null) notes.push(`confidence_tier_not_applicable_reason: ${confidenceNotApplicableReason}`);
    if (proofRootHash === null) notes.push("no proof-bearing phase executions (no stored step hashes)");
    if (!anyDoc) notes.push("no document ingestion events (no attachment processed)");

    const detail: SessionReceiptDetail = {
      qualityChecks,
      perPhase,
      warnings: [..._terminalWarnings, ..._advisoryWarnings],
      documentIngestion,
      modelProvider: { model: actualModel, provider: actualProvider, source: modelProviderSource },
      notes,
    };

    await db
      .insert(sessionReceipts)
      .values({
        sessionId,
        publicationState: _rcStr(session.publicationState),
        terminalClass: _terminalClass,
        deliveryState: _deliveryState,
        confidenceTier,
        coherenceScore,
        confidencePosture,
        confidenceChangedOutcome,
        withholdReasonCode,
        actualModel,
        actualProvider,
        modelProviderSource,
        wasTruncated,
        documentReachableRatio,
        chunkingFailed,
        recovered,
        recoveredBy,
        proofRootHash,
        proofVersion,
        detail,
      })
      .onConflictDoNothing({ target: sessionReceipts.sessionId });
  } catch (receiptErr) {
    const msg = receiptErr instanceof Error ? receiptErr.message : String(receiptErr);
    console.error(`[SESSION-RECEIPT] Session ${sessionId}: receipt write failed (non-fatal): ${msg}`);
    await storage.createAuditLog({
      sessionId,
      action: "session_receipt_write_failed",
      eventCategory: "PUBLICATION_LIFECYCLE",
      details: { reason: msg },
    }).catch((auditErr: unknown) => {
      console.error(`[SESSION-RECEIPT] Session ${sessionId}: could not record receipt failure audit event:`, auditErr instanceof Error ? auditErr.message : String(auditErr));
    });
  }
}

// ── Main entry point: createTerminalTruthSnapshot ───────────────────────────

/**
 * Creates, validates, freezes, and persists the terminalTruthSnapshot for a session.
 *
 * Rules:
 *   - Idempotent: if snapshot already exists, returns existing snapshot without modification
 *   - Pre-freeze validation: throws if any required field is missing or mistyped
 *   - Object.freeze: any mutation attempt throws TERMINAL_TRUTH_IMMUTATION_VIOLATION
 *   - snapshotStatus = "created" is written after successful persistence
 *   - On failure: writes DELIVERED_BUT_INCONSISTENT state to DB, never leaves session in unknown state
 *
 * @param sessionId - the session to finalize
 * @param options.initialDeliveryStatus - how the initial delivery attempt went
 * @param options.seedValues - pinned finalization values to use instead of re-reading from DB
 */
export async function createTerminalTruthSnapshot(
  sessionId: number,
  options: {
    initialDeliveryStatus?: "sent" | "websocket_dropped" | "api_timeout" | "unknown";
    /** Pinned seed values from the finalization context to eliminate DB re-read drift */
    seedValues?: TerminalTruthSnapshotSeedValues;
  } = {},
): Promise<TerminalTruthSnapshot> {
  // ── Idempotency guard ────────────────────────────────────────────────────
  const existing = await storage.getTerminalTruthSnapshot(sessionId);
  if (existing !== null) {
    console.log(`[TERMINAL-TRUTH] Session ${sessionId}: Snapshot already exists (idempotency guard) — returning existing snapshot`);
    // Wrap DB-deserialized snapshot in deep-freeze + Proxy to enforce immutability on read path
    const existingFrozen = deepFreeze(structuredClone(deserializeStoredSnapshot(existing)));
    await writeSessionReceipt(sessionId, existingFrozen);
    return proxySnapshot(existingFrozen, sessionId);
  }

  let candidate: TerminalTruthSnapshot | null = null;
  let buildError: string | null = null;

  try {
    // ── Build snapshot from session data ──────────────────────────────────
    const result = await buildTerminalTruthSnapshot(sessionId, options);

    if ("error" in result) {
      buildError = result.reason;
      candidate = result.fallbackSnapshot;
    } else {
      candidate = result;
    }

    // ── Pre-freeze field validation (FAIL-FAST — throws on any invalid field) ──
    const validation = validateSnapshotFields(candidate);
    if (!validation.valid) {
      const violationMsg = [
        ...validation.missingFields.map(f => `missing: ${f}`),
        ...validation.typeErrors,
      ].join("; ");
      // Throw — outer catch handles fallback and writes DELIVERED_BUT_INCONSISTENT to DB
      throw new Error(`Pre-freeze validation failed: ${violationMsg}`);
    }

    // ── Forbidden state combination check (hard error — not silent reclassification) ──
    // ForbiddenStateError is thrown so the catch block handles it with explicit persistence
    // and snapshotStatus="failed". This is NOT a silent inline reclassification.
    const forbidden = detectForbiddenStateCombinations(candidate);
    if (forbidden.hasForbiddenCombination) {
      throw new ForbiddenStateError(forbidden.violationCode!, forbidden.description!, candidate);
    }

    // ── Freeze the snapshot — Proxy intercepts mutation and throws ─────────────
    // createImmutableSnapshot: structuredClone + Object.freeze + Proxy(set→TerminalTruthImmutationViolation)
    const frozen = createImmutableSnapshot(candidate, sessionId);

    // ── Persist snapshot — atomic conditional write (only if no snapshot exists) ─
    const written = await storage.persistTerminalTruthSnapshotAtomic(
      sessionId,
      serializeSnapshot(frozen),
    );
    if (!written) {
      // Another process wrote the snapshot first — this is a concurrent-write race.
      // Return the already-persisted snapshot (idempotency guarantee).
      console.warn(`[TERMINAL-TRUTH] Session ${sessionId}: Concurrent write race — another writer persisted snapshot first. Fetching persisted snapshot.`);
      const persisted = await storage.getTerminalTruthSnapshot(sessionId);
      if (persisted !== null) {
        // Wrap DB-deserialized snapshot in deep-freeze + Proxy to enforce immutability on read path
        const persistedFrozen = deepFreeze(structuredClone(deserializeStoredSnapshot(persisted)));
        await writeSessionReceipt(sessionId, persistedFrozen);
        return proxySnapshot(persistedFrozen, sessionId);
      }
      // If we still can't read it, fall through to error path
      throw new Error("Concurrent write race: snapshot not readable after atomic write conflict");
    }

    // ── Task #650/Task #20: Push notification — minimal payload only ──────────
    try {
      snapshotEvents.emitCreated(sessionId, frozen);
    } catch (evtErr) {
      console.warn(`[TERMINAL-TRUTH] Session ${sessionId}: Snapshot event emission failed (non-fatal):`, evtErr);
    }

    console.log(`[TERMINAL-SNAPSHOT-CREATED] sessionId=${sessionId} terminalClass=${frozen.terminalClass} benchmarkEligible=${frozen.benchmarkEligible} isFallbackDelivered=${frozen.isFallbackDelivered} hasDegradedPhases=${frozen.hasDegradedPhases} integrityScore=${frozen.integrityScore} timestamp=${frozen.timestamp} snapshotId=${frozen.snapshotId}`);

    await writeSessionReceipt(sessionId, frozen);

    return frozen;

  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);

    // ── Hard-error path A: Forbidden state combination ─────────────────────
    // ForbiddenStateError carries the full candidate so we can produce a real
    // DELIVERED_BUT_INCONSISTENT snapshot rather than the minimal fallback.
    // This is the audit-visible, non-silent path for contradiction violations.
    if (err instanceof ForbiddenStateError) {
      console.error(`[TERMINAL-TRUTH-HARD-FAILURE] sessionId=${sessionId} FORBIDDEN_STATE_DETECTED violationCode=${err.violationCode} reason="${err.message}"`);
      const inconsistentCandidate: TerminalTruthSnapshot = {
        ...err.candidate,
        terminalClass: TerminalClass.DELIVERED_BUT_INCONSISTENT,
        benchmarkEligible: false,
        forbiddenStateViolation: err.message,
      };
      const inconsistentFrozen = createImmutableSnapshot(inconsistentCandidate, sessionId);
      const written = await storage.persistTerminalTruthSnapshotAtomic(sessionId, serializeSnapshot(inconsistentFrozen))
        .catch((persistForbidErr: unknown) => {
          console.error(`[TERMINAL-TRUTH] Session ${sessionId}: Could not persist forbidden-state snapshot:`, persistForbidErr instanceof Error ? persistForbidErr.message : String(persistForbidErr));
          return false;
        });
      await storage.updateSnapshotStatus(sessionId, "failed")
        .catch((statusErr: unknown) => {
          console.error(`[TERMINAL-TRUTH] Session ${sessionId}: Could not write snapshotStatus=failed after forbidden state:`, statusErr instanceof Error ? statusErr.message : String(statusErr));
        });
      if (!written) {
        const persisted = await storage.getTerminalTruthSnapshot(sessionId)
          .catch((readErr: unknown) => {
            console.error(`[TERMINAL-TRUTH] Session ${sessionId}: Could not read snapshot after forbidden-state write:`, readErr instanceof Error ? readErr.message : String(readErr));
            return null;
          });
        if (persisted !== null) {
          const forbiddenPersistedFrozen = deepFreeze(structuredClone(deserializeStoredSnapshot(persisted)));
          await writeSessionReceipt(sessionId, forbiddenPersistedFrozen);
          return proxySnapshot(forbiddenPersistedFrozen, sessionId);
        }
      }
      await writeSessionReceipt(sessionId, inconsistentFrozen);
      return inconsistentFrozen;
    }

    // ── Hard-error path B: General snapshot creation failure ──────────────
    // Covers pre-freeze validation failures, DB write failures, etc.
    console.error(`[TERMINAL-TRUTH-HARD-FAILURE] sessionId=${sessionId} SNAPSHOT_CREATION_FAILED reason="${errMsg}"`);

    // Force DELIVERED_BUT_INCONSISTENT so the session is in a known, recoverable state
    // Write snapshotStatus="failed" explicitly so the recovery path knows the snapshot was not created
    await Promise.all([
      storage.updateSessionAdaptiveIntelligence(sessionId, {
        terminalClass: TerminalClass.DELIVERED_BUT_INCONSISTENT,
        terminalTruthSnapshotCreationFailed: true,
        terminalTruthSnapshotFailureReason: errMsg,
        benchmarkEligible: false,
      }).catch(writeErr => {
        console.error(`[TERMINAL-TRUTH] Session ${sessionId}: CRITICAL — could not write DELIVERED_BUT_INCONSISTENT fallback: ${writeErr}`);
      }),
      storage.updateSnapshotStatus(sessionId, "failed").catch(statusErr => {
        console.error(`[TERMINAL-TRUTH] Session ${sessionId}: CRITICAL — could not write snapshotStatus=failed: ${statusErr}`);
      }),
    ]);

    // Return a deep-frozen + Proxy-wrapped fallback snapshot so consumers don't crash
    const fallback = createFallbackSnapshot(sessionId, errMsg);
    const fallbackFrozen = deepFreeze(structuredClone(fallback));
    await writeSessionReceipt(sessionId, fallbackFrozen);
    return proxySnapshot(fallbackFrozen, sessionId);
  }
}

// ── Truth drift detector ─────────────────────────────────────────────────────
// Compares a computed report state against the persisted snapshot.
// Transition-period diagnostic. Removal criterion: 0 drift events across 500 consecutive sessions.

export interface TruthDriftResult {
  driftDetected: boolean;
  diffs: Array<{ field: string; snapshotValue: unknown; computedValue: unknown }>;
}

export function detectTruthDrift(
  snapshot: TerminalTruthSnapshot,
  computedFields: {
    deliveryState?: string | null;
    integrityState?: "pass" | "degraded" | "fail";
    qualityGateState?: "pass" | "provisional" | "fail";
    terminalClass?: TerminalClass;
    benchmarkEligible?: boolean;
  },
  sessionId: number,
): TruthDriftResult {
  const diffs: TruthDriftResult["diffs"] = [];

  const checks: Array<[keyof typeof computedFields, unknown]> = [
    ["deliveryState", snapshot.deliveryState],
    ["integrityState", snapshot.integrityState],
    ["qualityGateState", snapshot.qualityGateState],
    ["terminalClass", snapshot.terminalClass],
    ["benchmarkEligible", snapshot.benchmarkEligible],
  ];

  for (const [field, snapshotValue] of checks) {
    const computedValue = computedFields[field];
    if (computedValue !== undefined && computedValue !== snapshotValue) {
      diffs.push({ field, snapshotValue, computedValue });
    }
  }

  if (diffs.length > 0) {
    console.warn(
      `[TRUTH-DRIFT-DETECTED] sessionId=${sessionId} snapshotId=${snapshot.snapshotId} diffs=${JSON.stringify(diffs)}`,
    );
  }

  return { driftDetected: diffs.length > 0, diffs };
}
