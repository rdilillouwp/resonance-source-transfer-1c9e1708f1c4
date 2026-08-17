// Strong-answer response generator (task #773)
//
// Produces a PublicResponse for cases where the assessment layer reports
// answerability=strong. Even at strong, we never ship "fully certain" — the
// shape always includes what would change the answer.

import type { PublicResponse, InternalAssessment } from "@shared/canonical-types";
import {
  validateDecisiveFactor,
  validateScopeBoundary,
  validateReversibility,
  validateFalsifiability,
} from "./embedded-signals";

const DEFAULT_REASON =
  "The evidence is well-grounded and the conclusion held across re-evaluation.";

export function generateStrongAnswerResponse(
  assessment: InternalAssessment,
  synthesizedAnswer: string | null,
): PublicResponse {
  const response: PublicResponse = {
    confidencePosture: "strongly_supported",
    confidenceReason: assessment.supportSignals.length > 0
      ? DEFAULT_REASON
      : DEFAULT_REASON,
  };

  if (synthesizedAnswer && synthesizedAnswer.trim().length > 0) {
    response.answer = synthesizedAnswer.trim();
  }

  // ── whyImLeaningThisWay: support signals + shadow capability entries ──
  const lean = [
    ...assessment.supportSignals,
    ...(assessment.extractedConstraints ?? []),
    ...(assessment.groundingSources ?? []),
    ...(assessment.rejectedAlternatives ?? []),
  ];
  if (lean.length > 0) {
    response.whyImLeaningThisWay = lean.slice(0, 8);
  }

  // At strong, weaknesses are usually empty — but if any did surface, we
  // still publish them so the response never reads as flat certainty.
  const weakens = [
    ...assessment.weaknessSignals,
    ...(assessment.internalTensions ?? []),
  ];
  if (weakens.length > 0) {
    response.whatWeakensThisAnswer = weakens.slice(0, 6);
  }

  const wrong = [
    ...assessment.challengeFindings,
    ...(assessment.inevitabilityNotes ?? []),
  ];
  if (wrong.length > 0) {
    response.whatYouMayBeGettingWrong = wrong.slice(0, 3);
  }

  // "What would change this answer" must always be populated for a strong
  // answer — the contract is explicit that even strong claims name their
  // movers. Fall back to a generic but honest placeholder when the
  // assessment layer didn't surface specific drivers.
  const movers = [
    ...assessment.missingInputs,
    ...(assessment.insufficiencyNotes ?? []),
  ];
  if (movers.length > 0) {
    response.whatWouldChangeThisAnswer = movers.slice(0, 6);
  } else {
    response.whatWouldChangeThisAnswer = [
      "New evidence that contradicts the support signals above.",
    ];
  }

  attachEmbeddedSignals(response, assessment);
  return response;
}

/**
 * Shared helper used by qualified + strong generators to weave the
 * task-#965 embedded signals into the response. Each signal is suppressed
 * silently if it fails its quality gate; the assembler runs further
 * coherence checks (evidence-vs-posture, no-forced-answer) on top.
 */
export function attachEmbeddedSignals(
  response: PublicResponse,
  assessment: InternalAssessment,
): void {
  const decisive = validateDecisiveFactor(assessment.decisiveFactorCandidate, {
    causallyLinked: true,
  });
  if (decisive) response.decisiveFactor = decisive;

  const boundary = validateScopeBoundary(assessment.scopeBoundaryCandidate, {
    boundaryRequired: !!assessment.boundaryRequired,
  });
  if (boundary) response.scopeBoundary = boundary;

  const reversibility = validateReversibility(assessment.recommendedActionReversibility);
  if (reversibility) response.reversibility = reversibility;

  const falsifiability = validateFalsifiability(assessment.falsifiabilityCandidate);
  if (falsifiability) response.falsifiability = falsifiability;
}
