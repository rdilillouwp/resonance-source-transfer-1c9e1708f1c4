import { callModel } from "./providers";
import {
  OPENAI_4O_MINI_MODEL,
  OPENAI_4O_MODEL,
} from "./providers/model-defaults";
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
 * Ordered model fallback candidates for route classification.
 * Mini-first (fast/cheap), then progressively more capable models.
 * Derived from constants in model-defaults.ts to stay consistent with
 * OPENAI_JUDGE_MODEL_PRIORITY. The total 12 s timeout budget is shared
 * across all attempts (not per-attempt).
 *
 * API compatibility note: all models are called via callModel(), which
 * routes through the OpenAI provider layer. The provider already:
 *   - Uses max_completion_tokens (not max_tokens) for all OpenAI models
 *   - Suppresses the temperature parameter for o-series models
 *     (via _modelRejectsTemperature in providers/openai.ts)
 * No additional API compatibility fix is needed in this file.
 *
 * Note: gpt-5-mini was previously the primary model but was removed after
 * it consistently produced empty output (empty_output outcome) on every
 * classification attempt, causing systematic SYSTEMATIC_CLASSIFIER_EMPTY_OUTPUT
 * canary gate failures. gpt-4o-mini is now the primary classifier.
 */
const CLASSIFIER_MODEL_CANDIDATES: readonly string[] = [
  OPENAI_4O_MINI_MODEL,  // gpt-4o-mini — primary (fast/cheap/reliable)
  OPENAI_4O_MODEL,       // gpt-4o     — fallback
];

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
  /** The model that was attempted first (index 0 in CLASSIFIER_MODEL_CANDIDATES). */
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
  timeoutMs = 12000,
): Promise<RouteClassifierCascadeResult> {
  const truncated = input.slice(0, 1200);
  const primaryModel = CLASSIFIER_MODEL_CANDIDATES[0];

  // Shared cancellation flag: set to true by whichever path wins the race.
  // Once set, the losing path suppresses all event emission and state mutation.
  let timedOut = false;
  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;

  const raceTimeout = new Promise<RouteClassifierCascadeResult>((resolve) => {
    timeoutHandle = setTimeout(() => {
      if (timedOut) return; // cascade already won — should not happen, but guard anyway
      timedOut = true;
      // Emit a timeout attempt event for the primary model — we know index 0
      // was at least started. The in-flight classifyCall is abandoned (fenced).
      _emitAttemptEvent({
        model: primaryModel,
        provider: "openai",
        cascadeIndex: 0,
        outcome: "timeout",
        rawOutputLength: 0,
      });
      resolve({
        family: null,
        primaryModel,
        winningModel: null,
        primaryOutcome: "timeout",
        degradedFromPrimary: false,
      });
    }, timeoutMs);
  });

  const classifyCall = (async (): Promise<RouteClassifierCascadeResult> => {
    let primaryOutcome: RouteClassifierAttemptOutcome = "provider_error";

    for (let i = 0; i < CLASSIFIER_MODEL_CANDIDATES.length; i++) {
      // If the timeout has already fired, stop the cascade and suppress all
      // further emissions — the result will be discarded anyway.
      if (timedOut) {
        return {
          family: null,
          primaryModel,
          winningModel: null,
          primaryOutcome,
          degradedFromPrimary: false,
        };
      }

      const model = CLASSIFIER_MODEL_CANDIDATES[i];
      const isPrimary = i === 0;

      try {
        const result = await callModel({
          provider: "openai",
          model,
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: truncated },
          ],
          maxTokens: 30,
          skipInspection: true,
        });

        // Check again after the awaited call — timeout may have fired during it.
        if (timedOut) {
          return {
            family: null,
            primaryModel,
            winningModel: null,
            primaryOutcome,
            degradedFromPrimary: false,
          };
        }

        const raw = result.output.trim().toLowerCase().replace(/[^a-z_]/g, "");

        if (VALID_FAMILIES.has(raw as RouteFamilyId)) {
          _emitAttemptEvent({ model, provider: "openai", cascadeIndex: i, outcome: "success", rawOutputLength: result.output.length });

          if (isPrimary) {
            primaryOutcome = "success";
            _primaryEmptyOutputCount = 0;
          } else {
            _emitCascadeResolvedEvent({ primaryModel, winningModel: model, primaryOutcome, degradedFromPrimary: true });
          }

          console.info(`[LLM-ROUTE-CLASSIFIER] cascade_winner model=${model} family="${raw}"`);
          return {
            family: raw as RouteFamilyId,
            primaryModel,
            winningModel: model,
            primaryOutcome: isPrimary ? "success" : primaryOutcome,
            degradedFromPrimary: !isPrimary,
          };
        }

        // Partial match scan
        for (const family of VALID_FAMILIES) {
          if (raw.includes(family)) {
            _emitAttemptEvent({ model, provider: "openai", cascadeIndex: i, outcome: "success", rawOutputLength: result.output.length });

            if (isPrimary) {
              primaryOutcome = "success";
              _primaryEmptyOutputCount = 0;
            } else {
              _emitCascadeResolvedEvent({ primaryModel, winningModel: model, primaryOutcome, degradedFromPrimary: true });
            }

            console.info(`[LLM-ROUTE-CLASSIFIER] cascade_winner model=${model} family="${family}" (partial_match)`);
            return {
              family,
              primaryModel,
              winningModel: model,
              primaryOutcome: isPrimary ? "success" : primaryOutcome,
              degradedFromPrimary: !isPrimary,
            };
          }
        }

        // Unrecognized output (includes genuinely empty responses).
        _emitAttemptEvent({ model, provider: "openai", cascadeIndex: i, outcome: "empty_output", rawOutputLength: result.output.length });

        if (isPrimary) {
          primaryOutcome = "empty_output";
          _primaryEmptyOutputCount++;
          if (_primaryEmptyOutputCount >= PRIMARY_EMPTY_OUTPUT_HIGH_SEVERITY_THRESHOLD) {
            console.error(
              `[LLM-ROUTE-CLASSIFIER][HIGH-SEVERITY] primaryEmptyOutputCount=${_primaryEmptyOutputCount} has reached threshold=${PRIMARY_EMPTY_OUTPUT_HIGH_SEVERITY_THRESHOLD}. ` +
                `Primary model "${primaryModel}" has returned empty/unrecognized output ${_primaryEmptyOutputCount} consecutive times. ` +
                `Cascade to fallback models is now systematic — investigate primary model availability.`,
            );
          }
        }

        console.warn(`[LLM-ROUTE-CLASSIFIER] model=${model} unexpected_output="${result.output.trim().slice(0, 80)}" trying_next=true`);
      } catch (err) {
        if (timedOut) {
          return {
            family: null,
            primaryModel,
            winningModel: null,
            primaryOutcome,
            degradedFromPrimary: false,
          };
        }

        _emitAttemptEvent({ model, provider: "openai", cascadeIndex: i, outcome: "provider_error", rawOutputLength: 0 });

        if (isPrimary) {
          primaryOutcome = "provider_error";
        }

        console.warn(`[LLM-ROUTE-CLASSIFIER] model=${model} failed="${err instanceof Error ? err.message : String(err)}" trying_next=true`);
      }
    }

    // All candidates failed.
    console.warn("[LLM-ROUTE-CLASSIFIER] cascade_outcome=all_candidates_failed returning null");
    return {
      family: null,
      primaryModel,
      winningModel: null,
      primaryOutcome,
      degradedFromPrimary: false,
    };
  })();

  // Race: first settler wins. The loser is fenced by timedOut flag.
  const winner = await Promise.race([
    classifyCall.then((r) => {
      if (!timedOut && timeoutHandle !== null) {
        clearTimeout(timeoutHandle);
      }
      timedOut = true; // fence the timeout path from emitting events
      return r;
    }),
    raceTimeout,
  ]);

  return winner;
}

/**
 * Classify the route family for `input` using a cascade of LLM models.
 *
 * Returns the classified family or null when all candidates fail / timeout.
 * Backward-compatible wrapper around classifyRouteFamilyWithLLMDetailed().
 */
export async function classifyRouteFamilyWithLLM(
  input: string,
  timeoutMs = 12000,
): Promise<RouteFamilyId | null> {
  const result = await classifyRouteFamilyWithLLMDetailed(input, timeoutMs);
  return result.family;
}
