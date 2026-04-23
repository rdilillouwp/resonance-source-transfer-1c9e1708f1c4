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
  finalStatus: PreservedFinalStatus;
  outputStatus: PreservedOutputStatus;
  /** Which rule produced the tuple — surfaced in logs for forensic clarity. */
  source:
    | "publication_state_advisory_trust_degraded"
    | "publication_state_advisory_other"
    | "publication_state_withheld"
    | "publication_state_certified"
    | "preserved_existing_tuple"
    | "default_certified_delivered";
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

  if (pubState === "advisory") {
    if (pubReason === "ADVISORY_TRUST_DEGRADED") {
      return {
        finalStatus: "degraded",
        outputStatus: "delivered",
        source: "publication_state_advisory_trust_degraded",
      };
    }
    return {
      finalStatus: "certified",
      outputStatus: "advisory",
      source: "publication_state_advisory_other",
    };
  }

  if (pubState === "withheld") {
    return {
      finalStatus: source.finalStatus || "certified",
      outputStatus: "withheld",
      source: "publication_state_withheld",
    };
  }

  if (pubState === "certified") {
    return {
      finalStatus: "certified",
      outputStatus: "delivered",
      source: "publication_state_certified",
    };
  }

  if (source.finalStatus && source.outputStatus) {
    return {
      finalStatus: source.finalStatus,
      outputStatus: source.outputStatus,
      source: "preserved_existing_tuple",
    };
  }

  return {
    finalStatus: "certified",
    outputStatus: "delivered",
    source: "default_certified_delivered",
  };
}
