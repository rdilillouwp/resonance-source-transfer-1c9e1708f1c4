// Qualified-answer response generator (task #773)
//
// Produces a PublicResponse for cases where the assessment layer reports
// answerability=qualified. The contract: ship a useful directional answer
// AND name what would weaken or change it. This is the most common shape.

import type { PublicResponse, InternalAssessment } from "@shared/canonical-types";

const DEFAULT_REASON =
  "There's enough signal for a useful directional answer, but the call depends on inputs I don't have.";

function buildAnswer(synthesizedAnswer: string | null): string | undefined {
  if (!synthesizedAnswer) return undefined;
  const trimmed = synthesizedAnswer.trim();
  if (trimmed.length === 0) return undefined;
  return trimmed;
}

function buildConfidenceReason(assessment: InternalAssessment): string {
  const supportCount = assessment.supportSignals.length;
  const weaknessCount = assessment.weaknessSignals.length;
  if (supportCount === 0 && weaknessCount === 0) return DEFAULT_REASON;
  if (supportCount > 0 && weaknessCount === 0) {
    return "There's enough signal for a useful directional answer, with the caveats below.";
  }
  if (assessment.missingInputs.length > 0) {
    return DEFAULT_REASON;
  }
  return "There's enough signal for a useful directional answer, but the weaknesses below could move it.";
}

export function generateQualifiedAnswerResponse(
  assessment: InternalAssessment,
  synthesizedAnswer: string | null,
): PublicResponse {
  const response: PublicResponse = {
    confidencePosture: "useful_but_conditional",
    confidenceReason: buildConfidenceReason(assessment),
  };

  const answer = buildAnswer(synthesizedAnswer);
  if (answer) response.answer = answer;

  if (assessment.supportSignals.length > 0) {
    response.whyImLeaningThisWay = assessment.supportSignals.slice(0, 6);
  }

  if (assessment.weaknessSignals.length > 0) {
    response.whatWeakensThisAnswer = assessment.weaknessSignals.slice(0, 6);
  }

  if (assessment.challengeFindings.length > 0) {
    response.whatYouMayBeGettingWrong = assessment.challengeFindings.slice(0, 4);
  }

  if (assessment.missingInputs.length > 0) {
    response.whatWouldChangeThisAnswer = assessment.missingInputs.slice(0, 6);
    // The asks mirror the missing inputs, but capped tighter — three is
    // the most we should ever ask for in a single round.
    response.whatINeedFromYouNext = assessment.missingInputs.slice(0, 3);
  }

  return response;
}
