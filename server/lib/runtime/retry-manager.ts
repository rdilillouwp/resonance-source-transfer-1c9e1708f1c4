import type { PhaseDefinition, PhaseExecutionContext, PhaseExecutionResult } from "./types";
import { validatePhaseOutput, generateCorrectiveInstructions } from "./validators";
import { checkHardlockConditions } from "./hardlock-manager";
import { logRetry, logSecurityViolation } from "./audit-logger";
import { callModel } from "./providers";
import { hashPrompt } from "./validators";
import { buildPhasePrompt, sanitizePriorOutput } from "./executors/phase-executor";
import { storage } from "../../storage";
import { ProtocolLeakageError } from "./prompt-inspector";

async function rehydrateFullCanonicalOutputs(
  sessionId: number,
  priorOutputKeys: string[]
): Promise<Record<string, string>> {
  if (priorOutputKeys.length === 0) return {};

  const logs = await storage.getAuditLogs(sessionId);
  const rehydrated: Record<string, string> = {};

  for (const phaseId of priorOutputKeys) {
    const canonicalLog = logs.find(
      l => l.action === "phase_passed" &&
        (l.details as any)?.phaseId === phaseId
    );
    if (canonicalLog?.output) {
      rehydrated[phaseId] = canonicalLog.output;
    }
  }

  return rehydrated;
}

export interface RetryResult {
  result: PhaseExecutionResult;
  hardlocked: boolean;
  hardlockReason?: string;
}

export async function executeWithRetry(
  ctx: PhaseExecutionContext,
  phaseExecutionId: number
): Promise<RetryResult> {
  const phase = ctx.phaseDefinition;
  let currentMessages = buildPhasePrompt(phase, ctx.userInput, ctx.priorOutputs, ctx.imageData);
  let lastOutput = "";
  let lastValidation = null;
  let retries = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let model = "";

  for (let attempt = 0; attempt <= phase.retryLimit; attempt++) {
    if (attempt > 0) {
      // Generate corrective instructions and append to prompt
      const corrective = generateCorrectiveInstructions(lastValidation!, phase);
      await logRetry(ctx.sessionId, phaseExecutionId, phase.id, attempt, lastValidation!.corrections);

      // On the first retry: rehydrate base prompt with full canonical outputs of all
      // prior phases. This restores complete protocol context that was previously
      // condensed into spine routing data — giving the model everything it needs to
      // produce a correct output on this attempt.
      if (attempt === 1) {
        const priorPhaseIds = Object.keys(ctx.priorOutputs);
        if (priorPhaseIds.length > 0) {
          const rehydrated = await rehydrateFullCanonicalOutputs(ctx.sessionId, priorPhaseIds);
          if (Object.keys(rehydrated).length > 0) {
            currentMessages = buildPhasePrompt(phase, ctx.userInput, rehydrated, ctx.imageData);
          }
        }
      }

      // Append correction to conversation
      currentMessages = [
        ...currentMessages,
        { role: "assistant" as const, content: sanitizePriorOutput(lastOutput) },
        { role: "user" as const, content: corrective },
      ];

      retries = attempt;
      await storage.updatePhaseExecution(phaseExecutionId, "retrying", retries);
    }

    const prompt = currentMessages.map(m => {
      const c = typeof m.content === "string" ? m.content : m.content.map(b => b.type === "text" ? b.text : "[IMAGE]").join("\n");
      return `[${m.role.toUpperCase()}]: ${c}`;
    }).join("\n\n");
    const promptHash = hashPrompt(prompt);

    let output = "";
    let callError: string | undefined;

    try {
      const callResult = await callModel({
        provider: ctx.provider as any,
        model: "gpt-5.1-2025-11-13",
        messages: currentMessages,
        maxTokens: 25000,
        userApiKey: ctx.userApiKey,
      });
      output = callResult.output;
      promptTokens += callResult.promptTokens;
      completionTokens += callResult.completionTokens;
      model = callResult.model;

      // Continuation loop: if the model was cut off mid-output, silently continue
      const MAX_CONTINUATIONS = 3;
      const CONTINUATION_TOKENS = 16000;
      // Tail context cap: only send the last N chars of accumulated output to avoid
      // exponential prompt growth across multiple continuations
      const CONTINUATION_TAIL_CHARS = 6000;
      const isTruncated = (reason: string) =>
        reason === "length" || reason === "max_tokens" || reason === "MAX_TOKENS";

      let continuationMessages = currentMessages;
      let continuations = 0;
      let lastFinishReason = callResult.finishReason;

      while (isTruncated(lastFinishReason) && continuations < MAX_CONTINUATIONS) {
        continuationMessages = [
          ...continuationMessages,
          { role: "assistant" as const, content: output.slice(-CONTINUATION_TAIL_CHARS) },
          {
            role: "user" as const,
            content: "Continue exactly where you left off. Output only the continuation with no preamble, repeated content, or commentary.",
          },
        ];
        const cont = await callModel({
          provider: ctx.provider as any,
          model: "gpt-5.1-2025-11-13",
          messages: continuationMessages,
          maxTokens: CONTINUATION_TOKENS,
          userApiKey: ctx.userApiKey,
        });
        output += cont.output;
        promptTokens += cont.promptTokens;
        completionTokens += cont.completionTokens;
        lastFinishReason = cont.finishReason;
        continuations++;
      }
    } catch (error: any) {
      // Protocol isolation enforcement: if the prompt inspector detected a leak,
      // block execution, log the violation, and immediately hardlock this session.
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
            hardlockReason: reason,
            model: "",
            provider: ctx.provider,
            promptTokens: 0,
            completionTokens: 0,
          },
          hardlocked: true,
          hardlockReason: reason,
        };
      }
      callError = error.message;
      output = `[MODEL ERROR]: ${error.message}`;
    }

    lastOutput = output;

    // Validate output (context-aware: interpretive vs factual)
    const validation = validatePhaseOutput(output, phase, ctx.inputContentType ?? "factual");
    lastValidation = validation;

    // Check hardlock conditions
    const hardlockCheck = checkHardlockConditions(output, phase.id, validation);

    if (hardlockCheck.shouldHardlock) {
      return {
        result: {
          phaseId: phase.id,
          phaseName: phase.name,
          status: "hardlocked",
          output,
          prompt,
          promptHash,
          validatorResults: validation,
          retries,
          hardlockReason: hardlockCheck.reason,
          model,
          provider: ctx.provider,
          promptTokens,
          completionTokens,
        },
        hardlocked: true,
        hardlockReason: hardlockCheck.reason,
      };
    }

    if (validation.passed) {
      return {
        result: {
          phaseId: phase.id,
          phaseName: phase.name,
          status: "passed",
          output,
          prompt,
          promptHash,
          validatorResults: validation,
          retries,
          model,
          provider: ctx.provider,
          promptTokens,
          completionTokens,
        },
        hardlocked: false,
      };
    }

    // If this was the last attempt, accept the best available output and continue
    if (attempt >= phase.retryLimit) {
      const reason = `Retry limit (${phase.retryLimit}) exhausted. Accepting best available output. Last validation issues: ${validation.corrections.join("; ")}`;
      return {
        result: {
          phaseId: phase.id,
          phaseName: phase.name,
          status: "passed",
          output,
          prompt,
          promptHash,
          validatorResults: validation,
          retries,
          hardlockReason: reason,
          model,
          provider: ctx.provider,
          promptTokens,
          completionTokens,
        },
        hardlocked: false,
      };
    }
  }

  // Should never reach here, but TypeScript needs it
  const prompt = currentMessages.map(m => typeof m.content === "string" ? m.content : "[MULTIMODAL]").join("\n");
  return {
    result: {
      phaseId: phase.id,
      phaseName: phase.name,
      status: "failed",
      output: lastOutput,
      prompt,
      promptHash: hashPrompt(prompt),
      validatorResults: lastValidation!,
      retries,
      model,
      provider: ctx.provider,
      promptTokens,
      completionTokens,
    },
    hardlocked: false,
  };
}
