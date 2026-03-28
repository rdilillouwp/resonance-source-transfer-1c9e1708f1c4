import type { DecisionState, UserInstructionFlags } from "./decision-state";

export interface DecisionValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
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

export function validatePublicSerializerBoundary(
  input: unknown
): DecisionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (input === null || input === undefined) {
    errors.push("Public serializer received null/undefined input");
    return { valid: false, errors, warnings };
  }

  if (typeof input === "object" && input !== null) {
    const obj = input as Record<string, unknown>;
    const privateFields = ["privateOutput", "rawPhaseOutput", "repairLog", "validatorResults", "phaseOutputs"];
    for (const field of privateFields) {
      if (field in obj) {
        errors.push(`Public serializer received private field: ${field}`);
      }
    }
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

export function runAllDecisionValidators(
  publicOutput: string,
  decisionState: DecisionState,
  privateArtifacts: string[] = [],
  stateTransitions: Array<{ phaseId: string; field: string; rejected: boolean; reason?: string }> = []
): { allPassed: boolean; results: Record<string, DecisionValidationResult> } {
  const transitionsForValidator = stateTransitions.map(t => ({
    sourcePhase: t.phaseId,
    field: t.field,
    rejected: t.rejected,
    reason: t.reason,
  }));

  const results: Record<string, DecisionValidationResult> = {
    noPrivateLeakage: validateNoPrivateLeakage(publicOutput, privateArtifacts),
    serializerBoundary: validatePublicSerializerBoundary(decisionState),
    stateCompleteness: validateDecisionStateCompleteness(decisionState),
    authorityRespect: validateAuthorityRespect(transitionsForValidator),
    userInstructionCompliance: validateUserInstructionCompliance(publicOutput, decisionState.userInstructionFlags),
    noRawPhaseNames: validateNoRawPhaseNamesInPublicOutput(publicOutput),
    notGeneric: validatePublicOutputNotGeneric(publicOutput, decisionState),
  };

  const allPassed = Object.values(results).every(r => r.valid);
  return { allPassed, results };
}
