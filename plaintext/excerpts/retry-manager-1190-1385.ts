        logSessionEvent(ctx.sessionId, "provider_failover_success", {
          phaseId: phase.id,
          attempt,
          originalProvider: ctx.provider,
          provider: activeProvider,
          selectedModel: model,
          successfulAttemptCount: successfulAttempts.length,
          modelCascade: attempts.map(a => ({
            provider: a.provider,
            model: a.model,
            outcome: a.outcome,
            failureKind: a.failureKind ?? null,
          })),
          timestamp: Date.now(),
        }).catch((err: unknown) => console.warn(
          `[RETRY-MANAGER] Session ${ctx.sessionId}: provider_failover_success audit failed (non-fatal):`,
          err instanceof Error ? err.message : String(err),
        ));
      }

      if (ctx.signal?.aborted) {
        throw new Error(`Phase ${phase.id} aborted by signal after model call`);
      }

      const MAX_CONTINUATIONS = 3;
      const CONTINUATION_TAIL_CHARS = 6000;
      const isTruncated = (reason: string) =>
        reason === "length" || reason === "max_tokens" || reason === "MAX_TOKENS";

      let continuationMessages = currentMessages;
      let continuations = 0;
      let lastFinishReason = callResult.finishReason;

      while (
        attemptCognitiveAssessment !== null &&
        isTruncated(lastFinishReason) &&
        continuations < MAX_CONTINUATIONS &&
        !ctx.signal?.aborted
      ) {
        continuationMessages = [
          ...continuationMessages,
          { role: "assistant" as const, content: output.slice(-CONTINUATION_TAIL_CHARS) },
          {
            role: "user" as const,
            content: "Continue exactly where you left off. Output only the continuation with no preamble, repeated content, or commentary.",
          },
        ];
        // Task #902 — size each continuation to the remaining headroom of
        // the phase budget instead of a flat 16k. Falls back to legacy 16k
        // under BENCH_DISABLE_DYNAMIC_TOKENS=1.
        // kill-switch: BENCH_DISABLE_DYNAMIC_TOKENS — see benchmarks/CONTRACT.md
        const continuationBudget = getContinuationTokenBudget(phase.id, completionTokens);
        // Structured continuation reason — purely diagnostic, fire-and-forget.
        // Classifier returns one of: hit_max_tokens | partial_json |
        // incomplete_section_marker | other (see continuation-reason.ts).
        const reasonClass = classifyContinuationReason(lastFinishReason, output);
        logSessionEvent(ctx.sessionId, "phase_continuation", {
          phaseId: phase.id,
          attempt,
          continuationIndex: continuations,
          finishReason: lastFinishReason,
          reasonClass,
          continuationTokenBudget: continuationBudget,
          completionTokensSoFar: completionTokens,
        }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: logSessionEvent failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
        const _contStart = Date.now();
        const cont = await withCallTimeout(
          signal => callModel({
            provider: activeProvider,
            role: `phase:${phase.id}:continuation`,
            messages: continuationMessages,
            maxTokens: continuationBudget,
            userApiKey: activeProvider === ctx.provider ? ctx.userApiKey : undefined,
            // Task #1052 step 1 (#199): continuation calls now go through
            // the prompt inspector — same gate user-mode primary calls use.
            // Previously bypassed; that bypass let admin/long-running phases
            // skip structural validation parity.
            skipInspection: false,
            signal,
            // Task #907 — phase + attempt + continuation index keep
            // each continuation call distinct from the parent.
            phaseId: phase.id,
            subcallType: `phase_continuation_${continuations}`,
            attempt,
            sessionId: ctx.sessionId,
            workloadClass: WorkloadClass.PHASE,
            // Task #1924 — continuations use the same tier as the primary call.
            governorTier: ctx.governorTier,
            // Task #2268 — continuations carry the same per-run escalation opt-in.
            reasoningEscalationOptIn: ctx.reasoningEscalationOptIn,
          }),
          PHASE_CALL_TIMEOUT_MS,
          phase.id,
          ctx.signal,
        );
        if (_timingAcc) {
          const _totalContMs = Date.now() - _contStart;
          const _queueWaitMs = cont.queueWaitMs ?? 0;
          _timingAcc.llmMs += Math.max(0, _totalContMs - _queueWaitMs);
          _timingAcc.queueWaitMs += _queueWaitMs;
        }
        output += cont.output;
        promptTokens += cont.promptTokens;
        completionTokens += cont.completionTokens;
        model = cont.model || model;
        activeProvider = (cont.provider ?? activeProvider) as ProviderName;
        pushReceipt(cont.providerRequestId, cont.providerResponseBody);
        lastFinishReason = cont.finishReason;
        continuations++;
      }
      // Per task §3 — exceeding the continuation cap must fail loudly, never
      // silently truncate. We log the structured `phase_continuation_cap_hit`
      // event for the benchmark harness, then throw a typed error so the
      // surrounding retry-manager attempt classifies this as a phase failure
      // rather than allowing a truncated output to flow through validation.
      // The thrown error is caught by the existing attempt loop and routes
      // through the same retry semantics as any other model error — i.e.,
      // retry behavior is unchanged, but the *outcome* is "explicit failure"
      // instead of "silent partial output".
      if (isTruncated(lastFinishReason) && continuations >= MAX_CONTINUATIONS) {
        await logSessionEvent(ctx.sessionId, "phase_continuation_cap_hit", {
          phaseId: phase.id,
          attempt,
          continuations,
          finishReason: lastFinishReason,
          completionTokensTotal: completionTokens,
        }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: logSessionEvent failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
        throw new Error(
          `Phase ${phase.id} exceeded continuation cap (${MAX_CONTINUATIONS}) ` +
          `with finish_reason=${lastFinishReason}; refusing to emit truncated output.`
        );
      }
      finishReasonForValidation = lastFinishReason;
    } catch (error: unknown) {
      if (
        error instanceof PhaseCancelledError ||
        (ctx.signal?.aborted && isCanonicalTerminalLockAbort(ctx.signal.reason))
      ) {
        if (error instanceof PhaseCancelledError) throw error;
        throw new PhaseCancelledError(phase.id, "provider_catch_abort", { cause: error });
      }
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (error instanceof ProtocolLeakageError) {
        const prompt = currentMessages.map(m => `[${m.role.toUpperCase()}]: [BLOCKED]`).join("\n");
        const reason = `PROTOCOL_ISOLATION_BREACH: ${error.violation} (matched in ${error.messageRole} message)`;
        await logSecurityViolation(
          ctx.sessionId,
          error.violation,
          error.matchedContent,
          error.messageRole,
          phase.id
        );
        return {
          result: {
            phaseId: phase.id,
            phaseName: phase.name,
            status: "hardlocked",
            output: "[EXECUTION BLOCKED: Protocol isolation violation detected]",
            prompt,
            promptHash: hashPrompt(prompt),
            validatorResults: {
              phaseId: phase.id,
              passed: false,
              hardlocked: true,
              rules: [],
              summary: reason,
              corrections: [reason],
            },
            retries,
            externalConstraintRetries,
            infrastructureRetries,
            hardlockReason: reason,
            model: "",
            provider: activeProvider,
            promptTokens: 0,
            completionTokens: 0,
            providerReceipts: [...providerReceipts],
            providerReceiptBodies: { ...providerReceiptBodies },
          },
          hardlocked: true,
          hardlockReason: reason,
          breachType: "PROTOCOL_ISOLATION_BREACH",
        };
      }

      if (isDeterministicProviderRequestContractError(error)) {
        const deterministicError = {
          provider: activeProvider,
          model: model || "",
          errorClass: "InvalidProviderRequestContract",
          errorMessage,
          attempt,
        };
        await logSessionEvent(ctx.sessionId, "provider_request_contract_invalid", {
          phaseId: phase.id,
          attempt,
