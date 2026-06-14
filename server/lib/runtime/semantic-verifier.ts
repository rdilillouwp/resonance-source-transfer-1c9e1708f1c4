import { createHash } from "crypto";
import { callModel } from "./providers";
import { recordPhaseDegradation } from "./phase-degradation-tracker";
import { featureFlags } from "./feature-flags";
import type { PhaseDegradation } from "@shared/canonical-types";
import { OPENAI_MINI_MODEL } from "./providers/model-defaults";

export type SemanticVerdict = "pass" | "repairable" | "major_failure" | "skip";

export interface SemanticVerificationResult {
  coherenceScore: number;
  contradictionDetected: boolean;
  unsupportedInference: boolean;
  verdict: SemanticVerdict;
  reason: string;
  /**
   * Task #753: explicit per-phase degradation marker. Always present on the
   * result. `used=true` means this phase fell back to a default (verifier
   * exception, retry exception, etc.). Required-enforcement layer.
   */
  degradation?: PhaseDegradation;
}

const SEMANTIC_VERIFICATION_TIMEOUT_MS = 15_000;
const SEMANTIC_VERIFICATION_MAX_TOKENS = 500;
const SEMANTIC_VERIFICATION_MODEL = OPENAI_MINI_MODEL;
const MIN_PHASES_FOR_VERIFICATION = 4;

const VERIFICATION_PROMPT = `You are a semantic coherence verifier. Given prior phase outputs and the current phase output from an analytical pipeline, evaluate:

1. COHERENCE: Does the current output logically follow from prior outputs? Score 0-10.
2. CONTRADICTION: Does the current output contradict any claim from prior outputs?
3. UNSUPPORTED_INFERENCE: Does the current output make claims that have no grounding in prior outputs or the user input?

Verdict rules:
- "pass": coherence >= 7, no contradictions, no unsupported inferences
- "repairable": coherence 4-6, OR minor contradiction/unsupported inference that could be resolved with context
- "major_failure": coherence < 4, OR critical contradiction, OR major unsupported inference

Return ONLY valid JSON:
{"coherence_score": 0-10, "contradiction_detected": true/false, "unsupported_inference": true/false, "verdict": "pass"|"repairable"|"major_failure", "reason": "brief explanation", "failure_context": "what specifically failed (for retry context)"}`;

/**
 * In-process idempotency registry.
 *
 * Key: `${sessionId}:${phaseId}:${outputHash}`
 * Value: a Promise resolving to SemanticVerificationResult.
 *
 * Storing the Promise (rather than the resolved value) makes the guard
 * concurrency-safe: if two calls arrive simultaneously for the same key
 * before either resolves, both await the same Promise and only one AI call
 * is ever made.
 *
 * The output hash is computed over the full raw output so that a phase
 * retry that produces genuinely different content — even past character
 * 3 000 — yields a different key and triggers fresh verification.
 */
const _verificationCache = new Map<string, Promise<SemanticVerificationResult>>();

/** Exported only for test-suite reset between tests. */
export function _resetVerificationCacheForTesting(): void {
  _verificationCache.clear();
}

function computeOutputHash(output: string): string {
  return createHash("sha256").update(output).digest("hex");
}

export async function runInterPhaseSemanticVerification(
  sessionId: number,
  currentPhaseId: string,
  currentOutput: string,
  priorOutputsSummary: string,
  userInput: string,
  totalPhasesInRoute: number,
  // Task #1752 — optional BYOK OpenAI key. Only forwarded when the session
  // provider is "openai" AND featureFlags.semanticVerifierUsesByok is ON.
  // Anthropic/Gemini BYOK keys must NOT be passed here — they cannot
  // authenticate against the OpenAI API.
  userApiKey?: string,
): Promise<SemanticVerificationResult> {
  if (totalPhasesInRoute <= MIN_PHASES_FOR_VERIFICATION - 1) {
    return {
      coherenceScore: 10,
      contradictionDetected: false,
      unsupportedInference: false,
      verdict: "skip",
      reason: `Skipped: session has ≤${MIN_PHASES_FOR_VERIFICATION - 1} phases in route (throughput guard)`,
    };
  }

  if (!priorOutputsSummary || priorOutputsSummary.trim().length < 50) {
    return {
      coherenceScore: 10,
      contradictionDetected: false,
      unsupportedInference: false,
      verdict: "skip",
      reason: "Skipped: insufficient prior output for comparison",
    };
  }

  const outputHash = computeOutputHash(currentOutput);
  const idempotencyKey = `${sessionId}:${currentPhaseId}:${outputHash}`;

  const inflight = _verificationCache.get(idempotencyKey);
  if (inflight) {
    console.log(
      `[SEMANTIC-VERIFY-SKIPPED-DUPLICATE] Session ${sessionId} phase ${currentPhaseId}: ` +
      `duplicate completion signal detected — idempotency key already in-flight or processed ` +
      `(outputHash=${outputHash}). Returning existing result without re-running verification.`,
    );
    return inflight;
  }

  const verificationPromise = _runVerification(sessionId, currentPhaseId, currentOutput, priorOutputsSummary, userInput, userApiKey);
  _verificationCache.set(idempotencyKey, verificationPromise);
  verificationPromise.finally(() => _verificationCache.delete(idempotencyKey));
  return verificationPromise;
}

async function _runVerification(
  sessionId: number,
  currentPhaseId: string,
  currentOutput: string,
  priorOutputsSummary: string,
  userInput: string,
  userApiKey?: string,
): Promise<SemanticVerificationResult> {
  const truncatedPrior = priorOutputsSummary.slice(0, 4000);
  const truncatedCurrent = currentOutput.slice(0, 3000);
  const truncatedInput = userInput.slice(0, 1000);

  try {
    const firstResult = await callWithTimeout(truncatedInput, truncatedPrior, truncatedCurrent, currentPhaseId, undefined, userApiKey);

    if (firstResult.verdict === "pass") {
      console.log(`[SEMANTIC-VERIFY] Session ${sessionId} phase ${currentPhaseId}: coherence=${firstResult.coherenceScore}/10, verdict=pass`);
      return firstResult;
    }

    if (firstResult.verdict === "repairable" || firstResult.verdict === "major_failure") {
      console.warn(`[SEMANTIC-VERIFY] Session ${sessionId} phase ${currentPhaseId}: coherence=${firstResult.coherenceScore}/10, verdict=${firstResult.verdict} — attempting retry with failure context`);

      try {
        const retryResult = await callWithTimeout(
          truncatedInput,
          truncatedPrior,
          truncatedCurrent,
          currentPhaseId,
          firstResult.reason,
          userApiKey,
        );

        console.log(`[SEMANTIC-VERIFY] Session ${sessionId} phase ${currentPhaseId}: retry coherence=${retryResult.coherenceScore}/10, verdict=${retryResult.verdict}`);

        if (retryResult.verdict === "pass") {
          return retryResult;
        }

        return {
          ...retryResult,
          verdict: retryResult.verdict === "major_failure" ? "major_failure" : "repairable",
        };
      } catch (retryErr: unknown) {
        const retryMsg = retryErr instanceof Error ? retryErr.message?.slice(0, 100) : String(retryErr).slice(0, 100);
        console.warn(`[SEMANTIC-VERIFY] Session ${sessionId} phase ${currentPhaseId}: Retry failed (fail-open to degraded) — ${retryMsg}`);
        // Task #753: required-enforcement degradation — verifier retry fell back.
        recordPhaseDegradation(
          sessionId,
          "semantic-verifier.verification",
          `verifier retry failed: ${retryMsg}`,
          { severity: "required", phaseId: currentPhaseId },
        );
        return {
          ...firstResult,
          verdict: "repairable",
          reason: `${firstResult.reason} (retry failed: ${retryMsg})`,
          degradation: {
            used: true,
            reason: `verifier retry failed: ${retryMsg}`,
            layer: "semantic-verifier.verification",
            severity: "required",
            phaseId: currentPhaseId,
            timestamp: Date.now(),
          },
        };
      }
    }

    return firstResult;
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    const isTimeout = errMsg.includes("timed out") || errMsg.includes("timeout");
    console.warn(`[SEMANTIC-VERIFY] Session ${sessionId} phase ${currentPhaseId}: Verification failed (fail-open, skip) — ${isTimeout ? "timeout" : errMsg.slice(0, 200)}`);

    // Task #753: required-enforcement degradation — verifier could not run at all.
    recordPhaseDegradation(
      sessionId,
      "semantic-verifier.verification",
      isTimeout ? "verifier timeout exceeded 15s" : `verifier exception: ${errMsg.slice(0, 100)}`,
      { severity: "required", phaseId: currentPhaseId },
    );

    return {
      coherenceScore: 0,
      contradictionDetected: false,
      unsupportedInference: false,
      verdict: "repairable",
      reason: `Verification failed (error): ${isTimeout ? "timeout exceeded 15s" : errMsg.slice(0, 100)}`,
      degradation: {
        used: true,
        reason: isTimeout ? "verifier timeout exceeded 15s" : `verifier exception: ${errMsg.slice(0, 100)}`,
        layer: "semantic-verifier.verification",
        severity: "required",
        phaseId: currentPhaseId,
        timestamp: Date.now(),
      },
    };
  }
}

async function callWithTimeout(
  truncatedInput: string,
  truncatedPrior: string,
  truncatedCurrent: string,
  currentPhaseId: string,
  failureContext?: string,
  // Task #1752 — user OpenAI key for BYOK sessions (openai provider only).
  // When set AND featureFlags.semanticVerifierUsesByok is ON, this key is
  // forwarded to callModel so the call is billed to the user rather than the
  // operator. Anthropic/Gemini keys must never reach this parameter.
  userApiKey?: string,
): Promise<SemanticVerificationResult> {
  const userContent = failureContext
    ? `RETRY — previous verification found: ${failureContext}\n\nRe-evaluate with this context.\n\nUSER INPUT:\n${truncatedInput}\n\nPRIOR PHASE OUTPUTS (summary):\n${truncatedPrior}\n\nCURRENT PHASE OUTPUT (${currentPhaseId}):\n${truncatedCurrent}`
    : `USER INPUT:\n${truncatedInput}\n\nPRIOR PHASE OUTPUTS (summary):\n${truncatedPrior}\n\nCURRENT PHASE OUTPUT (${currentPhaseId}):\n${truncatedCurrent}`;

  // Task #1752 — use BYOK key only when flag is ON and a key was supplied.
  // We set openAiUserApiKey (NOT userApiKey) so dispatchProviderCall forwards
  // it safely to callOpenAI without risking cross-provider key contamination
  // in failover paths. userApiKey carries the session's primary provider key
  // which may be an Anthropic/Gemini key — it must never reach callOpenAI.
  const effectiveOpenAiUserApiKey = featureFlags.semanticVerifierUsesByok ? userApiKey : undefined;

  const modelCallPromise = callModel({
    provider: "openai",
    model: SEMANTIC_VERIFICATION_MODEL,
    messages: [
      { role: "system", content: VERIFICATION_PROMPT },
      { role: "user", content: userContent },
    ],
    maxTokens: SEMANTIC_VERIFICATION_MAX_TOKENS,
    skipInspection: true,
    ...(effectiveOpenAiUserApiKey ? { openAiUserApiKey: effectiveOpenAiUserApiKey } : {}),
  });

  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error("Semantic verification timed out after 15s")), SEMANTIC_VERIFICATION_TIMEOUT_MS);
  });

  const result = await Promise.race([modelCallPromise, timeoutPromise]);

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(result.output.replace(/```json\n?|```/g, "").trim()) as Record<string, unknown>;
  } catch (parseErr) {
    const rawExcerpt = result.output.slice(0, 120).replace(/\n/g, "\\n");
    throw new Error(
      `[SEMANTIC-VERIFY] JSON.parse failed for phase ${currentPhaseId}: ${parseErr instanceof Error ? parseErr.message : String(parseErr)} — raw excerpt: ${rawExcerpt}`,
    );
  }

  const coherenceScore = typeof parsed.coherence_score === "number"
    ? Math.max(0, Math.min(10, Math.round(parsed.coherence_score)))
    : 10;
  const contradictionDetected = parsed.contradiction_detected === true;
  const unsupportedInference = parsed.unsupported_inference === true;

  let verdict: SemanticVerdict;
  const rawVerdict = parsed.verdict;
  if (rawVerdict === "pass" || rawVerdict === "repairable" || rawVerdict === "major_failure") {
    verdict = rawVerdict;
  } else if (contradictionDetected && coherenceScore < 4) {
    verdict = "major_failure";
  } else if (contradictionDetected || unsupportedInference || coherenceScore < 7) {
    verdict = "repairable";
  } else {
    verdict = "pass";
  }

  return {
    coherenceScore,
    contradictionDetected,
    unsupportedInference,
    verdict,
    reason: (typeof parsed.reason === "string" ? parsed.reason : "") || (typeof parsed.failure_context === "string" ? parsed.failure_context : ""),
  };
}
