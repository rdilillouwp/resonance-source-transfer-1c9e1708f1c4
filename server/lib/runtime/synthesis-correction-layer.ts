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
  validationFlags?: ValidationFlags;
}

interface ValidationFlags {
  incompleteDecisionState: boolean;
  missingFields: string[];
  downstreamCorrectionsExecuted: boolean;
  finalOutputBlocked: boolean;
  finalBlockReason: string | null;
}

const BANNED_INTERNAL_PHRASES = [
  "the system determined",
  "the alternative was rejected",
  "based on analysis",
  "phase \\d+ shows",
  "validator",
  "repair",
  "constraint dominance lock",
  "constraint dominance",
  "adversarial test",
  "adversarial pressure",
  "adversarial simulation",
  "monitoring layer",
  "based on the analysis",
  "the analysis shows",
  "the protocol",
  "internal assessment",
  "internal logic",
  "internal state",
  "synthesis layer",
  "decision engine",
  "cognition layer",
  "hidden cognition",
  "phase output",
  "phase \\d",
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
  "the system",
  "this analysis",
  "our analysis",
  "the analysis",
  "this protocol",
  "the protocol",
  "monitoring layer",
  "mode \\d+",
  "why logic layer",
  "validation flag",
  "incompleteDecisionState",
  "trust gate",
  "correction layer",
  "enforcement layer",
  "logic correctness",
];

const BANNED_ACTION_WORDS = [
  "consider",
  "explore",
  "evaluate",
  "think about",
  "reflect on",
  "ponder",
  "contemplate",
  "improve",
  "optimize",
  "strengthen",
  "focus on",
  "fortify",
  "review",
  "assess",
  "analyze",
  "maintain employment",
  "maintain the job",
  "maintain your",
  "maintain current",
  "monitor progress",
  "stay focused",
  "dedicate time",
];

const VAGUE_ACTION_NOUNS = [
  "progress",
  "situation",
  "things",
  "growth",
  "results",
  "outcomes",
  "performance",
  "status",
  "efforts",
  "approach",
];

const GENERIC_PHRASES = [
  "proceed with the decision and monitor key assumptions",
  "monitor for changes in core assumptions",
  "no specific reversal condition identified",
  "risk assessment pending",
  "contact support or rerun",
  "try submitting your question again",
  "analysis could not produce",
  "it depends",
  "there are several",
  "important to note",
  "various factors",
  "in general",
  "typically",
  "generally",
  "in this situation",
  "it is safer",
  "more stable",
  "usually",
];

const REVERSAL_BANNED_WORDS = [
  "significant",
  "meaningful",
  "likely",
  "could",
  "might",
  "improves",
  "worsens",
];

const WHY_BANNED_LANGUAGE = [
  "generally",
  "in this situation",
  "it is safer",
  "more stable",
  "typically",
  "usually",
];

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
  /Mode\s+\d+:/i,
  /\*\*SECTION\s+\d+/i,
  /RATIONALE\s*\(CONDENSED/i,
  /CONDENSED\s+CORE\)/i,
];

function validateInputState(state: DecisionState): ValidationFlags {
  const missing: string[] = [];

  if (!state.finalDecision) missing.push("finalDecision");
  if (!state.primaryRisk) missing.push("primaryRisk");
  if (!state.dominantConstraint) missing.push("dominantConstraint");

  const hasKeyFacts = state.assumptionStatus.assumptions.length > 0 || state.activeConstraints.length > 0;
  if (!hasKeyFacts) missing.push("keyFacts (no assumptions or constraints)");

  const hasFailureTrigger = !!(state.stability.reversalThreshold || state.pressure.breakpoint || state.pressure.criticalFailureMode
    || state.assumptionStatus.assumptions.some(a => a.critical && (a.status === "broken" || a.status === "degrading"))
    || state.monitoring.alertConditions.length > 0);
  if (!hasFailureTrigger) missing.push("failureTrigger (no reversal threshold, breakpoint, or alert condition)");

  const hasAction = !!(state.execution.doThisNow || state.execution.doThisNext
    || state.execution.criticalActions.length > 0 || state.execution.executionObjective);
  if (!hasAction) missing.push("executionAction (no doThisNow, doThisNext, or criticalActions)");

  return {
    incompleteDecisionState: missing.length > 0,
    missingFields: missing,
    downstreamCorrectionsExecuted: false,
    finalOutputBlocked: false,
    finalBlockReason: null,
  };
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
  if (words.length <= 2) return "";
  return result;
}

function stripBannedPhrases(text: string): string {
  let result = text;

  for (const phrase of BANNED_INTERNAL_PHRASES) {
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
  result = result.replace(/^[-•*\s:]+/, "");
  result = result.replace(/\*\*/g, "");
  return result.trim();
}

function containsBannedPhrase(text: string): boolean {
  for (const phrase of BANNED_INTERNAL_PHRASES) {
    const regex = new RegExp(phrase, "i");
    if (regex.test(text)) return true;
  }
  return false;
}

function containsGenericPhrase(text: string): boolean {
  const lower = text.toLowerCase();
  return GENERIC_PHRASES.some(gp => lower.includes(gp.toLowerCase()));
}

function fixUnmatchedParens(text: string): string {
  const opens = (text.match(/\(/g) || []).length;
  const closes = (text.match(/\)/g) || []).length;
  if (opens !== closes) return removeAllParentheses(text);
  if (hasNestedParentheses(text)) return removeNestedParentheses(text);
  return text;
}

function hasDuplicatedPhrases(text: string): boolean {
  const sentences = text.split(/[.!?]\s+/).map(s => s.trim().toLowerCase()).filter(s => s.length > 10);
  const seen = new Set<string>();
  for (const s of sentences) {
    if (seen.has(s)) return true;
    seen.add(s);
  }
  return false;
}

function removeDuplicatedPhrases(text: string): string {
  const sentences = text.split(/(?<=[.!?])\s+/);
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const s of sentences) {
    const key = s.trim().toLowerCase();
    if (!seen.has(key) && key.length > 0) {
      seen.add(key);
      unique.push(s.trim());
    }
  }
  return unique.join(" ");
}

const HEDGING_WORDS = [
  "consider", "might", "could", "possibly", "potentially", "perhaps",
  "it depends", "generally", "typically", "usually", "in most cases",
];

const CONJUNCTION_LIST_PATTERN = /\b(?:because of|due to)\s+[^,]+,\s+[^,]+,?\s+and\s+/i;

function countSentences(text: string): number {
  if (!text.trim()) return 0;
  return text.split(/[.!?]+\s+/).filter(s => s.trim().length > 3).length
    + (text.trim().match(/[.!?]$/) ? 0 : 0)
    || (text.trim().length > 3 ? 1 : 0);
}

function enforceSingleSentence(text: string): string {
  if (!text.trim()) return "";
  const sentences = text.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 3);
  if (sentences.length <= 1) return text;
  // Hard gate: multi-sentence input is rejected. Callers must regenerate from DecisionState.
  return "";
}

function validateDecisiveness(decision: string): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const lower = decision.toLowerCase();

  for (const hedge of HEDGING_WORDS) {
    if (lower.includes(hedge)) {
      reasons.push(`hedging word: '${hedge}'`);
    }
  }

  if (/\bif\s+\w/.test(lower)) {
    reasons.push("conditional phrasing ('if X then Y')");
  }

  return { valid: reasons.length === 0, reasons };
}

function removeHedgingFromDecision(decision: string): string {
  let cleaned = decision;
  for (const hedge of HEDGING_WORDS) {
    cleaned = cleaned.replace(new RegExp(`\\b${hedge}\\b`, "gi"), "").replace(/\s{2,}/g, " ");
  }
  cleaned = cleaned.replace(/\bif\s+[^,]+,\s*/gi, "");
  return cleaned.trim();
}

function validateWhyIsSingleDriver(why: string): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (CONJUNCTION_LIST_PATTERN.test(why)) {
    reasons.push("conjunction creates list in WHY");
  }
  const clauses = why.split(/[,;]\s*(?:and|or)\b/i);
  if (clauses.length > 1) {
    reasons.push(`WHY joins ${clauses.length} independent clauses with and/or — must be single driver`);
  }
  const listPattern = /\b(?:and|or)\b.*\b(?:and|or)\b/i;
  if (listPattern.test(why)) {
    reasons.push("WHY contains multiple and/or connectors suggesting a list of drivers");
  }
  return { valid: reasons.length === 0, reasons };
}

function validateDecision(decision: string): { valid: boolean; reason: string } {
  if (!decision.trim()) return { valid: false, reason: "empty" };

  const lower = decision.toLowerCase();
  if (/\bif\b/.test(lower)) return { valid: false, reason: "contains conditional 'if'" };
  if (/\bunless\b/.test(lower)) return { valid: false, reason: "contains 'unless'" };
  if (/\bbut\b/.test(lower)) return { valid: false, reason: "contains 'but'" };
  if (/\bmight\b/.test(lower)) return { valid: false, reason: "contains 'might'" };
  if (decision.includes(";")) return { valid: false, reason: "contains semicolons (multiple actions)" };

  const sentences = decision.split(/[.!?]\s+/).filter(s => s.trim().length > 0);
  if (sentences.length > 1) return { valid: false, reason: "contains multiple directives" };

  const decisiveness = validateDecisiveness(decision);
  if (!decisiveness.valid) return { valid: false, reason: decisiveness.reasons[0] };

  return { valid: true, reason: "" };
}

function rewriteDecision(decision: string): string {
  let fixed = decision;
  fixed = fixed.replace(/;[^;]*/g, "");
  fixed = fixed.replace(/\bif\b[^,.]*[,.]\s*/gi, "");
  fixed = fixed.replace(/\bunless\b[^,.]*[,.]\s*/gi, "");
  fixed = removeHedgingFromDecision(fixed);
  fixed = fixed.replace(/\s{2,}/g, " ").trim();
  if (!fixed.endsWith(".")) fixed += ".";
  const sentences = fixed.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 5);
  if (sentences.length > 1) fixed = sentences[0];
  return fixed.trim();
}

function validatePrimaryRisk(risk: string, dominantConstraint: string | null, userInput?: string): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!risk.trim()) { reasons.push("empty"); return { valid: false, reasons }; }

  const lines = risk.split("\n").filter(l => l.trim());
  if (lines.length > 2) reasons.push("multiple independent risks (multiline)");

  const andCount = (risk.match(/\band\b/gi) || []).length;
  if (andCount > 1) reasons.push("multiple independent risks (excess 'and')");

  const lower = risk.toLowerCase();
  const abstractTerms = ["uncertainty", "timing", "general risk"];
  for (const t of abstractTerms) {
    if (lower.includes(t) && risk.split(/\s+/).length < 10) reasons.push(`abstract risk term: '${t}'`);
  }

  if (dominantConstraint) {
    let cleanedConstraint = dominantConstraint.replace(/\([^)]*$/, "").replace(/\([^)]*\)/g, "").trim();
    const constraintWords = cleanedConstraint.toLowerCase().replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 3);
    const riskLower = risk.toLowerCase();
    if (constraintWords.length >= 2) {
      const overlap = constraintWords.filter(w => riskLower.includes(w));
      if (overlap.length === 0) {
        reasons.push("misaligned with dominant constraint");
      }
    }
  }

  if (userInput && userInput.trim()) {
    const inputNumbers = (userInput.match(/\$?[\d,]+k?/gi) || []).map(n => n.replace(/[$,]/g, "").toLowerCase());
    const inputSpecifics = userInput.toLowerCase().match(/\b(child|kid|son|daughter|spouse|partner|wife|husband|\d+[- ]year[- ]old|\d+\s*(?:years?|months?|weeks?)|school|behavioral|company|startup|role|position|leadership)\b/gi) || [];
    const riskLower = risk.toLowerCase();
    const hasInputNumber = inputNumbers.some(n => riskLower.includes(n));
    const hasInputSpecific = inputSpecifics.some(s => riskLower.includes(s.toLowerCase()));
    if (!hasInputNumber && !hasInputSpecific) {
      reasons.push("risk contains no scenario-specific facts from user input (no numbers, names, or details)");
    }
  }

  return { valid: reasons.length === 0, reasons };
}

function validateRiskWhoWhatWhen(risk: string): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const lower = risk.toLowerCase();

  const hasWho = /\b(you|your|family|dependents?|children|kids?|child|partner|spouse|household|team|employees?|customers?|clients?|co-?founder|investors?|stakeholders?|son|daughter)\b/i.test(lower);
  if (!hasWho) reasons.push("missing WHO is impacted");

  const hasWhat = /\b(lose|losing|loss|miss|missing|forfeit|drain|exhaust|deplete|cut|reduce|eliminate|destroy|collapse|fail|break|end|terminate|expire|default|burn|gap|shortfall|deficit|insolvency|bankrupt|evict|foreclose|suffer|struggle|decline|worsen|deteriorate|destabilize|disrupt|jeopardize|compromise|undermine|neglect|abandon|sacrifice|risk|erode|damage|harm|hurt|impact|strain|overwhelm|regress|stagnate|lack|unable|without|cannot)\b/i.test(lower);
  if (!hasWhat) reasons.push("missing WHAT breaks");

  const hasWhen = /\b(within|before|after|by|during|in\s+\d|over\s+\d|\d+\s*(?:days?|weeks?|months?|years?)|immediately|today|tomorrow|this\s+(?:week|month|quarter|year)|next\s+(?:week|month|quarter|year)|once|when|until|as soon as|now|right now|currently|at this point|meantime|meanwhile|while|if\s+\w+\s+(?:leave|change|switch|quit|take|accept|start)|already|ongoing|transition|period|phase|stage|critical\s+time|formative|window)\b/i.test(lower);
  if (!hasWhen && hasWho && hasWhat) {
    // WHEN is soft — if WHO and WHAT are present and risk is specific, allow it
  } else if (!hasWhen) {
    reasons.push("missing WHEN it happens");
  }

  const GENERIC_RISK_PATTERNS = [
    /you risk financial instability/i,
    /risk.*that impacts your family/i,
    /creating.*adverse outcome/i,
    /risk of adverse outcome/i,
    /you face financial risk/i,
    /financial consequences/i,
    /^loss of (?:stable |current )?income\b/i,
    /threatens (?:your )?(?:family'?s? )?financial (?:dependency|stability|security)/i,
  ];
  for (const p of GENERIC_RISK_PATTERNS) {
    if (p.test(lower)) {
      reasons.push("generic risk phrasing without situation-specific anchor");
      break;
    }
  }

  return { valid: reasons.length === 0, reasons };
}

function validateReversalGrounding(reversal: string, state: DecisionState): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const userInput = state.metadata.userInput || "";
  const lower = reversal.toLowerCase();

  const hasNumber = /\d/.test(reversal);
  const hasBinaryEvent = /\b(lose|fired|laid off|shut down|closes|dies|leaves|quits|ends|expires|terminates|drops below|falls below|reaches|exceeds|offered|receives?|secures?|lands?|gets?\s+(?:a|an|the)|signs?|accepts?|hires?)\b/i.test(lower);
  const hasObservableEvent = /\b(job\s+(?:loss|offer)|health\s+event|funding\s+(?:round|secured)|revenue\s+(?:hits?|reaches)|contract\s+(?:signed|expires?)|market\s+(?:crash|shift)|competitor|customer|client|partner|marriage|divorce|birth|death|graduation|retirement|promotion|demotion|relocation)\b/i.test(lower);

  if (!hasNumber && !hasBinaryEvent && !hasObservableEvent) {
    reasons.push("not grounded — no input number, binary event, or observable event category");
  }

  if (hasNumber && userInput.trim()) {
    const inputNumbers = (userInput.match(/\d[\d,.]*/g) || []).map(n => n.replace(/,/g, ""));
    const reversalNumbers = (reversal.match(/\d[\d,.]*/g) || []).map(n => n.replace(/,/g, ""));
    for (const rn of reversalNumbers) {
      const isFromInput = inputNumbers.some(inn => inn === rn);
      if (!isFromInput) {
        reasons.push(`fabricated number: '${rn}' not found in user input`);
      }
    }
  }

  if (userInput.trim()) {
    const inputLower = userInput.toLowerCase();
    const reversalKeywords = lower.replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4);
    const inputKeywords = inputLower.replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4);
    const overlap = reversalKeywords.filter(w => inputKeywords.includes(w));

    const stateKeywords = [
      state.dominantConstraint || "",
      state.primaryRisk || "",
      state.stability.reversalThreshold || "",
      ...state.assumptionStatus.assumptions.map(a => a.text),
    ].join(" ").toLowerCase().replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4);

    const stateOverlap = reversalKeywords.filter(w => stateKeywords.includes(w));

    if (overlap.length === 0 && stateOverlap.length === 0 && reversalKeywords.length > 3) {
      reasons.push("reversal does not reference any input data or state facts");
    }
  }

  return { valid: reasons.length === 0, reasons };
}

function stripFabricatedNumbers(text: string, state: DecisionState): string {
  if (!text.trim()) return "";
  const userInput = state.metadata.userInput || "";
  const inputNumbers = (userInput.match(/\d[\d,.]*/g) || []).map(n => n.replace(/,/g, ""));

  let result = text;
  const reversalNumbers = (text.match(/\$?\d[\d,.]*%?/g) || []);
  for (const rn of reversalNumbers) {
    const rawNum = rn.replace(/[$,%]/g, "").replace(/,/g, "");
    const isFromInput = inputNumbers.some(inn => inn === rawNum);
    if (!isFromInput) {
      result = result.replace(new RegExp(rn.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*", "g"), "");
    }
  }
  result = result.replace(/\s{2,}/g, " ").replace(/\s+([.,;:!?])/g, "$1").trim();
  if (result.endsWith(" or") || result.endsWith(" and")) result = result.slice(0, -3).trim();
  if (!result.endsWith(".") && result.length > 0) result += ".";
  return result;
}

function reduceToPrimaryRisk(text: string): string {
  const dashParts = text.split("—").map(s => s.trim());
  if (dashParts.length >= 2 && dashParts[0].length > 15) return dashParts.slice(0, 2).join(" — ");
  const sentences = text.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 5);
  if (sentences.length > 2) return sentences.slice(0, 2).join(" ");
  return text;
}

function validateSentenceCompleteness(sentence: string): { valid: boolean; reason: string } {
  const trimmed = sentence.trim();
  if (!trimmed) return { valid: false, reason: "empty sentence" };

  const words = trimmed.replace(/[.,;:!?]/g, "").split(/\s+/).filter(w => w.length > 0);
  if (words.length < 6) return { valid: false, reason: `sentence too short (${words.length} words, need ≥6)` };

  if (!trimmed.endsWith(".") && !trimmed.endsWith("!") && !trimmed.endsWith("?")) {
    return { valid: false, reason: "sentence does not end with punctuation" };
  }

  const hasFiniteVerb = /\b(is|are|was|were|has|have|had|do|does|did|will|would|could|should|can|may|might|shall|must|need|provides?|creates?|removes?|makes?|means?|leads?|causes?|requires?|lacks?|fails?|prevents?|supports?|allows?|ensures?|generates?|produces?|exceeds?|maintains?|secures?|remains?|exists?|contains?|operates?|reduces?|increases?|depends?|functions?|covers?|threatens?|undermines?|eliminates?|establishes?|exposes?|forces?|limits?|triggers?|blocks?|breaks?|damages?|risks?|drains?|exhausts?|sustains?|guarantees?|protects?|stabilizes?|satisfies?|meets?|builds?|runs?|achieves?|delivers?|changes?|affects?|impacts?)\b/i.test(trimmed);
  if (!hasFiniteVerb) return { valid: false, reason: "no verb detected" };

  const isNounPhrase = /^[A-Z][a-z]+\s+(exhaustion|failure|collapse|breakdown|loss|inability|uncertainty|risk|absence|shortage|deficiency|decline|deterioration|erosion|degradation)\b/i.test(trimmed);
  const hasCommaSplice = /,\s*(unable|lacking|failing|missing|without|causing|creating|leading|resulting|making)\b/i.test(trimmed);
  if (isNounPhrase && hasCommaSplice) return { valid: false, reason: "comma-spliced fragment (noun phrase + participial)" };

  const hasSubject = /\b(the|a|an|this|that|it|its|they|their|we|our|you|your|he|she|his|her|i|my|who|which|what|current|existing|startup|job|employment|income|savings|family|company|business|market|revenue|capital|salary|dependents?|children|kids|partner|spouse|risk|decision|alternative|constraint|condition|situation|opportunity|position|role|account|budget|debt|loan|mortgage|rent|expenses?|costs?|payments?|investments?)\b/i.test(trimmed);
  if (!hasSubject) return { valid: false, reason: "no subject detected" };

  return { valid: true, reason: "" };
}

function validateCausalChain(why: string, dominantConstraint: string | null): { valid: boolean; reason: string } {
  const sentences = why.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 3);
  if (sentences.length < 2) return { valid: false, reason: "causal chain requires at least 2 sentences" };

  const causalMarkers = /\b(because|since|which\s+(?:creates?|causes?|means?|leads?|results?|prevents?|removes?|makes?)|therefore|as a result|consequently|so\s+that|without|due to|inability|unable|cannot|does not|do not|lacks?|fails?|threatens?|removes?|creates?\s+a\s+(?:high|significant|real)|introduces?\s+(?:unacceptable|significant|critical)|running out|exhaustion|will not|would not|carries?\s+(?:unacceptable|significant))\b/i;
  const allText = sentences.join(" ");
  if (!causalMarkers.test(allText)) {
    return { valid: false, reason: "no causal connector found (missing condition→consequence link)" };
  }

  return { valid: true, reason: "" };
}

function validateWhy(why: string, dominantConstraint: string | null, decision: string): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!why.trim()) { reasons.push("empty"); return { valid: false, reasons }; }

  const sentences = why.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 3);
  if (sentences.length > 1) reasons.push("too many sentences (max 1)");

  for (const s of sentences) {
    const check = validateSentenceCompleteness(s);
    if (!check.valid) reasons.push(`sentence fragment: ${check.reason}`);
  }

  for (const banned of WHY_BANNED_LANGUAGE) {
    if (why.toLowerCase().includes(banned)) reasons.push(`banned language: '${banned}'`);
  }

  const singleDriverCheck = validateWhyIsSingleDriver(why);
  if (!singleDriverCheck.valid) {
    reasons.push(...singleDriverCheck.reasons);
  }

  // Post-sentence-gate: WHY must align to dominantConstraint — single-driver assertion check
  if (dominantConstraint && dominantConstraint.trim()) {
    const normalizedWhy = why.toLowerCase().replace(/[^a-z0-9\s]/g, "").trim();
    const normalizedDominant = dominantConstraint.toLowerCase().replace(/[^a-z0-9\s]/g, "").trim();
    // WHY must contain or substantially overlap the dominant constraint text
    const dominantWords = normalizedDominant.split(/\s+/).filter(w => w.length > 4);
    const matchCount = dominantWords.filter(w => normalizedWhy.includes(w)).length;
    const overlapRatio = dominantWords.length > 0 ? matchCount / dominantWords.length : 1;
    if (overlapRatio < 0.4) {
      reasons.push("WHY does not align to dominantConstraint — must use dominant constraint verbatim");
    }
  }

  return { valid: reasons.length === 0, reasons };
}

function expandToCompleteSentence(fragment: string, prefix: string): string {
  const cleaned = fragment.trim().replace(/\.$/, "");
  const words = cleaned.split(/\s+/).filter(w => w.length > 0);
  if (words.length >= 6) {
    const check = validateSentenceCompleteness(cleaned + ".");
    if (check.valid) return cleaned;
  }
  return `${prefix} ${cleaned.charAt(0).toLowerCase()}${cleaned.slice(1)}`;
}

function buildConditionConsequenceSentence(state: DecisionState): string {
  const failureMode = state.pressure.criticalFailureMode
    ? stripBannedPhrases(state.pressure.criticalFailureMode) : "";
  const criticalHolding = state.assumptionStatus.assumptions
    .filter(a => a.critical && a.status === "holding" && a.confidence !== "low");

  if (failureMode.trim()) {
    const cleaned = fixUnmatchedParens(failureMode);
    const check = validateSentenceCompleteness(cleaned.endsWith(".") ? cleaned : cleaned + ".");
    if (check.valid) {
      const causalTest = /\b(which|because|since|creating|causing|leading|without|cannot|lacks?|fails?|running out|exhaustion|removes?|threatens?|creates?\s+a\s+(?:high|real))\b/i.test(cleaned);
      if (causalTest) return cleaned;
      return expandToCompleteSentence(cleaned, "This creates a risk of");
    }
    const words = cleaned.split(/\s+/).filter(w => w.length > 0);
    if (words.length >= 3) {
      return expandToCompleteSentence(cleaned, "This creates a risk of");
    }
  }

  if (criticalHolding.length > 0) {
    const assumption = stripBannedPhrases(criticalHolding[0].text);
    if (assumption.trim()) {
      const check = validateSentenceCompleteness(assumption.endsWith(".") ? assumption : assumption + ".");
      if (check.valid) return assumption;
      return expandToCompleteSentence(assumption, "Without this,");
    }
  }

  if (state.primaryRisk) {
    const riskCleaned = stripBannedPhrases(state.primaryRisk);
    const riskFixed = fixUnmatchedParens(riskCleaned);
    if (riskFixed.trim() && riskFixed.split(/\s+/).length >= 6) {
      return riskFixed.split(/[—]/).slice(0, 1).join("").trim();
    }
  }

  return "";
}

function buildConflictSentence(state: DecisionState): string {
  if (state.rejectedAlternative) {
    let cleaned = stripBannedPhrases(state.rejectedAlternative);
    cleaned = cleaned.split("\n").filter(l => l.trim() && !l.trim().startsWith("-") && !l.trim().startsWith("•")).join(" ").trim();
    if (cleaned.trim()) {
      const hasCausal = /\b(because|since|fails?|risk|without|unable|cannot|lacks?|threatens?|removes?|creates?|does not|do not|destabilizes?|jeopardizes?|undermines?)\b/i.test(cleaned);
      if (hasCausal) {
        const check = validateSentenceCompleteness(cleaned.endsWith(".") ? cleaned : cleaned + ".");
        if (check.valid) return cleaned;
        return expandToCompleteSentence(cleaned, "The alternative fails because");
      }
      const tail = cleaned.charAt(0).toLowerCase() + cleaned.slice(1).replace(/\.$/, "");
      const sentence = `The alternative — ${tail} — introduces unacceptable risk to dependents`;
      const check = validateSentenceCompleteness(sentence + ".");
      if (check.valid) return sentence;
      return `The alternative fails because it would ${tail}`;
    }
  }

  if (state.pressure.criticalFailureMode && state.stability.reversalThreshold) {
    const reversal = stripBannedPhrases(state.stability.reversalThreshold);
    if (reversal.trim()) {
      return `Until ${reversal.charAt(0).toLowerCase()}${reversal.slice(1).replace(/\.$/, "")}, the alternative carries unacceptable risk`;
    }
  }

  return "";
}

function cleanAndValidateSentence(text: string, prefix: string): string | null {
  const lines = text.split("\n").map(l => l.replace(/^[-•*\s]+/, "").trim()).filter(l => l.length > 3);
  const firstLine = lines[0] || text;
  let cleaned = stripBannedPhrases(firstLine);
  cleaned = fixUnmatchedParens(cleaned);
  cleaned = cleanFragmentedText(cleaned);
  cleaned = cleaned.replace(/^\d+\.\s*/, "");
  if (!cleaned.trim() || containsBannedPhrase(cleaned)) return null;

  const expanded = expandToCompleteSentence(cleaned, prefix);
  const withPeriod = expanded.endsWith(".") ? expanded : expanded + ".";
  const check = validateSentenceCompleteness(withPeriod);
  if (!check.valid) return null;
  return expanded;
}

function buildStructuredWhy(state: DecisionState): string {
  const selectionDominant = state.constraintSelection?.dominant;
  if (selectionDominant && selectionDominant.trim().length > 15) {
    let raw = selectionDominant.trim();
    raw = raw.replace(/\s*\(family:\s*\w+\)\s*/gi, " ").trim();
    raw = raw.replace(/\s*\(score:\s*\d+\)\s*/gi, " ").trim();
    raw = raw.replace(/^[-•*]\s*/, "").trim();
    const conjunctionSplit = raw.split(/[,;]\s*(?:and|or)\b/i);
    if (conjunctionSplit.length > 1) {
      raw = conjunctionSplit[0].trim();
    }
    const multiAndOr = /\b(?:and|or)\b.*\b(?:and|or)\b/i;
    if (multiAndOr.test(raw)) {
      raw = raw.split(/\b(?:and|or)\b/i)[0].trim();
    }
    if (countSentences(raw) <= 1 && raw.length > 15) {
      let result = stripBannedPhrases(raw);
      if (result.trim().length > 10) {
        if (!result.endsWith(".") && !result.endsWith("!") && !result.endsWith("?")) result += ".";
        return result;
      }
    }
  }

  if (state.why && state.why.trim().length > 10) {
    let cleaned = state.why.trim();
    cleaned = cleaned.replace(/\s*\(family:\s*\w+\)\s*/gi, " ").trim();
    cleaned = cleaned.replace(/\s*\(score:\s*\d+\)\s*/gi, " ").trim();
    cleaned = cleaned.replace(/^[-•*]\s*/, "").trim();
    const conjSplit = cleaned.split(/[,;]\s*(?:and|or)\b/i);
    if (conjSplit.length > 1) cleaned = conjSplit[0].trim();
    const whySentences = cleaned.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 3);
    if (whySentences.length > 0) {
      let firstSentence = stripBannedPhrases(whySentences[0].trim());
      const multiAO = /\b(?:and|or)\b.*\b(?:and|or)\b/i;
      if (multiAO.test(firstSentence)) {
        firstSentence = firstSentence.split(/\b(?:and|or)\b/i)[0].trim();
      }
      if (firstSentence.trim().length > 10) {
        let result = firstSentence;
        if (!result.endsWith(".") && !result.endsWith("!") && !result.endsWith("?")) result += ".";
        return result;
      }
    }
  }

  if (!state.dominantConstraint) return "";

  let raw = state.dominantConstraint.trim();
  if (!raw) return "";

  raw = raw.replace(/\s*\(family:\s*\w+\)\s*/gi, " ").trim();
  raw = raw.replace(/\s*\(score:\s*\d+\)\s*/gi, " ").trim();
  raw = raw.replace(/^[-•*]\s*/, "").trim();

  if (raw.length < 15 && state.finalDecision) {
    const decision = state.finalDecision.trim();
    return `${raw} requires ${decision.charAt(0).toLowerCase()}${decision.slice(1)}`.replace(/\.\s*$/, "") + ".";
  }

  if (countSentences(raw) > 1) {
    console.warn("[CORRECTION] buildStructuredWhy: dominantConstraint multi-sentence — hard-gated, returning empty");
    return "";
  }

  let result = stripBannedPhrases(raw);
  if (!result.trim()) return "";
  if (!result.endsWith(".") && !result.endsWith("!") && !result.endsWith("?")) result += ".";
  return result;
}

function enforceLinearWhy(text: string): string {
  let cleaned = text.replace(/^[-•*]\s*/gm, "");
  cleaned = cleaned.replace(/^\d+\.\s*/gm, "");
  const sentences = cleaned
    .split(/[.!]\s+/)
    .map(s => s.trim())
    .filter(s => s.length > 3);

  if (sentences.length === 0) return "";
  const first = sentences[0];
  return first.endsWith(".") ? first : first + ".";
}

function validateReversal(text: string): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!text.trim()) { reasons.push("empty"); return { valid: false, reasons }; }

  const lower = text.toLowerCase();
  for (const banned of REVERSAL_BANNED_WORDS) {
    if (lower.includes(banned)) reasons.push(`banned vague word: '${banned}'`);
  }

  const hasNumber = /\d/.test(text);
  const hasBinaryEvent = /\b(lose|fired|laid off|shut down|closes|dies|leaves|quits|ends|expires|terminates|drops below|falls below|reaches|exceeds)\b/i.test(text);
  if (!hasNumber && !hasBinaryEvent) reasons.push("not concrete (no number or binary event)");

  return { valid: reasons.length === 0, reasons };
}

function cleanReversal(text: string): string {
  let cleaned = text;
  for (const banned of REVERSAL_BANNED_WORDS) {
    cleaned = cleaned.replace(new RegExp(`\\b${banned}\\b`, "gi"), "").replace(/\s{2,}/g, " ");
  }
  return cleaned.trim();
}

function buildConstraintAnchoredRisk(state: DecisionState): string {
  const dominant = state.constraintSelection?.dominant || state.dominantConstraint || "";
  const decision = state.finalDecision || "";
  const userInput = state.metadata.userInput || "";

  if (!dominant.trim() || !decision.trim()) return "";

  let cleanDominant = dominant.replace(/[\u201c\u201d\u2018\u2019]/g, "").replace(/^[-•*]\s*/, "").replace(/\s*\(family:\s*\w+\)\s*/gi, " ").replace(/\s*\(score:\s*\d+\)\s*/gi, " ").trim();
  const conjSplit = cleanDominant.split(/[,;]\s*(?:and|or)\b/i);
  if (conjSplit.length > 1) cleanDominant = conjSplit[0].trim();

  const inputFacts: string[] = [];
  const incomeMatch = userInput.match(/\$[\d,]+k?\s*(?:a\s+year|annually|per\s+year|salary|income)/i);
  if (incomeMatch) inputFacts.push(incomeMatch[0]);
  const savingsMatch = userInput.match(/\$[\d,]+k?\s*(?:in\s+savings|saved)/i);
  if (savingsMatch) inputFacts.push(savingsMatch[0]);
  const expenseMatch = userInput.match(/\$[\d,]+\s*(?:monthly|expenses|per\s+month)/i);
  if (expenseMatch) inputFacts.push(expenseMatch[0]);
  const childMatch = userInput.match(/\d+-year-old\s+child/i);
  if (childMatch) inputFacts.push(childMatch[0]);

  const factAnchor = inputFacts.length > 0 ? ` (${inputFacts[0]})` : "";

  if (/\b(child|kid|son|daughter|depend|behavioral|parental|develop)/i.test(cleanDominant)) {
    return `Violating ${cleanDominant} would destabilize the family structure${factAnchor}, creating irreversible harm to dependent wellbeing.`;
  }
  if (/\b(income|salary|financial|savings|expense|money)/i.test(cleanDominant)) {
    return `Losing the income anchor${factAnchor} would breach ${cleanDominant}, triggering cascading financial exposure for the household.`;
  }

  return `If ${cleanDominant} is violated${factAnchor}, ${decision.charAt(0).toLowerCase()}${decision.slice(1).replace(/\.\s*$/, "")} fails — creating risk of adverse outcome.`;
}

function buildReversal(state: DecisionState): string {
  const candidates = [
    state.stability.reversalThreshold,
    state.pressure.breakpoint,
    state.pressure.criticalFailureMode,
  ].filter((c): c is string => !!c && c.trim().length > 0);

  for (const c of candidates) {
    const cleaned = stripBannedPhrases(c);
    if (cleaned.trim().length >= 10) return cleaned;
  }

  const critical = state.assumptionStatus.assumptions
    .filter(a => a.critical && (a.status === "broken" || a.status === "degrading" || a.confidence === "low"));
  if (critical.length > 0) return stripBannedPhrases(critical[0].text);

  if (state.monitoring.alertConditions.length > 0) return stripBannedPhrases(state.monitoring.alertConditions[0]);

  return "";
}

function actionProducesTangibleOutput(text: string): boolean {
  const lower = text.toLowerCase();

  const hasDeliverable = /\b(customers?|clients?|users?|contracts?|agreements?|proposals?|documents?|reports?|emails?|calls?|meetings?|appointments?|interviews?|applications?|listings?|invoices?|budgets?|accounts?|plans?|schedules?|spreadsheets?|presentations?|prototypes?|demos?|payments?|orders?|subscriptions?|leads?|referrals?|tickets?|reservations?|bookings?)\b/i.test(lower);
  const hasNumber = /\d/.test(text);
  const hasMeasurable = /\b(cut|reduce|increase|save|earn|spend|secure|close|sign|deliver|complete|finish|submit|send|file|book|schedule|automate|cancel|negotiate|register|enroll|deposit|transfer|withdraw|hire|fire|assign|delegate|ship|publish|release|launch|deploy)\b/i.test(lower);
  const hasThreshold = /\b(by\s+\d|at\s+least|no\s+more\s+than|minimum|maximum|under|over|below|above)\b/i.test(lower);

  return (hasDeliverable || hasNumber || hasThreshold) && hasMeasurable || (hasNumber && hasDeliverable);
}

function detectFakeCompliance(text: string): boolean {
  const lower = text.toLowerCase();
  for (const vague of VAGUE_ACTION_NOUNS) {
    const pattern = new RegExp(`\\b(evaluate|review|assess|track|monitor|check|ensure|maintain|observe)\\s+(?:\\w+\\s+)?${vague}\\b`, "i");
    if (pattern.test(lower)) return true;
  }

  const onlyVague = VAGUE_ACTION_NOUNS.some(v => {
    const objectPattern = new RegExp(`^\\w+\\s+(?:the\\s+)?${v}[\\s.]*$`, "i");
    return objectPattern.test(lower.trim());
  });
  if (onlyVague) return true;

  return false;
}

function validateAction(text: string): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!text.trim()) { reasons.push("empty"); return { valid: false, reasons }; }

  const lower = text.toLowerCase().trim();
  for (const banned of BANNED_ACTION_WORDS) {
    if (lower.startsWith(banned)) reasons.push(`starts with banned word: '${banned}'`);
  }

  for (const banned of BANNED_ACTION_WORDS) {
    const pattern = new RegExp(`\\b${banned}\\b`, "i");
    if (pattern.test(lower) && !lower.startsWith(banned)) {
      reasons.push(`contains banned verb: '${banned}'`);
    }
  }

  const firstWord = text.trim().split(/\s+/)[0];
  const isVerb = /^[A-Z][a-z]{2,}/.test(firstWord);
  if (!isVerb) {
    reasons.push("does not start with an action verb");
  }

  const hasTimeOrMeasure = /\d/.test(text) || /\b(today|tomorrow|this week|next week|within|by|before|after|hours?|days?|weeks?|months?|immediately|now|tonight|each\s+\w+day|every\s+\w+|daily|weekly|monthly)\b/i.test(text);
  if (!hasTimeOrMeasure) reasons.push("no timeframe or quantity");

  if (detectFakeCompliance(text)) reasons.push("fake compliance (vague noun with non-operational verb)");

  if (!actionProducesTangibleOutput(text) && !hasTimeOrMeasure) {
    reasons.push("does not produce a tangible outcome");
  }

  return { valid: reasons.length === 0, reasons };
}
function actionHasTimeframe(text: string): boolean {
  return /\b(today|tomorrow|this week|next week|within|by|before|after|\d+\s*hours?|\d+\s*days?|\d+\s*weeks?|\d+\s*months?|immediately|now|tonight)\b/i.test(text);
}

function buildAction(state: DecisionState): string {
  const candidates = [
    ...(state.execution.criticalActions || []),
    state.execution.doThisNow,
    state.execution.doThisNext,
    state.execution.executionObjective,
  ].filter((a): a is string => !!a && a.trim().length > 0);

  const cleaned: string[] = [];
  for (const c of candidates) {
    let cl = stripBannedPhrases(c);
    const lowerCl = cl.toLowerCase().trim();
    let startsWithBanned = false;
    for (const banned of BANNED_ACTION_WORDS) {
      if (lowerCl.startsWith(banned)) {
        startsWithBanned = true;
        break;
      }
    }
    if (startsWithBanned) continue;

    if (detectFakeCompliance(cl)) continue;

    if (cl.trim() && !containsBannedPhrase(cl) && !containsGenericPhrase(cl)) cleaned.push(cl);
  }

  const withTime = cleaned.filter(c => actionHasTimeframe(c));
  const withTangible = cleaned.filter(c => actionProducesTangibleOutput(c));

  if (withTime.length > 0) {
    const best = withTime.find(c => actionProducesTangibleOutput(c));
    if (best) return best;
    return withTime[0];
  }
  if (withTangible.length > 0) return withTangible[0];
  if (cleaned.length > 0) return cleaned[0];

  return "";
}

function buildConfidence(state: DecisionState): "High" | "Medium" | "Low" {
  const score = state.stability.confidenceScore;
  const vol = state.stability.volatilityLevel;
  const verdict = state.stability.stabilityVerdict;
  const pressure = state.pressure.pressureVerdict;
  const sysState = state.monitoring.systemState;

  if (score !== null) {
    if (score > 70) return "High";
    if (score > 40) return "Medium";
    return "Low";
  }

  if (vol === "high" || pressure === "fragile" || verdict === "unstable" || sysState === "critical") return "Low";
  if (vol === "low" && (pressure === "resilient" || verdict === "stable") && sysState !== "drifting") return "High";
  return "Medium";
}

function buildSingleRisk(state: DecisionState): string {
  if (state.primaryRisk) {
    let risk = stripBannedPhrases(state.primaryRisk);
    risk = fixUnmatchedParens(risk);
    const { valid } = validatePrimaryRisk(risk, state.dominantConstraint, state.metadata.userInput);
    if (!valid) risk = reduceToPrimaryRisk(risk);
    if (!risk.endsWith(".")) risk += ".";
    return risk;
  }
  if (state.pressure.criticalFailureMode) return stripBannedPhrases(state.pressure.criticalFailureMode);
  if (state.dominantConstraint) return `Violation of the governing constraint: ${stripBannedPhrases(state.dominantConstraint)}`;
  return "";
}

function countWords(text: string): number {
  return text.split(/\s+/).filter(w => w.length > 0).length;
}

function enforceWordLimit(fields: CorrectedOutput): CorrectedOutput {
  const totalText = `${fields.decision} ${fields.primaryRisk} ${fields.why} ${fields.whatWouldMakeThisWrong} ${fields.doThisNext} ${fields.confidence}`;
  const total = countWords(totalText);
  if (total <= 120) return fields;

  const result = { ...fields };

  const whySentences = result.why.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 3);
  if (whySentences.length > 2) {
    result.why = whySentences.slice(0, 2).join(" ");
  }

  const riskSentences = result.primaryRisk.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 3);
  if (riskSentences.length > 2) {
    result.primaryRisk = riskSentences.slice(0, 1).join(" ");
  }

  return result;
}

function validateCrossAlignment(fields: CorrectedOutput): { valid: boolean; failures: string[] } {
  const failures: string[] = [];

  const decLower = fields.decision.toLowerCase();
  const riskLower = fields.primaryRisk.toLowerCase();
  const whyLower = fields.why.toLowerCase();
  const reversalLower = fields.whatWouldMakeThisWrong.toLowerCase();
  const actionLower = fields.doThisNext.toLowerCase();

  const decWords = new Set(decLower.replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4));
  const riskWords = riskLower.replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4);
  const riskOverlap = riskWords.filter(w => decWords.has(w));
  if (riskOverlap.length === 0 && decWords.size > 2 && riskWords.length > 3) {
    failures.push("DECISION does not align with PRIMARY RISK");
  }

  const whyWords = whyLower.replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4);
  const whyOverlap = whyWords.filter(w => decWords.has(w));
  if (whyOverlap.length === 0 && decWords.size > 2 && whyWords.length > 3) {
    failures.push("WHY does not reference DECISION topic");
  }

  const actionWords = actionLower.replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4);
  const allDecAndRisk = new Set([...decWords, ...riskWords]);
  const actionOverlap = actionWords.filter(w => allDecAndRisk.has(w));
  if (actionOverlap.length === 0 && decWords.size > 2 && actionWords.length > 3) {
    failures.push("ACTION does not support DECISION");
  }

  if (decLower.includes("do not") || decLower.includes("don't")) {
    if (reversalLower.includes("do not") || reversalLower.includes("don't")) {
      failures.push("REVERSAL reiterates DECISION negation instead of providing flip condition");
    }
  }

  return { valid: failures.length === 0, failures };
}

function runAllValidators(fields: CorrectedOutput, state: DecisionState): { corrections: string[]; corrected: CorrectedOutput; ruleViolations: string[] } {
  const corrections: string[] = [];
  const ruleViolations: string[] = [];
  const corrected = { ...fields };

  const textFields: (keyof CorrectedOutput)[] = ["decision", "primaryRisk", "why", "whatWouldMakeThisWrong", "doThisNext"];
  for (const field of textFields) {
    if (containsBannedPhrase(corrected[field])) {
      (corrected as any)[field] = stripBannedPhrases(corrected[field]);
      corrections.push(`${field}: removed internal language leakage`);
    }
  }

  for (const field of textFields) {
    (corrected as any)[field] = fixUnmatchedParens(corrected[field]);
  }

  for (const field of textFields) {
    if (containsGenericPhrase(corrected[field])) {
      const sentences = corrected[field].split(/(?<=[.!?])\s+/);
      const filtered = sentences.filter(s => !GENERIC_PHRASES.some(gp => s.toLowerCase().includes(gp.toLowerCase())));
      (corrected as any)[field] = filtered.join(" ").trim();
      corrections.push(`${field}: removed generic filler`);
    }
  }

  const decCheck = validateDecision(corrected.decision);
  if (!decCheck.valid) {
    corrected.decision = rewriteDecision(corrected.decision);
    corrections.push(`DECISION: rewritten (${decCheck.reason})`);
  }

  const riskCheck = validatePrimaryRisk(corrected.primaryRisk, state.dominantConstraint, state.metadata.userInput);
  if (!riskCheck.valid) {
    const hasScenarioGap = riskCheck.reasons.some(r => r.includes("no scenario-specific facts") || r.includes("misaligned with dominant"));
    if (hasScenarioGap && state.dominantConstraint && corrected.decision) {
      const anchored = buildConstraintAnchoredRisk(state);
      if (anchored.length > 20) {
        corrected.primaryRisk = anchored.endsWith(".") ? anchored : anchored + ".";
      } else {
        corrected.primaryRisk = reduceToPrimaryRisk(corrected.primaryRisk);
        if (!corrected.primaryRisk.endsWith(".")) corrected.primaryRisk += ".";
      }
    } else {
      corrected.primaryRisk = reduceToPrimaryRisk(corrected.primaryRisk);
      if (!corrected.primaryRisk.endsWith(".")) corrected.primaryRisk += ".";
    }
    corrections.push(`PRIMARY RISK: corrected (${riskCheck.reasons.join("; ")})`);
  }

  corrected.why = enforceSingleSentence(corrected.why);
  const whyCheck = validateWhy(corrected.why, state.dominantConstraint, corrected.decision);
  if (!whyCheck.valid) {
    const needsFullRewrite = whyCheck.reasons.some(r =>
      r.includes("sentence fragment") || r === "empty" || r.includes("too many sentences")
      || r.includes("conjunction creates list") || r.includes("multiple and/or")
    );

    if (needsFullRewrite) {
      corrected.why = buildStructuredWhy(state);
    } else {
      for (const reason of whyCheck.reasons) {
        if (reason.startsWith("banned language:")) {
          for (const banned of WHY_BANNED_LANGUAGE) {
            corrected.why = corrected.why.replace(new RegExp(`\\b${banned}\\b`, "gi"), "").replace(/\s{2,}/g, " ").trim();
          }
        }
      }
    }
    // Hard gate: if WHY is multi-sentence after correction, regenerate from dominantConstraint only
    const gatedWhy = enforceSingleSentence(corrected.why);
    if (!gatedWhy && corrected.why.trim()) {
      corrected.why = buildStructuredWhy(state);
      corrections.push("WHY: hard-gated (multi-sentence) — regenerated from dominantConstraint");
    } else {
      corrected.why = gatedWhy;
    }
    corrections.push(`WHY: corrected (${whyCheck.reasons.join("; ")})`);
    if (whyCheck.reasons.includes("empty")) {
      ruleViolations.push("whyInsufficient");
    }
  }

  const hasBullets = /^[-•*]\s/m.test(corrected.why);
  if (hasBullets) {
    corrected.why = corrected.why.replace(/^[-•*]\s+/gm, "").replace(/\n/g, " ").replace(/\s{2,}/g, " ").trim();
    // Hard gate after bullet removal: if multi-sentence, regenerate from state
    const gatedWhy = enforceSingleSentence(corrected.why);
    if (!gatedWhy && corrected.why.trim()) {
      corrected.why = buildStructuredWhy(state);
      corrections.push("WHY: hard-gated after bullet removal — regenerated from dominantConstraint");
    } else {
      corrected.why = gatedWhy;
    }
    corrections.push("WHY: removed bullet points");
  }

  const revCheck = validateReversal(corrected.whatWouldMakeThisWrong);
  if (!revCheck.valid) {
    if (revCheck.reasons.includes("empty")) {
      ruleViolations.push("reversalEmpty");
    } else {
      corrected.whatWouldMakeThisWrong = cleanReversal(corrected.whatWouldMakeThisWrong);
      const recheck = validateReversal(corrected.whatWouldMakeThisWrong);
      if (!recheck.valid) {
        if (recheck.reasons.includes("not concrete (no number or binary event)")) {
          ruleViolations.push("reversalNotConcrete");
        }
      }
    }
    corrections.push(`REVERSAL: corrected (${revCheck.reasons.join("; ")})`);
  }

  // Hard gate: sentence count enforcement — regenerate from DecisionState on multi-sentence (never truncate)
  // After regeneration, re-apply sentence gate to ensure single-sentence from state as well.
  const gatedDecision = enforceSingleSentence(corrected.decision);
  if (!gatedDecision && corrected.decision.trim()) {
    const fallbackDecision = state.finalDecision || "";
    // Re-apply gate to state fallback — never allow multi-sentence text through
    corrected.decision = enforceSingleSentence(fallbackDecision) || "";
    corrections.push("DECISION: hard-gated (multi-sentence) — regenerated from state.finalDecision");
  } else {
    corrected.decision = gatedDecision;
  }

  const gatedRisk = enforceSingleSentence(corrected.primaryRisk);
  if (!gatedRisk && corrected.primaryRisk.trim()) {
    const fallbackRisk = state.primaryRisk || "";
    // Re-apply gate to state fallback — never allow multi-sentence text through
    corrected.primaryRisk = enforceSingleSentence(fallbackRisk) || "";
    corrections.push("PRIMARY RISK: hard-gated (multi-sentence) — regenerated from state.primaryRisk");
  } else {
    corrected.primaryRisk = gatedRisk;
  }
  if (corrected.primaryRisk && !corrected.primaryRisk.endsWith(".")) corrected.primaryRisk += ".";

  const gatedReversal = enforceSingleSentence(corrected.whatWouldMakeThisWrong);
  if (!gatedReversal && corrected.whatWouldMakeThisWrong.trim()) {
    const fallbackReversal = buildReversal(state);
    // Re-apply gate to state fallback — never allow multi-sentence text through
    corrected.whatWouldMakeThisWrong = enforceSingleSentence(fallbackReversal) || "";
    corrections.push("REVERSAL: hard-gated (multi-sentence) — regenerated from state");
  } else {
    corrected.whatWouldMakeThisWrong = gatedReversal;
  }

  // WHO/WHAT/WHEN structure required — try state.primaryRisk, then dominant-constraint-anchored re-synthesis
  const riskStructureCheck = validateRiskWhoWhatWhen(corrected.primaryRisk);
  if (!riskStructureCheck.valid) {
    const statePrimaryRisk = state.primaryRisk || "";
    const gatedStatePrimaryRisk = enforceSingleSentence(statePrimaryRisk) || "";
    const recheck = validateRiskWhoWhatWhen(gatedStatePrimaryRisk);
    if (recheck.valid) {
      corrected.primaryRisk = gatedStatePrimaryRisk.endsWith(".") ? gatedStatePrimaryRisk : gatedStatePrimaryRisk + ".";
      corrections.push(`PRIMARY RISK STRUCTURE: regenerated from state.primaryRisk (${riskStructureCheck.reasons.join("; ")})`);
    } else {
      const constraintAnchored = buildConstraintAnchoredRisk(state);
      const anchorCheck = validateRiskWhoWhatWhen(constraintAnchored);
      if (constraintAnchored.length > 20 && anchorCheck.valid) {
        corrected.primaryRisk = constraintAnchored.endsWith(".") ? constraintAnchored : constraintAnchored + ".";
        corrections.push(`PRIMARY RISK STRUCTURE: re-synthesized from dominant constraint (${riskStructureCheck.reasons.join("; ")})`);
      } else {
        const bestAvailable = constraintAnchored.trim().length > 20 ? constraintAnchored : (gatedStatePrimaryRisk.trim() || corrected.primaryRisk.trim());
        if (bestAvailable.length > 20) {
          console.warn(`[CORRECTION] PRIMARY RISK STRUCTURE: state also fails WHO/WHAT/WHEN — keeping best available (${recheck.reasons.join("; ")})`);
          corrected.primaryRisk = bestAvailable.endsWith(".") ? bestAvailable : bestAvailable + ".";
          corrections.push(`PRIMARY RISK STRUCTURE: WHO/WHAT/WHEN soft-fail — kept best available risk (${riskStructureCheck.reasons.join("; ")})`);
        } else {
          console.warn(`[CORRECTION] PRIMARY RISK STRUCTURE: state also fails WHO/WHAT/WHEN — blanking (${recheck.reasons.join("; ")})`);
          corrected.primaryRisk = "";
          corrections.push(`PRIMARY RISK STRUCTURE: hard-blocked (state also fails WHO/WHAT/WHEN: ${riskStructureCheck.reasons.join("; ")})`);
        }
      }
    }
  }

  // Reversal grounding — try buildReversal(state), then strip fabricated numbers, before blanking
  const reversalGroundingCheck = validateReversalGrounding(corrected.whatWouldMakeThisWrong, state);
  if (!reversalGroundingCheck.valid) {
    const stateReversal = buildReversal(state);
    const gatedStateReversal = enforceSingleSentence(stateReversal) || "";
    const recheck = validateReversalGrounding(gatedStateReversal, state);
    if (recheck.valid) {
      corrected.whatWouldMakeThisWrong = gatedStateReversal;
      corrections.push(`REVERSAL GROUNDING: regenerated from state (${reversalGroundingCheck.reasons.join("; ")})`);
    } else {
      const strippedReversal = stripFabricatedNumbers(corrected.whatWouldMakeThisWrong, state);
      const strippedStateReversal = stripFabricatedNumbers(gatedStateReversal, state);
      const bestStripped = strippedReversal.trim().length >= 20 ? strippedReversal : strippedStateReversal;
      if (bestStripped.trim().length >= 20) {
        const stripRecheck = validateReversalGrounding(bestStripped, state);
        if (stripRecheck.valid) {
          corrected.whatWouldMakeThisWrong = bestStripped;
          corrections.push(`REVERSAL GROUNDING: stripped fabricated numbers (${reversalGroundingCheck.reasons.join("; ")})`);
        } else {
          console.warn(`[CORRECTION] REVERSAL GROUNDING: stripped reversal still fails grounding — blanking (${stripRecheck.reasons.join("; ")})`);
          corrected.whatWouldMakeThisWrong = "";
          corrections.push(`REVERSAL GROUNDING: hard-blocked (stripped reversal still fails: ${stripRecheck.reasons.join("; ")})`);
        }
      } else {
        console.warn(`[CORRECTION] REVERSAL GROUNDING: state also fails grounding — blanking (${recheck.reasons.join("; ")})`);
        corrected.whatWouldMakeThisWrong = "";
        corrections.push(`REVERSAL GROUNDING: hard-blocked (state also fails grounding: ${reversalGroundingCheck.reasons.join("; ")})`);
      }
    }
  }

  const actionCheck = validateAction(corrected.doThisNext);
  if (!actionCheck.valid) {
    const needsActionRewrite = actionCheck.reasons.some(r =>
      r.includes("fake compliance") || r.includes("does not produce a tangible outcome") ||
      r.includes("contains banned verb")
    );

    if (needsActionRewrite) {
      corrected.doThisNext = buildAction(state);
    }

    for (const banned of BANNED_ACTION_WORDS) {
      if (corrected.doThisNext.toLowerCase().startsWith(banned)) {
        corrected.doThisNext = corrected.doThisNext.replace(new RegExp(`^${banned}\\s+`, "i"), "").trim();
        if (corrected.doThisNext.length > 0) {
          corrected.doThisNext = corrected.doThisNext.charAt(0).toUpperCase() + corrected.doThisNext.slice(1);
        }
      }
    }
    if (corrected.doThisNext.trim() && actionCheck.reasons.includes("no timeframe or quantity")) {
      const hasTime = /\b(today|tomorrow|this week|next week|within|by|before|after|hours?|days?|weeks?|months?|immediately|now|tonight|each\s+\w+|every\s+\w+|daily|weekly|monthly)\b/i.test(corrected.doThisNext);
      if (!hasTime) {
        corrected.doThisNext = corrected.doThisNext.replace(/\.?\s*$/, "") + " within the next 48 hours.";
      }
    }
    if (!corrected.doThisNext.trim()) {
      ruleViolations.push("actionEmpty");
    } else if (detectFakeCompliance(corrected.doThisNext)) {
      ruleViolations.push("actionFakeCompliance");
    }
    corrections.push(`ACTION: corrected (${actionCheck.reasons.join("; ")})`);
  }

  // Hard gate: DO THIS NEXT must be single sentence — re-apply gate after state regeneration (never truncate, never fallback to multi-sentence)
  const gatedAction = enforceSingleSentence(corrected.doThisNext);
  if (!gatedAction && corrected.doThisNext.trim()) {
    const fallbackAction = buildAction(state);
    // Re-apply gate to state fallback — never allow multi-sentence text through
    corrected.doThisNext = enforceSingleSentence(fallbackAction) || "";
    corrections.push("ACTION: hard-gated (multi-sentence) — regenerated from state");
  } else if (gatedAction !== corrected.doThisNext) {
    corrected.doThisNext = gatedAction;
  }

  const allFieldsText = `${corrected.decision}\n${corrected.primaryRisk}\n${corrected.why}\n${corrected.whatWouldMakeThisWrong}\n${corrected.doThisNext}`;
  const hasExtraHeaders = /^(?:TIME-SENSITIVE|CONTRADICTIONS?|MONITORING|RATIONALE|ASSUMPTIONS?|STABILITY|PRESSURE|EXECUTION|PHASE|SECTION\s+\d):/im.test(allFieldsText)
    || /SECTION\s+\d+[A-Za-z]?\s*[—–-]/i.test(allFieldsText);
  if (hasExtraHeaders) {
    const stripHeaders = (t: string) => {
      let r = t;
      r = r.replace(/^(?:TIME-SENSITIVE|CONTRADICTIONS?|MONITORING|RATIONALE|ASSUMPTIONS?|STABILITY|PRESSURE|EXECUTION|PHASE|SECTION\s+\d+[A-Za-z]?)[\s:—–-][^\n]*/gim, "");
      r = r.replace(/SECTION\s+\d+[A-Za-z]?\s*[—–-][^\n]*/gi, "");
      return r.trim();
    };
    for (const field of textFields) {
      (corrected as any)[field] = stripHeaders(corrected[field]);
    }
    corrections.push("Removed extra section headers");
  }

  for (const field of textFields) {
    if (/^[-•*]\s/m.test(corrected[field])) {
      (corrected as any)[field] = corrected[field].replace(/^[-•*]\s+/gm, "").replace(/\n/g, " ").replace(/\s{2,}/g, " ").trim();
      corrections.push(`${field}: removed bullet points`);
    }
  }

  for (const field of textFields) {
    if (hasDuplicatedPhrases(corrected[field])) {
      (corrected as any)[field] = removeDuplicatedPhrases(corrected[field]);
      corrections.push(`${field}: removed duplicated phrases`);
    }
  }

  const crossCheck = validateCrossAlignment(corrected);
  if (!crossCheck.valid) {
    for (const f of crossCheck.failures) {
      corrections.push(`CROSS-ALIGNMENT: ${f}`);
    }
  }

  const wordLimited = enforceWordLimit(corrected);
  if (countWords(`${wordLimited.why} ${wordLimited.primaryRisk}`) < countWords(`${corrected.why} ${corrected.primaryRisk}`)) {
    corrections.push("Trimmed output to ≤120 words");
  }
  Object.assign(corrected, wordLimited);

  const totalText = `${corrected.decision} ${corrected.primaryRisk} ${corrected.why} ${corrected.whatWouldMakeThisWrong} ${corrected.doThisNext} ${corrected.confidence}`;
  if (countWords(totalText) > 120) {
    ruleViolations.push("wordLimitExceeded");
  }

  // Hard-block at correction-layer exit: WHY must pass single-driver check — no conjunction/list violations
  // If WHY still fails after all corrections, clear field (INCOMPLETE_STATE). Never allow conjunction WHY through.
  if (corrected.why.trim()) {
    const finalWhyCheck = validateWhyIsSingleDriver(corrected.why);
    if (!finalWhyCheck.valid) {
      console.warn(`[CORRECTION] WHY SINGLE-DRIVER EXIT HARD-BLOCKED: ${finalWhyCheck.reasons.join("; ")} — clearing WHY field`);
      corrected.why = "";
      ruleViolations.push("whySingleDriverViolation");
      corrections.push(`WHY SINGLE-DRIVER: hard-blocked at exit (${finalWhyCheck.reasons.join("; ")})`);
    }
  }

  const allPresent = corrected.decision.trim().length > 0
    && corrected.primaryRisk.trim().length > 0
    && corrected.why.trim().length > 0
    && corrected.whatWouldMakeThisWrong.trim().length > 0
    && corrected.doThisNext.trim().length > 0;

  if (!allPresent) ruleViolations.push("fieldsEmpty");

  const leakageDetails: string[] = [];
  for (const f of textFields) {
    const val = corrected[f];
    for (const phrase of BANNED_INTERNAL_PHRASES) {
      const regex = new RegExp(phrase, "i");
      if (regex.test(val)) {
        leakageDetails.push(`${f}: matched "${phrase}" in "${val.slice(0, 80)}"`);
      }
    }
  }
  const noLeakage = leakageDetails.length === 0;
  if (!noLeakage) {
    console.warn(`[CORRECTION] Leakage details: ${JSON.stringify(leakageDetails)}`);
    ruleViolations.push("leakage");
  }

  const noGeneric = !textFields.some(f => containsGenericPhrase(corrected[f]));
  if (!noGeneric) ruleViolations.push("generic");

  return { corrections, corrected, ruleViolations };
}

// ═══════════════════════════════════════════════════════════════
// TRUST GATE (SECTION 19) — Semantic quality check beyond structure
// ═══════════════════════════════════════════════════════════════

function runTrustGate(fields: CorrectedOutput, state: DecisionState): { passed: boolean; failedSections: string[] } {
  const failedSections: string[] = [];

  const whySentences = fields.why.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 3);
  const whyLower = fields.why.toLowerCase();

  const whyIsLowResolution = whySentences.length >= 2
    && whySentences.every(s => s.split(/\s+/).filter(w => w.length > 3).length <= 5);
  if (whyIsLowResolution) failedSections.push("WHY");

  const listsWithoutResolving = whySentences.length >= 2
    && !(/\b(override|outweigh|takes?\s+priority|more\s+important|dominant|because|which\s+means|therefore|makes?\s+\w+\s+the|less\s+damaging|carries?\s+unacceptable|introduces?\s+unacceptable|does\s+not\s+justify)\b/i.test(whyLower));
  if (listsWithoutResolving) {
    if (!failedSections.includes("WHY")) failedSections.push("WHY");
  }

  const actionLower = fields.doThisNext.toLowerCase();
  const CONSULTANT_PATTERNS = [
    /\b(evaluate|assess|review|analyze|monitor)\s+(your|the|overall|current|ongoing)\b/i,
    /\b(focus on|maintain|stay focused|dedicate time|keep track)\b/i,
    /\b(improve|optimize|strengthen|fortify)\s+(your|the|overall|current)\b/i,
  ];
  const isConsultantAdvice = CONSULTANT_PATTERNS.some(p => p.test(actionLower));
  if (isConsultantAdvice) failedSections.push("ACTION");

  const actionChangesState = /\b(cut|reduce|increase|save|earn|spend|secure|close|sign|deliver|complete|finish|submit|send|file|book|schedule|automate|cancel|negotiate|register|enroll|deposit|transfer|withdraw|hire|assign|delegate|ship|publish|release|launch|deploy|open|create|build|set up|apply|request|purchase|sell|list|post)\b/i.test(actionLower);
  const actionHasTarget = /\d/.test(fields.doThisNext) || /\b(customers?|clients?|contracts?|proposals?|accounts?|dollars?|\$|invoices?|leads?|payments?|orders?|appointments?|meetings?)\b/i.test(actionLower);
  if (!actionChangesState && !actionHasTarget) {
    if (!failedSections.includes("ACTION")) failedSections.push("ACTION");
  }

  return { passed: failedSections.length === 0, failedSections };
}

function validateActionChangesState(text: string): { valid: boolean; reason: string } {
  const lower = text.toLowerCase();

  const MAINTAIN_PATTERNS = [
    /^maintain\b/i,
    /^stay\b/i,
    /^keep\b/i,
    /^continue\b/i,
    /\bmaintain\s+(?:employment|the\s+job|current|your)\b/i,
    /\bmonitor\s+progress\b/i,
    /\bstay\s+focused\b/i,
    /\bdedicate\s+time\b/i,
  ];
  for (const p of MAINTAIN_PATTERNS) {
    if (p.test(lower)) return { valid: false, reason: `action does not change state: "${text.substring(0, 60)}"` };
  }

  const hasStateChange = /\b(cut|reduce|increase|save|earn|spend|secure|close|sign|deliver|complete|finish|submit|send|file|book|schedule|automate|cancel|negotiate|register|enroll|deposit|transfer|withdraw|hire|assign|delegate|ship|publish|release|launch|deploy|open|create|build|set\s+up|apply|request|purchase|sell|list|post)\b/i.test(lower);
  const hasSpecificTarget = /\d/.test(text) || /\b(customers?|clients?|contracts?|proposals?|accounts?|dollars?|\$|invoices?|leads?|payments?|orders?|meetings?|appointments?)\b/i.test(lower);

  if (!hasStateChange && !hasSpecificTarget) {
    return { valid: false, reason: "action does not produce a measurable state change" };
  }

  return { valid: true, reason: "" };
}

function validateRiskWhyActionAlignment(fields: CorrectedOutput): { valid: boolean; failures: string[] } {
  const failures: string[] = [];
  const riskLower = fields.primaryRisk.toLowerCase();
  const whyLower = fields.why.toLowerCase();
  const actionLower = fields.doThisNext.toLowerCase();
  const decLower = fields.decision.toLowerCase();

  const riskMentionsDependents = /\b(family|dependents?|children|kids?|household|partner|spouse)\b/i.test(riskLower);
  const whyMentionsDependents = /\b(family|dependents?|children|kids?|household|partner|spouse)\b/i.test(whyLower);
  const actionMentionsDependents = /\b(family|dependents?|children|kids?|household|partner|spouse|income|salary|savings|expenses?|budget)\b/i.test(actionLower);

  if (riskMentionsDependents && !whyMentionsDependents) {
    failures.push("PRIMARY RISK references dependents but WHY does not");
  }

  const riskTopicWords = riskLower.replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4);
  const actionTopicWords = actionLower.replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4);
  const whyTopicWords = whyLower.replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4);

  const riskSet = new Set(riskTopicWords);
  const decSet = new Set(decLower.replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4));

  const allDecAndRisk = new Set([...decSet, ...riskSet]);
  const actionOverlap = actionTopicWords.filter(w => allDecAndRisk.has(w));
  if (actionOverlap.length === 0 && allDecAndRisk.size > 2 && actionTopicWords.length > 2) {
    failures.push("ACTION is disconnected from DECISION and PRIMARY RISK topics");
  }

  const whyOverlapWithRisk = whyTopicWords.filter(w => riskSet.has(w));
  if (whyOverlapWithRisk.length === 0 && riskSet.size > 2 && whyTopicWords.length > 3) {
    failures.push("WHY does not reference PRIMARY RISK topic");
  }

  return { valid: failures.length === 0, failures };
}

// ═══════════════════════════════════════════════════════════════
// WHY LOGIC CORRECTNESS ENFORCEMENT LAYER (HARD VALIDATION)
// Operates AFTER all other enforcement passes.
// Modifies ONLY WHY. Does not touch DECISION, PRIMARY RISK,
// REVERSAL, ACTION, or CONFIDENCE.
// ═══════════════════════════════════════════════════════════════

type ConstraintCategory = "financial_dependency" | "job_instability" | "opportunity_pressure" | "resource_constraint";

interface DetectedConstraints {
  categories: ConstraintCategory[];
  dominant: ConstraintCategory | null;
  competing: ConstraintCategory | null;
  competingConstraints: boolean;
}

const UNVERIFIED_ASSERTION_PATTERNS = [
  /\bwill not succeed\b/i,
  /\bwill fail\b/i,
  /\bwill not secure funding\b/i,
  /\bwill collapse\b/i,
  /\bwill not work\b/i,
  /\bwill go bankrupt\b/i,
  /\bwill never\b/i,
  /\bwill inevitably\b/i,
  /\bwill certainly\b/i,
  /\bguaranteed to fail\b/i,
  /\bdestined to\b/i,
  /\bwill definitely\b/i,
  /\bwill always\b/i,
];

function detectConstraintCategories(state: DecisionState, decision: string, primaryRisk: string): DetectedConstraints {
  const allText = [
    state.finalDecision || "",
    state.primaryRisk || "",
    state.dominantConstraint || "",
    ...(state.activeConstraints || []),
    state.pressure.criticalFailureMode || "",
    state.stability.reversalThreshold || "",
    ...state.assumptionStatus.assumptions.map(a => a.text),
    state.rejectedAlternative || "",
    decision,
    primaryRisk,
  ].join(" ").toLowerCase();

  const categories: ConstraintCategory[] = [];

  if (/\b(income|salary|savings|dependents?|family|kids?|children|financial\s*(?:stability|security|dependency)|breadwinner|earnings?|paycheck)\b/i.test(allText)) {
    categories.push("financial_dependency");
  }
  if (/\b(layoff|laid\s+off|job\s+(?:instability|loss|insecurity|uncertainty)|downsiz|restructur|firing|fired|termination|redundancy|unstable\s+(?:position|job|employment))\b/i.test(allText)) {
    categories.push("job_instability");
  }
  if (/\b(startup|cofounder|co-founder|opportunity|competitor|timing|equity|venture|found(?:er|ing)|new\s+company|launch|entrepreneur)\b/i.test(allText)) {
    categories.push("opportunity_pressure");
  }
  if (/\b(runway|burn\s*rate|revenue\s+(?:inconsistency|uncertainty|gap)|cash\s+(?:flow|reserve)|funding\s+gap|capital\s+constraint|insufficient\s+(?:funds|capital)|resource\s+(?:exhaustion|constraint|limitation))\b/i.test(allText)) {
    categories.push("resource_constraint");
  }

  let dominant: ConstraintCategory | null = null;
  let competing: ConstraintCategory | null = null;

  if (categories.includes("financial_dependency")) {
    dominant = "financial_dependency";
    competing = categories.find(c => c !== "financial_dependency" && c !== "resource_constraint") || null;
  } else if (categories.length > 0) {
    dominant = categories[0];
    competing = categories.length > 1 ? categories[1] : null;
  }

  return {
    categories,
    dominant,
    competing,
    competingConstraints: categories.length >= 2,
  };
}

function checkConflictResolution(why: string, constraints: DetectedConstraints): { valid: boolean; reason: string } {
  if (!constraints.competingConstraints) return { valid: true, reason: "" };

  const sentences = why.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 3);
  if (sentences.length < 2) return { valid: false, reason: "competing constraints detected but WHY has fewer than 2 sentences — no room for resolution" };

  const whyLower = why.toLowerCase();

  const dominantPresent = constraints.dominant === "financial_dependency"
    ? /\b(income|salary|savings|dependents?|family|financial|stability|kids?|children)\b/i.test(whyLower)
    : /\b(job|employment|position|role|career)\b/i.test(whyLower);

  const competingPresent = constraints.competing === "opportunity_pressure"
    ? /\b(startup|opportunity|cofounder|co-founder|venture|company|equity)\b/i.test(whyLower)
    : constraints.competing === "job_instability"
      ? /\b(instab|layoff|uncertainty|insecur|restructur)\b/i.test(whyLower)
      : /\b(runway|funding|revenue|capital|resource|cash)\b/i.test(whyLower);

  const hasResolution = /\b(override|outweigh|takes?\s+priority|more\s+important|dominant|irreversible|unacceptable|cannot\s+justify|does\s+not\s+justify|fails?\s+because|introduces?\s+(?:unacceptable|greater)|higher\s+risk|carries?\s+(?:unacceptable|greater))\b/i.test(whyLower);

  if (!dominantPresent) return { valid: false, reason: "dominant constraint not stated in WHY" };
  if (!competingPresent && constraints.competing) return { valid: false, reason: "competing constraint not acknowledged in WHY" };
  if (!hasResolution && constraints.competing) return { valid: false, reason: "no explicit resolution of why dominant constraint overrides competing constraint" };

  return { valid: true, reason: "" };
}

function checkContradictions(why: string, decision: string, primaryRisk: string): { valid: boolean; reason: string } {
  const whyLower = why.toLowerCase();
  const decLower = decision.toLowerCase();

  const decisionIsNegative = /\b(do not|don't|should not|shouldn't|avoid|refrain|stay|keep|remain)\b/i.test(decLower);
  const decisionIsPositive = !decisionIsNegative;

  const whyWeakensNegativeDecision = decisionIsNegative && /\b(but the opportunity is strong|however.*worth|missing out|could regret|may lose this chance|strong case for|compelling reason to|should actually)\b/i.test(whyLower);
  const whyWeakensPositiveDecision = decisionIsPositive && /\b(but the risk is too high|however.*dangerous|likely to fail|almost certain to|probably won't)\b/i.test(whyLower);

  if (whyWeakensNegativeDecision) {
    const hasResolution = /\b(nevertheless|despite|however.*still|even so|regardless|but\s+this\s+does\s+not\s+outweigh|does\s+not\s+justify)\b/i.test(whyLower);
    if (!hasResolution) return { valid: false, reason: "WHY introduces logic that would flip a negative decision without resolving it" };
  }

  if (whyWeakensPositiveDecision) {
    const hasResolution = /\b(nevertheless|despite|however.*still|even so|regardless|but\s+this\s+does\s+not\s+outweigh)\b/i.test(whyLower);
    if (!hasResolution) return { valid: false, reason: "WHY introduces logic that would flip a positive decision without resolving it" };
  }

  const riskLower = primaryRisk.toLowerCase();
  const riskKeywords = riskLower.split(/\s+/).filter(w => w.length > 4);
  const whyContradictsPrimaryRisk = riskKeywords.length > 0 && riskKeywords.some(rk =>
    whyLower.includes(`no ${rk}`) || whyLower.includes(`not ${rk}`) || whyLower.includes(`without ${rk}`)
  );
  if (whyContradictsPrimaryRisk) {
    return { valid: false, reason: "WHY contradicts PRIMARY RISK" };
  }

  return { valid: true, reason: "" };
}

function checkUnverifiedAssertions(why: string): { valid: boolean; reason: string; pattern: string } {
  for (const pattern of UNVERIFIED_ASSERTION_PATTERNS) {
    if (pattern.test(why)) {
      const match = why.match(pattern);
      const sentence = why.split(/(?<=[.!?])\s+/).find(s => pattern.test(s)) || "";
      const framedAsRisk = /\b(risk\s+(?:of|that)|if|when|could|might|may|potential|possible|likely)\b/i.test(sentence);
      if (!framedAsRisk) {
        return { valid: false, reason: `unverified assertion: "${match?.[0]}" stated as certainty, not framed as risk`, pattern: match?.[0] || "" };
      }
    }
  }
  return { valid: true, reason: "", pattern: "" };
}

function checkStrictCausalChain(why: string, state: DecisionState, decision: string): { valid: boolean; reason: string } {
  const sentences = why.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 3);
  if (sentences.length < 2) return { valid: false, reason: "causal chain requires at least 2 sentences" };

  const allText = sentences.join(" ").toLowerCase();

  const hasConstraint = /\b(dependency|dependents?|financial|income|savings|stability|family|salary|children|kids?|obligation|responsibility|stable\s+job)\b/i.test(allText);
  if (!hasConstraint) return { valid: false, reason: "step 1 (constraint) missing — no constraint keyword found" };

  const inputFacts = [
    state.finalDecision || "",
    ...(state.assumptionStatus.assumptions.map(a => a.text)),
    state.primaryRisk || "",
    state.pressure.criticalFailureMode || "",
  ].join(" ").toLowerCase();

  const hasCondition = /\b(when|if|because|since|given|due to|as long as|until|without|in the event|risk of|exhaustion|creates?\s+a?\s*risk)\b/i.test(allText);
  if (!hasCondition) return { valid: false, reason: "step 2 (condition) missing — no grounded condition found" };

  const hasConsequence = /\b(harm|loss|damage|strain|instability|unacceptable|irreversible|removes?|threatens?|introduces?|jeopardizes?|undermines?|cannot\s+recover|cannot\s+sustain|will\s+not|would\s+not|carries?)\b/i.test(allText);
  if (!hasConsequence) return { valid: false, reason: "step 3 (consequence) missing — no consequence keyword found" };

  const hasJustification = /\b(therefore|thus|which\s+(?:is\s+why|means|justifies|makes)|overrides?|outweighs?|takes?\s+priority|fails?\s+because|introduces?\s+unacceptable|does\s+not\s+justify|unacceptable\s+risk)\b/i.test(allText);
  const implicitJustification = sentences.length >= 2 && hasConstraint && hasConsequence;
  if (!hasJustification && !implicitJustification) return { valid: false, reason: "step 4 (justification) missing — decision not justified by consequence" };

  return { valid: true, reason: "" };
}

function checkFalseCausality(why: string): { valid: boolean; reason: string } {
  const sentences = why.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 3);

  for (const sentence of sentences) {
    const hasBecause = /\bbecause\b/i.test(sentence);
    if (hasBecause) {
      const parts = sentence.split(/\bbecause\b/i);
      if (parts.length >= 2) {
        const afterBecause = parts[1].trim();
        const hasSubstance = afterBecause.split(/\s+/).filter(w => w.length > 3).length >= 3;
        if (!hasSubstance) return { valid: false, reason: `false causality: "because" clause lacks substance — "${sentence.substring(0, 80)}"` };
      }
    }

    const hasWill = /\bwill\b/i.test(sentence);
    if (hasWill) {
      const afterWill = sentence.split(/\bwill\b/i).slice(1).join(" ").trim();
      const hasVerb = /\b(not|be|have|create|cause|lead|result|produce|generate|make|achieve|secure|provide|remove|threaten|introduce|carry)\b/i.test(afterWill);
      if (!hasVerb && afterWill.length < 10) return { valid: false, reason: `false causality: "will" without logical linkage — "${sentence.substring(0, 80)}"` };
    }
  }

  return { valid: true, reason: "" };
}

function reframeAssertion(why: string, pattern: string): string {
  const regex = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), "gi");
  const reframed = pattern
    .replace(/\bwill not\b/i, "is unlikely to")
    .replace(/\bwill fail\b/i, "carries significant risk of failure")
    .replace(/\bwill collapse\b/i, "risks collapse")
    .replace(/\bwill not work\b/i, "may not work")
    .replace(/\bwill never\b/i, "is unlikely to ever")
    .replace(/\bwill inevitably\b/i, "is likely to")
    .replace(/\bwill certainly\b/i, "is likely to")
    .replace(/\bwill definitely\b/i, "is likely to")
    .replace(/\bwill always\b/i, "is likely to always")
    .replace(/\bguaranteed to fail\b/i, "carries high risk of failure")
    .replace(/\bdestined to\b/i, "is likely to")
    .replace(/\bwill go bankrupt\b/i, "risks going bankrupt");
  return why.replace(regex, reframed);
}

function buildLogicCorrectedWhy(state: DecisionState, _decision: string, _primaryRisk: string, _constraints: DetectedConstraints): string {
  return buildStructuredWhy(state);
}

interface WhyLogicResult {
  valid: boolean;
  correctedWhy: string;
  corrections: string[];
  hardFail: boolean;
}

function enforceWhyLogicCorrectness(
  fields: CorrectedOutput,
  state: DecisionState,
): WhyLogicResult {
  const corrections: string[] = [];
  let currentWhy = enforceSingleSentence(fields.why);
  const MAX_LOGIC_PASSES = 3;

  const constraints = detectConstraintCategories(state, fields.decision, fields.primaryRisk);

  for (let pass = 0; pass < MAX_LOGIC_PASSES; pass++) {
    const failures: string[] = [];

    const sentences = currentWhy.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 3);
    if (sentences.length > 1) {
      failures.push(`structure: expected 1 sentence, got ${sentences.length}`);
    }

    for (const s of sentences) {
      const sc = validateSentenceCompleteness(s.endsWith(".") ? s : s + ".");
      if (!sc.valid) failures.push(`sentence validation: ${sc.reason} — "${s.substring(0, 60)}"`);
    }

    const contradictionCheck = checkContradictions(currentWhy, fields.decision, fields.primaryRisk);
    if (!contradictionCheck.valid) failures.push(`contradiction: ${contradictionCheck.reason}`);

    const assertionCheck = checkUnverifiedAssertions(currentWhy);
    if (!assertionCheck.valid) failures.push(`assertion: ${assertionCheck.reason}`);

    const falseCausalCheck = checkFalseCausality(currentWhy);
    if (!falseCausalCheck.valid) failures.push(`false causality: ${falseCausalCheck.reason}`);

    const singleDriverCheck = validateWhyIsSingleDriver(currentWhy);
    if (!singleDriverCheck.valid) failures.push(...singleDriverCheck.reasons);

    if (failures.length === 0) {
      return { valid: true, correctedWhy: currentWhy, corrections, hardFail: false };
    }

    corrections.push(`WHY-LOGIC pass ${pass + 1}: ${failures.join("; ")}`);

    if (assertionCheck.valid === false && assertionCheck.pattern) {
      const reframed = reframeAssertion(currentWhy, assertionCheck.pattern);
      if (reframed !== currentWhy) {
        currentWhy = enforceSingleSentence(reframed);
        continue;
      }
    }

    currentWhy = buildLogicCorrectedWhy(state, fields.decision, fields.primaryRisk, constraints);
    currentWhy = enforceSingleSentence(currentWhy);
    if (!currentWhy.trim()) {
      currentWhy = enforceSingleSentence(fields.why);
    }
  }

  return {
    valid: false,
    correctedWhy: currentWhy,
    corrections,
    hardFail: false,
  };
}

function formatOutput(fields: CorrectedOutput, baselineContrastLine?: string | null): string {
  const dec = fields.decision.replace(/\.?\s*$/, "");
  const why = fields.why.replace(/\.?\s*$/, "").replace(/^[A-Z]/, c => c.toLowerCase());
  const p1 = `${dec}, because ${why}.`;

  const risk = fields.primaryRisk.replace(/\.?\s*$/, "");
  const p2 = `${risk}.`;

  const rev = fields.whatWouldMakeThisWrong.replace(/\.?\s*$/, "").replace(/^[A-Z]/, c => c.toLowerCase());
  const p3 = `This changes if ${rev}.`;

  const action = fields.doThisNext.replace(/\.?\s*$/, "");
  const p4 = `${action}.`;

  const conf = `Confidence: ${fields.confidence}`;

  const lines: string[] = [];
  if (baselineContrastLine && baselineContrastLine.trim()) {
    lines.push(baselineContrastLine.trim(), "");
  }
  lines.push(p1, "", p2, "", p3, "", p4, "", conf);
  return lines.join("\n");
}

function attemptReversalRecovery(state: DecisionState): string {
  const candidates = [
    state.pressure.breakpoint,
    state.pressure.criticalFailureMode,
    state.stability.reversalThreshold,
  ].filter((c): c is string => !!c && c.trim().length > 0);

  for (const c of candidates) {
    const cleaned = stripBannedPhrases(c);
    if (cleaned.trim().length >= 10) return cleaned;
  }

  const degrading = state.assumptionStatus.assumptions.filter(a => a.critical && a.status === "degrading");
  if (degrading.length > 0) return stripBannedPhrases(degrading[0].text);

  const broken = state.assumptionStatus.assumptions.filter(a => a.critical && a.status === "broken");
  if (broken.length > 0) return stripBannedPhrases(broken[0].text);

  if (state.monitoring.alertConditions.length > 0) return stripBannedPhrases(state.monitoring.alertConditions[0]);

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
        if (cleaned.length > 0) cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
      }
    }
    if (cleaned.trim() && !containsBannedPhrase(cleaned) && !containsGenericPhrase(cleaned) && !detectFakeCompliance(cleaned)) return cleaned;
  }
  return "";
}

function attemptWhyRecovery(state: DecisionState): string {
  return buildStructuredWhy(state);
}

export function applySynthesisCorrectionLayer(state: DecisionState): CorrectionResult {
  const vFlags = validateInputState(state);
  const allCorrections: string[] = [];

  if (vFlags.incompleteDecisionState) {
    console.warn("[SYNTHESIS-CORRECTION] Incomplete DecisionState — flagged, continuing through full pipeline. Missing:", vFlags.missingFields);
    allCorrections.push(`INPUT-FLAGS: incomplete state (${vFlags.missingFields.join(", ")}) — deferred, running full pipeline`);
  }

  const raw: CorrectedOutput = {
    decision: (state.finalDecision || "").trim(),
    primaryRisk: buildSingleRisk(state),
    why: buildStructuredWhy(state),
    whatWouldMakeThisWrong: buildReversal(state),
    doThisNext: buildAction(state),
    confidence: buildConfidence(state),
  };

  const MAX_PASSES = 3;
  let current = { ...raw };
  let lastRuleViolations: string[] = [];

  for (let pass = 0; pass < MAX_PASSES; pass++) {
    if (!current.whatWouldMakeThisWrong.trim()) {
      current.whatWouldMakeThisWrong = attemptReversalRecovery(state);
      if (current.whatWouldMakeThisWrong) allCorrections.push("REVERSAL: recovered from fallback source");
    }
    if (!current.doThisNext.trim()) {
      current.doThisNext = attemptActionRecovery(state);
      if (current.doThisNext) allCorrections.push("ACTION: recovered from fallback source");
    }
    if (!current.why.trim()) {
      current.why = attemptWhyRecovery(state);
      if (current.why) allCorrections.push("WHY: recovered from fallback source");
    }

    const result = runAllValidators(current, state);
    allCorrections.push(...result.corrections);
    current = result.corrected;
    lastRuleViolations = result.ruleViolations;

    if (result.corrections.length === 0 && result.ruleViolations.length === 0) break;

    if (pass === MAX_PASSES - 1 && lastRuleViolations.length > 0) {
      console.warn("[SYNTHESIS-CORRECTION] Unresolved violations after main loop — continuing to downstream layers:", lastRuleViolations);
    }
  }

  const logicResult = enforceWhyLogicCorrectness(current, state);
  if (logicResult.corrections.length > 0) {
    allCorrections.push(...logicResult.corrections);
    current.why = logicResult.correctedWhy;
  }

  const actionStateCheck = validateActionChangesState(current.doThisNext);
  if (!actionStateCheck.valid) {
    allCorrections.push(`ACTION-STATE: ${actionStateCheck.reason}`);
    const recovered = attemptActionRecovery(state);
    if (recovered.trim() && validateActionChangesState(recovered).valid) {
      current.doThisNext = recovered;
      allCorrections.push("ACTION-STATE: recovered operational action from state");
    }
  }

  const alignmentCheck = validateRiskWhyActionAlignment(current);
  if (!alignmentCheck.valid) {
    for (const f of alignmentCheck.failures) {
      allCorrections.push(`ALIGNMENT: ${f}`);
    }
  }

  const TRUST_GATE_PASSES = 2;
  for (let tgPass = 0; tgPass < TRUST_GATE_PASSES; tgPass++) {
    const trustResult = runTrustGate(current, state);
    if (trustResult.passed) break;

    allCorrections.push(`TRUST-GATE pass ${tgPass + 1}: failed sections — ${trustResult.failedSections.join(", ")}`);

    if (trustResult.failedSections.includes("WHY")) {
      const logicRewrite = buildLogicCorrectedWhy(
        state, current.decision, current.primaryRisk,
        detectConstraintCategories(state, current.decision, current.primaryRisk)
      );
      if (logicRewrite.trim()) {
        current.why = logicRewrite;
        allCorrections.push("TRUST-GATE: rewrote WHY for semantic resolution");
      }
    }

    if (trustResult.failedSections.includes("ACTION")) {
      const actionRecovered = attemptActionRecovery(state);
      if (actionRecovered.trim() && !detectFakeCompliance(actionRecovered) && validateActionChangesState(actionRecovered).valid) {
        current.doThisNext = actionRecovered;
        allCorrections.push("TRUST-GATE: rewrote ACTION for operationality");
      }
    }
  }

  vFlags.downstreamCorrectionsExecuted = true;

  const finalEmpty: string[] = [];
  if (!current.decision.trim()) finalEmpty.push("decision");
  if (!current.primaryRisk.trim()) finalEmpty.push("primaryRisk");
  if (!current.why.trim()) finalEmpty.push("why");
  if (!current.whatWouldMakeThisWrong.trim()) finalEmpty.push("whatWouldMakeThisWrong");
  if (!current.doThisNext.trim()) finalEmpty.push("doThisNext");

  const hasLeakage = ["decision", "primaryRisk", "why", "whatWouldMakeThisWrong", "doThisNext"].some(
    f => containsBannedPhrase((current as any)[f])
  );

  if (finalEmpty.length > 0 || hasLeakage) {
    vFlags.finalOutputBlocked = true;
    vFlags.finalBlockReason = finalEmpty.length > 0
      ? `FINAL_OUTPUT_VALIDATION_FAILED: empty fields after full pipeline — ${finalEmpty.join(", ")}`
      : "FINAL_OUTPUT_VALIDATION_FAILED: internal leakage persists after full pipeline";

    console.error("[SYNTHESIS-CORRECTION] Final hard block —", vFlags.finalBlockReason);

    return {
      success: false,
      output: null,
      correctedFields: null,
      corrections: allCorrections,
      hardFail: true,
      hardFailReason: vFlags.finalBlockReason,
      validationFlags: vFlags,
    };
  }

  const output = formatOutput(current, state.baselineContrastLine);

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
    validationFlags: vFlags,
  };
}

const INTERNAL_TOKEN_PATTERNS = [
  /FINAL_OUTPUT_VALIDATION_FAILED/gi,
  /GPT\s+FAILURE/gi,
  /\bphase[_\s]+\d+/gi,
  /\bsynthesis[_\s]+layer/gi,
  /\bcorrection[_\s]+layer/gi,
  /\bvalidation[_\s]+flag/gi,
  /\bstate[_\s]*delta/gi,
  /\bdecision[_\s]*state[_\s]*machine/gi,
  /\bhidden[_\s]+cognition/gi,
  /\boverride[_\s]+audit[_\s]+trail/gi,
  /\bauthority[_\s]+tier/gi,
  /\brun[_\s]+integrity/gi,
  /\bunrecoverable[_\s]+corruption/gi,
  /\bcorruption[_\s]+detected/gi,
  /\bterminal[_\s]+convergence/gi,
  /\bphase[_\s]+executor/gi,
  /\bdashboard\s+(content|data|view)/gi,
  /\bphase\s+log/gi,
  /\bcomparison\s+(data|artifact)/gi,
  /\binternal\s+reasoning/gi,
];

function sanitizeReasonForPublic(reason: string): string {
  let cleaned = stripBannedPhrases(reason);
  for (const pattern of INTERNAL_TOKEN_PATTERNS) {
    pattern.lastIndex = 0;
    cleaned = cleaned.replace(pattern, "").trim();
  }
  cleaned = cleaned.replace(/\s{2,}/g, " ").trim();
  if (!cleaned || cleaned.length < 10) {
    return "Insufficient information to generate a reliable answer.";
  }
  return cleaned;
}

export function buildCorrectionLayerErrorOutput(reason: string): string {
  const cleanReason = sanitizeReasonForPublic(reason);
  const dec = "Unable to produce a verified output for this question";
  const why = cleanReason.replace(/^[A-Z]/, c => c.toLowerCase()).replace(/\.?\s*$/, "");
  const risk = "The input could not be structured into a complete decision";
  const rev = "rerunning with clearer input resolves the extraction failure";
  const action = "Resubmit your question with more specific details today";
  return [
    `${dec}, because ${why}.`,
    "",
    `${risk}.`,
    "",
    `This changes if ${rev}.`,
    "",
    `${action}.`,
    "",
    `Confidence: Medium`,
  ].join("\n");
}
