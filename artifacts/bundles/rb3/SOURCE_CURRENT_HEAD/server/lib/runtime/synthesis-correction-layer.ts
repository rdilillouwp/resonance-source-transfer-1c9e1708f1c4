import type { DecisionState } from "./decision-state";
import { DecisionTerminalState, confidenceLabelToScore } from "./decision-state";

export interface CorrectedOutput {
  decision: string;
  primaryRisk: string;
  why: string;
  whatWouldMakeThisWrong: string;
  doThisNext: string;
  confidence: "High" | "Medium" | "Low";
}

export type CorrectedTextField = Exclude<keyof CorrectedOutput, "confidence">;

export interface SemanticHardeningAudit {
  constraintCanonicalized: boolean;
  canonicalConstraintText: string | null;
  canonicalizationMethod: "deterministic" | "raw_fallback" | "failed" | null;
  whySourceFieldsUsed: string[];
  whyForbiddenSourceDetected: boolean;
  whySemanticIsolationPassed: boolean;
  crossFieldDuplicatesDetected: string[];
  singleActionPurityPassed: boolean;
  singleMonitorPurityPassed: boolean;
}

export interface CorrectionResult {
  success: boolean;
  output: string | null;
  correctedFields: CorrectedOutput | null;
  corrections: string[];
  hardFail: boolean;
  hardFailReason: string | null;
  terminalState?: DecisionTerminalState | null;
  validationFlags?: ValidationFlags;
  reconciledConfidenceScore?: number | null;
  semanticHardeningAudit?: SemanticHardeningAudit;
  /** True when enforceWhyLogicCorrectness exhausted all correction passes with
   *  valid=false — indicates a confirmed unresolvable WHY logic contradiction.
   *  Callers should cap the outcome at advisory; certified is not safe. */
  whyLogicContradicted?: boolean;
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
  // Task #648 — Anti-weakness patterns: shallow decision-abdication phrases
  "consider your priorities",
  "consider your values",
  "consider your situation",
  "only you can decide",
  "only you can know",
  "only you can determine",
  "ultimately only you",
  "there's no clear answer",
  "there is no clear answer",
  "there's no right answer",
  "there is no right answer",
  "no one-size-fits-all",
  "no one size fits all",
];

// Task #648 — Insight content preservation.
// These patterns identify sentences containing non-obvious insight content (Element 4 of the
// HIGH_STAKES_DECISION_CONTRACT: "What Most People Miss"). When present, these sentences must
// NOT be stripped by stripBannedPhrases or flagged as generic by containsGenericPhrase.
// The correction layer filters structured decision fields (why, primaryRisk, etc.) — insight
// content appearing in BLOCK_FULL_ANALYSIS or BLOCK_DEEP_VIEW passes through separately.
// This whitelist protects the rare case where insight phrases appear in parsed structured fields.
const INSIGHT_PRESERVED_PATTERNS: RegExp[] = [
  /\bwhat most (people|advisors?|analysts?|models?|founders?|executives?) miss\b/i,
  /\bcounter.?intuitive(ly)?\b/i,
  /\b(hidden|overlooked|underrated|underestimated|underweighted)\s+(risk|cost|factor|driver|assumption|leverage|downside|danger|trap|dynamic)\b/i,
  /\b(second.?order|second order)\s+(effect|consequence|impact|risk|implication)\b/i,
  /\b(incentive\s+(mismatch|misalignment|trap|problem)|perverse\s+incentive)\b/i,
  /\b(timing\s+(risk|trap|asymmetry|problem|issue))\b/i,
  /\b(structural\s+(asymmetry|mismatch|trap|problem|issue|advantage|disadvantage))\b/i,
  /\b(false\s+(tradeoff|dilemma|assumption|choice|comparison|framing|binary))\b/i,
  /\bthe\s+(real|actual|true|underlying)\s+(question|issue|problem|risk|driver|factor|constraint)\s+(is|isn'?t|here\s+is)\b/i,
  /\b(the\s+trap\s+(is|here)|the\s+paradox\s+(is|here))\b/i,
  /\bwhat\s+(no one|nobody|people|most)\s+(tells?|warns?|mentions?|says?)\b/i,
  /\b(misframed|the\s+framing\s+is (wrong|off)|wrong\s+question|asking the wrong)\b/i,
  /\b(asymmetric|asymmetry)\s+(risk|return|bet|downside|upside)\b/i,
  /\b(survivorship\s+bias|selection\s+bias|availability\s+heuristic|anchoring\s+bias)\b/i,
  /\b(non.?obvious|not.?obvious)\s+(insight|risk|factor|point|issue|implication|consequence)\b/i,
];

// Returns true if the text contains non-obvious insight content that must be preserved.
function containsInsightContent(text: string): boolean {
  return INSIGHT_PRESERVED_PATTERNS.some(p => p.test(text));
}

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
      // Task #648: Preserve sentences containing non-obvious insight content (Element 4 of
      // HIGH_STAKES_DECISION_CONTRACT). Even if they contain a banned phrase incidentally,
      // insight-bearing sentences must not be stripped.
      result = sentences.filter(s => !phraseRegex.test(s) || containsInsightContent(s)).join(" ");
    }
  }

  for (const pattern of SENTENCE_KILL_PATTERNS) {
    if (pattern.test(result)) {
      const sentences = result.split(/(?<=\.)\s+/);
      // Task #648: Same insight preservation — do not strip insight-bearing sentences via SENTENCE_KILL_PATTERNS.
      result = sentences.filter(s => !pattern.test(s) || containsInsightContent(s)).join(" ");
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

// Task #648 — All decision-abdication / weak-output patterns that must ALWAYS trigger correction.
// These are NEVER bypassed by insight content — a synthesis output containing any of these strings
// has failed the anti-weakness requirement regardless of what else it says.
// This includes: unconditioned "it depends", pros/cons without a decisive conclusion,
// decision-deferral language, and absence-of-answer patterns.
const ANTI_WEAKNESS_ALWAYS_TRIGGER = new Set([
  // Bare "it depends" — synthesis output should never end here; conditioned variants are caught
  // by the shallow synthesis guard, but bare presence in correction-layer field output is always weak.
  "it depends",
  // Pros-and-cons presentation without a decisive bottom line
  "pros and cons",
  "pros & cons",
  "weigh the pros",
  "advantages and disadvantages",
  "advantages & disadvantages",
  // Decision deferral: consider-your-X family
  "consider your priorities",
  "consider your values",
  "consider your situation",
  "consider your goals",
  "consider your needs",
  "consider your circumstances",
  // Decision deferral: only-you-can family
  "only you can decide",
  "only you can know",
  "only you can determine",
  "ultimately only you",
  "you're the only one",
  "you are the only one",
  // No-answer / no-clear-answer family
  "there's no clear answer",
  "there is no clear answer",
  "there's no right answer",
  "there is no right answer",
  "there is no single answer",
  "there's no single answer",
  "there is no perfect answer",
  "there's no perfect answer",
  "no one-size-fits-all",
  "no one size fits all",
  "every situation is different",
  "every situation is unique",
]);

function containsGenericPhrase(text: string): boolean {
  const lower = text.toLowerCase();

  // Anti-weakness phrases: always trigger correction — NOT bypassed by insight content.
  // A field containing "The timing risk here is typically underweighted, and ultimately only you can decide"
  // must still be flagged because "ultimately only you can decide" is a decision-abdication pattern.
  if ([...ANTI_WEAKNESS_ALWAYS_TRIGGER].some(p => lower.includes(p))) return true;

  // Task #648: For other generic phrases (e.g., "typically", "generally", "in general"),
  // allow them through when the text contains non-obvious insight content.
  // Example: "The timing risk here is typically underestimated" should NOT be flagged as generic.
  if (containsInsightContent(text)) return false;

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
  "suggest", "recommend", "in most cases",
];

const ADVISORY_LANGUAGE_PATTERNS = [
  "lean toward",
  "best course",
  "more prudent",
  "safer path",
  "safer move",
  "better option",
  "wise to",
  "advisable",
  "smarter move",
];

const COMPARATIVE_DECISION_PATTERNS = [
  /\bsafer\s+move\b/i,
  /\blean\s+toward\b/i,
  /\bbest\s+course\b/i,
  /\bmore\s+prudent\b/i,
  /\bsafer\s+path\b/i,
  /\bbetter\s+option\b/i,
  /\bwise\s+to\b/i,
  /\badvisable\b/i,
  /\bsmarter\s+move\b/i,
  /\bthe\s+safer\b/i,
  /\bthe\s+better\b/i,
  /\bthe\s+smarter\b/i,
  /\byou\s+should\s+lean\b/i,
];

const CONJUNCTION_LIST_PATTERN = /\b(?:because of|due to)\s+[^,]+,\s+[^,]+,?\s+and\s+/i;

function countSentences(text: string): number {
  if (!text.trim()) return 0;
  return text.split(/[.!?]+\s+/).filter(s => s.trim().length > 3).length
    + (text.trim().match(/[.!?]$/) ? 0 : 0)
    || (text.trim().length > 3 ? 1 : 0);
}

function enforceSentenceLimit(text: string, max: number): string {
  if (!text.trim()) return "";
  const sentences = text.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 3);
  if (sentences.length <= max) return text;
  return sentences.slice(0, max).join(" ");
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

  // Count causal connectors — a single connector indicates a genuine
  // condition→consequence structure and exempts the clause-list checks.
  // Multiple "because / since / given that" in the same sentence indicates
  // several independent causal drivers chained together, which must NOT be
  // exempted even though each branch contains a condition-consequence marker.
  const causalConnectorRe = /\b(outweigh|overrid|takes?\s+priority|more\s+important|aligns?\s+with|because|since|which\s+means|given\s+that|creates?\s+(?:a\s+)?risk|carries?\s+(?:unacceptable|greater))\b/gi;
  const causalMatches = why.match(causalConnectorRe) || [];
  const hasSingleCausalChain = causalMatches.length === 1;
  // Only short-circuit when there is exactly one causal connector — multiple
  // connectors mean multiple drivers which the checks below should still catch.
  if (hasSingleCausalChain) return { valid: true, reasons };

  if (CONJUNCTION_LIST_PATTERN.test(why)) {
    reasons.push("conjunction creates list in WHY");
  }
  const clauses = why.split(/[,;]\s*(?:and|or)\b/i);
  if (clauses.length > 2) {
    reasons.push(`WHY joins ${clauses.length} independent clauses with and/or — must be single driver`);
  }
  const listPattern = /\b(?:and|or)\b.*\b(?:and|or)\b.*\b(?:and|or)\b/i;
  if (listPattern.test(why)) {
    reasons.push("WHY contains 3+ and/or connectors suggesting a list of drivers");
  }
  return { valid: reasons.length === 0, reasons };
}

function validateFieldBannedLanguage(
  text: string,
  fieldName: "decision" | "why" | "primaryRisk" | "whatWouldMakeThisWrong" | "doThisNext"
): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const lower = text.toLowerCase();

  if (fieldName === "decision" || fieldName === "why") {
    for (const hedge of HEDGING_WORDS) {
      if (lower.includes(hedge)) {
        reasons.push(`zero-tolerance hedging in ${fieldName}: '${hedge}'`);
      }
    }
    for (const advisory of ADVISORY_LANGUAGE_PATTERNS) {
      // BUG-25: WHY fields may legitimately express reasoning connectors that
      // overlap with advisory patterns (e.g. "wise to" as part of "the wiser
      // trade-off"). Enforce zero-tolerance only on DECISION and RISK fields.
      if (fieldName !== "decision") continue;
      if (lower.includes(advisory)) {
        reasons.push(`zero-tolerance advisory language in ${fieldName}: '${advisory}'`);
      }
    }
  } else if (fieldName === "whatWouldMakeThisWrong" || fieldName === "doThisNext") {
    for (const advisory of ADVISORY_LANGUAGE_PATTERNS) {
      if (lower.includes(advisory)) {
        reasons.push(`advisory language in ${fieldName}: '${advisory}'`);
      }
    }
    for (const hedge of HEDGING_WORDS) {
      if (lower.includes(hedge)) {
        reasons.push(`hedging in ${fieldName}: '${hedge}'`);
      }
    }
  } else if (fieldName === "primaryRisk") {
    for (const advisory of ADVISORY_LANGUAGE_PATTERNS) {
      if (lower.includes(advisory)) {
        const isOutcomeFraming = /\b(safer|better|smarter|wiser)\s+(move|option|path|course|choice)\b/i.test(text);
        if (isOutcomeFraming) {
          reasons.push(`outcome-framing advisory language in RISK: '${advisory}'`);
        }
      }
    }
  }

  return { valid: reasons.length === 0, reasons };
}

function validateDominantAssertion(text: string, fieldName: string): { valid: boolean; reason: string } {
  if (!text.trim()) return { valid: true, reason: "" };

  const semicolonClauses = text.split(/;\s*/);
  if (semicolonClauses.length > 1) {
    const substantiveClauses = semicolonClauses.filter(c => c.trim().split(/\s+/).length >= 4);
    if (substantiveClauses.length > 1) {
      return { valid: false, reason: `${fieldName} contains ${substantiveClauses.length} independent assertions joined by semicolons` };
    }
  }

  const dashClauses = text.split(/\s+—\s+/);
  if (dashClauses.length > 2) {
    return { valid: false, reason: `${fieldName} contains ${dashClauses.length} em-dash-separated claims` };
  }

  const causalPatterns = [
    /\bbecause\b/i, /\bsince\b/i, /\bdue to\b/i, /\bwhich means\b/i,
    /\bwhich creates\b/i, /\bwhich causes\b/i, /\bleading to\b/i,
    /\bresulting in\b/i, /\bcausing\b/i, /\btherefore\b/i,
  ];
  let causalCount = 0;
  for (const p of causalPatterns) {
    if (p.test(text)) causalCount++;
  }
  if (causalCount >= 2) {
    const stripped = text.replace(/\bbecause\b[^,.]*/i, "").trim();
    const hasSecondCause = causalPatterns.some(p => p.test(stripped));
    if (hasSecondCause) {
      return { valid: false, reason: `${fieldName} has multiple independent causal claims (${causalCount} causal connectors)` };
    }
  }

  return { valid: true, reason: "" };
}

function validateDecisionFrame(decision: string): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!decision.trim()) return { valid: false, reasons: ["empty"] };

  for (const pattern of COMPARATIVE_DECISION_PATTERNS) {
    if (pattern.test(decision)) {
      reasons.push(`comparative/advisory framing: ${pattern.source}`);
    }
  }

  const hasPresentTense = /\bis\b|\bare\b|\bcreates\b|\bremoves\b|\bintroduces\b|\bmeans\b|\brequires\b/i.test(decision);
  const hasFutureWeak = /\bwould be\b|\bshould be\b|\bmight be\b/i.test(decision);
  if (hasFutureWeak && !hasPresentTense) {
    reasons.push("decision is not present-tense / outcome-final");
  }

  const isConstraintAnchored = /\bgiven\b|\bwith\b|\bunder\b|\bbecause\b|\bsince\b|\bbefore\b|\bafter\b|\bwithin\b/i.test(decision) ||
    /\bis a mistake\b|\bis correct\b|\bis the (right|wrong)\b|\bcannot\b|\bmust not\b|\bdo not\b|\bdon't\b|\bshould not\b|\bshouldn't\b/i.test(decision);
  const isDecisive = /\b(keep|stay|quit|leave|take|accept|reject|do not|don't|wait|hold|proceed|cancel|sell|buy|start|stop|fire|hire|sign|delay|enroll|move|switch|cut|close|open|deposit|withdraw|launch|deploy|submit)\b/i.test(decision);

  const isImperativeForm = /^[A-Z][a-z]+\s+(the|your|my|this|that|a|an)\s/i.test(decision) && isDecisive;
  const isOutcomeFinal = /\bnow\b|\btoday\b|\bimmediately\b|\bnot\b/i.test(decision);

  if (!isConstraintAnchored && !isDecisive) {
    reasons.push("decision is not constraint-anchored or deterministic");
  }
  if (!isConstraintAnchored && isDecisive && !isImperativeForm && !isOutcomeFinal) {
    reasons.push("decision is decisive but not constraint-anchored — must reference the governing constraint or use imperative outcome-final form");
  }

  return { valid: reasons.length === 0, reasons };
}

function validateAntiBlending(
  text: string,
  fieldName: "why" | "primaryRisk" | "whatWouldMakeThisWrong"
): { valid: boolean; reason: string } {
  if (!text.trim()) return { valid: true, reason: "" };

  if (fieldName === "why") {
    const joiners = /\b(and|or|while|but)\b/gi;
    const matches = text.match(joiners) || [];
    if (matches.length >= 1) {
      const parts = text.split(/\b(?:and|or|while|but)\b/i).map(p => p.trim()).filter(p => p.length > 10);
      if (parts.length >= 2) {
        const firstHasCausal = /\b(because|since|due to|risk|loss|harm|fail|creates|removes|threatens|cannot|without|income|savings|depend|child|family|financial|stability)\b/i.test(parts[0]);
        const secondHasCausal = /\b(because|since|due to|risk|loss|harm|fail|creates|removes|threatens|cannot|without|income|savings|depend|child|family|financial|stability)\b/i.test(parts[1]);
        if (firstHasCausal && secondHasCausal) {
          return { valid: false, reason: "WHY contains multiple independent causal drivers joined by conjunction" };
        }
      }
    }
  }

  if (fieldName === "primaryRisk") {
    const andParts = text.split(/\band\b/i).map(p => p.trim()).filter(p => p.length > 15);
    if (andParts.length >= 2) {
      const bases = andParts.filter(p =>
        /\b(risk|loss|harm|fail|collapse|regress|decline|drain|exhaust|damage|break|default|struggle)\b/i.test(p)
      );
      if (bases.length >= 2) {
        const firstTopic = extractTopicKeywords(andParts[0]);
        const secondTopic = extractTopicKeywords(andParts[1]);
        const overlap = firstTopic.filter(w => secondTopic.includes(w));
        if (overlap.length === 0) {
          return { valid: false, reason: "RISK contains multiple independent causal bases" };
        }
      }
    }
  }

  if (fieldName === "whatWouldMakeThisWrong") {
    const andParts = text.split(/\band\b/i).map(p => p.trim()).filter(p => p.length > 10);
    if (andParts.length >= 2) {
      const firstTopic = extractTopicKeywords(andParts[0]);
      const secondTopic = extractTopicKeywords(andParts[1]);
      const overlap = firstTopic.filter(w => secondTopic.includes(w));
      if (overlap.length === 0) {
        return { valid: false, reason: "REVERSAL contains compound conditions representing different underlying shifts" };
      }
    }
  }

  return { valid: true, reason: "" };
}

function extractTopicKeywords(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4);
}

function validateSingleAction(text: string): { valid: boolean; reason: string } {
  if (!text.trim()) return { valid: true, reason: "" };

  const verbPattern = /\b(cut|reduce|increase|save|earn|spend|secure|close|sign|deliver|complete|finish|submit|send|file|book|schedule|automate|cancel|negotiate|register|enroll|deposit|transfer|withdraw|hire|fire|assign|delegate|ship|publish|release|launch|deploy|open|create|build|set\s+up|apply|request|purchase|sell|list|post|call|email|meet|talk|speak|write|draft|prepare|gather|collect|calculate|update|notify|inform|tell|ask|pause|stop|start|begin|cancel|terminate|end|switch|move|relocate)\b/gi;
  const verbs = text.match(verbPattern) || [];
  const uniqueVerbs = [...new Set(verbs.map(v => v.toLowerCase()))];

  const firstVerb = verbs[0];
  const firstVerbIndex = firstVerb ? text.toLowerCase().indexOf(firstVerb.toLowerCase()) : -1;
  const isFirstVerbLeading = firstVerbIndex >= 0 && firstVerbIndex < 15;

  const temporalNounPatterns = /\b(end\s+of|start\s+of|beginning\s+of|close\s+of|open\s+of)\b/i;
  const subordinateModifiers = verbs.filter((v, i) => {
    if (i === 0) return false;
    const vLower = v.toLowerCase();
    const vPos = text.toLowerCase().indexOf(vLower, firstVerbIndex + 1);
    if (vPos < 0) return false;
    const preceding = text.slice(Math.max(0, vPos - 15), vPos).toLowerCase();
    const isDeterminerModified = /\b(the|a|an|your|my|this|that|its|each)\b\s*\w*\s*$/.test(preceding);
    const surrounding = text.slice(Math.max(0, vPos - 5), Math.min(text.length, vPos + vLower.length + 10));
    const isTemporalNoun = temporalNounPatterns.test(surrounding);
    return isDeterminerModified || isTemporalNoun;
  });

  const primaryVerbs = uniqueVerbs.filter(v => !subordinateModifiers.some(s => s.toLowerCase() === v));

  if (primaryVerbs.length > 2) {
    return { valid: false, reason: `DO THIS NEXT contains ${primaryVerbs.length} primary action verbs (${primaryVerbs.join(", ")}) — must have one or two primary actions` };
  }

  if (primaryVerbs.length === 2) {
    const hasSimpleAnd = /\band\b/i.test(text);
    const hasSequentialChain = /\b(and then|then|followed by|after that|next|also|additionally)\b/i.test(text);
    if (!hasSimpleAnd || hasSequentialChain) {
      return { valid: false, reason: `DO THIS NEXT contains ${primaryVerbs.length} primary action verbs (${primaryVerbs.join(", ")}) without a simple conjunction — must form a single chained step` };
    }
  }

  const chainedPattern = /\b(and then|then|followed by|after that|next|also|additionally)\b/i;
  const singleAndPattern = /\band\b/gi;
  const andMatches = text.match(singleAndPattern) || [];
  if (chainedPattern.test(text) && andMatches.length > 1) {
    return { valid: false, reason: "DO THIS NEXT contains chained action sequence" };
  }

  const byGerund = /\bby\s+\w+ing\b/i;
  if (byGerund.test(text)) {
    const afterBy = text.split(/\bby\b/i).slice(1).join(" ");
    const gerundVerbs = afterBy.match(/\b\w+ing\b/gi) || [];
    const uniqueGerunds = [...new Set(gerundVerbs.map(v => v.toLowerCase()))];
    if (uniqueGerunds.length > 1) {
      const hasAnd = /\band\b/i.test(afterBy);
      if (hasAnd) {
        return { valid: false, reason: "DO THIS NEXT introduces multiple action paths via 'by X-ing and Y-ing'" };
      }
    }
  }

  return { valid: true, reason: "" };
}


function validateReversalSufficiency(
  reversal: string,
  state: DecisionState
): { valid: boolean; reason: string } {
  if (!reversal.trim()) return { valid: true, reason: "" };
  if (!state.constraintSelection) return { valid: true, reason: "" };

  const dominant = state.constraintSelection.dominant;
  const discarded = state.constraintSelection.discarded || [];
  if (!dominant || discarded.length === 0) return { valid: true, reason: "" };

  const reversalLower = reversal.toLowerCase();
  const dominantLower = dominant.toLowerCase();
  const dominantWords = dominantLower.replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4);

  const reversalRefsDominant = dominantWords.some(w => reversalLower.includes(w));
  if (!reversalRefsDominant) {
    return { valid: false, reason: "reversal condition does not reference the dominant constraint — cannot be sufficient to overturn it" };
  }

  const nextBest = findNextBestSurvivingConstraint(state);
  if (nextBest) {
    const nextBestWords = nextBest.toLowerCase().replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4);
    const reversalRefsNextBest = nextBestWords.some(w => reversalLower.includes(w));
    const hasOverturnLanguage = /\b(if|when|unless|only\s+if|except\s+when|drops?\s+below|falls?\s+below|exceeds?|reaches|reverses?|changes?|shifts?|eliminates?|removes?|invalidates?|overrides?)\b/i.test(reversal);

    if (!reversalRefsNextBest && !hasOverturnLanguage) {
      return {
        valid: false,
        reason: `reversal does not demonstrate sufficiency to overturn dominant constraint against next-best surviving constraint "${nextBest.slice(0, 40)}" — must specify condition that would make the dominant no longer outweigh the alternative`,
      };
    }
  }

  return { valid: true, reason: "" };
}

function findNextBestSurvivingConstraint(state: DecisionState): string | null {
  if (!state.constraintSelection) return null;

  const eliminations = state.constraintSelection.eliminations || [];
  if (eliminations.length === 0) return null;

  const lastRound = eliminations[eliminations.length - 1];
  if (lastRound && lastRound.loser) return lastRound.loser;

  const discarded = state.constraintSelection.discarded || [];
  if (discarded.length > 0) return discarded[0];

  return null;
}

function validateSynthesisOverrideGuard(
  fields: CorrectedOutput,
  state: DecisionState
): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!state.constraintSelection) return { valid: true, reasons };

  const discarded = state.constraintSelection.discarded || [];
  if (discarded.length === 0) return { valid: true, reasons };

  const fieldsToCheck: { name: string; value: string }[] = [
    { name: "DECISION", value: fields.decision },
    { name: "WHY", value: fields.why },
    { name: "PRIMARY RISK", value: fields.primaryRisk },
  ];

  for (const discardedConstraint of discarded) {
    const discardedWords = discardedConstraint.toLowerCase().replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 3);
    if (discardedWords.length === 0) continue;

    for (const field of fieldsToCheck) {
      const fieldLower = field.value.toLowerCase();

      if (discardedConstraint.length <= 20) {
        const exactMatch = fieldLower.includes(discardedConstraint.toLowerCase());
        if (exactMatch) {
          reasons.push(`${field.name} contains exact discarded constraint "${discardedConstraint.slice(0, 60)}"`);
          continue;
        }
      }

      const matchCount = discardedWords.filter(w => fieldLower.includes(w)).length;
      const matchRatio = discardedWords.length > 0 ? matchCount / discardedWords.length : 0;
      const EPSILON = 1e-9;

      if (matchRatio >= 0.5 - EPSILON) {
        reasons.push(`${field.name} semantically references discarded constraint "${discardedConstraint.slice(0, 60)}"`);
      }
    }
  }

  const dominant = state.constraintSelection.dominant;
  if (dominant && state.dominantConstraint && dominant !== state.dominantConstraint) {
    reasons.push("constraintSelection.dominant diverged from state.dominantConstraint — synthesis may have distorted outcome");
  }

  if (dominant) {
    const dominantWords = dominant.toLowerCase().replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4);
    if (dominantWords.length > 0) {
      const decisionLower = fields.decision.toLowerCase();
      const whyLower = fields.why.toLowerCase();
      const decisionAligned = dominantWords.some(w => decisionLower.includes(w));
      const whyAligned = dominantWords.some(w => whyLower.includes(w));

      if (!decisionAligned && !whyAligned && fields.decision.trim().length > 10 && fields.why.trim().length > 10) {
        reasons.push(`DECISION and WHY do not semantically align with dominant constraint "${dominant.slice(0, 40)}" — synthesis may have drifted from actual state outcome`);
      }
    }
  }

  if (state.finalDecision && fields.decision.trim()) {
    const stateDecisionWords = state.finalDecision.toLowerCase().replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4);
    const outputDecisionWords = fields.decision.toLowerCase().replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 4);
    if (stateDecisionWords.length > 2 && outputDecisionWords.length > 2) {
      const overlap = outputDecisionWords.filter(w => stateDecisionWords.includes(w));
      if (overlap.length === 0) {
        reasons.push("DECISION output has no semantic overlap with state.finalDecision — synthesis may have replaced the actual decision");
      }
    }
  }

  return { valid: reasons.length === 0, reasons };
}

function validateSparseInputConfidence(
  state: DecisionState
): { cappedAt: "High" | "Medium" | "Low" | null; reason: string } {
  if (state.stability.stabilityVerdict === "unstable" ||
      state.stability.volatilityLevel === "high" ||
      state.monitoring.systemState === "critical") {
    return { cappedAt: "Low", reason: "instability detected (unstable verdict, high volatility, or critical state) — caps at Low" };
  }

  if (state.constraintSelection?.tieBreakUsed) {
    return { cappedAt: "Medium", reason: "tie-break was used during constraint selection — caps at Medium" };
  }

  const userInput = state.metadata.userInput || "";
  const hasConcreteTradeoff = /\b(vs\.?|versus|or|instead of|compared to|trade.?off|cost.?benefit)\b/i.test(userInput) &&
    /\b(money|income|salary|\$\d|savings|time|months?|years?|family|child|kids?|career|job)\b/i.test(userInput);
  const hasConsequenceWeight = /\b(risk|lose|losing|fail|bankrupt|harm|damage|irreversible|permanent|critical|urgent)\b/i.test(userInput);
  const hasEnoughEvidence = state.activeConstraints.length >= 1 && !!state.dominantConstraint;

  if (!hasConcreteTradeoff && !hasConsequenceWeight) {
    return { cappedAt: "Low", reason: "sparse input — missing concrete tradeoff and consequence weight" };
  }
  if (!hasEnoughEvidence) {
    return { cappedAt: "Low", reason: "sparse input — insufficient evidence for dominant constraint grounding" };
  }

  const isFallbackMode = state.pressure.pressureVerdict === "fragile"
    || state.stability.stabilityVerdict === "conditional"
    || (state.stability.confidenceScore !== null && state.stability.confidenceScore <= 0.5);
  if (isFallbackMode) {
    return { cappedAt: "Low", reason: "fallback mode continuation — fragile pressure, conditional stability, or low confidence score caps at Low" };
  }

  return { cappedAt: null, reason: "" };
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

  const FUZZY_WHEN_REJECTED = [
    /\bbefore things get worse\b/i,
    /\bin the near term\b/i,
    /\beventually\b/i,
    /\bat some point\b/i,
    /\bdown the (road|line)\b/i,
    /\bin time\b/i,
    /\bsooner or later\b/i,
  ];
  const hasFuzzyWhen = FUZZY_WHEN_REJECTED.some(p => p.test(lower));
  if (hasFuzzyWhen) {
    reasons.push("WHEN uses rejected fuzzy temporal language");
  }

  const hasExplicitWhen = /\b(within|before|after|by|during|in\s+\d|over\s+\d|\d+\s*(?:days?|weeks?|months?|years?)|immediately|today|tomorrow|this\s+(?:week|month|quarter|year)|next\s+(?:week|month|quarter|year)|once|as soon as|now|right now|already|transition|critical\s+time|formative|window)\b/i.test(lower);
  const hasContingencyWhen = /\b(if\s+\w+\s+(?:leave|change|switch|quit|take|accept|start|lose|drop|miss|fail)|when\s+\w+\s+(?:leave|change|switch|quit|take|happen|run out|expire|end)|until\s+\w+\s+(?:stabilize|recover|secure|find|land))\b/i.test(lower);
  const hasWhen = hasExplicitWhen || hasContingencyWhen;
  if (!hasWhen && !hasFuzzyWhen) {
    if (hasWho && hasWhat) {
      reasons.push("missing WHEN — no explicit timeframe, implied timing window, or contingency event");
    } else {
      reasons.push("missing WHEN it happens");
    }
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

  const COMMON_TEMPORAL_REFS = /^(?:2|3|4|5|6|7|8|9|10|12|18|24|30|36|48|60|90|180|365)$/;

  let result = text;
  const reversalNumbers = (text.match(/\$?\d[\d,.]*%?/g) || []);
  for (const rn of reversalNumbers) {
    const rawNum = rn.replace(/[$,%]/g, "").replace(/,/g, "");
    const isFromInput = inputNumbers.some(inn => inn === rawNum);
    if (!isFromInput) {
      const surroundingContext = text.slice(
        Math.max(0, text.indexOf(rn) - 20),
        Math.min(text.length, text.indexOf(rn) + rn.length + 20)
      );
      const isTemporalRef = /\b(?:days?|weeks?|months?|years?|hours?)\b/i.test(surroundingContext) && COMMON_TEMPORAL_REFS.test(rawNum);
      const isRangeRef = /\d+[-–]\d+\s*(?:days?|weeks?|months?|years?)/i.test(surroundingContext);
      if (!isTemporalRef && !isRangeRef) {
        result = result.replace(new RegExp(rn.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*", "g"), "a substantial amount ");
      }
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

function validateWhy(why: string, dominantConstraint: string | null, decision: string, state?: DecisionState | null): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!why.trim()) { reasons.push("empty"); return { valid: false, reasons }; }

  const sentences = why.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 3);
  // No hard sentence cap on Why — depth is controlled by word-count soft ceilings in the serializer.

  for (const s of sentences) {
    const check = validateSentenceCompleteness(s);
    if (!check.valid) reasons.push(`sentence fragment: ${check.reason}`);
  }

  for (const banned of WHY_BANNED_LANGUAGE) {
    if (why.toLowerCase().includes(banned)) reasons.push(`banned language: '${banned}'`);
  }

  const whyLower = why.toLowerCase();
  const multiCauseJoiners = /\b(?:and|or|while|but)\b/gi;
  const joinerMatches = whyLower.match(multiCauseJoiners) || [];
  if (joinerMatches.length >= 1) {
    const parts = why.split(/\b(?:and|or|while|but)\b/i).map(p => p.trim()).filter(p => p.length > 10);
    if (parts.length >= 2) {
      const p1HasCause = /\b(because|since|due to|risk|loss|harm|fail|income|savings|child|family|financial|stability|depend|deadline|runway|irreversib)\b/i.test(parts[0]);
      const p2HasCause = /\b(because|since|due to|risk|loss|harm|fail|income|savings|child|family|financial|stability|depend|deadline|runway|irreversib)\b/i.test(parts[1]);
      if (p1HasCause && p2HasCause) {
        reasons.push("WHY joins multiple causal drivers with conjunction — must be single driver");
      }
    }
  }

  const singleDriverCheck = validateWhyIsSingleDriver(why);
  if (!singleDriverCheck.valid) {
    reasons.push(...singleDriverCheck.reasons);
  }

  if (dominantConstraint && dominantConstraint.trim()) {
    const normalizedWhy = why.toLowerCase().replace(/[^a-z0-9\s]/g, "").trim();
    const normalizedDominant = dominantConstraint.toLowerCase().replace(/[^a-z0-9\s]/g, "").trim();
    const dominantWords = normalizedDominant.split(/\s+/).filter(w => w.length > 4);
    const matchCount = dominantWords.filter(w => normalizedWhy.includes(w)).length;
    const overlapRatio = dominantWords.length > 0 ? matchCount / dominantWords.length : 1;
    if (overlapRatio < 0.4) {
      reasons.push("WHY does not align to dominantConstraint — must use dominant constraint verbatim");
    }
  }

  if (state?.constraintSelection?.discarded && state.constraintSelection.discarded.length > 0) {
    for (const discarded of state.constraintSelection.discarded) {
      const discardedWords = discarded.toLowerCase().replace(/[^a-z\s]/g, "").split(/\s+/).filter(w => w.length > 5);
      if (discardedWords.length < 2) continue;
      const matchCount = discardedWords.filter(w => whyLower.includes(w)).length;
      const matchRatio = discardedWords.length > 0 ? matchCount / discardedWords.length : 0;
      if (matchRatio >= 0.5) {
        reasons.push(`WHY semantically references discarded constraint: "${discarded.slice(0, 60)}"`);
      }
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

const CAUSAL_STOPWORDS = new Set([
  "the", "a", "an", "is", "are", "was", "were", "be", "been", "being",
  "to", "of", "in", "for", "on", "with", "at", "by", "from", "as",
  "or", "and", "but", "if", "not", "no", "this", "that", "it", "its",
  "will", "would", "could", "should", "may", "might", "can", "has",
  "have", "had", "do", "does", "did", "than", "more", "most", "very",
]);

function extractCausalKeywords(sentence: string): Set<string> {
  const words = sentence.toLowerCase().replace(/[^a-z0-9\s]/g, "").split(/\s+/);
  return new Set(words.filter(w => w.length >= 3 && !CAUSAL_STOPWORDS.has(w)));
}

export function canonicalizeDominantConstraint(state: DecisionState): { canonical: string | null; method: "deterministic" | "raw_fallback" | "failed" } {
  const candidates = state.constraintSelection?.candidates || [];
  const dominantText = state.constraintSelection?.dominant || state.dominantConstraint || "";
  if (!dominantText.trim()) return { canonical: null, method: "failed" };

  // Priority 1: Use the raw dominant text directly when it is a coherent phrase.
  // The dominant text is the model's actual extracted constraint — it is always more
  // semantically accurate than a template built from keyword-level structured fields
  // (affectedSystem/failureMode/consequencePath), which break down on short values.
  const isBlendedTradeoff = /\bif\s+I\s+(leave|stay|go|take|accept|reject)\b/i.test(dominantText)
    && /\bbut\b/i.test(dominantText);

  if (!isBlendedTradeoff && dominantText.trim().length >= 15) {
    const capitalized = dominantText.trim().charAt(0).toUpperCase() + dominantText.trim().slice(1);
    return { canonical: capitalized, method: "deterministic" };
  }

  // Priority 2: Structured construction from candidate fields — only when dominant
  // text is too short or is a blended tradeoff, AND the failureMode is a multi-word
  // phrase (single-word failureMode values like "reduce" produce broken fragments).
  const dominantCandidate = candidates.find(c => c.constraint === dominantText)
    || candidates.find(c => dominantText.includes(c.constraint) || c.constraint.includes(dominantText));

  if (dominantCandidate && dominantCandidate.affectedSystem && dominantCandidate.failureMode) {
    const system = dominantCandidate.affectedSystem.trim();
    const failure = dominantCandidate.failureMode.trim();
    const consequence = dominantCandidate.consequencePath?.trim();

    // Guard: failureMode must be a meaningful phrase, not a bare keyword
    if (failure.split(/\s+/).length >= 2) {
      const normalizedFailure = failure.startsWith("loss of") || failure.startsWith("lack of")
        || failure.startsWith("reduction") || failure.startsWith("deterioration")
        ? failure
        : `loss of ${failure}`;

      const canonical = consequence
        ? `${normalizedFailure} for ${system} leading to ${consequence}`
        : `${normalizedFailure} for ${system}`;

      const cleaned = canonical.replace(/\s{2,}/g, " ").trim();
      if (cleaned.length >= 15) {
        const capitalized = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
        return { canonical: capitalized, method: "raw_fallback" };
      }
    }
  }

  return { canonical: null, method: "failed" };
}

const REVERSAL_PHRASES_IN_WHY = [
  /\bthis\s+changes?\s+if\b/i,
  /\bconfirmed\s+by\b/i,
  /\bwithin\s+the\s+next\s+\d/i,
  /\breevaluat/i,
  /\btrigger\b/i,
  /\bwould\s+change\s+the\s+answer\b/i,
  /\bwhat\s+would\s+make\s+this\s+wrong\b/i,
  /\bif\s+.{5,}\s+then\s+reconsider\b/i,
];

const RISK_PHRASES_IN_REVERSAL = [
  /\bcompromises?\b/i,
  /\bfails?\s+when\b/i,
  /\brisk\s+of\b/i,
  /\bdownside\b/i,
  /\bdeterioration\b/i,
  /\bworsening\b/i,
  /\bloss\s+of\s+.{3,}\s+stability\b/i,
];

const ACTION_VERBS_IN_RISK = [
  /\b(allocate|schedule|revise|plan|create|build|set\s+up|establish|implement|execute|organize|arrange|prepare|draft|submit|complete|finalize)\b/i,
];

const MONITOR_LANGUAGE_OUTSIDE_SIGNAL = [
  /\breevaluation\s+trigger\b/i,
  /\bmonitor\b/i,
  /\balert\s+condition\b/i,
  /\bwatch\s+for\b/i,
  /\bcheck\s+(back|in|on)\b/i,
  /\bperiodic(ally)?\s+review\b/i,
];

function computeKeywordOverlap(textA: string, textB: string): number {
  const kwA = extractCausalKeywords(textA);
  const kwB = extractCausalKeywords(textB);
  if (kwA.size === 0 || kwB.size === 0) return 0;
  const smaller = kwA.size <= kwB.size ? kwA : kwB;
  const larger = kwA.size <= kwB.size ? kwB : kwA;
  const shared = [...smaller].filter(w => larger.has(w)).length;
  return shared / smaller.size;
}

interface CrossFieldIsolationResult {
  passed: boolean;
  contaminations: string[];
  fieldToRewrite: keyof CorrectedOutput | null;
}

const FIELD_PRIORITY: (keyof CorrectedOutput)[] = ["decision", "why", "primaryRisk", "whatWouldMakeThisWrong", "doThisNext"];

function validateCrossFieldIsolation(fields: CorrectedOutput): CrossFieldIsolationResult {
  const contaminations: string[] = [];

  const pairs: [keyof CorrectedOutput, keyof CorrectedOutput][] = [
    ["why", "primaryRisk"],
    ["why", "whatWouldMakeThisWrong"],
    ["primaryRisk", "whatWouldMakeThisWrong"],
    ["primaryRisk", "doThisNext"],
  ];

  for (const [a, b] of pairs) {
    if (!fields[a].trim() || !fields[b].trim()) continue;
    const overlap = computeKeywordOverlap(fields[a], fields[b]);
    if (overlap > 0.5) {
      contaminations.push(`keyword_overlap:${a}/${b}(${(overlap * 100).toFixed(0)}%)`);
    }
  }

  if (fields.why.trim()) {
    for (const pattern of REVERSAL_PHRASES_IN_WHY) {
      if (pattern.test(fields.why)) {
        contaminations.push(`reversal_phrase_in_why:${pattern.source}`);
        break;
      }
    }
    for (const pattern of MONITOR_LANGUAGE_OUTSIDE_SIGNAL) {
      if (pattern.test(fields.why)) {
        contaminations.push(`monitor_language_in_why:${pattern.source}`);
        break;
      }
    }
  }

  if (fields.whatWouldMakeThisWrong.trim()) {
    for (const pattern of RISK_PHRASES_IN_REVERSAL) {
      if (pattern.test(fields.whatWouldMakeThisWrong)) {
        contaminations.push(`risk_phrase_in_reversal:${pattern.source}`);
        break;
      }
    }
  }

  if (fields.primaryRisk.trim()) {
    for (const pattern of ACTION_VERBS_IN_RISK) {
      if (pattern.test(fields.primaryRisk)) {
        contaminations.push(`action_verb_in_risk:${pattern.source}`);
        break;
      }
    }
    for (const pattern of MONITOR_LANGUAGE_OUTSIDE_SIGNAL) {
      if (pattern.test(fields.primaryRisk)) {
        contaminations.push(`monitor_language_in_risk:${pattern.source}`);
        break;
      }
    }
  }

  if (contaminations.length === 0) return { passed: true, contaminations: [], fieldToRewrite: null };

  let fieldToRewrite: keyof CorrectedOutput | null = null;
  for (const c of contaminations) {
    if (c.startsWith("keyword_overlap:")) {
      const match = c.match(/keyword_overlap:(\w+)\/(\w+)/);
      if (match) {
        const fieldA = match[1] as keyof CorrectedOutput;
        const fieldB = match[2] as keyof CorrectedOutput;
        const prioA = FIELD_PRIORITY.indexOf(fieldA);
        const prioB = FIELD_PRIORITY.indexOf(fieldB);
        fieldToRewrite = prioA > prioB ? fieldA : fieldB;
      }
    }
  }
  return { passed: false, contaminations, fieldToRewrite };
}

const COMPOUND_ACTION_PATTERNS = [
  /,\s*(and\s+)?(then\s+)?(also\s+)?(allocate|schedule|revise|plan|create|build|set|establish|implement|execute|organize|arrange|prepare|draft|submit|complete|finalize|hold|attend|contact|review|meet|call|discuss|update|confirm|notify|send|write|reach|start|begin|initiate)\b/i,
  /\bincluding\b/i,
  /;\s*\w/,
  /\band\s+(allocate|schedule|revise|plan|create|build|set|establish|implement|execute|organize|arrange|prepare|draft|submit|complete|finalize|hold|attend|contact|review|meet|call|discuss|update|confirm|notify|send|write|reach|start|begin|initiate)\b/i,
];

function validateSingleActionPurity(action: string): { passed: boolean; cleanAction: string | null } {
  const trimmed = action.trim();
  if (!trimmed) return { passed: true, cleanAction: null };

  let isCompound = false;
  for (const pat of COMPOUND_ACTION_PATTERNS) {
    if (pat.test(trimmed)) {
      isCompound = true;
      break;
    }
  }

  if (!isCompound) return { passed: true, cleanAction: null };

  let extracted = trimmed;
  const includeIdx = extracted.search(/,?\s*including\b/i);
  if (includeIdx > 15) {
    extracted = extracted.substring(0, includeIdx).trim();
  }

  const semicolonIdx = extracted.indexOf(";");
  if (semicolonIdx > 15) {
    extracted = extracted.substring(0, semicolonIdx).trim();
  }

  const andActionMatch = extracted.match(/^(.{15,}?),?\s+and\s+(allocate|schedule|revise|plan|create|build|set|establish|implement|execute|organize|arrange|prepare|draft|submit|complete|finalize|hold|attend|contact|review|meet|call|discuss|update|confirm|notify|send|write|reach|start|begin|initiate)\b/i);
  if (andActionMatch && andActionMatch[1].length >= 15) {
    extracted = andActionMatch[1].trim();
  }

  const commaActionMatch = extracted.match(/^(.{15,}?),\s*(then\s+)?(also\s+)?(allocate|schedule|revise|plan|create|build|set|establish|implement|execute|organize|arrange|prepare|draft|submit|complete|finalize|hold|attend|contact|review|meet|call|discuss|update|confirm|notify|send|write|reach|start|begin|initiate)\b/i);
  if (commaActionMatch && commaActionMatch[1].length >= 15) {
    extracted = commaActionMatch[1].trim();
  }

  if (!extracted.endsWith(".") && !extracted.endsWith("!")) extracted += ".";

  if (extracted.length < 15 || extracted === trimmed) return { passed: false, cleanAction: null };
  return { passed: false, cleanAction: extracted };
}

const COMPOUND_MONITOR_PATTERNS = [
  /\bor\s+(if|when|whether)\b/i,
  /\bor\b.*\b(diminish|reduc|improv|increas|decreas|chang|shift)\b/i,
  /\band\b.*\b(monitor|watch|track|review|assess|evaluate)\b/i,
  /;\s*\w/,
  /\breevaluation\s+trigger\s*[—–-]/i,
];

function validateSingleMonitorSignal(monitor: string): { passed: boolean; cleanMonitor: string | null } {
  const trimmed = monitor.trim();
  if (!trimmed) return { passed: true, cleanMonitor: null };

  let isCompound = false;
  for (const pat of COMPOUND_MONITOR_PATTERNS) {
    if (pat.test(trimmed)) {
      isCompound = true;
      break;
    }
  }

  if (!isCompound) return { passed: true, cleanMonitor: null };

  let extracted = trimmed;

  const triggerPrefixMatch = extracted.match(/^(?:[-•*]\s*)?(?:Reevaluation\s+trigger\s*[—–:-]\s*)/i);
  if (triggerPrefixMatch) {
    extracted = extracted.substring(triggerPrefixMatch[0].length).trim();
  }

  const orIdx = extracted.search(/\s+or\s+/i);
  if (orIdx > 10) {
    extracted = extracted.substring(0, orIdx).trim();
  }

  const semicolonIdx = extracted.indexOf(";");
  if (semicolonIdx > 10) {
    extracted = extracted.substring(0, semicolonIdx).trim();
  }

  if (extracted.length < 10 || extracted === trimmed) return { passed: false, cleanMonitor: null };
  return { passed: false, cleanMonitor: extracted };
}

function cleanStateText(raw: string): string {
  let cleaned = raw.trim();
  cleaned = cleaned.replace(/\s*\(family:\s*\w+\)\s*/gi, " ").trim();
  cleaned = cleaned.replace(/\s*\(score:\s*\d+\)\s*/gi, " ").trim();
  cleaned = cleaned.replace(/^[-•*]\s*/gm, "").trim();
  return cleaned;
}

function terminateSentence(s: string): string {
  s = s.trim();
  if (!s) return s;
  if (!s.endsWith(".") && !s.endsWith("!") && !s.endsWith("?")) s += ".";
  return s;
}

function isFillerSentence(sentence: string, firstSentence: string): boolean {
  const lower = sentence.toLowerCase().trim();
  const fillerPatterns = [
    /^this\s+matters?\s+(right\s+now|now|most|greatly)\b/i,
    /^that\s+is\s+why\s+this\s+(decision|choice|call)\s+is\s+(correct|right|best)\b/i,
    /^this\s+is\s+the\s+(right|correct|best)\s+(call|decision|choice)\b/i,
    /^(therefore|thus|hence|consequently),?\s+this\s+is\b/i,
  ];
  for (const p of fillerPatterns) {
    if (p.test(lower)) return true;
  }
  const firstLower = firstSentence.toLowerCase().replace(/[.!?]+$/, "").trim();
  const sentLower = lower.replace(/[.!?]+$/, "").trim();
  if (firstLower.length > 20 && sentLower.length > 20) {
    const firstWords = new Set(firstLower.split(/\s+/).filter(w => w.length > 3));
    const sentWords = sentLower.split(/\s+/).filter(w => w.length > 3);
    if (sentWords.length > 0) {
      const overlap = sentWords.filter(w => firstWords.has(w)).length / sentWords.length;
      if (overlap > 0.7) return true;
    }
  }
  return false;
}

function tryAddCollected(collected: string[], candidate: string, asBridge: boolean): boolean {
  if (candidate.trim().length <= 10) return false;
  if (asBridge && collected.length > 0) {
    const hasConnector = /^(this|that|which|because|since|given|without|failing)\b/i.test(candidate.toLowerCase());
    if (!hasConnector) {
      candidate = `Failing to act on this risks ${candidate.charAt(0).toLowerCase()}${candidate.slice(1)}`;
    }
  }
  const terminated = terminateSentence(candidate);
  if (collected.includes(terminated)) return false;
  if (collected.length > 0 && isFillerSentence(candidate, collected[0])) return false;
  collected.push(terminated);
  return true;
}

const WHY_FORBIDDEN_SOURCES = ["reversalThreshold", "alertConditions", "nextCheckpoint"];

let _lastWhySourceFields: string[] = [];
let _lastWhyForbiddenSourceDetected = false;

function getLastWhySourceAudit(): { fields: string[]; forbiddenDetected: boolean } {
  return { fields: [..._lastWhySourceFields], forbiddenDetected: _lastWhyForbiddenSourceDetected };
}

function reframeAsConsequence(sourceText: string, canonicalConstraint: string, dominantKeywords: Set<string>): string | null {
  const cleaned = cleanStateText(sourceText);
  const stripped = stripBannedPhrases(cleaned);
  if (stripped.trim().length <= 10) return null;

  const firstSentence = stripped.split(/(?<=[.!?])\s+/)[0]?.trim() || stripped.trim();
  if (firstSentence.length <= 10) return null;

  const sentKeywords = extractCausalKeywords(firstSentence);
  const overlap = [...sentKeywords].filter(w => dominantKeywords.has(w)).length;
  if (dominantKeywords.size >= 2 && overlap < 1) return null;

  for (const pat of REVERSAL_PHRASES_IN_WHY) {
    if (pat.test(firstSentence)) return null;
  }
  for (const pat of MONITOR_LANGUAGE_OUTSIDE_SIGNAL) {
    if (pat.test(firstSentence)) return null;
  }

  const isAlreadyCausal = /\b(because|since|given|due\s+to|as\s+a\s+result|leads?\s+to|causes?|results?\s+in)\b/i.test(firstSentence);
  if (isAlreadyCausal && overlap >= 1) {
    return firstSentence;
  }

  const conceptWords = [...sentKeywords].filter(w => !dominantKeywords.has(w)).slice(0, 5);
  if (conceptWords.length === 0) return null;

  const reframed = `This directly risks ${firstSentence.charAt(0).toLowerCase()}${firstSentence.slice(1).replace(/[.!?]+$/, "")}.`;
  return reframed;
}

function buildStructuredWhy(state: DecisionState): string {
  const collected: string[] = [];
  const sourcesUsed: string[] = [];
  let forbiddenDetected = false;

  const canonicalConstraint = state.dominantConstraintCanonical || state.dominantConstraint || "";

  const dominantSources = [
    state.dominantConstraintCanonical,
    state.constraintSelection?.dominant,
    state.dominantConstraint,
  ].filter((c): c is string => !!c && c.trim().length > 15);

  for (const src of dominantSources) {
    if (collected.length >= 1) break;
    const raw = cleanStateText(src);
    const stripped = stripBannedPhrases(raw);
    if (stripped.trim().length > 10) {
      const sentences = stripped.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 3);
      if (sentences.length > 0) {
        if (tryAddCollected(collected, sentences[0], false)) {
          sourcesUsed.push(src === state.dominantConstraintCanonical ? "dominantConstraintCanonical" : "dominantConstraint");
        }
      } else {
        if (tryAddCollected(collected, stripped, false)) {
          sourcesUsed.push("dominantConstraint");
        }
      }
    }
  }

  if (collected.length === 0 && state.dominantConstraint) {
    const raw = cleanStateText(state.dominantConstraint);
    if (raw.length > 0 && raw.length < 15 && state.finalDecision) {
      const decision = state.finalDecision.trim();
      const composed = `${raw} requires ${decision.charAt(0).toLowerCase()}${decision.slice(1)}`.replace(/\.\s*$/, "") + ".";
      collected.push(composed);
      sourcesUsed.push("dominantConstraint+finalDecision");
    }
  }

  const dominantKeywords = collected.length > 0 ? extractCausalKeywords(collected[0]) : new Set<string>();

  if (collected.length < 3) {
    const consequenceSourceEntries: { text: string; name: string }[] = [];
    if (state.pressure.criticalFailureMode?.trim()) {
      consequenceSourceEntries.push({ text: state.pressure.criticalFailureMode, name: "criticalFailureMode" });
    }
    if (state.primaryRisk?.trim()) {
      consequenceSourceEntries.push({ text: state.primaryRisk, name: "primaryRisk" });
    }

    for (const entry of consequenceSourceEntries) {
      if (collected.length >= 3) break;

      if (WHY_FORBIDDEN_SOURCES.includes(entry.name)) {
        sourcesUsed.push(`${entry.name}(blocked)`);
        forbiddenDetected = true;
        continue;
      }

      const reframed = reframeAsConsequence(entry.text, canonicalConstraint, dominantKeywords);
      if (reframed) {
        if (tryAddCollected(collected, reframed, false)) {
          sourcesUsed.push(`${entry.name}(reframed)`);
        }
      } else {
        forbiddenDetected = true;
      }
    }
  }

  const discardedConstraints = state.constraintSelection?.discarded || [];

  if (collected.length < 2 && collected.length >= 1 && state.why && state.why.trim().length > 10) {
    if (dominantKeywords.size >= 2) {
      const cleaned = cleanStateText(state.why);
      const whySentences = cleaned.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 3);
      for (const s of whySentences) {
        if (collected.length >= 2) break;
        const stripped = stripBannedPhrases(s.trim());
        if (stripped.trim().length <= 10) continue;

        let hasContamination = false;
        for (const pat of REVERSAL_PHRASES_IN_WHY) {
          if (pat.test(stripped)) { hasContamination = true; break; }
        }
        for (const pat of MONITOR_LANGUAGE_OUTSIDE_SIGNAL) {
          if (pat.test(stripped)) { hasContamination = true; break; }
        }
        for (const disc of discardedConstraints) {
          if (disc && stripped.toLowerCase().includes(disc.toLowerCase())) {
            hasContamination = true;
            break;
          }
        }
        if (hasContamination) {
          forbiddenDetected = true;
          continue;
        }

        const sentKeywords = extractCausalKeywords(stripped);
        const overlap = [...sentKeywords].filter(w => dominantKeywords.has(w)).length;
        if (overlap >= 2) {
          if (tryAddCollected(collected, stripped, false)) {
            sourcesUsed.push("state.why");
          }
        }
      }
    }
  }

  _lastWhySourceFields = sourcesUsed;
  _lastWhyForbiddenSourceDetected = forbiddenDetected;

  if (collected.length === 0) return "";

  const first = terminateSentence(collected[0]);
  return first;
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
  const result = { ...fields };

  // Apply word-count soft ceilings per section. Why and primaryRisk have relaxed limits.
  // These are soft — correctness is preserved over strict truncation.
  const whyWords = countWords(result.why);
  if (whyWords > 320) {
    // Best-effort truncation: preserve sentence structure, don't cut mid-sentence
    const whySentences = result.why.match(/[^.!?]+[.!?]+/g) || [];
    let truncated = "";
    for (const s of whySentences) {
      if (countWords(truncated + " " + s) > 320) break;
      truncated += (truncated ? " " : "") + s;
    }
    if (truncated.trim() && countWords(truncated) < whyWords) {
      result.why = truncated.trim();
    }
  }

  const riskWords = countWords(result.primaryRisk);
  if (riskWords > 160) {
    const riskSentences = result.primaryRisk.match(/[^.!?]+[.!?]+/g) || [];
    let truncated = "";
    for (const s of riskSentences) {
      if (countWords(truncated + " " + s) > 160) break;
      truncated += (truncated ? " " : "") + s;
    }
    if (truncated.trim() && countWords(truncated) < riskWords) {
      result.primaryRisk = truncated.trim();
    }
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

function runAllValidators(fields: CorrectedOutput, state: DecisionState, options?: { reversalIsDeterministic?: boolean; decisionInevitable?: boolean }): { corrections: string[]; corrected: CorrectedOutput; ruleViolations: string[]; semanticAudit: SemanticHardeningAudit } {
  const corrections: string[] = [];
  const ruleViolations: string[] = [];
  const corrected = { ...fields };

  const textFields: CorrectedTextField[] = ["decision", "primaryRisk", "why", "whatWouldMakeThisWrong", "doThisNext"];

  // ═══ VALIDATOR ORDER (1): Single Sentence Enforcement ═══
  for (const field of textFields) {
    corrected[field] = fixUnmatchedParens(corrected[field]);
  }

  for (const field of textFields) {
    if (/^[-•*]\s/m.test(corrected[field])) {
      corrected[field] = corrected[field].replace(/^[-•*]\s+/gm, "").replace(/\n/g, " ").replace(/\s{2,}/g, " ").trim();
      corrections.push(`${field}: removed bullet points`);
    }
  }

  const sentenceLimitFields: CorrectedTextField[] = ["decision", "primaryRisk", "why", "whatWouldMakeThisWrong", "doThisNext"];
  // Why and primaryRisk are no longer hard-sentence-capped — depth is controlled by word-count soft ceilings downstream.
  // Decision must remain 1 sentence. Reversal and action remain compact.
  const FIELD_SENTENCE_LIMITS: Record<string, number> = { decision: 1, primaryRisk: 15, why: 25, whatWouldMakeThisWrong: 3, doThisNext: 3 };
  for (const field of sentenceLimitFields) {
    if (field === "whatWouldMakeThisWrong" && options?.reversalIsDeterministic) {
      continue;
    }
    const limit = FIELD_SENTENCE_LIMITS[field] || 1;
    const gated = enforceSentenceLimit(corrected[field], limit);
    if (!gated && corrected[field].trim()) {
      let fallback = "";
      if (field === "decision") fallback = enforceSentenceLimit(state.finalDecision || "", 1) || "";
      else if (field === "primaryRisk") fallback = enforceSentenceLimit(state.primaryRisk || "", 3) || "";
      else if (field === "why") fallback = buildStructuredWhy(state);
      else if (field === "whatWouldMakeThisWrong") fallback = enforceSentenceLimit(buildReversal(state), 3) || "";
      else if (field === "doThisNext") fallback = enforceSentenceLimit(buildAction(state), 3) || "";
      corrected[field] = fallback;
      corrections.push(`${field}: empty — regenerated from state`);
    } else if (gated !== corrected[field]) {
      corrected[field] = gated;
      corrections.push(`${field}: trimmed to ${limit} sentence(s)`);
    } else {
      corrected[field] = gated;
    }
  }

  // ═══ VALIDATOR ORDER (2): Banned Language ═══
  for (const field of textFields) {
    if (containsBannedPhrase(corrected[field])) {
      corrected[field] = stripBannedPhrases(corrected[field]);
      corrections.push(`${field}: removed internal language leakage`);
    }
  }

  for (const field of textFields) {
    if (containsGenericPhrase(corrected[field])) {
      const sentences = corrected[field].split(/(?<=[.!?])\s+/);
      const filtered = sentences.filter(s => !GENERIC_PHRASES.some(gp => s.toLowerCase().includes(gp.toLowerCase())));
      corrected[field] = filtered.join(" ").trim();
      corrections.push(`${field}: removed generic filler`);
    }
  }

  const bannedFieldMap: Record<string, "decision" | "why" | "primaryRisk" | "whatWouldMakeThisWrong" | "doThisNext"> = {
    decision: "decision", why: "why", primaryRisk: "primaryRisk",
    whatWouldMakeThisWrong: "whatWouldMakeThisWrong", doThisNext: "doThisNext",
  };
  for (const field of textFields) {
    const bannedCheck = validateFieldBannedLanguage(corrected[field], bannedFieldMap[field]);
    if (!bannedCheck.valid) {
      for (const hedge of HEDGING_WORDS) {
        corrected[field] = corrected[field].replace(new RegExp(`\\b${hedge}\\b`, "gi"), "").replace(/\s{2,}/g, " ").trim();
      }
      for (const advisory of ADVISORY_LANGUAGE_PATTERNS) {
        // BUG-12: escape all special regex chars before replacing spaces — prevents
        // ReDoS and incorrect compilation if an advisory phrase ever contains metacharacters.
        const escapedAdvisory = advisory
          .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
          .replace(/\s+/g, "\\s+");
        corrected[field] = corrected[field].replace(new RegExp(escapedAdvisory, "gi"), "").replace(/\s{2,}/g, " ").trim();
      }
      corrections.push(`${field}: removed banned language (${bannedCheck.reasons.join("; ")})`);
    }
  }

  // ═══ VALIDATOR ORDER (3): Dominant Assertion / Anti-Blending ═══
  for (const field of textFields) {
    const assertionCheck = validateDominantAssertion(corrected[field], field);
    if (!assertionCheck.valid) {
      ruleViolations.push(`dominantAssertion_${field}`);
      corrections.push(`${field}: DOMINANT ASSERTION violation — ${assertionCheck.reason}`);
    }
  }

  const antiBlendFields: { field: keyof CorrectedOutput; name: "why" | "primaryRisk" | "whatWouldMakeThisWrong" }[] = [
    { field: "why", name: "why" },
    { field: "primaryRisk", name: "primaryRisk" },
    { field: "whatWouldMakeThisWrong", name: "whatWouldMakeThisWrong" },
  ];
  for (const { field, name } of antiBlendFields) {
    if (field === "whatWouldMakeThisWrong" && options?.reversalIsDeterministic) continue;
    const blendCheck = validateAntiBlending(corrected[field], name);
    if (!blendCheck.valid) {
      ruleViolations.push(`antiBlending_${field}`);
      corrections.push(`${field}: ANTI-BLENDING violation — ${blendCheck.reason}`);
    }
  }

  // ═══ VALIDATOR ORDER (4): Field-Specific Semantic Checks ═══
  const decFrameCheck = validateDecisionFrame(corrected.decision);
  if (!decFrameCheck.valid) {
    corrected.decision = rewriteDecision(corrected.decision);
    corrections.push(`DECISION FRAME: rewritten (${decFrameCheck.reasons.join("; ")})`);

    const recheckFrame = validateDecisionFrame(corrected.decision);
    if (!recheckFrame.valid) {
      if (!options?.reversalIsDeterministic) {
        ruleViolations.push("decisionFrameNotAnchored");
      }
      corrections.push(`DECISION FRAME: still not constraint-anchored after rewrite (${recheckFrame.reasons.join("; ")})${options?.reversalIsDeterministic ? " [exempted — deterministic reversal]" : ""}`);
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

  // No hard sentence cap applied here — depth governed by word-count soft ceilings in serializer (320-word ceiling).
  const whyCheck = validateWhy(corrected.why, state.dominantConstraint, corrected.decision, state);
  if (!whyCheck.valid) {
    const needsFullRewrite = whyCheck.reasons.some(r =>
      r.includes("sentence fragment") || r === "empty"
      || r.includes("conjunction creates list") || r.includes("multiple and/or")
      || r.includes("multiple causal drivers") || r.includes("discarded constraint")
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
    corrections.push(`WHY: corrected (${whyCheck.reasons.join("; ")})`);
    if (whyCheck.reasons.includes("empty")) {
      ruleViolations.push("whyInsufficient");
    }
  }

  const revCheck = validateReversal(corrected.whatWouldMakeThisWrong);
  if (!revCheck.valid) {
    if (options?.reversalIsDeterministic && !revCheck.reasons.includes("empty")) {
      corrections.push(`REVERSAL: validation issues bypassed — deterministic fallback (${revCheck.reasons.join("; ")})`);
    } else if (revCheck.reasons.includes("empty")) {
      ruleViolations.push("reversalEmpty");
      corrections.push(`REVERSAL: corrected (${revCheck.reasons.join("; ")})`);
    } else {
      corrected.whatWouldMakeThisWrong = cleanReversal(corrected.whatWouldMakeThisWrong);
      const recheck = validateReversal(corrected.whatWouldMakeThisWrong);
      if (!recheck.valid) {
        if (recheck.reasons.includes("not concrete (no number or binary event)")) {
          ruleViolations.push("reversalNotConcrete");
        }
      }
      corrections.push(`REVERSAL: corrected (${revCheck.reasons.join("; ")})`);
    }
  }

  if (corrected.primaryRisk && !corrected.primaryRisk.endsWith(".")) corrected.primaryRisk += ".";

  const riskStructureCheck = validateRiskWhoWhatWhen(corrected.primaryRisk);
  const inevitableSkipRiskResynthesis = options?.reversalIsDeterministic
    && !riskStructureCheck.valid
    && state.dominantConstraint
    && corrected.primaryRisk.toLowerCase().includes(state.dominantConstraint.toLowerCase().substring(0, Math.min(20, state.dominantConstraint.length)));
  if (!riskStructureCheck.valid && !inevitableSkipRiskResynthesis) {
    const statePrimaryRisk = state.primaryRisk || "";
    const gatedStatePrimaryRisk = enforceSentenceLimit(statePrimaryRisk, 3) || "";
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
        ruleViolations.push("riskWhoWhatWhenHardFail");
        corrections.push(`PRIMARY RISK STRUCTURE: WHO/WHAT/WHEN hard-fail (${riskStructureCheck.reasons.join("; ")})`);
      }
    }
  } else if (inevitableSkipRiskResynthesis) {
    corrections.push(`PRIMARY RISK STRUCTURE: WHO/WHAT/WHEN re-synthesis SKIPPED — inevitable-mode, dominant constraint present in risk statement`);
  }

  if (options?.reversalIsDeterministic) {
    const reversalGroundingCheck = validateReversalGrounding(corrected.whatWouldMakeThisWrong, state);
    if (!reversalGroundingCheck.valid) {
      corrections.push(`REVERSAL GROUNDING: bypassed — deterministic fallback (${reversalGroundingCheck.reasons.join("; ")})`);
    }
  } else {
    const reversalGroundingCheck = validateReversalGrounding(corrected.whatWouldMakeThisWrong, state);
    if (!reversalGroundingCheck.valid) {
      const stateReversal = buildReversal(state);
      const gatedStateReversal = enforceSentenceLimit(stateReversal, 3) || "";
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
            corrected.whatWouldMakeThisWrong = "";
            corrections.push(`REVERSAL GROUNDING: hard-blocked — no valid reversal constructable (${stripRecheck.reasons.join("; ")})`);
          }
        } else {
          corrected.whatWouldMakeThisWrong = "";
          corrections.push(`REVERSAL GROUNDING: hard-blocked — no valid reversal constructable (${reversalGroundingCheck.reasons.join("; ")})`);
        }
      }
    }
  }

  const reversalSuffCheck = validateReversalSufficiency(corrected.whatWouldMakeThisWrong, state);
  if (!reversalSuffCheck.valid) {
    if (!options?.reversalIsDeterministic) {
      ruleViolations.push("reversalInsufficientToOverturn");
    }
    corrections.push(`REVERSAL SUFFICIENCY: ${reversalSuffCheck.reason}${options?.reversalIsDeterministic ? " [exempted — deterministic reversal]" : ""}`);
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

  const singleActionCheck = validateSingleAction(corrected.doThisNext);
  if (!singleActionCheck.valid) {
    ruleViolations.push("actionMultipleActions");
    corrections.push(`ACTION SINGLE-ACTION: ${singleActionCheck.reason}`);
  }

  const actionPurityCheck = validateSingleActionPurity(corrected.doThisNext);
  if (!actionPurityCheck.passed) {
    if (actionPurityCheck.cleanAction) {
      corrected.doThisNext = actionPurityCheck.cleanAction;
      corrections.push(`ACTION COMPOUND-PURITY: extracted single executable action`);
    } else {
      ruleViolations.push("actionCompoundPurity");
      corrections.push(`ACTION COMPOUND-PURITY: compound action detected, no clean extraction possible`);
    }
  }

  const gatedAction = enforceSentenceLimit(corrected.doThisNext, 3);
  if (gatedAction !== corrected.doThisNext) {
    corrected.doThisNext = gatedAction;
    corrections.push("ACTION: trimmed to 3 sentence(s)");
  }

  const crossFieldCheck = validateCrossFieldIsolation(corrected);
  if (!crossFieldCheck.passed) {
    for (const c of crossFieldCheck.contaminations) {
      corrections.push(`CROSS-FIELD-ISOLATION: ${c}`);
    }
    if (crossFieldCheck.fieldToRewrite) {
      const fieldToRewrite = crossFieldCheck.fieldToRewrite;
      if (fieldToRewrite === "why") {
        corrected.why = buildStructuredWhy(state);
        corrections.push(`CROSS-FIELD-ISOLATION: rebuilt WHY to resolve contamination`);
      } else if (fieldToRewrite === "primaryRisk") {
        corrected.primaryRisk = buildSingleRisk(state);
        corrections.push(`CROSS-FIELD-ISOLATION: rebuilt RISK to resolve contamination`);
      }
    }
    ruleViolations.push("crossFieldContamination");
  }

  let monitorPurityPassed = true;
  if (state.monitoring.alertConditions.length > 0) {
    const monitorCheck = validateSingleMonitorSignal(state.monitoring.alertConditions[0]);
    if (!monitorCheck.passed) {
      monitorPurityPassed = false;
      if (monitorCheck.cleanMonitor) {
        state.monitoring.alertConditions[0] = monitorCheck.cleanMonitor;
        corrections.push(`MONITOR SIGNAL-PURITY: extracted single condition from compound monitor`);
      } else {
        corrections.push(`MONITOR SIGNAL-PURITY: compound monitor detected, no clean extraction possible`);
      }
    }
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
      corrected[field] = stripHeaders(corrected[field]);
    }
    corrections.push("Removed extra section headers");
  }

  for (const field of textFields) {
    if (hasDuplicatedPhrases(corrected[field])) {
      corrected[field] = removeDuplicatedPhrases(corrected[field]);
      corrections.push(`${field}: removed duplicated phrases`);
    }
  }

  // ═══ VALIDATOR ORDER (5): Synthesis Override Guard ═══
  const synthGuardCheck = validateSynthesisOverrideGuard(corrected, state);
  if (!synthGuardCheck.valid) {
    for (const r of synthGuardCheck.reasons) {
      ruleViolations.push("synthesisOverrideGuard");
      corrections.push(`SYNTHESIS OVERRIDE GUARD: ${r}`);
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
    corrections.push("Trimmed output: Why ≤320 words, Risk ≤160 words (section-level soft ceilings)");
  }
  Object.assign(corrected, wordLimited);

  if (corrected.why.trim()) {
    const finalWhyCheck = validateWhyIsSingleDriver(corrected.why);
    if (!finalWhyCheck.valid) {
      console.warn(`[CORRECTION] WHY SINGLE-DRIVER EXIT: ${finalWhyCheck.reasons.join("; ")} — trimming to 2 sentences as best-effort`);
      const trimmed2 = enforceSentenceLimit(corrected.why, 2);
      const recheck2 = validateWhyIsSingleDriver(trimmed2);
      if (recheck2.valid && trimmed2.trim()) {
        corrected.why = trimmed2;
        corrections.push(`WHY SINGLE-DRIVER: trimmed to 2 sentences (${finalWhyCheck.reasons.join("; ")})`);
      } else {
        const trimmed1 = enforceSentenceLimit(corrected.why, 1);
        if (trimmed1.trim()) {
          corrected.why = trimmed1;
        }
        ruleViolations.push("whySingleDriverViolation");
        corrections.push(`WHY SINGLE-DRIVER: trimmed to first sentence (${finalWhyCheck.reasons.join("; ")})`);
      }
    }
  }

  // ═══ VALIDATOR ORDER (6): Confidence Validation + Score Reconciliation ═══
  if (options?.decisionInevitable) {
    corrections.push("CONFIDENCE-CAP-EXEMPTED: sparse-input cap skipped — inevitable decision mode active");
    if (corrected.confidence === "Low") {
      corrected.confidence = "Medium";
      corrections.push("CONFIDENCE-FLOOR-ENFORCED: Low → Medium (inevitable decision mode — low confidence contradicts inevitability determination)");
    }
  } else {
    const sparseCheck = validateSparseInputConfidence(state);
    if (sparseCheck.cappedAt) {
      const currentConf = corrected.confidence;
      const confRank = { "High": 3, "Medium": 2, "Low": 1 };
      const capRank = confRank[sparseCheck.cappedAt] || 1;
      const currentRank = confRank[currentConf] || 1;
      if (currentRank > capRank) {
        corrected.confidence = sparseCheck.cappedAt;
        corrections.push(`CONFIDENCE: capped to ${sparseCheck.cappedAt} (${sparseCheck.reason})`);
      }
    }
  }

  const inlineReconciledScore = confidenceLabelToScore(corrected.confidence);
  if (state.stability.confidenceScore !== null && inlineReconciledScore !== state.stability.confidenceScore) {
    const priorScore = state.stability.confidenceScore;
    state.stability.confidenceScore = inlineReconciledScore;
    corrections.push(`CONFIDENCE-SCORE-RECONCILED: state score ${priorScore} → ${inlineReconciledScore} (aligned to label=${corrected.confidence})`);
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

  const whyAudit = getLastWhySourceAudit();
  const actionPurityResolved = actionPurityCheck.passed || !!actionPurityCheck.cleanAction;
  const monitorPurityResolved = monitorPurityPassed || (state.monitoring.alertConditions.length > 0 && !!state.monitoring.alertConditions[0]);
  const semanticAudit: SemanticHardeningAudit = {
    constraintCanonicalized: !!state.dominantConstraintCanonical,
    canonicalConstraintText: state.dominantConstraintCanonical || null,
    canonicalizationMethod: null,
    whySourceFieldsUsed: whyAudit.fields,
    whyForbiddenSourceDetected: whyAudit.forbiddenDetected,
    whySemanticIsolationPassed: crossFieldCheck.passed,
    crossFieldDuplicatesDetected: crossFieldCheck.passed ? [] : crossFieldCheck.contaminations,
    singleActionPurityPassed: actionPurityResolved,
    singleMonitorPurityPassed: monitorPurityResolved,
  };

  return { corrections, corrected, ruleViolations, semanticAudit };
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
    /\b(evaluate|assess|review|analyze)\s+(your|the|overall|current|ongoing)\s+(options?|situation|approach|strategy|position)\b/i,
    /\b(improve|optimize|strengthen|fortify)\s+(your|the|overall|current)\s+(mindset|outlook|perspective|attitude)\b/i,
  ];
  const isConsultantAdvice = CONSULTANT_PATTERNS.some(p => p.test(actionLower));
  if (isConsultantAdvice) failedSections.push("ACTION");

  const actionChangesState = /\b(cut|reduce|increase|save|earn|spend|secure|close|sign|deliver|complete|finish|submit|send|file|book|schedule|automate|cancel|negotiate|register|enroll|deposit|transfer|withdraw|hire|assign|delegate|ship|publish|release|launch|deploy|open|create|build|set\s+up|apply|request|purchase|sell|list|post|monitor|maintain|keep|continue|stay)\b/i.test(actionLower);
  const actionHasTarget = /\d/.test(fields.doThisNext) || /\b(customers?|clients?|contracts?|proposals?|accounts?|dollars?|\$|invoices?|leads?|payments?|orders?|meetings?|appointments?|employment|job|position|role|income|savings|budget|expenses?|insurance|benefits?)\b/i.test(actionLower);
  if (!actionChangesState && !actionHasTarget) {
    if (!failedSections.includes("ACTION")) failedSections.push("ACTION");
  }

  return { passed: failedSections.length === 0, failedSections };
}

function validateActionChangesState(text: string): { valid: boolean; reason: string } {
  const lower = text.toLowerCase();

  const ACTIVE_VERBS = /\b(cut|reduce|increase|save|earn|spend|secure|close|sign|deliver|complete|finish|submit|send|file|book|schedule|automate|cancel|negotiate|register|enroll|deposit|transfer|withdraw|hire|assign|delegate|ship|publish|release|launch|deploy|open|create|build|set\s+up|apply|request|purchase|sell|list|post)\b/i;
  const MAINTENANCE_VERBS = /\b(monitor|maintain|keep|continue|stay)\b/i;
  const hasSpecificTarget = /\d/.test(text) || /\b(customers?|clients?|contracts?|proposals?|accounts?|dollars?|\$|invoices?|leads?|payments?|orders?|meetings?|appointments?|employment|job|position|role|income|savings|budget|expenses?|insurance|benefits?)\b/i.test(lower);

  const hasActiveVerb = ACTIVE_VERBS.test(lower);
  const hasMaintenanceVerb = MAINTENANCE_VERBS.test(lower);

  if (hasActiveVerb) return { valid: true, reason: "" };

  if (hasMaintenanceVerb && hasSpecificTarget) return { valid: true, reason: "" };

  if (hasMaintenanceVerb && !hasSpecificTarget) {
    return { valid: false, reason: "maintenance verb without concrete target — action too vague" };
  }

  if (!hasActiveVerb && !hasMaintenanceVerb && !hasSpecificTarget) {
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

/**
 * Detects certainty statements that are NOT backed by evidence and NOT framed
 * as a risk. A sentence is considered evidence-backed when it contains an
 * explicit causal or evidential connector ("because", "given", "as shown by",
 * "evidence shows", "data shows", "analysis shows", "the [analysis/data/evidence]
 * indicates", etc.) adjacent to the certainty phrase. Such sentences must not be
 * reframed — doing so would corrupt correct, well-reasoned output.
 *
 * A sentence is safe if EITHER:
 *   (a) it is already framed as a risk/conditional, OR
 *   (b) it contains evidence backing for the certainty claim.
 */
export function checkUnverifiedAssertions(why: string): { valid: boolean; reason: string; pattern: string } {
  for (const pattern of UNVERIFIED_ASSERTION_PATTERNS) {
    if (pattern.test(why)) {
      const match = why.match(pattern);
      const sentence = why.split(/(?<=[.!?])\s+/).find(s => pattern.test(s)) || "";
      const framedAsRisk = /\b(risk\s+(?:of|that)|if|when|could|might|may|potential|possible|likely)\b/i.test(sentence);
      // Evidence-backed certainty: the certainty claim is justified by explicit
      // causal, evidential, or logical connectors. Reframing these would destroy
      // correct reasoning (e.g. "this will certainly fail because [evidence]"
      // is a valid, grounded claim — not an unverified assertion).
      const evidenceBacked = /\b(because|given\s+that|given\s+the|as\s+shown\s+by|evidence\s+(?:shows?|indicates?|confirms?|demonstrates?)|data\s+(?:shows?|indicates?)|analysis\s+(?:shows?|indicates?|confirms?|demonstrates?)|the\s+(?:analysis|data|evidence|assessment|evaluation|review)\s+(?:shows?|indicates?|confirms?|demonstrates?|suggests?)|research\s+shows|studies\s+show|since\s+|as\s+demonstrated\s+by|the\s+evidence\s+indicates)\b/i.test(sentence);
      if (!framedAsRisk && !evidenceBacked) {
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
  let currentWhy = enforceSentenceLimit(fields.why, 3);
  const MAX_LOGIC_PASSES = 3;
  const WHY_MIN_SENTENCES = 2;
  const WHY_MAX_SENTENCES = 3;

  const constraints = detectConstraintCategories(state, fields.decision, fields.primaryRisk);

  for (let pass = 0; pass < MAX_LOGIC_PASSES; pass++) {
    const failures: string[] = [];

    const sentences = currentWhy.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 3);
    if (sentences.length > WHY_MAX_SENTENCES) {
      failures.push(`structure: expected ≤${WHY_MAX_SENTENCES} sentences, got ${sentences.length}`);
    }
    if (sentences.length < WHY_MIN_SENTENCES) {
      failures.push(`structure: expected ≥${WHY_MIN_SENTENCES} sentences, got ${sentences.length} — expanding from state`);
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

    if (sentences.length < WHY_MIN_SENTENCES) {
      const expanded = buildStructuredWhy(state);
      const expandedSentences = expanded.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 3);
      if (expandedSentences.length >= WHY_MIN_SENTENCES) {
        currentWhy = enforceSentenceLimit(expanded, WHY_MAX_SENTENCES);
        corrections.push(`WHY-LOGIC: expanded from ${sentences.length} to ${expandedSentences.length} sentences via buildStructuredWhy`);
        continue;
      }
    }

    if (assertionCheck.valid === false && assertionCheck.pattern) {
      const reframed = reframeAssertion(currentWhy, assertionCheck.pattern);
      if (reframed !== currentWhy) {
        currentWhy = enforceSentenceLimit(reframed, WHY_MAX_SENTENCES);
        continue;
      }
    }

    currentWhy = buildLogicCorrectedWhy(state, fields.decision, fields.primaryRisk, constraints);
    currentWhy = enforceSentenceLimit(currentWhy, WHY_MAX_SENTENCES);
    if (!currentWhy.trim()) {
      currentWhy = enforceSentenceLimit(fields.why, WHY_MAX_SENTENCES);
    }
  }

  return {
    valid: false,
    correctedWhy: currentWhy,
    corrections,
    // Exhausted all correction passes and the WHY field is still invalid —
    // confirmed unresolvable contradiction. Callers must cap the outcome at advisory.
    hardFail: true,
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
  const raw = lines.join("\n");
  // Task #1696 — strip the "inferred estimate: " audit label injected by
  // repairNakedEstimates before the output reaches users. The bare numeric
  // value is preserved. Idempotent: already-stripped strings pass through
  // unchanged. Applies to all fields assembled by this formatter.
  return raw.replace(/\binferred estimate:\s*/gi, "");
}

function buildDeterministicReversal(state: DecisionState): string {
  const dominant = state.dominantConstraint;
  if (!dominant || !dominant.trim()) {
    const fallbackSources = [
      state.stability.reversalThreshold,
      state.pressure.breakpoint,
      state.pressure.criticalFailureMode,
      ...(state.assumptionStatus.assumptions.filter(a => a.critical).map(a => a.text)),
      ...(state.monitoring.alertConditions),
    ].filter((s): s is string => !!s && s.trim().length >= 10);

    if (fallbackSources.length > 0) {
      const cleaned = stripBannedPhrases(fallbackSources[0]).trim();
      if (cleaned.length >= 10) {
        return `${cleaned.substring(0, 120)} is verified to have changed`;
      }
    }

    const userInput = (state.metadata.userInput || "").trim();
    if (userInput.length >= 10) {
      const snippet = stripBannedPhrases(userInput).trim().substring(0, 100);
      if (snippet.length >= 10) {
        return `the primary factor in "${snippet}" is verified to have changed`;
      }
    }

    return "the conditions underlying this decision are verified to have materially changed";
  }

  const reversalThreshold = state.stability.reversalThreshold;
  if (reversalThreshold && reversalThreshold.trim().length >= 10) {
    const cleaned = stripBannedPhrases(reversalThreshold);
    if (cleaned.trim().length >= 10) return cleaned;
  }

  const breakpoint = state.pressure.breakpoint;
  if (breakpoint && breakpoint.trim().length >= 10) {
    const cleaned = stripBannedPhrases(breakpoint);
    if (cleaned.trim().length >= 10) return cleaned;
  }

  const criticalFailure = state.pressure.criticalFailureMode;
  if (criticalFailure && criticalFailure.trim().length >= 10) {
    const cleaned = stripBannedPhrases(criticalFailure);
    if (cleaned.trim().length >= 10) return cleaned;
  }

  const criticalAssumptions = state.assumptionStatus.assumptions
    .filter(a => a.critical && (a.status === "broken" || a.status === "degrading" || a.confidence === "low"));
  if (criticalAssumptions.length > 0) {
    const cleaned = stripBannedPhrases(criticalAssumptions[0].text);
    if (cleaned.trim().length >= 10) return cleaned;
  }

  if (state.monitoring.alertConditions.length > 0) {
    const cleaned = stripBannedPhrases(state.monitoring.alertConditions[0]);
    if (cleaned.trim().length >= 10) return cleaned;
  }

  const derivedReversal = deriveReversalFromDominantConstraint(dominant, state);
  console.log("[SYNTHESIS-CORRECTION] Deterministic reversal derived from dominant constraint neutralization");
  return derivedReversal;
}

function deriveReversalFromDominantConstraint(dominant: string, state: DecisionState): string {
  const lower = dominant.toLowerCase();
  const userInput = (state.metadata.userInput || "").toLowerCase();

  const incomePatterns = /\b(income|salary|pay|rent|mortgage|bills?|expenses?|financial|money|afford|earnings?)\b/i;
  const dependencyPatterns = /\b(child|kids?|dependent|family|childcare|custody|support|caregiv)/i;
  const stabilityPatterns = /\b(stable|stability|secure|security|steady|reliable|consistent|benefits?|insurance|healthcare)\b/i;
  const riskPatterns = /\b(risk|lose|losing|fail|bankrupt|harm|damage|irreversible)\b/i;

  if (incomePatterns.test(lower) && dependencyPatterns.test(lower + " " + userInput)) {
    return "a signed offer letter or executed contract guarantees equivalent or greater total compensation including dependent care coverage";
  }
  if (incomePatterns.test(lower) && stabilityPatterns.test(lower + " " + userInput)) {
    return "a signed employment contract or executed agreement guarantees equivalent or greater base salary and benefits";
  }
  if (dependencyPatterns.test(lower)) {
    return "a documented alternative care or support arrangement is confirmed and operational";
  }
  if (stabilityPatterns.test(lower) && riskPatterns.test(lower + " " + userInput)) {
    return "a signed contract or binding agreement provides equivalent or better stability protections than the current arrangement";
  }
  if (incomePatterns.test(lower)) {
    return "a signed offer letter or binding agreement confirms equivalent or greater income from an identified alternative source";
  }

  return "";
}

function attemptReversalRecovery(state: DecisionState): string {
  const candidates = [
    state.stability.reversalThreshold,
    state.pressure.breakpoint,
    state.pressure.criticalFailureMode,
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

const MAX_SHARPENING_ATTEMPTS = 3;

export function applySynthesisCorrectionLayer(inputState: DecisionState, options?: { decisionInevitable?: boolean } | import("./inevitable-decision-mode").InevitableDecisionModeState): CorrectionResult {
  const state = { ...inputState };
  const vFlags = validateInputState(state);
  const allCorrections: string[] = [];
  const isInevitable = options && 'active' in options ? options.active : (options as { decisionInevitable?: boolean } | undefined)?.decisionInevitable === true;

  if (vFlags.incompleteDecisionState) {
    console.warn("[SYNTHESIS-CORRECTION] Incomplete DecisionState — flagged, continuing through full pipeline. Missing:", vFlags.missingFields);
    allCorrections.push(`INPUT-FLAGS: incomplete state (${vFlags.missingFields.join(", ")}) — deferred, running full pipeline`);
  }

  const canonResult = canonicalizeDominantConstraint(state);
  if (canonResult.canonical) {
    state.dominantConstraintCanonical = canonResult.canonical;
    allCorrections.push(`CANONICAL-CONSTRAINT: ${canonResult.method} → "${canonResult.canonical.substring(0, 80)}"`);
  } else if (state.dominantConstraint) {
    allCorrections.push(`CANONICAL-CONSTRAINT: canonicalization failed for raw dominant "${state.dominantConstraint.substring(0, 60)}"`);
  }

  const reversalIsDeterministic = false;
  const deterministicReversal: string | null = null;

  const raw: CorrectedOutput = {
    decision: (state.finalDecision || "").trim(),
    primaryRisk: buildSingleRisk(state),
    why: buildStructuredWhy(state),
    whatWouldMakeThisWrong: buildReversal(state),
    doThisNext: buildAction(state),
    confidence: buildConfidence(state),
  };

  let current = { ...raw };
  let lastRuleViolations: string[] = [];
  let totalSharpeningAttempts = 0;
  let lastSemanticAudit: SemanticHardeningAudit = {
    constraintCanonicalized: !!state.dominantConstraintCanonical,
    canonicalConstraintText: state.dominantConstraintCanonical || null,
    canonicalizationMethod: canonResult.method || null,
    whySourceFieldsUsed: [],
    whyForbiddenSourceDetected: false,
    whySemanticIsolationPassed: true,
    crossFieldDuplicatesDetected: [],
    singleActionPurityPassed: true,
    singleMonitorPurityPassed: true,
  };
  const previousPassOutputs: Map<string, string> = new Map();
  const unresolvedViolations: Set<string> = new Set();

  const VIOLATION_FIELD_MAP: Record<string, keyof CorrectedOutput> = {
    riskWhoWhatWhenHardFail: "primaryRisk",
    actionMultipleActions: "doThisNext",
    actionCompoundPurity: "doThisNext",
    whySingleDriverViolation: "why",
    fieldsEmpty: "decision",
    reversalInsufficientToOverturn: "whatWouldMakeThisWrong",
    decisionFrameNotAnchored: "decision",
    synthesisOverrideGuard: "decision",
    crossFieldContamination: "why",
  };

  function getViolationFieldValue(violation: string, fields: CorrectedOutput): string {
    const directField = VIOLATION_FIELD_MAP[violation];
    if (directField) return fields[directField];

    if (violation.startsWith("antiBlending_")) {
      const suffix = violation.slice("antiBlending_".length) as keyof CorrectedOutput;
      if (suffix in fields) return fields[suffix];
    }
    if (violation.startsWith("dominantAssertion_")) {
      const suffix = violation.slice("dominantAssertion_".length) as keyof CorrectedOutput;
      if (suffix in fields) return fields[suffix];
    }

    return JSON.stringify([fields.decision, fields.primaryRisk, fields.why, fields.whatWouldMakeThisWrong, fields.doThisNext, fields.confidence]);
  }

  for (let pass = 0; pass < MAX_SHARPENING_ATTEMPTS; pass++) {
    totalSharpeningAttempts++;

    if (!current.whatWouldMakeThisWrong.trim()) {
      if (reversalIsDeterministic && deterministicReversal) {
        current.whatWouldMakeThisWrong = deterministicReversal;
        allCorrections.push("REVERSAL: restored deterministic fallback");
      } else {
        current.whatWouldMakeThisWrong = attemptReversalRecovery(state);
        if (current.whatWouldMakeThisWrong) allCorrections.push("REVERSAL: recovered from fallback source");
      }
    }
    if (!current.doThisNext.trim()) {
      current.doThisNext = attemptActionRecovery(state);
      if (current.doThisNext) allCorrections.push("ACTION: recovered from fallback source");
    }
    if (!current.why.trim()) {
      current.why = attemptWhyRecovery(state);
      if (current.why) allCorrections.push("WHY: recovered from fallback source");
    }

    const preservedFields: Record<string, unknown> = {};
    if (unresolvedViolations.size > 0) {
      for (const violation of unresolvedViolations) {
        const fieldKey = VIOLATION_FIELD_MAP[violation];
        if (fieldKey) {
          preservedFields[fieldKey] = current[fieldKey];
        }
      }
    }

    const result = runAllValidators(current, state, { reversalIsDeterministic, decisionInevitable: isInevitable });
    allCorrections.push(...result.corrections);
    current = result.corrected;
    lastSemanticAudit = result.semanticAudit;
    if (canonResult.method) {
      lastSemanticAudit.canonicalizationMethod = canonResult.method;
    }

    if (Object.keys(preservedFields).length > 0) {
      for (const [field, value] of Object.entries(preservedFields)) {
        if (value !== undefined) {
          (current as Record<string, string>)[field] = value as string;
        }
      }
    }

    const activeViolations = result.ruleViolations.filter(v => !unresolvedViolations.has(v));
    lastRuleViolations = activeViolations;

    if (pass > 0) {
      for (const violation of result.ruleViolations) {
        const currentOutput = getViolationFieldValue(violation, current);
        const prevOutput = previousPassOutputs.get(violation) || "";
        if (prevOutput && currentOutput === prevOutput) {
          unresolvedViolations.add(violation);
          allCorrections.push(`SHARPENING-BUDGET: ${violation} marked structurally unresolvable (identical output across passes)`);
        }
        previousPassOutputs.set(violation, currentOutput);
      }
      lastRuleViolations = result.ruleViolations.filter(v => !unresolvedViolations.has(v));
    } else {
      for (const violation of result.ruleViolations) {
        previousPassOutputs.set(violation, getViolationFieldValue(violation, current));
      }
    }

    if (result.corrections.length === 0 && lastRuleViolations.length === 0) break;

    if (pass === MAX_SHARPENING_ATTEMPTS - 1 && lastRuleViolations.length > 0) {
      console.warn("[SYNTHESIS-CORRECTION] Unresolved violations after main loop — continuing to downstream layers:", lastRuleViolations);
    }
  }

  const logicResult = enforceWhyLogicCorrectness(current, state);
  let whyLogicContradicted = false;
  if (logicResult.corrections.length > 0) {
    allCorrections.push(...logicResult.corrections);
    current.why = logicResult.correctedWhy;
  }
  if (logicResult.hardFail) {
    whyLogicContradicted = true;
    allCorrections.push("WHY-LOGIC-HARD-FAIL: confirmed unresolvable WHY logic contradiction after all passes — outcome capped at advisory");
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

  const normForOverlap = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
  const normDec = normForOverlap(current.decision);
  if (normDec.length >= 10) {
    const normWhy = normForOverlap(current.why);
    if (normWhy.includes(normDec) || normDec.includes(normWhy)) {
      const whySentences = current.why.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 3);
      const deduped = whySentences.filter(s => {
        const normS = normForOverlap(s);
        return !normS.includes(normDec) && !normDec.includes(normS);
      });
      if (deduped.length > 0) {
        current.why = deduped.join(" ");
        allCorrections.push("WHY-DEDUP: removed sentence(s) that repeat Decision verbatim");
      } else {
        const freshWhy = buildStructuredWhy(state);
        const freshNorm = normForOverlap(freshWhy);
        if (freshWhy.trim().length > 10 && !freshNorm.includes(normDec) && !normDec.includes(freshNorm)) {
          current.why = freshWhy;
          allCorrections.push("WHY-DEDUP: rebuilt WHY to avoid Decision repetition");
        }
      }
    }
  }

  if (!current.whatWouldMakeThisWrong.trim()) {
    const recoveredReversal = attemptReversalRecovery(state);
    if (recoveredReversal.trim().length >= 10) {
      current.whatWouldMakeThisWrong = recoveredReversal;
      allCorrections.push("REVERSAL-TERMINAL-RECOVERY: recovered from grounded state sources");
    } else if (state.dominantConstraint && state.dominantConstraint.trim().length > 5) {
      const derived = deriveReversalFromDominantConstraint(state.dominantConstraint, state);
      if (derived.trim().length >= 10) {
        current.whatWouldMakeThisWrong = derived;
        allCorrections.push("REVERSAL-TERMINAL-RECOVERY: derived from dominant constraint as terminal fallback");
      }
    }
  }

  if (!current.why.trim() || countSentences(current.why) < 2) {
    const expandedWhy = buildStructuredWhy(state);
    if (expandedWhy.trim().length > 10 && countSentences(expandedWhy) >= 2) {
      current.why = expandedWhy;
      allCorrections.push(`WHY-TERMINAL-RECOVERY: expanded to ${countSentences(expandedWhy)} sentences via buildStructuredWhy`);
    }
  }

  const whySourceInfo = getLastWhySourceAudit();
  lastSemanticAudit.whySourceFieldsUsed = whySourceInfo.fields;
  lastSemanticAudit.whyForbiddenSourceDetected = whySourceInfo.forbiddenDetected;
  const finalCrossFieldCheck = validateCrossFieldIsolation(current);
  lastSemanticAudit.whySemanticIsolationPassed = finalCrossFieldCheck.passed;
  lastSemanticAudit.crossFieldDuplicatesDetected = finalCrossFieldCheck.contaminations;
  const finalActionPurity = validateSingleActionPurity(current.doThisNext);
  lastSemanticAudit.singleActionPurityPassed = finalActionPurity.passed;
  const monitorText = state.monitoring?.alertConditions?.[0] || state.monitoring?.nextCheckpoint || state.monitoring?.liveSignals?.[0] || state.execution?.checkpoint || "";
  const finalMonitorSignal = validateSingleMonitorSignal(monitorText);
  lastSemanticAudit.singleMonitorPurityPassed = finalMonitorSignal.passed;

  const finalEmpty: string[] = [];
  if (!current.decision.trim()) finalEmpty.push("decision");
  if (!current.primaryRisk.trim()) finalEmpty.push("primaryRisk");
  if (!current.why.trim()) finalEmpty.push("why");
  if (!current.whatWouldMakeThisWrong.trim()) finalEmpty.push("whatWouldMakeThisWrong");
  if (!current.doThisNext.trim()) finalEmpty.push("doThisNext");

  const hasLeakage = (["decision", "primaryRisk", "why", "whatWouldMakeThisWrong", "doThisNext"] as const).some(
    f => containsBannedPhrase(current[f])
  );

  const hasCriticalViolations = lastRuleViolations.some(v => {
    if (reversalIsDeterministic) {
      if (v === "antiBlending_whatWouldMakeThisWrong" || v === "decisionFrameNotAnchored") return false;
      if (v === "riskWhoWhatWhenHardFail" || v === "actionMultipleActions") return false;
    }
    return v === "fieldsEmpty" || v === "whySingleDriverViolation" || v === "synthesisOverrideGuard"
      || v === "riskWhoWhatWhenHardFail" || v === "actionMultipleActions"
      || v.startsWith("dominantAssertion_") || v.startsWith("antiBlending_")
      || v === "reversalInsufficientToOverturn" || v === "decisionFrameNotAnchored";
  });

  if (totalSharpeningAttempts >= MAX_SHARPENING_ATTEMPTS && (finalEmpty.length > 0 || hasLeakage || hasCriticalViolations)) {
    const exhaustionReason = `SHARPENING_VALIDATION_EXHAUSTED: max ${MAX_SHARPENING_ATTEMPTS} attempts reached — `
      + (finalEmpty.length > 0 ? `empty fields: ${finalEmpty.join(", ")}` : "")
      + (hasLeakage ? " leakage persists" : "")
      + (hasCriticalViolations ? ` critical violations: ${lastRuleViolations.join(", ")}` : "");

    console.warn("[SYNTHESIS-CORRECTION] SHARPENING_VALIDATION_EXHAUSTED (best-effort) —", exhaustionReason);
    allCorrections.push(`SHARPENING-EXHAUSTION-BEST-EFFORT: ${exhaustionReason}`);

    if (current.decision.trim()) {
      const bestEffortOutput = formatOutput(current, state.baselineContrastLine);
      const reconciledScore = confidenceLabelToScore(current.confidence);
      return {
        success: true,
        output: bestEffortOutput,
        correctedFields: current,
        corrections: allCorrections,
        hardFail: false,
        hardFailReason: null,
        validationFlags: vFlags,
        reconciledConfidenceScore: reconciledScore,
        semanticHardeningAudit: lastSemanticAudit,
        whyLogicContradicted,
      };
    }

    vFlags.finalOutputBlocked = true;
    vFlags.finalBlockReason = exhaustionReason;
    return {
      success: false,
      output: null,
      correctedFields: null,
      corrections: allCorrections,
      hardFail: true,
      hardFailReason: vFlags.finalBlockReason,
      terminalState: DecisionTerminalState.SHARPENING_VALIDATION_EXHAUSTED,
      validationFlags: vFlags,
      semanticHardeningAudit: lastSemanticAudit,
      whyLogicContradicted,
    };
  }

  if (finalEmpty.length > 0 || hasLeakage) {
    const decisionMissing = finalEmpty.includes("decision");

    if (decisionMissing) {
      vFlags.finalOutputBlocked = true;
      vFlags.finalBlockReason = `FINAL_OUTPUT_VALIDATION_FAILED: decision field empty after full pipeline — ${finalEmpty.join(", ")}`;
      console.error("[SYNTHESIS-CORRECTION] Final hard block — decision missing:", vFlags.finalBlockReason);

      return {
        success: false,
        output: null,
        correctedFields: null,
        corrections: allCorrections,
        hardFail: true,
        hardFailReason: vFlags.finalBlockReason,
        validationFlags: vFlags,
        semanticHardeningAudit: lastSemanticAudit,
        whyLogicContradicted,
      };
    }

    const degradedReason = finalEmpty.length > 0
      ? `FINAL_OUTPUT_DEGRADED: empty secondary fields after full pipeline — ${finalEmpty.join(", ")}`
      : "FINAL_OUTPUT_DEGRADED: internal leakage persists after full pipeline";
    console.warn("[SYNTHESIS-CORRECTION] Final validation degraded (best-effort) —", degradedReason);
    allCorrections.push(degradedReason);
  }

  const output = formatOutput(current, state.baselineContrastLine);

  const reconciledScore = confidenceLabelToScore(current.confidence);

  if (allCorrections.length > 0) {
    console.log(`[SYNTHESIS-CORRECTION] Applied ${allCorrections.length} corrections:`, allCorrections);
  }
  if (state.stability.confidenceScore !== null && reconciledScore !== state.stability.confidenceScore) {
    console.log(`[SYNTHESIS-CORRECTION] Confidence reconciled: score ${state.stability.confidenceScore} → ${reconciledScore} (label=${current.confidence})`);
  }

  return {
    success: true,
    output,
    correctedFields: current,
    corrections: allCorrections,
    hardFail: false,
    hardFailReason: null,
    validationFlags: vFlags,
    reconciledConfidenceScore: reconciledScore,
    semanticHardeningAudit: lastSemanticAudit,
    whyLogicContradicted,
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
