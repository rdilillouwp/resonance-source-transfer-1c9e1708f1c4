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

export interface DecisionCertificationInput {
  finalAnswer?: string;
  dominantConstraint?: string;
  reversalCondition?: string;
  nextAction?: string;
  reasoningSummary?: string;
  userFacts?: string[];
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

export interface DecisionCertificationResult {
  status: CertificationStatus;
  publicMessage: string;
  warningCodes?: CertificationWarningCode[];
  diagnostics: DecisionCertificationDiagnostics;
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
  const diagnostics: DecisionCertificationDiagnostics = {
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
