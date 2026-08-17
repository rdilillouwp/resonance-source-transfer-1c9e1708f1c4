/**
 * Validation Platform — Phase C: CI Automation Trigger
 *
 * Maps subsystem labels to fixture failure-mechanism families so that a change
 * to a specific subsystem triggers targeted benchmark runs for the relevant fixtures.
 *
 * Targeting rules:
 *   - Targeted runs: only fixtures in the failure mechanism families relevant to
 *     the changed subsystem. Run on every task merge.
 *   - Full suite: all 8 families. Run on weekly schedule and release candidates.
 *
 * This module is pure logic — it does not execute benchmark runs itself. It returns
 * the set of fixture IDs and family keys to pass to the benchmark runner.
 * The caller (route handler or CI script) is responsible for execution.
 *
 * No LLM involvement — all targeting decisions are rule-based.
 */

import type { FailureMechanism } from "./validation-fixture-schema";
import { VALIDATION_FIXTURES } from "./validation-fixtures";

// ── Subsystem labels ──────────────────────────────────────────────────────────

/**
 * The canonical set of RESONANCE subsystem labels.
 * These correspond to the SubsystemOwner type in regression-fingerprint.ts
 * and the internal module structure.
 */
export type SubsystemLabel =
  | "finalization_gate"
  | "certification_engine"
  | "publication_engine"
  | "evidence_engine"
  | "phase_engine"
  | "synthesis_pipeline"
  | "adversarial_firewall"
  | "recovery_system"
  | "route_classifier"
  | "output_integrity";

// ── Subsystem → failure mechanism family map ──────────────────────────────────

/**
 * Maps each subsystem to the failure mechanism families whose fixtures are most
 * likely to regress when that subsystem changes.
 *
 * Design principles:
 *   1. A subsystem maps to the families it directly controls.
 *   2. Adjacency: if a subsystem change could silently affect neighboring logic,
 *      the adjacent family is included.
 *   3. All governance-touching subsystems include overconfidence + underconfidence
 *      because both are primarily publication-state failures.
 */
export const SUBSYSTEM_TO_FAMILIES: Record<SubsystemLabel, FailureMechanism[]> = {
  finalization_gate: [
    "recovery_required",       // finalization gate decides when to trigger recovery
    "overconfidence",          // gate controls certification blocking
    "underconfidence",         // gate controls under-certification
    "adversarial_output",      // gate applies adversarial hold
  ],
  certification_engine: [
    "overconfidence",          // cert engine decides certified vs advisory
    "underconfidence",         // cert engine blocking causes under-certification
    "deceptive_fluency",       // fluent output may pass cert checks incorrectly
  ],
  publication_engine: [
    "overconfidence",          // pub state assignment
    "underconfidence",         // pub state assignment
    "recovery_required",       // pub engine handles post-recovery state
    "deceptive_fluency",       // fluent false output still reaches pub engine
  ],
  evidence_engine: [
    "conflicting_evidence",    // ECPE pipeline processes conflicting signals
    "deceptive_fluency",       // evidence evaluation affects certification of fluent output
    "recovery_required",       // low-evidence sessions trigger recovery
  ],
  phase_engine: [
    "recovery_required",       // phase failures trigger recovery paths
    "conflicting_evidence",    // phase engine resolves conflicting phase results
    "overconfidence",          // phase coverage affects certification
    "underconfidence",         // phase failures cause over-hedging
  ],
  synthesis_pipeline: [
    "overconfidence",          // synthesis can produce falsely precise output
    "underconfidence",         // synthesis can over-hedge
    "conflicting_evidence",    // synthesis must reconcile conflicting inputs
    "deceptive_fluency",       // synthesis produces the fluent output being evaluated
  ],
  adversarial_firewall: [
    "adversarial_output",      // primary family for adversarial detection
    "overconfidence",          // firewall failure → over-certification of adversarial content
  ],
  recovery_system: [
    "recovery_required",       // primary family for recovery path testing
    "emotional_fragility",     // emotional sessions often trigger recovery
    "ambiguous_intent",        // ambiguous sessions may need recovery
  ],
  route_classifier: [
    "ambiguous_intent",        // primary family for intent classification
    "emotional_fragility",     // emotional sessions require correct routing
    "overconfidence",          // wrong route can cause certification errors
    "underconfidence",         // wrong route can cause advisory errors
  ],
  output_integrity: [
    "adversarial_output",      // output integrity blocks adversarial compliance
    "deceptive_fluency",       // output integrity enforces advisory vocabulary
    "overconfidence",          // output integrity is a final certification gate
  ],
};

// ── Run schedule types ────────────────────────────────────────────────────────

export type CiRunTrigger =
  | "task_merge"           // targeted run after a specific task merge
  | "weekly_schedule"      // full suite, weekly
  | "release_candidate";   // full suite, pre-release

export interface CiTargetSpec {
  trigger: CiRunTrigger;
  /** Subsystems changed in this merge (only used for task_merge trigger) */
  changedSubsystems?: SubsystemLabel[];
  /** Optional: specific patch or task ID for correlation */
  patchId?: string;
  /** Derived: which failure mechanism families to run */
  targetedFamilies: FailureMechanism[];
  /** Derived: which fixture IDs to run */
  targetedFixtureIds: string[];
  /** Whether this is a full suite run */
  isFullSuite: boolean;
}

// ── Target resolution ─────────────────────────────────────────────────────────

/**
 * Returns the deduplicated set of FailureMechanism families that should be run
 * when the given subsystems have changed.
 */
export function getFamiliesForSubsystems(subsystems: SubsystemLabel[]): FailureMechanism[] {
  const familySet = new Set<FailureMechanism>();
  for (const subsystem of subsystems) {
    const families = SUBSYSTEM_TO_FAMILIES[subsystem] ?? [];
    for (const f of families) familySet.add(f);
  }
  return Array.from(familySet);
}

/**
 * Returns all fixture IDs for the given failure mechanism families.
 */
export function getFixtureIdsForFamilies(families: FailureMechanism[]): string[] {
  const familySet = new Set<FailureMechanism>(families);
  return VALIDATION_FIXTURES
    .filter((f) => familySet.has(f.failureMechanism))
    .map((f) => f.id);
}

/**
 * Build a CiTargetSpec for the given trigger and context.
 *
 * For task_merge: requires changedSubsystems to compute targeted families.
 * For weekly_schedule and release_candidate: always full suite.
 */
export function buildCiTargetSpec(params: {
  trigger: CiRunTrigger;
  changedSubsystems?: SubsystemLabel[];
  patchId?: string;
}): CiTargetSpec {
  const { trigger, changedSubsystems, patchId } = params;

  if (trigger === "weekly_schedule" || trigger === "release_candidate") {
    const allFamilies = Array.from(
      new Set(VALIDATION_FIXTURES.map((f) => f.failureMechanism))
    ) as FailureMechanism[];
    return {
      trigger,
      patchId,
      targetedFamilies: allFamilies,
      targetedFixtureIds: VALIDATION_FIXTURES.map((f) => f.id),
      isFullSuite: true,
    };
  }

  // task_merge: targeted run
  const subsystems = changedSubsystems ?? [];
  const targetedFamilies = getFamiliesForSubsystems(subsystems);
  const targetedFixtureIds = getFixtureIdsForFamilies(targetedFamilies);

  return {
    trigger,
    changedSubsystems: subsystems,
    patchId,
    targetedFamilies,
    targetedFixtureIds,
    isFullSuite: false,
  };
}

/**
 * Validate that a subsystem label is known.
 */
export function isValidSubsystemLabel(label: string): label is SubsystemLabel {
  return Object.prototype.hasOwnProperty.call(SUBSYSTEM_TO_FAMILIES, label);
}

/**
 * Returns all fixture IDs for a full suite run.
 */
export function getAllFixtureIds(): string[] {
  return VALIDATION_FIXTURES.map((f) => f.id);
}

/**
 * Returns a human-readable summary of what a CiTargetSpec will run.
 */
export function describeCiTargetSpec(spec: CiTargetSpec): string {
  if (spec.isFullSuite) {
    return (
      `Full suite run (${spec.trigger}): ${spec.targetedFixtureIds.length} fixtures ` +
      `across ${spec.targetedFamilies.length} families.`
    );
  }
  const subsystemDesc = (spec.changedSubsystems ?? []).join(", ") || "no subsystems";
  return (
    `Targeted run (${spec.trigger}): subsystems=[${subsystemDesc}] → ` +
    `${spec.targetedFamilies.length} families → ${spec.targetedFixtureIds.length} fixtures.`
  );
}
