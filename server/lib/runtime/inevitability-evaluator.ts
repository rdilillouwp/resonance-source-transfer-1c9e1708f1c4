import { callModel } from "./providers";
import { logSessionEvent } from "./audit-logger";
import type { DecisionClassification, PhaseFamily } from "./decision-route-authority";
import { DECISION_CORE_PHASES, PHASE_FAMILY_REGISTRY, resolvePhaseFamily } from "./decision-route-authority";
import type { InevitableDecisionModeState } from "./inevitable-decision-mode";
import { createActiveModeFromAI, createInactiveMode, buildAuditEntry } from "./inevitable-decision-mode";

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

/**
 * Collective-cognition invariant: an inevitable decision changes emphasis and
 * confidence policy, not who is allowed to think about the problem. These
 * compatibility sets therefore forbid nothing and admit every canonical family.
 */
export const INEVITABILITY_FORBIDDEN_FAMILIES: Set<PhaseFamily> = new Set();

export const DECISION_OVERRIDE_ALLOWED_FAMILIES: Set<PhaseFamily> = new Set([
  "decision",
  "literal_observation",
  "symbolic_interpretation",
  "media_analysis",
  "content_object",
  "packaging",
  "psychological",
]);

export const DECISION_OVERRIDE_ROUTE_PROFILE = "decision_override" as const;

/**
 * Kept for serialized-state and validator compatibility only. The active route
 * is never truncated to this value; collective materiality owns phase count.
 */
export const DECISION_OVERRIDE_MAX_PHASES = Number.MAX_SAFE_INTEGER;

/** Legacy compatibility alias: use buildDecisionOverrideRoute() for a fresh copy.
 * Eager spread removed to break circular module-init cycle:
 * collective-phase-plan → decision-route-authority → decision-serializers →
 * decision-state → inevitable-decision-mode → inevitability-evaluator →
 * decision-route-authority (DECISION_CORE_PHASES undefined during init).
 * All former const consumers now call buildDecisionOverrideRoute() instead. */

export interface ExecutionOverrideResult {
  overrideApplied: boolean;
  originalRoute: string[];
  originalRouteDiscarded: boolean;
  injectedRoute: string[];
  routeProfile: typeof DECISION_OVERRIDE_ROUTE_PROFILE | null;
  allowedPhaseFamilies: PhaseFamily[];
  forbiddenPhaseAttempted: boolean;
  overrideFailureReason: string | null;
  skippedFamilies: PhaseFamily[];
  skippedPhaseIds: string[];
}

export function applyDecisionExecutionOverride(
  inevitabilityEval: InevitabilityEvaluation,
  currentPhaseRoute: string[],
): ExecutionOverrideResult {
  if (!inevitabilityEval.decisionInevitable) {
    return {
      overrideApplied: false,
      originalRoute: [...currentPhaseRoute],
      originalRouteDiscarded: false,
      injectedRoute: [...currentPhaseRoute],
      routeProfile: null,
      allowedPhaseFamilies: [...DECISION_OVERRIDE_ALLOWED_FAMILIES],
      forbiddenPhaseAttempted: false,
      overrideFailureReason: null,
      skippedFamilies: [],
      skippedPhaseIds: [],
    };
  }

  // Inevitable mode is a decision-emphasis overlay. Preserve every phase the
  // material-value planner selected and add any missing decision-core phases
  // before the closing sequence. Nothing is discarded, filtered, or capped.
  const route = [...currentPhaseRoute];
  const present = new Set(route);
  const additions = DECISION_CORE_PHASES.filter((phaseId) => !present.has(phaseId));
  const closingStart = route.findIndex((phaseId) =>
    ["phase_19", "phase_20", "phase_21", "phase_22", "phase_23", "phase_24"].includes(phaseId),
  );
  const insertionPoint = closingStart >= 0 ? closingStart : route.length;
  const injectedRoute = [
    ...route.slice(0, insertionPoint),
    ...additions,
    ...route.slice(insertionPoint),
  ];

  return {
    overrideApplied: true,
    originalRoute: route,
    originalRouteDiscarded: false,
    injectedRoute,
    routeProfile: DECISION_OVERRIDE_ROUTE_PROFILE,
    allowedPhaseFamilies: [...DECISION_OVERRIDE_ALLOWED_FAMILIES],
    forbiddenPhaseAttempted: false,
    overrideFailureReason: null,
    skippedFamilies: [],
    skippedPhaseIds: [],
  };
}

export function createModeFromEvaluation(evaluation: InevitabilityEvaluation): InevitableDecisionModeState {
  if (!evaluation.decisionInevitable) {
    return createInactiveMode();
  }
  const overrideResult = applyDecisionExecutionOverride(evaluation, buildDecisionOverrideRoute());
  return {
    active: true,
    activatedAt: Date.now(),
    inevitabilityReason: evaluation.inevitabilityReason,
    ambiguityReason: evaluation.ambiguityReason,
    criteria: evaluation.criteria,
    executionOverrideApplied: overrideResult.overrideApplied,
    originalRouteDiscarded: overrideResult.originalRouteDiscarded,
    routeProfile: overrideResult.routeProfile,
    forbiddenFamilies: [...INEVITABILITY_FORBIDDEN_FAMILIES],
    allowedFamilies: [...DECISION_OVERRIDE_ALLOWED_FAMILIES],
    minimalRoute: buildDecisionOverrideRoute(),
    maxPhases: DECISION_OVERRIDE_MAX_PHASES,
  };
}

export function isPhaseAllowedUnderOverride(phaseId: string): boolean {
  const family = resolvePhaseFamily(phaseId);
  if (!family) return false;
  return DECISION_OVERRIDE_ALLOWED_FAMILIES.has(family);
}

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

  const _INEVITABILITY_SCHEMA = {
    type: "object",
    additionalProperties: false,
    required: [
      "dominant_constraint_identifiable",
      "non_recoverable_downside",
      "time_sensitive",
      "no_competing_factor_outranks",
      "dominant_constraint_summary",
      "reason",
    ],
    properties: {
      dominant_constraint_identifiable: { type: "boolean" },
      non_recoverable_downside: { type: "boolean" },
      time_sensitive: { type: "boolean" },
      no_competing_factor_outranks: { type: "boolean" },
      dominant_constraint_summary: { type: "string" },
      reason: { type: "string" },
    },
  } as const;

  try {
    const result = await callModel({
      provider: "openai",
      role: "inevitability_evaluator",
      messages: [
        { role: "system", content: INEVITABILITY_EVAL_PROMPT },
        { role: "user", content: userInput },
      ],
      maxTokens: 400,
      skipInspection: true,
      structuredOutputSchema: {
        name: "inevitability_evaluation",
        description: "Structured inevitability evaluation result",
        schema: _INEVITABILITY_SCHEMA,
      },
    });

    // Try direct JSON parse first — structured output returns clean JSON.
    // Fall back to bracket-scanning extraction for providers that do not honour
    // structuredOutputSchema and return prose-wrapped JSON instead.
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(result.output.trim()) as Record<string, unknown>;
    } catch {
      let cleanedOutput = result.output.replace(/```json\n?|```/g, "").trim();
      const firstBrace = cleanedOutput.indexOf("{");
      if (firstBrace === -1) throw new Error("No JSON object found in LLM output");
      let depth = 0;
      let endPos = -1;
      let inString = false;
      let escape = false;
      for (let i = firstBrace; i < cleanedOutput.length; i++) {
        const ch = cleanedOutput[i];
        if (escape) { escape = false; continue; }
        if (ch === "\\") { escape = true; continue; }
        if (ch === '"') { inString = !inString; continue; }
        if (inString) continue;
        if (ch === "{") depth++;
        else if (ch === "}") { depth--; if (depth === 0) { endPos = i; break; } }
      }
      if (endPos > firstBrace) {
        cleanedOutput = cleanedOutput.substring(firstBrace, endPos + 1);
      }
      cleanedOutput = cleanedOutput.replace(/,\s*}/g, "}").replace(/,\s*]/g, "]");
      try {
        parsed = JSON.parse(cleanedOutput) as Record<string, unknown>;
      } catch (jsonErr: unknown) {
        const jsonErrMsg = jsonErr instanceof Error ? jsonErr.message : String(jsonErr);
        const posMatch = jsonErrMsg.match(/position (\d+)/);
        console.error(`[INEVITABILITY-EVALUATOR] JSON parse failed (pos ${posMatch?.[1] || '?'}), raw length=${cleanedOutput.length}, snippet: ${cleanedOutput.substring(0, 200)}...`);
        throw jsonErr;
      }
    }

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

export function buildDecisionOverrideRoute(): string[] {
  // Compatibility helper for callers that need the decision overlay itself. It
  // must be merged into an existing collective route, never used as a replacement.
  return [...DECISION_CORE_PHASES];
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

export async function logExecutionOverrideEvent(
  sessionId: number,
  overrideResult: ExecutionOverrideResult,
): Promise<void> {
  await logSessionEvent(sessionId, "execution_override", {
    executionOverrideApplied: overrideResult.overrideApplied,
    originalRouteDiscarded: overrideResult.originalRouteDiscarded,
    originalRouteLength: overrideResult.originalRoute.length,
    originalRoute: overrideResult.originalRoute,
    injectedRoute: overrideResult.injectedRoute,
    injectedRouteLength: overrideResult.injectedRoute.length,
    routeProfile: overrideResult.routeProfile,
    allowedPhaseFamilies: overrideResult.allowedPhaseFamilies,
    forbiddenPhaseAttempted: overrideResult.forbiddenPhaseAttempted,
    overrideFailureReason: overrideResult.overrideFailureReason,
    skippedFamilies: overrideResult.skippedFamilies,
    skippedPhaseIds: overrideResult.skippedPhaseIds,
  });
}
