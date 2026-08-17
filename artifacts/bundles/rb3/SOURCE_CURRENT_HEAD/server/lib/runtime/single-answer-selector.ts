// ─────────────────────────────────────────────────────────────────────────────
// SINGLE ANSWER SELECTOR — Task #2385
//
// selectCanonicalAnswer() is the single authority for final answer selection.
// All upstream producers (synthesis, recovery, language_sharpening, pre_baked,
// phase_output) submit their candidates to the ArtifactGraph via
// appendArtifact / the ALS helpers in artifact-graph.ts.  This function is
// called once, at the end of the finalization phase, to pick the winner from
// all submitted candidates.
//
// Invariants:
//   - Only one artifact reaches status "selected" per session per call.
//   - No component after this call may modify the returned content semantically.
//   - All rejected candidates are recorded with explicit rejection reasons.
//   - Audit event canonical_answer_selected is emitted (fire-and-forget).
//   - Returns a typed no_eligible_candidate result when no eligible artifact is
//     found; callers must route that evidence to the canonical arbiter.
// ─────────────────────────────────────────────────────────────────────────────

import type {
  ArtifactGraph,
  ArtifactStatus,
  NoEligibleCandidateResult,
  SelectedAnswer,
  SelectionPolicy,
  SelectionReason,
  SessionArtifact,
} from "./types";
import { updateArtifactStatus } from "./artifact-graph";
import { logSessionEvent } from "./audit-logger";

// ── Ineligible-status constants ───────────────────────────────────────────────
//
// These statuses unconditionally disqualify an artifact from selection.
// An artifact in any of these states is never a delivery candidate — it is
// always recorded in rejectedCandidates with an `ineligible_status:<status>`
// reason regardless of what the policy's `eligibleStatuses` array says.
const ALWAYS_INELIGIBLE: ReadonlySet<ArtifactStatus> = new Set<ArtifactStatus>([
  "foqg_rejected",
  "delivery_blocked",
  "held",
  "selected",
  "published",
]);

// ── Default policy ────────────────────────────────────────────────────────────

/**
 * Standard selection policy used by `persistTerminalOutcome`.
 *
 * Status eligibility: `"produced"` and `"passed"` artifacts are deliverable.
 * All other statuses are ineligible (see ALWAYS_INELIGIBLE for the hard list).
 *
 * Producer preference within the same eligible-status tier (lower index wins):
 *   1. language_sharpening — final polished form; always preferred over raw synthesis.
 *   2. recovery            — retry synthesis after a FOQG failure.
 *   3. synthesis           — primary synthesis output (first pass).
 *   4. pre_baked           — deterministic fallback frame.
 *   5. phase_output        — raw phase output lifted into the graph.
 *
 * Content floor: 50 chars — artifacts shorter than this cannot deliver a
 * substantive answer and are rejected regardless of producer or status.
 */
export const DEFAULT_SELECTION_POLICY: SelectionPolicy = {
  eligibleStatuses: ["produced", "passed"],
  producerPriority: ["language_sharpening", "recovery", "synthesis", "pre_baked", "phase_output"],
  minContentLength: 50,
};

// ── Core selector ─────────────────────────────────────────────────────────────

/**
 * Select the single canonical answer from all artifacts in the session's
 * ArtifactGraph.
 *
 * Algorithm:
 *   1. Partition `graph.artifacts` into eligible and ineligible buckets.
 *   2. Apply content-floor rejection.
 *   3. Rank eligible candidates: status preference order (index in
 *      `policy.eligibleStatuses`) first; producer preference order
 *      (`policy.producerPriority`) as the tiebreaker.
 *   4. Transition the winner's status to `"selected"` via `updateArtifactStatus`.
 *   5. Emit `canonical_answer_selected` audit event (fire-and-forget).
 *   6. Return `SelectedAnswer` with winner content + full provenance.
 *
 * Returns `null` when no eligible artifact exists (e.g. all candidates are
 * `foqg_rejected` or the graph is empty).  When null is returned the caller
 * must persist an explicit typed non-answer envelope (withheld / failed /
 * safety-blocked).  The caller MUST NOT fall back to a pre-selected substantive
 * answer from a parallel selection authority — that would violate the single-
 * authority invariant.  A substantive fallback is a graph-coverage gap and
 * must be recorded via the SELECTOR_NULL_ON_SUBSTANTIVE_SESSION invariant
 * violation event.
 *
 * @param graph     The session's artifact graph, populated by upstream producers.
 * @param policy    Ranking and filtering policy.  Pass `DEFAULT_SELECTION_POLICY`
 *                  unless the call site requires custom criteria.
 * @param sessionId Session ID for audit event emission.  May be omitted in unit
 *                  tests — the audit call is a no-op when `undefined`.
 */
export function selectCanonicalAnswer(
  graph: ArtifactGraph,
  policy: SelectionPolicy,
  sessionId?: number,
): SelectedAnswer | NoEligibleCandidateResult {
  const eligible: SessionArtifact[] = [];
  const rejected: { artifactId: string; reason: string }[] = [];

  for (const artifact of graph.artifacts) {
    // Hard ineligibility: status-based disqualification takes absolute priority.
    if (ALWAYS_INELIGIBLE.has(artifact.status)) {
      rejected.push({
        artifactId: artifact.artifactId,
        reason: `ineligible_status:${artifact.status}`,
      });
      continue;
    }

    // Policy eligibility: status must appear in the policy's eligible list.
    if (!policy.eligibleStatuses.includes(artifact.status)) {
      rejected.push({
        artifactId: artifact.artifactId,
        reason: `status_not_in_policy:${artifact.status}`,
      });
      continue;
    }

    // Content floor: artifacts too short to deliver a substantive answer.
    if (artifact.content.trim().length < policy.minContentLength) {
      rejected.push({
        artifactId: artifact.artifactId,
        reason: `below_min_content_length:${artifact.content.trim().length}<${policy.minContentLength}`,
      });
      continue;
    }

    eligible.push(artifact);
  }

  // No eligible candidates.
  // CANONICAL_PUBLICATION_AUTHORITY_V1: when the flag is ON, the caller MUST NOT
  // fall back to a pre-selected or legacy body. Instead, the canonical arbiter
  // (decideCanonicalPublication) must evaluate the evidence inventory and route to
  // bounded synthesis if artifacts are available, or genuine_knowledge_gap otherwise.
  // When flag OFF (default): caller falls back to legacy behavior per existing contract.
  if (eligible.length === 0) {
    const result: NoEligibleCandidateResult = {
      kind: "no_eligible_candidate",
      policy,
      totalArtifacts: graph.artifacts.length,
      rejectedCandidates: rejected,
    };
    if (sessionId != null) {
      logSessionEvent(sessionId, "canonical_answer_no_eligible_candidate", {
        totalArtifacts: result.totalArtifacts,
        rejectedCount: rejected.length,
        rejectedCandidates: rejected,
        minContentLength: policy.minContentLength,
        eligibleStatuses: policy.eligibleStatuses,
        producerPriority: policy.producerPriority,
      }).catch((err: unknown) => {
        console.warn(
          `[single-answer-selector] canonical_answer_no_eligible_candidate audit emit failed (non-fatal): ` +
            `session=${sessionId} error=${err instanceof Error ? err.message : String(err)}`,
        );
      });
    }
    return result;
  }

  // Rank by policy.  Status preference is the primary key; producer preference
  // is the tiebreaker within the same status tier.
  const sorted = [...eligible].sort((a, b) => {
    const aStatusRank = policy.eligibleStatuses.indexOf(a.status);
    const bStatusRank = policy.eligibleStatuses.indexOf(b.status);
    // eligibleStatuses filter above guarantees both indices are >= 0, but
    // Number.MAX_SAFE_INTEGER is used as a safe default for defense-in-depth.
    const aS = aStatusRank === -1 ? Number.MAX_SAFE_INTEGER : aStatusRank;
    const bS = bStatusRank === -1 ? Number.MAX_SAFE_INTEGER : bStatusRank;
    if (aS !== bS) return aS - bS;

    const aProducerRank = policy.producerPriority.indexOf(a.producer);
    const bProducerRank = policy.producerPriority.indexOf(b.producer);
    const aP = aProducerRank === -1 ? Number.MAX_SAFE_INTEGER : aProducerRank;
    const bP = bProducerRank === -1 ? Number.MAX_SAFE_INTEGER : bProducerRank;
    return aP - bP;
  });

  const winner = sorted[0];
  const losers = sorted.slice(1);

  // Record each eligible-but-losing candidate with a machine-readable reason.
  for (const loser of losers) {
    rejected.push({
      artifactId: loser.artifactId,
      reason: "lower_policy_rank",
    });
  }

  // Determine the semantic selection reason for audit / observability.
  let selectionReason: SelectionReason;
  if (eligible.length === 1) {
    selectionReason = "only_viable_candidate";
  } else if (winner.producer === "language_sharpening") {
    selectionReason = "language_sharpening_preferred";
  } else if (winner.producer === "recovery") {
    selectionReason = "recovery_preferred_over_synthesis";
  } else {
    selectionReason = "highest_ranked_by_policy";
  }

  // Transition winner to "selected" in the graph.  Content is immutable —
  // updateArtifactStatus only mutates `status` and `reason`.
  updateArtifactStatus(graph, winner.artifactId, "selected", "canonical_answer_selected");

  // Emit audit event.  Fire-and-forget — must never block the write path.
  if (sessionId != null) {
    logSessionEvent(sessionId, "canonical_answer_selected", {
      winnerId: winner.artifactId,
      winnerProducer: winner.producer,
      winnerStatus: winner.status,
      winnerContentLength: winner.content.length,
      selectionReason,
      eligibleCount: eligible.length,
      totalArtifacts: graph.artifacts.length,
      rejectedCount: rejected.length,
      rejectedCandidates: rejected,
    }).catch((err: unknown) => {
      console.warn(
        `[single-answer-selector] canonical_answer_selected audit emit failed (non-fatal): ` +
          `session=${sessionId} error=${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  return {
    artifactId: winner.artifactId,
    content: winner.content,
    selectionReason,
    policy,
    rejectedCandidates: rejected,
  };
}
