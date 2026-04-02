import type { GovernorTier } from "./execution-governor";

export type CognitiveTier = "bypass" | "lightweight" | "standard" | "full";

export interface CognitiveRouterResult {
  cognitiveTier: CognitiveTier;
  requiresProblemModel: boolean;
  requiresHypotheses: boolean;
  requiresAdversarialChallenge: boolean;
  requiresUncertaintyMap: boolean;
  maxHypotheses: number;
  reason: string;
}

const AMBIGUITY_PATTERNS: RegExp[] = [
  /\b(should\s+i|what\s+should|which\s+(option|path|choice))\b/i,
  /\b(tradeoff|trade[\s-]?off|pros?\s+and\s+cons?)\b/i,
  /\b(torn\s+between|deciding\s+between|can'?t\s+decide)\b/i,
  /\b(multiple|several|different)\s+(perspectives?|viewpoints?|options?|approaches?|interpretations?)\b/i,
  /\b(diagnosis|diagnose|differential)\b/i,
  /\b(strategy|strategic|predict|forecast)\b/i,
  /\b(compare|contrast|evaluate|assess|weigh)\b/i,
  /\b(ambiguous|unclear|uncertain|complex|complicated|nuanced)\b/i,
  /\b(dilemma|paradox|tension|conflict)\b/i,
  /\b(it depends|on one hand|on the other)\b/i,
];

const MULTI_CONSTRAINT_PATTERNS: RegExp[] = [
  /\b(but|however|although|yet|nevertheless|on the other hand)\b/i,
  /\b(if\s+i|if\s+we)\s+(do|don'?t|quit|stay|leave|accept|reject)\b/i,
  /\b(risk|upside|downside|cost|benefit)\b/i,
  /\b(must|should|need\s+to|have\s+to|cannot|must\s+not)\b/i,
];

function countAmbiguitySignals(input: string): number {
  let count = 0;
  for (const pattern of AMBIGUITY_PATTERNS) {
    if (pattern.test(input)) count++;
  }
  return count;
}

function countConstraintSignals(input: string): number {
  let count = 0;
  for (const pattern of MULTI_CONSTRAINT_PATTERNS) {
    if (pattern.test(input)) count++;
  }
  return count;
}

export function routeCognitiveIntensity(
  governorTier: GovernorTier,
  userInput: string,
): CognitiveRouterResult {
  const wordCount = userInput.trim().split(/\s+/).filter(Boolean).length;
  const ambiguitySignals = countAmbiguitySignals(userInput);
  const constraintSignals = countConstraintSignals(userInput);
  const sentenceCount = userInput.split(/[.!?]+/).filter(s => s.trim().length > 10).length;

  if (governorTier === "LOW") {
    if (ambiguitySignals >= 3 && constraintSignals >= 2) {
      return {
        cognitiveTier: "lightweight",
        requiresProblemModel: true,
        requiresHypotheses: false,
        requiresAdversarialChallenge: false,
        requiresUncertaintyMap: false,
        maxHypotheses: 0,
        reason: `LOW tier but high ambiguity (${ambiguitySignals} signals, ${constraintSignals} constraints) — elevated to lightweight cognitive processing`,
      };
    }
    return {
      cognitiveTier: "bypass",
      requiresProblemModel: false,
      requiresHypotheses: false,
      requiresAdversarialChallenge: false,
      requiresUncertaintyMap: false,
      maxHypotheses: 0,
      reason: `LOW tier with insufficient ambiguity (${ambiguitySignals} signals) — cognitive layer bypassed`,
    };
  }

  if (governorTier === "MEDIUM") {
    if (ambiguitySignals >= 2 || constraintSignals >= 3 || (wordCount > 60 && sentenceCount >= 3)) {
      return {
        cognitiveTier: "standard",
        requiresProblemModel: true,
        requiresHypotheses: true,
        requiresAdversarialChallenge: true,
        requiresUncertaintyMap: true,
        maxHypotheses: 3,
        reason: `MEDIUM tier with sufficient complexity signals (ambiguity=${ambiguitySignals}, constraints=${constraintSignals}, words=${wordCount}) — standard cognitive processing`,
      };
    }
    return {
      cognitiveTier: "lightweight",
      requiresProblemModel: true,
      requiresHypotheses: false,
      requiresAdversarialChallenge: false,
      requiresUncertaintyMap: true,
      maxHypotheses: 0,
      reason: `MEDIUM tier with low complexity signals — lightweight cognitive processing (problem model + uncertainty map only)`,
    };
  }

  return {
    cognitiveTier: "full",
    requiresProblemModel: true,
    requiresHypotheses: true,
    requiresAdversarialChallenge: true,
    requiresUncertaintyMap: true,
    maxHypotheses: 4,
    reason: `HIGH tier — full cognitive processing with up to 4 hypotheses, adversarial challenge, and uncertainty map`,
  };
}

export function shouldBypassCognitiveLayer(
  governorTier: GovernorTier,
  isInevitableDecision: boolean,
  userInput: string,
): { bypass: boolean; reason: string } {
  if (isInevitableDecision) {
    if (governorTier === "MEDIUM" || governorTier === "HIGH") {
      return {
        bypass: false,
        reason: `Inevitable decision mode active but ${governorTier} tier requires cognitive processing — bypass denied for qualifying tier`,
      };
    }
    const ambiguitySignals = countAmbiguitySignals(userInput);
    if (ambiguitySignals >= 3) {
      return {
        bypass: false,
        reason: `Inevitable decision mode active but ambiguity materially present (${ambiguitySignals} signals) — cognitive layer required`,
      };
    }
    return {
      bypass: true,
      reason: "Inevitable decision mode active with low ambiguity on LOW tier — cognitive layer bypassed (decision structurally determined)",
    };
  }

  const routing = routeCognitiveIntensity(governorTier, userInput);
  return {
    bypass: routing.cognitiveTier === "bypass",
    reason: routing.reason,
  };
}
