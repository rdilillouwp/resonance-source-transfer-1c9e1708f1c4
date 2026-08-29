    // Task #2442 — non-blocking persistence assertion: warn if internal scaffold
    // artifacts reach the persist gate. The resolver is the primary enforcement
    // point; this is a secondary defence-in-depth signal only.
    if (gateBody && containsInternalArtifacts(gateBody)) {
      console.warn(
        `[PUBLIC-BOUNDARY] session=${outcome.sessionId} ` +
          `internal artifacts detected in persist-gate body — ` +
          `publicationState=${sanitizedOutcome.publicationState} ` +
          `bodyLength=${gateBody.length}`,
      );
    }

    const promptMeta: PromptMeta = {
      userInput: sanitizedOutcome.userInput ?? null,
      safetyBlocked: sanitizedOutcome.sourceAnswerType === "safety_refusal",
    };
    // routeFamily is propagated through resolveTerminalOutcome from the session
    // DB column at every callsite. Null means genuinely unclassified — A3 skips
    // automatically when routeFamily is not "personal_advisory_reflection".
    // No IO is performed here; the gate is O(n) string checks only.
    const routeFamily = sanitizedOutcome.routeFamily ?? null;

    // Build the optional A5 metadata so the gate can check withedCauses,
    // publicationReasonCode, and failureCause for withheld/failed states.
    const gateMeta: import("@shared/output-contract-gate").OutputContractStateMeta = {
      withheldCauses: withholdReason ?? null,
      publicationReasonCode: sanitizedOutcome.publicationReasonCode ?? null,
      failureCause: sanitizedFailureCause ?? null,
    };

    // CE-001-B — bypass the output-contract gate when the session already carries a
    // canonical withheld sentinel body with terminal authority.  Running the gate
    // on that sentinel produces NO_DELIVERY_CANDIDATE (correct gate behavior), but
    // the repair+force-withhold path then overwrites publicationReasonCode with
    // WITHHELD_OUTPUT_CONTRACT_GATE_FAILURE, replacing the already-authoritative
    // original reason code with a spurious gate-failure classification.
    const skipOutputContractForCanonicalWithhold =
      sanitizedOutcome.publicationState === "withheld" &&
      isCannedNoUsableAnswerEnvelope(gateBody ?? "");

    if (!skipOutputContractForCanonicalWithhold) {
    // Stage transition: output contract gate is starting.
    // Awaited so FinalizationLeaseLostError aborts before gate validation runs.
    await _setStage("output_contract_gate_start");
    const gateResult = validateOutputContract(
      gateBody,
      promptMeta,
      routeFamily,
      sanitizedOutcome.publicationState,
      gateMeta,
    );

    if (!gateResult.pass) {
      console.warn(
        `[FINAL-OUTPUT-QUALITY-GATE] session=${outcome.sessionId} ` +
        `publicationState=${sanitizedOutcome.publicationState} ` +
        `failedAssertions=${JSON.stringify(gateResult.failedAssertions)} — ` +
        `attempting bounded repair pass.`,
      );

      // Stage transition: output contract repair is about to run.
