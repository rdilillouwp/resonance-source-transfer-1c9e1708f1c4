import { callModel } from "./providers";
import { logSessionEvent } from "./audit-logger";
import type { DecisionClassification, PhaseFamily } from "./decision-route-authority";
import { DECISION_CORE_PHASES } from "./decision-route-authority";

export interface InevitabilityEvaluation {
  decisionInevitable: boolean;
  inevitabilityReason: string;
  ambiguityReason: string | null;
  criteria: {
    dominantConstraintIdentifiable: boolean;
    nonRecoverableDownside: boolean;
    timeSensitive: boolean;
    noCompetingFactorOutranks: boolean;
    isDecisionRequest: boolean;
  };
}

export const INEVITABILITY_FORBIDDEN_FAMILIES: Set<PhaseFamily> = new Set([
  "literal_observation",
  "symbolic_interpretation",
  "media_analysis",
  "content_object",
]);

export const DIRECT_DECISION_PHASE_ROUTE = [
  ...DECISION_CORE_PHASES.filter(p => p !== "phase_23" && p !== "phase_24"),
  "phase_19", "phase_20", "phase_21", "phase_22",
  "phase_23", "phase_24",
];

const INEVITABILITY_EVAL_PROMPT = `You are a pre-decision inevitability evaluator. Given a user's decision input, determine whether the decision outcome is already structurally determined — meaning the dominant constraint is so clear, grounded, and urgent that analytical decomposition would not change the result.

Evaluate EXACTLY four criteria:

1. dominant_constraint_identifiable — Is there a single dominant constraint explicitly stated or clearly implied in the user's input? (e.g. "I have 3 months of savings", "my kids depend on this income", "the deadline is next week")

2. non_recoverable_downside — Does violating this constraint produce permanent or materially asymmetric harm? (e.g. bankruptcy, custody loss, health deterioration, career-ending move)

3. time_sensitive — Is there an active constraint window, deadline, or urgency that makes delay costly? (e.g. "offer expires Friday", "3 months of runway left", "hearing is next month")

4. no_competing_factor_outranks — Is there no plausible competing factor that could outrank the dominant constraint? If the dominant constraint is survival/dependency-level and no equally catastrophic counter-constraint exists, this is true.

Return ONLY valid JSON:
{
  "dominant_constraint_identifiable": true/false,
  "non_recoverable_downside": true/false,
  "time_sensitive": true/false,
  "no_competing_factor_outranks": true/false,
  "dominant_constraint_summary": "one sentence describing the dominant constraint",
  "reason": "one sentence explaining the inevitability determination"
}`;

export async function evaluateDecisionInevitability(
  userInput: string,
  classification: DecisionClassification,
): Promise<InevitabilityEvaluation> {
  const isDecisionRequest = classification.isDecision;

  if (!isDecisionRequest) {
    return {
      decisionInevitable: false,
      inevitabilityReason: "Input is not classified as a decision request",
      ambiguityReason: null,
      criteria: {
        dominantConstraintIdentifiable: false,
        nonRecoverableDownside: false,
        timeSensitive: false,
        noCompetingFactorOutranks: false,
        isDecisionRequest: false,
      },
    };
  }

  try {
    const result = await callModel({
      provider: "openai",
      model: "gpt-4.1-mini",
      messages: [
        { role: "system", content: INEVITABILITY_EVAL_PROMPT },
        { role: "user", content: userInput },
      ],
      maxTokens: 400,
      skipInspection: true,
    });

    const parsed = JSON.parse(result.output.replace(/```json\n?|```/g, "").trim());

    const criteria = {
      dominantConstraintIdentifiable: !!parsed.dominant_constraint_identifiable,
      nonRecoverableDownside: !!parsed.non_recoverable_downside,
      timeSensitive: !!parsed.time_sensitive,
      noCompetingFactorOutranks: !!parsed.no_competing_factor_outranks,
      isDecisionRequest: true,
    };

    const allCriteriaMet =
      criteria.dominantConstraintIdentifiable &&
      criteria.nonRecoverableDownside &&
      criteria.timeSensitive &&
      criteria.noCompetingFactorOutranks &&
      criteria.isDecisionRequest;

    const reason = typeof parsed.reason === "string" ? parsed.reason : "LLM evaluation completed";

    if (allCriteriaMet) {
      return {
        decisionInevitable: true,
        inevitabilityReason: `Decision inevitable: ${parsed.dominant_constraint_summary || reason}`,
        ambiguityReason: null,
        criteria,
      };
    }

    const failedCriteria: string[] = [];
    if (!criteria.dominantConstraintIdentifiable) failedCriteria.push("dominant_constraint_not_identifiable");
    if (!criteria.nonRecoverableDownside) failedCriteria.push("downside_recoverable");
    if (!criteria.timeSensitive) failedCriteria.push("not_time_sensitive");
    if (!criteria.noCompetingFactorOutranks) failedCriteria.push("competing_factor_may_outrank");

    return {
      decisionInevitable: false,
      inevitabilityReason: `Inevitability not established: ${failedCriteria.join(", ")}`,
      ambiguityReason: `Analysis required: ${failedCriteria.join(", ")} — ${reason}`,
      criteria,
    };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error("[INEVITABILITY-EVALUATOR] LLM evaluation failed:", errMsg);

    return {
      decisionInevitable: false,
      inevitabilityReason: `Evaluation failed: ${errMsg.slice(0, 200)}`,
      ambiguityReason: "Inevitability evaluation failed — defaulting to full analysis",
      criteria: {
        dominantConstraintIdentifiable: false,
        nonRecoverableDownside: false,
        timeSensitive: false,
        noCompetingFactorOutranks: false,
        isDecisionRequest: true,
      },
    };
  }
}

export function buildDirectDecisionRoute(): string[] {
  return [...DIRECT_DECISION_PHASE_ROUTE];
}

export function getSkippedFamiliesForInevitable(
  originalPhaseIds: string[],
  phaseRegistry: Record<string, PhaseFamily>,
): { skippedFamilies: PhaseFamily[]; skippedPhaseIds: string[] } {
  const skippedFamilies = new Set<PhaseFamily>();
  const skippedPhaseIds: string[] = [];

  for (const phaseId of originalPhaseIds) {
    const family = phaseRegistry[phaseId];
    if (family && INEVITABILITY_FORBIDDEN_FAMILIES.has(family)) {
      skippedFamilies.add(family);
      skippedPhaseIds.push(phaseId);
    }
  }

  return {
    skippedFamilies: [...skippedFamilies],
    skippedPhaseIds,
  };
}

export async function logInevitabilityEvent(
  sessionId: number,
  evaluation: InevitabilityEvaluation,
  skippedFamilies: PhaseFamily[],
  directDecisionPathUsed: boolean,
): Promise<void> {
  await logSessionEvent(sessionId, "inevitability_gate", {
    decisionInevitable: evaluation.decisionInevitable,
    inevitabilityReason: evaluation.inevitabilityReason,
    ambiguityReason: evaluation.ambiguityReason,
    criteria: evaluation.criteria,
    skippedFamilies,
    directDecisionPathUsed,
  });
}
