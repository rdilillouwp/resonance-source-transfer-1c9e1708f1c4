import type { PhaseDefinition, AnalysisTypeSelection } from "../types";
import { getSpecializedSystemPrompt, getDomainHeadings } from "../specialized-prompts";
import * as crypto from "crypto";
import { detectAmbiguity } from "../ambiguity-detector";
import { FRDR_REQUIRED_HEADINGS } from "../frdr-prompt-injector";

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
  inputContentType: InputContentType = "factual",
  analysisType?: AnalysisTypeSelection
): ValidationRuleResult {
  const missingHeadings: string[] = [];
  const outputUpper = (typeof output === "string" ? output : "").toUpperCase();

  const effectiveHeadings = analysisType && analysisType.categoryId !== "full-protocol"
    ? getDomainHeadings(analysisType.categoryId, phase.id, Array.isArray(phase.requiredHeadings) ? phase.requiredHeadings : [])
    : (Array.isArray(phase.requiredHeadings) ? phase.requiredHeadings : []);

  for (const heading of effectiveHeadings) {
    const headingUpper = heading.toUpperCase();
    if (outputUpper.includes(headingUpper)) continue;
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

const GENERIC_WORDS_SKIP = new Set(["means", "represents", "suggests", "implies", "summary"]);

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
  const outputLower = (typeof output === "string" ? output : "").toLowerCase();

  for (const pattern of (Array.isArray(phase.forbiddenPatterns) ? phase.forbiddenPatterns : [])) {
    const patternLower = pattern.toLowerCase();
    // Skip overly generic words regardless of content type
    if (GENERIC_WORDS_SKIP.has(patternLower)) continue;
    // Skip symbolic terms for interpretive content — this language is expected
    if (inputContentType === "interpretive" && SYMBOLIC_TERMS_IN_PATTERNS.has(patternLower)) continue;
    if (outputLower.includes(patternLower)) {
      detected.push(pattern);
    }
  }

  const section0PhrasePatterns = [
    "to summarize", "in summary", "in brief", "in short",
    "in conclusion", "to wrap up", "tldr",
  ];
  // BUG-37: "summary:" was in section0HeadingPatterns, but a legitimate structural
  // heading (e.g. "## Summary:") in analytical output is not a Section 0 violation.
  // The phrase patterns above already catch filler openers ("In summary, ...").
  // Keeping the standalone "summary:" heading pattern causes false-positive hardlocks
  // on valid outputs. Removed it; the phrase-pattern check is sufficient.
  const section0HeadingPatterns: string[] = [];

  for (const pattern of section0PhrasePatterns) {
    if ((Array.isArray(phase.forbiddenPatterns) ? phase.forbiddenPatterns : []).includes(pattern)) continue;
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const sentenceOpenerRegex = new RegExp(`(?:^|[.!?]\\s*)${escaped}`, "im");
    if (sentenceOpenerRegex.test(outputLower)) {
      detected.push(`[Global Rule] ${pattern}`);
    }
  }

  for (const pattern of section0HeadingPatterns) {
    if ((Array.isArray(phase.forbiddenPatterns) ? phase.forbiddenPatterns : []).includes(pattern)) continue;
    const headingWord = pattern.replace(/:$/, "");
    const phaseAllowsHeading = (Array.isArray(phase.requiredHeadings) ? phase.requiredHeadings : []).some(
      (h: string) => h.toLowerCase().includes(headingWord)
    );
    if (phaseAllowsHeading) continue;
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const standaloneHeadingRegex = new RegExp(`^(?:#*\\s*)?${escaped}`, "im");
    if (standaloneHeadingRegex.test(outputLower)) {
      detected.push(`[Global Rule] ${pattern}`);
    }
  }

  return {
    ruleId: "forbidden_pattern_validator",
    ruleName: "Forbidden Pattern Detector",
    passed: detected.length === 0,
    severity: "repass",
    message: detected.length > 0
      ? `Constraint Violation - Forbidden pattern(s) detected: ${detected.join("; ")}. Remove all summary/compression phrases and regenerate.`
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
  const wordCount = (typeof output === "string" ? output : "").split(/\s+/).filter(w => w.length > 0).length;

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
      ? `Phase I must not contain symbolic interpretation. Detected: ${detected.join(", ")}. Describe only what is literally present - no metaphor, symbolism, or interpretive language.`
      : undefined,
    evidence: detected.length > 0 ? detected.join(", ") : undefined,
  };
}

// Symbolic completeness validator (Phase II)
function validateSymbolicCompleteness(
  output: string,
  phase: PhaseDefinition,
  analysisType?: AnalysisTypeSelection
): ValidationRuleResult | null {
  if (phase.id !== "phase_2") return null;

  const defaultLenses = ["IRONY", "NOSTALGIA", "IDENTITY", "PROTEST", "METAPHOR", "PROJECTION"];
  const effectiveLenses = analysisType && analysisType.categoryId !== "full-protocol"
    ? getDomainHeadings(analysisType.categoryId, "phase_2", phase.requiredHeadings)
        .map(h => {
          const words = h.toUpperCase().split(/\s+/).filter(w => w.length > 3 && w !== "AND" && w !== "THE");
          return words[0] || h.toUpperCase();
        })
    : defaultLenses;
  const outputUpper = output.toUpperCase();
  const missingLenses = effectiveLenses.filter(l => !outputUpper.includes(l));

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
  phase: PhaseDefinition,
  analysisType?: AnalysisTypeSelection
): ValidationRuleResult | null {
  if (phase.id !== "phase_7") return null;

  const outputUpper = output.toUpperCase();
  const domainHeadings = analysisType && analysisType.categoryId !== "full-protocol"
    ? getDomainHeadings(analysisType.categoryId, "phase_7", phase.requiredHeadings)
    : null;

  const variantANames = ["VARIANT A", "COPY A", "COPY VARIANT A"];
  const variantBNames = ["VARIANT B", "COPY B", "COPY VARIANT B"];
  const variantCNames = ["VARIANT C", "COPY C", "COPY VARIANT C"];
  if (domainHeadings) {
    for (const h of domainHeadings) {
      const upper = h.toUpperCase();
      if (upper.includes(" A")) variantANames.push(upper);
      else if (upper.includes(" B")) variantBNames.push(upper);
      else if (upper.includes(" C")) variantCNames.push(upper);
    }
  }

  const hasVariantA = variantANames.some(n => outputUpper.includes(n));
  const hasVariantB = variantBNames.some(n => outputUpper.includes(n));
  const hasVariantC = variantCNames.some(n => outputUpper.includes(n));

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
      "IMPORTANT - PROHIBITED PHRASE CLASS:",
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
    // Remove legacy Section 0 references (safety net)
    .replace(/\bSection\s+0\b[^.]*\./gi, "Output must be complete.")
    .replace(/\bSection\s+0\b/gi, "output requirements")
    // Remove structural deviation tolerance phrase
    .replace(/[Ss]tructural deviation tolerance is ZERO\.?/g, "")
    // Remove validator rule ID brackets like [HEADING_VALIDATOR]
    .replace(/\[[A-Z0-9_]+_VALIDATOR\]/gi, "")
    // Remove [Section 0 Global] or [Global Rule] prefix
    .replace(/\[(?:Section\s+0\s+Global|Global Rule)\]\s*/gi, "")
    // Clean up extra whitespace
    .replace(/\s{2,}/g, " ")
    .trim();
}

function isFrdrHeadingPresent(output: string, heading: string): boolean {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const headingRegex = new RegExp(
    `(?:^|\\n)\\s*(?:#{1,6}\\s*)?(?:\\d+\\.?\\s*)?${escaped}\\s*[:—\\-]?\\s*(?:\\n|$)`,
    "im"
  );
  return headingRegex.test(output);
}

function validateFrdrSections(
  output: string,
  userInput: string
): ValidationRuleResult | null {
  const ambiguityResult = detectAmbiguity(userInput);
  if (!ambiguityResult.detected) return null;

  const missingSections: string[] = [];

  for (const heading of FRDR_REQUIRED_HEADINGS) {
    if (!isFrdrHeadingPresent(output, heading)) {
      missingSections.push(heading);
    }
  }

  return {
    ruleId: "frdr_section_validator",
    ruleName: "FRDR Frame Declaration Validator",
    passed: missingSections.length === 0,
    severity: "repass",
    message: missingSections.length > 0
      ? `FRDR violation: ambiguous input detected but response is missing required frame declaration sections: ${missingSections.join(", ")}. You must declare your reasoning frame before resolving ambiguous input.`
      : undefined,
    evidence: missingSections.length > 0 ? missingSections.join(", ") : undefined,
  };
}

function validateTrafficSimulation(
  output: string,
  phase: PhaseDefinition,
  analysisType?: AnalysisTypeSelection
): ValidationRuleResult | null {
  if (phase.id !== "phase_9") return null;

  const outputUpper = output.toUpperCase();
  const missing: string[] = [];

  const numericPattern = /\d+/;
  const hasNumericData = numericPattern.test(output);
  if (!hasNumericData) {
    missing.push("quantitative data (numbers, scores, or percentages)");
  }

  const forecastTerms = ["PROJECTION", "FORECAST", "ESTIMATE", "PREDICT", "SIMULATION", "SCENARIO"];
  const hasForecastLanguage = forecastTerms.some(t => outputUpper.includes(t));
  if (!hasForecastLanguage) {
    missing.push("forecasting language (projections, estimates, or scenarios)");
  }

  const platformTerms = ["PLATFORM", "CHANNEL", "SEARCH", "SOCIAL", "ORGANIC", "DISCOVERY"];
  const hasPlatformContext = platformTerms.some(t => outputUpper.includes(t));
  if (!hasPlatformContext) {
    missing.push("platform-specific context");
  }

  return {
    ruleId: "traffic_simulation_validator",
    ruleName: "Traffic Simulation Completeness Validator",
    passed: missing.length === 0,
    severity: "repass",
    message: missing.length > 0
      ? `Traffic simulation incomplete. Missing: ${missing.join("; ")}`
      : undefined,
    evidence: missing.length > 0 ? missing.join("; ") : undefined,
  };
}

function validateAffiliateCompleteness(
  output: string,
  phase: PhaseDefinition,
  analysisType?: AnalysisTypeSelection
): ValidationRuleResult | null {
  if (phase.id !== "phase_10") return null;

  const outputUpper = output.toUpperCase();
  const missing: string[] = [];

  const ctaPatterns = ["CTA", "CALL TO ACTION", "CALL-TO-ACTION", "ACTION PROMPT", "CLICK", "ENGAGE", "SUBSCRIBE", "FOLLOW", "EXPLORE", "DISCOVER"];
  const hasCtaContent = ctaPatterns.some(t => outputUpper.includes(t));
  if (!hasCtaContent) {
    missing.push("call-to-action content");
  }

  const feedbackTerms = ["FEEDBACK", "IMPROVEMENT", "ITERATION", "REFINEMENT", "OPTIMIZATION", "DIRECTIVE"];
  const hasFeedbackContent = feedbackTerms.some(t => outputUpper.includes(t));
  if (!hasFeedbackContent) {
    missing.push("feedback or improvement directives");
  }

  const promptTerms = ["PROMPT", "SUGGESTION", "RECOMMEND", "NEXT STEP", "FOLLOW-UP", "AFFILIATE"];
  const hasPromptContent = promptTerms.some(t => outputUpper.includes(t));
  if (!hasPromptContent) {
    missing.push("actionable prompts or recommendations");
  }

  return {
    ruleId: "affiliate_completeness_validator",
    ruleName: "Affiliate Prompt Completeness Validator",
    passed: missing.length === 0,
    severity: "repass",
    message: missing.length > 0
      ? `Affiliate prompt output incomplete. Missing: ${missing.join("; ")}`
      : undefined,
    evidence: missing.length > 0 ? missing.join("; ") : undefined,
  };
}

function validateSeoCompleteness(
  output: string,
  phase: PhaseDefinition,
  analysisType?: AnalysisTypeSelection
): ValidationRuleResult | null {
  if (phase.id !== "phase_14") return null;

  const outputUpper = output.toUpperCase();
  const outputLower = output.toLowerCase();
  const missing: string[] = [];

  const keywordPattern = /(?:keyword|tag|term|phrase)/i;
  const keywordMatches = output.match(keywordPattern);
  if (!keywordMatches) {
    missing.push("keyword or term entries");
  }

  const hasMetaDesc = outputUpper.includes("META DESCRIPTION") || outputUpper.includes("META_DESCRIPTION");
  if (!hasMetaDesc) {
    missing.push("META DESCRIPTION section");
  } else {
    const metaIdx = outputLower.indexOf("meta description");
    if (metaIdx >= 0) {
      const afterMeta = output.substring(metaIdx, Math.min(metaIdx + 500, output.length));
      const metaWords = afterMeta.split(/\s+/).filter(w => w.length > 0).length;
      if (metaWords < 15) {
        missing.push("substantive meta description content (too short)");
      }
    }
  }

  const hasSearchTitle = outputUpper.includes("SEARCH TITLE");
  if (!hasSearchTitle) {
    missing.push("SEARCH TITLE section");
  } else {
    const titleIdx = outputUpper.indexOf("SEARCH TITLE");
    if (titleIdx >= 0) {
      const afterTitle = output.substring(titleIdx, Math.min(titleIdx + 300, output.length));
      const lines = afterTitle.split("\n").filter(l => l.trim().length > 0);
      if (lines.length < 2) {
        missing.push("search title content");
      }
    }
  }

  const culturalTerms = ["CULTURAL", "CONTEXT", "REGIONAL", "DEMOGRAPHIC", "AUDIENCE", "NICHE"];
  const hasCulturalLayer = culturalTerms.some(t => outputUpper.includes(t));
  if (!hasCulturalLayer) {
    missing.push("cultural or contextual keyword layering");
  }

  const longTailTerms = ["LONG TAIL", "LONG-TAIL", "VARIANT", "SPECIFIC", "NICHE PHRASE", "EXTENDED"];
  const hasLongTail = longTailTerms.some(t => outputUpper.includes(t));
  if (!hasLongTail) {
    missing.push("long-tail keyword variants");
  }

  return {
    ruleId: "seo_completeness_validator",
    ruleName: "SEO Completeness Validator",
    passed: missing.length === 0,
    severity: "repass",
    message: missing.length > 0
      ? `SEO output incomplete. Missing: ${missing.join("; ")}`
      : undefined,
    evidence: missing.length > 0 ? missing.join("; ") : undefined,
  };
}

export function validatePhaseOutput(
  output: string,
  phase: PhaseDefinition,
  inputContentType: InputContentType = "factual",
  analysisType?: AnalysisTypeSelection,
  options?: { shielded?: boolean; userInput?: string }
): ValidationResult {
  // Task #1215 (F-001 — Protocol Parity Lock): the validator's
  // completeness threshold for phase_20 is 100 words in EVERY mode —
  // user, admin, test-mode, benchmark. The previous `isAdminTestMode`
  // lever (admin/test ⇒ 50 words; user/benchmark ⇒ 100 words) was a
  // protocol-parity violation: the same fixture validated differently
  // depending on who ran it. Dropping the option here closes the
  // divergence at the contract layer; the type-level removal of the
  // option (and the `isAdminRun` field upstream) prevents reintroduction.
  const rules: ValidationRuleResult[] = [];

  const hasSpecializedPrompt = !!getSpecializedSystemPrompt(analysisType);
  const isShielded = options?.shielded === true;
  const completenessMinWords = 100;

  if (hasSpecializedPrompt || isShielded) {
    rules.push(validateForbiddenPatterns(output, phase, inputContentType));
    rules.push(validateCompleteness(output, phase, completenessMinWords));
  } else {
    rules.push(validateHeadings(output, phase, inputContentType, analysisType));
    rules.push(validateForbiddenPatterns(output, phase, inputContentType));
    rules.push(validateCompleteness(output, phase, completenessMinWords));

    const noSymbolic = validateNoSymbolic(output, phase, inputContentType);
    if (noSymbolic) rules.push(noSymbolic);

    const symbolicComplete = validateSymbolicCompleteness(output, phase, analysisType);
    if (symbolicComplete) rules.push(symbolicComplete);

    const legalTier = validateLegalTier(output, phase);
    if (legalTier) rules.push(legalTier);

    const copyComplete = validateCopyCompleteness(output, phase, analysisType);
    if (copyComplete) rules.push(copyComplete);
  }

  const trafficSim = validateTrafficSimulation(output, phase, analysisType);
  if (trafficSim) rules.push(trafficSim);

  const affiliateComplete = validateAffiliateCompleteness(output, phase, analysisType);
  if (affiliateComplete) rules.push(affiliateComplete);

  const seoComplete = validateSeoCompleteness(output, phase, analysisType);
  if (seoComplete) rules.push(seoComplete);

  if (options?.userInput) {
    const frdrResult = validateFrdrSections(output, options.userInput);
    if (frdrResult) rules.push(frdrResult);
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

export interface Phase9BValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export function validatePhase9BOutput(result: {
  evidenceCount?: number;
  claimCount?: number;
  conflictCount?: number;
  broadTermCount?: number;
  broadTermsUnoperationalized?: number;
  overallMemoryStatus?: string;
  eliminationEligible?: boolean;
  eliminationCondition?: string;
  eliminationReasoning?: string;
  quarantinedItemIds?: string[];
  summaryTable?: Array<{
    evidenceItemId: string;
    sourceType: string;
    claimType: string;
    credibility: number;
    strength: number;
    reasoningWeight: number;
    canInfluencePredictions: boolean;
    canEliminateModels: boolean;
    canEnterMemory: boolean;
    decisionClass: number;
  }>;
}): Phase9BValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (typeof result.evidenceCount !== "number" || result.evidenceCount < 0) {
    errors.push("evidenceCount must be a non-negative number");
  }
  if (typeof result.claimCount !== "number" || result.claimCount < 0) {
    errors.push("claimCount must be a non-negative number");
  }
  if (typeof result.conflictCount !== "number" || result.conflictCount < 0) {
    errors.push("conflictCount must be a non-negative number");
  }
  if (typeof result.broadTermCount !== "number" || result.broadTermCount < 0) {
    errors.push("broadTermCount must be a non-negative number");
  }
  if (!result.overallMemoryStatus || !["eligible", "provisional", "ineligible"].includes(result.overallMemoryStatus)) {
    errors.push("overallMemoryStatus must be one of: eligible, provisional, ineligible");
  }
  if (typeof result.eliminationEligible !== "boolean") {
    errors.push("eliminationEligible must be a boolean");
  }
  const VALID_ELIMINATION_CONDITIONS = ["none", "A", "B", "C", "prompt_only", "no_contradiction", "insufficient"];
  if (!result.eliminationCondition || !VALID_ELIMINATION_CONDITIONS.includes(result.eliminationCondition)) {
    errors.push(`eliminationCondition must be one of: ${VALID_ELIMINATION_CONDITIONS.join(", ")} (got: ${result.eliminationCondition})`);
  }
  if (result.eliminationEligible === true && result.eliminationCondition && !["A", "B", "C"].includes(result.eliminationCondition)) {
    errors.push(`eliminationEligible is true but eliminationCondition is "${result.eliminationCondition}" - eligible elimination requires condition A, B, or C`);
  }
  if (result.eliminationEligible === false && result.eliminationCondition && ["A", "B", "C"].includes(result.eliminationCondition)) {
    errors.push(`eliminationEligible is false but eliminationCondition is "${result.eliminationCondition}" - condition A/B/C should set elimination to eligible`);
  }

  if (result.evidenceCount === 0 && result.claimCount === 0) {
    warnings.push("No evidence or claims were processed - phase may have had no input to evaluate");
  }

  if (typeof result.evidenceCount === "number" && result.evidenceCount > 0) {
    if (typeof result.claimCount !== "number" || result.claimCount === 0) {
      errors.push("Evidence was found but no claims were decomposed - claim extraction incomplete");
    }
  }

  if (typeof result.broadTermsUnoperationalized === "number" && result.broadTermsUnoperationalized > 0) {
    errors.push(`${result.broadTermsUnoperationalized} broad term(s) detected but not operationalized - all broad terms must have definitions and measurable indicators`);
  }

  if (result.summaryTable && Array.isArray(result.summaryTable)) {
    for (const row of result.summaryTable) {
      if (!row.evidenceItemId || !row.sourceType) {
        errors.push("Summary table row missing required identification fields (evidenceItemId, sourceType)");
      }
      if (typeof row.credibility !== "number" || row.credibility < 0 || row.credibility > 1) {
        errors.push(`Evidence item ${row.evidenceItemId} has invalid credibility: ${row.credibility} (must be 0-1)`);
      }
      if (typeof row.strength !== "number" || row.strength < 0 || row.strength > 1) {
        errors.push(`Evidence item ${row.evidenceItemId} has invalid strength: ${row.strength} (must be 0-1)`);
      }
      if (typeof row.reasoningWeight !== "number" || row.reasoningWeight < 0 || row.reasoningWeight > 1) {
        errors.push(`Evidence item ${row.evidenceItemId} has invalid reasoningWeight: ${row.reasoningWeight} (must be 0-1)`);
      }
      if (!row.claimType) {
        errors.push(`Evidence item ${row.evidenceItemId} missing claim type classification`);
      }
      if (typeof row.canInfluencePredictions !== "boolean" || typeof row.canEliminateModels !== "boolean" || typeof row.canEnterMemory !== "boolean") {
        errors.push(`Evidence item ${row.evidenceItemId} missing decision class permissions (canInfluencePredictions, canEliminateModels, canEnterMemory)`);
      }
      if (typeof row.decisionClass !== "number" || row.decisionClass < 1 || row.decisionClass > 5) {
        errors.push(`Evidence item ${row.evidenceItemId} has invalid decisionClass: ${row.decisionClass} (must be 1-5)`);
      }

      if (row.canEliminateModels && row.decisionClass >= 4) {
        errors.push(`Evidence item ${row.evidenceItemId} has elimination privilege but decisionClass ${row.decisionClass} >= 4 - class 4/5 items must not eliminate models`);
      }
      if (row.canEnterMemory && row.decisionClass >= 4) {
        errors.push(`Evidence item ${row.evidenceItemId} is memory-eligible but decisionClass ${row.decisionClass} >= 4 - class 4/5 items must not enter memory`);
      }
      if (row.canInfluencePredictions && row.decisionClass === 5) {
        errors.push(`Evidence item ${row.evidenceItemId} can influence predictions but decisionClass 5 - quarantined items must not influence predictions`);
      }
    }

    if (result.summaryTable.length !== result.evidenceCount) {
      errors.push(`Summary table has ${result.summaryTable.length} rows but evidenceCount is ${result.evidenceCount}`);
    }

    if (result.quarantinedItemIds && result.quarantinedItemIds.length > 0) {
      for (const qId of result.quarantinedItemIds) {
        const row = result.summaryTable.find(r => r.evidenceItemId === qId);
        if (row) {
          if (row.canInfluencePredictions || row.canEliminateModels || row.canEnterMemory) {
            errors.push(`Quarantined item ${qId} still has active permissions - quarantined evidence must have all permissions revoked`);
          }
        }
      }
    }
  } else if (typeof result.evidenceCount === "number" && result.evidenceCount > 0) {
    errors.push("Summary table required when evidence items exist");
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

export function hashPrompt(prompt: string): string {
  return crypto.createHash("sha256").update(prompt).digest("hex").slice(0, 16);
}
