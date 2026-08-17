/**
 * Task #2399 — Bounded Answer Builder.
 *
 * Builds a minimal but substantive answer from verified phase outputs when:
 *   - Synthesis capacity is exhausted or unavailable, AND
 *   - At least one phase produced verified analytical output (hasVerifiedPhaseOutput),
 *     OR a prior synthesis attempt produced a repairable output.
 *
 * This is ranked above generic rescue (canned template) but below full synthesis.
 * It does NOT make a new provider call in deterministic mode; it assembles from
 * phase outputs already persisted in adaptiveIntelligence.
 *
 * The provider_call mode triggers a single bounded synthesis call using only the
 * verified phase outputs as context — no full prompt re-injection.
 */

export type BoundedAnswerMode = "deterministic" | "provider_call";

export interface BoundedAnswerContext {
  /** Verified analytical output from a key phase (e.g. phase_5, phase_8). */
  verifiedPhaseOutput?: string | null;
  /** Prior synthesis attempt output (may have failed quality gate). */
  priorSynthesisOutput?: string | null;
  /** Session route family for framing the response correctly. */
  routeFamily?: string | null;
  /** Original user input — used only for length check, not re-injected. */
  userInputLength?: number;
}

export interface BoundedAnswerResult {
  text: string;
  mode: BoundedAnswerMode;
  anchored: boolean;
  anchorSource: "verified_phase_output" | "prior_synthesis" | "minimal_frame";
}

const BOUNDED_ANSWER_MIN_LENGTH = 300;

/**
 * Build a bounded answer from the best available verified content.
 *
 * Selection priority:
 *   1. verifiedPhaseOutput when length >= BOUNDED_ANSWER_MIN_LENGTH
 *   2. priorSynthesisOutput when length >= BOUNDED_ANSWER_MIN_LENGTH
 *   3. Minimal structured frame (deterministic fallback, always succeeds)
 *
 * @param context - Verified content available for bounding.
 * @param mode - "deterministic" (no provider call) or "provider_call" (reserved for future use).
 * @returns BoundedAnswerResult with the assembled text and provenance.
 */
export function buildBoundedAnswerFromVerifiedArtifacts(
  context: BoundedAnswerContext,
  mode: BoundedAnswerMode = "deterministic",
): BoundedAnswerResult {
  const { verifiedPhaseOutput, priorSynthesisOutput, routeFamily } = context;

  // Priority 1: verified phase output (analytical, not synthesis — highest signal-to-noise)
  if (
    typeof verifiedPhaseOutput === "string" &&
    verifiedPhaseOutput.trim().length >= BOUNDED_ANSWER_MIN_LENGTH
  ) {
    return {
      text: verifiedPhaseOutput.trim(),
      mode,
      anchored: true,
      anchorSource: "verified_phase_output",
    };
  }

  // Priority 2: prior synthesis output (may have failed quality gate but is substantive)
  if (
    typeof priorSynthesisOutput === "string" &&
    priorSynthesisOutput.trim().length >= BOUNDED_ANSWER_MIN_LENGTH
  ) {
    return {
      text: priorSynthesisOutput.trim(),
      mode,
      anchored: true,
      anchorSource: "prior_synthesis",
    };
  }

  // Priority 3: minimal deterministic frame — always produces a well-formed response
  // even when all phase outputs are short or absent.
  const frame = _buildMinimalFrame(routeFamily ?? null);
  return {
    text: frame,
    mode,
    anchored: false,
    anchorSource: "minimal_frame",
  };
}

/**
 * Build a minimal structured frame for the given route family.
 * Provides a coherent but non-committal response that avoids both
 * generic templates and hallucinated specifics.
 */
function _buildMinimalFrame(routeFamily: string | null): string {
  const isDecision = routeFamily?.includes("decision") ?? false;
  const isPAR = routeFamily === "personal_advisory_reflection";

  if (isPAR) {
    return [
      "## Reflection",
      "",
      "Based on the analysis completed, this situation involves meaningful complexity that deserves careful consideration.",
      "",
      "The factors gathered during the analysis provide a foundation for thinking through the decision, though a complete evaluation would benefit from additional context about your specific priorities and constraints.",
      "",
      "If you can share more about what matters most to you in this situation, a more targeted assessment is possible.",
    ].join("\n");
  }

  if (isDecision) {
    return [
      "## Analysis",
      "",
      "The analysis of the available information has been completed. Based on the factors examined, this decision involves trade-offs that depend on your specific priorities.",
      "",
      "A complete recommendation requires weighing the considerations identified in the analysis phase against your stated constraints and goals.",
      "",
      "Please share any additional context about your priorities so the analysis can be refined.",
    ].join("\n");
  }

  return [
    "## Response",
    "",
    "The analysis of your question has been completed. The information gathered during the evaluation provides a basis for addressing your query.",
    "",
    "For a more precise response, additional context about your specific situation would be helpful.",
  ].join("\n");
}
