// Honest-failure response generator (task #773)
//
// Produces a PublicResponse for cases where the assessment layer reports
// answerability=low. The contract here is strict: do NOT pretend to have
// an answer. Instead, name what blocks the answer and what would change it.
//
// Shape (per PublicResponse):
//   - answer: omitted (no defensible answer is available)
//   - confidencePosture: "not_enough_signal"
//   - confidenceReason: short, public-safe reason
//   - whyImLeaningThisWay: omitted (no lean exists)
//   - whatWeakensThisAnswer: the structural weaknesses we did detect
//   - whatYouMayBeGettingWrong: any challenge findings (e.g. false binary)
//   - whatWouldChangeThisAnswer: the missing inputs / structural gaps
//   - whatINeedFromYouNext: at most three concrete asks

import type { PublicResponse, InternalAssessment } from "@shared/canonical-types";

const DEFAULT_REASON =
  "I don't have enough verified signal to give you a defensible answer.";

const STRUCTURAL_BLOCKER_REASONS: Record<string, string> = {
  "Direct contradiction prevents a single conclusion":
    "The available signals point in opposing directions, so no single answer is defensible.",
  "Conclusion did not converge":
    "The conclusion shifted across re-evaluation, so it isn't stable enough to publish.",
  "Critical claim failed verification":
    "A claim the answer would rest on failed verification.",
  "Required external evidence not available in this session":
    "The answer requires external evidence that isn't available here.",
  "Multiple critical inputs are missing":
    "Too many of the inputs that drive this answer are missing.",
};

function buildConfidenceReason(assessment: InternalAssessment): string {
  if (assessment.blockedConclusion) {
    return STRUCTURAL_BLOCKER_REASONS[assessment.blockedConclusion]
      ?? assessment.blockedConclusion;
  }
  if (assessment.missingInputs.length > 0) {
    return DEFAULT_REASON;
  }
  return DEFAULT_REASON;
}

function buildAsks(assessment: InternalAssessment): string[] {
  const asks: string[] = [];
  for (const input of assessment.missingInputs) {
    if (asks.length >= 3) break;
    asks.push(input);
  }
  if (asks.length === 0 && assessment.challengeFindings.length > 0) {
    // No specific missing input list, but we have a frame to challenge —
    // tell the user the next move is to reframe.
    asks.push(
      "Reframe the question past the binary — pick one specific facet you want addressed.",
    );
  }
  return asks;
}

export function generateHonestFailureResponse(
  assessment: InternalAssessment,
  _synthesizedAnswer: string | null,
): PublicResponse {
  const response: PublicResponse = {
    confidencePosture: "not_enough_signal",
    confidenceReason: buildConfidenceReason(assessment),
  };

  // Task #1153: when the truth integrity gate produces a body for a
  // honest-failure / WITHHOLD path (e.g. the canonical
  // `buildWithheldFinalAnswer` envelope), we publish it here through
  // normal serialization. The previous design discarded this body and
  // the `public-response-for-session.ts` site stitched it back in as a
  // post-assembly overlay; that overlay has been removed and the gate
  // body now flows through the assembler unmodified.
  if (typeof _synthesizedAnswer === "string" && _synthesizedAnswer.trim().length > 0) {
    response.answer = _synthesizedAnswer;
  }

  const weakens = [
    ...assessment.weaknessSignals,
    ...(assessment.internalTensions ?? []),
  ].slice(0, 8);
  if (weakens.length > 0) response.whatWeakensThisAnswer = weakens;

  const wrong = [
    ...assessment.challengeFindings,
    ...(assessment.inevitabilityNotes ?? []),
  ];
  if (wrong.length > 0) {
    response.whatYouMayBeGettingWrong = wrong.slice(0, 4);
  }

  const movers = [
    ...assessment.missingInputs,
    ...(assessment.insufficiencyNotes ?? []),
  ];
  if (movers.length > 0) {
    response.whatWouldChangeThisAnswer = movers.slice(0, 8);
  }

  const asks = buildAsks(assessment);
  if (asks.length > 0) response.whatINeedFromYouNext = asks;

  return response;
}
