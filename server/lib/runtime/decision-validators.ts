import type { DecisionState, UserInstructionFlags } from "./decision-state";
import { mapConfidenceScore, REQUIRED_OUTPUT_FIELDS } from "./decision-state";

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

function scanObjectRecursive(obj: unknown, path: string, errors: string[]): void {
  if (obj === null || obj === undefined || typeof obj !== "object") return;

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      scanObjectRecursive(obj[i], `${path}[${i}]`, errors);
    }
    return;
  }

  const record = obj as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    const fullPath = path ? `${path}.${key}` : key;
    if (FORBIDDEN_ADMIN_FIELDS.includes(key)) {
      errors.push(`Public serializer received forbidden admin field: ${fullPath}`);
    }
    scanObjectRecursive(record[key], fullPath, errors);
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

  scanObjectRecursive(input, "", errors);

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

  const paragraphs = publicOutput.split(/\n\n+/).map(p => p.trim()).filter(p => p.length > 0);

  // V2 format: 5 sections (no baseline) or 6 sections (with baseline contrast line)
  const hasBaseline = paragraphs.length === 6 && paragraphs[0].toLowerCase().startsWith("a standard ai would");
  if (paragraphs.length !== 5 && paragraphs.length !== 6) {
    errors.push(`V2 format requires 5 or 6 sections (optional baseline + 4 paragraphs + confidence), got ${paragraphs.length}`);
    return { valid: false, errors, warnings };
  }
  if (paragraphs.length === 6 && !hasBaseline) {
    errors.push(`6-section output must start with a baseline contrast line ("A standard AI would...")`);
    return { valid: false, errors, warnings };
  }

  const offset = hasBaseline ? 1 : 0;

  if (hasBaseline) {
    const baselineLine = paragraphs[0];
    if (countSentencesInParagraph(baselineLine) > 1) {
      errors.push(`Baseline contrast line must be exactly 1 sentence — got ${countSentencesInParagraph(baselineLine)}`);
    }
  }

  const p1 = paragraphs[offset];
  if (!p1.includes(", because ")) {
    errors.push("P1 missing ', because ' connector (decision + why)");
  }
  if (p1.length < 10) {
    errors.push("P1 (decision + why) is too short");
  }
  if (countSentencesInParagraph(p1) > 1) {
    errors.push(`P1 (decision + why) must be exactly 1 sentence — got ${countSentencesInParagraph(p1)}`);
  }

  const p2 = paragraphs[offset + 1];
  if (p2.length < 10) {
    errors.push("P2 (primary risk) is too short");
  }
  if (countSentencesInParagraph(p2) > 1) {
    errors.push(`P2 (primary risk) must be exactly 1 sentence — got ${countSentencesInParagraph(p2)}`);
  }

  const p3 = paragraphs[offset + 2];
  if (!p3.toLowerCase().startsWith("this changes if ")) {
    errors.push("P3 missing 'This changes if' prefix (reversal)");
  }
  if (countSentencesInParagraph(p3) > 1) {
    errors.push(`P3 (reversal) must be exactly 1 sentence — got ${countSentencesInParagraph(p3)}`);
  }

  const p4 = paragraphs[offset + 3];
  if (p4.length < 10) {
    errors.push("P4 (action) is too short");
  }
  if (countSentencesInParagraph(p4) > 1) {
    errors.push(`P4 (action) must be exactly 1 sentence — got ${countSentencesInParagraph(p4)}`);
  }

  const confLine = paragraphs[offset + 4];
  if (!/^Confidence:\s*(High|Medium|Low)$/i.test(confLine)) {
    errors.push(`Confidence line malformed: "${confLine}"`);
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
        `Primary risk is misaligned with dominant constraint. Risk "${risk.slice(0, 80)}" does not reference dominant constraint "${constraint.slice(0, 80)}". Risk must be regenerated from constraint.`
      );
    }
  }

  const hasCausalLanguage = /\b(because|since|which|causing|leading|without|unable|cannot|fails?|threatens?|removes?|creates?|risk of|loss of|impact|consequence|result)\b/i.test(risk);
  if (!hasCausalLanguage) {
    errors.push("Primary risk must contain causal language (consequence/causal chain/impact statement)");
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
    warnings.push("Cross-validation failed — winner flipped on reversed presentation order");
  }

  if (cs.tieBreakUsed) {
    warnings.push("Tie-break rules were invoked during constraint selection");
  }

  if (cs.reselectionTriggered) {
    warnings.push(`Psych reselection occurred: ${cs.reselectionReason || "unknown reason"}`);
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
    requiredFieldsHard: validateRequiredFieldsHard(publicOutput),
    primaryRiskAlignment: validatePrimaryRiskAlignment(decisionState),
    confidenceUnified: validateConfidenceUnified(decisionState, publicOutput),
    outputAuthority: validateOutputAuthority(publicOutput),
    authorityRespect: validateAuthorityRespect(transitionsForValidator),
    userInstructionCompliance: validateUserInstructionCompliance(publicOutput, decisionState.userInstructionFlags),
    noRawPhaseNames: validateNoRawPhaseNamesInPublicOutput(publicOutput),
    notGeneric: validatePublicOutputNotGeneric(publicOutput, decisionState),
    constraintSelection: validateConstraintSelection(decisionState),
  };

  const allPassed = Object.values(results).every(r => r.valid);
  return { allPassed, results };
}
