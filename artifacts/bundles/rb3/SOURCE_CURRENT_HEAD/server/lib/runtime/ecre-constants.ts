/**
 * Shared constants for the ECRE (Evidence Credibility and Reliability Engine)
 * conflict-detection phase (phase_9b).
 *
 * Exported here so phase-controller.ts and tests can reference a single source
 * of truth without duplicating the values inline.
 */

/** Maximum time (ms) to wait for runConflictDetection before aborting. */
export const ECRE_TIMEOUT_MS = 60_000;

/** Error message string set by the internal terminate() helper on timeout. */
export const ECRE_TIMEOUT_MESSAGE = `ECRE conflict detection timed out after ${ECRE_TIMEOUT_MS / 1000}s`;

/** Error message string set by the internal terminate() helper on signal abort. */
export const ECRE_ABORTED_MESSAGE = "ECRE aborted by signal";

// ─── Shared helper types ──────────────────────────────────────────────────────

/** Minimal shape of the conflict report produced by runConflictDetection. */
export type EcreConflictReport = {
  totalConflictPairs: number;
  resolvedCount: number;
  unresolvedCount: number;
  quarantinedClaims: number;
  memoryBlockedClaims: number;
};

// ─── Shared helper functions ──────────────────────────────────────────────────
//
// Exported so that phase-controller.ts and tests share a single implementation.
// Any change to flag computation or status strings is automatically caught by CI.

/**
 * Derives the ecreTimedOut / ecreAborted flags from the raw error message
 * captured in the phase_9b catch block.  Returns both false when ecreErrMsg
 * is null (no error occurred — ECRE succeeded normally).
 */
export function computeEcreFlags(ecreErrMsg: string | null): {
  ecreTimedOut: boolean;
  ecreAborted: boolean;
} {
  if (ecreErrMsg === null) return { ecreTimedOut: false, ecreAborted: false };
  return {
    ecreTimedOut: ecreErrMsg === ECRE_TIMEOUT_MESSAGE,
    ecreAborted: ecreErrMsg === ECRE_ABORTED_MESSAGE,
  };
}

/**
 * Builds the ecreInfo status string appended to the phase_9b output block.
 * Uses conflict metrics when a report is present; falls back to a degradation
 * status string (timed_out / aborted / unavailable) when ECRE failed.
 */
export function computeEcreInfo(
  ecreReport: EcreConflictReport | null,
  ecreTimedOut: boolean,
  ecreAborted: boolean,
): string {
  return ecreReport
    ? `\nECRE Conflict Pairs: ${ecreReport.totalConflictPairs}, Resolved: ${ecreReport.resolvedCount}, Unresolved: ${ecreReport.unresolvedCount}, Quarantined: ${ecreReport.quarantinedClaims}, Memory-Blocked: ${ecreReport.memoryBlockedClaims}`
    : ecreTimedOut
      ? "\nECRE Status: timed_out — conflict detection unavailable; proceeding with partial evidence"
      : ecreAborted
        ? "\nECRE Status: aborted — conflict detection interrupted; proceeding with partial evidence"
        : "\nECRE Status: unavailable — conflict detection did not complete; proceeding with partial evidence";
}
