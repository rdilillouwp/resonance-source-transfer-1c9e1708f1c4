import { logSessionEvent } from "./audit-logger";

export type PhaseFamily =
  | "decision"
  | "intake"
  | "literal_observation"
  | "symbolic_interpretation"
  | "media_analysis"
  | "content_object"
  | "packaging"
  | "synthesis"
  | "psych"
  | "investigation"
  | "strategy"
  | "meta";

export const PHASE_FAMILY_REGISTRY: Record<string, PhaseFamily> = {
  phase_1: "intake",
  phase_2: "intake",
  phase_3: "decision",
  phase_4: "investigation",
  phase_5: "decision",
  phase_6: "decision",
  phase_7: "literal_observation",
  phase_8: "content_object",
  phase_9: "strategy",
  phase_9b: "investigation",
  phase_10: "content_object",
  phase_11: "content_object",
  phase_12: "symbolic_interpretation",
  phase_13: "media_analysis",
  phase_14: "content_object",
  phase_15: "content_object",
  phase_15b: "symbolic_interpretation",
  phase_16: "symbolic_interpretation",
  phase_17: "packaging",
  phase_18: "packaging",
  phase_19: "packaging",
  phase_20: "packaging",
  phase_21: "packaging",
  phase_22: "packaging",
  phase_23: "synthesis",
  phase_24: "synthesis",
  psych_1: "psych",
  psych_2: "psych",
  psych_3: "psych",
  psych_4: "psych",
  psych_5: "psych",
  psych_6: "psych",
  psych_7: "psych",
  psych_8: "psych",
  psych_9: "psych",
  psych_10: "psych",
};

export const FORBIDDEN_FAMILIES_FOR_DECISION: Set<PhaseFamily> = new Set([
  "literal_observation",
  "symbolic_interpretation",
  "media_analysis",
  "content_object",
]);

export const DECISION_CORE_PHASES = ["phase_1", "phase_2", "phase_3", "phase_5", "phase_6", "phase_23", "phase_24"];

const DECISION_EXPLICIT_PATTERNS: RegExp[] = [
  /\b(should\s+i|what\s+should\s+i\s+do|do\s+i)\b/i,
  /\b(quit|leave|stay|accept|reject|take\s+the\s+(job|offer|deal))\b/i,
  /\b(which\s+(option|path|choice|direction))\b/i,
  /\b(what\s+would\s+you\s+(do|recommend|advise|suggest))\b/i,
  /\b(help\s+me\s+(decide|choose|figure\s+out))\b/i,
  /\b(weighing|torn\s+between|deciding\s+between|can'?t\s+decide)\b/i,
  /\b(make\s+a\s+decision|make\s+this\s+call|make\s+the\s+call)\b/i,
  /\b(what'?s\s+the\s+(right|best|smart)\s+(move|call|decision|choice))\b/i,
  /\b(dilemma|crossroads|fork\s+in\s+the\s+road)\b/i,
  /\b(risk\s+it|worth\s+the\s+risk|too\s+risky)\b/i,
];

const TRADEOFF_PATTERNS: RegExp[] = [
  /\b(tradeoff|trade[\s-]?off)\b/i,
  /\b(on\s+one\s+hand|on\s+the\s+other\s+hand)\b/i,
  /\b(pros?\s+and\s+cons?)\b/i,
  /\b(upside|downside)\b/i,
  /\b(sacrifice|give\s+up|give\s+up\s+.{0,30}\s+for)\b/i,
  /\b(cost\s+of|price\s+of|what\s+i('?d|\s+would)\s+lose)\b/i,
  /\b(vs\.?|versus)\b/i,
  /\b(but\s+(on\s+the\s+other\s+hand|then\s+again|at\s+the\s+same\s+time))\b/i,
];

const CONSEQUENCE_PATTERNS: RegExp[] = [
  /\b(if\s+i\s+(don'?t|do|quit|stay|leave|accept|reject))\b/i,
  /\b(what\s+happens\s+if)\b/i,
  /\b(consequences?|repercussions?|implications?)\b/i,
  /\b(worst\s+case|best\s+case)\b/i,
  /\b(financial\s+(ruin|stability|security|risk))\b/i,
  /\b(family|kids?|children|depend[ae]nts?|mortgage|tuition)\b/i,
  /\b(burn(ing)?\s+out|burnout|mental\s+health|health\s+risk)\b/i,
  /\b(regret|look\s+back|years?\s+from\s+now)\b/i,
  /\b(savings|runway|months?\s+of\s+(money|living))\b/i,
];

const CONTENT_ANALYSIS_COUNTER_PATTERNS: RegExp[] = [
  /\b(analyze\s+this\s+(song|article|text|passage|poem|story|essay|book|movie|film|show|video|image|photo))\b/i,
  /\b(what\s+does\s+this\s+(song|lyric|poem|text|passage|article)\s+(mean|say|convey|express))\b/i,
  /\b(interpret\s+this|interpret\s+the\s+(meaning|lyrics?|symbolism))\b/i,
  /\b(review\s+this|critique\s+this|evaluate\s+this\s+(article|paper|essay|text))\b/i,
  /\b(summarize|summary\s+of|break\s+down\s+this\s+(article|text|paper))\b/i,
  /\b(explain\s+this\s+(concept|theory|idea|term|phrase))\b/i,
];

export interface DecisionClassification {
  isDecision: boolean;
  confidence: "high" | "medium" | "low";
  signals: string[];
  routeAuthoritySource: "pre_route_classifier" | "legacy_routing" | "reroute_from_forbidden_family";
}

export function classifyDecisionInput(input: string): DecisionClassification {
  const signals: string[] = [];

  for (const pattern of CONTENT_ANALYSIS_COUNTER_PATTERNS) {
    if (pattern.test(input)) {
      return {
        isDecision: false,
        confidence: "high",
        signals: ["content_analysis_counter_pattern"],
        routeAuthoritySource: "pre_route_classifier",
      };
    }
  }

  let explicitDecisionRequest = false;
  for (const pattern of DECISION_EXPLICIT_PATTERNS) {
    if (pattern.test(input)) {
      explicitDecisionRequest = true;
      signals.push("explicit_decision_request");
      break;
    }
  }

  let hasTradeoff = false;
  for (const pattern of TRADEOFF_PATTERNS) {
    if (pattern.test(input)) {
      hasTradeoff = true;
      signals.push("tradeoff_signal");
      break;
    }
  }

  let hasConsequence = false;
  for (const pattern of CONSEQUENCE_PATTERNS) {
    if (pattern.test(input)) {
      hasConsequence = true;
      signals.push("consequence_weight");
      break;
    }
  }

  if (explicitDecisionRequest && (hasTradeoff || hasConsequence)) {
    return {
      isDecision: true,
      confidence: "high",
      signals,
      routeAuthoritySource: "pre_route_classifier",
    };
  }

  if (explicitDecisionRequest) {
    return {
      isDecision: true,
      confidence: "medium",
      signals,
      routeAuthoritySource: "pre_route_classifier",
    };
  }

  if (hasTradeoff && hasConsequence) {
    return {
      isDecision: true,
      confidence: "low",
      signals,
      routeAuthoritySource: "pre_route_classifier",
    };
  }

  return {
    isDecision: false,
    confidence: "high",
    signals: signals.length > 0 ? signals : ["no_decision_signals"],
    routeAuthoritySource: "pre_route_classifier",
  };
}

export function getPhaseFamily(phaseId: string): PhaseFamily | null {
  return PHASE_FAMILY_REGISTRY[phaseId] ?? null;
}

export function isForbiddenForDecision(phaseId: string): boolean {
  const family = getPhaseFamily(phaseId);
  if (!family) return false;
  return FORBIDDEN_FAMILIES_FOR_DECISION.has(family);
}

export function enforceDecisionRoute(currentPhaseIds: string[]): {
  enforcedPhaseIds: string[];
  removedPhases: string[];
  addedPhases: string[];
  enforced: boolean;
} {
  const removedPhases: string[] = [];
  const filtered = currentPhaseIds.filter(id => {
    if (isForbiddenForDecision(id)) {
      removedPhases.push(id);
      return false;
    }
    return true;
  });

  const addedPhases: string[] = [];
  for (const required of DECISION_CORE_PHASES) {
    if (!filtered.includes(required)) {
      addedPhases.push(required);
    }
  }

  let enforcedPhaseIds = [...filtered];
  for (const phase of addedPhases) {
    if (!enforcedPhaseIds.includes(phase)) {
      enforcedPhaseIds.push(phase);
    }
  }

  enforcedPhaseIds.sort((a, b) => {
    const numA = parseInt(a.replace(/phase_|psych_/g, "").replace("b", ".5"));
    const numB = parseInt(b.replace(/phase_|psych_/g, "").replace("b", ".5"));
    return numA - numB;
  });

  return {
    enforcedPhaseIds,
    removedPhases,
    addedPhases,
    enforced: removedPhases.length > 0 || addedPhases.length > 0,
  };
}

export interface RouteAuthorityResult {
  classification: DecisionClassification;
  routeEnforced: boolean;
  enforcedPhaseIds: string[] | null;
  removedPhases: string[];
  addedPhases: string[];
  routeAuthoritySource: string;
}

export function applyDecisionRouteAuthority(
  input: string,
  currentPhaseIds: string[],
): RouteAuthorityResult {
  const classification = classifyDecisionInput(input);

  if (!classification.isDecision) {
    return {
      classification,
      routeEnforced: false,
      enforcedPhaseIds: null,
      removedPhases: [],
      addedPhases: [],
      routeAuthoritySource: classification.routeAuthoritySource,
    };
  }

  const enforcement = enforceDecisionRoute(currentPhaseIds);

  return {
    classification,
    routeEnforced: enforcement.enforced,
    enforcedPhaseIds: enforcement.enforcedPhaseIds,
    removedPhases: enforcement.removedPhases,
    addedPhases: enforcement.addedPhases,
    routeAuthoritySource: classification.routeAuthoritySource,
  };
}

export function checkForbiddenPhaseAtRuntime(phaseId: string, isDecisionSession: boolean): {
  forbidden: boolean;
  family: PhaseFamily | null;
  action: "abort" | "allow";
} {
  if (!isDecisionSession) {
    return { forbidden: false, family: getPhaseFamily(phaseId), action: "allow" };
  }

  const family = getPhaseFamily(phaseId);
  if (family && FORBIDDEN_FAMILIES_FOR_DECISION.has(family)) {
    return { forbidden: true, family, action: "abort" };
  }

  return { forbidden: false, family, action: "allow" };
}

export interface CompletionTruthResult {
  valid: boolean;
  reason: string;
  failureCode: string | null;
}

export function validateDecisionCompletionTruth(
  publicDecisionOutput: string | null | undefined,
  isDecisionSession: boolean,
): CompletionTruthResult {
  if (!isDecisionSession) {
    return { valid: true, reason: "Non-decision session — completion truth not enforced", failureCode: null };
  }

  if (!publicDecisionOutput || !publicDecisionOutput.trim()) {
    return {
      valid: false,
      reason: "Decision session completed without publicDecisionOutput",
      failureCode: "DECISION_OUTPUT_MISSING",
    };
  }

  const hasDecisionField = /\b(should|do not|don'?t|quit|stay|leave|accept|reject|keep|wait|go)\b/i.test(publicDecisionOutput);
  const hasPrimaryRisk = /\b(risk|danger|threat|failure|loss|cost)\b/i.test(publicDecisionOutput);

  if (!hasDecisionField) {
    return {
      valid: false,
      reason: "publicDecisionOutput exists but contains no actionable decision language",
      failureCode: "DECISION_OUTPUT_MISSING",
    };
  }

  if (!hasPrimaryRisk) {
    return {
      valid: false,
      reason: "publicDecisionOutput exists but contains no primary_risk content",
      failureCode: "DECISION_OUTPUT_MISSING",
    };
  }

  const placeholderPatterns = [
    /^analysis could not produce/i,
    /^decision could not be verified/i,
    /resubmit your question/i,
  ];
  for (const pattern of placeholderPatterns) {
    if (pattern.test(publicDecisionOutput.trim())) {
      return {
        valid: false,
        reason: "publicDecisionOutput contains placeholder/failsafe text — not a real decision",
        failureCode: "DECISION_OUTPUT_MISSING",
      };
    }
  }

  return { valid: true, reason: "Decision output structurally valid", failureCode: null };
}

export async function logRouteAuthorityEvent(
  sessionId: number,
  result: RouteAuthorityResult,
): Promise<void> {
  await logSessionEvent(sessionId, "decision_route_authority", {
    isDecision: result.classification.isDecision,
    confidence: result.classification.confidence,
    signals: result.classification.signals,
    routeEnforced: result.routeEnforced,
    removedPhases: result.removedPhases,
    addedPhases: result.addedPhases,
    routeAuthoritySource: result.routeAuthoritySource,
  });
}

export async function logRouteAuthorityFailure(
  sessionId: number,
  phaseId: string,
  family: PhaseFamily | null,
): Promise<void> {
  await logSessionEvent(sessionId, "ROUTE_AUTHORITY_FAILURE", {
    forbiddenPhaseId: phaseId,
    forbiddenFamily: family,
    action: "abort_and_reroute",
  });
}
