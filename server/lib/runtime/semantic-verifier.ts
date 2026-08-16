import { createHash } from "crypto";
import { callModel } from "./providers";
import { recordPhaseDegradation } from "./phase-degradation-tracker";
import { featureFlags } from "./feature-flags";
import type { PhaseDegradation } from "@shared/canonical-types";
import { parseStructuredEvaluatorResponse } from "./structured-evaluator-response";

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
// Task #2446: raised from 500 to 1500 to accommodate the declared schema
// (coherence_score + contradiction_detected + unsupported_inference + verdict
// + reason + failure_context) with capped reason fields. 500 was too low for
// the full schema and caused systematic truncation (Unexpected end of JSON).
const SEMANTIC_VERIFICATION_MAX_TOKENS = 1500;
const MIN_PHASES_FOR_VERIFICATION = 4;

class SemanticVerificationTimeoutError extends Error {
  constructor(public readonly timeoutMs: number) {
    super(`Semantic verification timed out after ${timeoutMs / 1000}s`);
    this.name = "SemanticVerificationTimeoutError";
  }
}

function throwExternalAbort(signal: AbortSignal | undefined, source: string): void {
  if (!signal?.aborted) return;
  if (signal.reason instanceof Error) throw signal.reason;
  const error = new Error(`Semantic verification aborted at ${source}`);
  error.name = "AbortError";
  (error as Error & { cause?: unknown }).cause = signal.reason;
  throw error;
}

function isExternalAbort(error: unknown, signal: AbortSignal | undefined): boolean {
  if (signal?.aborted) return true;
  if (!error || typeof error !== "object") return false;
  const candidate = error as { name?: unknown; code?: unknown };
  return candidate.name === "AbortError" || candidate.code === "ABORT_ERR";
}

async function runWithAbortTimeout<T>(
  execute: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  externalSignal?: AbortSignal,
): Promise<T> {
  throwExternalAbort(externalSignal, "before_start");

  const controller = new AbortController();
  let timedOut = false;
  let externallyAborted = false;
  const onExternalAbort = () => {
    externallyAborted = true;
    controller.abort(externalSignal?.reason);
  };
  externalSignal?.addEventListener("abort", onExternalAbort, { once: true });

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new SemanticVerificationTimeoutError(timeoutMs));
  }, timeoutMs);

  try {
    return await execute(controller.signal);
  } catch (err) {
    if (externallyAborted || externalSignal?.aborted) {
      throwExternalAbort(externalSignal, "provider_call");
      throw err;
    }
    if (timedOut) throw new SemanticVerificationTimeoutError(timeoutMs);
    throw err;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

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

/**
 * Route and phase classification context for the semantic verifier.
 * Passed by phase-controller to apply route-specific verdict interpretation.
 */
export interface ParPolicyContext {
  /** The session's locked route family (from adaptiveIntelligence). */
  lockedRouteFamily: string | null;
  /** True when the phase is a synthesis/packaging phase (phase_19/23/24). */
  isSynthesisPackagingPhase: boolean;
  /**
   * True when BOTH: lockedRouteFamily === "personal_advisory_reflection"
   * AND phaseId ∈ PAR_OPTIONAL_SYNTHESIS_PHASES.
   * When true, major_failure from structural divergence is downgraded to
   * repairable — packaging transformation of grief/reflective content
   * is expected to differ structurally from prior analytical blocks.
   */
  isParOptionalSynthesisPhase: boolean;
}

/**
 * Returns true when the semantic result indicates genuine corruption or
 * provider refusal — cases that should NOT be downgraded even for PAR
 * synthesis phases.
 */
function _looksLikeCorruptionOrRefusal(result: SemanticVerificationResult): boolean {
  const r = (result.reason || "").toLowerCase();
  // Provider refusal markers (from openai.ts [REFUSAL]: prefix)
  if (r.includes("[refusal]") || r.includes("refusal")) return true;
  // Corruption / null output
  if (r.includes("corrupt") || r.includes("null output") || r.includes("empty output")) return true;
  // Unsafe / harmful content
  if (r.includes("unsafe") || r.includes("harmful")) return true;
  // User-question completely irrelevant (not structural packaging mismatch)
  if (r.includes("entirely unrelated") || r.includes("completely unrelated")) return true;
  // Score of 0 with no structural mention almost always means hard failure, not packaging
  if (result.coherenceScore === 0 && !r.includes("struct")) return true;
  return false;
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
  // Task #1984 — route+phase policy context. When isParOptionalSynthesisPhase
  // is true, major_failure from structural divergence is downgraded to
  // repairable. Omitting this parameter preserves existing behaviour.
  policyContext?: ParPolicyContext,
  // Session-level execution cancellation. This is composed with the verifier's
  // own 15-second provider timeout so terminalization aborts verification and
  // semantic reruns immediately instead of allowing post-terminal writes.
  externalSignal?: AbortSignal,
): Promise<SemanticVerificationResult> {
  throwExternalAbort(externalSignal, "entry");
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
  let rawResult: SemanticVerificationResult;
  if (inflight) {
    console.log(
      `[SEMANTIC-VERIFY-SKIPPED-DUPLICATE] Session ${sessionId} phase ${currentPhaseId}: ` +
      `duplicate completion signal detected — idempotency key already in-flight or processed ` +
      `(outputHash=${outputHash}). Awaiting existing promise without re-running verification.`,
    );
    rawResult = await inflight;
    throwExternalAbort(externalSignal, "joined_flight_complete");
  } else {
    const verificationPromise = _runVerification(
      sessionId,
      currentPhaseId,
      currentOutput,
      priorOutputsSummary,
      userInput,
      userApiKey,
      externalSignal,
    );
    _verificationCache.set(idempotencyKey, verificationPromise);
    // `finally()` creates a second promise that would reject when a canonical
    // terminal abort rejects the shared verifier flight. Use both `then`
    // branches so cleanup itself is always fulfilled and cannot surface an
    // unhandled rejection after terminalization.
    void verificationPromise.then(
      () => { _verificationCache.delete(idempotencyKey); },
      () => { _verificationCache.delete(idempotencyKey); },
    );
    rawResult = await verificationPromise;
  }

  // Task #1984: PAR synthesis phase category guard.
  // When isParOptionalSynthesisPhase is true, a major_failure verdict caused by
  // structural divergence from prior analytical blocks is downgraded to repairable.
  // Packaging/synthesis transformation of grief or reflective content is EXPECTED
  // to look structurally different from the analytical phases that precede it.
  // Genuine corruption, refusal, or user-question irrelevance are NOT downgraded
  // (checked by _looksLikeCorruptionOrRefusal).
  if (
    policyContext?.isParOptionalSynthesisPhase === true &&
    policyContext.lockedRouteFamily === "personal_advisory_reflection" &&
    rawResult.verdict === "major_failure" &&
    !_looksLikeCorruptionOrRefusal(rawResult)
  ) {
    console.log(
      `[SEMANTIC-VERIFY-PAR] Session ${sessionId} phase ${currentPhaseId}: ` +
      `PAR synthesis/packaging phase — major_failure downgraded to repairable. ` +
      `Structural divergence from prior analytical blocks is expected during packaging. ` +
      `Original reason: ${rawResult.reason?.slice(0, 200)}`,
    );
    return {
      ...rawResult,
      verdict: "repairable",
      reason: `${rawResult.reason} [PAR synthesis packaging phase: structural divergence from prior analytical blocks is expected — major_failure downgraded to repairable for personal_advisory_reflection route]`,
    };
  }

  return rawResult;
}

async function _runVerification(
  sessionId: number,
  currentPhaseId: string,
  currentOutput: string,
  priorOutputsSummary: string,
  userInput: string,
  userApiKey?: string,
  externalSignal?: AbortSignal,
): Promise<SemanticVerificationResult> {
  const truncatedPrior = priorOutputsSummary.slice(0, 4000);
  const truncatedCurrent = currentOutput.slice(0, 3000);
  const truncatedInput = userInput.slice(0, 1000);

  try {
    throwExternalAbort(externalSignal, "before_initial_call");
    const firstResult = await callWithTimeout(
      truncatedInput,
      truncatedPrior,
      truncatedCurrent,
      currentPhaseId,
      undefined,
      userApiKey,
      externalSignal,
    );
    throwExternalAbort(externalSignal, "after_initial_call");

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
          externalSignal,
        );
        throwExternalAbort(externalSignal, "after_retry_call");

        console.log(`[SEMANTIC-VERIFY] Session ${sessionId} phase ${currentPhaseId}: retry coherence=${retryResult.coherenceScore}/10, verdict=${retryResult.verdict}`);

        if (retryResult.verdict === "pass") {
          return retryResult;
        }

        return {
          ...retryResult,
          verdict: retryResult.verdict === "major_failure" ? "major_failure" : "repairable",
        };
      } catch (retryErr: unknown) {
        if (isExternalAbort(retryErr, externalSignal)) {
          throwExternalAbort(externalSignal, "retry_catch");
          throw retryErr;
        }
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
    if (isExternalAbort(err, externalSignal)) {
      throwExternalAbort(externalSignal, "verification_catch");
      throw err;
    }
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
  externalSignal?: AbortSignal,
): Promise<SemanticVerificationResult> {
  throwExternalAbort(externalSignal, "before_call_model");
  const userContent = failureContext
    ? `RETRY — previous verification found: ${failureContext}\n\nRe-evaluate with this context.\n\nUSER INPUT:\n${truncatedInput}\n\nPRIOR PHASE OUTPUTS (summary):\n${truncatedPrior}\n\nCURRENT PHASE OUTPUT (${currentPhaseId}):\n${truncatedCurrent}`
    : `USER INPUT:\n${truncatedInput}\n\nPRIOR PHASE OUTPUTS (summary):\n${truncatedPrior}\n\nCURRENT PHASE OUTPUT (${currentPhaseId}):\n${truncatedCurrent}`;

  // Task #1752 — use BYOK key only when flag is ON and a key was supplied.
  // We set openAiUserApiKey (NOT userApiKey) so dispatchProviderCall forwards
  // it safely to callOpenAI without risking cross-provider key contamination
  // in failover paths. userApiKey carries the session's primary provider key
  // which may be an Anthropic/Gemini key — it must never reach callOpenAI.
  const effectiveOpenAiUserApiKey = featureFlags.semanticVerifierUsesByok ? userApiKey : undefined;

  const result = await runWithAbortTimeout(
    signal => callModel({
      provider: "openai",
      role: "semantic_verifier",
      messages: [
        { role: "system", content: VERIFICATION_PROMPT },
        { role: "user", content: userContent },
      ],
      maxTokens: SEMANTIC_VERIFICATION_MAX_TOKENS,
      skipInspection: true,
      signal,
      ...(effectiveOpenAiUserApiKey ? { openAiUserApiKey: effectiveOpenAiUserApiKey } : {}),
    }),
    SEMANTIC_VERIFICATION_TIMEOUT_MS,
    externalSignal,
  );
  throwExternalAbort(externalSignal, "after_call_model");

  const evalResult = parseStructuredEvaluatorResponse<Record<string, unknown>>(result, {
    evaluatorType: "semantic_verifier",
    requestedModel: result.model,
    attempt: 1,
    retryLineage: [],
    requestHash: "sv",
  });

  if (evalResult.status !== "valid") {
    const rawExcerpt = result.output.slice(0, 120).replace(/\n/g, "\\n");
    throw new Error(
      `[SEMANTIC-VERIFY] Evaluator non-valid (${evalResult.status}) for phase ${currentPhaseId} — raw excerpt: ${rawExcerpt}`,
    );
  }

  const parsed = evalResult.data!;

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
