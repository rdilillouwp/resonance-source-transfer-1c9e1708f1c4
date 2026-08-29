    return {
      correctedState: "advisory",
      payload: {
        sessionId: sanitizedOutcome.sessionId,
        publicationState: "advisory",
        publicationReasonCode: "ADVISORY_VERIFIED_PHASE_RESCUE",
        synthValidationState: "ADVISORY",
        advisoryReason: `invariant_corrected:${violationCodes}`,
        withholdReason: null,
        finalAnswer: finalBodyToPersist,
        finalStatus: FINAL_STATUS.DEGRADED,
        outputStatus: OUTPUT_STATUS.DEGRADED,
        failureReason: ctx.sanitizedFailureCause,
        targetStatus: "completed_with_errors",
        mirror: reroutedMirror,
        synthesizedOutputMode: ctx.synthesizedOutputMode,
        hasBypassBug: sanitizedOutcome.hasBypassBug === true,
      },
    };
  }

  // correctedState === "failed"
  reroutedMirror.publicationState = "failed";
  reroutedMirror.deliveryState = "failed";
  reroutedMirror.terminalState = "HARDLOCK";
  reroutedMirror.finalPublicAnswer = null;
  if (reroutedMirror.terminalOutcome && typeof reroutedMirror.terminalOutcome === "object") {
    (reroutedMirror.terminalOutcome as Record<string, unknown>).publicationState = "failed";
    (reroutedMirror.terminalOutcome as Record<string, unknown>).finalAnswer = null;
  }
  if (reroutedMirror.publicResponse && typeof reroutedMirror.publicResponse === "object") {
    (reroutedMirror.publicResponse as Record<string, unknown>).finalAnswer = null;
    (reroutedMirror.publicResponse as Record<string, unknown>).outputStatus = "failed";
  }
  return {
    correctedState: "failed",
    payload: {
      sessionId: sanitizedOutcome.sessionId,
      publicationState: "failed",
      publicationReasonCode: "RUNTIME_FAILURE",
      synthValidationState: "FAILED",
      advisoryReason: null,
      withholdReason: null,
      finalAnswer: null,
      finalStatus: "failed",
      outputStatus: "failed",
      failureReason: `invariant_violation:${violationCodes}`,
      targetStatus: "failed",
      mirror: reroutedMirror,
      synthesizedOutputMode: "preserve_and_mark_stale",
      hasBypassBug: sanitizedOutcome.hasBypassBug === true,
    },
  };
}
