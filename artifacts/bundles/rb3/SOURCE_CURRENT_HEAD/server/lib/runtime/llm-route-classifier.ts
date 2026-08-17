import { callModel } from "./providers";
import { getProviderModelPriority } from "./providers/runtime-model-cascade";
import type { RouteFamilyId } from "./route-families";
import { SYNTHESIS_ROUTE_FAMILIES } from "@shared/synthesis-failure";

/**
 * Exported so routes.ts can validate LLM results against the canonical enum.
 * Derived from `SYNTHESIS_ROUTE_FAMILIES` (the single source of truth) rather
 * than hand-listing the members, so a family added to / removed from the
 * canonical union can never leave this accepted-output set stale.
 */
export const VALID_FAMILIES = new Set<RouteFamilyId>(SYNTHESIS_ROUTE_FAMILIES);

/**
 * Route classification uses the same canonical production waterfall as every
 * other RESONANCE runtime call. The configured strongest OpenAI model remains
 * the primary identity even when it is temporarily quarantined and skipped.
 */
function getClassifierPrimaryModel(): string {
  return getProviderModelPriority("openai")[0];
}

/**
 * Outcome of a single route classifier attempt.
 *   "success"        — model returned a valid route family string
 *   "empty_output"   — model returned a response that does not match any known
 *                      family (includes blank/empty string responses)
 *   "provider_error" — the API call threw an error (network, rate-limit, etc.)
 *   "timeout"        — the overall classifier timeout fired before any attempt
 *                      could complete; emitted for the primary model at index 0
 */
export type RouteClassifierAttemptOutcome =
  | "success"
  | "empty_output"
  | "provider_error"
  | "timeout";

/**
 * Structured metadata returned alongside the classification result.
 * Callers may write this to the session adaptiveIntelligence blob so the
 * canary gate and admin diagnostics can inspect classifier behavior.
 */
export interface RouteClassifierCascadeResult {
  /** Classified route family, or null when all candidates failed. */
  family: RouteFamilyId | null;
  /** The strongest configured OpenAI model at the start of the canonical runtime waterfall. */
  primaryModel: string;
  /** The model that produced the winning result, or null when all failed. */
  winningModel: string | null;
  /** Outcome of the primary model attempt. */
  primaryOutcome: RouteClassifierAttemptOutcome;
  /**
   * True when the primary model did not succeed and a fallback model was used.
   * This is the "degradedFromPrimary" signal consumed by the canary gate.
   */
  degradedFromPrimary: boolean;
}

const SYSTEM_PROMPT = `You are a routing classifier. Given a user's prompt, pick exactly ONE of these five route families that best fits the user's intent.

FAMILIES:
1. symbolic_creative_platform — Music, art, film, literature, poetry, creative work, symbolism, aesthetic analysis, brand voice, storytelling, content creation.
2. decision_ethics_tradeoff — Moral or ethical questions, right/wrong, values conflicts, normative judgments, business tradeoffs, strategic decisions (build vs buy, acquisitions, layoffs, approvals), "should we proceed", harm/fairness/justice questions.
3. diagnostic_software_architecture — Technical debugging, code problems, software architecture, system design, database issues, API design, performance, deployment, infrastructure.
4. research_analysis_evidence — Factual research, scientific findings, evidence review, "what does research say", data/statistics, academic topics, fact-checking, analytical summaries of knowledge.
5. personal_advisory_reflection — Personal life questions, relationships, career, health choices, emotional processing, consumer purchase decisions, "should I", "what do I do", personal situations.

Rules:
- Pick the single best family. Respond with ONLY the family identifier — nothing else.
- Valid responses: symbolic_creative_platform | decision_ethics_tradeoff | diagnostic_software_architecture | research_analysis_evidence | personal_advisory_reflection
- PRIORITY RULE: If the question involves a business, financial, or professional strategic decision — even if phrased as "should I" or "what do I do" — and contains business context signals (company metrics like ARR/revenue/equity/valuation/runway/customers/employees, co-founder dynamics, product strategy, investment terms, hiring, pivoting a product, competitive market decisions, contract/client decisions) → decision_ethics_tradeoff
- PRIORITY RULE: Personal career decisions with financial stakes (quit a job, accept an offer, negotiate salary, start a business, travel instead of working) — even if ethics-framed ("is it irresponsible", "is it wrong to", "financially irresponsible") — belong to personal_advisory_reflection. Use decision_ethics_tradeoff ONLY for abstract ethical principles, normative philosophy, or business-level strategic dilemmas (not personal life decisions).
- If a question sounds ethical/moral (is X wrong, should X be allowed, is it right to) → decision_ethics_tradeoff
- If a question is about a purely personal life situation (relationships, grief, health choices, emotional processing, consumer purchases, family dynamics) → personal_advisory_reflection
- "should I" alone is NOT sufficient to route to personal_advisory_reflection — look at the subject matter first
- If asking what research/science says about something → research_analysis_evidence
- If asking about code or technical systems → diagnostic_software_architecture
- If about art, music, stories, creative work → symbolic_creative_platform`;

/**
 * Module-level counter: tracks consecutive primary-model empty-output results.
 * Resets to 0 on any primary success. Increments on every primary empty_output.
 * When it reaches PRIMARY_EMPTY_OUTPUT_HIGH_SEVERITY_THRESHOLD, a high-severity
 * log is emitted (user sessions are NOT stopped).
 *
 * Exported (with underscore prefix) for test reset via _resetPrimaryEmptyOutputCount().
 */
let _primaryEmptyOutputCount = 0;
export const PRIMARY_EMPTY_OUTPUT_HIGH_SEVERITY_THRESHOLD = 3;

/** Reset the module-level counter — for use in tests only. */
export function _resetPrimaryEmptyOutputCount(): void {
  _primaryEmptyOutputCount = 0;
}

/** Read the current counter value — for use in tests only. */
export function _getPrimaryEmptyOutputCount(): number {
  return _primaryEmptyOutputCount;
}

/**
 * Emit a structured route_classifier_attempt audit event.
 * Uses console.info so it appears in structured log sinks without a session ID.
 */
function _emitAttemptEvent(params: {
  model: string;
  provider: string;
  cascadeIndex: number;
  outcome: RouteClassifierAttemptOutcome;
  rawOutputLength: number;
}): void {
  console.info(
    `[route_classifier_attempt] ${JSON.stringify({
      event: "route_classifier_attempt",
      model: params.model,
      provider: params.provider,
      cascadeIndex: params.cascadeIndex,
      outcome: params.outcome,
      rawOutputLength: params.rawOutputLength,
    })}`,
  );
}

/**
 * Emit a structured route_classifier_cascade_resolved event when a fallback model wins.
 */
function _emitCascadeResolvedEvent(params: {
  primaryModel: string;
  winningModel: string;
  primaryOutcome: RouteClassifierAttemptOutcome;
  degradedFromPrimary: boolean;
}): void {
  console.info(
    `[route_classifier_cascade_resolved] ${JSON.stringify({
      event: "route_classifier_cascade_resolved",
      primaryModel: params.primaryModel,
      winningModel: params.winningModel,
      primaryOutcome: params.primaryOutcome,
      degradedFromPrimary: params.degradedFromPrimary,
    })}`,
  );
}

/**
 * Classify the route family for `input` using a cascade of LLM models.
 *
 * Returns the full cascade result including metadata. Use this when the caller
 * needs to persist classifier diagnostics (e.g. to adaptiveIntelligence).
 *
 * Race safety: the timeout clears itself when the cascade settles normally, and
 * a `timedOut` flag fences all event emission and counter mutation so a cascade
 * that resolves after the timeout cannot emit conflicting telemetry.
 */
export async function classifyRouteFamilyWithLLMDetailed(
  input: string,
  timeoutMs = 12_000,
): Promise<RouteClassifierCascadeResult> {
  const truncated = input.slice(0, 1200);
  const primaryModel = getClassifierPrimaryModel();
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error(`Route classifier timed out after ${timeoutMs}ms`));
  }, timeoutMs);
  timer.unref?.();

  try {
    const result = await callModel({
      provider: "openai",
      role: "route_classifier",
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: truncated },
      ],
      maxTokens: 64,
      skipInspection: true,
      signal: controller.signal,
      modelAttemptTimeoutMs: Math.max(3_000, Math.min(12_000, Math.floor(timeoutMs / 3))),
    });

    const attempts = result.modelCascade?.attempts ?? [{
      provider: result.provider ?? "openai",
      model: result.model,
      role: "route_classifier",
      outcome: "success" as const,
    }];
    for (let i = 0; i < attempts.length; i++) {
      const attempt = attempts[i];
      const outcome: RouteClassifierAttemptOutcome = attempt.outcome === "success"
        ? "success"
        : attempt.outcome === "empty_output"
          ? "empty_output"
          : "provider_error";
      _emitAttemptEvent({
        model: attempt.model,
        provider: attempt.provider,
        cascadeIndex: i,
        outcome,
        rawOutputLength: attempt.outcome === "success" ? result.output.length : 0,
      });
    }

    const primaryAttempt = attempts.find(a => a.provider === "openai" && a.model === primaryModel);
    const primaryOutcome: RouteClassifierAttemptOutcome = primaryAttempt?.outcome === "success"
      ? "success"
      : primaryAttempt?.outcome === "empty_output"
        ? "empty_output"
        : "provider_error";

    if (primaryOutcome === "success") {
      _primaryEmptyOutputCount = 0;
    } else if (primaryOutcome === "empty_output") {
      _primaryEmptyOutputCount++;
      if (_primaryEmptyOutputCount >= PRIMARY_EMPTY_OUTPUT_HIGH_SEVERITY_THRESHOLD) {
        console.error(
          `[LLM-ROUTE-CLASSIFIER] primaryEmptyOutputCount=${_primaryEmptyOutputCount} ` +
          `threshold=${PRIMARY_EMPTY_OUTPUT_HIGH_SEVERITY_THRESHOLD} model=${primaryModel}`,
        );
      }
    }

    const raw = result.output.trim().toLowerCase().replace(/[^a-z_]/g, "");
    let family: RouteFamilyId | null = VALID_FAMILIES.has(raw as RouteFamilyId)
      ? raw as RouteFamilyId
      : null;
    if (!family) {
      for (const candidate of VALID_FAMILIES) {
        if (raw.includes(candidate)) { family = candidate; break; }
      }
    }

    const winningModel = result.model || null;
    const degradedFromPrimary =
      (result.provider ?? "openai") !== "openai" || winningModel !== primaryModel;
    if (winningModel && degradedFromPrimary) {
      _emitCascadeResolvedEvent({
        primaryModel,
        winningModel,
        primaryOutcome,
        degradedFromPrimary: true,
      });
    }

    if (!family) {
      console.warn(`[LLM-ROUTE-CLASSIFIER] unexpected_output="${result.output.trim().slice(0, 80)}"`);
    } else {
      console.info(`[LLM-ROUTE-CLASSIFIER] cascade_winner model=${winningModel} family="${family}"`);
    }

    return { family, primaryModel, winningModel, primaryOutcome, degradedFromPrimary };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    _emitAttemptEvent({
      model: primaryModel,
      provider: "openai",
      cascadeIndex: 0,
      outcome: timedOut ? "timeout" : "provider_error",
      rawOutputLength: 0,
    });
    console.warn(`[LLM-ROUTE-CLASSIFIER] ${timedOut ? "timeout" : "failure"}: ${message}`);
    return {
      family: null,
      primaryModel,
      winningModel: null,
      primaryOutcome: timedOut ? "timeout" : "provider_error",
      degradedFromPrimary: false,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Backward-compatible family-only wrapper. */
export async function classifyRouteFamilyWithLLM(
  input: string,
  timeoutMs = 60_000,
): Promise<RouteFamilyId | null> {
  return (await classifyRouteFamilyWithLLMDetailed(input, timeoutMs)).family;
}
