/**
 * public-answer-consistency.ts — Task #2454 (FIX 4)
 *
 * Unified module for structural consistency checks on final public-answer
 * candidates. Re-exports the four individual detectors from
 * final-output-quality-gate.ts and adds a `validatePublicAnswerConsistency`
 * wrapper so both the repair gate and the final-answer resolver use the
 * same implementation.
 */

import {
  detectOriginalTailReuse,
  detectDuplicateRecommendationFrames,
  detectDuplicateConclusionFrames,
  detectConfidencePostureConflict,
} from "./final-output-quality-gate";

export {
  detectOriginalTailReuse,
  detectDuplicateRecommendationFrames,
  detectDuplicateConclusionFrames,
  detectConfidencePostureConflict,
};

export interface PublicAnswerConsistencyResult {
  pass: boolean;
  violations: string[];
}

/**
 * Runs all four structural consistency checks on a final public-answer candidate.
 *
 * Checks performed:
 *   1. `detectOriginalTailReuse`        — repair reused original's trailing paragraphs.
 *   2. `detectDuplicateRecommendationFrames` — multiple authoritative recommendation headers.
 *   3. `detectDuplicateConclusionFrames`     — multiple authoritative conclusion/decision headers.
 *   4. `detectConfidencePostureConflict`     — incompatible confidence postures (high + low).
 *
 * The `original` parameter is the pre-repair / pre-delivery-chain body used
 * to detect tail reuse. When `null` or `undefined` the tail-reuse check is
 * skipped (no repair occurred in that delivery path).
 *
 * Returns `pass: true` when all checks are clean.
 * Returns `pass: false` with `violations` listing each failure reason string.
 */
export function validatePublicAnswerConsistency(
  candidate: string,
  original?: string | null,
): PublicAnswerConsistencyResult {
  const violations: string[] = [];

  if (original != null) {
    const tailReuse = detectOriginalTailReuse(original, candidate);
    if (tailReuse) violations.push(tailReuse);
  }

  const dupRec = detectDuplicateRecommendationFrames(candidate);
  if (dupRec) violations.push(dupRec);

  const dupConc = detectDuplicateConclusionFrames(candidate);
  if (dupConc) violations.push(dupConc);

  const postureConflict = detectConfidencePostureConflict(candidate);
  if (postureConflict) violations.push(postureConflict);

  return { pass: violations.length === 0, violations };
}
