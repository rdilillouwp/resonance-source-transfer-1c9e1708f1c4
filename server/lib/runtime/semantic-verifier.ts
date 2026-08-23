import { createHash } from "crypto";
import { callSemanticVerifierModel } from "./providers";
import { recordPhaseDegradation } from "./phase-degradation-tracker";
import { featureFlags } from "./feature-flags";
import type { PhaseDegradation } from "@shared/canonical-types";
import { parseStructuredEvaluatorResponse } from "./structured-evaluator-response";
import { getPhaseDependency } from "./phase-dependency-map";

export type SemanticJudgmentVerdict = "pass" | "repairable" | "major_failure";
export type SemanticVerdict = SemanticJudgmentVerdict | "skip" | "unavailable";
export type SemanticVerificationAvailability = "available" | "skipped" | "unavailable";
export type SemanticVerificationUnavailableReason =
  | "provider_error"
  | "provider_timeout"
  | "empty_response"
  | "truncated_response"
  | "json_not_found"
  | "json_parse_error"
  | "schema_validation_error"
  | "canonical_context_incomplete"
  | "canonical_context_too_large";

export interface SemanticVerificationJudgment {
  availability: "available";
  coherenceScore: number;
  contradictionDetected: boolean;
  unsupportedInference: boolean;
  verdict: SemanticJudgmentVerdict;
  reason: string;
}

export interface SemanticVerificationSkipped {
  availability: "skipped";
  verdict: "skip";
  reason: string;
}

export interface SemanticVerificationUnavailable {
  availability: "unavailable";
  verdict: "unavailable";
  reason: string;
  unavailableReason: SemanticVerificationUnavailableReason;
  /**
   * A verifier outage is a required-enforcement degradation, but never a
   * semantic judgment about the completed phase artifact.
   */
  degradation: PhaseDegradation;
}

export type SemanticVerificationResult =
  | SemanticVerificationJudgment
  | SemanticVerificationSkipped
  | SemanticVerificationUnavailable;

export function isSemanticRepairableResult(
  result: SemanticVerificationResult,
): result is SemanticVerificationJudgment {
  return result.availability === "available" &&
    (result.verdict === "repairable" || result.verdict === "major_failure");
}

const SEMANTIC_VERIFICATION_FIRST_EVENT_TIMEOUT_MS = 15_000;
const SEMANTIC_VERIFICATION_STREAM_IDLE_TIMEOUT_MS = 15_000;
const SEMANTIC_VERIFICATION_ATTEMPT_TIMEOUT_MS = 45_000;
const SEMANTIC_VERIFICATION_OPERATION_TIMEOUT_MS = 60_000;
// Task #2446: raised from 500 to 1500 to accommodate the declared schema
// (coherence_score + contradiction_detected + unsupported_inference + verdict
// + reason + failure_context) with capped reason fields. 500 was too low for
// the full schema and caused systematic truncation (Unexpected end of JSON).
const SEMANTIC_VERIFICATION_MAX_TOKENS = 1500;
const MIN_PHASES_FOR_VERIFICATION = 4;
const MAX_CANONICAL_VERIFICATION_CONTEXT_CHARS = 18_000;

export interface CanonicalSemanticVerificationContext {
  manifestVersion: "semantic-verification-context-v1";
  manifestHash: string;
  renderedPriorArtifacts: string;
  dependencyArtifacts: Array<{ phaseId: string; outputHash: string }>;
}

export type CanonicalSemanticVerificationContextBuildResult =
  | { ok: true; context: CanonicalSemanticVerificationContext }
  | {
    ok: false;
    unavailableReason: "canonical_context_incomplete" | "canonical_context_too_large";
    reason: string;
  };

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

async function runWithProgressTimeout<T>(
  execute: (signal: AbortSignal, onProgress: (delta: string) => void) => Promise<T>,
  operationDeadlineAt: number,
  externalSignal?: AbortSignal,
): Promise<T> {
  throwExternalAbort(externalSignal, "before_start");

  const controller = new AbortController();
  let timeoutError: SemanticVerificationTimeoutError | null = null;
  let externallyAborted = false;
  const onExternalAbort = () => {
    externallyAborted = true;
    controller.abort(externalSignal?.reason);
  };
  externalSignal?.addEventListener("abort", onExternalAbort, { once: true });

  const remainingOperationMs = Math.max(1, operationDeadlineAt - Date.now());
  const abortForTimeout = (timeoutMs: number) => {
    timeoutError = new SemanticVerificationTimeoutError(timeoutMs);
    controller.abort(timeoutError);
  };
  const operationTimer = setTimeout(
    () => abortForTimeout(SEMANTIC_VERIFICATION_OPERATION_TIMEOUT_MS),
    remainingOperationMs,
  );
  const attemptTimer = setTimeout(
    () => abortForTimeout(SEMANTIC_VERIFICATION_ATTEMPT_TIMEOUT_MS),
    Math.min(SEMANTIC_VERIFICATION_ATTEMPT_TIMEOUT_MS, remainingOperationMs),
  );
  let idleTimer = setTimeout(
    () => abortForTimeout(SEMANTIC_VERIFICATION_FIRST_EVENT_TIMEOUT_MS),
    Math.min(SEMANTIC_VERIFICATION_FIRST_EVENT_TIMEOUT_MS, remainingOperationMs),
  );
  const onProgress = (delta: string) => {
    if (delta.length === 0 || controller.signal.aborted) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(
      () => abortForTimeout(SEMANTIC_VERIFICATION_STREAM_IDLE_TIMEOUT_MS),
      Math.min(SEMANTIC_VERIFICATION_STREAM_IDLE_TIMEOUT_MS, Math.max(1, operationDeadlineAt - Date.now())),
    );
  };

  try {
    return await execute(controller.signal, onProgress);
  } catch (err) {
    if (externallyAborted || externalSignal?.aborted) {
      throwExternalAbort(externalSignal, "provider_call");
      throw err;
    }
    if (timeoutError) throw timeoutError;
    throw err;
  } finally {
    clearTimeout(operationTimer);
    clearTimeout(attemptTimer);
    clearTimeout(idleTimer);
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
 * Builds the complete dependency-relevant context for semantic inspection.
 * It deliberately refuses to slice artifacts: a verifier can only judge
 * against a manifest it can receive faithfully, never an arbitrary prefix.
 */
export function buildCanonicalSemanticVerificationContext(input: {
  currentPhaseId: string;
  currentOutput: string;
  priorOutputs: Record<string, string>;
  phaseOrder: string[];
  userInput: string;
}): CanonicalSemanticVerificationContextBuildResult {
  const currentPhaseIndex = input.phaseOrder.indexOf(input.currentPhaseId);
  if (currentPhaseIndex < 0) {
    return {
      ok: false,
      unavailableReason: "canonical_context_incomplete",
      reason: "Canonical semantic context unavailable: current phase is absent from the sealed route",
    };
  }

  const requiredReads = getPhaseDependency(input.currentPhaseId).reads
    .filter(node => node !== "user.input");
  const priorPhaseIds = input.phaseOrder.slice(0, currentPhaseIndex);
  const selected = new Map<string, string>();

  for (const requiredRead of requiredReads) {
    const writer = [...priorPhaseIds].reverse().find(phaseId =>
      getPhaseDependency(phaseId).writes.includes(requiredRead) &&
      typeof input.priorOutputs[phaseId] === "string" &&
      input.priorOutputs[phaseId].trim().length > 0,
    );
    if (!writer) {
      return {
        ok: false,
        unavailableReason: "canonical_context_incomplete",
        reason: `Canonical semantic context unavailable: required dependency ${requiredRead} has no durable prior artifact`,
      };
    }
    selected.set(writer, input.priorOutputs[writer]);
  }

  const selectedArtifacts = [...selected.entries()].sort(([left], [right]) => left.localeCompare(right));
  const dependencyArtifacts = selectedArtifacts.map(([phaseId, output]) => ({
    phaseId,
    outputHash: computeOutputHash(output),
  }));
  const renderedPriorArtifacts = selectedArtifacts
    .map(([phaseId, output]) => `--- CANONICAL ARTIFACT ${phaseId} sha256:${computeOutputHash(output)} ---\n${output}`)
    .join("\n\n");
  const totalChars = input.userInput.length + input.currentOutput.length + renderedPriorArtifacts.length;
  if (totalChars > MAX_CANONICAL_VERIFICATION_CONTEXT_CHARS) {
    return {
      ok: false,
      unavailableReason: "canonical_context_too_large",
      reason: `Canonical semantic context unavailable: complete dependency manifest exceeds ${MAX_CANONICAL_VERIFICATION_CONTEXT_CHARS} characters`,
    };
  }

  const manifestPayload = JSON.stringify({
    version: "semantic-verification-context-v1",
    currentPhaseId: input.currentPhaseId,
    currentOutputHash: computeOutputHash(input.currentOutput),
    userInputHash: computeOutputHash(input.userInput),
    dependencyArtifacts,
  });
  return {
    ok: true,
    context: {
      manifestVersion: "semantic-verification-context-v1",
      manifestHash: computeOutputHash(manifestPayload),
      renderedPriorArtifacts,
      dependencyArtifacts,
    },
  };
}

function unavailableResult(
  sessionId: number,
  phaseId: string,
  unavailableReason: SemanticVerificationUnavailableReason,
  reason: string,
): SemanticVerificationUnavailable {
  recordPhaseDegradation(
    sessionId,
    "semantic-verifier.verification",
    reason,
    { severity: "required", phaseId },
  );
  return {
    availability: "unavailable",
    verdict: "unavailable",
    reason,
    unavailableReason,
    degradation: {
      used: true,
      reason,
      layer: "semantic-verifier.verification",
      severity: "required",
      phaseId,
      timestamp: Date.now(),
    },
  };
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
function _looksLikeCorruptionOrRefusal(result: SemanticVerificationJudgment): boolean {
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
  canonicalContext?: CanonicalSemanticVerificationContextBuildResult,
): Promise<SemanticVerificationResult> {
  throwExternalAbort(externalSignal, "entry");
  if (totalPhasesInRoute <= MIN_PHASES_FOR_VERIFICATION - 1) {
    return {
      availability: "skipped",
      verdict: "skip",
      reason: `Skipped: session has ≤${MIN_PHASES_FOR_VERIFICATION - 1} phases in route (throughput guard)`,
    };
  }

  if (!priorOutputsSummary || priorOutputsSummary.trim().length < 50) {
    return {
      availability: "skipped",
      verdict: "skip",
      reason: "Skipped: insufficient prior output for comparison",
    };
  }

  if (!canonicalContext?.ok) {
    const unavailableReason = canonicalContext?.unavailableReason ?? "canonical_context_incomplete";
    const reason = canonicalContext?.reason ?? "Canonical semantic context unavailable: no dependency manifest was supplied";
    return unavailableResult(sessionId, currentPhaseId, unavailableReason, reason);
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
      canonicalContext.context,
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
    rawResult.availability === "available" &&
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
  canonicalContext: CanonicalSemanticVerificationContext,
  userInput: string,
  userApiKey?: string,
  externalSignal?: AbortSignal,
): Promise<SemanticVerificationResult> {
  const operationDeadlineAt = Date.now() + SEMANTIC_VERIFICATION_OPERATION_TIMEOUT_MS;
  try {
    throwExternalAbort(externalSignal, "before_initial_call");
    const firstResult = await callWithTimeout(
      userInput,
      canonicalContext,
      currentOutput,
      currentPhaseId,
      undefined,
      userApiKey,
      externalSignal,
      operationDeadlineAt,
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
          userInput,
          canonicalContext,
          currentOutput,
          currentPhaseId,
          firstResult.reason,
          userApiKey,
          externalSignal,
          operationDeadlineAt,
        );
        throwExternalAbort(externalSignal, "after_retry_call");

        console.log(`[SEMANTIC-VERIFY] Session ${sessionId} phase ${currentPhaseId}: retry coherence=${retryResult.coherenceScore}/10, verdict=${retryResult.verdict}`);

        if (retryResult.verdict === "pass") {
          return retryResult;
        }

        return retryResult;
      } catch (retryErr: unknown) {
        if (isExternalAbort(retryErr, externalSignal)) {
          throwExternalAbort(externalSignal, "retry_catch");
          throw retryErr;
        }
        const retryMsg = retryErr instanceof Error ? retryErr.message?.slice(0, 100) : String(retryErr).slice(0, 100);
        console.warn(`[SEMANTIC-VERIFY] Session ${sessionId} phase ${currentPhaseId}: confirmation retry unavailable — ${retryMsg}`);
        // The first result is a valid semantic judgment. A failed confirmation
        // attempt must not recast it as a provider-created repair signal.
        return {
          ...firstResult,
          reason: `${firstResult.reason} (verifier confirmation unavailable)`,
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
    const unavailableReason = classifyUnavailableReason(errMsg);
    const reason = unavailableReason === "provider_timeout"
      ? "Semantic verification unavailable: provider timeout"
      : `Semantic verification unavailable: ${unavailableReason}`;
    console.warn(`[SEMANTIC-VERIFY] Session ${sessionId} phase ${currentPhaseId}: ${reason}`);

    // Required enforcement must see the verifier outage, but the completed
    // phase artifact must not be scored as defective or regenerated.
    recordPhaseDegradation(
      sessionId,
      "semantic-verifier.verification",
      reason,
      { severity: "required", phaseId: currentPhaseId },
    );

    return {
      availability: "unavailable",
      verdict: "unavailable",
      reason,
      unavailableReason,
      degradation: {
        used: true,
        reason,
        layer: "semantic-verifier.verification",
        severity: "required",
        phaseId: currentPhaseId,
        timestamp: Date.now(),
      },
    };
  }
}

function classifyUnavailableReason(errorMessage: string): SemanticVerificationUnavailableReason {
  const normalized = errorMessage.toLowerCase();
  if (normalized.includes("timed out") || normalized.includes("timeout")) return "provider_timeout";
  if (normalized.includes("empty_response")) return "empty_response";
  if (normalized.includes("truncated_response")) return "truncated_response";
  if (normalized.includes("json_not_found")) return "json_not_found";
  if (normalized.includes("json_parse_error")) return "json_parse_error";
  if (normalized.includes("schema_validation_error")) return "schema_validation_error";
  return "provider_error";
}

async function callWithTimeout(
  userInput: string,
  canonicalContext: CanonicalSemanticVerificationContext,
  currentOutput: string,
  currentPhaseId: string,
  failureContext?: string,
  // Task #1752 — user OpenAI key for BYOK sessions (openai provider only).
  // When set AND featureFlags.semanticVerifierUsesByok is ON, this key is
  // forwarded to callModel so the call is billed to the user rather than the
  // operator. Anthropic/Gemini keys must never reach this parameter.
  userApiKey?: string,
  externalSignal?: AbortSignal,
  operationDeadlineAt: number = Date.now() + SEMANTIC_VERIFICATION_OPERATION_TIMEOUT_MS,
): Promise<SemanticVerificationJudgment> {
  throwExternalAbort(externalSignal, "before_call_model");
  const userContent = failureContext
    ? `RETRY — previous verification found: ${failureContext}\n\nRe-evaluate against this identical canonical context.\n\n${formatCanonicalContext(canonicalContext, currentPhaseId, currentOutput, userInput)}`
    : formatCanonicalContext(canonicalContext, currentPhaseId, currentOutput, userInput);

  // Task #1752 — use BYOK key only when flag is ON and a key was supplied.
  // We set openAiUserApiKey (NOT userApiKey) so dispatchProviderCall forwards
  // it safely to callOpenAI without risking cross-provider key contamination
  // in failover paths. userApiKey carries the session's primary provider key
  // which may be an Anthropic/Gemini key — it must never reach callOpenAI.
  const effectiveOpenAiUserApiKey = featureFlags.semanticVerifierUsesByok ? userApiKey : undefined;

  const result = await runWithProgressTimeout(
    (signal, onProgress) => callSemanticVerifierModel({
      role: "semantic_verifier",
      messages: [
        { role: "system", content: VERIFICATION_PROMPT },
        { role: "user", content: userContent },
      ],
      maxTokens: SEMANTIC_VERIFICATION_MAX_TOKENS,
      structuredOutputSchema: {
        name: "semantic_verification",
        description: "Strict semantic-verification judgment.",
        schema: {
          type: "object",
          additionalProperties: false,
          required: [
            "coherence_score",
            "contradiction_detected",
            "unsupported_inference",
            "verdict",
            "reason",
            "failure_context",
          ],
          properties: {
            coherence_score: { type: "number", minimum: 0, maximum: 10 },
            contradiction_detected: { type: "boolean" },
            unsupported_inference: { type: "boolean" },
            verdict: { type: "string", enum: ["pass", "repairable", "major_failure"] },
            reason: { type: "string" },
            failure_context: { type: "string" },
          },
        },
      },
      skipInspection: true,
      signal,
      onProgress,
      ...(effectiveOpenAiUserApiKey ? { openAiUserApiKey: effectiveOpenAiUserApiKey } : {}),
    }),
    operationDeadlineAt,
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
    throw new Error(
      `[SEMANTIC-VERIFY] Evaluator non-valid (${evalResult.status}) for phase ${currentPhaseId}`,
    );
  }

  const parsed = evalResult.data!;

  const rawVerdict = parsed.verdict;
  if (
    typeof parsed.coherence_score !== "number" ||
    typeof parsed.contradiction_detected !== "boolean" ||
    typeof parsed.unsupported_inference !== "boolean" ||
    (rawVerdict !== "pass" && rawVerdict !== "repairable" && rawVerdict !== "major_failure")
  ) {
    throw new Error(`[SEMANTIC-VERIFY] Evaluator schema_validation_error for phase ${currentPhaseId}`);
  }

  const coherenceScore = Math.max(0, Math.min(10, Math.round(parsed.coherence_score)));
  const contradictionDetected = parsed.contradiction_detected;
  const unsupportedInference = parsed.unsupported_inference;

  const verdict: SemanticJudgmentVerdict = rawVerdict;

  return {
    availability: "available",
    coherenceScore,
    contradictionDetected,
    unsupportedInference,
    verdict,
    reason: (typeof parsed.reason === "string" ? parsed.reason : "") || (typeof parsed.failure_context === "string" ? parsed.failure_context : ""),
  };
}

function formatCanonicalContext(
  context: CanonicalSemanticVerificationContext,
  currentPhaseId: string,
  currentOutput: string,
  userInput: string,
): string {
  const manifestLines = context.dependencyArtifacts
    .map(({ phaseId, outputHash }) => `${phaseId}=sha256:${outputHash}`)
    .join("\n");
  return `CANONICAL DEPENDENCY MANIFEST:
version=${context.manifestVersion}
manifest_sha256=${context.manifestHash}
${manifestLines}

CANONICAL PRIOR ARTIFACTS:
${context.renderedPriorArtifacts}

CURRENT PHASE OUTPUT (${currentPhaseId}):
${currentOutput}

USER INPUT:
${userInput}`;
}
