        };
        if (isDegradedSoftDemote && !priorDegraded.includes(currentPhase.id)) {
          patchPayload.degradedGroundingPhaseIds = [...priorDegraded, currentPhase.id];
        }
        await patchAdaptiveIntelligence(sessionId, patchPayload);
      } catch (spineErr: unknown) {
        const spineErrMsg = spineErr instanceof Error ? spineErr.message : String(spineErr);
        // Task #1957: use PAR-aware phase classification in the error path as well.
        // _spineCanonicalAuth is hoisted before the try; fall back to plain
        // isRequiredPhase if getCachedSession threw before it could be computed.
        const phaseRequired = (_spineCanonicalAuth !== null)
          ? isRequiredPhaseForRoute(currentPhase.id, _spineCanonicalAuth)
          : isRequiredPhase(currentPhase.id);
        if (phaseRequired) {
          phaseEnforcementFailed = true;
          console.error(`[SPINE-INTEGRITY-GATE] Session ${sessionId} phase ${currentPhase.id}: Enforcement gate error on REQUIRED phase — MERGE_SKIPPED — ${spineErrMsg.slice(0, 200)}`);
          const failRecord = {
            passed: false,
            enforcement_verdict: "fail",
            error: spineErrMsg.slice(0, 200),
            phaseId: currentPhase.id,
            timestamp: Date.now(),
          };
          try {
            const errSpineSession = await getCachedSession(sessionId);
            const errSpineAI = (errSpineSession?.adaptiveIntelligence as AdaptiveIntelligenceShape) || {};
            const errSpineHistory = (errSpineAI.spineIntegrityHistory as Array<Record<string, unknown>>) || [];
            await patchAdaptiveIntelligence(sessionId, {
              spineIntegrityResult: failRecord,
              spineIntegrityHistory: [...errSpineHistory, failRecord],
            });
          } catch (spineUpdateErr) {
            console.warn(`[SPINE-INTEGRITY] Session ${sessionId} phase ${currentPhase.id}: Failed to persist spineIntegrityResult to adaptive intelligence — error will not be visible in admin:`, spineUpdateErr instanceof Error ? spineUpdateErr.message : String(spineUpdateErr));
          }
        } else {
          console.warn(`[SPINE-INTEGRITY] Session ${sessionId} phase ${currentPhase.id}: Integrity check error on optional phase (fail-open) — ${spineErrMsg.slice(0, 200)}`);
        }
      }
    }

    // The retry manager has already exhausted initial-envelope retries. Route
    // this required semantic contract failure through the existing controlled
    // withhold classifier instead of allowing a later verifier to recast it
    // as a provider/infrastructure problem.
    if (
      result.hardlockReason?.startsWith("REQUIRED_PHASE_CONTRACT_VALIDATION:") &&
      isRequiredPhase(currentPhase.id)
    ) {
      const { RequiredPhaseContractValidationError } = await import("./phase-loop-error-classifier");
      throw new RequiredPhaseContractValidationError(
        currentPhase.id,
        "cognitive_assessment_missing_or_invalid",
        result.hardlockReason,
      );
    }

    if (currentPhaseIndex > 0) {
      // Task #1984: Settlement barrier — created BEFORE the try block so the finally
      // clause can always resolve it even if try throws before any set() call.
      // The barrier is only created for PAR synthesis phases where finalizeSession
      // could race with the semantic enforcement decision.
      const _isParSynthSettlementPhase =
        PAR_OPTIONAL_SYNTHESIS_PHASES.has(currentPhase.id) &&
        (session?.adaptiveIntelligence as AdaptiveIntelligenceShape | null | undefined)?.lockedRouteFamily === "personal_advisory_reflection";
      let _settlementBarrierResolve: (() => void) | null = null;
      if (_isParSynthSettlementPhase) {
        let _barrierResolve!: () => void;
        const _barrier = new Promise<void>((res) => { _barrierResolve = res; });
        _parSynthSettlementBarriers.set(sessionId, _barrier);
        _settlementBarrierResolve = _barrierResolve;
        logSessionEvent(sessionId, "par_optional_synthesis_phase_detected", {
          phaseId: currentPhase.id,
          lockedRouteFamily: "personal_advisory_reflection",
          settlementBarrierCreated: true,
        }).catch(() => { /* non-fatal */ });
      }

      // Task #1957: hoisted before try so catch/finally blocks can access
      // PAR-aware phase classification and the generation-fenced audit writer.
      let _semCanonicalAuth: CanonicalRouteAuthority | null = null;
      // Deferred until the settlement barrier's finally block has run. This
      // keeps a required semantic failure on the structured route-withhold
      // path rather than letting the local verifier catch recast it as infra.
      let _requiredSemanticContractFailure: Error | null = null;
      const _logSemanticExecutionEvent = (
        action: string,
        details: Record<string, unknown>,
      ): Promise<void> => logGenerationFencedWorkerEvent(
        sessionId,
        _capturedRouteGeneration,
        action,
        details,
      );
      try {
        // ROOT-CAUSE NOTE (session 73 / phase_16 duplicate verify):
        // `runInterPhaseSemanticVerification` was observed to be called twice
        // for the same phase output ~90 seconds apart. The session lock
        // (`storage.tryAcquireSessionLock`) is in-process only (an in-memory
        // Set), so it does not protect against a second `advanceSession` call
        // that arrives after a server restart or after the first call releases
        // the lock at the end of its finally block. Under those conditions the
        // entire phase-completion block — including this semantic verify path —
        // runs again for the same phase output.
        //
        // Two-layer idempotency guard is in place:
        // 1. DURABLE (DB-backed, cross-restart): checked below using phaseOutputHash
        //    + semanticVerdict stored in the phaseExecutions row. If both match,
        //    the result is reconstructed from the DB and no AI call is made.
        // 2. IN-PROCESS (concurrent duplicates, same process): the Promise cache
        //    inside `runInterPhaseSemanticVerification` (keyed by
        //    sessionId + phaseId + SHA-256(fullOutput)) ensures concurrent calls
        //    share one execution. See server/lib/runtime/semantic-verifier.ts.
        //
        // The second call to `runInterPhaseSemanticVerification` below (line
        // retryVerification) uses `retryResult.output`, which is genuinely new
        // content after a coherence-correction rerun, so it produces a
        // different idempotency key and is always allowed through both layers.
        const {
          runInterPhaseSemanticVerification,
          isSemanticRepairableResult,
          buildCanonicalSemanticVerificationContext,
        } = await import("./semantic-verifier");
        const priorOutputSummary = Object.values(priorOutputs).filter(v => typeof v === "string").join("\n---\n");
        const totalPhasesInRoute = phases.length;
        const phaseOrderForVerification = phases.map(phase => phase.id);
        const semanticVerificationStartedAt = Date.now();
        let semanticManifestHash: string | null = null;

        // Task #1984: PAR+synthesis-phase policy context — hoisted BEFORE the
        // durable-idempotency check so it is available in both branches (cache-hit and
        // fresh-verification) AND at the phaseRequiredForSemantic check below.
        // lockedRouteFamily is immutable after governor initialization; reading from
        // session.adaptiveIntelligence here is safe.
        const _verifyAI = (session?.adaptiveIntelligence as AdaptiveIntelligenceShape) || {};
        const _verifyLockedFamily = typeof _verifyAI.lockedRouteFamily === "string" ? _verifyAI.lockedRouteFamily : null;
        const _isPARVerify = _verifyLockedFamily === "personal_advisory_reflection";
        const _isParSynthPhase = PAR_OPTIONAL_SYNTHESIS_PHASES.has(currentPhase.id);
        const _parPolicyCtx = {
          lockedRouteFamily: _verifyLockedFamily,
          isSynthesisPackagingPhase: _isParSynthPhase,
          isParOptionalSynthesisPhase: _isParSynthPhase && _isPARVerify,
        };

        // --- DURABLE IDEMPOTENCY PRE-CHECK ---
        // Compute the full-output hash (same algorithm as proof/step-hash hashText).
        const currentOutputHash = hashText(result.output);

        // Task #1984: PAR policy context for the rerun call — hoisted before the
        // durable idempotency if/else so it is in scope in the rerun block regardless
        // of which branch runs. lockedRouteFamily is stable (immutable post-governor).
        const _hoistedVerifyAI = (session?.adaptiveIntelligence as AdaptiveIntelligenceShape) || {};
        const _hoistedLockedFamily = typeof _hoistedVerifyAI.lockedRouteFamily === "string" ? _hoistedVerifyAI.lockedRouteFamily : null;
        const _hoistedIsParSynthPhase = PAR_OPTIONAL_SYNTHESIS_PHASES.has(currentPhase.id);
        const _parPolicyCtxForRerun: import("./semantic-verifier").ParPolicyContext = {
          lockedRouteFamily: _hoistedLockedFamily,
          isSynthesisPackagingPhase: _hoistedIsParSynthPhase,
          isParOptionalSynthesisPhase: _hoistedIsParSynthPhase && _hoistedLockedFamily === "personal_advisory_reflection",
        };

        const existingExecsForIdempotency = await storage.getPhaseExecutions(sessionId);
        const existingExecForIdempotency = existingExecsForIdempotency.find(pe => pe.phaseId === currentPhase.id);
        let semanticResult: import("./semantic-verifier").SemanticVerificationResult;
        if (
          existingExecForIdempotency?.semanticVerdict &&
          existingExecForIdempotency?.phaseOutputHash === currentOutputHash
        ) {
          // Same output was already verified in a prior run (cross-restart duplicate).
          // Reconstruct from DB fields and skip the AI call.
          const cachedVerdict = existingExecForIdempotency.semanticVerdict as import("./semantic-verifier").SemanticVerdict;
          const cachedScore = existingExecForIdempotency.coherenceScore;
          if (cachedVerdict === "unavailable") {
            semanticResult = {
              availability: "unavailable",
              verdict: "unavailable",
              reason: "Duplicate completion signal — verifier was previously unavailable",
              unavailableReason: "provider_error",
              degradation: {
                used: true,
                reason: "Duplicate completion signal restored prior verifier-unavailable result",
                layer: "semantic-verifier.verification",
                severity: "required",
                phaseId: currentPhase.id,
                timestamp: Date.now(),
              },
            };
          } else if (cachedVerdict === "skip") {
            semanticResult = {
              availability: "skipped",
              verdict: "skip",
              reason: "Duplicate completion signal — verifier was previously skipped",
            };
          } else if (
            (cachedVerdict === "pass" || cachedVerdict === "repairable" || cachedVerdict === "major_failure") &&
            typeof cachedScore === "number"
          ) {
            semanticResult = {
              availability: "available",
              coherenceScore: cachedScore,
              contradictionDetected: false,
              unsupportedInference: false,
              verdict: cachedVerdict,
              reason: "Duplicate completion signal — result restored from prior verification run",
            };
          } else {
            semanticResult = {
              availability: "unavailable",
              verdict: "unavailable",
              reason: "Duplicate completion signal — prior verifier receipt lacks a valid semantic score",
              unavailableReason: "schema_validation_error",
              degradation: {
                used: true,
                reason: "Duplicate completion signal restored a legacy verifier receipt without a valid semantic score",
                layer: "semantic-verifier.verification",
                severity: "required",
                phaseId: currentPhase.id,
                timestamp: Date.now(),
              },
            };
          }
          console.log(
            `[SEMANTIC-VERIFY-SKIPPED-DUPLICATE] Session ${sessionId} phase ${currentPhase.id}: ` +
            `durable idempotency guard activated — phaseOutputHash=${currentOutputHash.slice(0, 16)} already has ` +
            `semanticVerdict=${cachedVerdict} stored in DB. Skipping re-verification.`,
          );
          await logSessionEvent(sessionId, "semantic_verify_skipped_duplicate", {
            phaseId: currentPhase.id,
            outputHash: currentOutputHash.slice(0, 16),
            cachedVerdict,
            cachedCoherence: cachedScore ?? null,
            reason: "duplicate_completion_signal_cross_restart",
          });
        } else {
          const canonicalContext = buildCanonicalSemanticVerificationContext({
            currentPhaseId: currentPhase.id,
            currentOutput: result.output,
            priorOutputs,
            phaseOrder: phaseOrderForVerification,
            userInput,
          });
          semanticManifestHash = canonicalContext.ok ? canonicalContext.context.manifestHash : null;
          // The completed phase result has already passed the executor's
          // structural path. Record only stable hashes and context metadata
          // before inspection; raw output/user input never enters the receipt.
          await _logSemanticExecutionEvent("semantic_verification_checkpoint", {
            receiptVersion: "semantic-verifier-v1",
            phaseId: currentPhase.id,
            originalArtifactHash: currentOutputHash,
            dependencyManifestHash: semanticManifestHash,
            contextAvailable: canonicalContext.ok,
            contextUnavailableReason: canonicalContext.ok ? null : canonicalContext.unavailableReason,
          });
          // Not a durable duplicate — run verification normally (in-process cache also applies).
          // Task #1752 — pass userApiKey only when the session provider is "openai" so
          // BYOK OpenAI sessions are billed to the user key. Anthropic/Gemini BYOK keys
          // cannot authenticate against OpenAI and must not be forwarded here.
          // _parPolicyCtx is hoisted above — no need to redeclare here.
          semanticResult = await runInterPhaseSemanticVerification(
            sessionId,
            currentPhase.id,
            result.output,
            priorOutputSummary,
            userInput,
            totalPhasesInRoute,
            provider === "openai" ? userApiKey : undefined,
            _parPolicyCtx,
            signal,
            canonicalContext,
          );
          throwIfAbortRequested(signal, `semantic-verifier.initial-complete:${currentPhase.id}`);
        }

        // A repair is a separate, receipt-backed artifact: never call executePhase
        // again here, because that would mutate the original phase checkpoint before
        // the replacement has independently passed both validators.
        const originalSemanticResult = semanticResult;
        const originalSemanticOutput = result.output;
        const originalSemanticOutputHash = hashText(originalSemanticOutput);
        if (isSemanticRepairableResult(semanticResult) && originalSemanticOutput) {
          try {
            const originalCanonicalContext = buildCanonicalSemanticVerificationContext({
              currentPhaseId: currentPhase.id,
              currentOutput: originalSemanticOutput,
              priorOutputs,
              phaseOrder: phaseOrderForVerification,
              userInput,
            });
            const phaseExecsForRepair = await storage.getPhaseExecutions(sessionId);
            const originalPhaseExecution = phaseExecsForRepair.find(pe =>
              pe.phaseId === currentPhase.id &&
              pe.phaseOutputHash === originalSemanticOutputHash,
            );
            const planId = typeof ctx.executionPlanId === "string" ? ctx.executionPlanId.trim() : "";
            const planRevision = ctx.executionPlanRevision;

            if (!originalCanonicalContext.ok || !originalPhaseExecution || !planId ||
                !Number.isInteger(planRevision) || !planRevision || planRevision < 1) {
              await _logSemanticExecutionEvent("semantic_repair_retained_original", {
                phaseId: currentPhase.id,
                originalArtifactHash: originalSemanticOutputHash,
                reason: !originalCanonicalContext.ok
                  ? "original_canonical_context_unavailable"
                  : !originalPhaseExecution ? "original_phase_execution_unavailable" : "plan_scope_unavailable",
              });
            } else {
              // A sealed receipt wins before any provider work. This is both the
              // restart recovery path and the competing-repair exclusion path.
              const existingRepair = await storage.resolveCanonicalSemanticRepairAttempt({
                sessionId, planId, planRevision,
                routeExecutionGeneration: _capturedRouteGeneration,
                phaseId: currentPhase.id,
                originalPhaseOutputHash: originalSemanticOutputHash,
              });
              if (existingRepair.status === "found") {
                const proof = existingRepair.repairAttempt.repairProof as Record<string, unknown>;
                semanticResult = {
                  availability: "available",
                  verdict: "pass",
                  coherenceScore: typeof proof.verifierCoherenceScore === "number"
                    ? proof.verifierCoherenceScore : 10,
                  contradictionDetected: false,
                  unsupportedInference: false,
                  reason: "Accepted semantic repair rehydrated from canonical receipt",
                };
                result = {
                  ...result,
                  output: existingRepair.repairAttempt.repairContent,
                };
                await _logSemanticExecutionEvent("semantic_repair_reused", {
                  phaseId: currentPhase.id,
                  originalArtifactHash: originalSemanticOutputHash,
                  repairOutputHash: existingRepair.repairAttempt.repairOutputHash,
                });
              } else if (existingRepair.status === "invalid") {
                await _logSemanticExecutionEvent("semantic_repair_retained_original", {
                  phaseId: currentPhase.id,
                  originalArtifactHash: originalSemanticOutputHash,
                  reason: existingRepair.reason,
                });
              } else {
                 // A repair candidate is new provider work. Check the composed
                 // session/generation abort signal at the dispatch boundary so
                 // a terminal owner cannot leave a late repair call running.
                 throwIfAbortRequested(signal, `semantic-rerun.before-execute:${currentPhase.id}`);
                const { generateSemanticRepairCandidate } = await import("./semantic-repair-candidate");
                const candidate = await generateSemanticRepairCandidate({
                  phaseContext: ctx,
                  originalOutput: originalSemanticOutput,
                  semanticFinding: originalSemanticResult.reason,
                });
              if (!candidate.validation.passed || !candidate.artifactTextValid) {
                await _logSemanticExecutionEvent("semantic_repair_retained_original", {
                  phaseId: currentPhase.id,
                  originalArtifactHash: originalSemanticOutputHash,
                  reason: "candidate_validation_failed",
                  validatorPassed: candidate.validation.passed,
                  artifactTextValid: candidate.artifactTextValid,
                });
              } else {
                const candidateCanonicalContext = buildCanonicalSemanticVerificationContext({
                  currentPhaseId: currentPhase.id,
                  currentOutput: candidate.output,
                  priorOutputs,
                  phaseOrder: phaseOrderForVerification,
                  userInput,
                });
                const sameDependencies = candidateCanonicalContext.ok &&
                  JSON.stringify(candidateCanonicalContext.context.dependencyArtifacts) ===
                    JSON.stringify(originalCanonicalContext.context.dependencyArtifacts);
                if (!candidateCanonicalContext.ok || !sameDependencies) {
                  await _logSemanticExecutionEvent("semantic_repair_retained_original", {
                    phaseId: currentPhase.id,
                    originalArtifactHash: originalSemanticOutputHash,
                    reason: !candidateCanonicalContext.ok
                      ? "candidate_canonical_context_unavailable"
                      : "dependency_manifest_changed",
                  });
                } else {
                  const candidateVerification = await runInterPhaseSemanticVerification(
                    sessionId,
                    currentPhase.id,
                    candidate.output,
                    priorOutputSummary,
                    userInput,
                    totalPhasesInRoute,
                    provider === "openai" ? userApiKey : undefined,
                    _parPolicyCtx,
                    signal,
                    candidateCanonicalContext,
                  );
                  if (candidateVerification.availability !== "available" ||
                      candidateVerification.verdict !== "pass") {
                    await _logSemanticExecutionEvent("semantic_repair_retained_original", {
                      phaseId: currentPhase.id,
                      originalArtifactHash: originalSemanticOutputHash,
                      reason: "candidate_semantic_verification_failed",
                      candidateAvailability: candidateVerification.availability,
                      candidateVerdict: candidateVerification.verdict,
                    });
                  } else {
                    const candidateOutputHash = hashText(candidate.output);
                    const repairAttemptId = `semantic-repair-${originalSemanticOutputHash.slice(0, 16)}-${candidateOutputHash.slice(0, 16)}`;
                    const committedRepair = await storage.commitSemanticRepairAttempt({
                      sessionId,
                      planId,
                      planRevision,
                      routeExecutionGeneration: _capturedRouteGeneration,
                      phaseId: currentPhase.id,
                      phaseExecutionId: originalPhaseExecution.id,
                      repairAttemptId,
                      originalPhaseOutputHash: originalSemanticOutputHash,
                      repairContent: candidate.output,
                      repairOutputHash: candidateOutputHash,
                      repairProof: {
                        // Historical verifier outcome belongs to provenance;
                        // it must not drive post-acceptance enforcement.
                        originalVerifierVerdict: originalSemanticResult.verdict,
                        originalVerifierAvailability: originalSemanticResult.availability,
                        originalVerifierCoherenceScore: originalSemanticResult.availability === "available"
                          ? originalSemanticResult.coherenceScore : null,
                        verifierVerdict: candidateVerification.verdict,
                        verifierCoherenceScore: candidateVerification.coherenceScore,
                        originalManifestHash: originalCanonicalContext.context.manifestHash,
                        candidateManifestHash: candidateCanonicalContext.context.manifestHash,
                        dependencyManifest: originalCanonicalContext.context.dependencyArtifacts,
                      },
                      validator: {
                        passed: candidate.validation.passed,
                        hardlocked: candidate.validation.hardlocked,
                        ruleResults: candidate.validation.rules.map(rule => ({
                          ruleId: rule.ruleId, passed: rule.passed, severity: rule.severity,
                        })),
                      },
                      provenance: {
                        provider: candidate.provider,
                        model: candidate.model,
                        candidateOutputHash,
                      },
                      safeMetadata: {
                        semanticRepair: true,
                        candidateManifestHash: candidateCanonicalContext.context.manifestHash,
                      },
                    });
                    // The durable phase row remains the original checkpoint. Only
                    // this in-memory result advances through the normal merge path.
                    const acceptedRepair = committedRepair.repairAttempt;
                    result = {
                      ...result,
                      output: acceptedRepair.repairContent,
                      validatorResults: candidate.validation,
                      provider: candidate.provider,
                      model: candidate.model,
                    };
                    // Downstream enforcement, semantic history, prerequisites,
                    // and synthesis must describe the accepted bytes. The
                    // original verifier result remains in originalSemanticResult
                    // and is persisted only as historical repair provenance.
                    semanticResult = acceptedRepair.repairOutputHash === candidateOutputHash
                      ? candidateVerification
                      : {
                        availability: "available",
                        verdict: "pass",
                        coherenceScore: typeof (acceptedRepair.repairProof as Record<string, unknown>).verifierCoherenceScore === "number"
                          ? (acceptedRepair.repairProof as Record<string, unknown>).verifierCoherenceScore as number : 10,
                        contradictionDetected: false,
                        unsupportedInference: false,
                        reason: "Concurrent accepted semantic repair rehydrated from canonical receipt",
                      };
                    await _logSemanticExecutionEvent("semantic_repair_accepted", {
                      phaseId: currentPhase.id,
                      originalArtifactHash: originalSemanticOutputHash,
                      repairOutputHash: candidateOutputHash,
                    });
                  }
                }
              }
              }
            }
          } catch (repairErr: unknown) {
            // A repair failure is deliberately fail-closed to the original
            // artifact; this includes a generation/plan fence conflict.
            await _logSemanticExecutionEvent("semantic_repair_retained_original", {
              phaseId: currentPhase.id,
              originalArtifactHash: originalSemanticOutputHash,
              reason: "repair_commit_or_generation_failed",
              errorClass: repairErr instanceof Error ? repairErr.name : "unknown",
            }).catch(() => { /* original artifact remains authoritative */ });
          }
        }

        throwIfAbortRequested(signal, `semantic-verifier.before-persist:${currentPhase.id}`);
        const phaseExecsForSemantic = await storage.getPhaseExecutions(sessionId);
        const currentPhaseExec = phaseExecsForSemantic.find(pe => pe.phaseId === currentPhase.id);
        if (currentPhaseExec) {
          // Also persist the verified output hash so cross-restart durable idempotency
          // check (above) can detect a duplicate completion on the same output.
          // semanticResult is the verdict for the immutable original checkpoint.
          // A committed repair has its own receipt and must never overwrite that
          // checkpoint hash or semantic snapshot.
          const verifiedOutputHash = originalSemanticOutputHash;
          await storage.updatePhaseExecution(
            currentPhaseExec.id,
            currentPhaseExec.status,
            currentPhaseExec.retries,
            undefined, undefined, undefined, undefined,
            verifiedOutputHash,
            undefined, undefined, undefined,
            originalSemanticResult.availability === "available" ? originalSemanticResult.coherenceScore : null,
            originalSemanticResult.verdict,
            "canonical",
            _capturedRouteGeneration,
          );
          throwIfAbortRequested(signal, `semantic-verifier.after-persist:${currentPhase.id}`);
        }

        if (
          semanticResult.availability === "available" &&
          (semanticResult.verdict === "repairable" || semanticResult.verdict === "major_failure")
        ) {
          const severity = semanticResult.verdict === "major_failure" ? "critical" : "warning";
          await _logSemanticExecutionEvent(`semantic_verification_${semanticResult.verdict}`, {
            phaseId: currentPhase.id,
            coherenceScore: semanticResult.coherenceScore,
            contradictionDetected: semanticResult.contradictionDetected,
            unsupportedInference: semanticResult.unsupportedInference,
            reason: semanticResult.reason,
            phaseRerunAttempted: false,
          });
          const currentAIForDegraded = (await getCachedSession(sessionId))?.adaptiveIntelligence as AdaptiveIntelligenceShape || {};
          await patchAdaptiveIntelligence(sessionId, {
            degradedSubsystems: {
              ...(currentAIForDegraded.degradedSubsystems as Record<string, unknown> || {}),
              semanticCoherence: {
                degraded: true,
                severity,
                reason: `Phase ${currentPhase.id}: coherence=${semanticResult.coherenceScore}/10, verdict=${semanticResult.verdict}, ${semanticResult.reason}`,
                timestamp: Date.now(),
              },
            },
          });
        } else if (semanticResult.availability === "unavailable") {
          await _logSemanticExecutionEvent("semantic_verification_unavailable", {
            phaseId: currentPhase.id,
            unavailableReason: semanticResult.unavailableReason,
            reason: semanticResult.reason,
            phaseRerunAttempted: false,
          });
          const currentAIForUnavailable = (await getCachedSession(sessionId))?.adaptiveIntelligence as AdaptiveIntelligenceShape || {};
          await patchAdaptiveIntelligence(sessionId, {
            degradedSubsystems: {
              ...(currentAIForUnavailable.degradedSubsystems as Record<string, unknown> || {}),
              semanticVerifier: {
                degraded: true,
                severity: "required",
                reason: `Phase ${currentPhase.id}: ${semanticResult.reason}`,
                timestamp: Date.now(),
              },
            },
          });
        }

        const semanticCoherenceScore = semanticResult.availability === "available"
          ? semanticResult.coherenceScore
          : null;
        throwIfAbortRequested(signal, `semantic-verifier.before-complete-event:${currentPhase.id}`);
        await _logSemanticExecutionEvent("semantic_verification_complete", {
          receiptVersion: "semantic-verifier-v1",
          phaseId: currentPhase.id,
          // This receipt describes the verifier's original checkpoint verdict,
          // even when the in-memory artifact has subsequently been repaired.
          originalArtifactHash: originalSemanticOutputHash,
          dependencyManifestHash: semanticManifestHash,
          durationMs: Date.now() - semanticVerificationStartedAt,
          provider: "openai",
          coherenceScore: semanticCoherenceScore,
          verdict: originalSemanticResult.verdict,
          availability: originalSemanticResult.availability,
          contradictionDetected: originalSemanticResult.availability === "available"
            ? originalSemanticResult.contradictionDetected
            : null,
          unsupportedInference: originalSemanticResult.availability === "available"
            ? originalSemanticResult.unsupportedInference
            : null,
        });

        // Task #1984: PAR-aware required-phase check. _emptyOutputAuth carries
        // lockedRouteFamily from session.adaptiveIntelligence (immutable after
        // governor init). isRequiredPhaseForRoute returns false for PAR synthesis
        // phases (phase_19/23/24) — they must not trigger enforcement failure on
        // personal_advisory_reflection sessions. Without this fix, phase_19 grief
        // output structural divergence (expected during packaging) would register as
        // phaseRequiredForSemantic=true, setting semanticPassed=false and
        // enforcementVerdict="degraded" even when the session is advisory-safe.
        const phaseRequiredForSemantic = isRequiredPhaseForRoute(currentPhase.id, _emptyOutputAuth);
        const semanticPassed = semanticResult.availability === "available" && (
          semanticResult.verdict === "pass" ||
          (semanticResult.verdict === "repairable" && !phaseRequiredForSemantic)
        );
        const enforcementVerdict = semanticResult.availability === "available" && semanticResult.verdict === "pass" ? "pass"
          : semanticResult.availability === "available" && semanticResult.verdict === "major_failure" ? "fail"
          : semanticResult.availability === "available" && semanticResult.verdict === "repairable" && phaseRequiredForSemantic ? "degraded"
          : "degraded";
        const semRecord = {
          passed: semanticPassed,
          enforcement_verdict: enforcementVerdict,
          coherenceScore: semanticCoherenceScore,
          verdict: semanticResult.verdict,
          availability: semanticResult.availability,
          phaseId: currentPhase.id,
          timestamp: Date.now(),
        };
        const semSession = await getCachedSession(sessionId);
        const semAI = (semSession?.adaptiveIntelligence as AdaptiveIntelligenceShape) || {};
        const semHistory = (semAI.semanticValidationHistory as Array<Record<string, unknown>>) || [];
        await patchAdaptiveIntelligence(sessionId, {
          semanticValidationResult: semRecord,
          semanticValidationHistory: [...semHistory, semRecord],
        });
        // Task #1957: PAR-aware classification — phase_21 must not hardlock PAR sessions.
        _semCanonicalAuth = resolveCanonicalRouteAuthority({
          lockedRouteFamily: typeof semAI.lockedRouteFamily === "string" ? semAI.lockedRouteFamily : null,
          isDecisionSession: semAI.isDecisionSession === true,
          routeProfile: typeof semAI.routeProfile === "string" ? semAI.routeProfile : null,
          consumerName: "semantic_enforcement_gate",
          sessionId,
          executionPlan: (semAI.executionPlan ?? null) as import("./types").SessionExecutionPlan | null,
        });

        // Task #1984: Detect and log PAR optional synthesis phase for audit trail.
        // Emitted for every PAR session processing a synthesis phase, regardless of verdict,
        // so operators can trace exactly which phases were demoted to optional for PAR sessions.
        if (PAR_OPTIONAL_SYNTHESIS_PHASES.has(currentPhase.id) && _semCanonicalAuth?.isPersonalAdvisory === true) {
          await logSessionEvent(sessionId, "par_optional_synthesis_phase_detected", {
            phaseId: currentPhase.id,
            lockedRouteFamily: _semCanonicalAuth.effectiveFamily ?? "personal_advisory_reflection",
            semanticVerdict: semanticResult.verdict,
            coherenceScore: semanticCoherenceScore,
            enforcementVerdict,
            willDegrade: enforcementVerdict !== "pass",
            note: "Synthesis/packaging phase is OPTIONAL for PAR — structural divergence does not terminal-fail",
          }).catch((err: unknown) => console.warn(`[SEMANTIC-VERIFY-GATE] Session ${sessionId}: par_optional_synthesis_phase_detected log failed:`, err instanceof Error ? err.message : String(err)));
        }

        if (
          semanticResult.availability === "available" &&
          enforcementVerdict === "fail" &&
          isRequiredPhaseForRoute(currentPhase.id, _semCanonicalAuth)
        ) {
          phaseEnforcementFailed = true;
          console.error(`[SEMANTIC-VERIFY-GATE] Session ${sessionId} phase ${currentPhase.id}: MERGE_SKIPPED — verdict=${semanticResult.verdict}, coherence=${semanticResult.coherenceScore}/10. Required phase semantic validation did not pass.`);
          await logSessionEvent(sessionId, "semantic_enforcement_gate_failed",
            buildSemanticEnforcementFailPayload(currentPhase.id, semanticResult.verdict, semanticResult.coherenceScore));
          const { RequiredPhaseContractValidationError } = await import("./phase-loop-error-classifier");
          _requiredSemanticContractFailure = new RequiredPhaseContractValidationError(
            currentPhase.id,
            semanticResult.verdict,
            semanticResult.reason,
          );
        } else if (
          semanticResult.availability === "available" &&
          enforcementVerdict === "fail" &&
          !isRequiredPhaseForRoute(currentPhase.id, _semCanonicalAuth) &&
          PAR_OPTIONAL_SYNTHESIS_PHASES.has(currentPhase.id)
        ) {
          // Task #1984: PAR optional synthesis phase major_failure → DEGRADED, not terminal-failed.
          // Phase output proceeds to normal merge path → phase_passed written → eligible for synthesis.
          // This is the key fix for PAR grief sessions: phase_19 must not terminal-fail even on
          // major_failure from structural divergence during packaging transformation.
          console.log(`[SEMANTIC-VERIFY-GATE] Session ${sessionId} phase ${currentPhase.id}: PAR optional synthesis phase verdict=major_failure → DEGRADED (not terminal-failed). Output eligible for synthesis.`);
          await logSessionEvent(sessionId, "par_synthesis_phase_semantic_failure_degraded", {
            phaseId: currentPhase.id,
            lockedRouteFamily: _semCanonicalAuth?.effectiveFamily ?? null,
            coherenceScore: semanticCoherenceScore,
            reason: semanticResult.reason,
            note: "Phase is optional for PAR — proceeding to normal merge; output remains eligible for synthesis",
          }).catch((err: unknown) => console.warn(`[SEMANTIC-VERIFY-GATE] Session ${sessionId}: par_synthesis_phase_semantic_failure_degraded log failed:`, err instanceof Error ? err.message : String(err)));
        }

        // Task #1984: PAR degraded-not-terminal audit event.
        // When enforcementVerdict=fail but the phase is optional for PAR sessions,
        // the enforcement gate does NOT fire (phaseEnforcementFailed stays false) and
        // the phase merge proceeds. This event records that outcome explicitly so
        // admins can trace why a PAR phase_19/23/24 major_failure did not terminal-fail.
        if (
          enforcementVerdict === "fail" &&
          !isRequiredPhaseForRoute(currentPhase.id, _semCanonicalAuth)
        ) {
          logSessionEvent(sessionId, "phase_19_semantic_failure_degraded_not_terminal", {
            phaseId: currentPhase.id,
            enforcementVerdict,
            semanticVerdict: semanticResult.verdict,
            coherenceScore: semanticCoherenceScore,
            reason: (semanticResult.reason ?? "").slice(0, 200),
            lockedRouteFamily: _semCanonicalAuth?.effectiveFamily ?? null,
            isPersonalAdvisory: _semCanonicalAuth?.isPersonalAdvisory ?? false,
            note: "PAR optional synthesis phase: enforcement gate did not fire, phase merge proceeds",
          }).catch(() => { /* non-fatal */ });
        }
      } catch (semErr: unknown) {
        // A canonical terminal commit aborts the live phase controller and
        // advances the durable execution generation.  That is not a semantic
        // verification failure and must never be converted into an
        // enforcement-gate failure or advisory rescue.  Propagate it to the
        // scheduler, which treats the ticket as terminal/fenced.
        if (isSessionExecutionFenceLostError(semErr) || signal?.aborted) {
          throw semErr;
        }
        const semErrMsg = semErr instanceof Error ? semErr.message : String(semErr);
        // Task #1957: use PAR-aware classification in the error path.
        const phaseRequired = (_semCanonicalAuth !== null)
          ? isRequiredPhaseForRoute(currentPhase.id, _semCanonicalAuth)
          : isRequiredPhase(currentPhase.id);
        if (phaseRequired) {
          phaseEnforcementFailed = true;
          console.error(`[SEMANTIC-VERIFY-GATE] Session ${sessionId} phase ${currentPhase.id}: Enforcement gate error on REQUIRED phase — MERGE_SKIPPED — ${semErrMsg.slice(0, 200)}`);
          const semFailRecord = {
            passed: false,
            enforcement_verdict: "fail",
            error: semErrMsg.slice(0, 200),
            phaseId: currentPhase.id,
            timestamp: Date.now(),
          };
          try {
            const errSemSession = await getCachedSession(sessionId);
            const errSemAI = (errSemSession?.adaptiveIntelligence as AdaptiveIntelligenceShape) || {};
            const errSemHistory = (errSemAI.semanticValidationHistory as Array<Record<string, unknown>>) || [];
            await patchAdaptiveIntelligence(sessionId, {
              semanticValidationResult: semFailRecord,
              semanticValidationHistory: [...errSemHistory, semFailRecord],
            });
          } catch (semUpdateErr) {
            console.warn(`[SEMANTIC-VERIFY] Session ${sessionId} phase ${currentPhase.id}: Failed to persist semanticValidationResult to adaptive intelligence — error will not be visible in admin:`, semUpdateErr instanceof Error ? semUpdateErr.message : String(semUpdateErr));
          }
        } else {
          console.warn(`[SEMANTIC-VERIFY] Session ${sessionId} phase ${currentPhase.id}: Verification error on optional phase (fail-open) — ${semErrMsg.slice(0, 200)}`);
        }
      } finally {
        // Task #1984: Resolve the PAR synthesis phase settlement barrier so that
        // finalizeSession can safely collect phase_passed candidates after the
        // enforcement decision has settled (whether or not phaseEnforcementFailed).
        // This finally block is guaranteed to run even when the try throws, ensuring
        // finalizeSession never deadlocks waiting for a barrier that will never resolve.
        if (_settlementBarrierResolve) {
          // Always release the in-process barrier, even on abort, so no waiter
          // deadlocks.  But after a terminal abort/fence loss, do not perform
          // another DB read or audit write from the stale worker.
          if (!signal?.aborted) {
            const _remainingPlannedPhaseIds = ((session?.phaseRoute as string[] | null) ?? [])
              .slice(currentPhaseIndex + 1);
            if (_remainingPlannedPhaseIds.length > 0) {
              const _settlementLogs = await storage.getAuditLogs(sessionId);
              const _settledIds = new Set(
                _settlementLogs
                  .filter(l =>
                    l.action === "phase_passed" ||
                    l.action === "phase_failed" ||
                    l.action === "phase_skipped_psych_irrelevant" ||
                    l.action === "phase_skipped_irrelevant" ||
                    l.action === "phase_skipped_sufficiency" ||
                    l.action === "route_contamination_blocked" ||
                    (l.action === "phase_completion_signal" &&
                      l.details?.status === "BLOCKED" &&
                      l.details?.dependencyViolation === true),
                  )
                  .map(l => l.details?.phaseId)
                  .filter((id): id is string => typeof id === "string"),
              );
              const _unexecutedAfterBarrier = _remainingPlannedPhaseIds.filter(
                id => !_settledIds.has(id),
              );
              if (_unexecutedAfterBarrier.length > 0) {
                await _logSemanticExecutionEvent("par_barrier_resolved_early", {
                  phaseId: currentPhase.id,
                  currentPhaseIndex,
                  unexecutedPhaseIds: _unexecutedAfterBarrier,
                  unexecutedCount: _unexecutedAfterBarrier.length,
                });
              }
            }
          }
          _settlementBarrierResolve();
          clearParSynthSettlementBarrier(sessionId);
        }
      }
      if (_requiredSemanticContractFailure) {
        throw _requiredSemanticContractFailure;
      }
    }

    if (phaseIsCorrupted) {
      console.warn(`[MERGE-PROTECTION] Session ${sessionId} phase ${currentPhase.id}: Corrupted phase — MERGE_SKIPPED`);
      await logSessionEvent(sessionId, "corrupted_merge_blocked", { phaseId: currentPhase.id });
      const corruptionTouch = await storage.touchLastPhaseCompletedIfGenerationMatches(
        sessionId,
        _capturedRouteGeneration,
      );
      if (!corruptionTouch) {
        throw new SessionExecutionFenceLostError(
          sessionId,
          _capturedRouteGeneration,
          `corrupted-phase-touch:${currentPhase.id}`,
        );
      }
    } else if (phaseEnforcementFailed) {
      console.warn(`[ENFORCEMENT-GATE] Session ${sessionId} phase ${currentPhase.id}: Enforcement gate failed on REQUIRED phase — MERGE_SKIPPED, output degraded`);
      await logSessionEvent(sessionId, "enforcement_gate_merge_blocked",
        buildFinalEnforcementBlockPayload(currentPhase.id));
      const enforcementTouch = await storage.touchLastPhaseCompletedIfGenerationMatches(
        sessionId,
        _capturedRouteGeneration,
      );
      if (!enforcementTouch) {
        throw new SessionExecutionFenceLostError(
          sessionId,
          _capturedRouteGeneration,
          `enforcement-phase-touch:${currentPhase.id}`,
        );
      }
      const _enforcementFailures = [
        ...((((await getCachedSession(sessionId))?.adaptiveIntelligence as AdaptiveIntelligenceShape)?.enforcementGateFailures as string[]) || []),
        currentPhase.id,
      ];
      const _enforcementFailureWritten = await storage.updateExecutionAdaptiveIntelligenceFieldIfGenerationMatches(
        sessionId,
        _capturedRouteGeneration,
        "enforcementGateFailures",
        _enforcementFailures,
      );
      if (!_enforcementFailureWritten) {
        throw new SessionExecutionFenceLostError(
          sessionId,
          _capturedRouteGeneration,
          `enforcement-gate-failure:${currentPhase.id}`,
        );
      }
    } else {
      const pdAI = (session?.adaptiveIntelligence as AdaptiveIntelligenceShape) || {};
      const pdIsDecision = resolveCanonicalRouteAuthority({
        lockedRouteFamily: pdAI.lockedRouteFamily as string | null | undefined,
        isDecisionSession: pdAI.isDecisionSession === true,
        sessionId,
        executionPlan: (pdAI.executionPlan ?? null) as import("./types").SessionExecutionPlan | null,
      }).isDecisionRoute;
      if (pdIsDecision) {
        try {
          const mergeReturn = await progressiveDecisionStateMerge(sessionId, currentPhase.id, result.output, userInput, session);
          if (mergeReturn.expectedPhasesCount > 0) {
            progressiveMergeAttempted = true;
            progressiveMergeExpectedCount = mergeReturn.expectedPhasesCount;
          }
        } catch (pdErr: unknown) {
          const pdErrMsg = pdErr instanceof Error ? pdErr.message : String(pdErr);
          console.error(`[PROGRESSIVE-DS] Session ${sessionId} phase ${currentPhase.id}: merge failed:`, pdErrMsg);
        }
      }
    }
  }

  let terminalExitTriggered = false;
  let terminalExitSkippedPhaseIds: string[] = [];
  // Skip progressive state merge for timed-out phases — no valid decision state to propagate.
  if (result.status === "passed" && !phaseIsCorrupted && !phaseEnforcementFailed) {
    try {
      const postMergeSession = await getCachedSession(sessionId);
      const postMergeAI = (postMergeSession?.adaptiveIntelligence as AdaptiveIntelligenceShape) || {};

      // Write-then-read validation: confirm progressive state write persisted correctly.
      // Reuses the existing getSession call — no extra DB read.
      // Validates both: (a) phase inclusion in stored array, (b) expected cardinality matches.
      if (progressiveMergeAttempted) {
        const storedPhases = (postMergeAI.progressiveStatePhases as string[]) || [];
        const phaseIncluded = storedPhases.includes(currentPhase.id);
        // Strict equality: stored count must exactly match what we wrote.
        // Any deviation (lower OR higher than expected) signals a persistence mismatch.
        const countMatches = progressiveMergeExpectedCount === 0 || storedPhases.length === progressiveMergeExpectedCount;
        if (!phaseIncluded || !countMatches) {
          console.error(`[PROGRESSIVE-DS] Session ${sessionId} phase ${currentPhase.id}: write-then-read mismatch — included=${phaseIncluded}, storedCount=${storedPhases.length}, expectedCount=${progressiveMergeExpectedCount}`);
          logSessionEvent(sessionId, "progressive_state_validation_failed", {
            phaseId: currentPhase.id,
            expectedPhasesCount: progressiveMergeExpectedCount,
            actualPhasesCount: storedPhases.length,
            phaseIncludedInStored: phaseIncluded,
            storedPhases,
            severity: "error",
          }).catch(logNonFatal(sessionId, "progressive_state_validation_failed"));
        }
      }
      const postMergeState = postMergeAI.decisionState as DecisionState | undefined;
      const terminalCheck = evaluateTerminalExitDecision(postMergeState);

      if (terminalCheck.shouldTerminate && currentPhaseIndex + 1 < phases.length) {
        const remainingPhases = phases.slice(currentPhaseIndex + 1);
        // Task #1984: Use imported SYNTHESIS_PHASE_IDS from phase-classification (single source of truth).
        // Previously declared as an inner const — now uses the module-level import so the set
        // stays in sync automatically when synthesis phase IDs change in phase-classification.ts.
        const hasSynthesisRemaining = remainingPhases.some((p: any) => SYNTHESIS_PHASE_IDS.has(p.id));
        if (hasSynthesisRemaining) {
          console.log(`[TERMINAL-EXIT] Session ${sessionId}: Terminal conditions met but synthesis phases remain — terminal exit BLOCKED`);
        }
        const allRemainingEnhancing = !hasSynthesisRemaining && remainingPhases.every((p: any) => isEnhancingPhase(p.id));

        if (allRemainingEnhancing) {
          terminalExitTriggered = true;
          const skippedByTerminal = remainingPhases.map((p: any) => p.id);
          terminalExitSkippedPhaseIds = skippedByTerminal;
          console.log(`[GOVERNOR/TERMINAL-EXIT] Session ${sessionId}: Terminal exit triggered after ${currentPhase.id} — ${terminalCheck.reason} (authority: ${terminalCheck.authority}, ${skippedByTerminal.length} enhancing phases skipped)`);
          const terminalSkipRecords = skippedByTerminal.map((pid: string) => ({
            phaseId: pid,
            classification: getPhaseClassification(pid),
            reason: "low_cognitive_load_route" as const,
            trustImpact: "none — terminal exit on optional enhancing phase",
          }));
          try {
            const termSession = await getCachedSession(sessionId);
            const termAI = (termSession?.adaptiveIntelligence as AdaptiveIntelligenceShape) || {};
            const existingSkips = (termAI.skipRecords as Array<Record<string, unknown>>) || [];
            await patchAdaptiveIntelligence(sessionId, {
              skipRecords: [...existingSkips, ...terminalSkipRecords],
            });
          } catch (termUpdateErr) {
            console.warn(`[PHASE-CONTROLLER] Session ${sessionId} phase ${currentPhase.id}: Failed to persist terminal exit skipRecords to adaptive intelligence — skip audit trail incomplete:`, termUpdateErr instanceof Error ? termUpdateErr.message : String(termUpdateErr));
          }
          await storage.createAuditLog({
            sessionId,
            action: "terminal_exit_triggered",
            details: {
              afterPhaseId: currentPhase.id,
              reason: terminalCheck.reason,
              authority: terminalCheck.authority,
              remainingPhasesSkipped: skippedByTerminal,
              allRemainingWereEnhancing: true,
              skipRecordsCreated: terminalSkipRecords.length,
            },
          });
        } else {
          const remainingCriticalIds = remainingPhases.filter((p: any) => !isEnhancingPhase(p.id)).map((p: any) => p.id);
          console.log(`[TERMINAL-EXIT] Session ${sessionId}: Terminal conditions met but ${remainingCriticalIds.length} critical phase(s) remain: ${remainingCriticalIds.join(", ")}`);
        }
      }
    } catch (termErr: unknown) {
      const termErrMsg = termErr instanceof Error ? termErr.message : String(termErr);
      console.error(`[TERMINAL-EXIT] Session ${sessionId}: Terminal exit check failed:`, termErrMsg);
    }
  }
  // The bulk early-exit decision is not settled until every omitted planned
  // phase has its own durable disposition. A single aggregate audit event is
  // insufficient because finalization requires exact per-phase plan parity.
  for (const skippedPhaseId of terminalExitSkippedPhaseIds) {
    await persistCurrentPlanPhaseDisposition(
      sessionId,
      skippedPhaseId,
      "skipped",
      _capturedRouteGeneration,
      "terminal_exit_bulk_skip",
      {
        reason: `optional enhancing phase skipped after terminal exit at ${currentPhase.id}`,
        attemptId: `terminal-exit:${currentPhase.id}:${skippedPhaseId}`,
      },
    );
  }

  // Task #601: Stamp per-phase route trace on execution result (all paths, including null-family runs).
  // For executed phases: "suppressed" means a hard-excluded phase somehow reached execution (guard),
  // "allowed" means it was explicitly permitted for this domain family,
  // "optional" means it ran but falls outside the strict allowedPhaseCategories.
  // "unclassified" means no domain family was resolved — low-confidence or general routing.
  if (ctxDomainFamily) {
    const isHardExcludedOnResult = sessionAIForDomain.collectivePlanRequired !== true &&
      (DOMAIN_HARD_EXCLUSIONS[ctxDomainFamily]?.includes(currentPhase.id) ?? false);
    if (isHardExcludedOnResult) {
      // Should not happen — hard-excluded phases are blocked before this point.
      // Guard: stamp as suppressed to signal audit anomaly.
      result.routeCompatibility = "suppressed";
      result.suppressionReason = `GUARD: Phase ${currentPhase.id} is a hard exclusion for domain family '${ctxDomainFamily}' but was executed — contamination guard should have blocked this`;
      result.selectionReason = undefined;
    } else {
      // Route family controls emphasis, not cognitive membership. Any phase in
      // the persisted collective plan is an allowed contributor; specialist
      // ethics phases are likewise allowed when the decision overlay is active.
      if (_collectiveSelectedPhaseIds.has(currentPhase.id)) {
        result.routeCompatibility = "allowed";
        result.selectionReason = `Phase ${currentPhase.id} selected by the collective material-value plan; primary route '${ctxDomainFamily}' controls emphasis only`;
      } else if (currentPhase.id.startsWith("ethics_phase_") && ctxDomainFamily === "decision_ethics_tradeoff") {
        result.routeCompatibility = "allowed";
        result.selectionReason = `Phase ${currentPhase.id} selected by the decision/ethics specialist overlay`;
      } else {
        result.routeCompatibility = "optional";
        result.selectionReason = `Phase ${currentPhase.id} was added adaptively after plan sealing; primary route '${ctxDomainFamily}' controls emphasis only`;
      }
      result.suppressionReason = undefined;
    }
  } else {
    // No domain family resolved (low-confidence or general routing): stamp deterministic defaults.
    // Use "optional" to stay within the allowed trace contract: allowed|optional|suppressed.
    result.routeCompatibility = "optional";
    result.selectionReason = `Phase ${currentPhase.id} ran under general routing — no domain family resolved`;
    result.suppressionReason = undefined;
  }

  // Task #607: Record phase execution trace in route audit logger (best-effort, non-blocking).
  // This populates per-session contamination summary and emits low-confidence trace metadata.
  try {
    const { recordPhaseTraceEntry } = await import("./route-audit-logger");
    const { getPhaseClassification: getPhaseClassForAudit } = await import("./phase-classification");
    const phaseClassForAudit = getPhaseClassForAudit(currentPhase.id);
    recordPhaseTraceEntry(sessionId, {
      phaseId: currentPhase.id,
      phaseCategory: phaseClassForAudit || "unknown",
      routeFamily: (ctxDomainFamily as import("./route-families").RouteFamilyId | null) ?? null,
      routeCompatibility: (result.routeCompatibility || "optional") as import("./route-audit-logger").RouteCompatibilityStatus,
      selectionReason: result.selectionReason || `Phase ${currentPhase.id} executed`,
      suppressionReason: result.suppressionReason || null,
      contributionScore: 1.0,
      blocked: result.routeCompatibility === "suppressed",
    });
  } catch (_auditErr) { /* non-fatal — route audit is trace-only */ }

  const finishTs = Date.now();
  const isHardlocked = result.status === "hardlocked";
  const isKnowledgeGap = result.status === "knowledge_gap";
  const isTimedOut = result.status === "timed_out";
  // Timed-out phases advance the session (graceful degradation) but are reported as degraded, not passed.
  // Ordinary failed/corrupted phases are advanced only by the group coordinator
  // after their terminal disposition is durably recorded.
  const shouldAdvance = result.status === "passed" || isTimedOut;
  const nextPhaseIndex = terminalExitTriggered ? phases.length : (shouldAdvance ? currentPhaseIndex + 1 : currentPhaseIndex);
  const isComplete = terminalExitTriggered || ((result.status === "passed" || isTimedOut) && nextPhaseIndex >= phases.length);

  const refreshedSession = await getCachedSession(sessionId);
  const isReviewableGate = refreshedSession?.status === "hardlocked_reviewable";

  // Task #1403: parallel group phases are NEVER stale — the group coordinator
  // owns the currentPhaseIndex write after Promise.all resolves.  Applying the
  // stale-execution guard here would silently drop logPhaseCompletionSignal,
  // progressiveDecisionStateMerge, and all other per-phase audit writes for the
  // "late-finishing" phase in the group.
  const _coordinatorOwnsProgress =
    _internalGroupPhaseIndex !== undefined && _internalGroupStartIndex !== undefined;
  const isStale = !_coordinatorOwnsProgress
    && !!refreshedSession
    && (refreshedSession.currentPhaseIndex ?? 0) > currentPhaseIndex;
  if (isStale) {
    console.warn(`[phase-controller] Session ${sessionId}: Stale phase execution for phase ${currentPhase.id} (index ${currentPhaseIndex}) — session already at index ${refreshedSession.currentPhaseIndex}. Skipping DB writes.`);
  }

  // Settlement must precede the progress cursor. A restart between these two
  // writes may replay a phase safely, but it must never expose an advanced
  // cursor with no durable terminal disposition for that phase.
  if (!isStale) {
    await persistCurrentPlanPhaseDisposition(
      sessionId,
      currentPhase.id,
      result.status === "timed_out"
        ? "timed_out"
        : result.status === "passed" || result.status === "knowledge_gap"
          ? "passed"
          : "failed",
      _capturedRouteGeneration,
      "phase_result_before_progress",
      {
        reason: result.status === "passed" || result.status === "timed_out"
          ? null
          : result.hardlockReason ?? "phase execution failed",
        phaseExecutionId: result.phaseExecutionId ?? null,
        attemptId: result.phaseAttemptId ?? null,
        attemptOrdinal: result.attemptOrdinal ?? null,
        details: result.cognitiveAssessment
          ? { cognitiveAssessment: result.cognitiveAssessment }
          : undefined,
      },
    );
  }

  if (!isReviewableGate && !isComplete && !isStale) {
    const newStatus = isKnowledgeGap ? "knowledge_gap"
      : isHardlocked ? "hardlocked"
        : "in_progress";

    // V2 owns the hardlocked status write atomically; defer here under V2.
    // Non-terminal lifecycle transitions still write directly (via helper).
    if (isHardlocked && legacyTerminalWriteShouldBypass()) {
      // V2 active: defer hardlocked status write to the V2 chokepoint.
    } else if (_coordinatorOwnsProgress && !isHardlocked) {
      // Task #1403: parallel group mode — skip currentPhaseIndex write for
      // successful phases. The group coordinator writes the consolidated
      // currentPhaseIndex (groupStartIndex + groupSize) after Promise.all
      // resolves, preventing the "last writer wins" race. Hardlocked phases
      // still write immediately so the hardlock is visible right away.
    } else if (newStatus === "in_progress") {
      const progressWritten = await storage.updateSessionProgressIfGenerationMatches(
        sessionId,
        _capturedRouteGeneration,
        nextPhaseIndex,
      );
      if (!progressWritten) {
        throw new SessionExecutionFenceLostError(
          sessionId,
          _capturedRouteGeneration,
          `phase-progress:${currentPhase.id}`,
        );
      }
      invalidatePhaseSnapshot(sessionId);
    } else {
      await legacyWriteSessionStatusColumns(sessionId, newStatus, nextPhaseIndex);
    }

    if (isHardlocked) {
      // V1-only hardlock tuple; V2 routes via the chokepoint.
      if (!legacyTerminalWriteShouldBypass()) {
        await legacyWriteFinalizationStatusColumns(
          sessionId,
          "hardlocked",
          "hardlocked",
          result.hardlockReason || "Session hardlocked due to integrity violation"
        );
      }
    }
  }

  const completionStatus: PhaseCompletionStatus =
    result.status === "passed" ? "PASS"
    : result.status === "knowledge_gap" ? "PASS"
    : result.status === "timed_out" ? "PARTIAL"
    : result.status === "hardlocked" ? "FAILED"
    : "FAILED";

  if (isStale) {
    return {
      success: false,
      result,
      hardlocked: false,
      sessionComplete: false,
      nextPhaseIndex: currentPhaseIndex,
      message: `Stale phase execution for ${currentPhase.id} — session has advanced past this phase.`,
      dependencyViolation: false,
    };
  }

  const completionSignal: PhaseCompletionSignal = {
    phase: currentPhaseIndex + 1,
    phaseId: currentPhase.id,
    phaseName: currentPhase.name,
    pipeline,
    status: completionStatus,
    started: startTs,
    finished: finishTs,
    inputSize: processedInput.length,
    outputSize: result.output?.length ?? 0,
    dependenciesVerified: true,
    failureReason: (result.status !== "passed" && result.status !== "timed_out") ? (result.hardlockReason || "Phase execution failed") : undefined,
    adapterNote: adapterTranslated ? "External observation schema detected and translated to Phase I structure." : undefined,
  };
  // H8 — Phase truth invariant: required phases must not pass with empty output
  // or a degradedReason stamp. Called here (the central persistence point) so
  // the check is not duplicated across individual phase implementations.
  //
  // Task #2847: degradedReason now includes the ECRE degradation signal from
  // result.ecreStatus so that required phases carrying an ECRE stamp
  // ("ECRE_TIMEOUT" | "ECRE_ABORTED" | "ECRE_UNAVAILABLE") correctly trigger
  // case 2 of the invariant. Optional phases with an ecreStatus are correctly
  // allowed through — the invariant fast-paths on !required before reaching
  // the degradedReason check.
  assertRequiredPhaseResultTruthful({
    phaseId: currentPhase.id,
    phaseStatus: result.status,
    output: result.output,
    required: isRequiredPhaseForRoute(currentPhase.id, _emptyOutputAuth),
    // phaseEnforcementFailed is true when the ECPE gate or enforcement logic
    // detected that the phase output was below-threshold even though status="passed".
    // result.ecreStatus carries the ECRE degradation reason when the Evidence
    // Credibility Resolution Engine timed out, was aborted, or was unavailable.
    degradedReason: phaseEnforcementFailed
      ? "phase_enforcement_failed"
      : (result.ecreStatus ?? null),
  });
  // Canonical phase-attempt disposition is written only after corruption repair,
  // semantic verification, enforcement, and completion status are settled. This
  // gives prerequisite/resume logic a durable source that cannot disappear from
  // a capped audit-log window.
  await finalizeCanonicalWorkerPhaseAttempt(
    sessionId,
    currentPhase.id,
    result.status,
    completionStatus,
    _capturedRouteGeneration,
  );
  await logPhaseCompletionSignal(
    sessionId,
    completionSignal,
    _capturedRouteGeneration,
    result.status === "timed_out" ? "timed_out" : undefined,
  );

  // ── Task #906: record validated phase output into the reuse cache ───────
  // Only record when this attempt produced a clean canonical pass that
  // survived corruption + enforcement gates and we did NOT just serve it
  // from the cache (re-recording the same entry would be wasted work).
  // The recorded entry is keyed by the formal cache key built upstream so
  // cascade-invalidation and version-bump invalidation work uniformly.
  if (
    reuseEnabled &&
    !reusedFromCache &&
    result.status === "passed" &&
    !phaseIsCorrupted &&
    !phaseEnforcementFailed &&
    typeof result.output === "string" &&
    result.output.length > 50
  ) {
    try {
      const phaseExecsForCache = await storage.getPhaseExecutions(sessionId);
      const recordedExec = phaseExecsForCache.find(pe => pe.phaseId === currentPhase.id);
      recordPhaseResult({
        sessionId,
        phaseId: currentPhase.id,
        key: reuseKey,
        output: result.output,
        sourcePhaseAttemptId: recordedExec?.id ?? null,
        validatorPassed: true,
      });
    } catch (recErr) {
      console.warn(`[PHASE-REUSE] Session ${sessionId}: Failed to record cache entry for ${currentPhase.id}:`, recErr instanceof Error ? recErr.message : String(recErr));
    }
  }

  classifySessionLayers(sessionId).then(async (layerSummary) => {
    try {
      await storage.updateSessionRuntimeLayers(sessionId, layerSummary);
    } catch (err) { console.error("Failed to update session runtime layers:", err); }
  }).catch(err => console.error(`[session-layers] Failed to classify session layers for session ${sessionId}:`, err));

  if (isHardlocked || isKnowledgeGap || isReviewableGate) {
    clearSessionTransitionLogs(sessionId);
    clearRunIntegrity(sessionId);
  }

  let ecpeSummary: Record<string, unknown> | null = null;
  if (isComplete) {
    const finResult = await finalizeSession(sessionId, userInput, { protocol, provider, userApiKey, foregroundCaller: true, capturedGeneration: _capturedRouteGeneration, externalSignal: signal });
    ecpeSummary = finResult.ecpeSummary;
    if (finResult.integrityBreached) {
      return {
        success: false,
        result,
        hardlocked: true,
        hardlockReason: "DECISION_OVERRIDE_FAMILY_BREACH: Post-execution integrity verification failed.",
        sessionComplete: false,
        nextPhaseIndex,
        message: "Session failed post-execution integrity verification.",
        completionSignal: completionSignal,
        dependencyViolation: false,
        ecpeSummary: null,
        modelCallsConsumed: 1,
      };
    }

    try {
      const { applyFinalizationGate } = await import("./finalization-gate");
      const gateResult = await applyFinalizationGate(sessionId, { capturedGeneration: _capturedRouteGeneration });
      console.log(`[FINALIZATION-GATE] Session ${sessionId}: Gate applied before completion visible — finalStatus=${gateResult.finalStatus}, outputStatus=${gateResult.outputStatus}`);
    } catch (fgErr: unknown) {
      const fgMsg = fgErr instanceof Error ? fgErr.message : String(fgErr);
      console.error(`[FINALIZATION-GATE] Session ${sessionId}: Failed to apply finalization gate:`, fgMsg);
    }
    // Task #1026 — diagnostic-only attribution finalize. No-op when flag OFF.
    await __attribFinalize(sessionId).catch((err: unknown) => console.warn(`[PHASE-CONTROLLER] Session ${sessionId}: attribution finalize failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
  }

  return {
    // success=false for timed_out — the phase is degraded, not a clean pass.
    // The session still advances via shouldAdvance above (graceful degradation).
    success: result.status === "passed",
    result,
    hardlocked: isHardlocked || isReviewableGate,
    hardlockReason: result.hardlockReason,
    hardlockReviewable: isReviewableGate,
    sessionComplete: isComplete || isKnowledgeGap,
    nextPhaseIndex,
    message: isKnowledgeGap
      ? `KNOWLEDGE_GAP: The model does not have sufficient training data on this subject. Session ended gracefully.`
      : isReviewableGate
        ? `REVIEWABLE_GATE: ${result.hardlockReason}. Admin override available.`
        : isHardlocked
          ? `HARDLOCK: ${result.hardlockReason}`
          : isTimedOut
            ? `Phase ${currentPhaseIndex + 1} (${currentPhase.name}) timed out — continuing with graceful degradation.`
            : result.status === "passed"
              ? `Phase ${currentPhaseIndex + 1} (${currentPhase.name}) passed validation.`
              : `Phase ${currentPhaseIndex + 1} failed validation.`,
    completionSignal: completionSignal,
    dependencyViolation: false,
    adapterNote: adapterTranslated ? "External observation schema detected and translated to Phase I structure." : undefined,
    ecpeSummary,
    modelCallsConsumed: 1 + (integrity.recoveryAttempted ? Math.min(integrity.corruptionReasons.length, MAX_CORRUPTION_RECOVERY_ATTEMPTS) : 0),
  };
  } finally {
    clearInterval(heartbeatInterval);
    // FIX-001 (Layer A): Release the in-flight registration for this phase so
    // subsequent legitimate dispatches (e.g. retry after failure) are not blocked.
    // Only delete if THIS invocation registered the phase (not a duplicate-discard
    // caller that returned early before ever calling _inFlight.add()).
    if (_registeredInFlight) {
      _sessionInFlightPhases.get(sessionId)?.delete(currentPhase.id);
    }
  }
}

async function progressiveDecisionStateMerge(
  sessionId: number,
  phaseId: string,
  phaseOutput: string,
  userInput: string,
  session: any
