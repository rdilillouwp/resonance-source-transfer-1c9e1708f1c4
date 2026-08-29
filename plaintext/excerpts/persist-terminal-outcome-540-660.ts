      if (isCannedNoUsableAnswerEnvelope(bodyForPersist)) {
        throw new Error(
          `[persistTerminalOutcome] CANNED_ENVELOPE_AS_CERTIFIED (${ctx}): ` +
          `publicationState='certified' but body matches the canonical canned ` +
          `'no usable answer' envelope. Refusing to certify a withhold body.`,
        );
      }
      break;
    }
    case "failed": {
      // OR-semantics: a failed row must carry at least ONE of a non-empty
      // failureCause or a non-empty publicationReasonCode so the row is
      // never machine-unattributable. Both can be present; either alone
      // is acceptable. Empty/empty is the F-1 analogue for failed and is
      // hard-failed here.
      const failureCause = (outcome.failureCause ?? "").trim();
      if (failureCause.length === 0 && reasonCode.length === 0) {
        throw new Error(
          `[persistTerminalOutcome] FAILED_WITHOUT_REASON (${ctx}): ` +
          `publicationState='failed' but neither failureCause nor ` +
          `publicationReasonCode is populated. Refusing to persist ` +
          `contradictory terminal outcome.`,
        );
      }
      break;
    }
  }
}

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
      return "knowledge_gap";
    case "failed":
      return "failed";
  }
}

function publicationStateToFinalStatus(
  p: TerminalOutcomePublicationState,
): { finalStatus: string; outputStatus: string } {
  switch (p) {
    case "certified":
      return { finalStatus: "certified", outputStatus: "delivered" };
    case "advisory":
      return { finalStatus: "degraded", outputStatus: "degraded" };
    case "withheld":
      return { finalStatus: "knowledge_gap", outputStatus: "withheld" };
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
    // Task #1265 — no `withheld_unspecified` fallback. The publication-
    // state invariant (`assertValidPublicationOutcome`) runs before this
    // function in the persist flow and guarantees at least one non-empty
    // trimmed cause exists in `withheldCauses`. Pick the FIRST non-empty
    // entry (matching the invariant's lookup) so arrays like
    // `["", "specific_cause"]` derive cleanly instead of throwing.
    // Reaching this branch with no non-empty cause would be a programmer
    // error, so we surface it loudly rather than silently writing a
    // placeholder that hides upstream bugs (the F-1 failure mode in #1264).
    const cause = outcome.withheldCauses.find(
      (c) => typeof c === "string" && c.trim().length > 0,
    );
    if (cause === undefined) {
      throw new Error(
        `[persistTerminalOutcome] deriveReasonColumns: WITHHELD_WITHOUT_CAUSE ` +
        `(session=${outcome.sessionId}) reached after invariant check — ` +
        `programmer error.`,
      );
    }
    return {
      advisoryReason: null,
      withholdReason: cause,
    };
  }
  return { advisoryReason: null, withholdReason: null };
}

// ─── Task #2834 — fire-and-forget receipt write for all terminal paths ────────
// Called immediately after every persistTerminalTruthAtomic() resolves.
// Uses dynamic import to avoid a circular module dependency with terminal-truth-snapshot.
// write-once: onConflictDoNothing in the DB insert prevents duplicate rows when
// the phase-controller snapshot path already wrote a receipt for delivered sessions.
// Never throws — receipt failures must not interrupt finalization.
function _writeReceiptNonBlocking(sessionId: number, cause: string): void {
  void (async () => {
    try {
      const { writeSessionReceipt } = await import("../terminal-truth-snapshot");
      await writeSessionReceipt(sessionId, null);
    } catch (_receiptErr: unknown) {
      console.warn(
        `[SESSION-RECEIPT] Session ${sessionId}: receipt write failed (${cause}, non-fatal):`,
        _receiptErr instanceof Error ? _receiptErr.message : String(_receiptErr),
      );
    }
  })();
