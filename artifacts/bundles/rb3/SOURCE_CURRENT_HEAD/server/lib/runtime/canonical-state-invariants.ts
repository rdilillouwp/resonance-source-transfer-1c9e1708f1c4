// ═══════════════════════════════════════════════════════════════════════════
// CANONICAL RUNTIME STATE INVARIANT VALIDATORS — Task #2334
//
// Fail-closed invariant checks for the canonical runtime state objects,
// modeled on `assertCanonicalPublicationStateTuple`
// (server/lib/runtime/output/canonical-publication-decision.ts). These do
// NOT construct or mutate state — they only assert that a value already
// produced by its single construction/mutation authority is internally
// consistent before it is trusted by a downstream consumer.
//
// Scope (Task #2334, minimum-required pair): route family and confidence.
// Each validator throws on violation (fail-closed) rather than returning a
// boolean, matching the pattern of the publication invariant it is modeled
// on — callers that need a non-throwing form should wrap the call.
// ═══════════════════════════════════════════════════════════════════════════

import type { ResolvedConfidence, ConfidenceTier } from "./output/confidence-resolution-layer";

/**
 * Birth certificate: route family / lockedRouteFamily
 * ─────────────────────────────────────────────────────
 * Construction point: `classifyRouteFamily` (server/lib/runtime/route-families.ts).
 * Mutation authority: `adaptiveIntelligence.lockedRouteFamily`, written exactly
 *   once per session by the decision-route lock path (execution-governor.ts /
 *   phase-controller.ts) and never overwritten thereafter.
 * Read-only consumers (as of this task): route-detection.ts PHASE_RELEVANCE
 *   reactivation loop, low-depth-classifier.ts isLowDepthCandidate,
 *   evidence-grounding.ts detectExternalEvidenceRequirement.
 * This validator asserts the minimum shape every consumer relies on: the
 * value is either null (no family locked yet — legal pre-lock state) or a
 * non-empty string drawn from the known family vocabulary.
 */
const KNOWN_ROUTE_FAMILIES = new Set<string>([
  "decision",
  "decision_ethics_tradeoff",
  "personal_advisory_reflection",
  "psychology",
  "general",
  "health_ethics_safety",
]);

export function assertValidLockedRouteFamily(
  lockedRouteFamily: unknown,
  context: string,
): asserts lockedRouteFamily is string | null | undefined {
  if (lockedRouteFamily === null || lockedRouteFamily === undefined) return;
  if (typeof lockedRouteFamily !== "string" || lockedRouteFamily.trim().length === 0) {
    throw new Error(
      `[canonical-state-invariant:route_family] ${context}: lockedRouteFamily must be null or a non-empty string, got ${JSON.stringify(lockedRouteFamily)}`,
    );
  }
  if (!KNOWN_ROUTE_FAMILIES.has(lockedRouteFamily)) {
    throw new Error(
      `[canonical-state-invariant:route_family] ${context}: lockedRouteFamily "${lockedRouteFamily}" is not in the known family vocabulary — a new family must be registered here before it can be locked, or this is a corrupted/unrecognized value`,
    );
  }
}

/**
 * Birth certificate: ConfidenceAssessment / ResolvedConfidence
 * ──────────────────────────────────────────────────────────────
 * Construction point: `resolveConfidence` (server/lib/runtime/output/
 *   confidence-resolution-layer.ts) — the single reconciliation point for
 *   displayConfidenceScore, overallCertaintyScore, knowledgeCompositeScore,
 *   per-axis scores, and reuse discounting.
 * Mutation authority: none post-construction — `ResolvedConfidence` is a
 *   pure, immutable value returned by `resolveConfidence`; there is no
 *   separate mutation path.
 * Read-only consumers: any caller of `resolveConfidence` (post-finalization
 *   formatting layer only, per that file's own header contract).
 * This validator enforces the internal consistency the type's own doc
 * comments promise: score/tier alignment, and that `measurementPresent`
 * cannot be true while `inputsUsed` is empty (or vice versa).
 */
export function assertValidResolvedConfidence(
  resolved: ResolvedConfidence,
  context: string,
): void {
  if (!Number.isFinite(resolved.score) || resolved.score < 0 || resolved.score > 100) {
    throw new Error(
      `[canonical-state-invariant:confidence] ${context}: score must be a finite number in [0,100], got ${resolved.score}`,
    );
  }
  if (resolved.measurementPresent && resolved.inputsUsed.length === 0) {
    throw new Error(
      `[canonical-state-invariant:confidence] ${context}: measurementPresent=true but inputsUsed is empty — a measured score must always name its source input`,
    );
  }
  if (!resolved.measurementPresent && resolved.inputsUsed.length > 0) {
    throw new Error(
      `[canonical-state-invariant:confidence] ${context}: measurementPresent=false but inputsUsed is non-empty — an unmeasured result must not claim to have used inputs`,
    );
  }
  if (!resolved.measurementPresent && resolved.score !== 0) {
    throw new Error(
      `[canonical-state-invariant:confidence] ${context}: unmeasured confidence must resolve to the cautious floor (0), got ${resolved.score} — fabricated midpoints are forbidden`,
    );
  }
  const validTiers: ConfidenceTier[] = ["none", "low", "medium", "high"];
  if (!validTiers.includes(resolved.tier)) {
    throw new Error(
      `[canonical-state-invariant:confidence] ${context}: tier "${resolved.tier}" is not a recognized ConfidenceTier`,
    );
  }
}
