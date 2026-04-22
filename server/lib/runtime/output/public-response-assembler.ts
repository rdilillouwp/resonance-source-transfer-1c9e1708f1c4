// Public response assembler — entry point for the new output architecture
// (task #773).
//
// Responsibilities:
//   1. Take an InternalAssessment + the synthesized answer string.
//   2. Pick the response mode via `selectResponseMode(assessment)`.
//   3. Run the matching generator (honest_failure | qualified | strong).
//   4. Apply the banned-language and naked-estimate filters as a final
//      pass. If a filter hit lands on a string field that can't be safely
//      dropped, we collapse the response into honest_failure.
//   5. Return the typed PublicResponse, OR `null` when the
//      `PUBLIC_RESPONSE_V2` feature flag is OFF.
//
// The legacy generator-registry seam (registerGenerator / __resetGeneratorsForTests)
// is preserved so tests and adapters can swap implementations.

import type {
  PublicResponse,
  ConfidencePosture,
  InternalAssessment,
  AnswerabilityBand,
} from "@shared/canonical-types";
import { featureFlags } from "../feature-flags";
import { generateHonestFailureResponse } from "./honest-failure-generator";
import { generateQualifiedAnswerResponse } from "./qualified-answer-generator";
import { generateStrongAnswerResponse } from "./strong-answer-generator";
import {
  inspectStrings,
  containsBannedLanguage,
  containsNakedEstimate,
  type FilterReport,
} from "./banned-language-filter";
import { detectMaterialDisagreement } from "./disagreement-detector";
import {
  applyEvidenceBasis,
  passesNoForcedAnswer,
} from "./embedded-signals";

export type ResponseMode = "honest_failure" | "qualified" | "strong";

export interface PublicResponseGenerator {
  mode: ResponseMode;
  generate(
    assessment: InternalAssessment,
    synthesizedAnswer: string | null,
  ): PublicResponse;
}

const generators = new Map<ResponseMode, PublicResponseGenerator>();

/** Register a generator for a given mode. Idempotent overwrite. */
export function registerGenerator(generator: PublicResponseGenerator): void {
  generators.set(generator.mode, generator);
}

/** Test-only: clear the generator registry (then re-register defaults). */
export function __resetGeneratorsForTests(): void {
  generators.clear();
  registerDefaultGenerators();
}

function registerDefaultGenerators(): void {
  registerGenerator({ mode: "honest_failure", generate: generateHonestFailureResponse });
  registerGenerator({ mode: "qualified", generate: generateQualifiedAnswerResponse });
  registerGenerator({ mode: "strong", generate: generateStrongAnswerResponse });
}
registerDefaultGenerators();

const BAND_TO_MODE: Record<AnswerabilityBand, ResponseMode> = {
  low: "honest_failure",
  qualified: "qualified",
  strong: "strong",
};

const MODE_TO_POSTURE: Record<ResponseMode, ConfidencePosture> = {
  honest_failure: "not_enough_signal",
  qualified: "useful_but_conditional",
  strong: "strongly_supported",
};

/**
 * Pick the response mode for an assessment. Bands map directly to modes.
 * Safe default biases toward honest_failure on any unrecognized input.
 */
export function selectResponseMode(assessment: InternalAssessment): ResponseMode {
  return BAND_TO_MODE[assessment.answerability] ?? "honest_failure";
}

/**
 * Apply the banned-language + naked-estimate filters. Strategy:
 *   - Drop any single string field that has a hit. Array fields drop only
 *     the offending element.
 *   - If after filtering the response no longer carries any substantive
 *     content, OR the `answer` field itself was dropped on a qualified or
 *     strong response, collapse to honest_failure with a containment reason.
 */
export function applyContentFilters(
  response: PublicResponse,
): { response: PublicResponse; report: FilterReport; collapsed: boolean } {
  const cleaned: PublicResponse = { ...response };
  const report: FilterReport = { bannedHits: [], unlabeledEstimates: [] };

  const scrubString = (s: string, field: string): string | null => {
    const banned = containsBannedLanguage(s);
    if (banned) {
      report.bannedHits.push({ ...banned, field });
      return null;
    }
    const naked = containsNakedEstimate(s);
    if (naked) {
      report.unlabeledEstimates.push({ ...naked, field });
      return null;
    }
    return s;
  };

  const scrubArray = (arr: string[] | undefined, field: string): string[] | undefined => {
    if (!arr) return arr;
    const out = arr.filter((item, i) => scrubString(item, `${field}[${i}]`) !== null);
    return out.length > 0 ? out : undefined;
  };

  if (cleaned.answer !== undefined) {
    const kept = scrubString(cleaned.answer, "answer");
    if (kept === null) delete cleaned.answer;
  }
  if (cleaned.confidenceReason !== undefined) {
    const kept = scrubString(cleaned.confidenceReason, "confidenceReason");
    cleaned.confidenceReason = kept ?? "";
  }
  cleaned.whyImLeaningThisWay = scrubArray(cleaned.whyImLeaningThisWay, "whyImLeaningThisWay");
  cleaned.whatWeakensThisAnswer = scrubArray(cleaned.whatWeakensThisAnswer, "whatWeakensThisAnswer");
  cleaned.whatYouMayBeGettingWrong = scrubArray(cleaned.whatYouMayBeGettingWrong, "whatYouMayBeGettingWrong");
  cleaned.whatWouldChangeThisAnswer = scrubArray(cleaned.whatWouldChangeThisAnswer, "whatWouldChangeThisAnswer");
  cleaned.whatINeedFromYouNext = scrubArray(cleaned.whatINeedFromYouNext, "whatINeedFromYouNext");

  // ── Task #965: sanitize embedded-signal string fields ───────────────────
  // Per spec, if sanitization strips required content from any single
  // signal we suppress that signal entirely rather than render a partial.
  if (cleaned.decisiveFactor !== undefined) {
    const kept = scrubString(cleaned.decisiveFactor, "decisiveFactor");
    if (kept === null) delete cleaned.decisiveFactor;
  }
  if (cleaned.scopeBoundary !== undefined) {
    const kept = scrubString(cleaned.scopeBoundary, "scopeBoundary");
    if (kept === null) delete cleaned.scopeBoundary;
  }
  if (cleaned.falsifiability !== undefined) {
    const f = cleaned.falsifiability;
    const conditionKept = scrubString(f.condition, "falsifiability.condition");
    const timeframeKept = scrubString(f.timeframe, "falsifiability.timeframe");
    const impactKept = scrubString(f.expectedImpact, "falsifiability.expectedImpact");
    if (conditionKept === null || timeframeKept === null || impactKept === null) {
      delete cleaned.falsifiability;
    }
  }

  // Collapse rule: if the original was qualified/strong and we lost the
  // answer string, OR the confidenceReason was scrubbed empty, we cannot
  // honestly publish that posture — collapse to honest_failure.
  const hadAnswer = response.answer !== undefined && response.answer.length > 0;
  const lostAnswer = hadAnswer && cleaned.answer === undefined;
  const lostReason = !cleaned.confidenceReason || cleaned.confidenceReason.length === 0;
  const wasStrongOrQualified =
    response.confidencePosture === "strongly_supported" ||
    response.confidencePosture === "useful_but_conditional";

  if ((lostAnswer && wasStrongOrQualified) || lostReason) {
    const collapsed: PublicResponse = {
      confidencePosture: "not_enough_signal",
      confidenceReason:
        "The drafted answer contained language that can't be published. Falling back to no-claim.",
    };
    if (cleaned.whatWeakensThisAnswer) collapsed.whatWeakensThisAnswer = cleaned.whatWeakensThisAnswer;
    if (cleaned.whatWouldChangeThisAnswer) collapsed.whatWouldChangeThisAnswer = cleaned.whatWouldChangeThisAnswer;
    return { response: collapsed, report, collapsed: true };
  }

  return { response: cleaned, report, collapsed: false };
}

/**
 * Entry point. Returns a `PublicResponse` only when the new path is enabled
 * AND a generator is registered for the selected mode. Otherwise returns
 * `null`, signaling the caller to use the legacy sanitizer-chain output.
 *
 * Pure function: does not mutate, sanitize, or wrap any legacy output.
 */
export function assemblePublicResponse(
  assessment: InternalAssessment,
  synthesizedAnswer: string | null,
  options?: { disagreementResolution?: { resolution?: string | null; decisiveFactor?: import("@shared/canonical-types").DisagreementDecisiveFactor | null } },
): PublicResponse | null {
  if (!featureFlags.publicResponseV2) return null;
  const mode = selectResponseMode(assessment);
  const generator = generators.get(mode);
  if (!generator) return null;
  const draft = generator.generate(assessment, synthesizedAnswer);
  // Defensive: ensure posture matches mode regardless of generator output.
  draft.confidencePosture = MODE_TO_POSTURE[mode];
  return finalizeResponse(draft, assessment, options?.disagreementResolution);
}

/**
 * Bypass the feature flag for tests / adapters that want to assemble a
 * PublicResponse from a known assessment + answer regardless of runtime
 * flag state. Still applies content filters.
 */
export function assemblePublicResponseUnflagged(
  assessment: InternalAssessment,
  synthesizedAnswer: string | null,
  options?: { disagreementResolution?: { resolution?: string | null; decisiveFactor?: import("@shared/canonical-types").DisagreementDecisiveFactor | null } },
): PublicResponse {
  const mode = selectResponseMode(assessment);
  const generator = generators.get(mode)!;
  const draft = generator.generate(assessment, synthesizedAnswer);
  draft.confidencePosture = MODE_TO_POSTURE[mode];
  return finalizeResponse(draft, assessment, options?.disagreementResolution);
}

/**
 * Task #964: Run the disagreement detector against the assessment's preserved
 * top-two candidates and attach the resulting block to the response when the
 * detector returns a sanitized record. The block is suppressed silently in
 * every other case (rare-signal rule). Disagreement attachment alone never
 * downgrades publication tier — the assembler's existing collapse rule is
 * what handles unpublishable answers.
 */
function attachDisagreementIfWarranted(
  response: PublicResponse,
  assessment: InternalAssessment,
  resolutionInput?: { resolution?: string | null; decisiveFactor?: import("@shared/canonical-types").DisagreementDecisiveFactor | null },
): void {
  // Only consider disagreement when an answer is actually being published.
  if (!response.answer || response.answer.trim().length === 0) return;
  const candidates = assessment.topTwoCandidates;
  if (!candidates || candidates.length === 0) return;
  const detection = detectMaterialDisagreement({
    candidates,
    finalAnswer: response.answer,
    resolution: resolutionInput?.resolution ?? null,
    decisiveFactor: resolutionInput?.decisiveFactor ?? null,
  });
  if (detection.record) {
    response.disagreement = detection.record;
  }
}

/**
 * Final pass shared by both flagged + unflagged paths:
 *   1. apply evidence-vs-posture coherence (downgrade strong → qualified
 *      when evidence basis carries no verified data)
 *   2. content-filter (banned language + naked estimates)
 *   3. attach the task-#964 disagreement block when the assessment preserved
 *      two viable candidates and the detector returns a sanitized record
 *   4. enforce no-forced-answer (downgrade qualified/strong to honest_failure
 *      when answer / decisive factor / coherent action are missing); the
 *      downgrade rebuilds a minimal failure response so any disagreement
 *      attached in step 3 is dropped along with the verdict.
 */
function finalizeResponse(
  draft: PublicResponse,
  assessment: InternalAssessment,
  disagreementResolution?: { resolution?: string | null; decisiveFactor?: import("@shared/canonical-types").DisagreementDecisiveFactor | null },
): PublicResponse {
  // Step 1: evidence-vs-posture coherence.
  const coherence = applyEvidenceBasis(assessment.evidenceCategories, draft.confidencePosture);
  if (coherence.evidenceBasis) {
    draft.evidenceBasis = coherence.evidenceBasis;
  }
  if (coherence.downgraded) {
    // Drop posture from strong → conditional. The qualified generator's
    // confidenceReason is more honest in that case.
    draft.confidencePosture = coherence.posture;
  }

  // Step 2: content filters.
  const filtered = applyContentFilters(draft);
  let response = filtered.response;

  // Step 3: attach disagreement block (rare-signal; detector decides whether
  // to surface it).
  attachDisagreementIfWarranted(response, assessment, disagreementResolution);

  // Step 4: no-forced-answer rule.
  // Engaged only when the synthesizer participated in the new artifact-
  // intelligence pipeline (i.e. supplied at least one task-#965 candidate
  // signal). Legacy callers that don't surface candidates keep their
  // pre-#965 behavior; the gate cannot manufacture signal where none was
  // produced.
  if (artifactIntelligenceEngaged(assessment)) {
    const gate = passesNoForcedAnswer(response);
    if (!gate.ok) {
      response = downgradeToHonestFailure(response, assessment, gate.reason);
    }
  }

  return response;
}

function artifactIntelligenceEngaged(a: InternalAssessment): boolean {
  return (
    typeof a.decisiveFactorCandidate === "string" ||
    typeof a.scopeBoundaryCandidate === "string" ||
    Array.isArray(a.evidenceCategories) ||
    a.recommendedActionReversibility !== undefined ||
    a.falsifiabilityCandidate !== undefined ||
    a.boundaryRequired !== undefined
  );
}

function downgradeToHonestFailure(
  prior: PublicResponse,
  assessment: InternalAssessment,
  reason: string,
): PublicResponse {
  const downgraded: PublicResponse = {
    confidencePosture: "not_enough_signal",
    confidenceReason: reason,
  };
  // Preserve any fields that still help the user understand what blocked the
  // answer — but drop verdict-bearing signals (decisive factor, scope,
  // reversibility, falsifiability, disagreement) so the downgrade reads
  // honestly.
  if (prior.whatWeakensThisAnswer) downgraded.whatWeakensThisAnswer = prior.whatWeakensThisAnswer;
  if (prior.whatYouMayBeGettingWrong)
    downgraded.whatYouMayBeGettingWrong = prior.whatYouMayBeGettingWrong;
  if (prior.whatWouldChangeThisAnswer)
    downgraded.whatWouldChangeThisAnswer = prior.whatWouldChangeThisAnswer;
  if (prior.whatINeedFromYouNext) {
    downgraded.whatINeedFromYouNext = prior.whatINeedFromYouNext;
  } else if (assessment.missingInputs.length > 0) {
    downgraded.whatINeedFromYouNext = assessment.missingInputs.slice(0, 3);
  }
  return downgraded;
}

export type { PublicResponse, ConfidencePosture, InternalAssessment };
export { inspectStrings };
