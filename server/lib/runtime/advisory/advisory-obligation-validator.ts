/**
 * Task #2368 — PAR Prompt Obligation Model: Advisory Obligation Validator
 *
 * Validates a synthesis output against the obligations extracted by
 * prompt-obligation-extractor.ts. Produces specific repair instructions when
 * critical obligations are unsatisfied, replacing generic "be more specific"
 * prompts with targeted guidance in the expansion pass.
 */

import type { AdvisoryPromptObligations, AdvisoryReasoningOperation } from "./prompt-obligation-extractor";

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
 * A distinction passes when at least half its key terms appear in the output.
 */
function isDistinctionPresent(distinction: string, outputLower: string): boolean {
  // Extract terms before the "—" (the concept label portion)
  const conceptPortion = distinction.split("—")[0].trim();
  // Split on separators to get individual concept terms
  const terms = conceptPortion
    .split(/\b(?:vs\.?|versus|from|and|between|or)\b/)
    .map(t => t.replace(/[^a-z0-9\s]/gi, "").trim())
    .filter(t => t.length > 3);

  if (terms.length === 0) return true; // No parseable terms → assume present

  const hits = terms.filter(t => outputLower.includes(t.toLowerCase())).length;
  return hits >= Math.ceil(terms.length / 2);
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
