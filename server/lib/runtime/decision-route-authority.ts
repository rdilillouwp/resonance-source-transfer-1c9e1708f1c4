// ═══════════════════════════════════════════════════════════════════════════
// GOVERNOR HELPER — decision-route-authority
//
// Task #759: This is NOT a routing authority. The sole routing authority
// is execution-governor.ts. This module is a pure helper that:
//   1. Classifies user input as decision vs. non-decision (regex signals).
//   2. Enforces the decision phase route (filters phases by family,
//      ensures DECISION_CORE_PHASES are present).
//   3. Validates decision-route compliance and locked-output presence.
//
// All call sites must invoke this only through the Governor (see
// execution-governor.governorDetectRoute). The "Authority" suffix in the
// filename is legacy naming retained for backward compatibility; do not
// add new "authority" semantics here.
//
// FILENAME DEPRECATED — RENAME TARGET: 2026-07-01 (tracked by
// follow-up #815). Will become decision-input-classifier.ts.
// ═══════════════════════════════════════════════════════════════════════════

import { logSessionEvent } from "./audit-logger";
import { readFileSync } from "fs";
import { join } from "path";
import { LOCKED_FAILURE_RESPONSE, validateLockedFormat, validatePublicOutputClean, validateFactualClaims } from "./decision-serializers";
// Task #2214 (Slice 2) — additive capability composition. route-families.ts
// imports ONLY `type PhaseFamily` from this module (erased at compile time), so
// importing its runtime helpers here creates NO runtime import cycle.
import {
  computeActiveCapabilitySet,
  CAPABILITY_PHASE_FAMILIES,
  CANONICAL_CAPABILITY_ORDER,
  CANONICAL_PHASE_FAMILY_ORDER,
  deriveActivePhaseFamilies,
  type ActiveCapability,
  type ActiveCapabilitySet,
  type RouteFamilyId,
  type RouteFamilyClassification,
} from "./route-families";
import {
  readCollectivePhasePlan,
  readCollectivePlanSeal,
  verifyCollectivePlanSeal,
} from "./collective-plan-authority";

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
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    if (errMsg.includes("missing a valid phaseFamily")) throw err;
    console.error("[DECISION-ROUTE-AUTHORITY] Failed to load phase registry from protocol JSON, using static fallback:", errMsg);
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
  // The ethics graph uses specialist IDs that are not present in the legacy
  // protocol phase registry. They are decision-family contributors, not an
  // eighth incompatible family.
  if (phaseId.startsWith("ethics_phase_")) return "decision";
  return PHASE_FAMILY_REGISTRY[phaseId] ?? null;
}

function isValidPhaseFamily(f: string): f is PhaseFamily {
  return ["decision","literal_observation","symbolic_interpretation","media_analysis","content_object","packaging","psychological"].includes(f);
}

/**
 * Collective-cognition invariant: a decision route may change emphasis and the
 * final output contract, but it may not forbid an otherwise material reasoning
 * family. The legacy forbidden set remains exported for compatibility and is
 * intentionally empty.
 */
export const FORBIDDEN_FAMILIES_FOR_DECISION: Set<PhaseFamily> = new Set();

export const ALLOWED_FAMILIES_FOR_DECISION: Set<PhaseFamily> = new Set([
  "decision",
  "literal_observation",
  "symbolic_interpretation",
  "media_analysis",
  "content_object",
  "packaging",
  "psychological",
]);

/** Minimum shared spine a decision request must retain even on legacy callers.
 *  Defined in decision-core-phases.ts and re-exported here for backward compatibility. */
import { DECISION_CORE_PHASES } from "./decision-core-phases";
export { DECISION_CORE_PHASES };

// ═══════════════════════════════════════════════════════════════════════════
// CANONICAL PHASE-FAMILY MARKER REGISTRY
//
// Per-family lexical markers used by Task #835 §E.R4 to detect phase-family
// contamination (a phase emitting markers from a foreign family). Lives here
// alongside PhaseFamily / PHASE_FAMILY_REGISTRY so the taxonomy stays in one
// canonical module — referee imports from here rather than redefining locally.
// ═══════════════════════════════════════════════════════════════════════════
export const PHASE_FAMILY_MARKERS: Readonly<Partial<Record<PhaseFamily, readonly string[]>>> = Object.freeze({
  decision: [
    "decide", "decision", "recommendation", "binding", "authoritative", "final answer",
  ],
  literal_observation: [
    "observed", "literal", "as stated", "directly visible", "explicitly", "exact wording",
  ],
  symbolic_interpretation: [
    "symboli", "metaphor", "archetype", "represents", "stands for", "evocative",
  ],
  media_analysis: [
    "frame", "shot", "composition", "lighting", "camera", "edit",
  ],
  content_object: [
    "asset", "deliverable", "artifact", "file format", "container", "package",
  ],
  packaging: [
    "package", "wrap", "presentation layer", "ship", "distribute",
  ],
  psychological: [
    "psyche", "introspect", "feeling", "emotion", "anxiety", "motivation",
  ],
});

const DECISION_EXPLICIT_PATTERNS: RegExp[] = [
  /\b(should\s+i|what\s+should\s+i\s+do|do\s+i)\b/i,
  /\b(quit|leave|stay|accept|reject|take\s+the\s+(job|offer|deal))\b/i,
  /\b(which\s+(option|path|choice|direction))\b/i,
  /\b(what\s+would\s+you\s+(do|recommend|advise|suggest))\b/i,
  /\b(help\s+me\s+(decide|choose|figure\s+out))\b/i,
  /\b(weighing|torn\s+between|deciding\s+between|can'?t\s+decide)\b/i,
  /\b(make\s+a\s+(\w+\s+)?decision|make\s+this\s+call|make\s+the\s+call)\b/i,
  /\b(what'?s\s+the\s+(right|best|smart)\s+(move|call|decision|choice))\b/i,
  /\b(dilemma|crossroads|fork\s+in\s+the\s+road)\b/i,
  /\b(risk\s+it|worth\s+the\s+risk|too\s+risky)\b/i,
  /\b(i\s+need\s+a\s+(clear\s+|definitive\s+|concrete\s+|direct\s+)?decision)\b/i,
  /\b(give\s+me\s+a\s+(clear\s+|definitive\s+|concrete\s+|direct\s+)?decision)\b/i,
  /\b(tell\s+me\s+what\s+to\s+do|what\s+do\s+i\s+do(\s+here)?)\b/i,
  /\b(i\s+want\s+a\s+(clear\s+|direct\s+|definitive\s+)?answer)\b/i,
  /\b(need(s)?\s+to\s+decide|deciding\s+whether|need\s+to\s+make\s+(a\s+)?(call|choice))\b/i,
  /\b(go[\s-]?no[\s-]?go|pull\s+the\s+trigger|commit\s+to|move\s+forward\s+with|proceed\s+with)\b/i,
  /\b(build[\s-]vs[\s-]buy|make[\s-]vs[\s-]buy|build[\s-]or[\s-]buy|in[\s-]?house\s+vs\s+vendor)\b/i,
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

// Task #2214 (Slice 2) — like isAllowedForDecision but checks membership against
// a caller-supplied allowed-family set. When the set === ALLOWED_FAMILIES_FOR_DECISION
// (the default everywhere the composition flag is OFF) this is byte-identical to
// isAllowedForDecision.
function isAllowedForDecisionWith(
  phaseId: string,
  phaseDef: { phaseFamily?: string } | undefined,
  allowed: Set<PhaseFamily>,
): boolean {
  const family = resolvePhaseFamily(phaseId, phaseDef);
  if (!family) return false;
  return allowed.has(family);
}

export interface DecisionRouteEnforcementOptions {
  /**
   * Exact phase membership selected by the collective planner. When present,
   * decision authority may annotate the route but may not add or remove phases.
   */
  authoritativePhaseIds?: readonly string[] | null;
  /** Optional phases deliberately omitted by a materiality decision. */
  intentionallyOmittedPhaseIds?: ReadonlySet<string>;
}

function uniquePhaseIds(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (!value || seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }
  return result;
}

export function enforceDecisionRoute(
  currentPhaseIds: string[],
  phaseDefs?: Array<{ id: string; phaseFamily?: string }>,
  // Task #2214 (Slice 2) — when the composition flag is ON, callers widen the
  // allowed-family set to ALLOWED_FAMILIES_FOR_DECISION ∪ active-capability
  // phase families. Absent (default) → today's {decision, packaging} behavior.
  // DECISION_CORE_PHASES are still force-added and foreign families NOT in the
  // override are still stripped, so decision/ethics protection is preserved.
  allowedFamiliesOverride?: Set<PhaseFamily>,
  options?: DecisionRouteEnforcementOptions,
): {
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

  const allowed = allowedFamiliesOverride ?? ALLOWED_FAMILIES_FOR_DECISION;

  // Collective cognition is additive: decision authority never removes an
  // already-planned phase. When an authoritative collective plan is supplied,
  // it is the complete phase-membership source of truth; DRA may not rebuild it.
  const authoritative = options?.authoritativePhaseIds
    ? uniquePhaseIds(options.authoritativePhaseIds)
    : null;
  const current = uniquePhaseIds(currentPhaseIds);
  const authoritativeSet = new Set(authoritative ?? []);
  const currentSet = new Set(current);
  const removedPhases: string[] = authoritative
    ? current.filter((id) => !authoritativeSet.has(id))
    : [];
  const enforcedPhaseIds = authoritative ? [...authoritative] : [...current];
  const addedPhases: string[] = authoritative
    ? authoritative.filter((id) => !currentSet.has(id))
    : [];
  const canonicalStandardOrder = [
    "phase_1", "phase_2", "phase_3", "phase_4", "phase_5", "phase_6",
    "phase_7", "phase_8", "phase_9", "phase_9b", "phase_10", "phase_11",
    "phase_12", "phase_13", "phase_14", "phase_15", "phase_15b", "phase_16",
    "phase_17", "phase_18", "phase_19", "phase_20", "phase_21", "phase_22",
    "phase_23", "phase_24",
  ];
  const order = new Map(canonicalStandardOrder.map((id, index) => [id, index]));

  if (!authoritative) {
    for (const required of DECISION_CORE_PHASES) {
      if (options?.intentionallyOmittedPhaseIds?.has(required)) continue;
      if (enforcedPhaseIds.includes(required)) continue;
      addedPhases.push(required);
      const requiredOrder = order.get(required) ?? Number.MAX_SAFE_INTEGER;
      const insertionIndex = enforcedPhaseIds.findIndex((id) => {
        const existingOrder = order.get(id);
        return existingOrder !== undefined && existingOrder > requiredOrder;
      });
      if (insertionIndex >= 0) enforcedPhaseIds.splice(insertionIndex, 0, required);
      else enforcedPhaseIds.push(required);
    }
  }

  return {
    enforcedPhaseIds,
    removedPhases,
    addedPhases,
    enforced: removedPhases.length > 0 || addedPhases.length > 0,
    routeProfile: "decision",
    // When no override is supplied, `allowed` === ALLOWED_FAMILIES_FOR_DECISION,
    // so this spread is byte-identical to the previous behavior.
    allowedPhaseFamilies: [...allowed],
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
  // Task #2214 (Slice 2) — threaded straight through to enforceDecisionRoute.
  // Absent (default) → byte-identical {decision, packaging} enforcement.
  allowedFamiliesOverride?: Set<PhaseFamily>,
  options?: DecisionRouteEnforcementOptions,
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

  const enforcement = enforceDecisionRoute(currentPhaseIds, phaseDefs, allowedFamiliesOverride, options);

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
  // Task #2214 (Slice 2) — widened allowed-family set when composition is ON.
  // Absent (default) → today's {decision, packaging} validation, and the error
  // string renders exactly "[decision, packaging]" as before.
  allowedFamiliesOverride?: Set<PhaseFamily>,
  options?: DecisionRouteEnforcementOptions,
): { valid: boolean; errors: string[] } {
  if (!isDecisionSession) return { valid: true, errors: [] };

  const phaseDefMap = new Map<string, { phaseFamily?: string }>();
  if (phaseDefs) {
    for (const pd of phaseDefs) {
      phaseDefMap.set(pd.id, pd);
    }
  }

  const allowed = allowedFamiliesOverride ?? ALLOWED_FAMILIES_FOR_DECISION;
  const errors: string[] = [];

  const authoritative = options?.authoritativePhaseIds
    ? uniquePhaseIds(options.authoritativePhaseIds)
    : null;

  if (authoritative) {
    const rawActual = phaseIds.filter((id) => typeof id === "string" && id.length > 0);
    const actual = uniquePhaseIds(rawActual);
    const duplicates = rawActual.filter((phaseId, index) => rawActual.indexOf(phaseId) !== index);
    if (duplicates.length > 0) {
      errors.push(`Collective route contains duplicate phase IDs: ${[...new Set(duplicates)].join(", ")}`);
    }
    if (actual.length !== authoritative.length) {
      errors.push(`Collective route length ${actual.length} does not match authoritative length ${authoritative.length}`);
    }
    const mismatchIndex = authoritative.findIndex((phaseId, index) => actual[index] !== phaseId);
    if (mismatchIndex >= 0) {
      errors.push(
        `Collective route order mismatch at index ${mismatchIndex}: expected ${authoritative[mismatchIndex]}, got ${actual[mismatchIndex] ?? "<missing>"}`,
      );
    }
  } else {
    for (const phaseId of phaseIds) {
      const family = resolvePhaseFamily(phaseId, phaseDefMap.get(phaseId));
      if (!family || !allowed.has(family)) {
        errors.push(`Phase ${phaseId} (family=${family}) not in allowed families [${[...allowed].join(", ")}] for decision route`);
      }
    }

    for (const required of DECISION_CORE_PHASES) {
      if (options?.intentionallyOmittedPhaseIds?.has(required)) continue;
      if (!phaseIds.includes(required)) {
        errors.push(`Required decision phase ${required} missing from route`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

export function validateNoForbiddenPhaseFamily(
  phaseId: string,
  isDecisionSession: boolean,
  phaseDef?: { phaseFamily?: string },
  sessionRouteFamily?: string,
  // Task #2214 (Slice 2) — widened allowed-family set when composition is ON.
  // Absent (default) → today's {decision, packaging} guard, including the exact
  // "(allowed: decision, packaging)" error string.
  allowedFamiliesOverride?: Set<PhaseFamily>,
): { valid: boolean; family: PhaseFamily | null; error: string | null } {
  if (!isDecisionSession) {
    return { valid: true, family: resolvePhaseFamily(phaseId, phaseDef), error: null };
  }

  // Bug-fix: ethics_phase_* have family "ethics_constraint_capture" which is not in
  // the PhaseFamily union, causing resolvePhaseFamily to return null → forbidden.
  // When the session is explicitly routed as decision_ethics_tradeoff, ethics phases
  // are the CORRECT phases — they must be allowed, not rerouted away.
  if (
    sessionRouteFamily === "decision_ethics_tradeoff" &&
    phaseId.startsWith("ethics_phase_")
  ) {
    return { valid: true, family: resolvePhaseFamily(phaseId, phaseDef), error: null };
  }

  const allowed = allowedFamiliesOverride ?? ALLOWED_FAMILIES_FOR_DECISION;
  const family = resolvePhaseFamily(phaseId, phaseDef);
  if (!family || !allowed.has(family)) {
    return {
      valid: false,
      family,
      error: `Phase ${phaseId} (family=${family}) not allowed in decision sessions (allowed: ${[...allowed].join(", ")})`,
    };
  }

  return { valid: true, family, error: null };
}

export function validateDecisionOutputPresence(
  publicDecisionOutput: string | null | undefined,
  userInput?: string,
): { valid: boolean; error: string | null; missingFields: string[] } {
  if (!publicDecisionOutput || !publicDecisionOutput.trim()) {
    return { valid: false, error: "publicDecisionOutput is missing or empty", missingFields: ["publicDecisionOutput"] };
  }

  const output = publicDecisionOutput.trim();

  if (output === LOCKED_FAILURE_RESPONSE.trim()) {
    return { valid: false, error: "publicDecisionOutput is the locked failure response — no valid decision produced", missingFields: ["decision"] };
  }

  const words = output.split(/\s+/);
  if (words.length < 10) {
    return { valid: false, error: "Decision output too short to contain a substantive decision", missingFields: ["decision"] };
  }

  const formatResult = validateLockedFormat(output);
  if (!formatResult.valid) {
    return {
      valid: false,
      error: `Locked format validation failed: ${formatResult.errors.join("; ")}`,
      missingFields: formatResult.errors.map((e: string) => {
        const sectionMatch = e.match(/Section "([^"]+)"/);
        return sectionMatch ? sectionMatch[1] : "format";
      }),
    };
  }

  const cleanResult = validatePublicOutputClean(output);
  if (!cleanResult.clean) {
    return {
      valid: false,
      error: `Cleanliness validation failed: ${cleanResult.violations.join("; ")}`,
      missingFields: ["cleanliness"],
    };
  }

  const factualResult = validateFactualClaims(output, userInput);
  if (!factualResult.valid) {
    return {
      valid: false,
      error: `Factual claim validation failed: ${factualResult.violations.join("; ")}`,
      missingFields: ["factual_integrity"],
    };
  }

  return { valid: true, error: null, missingFields: [] };
}

export interface CompletionTruthResult {
  valid: boolean;
  reason: string;
  failureCode: "DECISION_OUTPUT_MISSING" | "SERIALIZER_PROVENANCE_MISSING" | null;
}

export function validateCompletionTruth(
  publicDecisionOutput: string | null | undefined,
  isDecisionSession: boolean,
  userInput?: string,
  provenance?: { lockedBuilderUsed?: boolean; serializerPassed?: boolean },
): CompletionTruthResult {
  if (!isDecisionSession) {
    return { valid: true, reason: "Non-decision session — completion truth not enforced", failureCode: null };
  }

  const presenceCheck = validateDecisionOutputPresence(publicDecisionOutput, userInput);
  if (!presenceCheck.valid) {
    return {
      valid: false,
      reason: presenceCheck.error || "Decision output missing",
      failureCode: "DECISION_OUTPUT_MISSING",
    };
  }

  if (!provenance?.serializerPassed) {
    const hasProvenance = provenance && typeof provenance.serializerPassed === "boolean";
    return {
      valid: false,
      reason: hasProvenance
        ? `Strict serializer failed (lockedBuilderUsed=${!!provenance.lockedBuilderUsed}, serializerPassed=false)`
        : `Output provenance verification failed — no provenance metadata found`,
      failureCode: hasProvenance ? "SERIALIZER_PROVENANCE_MISSING" : "DECISION_OUTPUT_MISSING",
    };
  }

  return { valid: true, reason: "Decision output structurally valid with verified provenance", failureCode: null };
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
  options?: DecisionRouteEnforcementOptions,
): SessionDRAResult {
  const decisionRouteAuth = applyDecisionRouteAuthority(input, phaseRoute, protocolPhases, undefined, options);
  const isDecisionSession = decisionRouteAuth.classification.isDecision;
  let finalPhaseRoute = phaseRoute;
  let routeProfile: string | null = null;

  if (isDecisionSession && decisionRouteAuth.enforcedPhaseIds) {
    finalPhaseRoute = decisionRouteAuth.enforcedPhaseIds;
    routeProfile = decisionRouteAuth.routeProfile ?? "decision";
    const validation = validateDecisionRouteAuthority(finalPhaseRoute, true, protocolPhases, undefined, options);
    if (!validation.valid) {
      const reEnforcement = enforceDecisionRoute(finalPhaseRoute, protocolPhases, undefined, options);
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

// ═══════════════════════════════════════════════════════════════════════════
// ADDITIVE CAPABILITY COMPOSITION — Task #2214 (Slice 2)
//
// Capping + allowed-family derivation for the active-capability set. The raw
// computeActiveCapabilitySet (route-families.ts, Slice 1) can return up to all
// five families; Slice 2 caps the ACTIVE set to the primary plus the two
// highest-scoring non-primary capabilities so a session never fans out past a
// bounded, auditable set. These helpers are pure and deterministic, and they
// have NO consumers unless featureFlags.additiveCapabilityCompositionV1 is ON
// (every call site is flag-gated), so they change no behavior on their own.
// ═══════════════════════════════════════════════════════════════════════════

/** Maximum capabilities that may be simultaneously active: primary + top-2 non-primary. */
export const MAX_ACTIVE_CAPABILITIES = 3;

/**
 * Computes the active-capability set, then caps it to MAX_ACTIVE_CAPABILITIES
 * (primary + the highest-scoring non-primary capabilities) and re-derives the
 * downstream projections (activeRouteFamilies / activePhaseFamilies /
 * isComposite / rationale) from the capped membership.
 *
 * Determinism: computeActiveCapabilitySet returns capabilities in
 * CANONICAL_CAPABILITY_ORDER; the non-primary sort below is a STABLE descending
 * sort by score, so ties resolve in canonical order. activePhaseFamilies is
 * re-projected in CANONICAL_PHASE_FAMILY_ORDER. Identical input → identical set.
 */
export function computeCappedActiveCapabilitySet(
  input: string,
  analysisType?: { categoryId?: string; typeId?: string } | null,
  primaryClassification?: RouteFamilyClassification | null,
): ActiveCapabilitySet {
  const raw = computeActiveCapabilitySet(input, analysisType ?? undefined, primaryClassification ?? undefined);
  const primary = raw.capabilities.find((capability) => capability.isPrimary);
  if (!primary) {
    throw new Error("active capability set is missing its primary capability");
  }
  const canonicalIndex = new Map(
    CANONICAL_CAPABILITY_ORDER.map((family, index) => [family, index]),
  );
  const retainedSecondaries = raw.capabilities
    .filter((capability) => !capability.isPrimary)
    .sort((a, b) =>
      b.score - a.score ||
      (canonicalIndex.get(a.routeFamily)! - canonicalIndex.get(b.routeFamily)!),
    )
    .slice(0, MAX_ACTIVE_CAPABILITIES - 1);
  const retained = [primary, ...retainedSecondaries].sort(
    (a, b) => canonicalIndex.get(a.routeFamily)! - canonicalIndex.get(b.routeFamily)!,
  );
  const activeRouteFamilies = retained.map((capability) => capability.routeFamily);
  const activePhaseFamilies = deriveActivePhaseFamilies(activeRouteFamilies);
  const omitted = raw.capabilities
    .filter((capability) => !retained.some((entry) => entry.routeFamily === capability.routeFamily))
    .map((capability) => capability.routeFamily);
  const isComposite = activeRouteFamilies.length > 1;
  return {
    primary: primary.routeFamily,
    capabilities: retained,
    activeRouteFamilies,
    activePhaseFamilies,
    isComposite,
    rationale: isComposite
      ? `active capabilities [${activeRouteFamilies.join(", ")}] (primary=${primary.routeFamily}); omitted=[${omitted.join(", ")}]; phase families [${activePhaseFamilies.join(", ")}]`
      : `single capability ${primary.routeFamily}; omitted=[${omitted.join(", ")}]; phase families [${activePhaseFamilies.join(", ")}]`,
  };
}

/**
 * Task #2214 (Slice 2): execution-side view of the persisted active-capability
 * set. routes.ts persists both the active capability set and the exact collective phase plan. The runtime pruning, coverage,
 * and graceful-degradation gates need a narrowed, typed projection of it.
 */
export interface ActiveCompositionView {
  /** Primary route family the session was classified into. */
  primary: RouteFamilyId;
  /** Union of every active capability's phase families (primary + secondaries). */
  activePhaseFamilies: Set<PhaseFamily>;
  /** Phase families belonging to the PRIMARY capability only. */
  primaryPhaseFamilies: Set<PhaseFamily>;
  /** True when more than one route-family capability is active. */
  isComposite: boolean;
  activeRouteFamilies: readonly RouteFamilyId[];
  compositionBinding: {
    version: "active-capability-projection-v1";
    planId: string;
    phaseIdsSha256: string;
    routeExecutionGeneration: number;
  };
}

export type ActiveCompositionInvalidCode =
  | "ACTIVE_CAPABILITY_SET_INVALID"
  | "ACTIVE_CAPABILITY_PLAN_INCONSISTENT"
  | "ACTIVE_CAPABILITY_BINDING_INVALID";

export type ActiveCompositionReadResult =
  | { kind: "absent" }
  | { kind: "valid"; view: ActiveCompositionView }
  | { kind: "invalid"; code: ActiveCompositionInvalidCode; detail: string };

const isRouteFamilyId = (value: unknown): value is RouteFamilyId =>
  typeof value === "string" &&
  Object.prototype.hasOwnProperty.call(CAPABILITY_PHASE_FAMILIES, value);

function equalOrdered<T>(left: readonly T[], right: readonly T[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

/**
 * Validates persisted additive-composition metadata only. Collective plan data
 * proves the binding; it never contributes a capability or phase family.
 */
export function validateActiveCapabilityProjection(
  ai: Record<string, unknown> | null | undefined,
  routeExecutionGeneration = 0,
): ActiveCompositionReadResult {
  if (!ai) return { kind: "absent" };
  const raw = ai.activeCapabilitySet;
  const hasSet = raw !== null && raw !== undefined;
  const rawRecord = hasSet && typeof raw === "object" && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : null;
  const hasBindingOutsideSet = ai.activeCapabilityBinding !== null && ai.activeCapabilityBinding !== undefined;
  if (!hasSet && !hasBindingOutsideSet) return { kind: "absent" };
  if (!rawRecord) {
    return { kind: "invalid", code: "ACTIVE_CAPABILITY_SET_INVALID", detail: "active capability set is malformed" };
  }

  const binding = rawRecord.compositionBinding;
  if (!binding || typeof binding !== "object" || Array.isArray(binding)) {
    return { kind: "invalid", code: "ACTIVE_CAPABILITY_BINDING_INVALID", detail: "composition binding is missing" };
  }
  const b = binding as Record<string, unknown>;
  if (
    b.version !== "active-capability-projection-v1" ||
    typeof b.planId !== "string" ||
    typeof b.phaseIdsSha256 !== "string" ||
    typeof b.routeExecutionGeneration !== "number"
  ) {
    return { kind: "invalid", code: "ACTIVE_CAPABILITY_BINDING_INVALID", detail: "composition binding has an invalid shape" };
  }

  const plan = readCollectivePhasePlan(ai);
  const seal = readCollectivePlanSeal(ai);
  const sealVerification = verifyCollectivePlanSeal(plan, seal);
  if (
    !sealVerification.valid ||
    typeof ai.collectivePlanId !== "string" ||
    ai.collectivePlanId !== b.planId ||
    !seal ||
    b.planId !== seal.planId ||
    b.phaseIdsSha256 !== seal.phaseIdsSha256 ||
    b.routeExecutionGeneration !== routeExecutionGeneration
  ) {
    return { kind: "invalid", code: "ACTIVE_CAPABILITY_BINDING_INVALID", detail: "composition binding does not match the sealed plan or execution generation" };
  }

  const primary = rawRecord.primary;
  const capabilitiesRaw = rawRecord.capabilities;
  const routesRaw = rawRecord.activeRouteFamilies;
  const phaseFamiliesRaw = rawRecord.activePhaseFamilies;
  if (
    !isRouteFamilyId(primary) ||
    !Array.isArray(capabilitiesRaw) ||
    !Array.isArray(routesRaw) ||
    !Array.isArray(phaseFamiliesRaw) ||
    typeof rawRecord.isComposite !== "boolean"
  ) {
    return { kind: "invalid", code: "ACTIVE_CAPABILITY_SET_INVALID", detail: "active capability projection is incomplete" };
  }
  const capabilities = capabilitiesRaw.map((value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null,
  );
  if (capabilities.some((value) => !value || !isRouteFamilyId(value.routeFamily) || typeof value.isPrimary !== "boolean")) {
    return { kind: "invalid", code: "ACTIVE_CAPABILITY_SET_INVALID", detail: "capabilities contain an invalid entry" };
  }
  const capabilityRoutes = capabilities.map((capability) => capability!.routeFamily as RouteFamilyId);
  const canonicalRoutes = CANONICAL_CAPABILITY_ORDER.filter((family) => capabilityRoutes.includes(family));
  const declaredRoutes = routesRaw as unknown[];
  if (
    capabilityRoutes.length === 0 ||
    new Set(capabilityRoutes).size !== capabilityRoutes.length ||
    !equalOrdered(capabilityRoutes, canonicalRoutes) ||
    !declaredRoutes.every(isRouteFamilyId) ||
    new Set(declaredRoutes).size !== declaredRoutes.length ||
    !equalOrdered(declaredRoutes as RouteFamilyId[], capabilityRoutes) ||
    capabilities.filter((capability) => capability!.isPrimary === true).length !== 1 ||
    !capabilities.some((capability) => capability!.routeFamily === primary && capability!.isPrimary === true)
  ) {
    return { kind: "invalid", code: "ACTIVE_CAPABILITY_SET_INVALID", detail: "capability membership or primary marker is inconsistent" };
  }
  const expectedPhaseFamilies = deriveActivePhaseFamilies(capabilityRoutes);
  if (
    !phaseFamiliesRaw.every((value) => typeof value === "string" && isValidPhaseFamily(value)) ||
    new Set(phaseFamiliesRaw).size !== phaseFamiliesRaw.length ||
    !equalOrdered(phaseFamiliesRaw as PhaseFamily[], expectedPhaseFamilies) ||
    rawRecord.isComposite !== (capabilityRoutes.length > 1)
  ) {
    return { kind: "invalid", code: "ACTIVE_CAPABILITY_SET_INVALID", detail: "phase-family projection is inconsistent" };
  }
  return {
    kind: "valid",
    view: {
      primary,
      activeRouteFamilies: capabilityRoutes,
      activePhaseFamilies: new Set(expectedPhaseFamilies),
      primaryPhaseFamilies: new Set(CAPABILITY_PHASE_FAMILIES[primary]),
      isComposite: capabilityRoutes.length > 1,
      compositionBinding: b as ActiveCompositionView["compositionBinding"],
    },
  };
}

/**
 * Narrow the persisted `adaptiveIntelligence.activeCapabilitySet` into an
 * {@link ActiveCompositionView}. Returns `null` when neither a usable active set nor collective plan is present (malformed value or unknown primary family) so every caller can fall back to today's single-family behavior.
 * PURE — no I/O, no mutation. Unknown phase-family strings are silently dropped.
 */
export function readActiveCompositionView(
  ai: Record<string, unknown> | null | undefined,
  routeExecutionGeneration = 0,
): ActiveCompositionReadResult {
  return validateActiveCapabilityProjection(ai, routeExecutionGeneration);
}

// current reconciliation 1
// current reconciliation 2
// current reconciliation 3
// current reconciliation 4
// current reconciliation 5
// current reconciliation 6
