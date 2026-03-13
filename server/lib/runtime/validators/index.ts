import type { PhaseDefinition, AnalysisTypeSelection } from "../types";
import { getSpecializedSystemPrompt } from "../specialized-prompts";
import * as crypto from "crypto";

export type InputContentType = "interpretive" | "factual";

export type ValidationSeverity = "repass" | "hardlock";

export interface ValidationRuleResult {
  ruleId: string;
  ruleName: string;
  passed: boolean;
  severity: ValidationSeverity;
  message?: string;
  evidence?: string;
}

export interface ValidationResult {
  phaseId: string;
  passed: boolean;
  hardlocked: boolean;
  rules: ValidationRuleResult[];
  summary: string;
  corrections: string[];
}

// Core heading validator
// Uses two-pass matching for all content types:
// 1. Exact match — heading string must appear verbatim (case-insensitive)
// 2. Partial match — any significant word (>3 chars, not AND/THE) from the heading
//    must appear in the output. This handles cases where the model writes
//    "SURFACE ANALYSIS" for a heading called "SURFACE LAYER", or uses slightly
//    different phrasing than the exact heading label.
function validateHeadings(
  output: string,
  phase: PhaseDefinition,
  inputContentType: InputContentType = "factual"
): ValidationRuleResult {
  const missingHeadings: string[] = [];
  const outputUpper = output.toUpperCase();

  for (const heading of phase.requiredHeadings) {
    const headingUpper = heading.toUpperCase();
    // Exact match first
    if (outputUpper.includes(headingUpper)) continue;
    // Partial match using significant words — applies to all content types
    const significantWords = headingUpper.split(/\s+/).filter(w => w.length > 3 && w !== "AND" && w !== "THE");
    if (significantWords.some(w => outputUpper.includes(w))) continue;
    missingHeadings.push(heading);
  }

  return {
    ruleId: "heading_validator",
    ruleName: "Required Headings Validator",
    passed: missingHeadings.length === 0,
    severity: "repass",
    message: missingHeadings.length > 0
      ? `Missing required headings: ${missingHeadings.join(", ")}`
      : undefined,
    evidence: missingHeadings.length > 0 ? missingHeadings.join(", ") : undefined,
  };
}

// Words that are too generic to be useful forbidden-pattern signals.
// Even in factual analysis, these appear constantly in valid sentences.
const GENERIC_WORDS_SKIP = new Set(["means", "represents", "suggests", "implies"]);

// Words that only carry symbolic meaning in an interpretive context — skip when content is interpretive.
const SYMBOLIC_TERMS_IN_PATTERNS = new Set([
  "symbolize", "connotes", "evokes", "metaphor", "signifies",
  "alludes", "blood moon of anger", "emotional resonance",
]);

// Forbidden pattern validator
function validateForbiddenPatterns(
  output: string,
  phase: PhaseDefinition,
  inputContentType: InputContentType = "factual"
): ValidationRuleResult {
  const detected: string[] = [];
  const outputLower = output.toLowerCase();

  for (const pattern of phase.forbiddenPatterns) {
    const patternLower = pattern.toLowerCase();
    // Skip overly generic words regardless of content type
    if (GENERIC_WORDS_SKIP.has(patternLower)) continue;
    // Skip symbolic terms for interpretive content — this language is expected
    if (inputContentType === "interpretive" && SYMBOLIC_TERMS_IN_PATTERNS.has(patternLower)) continue;
    if (outputLower.includes(patternLower)) {
      detected.push(pattern);
    }
  }

  // Always check universal Section 0 violations (structural, not symbolic)
  // Phrase patterns: catch anywhere in text
  const section0PhrasePatterns = [
    "to summarize", "in brief", "in short",
    "in conclusion", "to wrap up", "tldr",
  ];
  // Heading patterns: only catch when appearing at the start of a line (standalone headings)
  const section0HeadingPatterns = ["summary:"];

  for (const pattern of section0PhrasePatterns) {
    if (outputLower.includes(pattern.toLowerCase()) && !phase.forbiddenPatterns.includes(pattern)) {
      detected.push(`[Section 0 Global] ${pattern}`);
    }
  }

  for (const pattern of section0HeadingPatterns) {
    const lineStartRegex = new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, "im");
    if (lineStartRegex.test(outputLower) && !phase.forbiddenPatterns.includes(pattern)) {
      detected.push(`[Section 0 Global] ${pattern}`);
    }
  }

  return {
    ruleId: "forbidden_pattern_validator",
    ruleName: "Forbidden Pattern Detector",
    passed: detected.length === 0,
    severity: "repass",
    message: detected.length > 0
      ? `Section 0 Violation - Forbidden pattern(s) detected: ${detected.join("; ")}. Remove all summary/compression phrases and regenerate.`
      : undefined,
    evidence: detected.length > 0 ? detected.join("; ") : undefined,
  };
}

// Completeness validator (minimum length)
function validateCompleteness(
  output: string,
  phase: PhaseDefinition,
  minimumWords: number = 100
): ValidationRuleResult {
  const wordCount = output.split(/\s+/).filter(w => w.length > 0).length;

  return {
    ruleId: "completeness_validator",
    ruleName: "Output Completeness Validator",
    passed: wordCount >= minimumWords,
    severity: "repass",
    message: wordCount < minimumWords
      ? `Output compressed. Word count: ${wordCount}. Minimum required: ${minimumWords}`
      : undefined,
    evidence: `Word count: ${wordCount}`,
  };
}

// Phase I specific: no symbolic interpretation allowed
// Only applies to factual inputs. Interpretive content (art, dreams, poetry) naturally
// uses symbolic language — enforcing this check would always fail those inputs.
function validateNoSymbolic(
  output: string,
  phase: PhaseDefinition,
  inputContentType: InputContentType = "factual"
): ValidationRuleResult | null {
  if (phase.id !== "phase_1") return null;

  // For interpretive content, symbolic language is expected — skip this check entirely
  if (inputContentType === "interpretive") return null;

  // For factual content, only flag terms that unambiguously signal symbolic interpretation.
  // Generic words like "means", "represents", "suggests", "implies" appear in any factual
  // analysis and are NOT reliable indicators of symbolic drift.
  const symbolicTerms = [
    "symbolize", "metaphor", "connotes", "evokes", "signifies",
    "alludes", "blood moon of anger", "deeper meaning",
  ];

  const outputLower = output.toLowerCase();
  const detected = symbolicTerms.filter(t => outputLower.includes(t));

  return {
    ruleId: "no_symbolic_validator",
    ruleName: "Phase I Symbolic Contamination Detector",
    passed: detected.length === 0,
    severity: "repass",
    message: detected.length > 0
      ? `Phase I must not contain symbolic interpretation. Detected: ${detected.join(", ")}. Describe only what is literally present — no metaphor, symbolism, or interpretive language.`
      : undefined,
    evidence: detected.length > 0 ? detected.join(", ") : undefined,
  };
}

// Symbolic completeness validator (Phase II)
function validateSymbolicCompleteness(
  output: string,
  phase: PhaseDefinition
): ValidationRuleResult | null {
  if (phase.id !== "phase_2") return null;

  const requiredLenses = ["IRONY", "NOSTALGIA", "IDENTITY", "PROTEST", "METAPHOR", "PROJECTION"];
  const outputUpper = output.toUpperCase();
  const missingLenses = requiredLenses.filter(l => !outputUpper.includes(l));

  return {
    ruleId: "symbolic_completeness_validator",
    ruleName: "Symbolic Completeness Validator",
    passed: missingLenses.length === 0,
    severity: "repass",
    message: missingLenses.length > 0
      ? `Symbolic analysis incomplete. Missing lenses: ${missingLenses.join(", ")}`
      : undefined,
    evidence: missingLenses.length > 0 ? missingLenses.join(", ") : undefined,
  };
}

// Legal tier validator (Phase IV)
function validateLegalTier(
  output: string,
  phase: PhaseDefinition
): ValidationRuleResult | null {
  if (phase.id !== "phase_4") return null;

  const outputUpper = output.toUpperCase();
  const hasTier = outputUpper.includes("TIER") && (
    outputUpper.includes("TIER 1") || outputUpper.includes("TIER 2") ||
    outputUpper.includes("TIER 3") || outputUpper.includes("TIER 4") ||
    outputUpper.includes("TIER 5")
  );

  return {
    ruleId: "legal_tier_validator",
    ruleName: "Legal Tier Validator",
    passed: hasTier,
    severity: "repass",
    message: !hasTier ? "Legal tier not assigned. Must specify Tier 1-5." : undefined,
  };
}

// Copy completeness validator (Phase VII)
function validateCopyCompleteness(
  output: string,
  phase: PhaseDefinition
): ValidationRuleResult | null {
  if (phase.id !== "phase_7") return null;

  const outputUpper = output.toUpperCase();
  const hasVariantA = outputUpper.includes("VARIANT A") || outputUpper.includes("COPY A") || outputUpper.includes("COPY VARIANT A");
  const hasVariantB = outputUpper.includes("VARIANT B") || outputUpper.includes("COPY B") || outputUpper.includes("COPY VARIANT B");
  const hasVariantC = outputUpper.includes("VARIANT C") || outputUpper.includes("COPY C") || outputUpper.includes("COPY VARIANT C");

  const missing = [];
  if (!hasVariantA) missing.push("Variant A");
  if (!hasVariantB) missing.push("Variant B");
  if (!hasVariantC) missing.push("Variant C");

  return {
    ruleId: "copy_completeness_validator",
    ruleName: "Copy Completeness Validator",
    passed: missing.length === 0,
    severity: "repass",
    message: missing.length > 0 ? `Missing copy variants: ${missing.join(", ")}` : undefined,
  };
}

// Generate corrective instructions for failed validations.
// NOTE: This function must produce output containing ZERO protocol-identifying
// information. No protocol names, no phase IDs, no rule IDs, no enforcement
// system terminology. The AI sees only generic corrective task guidance.
export function generateCorrectiveInstructions(
  result: ValidationResult,
  phase: PhaseDefinition
): string {
  const corrections: string[] = [
    "Your previous response did not meet the output requirements for this task.",
    "",
    "The following issues must be corrected:",
    "",
  ];

  for (const rule of result.rules) {
    if (!rule.passed) {
      const sanitized = sanitizeCorrection(rule.message || "An output requirement was not met.");
      corrections.push(`- ${sanitized}`);
      corrections.push("");
    }
  }

  const hasForbiddenPatternFailure = result.rules.some(
    r => !r.passed && r.ruleId === "forbidden_pattern_validator"
  );

  if (hasForbiddenPatternFailure) {
    corrections.push(
      "IMPORTANT — PROHIBITED PHRASE CLASS:",
      "The following phrases are prohibited regardless of exact wording or synonym:",
      "'in conclusion', 'to summarize', 'in brief', 'in short', 'to wrap up', 'tldr',",
      "'overall', 'ultimately', 'to sum up', 'in closing', 'all in all', 'to put it simply', 'in other words',",
      "or any phrase that signals the analysis is ending, synthesizes what preceded it, or draws a final conclusion.",
      "Do not substitute one of these for another. Write through the final required section as a continued analytical statement without signaling the analysis is ending.",
      "",
    );
  }

  corrections.push(
    "Regenerate the complete output now.",
    "Ensure all required sections from the task are present and fully developed.",
    "Do not abbreviate or compress any section.",
  );

  return corrections.join("\n");
}

// Strips all protocol-internal terminology from correction messages
// before they are sent back to the AI model in retry context.
function sanitizeCorrection(message: string): string {
  return message
    // Remove hardlock labels
    .replace(/\bHARDLOCK\s*:\s*/gi, "Issue: ")
    // Remove "Phase N - PhaseName" references
    .replace(/Phase\s+\d+\s*[-–]?\s*\w[\w\s]*/g, "the task")
    // Remove "Phase N" alone
    .replace(/Phase\s+\d+/gi, "this task")
    // Remove Section 0 references
    .replace(/\bSection\s+0\b[^.]*\./gi, "Output must be complete.")
    .replace(/\bSection\s+0\b/gi, "output requirements")
    // Remove structural deviation tolerance phrase
    .replace(/[Ss]tructural deviation tolerance is ZERO\.?/g, "")
    // Remove validator rule ID brackets like [HEADING_VALIDATOR]
    .replace(/\[[A-Z0-9_]+_VALIDATOR\]/gi, "")
    // Remove [Section 0 Global] prefix
    .replace(/\[Section\s+0\s+Global\]\s*/gi, "")
    // Clean up extra whitespace
    .replace(/\s{2,}/g, " ")
    .trim();
}

// Main validation function
export function validatePhaseOutput(
  output: string,
  phase: PhaseDefinition,
  inputContentType: InputContentType = "factual",
  analysisType?: AnalysisTypeSelection
): ValidationResult {
  const rules: ValidationRuleResult[] = [];

  const hasSpecializedPrompt = !!getSpecializedSystemPrompt(analysisType);

  if (hasSpecializedPrompt) {
    rules.push(validateForbiddenPatterns(output, phase, inputContentType));
    rules.push(validateCompleteness(output, phase, 100));
  } else {
    rules.push(validateHeadings(output, phase, inputContentType));
    rules.push(validateForbiddenPatterns(output, phase, inputContentType));
    rules.push(validateCompleteness(output, phase, 100));

    const noSymbolic = validateNoSymbolic(output, phase, inputContentType);
    if (noSymbolic) rules.push(noSymbolic);

    const symbolicComplete = validateSymbolicCompleteness(output, phase);
    if (symbolicComplete) rules.push(symbolicComplete);

    const legalTier = validateLegalTier(output, phase);
    if (legalTier) rules.push(legalTier);

    const copyComplete = validateCopyCompleteness(output, phase);
    if (copyComplete) rules.push(copyComplete);
  }

  const failedRules = rules.filter(r => !r.passed);
  const hardlocked = failedRules.some(r => r.severity === "hardlock");
  const passed = failedRules.length === 0;

  const corrections = passed ? [] : failedRules.map(r => r.message!).filter(Boolean);

  return {
    phaseId: phase.id,
    passed,
    hardlocked,
    rules,
    summary: passed
      ? `Phase ${phase.order} validation PASSED`
      : `Phase ${phase.order} validation FAILED: ${failedRules.length} rule(s) violated`,
    corrections,
  };
}

export function hashPrompt(prompt: string): string {
  return crypto.createHash("sha256").update(prompt).digest("hex").slice(0, 16);
}
