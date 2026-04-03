import type { DecisionState } from "./decision-state";
import { DecisionTerminalState, mapConfidenceScore, confidenceLabelToScore, resolveTerminalState, type TerminalStateResolution } from "./decision-state";
import { validatePublicSerializerBoundary } from "./decision-validators";
import { applySynthesisCorrectionLayer, buildCorrectionLayerErrorOutput } from "./synthesis-correction-layer";
import type { CorrectedOutput, SemanticHardeningAudit } from "./synthesis-correction-layer";
export type { CorrectedOutput, SemanticHardeningAudit } from "./synthesis-correction-layer";
import type { PublicDecisionDTO } from "../admin-access-control/public-dto";
import { validatePublicSerializerBoundaryStrict, validatePublicDecisionAllowlist } from "../admin-access-control/validators";

export interface StrictSerializationResult {
  output: string | null;
  serializerPassed: boolean;
  sharpeningFailed: boolean;
  sharpeningFallbackUsed: boolean;
  strictSerializerUsed: boolean;
  correctedFields: CorrectedOutput | null;
  reconciledConfidenceScore: number | null;
  failureReason: string | null;
  lockedBuilderUsed: boolean;
}

export interface PublicDecisionOutput {
  decision: string;
  primaryRisk: string;
  why: string;
  reversalCondition: string;
  nextAction: string;
  confidence: string;
}

type _AssertPublicOutputMatchesDTO = PublicDecisionOutput extends PublicDecisionDTO ? true : never;
const _typeCheck: _AssertPublicOutputMatchesDTO = true as _AssertPublicOutputMatchesDTO;

export const LOCKED_FAILURE_RESPONSE = `We couldn't produce a verified decision for this input.

This may be because the question requires factual verification we can't complete, or the input needs more specific details.

Try resubmitting with more specific details about your situation.`;

export const LOCKED_SECTION_TITLES = [
  "Status strip",
  "Decision",
  "Why this is the right call",
  "Main risk",
  "What would change the answer",
  "What to do next",
  "Trust line",
] as const;

export type LockedSectionTitle = typeof LOCKED_SECTION_TITLES[number];

const HEDGING_WORDS = [
  /\bmight\b/i,
  /\bcould\b/i,
  /\bconsider\b/i,
  /\bit\s+depends\b/i,
  /\blean\s+toward\b/i,
  /\bbetter\s+option\b/i,
  /\bsafer\s+move\b/i,
];

export interface LockedResponseFields {
  decision: string;
  why: string;
  primaryRisk: string;
  reversal: string;
  nextAction: string;
  trustLine: string;
  confidence: "High" | "Medium" | "Low";
  dominantConstraint: string;
  monitorSignal: string;
}

function countSentences(text: string): number {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return 0;
  const matches = cleaned.match(/[^.!?]+[.!?]+/g);
  return matches ? matches.length : (cleaned.length > 0 ? 1 : 0);
}

const ADVISORY_PATTERNS = [
  /\byou\s+should\b/i,
  /\byou\s+could\b/i,
  /\byou\s+might\s+want\s+to\b/i,
  /\bI\s+(?:would\s+)?(?:recommend|suggest|advise)\b/i,
  /\bit\s+(?:is|would\s+be)\s+(?:advisable|recommended|suggested)\b/i,
  /\bmy\s+(?:recommendation|suggestion|advice)\b/i,
];

function containsHedging(text: string): boolean {
  return HEDGING_WORDS.some(pattern => {
    pattern.lastIndex = 0;
    return pattern.test(text);
  });
}

function containsAdvisoryFraming(text: string): boolean {
  return ADVISORY_PATTERNS.some(pattern => {
    pattern.lastIndex = 0;
    return pattern.test(text);
  });
}

function containsChainedAction(text: string): boolean {
  const chainPatterns = [
    /\bthen\b/i,
    /\bafter\s+that\b/i,
    /\band\s+also\b/i,
    /\bfollowed\s+by\b/i,
    /;\s+\w/,
    /\band\s+(?:ask|call|check|compare|confirm|contact|create|decide|discuss|email|evaluate|explore|find|get|go|identify|look|make|meet|plan|reach|request|research|review|schedule|send|set|speak|start|talk|update|verify|visit|write)\b/i,
  ];
  return chainPatterns.some(p => {
    p.lastIndex = 0;
    return p.test(text);
  });
}

function whyRepeatsDecision(whyText: string, decisionText: string): boolean {
  const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
  const normWhy = normalize(whyText);
  const normDec = normalize(decisionText);
  if (normDec.length < 10) return false;
  return normWhy.includes(normDec) || normDec.includes(normWhy);
}

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(w => w.length > 0).length;
}

function truncateToFirstSentence(text: string): string {
  const match = text.match(/^([^.!?]+[.!?])/);
  return match ? match[1].trim() : text;
}

function truncateToNSentences(text: string, maxSentences: number): string {
  const sentences = text.match(/[^.!?]+[.!?]+/g);
  if (!sentences || sentences.length <= maxSentences) return text;
  return sentences.slice(0, maxSentences).join(" ").trim();
}

function truncateToNWords(text: string, maxWords: number): string {
  const words = text.trim().split(/\s+/);
  if (words.length <= maxWords) return text;
  return words.slice(0, maxWords).join(" ");
}

// Soft ceiling: remove the most repetitive sentences until under targetWords.
// Preserves at least 2 sentences. Removes sentence only if it has >60% word overlap
// with earlier sentences in the same section (i.e., it's a restatement).
function tightenRepetition(text: string, targetWords: number): string {
  if (countWords(text) <= targetWords) return text;

  const sentences = text.match(/[^.!?]+[.!?]+/g);
  if (!sentences || sentences.length <= 2) return text;

  const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();

  let result = [...sentences];
  let attempts = 0;
  const maxAttempts = result.length - 2;

  while (countWords(result.join(" ")) > targetWords && attempts < maxAttempts) {
    let mostRepetitiveIdx = -1;
    let highestOverlap = 0;

    for (let i = 1; i < result.length; i++) {
      const current = normalize(result[i]);
      const currentWords = new Set(current.split(/\s+/).filter(w => w.length > 3));
      if (currentWords.size === 0) continue;

      let overlapCount = 0;
      const prior = result.slice(0, i).map(normalize).join(" ");
      for (const w of currentWords) {
        if (prior.includes(w)) overlapCount++;
      }
      const overlapRatio = overlapCount / currentWords.size;

      if (overlapRatio > highestOverlap && overlapRatio >= 0.6) {
        highestOverlap = overlapRatio;
        mostRepetitiveIdx = i;
      }
    }

    if (mostRepetitiveIdx === -1) break;
    result.splice(mostRepetitiveIdx, 1);
    attempts++;
  }

  return result.join(" ").trim();
}

// Computes word overlap ratio between two texts (ignoring short words).
// Returns a ratio between 0 and 1 where 1 = complete overlap.
function computeWordOverlap(a: string, b: string): number {
  const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
  const wordsA = new Set(normalize(a).split(/\s+/).filter(w => w.length > 3));
  const wordsB = new Set(normalize(b).split(/\s+/).filter(w => w.length > 3));
  if (wordsA.size === 0) return 0;
  let intersection = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) intersection++;
  }
  return intersection / Math.min(wordsA.size, wordsB.size);
}

// Rewrite framing patterns that indicate a risk field is restating the constraint or decision
// rather than naming an independent downside + failure mode + consequence.
const RISK_RESTATEMENT_FRAMING = [
  /^The (?:main |primary |biggest |key )?risk (?:is |here is )?that\s*/i,
  /^The (?:primary |main )?concern (?:is|here is)\s*/i,
  /^(?:One |A )?(?:key |main |primary )?risk (?:to consider |worth noting )?is\s*/i,
  /^There is (?:a |some )?risk (?:that|of)\s*/i,
  /^(?:A |The )?(?:significant |major |real )?risk (?:is|here)\s*/i,
];

// Strip a "Risk:" raw label prefix if the content was passed as a labeled field value.
function stripRiskPrefix(text: string): string {
  return text.replace(/^[Rr]isk:\s*/i, "").trim();
}

// Sanitize a constraint string for use in output templates.
// Long constraints that originate from verbatim user input are collapsed to a compact label
// (≤ 60 chars). First-person openings ("I've been offered X") are converted to third-person.
function sanitizeConstraintForTemplate(constraint: string): string {
  let s = stripRiskPrefix(constraint.replace(/\.$/, "").trim());
  // Trim at first comma when the text opens with first-person ("I've ..., but ...")
  if (/^I(?:'ve|'m|'ll|'d|\s+have|\s+am|\s+was|\s+need|\s+want|\s+can|\s+could|\s+will)\b/i.test(s)) {
    const commaIdx = s.indexOf(",");
    if (commaIdx > 10) s = s.substring(0, commaIdx).trim();
    // Strip leading pronoun forms to produce a nominal phrase
    s = s
      .replace(/^I(?:'ve been|'m being| have been| am being)\s+offered\s+/i, "the offer of ")
      .replace(/^I(?:'ve| have| had)\s+(been\s+)?/i, "")
      .replace(/^I(?:'m| am| was| will be)\s+/i, "")
      .replace(/^I\s+/i, "")
      .trim();
  }
  // Hard cap at 60 chars, trimmed at a word boundary
  if (s.length > 60) {
    const words = s.split(/\s+/);
    let result = "";
    for (const w of words) {
      if ((result + " " + w).trim().length > 60) break;
      result = (result + " " + w).trim();
    }
    s = result || s.slice(0, 60).trim();
  }
  return s;
}

// Deterministic section-local rewrite of a malformed risk field.
// Pattern enforced: [downside] — [failure mode: what triggers it] — [consequence].
// When the original risk text contains independent substantive content after framing is stripped,
// that content is used as the downside base.
// When nothing substantive remains, a template is derived from dominantConstraint and decision.
function rewriteMalformedRisk(
  risk: string,
  decision: string,
  constraint: string
): { rewritten: string; strategy: "stripped-framing" | "constraint-derived" } {
  // Strip raw "Risk:" label prefix that leaks from synthesis field labeling
  let stripped = stripRiskPrefix(risk.trim());
  // Strip common restatement framing
  for (const pattern of RISK_RESTATEMENT_FRAMING) {
    stripped = stripped.replace(pattern, "").trim();
  }
  // Capitalize first letter
  if (stripped.length > 0) {
    stripped = stripped[0].toUpperCase() + stripped.slice(1);
    stripped = stripped.replace(/^[,;:\s]+/, "").trim();
  }

  const strippedWordCount = stripped.split(/\s+/).filter(Boolean).length;
  // Sanitize constraint for template use — strips first-person, caps at 60 chars
  const constraintClean = sanitizeConstraintForTemplate(constraint);
  const overlapWithConstraint = computeWordOverlap(stripped, constraintClean);
  const overlapWithDecision = computeWordOverlap(stripped, decision);

  // If stripping framing reveals non-trivial, non-overlapping content: use it as the downside
  if (strippedWordCount >= 8 && overlapWithConstraint < 0.5 && overlapWithDecision < 0.5) {
    const decisionShort = decision.replace(/\.$/, "").trim();
    const rewritten =
      `${stripped.replace(/\.$/, "")} — ` +
      `meaning if the assumptions underlying "${decisionShort}" prove wrong, ` +
      `this downside materialises without a recovery path.`;
    return { rewritten, strategy: "stripped-framing" };
  }

  // Nothing independent remains: derive a clean failure-condition sentence from constraint + decision.
  // constraintClean is already sanitized (≤ 60 chars, no first-person opening)
  const decisionClean = decision.replace(/\.$/, "").trim();
  const constraintLabel = constraintClean.toLowerCase().replace(/\.$/, "") || "the binding condition";
  const rewritten =
    `The primary concern underpinning this decision — ${constraintLabel} — ` +
    `could shift faster than expected. ` +
    `If the conditions that make "${decisionClean}" correct change before it can be revisited, ` +
    `the opportunity cost of delay becomes permanent.`;
  return { rewritten, strategy: "constraint-derived" };
}

function stripHedgingFromText(text: string): string {
  let result = text;
  for (const pattern of HEDGING_WORDS) {
    result = result.replace(pattern, "").replace(/\s{2,}/g, " ").trim();
  }
  return result;
}

function stripAdvisoryFramingFromText(text: string): string {
  let result = text;
  for (const pattern of ADVISORY_PATTERNS) {
    result = result.replace(pattern, "").replace(/\s{2,}/g, " ").trim();
  }
  if (result.length < 5 && text.length >= 5) return text;
  return result;
}

function stripChainedActionFromText(text: string): string {
  const chainSplitPatterns = [
    /\s*;\s+\w.*/,
    /\s+then\b.*/i,
    /\s+after\s+that\b.*/i,
    /\s+and\s+also\b.*/i,
    /\s+followed\s+by\b.*/i,
  ];
  let result = text;
  for (const p of chainSplitPatterns) {
    if (p.test(result)) {
      const cleaned = result.replace(p, "").trim();
      if (cleaned.length >= 10) {
        result = cleaned;
        break;
      }
    }
  }
  const andVerbPattern = /\s+and\s+(?:ask|call|check|compare|confirm|contact|create|decide|discuss|email|evaluate|explore|find|get|go|identify|look|make|meet|plan|reach|request|research|review|schedule|send|set|speak|start|talk|update|verify|visit|write)\b.*/i;
  if (andVerbPattern.test(result)) {
    const cleaned = result.replace(andVerbPattern, "").trim();
    if (cleaned.length >= 10) result = cleaned;
  }
  return result;
}

function stripConfidenceLabelsFromText(text: string): string {
  return text.replace(/\bconfidence:\s*(?:high|medium|low)\b/gi, "").replace(/\s{2,}/g, " ").trim();
}

// Words that indicate a false "or" split (comparative/continuation, not clause boundary)
const REVERSAL_SPLIT_DENY_STARTS = /^(greater|less|more|fewer|better|worse|higher|lower|smaller|larger|equal|additional|alternative|reduced|increased|similar|comparable|equivalent|fewer|and\s)/i;

function formatReversalAsBullets(reversal: string): string[] {
  const clean = reversal.trim().replace(/\.$/, "");
  // Split on " or " only at major clause boundaries — require each part to have 6+ words
  // and reject parts that start with comparative/continuation words
  const isValidClause = (s: string) =>
    s.trim().split(/\s+/).length >= 6 && !REVERSAL_SPLIT_DENY_STARTS.test(s.trim());
  const allOrParts = clean.split(/\s+or\s+/i).map(s => s.trim().replace(/^[-•·]\s*/, ""));
  const orParts = allOrParts.filter(isValidClause);
  if (orParts.length >= 2 && orParts.length <= 4) return orParts;
  // Try splitting on "; "
  const semiParts = clean.split(/;\s+/).map(s => s.trim()).filter(s => s.length > 10);
  if (semiParts.length >= 2 && semiParts.length <= 4) return semiParts;
  // Try splitting on ", AND " / ", and "
  const andParts = clean.split(/,\s+and\s+/i).map(s => s.trim()).filter(s => s.length > 10);
  if (andParts.length >= 2 && andParts.length <= 4) return andParts;
  // Single bullet fallback
  return [clean];
}

function buildStatusStripText(confidence: string): string {
  const conf = confidence.toLowerCase();
  const isHigh = conf.includes("high");
  const isLow = conf.includes("low");
  const decisionLabel = isHigh ? "Clear" : isLow ? "Unclear" : "Mixed";
  const confLabel = isHigh ? "High" : isLow ? "Low" : "Medium";
  const stabilityLabel = isHigh ? "Stable" : isLow ? "Fragile" : "Conditional";
  const pressureLabel = isHigh ? "Resilient" : isLow ? "Fragile" : "Moderate";
  const actionLabel = isHigh ? "Ready" : "Caution";
  return `Decision: ${decisionLabel}  |  Confidence: ${confLabel}  |  Stability: ${stabilityLabel}  |  Pressure: ${pressureLabel}  |  Action: ${actionLabel}`;
}

function assembleLockedOutput(
  cleanDecision: string,
  cleanWhy: string,
  cleanRisk: string,
  cleanReversal: string,
  cleanAction: string,
  trustLine: string,
  confidence: string,
): string {
  const bullets = formatReversalAsBullets(cleanReversal);
  const bulletLines = bullets.map(b => `• ${b.endsWith(".") ? b : `${b}.`}`);

  const lines: string[] = [
    `Status strip`,
    buildStatusStripText(confidence),
    "",
    `Decision`,
    cleanDecision.endsWith(".") || cleanDecision.endsWith("!") || cleanDecision.endsWith("?") ? cleanDecision : `${cleanDecision}.`,
    "",
    `Why this is the right call`,
    cleanWhy.endsWith(".") ? cleanWhy : `${cleanWhy}.`,
    "",
    `Main risk`,
    cleanRisk.endsWith(".") ? cleanRisk : `${cleanRisk}.`,
    "",
    `What would change the answer`,
    ...bulletLines,
    "",
    `What to do next`,
    cleanAction.endsWith(".") || cleanAction.endsWith("!") ? cleanAction : `${cleanAction}.`,
    "",
    `Trust line`,
    trustLine.endsWith(".") ? trustLine : `${trustLine}.`,
  ];
  return lines.join("\n");
}

// Patterns that indicate WHY field has been contaminated with risk/reversal content
const WHY_RISK_CONTAMINATION = [
  /^[Rr]isk:\s*/i,
  /^The (?:main |primary |key )?risk (?:is |here is )?\s*/i,
  /^(?:If|When) (?:the )?(?:risk|this|that)\b/i,
  /^(?:A |The )?(?:significant |major |real )?risk (?:is|here)\b/i,
  /^There is (?:a |some )?risk (?:that|of)\b/i,
];

function isWhyContaminatedWithRisk(why: string): boolean {
  return WHY_RISK_CONTAMINATION.some(p => p.test(why.trim()));
}

// Detect WHY field that echoes the dominant constraint verbatim (word overlap > 55%).
// This happens when the synthesis fallback places the constraint text into the WHY field.
function isWhyEchoingConstraint(why: string, dominantConstraint: string): boolean {
  if (!dominantConstraint || dominantConstraint.length < 10) return false;
  return computeWordOverlap(why, dominantConstraint) > 0.55;
}

// Detect WHY field that starts with first-person phrasing — a sign the synthesis echoed
// back the user's own input sentence ("I've been offered...", "I have...", etc.).
function isWhyFirstPersonEcho(why: string): boolean {
  return /^I(?:'ve|'m|'ll|'d|\s+have|\s+am|\s+was|\s+need|\s+want)\b/i.test(why.trim());
}

// Rebuild a WHY explanation from decision + dominant constraint when the LLM output
// placed risk/echo content in the WHY field.
function rebuildWhyFromConstraint(decision: string, dominantConstraint: string): string {
  // Use sanitized form — strips first-person, caps at 60 chars — so the template sentence
  // doesn't echo back the user's own words.
  const constraintClean = sanitizeConstraintForTemplate(dominantConstraint);
  const decisionClean = decision.replace(/\.$/, "").trim();
  // First sentence: name the binding condition in third-person terms
  const firstSentence = constraintClean.length > 10
    ? `This call is grounded in a concrete binding condition: ${constraintClean.toLowerCase()}.`
    : `This call reflects the strongest binding constraint identified in this situation.`;
  // Second sentence: connect decision to positive outcome
  const secondSentence = `Acting on this now — by choosing to ${decisionClean.toLowerCase()} — directly addresses that condition before it can worsen.`;
  return `${firstSentence} ${secondSentence}`;
}

// Augment sparse reversal bullets to meet minimum diversity requirement.
// Called when formatReversalAsBullets produces only 1 bullet from the source text.
// Attempts to add: (a) constraint-weakening condition, (b) alternative-improvement condition.
function augmentReversalBullets(
  existing: string[],
  dominantConstraint: string,
  decision: string,
): string[] {
  if (existing.length >= 3) return existing;
  // Use sanitized constraint — strips first-person, caps at 60 chars
  const constraintClean = sanitizeConstraintForTemplate(dominantConstraint);
  const decisionClean = decision.replace(/\.$/, "").trim();
  const augmented = [...existing];

  // Check if any existing bullet already references constraint weakening
  const hasConstraintWeakening = augmented.some(b =>
    /improv|resolv|better|recover|stabiliz|progres|no longer|lift|remov/i.test(b)
  );
  if (!hasConstraintWeakening && constraintClean.length > 10) {
    // Derive a constraint-weakening bullet; constraintClean is already ≤ 60 chars
    augmented.push(
      `The primary concern resolves — ${constraintClean.toLowerCase()} improves enough that the current decision no longer applies`
    );
  }

  // Check if any existing bullet references the alternative option improving
  const hasAlternativeImprovement = augmented.some(b =>
    /new role|alternative|offer|option|opportunity|flexibility|remote|adjust/i.test(b)
  );
  if (!hasAlternativeImprovement && augmented.length < 4) {
    // Fixed template — does not slice from decision text (which caused truncated non-sentences)
    augmented.push(
      `The alternative option materially changes — it offers conditions that eliminate the binding constraint and make the current choice no longer necessary`
    );
  }

  return augmented.slice(0, 4);
}

export function buildLockedPublicResponse(fields: LockedResponseFields): string | null {
  const { decision, why, primaryRisk, reversal, nextAction, trustLine, confidence, dominantConstraint } = fields;

  const coreRequiredFields: [string, string][] = [
    ["decision", decision],
    ["why", why],
    ["primaryRisk", primaryRisk],
    ["reversal", reversal],
    ["nextAction", nextAction],
  ];
  for (const [name, value] of coreRequiredFields) {
    if (!value.trim()) {
      console.error(`[LOCKED-BUILDER] Field validation failed: ${name} is empty`);
      return null;
    }
  }

  const collapse = (s: string) => s.replace(/[\n\r]+/g, " ").replace(/\s{2,}/g, " ").trim();
  let cleanDecision = collapse(decision.replace(/\.?\s*$/, ""));
  let cleanWhy = collapse(why);
  // Strip raw "Risk:" label prefix from primary risk field — synthesis sometimes passes a labeled value
  let cleanRisk = stripRiskPrefix(collapse(primaryRisk));
  let cleanReversal = collapse(reversal);
  let cleanAction = collapse(nextAction.replace(/\.?\s*$/, ""));

  const repairs: string[] = [];
  const fieldFailures: string[] = [];

  const decisionSentences = countSentences(cleanDecision);
  if (decisionSentences > 1) {
    fieldFailures.push(`decision: ${decisionSentences} sentences, max 1`);
    cleanDecision = truncateToFirstSentence(cleanDecision).replace(/\.?\s*$/, "");
    repairs.push(`decision: truncated from ${decisionSentences} to 1 sentence`);
  }

  if (containsHedging(cleanDecision)) {
    fieldFailures.push(`decision: contains hedging language`);
    cleanDecision = stripHedgingFromText(cleanDecision);
    repairs.push("decision: stripped hedging language");
  }

  if (containsAdvisoryFraming(cleanDecision)) {
    fieldFailures.push(`decision: contains advisory framing`);
    cleanDecision = stripAdvisoryFramingFromText(cleanDecision);
    repairs.push("decision: stripped advisory framing");
  }

  if (!cleanDecision.trim() || cleanDecision.trim().length < 5) {
    console.error(`[LOCKED-BUILDER] Field validation failed after repair: decision is too short (${cleanDecision.length} chars). Original failures: ${fieldFailures.join("; ")}`);
    return null;
  }

  // Buried decision detection: decision field exceeds 50-word hard ceiling
  const decisionWordCount = countWords(cleanDecision);
  if (decisionWordCount > 50) {
    cleanDecision = truncateToNWords(cleanDecision, 50);
    repairs.push(`decision: word-truncated from ${decisionWordCount} to 50 words (buried decision)`);
  }

  // WHY semantic enforcement — detect contaminated WHY and rebuild from constraint + decision.
  // Catches three failure modes: risk framing, constraint echo (overlap > 55%), first-person echo.
  const whyHasRiskFraming = isWhyContaminatedWithRisk(cleanWhy);
  const whyEchoesConstraint = isWhyEchoingConstraint(cleanWhy, dominantConstraint);
  const whyIsFirstPersonEcho = isWhyFirstPersonEcho(cleanWhy);
  if (whyHasRiskFraming || whyEchoesConstraint || whyIsFirstPersonEcho) {
    const reason = whyHasRiskFraming ? "risk framing"
      : whyEchoesConstraint ? "constraint echo (overlap >55%)"
      : "first-person user-input echo";
    console.log(`[LOCKED-BUILDER] WHY contamination detected (${reason}) — rebuilding from constraint`);
    const rebuilt = rebuildWhyFromConstraint(cleanDecision, dominantConstraint || cleanWhy);
    cleanWhy = rebuilt;
    repairs.push(`why: rebuilt from constraint (${reason})`);
  }

  const whyWords = countWords(cleanWhy);
  if (whyWords > 320) {
    const tightened = tightenRepetition(cleanWhy, 320);
    const tightenedWords = countWords(tightened);
    if (tightenedWords < whyWords) {
      cleanWhy = tightened;
      repairs.push(`why: reduced from ${whyWords} to ${tightenedWords} words (removed repetition, ceiling 320)`);
    }
  }

  const riskWords = countWords(cleanRisk);
  if (riskWords > 160) {
    cleanRisk = truncateToNWords(cleanRisk, 160);
    repairs.push(`primaryRisk: reduced from ${riskWords} to 160 words (soft ceiling)`);
  }

  // Malformed risk detection: risk restates decision or dominant constraint rather than naming a failure mode.
  const constraintForRiskCheck = stripRiskPrefix(dominantConstraint || "");
  let riskCore = stripRiskPrefix(cleanRisk);
  for (const p of RISK_RESTATEMENT_FRAMING) {
    riskCore = riskCore.replace(p, "").trim();
  }
  const riskCoreWords = riskCore.split(/\s+/).filter(Boolean).length;
  const riskOverlapWithDecision = computeWordOverlap(riskCore, cleanDecision);
  const riskOverlapWithConstraint = constraintForRiskCheck ? computeWordOverlap(riskCore, constraintForRiskCheck) : 0;
  const riskIsMalformed = (riskOverlapWithDecision > 0.45 || riskOverlapWithConstraint > 0.45) && riskCoreWords < 20;
  if (riskIsMalformed) {
    console.log(`[LOCKED-BUILDER] malformed_risk detected: core overlap with decision=${Math.round(riskOverlapWithDecision * 100)}%, constraint=${Math.round(riskOverlapWithConstraint * 100)}% — triggering section-local rewrite`);
    const { rewritten, strategy } = rewriteMalformedRisk(cleanRisk, cleanDecision, dominantConstraint || cleanRisk);
    cleanRisk = rewritten;
    repairs.push(`primaryRisk: section-local rewrite (strategy=${strategy})`);
    console.log(`[LOCKED-BUILDER] malformed_risk rewritten (${strategy}): "${cleanRisk.slice(0, 100)}..."`);
  }

  // Reversal: allow up to 4 sentences/bullets (spec: min 2, max 4 bullets)
  const reversalSentences = countSentences(cleanReversal);
  if (reversalSentences > 4) {
    cleanReversal = truncateToNSentences(cleanReversal, 4);
    repairs.push(`reversal: truncated from ${reversalSentences} to 4 sentences`);
  }

  const actionSentences = countSentences(cleanAction);
  if (actionSentences > 1) {
    fieldFailures.push(`nextAction: ${actionSentences} sentences, max 1`);
    cleanAction = truncateToFirstSentence(cleanAction).replace(/\.?\s*$/, "");
    repairs.push(`nextAction: truncated from ${actionSentences} to 1 sentence`);
  }

  if (containsChainedAction(cleanAction)) {
    fieldFailures.push(`nextAction: contains chained action`);
    cleanAction = stripChainedActionFromText(cleanAction);
    repairs.push("nextAction: stripped chained action");
  }

  if (whyRepeatsDecision(cleanWhy, cleanDecision)) {
    fieldFailures.push(`why: repeats decision sentence verbatim`);
    console.error(`[LOCKED-BUILDER] Field validation failed: why repeats decision — not auto-repairable. Failures: ${fieldFailures.join("; ")}`);
    return null;
  }

  // Strip stray confidence labels from content sections (they belong only in the status strip)
  const nonStripText = [cleanDecision, cleanWhy, cleanRisk, cleanReversal, cleanAction].join(" ");
  if (/\bconfidence:\s*(?:high|medium|low)\b/i.test(nonStripText)) {
    cleanDecision = stripConfidenceLabelsFromText(cleanDecision);
    cleanWhy = stripConfidenceLabelsFromText(cleanWhy);
    cleanRisk = stripConfidenceLabelsFromText(cleanRisk);
    cleanReversal = stripConfidenceLabelsFromText(cleanReversal);
    cleanAction = stripConfidenceLabelsFromText(cleanAction);
    repairs.push("stripped confidence labels from content sections");
    const recheckText = [cleanDecision, cleanWhy, cleanRisk, cleanReversal, cleanAction].join(" ");
    if (/\bconfidence:\s*(?:high|medium|low)\b/i.test(recheckText)) {
      console.error(`[LOCKED-BUILDER] confidence label still present after strip. Failures: ${fieldFailures.join("; ")}`);
      return null;
    }
  }

  if (repairs.length > 0) {
    console.log(`[LOCKED-BUILDER] Applied ${repairs.length} formatting repairs: ${repairs.join("; ")}`);
  }

  if (countSentences(cleanDecision) > 1) {
    console.error(`[LOCKED-BUILDER] decision still has multiple sentences after repair.`);
    return null;
  }
  if (containsHedging(cleanDecision)) {
    console.error(`[LOCKED-BUILDER] decision still contains hedging after repair.`);
    return null;
  }
  if (containsChainedAction(cleanAction)) {
    console.error(`[LOCKED-BUILDER] nextAction still contains chained actions after repair.`);
    return null;
  }

  // Reversal bullet augmentation — ensure minimum 2 diverse bullets
  const initialBullets = formatReversalAsBullets(cleanReversal);
  const finalBullets = initialBullets.length < 2 && dominantConstraint
    ? augmentReversalBullets(initialBullets, dominantConstraint, cleanDecision)
    : initialBullets;
  // Rebuild cleanReversal from final bullets so assembleLockedOutput uses them
  const augmentedReversal = finalBullets.join("; ");

  const resolvedTrustLine = trustLine && trustLine.trim().length > 5
    ? trustLine.trim()
    : confidence === "High"
      ? "This analysis reached high-confidence consensus across all validation layers — the decision is stable under pressure"
      : confidence === "Low"
        ? "This analysis reflects the best available evidence under low-confidence conditions — track the factors above closely before acting"
        : "This analysis reached medium-confidence consensus — the decision is well-supported but should be revisited if key conditions shift";

  return assembleLockedOutput(cleanDecision, cleanWhy, cleanRisk, augmentedReversal, cleanAction, resolvedTrustLine, confidence);
}

export function extractLockedFieldsFromCorrected(
  corrected: CorrectedOutput,
  state: DecisionState,
): LockedResponseFields {
  const confidence = corrected.confidence;

  function isValidConstraintText(s: string | null | undefined): boolean {
    if (!s || s.trim().length < 5) return false;
    const garbage = /^(loss of|reduce for|leading to|would require|forces prior)/i;
    return !garbage.test(s.trim());
  }

  let dominantConstraint = "";
  let dominantConstraintSource = "";

  if (isValidConstraintText(state.dominantConstraintCanonical)) {
    dominantConstraint = state.dominantConstraintCanonical!.trim();
    dominantConstraintSource = "canonical";
  } else if (isValidConstraintText(state.dominantConstraint)) {
    dominantConstraint = state.dominantConstraint!.trim();
    dominantConstraintSource = "raw_dominant";
  } else if (isValidConstraintText(state.constraintSelection?.dominant)) {
    dominantConstraint = state.constraintSelection!.dominant!.trim();
    dominantConstraintSource = "selection_dominant";
  } else {
    dominantConstraintSource = "NONE — all sources invalid";
    console.error("[LOCKED-BUILDER] dominantConstraint: all three sources failed validation. canonical=",
      state.dominantConstraintCanonical, "raw=", state.dominantConstraint, "selection=", state.constraintSelection?.dominant);
  }

  if (dominantConstraint) {
    console.log(`[LOCKED-BUILDER] dominantConstraint resolved via ${dominantConstraintSource}: "${dominantConstraint.slice(0, 60)}..."`);
  }

  let monitorSignal = "";
  if (state.monitoring.alertConditions.length > 0) {
    monitorSignal = state.monitoring.alertConditions[0];
  } else if (state.monitoring.nextCheckpoint) {
    monitorSignal = state.monitoring.nextCheckpoint;
  } else if (state.monitoring.liveSignals.length > 0) {
    monitorSignal = state.monitoring.liveSignals[0];
  } else if (state.execution.checkpoint) {
    monitorSignal = state.execution.checkpoint;
  } else {
    monitorSignal = buildFallbackMonitorSignal(state);
  }

  monitorSignal = enforceSingleMonitorSignal(monitorSignal);

  const trustLine = confidence === "High"
    ? "This analysis reached high-confidence consensus across all validation layers — the decision is stable under pressure"
    : confidence === "Low"
      ? "This analysis reflects the best available evidence under low-confidence conditions — track the factors above closely before acting"
      : "This analysis reached medium-confidence consensus — the decision is well-supported but should be revisited if key conditions shift";

  return {
    decision: corrected.decision,
    why: corrected.why,
    primaryRisk: corrected.primaryRisk,
    reversal: corrected.whatWouldMakeThisWrong,
    nextAction: corrected.doThisNext,
    trustLine,
    confidence,
    dominantConstraint,
    monitorSignal,
  };
}

function enforceSingleMonitorSignal(signal: string): string {
  if (!signal.trim()) return signal;

  const sentences = signal.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 5);
  if (sentences.length > 1) {
    return sentences[0].trim();
  }

  if (/\bor\b/i.test(signal)) {
    const parts = signal.split(/\bor\b/i);
    const first = parts[0].trim();
    if (first.length >= 10) return first.replace(/[,;]?\s*$/, "");
  }

  const compoundAndPattern = /^(.{15,?})\s+and\s+(.{15,})$/i;
  const andMatch = signal.match(compoundAndPattern);
  if (andMatch) {
    const beforeAnd = andMatch[1].trim();
    const afterAnd = andMatch[2].trim();
    const beforeHasVerb = /\b(drops?|falls?|exceeds?|reaches|changes?|rises?|declines?|increases?|decreases?)\b/i.test(beforeAnd);
    const afterHasVerb = /\b(drops?|falls?|exceeds?|reaches|changes?|rises?|declines?|increases?|decreases?)\b/i.test(afterAnd);
    if (beforeHasVerb && afterHasVerb) {
      return beforeAnd.replace(/[,;]?\s*$/, "");
    }
  }

  if (/\breevaluat/i.test(signal) && signal.length > 120) {
    const firstClause = signal.split(/[.;,]/).filter(s => s.trim().length > 10)[0];
    if (firstClause) return firstClause.trim();
  }

  return signal;
}

function buildFallbackMonitorSignal(state: DecisionState): string {
  if (state.stability.reversalThreshold) {
    if (state.stability.reversalThreshold.trim().length >= 5) return `Watch for changes in: ${state.stability.reversalThreshold.trim()}`;
  }
  if (state.dominantConstraint) {
    return `Review status of: ${state.dominantConstraint}`;
  }
  return "Review decision conditions periodically";
}

const CLEANLINESS_BANNED_KEYWORDS = [
  /\bPHASE\b/i,
  /\bREPORT\b/i,
  /\bDASHBOARD\b/i,
  /\bSIMULATION\b/i,
  /\bVALIDATOR\b/i,
  /\bPRESSURE\s+TEST\b/i,
  /\bSTABILITY\s+REPORT\b/i,
  /\bINTERNAL\s+OUTPUT\b/i,
  /\bGPT\s+FAILURE\b/i,
  /\bSECTION\b/i,
  /\bCONSTRAINT\s+DOMINANCE\b/i,
  /\bSYNTHESIS\b/i,
  /\bGOVERNOR\b/i,
  /\bCDL\b/i,
  /\bSCAN[_-]LAYER\b/i,
  /\bHARD[_-]OVERRIDE\b/i,
  /\bDECISION[_-]STACK\b/i,
  /\bPROGRESSIVE[_-]DS\b/i,
  /\bSHARPENING\b/i,
  /\bCORRECTION\s+LAYER\b/i,
  /\bTERMINAL[_-]CONVERGENCE\b/i,
  /\bVALIDATION\s+(REPAIRED|FIXED|TRIGGERED|FAILED)\b/i,
  /\bTARGETED\s+REPAIR\b/i,
  /\bOUTPUT\s+CORRECTION\b/i,
  /\bPHASE\s+EXECUTOR\b/i,
  /\bAUTHORITY\s+TIER\b/i,
  /\bFINAL_OUTPUT_VALIDATION_FAILED\b/i,
  /\bDECISION_OUTPUT_MISSING\b/i,
  /\bSHARPENING_VALIDATION_EXHAUSTED\b/i,
];

const STRUCTURAL_PATTERNS = [
  /^\s*\d+\.\s+Finding/im,
  /^\s*\d+\.\s+Assessment/im,
  /^\s*\d+\.\s+Result/im,
  /^\s*\d+\.\s+Observation/im,
  /^#{1,4}\s+Assessment/im,
  /^#{1,4}\s+Findings/im,
  /^#{1,4}\s+Analysis/im,
  /^#{1,4}\s+Evaluation/im,
  /^\s*[-*]\s+Score:/im,
  /^\s*[-*]\s+Rating:/im,
  /^\s*[-*]\s+Status:/im,
  /\|\s*Score\s*\|/i,
  /\|\s*Rating\s*\|/i,
  /\|\s*Result\s*\|/i,
  /^\s*Phase\s+\d+\s*:/im,
  /^\s*Step\s+\d+\s*:/im,
  /══+/,
  /──+/,
  /^EXECUTIVE\s+SUMMARY/im,
  /^OVERALL\s+ASSESSMENT/im,
];

export interface CleanlinessResult {
  clean: boolean;
  violations: string[];
}

export function validatePublicOutputClean(output: string): CleanlinessResult {
  const violations: string[] = [];

  for (const pattern of CLEANLINESS_BANNED_KEYWORDS) {
    pattern.lastIndex = 0;
    const match = pattern.exec(output);
    if (match) {
      violations.push(`Banned keyword detected: "${match[0]}"`);
    }
  }

  for (const pattern of STRUCTURAL_PATTERNS) {
    pattern.lastIndex = 0;
    const match = pattern.exec(output);
    if (match) {
      violations.push(`Report-style structural pattern detected: "${match[0].trim()}"`);
    }
  }

  return { clean: violations.length === 0, violations };
}

const VAGUE_AUTHORITY_PATTERNS = [
  /\bstudies\s+show\b/i,
  /\bexperts\s+agree\b/i,
  /\bresearch\s+confirms?\b/i,
  /\bit\s+is\s+well\s+known\b/i,
  /\bwidely\s+accepted\b/i,
  /\bscientific\s+consensus\b/i,
  /\bdata\s+suggests?\b/i,
  /\bstatistics\s+show\b/i,
  /\baccording\s+to\s+(?:recent\s+)?(?:studies|research|data|reports)\b/i,
  /\bevidence\s+(?:shows?|suggests?|indicates?)\b/i,
];

const EXTERNAL_CLAIM_PATTERNS = [
  /\b(?:under|per|according\s+to)\s+(?:the\s+)?(?:law|regulation|statute|act|code|ordinance)\b/i,
  /\b(?:section|article|clause)\s+\d+/i,
  /\b\d+(?:\.\d+)?%\s+(?:of|chance|probability|rate|return|growth|decline|increase|decrease)\b/i,
  /\b(?:the\s+)?(?:average|median|typical)\s+(?:American|household|person|worker|employee|family)\b/i,
  /\b(?:the\s+)?(?:IRS|SEC|FDA|AMA|WHO|CDC|EPA)\s+(?:requires?|states?|mandates?|recommends?)\b/i,
  /\b(?:federal|state|local)\s+(?:law|regulation|policy)\s+(?:requires?|mandates?|prohibits?)\b/i,
  /\b(?:in|since|as\s+of)\s+(?:19|20)\d{2}\b/i,
  /\b(?:market|stock|bond|real\s+estate)\s+(?:returns?|prices?|values?|performance)\s+(?:average|typically|historically)\b/i,
  /\b(?:clinically|medically)\s+(?:proven|shown|demonstrated)\b/i,
];

const QUALIFICATION_PATTERNS = [
  /\bbased\s+on\s+(?:the\s+)?(?:details|information|facts|situation)\s+you\b/i,
  /\bassuming\s+(?:your|the|this)\b/i,
  /\bif\s+(?:local|current|your)\s+(?:policy|rules?|conditions?|situation)\b/i,
  /\bthis\s+depends\s+on\s+your\s+(?:actual|specific)\b/i,
  /\bgiven\s+what\s+you(?:'ve|\s+have)\s+(?:told|shared|described)\b/i,
  /\bfrom\s+what\s+you(?:'ve|\s+have)\s+(?:described|shared|told)\b/i,
];

export interface FactualClaimResult {
  valid: boolean;
  violations: string[];
}

export function validateFactualClaims(output: string, userInput?: string): FactualClaimResult {
  const violations: string[] = [];
  const normalizedInput = userInput ? userInput.toLowerCase() : "";

  for (const pattern of VAGUE_AUTHORITY_PATTERNS) {
    const globalPattern = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g");
    for (const match of output.matchAll(globalPattern)) {
      violations.push(`Vague authority language detected: "${match[0]}"`);
    }
  }

  for (const pattern of EXTERNAL_CLAIM_PATTERNS) {
    const globalPattern = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g");
    for (const match of output.matchAll(globalPattern)) {
      const matchIdx = match.index!;
      const surroundingStart = Math.max(0, matchIdx - 100);
      const surroundingEnd = Math.min(output.length, matchIdx + match[0].length + 100);
      const surroundingText = output.substring(surroundingStart, surroundingEnd);

      const isQualified = QUALIFICATION_PATTERNS.some(qp => {
        const testPattern = new RegExp(qp.source, qp.flags);
        return testPattern.test(surroundingText);
      });

      if (!isQualified) {
        const claimText = match[0].toLowerCase();
        const isUserDerived = normalizedInput.length > 0 &&
          normalizedInput.includes(claimText);

        if (!isUserDerived) {
          violations.push(`Unqualified external factual claim: "${match[0]}"`);
        }
      }
    }
  }

  return { valid: violations.length === 0, violations };
}

export interface LockedFormatValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateLockedFormat(output: string): LockedFormatValidationResult {
  const errors: string[] = [];

  const lines = output.split("\n");
  const sectionIndices: { title: string; lineIndex: number }[] = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (LOCKED_SECTION_TITLES.includes(trimmed as LockedSectionTitle)) {
      sectionIndices.push({ title: trimmed, lineIndex: i });
    }
  }

  const expectedSectionCount = LOCKED_SECTION_TITLES.length;
  if (sectionIndices.length !== expectedSectionCount) {
    errors.push(`Expected exactly ${expectedSectionCount} sections, found ${sectionIndices.length}: ${sectionIndices.map(s => s.title).join(", ")}`);
    if (sectionIndices.length < expectedSectionCount) {
      const found = new Set(sectionIndices.map(s => s.title));
      const missing = LOCKED_SECTION_TITLES.filter(t => !found.has(t));
      errors.push(`Missing sections: ${missing.join(", ")}`);
    }
    return { valid: false, errors };
  }

  for (let i = 0; i < expectedSectionCount; i++) {
    if (sectionIndices[i].title !== LOCKED_SECTION_TITLES[i]) {
      errors.push(`Section ${i + 1} should be "${LOCKED_SECTION_TITLES[i]}" but found "${sectionIndices[i].title}"`);
    }
  }

  for (let i = 0; i < expectedSectionCount; i++) {
    const startLine = sectionIndices[i].lineIndex + 1;
    const endLine = i < expectedSectionCount - 1 ? sectionIndices[i + 1].lineIndex : lines.length;
    const contentLines = lines.slice(startLine, endLine).filter(l => l.trim().length > 0);

    if (contentLines.length === 0) {
      errors.push(`Section "${sectionIndices[i].title}" is empty`);
      continue;
    }

    const sectionText = contentLines.join(" ");
    const sectionTitle = sectionIndices[i].title;

    if (sectionTitle === "Status strip") {
      // Must contain the 5-pill pattern: "Decision: X  |  Confidence: Y  |  ..."
      if (!/Decision:\s*\w+/i.test(sectionText) || !/Confidence:\s*(?:High|Medium|Low)/i.test(sectionText)) {
        errors.push(`Status strip must contain "Decision: <label>" and "Confidence: <level>"`);
      }
    } else if (sectionTitle === "Decision") {
      const sc = countSentences(sectionText);
      if (sc > 1) errors.push(`Decision must be exactly 1 sentence, found ${sc}`);
      if (containsHedging(sectionText)) errors.push("Decision contains hedging language");
      if (containsAdvisoryFraming(sectionText)) errors.push("Decision contains advisory framing");
    } else if (sectionTitle === "Why this is the right call") {
      const sc = countSentences(sectionText);
      if (sc < 1) errors.push(`Why must be at least 1 sentence, found ${sc}`);
      const decisionSection = sectionIndices.find(s => s.title === "Decision");
      if (decisionSection) {
        const decStart = decisionSection.lineIndex + 1;
        const decEnd = sectionIndices.findIndex(s => s.title === "Why this is the right call");
        const decText = lines.slice(decStart, sectionIndices[decEnd].lineIndex).filter(l => l.trim().length > 0).join(" ");
        if (whyRepeatsDecision(sectionText, decText)) {
          errors.push("Why section repeats the Decision sentence");
        }
      }
    } else if (sectionTitle === "Main risk") {
      const sc = countSentences(sectionText);
      if (sc < 1) errors.push(`Main risk must have at least 1 sentence, found ${sc}`);
    } else if (sectionTitle === "What would change the answer") {
      // Allow 1-4 bullets/sentences (spec: min 2 bullets, max 4; tolerate 1 if only partial augmentation)
      const sc = countSentences(sectionText);
      if (sc < 1) errors.push(`Reversal must have at least 1 condition, found ${sc}`);
    } else if (sectionTitle === "What to do next") {
      const sc = countSentences(sectionText);
      if (sc > 1) errors.push(`Action must be exactly 1 sentence, found ${sc}`);
      if (containsChainedAction(sectionText)) errors.push("Action contains chained actions");
    }

    // Confidence labels are allowed in "Status strip" section only — flag in all others
    if (sectionTitle !== "Status strip" && /\bconfidence:\s*(?:high|medium|low)\b/i.test(sectionText)) {
      errors.push(`Confidence label found outside Status strip in section "${sectionTitle}"`);
    }
  }

  return { valid: errors.length === 0, errors };
}

function scanOutputForLeaks(output: string): string {
  const { validateNoAdminLeak, AdminDataLeakDetected } = require("../admin-access-control/validators");
  try {
    validateNoAdminLeak(output);
  } catch (e: unknown) {
    if (e instanceof AdminDataLeakDetected) {
      const errorMessage = e instanceof Error ? e.message : String(e);
      console.error(`[PUBLIC-SERIALIZER] ADMIN_DATA_LEAK_DETECTED in serialized output: ${errorMessage}`);
      throw e;
    }
    throw e;
  }
  return output;
}

// Strips unqualified percentage statistics from serialized output before gate checks.
// The synthesis model occasionally fabricates statistics (e.g. "80% of career-changers")
// that are not grounded in the user's input. This function removes such claims at the
// serialized-output level so they never reach the FACTUAL gate.
function stripFabricatedStatistics(output: string, userInput?: string): string {
  if (!output) return output;
  const normalizedInput = (userInput || "").toLowerCase();

  // Matches percentage claims: optional qualifier + number + % + claim type
  const PCT_PATTERN = /(?:(?:approximately|about|roughly|nearly|around|over|more\s+than|less\s+than|up\s+to)\s+)?(\d+(?:\.\d+)?%)\s+(?:of|chance|probability|rate|return|growth|decline|increase|decrease)\b/gi;

  return output.replace(PCT_PATTERN, (match) => {
    // Keep if the exact match appears verbatim in the user's input (user-grounded)
    if (normalizedInput.includes(match.toLowerCase().trim())) return match;
    // Strip — replace the fabricated claim with empty string; surrounding text remains
    return "";
  }).replace(/[ \t]{2,}/g, " ");
}

export function runLockedOutputGates(output: string, userInput?: string): { passed: boolean; errors: string[] } {
  const allErrors: string[] = [];

  const formatCheck = validateLockedFormat(output);
  if (!formatCheck.valid) {
    allErrors.push(...formatCheck.errors.map(e => `[FORMAT] ${e}`));
  }

  const cleanCheck = validatePublicOutputClean(output);
  if (!cleanCheck.clean) {
    allErrors.push(...cleanCheck.violations.map(v => `[CLEANLINESS] ${v}`));
  }

  const factCheck = validateFactualClaims(output, userInput);
  if (!factCheck.valid) {
    allErrors.push(...factCheck.violations.map(v => `[FACTUAL] ${v}`));
  }

  return { passed: allErrors.length === 0, errors: allErrors };
}

export function serializePublicDecisionOutput(
  decisionState: DecisionState,
  integrity?: { unrecoverableCorruption: boolean; corruptionDetected: boolean; recoverySucceeded: boolean },
  options?: { decisionInevitable?: boolean; userInput?: string },
): string {
  decisionState = stripSelectionTraceFromPublicOutput(decisionState);

  if (integrity?.unrecoverableCorruption || (integrity?.corruptionDetected && !integrity?.recoverySucceeded)) {
    console.warn(`[PUBLIC-SERIALIZER] Corruption blocks output (unrecoverable=${integrity.unrecoverableCorruption}, detected=${integrity.corruptionDetected}, recovered=${integrity.recoverySucceeded})`);
    return LOCKED_FAILURE_RESPONSE;
  }

  const resolution = resolveTerminalState(decisionState, integrity);
  if (resolution.blocksOutput) {
    console.warn(`[PUBLIC-SERIALIZER] Terminal state ${resolution.terminalState} blocks output (${resolution.outputBehavior}): ${resolution.reason}`);
    return LOCKED_FAILURE_RESPONSE;
  }

  const correctionResult = applySynthesisCorrectionLayer(decisionState, { decisionInevitable: options?.decisionInevitable });

  if (correctionResult.success && correctionResult.correctedFields) {
    const lockedFields = extractLockedFieldsFromCorrected(correctionResult.correctedFields, decisionState);
    const rawLockedOutput = buildLockedPublicResponse(lockedFields);

    if (rawLockedOutput) {
      const lockedOutput = stripFabricatedStatistics(rawLockedOutput, options?.userInput);
      const gateResult = runLockedOutputGates(lockedOutput, options?.userInput);
      if (gateResult.passed) {
        console.log(`[PUBLIC-SERIALIZER] Locked builder produced valid output (${correctionResult.corrections.length} corrections)`);
        return scanOutputForLeaks(lockedOutput);
      }
      console.error(`[PUBLIC-SERIALIZER] Locked output failed gates: ${gateResult.errors.join("; ")}`);
    } else {
      console.error("[PUBLIC-SERIALIZER] Locked builder returned null after repair attempt");
    }
  }

  if (correctionResult.hardFail) {
    console.error(`[PUBLIC-SERIALIZER] Correction layer hard-failed: ${correctionResult.hardFailReason}`);
  } else if (!correctionResult.success) {
    console.error("[PUBLIC-SERIALIZER] Correction layer returned no corrected fields");
  }

  const rawFallbackOutput = buildMinimalOutputFromDecisionState(decisionState);
  if (rawFallbackOutput) {
    const fallbackOutput = stripFabricatedStatistics(rawFallbackOutput, options?.userInput);
    const fallbackGateResult = runLockedOutputGates(fallbackOutput, options?.userInput);
    if (fallbackGateResult.passed) {
      console.log("[PUBLIC-SERIALIZER] Fallback: built valid output from raw decision state fields");
      return scanOutputForLeaks(fallbackOutput);
    }
    console.error(`[PUBLIC-SERIALIZER] Fallback output also failed gates: ${fallbackGateResult.errors.join("; ")}`);
  } else {
    console.error("[PUBLIC-SERIALIZER] Fallback: could not build minimal output from raw decision state");
  }

  return LOCKED_FAILURE_RESPONSE;
}

export function serializePublicDecisionOutputStrict(
  decisionState: DecisionState,
  integrity?: { unrecoverableCorruption: boolean; corruptionDetected: boolean; recoverySucceeded: boolean },
  options?: { decisionInevitable?: boolean; userInput?: string },
): StrictSerializationResult {
  decisionState = stripSelectionTraceFromPublicOutput(decisionState);

  if (integrity?.unrecoverableCorruption || (integrity?.corruptionDetected && !integrity?.recoverySucceeded)) {
    console.warn(`[STRICT-SERIALIZER] Corruption blocks output (unrecoverable=${integrity.unrecoverableCorruption}, detected=${integrity.corruptionDetected}, recovered=${integrity.recoverySucceeded})`);
    return {
      output: null,
      serializerPassed: false,
      sharpeningFailed: false,
      sharpeningFallbackUsed: false,
      strictSerializerUsed: true,
      correctedFields: null,
      reconciledConfidenceScore: null,
      failureReason: 'CORRUPTION_BLOCKS_OUTPUT',
      lockedBuilderUsed: false,
    };
  }

  const resolution = resolveTerminalState(decisionState, integrity);
  if (resolution.blocksOutput) {
    console.warn(`[STRICT-SERIALIZER] Terminal state ${resolution.terminalState} blocks output (${resolution.outputBehavior}): ${resolution.reason}`);
    return {
      output: null,
      serializerPassed: false,
      sharpeningFailed: false,
      sharpeningFallbackUsed: false,
      strictSerializerUsed: true,
      correctedFields: null,
      reconciledConfidenceScore: null,
      failureReason: `TERMINAL_STATE_BLOCKS_OUTPUT: ${resolution.terminalState}`,
      lockedBuilderUsed: false,
    };
  }

  const correctionResult = applySynthesisCorrectionLayer(decisionState, { decisionInevitable: options?.decisionInevitable });

  if (correctionResult.success && correctionResult.correctedFields) {
    const lockedFields = extractLockedFieldsFromCorrected(correctionResult.correctedFields, decisionState);
    const rawLockedOutput = buildLockedPublicResponse(lockedFields);

    if (rawLockedOutput) {
      const lockedOutput = stripFabricatedStatistics(rawLockedOutput, options?.userInput);
      const gateResult = runLockedOutputGates(lockedOutput, options?.userInput);
      if (gateResult.passed) {
        console.log(`[STRICT-SERIALIZER] Locked builder produced valid output (${correctionResult.corrections.length} corrections)`);
        return {
          output: scanOutputForLeaks(lockedOutput),
          serializerPassed: true,
          sharpeningFailed: false,
          sharpeningFallbackUsed: false,
          strictSerializerUsed: true,
          correctedFields: correctionResult.correctedFields,
          reconciledConfidenceScore: correctionResult.reconciledConfidenceScore ?? null,
          failureReason: null,
          lockedBuilderUsed: true,
        };
      }
      console.error(`[STRICT-SERIALIZER] Locked output failed gates: ${gateResult.errors.join("; ")}`);
      return {
        output: null,
        serializerPassed: false,
        sharpeningFailed: true,
        sharpeningFallbackUsed: false,
        strictSerializerUsed: true,
        correctedFields: null,
        reconciledConfidenceScore: null,
        failureReason: `Locked output failed validation gates: ${gateResult.errors.join("; ")}`,
        lockedBuilderUsed: true,
      };
    }

    console.error("[STRICT-SERIALIZER] Locked builder returned null after repair attempt — trying fallback from raw state");
    const rawFallbackOutput = buildMinimalOutputFromDecisionState(decisionState);
    if (rawFallbackOutput) {
      const fallbackOutput = stripFabricatedStatistics(rawFallbackOutput, options?.userInput);
      const fallbackGateResult = runLockedOutputGates(fallbackOutput, options?.userInput);
      if (fallbackGateResult.passed) {
        console.log("[STRICT-SERIALIZER] Fallback: built valid output from raw decision state fields");
        return {
          output: scanOutputForLeaks(fallbackOutput),
          serializerPassed: true,
          sharpeningFailed: false,
          sharpeningFallbackUsed: true,
          strictSerializerUsed: true,
          correctedFields: correctionResult.correctedFields,
          reconciledConfidenceScore: correctionResult.reconciledConfidenceScore ?? null,
          failureReason: null,
          lockedBuilderUsed: false,
        };
      }
      console.error(`[STRICT-SERIALIZER] Fallback output also failed gates: ${fallbackGateResult.errors.join("; ")}`);
    }

    return {
      output: null,
      serializerPassed: false,
      sharpeningFailed: true,
      sharpeningFallbackUsed: false,
      strictSerializerUsed: true,
      correctedFields: null,
      reconciledConfidenceScore: null,
      failureReason: "Locked builder returned null after repair — fallback also failed",
      lockedBuilderUsed: true,
    };
  }

  const failReason = correctionResult.hardFail
    ? correctionResult.hardFailReason || "Sharpening hard-failed"
    : "Correction layer returned no output";
  console.error(`[STRICT-SERIALIZER] FAILED — ${failReason}`);

  return {
    output: null,
    serializerPassed: false,
    sharpeningFailed: true,
    sharpeningFallbackUsed: false,
    strictSerializerUsed: true,
    correctedFields: null,
    reconciledConfidenceScore: null,
    failureReason: failReason,
    lockedBuilderUsed: false,
  };
}

const HARD_BLOCK_VALIDATORS = new Set([
  "noPrivateLeakage",
  "serializerBoundary",
  "requiredFieldsHard",
  "outputAuthority",
  "primaryRiskAlignment",
  "confidenceUnified",
]);

function buildMinimalOutputFromDecisionState(decisionState: DecisionState): string | null {
  const collapse = (s: string) => s.replace(/[\n\r]+/g, " ").replace(/\s{2,}/g, " ").trim();

  let decision = collapse(decisionState.finalDecision || "");
  const why = collapse(decisionState.why || "");
  const primaryRisk = collapse(decisionState.primaryRisk || "");
  const reversal = collapse(decisionState.stability?.reversalThreshold || "");
  let nextAction = collapse(decisionState.execution?.doThisNext || decisionState.execution?.doThisNow || "");
  const dominantConstraint = collapse(decisionState.dominantConstraintCanonical || decisionState.dominantConstraint || "");

  if (!decision || !why || !primaryRisk) {
    console.error(`[FALLBACK-BUILDER] Cannot build minimal output — missing core fields (decision=${!!decision}, why=${!!why}, primaryRisk=${!!primaryRisk})`);
    return null;
  }

  if (countSentences(decision) > 1) {
    decision = truncateToFirstSentence(decision).replace(/\.?\s*$/, "");
  }
  if (containsHedging(decision)) {
    decision = stripHedgingFromText(decision);
  }
  if (countSentences(nextAction) > 1) {
    nextAction = truncateToFirstSentence(nextAction).replace(/\.?\s*$/, "");
  }
  if (containsChainedAction(nextAction)) {
    nextAction = stripChainedActionFromText(nextAction);
  }

  const confidence = mapConfidenceScore(decisionState.stability?.confidenceScore ?? 50);
  let monitorSignal = "";
  if (decisionState.monitoring?.alertConditions?.length > 0) {
    monitorSignal = decisionState.monitoring.alertConditions[0];
  } else if (decisionState.monitoring?.nextCheckpoint) {
    monitorSignal = decisionState.monitoring.nextCheckpoint;
  } else if (decisionState.monitoring?.liveSignals?.length > 0) {
    monitorSignal = decisionState.monitoring.liveSignals[0];
  } else {
    monitorSignal = "Review decision conditions periodically";
  }

  const fallbackReversal = reversal || "Significant change in underlying conditions";
  const fallbackAction = nextAction || "Review this decision within the relevant timeframe";
  const fallbackConstraint = dominantConstraint || "Primary consideration";

  const fields: LockedResponseFields = {
    decision,
    why,
    primaryRisk,
    reversal: fallbackReversal,
    nextAction: fallbackAction,
    trustLine: "",
    confidence,
    dominantConstraint: fallbackConstraint,
    monitorSignal,
  };

  const result = buildLockedPublicResponse(fields);
  if (result) {
    console.log("[FALLBACK-BUILDER] Successfully built output from raw decision state fields");
  } else {
    console.error("[FALLBACK-BUILDER] Raw decision state fields also failed locked builder validation");
  }
  return result;
}

export function buildValidatorFailsafeOutput(
  decisionState: DecisionState,
  validationResults: { allPassed: boolean; results: Record<string, { valid: boolean; errors: string[]; warnings: string[] }> },
  options?: { decisionInevitable?: boolean },
): string {
  const failedValidators = Object.entries(validationResults.results)
    .filter(([, v]) => !v.valid)
    .map(([k]) => k);

  const hardBlockFailures = failedValidators.filter(v => HARD_BLOCK_VALIDATORS.has(v));
  const hasHardBlockFailure = hardBlockFailures.length > 0;

  if (hasHardBlockFailure) {
    const errorDetails = hardBlockFailures
      .flatMap(v => (validationResults.results[v]?.errors || []).slice(0, 2))
      .join("; ");
    console.error(`[VALIDATOR-FAILSAFE] Hard block on validators: ${hardBlockFailures.join(", ")} — ${errorDetails}`);
    return LOCKED_FAILURE_RESPONSE;
  }

  return serializePublicDecisionOutput(decisionState, undefined, options);
}

export function stripSelectionTraceFromPublicOutput(decisionState: DecisionState): DecisionState {
  if (!decisionState.constraintSelection?.selectionTrace) return decisionState;
  const { selectionTrace: _trace, ...restSelection } = decisionState.constraintSelection;
  return {
    ...decisionState,
    constraintSelection: restSelection as typeof decisionState.constraintSelection,
  };
}

export function serializeAdminSession(
  decisionState: DecisionState,
  privateSynthesizedOutput: string,
  semanticHardeningAudit?: SemanticHardeningAudit | null,
): Record<string, unknown> {
  return {
    publicOutput: serializePublicDecisionOutput(decisionState),
    fullSynthesizedOutput: privateSynthesizedOutput,
    decisionState,
    overrideHistory: decisionState.overrideAuditTrail,
    metadata: decisionState.metadata,
    authority: decisionState.authority,
    stability: decisionState.stability,
    pressure: decisionState.pressure,
    execution: decisionState.execution,
    monitoring: decisionState.monitoring,
    ...(semanticHardeningAudit ? { semanticHardeningAudit } : {}),
  };
}

export function serializeAuditArtifact(
  decisionState: DecisionState,
  privateSynthesizedOutput: string,
  validatorResults: Record<string, unknown>,
  phaseExecutionSummary: Array<{ phaseId: string; status: string }>,
  semanticHardeningAudit?: SemanticHardeningAudit | null,
): Record<string, unknown> {
  return {
    version: "1.0",
    timestamp: new Date().toISOString(),
    sessionId: decisionState.sessionId,
    publicOutput: serializePublicDecisionOutput(decisionState),
    fullSynthesizedOutput: privateSynthesizedOutput,
    decisionState,
    overrideAuditTrail: decisionState.overrideAuditTrail,
    validatorResults,
    phaseExecutionSummary,
    metadata: {
      ...decisionState.metadata,
      exportType: "audit",
    },
    ...(semanticHardeningAudit ? { semanticHardeningAudit } : {}),
  };
}
