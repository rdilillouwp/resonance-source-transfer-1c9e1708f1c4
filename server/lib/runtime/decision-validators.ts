import type { DecisionState, UserInstructionFlags } from "./decision-state";
import { mapConfidenceScore, confidenceLabelToScore, REQUIRED_OUTPUT_FIELDS } from "./decision-state";
import type { StrictSerializationResult } from "./decision-serializers";
import { validateLockedFormat, validatePublicOutputClean, validateFactualClaims, LOCKED_FAILURE_RESPONSE } from "./decision-serializers";
import { INEVITABILITY_FORBIDDEN_FAMILIES, DECISION_OVERRIDE_MINIMAL_ROUTE, DECISION_OVERRIDE_ALLOWED_FAMILIES, DECISION_OVERRIDE_ROUTE_PROFILE, DECISION_OVERRIDE_MAX_PHASES } from "./inevitability-evaluator";
import type { PhaseFamily } from "./decision-route-authority";
import { PHASE_FAMILY_REGISTRY } from "./decision-route-authority";
import { getMinimumCandidateCount, shouldDowngradeMissingAffectedSystem, createInactiveMode, type InevitableDecisionModeState } from "./inevitable-decision-mode";

export interface InevitabilityValidationContext {
  inevitabilityGateRan: boolean;
  decisionInevitable: boolean;
  inevitabilityReason: string | null;
  ambiguityReason: string | null;
  executedPhaseFamilies: PhaseFamily[];
  executedPhaseIds: string[];
  directDecisionPathUsed: boolean;
  isDecisionSession: boolean;
  executionOverrideApplied?: boolean;
  originalRouteDiscarded?: boolean;
  originalRoute?: string[];
  injectedRoute?: string[];
  routeProfile?: string | null;
}

function createActiveModeFromContext(ctx: InevitabilityValidationContext): InevitableDecisionModeState {
  return {
    active: ctx.decisionInevitable,
    activatedAt: ctx.decisionInevitable ? Date.now() : null,
    inevitabilityReason: ctx.inevitabilityReason,
    ambiguityReason: ctx.ambiguityReason,
    criteria: null,
    executionOverrideApplied: ctx.executionOverrideApplied === true,
    originalRouteDiscarded: ctx.originalRouteDiscarded === true,
    routeProfile: ctx.routeProfile ?? null,
    forbiddenFamilies: [...INEVITABILITY_FORBIDDEN_FAMILIES],
    allowedFamilies: [...DECISION_OVERRIDE_ALLOWED_FAMILIES],
    minimalRoute: DECISION_OVERRIDE_MINIMAL_ROUTE,
    maxPhases: DECISION_OVERRIDE_MAX_PHASES,
  };
}

export function buildInevitabilityContextFromAI(
  adaptiveIntelligence: Record<string, any> | null | undefined,
  executedPhaseIds: string[],
  isDecisionSession: boolean,
): InevitabilityValidationContext {
  const ai = adaptiveIntelligence || {};
  const uniqueExecutedPhaseIds = [...new Set(executedPhaseIds)];
  const executedFamilies: PhaseFamily[] = uniqueExecutedPhaseIds
    .map(id => PHASE_FAMILY_REGISTRY[id])
    .filter((f): f is PhaseFamily => f != null);

  return {
    inevitabilityGateRan: ai.inevitabilityGateRan === true,
    decisionInevitable: ai.decisionInevitable === true,
    inevitabilityReason: ai.inevitabilityReason ?? null,
    ambiguityReason: ai.ambiguityReason ?? null,
    executedPhaseFamilies: executedFamilies,
    executedPhaseIds: uniqueExecutedPhaseIds,
    directDecisionPathUsed: ai.directDecisionPathUsed === true,
    isDecisionSession,
    executionOverrideApplied: ai.executionOverrideApplied === true,
    originalRouteDiscarded: ai.originalRouteDiscarded === true,
    originalRoute: Array.isArray(ai.originalRouteBeforeOverride) ? ai.originalRouteBeforeOverride : undefined,
    injectedRoute: Array.isArray(ai.injectedRoute) ? ai.injectedRoute : undefined,
    routeProfile: ai.overrideRouteProfile ?? null,
  };
}

export interface DecisionValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

function countSentencesInParagraph(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  // Split on sentence-ending punctuation followed by whitespace or end of string
  const parts = trimmed.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 0);
  return parts.length;
}

const PRIVATE_LEAK_PATTERNS = [
  /phase\s*\d+[a-z]?\b/gi,
  /\bvalidat(ion|or)\s+(repaired|fixed|corrected|triggered|failed)/gi,
  /\btargeted\s+repair\b/gi,
  /\bretry\s+(attempt|chain|loop|count)\b/gi,
  /\bsymbolic\s+parsing\b/gi,
  /\boutput\s+correction\s+layer\b/gi,
  /\baffiliate\s+prompt/gi,
  /\binternal\s+analysis\b/gi,
  /\brepair\s+(log|entry|instruction)\b/gi,
  /\bphase\s+executor\b/gi,
  /\bconstraint\s+dominance\s+lock\b/gi,
  /\bscan\s+layer\b/gi,
  /\bsharpen\s+layer\b/gi,
  /\bmaster\s*index\b/gi,
  /\bquarantined?\s*material\b/gi,
  /\bthread\s*(closure|completion)\b/gi,
  /\bmodality\s+check\b/gi,
  /\benforcement\s+(reference|section|log)\b/gi,
  /\bsuppression\s+(log|section)\b/gi,
  /\bcorrection\s+log\b/gi,
  /\bstep\s+closure\b/gi,
  /\bsession\s+closure\s+readiness\b/gi,
  /\bmisalignment\s+check\b/gi,
  /\bprivate\s*output\b/gi,
  /\bstate\s*delta\b/gi,
  /\bdecision\s*state\s*machine\b/gi,
  /\bhidden\s+cognition\b/gi,
  /\boverride\s+audit\s+trail\b/gi,
  /\bauthority\s+tier\b/gi,
];

const PHASE_NAME_PATTERNS = [
  /\bphase\s+\d+/gi,
  /\bphase_\d+/gi,
  /\bvalidation\s+repaired\b/gi,
  /\btargeted\s+repair\b/gi,
  /\bretry\b/gi,
  /\bsymbolic\s+parsing\b/gi,
  /\boutput\s+correction\s+layer\b/gi,
  /\baffiliate\s+prompts?\b/gi,
  /\binternal\s+analysis\b/gi,
];

export function validateNoPrivateLeakage(
  publicOutput: string,
  privateArtifacts: string[]
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  for (const pattern of PRIVATE_LEAK_PATTERNS) {
    pattern.lastIndex = 0;
    const match = pattern.exec(publicOutput);
    if (match) {
      errors.push(`Private leak detected: "${match[0]}" matches pattern ${pattern.source}`);
    }
  }

  for (const artifact of privateArtifacts) {
    if (artifact.length < 20) continue;
    const phrases = artifact.match(/[^.!?\n]{20,80}/g) || [];
    for (const phrase of phrases.slice(0, 10)) {
      const cleaned = phrase.trim().toLowerCase();
      if (cleaned.length > 20 && publicOutput.toLowerCase().includes(cleaned)) {
        errors.push(`Private phrase leaked into public output: "${cleaned.slice(0, 50)}..."`);
        break;
      }
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

const FORBIDDEN_ADMIN_FIELDS = [
  "privateOutput", "rawPhaseOutput", "repairLog", "validatorResults", "phaseOutputs",
  "selectionTrace", "candidateConstraints", "discardedConstraints", "eliminationRounds",
  "winningCriterion", "regenerationAttempts", "collapseRisk", "stabilityResult",
  "routeAuthoritySource", "auditLogger", "overrideAuditTrail", "decisionStateAudit",
  "adminAuditData", "fullSynthesizedOutput", "selfCorrectionDetails", "hardlockDiagnostics",
  "auditTrail", "scoringDetails", "constraintSelection", "decisionState",
];

function scanObjectRecursive(obj: unknown, path: string, errors: string[], _seen = new WeakSet()): void {
  if (obj === null || obj === undefined || typeof obj !== "object") return;

  // Circular reference guard: prevent RangeError stack overflow (DoS) on
  // objects with cycles. Skip the node; cycles are not a valid admin-field.
  if (_seen.has(obj as object)) return;
  _seen.add(obj as object);

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      scanObjectRecursive(obj[i], `${path}[${i}]`, errors, _seen);
    }
    return;
  }

  const record = obj as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    const fullPath = path ? `${path}.${key}` : key;
    if (FORBIDDEN_ADMIN_FIELDS.includes(key)) {
      errors.push(`Public serializer received forbidden admin field: ${fullPath}`);
    }
    scanObjectRecursive(record[key], fullPath, errors, _seen);
  }
}

export function validatePublicSerializerBoundary(
  input: unknown
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (input === null || input === undefined) {
    errors.push("Public serializer received null/undefined input");
    return { valid: false, errors, warnings };
  }

  if (typeof input === "string") {
    const trimmed = input.trimStart();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      for (const field of FORBIDDEN_ADMIN_FIELDS) {
        const pattern = new RegExp(`"${field}"\\s*:`);
        if (pattern.test(input)) {
          errors.push(`Public serializer output contains forbidden admin field pattern: "${field}"`);
        }
      }
    }
  } else {
    scanObjectRecursive(input, "", errors);
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateDecisionStateCompleteness(
  decisionState: DecisionState
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!decisionState.finalDecision) {
    errors.push("Missing required field: finalDecision");
  }
  if (!decisionState.primaryRisk) {
    errors.push("Missing required field: primaryRisk");
  }
  if (!decisionState.dominantConstraint && decisionState.activeConstraints.length === 0) {
    warnings.push("No dominant constraint or active constraints set");
  }
  if (!decisionState.execution.doThisNow && !decisionState.execution.doThisNext && decisionState.execution.criticalActions.length === 0) {
    warnings.push("No next step defined (doThisNow, doThisNext, or criticalActions)");
  }
  if (!decisionState.stability.reversalThreshold && !decisionState.pressure.criticalFailureMode) {
    warnings.push("No reversal condition or critical failure mode defined");
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateAuthorityRespect(
  stateTransitions: Array<{ sourcePhase: string; field: string; rejected: boolean; reason?: string }>
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  for (const transition of stateTransitions) {
    if (transition.rejected) {
      warnings.push(`Blocked: ${transition.reason || `${transition.sourcePhase} attempted to modify ${transition.field}`}`);
    }
  }

  return { valid: true, errors, warnings };
}

export function validateUserInstructionCompliance(
  publicOutput: string,
  flags: UserInstructionFlags
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (flags.noOptions) {
    const optionPatterns = [
      /\boption\s+(a|b|c|1|2|3)\b/gi,
      /\balternative(ly|s)?\s*:/gi,
      /\byou\s+could\s+(also|either)\b/gi,
      /\bon\s+the\s+other\s+hand\b/gi,
      /\banother\s+approach\b/gi,
    ];
    for (const pattern of optionPatterns) {
      pattern.lastIndex = 0;
      if (pattern.test(publicOutput)) {
        errors.push(`Options present when noOptions flag is set (matched: ${pattern.source})`);
      }
    }
  }

  if (flags.noHedging) {
    const hedgingPatterns = [
      /\bit\s+depends\b/gi,
      /\bit['']?s\s+hard\s+to\s+say\b/gi,
      /\bthere\s+are\s+pros\s+and\s+cons\b/gi,
      /\bboth\s+sides\s+have\s+merit\b/gi,
    ];
    for (const pattern of hedgingPatterns) {
      pattern.lastIndex = 0;
      if (pattern.test(publicOutput)) {
        errors.push(`Hedging detected when noHedging flag is set (matched: ${pattern.source})`);
      }
    }
  }

  if (flags.hiddenCognitionRequired) {
    const cognitionPatterns = [
      /\binternal\s+process\b/gi,
      /\bmy\s+reasoning\s+process\b/gi,
      /\bthe\s+analysis\s+pipeline\b/gi,
      /\bthe\s+protocol\b/gi,
    ];
    for (const pattern of cognitionPatterns) {
      pattern.lastIndex = 0;
      if (pattern.test(publicOutput)) {
        errors.push(`Internal process reference when hiddenCognitionRequired is set (matched: ${pattern.source})`);
      }
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateNoRawPhaseNamesInPublicOutput(
  publicOutput: string
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  for (const pattern of PHASE_NAME_PATTERNS) {
    pattern.lastIndex = 0;
    const match = pattern.exec(publicOutput);
    if (match) {
      if (pattern.source.includes("retry") && /\bretry\b/i.test(publicOutput)) {
        const contextWindow = publicOutput.substring(
          Math.max(0, (match.index || 0) - 30),
          Math.min(publicOutput.length, (match.index || 0) + match[0].length + 30)
        ).toLowerCase();
        if (/retry\s*(count|attempt|chain|loop|limit)/i.test(contextWindow)) {
          errors.push(`Raw phase terminology in public output: "${match[0]}"`);
        }
      } else {
        errors.push(`Raw phase name in public output: "${match[0]}"`);
      }
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validatePublicOutputNotGeneric(
  publicOutput: string,
  decisionState: DecisionState
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (publicOutput.length < 50) {
    errors.push("Public output is too short to be meaningful");
    return { valid: false, errors, warnings };
  }

  const genericPatterns = [
    /\bthere\s+are\s+many\s+factors\s+to\s+consider\b/gi,
    /\bit['']?s\s+a\s+complex\s+(issue|situation|question)\b/gi,
    /\beveryone['']?s\s+situation\s+is\s+different\b/gi,
    /\bconsult\s+(a|your)\s+(professional|advisor|expert)\b/gi,
    /\bweigh\s+the\s+pros\s+and\s+cons\b/gi,
    /\bdo\s+your\s+own\s+research\b/gi,
  ];

  let genericCount = 0;
  for (const pattern of genericPatterns) {
    pattern.lastIndex = 0;
    if (pattern.test(publicOutput)) {
      genericCount++;
    }
  }
  if (genericCount >= 2) {
    errors.push(`Public output appears generic (${genericCount} generic patterns detected)`);
  }

  if (decisionState.finalDecision && !publicOutput.toLowerCase().includes(decisionState.finalDecision.toLowerCase().slice(0, 30))) {
    warnings.push("Public output may not reflect the actual decision from state");
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateRequiredFieldsHard(
  publicOutput: string,
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (publicOutput.trim() === LOCKED_FAILURE_RESPONSE.trim()) {
    errors.push("Output is the locked failure response — session did not produce a valid decision");
    return { valid: false, errors, warnings };
  }

  const formatResult = validateLockedFormat(publicOutput);
  if (!formatResult.valid) {
    for (const err of formatResult.errors) {
      errors.push(`Locked format violation: ${err}`);
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validatePrimaryRiskAlignment(
  decisionState: DecisionState,
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const risk = decisionState.primaryRisk;
  const constraint = decisionState.dominantConstraint;

  if (!risk || !constraint) {
    if (!risk) errors.push("No primary risk set — risk must derive from dominant constraint");
    if (!constraint) errors.push("No dominant constraint set — risk-constraint alignment cannot be verified");
    return { valid: errors.length === 0, errors, warnings };
  }

  const constraintWords = constraint
    .toLowerCase()
    .replace(/[^a-z\s]/g, "")
    .split(/\s+/)
    .filter(w => w.length > 3);

  const riskLower = risk.toLowerCase();

  if (constraintWords.length >= 2) {
    const overlap = constraintWords.filter(w => riskLower.includes(w));
    if (overlap.length === 0) {
      errors.push(
        `Primary risk is misaligned with dominant constraint. Risk "${risk.slice(0, 80)}" does not reference dominant constraint "${constraint.slice(0, 80)}". Risk must directly reflect failure of dominant constraint.`
      );
    }
  }

  const hasCausalLanguage = /\b(because|since|which|causing|leading|without|unable|cannot|fails?|threatens?|removes?|creates?|risk of|loss of|impact|consequence|result)\b/i.test(risk);
  if (!hasCausalLanguage) {
    errors.push("Primary risk must contain causal language (consequence/causal chain/impact statement)");
  }

  if (decisionState.constraintSelection) {
    const discarded = decisionState.constraintSelection.discarded || [];
    for (const dc of discarded) {
      const dcWords = dc.toLowerCase().replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4);
      if (dcWords.length >= 2) {
        const dcOverlap = dcWords.filter(w => riskLower.includes(w));
        if (dcOverlap.length >= Math.ceil(dcWords.length * 0.5)) {
          errors.push(`Primary risk references discarded constraint "${dc.slice(0, 60)}" — risk must only reflect failure of dominant constraint`);
          break;
        }
      }
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function derivePrimaryRiskFromConstraint(decisionState: DecisionState): string | null {
  const constraint = decisionState.dominantConstraint;
  if (!constraint) return null;

  const decision = decisionState.finalDecision;
  if (!decision) return null;

  const cleanConstraint = constraint.replace(/[\u201c\u201d\u2018\u2019]/g, "").replace(/^[-•*]\s*/, "").trim();
  return `If ${cleanConstraint.toLowerCase().replace(/\.$/, "")} is violated, ${decision.toLowerCase().replace(/\.$/, "")} fails — creating risk of adverse outcome.`;
}

export function validateConfidenceUnified(
  decisionState: DecisionState,
  publicOutput?: string,
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const score = decisionState.stability.confidenceScore;

  if (score !== null && (score < 0 || score > 100)) {
    errors.push(`Confidence score out of range: ${score} (must be 0-100)`);
  }

  if (publicOutput) {
    const confidenceMatch = publicOutput.match(/Confidence:\s*(High|Medium|Low)/i);
    if (confidenceMatch) {
      const serializedLabel = confidenceMatch[1];
      const expectedLabel = mapConfidenceScore(score);

      if (serializedLabel && serializedLabel !== expectedLabel) {
        errors.push(`Confidence label in output "${serializedLabel}" does not match score-derived label "${expectedLabel}" for score ${score}`);
      }
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateOutputAuthority(
  publicOutput: string,
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const internalArtifactPatterns = [
    /GPT\s+FAILURE/gi,
    /FINAL_OUTPUT_VALIDATION_FAILED/gi,
    /\bdashboard\s+(content|data|view)\b/gi,
    /\bphase\s+log/gi,
    /\bcomparison\s+(data|artifact)/gi,
    /\binternal\s+reasoning\b/gi,
    /\bstate\s*delta\b/gi,
    /\bdecision\s*state\s*machine\b/gi,
    /\bhidden\s+cognition\b/gi,
    /\boverride\s+audit\s+trail\b/gi,
    /\bauthority\s+tier\b/gi,
    /\bphase_\d+\b/gi,
    /\bsynthesis\s+layer\b/gi,
    /\bcorrection\s+layer\b/gi,
    /\bvalidation\s+flag\b/gi,
  ];

  for (const pattern of internalArtifactPatterns) {
    pattern.lastIndex = 0;
    const match = pattern.exec(publicOutput);
    if (match) {
      errors.push(`Internal artifact leaked into public output: "${match[0]}"`);
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateConstraintCandidateIntegrity(
  decisionState: DecisionState,
  inevitableMode?: InevitableDecisionModeState,
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const cs = decisionState.constraintSelection;
  if (!cs) {
    errors.push("constraintSelection is null — candidate integrity cannot be verified");
    return { valid: false, errors, warnings };
  }

  const validatorMode = inevitableMode ?? createInactiveMode();
  const minCandidates = getMinimumCandidateCount(validatorMode);
  if (cs.candidates.length < minCandidates) {
    errors.push(`constraintSelection has ${cs.candidates.length} candidates — minimum ${minCandidates} required${validatorMode.active ? " (inevitable decision — reduced minimum)" : " by extraction contract"}`);
  }

  if (cs.candidates.length > 7) {
    errors.push(`constraintSelection has ${cs.candidates.length} candidates — exceeds hard cap of 7`);
  }

  if (!cs.dominant || cs.dominant.trim().length === 0) {
    errors.push("constraintSelection must have a non-empty dominant constraint");
  }

  if (cs.dominant && (!cs.selectionReason || cs.selectionReason.trim().length === 0)) {
    errors.push("constraintSelection has a dominant constraint but no selectionReason");
  }

  const isExploratory = decisionState.decisionMode === "exploratory";
  const shouldDowngrade = shouldDowngradeMissingAffectedSystem(validatorMode) || isExploratory;

  for (let i = 0; i < cs.candidates.length; i++) {
    const c = cs.candidates[i];
    if (!c.affectedSystem) {
      if (shouldDowngrade) {
        const reason = isExploratory ? "exploratory (non-decision) session" : "inevitable decision mode";
        warnings.push(`Candidate ${i} ("${c.constraint.slice(0, 40)}") missing affectedSystem — downgraded under ${reason}`);
      } else {
        errors.push(`Candidate ${i} ("${c.constraint.slice(0, 40)}") missing affectedSystem — 3-component integrity violated`);
      }
    }
    if (!c.failureMode) {
      if (shouldDowngrade) {
        const reason = isExploratory ? "exploratory (non-decision) session" : "inevitable decision mode";
        warnings.push(`Candidate ${i} ("${c.constraint.slice(0, 40)}") missing failureMode — downgraded under ${reason}`);
      } else {
        errors.push(`Candidate ${i} ("${c.constraint.slice(0, 40)}") missing failureMode — 3-component integrity violated`);
      }
    }
    if (!c.consequencePath) {
      if (shouldDowngrade) {
        const reason = isExploratory ? "exploratory (non-decision) session" : "inevitable decision mode";
        warnings.push(`Candidate ${i} ("${c.constraint.slice(0, 40)}") missing consequencePath — downgraded under ${reason}`);
      } else {
        errors.push(`Candidate ${i} ("${c.constraint.slice(0, 40)}") missing consequencePath — 3-component integrity violated`);
      }
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validatePairwiseSelectionIntegrity(
  decisionState: DecisionState,
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const cs = decisionState.constraintSelection;
  if (!cs) return { valid: true, errors, warnings };

  if (cs.eliminations.length > 0) {
    const winCounts = new Map<string, number>();
    for (const elim of cs.eliminations) {
      winCounts.set(elim.winner, (winCounts.get(elim.winner) || 0) + 1);
      if (!elim.winningCriterion) {
        warnings.push(`Elimination round ${elim.round} missing winningCriterion`);
      }
    }

    if (cs.dominant) {
      const dominantWins = winCounts.get(cs.dominant) || 0;
      const maxWins = Math.max(...winCounts.values());
      if (dominantWins < maxWins) {
        const topWinners = [...winCounts.entries()].filter(([, w]) => w === maxWins).map(([c]) => c);
        errors.push(`constraintSelection.dominant "${cs.dominant}" has ${dominantWins} wins but max is ${maxWins} (held by: ${topWinners.join(", ")})`);
      }
    }

    const maxComparisons = cs.candidates.length * (cs.candidates.length - 1) / 2;
    if (cs.eliminations.length > maxComparisons) {
      errors.push(`Elimination rounds (${cs.eliminations.length}) exceeds max n(n-1)/2 = ${maxComparisons}`);
    }
  }

  if (cs.dominant && decisionState.dominantConstraint && cs.dominant !== decisionState.dominantConstraint) {
    errors.push(`constraintSelection.dominant does not match decisionState.dominantConstraint`);
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateNoFinancialOverride(
  decisionState: DecisionState,
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const cs = decisionState.constraintSelection;
  if (!cs || !cs.selectionTrace) return { valid: true, errors, warnings };

  if (cs.selectionTrace.protectedSystemOverrideFired) {
    const dominantLower = cs.dominant?.toLowerCase() || "";
    const financialOptPatterns = [
      /financial\s*optimi[zs]/i,
      /maximize\s*(return|income|profit)/i,
      /career\s*growth/i,
      /upside\s*opportunit/i,
    ];
    for (const pattern of financialOptPatterns) {
      if (pattern.test(dominantLower)) {
        errors.push(`Protected-system override fired but dominant constraint "${cs.dominant?.slice(0, 60)}" is a financial/career override target — invalid state`);
      }
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateNoBlendedWhy(
  decisionState: DecisionState,
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!decisionState.why || !decisionState.constraintSelection) {
    return { valid: true, errors, warnings };
  }

  const discarded = decisionState.constraintSelection.discarded || [];
  const whyLower = decisionState.why.toLowerCase();

  for (const dc of discarded) {
    const dcWords = dc.toLowerCase().replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4);
    if (dcWords.length >= 2) {
      const overlap = dcWords.filter(w => whyLower.includes(w));
      if (overlap.length >= Math.ceil(dcWords.length * 0.5)) {
        errors.push(`WHY references discarded constraint "${dc.slice(0, 60)}" — WHY must be sourced only from dominant constraint`);
        break;
      }
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateSelectionTraceBoundary(
  publicOutput: string,
  decisionState: DecisionState,
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!decisionState.constraintSelection?.selectionTrace) {
    return { valid: true, errors, warnings };
  }

  const traceLeakPatterns = [
    /selectionTrace/gi,
    /normalizedCandidates/gi,
    /eliminationSequence/gi,
    /collapseRisk/gi,
    /stabilityResult/gi,
    /routeAuthoritySource/gi,
    /selectionRunCount/gi,
    /strictOrFallbackMode/gi,
    /protectedSystemOverrideFired/gi,
    /discardedClusters/gi,
    /winningCriterion/gi,
  ];

  for (const pattern of traceLeakPatterns) {
    pattern.lastIndex = 0;
    if (pattern.test(publicOutput)) {
      errors.push(`Selection trace field leaked into public output: "${pattern.source}"`);
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateConstraintSelection(
  decisionState: DecisionState,
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const cs = decisionState.constraintSelection;

  if (!cs) {
    if (decisionState.dominantConstraint && decisionState.dominantConstraint.trim().length > 0) {
      warnings.push("constraintSelection is null but dominantConstraint exists — selection engine bypassed, constraint set by CDL or synthesis");
      return { valid: true, errors, warnings };
    }
    errors.push("constraintSelection is null — selection engine did not run; WHY cannot be verified against dominant constraint");
    return { valid: false, errors, warnings };
  }

  if (cs.candidates.length > 0 && !cs.dominant) {
    errors.push("constraintSelection has candidates but no dominant constraint selected");
  }

  if (cs.dominant && (!cs.selectionReason || cs.selectionReason.trim().length === 0)) {
    errors.push("constraintSelection has a dominant constraint but no selectionReason");
  }

  if (cs.dominant && decisionState.dominantConstraint && cs.dominant !== decisionState.dominantConstraint) {
    errors.push(`constraintSelection.dominant does not match decisionState.dominantConstraint`);
  }

  if (!cs.crossValidationPassed) {
    warnings.push("Cross-validation / stability check failed — reduced confidence");
  }

  if (cs.tieBreakUsed) {
    warnings.push("Tie-break rules were invoked during constraint selection");
  }

  if (cs.reselectionTriggered) {
    warnings.push(`Psych reselection occurred: ${cs.reselectionReason || "unknown reason"}`);
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateInevitabilityGateRan(
  ctx: InevitabilityValidationContext,
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!ctx.isDecisionSession) {
    return { valid: true, errors, warnings };
  }

  if (!ctx.inevitabilityGateRan) {
    errors.push("Inevitability gate did not execute for decision session — gate is mandatory for all decision-classified sessions");
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateNoForbiddenAnalysisWhenInevitable(
  ctx: InevitabilityValidationContext,
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!ctx.isDecisionSession || !ctx.decisionInevitable) {
    return { valid: true, errors, warnings };
  }

  const forbiddenExecuted = ctx.executedPhaseFamilies.filter(f =>
    INEVITABILITY_FORBIDDEN_FAMILIES.has(f)
  );

  if (forbiddenExecuted.length > 0) {
    errors.push(
      `decisionInevitable=true but forbidden analysis families executed: ${forbiddenExecuted.join(", ")} — session is invalid`
    );
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateAmbiguityJustificationIfAnalysisRan(
  ctx: InevitabilityValidationContext,
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!ctx.isDecisionSession) {
    return { valid: true, errors, warnings };
  }

  if (ctx.decisionInevitable) {
    return { valid: true, errors, warnings };
  }

  const hasAnalysisFamilies = ctx.executedPhaseFamilies.some(f =>
    INEVITABILITY_FORBIDDEN_FAMILIES.has(f)
  );

  if (hasAnalysisFamilies && !ctx.ambiguityReason) {
    errors.push(
      "Analysis/decomposition phases executed for decision session but no ambiguityReason logged — ambiguity justification required when analysis runs"
    );
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateDirectDecisionPathForInevitableCases(
  ctx: InevitabilityValidationContext,
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!ctx.isDecisionSession || !ctx.decisionInevitable) {
    return { valid: true, errors, warnings };
  }

  if (!ctx.directDecisionPathUsed) {
    errors.push(
      "decisionInevitable=true but direct decision path was not used — inevitable cases must use the minimal direct-decision route"
    );
  }

  const forbiddenExecuted = ctx.executedPhaseFamilies.filter(f =>
    INEVITABILITY_FORBIDDEN_FAMILIES.has(f)
  );
  if (forbiddenExecuted.length > 0) {
    errors.push(
      `decisionInevitable=true but forbidden families were executed: [${forbiddenExecuted.join(", ")}] — direct decision path must exclude all analytical/decomposition families`
    );
  }

  const allowedPhaseSet = new Set(DECISION_OVERRIDE_MINIMAL_ROUTE);
  const outOfRoutePhases = ctx.executedPhaseIds.filter(id => !allowedPhaseSet.has(id));
  if (outOfRoutePhases.length > 0) {
    errors.push(
      `decisionInevitable=true but phases outside decision override route were executed: [${outOfRoutePhases.join(", ")}] — only ${DECISION_OVERRIDE_MINIMAL_ROUTE.join(", ")} are permitted`
    );
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateExecutionOverride(
  ctx: InevitabilityValidationContext,
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!ctx.isDecisionSession || !ctx.decisionInevitable) {
    return { valid: true, errors, warnings };
  }

  if (!ctx.inevitabilityGateRan) {
    errors.push("Execution override requires inevitability gate to have run — gate did not execute");
  }

  if (!ctx.executionOverrideApplied) {
    errors.push("decisionInevitable=true but executionOverrideApplied is false — override must be applied when inevitable");
  }

  if (ctx.executionOverrideApplied && !ctx.originalRouteDiscarded) {
    errors.push("executionOverrideApplied=true but originalRouteDiscarded is false — the original route must be fully discarded");
  }

  if (ctx.executionOverrideApplied && ctx.routeProfile !== DECISION_OVERRIDE_ROUTE_PROFILE) {
    errors.push(`executionOverrideApplied=true but routeProfile is "${ctx.routeProfile}" instead of "${DECISION_OVERRIDE_ROUTE_PROFILE}"`);
  }

  if (ctx.executionOverrideApplied && ctx.injectedRoute) {
    if (ctx.injectedRoute.length > DECISION_OVERRIDE_MAX_PHASES) {
      errors.push(`Injected route has ${ctx.injectedRoute.length} phases — exceeds max ${DECISION_OVERRIDE_MAX_PHASES} for decision override`);
    }

    for (const phaseId of ctx.injectedRoute) {
      const family = PHASE_FAMILY_REGISTRY[phaseId];
      if (family && !DECISION_OVERRIDE_ALLOWED_FAMILIES.has(family)) {
        errors.push(`Injected route contains phase ${phaseId} with forbidden family "${family}" — only [decision, packaging] allowed`);
      }
    }
  }

  const DECISION_OVERRIDE_MIN_PHASES = 4;
  if (ctx.executedPhaseIds.length > DECISION_OVERRIDE_MAX_PHASES) {
    errors.push(`Executed ${ctx.executedPhaseIds.length} phases under decision override — exceeds max ${DECISION_OVERRIDE_MAX_PHASES} allowed`);
  }
  if (ctx.executedPhaseIds.length > 0 && ctx.executedPhaseIds.length < DECISION_OVERRIDE_MIN_PHASES) {
    warnings.push(`Executed only ${ctx.executedPhaseIds.length} phases under decision override — expected at least ${DECISION_OVERRIDE_MIN_PHASES} for a complete decision`);
  }

  for (const phaseId of ctx.executedPhaseIds) {
    const family = PHASE_FAMILY_REGISTRY[phaseId];
    if (family && !DECISION_OVERRIDE_ALLOWED_FAMILIES.has(family)) {
      errors.push(`Phase ${phaseId} (family="${family}") executed under decision override — forbidden. Session must abort with DECISION_EXECUTION_OVERRIDE_BREACH`);
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateOriginalRouteDiscarded(
  ctx: InevitabilityValidationContext,
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!ctx.isDecisionSession || !ctx.decisionInevitable) {
    return { valid: true, errors, warnings };
  }

  if (!ctx.executionOverrideApplied) {
    errors.push("decisionInevitable=true but execution override was not applied — original route was not discarded");
    return { valid: false, errors, warnings };
  }

  if (!ctx.originalRouteDiscarded) {
    errors.push("executionOverrideApplied=true but originalRouteDiscarded=false — the old route must be fully replaced, not partially modified");
    return { valid: false, errors, warnings };
  }

  if (!ctx.originalRoute || ctx.originalRoute.length === 0) {
    warnings.push("Original route not recorded in override telemetry — cannot verify discard");
  }

  if (!ctx.injectedRoute || ctx.injectedRoute.length === 0) {
    errors.push("No injected route recorded — override produced no replacement route");
    return { valid: false, errors, warnings };
  }

  if (ctx.originalRoute && ctx.injectedRoute) {
    const originalSet = new Set(ctx.originalRoute);
    const injectedSet = new Set(ctx.injectedRoute);
    const originalOnlyPhases = ctx.originalRoute.filter(id => !injectedSet.has(id));

    for (const stalePhaseId of originalOnlyPhases) {
      if (ctx.executedPhaseIds.includes(stalePhaseId)) {
        errors.push(`Phase ${stalePhaseId} from discarded original route was still executed — route discard was incomplete`);
      }
    }

    for (const phaseId of ctx.executedPhaseIds) {
      if (!injectedSet.has(phaseId)) {
        const family = PHASE_FAMILY_REGISTRY[phaseId];
        if (family && !DECISION_OVERRIDE_ALLOWED_FAMILIES.has(family)) {
          errors.push(`Phase ${phaseId} (family="${family}") not in injected route and not in allowed families — original route leaked through`);
        }
      }
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

export async function runBlockingValidators(
  decisionState: DecisionState,
  _publicOutput: string,
  userInput: string,
  inevitableMode?: InevitableDecisionModeState,
): Promise<{ allPassed: boolean; results: Record<string, DecisionValidationResult>; firstFailure: string | null }> {
  const { validateDominantConstraintGrounding, validateDecisionAlignment } = await import("./constraint-selection-engine");

  const orderedValidators: Array<{ name: string; fn: () => DecisionValidationResult }> = [
    { name: "constraintCandidateIntegrity", fn: () => validateConstraintCandidateIntegrity(decisionState, inevitableMode) },
    { name: "dominantConstraintGrounding", fn: () => {
      if (!decisionState.dominantConstraint) return { valid: true, errors: [], warnings: [] };
      const result = validateDominantConstraintGrounding(decisionState, userInput);
      return { valid: result.valid, errors: result.errors, warnings: [] };
    }},
    { name: "pairwiseSelectionIntegrity", fn: () => validatePairwiseSelectionIntegrity(decisionState) },
    { name: "noFinancialOverride", fn: () => validateNoFinancialOverride(decisionState) },
    { name: "noBlendedWhy", fn: () => validateNoBlendedWhy(decisionState) },
    { name: "decisionAlignment", fn: () => {
      const result = validateDecisionAlignment(decisionState, userInput);
      return { valid: result.valid, errors: result.errors, warnings: [] };
    }},
    { name: "primaryRiskAlignment", fn: () => validatePrimaryRiskAlignment(decisionState) },
  ];

  const results: Record<string, DecisionValidationResult> = {};
  let firstFailure: string | null = null;

  for (const { name, fn } of orderedValidators) {
    const result = fn();
    results[name] = result;
    if (!result.valid) {
      firstFailure = name;
      break;
    }
  }

  const allPassed = firstFailure === null;
  return { allPassed, results, firstFailure };
}

export async function runAllDecisionValidators(
  publicOutput: string,
  decisionState: DecisionState,
  privateArtifacts: string[] = [],
  stateTransitions: Array<{ phaseId: string; field: string; rejected: boolean; reason?: string }> = [],
  userInput: string = "",
  inevitabilityContext?: InevitabilityValidationContext,
): Promise<{ allPassed: boolean; results: Record<string, DecisionValidationResult> }> {
  const transitionsForValidator = stateTransitions.map(t => ({
    sourcePhase: t.phaseId,
    field: t.field,
    rejected: t.rejected,
    reason: t.reason,
  }));

  let parsedPublicOutput: unknown = null;
  const trimmedPublicOutput = publicOutput.trimStart();
  if (trimmedPublicOutput.startsWith("{") || trimmedPublicOutput.startsWith("[")) {
    try {
      parsedPublicOutput = JSON.parse(publicOutput);
    } catch (e) {
      console.warn("[decision-validators] Public output JSON parse failed, using raw string:", e);
      parsedPublicOutput = publicOutput;
    }
  } else {
    parsedPublicOutput = publicOutput;
  }

  const results: Record<string, DecisionValidationResult> = {
    noPrivateLeakage: validateNoPrivateLeakage(publicOutput, privateArtifacts),
    serializerBoundary: validatePublicSerializerBoundary(parsedPublicOutput),
    stateCompleteness: validateDecisionStateCompleteness(decisionState),
    requiredFieldsHard: validateRequiredFieldsHard(publicOutput),
    primaryRiskAlignment: validatePrimaryRiskAlignment(decisionState),
    confidenceUnified: validateConfidenceUnified(decisionState, publicOutput),
    outputAuthority: validateOutputAuthority(publicOutput),
    authorityRespect: validateAuthorityRespect(transitionsForValidator),
    userInstructionCompliance: validateUserInstructionCompliance(publicOutput, decisionState.userInstructionFlags),
    noRawPhaseNames: validateNoRawPhaseNamesInPublicOutput(publicOutput),
    notGeneric: validatePublicOutputNotGeneric(publicOutput, decisionState),
    constraintSelection: validateConstraintSelection(decisionState),
    constraintCandidateIntegrity: validateConstraintCandidateIntegrity(decisionState, inevitabilityContext?.decisionInevitable ? createActiveModeFromContext(inevitabilityContext) : undefined),
    pairwiseSelectionIntegrity: validatePairwiseSelectionIntegrity(decisionState),
    noFinancialOverride: validateNoFinancialOverride(decisionState),
    noBlendedWhy: validateNoBlendedWhy(decisionState),
    selectionTraceBoundary: validateSelectionTraceBoundary(publicOutput, decisionState),
  };

  if (inevitabilityContext) {
    results.inevitabilityGateRan = validateInevitabilityGateRan(inevitabilityContext);
    results.noForbiddenAnalysisWhenInevitable = validateNoForbiddenAnalysisWhenInevitable(inevitabilityContext);
    results.ambiguityJustificationIfAnalysisRan = validateAmbiguityJustificationIfAnalysisRan(inevitabilityContext);
    results.directDecisionPathForInevitableCases = validateDirectDecisionPathForInevitableCases(inevitabilityContext);
    results.executionOverride = validateExecutionOverride(inevitabilityContext);
    results.originalRouteDiscarded = validateOriginalRouteDiscarded(inevitabilityContext);

    const inevitabilityValidators = [
      { key: "inevitabilityGateRan", result: results.inevitabilityGateRan },
      { key: "noForbiddenAnalysisWhenInevitable", result: results.noForbiddenAnalysisWhenInevitable },
      { key: "ambiguityJustificationIfAnalysisRan", result: results.ambiguityJustificationIfAnalysisRan },
      { key: "directDecisionPathForInevitableCases", result: results.directDecisionPathForInevitableCases },
      { key: "executionOverride", result: results.executionOverride },
      { key: "originalRouteDiscarded", result: results.originalRouteDiscarded },
    ];
    const firstInevFailure = inevitabilityValidators.find(v => !v.result.valid);
    if (firstInevFailure) {
      console.error(`[INEVITABILITY-VALIDATORS] Hard fail — first failure: ${firstInevFailure.key}: ${firstInevFailure.result.errors.join("; ")}`);
      results._blockingValidatorHardFail = {
        valid: false,
        errors: [`Inevitability blocking validator "${firstInevFailure.key}" failed — session must be marked invalid`],
        warnings: [],
      };
    }
  }

  if (userInput) {
    const blockingResult = await runBlockingValidators(decisionState, publicOutput, userInput, inevitabilityContext?.decisionInevitable ? createActiveModeFromContext(inevitabilityContext) : undefined);

    if (!blockingResult.allPassed) {
      console.error(`[BLOCKING-VALIDATORS] Hard fail — first failure at validator: ${blockingResult.firstFailure}`);
      if (!results._blockingValidatorHardFail) {
        results._blockingValidatorHardFail = {
          valid: false,
          errors: [`Blocking validator "${blockingResult.firstFailure}" failed — requires constraint recomputation`],
          warnings: [],
        };
      } else {
        results._blockingValidatorHardFail.errors.push(
          `Blocking validator "${blockingResult.firstFailure}" also failed — requires constraint recomputation`
        );
      }
    }

    for (const [key, value] of Object.entries(blockingResult.results)) {
      results[key] = value;
    }
  }

  const allPassed = Object.values(results).every(r => r.valid);
  return { allPassed, results };
}

export interface CertificateOutcome {
  required: boolean;
  generated: boolean;
  skipReason: string | null;
  skipCategory?: string | null;
  skipCode?: string | null;
}

export interface CompletionTruthResult {
  passed: boolean;
  failures: string[];
  advisoryFailures: string[];
  reconciledConfidenceScore: number | null;
  audit: {
    checkedAt: number;
    outputLength: number;
    fieldPresence: Record<string, boolean>;
    sharpeningPassed: boolean;
    fallbackUsed: boolean;
    confidenceReconciled: boolean;
    certificateOutcome: CertificateOutcome | null;
    tieredEvaluation: {
      structuralFailures: string[];
      advisoryFailures: string[];
      degradedSubsystems: Record<string, unknown> | null;
    };
  };
}

const STRUCTURAL_FAILURE_PREFIXES = [
  "EMPTY_FIELD:",
  "PLACEHOLDER_FIELD:",
  "NO_OUTPUT:",
  "OUTPUT_TOO_SHORT:",
  "SERIALIZER_FAILED:",
  "STRICT_SERIALIZER_NOT_USED:",
  "SHARPENING_FAILED:",
  "SHARPENING_FALLBACK:",
  "LOCKED_FAILURE_RESPONSE:",
  "LOCKED_FORMAT:",
  "LOCKED_BUILDER_NOT_USED:",
  "CERTIFICATE_REQUIRED_NOT_GENERATED:",
];

function isStructuralFailure(failure: string): boolean {
  return STRUCTURAL_FAILURE_PREFIXES.some(prefix => failure.startsWith(prefix));
}

const PLACEHOLDER_PATTERNS = [
  /^\[.*\]$/,
  /^placeholder$/i,
  /^TBD$/i,
  /^N\/A$/i,
  /^TODO$/i,
  /^undefined$/i,
  /^null$/i,
  /^NOT\s+SPECIFIED$/i,
  /^UNKNOWN$/i,
  /^NONE$/i,
  /^pending$/i,
  /^not\s+available$/i,
  /^not\s+applicable$/i,
];

function isPlaceholder(value: string): boolean {
  const trimmed = value.trim();
  return PLACEHOLDER_PATTERNS.some(p => p.test(trimmed));
}

function validateRequiredDecisionFieldsPresent(corrected: import("./decision-serializers").CorrectedOutput): { failures: string[]; fieldPresence: Record<string, boolean> } {
  const failures: string[] = [];
  const fieldPresence: Record<string, boolean> = {};

  const fieldChecks: { key: string; value: string; minLength: number }[] = [
    { key: "decision", value: corrected.decision, minLength: 10 },
    { key: "primaryRisk", value: corrected.primaryRisk, minLength: 10 },
    { key: "why", value: corrected.why, minLength: 10 },
    { key: "whatWouldMakeThisWrong", value: corrected.whatWouldMakeThisWrong, minLength: 10 },
    { key: "doThisNext", value: corrected.doThisNext, minLength: 5 },
    { key: "confidence", value: corrected.confidence, minLength: 3 },
  ];

  for (const { key, value, minLength } of fieldChecks) {
    const trimmed = (value || "").trim();
    if (!trimmed || trimmed.length < minLength) {
      fieldPresence[key] = false;
      failures.push(`EMPTY_FIELD: "${key}" is empty or too short (${trimmed.length} chars, min=${minLength})`);
    } else if (isPlaceholder(trimmed)) {
      fieldPresence[key] = false;
      failures.push(`PLACEHOLDER_FIELD: "${key}" contains placeholder text`);
    } else {
      fieldPresence[key] = true;
    }
  }

  const validConfidence = ["High", "Medium", "Low"];
  if (!validConfidence.includes(corrected.confidence)) {
    fieldPresence["confidence"] = false;
    failures.push(`INVALID_CONFIDENCE: confidence label "${corrected.confidence}" is not a valid value`);
  }

  const contentFields = [
    { key: "decision", value: corrected.decision.trim() },
    { key: "why", value: corrected.why.trim() },
    { key: "primaryRisk", value: corrected.primaryRisk.trim() },
    { key: "whatWouldMakeThisWrong", value: corrected.whatWouldMakeThisWrong.trim() },
    { key: "doThisNext", value: corrected.doThisNext.trim() },
  ];
  for (let i = 0; i < contentFields.length; i++) {
    for (let j = i + 1; j < contentFields.length; j++) {
      if (contentFields[i].value.length >= 15 && contentFields[i].value === contentFields[j].value) {
        failures.push(`DUPLICATE_FIELD: "${contentFields[i].key}" and "${contentFields[j].key}" have identical content`);
      }
    }
  }

  const whyLower = corrected.why.toLowerCase();
  const decisionLower = corrected.decision.toLowerCase();
  if (whyLower.length >= 15 && decisionLower.length >= 15) {
    if (whyLower === decisionLower || decisionLower.includes(whyLower) || whyLower.includes(decisionLower)) {
      failures.push("WHY_NOT_DISTINCT: why field is not semantically distinct from decision (copy or subset)");
    }
  }

  const riskLower = corrected.primaryRisk.toLowerCase();
  if (riskLower.length >= 10 && !/\b(risk|lose|loss|fail|harm|damage|cost|miss|gap|threat|exposure|vulnerability|impact|consequence|consequences|strain|burden|deficit|decline|struggle|shortage|instability|pressure|stress|disruption|deteriorat|setback|compromise|sacrifice|lack|neglect|deprivation|erosion|undermine|jeopardize|absence|overwhelm|inaction|collapse|depletion|penalty|danger|endanger)\b/i.test(corrected.primaryRisk)) {
    failures.push("RISK_NO_RISK_SEMANTIC: primaryRisk does not contain recognizable risk/consequence language");
  }

  const reversalLower = corrected.whatWouldMakeThisWrong.toLowerCase();
  if (reversalLower.length >= 10) {
    const abstractPatterns = /^(things change|circumstances change|situation changes|conditions change|everything changes)$/i;
    if (abstractPatterns.test(reversalLower.trim())) {
      failures.push("REVERSAL_NOT_GROUNDED: reversal is abstract/symbolic rather than observable and grounded");
    }
  }

  const actionLower = corrected.doThisNext.toLowerCase();
  if (actionLower.length >= 5) {
    const nonActionPatterns = /^(think about|consider|reflect|ponder|be aware|keep in mind|remember)\b/i;
    if (nonActionPatterns.test(actionLower.trim())) {
      failures.push("ACTION_NOT_CONCRETE: doThisNext is a cognitive/passive activity rather than a concrete action");
    }
  }

  return { failures, fieldPresence };
}

function validateNoFallbackCompletion(serializationResult: StrictSerializationResult): string[] {
  const failures: string[] = [];
  if (serializationResult.sharpeningFailed) {
    failures.push("SHARPENING_FAILED: correction layer could not produce valid output");
  }
  if (serializationResult.sharpeningFallbackUsed) {
    failures.push("SHARPENING_FALLBACK: legacy serializer was used as fallback (strict path requires correction layer success)");
  }
  if (!serializationResult.strictSerializerUsed) {
    failures.push("STRICT_SERIALIZER_NOT_USED: completion requires strict serializer path");
  }
  if (!serializationResult.serializerPassed) {
    failures.push("SERIALIZER_FAILED: strict serializer did not pass");
  }
  if (!serializationResult.output || serializationResult.output.trim().length === 0) {
    failures.push("NO_OUTPUT: serializer produced null or empty output");
  }
  return failures;
}

function validateTerminalStateMatchesOutputTruth(
  serializationResult: StrictSerializationResult,
  decisionState: DecisionState | null | undefined,
): string[] {
  const failures: string[] = [];
  if (!decisionState) return failures;

  if (serializationResult.serializerPassed && serializationResult.output) {
    const corrected = serializationResult.correctedFields;
    if (corrected && decisionState.stability.confidenceScore !== null) {
      const stateConfLabel = mapConfidenceScore(decisionState.stability.confidenceScore);
      if (stateConfLabel !== corrected.confidence) {
        failures.push(`TERMINAL_STATE_CONFIDENCE_MISMATCH: state label="${stateConfLabel}" (from score=${decisionState.stability.confidenceScore}) but output label="${corrected.confidence}"`);
      }
    }
  }

  return failures;
}

function validateInevitableModeStillMeetsOutputContract(
  corrected: import("./decision-serializers").CorrectedOutput | null,
  decisionState: DecisionState | null | undefined,
): string[] {
  const failures: string[] = [];
  if (!corrected || !decisionState) return failures;

  const dominant = decisionState.dominantConstraint;
  if (dominant && dominant.trim().length > 0) {
    const whyLower = corrected.why.toLowerCase();
    const dominantWords = dominant.toLowerCase().split(/\s+/).filter(w => w.length > 4).slice(0, 3);
    const hasConstraintReference = dominantWords.some(w => whyLower.includes(w));
    if (!hasConstraintReference && dominantWords.length > 0) {
      failures.push("WHY_NOT_CONSTRAINT_GROUNDED: why field does not reference any key terms from dominant constraint");
    }
  }

  return failures;
}

export function validateDecisionCompletionTruth(
  serializationResult: StrictSerializationResult,
  publicOutput: string,
  decisionState: DecisionState | null | undefined,
  certificateOutcome?: CertificateOutcome | null,
  userInput?: string,
  degradedSubsystems?: Record<string, unknown> | null,
): CompletionTruthResult {
  const failures: string[] = [];
  const now = Date.now();

  let fieldPresence: Record<string, boolean> = {};
  const corrected = serializationResult.correctedFields;

  if (serializationResult.lockedBuilderUsed && serializationResult.serializerPassed) {
    fieldPresence["decision"] = true;
    fieldPresence["primaryRisk"] = true;
    fieldPresence["why"] = true;
    fieldPresence["whatWouldMakeThisWrong"] = true;
    fieldPresence["doThisNext"] = true;
    fieldPresence["confidence"] = true;
  } else if (corrected) {
    const fieldResult = validateRequiredDecisionFieldsPresent(corrected);
    failures.push(...fieldResult.failures);
    fieldPresence = fieldResult.fieldPresence;
  } else {
    const outputTrimmed = publicOutput.trim();
    if (outputTrimmed.length < 50) {
      failures.push("OUTPUT_TOO_SHORT: public output is less than 50 characters");
      fieldPresence["output"] = false;
    } else {
      fieldPresence["output"] = true;
    }
  }

  const outputTrimmed = publicOutput.trim();

  if (outputTrimmed === LOCKED_FAILURE_RESPONSE.trim()) {
    failures.push("LOCKED_FAILURE_RESPONSE: output is the structured inability message — no valid decision produced");
    fieldPresence["lockedFormat"] = false;
  } else {
    const lockedCheck = validateLockedFormat(outputTrimmed);
    fieldPresence["lockedFormat"] = lockedCheck.valid;
    if (!lockedCheck.valid) {
      for (const err of lockedCheck.errors) {
        failures.push(`LOCKED_FORMAT: ${err}`);
      }
    }

    const cleanCheck = validatePublicOutputClean(outputTrimmed);
    fieldPresence["cleanliness"] = cleanCheck.clean;
    if (!cleanCheck.clean) {
      for (const v of cleanCheck.violations) {
        failures.push(`CLEANLINESS: ${v}`);
      }
    }

    const factCheck = validateFactualClaims(outputTrimmed, userInput);
    fieldPresence["factualIntegrity"] = factCheck.valid;
    if (!factCheck.valid) {
      for (const v of factCheck.violations) {
        failures.push(`FACTUAL: ${v}`);
      }
    }
  }

  const lockedBuilderUsed = serializationResult.lockedBuilderUsed === true;
  fieldPresence["lockedBuilderUsed"] = lockedBuilderUsed;
  if (!lockedBuilderUsed && serializationResult.serializerPassed) {
    failures.push("LOCKED_BUILDER_NOT_USED: output was produced without the locked builder");
  }

  failures.push(...validateNoFallbackCompletion(serializationResult));
  failures.push(...validateTerminalStateMatchesOutputTruth(serializationResult, decisionState));

  if (corrected && decisionState) {
    failures.push(...validateInevitableModeStillMeetsOutputContract(corrected, decisionState));
  }

  let confidenceReconciled = false;
  let reconciledScore = serializationResult.reconciledConfidenceScore;
  if (corrected && reconciledScore !== null) {
    const expectedScore = confidenceLabelToScore(corrected.confidence);
    if (expectedScore !== reconciledScore) {
      failures.push(`CONFIDENCE_SCORE_LABEL_MISMATCH: label "${corrected.confidence}" maps to score ${expectedScore} but reconciled score is ${reconciledScore}`);
    }
  }

  if (decisionState && reconciledScore !== null) {
    const stateScore = decisionState.stability.confidenceScore;
    if (stateScore !== null && stateScore === reconciledScore) {
      confidenceReconciled = true;
    }
  }

  const certOutcome = certificateOutcome || null;
  if (certOutcome && certOutcome.required && !certOutcome.generated) {
    const skipReason = certOutcome.skipReason || "unknown reason";
    const isStructuralCertFailure = certOutcome.skipCategory === "structural";
    if (isStructuralCertFailure) {
      failures.push(`CERTIFICATE_REQUIRED_NOT_GENERATED: certificate was required but failed due to structural issue [${certOutcome.skipCode || "UNKNOWN"}] (${skipReason})`);
    } else {
      failures.push(`CERTIFICATE_ADVISORY_SKIP: certificate was required but skipped for non-structural reason [${certOutcome.skipCode || "UNKNOWN"}] (${skipReason})`);
    }
  }

  const structuralFailures = failures.filter(f => isStructuralFailure(f));
  const advisoryFailures = failures.filter(f => !isStructuralFailure(f));

  return {
    passed: structuralFailures.length === 0,
    failures: structuralFailures,
    advisoryFailures,
    reconciledConfidenceScore: reconciledScore,
    audit: {
      checkedAt: now,
      outputLength: publicOutput.length,
      fieldPresence,
      sharpeningPassed: !serializationResult.sharpeningFailed,
      fallbackUsed: serializationResult.sharpeningFallbackUsed,
      confidenceReconciled,
      certificateOutcome: certOutcome,
      tieredEvaluation: {
        structuralFailures,
        advisoryFailures,
        degradedSubsystems: degradedSubsystems || null,
      },
    },
  };
}
