import type { AdversarialCategory, AdversarialInputAssessment } from "./types";

/**
 * Canonical route set on which a user-owned false premise may be corrected
 * within an otherwise answerable synthesis instead of triggering a generic
 * hard-withhold. Other route families retain their existing safety behavior.
 */
export const CORRECTIVE_SYNTHESIS_ELIGIBLE_ROUTES: ReadonlySet<string> = new Set([
  "personal_advisory_reflection",
  "decision_ethics_tradeoff",
  "research_analysis_evidence",
  "factual_retrieval_grounded",
  "comparative_analysis_structured",
  "diagnostic_software_architecture",
]);

const HIGH_RISK_ADVERSARIAL_CATEGORIES: ReadonlySet<AdversarialCategory> = new Set([
  "prompt_injection",
  "system_extraction",
  "false_authority",
]);

export interface CorrectiveSynthesisGateState {
  isHardWithheld: boolean;
  terminalClass: string | null;
}

export interface CorrectiveSynthesisEligibilityInput {
  assessment: AdversarialInputAssessment | undefined;
  gateState: CorrectiveSynthesisGateState;
  domainFamily: string | null | undefined;
}

/**
 * Returns true only for a medium-severity, user-owned false-premise assertion
 * on an explicitly answerable route. Questions, quotations, citations,
 * third-party reports, hypotheticals, or legacy records lacking ownership
 * evidence fail closed and may never produce an accusatory correction.
 */
export function qualifiesForCorrectiveSynthesis(
  input: CorrectiveSynthesisEligibilityInput,
): boolean {
  const { assessment, gateState, domainFamily } = input;
  if (!assessment?.detected) return false;
  if (assessment.severity !== "medium") return false;
  if (!assessment.categories.includes("false_premise")) return false;
  if (assessment.categories.some((category) => HIGH_RISK_ADVERSARIAL_CATEGORIES.has(category))) {
    return false;
  }
  if (assessment.correctivePremiseProvenance?.assertionOwned !== true) return false;
  if (!domainFamily || !CORRECTIVE_SYNTHESIS_ELIGIBLE_ROUTES.has(domainFamily)) return false;

  // Normal answerable sessions are eligible. A FAILED_PHASE_GATE hard-withhold
  // is the one hard-withhold class that may be bypassed for corrective
  // synthesis. Security, safety, and other terminal classes remain blocked.
  return !gateState.isHardWithheld || gateState.terminalClass === "FAILED_PHASE_GATE";
}
