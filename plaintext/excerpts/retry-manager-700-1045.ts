    const appendices: Array<{ snippet: string; kind: string; meta: Record<string, unknown> }> = [];

    if (PACKAGING_PHASE_IDS.has(phase.id)) {
      const hint = ai.tonePackagingFamilyHint as string | null | undefined;
      const snippet = hint ? TONE_PACKAGING_HINT_SNIPPETS[hint] : null;
      if (snippet) {
        appendices.push({
          snippet,
          kind: "tone_packaging_hint_applied",
          meta: { phaseFamily: "packaging", packagingFamilyHint: hint, toneCode },
        });
      }
    }

    if (toneCode) {
      const familySnippet = getTonePhaseFamilySnippet(toneCode, phase.id);
      if (familySnippet) {
        appendices.push({
          snippet: familySnippet,
          kind: "tone_phase_weight_hint_applied",
          meta: {
            phaseFamily:
              toneCode === "TC1" || toneCode === "TC7"
                ? "factual_extraction"
                : "symbolic_interpretation",
            toneCode,
          },
        });
      }
    }

    if (appendices.length > 0) {
      currentMessages = currentMessages.map(msg => {
        if (msg.role === "system" && typeof msg.content === "string") {
          let content = msg.content;
          for (const a of appendices) content += "\n\n" + a.snippet;
          return { ...msg, content };
        }
        return msg;
      });
      for (const a of appendices) {
        logSessionEvent(ctx.sessionId, a.kind, { phaseId: phase.id, ...a.meta }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: logSessionEvent failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
      }
    }
  } catch (err: unknown) {
    // Tone is advisory — never block phase execution.
    console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: tone classification failed (non-fatal):`, err instanceof Error ? err.message : String(err));
  }

  // Task #1730 (Item 2): inputContentType → Phase 1 LLM directive.
  // Runs on the INITIAL call only. The sentinel string prevents re-injection
  // when the retry loop rebuilds messages for a rehydrate_then_repair retry.
  if (phase.id === "phase_1") {
    try {
      const p1Session = await storage.getSession(ctx.sessionId);
      const p1AI = (p1Session?.adaptiveIntelligence as AdaptiveIntelligenceShape | null) ?? {};
      const sessionInputContentType = p1AI.inputContentType as string | undefined;
      // Dedup detection uses the directive phrases themselves — no sentinel string
      // is included in outbound messages so LLM providers never see internal labels.
      const hasDirective = currentMessages.some(
        m => typeof m.content === "string" && (
          (m.content as string).includes("Input classification: FACTUAL") ||
          (m.content as string).includes("Input classification: INTERPRETIVE")
        ),
      );
      if (!hasDirective && (sessionInputContentType === "factual" || sessionInputContentType === "interpretive")) {
        const directiveText =
          sessionInputContentType === "factual"
            ? `Input classification: FACTUAL. Treat the user input as a factual/decision/evidence-oriented request. Avoid symbolic, metaphorical, archetypal, or emotionally interpretive framing unless the user explicitly asks for it. Prioritize concrete claims, evidence, uncertainty boundaries, and direct answerability.`
            : `Input classification: INTERPRETIVE. Treat the user input as allowing symbolic, emotional, conceptual, or meaning-centered analysis. Preserve factual accuracy where relevant, but do not force the answer into a purely factual frame when the user is asking for interpretation.`;
        currentMessages = currentMessages.map(msg => {
          if (msg.role === "system" && typeof msg.content === "string") {
            return { ...msg, content: msg.content + "\n\n" + directiveText };
          }
          return msg;
        });
        // Determine source: user_override if stored explicitly, detected_fallback if auto-detected.
        const directiveSource = (p1AI.inputContentTypeSource as string | undefined) === "user_override"
          ? "user_override"
          : "detected_fallback";
        logSessionEvent(ctx.sessionId, "input_content_type_prompt_directive_applied", {
          phaseId: phase.id,
          phaseIndex: 0,
          inputContentType: sessionInputContentType,
          source: directiveSource,
        }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: input_content_type_directive audit failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
      }
    } catch (err: unknown) {
      // Directive is advisory — never block phase execution.
      console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: input content type directive failed (non-fatal):`, err instanceof Error ? err.message : String(err));
    }
  }

  let lastOutput = "";
  let lastValidation = null;
  let retries = 0;
  let externalConstraintRetries = 0;
  let infrastructureRetries = 0;
  let lastAttemptWasInfrastructureFailure = false;
  let promptTokens = 0;
  let completionTokens = 0;
  // Task #852: per-phase ordered list of cryptographic provider receipts.
  // Each successful upstream model call (initial + continuations + failover)
  // contributes one receipt. Used by the validation harness to attest that a
  // real provider call took place, replacing inferred-from-counters logic.
  const providerReceipts: string[] = [];
  // Task #857: receipt → raw upstream response body for content-bound
  // receipts (currently only Gemini's `gemini:resp-sha256:<hex>`). Persisted
  // alongside the receipts so an auditor can re-hash the body and verify.
  const providerReceiptBodies: Record<string, string> = {};
  const pushReceipt = (id: string | undefined, body?: string): void => {
    if (typeof id === "string" && id.length > 0) {
      providerReceipts.push(id);
      if (typeof body === "string" && body.length > 0) {
        providerReceiptBodies[id] = body;
      }
    }
  };
  // Initialize model from ctx.model as a pre-attempt attribution fallback.
  // callModel() owns the actual cascade selection and overwrites this on
  // every successful call.  The fallback ensures callError.model is populated
  // when callModel throws before returning any cascade result.
  let model = ctx.model ?? "";
  // The configured provider is only the starting preference. callModel() owns
  // the full strongest-first model/provider cascade and returns the actual winner.
  let activeProvider: ProviderName = ctx.provider as ProviderName;

  // Task #1052 step 2 — carried across retry-loop iterations so the
  // deterministic phrase-strip path and the post-call length guard can
  // both see the same `sanitizedLastOutput` and parsed phrase set without
  // recomputing them.
  let sanitizedLastOutputForRetry: string | null = null;
  let phraseOnlyFixForAttempt: ParsedValidationCorrections | null = null;
  // Task #1052 step 2 — discard model rewrites that exceed 1.5x the
  // previous output's length when the failure was phrase-only. Such
  // inflations indicate the model regenerated rather than deleted, and
  // we'd rather use the deterministically-stripped previous output.
  const PHRASE_FIX_LENGTH_INFLATION_THRESHOLD = 1.5;

  // Emit module_started telemetry
  logTelemetryEvent(ctx.sessionId, {
    event: "module_started",
    timestamp_ms: Date.now(),
    run_id: String(ctx.sessionId),
    module_id: moduleId,
    module_type: moduleType,
    attempt: 0,
  }).catch((e: unknown) => console.warn(`[TELEMETRY] logTelemetryEvent failed for session ${redactId(ctx.sessionId)}:`, (e instanceof Error ? e.message : String(e))));

  const AUDIT_PHASES = new Set(["phase_20", "phase_19"]);
  const AUDIT_MIN_PRIOR_OUTPUTS = 5;
  if (AUDIT_PHASES.has(phase.id)) {
    const priorKeys = Object.keys(ctx.priorOutputs).filter(k => !k.startsWith("__"));
    if (priorKeys.length < AUDIT_MIN_PRIOR_OUTPUTS) {
      const reason = `Insufficient prior outputs for ${phase.id} (got ${priorKeys.length}, need at least ${AUDIT_MIN_PRIOR_OUTPUTS}). Soft-failing to avoid hardlock on incomplete data.`;
      const prompt = currentMessages.map(m => {
        const c = typeof m.content === "string" ? m.content : m.content.map(b => b.type === "text" ? b.text : "[IMAGE]").join("\n");
        return `[${m.role.toUpperCase()}]: ${c}`;
      }).join("\n\n");

      logTelemetryEvent(ctx.sessionId, {
        event: "module_completed",
        timestamp_ms: Date.now(),
        run_id: String(ctx.sessionId),
        module_id: moduleId,
        module_type: moduleType,
        attempt: 0,
        status: "soft_fail",
        retries: 0,
        prompt_tokens: 0,
        completion_tokens: 0,
      }).catch((e: unknown) => console.warn(`[TELEMETRY] Event log failed:`, (e instanceof Error ? e.message : String(e))));

      return {
        result: {
          phaseId: phase.id,
          phaseName: phase.name,
          status: "passed",
          output: `[SOFT FAIL] ${reason}`,
          prompt,
          promptHash: hashPrompt(prompt),
          validatorResults: {
            phaseId: phase.id,
            passed: true,
            hardlocked: false,
            rules: [],
            summary: reason,
            corrections: [],
          },
          retries: 0,
          externalConstraintRetries: 0,
          infrastructureRetries: 0,
          model: "",
          provider: ctx.provider,
          promptTokens: 0,
          completionTokens: 0,
          providerReceipts: [],
          cognitiveAssessment: unavailableCognitiveAssessment("DEGRADED_FALLBACK"),
        },
        hardlocked: false,
      };
    }
  }

  for (let attempt = 0; attempt <= effectiveRetryLimit; attempt++) {
    if (ctx.signal?.aborted) {
      throw new Error(`Phase ${phase.id} aborted by signal before attempt ${attempt}`);
    }
    // Task #1072 — clear any prior call-error capture at the top of each
    // attempt; the catch block below repopulates it if this attempt also
    // throws. A successful attempt leaves it cleared so the persisted
    // result accurately reflects the last *failed* attempt only.
    lastCallError = undefined;

    if (attempt > 0) {
      let retryType: "content_failure" | "external_constraint" | "infrastructure_retry" = "content_failure";
      if (lastAttemptWasInfrastructureFailure) {
        infrastructureRetries++;
        retryType = "infrastructure_retry";
        lastAttemptWasInfrastructureFailure = false;
      } else {
        const ecResult = classifyCorrectionsAsExternalConstraint(lastValidation!.corrections);
        if (ecResult.isExternalConstraint) {
          externalConstraintRetries++;
          retryType = "external_constraint";
        }
      }
      await logRetry(ctx.sessionId, phaseExecutionId, phase.id, attempt, lastValidation!.corrections, retryType);

      const isFinalAttempt = attempt >= effectiveRetryLimit;
      const isFirstRetry = attempt === 1;

      // On the first retry with rehydrate_then_repair: restore full canonical prior outputs
      if (isFirstRetry && retryStrategy === "rehydrate_then_repair") {
        const priorPhaseIds = Object.keys(ctx.priorOutputs);
        if (priorPhaseIds.length > 0) {
          const rehydrated = await rehydrateFullCanonicalOutputs(ctx.sessionId, priorPhaseIds);
          if (Object.keys(rehydrated).length > 0) {
            // Task #1325E: use ctx.userInput (processedInput) for consistency with the initial call.
            // Task #2356: prefer effectiveRouteFamily over raw domainFamily (same as initial call).
            currentMessages = buildPromptFn(phase, ctx.userInput, rehydrated, ctx.imageData, ctx.analysisType, ctx.routeProfile, (ctx.effectiveRouteFamily ?? ctx.domainFamily) as import("./deep-shield").DomainRouteFamily | null | undefined);
            // Task #1325E — ContextAssembly protocol (rehydrate_then_repair retry):
            // Same three-step assembly as the initial call: extract the rebuilt phase
            // system prompt, write it into the assembly, then rebuild the system message
            // from ContextAssembly parts (chunks → phaseSystemPrompt). Hardening is
            // re-prepended after, preserving its highest-priority position.
            {
              const rebuintSystem = currentMessages.reduce<string>((acc, msg) => {
                if (!acc && msg.role === "system" && typeof msg.content === "string") return msg.content;
                return acc;
              }, "");
              if (ctx.contextAssembly) {
                ctx.contextAssembly.phaseSystemPrompt = rebuintSystem;
              }
              const attachedChunks = ctx.contextAssembly?.attachedChunks ?? [];
              if (attachedChunks.length > 0) {
                const { formatAttachedChunksBlock } = await import("../../../shared/types/context-assembly");
                const assembledSystem = formatAttachedChunksBlock(attachedChunks) + "\n\n---\n\n" + rebuintSystem;
                currentMessages = currentMessages.map(msg => {
                  if (msg.role === "system" && typeof msg.content === "string") {
                    return { ...msg, content: assembledSystem };
                  }
                  return msg;
                });
              }
            }
            // TASK #582: Re-inject hardening context after rehydrated rebuild on retry
            if (ctx.hardeningContextBlock && ctx.hardeningContextBlock.length > 0) {
              currentMessages = currentMessages.map(msg => {
                if (msg.role === "system" && typeof msg.content === "string") {
                  return { ...msg, content: ctx.hardeningContextBlock! + "\n\n---\n\n" + msg.content };
                }
                return msg;
              });
            }
          }
        }
      }

      const sanitizedLastOutput = guardDeepShieldText(sanitizePriorOutput(lastOutput));
      sanitizedLastOutputForRetry = sanitizedLastOutput;

      const parsedCorrections = parseValidationCorrections(lastValidation!.corrections);
      phraseOnlyFixForAttempt = parsedCorrections.isPhraseOnlyFix ? parsedCorrections : null;

      const rawRepairContent = buildRepairPrompt(lastValidation!.corrections, sanitizedLastOutput);
      const repairContent = guardDeepShieldText(rawRepairContent);
      currentMessages = [
        ...currentMessages,
        { role: "assistant" as const, content: sanitizedLastOutput },
        { role: "user" as const, content: repairContent },
      ];

      if (!isFinalAttempt) {
        logTelemetryEvent(ctx.sessionId, {
          event: "retry_scheduled",
          timestamp_ms: Date.now(),
          run_id: String(ctx.sessionId),
          module_id: moduleId,
          module_type: moduleType,
          attempt,
          validation_errors: lastValidation!.corrections,
        }).catch((e: unknown) => console.warn(`[TELEMETRY] Event log failed:`, (e instanceof Error ? e.message : String(e))));
      }

      retries = attempt;
      await storage.updatePhaseExecution(phaseExecutionId, "retrying", retries);
    }

    const prompt = currentMessages.map(m => {
      const c = typeof m.content === "string" ? m.content : m.content.map(b => b.type === "text" ? b.text : "[IMAGE]").join("\n");
      return `[${m.role.toUpperCase()}]: ${c}`;
    }).join("\n\n");
    const promptHash = hashPrompt(prompt);

    let output = "";
    let attemptCognitiveAssessment: PhaseCognitiveAssessment | null = null;
    let assessmentFailureCode: "CONTRACT_MALFORMED" | "CONTRACT_INVALID" | null = null;
    let callError: string | undefined;
    // Task #909 — captured once the model call (and any continuation loop)
    // settles, then read by the validator fast-path battery below to
    // classify provider-side truncation (`length` / `max_tokens`).
    // Hoisted to function scope so the deterministic-strip bypass branch
    // (Task #1052 step 2) can also stamp it without falling through to
    // the model-call try-block where the original `let` lived.
    let finishReasonForValidation: string = "stop";

    // ─── Task #1052 step 2: deterministic phrase-only retry ──────────────
    // When the prior attempt failed for phrase-only reasons, try a pure
    // string strip of the offending phrases first. If it satisfies the
    // validators, accept it and skip the model call entirely — this is
    // the common case for forbidden-phrase violations (e.g., Section 0
    // closing language) and a fresh model call frequently inflates the
    // output instead of just deleting the problem phrases.
    let strippedFallback: string | null = null;
    let bypassModelCall = false;
    if (
      attempt > 0 &&
      phraseOnlyFixForAttempt &&
      sanitizedLastOutputForRetry !== null
    ) {
      strippedFallback = stripDetectedPhrases(
        sanitizedLastOutputForRetry,
        phraseOnlyFixForAttempt.detectedPhrases,
      );
      if (strippedFallback !== sanitizedLastOutputForRetry && strippedFallback.length > 0) {
