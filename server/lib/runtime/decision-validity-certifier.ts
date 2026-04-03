// DECISION VALIDITY CERTIFIER
// Replaces binary perfection-based certification with a 4-gate decision-validity model.
// Certifies outputs that are materially useful, grounded, and decision-capable.
// Does not expose internal phases, scoring internals, or architecture details.

// ─────────────────────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────────────────────

export type CertificationStatus =
  | "certified"
  | "certified_with_warning"
  | "not_certified";

export type CertificationWarningCode =
  | "weak_decision_clarity"
  | "weak_dominant_constraint"
  | "weak_reversal_condition"
  | "weak_actionability";

// Internal-only quality flags — never exposed to users
export type InternalQualityFlag =
  | "weak_adversarial_effect"
  | "buried_decision"
  | "overlong_reasoning"
  | "malformed_risk"
  | "decision_mode_divergence";

export type AdversarialImpactLevel = "strong" | "adequate" | "weak";

// Internal diagnostic: measures whether adversarial processing hardened visible sections.
// These are heuristics, not claims of perfect truth detection.
export interface AdversarialImpactDiagnostics {
  whySpecificityStrength: boolean;
  reversalPrecisionStrength: boolean;
  confidenceCalibrationStrength: boolean;
  passedCount: number;
  impactLevel: AdversarialImpactLevel;
  internalNotes: string[];
}

export interface DecisionCertificationInput {
  finalAnswer?: string;
  dominantConstraint?: string;
  reversalCondition?: string;
  nextAction?: string;
  reasoningSummary?: string;
  userFacts?: string[];
  // Optional: full parsed output for adversarial impact evaluation
  parsedOutput?: ParsedDecisionOutput;
}

export interface DecisionCertificationDiagnostics {
  decisionClarity: boolean;
  dominantConstraintValidity: boolean;
  reversalConditionExists: boolean;
  actionability: boolean;
  logicalContradiction: boolean;
  factualConflict: boolean;
  incoherentOutput: boolean;
  passedGateCount: number;
  warningCodes: CertificationWarningCode[];
}

// Extended diagnostics: adds adversarial impact and internal quality flags
export interface ExtendedCertificationDiagnostics extends DecisionCertificationDiagnostics {
  adversarialImpact?: AdversarialImpactDiagnostics;
  internalQualityFlags?: InternalQualityFlag[];
}

export interface DecisionCertificationResult {
  status: CertificationStatus;
  publicMessage: string;
  warningCodes?: CertificationWarningCode[];
  diagnostics: ExtendedCertificationDiagnostics;
}

// ─────────────────────────────────────────────────────────────────────────────
// GATE IMPLEMENTATIONS
// ─────────────────────────────────────────────────────────────────────────────

const HEDGE_PATTERNS = [
  /\bit depends\b/i,
  /\bultimately up to you\b/i,
  /\bonly you can decide\b/i,
  /\byou'll have to decide\b/i,
  /\bweigh your options\b/i,
  /\bconsider both\b/i,
  /\bon one hand.*on the other\b/is,
  /\bpros and cons\b/i,
  /\bcould go either way\b/i,
  /\bthere is no right answer\b/i,
  /\bno single right answer\b/i,
];

const GENERIC_CONSTRAINT_PATTERNS = [
  /^(financial|personal|family|career|health|various factors?|multiple factors?|many factors?)$/i,
  /^(your situation|circumstances|context|considerations?)$/i,
];

const OBSERVABLE_REVERSAL_PATTERNS = [
  /\b\d+\s*%/,
  /\b\d+\s*(month|week|day|hour|year)s?\b/i,
  /\b(grade|score|rate|salary|income|revenue|profit|loss)\s+(improve|increase|decrease|drop|rise|fall|exceed|reach)/i,
  /\b(therapy|medical|clinical|professional)\s+report/i,
  /\b(stabilize|resolved|recovered|demonstrate|verify|confirm|document)\b/i,
  /\bwithin\s+\d+/i,
  /\bat least\s+\d+/i,
  /\bmore than\s+\d+/i,
  /\bless than\s+\d+/i,
  /\b(stops?|starts?|achieves?|completes?|finishes?|reaches?|exceeds?)\b/i,
];

const VAGUE_REVERSAL_PATTERNS = [
  /^(if circumstances change|if things change|if the situation changes?|when things improve|if you feel differently)\.?$/i,
];

const CONCRETE_ACTION_VERBS = [
  /\b(schedule|contact|call|email|meet|send|submit|apply|sign|review|complete|update|create|build|implement|launch|hire|fire|cancel|confirm|book|reserve|register|file|notify|ask|request)\b/i,
];

const ABSTRACT_ACTION_PATTERNS = [
  /^(reflect|think|consider|evaluate|ponder|contemplate|assess|explore options)[\s.]*$/i,
  /^talk to someone[\s.]*$/i,
  /^seek advice[\s.]*$/i,
];

function checkDecisionClarity(finalAnswer?: string): boolean {
  if (!finalAnswer || finalAnswer.trim().length < 15) return false;
  const text = finalAnswer.trim();
  if (HEDGE_PATTERNS.some(p => p.test(text))) return false;
  if (text.endsWith("?")) return false;
  return true;
}

function checkDominantConstraintValidity(
  dominantConstraint?: string,
  finalAnswer?: string,
  reasoningSummary?: string,
): boolean {
  if (!dominantConstraint || dominantConstraint.trim().length < 10) return false;
  const dc = dominantConstraint.trim();
  if (GENERIC_CONSTRAINT_PATTERNS.some(p => p.test(dc))) return false;
  // Constraint must be specific enough to drive a decision (> 10 chars, not just a category label)
  if (dc.split(" ").length < 3) return false;
  // If reasoning summary exists, verify constraint appears in it or is directionally consistent
  if (reasoningSummary && reasoningSummary.trim().length > 20) {
    const constraintWords = dc.toLowerCase().split(/\s+/).filter(w => w.length > 4);
    const summaryLower = reasoningSummary.toLowerCase();
    const anyWordPresent = constraintWords.some(w => summaryLower.includes(w));
    if (!anyWordPresent) return false;
  }
  return true;
}

function checkReversalCondition(reversalCondition?: string): boolean {
  if (!reversalCondition || reversalCondition.trim().length < 15) return false;
  const text = reversalCondition.trim();
  if (VAGUE_REVERSAL_PATTERNS.some(p => p.test(text))) return false;
  if (OBSERVABLE_REVERSAL_PATTERNS.some(p => p.test(text))) return true;
  // Accept if it mentions named entities (proper nouns, specific conditions) even without numbers
  if (text.split(" ").length >= 8) return true;
  return false;
}

function checkActionability(nextAction?: string): boolean {
  if (!nextAction || nextAction.trim().length < 10) return false;
  const text = nextAction.trim();
  if (ABSTRACT_ACTION_PATTERNS.some(p => p.test(text))) return false;
  if (CONCRETE_ACTION_VERBS.some(p => p.test(text))) return true;
  // Accept if it mentions a timeframe alongside a specific noun
  if (/\b\d+\s*(hour|day|week|month)s?\b/i.test(text) && text.split(" ").length >= 5) return true;
  // Accept if it names a specific person/role/organization to interact with
  if (/\b(counselor|therapist|doctor|lawyer|manager|advisor|accountant|consultant|director|officer|team)\b/i.test(text)) return true;
  return false;
}

function checkLogicalContradiction(input: DecisionCertificationInput): boolean {
  const { finalAnswer, dominantConstraint, reasoningSummary } = input;
  if (!finalAnswer || !dominantConstraint) return false;

  const answerLower = finalAnswer.toLowerCase();
  const constraintLower = dominantConstraint.toLowerCase();
  const reasoningLower = (reasoningSummary || "").toLowerCase();

  // Detect affirmative answer + blocking constraint
  const answerAffirmative = /\b(take|accept|proceed|go|yes|do it|move forward|pursue)\b/.test(answerLower);
  const answerNegative = /\b(stay|decline|reject|don'?t|wait|hold|no|avoid|skip)\b/.test(answerLower);

  // If reasoning explicitly says to do the opposite of the recommendation, that's a contradiction
  if (reasoningLower.includes("do not") && answerAffirmative && reasoningLower.includes("take")) return false; // ambiguous
  if (reasoningLower.includes("therefore stay") && answerAffirmative) return true;
  if (reasoningLower.includes("therefore proceed") && answerNegative) return true;
  if (reasoningLower.includes("therefore accept") && answerNegative) return true;
  if (reasoningLower.includes("therefore decline") && answerAffirmative) return true;

  // If the reasoning summary explicitly concludes the opposite
  const reasoningAffirmative = /\b(therefore|thus|hence|conclusion|recommends?|proceed|take it|accept it)\b/.test(reasoningLower);
  const reasoningNegative = /\b(therefore|thus|hence|conclusion|recommends?|decline|stay|avoid|don'?t)\b/.test(reasoningLower);

  if (answerAffirmative && reasoningNegative && !reasoningAffirmative) return true;
  if (answerNegative && reasoningAffirmative && !reasoningNegative) return true;

  return false;
}

function checkFactualConflict(input: DecisionCertificationInput): boolean {
  const { userFacts, finalAnswer, reasoningSummary } = input;
  if (!userFacts || userFacts.length === 0) return false;
  if (!finalAnswer) return false;

  const outputText = `${finalAnswer} ${reasoningSummary || ""}`.toLowerCase();

  // Only flag very clear conflicts: user stated X but output assumes not-X
  for (const fact of userFacts) {
    const factLower = fact.toLowerCase();
    // Example: user said "I have no savings" but output recommends "use your savings"
    if (factLower.includes("no savings") && outputText.includes("use your savings")) return true;
    if (factLower.includes("no children") && outputText.includes("child") && outputText.includes("must prioritize")) return true;
    if (factLower.includes("already decided") && outputText.includes("do not")) return true;
  }
  return false;
}

function checkIncoherentOutput(input: DecisionCertificationInput): boolean {
  const { finalAnswer, dominantConstraint, reversalCondition, nextAction } = input;
  const allFields = [finalAnswer, dominantConstraint, reversalCondition, nextAction].filter(Boolean);
  if (allFields.length === 0) return true;

  const combined = allFields.join(" ").trim();
  if (combined.length < 30) return true;

  // Detect obvious error/placeholder text
  if (/\b(TODO|PLACEHOLDER|\[DECISION\]|\[FILL IN\]|Error:|undefined|null)\b/.test(combined)) return true;

  // Detect fragmented/broken output (all fields are single words or fragments)
  const avgFieldLength = allFields.reduce((sum, f) => sum + (f?.length || 0), 0) / allFields.length;
  if (avgFieldLength < 8) return true;

  return false;
}

// ─────────────────────────────────────────────────────────────────────────────
// ADVERSARIAL IMPACT EVALUATION (INTERNAL DIAGNOSTIC ONLY)
// Measures whether adversarial processing materially hardened the visible output.
// These are heuristics — not claims of perfect truth detection.
// Never exposed to users. Does NOT affect certification status.
// ─────────────────────────────────────────────────────────────────────────────

const WHY_CAUSAL_PATTERNS = [
  /\bbecause\b/i,
  /\btherefore\b/i,
  /\bwhich means\b/i,
  /\bas a result\b/i,
  /\bthis is why\b/i,
  /\bspecifically\b/i,
  /\bconsequently\b/i,
  /\bleads to\b/i,
  /\bforces\b/i,
  /\bprevents\b/i,
  /\bcauses\b/i,
  /\bdrives\b/i,
];

const WHY_ALTERNATIVE_DEFEAT_PATTERNS = [
  /\balternative\b/i,
  /\binstead\b/i,
  /\brather than\b/i,
  /\bunlike\b/i,
  /\bthe other option\b/i,
  /\bthe competing\b/i,
  /\bthe losing\b/i,
  /\bwould require\b/i,
  /\bwhereas\b/i,
  /\bby contrast\b/i,
];

const OBSERVABLE_REVERSAL_PATTERNS_IMPACT = [
  /\b\d+\s*%/,
  /\b\d+\s*(month|week|day|hour|year)s?\b/i,
  /\b(grade|score|rate|salary|income|revenue|profit|loss)\s+(improve|increase|decrease|drop|rise|fall|exceed|reach)/i,
  /\b(stabilize|resolved|recovered|demonstrate|verify|confirm|document)\b/i,
  /\bwithin\s+\d+/i,
  /\bat least\s+\d+/i,
  /\bmore than\s+\d+/i,
  /\bless than\s+\d+/i,
  /\b(stops?|starts?|achieves?|completes?|reaches?|exceeds?)\b/i,
  /\bif\s+\w+\s+(confirms?|shows?|demonstrates?|proves?|drops?|reaches?|exceeds?|falls?)\b/i,
];

const VAGUE_REVERSAL_PATTERNS_IMPACT = [
  /^(if circumstances change|if things change|if the situation changes?|when things improve|if you feel differently)\.?$/i,
  /^(depends on how|it depends|things might|might change).*$/i,
];

const CONFIDENCE_UNCERTAINTY_LANGUAGE = [
  /\buncertain\b/i,
  /\bunclear\b/i,
  /\bdepends\b/i,
  /\bmight\b/i,
  /\bcould be\b/i,
  /\bpossibly\b/i,
  /\bnot enough information\b/i,
  /\blimited information\b/i,
  /\bsignificant risk\b/i,
  /\bhigh uncertainty\b/i,
];

function evaluateWhySpecificity(why: string, decision: string): { pass: boolean; notes: string[] } {
  const notes: string[] = [];
  if (!why || why.trim().length < 60) {
    notes.push("Why section too short to evaluate specificity");
    return { pass: false, notes };
  }

  const hasCausalLanguage = WHY_CAUSAL_PATTERNS.some(p => p.test(why));
  const hasAlternativeDefeat = WHY_ALTERNATIVE_DEFEAT_PATTERNS.some(p => p.test(why));

  // Check that Why doesn't just restate the decision with synonyms
  const normalizeCore = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
  const normWhy = normalizeCore(why.substring(0, 80));
  const normDec = normalizeCore(decision.substring(0, 80));
  const decisionWords = normDec.split(" ").filter(w => w.length > 4);
  const whyOverlapCount = decisionWords.filter(w => normWhy.includes(w)).length;
  const isGenericRestatement = decisionWords.length > 0 && (whyOverlapCount / decisionWords.length) > 0.7;

  if (!hasCausalLanguage) notes.push("Why lacks causal language (because, therefore, which means, etc.)");
  if (!hasAlternativeDefeat) notes.push("Why does not reference defeating the alternative");
  if (isGenericRestatement) notes.push("Why appears to restate the decision without additional reasoning");

  const pass = hasCausalLanguage && hasAlternativeDefeat && !isGenericRestatement;
  return { pass, notes };
}

function evaluateReversalPrecision(reversal: string): { pass: boolean; notes: string[] } {
  const notes: string[] = [];
  if (!reversal || reversal.trim().length < 20) {
    notes.push("Reversal condition too short to evaluate precision");
    return { pass: false, notes };
  }

  if (VAGUE_REVERSAL_PATTERNS_IMPACT.some(p => p.test(reversal.trim()))) {
    notes.push("Reversal condition is vague or circular");
    return { pass: false, notes };
  }

  const hasObservable = OBSERVABLE_REVERSAL_PATTERNS_IMPACT.some(p => p.test(reversal));
  if (!hasObservable && reversal.split(" ").length < 10) {
    notes.push("Reversal lacks observable or measurable conditions");
    return { pass: false, notes };
  }

  if (reversal.split(" ").length >= 10 || hasObservable) {
    return { pass: true, notes };
  }

  notes.push("Reversal condition does not reach falsifiability threshold");
  return { pass: false, notes };
}

function evaluateConfidenceCalibration(confidence: string, why: string, reversal: string): { pass: boolean; notes: string[] } {
  const notes: string[] = [];
  if (!confidence) {
    notes.push("Confidence field absent — cannot evaluate calibration");
    return { pass: false, notes };
  }

  const label = confidence.toLowerCase().trim();
  const combinedText = `${why} ${reversal}`;

  const hasUncertaintyLanguage = CONFIDENCE_UNCERTAINTY_LANGUAGE.some(p => p.test(combinedText));
  const hasHedgingInWhy = /\bit depends\b|\bcould go\b|\bnot certain\b/i.test(why);

  if (label === "high") {
    if (hasUncertaintyLanguage && hasHedgingInWhy) {
      notes.push("Confidence is High but Why/reversal contain significant uncertainty language");
      return { pass: false, notes };
    }
    if (why.split(" ").length < 15) {
      notes.push("Confidence is High but Why section is too thin to support it");
      return { pass: false, notes };
    }
    return { pass: true, notes };
  }

  if (label === "low") {
    if (!hasUncertaintyLanguage) {
      notes.push("Confidence is Low but reasoning does not reflect uncertainty");
      return { pass: false, notes };
    }
    return { pass: true, notes };
  }

  if (label === "medium") {
    // Medium is acceptable unless it looks completely default (empty why + generic reversal)
    if (why.split(" ").length < 8 && reversal.split(" ").length < 5) {
      notes.push("Confidence appears defaulted to Medium — both Why and reversal are minimal");
      return { pass: false, notes };
    }
    return { pass: true, notes };
  }

  notes.push(`Unrecognized confidence label: ${confidence}`);
  return { pass: false, notes };
}

export function evaluateAdversarialImpact(parsed: ParsedDecisionOutput): AdversarialImpactDiagnostics {
  const allNotes: string[] = [];

  const whyResult = evaluateWhySpecificity(parsed.reasoningSummary, parsed.finalAnswer);
  allNotes.push(...whyResult.notes);

  const reversalResult = evaluateReversalPrecision(parsed.reversalCondition);
  allNotes.push(...reversalResult.notes);

  const confidenceResult = evaluateConfidenceCalibration(parsed.confidence, parsed.reasoningSummary, parsed.reversalCondition);
  allNotes.push(...confidenceResult.notes);

  const passedCount = [whyResult.pass, reversalResult.pass, confidenceResult.pass].filter(Boolean).length;

  let impactLevel: AdversarialImpactLevel;
  if (passedCount === 3) impactLevel = "strong";
  else if (passedCount === 2) impactLevel = "adequate";
  else impactLevel = "weak";

  return {
    whySpecificityStrength: whyResult.pass,
    reversalPrecisionStrength: reversalResult.pass,
    confidenceCalibrationStrength: confidenceResult.pass,
    passedCount,
    impactLevel,
    internalNotes: allNotes,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// DECISION INVARIANCE HELPER
// Checks whether two decision outputs reach the same material conclusion.
// For use when multiple render surfaces exist. Logs divergence internally.
// ─────────────────────────────────────────────────────────────────────────────

const DIRECTION_TERMS = {
  proceed: /\b(take|accept|proceed|move forward|go ahead|pursue|do it|say yes)\b/i,
  decline: /\b(stay|decline|reject|don't|wait|hold|avoid|skip|no|say no|don't take)\b/i,
};

export function compareDecisionInvariance(a: string, b: string): boolean {
  const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
  const normA = normalize(a.substring(0, 200));
  const normB = normalize(b.substring(0, 200));

  const aProceed = DIRECTION_TERMS.proceed.test(normA);
  const aDecline = DIRECTION_TERMS.decline.test(normA);
  const bProceed = DIRECTION_TERMS.proceed.test(normB);
  const bDecline = DIRECTION_TERMS.decline.test(normB);

  // Both lean the same direction → invariant
  if (aProceed && bProceed) return true;
  if (aDecline && bDecline) return true;

  // Opposite directions → divergent
  if (aProceed && bDecline) return false;
  if (aDecline && bProceed) return false;

  // Neither has strong direction signal → treat as invariant (inconclusive)
  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN CERTIFIER
// ─────────────────────────────────────────────────────────────────────────────

export function certifyDecisionOutput(input: DecisionCertificationInput): DecisionCertificationResult {
  const decisionClarity = checkDecisionClarity(input.finalAnswer);
  const dominantConstraintValidity = checkDominantConstraintValidity(
    input.dominantConstraint,
    input.finalAnswer,
    input.reasoningSummary,
  );
  const reversalConditionExists = checkReversalCondition(input.reversalCondition);
  const actionability = checkActionability(input.nextAction);

  const logicalContradiction = checkLogicalContradiction(input);
  const factualConflict = checkFactualConflict(input);
  const incoherentOutput = checkIncoherentOutput(input);

  const passedGateCount = [
    decisionClarity,
    dominantConstraintValidity,
    reversalConditionExists,
    actionability,
  ].filter(Boolean).length;

  const warningCodes: CertificationWarningCode[] = [];
  if (!decisionClarity) warningCodes.push("weak_decision_clarity");
  if (!dominantConstraintValidity) warningCodes.push("weak_dominant_constraint");
  if (!reversalConditionExists) warningCodes.push("weak_reversal_condition");
  if (!actionability) warningCodes.push("weak_actionability");

  const hardFailOverride = logicalContradiction || factualConflict || incoherentOutput;

  let status: CertificationStatus;
  let publicMessage: string;

  if (hardFailOverride) {
    status = "not_certified";
    publicMessage = "This answer is not certified because the decision structure is not strong enough yet.";
  } else if (passedGateCount === 4) {
    status = "certified";
    publicMessage = "This answer is certified as decision-usable.";
  } else if (passedGateCount === 3) {
    status = "certified_with_warning";
    publicMessage = "This answer is certified as decision-usable, with one identified weakness.";
  } else {
    status = "not_certified";
    publicMessage = "This answer is not certified because the decision structure is not strong enough yet.";
  }

  // Developer-only diagnostics — never exposed to users
  const diagnostics: ExtendedCertificationDiagnostics = {
    decisionClarity,
    dominantConstraintValidity,
    reversalConditionExists,
    actionability,
    logicalContradiction,
    factualConflict,
    incoherentOutput,
    passedGateCount,
    warningCodes,
  };

  // Secondary quality diagnostic: adversarial impact (does NOT affect certification status)
  if (input.parsedOutput) {
    const adversarialImpact = evaluateAdversarialImpact(input.parsedOutput);
    diagnostics.adversarialImpact = adversarialImpact;

    const internalQualityFlags: InternalQualityFlag[] = [];
    if (adversarialImpact.impactLevel === "weak") {
      internalQualityFlags.push("weak_adversarial_effect");
      console.log(
        `[VALIDITY-CERT] Adversarial impact: WEAK (${adversarialImpact.passedCount}/3) — ` +
        `adversarial processing did not materially harden visible reasoning. ` +
        `Notes: ${adversarialImpact.internalNotes.join("; ")}`
      );
    } else {
      console.log(
        `[VALIDITY-CERT] Adversarial impact: ${adversarialImpact.impactLevel.toUpperCase()} ` +
        `(${adversarialImpact.passedCount}/3)`
      );
    }

    if (internalQualityFlags.length > 0) {
      diagnostics.internalQualityFlags = internalQualityFlags;
    }
  }

  const result: DecisionCertificationResult = {
    status,
    publicMessage,
    diagnostics,
  };

  if (status === "certified_with_warning") {
    result.warningCodes = warningCodes;
  }

  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC OUTPUT PARSER
// Extracts structured fields from the formatted publicDecisionOutput string
// ─────────────────────────────────────────────────────────────────────────────

export interface ParsedDecisionOutput {
  finalAnswer: string;
  reasoningSummary: string;
  mainRisk: string;
  reversalCondition: string;
  nextAction: string;
  dominantConstraint: string;
  confidence: string;
}

export function parsePublicDecisionOutput(output: string): ParsedDecisionOutput {
  const lines = output.split("\n");
  const sections: Record<string, string[]> = {};
  let currentSection = "";

  const SECTION_HEADERS: Record<string, string> = {
    "Decision": "decision",
    "Why this is the right call": "why",
    "Main risk": "mainRisk",
    "What would change the answer": "reversalCondition",
    "What to do next": "nextAction",
    "Decision signal": "decisionSignal",
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const matchedHeader = Object.keys(SECTION_HEADERS).find(h => trimmed === h);
    if (matchedHeader) {
      currentSection = SECTION_HEADERS[matchedHeader];
      sections[currentSection] = [];
    } else if (currentSection && trimmed.length > 0) {
      if (!sections[currentSection]) sections[currentSection] = [];
      sections[currentSection].push(trimmed);
    }
  }

  const get = (key: string) => (sections[key] || []).join(" ").trim();

  // Extract dominant constraint from Decision signal section
  const signalLines = sections["decisionSignal"] || [];
  let dominantConstraint = "";
  let confidence = "";
  for (const sl of signalLines) {
    if (sl.startsWith("Dominant constraint:")) {
      dominantConstraint = sl.replace("Dominant constraint:", "").trim();
    }
    if (sl.startsWith("Confidence:")) {
      confidence = sl.replace("Confidence:", "").trim();
    }
  }

  return {
    finalAnswer: get("decision"),
    reasoningSummary: get("why"),
    mainRisk: get("mainRisk"),
    reversalCondition: get("reversalCondition"),
    nextAction: get("nextAction"),
    dominantConstraint,
    confidence,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// CONVENIENCE: build input from parsed output + user input
// ─────────────────────────────────────────────────────────────────────────────

export function buildCertificationInput(
  parsed: ParsedDecisionOutput,
  userInput?: string,
): DecisionCertificationInput {
  return {
    finalAnswer: parsed.finalAnswer || undefined,
    dominantConstraint: parsed.dominantConstraint || undefined,
    reversalCondition: parsed.reversalCondition || undefined,
    nextAction: parsed.nextAction || undefined,
    reasoningSummary: parsed.reasoningSummary || undefined,
    userFacts: userInput ? [userInput] : [],
    parsedOutput: parsed,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC STATUS LABELS (for UI rendering)
// ─────────────────────────────────────────────────────────────────────────────

export function getPublicStatusLabel(status: CertificationStatus): string {
  switch (status) {
    case "certified": return "CERTIFIED";
    case "certified_with_warning": return "CERTIFIED_WITH_WARNING";
    case "not_certified": return "NOT_CERTIFIED";
  }
}
