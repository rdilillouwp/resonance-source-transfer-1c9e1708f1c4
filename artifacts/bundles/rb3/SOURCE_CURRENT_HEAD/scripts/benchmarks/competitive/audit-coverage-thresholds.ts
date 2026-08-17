/**
 * Task #2824 — H5: Minimum coverage thresholds for the benchmark audit gate.
 *
 * Extracted into a side-effect-free module so tests can import these
 * constants without triggering the module-level requireArg/process.exit
 * calls in audit-control-run.ts.
 */

/** Minimum number of valid scored pairs for a publishable run. */
export const MIN_VALID_PAIRS = 30;

/** Minimum number of strict_same_model pairs for a publishable causal scoreboard. */
export const MIN_STRICT_SAME_MODEL_PAIRS = 20;

/** Minimum number of active failure families covered for a publishable run. */
export const MIN_ACTIVE_FAMILY_COVERAGE = 7;
