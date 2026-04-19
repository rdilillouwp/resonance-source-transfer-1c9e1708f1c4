// Strong-answer response generator (task #773)
//
// Produces a PublicResponse for cases where the assessment layer reports
// answerability=strong. Even at strong, we never ship "fully certain" — the
// shape always includes what would change the answer.

import type { PublicResponse, InternalAssessment } from "@shared/canonical-types";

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

  if (assessment.supportSignals.length > 0) {
    response.whyImLeaningThisWay = assessment.supportSignals.slice(0, 6);
  }

  // At strong, weaknesses are usually empty — but if any did surface, we
  // still publish them so the response never reads as flat certainty.
  if (assessment.weaknessSignals.length > 0) {
    response.whatWeakensThisAnswer = assessment.weaknessSignals.slice(0, 4);
  }

  if (assessment.challengeFindings.length > 0) {
    response.whatYouMayBeGettingWrong = assessment.challengeFindings.slice(0, 3);
  }

  // "What would change this answer" must always be populated for a strong
  // answer — the contract is explicit that even strong claims name their
  // movers. Fall back to a generic but honest placeholder when the
  // assessment layer didn't surface specific drivers.
  if (assessment.missingInputs.length > 0) {
    response.whatWouldChangeThisAnswer = assessment.missingInputs.slice(0, 4);
  } else {
    response.whatWouldChangeThisAnswer = [
      "New evidence that contradicts the support signals above.",
    ];
  }

  return response;
}
