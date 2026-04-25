// ═══════════════════════════════════════════════════════════════════════════
// BASELINE QUARANTINE BYPASS — Task #1066 (follow-up to Task #754 + Task #1048)
//
// THE single helper that decides whether the Task #754 baseline-truth
// quarantine guard (returns HTTP 409 `baseline_missing_unclassified`) must
// stand down because the V2 TerminalOutcome contract (Task #1048) has
// already produced an authoritative terminal record for the session.
//
// STRICT-AND PRECONDITION (this helper is intentionally restrictive):
// The bypass fires ONLY when ALL THREE of the following hold:
//
//   1. `isTerminalOutcomeV2Enabled()` returns true — the V2 runtime flag
//      is on for this process. With the flag off, V2 writers cannot have
//      run, so any persisted V2 marker is impossible by construction;
//      fall through to the original Task #754 behavior.
//
//   2. `adaptiveIntelligence.terminalStateLocked === true` — the canonical
//      write-once V2 marker. ONLY `persistTerminalOutcome` (the V2 writer)
//      stamps this field; legacy/V1 finalization never sets it. This is
//      what proves a real V2 TerminalOutcome was persisted for the row.
//
//   3. `publicationState` is one of the four V2 values
//      ({certified, advisory, withheld, failed}) via the typed guard
//      `isTerminalOutcomePublicationState`. publicationState alone is
//      NOT sufficient (a legacy row can have non-null publicationState
//      without the lock marker); the lock + flag must both also hold.
//
// CRITICAL NON-BYPASS SEMANTICS:
//   • A non-null publicationState alone NEVER bypasses. Legacy callers
//     can write publicationState in some paths (e.g. the resolver's
//     advisory shim) without going through the V2 writer; those rows
//     must remain quarantined under the original Task #754 rules.
//   • A V1 session that happens to be `terminalStateLocked === true`
//     (impossible today, but defended for forward-compatibility) still
//     does not bypass when the runtime flag is off — the flag check is
//     dispositive.
//   • This helper returns boolean only. Callers decide what to log,
//     what to surface as proof metadata, and what status to return. The
//     helper itself has no side effects and no I/O.
// ═══════════════════════════════════════════════════════════════════════════

import { isTerminalOutcomePublicationState } from "@shared/terminal-outcome";
import { isTerminalOutcomeV2Enabled } from "./terminal-outcome/feature-flag";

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
 * Returns true ⇔ the session has a persisted, valid V2 TerminalOutcome AND
 * the V2 runtime flag is on. See module-level docblock for the exact
 * preconditions and the explicit non-bypass cases.
 *
 * Pure function. No I/O. Safe to call from any request handler.
 */
export function hasPersistedV2TerminalOutcome(
  inputs: BaselineQuarantineBypassInputs,
): boolean {
  // (1) Runtime flag must be on. Without V2 active, the lock marker
  // cannot have been stamped by the V2 writer, and even if a stale row
  // carried it from a prior on-state, we will not bypass while the
  // current process treats V2 as off.
  if (!isTerminalOutcomeV2Enabled()) return false;

  // (2) The persisted V2 lock marker must be present in the AI mirror.
  // This is the canonical proof that `persistTerminalOutcome` ran.
  const ai = inputs.adaptiveIntelligence;
  if (!ai || typeof ai !== "object") return false;
  if ((ai as Record<string, unknown>).terminalStateLocked !== true) return false;

  // (3) publicationState column must be one of the four V2 values.
  // Validated via the shared typed guard so future vocabulary changes
  // flow through one place.
  const pub = inputs.publicationState;
  if (typeof pub !== "string" || !isTerminalOutcomePublicationState(pub)) {
    return false;
  }

  return true;
}
