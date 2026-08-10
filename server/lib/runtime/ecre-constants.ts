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
