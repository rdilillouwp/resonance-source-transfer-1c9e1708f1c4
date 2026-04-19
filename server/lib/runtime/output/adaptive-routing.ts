// Adaptive routing helper (task #773)
//
// Maps the PromptComplexity classification (simple | moderate | heavy) onto
// the existing GovernorTier-driven phase set, and exposes the escalation /
// de-escalation hooks the execution-governor consults mid-run.
//
// This module is intentionally thin: it does NOT redefine the phase route
// — the legacy detector still picks phase IDs. What it adds is:
//
//   1. `mapComplexityToTier(complexity)` — recommended GovernorTier per class.
//
//   2. `selectAdaptiveRoutingProfile(complexity)` — names the route mode
//      ("light" | "structured" | "full") and lists the heavy phase
//      identifiers a `simple` route may safely skip beyond the existing
//      pre-skip set (synthesis-correction extras, deep grounding extras).
//
//   3. `evaluateEscalation(currentMode, assessment)` — promotes a `simple`
//      route to `moderate` when the assessment layer surfaces hidden
//      ambiguity, contradiction, or stakes. Promotes `moderate` to `heavy`
//      on blocking contradiction or unstable conclusion.
//
//   4. `evaluateDeescalation(currentMode, assessment)` — collapses a
//      `heavy` route back to `moderate` when the assessment resolves
//      cleanly (strong band, no challenge findings, no missing inputs).

import type {
  PromptComplexity,
  InternalAssessment,
} from "@shared/canonical-types";
import type { GovernorTier } from "../execution-governor";

export type RoutingMode = "light" | "structured" | "full";

export interface AdaptiveRoutingProfile {
  mode: RoutingMode;
  recommendedTier: GovernorTier;
  // Phase identifiers that the `light` path is permitted to skip in
  // addition to whatever the governor's existing pre-skip already removed.
  // Intentionally conservative — skips only the heaviest enrichment phases.
  // Empty for `structured` and `full`.
  optionalSkipPhases: string[];
  // Public-safe label for telemetry.
  rationale: string;
}

const LIGHT_OPTIONAL_SKIPS: string[] = [
  // Heavy synthesis-correction extras + deep grounding extras. The required
  // synthesis core still runs; only the corrective re-passes and deep
  // grounding sweep are dropped on the light path.
  "phase_15b", // structure re-pass
  "phase_19",  // review re-pass
  "phase_20",  // review final corrective
  "phase_22",  // quality deep
  "phase_23",  // quality deep
];

export function mapComplexityToTier(complexity: PromptComplexity): GovernorTier {
  switch (complexity) {
    case "simple": return "LOW";
    case "moderate": return "MEDIUM";
    case "heavy": return "HIGH";
    default: return "MEDIUM";
  }
}

export function selectAdaptiveRoutingProfile(
  complexity: PromptComplexity,
): AdaptiveRoutingProfile {
  switch (complexity) {
    case "simple":
      return {
        mode: "light",
        recommendedTier: "LOW",
        optionalSkipPhases: LIGHT_OPTIONAL_SKIPS,
        rationale: "simple-class prompt: light path skips heavy enrichment phases",
      };
    case "heavy":
      return {
        mode: "full",
        recommendedTier: "HIGH",
        optionalSkipPhases: [],
        rationale: "heavy-class prompt: full reasoning path",
      };
    case "moderate":
    default:
      return {
        mode: "structured",
        recommendedTier: "MEDIUM",
        optionalSkipPhases: [],
        rationale: "moderate-class prompt: structured reasoning path",
      };
  }
}

export interface EscalationDecision {
  shouldEscalate: boolean;
  fromMode: RoutingMode;
  toMode: RoutingMode | null;
  reason: string;
}

/**
 * Mid-route escalation: a simple/moderate route can promote itself if the
 * assessment layer flags hidden ambiguity, contradiction, or stakes.
 *
 * Triggers (from spec):
 *   - simple → moderate: any challenge finding, OR answerability=qualified
 *     with weakness signals, OR missing critical inputs surfaced.
 *   - moderate → full: answerability=low (blocking contradiction, unstable
 *     conclusion, or critical verification failure).
 */
export function evaluateEscalation(
  currentMode: RoutingMode,
  assessment: InternalAssessment,
): EscalationDecision {
  if (currentMode === "light") {
    if (assessment.answerability === "low") {
      return {
        shouldEscalate: true,
        fromMode: "light",
        toMode: "full",
        reason: "answerability=low detected on light route — promoting to full",
      };
    }
    if (
      assessment.challengeFindings.length > 0 ||
      assessment.weaknessSignals.length > 0 ||
      assessment.missingInputs.length > 0
    ) {
      return {
        shouldEscalate: true,
        fromMode: "light",
        toMode: "structured",
        reason:
          "assessment surfaced ambiguity, challenge findings, or missing inputs — promoting light → structured",
      };
    }
  }
  if (currentMode === "structured") {
    if (assessment.answerability === "low" && assessment.blockedConclusion) {
      return {
        shouldEscalate: true,
        fromMode: "structured",
        toMode: "full",
        reason:
          `structured route hit a structural blocker (${assessment.blockedConclusion}) — promoting to full`,
      };
    }
  }
  return {
    shouldEscalate: false,
    fromMode: currentMode,
    toMode: null,
    reason: "no escalation trigger",
  };
}

export interface DeescalationDecision {
  shouldDeescalate: boolean;
  fromMode: RoutingMode;
  toMode: RoutingMode | null;
  reason: string;
}

/**
 * Mid-route de-escalation: a heavy route that resolves quickly can collapse
 * back to structured. Triggers when answerability=strong with no challenge
 * findings and no missing inputs.
 */
export function evaluateDeescalation(
  currentMode: RoutingMode,
  assessment: InternalAssessment,
): DeescalationDecision {
  if (currentMode !== "full") {
    return {
      shouldDeescalate: false,
      fromMode: currentMode,
      toMode: null,
      reason: "de-escalation only applies to full route",
    };
  }
  if (
    assessment.answerability === "strong" &&
    assessment.challengeFindings.length === 0 &&
    assessment.missingInputs.length === 0 &&
    assessment.weaknessSignals.length === 0
  ) {
    return {
      shouldDeescalate: true,
      fromMode: "full",
      toMode: "structured",
      reason: "full route resolved cleanly — collapsing to structured",
    };
  }
  return {
    shouldDeescalate: false,
    fromMode: currentMode,
    toMode: null,
    reason: "no de-escalation trigger",
  };
}
