  // string is sanitized" invariant.
  const sanitizedStandardOutput = outcome.standardOutput
    ? sanitizePublicOutput(outcome.standardOutput)
    : null;
  // Task #1255 §6 — normalize the empty-finalAnswer representation so
  // V1 mirror (null when empty) and V2 envelope (null when empty) are
  // byte-identical. Without this normalization the V2 envelope would
  // store "" while the V1 mirror stored null, which is a divergence by
  // the strict-parity invariant (asString-based normalization in the
  // assert helper would mask it as a false-pass).
  const normalizedFinalAnswer: string | null =
    finalAnswer.length > 0 ? finalAnswer : null;
  const sanitizedOutcome: TerminalOutcome = {
    ...outcome,
    finalAnswer: normalizedFinalAnswer,
    standardOutput: sanitizedStandardOutput,
    protocolOutput,
    userVisibleTitle: sanitizedTitle,
    userVisibleSummary: sanitizedSummary,
    failureCause: sanitizedFailureCause,
    advisoryCauses: sanitizedAdvisoryCauses,
    withheldCauses: sanitizedWithheldCauses,
  };

  // Task #1265 — publication-state invariant. Reject contradictory
  // (publicationState, body, reason-code, causes) triples BEFORE deriving
  // reason columns or running pipeline invariants. Throws on violation —
  // the chokepoint refuses to persist a terminal row that would surface
  // a `withheld_unspecified` reason (F-1) or a canned-envelope-as-advisory
  // body (F-2) in admin/audit views.
  assertValidPublicationOutcome(
    sanitizedOutcome,
    finalAnswer.length > 0 ? finalAnswer : null,
  );

  // BUG-001: Cross-field invariant — certificationStatus="certified" cannot coexist
  // with publicationState ∈ {"withheld","failed"} at the persist boundary.
  //
  // certificationStatus is derived here from qualityGatePassed in the AI blob — an
  // INDEPENDENT signal from publicationState. This is the SAME signal the cert generator
  // uses when V2 is OFF (certificate-generator.ts: qualityGatePassed ? "certified" : "needs_review").
  // The two signals can diverge: the quality gate may have passed during execution
  // (signalling "this output is certified-worthy") while a later gate (safety, content,
  // hardlock, force-fail) overrides the publication state to "withheld" or "failed".
  // In that scenario, the cert generator's BUG-001 display fix already maps the badge
  // to "needs_review" — this assertion enforces the same rule at the persistence boundary
  // so future refactors that change either signal in isolation cannot silently break the invariant.
  {
    const _aiQualityGatePassed: boolean | null =
      typeof _preWriteAi.qualityGatePassed === "boolean"
        ? (_preWriteAi.qualityGatePassed as boolean)
        : typeof _preWriteAi.qualityGateState === "string"
          ? (_preWriteAi.qualityGateState === "pass")
          : null;
    // Derive certificationStatus from the independent AI-blob signal, NOT from publicationState.
    // null _aiQualityGatePassed means the gate was never run (non-synthesized outcome) —
    // treat as non-certified so the assertion does not falsely fire on un-gated sessions.
    const _independentCertStatus = _aiQualityGatePassed === true ? "certified" : "needs_review";
    //
    // BUG-001: COERCE before asserting.
    // qualityGatePassed is set during execution. A later gate (safety, content, hardlock,
    // force-fail) may override publicationState to "withheld", "failed", or "advisory"
    // AFTER the quality gate already recorded "pass". Carrying the raw "certified" status
    // into the assertion would THROW at the terminal-write boundary — a worse failure mode
    // than normalizing. Coerce first so the status reflects the canonical publication
    // outcome, then assert the invariant on the normalized value.
    //
    // Task #2227 (Step 4): "advisory" is included so an Advisory result can NEVER carry a
    // "certified" certificationStatus (badge). The central invariant checker
    // (isCanonicalPublicationStateTuple) currently rejects advisory+finalStatus=certified
    // but NOT advisory+certificationStatus=certified; that checker lives in the unowned
    // shared/session-state-machine.ts, so this persist-boundary coerce is the enforcement
    // point for the advisory≠certified badge rule until that gap is closed by its owner.
    const _coercedCertStatus =
      _independentCertStatus === "certified" &&
      (sanitizedOutcome.publicationState === "withheld" ||
        sanitizedOutcome.publicationState === "advisory" ||
        sanitizedOutcome.publicationState === "failed")
        ? "needs_review"
        : _independentCertStatus;
    if (_coercedCertStatus !== _independentCertStatus) {
      console.warn(
        `[BUG-001][CERT-COERCE] session=${sanitizedOutcome.sessionId}: ` +
        `certificationStatus coerced "certified" → "needs_review" because ` +
        `publicationState="${sanitizedOutcome.publicationState}" ` +
        `(qualityGatePassed=true but publication was suppressed by a later gate).`,
      );
    }
    // C-3: Pass extractionFailed so the assertion enforces the hard gate at
    // the persistence write boundary as defense-in-depth.
    assertCanonicalPublicationStateTuple("persist-terminal-outcome", {
      publicationState: sanitizedOutcome.publicationState,
      certificationStatus: _coercedCertStatus,
      extractionFailed: sanitizedOutcome.extractionFailed === true,
    });
  }

  // Task #1915 — mark routing trace complete at finalization. Includes finalRoute
  // sourced from the pre-fetched _preWriteAi (no extra DB query) to guarantee
  // finalRoute is explicitly set at the single terminal chokepoint.
  // Fire-and-forget: missing trace is non-critical. Covers both sequential and
  // IIFE execution paths since both ultimately call persistTerminalOutcome.
  //
  // Hardening: if no initial trace was written (traceVersion !== 1 — e.g. the
  // session went through the low-depth branch before Task #1915 fully landed,
  // or an initial write was skipped), seed all required base fields so the
  // stored trace is never a partial object missing traceVersion, signals, etc.
  const _preWriteRdt = (_preWriteAi.routingDecisionTrace as Record<string, unknown> | null | undefined) ?? {};
  const _traceHasBase = _preWriteRdt.traceVersion === 1;
  const _terminalFinalRoute = (_preWriteRdt.finalRoute as string | null | undefined) ?? null;
  storage.mergeRoutingDecisionTrace(sanitizedOutcome.sessionId, {
    ...(_traceHasBase ? {} : buildMissingTraceSeed()),
    traceComplete: true,
    timestamp: new Date().toISOString(),
    ...(typeof _terminalFinalRoute === "string" && _terminalFinalRoute.length > 0
      ? { finalRoute: _terminalFinalRoute }
      : {}),
  }).catch((e: unknown) => console.warn(
    `[ROUTING-TRACE] traceComplete write failed for session ${sanitizedOutcome.sessionId}:`,
    e instanceof Error ? e.message : String(e),
  ));

  // CRITICAL (Task #1048 round-4 fix): derive advisory_reason / withhold_reason
  // from the SANITIZED envelope, not the raw outcome. These columns are
  // user-facing (admin UI + audit views surface them), so unsanitized
  // BLOCK_* markers in advisoryCauses[0] / withheldCauses[0] would otherwise
  // leak straight into persistence — violating the master spec's "every
  // persisted user-facing string is sanitized" invariant.
  const { advisoryReason, withholdReason } = deriveReasonColumns(sanitizedOutcome);

  // Fix 1 — V2 COHERENCE INVARIANT ENFORCEMENT.
  // assertCoherenceInvariant verifies that (publicationState, advisoryReason,
  // withholdReason) is structurally coherent before any DB write can proceed.
  // This is the guard that was absent from the V2 path: the legacy path enforced
  // it inside coherence-resolver.ts:finalize(), but V2 dispatched directly to
  // this function without calling assertCoherenceInvariant. Now it runs here,
  // at the sole V2 write chokepoint, for every non-failed terminal outcome.
  // "failed" is excluded because assertCoherenceInvariant handles only
  // certified|advisory|withheld (which is the PublicationState type). Failed
  // outcomes carry neither an advisoryReason nor a withholdReason — the
  // structural check would be vacuously satisfied but the type cast would be
  // incorrect. Failed outcomes are validated by assertValidPublicationOutcome
  // (called above) which enforces their own invariants (failureCause/reasonCode).
  if (
    sanitizedOutcome.publicationState === "certified" ||
    sanitizedOutcome.publicationState === "advisory" ||
    sanitizedOutcome.publicationState === "withheld"
  ) {
    assertCoherenceInvariant({
      publicationState: sanitizedOutcome.publicationState,
      advisoryReason: (advisoryReason ?? null) as import("../../../../shared/coherence-contract").AdvisoryReason | null,
      withholdReason: (withholdReason ?? null) as import("../../../../shared/coherence-contract").WithholdReason | null,
    });
  }

  // Task #1404 — MASTER_COHERENCE_V1 integration for the V2 persist path.
  // When the flag is ON, override the cause-string advisory/withhold reason with
  // canonical AdvisoryReason / WithholdReason enum values (matching the coherence
  // contract spec) and derive r6OutcomeReason from the publicationReasonCode.
  // When the flag is OFF, fall back to the pre-existing cause-string derivation
  // (unchanged behavior).
  let coherenceAdvisoryReason = advisoryReason;
  let coherenceWithholdReason = withholdReason;
  let r6OutcomeReason: string | null = null;
  if (featureFlags.masterCoherenceV1) {
    const rc = outcome.publicationReasonCode as string;
    if (outcome.publicationState === "advisory") {
      if (rc === "ADVISORY_AMBIGUITY_ROUTED" || rc === "ADVISORY_TRUST_DEGRADED") {
        coherenceAdvisoryReason = "publication_boundary_only";
        r6OutcomeReason = "passed";
      } else if (rc === "ADVISORY_R6_FIELD_PROJECTION_GAP") {
        coherenceAdvisoryReason = "structural_validation_only";
        r6OutcomeReason = "schema_mismatch";
      } else {
        coherenceAdvisoryReason = "structural_validation_only";
        r6OutcomeReason = "passed";
      }
    } else if (outcome.publicationState === "withheld") {
      if (rc === "WITHHELD_SAFETY_REFUSAL" || rc === "WITHHELD_DECISION_ENFORCEMENT") {
        coherenceWithholdReason = "safety";
      } else if (rc === "WITHHELD_CROSS_PHASE_CONTRADICTION") {
        coherenceWithholdReason = "contradiction";
      } else if (
        rc === "WITHHELD_MISSING_CORE_OUTPUT" ||
        rc === "WITHHELD_EMPTY_OR_INVALID" ||
        rc === "WITHHELD_CLARIFICATION_REQUEST"
      ) {
        // Task #2854: H10 (zero viable synthesis candidates) stamps
        // noUsableAnswerReason.code="NO_VIABLE_PHASE_CANDIDATES" in
        // withheldCauses[0] before calling writeCanonicalTerminalStatus. Preserve
        // that specific code as the DB withhold_reason so SQL operators can
        // distinguish H10 sessions from generic empty/invalid withholds without
        // inspecting the raw adaptiveIntelligence blob. All other sessions in this
        // bucket continue to map to "missing_core_content".
        const _firstWithheldCause = outcome.withheldCauses[0];
        coherenceWithholdReason = _firstWithheldCause === "NO_VIABLE_PHASE_CANDIDATES"
          ? _firstWithheldCause
          : "missing_core_content";
      } else if (rc === "WITHHELD_OUTPUT_CONTRACT_GATE_FAILURE") {
        coherenceWithholdReason = "malformed_output";
      } else {
        coherenceWithholdReason = withholdReason ?? "other";
      }
      r6OutcomeReason = "passed";
    } else {
      r6OutcomeReason = "passed";
