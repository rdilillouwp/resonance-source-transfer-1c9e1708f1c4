import { logSessionEvent } from "./audit-logger";

export type PhaseFamily =
  | "universal"
  | "decision"
  | "literal_observation"
  | "symbolic_interpretation"
  | "media_analysis"
  | "content_object"
  | "packaging"
  | "psychological";

export const PHASE_FAMILY_REGISTRY: Record<string, PhaseFamily> = {
  phase_1: "universal",
  phase_2: "universal",
  phase_3: "universal",
  phase_4: "universal",
  phase_5: "universal",
  phase_6: "universal",
  phase_7: "literal_observation",
  phase_8: "content_object",
  phase_9: "universal",
  phase_9b: "universal",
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
  phase_23: "decision",
  phase_24: "decision",
  psych_1: "psychological",
  psych_2: "psychological",
  psych_3: "psychological",
  psych_4: "psychological",
  psych_5: "psychological",
  psych_6: "psychological",
  psych_7: "psychological",
  psych_8: "psychological",
  psych_9: "psychological",
  psych_10: "psychological",
};

export function resolvePhaseFamily(phaseId: string, phaseDef?: { phaseFamily?: string }): PhaseFamily | null {
  if (phaseDef?.phaseFamily && isValidPhaseFamily(phaseDef.phaseFamily)) {
    return phaseDef.phaseFamily as PhaseFamily;
  }
  return PHASE_FAMILY_REGISTRY[phaseId] ?? null;
}

function isValidPhaseFamily(f: string): f is PhaseFamily {
  return ["universal","decision","literal_observation","symbolic_interpretation","media_analysis","content_object","packaging","psychological"].includes(f);
}

export const FORBIDDEN_FAMILIES_FOR_DECISION: Set<PhaseFamily> = new Set([
  "literal_observation",
  "symbolic_interpretation",
  "media_analysis",
  "content_object",
  "psychological",
]);

export const ALLOWED_FAMILIES_FOR_DECISION: Set<PhaseFamily> = new Set([
  "universal",
  "decision",
  "packaging",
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
  /\b(burn(ing)?\s+out|burnout|mental\s+health|health\s+risk)\b/i,
  /\b(regret|look\s+back|years?\s+from\s+now)\b/i,
  /\b(savings|runway|months?\s+of\s+(money|living))\b/i,
];

const USER_SITUATION_PATTERNS: RegExp[] = [
  /\b(i\s+have\s+(a\s+)?(family|kids?|children|mortgage|debt|loan|dependents?))\b/i,
  /\b(my\s+(wife|husband|partner|spouse|family|kids?|children))\b/i,
  /\b(i('?m|\s+am)\s+(currently|right\s+now|at\s+a|in\s+a|facing|dealing\s+with|going\s+through))\b/i,
  /\b(my\s+(job|career|position|role|situation|life|relationship|marriage|business))\b/i,
  /\b(i('?ve|\s+have)\s+(been|worked|spent|invested|saved|lost))\b/i,
  /\b(years?\s+of\s+(experience|work|savings|effort))\b/i,
  /\b(my\s+(age|health|income|salary|savings|retirement))\b/i,
  /\b(i\s+(can'?t|cannot|don'?t|won'?t)\s+(afford|risk|handle|manage|survive))\b/i,
];

const CONTENT_ANALYSIS_COUNTER_PATTERNS: RegExp[] = [
  /\b(analyze\s+this\s+(song|article|text|passage|poem|story|essay|book|movie|film|show|video|image|photo))\b/i,
  /\b(what\s+does\s+this\s+(song|lyric|poem|text|passage|article)\s+(mean|say|convey|express))\b/i,
  /\b(interpret\s+this|interpret\s+the\s+(meaning|lyrics?|symbolism))\b/i,
  /\b(review\s+this|critique\s+this|evaluate\s+this\s+(article|paper|essay|text))\b/i,
  /\b(summarize|summary\s+of|break\s+down\s+this\s+(article|text|paper))\b/i,
  /\b(explain\s+this\s+(concept|theory|idea|term|phrase))\b/i,
];

export type RouteAuthoritySource = "pre_route_classifier" | "legacy_routing" | "reroute_from_forbidden_family";

export interface DecisionClassification {
  isDecision: boolean;
  confidence: "high" | "medium" | "low";
  signals: string[];
  routeAuthoritySource: RouteAuthoritySource;
}

export function classifyDecisionInput(input: string): DecisionClassification {
  const signals: string[] = [];

  let hasContentAnalysis = false;
  for (const pattern of CONTENT_ANALYSIS_COUNTER_PATTERNS) {
    if (pattern.test(input)) {
      hasContentAnalysis = true;
      signals.push("content_analysis_counter_pattern");
      break;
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

  let hasUserSituation = false;
  for (const pattern of USER_SITUATION_PATTERNS) {
    if (pattern.test(input)) {
      hasUserSituation = true;
      signals.push("user_situation");
      break;
    }
  }

  const decisionMarkers = [explicitDecisionRequest, hasTradeoff, hasConsequence, hasUserSituation];
  const markerCount = decisionMarkers.filter(Boolean).length;

  if (hasContentAnalysis && markerCount === 0) {
    return { isDecision: false, confidence: "high", signals, routeAuthoritySource: "pre_route_classifier" };
  }

  if (explicitDecisionRequest && markerCount >= 3) {
    return { isDecision: true, confidence: "high", signals, routeAuthoritySource: "pre_route_classifier" };
  }

  if (explicitDecisionRequest && (hasTradeoff || hasConsequence || hasUserSituation)) {
    return { isDecision: true, confidence: "high", signals, routeAuthoritySource: "pre_route_classifier" };
  }

  if (explicitDecisionRequest) {
    if (hasContentAnalysis) {
      return { isDecision: true, confidence: "low", signals, routeAuthoritySource: "pre_route_classifier" };
    }
    return { isDecision: true, confidence: "medium", signals, routeAuthoritySource: "pre_route_classifier" };
  }

  if (markerCount >= 2 && !hasContentAnalysis) {
    return { isDecision: true, confidence: "low", signals, routeAuthoritySource: "pre_route_classifier" };
  }

  if (markerCount >= 1 && !hasContentAnalysis) {
    return { isDecision: false, confidence: "low", signals, routeAuthoritySource: "pre_route_classifier" };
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
  const family = resolvePhaseFamily(phaseId);
  if (!family) return false;
  return FORBIDDEN_FAMILIES_FOR_DECISION.has(family);
}

export function isAllowedForDecision(phaseId: string): boolean {
  const family = resolvePhaseFamily(phaseId);
  if (!family) return false;
  return ALLOWED_FAMILIES_FOR_DECISION.has(family);
}

export function enforceDecisionRoute(currentPhaseIds: string[]): {
  enforcedPhaseIds: string[];
  removedPhases: string[];
  addedPhases: string[];
  enforced: boolean;
  routeProfile: "decision";
  allowedPhaseFamilies: PhaseFamily[];
  outputMode: "decision_certificate";
} {
  const removedPhases: string[] = [];
  const filtered = currentPhaseIds.filter(id => {
    if (!isAllowedForDecision(id)) {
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
    const numA = parseFloat(a.replace(/phase_|psych_/g, "").replace("b", ".5"));
    const numB = parseFloat(b.replace(/phase_|psych_/g, "").replace("b", ".5"));
    return numA - numB;
  });

  return {
    enforcedPhaseIds,
    removedPhases,
    addedPhases,
    enforced: removedPhases.length > 0 || addedPhases.length > 0,
    routeProfile: "decision",
    allowedPhaseFamilies: [...ALLOWED_FAMILIES_FOR_DECISION],
    outputMode: "decision_certificate",
  };
}

export interface RouteAuthorityResult {
  classification: DecisionClassification;
  routeEnforced: boolean;
  enforcedPhaseIds: string[] | null;
  removedPhases: string[];
  addedPhases: string[];
  routeAuthoritySource: RouteAuthoritySource;
  routeProfile: string | null;
  allowedPhaseFamilies: PhaseFamily[] | null;
  outputMode: string | null;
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
      routeAuthoritySource: "legacy_routing",
      routeProfile: null,
      allowedPhaseFamilies: null,
      outputMode: null,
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
    routeProfile: enforcement.routeProfile,
    allowedPhaseFamilies: enforcement.allowedPhaseFamilies,
    outputMode: enforcement.outputMode,
  };
}

export function validateDecisionRouteAuthority(
  phaseIds: string[],
  isDecisionSession: boolean,
): { valid: boolean; errors: string[] } {
  if (!isDecisionSession) return { valid: true, errors: [] };

  const errors: string[] = [];

  for (const phaseId of phaseIds) {
    if (!isAllowedForDecision(phaseId)) {
      const family = resolvePhaseFamily(phaseId);
      errors.push(`Phase ${phaseId} (family=${family}) not in allowed families for decision route`);
    }
  }

  for (const required of DECISION_CORE_PHASES) {
    if (!phaseIds.includes(required)) {
      errors.push(`Required decision phase ${required} missing from route`);
    }
  }

  return { valid: errors.length === 0, errors };
}

export function validateNoForbiddenPhaseFamily(
  phaseId: string,
  isDecisionSession: boolean,
): { valid: boolean; family: PhaseFamily | null; error: string | null } {
  if (!isDecisionSession) {
    return { valid: true, family: resolvePhaseFamily(phaseId), error: null };
  }

  const family = resolvePhaseFamily(phaseId);
  if (!isAllowedForDecision(phaseId)) {
    return {
      valid: false,
      family,
      error: `Phase ${phaseId} (family=${family}) not allowed in decision sessions`,
    };
  }

  return { valid: true, family, error: null };
}

export function validateDecisionOutputPresence(
  publicDecisionOutput: string | null | undefined,
): { valid: boolean; error: string | null } {
  if (!publicDecisionOutput || !publicDecisionOutput.trim()) {
    return { valid: false, error: "publicDecisionOutput is missing or empty" };
  }

  const placeholderPatterns = [
    /^analysis could not produce/i,
    /^decision could not be verified/i,
    /resubmit your question/i,
    /^no decision could be/i,
    /^unable to determine/i,
    /^decision pending/i,
    /^N\/A$/i,
    /^TBD$/i,
  ];
  for (const pattern of placeholderPatterns) {
    if (pattern.test(publicDecisionOutput.trim())) {
      return { valid: false, error: "publicDecisionOutput contains placeholder/failsafe text" };
    }
  }

  return { valid: true, error: null };
}

export interface CompletionTruthResult {
  valid: boolean;
  reason: string;
  failureCode: "DECISION_OUTPUT_MISSING" | null;
}

export function validateCompletionTruth(
  publicDecisionOutput: string | null | undefined,
  isDecisionSession: boolean,
): CompletionTruthResult {
  if (!isDecisionSession) {
    return { valid: true, reason: "Non-decision session — completion truth not enforced", failureCode: null };
  }

  const presenceCheck = validateDecisionOutputPresence(publicDecisionOutput);
  if (!presenceCheck.valid) {
    return {
      valid: false,
      reason: presenceCheck.error || "Decision output missing",
      failureCode: "DECISION_OUTPUT_MISSING",
    };
  }

  const output = publicDecisionOutput!.trim();

  if (output.length < 50) {
    return {
      valid: false,
      reason: "publicDecisionOutput is too short to contain a valid decision certificate",
      failureCode: "DECISION_OUTPUT_MISSING",
    };
  }

  const decisionVerbs = /\b(should|do not|don'?t|quit|stay|leave|accept|reject|keep|wait|go|take|decline|proceed|avoid|pursue|delay|postpone|commit|invest|withdraw|hold|stop|continue|switch|move|resign|negotiate|counter|push|pull|hire|fire|build|sell|buy|rent|start|close|open|recommend|advise)\b/i;
  const riskTerms = /\b(risk|danger|threat|failure|loss|cost|downside|consequence|exposure|vulnerability|liability|hazard|uncertain|caution|warning)\b/i;

  if (!decisionVerbs.test(output)) {
    return {
      valid: false,
      reason: "publicDecisionOutput contains no actionable decision language",
      failureCode: "DECISION_OUTPUT_MISSING",
    };
  }

  if (!riskTerms.test(output)) {
    return {
      valid: false,
      reason: "publicDecisionOutput contains no primary_risk content",
      failureCode: "DECISION_OUTPUT_MISSING",
    };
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
    routeProfile: result.routeProfile,
    allowedPhaseFamilies: result.allowedPhaseFamilies,
    outputMode: result.outputMode,
  });
}

export async function logRouteAuthorityFailure(
  sessionId: number,
  phaseId: string,
  family: PhaseFamily | null,
  source: RouteAuthoritySource = "reroute_from_forbidden_family",
): Promise<void> {
  await logSessionEvent(sessionId, "ROUTE_AUTHORITY_FAILURE", {
    forbiddenPhaseId: phaseId,
    forbiddenFamily: family,
    routeAuthoritySource: source,
    action: "abort_and_reroute",
  });
}
