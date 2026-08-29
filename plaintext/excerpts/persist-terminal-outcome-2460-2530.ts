        return terminalWriteResult(
          outcome.sessionId,
          _cleanInvResult.correctedState,
          _cleanWriteReceipt,
        );
      }
      recordSessionAggregate({
        sessionId: outcome.sessionId,
        terminalState: _cleanInvResult.payload.finalStatus as string,
        publicationState: _cleanInvResult.correctedState,
      });
      _emitTransition(
        _cleanInvResult.correctedState,
        String(_cleanInvResult.payload.targetStatus),
        "finalization.invariant_reroute",
        "invariant_violation_rerouted_at_persist_boundary",
      );
      _writeReceiptNonBlocking(outcome.sessionId, "invariant_reroute");
      return terminalWriteResult(
        outcome.sessionId,
        _cleanInvResult.correctedState,
        _cleanWriteReceipt,
      );
    }
  }

  // Single atomic call. Throws on any failure — partial state is impossible.
  // Task #1436 Fix A — use _effectiveFinalAnswer (substantive synth body when
  // advisory+canned-envelope substitution is active; otherwise unchanged finalAnswer).
  const _terminalWriteReceipt = await persistSealedTerminalTruth(storage, {
    sessionId: outcome.sessionId,
    publicationState: outcome.publicationState,
    publicationReasonCode: outcome.publicationReasonCode,
    synthValidationState: outcome.validationResult,
    advisoryReason: coherenceAdvisoryReason,
    withholdReason: coherenceWithholdReason,
    r6OutcomeReason,
    finalAnswer: _effectiveFinalAnswer.length > 0 ? _effectiveFinalAnswer : null,
    finalStatus,
    outputStatus,
    failureReason: sanitizedFailureCause,
    targetStatus,
    mirror,
    synthesizedOutputMode,
    hasBypassBug: outcome.hasBypassBug === true,
    synthesisRoute: _synthesisRoute,
    recommendationDirection: _recDir,
    recommendationStrength: _recStr,
    recommendationPosition: _recPos,
    advisoryRecoveryTriggered: _advRecov,
    publicationRecoveryTriggered: _pubRecov,
  }, sanitizedOutcome);
  if (_terminalWriteReceipt.disposition !== "committed") {
    return terminalWriteResult(outcome.sessionId, outcome.publicationState, _terminalWriteReceipt);
  }

  // [Fix 4] — synthesis_terminal_written: one definitive post-persistence audit
  // event emitted ONLY after persistTerminalTruthAtomic returns successfully.
  // Cannot fire twice: persistTerminalTruthAtomic is write-once (terminalStateLocked
  // guard throws on any second call). Fire-and-forget to avoid blocking the
  // finalization path on the audit write.
  void storage.createAuditLog({
    sessionId: outcome.sessionId,
    action: "synthesis_terminal_written",
    details: {
      publicationState: outcome.publicationState,
      finalStatus,
      outputStatus,
      finalAnswerHash: _effectiveFinalAnswer.length > 0
        ? hashText(_effectiveFinalAnswer)
        : null,
