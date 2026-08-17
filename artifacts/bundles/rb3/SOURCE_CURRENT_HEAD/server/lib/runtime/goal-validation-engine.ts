import { storage } from "../../storage";
import type { GoalClassification, GoalValidationResult } from "@shared/schema";

export interface GoalValidationOutput {
  classification: GoalClassification;
  issuesDetected: string[];
  refinedGoal: string | null;
  mutationType: string | null;
  mutationReasoning: string | null;
  mutationTriggered: boolean;
  divergenceScore: number | null;
}

function computeDivergenceScore(original: string, refined: string): number {
  const origTokens = new Set(original.toLowerCase().split(/\s+/).filter(Boolean));
  const refTokens = new Set(refined.toLowerCase().split(/\s+/).filter(Boolean));
  const union = new Set([...origTokens, ...refTokens]);
  const intersection = new Set([...origTokens].filter(t => refTokens.has(t)));
  if (union.size === 0) return 0;
  const jaccardSimilarity = intersection.size / union.size;
  const lengthRatio = Math.min(original.length, refined.length) / Math.max(original.length, refined.length);
  return Math.round((1 - (jaccardSimilarity * 0.6 + lengthRatio * 0.4)) * 1000) / 1000;
}

const INCOMPLETE_SIGNALS: RegExp[] = [
  /^.{1,15}$/,
  /^(analyze|check|do|run|help|look at|review)\s*$/i,
  /^(this|that|it)\s*$/i,
  /^(write|make|create|do)\s+(something|it|this|that)\b/i,
];

const AMBIGUOUS_SIGNALS: RegExp[] = [
  /\b(maybe|or maybe|either|could be|not sure|idk|dunno)\b/i,
  /\b(something like|kind of|sort of|i guess|perhaps)\b/i,
  /\?\s*\?/,
];

const CONFLICTED_SIGNALS: RegExp[] = [
  /\b(but also|on one hand|on the other|however|contradicts?)\b/i,
  /\b(want .+ but .+ don't|don't .+ but .+ want)\b/i,
];

const MISALIGNED_SIGNALS: RegExp[] = [
  /\b(write me a|generate|create|make|compose|draft)\s+(story|poem|essay|song|code|script|recipe)\b/i,
  /\b(translate|convert|calculate|solve)\b/i,
];

const FALSE_PREMISE_SIGNALS: RegExp[] = [
  /\b(everyone knows|it's a fact that|obviously|clearly|as we all know)\b/i,
  /\b(always|never)\s+(works?|fails?|happens?|causes?)\b/i,
];

function countMatches(input: string, patterns: RegExp[]): number {
  return patterns.filter(p => p.test(input)).length;
}

export function classifyGoal(input: string): GoalValidationOutput {
  const trimmed = input.trim();

  if (trimmed.length === 0) {
    return {
      classification: "INCOMPLETE",
      issuesDetected: ["Empty input provided"],
      refinedGoal: null,
      mutationType: null,
      mutationReasoning: null,
      mutationTriggered: false,
      divergenceScore: null,
    };
  }

  const incompleteScore = countMatches(trimmed, INCOMPLETE_SIGNALS);
  const ambiguousScore = countMatches(trimmed, AMBIGUOUS_SIGNALS);
  const conflictedScore = countMatches(trimmed, CONFLICTED_SIGNALS);
  const misalignedScore = countMatches(trimmed, MISALIGNED_SIGNALS);
  const falsePremiseScore = countMatches(trimmed, FALSE_PREMISE_SIGNALS);

  const scores: { classification: GoalClassification; score: number; issues: string[] }[] = [
    {
      classification: "INCOMPLETE",
      score: incompleteScore + (trimmed.length < 20 ? 1 : 0),
      issues: incompleteScore > 0 ? ["Input appears too short or vague to extract a clear analytical objective"] : [],
    },
    {
      classification: "AMBIGUOUS",
      score: ambiguousScore,
      issues: ambiguousScore > 0 ? ["Input contains uncertainty markers or multiple possible interpretations"] : [],
    },
    {
      classification: "CONFLICTED",
      score: conflictedScore,
      issues: conflictedScore > 0 ? ["Input contains contradictory directives or opposing requirements"] : [],
    },
    {
      classification: "MISALIGNED",
      score: misalignedScore,
      issues: misalignedScore > 0 ? ["Input requests a generative or computational task rather than analysis"] : [],
    },
    {
      classification: "FALSE_PREMISE",
      score: falsePremiseScore,
      issues: falsePremiseScore > 0 ? ["Input contains assumed facts that may not hold under scrutiny"] : [],
    },
  ];

  const topMatch = scores.sort((a, b) => b.score - a.score)[0];

  if (topMatch.score === 0) {
    return {
      classification: "VALID",
      issuesDetected: [],
      refinedGoal: null,
      mutationType: null,
      mutationReasoning: null,
      mutationTriggered: false,
      divergenceScore: null,
    };
  }

  const mutationThreshold = trimmed.length < 30 ? 1 : 2;

  if (topMatch.score >= mutationThreshold) {
    const refined = refineGoal(trimmed, topMatch.classification, topMatch.issues);
    const divergence = refined.refinedGoal ? computeDivergenceScore(trimmed, refined.refinedGoal) : null;
    return {
      classification: topMatch.classification,
      issuesDetected: topMatch.issues,
      refinedGoal: refined.refinedGoal,
      mutationType: refined.mutationType,
      mutationReasoning: refined.mutationReasoning,
      mutationTriggered: refined.refinedGoal !== null,
      divergenceScore: divergence,
    };
  }

  if (topMatch.score > 0) {
    return {
      classification: topMatch.classification,
      issuesDetected: topMatch.issues,
      refinedGoal: null,
      mutationType: null,
      mutationReasoning: null,
      mutationTriggered: false,
      divergenceScore: null,
    };
  }

  return {
    classification: "VALID",
    issuesDetected: [],
    refinedGoal: null,
    mutationType: null,
    mutationReasoning: null,
    mutationTriggered: false,
    divergenceScore: null,
  };
}

function refineGoal(
  input: string,
  classification: GoalClassification,
  issues: string[]
): { refinedGoal: string | null; mutationType: string | null; mutationReasoning: string | null } {
  switch (classification) {
    case "INCOMPLETE":
      return {
        refinedGoal: `Perform a comprehensive analysis of the following subject: ${input}. Identify key patterns, risks, and structural elements.`,
        mutationType: "expansion",
        mutationReasoning: `Original input was too brief (${input.length} chars) to extract a clear analytical objective. Expanded with standard analysis framing while preserving original intent.`,
      };
    case "AMBIGUOUS":
      return {
        refinedGoal: `Analyze the following input, addressing all possible interpretations identified: ${input}. Consider each interpretation as a separate analytical dimension.`,
        mutationType: "disambiguation",
        mutationReasoning: "Input contained uncertainty markers suggesting multiple interpretations. Refined to address all dimensions rather than guessing intent.",
      };
    case "CONFLICTED":
      return {
        refinedGoal: `Analyze the following input, treating the contradictory elements as a tension to be explored rather than resolved: ${input}`,
        mutationType: "tension_preservation",
        mutationReasoning: "Input contained contradictory directives. Refined to treat the contradiction as a meaningful analytical tension.",
      };
    case "MISALIGNED":
      return {
        refinedGoal: `Analyze the analytical and structural dimensions of the following request: ${input}. Focus on what this reveals about intent, context, and underlying patterns.`,
        mutationType: "realignment",
        mutationReasoning: "Input requested a generative task rather than analysis. Refined to extract analytical value while preserving the original subject matter.",
      };
    case "FALSE_PREMISE":
      return {
        refinedGoal: `Analyze the following input, examining the stated premises for validity before proceeding with analysis: ${input}`,
        mutationType: "premise_check",
        mutationReasoning: "Input contained assumed facts that may not hold. Refined to include premise validation as part of the analysis.",
      };
    default:
      return { refinedGoal: null, mutationType: null, mutationReasoning: null };
  }
}

export async function runGoalValidation(
  sessionId: number,
  userInput: string
): Promise<GoalValidationOutput> {
  const result = classifyGoal(userInput);

  try {
    await storage.createGoalValidationResult({
      sessionId,
      originalGoal: userInput.slice(0, 5000),
      goalClassification: result.classification,
      issuesDetected: result.issuesDetected,
      refinedGoal: result.refinedGoal,
      mutationType: result.mutationType,
      mutationReasoning: result.mutationReasoning,
    });
  } catch (err) {
    console.error(`[goal-validation] Failed to save goal validation result for session ${sessionId}:`, err);
  }

  try {
    await storage.createAuditLog({
      sessionId,
      action: "goal_validation",
      details: {
        classification: result.classification,
        issuesDetected: result.issuesDetected,
        mutationTriggered: result.mutationTriggered,
        mutationType: result.mutationType,
      },
    });
  } catch (err) {
    console.error(`[goal-validation] Failed to log goal validation for session ${sessionId}:`, err);
  }

  try {
    const telemetry: Record<string, unknown> = {
      goalClassification: result.classification,
      mutationTriggered: result.mutationTriggered,
      mutationType: result.mutationType || null,
      divergenceScore: result.divergenceScore,
      originalGoalPreview: userInput.slice(0, 200),
      refinedGoalPreview: result.refinedGoal?.slice(0, 200) || null,
    };
    await storage.updateSessionAdaptiveIntelligence(sessionId, telemetry);
  } catch (err) {
    console.error(`[goal-validation] Failed to update session telemetry for session ${sessionId}:`, err);
  }

  return result;
}
