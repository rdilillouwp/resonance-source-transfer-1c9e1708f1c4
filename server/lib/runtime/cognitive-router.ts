// ═══════════════════════════════════════════════════════════════════════════
// GOVERNOR HELPER — cognitive-router
//
// Task #759: NOT a routing authority. Pure helper called by the Governor
// (execution-governor.ts). Given a GovernorTier and the user input, it
// returns the cognitive intensity profile (bypass / lightweight / standard
// / full) and which cognitive layers are required.
//
// "Router" in the filename refers to cognitive-layer routing, not phase
// routing. Phase routing lives exclusively in the Governor.
//
// FILENAME DEPRECATED — RENAME TARGET: 2026-07-01 (tracked by
// follow-up #815). Will become cognitive-intensity-selector.ts.
// ═══════════════════════════════════════════════════════════════════════════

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

// Task #739: signal-pattern coverage extended so high-stakes/decision/crisis
// prompts route to `standard` tier (which actually produces Layers 3 & 4)
// instead of being downgraded to `lightweight` and then refused at the
// four-layer enforcement gate. The four-layer gate stays strict; we just
// give the cognitive layer enough context to produce all four layers for
// the kinds of questions the protocol exists to answer.
const AMBIGUITY_PATTERNS: RegExp[] = [
  /\b(should\s+i|what\s+should|which\s+(option|path|choice))\b/i,
  /\b(tradeoff|trade[\s-]?off|pros?\s+and\s+cons?)\b/i,
  /\b(torn\s+between|deciding\s+between|can'?t\s+decide)\b/i,
  /\b(multiple|several|different)\s+(perspectives?|viewpoints?|options?|approaches?|interpretations?)\b/i,
  /\b(diagnosis|diagnose|differential|diagnostics?)\b/i,
  /\b(strategy|strategic|predict|forecast)\b/i,
  /\b(compare|contrast|evaluate|assess|weigh)\b/i,
  /\b(ambiguous|unclear|uncertain|complex|complicated|nuanced)\b/i,
  /\b(dilemma|paradox|tension|conflict)\b/i,
  /\b(it depends|on one hand|on the other)\b/i,
  // Direct "what do I do" / next-step framing
  /\b(what\s+do\s+(i|we)|what'?s\s+(the|my|our)\s+(plan|move|next|option|next\s+step))\b/i,
  // Binary decisions: "Do I X or Y", "should we A or B"
  /\b(do\s+(i|we)|should\s+we)\s+\w+\s+or\s+\w+\b/i,
  // Explicit yes/no framing
  /\b(yes\s+or\s+no)\b/i,
  // Counterparty disagreement / opposing positions
  /\b(disagrees?\s+with|conflicting|contradicts?|opposing\s+view|second\s+opinion)\b/i,
  // Solve-this / fix-this / how-do-I requests (action-required)
  /\b(fix\s+(this|it|the)|solve\s+(this|it)|resolve\s+(this|it)|how\s+do\s+(i|we)\s+(fix|solve|handle|recover|respond|deal\s+with))\b/i,
  // Technical system context (these problems are inherently multi-factor)
  /\b(architecture|microservices?|distributed\s+system|service\s+mesh|system\s+design)\b/i,
];

const MULTI_CONSTRAINT_PATTERNS: RegExp[] = [
  /\b(but|however|although|yet|nevertheless|on the other hand)\b/i,
  /\b(if\s+i|if\s+we)\s+(do|don'?t|quit|stay|leave|accept|reject)\b/i,
  /\b(risk|upside|downside|cost|benefit)\b/i,
  /\b(must|should|need\s+to|have\s+to|cannot|must\s+not)\b/i,
  // Recent significant event ("just lost", "just got fired", etc.)
  /\b((just|recently)\s+(lost|got|fired|received|gotten|hired|laid\s+off|let\s+go))\b/i,
  // Time-bounded urgency ("72 hours", "7-day", "in the next 30 days")
  /\b(in\s+the\s+next\s+\d+|within\s+\d+|\d+[-\s]?(hour|hours|day|days|week|weeks|month|months))\b/i,
  // Crisis / emergency language
  /\b(survival|crisis|emergency|urgent|critical|catastroph|disaster)\b/i,
  // Quantified stakes ($amount, percent, multiplier)
  /(\$[\d,]+|\b\d+%|\b\d+x\b)/i,
  // People-affected stakes (employees, family, dependents)
  /\b(employees?|family|kids?|children|dependents?|payroll|livelihood|jobs?\s+(at|on)\s+the\s+line)\b/i,
  // High-stakes business events
  /\b(acquisition|merger|offer\s+(at|of)|negotiat|walk\s+away|term\s+sheet|valuation|funding\s+round)\b/i,
  // System-failure / production-incident state
  /\b(failure|outage|broken|crashed|production\s+issue|incident|cascading|dies\b|stopped\s+working|hung|degraded)\b/i,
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

/**
 * Task #836: ToneCognitiveDeltas remains exported for backward type
 * compatibility, but per architectural review tone signals MUST NOT change
 * the substantive cognitive-reasoning path (tier selection, hypothesis
 * generation, adversarial gating, etc.). Tone effects are confined to:
 *   • packaging-family hint injection (system-prompt suffix on phases 17–24)
 *   • TC5 → forced ADES adversarial gate (handled in phase-controller)
 *   • audit-trail metadata
 *   • phase-weight deltas attached to ai for downstream observability
 * Therefore `toneDeltas`, even when supplied, is intentionally IGNORED here.
 */
export interface ToneCognitiveDeltas {
  factualBoost: number;
  symbolicBoost: number;
}

export function routeCognitiveIntensity(
  governorTier: GovernorTier,
  userInput: string,
  _toneDeltas?: ToneCognitiveDeltas,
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
