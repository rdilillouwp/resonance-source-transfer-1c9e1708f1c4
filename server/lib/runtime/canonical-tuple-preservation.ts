/**
 * Task #1018 — preserved canonical (finalStatus, outputStatus) tuple.
 *
 * Background:
 *   `storage.atomicFinalizeSession` historically hardcoded
 *     outputStatus: "delivered", finalStatus: "certified"
 *   on every write. When a rescue / recovery worker re-ran that path
 *   against a session whose canonical publication_state column had
 *   already been written as `advisory` + ADVISORY_TRUST_DEGRADED with
 *   final/output `(degraded, delivered)` (Task #1016 / #1017), the
 *   rescue write silently upgraded final_status back to `certified`
 *   while leaving publication_state on `advisory`. That produced the
 *   skewed 4-field shape observed on production sessions 10931 and
 *   10932.
 *
 * Contract:
 *   Given the current sessions row (immediately before `atomicFinalizeSession`
 *   commits the transition out of `finalizing`), return the canonical
 *   (finalStatus, outputStatus) tuple that MUST be written. The rule:
 *
 *     1. If `publication_state` is set, it is the canonical authority.
 *        Derive the tuple from publication_state + publication_reason_code.
 *        This protects rows where the canonical resolver has already
 *        decided the publication outcome.
 *
 *     2. Otherwise, if final_status / output_status are already set on the
 *        row, preserve them. The rescue path has no new information that
 *        would justify a different tuple.
 *
 *     3. Otherwise (neither publication_state nor a prior tuple), default
 *        to (certified, delivered) — the legacy first-write case for a
 *        clean run that never went through the canonical resolver.
 *
 * The helper is intentionally pure so it can be unit-tested in isolation
 * without spinning up the storage layer.
 */

export type PreservedFinalStatus =
  | "certified"
  | "degraded"
  | "knowledge_gap"
  | "hardlocked"
  | "failed"
  | string;

export type PreservedOutputStatus =
  | "delivered"
  | "advisory"
  | "withheld"
  | "degraded"
  | "hardlocked"
  | "failed"
  | string;

export interface PreservedTupleSource {
  finalStatus?: string | null;
  outputStatus?: string | null;
  publicationState?: string | null;
  publicationReasonCode?: string | null;
}

export interface PreservedTuple {
  /**
   * Canonical session.status that goes WITH the preserved (finalStatus,
   * outputStatus). Required because the canonical state-machine matrix in
   * shared/session-state-machine.ts forbids (completed, degraded, *) — a
   * degraded finalStatus must land in `completed_with_errors`. Without this
   * field, `assertCanonicalCombination` would throw on every preservation
   * write that isn't (certified, delivered).
   */
  status: "completed" | "completed_with_errors" | "knowledge_gap";
  finalStatus: PreservedFinalStatus;
  outputStatus: PreservedOutputStatus;
  /** Which rule produced the tuple — surfaced in logs for forensic clarity. */
  source:
    | "publication_state_advisory_trust_degraded"
    | "publication_state_advisory_other"
    | "publication_state_withheld"
    | "publication_state_certified"
    | "preserved_existing_tuple"
    | "default_certified_delivered"
    | "invariant_breach_no_state";
}

/**
 * Map a preserved finalStatus to its canonical session.status per
 * CANONICAL_TERMINAL_COMBINATIONS in shared/session-state-machine.ts.
 *
 *   certified      → completed
 *   degraded       → completed_with_errors
 *   knowledge_gap  → knowledge_gap
 *
 * Other finalStatus values (hardlocked, failed) are NOT produced by the
 * canonical publication-state resolver on the success/advisory/withheld
 * paths that atomicFinalizeSession serves, so they fall back to
 * completed_with_errors as a safe degraded landing. This will be caught
 * by `assertCanonicalCombination` if it ever happens.
 */
function statusForFinalStatus(
  finalStatus: PreservedFinalStatus,
  outputStatus: PreservedOutputStatus,
): "completed" | "completed_with_errors" | "knowledge_gap" {
  if (finalStatus === "certified") return "completed";
  if (finalStatus === "degraded") return "completed_with_errors";
  if (finalStatus === "knowledge_gap" && outputStatus === "withheld") {
    return "knowledge_gap";
  }
  return "completed_with_errors";
}

/**
 * Pure helper. Returns the canonical (finalStatus, outputStatus) tuple
 * that `atomicFinalizeSession` should write — preserving any prior
 * canonical decision instead of blindly stamping (certified, delivered).
 */
export function derivePreservedCanonicalTuple(
  source: PreservedTupleSource,
): PreservedTuple {
  const pubState = (source.publicationState ?? "").trim();
  const pubReason = (source.publicationReasonCode ?? "").trim();

  const wrap = (
    finalStatus: PreservedFinalStatus,
    outputStatus: PreservedOutputStatus,
    src: PreservedTuple["source"],
  ): PreservedTuple => ({
    status: statusForFinalStatus(finalStatus, outputStatus),
    finalStatus,
    outputStatus,
    source: src,
  });

  if (pubState === "advisory") {
    if (pubReason === "ADVISORY_TRUST_DEGRADED") {
      return wrap("degraded", "delivered", "publication_state_advisory_trust_degraded");
    }
    return wrap("certified", "advisory", "publication_state_advisory_other");
  }

  if (pubState === "withheld") {
    // The canonical state-machine matrix (session-state-machine.ts L156-159)
    // requires (knowledge_gap, knowledge_gap, withheld) for any withheld row.
    // The legacy fallback `source.finalStatus || "certified"` would have
    // produced the forbidden combo (completed, certified, withheld) for
    // malformed rows where the column is set but finalStatus is absent —
    // the exact same matrix-violation class Task #1018 fixes for degraded.
    // Default to knowledge_gap so the rescue path NEVER throws.
    const preservedFinal: PreservedFinalStatus =
      source.finalStatus === "knowledge_gap" || source.finalStatus === "degraded" || source.finalStatus === "certified"
        ? source.finalStatus
        : "knowledge_gap";
    return wrap(preservedFinal, "withheld", "publication_state_withheld");
  }

  if (pubState === "certified") {
    return wrap("certified", "delivered", "publication_state_certified");
  }

  if (source.finalStatus && source.outputStatus) {
    return wrap(source.finalStatus, source.outputStatus, "preserved_existing_tuple");
  }

  // ─── Finalization invariant: no fallback may manufacture terminal state (#2169) ─
  // If we reach this point, the session has neither a canonical publication_state
  // nor a prior (finalStatus, outputStatus) tuple. Defaulting to (certified, delivered)
  // would silently badge any indeterminate session as the highest trust level — a
  // data-integrity violation. Emit a structured error and return the safe failing tuple.
  console.error("[canonical-tuple] INVARIANT BREACH: no publication_state and no prior tuple", {
    event: "canonical_tuple_invariant_breach",
    finalStatus: source.finalStatus,
    outputStatus: source.outputStatus,
    publicationState: source.publicationState,
    publicationReasonCode: source.publicationReasonCode,
  });
  return wrap("failed", "withheld", "invariant_breach_no_state");
}
