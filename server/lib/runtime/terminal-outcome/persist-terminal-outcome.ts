// ═══════════════════════════════════════════════════════════════════════════
// PERSIST TERMINAL OUTCOME — Task #1048 (master spec Part 3, §5)
//
// THE single-write path. The only function permitted to touch terminal
// truth when the TERMINAL_OUTCOME_V2 flag is on.
//
// Writes (in order; ordering matters because the storage mirror guard
// rejects any adaptiveIntelligence.publicationState write that does not
// match the column):
//
//   1.  sessions.publication_state
//       sessions.publication_reason_code
//       sessions.r6OutcomeReason            (legacy mirror, set null on V2)
//       sessions.synth_validation_state     (CERTIFIED | ADVISORY | WITHHELD | FAILED)
//       sessions.advisory_reason            (when advisory)
//       sessions.withhold_reason            (when withheld)
//   2.  sessions.synthesized_output         (sanitized finalAnswer)
//   3.  sessions.final_status / output_status / failure_reason
//   4.  sessions.status                     (canonical mapping)
//   5.  adaptiveIntelligence mirror — terminalOutcome envelope, mirror
//       publicationState/Reason/deliveryState/publicOutcome/publicResponse,
//       finalPublicAnswerSource, validationResult.
//
// SAFETY NET: if any step throws, the whole call throws. Where possible
// (i.e., before the column write) the caller may retry by passing a
// failure-envelope outcome built via `buildFailureEnvelopeOutcome`.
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
// by the canonical-state-machine guard in updateSessionStatus, so this
// table is the single source of truth on the V2 path.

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
  /** True ⇔ every step persisted cleanly. False means the column write
   *  succeeded but a downstream step (e.g. mirror) threw — the row is
   *  still readable and the publication state is correct, but the
   *  caller should investigate. */
  fullySucceeded: boolean;
  /** Filled when fullySucceeded === false. */
  partialFailure?: { step: string; error: string };
}

export async function persistTerminalOutcome(
  storage: IStorage,
  outcome: TerminalOutcome,
): Promise<PersistTerminalOutcomeResult> {
  assertTerminalOutcomeV2Enabled("persistTerminalOutcome");

  // Defense-in-depth sanitize the strings about to be persisted. The
  // resolver already sanitized; we sanitize again so a hand-built
  // outcome cannot leak BLOCK_* markers into the DB.
  const finalAnswer = sanitizePublicOutput(outcome.finalAnswer);
  const protocolOutput = outcome.protocolOutput
    ? sanitizePublicOutput(outcome.protocolOutput)
    : null;

  const { advisoryReason, withholdReason } = deriveReasonColumns(outcome);

  // ── Step 1 — column write. THROWS on failure. ────────────────────────
  // synthValidationState mirrors validationResult. r6OutcomeReason is the
  // legacy R6 column kept null on V2 (the canonical reason is
  // publicationReasonCode now).
  await storage.updateSessionPublicationState(outcome.sessionId, {
    publicationState: outcome.publicationState,
    publicationReasonCode: outcome.publicationReasonCode,
    r6OutcomeReason: null,
    synthValidationState: outcome.validationResult,
    advisoryReason,
    withholdReason,
  });

  // ── Step 2 — synthesized_output (the user-visible body). ─────────────
  // Only write if we have a non-empty body; null body would clobber any
  // legacy text and the projector handles "no body" correctly.
  if (finalAnswer.length > 0) {
    try {
      await storage.updateSessionSynthesizedOutput(outcome.sessionId, finalAnswer);
    } catch (err) {
      // Soft failure: column write succeeded, body write didn't. Surface
      // the partial failure so caller can decide.
      return {
        sessionId: outcome.sessionId,
        publicationState: outcome.publicationState,
        fullySucceeded: false,
        partialFailure: {
          step: "updateSessionSynthesizedOutput",
          error: err instanceof Error ? err.message : String(err),
        },
      };
    }
  }

  // ── Step 3 — finalization status (final_status / output_status). ─────
  const { finalStatus, outputStatus } = publicationStateToFinalStatus(
    outcome.publicationState,
  );
  try {
    await storage.updateSessionFinalizationStatus(
      outcome.sessionId,
      finalStatus,
      outputStatus,
      outcome.failureCause,
    );
  } catch (err) {
    return {
      sessionId: outcome.sessionId,
      publicationState: outcome.publicationState,
      fullySucceeded: false,
      partialFailure: {
        step: "updateSessionFinalizationStatus",
        error: err instanceof Error ? err.message : String(err),
      },
    };
  }

  // ── Step 4 — sessions.status (canonical column). ─────────────────────
  // Skipped if the finalization step above already set the right status
  // (knowledge_gap path). For the four canonical V2 states we always
  // explicitly set status to keep the contract local & auditable.
  const targetStatus = publicationStateToSessionStatus(outcome.publicationState);
  try {
    await storage.updateSessionStatus(outcome.sessionId, targetStatus);
  } catch (err) {
    // Status guard is strict — surface the failure but the publication
    // column is still correct, so the row is consistent enough for /view
    // to project. Caller should investigate the canonical-state-machine
    // log entry.
    return {
      sessionId: outcome.sessionId,
      publicationState: outcome.publicationState,
      fullySucceeded: false,
      partialFailure: {
        step: "updateSessionStatus",
        error: err instanceof Error ? err.message : String(err),
      },
    };
  }

  // ── Step 5 — adaptiveIntelligence mirror. ────────────────────────────
  // The mirror guard requires column publicationState === incoming
  // publicationState. We just wrote the column, so this is safe.
  //
  // SANITIZATION (master spec Part 10 — zero tolerance):
  // Every user-facing string in the embedded `terminalOutcome` envelope
  // must be stripped of BLOCK_* markers BEFORE it lands in the mirror,
  // not just the duplicated copies in publicResponse / publicOutcome.
  // A hand-built outcome cannot leak markers through the mirror path.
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

  const sanitizedOutcome: TerminalOutcome = {
    ...outcome,
    finalAnswer: finalAnswer.length > 0 ? finalAnswer : outcome.finalAnswer,
    standardOutput: outcome.standardOutput
      ? sanitizePublicOutput(outcome.standardOutput)
      : null,
    protocolOutput,
    userVisibleTitle: sanitizedTitle,
    userVisibleSummary: sanitizedSummary,
    failureCause: sanitizedFailureCause,
    advisoryCauses: sanitizedAdvisoryCauses,
    withheldCauses: sanitizedWithheldCauses,
  };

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

  try {
    await storage.updateSessionAdaptiveIntelligence(outcome.sessionId, mirror);
  } catch (err) {
    return {
      sessionId: outcome.sessionId,
      publicationState: outcome.publicationState,
      fullySucceeded: false,
      partialFailure: {
        step: "updateSessionAdaptiveIntelligence",
        error: err instanceof Error ? err.message : String(err),
      },
    };
  }

  return {
    sessionId: outcome.sessionId,
    publicationState: outcome.publicationState,
    fullySucceeded: true,
  };
}
