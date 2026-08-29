            canonicalEligibleArtifactIds: _ocgEligIds,
            rejectedArtifacts: [],
            synthesisRequired: true,
            synthesisState: _ocgSynthesisState,
            providerExhausted: false,
            userCancelled: false,
            hardSafetyBlocked: false,
          });
          return _ocgElig.eligible ? decideCanonicalPublication(evidence) : ocgWithholdDecision;
        })();
        // Task #2445: also handle the renamed reason code
        // (TERMINALIZATION_EVIDENCE_INCOMPLETE replaced NO_APPLICABLE_PUBLICATION_PATH).
        // Both codes indicate an incomplete evidence inventory — fall back to the
        // OCG withhold decision rather than persisting a failed state.
        const finalDecision =
          decision.publicationClass === "runtime_failure" &&
          (decision.reasonCode === "NO_APPLICABLE_PUBLICATION_PATH" ||
            decision.reasonCode === "TERMINALIZATION_EVIDENCE_INCOMPLETE")
            ? ocgWithholdDecision
            : decision;
        const _cpaDecisionResult = await persistCanonicalPublicationDecision(storage, finalDecision, {
          sessionId: outcome.sessionId,
          routeFamily,
        });
        _writeReceiptNonBlocking(outcome.sessionId, "ocg_cpa_v1");
        return _cpaDecisionResult;
      }
      // Task #2304 — this force-withhold is an independent answer-discard
      // decision (repair pass failed to satisfy the output contract), so it
      // must be authorized through the single canonical contract rather than
      // nulling finalPublicAnswer on this module's own authority.
      authorizeAnswerDiscard(
        "repair_drift",
        "persist-terminal-outcome:output-contract-repair-failed",
        `failedAssertions=${repairGateResult.failedAssertions.join("+") || "unknown"}`,
      );
      const withholdMirror: typeof mirror = {
        ...mirror,
        publicationState: "withheld",
        publicationReasonCode: GATE_FAILURE_WITHHOLD_REASON,
        finalPublicAnswer: null,
        withholdReason: GATE_FAILURE_WITHHOLD_REASON,
        deliveryState: "withheld",
        terminalState: "FAILED",
        // Task #2379: non-locking idempotency sentinel — does NOT acquire the canonical lock.
        terminalWriteClaimed: true,
        governanceContractStampedAt: new Date().toISOString(),
        outputContractGateFailure: {
          failedAssertions: gateResult.failedAssertions,
          repairFailedAssertions: repairGateResult.failedAssertions,
        },
        // Task #1291 — standardized gate metadata field for admin audit log.
        outputContractGate: {
          pass: false,
          failedAssertions: gateResult.failedAssertions,
          repaired: false,
          repairFailedAssertions: repairGateResult.failedAssertions,
        },
      };
      // Mirror-consistency fix: also update the nested terminalOutcome block
      // so no field in the mirror contradicts the top-level withheld state.
      if (withholdMirror.terminalOutcome && typeof withholdMirror.terminalOutcome === "object") {
        (withholdMirror.terminalOutcome as Record<string, unknown>).publicationState = "withheld";
        (withholdMirror.terminalOutcome as Record<string, unknown>).publicationReasonCode = GATE_FAILURE_WITHHOLD_REASON;
        (withholdMirror.terminalOutcome as Record<string, unknown>).finalAnswer = null;
        // Use canonical withheldCauses array to match the structure written by
        // normal withheld outcomes (sanitizedOutcome.withheldCauses at line ~319).
        (withholdMirror.terminalOutcome as Record<string, unknown>).withheldCauses = [GATE_FAILURE_WITHHOLD_REASON];
      }
      if (withholdMirror.publicResponse && typeof withholdMirror.publicResponse === "object") {
        (withholdMirror.publicResponse as Record<string, unknown>).finalAnswer = null;
        (withholdMirror.publicResponse as Record<string, unknown>).outputStatus = "withheld";
      }
      // Flag OFF — legacy force-withhold (unchanged).
      const _withholdWriteReceipt = await persistSealedTerminalTruth(storage, {
        sessionId: outcome.sessionId,
        publicationState: "withheld",
        publicationReasonCode: GATE_FAILURE_WITHHOLD_REASON,
        synthValidationState: "WITHHELD",
        advisoryReason: null,
        withholdReason: GATE_FAILURE_WITHHOLD_REASON,
        finalAnswer: null,
        finalStatus: "knowledge_gap",
        outputStatus: "withheld",
        failureReason: `output_contract_gate_failure: ${repairGateResult.failedAssertions.join(", ")}`,
        targetStatus: "knowledge_gap",
        mirror: withholdMirror,
        synthesizedOutputMode: "preserve_and_mark_stale",
        hasBypassBug: outcome.hasBypassBug === true,
        synthesisRoute: _synthesisRoute,
        recommendationDirection: _recDir,
        recommendationStrength: _recStr,
        recommendationPosition: _recPos,
        advisoryRecoveryTriggered: _advRecov,
        publicationRecoveryTriggered: _pubRecov,
      }, sanitizedOutcome);
      if (_withholdWriteReceipt.disposition !== "committed") {
        return terminalWriteResult(outcome.sessionId, "withheld", _withholdWriteReceipt);
      }
      recordSessionAggregate({
        sessionId: outcome.sessionId,
        terminalState: "knowledge_gap",
        publicationState: "withheld",
      });
      _emitTransition(
        "withheld",
        "knowledge_gap",
        "finalization.gate_force_withhold",
        "output_contract_gate_repair_failed",
      );
      _writeReceiptNonBlocking(outcome.sessionId, "gate_force_withhold");
      return terminalWriteResult(outcome.sessionId, "withheld", _withholdWriteReceipt);
    }
    } else {
      console.info(
        `[FINAL-OUTPUT-QUALITY-GATE] session=${outcome.sessionId} canonical withheld no-usable-answer envelope already has terminal authority; skipping output-contract gate to preserve publicationReasonCode=${sanitizedOutcome.publicationReasonCode}.`,
      );
    }
  }

  // Task #1291 — stamp clean-pass gate metadata into the mirror so the admin
  // output audit log has a uniform outputContractGate field on every session,
  // regardless of which code path was taken (pass / repair / force-withhold).
  // Gate block runs above and only reaches here when gate passed on first check.
  mirror.outputContractGate = {
    pass: true,
    failedAssertions: [],
    repaired: false,
  };

  // Stage transition: output contract gate (pass path) is fully complete.
