// ═══════════════════════════════════════════════════════════════════════════
// BASELINE QUARANTINE BYPASS — Task #1066 (follow-up to Task #754 + Task #1048)
//
// THE single helper that decides whether the Task #754 baseline-truth
// quarantine guard (returns HTTP 409 `baseline_missing_unclassified`) must
// stand down because the V2 TerminalOutcome contract (Task #1048) has
// already produced an authoritative terminal record for the session.
//
// STRICT-AND PRECONDITION (this helper is intentionally restrictive):
// The bypass fires ONLY when BOTH of the following hold:
//
//   1. `adaptiveIntelligence.terminalStateLocked === true` — the canonical
//      write-once V2 marker. ONLY `persistTerminalOutcome` (the V2 writer)
//      stamps this field; legacy/V1 finalization never sets it. This is
//      what proves a real V2 TerminalOutcome was persisted for the row.
//
//   2. `publicationState` is one of the four V2 values
//      ({certified, advisory, withheld, failed}) via the typed guard
//      `isTerminalOutcomePublicationState`. publicationState alone is
//      NOT sufficient (a legacy row can have non-null publicationState
//      without the lock marker); the lock must also hold.
//
// CRITICAL NON-BYPASS SEMANTICS:
//   • A non-null publicationState alone NEVER bypasses. Legacy callers
//     can write publicationState in some paths (e.g. the resolver's
//     advisory shim) without going through the V2 writer; those rows
//     must remain quarantined under the original Task #754 rules.
//   • This helper returns boolean only. Callers decide what to log,
//     what to surface as proof metadata, and what status to return. The
//     helper itself has no side effects and no I/O.
// ═══════════════════════════════════════════════════════════════════════════

import { isTerminalOutcomePublicationState } from "@shared/terminal-outcome";

export interface BaselineQuarantineBypassInputs {
  /** Value of `sessions.publication_state` (column). May be null on legacy rows. */
  publicationState: unknown;
  /**
   * Value of `sessions.adaptive_intelligence` (jsonb mirror). May be null
   * on legacy rows. The helper looks for the V2 `terminalStateLocked: true`
   * marker stamped by `persistTerminalOutcome`.
   */
  adaptiveIntelligence: Record<string, unknown> | null | undefined;
}

/**
 * Returns true ⇔ the session has a persisted, valid canonical TerminalOutcome.
 * See the module-level docblock for the exact preconditions and explicit
 * non-bypass cases.
 *
 * Pure function. No I/O. Safe to call from any request handler.
 */
export function hasPersistedV2TerminalOutcome(
  inputs: BaselineQuarantineBypassInputs,
): boolean {
  // (1) The persisted canonical lock marker must be present in the AI mirror.
  // This is the canonical proof that `persistTerminalOutcome` ran.
  const ai = inputs.adaptiveIntelligence;
  if (!ai || typeof ai !== "object") return false;
  if ((ai as Record<string, unknown>).terminalStateLocked !== true) return false;

  // (2) publicationState column must be one of the four canonical values.
  // Validated via the shared typed guard so future vocabulary changes
  // flow through one place.
  const pub = inputs.publicationState;
  if (typeof pub !== "string" || !isTerminalOutcomePublicationState(pub)) {
    return false;
  }

  return true;
}
