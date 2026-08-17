// ═══════════════════════════════════════════════════════════════════════════
// RECOVERY CANDIDATE SELECTOR — Task #2362
//
// Pure, side-effect-free functions for building and comparing synthesis
// recovery candidates. No DB, no I/O, no LLM calls.
//
// Exported for use by finalization-gate.ts and tests.
// ═══════════════════════════════════════════════════════════════════════════

import type { RecoveryCandidate, CandidateQualityDimensions } from "../types";

export type { RecoveryCandidate, CandidateQualityDimensions };

export interface RecoveryCandidateSelectionResult {
  winner: RecoveryCandidate;
  winnerTag: "incumbent" | "candidate";
  reason: string;
  selectionReasons: string[];
}

// ── Deterministic body-analysis helpers ─────────────────────────────────────

const RECOMMENDATION_RE =
  /\b(i recommend|i suggest|you should|my recommendation|the recommended|i would (?:recommend|advise)|recommended (?:choice|option|path|action)|go with)\b/i;

const CAVEAT_RE =
  /\b(important (?:caveat|note|warning)|key caveat|caveat:|note:|caution:|limitation:|be aware that|it.s important to note|with the caveat)\b/i;

const HEDGING_OPENER_RE =
  /^(?:certainly|absolutely|great question|of course|i understand that|i can (?:see|help)|i appreciate|to answer|let me|as an ai|i'm here to)/i;

const LISTICLE_OPENER_RE =
  /^(?:here (?:are|is)|below (?:are|is)|the following (?:are|is))/i;

/**
 * Build a CandidateQualityDimensions profile from observable candidate
 * attributes. The body is analyzed deterministically to compute
 * recommendation, caveat, structure, answer-presence, and style signals.
 * Dimensions that require LLM scoring (evidenceAlignmentRank,
 * groundingCoverage, unsupportedClaimCount) must be supplied by the caller.
 * All other dimensions are auto-computed from body when not explicitly supplied.
 */
export function buildRecoveryQualityDimensions(params: {
  body: string;
  integrityPassed: boolean;
  evidenceAlignmentRank: number;
  groundingCoverage: number;
  unsupportedClaimCount: number;
  routeContractCoverage?: number;
  recommendationPreserved?: number;
  requiredCaveatasPreserved?: number;
  directAnswerPresence?: number;
  styleQuality?: number;
}): CandidateQualityDimensions {
  const bodyTrimmed = params.body.trim();

  // routeContractCoverage: level-2 section headers (##) as structural completeness proxy
  const sectionHeaderCount = (params.body.match(/^## /gm) ?? []).length;
  const routeContractCoverage =
    params.routeContractCoverage ??
    (sectionHeaderCount >= 2 ? 1 : sectionHeaderCount === 1 ? 0.5 : 0);

  // recommendationPreserved: explicit recommendation language present
  const recommendationPreserved =
    params.recommendationPreserved ??
    (RECOMMENDATION_RE.test(bodyTrimmed) ? 1 : 0);

  // requiredCaveatasPreserved: explicit caveat/warning language present
  const requiredCaveatasPreserved =
    params.requiredCaveatasPreserved ??
    (CAVEAT_RE.test(bodyTrimmed) ? 1 : 0);

  // directAnswerPresence: body doesn't open with a hedging/filler phrase
  const directAnswerPresence =
    params.directAnswerPresence ??
    (bodyTrimmed.length > 30 && !HEDGING_OPENER_RE.test(bodyTrimmed) ? 1 : 0);

  // styleQuality: body doesn't open with a forbidden listicle phrase
  const styleQuality =
    params.styleQuality ??
    (bodyTrimmed.length > 30 && !LISTICLE_OPENER_RE.test(bodyTrimmed) ? 1 : 0);

  return {
    hardBlockerCount: params.integrityPassed ? 0 : 1,
    evidenceAlignmentRank: params.evidenceAlignmentRank,
    groundingCoverage: params.groundingCoverage,
    routeContractCoverage,
    recommendationPreserved,
    requiredCaveatasPreserved,
    unsupportedClaimCount: params.unsupportedClaimCount,
    directAnswerPresence,
    styleQuality,
    bodyLength: params.body.length,
  };
}

/**
 * Task #2362 — Lexicographic candidate selector.
 *
 * Selects the better of two recovery candidates using a strict ordered
 * comparison. Returns the incumbent when the candidate does not strictly
 * beat it. This is the non-destructive invariant: uncertainty always
 * favors the incumbent.
 *
 * Comparison rules:
 *   1. Hard blockers are absolute: any candidate with hardBlockerCount > 0
 *      loses to any candidate with hardBlockerCount === 0.
 *   2. Mandatory rejection rules:
 *      (a) refusal or contamination detected in candidate;
 *      (b) candidate introduces unsupported claims not in incumbent;
 *      (c) candidate lost recommendation direction that incumbent had;
 *      (d) candidate lost required caveats that incumbent had.
 *   3. Lexicographic on ordered material dimensions (earliest difference wins):
 *      evidenceAlignmentRank ↓ > groundingCoverage ↓ > routeContractCoverage ↓ >
 *      recommendationPreserved ↓ > requiredCaveatasPreserved ↓ >
 *      unsupportedClaimCount ↑ > directAnswerPresence ↓ > styleQuality ↓ >
 *      bodyLength ↓ (weakest signal).
 *   4. All dimensions tied → incumbent retained.
 *
 * Pure function — no side effects, no I/O.
 */
export function selectBestPublicationCandidate(
  incumbent: RecoveryCandidate,
  candidate: RecoveryCandidate,
): RecoveryCandidateSelectionResult {
  const selectionReasons: string[] = [];

  const incumbentPublishable = incumbent.hardBlockerCount === 0;
  const candidatePublishable = candidate.hardBlockerCount === 0;

  if (!candidatePublishable && incumbentPublishable) {
    selectionReasons.push(`candidate_hard_blocker_count=${candidate.hardBlockerCount}`);
    return {
      winner: incumbent,
      winnerTag: "incumbent",
      reason: "candidate_has_hard_blockers",
      selectionReasons,
    };
  }

  if (!incumbentPublishable && candidatePublishable) {
    selectionReasons.push(`incumbent_non_publishable_hard_blocker_count=${incumbent.hardBlockerCount}`);
    return {
      winner: candidate,
      winnerTag: "candidate",
      reason: "incumbent_non_publishable",
      selectionReasons,
    };
  }

  if (candidate.refusalDetected) {
    selectionReasons.push("candidate_refusal_detected");
    return {
      winner: incumbent,
      winnerTag: "incumbent",
      reason: "candidate_refusal_detected",
      selectionReasons,
    };
  }

  if (candidate.contaminationDetected) {
    selectionReasons.push("candidate_contamination_detected");
    return {
      winner: incumbent,
      winnerTag: "incumbent",
      reason: "candidate_contamination_detected",
      selectionReasons,
    };
  }

  if (
    candidate.qualityDimensions.unsupportedClaimCount >
    incumbent.qualityDimensions.unsupportedClaimCount
  ) {
    selectionReasons.push(
      `candidate_introduces_unsupported_claims: candidate=${candidate.qualityDimensions.unsupportedClaimCount} incumbent=${incumbent.qualityDimensions.unsupportedClaimCount}`,
    );
    return {
      winner: incumbent,
      winnerTag: "incumbent",
      reason: "candidate_introduces_unsupported_claims",
      selectionReasons,
    };
  }

  // Mandatory hard reject: candidate lost the recommendation direction that the
  // incumbent contained. A recovery body that drops "I recommend X" from a
  // decision-route answer is a quality regression, not an improvement.
  if (
    incumbent.qualityDimensions.recommendationPreserved === 1 &&
    candidate.qualityDimensions.recommendationPreserved === 0
  ) {
    selectionReasons.push(
      `candidate_lost_recommendation_direction: incumbent=1 candidate=0`,
    );
    return {
      winner: incumbent,
      winnerTag: "incumbent",
      reason: "candidate_lost_recommendation_direction",
      selectionReasons,
    };
  }

  // Mandatory hard reject: candidate dropped required caveats/warnings that
  // the incumbent contained. Losing "Important caveat:" or "be aware that"
  // language is a safety regression.
  if (
    incumbent.qualityDimensions.requiredCaveatasPreserved === 1 &&
    candidate.qualityDimensions.requiredCaveatasPreserved === 0
  ) {
    selectionReasons.push(
      `candidate_lost_required_caveats: incumbent=1 candidate=0`,
    );
    return {
      winner: incumbent,
      winnerTag: "incumbent",
      reason: "candidate_lost_required_caveats",
      selectionReasons,
    };
  }

  type DimSpec = {
    name: string;
    incumbentVal: number;
    candidateVal: number;
    higherWins: boolean;
  };

  const dims: DimSpec[] = [
    {
      name: "evidenceAlignmentRank",
      incumbentVal: incumbent.qualityDimensions.evidenceAlignmentRank,
      candidateVal: candidate.qualityDimensions.evidenceAlignmentRank,
      higherWins: true,
    },
    {
      name: "groundingCoverage",
      incumbentVal: incumbent.qualityDimensions.groundingCoverage,
      candidateVal: candidate.qualityDimensions.groundingCoverage,
      higherWins: true,
    },
    {
      name: "routeContractCoverage",
      incumbentVal: incumbent.qualityDimensions.routeContractCoverage,
      candidateVal: candidate.qualityDimensions.routeContractCoverage,
      higherWins: true,
    },
    {
      name: "recommendationPreserved",
      incumbentVal: incumbent.qualityDimensions.recommendationPreserved,
      candidateVal: candidate.qualityDimensions.recommendationPreserved,
      higherWins: true,
    },
    {
      name: "requiredCaveatasPreserved",
      incumbentVal: incumbent.qualityDimensions.requiredCaveatasPreserved,
      candidateVal: candidate.qualityDimensions.requiredCaveatasPreserved,
      higherWins: true,
    },
    {
      name: "unsupportedClaimCount",
      incumbentVal: incumbent.qualityDimensions.unsupportedClaimCount,
      candidateVal: candidate.qualityDimensions.unsupportedClaimCount,
      higherWins: false,
    },
    {
      name: "directAnswerPresence",
      incumbentVal: incumbent.qualityDimensions.directAnswerPresence,
      candidateVal: candidate.qualityDimensions.directAnswerPresence,
      higherWins: true,
    },
    {
      name: "styleQuality",
      incumbentVal: incumbent.qualityDimensions.styleQuality,
      candidateVal: candidate.qualityDimensions.styleQuality,
      higherWins: true,
    },
    {
      name: "bodyLength",
      incumbentVal: incumbent.qualityDimensions.bodyLength,
      candidateVal: candidate.qualityDimensions.bodyLength,
      higherWins: true,
    },
  ];

  for (const dim of dims) {
    const incumbentStrictlyBetter = dim.higherWins
      ? dim.incumbentVal > dim.candidateVal
      : dim.incumbentVal < dim.candidateVal;
    const candidateStrictlyBetter = dim.higherWins
      ? dim.candidateVal > dim.incumbentVal
      : dim.candidateVal < dim.incumbentVal;

    if (candidateStrictlyBetter) {
      selectionReasons.push(
        `candidate_strictly_better_on_${dim.name}: incumbent=${dim.incumbentVal} candidate=${dim.candidateVal}`,
      );
      return {
        winner: candidate,
        winnerTag: "candidate",
        reason: `candidate_strictly_better_on_${dim.name}`,
        selectionReasons,
      };
    }

    if (incumbentStrictlyBetter) {
      selectionReasons.push(
        `incumbent_better_on_${dim.name}: incumbent=${dim.incumbentVal} candidate=${dim.candidateVal}`,
      );
      return {
        winner: incumbent,
        winnerTag: "incumbent",
        reason: `incumbent_better_on_${dim.name}`,
        selectionReasons,
      };
    }

    selectionReasons.push(`tied_on_${dim.name}=${dim.incumbentVal}`);
  }

  selectionReasons.push("all_dimensions_tied_incumbent_retained");
  return {
    winner: incumbent,
    winnerTag: "incumbent",
    reason: "all_dimensions_tied",
    selectionReasons,
  };
}
