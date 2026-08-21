import type { PhaseDefinition } from "./types";
import type { ActiveCompositionView, PhaseFamily } from "./decision-route-authority";
import { SPECIALIST_METHOD_OBJECTIVE_RULE } from "./specialized-prompts";

/**
 * Prompt-level guard that keeps specialist method instructions subordinate to
 * the user's original objective. It deliberately never renders the input:
 * the user message remains the sole source of the objective's contents.
 */
export interface PhaseObjectiveContract {
  objectiveSource: "original_user_input";
  phaseFamily: PhaseFamily | "unclassified";
  activeCapabilities: readonly string[];
  rules: readonly string[];
}

export function buildPhaseObjectiveContract(
  phase: PhaseDefinition,
  _originalUserInput: string,
  activeComposition: ActiveCompositionView | null | undefined,
): PhaseObjectiveContract {
  return {
    objectiveSource: "original_user_input",
    phaseFamily: (phase.phaseFamily as PhaseFamily | undefined) ?? "unclassified",
    activeCapabilities: activeComposition?.activeRouteFamilies ?? [],
    rules: [
      "The original user request is the objective you must advance.",
      SPECIALIST_METHOD_OBJECTIVE_RULE,
      "Do not introduce a new task, subject, deliverable, or recommendation that is not needed to advance the original request.",
      "Use prior phase material only as supporting context; do not let it replace the original user objective.",
    ],
  };
}

export function renderPhaseObjectiveContract(contract: PhaseObjectiveContract): string {
  const capabilityLine = contract.activeCapabilities.length > 0
    ? `Active specialist capabilities: ${contract.activeCapabilities.join(", ")}.`
    : "Active specialist capabilities: none.";

  return [
    "OBJECTIVE BINDING (mandatory):",
    ...contract.rules.map(rule => `- ${rule}`),
    `- Current method family: ${contract.phaseFamily}.`,
    `- ${capabilityLine}`,
  ].join("\n");
}