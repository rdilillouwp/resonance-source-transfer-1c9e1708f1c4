/**
 * Task #672: Hard Withhold Enforcement — Shared Utility
 *
 * getHardWithholdState is the single source of truth for hard-withhold evaluation.
 * All layers (runtime, resolver, UI, export) must consume this utility exclusively.
 * No layer may invent its own withhold interpretation.
 *
 * Precedence (deterministic):
 *   FAILED_PHASE_GATE > FAILED_INTEGRITY_GATE > existing provisional/quality behaviors
 */

export const PHASE_COMPLETION_THRESHOLD = 0.70;
export const INTEGRITY_THRESHOLD = 50;

export type WithholdReasonCode =
  | "phase_completion_below_threshold"
  | "integrity_below_threshold";

export type HardWithholdTerminalClass =
  | "FAILED_PHASE_GATE"
  | "FAILED_INTEGRITY_GATE";

export interface HardWithholdState {
  isHardWithheld: boolean;
  terminalClass: HardWithholdTerminalClass | null;
  reasonCode: WithholdReasonCode | null;
  reasonDetail: string | null;
  phaseCompletionRatio: number;
  passedPhaseCount: number;
  totalRoutePhases: number;
  integrityScore: number;
}

export interface HardWithholdInput {
  passedPhaseCount: number;
  totalRoutePhases: number;
  integrityScore: number;
  outputStatus?: string | null;
  terminalClass?: string | null;
}

/**
 * Compute the hard withhold state for a session.
 * Precedence: FAILED_PHASE_GATE > FAILED_INTEGRITY_GATE.
 *
 * - phaseCompletionRatio < PHASE_COMPLETION_THRESHOLD (0.70) → FAILED_PHASE_GATE
 * - integrityScore < INTEGRITY_THRESHOLD (50) → FAILED_INTEGRITY_GATE
 *
 * If either gate is already persisted in the session (terminalClass or outputStatus),
 * that is respected and returned directly — avoids recomputing on already-failed sessions.
 */
export function getHardWithholdState(params: HardWithholdInput): HardWithholdState {
  const { passedPhaseCount, totalRoutePhases, integrityScore, outputStatus, terminalClass } = params;

  const phaseCompletionRatio = totalRoutePhases > 0
    ? passedPhaseCount / totalRoutePhases
    : 1;

  const base: Omit<HardWithholdState, "isHardWithheld" | "terminalClass" | "reasonCode" | "reasonDetail"> = {
    phaseCompletionRatio,
    passedPhaseCount,
    totalRoutePhases,
    integrityScore,
  };

  // Persisted gate class overrides: honor directly, no numeric recompute needed.
  if (terminalClass === "FAILED_PHASE_GATE") {
    return {
      ...base,
      isHardWithheld: true,
      terminalClass: "FAILED_PHASE_GATE",
      reasonCode: "phase_completion_below_threshold",
      reasonDetail: `Completed phases: ${passedPhaseCount} of ${totalRoutePhases} — Required minimum: ${Math.round(PHASE_COMPLETION_THRESHOLD * 100)}%`,
    };
  }

  if (terminalClass === "FAILED_INTEGRITY_GATE") {
    return {
      ...base,
      isHardWithheld: true,
      terminalClass: "FAILED_INTEGRITY_GATE",
      reasonCode: "integrity_below_threshold",
      reasonDetail: `Integrity score: ${integrityScore}/100 — Required minimum: ${INTEGRITY_THRESHOLD}/100`,
    };
  }

  // Numeric threshold checks (primary runtime enforcement path).
  if (phaseCompletionRatio < PHASE_COMPLETION_THRESHOLD && totalRoutePhases > 0) {
    return {
      ...base,
      isHardWithheld: true,
      terminalClass: "FAILED_PHASE_GATE",
      reasonCode: "phase_completion_below_threshold",
      reasonDetail: `Completed phases: ${passedPhaseCount} of ${totalRoutePhases} — Required minimum: ${Math.round(PHASE_COMPLETION_THRESHOLD * 100)}%`,
    };
  }

  if (integrityScore < INTEGRITY_THRESHOLD) {
    return {
      ...base,
      isHardWithheld: true,
      terminalClass: "FAILED_INTEGRITY_GATE",
      reasonCode: "integrity_below_threshold",
      reasonDetail: `Integrity score: ${integrityScore}/100 — Required minimum: ${INTEGRITY_THRESHOLD}/100`,
    };
  }

  // Legacy / generic withheld path: outputStatus="withheld" without a specific failed
  // gate class indicates the session was withheld by an earlier mechanism. Treat as
  // hard-withheld with no specific gate class so no polished content leaks.
  if (outputStatus === "withheld") {
    return {
      ...base,
      isHardWithheld: true,
      terminalClass: null,
      reasonCode: null,
      reasonDetail: "Session output is marked withheld",
    };
  }

  return {
    ...base,
    isHardWithheld: false,
    terminalClass: null,
    reasonCode: null,
    reasonDetail: null,
  };
}
