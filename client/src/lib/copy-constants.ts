/**
 * SINGLE SOURCE OF TRUTH — Public Copy Constants
 *
 * Rule: Any new public-facing usage of Certified, Advisory, Withheld,
 * Analysis, Decision Support, or Validation must import from this file
 * or exactly match the approved wording below. Introducing an alternative
 * definition requires updating this file AND the PUBLIC_TERMINOLOGY_MATRIX
 * document in .local/downloads/.
 *
 * These definitions are process descriptions, not quality claims.
 * None of them imply factual accuracy, professional certification,
 * or superiority over any other AI system's foundation model.
 */

/** Certified: passed internal process checks. Not a factual guarantee. */
export const CERTIFIED_DEFINITION =
  "Passed the system's process checks. It does not mean every fact is correct, complete, or independently verified.";

/** Advisory: useful direction found, but support below certification threshold. */
export const ADVISORY_DEFINITION =
  "The system found useful direction, but not enough support to label the result Certified. Apply additional judgment before acting.";

/** Withheld: insufficient support to release a responsible answer. */
export const WITHHELD_DEFINITION =
  "The system did not find enough support to release a responsible answer. This is a governed outcome, not a malfunction.";

/** Analysis: the multi-step review process applied before output is released. */
export const ANALYSIS_DEFINITION =
  "A multi-step review process applied to every answer before it is released. Each step checks a different dimension of the reasoning.";

/** Decision Support: output that informs judgment, never replaces it. */
export const DECISION_SUPPORT_DEFINITION =
  "Analytical output that informs your judgment. It is not a decision — you remain responsible for any action you take.";

/**
 * Validation: the system's internal process checks.
 * NOT external factual verification or professional review.
 */
export const VALIDATION_DEFINITION =
  "The system's internal process checks — not an external factual verification or professional review of any kind.";

/** Direct outputs: strongest analytical position reached under the process. Not a guarantee. */
export const DIRECT_OUTPUT_DEFINITION =
  "The strongest analytical position the system reached under its review process. A direct answer is not a guarantee of factual correctness.";

/**
 * PAR notice text — shown as an informational, non-blocking inline notice
 * when the input analyzer detects a personal/advisory/reflection-type prompt.
 * Failure to display this notice must never block submission, alter routing,
 * alter publication state, or alter any runtime behavior whatsoever.
 */
export const PAR_NOTICE_TEXT =
  "This is reflection support, not therapy, legal advice, medical advice, financial advice, or professional counseling. Resonance may give a direct analytical position, but you remain responsible for your decisions.";
