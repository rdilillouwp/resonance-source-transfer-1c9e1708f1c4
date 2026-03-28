import type { DecisionState } from "./decision-state";

export interface CorrectedOutput {
  decision: string;
  primaryRisk: string;
  why: string;
  whatWouldMakeThisWrong: string;
  doThisNext: string;
  confidence: "High" | "Medium" | "Low";
}

export interface CorrectionResult {
  success: boolean;
  output: string | null;
  correctedFields: CorrectedOutput | null;
  corrections: string[];
  hardFail: boolean;
  hardFailReason: string | null;
}

const REQUIRED_FIELDS: (keyof DecisionState)[] = [
  "finalDecision",
  "primaryRisk",
  "dominantConstraint",
  "assumptionStatus",
  "stability",
  "pressure",
  "execution",
  "monitoring",
];

const BANNED_PHRASES = [
  "the system determined",
  "the alternative was rejected",
  "based on analysis",
  "phase \\d+ shows",
  "validator",
  "repair",
  "constraint dominance lock",
  "adversarial test",
  "monitoring layer",
  "based on the analysis",
  "the analysis shows",
  "the protocol",
  "internal assessment",
  "synthesis layer",
  "decision engine",
  "cognition layer",
  "hidden cognition",
  "phase output",
  "was rejected because it fails under the governing constraint",
  "driven by:",
  "section \\d+[a-z]?\\s*[—–-]",
  "time decay test",
  "contradiction detection",
  "marked as time-sensitive due to",
  "\\(family:\\s*\\w+",
  "flag low rigor",
  "if no measurable threshold exists",
  "decision holds\\?",
  "if degradation occurs",
  "short-term \\(0-30 days\\)",
  "mid-term \\(30-90 days\\)",
  "long-term \\(90\\+ days\\)",
  "block \\d+",
  "deployment assessment",
  "confidence level penalty",
  "penalty for lack of",
  ":\\s*-\\d+",
  "time-sensitive:\\s*marked",
  "time-sensitive:",
  "degradation penalty",
  "rigor penalty",
  "score adjustment",
  "confidence penalty",
  "quality gate",
  "gate status",
  "validation gate",
  "gate passed",
];

const BANNED_ACTION_WORDS = [
  "consider",
  "explore",
  "evaluate",
  "think about",
  "reflect on",
  "ponder",
  "contemplate",
];

const GENERIC_PHRASES = [
  "proceed with the decision and monitor key assumptions",
  "monitor for changes in core assumptions",
  "no specific reversal condition identified",
  "risk assessment pending",
  "contact support or rerun",
  "try submitting your question again",
  "analysis could not produce",
];

function validateRequiredFields(state: DecisionState): string | null {
  const missing: string[] = [];
  for (const field of REQUIRED_FIELDS) {
    const val = state[field];
    if (val === null || val === undefined) {
      missing.push(field);
    }
  }
  if (!state.finalDecision) missing.push("finalDecision (empty)");
  if (missing.length > 0) {
    return `Missing required DecisionState fields: ${missing.join(", ")}`;
  }
  return null;
}

function hasNestedParentheses(text: string): boolean {
  let depth = 0;
  for (const ch of text) {
    if (ch === "(") {
      depth++;
      if (depth > 1) return true;
    } else if (ch === ")") {
      depth = Math.max(0, depth - 1);
    }
  }
  return false;
}

function removeNestedParentheses(text: string): string {
  let result = text;
  let iterations = 0;
  while (hasNestedParentheses(result) && iterations < 10) {
    result = result.replace(/\([^()]*\)/g, "");
    iterations++;
  }
  result = result.replace(/\([^)]*$/g, "");
  result = result.replace(/^[^(]*\)/g, "");
  result = result.replace(/\(\s*\)/g, "");
  return result.replace(/\s{2,}/g, " ").replace(/\s+\./g, ".").trim();
}

function removeAllParentheses(text: string): string {
  let result = text.replace(/\([^)]*\)/g, "");
  result = result.replace(/\s{2,}/g, " ");
  result = result.replace(/\s+\./g, ".");
  result = result.replace(/^\.\s*/g, "");
  result = result.replace(/\.\s*\./g, ".");
  result = result.replace(/^[\s.,;:]+/g, "");
  return result.trim();
}

function cleanFragmentedText(text: string): string {
  let result = text;
  result = result.replace(/\.\s*\./g, ".");
  result = result.replace(/^\s*[.,;:]\s*/gm, "");
  result = result.replace(/\s{2,}/g, " ");
  result = result.replace(/\s+\./g, ".");
  result = result.replace(/^\.\s*/g, "");
  result = result.trim();
  const words = result.replace(/[.,;:!?]/g, "").split(/\s+/).filter(w => w.length > 0);
  if (words.length <= 2) {
    return "";
  }
  if (result.endsWith(".") && words.length <= 1) {
    return "";
  }
  return result;
}

const SENTENCE_KILL_PATTERNS = [
  /\(family:\s*\w+/i,
  /SECTION\s+\d+[A-Za-z]?\s*[—–-]/i,
  /(?:Short|Mid|Long)-term\s*\([^)]*\):\s*decision holds\?/i,
  /If degradation occurs/i,
  /If no measurable threshold exists/i,
  /Marked as (?:TIME-SENSITIVE|HIGH-RISK|LOW-RIGOR)/i,
  /TIME-SENSITIVE:\s*Marked/i,
  /Confidence\s+level\s+penalty/i,
  /penalty\s+for\s+lack\s+of/i,
  /:\s*-\d+\b/,
  /TIME-SENSITIVE:/i,
  /degradation penalty/i,
  /rigor penalty/i,
  /score adjustment/i,
  /confidence penalty/i,
  /quality gate/i,
  /gate status/i,
  /validation gate/i,
];

function stripBannedPhrases(text: string): string {
  let result = text;

  for (const phrase of BANNED_PHRASES) {
    const regex = new RegExp(phrase, "gi");
    if (regex.test(result)) {
      const sentences = result.split(/(?<=\.)\s+/);
      const phraseRegex = new RegExp(phrase, "gi");
      result = sentences.filter(s => !phraseRegex.test(s)).join(" ");
    }
  }

  for (const pattern of SENTENCE_KILL_PATTERNS) {
    if (pattern.test(result)) {
      const sentences = result.split(/(?<=\.)\s+/);
      result = sentences.filter(s => !pattern.test(s)).join(" ");
    }
  }

  result = result.replace(/\(family:\s*\w+\.?\s*/gi, "");
  result = result.replace(/\)\s*\./g, ".");
  result = result.replace(/SECTION\s+\d+[A-Za-z]?\s*[—–-][^\n]*/gi, "");
  result = result.replace(/-\s*(?:Short|Mid|Long)-term\s*\([^)]*\):\s*decision holds\?\s*(?:Yes|No)\s*/gi, "");
  result = result.replace(/Marked as (?:TIME-SENSITIVE|HIGH-RISK|LOW-RIGOR)[^\n]*/gi, "");
  result = result.replace(/TIME-SENSITIVE:\s*Marked[^\n.]*/gi, "");
  result = result.replace(/Confidence\s+level\s+penalty[^.]*\./gi, "");
  result = result.replace(/-\s*Trigger:\s*/g, "");
  result = result.replace(/-\s*:\s*(?:Yes|No)\s*/g, "");
  result = result.replace(/^\s*\d+\.\s+/gm, "");
  result = result.replace(/\n{3,}/g, "\n\n");
  result = result.replace(/\s{2,}/g, " ");
  result = result.replace(/^\s*[-•]\s*$/gm, "");
  result = result.replace(/^\s*$/gm, "");
  return result.trim();
}

function containsBannedPhrase(text: string): boolean {
  const lower = text.toLowerCase();
  for (const phrase of BANNED_PHRASES) {
    const regex = new RegExp(phrase, "i");
    if (regex.test(lower)) return true;
  }
  return false;
}

function containsGenericPhrase(text: string): boolean {
  const lower = text.toLowerCase();
  return GENERIC_PHRASES.some(gp => lower.includes(gp.toLowerCase()));
}

function isActionOperational(text: string): boolean {
  const lower = text.toLowerCase().trim();
  for (const banned of BANNED_ACTION_WORDS) {
    if (lower.startsWith(banned)) return false;
  }
  if (!text.trim()) return false;
  return true;
}

function isReversalConcrete(text: string): boolean {
  if (!text || text.trim().length < 10) return false;
  const lower = text.toLowerCase();
  const vaguePatterns = [
    "no specific",
    "monitor for changes",
    "things change",
    "circumstances evolve",
    "if something happens",
    "pending",
  ];
  return !vaguePatterns.some(v => lower.includes(v));
}

function isSingleRisk(text: string): boolean {
  const lines = text.split("\n").filter(l => l.trim());
  if (lines.length > 2) return false;
  const andCount = (text.match(/\band\b/gi) || []).length;
  if (andCount > 1) return false;
  const commaCount = (text.match(/,/g) || []).length;
  if (commaCount > 2) return false;
  return true;
}

function reduceToPrimaryRisk(text: string): string {
  const dashParts = text.split("—").map(s => s.trim());
  if (dashParts.length >= 2) {
    return dashParts[0];
  }
  const andParts = text.split(/\band\b/gi);
  if (andParts.length > 2) {
    return andParts[0].trim();
  }
  const commaParts = text.split(",");
  if (commaParts.length > 2) {
    return commaParts[0].trim();
  }
  return text;
}

function enforceLinearWhy(text: string): string {
  let cleaned = text.replace(/^[-•*]\s*/gm, "");
  cleaned = cleaned.replace(/^\d+\.\s*/gm, "");
  const sentences = cleaned
    .split(/[.!]\s+/)
    .map(s => s.trim())
    .filter(s => s.length > 0);

  if (sentences.length <= 3) {
    return sentences.map(s => s.endsWith(".") ? s : s + ".").join(" ");
  }
  return sentences.slice(0, 3).map(s => s.endsWith(".") ? s : s + ".").join(" ");
}

function buildCleanWhy(state: DecisionState): string {
  const parts: string[] = [];

  if (state.dominantConstraint) {
    let constraint = state.dominantConstraint;
    if (hasNestedParentheses(constraint)) {
      constraint = removeAllParentheses(constraint);
    }
    constraint = stripBannedPhrases(constraint);
    const openCount = (constraint.match(/\(/g) || []).length;
    const closeCount = (constraint.match(/\)/g) || []).length;
    if (openCount !== closeCount) {
      constraint = removeAllParentheses(constraint);
    }
    constraint = cleanFragmentedText(constraint);
    if (constraint.trim()) {
      parts.push(constraint);
    }
  }

  const criticalHolding = state.assumptionStatus.assumptions
    .filter(a => a.critical && a.status === "holding" && a.confidence !== "low")
    .slice(0, 2);

  for (const a of criticalHolding) {
    if (parts.length < 3) {
      const cleaned = stripBannedPhrases(a.text);
      if (cleaned.trim()) {
        parts.push(cleaned);
      }
    }
  }

  if (parts.length === 0 && state.activeConstraints.length > 0) {
    parts.push(state.activeConstraints[0]);
  }

  if (parts.length === 0) {
    return "The governing constraint makes alternatives non-viable under current conditions.";
  }

  let combined = parts.join(". ");
  if (!combined.endsWith(".")) combined += ".";
  return enforceLinearWhy(combined);
}

function buildCleanReversal(state: DecisionState): string {
  if (state.stability.reversalThreshold && isReversalConcrete(state.stability.reversalThreshold)) {
    return stripBannedPhrases(state.stability.reversalThreshold);
  }

  if (state.pressure.breakpoint && isReversalConcrete(state.pressure.breakpoint)) {
    return stripBannedPhrases(state.pressure.breakpoint);
  }

  if (state.pressure.criticalFailureMode && isReversalConcrete(state.pressure.criticalFailureMode)) {
    return stripBannedPhrases(state.pressure.criticalFailureMode);
  }

  const brokenAssumptions = state.assumptionStatus.assumptions
    .filter(a => a.critical && (a.status === "broken" || a.confidence === "low"));
  if (brokenAssumptions.length > 0) {
    return brokenAssumptions[0].text;
  }

  const degradingAssumptions = state.assumptionStatus.assumptions
    .filter(a => a.critical && a.status === "degrading");
  if (degradingAssumptions.length > 0) {
    return degradingAssumptions[0].text;
  }

  return "";
}

function buildCleanAction(state: DecisionState): string {
  const candidates = [
    state.execution.doThisNow,
    state.execution.doThisNext,
    ...(state.execution.criticalActions || []),
  ].filter((a): a is string => !!a && a.trim().length > 0);

  for (const candidate of candidates) {
    const cleaned = stripBannedPhrases(candidate);
    if (isActionOperational(cleaned) && !containsGenericPhrase(cleaned)) {
      return cleaned;
    }
  }

  if (state.execution.executionObjective) {
    return stripBannedPhrases(state.execution.executionObjective);
  }

  return "";
}

function buildConfidence(state: DecisionState): "High" | "Medium" | "Low" {
  const score = state.stability.confidenceScore;
  if (score !== null) {
    if (score >= 80) return "High";
    if (score >= 50) return "Medium";
    return "Low";
  }

  const volatility = state.stability.volatilityLevel;
  const pressure = state.pressure.pressureVerdict;

  if (volatility === "low" && pressure === "resilient") return "High";
  if (volatility === "high" || pressure === "fragile") return "Low";
  return "Medium";
}

function buildSingleRisk(state: DecisionState): string {
  if (state.primaryRisk) {
    let risk = stripBannedPhrases(state.primaryRisk);
    if (!isSingleRisk(risk)) {
      risk = reduceToPrimaryRisk(risk);
    }
    if (!risk.endsWith(".")) risk += ".";
    return risk;
  }

  if (state.pressure.criticalFailureMode) {
    return stripBannedPhrases(state.pressure.criticalFailureMode);
  }

  if (state.dominantConstraint) {
    return `Violation of the governing constraint: ${stripBannedPhrases(state.dominantConstraint)}`;
  }

  return "";
}

function validateAndCorrect(fields: CorrectedOutput): { valid: boolean; corrections: string[]; corrected: CorrectedOutput; ruleViolations: string[] } {
  const corrections: string[] = [];
  const ruleViolations: string[] = [];
  const corrected = { ...fields };

  if (containsBannedPhrase(corrected.why)) {
    corrected.why = stripBannedPhrases(corrected.why);
    corrections.push("WHY: removed internal language leakage");
  }

  if (containsBannedPhrase(corrected.primaryRisk)) {
    corrected.primaryRisk = stripBannedPhrases(corrected.primaryRisk);
    corrections.push("PRIMARY RISK: removed internal language leakage");
  }

  if (containsBannedPhrase(corrected.doThisNext)) {
    corrected.doThisNext = stripBannedPhrases(corrected.doThisNext);
    corrections.push("DO THIS NEXT: removed internal language leakage");
  }

  if (containsBannedPhrase(corrected.whatWouldMakeThisWrong)) {
    corrected.whatWouldMakeThisWrong = stripBannedPhrases(corrected.whatWouldMakeThisWrong);
    corrections.push("WHAT WOULD MAKE THIS WRONG: removed internal language leakage");
  }

  if (containsBannedPhrase(corrected.decision)) {
    corrected.decision = stripBannedPhrases(corrected.decision);
    corrections.push("DECISION: removed internal language leakage");
  }

  const fieldsToCheckParens: (keyof CorrectedOutput)[] = ["decision", "primaryRisk", "why", "whatWouldMakeThisWrong", "doThisNext"];
  for (const field of fieldsToCheckParens) {
    if (hasNestedParentheses(corrected[field])) {
      (corrected as any)[field] = removeNestedParentheses(corrected[field]);
      corrections.push(`${field}: removed nested parentheses`);
    }
    const opens = (corrected[field].match(/\(/g) || []).length;
    const closes = (corrected[field].match(/\)/g) || []).length;
    if (opens !== closes) {
      (corrected as any)[field] = removeAllParentheses(corrected[field]);
      corrections.push(`${field}: removed unmatched parentheses`);
    }
  }

  if (!isSingleRisk(corrected.primaryRisk)) {
    corrected.primaryRisk = reduceToPrimaryRisk(corrected.primaryRisk);
    if (!corrected.primaryRisk.endsWith(".")) corrected.primaryRisk += ".";
    corrections.push("PRIMARY RISK: reduced to single risk statement");
  }

  if (!isReversalConcrete(corrected.whatWouldMakeThisWrong)) {
    corrected.whatWouldMakeThisWrong = "";
    corrections.push("WHAT WOULD MAKE THIS WRONG: reversal condition is vague, cleared for rebuild");
    ruleViolations.push("reversalNotConcrete");
  }

  if (!isActionOperational(corrected.doThisNext)) {
    const lower = corrected.doThisNext.toLowerCase().trim();
    for (const banned of BANNED_ACTION_WORDS) {
      if (lower.startsWith(banned)) {
        corrected.doThisNext = corrected.doThisNext.replace(new RegExp(`^${banned}\\s+`, "i"), "").trim();
        if (corrected.doThisNext.length > 0) {
          corrected.doThisNext = corrected.doThisNext.charAt(0).toUpperCase() + corrected.doThisNext.slice(1);
        }
        break;
      }
    }
    if (!isActionOperational(corrected.doThisNext)) {
      corrected.doThisNext = "";
      ruleViolations.push("actionNotOperational");
    }
    corrections.push("DO THIS NEXT: rewrote non-operational action");
  }

  if (containsGenericPhrase(corrected.doThisNext)) {
    corrected.doThisNext = "";
    corrections.push("DO THIS NEXT: cleared generic filler");
    ruleViolations.push("actionGeneric");
  }

  if (containsGenericPhrase(corrected.why)) {
    corrected.why = "";
    corrections.push("WHY: cleared generic filler");
    ruleViolations.push("whyGeneric");
  }

  const whyLines = corrected.why.split(/[.!]\s+/).filter(l => l.trim());
  if (whyLines.length > 3) {
    corrected.why = enforceLinearWhy(corrected.why);
    corrections.push("WHY: enforced linear structure (max 3 sentences)");
  }

  const hasBullets = /^[-•*]\s/m.test(corrected.why);
  if (hasBullets) {
    corrected.why = corrected.why.replace(/^[-•*]\s+/gm, "").replace(/\n/g, " ").replace(/\s{2,}/g, " ").trim();
    corrected.why = enforceLinearWhy(corrected.why);
    corrections.push("WHY: removed bullet points, enforced linear prose");
  }

  const allFieldsText = `${corrected.decision}\n${corrected.primaryRisk}\n${corrected.why}\n${corrected.whatWouldMakeThisWrong}\n${corrected.doThisNext}`;
  const hasExtraSections = /^(?:TIME-SENSITIVE|CONTRADICTIONS?|MONITORING|RATIONALE|ASSUMPTIONS?|STABILITY|PRESSURE|EXECUTION|PHASE|SECTION\s+\d):/im.test(allFieldsText)
    || /SECTION\s+\d+[A-Za-z]?\s*[—–-]/i.test(allFieldsText);

  if (hasExtraSections) {
    const stripHeaders = (t: string) => {
      let r = t;
      r = r.replace(/^(?:TIME-SENSITIVE|CONTRADICTIONS?|MONITORING|RATIONALE|ASSUMPTIONS?|STABILITY|PRESSURE|EXECUTION|PHASE|SECTION\s+\d+[A-Za-z]?)[\s:—–-][^\n]*/gim, "");
      r = r.replace(/SECTION\s+\d+[A-Za-z]?\s*[—–-][^\n]*/gi, "");
      return r.trim();
    };
    corrected.decision = stripHeaders(corrected.decision);
    corrected.primaryRisk = stripHeaders(corrected.primaryRisk);
    corrected.why = stripHeaders(corrected.why);
    corrected.whatWouldMakeThisWrong = stripHeaders(corrected.whatWouldMakeThisWrong);
    corrected.doThisNext = stripHeaders(corrected.doThisNext);
    corrections.push("Removed extra section headers from output fields");
  }

  const allFieldsArr: (keyof CorrectedOutput)[] = ["decision", "primaryRisk", "why", "whatWouldMakeThisWrong", "doThisNext"];
  for (const field of allFieldsArr) {
    let val = corrected[field];
    if (/^[-•*]\s/m.test(val) && field !== "why") {
      val = val.replace(/^[-•*]\s+/gm, "").replace(/\n/g, " ").replace(/\s{2,}/g, " ").trim();
      (corrected as any)[field] = val;
      corrections.push(`${field}: removed bullet points`);
    }
  }

  const allFieldsPresent = corrected.decision.trim().length > 0
    && corrected.primaryRisk.trim().length > 0
    && corrected.why.trim().length > 0
    && corrected.whatWouldMakeThisWrong.trim().length > 0
    && corrected.doThisNext.trim().length > 0
    && corrected.confidence;

  const noLeakage = !containsBannedPhrase(corrected.decision)
    && !containsBannedPhrase(corrected.primaryRisk)
    && !containsBannedPhrase(corrected.why)
    && !containsBannedPhrase(corrected.whatWouldMakeThisWrong)
    && !containsBannedPhrase(corrected.doThisNext);

  const noNestedParens = !hasNestedParentheses(corrected.decision)
    && !hasNestedParentheses(corrected.primaryRisk)
    && !hasNestedParentheses(corrected.why)
    && !hasNestedParentheses(corrected.whatWouldMakeThisWrong)
    && !hasNestedParentheses(corrected.doThisNext);

  const riskIsSingle = isSingleRisk(corrected.primaryRisk);
  const actionIsOperational = corrected.doThisNext.trim().length === 0 || isActionOperational(corrected.doThisNext);
  const noBullets = !/^[-•*]\s/m.test(corrected.why);
  const noExtraHeaders = !/^(?:TIME-SENSITIVE|CONTRADICTIONS?|MONITORING|RATIONALE|ASSUMPTIONS?|STABILITY|PRESSURE|EXECUTION|PHASE):/im.test(
    `${corrected.decision}\n${corrected.primaryRisk}\n${corrected.why}\n${corrected.whatWouldMakeThisWrong}\n${corrected.doThisNext}`
  );

  const valid = !!allFieldsPresent && noLeakage && noNestedParens && riskIsSingle
    && actionIsOperational && noBullets && noExtraHeaders && ruleViolations.length === 0;

  return { valid, corrections, corrected, ruleViolations };
}

function formatOutput(fields: CorrectedOutput): string {
  return [
    "DECISION:",
    fields.decision,
    "",
    "PRIMARY RISK:",
    fields.primaryRisk,
    "",
    "WHY:",
    fields.why,
    "",
    "WHAT WOULD MAKE THIS WRONG:",
    fields.whatWouldMakeThisWrong,
    "",
    "DO THIS NEXT:",
    fields.doThisNext,
    "",
    "CONFIDENCE:",
    fields.confidence,
  ].join("\n");
}

function attemptReversalRecovery(state: DecisionState): string {
  if (state.pressure.breakpoint && isReversalConcrete(state.pressure.breakpoint)) {
    return stripBannedPhrases(state.pressure.breakpoint);
  }
  if (state.pressure.criticalFailureMode && isReversalConcrete(stripBannedPhrases(state.pressure.criticalFailureMode))) {
    return stripBannedPhrases(state.pressure.criticalFailureMode);
  }
  const degrading = state.assumptionStatus.assumptions.filter(a => a.critical && a.status === "degrading");
  if (degrading.length > 0) {
    return stripBannedPhrases(degrading[0].text);
  }
  const broken = state.assumptionStatus.assumptions.filter(a => a.critical && a.status === "broken");
  if (broken.length > 0) {
    return stripBannedPhrases(broken[0].text);
  }
  if (state.monitoring.alertConditions.length > 0) {
    return stripBannedPhrases(state.monitoring.alertConditions[0]);
  }
  return "";
}

function attemptActionRecovery(state: DecisionState): string {
  const candidates = [
    state.execution.doThisNext,
    state.execution.doThisNow,
    ...state.execution.criticalActions,
    state.execution.executionObjective,
  ].filter((a): a is string => !!a && a.trim().length > 0);

  for (const c of candidates) {
    let cleaned = stripBannedPhrases(c);
    for (const banned of BANNED_ACTION_WORDS) {
      if (cleaned.toLowerCase().startsWith(banned)) {
        cleaned = cleaned.replace(new RegExp(`^${banned}\\s+`, "i"), "").trim();
        if (cleaned.length > 0) {
          cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
        }
      }
    }
    if (isActionOperational(cleaned) && !containsGenericPhrase(cleaned) && !containsBannedPhrase(cleaned)) {
      return cleaned;
    }
  }
  return "";
}

function attemptWhyRecovery(state: DecisionState): string {
  const parts: string[] = [];
  if (state.dominantConstraint) {
    let c = stripBannedPhrases(state.dominantConstraint);
    c = removeAllParentheses(c);
    c = cleanFragmentedText(c);
    if (c) parts.push(c);
  }
  for (const a of state.activeConstraints) {
    const cleaned = stripBannedPhrases(a);
    if (cleaned && !containsBannedPhrase(cleaned)) {
      parts.push(cleaned);
      break;
    }
  }
  if (parts.length === 0) {
    for (const a of state.assumptionStatus.assumptions.filter(x => x.critical && x.status === "holding")) {
      const cleaned = stripBannedPhrases(a.text);
      if (cleaned && !containsBannedPhrase(cleaned)) {
        parts.push(cleaned);
        if (parts.length >= 2) break;
      }
    }
  }
  if (parts.length === 0) return "";
  let combined = parts.join(". ");
  if (!combined.endsWith(".")) combined += ".";
  return enforceLinearWhy(combined);
}

export function applySynthesisCorrectionLayer(state: DecisionState): CorrectionResult {
  const fieldError = validateRequiredFields(state);
  if (fieldError) {
    console.error("[SYNTHESIS-CORRECTION] Hard fail —", fieldError);
    return {
      success: false,
      output: null,
      correctedFields: null,
      corrections: [],
      hardFail: true,
      hardFailReason: fieldError,
    };
  }

  const raw: CorrectedOutput = {
    decision: (state.finalDecision || "").trim(),
    primaryRisk: buildSingleRisk(state),
    why: buildCleanWhy(state),
    whatWouldMakeThisWrong: buildCleanReversal(state),
    doThisNext: buildCleanAction(state),
    confidence: buildConfidence(state),
  };

  const MAX_PASSES = 3;
  let current = { ...raw };
  const allCorrections: string[] = [];
  let lastRuleViolations: string[] = [];

  for (let pass = 0; pass < MAX_PASSES; pass++) {
    if (!current.whatWouldMakeThisWrong.trim()) {
      current.whatWouldMakeThisWrong = attemptReversalRecovery(state);
      if (current.whatWouldMakeThisWrong) {
        allCorrections.push("WHAT WOULD MAKE THIS WRONG: recovered from fallback source");
      }
    }
    if (!current.doThisNext.trim()) {
      current.doThisNext = attemptActionRecovery(state);
      if (current.doThisNext) {
        allCorrections.push("DO THIS NEXT: recovered from fallback source");
      }
    }
    if (!current.why.trim()) {
      current.why = attemptWhyRecovery(state);
      if (current.why) {
        allCorrections.push("WHY: recovered from fallback source");
      }
    }

    const result = validateAndCorrect(current);
    allCorrections.push(...result.corrections);
    current = result.corrected;
    lastRuleViolations = result.ruleViolations;

    if (result.valid && result.corrections.length === 0) {
      break;
    }

    if (pass === MAX_PASSES - 1 && !result.valid) {
      const emptyFields: string[] = [];
      if (!current.decision.trim()) emptyFields.push("decision");
      if (!current.primaryRisk.trim()) emptyFields.push("primaryRisk");
      if (!current.why.trim()) emptyFields.push("why");
      if (!current.whatWouldMakeThisWrong.trim()) emptyFields.push("whatWouldMakeThisWrong");
      if (!current.doThisNext.trim()) emptyFields.push("doThisNext");

      if (emptyFields.length > 0) {
        console.error("[SYNTHESIS-CORRECTION] Hard fail — could not resolve empty fields:", emptyFields);
        return {
          success: false,
          output: null,
          correctedFields: null,
          corrections: allCorrections,
          hardFail: true,
          hardFailReason: `Unresolvable empty fields after ${MAX_PASSES} correction passes: ${emptyFields.join(", ")}`,
        };
      }

      if (lastRuleViolations.length > 0) {
        console.error("[SYNTHESIS-CORRECTION] Hard fail — unresolved rule violations:", lastRuleViolations);
        return {
          success: false,
          output: null,
          correctedFields: null,
          corrections: allCorrections,
          hardFail: true,
          hardFailReason: `Unresolved rule violations after ${MAX_PASSES} correction passes: ${lastRuleViolations.join(", ")}`,
        };
      }
    }
  }

  const output = formatOutput(current);

  if (allCorrections.length > 0) {
    console.log(`[SYNTHESIS-CORRECTION] Applied ${allCorrections.length} corrections:`, allCorrections);
  }

  return {
    success: true,
    output,
    correctedFields: current,
    corrections: allCorrections,
    hardFail: false,
    hardFailReason: null,
  };
}

export function buildCorrectionLayerErrorOutput(reason: string): string {
  return [
    "DECISION:",
    "Analysis could not produce a verified output.",
    "",
    "PRIMARY RISK:",
    "Output verification failed — the analysis ran but could not be structured.",
    "",
    "WHY:",
    reason,
    "",
    "WHAT WOULD MAKE THIS WRONG:",
    "Rerunning the analysis with clearer input may resolve this.",
    "",
    "DO THIS NEXT:",
    "Resubmit your question with more specific context.",
    "",
    "CONFIDENCE:",
    "Low",
  ].join("\n");
}
