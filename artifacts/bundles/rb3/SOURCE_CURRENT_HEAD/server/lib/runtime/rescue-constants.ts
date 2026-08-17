/**
 * Shared floor constants used by both the PATH A rescue rung
 * (final-answer-resolver.ts) and the PATH B audit-log rescue gate
 * (finalization-gate.ts).  Keeping both sites on a single named constant
 * ensures they stay in sync; a bare inline literal at either site would
 * allow the two floors to drift silently.
 *
 * Task #2550 — introduced RESCUE_ATTEMPT_FLOOR in finalization-gate.ts.
 * Task #2570 — extracted to this shared module so final-answer-resolver.ts
 *              can import it without creating a circular dependency
 *              (finalization-gate.ts → final-answer-resolver.ts already
 *              exists at module level).
 */

/**
 * Minimum trimmed character length a rescued body must reach before it is
 * allowed to enter the sharpening / refusal / integrity pipeline.  Bodies
 * shorter than this are rejected at the entry gate of both rescue paths.
 */
export const RESCUE_ATTEMPT_FLOOR = 200;
