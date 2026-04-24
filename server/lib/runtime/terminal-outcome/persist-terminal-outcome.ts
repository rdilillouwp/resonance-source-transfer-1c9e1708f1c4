// ═══════════════════════════════════════════════════════════════════════════
// PERSIST TERMINAL OUTCOME — Task #1048 (master spec Part 3, §5)
//
// THE single-write path. The only function permitted to touch terminal
// truth when the TERMINAL_OUTCOME_V2 flag is on.
//
// CONTRACT (master spec §5 + §11; safe-migration spec §6):
//   ATOMIC. Every write — publication-state columns, synthesized output,
//   finalization status, sessions.status, AI-envelope mirror — happens
//   inside a SINGLE database transaction. On any failure (DB error,
//   strict-withhold-code rejection, canonical-state-machine guard
//   violation, mirror-drift detection) the entire transaction rolls
//   back and this function THROWS. Partial state is impossible by
//   construction.
//
// The orchestration of the writes lives in
// `IStorage.persistTerminalTruthAtomic` (one tx-bound storage method).
// This module's responsibility is to translate a TerminalOutcome into
// the storage payload, run defense-in-depth sanitization on every
// user-facing string in the payload (and the embedded mirror envelope),
// and call the atomic writer.
//
// Mutual exclusion: this function asserts the V2 flag is on. If it is
// not, it throws — that is a programmer error and must be loud.
// ═══════════════════════════════════════════════════════════════════════════

import type { IStorage } from "../../../storage";
import { sanitizePublicOutput } from "@shared/sanitize-public-output";
import {
  publicationStateToDeliveryState,
  type TerminalOutcome,
  type TerminalOutcomePublicationState,
} from "@shared/terminal-outcome";
import { assertTerminalOutcomeV2Enabled } from "./feature-flag";

// ─── Status mapping (master spec §8) ────────────────────────────────────
// publicationState → sessions.status. Forbidden combinations are caught
// by the canonical-state-machine guard inside the atomic writer.

function publicationStateToSessionStatus(
  p: TerminalOutcomePublicationState,
): string {
  switch (p) {
    case "certified":
      return "completed";
    case "advisory":
      return "completed_with_errors";
    case "withheld":
      return "withheld";
    case "failed":
      return "failed";
  }
}

function publicationStateToFinalStatus(
  p: TerminalOutcomePublicationState,
): { finalStatus: string; outputStatus: string } {
  switch (p) {
    case "certified":
      return { finalStatus: "completed", outputStatus: "delivered" };
    case "advisory":
      return { finalStatus: "completed_with_errors", outputStatus: "delivered_advisory" };
    case "withheld":
      return { finalStatus: "withheld", outputStatus: "withheld" };
    case "failed":
      return { finalStatus: "failed", outputStatus: "failed" };
  }
}

// ─── Reason mapping (advisory_reason / withhold_reason) ──────────────────

function deriveReasonColumns(outcome: TerminalOutcome): {
  advisoryReason: string | null;
  withholdReason: string | null;
} {
  if (outcome.publicationState === "advisory") {
    return {
      advisoryReason: outcome.advisoryCauses[0] ?? "advisory_unspecified",
      withholdReason: null,
    };
  }
  if (outcome.publicationState === "withheld") {
    return {
      advisoryReason: null,
      withholdReason: outcome.withheldCauses[0] ?? "withheld_unspecified",
    };
  }
  return { advisoryReason: null, withholdReason: null };
}

// ─── Public API ──────────────────────────────────────────────────────────

export interface PersistTerminalOutcomeResult {
  sessionId: number;
  publicationState: TerminalOutcomePublicationState;
}

export async function persistTerminalOutcome(
  storage: IStorage,
  outcome: TerminalOutcome,
): Promise<PersistTerminalOutcomeResult> {
  assertTerminalOutcomeV2Enabled("persistTerminalOutcome");

  // Defense-in-depth sanitize every user-facing string in the outcome.
  // The resolver already sanitized the body, but a hand-built outcome
  // could leak BLOCK_* markers through any of the title / summary /
  // cause fields or through the embedded mirror envelope.
  const finalAnswer = sanitizePublicOutput(outcome.finalAnswer);
  const protocolOutput = outcome.protocolOutput
    ? sanitizePublicOutput(outcome.protocolOutput)
    : null;
  const sanitizedTitle = sanitizePublicOutput(outcome.userVisibleTitle);
  const sanitizedSummary = sanitizePublicOutput(outcome.userVisibleSummary);
  const sanitizedFailureCause = outcome.failureCause
    ? sanitizePublicOutput(outcome.failureCause)
    : null;
  const sanitizedAdvisoryCauses = outcome.advisoryCauses.map((c) =>
    sanitizePublicOutput(c),
  );
  const sanitizedWithheldCauses = outcome.withheldCauses.map((c) =>
    sanitizePublicOutput(c),
  );

  // Sanitized envelope copy used as the mirror's `terminalOutcome` field.
  // CRITICAL: when sanitizePublicOutput strips a string to "" (because every
  // visible byte was a BLOCK_* marker) we MUST persist the empty/sanitized
  // form, never the unsanitized original. Falling back to the raw value
  // here would re-introduce the very BLOCK_* markers the sanitizer just
  // stripped and violate the master spec's "every persisted user-facing
  // string is sanitized" invariant.
  const sanitizedStandardOutput = outcome.standardOutput
    ? sanitizePublicOutput(outcome.standardOutput)
    : null;
  const sanitizedOutcome: TerminalOutcome = {
    ...outcome,
    finalAnswer,
    standardOutput: sanitizedStandardOutput,
    protocolOutput,
    userVisibleTitle: sanitizedTitle,
    userVisibleSummary: sanitizedSummary,
    failureCause: sanitizedFailureCause,
    advisoryCauses: sanitizedAdvisoryCauses,
    withheldCauses: sanitizedWithheldCauses,
  };

  // CRITICAL (Task #1048 round-4 fix): derive advisory_reason / withhold_reason
  // from the SANITIZED envelope, not the raw outcome. These columns are
  // user-facing (admin UI + audit views surface them), so unsanitized
  // BLOCK_* markers in advisoryCauses[0] / withheldCauses[0] would otherwise
  // leak straight into persistence — violating the master spec's "every
  // persisted user-facing string is sanitized" invariant.
  const { advisoryReason, withholdReason } = deriveReasonColumns(sanitizedOutcome);
  const { finalStatus, outputStatus } = publicationStateToFinalStatus(
    outcome.publicationState,
  );
  const targetStatus = publicationStateToSessionStatus(outcome.publicationState);

  const mirror: Record<string, unknown> = {
    // Discriminator so admin/debug payloads can distinguish V2 sessions.
    terminalOutcome: sanitizedOutcome,
    publicationState: outcome.publicationState,
    publicationReasonCode: outcome.publicationReasonCode,
    deliveryState: publicationStateToDeliveryState(outcome.publicationState),
    publicOutcome: {
      kind: publicationStateToDeliveryState(outcome.publicationState),
      title: sanitizedTitle,
    },
    publicResponse: {
      finalAnswer,
      title: sanitizedTitle,
      summary: sanitizedSummary,
    },
    finalPublicAnswerSource: outcome.sourceAnswerType,
    validationResult: outcome.validationResult,
  };
  if (protocolOutput) {
    mirror.protocolOutput = protocolOutput;
  }

  // Single atomic call. Throws on any failure — partial state is impossible.
  await storage.persistTerminalTruthAtomic({
    sessionId: outcome.sessionId,
    publicationState: outcome.publicationState,
    publicationReasonCode: outcome.publicationReasonCode,
    synthValidationState: outcome.validationResult,
    advisoryReason,
    withholdReason,
    finalAnswer: finalAnswer.length > 0 ? finalAnswer : null,
    finalStatus,
    outputStatus,
    failureReason: sanitizedFailureCause,
    targetStatus,
    mirror,
  });

  return {
    sessionId: outcome.sessionId,
    publicationState: outcome.publicationState,
  };
}
