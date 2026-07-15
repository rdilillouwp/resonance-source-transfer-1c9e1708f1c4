/**
 * Task #2368 — PAR Prompt Obligation Model: Advisory Obligation Validator
 *
 * Validates a synthesis output against the obligations extracted by
 * prompt-obligation-extractor.ts. Produces specific repair instructions when
 * critical obligations are unsatisfied, replacing generic "be more specific"
 * prompts with targeted guidance in the expansion pass.
 */

import type { AdvisoryPromptObligations, AdvisoryReasoningOperation } from "./prompt-obligation-extractor";
import type { QuantitativeGroundingArtifact } from "../types";
import type { PromptQuestionCoverage } from "@shared/synthesis-failure";

// ─── Constants ─────────────────────────────────────────────────────────────────

// Causal connectors — a fact is "materially used" when it appears within ~150 chars
// of one of these, OR appears in arithmetic context.
const CAUSAL_CONNECTORS: string[] = [
  "because",
  "therefore",
  "which means",
  "which suggests",
  "which implies",
  "so that",
  "thus ",
  "hence",
  "as a result",
  "this increases",
  "this reduces",
  "this changes",
  "the risk is",
  "given that",
  "this means",
  "that means",
  "which leaves",
  "which gives",
  " per month",
  "monthly",
  "annually",
  "remaining",
  "runway",
  "burn rate",
];

// Generic substitution phrases — signals that the output is not situation-specific
const GENERIC_SUBSTITUTION_PHRASES: string[] = [
  "forgiveness is for you",
  "set healthy boundaries",
  "trust takes time",
  "communicate openly",
  "only you can decide",
  "emotional readiness",
  "everyone's journey",
  "everyone grieves",
  "there is no right answer",
  "there's no right answer",
  "at the end of the day",
  "depends on your risk tolerance",
  "everyone is different",
  "self-compassion is key",
];

// Arithmetic presence — output contains a numeric computation
const ARITHMETIC_RX = /\$[\d,]+\s*[-+]\s*[\d,]+|\b\d+\s*(?:months?|years?)\s*(?:of|at|×|times?|\*)\b|\bat\s+\$[\d,]+\b.*\bremain|\brunway\s+of\b|\d+\s*÷\s*\d+|\bper\s+month.*\$\d+|\$\d+.*\bper\s+month/i;

// ─── Public interface ──────────────────────────────────────────────────────────

export interface AdvisoryObligationValidation {
  pass: boolean;
  missingCriticalFacts: string[];
  missingReasoningOperations: AdvisoryReasoningOperation[];
  missingDistinctions: string[];
  missingCalculations: string[];
  genericSubstitutionDetected: boolean;
  repairInstructions: string[];
}

// ─── Internal helpers ──────────────────────────────────────────────────────────

/**
 * Check whether a material fact is "materially used" in the output.
 * A fact is materially used when:
 *   (a) it appears in the output text, AND
 *   (b) it appears within ~150 characters of a causal connector OR is used in arithmetic.
 */
function isMateriallyUsed(factText: string, output: string): boolean {
  const lower = output.toLowerCase();
  const factLower = factText.toLowerCase();

  // Try direct text match first
  let factIdx = lower.indexOf(factLower);

  // If not found, try matching just the numeric portion (handles $180k vs "180,000")
  if (factIdx === -1) {
    const numericPart = factText.replace(/[^0-9]/g, "");
    if (numericPart.length > 2) {
      factIdx = lower.indexOf(numericPart);
    }
  }

  if (factIdx === -1) return false; // Fact not present at all

  // Extract surrounding context (±150 chars)
  const start = Math.max(0, factIdx - 150);
  const end = Math.min(lower.length, factIdx + factLower.length + 150);
  const context = lower.slice(start, end);

  // Check for causal connector in surrounding context
  for (const connector of CAUSAL_CONNECTORS) {
    if (context.includes(connector.toLowerCase())) return true;
  }

  // Arithmetic anywhere in the output is sufficient (the fact is being computed)
  if (ARITHMETIC_RX.test(output)) return true;

  return false;
}

/**
 * Check whether a required distinction is present in the output.
 *
 * Handles two distinction formats:
 *
 * 1. Binary "Distinguish X from Y" — requires BOTH X AND Y to appear in the
 *    output. An output that names only one side has not addressed the dilemma.
 *
 * 2. Enumerated "Distinguish between: (a) X, (b) Y, (c) Z, (d) W" — requires
 *    at least 75% of the labelled concept terms to appear in the output.
 *    This threshold (e.g. 3-of-4) allows the output to elide one subordinate
 *    term while still demonstrating genuine coverage of the multi-part decision.
 *
 * For single-term distinctions the original half-threshold is preserved so the
 * function degrades gracefully. The leading instruction verb is stripped before
 * term extraction so it is never treated as a concept noun.
 */
function isDistinctionPresent(distinction: string, outputLower: string): boolean {
  // Normalize the candidate output before any substring check:
  //   • Collapse whitespace (newlines, tabs, multiple spaces → single space)
  //     so line-wrapped phrases like "accountability\ndemonstrated" still match.
  //   • Remove hyphens/dashes so "short-term" in the output matches a term
  //     like "shortterm" derived from "short-term disruption" in the distinction.
  const normalized = outputLower
    .replace(/[-\u2013\u2014]/g, "")
    .replace(/\s+/g, " ");

  // Shared term normalizer — applied consistently to both extracted terms and
  // the normalized output, ensuring the same transformations are in effect.
  const normalizeTerm = (s: string): string =>
    s.replace(/[-\u2013\u2014]/g, "").replace(/[^a-z0-9\s]/gi, "").trim();

  // Extract terms before the "—" (the concept label portion)
  const conceptPortion = distinction.split("—")[0].trim();

  // Handle enumerated format: "between: (a) term one, (b) term two, ..."
  const enumeratedMatches = [...conceptPortion.matchAll(/\([a-d]\)\s+([^,()\n]+)/gi)];
  if (enumeratedMatches.length >= 2) {
    const terms = enumeratedMatches
      .map(m => normalizeTerm(m[1]))
      .filter(t => t.length > 3);
    if (terms.length >= 2) {
      const hits = terms.filter(t => normalized.includes(t.toLowerCase())).length;
      // Require ≥75% of enumerated terms — output may elide one subordinate
      // term while still genuinely covering the multi-part decision.
      return hits >= Math.ceil(terms.length * 0.75);
    }
  }

  // Strip leading instruction verb (e.g. "Distinguish ", "Identify ") so it
  // is not treated as a concept term during the substring match below.
  const stripped = conceptPortion.replace(/^[A-Z][a-z]+\s+/u, "");
  // Split on separators to get individual concept terms
  const terms = stripped
    .split(/\b(?:vs\.?|versus|from|and|between|or)\b/)
    .map(normalizeTerm)
    .filter(t => t.length > 3);

  if (terms.length === 0) return true; // No parseable terms → assume present

  const hits = terms.filter(t => normalized.includes(t.toLowerCase())).length;
  // For 2+ concept terms every side must appear — a candidate that names only
  // one concept of a multi-part distinction has not addressed it. For a single
  // term the original half-threshold is used.
  const threshold = terms.length >= 2 ? terms.length : Math.ceil(terms.length / 2);
  return hits >= threshold;
}

// ─── Main validator ────────────────────────────────────────────────────────────

/**
 * Validate a synthesis output against the prompt's extracted obligations.
 *
 * Returns `pass: true` when all critical obligations are satisfied.
 * Returns `pass: false` with targeted `repairInstructions` when they are not,
 * so the expansion pass can feed specific instructions instead of generic prompts.
 */
export function validateAdvisoryObligations(
  output: string,
  obligations: AdvisoryPromptObligations,
): AdvisoryObligationValidation {
  const missingCriticalFacts: string[] = [];
  const missingReasoningOperations: AdvisoryReasoningOperation[] = [];
  const missingDistinctions: string[] = [];
  const missingCalculations: string[] = [];
  const repairInstructions: string[] = [];

  const outputLower = output.toLowerCase();

  // 1. Critical material facts — must be materially used (not just mentioned)
  const criticalFacts = obligations.materialFacts.filter(f => f.critical);
  for (const fact of criticalFacts) {
    if (!isMateriallyUsed(fact.text, output)) {
      missingCriticalFacts.push(fact.text);
    }
  }

  // 2. Required calculations — check for arithmetic presence
  if (obligations.requiredCalculations.length > 0 && !ARITHMETIC_RX.test(output)) {
    missingCalculations.push(...obligations.requiredCalculations);
  }

  // 3. Required distinctions
  for (const distinction of obligations.requiredDistinctions) {
    if (!isDistinctionPresent(distinction, outputLower)) {
      missingDistinctions.push(distinction);
    }
  }

  // 4. Required reasoning operations — soft proxy check
  if (
    obligations.reasoningOperations.includes("calculation") &&
    missingCalculations.length > 0
  ) {
    missingReasoningOperations.push("calculation");
  }
  if (obligations.reasoningOperations.includes("relationship_state_analysis")) {
    const hasRelStateTerms =
      /\b(trust|forgiv|accountab|friendship|reconcil|restored|access|apolog)\b/i.test(output);
    if (!hasRelStateTerms) missingReasoningOperations.push("relationship_state_analysis");
  }

  // 5. Generic substitution detection (>2 matches = likely generic output)
  const genericCount = GENERIC_SUBSTITUTION_PHRASES.filter(phrase =>
    outputLower.includes(phrase.toLowerCase()),
  ).length;
  const genericSubstitutionDetected = genericCount > 2;

  // 6. Build specific repair instructions
  if (missingCriticalFacts.length > 0) {
    repairInstructions.push(
      `MISSING MATERIAL USE: The following facts were provided but not materially used (they must appear with causal reasoning, not just mentioned): ${missingCriticalFacts.join(", ")}. For each, show the reasoning: what does this number/fact mean for this person's actual situation?`,
    );
  }
  if (missingCalculations.length > 0) {
    repairInstructions.push(`MISSING REQUIRED CALCULATION: ${missingCalculations[0]}`);
    if (missingCalculations.length > 1) {
      repairInstructions.push(`ADDITIONAL CALCULATION REQUIRED: ${missingCalculations[1]}`);
    }
  }
  for (const d of missingDistinctions) {
    const shortD = d.length > 140 ? d.slice(0, 140) + "..." : d;
    repairInstructions.push(`MISSING REQUIRED DISTINCTION: ${shortD}`);
  }
  if (genericSubstitutionDetected) {
    repairInstructions.push(
      `GENERIC SUBSTITUTION DETECTED: ${genericCount} generic phrases present without situation-specific reasoning. Replace each with content grounded in the specific details this person described.`,
    );
  }

  const pass =
    missingCriticalFacts.length === 0 &&
    missingCalculations.length === 0 &&
    missingDistinctions.length === 0 &&
    !genericSubstitutionDetected;

  return {
    pass,
    missingCriticalFacts,
    missingReasoningOperations,
    missingDistinctions,
    missingCalculations,
    genericSubstitutionDetected,
    repairInstructions,
  };
}

// ─── Task #2391 — QGE artifact consumption validation ─────────────────────────

/**
 * The result of a QGE artifact consumption check. `pass` is true when the
 * candidate demonstrates genuine use of the structured_model artifact. When
 * false, `failureReasons` names each specific unsatisfied obligation so the
 * PC gate can log and mark `deliveryEligible: false`.
 */
export interface QGEArtifactConsumptionResult {
  pass: boolean;
  failureReasons: string[];
}

/**
 * Throws when the synthesis result has been marked delivery-ineligible by the
 * QGE artifact consumption gate. Called (or mirrored) from phase-controller
 * before committing synthesis as succeeded, routing to the synthesis recovery
 * ladder when the candidate failed artifact consumption on both primary and
 * canned-envelope retry paths.
 */
export function enforceQGEDeliveryEligibility(
  synthResult: { deliveryEligible?: boolean; synthesisFailureReason?: string },
  sessionId: string | number,
): void {
  if (synthResult.deliveryEligible === false) {
    throw new Error(
      `[QGE-2391][phase-controller] Session ${String(sessionId)}: synthesis candidate ` +
      `failed QGE artifact consumption gate — ` +
      `${synthResult.synthesisFailureReason ?? "artifact_consumption_failed"}. ` +
      `Routing to synthesis recovery ladder.`,
    );
  }
}

// Monetary matcher: requires digit-free boundaries to prevent collisions such as
// "150000" matching in "1500000" and "50k" matching in "150k".
function _qgeValueAppearsInOutput(value: number, text: string): boolean {
  const rounded = Math.round(value);
  // Bare integer with non-digit lookaround
  const barePat = new RegExp(`(?<!\\d)${rounded}(?!\\d)`);
  if (barePat.test(text)) return true;
  // Comma-formatted: comma separators prevent cross-value substring collision
  const comma = value.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (text.includes(comma)) return true;
  // k-abbreviated with non-digit lookaround (prevents "50k" matching "150k")
  if (value >= 1000 && value < 1_000_000) {
    const k = Math.round(value / 1000);
    const kPat = new RegExp(`(?<!\\d)${k}k(?!\\d)`, "i");
    if (kPat.test(text)) return true;
    const k000Pat = new RegExp(`(?<!\\d)${k},000(?!\\d)`);
    if (k000Pat.test(text)) return true;
  }
  // m-abbreviated with non-digit lookaround
  if (value >= 1_000_000) {
    const m = Math.round(value / 1_000_000);
    const mPat = new RegExp(`(?<!\\d)${m}m(?!\\d)`, "i");
    if (mPat.test(text)) return true;
  }
  return false;
}

// Collects all artifact-provided numeric values: facts, scenario outputs, threshold
// condition numerics. Used by Check D to determine which dollar figures are grounded.
function _collectArtifactValues(artifact: QuantitativeGroundingArtifact): number[] {
  const values: number[] = [];
  for (const f of artifact.facts) values.push(f.value);
  for (const s of artifact.scenarios) {
    for (const v of Object.values(s.outputs)) {
      if (typeof v === "number") values.push(v);
    }
  }
  for (const t of artifact.thresholds) {
    const nums = t.condition.match(/[\d,]+/g) ?? [];
    for (const n of nums) {
      const parsed = parseFloat(n.replace(/,/g, ""));
      if (!isNaN(parsed) && parsed > 0) values.push(parsed);
    }
  }
  return values;
}

// Extracts significant dollar figures (≥ $1,000) from candidate text.
function _extractSignificantDollarAmounts(text: string): number[] {
  const matches = [...text.matchAll(/\$\s*([\d,]+(?:\.\d+)?)\s*(k|m)?(?!\d)/gi)];
  return matches
    .map(m => {
      let v = parseFloat(m[1].replace(/,/g, ""));
      const suffix = m[2]?.toLowerCase();
      if (suffix === "k") v *= 1000;
      else if (suffix === "m") v *= 1_000_000;
      return v;
    })
    .filter(v => v >= 1000);
}

// Returns true if a candidate dollar figure can be traced to an artifact value:
// direct match within ±10%, or a time-series derivation (monthly_rate × N months)
// where the source value is plausibly a monthly rate (< $25,000). Large principals
// are intentionally excluded from derivation to prevent hallucinated figures from
// being "matched" via arbitrary multiples of large artifact values.
function _candidateValueTraceable(candidateVal: number, artifactValues: number[]): boolean {
  for (const av of artifactValues) {
    if (av <= 0) continue;
    // Direct match with ±10% tolerance
    if (Math.abs(candidateVal - av) / av <= 0.10) return true;
    // Time-series derivation: only applied to plausible monthly rates (< $25,000)
    if (av < 25_000) {
      for (const mult of [2, 3, 6, 12, 18, 24, 36]) {
        const derived = av * mult;
        if (Math.abs(candidateVal - derived) / derived <= 0.05) return true;
      }
    }
  }
  return false;
}

const _QGE_THRESHOLD_SIGNALS_2391 = [
  "if monthly spend",
  "if spend exceeds",
  "if burn exceeds",
  "if costs exceed",
  "monthly burn exceeds",
  "burn rate exceeds",
  "go/no-go",
  "go no-go",
  "threshold",
  "does not support",
  "math doesn't support",
  "math does not support",
  "break even",
  "tipping point",
  "cannot support",
  "won't support",
  "will not support",
  "not sustainable",
  "not viable",
];

// Assumption declaration signals — the candidate must name at least one explicit
// assumption (something the analysis depends on but the user did not assert as fact).
const _QGE_ASSUMPTION_SIGNALS_2391 = [
  "assuming",
  "assumption:",
  "key assumption",
  "primary assumption",
  "main assumption",
  "one assumption",
  "assumes that",
  "our assumption",
  "the assumption is",
  "working assumption",
  "this assumes",
  "we assume",
];

// Sensitivity signals — the candidate must identify what input would most change the
// result (the most sensitive variable in the financial model).
const _QGE_SENSITIVITY_SIGNALS_2391 = [
  "most sensitive",
  "most critical variable",
  "would most change",
  "most impact on",
  "most impact if",
  "main driver",
  "key driver",
  "biggest driver",
  "primary driver",
  "most important variable",
  "most important assumption",
  "most influential",
  "sensitive to",
  "most depends on",
  "changes most",
  "single biggest",
  "most likely to change",
  "most significant variable",
  "biggest risk",
  "biggest factor",
];

// Unconditional positive viability assertions that conflict with all-negative artifact thresholds.
const _QGE_UNQUALIFIED_POSITIVE_2391 = [
  "this is viable",
  "plan is viable",
  "plan is feasible",
  "this is feasible",
  "this works out",
  "will work out",
  "proceed with confidence",
  "confidently proceed",
  "strongly recommend proceeding",
];

/**
 * Task #2391 — Verifies that a synthesis candidate genuinely consumes the QGE
 * structured_model artifact. Returns `pass: true` vacuously when no
 * structured_model artifact is present.
 *
 * Seven obligations must be met:
 *   A. At least one artifact-derived user monetary value appears in the output.
 *   B. At least one scenario name (lean/expected/high_spend) or its computed
 *      output value appears in the output.
 *   C. A go/no-go threshold or conditional limit is expressed.
 *   D. No material dollar figure (≥ $1,000) is introduced that cannot be traced
 *      to any artifact-provided value or common temporal derivation thereof.
 *   E. If all artifact thresholds express a negative verdict (plan not supported),
 *      the candidate must not make an unconditional positive viability assertion.
 *   F. At least one material assumption must be stated explicitly as an assumption
 *      (not just restating a user-supplied fact).
 *   G. The candidate must identify what input would most change the result
 *      (the most sensitive variable in the financial model).
 */
export function validateQGEArtifactConsumption(
  candidate: string,
  artifact: QuantitativeGroundingArtifact | null | undefined,
): QGEArtifactConsumptionResult {
  if (!artifact || artifact.level !== "structured_model") {
    return { pass: true, failureReasons: [] };
  }

  const lower = candidate.toLowerCase();
  const failureReasons: string[] = [];

  // A. At least one user-sourced USD fact value must appear in the candidate.
  const userUsdFacts = artifact.facts.filter(f => f.source === "user" && f.unit === "USD");
  if (userUsdFacts.length > 0) {
    const factAppearsInOutput = userUsdFacts.some(f => _qgeValueAppearsInOutput(f.value, candidate));
    if (!factAppearsInOutput) {
      const expected = userUsdFacts
        .slice(0, 3)
        .map(f => `$${f.value.toLocaleString("en-US", { maximumFractionDigits: 0 })}`)
        .join(", ");
      failureReasons.push(
        `ARTIFACT_VALUE_ABSENT: Output does not reference any artifact-derived monetary value. ` +
        `Expected at least one of: ${expected}.`,
      );
    }
  }

  // B. At least one scenario name or scenario output value must appear.
  if (artifact.scenarios.length > 0) {
    const scenarioNameAppears = artifact.scenarios.some(s => lower.includes(s.name.toLowerCase()));
    const scenarioOutputAppears = artifact.scenarios.some(s =>
      Object.values(s.outputs).some(v => _qgeValueAppearsInOutput(v as number, candidate)),
    );
    if (!scenarioNameAppears && !scenarioOutputAppears) {
      const names = artifact.scenarios.map(s => s.name).join(", ");
      failureReasons.push(
        `SCENARIO_ABSENT: Output does not reference any scenario band (${names}) ` +
        `or their calculated results. Name at least one scenario and its output.`,
      );
    }
  }

  // C. A threshold or go/no-go conditional must appear.
  const thresholdSignalFound = _QGE_THRESHOLD_SIGNALS_2391.some(sig => lower.includes(sig));
  const artifactThresholdNumerics = artifact.thresholds.flatMap(t =>
    (t.condition.match(/\$[\d,]+/g) ?? []),
  );
  const artifactThresholdFound = artifactThresholdNumerics.some(n => candidate.includes(n));
  if (!thresholdSignalFound && !artifactThresholdFound) {
    failureReasons.push(
      `THRESHOLD_ABSENT: Output does not state a go/no-go threshold or conditional limit ` +
      `derived from the artifact. Required: a concrete condition like "if monthly spend ` +
      `exceeds $X, the math does not support this timeline."`,
    );
  }

  // D. No material dollar figure (≥ $1,000) may appear that cannot be traced to an
  //    artifact value or common derivation. Only the first unrecognized figure is flagged.
  const artifactValues = _collectArtifactValues(artifact);
  if (artifactValues.length > 0) {
    const candidateAmounts = _extractSignificantDollarAmounts(candidate);
    for (const candidateVal of candidateAmounts) {
      if (!_candidateValueTraceable(candidateVal, artifactValues)) {
        failureReasons.push(
          `UNSUPPORTED_NUMBER: Candidate introduces ` +
          `$${candidateVal.toLocaleString("en-US", { maximumFractionDigits: 0 })} ` +
          `which cannot be traced to any artifact-provided value or reasonable derivation. ` +
          `Only reference artifact-grounded figures.`,
        );
        break;
      }
    }
  }

  // E. If all artifact thresholds express a negative verdict (plan not financially
  //    supported), the candidate must not make an unconditional positive assertion.
  const negSignals = ["not support", "cannot support", "does not support", "not viable", "not sustainable"];
  if (
    artifact.thresholds.length > 0 &&
    artifact.thresholds.every(t => negSignals.some(sig => t.interpretation.toLowerCase().includes(sig)))
  ) {
    const hasUnqualifiedPositive = _QGE_UNQUALIFIED_POSITIVE_2391.some(p => lower.includes(p));
    if (hasUnqualifiedPositive) {
      failureReasons.push(
        `DIRECTION_CONFLICT: Artifact thresholds indicate the plan is not financially ` +
        `supported, but candidate makes an unconditional positive viability assertion.`,
      );
    }
  }

  // F. The candidate must declare at least one explicit assumption (not just restate
  //    a user-supplied fact). Synthesis that omits assumptions cannot be verified and
  //    produces false precision — the reader cannot tell which conclusions are robust
  //    vs. contingent on unstated conditions.
  const assumptionFound = _QGE_ASSUMPTION_SIGNALS_2391.some(sig => lower.includes(sig));
  if (!assumptionFound) {
    failureReasons.push(
      `ASSUMPTION_ABSENT: Output does not declare any explicit assumption. ` +
      `Required: at least one statement of the form "Assuming [X]..." or ` +
      `"Key assumption: [X]" that names an unstated dependency the conclusion rests on.`,
    );
  }

  // G. The candidate must identify what input would most change the result —
  //    the sensitivity variable. Without this, the user cannot tell which factor
  //    to monitor or reconsider when their situation changes.
  const sensitivityFound = _QGE_SENSITIVITY_SIGNALS_2391.some(sig => lower.includes(sig));
  if (!sensitivityFound) {
    failureReasons.push(
      `SENSITIVITY_ABSENT: Output does not identify what input would most change the ` +
      `result. Required: a statement naming the most sensitive variable in the model ` +
      `(e.g., "Your monthly savings rate is the key driver of this timeline.").`,
    );
  }

  return { pass: failureReasons.length === 0, failureReasons };
}

// ─── Task #2393 — Semantic Coverage Evaluator ─────────────────────────────────

const _COVERAGE_STOPWORDS_2393 = new Set([
  "the", "a", "an", "and", "or", "but", "if", "of", "to", "for", "on", "in",
  "is", "it", "with", "as", "by", "at", "be", "are", "was", "were", "this",
  "that", "from", "into", "than", "then", "there", "their", "they", "them",
  "what", "when", "where", "which", "who", "how", "why", "you", "your",
  "we", "our", "us", "my", "do", "does", "did", "should", "would", "could",
  "can", "may", "have", "has", "had", "been", "about", "over", "such",
  "some", "any", "not", "very", "much", "more", "less", "also", "only",
  "just", "even", "still", "ever", "while", "before", "after",
]);

function _tokenizeCoverage2393(text: string): string[] {
  const cleaned = text.toLowerCase().replace(/[^a-z0-9\s]/g, " ");
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of tokens) {
    if (t.length < 4) continue;
    if (_COVERAGE_STOPWORDS_2393.has(t)) continue;
    if (seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

const _COVERAGE_RECOMMENDATION_RX_2393: RegExp[] = [
  /\bi\s+(lean|recommend|suggest|advise)\b/i,
  /\bi\s+would\s+(recommend|suggest|advise|encourage)\b/i,
  /\byou\s+should\b/i,
  /\bmy\s+recommendation\b/i,
  /\bthe\s+best\s+(path|approach|step|option|course)\b/i,
  /\b(strongly|highly)\s*recommend\b/i,
  /\bconsider\s+(starting|beginning|taking|having|reaching)\b/i,
];

const _COVERAGE_ACTION_RX_2393: RegExp[] = [
  /\bstart\s+(by|with)\b/i,
  /\bfirst\s+step\b/i,
  /\bthis\s+week\b/i,
  /\breach\s+out\s+to\b/i,
  /\bhave\s+a\s+(conversation|talk|discussion)\b/i,
  /\bwrite\s+(down|a\s+letter)\b/i,
  /\bschedule\s+a\b/i,
  /\bnext\s+(step|action|move)\b/i,
  /\bbegin\s+by\b/i,
  /\btake\s+(a|the)\s+step\b/i,
  /\b(today|now),?\s+(?:start|begin|try|consider)\b/i,
];

/**
 * Deterministic semantic coverage evaluator — Task #2393.
 *
 * Checks whether a synthesis candidate addresses the user's explicit
 * question and central dilemma using the obligations extracted by
 * `extractAdvisoryPromptObligations`. No LLM calls.
 *
 * A candidate that fails `explicitQuestionAnswered` or
 * `centralDilemmaAddressed` should be routed to the coverage repair pass.
 */
export function evaluatePromptCoverage(
  candidate: string,
  obligations: AdvisoryPromptObligations,
): PromptQuestionCoverage {
  const lower = candidate.toLowerCase();

  // 1. explicitQuestionAnswered — primary-question keyword coverage
  let explicitQuestionAnswered: boolean;
  const pqTokens = _tokenizeCoverage2393(obligations.primaryQuestion);
  if (obligations.primaryQuestion.length < 10 || pqTokens.length === 0) {
    explicitQuestionAnswered = true;
  } else {
    const pqHits = pqTokens.filter(t => lower.includes(t)).length;
    explicitQuestionAnswered = pqHits >= Math.min(2, pqTokens.length);
  }

  // 2. centralDilemmaAddressed — every required distinction must be present.
  //    Uses isDistinctionPresent which handles both binary "X from Y" and
  //    enumerated "(a) X, (b) Y, (c) Z" formats. A generic answer that names
  //    the topic without the required concept framing will fail this check.
  const centralDilemmaAddressed =
    obligations.requiredDistinctions.length === 0
      ? true
      : obligations.requiredDistinctions.every(d => isDistinctionPresent(d, lower));

  // 3. keyFactsUsed / unresolvedFacts — token-level match on material fact text
  const keyFactsUsed: string[] = [];
  const unresolvedFacts: string[] = [];
  for (const fact of obligations.materialFacts) {
    const factTokens = _tokenizeCoverage2393(fact.text);
    const matched =
      factTokens.length > 0 && factTokens.some(t => lower.includes(t));
    if (matched) {
      keyFactsUsed.push(fact.text);
    } else if (fact.critical) {
      unresolvedFacts.push(fact.text);
    }
  }

  // 4. recommendationPresent
  const recommendationPresent = _COVERAGE_RECOMMENDATION_RX_2393.some(rx =>
    rx.test(candidate),
  );

  // 5. reasoningSpecificToFacts — if there are material facts, at least one
  //    critical fact must be "materially used" (appears near a causal connector
  //    or in an arithmetic context). When there are no material facts, the
  //    central dilemma addressed check stands in as the specificity signal.
  let reasoningSpecificToFacts: boolean;
  if (obligations.materialFacts.length > 0) {
    reasoningSpecificToFacts = obligations.materialFacts
      .filter(f => f.critical)
      .some(f => isMateriallyUsed(f.text, candidate));
  } else {
    reasoningSpecificToFacts = centralDilemmaAddressed;
  }

  // 6. concreteNextActionPresent
  const concreteNextActionPresent = _COVERAGE_ACTION_RX_2393.some(rx =>
    rx.test(candidate),
  );

  return {
    explicitQuestionAnswered,
    centralDilemmaAddressed,
    keyFactsUsed,
    unresolvedFacts,
    recommendationPresent,
    reasoningSpecificToFacts,
    concreteNextActionPresent,
  };
}

/**
 * Build a targeted coverage directive for the repair retry prompt.
 *
 * The directive names the specific unaddressed dilemma elements (from the
 * obligations object) so the repair retry synthesis call can correct the
 * gap. Injected as `gateFailureHint` and as a prepended required-distinction
 * entry, ensuring coverage across DET and PAR prompt builders.
 *
 * Deterministic — no LLM calls.
 */
export function buildCoverageDirective(
  coverage: PromptQuestionCoverage,
  obligations: AdvisoryPromptObligations,
): string {
  const lines: string[] = [
    "COVERAGE GAP — Your previous answer did not address the central dilemma.",
    "",
  ];

  if (!coverage.centralDilemmaAddressed && obligations.requiredDistinctions.length > 0) {
    lines.push(`REQUIRED: ${obligations.requiredDistinctions[0]}`);
    if (obligations.requiredDistinctions.length > 1) {
      lines.push(`ALSO REQUIRED: ${obligations.requiredDistinctions[1]}`);
    }
    lines.push("");
    lines.push(
      "These concepts MUST be addressed as DISTINCT items — not as a single combined process.",
    );
  }

  if (!coverage.explicitQuestionAnswered && obligations.primaryQuestion.length >= 10) {
    lines.push("");
    lines.push(`PRIMARY QUESTION NOT ANSWERED: ${obligations.primaryQuestion}`);
  }

  if (coverage.unresolvedFacts.length > 0) {
    lines.push("");
    lines.push(
      `UNADDRESSED FACTS: ${coverage.unresolvedFacts.join(", ")} — these must appear with causal reasoning.`,
    );
  }

  lines.push("");
  lines.push(
    "A generic answer that mentions the topic without engaging the specific dilemma is a failed answer.",
  );

  return lines.join("\n");
}
