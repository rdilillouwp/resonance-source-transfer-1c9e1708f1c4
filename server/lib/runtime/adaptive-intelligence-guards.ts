/**
 * Task #1022 — Lock-in `executionCoverage` so it cannot be silently
 * overwritten mid-run.
 *
 * Task #1021 made `adaptiveIntelligence.executionCoverage` the single
 * source of truth and added `computeAndPersistExecutionCoverage` as a
 * write-once helper. The helper guards against re-computation, but it
 * does NOT prevent some other code path from calling
 * `updateSessionAdaptiveIntelligence({ executionCoverage: ... })` and
 * silently mutating the canonical record. This module supplies the
 * storage-layer guard that closes that contract gap.
 *
 * The guard treats the persisted `executionCoverage` as immutable:
 *   - First write (no existing record) → allow.
 *   - Subsequent write with deeply-equal payload → idempotent no-op
 *     (drop the field from the incoming patch to reduce write churn).
 *   - Subsequent write with divergent payload → reject (drop the field
 *     and surface a `coverage_overwrite_attempted` audit signal so the
 *     caller can persist a record of the divergence for observability).
 *
 * The helper is a pure function so it can be unit-tested without a DB.
 */

import { isDeepStrictEqual } from "node:util";

export type CoverageOverwriteAction =
  | { action: "allow" }
  | { action: "noop_idempotent" }
  | { action: "reject"; existing: unknown; rejected: unknown };

/**
 * Pure guard: decide whether an incoming AI patch is allowed to mutate
 * the persisted `executionCoverage`. Inputs are not mutated.
 */
export function checkExecutionCoverageOverwrite(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
): CoverageOverwriteAction {
  if (!Object.prototype.hasOwnProperty.call(incoming, "executionCoverage")) {
    return { action: "allow" };
  }
  const existingCov = existing.executionCoverage;
  const incomingCov = incoming.executionCoverage;

  if (existingCov === null || existingCov === undefined) {
    return { action: "allow" };
  }
  if (isDeepStrictEqual(existingCov, incomingCov)) {
    return { action: "noop_idempotent" };
  }
  return { action: "reject", existing: existingCov, rejected: incomingCov };
}
