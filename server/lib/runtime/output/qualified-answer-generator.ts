// Qualified-answer response generator (task #773)
//
// Produces a PublicResponse for cases where the assessment layer reports
// answerability=qualified. The contract: ship a useful directional answer
// AND name what would weaken or change it. This is the most common shape.

import type { PublicResponse, InternalAssessment } from "@shared/canonical-types";
import { attachEmbeddedSignals } from "./strong-answer-generator";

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

  // ── whyImLeaningThisWay: support signals + shadow capability entries ──
  // Shadow entries (extracted constraints, grounding sources, rejected
  // alternatives) are first-class drivers of "why I'm leaning this way",
  // so they ride alongside the support signals from answerability.
  const lean = [
    ...assessment.supportSignals,
    ...(assessment.extractedConstraints ?? []),
    ...(assessment.groundingSources ?? []),
    ...(assessment.rejectedAlternatives ?? []),
  ];
  if (lean.length > 0) {
    response.whyImLeaningThisWay = lean.slice(0, 8);
  }

  // ── whatWeakensThisAnswer: answerability weaknesses + internal tensions
  const weakens = [
    ...assessment.weaknessSignals,
    ...(assessment.internalTensions ?? []),
  ];
  if (weakens.length > 0) {
    response.whatWeakensThisAnswer = weakens.slice(0, 8);
  }

  // ── whatYouMayBeGettingWrong: challenge findings + collapsed-paths
  const wrong = [
    ...assessment.challengeFindings,
    ...(assessment.inevitabilityNotes ?? []),
  ];
  if (wrong.length > 0) {
    response.whatYouMayBeGettingWrong = wrong.slice(0, 4);
  }

  // ── whatWouldChangeThisAnswer: missing inputs + insufficiency notes
  const movers = [
    ...assessment.missingInputs,
    ...(assessment.insufficiencyNotes ?? []),
  ];
  if (movers.length > 0) {
    response.whatWouldChangeThisAnswer = movers.slice(0, 8);
  }

  if (assessment.missingInputs.length > 0) {
    // The asks mirror the missing inputs, but capped tighter — three is
    // the most we should ever ask for in a single round.
    response.whatINeedFromYouNext = assessment.missingInputs.slice(0, 3);
  }

  attachEmbeddedSignals(response, assessment);
  return response;
}
