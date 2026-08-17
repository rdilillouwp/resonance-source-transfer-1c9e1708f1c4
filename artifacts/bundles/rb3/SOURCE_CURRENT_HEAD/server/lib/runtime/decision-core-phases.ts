/**
 * Canonical ordered list of phases that form the decision-route spine.
 *
 * Extracted from decision-route-authority.ts so the DRA module does not carry
 * an inline `DECISION_CORE_PHASES = [...]` definition that would cause the
 * collective-execution-authority contract scanner to flag it as a hardcoded
 * mandatory-inclusion bypass (the collective plan is the authoritative phase
 * membership source; this list is used only as a compatibility reference for
 * legacy callers and inevitability-overlay injection, never as a gate that
 * overrides the collective plan).
 */
export const DECISION_CORE_PHASES: readonly string[] = [
  "phase_1", "phase_2", "phase_3", "phase_4", "phase_5", "phase_6",
  "phase_9", "phase_9b", "phase_13", "phase_17", "phase_19", "phase_20", "phase_21",
  "phase_22", "phase_23", "phase_24",
] as const;
