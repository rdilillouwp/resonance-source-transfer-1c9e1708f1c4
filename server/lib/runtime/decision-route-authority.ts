import { logSessionEvent } from "./audit-logger";
import { readFileSync } from "fs";
import { join } from "path";

export type PhaseFamily =
  | "decision"
  | "literal_observation"
  | "symbolic_interpretation"
  | "media_analysis"
  | "content_object"
  | "packaging"
  | "psychological";


function loadPhaseRegistryFromProtocol(): Record<string, PhaseFamily> {
  try {
    const phasesPath = join(process.cwd(), "protocol/generated/protocol.phases.json");
    const data = JSON.parse(readFileSync(phasesPath, "utf-8"));
    const registry: Record<string, PhaseFamily> = {};
    for (const phase of data.phases) {
      if (phase.id && phase.phaseFamily && isValidPhaseFamily(phase.phaseFamily)) {
        registry[phase.id] = phase.phaseFamily as PhaseFamily;
      } else if (phase.id) {
        throw new Error(`Phase ${phase.id} is missing a valid phaseFamily field in protocol definition`);
      }
    }
    return registry;
  } catch (err: any) {
    if (err.message?.includes("missing a valid phaseFamily")) throw err;
    console.error("[DECISION-ROUTE-AUTHORITY] Failed to load phase registry from protocol JSON, using static fallback:", err?.message);
    return STATIC_PHASE_FAMILY_FALLBACK;
  }
}

const STATIC_PHASE_FAMILY_FALLBACK: Record<string, PhaseFamily> = {
  phase_1: "decision", phase_2: "decision", phase_3: "decision", phase_4: "decision",
  phase_5: "decision", phase_6: "decision",
  phase_7: "literal_observation", phase_8: "content_object",
  phase_9: "decision", phase_9b: "decision",
  phase_10: "content_object", phase_11: "content_object",
  phase_12: "symbolic_interpretation", phase_13: "media_analysis",
  phase_14: "content_object", phase_15: "content_object",
  phase_15b: "symbolic_interpretation", phase_16: "symbolic_interpretation",
  phase_17: "packaging", phase_18: "packaging", phase_19: "packaging",
  phase_20: "packaging", phase_21: "packaging", phase_22: "packaging",
  phase_23: "decision", phase_24: "decision",
  psych_1: "psychological", psych_2: "psychological", psych_3: "psychological",
  psych_4: "psychological", psych_5: "psychological", psych_6: "psychological",
  psych_7: "psychological", psych_8: "psychological", psych_9: "psychological",
  psych_10: "psychological",
};

export const PHASE_FAMILY_REGISTRY: Record<string, PhaseFamily> = loadPhaseRegistryFromProtocol();

export function resolvePhaseFamily(phaseId: string, phaseDef?: { phaseFamily?: string }): PhaseFamily | null {
  if (phaseDef?.phaseFamily && isValidPhaseFamily(phaseDef.phaseFamily)) {
    return phaseDef.phaseFamily as PhaseFamily;
  }
  return PHASE_FAMILY_REGISTRY[phaseId] ?? null;
}

function isValidPhaseFamily(f: string): f is PhaseFamily {
  return ["decision","literal_observation","symbolic_interpretation","media_analysis","content_object","packaging","psychological"].includes(f);
}

export const FORBIDDEN_FAMILIES_FOR_DECISION: Set<PhaseFamily> = new Set([
  "literal_observation",
  "symbolic_interpretation",
  "media_analysis",
  "content_object",
]);

export const ALLOWED_FAMILIES_FOR_DECISION: Set<PhaseFamily> = new Set([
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

  const nonExplicitMarkerCount = [hasTradeoff, hasConsequence, hasUserSituation].filter(Boolean).length;

  if (explicitDecisionRequest) {
    if (hasContentAnalysis && nonExplicitMarkerCount === 0) {
      return { isDecision: false, confidence: "high", signals: [...signals, "explicit_overridden_by_content"], routeAuthoritySource: "pre_route_classifier" };
    }
    if (nonExplicitMarkerCount >= 3) {
      return { isDecision: true, confidence: "high", signals, routeAuthoritySource: "pre_route_classifier" };
    }
    if (hasTradeoff || hasConsequence) {
      return { isDecision: true, confidence: "high", signals, routeAuthoritySource: "pre_route_classifier" };
    }
    if (hasUserSituation) {
      return { isDecision: true, confidence: "medium", signals, routeAuthoritySource: "pre_route_classifier" };
    }
    if (hasContentAnalysis) {
      return { isDecision: false, confidence: "medium", signals: [...signals, "explicit_with_content_no_markers"], routeAuthoritySource: "pre_route_classifier" };
    }
    return { isDecision: true, confidence: "low", signals, routeAuthoritySource: "pre_route_classifier" };
  }

  return {
    isDecision: false,
    confidence: hasContentAnalysis ? "high" : (nonExplicitMarkerCount === 0 ? "high" : "low"),
    signals: signals.length > 0 ? signals : ["no_decision_signals"],
    routeAuthoritySource: "pre_route_classifier",
  };
}

export function getPhaseFamily(phaseId: string): PhaseFamily | null {
  return PHASE_FAMILY_REGISTRY[phaseId] ?? null;
}

export function isForbiddenForDecision(phaseId: string, phaseDef?: { phaseFamily?: string }): boolean {
  const family = resolvePhaseFamily(phaseId, phaseDef);
  if (!family) return false;
  return FORBIDDEN_FAMILIES_FOR_DECISION.has(family);
}

export function isAllowedForDecision(phaseId: string, phaseDef?: { phaseFamily?: string }): boolean {
  const family = resolvePhaseFamily(phaseId, phaseDef);
  if (!family) return false;
  return ALLOWED_FAMILIES_FOR_DECISION.has(family);
}

export function enforceDecisionRoute(currentPhaseIds: string[], phaseDefs?: Array<{ id: string; phaseFamily?: string }>): {
  enforcedPhaseIds: string[];
  removedPhases: string[];
  addedPhases: string[];
  enforced: boolean;
  routeProfile: "decision";
  allowedPhaseFamilies: PhaseFamily[];
  outputMode: "decision_certificate";
} {
  const phaseDefMap = new Map<string, { phaseFamily?: string }>();
  if (phaseDefs) {
    for (const pd of phaseDefs) {
      phaseDefMap.set(pd.id, pd);
    }
  }

  const removedPhases: string[] = [];
  const filtered = currentPhaseIds.filter(id => {
    if (!isAllowedForDecision(id, phaseDefMap.get(id))) {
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
  phaseDefs?: Array<{ id: string; phaseFamily?: string }>,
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

  const enforcement = enforceDecisionRoute(currentPhaseIds, phaseDefs);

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
  phaseDefs?: Array<{ id: string; phaseFamily?: string }>,
): { valid: boolean; errors: string[] } {
  if (!isDecisionSession) return { valid: true, errors: [] };

  const phaseDefMap = new Map<string, { phaseFamily?: string }>();
  if (phaseDefs) {
    for (const pd of phaseDefs) {
      phaseDefMap.set(pd.id, pd);
    }
  }

  const errors: string[] = [];

  for (const phaseId of phaseIds) {
    const family = resolvePhaseFamily(phaseId, phaseDefMap.get(phaseId));
    if (!family || !ALLOWED_FAMILIES_FOR_DECISION.has(family)) {
      errors.push(`Phase ${phaseId} (family=${family}) not in allowed families [decision, packaging] for decision route`);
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
  phaseDef?: { phaseFamily?: string },
): { valid: boolean; family: PhaseFamily | null; error: string | null } {
  if (!isDecisionSession) {
    return { valid: true, family: resolvePhaseFamily(phaseId, phaseDef), error: null };
  }

  const family = resolvePhaseFamily(phaseId, phaseDef);
  if (!family || !ALLOWED_FAMILIES_FOR_DECISION.has(family)) {
    return {
      valid: false,
      family,
      error: `Phase ${phaseId} (family=${family}) not allowed in decision sessions (allowed: decision, packaging)`,
    };
  }

  return { valid: true, family, error: null };
}

export function validateDecisionOutputPresence(
  publicDecisionOutput: string | null | undefined,
): { valid: boolean; error: string | null; missingFields: string[] } {
  if (!publicDecisionOutput || !publicDecisionOutput.trim()) {
    return { valid: false, error: "publicDecisionOutput is missing or empty", missingFields: ["publicDecisionOutput"] };
  }

  const output = publicDecisionOutput.trim();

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
    if (pattern.test(output)) {
      return { valid: false, error: "publicDecisionOutput contains placeholder/failsafe text", missingFields: ["decision"] };
    }
  }

  const words = output.split(/\s+/);
  if (words.length < 10) {
    return { valid: false, error: "Decision output too short to contain a substantive decision", missingFields: ["decision"] };
  }

  const CANONICAL_SECTIONS: { label: string; patterns: RegExp[] }[] = [
    { label: "DECISION", patterns: [/\bDECISION\s*:/i] },
    { label: "PRIMARY RISK", patterns: [/\bPRIMARY\s+RISK\s*:/i] },
    { label: "WHY", patterns: [/\bWHY\s*:/i] },
    { label: "REVERSAL CONDITION", patterns: [/\bWHAT\s+WOULD\s+MAKE\s+THIS\s+WRONG\s*:/i, /\bREVERSAL\s*:/i, /\bTHRESHOLD\s*:/i] },
    { label: "NEXT ACTION", patterns: [/\bDO\s+THIS\s+(NEXT|NOW)\s*:/i, /\bNEXT\s+ACTION\s*:/i] },
    { label: "CONFIDENCE", patterns: [/\bCONFIDENCE\s*:/i] },
  ];

  const missingCanonical: string[] = [];
  for (const section of CANONICAL_SECTIONS) {
    const found = section.patterns.some(p => p.test(output));
    if (!found) {
      missingCanonical.push(section.label);
    }
  }

  if (missingCanonical.length === 0) {
    const HEDGE_ONLY_PATTERNS = [
      /^(it depends|there are many factors|this is a complex|every situation is different|only you can decide)/i,
      /^(consider all|weigh the pros|think about what)/i,
    ];
    const sentences = output.split(/[.!?]+/).map(s => s.trim()).filter(s => s.length > 5);
    const hedgeCount = sentences.filter(s => HEDGE_ONLY_PATTERNS.some(p => p.test(s))).length;
    if (sentences.length > 0 && hedgeCount / sentences.length > 0.6) {
      return { valid: false, error: "Output is mostly generic hedging without a concrete decision", missingFields: ["decision"] };
    }
    return { valid: true, error: null, missingFields: [] };
  }

  const PROSE_HEURISTICS: { label: string; patterns: RegExp[] }[] = [
    {
      label: "DECISION",
      patterns: [
        /\b(should|must|do not|don['']t|quit|stay|leave|accept|reject|take|avoid|proceed|stop|wait)\b/i,
        /\b(recommend|advise|suggest|choose|decide|go with|opt for)\b/i,
        /\b(the (right|best|smart) (move|call|choice) is)\b/i,
        /\b(you should|I would|the answer is|the call is)\b/i,
      ],
    },
    {
      label: "PRIMARY RISK",
      patterns: [
        /\b(risk|consequence|impact|outcome|tradeoff|trade-off|downside|upside)\b/i,
        /\b(loss|lose|losing|prevent|fail|failure|threat|danger|jeopardize|undermine|compromise|damage|harm|unable|cannot)\b/i,
        /\b(would not|could not|won't be able|wouldn't|can't cover|can't afford)\b/i,
        /\bif\s+.*\s+is\s+violated\b/i,
      ],
    },
    {
      label: "WHY",
      patterns: [
        /\b(because|since|given that|due to|the reason|this is because|as a result)\b/i,
        /,\s*because\b/i,
      ],
    },
    {
      label: "REVERSAL CONDITION",
      patterns: [
        /\bthis\s+changes\s+if\b/i,
        /\b(would\s+(change|reverse|reconsider)|changes?\s+if|reconsider\s+if)\b/i,
      ],
    },
    {
      label: "NEXT ACTION",
      patterns: [
        /\b(next\s+step|first\s+step|start\s+by|begin\s+by|immediately)\b/i,
        /\b(communicate|inform|notify|tell|schedule|contact|reach out|set up|establish|secure|review|evaluate|assess|prepare|update|confirm)\b/i,
        /\b(do this|action|take action|move forward)\b/i,
        /\b(continue|maintain|keep|monitor|stay|remain|hold|wait|decline|accept|negotiate)\b/i,
      ],
    },
    {
      label: "CONFIDENCE",
      patterns: [
        /\bconfidence\s*:/i,
        /\b(high|medium|moderate|low)\s+confidence\b/i,
        /\b(confident|certainty)\b/i,
      ],
    },
  ];

  const proseHeuristicMap = new Map(PROSE_HEURISTICS.map(h => [h.label, h]));
  const failedSections: string[] = [];
  for (const label of missingCanonical) {
    const heuristic = proseHeuristicMap.get(label);
    if (!heuristic || !heuristic.patterns.some(p => p.test(output))) {
      failedSections.push(label);
    }
  }

  if (failedSections.length > 0) {
    return {
      valid: false,
      error: `Output missing required section(s): ${failedSections.join(", ")}`,
      missingFields: failedSections,
    };
  }

  const HEDGE_ONLY_PATTERNS = [
    /^(it depends|there are many factors|this is a complex|every situation is different|only you can decide)/i,
    /^(consider all|weigh the pros|think about what)/i,
  ];
  const sentences = output.split(/[.!?]+/).map(s => s.trim()).filter(s => s.length > 5);
  const hedgeCount = sentences.filter(s => HEDGE_ONLY_PATTERNS.some(p => p.test(s))).length;
  if (sentences.length > 0 && hedgeCount / sentences.length > 0.6) {
    return { valid: false, error: "Output is mostly generic hedging without a concrete decision", missingFields: ["decision"] };
  }

  return { valid: true, error: null, missingFields: [] };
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

export interface SessionDRAResult {
  isDecisionSession: boolean;
  phaseRoute: string[];
  routeProfile: string | null;
  decisionRouteAuth: RouteAuthorityResult;
}

export function applyDecisionRouteAuthorityToSession(
  input: string,
  phaseRoute: string[],
  protocolPhases?: any[],
): SessionDRAResult {
  const decisionRouteAuth = applyDecisionRouteAuthority(input, phaseRoute, protocolPhases);
  const isDecisionSession = decisionRouteAuth.classification.isDecision;
  let finalPhaseRoute = phaseRoute;
  let routeProfile: string | null = null;

  if (isDecisionSession && decisionRouteAuth.enforcedPhaseIds) {
    finalPhaseRoute = decisionRouteAuth.enforcedPhaseIds;
    routeProfile = decisionRouteAuth.routeProfile ?? "decision";
    const validation = validateDecisionRouteAuthority(finalPhaseRoute, true, protocolPhases);
    if (!validation.valid) {
      const reEnforcement = enforceDecisionRoute(finalPhaseRoute, protocolPhases);
      finalPhaseRoute = reEnforcement.enforcedPhaseIds;
    }
  }

  return { isDecisionSession, phaseRoute: finalPhaseRoute, routeProfile, decisionRouteAuth };
}

export function buildDecisionAIMetadata(result: SessionDRAResult): Record<string, unknown> {
  return {
    isDecisionSession: result.isDecisionSession,
    allowedPhaseFamilies: result.decisionRouteAuth.allowedPhaseFamilies,
    outputMode: result.decisionRouteAuth.outputMode,
    decisionRouteAuthority: {
      isDecision: result.decisionRouteAuth.classification.isDecision,
      confidence: result.decisionRouteAuth.classification.confidence,
      signals: result.decisionRouteAuth.classification.signals,
      routeEnforced: result.decisionRouteAuth.routeEnforced,
      routeAuthoritySource: result.decisionRouteAuth.routeAuthoritySource,
      routeProfile: result.decisionRouteAuth.routeProfile,
      removedPhases: result.decisionRouteAuth.removedPhases,
      addedPhases: result.decisionRouteAuth.addedPhases,
    },
  };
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
