/**
 * BUG-001 — Certification/publication tuple integrity.
 *
 * Pure normalization helpers that enforce that `synthValidationState` can
 * never be "CERTIFIED" when `publicationState` is "withheld" or "failed".
 * The helpers are extracted so they can be unit-tested independently of the
 * DB layer (DatabaseStorage.persistTerminalTruthAtomic) that calls them.
 *
 * Rule: CERTIFIED + {withheld|failed} is a semantically contradictory tuple.
 *   - "withheld" means the session was blocked from publication — a withheld
 *     session cannot be certified because certification implies public release.
 *   - "failed" means the session did not produce a valid output — a failed
 *     session cannot be certified because there is no output to certify.
 *
 * Normalization: CERTIFIED → ADVISORY. "ADVISORY" is the closest correct
 * semantic — the session may have produced potentially-valid output that was
 * ultimately blocked or failed. Hard rejection (throw) is available via
 * `assertPublicationTupleConsistency` for callers that prefer fail-fast.
 */

/** The set of publication states that are incompatible with a certified validation marker. */
const BLOCKED_PUBLICATION_STATES = new Set(["withheld", "failed"]);

/**
 * Normalizes `synthValidationState` so it is consistent with `publicationState`.
 *
 * Returns the original `synthValidationState` unchanged unless the combination
 * is contradictory ({withheld|failed} + CERTIFIED), in which case it returns
 * "ADVISORY". All other combinations pass through as-is.
 *
 * Never throws. Callers that want fail-fast behaviour should use
 * `assertPublicationTupleConsistency` instead.
 */
export function normalizeSynthValidationStateTuple(
  publicationState: string,
  synthValidationState: string,
): string {
  if (BLOCKED_PUBLICATION_STATES.has(publicationState) && synthValidationState === "CERTIFIED") {
    return "ADVISORY";
  }
  return synthValidationState;
}

/**
 * Returns true when the (publicationState, synthValidationState) combination
 * is contradictory and would be normalized by `normalizeSynthValidationStateTuple`.
 */
export function isPublicationTupleContradictory(
  publicationState: string,
  synthValidationState: string,
): boolean {
  return BLOCKED_PUBLICATION_STATES.has(publicationState) && synthValidationState === "CERTIFIED";
}
